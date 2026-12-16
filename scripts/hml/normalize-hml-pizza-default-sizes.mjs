#!/usr/bin/env node
/**
 * Script exclusivo de Homologação (xqujubbqcfqxkfczbidq):
 * 1) Normaliza os tamanhos ativos da Teste Pizzaria e de seus sabores atuais para ['broto', 'grande']
 * 2) Remove vínculo compartilhado indevido em mp_customer_wallets para hml.cliente@ubt.com.br
 *
 * TRAVA FAIL-CLOSED:
 * Aborta imediatamente com exit 1 se detectar Produção (`bfqidoduceusbqlnrsol`).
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
  console.error(`[FAIL-CLOSED] ABORTADO: somente Homologação (${HML_REF}) permitida. linkedRef="${linkedRef}".`);
  process.exit(1);
}

const sql = `
-- 1) Atualiza Teste Pizzaria (loja + sabores atuais) para Broto e Grande como padrão
WITH tp AS (
  SELECT user_id FROM public.prestador_pizza WHERE nome_fantasia ILIKE '%Teste Pizzaria%' LIMIT 1
)
UPDATE public.prestador_pizza
SET tamanhos_ativos = ARRAY['broto','grande']::text[],
    updated_at = now()
WHERE user_id IN (SELECT user_id FROM tp);

WITH tp AS (
  SELECT user_id FROM public.prestador_pizza WHERE nome_fantasia ILIKE '%Teste Pizzaria%' LIMIT 1
)
UPDATE public.prestador_pizza_cardapio_config
SET tamanhos_disponiveis = ARRAY['broto','grande']::text[],
    updated_at = now()
WHERE prestador_id IN (SELECT user_id FROM tp);

-- 2) Remove carteira MP compartilhada da persona hml.cliente@ubt.com.br (vazamento sandbox anterior)
DELETE FROM public.mp_customer_wallets
WHERE environment = 'sandbox'
  AND user_id IN (SELECT id FROM public.usuarios WHERE email = 'hml.cliente@ubt.com.br');

-- Prova de leitura
SELECT jsonb_build_object(
  'teste_pizzaria_sizes', (SELECT tamanhos_ativos FROM public.prestador_pizza WHERE nome_fantasia ILIKE '%Teste Pizzaria%' LIMIT 1),
  'sabores_atualizados', (SELECT count(*) FROM public.prestador_pizza_cardapio_config cfg JOIN public.prestador_pizza pp ON pp.user_id = cfg.prestador_id WHERE pp.nome_fantasia ILIKE '%Teste Pizzaria%' AND cfg.tamanhos_disponiveis = ARRAY['broto','grande']::text[]),
  'hml_cliente_wallets_remaining', (SELECT count(*) FROM public.mp_customer_wallets w JOIN public.usuarios u ON u.id = w.user_id WHERE u.email = 'hml.cliente@ubt.com.br')
) AS proof;
`;

console.log(`[HML ${HML_REF}] Normalizando tamanhos padrão (Broto/Grande) e isolando wallet sandbox...`);
const out = execSync("npx supabase db query --linked --yes", {
  input: sql,
  encoding: "utf8",
  stdio: ["pipe", "pipe", "pipe"],
});
console.log(out);
