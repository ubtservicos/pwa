#!/usr/bin/env node
/**
 * Script exclusivo de Homologação (xqujubbqcfqxkfczbidq) para persistir e sincronizar
 * a composição oficial de Split 17,50% UBT / 82,50% Parceiro (15% + 5 x 0,5% + Gross-up 4,99%)
 * em `public.platform_financial_settings` e `public.nfse_config_fiscal`.
 *
 * TRAVA FAIL-CLOSED:
 * Aborta imediatamente com exit 1 se detectar Produção (`bfqidoduceusbqlnrsol`) ou qualquer
 * project-ref diferente de `xqujubbqcfqxkfczbidq`.
 */
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const HML_REF = "xqujubbqcfqxkfczbidq";
const PROD_REF = "bfqidoduceusbqlnrsol";

const projectRefPath = path.resolve(process.cwd(), "supabase/.temp/project-ref");
const linkedRef = fs.existsSync(projectRefPath)
  ? fs.readFileSync(projectRefPath, "utf8").trim()
  : "";

const envUrl = String(process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").toLowerCase();

if (
  linkedRef !== HML_REF ||
  linkedRef.includes(PROD_REF) ||
  envUrl.includes(PROD_REF) ||
  envUrl.includes("ubtservicos.com.br") ||
  envUrl.includes("ubtservicos.vercel.app")
) {
  console.error(
    `[ABORT FAIL-CLOSED] Este script só pode rodar em Homologação (${HML_REF}). Detectado linkedRef="${linkedRef}".`,
  );
  process.exit(1);
}

const sql = `
UPDATE public.platform_financial_settings
SET
  ubt_profit_percent = 15.00,
  associacao_percent = 0.50,
  premio_trabalhador_percent = 0.50,
  premio_consumidor_percent = 0.50,
  godparent_tomador_percent = 0.50,
  godparent_prestador_percent = 0.50,
  ubt_total_fee_percent = 17.50,
  credit_card_fee_percent = 4.99,
  updated_at = now()
WHERE id = 1;

UPDATE public.nfse_config_fiscal
SET
  taxa_intermediacao_padrao_pct = 17.50,
  updated_at = now()
WHERE ambiente = 'homologacao';

NOTIFY pgrst, 'reload schema';

SELECT
  pfs.ubt_profit_percent,
  pfs.associacao_percent,
  pfs.premio_trabalhador_percent,
  pfs.premio_consumidor_percent,
  pfs.godparent_tomador_percent,
  pfs.godparent_prestador_percent,
  pfs.ubt_total_fee_percent,
  (100 - pfs.ubt_total_fee_percent) AS parceiro_percent,
  pfs.credit_card_fee_percent,
  nfse.ambiente,
  nfse.taxa_intermediacao_padrao_pct
FROM public.platform_financial_settings pfs
LEFT JOIN public.nfse_config_fiscal nfse ON nfse.ambiente = 'homologacao'
WHERE pfs.id = 1;
`;

console.log(`[HML ${HML_REF}] Aplicando Split 17,50% UBT / 82,50% Parceiro + Gross-up 4,99%...`);
const out = execSync("npx supabase db query --linked --yes", {
  input: sql,
  encoding: "utf8",
  stdio: ["pipe", "pipe", "pipe"],
});
console.log(out);
