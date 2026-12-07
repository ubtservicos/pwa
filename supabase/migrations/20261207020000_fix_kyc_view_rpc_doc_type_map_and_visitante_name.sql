-- ============================================================================
-- Migration: 20261207020000_fix_kyc_view_rpc_doc_type_map_and_visitante_name.sql
-- Release:   v1.34.3-fix-kyc-dossier-rpc-doc-type-isolation-arte-link-and-prestador-home
-- Objetivo:
--   1. Restaurar public.can_view_provider_category_kyc(p_categoria text) para
--      visualização do dossiê KYC no Admin;
--   2. Adicionar public.profiles.kyc_docs_by_type (jsonb) com separação estrita
--      por tipo de documento (cnh ≠ rg ≠ passaporte ≠ rne) e backfill exato;
--   3. Sanear nomes placeholder ('Visitante', 'Usuário') em profiles e usuarios;
--   4. Atualizar get_my_canonical_prefill_data() e sync_my_canonical_profile_data(jsonb)
--      para suportar documents.by_type e rejeitar 'Visitante'.
-- ============================================================================

-- 1. Restaurar public.can_view_provider_category_kyc(p_categoria text)
CREATE OR REPLACE FUNCTION public.can_view_provider_category_kyc(p_categoria text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_norm_cat text;
BEGIN
  IF v_uid IS NULL THEN
    RETURN false;
  END IF;

  -- Admins globais (super_admin, admin, operator, etc.)
  IF public.is_admin() THEN
    RETURN true;
  END IF;

  -- Allowlist explícita de pré-lançamento / administração
  SELECT lower(trim(coalesce(email, ''))) INTO v_email
  FROM auth.users
  WHERE id = v_uid
  LIMIT 1;

  IF v_email = 'fepasantander@gmail.com' THEN
    RETURN true;
  END IF;

  -- Normaliza categoria com fallback seguro
  BEGIN
    v_norm_cat := public.normalize_association_categoria(p_categoria);
  EXCEPTION WHEN OTHERS THEN
    v_norm_cat := lower(trim(coalesce(p_categoria, '')));
  END;

  -- Membros de associação com permissão administrativa/visualização na categoria
  IF EXISTS (
    SELECT 1
    FROM public.association_memberships am
    JOIN public.associations a ON a.id = am.associacao_id
    WHERE am.user_id = v_uid
      AND am.is_active = true
      AND am.role IN ('gestao', 'gerencia', 'colaborador')
      AND lower(trim(coalesce(a.categoria, ''))) = v_norm_cat
  ) THEN
    RETURN true;
  END IF;

  -- Membros ativos (gestao/gerencia) de estabelecimento na categoria correspondente
  IF EXISTS (
    SELECT 1
    FROM public.estabelecimento_memberships em
    JOIN public.estabelecimentos e ON e.id = em.estabelecimento_id
    WHERE em.user_id = v_uid
      AND em.ativo = true
      AND em.role IN ('gestao', 'gerencia')
      AND lower(trim(coalesce(e.categoria_principal, ''))) = v_norm_cat
  ) THEN
    RETURN true;
  END IF;

  RETURN false;
END;
$$;

GRANT EXECUTE ON FUNCTION public.can_view_provider_category_kyc(text) TO authenticated;

-- 2. Helper: rejeita nomes placeholder ('Visitante', 'Usuário', '')
CREATE OR REPLACE FUNCTION public._clean_non_placeholder_name(p_raw text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_trim text := trim(coalesce(p_raw, ''));
  v_lower text := lower(v_trim);
BEGIN
  IF v_trim = '' OR v_lower IN ('visitante', 'usuario', 'usuário', 'usuario ubt', 'usuário ubt') THEN
    RETURN NULL;
  END IF;
  RETURN v_trim;
END;
$$;

-- 3. Saneamento idempotente de nomes 'Visitante' / placeholder em profiles e usuarios
WITH latest_wl AS (
  SELECT DISTINCT ON (COALESCE(w.user_id::text, lower(trim(w.email))))
    w.user_id,
    lower(trim(w.email)) AS wl_email,
    public._clean_non_placeholder_name(w.nome) AS wl_nome
  FROM public.waitlist w
  WHERE w.user_id IS NOT NULL OR nullif(trim(w.email), '') IS NOT NULL
  ORDER BY COALESCE(w.user_id::text, lower(trim(w.email))), w.updated_at DESC NULLS LAST, w.created_at DESC NULLS LAST
)
UPDATE public.profiles p
SET
  name = COALESCE(
    public._clean_non_placeholder_name(u.nome),
    public._clean_non_placeholder_name(au.raw_user_meta_data->>'full_name'),
    public._clean_non_placeholder_name(au.raw_user_meta_data->>'nome'),
    public._clean_non_placeholder_name(au.raw_user_meta_data->>'name'),
    wl.wl_nome,
    nullif(split_part(coalesce(au.email, p.email, ''), '@', 1), ''),
    p.name
  ),
  updated_at = now()
FROM auth.users au
LEFT JOIN public.usuarios u ON u.id = au.id
LEFT JOIN latest_wl wl ON wl.user_id = au.id OR (wl.user_id IS NULL AND wl.wl_email = lower(trim(au.email)))
WHERE p.id = au.id
  AND public._clean_non_placeholder_name(p.name) IS NULL;

WITH latest_wl AS (
  SELECT DISTINCT ON (COALESCE(w.user_id::text, lower(trim(w.email))))
    w.user_id,
    lower(trim(w.email)) AS wl_email,
    public._clean_non_placeholder_name(w.nome) AS wl_nome
  FROM public.waitlist w
  WHERE w.user_id IS NOT NULL OR nullif(trim(w.email), '') IS NOT NULL
  ORDER BY COALESCE(w.user_id::text, lower(trim(w.email))), w.updated_at DESC NULLS LAST, w.created_at DESC NULLS LAST
)
UPDATE public.usuarios u
SET
  nome = COALESCE(
    public._clean_non_placeholder_name(p.name),
    public._clean_non_placeholder_name(au.raw_user_meta_data->>'full_name'),
    public._clean_non_placeholder_name(au.raw_user_meta_data->>'nome'),
    public._clean_non_placeholder_name(au.raw_user_meta_data->>'name'),
    wl.wl_nome,
    nullif(split_part(coalesce(au.email, u.email, ''), '@', 1), ''),
    u.nome
  ),
  updated_at = now()
FROM auth.users au
LEFT JOIN public.profiles p ON p.id = au.id
LEFT JOIN latest_wl wl ON wl.user_id = au.id OR (wl.user_id IS NULL AND wl.wl_email = lower(trim(au.email)))
WHERE u.id = au.id
  AND public._clean_non_placeholder_name(u.nome) IS NULL;

-- 4. Separar documentos estritamente por tipo em public.profiles.kyc_docs_by_type
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS kyc_docs_by_type jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Helper para consolidar documentos segregados por tipo exato de um usuário
CREATE OR REPLACE FUNCTION public._build_user_kyc_docs_by_type(p_uid uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prof record;
  v_map jsonb := '{}'::jsonb;
  v_rec record;
  v_cnh_f text;
  v_cnh_v text;
  v_cnh_s text;
  v_t text;
  v_f text;
  v_v text;
  v_s text;
  v_existing jsonb;
BEGIN
  IF p_uid IS NULL THEN
    RETURN '{}'::jsonb;
  END IF;

  SELECT * INTO v_prof FROM public.profiles WHERE id = p_uid;
  IF FOUND AND v_prof.kyc_docs_by_type IS NOT NULL AND jsonb_typeof(v_prof.kyc_docs_by_type) = 'object' THEN
    v_map := v_prof.kyc_docs_by_type;
  END IF;

  -- A) CNH exclusivamente de profiles.cnh_*, prestador_mototaxi e prestador_carro
  SELECT
    COALESCE(nullif(trim(v_prof.cnh_frente_url), ''), nullif(trim(pm.cnh_frente_url), ''), nullif(trim(pc.cnh_frente_url), '')),
    COALESCE(nullif(trim(v_prof.cnh_verso_url), ''),  nullif(trim(pm.cnh_verso_url), ''),  nullif(trim(pc.cnh_verso_url), '')),
    COALESCE(nullif(trim(v_prof.cnh_selfie_url), ''), nullif(trim(pm.selfie_cnh_url), ''), nullif(trim(pm.selfie_url), ''), nullif(trim(pc.selfie_cnh_url), ''), nullif(trim(pc.selfie_url), ''))
  INTO v_cnh_f, v_cnh_v, v_cnh_s
  FROM (SELECT p_uid AS uid) base
  LEFT JOIN public.prestador_mototaxi pm ON pm.user_id = base.uid
  LEFT JOIN public.prestador_carro pc ON pc.user_id = base.uid;

  IF COALESCE(v_cnh_f, v_cnh_v, v_cnh_s) IS NOT NULL THEN
    v_existing := COALESCE(v_map->'cnh', '{}'::jsonb);
    v_map := jsonb_set(
      v_map,
      ARRAY['cnh'],
      jsonb_strip_nulls(jsonb_build_object(
        'frente_url', COALESCE(nullif(trim(v_existing->>'frente_url'), ''), v_cnh_f),
        'verso_url',  COALESCE(nullif(trim(v_existing->>'verso_url'), ''),  v_cnh_v),
        'selfie_url', COALESCE(nullif(trim(v_existing->>'selfie_url'), ''), v_cnh_s)
      )),
      true
    );
  END IF;

  -- B) Demais tabelas de prestador respeitando estritamente o doc_tipo salvo em cada linha
  FOR v_rec IN
    SELECT lower(trim(doc_tipo)) AS doc_tipo, doc_frente_url AS f, doc_verso_url AS v, selfie_doc_url AS s
    FROM public.prestador_adega WHERE user_id = p_uid
    UNION ALL
    SELECT lower(trim(doc_tipo)), doc_frente_url, doc_verso_url, selfie_doc_url
    FROM public.prestador_pizza WHERE user_id = p_uid
    UNION ALL
    SELECT lower(trim(doc_tipo)), COALESCE(nullif(trim(doc_frente_url),''), rg_cnh_frente_url), COALESCE(nullif(trim(doc_verso_url),''), rg_cnh_verso_url), COALESCE(nullif(trim(selfie_doc_url),''), selfie_url)
    FROM public.prestador_ambulante WHERE user_id = p_uid
    UNION ALL
    SELECT lower(trim(doc_tipo)), COALESCE(nullif(trim(doc_frente_url),''), rg_cnh_frente_url), COALESCE(nullif(trim(doc_verso_url),''), rg_cnh_verso_url), COALESCE(nullif(trim(selfie_doc_url),''), selfie_url)
    FROM public.diarista_perfis WHERE user_id = p_uid
    UNION ALL
    SELECT lower(trim(doc_tipo)), doc_frente_url, doc_verso_url, selfie_doc_url
    FROM public.arte_cultura_organizacoes WHERE user_id = p_uid
    UNION ALL
    SELECT lower(trim(doc_tipo)), doc_frente_url, doc_verso_url, selfie_doc_url
    FROM public.prestador_beleza WHERE user_id = p_uid
    UNION ALL
    SELECT lower(trim(doc_tipo)), doc_frente_url, doc_verso_url, selfie_doc_url
    FROM public.prestador_casa_reparos WHERE user_id = p_uid
    UNION ALL
    SELECT lower(trim(doc_tipo)), doc_frente_url, doc_verso_url, selfie_doc_url
    FROM public.prestador_esportes_bem_estar WHERE user_id = p_uid
    UNION ALL
    SELECT lower(trim(doc_tipo)), doc_frente_url, doc_verso_url, selfie_doc_url
    FROM public.prestador_pet WHERE user_id = p_uid
  LOOP
    v_t := coalesce(v_rec.doc_tipo, '');
    v_f := nullif(trim(coalesce(v_rec.f, '')), '');
    v_v := nullif(trim(coalesce(v_rec.v, '')), '');
    v_s := nullif(trim(coalesce(v_rec.s, '')), '');

    IF v_t IN ('rg', 'cnh', 'passaporte', 'rne') AND COALESCE(v_f, v_v, v_s) IS NOT NULL THEN
      -- Evita contaminar RG/Passaporte/RNE com espelho legado idêntico à CNH
      IF v_t <> 'cnh' AND v_cnh_f IS NOT NULL AND v_f = v_cnh_f AND (v_v IS NULL OR v_v = v_cnh_v) THEN
        CONTINUE;
      END IF;
      v_existing := COALESCE(v_map->v_t, '{}'::jsonb);
      v_map := jsonb_set(
        v_map,
        ARRAY[v_t],
        jsonb_strip_nulls(jsonb_build_object(
          'frente_url', COALESCE(nullif(trim(v_existing->>'frente_url'), ''), v_f),
          'verso_url',  COALESCE(nullif(trim(v_existing->>'verso_url'), ''),  v_v),
          'selfie_url', COALESCE(nullif(trim(v_existing->>'selfie_url'), ''), v_s)
        )),
        true
      );
    END IF;
  END LOOP;

  -- C) Fallback de profiles.doc_* somente quando doc_tipo é explícito e não é cópia da CNH em outro tipo
  IF FOUND THEN
    v_t := lower(trim(coalesce(v_prof.doc_tipo, '')));
    v_f := nullif(trim(coalesce(v_prof.doc_frente_url, '')), '');
    v_v := nullif(trim(coalesce(v_prof.doc_verso_url, '')), '');
    v_s := nullif(trim(coalesce(v_prof.selfie_doc_url, '')), '');
    IF v_t IN ('rg', 'cnh', 'passaporte', 'rne') AND COALESCE(v_f, v_v, v_s) IS NOT NULL THEN
      IF NOT (v_t <> 'cnh' AND v_cnh_f IS NOT NULL AND v_f = v_cnh_f) THEN
        v_existing := COALESCE(v_map->v_t, '{}'::jsonb);
        v_map := jsonb_set(
          v_map,
          ARRAY[v_t],
          jsonb_strip_nulls(jsonb_build_object(
            'frente_url', COALESCE(nullif(trim(v_existing->>'frente_url'), ''), v_f),
            'verso_url',  COALESCE(nullif(trim(v_existing->>'verso_url'), ''),  v_v),
            'selfie_url', COALESCE(nullif(trim(v_existing->>'selfie_url'), ''), v_s)
          )),
          true
        );
      END IF;
    END IF;
  END IF;

  RETURN v_map;
END;
$$;

-- Backfill exato de public.profiles.kyc_docs_by_type
UPDATE public.profiles p
SET
  kyc_docs_by_type = public._build_user_kyc_docs_by_type(p.id),
  updated_at = now();

-- 5. Atualizar public.get_my_canonical_prefill_data() com documents.by_type e filtro anti-'Visitante'
CREATE OR REPLACE FUNCTION public.get_my_canonical_prefill_data()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_auth record;
  v_prof record;
  v_usr record;
  v_wl record;
  v_moto record;
  v_carro record;
  v_amb record;
  v_diar record;
  v_adega record;
  v_pizza record;
  v_arte record;
  v_beleza record;
  v_casa record;
  v_esp record;
  v_pet record;
  v_estab record;
  v_sources text[] := ARRAY[]::text[];

  v_nome text;
  v_cpf text;
  v_dob text;
  v_email text;
  v_tel text;
  v_sexo text;
  v_pix text;
  v_pix_tipo text;

  v_by_type jsonb := '{}'::jsonb;
  v_cnh_obj jsonb := '{}'::jsonb;
  v_primary_obj jsonb := '{}'::jsonb;
  v_doc_tipo text;
  v_cnh_num text;
  v_ear_cnh boolean;

  v_cep text;
  v_rua text;
  v_numero text;
  v_complemento text;
  v_bairro text;
  v_cidade text;
  v_estado text;
  v_lat double precision;
  v_lng double precision;

  v_nome_fantasia text;
  v_razao_social text;
  v_cnpj text;
  v_cnpj_doc_url text;
  v_ie text;
  v_ie_doc_url text;
  v_alvara_url text;
  v_bairros_atendidos text[];
  v_horario text;
  v_gender_locked boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object(
      'authenticated', false,
      'user_id', NULL,
      'gender_locked_by_kyc', false,
      'personal', '{}'::jsonb,
      'documents', jsonb_build_object('by_type', '{}'::jsonb),
      'address', '{}'::jsonb,
      'business', '{}'::jsonb,
      'sources_found', '[]'::jsonb
    );
  END IF;

  SELECT id, email, raw_user_meta_data INTO v_auth FROM auth.users WHERE id = v_uid;
  IF FOUND THEN v_sources := array_append(v_sources, 'auth.users'); END IF;

  SELECT * INTO v_prof FROM public.profiles WHERE id = v_uid;
  IF FOUND THEN v_sources := array_append(v_sources, 'profiles'); END IF;

  SELECT * INTO v_usr FROM public.usuarios WHERE id = v_uid;
  IF FOUND THEN v_sources := array_append(v_sources, 'usuarios'); END IF;

  SELECT * INTO v_wl
  FROM public.waitlist w
  WHERE w.user_id = v_uid
     OR (v_auth.email IS NOT NULL AND lower(trim(w.email)) = lower(trim(v_auth.email)))
  ORDER BY (w.user_id = v_uid) DESC NULLS LAST, w.updated_at DESC NULLS LAST, w.created_at DESC NULLS LAST
  LIMIT 1;
  IF FOUND THEN v_sources := array_append(v_sources, 'waitlist'); END IF;

  SELECT * INTO v_moto FROM public.prestador_mototaxi WHERE user_id = v_uid LIMIT 1;
  IF FOUND THEN v_sources := array_append(v_sources, 'prestador_mototaxi'); END IF;

  SELECT * INTO v_carro FROM public.prestador_carro WHERE user_id = v_uid LIMIT 1;
  IF FOUND THEN v_sources := array_append(v_sources, 'prestador_carro'); END IF;

  SELECT * INTO v_amb FROM public.prestador_ambulante WHERE user_id = v_uid LIMIT 1;
  IF FOUND THEN v_sources := array_append(v_sources, 'prestador_ambulante'); END IF;

  SELECT * INTO v_diar FROM public.diarista_perfis WHERE user_id = v_uid LIMIT 1;
  IF FOUND THEN v_sources := array_append(v_sources, 'diarista_perfis'); END IF;

  SELECT * INTO v_adega FROM public.prestador_adega WHERE user_id = v_uid LIMIT 1;
  IF FOUND THEN v_sources := array_append(v_sources, 'prestador_adega'); END IF;

  SELECT * INTO v_pizza FROM public.prestador_pizza WHERE user_id = v_uid LIMIT 1;
  IF FOUND THEN v_sources := array_append(v_sources, 'prestador_pizza'); END IF;

  SELECT * INTO v_arte FROM public.arte_cultura_organizacoes WHERE user_id = v_uid LIMIT 1;
  IF FOUND THEN v_sources := array_append(v_sources, 'arte_cultura_organizacoes'); END IF;

  SELECT * INTO v_beleza FROM public.prestador_beleza WHERE user_id = v_uid LIMIT 1;
  IF FOUND THEN v_sources := array_append(v_sources, 'prestador_beleza'); END IF;

  SELECT * INTO v_casa FROM public.prestador_casa_reparos WHERE user_id = v_uid LIMIT 1;
  IF FOUND THEN v_sources := array_append(v_sources, 'prestador_casa_reparos'); END IF;

  SELECT * INTO v_esp FROM public.prestador_esportes_bem_estar WHERE user_id = v_uid LIMIT 1;
  IF FOUND THEN v_sources := array_append(v_sources, 'prestador_esportes_bem_estar'); END IF;

  SELECT * INTO v_pet FROM public.prestador_pet WHERE user_id = v_uid LIMIT 1;
  IF FOUND THEN v_sources := array_append(v_sources, 'prestador_pet'); END IF;

  SELECT e.* INTO v_estab
  FROM public.estabelecimentos e
  WHERE e.owner_user_id = v_uid
     OR EXISTS (
       SELECT 1
       FROM public.estabelecimento_memberships em
       WHERE em.estabelecimento_id = e.id
         AND em.user_id = v_uid
         AND em.ativo = true
         AND em.role = 'gestao'
     )
  ORDER BY (e.owner_user_id = v_uid) DESC, e.updated_at DESC NULLS LAST, e.created_at DESC NULLS LAST
  LIMIT 1;
  IF FOUND THEN v_sources := array_append(v_sources, 'estabelecimentos'); END IF;

  v_gender_locked :=
    coalesce(v_moto.kyc_status, '') = 'approved'
    OR coalesce(v_carro.kyc_status, '') = 'approved';

  -- PERSONAL (nunca retorna 'Visitante' ou placeholder)
  v_nome := COALESCE(
    public._clean_non_placeholder_name(v_prof.name),
    public._clean_non_placeholder_name(v_usr.nome),
    public._clean_non_placeholder_name(v_auth.raw_user_meta_data->>'full_name'),
    public._clean_non_placeholder_name(v_auth.raw_user_meta_data->>'nome'),
    public._clean_non_placeholder_name(v_auth.raw_user_meta_data->>'name'),
    public._clean_non_placeholder_name(v_wl.nome),
    public._clean_non_placeholder_name(v_diar.nome),
    public._clean_non_placeholder_name(v_estab.responsavel_legal_nome)
  );

  v_cpf := COALESCE(
    nullif(regexp_replace(coalesce(v_prof.cpf, ''), '\D', '', 'g'), ''),
    nullif(regexp_replace(coalesce(v_usr.cpf, ''), '\D', '', 'g'), ''),
    nullif(regexp_replace(coalesce(v_moto.cpf, ''), '\D', '', 'g'), ''),
    nullif(regexp_replace(coalesce(v_carro.cpf, ''), '\D', '', 'g'), ''),
    nullif(regexp_replace(coalesce(v_amb.cpf, ''), '\D', '', 'g'), ''),
    nullif(regexp_replace(coalesce(v_diar.cpf, ''), '\D', '', 'g'), ''),
    nullif(regexp_replace(coalesce(v_wl.cpf, ''), '\D', '', 'g'), ''),
    nullif(regexp_replace(coalesce(v_auth.raw_user_meta_data->>'cpf', ''), '\D', '', 'g'), ''),
    nullif(regexp_replace(coalesce(v_estab.responsavel_legal_cpf, ''), '\D', '', 'g'), '')
  );

  v_dob := CASE
    WHEN v_prof.data_nascimento IS NOT NULL THEN to_char(v_prof.data_nascimento, 'YYYY-MM-DD')
    WHEN nullif(trim(v_auth.raw_user_meta_data->>'data_nascimento'), '') ~ '^\d{4}-\d{2}-\d{2}'
      THEN left(trim(v_auth.raw_user_meta_data->>'data_nascimento'), 10)
    ELSE NULL
  END;

  v_email := COALESCE(
    nullif(trim(v_prof.email), ''),
    nullif(trim(v_auth.email), ''),
    nullif(trim(v_usr.email), ''),
    nullif(trim(v_wl.email), ''),
    nullif(trim(v_estab.responsavel_legal_email), '')
  );

  v_tel := COALESCE(
    nullif(trim(v_prof.phone), ''),
    nullif(trim(v_usr.telefone), ''),
    nullif(trim(v_wl.telefone), ''),
    nullif(trim(v_auth.raw_user_meta_data->>'telefone'), ''),
    nullif(trim(v_amb.telefone), ''),
    nullif(trim(v_diar.telefone), ''),
    nullif(trim(v_estab.responsavel_legal_telefone), ''),
    nullif(trim(v_estab.whatsapp), ''),
    nullif(trim(v_estab.telefone), '')
  );

  v_sexo := COALESCE(
    public._normalize_canonical_gender(v_prof.genero),
    public._normalize_canonical_gender(v_moto.gender),
    public._normalize_canonical_gender(v_carro.gender),
    public._normalize_canonical_gender(v_diar.gender),
    public._normalize_canonical_gender(v_diar.sexo),
    public._normalize_canonical_gender(v_auth.raw_user_meta_data->>'genero')
  );

  v_pix := COALESCE(
    nullif(trim(v_usr.chave_pix), ''),
    nullif(trim(v_prof.pix_key), ''),
    nullif(trim(v_arte.chave_pix_doacao), ''),
    nullif(trim(v_wl.chave_pix), ''),
    nullif(trim(v_amb.chave_pix), ''),
    nullif(trim(v_diar.chave_pix), '')
  );

  v_pix_tipo := COALESCE(
    nullif(trim(v_usr.tipo_chave_pix), ''),
    nullif(trim(v_wl.tipo_chave_pix), '')
  );

  -- DOCUMENTS (estritamente segregados por tipo em by_type)
  v_by_type := public._build_user_kyc_docs_by_type(v_uid);
  v_cnh_obj := COALESCE(v_by_type->'cnh', '{}'::jsonb);

  IF v_by_type ? 'cnh' THEN
    v_doc_tipo := 'cnh';
  ELSIF lower(trim(coalesce(v_prof.doc_tipo, ''))) IN ('rg', 'cnh', 'passaporte', 'rne')
        AND v_by_type ? lower(trim(v_prof.doc_tipo)) THEN
    v_doc_tipo := lower(trim(v_prof.doc_tipo));
  ELSIF v_by_type ? 'rg' THEN
    v_doc_tipo := 'rg';
  ELSIF v_by_type ? 'passaporte' THEN
    v_doc_tipo := 'passaporte';
  ELSIF v_by_type ? 'rne' THEN
    v_doc_tipo := 'rne';
  ELSE
    v_doc_tipo := NULL;
  END IF;

  v_primary_obj := CASE WHEN v_doc_tipo IS NOT NULL THEN COALESCE(v_by_type->v_doc_tipo, '{}'::jsonb) ELSE '{}'::jsonb END;
  v_cnh_num := COALESCE(nullif(trim(v_moto.cnh), ''), nullif(trim(v_carro.cnh), ''));
  v_ear_cnh := COALESCE(v_moto.ear_cnh, v_carro.ear_cnh, v_carro.possui_ear, false);

  -- ADDRESS
  v_cep := COALESCE(
    nullif(trim(v_prof.cep), ''),
    nullif(trim(v_adega.cep), ''),
    nullif(trim(v_pizza.cep), ''),
    nullif(trim(v_estab.cep), ''),
    nullif(trim(v_wl.cep_moradia), ''),
    nullif(trim(v_diar.endereco->>'cep'), '')
  );
  v_rua := COALESCE(
    nullif(trim(v_prof.rua), ''),
    nullif(trim(v_adega.rua), ''),
    nullif(trim(v_pizza.rua), ''),
    nullif(trim(v_estab.rua), ''),
    nullif(trim(v_diar.endereco->>'rua'), ''),
    nullif(trim(v_diar.endereco->>'logradouro'), '')
  );
  v_numero := COALESCE(
    nullif(trim(v_prof.numero), ''),
    nullif(trim(v_adega.numero), ''),
    nullif(trim(v_pizza.numero), ''),
    nullif(trim(v_estab.numero), ''),
    nullif(trim(v_diar.endereco->>'numero'), '')
  );
  v_complemento := COALESCE(
    nullif(trim(v_prof.complemento), ''),
    nullif(trim(v_estab.complemento), ''),
    nullif(trim(v_diar.endereco->>'complemento'), '')
  );
  v_bairro := COALESCE(
    nullif(trim(v_prof.bairro), ''),
    nullif(trim(v_prof.bairro_moradia), ''),
    nullif(trim(v_adega.bairro), ''),
    nullif(trim(v_pizza.bairro), ''),
    nullif(trim(v_estab.bairro), ''),
    nullif(trim(v_usr.bairro_moradia), ''),
    nullif(trim(v_usr.bairro_residencia), ''),
    nullif(trim(v_usr.bairro), ''),
    nullif(trim(v_wl.bairro_moradia), ''),
    nullif(trim(v_wl.bairro_residencia), ''),
    nullif(trim(v_wl.bairro), ''),
    nullif(trim(v_diar.endereco->>'bairro'), '')
  );
  v_cidade := COALESCE(
    nullif(trim(v_prof.cidade), ''),
    nullif(trim(v_adega.cidade), ''),
    nullif(trim(v_pizza.cidade), ''),
    nullif(trim(v_estab.cidade), ''),
    nullif(trim(v_arte.cidade), ''),
    nullif(trim(v_wl.cidade), ''),
    nullif(trim(v_diar.endereco->>'cidade'), '')
  );
  v_estado := COALESCE(
    nullif(trim(v_prof.estado), ''),
    nullif(trim(v_adega.estado), ''),
    nullif(trim(v_pizza.estado), ''),
    nullif(trim(v_estab.estado), ''),
    nullif(trim(v_diar.endereco->>'estado'), ''),
    nullif(trim(v_diar.endereco->>'uf'), '')
  );
  v_lat := COALESCE(v_prof.latitude, v_adega.latitude, v_pizza.latitude, v_estab.latitude, v_diar.lat);
  v_lng := COALESCE(v_prof.longitude, v_adega.longitude, v_pizza.longitude, v_estab.longitude, v_diar.lng);

  -- BUSINESS
  v_nome_fantasia := COALESCE(
    nullif(trim(v_estab.nome_fantasia), ''),
    nullif(trim(v_adega.nome_fantasia), ''),
    nullif(trim(v_pizza.nome_fantasia), ''),
    nullif(trim(v_arte.nome_evento_ou_entidade), ''),
    nullif(trim(v_usr.nome_fantasia), ''),
    nullif(trim(v_wl.nome_fantasia), '')
  );
  v_razao_social := COALESCE(
    nullif(trim(v_estab.razao_social), ''),
    nullif(trim(v_arte.razao_social), ''),
    nullif(trim(v_usr.razao_social), ''),
    nullif(trim(v_wl.razao_social), '')
  );
  v_cnpj := COALESCE(
    nullif(trim(v_estab.cnpj), ''),
    nullif(trim(v_adega.cnpj), ''),
    nullif(trim(v_pizza.cnpj), ''),
    nullif(trim(v_arte.cnpj_responsavel), ''),
    nullif(trim(v_usr.cnpj), ''),
    nullif(trim(v_wl.cnpj), '')
  );
  v_cnpj_doc_url := COALESCE(
    nullif(trim(v_adega.cnpj_doc_url), ''),
    nullif(trim(v_pizza.cnpj_doc_url), ''),
    nullif(trim(v_arte.cnpj_doc_url), '')
  );
  v_ie := COALESCE(
    nullif(trim(v_estab.inscricao_estadual), ''),
    nullif(trim(v_adega.inscricao_estadual), ''),
    nullif(trim(v_pizza.inscricao_estadual), '')
  );
  v_ie_doc_url := COALESCE(
    nullif(trim(v_adega.inscricao_estadual_doc_url), ''),
    nullif(trim(v_pizza.inscricao_estadual_doc_url), '')
  );
  v_alvara_url := COALESCE(
    nullif(trim(v_adega.alvara_funcionamento_url), ''),
    nullif(trim(v_pizza.alvara_funcionamento_url), ''),
    nullif(trim(v_amb.alvara_photo_url), '')
  );
  v_bairros_atendidos := COALESCE(
    CASE WHEN array_length(v_adega.bairros_atendidos, 1) > 0 THEN v_adega.bairros_atendidos END,
    CASE WHEN array_length(v_pizza.bairros_atendidos, 1) > 0 THEN v_pizza.bairros_atendidos END,
    CASE WHEN array_length(v_estab.bairros_atendidos, 1) > 0 THEN v_estab.bairros_atendidos END,
    ARRAY[]::text[]
  );
  v_horario := COALESCE(
    nullif(trim(v_adega.horario_funcionamento), ''),
    nullif(trim(v_pizza.horario_funcionamento), ''),
    nullif(trim(v_estab.horario_funcionamento), '')
  );

  RETURN jsonb_build_object(
    'authenticated', true,
    'user_id', v_uid,
    'gender_locked_by_kyc', v_gender_locked,
    'personal', jsonb_build_object(
      'nome_completo', v_nome,
      'cpf', v_cpf,
      'data_nascimento', v_dob,
      'email', v_email,
      'telefone', v_tel,
      'sexo', v_sexo,
      'chave_pix', v_pix,
      'tipo_chave_pix', v_pix_tipo
    ),
    'documents', jsonb_build_object(
      'doc_tipo', v_doc_tipo,
      'doc_frente_url', nullif(trim(v_primary_obj->>'frente_url'), ''),
      'doc_verso_url',  nullif(trim(v_primary_obj->>'verso_url'), ''),
      'selfie_doc_url', nullif(trim(v_primary_obj->>'selfie_url'), ''),
      'cnh_frente_url', nullif(trim(v_cnh_obj->>'frente_url'), ''),
      'cnh_verso_url',  nullif(trim(v_cnh_obj->>'verso_url'), ''),
      'cnh_selfie_url', nullif(trim(v_cnh_obj->>'selfie_url'), ''),
      'cnh_numero', v_cnh_num,
      'ear_cnh', v_ear_cnh,
      'by_type', v_by_type
    ),
    'address', jsonb_build_object(
      'cep', v_cep,
      'rua', v_rua,
      'numero', v_numero,
      'complemento', v_complemento,
      'bairro', v_bairro,
      'cidade', v_cidade,
      'estado', v_estado,
      'latitude', v_lat,
      'longitude', v_lng
    ),
    'business', jsonb_build_object(
      'nome_fantasia', v_nome_fantasia,
      'razao_social', v_razao_social,
      'cnpj', v_cnpj,
      'cnpj_doc_url', v_cnpj_doc_url,
      'inscricao_estadual', v_ie,
      'inscricao_estadual_doc_url', v_ie_doc_url,
      'alvara_funcionamento_url', v_alvara_url,
      'bairros_atendidos', to_jsonb(coalesce(v_bairros_atendidos, ARRAY[]::text[])),
      'horario_funcionamento', v_horario,
      'titular_pix_doacao', nullif(trim(v_arte.titular_pix_doacao), ''),
      'chave_pix_doacao', nullif(trim(v_arte.chave_pix_doacao), '')
    ),
    'sources_found', to_jsonb(v_sources)
  );
END;
$$;

-- 6. Atualizar public.sync_my_canonical_profile_data(p_data jsonb):
--    - Rejeita 'Visitante' / placeholders
--    - Grava documentos exclusivamente na chave kyc_docs_by_type[doc_tipo]
CREATE OR REPLACE FUNCTION public.sync_my_canonical_profile_data(p_data jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_payload jsonb := coalesce(p_data, '{}'::jsonb);
  v_gender_locked boolean := false;

  v_nome text;
  v_cpf text;
  v_dob date;
  v_dob_raw text;
  v_email text;
  v_tel text;
  v_sexo text;

  v_cep text;
  v_rua text;
  v_numero text;
  v_complemento text;
  v_bairro text;
  v_cidade text;
  v_estado text;
  v_lat double precision;
  v_lng double precision;

  v_doc_tipo text;
  v_doc_frente text;
  v_doc_verso text;
  v_selfie_doc text;
  v_cnh_frente text;
  v_cnh_verso text;
  v_cnh_selfie text;
  v_existing_map jsonb := '{}'::jsonb;
  v_type_bucket jsonb := '{}'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória para sincronizar perfil' USING ERRCODE = '42501';
  END IF;

  SELECT (
    EXISTS (SELECT 1 FROM public.prestador_mototaxi WHERE user_id = v_uid AND kyc_status = 'approved')
    OR EXISTS (SELECT 1 FROM public.prestador_carro WHERE user_id = v_uid AND kyc_status = 'approved')
  ) INTO v_gender_locked;

  -- Nunca aceita gravar 'Visitante' ou placeholders
  v_nome := public._clean_non_placeholder_name(COALESCE(v_payload->>'nome_completo', v_payload->>'name', v_payload->>'nome'));
  v_cpf := nullif(regexp_replace(COALESCE(v_payload->>'cpf', ''), '\D', '', 'g'), '');
  v_dob_raw := nullif(trim(COALESCE(v_payload->>'data_nascimento', '')), '');
  IF v_dob_raw ~ '^\d{4}-\d{2}-\d{2}' THEN
    v_dob := left(v_dob_raw, 10)::date;
  END IF;
  v_email := nullif(lower(trim(COALESCE(v_payload->>'email', ''))), '');
  v_tel := nullif(trim(COALESCE(v_payload->>'telefone', v_payload->>'phone')), '');
  v_sexo := public._normalize_canonical_gender(COALESCE(v_payload->>'sexo', v_payload->>'genero'));

  v_cep := nullif(trim(COALESCE(v_payload->>'cep', '')), '');
  v_rua := nullif(trim(COALESCE(v_payload->>'rua', v_payload->>'logradouro')), '');
  v_numero := nullif(trim(COALESCE(v_payload->>'numero', '')), '');
  v_complemento := nullif(trim(COALESCE(v_payload->>'complemento', '')), '');
  v_bairro := nullif(trim(COALESCE(v_payload->>'bairro', v_payload->>'bairro_moradia')), '');
  v_cidade := nullif(trim(COALESCE(v_payload->>'cidade', '')), '');
  v_estado := nullif(upper(trim(COALESCE(v_payload->>'estado', v_payload->>'uf'))), '');

  BEGIN
    IF v_payload ? 'latitude' AND nullif(trim(v_payload->>'latitude'), '') IS NOT NULL THEN
      v_lat := (v_payload->>'latitude')::double precision;
    END IF;
    IF v_payload ? 'longitude' AND nullif(trim(v_payload->>'longitude'), '') IS NOT NULL THEN
      v_lng := (v_payload->>'longitude')::double precision;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    v_lat := NULL;
    v_lng := NULL;
  END;

  v_doc_tipo := nullif(lower(trim(COALESCE(v_payload->>'doc_tipo', ''))), '');
  IF v_doc_tipo IS NOT NULL AND v_doc_tipo NOT IN ('rg', 'cnh', 'passaporte', 'rne') THEN
    v_doc_tipo := NULL;
  END IF;
  v_doc_frente := nullif(trim(COALESCE(v_payload->>'doc_frente_url', '')), '');
  v_doc_verso  := nullif(trim(COALESCE(v_payload->>'doc_verso_url', '')), '');
  v_selfie_doc := nullif(trim(COALESCE(v_payload->>'selfie_doc_url', '')), '');
  v_cnh_frente := nullif(trim(COALESCE(v_payload->>'cnh_frente_url', '')), '');
  v_cnh_verso  := nullif(trim(COALESCE(v_payload->>'cnh_verso_url', '')), '');
  v_cnh_selfie := nullif(trim(COALESCE(v_payload->>'cnh_selfie_url', '')), '');

  -- Carrega mapa atual por tipo (sem misturar tipos diferentes)
  SELECT COALESCE(kyc_docs_by_type, '{}'::jsonb) INTO v_existing_map
  FROM public.profiles
  WHERE id = v_uid;
  IF v_existing_map IS NULL OR jsonb_typeof(v_existing_map) <> 'object' THEN
    v_existing_map := '{}'::jsonb;
  END IF;

  -- Atualiza chave CNH exclusivamente se veio CNH explícita ou doc_tipo='cnh'
  IF COALESCE(v_cnh_frente, v_cnh_verso, v_cnh_selfie) IS NOT NULL
     OR (v_doc_tipo = 'cnh' AND COALESCE(v_doc_frente, v_doc_verso, v_selfie_doc) IS NOT NULL) THEN
    v_cnh_frente := COALESCE(v_cnh_frente, CASE WHEN v_doc_tipo = 'cnh' THEN v_doc_frente END);
    v_cnh_verso  := COALESCE(v_cnh_verso,  CASE WHEN v_doc_tipo = 'cnh' THEN v_doc_verso END);
    v_cnh_selfie := COALESCE(v_cnh_selfie, CASE WHEN v_doc_tipo = 'cnh' THEN v_selfie_doc END);

    v_type_bucket := COALESCE(v_existing_map->'cnh', '{}'::jsonb);
    v_existing_map := jsonb_set(
      v_existing_map,
      ARRAY['cnh'],
      jsonb_strip_nulls(jsonb_build_object(
        'frente_url', COALESCE(v_cnh_frente, nullif(trim(v_type_bucket->>'frente_url'), '')),
        'verso_url',  COALESCE(v_cnh_verso,  nullif(trim(v_type_bucket->>'verso_url'), '')),
        'selfie_url', COALESCE(v_cnh_selfie, nullif(trim(v_type_bucket->>'selfie_url'), ''))
      )),
      true
    );
  END IF;

  -- Atualiza chave específica para rg / passaporte / rne estritamente isolada
  IF v_doc_tipo IN ('rg', 'passaporte', 'rne') AND COALESCE(v_doc_frente, v_doc_verso, v_selfie_doc) IS NOT NULL THEN
    v_type_bucket := COALESCE(v_existing_map->v_doc_tipo, '{}'::jsonb);
    v_existing_map := jsonb_set(
      v_existing_map,
      ARRAY[v_doc_tipo],
      jsonb_strip_nulls(jsonb_build_object(
        'frente_url', COALESCE(v_doc_frente, nullif(trim(v_type_bucket->>'frente_url'), '')),
        'verso_url',  COALESCE(v_doc_verso,  nullif(trim(v_type_bucket->>'verso_url'), '')),
        'selfie_url', COALESCE(v_selfie_doc, nullif(trim(v_type_bucket->>'selfie_url'), ''))
      )),
      true
    );
  END IF;

  UPDATE public.profiles
  SET
    name            = COALESCE(v_nome, public._clean_non_placeholder_name(name), name),
    cpf             = COALESCE(v_cpf, cpf),
    data_nascimento = COALESCE(v_dob, data_nascimento),
    email           = COALESCE(v_email, email),
    phone           = COALESCE(v_tel, phone),
    genero          = CASE
                        WHEN v_gender_locked THEN genero
                        ELSE COALESCE(v_sexo, genero)
                      END,
    cep             = COALESCE(v_cep, cep),
    rua             = COALESCE(v_rua, rua),
    numero          = COALESCE(v_numero, numero),
    complemento     = COALESCE(v_complemento, complemento),
    bairro          = COALESCE(v_bairro, bairro),
    bairro_moradia  = COALESCE(v_bairro, bairro_moradia),
    cidade          = COALESCE(v_cidade, cidade),
    estado          = COALESCE(v_estado, estado),
    latitude        = COALESCE(v_lat, latitude),
    longitude       = COALESCE(v_lng, longitude),
    doc_tipo        = COALESCE(v_doc_tipo, doc_tipo),
    doc_frente_url  = COALESCE(v_doc_frente, doc_frente_url),
    doc_verso_url   = COALESCE(v_doc_verso, doc_verso_url),
    selfie_doc_url  = COALESCE(v_selfie_doc, selfie_doc_url),
    cnh_frente_url  = COALESCE(v_cnh_frente, cnh_frente_url),
    cnh_verso_url   = COALESCE(v_cnh_verso, cnh_verso_url),
    cnh_selfie_url  = COALESCE(v_cnh_selfie, cnh_selfie_url),
    kyc_docs_by_type = v_existing_map,
    kyc_docs_updated_at = CASE
      WHEN COALESCE(v_doc_frente, v_doc_verso, v_selfie_doc, v_cnh_frente, v_cnh_verso, v_cnh_selfie) IS NOT NULL THEN now()
      ELSE kyc_docs_updated_at
    END,
    updated_at      = now()
  WHERE id = v_uid;

  IF NOT FOUND THEN
    INSERT INTO public.profiles (
      id, name, cpf, data_nascimento, email, phone, genero,
      cep, rua, numero, complemento, bairro, bairro_moradia, cidade, estado, latitude, longitude,
      doc_tipo, doc_frente_url, doc_verso_url, selfie_doc_url,
      cnh_frente_url, cnh_verso_url, cnh_selfie_url,
      kyc_docs_by_type, kyc_docs_updated_at, updated_at
    )
    VALUES (
      v_uid,
      COALESCE(
        v_nome,
        (SELECT COALESCE(
          public._clean_non_placeholder_name(raw_user_meta_data->>'full_name'),
          public._clean_non_placeholder_name(raw_user_meta_data->>'nome'),
          nullif(split_part(email, '@', 1), '')
        ) FROM auth.users WHERE id = v_uid),
        'Usuário'
      ),
      v_cpf,
      v_dob,
      v_email,
      v_tel,
      CASE WHEN v_gender_locked THEN NULL ELSE v_sexo END,
      v_cep,
      v_rua,
      v_numero,
      v_complemento,
      v_bairro,
      v_bairro,
      v_cidade,
      v_estado,
      v_lat,
      v_lng,
      v_doc_tipo,
      v_doc_frente,
      v_doc_verso,
      v_selfie_doc,
      v_cnh_frente,
      v_cnh_verso,
      v_cnh_selfie,
      v_existing_map,
      CASE WHEN COALESCE(v_doc_frente, v_doc_verso, v_selfie_doc, v_cnh_frente, v_cnh_verso, v_cnh_selfie) IS NOT NULL THEN now() ELSE NULL END,
      now()
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;

  UPDATE public.usuarios
  SET
    nome           = COALESCE(v_nome, public._clean_non_placeholder_name(nome), nome),
    cpf            = COALESCE(v_cpf, cpf),
    telefone       = COALESCE(v_tel, telefone),
    email          = COALESCE(v_email, email),
    bairro         = COALESCE(v_bairro, bairro),
    bairro_moradia = COALESCE(v_bairro, bairro_moradia),
    updated_at     = now()
  WHERE id = v_uid;

  RETURN jsonb_build_object(
    'ok', true,
    'user_id', v_uid,
    'gender_locked_by_kyc', v_gender_locked,
    'kyc_docs_by_type', v_existing_map
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_my_canonical_prefill_data() TO authenticated;
GRANT EXECUTE ON FUNCTION public.sync_my_canonical_profile_data(jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
