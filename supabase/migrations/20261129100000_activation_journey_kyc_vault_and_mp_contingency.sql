-- ============================================================================
-- Migration: 20261129100000_activation_journey_kyc_vault_and_mp_contingency.sql
-- Version: v1.14.0-activation-journey-db-mp-vault
-- Scope:
--   A) Cofre Unificado de Documentos KYC (public.kyc_profiles) + Backfill + Triggers
--   B) Vínculo Mercado Pago em Associações (public.associations.marketplace_account_id)
--   C) RPCs Canônicas: get_my_activation_status, get_my_kyc_vault,
--      usuario_possui_mp_conectado, release_my_godparent_contingency,
--      resolve_godparent_split_contingency (OAuth real) e
--      obter_resumo_financeiro_apadrinhamento (+ mp_connected)
-- Idempotent across Homologação (xqujubbqcfqxkfczbidq) and Produção (bfqidoduceusbqlnrsol).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- A) Cofre Unificado de Documentos KYC (public.kyc_profiles)
-- ----------------------------------------------------------------------------
ALTER TABLE public.kyc_profiles
  ADD COLUMN IF NOT EXISTS cpf text,
  ADD COLUMN IF NOT EXISTS telefone text,
  ADD COLUMN IF NOT EXISTS chave_pix text,
  ADD COLUMN IF NOT EXISTS gender text,
  ADD COLUMN IF NOT EXISTS rg_cnh_frente_url text,
  ADD COLUMN IF NOT EXISTS rg_cnh_verso_url text,
  ADD COLUMN IF NOT EXISTS cnh_numero text,
  ADD COLUMN IF NOT EXISTS cnh_categoria text,
  ADD COLUMN IF NOT EXISTS cnh_frente_url text,
  ADD COLUMN IF NOT EXISTS cnh_verso_url text,
  ADD COLUMN IF NOT EXISTS selfie_url text,
  ADD COLUMN IF NOT EXISTS comprovante_residencia_url text,
  ADD COLUMN IF NOT EXISTS mei_cnpj text;

-- Deduplicação segura antes do índice único por user_id (mantém o registro mais recente)
DELETE FROM public.kyc_profiles kp
USING (
  SELECT id,
         row_number() OVER (
           PARTITION BY user_id
           ORDER BY updated_at DESC NULLS LAST, created_at DESC NULLS LAST, id DESC
         ) AS rn
  FROM public.kyc_profiles
  WHERE user_id IS NOT NULL
) dup
WHERE kp.id = dup.id
  AND dup.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_kyc_profiles_user_id_unique
  ON public.kyc_profiles (user_id);

-- Backfill idempotente consolidando usuarios + 4 tabelas de prestadores
-- Regra de segurança: cnh_frente_url / cnh_verso_url recebem APENAS de mototaxi/carro.
WITH consolidated AS (
  SELECT
    u.id AS user_id,
    COALESCE(
      NULLIF(trim(pm.cpf), ''),
      NULLIF(trim(pc.cpf), ''),
      NULLIF(trim(pa.cpf), ''),
      NULLIF(trim(dp.cpf), ''),
      NULLIF(trim(u.cpf), '')
    ) AS cpf,
    COALESCE(
      NULLIF(trim(pa.telefone), ''),
      NULLIF(trim(dp.telefone), ''),
      NULLIF(trim(u.telefone), '')
    ) AS telefone,
    COALESCE(
      NULLIF(trim(pa.chave_pix), ''),
      NULLIF(trim(dp.chave_pix), ''),
      NULLIF(trim(u.chave_pix), '')
    ) AS chave_pix,
    COALESCE(
      NULLIF(trim(pm.gender), ''),
      NULLIF(trim(pc.gender), ''),
      NULLIF(trim(dp.gender), ''),
      NULLIF(trim(dp.sexo), '')
    ) AS gender,
    COALESCE(
      NULLIF(trim(pa.rg_cnh_frente_url), ''),
      NULLIF(trim(dp.rg_cnh_frente_url), ''),
      NULLIF(trim(pm.cnh_frente_url), ''),
      NULLIF(trim(pc.cnh_frente_url), ''),
      NULLIF(trim(pm.cnh_photo_url), ''),
      NULLIF(trim(pc.cnh_photo_url), '')
    ) AS rg_cnh_frente_url,
    COALESCE(
      NULLIF(trim(pa.rg_cnh_verso_url), ''),
      NULLIF(trim(dp.rg_cnh_verso_url), ''),
      NULLIF(trim(pm.cnh_verso_url), ''),
      NULLIF(trim(pc.cnh_verso_url), '')
    ) AS rg_cnh_verso_url,
    COALESCE(
      NULLIF(trim(pc.cnh), ''),
      NULLIF(trim(pm.cnh), '')
    ) AS cnh_numero,
    NULLIF(trim(pc.cnh_categoria), '') AS cnh_categoria,
    COALESCE(
      NULLIF(trim(pc.cnh_frente_url), ''),
      NULLIF(trim(pm.cnh_frente_url), ''),
      NULLIF(trim(pc.cnh_photo_url), ''),
      NULLIF(trim(pm.cnh_photo_url), '')
    ) AS cnh_frente_url,
    COALESCE(
      NULLIF(trim(pc.cnh_verso_url), ''),
      NULLIF(trim(pm.cnh_verso_url), '')
    ) AS cnh_verso_url,
    COALESCE(
      NULLIF(trim(pm.selfie_url), ''),
      NULLIF(trim(pc.selfie_url), ''),
      NULLIF(trim(pa.selfie_url), ''),
      NULLIF(trim(dp.selfie_url), '')
    ) AS selfie_url,
    NULLIF(trim(dp.comprovante_residencia_url), '') AS comprovante_residencia_url,
    COALESCE(
      NULLIF(trim(pa.mei_cnpj), ''),
      NULLIF(trim(dp.mei_cnpj), '')
    ) AS mei_cnpj,
    CASE
      WHEN pm.kyc_status = 'approved' OR pc.kyc_status = 'approved'
        OR pa.kyc_status = 'approved' OR dp.kyc_status = 'approved' THEN 'approved'
      WHEN pm.kyc_status = 'rejected' OR pc.kyc_status = 'rejected'
        OR pa.kyc_status = 'rejected' OR dp.kyc_status = 'rejected' THEN 'rejected'
      ELSE 'pending'
    END AS derived_status
  FROM public.usuarios u
  LEFT JOIN public.prestador_mototaxi pm ON pm.user_id = u.id
  LEFT JOIN public.prestador_carro pc ON pc.user_id = u.id
  LEFT JOIN public.prestador_ambulante pa ON pa.user_id = u.id
  LEFT JOIN public.diarista_perfis dp ON dp.user_id = u.id
  WHERE pm.user_id IS NOT NULL
     OR pc.user_id IS NOT NULL
     OR pa.user_id IS NOT NULL
     OR dp.user_id IS NOT NULL
     OR NULLIF(trim(u.cpf), '') IS NOT NULL
     OR NULLIF(trim(u.chave_pix), '') IS NOT NULL
)
INSERT INTO public.kyc_profiles (
  user_id,
  document_number,
  document_type,
  status,
  cpf,
  telefone,
  chave_pix,
  gender,
  rg_cnh_frente_url,
  rg_cnh_verso_url,
  cnh_numero,
  cnh_categoria,
  cnh_frente_url,
  cnh_verso_url,
  selfie_url,
  comprovante_residencia_url,
  mei_cnpj,
  updated_at
)
SELECT
  c.user_id,
  COALESCE(c.cpf, c.cnh_numero),
  CASE WHEN c.cnh_numero IS NOT NULL THEN 'CNH' ELSE 'CPF' END,
  c.derived_status,
  c.cpf,
  c.telefone,
  c.chave_pix,
  c.gender,
  c.rg_cnh_frente_url,
  c.rg_cnh_verso_url,
  c.cnh_numero,
  c.cnh_categoria,
  c.cnh_frente_url,
  c.cnh_verso_url,
  c.selfie_url,
  c.comprovante_residencia_url,
  c.mei_cnpj,
  now()
FROM consolidated c
ON CONFLICT (user_id) DO UPDATE SET
  cpf = COALESCE(NULLIF(trim(public.kyc_profiles.cpf), ''), EXCLUDED.cpf),
  telefone = COALESCE(NULLIF(trim(public.kyc_profiles.telefone), ''), EXCLUDED.telefone),
  chave_pix = COALESCE(NULLIF(trim(public.kyc_profiles.chave_pix), ''), EXCLUDED.chave_pix),
  gender = COALESCE(NULLIF(trim(public.kyc_profiles.gender), ''), EXCLUDED.gender),
  rg_cnh_frente_url = COALESCE(NULLIF(trim(public.kyc_profiles.rg_cnh_frente_url), ''), EXCLUDED.rg_cnh_frente_url),
  rg_cnh_verso_url = COALESCE(NULLIF(trim(public.kyc_profiles.rg_cnh_verso_url), ''), EXCLUDED.rg_cnh_verso_url),
  cnh_numero = COALESCE(NULLIF(trim(public.kyc_profiles.cnh_numero), ''), EXCLUDED.cnh_numero),
  cnh_categoria = COALESCE(NULLIF(trim(public.kyc_profiles.cnh_categoria), ''), EXCLUDED.cnh_categoria),
  cnh_frente_url = COALESCE(NULLIF(trim(public.kyc_profiles.cnh_frente_url), ''), EXCLUDED.cnh_frente_url),
  cnh_verso_url = COALESCE(NULLIF(trim(public.kyc_profiles.cnh_verso_url), ''), EXCLUDED.cnh_verso_url),
  selfie_url = COALESCE(NULLIF(trim(public.kyc_profiles.selfie_url), ''), EXCLUDED.selfie_url),
  comprovante_residencia_url = COALESCE(NULLIF(trim(public.kyc_profiles.comprovante_residencia_url), ''), EXCLUDED.comprovante_residencia_url),
  mei_cnpj = COALESCE(NULLIF(trim(public.kyc_profiles.mei_cnpj), ''), EXCLUDED.mei_cnpj),
  document_number = COALESCE(NULLIF(trim(public.kyc_profiles.document_number), ''), EXCLUDED.document_number),
  updated_at = now();

-- Função trigger genérica anexada às 4 tabelas de prestadores
CREATE OR REPLACE FUNCTION public.sync_provider_docs_to_kyc_vault()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row jsonb := to_jsonb(NEW);
  v_user_id uuid;
  v_is_cnh_table boolean := TG_TABLE_NAME IN ('prestador_mototaxi', 'prestador_carro');
  v_cpf text;
  v_telefone text;
  v_chave_pix text;
  v_gender text;
  v_rg_cnh_frente text;
  v_rg_cnh_verso text;
  v_cnh_numero text;
  v_cnh_categoria text;
  v_cnh_frente text;
  v_cnh_verso text;
  v_selfie text;
  v_comprovante text;
  v_mei_cnpj text;
  v_status text;
BEGIN
  v_user_id := NULLIF(v_row->>'user_id', '')::uuid;
  IF v_user_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Garante que o usuário existe em public.usuarios (evita falha de FK em dados órfãos)
  IF NOT EXISTS (SELECT 1 FROM public.usuarios WHERE id = v_user_id) THEN
    RETURN NEW;
  END IF;

  v_cpf := NULLIF(trim(COALESCE(v_row->>'cpf', '')), '');
  v_telefone := NULLIF(trim(COALESCE(v_row->>'telefone', '')), '');
  v_chave_pix := NULLIF(trim(COALESCE(v_row->>'chave_pix', '')), '');
  v_gender := NULLIF(trim(COALESCE(v_row->>'gender', v_row->>'sexo', '')), '');
  v_selfie := NULLIF(trim(COALESCE(v_row->>'selfie_url', '')), '');
  v_comprovante := NULLIF(trim(COALESCE(v_row->>'comprovante_residencia_url', '')), '');
  v_mei_cnpj := NULLIF(trim(COALESCE(v_row->>'mei_cnpj', '')), '');

  IF v_is_cnh_table THEN
    v_cnh_numero := NULLIF(trim(COALESCE(v_row->>'cnh', '')), '');
    v_cnh_categoria := NULLIF(trim(COALESCE(v_row->>'cnh_categoria', '')), '');
    v_cnh_frente := NULLIF(trim(COALESCE(v_row->>'cnh_frente_url', v_row->>'cnh_photo_url', '')), '');
    v_cnh_verso := NULLIF(trim(COALESCE(v_row->>'cnh_verso_url', '')), '');
    v_rg_cnh_frente := v_cnh_frente;
    v_rg_cnh_verso := v_cnh_verso;
  ELSE
    v_cnh_numero := NULL;
    v_cnh_categoria := NULL;
    v_cnh_frente := NULL;
    v_cnh_verso := NULL;
    v_rg_cnh_frente := NULLIF(trim(COALESCE(v_row->>'rg_cnh_frente_url', '')), '');
    v_rg_cnh_verso := NULLIF(trim(COALESCE(v_row->>'rg_cnh_verso_url', '')), '');
  END IF;

  v_status := CASE
    WHEN COALESCE(v_row->>'kyc_status', '') IN ('pending', 'approved', 'rejected', 'under_review')
      THEN v_row->>'kyc_status'
    ELSE 'pending'
  END;

  INSERT INTO public.kyc_profiles (
    user_id,
    document_number,
    document_type,
    status,
    cpf,
    telefone,
    chave_pix,
    gender,
    rg_cnh_frente_url,
    rg_cnh_verso_url,
    cnh_numero,
    cnh_categoria,
    cnh_frente_url,
    cnh_verso_url,
    selfie_url,
    comprovante_residencia_url,
    mei_cnpj,
    updated_at
  )
  VALUES (
    v_user_id,
    COALESCE(v_cpf, v_cnh_numero),
    CASE WHEN v_cnh_numero IS NOT NULL THEN 'CNH' ELSE 'CPF' END,
    v_status,
    v_cpf,
    v_telefone,
    v_chave_pix,
    v_gender,
    v_rg_cnh_frente,
    v_rg_cnh_verso,
    v_cnh_numero,
    v_cnh_categoria,
    v_cnh_frente,
    v_cnh_verso,
    v_selfie,
    v_comprovante,
    v_mei_cnpj,
    now()
  )
  ON CONFLICT (user_id) DO UPDATE SET
    cpf = COALESCE(v_cpf, public.kyc_profiles.cpf),
    telefone = COALESCE(v_telefone, public.kyc_profiles.telefone),
    chave_pix = COALESCE(v_chave_pix, public.kyc_profiles.chave_pix),
    gender = COALESCE(v_gender, public.kyc_profiles.gender),
    rg_cnh_frente_url = COALESCE(v_rg_cnh_frente, public.kyc_profiles.rg_cnh_frente_url),
    rg_cnh_verso_url = COALESCE(v_rg_cnh_verso, public.kyc_profiles.rg_cnh_verso_url),
    cnh_numero = COALESCE(v_cnh_numero, public.kyc_profiles.cnh_numero),
    cnh_categoria = COALESCE(v_cnh_categoria, public.kyc_profiles.cnh_categoria),
    cnh_frente_url = COALESCE(v_cnh_frente, public.kyc_profiles.cnh_frente_url),
    cnh_verso_url = COALESCE(v_cnh_verso, public.kyc_profiles.cnh_verso_url),
    selfie_url = COALESCE(v_selfie, public.kyc_profiles.selfie_url),
    comprovante_residencia_url = COALESCE(v_comprovante, public.kyc_profiles.comprovante_residencia_url),
    mei_cnpj = COALESCE(v_mei_cnpj, public.kyc_profiles.mei_cnpj),
    document_number = COALESCE(v_cpf, v_cnh_numero, public.kyc_profiles.document_number),
    status = CASE
      WHEN public.kyc_profiles.status = 'approved' OR v_status = 'approved' THEN 'approved'
      ELSE COALESCE(v_status, public.kyc_profiles.status)
    END,
    updated_at = now();

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_mototaxi_to_kyc_vault ON public.prestador_mototaxi;
CREATE TRIGGER trg_sync_mototaxi_to_kyc_vault
  AFTER INSERT OR UPDATE ON public.prestador_mototaxi
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_provider_docs_to_kyc_vault();

DROP TRIGGER IF EXISTS trg_sync_carro_to_kyc_vault ON public.prestador_carro;
CREATE TRIGGER trg_sync_carro_to_kyc_vault
  AFTER INSERT OR UPDATE ON public.prestador_carro
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_provider_docs_to_kyc_vault();

DROP TRIGGER IF EXISTS trg_sync_ambulante_to_kyc_vault ON public.prestador_ambulante;
CREATE TRIGGER trg_sync_ambulante_to_kyc_vault
  AFTER INSERT OR UPDATE ON public.prestador_ambulante
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_provider_docs_to_kyc_vault();

DROP TRIGGER IF EXISTS trg_sync_diarista_to_kyc_vault ON public.diarista_perfis;
CREATE TRIGGER trg_sync_diarista_to_kyc_vault
  AFTER INSERT OR UPDATE ON public.diarista_perfis
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_provider_docs_to_kyc_vault();

-- ----------------------------------------------------------------------------
-- B) Vínculo Mercado Pago em Associações (public.associations)
-- ----------------------------------------------------------------------------
ALTER TABLE public.associations
  ADD COLUMN IF NOT EXISTS marketplace_account_id uuid REFERENCES public.marketplace_accounts(id) ON DELETE SET NULL;

-- ----------------------------------------------------------------------------
-- C) Helpers e RPCs Canônicas (SECURITY DEFINER)
-- ----------------------------------------------------------------------------

-- Helper para resolver o ID canônico em public.usuarios do caller autenticado (suporta contas legadas)
CREATE OR REPLACE FUNCTION public.resolve_my_canonical_usuario_id()
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_auth_uid uuid := auth.uid();
  v_email text := lower(trim(COALESCE(auth.jwt()->>'email', '')));
  v_resolved uuid;
BEGIN
  IF v_auth_uid IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT u.id INTO v_resolved
  FROM public.usuarios u
  WHERE u.id = v_auth_uid
  LIMIT 1;

  IF v_resolved IS NOT NULL THEN
    RETURN v_resolved;
  END IF;

  IF v_email <> '' THEN
    SELECT u.id INTO v_resolved
    FROM public.usuarios u
    WHERE lower(trim(COALESCE(u.email, ''))) = v_email
    ORDER BY u.created_at DESC NULLS LAST
    LIMIT 1;
  END IF;

  RETURN COALESCE(v_resolved, v_auth_uid);
END;
$$;

-- Helper: verifica se o usuário possui conta Mercado Pago OAuth ativa (CONNECTED)
CREATE OR REPLACE FUNCTION public.usuario_possui_mp_conectado(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_user_id IS NULL THEN false
    ELSE EXISTS (
      SELECT 1
      FROM public.marketplace_accounts ma
      WHERE ma.user_id = p_user_id
        AND ma.status = 'CONNECTED'
    )
  END;
$$;

GRANT EXECUTE ON FUNCTION public.usuario_possui_mp_conectado(uuid) TO authenticated, service_role;

-- 1) RPC get_my_activation_status()
CREATE OR REPLACE FUNCTION public.get_my_activation_status()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := public.resolve_my_canonical_usuario_id();
  v_step2_done boolean := false;
  v_step3_done boolean := false;
  v_mp_connected_at timestamptz := null;
  v_moto_status text := 'none';
  v_carro_status text := 'none';
  v_amb_status text := 'none';
  v_dia_status text := 'none';
  v_has_any_provider boolean := false;
  v_next_step text := 'complementary';
  v_completed_steps integer := 1;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object(
      'user_id', NULL,
      'step1_initial_done', false,
      'step2_complementary_done', false,
      'step3_mp_connected', false,
      'next_step', 'complementary',
      'completed_steps', 0,
      'total_steps', 3,
      'mp_connected_at', NULL,
      'has_any_provider_profile', false,
      'provider_kyc_summary', jsonb_build_object(
        'mototaxi', 'none',
        'carro', 'none',
        'ambulante', 'none',
        'diarista', 'none'
      )
    );
  END IF;

  SELECT
    COALESCE(u.cadastro_completo, false)
    OR COALESCE((u.metadata->>'cadastro_completo')::boolean, false)
  INTO v_step2_done
  FROM public.usuarios u
  WHERE u.id = v_uid;

  v_step2_done := COALESCE(v_step2_done, false);

  SELECT ma.connected_at
  INTO v_mp_connected_at
  FROM public.marketplace_accounts ma
  WHERE ma.user_id = v_uid
    AND ma.status = 'CONNECTED'
  ORDER BY ma.connected_at DESC NULLS LAST
  LIMIT 1;

  v_step3_done := v_mp_connected_at IS NOT NULL OR public.usuario_possui_mp_conectado(v_uid);

  SELECT COALESCE(pm.kyc_status, 'none') INTO v_moto_status
  FROM public.prestador_mototaxi pm WHERE pm.user_id = v_uid LIMIT 1;
  v_moto_status := COALESCE(v_moto_status, 'none');

  SELECT COALESCE(pc.kyc_status, 'none') INTO v_carro_status
  FROM public.prestador_carro pc WHERE pc.user_id = v_uid LIMIT 1;
  v_carro_status := COALESCE(v_carro_status, 'none');

  SELECT COALESCE(pa.kyc_status, 'none') INTO v_amb_status
  FROM public.prestador_ambulante pa WHERE pa.user_id = v_uid LIMIT 1;
  v_amb_status := COALESCE(v_amb_status, 'none');

  SELECT COALESCE(dp.kyc_status, 'none') INTO v_dia_status
  FROM public.diarista_perfis dp WHERE dp.user_id = v_uid LIMIT 1;
  v_dia_status := COALESCE(v_dia_status, 'none');

  v_has_any_provider := (v_moto_status <> 'none')
    OR (v_carro_status <> 'none')
    OR (v_amb_status <> 'none')
    OR (v_dia_status <> 'none');

  IF NOT v_step2_done THEN
    v_next_step := 'complementary';
    v_completed_steps := 1;
  ELSIF NOT v_step3_done THEN
    v_next_step := 'mercadopago';
    v_completed_steps := 2;
  ELSE
    v_next_step := 'completed';
    v_completed_steps := 3;
  END IF;

  RETURN jsonb_build_object(
    'user_id', v_uid,
    'step1_initial_done', true,
    'step2_complementary_done', v_step2_done,
    'step3_mp_connected', v_step3_done,
    'next_step', v_next_step,
    'completed_steps', v_completed_steps,
    'total_steps', 3,
    'mp_connected_at', v_mp_connected_at,
    'has_any_provider_profile', v_has_any_provider,
    'provider_kyc_summary', jsonb_build_object(
      'mototaxi', v_moto_status,
      'carro', v_carro_status,
      'ambulante', v_amb_status,
      'diarista', v_dia_status
    )
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_my_activation_status() TO authenticated;

-- 2) RPC get_my_kyc_vault()
CREATE OR REPLACE FUNCTION public.get_my_kyc_vault()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := public.resolve_my_canonical_usuario_id();
  v_u record;
  v_kp record;
  v_pm record;
  v_pc record;
  v_pa record;
  v_dp record;
  v_sources jsonb := '{}'::jsonb;
  v_src_rg_frente text[] := ARRAY[]::text[];
  v_src_rg_verso text[] := ARRAY[]::text[];
  v_src_cnh_frente text[] := ARRAY[]::text[];
  v_src_cnh_verso text[] := ARRAY[]::text[];
  v_src_selfie text[] := ARRAY[]::text[];
  v_src_comp text[] := ARRAY[]::text[];
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('user_id', NULL, 'sources', '{}'::jsonb);
  END IF;

  SELECT id, nome, cpf, telefone, chave_pix INTO v_u FROM public.usuarios WHERE id = v_uid;
  SELECT * INTO v_kp FROM public.kyc_profiles WHERE user_id = v_uid LIMIT 1;
  SELECT * INTO v_pm FROM public.prestador_mototaxi WHERE user_id = v_uid LIMIT 1;
  SELECT * INTO v_pc FROM public.prestador_carro WHERE user_id = v_uid LIMIT 1;
  SELECT * INTO v_pa FROM public.prestador_ambulante WHERE user_id = v_uid LIMIT 1;
  SELECT * INTO v_dp FROM public.diarista_perfis WHERE user_id = v_uid LIMIT 1;

  -- Rastreamento de origem dos documentos
  IF NULLIF(trim(COALESCE(v_kp.rg_cnh_frente_url, '')), '') IS NOT NULL THEN v_src_rg_frente := array_append(v_src_rg_frente, 'kyc_profiles'); END IF;
  IF NULLIF(trim(COALESCE(v_pa.rg_cnh_frente_url, '')), '') IS NOT NULL THEN v_src_rg_frente := array_append(v_src_rg_frente, 'ambulante'); END IF;
  IF NULLIF(trim(COALESCE(v_dp.rg_cnh_frente_url, '')), '') IS NOT NULL THEN v_src_rg_frente := array_append(v_src_rg_frente, 'diarista'); END IF;
  IF NULLIF(trim(COALESCE(v_pm.cnh_frente_url, v_pm.cnh_photo_url, '')), '') IS NOT NULL THEN v_src_rg_frente := array_append(v_src_rg_frente, 'mototaxi'); END IF;
  IF NULLIF(trim(COALESCE(v_pc.cnh_frente_url, v_pc.cnh_photo_url, '')), '') IS NOT NULL THEN v_src_rg_frente := array_append(v_src_rg_frente, 'carro'); END IF;

  IF NULLIF(trim(COALESCE(v_kp.rg_cnh_verso_url, '')), '') IS NOT NULL THEN v_src_rg_verso := array_append(v_src_rg_verso, 'kyc_profiles'); END IF;
  IF NULLIF(trim(COALESCE(v_pa.rg_cnh_verso_url, '')), '') IS NOT NULL THEN v_src_rg_verso := array_append(v_src_rg_verso, 'ambulante'); END IF;
  IF NULLIF(trim(COALESCE(v_dp.rg_cnh_verso_url, '')), '') IS NOT NULL THEN v_src_rg_verso := array_append(v_src_rg_verso, 'diarista'); END IF;
  IF NULLIF(trim(COALESCE(v_pm.cnh_verso_url, '')), '') IS NOT NULL THEN v_src_rg_verso := array_append(v_src_rg_verso, 'mototaxi'); END IF;
  IF NULLIF(trim(COALESCE(v_pc.cnh_verso_url, '')), '') IS NOT NULL THEN v_src_rg_verso := array_append(v_src_rg_verso, 'carro'); END IF;

  IF NULLIF(trim(COALESCE(v_kp.cnh_frente_url, '')), '') IS NOT NULL THEN v_src_cnh_frente := array_append(v_src_cnh_frente, 'kyc_profiles'); END IF;
  IF NULLIF(trim(COALESCE(v_pm.cnh_frente_url, v_pm.cnh_photo_url, '')), '') IS NOT NULL THEN v_src_cnh_frente := array_append(v_src_cnh_frente, 'mototaxi'); END IF;
  IF NULLIF(trim(COALESCE(v_pc.cnh_frente_url, v_pc.cnh_photo_url, '')), '') IS NOT NULL THEN v_src_cnh_frente := array_append(v_src_cnh_frente, 'carro'); END IF;

  IF NULLIF(trim(COALESCE(v_kp.cnh_verso_url, '')), '') IS NOT NULL THEN v_src_cnh_verso := array_append(v_src_cnh_verso, 'kyc_profiles'); END IF;
  IF NULLIF(trim(COALESCE(v_pm.cnh_verso_url, '')), '') IS NOT NULL THEN v_src_cnh_verso := array_append(v_src_cnh_verso, 'mototaxi'); END IF;
  IF NULLIF(trim(COALESCE(v_pc.cnh_verso_url, '')), '') IS NOT NULL THEN v_src_cnh_verso := array_append(v_src_cnh_verso, 'carro'); END IF;

  IF NULLIF(trim(COALESCE(v_kp.selfie_url, '')), '') IS NOT NULL THEN v_src_selfie := array_append(v_src_selfie, 'kyc_profiles'); END IF;
  IF NULLIF(trim(COALESCE(v_pm.selfie_url, '')), '') IS NOT NULL THEN v_src_selfie := array_append(v_src_selfie, 'mototaxi'); END IF;
  IF NULLIF(trim(COALESCE(v_pc.selfie_url, '')), '') IS NOT NULL THEN v_src_selfie := array_append(v_src_selfie, 'carro'); END IF;
  IF NULLIF(trim(COALESCE(v_pa.selfie_url, '')), '') IS NOT NULL THEN v_src_selfie := array_append(v_src_selfie, 'ambulante'); END IF;
  IF NULLIF(trim(COALESCE(v_dp.selfie_url, '')), '') IS NOT NULL THEN v_src_selfie := array_append(v_src_selfie, 'diarista'); END IF;

  IF NULLIF(trim(COALESCE(v_kp.comprovante_residencia_url, '')), '') IS NOT NULL THEN v_src_comp := array_append(v_src_comp, 'kyc_profiles'); END IF;
  IF NULLIF(trim(COALESCE(v_dp.comprovante_residencia_url, '')), '') IS NOT NULL THEN v_src_comp := array_append(v_src_comp, 'diarista'); END IF;

  v_sources := jsonb_build_object(
    'rg_cnh_frente_url', to_jsonb(v_src_rg_frente),
    'rg_cnh_verso_url', to_jsonb(v_src_rg_verso),
    'cnh_frente_url', to_jsonb(v_src_cnh_frente),
    'cnh_verso_url', to_jsonb(v_src_cnh_verso),
    'selfie_url', to_jsonb(v_src_selfie),
    'comprovante_residencia_url', to_jsonb(v_src_comp)
  );

  RETURN jsonb_build_object(
    'user_id', v_uid,
    'nome', COALESCE(NULLIF(trim(v_u.nome), ''), NULLIF(trim(v_dp.nome), '')),
    'cpf', COALESCE(
      NULLIF(trim(v_kp.cpf), ''),
      NULLIF(trim(v_pm.cpf), ''),
      NULLIF(trim(v_pc.cpf), ''),
      NULLIF(trim(v_pa.cpf), ''),
      NULLIF(trim(v_dp.cpf), ''),
      NULLIF(trim(v_u.cpf), '')
    ),
    'telefone', COALESCE(
      NULLIF(trim(v_kp.telefone), ''),
      NULLIF(trim(v_pa.telefone), ''),
      NULLIF(trim(v_dp.telefone), ''),
      NULLIF(trim(v_u.telefone), '')
    ),
    'chave_pix', COALESCE(
      NULLIF(trim(v_kp.chave_pix), ''),
      NULLIF(trim(v_pa.chave_pix), ''),
      NULLIF(trim(v_dp.chave_pix), ''),
      NULLIF(trim(v_u.chave_pix), '')
    ),
    'gender', COALESCE(
      NULLIF(trim(v_kp.gender), ''),
      NULLIF(trim(v_pm.gender), ''),
      NULLIF(trim(v_pc.gender), ''),
      NULLIF(trim(v_dp.gender), ''),
      NULLIF(trim(v_dp.sexo), '')
    ),
    'rg_cnh_frente_url', COALESCE(
      NULLIF(trim(v_kp.rg_cnh_frente_url), ''),
      NULLIF(trim(v_pa.rg_cnh_frente_url), ''),
      NULLIF(trim(v_dp.rg_cnh_frente_url), ''),
      NULLIF(trim(v_pm.cnh_frente_url), ''),
      NULLIF(trim(v_pc.cnh_frente_url), ''),
      NULLIF(trim(v_pm.cnh_photo_url), ''),
      NULLIF(trim(v_pc.cnh_photo_url), '')
    ),
    'rg_cnh_verso_url', COALESCE(
      NULLIF(trim(v_kp.rg_cnh_verso_url), ''),
      NULLIF(trim(v_pa.rg_cnh_verso_url), ''),
      NULLIF(trim(v_dp.rg_cnh_verso_url), ''),
      NULLIF(trim(v_pm.cnh_verso_url), ''),
      NULLIF(trim(v_pc.cnh_verso_url), '')
    ),
    'cnh_numero', COALESCE(
      NULLIF(trim(v_kp.cnh_numero), ''),
      NULLIF(trim(v_pc.cnh), ''),
      NULLIF(trim(v_pm.cnh), '')
    ),
    'cnh_categoria', COALESCE(
      NULLIF(trim(v_kp.cnh_categoria), ''),
      NULLIF(trim(v_pc.cnh_categoria), '')
    ),
    'cnh_frente_url', COALESCE(
      NULLIF(trim(v_kp.cnh_frente_url), ''),
      NULLIF(trim(v_pc.cnh_frente_url), ''),
      NULLIF(trim(v_pm.cnh_frente_url), ''),
      NULLIF(trim(v_pc.cnh_photo_url), ''),
      NULLIF(trim(v_pm.cnh_photo_url), '')
    ),
    'cnh_verso_url', COALESCE(
      NULLIF(trim(v_kp.cnh_verso_url), ''),
      NULLIF(trim(v_pc.cnh_verso_url), ''),
      NULLIF(trim(v_pm.cnh_verso_url), '')
    ),
    'selfie_url', COALESCE(
      NULLIF(trim(v_kp.selfie_url), ''),
      NULLIF(trim(v_pm.selfie_url), ''),
      NULLIF(trim(v_pc.selfie_url), ''),
      NULLIF(trim(v_pa.selfie_url), ''),
      NULLIF(trim(v_dp.selfie_url), '')
    ),
    'comprovante_residencia_url', COALESCE(
      NULLIF(trim(v_kp.comprovante_residencia_url), ''),
      NULLIF(trim(v_dp.comprovante_residencia_url), '')
    ),
    'mei_cnpj', COALESCE(
      NULLIF(trim(v_kp.mei_cnpj), ''),
      NULLIF(trim(v_pa.mei_cnpj), ''),
      NULLIF(trim(v_dp.mei_cnpj), '')
    ),
    'sources', v_sources
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_my_kyc_vault() TO authenticated;

-- 3) Atualização da contingência de apadrinhamento para OAuth Mercado Pago real (Opção A)
CREATE OR REPLACE FUNCTION public.resolve_godparent_split_contingency()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_has_mp_tomador boolean;
  v_has_mp_prestador boolean;
BEGIN
  -- Resolução defensiva de padrinhos caso não enviados explicitamente
  IF NEW.godparent_tomador_id IS NULL AND NEW.tomador_id IS NOT NULL THEN
    SELECT padrinho_id INTO NEW.godparent_tomador_id
    FROM public.usuarios
    WHERE id = NEW.tomador_id;
  END IF;

  IF NEW.godparent_prestador_id IS NULL AND NEW.provider_id IS NOT NULL THEN
    SELECT padrinho_id INTO NEW.godparent_prestador_id
    FROM public.usuarios
    WHERE id = NEW.provider_id;
  END IF;

  -- Mantém coluna legada godparent_id sincronizada se nula
  IF NEW.godparent_id IS NULL THEN
    NEW.godparent_id := COALESCE(NEW.godparent_tomador_id, NEW.godparent_prestador_id);
  END IF;

  -- Regra Padrinho Tomador (Opção A: elegível ao repasse apenas com OAuth Mercado Pago CONNECTED)
  IF NEW.godparent_tomador_id IS NULL OR COALESCE(NEW.godparent_tomador_amount, 0) <= 0 THEN
    NEW.status_repasse_godparent_tomador := 'nao_aplicavel';
  ELSIF NEW.status_repasse_godparent_tomador = 'pago' THEN
    NEW.repasse_godparent_tomador_em := COALESCE(NEW.repasse_godparent_tomador_em, now());
  ELSE
    v_has_mp_tomador := public.usuario_possui_mp_conectado(NEW.godparent_tomador_id);
    IF v_has_mp_tomador THEN
      NEW.status_repasse_godparent_tomador := 'pendente_repasse';
    ELSE
      NEW.status_repasse_godparent_tomador := 'contingenciado';
    END IF;
  END IF;

  -- Regra Padrinho Prestador (Opção A: elegível ao repasse apenas com OAuth Mercado Pago CONNECTED)
  IF NEW.godparent_prestador_id IS NULL OR COALESCE(NEW.godparent_prestador_amount, 0) <= 0 THEN
    NEW.status_repasse_godparent_prestador := 'nao_aplicavel';
  ELSIF NEW.status_repasse_godparent_prestador = 'pago' THEN
    NEW.repasse_godparent_prestador_em := COALESCE(NEW.repasse_godparent_prestador_em, now());
  ELSE
    v_has_mp_prestador := public.usuario_possui_mp_conectado(NEW.godparent_prestador_id);
    IF v_has_mp_prestador THEN
      NEW.status_repasse_godparent_prestador := 'pendente_repasse';
    ELSE
      NEW.status_repasse_godparent_prestador := 'contingenciado';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 4) Atualização de obter_resumo_financeiro_apadrinhamento (+ mp_connected real)
CREATE OR REPLACE FUNCTION public.obter_resumo_financeiro_apadrinhamento(p_padrinho_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_chave_pix text;
  v_tipo_chave_pix text;
  v_possui_chave boolean := false;
  v_possui_mp boolean := false;
  v_mp_connected boolean := false;
  v_chave_mascarada text := null;
  v_total_disponivel numeric := 0;
  v_total_contingenciado numeric := 0;
  v_total_pago numeric := 0;
  v_total_pendente numeric := 0;
  v_repasses jsonb := '[]'::jsonb;
BEGIN
  IF p_padrinho_id IS NULL THEN
    RETURN jsonb_build_object(
      'total_disponivel', 0,
      'total_contingenciado', 0,
      'total_pago', 0,
      'total_pendente_repasse', 0,
      'possui_chave_pix', false,
      'chave_pix_atual', null,
      'tipo_chave_pix', null,
      'possui_mercadopago', false,
      'mp_connected', false,
      'repasses', '[]'::jsonb
    );
  END IF;

  SELECT
    NULLIF(trim(u.chave_pix), ''),
    NULLIF(trim(u.tipo_chave_pix), ''),
    COALESCE(u.possui_mercadopago, false)
  INTO v_chave_pix, v_tipo_chave_pix, v_possui_mp
  FROM public.usuarios u
  WHERE u.id = p_padrinho_id;

  IF v_chave_pix IS NULL THEN
    SELECT NULLIF(trim(pix_key), '') INTO v_chave_pix FROM public.profiles WHERE id = p_padrinho_id;
  END IF;

  v_possui_chave := v_chave_pix IS NOT NULL;
  v_mp_connected := public.usuario_possui_mp_conectado(p_padrinho_id);

  IF v_possui_chave THEN
    IF length(v_chave_pix) <= 6 THEN
      v_chave_mascarada := v_chave_pix;
    ELSE
      v_chave_mascarada := left(v_chave_pix, 3) || '***' || right(v_chave_pix, 3);
    END IF;
  END IF;

  WITH repasses_raw AS (
    SELECT
      ps.id AS split_id,
      ps.transaction_id,
      ps.created_at AS data,
      ps.service_type,
      ps.status AS status_pagamento,
      'tomador'::text AS papel_indicado,
      COALESCE(ps.godparent_tomador_amount, 0)::numeric AS valor,
      ps.status_repasse_godparent_tomador AS status_repasse,
      COALESCE(ut.nome, 'Cliente Indicado')::text AS indicado_nome
    FROM public.pagamentos_split ps
    LEFT JOIN public.usuarios ut ON ut.id = ps.tomador_id
    WHERE ps.godparent_tomador_id = p_padrinho_id
      AND COALESCE(ps.godparent_tomador_amount, 0) > 0
      AND ps.status NOT IN ('rejected', 'refunded', 'charged_back')

    UNION ALL

    SELECT
      ps.id AS split_id,
      ps.transaction_id,
      ps.created_at AS data,
      ps.service_type,
      ps.status AS status_pagamento,
      'prestador'::text AS papel_indicado,
      COALESCE(ps.godparent_prestador_amount, 0)::numeric AS valor,
      ps.status_repasse_godparent_prestador AS status_repasse,
      COALESCE(up.nome, 'Prestador Indicado')::text AS indicado_nome
    FROM public.pagamentos_split ps
    LEFT JOIN public.usuarios up ON up.id = ps.provider_id
    WHERE ps.godparent_prestador_id = p_padrinho_id
      AND COALESCE(ps.godparent_prestador_amount, 0) > 0
      AND ps.status NOT IN ('rejected', 'refunded', 'charged_back')
  )
  SELECT
    COALESCE(SUM(CASE WHEN status_repasse IN ('pendente_repasse', 'pago') THEN valor ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN status_repasse = 'contingenciado' THEN valor ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN status_repasse = 'pago' THEN valor ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN status_repasse = 'pendente_repasse' THEN valor ELSE 0 END), 0),
    COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'split_id', split_id,
          'transaction_id', transaction_id,
          'data', data,
          'service_type', service_type,
          'papel_indicado', papel_indicado,
          'indicado_nome', indicado_nome,
          'valor', valor,
          'status_repasse', status_repasse,
          'status_pagamento', status_pagamento
        ) ORDER BY data DESC
      ),
      '[]'::jsonb
    )
  INTO v_total_disponivel, v_total_contingenciado, v_total_pago, v_total_pendente, v_repasses
  FROM repasses_raw;

  RETURN jsonb_build_object(
    'total_disponivel', v_total_disponivel,
    'total_contingenciado', v_total_contingenciado,
    'total_pago', v_total_pago,
    'total_pendente_repasse', v_total_pendente,
    'possui_chave_pix', v_possui_chave,
    'chave_pix_atual', v_chave_mascarada,
    'tipo_chave_pix', v_tipo_chave_pix,
    'possui_mercadopago', v_possui_mp,
    'mp_connected', v_mp_connected,
    'repasses', v_repasses
  );
END;
$$;

-- 5) RPC release_my_godparent_contingency(p_user_id)
CREATE OR REPLACE FUNCTION public.release_my_godparent_contingency(p_user_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_role text := COALESCE(auth.role(), '');
  v_uid uuid;
  v_released_tomador integer := 0;
  v_released_prestador integer := 0;
BEGIN
  IF v_caller_role = 'service_role' OR auth.uid() IS NULL THEN
    v_uid := p_user_id;
  ELSE
    v_uid := COALESCE(p_user_id, public.resolve_my_canonical_usuario_id());
    IF v_uid IS NOT NULL AND NOT public.is_current_usuario(v_uid) AND NOT public.is_admin() THEN
      RAISE EXCEPTION 'Permissão negada para liberar contingência de outro usuário.' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_uid IS NULL THEN
    RETURN jsonb_build_object(
      'released', false,
      'reason', 'missing_user_id',
      'released_tomador_count', 0,
      'released_prestador_count', 0,
      'total_released', 0
    );
  END IF;

  IF NOT public.usuario_possui_mp_conectado(v_uid) THEN
    RETURN jsonb_build_object(
      'released', false,
      'reason', 'mp_not_connected',
      'released_tomador_count', 0,
      'released_prestador_count', 0,
      'total_released', 0
    );
  END IF;

  UPDATE public.pagamentos_split
  SET status_repasse_godparent_tomador = 'pendente_repasse',
      updated_at = now()
  WHERE godparent_tomador_id = v_uid
    AND status_repasse_godparent_tomador = 'contingenciado'
    AND COALESCE(godparent_tomador_amount, 0) > 0;
  GET DIAGNOSTICS v_released_tomador = ROW_COUNT;

  UPDATE public.pagamentos_split
  SET status_repasse_godparent_prestador = 'pendente_repasse',
      updated_at = now()
  WHERE godparent_prestador_id = v_uid
    AND status_repasse_godparent_prestador = 'contingenciado'
    AND COALESCE(godparent_prestador_amount, 0) > 0;
  GET DIAGNOSTICS v_released_prestador = ROW_COUNT;

  RETURN jsonb_build_object(
    'released', true,
    'user_id', v_uid,
    'released_tomador_count', v_released_tomador,
    'released_prestador_count', v_released_prestador,
    'total_released', v_released_tomador + v_released_prestador
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.release_my_godparent_contingency(uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
