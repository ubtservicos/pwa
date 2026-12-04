-- ============================================================================
-- Migration: 20261204160000_fix_pf_pj_phone_collision_and_sync.sql
-- Version:   v1.18.1-fix-pf-pj-phone-collision-and-restore-carolina
-- Goals:
--   A) Allow 1 PF account and 1 PJ account to legitimately share the same
--      WhatsApp/phone number (e.g., legal representative of an association).
--      Drop global unique constraints/indexes on (telefone) in public.waitlist
--      and public.usuarios, replacing with partial composite unique indexes
--      segregated by tipo_pessoa (PF vs PJ).
--   B) Harden sync_waitlist_to_usuarios() and handle_new_user():
--      NEVER match/merge/overwrite across PF and PJ by telefone alone.
--      Match strictly by user_id -> lower(email) -> cpf (PF) / cnpj (PJ),
--      always respecting tipo_pessoa.
--   C) Surgical, idempotent restoration in Production (guarded by IF EXISTS
--      on Carolina Veloso's real auth.users UUID, so 100% no-op in Homol):
--      1. Decontaminate Cooperativa Côco & Cia (PJ: f815934e-...) in usuarios,
--         associations, and waitlist (fd276966-...).
--      2. Restore Carolina Veloso (PF: c6d18cf6-...) in usuarios, profiles,
--         and waitlist (new clean PF row).
--      3. Record audit trail in admin_audit_logs.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- A) Remove global telefone-only unique constraints/indexes & segregate PF/PJ
-- ----------------------------------------------------------------------------
ALTER TABLE public.usuarios DROP CONSTRAINT IF EXISTS usuarios_telefone_key;
DROP INDEX IF EXISTS public.usuarios_telefone_key;
DROP INDEX IF EXISTS public.usuarios_telefone_unique_idx;

CREATE UNIQUE INDEX IF NOT EXISTS idx_usuarios_telefone_tipo_pessoa_unique
  ON public.usuarios (
    regexp_replace(telefone, '\D', '', 'g'),
    (
      CASE
        WHEN upper(COALESCE(tipo_pessoa, '')) = 'PJ'
          OR NULLIF(regexp_replace(COALESCE(cnpj, ''), '\D', '', 'g'), '') IS NOT NULL
          OR lower(COALESCE(metadata->>'tipo_cadastro', '')) = 'pj'
        THEN 'PJ'
        ELSE 'PF'
      END
    )
  )
  WHERE telefone IS NOT NULL
    AND regexp_replace(telefone, '\D', '', 'g') <> '';

ALTER TABLE public.waitlist DROP CONSTRAINT IF EXISTS waitlist_telefone_key;
DROP INDEX IF EXISTS public.waitlist_telefone_key;
DROP INDEX IF EXISTS public.waitlist_telefone_unique_idx;

CREATE UNIQUE INDEX IF NOT EXISTS idx_waitlist_telefone_tipo_pessoa_unique
  ON public.waitlist (
    regexp_replace(telefone, '\D', '', 'g'),
    (
      CASE
        WHEN upper(COALESCE(tipo_pessoa, '')) = 'PJ'
          OR lower(COALESCE(tipo_cadastro, '')) IN ('pj', 'associacao')
          OR NULLIF(regexp_replace(COALESCE(cnpj, ''), '\D', '', 'g'), '') IS NOT NULL
        THEN 'PJ'
        ELSE 'PF'
      END
    )
  )
  WHERE telefone IS NOT NULL
    AND regexp_replace(telefone, '\D', '', 'g') <> '';

-- ----------------------------------------------------------------------------
-- B) Harden handle_new_user() and sync_waitlist_to_usuarios()
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  INSERT INTO public.profiles (id, name, role)
  VALUES (
    NEW.id,
    COALESCE(
      NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''),
      NULLIF(trim(NEW.raw_user_meta_data->>'nome'), ''),
      NULLIF(trim(NEW.raw_user_meta_data->>'name'), ''),
      split_part(NEW.email, '@', 1)
    ),
    CASE
      WHEN lower(COALESCE(NEW.email, '')) = 'ubt.servicos@gmail.com' THEN 'super_admin'
      ELSE 'usuario'
    END
  )
  ON CONFLICT (id) DO UPDATE SET
    role = COALESCE(EXCLUDED.role, public.profiles.role),
    name = COALESCE(NULLIF(trim(public.profiles.name), ''), EXCLUDED.name);
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sync_waitlist_to_usuarios()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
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
  v_clean_cpf text;
  v_clean_cnpj text;
  v_clean_email text;
BEGIN
  v_clean_email := NULLIF(lower(trim(COALESCE(NEW.email, ''))), '');
  v_clean_cpf := NULLIF(regexp_replace(COALESCE(NEW.cpf, ''), '\D', '', 'g'), '');
  v_clean_cnpj := NULLIF(regexp_replace(COALESCE(NEW.cnpj, ''), '\D', '', 'g'), '');

  IF v_clean_email IS NOT NULL THEN
    UPDATE auth.users
    SET email_confirmed_at = COALESCE(email_confirmed_at, now())
    WHERE lower(email) = v_clean_email AND email_confirmed_at IS NULL;
  END IF;

  IF NEW.user_id IS NULL AND v_clean_email IS NOT NULL THEN
    SELECT id INTO v_auth_user_id FROM auth.users WHERE lower(email) = v_clean_email LIMIT 1;
    IF v_auth_user_id IS NOT NULL THEN
      NEW.user_id := v_auth_user_id;
    END IF;
  END IF;

  v_is_pj := (
    lower(COALESCE(NEW.tipo_cadastro, '')) IN ('pj', 'associacao')
    OR upper(COALESCE(NEW.tipo_pessoa, '')) = 'PJ'
    OR v_clean_cnpj IS NOT NULL
    OR NULLIF(trim(COALESCE(NEW.razao_social, '')), '') IS NOT NULL
  );

  v_role := CASE
    WHEN NEW.role IN ('super_admin', 'admin', 'financeiro', 'operator', 'moderador', 'marketing') THEN NEW.role
    WHEN NEW.role = 'superadmin' THEN 'super_admin'
    ELSE 'usuario'
  END;

  IF NEW.cadastro_completo = true OR NEW.status IN ('aprovado', 'approved', 'completo') THEN
    v_existing_id := NULL;
    v_existing_slug := NULL;

    -- 1. Match estrito por user_id (somente se tipo_pessoa compatível)
    IF NEW.user_id IS NOT NULL THEN
      SELECT u.id, u.referral_code
      INTO v_existing_id, v_existing_slug
      FROM public.usuarios u
      WHERE u.id = NEW.user_id
        AND (
          (v_is_pj AND (upper(COALESCE(u.tipo_pessoa, '')) = 'PJ' OR NULLIF(regexp_replace(COALESCE(u.cnpj, ''), '\D', '', 'g'), '') IS NOT NULL))
          OR
          (NOT v_is_pj AND upper(COALESCE(u.tipo_pessoa, 'PF')) <> 'PJ' AND NULLIF(regexp_replace(COALESCE(u.cnpj, ''), '\D', '', 'g'), '') IS NULL)
        )
      LIMIT 1;
    END IF;

    -- 2. Match estrito por lower(email) (somente se tipo_pessoa compatível)
    IF v_existing_id IS NULL AND v_clean_email IS NOT NULL THEN
      SELECT u.id, u.referral_code
      INTO v_existing_id, v_existing_slug
      FROM public.usuarios u
      WHERE lower(trim(COALESCE(u.email, ''))) = v_clean_email
        AND (
          (v_is_pj AND (upper(COALESCE(u.tipo_pessoa, '')) = 'PJ' OR NULLIF(regexp_replace(COALESCE(u.cnpj, ''), '\D', '', 'g'), '') IS NOT NULL))
          OR
          (NOT v_is_pj AND upper(COALESCE(u.tipo_pessoa, 'PF')) <> 'PJ' AND NULLIF(regexp_replace(COALESCE(u.cnpj, ''), '\D', '', 'g'), '') IS NULL)
        )
      LIMIT 1;
    END IF;

    -- 3. Match estrito por documento (CNPJ para PJ / CPF para PF) — NUNCA por telefone!
    IF v_existing_id IS NULL AND v_is_pj AND v_clean_cnpj IS NOT NULL THEN
      SELECT u.id, u.referral_code
      INTO v_existing_id, v_existing_slug
      FROM public.usuarios u
      WHERE regexp_replace(COALESCE(u.cnpj, ''), '\D', '', 'g') = v_clean_cnpj
      LIMIT 1;
    ELSIF v_existing_id IS NULL AND NOT v_is_pj AND v_clean_cpf IS NOT NULL THEN
      SELECT u.id, u.referral_code
      INTO v_existing_id, v_existing_slug
      FROM public.usuarios u
      WHERE regexp_replace(COALESCE(u.cpf, ''), '\D', '', 'g') = v_clean_cpf
        AND upper(COALESCE(u.tipo_pessoa, 'PF')) <> 'PJ'
        AND NULLIF(regexp_replace(COALESCE(u.cnpj, ''), '\D', '', 'g'), '') IS NULL
      LIMIT 1;
    END IF;

    v_target_id := COALESCE(v_existing_id, NEW.user_id, gen_random_uuid());

    v_final_slug := NULLIF(trim(COALESCE(v_existing_slug, NEW.referral_code, '')), '');
    IF v_final_slug IS NOT NULL THEN
      SELECT EXISTS (
        SELECT 1 FROM public.usuarios u
         WHERE lower(trim(COALESCE(u.referral_code, ''))) = lower(v_final_slug)
           AND u.id <> v_target_id
      ) INTO v_slug_conflict;
      IF v_slug_conflict THEN
        v_final_slug := NULL;
      END IF;
    END IF;

    IF v_final_slug IS NULL THEN
      v_final_slug := public.generate_unique_referral_slug(
        COALESCE(NEW.razao_social, NEW.nome, NEW.responsavel_nome, split_part(COALESCE(NEW.email, ''), '@', 1)),
        v_target_id
      );
    END IF;

    IF NULLIF(trim(COALESCE(NEW.referral_code, '')), '') IS NULL THEN
      NEW.referral_code := v_final_slug;
    END IF;

    IF v_existing_id IS NOT NULL THEN
      UPDATE public.usuarios SET
        nome = COALESCE(
          CASE WHEN v_is_pj THEN COALESCE(NEW.razao_social, NEW.nome) ELSE NEW.nome END,
          NEW.responsavel_nome,
          public.usuarios.nome
        ),
        email = COALESCE(v_clean_email, public.usuarios.email),
        telefone = COALESCE(NULLIF(trim(NEW.telefone), ''), public.usuarios.telefone),
        role = CASE
          WHEN public.usuarios.role IN ('super_admin', 'admin', 'financeiro', 'operator', 'moderador', 'marketing')
          THEN public.usuarios.role
          ELSE v_role
        END,
        tipo_pessoa = CASE WHEN v_is_pj THEN 'PJ' ELSE 'PF' END,
        status = 'ativo',
        cpf = CASE
          WHEN v_is_pj THEN public.usuarios.cpf
          ELSE COALESCE(v_clean_cpf, public.usuarios.cpf)
        END,
        cnpj = CASE
          WHEN v_is_pj THEN COALESCE(v_clean_cnpj, public.usuarios.cnpj)
          ELSE public.usuarios.cnpj
        END,
        razao_social = CASE
          WHEN v_is_pj THEN COALESCE(NEW.razao_social, public.usuarios.razao_social)
          ELSE public.usuarios.razao_social
        END,
        padrinho_id = COALESCE(public.usuarios.padrinho_id, NEW.padrinho_id),
        referral_code = COALESCE(NULLIF(trim(public.usuarios.referral_code), ''), v_final_slug),
        chave_pix = COALESCE(NULLIF(trim(NEW.chave_pix), ''), public.usuarios.chave_pix),
        tipo_chave_pix = COALESCE(NULLIF(trim(NEW.tipo_chave_pix), ''), public.usuarios.tipo_chave_pix),
        possui_mercadopago = COALESCE(public.usuarios.possui_mercadopago, false) OR COALESCE(NEW.possui_mercado_pago, false),
        cadastro_completo = COALESCE(public.usuarios.cadastro_completo, false) OR COALESCE(NEW.cadastro_completo, false),
        metadata = COALESCE(public.usuarios.metadata, '{}'::jsonb) || jsonb_build_object(
          'origem', CASE WHEN NEW.padrinho_id IS NOT NULL THEN 'indicacao' ELSE 'direto' END,
          'tipo_cadastro', CASE WHEN v_is_pj THEN 'pj' ELSE 'pf' END,
          'razao_social', CASE WHEN v_is_pj THEN NEW.razao_social ELSE NULL END,
          'cnpj', CASE WHEN v_is_pj THEN v_clean_cnpj ELSE NULL END,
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
        COALESCE(
          CASE WHEN v_is_pj THEN COALESCE(NEW.razao_social, NEW.nome) ELSE NEW.nome END,
          NEW.responsavel_nome,
          'Novo Usuário'
        ),
        v_clean_email,
        NULLIF(trim(NEW.telefone), ''),
        v_role,
        CASE WHEN v_is_pj THEN 'PJ' ELSE 'PF' END,
        'ativo',
        CASE WHEN v_is_pj THEN NULL ELSE v_clean_cpf END,
        CASE WHEN v_is_pj THEN v_clean_cnpj ELSE NULL END,
        CASE WHEN v_is_pj THEN NEW.razao_social ELSE NULL END,
        NEW.padrinho_id,
        v_final_slug,
        NULLIF(trim(NEW.chave_pix), ''),
        NULLIF(trim(NEW.tipo_chave_pix), ''),
        COALESCE(NEW.possui_mercado_pago, false),
        COALESCE(NEW.cadastro_completo, false),
        jsonb_build_object(
          'origem', CASE WHEN NEW.padrinho_id IS NOT NULL THEN 'indicacao' ELSE 'direto' END,
          'tipo_cadastro', CASE WHEN v_is_pj THEN 'pj' ELSE 'pf' END,
          'razao_social', CASE WHEN v_is_pj THEN NEW.razao_social ELSE NULL END,
          'cnpj', CASE WHEN v_is_pj THEN v_clean_cnpj ELSE NULL END,
          'referral_code', v_final_slug,
          'status_waitlist', NEW.status,
          'role_waitlist', NEW.role,
          'cadastro_completo', COALESCE(NEW.cadastro_completo, false)
        )
      )
      ON CONFLICT (id) DO UPDATE SET
        updated_at = now();
    END IF;

    -- Auto-vínculo de nova Associação (CNPJ): se houver associação correspondente, nasce como 'gestao'
    IF v_is_pj THEN
      SELECT a.id, public.normalize_association_categoria(a.categoria)
      INTO v_matched_assoc_id, v_matched_assoc_cat
      FROM public.associations a
      WHERE a.gestor_user_id = v_target_id
         OR (
           v_clean_cnpj IS NOT NULL
           AND regexp_replace(COALESCE(a.cnpj, ''), '\D', '', 'g') = v_clean_cnpj
         )
         OR (
           v_clean_email IS NOT NULL
           AND lower(trim(COALESCE(a.email_oficial, ''))) = v_clean_email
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
$function$;

-- ----------------------------------------------------------------------------
-- C) Surgical & idempotent Production restoration (no-op in Homologação)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_carol_id constant uuid := 'c6d18cf6-5002-45ed-896a-e59a8a268740';
  v_coco_id  constant uuid := 'f815934e-f889-483c-80c8-61e8c61aded3';
  v_assoc_id constant uuid := '4c5bf5ed-73bb-41fd-80c8-3109707c7732';
  v_wl_pj_id constant uuid := 'fd276966-def2-4c1c-ad87-b171f88ee01c';
  v_wl_pf_exists boolean;
  v_audit_exists boolean;
BEGIN
  IF EXISTS (SELECT 1 FROM auth.users WHERE id = v_carol_id) THEN
    -- 1. Descontaminar conta PJ da Cooperativa Côco & Cia (libera email/cpf únicos antes de restaurar PF)
    UPDATE public.usuarios
    SET
      email = 'cocoeciacooperativa@gmail.com',
      cpf = NULL,
      cnpj = '48986033000189',
      tipo_pessoa = 'PJ',
      referral_code = 'cocoecia',
      nome = 'Cooperativa de Trabalho de Coleta De Materiais Recicláveis E Coco Verde De Ubatuba',
      razao_social = 'Cooperativa de Trabalho de Coleta De Materiais Recicláveis E Coco Verde De Ubatuba',
      responsavel_legal = COALESCE(NULLIF(trim(responsavel_legal), ''), 'Carolina Veloso'),
      cpf_responsavel = COALESCE(NULLIF(trim(cpf_responsavel), ''), '41485501890'),
      metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
        'tipo_cadastro', 'pj',
        'nome_fantasia', 'Côco & Cia',
        'razao_social', 'Cooperativa de Trabalho de Coleta De Materiais Recicláveis E Coco Verde De Ubatuba',
        'cnpj', '48986033000189',
        'responsavel_legal', 'Carolina Veloso',
        'cpf_responsavel', '41485501890',
        'referral_code', 'cocoecia'
      ),
      updated_at = now()
    WHERE id = v_coco_id;

    UPDATE public.associations
    SET
      email_oficial = 'cocoeciacooperativa@gmail.com',
      updated_at = now()
    WHERE id = v_assoc_id;

    -- Restaurar linha PJ existente na waitlist para 100% PJ
    UPDATE public.waitlist
    SET
      user_id = v_coco_id,
      email = 'cocoeciacooperativa@gmail.com',
      tipo_pessoa = 'PJ',
      tipo_cadastro = 'pj',
      cpf = NULL,
      cnpj = '48986033000189',
      nome = 'Côco & Cia',
      nome_fantasia = 'Côco & Cia',
      razao_social = 'Cooperativa de Trabalho de Coleta De Materiais Recicláveis E Coco Verde De Ubatuba',
      role = 'associacao',
      referral_code = 'cocoecia',
      slug = 'cocoecia',
      padrinho_id = NULL,
      status = 'approved',
      updated_at = now()
    WHERE id = v_wl_pj_id;

    -- 2. Restaurar linha PF de Carolina Veloso em public.usuarios
    INSERT INTO public.usuarios (
      id,
      nome,
      email,
      cpf,
      cnpj,
      telefone,
      tipo_pessoa,
      role,
      status,
      referral_code,
      padrinho_id,
      cadastro_completo,
      metadata,
      created_at,
      updated_at
    ) VALUES (
      v_carol_id,
      'Carolina Veloso',
      'ocvelosoambiental@gmail.com',
      '41485501890',
      NULL,
      '(11) 97362-2368',
      'PF',
      'usuario',
      'ativo',
      'carolina-veloso',
      v_coco_id,
      false,
      jsonb_build_object(
        'origem', 'indicacao',
        'tipo_cadastro', 'pf',
        'referral_code', 'carolina-veloso',
        'restored_by', 'v1.18.1-fix-pf-pj-phone-collision-and-restore-carolina'
      ),
      '2026-12-03 21:14:26+00'::timestamptz,
      now()
    )
    ON CONFLICT (id) DO UPDATE SET
      nome = EXCLUDED.nome,
      email = EXCLUDED.email,
      cpf = EXCLUDED.cpf,
      cnpj = NULL,
      telefone = EXCLUDED.telefone,
      tipo_pessoa = 'PF',
      role = 'usuario',
      status = 'ativo',
      referral_code = COALESCE(NULLIF(trim(public.usuarios.referral_code), ''), 'carolina-veloso'),
      padrinho_id = COALESCE(public.usuarios.padrinho_id, v_coco_id),
      updated_at = now();

    -- Sincronizar public.profiles de Carolina Veloso
    INSERT INTO public.profiles (id, name, role, cpf, phone, referral_code, is_active)
    VALUES (v_carol_id, 'Carolina Veloso', 'usuario', '41485501890', '(11) 97362-2368', 'carolina-veloso', true)
    ON CONFLICT (id) DO UPDATE SET
      name = 'Carolina Veloso',
      role = 'usuario',
      cpf = '41485501890',
      phone = '(11) 97362-2368',
      referral_code = 'carolina-veloso',
      updated_at = now();

    -- 3. Inserir linha limpa PF de Carolina Veloso em public.waitlist (sem duplicar)
    SELECT EXISTS (
      SELECT 1 FROM public.waitlist
      WHERE user_id = v_carol_id
         OR lower(trim(COALESCE(email, ''))) = 'ocvelosoambiental@gmail.com'
    ) INTO v_wl_pf_exists;

    IF NOT v_wl_pf_exists THEN
      INSERT INTO public.waitlist (
        user_id,
        nome,
        email,
        cpf,
        cnpj,
        telefone,
        cidade,
        tipo_pessoa,
        tipo_cadastro,
        role,
        perfil,
        perfis,
        referral_code,
        slug,
        padrinho_id,
        origem,
        status,
        cadastro_completo,
        aceita_termos,
        termos_aceitos,
        consentimento_lgpd,
        lgpd_aceito,
        created_at,
        created_at_utc,
        updated_at
      ) VALUES (
        v_carol_id,
        'Carolina Veloso',
        'ocvelosoambiental@gmail.com',
        '41485501890',
        NULL,
        '(11) 97362-2368',
        'Ubatuba',
        'PF',
        'pf',
        'morador',
        ARRAY['morador'],
        ARRAY['morador'],
        'carolina-veloso',
        'carolina-veloso',
        v_coco_id,
        'indicacao',
        'aprovado',
        false,
        true,
        true,
        true,
        true,
        '2026-12-03 21:14:26+00'::timestamptz,
        '2026-12-03 21:14:26+00'::timestamptz,
        now()
      );
    END IF;

    -- 4. Auditoria em public.admin_audit_logs (idempotente)
    SELECT EXISTS (
      SELECT 1 FROM public.admin_audit_logs
      WHERE acao = 'restore_pf_pj_phone_collision'
        AND registro_id = v_carol_id::text
    ) INTO v_audit_exists;

    IF NOT v_audit_exists THEN
      INSERT INTO public.admin_audit_logs (
        acao,
        admin_email,
        admin_nome,
        categoria,
        criticidade,
        entidade,
        modulo,
        motivo,
        registro_id,
        resultado,
        valor_anterior,
        valor_novo
      ) VALUES (
        'restore_pf_pj_phone_collision',
        'system@ubtsuperapp.com.br',
        'UBT Migration v1.18.1',
        'Usuarios',
        'ALTA',
        'usuarios',
        'sync_pf_pj_fix',
        'Restauração cirúrgica após colisão de telefone (11) 97362-2368 entre PF Carolina Veloso e PJ Cooperativa Côco & Cia',
        v_carol_id::text,
        'sucesso',
        jsonb_build_object(
          'carol_in_usuarios', false,
          'coco_email', 'ocvelosoambiental@gmail.com',
          'coco_cpf', '41485501890'
        ),
        jsonb_build_object(
          'carol_id', v_carol_id,
          'carol_email', 'ocvelosoambiental@gmail.com',
          'carol_slug', 'carolina-veloso',
          'coco_id', v_coco_id,
          'coco_email', 'cocoeciacooperativa@gmail.com',
          'coco_cnpj', '48986033000189'
        )
      );
    END IF;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
