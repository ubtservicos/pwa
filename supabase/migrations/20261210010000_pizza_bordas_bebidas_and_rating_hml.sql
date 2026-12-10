-- v1.39.3: Pizza Bordas, Bebidas, Rating columns, and structured order item links
-- Applied EXCLUSIVELY to Homologação (xqujubbqcfqxkfczbidq) in v1.39.3.

-- 1. Rating columns on prestador_pizza
ALTER TABLE public.prestador_pizza
  ADD COLUMN IF NOT EXISTS avaliacao_media numeric(3,2),
  ADD COLUMN IF NOT EXISTS total_avaliacoes integer NOT NULL DEFAULT 0;

-- 2. Dedicated table: public.prestador_pizza_bordas
CREATE TABLE IF NOT EXISTS public.prestador_pizza_bordas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestador_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  nome text NOT NULL,
  descricao text,
  preco numeric(10,2) NOT NULL DEFAULT 0 CHECK (preco >= 0),
  ativo boolean NOT NULL DEFAULT true,
  ordem_exibicao integer NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (prestador_id, nome)
);

CREATE INDEX IF NOT EXISTS idx_prestador_pizza_bordas_lookup
  ON public.prestador_pizza_bordas (prestador_id, ativo, ordem_exibicao);

ALTER TABLE public.prestador_pizza_bordas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS prestador_pizza_bordas_select_public ON public.prestador_pizza_bordas;
CREATE POLICY prestador_pizza_bordas_select_public
  ON public.prestador_pizza_bordas
  FOR SELECT
  TO anon, authenticated
  USING (
    ativo = true
    OR prestador_id = auth.uid()
    OR public.is_admin()
    OR public.is_establishment_operator_for_owner(prestador_id, 'pizzas')
  );

DROP POLICY IF EXISTS prestador_pizza_bordas_manage_owner ON public.prestador_pizza_bordas;
CREATE POLICY prestador_pizza_bordas_manage_owner
  ON public.prestador_pizza_bordas
  FOR ALL
  TO authenticated
  USING (
    prestador_id = auth.uid()
    OR public.is_admin()
    OR public.is_establishment_operator_for_owner(prestador_id, 'pizzas')
  )
  WITH CHECK (
    prestador_id = auth.uid()
    OR public.is_admin()
    OR public.is_establishment_operator_for_owner(prestador_id, 'pizzas')
  );

-- 3. Dedicated table: public.prestador_pizza_bebidas
CREATE TABLE IF NOT EXISTS public.prestador_pizza_bebidas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestador_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  nome text NOT NULL,
  volume text,
  categoria text NOT NULL DEFAULT 'Refrigerantes',
  preco numeric(10,2) NOT NULL DEFAULT 0 CHECK (preco >= 0),
  foto_url text,
  ativo boolean NOT NULL DEFAULT true,
  em_estoque boolean NOT NULL DEFAULT true,
  ordem_exibicao integer NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (prestador_id, nome)
);

CREATE INDEX IF NOT EXISTS idx_prestador_pizza_bebidas_lookup
  ON public.prestador_pizza_bebidas (prestador_id, ativo, em_estoque, ordem_exibicao);

ALTER TABLE public.prestador_pizza_bebidas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS prestador_pizza_bebidas_select_public ON public.prestador_pizza_bebidas;
CREATE POLICY prestador_pizza_bebidas_select_public
  ON public.prestador_pizza_bebidas
  FOR SELECT
  TO anon, authenticated
  USING (
    (ativo = true AND em_estoque = true)
    OR prestador_id = auth.uid()
    OR public.is_admin()
    OR public.is_establishment_operator_for_owner(prestador_id, 'pizzas')
  );

DROP POLICY IF EXISTS prestador_pizza_bebidas_manage_owner ON public.prestador_pizza_bebidas;
CREATE POLICY prestador_pizza_bebidas_manage_owner
  ON public.prestador_pizza_bebidas
  FOR ALL
  TO authenticated
  USING (
    prestador_id = auth.uid()
    OR public.is_admin()
    OR public.is_establishment_operator_for_owner(prestador_id, 'pizzas')
  )
  WITH CHECK (
    prestador_id = auth.uid()
    OR public.is_admin()
    OR public.is_establishment_operator_for_owner(prestador_id, 'pizzas')
  );

-- 4. Structured order storage for bordas & bebidas without FK conflict
ALTER TABLE public.pizza_pedidos
  ADD COLUMN IF NOT EXISTS itens_detalhados jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.pizza_pedido_itens
  ALTER COLUMN sabor_1_id DROP NOT NULL;

ALTER TABLE public.pizza_pedido_itens
  ADD COLUMN IF NOT EXISTS borda_custom_id uuid REFERENCES public.prestador_pizza_bordas(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS bebida_id uuid REFERENCES public.prestador_pizza_bebidas(id) ON DELETE SET NULL;

GRANT SELECT ON public.prestador_pizza_bordas TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.prestador_pizza_bordas TO authenticated;
GRANT SELECT ON public.prestador_pizza_bebidas TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.prestador_pizza_bebidas TO authenticated;

NOTIFY pgrst, 'reload schema';
