-- =============================================================================
-- v1.51.2 — Categorias múltiplas, tamanhos disponíveis por sabor e descrição
-- para itens "Outros" no Cardápio da Pizzaria.
-- 100% DDL pura (ZERO seeds, 100% idempotente via ADD COLUMN IF NOT EXISTS).
-- =============================================================================

ALTER TABLE public.prestador_pizza_cardapio_config
  ADD COLUMN IF NOT EXISTS categorias_sabor text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS tamanhos_disponiveis text[];

ALTER TABLE public.prestador_pizza_bebidas
  ADD COLUMN IF NOT EXISTS descricao text;

COMMENT ON COLUMN public.prestador_pizza_cardapio_config.categorias_sabor IS
  'Lista de categorias simultâneas do sabor (ex.: Queijo, Vegetariana/Vegana, Vegetais).';
COMMENT ON COLUMN public.prestador_pizza_cardapio_config.tamanhos_disponiveis IS
  'Tamanhos ofertados para este sabor (broto, media, grande, familia). NULL herda todos os tamanhos ativos.';
COMMENT ON COLUMN public.prestador_pizza_bebidas.descricao IS
  'Descrição curta opcional para bebidas ou itens da aba Outros.';
