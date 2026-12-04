-- ============================================================================
-- Migration: 20261204190000_add_prestador_role_to_association_memberships.sql
-- Version:   v1.19.0-unify-prestador-in-colaboradores-droplist
-- Goals:
--   1. Expand public.association_memberships.role CHECK constraint to accept:
--      ('gestao', 'gerencia', 'colaborador', 'prestador').
--   2. Update RPCs:
--      - admin_upsert_association_membership (gerencia manages colaborador+prestador;
--        auto-syncs coleta_seletiva prestadores to coco_colaboradores for Frota)
--      - admin_remove_association_membership (gerencia removes colaborador+prestador;
--        auto-deactivates coleta_seletiva prestador in coco_colaboradores)
--      - admin_resolve_association_unlink (gerencia resolves colaborador+prestador)
--      - get_my_access_context (prestador does NOT grant has_admin_access = true)
--      - admin_list_association_collaborators (lists all 4 roles ordered by hierarchy)
--   3. Idempotent backfill of active perfil='prestador' rows from
--      public.coco_colaboradores into public.association_memberships.
-- ============================================================================

-- 1. Expand CHECK constraint on public.association_memberships.role
ALTER TABLE public.association_memberships
  DROP CONSTRAINT IF EXISTS association_memberships_role_check;

ALTER TABLE public.association_memberships
  ADD CONSTRAINT association_memberships_role_check
  CHECK (role = ANY (ARRAY['gestao'::text, 'gerencia'::text, 'colaborador'::text, 'prestador'::text]));

-- 2A. public.get_my_access_context()
CREATE OR REPLACE FUNCTION public.get_my_access_context()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := COALESCE(public.resolve_my_canonical_usuario_id(), auth.uid());
  v_auth_email text := lower(COALESCE(auth.jwt() ->> 'email', ''));
  v_u record;
  v_is_cnpj boolean := false;
  v_global_role text := 'usuario';
  v_memberships jsonb := '[]'::jsonb;
  v_pending_unlinks jsonb := '[]'::jsonb;
  v_has_admin_membership boolean := false;
  v_has_admin_access boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object(
      'user_id', NULL,
      'email', NULL,
      'nome', NULL,
      'tipo_pessoa', 'PF',
      'is_cnpj', false,
      'global_role', 'usuario',
      'has_admin_access', false,
      'has_app_access', true,
      'memberships', '[]'::jsonb,
      'pending_unlink_requests', '[]'::jsonb
    );
  END IF;

  SELECT
    u.id,
    COALESCE(NULLIF(trim(u.email), ''), v_auth_email) AS email,
    COALESCE(NULLIF(trim(u.nome), ''), NULLIF(trim(u.razao_social), ''), split_part(COALESCE(u.email, v_auth_email), '@', 1), 'Usuário') AS nome,
    u.tipo_pessoa,
    u.cnpj,
    u.role,
    u.metadata
  INTO v_u
  FROM public.usuarios u
  WHERE u.id = v_uid
  LIMIT 1;

  IF NOT FOUND THEN
    IF v_auth_email = '' THEN
      SELECT lower(email) INTO v_auth_email FROM auth.users WHERE id = auth.uid();
    END IF;
    v_global_role := CASE WHEN v_auth_email = 'ubt.servicos@gmail.com' THEN 'super_admin' ELSE 'usuario' END;
    RETURN jsonb_build_object(
      'user_id', v_uid,
      'email', NULLIF(v_auth_email, ''),
      'nome', split_part(COALESCE(v_auth_email, 'usuario'), '@', 1),
      'tipo_pessoa', 'PF',
      'is_cnpj', false,
      'global_role', v_global_role,
      'has_admin_access', v_global_role <> 'usuario',
      'has_app_access', true,
      'memberships', '[]'::jsonb,
      'pending_unlink_requests', '[]'::jsonb
    );
  END IF;

  v_is_cnpj := (
    upper(COALESCE(v_u.tipo_pessoa, '')) = 'PJ'
    OR NULLIF(trim(COALESCE(v_u.cnpj, '')), '') IS NOT NULL
    OR lower(COALESCE(v_u.metadata->>'tipo_cadastro', '')) = 'pj'
  );

  v_global_role := CASE
    WHEN lower(COALESCE(v_u.email, '')) = 'ubt.servicos@gmail.com' THEN 'super_admin'
    ELSE public.normalize_global_role(v_u.role)
  END;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'membership_id', m.id,
        'associacao_id', m.associacao_id,
        'associacao_nome', COALESCE(NULLIF(trim(a.nome), ''), a.name, 'Associação'),
        'categoria', public.normalize_association_categoria(m.categoria),
        'role', m.role
      )
      ORDER BY
        CASE m.role WHEN 'gestao' THEN 1 WHEN 'gerencia' THEN 2 WHEN 'colaborador' THEN 3 ELSE 4 END,
        COALESCE(NULLIF(trim(a.nome), ''), a.name) ASC
    ),
    '[]'::jsonb
  )
  INTO v_memberships
  FROM public.association_memberships m
  JOIN public.associations a ON a.id = m.associacao_id
  WHERE m.user_id = v_u.id
    AND m.is_active = true;

  -- Apenas papéis administrativos (gestao, gerencia, colaborador) concedem acesso ao painel Admin;
  -- o papel 'prestador' atua na ponta pelo App e NÃO concede has_admin_access.
  SELECT EXISTS (
    SELECT 1
    FROM public.association_memberships m
    WHERE m.user_id = v_u.id
      AND m.is_active = true
      AND m.role IN ('gestao', 'gerencia', 'colaborador')
  )
  INTO v_has_admin_membership;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'current_membership_id', r.current_membership_id,
        'current_associacao_id', r.current_associacao_id,
        'current_associacao_nome', COALESCE(NULLIF(trim(ac.nome), ''), ac.name),
        'target_associacao_id', r.target_associacao_id,
        'target_associacao_nome', COALESCE(NULLIF(trim(atg.nome), ''), atg.name),
        'categoria', r.categoria,
        'reason', r.reason,
        'status', r.status,
        'created_at', r.created_at
      )
      ORDER BY r.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_pending_unlinks
  FROM public.association_unlink_requests r
  LEFT JOIN public.associations ac ON ac.id = r.current_associacao_id
  LEFT JOIN public.associations atg ON atg.id = r.target_associacao_id
  WHERE r.user_id = v_u.id
    AND r.status = 'pendente';

  v_has_admin_access := (v_global_role <> 'usuario') OR v_has_admin_membership;

  RETURN jsonb_build_object(
    'user_id', v_u.id,
    'email', v_u.email,
    'nome', v_u.nome,
    'tipo_pessoa', CASE WHEN v_is_cnpj THEN 'PJ' ELSE 'PF' END,
    'is_cnpj', v_is_cnpj,
    'global_role', v_global_role,
    'has_admin_access', v_has_admin_access,
    'has_app_access', NOT v_is_cnpj,
    'memberships', v_memberships,
    'pending_unlink_requests', v_pending_unlinks
  );
END;
$function$;

-- 2B. public.admin_upsert_association_membership(p_user_id, p_associacao_id, p_role)
CREATE OR REPLACE FUNCTION public.admin_upsert_association_membership(
  p_user_id uuid,
  p_associacao_id uuid,
  p_role text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_caller_uid uuid := COALESCE(public.resolve_my_canonical_usuario_id(), auth.uid());
  v_is_global_admin boolean := public.is_admin_or_super_admin();
  v_caller_assoc_role text;
  v_clean_role text := lower(trim(COALESCE(p_role, '')));
  v_target_assoc record;
  v_target_cat text;
  v_existing_same_assoc record;
  v_conflict record;
  v_membership_id uuid;
  v_audit_profile_id uuid;
  v_caller_email text;
  v_caller_nome text;
  v_target_user record;
  v_coco_colab_id uuid;
BEGIN
  IF p_user_id IS NULL OR p_associacao_id IS NULL THEN
    RAISE EXCEPTION 'Usuário e Associação são obrigatórios.' USING ERRCODE = '22023';
  END IF;

  IF v_clean_role NOT IN ('gestao', 'gerencia', 'colaborador', 'prestador') THEN
    RAISE EXCEPTION 'Papel de associação inválido: "%". Aceitos: gestao, gerencia, colaborador, prestador.', v_clean_role
      USING ERRCODE = '22023';
  END IF;

  SELECT
    a.id,
    COALESCE(NULLIF(trim(a.nome), ''), a.name, 'Associação') AS nome,
    public.normalize_association_categoria(a.categoria) AS categoria
  INTO v_target_assoc
  FROM public.associations a
  WHERE a.id = p_associacao_id
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Associação não encontrada.' USING ERRCODE = 'P0002';
  END IF;
  v_target_cat := v_target_assoc.categoria;

  SELECT m.id, m.role, m.is_active
  INTO v_existing_same_assoc
  FROM public.association_memberships m
  WHERE m.user_id = p_user_id
    AND m.associacao_id = p_associacao_id
    AND m.is_active = true
  LIMIT 1;

  IF NOT v_is_global_admin THEN
    SELECT m.role INTO v_caller_assoc_role
    FROM public.association_memberships m
    WHERE (m.user_id = v_caller_uid OR public.is_current_usuario(m.user_id))
      AND m.associacao_id = p_associacao_id
      AND m.is_active = true
    LIMIT 1;

    IF v_caller_assoc_role = 'gestao' THEN
      NULL;
    ELSIF v_caller_assoc_role = 'gerencia' THEN
      IF v_clean_role NOT IN ('colaborador', 'prestador') THEN
        RAISE EXCEPTION 'Permissão negada: Gerência só pode atribuir os papéis "colaborador" ou "prestador".'
          USING ERRCODE = '42501';
      END IF;
      IF v_existing_same_assoc.id IS NOT NULL AND v_existing_same_assoc.role IN ('gestao', 'gerencia') THEN
        RAISE EXCEPTION 'Permissão negada: Gerência não pode alterar membros de Gestão ou Gerência.'
          USING ERRCODE = '42501';
      END IF;
    ELSE
      RAISE EXCEPTION 'Permissão negada para gerenciar vínculos desta associação.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Detecção amigável de conflito de nicho (1 vínculo ativo por categoria por usuário)
  SELECT
    m.id AS membership_id,
    m.associacao_id,
    COALESCE(NULLIF(trim(a.nome), ''), a.name, 'Associação') AS associacao_nome,
    m.categoria
  INTO v_conflict
  FROM public.association_memberships m
  JOIN public.associations a ON a.id = m.associacao_id
  WHERE m.user_id = p_user_id
    AND public.normalize_association_categoria(m.categoria) = v_target_cat
    AND m.is_active = true
    AND m.associacao_id <> p_associacao_id
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'NICHE_CONFLICT',
      'current_membership_id', v_conflict.membership_id,
      'current_associacao_id', v_conflict.associacao_id,
      'current_associacao_nome', v_conflict.associacao_nome,
      'target_associacao_id', p_associacao_id,
      'target_associacao_nome', v_target_assoc.nome,
      'categoria', v_target_cat,
      'message', format(
        'Este usuário não pode se vincular à associação %s (%s) porque já está vinculado à associação %s.',
        v_target_assoc.nome,
        v_target_cat,
        v_conflict.associacao_nome
      )
    );
  END IF;

  IF v_existing_same_assoc.id IS NOT NULL THEN
    UPDATE public.association_memberships
    SET role = v_clean_role, updated_at = now()
    WHERE id = v_existing_same_assoc.id
    RETURNING id INTO v_membership_id;
  ELSE
    SELECT m.id INTO v_membership_id
    FROM public.association_memberships m
    WHERE m.user_id = p_user_id
      AND m.associacao_id = p_associacao_id
    ORDER BY m.updated_at DESC
    LIMIT 1;

    IF v_membership_id IS NOT NULL THEN
      UPDATE public.association_memberships
      SET
        categoria = v_target_cat,
        role = v_clean_role,
        is_active = true,
        updated_at = now()
      WHERE id = v_membership_id;
    ELSE
      INSERT INTO public.association_memberships (
        user_id, associacao_id, categoria, role, is_active, created_by
      )
      VALUES (
        p_user_id, p_associacao_id, v_target_cat, v_clean_role, true, v_caller_uid
      )
      RETURNING id INTO v_membership_id;
    END IF;
  END IF;

  -- Sincronia automática com Gestão de Frota (Coleta Seletiva):
  -- Quando categoria = 'coleta_seletiva' e role = 'prestador', garante registro ativo em public.coco_colaboradores.
  IF v_target_cat = 'coleta_seletiva' AND v_clean_role = 'prestador' THEN
    SELECT nome, telefone, referral_code INTO v_target_user
    FROM public.usuarios
    WHERE id = p_user_id
    LIMIT 1;

    SELECT id INTO v_coco_colab_id
    FROM public.coco_colaboradores
    WHERE user_id = p_user_id
    ORDER BY created_at DESC
    LIMIT 1;

    IF v_coco_colab_id IS NOT NULL THEN
      UPDATE public.coco_colaboradores
      SET
        nome = COALESCE(NULLIF(trim(v_target_user.nome), ''), nome),
        telefone = COALESCE(NULLIF(trim(v_target_user.telefone), ''), telefone),
        ubt_slug = COALESCE(NULLIF(trim(v_target_user.referral_code), ''), ubt_slug),
        perfil = 'prestador',
        status_aprovacao = 'aprovado',
        status = 'Ativo',
        is_ativo = true,
        updated_at = now()
      WHERE id = v_coco_colab_id;
    ELSE
      INSERT INTO public.coco_colaboradores (
        user_id, nome, telefone, ubt_slug, perfil, status_aprovacao, status, is_ativo, aprovado_em
      ) VALUES (
        p_user_id,
        COALESCE(NULLIF(trim(v_target_user.nome), ''), 'Prestador Coleta Seletiva'),
        COALESCE(NULLIF(trim(v_target_user.telefone), ''), ''),
        NULLIF(trim(v_target_user.referral_code), ''),
        'prestador',
        'aprovado',
        'Ativo',
        true,
        now()
      );
    END IF;
  END IF;

  SELECT u.email, u.nome INTO v_caller_email, v_caller_nome
  FROM public.usuarios u WHERE u.id = v_caller_uid LIMIT 1;
  SELECT p.id INTO v_audit_profile_id FROM public.profiles p WHERE p.id = v_caller_uid LIMIT 1;

  INSERT INTO public.admin_audit_logs (
    admin_id, admin_nome, admin_email, acao, categoria, modulo, entidade, registro_id,
    valor_novo, resultado, criticidade, metadata
  )
  VALUES (
    v_audit_profile_id,
    COALESCE(v_caller_nome, v_caller_email, 'Admin'),
    COALESCE(v_caller_email, 'ubt.servicos@gmail.com'),
    'upsert_association_membership',
    'Usuarios',
    'acessos_associacoes',
    'association_memberships',
    v_membership_id::text,
    jsonb_build_object(
      'user_id', p_user_id,
      'associacao_id', p_associacao_id,
      'associacao_nome', v_target_assoc.nome,
      'categoria', v_target_cat,
      'role', v_clean_role
    ),
    'sucesso',
    'ALTA',
    jsonb_build_object('previous_role', v_existing_same_assoc.role)
  );

  RETURN jsonb_build_object(
    'ok', true,
    'membership_id', v_membership_id,
    'user_id', p_user_id,
    'associacao_id', p_associacao_id,
    'associacao_nome', v_target_assoc.nome,
    'categoria', v_target_cat,
    'role', v_clean_role
  );
END;
$function$;

-- 2C. public.admin_remove_association_membership(p_membership_id)
CREATE OR REPLACE FUNCTION public.admin_remove_association_membership(p_membership_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_caller_uid uuid := COALESCE(public.resolve_my_canonical_usuario_id(), auth.uid());
  v_is_global_admin boolean := public.is_admin_or_super_admin();
  v_caller_assoc_role text;
  v_mem record;
  v_audit_profile_id uuid;
  v_caller_email text;
  v_caller_nome text;
BEGIN
  IF p_membership_id IS NULL THEN
    RAISE EXCEPTION 'Identificador do vínculo é obrigatório.' USING ERRCODE = '22023';
  END IF;

  SELECT m.* INTO v_mem
  FROM public.association_memberships m
  WHERE m.id = p_membership_id
    AND m.is_active = true
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Vínculo ativo não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  IF v_mem.user_id = v_caller_uid OR public.is_current_usuario(v_mem.user_id) THEN
    RAISE EXCEPTION 'Por segurança, você não pode remover o próprio vínculo diretamente. Solicite desvinculação.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT v_is_global_admin THEN
    SELECT m.role INTO v_caller_assoc_role
    FROM public.association_memberships m
    WHERE (m.user_id = v_caller_uid OR public.is_current_usuario(m.user_id))
      AND m.associacao_id = v_mem.associacao_id
      AND m.is_active = true
    LIMIT 1;

    IF v_caller_assoc_role = 'gestao' THEN
      NULL;
    ELSIF v_caller_assoc_role = 'gerencia' THEN
      IF v_mem.role NOT IN ('colaborador', 'prestador') THEN
        RAISE EXCEPTION 'Permissão negada: Gerência só pode remover membros com papel "colaborador" ou "prestador".'
          USING ERRCODE = '42501';
      END IF;
    ELSE
      RAISE EXCEPTION 'Permissão negada para remover vínculos desta associação.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  UPDATE public.association_memberships
  SET is_active = false, updated_at = now()
  WHERE id = p_membership_id;

  IF public.normalize_association_categoria(v_mem.categoria) = 'coleta_seletiva' AND v_mem.role = 'prestador' THEN
    UPDATE public.coco_colaboradores
    SET is_ativo = false, status = 'Inativo', updated_at = now()
    WHERE user_id = v_mem.user_id AND perfil = 'prestador';
  END IF;

  SELECT u.email, u.nome INTO v_caller_email, v_caller_nome
  FROM public.usuarios u WHERE u.id = v_caller_uid LIMIT 1;
  SELECT p.id INTO v_audit_profile_id FROM public.profiles p WHERE p.id = v_caller_uid LIMIT 1;

  INSERT INTO public.admin_audit_logs (
    admin_id, admin_nome, admin_email, acao, categoria, modulo, entidade, registro_id,
    valor_anterior, valor_novo, resultado, criticidade
  )
  VALUES (
    v_audit_profile_id,
    COALESCE(v_caller_nome, v_caller_email, 'Admin'),
    COALESCE(v_caller_email, 'ubt.servicos@gmail.com'),
    'remove_association_membership',
    'Usuarios',
    'acessos_associacoes',
    'association_memberships',
    p_membership_id::text,
    jsonb_build_object('user_id', v_mem.user_id, 'associacao_id', v_mem.associacao_id, 'role', v_mem.role, 'is_active', true),
    jsonb_build_object('is_active', false),
    'sucesso',
    'ALTA'
  );

  RETURN jsonb_build_object(
    'ok', true,
    'membership_id', p_membership_id,
    'user_id', v_mem.user_id,
    'associacao_id', v_mem.associacao_id
  );
END;
$function$;

-- 2D. public.admin_resolve_association_unlink(p_request_id, p_approve)
CREATE OR REPLACE FUNCTION public.admin_resolve_association_unlink(p_request_id uuid, p_approve boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_caller_uid uuid := COALESCE(public.resolve_my_canonical_usuario_id(), auth.uid());
  v_is_global_admin boolean := public.is_admin_or_super_admin();
  v_caller_assoc_role text;
  v_req record;
  v_mem_role text;
  v_new_status text := CASE WHEN p_approve THEN 'aprovado' ELSE 'rejeitado' END;
  v_audit_profile_id uuid;
  v_caller_email text;
  v_caller_nome text;
BEGIN
  IF p_request_id IS NULL THEN
    RAISE EXCEPTION 'ID do pedido de desvinculação é obrigatório.' USING ERRCODE = '22023';
  END IF;

  SELECT r.*, m.role AS membership_role
  INTO v_req
  FROM public.association_unlink_requests r
  JOIN public.association_memberships m ON m.id = r.current_membership_id
  WHERE r.id = p_request_id
    AND r.status = 'pendente'
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido de desvinculação pendente não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  v_mem_role := v_req.membership_role;

  IF NOT v_is_global_admin THEN
    SELECT m.role INTO v_caller_assoc_role
    FROM public.association_memberships m
    WHERE (m.user_id = v_caller_uid OR public.is_current_usuario(m.user_id))
      AND m.associacao_id = v_req.current_associacao_id
      AND m.is_active = true
    LIMIT 1;

    IF v_caller_assoc_role = 'gestao' THEN
      NULL;
    ELSIF v_caller_assoc_role = 'gerencia' THEN
      IF v_mem_role NOT IN ('colaborador', 'prestador') THEN
        RAISE EXCEPTION 'Permissão negada: Gerência só pode resolver pedidos de membros com papel "colaborador" ou "prestador".'
          USING ERRCODE = '42501';
      END IF;
    ELSE
      RAISE EXCEPTION 'Permissão negada para resolver este pedido de desvinculação.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  UPDATE public.association_unlink_requests
  SET
    status = v_new_status,
    resolved_by = v_caller_uid,
    resolved_at = now()
  WHERE id = p_request_id;

  IF p_approve THEN
    UPDATE public.association_memberships
    SET is_active = false, updated_at = now()
    WHERE id = v_req.current_membership_id;

    IF public.normalize_association_categoria(v_req.categoria) = 'coleta_seletiva' AND v_mem_role = 'prestador' THEN
      UPDATE public.coco_colaboradores
      SET is_ativo = false, status = 'Inativo', updated_at = now()
      WHERE user_id = v_req.user_id AND perfil = 'prestador';
    END IF;
  END IF;

  SELECT u.email, u.nome INTO v_caller_email, v_caller_nome
  FROM public.usuarios u WHERE u.id = v_caller_uid LIMIT 1;
  SELECT p.id INTO v_audit_profile_id FROM public.profiles p WHERE p.id = v_caller_uid LIMIT 1;

  INSERT INTO public.admin_audit_logs (
    admin_id, admin_nome, admin_email, acao, categoria, modulo, entidade, registro_id,
    valor_novo, resultado, criticidade, metadata
  )
  VALUES (
    v_audit_profile_id,
    COALESCE(v_caller_nome, v_caller_email, 'Admin'),
    COALESCE(v_caller_email, 'ubt.servicos@gmail.com'),
    CASE WHEN p_approve THEN 'approve_association_unlink' ELSE 'reject_association_unlink' END,
    'Usuarios',
    'acessos_associacoes',
    'association_unlink_requests',
    p_request_id::text,
    jsonb_build_object('status', v_new_status, 'membership_deactivated', p_approve),
    'sucesso',
    'ALTA',
    jsonb_build_object(
      'user_id', v_req.user_id,
      'current_associacao_id', v_req.current_associacao_id,
      'target_associacao_id', v_req.target_associacao_id,
      'categoria', v_req.categoria
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'request_id', p_request_id,
    'status', v_new_status,
    'membership_deactivated', p_approve
  );
END;
$function$;

-- 2E. public.admin_list_association_collaborators(p_categoria, p_associacao_id)
CREATE OR REPLACE FUNCTION public.admin_list_association_collaborators(
  p_categoria text,
  p_associacao_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_norm_cat text := public.normalize_association_categoria(p_categoria);
  v_ctx record;
  v_is_global_viewer boolean := false;
  v_effective_assoc_id uuid := NULL;
  v_assoc_row record;
  v_mask_cpf boolean := false;
  v_collaborators jsonb := '[]'::jsonb;
  v_unlink_requests jsonb := '[]'::jsonb;
  v_options jsonb := '[]'::jsonb;
BEGIN
  SELECT * INTO v_ctx
  FROM public._resolve_caller_assoc_context_for_category(v_norm_cat)
  LIMIT 1;

  IF v_ctx.caller_id IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  v_is_global_viewer := v_ctx.caller_global_role IN ('super_admin', 'admin', 'operator');

  IF v_is_global_viewer THEN
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', a.id,
          'nome', COALESCE(NULLIF(trim(a.nome), ''), a.name, 'Associação'),
          'categoria', public.normalize_association_categoria(a.categoria),
          'slug', a.slug
        )
        ORDER BY COALESCE(NULLIF(trim(a.nome), ''), a.name) ASC
      ),
      '[]'::jsonb
    )
    INTO v_options
    FROM public.associations a
    WHERE public.normalize_association_categoria(a.categoria) = v_norm_cat;

    IF p_associacao_id IS NOT NULL THEN
      SELECT a.id INTO v_effective_assoc_id
      FROM public.associations a
      WHERE a.id = p_associacao_id
        AND public.normalize_association_categoria(a.categoria) = v_norm_cat
      LIMIT 1;

      IF v_effective_assoc_id IS NULL THEN
        RAISE EXCEPTION 'Associação não encontrada na categoria "%".', v_norm_cat USING ERRCODE = 'P0002';
      END IF;
    ELSE
      SELECT a.id INTO v_effective_assoc_id
      FROM public.associations a
      WHERE public.normalize_association_categoria(a.categoria) = v_norm_cat
      ORDER BY COALESCE(NULLIF(trim(a.nome), ''), a.name) ASC
      LIMIT 1;
    END IF;
  ELSIF v_ctx.caller_associacao_id IS NOT NULL AND v_ctx.caller_assoc_role IN ('gestao', 'gerencia', 'colaborador') THEN
    IF p_associacao_id IS NOT NULL AND p_associacao_id <> v_ctx.caller_associacao_id THEN
      RAISE EXCEPTION 'Acesso negado: você só pode consultar colaboradores da sua própria associação.'
        USING ERRCODE = '42501';
    END IF;

    v_effective_assoc_id := v_ctx.caller_associacao_id;

    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', a.id,
          'nome', COALESCE(NULLIF(trim(a.nome), ''), a.name, 'Associação'),
          'categoria', public.normalize_association_categoria(a.categoria),
          'slug', a.slug
        )
      ),
      '[]'::jsonb
    )
    INTO v_options
    FROM public.associations a
    WHERE a.id = v_effective_assoc_id;
  ELSE
    RAISE EXCEPTION 'Permissão insuficiente para consultar colaboradores da categoria "%".', v_norm_cat
      USING ERRCODE = '42501';
  END IF;

  IF v_effective_assoc_id IS NULL THEN
    RETURN jsonb_build_object(
      'associacao', NULL,
      'caller_effective_role', v_ctx.caller_effective_role,
      'collaborators', '[]'::jsonb,
      'unlink_requests', '[]'::jsonb,
      'associations_options', v_options
    );
  END IF;

  SELECT
    a.id,
    COALESCE(NULLIF(trim(a.nome), ''), a.name, 'Associação') AS nome,
    public.normalize_association_categoria(a.categoria) AS categoria,
    a.slug
  INTO v_assoc_row
  FROM public.associations a
  WHERE a.id = v_effective_assoc_id
  LIMIT 1;

  v_mask_cpf := v_ctx.caller_effective_role IN ('colaborador', 'operator');

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'membership_id', m.id,
        'user_id', m.user_id,
        'nome', COALESCE(NULLIF(trim(u.nome), ''), NULLIF(trim(p.name), ''), u.email, 'Usuário'),
        'email', COALESCE(u.email, ''),
        'cpf', CASE
          WHEN v_mask_cpf THEN public.mask_cpf_center(u.cpf)
          ELSE NULLIF(trim(COALESCE(u.cpf, '')), '')
        END,
        'telefone', COALESCE(NULLIF(trim(u.telefone), ''), NULLIF(trim(p.phone), ''), ''),
        'role', m.role,
        'created_at', m.created_at
      )
      ORDER BY
        CASE m.role WHEN 'gestao' THEN 1 WHEN 'gerencia' THEN 2 WHEN 'colaborador' THEN 3 ELSE 4 END,
        COALESCE(NULLIF(trim(u.nome), ''), u.email) ASC
    ),
    '[]'::jsonb
  )
  INTO v_collaborators
  FROM public.association_memberships m
  LEFT JOIN public.usuarios u ON u.id = m.user_id
  LEFT JOIN public.profiles p ON p.id = m.user_id
  WHERE m.associacao_id = v_effective_assoc_id
    AND m.is_active = true;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'user_id', r.user_id,
        'user_nome', COALESCE(NULLIF(trim(u.nome), ''), NULLIF(trim(p.name), ''), u.email, 'Usuário'),
        'user_email', COALESCE(u.email, ''),
        'current_role', COALESCE(m.role, 'colaborador'),
        'target_associacao_id', r.target_associacao_id,
        'target_associacao_nome', COALESCE(NULLIF(trim(ta.nome), ''), ta.name, 'Outra associação'),
        'reason', r.reason,
        'status', r.status,
        'created_at', r.created_at
      )
      ORDER BY
        CASE WHEN r.status = 'pendente' THEN 0 ELSE 1 END,
        r.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_unlink_requests
  FROM public.association_unlink_requests r
  LEFT JOIN public.association_memberships m ON m.id = r.current_membership_id
  LEFT JOIN public.usuarios u ON u.id = r.user_id
  LEFT JOIN public.profiles p ON p.id = r.user_id
  LEFT JOIN public.associations ta ON ta.id = r.target_associacao_id
  WHERE r.current_associacao_id = v_effective_assoc_id;

  RETURN jsonb_build_object(
    'associacao', jsonb_build_object(
      'id', v_assoc_row.id,
      'nome', v_assoc_row.nome,
      'categoria', v_assoc_row.categoria,
      'slug', v_assoc_row.slug
    ),
    'caller_effective_role', v_ctx.caller_effective_role,
    'collaborators', v_collaborators,
    'unlink_requests', v_unlink_requests,
    'associations_options', v_options
  );
END;
$function$;

-- 3. Backfill idempotente de prestadores ativos em coco_colaboradores -> association_memberships
DO $$
DECLARE
  v_coco_assoc_id uuid;
BEGIN
  SELECT a.id INTO v_coco_assoc_id
  FROM public.associations a
  WHERE public.normalize_association_categoria(a.categoria) = 'coleta_seletiva'
  ORDER BY a.created_at ASC
  LIMIT 1;

  IF v_coco_assoc_id IS NOT NULL THEN
    INSERT INTO public.association_memberships (user_id, associacao_id, categoria, role, is_active)
    SELECT DISTINCT c.user_id, v_coco_assoc_id, 'coleta_seletiva', 'prestador', true
    FROM public.coco_colaboradores c
    JOIN public.usuarios u ON u.id = c.user_id
    WHERE c.perfil = 'prestador'
      AND c.is_ativo = true
      AND COALESCE(c.status_aprovacao, 'aprovado') = 'aprovado'
      AND NOT EXISTS (
        SELECT 1
        FROM public.association_memberships m
        WHERE m.user_id = c.user_id
          AND public.normalize_association_categoria(m.categoria) = 'coleta_seletiva'
          AND m.is_active = true
      )
    ON CONFLICT DO NOTHING;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
