-- ============================================================================
-- Migration: 20261213020000_adegas_ratings_promos_temperature_and_notes.sql
-- v1.41.0: Upgrade estrutural 100% DDL pura para o módulo Adegas
--   1) prestador_adega: tempo_medio_preparo_min, avaliacao_media, total_avaliacoes
--   2) adega_catalogo_itens: suporta_temperatura, is_combo (+ backfill bebidas)
--   3) prestador_adega_cardapio_config: em_promocao, preco_promocional, is_combo, oferece_temperatura
--   4) adega_pedidos: observacoes
--   5) adega_pedido_itens: temperatura ('gelada' | 'natural')
-- ZERO seed de lojas ou usuários de teste neste arquivo.
-- ============================================================================

-- 1) prestador_adega: tempo médio e avaliações
ALTER TABLE public.prestador_adega
  ADD COLUMN IF NOT EXISTS tempo_medio_preparo_min integer NOT NULL DEFAULT 25,
  ADD COLUMN IF NOT EXISTS avaliacao_media numeric(3,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_avaliacoes integer NOT NULL DEFAULT 0;

-- 2) adega_catalogo_itens: suporte à temperatura e combos
ALTER TABLE public.adega_catalogo_itens
  ADD COLUMN IF NOT EXISTS suporta_temperatura boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_combo boolean NOT NULL DEFAULT false;

-- Backfill estrutural seguro no catálogo global: bebidas suportam Gelada / Natural
UPDATE public.adega_catalogo_itens
SET suporta_temperatura = true
WHERE secao IN ('bebidas_alcoolicas', 'bebidas_nao_alcoolicas')
  AND suporta_temperatura = false;

-- 3) prestador_adega_cardapio_config: promoções, combos e temperatura
ALTER TABLE public.prestador_adega_cardapio_config
  ADD COLUMN IF NOT EXISTS em_promocao boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS preco_promocional numeric(10,2),
  ADD COLUMN IF NOT EXISTS is_combo boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS oferece_temperatura boolean NOT NULL DEFAULT false;

-- 4) adega_pedidos: observações do cliente
ALTER TABLE public.adega_pedidos
  ADD COLUMN IF NOT EXISTS observacoes text;

-- 5) adega_pedido_itens: temperatura escolhida ('gelada' | 'natural')
ALTER TABLE public.adega_pedido_itens
  ADD COLUMN IF NOT EXISTS temperatura text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'adega_pedido_itens_temperatura_check'
      AND conrelid = 'public.adega_pedido_itens'::regclass
  ) THEN
    ALTER TABLE public.adega_pedido_itens
      ADD CONSTRAINT adega_pedido_itens_temperatura_check
      CHECK (temperatura IS NULL OR temperatura IN ('gelada', 'natural'));
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
