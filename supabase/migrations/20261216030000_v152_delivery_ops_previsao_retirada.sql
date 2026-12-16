-- v1.52.0: Colunas opcionais de previsão de retirada em pizza_pedidos e adega_pedidos (100% DDL pura, zero seeds)
ALTER TABLE public.pizza_pedidos
  ADD COLUMN IF NOT EXISTS previsao_retirada_minutos integer,
  ADD COLUMN IF NOT EXISTS previsao_retirada_em timestamptz;

ALTER TABLE public.adega_pedidos
  ADD COLUMN IF NOT EXISTS previsao_retirada_minutos integer,
  ADD COLUMN IF NOT EXISTS previsao_retirada_em timestamptz;
