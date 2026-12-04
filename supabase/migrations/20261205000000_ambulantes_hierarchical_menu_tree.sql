-- ============================================================================
-- Migration: 20261205000000_ambulantes_hierarchical_menu_tree.sql
-- Version:   v1.23.0-ambulantes-single-col-typography-and-hierarchical-menu-tree
-- Goals:
--   1. Create public.ambulante_menu_tree (3-level hierarchy: Categoria ->
--      Sub-categoria/Item -> Sub-sub-categoria/Opcao) supporting canonical
--      global nodes (prestador_id IS NULL) and provider-added custom nodes
--      (prestador_id = auth.uid()) with full RLS.
--   2. Create public.prestador_ambulante_menu_config for per-provider overrides
--      (nome_custom, subtitulo_custom, preco_venda, ativo) at all 3 levels
--      without mutating canonical global rows.
--   3. Normalize 'Itens de Praia' in public.ambulante_cardapios_padrao removing
--      parentheses from the title.
--   4. Idempotent canonical seed of exactly 53 nodes across 8 categories:
--      - Level 1 (Categorias): 8
--      - Level 2 (Sub-categorias / Itens): 35
--      - Level 3 (Sub-sub-categorias / Opções): 10
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Table: public.ambulante_menu_tree
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ambulante_menu_tree (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestador_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES public.ambulante_menu_tree(id) ON DELETE CASCADE,
  categoria_slug text NOT NULL,
  nivel smallint NOT NULL CHECK (nivel IN (1, 2, 3)),
  slug text NOT NULL,
  nome text NOT NULL,
  subtitulo text,
  tipo_selecao text NOT NULL DEFAULT 'item'
    CHECK (tipo_selecao IN ('categoria', 'grupo_unico', 'grupo_multiplo', 'item', 'opcao')),
  preco_sugerido numeric(10,2) NOT NULL DEFAULT 0,
  ordem int NOT NULL DEFAULT 0,
  ativo_padrao boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_ambulante_menu_tree_canonical_unique
  ON public.ambulante_menu_tree (
    categoria_slug,
    nivel,
    COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid),
    slug
  )
  WHERE prestador_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_ambulante_menu_tree_provider_lookup
  ON public.ambulante_menu_tree (prestador_id, categoria_slug, parent_id);

CREATE INDEX IF NOT EXISTS idx_ambulante_menu_tree_parent_id
  ON public.ambulante_menu_tree (parent_id);

ALTER TABLE public.ambulante_menu_tree ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ambulante_menu_tree_select_all ON public.ambulante_menu_tree;
CREATE POLICY ambulante_menu_tree_select_all
  ON public.ambulante_menu_tree
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS ambulante_menu_tree_insert_own_or_admin ON public.ambulante_menu_tree;
CREATE POLICY ambulante_menu_tree_insert_own_or_admin
  ON public.ambulante_menu_tree
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (prestador_id = auth.uid())
    OR (prestador_id IS NULL AND public.is_admin())
  );

DROP POLICY IF EXISTS ambulante_menu_tree_update_own_or_admin ON public.ambulante_menu_tree;
CREATE POLICY ambulante_menu_tree_update_own_or_admin
  ON public.ambulante_menu_tree
  FOR UPDATE
  TO authenticated
  USING (
    (prestador_id = auth.uid())
    OR (prestador_id IS NULL AND public.is_admin())
  )
  WITH CHECK (
    (prestador_id = auth.uid())
    OR (prestador_id IS NULL AND public.is_admin())
  );

DROP POLICY IF EXISTS ambulante_menu_tree_delete_own_or_admin ON public.ambulante_menu_tree;
CREATE POLICY ambulante_menu_tree_delete_own_or_admin
  ON public.ambulante_menu_tree
  FOR DELETE
  TO authenticated
  USING (
    (prestador_id = auth.uid())
    OR (prestador_id IS NULL AND public.is_admin())
  );

GRANT SELECT ON public.ambulante_menu_tree TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.ambulante_menu_tree TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. Table: public.prestador_ambulante_menu_config
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.prestador_ambulante_menu_config (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestador_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  node_id uuid NOT NULL REFERENCES public.ambulante_menu_tree(id) ON DELETE CASCADE,
  nome_custom text,
  subtitulo_custom text,
  preco_venda numeric(10,2),
  ativo boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT prestador_ambulante_menu_config_unique UNIQUE (prestador_id, node_id)
);

CREATE INDEX IF NOT EXISTS idx_prestador_menu_config_prestador
  ON public.prestador_ambulante_menu_config (prestador_id);

CREATE INDEX IF NOT EXISTS idx_prestador_menu_config_node
  ON public.prestador_ambulante_menu_config (node_id);

ALTER TABLE public.prestador_ambulante_menu_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS prestador_menu_config_select_all ON public.prestador_ambulante_menu_config;
CREATE POLICY prestador_menu_config_select_all
  ON public.prestador_ambulante_menu_config
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS prestador_menu_config_insert_own_or_admin ON public.prestador_ambulante_menu_config;
CREATE POLICY prestador_menu_config_insert_own_or_admin
  ON public.prestador_ambulante_menu_config
  FOR INSERT
  TO authenticated
  WITH CHECK (
    prestador_id = auth.uid()
    OR public.is_admin()
  );

DROP POLICY IF EXISTS prestador_menu_config_update_own_or_admin ON public.prestador_ambulante_menu_config;
CREATE POLICY prestador_menu_config_update_own_or_admin
  ON public.prestador_ambulante_menu_config
  FOR UPDATE
  TO authenticated
  USING (
    prestador_id = auth.uid()
    OR public.is_admin()
  )
  WITH CHECK (
    prestador_id = auth.uid()
    OR public.is_admin()
  );

DROP POLICY IF EXISTS prestador_menu_config_delete_own_or_admin ON public.prestador_ambulante_menu_config;
CREATE POLICY prestador_menu_config_delete_own_or_admin
  ON public.prestador_ambulante_menu_config
  FOR DELETE
  TO authenticated
  USING (
    prestador_id = auth.uid()
    OR public.is_admin()
  );

GRANT SELECT ON public.prestador_ambulante_menu_config TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.prestador_ambulante_menu_config TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. Normalize 'Itens de Praia' in public.ambulante_cardapios_padrao
-- ----------------------------------------------------------------------------
UPDATE public.ambulante_cardapios_padrao
SET name = 'Itens de Praia'
WHERE lower(trim(name)) LIKE 'itens de praia%';

-- ----------------------------------------------------------------------------
-- 4. Idempotent Helper & Canonical Seed (8 L1 + 35 L2 + 10 L3 = 53 Nodes)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._upsert_canonical_ambulante_menu_node(
  p_categoria_slug text,
  p_nivel int,
  p_parent_id uuid,
  p_slug text,
  p_nome text,
  p_subtitulo text,
  p_tipo_selecao text,
  p_preco_sugerido numeric,
  p_ordem int
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
BEGIN
  SELECT id INTO v_id
  FROM public.ambulante_menu_tree
  WHERE prestador_id IS NULL
    AND categoria_slug = p_categoria_slug
    AND nivel = p_nivel::smallint
    AND parent_id IS NOT DISTINCT FROM p_parent_id
    AND slug = p_slug
  LIMIT 1;

  IF v_id IS NOT NULL THEN
    UPDATE public.ambulante_menu_tree
    SET
      nome = p_nome,
      subtitulo = p_subtitulo,
      tipo_selecao = p_tipo_selecao,
      preco_sugerido = p_preco_sugerido,
      ordem = p_ordem,
      ativo_padrao = true,
      updated_at = now()
    WHERE id = v_id;
    RETURN v_id;
  END IF;

  INSERT INTO public.ambulante_menu_tree (
    prestador_id,
    parent_id,
    categoria_slug,
    nivel,
    slug,
    nome,
    subtitulo,
    tipo_selecao,
    preco_sugerido,
    ordem,
    ativo_padrao
  )
  VALUES (
    NULL,
    p_parent_id,
    p_categoria_slug,
    p_nivel::smallint,
    p_slug,
    p_nome,
    p_subtitulo,
    p_tipo_selecao,
    p_preco_sugerido,
    p_ordem,
    true
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

DO $$
DECLARE
  -- Level 1 Categories (8)
  v_cat_acai uuid;
  v_cat_bebidas uuid;
  v_cat_churrasco uuid;
  v_cat_itens_praia uuid;
  v_cat_milho uuid;
  v_cat_porcoes uuid;
  v_cat_sobremesas uuid;
  v_cat_vestuario uuid;

  -- Level 2 Groups with Level 3 children (3 groups)
  v_grp_acai_tamanho uuid;
  v_grp_acai_complementos uuid;
  v_grp_bebidas_batida uuid;
BEGIN
  -- ==========================================================================
  -- 1. Açaí (1 L1 + 2 L2 + 8 L3)
  -- ==========================================================================
  v_cat_acai := public._upsert_canonical_ambulante_menu_node(
    'acai', 1, NULL, 'acai', 'Açaí',
    'Tamanhos e complementos montados na hora', 'categoria', 0, 10
  );

  v_grp_acai_tamanho := public._upsert_canonical_ambulante_menu_node(
    'acai', 2, v_cat_acai, 'tamanho', 'Tamanho',
    'Escolha 1 tamanho', 'grupo_unico', 0, 10
  );
  PERFORM public._upsert_canonical_ambulante_menu_node('acai', 3, v_grp_acai_tamanho, 'pequeno', 'Pequeno', '300 ml', 'opcao', 16.00, 10);
  PERFORM public._upsert_canonical_ambulante_menu_node('acai', 3, v_grp_acai_tamanho, 'medio', 'Médio', '500 ml', 'opcao', 22.00, 20);
  PERFORM public._upsert_canonical_ambulante_menu_node('acai', 3, v_grp_acai_tamanho, 'grande', 'Grande', '700 ml', 'opcao', 28.00, 30);

  v_grp_acai_complementos := public._upsert_canonical_ambulante_menu_node(
    'acai', 2, v_cat_acai, 'complementos', 'Complementos',
    'Selecione quantos desejar', 'grupo_multiplo', 0, 20
  );
  PERFORM public._upsert_canonical_ambulante_menu_node('acai', 3, v_grp_acai_complementos, 'banana', 'Banana', NULL, 'opcao', 2.00, 10);
  PERFORM public._upsert_canonical_ambulante_menu_node('acai', 3, v_grp_acai_complementos, 'morango', 'Morango', NULL, 'opcao', 3.00, 20);
  PERFORM public._upsert_canonical_ambulante_menu_node('acai', 3, v_grp_acai_complementos, 'sucrilhos', 'Sucrilhos', NULL, 'opcao', 2.00, 30);
  PERFORM public._upsert_canonical_ambulante_menu_node('acai', 3, v_grp_acai_complementos, 'leite-em-po', 'Leite em Pó', NULL, 'opcao', 2.50, 40);
  PERFORM public._upsert_canonical_ambulante_menu_node('acai', 3, v_grp_acai_complementos, 'confetes', 'Confetes', NULL, 'opcao', 2.50, 50);

  -- ==========================================================================
  -- 2. Bebidas (1 L1 + 8 L2 + 2 L3)
  -- ==========================================================================
  v_cat_bebidas := public._upsert_canonical_ambulante_menu_node(
    'bebidas', 1, NULL, 'bebidas', 'Bebidas',
    'Água, refrigerantes, cervejas, drinks e batidas', 'categoria', 0, 20
  );

  PERFORM public._upsert_canonical_ambulante_menu_node('bebidas', 2, v_cat_bebidas, 'agua', 'Água', NULL, 'item', 6.00, 10);
  PERFORM public._upsert_canonical_ambulante_menu_node('bebidas', 2, v_cat_bebidas, 'refrigerante', 'Refrigerante', NULL, 'item', 8.00, 20);
  PERFORM public._upsert_canonical_ambulante_menu_node('bebidas', 2, v_cat_bebidas, 'cerveja-brahma', 'Cerveja Brahma', NULL, 'item', 10.00, 30);
  PERFORM public._upsert_canonical_ambulante_menu_node('bebidas', 2, v_cat_bebidas, 'cerveja-heineken', 'Cerveja Heineken', NULL, 'item', 14.00, 40);
  PERFORM public._upsert_canonical_ambulante_menu_node('bebidas', 2, v_cat_bebidas, 'cerveja-sem-alcool', 'Cerveja sem álcool', NULL, 'item', 12.00, 50);
  PERFORM public._upsert_canonical_ambulante_menu_node('bebidas', 2, v_cat_bebidas, 'caipirinha', 'Caipirinha', NULL, 'item', 22.00, 60);
  PERFORM public._upsert_canonical_ambulante_menu_node('bebidas', 2, v_cat_bebidas, 'espanhola', 'Espanhola', NULL, 'item', 24.00, 70);

  v_grp_bebidas_batida := public._upsert_canonical_ambulante_menu_node(
    'bebidas', 2, v_cat_bebidas, 'batida-de-frutas', 'Batida de frutas',
    'Escolha o sabor', 'grupo_unico', 22.00, 80
  );
  PERFORM public._upsert_canonical_ambulante_menu_node('bebidas', 3, v_grp_bebidas_batida, 'maracuja', 'Maracujá', NULL, 'opcao', 22.00, 10);
  PERFORM public._upsert_canonical_ambulante_menu_node('bebidas', 3, v_grp_bebidas_batida, 'morango', 'Morango', NULL, 'opcao', 22.00, 20);

  -- ==========================================================================
  -- 3. Churrasco (1 L1 + 7 L2)
  -- ==========================================================================
  v_cat_churrasco := public._upsert_canonical_ambulante_menu_node(
    'churrasco', 1, NULL, 'churrasco', 'Churrasco',
    'Espetinhos grelhados na brasa', 'categoria', 0, 30
  );

  PERFORM public._upsert_canonical_ambulante_menu_node('churrasco', 2, v_cat_churrasco, 'carne', 'Carne', NULL, 'item', 14.00, 10);
  PERFORM public._upsert_canonical_ambulante_menu_node('churrasco', 2, v_cat_churrasco, 'frango', 'Frango', NULL, 'item', 12.00, 20);
  PERFORM public._upsert_canonical_ambulante_menu_node('churrasco', 2, v_cat_churrasco, 'linguica', 'Linguiça', NULL, 'item', 12.00, 30);
  PERFORM public._upsert_canonical_ambulante_menu_node('churrasco', 2, v_cat_churrasco, 'kafta', 'Kafta', NULL, 'item', 14.00, 40);
  PERFORM public._upsert_canonical_ambulante_menu_node('churrasco', 2, v_cat_churrasco, 'camarao', 'Camarão', NULL, 'item', 22.00, 50);
  PERFORM public._upsert_canonical_ambulante_menu_node('churrasco', 2, v_cat_churrasco, 'queijo', 'Queijo', NULL, 'item', 14.00, 60);
  PERFORM public._upsert_canonical_ambulante_menu_node('churrasco', 2, v_cat_churrasco, 'vegetariano', 'Vegetariano', NULL, 'item', 12.00, 70);

  -- ==========================================================================
  -- 4. Itens de Praia (1 L1 + 2 L2)
  -- ==========================================================================
  v_cat_itens_praia := public._upsert_canonical_ambulante_menu_node(
    'itens-de-praia', 1, NULL, 'itens-de-praia', 'Itens de Praia',
    'Cadeiras, Mesas, Guarda-sóis', 'categoria', 0, 40
  );

  PERFORM public._upsert_canonical_ambulante_menu_node('itens-de-praia', 2, v_cat_itens_praia, 'cadeiras', 'Cadeiras', NULL, 'item', 20.00, 10);
  PERFORM public._upsert_canonical_ambulante_menu_node('itens-de-praia', 2, v_cat_itens_praia, 'guarda-sol', 'Guarda-sol', NULL, 'item', 30.00, 20);

  -- ==========================================================================
  -- 5. Milho (1 L1 + 4 L2)
  -- ==========================================================================
  v_cat_milho := public._upsert_canonical_ambulante_menu_node(
    'milho', 1, NULL, 'milho', 'Milho',
    'Milho verde cozido na hora', 'categoria', 0, 50
  );

  PERFORM public._upsert_canonical_ambulante_menu_node('milho', 2, v_cat_milho, 'com-manteiga', 'Com Manteiga', NULL, 'item', 12.00, 10);
  PERFORM public._upsert_canonical_ambulante_menu_node('milho', 2, v_cat_milho, 'com-bacon', 'Com Bacon', NULL, 'item', 15.00, 20);
  PERFORM public._upsert_canonical_ambulante_menu_node('milho', 2, v_cat_milho, 'com-alho-frito', 'Com Alho frito', NULL, 'item', 14.00, 30);
  PERFORM public._upsert_canonical_ambulante_menu_node('milho', 2, v_cat_milho, 'completo-bacon-alho', 'Completo (Bacon + Alho)', NULL, 'item', 18.00, 40);

  -- ==========================================================================
  -- 6. Porções (1 L1 + 4 L2)
  -- ==========================================================================
  v_cat_porcoes := public._upsert_canonical_ambulante_menu_node(
    'porcoes', 1, NULL, 'porcoes', 'Porções',
    'Fritas, mandioca, peixe e camarão', 'categoria', 0, 60
  );

  PERFORM public._upsert_canonical_ambulante_menu_node('porcoes', 2, v_cat_porcoes, 'fritas', 'Fritas', NULL, 'item', 35.00, 10);
  PERFORM public._upsert_canonical_ambulante_menu_node('porcoes', 2, v_cat_porcoes, 'mandioca', 'Mandioca', NULL, 'item', 35.00, 20);
  PERFORM public._upsert_canonical_ambulante_menu_node('porcoes', 2, v_cat_porcoes, 'peixe', 'Peixe', NULL, 'item', 65.00, 30);
  PERFORM public._upsert_canonical_ambulante_menu_node('porcoes', 2, v_cat_porcoes, 'camarao', 'Camarão', NULL, 'item', 75.00, 40);

  -- ==========================================================================
  -- 7. Sobremesas (1 L1 + 2 L2)
  -- ==========================================================================
  v_cat_sobremesas := public._upsert_canonical_ambulante_menu_node(
    'sobremesas', 1, NULL, 'sobremesas', 'Sobremesas',
    'Bolos no pote e doces artesanais', 'categoria', 0, 70
  );

  PERFORM public._upsert_canonical_ambulante_menu_node('sobremesas', 2, v_cat_sobremesas, 'bolo-no-pote', 'Bolo no pote', NULL, 'item', 14.00, 10);
  PERFORM public._upsert_canonical_ambulante_menu_node('sobremesas', 2, v_cat_sobremesas, 'brigadeiro', 'Brigadeiro', NULL, 'item', 6.00, 20);

  -- ==========================================================================
  -- 8. Vestuário (1 L1 + 6 L2)
  -- ==========================================================================
  v_cat_vestuario := public._upsert_canonical_ambulante_menu_node(
    'vestuario', 1, NULL, 'vestuario', 'Vestuário',
    'Moda praia, cangas, chapéus e óculos', 'categoria', 0, 80
  );

  PERFORM public._upsert_canonical_ambulante_menu_node('vestuario', 2, v_cat_vestuario, 'biquinis', 'Biquínis', NULL, 'item', 80.00, 10);
  PERFORM public._upsert_canonical_ambulante_menu_node('vestuario', 2, v_cat_vestuario, 'maios', 'Maiôs', NULL, 'item', 95.00, 20);
  PERFORM public._upsert_canonical_ambulante_menu_node('vestuario', 2, v_cat_vestuario, 'sungas', 'Sungas', NULL, 'item', 65.00, 30);
  PERFORM public._upsert_canonical_ambulante_menu_node('vestuario', 2, v_cat_vestuario, 'cangas', 'Cangas', NULL, 'item', 45.00, 40);
  PERFORM public._upsert_canonical_ambulante_menu_node('vestuario', 2, v_cat_vestuario, 'chapeus', 'Chapéus', NULL, 'item', 50.00, 50);
  PERFORM public._upsert_canonical_ambulante_menu_node('vestuario', 2, v_cat_vestuario, 'oculos', 'Óculos', NULL, 'item', 45.00, 60);
END $$;

DROP FUNCTION IF EXISTS public._upsert_canonical_ambulante_menu_node(text, int, uuid, text, text, text, text, numeric, int);

NOTIFY pgrst, 'reload schema';
