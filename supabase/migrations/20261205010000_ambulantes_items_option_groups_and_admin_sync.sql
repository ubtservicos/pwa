-- ============================================================================
-- Migration: 20261205010000_ambulantes_items_option_groups_and_admin_sync.sql
-- Version:   v1.24.0-ambulantes-item-option-groups-and-admin-catalog-sync
-- Goals:
--   1. Evolve public.ambulante_menu_tree non-destructively to 4 levels:
--      - nivel 1: Categoria ('categoria')
--      - nivel 2: Item ('item')
--      - nivel 3: Grupo de Opções ('grupo_unico' | 'grupo_multiplo') OR direct Opção ('opcao')
--      - nivel 4: Opção inside a Grupo ('opcao')
--   2. Add columns:
--      - obrigatorio boolean NOT NULL DEFAULT false
--      - modo_preco  text    NOT NULL DEFAULT 'adicional' CHECK (modo_preco IN ('base', 'adicional'))
--   3. Dual-autonomy RLS via public.can_manage_global_ambulante_menu():
--      - Global (prestador_id IS NULL): Admin or active gestao/gerencia of 'ambulantes'
--      - Individual (prestador_id = auth.uid()): exclusive to the provider
--   4. Idempotent canonical seed (8 Categorias + 30 Itens + 13 Grupos + 51 Opções = 102 nodes)
--      preserving 100% of existing custom provider nodes (prestador_id IS NOT NULL).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Schema Evolution on public.ambulante_menu_tree (100% Non-Destructive)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.ambulante_menu_tree'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%nivel%'
  LOOP
    EXECUTE format('ALTER TABLE public.ambulante_menu_tree DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;
END $$;

ALTER TABLE public.ambulante_menu_tree
  ADD CONSTRAINT ambulante_menu_tree_nivel_check
  CHECK (nivel IN (1, 2, 3, 4));

ALTER TABLE public.ambulante_menu_tree
  ADD COLUMN IF NOT EXISTS obrigatorio boolean NOT NULL DEFAULT false;

ALTER TABLE public.ambulante_menu_tree
  ADD COLUMN IF NOT EXISTS modo_preco text NOT NULL DEFAULT 'adicional';

ALTER TABLE public.ambulante_menu_tree
  DROP CONSTRAINT IF EXISTS ambulante_menu_tree_modo_preco_check;

ALTER TABLE public.ambulante_menu_tree
  ADD CONSTRAINT ambulante_menu_tree_modo_preco_check
  CHECK (modo_preco IN ('base', 'adicional'));

-- ----------------------------------------------------------------------------
-- 2. Helper & Dual-Autonomy RLS Policies
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.can_manage_global_ambulante_menu()
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := COALESCE(public.resolve_my_canonical_usuario_id(), auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RETURN false;
  END IF;

  IF public.is_admin() THEN
    RETURN true;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.association_memberships m
    WHERE (m.user_id = v_uid OR public.is_current_usuario(m.user_id))
      AND m.is_active = true
      AND public.normalize_association_categoria(m.categoria) = 'ambulantes'
      AND m.role IN ('gestao', 'gerencia')
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.can_manage_global_ambulante_menu() TO authenticated;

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
    OR (prestador_id IS NULL AND public.can_manage_global_ambulante_menu())
  );

DROP POLICY IF EXISTS ambulante_menu_tree_update_own_or_admin ON public.ambulante_menu_tree;
CREATE POLICY ambulante_menu_tree_update_own_or_admin
  ON public.ambulante_menu_tree
  FOR UPDATE
  TO authenticated
  USING (
    (prestador_id = auth.uid())
    OR (prestador_id IS NULL AND public.can_manage_global_ambulante_menu())
  )
  WITH CHECK (
    (prestador_id = auth.uid())
    OR (prestador_id IS NULL AND public.can_manage_global_ambulante_menu())
  );

DROP POLICY IF EXISTS ambulante_menu_tree_delete_own_or_admin ON public.ambulante_menu_tree;
CREATE POLICY ambulante_menu_tree_delete_own_or_admin
  ON public.ambulante_menu_tree
  FOR DELETE
  TO authenticated
  USING (
    (prestador_id = auth.uid())
    OR (prestador_id IS NULL AND public.can_manage_global_ambulante_menu())
  );

-- ----------------------------------------------------------------------------
-- 3. Idempotent 4-Level Upsert Helper & Seed (102 Canonical Nodes)
--    Preserves 100% of custom provider nodes (prestador_id IS NOT NULL).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._upsert_canonical_menu_v2(
  p_categoria_slug text,
  p_nivel int,
  p_parent_id uuid,
  p_slug text,
  p_nome text,
  p_subtitulo text,
  p_tipo_selecao text,
  p_preco_sugerido numeric,
  p_ordem int,
  p_obrigatorio boolean DEFAULT false,
  p_modo_preco text DEFAULT 'adicional'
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
      obrigatorio = p_obrigatorio,
      modo_preco = p_modo_preco,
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
    obrigatorio,
    modo_preco,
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
    p_obrigatorio,
    p_modo_preco,
    true
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

DO $$
DECLARE
  v_keep_ids uuid[] := ARRAY[]::uuid[];
  v_tmp uuid;

  -- Level 1: 8 Categorias
  v_cat_acai uuid;
  v_cat_bebidas uuid;
  v_cat_churrasco uuid;
  v_cat_itens_praia uuid;
  v_cat_milho uuid;
  v_cat_porcoes uuid;
  v_cat_sobremesas uuid;
  v_cat_vestuario uuid;

  -- Level 2: Items with Option Groups
  v_it_acai_copo uuid;
  v_it_agua uuid;
  v_it_refri uuid;
  v_it_cerveja uuid;
  v_it_caipirinha uuid;
  v_it_batida uuid;
  v_it_copao uuid;
  v_it_milho uuid;

  -- Level 3: 13 Grupos de Opções
  v_grp uuid;
BEGIN
  -- ==========================================================================
  -- 1. AÇAÍ (1 Cat + 1 Item + 2 Grupos + 8 Opções)
  -- ==========================================================================
  v_cat_acai := public._upsert_canonical_menu_v2(
    'acai', 1, NULL, 'acai', 'Açaí',
    'Monte seu açaí com tamanho e adicionais', 'categoria', 0, 10, false, 'adicional'
  );
  v_keep_ids := array_append(v_keep_ids, v_cat_acai);

  v_it_acai_copo := public._upsert_canonical_menu_v2(
    'acai', 2, v_cat_acai, 'acai-no-copo', 'Açaí no Copo',
    'Escolha o tamanho e seus adicionais favoritos', 'item', 16.00, 10, false, 'base'
  );
  v_keep_ids := array_append(v_keep_ids, v_it_acai_copo);

  v_grp := public._upsert_canonical_menu_v2(
    'acai', 3, v_it_acai_copo, 'tamanho', 'Tamanho',
    'Escolha 1 tamanho', 'grupo_unico', 0, 10, true, 'base'
  );
  v_keep_ids := array_append(v_keep_ids, v_grp);
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('acai', 4, v_grp, 'pequeno', 'Pequeno', '300 ml', 'opcao', 16.00, 10, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('acai', 4, v_grp, 'medio', 'Médio', '500 ml', 'opcao', 22.00, 20, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('acai', 4, v_grp, 'grande', 'Grande', '700 ml', 'opcao', 28.00, 30, false, 'base'));

  v_grp := public._upsert_canonical_menu_v2(
    'acai', 3, v_it_acai_copo, 'adicionais', 'Adicionais',
    'Selecione quantos desejar', 'grupo_multiplo', 0, 20, false, 'adicional'
  );
  v_keep_ids := array_append(v_keep_ids, v_grp);
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('acai', 4, v_grp, 'banana', 'Banana', NULL, 'opcao', 2.00, 10, false, 'adicional'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('acai', 4, v_grp, 'morango', 'Morango', NULL, 'opcao', 3.00, 20, false, 'adicional'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('acai', 4, v_grp, 'sucrilhos', 'Sucrilhos', NULL, 'opcao', 2.00, 30, false, 'adicional'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('acai', 4, v_grp, 'leite-em-po', 'Leite em Pó', NULL, 'opcao', 2.50, 40, false, 'adicional'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('acai', 4, v_grp, 'confetes', 'Confetes', NULL, 'opcao', 2.50, 50, false, 'adicional'));

  -- ==========================================================================
  -- 2. BEBIDAS (1 Cat + 7 Itens + 10 Grupos + 39 Opções)
  -- ==========================================================================
  v_cat_bebidas := public._upsert_canonical_menu_v2(
    'bebidas', 1, NULL, 'bebidas', 'Bebidas',
    'Água, refrigerantes, cervejas, drinks, batidas e copões', 'categoria', 0, 20, false, 'adicional'
  );
  v_keep_ids := array_append(v_keep_ids, v_cat_bebidas);

  -- 2.1 Água
  v_it_agua := public._upsert_canonical_menu_v2('bebidas', 2, v_cat_bebidas, 'agua', 'Água', 'Garrafa 500 ml gelada', 'item', 6.00, 10, false, 'base');
  v_keep_ids := array_append(v_keep_ids, v_it_agua);
  v_grp := public._upsert_canonical_menu_v2('bebidas', 3, v_it_agua, 'tipo', 'Tipo', 'Escolha sem gás ou com gás', 'grupo_unico', 0, 10, false, 'base');
  v_keep_ids := array_append(v_keep_ids, v_grp);
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'sem-gas', 'Sem gás', NULL, 'opcao', 6.00, 10, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'com-gas', 'Com gás', NULL, 'opcao', 7.00, 20, false, 'base'));

  -- 2.2 Refrigerante
  v_it_refri := public._upsert_canonical_menu_v2('bebidas', 2, v_cat_bebidas, 'refrigerante', 'Refrigerante', 'Lata 350 ml gelada', 'item', 8.00, 20, false, 'base');
  v_keep_ids := array_append(v_keep_ids, v_it_refri);
  v_grp := public._upsert_canonical_menu_v2('bebidas', 3, v_it_refri, 'marca-sabor', 'Marca / Sabor', 'Escolha o refrigerante', 'grupo_unico', 0, 10, true, 'adicional');
  v_keep_ids := array_append(v_keep_ids, v_grp);
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'coca-cola', 'Coca-Cola', NULL, 'opcao', 0.00, 10, false, 'adicional'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'coca-cola-zero', 'Coca-Cola Zero', NULL, 'opcao', 0.00, 20, false, 'adicional'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'guarana', 'Guaraná', NULL, 'opcao', 0.00, 30, false, 'adicional'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'fanta-laranja', 'Fanta Laranja', NULL, 'opcao', 0.00, 40, false, 'adicional'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'sprite', 'Sprite', NULL, 'opcao', 0.00, 50, false, 'adicional'));

  -- 2.3 Cerveja
  v_it_cerveja := public._upsert_canonical_menu_v2('bebidas', 2, v_cat_bebidas, 'cerveja', 'Cerveja', 'Lata ou long neck trincando', 'item', 10.00, 30, false, 'base');
  v_keep_ids := array_append(v_keep_ids, v_it_cerveja);
  v_grp := public._upsert_canonical_menu_v2('bebidas', 3, v_it_cerveja, 'marca', 'Marca', 'Escolha a marca da cerveja', 'grupo_unico', 0, 10, true, 'base');
  v_keep_ids := array_append(v_keep_ids, v_grp);
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'brahma', 'Brahma', NULL, 'opcao', 10.00, 10, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'heineken', 'Heineken', NULL, 'opcao', 14.00, 20, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'skol', 'Skol', NULL, 'opcao', 10.00, 30, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'spaten', 'Spaten', NULL, 'opcao', 13.00, 40, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'corona', 'Corona', NULL, 'opcao', 16.00, 50, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'sem-alcool', 'Sem álcool', NULL, 'opcao', 12.00, 60, false, 'base'));

  -- 2.4 Caipirinha (preserva ID existente em Produção para manter qualquer opção customizada filha)
  v_it_caipirinha := public._upsert_canonical_menu_v2('bebidas', 2, v_cat_bebidas, 'caipirinha', 'Caipirinha', 'Preparada na hora com fruta fresca', 'item', 22.00, 40, false, 'base');
  v_keep_ids := array_append(v_keep_ids, v_it_caipirinha);
  v_grp := public._upsert_canonical_menu_v2('bebidas', 3, v_it_caipirinha, 'base-alcoolica', 'Base Alcoólica', 'Escolha o destilado', 'grupo_unico', 0, 10, true, 'base');
  v_keep_ids := array_append(v_keep_ids, v_grp);
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'cachaca', 'Cachaça', NULL, 'opcao', 22.00, 10, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'vodka', 'Vodka', NULL, 'opcao', 26.00, 20, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'saque', 'Saquê', NULL, 'opcao', 28.00, 30, false, 'base'));

  v_grp := public._upsert_canonical_menu_v2('bebidas', 3, v_it_caipirinha, 'fruta', 'Fruta', 'Escolha a fruta', 'grupo_unico', 0, 20, true, 'adicional');
  v_keep_ids := array_append(v_keep_ids, v_grp);
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'limao', 'Limão', NULL, 'opcao', 0.00, 10, false, 'adicional'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'morango', 'Morango', NULL, 'opcao', 2.00, 20, false, 'adicional'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'maracuja', 'Maracujá', NULL, 'opcao', 2.00, 30, false, 'adicional'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'abacaxi', 'Abacaxi', NULL, 'opcao', 2.00, 40, false, 'adicional'));

  -- 2.5 Espanhola (item simples)
  v_tmp := public._upsert_canonical_menu_v2('bebidas', 2, v_cat_bebidas, 'espanhola', 'Espanhola', 'Vinho batido com abacaxi e leite condensado', 'item', 24.00, 50, false, 'base');
  v_keep_ids := array_append(v_keep_ids, v_tmp);

  -- 2.6 Batida de Frutas
  v_it_batida := public._upsert_canonical_menu_v2('bebidas', 2, v_cat_bebidas, 'batida-de-frutas', 'Batida de Frutas', 'Escolha a base alcoólica e o sabor', 'item', 22.00, 60, false, 'base');
  v_keep_ids := array_append(v_keep_ids, v_it_batida);
  v_grp := public._upsert_canonical_menu_v2('bebidas', 3, v_it_batida, 'base-alcoolica', 'Base Alcoólica', 'Escolha a base', 'grupo_unico', 0, 10, true, 'base');
  v_keep_ids := array_append(v_keep_ids, v_grp);
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'cachaca', 'Cachaça', NULL, 'opcao', 22.00, 10, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'vodka', 'Vodka', NULL, 'opcao', 26.00, 20, false, 'base'));

  v_grp := public._upsert_canonical_menu_v2('bebidas', 3, v_it_batida, 'sabor', 'Sabor', 'Escolha o sabor da fruta', 'grupo_unico', 0, 20, true, 'adicional');
  v_keep_ids := array_append(v_keep_ids, v_grp);
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'maracuja', 'Maracujá', NULL, 'opcao', 0.00, 10, false, 'adicional'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'morango', 'Morango', NULL, 'opcao', 2.00, 20, false, 'adicional'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'coco', 'Coco', NULL, 'opcao', 2.00, 30, false, 'adicional'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'abacaxi', 'Abacaxi', NULL, 'opcao', 0.00, 40, false, 'adicional'));

  -- 2.7 Copão
  v_it_copao := public._upsert_canonical_menu_v2('bebidas', 2, v_cat_bebidas, 'copao', 'Copão', 'Monte seu copão com destilado, gelo de sabor e energético', 'item', 24.00, 70, false, 'base');
  v_keep_ids := array_append(v_keep_ids, v_it_copao);

  v_grp := public._upsert_canonical_menu_v2('bebidas', 3, v_it_copao, 'bebida-destilado', 'Bebida / Destilado', 'Escolha o destilado base', 'grupo_unico', 0, 10, true, 'base');
  v_keep_ids := array_append(v_keep_ids, v_grp);
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'whisky', 'Whisky', NULL, 'opcao', 28.00, 10, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'vodka', 'Vodka', NULL, 'opcao', 24.00, 20, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'gin', 'Gin', NULL, 'opcao', 26.00, 30, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'cachaca', 'Cachaça', NULL, 'opcao', 20.00, 40, false, 'base'));

  v_grp := public._upsert_canonical_menu_v2('bebidas', 3, v_it_copao, 'gelo-de-sabor', 'Gelo de Sabor', 'Escolha o sabor do gelo', 'grupo_unico', 0, 20, true, 'adicional');
  v_keep_ids := array_append(v_keep_ids, v_grp);
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'coco', 'Coco', NULL, 'opcao', 3.00, 10, false, 'adicional'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'maracuja', 'Maracujá', NULL, 'opcao', 3.00, 20, false, 'adicional'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'morango', 'Morango', NULL, 'opcao', 3.00, 30, false, 'adicional'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'melancia', 'Melancia', NULL, 'opcao', 3.00, 40, false, 'adicional'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'maca-verde', 'Maçã Verde', NULL, 'opcao', 3.00, 50, false, 'adicional'));

  v_grp := public._upsert_canonical_menu_v2('bebidas', 3, v_it_copao, 'energetico-mix', 'Energético / Mix', 'Opcional — escolha seu energético', 'grupo_unico', 0, 30, false, 'adicional');
  v_keep_ids := array_append(v_keep_ids, v_grp);
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'tradicional', 'Tradicional', NULL, 'opcao', 6.00, 10, false, 'adicional'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'tropical', 'Tropical', NULL, 'opcao', 7.00, 20, false, 'adicional'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'melancia', 'Melancia', NULL, 'opcao', 7.00, 30, false, 'adicional'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('bebidas', 4, v_grp, 'sem-energetico', 'Sem energético', NULL, 'opcao', 0.00, 40, false, 'adicional'));

  -- ==========================================================================
  -- 3. CHURRASCO (1 Cat + 7 Itens)
  -- ==========================================================================
  v_cat_churrasco := public._upsert_canonical_menu_v2('churrasco', 1, NULL, 'churrasco', 'Churrasco', 'Espetinhos grelhados na brasa', 'categoria', 0, 30, false, 'adicional');
  v_keep_ids := array_append(v_keep_ids, v_cat_churrasco);
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('churrasco', 2, v_cat_churrasco, 'carne', 'Carne', NULL, 'item', 14.00, 10, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('churrasco', 2, v_cat_churrasco, 'frango', 'Frango', NULL, 'item', 12.00, 20, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('churrasco', 2, v_cat_churrasco, 'linguica', 'Linguiça', NULL, 'item', 12.00, 30, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('churrasco', 2, v_cat_churrasco, 'kafta', 'Kafta', NULL, 'item', 14.00, 40, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('churrasco', 2, v_cat_churrasco, 'camarao', 'Camarão', NULL, 'item', 22.00, 50, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('churrasco', 2, v_cat_churrasco, 'queijo', 'Queijo', NULL, 'item', 14.00, 60, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('churrasco', 2, v_cat_churrasco, 'vegetariano', 'Vegetariano', NULL, 'item', 12.00, 70, false, 'base'));

  -- ==========================================================================
  -- 4. ITENS DE PRAIA (1 Cat + 2 Itens)
  -- ==========================================================================
  v_cat_itens_praia := public._upsert_canonical_menu_v2('itens-de-praia', 1, NULL, 'itens-de-praia', 'Itens de Praia', 'Cadeiras, Mesas, Guarda-sóis', 'categoria', 0, 40, false, 'adicional');
  v_keep_ids := array_append(v_keep_ids, v_cat_itens_praia);
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('itens-de-praia', 2, v_cat_itens_praia, 'cadeiras', 'Cadeiras', NULL, 'item', 20.00, 10, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('itens-de-praia', 2, v_cat_itens_praia, 'guarda-sol', 'Guarda-sol', NULL, 'item', 30.00, 20, false, 'base'));

  -- ==========================================================================
  -- 5. MILHO (1 Cat + 1 Item + 1 Grupo + 4 Opções)
  -- ==========================================================================
  v_cat_milho := public._upsert_canonical_menu_v2('milho', 1, NULL, 'milho', 'Milho', 'Milho verde cozido na hora', 'categoria', 0, 50, false, 'adicional');
  v_keep_ids := array_append(v_keep_ids, v_cat_milho);

  v_it_milho := public._upsert_canonical_menu_v2('milho', 2, v_cat_milho, 'milho', 'Milho', 'Escolha o preparo na hora', 'item', 12.00, 10, false, 'base');
  v_keep_ids := array_append(v_keep_ids, v_it_milho);

  v_grp := public._upsert_canonical_menu_v2('milho', 3, v_it_milho, 'preparo', 'Preparo', 'Escolha como prefere seu milho', 'grupo_unico', 0, 10, true, 'base');
  v_keep_ids := array_append(v_keep_ids, v_grp);
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('milho', 4, v_grp, 'com-manteiga', 'Com Manteiga', NULL, 'opcao', 12.00, 10, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('milho', 4, v_grp, 'com-bacon', 'Com Bacon', NULL, 'opcao', 15.00, 20, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('milho', 4, v_grp, 'com-alho-frito', 'Com Alho frito', NULL, 'opcao', 14.00, 30, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('milho', 4, v_grp, 'completo-bacon-alho', 'Completo (Bacon + Alho)', NULL, 'opcao', 18.00, 40, false, 'base'));

  -- ==========================================================================
  -- 6. PORÇÕES (1 Cat + 4 Itens)
  -- ==========================================================================
  v_cat_porcoes := public._upsert_canonical_menu_v2('porcoes', 1, NULL, 'porcoes', 'Porções', 'Fritas, mandioca, peixe e camarão', 'categoria', 0, 60, false, 'adicional');
  v_keep_ids := array_append(v_keep_ids, v_cat_porcoes);
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('porcoes', 2, v_cat_porcoes, 'fritas', 'Fritas', NULL, 'item', 35.00, 10, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('porcoes', 2, v_cat_porcoes, 'mandioca', 'Mandioca', NULL, 'item', 35.00, 20, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('porcoes', 2, v_cat_porcoes, 'peixe', 'Peixe', NULL, 'item', 65.00, 30, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('porcoes', 2, v_cat_porcoes, 'camarao', 'Camarão', NULL, 'item', 75.00, 40, false, 'base'));

  -- ==========================================================================
  -- 7. SOBREMESAS (1 Cat + 2 Itens)
  -- ==========================================================================
  v_cat_sobremesas := public._upsert_canonical_menu_v2('sobremesas', 1, NULL, 'sobremesas', 'Sobremesas', 'Bolos no pote e doces artesanais', 'categoria', 0, 70, false, 'adicional');
  v_keep_ids := array_append(v_keep_ids, v_cat_sobremesas);
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('sobremesas', 2, v_cat_sobremesas, 'bolo-no-pote', 'Bolo no pote', NULL, 'item', 14.00, 10, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('sobremesas', 2, v_cat_sobremesas, 'brigadeiro', 'Brigadeiro', NULL, 'item', 6.00, 20, false, 'base'));

  -- ==========================================================================
  -- 8. VESTUÁRIO (1 Cat + 6 Itens)
  -- ==========================================================================
  v_cat_vestuario := public._upsert_canonical_menu_v2('vestuario', 1, NULL, 'vestuario', 'Vestuário', 'Moda praia, cangas, chapéus e óculos', 'categoria', 0, 80, false, 'adicional');
  v_keep_ids := array_append(v_keep_ids, v_cat_vestuario);
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('vestuario', 2, v_cat_vestuario, 'biquinis', 'Biquínis', NULL, 'item', 80.00, 10, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('vestuario', 2, v_cat_vestuario, 'maios', 'Maiôs', NULL, 'item', 95.00, 20, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('vestuario', 2, v_cat_vestuario, 'sungas', 'Sungas', NULL, 'item', 65.00, 30, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('vestuario', 2, v_cat_vestuario, 'cangas', 'Cangas', NULL, 'item', 45.00, 40, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('vestuario', 2, v_cat_vestuario, 'chapeus', 'Chapéus', NULL, 'item', 50.00, 50, false, 'base'));
  v_keep_ids := array_append(v_keep_ids, public._upsert_canonical_menu_v2('vestuario', 2, v_cat_vestuario, 'oculos', 'Óculos', NULL, 'item', 45.00, 60, false, 'base'));

  -- ==========================================================================
  -- SAFE CLEANUP: Re-parent any custom provider node whose parent was a replaced
  -- v1 canonical node (e.g. old cerveja-brahma or loose tamanho), then delete
  -- ONLY replaced canonical nodes (prestador_id IS NULL).
  -- Custom provider nodes (prestador_id IS NOT NULL) are 100% PRESERVED!
  -- ==========================================================================
  UPDATE public.ambulante_menu_tree child
  SET parent_id = CASE child.categoria_slug
    WHEN 'acai' THEN v_it_acai_copo
    WHEN 'bebidas' THEN v_cat_bebidas
    WHEN 'milho' THEN v_it_milho
    ELSE (
      SELECT c.id FROM public.ambulante_menu_tree c
      WHERE c.prestador_id IS NULL AND c.nivel = 1 AND c.categoria_slug = child.categoria_slug
      LIMIT 1
    )
  END
  WHERE child.prestador_id IS NOT NULL
    AND child.parent_id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.ambulante_menu_tree p
      WHERE p.id = child.parent_id
        AND p.prestador_id IS NULL
        AND NOT (p.id = ANY(v_keep_ids))
    );

  DELETE FROM public.ambulante_menu_tree
  WHERE prestador_id IS NULL
    AND NOT (id = ANY(v_keep_ids));
END $$;

DROP FUNCTION IF EXISTS public._upsert_canonical_menu_v2(text, int, uuid, text, text, text, text, numeric, int, boolean, text);

NOTIFY pgrst, 'reload schema';
