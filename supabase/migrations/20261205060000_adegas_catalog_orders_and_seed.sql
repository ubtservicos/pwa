-- =============================================================================
-- UBT SERVIÇOS — v1.28.0: RELEASE 1 DA VERTICAL ADEGAS
-- =============================================================================
-- 1. Evolui public.prestador_adega (coordenadas Maps, online, entrega/retirada, frete).
-- 2. Cria public.adega_catalogo_itens (dupla autonomia: globais prestador_id IS NULL
--    + itens individuais prestador_id = auth.uid()) com RLS completa.
-- 3. Cria public.prestador_adega_cardapio_config (overrides individuais de preço,
--    nome/marca/descrição, ativo e estoque) com RLS completa.
-- 4. Cria RPC public.admin_list_adega_catalog_with_avg() retornando preço sugerido
--    + média real de preços dos prestadores + total de prestadores ativos.
-- 5. Cria public.adega_pedidos e public.adega_pedido_itens com RLS completa.
-- 6. Injeta o seed canônico completo e idempotente (122 itens nas 5 seções).
-- 7. NOTIFY pgrst, 'reload schema'.
-- =============================================================================

-- 1) Evolução de public.prestador_adega
ALTER TABLE public.prestador_adega
  ADD COLUMN IF NOT EXISTS latitude double precision,
  ADD COLUMN IF NOT EXISTS longitude double precision,
  ADD COLUMN IF NOT EXISTS online boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS aceita_entrega boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS aceita_retirada boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS taxa_entrega numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS aviso_frete_ativo boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS horario_funcionamento text;

-- Helper RLS para gestor/gerência de Adegas
CREATE OR REPLACE FUNCTION public.is_adega_catalog_manager()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.association_memberships m
      WHERE m.user_id = auth.uid()
        AND m.is_active = true
        AND m.role IN ('gestao', 'gerencia')
        AND public.normalize_association_categoria(m.categoria) = 'adegas'
    );
$$;

-- 2) Catálogo Global + Itens Próprios do Prestador (public.adega_catalogo_itens)
CREATE TABLE IF NOT EXISTS public.adega_catalogo_itens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestador_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  secao text NOT NULL CHECK (
    secao IN (
      'bebidas_alcoolicas',
      'bebidas_nao_alcoolicas',
      'cigarros_tabacaria',
      'snacks_doces',
      'gelos_churrasco'
    )
  ),
  tipo_produto text NOT NULL,
  marca text NOT NULL,
  nome text NOT NULL,
  descricao text,
  preco_sugerido numeric(10,2) NOT NULL DEFAULT 0 CHECK (preco_sugerido >= 0),
  proibido_menores boolean NOT NULL DEFAULT false,
  ativo_padrao boolean NOT NULL DEFAULT true,
  ordem int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_adega_catalogo_global_item
  ON public.adega_catalogo_itens (secao, tipo_produto, marca, nome)
  WHERE prestador_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_adega_catalogo_secao_ordem
  ON public.adega_catalogo_itens (secao, ordem, nome);

CREATE INDEX IF NOT EXISTS idx_adega_catalogo_prestador
  ON public.adega_catalogo_itens (prestador_id)
  WHERE prestador_id IS NOT NULL;

ALTER TABLE public.adega_catalogo_itens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "adega_catalogo_select_all" ON public.adega_catalogo_itens;
CREATE POLICY "adega_catalogo_select_all"
  ON public.adega_catalogo_itens
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "adega_catalogo_insert_authorized" ON public.adega_catalogo_itens;
CREATE POLICY "adega_catalogo_insert_authorized"
  ON public.adega_catalogo_itens
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (prestador_id IS NULL AND public.is_adega_catalog_manager())
    OR (prestador_id = auth.uid())
  );

DROP POLICY IF EXISTS "adega_catalogo_update_authorized" ON public.adega_catalogo_itens;
CREATE POLICY "adega_catalogo_update_authorized"
  ON public.adega_catalogo_itens
  FOR UPDATE
  TO authenticated
  USING (
    (prestador_id IS NULL AND public.is_adega_catalog_manager())
    OR (prestador_id = auth.uid())
  )
  WITH CHECK (
    (prestador_id IS NULL AND public.is_adega_catalog_manager())
    OR (prestador_id = auth.uid())
  );

DROP POLICY IF EXISTS "adega_catalogo_delete_authorized" ON public.adega_catalogo_itens;
CREATE POLICY "adega_catalogo_delete_authorized"
  ON public.adega_catalogo_itens
  FOR DELETE
  TO authenticated
  USING (
    (prestador_id IS NULL AND public.is_adega_catalog_manager())
    OR (prestador_id = auth.uid())
  );

-- 3) Personalização Individual por Prestador (public.prestador_adega_cardapio_config)
CREATE TABLE IF NOT EXISTS public.prestador_adega_cardapio_config (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestador_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES public.adega_catalogo_itens(id) ON DELETE CASCADE,
  nome_custom text,
  marca_custom text,
  descricao_custom text,
  preco_venda numeric(10,2) NOT NULL CHECK (preco_venda >= 0),
  ativo boolean NOT NULL DEFAULT true,
  em_estoque boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (prestador_id, item_id)
);

CREATE INDEX IF NOT EXISTS idx_adega_cardapio_cfg_item_ativo
  ON public.prestador_adega_cardapio_config (item_id, ativo);

ALTER TABLE public.prestador_adega_cardapio_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "adega_cardapio_cfg_select_all" ON public.prestador_adega_cardapio_config;
CREATE POLICY "adega_cardapio_cfg_select_all"
  ON public.prestador_adega_cardapio_config
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "adega_cardapio_cfg_insert_own" ON public.prestador_adega_cardapio_config;
CREATE POLICY "adega_cardapio_cfg_insert_own"
  ON public.prestador_adega_cardapio_config
  FOR INSERT
  TO authenticated
  WITH CHECK (prestador_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "adega_cardapio_cfg_update_own" ON public.prestador_adega_cardapio_config;
CREATE POLICY "adega_cardapio_cfg_update_own"
  ON public.prestador_adega_cardapio_config
  FOR UPDATE
  TO authenticated
  USING (prestador_id = auth.uid() OR public.is_admin())
  WITH CHECK (prestador_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "adega_cardapio_cfg_delete_own" ON public.prestador_adega_cardapio_config;
CREATE POLICY "adega_cardapio_cfg_delete_own"
  ON public.prestador_adega_cardapio_config
  FOR DELETE
  TO authenticated
  USING (prestador_id = auth.uid() OR public.is_admin());

-- 4) RPC admin_list_adega_catalog_with_avg()
CREATE OR REPLACE FUNCTION public.admin_list_adega_catalog_with_avg()
RETURNS TABLE (
  id uuid,
  secao text,
  tipo_produto text,
  marca text,
  nome text,
  descricao text,
  preco_sugerido numeric(10,2),
  proibido_menores boolean,
  ativo_padrao boolean,
  ordem int,
  media_preco_prestadores numeric(10,2),
  total_prestadores_ativos int,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    i.id,
    i.secao,
    i.tipo_produto,
    i.marca,
    i.nome,
    i.descricao,
    i.preco_sugerido,
    i.proibido_menores,
    i.ativo_padrao,
    i.ordem,
    ROUND(AVG(c.preco_venda), 2)::numeric(10,2) AS media_preco_prestadores,
    COUNT(c.id)::int AS total_prestadores_ativos,
    i.created_at,
    i.updated_at
  FROM public.adega_catalogo_itens i
  LEFT JOIN public.prestador_adega_cardapio_config c
    ON c.item_id = i.id
   AND c.ativo = true
   AND c.preco_venda > 0
  WHERE i.prestador_id IS NULL
  GROUP BY i.id
  ORDER BY i.secao ASC, i.ordem ASC, i.tipo_produto ASC, i.marca ASC, i.nome ASC;
$$;

GRANT EXECUTE ON FUNCTION public.admin_list_adega_catalog_with_avg() TO authenticated;

-- 5) Tabelas de Pedidos de Adega (preparadas para Release 2)
CREATE TABLE IF NOT EXISTS public.adega_pedidos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tomador_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  prestador_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  modalidade text NOT NULL CHECK (modalidade IN ('entrega', 'retirada')),
  endereco_entrega text,
  delivery_lat double precision,
  delivery_lng double precision,
  subtotal numeric(10,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  taxa_entrega numeric(10,2) NOT NULL DEFAULT 0 CHECK (taxa_entrega >= 0),
  total numeric(10,2) NOT NULL DEFAULT 0 CHECK (total >= 0),
  status text NOT NULL DEFAULT 'pending' CHECK (
    status IN (
      'pending',
      'confirmed',
      'preparing',
      'out_for_delivery',
      'ready_for_pickup',
      'completed',
      'cancelled'
    )
  ),
  payment_status text NOT NULL DEFAULT 'pending',
  payment_method text,
  pix_copy_paste text,
  mp_payment_id text,
  mototaxi_corrida_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_adega_pedidos_prestador_status
  ON public.adega_pedidos (prestador_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_adega_pedidos_tomador_created
  ON public.adega_pedidos (tomador_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.adega_pedido_itens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pedido_id uuid NOT NULL REFERENCES public.adega_pedidos(id) ON DELETE CASCADE,
  item_id uuid REFERENCES public.adega_catalogo_itens(id) ON DELETE SET NULL,
  nome_snapshot text NOT NULL,
  marca_snapshot text,
  quantidade int NOT NULL DEFAULT 1 CHECK (quantidade > 0),
  preco_unitario numeric(10,2) NOT NULL CHECK (preco_unitario >= 0),
  subtotal numeric(10,2) NOT NULL CHECK (subtotal >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_adega_pedido_itens_pedido
  ON public.adega_pedido_itens (pedido_id);

ALTER TABLE public.adega_pedidos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.adega_pedido_itens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "adega_pedidos_select_participants" ON public.adega_pedidos;
CREATE POLICY "adega_pedidos_select_participants"
  ON public.adega_pedidos
  FOR SELECT
  TO authenticated
  USING (tomador_id = auth.uid() OR prestador_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "adega_pedidos_insert_tomador" ON public.adega_pedidos;
CREATE POLICY "adega_pedidos_insert_tomador"
  ON public.adega_pedidos
  FOR INSERT
  TO authenticated
  WITH CHECK (tomador_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "adega_pedidos_update_participants" ON public.adega_pedidos;
CREATE POLICY "adega_pedidos_update_participants"
  ON public.adega_pedidos
  FOR UPDATE
  TO authenticated
  USING (tomador_id = auth.uid() OR prestador_id = auth.uid() OR public.is_admin())
  WITH CHECK (tomador_id = auth.uid() OR prestador_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "adega_pedido_itens_select_participants" ON public.adega_pedido_itens;
CREATE POLICY "adega_pedido_itens_select_participants"
  ON public.adega_pedido_itens
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.adega_pedidos p
      WHERE p.id = pedido_id
        AND (p.tomador_id = auth.uid() OR p.prestador_id = auth.uid() OR public.is_admin())
    )
  );

DROP POLICY IF EXISTS "adega_pedido_itens_insert_tomador" ON public.adega_pedido_itens;
CREATE POLICY "adega_pedido_itens_insert_tomador"
  ON public.adega_pedido_itens
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.adega_pedidos p
      WHERE p.id = pedido_id
        AND (p.tomador_id = auth.uid() OR public.is_admin())
    )
  );

-- 6) Seed Canônico Completo e Idempotente (122 itens globais nas 5 seções)
INSERT INTO public.adega_catalogo_itens
  (prestador_id, secao, tipo_produto, marca, nome, descricao, preco_sugerido, proibido_menores, ativo_padrao, ordem)
VALUES
  -- 1. BEBIDAS ALCOÓLICAS (38 itens, proibido_menores = true)
  -- Cerveja (12)
  (NULL, 'bebidas_alcoolicas', 'Cerveja', 'Heineken', 'Heineken Long Neck', '330ml', 11.00, true, true, 10),
  (NULL, 'bebidas_alcoolicas', 'Cerveja', 'Heineken', 'Heineken Lata', '350ml', 8.50, true, true, 11),
  (NULL, 'bebidas_alcoolicas', 'Cerveja', 'Brahma', 'Brahma Lata', '350ml', 5.50, true, true, 12),
  (NULL, 'bebidas_alcoolicas', 'Cerveja', 'Brahma', 'Brahma Duplo Malte Lata', '350ml', 6.50, true, true, 13),
  (NULL, 'bebidas_alcoolicas', 'Cerveja', 'Skol', 'Skol Lata', '350ml', 5.00, true, true, 14),
  (NULL, 'bebidas_alcoolicas', 'Cerveja', 'Antarctica', 'Antarctica Original Lata', '350ml', 6.50, true, true, 15),
  (NULL, 'bebidas_alcoolicas', 'Cerveja', 'Spaten', 'Spaten Long Neck', '355ml', 9.50, true, true, 16),
  (NULL, 'bebidas_alcoolicas', 'Cerveja', 'Corona', 'Corona Long Neck', '330ml', 11.50, true, true, 17),
  (NULL, 'bebidas_alcoolicas', 'Cerveja', 'Budweiser', 'Budweiser Long Neck', '330ml', 8.50, true, true, 18),
  (NULL, 'bebidas_alcoolicas', 'Cerveja', 'Amstel', 'Amstel Lata', '350ml', 5.50, true, true, 19),
  (NULL, 'bebidas_alcoolicas', 'Cerveja', 'Stella Artois', 'Stella Artois Long Neck', '330ml', 10.00, true, true, 20),
  (NULL, 'bebidas_alcoolicas', 'Cerveja', 'Heineken', 'Heineken 0.0 Long Neck', '330ml · Sem álcool', 10.50, true, true, 21),
  -- Whisky (6)
  (NULL, 'bebidas_alcoolicas', 'Whisky', 'Jack Daniel''s', 'Jack Daniel''s Nº 7', '1L', 169.00, true, true, 30),
  (NULL, 'bebidas_alcoolicas', 'Whisky', 'Johnnie Walker', 'Johnnie Walker Red Label', '1L', 119.00, true, true, 31),
  (NULL, 'bebidas_alcoolicas', 'Whisky', 'Johnnie Walker', 'Johnnie Walker Black Label', '1L', 189.00, true, true, 32),
  (NULL, 'bebidas_alcoolicas', 'Whisky', 'Ballantine''s', 'Ballantine''s Finest', '1L', 99.00, true, true, 33),
  (NULL, 'bebidas_alcoolicas', 'Whisky', 'White Horse', 'White Horse', '1L', 89.00, true, true, 34),
  (NULL, 'bebidas_alcoolicas', 'Whisky', 'Passport', 'Passport Scotch', '1L', 79.00, true, true, 35),
  -- Vodka (5)
  (NULL, 'bebidas_alcoolicas', 'Vodka', 'Smirnoff', 'Smirnoff Red', '998ml', 55.00, true, true, 40),
  (NULL, 'bebidas_alcoolicas', 'Vodka', 'Absolut', 'Absolut Original', '1L', 119.00, true, true, 41),
  (NULL, 'bebidas_alcoolicas', 'Vodka', 'Orloff', 'Orloff', '1L', 49.00, true, true, 42),
  (NULL, 'bebidas_alcoolicas', 'Vodka', 'Askov', 'Askov Tradicional', '900ml', 24.00, true, true, 43),
  (NULL, 'bebidas_alcoolicas', 'Vodka', 'Askov', 'Askov Sabores', '900ml', 26.00, true, true, 44),
  -- Gin (5)
  (NULL, 'bebidas_alcoolicas', 'Gin', 'Tanqueray', 'Tanqueray London Dry', '750ml', 139.00, true, true, 50),
  (NULL, 'bebidas_alcoolicas', 'Gin', 'Beefeater', 'Beefeater London Dry', '750ml', 125.00, true, true, 51),
  (NULL, 'bebidas_alcoolicas', 'Gin', 'Gordon''s', 'Gordon''s', '750ml', 95.00, true, true, 52),
  (NULL, 'bebidas_alcoolicas', 'Gin', 'Rocks', 'Rocks Gin', '1L', 49.00, true, true, 53),
  (NULL, 'bebidas_alcoolicas', 'Gin', 'Eternit', 'Eternit Gin', '900ml', 35.00, true, true, 54),
  -- Cachaça / Licor / Vinho / Drinks Prontos (10)
  (NULL, 'bebidas_alcoolicas', 'Cachaça', '51', '51 Tradicional', '965ml', 22.00, true, true, 60),
  (NULL, 'bebidas_alcoolicas', 'Cachaça', 'Velho Barreiro', 'Velho Barreiro', '910ml', 20.00, true, true, 61),
  (NULL, 'bebidas_alcoolicas', 'Licor / Drink', 'Corote', 'Corote Sabores', '500ml', 7.50, true, true, 62),
  (NULL, 'bebidas_alcoolicas', 'Licor / Drink', 'Selvagem', 'Catuaba Selvagem', '1L', 24.00, true, true, 63),
  (NULL, 'bebidas_alcoolicas', 'Licor / Drink', 'Campari', 'Campari', '998ml', 75.00, true, true, 64),
  (NULL, 'bebidas_alcoolicas', 'Licor / Drink', 'Jägermeister', 'Jägermeister', '700ml', 159.00, true, true, 65),
  (NULL, 'bebidas_alcoolicas', 'Vinho', 'Pérgola', 'Pérgola Tinto Suave', '1L', 29.00, true, true, 66),
  (NULL, 'bebidas_alcoolicas', 'Vinho', 'Quinta do Morgado', 'Quinta do Morgado Suave', '750ml', 26.00, true, true, 67),
  (NULL, 'bebidas_alcoolicas', 'Licor / Drink', 'Smirnoff', 'Smirnoff Ice Long Neck', '275ml', 11.00, true, true, 68),
  (NULL, 'bebidas_alcoolicas', 'Licor / Drink', 'Skol Beats', 'Skol Beats Senses Long Neck', '269ml', 10.50, true, true, 69),

  -- 2. BEBIDAS NÃO ALCOÓLICAS (17 itens, proibido_menores = false)
  -- Energético (5)
  (NULL, 'bebidas_nao_alcoolicas', 'Energético', 'Red Bull', 'Red Bull Tradicional', '250ml', 12.00, false, true, 10),
  (NULL, 'bebidas_nao_alcoolicas', 'Energético', 'Red Bull', 'Red Bull Tropical / Melancia', '250ml', 12.50, false, true, 11),
  (NULL, 'bebidas_nao_alcoolicas', 'Energético', 'Monster', 'Monster Energy', '473ml', 13.00, false, true, 12),
  (NULL, 'bebidas_nao_alcoolicas', 'Energético', 'Baly', 'Baly Tradicional / Tropical / Melancia', '2L', 16.00, false, true, 13),
  (NULL, 'bebidas_nao_alcoolicas', 'Energético', 'Vibe', 'Vibe Energy', '2L', 15.00, false, true, 14),
  -- Refrigerante (8)
  (NULL, 'bebidas_nao_alcoolicas', 'Refrigerante', 'Coca-Cola', 'Coca-Cola Original Lata', '350ml', 6.00, false, true, 20),
  (NULL, 'bebidas_nao_alcoolicas', 'Refrigerante', 'Coca-Cola', 'Coca-Cola Original PET', '2L', 14.00, false, true, 21),
  (NULL, 'bebidas_nao_alcoolicas', 'Refrigerante', 'Coca-Cola', 'Coca-Cola Sem Açúcar Lata', '350ml', 6.00, false, true, 22),
  (NULL, 'bebidas_nao_alcoolicas', 'Refrigerante', 'Antarctica', 'Guaraná Antarctica Lata', '350ml', 5.50, false, true, 23),
  (NULL, 'bebidas_nao_alcoolicas', 'Refrigerante', 'Antarctica', 'Guaraná Antarctica PET', '2L', 12.00, false, true, 24),
  (NULL, 'bebidas_nao_alcoolicas', 'Refrigerante', 'Fanta', 'Fanta Laranja Lata', '350ml', 5.50, false, true, 25),
  (NULL, 'bebidas_nao_alcoolicas', 'Refrigerante', 'Sprite', 'Sprite Lata', '350ml', 5.50, false, true, 26),
  (NULL, 'bebidas_nao_alcoolicas', 'Refrigerante', 'Schweppes', 'Schweppes Citrus / Tônica Lata', '350ml', 6.50, false, true, 27),
  -- Água / Suco / Coco (4)
  (NULL, 'bebidas_nao_alcoolicas', 'Água / Suco', 'Água Mineral', 'Água Mineral Sem Gás', '500ml', 4.00, false, true, 30),
  (NULL, 'bebidas_nao_alcoolicas', 'Água / Suco', 'Água Mineral', 'Água Mineral Com Gás', '500ml', 4.50, false, true, 31),
  (NULL, 'bebidas_nao_alcoolicas', 'Água / Suco', 'Kero Coco', 'Água de Coco Kero Coco', '1L', 14.00, false, true, 32),
  (NULL, 'bebidas_nao_alcoolicas', 'Água / Suco', 'Del Valle', 'Suco Del Valle', '1L', 11.00, false, true, 33),

  -- 3. CIGARROS & TABACARIA (32 itens, proibido_menores = true)
  -- Cigarro (16)
  (NULL, 'cigarros_tabacaria', 'Cigarro', 'Marlboro', 'Marlboro Red', 'Box', 14.50, true, true, 10),
  (NULL, 'cigarros_tabacaria', 'Cigarro', 'Marlboro', 'Marlboro Gold', 'Box', 14.50, true, true, 11),
  (NULL, 'cigarros_tabacaria', 'Cigarro', 'Marlboro', 'Marlboro Double Mix', 'Box', 14.50, true, true, 12),
  (NULL, 'cigarros_tabacaria', 'Cigarro', 'Marlboro', 'Marlboro Melancia / Forest Mist', 'Box', 14.50, true, true, 13),
  (NULL, 'cigarros_tabacaria', 'Cigarro', 'Dunhill', 'Dunhill Carlton Red', 'Box', 14.50, true, true, 14),
  (NULL, 'cigarros_tabacaria', 'Cigarro', 'Dunhill', 'Dunhill Blue', 'Box', 14.50, true, true, 15),
  (NULL, 'cigarros_tabacaria', 'Cigarro', 'Lucky Strike', 'Lucky Strike Original', 'Box', 12.50, true, true, 16),
  (NULL, 'cigarros_tabacaria', 'Cigarro', 'Lucky Strike', 'Lucky Strike Double Click', 'Box', 13.00, true, true, 17),
  (NULL, 'cigarros_tabacaria', 'Cigarro', 'Rothmans', 'Rothmans Azul', 'Box', 10.50, true, true, 18),
  (NULL, 'cigarros_tabacaria', 'Cigarro', 'Derby', 'Derby Vermelho', 'Maço', 10.00, true, true, 19),
  (NULL, 'cigarros_tabacaria', 'Cigarro', 'Derby', 'Derby Azul', 'Maço', 10.00, true, true, 20),
  (NULL, 'cigarros_tabacaria', 'Cigarro', 'Free', 'Free Azul', 'Box', 12.50, true, true, 21),
  (NULL, 'cigarros_tabacaria', 'Cigarro', 'Hollywood', 'Hollywood Vermelho', 'Box', 12.00, true, true, 22),
  (NULL, 'cigarros_tabacaria', 'Cigarro', 'Camel', 'Camel Blue / Yellow', 'Box', 12.50, true, true, 23),
  (NULL, 'cigarros_tabacaria', 'Cigarro', 'Chesterfield', 'Chesterfield Original', 'Box', 10.00, true, true, 24),
  (NULL, 'cigarros_tabacaria', 'Cigarro', 'Djarum', 'Djarum Black', 'Maço', 22.00, true, true, 25),
  -- Tabaco (4)
  (NULL, 'cigarros_tabacaria', 'Tabaco', 'Acrema', 'Acrema Orgânico', '25g', 24.00, true, true, 30),
  (NULL, 'cigarros_tabacaria', 'Tabaco', 'Hi Tobacco', 'Hi Tobacco Golden Virginia', '35g', 32.00, true, true, 31),
  (NULL, 'cigarros_tabacaria', 'Tabaco', 'Amsterdam', 'Amsterdam', '25g', 22.00, true, true, 32),
  (NULL, 'cigarros_tabacaria', 'Tabaco', 'Rainbow', 'Rainbow', '25g', 22.00, true, true, 33),
  -- Seda (8)
  (NULL, 'cigarros_tabacaria', 'Seda', 'Bem Bolado', 'Bem Bolado King Size Slim', 'Livreto', 6.00, true, true, 40),
  (NULL, 'cigarros_tabacaria', 'Seda', 'Bem Bolado', 'Bem Bolado Brown King Size', 'Livreto', 6.50, true, true, 41),
  (NULL, 'cigarros_tabacaria', 'Seda', 'Smoking', 'Smoking Deluxe King Size', 'Livreto', 9.00, true, true, 42),
  (NULL, 'cigarros_tabacaria', 'Seda', 'Smoking', 'Smoking Brown King Size', 'Livreto', 9.00, true, true, 43),
  (NULL, 'cigarros_tabacaria', 'Seda', 'Papelito', 'Papelito Tradicional / Brown King Size', 'Livreto', 6.00, true, true, 44),
  (NULL, 'cigarros_tabacaria', 'Seda', 'RAW', 'RAW Classic / Black King Size Slim', 'Livreto', 12.00, true, true, 45),
  (NULL, 'cigarros_tabacaria', 'Seda', 'OCB', 'OCB X-Pert / Slim', 'Livreto', 10.00, true, true, 46),
  (NULL, 'cigarros_tabacaria', 'Seda', 'Zomo', 'Zomo Perfect Black / Natural', 'Livreto', 5.50, true, true, 47),
  -- Piteira / Isqueiro (4)
  (NULL, 'cigarros_tabacaria', 'Piteira / Isqueiro', 'Papelito', 'Piteira Papelito Large', 'Bloco', 5.50, true, true, 50),
  (NULL, 'cigarros_tabacaria', 'Piteira / Isqueiro', 'Bem Bolado', 'Piteira Bem Bolado Girls in Green / Large', 'Bloco', 6.00, true, true, 51),
  (NULL, 'cigarros_tabacaria', 'Piteira / Isqueiro', 'BIC', 'Isqueiro BIC Grande', 'Unidade', 7.50, true, true, 52),
  (NULL, 'cigarros_tabacaria', 'Piteira / Isqueiro', 'BIC', 'Isqueiro BIC Pequeno', 'Unidade', 5.50, true, true, 53),

  -- 4. SNACKS & DOCES (24 itens, proibido_menores = false)
  -- Salgadinho (9)
  (NULL, 'snacks_doces', 'Salgadinho', 'Torcida', 'Torcida Churrasco', '70g', 5.00, false, true, 10),
  (NULL, 'snacks_doces', 'Salgadinho', 'Torcida', 'Torcida Pimenta Mexicana', '70g', 5.00, false, true, 11),
  (NULL, 'snacks_doces', 'Salgadinho', 'Torcida', 'Torcida Bacon', '70g', 5.00, false, true, 12),
  (NULL, 'snacks_doces', 'Salgadinho', 'Torcida', 'Torcida Queijo', '70g', 5.00, false, true, 13),
  (NULL, 'snacks_doces', 'Salgadinho', 'Elma Chips', 'Doritos Nacho', '84g', 12.00, false, true, 14),
  (NULL, 'snacks_doces', 'Salgadinho', 'Elma Chips', 'Ruffles Original', '76g', 12.00, false, true, 15),
  (NULL, 'snacks_doces', 'Salgadinho', 'Elma Chips', 'Cheetos Lua / Requeijão', '75g', 9.00, false, true, 16),
  (NULL, 'snacks_doces', 'Salgadinho', 'Elma Chips', 'Fandangos Presunto', '80g', 9.00, false, true, 17),
  (NULL, 'snacks_doces', 'Salgadinho', 'Elma Chips', 'Lay''s Clássica', '70g', 12.00, false, true, 18),
  -- Amendoim / Petisco (3)
  (NULL, 'snacks_doces', 'Amendoim / Petisco', 'Pettiz', 'Amendoim Pettiz / Japonês', '150g', 8.50, false, true, 20),
  (NULL, 'snacks_doces', 'Amendoim / Petisco', 'Santa Helena', 'Amendoim Salgado Sem Pele', '150g', 8.50, false, true, 21),
  (NULL, 'snacks_doces', 'Amendoim / Petisco', 'Pringles', 'Batata Pringles Original', '104g', 17.00, false, true, 22),
  -- Chiclete / Bala (6)
  (NULL, 'snacks_doces', 'Chiclete / Bala', 'Trident', 'Trident Menta', 'Unidade', 4.00, false, true, 30),
  (NULL, 'snacks_doces', 'Chiclete / Bala', 'Trident', 'Trident Melancia / Tutti-Frutti', 'Unidade', 4.00, false, true, 31),
  (NULL, 'snacks_doces', 'Chiclete / Bala', 'Halls', 'Halls Extra Forte', 'Unidade', 3.50, false, true, 32),
  (NULL, 'snacks_doces', 'Chiclete / Bala', 'Halls', 'Halls Mentol / Cereja / Melancia', 'Unidade', 3.50, false, true, 33),
  (NULL, 'snacks_doces', 'Chiclete / Bala', 'Mentos', 'Mentos Mint / Fruit', 'Tubo', 4.50, false, true, 34),
  (NULL, 'snacks_doces', 'Chiclete / Bala', 'Freegells', 'Freegells Sabores', 'Drop', 3.00, false, true, 35),
  -- Chocolate / Doce (6)
  (NULL, 'snacks_doces', 'Chocolate / Doce', 'Snickers', 'Snickers Original', '45g', 5.50, false, true, 40),
  (NULL, 'snacks_doces', 'Chocolate / Doce', 'KitKat', 'KitKat Ao Leite', '41,5g', 5.50, false, true, 41),
  (NULL, 'snacks_doces', 'Chocolate / Doce', 'Lacta', 'Bis Lacta Ao Leite', 'Caixa', 9.00, false, true, 42),
  (NULL, 'snacks_doces', 'Chocolate / Doce', 'Lacta', 'Diamante Negro / Laka / Lacta', 'Barra 80g', 10.00, false, true, 43),
  (NULL, 'snacks_doces', 'Chocolate / Doce', 'Trento', 'Trento Sabores', '32g', 4.50, false, true, 44),
  (NULL, 'snacks_doces', 'Chocolate / Doce', 'Paçoquita', 'Paçoquita Rolha', 'Unidade', 2.00, false, true, 45),

  -- 5. GELOS DE SABORES & CHURRASCO (11 itens, proibido_menores = false)
  -- Gelo de Sabor (7)
  (NULL, 'gelos_churrasco', 'Gelo de Sabor', 'Coco Leve', 'Gelo de Coco', '200g', 5.50, false, true, 10),
  (NULL, 'gelos_churrasco', 'Gelo de Sabor', 'Gelo Sabor', 'Gelo de Maracujá', '200g', 5.50, false, true, 11),
  (NULL, 'gelos_churrasco', 'Gelo de Sabor', 'Gelo Sabor', 'Gelo de Melancia', '200g', 5.50, false, true, 12),
  (NULL, 'gelos_churrasco', 'Gelo de Sabor', 'Gelo Sabor', 'Gelo de Morango', '200g', 5.50, false, true, 13),
  (NULL, 'gelos_churrasco', 'Gelo de Sabor', 'Gelo Sabor', 'Gelo de Maçã Verde', '200g', 5.50, false, true, 14),
  (NULL, 'gelos_churrasco', 'Gelo de Sabor', 'Gelo Sabor', 'Gelo de Limão', '200g', 5.50, false, true, 15),
  (NULL, 'gelos_churrasco', 'Gelo de Sabor', 'Gelo Sabor', 'Gelo de Frutas Vermelhas', '200g', 5.50, false, true, 16),
  -- Gelo Comum / Carvão (4)
  (NULL, 'gelos_churrasco', 'Gelo Comum / Carvão', 'Gelo Filtrado', 'Gelo em Cubo Filtrado 3kg', 'Pacote 3kg', 14.00, false, true, 20),
  (NULL, 'gelos_churrasco', 'Gelo Comum / Carvão', 'Gelo Filtrado', 'Gelo em Cubo Filtrado 5kg', 'Pacote 5kg', 20.00, false, true, 21),
  (NULL, 'gelos_churrasco', 'Gelo Comum / Carvão', 'Churrasco', 'Carvão Vegetal para Churrasco', 'Pacote 3kg', 22.00, false, true, 22),
  (NULL, 'gelos_churrasco', 'Gelo Comum / Carvão', 'Descartável', 'Copo Descartável 500ml/700ml', 'Unidade', 1.50, false, true, 23)
ON CONFLICT (secao, tipo_produto, marca, nome) WHERE prestador_id IS NULL
DO NOTHING;

NOTIFY pgrst, 'reload schema';
