-- =============================================================================
-- UBT SERVIÇOS — v1.42.0: DIARISTAS — CHECK-IN PIN (4 DÍGITOS), TRILHA FISCAL
-- NFS-e E SINCRONIZAÇÃO DE ESTORNO (100% DDL PURA — ZERO SEEDS)
-- =============================================================================
-- 1. Adiciona colunas checkin_pin, pin_verified_at, pin_attempts,
--    taxa_ubt_pct_aplicada, taxa_ubt_valor, nfse_emissao_id,
--    nfse_dispatch_status e refunded_at em public.diarista_agendamentos.
-- 2. Atualiza constraints (status inclui 'refunded' e 'cancelled', formato PIN 4 dígitos).
-- 3. Trigger idempotente gera checkin_pin de 4 dígitos em novos agendamentos.
-- 4. Evolui create_diarista_agendamento() para gerar checkin_pin.
-- 5. Evolui checkin_diarista_agendamento(uuid, text) para exigir e validar
--    o PIN de 4 dígitos SOMENTE no check-in (confirmed -> in_progress),
--    incrementando pin_attempts e gravando pin_verified_at sem expor checkin_pin.
-- 6. checkout_diarista_agendamento(uuid) permanece sem PIN (in_progress -> completed)
--    e remove checkin_pin do payload retornado à diarista.
-- 7. NOTIFY pgrst, 'reload schema'.
-- =============================================================================

-- 1) Novas colunas em public.diarista_agendamentos
ALTER TABLE public.diarista_agendamentos
  ADD COLUMN IF NOT EXISTS checkin_pin text,
  ADD COLUMN IF NOT EXISTS pin_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS pin_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS taxa_ubt_pct_aplicada numeric(5,2),
  ADD COLUMN IF NOT EXISTS taxa_ubt_valor numeric(10,2),
  ADD COLUMN IF NOT EXISTS nfse_emissao_id uuid,
  ADD COLUMN IF NOT EXISTS nfse_dispatch_status text,
  ADD COLUMN IF NOT EXISTS refunded_at timestamptz;

-- 2) Constraints atualizadas e índices
ALTER TABLE public.diarista_agendamentos
  DROP CONSTRAINT IF EXISTS diarista_agendamentos_status_check;

ALTER TABLE public.diarista_agendamentos
  ADD CONSTRAINT diarista_agendamentos_status_check
  CHECK (
    status = ANY (ARRAY[
      'pending_confirm'::text,
      'confirmed'::text,
      'in_progress'::text,
      'completed'::text,
      'paid'::text,
      'refunded'::text,
      'cancelled'::text,
      'cancelled_tomador'::text,
      'cancelled_diarista'::text
    ])
  )
  NOT VALID;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'diarista_agendamentos_checkin_pin_check'
      AND conrelid = 'public.diarista_agendamentos'::regclass
  ) THEN
    ALTER TABLE public.diarista_agendamentos
      ADD CONSTRAINT diarista_agendamentos_checkin_pin_check
      CHECK (checkin_pin IS NULL OR checkin_pin ~ '^[0-9]{4}$');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'diarista_agendamentos_nfse_dispatch_status_check'
      AND conrelid = 'public.diarista_agendamentos'::regclass
  ) THEN
    ALTER TABLE public.diarista_agendamentos
      ADD CONSTRAINT diarista_agendamentos_nfse_dispatch_status_check
      CHECK (
        nfse_dispatch_status IS NULL
        OR nfse_dispatch_status = ANY (ARRAY[
          'pending'::text,
          'queued'::text,
          'authorized'::text,
          'error'::text,
          'exempt'::text,
          'pending_tomador_cpf'::text,
          'cancelled'::text
        ])
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_diarista_agendamentos_nfse_emissao
  ON public.diarista_agendamentos (nfse_emissao_id)
  WHERE nfse_emissao_id IS NOT NULL;

-- 3) Gerador de PIN 4 dígitos + Trigger BEFORE INSERT
CREATE OR REPLACE FUNCTION public.generate_diarista_checkin_pin()
RETURNS text
LANGUAGE sql
VOLATILE
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT lpad((floor(random() * 10000))::int::text, 4, '0');
$$;

CREATE OR REPLACE FUNCTION public.trg_assign_diarista_checkin_pin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF NEW.checkin_pin IS NULL OR NEW.checkin_pin !~ '^[0-9]{4}$' THEN
    NEW.checkin_pin := public.generate_diarista_checkin_pin();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_diarista_agendamentos_assign_checkin_pin ON public.diarista_agendamentos;
CREATE TRIGGER trg_diarista_agendamentos_assign_checkin_pin
  BEFORE INSERT ON public.diarista_agendamentos
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_assign_diarista_checkin_pin();

-- Backfill seguro apenas para agendamentos em aberto sem PIN
UPDATE public.diarista_agendamentos
SET checkin_pin = public.generate_diarista_checkin_pin()
WHERE (checkin_pin IS NULL OR checkin_pin !~ '^[0-9]{4}$')
  AND status IN ('pending_confirm', 'confirmed');

-- 4) Evoluir create_diarista_agendamento preservando assinatura de 16 parâmetros
CREATE OR REPLACE FUNCTION public.create_diarista_agendamento(
  p_diarista_id uuid,
  p_data date,
  p_hora time without time zone,
  p_local jsonb,
  p_valor_base numeric,
  p_valor_materiais numeric DEFAULT 0.00,
  p_materiais_solicitados text[] DEFAULT '{}'::text[],
  p_notes text DEFAULT NULL::text,
  p_faixa_imovel text DEFAULT NULL::text,
  p_qtd_quartos smallint DEFAULT NULL::smallint,
  p_qtd_banheiros smallint DEFAULT 1,
  p_area_estimada_label text DEFAULT NULL::text,
  p_tipo_limpeza text DEFAULT 'padrao'::text,
  p_fornece_produtos boolean DEFAULT true,
  p_taxa_produtos numeric DEFAULT 0.00,
  p_declaracao_honestidade_aceita boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_diarista public.diarista_perfis%ROWTYPE;
  v_conflict_exists boolean := false;
  v_base numeric(10, 2);
  v_mat numeric(10, 2);
  v_taxa_prod numeric(10, 2);
  v_total numeric(10, 2);
  v_snapshot jsonb;
  v_ag public.diarista_agendamentos%ROWTYPE;
  v_faixa text := NULLIF(BTRIM(COALESCE(p_faixa_imovel, '')), '');
  v_limpeza text := COALESCE(NULLIF(BTRIM(COALESCE(p_tipo_limpeza, '')), ''), 'padrao');
  v_honest boolean := COALESCE(p_declaracao_honestidade_aceita, false);
  v_pin text := public.generate_diarista_checkin_pin();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  IF p_diarista_id IS NULL OR p_data IS NULL OR p_hora IS NULL THEN
    RAISE EXCEPTION 'Diarista, data e horário são obrigatórios.' USING ERRCODE = '22023';
  END IF;

  IF p_data < (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN
    RAISE EXCEPTION 'Não é possível agendar em uma data passada.' USING ERRCODE = '22023';
  END IF;

  IF v_faixa IS NOT NULL AND NOT v_honest THEN
    RAISE EXCEPTION 'honesty_declaration_required: É obrigatório declarar o tamanho real do imóvel de forma responsável.'
      USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_diarista
  FROM public.diarista_perfis
  WHERE user_id = p_diarista_id
  LIMIT 1;

  IF NOT FOUND OR v_diarista.kyc_status <> 'approved' THEN
    RAISE EXCEPTION 'Esta diarista não está com cadastro KYC aprovado para receber agendamentos.'
      USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtext('diarista_slot:' || p_diarista_id::text || ':' || p_data::text || ':' || p_hora::text)
  );

  SELECT EXISTS (
    SELECT 1
    FROM public.diarista_agendamentos da
    WHERE da.diarista_id = p_diarista_id
      AND da.data = p_data
      AND da.hora = p_hora
      AND da.status IN ('pending_confirm', 'confirmed', 'in_progress')
  ) INTO v_conflict_exists;

  IF v_conflict_exists THEN
    RAISE EXCEPTION 'Horário indisponível: esta diarista já possui um agendamento neste dia e horário.'
      USING ERRCODE = '23505';
  END IF;

  v_base := GREATEST(COALESCE(v_diarista.valor_minimo, 0), ROUND(COALESCE(p_valor_base, 0)::numeric, 2));
  v_mat := GREATEST(0, ROUND(COALESCE(p_valor_materiais, 0)::numeric, 2));
  v_taxa_prod := CASE
    WHEN COALESCE(p_fornece_produtos, true) THEN 0.00
    ELSE GREATEST(0, ROUND(COALESCE(p_taxa_produtos, 0)::numeric, 2))
  END;
  v_total := ROUND((v_base + v_mat + v_taxa_prod)::numeric, 2);

  IF v_total <= 0 THEN
    RAISE EXCEPTION 'Valor total do agendamento deve ser maior que zero.' USING ERRCODE = '22023';
  END IF;

  v_snapshot := jsonb_build_object(
    'nome', COALESCE(v_diarista.nome, 'Diarista UBT'),
    'valor_por_m2', v_diarista.valor_por_m2,
    'valor_minimo', v_diarista.valor_minimo,
    'valor_kitnet', v_diarista.valor_kitnet,
    'valor_ate_1_quarto', v_diarista.valor_ate_1_quarto,
    'valor_ate_2_quartos', v_diarista.valor_ate_2_quartos,
    'valor_ate_3_quartos', v_diarista.valor_ate_3_quartos,
    'valor_quarto_extra', v_diarista.valor_quarto_extra,
    'adicional_limpeza_pesada_pct', v_diarista.adicional_limpeza_pesada_pct,
    'taxa_levar_produtos', v_diarista.taxa_levar_produtos,
    'bairros_atendimento', COALESCE(v_diarista.bairros_atendimento, '{}'::text[]),
    'anos_experiencia', v_diarista.anos_experiencia,
    'leva_kit_proprio', COALESCE(v_diarista.leva_kit_proprio, false),
    'atende_pets', COALESCE(v_diarista.atende_pets, false),
    'referencias_texto', v_diarista.referencias_texto,
    'antecedentes_verificado', COALESCE(v_diarista.antecedentes_verificado, false),
    'certificado_photo_url', v_diarista.certificado_photo_url,
    'mei_cnpj', v_diarista.mei_cnpj
  );

  INSERT INTO public.diarista_agendamentos (
    status,
    tomador_id,
    diarista_id,
    data,
    hora,
    local,
    materiais_solicitados,
    valor_base,
    valor_materiais,
    valor_total,
    payment_status,
    notes,
    diarista_snapshot,
    faixa_imovel,
    qtd_quartos,
    qtd_banheiros,
    area_estimada_label,
    tipo_limpeza,
    fornece_produtos,
    taxa_produtos,
    declaracao_honestidade_aceita,
    declaracao_honestidade_em,
    checkin_pin
  ) VALUES (
    'pending_confirm',
    v_uid,
    p_diarista_id,
    p_data,
    p_hora,
    COALESCE(p_local, '{}'::jsonb),
    COALESCE(p_materiais_solicitados, '{}'::text[]),
    v_base,
    ROUND((v_mat + v_taxa_prod)::numeric, 2),
    v_total,
    'pending',
    NULLIF(BTRIM(p_notes), ''),
    v_snapshot,
    v_faixa,
    p_qtd_quartos,
    COALESCE(p_qtd_banheiros, 1),
    NULLIF(BTRIM(COALESCE(p_area_estimada_label, '')), ''),
    v_limpeza,
    COALESCE(p_fornece_produtos, true),
    v_taxa_prod,
    v_honest,
    CASE WHEN v_honest THEN now() ELSE NULL END,
    v_pin
  )
  RETURNING * INTO v_ag;

  RETURN to_jsonb(v_ag);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.create_diarista_agendamento(
  uuid, date, time without time zone, jsonb, numeric, numeric, text[], text,
  text, smallint, smallint, text, text, boolean, numeric, boolean
) TO authenticated;

-- 5) confirm_diarista_agendamento: remove checkin_pin do retorno para a diarista
CREATE OR REPLACE FUNCTION public.confirm_diarista_agendamento(
  p_agendamento_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_ag public.diarista_agendamentos%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_ag
  FROM public.diarista_agendamentos
  WHERE id = p_agendamento_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Agendamento não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (public.is_current_usuario(v_ag.diarista_id) OR public.is_admin()) THEN
    RAISE EXCEPTION 'Somente a diarista atribuída pode confirmar este agendamento.' USING ERRCODE = '42501';
  END IF;

  IF v_ag.status <> 'pending_confirm' THEN
    RAISE EXCEPTION 'Apenas agendamentos pendentes podem ser confirmados (status atual: %).', v_ag.status
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.diarista_agendamentos
  SET
    status = 'confirmed',
    checkin_pin = COALESCE(NULLIF(checkin_pin, ''), public.generate_diarista_checkin_pin()),
    updated_at = now()
  WHERE id = p_agendamento_id
  RETURNING * INTO v_ag;

  RETURN (to_jsonb(v_ag) - 'checkin_pin') || jsonb_build_object('ok', true);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.confirm_diarista_agendamento(uuid) TO authenticated;

-- 6) checkin_diarista_agendamento(p_agendamento_id uuid, p_pin text DEFAULT NULL)
--    EXIGE PIN de 4 dígitos SOMENTE no check-in, incrementa pin_attempts e grava pin_verified_at
DROP FUNCTION IF EXISTS public.checkin_diarista_agendamento(uuid);

CREATE OR REPLACE FUNCTION public.checkin_diarista_agendamento(
  p_agendamento_id uuid,
  p_pin text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_ag public.diarista_agendamentos%ROWTYPE;
  v_today_ubatuba date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_clean_pin text := regexp_replace(COALESCE(p_pin, ''), '\D', '', 'g');
  v_attempts integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_ag
  FROM public.diarista_agendamentos
  WHERE id = p_agendamento_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Agendamento não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (public.is_current_usuario(v_ag.diarista_id) OR public.is_admin()) THEN
    RAISE EXCEPTION 'Somente a diarista atribuída pode realizar o check-in.' USING ERRCODE = '42501';
  END IF;

  IF v_ag.status <> 'confirmed' THEN
    RAISE EXCEPTION 'Check-in só pode ser feito para agendamentos confirmados (status atual: %).', v_ag.status
      USING ERRCODE = '22023';
  END IF;

  IF v_ag.data <> v_today_ubatuba THEN
    RAISE EXCEPTION 'Check-in liberado apenas na data do serviço (% no fuso de Ubatuba/SP).', v_ag.data
      USING ERRCODE = '22023';
  END IF;

  -- Validação obrigatória do PIN de 4 dígitos fornecido pelo cliente
  IF v_ag.checkin_pin IS NOT NULL THEN
    IF length(v_clean_pin) <> 4 OR v_clean_pin <> v_ag.checkin_pin THEN
      UPDATE public.diarista_agendamentos
      SET
        pin_attempts = COALESCE(pin_attempts, 0) + 1,
        updated_at = now()
      WHERE id = p_agendamento_id
      RETURNING pin_attempts INTO v_attempts;

      RETURN jsonb_build_object(
        'ok', false,
        'error', 'invalid_checkin_pin',
        'message', 'Código PIN incorreto. Solicite os 4 dígitos exibidos no app do cliente.',
        'pin_attempts', COALESCE(v_attempts, 1)
      );
    END IF;
  END IF;

  UPDATE public.diarista_agendamentos
  SET
    status = 'in_progress',
    checkin_at = now(),
    started_at = COALESCE(started_at, now()),
    pin_verified_at = now(),
    updated_at = now()
  WHERE id = p_agendamento_id
  RETURNING * INTO v_ag;

  RETURN (to_jsonb(v_ag) - 'checkin_pin') || jsonb_build_object('ok', true);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.checkin_diarista_agendamento(uuid, text) TO authenticated;

-- 7) checkout_diarista_agendamento(p_agendamento_id uuid) — SEM PIN (in_progress -> completed)
CREATE OR REPLACE FUNCTION public.checkout_diarista_agendamento(
  p_agendamento_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_ag public.diarista_agendamentos%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_ag
  FROM public.diarista_agendamentos
  WHERE id = p_agendamento_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Agendamento não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (public.is_current_usuario(v_ag.diarista_id) OR public.is_admin()) THEN
    RAISE EXCEPTION 'Somente a diarista atribuída pode realizar o check-out.' USING ERRCODE = '42501';
  END IF;

  IF v_ag.status <> 'in_progress' THEN
    RAISE EXCEPTION 'Check-out só pode ser feito para serviços em andamento (status atual: %).', v_ag.status
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.diarista_agendamentos
  SET
    status = 'completed',
    checkout_at = now(),
    completed_at = COALESCE(completed_at, now()),
    updated_at = now()
  WHERE id = p_agendamento_id
  RETURNING * INTO v_ag;

  RETURN (to_jsonb(v_ag) - 'checkin_pin') || jsonb_build_object('ok', true);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.checkout_diarista_agendamento(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
