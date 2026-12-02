-- ============================================================================
-- Migration: 20261129170000_pix_zero_friction_and_audit_contingency.sql
-- Version: v1.15.1-zero-friction-pix-trilha-and-audit-contingency
-- Scope (Fase 2 de 3 — Nova Arquitetura Financeira UBT Serviços):
--   A) Helpers & RPC de Chave Pix do Usuário:
--      - `public.usuario_possui_chave_pix(p_user_id uuid)`
--      - `public.normalize_pix_key_type(p_chave_pix text, p_tipo_chave_pix text)`
--      - `public.release_user_pix_contingency_to_audit(p_user_id uuid)`
--      - `public.save_my_pix_key(p_chave_pix text, p_tipo_chave_pix text)`
--      - `public.release_association_pix_contingency_to_audit(p_associacao_id uuid)`
--      - Triggers `trg_usuarios_pix_release_contingency` e
--        `trg_associations_pix_release_contingency`
--      - Atualização de `resolve_godparent_split_contingency()` e
--        `release_my_godparent_contingency()` para critério Chave Pix
--   B) Atualização das RPCs de Estado:
--      - `public.get_my_activation_status()` (Trilha Geral Pix vs Trilha Prestador MP)
--      - `public.obter_resumo_financeiro_apadrinhamento(p_padrinho_id uuid)`
--      - `public.get_association_pix_status(p_associacao_id uuid)`
--      - `public.admin_update_association_pix_key(p_associacao_id uuid, p_chave_pix text, p_tipo_chave_pix text)`
-- Idempotent across Homologação (xqujubbqcfqxkfczbidq) and Produção (bfqidoduceusbqlnrsol).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- A.1) Helper `public.usuario_possui_chave_pix(p_user_id uuid)`
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.usuario_possui_chave_pix(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.usuarios u
    WHERE u.id = p_user_id
      AND NULLIF(trim(COALESCE(u.chave_pix, '')), '') IS NOT NULL
  );
$$;

GRANT EXECUTE ON FUNCTION public.usuario_possui_chave_pix(uuid) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- A.2) Helper `public.normalize_pix_key_type(p_chave_pix, p_tipo_chave_pix)`
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.normalize_pix_key_type(
  p_chave_pix text,
  p_tipo_chave_pix text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_raw_type text := lower(trim(COALESCE(p_tipo_chave_pix, '')));
  v_key text := trim(COALESCE(p_chave_pix, ''));
  v_digits text := regexp_replace(v_key, '\D', '', 'g');
BEGIN
  IF v_raw_type IN ('cpf') THEN
    RETURN 'cpf';
  ELSIF v_raw_type IN ('cnpj') THEN
    RETURN 'cnpj';
  ELSIF v_raw_type IN ('email', 'e-mail') THEN
    RETURN 'email';
  ELSIF v_raw_type IN ('telefone', 'phone', 'celular', 'tel') THEN
    RETURN 'telefone';
  ELSIF v_raw_type IN ('aleatoria', 'chave_aleatoria', 'chave aleatoria', 'evp', 'random') THEN
    RETURN 'aleatoria';
  END IF;

  IF position('@' IN v_key) > 1 THEN
    RETURN 'email';
  END IF;

  IF v_key ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN 'aleatoria';
  END IF;

  IF left(v_key, 1) = '+' AND length(v_digits) BETWEEN 10 AND 15 THEN
    RETURN 'telefone';
  END IF;

  IF length(v_digits) = 14 AND v_key ~ '^[0-9./\- ]+$' THEN
    RETURN 'cnpj';
  END IF;

  IF length(v_digits) = 11 AND v_key ~ '^[0-9.\- ]+$' THEN
    RETURN 'cpf';
  END IF;

  IF length(v_digits) BETWEEN 10 AND 13 AND v_key ~ '^[0-9()+\- ]+$' THEN
    RETURN 'telefone';
  END IF;

  RETURN 'aleatoria';
END;
$$;

GRANT EXECUTE ON FUNCTION public.normalize_pix_key_type(text, text) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- A.3) Helper `public.release_user_pix_contingency_to_audit(p_user_id uuid)`
--      Promove lançamentos `contingenciado` -> `aguardando_auditoria` e registra
--      log amigável em `public.financial_compliance_logs`.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.release_user_pix_contingency_to_audit(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_name text;
  v_user_email text;
  v_user_role text;
  v_tipo_pix text;
  v_actor_id uuid;
  v_actor_email text;
  v_actor_role text;
  v_released_count int := 0;
  v_released_amount numeric(10,2) := 0.00;
  v_competencia text;
BEGIN
  IF p_user_id IS NULL OR NOT public.usuario_possui_chave_pix(p_user_id) THEN
    RETURN jsonb_build_object(
      'ok', false,
      'reason', 'pix_key_missing',
      'user_id', p_user_id,
      'released_count', 0,
      'released_amount', 0.00
    );
  END IF;

  SELECT
    COALESCE(NULLIF(trim(u.nome), ''), NULLIF(trim(u.email), ''), 'Usuário'),
    NULLIF(trim(u.email), ''),
    COALESCE(NULLIF(trim(u.role), ''), 'usuario'),
    public.normalize_pix_key_type(u.chave_pix, u.tipo_chave_pix)
  INTO v_user_name, v_user_email, v_user_role, v_tipo_pix
  FROM public.usuarios u
  WHERE u.id = p_user_id
  LIMIT 1;

  -- Promove lançamentos no ledger imutável: contingenciado -> aguardando_auditoria
  WITH promoted AS (
    UPDATE public.split_ledger_entries
    SET status = 'aguardando_auditoria'
    WHERE beneficiary_user_id = p_user_id
      AND status = 'contingenciado'
    RETURNING id, amount, competencia
  )
  SELECT
    count(*)::int,
    COALESCE(round(sum(amount)::numeric, 2), 0.00),
    max(competencia)
  INTO v_released_count, v_released_amount, v_competencia
  FROM promoted;

  -- Mantém compatibilidade com colunas legadas em pagamentos_split
  UPDATE public.pagamentos_split
  SET
    status_repasse_godparent_tomador = 'pendente_repasse',
    updated_at = now()
  WHERE godparent_tomador_id = p_user_id
    AND status_repasse_godparent_tomador = 'contingenciado';

  UPDATE public.pagamentos_split
  SET
    status_repasse_godparent_prestador = 'pendente_repasse',
    updated_at = now()
  WHERE godparent_prestador_id = p_user_id
    AND status_repasse_godparent_prestador = 'contingenciado';

  -- Registra log amigável de compliance quando houve saldo liberado para auditoria
  IF v_released_count > 0 THEN
    v_actor_id := COALESCE(public.resolve_my_canonical_usuario_id(), auth.uid(), p_user_id);
    SELECT NULLIF(trim(u.email), ''), COALESCE(NULLIF(trim(u.role), ''), 'usuario')
    INTO v_actor_email, v_actor_role
    FROM public.usuarios u
    WHERE u.id = v_actor_id
    LIMIT 1;

    INSERT INTO public.financial_compliance_logs (
      actor_user_id,
      actor_email,
      actor_role,
      event_type,
      friendly_message,
      entity_type,
      entity_id,
      competencia,
      amount,
      metadata
    )
    VALUES (
      v_actor_id,
      COALESCE(v_actor_email, v_user_email),
      COALESCE(v_actor_role, v_user_role, 'usuario'),
      'contingency_released',
      format(
        'Usuário %s cadastrou Chave Pix (%s). %s lançamento(s) contingenciado(s) totalizando R$ %s enviados para auditoria financeira antes do repasse do dia 15.',
        v_user_name,
        COALESCE(v_tipo_pix, 'pix'),
        v_released_count,
        replace(to_char(v_released_amount, 'FM999999990D00'), '.', ',')
      ),
      'usuario',
      p_user_id::text,
      COALESCE(v_competencia, to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM')),
      v_released_amount,
      jsonb_build_object(
        'user_id', p_user_id,
        'tipo_chave_pix', v_tipo_pix,
        'released_count', v_released_count,
        'released_amount', v_released_amount,
        'previous_status', 'contingenciado',
        'new_status', 'aguardando_auditoria'
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'user_id', p_user_id,
    'released_count', v_released_count,
    'released_amount', v_released_amount
  );
END;
$$;

REVOKE ALL ON FUNCTION public.release_user_pix_contingency_to_audit(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_user_pix_contingency_to_audit(uuid) TO service_role;

-- ----------------------------------------------------------------------------
-- A.4) RPC `public.save_my_pix_key(p_chave_pix text, p_tipo_chave_pix text)`
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_my_pix_key(
  p_chave_pix text,
  p_tipo_chave_pix text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := COALESCE(public.resolve_my_canonical_usuario_id(), auth.uid());
  v_clean_key text := trim(COALESCE(p_chave_pix, ''));
  v_norm_type text;
  v_release jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Usuário não autenticado para cadastrar Chave Pix.' USING ERRCODE = '42501';
  END IF;

  IF length(v_clean_key) < 5 THEN
    RAISE EXCEPTION 'Informe uma Chave Pix válida com pelo menos 5 caracteres.' USING ERRCODE = '22023';
  END IF;

  v_norm_type := public.normalize_pix_key_type(v_clean_key, p_tipo_chave_pix);

  -- Evita execução duplicada do trigger AFTER UPDATE durante a mesma transação da RPC
  PERFORM set_config('ubt.skip_user_pix_trigger', '1', true);

  UPDATE public.usuarios
  SET
    chave_pix = v_clean_key,
    tipo_chave_pix = v_norm_type,
    updated_at = now()
  WHERE id = v_uid;

  IF NOT FOUND THEN
    PERFORM set_config('ubt.skip_user_pix_trigger', '', true);
    RAISE EXCEPTION 'Cadastro de usuário não encontrado para salvar Chave Pix.' USING ERRCODE = 'P0002';
  END IF;

  -- Espelha em public.profiles.pix_key se o registro existir
  UPDATE public.profiles
  SET pix_key = v_clean_key
  WHERE id = v_uid;

  v_release := public.release_user_pix_contingency_to_audit(v_uid);

  PERFORM set_config('ubt.skip_user_pix_trigger', '', true);

  RETURN jsonb_build_object(
    'ok', true,
    'chave_pix', v_clean_key,
    'tipo_chave_pix', v_norm_type,
    'released_count', COALESCE((v_release->>'released_count')::int, 0),
    'released_amount', COALESCE((v_release->>'released_amount')::numeric, 0.00)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_my_pix_key(text, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- A.5) Helper `public.release_association_pix_contingency_to_audit(p_associacao_id)`
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.release_association_pix_contingency_to_audit(p_associacao_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_assoc_nome text;
  v_chave_pix text;
  v_tipo_pix text;
  v_actor_id uuid;
  v_actor_email text;
  v_actor_role text;
  v_released_count int := 0;
  v_released_amount numeric(10,2) := 0.00;
  v_competencia text;
BEGIN
  IF p_associacao_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'null_association_id', 'released_count', 0, 'released_amount', 0.00);
  END IF;

  SELECT
    COALESCE(NULLIF(trim(a.nome), ''), NULLIF(trim(a.name), ''), 'Associação'),
    NULLIF(trim(a.chave_pix), ''),
    public.normalize_pix_key_type(a.chave_pix, a.tipo_chave_pix)
  INTO v_assoc_nome, v_chave_pix, v_tipo_pix
  FROM public.associations a
  WHERE a.id = p_associacao_id
  LIMIT 1;

  IF NOT FOUND OR v_chave_pix IS NULL THEN
    RETURN jsonb_build_object(
      'ok', false,
      'reason', 'association_pix_key_missing',
      'association_id', p_associacao_id,
      'released_count', 0,
      'released_amount', 0.00
    );
  END IF;

  WITH promoted AS (
    UPDATE public.split_ledger_entries
    SET status = 'aguardando_auditoria'
    WHERE beneficiary_association_id = p_associacao_id
      AND status = 'contingenciado'
    RETURNING id, amount, competencia
  )
  SELECT
    count(*)::int,
    COALESCE(round(sum(amount)::numeric, 2), 0.00),
    max(competencia)
  INTO v_released_count, v_released_amount, v_competencia
  FROM promoted;

  UPDATE public.pagamentos_split
  SET
    status_repasse_entity = 'pendente_repasse',
    updated_at = now()
  WHERE entity_id = p_associacao_id
    AND status_repasse_entity = 'contingenciado';

  IF v_released_count > 0 THEN
    v_actor_id := COALESCE(public.resolve_my_canonical_usuario_id(), auth.uid());
    IF v_actor_id IS NOT NULL THEN
      SELECT NULLIF(trim(u.email), ''), COALESCE(NULLIF(trim(u.role), ''), 'admin')
      INTO v_actor_email, v_actor_role
      FROM public.usuarios u
      WHERE u.id = v_actor_id
      LIMIT 1;
    END IF;

    INSERT INTO public.financial_compliance_logs (
      actor_user_id,
      actor_email,
      actor_role,
      event_type,
      friendly_message,
      entity_type,
      entity_id,
      competencia,
      amount,
      metadata
    )
    VALUES (
      v_actor_id,
      COALESCE(v_actor_email, 'system@ubtservicos.com.br'),
      COALESCE(v_actor_role, 'system'),
      'contingency_released',
      format(
        'Associação %s cadastrou Chave Pix (%s). %s lançamento(s) contingenciado(s) totalizando R$ %s enviados para auditoria financeira antes do repasse do dia 15.',
        v_assoc_nome,
        COALESCE(v_tipo_pix, 'pix'),
        v_released_count,
        replace(to_char(v_released_amount, 'FM999999990D00'), '.', ',')
      ),
      'associacao',
      p_associacao_id::text,
      COALESCE(v_competencia, to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM')),
      v_released_amount,
      jsonb_build_object(
        'association_id', p_associacao_id,
        'association_name', v_assoc_nome,
        'tipo_chave_pix', v_tipo_pix,
        'released_count', v_released_count,
        'released_amount', v_released_amount,
        'previous_status', 'contingenciado',
        'new_status', 'aguardando_auditoria'
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'association_id', p_associacao_id,
    'released_count', v_released_count,
    'released_amount', v_released_amount
  );
END;
$$;

REVOKE ALL ON FUNCTION public.release_association_pix_contingency_to_audit(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_association_pix_contingency_to_audit(uuid) TO service_role;

-- ----------------------------------------------------------------------------
-- A.6) Triggers automáticos de liberação para auditoria ao preencher chave_pix
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_fn_usuarios_pix_release_contingency()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF current_setting('ubt.skip_user_pix_trigger', true) = '1' THEN
    RETURN NEW;
  END IF;

  IF NULLIF(trim(COALESCE(OLD.chave_pix, '')), '') IS NULL
     AND NULLIF(trim(COALESCE(NEW.chave_pix, '')), '') IS NOT NULL THEN
    PERFORM public.release_user_pix_contingency_to_audit(NEW.id);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_usuarios_pix_release_contingency ON public.usuarios;
CREATE TRIGGER trg_usuarios_pix_release_contingency
  AFTER UPDATE OF chave_pix ON public.usuarios
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_usuarios_pix_release_contingency();

CREATE OR REPLACE FUNCTION public.trg_fn_associations_pix_release_contingency()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF current_setting('ubt.skip_assoc_pix_trigger', true) = '1' THEN
    RETURN NEW;
  END IF;

  IF NULLIF(trim(COALESCE(OLD.chave_pix, '')), '') IS NULL
     AND NULLIF(trim(COALESCE(NEW.chave_pix, '')), '') IS NOT NULL THEN
    PERFORM public.release_association_pix_contingency_to_audit(NEW.id);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_associations_pix_release_contingency ON public.associations;
CREATE TRIGGER trg_associations_pix_release_contingency
  AFTER UPDATE OF chave_pix ON public.associations
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_associations_pix_release_contingency();

-- ----------------------------------------------------------------------------
-- A.7) Atualização de `resolve_godparent_split_contingency()` e
--      `release_my_godparent_contingency()` para critério Chave Pix (Zero Atrito)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.resolve_godparent_split_contingency()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_has_pix_tomador boolean;
  v_has_pix_prestador boolean;
BEGIN
  IF NEW.godparent_tomador_id IS NULL AND NEW.tomador_id IS NOT NULL THEN
    SELECT padrinho_id INTO NEW.godparent_tomador_id
    FROM public.usuarios
    WHERE id = NEW.tomador_id;
  END IF;

  IF NEW.godparent_prestador_id IS NULL AND NEW.provider_id IS NOT NULL THEN
    SELECT padrinho_id INTO NEW.godparent_prestador_id
    FROM public.usuarios
    WHERE id = NEW.provider_id;
  END IF;

  IF NEW.godparent_id IS NULL THEN
    NEW.godparent_id := COALESCE(NEW.godparent_tomador_id, NEW.godparent_prestador_id);
  END IF;

  -- Regra Padrinho Tomador (Fase 2: elegível via Chave Pix válida, sem exigir Mercado Pago)
  IF NEW.godparent_tomador_id IS NULL OR COALESCE(NEW.godparent_tomador_amount, 0) <= 0 THEN
    NEW.status_repasse_godparent_tomador := 'nao_aplicavel';
  ELSIF NEW.status_repasse_godparent_tomador = 'pago' THEN
    NEW.repasse_godparent_tomador_em := COALESCE(NEW.repasse_godparent_tomador_em, now());
  ELSE
    v_has_pix_tomador := public.usuario_possui_chave_pix(NEW.godparent_tomador_id);
    IF v_has_pix_tomador THEN
      NEW.status_repasse_godparent_tomador := 'pendente_repasse';
    ELSE
      NEW.status_repasse_godparent_tomador := 'contingenciado';
    END IF;
  END IF;

  -- Regra Padrinho Prestador (Fase 2: elegível via Chave Pix válida, sem exigir Mercado Pago)
  IF NEW.godparent_prestador_id IS NULL OR COALESCE(NEW.godparent_prestador_amount, 0) <= 0 THEN
    NEW.status_repasse_godparent_prestador := 'nao_aplicavel';
  ELSIF NEW.status_repasse_godparent_prestador = 'pago' THEN
    NEW.repasse_godparent_prestador_em := COALESCE(NEW.repasse_godparent_prestador_em, now());
  ELSE
    v_has_pix_prestador := public.usuario_possui_chave_pix(NEW.godparent_prestador_id);
    IF v_has_pix_prestador THEN
      NEW.status_repasse_godparent_prestador := 'pendente_repasse';
    ELSE
      NEW.status_repasse_godparent_prestador := 'contingenciado';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_my_godparent_contingency(p_user_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_role text := COALESCE(auth.role(), '');
  v_uid uuid;
  v_res jsonb;
  v_total int := 0;
BEGIN
  IF v_caller_role = 'service_role' OR auth.uid() IS NULL THEN
    v_uid := p_user_id;
  ELSE
    v_uid := COALESCE(p_user_id, public.resolve_my_canonical_usuario_id());
    IF v_uid IS NOT NULL AND NOT public.is_current_usuario(v_uid) AND NOT public.is_admin() THEN
      RAISE EXCEPTION 'Permissão negada para liberar contingência de outro usuário.' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_uid IS NULL THEN
    RETURN jsonb_build_object(
      'released', false,
      'reason', 'missing_user_id',
      'released_tomador_count', 0,
      'released_prestador_count', 0,
      'total_released', 0
    );
  END IF;

  IF NOT public.usuario_possui_chave_pix(v_uid) THEN
    RETURN jsonb_build_object(
      'released', false,
      'reason', 'pix_key_missing',
      'released_tomador_count', 0,
      'released_prestador_count', 0,
      'total_released', 0
    );
  END IF;

  v_res := public.release_user_pix_contingency_to_audit(v_uid);
  v_total := COALESCE((v_res->>'released_count')::int, 0);

  RETURN jsonb_build_object(
    'released', true,
    'user_id', v_uid,
    'released_count', v_total,
    'released_amount', COALESCE((v_res->>'released_amount')::numeric, 0.00),
    'released_tomador_count', v_total,
    'released_prestador_count', 0,
    'total_released', v_total
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.release_my_godparent_contingency(uuid) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- B.1) Atualização de `public.get_my_activation_status()`
--      Mantém todos os campos legados e separa:
--      - `next_step`: Trilha Geral ("complementary" -> "pix" -> "completed")
--      - `provider_next_step`: Trilha Prestador ("complementary" -> "mercadopago" -> "completed")
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_my_activation_status()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := public.resolve_my_canonical_usuario_id();
  v_step2_done boolean := false;
  v_step3_mp_done boolean := false;
  v_mp_connected_at timestamptz := NULL;
  v_chave_pix text := NULL;
  v_tipo_chave_pix text := NULL;
  v_has_pix_key boolean := false;
  v_next_step text := 'complementary';
  v_completed_steps int := 1;
  v_provider_next_step text := 'complementary';
  v_provider_completed_steps int := 1;
  v_moto_status text := 'none';
  v_carro_status text := 'none';
  v_amb_status text := 'none';
  v_dia_status text := 'none';
  v_has_any_provider boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object(
      'user_id', NULL,
      'step1_initial_done', false,
      'step2_complementary_done', false,
      'step3_mp_connected', false,
      'step3_pix_done', false,
      'has_pix_key', false,
      'chave_pix', NULL,
      'tipo_chave_pix', NULL,
      'next_step', 'complementary',
      'completed_steps', 0,
      'provider_next_step', 'complementary',
      'provider_completed_steps', 0,
      'total_steps', 3,
      'mp_connected_at', NULL,
      'has_any_provider_profile', false,
      'provider_kyc_summary', jsonb_build_object(
        'mototaxi', 'none',
        'carro', 'none',
        'ambulante', 'none',
        'diarista', 'none'
      )
    );
  END IF;

  SELECT
    COALESCE(u.cadastro_completo, false)
    OR COALESCE((u.metadata->>'cadastro_completo')::boolean, false),
    NULLIF(trim(COALESCE(u.chave_pix, '')), ''),
    NULLIF(trim(COALESCE(u.tipo_chave_pix, '')), '')
  INTO v_step2_done, v_chave_pix, v_tipo_chave_pix
  FROM public.usuarios u
  WHERE u.id = v_uid;

  v_step2_done := COALESCE(v_step2_done, false);
  v_has_pix_key := v_chave_pix IS NOT NULL;

  SELECT ma.connected_at
  INTO v_mp_connected_at
  FROM public.marketplace_accounts ma
  WHERE ma.user_id = v_uid
    AND ma.status = 'CONNECTED'
  ORDER BY ma.connected_at DESC NULLS LAST
  LIMIT 1;

  v_step3_mp_done := v_mp_connected_at IS NOT NULL OR public.usuario_possui_mp_conectado(v_uid);

  SELECT COALESCE(pm.kyc_status, 'none') INTO v_moto_status
  FROM public.prestador_mototaxi pm WHERE pm.user_id = v_uid LIMIT 1;
  v_moto_status := COALESCE(v_moto_status, 'none');

  SELECT COALESCE(pc.kyc_status, 'none') INTO v_carro_status
  FROM public.prestador_carro pc WHERE pc.user_id = v_uid LIMIT 1;
  v_carro_status := COALESCE(v_carro_status, 'none');

  SELECT COALESCE(pa.kyc_status, 'none') INTO v_amb_status
  FROM public.prestador_ambulante pa WHERE pa.user_id = v_uid LIMIT 1;
  v_amb_status := COALESCE(v_amb_status, 'none');

  SELECT COALESCE(dp.kyc_status, 'none') INTO v_dia_status
  FROM public.diarista_perfis dp WHERE dp.user_id = v_uid LIMIT 1;
  v_dia_status := COALESCE(v_dia_status, 'none');

  v_has_any_provider := (v_moto_status <> 'none')
    OR (v_carro_status <> 'none')
    OR (v_amb_status <> 'none')
    OR (v_dia_status <> 'none');

  -- Trilha Geral (Tomador / Padrinho): Cadastro Complementar -> Chave Pix -> Concluído
  IF NOT v_step2_done THEN
    v_next_step := 'complementary';
    v_completed_steps := 1;
  ELSIF NOT v_has_pix_key THEN
    v_next_step := 'pix';
    v_completed_steps := 2;
  ELSE
    v_next_step := 'completed';
    v_completed_steps := 3;
  END IF;

  -- Trilha Prestador (90% nativo): Cadastro Complementar -> Mercado Pago OAuth -> Concluído
  IF NOT v_step2_done THEN
    v_provider_next_step := 'complementary';
    v_provider_completed_steps := 1;
  ELSIF NOT v_step3_mp_done THEN
    v_provider_next_step := 'mercadopago';
    v_provider_completed_steps := 2;
  ELSE
    v_provider_next_step := 'completed';
    v_provider_completed_steps := 3;
  END IF;

  RETURN jsonb_build_object(
    'user_id', v_uid,
    'step1_initial_done', true,
    'step2_complementary_done', v_step2_done,
    'step3_mp_connected', v_step3_mp_done,
    'step3_pix_done', v_has_pix_key,
    'has_pix_key', v_has_pix_key,
    'chave_pix', v_chave_pix,
    'tipo_chave_pix', v_tipo_chave_pix,
    'next_step', v_next_step,
    'completed_steps', v_completed_steps,
    'provider_next_step', v_provider_next_step,
    'provider_completed_steps', v_provider_completed_steps,
    'total_steps', 3,
    'mp_connected_at', v_mp_connected_at,
    'has_any_provider_profile', v_has_any_provider,
    'provider_kyc_summary', jsonb_build_object(
      'mototaxi', v_moto_status,
      'carro', v_carro_status,
      'ambulante', v_amb_status,
      'diarista', v_dia_status
    )
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_my_activation_status() TO authenticated;

-- ----------------------------------------------------------------------------
-- B.2) Atualização de `public.obter_resumo_financeiro_apadrinhamento(p_padrinho_id)`
--      Lê totais reais de `public.split_ledger_entries` (contingenciado,
--      aguardando_auditoria, pendente, pago) + `proxima_data_repasse`.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.obter_resumo_financeiro_apadrinhamento(p_padrinho_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_chave_pix text;
  v_tipo_chave_pix text;
  v_possui_chave boolean := false;
  v_possui_mp boolean := false;
  v_mp_connected boolean := false;
  v_chave_mascarada text := null;
  v_total_disponivel numeric(10,2) := 0.00;
  v_total_contingenciado numeric(10,2) := 0.00;
  v_total_aguardando_auditoria numeric(10,2) := 0.00;
  v_total_pago numeric(10,2) := 0.00;
  v_total_pendente numeric(10,2) := 0.00;
  v_proxima_data date;
  v_payout_day int := 15;
  v_next_month date;
  v_repasses jsonb := '[]'::jsonb;
BEGIN
  SELECT COALESCE(third_party_payout_day, 15)
  INTO v_payout_day
  FROM public.platform_financial_settings
  WHERE id = 1;

  v_next_month := (date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo')::date + INTERVAL '1 month')::date;
  v_proxima_data := public.calc_next_business_day(
    EXTRACT(YEAR FROM v_next_month)::int,
    EXTRACT(MONTH FROM v_next_month)::int,
    COALESCE(v_payout_day, 15)
  );

  IF p_padrinho_id IS NULL THEN
    RETURN jsonb_build_object(
      'total_disponivel', 0,
      'total_contingenciado', 0,
      'total_aguardando_auditoria', 0,
      'total_pago', 0,
      'total_pendente_repasse', 0,
      'proxima_data_repasse', v_proxima_data,
      'has_pix_key', false,
      'possui_chave_pix', false,
      'chave_pix', null,
      'chave_pix_atual', null,
      'tipo_chave_pix', null,
      'possui_mercadopago', false,
      'mp_connected', false,
      'repasses', '[]'::jsonb
    );
  END IF;

  SELECT
    NULLIF(trim(COALESCE(u.chave_pix, '')), ''),
    NULLIF(trim(COALESCE(u.tipo_chave_pix, '')), ''),
    COALESCE(u.possui_mercadopago, false)
  INTO v_chave_pix, v_tipo_chave_pix, v_possui_mp
  FROM public.usuarios u
  WHERE u.id = p_padrinho_id;

  v_possui_chave := v_chave_pix IS NOT NULL;
  v_mp_connected := public.usuario_possui_mp_conectado(p_padrinho_id);

  IF v_possui_chave THEN
    IF length(v_chave_pix) <= 6 THEN
      v_chave_mascarada := v_chave_pix;
    ELSE
      v_chave_mascarada := left(v_chave_pix, 3) || '***' || right(v_chave_pix, 3);
    END IF;
  END IF;

  SELECT
    COALESCE(round(sum(sle.amount) FILTER (WHERE sle.status = 'contingenciado')::numeric, 2), 0.00),
    COALESCE(round(sum(sle.amount) FILTER (WHERE sle.status = 'aguardando_auditoria')::numeric, 2), 0.00),
    COALESCE(round(sum(sle.amount) FILTER (WHERE sle.status = 'pendente')::numeric, 2), 0.00),
    COALESCE(round(sum(sle.amount) FILTER (WHERE sle.status = 'pago')::numeric, 2), 0.00),
    COALESCE(
      min(sle.expected_payout_date) FILTER (WHERE sle.status IN ('pendente', 'aguardando_auditoria')),
      v_proxima_data
    ),
    COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'ledger_id', sle.id,
          'split_id', sle.pagamento_id,
          'transaction_id', ps.transaction_id,
          'data', COALESCE(ps.created_at, sle.created_at),
          'service_type', COALESCE(ps.service_type, 'servico'),
          'papel_indicado', CASE WHEN sle.role_origem = 'padrinho_tomador' THEN 'tomador' ELSE 'prestador' END,
          'indicado_nome', CASE
            WHEN sle.role_origem = 'padrinho_tomador' THEN COALESCE(ut.nome, 'Cliente Indicado')
            ELSE COALESCE(up.nome, 'Prestador Indicado')
          END,
          'valor', sle.amount,
          'status_repasse', CASE
            WHEN sle.status = 'pendente' THEN 'pendente_repasse'
            ELSE sle.status
          END,
          'status_ledger', sle.status,
          'status_pagamento', COALESCE(ps.status, 'approved'),
          'expected_payout_date', sle.expected_payout_date,
          'competencia', sle.competencia
        ) ORDER BY COALESCE(ps.created_at, sle.created_at) DESC
      ) FILTER (WHERE sle.status <> 'cancelado_estorno'),
      '[]'::jsonb
    )
  INTO
    v_total_contingenciado,
    v_total_aguardando_auditoria,
    v_total_pendente,
    v_total_pago,
    v_proxima_data,
    v_repasses
  FROM public.split_ledger_entries sle
  LEFT JOIN public.pagamentos_split ps ON ps.id = sle.pagamento_id
  LEFT JOIN public.usuarios ut ON ut.id = ps.tomador_id
  LEFT JOIN public.usuarios up ON up.id = ps.provider_id
  WHERE sle.categoria = 'apadrinhados'
    AND sle.beneficiary_user_id = p_padrinho_id;

  v_total_disponivel := round((v_total_pendente + v_total_aguardando_auditoria + v_total_pago)::numeric, 2);

  RETURN jsonb_build_object(
    'total_disponivel', v_total_disponivel,
    'total_contingenciado', v_total_contingenciado,
    'total_aguardando_auditoria', v_total_aguardando_auditoria,
    'total_pago', v_total_pago,
    'total_pendente_repasse', v_total_pendente,
    'proxima_data_repasse', v_proxima_data,
    'has_pix_key', v_possui_chave,
    'possui_chave_pix', v_possui_chave,
    'chave_pix', v_chave_pix,
    'chave_pix_atual', v_chave_mascarada,
    'tipo_chave_pix', v_tipo_chave_pix,
    'possui_mercadopago', v_possui_mp,
    'mp_connected', v_mp_connected,
    'repasses', v_repasses
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.obter_resumo_financeiro_apadrinhamento(uuid) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- B.3) RPC `public.get_association_pix_status(p_associacao_id uuid)`
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_association_pix_status(p_associacao_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_uid uuid := public.resolve_my_canonical_usuario_id();
  v_assoc record;
  v_allowed boolean := false;
  v_chave_pix text := NULL;
  v_tipo_chave_pix text := NULL;
  v_contingent numeric(10,2) := 0.00;
  v_audit_pending numeric(10,2) := 0.00;
  v_pending numeric(10,2) := 0.00;
  v_paid numeric(10,2) := 0.00;
  v_payout_day int := 15;
  v_next_month date;
  v_next_payout_date date;
BEGIN
  SELECT COALESCE(third_party_payout_day, 15)
  INTO v_payout_day
  FROM public.platform_financial_settings
  WHERE id = 1;

  v_next_month := (date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo')::date + INTERVAL '1 month')::date;
  v_next_payout_date := public.calc_next_business_day(
    EXTRACT(YEAR FROM v_next_month)::int,
    EXTRACT(MONTH FROM v_next_month)::int,
    COALESCE(v_payout_day, 15)
  );

  IF p_associacao_id IS NULL THEN
    RETURN jsonb_build_object(
      'association_id', NULL,
      'has_pix_key', false,
      'chave_pix', NULL,
      'tipo_chave_pix', NULL,
      'contingent_amount', 0.00,
      'audit_pending_amount', 0.00,
      'pending_amount', 0.00,
      'paid_amount', 0.00,
      'next_payout_date', v_next_payout_date
    );
  END IF;

  SELECT
    a.id,
    a.gestor_user_id,
    NULLIF(trim(COALESCE(a.chave_pix, '')), '') AS chave_pix,
    NULLIF(trim(COALESCE(a.tipo_chave_pix, '')), '') AS tipo_chave_pix
  INTO v_assoc
  FROM public.associations a
  WHERE a.id = p_associacao_id
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'association_id', p_associacao_id,
      'has_pix_key', false,
      'chave_pix', NULL,
      'tipo_chave_pix', NULL,
      'contingent_amount', 0.00,
      'audit_pending_amount', 0.00,
      'pending_amount', 0.00,
      'paid_amount', 0.00,
      'next_payout_date', v_next_payout_date
    );
  END IF;

  IF public.is_admin() THEN
    v_allowed := true;
  ELSIF v_assoc.gestor_user_id IS NOT NULL AND public.is_current_usuario(v_assoc.gestor_user_id) THEN
    v_allowed := true;
  ELSIF v_caller_uid IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.usuarios u
    WHERE u.id = v_caller_uid
      AND lower(COALESCE(u.role, '')) IN ('associacao', 'associacao_lider', 'admin', 'super_admin', 'superadmin', 'operator')
      AND (u.associacao_id = p_associacao_id OR lower(COALESCE(u.role, '')) IN ('admin', 'super_admin', 'superadmin', 'operator'))
  ) THEN
    v_allowed := true;
  END IF;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Permissão negada para consultar Chave Pix desta associação.' USING ERRCODE = '42501';
  END IF;

  v_chave_pix := v_assoc.chave_pix;
  v_tipo_chave_pix := v_assoc.tipo_chave_pix;

  SELECT
    COALESCE(round(sum(sle.amount) FILTER (WHERE sle.status = 'contingenciado')::numeric, 2), 0.00),
    COALESCE(round(sum(sle.amount) FILTER (WHERE sle.status = 'aguardando_auditoria')::numeric, 2), 0.00),
    COALESCE(round(sum(sle.amount) FILTER (WHERE sle.status = 'pendente')::numeric, 2), 0.00),
    COALESCE(round(sum(sle.amount) FILTER (WHERE sle.status = 'pago')::numeric, 2), 0.00),
    COALESCE(
      min(sle.expected_payout_date) FILTER (WHERE sle.status IN ('pendente', 'aguardando_auditoria')),
      v_next_payout_date
    )
  INTO v_contingent, v_audit_pending, v_pending, v_paid, v_next_payout_date
  FROM public.split_ledger_entries sle
  WHERE sle.beneficiary_association_id = p_associacao_id
    AND sle.categoria = 'associacao';

  RETURN jsonb_build_object(
    'association_id', p_associacao_id,
    'has_pix_key', v_chave_pix IS NOT NULL,
    'chave_pix', v_chave_pix,
    'tipo_chave_pix', v_tipo_chave_pix,
    'contingent_amount', v_contingent,
    'audit_pending_amount', v_audit_pending,
    'pending_amount', v_pending,
    'paid_amount', v_paid,
    'next_payout_date', v_next_payout_date
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_association_pix_status(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- B.4) RPC `public.admin_update_association_pix_key(p_associacao_id, p_chave_pix, p_tipo_chave_pix)`
--      Restrita a admin, super_admin ou gestor_user_id da própria associação.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_update_association_pix_key(
  p_associacao_id uuid,
  p_chave_pix text,
  p_tipo_chave_pix text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_uid uuid := COALESCE(public.resolve_my_canonical_usuario_id(), auth.uid());
  v_caller_email text;
  v_caller_role text;
  v_assoc record;
  v_allowed boolean := false;
  v_clean_key text := trim(COALESCE(p_chave_pix, ''));
  v_norm_type text;
  v_has_legacy_pix_col boolean := false;
  v_release jsonb;
  v_released_count int := 0;
  v_released_amount numeric(10,2) := 0.00;
  v_assoc_nome text;
BEGIN
  IF p_associacao_id IS NULL THEN
    RAISE EXCEPTION 'Identificador da associação é obrigatório.' USING ERRCODE = '22023';
  END IF;

  IF length(v_clean_key) < 5 THEN
    RAISE EXCEPTION 'Informe uma Chave Pix válida com pelo menos 5 caracteres.' USING ERRCODE = '22023';
  END IF;

  SELECT
    a.id,
    COALESCE(NULLIF(trim(a.nome), ''), NULLIF(trim(a.name), ''), 'Associação') AS assoc_nome,
    a.gestor_user_id,
    NULLIF(trim(COALESCE(a.chave_pix, '')), '') AS old_chave_pix
  INTO v_assoc
  FROM public.associations a
  WHERE a.id = p_associacao_id
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Associação não encontrada.' USING ERRCODE = 'P0002';
  END IF;

  v_assoc_nome := v_assoc.assoc_nome;

  IF v_caller_uid IS NOT NULL THEN
    SELECT NULLIF(trim(u.email), ''), lower(COALESCE(NULLIF(trim(u.role), ''), 'usuario'))
    INTO v_caller_email, v_caller_role
    FROM public.usuarios u
    WHERE u.id = v_caller_uid
    LIMIT 1;
  END IF;

  IF public.is_admin() OR COALESCE(v_caller_role, '') IN ('admin', 'super_admin', 'superadmin') THEN
    v_allowed := true;
  ELSIF v_assoc.gestor_user_id IS NOT NULL AND public.is_current_usuario(v_assoc.gestor_user_id) THEN
    v_allowed := true;
  END IF;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Permissão negada: apenas Admin, Super Admin ou o gestor oficial da associação podem alterar a Chave Pix.'
      USING ERRCODE = '42501';
  END IF;

  v_norm_type := public.normalize_pix_key_type(v_clean_key, p_tipo_chave_pix);

  PERFORM set_config('ubt.skip_assoc_pix_trigger', '1', true);

  UPDATE public.associations
  SET
    chave_pix = v_clean_key,
    tipo_chave_pix = v_norm_type,
    updated_at = now()
  WHERE id = p_associacao_id;

  -- Espelha em pix_key se a coluna legada existir neste ambiente (ex.: Homologação)
  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'associations'
      AND column_name = 'pix_key'
  ) INTO v_has_legacy_pix_col;

  IF v_has_legacy_pix_col THEN
    EXECUTE 'UPDATE public.associations SET pix_key = $1 WHERE id = $2'
      USING v_clean_key, p_associacao_id;
  END IF;

  v_release := public.release_association_pix_contingency_to_audit(p_associacao_id);
  v_released_count := COALESCE((v_release->>'released_count')::int, 0);
  v_released_amount := COALESCE((v_release->>'released_amount')::numeric, 0.00);

  PERFORM set_config('ubt.skip_assoc_pix_trigger', '', true);

  -- Sempre registra auditoria administrativa da atualização de Chave Pix da Associação
  INSERT INTO public.financial_compliance_logs (
    actor_user_id,
    actor_email,
    actor_role,
    event_type,
    friendly_message,
    entity_type,
    entity_id,
    competencia,
    amount,
    metadata
  )
  VALUES (
    v_caller_uid,
    COALESCE(v_caller_email, 'admin@ubtservicos.com.br'),
    COALESCE(v_caller_role, 'admin'),
    'association_pix_updated',
    format(
      'Chave Pix oficial da Associação %s atualizada (%s)%s.',
      v_assoc_nome,
      v_norm_type,
      CASE
        WHEN v_released_count > 0 THEN format(' — %s lançamento(s) contingenciado(s) (R$ %s) enviados para auditoria financeira', v_released_count, replace(to_char(v_released_amount, 'FM999999990D00'), '.', ','))
        ELSE ''
      END
    ),
    'associacao',
    p_associacao_id::text,
    to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM'),
    v_released_amount,
    jsonb_build_object(
      'association_id', p_associacao_id,
      'association_name', v_assoc_nome,
      'tipo_chave_pix', v_norm_type,
      'had_previous_key', v_assoc.old_chave_pix IS NOT NULL,
      'released_count', v_released_count,
      'released_amount', v_released_amount
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'association_id', p_associacao_id,
    'chave_pix', v_clean_key,
    'tipo_chave_pix', v_norm_type,
    'released_count', v_released_count,
    'released_amount', v_released_amount
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_update_association_pix_key(uuid, text, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
