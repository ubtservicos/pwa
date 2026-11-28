-- ============================================================================
-- Migration: 20261128120000_diaristas_vertical_foundation.sql
-- Release: v1.11.0-diaristas-core-db-and-edge-functions (Fase 1 de 3 — Diaristas)
-- Goals:
--   1) Version & harden diarista_perfis, diarista_agendamentos,
--      diarista_materiais_padrao, diarista_materiais_precos_declarados,
--      vw_diarista_materiais_media_7d with strict RLS and KYC triggers.
--   2) Create diarista_mensagens (Realtime) and diarista_avaliacoes (with unique
--      guard), and add bairros_atuacao text[] to public.associations.
--   3) Create SECURITY DEFINER RPCs for KYC, anti double-booking schedule,
--      America/Sao_Paulo check-in/out, cancellation, transversal financials
--      (get_user_payment_history & admin_list_financial_transactions), and
--      Diaristas Association management (categoria = 'diarista').
-- ============================================================================

-- ============================================================================
-- A) VERSIONAMENTO E ENDURECIMENTO DAS TABELAS diarista_* (COM RLS ESTRITA)
-- ============================================================================

-- 1. public.diarista_perfis
CREATE TABLE IF NOT EXISTS public.diarista_perfis (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE,
  prestador_id uuid,
  nome text,
  cpf text,
  telefone text,
  chave_pix text,
  gender text,
  sexo text,
  endereco jsonb,
  bairros_atendimento text[] NOT NULL DEFAULT '{}'::text[],
  valor_por_m2 numeric(10, 2) NOT NULL DEFAULT 3.50,
  valor_minimo numeric(10, 2) NOT NULL DEFAULT 120.00,
  minimo_m2 integer NOT NULL DEFAULT 40,
  materiais text[] DEFAULT '{}'::text[],
  materiais_custom text[] DEFAULT '{}'::text[],
  materiais_detalhes jsonb DEFAULT '[]'::jsonb,
  disponibilidade jsonb NOT NULL DEFAULT '{}'::jsonb,
  horarios_por_dia jsonb DEFAULT '{}'::jsonb,
  rg_cnh_frente_url text,
  rg_cnh_verso_url text,
  selfie_url text,
  comprovante_residencia_url text,
  kyc_status text NOT NULL DEFAULT 'pending',
  kyc_notes text,
  is_online boolean NOT NULL DEFAULT false,
  lat double precision,
  lng double precision,
  location jsonb,
  rating numeric,
  total_servicos integer NOT NULL DEFAULT 0,
  anos_experiencia integer,
  leva_kit_proprio boolean NOT NULL DEFAULT false,
  atende_pets boolean NOT NULL DEFAULT false,
  referencias_texto text,
  antecedentes_photo_url text,
  antecedentes_verificado boolean NOT NULL DEFAULT false,
  certificado_photo_url text,
  mei_cnpj text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.diarista_perfis
  ADD COLUMN IF NOT EXISTS nome text,
  ADD COLUMN IF NOT EXISTS cpf text,
  ADD COLUMN IF NOT EXISTS telefone text,
  ADD COLUMN IF NOT EXISTS chave_pix text,
  ADD COLUMN IF NOT EXISTS sexo text,
  ADD COLUMN IF NOT EXISTS bairros_atendimento text[] DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS valor_por_m2 numeric(10, 2) DEFAULT 3.50,
  ADD COLUMN IF NOT EXISTS valor_minimo numeric(10, 2) DEFAULT 120.00,
  ADD COLUMN IF NOT EXISTS disponibilidade jsonb DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS horarios_por_dia jsonb DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS rg_cnh_frente_url text,
  ADD COLUMN IF NOT EXISTS rg_cnh_verso_url text,
  ADD COLUMN IF NOT EXISTS selfie_url text,
  ADD COLUMN IF NOT EXISTS comprovante_residencia_url text,
  ADD COLUMN IF NOT EXISTS kyc_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS kyc_notes text,
  ADD COLUMN IF NOT EXISTS is_online boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS lat double precision,
  ADD COLUMN IF NOT EXISTS lng double precision,
  ADD COLUMN IF NOT EXISTS location jsonb,
  ADD COLUMN IF NOT EXISTS updated_at timestamp with time zone DEFAULT now(),
  ADD COLUMN IF NOT EXISTS anos_experiencia integer,
  ADD COLUMN IF NOT EXISTS leva_kit_proprio boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS atende_pets boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS referencias_texto text,
  ADD COLUMN IF NOT EXISTS antecedentes_photo_url text,
  ADD COLUMN IF NOT EXISTS antecedentes_verificado boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS certificado_photo_url text,
  ADD COLUMN IF NOT EXISTS mei_cnpj text;

CREATE UNIQUE INDEX IF NOT EXISTS diarista_perfis_user_id_uidx
  ON public.diarista_perfis (user_id);
CREATE INDEX IF NOT EXISTS idx_diarista_perfis_kyc_status
  ON public.diarista_perfis (kyc_status);
CREATE INDEX IF NOT EXISTS idx_diarista_perfis_online
  ON public.diarista_perfis (is_online) WHERE is_online = true;

ALTER TABLE public.diarista_perfis
  DROP CONSTRAINT IF EXISTS diarista_perfis_kyc_status_check;
ALTER TABLE public.diarista_perfis
  ADD CONSTRAINT diarista_perfis_kyc_status_check
  CHECK (kyc_status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text]))
  NOT VALID;

-- Impede auto-aprovação de KYC, auto-verificação de antecedentes ou ficar online sem KYC aprovado
CREATE OR REPLACE FUNCTION public.guard_diarista_kyc_self_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.role() = 'service_role' OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.kyc_status := 'pending';
    NEW.is_online := false;
    NEW.antecedentes_verificado := false;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.kyc_status IS DISTINCT FROM OLD.kyc_status THEN
      IF NOT (OLD.kyc_status = 'rejected' AND NEW.kyc_status = 'pending') THEN
        RAISE EXCEPTION 'Somente administradores podem aprovar ou alterar o status de KYC de Diarista.'
          USING ERRCODE = '42501';
      END IF;
    END IF;

    IF COALESCE(NEW.antecedentes_verificado, false) IS DISTINCT FROM COALESCE(OLD.antecedentes_verificado, false) THEN
      RAISE EXCEPTION 'Somente administradores podem validar o selo de Antecedentes Verificados.'
        USING ERRCODE = '42501';
    END IF;

    IF COALESCE(NEW.is_online, false) = true AND NEW.kyc_status <> 'approved' THEN
      RAISE EXCEPTION 'A diarista precisa estar com KYC aprovado para ficar online.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sync_diarista_kyc_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  IF NEW.kyc_status = 'pending' THEN
    UPDATE public.usuarios
    SET under_review = true
    WHERE id = NEW.user_id
      AND COALESCE(role, 'tomador') <> 'prestador';
  ELSIF NEW.kyc_status = 'approved' THEN
    UPDATE public.usuarios
    SET role = 'prestador', status = 'active', under_review = false
    WHERE id = NEW.user_id;

    UPDATE public.profiles
    SET role = 'prestador', is_active = true
    WHERE id = NEW.user_id;
  ELSIF NEW.kyc_status = 'rejected' THEN
    UPDATE public.usuarios
    SET under_review = false
    WHERE id = NEW.user_id;
  END IF;

  -- Sincroniza espelho em public.kyc_profiles (best-effort)
  BEGIN
    UPDATE public.kyc_profiles
    SET
      document_number = COALESCE(NULLIF(BTRIM(NEW.cpf), ''), document_number),
      document_type = COALESCE(document_type, 'CPF'),
      status = NEW.kyc_status,
      notes = NEW.kyc_notes,
      updated_at = now()
    WHERE user_id = NEW.user_id;

    IF NOT FOUND THEN
      INSERT INTO public.kyc_profiles (user_id, document_number, document_type, status, notes, created_at, updated_at)
      VALUES (NEW.user_id, NULLIF(BTRIM(NEW.cpf), ''), 'CPF', NEW.kyc_status, NEW.kyc_notes, now(), now());
    END IF;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS on_diarista_perfis_updated ON public.diarista_perfis;
CREATE TRIGGER on_diarista_perfis_updated
  BEFORE UPDATE ON public.diarista_perfis
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS trg_guard_diarista_kyc ON public.diarista_perfis;
CREATE TRIGGER trg_guard_diarista_kyc
  BEFORE INSERT OR UPDATE ON public.diarista_perfis
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_diarista_kyc_self_escalation();

DROP TRIGGER IF EXISTS trg_sync_diarista_kyc ON public.diarista_perfis;
CREATE TRIGGER trg_sync_diarista_kyc
  AFTER INSERT OR UPDATE OR DELETE ON public.diarista_perfis
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_diarista_kyc_status();

ALTER TABLE public.diarista_perfis ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'diarista_perfis'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.diarista_perfis', pol.policyname);
  END LOOP;
END $$;

CREATE POLICY "diarista_perfis_select_approved_owner_or_admin"
  ON public.diarista_perfis
  FOR SELECT
  USING (
    kyc_status = 'approved'
    OR auth.uid() = user_id
    OR public.is_current_usuario(user_id)
    OR public.is_admin()
  );

CREATE POLICY "diarista_perfis_insert_owner_or_admin"
  ON public.diarista_perfis
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_admin()
    OR (
      (auth.uid() = user_id OR public.is_current_usuario(user_id))
      AND kyc_status = 'pending'
      AND is_online = false
      AND COALESCE(antecedentes_verificado, false) = false
    )
  );

CREATE POLICY "diarista_perfis_update_owner_or_admin"
  ON public.diarista_perfis
  FOR UPDATE
  TO authenticated
  USING (
    auth.uid() = user_id
    OR public.is_current_usuario(user_id)
    OR public.is_admin()
  )
  WITH CHECK (
    public.is_admin()
    OR (
      (auth.uid() = user_id OR public.is_current_usuario(user_id))
      AND (is_online = false OR kyc_status = 'approved')
    )
  );

CREATE POLICY "diarista_perfis_delete_admin"
  ON public.diarista_perfis
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

CREATE POLICY "diarista_perfis_service_role_all"
  ON public.diarista_perfis
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- 2. public.diarista_agendamentos
CREATE TABLE IF NOT EXISTS public.diarista_agendamentos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  status text NOT NULL DEFAULT 'pending_confirm',
  tomador_id uuid NOT NULL,
  diarista_id uuid NOT NULL,
  data date NOT NULL,
  hora time without time zone NOT NULL,
  local jsonb NOT NULL DEFAULT '{}'::jsonb,
  materiais_solicitados text[] DEFAULT '{}'::text[],
  valor_base numeric(10, 2) NOT NULL DEFAULT 0.00,
  valor_materiais numeric(10, 2) NOT NULL DEFAULT 0.00,
  valor_total numeric(10, 2) NOT NULL DEFAULT 0.00,
  payment_method text,
  payment_status text DEFAULT 'pending',
  rating_tomador smallint,
  rating_diarista smallint,
  notes text,
  checkin_at timestamp with time zone,
  checkout_at timestamp with time zone,
  cancel_reason text,
  diarista_snapshot jsonb,
  pix_payment_id text,
  pix_transaction_id text,
  pix_copy_paste text,
  pix_charge_status text,
  pix_charge_created_at timestamp with time zone,
  pix_charge_expires_at timestamp with time zone,
  pix_qr_code_base64 text,
  paid_at timestamp with time zone,
  confirmed_at timestamp with time zone,
  started_at timestamp with time zone,
  completed_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.diarista_agendamentos
  ADD COLUMN IF NOT EXISTS checkin_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS checkout_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS cancel_reason text,
  ADD COLUMN IF NOT EXISTS diarista_snapshot jsonb,
  ADD COLUMN IF NOT EXISTS payment_method text,
  ADD COLUMN IF NOT EXISTS pix_payment_id text,
  ADD COLUMN IF NOT EXISTS pix_transaction_id text,
  ADD COLUMN IF NOT EXISTS pix_copy_paste text,
  ADD COLUMN IF NOT EXISTS pix_charge_status text,
  ADD COLUMN IF NOT EXISTS pix_charge_created_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS pix_charge_expires_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS pix_qr_code_base64 text,
  ADD COLUMN IF NOT EXISTS paid_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS updated_at timestamp with time zone DEFAULT now();

ALTER TABLE public.diarista_agendamentos
  DROP CONSTRAINT IF EXISTS diarista_agendamentos_status_check;
ALTER TABLE public.diarista_agendamentos
  ADD CONSTRAINT diarista_agendamentos_status_check
  CHECK (
    status = ANY (ARRAY[
      'pending_confirm'::text,
      'confirmed'::text,
      'in_progress'::text,
      'completed'::text,
      'paid'::text,
      'cancelled_tomador'::text,
      'cancelled_diarista'::text
    ])
  )
  NOT VALID;

ALTER TABLE public.diarista_agendamentos
  DROP CONSTRAINT IF EXISTS diarista_agendamentos_payment_method_check;
ALTER TABLE public.diarista_agendamentos
  ADD CONSTRAINT diarista_agendamentos_payment_method_check
  CHECK (payment_method IS NULL OR payment_method = ANY (ARRAY['pix'::text, 'card'::text]))
  NOT VALID;

CREATE INDEX IF NOT EXISTS idx_diarista_agend_tomador_created
  ON public.diarista_agendamentos (tomador_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_diarista_agend_diarista_slot
  ON public.diarista_agendamentos (diarista_id, data, hora);
CREATE INDEX IF NOT EXISTS idx_diarista_agend_diarista_status
  ON public.diarista_agendamentos (diarista_id, status);

DROP TRIGGER IF EXISTS on_diarista_agendamentos_updated ON public.diarista_agendamentos;
CREATE TRIGGER on_diarista_agendamentos_updated
  BEFORE UPDATE ON public.diarista_agendamentos
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.diarista_agendamentos ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'diarista_agendamentos'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.diarista_agendamentos', pol.policyname);
  END LOOP;
END $$;

CREATE POLICY "diarista_agendamentos_select_participant_or_admin"
  ON public.diarista_agendamentos
  FOR SELECT
  TO authenticated
  USING (
    public.is_current_usuario(tomador_id)
    OR public.is_current_usuario(diarista_id)
    OR public.is_admin()
  );

CREATE POLICY "diarista_agendamentos_insert_tomador_or_admin"
  ON public.diarista_agendamentos
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (public.is_current_usuario(tomador_id) OR public.is_admin())
    AND status = 'pending_confirm'
  );

CREATE POLICY "diarista_agendamentos_update_participant_or_admin"
  ON public.diarista_agendamentos
  FOR UPDATE
  TO authenticated
  USING (
    public.is_current_usuario(tomador_id)
    OR public.is_current_usuario(diarista_id)
    OR public.is_admin()
  )
  WITH CHECK (
    (public.is_current_usuario(tomador_id) OR public.is_current_usuario(diarista_id) OR public.is_admin())
    AND (status <> 'paid' OR public.is_admin())
  );

CREATE POLICY "diarista_agendamentos_service_role_all"
  ON public.diarista_agendamentos
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- 3. public.diarista_materiais_padrao & public.diarista_materiais_precos_declarados + view 7d
CREATE TABLE IF NOT EXISTS public.diarista_materiais_padrao (
  id text PRIMARY KEY,
  nome text NOT NULL,
  emoji text NOT NULL DEFAULT '🧴',
  categoria text NOT NULL DEFAULT 'Geral',
  preco_medio numeric(10, 2) NOT NULL DEFAULT 0.00
);

ALTER TABLE public.diarista_materiais_padrao ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'diarista_materiais_padrao'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.diarista_materiais_padrao', pol.policyname);
  END LOOP;
END $$;

CREATE POLICY "diarista_materiais_padrao_select_public"
  ON public.diarista_materiais_padrao
  FOR SELECT
  USING (true);

CREATE POLICY "diarista_materiais_padrao_insert_admin"
  ON public.diarista_materiais_padrao
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

CREATE POLICY "diarista_materiais_padrao_update_admin"
  ON public.diarista_materiais_padrao
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "diarista_materiais_padrao_delete_admin"
  ON public.diarista_materiais_padrao
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

CREATE POLICY "diarista_materiais_padrao_service_role_all"
  ON public.diarista_materiais_padrao
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

CREATE TABLE IF NOT EXISTS public.diarista_materiais_precos_declarados (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestador_id uuid NOT NULL,
  material_id text NOT NULL,
  preco numeric(10, 2) NOT NULL DEFAULT 0.00,
  created_at timestamp with time zone DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_diarista_mat_precos_prestador
  ON public.diarista_materiais_precos_declarados (prestador_id, material_id);
CREATE INDEX IF NOT EXISTS idx_diarista_mat_precos_created
  ON public.diarista_materiais_precos_declarados (created_at DESC);

ALTER TABLE public.diarista_materiais_precos_declarados ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'diarista_materiais_precos_declarados'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.diarista_materiais_precos_declarados', pol.policyname);
  END LOOP;
END $$;

CREATE POLICY "diarista_mat_precos_select_public"
  ON public.diarista_materiais_precos_declarados
  FOR SELECT
  USING (true);

CREATE POLICY "diarista_mat_precos_insert_owner_or_admin"
  ON public.diarista_materiais_precos_declarados
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = prestador_id
    OR public.is_current_usuario(prestador_id)
    OR public.is_admin()
  );

CREATE POLICY "diarista_mat_precos_update_owner_or_admin"
  ON public.diarista_materiais_precos_declarados
  FOR UPDATE
  TO authenticated
  USING (
    auth.uid() = prestador_id
    OR public.is_current_usuario(prestador_id)
    OR public.is_admin()
  )
  WITH CHECK (
    auth.uid() = prestador_id
    OR public.is_current_usuario(prestador_id)
    OR public.is_admin()
  );

CREATE POLICY "diarista_mat_precos_delete_owner_or_admin"
  ON public.diarista_materiais_precos_declarados
  FOR DELETE
  TO authenticated
  USING (
    auth.uid() = prestador_id
    OR public.is_current_usuario(prestador_id)
    OR public.is_admin()
  );

CREATE POLICY "diarista_mat_precos_service_role_all"
  ON public.diarista_materiais_precos_declarados
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

CREATE OR REPLACE VIEW public.vw_diarista_materiais_media_7d AS
SELECT
  material_id,
  avg(preco) AS preco_medio,
  count(*) AS total_declaracoes
FROM public.diarista_materiais_precos_declarados
WHERE created_at >= (now() - '7 days'::interval)
GROUP BY material_id;

GRANT SELECT ON public.vw_diarista_materiais_media_7d TO anon, authenticated;

-- 4. Chat Real: public.diarista_mensagens
CREATE TABLE IF NOT EXISTS public.diarista_mensagens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agendamento_id uuid NOT NULL REFERENCES public.diarista_agendamentos(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL,
  sender_role text NOT NULL CHECK (sender_role IN ('tomador', 'diarista')),
  message_text text NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_diarista_mensagens_agendamento_created
  ON public.diarista_mensagens (agendamento_id, created_at ASC);

ALTER TABLE public.diarista_mensagens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "diarista_mensagens_select_participant_or_admin" ON public.diarista_mensagens;
DROP POLICY IF EXISTS "diarista_mensagens_insert_participant_or_admin" ON public.diarista_mensagens;
DROP POLICY IF EXISTS "diarista_mensagens_service_role_all" ON public.diarista_mensagens;

CREATE POLICY "diarista_mensagens_select_participant_or_admin"
  ON public.diarista_mensagens
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.diarista_agendamentos da
      WHERE da.id = diarista_mensagens.agendamento_id
        AND (public.is_current_usuario(da.tomador_id) OR public.is_current_usuario(da.diarista_id))
    )
  );

CREATE POLICY "diarista_mensagens_insert_participant_or_admin"
  ON public.diarista_mensagens
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (auth.uid() = sender_id OR public.is_current_usuario(sender_id) OR public.is_admin())
    AND (
      public.is_admin()
      OR EXISTS (
        SELECT 1 FROM public.diarista_agendamentos da
        WHERE da.id = diarista_mensagens.agendamento_id
          AND (public.is_current_usuario(da.tomador_id) OR public.is_current_usuario(da.diarista_id))
      )
    )
  );

CREATE POLICY "diarista_mensagens_service_role_all"
  ON public.diarista_mensagens
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- 5. Avaliações Reais: public.diarista_avaliacoes
CREATE TABLE IF NOT EXISTS public.diarista_avaliacoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agendamento_id uuid NOT NULL REFERENCES public.diarista_agendamentos(id) ON DELETE CASCADE,
  reviewer_id uuid NOT NULL,
  reviewed_id uuid NOT NULL,
  reviewer_role text NOT NULL CHECK (reviewer_role IN ('tomador', 'diarista')),
  rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT diarista_avaliacoes_agendamento_reviewer_key UNIQUE (agendamento_id, reviewer_id)
);

CREATE INDEX IF NOT EXISTS idx_diarista_avaliacoes_reviewed
  ON public.diarista_avaliacoes (reviewed_id, created_at DESC);

ALTER TABLE public.diarista_avaliacoes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "diarista_avaliacoes_select_public" ON public.diarista_avaliacoes;
DROP POLICY IF EXISTS "diarista_avaliacoes_insert_participant" ON public.diarista_avaliacoes;
DROP POLICY IF EXISTS "diarista_avaliacoes_service_role_all" ON public.diarista_avaliacoes;

CREATE POLICY "diarista_avaliacoes_select_public"
  ON public.diarista_avaliacoes
  FOR SELECT
  USING (true);

CREATE POLICY "diarista_avaliacoes_insert_participant"
  ON public.diarista_avaliacoes
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (auth.uid() = reviewer_id OR public.is_current_usuario(reviewer_id) OR public.is_admin())
    AND (
      public.is_admin()
      OR EXISTS (
        SELECT 1 FROM public.diarista_agendamentos da
        WHERE da.id = diarista_avaliacoes.agendamento_id
          AND da.status IN ('completed', 'paid')
          AND (public.is_current_usuario(da.tomador_id) OR public.is_current_usuario(da.diarista_id))
      )
    )
  );

CREATE POLICY "diarista_avaliacoes_service_role_all"
  ON public.diarista_avaliacoes
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- Atualiza média de avaliação em diarista_perfis automaticamente
CREATE OR REPLACE FUNCTION public.refresh_diarista_rating()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_avg numeric;
BEGIN
  IF NEW.reviewer_role = 'tomador' THEN
    SELECT ROUND(AVG(rating)::numeric, 2)
      INTO v_avg
      FROM public.diarista_avaliacoes
     WHERE reviewed_id = NEW.reviewed_id
       AND reviewer_role = 'tomador';

    UPDATE public.diarista_perfis
    SET rating = v_avg, updated_at = now()
    WHERE user_id = NEW.reviewed_id;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_refresh_diarista_rating ON public.diarista_avaliacoes;
CREATE TRIGGER trg_refresh_diarista_rating
  AFTER INSERT OR UPDATE ON public.diarista_avaliacoes
  FOR EACH ROW
  EXECUTE FUNCTION public.refresh_diarista_rating();

-- 6. Associações: bairros_atuacao text[]
ALTER TABLE public.associations
  ADD COLUMN IF NOT EXISTS bairros_atuacao text[] NOT NULL DEFAULT '{}'::text[];

-- 7. Realtime publication (diarista_agendamentos & diarista_mensagens)
DO $$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['diarista_agendamentos', 'diarista_mensagens'] LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = v_table
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
    END IF;
  END LOOP;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

-- ============================================================================
-- B) RPCS SECURITY DEFINER (KYC, ANTI DOUBLE-BOOKING, CHECK-IN/OUT, FINANCEIRO, ASSOCIAÇÕES)
-- ============================================================================

-- 1. submit_diarista_kyc(...)
CREATE OR REPLACE FUNCTION public.submit_diarista_kyc(
  p_nome text,
  p_cpf text,
  p_telefone text,
  p_chave_pix text,
  p_sexo text DEFAULT NULL,
  p_bairros_atendimento text[] DEFAULT '{}'::text[],
  p_valor_por_m2 numeric DEFAULT 3.50,
  p_valor_minimo numeric DEFAULT 120.00,
  p_minimo_m2 integer DEFAULT 40,
  p_disponibilidade jsonb DEFAULT '{}'::jsonb,
  p_horarios_por_dia jsonb DEFAULT '{}'::jsonb,
  p_rg_cnh_frente_url text DEFAULT NULL,
  p_rg_cnh_verso_url text DEFAULT NULL,
  p_selfie_url text DEFAULT NULL,
  p_comprovante_residencia_url text DEFAULT NULL,
  p_anos_experiencia integer DEFAULT NULL,
  p_leva_kit_proprio boolean DEFAULT false,
  p_atende_pets boolean DEFAULT false,
  p_referencias_texto text DEFAULT NULL,
  p_antecedentes_photo_url text DEFAULT NULL,
  p_certificado_photo_url text DEFAULT NULL,
  p_mei_cnpj text DEFAULT NULL,
  p_materiais text[] DEFAULT '{}'::text[],
  p_materiais_detalhes jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_gender text;
  v_row public.diarista_perfis%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  IF NULLIF(BTRIM(p_nome), '') IS NULL THEN
    RAISE EXCEPTION 'Nome completo é obrigatório.' USING ERRCODE = '22023';
  END IF;

  IF NULLIF(BTRIM(p_cpf), '') IS NULL THEN
    RAISE EXCEPTION 'CPF é obrigatório.' USING ERRCODE = '22023';
  END IF;

  v_gender := CASE
    WHEN lower(BTRIM(COALESCE(p_sexo, ''))) IN ('masculino', 'feminino')
      THEN lower(BTRIM(p_sexo))
    ELSE NULL
  END;

  SELECT email INTO v_email FROM auth.users WHERE id = v_uid;

  INSERT INTO public.usuarios (id, email, nome, telefone, cpf, chave_pix, role, status)
  VALUES (
    v_uid,
    COALESCE(v_email, v_uid::text || '@ubt.app'),
    BTRIM(p_nome),
    NULLIF(BTRIM(p_telefone), ''),
    NULLIF(BTRIM(p_cpf), ''),
    NULLIF(BTRIM(p_chave_pix), ''),
    'prestador',
    'active'
  )
  ON CONFLICT (id) DO UPDATE SET
    nome = COALESCE(NULLIF(BTRIM(p_nome), ''), public.usuarios.nome),
    telefone = COALESCE(NULLIF(BTRIM(p_telefone), ''), public.usuarios.telefone),
    cpf = COALESCE(NULLIF(BTRIM(p_cpf), ''), public.usuarios.cpf),
    chave_pix = COALESCE(NULLIF(BTRIM(p_chave_pix), ''), public.usuarios.chave_pix),
    updated_at = now();

  INSERT INTO public.diarista_perfis (
    user_id,
    prestador_id,
    nome,
    cpf,
    telefone,
    chave_pix,
    sexo,
    gender,
    bairros_atendimento,
    valor_por_m2,
    valor_minimo,
    minimo_m2,
    disponibilidade,
    horarios_por_dia,
    rg_cnh_frente_url,
    rg_cnh_verso_url,
    selfie_url,
    comprovante_residencia_url,
    kyc_status,
    anos_experiencia,
    leva_kit_proprio,
    atende_pets,
    referencias_texto,
    antecedentes_photo_url,
    certificado_photo_url,
    mei_cnpj,
    materiais,
    materiais_detalhes
  ) VALUES (
    v_uid,
    v_uid,
    BTRIM(p_nome),
    BTRIM(p_cpf),
    NULLIF(BTRIM(p_telefone), ''),
    NULLIF(BTRIM(p_chave_pix), ''),
    v_gender,
    v_gender,
    COALESCE(p_bairros_atendimento, '{}'::text[]),
    GREATEST(0.50, ROUND(COALESCE(p_valor_por_m2, 3.50)::numeric, 2)),
    GREATEST(0, ROUND(COALESCE(p_valor_minimo, 120.00)::numeric, 2)),
    GREATEST(10, COALESCE(p_minimo_m2, 40)),
    COALESCE(p_disponibilidade, '{}'::jsonb),
    COALESCE(p_horarios_por_dia, '{}'::jsonb),
    NULLIF(BTRIM(p_rg_cnh_frente_url), ''),
    NULLIF(BTRIM(p_rg_cnh_verso_url), ''),
    NULLIF(BTRIM(p_selfie_url), ''),
    NULLIF(BTRIM(p_comprovante_residencia_url), ''),
    'pending',
    p_anos_experiencia,
    COALESCE(p_leva_kit_proprio, false),
    COALESCE(p_atende_pets, false),
    NULLIF(BTRIM(p_referencias_texto), ''),
    NULLIF(BTRIM(p_antecedentes_photo_url), ''),
    NULLIF(BTRIM(p_certificado_photo_url), ''),
    NULLIF(BTRIM(p_mei_cnpj), ''),
    COALESCE(p_materiais, '{}'::text[]),
    COALESCE(p_materiais_detalhes, '[]'::jsonb)
  )
  ON CONFLICT (user_id) DO UPDATE SET
    prestador_id = v_uid,
    nome = EXCLUDED.nome,
    cpf = COALESCE(EXCLUDED.cpf, public.diarista_perfis.cpf),
    telefone = COALESCE(EXCLUDED.telefone, public.diarista_perfis.telefone),
    chave_pix = COALESCE(EXCLUDED.chave_pix, public.diarista_perfis.chave_pix),
    sexo = COALESCE(EXCLUDED.sexo, public.diarista_perfis.sexo),
    gender = COALESCE(EXCLUDED.gender, public.diarista_perfis.gender),
    bairros_atendimento = EXCLUDED.bairros_atendimento,
    valor_por_m2 = EXCLUDED.valor_por_m2,
    valor_minimo = EXCLUDED.valor_minimo,
    minimo_m2 = EXCLUDED.minimo_m2,
    disponibilidade = EXCLUDED.disponibilidade,
    horarios_por_dia = EXCLUDED.horarios_por_dia,
    rg_cnh_frente_url = COALESCE(EXCLUDED.rg_cnh_frente_url, public.diarista_perfis.rg_cnh_frente_url),
    rg_cnh_verso_url = COALESCE(EXCLUDED.rg_cnh_verso_url, public.diarista_perfis.rg_cnh_verso_url),
    selfie_url = COALESCE(EXCLUDED.selfie_url, public.diarista_perfis.selfie_url),
    comprovante_residencia_url = COALESCE(EXCLUDED.comprovante_residencia_url, public.diarista_perfis.comprovante_residencia_url),
    kyc_status = CASE
      WHEN public.diarista_perfis.kyc_status = 'approved' THEN 'approved'
      ELSE 'pending'
    END,
    anos_experiencia = COALESCE(EXCLUDED.anos_experiencia, public.diarista_perfis.anos_experiencia),
    leva_kit_proprio = EXCLUDED.leva_kit_proprio,
    atende_pets = EXCLUDED.atende_pets,
    referencias_texto = COALESCE(EXCLUDED.referencias_texto, public.diarista_perfis.referencias_texto),
    antecedentes_photo_url = COALESCE(EXCLUDED.antecedentes_photo_url, public.diarista_perfis.antecedentes_photo_url),
    certificado_photo_url = COALESCE(EXCLUDED.certificado_photo_url, public.diarista_perfis.certificado_photo_url),
    mei_cnpj = COALESCE(EXCLUDED.mei_cnpj, public.diarista_perfis.mei_cnpj),
    materiais = EXCLUDED.materiais,
    materiais_detalhes = EXCLUDED.materiais_detalhes,
    updated_at = now()
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.submit_diarista_kyc(
  text, text, text, text, text, text[], numeric, numeric, integer, jsonb, jsonb,
  text, text, text, text, integer, boolean, boolean, text, text, text, text, text[], jsonb
) TO authenticated;

-- 2. get_my_diarista_profile()
CREATE OR REPLACE FUNCTION public.get_my_diarista_profile()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT to_jsonb(dp)
  FROM public.diarista_perfis dp
  WHERE dp.user_id = auth.uid()
  LIMIT 1;
$function$;

GRANT EXECUTE ON FUNCTION public.get_my_diarista_profile() TO authenticated;

-- 3. Agenda Atômica & Anti Double-Booking: create_diarista_agendamento(...)
CREATE OR REPLACE FUNCTION public.create_diarista_agendamento(
  p_diarista_id uuid,
  p_data date,
  p_hora time without time zone,
  p_local jsonb,
  p_valor_base numeric,
  p_valor_materiais numeric DEFAULT 0.00,
  p_materiais_solicitados text[] DEFAULT '{}'::text[],
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_diarista public.diarista_perfis%ROWTYPE;
  v_conflict_exists boolean := false;
  v_base numeric(10, 2);
  v_mat numeric(10, 2);
  v_total numeric(10, 2);
  v_snapshot jsonb;
  v_ag public.diarista_agendamentos%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  IF p_diarista_id IS NULL OR p_data IS NULL OR p_hora IS NULL THEN
    RAISE EXCEPTION 'Diarista, data e horário são obrigatórios.' USING ERRCODE = '22023';
  END IF;

  IF p_data < (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN
    RAISE EXCEPTION 'Não é possível agendar em uma data passada.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_diarista
  FROM public.diarista_perfis
  WHERE user_id = p_diarista_id
  LIMIT 1;

  IF NOT FOUND OR v_diarista.kyc_status <> 'approved' THEN
    RAISE EXCEPTION 'Esta diarista não está com cadastro KYC aprovado para receber agendamentos.'
      USING ERRCODE = '22023';
  END IF;

  -- Lock transacional por (diarista_id, data, hora) impedindo double-booking concorrente
  PERFORM pg_advisory_xact_lock(
    hashtext('diarista_slot:' || p_diarista_id::text || ':' || p_data::text || ':' || p_hora::text)
  );

  SELECT EXISTS (
    SELECT 1
    FROM public.diarista_agendamentos da
    WHERE da.diarista_id = p_diarista_id
      AND da.data = p_data
      AND da.hora = p_hora
      AND da.status IN ('pending_confirm', 'confirmed', 'in_progress')
  ) INTO v_conflict_exists;

  IF v_conflict_exists THEN
    RAISE EXCEPTION 'Horário indisponível: esta diarista já possui um agendamento neste dia e horário.'
      USING ERRCODE = '23505';
  END IF;

  v_base := GREATEST(COALESCE(v_diarista.valor_minimo, 0), ROUND(COALESCE(p_valor_base, 0)::numeric, 2));
  v_mat := GREATEST(0, ROUND(COALESCE(p_valor_materiais, 0)::numeric, 2));
  v_total := ROUND((v_base + v_mat)::numeric, 2);

  IF v_total <= 0 THEN
    RAISE EXCEPTION 'Valor total do agendamento deve ser maior que zero.' USING ERRCODE = '22023';
  END IF;

  v_snapshot := jsonb_build_object(
    'nome', COALESCE(v_diarista.nome, 'Diarista UBT'),
    'valor_por_m2', v_diarista.valor_por_m2,
    'valor_minimo', v_diarista.valor_minimo,
    'bairros_atendimento', COALESCE(v_diarista.bairros_atendimento, '{}'::text[]),
    'anos_experiencia', v_diarista.anos_experiencia,
    'leva_kit_proprio', COALESCE(v_diarista.leva_kit_proprio, false),
    'atende_pets', COALESCE(v_diarista.atende_pets, false),
    'referencias_texto', v_diarista.referencias_texto,
    'antecedentes_verificado', COALESCE(v_diarista.antecedentes_verificado, false),
    'certificado_photo_url', v_diarista.certificado_photo_url,
    'mei_cnpj', v_diarista.mei_cnpj
  );

  INSERT INTO public.diarista_agendamentos (
    status,
    tomador_id,
    diarista_id,
    data,
    hora,
    local,
    materiais_solicitados,
    valor_base,
    valor_materiais,
    valor_total,
    payment_status,
    notes,
    diarista_snapshot
  ) VALUES (
    'pending_confirm',
    v_uid,
    p_diarista_id,
    p_data,
    p_hora,
    COALESCE(p_local, '{}'::jsonb),
    COALESCE(p_materiais_solicitados, '{}'::text[]),
    v_base,
    v_mat,
    v_total,
    'pending',
    NULLIF(BTRIM(p_notes), ''),
    v_snapshot
  )
  RETURNING * INTO v_ag;

  RETURN to_jsonb(v_ag);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.create_diarista_agendamento(
  uuid, date, time without time zone, jsonb, numeric, numeric, text[], text
) TO authenticated;

-- 4. confirm_diarista_agendamento(p_agendamento_id uuid)
CREATE OR REPLACE FUNCTION public.confirm_diarista_agendamento(
  p_agendamento_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_ag public.diarista_agendamentos%ROWTYPE;
  v_conflict boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_ag
  FROM public.diarista_agendamentos
  WHERE id = p_agendamento_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Agendamento não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (public.is_current_usuario(v_ag.diarista_id) OR public.is_admin()) THEN
    RAISE EXCEPTION 'Somente a diarista atribuída pode confirmar este agendamento.' USING ERRCODE = '42501';
  END IF;

  IF v_ag.status <> 'pending_confirm' THEN
    RAISE EXCEPTION 'Agendamento não está pendente de confirmação (status atual: %).', v_ag.status USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtext('diarista_slot:' || v_ag.diarista_id::text || ':' || v_ag.data::text || ':' || v_ag.hora::text)
  );

  SELECT EXISTS (
    SELECT 1
    FROM public.diarista_agendamentos other_ag
    WHERE other_ag.id <> v_ag.id
      AND other_ag.diarista_id = v_ag.diarista_id
      AND other_ag.data = v_ag.data
      AND other_ag.hora = v_ag.hora
      AND other_ag.status IN ('confirmed', 'in_progress')
  ) INTO v_conflict;

  IF v_conflict THEN
    RAISE EXCEPTION 'Conflito de agenda: já existe outro agendamento confirmado neste dia e horário.'
      USING ERRCODE = '23505';
  END IF;

  UPDATE public.diarista_agendamentos
  SET
    status = 'confirmed',
    confirmed_at = now(),
    updated_at = now()
  WHERE id = p_agendamento_id
  RETURNING * INTO v_ag;

  RETURN to_jsonb(v_ag);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.confirm_diarista_agendamento(uuid) TO authenticated;

-- 5. checkin_diarista_agendamento(p_agendamento_id uuid) — timezone America/Sao_Paulo
CREATE OR REPLACE FUNCTION public.checkin_diarista_agendamento(
  p_agendamento_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_ag public.diarista_agendamentos%ROWTYPE;
  v_today_ubatuba date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_ag
  FROM public.diarista_agendamentos
  WHERE id = p_agendamento_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Agendamento não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (public.is_current_usuario(v_ag.diarista_id) OR public.is_admin()) THEN
    RAISE EXCEPTION 'Somente a diarista atribuída pode realizar o check-in.' USING ERRCODE = '42501';
  END IF;

  IF v_ag.status <> 'confirmed' THEN
    RAISE EXCEPTION 'Check-in só pode ser feito para agendamentos confirmados (status atual: %).', v_ag.status
      USING ERRCODE = '22023';
  END IF;

  IF v_ag.data <> v_today_ubatuba THEN
    RAISE EXCEPTION 'Check-in liberado apenas na data do serviço (% no fuso de Ubatuba/SP).', v_ag.data
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.diarista_agendamentos
  SET
    status = 'in_progress',
    checkin_at = now(),
    started_at = COALESCE(started_at, now()),
    updated_at = now()
  WHERE id = p_agendamento_id
  RETURNING * INTO v_ag;

  RETURN to_jsonb(v_ag);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.checkin_diarista_agendamento(uuid) TO authenticated;

-- 6. checkout_diarista_agendamento(p_agendamento_id uuid)
CREATE OR REPLACE FUNCTION public.checkout_diarista_agendamento(
  p_agendamento_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_ag public.diarista_agendamentos%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_ag
  FROM public.diarista_agendamentos
  WHERE id = p_agendamento_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Agendamento não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (public.is_current_usuario(v_ag.diarista_id) OR public.is_admin()) THEN
    RAISE EXCEPTION 'Somente a diarista atribuída pode realizar o check-out.' USING ERRCODE = '42501';
  END IF;

  IF v_ag.status <> 'in_progress' THEN
    RAISE EXCEPTION 'Check-out só pode ser feito para serviços em andamento (status atual: %).', v_ag.status
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.diarista_agendamentos
  SET
    status = 'completed',
    checkout_at = now(),
    completed_at = COALESCE(completed_at, now()),
    updated_at = now()
  WHERE id = p_agendamento_id
  RETURNING * INTO v_ag;

  RETURN to_jsonb(v_ag);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.checkout_diarista_agendamento(uuid) TO authenticated;

-- 7. cancel_diarista_agendamento(p_agendamento_id uuid, p_reason text DEFAULT NULL)
CREATE OR REPLACE FUNCTION public.cancel_diarista_agendamento(
  p_agendamento_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_ag public.diarista_agendamentos%ROWTYPE;
  v_next_status text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_ag
  FROM public.diarista_agendamentos
  WHERE id = p_agendamento_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Agendamento não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (
    public.is_current_usuario(v_ag.tomador_id)
    OR public.is_current_usuario(v_ag.diarista_id)
    OR public.is_admin()
  ) THEN
    RAISE EXCEPTION 'Sem permissão para cancelar este agendamento.' USING ERRCODE = '42501';
  END IF;

  IF v_ag.status = 'paid' THEN
    RAISE EXCEPTION 'Agendamentos já pagos não podem ser cancelados diretamente.' USING ERRCODE = '22023';
  END IF;

  IF v_ag.status IN ('cancelled_tomador', 'cancelled_diarista') THEN
    RETURN to_jsonb(v_ag);
  END IF;

  IF public.is_current_usuario(v_ag.diarista_id) THEN
    v_next_status := 'cancelled_diarista';
  ELSE
    v_next_status := 'cancelled_tomador';
  END IF;

  UPDATE public.diarista_agendamentos
  SET
    status = v_next_status,
    cancel_reason = COALESCE(NULLIF(BTRIM(p_reason), ''), cancel_reason),
    updated_at = now()
  WHERE id = p_agendamento_id
  RETURNING * INTO v_ag;

  RETURN to_jsonb(v_ag);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.cancel_diarista_agendamento(uuid, text) TO authenticated;

-- 8. Financeiro Transversal: get_user_payment_history() (Mototáxi + Carros + Ambulantes + Diaristas)
CREATE OR REPLACE FUNCTION public.get_user_payment_history()
RETURNS TABLE(
  payment_id uuid,
  transaction_id text,
  payment_status text,
  service_id uuid,
  service_type text,
  total_amount numeric,
  provider_amount numeric,
  ubt_amount numeric,
  entity_amount numeric,
  prize_worker_amount numeric,
  prize_consumer_amount numeric,
  godparent_amount numeric,
  payment_route text,
  paid_at timestamp with time zone,
  participant_role text,
  origin jsonb,
  destination jsonb,
  distance_km numeric,
  duration_min integer,
  ride_type text,
  ride_status text,
  payment_method text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT
    ps.id AS payment_id,
    ps.transaction_id,
    ps.status AS payment_status,
    ps.service_id,
    ps.service_type,
    ps.total_amount,
    ps.provider_amount,
    ps.ubt_amount,
    ps.entity_amount,
    ps.prize_worker_amount,
    ps.prize_consumer_amount,
    ps.godparent_amount,
    ps.payment_route,
    ps.updated_at AS paid_at,
    CASE
      WHEN public.is_current_usuario(COALESCE(mc.prestador_id, cc.prestador_id, ped.prestador_id, da.diarista_id, ps.provider_id))
        THEN 'prestador'
      ELSE 'tomador'
    END AS participant_role,
    COALESCE(
      mc.origin,
      cc.origin,
      CASE
        WHEN ped.id IS NOT NULL THEN jsonb_build_object(
          'address', COALESCE(ped.prestador_snapshot->>'praia_referencia', ped.prestador_snapshot->>'nome_comercial', 'Ambulante UBT')
        )
        WHEN da.id IS NOT NULL THEN jsonb_build_object(
          'address', COALESCE(da.diarista_snapshot->>'nome', 'Diarista UBT')
        )
        ELSE NULL
      END
    ) AS origin,
    COALESCE(
      mc.destination,
      cc.destination,
      CASE
        WHEN ped.id IS NOT NULL THEN jsonb_build_object(
          'address', COALESCE(ped.delivery_address, ped.delivery_referencia, 'Retirada no ponto')
        )
        WHEN da.id IS NOT NULL THEN jsonb_build_object(
          'address', COALESCE(da.local->>'address', da.local->>'endereco', da.local->>'bairro', 'Residência Ubatuba')
        )
        ELSE NULL
      END
    ) AS destination,
    COALESCE(mc.distance_km, cc.distance_km) AS distance_km,
    COALESCE(mc.duration_min, cc.duration_min) AS duration_min,
    COALESCE(mc.type, cc.type, ped.modalidade, CASE WHEN da.id IS NOT NULL THEN 'diaria' ELSE NULL END) AS ride_type,
    COALESCE(mc.status, cc.status, ped.status, da.status) AS ride_status,
    COALESCE(
      NULLIF(BTRIM(ps.payment_method), ''),
      NULLIF(BTRIM(mc.payment_method), ''),
      NULLIF(BTRIM(cc.payment_method), ''),
      NULLIF(BTRIM(ped.payment_method), ''),
      NULLIF(BTRIM(da.payment_method), '')
    ) AS payment_method
  FROM public.pagamentos_split ps
  LEFT JOIN public.mototaxi_corridas mc
    ON ps.service_type = 'mototaxi' AND mc.id = ps.service_id
  LEFT JOIN public.carro_corridas cc
    ON ps.service_type = 'carro' AND cc.id = ps.service_id
  LEFT JOIN public.pedidos ped
    ON ps.service_type = 'ambulante' AND ped.id = ps.service_id
  LEFT JOIN public.diarista_agendamentos da
    ON ps.service_type = 'diarista' AND da.id = ps.service_id
  WHERE auth.uid() IS NOT NULL
    AND (mc.id IS NOT NULL OR cc.id IS NOT NULL OR ped.id IS NOT NULL OR da.id IS NOT NULL)
    AND (
      public.is_current_usuario(COALESCE(mc.tomador_id, cc.tomador_id, ped.tomador_id, da.tomador_id, ps.tomador_id))
      OR public.is_current_usuario(COALESCE(mc.prestador_id, cc.prestador_id, ped.prestador_id, da.diarista_id, ps.provider_id))
    )
    AND ps.status IN ('approved', 'paid', 'confirmed', 'captured', 'pending')
    AND (ps.status <> 'pending' OR ps.gateway_payment_id IS NOT NULL)
    AND (
      ps.status <> 'pending'
      OR NOT EXISTS (
        SELECT 1
        FROM public.pagamentos_split settled
        WHERE settled.service_type = ps.service_type
          AND settled.service_id = ps.service_id
          AND settled.status IN ('approved', 'paid', 'confirmed', 'captured')
      )
    )
  ORDER BY ps.created_at DESC;
$function$;

GRANT EXECUTE ON FUNCTION public.get_user_payment_history() TO authenticated;

-- 9. Financeiro Transversal: admin_list_financial_transactions() (inclui diarista_agendamentos, zero regressão)
CREATE OR REPLACE FUNCTION public.admin_list_financial_transactions()
RETURNS TABLE(
  id uuid,
  transaction_id text,
  gateway_payment_id text,
  service_id uuid,
  service_type text,
  payment_method text,
  status text,
  total_amount numeric,
  base_amount numeric,
  provider_amount numeric,
  ubt_amount numeric,
  entity_amount numeric,
  prize_worker_amount numeric,
  prize_consumer_amount numeric,
  godparent_amount numeric,
  godparent_tomador_amount numeric,
  godparent_prestador_amount numeric,
  payment_route text,
  created_at timestamp with time zone,
  updated_at timestamp with time zone
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_caller_role text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_admin() THEN
    SELECT lower(coalesce(u.role, '')) INTO v_caller_role
    FROM public.usuarios u
    WHERE u.id = auth.uid()
    LIMIT 1;

    IF v_caller_role NOT IN ('super_admin', 'superadmin', 'admin', 'financeiro') THEN
      SELECT lower(coalesce(raw_app_meta_data->>'role', raw_user_meta_data->>'role', ''))
        INTO v_caller_role
      FROM auth.users
      WHERE auth.users.id = auth.uid();
    END IF;

    IF v_caller_role NOT IN ('super_admin', 'superadmin', 'admin', 'financeiro') THEN
      RAISE EXCEPTION 'Permissão insuficiente para consultar transações financeiras.' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN QUERY
  SELECT
    ps.id,
    ps.transaction_id,
    ps.gateway_payment_id,
    ps.service_id,
    COALESCE(NULLIF(BTRIM(ps.service_type), ''), 'mototaxi') AS service_type,
    COALESCE(
      NULLIF(BTRIM(ps.payment_method), ''),
      NULLIF(BTRIM(mc.payment_method), ''),
      NULLIF(BTRIM(cc.payment_method), ''),
      NULLIF(BTRIM(ped.payment_method), ''),
      NULLIF(BTRIM(da.payment_method), ''),
      'unknown'
    ) AS payment_method,
    ps.status,
    COALESCE(ps.total_amount, 0)::numeric AS total_amount,
    COALESCE(ps.base_amount, ps.total_amount, 0)::numeric AS base_amount,
    COALESCE(ps.provider_amount, 0)::numeric AS provider_amount,
    COALESCE(ps.ubt_amount, 0)::numeric AS ubt_amount,
    COALESCE(ps.entity_amount, 0)::numeric AS entity_amount,
    COALESCE(ps.prize_worker_amount, 0)::numeric AS prize_worker_amount,
    COALESCE(ps.prize_consumer_amount, 0)::numeric AS prize_consumer_amount,
    COALESCE(ps.godparent_amount, 0)::numeric AS godparent_amount,
    COALESCE(ps.godparent_tomador_amount, 0)::numeric AS godparent_tomador_amount,
    COALESCE(ps.godparent_prestador_amount, 0)::numeric AS godparent_prestador_amount,
    ps.payment_route,
    ps.created_at,
    ps.updated_at
  FROM public.pagamentos_split ps
  LEFT JOIN public.mototaxi_corridas mc
    ON ps.service_type = 'mototaxi' AND mc.id = ps.service_id
  LEFT JOIN public.carro_corridas cc
    ON ps.service_type = 'carro' AND cc.id = ps.service_id
  LEFT JOIN public.pedidos ped
    ON ps.service_type = 'ambulante' AND ped.id = ps.service_id
  LEFT JOIN public.diarista_agendamentos da
    ON ps.service_type = 'diarista' AND da.id = ps.service_id
  WHERE (
    ps.status <> 'pending'
    OR NOT EXISTS (
      SELECT 1
      FROM public.pagamentos_split settled
      WHERE settled.service_type = ps.service_type
        AND settled.service_id = ps.service_id
        AND settled.status IN ('approved', 'paid', 'confirmed', 'captured')
    )
  )
  ORDER BY ps.created_at DESC;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.admin_list_financial_transactions() TO authenticated;

-- 10. Associações de Diaristas (categoria = 'diarista', isolamento estrito de 4 categorias)
CREATE OR REPLACE FUNCTION public.admin_get_diarista_associacao_overview(
  p_associacao_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_ctx record;
  v_effective_assoc_id uuid;
  v_associacoes jsonb;
  v_diaristas jsonb;
  v_mensagens jsonb;
BEGIN
  SELECT * INTO v_ctx FROM public._resolve_caller_assoc_context() LIMIT 1;

  IF v_ctx.caller_id IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  IF v_ctx.caller_role NOT IN ('super_admin', 'admin', 'associacao') THEN
    RAISE EXCEPTION 'Permissão insuficiente para acessar o módulo de Associação de Diaristas.' USING ERRCODE = '42501';
  END IF;

  IF v_ctx.caller_role = 'associacao' THEN
    IF v_ctx.caller_associacao_id IS NULL OR COALESCE(v_ctx.caller_associacao_categoria, '') <> 'diarista' THEN
      RAISE EXCEPTION 'Acesso negado: perfil Associação não pertence à vertical de Diaristas.' USING ERRCODE = '42501';
    END IF;
    IF p_associacao_id IS NOT NULL AND p_associacao_id <> v_ctx.caller_associacao_id THEN
      RAISE EXCEPTION 'Acesso negado: perfil Associação só pode consultar sua própria associação.' USING ERRCODE = '42501';
    END IF;
    v_effective_assoc_id := v_ctx.caller_associacao_id;
  ELSE
    v_effective_assoc_id := p_associacao_id;
  END IF;

  WITH diarista_links AS (
    SELECT
      u.id AS diarista_id,
      COALESCE(NULLIF(BTRIM(dp.nome), ''), NULLIF(BTRIM(u.nome), ''), NULLIF(BTRIM(pr.name), ''), u.email, 'Diarista') AS nome,
      u.email,
      COALESCE(NULLIF(BTRIM(dp.telefone), ''), NULLIF(BTRIM(u.telefone), ''), NULLIF(BTRIM(pr.phone), ''), '') AS telefone,
      COALESCE(u.status, 'ativo') AS status,
      COALESCE(u.associacao_id, am.assoc_id, pa.association_id) AS associacao_id,
      COALESCE(u.associacao_filiacao_at, am.created_at, pa.created_at, u.created_at) AS data_filiacao,
      COALESCE(dp.bairros_atendimento, '{}'::text[]) AS bairros_atendimento,
      COALESCE(dp.valor_por_m2, 0)::numeric AS valor_por_m2,
      COALESCE(dp.antecedentes_verificado, false) AS antecedentes_verificado,
      (NULLIF(BTRIM(COALESCE(dp.antecedentes_photo_url, '')), '') IS NOT NULL) AS possui_antecedentes,
      COALESCE(dp.kyc_status, 'pending') AS kyc_status,
      COALESCE(dp.is_online, false) AS is_online,
      (
        SELECT count(*)::integer
        FROM public.diarista_agendamentos da
        WHERE da.diarista_id = u.id
      ) AS total_agendamentos
    FROM public.usuarios u
    LEFT JOIN public.profiles pr ON pr.id = u.id
    LEFT JOIN public.diarista_perfis dp ON dp.user_id = u.id
    LEFT JOIN LATERAL (
      SELECT COALESCE(m.associacao_id, NULLIF(to_jsonb(m)->>'association_id', '')::uuid) AS assoc_id, m.created_at
      FROM public.associacao_membros m
      WHERE m.prestador_id = u.id
        AND COALESCE(m.status, 'active') NOT IN ('removed', 'cancelled', 'rejected')
      ORDER BY m.created_at ASC
      LIMIT 1
    ) am ON TRUE
    LEFT JOIN LATERAL (
      SELECT p.association_id, p.created_at
      FROM public.provider_associations p
      WHERE p.provider_id = u.id
      ORDER BY p.created_at ASC
      LIMIT 1
    ) pa ON TRUE
    WHERE COALESCE(u.associacao_id, am.assoc_id, pa.association_id) IS NOT NULL
  ),
  scoped_assocs AS (
    SELECT a.*
    FROM public.associations a
    WHERE lower(coalesce(a.categoria, '')) = 'diarista'
      AND (
        v_ctx.caller_role IN ('super_admin', 'admin')
        OR a.id = v_ctx.caller_associacao_id
      )
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', sa.id,
        'cnpj', COALESCE(sa.cnpj, ''),
        'nome', COALESCE(NULLIF(BTRIM(sa.nome), ''), sa.name, 'Associação sem nome'),
        'endereco_sede', COALESCE(sa.endereco_sede, ''),
        'presidente_nome', COALESCE(sa.presidente_nome, ''),
        'presidente_cpf', COALESCE(sa.presidente_cpf, ''),
        'email_oficial', COALESCE(sa.email_oficial, ''),
        'telefone_responsavel', COALESCE(sa.telefone_responsavel, ''),
        'bairros_atuacao', COALESCE(sa.bairros_atuacao, '{}'::text[]),
        'categoria', 'diarista',
        'total_diaristas', (
          SELECT count(*) FROM diarista_links dl WHERE dl.associacao_id = sa.id
        )
      )
      ORDER BY COALESCE(NULLIF(BTRIM(sa.nome), ''), sa.name) ASC
    ),
    '[]'::jsonb
  )
  INTO v_associacoes
  FROM scoped_assocs sa;

  WITH diarista_links AS (
    SELECT
      u.id AS diarista_id,
      COALESCE(NULLIF(BTRIM(dp.nome), ''), NULLIF(BTRIM(u.nome), ''), NULLIF(BTRIM(pr.name), ''), u.email, 'Diarista') AS nome,
      u.email,
      COALESCE(NULLIF(BTRIM(dp.telefone), ''), NULLIF(BTRIM(u.telefone), ''), NULLIF(BTRIM(pr.phone), ''), '') AS telefone,
      COALESCE(u.status, 'ativo') AS status,
      COALESCE(u.associacao_id, am.assoc_id, pa.association_id) AS associacao_id,
      COALESCE(u.associacao_filiacao_at, am.created_at, pa.created_at, u.created_at) AS data_filiacao,
      COALESCE(dp.bairros_atendimento, '{}'::text[]) AS bairros_atendimento,
      COALESCE(dp.valor_por_m2, 0)::numeric AS valor_por_m2,
      COALESCE(dp.antecedentes_verificado, false) AS antecedentes_verificado,
      (NULLIF(BTRIM(COALESCE(dp.antecedentes_photo_url, '')), '') IS NOT NULL) AS possui_antecedentes,
      COALESCE(dp.kyc_status, 'pending') AS kyc_status,
      COALESCE(dp.is_online, false) AS is_online,
      (
        SELECT count(*)::integer
        FROM public.diarista_agendamentos da
        WHERE da.diarista_id = u.id
      ) AS total_agendamentos
    FROM public.usuarios u
    LEFT JOIN public.profiles pr ON pr.id = u.id
    LEFT JOIN public.diarista_perfis dp ON dp.user_id = u.id
    LEFT JOIN LATERAL (
      SELECT COALESCE(m.associacao_id, NULLIF(to_jsonb(m)->>'association_id', '')::uuid) AS assoc_id, m.created_at
      FROM public.associacao_membros m
      WHERE m.prestador_id = u.id
        AND COALESCE(m.status, 'active') NOT IN ('removed', 'cancelled', 'rejected')
      ORDER BY m.created_at ASC
      LIMIT 1
    ) am ON TRUE
    LEFT JOIN LATERAL (
      SELECT p.association_id, p.created_at
      FROM public.provider_associations p
      WHERE p.provider_id = u.id
      ORDER BY p.created_at ASC
      LIMIT 1
    ) pa ON TRUE
    WHERE COALESCE(u.associacao_id, am.assoc_id, pa.association_id) IS NOT NULL
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', dl.diarista_id,
        'nome', dl.nome,
        'email', COALESCE(dl.email, ''),
        'telefone', dl.telefone,
        'status', dl.status,
        'associacao_id', dl.associacao_id,
        'associacao_nome', COALESCE(NULLIF(BTRIM(a.nome), ''), a.name, 'Associação'),
        'data_filiacao', dl.data_filiacao,
        'bairros_atendimento', dl.bairros_atendimento,
        'valor_por_m2', dl.valor_por_m2,
        'antecedentes_verificado', dl.antecedentes_verificado,
        'possui_antecedentes', dl.possui_antecedentes,
        'kyc_status', dl.kyc_status,
        'is_online', dl.is_online,
        'total_agendamentos', dl.total_agendamentos
      )
      ORDER BY dl.nome ASC
    ),
    '[]'::jsonb
  )
  INTO v_diaristas
  FROM diarista_links dl
  JOIN public.associations a ON a.id = dl.associacao_id
  WHERE lower(coalesce(a.categoria, '')) = 'diarista'
    AND (v_effective_assoc_id IS NULL OR dl.associacao_id = v_effective_assoc_id);

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', m.id,
        'associacao_id', m.associacao_id,
        'associacao_nome', COALESCE(NULLIF(BTRIM(a.nome), ''), a.name, 'Todas as Associações de Diaristas'),
        'titulo', m.titulo,
        'conteudo', m.conteudo,
        'total_destinatarios', m.total_destinatarios,
        'created_at', m.created_at
      )
      ORDER BY m.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_mensagens
  FROM (
    SELECT amsg.*
    FROM public.associacao_mensagens amsg
    LEFT JOIN public.associations a_chk ON a_chk.id = amsg.associacao_id
    WHERE (
      v_ctx.caller_role IN ('super_admin', 'admin')
      AND lower(coalesce(a_chk.categoria, '')) = 'diarista'
      AND (v_effective_assoc_id IS NULL OR amsg.associacao_id = v_effective_assoc_id)
    ) OR (
      v_ctx.caller_role = 'associacao'
      AND amsg.associacao_id = v_ctx.caller_associacao_id
    )
    ORDER BY amsg.created_at DESC
    LIMIT 20
  ) m
  LEFT JOIN public.associations a ON a.id = m.associacao_id;

  RETURN jsonb_build_object(
    'caller_role', v_ctx.caller_role,
    'caller_associacao_id', v_ctx.caller_associacao_id,
    'caller_associacao_categoria', v_ctx.caller_associacao_categoria,
    'associacoes', v_associacoes,
    'diaristas', v_diaristas,
    'mensagens_recentes', v_mensagens
  );
END;
$fn$;

GRANT EXECUTE ON FUNCTION public.admin_get_diarista_associacao_overview(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_update_diarista_associacao_dados(
  p_associacao_id uuid,
  p_cnpj text,
  p_nome text,
  p_endereco_sede text,
  p_presidente_nome text,
  p_presidente_cpf text,
  p_email_oficial text,
  p_telefone_responsavel text,
  p_bairros_atuacao text[] DEFAULT '{}'::text[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_ctx record;
  v_updated public.associations%ROWTYPE;
BEGIN
  SELECT * INTO v_ctx FROM public._resolve_caller_assoc_context() LIMIT 1;

  IF v_ctx.caller_id IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  IF v_ctx.caller_role NOT IN ('super_admin', 'admin', 'associacao') THEN
    RAISE EXCEPTION 'Permissão insuficiente para editar dados da associação de Diaristas.' USING ERRCODE = '42501';
  END IF;

  IF v_ctx.caller_role = 'associacao' AND (
    v_ctx.caller_associacao_id IS NULL
    OR v_ctx.caller_associacao_id <> p_associacao_id
    OR COALESCE(v_ctx.caller_associacao_categoria, '') <> 'diarista'
  ) THEN
    RAISE EXCEPTION 'Acesso negado: você só pode editar dados da sua própria associação de Diaristas.' USING ERRCODE = '42501';
  END IF;

  IF NULLIF(BTRIM(p_nome), '') IS NULL THEN
    RAISE EXCEPTION 'O nome da associação é obrigatório.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.associations
  SET
    cnpj = NULLIF(BTRIM(p_cnpj), ''),
    name = BTRIM(p_nome),
    nome = BTRIM(p_nome),
    endereco_sede = NULLIF(BTRIM(p_endereco_sede), ''),
    presidente_nome = NULLIF(BTRIM(p_presidente_nome), ''),
    presidente_cpf = NULLIF(BTRIM(p_presidente_cpf), ''),
    email_oficial = NULLIF(BTRIM(p_email_oficial), ''),
    telefone_responsavel = NULLIF(BTRIM(p_telefone_responsavel), ''),
    bairros_atuacao = COALESCE(p_bairros_atuacao, '{}'::text[]),
    updated_at = now()
  WHERE id = p_associacao_id
    AND lower(coalesce(categoria, '')) = 'diarista'
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Associação de Diaristas não encontrada.' USING ERRCODE = 'P0002';
  END IF;

  BEGIN
    INSERT INTO public.admin_audit_logs (admin_id, action, target_table, target_id, details)
    VALUES (
      v_ctx.caller_id,
      'update_diarista_associacao_dados',
      'associations',
      p_associacao_id::text,
      jsonb_build_object(
        'nome', v_updated.nome,
        'cnpj', v_updated.cnpj,
        'bairros_atuacao', v_updated.bairros_atuacao,
        'categoria', 'diarista',
        'caller_role', v_ctx.caller_role
      )
    );
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RETURN jsonb_build_object(
    'id', v_updated.id,
    'cnpj', COALESCE(v_updated.cnpj, ''),
    'nome', COALESCE(v_updated.nome, v_updated.name, ''),
    'endereco_sede', COALESCE(v_updated.endereco_sede, ''),
    'presidente_nome', COALESCE(v_updated.presidente_nome, ''),
    'presidente_cpf', COALESCE(v_updated.presidente_cpf, ''),
    'email_oficial', COALESCE(v_updated.email_oficial, ''),
    'telefone_responsavel', COALESCE(v_updated.telefone_responsavel, ''),
    'bairros_atuacao', COALESCE(v_updated.bairros_atuacao, '{}'::text[]),
    'categoria', 'diarista'
  );
END;
$fn$;

GRANT EXECUTE ON FUNCTION public.admin_update_diarista_associacao_dados(uuid, text, text, text, text, text, text, text, text[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_send_diarista_associacao_mass_message(
  p_associacao_id uuid,
  p_titulo text,
  p_conteudo text,
  p_destinatario_ids uuid[] DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_ctx record;
  v_effective_assoc_id uuid;
  v_target_ids uuid[];
  v_msg_id uuid;
  v_assoc_nome text;
  v_total integer := 0;
BEGIN
  SELECT * INTO v_ctx FROM public._resolve_caller_assoc_context() LIMIT 1;

  IF v_ctx.caller_id IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  IF v_ctx.caller_role NOT IN ('super_admin', 'admin', 'associacao') THEN
    RAISE EXCEPTION 'Permissão insuficiente para disparar comunicado em massa.' USING ERRCODE = '42501';
  END IF;

  IF NULLIF(BTRIM(p_titulo), '') IS NULL OR NULLIF(BTRIM(p_conteudo), '') IS NULL THEN
    RAISE EXCEPTION 'Título e conteúdo do comunicado são obrigatórios.' USING ERRCODE = '22023';
  END IF;

  IF v_ctx.caller_role = 'associacao' THEN
    IF v_ctx.caller_associacao_id IS NULL OR COALESCE(v_ctx.caller_associacao_categoria, '') <> 'diarista' THEN
      RAISE EXCEPTION 'Acesso negado: sua associação não pertence à vertical de Diaristas.' USING ERRCODE = '42501';
    END IF;
    IF p_associacao_id IS NOT NULL AND p_associacao_id <> v_ctx.caller_associacao_id THEN
      RAISE EXCEPTION 'Acesso negado: você só pode enviar mensagens para diaristas da sua própria associação.' USING ERRCODE = '42501';
    END IF;
    v_effective_assoc_id := v_ctx.caller_associacao_id;
  ELSE
    v_effective_assoc_id := p_associacao_id;
  END IF;

  SELECT COALESCE(NULLIF(BTRIM(nome), ''), name, 'Associação Diaristas UBT')
    INTO v_assoc_nome
  FROM public.associations
  WHERE id = v_effective_assoc_id AND lower(coalesce(categoria, '')) = 'diarista';

  WITH eligible_diaristas AS (
    SELECT DISTINCT u.id AS diarista_id
    FROM public.usuarios u
    LEFT JOIN public.associacao_membros am
      ON am.prestador_id = u.id
      AND COALESCE(am.status, 'active') NOT IN ('removed', 'cancelled', 'rejected')
    LEFT JOIN public.provider_associations pa
      ON pa.provider_id = u.id
    JOIN public.associations a
      ON a.id = COALESCE(u.associacao_id, am.associacao_id, NULLIF(to_jsonb(am)->>'association_id', '')::uuid, pa.association_id)
    WHERE lower(coalesce(a.categoria, '')) = 'diarista'
      AND (v_effective_assoc_id IS NULL OR a.id = v_effective_assoc_id)
  )
  SELECT COALESCE(array_agg(ed.diarista_id), ARRAY[]::uuid[])
    INTO v_target_ids
  FROM eligible_diaristas ed
  WHERE p_destinatario_ids IS NULL
     OR array_length(p_destinatario_ids, 1) IS NULL
     OR ed.diarista_id = ANY(p_destinatario_ids);

  v_total := COALESCE(array_length(v_target_ids, 1), 0);

  IF v_total = 0 THEN
    RAISE EXCEPTION 'Nenhuma diarista elegível encontrada para este disparo.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.associacao_mensagens (associacao_id, remetente_id, titulo, conteudo, total_destinatarios)
  VALUES (v_effective_assoc_id, v_ctx.caller_id, BTRIM(p_titulo), BTRIM(p_conteudo), v_total)
  RETURNING id INTO v_msg_id;

  INSERT INTO public.associacao_mensagens_destinatarios (mensagem_id, destinatario_id)
  SELECT v_msg_id, unnest(v_target_ids)
  ON CONFLICT (mensagem_id, destinatario_id) DO NOTHING;

  INSERT INTO public.in_app_notifications (user_id, title, message, read_status, link)
  SELECT
    dest_id,
    '[' || COALESCE(v_assoc_nome, 'Associação Diaristas') || '] ' || BTRIM(p_titulo),
    BTRIM(p_conteudo),
    false,
    '/app/home'
  FROM unnest(v_target_ids) AS dest_id;

  BEGIN
    INSERT INTO public.admin_audit_logs (admin_id, action, target_table, target_id, details)
    VALUES (
      v_ctx.caller_id,
      'send_diarista_associacao_mass_message',
      'associacao_mensagens',
      v_msg_id::text,
      jsonb_build_object(
        'associacao_id', v_effective_assoc_id,
        'categoria', 'diarista',
        'titulo', BTRIM(p_titulo),
        'total_destinatarios', v_total,
        'caller_role', v_ctx.caller_role
      )
    );
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RETURN jsonb_build_object(
    'id', v_msg_id,
    'associacao_id', v_effective_assoc_id,
    'titulo', BTRIM(p_titulo),
    'total_destinatarios', v_total
  );
END;
$fn$;

GRANT EXECUTE ON FUNCTION public.admin_send_diarista_associacao_mass_message(uuid, text, text, uuid[]) TO authenticated;

NOTIFY pgrst, 'reload schema';
