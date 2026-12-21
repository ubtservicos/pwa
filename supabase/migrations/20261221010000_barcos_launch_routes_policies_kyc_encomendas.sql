-- =============================================================================
-- v1.56.0: Lançamento Oficial BARCOS — Tabela de Rotas/Tarifas (Táxi Boat & Encomendas),
-- Políticas Configuráveis (Antecedência & Cancelamento), Itens Inclusos,
-- KYC Náutico Não Restritivo, Fotos/Dimensões de Encomendas & Storage RLS.
-- 100% DDL pura (ZERO seeds de embarcações, roteiros, rotas, reservas ou usuários).
-- =============================================================================

-- 1. Nova tabela public.barco_rotas_tarifas (Tabela de Preços por Rota/Píer)
CREATE TABLE IF NOT EXISTS public.barco_rotas_tarifas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  embarcacao_id uuid NOT NULL REFERENCES public.barco_embarcacoes(id) ON DELETE CASCADE,
  prestador_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  origem_local text NOT NULL,
  destino_local text NOT NULL,
  tempo_estimado_min integer CHECK (tempo_estimado_min IS NULL OR tempo_estimado_min > 0),
  aceita_taxi_boat boolean NOT NULL DEFAULT true,
  preco_taxi_boat numeric(10,2) CHECK (preco_taxi_boat IS NULL OR preco_taxi_boat >= 0),
  aceita_encomenda boolean NOT NULL DEFAULT false,
  preco_encomenda numeric(10,2) CHECK (preco_encomenda IS NULL OR preco_encomenda >= 0),
  observacoes text,
  ativo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_barco_rotas_tarifas_embarcacao_ativo
  ON public.barco_rotas_tarifas (embarcacao_id, ativo);

CREATE INDEX IF NOT EXISTS idx_barco_rotas_tarifas_prestador
  ON public.barco_rotas_tarifas (prestador_id);

CREATE INDEX IF NOT EXISTS idx_barco_rotas_tarifas_modalidades
  ON public.barco_rotas_tarifas (aceita_taxi_boat, aceita_encomenda, ativo);

ALTER TABLE public.barco_rotas_tarifas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS barco_rotas_tarifas_select_public_or_owner_admin ON public.barco_rotas_tarifas;
CREATE POLICY barco_rotas_tarifas_select_public_or_owner_admin
  ON public.barco_rotas_tarifas
  FOR SELECT
  TO authenticated
  USING (
    (
      ativo = true
      AND EXISTS (
        SELECT 1
        FROM public.barco_embarcacoes b
        WHERE b.id = barco_rotas_tarifas.embarcacao_id
          AND b.kyc_status = 'approved'::text
      )
    )
    OR (prestador_id = auth.uid())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS barco_rotas_tarifas_write_owner_or_admin ON public.barco_rotas_tarifas;
CREATE POLICY barco_rotas_tarifas_write_owner_or_admin
  ON public.barco_rotas_tarifas
  FOR ALL
  TO authenticated
  USING (
    (prestador_id = auth.uid())
    OR public.is_admin()
  )
  WITH CHECK (
    (prestador_id = auth.uid())
    OR public.is_admin()
  );

-- 2. Novas colunas em public.barco_embarcacoes (Regras configuráveis + KYC não restritivo)
ALTER TABLE public.barco_embarcacoes
  ADD COLUMN IF NOT EXISTS prazo_antecedencia_horas integer NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS cancel_full_hours integer NOT NULL DEFAULT 24,
  ADD COLUMN IF NOT EXISTS cancel_partial_hours integer NOT NULL DEFAULT 12,
  ADD COLUMN IF NOT EXISTS cancel_partial_pct numeric(5,2) NOT NULL DEFAULT 50,
  ADD COLUMN IF NOT EXISTS kyc_docs_status jsonb NOT NULL DEFAULT '{}'::jsonb;

-- 3. Nova coluna em public.barco_roteiros (Itens inclusos / comodidades)
ALTER TABLE public.barco_roteiros
  ADD COLUMN IF NOT EXISTS itens_inclusos jsonb NOT NULL DEFAULT '[]'::jsonb;

-- 4. Novas colunas em public.barco_reservas (Rota/Tarifa, Encomenda fotos/dimensões, Quórum & Mau Tempo)
ALTER TABLE public.barco_reservas
  ADD COLUMN IF NOT EXISTS rota_tarifa_id uuid REFERENCES public.barco_rotas_tarifas(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS encomenda_fotos jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS encomenda_dimensoes_cm jsonb,
  ADD COLUMN IF NOT EXISTS cancelamento_tipo text,
  ADD COLUMN IF NOT EXISTS cancelamento_motivo text,
  ADD COLUMN IF NOT EXISTS reembolso_pct_aplicado numeric(5,2),
  ADD COLUMN IF NOT EXISTS reagendamento_solicitado boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS saida_autorizada_sem_quorum boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'barco_reservas_cancelamento_tipo_check'
      AND conrelid = 'public.barco_reservas'::regclass
  ) THEN
    ALTER TABLE public.barco_reservas
      ADD CONSTRAINT barco_reservas_cancelamento_tipo_check
      CHECK (
        cancelamento_tipo IS NULL
        OR cancelamento_tipo IN ('mau_tempo', 'quorum_insuficiente', 'cliente', 'comandante')
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_barco_reservas_rota_tarifa
  ON public.barco_reservas (rota_tarifa_id)
  WHERE rota_tarifa_id IS NOT NULL;

-- 5. Storage RLS para fotos de encomendas marítimas em kyc-documents/barcos-encomendas/<auth.uid()>/...
DROP POLICY IF EXISTS barcos_encomendas_storage_insert_own ON storage.objects;
CREATE POLICY barcos_encomendas_storage_insert_own
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'kyc-documents'
    AND (storage.foldername(name))[1] = 'barcos-encomendas'
    AND (storage.foldername(name))[2] = (auth.uid())::text
  );

DROP POLICY IF EXISTS barcos_encomendas_storage_select_authorized ON storage.objects;
CREATE POLICY barcos_encomendas_storage_select_authorized
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'kyc-documents'
    AND (storage.foldername(name))[1] = 'barcos-encomendas'
    AND (
      (storage.foldername(name))[2] = (auth.uid())::text
      OR public.is_admin()
      OR EXISTS (
        SELECT 1
        FROM public.barco_reservas br
        WHERE br.prestador_id = auth.uid()
          AND (br.tomador_id)::text = (storage.foldername(name))[2]
      )
    )
  );

DROP POLICY IF EXISTS barcos_encomendas_storage_update_delete_own ON storage.objects;
CREATE POLICY barcos_encomendas_storage_update_delete_own
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'kyc-documents'
    AND (storage.foldername(name))[1] = 'barcos-encomendas'
    AND (
      (storage.foldername(name))[2] = (auth.uid())::text
      OR public.is_admin()
    )
  );

NOTIFY pgrst, 'reload schema';
