-- ============================================================================
-- Migration: 20261129110000_association_mp_status_rpc.sql
-- Version: v1.14.1-activation-kyc-vault-gates-and-option-a
-- Scope:
--   RPC SECURITY DEFINER `public.get_association_mp_status(p_associacao_id uuid)`
--   para consulta segura sob RLS do vínculo Mercado Pago de uma Associação
--   (via `associations.marketplace_account_id` ou conta `CONNECTED` do `gestor_user_id`),
--   sem expor tokens e sem alterar o contrato das 4 RPCs `admin_get_*_associacao_overview`.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_association_mp_status(p_associacao_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_uid uuid := public.resolve_my_canonical_usuario_id();
  v_assoc record;
  v_mp record;
  v_allowed boolean := false;
BEGIN
  IF p_associacao_id IS NULL THEN
    RETURN jsonb_build_object(
      'connected', false,
      'source', NULL,
      'mercado_pago_user_id', NULL,
      'connected_at', NULL,
      'ambiente', NULL
    );
  END IF;

  SELECT a.id, a.marketplace_account_id, a.gestor_user_id
  INTO v_assoc
  FROM public.associations a
  WHERE a.id = p_associacao_id
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'connected', false,
      'source', NULL,
      'mercado_pago_user_id', NULL,
      'connected_at', NULL,
      'ambiente', NULL
    );
  END IF;

  -- Autorização: admin/superadmin/operator, gestor direto da associação ou usuário com role associacao vinculado a esta associação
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
    RAISE EXCEPTION 'Permissão negada para consultar vínculo Mercado Pago desta associação.' USING ERRCODE = '42501';
  END IF;

  -- 1. Preferência: marketplace_account_id diretamente vinculado à associação
  IF v_assoc.marketplace_account_id IS NOT NULL THEN
    SELECT ma.mercado_pago_user_id, ma.connected_at, ma.ambiente
    INTO v_mp
    FROM public.marketplace_accounts ma
    WHERE ma.id = v_assoc.marketplace_account_id
      AND ma.status = 'CONNECTED'
    LIMIT 1;

    IF FOUND THEN
      RETURN jsonb_build_object(
        'connected', true,
        'source', 'association',
        'mercado_pago_user_id', v_mp.mercado_pago_user_id,
        'connected_at', v_mp.connected_at,
        'ambiente', v_mp.ambiente
      );
    END IF;
  END IF;

  -- 2. Fallback: conta Mercado Pago CONNECTED do gestor_user_id da associação
  IF v_assoc.gestor_user_id IS NOT NULL THEN
    SELECT ma.mercado_pago_user_id, ma.connected_at, ma.ambiente
    INTO v_mp
    FROM public.marketplace_accounts ma
    WHERE ma.user_id = v_assoc.gestor_user_id
      AND ma.status = 'CONNECTED'
    ORDER BY ma.connected_at DESC NULLS LAST
    LIMIT 1;

    IF FOUND THEN
      RETURN jsonb_build_object(
        'connected', true,
        'source', 'gestor',
        'mercado_pago_user_id', v_mp.mercado_pago_user_id,
        'connected_at', v_mp.connected_at,
        'ambiente', v_mp.ambiente
      );
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'connected', false,
    'source', NULL,
    'mercado_pago_user_id', NULL,
    'connected_at', NULL,
    'ambiente', NULL
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_association_mp_status(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
