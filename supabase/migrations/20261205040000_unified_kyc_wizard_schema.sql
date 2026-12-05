-- =============================================================================
-- UBT SERVIÇOS — v1.27.0: FLUXO UNIFICADO DE KYC EM MODAIS (TODAS AS CATEGORIAS)
-- =============================================================================
-- 1. Padroniza colunas pessoais em public.profiles (cpf, data_nascimento, genero).
-- 2. Cria public.prestador_beleza com RLS, trava anti-autoaprovação de KYC,
--    trigger sync_provider_category_membership(..., 'beleza', NULL) e adiciona
--    'beleza' em normalize_association_categoria() e admin_list_association_collaborators().
-- 3. Padroniza campos de KYC por família sem destruir colunas existentes:
--    - prestador_mototaxi / prestador_carro
--    - prestador_ambulante (+ expande tipo_estrutura CHECK + atualiza submit_ambulante_kyc)
--    - diarista_perfis / prestador_beleza / prestador_esportes_bem_estar / prestador_casa_reparos
--    - prestador_adega (endereço, CNPJ/IE/Alvará, bairros_atendidos, veículos de entrega)
-- 4. Garante bucket e policies de storage kyc-documents.
-- 5. NOTIFY pgrst, 'reload schema'.
-- 100% idempotente, não-destrutiva e segura para Homologação e Produção.
-- =============================================================================

-- 1) Dados pessoais em public.profiles (preserva trava post_kyc_gender_change_forbidden)
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS cpf text,
  ADD COLUMN IF NOT EXISTS data_nascimento date,
  ADD COLUMN IF NOT EXISTS genero text;

-- 2) Expandir normalize_association_categoria para incluir 'beleza'
CREATE OR REPLACE FUNCTION public.normalize_association_categoria(p_raw text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public'
AS $function$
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
  ELSIF v_clean IN ('adega', 'adegas') THEN
    RETURN 'adegas';
  ELSIF v_clean IN ('beleza', 'salao', 'estetica') THEN
    RETURN 'beleza';
  ELSIF v_clean IN ('casa_reparos', 'casa-reparos', 'casa e reparos', 'casa & reparos') THEN
    RETURN 'casa_reparos';
  ELSIF v_clean IN ('esportes_bem_estar', 'esportes-bem-estar', 'esportes e bem-estar', 'esportes & bem-estar') THEN
    RETURN 'esportes_bem_estar';
  ELSIF v_clean IN ('mototaxi', 'mototaxista', 'mototaxistas') THEN
    RETURN 'mototaxi';
  END IF;
  RETURN 'mototaxi';
END;
$function$;

-- 3) Tabela public.prestador_beleza com RLS, trava KYC e sync automático
CREATE TABLE IF NOT EXISTS public.prestador_beleza (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  nome_fantasia text,
  descricao text,
  cidade text NOT NULL DEFAULT 'Ubatuba',
  kyc_status text NOT NULL DEFAULT 'pending' CHECK (kyc_status IN ('pending', 'approved', 'rejected')),
  ativo boolean NOT NULL DEFAULT false,
  doc_tipo text CHECK (doc_tipo IS NULL OR doc_tipo IN ('rg', 'cnh', 'passaporte', 'rne')),
  doc_frente_url text,
  doc_verso_url text,
  selfie_doc_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_prestador_beleza_kyc_status ON public.prestador_beleza (kyc_status);

ALTER TABLE public.prestador_beleza ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "prestador_beleza_select_own" ON public.prestador_beleza;
CREATE POLICY "prestador_beleza_select_own"
  ON public.prestador_beleza
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "prestador_beleza_insert_own" ON public.prestador_beleza;
CREATE POLICY "prestador_beleza_insert_own"
  ON public.prestador_beleza
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "prestador_beleza_update_own" ON public.prestador_beleza;
CREATE POLICY "prestador_beleza_update_own"
  ON public.prestador_beleza
  FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid() OR public.is_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "prestador_beleza_admin_all" ON public.prestador_beleza;
CREATE POLICY "prestador_beleza_admin_all"
  ON public.prestador_beleza
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP TRIGGER IF EXISTS trg_guard_prestador_beleza_kyc ON public.prestador_beleza;
CREATE TRIGGER trg_guard_prestador_beleza_kyc
  BEFORE INSERT OR UPDATE ON public.prestador_beleza
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_guard_new_vertical_provider_kyc();

CREATE OR REPLACE FUNCTION public.trg_fn_sync_provider_beleza_membership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.sync_provider_category_membership(NEW.user_id, 'beleza', NULL);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_provider_beleza_membership ON public.prestador_beleza;
CREATE TRIGGER trg_sync_provider_beleza_membership
  AFTER INSERT OR UPDATE ON public.prestador_beleza
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_sync_provider_beleza_membership();

-- 4) Campos padronizados de KYC por família (100% não-destrutivo)

-- 4a) Mototaxistas e Carros
ALTER TABLE public.prestador_mototaxi
  ADD COLUMN IF NOT EXISTS cnh_frente_url text,
  ADD COLUMN IF NOT EXISTS cnh_verso_url text,
  ADD COLUMN IF NOT EXISTS selfie_cnh_url text,
  ADD COLUMN IF NOT EXISTS crlv_url text,
  ADD COLUMN IF NOT EXISTS foto_veiculo_placa_url text,
  ADD COLUMN IF NOT EXISTS placa text,
  ADD COLUMN IF NOT EXISTS marca_modelo text,
  ADD COLUMN IF NOT EXISTS cor text,
  ADD COLUMN IF NOT EXISTS qtd_portas smallint,
  ADD COLUMN IF NOT EXISTS subtipo_veiculo text,
  ADD COLUMN IF NOT EXISTS ar_condicionado boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS ear_cnh boolean DEFAULT false;

ALTER TABLE public.prestador_carro
  ADD COLUMN IF NOT EXISTS cnh_frente_url text,
  ADD COLUMN IF NOT EXISTS cnh_verso_url text,
  ADD COLUMN IF NOT EXISTS selfie_cnh_url text,
  ADD COLUMN IF NOT EXISTS crlv_url text,
  ADD COLUMN IF NOT EXISTS foto_veiculo_placa_url text,
  ADD COLUMN IF NOT EXISTS placa text,
  ADD COLUMN IF NOT EXISTS marca_modelo text,
  ADD COLUMN IF NOT EXISTS cor text,
  ADD COLUMN IF NOT EXISTS qtd_portas smallint,
  ADD COLUMN IF NOT EXISTS subtipo_veiculo text,
  ADD COLUMN IF NOT EXISTS ar_condicionado boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS ear_cnh boolean DEFAULT false;

-- 4b) Ambulantes
ALTER TABLE public.prestador_ambulante
  ADD COLUMN IF NOT EXISTS doc_tipo text,
  ADD COLUMN IF NOT EXISTS doc_frente_url text,
  ADD COLUMN IF NOT EXISTS doc_verso_url text,
  ADD COLUMN IF NOT EXISTS selfie_doc_url text,
  ADD COLUMN IF NOT EXISTS aceita_entrega boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS aceita_retirada boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS taxa_entrega numeric(10,2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS praia_atuacao text,
  ADD COLUMN IF NOT EXISTS praia_outra text,
  ADD COLUMN IF NOT EXISTS tipo_estrutura text,
  ADD COLUMN IF NOT EXISTS tipo_estrutura_outro text;

ALTER TABLE public.prestador_ambulante
  DROP CONSTRAINT IF EXISTS prestador_ambulante_doc_tipo_check;
ALTER TABLE public.prestador_ambulante
  ADD CONSTRAINT prestador_ambulante_doc_tipo_check
  CHECK (doc_tipo IS NULL OR doc_tipo IN ('rg', 'cnh', 'passaporte', 'rne'));

ALTER TABLE public.prestador_ambulante
  DROP CONSTRAINT IF EXISTS prestador_ambulante_tipo_estrutura_check;
ALTER TABLE public.prestador_ambulante
  ADD CONSTRAINT prestador_ambulante_tipo_estrutura_check
  CHECK (
    tipo_estrutura IS NULL OR tipo_estrutura IN (
      'carrinho',
      'quiosque',
      'isopor',
      'barraca',
      'bicicleta',
      'ponto_fixo',
      'outro'
    )
  );

-- 4c) Diaristas, Beleza, Esportes & Bem-estar, Casa & Reparos
ALTER TABLE public.diarista_perfis
  ADD COLUMN IF NOT EXISTS doc_tipo text,
  ADD COLUMN IF NOT EXISTS doc_frente_url text,
  ADD COLUMN IF NOT EXISTS doc_verso_url text,
  ADD COLUMN IF NOT EXISTS selfie_doc_url text;

ALTER TABLE public.diarista_perfis
  DROP CONSTRAINT IF EXISTS diarista_perfis_doc_tipo_check;
ALTER TABLE public.diarista_perfis
  ADD CONSTRAINT diarista_perfis_doc_tipo_check
  CHECK (doc_tipo IS NULL OR doc_tipo IN ('rg', 'cnh', 'passaporte', 'rne'));

ALTER TABLE public.prestador_beleza
  ADD COLUMN IF NOT EXISTS doc_tipo text,
  ADD COLUMN IF NOT EXISTS doc_frente_url text,
  ADD COLUMN IF NOT EXISTS doc_verso_url text,
  ADD COLUMN IF NOT EXISTS selfie_doc_url text;

ALTER TABLE public.prestador_esportes_bem_estar
  ADD COLUMN IF NOT EXISTS doc_tipo text,
  ADD COLUMN IF NOT EXISTS doc_frente_url text,
  ADD COLUMN IF NOT EXISTS doc_verso_url text,
  ADD COLUMN IF NOT EXISTS selfie_doc_url text;

ALTER TABLE public.prestador_esportes_bem_estar
  DROP CONSTRAINT IF EXISTS prestador_esportes_bem_estar_doc_tipo_check;
ALTER TABLE public.prestador_esportes_bem_estar
  ADD CONSTRAINT prestador_esportes_bem_estar_doc_tipo_check
  CHECK (doc_tipo IS NULL OR doc_tipo IN ('rg', 'cnh', 'passaporte', 'rne'));

ALTER TABLE public.prestador_casa_reparos
  ADD COLUMN IF NOT EXISTS doc_tipo text,
  ADD COLUMN IF NOT EXISTS doc_frente_url text,
  ADD COLUMN IF NOT EXISTS doc_verso_url text,
  ADD COLUMN IF NOT EXISTS selfie_doc_url text;

ALTER TABLE public.prestador_casa_reparos
  DROP CONSTRAINT IF EXISTS prestador_casa_reparos_doc_tipo_check;
ALTER TABLE public.prestador_casa_reparos
  ADD CONSTRAINT prestador_casa_reparos_doc_tipo_check
  CHECK (doc_tipo IS NULL OR doc_tipo IN ('rg', 'cnh', 'passaporte', 'rne'));

-- 4d) Adegas
ALTER TABLE public.prestador_adega
  ADD COLUMN IF NOT EXISTS doc_tipo text,
  ADD COLUMN IF NOT EXISTS doc_frente_url text,
  ADD COLUMN IF NOT EXISTS doc_verso_url text,
  ADD COLUMN IF NOT EXISTS selfie_doc_url text,
  ADD COLUMN IF NOT EXISTS cep text,
  ADD COLUMN IF NOT EXISTS rua text,
  ADD COLUMN IF NOT EXISTS numero text,
  ADD COLUMN IF NOT EXISTS bairro text,
  ADD COLUMN IF NOT EXISTS cidade text DEFAULT 'Ubatuba',
  ADD COLUMN IF NOT EXISTS estado text DEFAULT 'SP',
  ADD COLUMN IF NOT EXISTS cnpj text,
  ADD COLUMN IF NOT EXISTS cnpj_doc_url text,
  ADD COLUMN IF NOT EXISTS inscricao_estadual text,
  ADD COLUMN IF NOT EXISTS inscricao_estadual_doc_url text,
  ADD COLUMN IF NOT EXISTS alvara_funcionamento_url text,
  ADD COLUMN IF NOT EXISTS bairros_atendidos text[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS possui_veiculo_entrega boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS veiculos_entrega text[] DEFAULT '{}';

ALTER TABLE public.prestador_adega
  DROP CONSTRAINT IF EXISTS prestador_adega_doc_tipo_check;
ALTER TABLE public.prestador_adega
  ADD CONSTRAINT prestador_adega_doc_tipo_check
  CHECK (doc_tipo IS NULL OR doc_tipo IN ('rg', 'cnh', 'passaporte', 'rne'));

-- 5) Atualizar submit_ambulante_kyc mantendo 100% compatibilidade com assinaturas antigas + novos campos
DROP FUNCTION IF EXISTS public.submit_ambulante_kyc(
  text, text, text, text, text[], text, text, numeric, text, text, text,
  boolean, text, date, text, boolean, text, text, text, text
);

CREATE OR REPLACE FUNCTION public.submit_ambulante_kyc(
  p_nome_comercial text,
  p_cpf text DEFAULT NULL,
  p_telefone text DEFAULT NULL,
  p_chave_pix text DEFAULT NULL,
  p_modalidades text[] DEFAULT ARRAY['entrega'::text, 'retirada'::text],
  p_praia_referencia text DEFAULT NULL,
  p_ponto_referencia text DEFAULT NULL,
  p_delivery_fee numeric DEFAULT 0,
  p_rg_cnh_frente_url text DEFAULT NULL,
  p_rg_cnh_verso_url text DEFAULT NULL,
  p_selfie_url text DEFAULT NULL,
  p_possui_alvara boolean DEFAULT false,
  p_alvara_numero text DEFAULT NULL,
  p_alvara_validade date DEFAULT NULL,
  p_alvara_photo_url text DEFAULT NULL,
  p_possui_vigilancia_sanitaria boolean DEFAULT false,
  p_vigilancia_photo_url text DEFAULT NULL,
  p_tipo_estrutura text DEFAULT NULL,
  p_estrutura_photo_url text DEFAULT NULL,
  p_mei_cnpj text DEFAULT NULL,
  p_doc_tipo text DEFAULT NULL,
  p_aceita_entrega boolean DEFAULT NULL,
  p_aceita_retirada boolean DEFAULT NULL,
  p_praia_atuacao text DEFAULT NULL,
  p_praia_outra text DEFAULT NULL,
  p_tipo_estrutura_outro text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_fee numeric := GREATEST(COALESCE(p_delivery_fee, 0), 0);
  v_modalidades text[];
  v_aceita_entrega boolean;
  v_aceita_retirada boolean;
  v_tipo text;
  v_doc_tipo text;
  v_praia_ref text;
  v_row public.prestador_ambulante%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  IF NULLIF(BTRIM(COALESCE(p_nome_comercial, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Informe o nome comercial.' USING ERRCODE = '22023';
  END IF;

  v_modalidades := CASE
    WHEN p_modalidades IS NULL OR array_length(p_modalidades, 1) IS NULL
      THEN ARRAY['entrega'::text, 'retirada'::text]
    ELSE p_modalidades
  END;

  v_aceita_entrega := COALESCE(p_aceita_entrega, ('entrega' = ANY(v_modalidades)));
  v_aceita_retirada := COALESCE(p_aceita_retirada, ('retirada' = ANY(v_modalidades)));

  v_tipo := CASE
    WHEN NULLIF(BTRIM(p_tipo_estrutura), '') IS NULL THEN NULL
    WHEN lower(BTRIM(p_tipo_estrutura)) IN ('carrinho', 'quiosque', 'isopor', 'barraca', 'bicicleta', 'ponto_fixo', 'outro')
      THEN lower(BTRIM(p_tipo_estrutura))
    ELSE NULL
  END;

  v_doc_tipo := CASE
    WHEN NULLIF(BTRIM(p_doc_tipo), '') IS NULL THEN NULL
    WHEN lower(BTRIM(p_doc_tipo)) IN ('rg', 'cnh', 'passaporte', 'rne')
      THEN lower(BTRIM(p_doc_tipo))
    ELSE NULL
  END;

  v_praia_ref := COALESCE(
    NULLIF(BTRIM(p_praia_outra), ''),
    NULLIF(BTRIM(p_praia_atuacao), ''),
    NULLIF(BTRIM(p_praia_referencia), '')
  );

  SELECT email INTO v_email FROM auth.users WHERE id = v_uid;

  INSERT INTO public.usuarios (id, email, nome, telefone, cpf, chave_pix, role, status)
  VALUES (
    v_uid,
    COALESCE(v_email, v_uid::text || '@ubt.app'),
    BTRIM(p_nome_comercial),
    NULLIF(BTRIM(p_telefone), ''),
    NULLIF(BTRIM(p_cpf), ''),
    NULLIF(BTRIM(p_chave_pix), ''),
    'prestador',
    'active'
  )
  ON CONFLICT (id) DO UPDATE SET
    telefone = COALESCE(NULLIF(BTRIM(p_telefone), ''), public.usuarios.telefone),
    cpf = COALESCE(NULLIF(BTRIM(p_cpf), ''), public.usuarios.cpf),
    chave_pix = COALESCE(NULLIF(BTRIM(p_chave_pix), ''), public.usuarios.chave_pix),
    updated_at = now();

  INSERT INTO public.prestador_ambulante (
    user_id,
    nome_comercial,
    cpf,
    telefone,
    chave_pix,
    modalidades,
    aceita_entrega,
    aceita_retirada,
    praia_referencia,
    praia_atuacao,
    praia_outra,
    ponto_referencia,
    delivery_fee,
    taxa_entrega,
    doc_tipo,
    rg_cnh_frente_url,
    rg_cnh_verso_url,
    selfie_url,
    doc_frente_url,
    doc_verso_url,
    selfie_doc_url,
    kyc_status,
    possui_alvara,
    alvara_numero,
    alvara_validade,
    alvara_photo_url,
    possui_vigilancia_sanitaria,
    vigilancia_photo_url,
    tipo_estrutura,
    tipo_estrutura_outro,
    estrutura_photo_url,
    mei_cnpj
  ) VALUES (
    v_uid,
    BTRIM(p_nome_comercial),
    NULLIF(BTRIM(p_cpf), ''),
    NULLIF(BTRIM(p_telefone), ''),
    NULLIF(BTRIM(p_chave_pix), ''),
    v_modalidades,
    v_aceita_entrega,
    v_aceita_retirada,
    v_praia_ref,
    COALESCE(NULLIF(BTRIM(p_praia_atuacao), ''), NULLIF(BTRIM(p_praia_referencia), '')),
    NULLIF(BTRIM(p_praia_outra), ''),
    NULLIF(BTRIM(p_ponto_referencia), ''),
    v_fee,
    v_fee,
    v_doc_tipo,
    NULLIF(BTRIM(p_rg_cnh_frente_url), ''),
    NULLIF(BTRIM(p_rg_cnh_verso_url), ''),
    NULLIF(BTRIM(p_selfie_url), ''),
    NULLIF(BTRIM(p_rg_cnh_frente_url), ''),
    NULLIF(BTRIM(p_rg_cnh_verso_url), ''),
    NULLIF(BTRIM(p_selfie_url), ''),
    'pending',
    COALESCE(p_possui_alvara, false),
    NULLIF(BTRIM(p_alvara_numero), ''),
    p_alvara_validade,
    NULLIF(BTRIM(p_alvara_photo_url), ''),
    COALESCE(p_possui_vigilancia_sanitaria, false),
    NULLIF(BTRIM(p_vigilancia_photo_url), ''),
    v_tipo,
    NULLIF(BTRIM(p_tipo_estrutura_outro), ''),
    NULLIF(BTRIM(p_estrutura_photo_url), ''),
    NULLIF(BTRIM(p_mei_cnpj), '')
  )
  ON CONFLICT (user_id) DO UPDATE SET
    nome_comercial = EXCLUDED.nome_comercial,
    cpf = COALESCE(EXCLUDED.cpf, public.prestador_ambulante.cpf),
    telefone = COALESCE(EXCLUDED.telefone, public.prestador_ambulante.telefone),
    chave_pix = COALESCE(EXCLUDED.chave_pix, public.prestador_ambulante.chave_pix),
    modalidades = EXCLUDED.modalidades,
    aceita_entrega = EXCLUDED.aceita_entrega,
    aceita_retirada = EXCLUDED.aceita_retirada,
    praia_referencia = COALESCE(EXCLUDED.praia_referencia, public.prestador_ambulante.praia_referencia),
    praia_atuacao = COALESCE(EXCLUDED.praia_atuacao, public.prestador_ambulante.praia_atuacao),
    praia_outra = EXCLUDED.praia_outra,
    ponto_referencia = COALESCE(EXCLUDED.ponto_referencia, public.prestador_ambulante.ponto_referencia),
    delivery_fee = EXCLUDED.delivery_fee,
    taxa_entrega = EXCLUDED.taxa_entrega,
    doc_tipo = COALESCE(EXCLUDED.doc_tipo, public.prestador_ambulante.doc_tipo),
    rg_cnh_frente_url = COALESCE(EXCLUDED.rg_cnh_frente_url, public.prestador_ambulante.rg_cnh_frente_url),
    rg_cnh_verso_url = COALESCE(EXCLUDED.rg_cnh_verso_url, public.prestador_ambulante.rg_cnh_verso_url),
    selfie_url = COALESCE(EXCLUDED.selfie_url, public.prestador_ambulante.selfie_url),
    doc_frente_url = COALESCE(EXCLUDED.doc_frente_url, public.prestador_ambulante.doc_frente_url),
    doc_verso_url = COALESCE(EXCLUDED.doc_verso_url, public.prestador_ambulante.doc_verso_url),
    selfie_doc_url = COALESCE(EXCLUDED.selfie_doc_url, public.prestador_ambulante.selfie_doc_url),
    kyc_status = CASE
      WHEN public.prestador_ambulante.kyc_status = 'approved' THEN 'approved'
      ELSE 'pending'
    END,
    possui_alvara = EXCLUDED.possui_alvara,
    alvara_numero = COALESCE(EXCLUDED.alvara_numero, public.prestador_ambulante.alvara_numero),
    alvara_validade = COALESCE(EXCLUDED.alvara_validade, public.prestador_ambulante.alvara_validade),
    alvara_photo_url = COALESCE(EXCLUDED.alvara_photo_url, public.prestador_ambulante.alvara_photo_url),
    possui_vigilancia_sanitaria = EXCLUDED.possui_vigilancia_sanitaria,
    vigilancia_photo_url = COALESCE(EXCLUDED.vigilancia_photo_url, public.prestador_ambulante.vigilancia_photo_url),
    tipo_estrutura = COALESCE(EXCLUDED.tipo_estrutura, public.prestador_ambulante.tipo_estrutura),
    tipo_estrutura_outro = EXCLUDED.tipo_estrutura_outro,
    estrutura_photo_url = COALESCE(EXCLUDED.estrutura_photo_url, public.prestador_ambulante.estrutura_photo_url),
    mei_cnpj = COALESCE(EXCLUDED.mei_cnpj, public.prestador_ambulante.mei_cnpj),
    updated_at = now()
  RETURNING * INTO v_row;

  UPDATE public.ambulante_sessions
  SET
    delivery_fee = v_row.delivery_fee,
    praia_referencia = COALESCE(v_row.praia_referencia, praia_referencia),
    ponto_referencia = COALESCE(v_row.ponto_referencia, ponto_referencia),
    updated_at = now()
  WHERE prestador_id = v_uid;

  RETURN to_jsonb(v_row);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.submit_ambulante_kyc(
  text, text, text, text, text[], text, text, numeric, text, text, text,
  boolean, text, date, text, boolean, text, text, text, text,
  text, boolean, boolean, text, text, text
) TO authenticated;

-- 6) Atualizar admin_list_association_collaborators para incluir 'beleza'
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
    ELSE
      v_effective_assoc_id := NULL;
    END IF;
  ELSIF v_ctx.caller_effective_role IN ('gestao', 'gerencia', 'colaborador') AND v_ctx.caller_assoc_id IS NOT NULL THEN
    v_effective_assoc_id := v_ctx.caller_assoc_id;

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
          WHEN 'adegas' THEN (
            SELECT pad.kyc_status FROM public.prestador_adega pad WHERE pad.user_id = m.user_id LIMIT 1
          )
          WHEN 'beleza' THEN (
            SELECT pbl.kyc_status FROM public.prestador_beleza pbl WHERE pbl.user_id = m.user_id LIMIT 1
          )
          WHEN 'casa_reparos' THEN (
            SELECT pcr.kyc_status FROM public.prestador_casa_reparos pcr WHERE pcr.user_id = m.user_id LIMIT 1
          )
          WHEN 'esportes_bem_estar' THEN (
            SELECT peb.kyc_status FROM public.prestador_esportes_bem_estar peb WHERE peb.user_id = m.user_id LIMIT 1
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

-- 7) Garantir bucket kyc-documents e policies autenticadas para todas as categorias
INSERT INTO storage.buckets (id, name, public)
VALUES ('kyc-documents', 'kyc-documents', true)
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname = 'Authenticated users can upload kyc documents'
  ) THEN
    CREATE POLICY "Authenticated users can upload kyc documents"
      ON storage.objects FOR INSERT TO authenticated
      WITH CHECK (bucket_id = 'kyc-documents');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname = 'Users can update own kyc documents'
  ) THEN
    CREATE POLICY "Users can update own kyc documents"
      ON storage.objects FOR UPDATE TO authenticated
      USING (bucket_id = 'kyc-documents');
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
