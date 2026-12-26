-- =============================================================================
-- UBT SERVIÇOS — v1.59.0: DIARISTAS — ESCROW (paid_held) + LIBERAÇÃO VIA PIN
-- NO CHECK-IN + TRIGGER ANTI-BYPASS (100% DDL PURA — ZERO SEEDS)
-- =============================================================================
-- Regra fechada pelo fundador:
--   • Cliente paga antecipadamente (payment_status = 'paid_held', repasse_liberado = false).
--   • Diarista valida o PIN de 4 dígitos SOMENTE no Check-in (chegada no imóvel):
--       confirmed -> in_progress, payment_status -> 'paid', repasse_liberado -> true,
--       liberação atômica de pagamentos_split.provider_payout_status = 'paid'.
--   • Check-out (in_progress -> paid/completed) permanece SEM PIN.
--   • Compatibilidade retroativa total com agendamentos históricos.
-- =============================================================================

-- 1) Colunas de liberação de escrow em public.diarista_agendamentos
ALTER TABLE public.diarista_agendamentos
  ADD COLUMN IF NOT EXISTS repasse_liberado boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS repasse_liberado_em timestamptz;

CREATE INDEX IF NOT EXISTS idx_diarista_agendamentos_escrow_state
  ON public.diarista_agendamentos (payment_status, repasse_liberado)
  WHERE payment_status IN ('paid_held', 'paid');

-- 2) Trigger anti-bypass: impede UPDATE direto em campos de escrow/PIN pelo cliente
CREATE OR REPLACE FUNCTION public.guard_diarista_escrow_pin_direct_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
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
     OR NEW.checkin_pin IS DISTINCT FROM OLD.checkin_pin THEN
    RAISE EXCEPTION 'escrow_pin_bypass_forbidden: liberacao de pagamento retido exige validacao do PIN no check-in via RPC'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.payment_status = 'paid_held' AND NEW.payment_status IS DISTINCT FROM OLD.payment_status THEN
    RAISE EXCEPTION 'escrow_pin_bypass_forbidden: pagamento retido so pode ser liberado apos validacao do PIN no check-in'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.status = 'paid' AND OLD.status IS DISTINCT FROM 'paid' THEN
    RAISE EXCEPTION 'escrow_pin_bypass_forbidden: promocao direta para paid bloqueada; valide o PIN via RPC'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.payment_status = 'paid_held'
     AND coalesce(OLD.repasse_liberado, false) = false
     AND NEW.status = 'in_progress'
     AND OLD.status IS DISTINCT FROM 'in_progress' THEN
    RAISE EXCEPTION 'escrow_pin_bypass_forbidden: inicio de servico pago retido exige validacao do PIN no check-in'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_guard_diarista_escrow_pin ON public.diarista_agendamentos;
CREATE TRIGGER trg_guard_diarista_escrow_pin
  BEFORE UPDATE ON public.diarista_agendamentos
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_diarista_escrow_pin_direct_update();

-- 3) confirm_diarista_agendamento: marca app.escrow_pin_rpc e mantém sigilo de checkin_pin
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

  PERFORM set_config('app.escrow_pin_rpc', 'true', true);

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
    confirmed_at = COALESCE(confirmed_at, now()),
    checkin_pin = COALESCE(NULLIF(checkin_pin, ''), public.generate_diarista_checkin_pin()),
    updated_at = now()
  WHERE id = p_agendamento_id
  RETURNING * INTO v_ag;

  RETURN (to_jsonb(v_ag) - 'checkin_pin') || jsonb_build_object('ok', true);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.confirm_diarista_agendamento(uuid) TO authenticated;

-- 4) checkin_diarista_agendamento(uuid, text): valida PIN de 4 dígitos no check-in,
--    bloqueia após 5 tentativas (override Admin) e libera escrow atomicamente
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
  v_max_attempts constant integer := 5;
  v_now timestamptz := now();
  v_is_escrow_held boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  PERFORM set_config('app.escrow_pin_rpc', 'true', true);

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

  -- Idempotência se já iniciou/liberou
  IF v_ag.status IN ('in_progress', 'completed', 'paid') AND v_ag.pin_verified_at IS NOT NULL THEN
    RETURN (to_jsonb(v_ag) - 'checkin_pin') || jsonb_build_object(
      'ok', true,
      'already_checked_in', true,
      'escrow_released', COALESCE(v_ag.repasse_liberado, false)
    );
  END IF;

  IF v_ag.status <> 'confirmed' THEN
    RAISE EXCEPTION 'Check-in só pode ser feito para agendamentos confirmados (status atual: %).', v_ag.status
      USING ERRCODE = '22023';
  END IF;

  IF v_ag.data <> v_today_ubatuba AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Check-in liberado apenas na data do serviço (% no fuso de Ubatuba/SP).', v_ag.data
      USING ERRCODE = '22023';
  END IF;

  -- Trava de segurança após 5 tentativas incorretas (somente Admin pode sobrepor)
  IF COALESCE(v_ag.pin_attempts, 0) >= v_max_attempts AND NOT public.is_admin() THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'pin_locked',
      'message', 'PIN bloqueado após 5 tentativas incorretas. Acione o suporte UBT.',
      'pin_attempts', v_ag.pin_attempts,
      'attempts_remaining', 0
    );
  END IF;

  -- Validação obrigatória do PIN de 4 dígitos fornecido pelo cliente
  IF v_ag.checkin_pin IS NOT NULL THEN
    IF length(v_clean_pin) <> 4 OR v_clean_pin <> v_ag.checkin_pin THEN
      UPDATE public.diarista_agendamentos
      SET
        pin_attempts = COALESCE(pin_attempts, 0) + 1,
        updated_at = v_now
      WHERE id = p_agendamento_id
      RETURNING pin_attempts INTO v_attempts;

      RETURN jsonb_build_object(
        'ok', false,
        'error', 'invalid_checkin_pin',
        'message', 'Código PIN incorreto. Solicite os 4 dígitos exibidos no app do cliente.',
        'pin_attempts', COALESCE(v_attempts, 1),
        'attempts_remaining', GREATEST(0, v_max_attempts - COALESCE(v_attempts, 1))
      );
    END IF;
  END IF;

  v_is_escrow_held := (lower(COALESCE(v_ag.payment_status, '')) = 'paid_held');

  UPDATE public.diarista_agendamentos
  SET
    status = 'in_progress',
    checkin_at = COALESCE(checkin_at, v_now),
    started_at = COALESCE(started_at, v_now),
    pin_verified_at = v_now,
    payment_status = CASE WHEN v_is_escrow_held THEN 'paid' ELSE payment_status END,
    repasse_liberado = CASE WHEN v_is_escrow_held THEN true ELSE repasse_liberado END,
    repasse_liberado_em = CASE WHEN v_is_escrow_held THEN v_now ELSE repasse_liberado_em END,
    updated_at = v_now
  WHERE id = p_agendamento_id
  RETURNING * INTO v_ag;

  -- Liberação atômica do repasse no ledger pagamentos_split quando pagamento estava retido
  IF v_is_escrow_held THEN
    UPDATE public.pagamentos_split
    SET
      provider_payout_status = 'paid',
      updated_at = v_now
    WHERE service_id = p_agendamento_id::text
      AND lower(COALESCE(service_type, '')) IN ('diarista', 'diaristas')
      AND provider_payout_status = 'pending';
  END IF;

  RETURN (to_jsonb(v_ag) - 'checkin_pin') || jsonb_build_object(
    'ok', true,
    'escrow_released', v_is_escrow_held
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.checkin_diarista_agendamento(uuid, text) TO authenticated;

-- 5) Alias canônico para paridade de nomenclatura com Mototaxi/Carros/Ambulantes/Barcos
CREATE OR REPLACE FUNCTION public.confirm_diarista_pin_and_release_escrow(
  p_agendamento_id uuid,
  p_pin text
)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT public.checkin_diarista_agendamento(p_agendamento_id, p_pin);
$$;

GRANT EXECUTE ON FUNCTION public.confirm_diarista_pin_and_release_escrow(uuid, text) TO authenticated;

-- 6) checkout_diarista_agendamento(uuid) — SEM PIN
--    Se pagamento já foi liberado via Escrow no check-in, conclui direto como 'paid';
--    caso contrário (legado pós-serviço), conclui como 'completed'.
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
  v_now timestamptz := now();
  v_next_status text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  PERFORM set_config('app.escrow_pin_rpc', 'true', true);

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

  v_next_status := CASE
    WHEN COALESCE(v_ag.repasse_liberado, false) = true
         AND lower(COALESCE(v_ag.payment_status, '')) = 'paid'
    THEN 'paid'
    ELSE 'completed'
  END;

  UPDATE public.diarista_agendamentos
  SET
    status = v_next_status,
    checkout_at = v_now,
    completed_at = COALESCE(completed_at, v_now),
    updated_at = v_now
  WHERE id = p_agendamento_id
  RETURNING * INTO v_ag;

  RETURN (to_jsonb(v_ag) - 'checkin_pin') || jsonb_build_object('ok', true);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.checkout_diarista_agendamento(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
