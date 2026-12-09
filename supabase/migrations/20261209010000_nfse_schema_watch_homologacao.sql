-- v1.37.7 — Sentinela de Versão XSD (gov.br/nfse) + Detecção Reativa [E1235]
-- EXCLUSIVO HOMOLOGAÇÃO (xqujubbqcfqxkfczbidq) — Idempotente e sem alterar dados salvos em nfse_config_fiscal.

ALTER TABLE public.nfse_config_fiscal
  ADD COLUMN IF NOT EXISTS schema_version_backend text NOT NULL DEFAULT '1.02',
  ADD COLUMN IF NOT EXISTS schema_version_gov_hml text,
  ADD COLUMN IF NOT EXISTS schema_version_gov_prod text,
  ADD COLUMN IF NOT EXISTS schema_watch_status text NOT NULL DEFAULT 'unknown',
  ADD COLUMN IF NOT EXISTS schema_watch_message text,
  ADD COLUMN IF NOT EXISTS schema_watch_source_url text,
  ADD COLUMN IF NOT EXISTS schema_checked_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'nfse_config_fiscal_schema_watch_status_check'
      AND conrelid = 'public.nfse_config_fiscal'::regclass
  ) THEN
    ALTER TABLE public.nfse_config_fiscal
      ADD CONSTRAINT nfse_config_fiscal_schema_watch_status_check
      CHECK (schema_watch_status IN ('unknown', 'ok', 'drift_detected', 'check_error'));
  END IF;
END $$;

UPDATE public.nfse_config_fiscal
SET schema_version_backend = '1.02'
WHERE id = 1
  AND COALESCE(schema_version_backend, '') <> '1.02';

NOTIFY pgrst, 'reload schema';
