-- ============================================================================
-- Migration: 20261215010000_test_records_flag_and_coco_official_agenda_only.sql
-- Release:   v1.47.0-go-live-launch-onboard-fix-test-flag-and-coco-agenda-cleanup
-- Escopo:    100% DDL PURA (ZERO SEEDS / ZERO DADOS DE TESTE)
--   1) Adiciona coluna `is_teste boolean NOT NULL DEFAULT false` + indices
--      parciais em `estabelecimentos`, `prestador_pizza`, `prestador_adega`,
--      `diarista_perfis` e `usuarios`.
--   2) Cria RPC `public.admin_set_record_is_teste(text, uuid, boolean)`
--      (SECURITY DEFINER, restrita a admin/super_admin) para alternar
--      `Real <-> Teste` sem deletar registros, sincronizando tabelas vinculadas.
--   3) Padroniza `versao_controle DEFAULT '07.2025'` e indice de consulta
--      oficial em `public.coco_agenda_bairros`.
-- ============================================================================

ALTER TABLE public.estabelecimentos
  ADD COLUMN IF NOT EXISTS is_teste boolean NOT NULL DEFAULT false;

ALTER TABLE public.prestador_pizza
  ADD COLUMN IF NOT EXISTS is_teste boolean NOT NULL DEFAULT false;

ALTER TABLE public.prestador_adega
  ADD COLUMN IF NOT EXISTS is_teste boolean NOT NULL DEFAULT false;

ALTER TABLE public.diarista_perfis
  ADD COLUMN IF NOT EXISTS is_teste boolean NOT NULL DEFAULT false;

ALTER TABLE public.usuarios
  ADD COLUMN IF NOT EXISTS is_teste boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.estabelecimentos.is_teste IS
  'Flag Go-Live (v1.47.0): true oculta o estabelecimento do publico geral em Producao, visivel apenas no toggle exclusivo do fundador.';
COMMENT ON COLUMN public.prestador_pizza.is_teste IS
  'Flag Go-Live (v1.47.0): true oculta a pizzaria da vitrine publica em Producao, visivel apenas no toggle exclusivo do fundador.';
COMMENT ON COLUMN public.prestador_adega.is_teste IS
  'Flag Go-Live (v1.47.0): true oculta a adega da vitrine publica em Producao, visivel apenas no toggle exclusivo do fundador.';
COMMENT ON COLUMN public.diarista_perfis.is_teste IS
  'Flag Go-Live (v1.47.0): true oculta a diarista da busca publica em Producao, visivel apenas no toggle exclusivo do fundador.';
COMMENT ON COLUMN public.usuarios.is_teste IS
  'Flag Go-Live (v1.47.0): identifica cadastros de teste no Admin (Clientes, Entidades e Estabelecimentos) sem apagar historico.';

CREATE INDEX IF NOT EXISTS idx_estabelecimentos_is_teste
  ON public.estabelecimentos (is_teste)
  WHERE is_teste = true;

CREATE INDEX IF NOT EXISTS idx_prestador_pizza_is_teste
  ON public.prestador_pizza (is_teste)
  WHERE is_teste = true;

CREATE INDEX IF NOT EXISTS idx_prestador_adega_is_teste
  ON public.prestador_adega (is_teste)
  WHERE is_teste = true;

CREATE INDEX IF NOT EXISTS idx_diarista_perfis_is_teste
  ON public.diarista_perfis (is_teste)
  WHERE is_teste = true;

CREATE INDEX IF NOT EXISTS idx_usuarios_is_teste
  ON public.usuarios (is_teste)
  WHERE is_teste = true;

-- Agenda Oficial Coco & Cia (Controle: 07.2025) — padrao DDL e indice dedicado
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'coco_agenda_bairros'
      AND column_name = 'versao_controle'
  ) THEN
    ALTER TABLE public.coco_agenda_bairros
      ALTER COLUMN versao_controle SET DEFAULT '07.2025';
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_coco_agenda_bairros_versao_active
  ON public.coco_agenda_bairros (versao_controle, is_active);

-- RPC exclusiva de Admin/Super Admin para alternar `is_teste` sem deletar registros
CREATE OR REPLACE FUNCTION public.admin_set_record_is_teste(
  p_target text,
  p_record_id uuid,
  p_is_teste boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := '';
  v_owner_id uuid;
  v_updated integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  SELECT lower(coalesce(u.role, ''))
    INTO v_role
    FROM public.usuarios u
   WHERE u.id = v_uid
   LIMIT 1;

  IF NOT (public.is_admin() OR v_role IN ('super_admin', 'superadmin', 'admin')) THEN
    RAISE EXCEPTION 'forbidden_admin_only';
  END IF;

  IF p_target = 'estabelecimentos' THEN
    UPDATE public.estabelecimentos
       SET is_teste = coalesce(p_is_teste, false),
           updated_at = now()
     WHERE id = p_record_id
     RETURNING owner_user_id INTO v_owner_id;
    GET DIAGNOSTICS v_updated = ROW_COUNT;

    IF v_owner_id IS NOT NULL THEN
      UPDATE public.prestador_pizza
         SET is_teste = coalesce(p_is_teste, false)
       WHERE user_id = v_owner_id;

      UPDATE public.prestador_adega
         SET is_teste = coalesce(p_is_teste, false)
       WHERE user_id = v_owner_id;
    END IF;
  ELSIF p_target = 'usuarios' THEN
    UPDATE public.usuarios
       SET is_teste = coalesce(p_is_teste, false)
     WHERE id = p_record_id;
    GET DIAGNOSTICS v_updated = ROW_COUNT;

    UPDATE public.diarista_perfis
       SET is_teste = coalesce(p_is_teste, false)
     WHERE user_id = p_record_id;
  ELSIF p_target = 'prestador_pizza' THEN
    UPDATE public.prestador_pizza
       SET is_teste = coalesce(p_is_teste, false)
     WHERE user_id = p_record_id;
    GET DIAGNOSTICS v_updated = ROW_COUNT;
  ELSIF p_target = 'prestador_adega' THEN
    UPDATE public.prestador_adega
       SET is_teste = coalesce(p_is_teste, false)
     WHERE user_id = p_record_id;
    GET DIAGNOSTICS v_updated = ROW_COUNT;
  ELSIF p_target = 'diarista_perfis' THEN
    UPDATE public.diarista_perfis
       SET is_teste = coalesce(p_is_teste, false)
     WHERE user_id = p_record_id;
    GET DIAGNOSTICS v_updated = ROW_COUNT;
  ELSE
    RAISE EXCEPTION 'invalid_target_table: %', p_target;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'target', p_target,
    'record_id', p_record_id,
    'is_teste', coalesce(p_is_teste, false),
    'updated', v_updated
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_record_is_teste(text, uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_set_record_is_teste(text, uuid, boolean) TO authenticated;

NOTIFY pgrst, 'reload schema';
