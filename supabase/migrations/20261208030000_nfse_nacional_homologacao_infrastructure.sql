-- =============================================================================
-- v1.37.0 — Infraestrutura Fiscal NFS-e Padrão Nacional (EXCLUSIVO HOMOLOGAÇÃO)
-- Ambiente alvo: Homologação (xqujubbqcfqxkfczbidq) -> Produção Restrita (tpAmb = 2)
-- =============================================================================

-- 1) Tabela singleton de parâmetros fiscais dinâmicos
CREATE TABLE IF NOT EXISTS public.nfse_config_fiscal (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  ambiente text NOT NULL DEFAULT 'homologacao' CHECK (ambiente IN ('homologacao', 'producao')),
  emitente_cnpj text NOT NULL DEFAULT '68394558000132',
  emitente_razao_social text NOT NULL DEFAULT 'UBT PLATAFORMA DIGITAL LTDA',
  emitente_inscricao_municipal text,
  emitente_codigo_municipio_ibge text NOT NULL DEFAULT '3555406',
  emitente_uf text NOT NULL DEFAULT 'SP',
  cnae_intermediacao text NOT NULL DEFAULT '7490104',
  codigo_tributacao_nacional text NOT NULL DEFAULT '100202',
  codigo_nbs text NOT NULL DEFAULT '102010000',
  descricao_padrao text NOT NULL DEFAULT 'Taxa de intermediação e agenciamento digital de serviços e pedidos realizada através da plataforma UBT Serviços, nos termos do CNAE 74.90-1-04.',
  aliquota_simples_nacional numeric(5,2) NOT NULL DEFAULT 15.50 CHECK (aliquota_simples_nacional >= 0 AND aliquota_simples_nacional <= 33),
  taxa_intermediacao_padrao_pct numeric(5,2) NOT NULL DEFAULT 10.00 CHECK (taxa_intermediacao_padrao_pct >= 0 AND taxa_intermediacao_padrao_pct <= 50),
  categorias_isentas text[] NOT NULL DEFAULT ARRAY['arte_cultura']::text[],
  serie_dps text NOT NULL DEFAULT '900',
  ultimo_numero_dps bigint NOT NULL DEFAULT 0 CHECK (ultimo_numero_dps >= 0),
  cert_subject text,
  cert_cnpj text,
  cert_not_after timestamptz,
  cert_checked_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id)
);

-- Seed idempotente garantindo ambiente = 'homologacao' nesta versão
INSERT INTO public.nfse_config_fiscal (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- Garantir trava em homologacao para a infraestrutura v1.37.0
UPDATE public.nfse_config_fiscal
SET ambiente = 'homologacao'
WHERE id = 1 AND ambiente <> 'homologacao';

ALTER TABLE public.nfse_config_fiscal ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'nfse_config_fiscal'
      AND policyname = 'nfse_config_fiscal_admin_select'
  ) THEN
    CREATE POLICY nfse_config_fiscal_admin_select
      ON public.nfse_config_fiscal
      FOR SELECT
      TO authenticated
      USING (
        public.is_admin()
        OR lower(COALESCE(auth.jwt() ->> 'email', '')) = 'fepasantander@gmail.com'
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'nfse_config_fiscal'
      AND policyname = 'nfse_config_fiscal_admin_update'
  ) THEN
    CREATE POLICY nfse_config_fiscal_admin_update
      ON public.nfse_config_fiscal
      FOR UPDATE
      TO authenticated
      USING (
        public.is_admin()
        OR lower(COALESCE(auth.jwt() ->> 'email', '')) = 'fepasantander@gmail.com'
      )
      WITH CHECK (
        public.is_admin()
        OR lower(COALESCE(auth.jwt() ->> 'email', '')) = 'fepasantander@gmail.com'
      );
  END IF;
END $$;

-- 2) Tabela auditável de emissões NFS-e
CREATE TABLE IF NOT EXISTS public.nfse_emissoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key text NOT NULL UNIQUE,
  ambiente text NOT NULL CHECK (ambiente IN ('homologacao', 'producao')),
  origem_tipo text NOT NULL,
  origem_id uuid,
  categoria text NOT NULL,
  numero_dps bigint NOT NULL,
  serie_dps text NOT NULL,
  dps_id text NOT NULL UNIQUE,
  tomador_tipo text NOT NULL CHECK (tomador_tipo IN ('cpf', 'cnpj')),
  tomador_documento text NOT NULL,
  tomador_nome text NOT NULL,
  tomador_email text,
  valor_transacao_bruta numeric(12,2) NOT NULL DEFAULT 0,
  valor_frete_retido numeric(12,2) NOT NULL DEFAULT 0,
  taxa_intermediacao_pct numeric(5,2) NOT NULL,
  valor_servico_nfse numeric(12,2) NOT NULL CHECK (valor_servico_nfse > 0),
  codigo_tributacao_nacional text NOT NULL,
  codigo_nbs text NOT NULL,
  descricao_servico text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'authorized', 'rejected', 'cancelled', 'error')),
  chave_acesso text UNIQUE,
  numero_nfse text,
  protocolo text,
  xml_dps_path text,
  xml_nfse_path text,
  danfse_pdf_path text,
  erro_codigo text,
  erro_mensagem text,
  resposta_bruta jsonb,
  cancelamento_motivo text,
  cancelado_em timestamptz,
  cancelado_por uuid REFERENCES auth.users(id),
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_nfse_emissoes_status_created
  ON public.nfse_emissoes (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_nfse_emissoes_ambiente_created
  ON public.nfse_emissoes (ambiente, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_nfse_emissoes_tomador_doc
  ON public.nfse_emissoes (tomador_documento);

ALTER TABLE public.nfse_emissoes ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'nfse_emissoes'
      AND policyname = 'nfse_emissoes_admin_select'
  ) THEN
    CREATE POLICY nfse_emissoes_admin_select
      ON public.nfse_emissoes
      FOR SELECT
      TO authenticated
      USING (
        public.is_admin()
        OR lower(COALESCE(auth.jwt() ->> 'email', '')) = 'fepasantander@gmail.com'
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'nfse_emissoes'
      AND policyname = 'nfse_emissoes_admin_write'
  ) THEN
    CREATE POLICY nfse_emissoes_admin_write
      ON public.nfse_emissoes
      FOR ALL
      TO authenticated
      USING (
        public.is_admin()
        OR lower(COALESCE(auth.jwt() ->> 'email', '')) = 'fepasantander@gmail.com'
      )
      WITH CHECK (
        public.is_admin()
        OR lower(COALESCE(auth.jwt() ->> 'email', '')) = 'fepasantander@gmail.com'
      );
  END IF;
END $$;

-- Trigger de updated_at para nfse_emissoes
CREATE OR REPLACE FUNCTION public.trg_fn_nfse_emissoes_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_nfse_emissoes_updated_at ON public.nfse_emissoes;
CREATE TRIGGER trg_nfse_emissoes_updated_at
  BEFORE UPDATE ON public.nfse_emissoes
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_nfse_emissoes_updated_at();

-- 3) RPC atômica: próximo número de DPS sem race condition
CREATE OR REPLACE FUNCTION public.nfse_next_dps_number()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_serie text;
  v_next bigint;
  v_role text;
BEGIN
  v_role := COALESCE(auth.role(), '');
  IF v_role <> 'service_role'
     AND current_user NOT IN ('postgres', 'supabase_admin')
     AND NOT public.is_admin()
     AND lower(COALESCE(auth.jwt() ->> 'email', '')) <> 'fepasantander@gmail.com' THEN
    RAISE EXCEPTION 'Acesso negado: apenas administradores ou serviço interno podem reservar número de DPS.'
      USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.nfse_config_fiscal (id)
  VALUES (1)
  ON CONFLICT (id) DO NOTHING;

  UPDATE public.nfse_config_fiscal
  SET ultimo_numero_dps = ultimo_numero_dps + 1,
      updated_at = now()
  WHERE id = 1
  RETURNING serie_dps, ultimo_numero_dps
  INTO v_serie, v_next;

  RETURN jsonb_build_object(
    'serie_dps', v_serie,
    'numero_dps', v_next
  );
END;
$$;

REVOKE ALL ON FUNCTION public.nfse_next_dps_number() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.nfse_next_dps_number() TO authenticated, service_role;

-- 4) RPC administrativa: atualizar parâmetros fiscais dinâmicos
CREATE OR REPLACE FUNCTION public.admin_update_nfse_config(p_config jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_current public.nfse_config_fiscal%ROWTYPE;
  v_ambiente text;
  v_im text;
  v_aliquota numeric(5,2);
  v_taxa numeric(5,2);
  v_serie text;
  v_desc text;
  v_ctrib text;
  v_nbs text;
  v_cnae text;
  v_isentas text[];
  v_updated public.nfse_config_fiscal%ROWTYPE;
BEGIN
  IF NOT public.is_admin()
     AND lower(COALESCE(auth.jwt() ->> 'email', '')) <> 'fepasantander@gmail.com' THEN
    RAISE EXCEPTION 'Acesso negado: apenas administradores podem alterar parâmetros fiscais NFS-e.'
      USING ERRCODE = '42501';
  END IF;

  IF p_config IS NULL OR jsonb_typeof(p_config) <> 'object' THEN
    RAISE EXCEPTION 'Parâmetro p_config inválido.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.nfse_config_fiscal (id)
  VALUES (1)
  ON CONFLICT (id) DO NOTHING;

  SELECT * INTO v_current FROM public.nfse_config_fiscal WHERE id = 1 FOR UPDATE;

  -- Trava dura de ambiente na v1.37.0 (somente homologacao / Produção Restrita)
  IF p_config ? 'ambiente' THEN
    v_ambiente := lower(trim(COALESCE(p_config ->> 'ambiente', '')));
    IF v_ambiente <> 'homologacao' THEN
      RAISE EXCEPTION 'production_locked_in_v1370: Ambiente fiscal travado em homologacao nesta versão.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  v_im := CASE
    WHEN p_config ? 'emitente_inscricao_municipal' THEN NULLIF(trim(COALESCE(p_config ->> 'emitente_inscricao_municipal', '')), '')
    ELSE v_current.emitente_inscricao_municipal
  END;

  v_aliquota := CASE
    WHEN p_config ? 'aliquota_simples_nacional' THEN (p_config ->> 'aliquota_simples_nacional')::numeric(5,2)
    ELSE v_current.aliquota_simples_nacional
  END;
  IF v_aliquota < 0 OR v_aliquota > 33 THEN
    RAISE EXCEPTION 'Alíquota do Simples Nacional deve estar entre 0%% e 33%%.' USING ERRCODE = '22023';
  END IF;

  v_taxa := CASE
    WHEN p_config ? 'taxa_intermediacao_padrao_pct' THEN (p_config ->> 'taxa_intermediacao_padrao_pct')::numeric(5,2)
    ELSE v_current.taxa_intermediacao_padrao_pct
  END;
  IF v_taxa < 0 OR v_taxa > 50 THEN
    RAISE EXCEPTION 'Taxa padrão de intermediação deve estar entre 0%% e 50%%.' USING ERRCODE = '22023';
  END IF;

  v_serie := CASE
    WHEN p_config ? 'serie_dps' THEN regexp_replace(COALESCE(p_config ->> 'serie_dps', ''), '\D', '', 'g')
    ELSE v_current.serie_dps
  END;
  IF length(v_serie) < 1 OR length(v_serie) > 5 THEN
    RAISE EXCEPTION 'Série DPS deve conter entre 1 e 5 dígitos numéricos.' USING ERRCODE = '22023';
  END IF;

  v_desc := CASE
    WHEN p_config ? 'descricao_padrao' THEN trim(COALESCE(p_config ->> 'descricao_padrao', ''))
    ELSE v_current.descricao_padrao
  END;
  IF length(v_desc) < 10 THEN
    RAISE EXCEPTION 'Descrição padrão do serviço deve conter ao menos 10 caracteres.' USING ERRCODE = '22023';
  END IF;

  v_ctrib := CASE
    WHEN p_config ? 'codigo_tributacao_nacional' THEN regexp_replace(COALESCE(p_config ->> 'codigo_tributacao_nacional', ''), '\D', '', 'g')
    ELSE v_current.codigo_tributacao_nacional
  END;
  IF length(v_ctrib) <> 6 THEN
    RAISE EXCEPTION 'Código de Tributação Nacional (cTribNac) deve possuir 6 dígitos (ex.: 100202).' USING ERRCODE = '22023';
  END IF;

  v_nbs := CASE
    WHEN p_config ? 'codigo_nbs' THEN regexp_replace(COALESCE(p_config ->> 'codigo_nbs', ''), '\D', '', 'g')
    ELSE v_current.codigo_nbs
  END;
  IF length(v_nbs) <> 9 THEN
    RAISE EXCEPTION 'Código NBS (cNBS) deve possuir 9 dígitos (ex.: 102010000).' USING ERRCODE = '22023';
  END IF;

  v_cnae := CASE
    WHEN p_config ? 'cnae_intermediacao' THEN regexp_replace(COALESCE(p_config ->> 'cnae_intermediacao', ''), '\D', '', 'g')
    ELSE v_current.cnae_intermediacao
  END;
  IF length(v_cnae) <> 7 THEN
    RAISE EXCEPTION 'CNAE deve possuir 7 dígitos (ex.: 7490104).' USING ERRCODE = '22023';
  END IF;

  IF p_config ? 'categorias_isentas' AND jsonb_typeof(p_config -> 'categorias_isentas') = 'array' THEN
    SELECT COALESCE(array_agg(DISTINCT lower(trim(val))), ARRAY['arte_cultura']::text[])
    INTO v_isentas
    FROM jsonb_array_elements_text(p_config -> 'categorias_isentas') AS t(val)
    WHERE trim(val) <> '';
    IF NOT ('arte_cultura' = ANY(v_isentas)) THEN
      v_isentas := array_append(v_isentas, 'arte_cultura');
    END IF;
  ELSE
    v_isentas := v_current.categorias_isentas;
  END IF;

  UPDATE public.nfse_config_fiscal
  SET ambiente = 'homologacao',
      emitente_inscricao_municipal = v_im,
      aliquota_simples_nacional = v_aliquota,
      taxa_intermediacao_padrao_pct = v_taxa,
      serie_dps = v_serie,
      descricao_padrao = v_desc,
      codigo_tributacao_nacional = v_ctrib,
      codigo_nbs = v_nbs,
      cnae_intermediacao = v_cnae,
      categorias_isentas = v_isentas,
      updated_at = now(),
      updated_by = auth.uid()
  WHERE id = 1
  RETURNING * INTO v_updated;

  RETURN to_jsonb(v_updated);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_nfse_config(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_update_nfse_config(jsonb) TO authenticated, service_role;

-- 5) Bucket Privado nfse-docs (XML DPS, XML NFS-e, PDF DANFSe) — leitura estrita Super Admin / service_role
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'nfse-docs',
  'nfse-docs',
  false,
  10485760,
  ARRAY['application/xml', 'text/xml', 'application/pdf', 'application/gzip']
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 10485760,
    allowed_mime_types = ARRAY['application/xml', 'text/xml', 'application/pdf', 'application/gzip'];

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname = 'nfse_docs_super_admin_select'
  ) THEN
    CREATE POLICY nfse_docs_super_admin_select
      ON storage.objects
      FOR SELECT
      TO authenticated
      USING (
        bucket_id = 'nfse-docs'
        AND (
          public.is_strict_super_admin()
          OR lower(COALESCE(auth.jwt() ->> 'email', '')) IN (
            'ubt.servicos@gmail.com',
            'fepasantander@gmail.com',
            'admin@ubt.app'
          )
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname = 'nfse_docs_super_admin_insert'
  ) THEN
    CREATE POLICY nfse_docs_super_admin_insert
      ON storage.objects
      FOR INSERT
      TO authenticated
      WITH CHECK (
        bucket_id = 'nfse-docs'
        AND (
          public.is_strict_super_admin()
          OR lower(COALESCE(auth.jwt() ->> 'email', '')) IN (
            'ubt.servicos@gmail.com',
            'fepasantander@gmail.com',
            'admin@ubt.app'
          )
        )
      );
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
