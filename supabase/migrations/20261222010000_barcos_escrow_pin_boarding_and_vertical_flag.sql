-- =============================================================================
-- v1.56.1: Barcos — Escrow (Pagamento Retido + Liberação via PIN no Embarque),
-- Endereço/Contato de Embarque no Táxi Boat e Toggle Admin ON/OFF (vertical_feature_flags).
-- 100% DDL/config pura (ZERO seeds de embarcações, roteiros, rotas, reservas ou usuários).
-- =============================================================================

-- 1. Colunas de endereço exato de embarque e contato de confirmação em barco_embarcacoes
ALTER TABLE public.barco_embarcacoes
  ADD COLUMN IF NOT EXISTS endereco_embarque text,
  ADD COLUMN IF NOT EXISTS contato_confirmacao text;

-- 2. Colunas de escrow / liberação por PIN em barco_reservas
ALTER TABLE public.barco_reservas
  ADD COLUMN IF NOT EXISTS repasse_liberado boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS repasse_liberado_em timestamptz,
  ADD COLUMN IF NOT EXISTS pin_validado_em timestamptz,
  ADD COLUMN IF NOT EXISTS pin_attempts integer NOT NULL DEFAULT 0;

-- 3. Garantir entrada de feature flag do sistema para 'barcos' em vertical_feature_flags
--    e atualizar admin_set_vertical_active_status para normalizar 'barco' -> 'barcos'
INSERT INTO public.vertical_feature_flags (vertical_key, label, is_active)
VALUES ('barcos', 'Barcos', true)
ON CONFLICT (vertical_key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.admin_set_vertical_active_status(
  p_vertical_key text,
  p_is_active boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_email text;
  v_uid uuid;
  v_auth_uid_valid uuid;
  v_normalized_key text;
  v_row public.vertical_feature_flags%ROWTYPE;
BEGIN
  v_email := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_uid := auth.uid();

  IF v_email = '' AND v_uid IS NOT NULL THEN
    SELECT lower(email) INTO v_email
    FROM auth.users
    WHERE id = v_uid
    LIMIT 1;
  END IF;

  IF NOT (public.is_admin() OR v_email = 'fepasantander@gmail.com') THEN
    RAISE EXCEPTION 'permission_denied: somente Super Admin pode alterar o status da categoria'
      USING ERRCODE = '42501';
  END IF;

  IF p_is_active IS NULL THEN
    RAISE EXCEPTION 'invalid_argument: p_is_active nao pode ser nulo'
      USING ERRCODE = '22023';
  END IF;

  v_normalized_key := lower(trim(coalesce(p_vertical_key, '')));
  v_normalized_key := CASE v_normalized_key
    WHEN 'coleta_seletiva' THEN 'coco_cia'
    WHEN 'coleta-seletiva' THEN 'coco_cia'
    WHEN 'coco' THEN 'coco_cia'
    WHEN 'cocoecia' THEN 'coco_cia'
    WHEN 'mototaxistas' THEN 'mototaxi'
    WHEN 'arte-cultura' THEN 'arte_cultura'
    WHEN 'casa-reparos' THEN 'casa_reparos'
    WHEN 'esportes-bem-estar' THEN 'esportes_bem_estar'
    WHEN 'barco' THEN 'barcos'
    WHEN 'carro' THEN 'carros'
    WHEN 'ambulante' THEN 'ambulantes'
    WHEN 'diarista' THEN 'diaristas'
    WHEN 'adega' THEN 'adegas'
    WHEN 'pizza' THEN 'pizzas'
    WHEN 'pet' THEN 'pets'
    ELSE v_normalized_key
  END;

  IF v_uid IS NOT NULL AND EXISTS (SELECT 1 FROM auth.users WHERE id = v_uid) THEN
    v_auth_uid_valid := v_uid;
  ELSE
    v_auth_uid_valid := NULL;
  END IF;

  UPDATE public.vertical_feature_flags
  SET
    is_active = p_is_active,
    updated_at = now(),
    updated_by = v_auth_uid_valid
  WHERE vertical_key = v_normalized_key
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'vertical_not_found: categoria "%" nao cadastrada em vertical_feature_flags', coalesce(p_vertical_key, '')
      USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object(
    'vertical_key', v_row.vertical_key,
    'label', v_row.label,
    'is_active', v_row.is_active,
    'updated_at', v_row.updated_at,
    'updated_by', v_row.updated_by
  );
END;
$function$;

-- 4. RPC SECURITY DEFINER para validar PIN de 4 dígitos no embarque/entrega e liberar escrow
CREATE OR REPLACE FUNCTION public.confirm_barco_pin_and_release_escrow(
  p_reserva_id uuid,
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
  v_booking public.barco_reservas%ROWTYPE;
  v_now timestamptz := now();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'unauthorized: sessao obrigatoria' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_booking
  FROM public.barco_reservas
  WHERE id = p_reserva_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'booking_not_found');
  END IF;

  IF v_booking.prestador_id <> v_uid AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'forbidden: somente o comandante da embarcacao pode validar o PIN'
      USING ERRCODE = '42501';
  END IF;

  IF v_booking.status = 'cancelled' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'booking_cancelled');
  END IF;

  IF v_booking.status = 'completed' AND v_booking.repasse_liberado = true THEN
    RETURN jsonb_build_object(
      'ok', true,
      'already_completed', true,
      'status', 'completed',
      'payment_status', 'paid',
      'repasse_liberado', true,
      'pin_validado_em', v_booking.pin_validado_em
    );
  END IF;

  IF coalesce(v_booking.payment_status, '') NOT IN ('paid_held', 'paid') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'payment_not_confirmed');
  END IF;

  IF length(v_clean_pin) <> 4 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_pin_format');
  END IF;

  IF coalesce(trim(v_booking.delivery_pin), '') <> '' AND trim(v_booking.delivery_pin) <> v_clean_pin THEN
    UPDATE public.barco_reservas
       SET pin_attempts = coalesce(pin_attempts, 0) + 1,
           updated_at = v_now
     WHERE id = p_reserva_id;

    RETURN jsonb_build_object(
      'ok', false,
      'error', 'invalid_pin',
      'pin_attempts', coalesce(v_booking.pin_attempts, 0) + 1
    );
  END IF;

  UPDATE public.barco_reservas
     SET status = 'completed',
         payment_status = 'paid',
         repasse_liberado = true,
         repasse_liberado_em = v_now,
         pin_validado_em = v_now,
         updated_at = v_now
   WHERE id = p_reserva_id;

  -- Liberar repasse em pagamentos_split quando pendente
  UPDATE public.pagamentos_split
     SET provider_payout_status = 'paid',
         updated_at = v_now
   WHERE service_type IN ('barcos', 'barco')
     AND service_id = p_reserva_id
     AND provider_payout_status = 'pending';

  RETURN jsonb_build_object(
    'ok', true,
    'status', 'completed',
    'payment_status', 'paid',
    'repasse_liberado', true,
    'repasse_liberado_em', v_now,
    'pin_validado_em', v_now
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.confirm_barco_pin_and_release_escrow(uuid, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
