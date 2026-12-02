-- ============================================================================
-- Migration: 20261129190000_admin_payout_closing_and_compliance.sql
-- Version: v1.15.2-admin-payout-closing-and-compliance-log
-- Scope (Fase 3 de 3 — Nova Arquitetura Financeira UBT Serviços):
--   6 RPCs SECURITY DEFINER restritas a `public.is_admin()`:
--     1. `public.admin_list_payout_closing(...)`
--     2. `public.admin_get_payout_group_details(p_entry_ids uuid[])`
--     3. `public.admin_confirm_payout_group(p_entry_ids uuid[], p_e2e_comprovante text, p_notes text)`
--     4. `public.admin_set_payout_group_compliance_hold(p_entry_ids uuid[], p_hold boolean, p_reason text)`
--     5. `public.admin_update_financial_settings(p_min_payout_amount, p_credit_card_fee_percent, p_caixinhas_payout_day, p_third_party_payout_day)`
--     6. `public.admin_list_financial_compliance_logs(p_event_type, p_competencia, p_search, p_limit)`
-- Idempotent across Homologação (xqujubbqcfqxkfczbidq) and Produção (bfqidoduceusbqlnrsol).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) `public.admin_list_payout_closing(...)`
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_list_payout_closing(
  p_competencia text DEFAULT NULL,
  p_categoria text DEFAULT NULL,
  p_tipo_repasse text DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_search text DEFAULT NULL,
  p_sort_by text DEFAULT 'expected_payout_date',
  p_sort_dir text DEFAULT 'asc'
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cfg public.platform_financial_settings%ROWTYPE;
  v_comp text := NULLIF(trim(COALESCE(p_competencia, '')), '');
  v_cat text := NULLIF(lower(trim(COALESCE(p_categoria, ''))), '');
  v_tipo text := NULLIF(lower(trim(COALESCE(p_tipo_repasse, ''))), '');
  v_status text := NULLIF(lower(trim(COALESCE(p_status, ''))), '');
  v_search text := NULLIF(trim(COALESCE(p_search, '')), '');
  v_sort_by text := lower(trim(COALESCE(p_sort_by, 'expected_payout_date')));
  v_sort_dir text := CASE WHEN lower(trim(COALESCE(p_sort_dir, 'asc'))) = 'desc' THEN 'desc' ELSE 'asc' END;

  v_competencias jsonb := '[]'::jsonb;
  v_kpis jsonb := '{}'::jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_rows_count int := 0;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Permissão negada: acesso restrito à administração financeira.'
      USING ERRCODE = '42501';
  END IF;

  IF v_sort_by NOT IN (
    'beneficiary_label',
    'consolidated_amount',
    'services_count',
    'expected_payout_date',
    'categoria',
    'tipo_repasse',
    'is_paid'
  ) THEN
    v_sort_by := 'expected_payout_date';
  END IF;

  SELECT * INTO v_cfg
  FROM public.platform_financial_settings
  WHERE id = 1;

  IF NOT FOUND THEN
    v_cfg.ubt_total_fee_percent := 10.00;
    v_cfg.ubt_profit_percent := 7.50;
    v_cfg.credit_card_fee_percent := 4.99;
    v_cfg.min_payout_amount := 0.00;
    v_cfg.caixinhas_payout_day := 10;
    v_cfg.third_party_payout_day := 15;
  END IF;

  SELECT COALESCE(jsonb_agg(c.competencia ORDER BY c.competencia DESC), '[]'::jsonb)
  INTO v_competencias
  FROM (
    SELECT DISTINCT sle.competencia
    FROM public.split_ledger_entries sle
    WHERE sle.categoria <> 'ubt-lucro'
      AND sle.status <> 'cancelado_estorno'
  ) c;

  WITH grouped AS (
    SELECT
      md5(
        sle.competencia || '|' ||
        sle.categoria || '|' ||
        sle.tipo_repasse || '|' ||
        sle.beneficiary_type || '|' ||
        COALESCE(sle.beneficiary_user_id::text, '') || '|' ||
        COALESCE(sle.beneficiary_association_id::text, '') || '|' ||
        sle.beneficiary_label || '|' ||
        sle.expected_payout_date::text
      ) AS group_key,
      sle.competencia,
      sle.beneficiary_label,
      sle.beneficiary_type,
      sle.beneficiary_user_id,
      sle.beneficiary_association_id,
      CASE
        WHEN sle.beneficiary_type = 'usuario' THEN MAX(COALESCE(NULLIF(trim(u.cpf), ''), NULLIF(trim(u.cnpj), '')))
        WHEN sle.beneficiary_type = 'associacao' THEN MAX(NULLIF(trim(a.cnpj), ''))
        ELSE NULL
      END AS beneficiary_doc,
      round(sum(sle.amount)::numeric, 2) AS consolidated_amount,
      count(*)::int AS services_count,
      sle.expected_payout_date,
      sle.categoria,
      sle.tipo_repasse,
      CASE
        WHEN sle.tipo_repasse = 'caixinhas' THEN sle.beneficiary_label
        WHEN sle.beneficiary_type = 'usuario' THEN MAX(NULLIF(trim(COALESCE(u.chave_pix, '')), ''))
        WHEN sle.beneficiary_type = 'associacao' THEN MAX(NULLIF(trim(COALESCE(a.chave_pix, '')), ''))
        ELSE NULL
      END AS chave_pix,
      CASE
        WHEN sle.tipo_repasse = 'caixinhas' THEN 'caixinha_mp'
        WHEN sle.beneficiary_type = 'usuario' THEN MAX(NULLIF(trim(COALESCE(u.tipo_chave_pix, '')), ''))
        WHEN sle.beneficiary_type = 'associacao' THEN MAX(NULLIF(trim(COALESCE(a.tipo_chave_pix, '')), ''))
        ELSE NULL
      END AS tipo_chave_pix,
      CASE
        WHEN bool_or(sle.status = 'retido_compliance') THEN 'retido_compliance'
        WHEN bool_or(sle.status = 'contingenciado') THEN 'contingenciado'
        WHEN bool_or(sle.status = 'aguardando_auditoria') THEN 'aguardando_auditoria'
        WHEN bool_or(sle.status = 'pendente') THEN 'pendente'
        ELSE 'pago'
      END AS status_consolidado,
      bool_and(sle.status = 'pago') AS is_paid,
      (
        COALESCE(v_cfg.min_payout_amount, 0.00) > 0
        AND sle.tipo_repasse = 'pix'
        AND round(sum(sle.amount)::numeric, 2) < v_cfg.min_payout_amount
      ) AS below_min_payout,
      MAX(sle.paid_at) AS paid_at,
      MAX(sle.e2e_comprovante) AS e2e_comprovante,
      array_agg(sle.id ORDER BY sle.created_at ASC, sle.id ASC) AS entry_ids
    FROM public.split_ledger_entries sle
    LEFT JOIN public.usuarios u ON u.id = sle.beneficiary_user_id
    LEFT JOIN public.associations a ON a.id = sle.beneficiary_association_id
    WHERE sle.categoria <> 'ubt-lucro'
      AND sle.status <> 'cancelado_estorno'
      AND (v_comp IS NULL OR sle.competencia = v_comp)
    GROUP BY
      sle.competencia,
      sle.categoria,
      sle.tipo_repasse,
      sle.beneficiary_type,
      sle.beneficiary_user_id,
      sle.beneficiary_association_id,
      sle.beneficiary_label,
      sle.expected_payout_date
  ),
  filtered AS (
    SELECT g.*
    FROM grouped g
    WHERE (v_cat IS NULL OR g.categoria = v_cat)
      AND (v_tipo IS NULL OR g.tipo_repasse = v_tipo)
      AND (v_status IS NULL OR g.status_consolidado = v_status)
      AND (
        v_search IS NULL
        OR g.beneficiary_label ILIKE '%' || v_search || '%'
        OR COALESCE(g.chave_pix, '') ILIKE '%' || v_search || '%'
        OR COALESCE(g.beneficiary_doc, '') ILIKE '%' || v_search || '%'
        OR g.categoria ILIKE '%' || v_search || '%'
      )
  ),
  ordered AS (
    SELECT f.*
    FROM filtered f
    ORDER BY
      CASE WHEN v_sort_by = 'beneficiary_label' AND v_sort_dir = 'asc' THEN lower(f.beneficiary_label) END ASC NULLS LAST,
      CASE WHEN v_sort_by = 'beneficiary_label' AND v_sort_dir = 'desc' THEN lower(f.beneficiary_label) END DESC NULLS LAST,
      CASE WHEN v_sort_by = 'consolidated_amount' AND v_sort_dir = 'asc' THEN f.consolidated_amount END ASC NULLS LAST,
      CASE WHEN v_sort_by = 'consolidated_amount' AND v_sort_dir = 'desc' THEN f.consolidated_amount END DESC NULLS LAST,
      CASE WHEN v_sort_by = 'services_count' AND v_sort_dir = 'asc' THEN f.services_count END ASC NULLS LAST,
      CASE WHEN v_sort_by = 'services_count' AND v_sort_dir = 'desc' THEN f.services_count END DESC NULLS LAST,
      CASE WHEN v_sort_by = 'expected_payout_date' AND v_sort_dir = 'asc' THEN f.expected_payout_date END ASC NULLS LAST,
      CASE WHEN v_sort_by = 'expected_payout_date' AND v_sort_dir = 'desc' THEN f.expected_payout_date END DESC NULLS LAST,
      CASE WHEN v_sort_by = 'categoria' AND v_sort_dir = 'asc' THEN f.categoria END ASC NULLS LAST,
      CASE WHEN v_sort_by = 'categoria' AND v_sort_dir = 'desc' THEN f.categoria END DESC NULLS LAST,
      CASE WHEN v_sort_by = 'tipo_repasse' AND v_sort_dir = 'asc' THEN f.tipo_repasse END ASC NULLS LAST,
      CASE WHEN v_sort_by = 'tipo_repasse' AND v_sort_dir = 'desc' THEN f.tipo_repasse END DESC NULLS LAST,
      CASE WHEN v_sort_by = 'is_paid' AND v_sort_dir = 'asc' THEN (CASE WHEN f.is_paid THEN 1 ELSE 0 END) END ASC NULLS LAST,
      CASE WHEN v_sort_by = 'is_paid' AND v_sort_dir = 'desc' THEN (CASE WHEN f.is_paid THEN 1 ELSE 0 END) END DESC NULLS LAST,
      f.expected_payout_date ASC,
      lower(f.beneficiary_label) ASC
  )
  SELECT
    jsonb_build_object(
      'total_caixinhas_dia10', COALESCE(
        (SELECT round(sum(g.consolidated_amount)::numeric, 2)
         FROM grouped g
         WHERE NOT g.is_paid
           AND g.categoria IN ('premio-trabalhador', 'premio-consumidor')),
        0.00
      ),
      'total_pix_e_restos_dia15', COALESCE(
        (SELECT round(sum(g.consolidated_amount)::numeric, 2)
         FROM grouped g
         WHERE NOT g.is_paid
           AND g.categoria IN ('apadrinhados', 'desapadrinhados', 'associacao', 'sem-associacao')),
        0.00
      ),
      'total_aguardando_auditoria', COALESCE(
        (SELECT round(sum(g.consolidated_amount)::numeric, 2)
         FROM grouped g
         WHERE g.status_consolidado = 'aguardando_auditoria'),
        0.00
      ),
      'total_contingenciado', COALESCE(
        (SELECT round(sum(g.consolidated_amount)::numeric, 2)
         FROM grouped g
         WHERE g.status_consolidado = 'contingenciado'),
        0.00
      ),
      'total_pago', COALESCE(
        (SELECT round(sum(g.consolidated_amount)::numeric, 2)
         FROM grouped g
         WHERE g.is_paid),
        0.00
      ),
      'total_pendente_geral', COALESCE(
        (SELECT round(sum(g.consolidated_amount)::numeric, 2)
         FROM grouped g
         WHERE g.status_consolidado IN ('pendente', 'aguardando_auditoria')),
        0.00
      ),
      'rows_count', (SELECT count(*)::int FROM ordered)
    ),
    COALESCE((SELECT jsonb_agg(to_jsonb(o)) FROM ordered o), '[]'::jsonb),
    (SELECT count(*)::int FROM ordered)
  INTO v_kpis, v_rows, v_rows_count;

  RETURN jsonb_build_object(
    'settings', jsonb_build_object(
      'min_payout_amount', v_cfg.min_payout_amount,
      'credit_card_fee_percent', v_cfg.credit_card_fee_percent,
      'caixinhas_payout_day', v_cfg.caixinhas_payout_day,
      'third_party_payout_day', v_cfg.third_party_payout_day,
      'ubt_profit_percent', v_cfg.ubt_profit_percent,
      'ubt_total_fee_percent', v_cfg.ubt_total_fee_percent
    ),
    'competencias', v_competencias,
    'kpis', v_kpis,
    'rows', v_rows
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_list_payout_closing(text, text, text, text, text, text, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 2) `public.admin_get_payout_group_details(p_entry_ids uuid[])`
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_get_payout_group_details(p_entry_ids uuid[])
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_items jsonb := '[]'::jsonb;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Permissão negada: acesso restrito à administração financeira.'
      USING ERRCODE = '42501';
  END IF;

  IF p_entry_ids IS NULL OR COALESCE(array_length(p_entry_ids, 1), 0) = 0 THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', sle.id,
        'pagamento_id', sle.pagamento_id,
        'created_at', COALESCE(ps.created_at, sle.created_at),
        'vertical', COALESCE(ps.service_type, 'servico'),
        'service_type', COALESCE(ps.service_type, 'servico'),
        'service_id', ps.service_id,
        'transaction_id', ps.transaction_id,
        'base_amount', round(COALESCE(ps.base_amount, ps.total_amount, 0)::numeric, 2),
        'charged_amount', round(COALESCE(ps.charged_amount, ps.total_amount, 0)::numeric, 2),
        'card_fee_amount', round(COALESCE(ps.card_fee_amount, 0)::numeric, 2),
        'payment_method', COALESCE(ps.payment_method, 'pix'),
        'status', COALESCE(ps.status, 'approved'),
        'percent_applied', sle.percent_applied,
        'amount', sle.amount,
        'role_origem', sle.role_origem,
        'categoria', sle.categoria,
        'tipo_repasse', sle.tipo_repasse,
        'beneficiary_label', sle.beneficiary_label,
        'status_entry', sle.status,
        'e2e_comprovante', sle.e2e_comprovante,
        'paid_at', sle.paid_at,
        'expected_payout_date', sle.expected_payout_date,
        'competencia', sle.competencia
      )
      ORDER BY COALESCE(ps.created_at, sle.created_at) DESC, sle.id ASC
    ),
    '[]'::jsonb
  )
  INTO v_items
  FROM public.split_ledger_entries sle
  LEFT JOIN public.pagamentos_split ps ON ps.id = sle.pagamento_id
  WHERE sle.id = ANY(p_entry_ids);

  RETURN v_items;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_get_payout_group_details(uuid[]) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3) `public.admin_confirm_payout_group(p_entry_ids, p_e2e_comprovante, p_notes)`
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_confirm_payout_group(
  p_entry_ids uuid[],
  p_e2e_comprovante text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id uuid := COALESCE(public.resolve_my_canonical_usuario_id(), auth.uid());
  v_audit_profile_id uuid;
  v_admin_email text;
  v_admin_nome text;
  v_clean_e2e text := NULLIF(trim(COALESCE(p_e2e_comprovante, '')), '');
  v_clean_notes text := NULLIF(trim(COALESCE(p_notes, '')), '');
  v_now timestamptz := now();
  v_blocked_status text;
  v_updated_count int := 0;
  v_total_amount numeric(10,2) := 0.00;
  v_categoria text;
  v_tipo_repasse text;
  v_beneficiary_label text;
  v_competencia text;
  v_first_id uuid;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Permissão negada: apenas administradores podem confirmar repasses.'
      USING ERRCODE = '42501';
  END IF;

  IF p_entry_ids IS NULL OR COALESCE(array_length(p_entry_ids, 1), 0) = 0 THEN
    RAISE EXCEPTION 'Selecione ao menos um lançamento para confirmar o repasse.'
      USING ERRCODE = '22023';
  END IF;

  -- Bloqueia se qualquer item do lote estiver impedido por estorno, contingência ou retenção
  SELECT sle.status
  INTO v_blocked_status
  FROM public.split_ledger_entries sle
  WHERE sle.id = ANY(p_entry_ids)
    AND sle.status IN ('cancelado_estorno', 'contingenciado', 'retido_compliance')
  LIMIT 1;

  IF v_blocked_status IS NOT NULL THEN
    RAISE EXCEPTION 'Repasse bloqueado: existem lançamentos no lote com status "%". Regularize ou desbloqueie antes de confirmar o pagamento.', v_blocked_status
      USING ERRCODE = '22023';
  END IF;

  SELECT NULLIF(trim(u.email), ''), NULLIF(trim(u.nome), '')
  INTO v_admin_email, v_admin_nome
  FROM public.usuarios u
  WHERE u.id = v_admin_id
  LIMIT 1;

  SELECT p.id INTO v_audit_profile_id
  FROM public.profiles p
  WHERE p.id = v_admin_id
  LIMIT 1;

  -- Atualiza lançamentos elegíveis (pendente ou aguardando_auditoria) para pago
  WITH updated AS (
    UPDATE public.split_ledger_entries
    SET
      status = 'pago',
      paid_at = v_now,
      paid_by = v_admin_id,
      e2e_comprovante = COALESCE(v_clean_e2e, e2e_comprovante)
    WHERE id = ANY(p_entry_ids)
      AND status IN ('pendente', 'aguardando_auditoria')
    RETURNING id, pagamento_id, role_origem, categoria, tipo_repasse, beneficiary_label, competencia, amount
  )
  SELECT
    count(*)::int,
    COALESCE(round(sum(amount)::numeric, 2), 0.00),
    MIN(categoria),
    MIN(tipo_repasse),
    MIN(beneficiary_label),
    MAX(competencia),
    MIN(id::text)::uuid
  INTO
    v_updated_count,
    v_total_amount,
    v_categoria,
    v_tipo_repasse,
    v_beneficiary_label,
    v_competencia,
    v_first_id
  FROM updated;

  IF v_updated_count = 0 THEN
    RAISE EXCEPTION 'Nenhum lançamento elegível (pendente ou aguardando auditoria) encontrado para confirmação.'
      USING ERRCODE = 'P0002';
  END IF;

  -- Espelha status 'pago' nas colunas correspondentes de pagamentos_split (paridade extrato legado)
  UPDATE public.pagamentos_split ps
  SET
    status_repasse_godparent_tomador = 'pago',
    repasse_godparent_tomador_em = COALESCE(ps.repasse_godparent_tomador_em, v_now),
    updated_at = v_now
  FROM public.split_ledger_entries sle
  WHERE sle.id = ANY(p_entry_ids)
    AND sle.status = 'pago'
    AND sle.role_origem = 'padrinho_tomador'
    AND ps.id = sle.pagamento_id;

  UPDATE public.pagamentos_split ps
  SET
    status_repasse_godparent_prestador = 'pago',
    repasse_godparent_prestador_em = COALESCE(ps.repasse_godparent_prestador_em, v_now),
    updated_at = v_now
  FROM public.split_ledger_entries sle
  WHERE sle.id = ANY(p_entry_ids)
    AND sle.status = 'pago'
    AND sle.role_origem = 'padrinho_prestador'
    AND ps.id = sle.pagamento_id;

  UPDATE public.pagamentos_split ps
  SET
    status_repasse_entity = 'pago',
    updated_at = v_now
  FROM public.split_ledger_entries sle
  WHERE sle.id = ANY(p_entry_ids)
    AND sle.status = 'pago'
    AND sle.role_origem = 'associacao'
    AND ps.id = sle.pagamento_id;

  -- Grava log amigável append-only em financial_compliance_logs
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
    v_admin_id,
    COALESCE(v_admin_email, 'admin@ubtservicos.com.br'),
    'admin',
    'payout_confirmed',
    format(
      'Repasse de R$ %s (%s serviço(s), categoria %s, via %s) confirmado para %s por %s. Comprovante/E2E: %s.',
      replace(to_char(v_total_amount, 'FM999999990D00'), '.', ','),
      v_updated_count,
      COALESCE(v_categoria, 'repasse'),
      COALESCE(v_tipo_repasse, 'pix'),
      COALESCE(v_beneficiary_label, 'Beneficiário'),
      COALESCE(v_admin_email, 'admin@ubtservicos.com.br'),
      COALESCE(v_clean_e2e, 'Não informado')
    ),
    'split_ledger_entries',
    COALESCE(v_first_id::text, ''),
    COALESCE(v_competencia, to_char(v_now AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM')),
    v_total_amount,
    jsonb_build_object(
      'entry_ids', p_entry_ids,
      'updated_count', v_updated_count,
      'total_amount', v_total_amount,
      'categoria', v_categoria,
      'tipo_repasse', v_tipo_repasse,
      'beneficiary_label', v_beneficiary_label,
      'e2e_comprovante', v_clean_e2e,
      'notes', v_clean_notes,
      'paid_at', v_now
    )
  );

  -- Espelha auditoria administrativa em admin_audit_logs
  INSERT INTO public.admin_audit_logs (
    admin_id,
    admin_nome,
    admin_email,
    acao,
    categoria,
    modulo,
    entidade,
    registro_id,
    valor_novo,
    motivo,
    resultado,
    criticidade,
    metadata
  )
  VALUES (
    v_audit_profile_id,
    COALESCE(v_admin_nome, v_admin_email, 'Admin UBT'),
    COALESCE(v_admin_email, 'admin@ubtservicos.com.br'),
    'payout_confirmed',
    'Financeiro',
    'fechamento_repasses',
    'split_ledger_entries',
    COALESCE(v_first_id::text, ''),
    jsonb_build_object(
      'status', 'pago',
      'updated_count', v_updated_count,
      'total_amount', v_total_amount,
      'e2e_comprovante', v_clean_e2e
    ),
    v_clean_notes,
    'sucesso',
    'ALTA',
    jsonb_build_object(
      'entry_ids', p_entry_ids,
      'beneficiary_label', v_beneficiary_label,
      'categoria', v_categoria,
      'tipo_repasse', v_tipo_repasse
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'updated_count', v_updated_count,
    'total_amount', v_total_amount,
    'paid_at', v_now,
    'e2e_comprovante', v_clean_e2e
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_confirm_payout_group(uuid[], text, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4) `public.admin_set_payout_group_compliance_hold(p_entry_ids, p_hold, p_reason)`
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_set_payout_group_compliance_hold(
  p_entry_ids uuid[],
  p_hold boolean,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id uuid := COALESCE(public.resolve_my_canonical_usuario_id(), auth.uid());
  v_audit_profile_id uuid;
  v_admin_email text;
  v_admin_nome text;
  v_clean_reason text := trim(COALESCE(p_reason, ''));
  v_updated_count int := 0;
  v_total_amount numeric(10,2) := 0.00;
  v_categoria text;
  v_beneficiary_label text;
  v_competencia text;
  v_first_id uuid;
  v_event_type text;
  v_friendly_message text;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Permissão negada: apenas administradores podem alterar retenção de compliance.'
      USING ERRCODE = '42501';
  END IF;

  IF p_entry_ids IS NULL OR COALESCE(array_length(p_entry_ids, 1), 0) = 0 THEN
    RAISE EXCEPTION 'Selecione ao menos um lançamento para aplicar ou liberar retenção.'
      USING ERRCODE = '22023';
  END IF;

  IF p_hold AND length(v_clean_reason) < 5 THEN
    RAISE EXCEPTION 'Informe o motivo da retenção de compliance (mínimo 5 caracteres).'
      USING ERRCODE = '22023';
  END IF;

  SELECT NULLIF(trim(u.email), ''), NULLIF(trim(u.nome), '')
  INTO v_admin_email, v_admin_nome
  FROM public.usuarios u
  WHERE u.id = v_admin_id
  LIMIT 1;

  SELECT p.id INTO v_audit_profile_id
  FROM public.profiles p
  WHERE p.id = v_admin_id
  LIMIT 1;

  IF p_hold THEN
    WITH updated AS (
      UPDATE public.split_ledger_entries
      SET status = 'retido_compliance'
      WHERE id = ANY(p_entry_ids)
        AND status IN ('pendente', 'aguardando_auditoria', 'contingenciado')
      RETURNING id, categoria, beneficiary_label, competencia, amount
    )
    SELECT
      count(*)::int,
      COALESCE(round(sum(amount)::numeric, 2), 0.00),
      MIN(categoria),
      MIN(beneficiary_label),
      MAX(competencia),
      MIN(id::text)::uuid
    INTO v_updated_count, v_total_amount, v_categoria, v_beneficiary_label, v_competencia, v_first_id
    FROM updated;

    v_event_type := 'audit_blocked';
    v_friendly_message := format(
      'Repasse de R$ %s (%s serviço(s), categoria %s) para %s retido para Compliance por %s. Motivo: %s.',
      replace(to_char(v_total_amount, 'FM999999990D00'), '.', ','),
      v_updated_count,
      COALESCE(v_categoria, 'repasse'),
      COALESCE(v_beneficiary_label, 'Beneficiário'),
      COALESCE(v_admin_email, 'admin@ubtservicos.com.br'),
      v_clean_reason
    );
  ELSE
    WITH updated AS (
      UPDATE public.split_ledger_entries
      SET status = 'pendente'
      WHERE id = ANY(p_entry_ids)
        AND status = 'retido_compliance'
      RETURNING id, categoria, beneficiary_label, competencia, amount
    )
    SELECT
      count(*)::int,
      COALESCE(round(sum(amount)::numeric, 2), 0.00),
      MIN(categoria),
      MIN(beneficiary_label),
      MAX(competencia),
      MIN(id::text)::uuid
    INTO v_updated_count, v_total_amount, v_categoria, v_beneficiary_label, v_competencia, v_first_id
    FROM updated;

    v_event_type := 'audit_approved';
    v_friendly_message := format(
      'Retenção de Compliance liberada por %s: repasse de R$ %s (%s serviço(s), categoria %s) para %s aprovado e retornado para pendente.%s',
      COALESCE(v_admin_email, 'admin@ubtservicos.com.br'),
      replace(to_char(v_total_amount, 'FM999999990D00'), '.', ','),
      v_updated_count,
      COALESCE(v_categoria, 'repasse'),
      COALESCE(v_beneficiary_label, 'Beneficiário'),
      CASE WHEN length(v_clean_reason) > 0 THEN format(' Observação: %s.', v_clean_reason) ELSE '' END
    );
  END IF;

  IF v_updated_count = 0 THEN
    RAISE EXCEPTION 'Nenhum lançamento elegível encontrado para alterar retenção de compliance.'
      USING ERRCODE = 'P0002';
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
    v_admin_id,
    COALESCE(v_admin_email, 'admin@ubtservicos.com.br'),
    'admin',
    v_event_type,
    v_friendly_message,
    'split_ledger_entries',
    COALESCE(v_first_id::text, ''),
    COALESCE(v_competencia, to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM')),
    v_total_amount,
    jsonb_build_object(
      'entry_ids', p_entry_ids,
      'hold', p_hold,
      'reason', NULLIF(v_clean_reason, ''),
      'updated_count', v_updated_count,
      'total_amount', v_total_amount,
      'beneficiary_label', v_beneficiary_label,
      'categoria', v_categoria
    )
  );

  INSERT INTO public.admin_audit_logs (
    admin_id,
    admin_nome,
    admin_email,
    acao,
    categoria,
    modulo,
    entidade,
    registro_id,
    valor_novo,
    motivo,
    resultado,
    criticidade,
    metadata
  )
  VALUES (
    v_audit_profile_id,
    COALESCE(v_admin_nome, v_admin_email, 'Admin UBT'),
    COALESCE(v_admin_email, 'admin@ubtservicos.com.br'),
    v_event_type,
    'Financeiro',
    'fechamento_repasses',
    'split_ledger_entries',
    COALESCE(v_first_id::text, ''),
    jsonb_build_object(
      'hold', p_hold,
      'status', CASE WHEN p_hold THEN 'retido_compliance' ELSE 'pendente' END,
      'updated_count', v_updated_count,
      'total_amount', v_total_amount
    ),
    NULLIF(v_clean_reason, ''),
    'sucesso',
    CASE WHEN p_hold THEN 'ALTA' ELSE 'MEDIA' END,
    jsonb_build_object('entry_ids', p_entry_ids)
  );

  RETURN jsonb_build_object(
    'ok', true,
    'hold', p_hold,
    'updated_count', v_updated_count,
    'total_amount', v_total_amount
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_set_payout_group_compliance_hold(uuid[], boolean, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5) `public.admin_update_financial_settings(...)`
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_update_financial_settings(
  p_min_payout_amount numeric,
  p_credit_card_fee_percent numeric,
  p_caixinhas_payout_day int,
  p_third_party_payout_day int
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id uuid := COALESCE(public.resolve_my_canonical_usuario_id(), auth.uid());
  v_audit_profile_id uuid;
  v_admin_email text;
  v_admin_nome text;
  v_before public.platform_financial_settings%ROWTYPE;
  v_after public.platform_financial_settings%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Permissão negada: apenas administradores podem alterar parâmetros financeiros.'
      USING ERRCODE = '42501';
  END IF;

  IF p_min_payout_amount IS NULL OR p_min_payout_amount < 0 THEN
    RAISE EXCEPTION 'Piso mínimo de repasse inválido (deve ser maior ou igual a 0).'
      USING ERRCODE = '22023';
  END IF;

  IF p_credit_card_fee_percent IS NULL OR p_credit_card_fee_percent < 0 OR p_credit_card_fee_percent > 20 THEN
    RAISE EXCEPTION 'Taxa de cartão de crédito inválida (permitido entre 0%% e 20%%).'
      USING ERRCODE = '22023';
  END IF;

  IF p_caixinhas_payout_day IS NULL OR p_caixinhas_payout_day < 1 OR p_caixinhas_payout_day > 28 THEN
    RAISE EXCEPTION 'Dia de repasse das Caixinhas inválido (permitido entre 1 e 28).'
      USING ERRCODE = '22023';
  END IF;

  IF p_third_party_payout_day IS NULL OR p_third_party_payout_day < 1 OR p_third_party_payout_day > 28 THEN
    RAISE EXCEPTION 'Dia de repasse de terceiros inválido (permitido entre 1 e 28).'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_before
  FROM public.platform_financial_settings
  WHERE id = 1;

  -- Nota: o trigger `trg_log_platform_financial_settings_update` grava automaticamente
  -- `event_type = 'settings_updated'` com frase amigável em `public.financial_compliance_logs`.
  UPDATE public.platform_financial_settings
  SET
    min_payout_amount = round(p_min_payout_amount::numeric, 2),
    credit_card_fee_percent = round(p_credit_card_fee_percent::numeric, 2),
    caixinhas_payout_day = p_caixinhas_payout_day,
    third_party_payout_day = p_third_party_payout_day,
    updated_by = v_admin_id,
    updated_at = now()
  WHERE id = 1
  RETURNING * INTO v_after;

  SELECT NULLIF(trim(u.email), ''), NULLIF(trim(u.nome), '')
  INTO v_admin_email, v_admin_nome
  FROM public.usuarios u
  WHERE u.id = v_admin_id
  LIMIT 1;

  SELECT p.id INTO v_audit_profile_id
  FROM public.profiles p
  WHERE p.id = v_admin_id
  LIMIT 1;

  INSERT INTO public.admin_audit_logs (
    admin_id,
    admin_nome,
    admin_email,
    acao,
    categoria,
    modulo,
    entidade,
    registro_id,
    valor_anterior,
    valor_novo,
    resultado,
    criticidade
  )
  VALUES (
    v_audit_profile_id,
    COALESCE(v_admin_nome, v_admin_email, 'Admin UBT'),
    COALESCE(v_admin_email, 'admin@ubtservicos.com.br'),
    'settings_updated',
    'Financeiro',
    'fechamento_repasses',
    'platform_financial_settings',
    '1',
    to_jsonb(v_before),
    to_jsonb(v_after),
    'sucesso',
    'ALTA'
  );

  RETURN jsonb_build_object(
    'ok', true,
    'settings', jsonb_build_object(
      'min_payout_amount', v_after.min_payout_amount,
      'credit_card_fee_percent', v_after.credit_card_fee_percent,
      'caixinhas_payout_day', v_after.caixinhas_payout_day,
      'third_party_payout_day', v_after.third_party_payout_day,
      'ubt_profit_percent', v_after.ubt_profit_percent,
      'ubt_total_fee_percent', v_after.ubt_total_fee_percent,
      'updated_at', v_after.updated_at
    )
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_update_financial_settings(numeric, numeric, int, int) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6) `public.admin_list_financial_compliance_logs(...)`
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_list_financial_compliance_logs(
  p_event_type text DEFAULT NULL,
  p_competencia text DEFAULT NULL,
  p_search text DEFAULT NULL,
  p_limit int DEFAULT 100
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event text := NULLIF(trim(COALESCE(p_event_type, '')), '');
  v_comp text := NULLIF(trim(COALESCE(p_competencia, '')), '');
  v_search text := NULLIF(trim(COALESCE(p_search, '')), '');
  v_limit int := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
  v_counts jsonb := '{}'::jsonb;
  v_competencias jsonb := '[]'::jsonb;
  v_logs jsonb := '[]'::jsonb;
  v_total int := 0;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Permissão negada: acesso restrito à administração e compliance.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(jsonb_object_agg(t.event_type, t.cnt), '{}'::jsonb)
  INTO v_counts
  FROM (
    SELECT l.event_type, count(*)::int AS cnt
    FROM public.financial_compliance_logs l
    WHERE (v_comp IS NULL OR l.competencia = v_comp)
    GROUP BY l.event_type
  ) t;

  SELECT COALESCE(jsonb_agg(c.competencia ORDER BY c.competencia DESC), '[]'::jsonb)
  INTO v_competencias
  FROM (
    SELECT DISTINCT l.competencia
    FROM public.financial_compliance_logs l
    WHERE l.competencia IS NOT NULL AND trim(l.competencia) <> ''
  ) c;

  WITH matched AS (
    SELECT l.*
    FROM public.financial_compliance_logs l
    WHERE (v_event IS NULL OR l.event_type = v_event)
      AND (v_comp IS NULL OR l.competencia = v_comp)
      AND (
        v_search IS NULL
        OR l.friendly_message ILIKE '%' || v_search || '%'
        OR COALESCE(l.actor_email, '') ILIKE '%' || v_search || '%'
        OR COALESCE(l.entity_id, '') ILIKE '%' || v_search || '%'
        OR l.event_type ILIKE '%' || v_search || '%'
      )
    ORDER BY l.created_at DESC
  ),
  limited AS (
    SELECT * FROM matched LIMIT v_limit
  )
  SELECT
    (SELECT count(*)::int FROM matched),
    COALESCE((SELECT jsonb_agg(to_jsonb(lim) ORDER BY lim.created_at DESC) FROM limited lim), '[]'::jsonb)
  INTO v_total, v_logs;

  RETURN jsonb_build_object(
    'total_count', v_total,
    'counts_by_event_type', v_counts,
    'competencias', v_competencias,
    'logs', v_logs
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_list_financial_compliance_logs(text, text, text, int) TO authenticated;

NOTIFY pgrst, 'reload schema';
