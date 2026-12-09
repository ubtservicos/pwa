-- v1.39.0 — Motor Mercado Pago Delivery (Frete 100% Estabelecimento, Taxa UBT Dinâmica sobre Produtos)
-- + Vínculo & Status de Emissão Automática de NFS-e na Conclusão de Pedido Pago
-- 100% idempotente; preserva integralmente ambiente, aliquota_simples_nacional, ultimo_numero_dps e dados existentes.

-- 1) Colunas de segregação produtos vs frete e taxa aplicada em public.pagamentos_split
ALTER TABLE public.pagamentos_split
  ADD COLUMN IF NOT EXISTS subtotal_produtos numeric(12,2),
  ADD COLUMN IF NOT EXISTS taxa_entrega numeric(12,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS taxa_ubt_pct_aplicada numeric(5,2) NOT NULL DEFAULT 10.00;

UPDATE public.pagamentos_split
SET subtotal_produtos = COALESCE(base_amount, total_amount)
WHERE subtotal_produtos IS NULL;

-- 2) Colunas de comissão UBT e despacho automático NFS-e em public.pizza_pedidos e public.adega_pedidos
ALTER TABLE public.pizza_pedidos
  ADD COLUMN IF NOT EXISTS taxa_ubt_pct_aplicada numeric(5,2),
  ADD COLUMN IF NOT EXISTS taxa_ubt_valor numeric(12,2),
  ADD COLUMN IF NOT EXISTS nfse_emissao_id uuid REFERENCES public.nfse_emissoes(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS nfse_dispatch_status text NOT NULL DEFAULT 'not_eligible';

ALTER TABLE public.adega_pedidos
  ADD COLUMN IF NOT EXISTS taxa_ubt_pct_aplicada numeric(5,2),
  ADD COLUMN IF NOT EXISTS taxa_ubt_valor numeric(12,2),
  ADD COLUMN IF NOT EXISTS nfse_emissao_id uuid REFERENCES public.nfse_emissoes(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS nfse_dispatch_status text NOT NULL DEFAULT 'not_eligible';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'pizza_pedidos_nfse_dispatch_status_check'
      AND conrelid = 'public.pizza_pedidos'::regclass
  ) THEN
    ALTER TABLE public.pizza_pedidos
      ADD CONSTRAINT pizza_pedidos_nfse_dispatch_status_check
      CHECK (nfse_dispatch_status IN ('not_eligible', 'queued', 'authorized', 'cancelled', 'pending_tomador_cpf', 'exempt', 'error'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'adega_pedidos_nfse_dispatch_status_check'
      AND conrelid = 'public.adega_pedidos'::regclass
  ) THEN
    ALTER TABLE public.adega_pedidos
      ADD CONSTRAINT adega_pedidos_nfse_dispatch_status_check
      CHECK (nfse_dispatch_status IN ('not_eligible', 'queued', 'authorized', 'cancelled', 'pending_tomador_cpf', 'exempt', 'error'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_pizza_pedidos_nfse_dispatch_pending
  ON public.pizza_pedidos (nfse_dispatch_status)
  WHERE nfse_dispatch_status IN ('queued', 'pending_tomador_cpf', 'error');

CREATE INDEX IF NOT EXISTS idx_adega_pedidos_nfse_dispatch_pending
  ON public.adega_pedidos (nfse_dispatch_status)
  WHERE nfse_dispatch_status IN ('queued', 'pending_tomador_cpf', 'error');

-- 3) Sincronizar taxa_intermediacao_padrao_pct (nfse_config_fiscal) -> platform_financial_settings em admin_update_nfse_config
-- Mantendo integralmente a trava fail-closed sobre o campo ambiente.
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
  v_pfs public.platform_financial_settings%ROWTYPE;
  v_sub_pct_sum numeric(5,2);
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

  -- Unificação dinâmica: sincroniza ubt_total_fee_percent em platform_financial_settings quando alterado
  IF p_config ? 'taxa_intermediacao_padrao_pct' THEN
    SELECT * INTO v_pfs FROM public.platform_financial_settings WHERE id = 1 FOR UPDATE;
    IF FOUND THEN
      v_sub_pct_sum := COALESCE(v_pfs.premio_trabalhador_percent, 0.50)
        + COALESCE(v_pfs.premio_consumidor_percent, 0.50)
        + COALESCE(v_pfs.godparent_tomador_percent, 0.50)
        + COALESCE(v_pfs.godparent_prestador_percent, 0.50)
        + COALESCE(v_pfs.associacao_percent, 0.50);

      UPDATE public.platform_financial_settings
      SET ubt_total_fee_percent = v_taxa,
          ubt_profit_percent = GREATEST(0.00, round((v_taxa - v_sub_pct_sum)::numeric, 2)),
          updated_at = now(),
          updated_by = auth.uid()
      WHERE id = 1;
    END IF;
  END IF;

  RETURN to_jsonb(v_updated);
END;
$$;

-- 4) Atualizar populate_split_ledger_for_payment(p_pagamento_id) para operar com:
--    - Base de comissão exclusiva em subtotal_produtos (excluindo taxa_entrega / frete!)
--    - Soma exata dos 6 lançamentos === application_fee_amount (ou round(subtotal_produtos * taxa_ubt_pct / 100, 2))
--    - Funciona para QUALQUER taxa_ubt_pct_aplicada configurada dinamicamente (ex.: 8%, 10%, 12%, 15%)
CREATE OR REPLACE FUNCTION public.populate_split_ledger_for_payment(p_pagamento_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_ps public.pagamentos_split%ROWTYPE;
  v_cfg public.platform_financial_settings%ROWTYPE;
  v_nfse_taxa numeric(5,2);
  v_commission_base numeric(12,2);
  v_fee_pct numeric(5,2);
  v_target_total numeric(12,2);

  v_sub_pct_sum numeric(10,4);
  v_scale numeric(10,6) := 1.0;
  v_eff_premio_trab_pct numeric(5,2);
  v_eff_premio_cons_pct numeric(5,2);
  v_eff_gp_tomador_pct numeric(5,2);
  v_eff_gp_prestador_pct numeric(5,2);
  v_eff_assoc_pct numeric(5,2);
  v_eff_ubt_profit_pct numeric(5,2);

  v_premio_trab numeric(12,2);
  v_premio_cons numeric(12,2);
  v_gp_tomador numeric(12,2);
  v_gp_prestador numeric(12,2);
  v_assoc_amt numeric(12,2);
  v_ubt_lucro numeric(12,2);

  v_br_ts timestamp;
  v_competencia text;
  v_next_month date;
  v_caixinhas_date date;
  v_third_party_date date;

  -- Resolução Padrinho Tomador
  v_gp_tomador_id uuid;
  v_gp_tomador_nome text;
  v_gp_tomador_pix text;
  v_gp_tomador_cat text;
  v_gp_tomador_tipo text;
  v_gp_tomador_btype text;
  v_gp_tomador_label text;
  v_gp_tomador_status text;

  -- Resolução Padrinho Prestador
  v_gp_prestador_id uuid;
  v_gp_prestador_nome text;
  v_gp_prestador_pix text;
  v_gp_prestador_cat text;
  v_gp_prestador_tipo text;
  v_gp_prestador_btype text;
  v_gp_prestador_label text;
  v_gp_prestador_status text;

  -- Resolução Associação do Prestador
  v_assoc_id uuid;
  v_assoc_nome text;
  v_assoc_pix text;
  v_assoc_cat text;
  v_assoc_tipo text;
  v_assoc_btype text;
  v_assoc_label text;
  v_assoc_status text;

  v_inserted int := 0;
  v_step int := 0;
BEGIN
  IF p_pagamento_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'null_pagamento_id', 'inserted', 0);
  END IF;

  SELECT * INTO v_ps
  FROM public.pagamentos_split
  WHERE id = p_pagamento_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'payment_not_found', 'inserted', 0);
  END IF;

  -- Só gera ledger para pagamentos aprovados
  IF lower(COALESCE(v_ps.status, '')) <> 'approved' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'payment_not_approved', 'status', v_ps.status, 'inserted', 0);
  END IF;

  SELECT * INTO v_cfg
  FROM public.platform_financial_settings
  WHERE id = 1;

  IF NOT FOUND THEN
    v_cfg.ubt_total_fee_percent := 10.00;
    v_cfg.ubt_profit_percent := 7.50;
    v_cfg.premio_trabalhador_percent := 0.50;
    v_cfg.premio_consumidor_percent := 0.50;
    v_cfg.godparent_tomador_percent := 0.50;
    v_cfg.godparent_prestador_percent := 0.50;
    v_cfg.associacao_percent := 0.50;
    v_cfg.caixinhas_payout_day := 10;
    v_cfg.third_party_payout_day := 15;
  END IF;

  SELECT taxa_intermediacao_padrao_pct INTO v_nfse_taxa
  FROM public.nfse_config_fiscal
  WHERE id = 1;

  -- Base de comissão exclusiva sobre subtotal_produtos (frete / taxa_entrega NUNCA entra na comissão UBT)
  v_commission_base := round(COALESCE(v_ps.subtotal_produtos, v_ps.base_amount, v_ps.total_amount)::numeric, 2);
  IF v_commission_base IS NULL OR v_commission_base <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_base_amount', 'inserted', 0);
  END IF;

  v_fee_pct := COALESCE(v_ps.taxa_ubt_pct_aplicada, v_nfse_taxa, v_cfg.ubt_total_fee_percent, 10.00);

  -- Datas e competência em America/Sao_Paulo
  v_br_ts := COALESCE(v_ps.created_at, now()) AT TIME ZONE 'America/Sao_Paulo';
  v_competencia := to_char(v_br_ts, 'YYYY-MM');
  v_next_month := (date_trunc('month', v_br_ts)::date + INTERVAL '1 month')::date;
  v_caixinhas_date := public.calc_next_business_day(
    EXTRACT(YEAR FROM v_next_month)::int,
    EXTRACT(MONTH FROM v_next_month)::int,
    v_cfg.caixinhas_payout_day
  );
  v_third_party_date := public.calc_next_business_day(
    EXTRACT(YEAR FROM v_next_month)::int,
    EXTRACT(MONTH FROM v_next_month)::int,
    v_cfg.third_party_payout_day
  );

  -- Alvo exato = application_fee_amount gravado (se > 0) ou percentual dinâmico sobre subtotal_produtos
  IF v_ps.application_fee_amount IS NOT NULL AND v_ps.application_fee_amount > 0 THEN
    v_target_total := round(v_ps.application_fee_amount::numeric, 2);
  ELSE
    v_target_total := round((v_commission_base * (v_fee_pct / 100.0))::numeric, 2);
  END IF;

  v_sub_pct_sum := COALESCE(v_cfg.premio_trabalhador_percent, 0.50)
    + COALESCE(v_cfg.premio_consumidor_percent, 0.50)
    + COALESCE(v_cfg.godparent_tomador_percent, 0.50)
    + COALESCE(v_cfg.godparent_prestador_percent, 0.50)
    + COALESCE(v_cfg.associacao_percent, 0.50);

  IF v_sub_pct_sum > 0 AND v_fee_pct < v_sub_pct_sum THEN
    v_scale := v_fee_pct / v_sub_pct_sum;
  ELSE
    v_scale := 1.0;
  END IF;

  v_eff_premio_trab_pct := round((COALESCE(v_cfg.premio_trabalhador_percent, 0.50) * v_scale)::numeric, 2);
  v_eff_premio_cons_pct := round((COALESCE(v_cfg.premio_consumidor_percent, 0.50) * v_scale)::numeric, 2);
  v_eff_gp_tomador_pct := round((COALESCE(v_cfg.godparent_tomador_percent, 0.50) * v_scale)::numeric, 2);
  v_eff_gp_prestador_pct := round((COALESCE(v_cfg.godparent_prestador_percent, 0.50) * v_scale)::numeric, 2);
  v_eff_assoc_pct := round((COALESCE(v_cfg.associacao_percent, 0.50) * v_scale)::numeric, 2);
  v_eff_ubt_profit_pct := GREATEST(
    0.00,
    round((v_fee_pct - (v_eff_premio_trab_pct + v_eff_premio_cons_pct + v_eff_gp_tomador_pct + v_eff_gp_prestador_pct + v_eff_assoc_pct))::numeric, 2)
  );

  -- Distribuição em centavos respeitando os valores gravados em pagamentos_split ou recalculando com resíduo exato em ubt_lucro
  v_premio_trab := round((v_commission_base * (v_eff_premio_trab_pct / 100.0))::numeric, 2);
  v_premio_cons := round((v_commission_base * (v_eff_premio_cons_pct / 100.0))::numeric, 2);
  v_gp_tomador := round((v_commission_base * (v_eff_gp_tomador_pct / 100.0))::numeric, 2);
  v_gp_prestador := round((v_commission_base * (v_eff_gp_prestador_pct / 100.0))::numeric, 2);
  v_assoc_amt := round((v_commission_base * (v_eff_assoc_pct / 100.0))::numeric, 2);

  -- Garante soma exata das 6 linhas === v_target_total sem buckets negativos
  IF (v_premio_trab + v_premio_cons + v_gp_tomador + v_gp_prestador + v_assoc_amt) > v_target_total THEN
    v_premio_trab := round((v_target_total * 0.20)::numeric, 2);
    v_premio_cons := round((v_target_total * 0.20)::numeric, 2);
    v_gp_tomador := round((v_target_total * 0.20)::numeric, 2);
    v_gp_prestador := round((v_target_total * 0.20)::numeric, 2);
    v_assoc_amt := GREATEST(0.00, round((v_target_total - (v_premio_trab + v_premio_cons + v_gp_tomador + v_gp_prestador))::numeric, 2));
    v_ubt_lucro := 0.00;
  ELSE
    v_ubt_lucro := round(
      (v_target_total - (v_premio_trab + v_premio_cons + v_gp_tomador + v_gp_prestador + v_assoc_amt))::numeric,
      2
    );
  END IF;

  -- 1) Resolver Padrinho do Tomador
  v_gp_tomador_id := v_ps.godparent_tomador_id;
  IF v_gp_tomador_id IS NULL AND v_ps.tomador_id IS NOT NULL THEN
    SELECT u.padrinho_id INTO v_gp_tomador_id
    FROM public.usuarios u
    WHERE u.id = v_ps.tomador_id
    LIMIT 1;
  END IF;

  IF v_gp_tomador_id IS NOT NULL THEN
    SELECT
      COALESCE(NULLIF(trim(u.nome), ''), NULLIF(trim(u.email), ''), 'Padrinho do Tomador'),
      NULLIF(trim(u.chave_pix), '')
    INTO v_gp_tomador_nome, v_gp_tomador_pix
    FROM public.usuarios u
    WHERE u.id = v_gp_tomador_id
    LIMIT 1;

    IF FOUND THEN
      v_gp_tomador_cat := 'apadrinhados';
      v_gp_tomador_tipo := 'pix';
      v_gp_tomador_btype := 'usuario';
      v_gp_tomador_label := v_gp_tomador_nome;
      v_gp_tomador_status := CASE WHEN v_gp_tomador_pix IS NOT NULL THEN 'pendente' ELSE 'contingenciado' END;
    ELSE
      v_gp_tomador_id := NULL;
    END IF;
  END IF;

  IF v_gp_tomador_id IS NULL THEN
    v_gp_tomador_cat := 'desapadrinhados';
    v_gp_tomador_tipo := 'caixinhas';
    v_gp_tomador_btype := 'ubt_caixinha';
    v_gp_tomador_label := 'Caixinha Desapadrinhados';
    v_gp_tomador_status := 'pendente';
  END IF;

  -- 2) Resolver Padrinho do Prestador
  v_gp_prestador_id := v_ps.godparent_prestador_id;
  IF v_gp_prestador_id IS NULL AND v_ps.provider_id IS NOT NULL THEN
    SELECT u.padrinho_id INTO v_gp_prestador_id
    FROM public.usuarios u
    WHERE u.id = v_ps.provider_id
    LIMIT 1;
  END IF;

  IF v_gp_prestador_id IS NOT NULL THEN
    SELECT
      COALESCE(NULLIF(trim(u.nome), ''), NULLIF(trim(u.email), ''), 'Padrinho do Prestador'),
      NULLIF(trim(u.chave_pix), '')
    INTO v_gp_prestador_nome, v_gp_prestador_pix
    FROM public.usuarios u
    WHERE u.id = v_gp_prestador_id
    LIMIT 1;

    IF FOUND THEN
      v_gp_prestador_cat := 'apadrinhados';
      v_gp_prestador_tipo := 'pix';
      v_gp_prestador_btype := 'usuario';
      v_gp_prestador_label := v_gp_prestador_nome;
      v_gp_prestador_status := CASE WHEN v_gp_prestador_pix IS NOT NULL THEN 'pendente' ELSE 'contingenciado' END;
    ELSE
      v_gp_prestador_id := NULL;
    END IF;
  END IF;

  IF v_gp_prestador_id IS NULL THEN
    v_gp_prestador_cat := 'desapadrinhados';
    v_gp_prestador_tipo := 'caixinhas';
    v_gp_prestador_btype := 'ubt_caixinha';
    v_gp_prestador_label := 'Caixinha Desapadrinhados';
    v_gp_prestador_status := 'pendente';
  END IF;

  -- 3) Resolver Associação do Prestador (entity_id -> usuarios.associacao_id -> provider_associations)
  v_assoc_id := v_ps.entity_id;
  IF v_assoc_id IS NULL AND v_ps.provider_id IS NOT NULL THEN
    SELECT u.associacao_id INTO v_assoc_id
    FROM public.usuarios u
    WHERE u.id = v_ps.provider_id
    LIMIT 1;
  END IF;

  IF v_assoc_id IS NULL AND v_ps.provider_id IS NOT NULL THEN
    SELECT pa.association_id INTO v_assoc_id
    FROM public.provider_associations pa
    WHERE pa.provider_id = v_ps.provider_id
      AND pa.association_id IS NOT NULL
    ORDER BY pa.created_at DESC NULLS LAST
    LIMIT 1;
  END IF;

  IF v_assoc_id IS NOT NULL THEN
    SELECT
      COALESCE(NULLIF(trim(a.nome), ''), NULLIF(trim(a.name), ''), 'Associação'),
      NULLIF(trim(a.chave_pix), '')
    INTO v_assoc_nome, v_assoc_pix
    FROM public.associations a
    WHERE a.id = v_assoc_id
    LIMIT 1;

    IF FOUND THEN
      v_assoc_cat := 'associacao';
      v_assoc_tipo := 'pix';
      v_assoc_btype := 'associacao';
      v_assoc_label := v_assoc_nome;
      v_assoc_status := CASE WHEN v_assoc_pix IS NOT NULL THEN 'pendente' ELSE 'contingenciado' END;

      IF v_ps.entity_id IS NULL OR COALESCE(v_ps.status_repasse_entity, 'nao_aplicavel') = 'nao_aplicavel' THEN
        UPDATE public.pagamentos_split
        SET
          entity_id = COALESCE(entity_id, v_assoc_id),
          status_repasse_entity = CASE WHEN v_assoc_pix IS NOT NULL THEN 'pendente_repasse' ELSE 'contingenciado' END
        WHERE id = v_ps.id;
      END IF;
    ELSE
      v_assoc_id := NULL;
    END IF;
  END IF;

  IF v_assoc_id IS NULL THEN
    v_assoc_cat := 'sem-associacao';
    v_assoc_tipo := 'caixinhas';
    v_assoc_btype := 'ubt_caixinha';
    v_assoc_label := 'Caixinha Sem Associação de Trabalhadores';
    v_assoc_status := 'pendente';
  END IF;

  -- Inserir exatamente as 6 linhas (idempotente via UNIQUE(pagamento_id, role_origem))
  INSERT INTO public.split_ledger_entries (
    pagamento_id, competencia, categoria, tipo_repasse, beneficiary_type,
    beneficiary_user_id, beneficiary_association_id, beneficiary_label,
    role_origem, percent_applied, amount, expected_payout_date, status
  )
  VALUES
    (
      v_ps.id, v_competencia, 'ubt-lucro', 'retido_ubt', 'ubt_main',
      NULL, NULL, 'Conta Principal UBT (Lucro)',
      'ubt_lucro', v_eff_ubt_profit_pct, v_ubt_lucro, v_br_ts::date, 'retido_ubt'
    ),
    (
      v_ps.id, v_competencia, 'premio-trabalhador', 'caixinhas', 'ubt_caixinha',
      NULL, NULL, 'Caixinha Prêmio-Trabalhador',
      'premio_trabalhador', v_eff_premio_trab_pct, v_premio_trab, v_caixinhas_date, 'pendente'
    ),
    (
      v_ps.id, v_competencia, 'premio-consumidor', 'caixinhas', 'ubt_caixinha',
      NULL, NULL, 'Caixinha Prêmio-Consumidor',
      'premio_consumidor', v_eff_premio_cons_pct, v_premio_cons, v_caixinhas_date, 'pendente'
    ),
    (
      v_ps.id, v_competencia, v_gp_tomador_cat, v_gp_tomador_tipo, v_gp_tomador_btype,
      v_gp_tomador_id, NULL, v_gp_tomador_label,
      'padrinho_tomador', v_eff_gp_tomador_pct, v_gp_tomador, v_third_party_date, v_gp_tomador_status
    ),
    (
      v_ps.id, v_competencia, v_gp_prestador_cat, v_gp_prestador_tipo, v_gp_prestador_btype,
      v_gp_prestador_id, NULL, v_gp_prestador_label,
      'padrinho_prestador', v_eff_gp_prestador_pct, v_gp_prestador, v_third_party_date, v_gp_prestador_status
    ),
    (
      v_ps.id, v_competencia, v_assoc_cat, v_assoc_tipo, v_assoc_btype,
      NULL, v_assoc_id, v_assoc_label,
      'associacao', v_eff_assoc_pct, v_assoc_amt, v_third_party_date, v_assoc_status
    )
  ON CONFLICT (pagamento_id, role_origem) DO NOTHING;

  GET DIAGNOSTICS v_step = ROW_COUNT;
  v_inserted := v_inserted + v_step;

  IF v_inserted > 0 THEN
    INSERT INTO public.financial_compliance_logs (
      actor_user_id,
      actor_email,
      actor_role,
      event_type,
      friendly_message,
      entity_type,
      entity_id,
      competencia,
      amount,
      metadata
    )
    VALUES (
      NULL,
      'system@ubtservicos.com.br',
      'system',
      'ledger_generated',
      format(
        'Livro-razão do split gerado (%s lançamentos · competência %s) para serviço %s #%s — Base produtos R$ %s (Frete isento R$ %s) | Cota UBT (%s%%) R$ %s.',
        v_inserted,
        v_competencia,
        COALESCE(v_ps.service_type, 'servico'),
        upper(left(v_ps.service_id::text, 8)),
        to_char(v_commission_base, 'FM999999990D00'),
        to_char(COALESCE(v_ps.taxa_entrega, 0.00), 'FM999999990D00'),
        to_char(v_fee_pct, 'FM990D00'),
        to_char(v_target_total, 'FM999999990D00')
      ),
      'pagamentos_split',
      v_ps.id::text,
      v_competencia,
      v_target_total,
      jsonb_build_object(
        'pagamento_id', v_ps.id,
        'service_type', v_ps.service_type,
        'service_id', v_ps.service_id,
        'subtotal_produtos', v_commission_base,
        'taxa_entrega', COALESCE(v_ps.taxa_entrega, 0.00),
        'taxa_ubt_pct_aplicada', v_fee_pct,
        'base_amount', COALESCE(v_ps.base_amount, v_commission_base),
        'target_ubt_total', v_target_total,
        'ubt_lucro', v_ubt_lucro,
        'premio_trabalhador', v_premio_trab,
        'premio_consumidor', v_premio_cons,
        'padrinho_tomador', v_gp_tomador,
        'padrinho_prestador', v_gp_prestador,
        'associacao', v_assoc_amt,
        'inserted_entries', v_inserted
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'pagamento_id', v_ps.id,
    'competencia', v_competencia,
    'subtotal_produtos', v_commission_base,
    'taxa_entrega', COALESCE(v_ps.taxa_entrega, 0.00),
    'taxa_ubt_pct_aplicada', v_fee_pct,
    'base_amount', COALESCE(v_ps.base_amount, v_commission_base),
    'target_total', v_target_total,
    'inserted', v_inserted
  );
END;
$function$;

NOTIFY pgrst, 'reload schema';
