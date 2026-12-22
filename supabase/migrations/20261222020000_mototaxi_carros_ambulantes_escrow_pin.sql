-- =============================================================================
-- v1.57.0: Fase 2 Escrow + PIN de 4 dígitos — Mototaxistas, Carros e Ambulantes
-- 100% DDL pura (ZERO seeds de usuários, corridas, pedidos ou lojas).
-- Compatibilidade retroativa total com corridas e pedidos históricos.
-- =============================================================================

-- 1. Colunas de Escrow, PIN e vínculo NFS-e em mototaxi_corridas
ALTER TABLE public.mototaxi_corridas
  ADD COLUMN IF NOT EXISTS payment_status text,
  ADD COLUMN IF NOT EXISTS repasse_liberado boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS repasse_liberado_em timestamptz,
  ADD COLUMN IF NOT EXISTS delivery_pin text,
  ADD COLUMN IF NOT EXISTS pin_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pin_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS nfse_emissao_id uuid,
  ADD COLUMN IF NOT EXISTS nfse_dispatch_status text;

-- 2. Colunas de Escrow, PIN e vínculo NFS-e em carro_corridas
ALTER TABLE public.carro_corridas
  ADD COLUMN IF NOT EXISTS payment_status text,
  ADD COLUMN IF NOT EXISTS repasse_liberado boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS repasse_liberado_em timestamptz,
  ADD COLUMN IF NOT EXISTS delivery_pin text,
  ADD COLUMN IF NOT EXISTS pin_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pin_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS nfse_emissao_id uuid,
  ADD COLUMN IF NOT EXISTS nfse_dispatch_status text;

-- 3. Colunas de Escrow, PIN e vínculo NFS-e em pedidos (Ambulantes)
--    (payment_status já existe em public.pedidos; ADD COLUMN IF NOT EXISTS é idempotente)
ALTER TABLE public.pedidos
  ADD COLUMN IF NOT EXISTS payment_status text,
  ADD COLUMN IF NOT EXISTS repasse_liberado boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS repasse_liberado_em timestamptz,
  ADD COLUMN IF NOT EXISTS delivery_pin text,
  ADD COLUMN IF NOT EXISTS pin_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pin_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS nfse_emissao_id uuid,
  ADD COLUMN IF NOT EXISTS nfse_dispatch_status text;

-- 4. Guarda anti-bypass: impede que clientes autenticados liberem escrow,
--    alterem delivery_pin ou concluam diretamente sem validar o PIN via RPC.
--    Autoriza apenas: RPC SECURITY DEFINER (app.escrow_pin_rpc = 'true'),
--    service_role / postgres (Edge Functions) e Super Admin (public.is_admin()).
CREATE OR REPLACE FUNCTION public.guard_escrow_pin_direct_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_is_rpc boolean := coalesce(current_setting('app.escrow_pin_rpc', true), '') = 'true';
  v_is_privileged boolean :=
    current_user IN ('postgres', 'service_role', 'supabase_admin')
    OR coalesce(auth.role(), '') = 'service_role';
BEGIN
  IF v_is_rpc OR v_is_privileged OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.repasse_liberado IS DISTINCT FROM OLD.repasse_liberado
     OR NEW.repasse_liberado_em IS DISTINCT FROM OLD.repasse_liberado_em
     OR NEW.pin_verified_at IS DISTINCT FROM OLD.pin_verified_at
     OR NEW.delivery_pin IS DISTINCT FROM OLD.delivery_pin THEN
    RAISE EXCEPTION 'escrow_pin_bypass_forbidden: liberacao de pagamento retido exige validacao do PIN via RPC'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.payment_status = 'paid_held' AND NEW.payment_status IS DISTINCT FROM OLD.payment_status THEN
    RAISE EXCEPTION 'escrow_pin_bypass_forbidden: pagamento retido so pode ser liberado apos validacao do PIN'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.status = 'paid' AND OLD.status IS DISTINCT FROM 'paid' THEN
    RAISE EXCEPTION 'escrow_pin_bypass_forbidden: promocao direta para paid bloqueada; valide o PIN via RPC'
      USING ERRCODE = '42501';
  END IF;

  IF TG_TABLE_NAME = 'pedidos'
     AND OLD.payment_status = 'paid_held'
     AND coalesce(OLD.repasse_liberado, false) = false
     AND NEW.status = 'completed'
     AND OLD.status IS DISTINCT FROM 'completed' THEN
    RAISE EXCEPTION 'escrow_pin_bypass_forbidden: pedido pago retido exige validacao do PIN para conclusao'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_guard_mototaxi_escrow_pin ON public.mototaxi_corridas;
CREATE TRIGGER trg_guard_mototaxi_escrow_pin
  BEFORE UPDATE ON public.mototaxi_corridas
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_escrow_pin_direct_update();

DROP TRIGGER IF EXISTS trg_guard_carro_escrow_pin ON public.carro_corridas;
CREATE TRIGGER trg_guard_carro_escrow_pin
  BEFORE UPDATE ON public.carro_corridas
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_escrow_pin_direct_update();

DROP TRIGGER IF EXISTS trg_guard_pedidos_escrow_pin ON public.pedidos;
CREATE TRIGGER trg_guard_pedidos_escrow_pin
  BEFORE UPDATE ON public.pedidos
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_escrow_pin_direct_update();

-- 5. RPC SECURITY DEFINER — Mototáxi: validar PIN de 4 dígitos e liberar escrow
CREATE OR REPLACE FUNCTION public.confirm_mototaxi_pin_and_release_escrow(
  p_corrida_id uuid,
  p_pin text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_clean_pin text := regexp_replace(coalesce(p_pin, ''), '\D', '', 'g');
  v_ride public.mototaxi_corridas%ROWTYPE;
  v_now timestamptz := now();
  v_attempts integer;
  v_max_attempts constant integer := 5;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'unauthorized: sessao obrigatoria' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_ride
  FROM public.mototaxi_corridas
  WHERE id = p_corrida_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ride_not_found');
  END IF;

  IF v_ride.prestador_id <> v_uid AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'forbidden: somente o mototaxista da corrida ou admin pode validar o PIN'
      USING ERRCODE = '42501';
  END IF;

  IF v_ride.status = 'cancelled' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ride_cancelled');
  END IF;

  -- Idempotência (incluindo corridas históricas anteriores à v1.57.0 já marcadas como paid)
  IF v_ride.repasse_liberado = true
     OR (v_ride.status = 'paid' AND coalesce(v_ride.payment_status, '') <> 'paid_held') THEN
    RETURN jsonb_build_object(
      'ok', true,
      'already_completed', true,
      'status', 'paid',
      'payment_status', 'paid',
      'repasse_liberado', true,
      'repasse_liberado_em', coalesce(v_ride.repasse_liberado_em, v_ride.updated_at),
      'pin_verified_at', v_ride.pin_verified_at
    );
  END IF;

  IF coalesce(v_ride.payment_status, '') NOT IN ('paid_held', 'paid') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'payment_not_confirmed');
  END IF;

  IF coalesce(v_ride.pin_attempts, 0) >= v_max_attempts AND NOT public.is_admin() THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'pin_locked',
      'pin_attempts', coalesce(v_ride.pin_attempts, 0),
      'remaining_attempts', 0,
      'max_attempts', v_max_attempts
    );
  END IF;

  IF length(v_clean_pin) <> 4 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_pin_format');
  END IF;

  PERFORM set_config('app.escrow_pin_rpc', 'true', true);

  IF coalesce(trim(v_ride.delivery_pin), '') <> '' AND trim(v_ride.delivery_pin) <> v_clean_pin THEN
    v_attempts := coalesce(v_ride.pin_attempts, 0) + 1;
    UPDATE public.mototaxi_corridas
       SET pin_attempts = v_attempts,
           updated_at = v_now
     WHERE id = p_corrida_id;

    RETURN jsonb_build_object(
      'ok', false,
      'error', CASE WHEN v_attempts >= v_max_attempts THEN 'pin_locked' ELSE 'invalid_pin' END,
      'pin_attempts', v_attempts,
      'remaining_attempts', greatest(0, v_max_attempts - v_attempts),
      'max_attempts', v_max_attempts
    );
  END IF;

  UPDATE public.mototaxi_corridas
     SET status = 'paid',
         payment_status = 'paid',
         repasse_liberado = true,
         repasse_liberado_em = v_now,
         pin_verified_at = v_now,
         updated_at = v_now
   WHERE id = p_corrida_id;

  UPDATE public.pagamentos_split
     SET provider_payout_status = 'paid',
         updated_at = v_now
   WHERE service_type = 'mototaxi'
     AND service_id = p_corrida_id
     AND provider_payout_status = 'pending';

  RETURN jsonb_build_object(
    'ok', true,
    'status', 'paid',
    'payment_status', 'paid',
    'repasse_liberado', true,
    'repasse_liberado_em', v_now,
    'pin_verified_at', v_now
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.confirm_mototaxi_pin_and_release_escrow(uuid, text) TO authenticated;

-- 6. RPC SECURITY DEFINER — Carros: validar PIN de 4 dígitos e liberar escrow
CREATE OR REPLACE FUNCTION public.confirm_carro_pin_and_release_escrow(
  p_corrida_id uuid,
  p_pin text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_clean_pin text := regexp_replace(coalesce(p_pin, ''), '\D', '', 'g');
  v_ride public.carro_corridas%ROWTYPE;
  v_now timestamptz := now();
  v_attempts integer;
  v_max_attempts constant integer := 5;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'unauthorized: sessao obrigatoria' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_ride
  FROM public.carro_corridas
  WHERE id = p_corrida_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ride_not_found');
  END IF;

  IF v_ride.prestador_id <> v_uid AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'forbidden: somente o motorista da corrida ou admin pode validar o PIN'
      USING ERRCODE = '42501';
  END IF;

  IF v_ride.status = 'cancelled' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ride_cancelled');
  END IF;

  IF v_ride.repasse_liberado = true
     OR (v_ride.status = 'paid' AND coalesce(v_ride.payment_status, '') <> 'paid_held') THEN
    RETURN jsonb_build_object(
      'ok', true,
      'already_completed', true,
      'status', 'paid',
      'payment_status', 'paid',
      'repasse_liberado', true,
      'repasse_liberado_em', coalesce(v_ride.repasse_liberado_em, v_ride.updated_at),
      'pin_verified_at', v_ride.pin_verified_at
    );
  END IF;

  IF coalesce(v_ride.payment_status, '') NOT IN ('paid_held', 'paid') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'payment_not_confirmed');
  END IF;

  IF coalesce(v_ride.pin_attempts, 0) >= v_max_attempts AND NOT public.is_admin() THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'pin_locked',
      'pin_attempts', coalesce(v_ride.pin_attempts, 0),
      'remaining_attempts', 0,
      'max_attempts', v_max_attempts
    );
  END IF;

  IF length(v_clean_pin) <> 4 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_pin_format');
  END IF;

  PERFORM set_config('app.escrow_pin_rpc', 'true', true);

  IF coalesce(trim(v_ride.delivery_pin), '') <> '' AND trim(v_ride.delivery_pin) <> v_clean_pin THEN
    v_attempts := coalesce(v_ride.pin_attempts, 0) + 1;
    UPDATE public.carro_corridas
       SET pin_attempts = v_attempts,
           updated_at = v_now
     WHERE id = p_corrida_id;

    RETURN jsonb_build_object(
      'ok', false,
      'error', CASE WHEN v_attempts >= v_max_attempts THEN 'pin_locked' ELSE 'invalid_pin' END,
      'pin_attempts', v_attempts,
      'remaining_attempts', greatest(0, v_max_attempts - v_attempts),
      'max_attempts', v_max_attempts
    );
  END IF;

  UPDATE public.carro_corridas
     SET status = 'paid',
         payment_status = 'paid',
         repasse_liberado = true,
         repasse_liberado_em = v_now,
         pin_verified_at = v_now,
         updated_at = v_now
   WHERE id = p_corrida_id;

  UPDATE public.pagamentos_split
     SET provider_payout_status = 'paid',
         updated_at = v_now
   WHERE service_type = 'carro'
     AND service_id = p_corrida_id
     AND provider_payout_status = 'pending';

  RETURN jsonb_build_object(
    'ok', true,
    'status', 'paid',
    'payment_status', 'paid',
    'repasse_liberado', true,
    'repasse_liberado_em', v_now,
    'pin_verified_at', v_now
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.confirm_carro_pin_and_release_escrow(uuid, text) TO authenticated;

-- 7. RPC SECURITY DEFINER — Ambulantes: validar PIN de 4 dígitos e liberar escrow
CREATE OR REPLACE FUNCTION public.confirm_ambulante_pin_and_release_escrow(
  p_pedido_id uuid,
  p_pin text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_clean_pin text := regexp_replace(coalesce(p_pin, ''), '\D', '', 'g');
  v_order public.pedidos%ROWTYPE;
  v_now timestamptz := now();
  v_attempts integer;
  v_max_attempts constant integer := 5;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'unauthorized: sessao obrigatoria' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_order
  FROM public.pedidos
  WHERE id = p_pedido_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'order_not_found');
  END IF;

  IF v_order.prestador_id <> v_uid AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'forbidden: somente o ambulante responsavel ou admin pode validar o PIN'
      USING ERRCODE = '42501';
  END IF;

  IF v_order.status = 'cancelled' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'order_cancelled');
  END IF;

  IF v_order.repasse_liberado = true
     OR (v_order.status = 'paid' AND coalesce(v_order.payment_status, '') <> 'paid_held') THEN
    RETURN jsonb_build_object(
      'ok', true,
      'already_completed', true,
      'status', 'paid',
      'payment_status', 'paid',
      'repasse_liberado', true,
      'repasse_liberado_em', coalesce(v_order.repasse_liberado_em, v_order.updated_at),
      'pin_verified_at', v_order.pin_verified_at
    );
  END IF;

  IF coalesce(v_order.payment_status, '') NOT IN ('paid_held', 'paid') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'payment_not_confirmed');
  END IF;

  IF coalesce(v_order.pin_attempts, 0) >= v_max_attempts AND NOT public.is_admin() THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'pin_locked',
      'pin_attempts', coalesce(v_order.pin_attempts, 0),
      'remaining_attempts', 0,
      'max_attempts', v_max_attempts
    );
  END IF;

  IF length(v_clean_pin) <> 4 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_pin_format');
  END IF;

  PERFORM set_config('app.escrow_pin_rpc', 'true', true);

  IF coalesce(trim(v_order.delivery_pin), '') <> '' AND trim(v_order.delivery_pin) <> v_clean_pin THEN
    v_attempts := coalesce(v_order.pin_attempts, 0) + 1;
    UPDATE public.pedidos
       SET pin_attempts = v_attempts,
           updated_at = v_now
     WHERE id = p_pedido_id;

    RETURN jsonb_build_object(
      'ok', false,
      'error', CASE WHEN v_attempts >= v_max_attempts THEN 'pin_locked' ELSE 'invalid_pin' END,
      'pin_attempts', v_attempts,
      'remaining_attempts', greatest(0, v_max_attempts - v_attempts),
      'max_attempts', v_max_attempts
    );
  END IF;

  UPDATE public.pedidos
     SET status = 'paid',
         payment_status = 'paid',
         repasse_liberado = true,
         repasse_liberado_em = v_now,
         pin_verified_at = v_now,
         completed_at = COALESCE(completed_at, v_now),
         paid_at = COALESCE(paid_at, v_now),
         updated_at = v_now
   WHERE id = p_pedido_id;

  UPDATE public.pagamentos_split
     SET provider_payout_status = 'paid',
         updated_at = v_now
   WHERE service_type = 'ambulante'
     AND service_id = p_pedido_id
     AND provider_payout_status = 'pending';

  RETURN jsonb_build_object(
    'ok', true,
    'status', 'paid',
    'payment_status', 'paid',
    'repasse_liberado', true,
    'repasse_liberado_em', v_now,
    'pin_verified_at', v_now
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.confirm_ambulante_pin_and_release_escrow(uuid, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
