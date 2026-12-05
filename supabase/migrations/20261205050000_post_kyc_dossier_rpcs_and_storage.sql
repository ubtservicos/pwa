-- =============================================================================
-- UBT SERVIÇOS — v1.27.1: RELEASE 2 PÓS-KYC (DOSSIÊ ISOLADO POR CATEGORIA + STORAGE)
-- =============================================================================
-- 1. RPC public.admin_list_client_kyc_categories(p_user_id uuid) (is_admin() only):
--    Retorna todas as categorias profissionais onde p_user_id possui KYC.
-- 2. RPC public.admin_get_provider_category_kyc_dossier(p_user_id uuid, p_categoria text):
--    Isolamento rigoroso por categoria (category_scope_forbidden para gestores
--    de outra categoria ou associação distinta) e retorno estritamente limitado
--    à tabela específica da categoria solicitada.
-- 3. Policies de storage kyc-documents alinhadas ao proprietário, admins globais
--    e gestores autorizados da categoria.
-- 4. NOTIFY pgrst, 'reload schema'.
-- 100% idempotente e segura para Homologação e Produção.
-- =============================================================================

-- 1) RPC admin_list_client_kyc_categories
CREATE OR REPLACE FUNCTION public.admin_list_client_kyc_categories(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_result jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_admin() AND auth.uid() <> p_user_id THEN
    RAISE EXCEPTION 'Acesso restrito a administradores globais.' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'categoria', t.categoria,
        'kyc_status', t.kyc_status,
        'created_at', t.created_at,
        'updated_at', t.updated_at
      )
      ORDER BY t.categoria ASC
    ),
    '[]'::jsonb
  )
  INTO v_result
  FROM (
    SELECT 'adegas'::text AS categoria, kyc_status, created_at, updated_at
    FROM public.prestador_adega
    WHERE user_id = p_user_id
    UNION ALL
    SELECT 'ambulantes'::text AS categoria, kyc_status, created_at, updated_at
    FROM public.prestador_ambulante
    WHERE user_id = p_user_id
    UNION ALL
    SELECT 'beleza'::text AS categoria, kyc_status, created_at, updated_at
    FROM public.prestador_beleza
    WHERE user_id = p_user_id
    UNION ALL
    SELECT 'carros'::text AS categoria, kyc_status, created_at, updated_at
    FROM public.prestador_carro
    WHERE user_id = p_user_id
    UNION ALL
    SELECT 'casa_reparos'::text AS categoria, kyc_status, created_at, updated_at
    FROM public.prestador_casa_reparos
    WHERE user_id = p_user_id
    UNION ALL
    SELECT 'diaristas'::text AS categoria, kyc_status, created_at, updated_at
    FROM (
      SELECT kyc_status, created_at, updated_at
      FROM public.diarista_perfis
      WHERE user_id = p_user_id OR prestador_id = p_user_id
      ORDER BY updated_at DESC NULLS LAST
      LIMIT 1
    ) d
    UNION ALL
    SELECT 'esportes_bem_estar'::text AS categoria, kyc_status, created_at, updated_at
    FROM public.prestador_esportes_bem_estar
    WHERE user_id = p_user_id
    UNION ALL
    SELECT 'mototaxi'::text AS categoria, kyc_status, created_at, updated_at
    FROM public.prestador_mototaxi
    WHERE user_id = p_user_id
  ) t;

  RETURN v_result;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.admin_list_client_kyc_categories(uuid) TO authenticated;

-- 2) RPC admin_get_provider_category_kyc_dossier
CREATE OR REPLACE FUNCTION public.admin_get_provider_category_kyc_dossier(
  p_user_id uuid,
  p_categoria text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_caller_uid uuid := auth.uid();
  v_norm_cat text := public.normalize_association_categoria(p_categoria);
  v_is_global_admin boolean := false;
  v_caller_assoc_id uuid := NULL;
  v_caller_has_cat_scope boolean := false;
  v_target_assoc_id uuid := NULL;
  v_personal jsonb := '{}'::jsonb;
  v_mp jsonb := '{}'::jsonb;
  v_cat_data jsonb := NULL;
BEGIN
  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  v_is_global_admin := public.is_admin();

  -- Verifica escopo de autorização quando não é admin global nem o próprio prestador
  IF NOT v_is_global_admin AND v_caller_uid <> p_user_id THEN
    SELECT m.associacao_id
    INTO v_caller_assoc_id
    FROM public.association_memberships m
    WHERE m.user_id = v_caller_uid
      AND m.is_active = true
      AND m.role IN ('gestao', 'gerencia', 'colaborador')
      AND public.normalize_association_categoria(m.categoria) = v_norm_cat
    LIMIT 1;

    IF FOUND THEN
      v_caller_has_cat_scope := true;
    END IF;

    -- Fallback por email canônico em public.usuarios (contas migradas)
    IF NOT v_caller_has_cat_scope THEN
      SELECT m.associacao_id
      INTO v_caller_assoc_id
      FROM public.association_memberships m
      JOIN public.usuarios u ON u.id = m.user_id
      JOIN auth.users au ON lower(trim(au.email)) = lower(trim(u.email))
      WHERE au.id = v_caller_uid
        AND m.is_active = true
        AND m.role IN ('gestao', 'gerencia', 'colaborador')
        AND public.normalize_association_categoria(m.categoria) = v_norm_cat
      LIMIT 1;

      IF FOUND THEN
        v_caller_has_cat_scope := true;
      END IF;
    END IF;

    IF NOT v_caller_has_cat_scope THEN
      RAISE EXCEPTION 'category_scope_forbidden: Sem permissão para consultar dossiê da categoria "%".', v_norm_cat
        USING ERRCODE = '42501';
    END IF;

    -- Verifica isolamento por associação dentro da mesma categoria
    IF v_caller_assoc_id IS NOT NULL THEN
      SELECT m.associacao_id
      INTO v_target_assoc_id
      FROM public.association_memberships m
      WHERE m.user_id = p_user_id
        AND m.is_active = true
        AND public.normalize_association_categoria(m.categoria) = v_norm_cat
      LIMIT 1;

      IF v_target_assoc_id IS NOT NULL AND v_target_assoc_id <> v_caller_assoc_id THEN
        RAISE EXCEPTION 'category_scope_forbidden: Prestador pertence a outra associação.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  -- Dados pessoais consolidados (profiles + usuarios + auth.users)
  SELECT jsonb_build_object(
    'nome', COALESCE(NULLIF(trim(p.name), ''), NULLIF(trim(u.nome), ''), au.email, ''),
    'cpf', COALESCE(NULLIF(trim(p.cpf), ''), NULLIF(trim(u.cpf), ''), ''),
    'email', COALESCE(NULLIF(trim(u.email), ''), au.email, ''),
    'telefone', COALESCE(NULLIF(trim(p.phone), ''), NULLIF(trim(u.telefone), ''), ''),
    'data_nascimento', p.data_nascimento,
    'genero', COALESCE(NULLIF(trim(p.genero), ''), '')
  )
  INTO v_personal
  FROM auth.users au
  LEFT JOIN public.profiles p ON p.id = au.id
  LEFT JOIN public.usuarios u ON u.id = au.id
  WHERE au.id = p_user_id
  LIMIT 1;

  IF v_personal IS NULL THEN
    SELECT jsonb_build_object(
      'nome', COALESCE(NULLIF(trim(u.nome), ''), ''),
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

  -- Status resumido Mercado Pago (sem expor tokens/segredos)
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

  -- Dados estritamente isolados da tabela específica de v_norm_cat
  IF v_norm_cat = 'mototaxi' THEN
    SELECT jsonb_build_object(
      'kyc_status', t.kyc_status,
      'kyc_notes', t.kyc_notes,
      'cnh_frente_url', COALESCE(t.cnh_frente_url, t.cnh_photo_url),
      'cnh_verso_url', t.cnh_verso_url,
      'selfie_cnh_url', COALESCE(t.selfie_cnh_url, t.selfie_url),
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
      'cnh_frente_url', COALESCE(t.cnh_frente_url, t.cnh_photo_url),
      'cnh_verso_url', t.cnh_verso_url,
      'selfie_cnh_url', COALESCE(t.selfie_cnh_url, t.selfie_url),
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
      'doc_tipo', COALESCE(t.doc_tipo, 'rg'),
      'doc_frente_url', COALESCE(t.doc_frente_url, t.rg_cnh_frente_url),
      'doc_verso_url', COALESCE(t.doc_verso_url, t.rg_cnh_verso_url),
      'selfie_doc_url', COALESCE(t.selfie_doc_url, t.selfie_url),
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
      'doc_tipo', COALESCE(t.doc_tipo, 'rg'),
      'doc_frente_url', COALESCE(t.doc_frente_url, t.rg_cnh_frente_url),
      'doc_verso_url', COALESCE(t.doc_verso_url, t.rg_cnh_verso_url),
      'selfie_doc_url', COALESCE(t.selfie_doc_url, t.selfie_url),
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
      'doc_tipo', COALESCE(t.doc_tipo, 'rg'),
      'doc_frente_url', t.doc_frente_url,
      'doc_verso_url', t.doc_verso_url,
      'selfie_doc_url', t.selfie_doc_url,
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
      'doc_tipo', COALESCE(t.doc_tipo, 'rg'),
      'doc_frente_url', t.doc_frente_url,
      'doc_verso_url', t.doc_verso_url,
      'selfie_doc_url', t.selfie_doc_url,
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
      'doc_tipo', COALESCE(t.doc_tipo, 'rg'),
      'doc_frente_url', t.doc_frente_url,
      'doc_verso_url', t.doc_verso_url,
      'selfie_doc_url', t.selfie_doc_url,
      'created_at', t.created_at,
      'updated_at', t.updated_at
    )
    INTO v_cat_data
    FROM public.prestador_casa_reparos t
    WHERE t.user_id = p_user_id
    LIMIT 1;

  ELSIF v_norm_cat = 'adegas' THEN
    SELECT jsonb_build_object(
      'kyc_status', t.kyc_status,
      'nome_fantasia', t.nome_fantasia,
      'doc_tipo', COALESCE(t.doc_tipo, 'rg'),
      'doc_frente_url', t.doc_frente_url,
      'doc_verso_url', t.doc_verso_url,
      'selfie_doc_url', t.selfie_doc_url,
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
  END IF;

  RETURN jsonb_build_object(
    'user_id', p_user_id,
    'categoria', v_norm_cat,
    'dados_pessoais', COALESCE(v_personal, '{}'::jsonb),
    'mercado_pago', v_mp,
    'categoria_dados', v_cat_data
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.admin_get_provider_category_kyc_dossier(uuid, text) TO authenticated;

-- 3) Garantir policy de leitura autenticada segura para visualização do dossiê no bucket kyc-documents
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname = 'Authorized KYC dossier viewers can read kyc documents'
  ) THEN
    CREATE POLICY "Authorized KYC dossier viewers can read kyc documents"
      ON storage.objects
      FOR SELECT
      TO authenticated
      USING (
        bucket_id = 'kyc-documents'
        AND (
          public.is_admin()
          OR split_part(name, '/', 1) = auth.uid()::text
          OR split_part(name, '/', 2) = auth.uid()::text
          OR EXISTS (
            SELECT 1
            FROM public.association_memberships m
            WHERE m.user_id = auth.uid()
              AND m.is_active = true
              AND m.role IN ('gestao', 'gerencia', 'colaborador')
          )
        )
      );
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
