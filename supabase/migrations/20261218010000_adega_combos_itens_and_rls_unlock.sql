-- =============================================================================
-- v1.53.0: Adegas — Combos Estruturados (combo_itens), Média de Preços
-- (produto_padrao_id / nome_normalizado) e Desbloqueio RLS Vitrine & Extrato
-- 100% DDL pura (ZERO seeds de lojas, usuários ou produtos de teste).
-- =============================================================================

-- 1. Colunas opcionais para Combos Estruturados e Preço Médio em Adegas
ALTER TABLE public.prestador_adega_cardapio_config
  ADD COLUMN IF NOT EXISTS combo_itens jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS produto_padrao_id uuid,
  ADD COLUMN IF NOT EXISTS nome_normalizado text;

ALTER TABLE public.adega_catalogo_itens
  ADD COLUMN IF NOT EXISTS combo_itens jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS nome_normalizado text;

CREATE INDEX IF NOT EXISTS idx_prestador_adega_cardapio_nome_norm
  ON public.prestador_adega_cardapio_config (nome_normalizado)
  WHERE ativo = true;

CREATE INDEX IF NOT EXISTS idx_prestador_adega_cardapio_produto_padrao
  ON public.prestador_adega_cardapio_config (produto_padrao_id)
  WHERE ativo = true;

CREATE INDEX IF NOT EXISTS idx_adega_catalogo_itens_nome_norm
  ON public.adega_catalogo_itens (nome_normalizado);

-- 2. Desbloqueio RLS da Vitrine Pública de Adegas (paridade exata com prestador_pizza)
-- Permite que qualquer cliente autenticado visualize adegas aprovadas e online.
DROP POLICY IF EXISTS prestador_adega_select_own_or_admin ON public.prestador_adega;
DROP POLICY IF EXISTS prestador_adega_select_own_admin_or_public_online ON public.prestador_adega;

CREATE POLICY prestador_adega_select_own_admin_or_public_online
  ON public.prestador_adega
  FOR SELECT
  TO authenticated
  USING (
    (user_id = auth.uid())
    OR public.is_admin()
    OR ((kyc_status = 'approved'::text) AND (online = true))
  );

-- 3. RLS de leitura dos itens do pedido de Adega para membros autorizados do Estabelecimento
DROP POLICY IF EXISTS estab_members_select_adega_pedido_itens ON public.adega_pedido_itens;

CREATE POLICY estab_members_select_adega_pedido_itens
  ON public.adega_pedido_itens
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.adega_pedidos p
      WHERE p.id = adega_pedido_itens.pedido_id
        AND public.is_establishment_operator_for_owner(p.prestador_id, 'adegas'::text)
    )
  );

-- 4. RLS de leitura de NFS-e (tabela e PDF DANFSe no bucket nfse-docs) para o Estabelecimento titular
DROP POLICY IF EXISTS nfse_emissoes_establishment_select ON public.nfse_emissoes;

CREATE POLICY nfse_emissoes_establishment_select
  ON public.nfse_emissoes
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.adega_pedidos ap
      WHERE ap.id::text = nfse_emissoes.origem_id::text
        AND (
          ap.prestador_id = auth.uid()
          OR public.is_establishment_operator_for_owner(ap.prestador_id, 'adegas'::text)
        )
    )
    OR EXISTS (
      SELECT 1
      FROM public.pizza_pedidos pp
      WHERE pp.id::text = nfse_emissoes.origem_id::text
        AND (
          pp.prestador_id = auth.uid()
          OR public.is_establishment_operator_for_owner(pp.prestador_id, 'pizzas'::text)
        )
    )
  );

DROP POLICY IF EXISTS nfse_docs_establishment_select ON storage.objects;

CREATE POLICY nfse_docs_establishment_select
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'nfse-docs'
    AND EXISTS (
      SELECT 1
      FROM public.nfse_emissoes ne
      WHERE ne.danfse_pdf_path = storage.objects.name
        AND (
          EXISTS (
            SELECT 1
            FROM public.adega_pedidos ap
            WHERE ap.id::text = ne.origem_id::text
              AND (
                ap.prestador_id = auth.uid()
                OR public.is_establishment_operator_for_owner(ap.prestador_id, 'adegas'::text)
              )
          )
          OR EXISTS (
            SELECT 1
            FROM public.pizza_pedidos pp
            WHERE pp.id::text = ne.origem_id::text
              AND (
                pp.prestador_id = auth.uid()
                OR public.is_establishment_operator_for_owner(pp.prestador_id, 'pizzas'::text)
              )
          )
        )
    )
  );

NOTIFY pgrst, 'reload schema';
