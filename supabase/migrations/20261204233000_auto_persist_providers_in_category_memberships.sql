-- ============================================================================
-- Migration: 20261204233000_auto_persist_providers_in_category_memberships.sql
-- Version:   v1.22.1-ambulantes-gamerbet-categories-and-auto-provider-sync
-- Goals:
--   1. Support unlinked providers (associacao_id IS NULL) in
--      public.association_memberships exclusively when role = 'prestador',
--      preserving strict uniqueness per (user_id, categoria) WHERE is_active.
--   2. Guarantee get_my_access_context() NEVER grants has_admin_access = true
--      for role = 'prestador' (with or without association).
--   3. Create SECURITY DEFINER idempotent function
--      public.sync_provider_category_membership(p_user_id, p_categoria, p_associacao_id)
--      that never demotes admin roles (gestao, gerencia, colaborador).
--   4. Attach AFTER INSERT OR UPDATE triggers across ALL 5 provider categories:
--      - public.prestador_ambulante ('ambulantes')
--      - public.prestador_mototaxi  ('mototaxi')
--      - public.prestador_carro     ('carros')
--      - public.diarista_perfis     ('diaristas')
--      - public.coco_colaboradores  ('coleta_seletiva', perfil = 'prestador')
--      plus public.provider_associations to propagate subsequent linking.
--   5. Execute immediate idempotent backfill across all 5 categories.
--   6. Update public.admin_list_association_collaborators(p_categoria, p_associacao_id)
--      to return associacao_id, associacao_nome, and kyc_status, showing ALL
--      category members (including unlinked prestadores) in global view for
--      super_admin/admin/operator while preserving strict multi-tenant
--      isolation for local association managers.
--   7. Update public.admin_upsert_association_membership to promote/link an
--      existing unlinked prestador row in-place without unique key collision.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Schema evolution on public.association_memberships
-- ----------------------------------------------------------------------------
ALTER TABLE public.association_memberships
  ADD COLUMN IF NOT EXISTS categoria text;

-- Backfill/normalize categoria from linked associations first
UPDATE public.association_memberships m
SET categoria = public.normalize_association_categoria(a.categoria)
FROM public.associations a
WHERE m.associacao_id = a.id
  AND (
    m.categoria IS NULL
    OR trim(m.categoria) = ''
    OR m.categoria <> public.normalize_association_categoria(a.categoria)
  );

UPDATE public.association_memberships
SET categoria = public.normalize_association_categoria(categoria)
WHERE categoria IS NULL
   OR trim(categoria) = ''
   OR categoria <> public.normalize_association_categoria(categoria);

ALTER TABLE public.association_memberships
  ALTER COLUMN categoria SET NOT NULL;

-- Allow associacao_id IS NULL exclusively when role = 'prestador'
ALTER TABLE public.association_memberships
  ALTER COLUMN associacao_id DROP NOT NULL;

ALTER TABLE public.association_memberships
  DROP CONSTRAINT IF EXISTS association_memberships_role_check;

ALTER TABLE public.association_memberships
  ADD CONSTRAINT association_memberships_role_check
  CHECK (role = ANY (ARRAY['gestao'::text, 'gerencia'::text, 'colaborador'::text, 'prestador'::text]));

ALTER TABLE public.association_memberships
  DROP CONSTRAINT IF EXISTS association_memberships_assoc_or_prestador_check;

ALTER TABLE public.association_memberships
  ADD CONSTRAINT association_memberships_assoc_or_prestador_check
  CHECK (associacao_id IS NOT NULL OR role = 'prestador');

CREATE UNIQUE INDEX IF NOT EXISTS idx_assoc_memberships_user_categoria_active
  ON public.association_memberships (user_id, categoria)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_assoc_memberships_categoria_active
  ON public.association_memberships (categoria)
  WHERE is_active = true;

-- Trigger BEFORE INSERT OR UPDATE: keep categoria normalized even when associacao_id IS NULL
CREATE OR REPLACE FUNCTION public.trg_fn_sync_membership_categoria()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cat text;
BEGIN
  IF NEW.associacao_id IS NOT NULL THEN
    SELECT public.normalize_association_categoria(a.categoria)
    INTO v_cat
    FROM public.associations a
    WHERE a.id = NEW.associacao_id
    LIMIT 1;
  END IF;

  NEW.categoria := COALESCE(v_cat, public.normalize_association_categoria(NEW.categoria));
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_association_memberships_sync_categoria ON public.association_memberships;
CREATE TRIGGER trg_association_memberships_sync_categoria
  BEFORE INSERT OR UPDATE ON public.association_memberships
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_sync_membership_categoria();

-- ----------------------------------------------------------------------------
-- 2. Preserve get_my_access_context(): prestador NEVER grants has_admin_access
-- ----------------------------------------------------------------------------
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
    AND m.is_active = true
    AND m.associacao_id IS NOT NULL;

  -- Apenas papéis administrativos vinculados (gestao, gerencia, colaborador) concedem acesso Admin.
  -- O papel 'prestador' (com ou sem associação vinculada) JAMAIS concede has_admin_access = true.
  SELECT EXISTS (
    SELECT 1
    FROM public.association_memberships m
    WHERE m.user_id = v_u.id
      AND m.is_active = true
      AND m.associacao_id IS NOT NULL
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

-- ----------------------------------------------------------------------------
-- 3. Helper & Core Function: sync_provider_category_membership
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._lookup_provider_association_for_category(
  p_user_id uuid,
  p_categoria text
)
RETURNS uuid
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_norm_cat text := public.normalize_association_categoria(p_categoria);
  v_assoc_id uuid := NULL;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN NULL;
  END IF;

  -- 1. Check public.provider_associations joined to public.associations (schema-agnostic across Homol/Prod)
  SELECT a.id
  INTO v_assoc_id
  FROM public.provider_associations pa
  JOIN public.associations a ON a.id = pa.association_id
  WHERE pa.provider_id = p_user_id
    AND public.normalize_association_categoria(a.categoria) = v_norm_cat
  ORDER BY pa.created_at DESC
  LIMIT 1;

  IF v_assoc_id IS NOT NULL THEN
    RETURN v_assoc_id;
  END IF;

  -- 2. Fallback: public.associacao_membros
  SELECT a.id
  INTO v_assoc_id
  FROM public.associacao_membros am
  JOIN public.associations a ON a.id = am.associacao_id
  WHERE am.prestador_id = p_user_id
    AND public.normalize_association_categoria(a.categoria) = v_norm_cat
    AND lower(COALESCE(am.status, 'ativo')) IN ('ativo', 'aprovado', 'active')
  ORDER BY am.created_at DESC
  LIMIT 1;

  IF v_assoc_id IS NOT NULL THEN
    RETURN v_assoc_id;
  END IF;

  -- 3. Coleta Seletiva defaults to Côco & Cia if present
  IF v_norm_cat = 'coleta_seletiva' THEN
    SELECT a.id
    INTO v_assoc_id
    FROM public.associations a
    WHERE public.normalize_association_categoria(a.categoria) = 'coleta_seletiva'
    ORDER BY (lower(COALESCE(a.slug, '')) = 'cocoecia') DESC, a.created_at ASC
    LIMIT 1;
  END IF;

  RETURN v_assoc_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_provider_category_membership(
  p_user_id uuid,
  p_categoria text,
  p_associacao_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := NULL;
  v_auth_email text := NULL;
  v_norm_cat text := public.normalize_association_categoria(p_categoria);
  v_assoc_id uuid := NULL;
  v_existing record;
  v_membership_id uuid := NULL;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN NULL;
  END IF;

  -- Resolve canonical user in public.usuarios (protects FK association_memberships_user_id_fkey)
  SELECT u.id INTO v_uid
  FROM public.usuarios u
  WHERE u.id = p_user_id
  LIMIT 1;

  IF v_uid IS NULL THEN
    SELECT lower(trim(au.email)) INTO v_auth_email
    FROM auth.users au
    WHERE au.id = p_user_id
    LIMIT 1;

    IF v_auth_email IS NOT NULL AND v_auth_email <> '' THEN
      SELECT u.id INTO v_uid
      FROM public.usuarios u
      WHERE lower(trim(u.email)) = v_auth_email
      ORDER BY u.created_at ASC
      LIMIT 1;
    END IF;
  END IF;

  IF v_uid IS NULL THEN
    -- Orphan synthetic row without a matching public.usuarios record: skip safely
    RETURN NULL;
  END IF;

  -- Validate explicit p_associacao_id or discover existing link for this category
  IF p_associacao_id IS NOT NULL THEN
    SELECT a.id INTO v_assoc_id
    FROM public.associations a
    WHERE a.id = p_associacao_id
      AND public.normalize_association_categoria(a.categoria) = v_norm_cat
    LIMIT 1;
  ELSE
    v_assoc_id := public._lookup_provider_association_for_category(v_uid, v_norm_cat);
  END IF;

  -- Check if user already has an active membership in this category
  SELECT m.id, m.role, m.associacao_id
  INTO v_existing
  FROM public.association_memberships m
  WHERE m.user_id = v_uid
    AND m.categoria = v_norm_cat
    AND m.is_active = true
  LIMIT 1;

  IF FOUND THEN
    -- PROTECTION RULE: never demote administrative roles (gestao, gerencia, colaborador) to prestador
    IF v_existing.role IN ('gestao', 'gerencia', 'colaborador') THEN
      RETURN v_existing.id;
    END IF;

    -- Upgrade unlinked prestador if an association was now provided
    IF v_existing.role = 'prestador' AND v_existing.associacao_id IS NULL AND v_assoc_id IS NOT NULL THEN
      UPDATE public.association_memberships
      SET associacao_id = v_assoc_id,
          updated_at = now()
      WHERE id = v_existing.id;
    END IF;

    RETURN v_existing.id;
  END IF;

  -- Concurrency-safe idempotent insert
  INSERT INTO public.association_memberships (
    user_id,
    associacao_id,
    categoria,
    role,
    is_active
  )
  VALUES (
    v_uid,
    v_assoc_id,
    v_norm_cat,
    'prestador',
    true
  )
  ON CONFLICT (user_id, categoria) WHERE (is_active = true)
  DO UPDATE SET
    associacao_id = CASE
      WHEN public.association_memberships.role = 'prestador'
        AND public.association_memberships.associacao_id IS NULL
        AND EXCLUDED.associacao_id IS NOT NULL
      THEN EXCLUDED.associacao_id
      ELSE public.association_memberships.associacao_id
    END,
    updated_at = now()
  RETURNING id INTO v_membership_id;

  RETURN v_membership_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.sync_provider_category_membership(uuid, text, uuid) TO service_role;

-- ----------------------------------------------------------------------------
-- 4. Automatic AFTER INSERT OR UPDATE Triggers for ALL 5 Provider Categories
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_fn_sync_provider_ambulante_membership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.user_id IS NOT NULL THEN
    PERFORM public.sync_provider_category_membership(NEW.user_id, 'ambulantes', NULL);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_provider_ambulante_membership ON public.prestador_ambulante;
CREATE TRIGGER trg_sync_provider_ambulante_membership
  AFTER INSERT OR UPDATE ON public.prestador_ambulante
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_sync_provider_ambulante_membership();

CREATE OR REPLACE FUNCTION public.trg_fn_sync_provider_mototaxi_membership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.user_id IS NOT NULL THEN
    PERFORM public.sync_provider_category_membership(NEW.user_id, 'mototaxi', NULL);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_provider_mototaxi_membership ON public.prestador_mototaxi;
CREATE TRIGGER trg_sync_provider_mototaxi_membership
  AFTER INSERT OR UPDATE ON public.prestador_mototaxi
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_sync_provider_mototaxi_membership();

CREATE OR REPLACE FUNCTION public.trg_fn_sync_provider_carro_membership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.user_id IS NOT NULL THEN
    PERFORM public.sync_provider_category_membership(NEW.user_id, 'carros', NULL);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_provider_carro_membership ON public.prestador_carro;
CREATE TRIGGER trg_sync_provider_carro_membership
  AFTER INSERT OR UPDATE ON public.prestador_carro
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_sync_provider_carro_membership();

CREATE OR REPLACE FUNCTION public.trg_fn_sync_provider_diarista_membership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := COALESCE(NEW.user_id, NEW.prestador_id);
BEGIN
  IF v_uid IS NOT NULL THEN
    PERFORM public.sync_provider_category_membership(v_uid, 'diaristas', NULL);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_provider_diarista_membership ON public.diarista_perfis;
CREATE TRIGGER trg_sync_provider_diarista_membership
  AFTER INSERT OR UPDATE ON public.diarista_perfis
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_sync_provider_diarista_membership();

CREATE OR REPLACE FUNCTION public.trg_fn_sync_provider_coco_membership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.user_id IS NOT NULL
     AND lower(COALESCE(NEW.perfil, '')) = 'prestador'
     AND COALESCE(NEW.is_ativo, true) = true
     AND lower(COALESCE(NEW.status, 'Ativo')) <> 'inativo'
  THEN
    PERFORM public.sync_provider_category_membership(NEW.user_id, 'coleta_seletiva', NULL);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_provider_coco_membership ON public.coco_colaboradores;
CREATE TRIGGER trg_sync_provider_coco_membership
  AFTER INSERT OR UPDATE ON public.coco_colaboradores
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_sync_provider_coco_membership();

CREATE OR REPLACE FUNCTION public.trg_fn_sync_provider_association_link()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cat text;
BEGIN
  IF NEW.provider_id IS NOT NULL AND NEW.association_id IS NOT NULL THEN
    SELECT public.normalize_association_categoria(a.categoria)
    INTO v_cat
    FROM public.associations a
    WHERE a.id = NEW.association_id
    LIMIT 1;

    IF v_cat IS NOT NULL THEN
      PERFORM public.sync_provider_category_membership(NEW.provider_id, v_cat, NEW.association_id);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_provider_association_link ON public.provider_associations;
CREATE TRIGGER trg_sync_provider_association_link
  AFTER INSERT OR UPDATE ON public.provider_associations
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_sync_provider_association_link();

-- ----------------------------------------------------------------------------
-- 5. Update admin_upsert_association_membership (in-place link for unlinked prestador)
-- ----------------------------------------------------------------------------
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
  v_existing_unlinked record;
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

  -- Detecção amigável de conflito de nicho (apenas quando já vinculado a OUTRA associação)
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
    AND m.associacao_id IS NOT NULL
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
    -- Se já existe um registro ativo sem associação (prestador autônomo) nesta categoria, vincula in-place
    SELECT m.id, m.role
    INTO v_existing_unlinked
    FROM public.association_memberships m
    WHERE m.user_id = p_user_id
      AND public.normalize_association_categoria(m.categoria) = v_target_cat
      AND m.is_active = true
      AND m.associacao_id IS NULL
    LIMIT 1;

    IF v_existing_unlinked.id IS NOT NULL THEN
      UPDATE public.association_memberships
      SET
        associacao_id = p_associacao_id,
        categoria = v_target_cat,
        role = v_clean_role,
        updated_at = now()
      WHERE id = v_existing_unlinked.id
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
  END IF;

  -- Sincronia automática com Gestão de Frota (Coleta Seletiva)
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
    jsonb_build_object('previous_role', COALESCE(v_existing_same_assoc.role, v_existing_unlinked.role))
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

-- ----------------------------------------------------------------------------
-- 6. Update RPC public.admin_list_association_collaborators(p_categoria, p_associacao_id)
-- ----------------------------------------------------------------------------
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
  v_assoc_json jsonb := NULL;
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
      -- Visão global da categoria: lista TODOS os membros da categoria, inclusive Prestadores sem associação
      v_effective_assoc_id := NULL;
    END IF;
  ELSIF v_ctx.caller_associacao_id IS NOT NULL AND v_ctx.caller_assoc_role IN ('gestao', 'gerencia', 'colaborador') THEN
    -- Isolamento multi-tenant estrito para gestores/colaboradores locais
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

  IF v_effective_assoc_id IS NOT NULL THEN
    SELECT jsonb_build_object(
      'id', a.id,
      'nome', COALESCE(NULLIF(trim(a.nome), ''), a.name, 'Associação'),
      'categoria', public.normalize_association_categoria(a.categoria),
      'slug', a.slug
    )
    INTO v_assoc_json
    FROM public.associations a
    WHERE a.id = v_effective_assoc_id
    LIMIT 1;
  END IF;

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
        'associacao_id', m.associacao_id,
        'associacao_nome', CASE
          WHEN m.associacao_id IS NOT NULL THEN COALESCE(NULLIF(trim(a.nome), ''), a.name)
          ELSE NULL
        END,
        'kyc_status', CASE v_norm_cat
          WHEN 'ambulantes' THEN (
            SELECT pa.kyc_status FROM public.prestador_ambulante pa WHERE pa.user_id = m.user_id LIMIT 1
          )
          WHEN 'mototaxi' THEN (
            SELECT pm.kyc_status FROM public.prestador_mototaxi pm WHERE pm.user_id = m.user_id LIMIT 1
          )
          WHEN 'carros' THEN (
            SELECT pc.kyc_status FROM public.prestador_carro pc WHERE pc.user_id = m.user_id LIMIT 1
          )
          WHEN 'diaristas' THEN (
            SELECT dp.kyc_status FROM public.diarista_perfis dp
            WHERE dp.user_id = m.user_id OR dp.prestador_id = m.user_id
            ORDER BY dp.updated_at DESC NULLS LAST
            LIMIT 1
          )
          WHEN 'coleta_seletiva' THEN (
            SELECT cc.status_aprovacao FROM public.coco_colaboradores cc
            WHERE cc.user_id = m.user_id
            ORDER BY cc.updated_at DESC NULLS LAST
            LIMIT 1
          )
          ELSE NULL
        END,
        'created_at', m.created_at
      )
      ORDER BY
        CASE m.role WHEN 'gestao' THEN 1 WHEN 'gerencia' THEN 2 WHEN 'colaborador' THEN 3 ELSE 4 END,
        (m.associacao_id IS NULL) ASC,
        COALESCE(NULLIF(trim(u.nome), ''), u.email) ASC
    ),
    '[]'::jsonb
  )
  INTO v_collaborators
  FROM public.association_memberships m
  LEFT JOIN public.associations a ON a.id = m.associacao_id
  LEFT JOIN public.usuarios u ON u.id = m.user_id
  LEFT JOIN public.profiles p ON p.id = m.user_id
  WHERE m.is_active = true
    AND (
      (v_effective_assoc_id IS NOT NULL AND m.associacao_id = v_effective_assoc_id)
      OR
      (v_effective_assoc_id IS NULL AND v_is_global_viewer AND public.normalize_association_categoria(m.categoria) = v_norm_cat)
    );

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
  WHERE (
    (v_effective_assoc_id IS NOT NULL AND r.current_associacao_id = v_effective_assoc_id)
    OR
    (v_effective_assoc_id IS NULL AND v_is_global_viewer AND public.normalize_association_categoria(r.categoria) = v_norm_cat)
  );

  RETURN jsonb_build_object(
    'associacao', v_assoc_json,
    'caller_effective_role', v_ctx.caller_effective_role,
    'collaborators', v_collaborators,
    'unlink_requests', v_unlink_requests,
    'associations_options', v_options
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.admin_list_association_collaborators(text, uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. Immediate Idempotent Backfill across ALL 5 Provider Categories
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_rec record;
BEGIN
  -- 1. Ambulantes
  FOR v_rec IN SELECT DISTINCT user_id FROM public.prestador_ambulante WHERE user_id IS NOT NULL LOOP
    PERFORM public.sync_provider_category_membership(v_rec.user_id, 'ambulantes', NULL);
  END LOOP;

  -- 2. Mototaxistas
  FOR v_rec IN SELECT DISTINCT user_id FROM public.prestador_mototaxi WHERE user_id IS NOT NULL LOOP
    PERFORM public.sync_provider_category_membership(v_rec.user_id, 'mototaxi', NULL);
  END LOOP;

  -- 3. Carros
  FOR v_rec IN SELECT DISTINCT user_id FROM public.prestador_carro WHERE user_id IS NOT NULL LOOP
    PERFORM public.sync_provider_category_membership(v_rec.user_id, 'carros', NULL);
  END LOOP;

  -- 4. Diaristas
  FOR v_rec IN
    SELECT DISTINCT COALESCE(user_id, prestador_id) AS uid
    FROM public.diarista_perfis
    WHERE COALESCE(user_id, prestador_id) IS NOT NULL
  LOOP
    PERFORM public.sync_provider_category_membership(v_rec.uid, 'diaristas', NULL);
  END LOOP;

  -- 5. Coleta Seletiva (prestadores ativos)
  FOR v_rec IN
    SELECT DISTINCT user_id
    FROM public.coco_colaboradores
    WHERE user_id IS NOT NULL
      AND lower(COALESCE(perfil, '')) = 'prestador'
      AND COALESCE(is_ativo, true) = true
      AND lower(COALESCE(status, 'Ativo')) <> 'inativo'
  LOOP
    PERFORM public.sync_provider_category_membership(v_rec.user_id, 'coleta_seletiva', NULL);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
