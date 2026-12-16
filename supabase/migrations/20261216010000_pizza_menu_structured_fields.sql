-- =============================================================================
-- v1.51.0 — Colunas estruturadas para o Redesign do Cardápio da Pizzaria
-- 100% DDL pura (ZERO seeds, 100% idempotente via ADD COLUMN IF NOT EXISTS).
-- =============================================================================

ALTER TABLE public.prestador_pizza_cardapio_config
  ADD COLUMN IF NOT EXISTS categoria_sabor text,
  ADD COLUMN IF NOT EXISTS permite_meio_a_meio boolean;

ALTER TABLE public.prestador_pizza_bordas
  ADD COLUMN IF NOT EXISTS ingredientes_tags text[] NOT NULL DEFAULT '{}'::text[];

ALTER TABLE public.prestador_pizza_bebidas
  ADD COLUMN IF NOT EXISTS nacionalidade text;

COMMENT ON COLUMN public.prestador_pizza_cardapio_config.categoria_sabor IS
  'Categoria estruturada do sabor (Queijo, Carne & Embutidos, Frango, Frutos do Mar, Vegetariana/Vegana, Vegetais, Doce).';
COMMENT ON COLUMN public.prestador_pizza_cardapio_config.permite_meio_a_meio IS
  'Override por pizzaria indicando se o sabor aceita venda meio a meio (NULL herda pizza_catalogo_itens.permite_meio_a_meio).';
COMMENT ON COLUMN public.prestador_pizza_bordas.ingredientes_tags IS
  'Lista de ingredientes selecionados da borda recheada.';
COMMENT ON COLUMN public.prestador_pizza_bebidas.nacionalidade IS
  'País de origem da bebida (exibido especialmente quando categoria = Vinhos).';
