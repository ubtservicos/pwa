-- =============================================================================
-- v1.54.1: Categoria BARCOS — Checkout, Split, NFS-e RLS e Ocupação de Saídas
-- 100% DDL pura (ZERO seeds de embarcações, roteiros, reservas ou usuários).
-- =============================================================================

-- 1. Colunas de pagamento, split e despacho NFS-e em barco_reservas
ALTER TABLE public.barco_reservas
  ADD COLUMN IF NOT EXISTS payment_method text,
  ADD COLUMN IF NOT EXISTS mp_payment_id text,
  ADD COLUMN IF NOT EXISTS pix_copy_paste text,
  ADD COLUMN IF NOT EXISTS taxa_ubt_pct_aplicada numeric(6,2),
  ADD COLUMN IF NOT EXISTS nfse_emissao_id uuid,
  ADD COLUMN IF NOT EXISTS nfse_dispatch_status text;

-- 2. Expandir CHECK de service_type em pagamentos_split para aceitar 'barcos' e 'barco'
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.pagamentos_split'::regclass
      AND conname = 'pagamentos_split_service_type_check'
  ) THEN
    ALTER TABLE public.pagamentos_split
      DROP CONSTRAINT pagamentos_split_service_type_check;
  END IF;

  ALTER TABLE public.pagamentos_split
    ADD CONSTRAINT pagamentos_split_service_type_check
    CHECK (
      service_type = ANY (
        ARRAY[
          'mototaxi'::text,
          'carro'::text,
          'diarista'::text,
          'ambulante'::text,
          'coco'::text,
          'pizza'::text,
          'adega'::text,
          'barco'::text,
          'barcos'::text
        ]
      )
    );
END $$;

-- 3. RPC SECURITY DEFINER (zero PII) para consultar lotação / quórum de um roteiro em data+horário
CREATE OR REPLACE FUNCTION public.get_barco_roteiro_slot_occupancy(
  p_roteiro_id uuid,
  p_data_agendada date,
  p_horario_agendado text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_booked_passengers integer := 0;
  v_has_private_group boolean := false;
  v_active_bookings integer := 0;
BEGIN
  IF p_roteiro_id IS NULL OR p_data_agendada IS NULL THEN
    RETURN jsonb_build_object(
      'booked_passengers', 0,
      'has_private_group', false,
      'has_partial_bookings', false,
      'active_bookings', 0
    );
  END IF;

  SELECT
    COALESCE(SUM(qtd_passageiros), 0)::integer,
    COALESCE(BOOL_OR(modalidade_preco = 'grupo_fechado'), false),
    COUNT(*)::integer
  INTO v_booked_passengers, v_has_private_group, v_active_bookings
  FROM public.barco_reservas
  WHERE roteiro_id = p_roteiro_id
    AND data_agendada = p_data_agendada
    AND (
      p_horario_agendado IS NULL
      OR trim(p_horario_agendado) = ''
      OR COALESCE(horario_agendado, '') = trim(p_horario_agendado)
    )
    AND status IN ('confirmed', 'waiting_min_passengers', 'boarding', 'in_progress');

  RETURN jsonb_build_object(
    'booked_passengers', v_booked_passengers,
    'has_private_group', v_has_private_group,
    'has_partial_bookings', (v_booked_passengers > 0 AND NOT v_has_private_group),
    'active_bookings', v_active_bookings
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_barco_roteiro_slot_occupancy(uuid, date, text) TO authenticated;

-- 4. RLS em nfse_emissoes permitindo leitura da NFS-e pelo comandante ou comprador de barco_reservas
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'nfse_emissoes'
  ) THEN
    DROP POLICY IF EXISTS nfse_emissoes_barco_participant_select ON public.nfse_emissoes;
    CREATE POLICY nfse_emissoes_barco_participant_select
      ON public.nfse_emissoes
      FOR SELECT
      TO authenticated
      USING (
        origem_tipo IN ('barco_reserva', 'barcos', 'barco')
        AND EXISTS (
          SELECT 1
          FROM public.barco_reservas br
          WHERE br.id = nfse_emissoes.origem_id
            AND (br.prestador_id = auth.uid() OR br.tomador_id = auth.uid())
        )
      );
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
