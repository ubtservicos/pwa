/**
 * Script idempotente de ativação operacional e seed da "Teste Adega"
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
  v_driver_uid uuid;
  v_estab_id uuid;
  v_heineken_id uuid;
  v_brahma_id uuid;
  v_redbull_id uuid;
  v_gelo_coco_id uuid;
  v_torcida_id uuid;
  v_destilado_id uuid;
  v_destilado_nome text;
  v_destilado_preco numeric(10,2);
  v_combo1_id uuid;
  v_combo2_id uuid;
  v_combo3_id uuid;
BEGIN
  SELECT id INTO v_owner_uid
  FROM auth.users
  WHERE lower(email) = 'estabelecimento.adegas@ubt.com.br'
  LIMIT 1;

  IF v_owner_uid IS NULL THEN
    RAISE EXCEPTION 'Conta estabelecimento.adegas@ubt.com.br não encontrada em HML.';
  END IF;

  SELECT id INTO v_driver_uid
  FROM auth.users
  WHERE lower(email) = 'entregador.pizzas@ubt.com.br'
  LIMIT 1;

  SELECT id INTO v_estab_id
  FROM public.estabelecimentos
  WHERE owner_user_id = v_owner_uid
  ORDER BY created_at ASC
  LIMIT 1;

  IF v_estab_id IS NOT NULL THEN
    UPDATE public.estabelecimentos
       SET status = 'active',
           aberto_para_pedidos = true,
           is_teste = true,
           updated_at = now()
     WHERE id = v_estab_id;

    INSERT INTO public.estabelecimento_memberships (estabelecimento_id, user_id, role, ativo)
    VALUES (v_estab_id, v_owner_uid, 'gestao', true)
    ON CONFLICT (estabelecimento_id, user_id) DO UPDATE
      SET role = 'gestao', ativo = true;

    IF v_driver_uid IS NOT NULL THEN
      INSERT INTO public.estabelecimento_memberships (estabelecimento_id, user_id, role, ativo)
      VALUES (v_estab_id, v_driver_uid, 'prestador', true)
      ON CONFLICT (estabelecimento_id, user_id) DO UPDATE
        SET role = 'prestador', ativo = true;
    END IF;
  END IF;

  -- Garantir Teste Adega 100% online, aprovada e aceitando entrega/retirada
  UPDATE public.prestador_adega
     SET kyc_status = 'approved',
         ativo = true,
         online = true,
         aceita_entrega = true,
         aceita_retirada = true,
         taxa_entrega = COALESCE(NULLIF(taxa_entrega, 0), 10.00),
         is_teste = true,
         updated_at = now()
   WHERE user_id = v_owner_uid;

  -- Garantir flag vertical adegas ativa em HML
  UPDATE public.vertical_feature_flags
     SET is_active = true, updated_at = now()
   WHERE vertical_key = 'adegas';

  -- Normalizar nomes no catálogo e config para cálculo de Preço Médio
  UPDATE public.adega_catalogo_itens
     SET nome_normalizado = lower(regexp_replace(trim(coalesce(nome, '')), '\\s+', ' ', 'g'))
   WHERE nome_normalizado IS NULL OR nome_normalizado = '';

  UPDATE public.prestador_adega_cardapio_config cfg
     SET produto_padrao_id = COALESCE(cfg.produto_padrao_id, cfg.item_id),
         nome_normalizado = lower(regexp_replace(trim(coalesce(cfg.nome_custom, cat.nome, '')), '\\s+', ' ', 'g'))
    FROM public.adega_catalogo_itens cat
   WHERE cat.id = cfg.item_id
     AND (cfg.nome_normalizado IS NULL OR cfg.nome_normalizado = '' OR cfg.produto_padrao_id IS NULL);

  -- Remover flag is_combo de itens avulsos que não são combos reais
  UPDATE public.prestador_adega_cardapio_config cfg
     SET is_combo = false,
         combo_itens = '[]'::jsonb
    FROM public.adega_catalogo_itens cat
   WHERE cat.id = cfg.item_id
     AND cfg.prestador_id = v_owner_uid
     AND cfg.is_combo = true
     AND (cfg.combo_itens IS NULL OR jsonb_array_length(cfg.combo_itens) < 2)
     AND lower(coalesce(cfg.nome_custom, cat.nome, '')) NOT LIKE '%combo%';

  -- Localizar itens base reais do cardápio da Teste Adega
  SELECT item_id INTO v_heineken_id
    FROM public.prestador_adega_cardapio_config cfg
    JOIN public.adega_catalogo_itens cat ON cat.id = cfg.item_id
   WHERE cfg.prestador_id = v_owner_uid AND lower(coalesce(cfg.nome_custom, cat.nome)) LIKE '%heineken long neck%'
   LIMIT 1;

  SELECT item_id INTO v_brahma_id
    FROM public.prestador_adega_cardapio_config cfg
    JOIN public.adega_catalogo_itens cat ON cat.id = cfg.item_id
   WHERE cfg.prestador_id = v_owner_uid AND lower(coalesce(cfg.nome_custom, cat.nome)) LIKE '%brahma lata%'
   LIMIT 1;

  SELECT item_id INTO v_redbull_id
    FROM public.prestador_adega_cardapio_config cfg
    JOIN public.adega_catalogo_itens cat ON cat.id = cfg.item_id
   WHERE cfg.prestador_id = v_owner_uid AND lower(coalesce(cfg.nome_custom, cat.nome)) LIKE '%red bull tradicional%'
   LIMIT 1;

  SELECT item_id INTO v_gelo_coco_id
    FROM public.prestador_adega_cardapio_config cfg
    JOIN public.adega_catalogo_itens cat ON cat.id = cfg.item_id
   WHERE cfg.prestador_id = v_owner_uid AND lower(coalesce(cfg.nome_custom, cat.nome)) LIKE '%gelo de coco%'
   LIMIT 1;

  SELECT item_id INTO v_torcida_id
    FROM public.prestador_adega_cardapio_config cfg
    JOIN public.adega_catalogo_itens cat ON cat.id = cfg.item_id
   WHERE cfg.prestador_id = v_owner_uid AND lower(coalesce(cfg.nome_custom, cat.nome)) LIKE '%torcida churrasco%'
   LIMIT 1;

  SELECT cfg.item_id, coalesce(cfg.nome_custom, cat.nome), cfg.preco_venda
    INTO v_destilado_id, v_destilado_nome, v_destilado_preco
    FROM public.prestador_adega_cardapio_config cfg
    JOIN public.adega_catalogo_itens cat ON cat.id = cfg.item_id
   WHERE cfg.prestador_id = v_owner_uid
     AND (lower(cat.tipo_produto) LIKE '%whisky%' OR lower(cat.tipo_produto) LIKE '%gin%' OR lower(cat.tipo_produto) LIKE '%vodka%' OR lower(cat.nome) LIKE '%red label%' OR lower(cat.nome) LIKE '%tanqueray%' OR lower(cat.nome) LIKE '%smirnoff%')
   ORDER BY cfg.preco_venda DESC
   LIMIT 1;

  IF v_destilado_id IS NULL THEN
    v_destilado_id := v_heineken_id;
    v_destilado_nome := 'Heineken Long Neck';
    v_destilado_preco := 11.00;
  END IF;

  -- COMBO 1: Combo Praia Gelada (6 Heineken Long Neck + 2 Gelo de Coco)
  SELECT id INTO v_combo1_id
    FROM public.adega_catalogo_itens
   WHERE prestador_id = v_owner_uid AND lower(nome) = lower('Combo Praia Gelada (6 Heineken + 2 Gelos)')
   LIMIT 1;

  IF v_combo1_id IS NULL THEN
    INSERT INTO public.adega_catalogo_itens (
      prestador_id, secao, tipo_produto, marca, nome, nome_normalizado, descricao,
      preco_sugerido, proibido_menores, ativo_padrao, ordem, suporta_temperatura, is_combo, combo_itens
    ) VALUES (
      v_owner_uid, 'bebidas_alcoolicas', 'Combos', 'Heineken',
      'Combo Praia Gelada (6 Heineken + 2 Gelos)',
      'combo praia gelada (6 heineken + 2 gelos)',
      '6x Heineken Long Neck + 2x Gelo de Coco trincando para a praia',
      64.90, true, true, 5, true, true,
      jsonb_build_array(
        jsonb_build_object('item_id', v_heineken_id, 'nome', 'Heineken Long Neck', 'quantidade', 6, 'preco_unitario', 11.00),
        jsonb_build_object('item_id', v_gelo_coco_id, 'nome', 'Gelo de Coco', 'quantidade', 2, 'preco_unitario', 5.50)
      )
    ) RETURNING id INTO v_combo1_id;
  END IF;

  INSERT INTO public.prestador_adega_cardapio_config (
    prestador_id, item_id, produto_padrao_id, nome_normalizado, preco_venda,
    em_promocao, preco_promocional, is_combo, combo_itens, oferece_temperatura, ativo, em_estoque
  ) VALUES (
    v_owner_uid, v_combo1_id, v_combo1_id, 'combo praia gelada (6 heineken + 2 gelos)',
    77.00, true, 64.90, true,
    jsonb_build_array(
      jsonb_build_object('item_id', v_heineken_id, 'nome', 'Heineken Long Neck', 'quantidade', 6, 'preco_unitario', 11.00),
      jsonb_build_object('item_id', v_gelo_coco_id, 'nome', 'Gelo de Coco', 'quantidade', 2, 'preco_unitario', 5.50)
    ),
    true, true, true
  )
  ON CONFLICT (prestador_id, item_id) DO UPDATE
    SET preco_venda = EXCLUDED.preco_venda,
        em_promocao = EXCLUDED.em_promocao,
        preco_promocional = EXCLUDED.preco_promocional,
        is_combo = true,
        combo_itens = EXCLUDED.combo_itens,
        ativo = true,
        em_estoque = true,
        updated_at = now();

  -- COMBO 2: Combo Esquenta Ubatuba (Destilado + 4 Red Bull + 2 Gelo de Coco)
  SELECT id INTO v_combo2_id
    FROM public.adega_catalogo_itens
   WHERE prestador_id = v_owner_uid AND lower(nome) = lower('Combo Esquenta Ubatuba')
   LIMIT 1;

  IF v_combo2_id IS NULL THEN
    INSERT INTO public.adega_catalogo_itens (
      prestador_id, secao, tipo_produto, marca, nome, nome_normalizado, descricao,
      preco_sugerido, proibido_menores, ativo_padrao, ordem, suporta_temperatura, is_combo, combo_itens
    ) VALUES (
      v_owner_uid, 'bebidas_alcoolicas', 'Combos', 'Combo UBT',
      'Combo Esquenta Ubatuba',
      'combo esquenta ubatuba',
      '1x ' || coalesce(v_destilado_nome, 'Destilado') || ' + 4x Red Bull Tradicional + 2x Gelo de Coco',
      GREATEST(round((coalesce(v_destilado_preco, 80) + 48 + 11) * 0.85, 2), 49.90),
      true, true, 6, true, true,
      jsonb_build_array(
        jsonb_build_object('item_id', v_destilado_id, 'nome', coalesce(v_destilado_nome, 'Destilado'), 'quantidade', 1, 'preco_unitario', coalesce(v_destilado_preco, 80.00)),
        jsonb_build_object('item_id', v_redbull_id, 'nome', 'Red Bull Tradicional', 'quantidade', 4, 'preco_unitario', 12.00),
        jsonb_build_object('item_id', v_gelo_coco_id, 'nome', 'Gelo de Coco', 'quantidade', 2, 'preco_unitario', 5.50)
      )
    ) RETURNING id INTO v_combo2_id;
  END IF;

  INSERT INTO public.prestador_adega_cardapio_config (
    prestador_id, item_id, produto_padrao_id, nome_normalizado, preco_venda,
    em_promocao, preco_promocional, is_combo, combo_itens, oferece_temperatura, ativo, em_estoque
  ) VALUES (
    v_owner_uid, v_combo2_id, v_combo2_id, 'combo esquenta ubatuba',
    round(coalesce(v_destilado_preco, 80) + 48 + 11, 2),
    false, NULL, true,
    jsonb_build_array(
      jsonb_build_object('item_id', v_destilado_id, 'nome', coalesce(v_destilado_nome, 'Destilado'), 'quantidade', 1, 'preco_unitario', coalesce(v_destilado_preco, 80.00)),
      jsonb_build_object('item_id', v_redbull_id, 'nome', 'Red Bull Tradicional', 'quantidade', 4, 'preco_unitario', 12.00),
      jsonb_build_object('item_id', v_gelo_coco_id, 'nome', 'Gelo de Coco', 'quantidade', 2, 'preco_unitario', 5.50)
    ),
    true, true, true
  )
  ON CONFLICT (prestador_id, item_id) DO UPDATE
    SET preco_venda = GREATEST(round((coalesce(v_destilado_preco, 80) + 48 + 11) * 0.85, 2), 49.90),
        is_combo = true,
        combo_itens = EXCLUDED.combo_itens,
        ativo = true,
        em_estoque = true,
        updated_at = now();

  -- Ajustar preço do Combo 2 para ter desconto explícito sobre a soma dos avulsos
  UPDATE public.prestador_adega_cardapio_config
     SET preco_venda = GREATEST(round((coalesce(v_destilado_preco, 80) + 48 + 11) * 0.85, 2), 49.90)
   WHERE prestador_id = v_owner_uid AND item_id = v_combo2_id;

  -- COMBO 3: Combo Resenha (6 Brahma Lata + 2 Torcida Churrasco)
  SELECT id INTO v_combo3_id
    FROM public.adega_catalogo_itens
   WHERE prestador_id = v_owner_uid AND lower(nome) = lower('Combo Resenha (6 Brahma + 2 Torcida)')
   LIMIT 1;

  IF v_combo3_id IS NULL THEN
    INSERT INTO public.adega_catalogo_itens (
      prestador_id, secao, tipo_produto, marca, nome, nome_normalizado, descricao,
      preco_sugerido, proibido_menores, ativo_padrao, ordem, suporta_temperatura, is_combo, combo_itens
    ) VALUES (
      v_owner_uid, 'bebidas_alcoolicas', 'Combos', 'Brahma',
      'Combo Resenha (6 Brahma + 2 Torcida)',
      'combo resenha (6 brahma + 2 torcida)',
      '6x Brahma Lata 350ml + 2x Torcida Churrasco para acompanhar',
      35.90, true, true, 7, true, true,
      jsonb_build_array(
        jsonb_build_object('item_id', v_brahma_id, 'nome', 'Brahma Lata', 'quantidade', 6, 'preco_unitario', 5.50),
        jsonb_build_object('item_id', v_torcida_id, 'nome', 'Torcida Churrasco', 'quantidade', 2, 'preco_unitario', 5.00)
      )
    ) RETURNING id INTO v_combo3_id;
  END IF;

  INSERT INTO public.prestador_adega_cardapio_config (
    prestador_id, item_id, produto_padrao_id, nome_normalizado, preco_venda,
    em_promocao, preco_promocional, is_combo, combo_itens, oferece_temperatura, ativo, em_estoque
  ) VALUES (
    v_owner_uid, v_combo3_id, v_combo3_id, 'combo resenha (6 brahma + 2 torcida)',
    43.00, true, 35.90, true,
    jsonb_build_array(
      jsonb_build_object('item_id', v_brahma_id, 'nome', 'Brahma Lata', 'quantidade', 6, 'preco_unitario', 5.50),
      jsonb_build_object('item_id', v_torcida_id, 'nome', 'Torcida Churrasco', 'quantidade', 2, 'preco_unitario', 5.00)
    ),
    true, true, true
  )
  ON CONFLICT (prestador_id, item_id) DO UPDATE
    SET preco_venda = EXCLUDED.preco_venda,
        em_promocao = EXCLUDED.em_promocao,
        preco_promocional = EXCLUDED.preco_promocional,
        is_combo = true,
        combo_itens = EXCLUDED.combo_itens,
        ativo = true,
        em_estoque = true,
        updated_at = now();
END $$;
COMMIT;
`;

const tmpSqlPath = path.resolve(
  process.cwd(),
  `supabase/.temp/seed_hml_adega_ops_${crypto.randomBytes(4).toString("hex")}.sql`,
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

console.log("[OK] Teste Adega (HML) destravada com produtos variados, 3 combos estruturados, promoções e equipe vinculada.");
