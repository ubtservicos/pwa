-- =============================================================================
-- UBT SERVIÇOS — v1.31.0: ARTE & CULTURA — CADASTRO LEVE ANTIFRAUDE, EVENTOS & DENÚNCIAS
-- =============================================================================
-- 1. Evolui public.arte_cultura_organizacoes (CNPJ opcional + tipo_atuacao,
--    segmento_cultural, link_rede_social, titular_pix_doacao e declaração de veracidade).
-- 2. Cria public.arte_cultura_eventos com trava antifraude RLS exigindo
--    kyc_status = 'approved' na organização vinculada para publicar/editar/excluir.
-- 3. Cria public.arte_cultura_denuncias para denúncia comunitária antifraude.
-- 4. Cria RPC pública segura public.list_published_arte_cultura_eventos() (sem expor docs KYC)
--    e atualiza admin_get_provider_category_kyc_dossier() com os novos campos.
-- 5. NOTIFY pgrst, 'reload schema'.
-- =============================================================================

-- 1) Evolução leve e antifraude de public.arte_cultura_organizacoes
ALTER TABLE public.arte_cultura_organizacoes
  ALTER COLUMN cnpj_responsavel DROP NOT NULL;

ALTER TABLE public.arte_cultura_organizacoes
  ADD COLUMN IF NOT EXISTS tipo_atuacao text NOT NULL DEFAULT 'coletivo';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'arte_cultura_organizacoes_tipo_atuacao_check'
      AND conrelid = 'public.arte_cultura_organizacoes'::regclass
  ) THEN
    ALTER TABLE public.arte_cultura_organizacoes
      ADD CONSTRAINT arte_cultura_organizacoes_tipo_atuacao_check
      CHECK (tipo_atuacao IN ('artista_solo', 'coletivo', 'entidade_cnpj'));
  END IF;
END $$;

ALTER TABLE public.arte_cultura_organizacoes
  ADD COLUMN IF NOT EXISTS segmento_cultural text NOT NULL DEFAULT 'capoeira_cultura_popular';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'arte_cultura_organizacoes_segmento_cultural_check'
      AND conrelid = 'public.arte_cultura_organizacoes'::regclass
  ) THEN
    ALTER TABLE public.arte_cultura_organizacoes
      ADD CONSTRAINT arte_cultura_organizacoes_segmento_cultural_check
      CHECK (
        segmento_cultural IN (
          'musica',
          'teatro',
          'danca',
          'circo',
          'artes_visuais',
          'literatura',
          'capoeira_cultura_popular',
          'audiovisual',
          'artesanato',
          'outro'
        )
      );
  END IF;
END $$;

ALTER TABLE public.arte_cultura_organizacoes
  ADD COLUMN IF NOT EXISTS link_rede_social text,
  ADD COLUMN IF NOT EXISTS titular_pix_doacao text,
  ADD COLUMN IF NOT EXISTS declaracao_veracidade_aceita boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS declaracao_veracidade_em timestamptz;

-- 2) Helpers SECURITY DEFINER para verificação antifraude de KYC aprovado sem expor docs privados
CREATE OR REPLACE FUNCTION public.is_approved_arte_cultura_org_public(p_org_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.arte_cultura_organizacoes o
    WHERE o.id = p_org_id
      AND o.kyc_status = 'approved'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_own_approved_arte_cultura_org(p_org_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.arte_cultura_organizacoes o
    WHERE o.id = p_org_id
      AND o.user_id = p_user_id
      AND o.kyc_status = 'approved'
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_approved_arte_cultura_org_public(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_own_approved_arte_cultura_org(uuid, uuid) TO authenticated;

-- 3) Tabela de Eventos Culturais (public.arte_cultura_eventos)
CREATE TABLE IF NOT EXISTS public.arte_cultura_eventos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizacao_id uuid NOT NULL REFERENCES public.arte_cultura_organizacoes(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  titulo text NOT NULL,
  segmento_cultural text NOT NULL,
  descricao text NOT NULL,
  capa_url text,
  data_inicio timestamptz NOT NULL,
  data_fim timestamptz,
  local_nome text NOT NULL,
  endereco text NOT NULL,
  bairro text,
  cidade text NOT NULL DEFAULT 'Ubatuba',
  latitude double precision,
  longitude double precision,
  entrada_tipo text NOT NULL DEFAULT 'gratuita' CHECK (entrada_tipo IN ('gratuita', 'chapeu_colaborativo', 'ingresso_local')),
  info_entrada text,
  chave_pix_doacao text,
  titular_pix_doacao text,
  cnpj_ou_doc_exibicao text,
  link_externo_apoio text,
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'paused', 'cancelled', 'flagged')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_arte_cultura_eventos_status_inicio
  ON public.arte_cultura_eventos (status, data_inicio ASC);

CREATE INDEX IF NOT EXISTS idx_arte_cultura_eventos_org
  ON public.arte_cultura_eventos (organizacao_id, data_inicio DESC);

CREATE INDEX IF NOT EXISTS idx_arte_cultura_eventos_user
  ON public.arte_cultura_eventos (user_id, created_at DESC);

ALTER TABLE public.arte_cultura_eventos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "arte_cultura_eventos_select_public_or_own_or_admin" ON public.arte_cultura_eventos;
CREATE POLICY "arte_cultura_eventos_select_public_or_own_or_admin"
  ON public.arte_cultura_eventos FOR SELECT
  TO anon, authenticated
  USING (
    (status = 'published' AND public.is_approved_arte_cultura_org_public(organizacao_id))
    OR user_id = auth.uid()
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "arte_cultura_eventos_insert_approved_own_or_admin" ON public.arte_cultura_eventos;
CREATE POLICY "arte_cultura_eventos_insert_approved_own_or_admin"
  ON public.arte_cultura_eventos FOR INSERT
  TO authenticated
  WITH CHECK (
    (
      user_id = auth.uid()
      AND public.is_own_approved_arte_cultura_org(organizacao_id, auth.uid())
    )
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "arte_cultura_eventos_update_approved_own_or_admin" ON public.arte_cultura_eventos;
CREATE POLICY "arte_cultura_eventos_update_approved_own_or_admin"
  ON public.arte_cultura_eventos FOR UPDATE
  TO authenticated
  USING (
    (
      user_id = auth.uid()
      AND public.is_own_approved_arte_cultura_org(organizacao_id, auth.uid())
    )
    OR public.is_admin()
  )
  WITH CHECK (
    (
      user_id = auth.uid()
      AND public.is_own_approved_arte_cultura_org(organizacao_id, auth.uid())
    )
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "arte_cultura_eventos_delete_approved_own_or_admin" ON public.arte_cultura_eventos;
CREATE POLICY "arte_cultura_eventos_delete_approved_own_or_admin"
  ON public.arte_cultura_eventos FOR DELETE
  TO authenticated
  USING (
    (
      user_id = auth.uid()
      AND public.is_own_approved_arte_cultura_org(organizacao_id, auth.uid())
    )
    OR public.is_admin()
  );

-- 4) Tabela de Denúncias Antifraude Comunitária (public.arte_cultura_denuncias)
CREATE TABLE IF NOT EXISTS public.arte_cultura_denuncias (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  evento_id uuid NOT NULL REFERENCES public.arte_cultura_eventos(id) ON DELETE CASCADE,
  reporter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  motivo text NOT NULL,
  detalhes text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'dismissed')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_arte_cultura_denuncias_evento
  ON public.arte_cultura_denuncias (evento_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_arte_cultura_denuncias_status
  ON public.arte_cultura_denuncias (status, created_at DESC);

ALTER TABLE public.arte_cultura_denuncias ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "arte_cultura_denuncias_select_own_or_admin" ON public.arte_cultura_denuncias;
CREATE POLICY "arte_cultura_denuncias_select_own_or_admin"
  ON public.arte_cultura_denuncias FOR SELECT
  TO authenticated
  USING (reporter_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "arte_cultura_denuncias_insert_own" ON public.arte_cultura_denuncias;
CREATE POLICY "arte_cultura_denuncias_insert_own"
  ON public.arte_cultura_denuncias FOR INSERT
  TO authenticated
  WITH CHECK (reporter_id = auth.uid());

DROP POLICY IF EXISTS "arte_cultura_denuncias_update_admin" ON public.arte_cultura_denuncias;
CREATE POLICY "arte_cultura_denuncias_update_admin"
  ON public.arte_cultura_denuncias FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "arte_cultura_denuncias_delete_admin" ON public.arte_cultura_denuncias;
CREATE POLICY "arte_cultura_denuncias_delete_admin"
  ON public.arte_cultura_denuncias FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- 5) RPC pública segura para a Agenda Cultural do Tomador (sem expor documentos KYC privados)
CREATE OR REPLACE FUNCTION public.list_published_arte_cultura_eventos()
RETURNS TABLE (
  id uuid,
  organizacao_id uuid,
  user_id uuid,
  titulo text,
  segmento_cultural text,
  descricao text,
  capa_url text,
  data_inicio timestamptz,
  data_fim timestamptz,
  local_nome text,
  endereco text,
  bairro text,
  cidade text,
  latitude double precision,
  longitude double precision,
  entrada_tipo text,
  info_entrada text,
  chave_pix_doacao text,
  titular_pix_doacao text,
  cnpj_ou_doc_exibicao text,
  link_externo_apoio text,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  org_nome text,
  org_tipo_atuacao text,
  org_segmento_cultural text,
  org_link_rede_social text,
  org_cnpj_responsavel text,
  org_chave_pix_doacao text,
  org_titular_pix_doacao text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    e.id,
    e.organizacao_id,
    e.user_id,
    e.titulo,
    e.segmento_cultural,
    e.descricao,
    e.capa_url,
    e.data_inicio,
    e.data_fim,
    e.local_nome,
    e.endereco,
    e.bairro,
    e.cidade,
    e.latitude,
    e.longitude,
    e.entrada_tipo,
    e.info_entrada,
    COALESCE(NULLIF(trim(e.chave_pix_doacao), ''), NULLIF(trim(o.chave_pix_doacao), '')) AS chave_pix_doacao,
    COALESCE(NULLIF(trim(e.titular_pix_doacao), ''), NULLIF(trim(o.titular_pix_doacao), '')) AS titular_pix_doacao,
    COALESCE(NULLIF(trim(e.cnpj_ou_doc_exibicao), ''), NULLIF(trim(o.cnpj_responsavel), '')) AS cnpj_ou_doc_exibicao,
    e.link_externo_apoio,
    e.status,
    e.created_at,
    e.updated_at,
    o.nome_evento_ou_entidade AS org_nome,
    o.tipo_atuacao AS org_tipo_atuacao,
    o.segmento_cultural AS org_segmento_cultural,
    o.link_rede_social AS org_link_rede_social,
    o.cnpj_responsavel AS org_cnpj_responsavel,
    o.chave_pix_doacao AS org_chave_pix_doacao,
    o.titular_pix_doacao AS org_titular_pix_doacao
  FROM public.arte_cultura_eventos e
  INNER JOIN public.arte_cultura_organizacoes o
    ON o.id = e.organizacao_id
  WHERE e.status = 'published'
    AND o.kyc_status = 'approved'
  ORDER BY e.data_inicio ASC;
$$;

GRANT EXECUTE ON FUNCTION public.list_published_arte_cultura_eventos() TO anon, authenticated;

-- 6) Atualizar admin_get_provider_category_kyc_dossier() para expor os novos campos leves de arte_cultura
CREATE OR REPLACE FUNCTION public.admin_get_provider_category_kyc_dossier(
  p_user_id uuid,
  p_categoria text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_norm_cat text := public.normalize_association_categoria(p_categoria);
  v_personal jsonb;
  v_mp jsonb;
  v_cat_data jsonb := NULL;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  IF v_caller <> p_user_id AND NOT public.can_view_provider_category_kyc(v_norm_cat) THEN
    RAISE EXCEPTION 'forbidden_kyc_dossier_access';
  END IF;

  SELECT jsonb_build_object(
    'nome', COALESCE(NULLIF(trim(p.name), ''), NULLIF(trim(u.nome), ''), NULLIF(trim(au.raw_user_meta_data->>'name'), ''), ''),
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

  ELSIF v_norm_cat = 'pets' THEN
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
      'doc_tipo', COALESCE(t.doc_tipo, 'rg'),
      'doc_frente_url', t.doc_frente_url,
      'doc_verso_url', t.doc_verso_url,
      'selfie_doc_url', t.selfie_doc_url,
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

  ELSIF v_norm_cat = 'pizzas' THEN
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
    'categoria_dados', v_cat_data
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.admin_get_provider_category_kyc_dossier(uuid, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
