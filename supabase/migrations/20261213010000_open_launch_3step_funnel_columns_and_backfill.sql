-- v1.40.0 — Abertura Geral Ubatuba: Funil de 3 Steps (Onboard -> Chave-Pix -> Vínculo MP)
-- Migration DDL pura + backfill seguro não-destrutivo + triggers + RPCs idempotentes.

-- 1) Colunas do Funil de 3 Steps em public.usuarios e public.profiles
ALTER TABLE public.usuarios
  ADD COLUMN IF NOT EXISTS onboard_completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS welcome_modal_seen_at timestamptz,
  ADD COLUMN IF NOT EXISTS pix_key_completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS mp_linked_at timestamptz;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS onboard_completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS welcome_modal_seen_at timestamptz,
  ADD COLUMN IF NOT EXISTS pix_key_completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS mp_linked_at timestamptz;

-- 2) Backfill seguro e não-destrutivo para usuários já existentes
UPDATE public.usuarios
SET onboard_completed_at = COALESCE(onboard_completed_at, updated_at, created_at, now())
WHERE onboard_completed_at IS NULL
  AND (
    COALESCE(cadastro_completo, false) = true
    OR lower(COALESCE(status, '')) = 'active'
  );

UPDATE public.usuarios
SET pix_key_completed_at = COALESCE(pix_key_completed_at, updated_at, created_at, now())
WHERE pix_key_completed_at IS NULL
  AND NULLIF(btrim(COALESCE(chave_pix, '')), '') IS NOT NULL;

UPDATE public.usuarios u
SET mp_linked_at = COALESCE(u.mp_linked_at, ma.connected_at, ma.updated_at, now())
FROM (
  SELECT DISTINCT ON (user_id)
    user_id,
    connected_at,
    updated_at
  FROM public.marketplace_accounts
  WHERE status = 'CONNECTED'
  ORDER BY user_id, connected_at DESC NULLS LAST, updated_at DESC NULLS LAST
) ma
WHERE u.id = ma.user_id
  AND u.mp_linked_at IS NULL;

-- Espelhar timestamps para public.profiles quando o registro correspondente existir
UPDATE public.profiles p
SET
  onboard_completed_at = COALESCE(p.onboard_completed_at, u.onboard_completed_at),
  welcome_modal_seen_at = COALESCE(p.welcome_modal_seen_at, u.welcome_modal_seen_at),
  pix_key_completed_at = COALESCE(
    p.pix_key_completed_at,
    u.pix_key_completed_at,
    CASE WHEN NULLIF(btrim(COALESCE(p.pix_key, '')), '') IS NOT NULL THEN COALESCE(p.updated_at, now()) ELSE NULL END
  ),
  mp_linked_at = COALESCE(p.mp_linked_at, u.mp_linked_at)
FROM public.usuarios u
WHERE p.id = u.id
  AND (
    (p.onboard_completed_at IS NULL AND u.onboard_completed_at IS NOT NULL)
    OR (p.welcome_modal_seen_at IS NULL AND u.welcome_modal_seen_at IS NOT NULL)
    OR (p.pix_key_completed_at IS NULL AND (u.pix_key_completed_at IS NOT NULL OR NULLIF(btrim(COALESCE(p.pix_key, '')), '') IS NOT NULL))
    OR (p.mp_linked_at IS NULL AND u.mp_linked_at IS NOT NULL)
  );

-- 3) Triggers automáticos para manter os labels do funil 100% sincronizados
CREATE OR REPLACE FUNCTION public.trg_fn_sync_usuarios_funnel_timestamps()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.onboard_completed_at IS NULL AND (
    COALESCE(NEW.cadastro_completo, false) = true
    OR lower(COALESCE(NEW.status, '')) = 'active'
  ) THEN
    NEW.onboard_completed_at := now();
  END IF;

  IF NEW.pix_key_completed_at IS NULL AND NULLIF(btrim(COALESCE(NEW.chave_pix, '')), '') IS NOT NULL THEN
    NEW.pix_key_completed_at := now();
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_usuarios_funnel_timestamps ON public.usuarios;
CREATE TRIGGER trg_sync_usuarios_funnel_timestamps
BEFORE INSERT OR UPDATE ON public.usuarios
FOR EACH ROW
EXECUTE FUNCTION public.trg_fn_sync_usuarios_funnel_timestamps();

CREATE OR REPLACE FUNCTION public.trg_fn_sync_marketplace_mp_linked_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_ts timestamptz := COALESCE(NEW.connected_at, now());
BEGIN
  IF NEW.status = 'CONNECTED' AND NEW.user_id IS NOT NULL THEN
    UPDATE public.usuarios
    SET mp_linked_at = COALESCE(mp_linked_at, v_ts)
    WHERE id = NEW.user_id AND mp_linked_at IS NULL;

    UPDATE public.profiles
    SET mp_linked_at = COALESCE(mp_linked_at, v_ts)
    WHERE id = NEW.user_id AND mp_linked_at IS NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_marketplace_mp_linked_at ON public.marketplace_accounts;
CREATE TRIGGER trg_sync_marketplace_mp_linked_at
AFTER INSERT OR UPDATE OF status, connected_at ON public.marketplace_accounts
FOR EACH ROW
EXECUTE FUNCTION public.trg_fn_sync_marketplace_mp_linked_at();

-- 4) RPC para registrar ciência do Modal de Boas-Vindas (Step 1 — Onboard)
CREATE OR REPLACE FUNCTION public.mark_my_welcome_modal_seen()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := COALESCE(public.resolve_my_canonical_usuario_id(), auth.uid());
  v_now timestamptz := now();
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'unauthenticated');
  END IF;

  UPDATE public.usuarios
  SET
    onboard_completed_at = COALESCE(onboard_completed_at, v_now),
    welcome_modal_seen_at = COALESCE(welcome_modal_seen_at, v_now),
    updated_at = v_now
  WHERE id = v_uid;

  UPDATE public.profiles
  SET
    onboard_completed_at = COALESCE(onboard_completed_at, v_now),
    welcome_modal_seen_at = COALESCE(welcome_modal_seen_at, v_now),
    updated_at = v_now
  WHERE id = v_uid;

  RETURN jsonb_build_object(
    'ok', true,
    'user_id', v_uid,
    'onboard_completed_at', v_now,
    'welcome_modal_seen_at', v_now
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.mark_my_welcome_modal_seen() TO authenticated;

-- 5) Atualizar get_my_activation_status() para o novo Funil de 3 Steps (Onboard -> Chave-Pix -> Vínculo MP)
-- Sem o antigo step de Bairros/Praias (step2_complementary_done=true para retrocompatibilidade).
CREATE OR REPLACE FUNCTION public.get_my_activation_status()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := public.resolve_my_canonical_usuario_id();
  v_onboard_completed_at timestamptz := NULL;
  v_welcome_modal_seen_at timestamptz := NULL;
  v_pix_key_completed_at timestamptz := NULL;
  v_mp_linked_at timestamptz := NULL;
  v_step3_mp_done boolean := false;
  v_mp_connected_at timestamptz := NULL;
  v_chave_pix text := NULL;
  v_tipo_chave_pix text := NULL;
  v_has_pix_key boolean := false;
  v_godparent_total numeric := 0;
  v_next_step text := 'completed';
  v_completed_steps int := 1;
  v_provider_next_step text := 'pix';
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
      'step2_complementary_done', true,
      'step3_mp_connected', false,
      'step3_pix_done', false,
      'has_pix_key', false,
      'chave_pix', NULL,
      'tipo_chave_pix', NULL,
      'onboard_completed_at', NULL,
      'welcome_modal_seen_at', NULL,
      'pix_key_completed_at', NULL,
      'mp_linked_at', NULL,
      'has_godparent_commission', false,
      'godparent_commission_total', 0,
      'next_step', 'pix',
      'completed_steps', 0,
      'provider_next_step', 'pix',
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
    COALESCE(u.onboard_completed_at, u.created_at),
    u.welcome_modal_seen_at,
    u.pix_key_completed_at,
    u.mp_linked_at,
    NULLIF(btrim(COALESCE(u.chave_pix, '')), ''),
    NULLIF(btrim(COALESCE(u.tipo_chave_pix, '')), '')
  INTO
    v_onboard_completed_at,
    v_welcome_modal_seen_at,
    v_pix_key_completed_at,
    v_mp_linked_at,
    v_chave_pix,
    v_tipo_chave_pix
  FROM public.usuarios u
  WHERE u.id = v_uid;

  IF v_chave_pix IS NULL THEN
    SELECT NULLIF(btrim(COALESCE(p.pix_key, '')), '')
    INTO v_chave_pix
    FROM public.profiles p
    WHERE p.id = v_uid;
  END IF;

  v_has_pix_key := v_chave_pix IS NOT NULL OR v_pix_key_completed_at IS NOT NULL;

  SELECT ma.connected_at
  INTO v_mp_connected_at
  FROM public.marketplace_accounts ma
  WHERE ma.user_id = v_uid
    AND ma.status = 'CONNECTED'
  ORDER BY ma.connected_at DESC NULLS LAST
  LIMIT 1;

  v_step3_mp_done :=
    v_mp_connected_at IS NOT NULL
    OR v_mp_linked_at IS NOT NULL
    OR public.usuario_possui_mp_conectado(v_uid);

  IF v_step3_mp_done AND v_mp_linked_at IS NULL THEN
    v_mp_linked_at := COALESCE(v_mp_connected_at, now());
  END IF;

  -- Verifica se o usuário já possui comissão de apadrinhamento (> 0) para disparar Step 2 (Chave-Pix)
  BEGIN
    SELECT COALESCE(SUM(sle.amount), 0)
    INTO v_godparent_total
    FROM public.split_ledger_entries sle
    WHERE sle.beneficiary_user_id = v_uid
      AND COALESCE(sle.amount, 0) > 0
      AND lower(COALESCE(sle.status, '')) NOT IN ('cancelled', 'reversed')
      AND (
        lower(COALESCE(sle.beneficiary_type, '')) LIKE '%padrinho%'
        OR lower(COALESCE(sle.beneficiary_type, '')) LIKE '%godparent%'
        OR lower(COALESCE(sle.tipo_repasse, '')) LIKE '%padrinho%'
        OR lower(COALESCE(sle.tipo_repasse, '')) LIKE '%godparent%'
        OR lower(COALESCE(sle.tipo_repasse, '')) LIKE '%apadrinh%'
      );
  EXCEPTION WHEN OTHERS THEN
    v_godparent_total := 0;
  END;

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

  -- Funil de 3 Steps: 1 Onboard -> 2 Chave-Pix -> 3 Vínculo MP
  v_completed_steps := 1 + CASE WHEN v_has_pix_key THEN 1 ELSE 0 END + CASE WHEN v_step3_mp_done THEN 1 ELSE 0 END;

  IF NOT v_has_pix_key THEN
    v_next_step := 'pix';
  ELSIF NOT v_step3_mp_done THEN
    v_next_step := 'mercadopago';
  ELSE
    v_next_step := 'completed';
  END IF;

  v_provider_completed_steps := v_completed_steps;
  v_provider_next_step := v_next_step;

  RETURN jsonb_build_object(
    'user_id', v_uid,
    'step1_initial_done', true,
    'step2_complementary_done', true,
    'step3_mp_connected', v_step3_mp_done,
    'step3_pix_done', v_has_pix_key,
    'has_pix_key', v_has_pix_key,
    'chave_pix', v_chave_pix,
    'tipo_chave_pix', v_tipo_chave_pix,
    'onboard_completed_at', v_onboard_completed_at,
    'welcome_modal_seen_at', v_welcome_modal_seen_at,
    'pix_key_completed_at', v_pix_key_completed_at,
    'mp_linked_at', v_mp_linked_at,
    'has_godparent_commission', (v_godparent_total > 0),
    'godparent_commission_total', v_godparent_total,
    'next_step', v_next_step,
    'completed_steps', v_completed_steps,
    'provider_next_step', v_provider_next_step,
    'provider_completed_steps', v_provider_completed_steps,
    'total_steps', 3,
    'mp_connected_at', COALESCE(v_mp_connected_at, v_mp_linked_at),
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

NOTIFY pgrst, 'reload schema';
