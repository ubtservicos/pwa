#!/usr/bin/env node
/**
 * Script idempotente de injeção de 2 exemplos de itens "Outros" na Teste Pizzaria
 * EXCLUSIVAMENTE em Homologação (xqujubbqcfqxkfczbidq).
 *
 * TRAVA FAIL-CLOSED OBRIGATÓRIA:
 * - Só executa se o destino for EXATAMENTE `xqujubbqcfqxkfczbidq`.
 * - Aborta imediatamente com `process.exit(1)` se detectar `bfqidoduceusbqlnrsol`
 *   ou qualquer domínio de Produção.
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execSync } from "node:child_process";

const HML_PROJECT_REF = "xqujubbqcfqxkfczbidq";
const PROD_PROJECT_REF = "bfqidoduceusbqlnrsol";
const PROD_DOMAINS = [
  "ubtservicos.vercel.app",
  "ubtservicos.com.br",
  "www.ubtservicos.com.br",
  "app.ubtservicos.com.br",
];

function failClosedGuard() {
  const targetUrl = String(
    process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "",
  ).toLowerCase();
  const projectRefFile = path.resolve(process.cwd(), "supabase/.temp/project-ref");
  const linkedRef = fs.existsSync(projectRefFile)
    ? fs.readFileSync(projectRefFile, "utf-8").trim().toLowerCase()
    : "";

  for (const forbidden of [PROD_PROJECT_REF, ...PROD_DOMAINS]) {
    if (
      targetUrl.includes(forbidden) ||
      linkedRef.includes(forbidden) ||
      String(process.env.VERCEL_URL || "").toLowerCase().includes(forbidden)
    ) {
      console.error(`[FAIL-CLOSED] ABORTADO: ambiente de Produção detectado (${forbidden}).`);
      process.exit(1);
    }
  }

  if ((targetUrl && !targetUrl.includes(HML_PROJECT_REF)) || linkedRef !== HML_PROJECT_REF) {
    console.error(
      `[FAIL-CLOSED] ABORTADO: destino não confirmado como Homologação (${HML_PROJECT_REF}). linkedRef=${linkedRef}`,
    );
    process.exit(1);
  }
}

failClosedGuard();

const sql = `
BEGIN;
DO $$
DECLARE
  v_owner_uid uuid;
BEGIN
  SELECT id INTO v_owner_uid
  FROM auth.users
  WHERE lower(email) = 'estabelecimento.pizzas@ubt.com.br'
  LIMIT 1;

  IF v_owner_uid IS NULL THEN
    RAISE EXCEPTION 'Conta estabelecimento.pizzas@ubt.com.br não encontrada em HML.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.prestador_pizza_bebidas
    WHERE prestador_id = v_owner_uid AND lower(nome) = lower('Bombom Sonho de Valsa')
  ) THEN
    INSERT INTO public.prestador_pizza_bebidas (
      prestador_id, nome, descricao, volume, categoria, preco, ativo, em_estoque, ordem_exibicao
    ) VALUES (
      v_owner_uid,
      'Bombom Sonho de Valsa',
      'Bombom unidade para adoçar o pedido',
      'Unidade',
      'Outros',
      4.50,
      true,
      true,
      900
    );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.prestador_pizza_bebidas
    WHERE prestador_id = v_owner_uid AND lower(nome) = lower('Copos descartáveis')
  ) THEN
    INSERT INTO public.prestador_pizza_bebidas (
      prestador_id, nome, descricao, volume, categoria, preco, ativo, em_estoque, ordem_exibicao
    ) VALUES (
      v_owner_uid,
      'Copos descartáveis',
      'Pacote com 10 copos descartáveis 200ml',
      '10 un.',
      'Outros',
      5.00,
      true,
      true,
      910
    );
  END IF;
END $$;
COMMIT;
`;

const tmpSqlPath = path.resolve(
  process.cwd(),
  `supabase/.temp/seed_hml_pizza_outros_${crypto.randomBytes(4).toString("hex")}.sql`,
);
fs.writeFileSync(tmpSqlPath, sql, "utf-8");

try {
  execSync(`npx supabase db query --remote --yes -f "${tmpSqlPath}"`, {
    stdio: "inherit",
  });
} finally {
  try {
    fs.unlinkSync(tmpSqlPath);
  } catch {
    // ignore cleanup error
  }
}

console.log("[OK] Itens 'Bombom Sonho de Valsa' e 'Copos descartáveis' sincronizados em Teste Pizzaria (HML).");
