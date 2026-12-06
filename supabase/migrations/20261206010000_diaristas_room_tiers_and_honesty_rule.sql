-- =============================================================================
-- UBT SERVIÇOS — v1.32.0: DIARISTAS — FAIXAS POR QUARTOS, BANHEIROS, TIPO DE LIMPEZA,
-- PRODUTOS E TRAVA OBRIGATÓRIA DE HONESTIDADE
-- =============================================================================
-- 1. Adiciona colunas estruturadas de dimensionamento e honestidade em
--    public.diarista_agendamentos com CHECK compatível com registros históricos.
-- 2. Adiciona parâmetros de precificação por faixa em public.diarista_perfis
--    preservando colunas legadas (valor_por_m2, valor_minimo, minimo_m2).
-- 3. Evolui public.create_diarista_agendamento() com suporte aos novos campos
--    e trava de integridade para declaracao_honestidade_aceita.
-- 4. NOTIFY pgrst, 'reload schema'.
-- =============================================================================

-- 1) Colunas estruturadas na tabela de agendamentos de Diaristas
ALTER TABLE public.diarista_agendamentos
  ADD COLUMN IF NOT EXISTS faixa_imovel text,
  ADD COLUMN IF NOT EXISTS qtd_quartos smallint,
  ADD COLUMN IF NOT EXISTS qtd_banheiros smallint NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS area_estimada_label text,
  ADD COLUMN IF NOT EXISTS tipo_limpeza text NOT NULL DEFAULT 'padrao',
  ADD COLUMN IF NOT EXISTS fornece_produtos boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS taxa_produtos numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS declaracao_honestidade_aceita boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS declaracao_honestidade_em timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'diarista_agendamentos_faixa_imovel_check'
      AND conrelid = 'public.diarista_agendamentos'::regclass
  ) THEN
    ALTER TABLE public.diarista_agendamentos
      ADD CONSTRAINT diarista_agendamentos_faixa_imovel_check
      CHECK (
        faixa_imovel IS NULL
        OR faixa_imovel IN ('kitnet', 'ate_1_quarto', 'ate_2_quartos', 'ate_3_quartos', 'mais_de_3_quartos')
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'diarista_agendamentos_qtd_quartos_check'
      AND conrelid = 'public.diarista_agendamentos'::regclass
  ) THEN
    ALTER TABLE public.diarista_agendamentos
      ADD CONSTRAINT diarista_agendamentos_qtd_quartos_check
      CHECK (qtd_quartos IS NULL OR (qtd_quartos >= 0 AND qtd_quartos <= 20));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'diarista_agendamentos_qtd_banheiros_check'
      AND conrelid = 'public.diarista_agendamentos'::regclass
  ) THEN
    ALTER TABLE public.diarista_agendamentos
      ADD CONSTRAINT diarista_agendamentos_qtd_banheiros_check
      CHECK (qtd_banheiros >= 1 AND qtd_banheiros <= 15);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'diarista_agendamentos_tipo_limpeza_check'
      AND conrelid = 'public.diarista_agendamentos'::regclass
  ) THEN
    ALTER TABLE public.diarista_agendamentos
      ADD CONSTRAINT diarista_agendamentos_tipo_limpeza_check
      CHECK (tipo_limpeza IN ('padrao', 'pesada'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'diarista_agendamentos_honestidade_required_check'
      AND conrelid = 'public.diarista_agendamentos'::regclass
  ) THEN
    ALTER TABLE public.diarista_agendamentos
      ADD CONSTRAINT diarista_agendamentos_honestidade_required_check
      CHECK (faixa_imovel IS NULL OR declaracao_honestidade_aceita = true);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_diarista_agendamentos_faixa_imovel
  ON public.diarista_agendamentos (faixa_imovel)
  WHERE faixa_imovel IS NOT NULL;

-- 2) Parâmetros de precificação por faixa em public.diarista_perfis
ALTER TABLE public.diarista_perfis
  ADD COLUMN IF NOT EXISTS valor_kitnet numeric(10,2) DEFAULT 140.00,
  ADD COLUMN IF NOT EXISTS valor_ate_1_quarto numeric(10,2) DEFAULT 170.00,
  ADD COLUMN IF NOT EXISTS valor_ate_2_quartos numeric(10,2) DEFAULT 220.00,
  ADD COLUMN IF NOT EXISTS valor_ate_3_quartos numeric(10,2) DEFAULT 290.00,
  ADD COLUMN IF NOT EXISTS valor_quarto_extra numeric(10,2) DEFAULT 55.00,
  ADD COLUMN IF NOT EXISTS adicional_limpeza_pesada_pct numeric(5,2) NOT NULL DEFAULT 35.00,
  ADD COLUMN IF NOT EXISTS taxa_levar_produtos numeric(10,2) NOT NULL DEFAULT 30.00;

-- 3) Evoluir RPC create_diarista_agendamento() preservando compatibilidade retroativa
DROP FUNCTION IF EXISTS public.create_diarista_agendamento(
  uuid, date, time without time zone, jsonb, numeric, numeric, text[], text
);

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
    declaracao_honestidade_em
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
    CASE WHEN v_honest THEN now() ELSE NULL END
  )
  RETURNING * INTO v_ag;

  RETURN to_jsonb(v_ag);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.create_diarista_agendamento(
  uuid, date, time without time zone, jsonb, numeric, numeric, text[], text,
  text, smallint, smallint, text, text, boolean, numeric, boolean
) TO authenticated;

-- 4) Corrigir função legada de analytics (usava NEW.preco_total e NEW.prestador_id inexistentes)
CREATE OR REPLACE FUNCTION public.log_diaristas_analytics()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  BEGIN
    IF TG_OP = 'INSERT' THEN
      INSERT INTO public.analytics_events (user_id, event_name, event_category, session_id, device_id, vertical, properties)
      VALUES (
        NEW.tomador_id,
        'request_created',
        'operational',
        'db_trigger_session',
        'db_trigger_device',
        'diaristas',
        jsonb_build_object(
          'agendamento_id', NEW.id,
          'valor_total', NEW.valor_total,
          'faixa_imovel', NEW.faixa_imovel,
          'tipo_limpeza', NEW.tipo_limpeza
        )
      );
    ELSIF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status THEN
      IF NEW.status IN ('confirmed', 'accepted') THEN
        INSERT INTO public.analytics_events (user_id, event_name, event_category, session_id, device_id, vertical, properties)
        VALUES (
          NEW.tomador_id,
          'request_accepted',
          'operational',
          'db_trigger_session',
          'db_trigger_device',
          'diaristas',
          jsonb_build_object('agendamento_id', NEW.id, 'diarista_id', NEW.diarista_id)
        );
      ELSIF NEW.status IN ('completed', 'paid') THEN
        INSERT INTO public.analytics_events (user_id, event_name, event_category, session_id, device_id, vertical, properties)
        VALUES (
          NEW.tomador_id,
          'payment_success',
          'operational',
          'db_trigger_session',
          'db_trigger_device',
          'diaristas',
          jsonb_build_object('agendamento_id', NEW.id, 'valor_total', NEW.valor_total)
        );
      ELSIF NEW.status IN ('cancelled', 'cancelled_tomador', 'cancelled_diarista') THEN
        INSERT INTO public.analytics_events (user_id, event_name, event_category, session_id, device_id, vertical, properties)
        VALUES (
          NEW.tomador_id,
          'request_cancelled',
          'operational',
          'db_trigger_session',
          'db_trigger_device',
          'diaristas',
          jsonb_build_object('agendamento_id', NEW.id)
        );
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- Analytics nunca deve bloquear a persistência de agendamentos reais
    NULL;
  END;
  RETURN NEW;
END;
$function$;

NOTIFY pgrst, 'reload schema';
