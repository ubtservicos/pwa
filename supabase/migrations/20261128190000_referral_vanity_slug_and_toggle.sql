-- =============================================================================
-- Migration: 20261128190000_referral_vanity_slug_and_toggle.sql
-- Sistema Definitivo de Link de Apadrinhamento (Vanity Slug /:slug),
-- Fonte Única de Verdade para Côco & Cia e Toggle Global referral_link_enabled
-- (v1.13.0-referral-links-vanity-slug-and-toggle)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. TOGGLE GLOBAL DE APADRINHAMENTO (CPF E CNPJ — DEFAULT TRUE)
-- -----------------------------------------------------------------------------
ALTER TABLE public.usuarios
  ADD COLUMN IF NOT EXISTS referral_link_enabled boolean NOT NULL DEFAULT true;

UPDATE public.usuarios
SET referral_link_enabled = true
WHERE referral_link_enabled IS NULL;

-- Índice único parcial case-insensitive em public.usuarios.referral_code
CREATE UNIQUE INDEX IF NOT EXISTS uq_usuarios_referral_code_lower
  ON public.usuarios (LOWER(TRIM(referral_code)))
  WHERE referral_code IS NOT NULL AND TRIM(referral_code) <> '';

-- -----------------------------------------------------------------------------
-- 2. FONTE ÚNICA DE VERDADE PARA O SLUG DA CÔCO & CIA
-- -----------------------------------------------------------------------------
ALTER TABLE public.coco_config
  ADD COLUMN IF NOT EXISTS entidade_user_id uuid REFERENCES public.usuarios(id) ON DELETE SET NULL;

-- Backfill seguro e idempotente de coco_config.entidade_user_id + alinhamento de slug
DO $$
DECLARE
  v_cfg record;
  v_entity_id uuid;
  v_entity_slug text;
  v_cfg_slug text;
  v_slug_in_use boolean;
BEGIN
  SELECT * INTO v_cfg FROM public.coco_config ORDER BY id ASC LIMIT 1;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  v_entity_id := v_cfg.entidade_user_id;

  -- Prioridade oficial: email cocoeciacooperativa@gmail.com -> CNPJ 48986033000189 -> role = 'cocoecia' -> PJ/entidade Coco em Homologação
  IF v_entity_id IS NULL THEN
    SELECT u.id INTO v_entity_id
    FROM public.usuarios u
    WHERE LOWER(TRIM(COALESCE(u.email, ''))) = 'cocoeciacooperativa@gmail.com'
    ORDER BY u.created_at ASC
    LIMIT 1;
  END IF;

  IF v_entity_id IS NULL THEN
    SELECT u.id INTO v_entity_id
    FROM public.usuarios u
    WHERE REGEXP_REPLACE(COALESCE(u.cnpj, ''), '\D', '', 'g') = '48986033000189'
    ORDER BY u.created_at ASC
    LIMIT 1;
  END IF;

  IF v_entity_id IS NULL THEN
    SELECT u.id INTO v_entity_id
    FROM public.usuarios u
    WHERE u.role = 'cocoecia'
    ORDER BY u.created_at ASC
    LIMIT 1;
  END IF;

  IF v_entity_id IS NULL THEN
    SELECT u.id INTO v_entity_id
    FROM public.usuarios u
    WHERE LOWER(TRIM(COALESCE(u.email, ''))) = 'cocoeciateste@gmail.com'
       OR (
         COALESCE(TRIM(u.cnpj), '') <> ''
         AND (
           u.nome ILIKE '%coco%'
           OR u.nome ILIKE '%côco%'
           OR u.email ILIKE '%coco%'
         )
       )
    ORDER BY u.created_at ASC
    LIMIT 1;
  END IF;

  IF v_entity_id IS NULL THEN
    RETURN;
  END IF;

  UPDATE public.coco_config
  SET entidade_user_id = v_entity_id
  WHERE id = v_cfg.id;

  -- Alinhamento inicial: coco_config.vanity_slug === usuarios.referral_code da entidade
  SELECT LOWER(REGEXP_REPLACE(TRIM(COALESCE(referral_code, '')), '^@+', ''))
    INTO v_entity_slug
  FROM public.usuarios
  WHERE id = v_entity_id;

  v_cfg_slug := LOWER(REGEXP_REPLACE(TRIM(COALESCE(v_cfg.vanity_slug, '')), '^@+', ''));

  IF v_cfg_slug <> '' AND v_cfg_slug <> COALESCE(v_entity_slug, '') THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.usuarios u
      WHERE u.id <> v_entity_id
        AND LOWER(TRIM(COALESCE(u.referral_code, ''))) = v_cfg_slug
    ) INTO v_slug_in_use;

    IF NOT v_slug_in_use AND (COALESCE(v_entity_slug, '') = '' OR v_entity_slug ~ '-[0-9]{3}$') THEN
      UPDATE public.usuarios
      SET referral_code = v_cfg_slug,
          updated_at = now()
      WHERE id = v_entity_id;

      UPDATE public.coco_config
      SET vanity_slug = v_cfg_slug,
          updated_at = now()
      WHERE id = v_cfg.id;
    ELSIF COALESCE(v_entity_slug, '') <> '' THEN
      UPDATE public.coco_config
      SET vanity_slug = v_entity_slug,
          updated_at = now()
      WHERE id = v_cfg.id;
    END IF;
  ELSIF v_cfg_slug = '' AND COALESCE(v_entity_slug, '') <> '' THEN
    UPDATE public.coco_config
    SET vanity_slug = v_entity_slug,
        updated_at = now()
    WHERE id = v_cfg.id;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 3. TRIGGERS BIDIRECIONAIS DE CONSISTÊNCIA (COM GUARDA CONTRA RECURSÃO)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_usuario_referral_to_coco_config()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean text;
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;

  v_clean := LOWER(REGEXP_REPLACE(TRIM(COALESCE(NEW.referral_code, '')), '^@+', ''));
  IF v_clean <> '' THEN
    UPDATE public.coco_config
    SET vanity_slug = v_clean,
        updated_at = now()
    WHERE entidade_user_id = NEW.id
      AND LOWER(TRIM(COALESCE(vanity_slug, ''))) IS DISTINCT FROM v_clean;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_usuario_referral_to_coco_config ON public.usuarios;
CREATE TRIGGER trg_sync_usuario_referral_to_coco_config
  AFTER UPDATE OF referral_code ON public.usuarios
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_usuario_referral_to_coco_config();

CREATE OR REPLACE FUNCTION public.sync_coco_config_slug_to_usuario()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean text;
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;

  IF NEW.entidade_user_id IS NULL THEN
    RETURN NEW;
  END IF;

  v_clean := LOWER(REGEXP_REPLACE(TRIM(COALESCE(NEW.vanity_slug, '')), '^@+', ''));
  IF v_clean = '' THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.usuarios u
    WHERE u.id <> NEW.entidade_user_id
      AND LOWER(TRIM(COALESCE(u.referral_code, ''))) = v_clean
  ) THEN
    RAISE EXCEPTION 'Slug "%" já está em uso por outro usuário na plataforma.', v_clean
      USING ERRCODE = '23505';
  END IF;

  UPDATE public.usuarios
  SET referral_code = v_clean,
      updated_at = now()
  WHERE id = NEW.entidade_user_id
    AND LOWER(TRIM(COALESCE(referral_code, ''))) IS DISTINCT FROM v_clean;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_coco_config_slug_to_usuario ON public.coco_config;
CREATE TRIGGER trg_sync_coco_config_slug_to_usuario
  AFTER INSERT OR UPDATE OF vanity_slug, entidade_user_id ON public.coco_config
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_coco_config_slug_to_usuario();

-- -----------------------------------------------------------------------------
-- 4. RPCS CANÔNICAS DE RESOLUÇÃO E GESTÃO DE SLUG / TOGGLE
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.resolve_referral_slug_details(p_slug text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean text;
  v_user record;
  v_entidade_id uuid;
  v_canonical text;
  v_allowed boolean;
  v_display text;
BEGIN
  v_clean := LOWER(REGEXP_REPLACE(TRIM(COALESCE(p_slug, '')), '^@+', ''));
  IF v_clean = '' THEN
    RETURN jsonb_build_object(
      'found', false,
      'allowed', false,
      'padrinho_id', null,
      'canonical_slug', null,
      'display_name', null
    );
  END IF;

  -- 1. Busca direta por usuarios.referral_code (case-insensitive)
  SELECT u.id, u.nome, u.razao_social, u.referral_code, u.referral_link_enabled
    INTO v_user
  FROM public.usuarios u
  WHERE LOWER(TRIM(COALESCE(u.referral_code, ''))) = v_clean
  ORDER BY u.created_at ASC
  LIMIT 1;

  -- 2. Fallback por coco_config.vanity_slug -> entidade_user_id
  IF NOT FOUND THEN
    SELECT c.entidade_user_id INTO v_entidade_id
    FROM public.coco_config c
    WHERE LOWER(TRIM(COALESCE(c.vanity_slug, ''))) = v_clean
    ORDER BY c.id ASC
    LIMIT 1;

    IF v_entidade_id IS NOT NULL THEN
      SELECT u.id, u.nome, u.razao_social, u.referral_code, u.referral_link_enabled
        INTO v_user
      FROM public.usuarios u
      WHERE u.id = v_entidade_id
      LIMIT 1;
    END IF;
  END IF;

  IF NOT FOUND OR v_user.id IS NULL THEN
    RETURN jsonb_build_object(
      'found', false,
      'allowed', false,
      'padrinho_id', null,
      'canonical_slug', null,
      'display_name', null
    );
  END IF;

  v_allowed := COALESCE(v_user.referral_link_enabled, true);
  v_canonical := LOWER(TRIM(COALESCE(NULLIF(v_user.referral_code, ''), v_clean)));
  v_display := COALESCE(
    NULLIF(TRIM(COALESCE(v_user.nome, '')), ''),
    NULLIF(TRIM(COALESCE(v_user.razao_social, '')), ''),
    v_canonical
  );

  IF NOT v_allowed THEN
    RETURN jsonb_build_object(
      'found', true,
      'allowed', false,
      'padrinho_id', null,
      'canonical_slug', v_canonical,
      'display_name', null
    );
  END IF;

  RETURN jsonb_build_object(
    'found', true,
    'allowed', true,
    'padrinho_id', v_user.id,
    'canonical_slug', v_canonical,
    'display_name', v_display
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.resolve_padrinho_by_vanity_slug(p_slug text)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_details jsonb;
BEGIN
  v_details := public.resolve_referral_slug_details(p_slug);
  IF COALESCE((v_details ->> 'allowed')::boolean, false) = true
     AND NULLIF(COALESCE(v_details ->> 'padrinho_id', ''), '') IS NOT NULL THEN
    RETURN (v_details ->> 'padrinho_id')::uuid;
  END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_update_user_referral_settings(
  p_user_id uuid,
  p_referral_code text DEFAULT NULL::text,
  p_referral_link_enabled boolean DEFAULT NULL::boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_ubt_admin boolean;
  v_is_coco_entity boolean;
  v_current record;
  v_clean_slug text;
  v_final_slug text;
  v_final_enabled boolean;
  v_caller_nome text;
  v_caller_email text;
  v_reserved text[] := ARRAY[
    'admin', 'app', 'login', 'cadastro', 'saiba-mais', 'termos', 'privacidade',
    'auth', 'api', 'assets', 'onboarding', 'recuperar-senha', 'redefinir-senha',
    'waitlist', 'convite', 'sobre', 'sou-fundador', 'atualizacao-cadastral', 'indicacao'
  ];
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  v_is_ubt_admin := public.is_admin();
  SELECT EXISTS (
    SELECT 1 FROM public.coco_config c WHERE c.entidade_user_id = p_user_id
  ) INTO v_is_coco_entity;

  IF NOT v_is_ubt_admin AND NOT (v_is_coco_entity AND public.is_coco_alta_gestao()) THEN
    RAISE EXCEPTION 'Permissão negada para alterar configurações de apadrinhamento deste usuário.'
      USING ERRCODE = '42501';
  END IF;

  -- Apenas Admin/Superadmin UBT pode alterar o toggle referral_link_enabled
  IF p_referral_link_enabled IS NOT NULL AND NOT v_is_ubt_admin THEN
    RAISE EXCEPTION 'Apenas administradores da UBT podem ativar ou desativar o link de apadrinhamento.'
      USING ERRCODE = '42501';
  END IF;

  SELECT id, referral_code, referral_link_enabled
    INTO v_current
  FROM public.usuarios
  WHERE id = p_user_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Usuário não encontrado.');
  END IF;

  v_final_slug := v_current.referral_code;
  v_final_enabled := COALESCE(p_referral_link_enabled, v_current.referral_link_enabled, true);

  IF p_referral_code IS NOT NULL THEN
    v_clean_slug := LOWER(REGEXP_REPLACE(TRIM(p_referral_code), '^@+', ''));
    v_clean_slug := REGEXP_REPLACE(v_clean_slug, '[^a-z0-9-]', '-', 'g');
    v_clean_slug := REGEXP_REPLACE(v_clean_slug, '-+', '-', 'g');
    v_clean_slug := TRIM(BOTH '-' FROM v_clean_slug);

    IF LENGTH(v_clean_slug) < 3 OR LENGTH(v_clean_slug) > 40 THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'O slug deve conter entre 3 e 40 caracteres (letras minúsculas, números e hífens).'
      );
    END IF;

    IF v_clean_slug = ANY(v_reserved) THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', format('O slug "%s" é uma rota reservada do sistema e não pode ser utilizado.', v_clean_slug)
      );
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.usuarios u
      WHERE u.id <> p_user_id
        AND LOWER(TRIM(COALESCE(u.referral_code, ''))) = v_clean_slug
    ) THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', format('O slug "%s" já está em uso por outro usuário.', v_clean_slug)
      );
    END IF;

    v_final_slug := v_clean_slug;
  END IF;

  UPDATE public.usuarios
  SET
    referral_code = v_final_slug,
    referral_link_enabled = v_final_enabled,
    updated_at = now()
  WHERE id = p_user_id;

  -- Auditoria best-effort
  BEGIN
    SELECT COALESCE(u.nome, 'Admin UBT'), COALESCE(u.email, auth.jwt() ->> 'email', '')
      INTO v_caller_nome, v_caller_email
    FROM public.usuarios u
    WHERE public.is_current_usuario(u.id)
    LIMIT 1;

    INSERT INTO public.admin_audit_logs (
      admin_id, admin_nome, admin_email,
      acao, categoria, modulo, entidade, registro_id,
      valor_anterior, valor_novo, resultado, criticidade
    ) VALUES (
      auth.uid(),
      COALESCE(v_caller_nome, 'Admin UBT'),
      COALESCE(v_caller_email, auth.jwt() ->> 'email', ''),
      'update_user_referral_settings',
      'usuarios',
      'admin_referral',
      'usuarios',
      p_user_id::text,
      jsonb_build_object('referral_code', v_current.referral_code, 'referral_link_enabled', v_current.referral_link_enabled),
      jsonb_build_object('referral_code', v_final_slug, 'referral_link_enabled', v_final_enabled),
      'sucesso',
      'media'
    );
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RETURN jsonb_build_object(
    'success', true,
    'user_id', p_user_id,
    'referral_code', v_final_slug,
    'referral_link_enabled', v_final_enabled
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.resolve_referral_slug_details(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_padrinho_by_vanity_slug(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_user_referral_settings(uuid, text, boolean) TO authenticated;

NOTIFY pgrst, 'reload schema';
