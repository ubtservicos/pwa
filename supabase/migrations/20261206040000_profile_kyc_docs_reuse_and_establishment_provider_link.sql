-- =============================================================================
-- UBT SERVIÇOS — v1.34.0: PERSISTÊNCIA CANÔNICA DE DOCUMENTOS PESSOAIS KYC EM
-- public.profiles + BACKFILL SEGURO + RPC get_my_saved_kyc_personal_docs()
-- + FALLBACK WAITLIST EM resolve_referral_slug_details()
-- + VÍNCULO OPERACIONAL DE ESTABELECIMENTO (ADEGAS / PIZZAS)
-- =============================================================================

-- 1) Colunas canônicas de documentos pessoais em public.profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS doc_tipo text,
  ADD COLUMN IF NOT EXISTS doc_frente_url text,
  ADD COLUMN IF NOT EXISTS doc_verso_url text,
  ADD COLUMN IF NOT EXISTS selfie_doc_url text,
  ADD COLUMN IF NOT EXISTS cnh_frente_url text,
  ADD COLUMN IF NOT EXISTS cnh_verso_url text,
  ADD COLUMN IF NOT EXISTS cnh_selfie_url text,
  ADD COLUMN IF NOT EXISTS kyc_docs_updated_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'profiles_doc_tipo_check'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_doc_tipo_check
      CHECK (doc_tipo IS NULL OR doc_tipo IN ('rg', 'cnh', 'passaporte', 'rne'));
  END IF;
END $$;

-- 2) Backfill automático e seguro nos dois bancos (COALESCE nunca sobrescreve por NULL;
--    prioriza cnh_* de prestador_mototaxi / prestador_carro quando houver)
WITH aggregated_docs AS (
  SELECT
    src.user_id,
    -- Prioriza CNH de mototaxi/carro
    COALESCE(
      max(src.cnh_frente_url) FILTER (WHERE src.priority = 1 AND src.cnh_frente_url IS NOT NULL),
      max(src.cnh_frente_url) FILTER (WHERE src.priority = 2 AND src.cnh_frente_url IS NOT NULL)
    ) AS cnh_frente_url,
    COALESCE(
      max(src.cnh_verso_url) FILTER (WHERE src.priority = 1 AND src.cnh_verso_url IS NOT NULL),
      max(src.cnh_verso_url) FILTER (WHERE src.priority = 2 AND src.cnh_verso_url IS NOT NULL)
    ) AS cnh_verso_url,
    COALESCE(
      max(src.cnh_selfie_url) FILTER (WHERE src.priority = 1 AND src.cnh_selfie_url IS NOT NULL),
      max(src.cnh_selfie_url) FILTER (WHERE src.priority = 2 AND src.cnh_selfie_url IS NOT NULL)
    ) AS cnh_selfie_url,
    COALESCE(
      max(src.doc_tipo) FILTER (WHERE src.priority <= 2 AND src.cnh_frente_url IS NOT NULL),
      max(src.doc_tipo) FILTER (WHERE src.doc_tipo IN ('rg', 'cnh', 'passaporte', 'rne'))
    ) AS doc_tipo,
    COALESCE(
      max(src.cnh_frente_url) FILTER (WHERE src.priority <= 2 AND src.cnh_frente_url IS NOT NULL),
      max(src.doc_frente_url) FILTER (WHERE src.doc_frente_url IS NOT NULL)
    ) AS doc_frente_url,
    COALESCE(
      max(src.cnh_verso_url) FILTER (WHERE src.priority <= 2 AND src.cnh_verso_url IS NOT NULL),
      max(src.doc_verso_url) FILTER (WHERE src.doc_verso_url IS NOT NULL)
    ) AS doc_verso_url,
    COALESCE(
      max(src.cnh_selfie_url) FILTER (WHERE src.priority <= 2 AND src.cnh_selfie_url IS NOT NULL),
      max(src.selfie_doc_url) FILTER (WHERE src.selfie_doc_url IS NOT NULL)
    ) AS selfie_doc_url
  FROM (
    SELECT
      user_id, 1 AS priority,
      'cnh'::text AS doc_tipo,
      COALESCE(NULLIF(trim(cnh_frente_url), ''), NULLIF(trim(cnh_photo_url), '')) AS doc_frente_url,
      NULLIF(trim(cnh_verso_url), '') AS doc_verso_url,
      COALESCE(NULLIF(trim(selfie_cnh_url), ''), NULLIF(trim(selfie_url), '')) AS selfie_doc_url,
      COALESCE(NULLIF(trim(cnh_frente_url), ''), NULLIF(trim(cnh_photo_url), '')) AS cnh_frente_url,
      NULLIF(trim(cnh_verso_url), '') AS cnh_verso_url,
      COALESCE(NULLIF(trim(selfie_cnh_url), ''), NULLIF(trim(selfie_url), '')) AS cnh_selfie_url
    FROM public.prestador_mototaxi
    WHERE user_id IS NOT NULL

    UNION ALL

    SELECT
      user_id, 2 AS priority,
      'cnh'::text AS doc_tipo,
      COALESCE(NULLIF(trim(cnh_frente_url), ''), NULLIF(trim(cnh_photo_url), '')) AS doc_frente_url,
      NULLIF(trim(cnh_verso_url), '') AS doc_verso_url,
      COALESCE(NULLIF(trim(selfie_cnh_url), ''), NULLIF(trim(selfie_url), '')) AS selfie_doc_url,
      COALESCE(NULLIF(trim(cnh_frente_url), ''), NULLIF(trim(cnh_photo_url), '')) AS cnh_frente_url,
      NULLIF(trim(cnh_verso_url), '') AS cnh_verso_url,
      COALESCE(NULLIF(trim(selfie_cnh_url), ''), NULLIF(trim(selfie_url), '')) AS cnh_selfie_url
    FROM public.prestador_carro
    WHERE user_id IS NOT NULL

    UNION ALL

    SELECT
      user_id, 3 AS priority,
      CASE WHEN lower(trim(COALESCE(doc_tipo, ''))) IN ('rg','cnh','passaporte','rne') THEN lower(trim(doc_tipo)) ELSE NULL END,
      COALESCE(NULLIF(trim(doc_frente_url), ''), NULLIF(trim(rg_cnh_frente_url), '')),
      COALESCE(NULLIF(trim(doc_verso_url), ''), NULLIF(trim(rg_cnh_verso_url), '')),
      COALESCE(NULLIF(trim(selfie_doc_url), ''), NULLIF(trim(selfie_url), '')),
      NULL::text, NULL::text, NULL::text
    FROM public.prestador_ambulante
    WHERE user_id IS NOT NULL

    UNION ALL

    SELECT
      user_id, 4 AS priority,
      CASE WHEN lower(trim(COALESCE(doc_tipo, ''))) IN ('rg','cnh','passaporte','rne') THEN lower(trim(doc_tipo)) ELSE NULL END,
      COALESCE(NULLIF(trim(doc_frente_url), ''), NULLIF(trim(rg_cnh_frente_url), '')),
      COALESCE(NULLIF(trim(doc_verso_url), ''), NULLIF(trim(rg_cnh_verso_url), '')),
      COALESCE(NULLIF(trim(selfie_doc_url), ''), NULLIF(trim(selfie_url), '')),
      NULL::text, NULL::text, NULL::text
    FROM public.diarista_perfis
    WHERE user_id IS NOT NULL

    UNION ALL

    SELECT
      user_id, 5 AS priority,
      CASE WHEN lower(trim(COALESCE(doc_tipo, ''))) IN ('rg','cnh','passaporte','rne') THEN lower(trim(doc_tipo)) ELSE NULL END,
      NULLIF(trim(doc_frente_url), ''), NULLIF(trim(doc_verso_url), ''), NULLIF(trim(selfie_doc_url), ''),
      NULL::text, NULL::text, NULL::text
    FROM public.prestador_adega
    WHERE user_id IS NOT NULL

    UNION ALL

    SELECT
      user_id, 6 AS priority,
      CASE WHEN lower(trim(COALESCE(doc_tipo, ''))) IN ('rg','cnh','passaporte','rne') THEN lower(trim(doc_tipo)) ELSE NULL END,
      NULLIF(trim(doc_frente_url), ''), NULLIF(trim(doc_verso_url), ''), NULLIF(trim(selfie_doc_url), ''),
      NULL::text, NULL::text, NULL::text
    FROM public.prestador_pizza
    WHERE user_id IS NOT NULL

    UNION ALL

    SELECT
      user_id, 7 AS priority,
      CASE WHEN lower(trim(COALESCE(doc_tipo, ''))) IN ('rg','cnh','passaporte','rne') THEN lower(trim(doc_tipo)) ELSE NULL END,
      NULLIF(trim(doc_frente_url), ''), NULLIF(trim(doc_verso_url), ''), NULLIF(trim(selfie_doc_url), ''),
      NULL::text, NULL::text, NULL::text
    FROM public.arte_cultura_organizacoes
    WHERE user_id IS NOT NULL

    UNION ALL

    SELECT
      user_id, 8 AS priority,
      CASE WHEN lower(trim(COALESCE(doc_tipo, ''))) IN ('rg','cnh','passaporte','rne') THEN lower(trim(doc_tipo)) ELSE NULL END,
      NULLIF(trim(doc_frente_url), ''), NULLIF(trim(doc_verso_url), ''), NULLIF(trim(selfie_doc_url), ''),
      NULL::text, NULL::text, NULL::text
    FROM public.prestador_beleza
    WHERE user_id IS NOT NULL

    UNION ALL

    SELECT
      user_id, 9 AS priority,
      CASE WHEN lower(trim(COALESCE(doc_tipo, ''))) IN ('rg','cnh','passaporte','rne') THEN lower(trim(doc_tipo)) ELSE NULL END,
      NULLIF(trim(doc_frente_url), ''), NULLIF(trim(doc_verso_url), ''), NULLIF(trim(selfie_doc_url), ''),
      NULL::text, NULL::text, NULL::text
    FROM public.prestador_casa_reparos
    WHERE user_id IS NOT NULL

    UNION ALL

    SELECT
      user_id, 10 AS priority,
      CASE WHEN lower(trim(COALESCE(doc_tipo, ''))) IN ('rg','cnh','passaporte','rne') THEN lower(trim(doc_tipo)) ELSE NULL END,
      NULLIF(trim(doc_frente_url), ''), NULLIF(trim(doc_verso_url), ''), NULLIF(trim(selfie_doc_url), ''),
      NULL::text, NULL::text, NULL::text
    FROM public.prestador_esportes_bem_estar
    WHERE user_id IS NOT NULL
  ) src
  GROUP BY src.user_id
)
UPDATE public.profiles p
SET
  doc_tipo = COALESCE(p.doc_tipo, a.doc_tipo),
  doc_frente_url = COALESCE(NULLIF(trim(p.doc_frente_url), ''), a.doc_frente_url),
  doc_verso_url = COALESCE(NULLIF(trim(p.doc_verso_url), ''), a.doc_verso_url),
  selfie_doc_url = COALESCE(NULLIF(trim(p.selfie_doc_url), ''), a.selfie_doc_url),
  cnh_frente_url = COALESCE(NULLIF(trim(p.cnh_frente_url), ''), a.cnh_frente_url),
  cnh_verso_url = COALESCE(NULLIF(trim(p.cnh_verso_url), ''), a.cnh_verso_url),
  cnh_selfie_url = COALESCE(NULLIF(trim(p.cnh_selfie_url), ''), a.cnh_selfie_url),
  kyc_docs_updated_at = COALESCE(p.kyc_docs_updated_at, now())
FROM aggregated_docs a
WHERE p.id = a.user_id
  AND (
    a.doc_frente_url IS NOT NULL OR
    a.doc_verso_url IS NOT NULL OR
    a.selfie_doc_url IS NOT NULL OR
    a.cnh_frente_url IS NOT NULL OR
    a.cnh_verso_url IS NOT NULL OR
    a.cnh_selfie_url IS NOT NULL
  );

-- 3) RPC SECURITY DEFINER: public.get_my_saved_kyc_personal_docs()
--    Isolada estritamente em auth.uid() — nunca vaza documentos de outros usuários.
CREATE OR REPLACE FUNCTION public.get_my_saved_kyc_personal_docs()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_doc_tipo text := NULL;
  v_doc_frente text := NULL;
  v_doc_verso text := NULL;
  v_selfie_doc text := NULL;
  v_cnh_frente text := NULL;
  v_cnh_verso text := NULL;
  v_cnh_selfie text := NULL;
  v_updated_at timestamptz := NULL;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  -- 3.1 Fonte canônica: public.profiles
  SELECT
    p.doc_tipo,
    NULLIF(trim(p.doc_frente_url), ''),
    NULLIF(trim(p.doc_verso_url), ''),
    NULLIF(trim(p.selfie_doc_url), ''),
    NULLIF(trim(p.cnh_frente_url), ''),
    NULLIF(trim(p.cnh_verso_url), ''),
    NULLIF(trim(p.cnh_selfie_url), ''),
    p.kyc_docs_updated_at
  INTO
    v_doc_tipo, v_doc_frente, v_doc_verso, v_selfie_doc,
    v_cnh_frente, v_cnh_verso, v_cnh_selfie, v_updated_at
  FROM public.profiles p
  WHERE p.id = v_uid
  LIMIT 1;

  -- 3.2 Fallback em tempo real nas tabelas de prestador do próprio auth.uid()
  IF v_cnh_frente IS NULL OR v_cnh_verso IS NULL OR v_cnh_selfie IS NULL THEN
    SELECT
      COALESCE(v_cnh_frente, NULLIF(trim(m.cnh_frente_url), ''), NULLIF(trim(m.cnh_photo_url), '')),
      COALESCE(v_cnh_verso, NULLIF(trim(m.cnh_verso_url), '')),
      COALESCE(v_cnh_selfie, NULLIF(trim(m.selfie_cnh_url), ''), NULLIF(trim(m.selfie_url), ''))
    INTO v_cnh_frente, v_cnh_verso, v_cnh_selfie
    FROM public.prestador_mototaxi m
    WHERE m.user_id = v_uid
    LIMIT 1;
  END IF;

  IF v_cnh_frente IS NULL OR v_cnh_verso IS NULL OR v_cnh_selfie IS NULL THEN
    SELECT
      COALESCE(v_cnh_frente, NULLIF(trim(c.cnh_frente_url), ''), NULLIF(trim(c.cnh_photo_url), '')),
      COALESCE(v_cnh_verso, NULLIF(trim(c.cnh_verso_url), '')),
      COALESCE(v_cnh_selfie, NULLIF(trim(c.selfie_cnh_url), ''), NULLIF(trim(c.selfie_url), ''))
    INTO v_cnh_frente, v_cnh_verso, v_cnh_selfie
    FROM public.prestador_carro c
    WHERE c.user_id = v_uid
    LIMIT 1;
  END IF;

  IF v_doc_frente IS NULL OR v_doc_verso IS NULL OR v_selfie_doc IS NULL THEN
    WITH fb AS (
      SELECT
        CASE WHEN lower(trim(COALESCE(doc_tipo,''))) IN ('rg','cnh','passaporte','rne') THEN lower(trim(doc_tipo)) ELSE NULL END AS dt,
        COALESCE(NULLIF(trim(doc_frente_url), ''), NULLIF(trim(rg_cnh_frente_url), '')) AS df,
        COALESCE(NULLIF(trim(doc_verso_url), ''), NULLIF(trim(rg_cnh_verso_url), '')) AS dv,
        COALESCE(NULLIF(trim(selfie_doc_url), ''), NULLIF(trim(selfie_url), '')) AS sf
      FROM public.prestador_ambulante WHERE user_id = v_uid
      UNION ALL
      SELECT
        CASE WHEN lower(trim(COALESCE(doc_tipo,''))) IN ('rg','cnh','passaporte','rne') THEN lower(trim(doc_tipo)) ELSE NULL END,
        COALESCE(NULLIF(trim(doc_frente_url), ''), NULLIF(trim(rg_cnh_frente_url), '')),
        COALESCE(NULLIF(trim(doc_verso_url), ''), NULLIF(trim(rg_cnh_verso_url), '')),
        COALESCE(NULLIF(trim(selfie_doc_url), ''), NULLIF(trim(selfie_url), ''))
      FROM public.diarista_perfis WHERE user_id = v_uid
      UNION ALL
      SELECT
        CASE WHEN lower(trim(COALESCE(doc_tipo,''))) IN ('rg','cnh','passaporte','rne') THEN lower(trim(doc_tipo)) ELSE NULL END,
        NULLIF(trim(doc_frente_url), ''), NULLIF(trim(doc_verso_url), ''), NULLIF(trim(selfie_doc_url), '')
      FROM public.prestador_adega WHERE user_id = v_uid
      UNION ALL
      SELECT
        CASE WHEN lower(trim(COALESCE(doc_tipo,''))) IN ('rg','cnh','passaporte','rne') THEN lower(trim(doc_tipo)) ELSE NULL END,
        NULLIF(trim(doc_frente_url), ''), NULLIF(trim(doc_verso_url), ''), NULLIF(trim(selfie_doc_url), '')
      FROM public.prestador_pizza WHERE user_id = v_uid
      UNION ALL
      SELECT
        CASE WHEN lower(trim(COALESCE(doc_tipo,''))) IN ('rg','cnh','passaporte','rne') THEN lower(trim(doc_tipo)) ELSE NULL END,
        NULLIF(trim(doc_frente_url), ''), NULLIF(trim(doc_verso_url), ''), NULLIF(trim(selfie_doc_url), '')
      FROM public.arte_cultura_organizacoes WHERE user_id = v_uid
      UNION ALL
      SELECT
        CASE WHEN lower(trim(COALESCE(doc_tipo,''))) IN ('rg','cnh','passaporte','rne') THEN lower(trim(doc_tipo)) ELSE NULL END,
        NULLIF(trim(doc_frente_url), ''), NULLIF(trim(doc_verso_url), ''), NULLIF(trim(selfie_doc_url), '')
      FROM public.prestador_beleza WHERE user_id = v_uid
      UNION ALL
      SELECT
        CASE WHEN lower(trim(COALESCE(doc_tipo,''))) IN ('rg','cnh','passaporte','rne') THEN lower(trim(doc_tipo)) ELSE NULL END,
        NULLIF(trim(doc_frente_url), ''), NULLIF(trim(doc_verso_url), ''), NULLIF(trim(selfie_doc_url), '')
      FROM public.prestador_casa_reparos WHERE user_id = v_uid
      UNION ALL
      SELECT
        CASE WHEN lower(trim(COALESCE(doc_tipo,''))) IN ('rg','cnh','passaporte','rne') THEN lower(trim(doc_tipo)) ELSE NULL END,
        NULLIF(trim(doc_frente_url), ''), NULLIF(trim(doc_verso_url), ''), NULLIF(trim(selfie_doc_url), '')
      FROM public.prestador_esportes_bem_estar WHERE user_id = v_uid
    )
    SELECT
      COALESCE(v_doc_tipo, max(dt)),
      COALESCE(v_doc_frente, max(df)),
      COALESCE(v_doc_verso, max(dv)),
      COALESCE(v_selfie_doc, max(sf))
    INTO v_doc_tipo, v_doc_frente, v_doc_verso, v_selfie_doc
    FROM fb;
  END IF;

  -- Se o usuário tem CNH salva e doc genérico ainda vazio, reutiliza CNH automaticamente
  IF v_doc_frente IS NULL AND v_cnh_frente IS NOT NULL THEN
    v_doc_frente := v_cnh_frente;
    IF v_doc_tipo IS NULL THEN v_doc_tipo := 'cnh'; END IF;
  END IF;
  IF v_doc_verso IS NULL AND v_cnh_verso IS NOT NULL THEN
    v_doc_verso := v_cnh_verso;
  END IF;
  IF v_selfie_doc IS NULL AND v_cnh_selfie IS NOT NULL THEN
    v_selfie_doc := v_cnh_selfie;
  END IF;
  IF v_doc_tipo IS NULL AND v_cnh_frente IS NOT NULL THEN
    v_doc_tipo := 'cnh';
  END IF;

  RETURN jsonb_build_object(
    'doc_tipo', v_doc_tipo,
    'doc_frente_url', v_doc_frente,
    'doc_verso_url', v_doc_verso,
    'selfie_doc_url', v_selfie_doc,
    'cnh_frente_url', v_cnh_frente,
    'cnh_verso_url', v_cnh_verso,
    'cnh_selfie_url', v_cnh_selfie,
    'kyc_docs_updated_at', v_updated_at,
    'has_saved_docs', (
      (v_doc_frente IS NOT NULL AND v_doc_verso IS NOT NULL AND v_selfie_doc IS NOT NULL)
      OR (v_cnh_frente IS NOT NULL AND v_cnh_verso IS NOT NULL AND v_cnh_selfie IS NOT NULL)
    )
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_my_saved_kyc_personal_docs() TO authenticated;

-- 4) Evolução retrocompatível de resolve_referral_slug_details: inclui fallback em waitlist.referral_code
CREATE OR REPLACE FUNCTION public.resolve_referral_slug_details(p_slug text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_clean text;
  v_user record;
  v_wl record;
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

  -- 3. Fallback seguro em waitlist.referral_code (para fundadores recém-cadastrados pré-aprovação)
  IF NOT FOUND OR v_user.id IS NULL THEN
    SELECT w.id, w.user_id, w.nome, w.razao_social, w.referral_code
      INTO v_wl
    FROM public.waitlist w
    WHERE LOWER(TRIM(COALESCE(w.referral_code, ''))) = v_clean
    ORDER BY w.created_at_utc ASC
    LIMIT 1;

    IF FOUND AND v_wl.id IS NOT NULL THEN
      RETURN jsonb_build_object(
        'found', true,
        'allowed', true,
        'padrinho_id', v_wl.user_id,
        'canonical_slug', LOWER(TRIM(COALESCE(NULLIF(v_wl.referral_code, ''), v_clean))),
        'display_name', COALESCE(
          NULLIF(TRIM(COALESCE(v_wl.nome, '')), ''),
          NULLIF(TRIM(COALESCE(v_wl.razao_social, '')), ''),
          v_clean
        )
      );
    END IF;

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
$function$;

GRANT EXECUTE ON FUNCTION public.resolve_referral_slug_details(text) TO anon, authenticated;

-- 5) Vínculo operacional de Estabelecimento (Adegas / Pizzas) para membros em estabelecimento_memberships
CREATE OR REPLACE FUNCTION public.get_my_operational_establishment_provider(p_categoria text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_cat text := lower(trim(COALESCE(p_categoria, '')));
  v_rec record;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  IF v_cat NOT IN ('adegas', 'pizzas') THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  SELECT
    e.id AS estabelecimento_id,
    e.nome_fantasia,
    e.categoria_principal,
    e.owner_user_id,
    e.status,
    em.role AS member_role
  INTO v_rec
  FROM public.estabelecimento_memberships em
  JOIN public.estabelecimentos e ON e.id = em.estabelecimento_id
  WHERE em.user_id = v_uid
    AND em.ativo = true
    AND lower(COALESCE(e.categoria_principal, '')) = v_cat
    AND e.status IN ('active', 'pending')
  ORDER BY
    CASE em.role WHEN 'gestao' THEN 1 WHEN 'gerencia' THEN 2 WHEN 'colaborador' THEN 3 ELSE 4 END,
    e.created_at ASC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  RETURN jsonb_build_object(
    'found', true,
    'estabelecimento_id', v_rec.estabelecimento_id,
    'nome_fantasia', v_rec.nome_fantasia,
    'categoria_principal', v_rec.categoria_principal,
    'provider_user_id', COALESCE(v_rec.owner_user_id, v_uid),
    'member_role', v_rec.member_role
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_my_operational_establishment_provider(text) TO authenticated;

-- Helper RLS para permitir membros ativos de um estabelecimento operarem o prestador do owner_user_id
CREATE OR REPLACE FUNCTION public.is_establishment_operator_for_owner(p_owner_uid uuid, p_categoria text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    auth.uid() IS NOT NULL
    AND (
      auth.uid() = p_owner_uid
      OR EXISTS (
        SELECT 1
        FROM public.estabelecimento_memberships em
        JOIN public.estabelecimentos e ON e.id = em.estabelecimento_id
        WHERE em.user_id = auth.uid()
          AND em.ativo = true
          AND e.owner_user_id = p_owner_uid
          AND lower(COALESCE(e.categoria_principal, '')) = lower(COALESCE(p_categoria, ''))
          AND e.status IN ('active', 'pending')
      )
    );
$$;

GRANT EXECUTE ON FUNCTION public.is_establishment_operator_for_owner(uuid, text) TO authenticated;

-- Policies aditivas seguras (sem alterar policies existentes)
DROP POLICY IF EXISTS "estab_members_manage_prestador_adega" ON public.prestador_adega;
CREATE POLICY "estab_members_manage_prestador_adega"
  ON public.prestador_adega FOR ALL
  TO authenticated
  USING (public.is_establishment_operator_for_owner(user_id, 'adegas'))
  WITH CHECK (public.is_establishment_operator_for_owner(user_id, 'adegas'));

DROP POLICY IF EXISTS "estab_members_manage_adega_cardapio" ON public.prestador_adega_cardapio_config;
CREATE POLICY "estab_members_manage_adega_cardapio"
  ON public.prestador_adega_cardapio_config FOR ALL
  TO authenticated
  USING (public.is_establishment_operator_for_owner(prestador_id, 'adegas'))
  WITH CHECK (public.is_establishment_operator_for_owner(prestador_id, 'adegas'));

DROP POLICY IF EXISTS "estab_members_manage_adega_pedidos" ON public.adega_pedidos;
CREATE POLICY "estab_members_manage_adega_pedidos"
  ON public.adega_pedidos FOR ALL
  TO authenticated
  USING (public.is_establishment_operator_for_owner(prestador_id, 'adegas'))
  WITH CHECK (public.is_establishment_operator_for_owner(prestador_id, 'adegas'));

DROP POLICY IF EXISTS "estab_members_manage_prestador_pizza" ON public.prestador_pizza;
CREATE POLICY "estab_members_manage_prestador_pizza"
  ON public.prestador_pizza FOR ALL
  TO authenticated
  USING (public.is_establishment_operator_for_owner(user_id, 'pizzas'))
  WITH CHECK (public.is_establishment_operator_for_owner(user_id, 'pizzas'));

DROP POLICY IF EXISTS "estab_members_manage_pizza_cardapio" ON public.prestador_pizza_cardapio_config;
CREATE POLICY "estab_members_manage_pizza_cardapio"
  ON public.prestador_pizza_cardapio_config FOR ALL
  TO authenticated
  USING (public.is_establishment_operator_for_owner(prestador_id, 'pizzas'))
  WITH CHECK (public.is_establishment_operator_for_owner(prestador_id, 'pizzas'));

DROP POLICY IF EXISTS "estab_members_manage_pizza_pedidos" ON public.pizza_pedidos;
CREATE POLICY "estab_members_manage_pizza_pedidos"
  ON public.pizza_pedidos FOR ALL
  TO authenticated
  USING (public.is_establishment_operator_for_owner(prestador_id, 'pizzas'))
  WITH CHECK (public.is_establishment_operator_for_owner(prestador_id, 'pizzas'));

NOTIFY pgrst, 'reload schema';
