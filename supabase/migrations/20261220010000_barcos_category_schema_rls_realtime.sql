-- =============================================================================
-- v1.54.0: Nova Categoria BARCOS — Schema Relacional, RLS e Realtime
-- 100% DDL pura (ZERO seeds de embarcações, roteiros, reservas ou usuários).
-- Projetada desde o dia 1 para promoção limpa a Produção (sem módulo de Equipe).
-- =============================================================================

-- 1. Embarcações, KYC Náutico & Telemetria GPS
CREATE TABLE IF NOT EXISTS public.barco_embarcacoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestador_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  nome_embarcacao text NOT NULL,
  tipo_embarcacao text NOT NULL
    CHECK (tipo_embarcacao IN (
      'lancha',
      'escuna',
      'voadeira',
      'chatinha',
      'flexboat',
      'veleiro_catamara',
      'trainera_bote',
      'outro'
    )),
  capacidade_min_passageiros integer NOT NULL DEFAULT 1
    CHECK (capacidade_min_passageiros >= 1),
  capacidade_max_passageiros integer NOT NULL
    CHECK (capacidade_max_passageiros >= capacidade_min_passageiros),
  inscricao_capitania text,
  categoria_habilitacao text,
  documento_embarcacao_url text,
  documento_habilitacao_url text,
  fotos_embarcacao jsonb NOT NULL DEFAULT '[]'::jsonb,
  ponto_embarque_principal text,
  kyc_status text NOT NULL DEFAULT 'pending'
    CHECK (kyc_status IN ('pending', 'approved', 'rejected')),
  kyc_observacoes text,
  kyc_aprovado_em timestamptz,
  kyc_aprovado_por uuid,
  aceita_passeio boolean NOT NULL DEFAULT true,
  aceita_taxi_boat boolean NOT NULL DEFAULT false,
  aceita_encomenda boolean NOT NULL DEFAULT false,
  tarifa_base_taxi_boat numeric(10,2),
  tarifa_base_encomenda numeric(10,2),
  is_online boolean NOT NULL DEFAULT false,
  modalidade_ativa text
    CHECK (
      modalidade_ativa IS NULL
      OR modalidade_ativa IN ('passeio', 'taxi_boat', 'encomenda', 'disponivel')
    ),
  lat double precision,
  lng double precision,
  heading double precision,
  speed_knots double precision,
  gps_updated_at timestamptz,
  is_teste boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_barco_embarcacoes_prestador
  ON public.barco_embarcacoes (prestador_id);

CREATE INDEX IF NOT EXISTS idx_barco_embarcacoes_kyc_online
  ON public.barco_embarcacoes (kyc_status, is_online);

CREATE INDEX IF NOT EXISTS idx_barco_embarcacoes_tipo
  ON public.barco_embarcacoes (tipo_embarcacao);

-- 2. Roteiros de Passeios + Precificação Individual, Grupo Fechado e Combos
CREATE TABLE IF NOT EXISTS public.barco_roteiros (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  embarcacao_id uuid NOT NULL REFERENCES public.barco_embarcacoes(id) ON DELETE CASCADE,
  prestador_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  titulo text NOT NULL,
  descricao text,
  ponto_embarque text NOT NULL,
  ponto_embarque_lat double precision,
  ponto_embarque_lng double precision,
  paradas jsonb NOT NULL DEFAULT '[]'::jsonb,
  duracao_minutos integer NOT NULL DEFAULT 240 CHECK (duracao_minutos > 0),
  horarios_saida jsonb NOT NULL DEFAULT '[]'::jsonb,
  dias_semana jsonb NOT NULL DEFAULT '["seg","ter","qua","qui","sex","sab","dom"]'::jsonb,
  min_passageiros integer NOT NULL DEFAULT 2 CHECK (min_passageiros >= 1),
  max_passageiros integer NOT NULL DEFAULT 12 CHECK (max_passageiros >= min_passageiros),
  aceita_individual boolean NOT NULL DEFAULT true,
  preco_individual numeric(10,2),
  aceita_grupo_fechado boolean NOT NULL DEFAULT false,
  preco_grupo_fechado numeric(10,2),
  combos jsonb NOT NULL DEFAULT '[]'::jsonb,
  ativo boolean NOT NULL DEFAULT true,
  destaque boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_barco_roteiros_embarcacao
  ON public.barco_roteiros (embarcacao_id);

CREATE INDEX IF NOT EXISTS idx_barco_roteiros_prestador_ativo
  ON public.barco_roteiros (prestador_id, ativo);

-- 3. Reservas de Passeios, Solicitações de Táxi Boat e Encomendas Marítimas
CREATE TABLE IF NOT EXISTS public.barco_reservas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo_curto text,
  tipo_servico text NOT NULL
    CHECK (tipo_servico IN ('passeio', 'taxi_boat', 'encomenda')),
  embarcacao_id uuid REFERENCES public.barco_embarcacoes(id) ON DELETE SET NULL,
  roteiro_id uuid REFERENCES public.barco_roteiros(id) ON DELETE SET NULL,
  prestador_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  tomador_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  data_agendada date NOT NULL,
  horario_agendado text,
  modalidade_preco text NOT NULL
    CHECK (modalidade_preco IN ('individual', 'grupo_fechado', 'combo', 'taxi_boat', 'encomenda')),
  combo_nome text,
  qtd_passageiros integer NOT NULL DEFAULT 1 CHECK (qtd_passageiros >= 1),
  origem_local text,
  origem_lat double precision,
  origem_lng double precision,
  destino_local text,
  destino_lat double precision,
  destino_lng double precision,
  encomenda_descricao text,
  encomenda_peso_kg numeric(8,2),
  encomenda_destinatario_nome text,
  encomenda_destinatario_telefone text,
  valor_bruto numeric(10,2) NOT NULL CHECK (valor_bruto >= 0),
  taxa_ubt_valor numeric(10,2),
  valor_liquido_prestador numeric(10,2),
  status text NOT NULL DEFAULT 'pending_payment'
    CHECK (status IN (
      'pending_payment',
      'confirmed',
      'waiting_min_passengers',
      'boarding',
      'in_progress',
      'completed',
      'cancelled'
    )),
  payment_status text NOT NULL DEFAULT 'pending',
  delivery_pin text,
  observacoes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_barco_reservas_data_status
  ON public.barco_reservas (data_agendada, status);

CREATE INDEX IF NOT EXISTS idx_barco_reservas_embarcacao
  ON public.barco_reservas (embarcacao_id, data_agendada);

CREATE INDEX IF NOT EXISTS idx_barco_reservas_roteiro_data
  ON public.barco_reservas (roteiro_id, data_agendada, horario_agendado);

CREATE INDEX IF NOT EXISTS idx_barco_reservas_participantes
  ON public.barco_reservas (prestador_id, tomador_id);

-- 4. Row Level Security (RLS)
ALTER TABLE public.barco_embarcacoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.barco_roteiros ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.barco_reservas ENABLE ROW LEVEL SECURITY;

-- Policies: barco_embarcacoes
DROP POLICY IF EXISTS barco_embarcacoes_select_public_or_owner_admin ON public.barco_embarcacoes;
CREATE POLICY barco_embarcacoes_select_public_or_owner_admin
  ON public.barco_embarcacoes
  FOR SELECT
  TO authenticated
  USING (
    (kyc_status = 'approved'::text)
    OR (prestador_id = auth.uid())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS barco_embarcacoes_insert_owner_or_admin ON public.barco_embarcacoes;
CREATE POLICY barco_embarcacoes_insert_owner_or_admin
  ON public.barco_embarcacoes
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (prestador_id = auth.uid())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS barco_embarcacoes_update_owner_or_admin ON public.barco_embarcacoes;
CREATE POLICY barco_embarcacoes_update_owner_or_admin
  ON public.barco_embarcacoes
  FOR UPDATE
  TO authenticated
  USING (
    (prestador_id = auth.uid())
    OR public.is_admin()
  )
  WITH CHECK (
    (prestador_id = auth.uid())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS barco_embarcacoes_delete_admin ON public.barco_embarcacoes;
CREATE POLICY barco_embarcacoes_delete_admin
  ON public.barco_embarcacoes
  FOR DELETE
  TO authenticated
  USING (
    (prestador_id = auth.uid())
    OR public.is_admin()
  );

-- Policies: barco_roteiros
DROP POLICY IF EXISTS barco_roteiros_select_public_or_owner_admin ON public.barco_roteiros;
CREATE POLICY barco_roteiros_select_public_or_owner_admin
  ON public.barco_roteiros
  FOR SELECT
  TO authenticated
  USING (
    (
      ativo = true
      AND EXISTS (
        SELECT 1
        FROM public.barco_embarcacoes b
        WHERE b.id = barco_roteiros.embarcacao_id
          AND b.kyc_status = 'approved'::text
      )
    )
    OR (prestador_id = auth.uid())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS barco_roteiros_write_owner_or_admin ON public.barco_roteiros;
CREATE POLICY barco_roteiros_write_owner_or_admin
  ON public.barco_roteiros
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

-- Policies: barco_reservas
DROP POLICY IF EXISTS barco_reservas_select_participants_or_admin ON public.barco_reservas;
CREATE POLICY barco_reservas_select_participants_or_admin
  ON public.barco_reservas
  FOR SELECT
  TO authenticated
  USING (
    (tomador_id = auth.uid())
    OR (prestador_id = auth.uid())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS barco_reservas_insert_tomador_or_admin ON public.barco_reservas;
CREATE POLICY barco_reservas_insert_tomador_or_admin
  ON public.barco_reservas
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (tomador_id = auth.uid())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS barco_reservas_update_participants_or_admin ON public.barco_reservas;
CREATE POLICY barco_reservas_update_participants_or_admin
  ON public.barco_reservas
  FOR UPDATE
  TO authenticated
  USING (
    (tomador_id = auth.uid())
    OR (prestador_id = auth.uid())
    OR public.is_admin()
  )
  WITH CHECK (
    (tomador_id = auth.uid())
    OR (prestador_id = auth.uid())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS barco_reservas_delete_admin ON public.barco_reservas;
CREATE POLICY barco_reservas_delete_admin
  ON public.barco_reservas
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- 5. Publicação Supabase Realtime (idempotente)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'barco_embarcacoes'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.barco_embarcacoes;
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'barco_reservas'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.barco_reservas;
    END IF;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
