-- =============================================================================
-- v1.60.0 — KYC 100% NÃO-IMPEDITIVO EM TODAS AS CATEGORIAS (100% DDL PURA)
-- =============================================================================
-- Remove exclusivamente travas de kyc_status = 'approved' que impediam
-- prestadores recém-cadastrados de ficarem online ou aparecerem na vitrine.
-- PRESERVA 100% os bloqueios disciplinares/operacionais manuais do Admin
-- (usuarios.status IN ('suspended','banned','blocked','inactive') e ativo=false)
-- e impede auto-aprovação fraudulenta de kyc_status ou selos verificados.
-- ZERO seeds / ZERO inserts de dados de negócio.
-- =============================================================================

-- Helper: retorna TRUE somente se o usuário NÃO estiver bloqueado/suspenso/banido pelo Admin
CREATE OR REPLACE FUNCTION public.is_provider_account_allowed(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT NOT EXISTS (
    SELECT 1
    FROM public.usuarios u
    WHERE u.id = p_user_id
      AND lower(coalesce(u.status, 'active')) IN ('blocked', 'banned', 'suspended', 'inactive')
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_provider_account_allowed(uuid) TO anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 1. AMBULANTES (ambulante_sessions + prestador_ambulante)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS ambulante_sessions_insert_approved_or_admin ON public.ambulante_sessions;
CREATE POLICY ambulante_sessions_insert_approved_or_admin
ON public.ambulante_sessions
FOR INSERT
WITH CHECK (
  public.is_admin()
  OR (
    (auth.uid() = prestador_id OR public.is_current_usuario(prestador_id))
    AND public.is_provider_account_allowed(prestador_id)
    AND EXISTS (
      SELECT 1
      FROM public.prestador_ambulante pa
      WHERE pa.user_id = ambulante_sessions.prestador_id
    )
  )
);

DROP POLICY IF EXISTS ambulante_sessions_update_approved_or_admin ON public.ambulante_sessions;
CREATE POLICY ambulante_sessions_update_approved_or_admin
ON public.ambulante_sessions
FOR UPDATE
USING (
  public.is_admin()
  OR auth.uid() = prestador_id
  OR public.is_current_usuario(prestador_id)
)
WITH CHECK (
  public.is_admin()
  OR (
    (auth.uid() = prestador_id OR public.is_current_usuario(prestador_id))
    AND (
      is_online = false
      OR (
        public.is_provider_account_allowed(prestador_id)
        AND EXISTS (
          SELECT 1
          FROM public.prestador_ambulante pa
          WHERE pa.user_id = ambulante_sessions.prestador_id
        )
      )
    )
  )
);

DROP POLICY IF EXISTS prestador_ambulante_select_policy ON public.prestador_ambulante;
CREATE POLICY prestador_ambulante_select_policy
ON public.prestador_ambulante
FOR SELECT
USING (
  public.is_current_usuario(user_id)
  OR public.is_admin()
  OR public.is_provider_account_allowed(user_id)
);

-- -----------------------------------------------------------------------------
-- 2. DIARISTAS (diarista_perfis RLS + trigger anti-escalação + create_diarista_agendamento)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS diarista_perfis_select_approved_owner_or_admin ON public.diarista_perfis;
CREATE POLICY diarista_perfis_select_approved_owner_or_admin
ON public.diarista_perfis
FOR SELECT
USING (
  auth.uid() = user_id
  OR public.is_current_usuario(user_id)
  OR public.is_admin()
  OR public.is_provider_account_allowed(user_id)
);

DROP POLICY IF EXISTS diarista_perfis_update_owner_or_admin ON public.diarista_perfis;
CREATE POLICY diarista_perfis_update_owner_or_admin
ON public.diarista_perfis
FOR UPDATE
USING (
  auth.uid() = user_id
  OR public.is_current_usuario(user_id)
  OR public.is_admin()
)
WITH CHECK (
  public.is_admin()
  OR (
    (auth.uid() = user_id OR public.is_current_usuario(user_id))
    AND (
      COALESCE(is_online, false) = false
      OR public.is_provider_account_allowed(user_id)
    )
  )
);

-- Mantém bloqueio de auto-aprovação de kyc_status/antecedentes_verificado, mas LIBERA ficar online imediatamente
CREATE OR REPLACE FUNCTION public.guard_diarista_kyc_self_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.role() = 'service_role' OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.kyc_status := 'pending';
    NEW.antecedentes_verificado := false;
    IF COALESCE(NEW.is_online, false) = true AND NOT public.is_provider_account_allowed(NEW.user_id) THEN
      NEW.is_online := false;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.kyc_status IS DISTINCT FROM OLD.kyc_status THEN
      IF NOT (OLD.kyc_status = 'rejected' AND NEW.kyc_status = 'pending') THEN
        RAISE EXCEPTION 'Somente administradores podem aprovar ou alterar o status de KYC de Diarista.'
          USING ERRCODE = '42501';
      END IF;
    END IF;

    IF COALESCE(NEW.antecedentes_verificado, false) IS DISTINCT FROM COALESCE(OLD.antecedentes_verificado, false) THEN
      RAISE EXCEPTION 'Somente administradores podem validar o selo de Antecedentes Verificados.'
        USING ERRCODE = '42501';
    END IF;

    IF COALESCE(NEW.is_online, false) = true AND NOT public.is_provider_account_allowed(NEW.user_id) THEN
      RAISE EXCEPTION 'Conta suspensa ou bloqueada pelo administrador.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

-- Libera agendamentos para diaristas cadastradas e não bloqueadas pelo Admin (sem exigir kyc_status = 'approved')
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

  IF NOT FOUND OR NOT public.is_provider_account_allowed(p_diarista_id) THEN
    RAISE EXCEPTION 'Esta diarista não está disponível para receber agendamentos no momento.'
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

-- -----------------------------------------------------------------------------
-- 3. BARCOS (barco_embarcacoes, barco_roteiros, barco_rotas_tarifas)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS barco_embarcacoes_select_public_or_owner_admin ON public.barco_embarcacoes;
CREATE POLICY barco_embarcacoes_select_public_or_owner_admin
ON public.barco_embarcacoes
FOR SELECT
USING (
  prestador_id = auth.uid()
  OR public.is_admin()
  OR public.is_provider_account_allowed(prestador_id)
);

DROP POLICY IF EXISTS barco_roteiros_select_public_or_owner_admin ON public.barco_roteiros;
CREATE POLICY barco_roteiros_select_public_or_owner_admin
ON public.barco_roteiros
FOR SELECT
USING (
  prestador_id = auth.uid()
  OR public.is_admin()
  OR (
    ativo = true
    AND EXISTS (
      SELECT 1
      FROM public.barco_embarcacoes b
      WHERE b.id = barco_roteiros.embarcacao_id
        AND public.is_provider_account_allowed(b.prestador_id)
    )
  )
);

DROP POLICY IF EXISTS barco_rotas_tarifas_select_public_or_owner_admin ON public.barco_rotas_tarifas;
CREATE POLICY barco_rotas_tarifas_select_public_or_owner_admin
ON public.barco_rotas_tarifas
FOR SELECT
USING (
  prestador_id = auth.uid()
  OR public.is_admin()
  OR (
    ativo = true
    AND EXISTS (
      SELECT 1
      FROM public.barco_embarcacoes b
      WHERE b.id = barco_rotas_tarifas.embarcacao_id
        AND public.is_provider_account_allowed(b.prestador_id)
    )
  )
);

-- -----------------------------------------------------------------------------
-- 4. PIZZAS & ADEGAS (prestador_pizza, prestador_adega)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS prestador_pizza_select_own_admin_or_public_online ON public.prestador_pizza;
CREATE POLICY prestador_pizza_select_own_admin_or_public_online
ON public.prestador_pizza
FOR SELECT
USING (
  user_id = auth.uid()
  OR public.is_admin()
  OR (
    online = true
    AND coalesce(ativo, true) = true
    AND public.is_provider_account_allowed(user_id)
  )
);

DROP POLICY IF EXISTS prestador_adega_select_own_admin_or_public_online ON public.prestador_adega;
CREATE POLICY prestador_adega_select_own_admin_or_public_online
ON public.prestador_adega
FOR SELECT
USING (
  user_id = auth.uid()
  OR public.is_admin()
  OR (
    online = true
    AND coalesce(ativo, true) = true
    AND public.is_provider_account_allowed(user_id)
  )
);

-- -----------------------------------------------------------------------------
-- 5. CONTADOR DE PRESTADORES ONLINE NA HOME (get_home_online_provider_counts)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_home_online_provider_counts(p_include_test boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_email text := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  v_is_authorized boolean := false;
  v_allow_test boolean := false;

  v_pizzas integer := 0;
  v_adegas integer := 0;
  v_diaristas integer := 0;
  v_mototaxi integer := 0;
  v_carros integer := 0;
  v_ambulantes integer := 0;
  v_coco integer := 0;
  v_arte_cultura integer := 0;
  v_barcos integer := 0;
BEGIN
  IF v_email = 'fepasantander@gmail.com' THEN
    v_is_authorized := true;
  ELSIF v_uid IS NOT NULL THEN
    BEGIN
      v_is_authorized := coalesce(public.is_admin(), false);
    EXCEPTION WHEN OTHERS THEN
      v_is_authorized := false;
    END;
  END IF;

  v_allow_test := coalesce(p_include_test, false) AND v_is_authorized;

  -- 1. Pizzas: prestador_pizza online + ativo (KYC não-impeditivo)
  SELECT count(DISTINCT pp.user_id)::integer
    INTO v_pizzas
    FROM public.prestador_pizza pp
    LEFT JOIN public.usuarios u ON u.id = pp.user_id
   WHERE pp.online = true
     AND coalesce(pp.ativo, true) = true
     AND lower(coalesce(u.status, 'active')) NOT IN ('blocked', 'banned', 'suspended', 'inactive')
     AND (
       v_allow_test
       OR (coalesce(pp.is_teste, false) = false AND coalesce(u.is_teste, false) = false)
     );

  -- 2. Adegas: prestador_adega online + ativo (KYC não-impeditivo)
  SELECT count(DISTINCT pa.user_id)::integer
    INTO v_adegas
    FROM public.prestador_adega pa
    LEFT JOIN public.usuarios u ON u.id = pa.user_id
   WHERE pa.online = true
     AND coalesce(pa.ativo, true) = true
     AND lower(coalesce(u.status, 'active')) NOT IN ('blocked', 'banned', 'suspended', 'inactive')
     AND (
       v_allow_test
       OR (coalesce(pa.is_teste, false) = false AND coalesce(u.is_teste, false) = false)
     );

  -- 3. Diaristas: diarista_perfis online (KYC não-impeditivo)
  SELECT count(DISTINCT dp.user_id)::integer
    INTO v_diaristas
    FROM public.diarista_perfis dp
    LEFT JOIN public.usuarios u ON u.id = dp.user_id
   WHERE dp.is_online = true
     AND lower(coalesce(u.status, 'active')) NOT IN ('blocked', 'banned', 'suspended', 'inactive')
     AND (
       v_allow_test
       OR (coalesce(dp.is_teste, false) = false AND coalesce(u.is_teste, false) = false)
     );

  -- 4. Mototaxi: mototaxi_sessoes online (KYC não-impeditivo)
  SELECT count(DISTINCT ms.prestador_id)::integer
    INTO v_mototaxi
    FROM public.mototaxi_sessoes ms
    INNER JOIN public.prestador_mototaxi pm ON pm.user_id = ms.prestador_id
    LEFT JOIN public.usuarios u ON u.id = ms.prestador_id
   WHERE ms.is_online = true
     AND lower(coalesce(u.status, 'active')) NOT IN ('blocked', 'banned', 'suspended', 'inactive')
     AND (v_allow_test OR coalesce(u.is_teste, false) = false);

  -- 5. Carros: carro_sessoes online (KYC não-impeditivo)
  SELECT count(DISTINCT cs.prestador_id)::integer
    INTO v_carros
    FROM public.carro_sessoes cs
    INNER JOIN public.prestador_carro pc ON pc.user_id = cs.prestador_id
    LEFT JOIN public.usuarios u ON u.id = cs.prestador_id
   WHERE cs.is_online = true
     AND lower(coalesce(u.status, 'active')) NOT IN ('blocked', 'banned', 'suspended', 'inactive')
     AND (v_allow_test OR coalesce(u.is_teste, false) = false);

  -- 6. Ambulantes: ambulante_sessions online (KYC não-impeditivo)
  SELECT count(DISTINCT s.prestador_id)::integer
    INTO v_ambulantes
    FROM public.ambulante_sessions s
    INNER JOIN public.prestador_ambulante pa ON pa.user_id = s.prestador_id
    LEFT JOIN public.usuarios u ON u.id = s.prestador_id
   WHERE s.is_online = true
     AND lower(coalesce(u.status, 'active')) NOT IN ('blocked', 'banned', 'suspended', 'inactive')
     AND (v_allow_test OR coalesce(u.is_teste, false) = false);

  -- 7. Côco & Cia: coco_caminhoes em turno online
  SELECT count(*)::integer
    INTO v_coco
    FROM public.coco_caminhoes c
    LEFT JOIN public.usuarios u ON u.id = c.prestador_id
   WHERE c.is_online = true
     AND lower(coalesce(u.status, 'active')) NOT IN ('blocked', 'banned', 'suspended', 'inactive')
     AND (v_allow_test OR coalesce(u.is_teste, false) = false);

  -- 8. Arte & Cultura: organizações/artistas ativos
  SELECT count(DISTINCT ao.id)::integer
    INTO v_arte_cultura
    FROM public.arte_cultura_organizacoes ao
    LEFT JOIN public.usuarios u ON u.id = ao.user_id
   WHERE coalesce(ao.ativo, true) = true
     AND lower(coalesce(u.status, 'active')) NOT IN ('blocked', 'banned', 'suspended', 'inactive')
     AND (v_allow_test OR coalesce(u.is_teste, false) = false);

  -- 9. Barcos: embarcações online
  SELECT count(DISTINCT b.id)::integer
    INTO v_barcos
    FROM public.barco_embarcacoes b
    LEFT JOIN public.usuarios u ON u.id = b.prestador_id
   WHERE b.is_online = true
     AND lower(coalesce(u.status, 'active')) NOT IN ('blocked', 'banned', 'suspended', 'inactive')
     AND (
       v_allow_test
       OR (coalesce(b.is_teste, false) = false AND coalesce(u.is_teste, false) = false)
     );

  RETURN jsonb_build_object(
    'pizzas', coalesce(v_pizzas, 0),
    'adegas', coalesce(v_adegas, 0),
    'diaristas', coalesce(v_diaristas, 0),
    'mototaxi', coalesce(v_mototaxi, 0),
    'carros', coalesce(v_carros, 0),
    'ambulantes', coalesce(v_ambulantes, 0),
    'coco', coalesce(v_coco, 0),
    'arte_cultura', coalesce(v_arte_cultura, 0),
    'barcos', coalesce(v_barcos, 0)
  );
END;
$function$;

NOTIFY pgrst, 'reload schema';
