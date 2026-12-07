-- ============================================================================
-- Migration: 20261207030000_oop_unified_kyc_docs_resolution.sql
-- Release:   v1.34.4-oop-canonical-kyc-docs-remove-legacy-gear-and-arte-cultura-solo-kyc
-- Objetivo:
--   1. Backfill reverso seguro (OOP): propagar documentos pessoais de
--      public.profiles.kyc_docs_by_type (objeto Usuario = SSOT) para colunas
--      nulas das tabelas de categoria (prestador_mototaxi, prestador_carro,
--      prestador_ambulante, diarista_perfis, prestador_adega, prestador_pizza,
--      arte_cultura_organizacoes, beleza, casa_reparos, esportes, pet);
--   2. Resolução OOP unificada em public.admin_get_provider_category_kyc_dossier:
--      COALESCE(tabela_categoria.<col>, profiles.kyc_docs_by_type->doc_tipo->><col>)
--      garantindo paridade 100% entre App (Config) e Admin (/admin/clientes/:id).
-- ============================================================================

-- 1. Backfill reverso seguro: Mototáxi (herda exclusivamente kyc_docs_by_type->'cnh')
UPDATE public.prestador_mototaxi t
SET
  cnh_frente_url = COALESCE(nullif(trim(t.cnh_frente_url), ''), nullif(trim(t.cnh_photo_url), ''), nullif(trim(p.kyc_docs_by_type->'cnh'->>'frente_url'), ''), nullif(trim(p.cnh_frente_url), '')),
  cnh_photo_url  = COALESCE(nullif(trim(t.cnh_photo_url), ''),  nullif(trim(t.cnh_frente_url), ''), nullif(trim(p.kyc_docs_by_type->'cnh'->>'frente_url'), ''), nullif(trim(p.cnh_frente_url), '')),
  cnh_verso_url  = COALESCE(nullif(trim(t.cnh_verso_url), ''),  nullif(trim(p.kyc_docs_by_type->'cnh'->>'verso_url'), ''),  nullif(trim(p.cnh_verso_url), '')),
  selfie_cnh_url = COALESCE(nullif(trim(t.selfie_cnh_url), ''), nullif(trim(t.selfie_url), ''),     nullif(trim(p.kyc_docs_by_type->'cnh'->>'selfie_url'), ''), nullif(trim(p.cnh_selfie_url), '')),
  selfie_url     = COALESCE(nullif(trim(t.selfie_url), ''),     nullif(trim(t.selfie_cnh_url), ''), nullif(trim(p.kyc_docs_by_type->'cnh'->>'selfie_url'), ''), nullif(trim(p.cnh_selfie_url), '')),
  updated_at     = now()
FROM public.profiles p
WHERE p.id = t.user_id
  AND (
    nullif(trim(t.cnh_frente_url), '') IS NULL
    OR nullif(trim(t.cnh_verso_url), '') IS NULL
    OR nullif(trim(t.selfie_cnh_url), '') IS NULL
  )
  AND (
    nullif(trim(p.kyc_docs_by_type->'cnh'->>'frente_url'), '') IS NOT NULL
    OR nullif(trim(p.cnh_frente_url), '') IS NOT NULL
    OR nullif(trim(p.kyc_docs_by_type->'cnh'->>'verso_url'), '') IS NOT NULL
    OR nullif(trim(p.cnh_verso_url), '') IS NOT NULL
    OR nullif(trim(p.kyc_docs_by_type->'cnh'->>'selfie_url'), '') IS NOT NULL
    OR nullif(trim(p.cnh_selfie_url), '') IS NOT NULL
  );

-- 2. Backfill reverso seguro: Carros (herda exclusivamente kyc_docs_by_type->'cnh')
UPDATE public.prestador_carro t
SET
  cnh_frente_url = COALESCE(nullif(trim(t.cnh_frente_url), ''), nullif(trim(t.cnh_photo_url), ''), nullif(trim(p.kyc_docs_by_type->'cnh'->>'frente_url'), ''), nullif(trim(p.cnh_frente_url), '')),
  cnh_photo_url  = COALESCE(nullif(trim(t.cnh_photo_url), ''),  nullif(trim(t.cnh_frente_url), ''), nullif(trim(p.kyc_docs_by_type->'cnh'->>'frente_url'), ''), nullif(trim(p.cnh_frente_url), '')),
  cnh_verso_url  = COALESCE(nullif(trim(t.cnh_verso_url), ''),  nullif(trim(p.kyc_docs_by_type->'cnh'->>'verso_url'), ''),  nullif(trim(p.cnh_verso_url), '')),
  selfie_cnh_url = COALESCE(nullif(trim(t.selfie_cnh_url), ''), nullif(trim(t.selfie_url), ''),     nullif(trim(p.kyc_docs_by_type->'cnh'->>'selfie_url'), ''), nullif(trim(p.cnh_selfie_url), '')),
  selfie_url     = COALESCE(nullif(trim(t.selfie_url), ''),     nullif(trim(t.selfie_cnh_url), ''), nullif(trim(p.kyc_docs_by_type->'cnh'->>'selfie_url'), ''), nullif(trim(p.cnh_selfie_url), '')),
  updated_at     = now()
FROM public.profiles p
WHERE p.id = t.user_id
  AND (
    nullif(trim(t.cnh_frente_url), '') IS NULL
    OR nullif(trim(t.cnh_verso_url), '') IS NULL
    OR nullif(trim(t.selfie_cnh_url), '') IS NULL
  )
  AND (
    nullif(trim(p.kyc_docs_by_type->'cnh'->>'frente_url'), '') IS NOT NULL
    OR nullif(trim(p.cnh_frente_url), '') IS NOT NULL
    OR nullif(trim(p.kyc_docs_by_type->'cnh'->>'verso_url'), '') IS NOT NULL
    OR nullif(trim(p.cnh_verso_url), '') IS NOT NULL
    OR nullif(trim(p.kyc_docs_by_type->'cnh'->>'selfie_url'), '') IS NOT NULL
    OR nullif(trim(p.cnh_selfie_url), '') IS NOT NULL
  );

-- 3. Backfill reverso seguro nas demais tabelas de prestador (respeitando lower(doc_tipo) exato)
UPDATE public.prestador_ambulante t
SET
  doc_frente_url    = COALESCE(nullif(trim(t.doc_frente_url), ''), nullif(trim(t.rg_cnh_frente_url), ''), nullif(trim(p.kyc_docs_by_type->lower(trim(t.doc_tipo))->>'frente_url'), '')),
  rg_cnh_frente_url = COALESCE(nullif(trim(t.rg_cnh_frente_url), ''), nullif(trim(t.doc_frente_url), ''), nullif(trim(p.kyc_docs_by_type->lower(trim(t.doc_tipo))->>'frente_url'), '')),
  doc_verso_url     = COALESCE(nullif(trim(t.doc_verso_url), ''),  nullif(trim(t.rg_cnh_verso_url), ''),  nullif(trim(p.kyc_docs_by_type->lower(trim(t.doc_tipo))->>'verso_url'), '')),
  rg_cnh_verso_url  = COALESCE(nullif(trim(t.rg_cnh_verso_url), ''),  nullif(trim(t.doc_verso_url), ''),  nullif(trim(p.kyc_docs_by_type->lower(trim(t.doc_tipo))->>'verso_url'), '')),
  selfie_doc_url    = COALESCE(nullif(trim(t.selfie_doc_url), ''), nullif(trim(t.selfie_url), ''),        nullif(trim(p.kyc_docs_by_type->lower(trim(t.doc_tipo))->>'selfie_url'), '')),
  selfie_url        = COALESCE(nullif(trim(t.selfie_url), ''),     nullif(trim(t.selfie_doc_url), ''),    nullif(trim(p.kyc_docs_by_type->lower(trim(t.doc_tipo))->>'selfie_url'), '')),
  updated_at        = now()
FROM public.profiles p
WHERE p.id = t.user_id
  AND lower(trim(coalesce(t.doc_tipo, ''))) IN ('rg', 'cnh', 'passaporte', 'rne')
  AND p.kyc_docs_by_type ? lower(trim(t.doc_tipo))
  AND (nullif(trim(t.doc_frente_url), '') IS NULL OR nullif(trim(t.doc_verso_url), '') IS NULL OR nullif(trim(t.selfie_doc_url), '') IS NULL);

UPDATE public.diarista_perfis t
SET
  doc_frente_url    = COALESCE(nullif(trim(t.doc_frente_url), ''), nullif(trim(t.rg_cnh_frente_url), ''), nullif(trim(p.kyc_docs_by_type->lower(trim(t.doc_tipo))->>'frente_url'), '')),
  rg_cnh_frente_url = COALESCE(nullif(trim(t.rg_cnh_frente_url), ''), nullif(trim(t.doc_frente_url), ''), nullif(trim(p.kyc_docs_by_type->lower(trim(t.doc_tipo))->>'frente_url'), '')),
  doc_verso_url     = COALESCE(nullif(trim(t.doc_verso_url), ''),  nullif(trim(t.rg_cnh_verso_url), ''),  nullif(trim(p.kyc_docs_by_type->lower(trim(t.doc_tipo))->>'verso_url'), '')),
  rg_cnh_verso_url  = COALESCE(nullif(trim(t.rg_cnh_verso_url), ''),  nullif(trim(t.doc_verso_url), ''),  nullif(trim(p.kyc_docs_by_type->lower(trim(t.doc_tipo))->>'verso_url'), '')),
  selfie_doc_url    = COALESCE(nullif(trim(t.selfie_doc_url), ''), nullif(trim(t.selfie_url), ''),        nullif(trim(p.kyc_docs_by_type->lower(trim(t.doc_tipo))->>'selfie_url'), '')),
  selfie_url        = COALESCE(nullif(trim(t.selfie_url), ''),     nullif(trim(t.selfie_doc_url), ''),    nullif(trim(p.kyc_docs_by_type->lower(trim(t.doc_tipo))->>'selfie_url'), '')),
  updated_at        = now()
FROM public.profiles p
WHERE p.id = t.user_id
  AND lower(trim(coalesce(t.doc_tipo, ''))) IN ('rg', 'cnh', 'passaporte', 'rne')
  AND p.kyc_docs_by_type ? lower(trim(t.doc_tipo))
  AND (nullif(trim(t.doc_frente_url), '') IS NULL OR nullif(trim(t.doc_verso_url), '') IS NULL OR nullif(trim(t.selfie_doc_url), '') IS NULL);

DO $$
DECLARE
  v_tbl text;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'prestador_adega',
    'prestador_pizza',
    'arte_cultura_organizacoes',
    'prestador_beleza',
    'prestador_casa_reparos',
    'prestador_esportes_bem_estar',
    'prestador_pet'
  ]
  LOOP
    EXECUTE format($sql$
      UPDATE public.%I t
      SET
        doc_frente_url = COALESCE(nullif(trim(t.doc_frente_url), ''), nullif(trim(p.kyc_docs_by_type->lower(trim(t.doc_tipo))->>'frente_url'), '')),
        doc_verso_url  = COALESCE(nullif(trim(t.doc_verso_url), ''),  nullif(trim(p.kyc_docs_by_type->lower(trim(t.doc_tipo))->>'verso_url'), '')),
        selfie_doc_url = COALESCE(nullif(trim(t.selfie_doc_url), ''), nullif(trim(p.kyc_docs_by_type->lower(trim(t.doc_tipo))->>'selfie_url'), '')),
        updated_at     = now()
      FROM public.profiles p
      WHERE p.id = t.user_id
        AND lower(trim(coalesce(t.doc_tipo, ''))) IN ('rg', 'cnh', 'passaporte', 'rne')
        AND p.kyc_docs_by_type ? lower(trim(t.doc_tipo))
        AND (nullif(trim(t.doc_frente_url), '') IS NULL OR nullif(trim(t.doc_verso_url), '') IS NULL OR nullif(trim(t.selfie_doc_url), '') IS NULL)
    $sql$, v_tbl);
  END LOOP;
END $$;

-- 4. Resolução OOP unificada em public.admin_get_provider_category_kyc_dossier(uuid, text)
CREATE OR REPLACE FUNCTION public.admin_get_provider_category_kyc_dossier(p_user_id uuid, p_categoria text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_norm_cat text := public.normalize_association_categoria(p_categoria);
  v_personal jsonb;
  v_mp jsonb;
  v_cat_data jsonb := NULL;
  v_user_docs_by_type jsonb := '{}'::jsonb;
  v_cnh_bucket jsonb := '{}'::jsonb;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  IF v_caller <> p_user_id AND NOT public.can_view_provider_category_kyc(v_norm_cat) THEN
    RAISE EXCEPTION 'forbidden_kyc_dossier_access';
  END IF;

  -- Fonte única OOP de documentos pessoais do objeto Usuario (public.profiles.kyc_docs_by_type)
  v_user_docs_by_type := public._build_user_kyc_docs_by_type(p_user_id);
  v_cnh_bucket := COALESCE(v_user_docs_by_type->'cnh', '{}'::jsonb);

  SELECT jsonb_build_object(
    'nome', COALESCE(
      public._clean_non_placeholder_name(p.name),
      public._clean_non_placeholder_name(u.nome),
      public._clean_non_placeholder_name(au.raw_user_meta_data->>'full_name'),
      public._clean_non_placeholder_name(au.raw_user_meta_data->>'nome'),
      public._clean_non_placeholder_name(au.raw_user_meta_data->>'name'),
      ''
    ),
    'cpf', COALESCE(NULLIF(trim(p.cpf), ''), NULLIF(trim(u.cpf), ''), ''),
    'email', COALESCE(NULLIF(trim(p.email), ''), NULLIF(trim(u.email), ''), NULLIF(trim(au.email), ''), ''),
    'telefone', COALESCE(NULLIF(trim(p.phone), ''), NULLIF(trim(u.telefone), ''), ''),
    'data_nascimento', p.data_nascimento,
    'genero', COALESCE(p.genero, '')
  )
  INTO v_personal
  FROM auth.users au
  LEFT JOIN public.profiles p ON p.id = au.id
  LEFT JOIN public.usuarios u ON u.id = au.id
  WHERE au.id = p_user_id
  LIMIT 1;

  IF v_personal IS NULL THEN
    SELECT jsonb_build_object(
      'nome', COALESCE(public._clean_non_placeholder_name(u.nome), ''),
      'cpf', COALESCE(NULLIF(trim(u.cpf), ''), ''),
      'email', COALESCE(NULLIF(trim(u.email), ''), ''),
      'telefone', COALESCE(NULLIF(trim(u.telefone), ''), ''),
      'data_nascimento', NULL,
      'genero', ''
    )
    INTO v_personal
    FROM public.usuarios u
    WHERE u.id = p_user_id
    LIMIT 1;
  END IF;

  SELECT jsonb_build_object(
    'connected', true,
    'status', ma.status,
    'ambiente', ma.ambiente,
    'connected_at', ma.connected_at,
    'mercado_pago_user_id', ma.mercado_pago_user_id
  )
  INTO v_mp
  FROM public.marketplace_accounts ma
  WHERE ma.user_id = p_user_id
    AND ma.status = 'CONNECTED'
  ORDER BY ma.connected_at DESC NULLS LAST
  LIMIT 1;

  IF v_mp IS NULL THEN
    v_mp := jsonb_build_object(
      'connected', false,
      'status', 'DISCONNECTED',
      'ambiente', NULL,
      'connected_at', NULL,
      'mercado_pago_user_id', NULL
    );
  END IF;

  IF v_norm_cat = 'mototaxi' THEN
    SELECT jsonb_build_object(
      'kyc_status', t.kyc_status,
      'kyc_notes', t.kyc_notes,
      'cnh_frente_url', COALESCE(NULLIF(trim(t.cnh_frente_url), ''), NULLIF(trim(t.cnh_photo_url), ''), NULLIF(trim(v_cnh_bucket->>'frente_url'), '')),
      'cnh_verso_url',  COALESCE(NULLIF(trim(t.cnh_verso_url), ''),  NULLIF(trim(v_cnh_bucket->>'verso_url'), '')),
      'selfie_cnh_url', COALESCE(NULLIF(trim(t.selfie_cnh_url), ''), NULLIF(trim(t.selfie_url), ''), NULLIF(trim(v_cnh_bucket->>'selfie_url'), '')),
      'crlv_url', t.crlv_url,
      'foto_veiculo_placa_url', COALESCE(t.foto_veiculo_placa_url, t.moto_photo_url),
      'placa', COALESCE(t.placa, t.plate),
      'marca_modelo', COALESCE(t.marca_modelo, t.brand_model),
      'cor', t.cor,
      'subtipo_veiculo', t.subtipo_veiculo,
      'ear_cnh', COALESCE(t.ear_cnh, false),
      'created_at', t.created_at,
      'updated_at', t.updated_at
    )
    INTO v_cat_data
    FROM public.prestador_mototaxi t
    WHERE t.user_id = p_user_id
    LIMIT 1;

  ELSIF v_norm_cat = 'carros' THEN
    SELECT jsonb_build_object(
      'kyc_status', t.kyc_status,
      'kyc_notes', t.kyc_notes,
      'cnh_frente_url', COALESCE(NULLIF(trim(t.cnh_frente_url), ''), NULLIF(trim(t.cnh_photo_url), ''), NULLIF(trim(v_cnh_bucket->>'frente_url'), '')),
      'cnh_verso_url',  COALESCE(NULLIF(trim(t.cnh_verso_url), ''),  NULLIF(trim(v_cnh_bucket->>'verso_url'), '')),
      'selfie_cnh_url', COALESCE(NULLIF(trim(t.selfie_cnh_url), ''), NULLIF(trim(t.selfie_url), ''), NULLIF(trim(v_cnh_bucket->>'selfie_url'), '')),
      'crlv_url', t.crlv_url,
      'foto_veiculo_placa_url', COALESCE(t.foto_veiculo_placa_url, t.carro_photo_url),
      'placa', COALESCE(t.placa, t.plate),
      'marca_modelo', COALESCE(t.marca_modelo, t.brand_model),
      'cor', t.cor,
      'qtd_portas', COALESCE(t.qtd_portas, t.portas),
      'subtipo_veiculo', COALESCE(t.subtipo_veiculo, t.vehicle_subtype),
      'ar_condicionado', COALESCE(t.ar_condicionado, false),
      'ear_cnh', COALESCE(t.ear_cnh, t.possui_ear, false),
      'created_at', t.created_at,
      'updated_at', t.updated_at
    )
    INTO v_cat_data
    FROM public.prestador_carro t
    WHERE t.user_id = p_user_id
    LIMIT 1;

  ELSIF v_norm_cat = 'ambulantes' THEN
    SELECT jsonb_build_object(
      'kyc_status', t.kyc_status,
      'kyc_notes', t.kyc_notes,
      'nome_comercial', t.nome_comercial,
      'doc_tipo', COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'),
      'doc_frente_url', COALESCE(NULLIF(trim(t.doc_frente_url), ''), NULLIF(trim(t.rg_cnh_frente_url), ''), NULLIF(trim(v_user_docs_by_type->lower(COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'))->>'frente_url'), '')),
      'doc_verso_url',  COALESCE(NULLIF(trim(t.doc_verso_url), ''),  NULLIF(trim(t.rg_cnh_verso_url), ''),  NULLIF(trim(v_user_docs_by_type->lower(COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'))->>'verso_url'), '')),
      'selfie_doc_url', COALESCE(NULLIF(trim(t.selfie_doc_url), ''), NULLIF(trim(t.selfie_url), ''),        NULLIF(trim(v_user_docs_by_type->lower(COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'))->>'selfie_url'), '')),
      'aceita_entrega', COALESCE(t.aceita_entrega, 'entrega' = ANY(COALESCE(t.modalidades, ARRAY[]::text[]))),
      'aceita_retirada', COALESCE(t.aceita_retirada, 'retirada' = ANY(COALESCE(t.modalidades, ARRAY[]::text[]))),
      'taxa_entrega', COALESCE(t.taxa_entrega, t.delivery_fee, 0),
      'praia_atuacao', COALESCE(t.praia_atuacao, t.praia_referencia),
      'praia_outra', t.praia_outra,
      'tipo_estrutura', t.tipo_estrutura,
      'tipo_estrutura_outro', t.tipo_estrutura_outro,
      'created_at', t.created_at,
      'updated_at', t.updated_at
    )
    INTO v_cat_data
    FROM public.prestador_ambulante t
    WHERE t.user_id = p_user_id
    LIMIT 1;

  ELSIF v_norm_cat = 'diaristas' THEN
    SELECT jsonb_build_object(
      'kyc_status', t.kyc_status,
      'kyc_notes', t.kyc_notes,
      'doc_tipo', COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'),
      'doc_frente_url', COALESCE(NULLIF(trim(t.doc_frente_url), ''), NULLIF(trim(t.rg_cnh_frente_url), ''), NULLIF(trim(v_user_docs_by_type->lower(COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'))->>'frente_url'), '')),
      'doc_verso_url',  COALESCE(NULLIF(trim(t.doc_verso_url), ''),  NULLIF(trim(t.rg_cnh_verso_url), ''),  NULLIF(trim(v_user_docs_by_type->lower(COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'))->>'verso_url'), '')),
      'selfie_doc_url', COALESCE(NULLIF(trim(t.selfie_doc_url), ''), NULLIF(trim(t.selfie_url), ''),        NULLIF(trim(v_user_docs_by_type->lower(COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'))->>'selfie_url'), '')),
      'comprovante_residencia_url', t.comprovante_residencia_url,
      'created_at', t.created_at,
      'updated_at', t.updated_at
    )
    INTO v_cat_data
    FROM public.diarista_perfis t
    WHERE t.user_id = p_user_id OR t.prestador_id = p_user_id
    ORDER BY t.updated_at DESC NULLS LAST
    LIMIT 1;

  ELSIF v_norm_cat = 'beleza' THEN
    SELECT jsonb_build_object(
      'kyc_status', t.kyc_status,
      'nome_fantasia', t.nome_fantasia,
      'doc_tipo', COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'),
      'doc_frente_url', COALESCE(NULLIF(trim(t.doc_frente_url), ''), NULLIF(trim(v_user_docs_by_type->lower(COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'))->>'frente_url'), '')),
      'doc_verso_url',  COALESCE(NULLIF(trim(t.doc_verso_url), ''),  NULLIF(trim(v_user_docs_by_type->lower(COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'))->>'verso_url'), '')),
      'selfie_doc_url', COALESCE(NULLIF(trim(t.selfie_doc_url), ''), NULLIF(trim(v_user_docs_by_type->lower(COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'))->>'selfie_url'), '')),
      'created_at', t.created_at,
      'updated_at', t.updated_at
    )
    INTO v_cat_data
    FROM public.prestador_beleza t
    WHERE t.user_id = p_user_id
    LIMIT 1;

  ELSIF v_norm_cat = 'esportes_bem_estar' THEN
    SELECT jsonb_build_object(
      'kyc_status', t.kyc_status,
      'nome_fantasia', t.nome_fantasia,
      'doc_tipo', COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'),
      'doc_frente_url', COALESCE(NULLIF(trim(t.doc_frente_url), ''), NULLIF(trim(v_user_docs_by_type->lower(COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'))->>'frente_url'), '')),
      'doc_verso_url',  COALESCE(NULLIF(trim(t.doc_verso_url), ''),  NULLIF(trim(v_user_docs_by_type->lower(COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'))->>'verso_url'), '')),
      'selfie_doc_url', COALESCE(NULLIF(trim(t.selfie_doc_url), ''), NULLIF(trim(v_user_docs_by_type->lower(COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'))->>'selfie_url'), '')),
      'created_at', t.created_at,
      'updated_at', t.updated_at
    )
    INTO v_cat_data
    FROM public.prestador_esportes_bem_estar t
    WHERE t.user_id = p_user_id
    LIMIT 1;

  ELSIF v_norm_cat = 'casa_reparos' THEN
    SELECT jsonb_build_object(
      'kyc_status', t.kyc_status,
      'nome_fantasia', t.nome_fantasia,
      'doc_tipo', COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'),
      'doc_frente_url', COALESCE(NULLIF(trim(t.doc_frente_url), ''), NULLIF(trim(v_user_docs_by_type->lower(COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'))->>'frente_url'), '')),
      'doc_verso_url',  COALESCE(NULLIF(trim(t.doc_verso_url), ''),  NULLIF(trim(v_user_docs_by_type->lower(COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'))->>'verso_url'), '')),
      'selfie_doc_url', COALESCE(NULLIF(trim(t.selfie_doc_url), ''), NULLIF(trim(v_user_docs_by_type->lower(COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'))->>'selfie_url'), '')),
      'created_at', t.created_at,
      'updated_at', t.updated_at
    )
    INTO v_cat_data
    FROM public.prestador_casa_reparos t
    WHERE t.user_id = p_user_id
    LIMIT 1;

  ELSIF v_norm_cat = 'pets' THEN
    SELECT jsonb_build_object(
      'kyc_status', t.kyc_status,
      'nome_fantasia', t.nome_fantasia,
      'doc_tipo', COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'),
      'doc_frente_url', COALESCE(NULLIF(trim(t.doc_frente_url), ''), NULLIF(trim(v_user_docs_by_type->lower(COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'))->>'frente_url'), '')),
      'doc_verso_url',  COALESCE(NULLIF(trim(t.doc_verso_url), ''),  NULLIF(trim(v_user_docs_by_type->lower(COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'))->>'verso_url'), '')),
      'selfie_doc_url', COALESCE(NULLIF(trim(t.selfie_doc_url), ''), NULLIF(trim(v_user_docs_by_type->lower(COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'))->>'selfie_url'), '')),
      'created_at', t.created_at,
      'updated_at', t.updated_at
    )
    INTO v_cat_data
    FROM public.prestador_pet t
    WHERE t.user_id = p_user_id
    LIMIT 1;

  ELSIF v_norm_cat = 'arte_cultura' THEN
    SELECT jsonb_build_object(
      'kyc_status', t.kyc_status,
      'nome_evento_ou_entidade', t.nome_evento_ou_entidade,
      'tipo_atuacao', t.tipo_atuacao,
      'segmento_cultural', t.segmento_cultural,
      'descricao', t.descricao,
      'link_rede_social', t.link_rede_social,
      'cnpj_responsavel', t.cnpj_responsavel,
      'razao_social', t.razao_social,
      'chave_pix_doacao', t.chave_pix_doacao,
      'titular_pix_doacao', t.titular_pix_doacao,
      'declaracao_veracidade_aceita', COALESCE(t.declaracao_veracidade_aceita, false),
      'declaracao_veracidade_em', t.declaracao_veracidade_em,
      'doc_tipo', COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'),
      'doc_frente_url', COALESCE(NULLIF(trim(t.doc_frente_url), ''), NULLIF(trim(v_user_docs_by_type->lower(COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'))->>'frente_url'), '')),
      'doc_verso_url',  COALESCE(NULLIF(trim(t.doc_verso_url), ''),  NULLIF(trim(v_user_docs_by_type->lower(COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'))->>'verso_url'), '')),
      'selfie_doc_url', COALESCE(NULLIF(trim(t.selfie_doc_url), ''), NULLIF(trim(v_user_docs_by_type->lower(COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'))->>'selfie_url'), '')),
      'cnpj_doc_url', t.cnpj_doc_url,
      'created_at', t.created_at,
      'updated_at', t.updated_at
    )
    INTO v_cat_data
    FROM public.arte_cultura_organizacoes t
    WHERE t.user_id = p_user_id
    LIMIT 1;

  ELSIF v_norm_cat = 'adegas' THEN
    SELECT jsonb_build_object(
      'kyc_status', t.kyc_status,
      'nome_fantasia', t.nome_fantasia,
      'doc_tipo', COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'),
      'doc_frente_url', COALESCE(NULLIF(trim(t.doc_frente_url), ''), NULLIF(trim(v_user_docs_by_type->lower(COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'))->>'frente_url'), '')),
      'doc_verso_url',  COALESCE(NULLIF(trim(t.doc_verso_url), ''),  NULLIF(trim(v_user_docs_by_type->lower(COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'))->>'verso_url'), '')),
      'selfie_doc_url', COALESCE(NULLIF(trim(t.selfie_doc_url), ''), NULLIF(trim(v_user_docs_by_type->lower(COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'))->>'selfie_url'), '')),
      'cep', t.cep,
      'rua', t.rua,
      'numero', t.numero,
      'bairro', t.bairro,
      'cidade', t.cidade,
      'estado', t.estado,
      'cnpj', t.cnpj,
      'cnpj_doc_url', t.cnpj_doc_url,
      'inscricao_estadual', t.inscricao_estadual,
      'inscricao_estadual_doc_url', t.inscricao_estadual_doc_url,
      'alvara_funcionamento_url', t.alvara_funcionamento_url,
      'bairros_atendidos', COALESCE(t.bairros_atendidos, ARRAY[]::text[]),
      'possui_veiculo_entrega', COALESCE(t.possui_veiculo_entrega, false),
      'veiculos_entrega', COALESCE(t.veiculos_entrega, ARRAY[]::text[]),
      'created_at', t.created_at,
      'updated_at', t.updated_at
    )
    INTO v_cat_data
    FROM public.prestador_adega t
    WHERE t.user_id = p_user_id
    LIMIT 1;

  ELSIF v_norm_cat = 'pizzas' THEN
    SELECT jsonb_build_object(
      'kyc_status', t.kyc_status,
      'nome_fantasia', t.nome_fantasia,
      'doc_tipo', COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'),
      'doc_frente_url', COALESCE(NULLIF(trim(t.doc_frente_url), ''), NULLIF(trim(v_user_docs_by_type->lower(COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'))->>'frente_url'), '')),
      'doc_verso_url',  COALESCE(NULLIF(trim(t.doc_verso_url), ''),  NULLIF(trim(v_user_docs_by_type->lower(COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'))->>'verso_url'), '')),
      'selfie_doc_url', COALESCE(NULLIF(trim(t.selfie_doc_url), ''), NULLIF(trim(v_user_docs_by_type->lower(COALESCE(NULLIF(trim(t.doc_tipo), ''), 'rg'))->>'selfie_url'), '')),
      'cep', t.cep,
      'rua', t.rua,
      'numero', t.numero,
      'bairro', t.bairro,
      'cidade', t.cidade,
      'estado', t.estado,
      'cnpj', t.cnpj,
      'cnpj_doc_url', t.cnpj_doc_url,
      'inscricao_estadual', t.inscricao_estadual,
      'inscricao_estadual_doc_url', t.inscricao_estadual_doc_url,
      'alvara_funcionamento_url', t.alvara_funcionamento_url,
      'bairros_atendidos', COALESCE(t.bairros_atendidos, ARRAY[]::text[]),
      'possui_veiculo_entrega', COALESCE(t.possui_veiculo_entrega, false),
      'veiculos_entrega', COALESCE(t.veiculos_entrega, ARRAY[]::text[]),
      'permite_meio_a_meio', COALESCE(t.permite_meio_a_meio, true),
      'tamanhos_ativos', COALESCE(t.tamanhos_ativos, ARRAY['broto','media','grande','familia']::text[]),
      'tempo_medio_preparo_min', COALESCE(t.tempo_medio_preparo_min, 40),
      'created_at', t.created_at,
      'updated_at', t.updated_at
    )
    INTO v_cat_data
    FROM public.prestador_pizza t
    WHERE t.user_id = p_user_id
    LIMIT 1;
  END IF;

  RETURN jsonb_build_object(
    'user_id', p_user_id,
    'categoria', v_norm_cat,
    'dados_pessoais', COALESCE(v_personal, '{}'::jsonb),
    'mercado_pago', v_mp,
    'kyc_docs_by_type', v_user_docs_by_type,
    'categoria_dados', v_cat_data
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_get_provider_category_kyc_dossier(uuid, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
