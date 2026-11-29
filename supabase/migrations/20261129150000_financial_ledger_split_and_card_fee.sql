-- ============================================================================
-- Migration: 20261129150000_financial_ledger_split_and_card_fee.sql
-- Version: v1.15.0-ledger-split-75-05-and-card-fee-grossup
-- Scope (Fase 1 de 3 — Nova Arquitetura Financeira UBT Serviços):
--   A) Configuração Financeira Única (`public.platform_financial_settings`)
--   B) Padronização da Chave Pix em `public.associations` (`chave_pix`, `tipo_chave_pix`)
--   C) Colunas de Transparência em `public.pagamentos_split`
--   D) Função `calc_next_business_day`, Livro-Razão Imutável (`public.split_ledger_entries`),
--      Log Amigável Append-Only (`public.financial_compliance_logs`),
--      RPC `populate_split_ledger_for_payment`, reversão de estorno/chargeback,
--      RPC pública `get_public_checkout_fee_config` e backfill idempotente.
-- Idempotent across Homologação (xqujubbqcfqxkfczbidq) and Produção (bfqidoduceusbqlnrsol).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- A) Configuração Financeira Única (`public.platform_financial_settings`)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_financial_settings (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  ubt_total_fee_percent numeric(5,2) NOT NULL DEFAULT 10.00 CHECK (ubt_total_fee_percent >= 0 AND ubt_total_fee_percent <= 50),
  ubt_profit_percent numeric(5,2) NOT NULL DEFAULT 7.50 CHECK (ubt_profit_percent >= 0),
  premio_trabalhador_percent numeric(5,2) NOT NULL DEFAULT 0.50 CHECK (premio_trabalhador_percent >= 0),
  premio_consumidor_percent numeric(5,2) NOT NULL DEFAULT 0.50 CHECK (premio_consumidor_percent >= 0),
  godparent_tomador_percent numeric(5,2) NOT NULL DEFAULT 0.50 CHECK (godparent_tomador_percent >= 0),
  godparent_prestador_percent numeric(5,2) NOT NULL DEFAULT 0.50 CHECK (godparent_prestador_percent >= 0),
  associacao_percent numeric(5,2) NOT NULL DEFAULT 0.50 CHECK (associacao_percent >= 0),
  credit_card_fee_percent numeric(5,2) NOT NULL DEFAULT 4.99 CHECK (credit_card_fee_percent >= 0 AND credit_card_fee_percent < 50),
  min_payout_amount numeric(10,2) NOT NULL DEFAULT 0.00 CHECK (min_payout_amount >= 0),
  caixinhas_payout_day int NOT NULL DEFAULT 10 CHECK (caixinhas_payout_day BETWEEN 1 AND 28),
  third_party_payout_day int NOT NULL DEFAULT 15 CHECK (third_party_payout_day BETWEEN 1 AND 28),
  updated_by uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_platform_financial_settings_sum CHECK (
    round(
      ubt_profit_percent
      + premio_trabalhador_percent
      + premio_consumidor_percent
      + godparent_tomador_percent
      + godparent_prestador_percent
      + associacao_percent,
      2
    ) = round(ubt_total_fee_percent, 2)
  )
);

INSERT INTO public.platform_financial_settings (
  id,
  ubt_total_fee_percent,
  ubt_profit_percent,
  premio_trabalhador_percent,
  premio_consumidor_percent,
  godparent_tomador_percent,
  godparent_prestador_percent,
  associacao_percent,
  credit_card_fee_percent,
  min_payout_amount,
  caixinhas_payout_day,
  third_party_payout_day
)
VALUES (
  1,
  10.00,
  7.50,
  0.50,
  0.50,
  0.50,
  0.50,
  0.50,
  4.99,
  0.00,
  10,
  15
)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.platform_financial_settings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.platform_financial_settings FROM anon, authenticated;
GRANT SELECT ON public.platform_financial_settings TO anon, authenticated;
GRANT INSERT, UPDATE ON public.platform_financial_settings TO authenticated;

DROP POLICY IF EXISTS "platform_financial_settings_select_public" ON public.platform_financial_settings;
CREATE POLICY "platform_financial_settings_select_public"
  ON public.platform_financial_settings
  FOR SELECT
  TO anon, authenticated
  USING (id = 1);

DROP POLICY IF EXISTS "platform_financial_settings_update_admin" ON public.platform_financial_settings;
CREATE POLICY "platform_financial_settings_update_admin"
  ON public.platform_financial_settings
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "platform_financial_settings_insert_admin" ON public.platform_financial_settings;
CREATE POLICY "platform_financial_settings_insert_admin"
  ON public.platform_financial_settings
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

-- ----------------------------------------------------------------------------
-- B) Padronização da Chave Pix em `public.associations` (Homol vs Prod)
-- ----------------------------------------------------------------------------
ALTER TABLE public.associations
  ADD COLUMN IF NOT EXISTS chave_pix text,
  ADD COLUMN IF NOT EXISTS tipo_chave_pix text;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'associations'
      AND column_name = 'pix_key'
  ) THEN
    EXECUTE $q$
      UPDATE public.associations
      SET chave_pix = COALESCE(NULLIF(trim(chave_pix), ''), NULLIF(trim(pix_key), ''))
      WHERE NULLIF(trim(chave_pix), '') IS NULL
        AND NULLIF(trim(pix_key), '') IS NOT NULL
    $q$;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- C) Colunas de Transparência em `public.pagamentos_split`
-- ----------------------------------------------------------------------------
ALTER TABLE public.pagamentos_split
  ADD COLUMN IF NOT EXISTS base_amount numeric(10,2),
  ADD COLUMN IF NOT EXISTS card_fee_amount numeric(10,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS charged_amount numeric(10,2),
  ADD COLUMN IF NOT EXISTS card_fee_percent_applied numeric(5,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS status_repasse_entity text DEFAULT 'nao_aplicavel';

-- Backfill seguro apenas das novas colunas (sem alterar total_amount / base_amount existentes)
UPDATE public.pagamentos_split
SET
  charged_amount = COALESCE(charged_amount, total_amount),
  card_fee_amount = CASE
    WHEN card_fee_amount = 0.00
      AND lower(COALESCE(payment_method, '')) IN ('card', 'credit_card', 'cartao')
      AND base_amount IS NOT NULL
      AND total_amount > base_amount
    THEN round((total_amount - base_amount)::numeric, 2)
    ELSE card_fee_amount
  END,
  card_fee_percent_applied = CASE
    WHEN card_fee_percent_applied = 0.00
      AND lower(COALESCE(payment_method, '')) IN ('card', 'credit_card', 'cartao')
      AND COALESCE(payment_method_fee_pct, 0) > 0
    THEN round(payment_method_fee_pct::numeric, 2)
    ELSE card_fee_percent_applied
  END
WHERE charged_amount IS NULL;

-- ----------------------------------------------------------------------------
-- D.1) Função pura de data útil (`public.calc_next_business_day`)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.calc_next_business_day(
  p_year int,
  p_month int,
  p_day int
)
RETURNS date
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_last_day int;
  v_date date;
  v_dow int;
BEGIN
  v_last_day := EXTRACT(DAY FROM (make_date(p_year, p_month, 1) + INTERVAL '1 month - 1 day'))::int;
  v_date := make_date(p_year, p_month, LEAST(GREATEST(p_day, 1), v_last_day));
  v_dow := EXTRACT(ISODOW FROM v_date)::int;

  IF v_dow = 6 THEN
    -- Sábado -> avança +2 dias para Segunda
    RETURN v_date + 2;
  ELSIF v_dow = 7 THEN
    -- Domingo -> avança +1 dia para Segunda
    RETURN v_date + 1;
  END IF;

  RETURN v_date;
END;
$$;

GRANT EXECUTE ON FUNCTION public.calc_next_business_day(int, int, int) TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- D.2) Livro-Razão Imutável (`public.split_ledger_entries`)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.split_ledger_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pagamento_id uuid NOT NULL REFERENCES public.pagamentos_split(id) ON DELETE CASCADE,
  competencia text NOT NULL,
  categoria text NOT NULL CHECK (
    categoria IN (
      'ubt-lucro',
      'premio-trabalhador',
      'premio-consumidor',
      'apadrinhados',
      'desapadrinhados',
      'associacao',
      'sem-associacao'
    )
  ),
  tipo_repasse text NOT NULL CHECK (tipo_repasse IN ('retido_ubt', 'caixinhas', 'pix')),
  beneficiary_type text NOT NULL CHECK (
    beneficiary_type IN ('ubt_main', 'ubt_caixinha', 'usuario', 'associacao')
  ),
  beneficiary_user_id uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  beneficiary_association_id uuid REFERENCES public.associations(id) ON DELETE SET NULL,
  beneficiary_label text NOT NULL,
  role_origem text NOT NULL,
  percent_applied numeric(5,2) NOT NULL,
  amount numeric(10,2) NOT NULL CHECK (amount >= 0),
  expected_payout_date date NOT NULL,
  status text NOT NULL DEFAULT 'pendente' CHECK (
    status IN (
      'retido_ubt',
      'contingenciado',
      'aguardando_auditoria',
      'pendente',
      'pago',
      'retido_compliance',
      'cancelado_estorno'
    )
  ),
  payout_batch_id uuid,
  e2e_comprovante text,
  paid_at timestamptz,
  paid_by uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_split_ledger_entries_pagamento_role UNIQUE (pagamento_id, role_origem)
);

CREATE INDEX IF NOT EXISTS idx_split_ledger_competencia_status
  ON public.split_ledger_entries (competencia, status);
CREATE INDEX IF NOT EXISTS idx_split_ledger_categoria_competencia
  ON public.split_ledger_entries (categoria, competencia);
CREATE INDEX IF NOT EXISTS idx_split_ledger_expected_payout
  ON public.split_ledger_entries (expected_payout_date, status);
CREATE INDEX IF NOT EXISTS idx_split_ledger_beneficiary_user
  ON public.split_ledger_entries (beneficiary_user_id)
  WHERE beneficiary_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_split_ledger_beneficiary_assoc
  ON public.split_ledger_entries (beneficiary_association_id)
  WHERE beneficiary_association_id IS NOT NULL;

ALTER TABLE public.split_ledger_entries ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.split_ledger_entries FROM anon, authenticated;
GRANT SELECT ON public.split_ledger_entries TO authenticated;

DROP POLICY IF EXISTS "split_ledger_entries_select_admin_or_owner" ON public.split_ledger_entries;
CREATE POLICY "split_ledger_entries_select_admin_or_owner"
  ON public.split_ledger_entries
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR beneficiary_user_id = auth.uid()
    OR (
      beneficiary_user_id IS NOT NULL
      AND public.is_current_usuario(beneficiary_user_id)
    )
  );

-- ----------------------------------------------------------------------------
-- D.3) Log Amigável para Compliance (`public.financial_compliance_logs`) — APPEND-ONLY
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.financial_compliance_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid,
  actor_email text,
  actor_role text,
  event_type text NOT NULL,
  friendly_message text NOT NULL,
  entity_type text,
  entity_id text,
  competencia text,
  amount numeric(10,2),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_financial_compliance_logs_created
  ON public.financial_compliance_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_financial_compliance_logs_event
  ON public.financial_compliance_logs (event_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_financial_compliance_logs_competencia
  ON public.financial_compliance_logs (competencia);

ALTER TABLE public.financial_compliance_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.financial_compliance_logs FROM anon, authenticated;
GRANT SELECT ON public.financial_compliance_logs TO authenticated;

DROP POLICY IF EXISTS "financial_compliance_logs_select_admin_compliance" ON public.financial_compliance_logs;
CREATE POLICY "financial_compliance_logs_select_admin_compliance"
  ON public.financial_compliance_logs
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.usuarios u
      WHERE u.id = auth.uid()
        AND lower(COALESCE(u.role, '')) IN ('compliance', 'auditor', 'financeiro')
    )
  );

-- Imutabilidade absoluta (append-only): bloqueia UPDATE e DELETE em nível de banco
CREATE OR REPLACE FUNCTION public.prevent_financial_compliance_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'financial_compliance_logs é append-only: operações de % são proibidas.', TG_OP
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_financial_compliance_logs_append_only ON public.financial_compliance_logs;
CREATE TRIGGER trg_financial_compliance_logs_append_only
  BEFORE UPDATE OR DELETE ON public.financial_compliance_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_financial_compliance_log_mutation();

-- Trigger de auditoria em platform_financial_settings
CREATE OR REPLACE FUNCTION public.log_platform_financial_settings_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid := COALESCE(NEW.updated_by, auth.uid());
  v_actor_email text;
  v_actor_role text;
BEGIN
  IF v_actor_id IS NOT NULL THEN
    SELECT u.email, u.role INTO v_actor_email, v_actor_role
    FROM public.usuarios u
    WHERE u.id = v_actor_id
    LIMIT 1;
  END IF;

  INSERT INTO public.financial_compliance_logs (
    actor_user_id,
    actor_email,
    actor_role,
    event_type,
    friendly_message,
    entity_type,
    entity_id,
    competencia,
    amount,
    metadata
  )
  VALUES (
    v_actor_id,
    v_actor_email,
    COALESCE(v_actor_role, 'system'),
    'settings_updated',
    format(
      'Configurações financeiras atualizadas: taxa cartão %s%% -> %s%%, piso de repasse R$ %s -> R$ %s, dias úteis %s/%s.',
      OLD.credit_card_fee_percent,
      NEW.credit_card_fee_percent,
      OLD.min_payout_amount,
      NEW.min_payout_amount,
      NEW.caixinhas_payout_day,
      NEW.third_party_payout_day
    ),
    'platform_financial_settings',
    NEW.id::text,
    to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM'),
    NEW.min_payout_amount,
    jsonb_build_object(
      'before', to_jsonb(OLD),
      'after', to_jsonb(NEW)
    )
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_log_platform_financial_settings_update ON public.platform_financial_settings;
CREATE TRIGGER trg_log_platform_financial_settings_update
  AFTER UPDATE ON public.platform_financial_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.log_platform_financial_settings_update();

-- ----------------------------------------------------------------------------
-- D.4) RPC `public.populate_split_ledger_for_payment(p_pagamento_id uuid)`
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.populate_split_ledger_for_payment(p_pagamento_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ps public.pagamentos_split%ROWTYPE;
  v_cfg public.platform_financial_settings%ROWTYPE;
  v_base numeric(10,2);
  v_target_total numeric(10,2);
  v_premio_trab numeric(10,2);
  v_premio_cons numeric(10,2);
  v_gp_tomador numeric(10,2);
  v_gp_prestador numeric(10,2);
  v_assoc_amt numeric(10,2);
  v_ubt_lucro numeric(10,2);

  v_br_ts timestamp;
  v_competencia text;
  v_next_month date;
  v_caixinhas_date date;
  v_third_party_date date;

  -- Resolução Padrinho Tomador
  v_gp_tomador_id uuid;
  v_gp_tomador_nome text;
  v_gp_tomador_pix text;
  v_gp_tomador_cat text;
  v_gp_tomador_tipo text;
  v_gp_tomador_btype text;
  v_gp_tomador_label text;
  v_gp_tomador_status text;

  -- Resolução Padrinho Prestador
  v_gp_prestador_id uuid;
  v_gp_prestador_nome text;
  v_gp_prestador_pix text;
  v_gp_prestador_cat text;
  v_gp_prestador_tipo text;
  v_gp_prestador_btype text;
  v_gp_prestador_label text;
  v_gp_prestador_status text;

  -- Resolução Associação do Prestador
  v_assoc_id uuid;
  v_assoc_nome text;
  v_assoc_pix text;
  v_assoc_cat text;
  v_assoc_tipo text;
  v_assoc_btype text;
  v_assoc_label text;
  v_assoc_status text;

  v_inserted int := 0;
  v_step int := 0;
BEGIN
  IF p_pagamento_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'null_pagamento_id', 'inserted', 0);
  END IF;

  SELECT * INTO v_ps
  FROM public.pagamentos_split
  WHERE id = p_pagamento_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'payment_not_found', 'inserted', 0);
  END IF;

  -- Só gera ledger para pagamentos aprovados
  IF lower(COALESCE(v_ps.status, '')) <> 'approved' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'payment_not_approved', 'status', v_ps.status, 'inserted', 0);
  END IF;

  SELECT * INTO v_cfg
  FROM public.platform_financial_settings
  WHERE id = 1;

  IF NOT FOUND THEN
    v_cfg.ubt_total_fee_percent := 10.00;
    v_cfg.ubt_profit_percent := 7.50;
    v_cfg.premio_trabalhador_percent := 0.50;
    v_cfg.premio_consumidor_percent := 0.50;
    v_cfg.godparent_tomador_percent := 0.50;
    v_cfg.godparent_prestador_percent := 0.50;
    v_cfg.associacao_percent := 0.50;
    v_cfg.caixinhas_payout_day := 10;
    v_cfg.third_party_payout_day := 15;
  END IF;

  v_base := round(COALESCE(v_ps.base_amount, v_ps.total_amount)::numeric, 2);
  IF v_base IS NULL OR v_base <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_base_amount', 'inserted', 0);
  END IF;

  -- Datas e competência em America/Sao_Paulo
  v_br_ts := COALESCE(v_ps.created_at, now()) AT TIME ZONE 'America/Sao_Paulo';
  v_competencia := to_char(v_br_ts, 'YYYY-MM');
  v_next_month := (date_trunc('month', v_br_ts)::date + INTERVAL '1 month')::date;
  v_caixinhas_date := public.calc_next_business_day(
    EXTRACT(YEAR FROM v_next_month)::int,
    EXTRACT(MONTH FROM v_next_month)::int,
    v_cfg.caixinhas_payout_day
  );
  v_third_party_date := public.calc_next_business_day(
    EXTRACT(YEAR FROM v_next_month)::int,
    EXTRACT(MONTH FROM v_next_month)::int,
    v_cfg.third_party_payout_day
  );

  -- Cálculo exato em centavos: soma das 6 linhas === round(v_base * 0.10, 2)
  v_target_total := round((v_base * (v_cfg.ubt_total_fee_percent / 100.0))::numeric, 2);
  v_premio_trab := round((v_base * (v_cfg.premio_trabalhador_percent / 100.0))::numeric, 2);
  v_premio_cons := round((v_base * (v_cfg.premio_consumidor_percent / 100.0))::numeric, 2);
  v_gp_tomador := round((v_base * (v_cfg.godparent_tomador_percent / 100.0))::numeric, 2);
  v_gp_prestador := round((v_base * (v_cfg.godparent_prestador_percent / 100.0))::numeric, 2);
  v_assoc_amt := round((v_base * (v_cfg.associacao_percent / 100.0))::numeric, 2);

  -- Qualquer diferença de 1 centavo de arredondamento é absorvida exclusivamente em ubt-lucro
  v_ubt_lucro := round(
    (v_target_total - (v_premio_trab + v_premio_cons + v_gp_tomador + v_gp_prestador + v_assoc_amt))::numeric,
    2
  );
  IF v_ubt_lucro < 0 THEN
    v_ubt_lucro := 0.00;
  END IF;

  -- 1) Resolver Padrinho do Tomador
  v_gp_tomador_id := v_ps.godparent_tomador_id;
  IF v_gp_tomador_id IS NULL AND v_ps.tomador_id IS NOT NULL THEN
    SELECT u.padrinho_id INTO v_gp_tomador_id
    FROM public.usuarios u
    WHERE u.id = v_ps.tomador_id
    LIMIT 1;
  END IF;

  IF v_gp_tomador_id IS NOT NULL THEN
    SELECT
      COALESCE(NULLIF(trim(u.nome), ''), NULLIF(trim(u.email), ''), 'Padrinho do Tomador'),
      NULLIF(trim(u.chave_pix), '')
    INTO v_gp_tomador_nome, v_gp_tomador_pix
    FROM public.usuarios u
    WHERE u.id = v_gp_tomador_id
    LIMIT 1;

    IF FOUND THEN
      v_gp_tomador_cat := 'apadrinhados';
      v_gp_tomador_tipo := 'pix';
      v_gp_tomador_btype := 'usuario';
      v_gp_tomador_label := v_gp_tomador_nome;
      v_gp_tomador_status := CASE WHEN v_gp_tomador_pix IS NOT NULL THEN 'pendente' ELSE 'contingenciado' END;
    ELSE
      v_gp_tomador_id := NULL;
    END IF;
  END IF;

  IF v_gp_tomador_id IS NULL THEN
    v_gp_tomador_cat := 'desapadrinhados';
    v_gp_tomador_tipo := 'caixinhas';
    v_gp_tomador_btype := 'ubt_caixinha';
    v_gp_tomador_label := 'Caixinha Desapadrinhados';
    v_gp_tomador_status := 'pendente';
  END IF;

  -- 2) Resolver Padrinho do Prestador
  v_gp_prestador_id := v_ps.godparent_prestador_id;
  IF v_gp_prestador_id IS NULL AND v_ps.provider_id IS NOT NULL THEN
    SELECT u.padrinho_id INTO v_gp_prestador_id
    FROM public.usuarios u
    WHERE u.id = v_ps.provider_id
    LIMIT 1;
  END IF;

  IF v_gp_prestador_id IS NOT NULL THEN
    SELECT
      COALESCE(NULLIF(trim(u.nome), ''), NULLIF(trim(u.email), ''), 'Padrinho do Prestador'),
      NULLIF(trim(u.chave_pix), '')
    INTO v_gp_prestador_nome, v_gp_prestador_pix
    FROM public.usuarios u
    WHERE u.id = v_gp_prestador_id
    LIMIT 1;

    IF FOUND THEN
      v_gp_prestador_cat := 'apadrinhados';
      v_gp_prestador_tipo := 'pix';
      v_gp_prestador_btype := 'usuario';
      v_gp_prestador_label := v_gp_prestador_nome;
      v_gp_prestador_status := CASE WHEN v_gp_prestador_pix IS NOT NULL THEN 'pendente' ELSE 'contingenciado' END;
    ELSE
      v_gp_prestador_id := NULL;
    END IF;
  END IF;

  IF v_gp_prestador_id IS NULL THEN
    v_gp_prestador_cat := 'desapadrinhados';
    v_gp_prestador_tipo := 'caixinhas';
    v_gp_prestador_btype := 'ubt_caixinha';
    v_gp_prestador_label := 'Caixinha Desapadrinhados';
    v_gp_prestador_status := 'pendente';
  END IF;

  -- 3) Resolver Associação do Prestador (entity_id -> usuarios.associacao_id -> provider_associations)
  v_assoc_id := v_ps.entity_id;
  IF v_assoc_id IS NULL AND v_ps.provider_id IS NOT NULL THEN
    SELECT u.associacao_id INTO v_assoc_id
    FROM public.usuarios u
    WHERE u.id = v_ps.provider_id
    LIMIT 1;
  END IF;

  IF v_assoc_id IS NULL AND v_ps.provider_id IS NOT NULL THEN
    SELECT pa.association_id INTO v_assoc_id
    FROM public.provider_associations pa
    WHERE pa.provider_id = v_ps.provider_id
      AND pa.association_id IS NOT NULL
    ORDER BY pa.created_at DESC NULLS LAST
    LIMIT 1;
  END IF;

  IF v_assoc_id IS NOT NULL THEN
    SELECT
      COALESCE(NULLIF(trim(a.nome), ''), NULLIF(trim(a.name), ''), 'Associação'),
      NULLIF(trim(a.chave_pix), '')
    INTO v_assoc_nome, v_assoc_pix
    FROM public.associations a
    WHERE a.id = v_assoc_id
    LIMIT 1;

    IF FOUND THEN
      v_assoc_cat := 'associacao';
      v_assoc_tipo := 'pix';
      v_assoc_btype := 'associacao';
      v_assoc_label := v_assoc_nome;
      v_assoc_status := CASE WHEN v_assoc_pix IS NOT NULL THEN 'pendente' ELSE 'contingenciado' END;

      IF v_ps.entity_id IS NULL OR COALESCE(v_ps.status_repasse_entity, 'nao_aplicavel') = 'nao_aplicavel' THEN
        UPDATE public.pagamentos_split
        SET
          entity_id = COALESCE(entity_id, v_assoc_id),
          status_repasse_entity = CASE WHEN v_assoc_pix IS NOT NULL THEN 'pendente_repasse' ELSE 'contingenciado' END
        WHERE id = v_ps.id;
      END IF;
    ELSE
      v_assoc_id := NULL;
    END IF;
  END IF;

  IF v_assoc_id IS NULL THEN
    v_assoc_cat := 'sem-associacao';
    v_assoc_tipo := 'caixinhas';
    v_assoc_btype := 'ubt_caixinha';
    v_assoc_label := 'Caixinha Sem Associação de Trabalhadores';
    v_assoc_status := 'pendente';
  END IF;

  -- Inserir exatamente as 6 linhas (idempotente via UNIQUE(pagamento_id, role_origem))
  INSERT INTO public.split_ledger_entries (
    pagamento_id, competencia, categoria, tipo_repasse, beneficiary_type,
    beneficiary_user_id, beneficiary_association_id, beneficiary_label,
    role_origem, percent_applied, amount, expected_payout_date, status
  )
  VALUES
    (
      v_ps.id, v_competencia, 'ubt-lucro', 'retido_ubt', 'ubt_main',
      NULL, NULL, 'Conta Principal UBT (Lucro)',
      'ubt_lucro', v_cfg.ubt_profit_percent, v_ubt_lucro, v_br_ts::date, 'retido_ubt'
    ),
    (
      v_ps.id, v_competencia, 'premio-trabalhador', 'caixinhas', 'ubt_caixinha',
      NULL, NULL, 'Caixinha Prêmio-Trabalhador',
      'premio_trabalhador', v_cfg.premio_trabalhador_percent, v_premio_trab, v_caixinhas_date, 'pendente'
    ),
    (
      v_ps.id, v_competencia, 'premio-consumidor', 'caixinhas', 'ubt_caixinha',
      NULL, NULL, 'Caixinha Prêmio-Consumidor',
      'premio_consumidor', v_cfg.premio_consumidor_percent, v_premio_cons, v_caixinhas_date, 'pendente'
    ),
    (
      v_ps.id, v_competencia, v_gp_tomador_cat, v_gp_tomador_tipo, v_gp_tomador_btype,
      v_gp_tomador_id, NULL, v_gp_tomador_label,
      'padrinho_tomador', v_cfg.godparent_tomador_percent, v_gp_tomador, v_third_party_date, v_gp_tomador_status
    ),
    (
      v_ps.id, v_competencia, v_gp_prestador_cat, v_gp_prestador_tipo, v_gp_prestador_btype,
      v_gp_prestador_id, NULL, v_gp_prestador_label,
      'padrinho_prestador', v_cfg.godparent_prestador_percent, v_gp_prestador, v_third_party_date, v_gp_prestador_status
    ),
    (
      v_ps.id, v_competencia, v_assoc_cat, v_assoc_tipo, v_assoc_btype,
      NULL, v_assoc_id, v_assoc_label,
      'associacao', v_cfg.associacao_percent, v_assoc_amt, v_third_party_date, v_assoc_status
    )
  ON CONFLICT (pagamento_id, role_origem) DO NOTHING;

  GET DIAGNOSTICS v_step = ROW_COUNT;
  v_inserted := v_inserted + v_step;

  IF v_inserted > 0 THEN
    INSERT INTO public.financial_compliance_logs (
      actor_user_id,
      actor_email,
      actor_role,
      event_type,
      friendly_message,
      entity_type,
      entity_id,
      competencia,
      amount,
      metadata
    )
    VALUES (
      NULL,
      'system@ubtservicos.com.br',
      'system',
      'ledger_generated',
      format(
        'Livro-razão do split gerado (%s lançamentos · competência %s) para serviço %s #%s — Valor base R$ %s | Cota UBT (10%%) R$ %s.',
        v_inserted,
        v_competencia,
        COALESCE(v_ps.service_type, 'servico'),
        upper(left(v_ps.service_id::text, 8)),
        to_char(v_base, 'FM999999990D00'),
        to_char(v_target_total, 'FM999999990D00')
      ),
      'pagamentos_split',
      v_ps.id::text,
      v_competencia,
      v_target_total,
      jsonb_build_object(
        'pagamento_id', v_ps.id,
        'service_type', v_ps.service_type,
        'service_id', v_ps.service_id,
        'base_amount', v_base,
        'target_ubt_total', v_target_total,
        'ubt_lucro', v_ubt_lucro,
        'premio_trabalhador', v_premio_trab,
        'premio_consumidor', v_premio_cons,
        'padrinho_tomador', v_gp_tomador,
        'padrinho_prestador', v_gp_prestador,
        'associacao', v_assoc_amt,
        'inserted_entries', v_inserted
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'pagamento_id', v_ps.id,
    'competencia', v_competencia,
    'base_amount', v_base,
    'target_total', v_target_total,
    'inserted', v_inserted
  );
END;
$$;

REVOKE ALL ON FUNCTION public.populate_split_ledger_for_payment(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.populate_split_ledger_for_payment(uuid) TO service_role;

-- ----------------------------------------------------------------------------
-- D.5) Helper & Trigger de Estorno / Chargeback / Cancelamento + Sincronismo Automático
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reverse_split_ledger_for_payment(
  p_pagamento_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ps public.pagamentos_split%ROWTYPE;
  v_cancelled_count int := 0;
  v_cancelled_amount numeric(10,2) := 0.00;
  v_already_paid_count int := 0;
  v_competencia text;
BEGIN
  IF p_pagamento_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'null_pagamento_id', 'cancelled', 0);
  END IF;

  SELECT * INTO v_ps
  FROM public.pagamentos_split
  WHERE id = p_pagamento_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'payment_not_found', 'cancelled', 0);
  END IF;

  SELECT count(*)::int INTO v_already_paid_count
  FROM public.split_ledger_entries
  WHERE pagamento_id = p_pagamento_id
    AND status = 'pago';

  WITH updated AS (
    UPDATE public.split_ledger_entries
    SET status = 'cancelado_estorno'
    WHERE pagamento_id = p_pagamento_id
      AND status NOT IN ('pago', 'cancelado_estorno')
    RETURNING amount, competencia
  )
  SELECT
    count(*)::int,
    COALESCE(sum(amount), 0.00)::numeric(10,2),
    max(competencia)
  INTO v_cancelled_count, v_cancelled_amount, v_competencia
  FROM updated;

  IF v_cancelled_count > 0 OR v_already_paid_count > 0 THEN
    INSERT INTO public.financial_compliance_logs (
      actor_user_id,
      actor_email,
      actor_role,
      event_type,
      friendly_message,
      entity_type,
      entity_id,
      competencia,
      amount,
      metadata
    )
    VALUES (
      NULL,
      'system@ubtservicos.com.br',
      'system',
      'chargeback_reversed',
      format(
        'Estorno/cancelamento (%s) processado para pagamento %s #%s: %s lançamento(s) marcado(s) como cancelado_estorno (R$ %s); %s lançamento(s) já pago(s) preservado(s) para conciliação.',
        COALESCE(NULLIF(trim(p_reason), ''), COALESCE(v_ps.status, 'estorno')),
        COALESCE(v_ps.service_type, 'servico'),
        upper(left(v_ps.service_id::text, 8)),
        v_cancelled_count,
        to_char(v_cancelled_amount, 'FM999999990D00'),
        v_already_paid_count
      ),
      'pagamentos_split',
      v_ps.id::text,
      COALESCE(v_competencia, to_char(COALESCE(v_ps.created_at, now()) AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM')),
      v_cancelled_amount,
      jsonb_build_object(
        'pagamento_id', v_ps.id,
        'reason', COALESCE(p_reason, v_ps.status),
        'cancelled_entries', v_cancelled_count,
        'cancelled_amount', v_cancelled_amount,
        'already_paid_entries', v_already_paid_count
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'pagamento_id', v_ps.id,
    'cancelled', v_cancelled_count,
    'cancelled_amount', v_cancelled_amount,
    'already_paid', v_already_paid_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reverse_split_ledger_for_payment(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reverse_split_ledger_for_payment(uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.sync_split_ledger_on_payment_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF lower(COALESCE(NEW.status, '')) = 'approved'
     AND (TG_OP = 'INSERT' OR lower(COALESCE(OLD.status, '')) <> 'approved') THEN
    PERFORM public.populate_split_ledger_for_payment(NEW.id);
  ELSIF TG_OP = 'UPDATE'
        AND lower(COALESCE(NEW.status, '')) IN ('refunded', 'cancelled', 'charged_back')
        AND lower(COALESCE(OLD.status, '')) IS DISTINCT FROM lower(COALESCE(NEW.status, '')) THEN
    PERFORM public.reverse_split_ledger_for_payment(NEW.id, NEW.status);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_split_ledger_on_payment_status ON public.pagamentos_split;
CREATE TRIGGER trg_sync_split_ledger_on_payment_status
  AFTER INSERT OR UPDATE OF status ON public.pagamentos_split
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_split_ledger_on_payment_status();

-- ----------------------------------------------------------------------------
-- D.6) RPC Pública `public.get_public_checkout_fee_config()`
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_public_checkout_fee_config()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'credit_card_fee_percent', COALESCE(s.credit_card_fee_percent, 4.99),
    'ubt_total_fee_percent', COALESCE(s.ubt_total_fee_percent, 10.00)
  )
  FROM public.platform_financial_settings s
  WHERE s.id = 1
  LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_checkout_fee_config() TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- D.7) Backfill idempotente para pagamentos `approved` já existentes sem ledger
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_rec record;
BEGIN
  FOR v_rec IN
    SELECT ps.id
    FROM public.pagamentos_split ps
    WHERE lower(COALESCE(ps.status, '')) = 'approved'
      AND NOT EXISTS (
        SELECT 1
        FROM public.split_ledger_entries sle
        WHERE sle.pagamento_id = ps.id
      )
    ORDER BY ps.created_at ASC NULLS LAST
  LOOP
    PERFORM public.populate_split_ledger_for_payment(v_rec.id);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
