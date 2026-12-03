-- ============================================================================
-- Migration: 20261203120000_unified_roles_and_association_matrix.sql
-- Version: v1.16.0-unified-login-roles-and-assoc-matrix
-- Scope (Fase 1 de 2 — Nova Arquitetura de Acessos, Login Único & Matriz N:N):
--   A) Normalização de `public.usuarios.role` e `public.profiles.role` para 7 roles globais
--      canônicas (`usuario`, `super_admin`, `admin`, `financeiro`, `operator`, `moderador`, `marketing`),
--      trigger defensivo de normalização, sincronização 100% `profiles.role = usuarios.role`.
--   B) `public.associations` (`categoria = 'coleta_seletiva'`, seed oficial **Côco & Cia**),
--      `public.association_memberships` (N:N com trava `UNIQUE (user_id, categoria) WHERE is_active = true`),
--      `public.association_unlink_requests`, backfill automático e auto-vínculo PJ.
--   C) Atualização das funções SQL de permissão (`is_strict_super_admin`, `is_admin`,
--      `has_permission`, `is_coco_alta_gestao`, `is_coco_operacional`, `get_my_association_scope`)
--      e novas RPCs canônicas:
--      - `public.get_my_access_context()`
--      - `public.admin_update_user_role(p_user_id, p_new_role)`
--      - `public.admin_upsert_association_membership(p_user_id, p_associacao_id, p_role)`
--      - `public.admin_remove_association_membership(p_membership_id)`
--      - `public.request_association_unlink(p_current_membership_id, p_target_associacao_id, p_reason)`
--      - `public.admin_resolve_association_unlink(p_request_id, p_approve)`
--      - `public.admin_list_associations_and_memberships()`
-- Idempotent across Homologação (xqujubbqcfqxkfczbidq) and Produção (bfqidoduceusbqlnrsol).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0) Helpers puros de normalização de categoria e role global
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.normalize_association_categoria(p_raw text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_clean text := lower(trim(COALESCE(p_raw, '')));
BEGIN
  IF v_clean IN ('coleta_seletiva', 'coleta-seletiva', 'coco', 'cocoecia', 'reciclagem') THEN
    RETURN 'coleta_seletiva';
  ELSIF v_clean IN ('carro', 'carros') THEN
    RETURN 'carros';
  ELSIF v_clean IN ('ambulante', 'ambulantes') THEN
    RETURN 'ambulantes';
  ELSIF v_clean IN ('diarista', 'diaristas') THEN
    RETURN 'diaristas';
  ELSIF v_clean IN ('mototaxi', 'mototaxista', 'mototaxistas') THEN
    RETURN 'mototaxi';
  END IF;
  RETURN 'mototaxi';
END;
$$;

GRANT EXECUTE ON FUNCTION public.normalize_association_categoria(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.normalize_global_role(p_raw text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_clean text := lower(trim(COALESCE(p_raw, '')));
BEGIN
  IF v_clean IN ('super_admin', 'superadmin') THEN
    RETURN 'super_admin';
  ELSIF v_clean IN ('admin', 'financeiro', 'operator', 'moderador', 'marketing', 'usuario') THEN
    RETURN v_clean;
  END IF;
  -- Roles legadas (tomador, prestador, user, client, provider, authenticated, associacao*, cocoecia*) -> usuario
  RETURN 'usuario';
END;
$$;

GRANT EXECUTE ON FUNCTION public.normalize_global_role(text) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- B.1) `public.associations`: garantir `slug`, `coleta_seletiva` e seed Côco & Cia
-- ----------------------------------------------------------------------------
ALTER TABLE public.associations
  ADD COLUMN IF NOT EXISTS slug text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_associations_slug_lower_unique
  ON public.associations (lower(slug))
  WHERE slug IS NOT NULL AND trim(slug) <> '';

-- Remove eventual CHECK antiga de categoria em public.associations que não aceite coleta_seletiva
DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.associations'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%categoria%'
  LOOP
    EXECUTE format('ALTER TABLE public.associations DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;
END $$;

-- Seed idempotente da Associação oficial Côco & Cia na categoria coleta_seletiva
DO $$
DECLARE
  v_coco_assoc_id uuid;
  v_entidade_uid uuid;
  v_pix_key text;
  v_cnpj text;
BEGIN
  SELECT id INTO v_coco_assoc_id
  FROM public.associations
  WHERE lower(COALESCE(slug, '')) = 'cocoecia'
     OR lower(COALESCE(categoria, '')) = 'coleta_seletiva'
  LIMIT 1;

  SELECT c.entidade_user_id, NULLIF(trim(COALESCE(c.pix_key, '')), '')
  INTO v_entidade_uid, v_pix_key
  FROM public.coco_config c
  WHERE c.id = 1
  LIMIT 1;

  IF v_entidade_uid IS NOT NULL THEN
    SELECT NULLIF(trim(COALESCE(u.cnpj, '')), '')
    INTO v_cnpj
    FROM public.usuarios u
    WHERE u.id = v_entidade_uid
    LIMIT 1;
  END IF;

  IF v_coco_assoc_id IS NULL THEN
    INSERT INTO public.associations (
      name,
      nome,
      categoria,
      slug,
      gestor_user_id,
      chave_pix,
      cnpj
    )
    VALUES (
      'Côco & Cia',
      'Côco & Cia',
      'coleta_seletiva',
      'cocoecia',
      v_entidade_uid,
      v_pix_key,
      v_cnpj
    )
    ON CONFLICT DO NOTHING;
  ELSE
    UPDATE public.associations
    SET
      name = COALESCE(NULLIF(trim(name), ''), 'Côco & Cia'),
      nome = COALESCE(NULLIF(trim(nome), ''), 'Côco & Cia'),
      categoria = 'coleta_seletiva',
      slug = COALESCE(NULLIF(trim(slug), ''), 'cocoecia'),
      gestor_user_id = COALESCE(gestor_user_id, v_entidade_uid),
      chave_pix = COALESCE(NULLIF(trim(chave_pix), ''), v_pix_key),
      updated_at = now()
    WHERE id = v_coco_assoc_id;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- B.2) Tabela N:N `public.association_memberships` com trava estrita de nicho
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.association_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  associacao_id uuid NOT NULL REFERENCES public.associations(id) ON DELETE CASCADE,
  categoria text NOT NULL,
  role text NOT NULL CHECK (role IN ('gestao', 'gerencia', 'colaborador')),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_assoc_memberships_user_categoria_active
  ON public.association_memberships (user_id, categoria)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_assoc_memberships_associacao_active
  ON public.association_memberships (associacao_id)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_assoc_memberships_user_active
  ON public.association_memberships (user_id)
  WHERE is_active = true;

-- Trigger para sincronizar automaticamente `categoria` normalizada a partir de `public.associations`
CREATE OR REPLACE FUNCTION public.trg_fn_sync_membership_categoria()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cat text;
BEGIN
  SELECT public.normalize_association_categoria(a.categoria)
  INTO v_cat
  FROM public.associations a
  WHERE a.id = NEW.associacao_id
  LIMIT 1;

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
-- B.3) Tabela `public.association_unlink_requests` (Pedidos de Desvinculação)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.association_unlink_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  current_membership_id uuid NOT NULL REFERENCES public.association_memberships(id) ON DELETE CASCADE,
  current_associacao_id uuid NOT NULL REFERENCES public.associations(id) ON DELETE CASCADE,
  target_associacao_id uuid REFERENCES public.associations(id) ON DELETE SET NULL,
  categoria text NOT NULL,
  reason text,
  status text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'aprovado', 'rejeitado', 'cancelado')),
  resolved_by uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_assoc_unlink_requests_user_status
  ON public.association_unlink_requests (user_id, status);

CREATE INDEX IF NOT EXISTS idx_assoc_unlink_requests_assoc_status
  ON public.association_unlink_requests (current_associacao_id, status);

-- ----------------------------------------------------------------------------
-- B.4) Backfill automático dos vínculos existentes ANTES de normalizar usuarios.role
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_coco_assoc_id uuid;
  v_entidade_uid uuid;
  v_rec record;
BEGIN
  SELECT id INTO v_coco_assoc_id
  FROM public.associations
  WHERE lower(COALESCE(slug, '')) = 'cocoecia'
     OR lower(COALESCE(categoria, '')) = 'coleta_seletiva'
  LIMIT 1;

  IF v_coco_assoc_id IS NOT NULL THEN
    -- 1. Entidade oficial de coco_config -> gestao na Côco & Cia
    SELECT c.entidade_user_id INTO v_entidade_uid
    FROM public.coco_config c
    WHERE c.id = 1
    LIMIT 1;

    IF v_entidade_uid IS NOT NULL AND EXISTS (SELECT 1 FROM public.usuarios WHERE id = v_entidade_uid) THEN
      INSERT INTO public.association_memberships (user_id, associacao_id, categoria, role, is_active)
      VALUES (v_entidade_uid, v_coco_assoc_id, 'coleta_seletiva', 'gestao', true)
      ON CONFLICT DO NOTHING;
    END IF;

    -- 2. Usuários com role antiga cocoecia / cocoecia-dirigentes -> gestao
    FOR v_rec IN
      SELECT u.id
      FROM public.usuarios u
      WHERE lower(COALESCE(u.role, '')) IN ('cocoecia', 'cocoecia-dirigentes')
    LOOP
      INSERT INTO public.association_memberships (user_id, associacao_id, categoria, role, is_active)
      VALUES (v_rec.id, v_coco_assoc_id, 'coleta_seletiva', 'gestao', true)
      ON CONFLICT DO NOTHING;
    END LOOP;

    -- 3. Colaboradores aprovados alta_gestao em coco_colaboradores -> gestao
    FOR v_rec IN
      SELECT cc.user_id
      FROM public.coco_colaboradores cc
      JOIN public.usuarios u ON u.id = cc.user_id
      WHERE cc.user_id IS NOT NULL
        AND cc.is_ativo = true
        AND cc.status_aprovacao = 'aprovado'
        AND cc.perfil = 'alta_gestao'
    LOOP
      INSERT INTO public.association_memberships (user_id, associacao_id, categoria, role, is_active)
      VALUES (v_rec.user_id, v_coco_assoc_id, 'coleta_seletiva', 'gestao', true)
      ON CONFLICT DO NOTHING;
    END LOOP;

    -- 4. Usuários com role antiga cocoecia-colaborador ou perfil colaborador_administrativo -> colaborador
    FOR v_rec IN
      SELECT DISTINCT uid FROM (
        SELECT u.id AS uid
        FROM public.usuarios u
        WHERE lower(COALESCE(u.role, '')) = 'cocoecia-colaborador'
        UNION
        SELECT cc.user_id AS uid
        FROM public.coco_colaboradores cc
        JOIN public.usuarios u ON u.id = cc.user_id
        WHERE cc.user_id IS NOT NULL
          AND cc.is_ativo = true
          AND cc.status_aprovacao = 'aprovado'
          AND cc.perfil = 'colaborador_administrativo'
      ) src
    LOOP
      INSERT INTO public.association_memberships (user_id, associacao_id, categoria, role, is_active)
      VALUES (v_rec.uid, v_coco_assoc_id, 'coleta_seletiva', 'colaborador', true)
      ON CONFLICT DO NOTHING;
    END LOOP;
  END IF;

  -- 5. Gestores diretos em associations.gestor_user_id -> gestao
  FOR v_rec IN
    SELECT a.id AS associacao_id, a.gestor_user_id, public.normalize_association_categoria(a.categoria) AS cat
    FROM public.associations a
    JOIN public.usuarios u ON u.id = a.gestor_user_id
    WHERE a.gestor_user_id IS NOT NULL
  LOOP
    INSERT INTO public.association_memberships (user_id, associacao_id, categoria, role, is_active)
    VALUES (v_rec.gestor_user_id, v_rec.associacao_id, v_rec.cat, 'gestao', true)
    ON CONFLICT DO NOTHING;
  END LOOP;

  -- 6. Usuários com role associacao / associacao_lider e usuarios.associacao_id preenchido -> gestao
  FOR v_rec IN
    SELECT u.id AS user_id, u.associacao_id, public.normalize_association_categoria(a.categoria) AS cat
    FROM public.usuarios u
    JOIN public.associations a ON a.id = u.associacao_id
    WHERE lower(COALESCE(u.role, '')) IN ('associacao', 'associacao_lider')
      AND u.associacao_id IS NOT NULL
  LOOP
    INSERT INTO public.association_memberships (user_id, associacao_id, categoria, role, is_active)
    VALUES (v_rec.user_id, v_rec.associacao_id, v_rec.cat, 'gestao', true)
    ON CONFLICT DO NOTHING;
  END LOOP;

  -- 7. Usuários com role associacao / associacao_lider com CNPJ igual ao de uma associação em associations -> gestao
  FOR v_rec IN
    SELECT u.id AS user_id, a.id AS associacao_id, public.normalize_association_categoria(a.categoria) AS cat
    FROM public.usuarios u
    JOIN public.associations a
      ON NULLIF(regexp_replace(COALESCE(u.cnpj, ''), '\D', '', 'g'), '') IS NOT NULL
     AND regexp_replace(COALESCE(u.cnpj, ''), '\D', '', 'g') = regexp_replace(COALESCE(a.cnpj, ''), '\D', '', 'g')
    WHERE lower(COALESCE(u.role, '')) IN ('associacao', 'associacao_lider')
  LOOP
    INSERT INTO public.association_memberships (user_id, associacao_id, categoria, role, is_active)
    VALUES (v_rec.user_id, v_rec.associacao_id, v_rec.cat, 'gestao', true)
    ON CONFLICT DO NOTHING;
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- A) Padronização de `public.usuarios.role` e `public.profiles.role`
--    (7 roles globais limpas + sincronização 100% + trigger normalizador defensivo)
-- ----------------------------------------------------------------------------
ALTER TABLE public.usuarios DROP CONSTRAINT IF EXISTS usuarios_role_check;
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;

-- Normaliza registros existentes em public.usuarios
UPDATE public.usuarios
SET
  role = CASE
    WHEN lower(trim(COALESCE(email, ''))) = 'ubt.servicos@gmail.com' THEN 'super_admin'
    ELSE public.normalize_global_role(role)
  END,
  updated_at = now()
WHERE role IS DISTINCT FROM (
  CASE
    WHEN lower(trim(COALESCE(email, ''))) = 'ubt.servicos@gmail.com' THEN 'super_admin'
    ELSE public.normalize_global_role(role)
  END
);

ALTER TABLE public.usuarios ALTER COLUMN role SET DEFAULT 'usuario';

-- Sincroniza 100% public.profiles.role = public.usuarios.role e normaliza perfis órfãos
UPDATE public.profiles p
SET role = u.role
FROM public.usuarios u
WHERE u.id = p.id
  AND p.role IS DISTINCT FROM u.role;

UPDATE public.profiles p
SET role = public.normalize_global_role(p.role)
WHERE p.role IS NULL
   OR p.role NOT IN ('usuario', 'super_admin', 'admin', 'financeiro', 'operator', 'moderador', 'marketing');

ALTER TABLE public.profiles ALTER COLUMN role SET DEFAULT 'usuario';

-- Constraints definitivas limpas nos dois bancos
ALTER TABLE public.usuarios
  ADD CONSTRAINT usuarios_role_check
  CHECK (role IN ('usuario', 'super_admin', 'admin', 'financeiro', 'operator', 'moderador', 'marketing'));

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_role_check
  CHECK (role IN ('usuario', 'super_admin', 'admin', 'financeiro', 'operator', 'moderador', 'marketing'));

-- Trigger normalizador defensivo (evita quebra caso RPC legada tente gravar tomador/prestador/user)
CREATE OR REPLACE FUNCTION public.trg_fn_normalize_global_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.role := public.normalize_global_role(NEW.role);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_usuarios_normalize_global_role ON public.usuarios;
CREATE TRIGGER trg_usuarios_normalize_global_role
  BEFORE INSERT OR UPDATE OF role ON public.usuarios
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_normalize_global_role();

DROP TRIGGER IF EXISTS trg_profiles_normalize_global_role ON public.profiles;
CREATE TRIGGER trg_profiles_normalize_global_role
  BEFORE INSERT OR UPDATE OF role ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_normalize_global_role();

-- Atualiza handle_new_user para nascer com role 'usuario' (ou 'super_admin')
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, name, role)
  VALUES (
    NEW.id,
    COALESCE(
      NEW.raw_user_meta_data->>'name',
      split_part(NEW.email, '@', 1)
    ),
    CASE
      WHEN lower(COALESCE(NEW.email, '')) = 'ubt.servicos@gmail.com' THEN 'super_admin'
      ELSE 'usuario'
    END
  )
  ON CONFLICT (id) DO UPDATE SET
    role = COALESCE(EXCLUDED.role, public.profiles.role);
  RETURN NEW;
END;
$$;

-- Trigger de auto-vínculo em `public.associations`: ao definir `gestor_user_id`, garante vínculo `gestao`
CREATE OR REPLACE FUNCTION public.trg_fn_associations_sync_gestor_membership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cat text;
BEGIN
  IF NEW.gestor_user_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.usuarios WHERE id = NEW.gestor_user_id) THEN
    v_cat := public.normalize_association_categoria(NEW.categoria);
    INSERT INTO public.association_memberships (user_id, associacao_id, categoria, role, is_active)
    VALUES (NEW.gestor_user_id, NEW.id, v_cat, 'gestao', true)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_associations_sync_gestor_membership ON public.associations;
CREATE TRIGGER trg_associations_sync_gestor_membership
  AFTER INSERT OR UPDATE OF gestor_user_id ON public.associations
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_associations_sync_gestor_membership();

-- Atualiza `sync_waitlist_to_usuarios` para usar role 'usuario' e vincular automaticamente CNPJ de associação como 'gestao'
CREATE OR REPLACE FUNCTION public.sync_waitlist_to_usuarios()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_pj boolean;
  v_role text;
  v_existing_id uuid;
  v_existing_slug text;
  v_target_id uuid;
  v_auth_user_id uuid;
  v_final_slug text;
  v_slug_conflict boolean;
  v_matched_assoc_id uuid;
  v_matched_assoc_cat text;
BEGIN
  IF NEW.email IS NOT NULL AND NEW.email != '' THEN
    UPDATE auth.users
    SET email_confirmed_at = COALESCE(email_confirmed_at, now())
    WHERE LOWER(email) = LOWER(NEW.email) AND email_confirmed_at IS NULL;
  END IF;

  IF NEW.user_id IS NULL AND NEW.email IS NOT NULL AND NEW.email != '' THEN
    SELECT id INTO v_auth_user_id FROM auth.users WHERE LOWER(email) = LOWER(NEW.email) LIMIT 1;
    IF v_auth_user_id IS NOT NULL THEN
      NEW.user_id := v_auth_user_id;
    END IF;
  END IF;

  v_is_pj := (
    NEW.tipo_cadastro IN ('pj', 'associacao', 'PJ')
    OR upper(coalesce(NEW.tipo_pessoa, '')) = 'PJ'
    OR nullif(regexp_replace(coalesce(NEW.cnpj, ''), '\D', '', 'g'), '') IS NOT NULL
    OR nullif(trim(coalesce(NEW.razao_social, '')), '') IS NOT NULL
  );

  -- Nova arquitetura (v1.16.0): todo cadastro comum PF ou PJ nasce com role global 'usuario'
  v_role := CASE
    WHEN NEW.role IN ('super_admin', 'admin', 'financeiro', 'operator', 'moderador', 'marketing') THEN NEW.role
    WHEN NEW.role = 'superadmin' THEN 'super_admin'
    ELSE 'usuario'
  END;

  IF NEW.cadastro_completo = true OR NEW.status IN ('aprovado', 'approved', 'completo') THEN
    v_existing_id := NULL;
    IF NEW.user_id IS NOT NULL THEN
      SELECT id, referral_code INTO v_existing_id, v_existing_slug FROM public.usuarios WHERE id = NEW.user_id;
    END IF;
    IF v_existing_id IS NULL AND NEW.telefone IS NOT NULL AND NEW.telefone != '' THEN
      SELECT id, referral_code INTO v_existing_id, v_existing_slug FROM public.usuarios WHERE telefone = NEW.telefone LIMIT 1;
    END IF;
    IF v_existing_id IS NULL AND NEW.email IS NOT NULL AND NEW.email != '' THEN
      SELECT id, referral_code INTO v_existing_id, v_existing_slug FROM public.usuarios WHERE LOWER(email) = LOWER(NEW.email) LIMIT 1;
    END IF;

    v_target_id := COALESCE(v_existing_id, NEW.user_id, gen_random_uuid());

    v_final_slug := nullif(trim(coalesce(v_existing_slug, NEW.referral_code, '')), '');
    IF v_final_slug IS NOT NULL THEN
      SELECT EXISTS (
        SELECT 1 FROM public.usuarios u
         WHERE lower(trim(coalesce(u.referral_code, ''))) = lower(v_final_slug)
           AND u.id <> v_target_id
      ) INTO v_slug_conflict;
      IF v_slug_conflict THEN
        v_final_slug := NULL;
      END IF;
    END IF;

    IF v_final_slug IS NULL THEN
      v_final_slug := public.generate_unique_referral_slug(
        COALESCE(NEW.razao_social, NEW.nome, NEW.responsavel_nome, split_part(coalesce(NEW.email, ''), '@', 1)),
        v_target_id
      );
    END IF;

    IF nullif(trim(coalesce(NEW.referral_code, '')), '') IS NULL THEN
      NEW.referral_code := v_final_slug;
    END IF;

    IF v_existing_id IS NOT NULL THEN
      UPDATE public.usuarios SET
        nome = COALESCE(NEW.razao_social, NEW.nome, NEW.responsavel_nome, public.usuarios.nome),
        email = COALESCE(NEW.email, public.usuarios.email),
        telefone = COALESCE(NEW.telefone, public.usuarios.telefone),
        role = CASE
          WHEN public.usuarios.role IN ('super_admin', 'admin', 'financeiro', 'operator', 'moderador', 'marketing')
          THEN public.usuarios.role
          ELSE v_role
        END,
        tipo_pessoa = CASE WHEN v_is_pj THEN 'PJ' ELSE COALESCE(NULLIF(public.usuarios.tipo_pessoa, ''), 'PF') END,
        status = 'ativo',
        cpf = COALESCE(NEW.cpf, NEW.responsavel_cpf, public.usuarios.cpf),
        cnpj = COALESCE(NEW.cnpj, public.usuarios.cnpj),
        razao_social = COALESCE(NEW.razao_social, public.usuarios.razao_social),
        padrinho_id = COALESCE(public.usuarios.padrinho_id, NEW.padrinho_id),
        referral_code = COALESCE(NULLIF(trim(public.usuarios.referral_code), ''), v_final_slug),
        chave_pix = COALESCE(NULLIF(trim(NEW.chave_pix), ''), public.usuarios.chave_pix),
        tipo_chave_pix = COALESCE(NULLIF(trim(NEW.tipo_chave_pix), ''), public.usuarios.tipo_chave_pix),
        possui_mercadopago = COALESCE(public.usuarios.possui_mercadopago, false) OR COALESCE(NEW.possui_mercado_pago, false),
        cadastro_completo = COALESCE(public.usuarios.cadastro_completo, false) OR COALESCE(NEW.cadastro_completo, false),
        metadata = COALESCE(public.usuarios.metadata, '{}'::jsonb) || jsonb_build_object(
          'origem', CASE WHEN NEW.padrinho_id IS NOT NULL THEN 'indicacao' ELSE 'direto' END,
          'tipo_cadastro', CASE WHEN v_is_pj THEN 'pj' ELSE 'pf' END,
          'razao_social', NEW.razao_social,
          'cnpj', NEW.cnpj,
          'referral_code', COALESCE(NULLIF(trim(public.usuarios.referral_code), ''), v_final_slug),
          'status_waitlist', NEW.status,
          'role_waitlist', NEW.role,
          'cadastro_completo', COALESCE(public.usuarios.cadastro_completo, false) OR COALESCE(NEW.cadastro_completo, false)
        ),
        updated_at = now()
      WHERE id = v_existing_id;
    ELSE
      INSERT INTO public.usuarios (
        id,
        nome,
        email,
        telefone,
        role,
        tipo_pessoa,
        status,
        cpf,
        cnpj,
        razao_social,
        padrinho_id,
        referral_code,
        chave_pix,
        tipo_chave_pix,
        possui_mercadopago,
        cadastro_completo,
        metadata
      ) VALUES (
        v_target_id,
        COALESCE(NEW.razao_social, NEW.nome, NEW.responsavel_nome, 'Novo Usuário'),
        NEW.email,
        NEW.telefone,
        v_role,
        CASE WHEN v_is_pj THEN 'PJ' ELSE 'PF' END,
        'ativo',
        COALESCE(NEW.cpf, NEW.responsavel_cpf),
        NEW.cnpj,
        NEW.razao_social,
        NEW.padrinho_id,
        v_final_slug,
        NULLIF(trim(NEW.chave_pix), ''),
        NULLIF(trim(NEW.tipo_chave_pix), ''),
        COALESCE(NEW.possui_mercado_pago, false),
        COALESCE(NEW.cadastro_completo, false),
        jsonb_build_object(
          'origem', CASE WHEN NEW.padrinho_id IS NOT NULL THEN 'indicacao' ELSE 'direto' END,
          'tipo_cadastro', CASE WHEN v_is_pj THEN 'pj' ELSE 'pf' END,
          'razao_social', NEW.razao_social,
          'cnpj', NEW.cnpj,
          'referral_code', v_final_slug,
          'status_waitlist', NEW.status,
          'role_waitlist', NEW.role,
          'cadastro_completo', COALESCE(NEW.cadastro_completo, false)
        )
      );
    END IF;

    -- Auto-vínculo de nova Associação (CNPJ): se houver associação correspondente, nasce como 'gestao'
    IF v_is_pj THEN
      SELECT a.id, public.normalize_association_categoria(a.categoria)
      INTO v_matched_assoc_id, v_matched_assoc_cat
      FROM public.associations a
      WHERE a.gestor_user_id = v_target_id
         OR (
           NULLIF(regexp_replace(COALESCE(NEW.cnpj, ''), '\D', '', 'g'), '') IS NOT NULL
           AND regexp_replace(COALESCE(a.cnpj, ''), '\D', '', 'g') = regexp_replace(COALESCE(NEW.cnpj, ''), '\D', '', 'g')
         )
         OR (
           NULLIF(lower(trim(COALESCE(NEW.email, ''))), '') IS NOT NULL
           AND lower(trim(COALESCE(a.email_oficial, ''))) = lower(trim(COALESCE(NEW.email, '')))
         )
      LIMIT 1;

      IF v_matched_assoc_id IS NOT NULL THEN
        INSERT INTO public.association_memberships (user_id, associacao_id, categoria, role, is_active)
        VALUES (v_target_id, v_matched_assoc_id, v_matched_assoc_cat, 'gestao', true)
        ON CONFLICT DO NOTHING;

        UPDATE public.associations
        SET gestor_user_id = COALESCE(gestor_user_id, v_target_id), updated_at = now()
        WHERE id = v_matched_assoc_id;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- C.1) Funções SQL de Permissão (Fonte Única: `public.usuarios.role` + `association_memberships`)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_strict_super_admin()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid;
  v_email text;
  v_role text;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN false;
  END IF;

  v_email := lower(COALESCE(auth.jwt() ->> 'email', ''));
  IF v_email = 'ubt.servicos@gmail.com' THEN
    RETURN true;
  END IF;

  v_uid := COALESCE(public.resolve_my_canonical_usuario_id(), auth.uid());

  SELECT u.role INTO v_role
  FROM public.usuarios u
  WHERE u.id = v_uid
  LIMIT 1;

  IF v_role = 'super_admin' THEN
    RETURN true;
  END IF;

  IF v_email = '' THEN
    SELECT lower(email) INTO v_email FROM auth.users WHERE id = auth.uid();
    IF v_email = 'ubt.servicos@gmail.com' THEN
      RETURN true;
    END IF;
  END IF;

  RETURN false;
END;
$$;

GRANT EXECUTE ON FUNCTION public.is_strict_super_admin() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid;
  v_role text;
  v_email text;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN false;
  END IF;

  v_email := lower(COALESCE(auth.jwt() ->> 'email', ''));
  IF v_email IN ('ubt.servicos@gmail.com', 'admin@ubt.app') THEN
    RETURN true;
  END IF;

  v_uid := COALESCE(public.resolve_my_canonical_usuario_id(), auth.uid());

  -- Fonte única prioritária: public.usuarios.role
  SELECT u.role INTO v_role
  FROM public.usuarios u
  WHERE u.id = v_uid
  LIMIT 1;

  IF v_role IN ('super_admin', 'admin', 'financeiro', 'operator', 'moderador', 'marketing') THEN
    RETURN true;
  END IF;

  IF v_email = '' THEN
    SELECT lower(email) INTO v_email FROM auth.users WHERE id = auth.uid();
    IF v_email IN ('ubt.servicos@gmail.com', 'admin@ubt.app') THEN
      RETURN true;
    END IF;
  END IF;

  RETURN false;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_superadmin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_admin();
$$;

CREATE OR REPLACE FUNCTION public.has_permission(p_user_id uuid, p_permission_code text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.usuarios u
    LEFT JOIN public.user_roles ur ON ur.user_id = u.id
    LEFT JOIN public.roles r ON r.id = ur.role_id
    WHERE u.id = p_user_id
      AND (u.role = 'super_admin' OR r.codigo = 'super_admin')
  ) THEN
    RETURN true;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.permissions p
    JOIN public.role_permissions rp ON rp.permission_id = p.id
    JOIN public.user_roles ur ON ur.role_id = rp.role_id
    WHERE ur.user_id = p_user_id
      AND p.codigo = p_permission_code
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.is_association_manager(p_associacao_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.association_memberships m
    WHERE m.associacao_id = p_associacao_id
      AND m.is_active = true
      AND m.role IN ('gestao', 'gerencia')
      AND (m.user_id = auth.uid() OR public.is_current_usuario(m.user_id))
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_association_manager(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_coco_alta_gestao()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    auth.uid() IS NOT NULL
    AND (
      lower(COALESCE(auth.jwt() ->> 'email', '')) IN ('ubt.servicos@gmail.com', 'admin@ubt.app')
      OR EXISTS (
        SELECT 1
        FROM public.usuarios u
        WHERE public.is_current_usuario(u.id)
          AND u.role IN ('super_admin', 'admin')
      )
      OR EXISTS (
        SELECT 1
        FROM public.association_memberships m
        WHERE public.is_current_usuario(m.user_id)
          AND m.is_active = true
          AND m.categoria = 'coleta_seletiva'
          AND m.role = 'gestao'
      )
      OR EXISTS (
        SELECT 1
        FROM public.coco_colaboradores c
        WHERE public.is_current_usuario(c.user_id)
          AND c.is_ativo = true
          AND c.status_aprovacao = 'aprovado'
          AND c.perfil = 'alta_gestao'
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.is_coco_operacional()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.is_coco_alta_gestao()
    OR (
      auth.uid() IS NOT NULL
      AND (
        EXISTS (
          SELECT 1
          FROM public.usuarios u
          WHERE public.is_current_usuario(u.id)
            AND u.role = 'operator'
        )
        OR EXISTS (
          SELECT 1
          FROM public.association_memberships m
          WHERE public.is_current_usuario(m.user_id)
            AND m.is_active = true
            AND m.categoria = 'coleta_seletiva'
            AND m.role IN ('gestao', 'gerencia', 'colaborador')
        )
        OR EXISTS (
          SELECT 1
          FROM public.coco_colaboradores c
          WHERE public.is_current_usuario(c.user_id)
            AND c.is_ativo = true
            AND c.status_aprovacao = 'aprovado'
            AND c.perfil = 'colaborador_administrativo'
        )
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.get_my_association_scope()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := COALESCE(public.resolve_my_canonical_usuario_id(), auth.uid());
  v_mem record;
  v_ctx record;
  v_assoc_nome text := NULL;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object(
      'role', NULL,
      'associacao_id', NULL,
      'associacao_categoria', NULL,
      'associacao_nome', NULL
    );
  END IF;

  -- Prioridade: matriz oficial public.association_memberships
  SELECT
    m.role,
    m.associacao_id,
    m.categoria,
    COALESCE(NULLIF(trim(a.nome), ''), a.name) AS assoc_nome
  INTO v_mem
  FROM public.association_memberships m
  JOIN public.associations a ON a.id = m.associacao_id
  WHERE m.user_id = v_uid
    AND m.is_active = true
  ORDER BY
    CASE m.role WHEN 'gestao' THEN 1 WHEN 'gerencia' THEN 2 ELSE 3 END,
    m.created_at ASC
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'role', v_mem.role,
      'associacao_id', v_mem.associacao_id,
      'associacao_categoria', v_mem.categoria,
      'associacao_nome', v_mem.assoc_nome
    );
  END IF;

  -- Fallback legado
  SELECT * INTO v_ctx FROM public._resolve_caller_assoc_context() LIMIT 1;
  IF v_ctx.caller_id IS NULL THEN
    RETURN jsonb_build_object(
      'role', NULL,
      'associacao_id', NULL,
      'associacao_categoria', NULL,
      'associacao_nome', NULL
    );
  END IF;

  IF v_ctx.caller_associacao_id IS NOT NULL THEN
    SELECT COALESCE(NULLIF(trim(a.nome), ''), a.name)
    INTO v_assoc_nome
    FROM public.associations a
    WHERE a.id = v_ctx.caller_associacao_id
    LIMIT 1;
  END IF;

  RETURN jsonb_build_object(
    'role', v_ctx.caller_role,
    'associacao_id', v_ctx.caller_associacao_id,
    'associacao_categoria', public.normalize_association_categoria(v_ctx.caller_associacao_categoria),
    'associacao_nome', v_assoc_nome
  );
END;
$$;

-- RLS para association_memberships e association_unlink_requests
ALTER TABLE public.association_memberships ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.association_memberships FROM anon, authenticated;
GRANT SELECT ON public.association_memberships TO authenticated;

DROP POLICY IF EXISTS "assoc_memberships_select_policy" ON public.association_memberships;
CREATE POLICY "assoc_memberships_select_policy"
  ON public.association_memberships
  FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_current_usuario(user_id)
    OR public.is_admin()
    OR public.is_association_manager(associacao_id)
  );

ALTER TABLE public.association_unlink_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.association_unlink_requests FROM anon, authenticated;
GRANT SELECT ON public.association_unlink_requests TO authenticated;

DROP POLICY IF EXISTS "assoc_unlink_requests_select_policy" ON public.association_unlink_requests;
CREATE POLICY "assoc_unlink_requests_select_policy"
  ON public.association_unlink_requests
  FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_current_usuario(user_id)
    OR public.is_admin()
    OR public.is_association_manager(current_associacao_id)
  );

-- ----------------------------------------------------------------------------
-- C.2) RPC `public.get_my_access_context()`
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_my_access_context()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := COALESCE(public.resolve_my_canonical_usuario_id(), auth.uid());
  v_auth_email text := lower(COALESCE(auth.jwt() ->> 'email', ''));
  v_u record;
  v_is_cnpj boolean := false;
  v_global_role text := 'usuario';
  v_memberships jsonb := '[]'::jsonb;
  v_pending_unlinks jsonb := '[]'::jsonb;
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
        CASE m.role WHEN 'gestao' THEN 1 WHEN 'gerencia' THEN 2 ELSE 3 END,
        COALESCE(NULLIF(trim(a.nome), ''), a.name) ASC
    ),
    '[]'::jsonb
  )
  INTO v_memberships
  FROM public.association_memberships m
  JOIN public.associations a ON a.id = m.associacao_id
  WHERE m.user_id = v_u.id
    AND m.is_active = true;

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

  v_has_admin_access := (v_global_role <> 'usuario') OR (jsonb_array_length(v_memberships) > 0);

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
$$;

GRANT EXECUTE ON FUNCTION public.get_my_access_context() TO authenticated;

-- ----------------------------------------------------------------------------
-- C.3) RPC `public.admin_update_user_role(p_user_id uuid, p_new_role text)`
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_update_user_role(
  p_user_id uuid,
  p_new_role text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_uid uuid := COALESCE(public.resolve_my_canonical_usuario_id(), auth.uid());
  v_audit_profile_id uuid;
  v_caller_email text;
  v_caller_nome text;
  v_clean_role text := lower(trim(COALESCE(p_new_role, '')));
  v_old_role text;
  v_target_email text;
BEGIN
  IF NOT public.is_strict_super_admin() THEN
    RAISE EXCEPTION 'Permissão negada: apenas Super Admin pode alterar roles globais.'
      USING ERRCODE = '42501';
  END IF;

  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'ID do usuário é obrigatório.' USING ERRCODE = '22023';
  END IF;

  IF p_user_id = v_caller_uid OR public.is_current_usuario(p_user_id) THEN
    RAISE EXCEPTION 'Por segurança, você não pode alterar a própria role global.'
      USING ERRCODE = '42501';
  END IF;

  IF v_clean_role NOT IN ('usuario', 'super_admin', 'admin', 'financeiro', 'operator', 'moderador', 'marketing') THEN
    RAISE EXCEPTION 'Role global inválida: "%". Valores aceitos: usuario, super_admin, admin, financeiro, operator, moderador, marketing.', v_clean_role
      USING ERRCODE = '22023';
  END IF;

  SELECT u.role, u.email INTO v_old_role, v_target_email
  FROM public.usuarios u
  WHERE u.id = p_user_id
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuário não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.usuarios
  SET role = v_clean_role, updated_at = now()
  WHERE id = p_user_id;

  -- Sincroniza 100% em public.profiles
  UPDATE public.profiles
  SET role = v_clean_role
  WHERE id = p_user_id;

  SELECT u.email, u.nome INTO v_caller_email, v_caller_nome
  FROM public.usuarios u WHERE u.id = v_caller_uid LIMIT 1;
  SELECT p.id INTO v_audit_profile_id FROM public.profiles p WHERE p.id = v_caller_uid LIMIT 1;

  INSERT INTO public.admin_audit_logs (
    admin_id, admin_nome, admin_email, acao, categoria, modulo, entidade, registro_id,
    valor_anterior, valor_novo, resultado, criticidade, metadata
  )
  VALUES (
    v_audit_profile_id,
    COALESCE(v_caller_nome, v_caller_email, 'Super Admin'),
    COALESCE(v_caller_email, 'ubt.servicos@gmail.com'),
    'update_user_role',
    'Usuarios',
    'acessos_roles',
    'usuarios',
    p_user_id::text,
    jsonb_build_object('role', v_old_role),
    jsonb_build_object('role', v_clean_role),
    'sucesso',
    'ALTA',
    jsonb_build_object('target_email', v_target_email)
  );

  RETURN jsonb_build_object(
    'ok', true,
    'user_id', p_user_id,
    'old_role', v_old_role,
    'new_role', v_clean_role
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_update_user_role(uuid, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- C.4) RPC `public.admin_upsert_association_membership(p_user_id, p_associacao_id, p_role)`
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
  v_is_super boolean := public.is_strict_super_admin();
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

  -- Verifica vínculo já existente nesta mesma associação
  SELECT m.id, m.role, m.is_active
  INTO v_existing_same_assoc
  FROM public.association_memberships m
  WHERE m.user_id = p_user_id
    AND m.associacao_id = p_associacao_id
    AND m.is_active = true
  LIMIT 1;

  -- Validação de hierarquia do chamador
  IF NOT v_is_super THEN
    SELECT m.role INTO v_caller_assoc_role
    FROM public.association_memberships m
    WHERE m.user_id = v_caller_uid
      AND m.associacao_id = p_associacao_id
      AND m.is_active = true
    LIMIT 1;

    IF v_caller_assoc_role = 'gestao' THEN
      -- Gestão pode adicionar/editar gestao, gerencia ou colaborador na própria associação
      NULL;
    ELSIF v_caller_assoc_role = 'gerencia' THEN
      -- Gerência pode adicionar/editar APENAS colaborador e nunca alterar gestao/gerencia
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

  -- Detecção amigável de conflito de nicho (outra associação ativa na mesma categoria)
  SELECT
    m.id AS membership_id,
    m.associacao_id,
    COALESCE(NULLIF(trim(a.nome), ''), a.name, 'Associação') AS associacao_nome,
    m.categoria
  INTO v_conflict
  FROM public.association_memberships m
  JOIN public.associations a ON a.id = m.associacao_id
  WHERE m.user_id = p_user_id
    AND m.categoria = v_target_cat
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
    INSERT INTO public.association_memberships (
      user_id, associacao_id, categoria, role, is_active, created_by
    )
    VALUES (
      p_user_id, p_associacao_id, v_target_cat, v_clean_role, true, v_caller_uid
    )
    RETURNING id INTO v_membership_id;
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

GRANT EXECUTE ON FUNCTION public.admin_upsert_association_membership(uuid, uuid, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- C.5) RPC `public.admin_remove_association_membership(p_membership_id uuid)`
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_remove_association_membership(p_membership_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_uid uuid := COALESCE(public.resolve_my_canonical_usuario_id(), auth.uid());
  v_is_super boolean := public.is_strict_super_admin();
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

  IF NOT v_is_super THEN
    SELECT m.role INTO v_caller_assoc_role
    FROM public.association_memberships m
    WHERE m.user_id = v_caller_uid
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

GRANT EXECUTE ON FUNCTION public.admin_remove_association_membership(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- C.6) RPC `public.request_association_unlink(p_current_membership_id, p_target_associacao_id, p_reason)`
-- ----------------------------------------------------------------------------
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
  v_is_super boolean := public.is_strict_super_admin();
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

  IF NOT v_is_super AND v_mem.user_id <> v_caller_uid AND NOT public.is_current_usuario(v_mem.user_id) THEN
    RAISE EXCEPTION 'Permissão negada: apenas o próprio usuário ou Super Admin pode solicitar desvinculação.'
      USING ERRCODE = '42501';
  END IF;

  -- Evita duplicata pendente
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

GRANT EXECUTE ON FUNCTION public.request_association_unlink(uuid, uuid, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- C.7) RPC `public.admin_resolve_association_unlink(p_request_id uuid, p_approve boolean)`
-- ----------------------------------------------------------------------------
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
  v_is_super boolean := public.is_strict_super_admin();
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

  IF NOT v_is_super THEN
    SELECT m.role INTO v_caller_assoc_role
    FROM public.association_memberships m
    WHERE m.user_id = v_caller_uid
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

GRANT EXECUTE ON FUNCTION public.admin_resolve_association_unlink(uuid, boolean) TO authenticated;

-- ----------------------------------------------------------------------------
-- C.8) Helper de leitura para listas Admin (`admin_list_associations_and_memberships`)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_list_associations_and_memberships()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Permissão negada: acesso restrito ao Admin.' USING ERRCODE = '42501';
  END IF;

  RETURN jsonb_build_object(
    'associations', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', a.id,
          'nome', COALESCE(NULLIF(trim(a.nome), ''), a.name, 'Associação'),
          'categoria', public.normalize_association_categoria(a.categoria),
          'slug', a.slug,
          'cnpj', a.cnpj
        )
        ORDER BY public.normalize_association_categoria(a.categoria), COALESCE(NULLIF(trim(a.nome), ''), a.name)
      )
      FROM public.associations a
    ), '[]'::jsonb),
    'memberships', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'membership_id', m.id,
          'user_id', m.user_id,
          'associacao_id', m.associacao_id,
          'associacao_nome', COALESCE(NULLIF(trim(a.nome), ''), a.name, 'Associação'),
          'categoria', public.normalize_association_categoria(m.categoria),
          'role', m.role
        )
        ORDER BY COALESCE(NULLIF(trim(a.nome), ''), a.name)
      )
      FROM public.association_memberships m
      JOIN public.associations a ON a.id = m.associacao_id
      WHERE m.is_active = true
    ), '[]'::jsonb),
    'pending_unlinks', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', r.id,
          'user_id', r.user_id,
          'current_membership_id', r.current_membership_id,
          'current_associacao_id', r.current_associacao_id,
          'target_associacao_id', r.target_associacao_id,
          'categoria', r.categoria,
          'status', r.status,
          'created_at', r.created_at
        )
        ORDER BY r.created_at DESC
      )
      FROM public.association_unlink_requests r
      WHERE r.status = 'pendente'
    ), '[]'::jsonb)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_list_associations_and_memberships() TO authenticated;

NOTIFY pgrst, 'reload schema';
