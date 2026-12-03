-- ============================================================================
-- MIGRATION: 20261203160000_assoc_collaborators_rpcs_and_strict_isolation.sql
-- Fase 2 de 2 (Final) da Arquitetura de Acessos & Matriz N:N de Associações
-- (v1.16.1-assoc-collaborators-and-granular-guards)
--
-- Objetivos:
--   1. Criar RPCs SECURITY DEFINER:
--      - public.admin_list_association_collaborators(p_categoria, p_associacao_id)
--      - public.admin_search_users_for_association(p_query, p_associacao_id)
--   2. Garantir hierarquia rígida (super_admin/admin > gestao > gerencia > colaborador/operator)
--      em admin_upsert_association_membership, admin_remove_association_membership,
--      request_association_unlink e admin_resolve_association_unlink.
--   3. Blindar isolamento estrito por associacao_id e travas granulares em:
--      - get_association_pix_status & admin_update_association_pix_key
--        (somente super_admin, admin ou gestao da própria associação — bloqueia gerencia, colaborador, operator)
--      - admin_get_mototaxi_associacao_overview, admin_get_carro_associacao_overview,
--        admin_get_ambulante_associacao_overview, admin_get_diarista_associacao_overview
--      - admin_update_mototaxi_associacao_dados, admin_update_carro_associacao_dados,
--        admin_update_ambulante_associacao_dados, admin_update_diarista_associacao_dados
--        (bloqueia colaborador e operator de editar dados jurídicos/cadastrais)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Helpers Canônicos de Permissão & Mascaramento de CPF
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_admin_or_super_admin()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := COALESCE(public.resolve_my_canonical_usuario_id(), auth.uid());
  v_role text;
  v_email text;
BEGIN
  IF v_uid IS NULL THEN
    RETURN false;
  END IF;

  IF public.is_strict_super_admin() THEN
    RETURN true;
  END IF;

  SELECT lower(trim(COALESCE(u.role, ''))), lower(trim(COALESCE(u.email, '')))
  INTO v_role, v_email
  FROM public.usuarios u
  WHERE u.id = v_uid
  LIMIT 1;

  IF v_email = 'ubt.servicos@gmail.com' THEN
    RETURN true;
  END IF;

  RETURN COALESCE(v_role, '') IN ('super_admin', 'admin');
END;
$$;

GRANT EXECUTE ON FUNCTION public.is_admin_or_super_admin() TO authenticated;

CREATE OR REPLACE FUNCTION public.has_association_role(
  p_associacao_id uuid,
  p_roles text[]
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := COALESCE(public.resolve_my_canonical_usuario_id(), auth.uid());
BEGIN
  IF v_uid IS NULL OR p_associacao_id IS NULL OR p_roles IS NULL OR array_length(p_roles, 1) IS NULL THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.association_memberships m
    WHERE (m.user_id = v_uid OR public.is_current_usuario(m.user_id))
      AND m.associacao_id = p_associacao_id
      AND m.is_active = true
      AND m.role = ANY(p_roles)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.has_association_role(uuid, text[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.mask_cpf_center(p_cpf text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_digits text := regexp_replace(COALESCE(p_cpf, ''), '\D', '', 'g');
BEGIN
  IF length(v_digits) = 11 THEN
    RETURN substr(v_digits, 1, 3) || '.***.***-' || substr(v_digits, 10, 2);
  ELSIF length(v_digits) = 14 THEN
    RETURN substr(v_digits, 1, 2) || '.***.***/' || substr(v_digits, 9, 4) || '-' || substr(v_digits, 13, 2);
  ELSIF NULLIF(trim(COALESCE(p_cpf, '')), '') IS NOT NULL THEN
    RETURN '***';
  END IF;
  RETURN NULL;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. Resolver Canônico por Categoria (SSOT: usuarios.role + association_memberships)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._resolve_caller_assoc_context_for_category(p_categoria text)
RETURNS TABLE(
  caller_id uuid,
  caller_global_role text,
  caller_assoc_role text,
  caller_effective_role text,
  caller_associacao_id uuid,
  caller_associacao_categoria text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := COALESCE(public.resolve_my_canonical_usuario_id(), auth.uid());
  v_norm_cat text := public.normalize_association_categoria(p_categoria);
  v_global_role text := 'usuario';
  v_email text := '';
  v_assoc_role text := NULL;
  v_assoc_id uuid := NULL;
  v_effective_role text := 'usuario';
BEGIN
  IF v_uid IS NULL THEN
    RETURN;
  END IF;

  SELECT
    lower(trim(COALESCE(u.role, 'usuario'))),
    lower(trim(COALESCE(u.email, '')))
  INTO v_global_role, v_email
  FROM public.usuarios u
  WHERE u.id = v_uid
  LIMIT 1;

  IF v_email = 'ubt.servicos@gmail.com' OR public.is_strict_super_admin() THEN
    v_global_role := 'super_admin';
  END IF;

  -- Busca vínculo ativo na matriz N:N para esta categoria
  SELECT m.associacao_id, m.role
  INTO v_assoc_id, v_assoc_role
  FROM public.association_memberships m
  WHERE (m.user_id = v_uid OR public.is_current_usuario(m.user_id))
    AND m.is_active = true
    AND public.normalize_association_categoria(m.categoria) = v_norm_cat
  ORDER BY
    CASE m.role WHEN 'gestao' THEN 1 WHEN 'gerencia' THEN 2 ELSE 3 END,
    m.created_at ASC
  LIMIT 1;

  -- Fallback defensivo para gestor_user_id na tabela associations
  IF v_assoc_id IS NULL THEN
    SELECT a.id, 'gestao'
    INTO v_assoc_id, v_assoc_role
    FROM public.associations a
    WHERE a.gestor_user_id IS NOT NULL
      AND (a.gestor_user_id = v_uid OR public.is_current_usuario(a.gestor_user_id))
      AND public.normalize_association_categoria(a.categoria) = v_norm_cat
    ORDER BY a.created_at ASC
    LIMIT 1;
  END IF;

  IF v_global_role IN ('super_admin', 'admin', 'operator') THEN
    v_effective_role := v_global_role;
  ELSIF v_assoc_role IS NOT NULL THEN
    v_effective_role := v_assoc_role;
  ELSE
    v_effective_role := v_global_role;
  END IF;

  RETURN QUERY SELECT
    v_uid,
    COALESCE(v_global_role, 'usuario'),
    v_assoc_role,
    COALESCE(v_effective_role, 'usuario'),
    v_assoc_id,
    CASE WHEN v_assoc_id IS NOT NULL THEN v_norm_cat ELSE NULL END;
END;
$$;

-- Atualiza helpers legados para também lerem SSOT + association_memberships (nunca raw_user_meta_data)
CREATE OR REPLACE FUNCTION public._resolve_caller_mototaxi_assoc_context()
RETURNS TABLE(caller_id uuid, caller_role text, caller_associacao_id uuid)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := COALESCE(public.resolve_my_canonical_usuario_id(), auth.uid());
  v_global_role text := 'usuario';
  v_email text := '';
  v_assoc_id uuid := NULL;
  v_legacy_role text := 'usuario';
BEGIN
  IF v_uid IS NULL THEN
    RETURN;
  END IF;

  SELECT lower(trim(COALESCE(u.role, 'usuario'))), lower(trim(COALESCE(u.email, '')))
  INTO v_global_role, v_email
  FROM public.usuarios u
  WHERE u.id = v_uid
  LIMIT 1;

  IF v_email = 'ubt.servicos@gmail.com' OR public.is_strict_super_admin() THEN
    v_global_role := 'super_admin';
  END IF;

  SELECT m.associacao_id
  INTO v_assoc_id
  FROM public.association_memberships m
  WHERE (m.user_id = v_uid OR public.is_current_usuario(m.user_id))
    AND m.is_active = true
  ORDER BY
    CASE WHEN public.normalize_association_categoria(m.categoria) = 'mototaxi' THEN 0 ELSE 1 END,
    CASE m.role WHEN 'gestao' THEN 1 WHEN 'gerencia' THEN 2 ELSE 3 END,
    m.created_at ASC
  LIMIT 1;

  IF v_assoc_id IS NULL THEN
    SELECT a.id INTO v_assoc_id
    FROM public.associations a
    WHERE a.gestor_user_id IS NOT NULL
      AND (a.gestor_user_id = v_uid OR public.is_current_usuario(a.gestor_user_id))
    LIMIT 1;
  END IF;

  IF v_global_role IN ('super_admin', 'admin', 'operator') THEN
    v_legacy_role := v_global_role;
  ELSIF v_assoc_id IS NOT NULL THEN
    v_legacy_role := 'associacao';
  ELSE
    v_legacy_role := v_global_role;
  END IF;

  RETURN QUERY SELECT v_uid, COALESCE(v_legacy_role, ''), v_assoc_id;
END;
$$;

CREATE OR REPLACE FUNCTION public._resolve_caller_assoc_context()
RETURNS TABLE(caller_id uuid, caller_role text, caller_associacao_id uuid, caller_associacao_categoria text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_base record;
  v_cat text := NULL;
BEGIN
  SELECT * INTO v_base FROM public._resolve_caller_mototaxi_assoc_context() LIMIT 1;
  IF v_base.caller_id IS NULL THEN
    RETURN;
  END IF;

  IF v_base.caller_associacao_id IS NOT NULL THEN
    SELECT lower(coalesce(a.categoria, 'mototaxi'))
      INTO v_cat
      FROM public.associations a
     WHERE a.id = v_base.caller_associacao_id
     LIMIT 1;
  END IF;

  RETURN QUERY SELECT v_base.caller_id, v_base.caller_role, v_base.caller_associacao_id, v_cat;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. RPC: public.admin_list_association_collaborators(p_categoria, p_associacao_id)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_list_association_collaborators(
  p_categoria text,
  p_associacao_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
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
    -- Lista todas as associações da categoria para seleção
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
      -- Valida se a associação informada existe e pertence à categoria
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
    -- Isolamento estrito: membro de associação JAMAIS pode consultar outra associação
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
        CASE m.role WHEN 'gestao' THEN 1 WHEN 'gerencia' THEN 2 ELSE 3 END,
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
$$;

GRANT EXECUTE ON FUNCTION public.admin_list_association_collaborators(text, uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. RPC: public.admin_search_users_for_association(p_query, p_associacao_id)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_search_users_for_association(
  p_query text,
  p_associacao_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_uid uuid := COALESCE(public.resolve_my_canonical_usuario_id(), auth.uid());
  v_assoc record;
  v_norm_cat text;
  v_allowed boolean := false;
  v_caller_assoc_role text;
  v_q text := trim(COALESCE(p_query, ''));
  v_digits text := regexp_replace(COALESCE(p_query, ''), '\D', '', 'g');
  v_results jsonb := '[]'::jsonb;
BEGIN
  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  IF p_associacao_id IS NULL THEN
    RAISE EXCEPTION 'Identificador da associação é obrigatório.' USING ERRCODE = '22023';
  END IF;

  SELECT
    a.id,
    public.normalize_association_categoria(a.categoria) AS categoria
  INTO v_assoc
  FROM public.associations a
  WHERE a.id = p_associacao_id
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Associação não encontrada.' USING ERRCODE = 'P0002';
  END IF;
  v_norm_cat := v_assoc.categoria;

  IF public.is_admin_or_super_admin() THEN
    v_allowed := true;
  ELSE
    SELECT m.role INTO v_caller_assoc_role
    FROM public.association_memberships m
    WHERE (m.user_id = v_caller_uid OR public.is_current_usuario(m.user_id))
      AND m.associacao_id = p_associacao_id
      AND m.is_active = true
    LIMIT 1;

    IF v_caller_assoc_role IN ('gestao', 'gerencia') THEN
      v_allowed := true;
    END IF;
  END IF;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Permissão negada: apenas Super Admin, Admin, Gestão ou Gerência da associação podem buscar usuários para vínculo.'
      USING ERRCODE = '42501';
  END IF;

  IF length(v_q) < 2 THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', sub.id,
        'nome', sub.nome,
        'email', sub.email,
        'cpf_masked', sub.cpf_masked,
        'is_cnpj', sub.is_cnpj,
        'already_in_this_association', sub.already_in_this_association,
        'same_niche_membership_id', sub.same_niche_membership_id,
        'same_niche_association_id', sub.same_niche_association_id,
        'same_niche_association_nome', sub.same_niche_association_nome,
        'same_niche_role', sub.same_niche_role
      )
    ),
    '[]'::jsonb
  )
  INTO v_results
  FROM (
    SELECT
      u.id,
      COALESCE(NULLIF(trim(u.nome), ''), u.email, 'Usuário') AS nome,
      COALESCE(u.email, '') AS email,
      public.mask_cpf_center(u.cpf) AS cpf_masked,
      (
        upper(COALESCE(u.tipo_pessoa, '')) = 'PJ'
        OR NULLIF(trim(COALESCE(u.cnpj, '')), '') IS NOT NULL
        OR lower(COALESCE(u.metadata->>'tipo_cadastro', '')) = 'pj'
      ) AS is_cnpj,
      (am.associacao_id = p_associacao_id) AS already_in_this_association,
      am.id AS same_niche_membership_id,
      am.associacao_id AS same_niche_association_id,
      COALESCE(NULLIF(trim(a_cur.nome), ''), a_cur.name) AS same_niche_association_nome,
      am.role AS same_niche_role
    FROM public.usuarios u
    LEFT JOIN public.association_memberships am
      ON am.user_id = u.id
     AND am.is_active = true
     AND public.normalize_association_categoria(am.categoria) = v_norm_cat
    LEFT JOIN public.associations a_cur ON a_cur.id = am.associacao_id
    WHERE (
      u.nome ILIKE '%' || v_q || '%'
      OR u.email ILIKE '%' || v_q || '%'
      OR (length(v_digits) >= 3 AND regexp_replace(COALESCE(u.cpf, ''), '\D', '', 'g') LIKE '%' || v_digits || '%')
    )
    ORDER BY
      (
        upper(COALESCE(u.tipo_pessoa, '')) = 'PJ'
        OR NULLIF(trim(COALESCE(u.cnpj, '')), '') IS NOT NULL
      ) ASC,
      COALESCE(NULLIF(trim(u.nome), ''), u.email) ASC
    LIMIT 15
  ) sub;

  RETURN v_results;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_search_users_for_association(text, uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Ajuste de Hierarquia (incluindo `admin` global, bloqueando `operator`) nas RPCs N:N
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_upsert_association_membership(
  p_user_id uuid,
  p_associacao_id uuid,
  p_role text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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
BEGIN
  IF p_user_id IS NULL OR p_associacao_id IS NULL THEN
    RAISE EXCEPTION 'Usuário e Associação são obrigatórios.' USING ERRCODE = '22023';
  END IF;

  IF v_clean_role NOT IN ('gestao', 'gerencia', 'colaborador') THEN
    RAISE EXCEPTION 'Papel de associação inválido: "%". Aceitos: gestao, gerencia, colaborador.', v_clean_role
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
      IF v_clean_role <> 'colaborador' THEN
        RAISE EXCEPTION 'Permissão negada: Gerência só pode atribuir o papel "colaborador".'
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

  -- Detecção amigável de conflito de nicho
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
$$;

CREATE OR REPLACE FUNCTION public.admin_remove_association_membership(p_membership_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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
      IF v_mem.role <> 'colaborador' THEN
        RAISE EXCEPTION 'Permissão negada: Gerência só pode remover membros com papel "colaborador".'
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
$$;

CREATE OR REPLACE FUNCTION public.request_association_unlink(
  p_current_membership_id uuid,
  p_target_associacao_id uuid DEFAULT NULL,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_uid uuid := COALESCE(public.resolve_my_canonical_usuario_id(), auth.uid());
  v_is_global_admin boolean := public.is_admin_or_super_admin();
  v_is_target_manager boolean := false;
  v_mem record;
  v_existing_req_id uuid;
  v_req_id uuid;
BEGIN
  IF p_current_membership_id IS NULL THEN
    RAISE EXCEPTION 'Vínculo atual é obrigatório para solicitar desvinculação.' USING ERRCODE = '22023';
  END IF;

  SELECT m.* INTO v_mem
  FROM public.association_memberships m
  WHERE m.id = p_current_membership_id
    AND m.is_active = true
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Vínculo ativo não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  IF p_target_associacao_id IS NOT NULL THEN
    v_is_target_manager := public.has_association_role(p_target_associacao_id, ARRAY['gestao', 'gerencia']);
  END IF;

  IF NOT v_is_global_admin
     AND NOT v_is_target_manager
     AND v_mem.user_id <> v_caller_uid
     AND NOT public.is_current_usuario(v_mem.user_id)
  THEN
    RAISE EXCEPTION 'Permissão negada: apenas o próprio usuário, Super Admin/Admin ou Gestão/Gerência da associação de destino podem solicitar desvinculação.'
      USING ERRCODE = '42501';
  END IF;

  SELECT r.id INTO v_existing_req_id
  FROM public.association_unlink_requests r
  WHERE r.current_membership_id = p_current_membership_id
    AND r.status = 'pendente'
  LIMIT 1;

  IF v_existing_req_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'ok', true,
      'already_pending', true,
      'request_id', v_existing_req_id,
      'status', 'pendente'
    );
  END IF;

  INSERT INTO public.association_unlink_requests (
    user_id,
    current_membership_id,
    current_associacao_id,
    target_associacao_id,
    categoria,
    reason,
    status
  )
  VALUES (
    v_mem.user_id,
    v_mem.id,
    v_mem.associacao_id,
    p_target_associacao_id,
    v_mem.categoria,
    NULLIF(trim(COALESCE(p_reason, '')), ''),
    'pendente'
  )
  RETURNING id INTO v_req_id;

  RETURN jsonb_build_object(
    'ok', true,
    'already_pending', false,
    'request_id', v_req_id,
    'status', 'pendente'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_resolve_association_unlink(
  p_request_id uuid,
  p_approve boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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
      IF v_mem_role <> 'colaborador' THEN
        RAISE EXCEPTION 'Permissão negada: Gerência só pode resolver pedidos de membros com papel "colaborador".'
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
$$;

-- ----------------------------------------------------------------------------
-- 6. Blindagem Financeira & Chave Pix (SOMENTE super_admin, admin ou gestao da associação)
--    Bloqueia explicitamente gerencia, colaborador, operator e terceiros
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_association_pix_status(p_associacao_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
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

  IF public.is_admin_or_super_admin() THEN
    v_allowed := true;
  ELSIF public.has_association_role(p_associacao_id, ARRAY['gestao']) THEN
    v_allowed := true;
  ELSIF v_assoc.gestor_user_id IS NOT NULL AND public.is_current_usuario(v_assoc.gestor_user_id) THEN
    -- Só permite via gestor_user_id legado se não houver vínculo rebaixado (gerencia/colaborador)
    IF NOT EXISTS (
      SELECT 1 FROM public.association_memberships m
      WHERE (m.user_id = v_assoc.gestor_user_id OR public.is_current_usuario(m.user_id))
        AND m.associacao_id = p_associacao_id
        AND m.is_active = true
        AND m.role <> 'gestao'
    ) THEN
      v_allowed := true;
    END IF;
  END IF;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Permissão negada: apenas Super Admin, Admin ou Gestão da própria associação podem consultar dados financeiros/Pix.'
      USING ERRCODE = '42501';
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

  -- SOMENTE super_admin, admin (NUNCA operator!) ou gestao da própria associação (NUNCA gerencia nem colaborador!)
  IF public.is_admin_or_super_admin() THEN
    v_allowed := true;
  ELSIF public.has_association_role(p_associacao_id, ARRAY['gestao']) THEN
    v_allowed := true;
  END IF;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Permissão negada: apenas Super Admin, Admin ou Gestão da própria associação podem alterar a Chave Pix (Gerência, Colaborador e Operador são bloqueados).'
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

  INSERT INTO public.financial_compliance_logs (
    actor_user_id, actor_email, actor_role, event_type, friendly_message,
    entity_type, entity_id, competencia, amount, metadata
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

-- ----------------------------------------------------------------------------
-- 7. Blindagem das 4 RPCs `admin_get_*_associacao_overview` (Isolamento Estrito N:N)
-- ----------------------------------------------------------------------------

-- 7A. Mototáxi
CREATE OR REPLACE FUNCTION public.admin_get_mototaxi_associacao_overview(p_associacao_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ctx record;
  v_is_global_viewer boolean := false;
  v_effective_assoc_id uuid;
  v_caller_role_compat text;
  v_associacoes jsonb;
  v_motoristas jsonb;
  v_mensagens jsonb;
BEGIN
  SELECT * INTO v_ctx FROM public._resolve_caller_assoc_context_for_category('mototaxi') LIMIT 1;

  IF v_ctx.caller_id IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  v_is_global_viewer := v_ctx.caller_global_role IN ('super_admin', 'admin', 'operator');

  IF NOT v_is_global_viewer AND v_ctx.caller_assoc_role IS NULL THEN
    RAISE EXCEPTION 'Permissão insuficiente para acessar o módulo de Associação de Mototaxistas.' USING ERRCODE = '42501';
  END IF;

  IF NOT v_is_global_viewer THEN
    IF v_ctx.caller_associacao_id IS NULL THEN
      RETURN jsonb_build_object(
        'caller_role', 'associacao',
        'caller_effective_role', v_ctx.caller_effective_role,
        'caller_associacao_id', NULL,
        'associacoes', '[]'::jsonb,
        'motoristas', '[]'::jsonb,
        'mensagens_recentes', '[]'::jsonb
      );
    END IF;
    IF p_associacao_id IS NOT NULL AND p_associacao_id <> v_ctx.caller_associacao_id THEN
      RAISE EXCEPTION 'Acesso negado: membro de associação só pode consultar sua própria associação.' USING ERRCODE = '42501';
    END IF;
    v_effective_assoc_id := v_ctx.caller_associacao_id;
    v_caller_role_compat := 'associacao';
  ELSE
    v_effective_assoc_id := p_associacao_id;
    v_caller_role_compat := v_ctx.caller_global_role;
  END IF;

  WITH driver_links AS (
    SELECT
      u.id AS driver_id,
      COALESCE(NULLIF(BTRIM(u.nome), ''), NULLIF(BTRIM(pr.name), ''), u.email, 'Mototaxista') AS nome,
      u.email,
      COALESCE(NULLIF(BTRIM(u.telefone), ''), NULLIF(BTRIM(pr.phone), ''), '') AS telefone,
      COALESCE(u.status, 'ativo') AS status,
      COALESCE(u.associacao_id, am.assoc_id, pa.association_id) AS associacao_id,
      COALESCE(u.associacao_filiacao_at, am.created_at, pa.created_at, u.created_at) AS data_filiacao
    FROM public.usuarios u
    LEFT JOIN public.profiles pr ON pr.id = u.id
    LEFT JOIN LATERAL (
      SELECT COALESCE(m.associacao_id, NULLIF(to_jsonb(m)->>'association_id', '')::uuid) AS assoc_id, m.created_at
      FROM public.associacao_membros m
      WHERE m.prestador_id = u.id
        AND COALESCE(m.status, 'active') NOT IN ('removed', 'cancelled', 'rejected')
      ORDER BY m.created_at ASC
      LIMIT 1
    ) am ON TRUE
    LEFT JOIN LATERAL (
      SELECT p.association_id, p.created_at
      FROM public.provider_associations p
      WHERE p.provider_id = u.id
      ORDER BY p.created_at ASC
      LIMIT 1
    ) pa ON TRUE
    WHERE COALESCE(u.associacao_id, am.assoc_id, pa.association_id) IS NOT NULL
  ),
  scoped_assocs AS (
    SELECT a.*
    FROM public.associations a
    WHERE public.normalize_association_categoria(a.categoria) = 'mototaxi'
      AND (v_is_global_viewer OR a.id = v_ctx.caller_associacao_id)
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', sa.id,
        'cnpj', COALESCE(sa.cnpj, ''),
        'nome', COALESCE(NULLIF(BTRIM(sa.nome), ''), sa.name, 'Associação sem nome'),
        'endereco_sede', COALESCE(sa.endereco_sede, ''),
        'presidente_nome', COALESCE(sa.presidente_nome, ''),
        'presidente_cpf', CASE
          WHEN v_ctx.caller_effective_role IN ('colaborador', 'operator') THEN COALESCE(public.mask_cpf_center(sa.presidente_cpf), '')
          ELSE COALESCE(sa.presidente_cpf, '')
        END,
        'email_oficial', COALESCE(sa.email_oficial, ''),
        'telefone_responsavel', COALESCE(sa.telefone_responsavel, ''),
        'categoria', 'mototaxi',
        'total_motoristas', (SELECT count(*) FROM driver_links dl WHERE dl.associacao_id = sa.id)
      )
      ORDER BY COALESCE(NULLIF(BTRIM(sa.nome), ''), sa.name) ASC
    ),
    '[]'::jsonb
  )
  INTO v_associacoes
  FROM scoped_assocs sa;

  WITH driver_links AS (
    SELECT
      u.id AS driver_id,
      COALESCE(NULLIF(BTRIM(u.nome), ''), NULLIF(BTRIM(pr.name), ''), u.email, 'Mototaxista') AS nome,
      u.email,
      COALESCE(NULLIF(BTRIM(u.telefone), ''), NULLIF(BTRIM(pr.phone), ''), '') AS telefone,
      COALESCE(u.status, 'ativo') AS status,
      COALESCE(u.associacao_id, am.assoc_id, pa.association_id) AS associacao_id,
      COALESCE(u.associacao_filiacao_at, am.created_at, pa.created_at, u.created_at) AS data_filiacao
    FROM public.usuarios u
    LEFT JOIN public.profiles pr ON pr.id = u.id
    LEFT JOIN LATERAL (
      SELECT COALESCE(m.associacao_id, NULLIF(to_jsonb(m)->>'association_id', '')::uuid) AS assoc_id, m.created_at
      FROM public.associacao_membros m
      WHERE m.prestador_id = u.id
        AND COALESCE(m.status, 'active') NOT IN ('removed', 'cancelled', 'rejected')
      ORDER BY m.created_at ASC
      LIMIT 1
    ) am ON TRUE
    LEFT JOIN LATERAL (
      SELECT p.association_id, p.created_at
      FROM public.provider_associations p
      WHERE p.provider_id = u.id
      ORDER BY p.created_at ASC
      LIMIT 1
    ) pa ON TRUE
    WHERE COALESCE(u.associacao_id, am.assoc_id, pa.association_id) IS NOT NULL
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', dl.driver_id,
        'nome', dl.nome,
        'email', COALESCE(dl.email, ''),
        'telefone', dl.telefone,
        'status', dl.status,
        'associacao_id', dl.associacao_id,
        'associacao_nome', COALESCE(NULLIF(BTRIM(a.nome), ''), a.name, 'Associação'),
        'data_filiacao', dl.data_filiacao
      )
      ORDER BY dl.nome ASC
    ),
    '[]'::jsonb
  )
  INTO v_motoristas
  FROM driver_links dl
  JOIN public.associations a ON a.id = dl.associacao_id
  WHERE public.normalize_association_categoria(a.categoria) = 'mototaxi'
    AND (v_effective_assoc_id IS NULL OR dl.associacao_id = v_effective_assoc_id);

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', m.id,
        'associacao_id', m.associacao_id,
        'associacao_nome', COALESCE(NULLIF(BTRIM(a.nome), ''), a.name, 'Todas as Associações'),
        'titulo', m.titulo,
        'conteudo', m.conteudo,
        'total_destinatarios', m.total_destinatarios,
        'created_at', m.created_at
      )
      ORDER BY m.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_mensagens
  FROM (
    SELECT amsg.*
    FROM public.associacao_mensagens amsg
    LEFT JOIN public.associations a_chk ON a_chk.id = amsg.associacao_id
    WHERE (
      v_is_global_viewer
      AND (a_chk.id IS NULL OR public.normalize_association_categoria(a_chk.categoria) = 'mototaxi')
      AND (v_effective_assoc_id IS NULL OR amsg.associacao_id = v_effective_assoc_id)
    ) OR (
      NOT v_is_global_viewer
      AND amsg.associacao_id = v_ctx.caller_associacao_id
    )
    ORDER BY amsg.created_at DESC
    LIMIT 20
  ) m
  LEFT JOIN public.associations a ON a.id = m.associacao_id;

  RETURN jsonb_build_object(
    'caller_role', v_caller_role_compat,
    'caller_effective_role', v_ctx.caller_effective_role,
    'caller_associacao_id', v_ctx.caller_associacao_id,
    'associacoes', v_associacoes,
    'motoristas', v_motoristas,
    'mensagens_recentes', v_mensagens
  );
END;
$$;

-- 7B. Carros
CREATE OR REPLACE FUNCTION public.admin_get_carro_associacao_overview(p_associacao_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ctx record;
  v_is_global_viewer boolean := false;
  v_effective_assoc_id uuid;
  v_caller_role_compat text;
  v_associacoes jsonb;
  v_motoristas jsonb;
  v_mensagens jsonb;
BEGIN
  SELECT * INTO v_ctx FROM public._resolve_caller_assoc_context_for_category('carros') LIMIT 1;

  IF v_ctx.caller_id IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  v_is_global_viewer := v_ctx.caller_global_role IN ('super_admin', 'admin', 'operator');

  IF NOT v_is_global_viewer AND v_ctx.caller_assoc_role IS NULL THEN
    RAISE EXCEPTION 'Permissão insuficiente para acessar o módulo de Associação de Carros.' USING ERRCODE = '42501';
  END IF;

  IF NOT v_is_global_viewer THEN
    IF v_ctx.caller_associacao_id IS NULL THEN
      RAISE EXCEPTION 'Acesso negado: membro não pertence a nenhuma associação de Carros.' USING ERRCODE = '42501';
    END IF;
    IF p_associacao_id IS NOT NULL AND p_associacao_id <> v_ctx.caller_associacao_id THEN
      RAISE EXCEPTION 'Acesso negado: membro de associação só pode consultar sua própria associação.' USING ERRCODE = '42501';
    END IF;
    v_effective_assoc_id := v_ctx.caller_associacao_id;
    v_caller_role_compat := 'associacao';
  ELSE
    v_effective_assoc_id := p_associacao_id;
    v_caller_role_compat := v_ctx.caller_global_role;
  END IF;

  WITH driver_links AS (
    SELECT
      u.id AS driver_id,
      COALESCE(NULLIF(BTRIM(u.nome), ''), NULLIF(BTRIM(pr.name), ''), u.email, 'Motorista') AS nome,
      u.email,
      COALESCE(NULLIF(BTRIM(u.telefone), ''), NULLIF(BTRIM(pr.phone), ''), '') AS telefone,
      COALESCE(u.status, 'ativo') AS status,
      COALESCE(u.associacao_id, am.assoc_id, pa.association_id) AS associacao_id,
      COALESCE(u.associacao_filiacao_at, am.created_at, pa.created_at, u.created_at) AS data_filiacao
    FROM public.usuarios u
    LEFT JOIN public.profiles pr ON pr.id = u.id
    LEFT JOIN LATERAL (
      SELECT COALESCE(m.associacao_id, NULLIF(to_jsonb(m)->>'association_id', '')::uuid) AS assoc_id, m.created_at
      FROM public.associacao_membros m
      WHERE m.prestador_id = u.id
        AND COALESCE(m.status, 'active') NOT IN ('removed', 'cancelled', 'rejected')
      ORDER BY m.created_at ASC
      LIMIT 1
    ) am ON TRUE
    LEFT JOIN LATERAL (
      SELECT p.association_id, p.created_at
      FROM public.provider_associations p
      WHERE p.provider_id = u.id
      ORDER BY p.created_at ASC
      LIMIT 1
    ) pa ON TRUE
    WHERE COALESCE(u.associacao_id, am.assoc_id, pa.association_id) IS NOT NULL
  ),
  scoped_assocs AS (
    SELECT a.*
    FROM public.associations a
    WHERE public.normalize_association_categoria(a.categoria) = 'carros'
      AND (v_is_global_viewer OR a.id = v_ctx.caller_associacao_id)
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', sa.id,
        'cnpj', COALESCE(sa.cnpj, ''),
        'nome', COALESCE(NULLIF(BTRIM(sa.nome), ''), sa.name, 'Associação sem nome'),
        'endereco_sede', COALESCE(sa.endereco_sede, ''),
        'presidente_nome', COALESCE(sa.presidente_nome, ''),
        'presidente_cpf', CASE
          WHEN v_ctx.caller_effective_role IN ('colaborador', 'operator') THEN COALESCE(public.mask_cpf_center(sa.presidente_cpf), '')
          ELSE COALESCE(sa.presidente_cpf, '')
        END,
        'email_oficial', COALESCE(sa.email_oficial, ''),
        'telefone_responsavel', COALESCE(sa.telefone_responsavel, ''),
        'categoria', 'carro',
        'total_motoristas', (SELECT count(*) FROM driver_links dl WHERE dl.associacao_id = sa.id)
      )
      ORDER BY COALESCE(NULLIF(BTRIM(sa.nome), ''), sa.name) ASC
    ),
    '[]'::jsonb
  )
  INTO v_associacoes
  FROM scoped_assocs sa;

  WITH driver_links AS (
    SELECT
      u.id AS driver_id,
      COALESCE(NULLIF(BTRIM(u.nome), ''), NULLIF(BTRIM(pr.name), ''), u.email, 'Motorista') AS nome,
      u.email,
      COALESCE(NULLIF(BTRIM(u.telefone), ''), NULLIF(BTRIM(pr.phone), ''), '') AS telefone,
      COALESCE(u.status, 'ativo') AS status,
      COALESCE(u.associacao_id, am.assoc_id, pa.association_id) AS associacao_id,
      COALESCE(u.associacao_filiacao_at, am.created_at, pa.created_at, u.created_at) AS data_filiacao
    FROM public.usuarios u
    LEFT JOIN public.profiles pr ON pr.id = u.id
    LEFT JOIN LATERAL (
      SELECT COALESCE(m.associacao_id, NULLIF(to_jsonb(m)->>'association_id', '')::uuid) AS assoc_id, m.created_at
      FROM public.associacao_membros m
      WHERE m.prestador_id = u.id
        AND COALESCE(m.status, 'active') NOT IN ('removed', 'cancelled', 'rejected')
      ORDER BY m.created_at ASC
      LIMIT 1
    ) am ON TRUE
    LEFT JOIN LATERAL (
      SELECT p.association_id, p.created_at
      FROM public.provider_associations p
      WHERE p.provider_id = u.id
      ORDER BY p.created_at ASC
      LIMIT 1
    ) pa ON TRUE
    WHERE COALESCE(u.associacao_id, am.assoc_id, pa.association_id) IS NOT NULL
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', dl.driver_id,
        'nome', dl.nome,
        'email', COALESCE(dl.email, ''),
        'telefone', dl.telefone,
        'status', dl.status,
        'associacao_id', dl.associacao_id,
        'associacao_nome', COALESCE(NULLIF(BTRIM(a.nome), ''), a.name, 'Associação'),
        'data_filiacao', dl.data_filiacao
      )
      ORDER BY dl.nome ASC
    ),
    '[]'::jsonb
  )
  INTO v_motoristas
  FROM driver_links dl
  JOIN public.associations a ON a.id = dl.associacao_id
  WHERE public.normalize_association_categoria(a.categoria) = 'carros'
    AND (v_effective_assoc_id IS NULL OR dl.associacao_id = v_effective_assoc_id);

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', m.id,
        'associacao_id', m.associacao_id,
        'associacao_nome', COALESCE(NULLIF(BTRIM(a.nome), ''), a.name, 'Todas as Associações de Carros'),
        'titulo', m.titulo,
        'conteudo', m.conteudo,
        'total_destinatarios', m.total_destinatarios,
        'created_at', m.created_at
      )
      ORDER BY m.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_mensagens
  FROM (
    SELECT amsg.*
    FROM public.associacao_mensagens amsg
    LEFT JOIN public.associations a_chk ON a_chk.id = amsg.associacao_id
    WHERE (
      v_is_global_viewer
      AND public.normalize_association_categoria(a_chk.categoria) = 'carros'
      AND (v_effective_assoc_id IS NULL OR amsg.associacao_id = v_effective_assoc_id)
    ) OR (
      NOT v_is_global_viewer
      AND amsg.associacao_id = v_ctx.caller_associacao_id
    )
    ORDER BY amsg.created_at DESC
    LIMIT 20
  ) m
  LEFT JOIN public.associations a ON a.id = m.associacao_id;

  RETURN jsonb_build_object(
    'caller_role', v_caller_role_compat,
    'caller_effective_role', v_ctx.caller_effective_role,
    'caller_associacao_id', v_ctx.caller_associacao_id,
    'caller_associacao_categoria', 'carro',
    'associacoes', v_associacoes,
    'motoristas', v_motoristas,
    'mensagens_recentes', v_mensagens
  );
END;
$$;

-- 7C. Ambulantes
CREATE OR REPLACE FUNCTION public.admin_get_ambulante_associacao_overview(p_associacao_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ctx record;
  v_is_global_viewer boolean := false;
  v_effective_assoc_id uuid;
  v_caller_role_compat text;
  v_associacoes jsonb;
  v_ambulantes jsonb;
  v_mensagens jsonb;
BEGIN
  SELECT * INTO v_ctx FROM public._resolve_caller_assoc_context_for_category('ambulantes') LIMIT 1;

  IF v_ctx.caller_id IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  v_is_global_viewer := v_ctx.caller_global_role IN ('super_admin', 'admin', 'operator');

  IF NOT v_is_global_viewer AND v_ctx.caller_assoc_role IS NULL THEN
    RAISE EXCEPTION 'Permissão insuficiente para acessar o módulo de Associação de Ambulantes.' USING ERRCODE = '42501';
  END IF;

  IF NOT v_is_global_viewer THEN
    IF v_ctx.caller_associacao_id IS NULL THEN
      RAISE EXCEPTION 'Acesso negado: membro não pertence a nenhuma associação de Ambulantes.' USING ERRCODE = '42501';
    END IF;
    IF p_associacao_id IS NOT NULL AND p_associacao_id <> v_ctx.caller_associacao_id THEN
      RAISE EXCEPTION 'Acesso negado: membro de associação só pode consultar sua própria associação.' USING ERRCODE = '42501';
    END IF;
    v_effective_assoc_id := v_ctx.caller_associacao_id;
    v_caller_role_compat := 'associacao';
  ELSE
    v_effective_assoc_id := p_associacao_id;
    v_caller_role_compat := v_ctx.caller_global_role;
  END IF;

  WITH vendor_links AS (
    SELECT
      u.id AS vendor_id,
      COALESCE(NULLIF(BTRIM(pamb.nome_comercial), ''), NULLIF(BTRIM(u.nome), ''), NULLIF(BTRIM(pr.name), ''), u.email, 'Ambulante') AS nome,
      u.email,
      COALESCE(NULLIF(BTRIM(pamb.telefone), ''), NULLIF(BTRIM(u.telefone), ''), NULLIF(BTRIM(pr.phone), ''), '') AS telefone,
      COALESCE(u.status, 'ativo') AS status,
      COALESCE(u.associacao_id, am.assoc_id, pa.association_id) AS associacao_id,
      COALESCE(u.associacao_filiacao_at, am.created_at, pa.created_at, u.created_at) AS data_filiacao,
      COALESCE(pamb.praia_referencia, sess.praia_referencia, '') AS praia_referencia,
      COALESCE(pamb.possui_alvara, false) AS possui_alvara,
      COALESCE(pamb.alvara_verificado, false) AS alvara_verificado,
      COALESCE(pamb.kyc_status, 'pending') AS kyc_status,
      COALESCE(sess.is_online, pamb.is_online, false) AS is_online,
      (
        SELECT count(*)::integer
        FROM public.estoque_ambulante ea
        WHERE ea.id_ambulante = u.id
          AND COALESCE(ea.quantidade, 0) > 0
          AND COALESCE(ea.disponivel, true) = true
      ) AS total_itens_estoque
    FROM public.usuarios u
    LEFT JOIN public.profiles pr ON pr.id = u.id
    LEFT JOIN public.prestador_ambulante pamb ON pamb.user_id = u.id
    LEFT JOIN LATERAL (
      SELECT s.is_online, s.praia_referencia
      FROM public.ambulante_sessions s
      WHERE s.prestador_id = u.id
      ORDER BY s.updated_at DESC NULLS LAST, s.created_at DESC
      LIMIT 1
    ) sess ON TRUE
    LEFT JOIN LATERAL (
      SELECT COALESCE(m.associacao_id, NULLIF(to_jsonb(m)->>'association_id', '')::uuid) AS assoc_id, m.created_at
      FROM public.associacao_membros m
      WHERE m.prestador_id = u.id
        AND COALESCE(m.status, 'active') NOT IN ('removed', 'cancelled', 'rejected')
      ORDER BY m.created_at ASC
      LIMIT 1
    ) am ON TRUE
    LEFT JOIN LATERAL (
      SELECT p.association_id, p.created_at
      FROM public.provider_associations p
      WHERE p.provider_id = u.id
      ORDER BY p.created_at ASC
      LIMIT 1
    ) pa ON TRUE
    WHERE COALESCE(u.associacao_id, am.assoc_id, pa.association_id) IS NOT NULL
  ),
  scoped_assocs AS (
    SELECT a.*
    FROM public.associations a
    WHERE public.normalize_association_categoria(a.categoria) = 'ambulantes'
      AND (v_is_global_viewer OR a.id = v_ctx.caller_associacao_id)
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', sa.id,
        'cnpj', COALESCE(sa.cnpj, ''),
        'nome', COALESCE(NULLIF(BTRIM(sa.nome), ''), sa.name, 'Associação sem nome'),
        'endereco_sede', COALESCE(sa.endereco_sede, ''),
        'presidente_nome', COALESCE(sa.presidente_nome, ''),
        'presidente_cpf', CASE
          WHEN v_ctx.caller_effective_role IN ('colaborador', 'operator') THEN COALESCE(public.mask_cpf_center(sa.presidente_cpf), '')
          ELSE COALESCE(sa.presidente_cpf, '')
        END,
        'email_oficial', COALESCE(sa.email_oficial, ''),
        'telefone_responsavel', COALESCE(sa.telefone_responsavel, ''),
        'praias_atuacao', COALESCE(sa.praias_atuacao, '{}'::text[]),
        'categoria', 'ambulante',
        'total_ambulantes', (SELECT count(*) FROM vendor_links vl WHERE vl.associacao_id = sa.id)
      )
      ORDER BY COALESCE(NULLIF(BTRIM(sa.nome), ''), sa.name) ASC
    ),
    '[]'::jsonb
  )
  INTO v_associacoes
  FROM scoped_assocs sa;

  WITH vendor_links AS (
    SELECT
      u.id AS vendor_id,
      COALESCE(NULLIF(BTRIM(pamb.nome_comercial), ''), NULLIF(BTRIM(u.nome), ''), NULLIF(BTRIM(pr.name), ''), u.email, 'Ambulante') AS nome,
      u.email,
      COALESCE(NULLIF(BTRIM(pamb.telefone), ''), NULLIF(BTRIM(u.telefone), ''), NULLIF(BTRIM(pr.phone), ''), '') AS telefone,
      COALESCE(u.status, 'ativo') AS status,
      COALESCE(u.associacao_id, am.assoc_id, pa.association_id) AS associacao_id,
      COALESCE(u.associacao_filiacao_at, am.created_at, pa.created_at, u.created_at) AS data_filiacao,
      COALESCE(pamb.praia_referencia, sess.praia_referencia, '') AS praia_referencia,
      COALESCE(pamb.possui_alvara, false) AS possui_alvara,
      COALESCE(pamb.alvara_verificado, false) AS alvara_verificado,
      COALESCE(pamb.kyc_status, 'pending') AS kyc_status,
      COALESCE(sess.is_online, pamb.is_online, false) AS is_online,
      (
        SELECT count(*)::integer
        FROM public.estoque_ambulante ea
        WHERE ea.id_ambulante = u.id
          AND COALESCE(ea.quantidade, 0) > 0
          AND COALESCE(ea.disponivel, true) = true
      ) AS total_itens_estoque
    FROM public.usuarios u
    LEFT JOIN public.profiles pr ON pr.id = u.id
    LEFT JOIN public.prestador_ambulante pamb ON pamb.user_id = u.id
    LEFT JOIN LATERAL (
      SELECT s.is_online, s.praia_referencia
      FROM public.ambulante_sessions s
      WHERE s.prestador_id = u.id
      ORDER BY s.updated_at DESC NULLS LAST, s.created_at DESC
      LIMIT 1
    ) sess ON TRUE
    LEFT JOIN LATERAL (
      SELECT COALESCE(m.associacao_id, NULLIF(to_jsonb(m)->>'association_id', '')::uuid) AS assoc_id, m.created_at
      FROM public.associacao_membros m
      WHERE m.prestador_id = u.id
        AND COALESCE(m.status, 'active') NOT IN ('removed', 'cancelled', 'rejected')
      ORDER BY m.created_at ASC
      LIMIT 1
    ) am ON TRUE
    LEFT JOIN LATERAL (
      SELECT p.association_id, p.created_at
      FROM public.provider_associations p
      WHERE p.provider_id = u.id
      ORDER BY p.created_at ASC
      LIMIT 1
    ) pa ON TRUE
    WHERE COALESCE(u.associacao_id, am.assoc_id, pa.association_id) IS NOT NULL
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', vl.vendor_id,
        'nome', vl.nome,
        'email', COALESCE(vl.email, ''),
        'telefone', vl.telefone,
        'status', vl.status,
        'associacao_id', vl.associacao_id,
        'associacao_nome', COALESCE(NULLIF(BTRIM(a.nome), ''), a.name, 'Associação'),
        'data_filiacao', vl.data_filiacao,
        'praia_referencia', vl.praia_referencia,
        'possui_alvara', vl.possui_alvara,
        'alvara_verificado', vl.alvara_verificado,
        'kyc_status', vl.kyc_status,
        'is_online', vl.is_online,
        'total_itens_estoque', vl.total_itens_estoque
      )
      ORDER BY vl.nome ASC
    ),
    '[]'::jsonb
  )
  INTO v_ambulantes
  FROM vendor_links vl
  JOIN public.associations a ON a.id = vl.associacao_id
  WHERE public.normalize_association_categoria(a.categoria) = 'ambulantes'
    AND (v_effective_assoc_id IS NULL OR vl.associacao_id = v_effective_assoc_id);

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', m.id,
        'associacao_id', m.associacao_id,
        'associacao_nome', COALESCE(NULLIF(BTRIM(a.nome), ''), a.name, 'Todas as Associações de Ambulantes'),
        'titulo', m.titulo,
        'conteudo', m.conteudo,
        'total_destinatarios', m.total_destinatarios,
        'created_at', m.created_at
      )
      ORDER BY m.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_mensagens
  FROM (
    SELECT amsg.*
    FROM public.associacao_mensagens amsg
    LEFT JOIN public.associations a_chk ON a_chk.id = amsg.associacao_id
    WHERE (
      v_is_global_viewer
      AND public.normalize_association_categoria(a_chk.categoria) = 'ambulantes'
      AND (v_effective_assoc_id IS NULL OR amsg.associacao_id = v_effective_assoc_id)
    ) OR (
      NOT v_is_global_viewer
      AND amsg.associacao_id = v_ctx.caller_associacao_id
    )
    ORDER BY amsg.created_at DESC
    LIMIT 20
  ) m
  LEFT JOIN public.associations a ON a.id = m.associacao_id;

  RETURN jsonb_build_object(
    'caller_role', v_caller_role_compat,
    'caller_effective_role', v_ctx.caller_effective_role,
    'caller_associacao_id', v_ctx.caller_associacao_id,
    'caller_associacao_categoria', 'ambulante',
    'associacoes', v_associacoes,
    'ambulantes', v_ambulantes,
    'mensagens_recentes', v_mensagens
  );
END;
$$;

-- 7D. Diaristas
CREATE OR REPLACE FUNCTION public.admin_get_diarista_associacao_overview(p_associacao_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ctx record;
  v_is_global_viewer boolean := false;
  v_effective_assoc_id uuid;
  v_caller_role_compat text;
  v_associacoes jsonb;
  v_diaristas jsonb;
  v_mensagens jsonb;
BEGIN
  SELECT * INTO v_ctx FROM public._resolve_caller_assoc_context_for_category('diaristas') LIMIT 1;

  IF v_ctx.caller_id IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  v_is_global_viewer := v_ctx.caller_global_role IN ('super_admin', 'admin', 'operator');

  IF NOT v_is_global_viewer AND v_ctx.caller_assoc_role IS NULL THEN
    RAISE EXCEPTION 'Permissão insuficiente para acessar o módulo de Associação de Diaristas.' USING ERRCODE = '42501';
  END IF;

  IF NOT v_is_global_viewer THEN
    IF v_ctx.caller_associacao_id IS NULL THEN
      RAISE EXCEPTION 'Acesso negado: membro não pertence a nenhuma associação de Diaristas.' USING ERRCODE = '42501';
    END IF;
    IF p_associacao_id IS NOT NULL AND p_associacao_id <> v_ctx.caller_associacao_id THEN
      RAISE EXCEPTION 'Acesso negado: membro de associação só pode consultar sua própria associação.' USING ERRCODE = '42501';
    END IF;
    v_effective_assoc_id := v_ctx.caller_associacao_id;
    v_caller_role_compat := 'associacao';
  ELSE
    v_effective_assoc_id := p_associacao_id;
    v_caller_role_compat := v_ctx.caller_global_role;
  END IF;

  WITH diarista_links AS (
    SELECT
      u.id AS diarista_id,
      COALESCE(NULLIF(BTRIM(dp.nome), ''), NULLIF(BTRIM(u.nome), ''), NULLIF(BTRIM(pr.name), ''), u.email, 'Diarista') AS nome,
      u.email,
      COALESCE(NULLIF(BTRIM(dp.telefone), ''), NULLIF(BTRIM(u.telefone), ''), NULLIF(BTRIM(pr.phone), ''), '') AS telefone,
      COALESCE(u.status, 'ativo') AS status,
      COALESCE(u.associacao_id, am.assoc_id, pa.association_id) AS associacao_id,
      COALESCE(u.associacao_filiacao_at, am.created_at, pa.created_at, u.created_at) AS data_filiacao,
      COALESCE(dp.bairros_atendimento, '{}'::text[]) AS bairros_atendimento,
      COALESCE(dp.valor_por_m2, 0)::numeric AS valor_por_m2,
      COALESCE(dp.antecedentes_verificado, false) AS antecedentes_verificado,
      (NULLIF(BTRIM(COALESCE(dp.antecedentes_photo_url, '')), '') IS NOT NULL) AS possui_antecedentes,
      COALESCE(dp.kyc_status, 'pending') AS kyc_status,
      COALESCE(dp.is_online, false) AS is_online,
      (
        SELECT count(*)::integer
        FROM public.diarista_agendamentos da
        WHERE da.diarista_id = u.id
      ) AS total_agendamentos
    FROM public.usuarios u
    LEFT JOIN public.profiles pr ON pr.id = u.id
    LEFT JOIN public.diarista_perfis dp ON dp.user_id = u.id
    LEFT JOIN LATERAL (
      SELECT COALESCE(m.associacao_id, NULLIF(to_jsonb(m)->>'association_id', '')::uuid) AS assoc_id, m.created_at
      FROM public.associacao_membros m
      WHERE m.prestador_id = u.id
        AND COALESCE(m.status, 'active') NOT IN ('removed', 'cancelled', 'rejected')
      ORDER BY m.created_at ASC
      LIMIT 1
    ) am ON TRUE
    LEFT JOIN LATERAL (
      SELECT p.association_id, p.created_at
      FROM public.provider_associations p
      WHERE p.provider_id = u.id
      ORDER BY p.created_at ASC
      LIMIT 1
    ) pa ON TRUE
    WHERE COALESCE(u.associacao_id, am.assoc_id, pa.association_id) IS NOT NULL
  ),
  scoped_assocs AS (
    SELECT a.*
    FROM public.associations a
    WHERE public.normalize_association_categoria(a.categoria) = 'diaristas'
      AND (v_is_global_viewer OR a.id = v_ctx.caller_associacao_id)
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', sa.id,
        'cnpj', COALESCE(sa.cnpj, ''),
        'nome', COALESCE(NULLIF(BTRIM(sa.nome), ''), sa.name, 'Associação sem nome'),
        'endereco_sede', COALESCE(sa.endereco_sede, ''),
        'presidente_nome', COALESCE(sa.presidente_nome, ''),
        'presidente_cpf', CASE
          WHEN v_ctx.caller_effective_role IN ('colaborador', 'operator') THEN COALESCE(public.mask_cpf_center(sa.presidente_cpf), '')
          ELSE COALESCE(sa.presidente_cpf, '')
        END,
        'email_oficial', COALESCE(sa.email_oficial, ''),
        'telefone_responsavel', COALESCE(sa.telefone_responsavel, ''),
        'bairros_atuacao', COALESCE(sa.bairros_atuacao, '{}'::text[]),
        'categoria', 'diarista',
        'total_diaristas', (SELECT count(*) FROM diarista_links dl WHERE dl.associacao_id = sa.id)
      )
      ORDER BY COALESCE(NULLIF(BTRIM(sa.nome), ''), sa.name) ASC
    ),
    '[]'::jsonb
  )
  INTO v_associacoes
  FROM scoped_assocs sa;

  WITH diarista_links AS (
    SELECT
      u.id AS diarista_id,
      COALESCE(NULLIF(BTRIM(dp.nome), ''), NULLIF(BTRIM(u.nome), ''), NULLIF(BTRIM(pr.name), ''), u.email, 'Diarista') AS nome,
      u.email,
      COALESCE(NULLIF(BTRIM(dp.telefone), ''), NULLIF(BTRIM(u.telefone), ''), NULLIF(BTRIM(pr.phone), ''), '') AS telefone,
      COALESCE(u.status, 'ativo') AS status,
      COALESCE(u.associacao_id, am.assoc_id, pa.association_id) AS associacao_id,
      COALESCE(u.associacao_filiacao_at, am.created_at, pa.created_at, u.created_at) AS data_filiacao,
      COALESCE(dp.bairros_atendimento, '{}'::text[]) AS bairros_atendimento,
      COALESCE(dp.valor_por_m2, 0)::numeric AS valor_por_m2,
      COALESCE(dp.antecedentes_verificado, false) AS antecedentes_verificado,
      (NULLIF(BTRIM(COALESCE(dp.antecedentes_photo_url, '')), '') IS NOT NULL) AS possui_antecedentes,
      COALESCE(dp.kyc_status, 'pending') AS kyc_status,
      COALESCE(dp.is_online, false) AS is_online,
      (
        SELECT count(*)::integer
        FROM public.diarista_agendamentos da
        WHERE da.diarista_id = u.id
      ) AS total_agendamentos
    FROM public.usuarios u
    LEFT JOIN public.profiles pr ON pr.id = u.id
    LEFT JOIN public.diarista_perfis dp ON dp.user_id = u.id
    LEFT JOIN LATERAL (
      SELECT COALESCE(m.associacao_id, NULLIF(to_jsonb(m)->>'association_id', '')::uuid) AS assoc_id, m.created_at
      FROM public.associacao_membros m
      WHERE m.prestador_id = u.id
        AND COALESCE(m.status, 'active') NOT IN ('removed', 'cancelled', 'rejected')
      ORDER BY m.created_at ASC
      LIMIT 1
    ) am ON TRUE
    LEFT JOIN LATERAL (
      SELECT p.association_id, p.created_at
      FROM public.provider_associations p
      WHERE p.provider_id = u.id
      ORDER BY p.created_at ASC
      LIMIT 1
    ) pa ON TRUE
    WHERE COALESCE(u.associacao_id, am.assoc_id, pa.association_id) IS NOT NULL
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', dl.diarista_id,
        'nome', dl.nome,
        'email', COALESCE(dl.email, ''),
        'telefone', dl.telefone,
        'status', dl.status,
        'associacao_id', dl.associacao_id,
        'associacao_nome', COALESCE(NULLIF(BTRIM(a.nome), ''), a.name, 'Associação'),
        'data_filiacao', dl.data_filiacao,
        'bairros_atendimento', dl.bairros_atendimento,
        'valor_por_m2', dl.valor_por_m2,
        'antecedentes_verificado', dl.antecedentes_verificado,
        'possui_antecedentes', dl.possui_antecedentes,
        'kyc_status', dl.kyc_status,
        'is_online', dl.is_online,
        'total_agendamentos', dl.total_agendamentos
      )
      ORDER BY dl.nome ASC
    ),
    '[]'::jsonb
  )
  INTO v_diaristas
  FROM diarista_links dl
  JOIN public.associations a ON a.id = dl.associacao_id
  WHERE public.normalize_association_categoria(a.categoria) = 'diaristas'
    AND (v_effective_assoc_id IS NULL OR dl.associacao_id = v_effective_assoc_id);

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', m.id,
        'associacao_id', m.associacao_id,
        'associacao_nome', COALESCE(NULLIF(BTRIM(a.nome), ''), a.name, 'Todas as Associações de Diaristas'),
        'titulo', m.titulo,
        'conteudo', m.conteudo,
        'total_destinatarios', m.total_destinatarios,
        'created_at', m.created_at
      )
      ORDER BY m.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_mensagens
  FROM (
    SELECT amsg.*
    FROM public.associacao_mensagens amsg
    LEFT JOIN public.associations a_chk ON a_chk.id = amsg.associacao_id
    WHERE (
      v_is_global_viewer
      AND public.normalize_association_categoria(a_chk.categoria) = 'diaristas'
      AND (v_effective_assoc_id IS NULL OR amsg.associacao_id = v_effective_assoc_id)
    ) OR (
      NOT v_is_global_viewer
      AND amsg.associacao_id = v_ctx.caller_associacao_id
    )
    ORDER BY amsg.created_at DESC
    LIMIT 20
  ) m
  LEFT JOIN public.associations a ON a.id = m.associacao_id;

  RETURN jsonb_build_object(
    'caller_role', v_caller_role_compat,
    'caller_effective_role', v_ctx.caller_effective_role,
    'caller_associacao_id', v_ctx.caller_associacao_id,
    'caller_associacao_categoria', 'diarista',
    'associacoes', v_associacoes,
    'diaristas', v_diaristas,
    'mensagens_recentes', v_mensagens
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. Blindagem das 4 RPCs `admin_update_*_associacao_dados`
--    Somente super_admin, admin ou gestao/gerencia da própria associação
--    Bloqueia explicitamente colaborador e operator!
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_update_mototaxi_associacao_dados(
  p_associacao_id uuid,
  p_cnpj text,
  p_nome text,
  p_endereco_sede text,
  p_presidente_nome text,
  p_presidente_cpf text,
  p_email_oficial text,
  p_telefone_responsavel text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ctx record;
  v_updated public.associations%ROWTYPE;
BEGIN
  SELECT * INTO v_ctx FROM public._resolve_caller_assoc_context_for_category('mototaxi') LIMIT 1;

  IF v_ctx.caller_id IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  IF v_ctx.caller_effective_role NOT IN ('super_admin', 'admin', 'gestao', 'gerencia') THEN
    RAISE EXCEPTION 'Permissão negada: colaboradores e operadores não podem editar dados jurídicos ou cadastrais da associação.' USING ERRCODE = '42501';
  END IF;

  IF v_ctx.caller_effective_role IN ('gestao', 'gerencia') AND (v_ctx.caller_associacao_id IS NULL OR v_ctx.caller_associacao_id <> p_associacao_id) THEN
    RAISE EXCEPTION 'Acesso negado: você só pode editar dados da sua própria associação.' USING ERRCODE = '42501';
  END IF;

  IF NULLIF(BTRIM(p_nome), '') IS NULL THEN
    RAISE EXCEPTION 'O nome da associação é obrigatório.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.associations
  SET
    cnpj = NULLIF(BTRIM(p_cnpj), ''),
    name = BTRIM(p_nome),
    nome = BTRIM(p_nome),
    endereco_sede = NULLIF(BTRIM(p_endereco_sede), ''),
    presidente_nome = NULLIF(BTRIM(p_presidente_nome), ''),
    presidente_cpf = NULLIF(BTRIM(p_presidente_cpf), ''),
    email_oficial = NULLIF(BTRIM(p_email_oficial), ''),
    telefone_responsavel = NULLIF(BTRIM(p_telefone_responsavel), ''),
    updated_at = now()
  WHERE id = p_associacao_id
    AND public.normalize_association_categoria(categoria) = 'mototaxi'
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Associação de Mototaxistas não encontrada.' USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object(
    'id', v_updated.id,
    'cnpj', COALESCE(v_updated.cnpj, ''),
    'nome', COALESCE(v_updated.nome, v_updated.name, ''),
    'endereco_sede', COALESCE(v_updated.endereco_sede, ''),
    'presidente_nome', COALESCE(v_updated.presidente_nome, ''),
    'presidente_cpf', COALESCE(v_updated.presidente_cpf, ''),
    'email_oficial', COALESCE(v_updated.email_oficial, ''),
    'telefone_responsavel', COALESCE(v_updated.telefone_responsavel, ''),
    'categoria', 'mototaxi'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_update_carro_associacao_dados(
  p_associacao_id uuid,
  p_cnpj text,
  p_nome text,
  p_endereco_sede text,
  p_presidente_nome text,
  p_presidente_cpf text,
  p_email_oficial text,
  p_telefone_responsavel text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ctx record;
  v_updated public.associations%ROWTYPE;
BEGIN
  SELECT * INTO v_ctx FROM public._resolve_caller_assoc_context_for_category('carros') LIMIT 1;

  IF v_ctx.caller_id IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  IF v_ctx.caller_effective_role NOT IN ('super_admin', 'admin', 'gestao', 'gerencia') THEN
    RAISE EXCEPTION 'Permissão negada: colaboradores e operadores não podem editar dados jurídicos ou cadastrais da associação.' USING ERRCODE = '42501';
  END IF;

  IF v_ctx.caller_effective_role IN ('gestao', 'gerencia') AND (v_ctx.caller_associacao_id IS NULL OR v_ctx.caller_associacao_id <> p_associacao_id) THEN
    RAISE EXCEPTION 'Acesso negado: você só pode editar dados da sua própria associação.' USING ERRCODE = '42501';
  END IF;

  IF NULLIF(BTRIM(p_nome), '') IS NULL THEN
    RAISE EXCEPTION 'O nome da associação é obrigatório.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.associations
  SET
    cnpj = NULLIF(BTRIM(p_cnpj), ''),
    name = BTRIM(p_nome),
    nome = BTRIM(p_nome),
    endereco_sede = NULLIF(BTRIM(p_endereco_sede), ''),
    presidente_nome = NULLIF(BTRIM(p_presidente_nome), ''),
    presidente_cpf = NULLIF(BTRIM(p_presidente_cpf), ''),
    email_oficial = NULLIF(BTRIM(p_email_oficial), ''),
    telefone_responsavel = NULLIF(BTRIM(p_telefone_responsavel), ''),
    updated_at = now()
  WHERE id = p_associacao_id
    AND public.normalize_association_categoria(categoria) = 'carros'
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Associação de Carros não encontrada.' USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object(
    'id', v_updated.id,
    'cnpj', COALESCE(v_updated.cnpj, ''),
    'nome', COALESCE(v_updated.nome, v_updated.name, ''),
    'endereco_sede', COALESCE(v_updated.endereco_sede, ''),
    'presidente_nome', COALESCE(v_updated.presidente_nome, ''),
    'presidente_cpf', COALESCE(v_updated.presidente_cpf, ''),
    'email_oficial', COALESCE(v_updated.email_oficial, ''),
    'telefone_responsavel', COALESCE(v_updated.telefone_responsavel, ''),
    'categoria', 'carro'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_update_ambulante_associacao_dados(
  p_associacao_id uuid,
  p_cnpj text,
  p_nome text,
  p_endereco_sede text,
  p_presidente_nome text,
  p_presidente_cpf text,
  p_email_oficial text,
  p_telefone_responsavel text,
  p_praias_atuacao text[] DEFAULT '{}'::text[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ctx record;
  v_updated public.associations%ROWTYPE;
BEGIN
  SELECT * INTO v_ctx FROM public._resolve_caller_assoc_context_for_category('ambulantes') LIMIT 1;

  IF v_ctx.caller_id IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  IF v_ctx.caller_effective_role NOT IN ('super_admin', 'admin', 'gestao', 'gerencia') THEN
    RAISE EXCEPTION 'Permissão negada: colaboradores e operadores não podem editar dados jurídicos ou cadastrais da associação.' USING ERRCODE = '42501';
  END IF;

  IF v_ctx.caller_effective_role IN ('gestao', 'gerencia') AND (v_ctx.caller_associacao_id IS NULL OR v_ctx.caller_associacao_id <> p_associacao_id) THEN
    RAISE EXCEPTION 'Acesso negado: você só pode editar dados da sua própria associação.' USING ERRCODE = '42501';
  END IF;

  IF NULLIF(BTRIM(p_nome), '') IS NULL THEN
    RAISE EXCEPTION 'O nome da associação é obrigatório.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.associations
  SET
    cnpj = NULLIF(BTRIM(p_cnpj), ''),
    name = BTRIM(p_nome),
    nome = BTRIM(p_nome),
    endereco_sede = NULLIF(BTRIM(p_endereco_sede), ''),
    presidente_nome = NULLIF(BTRIM(p_presidente_nome), ''),
    presidente_cpf = NULLIF(BTRIM(p_presidente_cpf), ''),
    email_oficial = NULLIF(BTRIM(p_email_oficial), ''),
    telefone_responsavel = NULLIF(BTRIM(p_telefone_responsavel), ''),
    praias_atuacao = COALESCE(p_praias_atuacao, '{}'::text[]),
    updated_at = now()
  WHERE id = p_associacao_id
    AND public.normalize_association_categoria(categoria) = 'ambulantes'
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Associação de Ambulantes não encontrada.' USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object(
    'id', v_updated.id,
    'cnpj', COALESCE(v_updated.cnpj, ''),
    'nome', COALESCE(v_updated.nome, v_updated.name, ''),
    'endereco_sede', COALESCE(v_updated.endereco_sede, ''),
    'presidente_nome', COALESCE(v_updated.presidente_nome, ''),
    'presidente_cpf', COALESCE(v_updated.presidente_cpf, ''),
    'email_oficial', COALESCE(v_updated.email_oficial, ''),
    'telefone_responsavel', COALESCE(v_updated.telefone_responsavel, ''),
    'praias_atuacao', COALESCE(v_updated.praias_atuacao, '{}'::text[]),
    'categoria', 'ambulante'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_update_diarista_associacao_dados(
  p_associacao_id uuid,
  p_cnpj text,
  p_nome text,
  p_endereco_sede text,
  p_presidente_nome text,
  p_presidente_cpf text,
  p_email_oficial text,
  p_telefone_responsavel text,
  p_bairros_atuacao text[] DEFAULT '{}'::text[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ctx record;
  v_updated public.associations%ROWTYPE;
BEGIN
  SELECT * INTO v_ctx FROM public._resolve_caller_assoc_context_for_category('diaristas') LIMIT 1;

  IF v_ctx.caller_id IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  IF v_ctx.caller_effective_role NOT IN ('super_admin', 'admin', 'gestao', 'gerencia') THEN
    RAISE EXCEPTION 'Permissão negada: colaboradores e operadores não podem editar dados jurídicos ou cadastrais da associação.' USING ERRCODE = '42501';
  END IF;

  IF v_ctx.caller_effective_role IN ('gestao', 'gerencia') AND (v_ctx.caller_associacao_id IS NULL OR v_ctx.caller_associacao_id <> p_associacao_id) THEN
    RAISE EXCEPTION 'Acesso negado: você só pode editar dados da sua própria associação.' USING ERRCODE = '42501';
  END IF;

  IF NULLIF(BTRIM(p_nome), '') IS NULL THEN
    RAISE EXCEPTION 'O nome da associação é obrigatório.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.associations
  SET
    cnpj = NULLIF(BTRIM(p_cnpj), ''),
    name = BTRIM(p_nome),
    nome = BTRIM(p_nome),
    endereco_sede = NULLIF(BTRIM(p_endereco_sede), ''),
    presidente_nome = NULLIF(BTRIM(p_presidente_nome), ''),
    presidente_cpf = NULLIF(BTRIM(p_presidente_cpf), ''),
    email_oficial = NULLIF(BTRIM(p_email_oficial), ''),
    telefone_responsavel = NULLIF(BTRIM(p_telefone_responsavel), ''),
    bairros_atuacao = COALESCE(p_bairros_atuacao, '{}'::text[]),
    updated_at = now()
  WHERE id = p_associacao_id
    AND public.normalize_association_categoria(categoria) = 'diaristas'
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Associação de Diaristas não encontrada.' USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object(
    'id', v_updated.id,
    'cnpj', COALESCE(v_updated.cnpj, ''),
    'nome', COALESCE(v_updated.nome, v_updated.name, ''),
    'endereco_sede', COALESCE(v_updated.endereco_sede, ''),
    'presidente_nome', COALESCE(v_updated.presidente_nome, ''),
    'presidente_cpf', COALESCE(v_updated.presidente_cpf, ''),
    'email_oficial', COALESCE(v_updated.email_oficial, ''),
    'telefone_responsavel', COALESCE(v_updated.telefone_responsavel, ''),
    'bairros_atuacao', COALESCE(v_updated.bairros_atuacao, '{}'::text[]),
    'categoria', 'diarista'
  );
END;
$$;

NOTIFY pgrst, 'reload schema';
