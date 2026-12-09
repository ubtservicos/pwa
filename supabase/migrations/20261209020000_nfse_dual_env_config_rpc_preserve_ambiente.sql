-- v1.38.0 — Prepara admin_update_nfse_config para operar em modo dual-ambiente (homologacao | producao)
-- sem jamais reescrever o campo ambiente da tabela singleton pelo frontend (ambiente controlado por DBA + secret NFSE_AMBIENTE).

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

  -- Trava fail-closed: o formulário do Admin nunca pode trocar o ambiente fiscal do banco
  IF p_config ? 'ambiente' THEN
    v_ambiente := lower(trim(COALESCE(p_config ->> 'ambiente', '')));
    IF v_ambiente <> '' AND v_ambiente <> v_current.ambiente THEN
      RAISE EXCEPTION 'nfse_environment_mismatch: Alteração de ambiente fiscal via UI bloqueada (atual=%, solicitado=%).', v_current.ambiente, v_ambiente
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
  SET ambiente = v_current.ambiente,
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

NOTIFY pgrst, 'reload schema';
