/**
 * Script idempotente de seed de demonstração da nova categoria BARCOS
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
  v_cap1_uid uuid;
  v_cap2_uid uuid;
  v_cap3_uid uuid;
  v_cliente_uid uuid;
  v_founder_uid uuid;
  v_lancha_id uuid;
  v_voadeira_id uuid;
  v_chatinha_id uuid;
  v_roteiro_anchieta_id uuid;
  v_roteiro_couves_id uuid;
BEGIN
  SELECT id INTO v_founder_uid FROM auth.users WHERE lower(email) = 'fepasantander@gmail.com' LIMIT 1;
  SELECT id INTO v_cliente_uid FROM auth.users WHERE lower(email) = 'hml.cliente@ubt.com.br' LIMIT 1;
  -- Persona #15 (hml.marinheiro@ubt.com.br) é titular das embarcações aprovadas (Caiçara Express 28 e Flecha das Couves)
  SELECT id INTO v_cap1_uid FROM auth.users WHERE lower(email) = 'hml.marinheiro@ubt.com.br' LIMIT 1;
  IF v_cap1_uid IS NULL THEN
    SELECT id INTO v_cap1_uid FROM auth.users WHERE lower(email) = 'hml.ambulante@ubt.com.br' LIMIT 1;
  END IF;
  v_cap2_uid := v_cap1_uid;
  -- Persona #9 (hml.carro@ubt.com.br) é titular da Chatinha Maré Mansa (KYC pendente para teste Admin)
  SELECT id INTO v_cap3_uid FROM auth.users WHERE lower(email) = 'hml.carro@ubt.com.br' LIMIT 1;

  v_cap1_uid := COALESCE(v_cap1_uid, v_founder_uid);
  v_cap2_uid := COALESCE(v_cap2_uid, v_cap1_uid);
  v_cap3_uid := COALESCE(v_cap3_uid, v_cap1_uid);
  v_cliente_uid := COALESCE(v_cliente_uid, v_founder_uid);

  IF v_cap1_uid IS NULL THEN
    RAISE EXCEPTION 'Nenhum usuário HML encontrado para vincular embarcações.';
  END IF;

  -- 1. Lancha Caiçara Express 28 (Aprovada, Online no Saco da Ribeira)
  SELECT id INTO v_lancha_id
    FROM public.barco_embarcacoes
   WHERE lower(nome_embarcacao) = lower('Caiçara Express 28')
   LIMIT 1;

  IF v_lancha_id IS NULL THEN
    INSERT INTO public.barco_embarcacoes (
      prestador_id, nome_embarcacao, tipo_embarcacao,
      capacidade_min_passageiros, capacidade_max_passageiros,
      inscricao_capitania, categoria_habilitacao, ponto_embarque_principal,
      kyc_status, kyc_aprovado_em, kyc_aprovado_por,
      aceita_passeio, aceita_taxi_boat, aceita_encomenda,
      tarifa_base_taxi_boat, tarifa_base_encomenda,
      is_online, modalidade_ativa, lat, lng, heading, speed_knots, gps_updated_at, is_teste
    ) VALUES (
      v_cap1_uid, 'Caiçara Express 28', 'lancha',
      4, 12,
      '381M2026001245', 'Mestre Amador', 'Saco da Ribeira',
      'approved', now(), v_founder_uid,
      true, true, false,
      180.00, NULL,
      true, 'passeio', -23.5042, -45.1258, 135, 14.5, now(), true
    ) RETURNING id INTO v_lancha_id;
  ELSE
    UPDATE public.barco_embarcacoes
       SET prestador_id = v_cap1_uid,
           is_online = true,
           kyc_status = 'approved',
           modalidade_ativa = 'passeio',
           endereco_embarque = 'Av. Eng. Manoel Alves dos Santos, Píer 2 — Saco da Ribeira, Ubatuba - SP',
           contato_confirmacao = '(12) 99100-0015',
           prazo_antecedencia_horas = 2,
           cancel_full_hours = 24,
           cancel_partial_hours = 12,
           cancel_partial_pct = 50,
           kyc_docs_status = jsonb_build_object(
             'tie_tiem', jsonb_build_object('url', 'https://xqujubbqcfqxkfczbidq.supabase.co/storage/v1/object/public/kyc-documents/barcos/demo-tie-lancha.pdf', 'nao_possui', false),
             'habilitacao', jsonb_build_object('url', 'https://xqujubbqcfqxkfczbidq.supabase.co/storage/v1/object/public/kyc-documents/barcos/demo-hab-mestre.pdf', 'nao_possui', false),
             'coletes_embarcacao', jsonb_build_object('url', 'https://xqujubbqcfqxkfczbidq.supabase.co/storage/v1/object/public/kyc-documents/barcos/demo-coletes.jpg', 'nao_possui', false),
             'seguro_dpem_passageiros', jsonb_build_object('url', NULL, 'nao_possui', true),
             'alvara_turismo', jsonb_build_object('url', NULL, 'nao_possui', true)
           ),
           lat = -23.5042,
           lng = -45.1258,
           gps_updated_at = now(),
           updated_at = now()
     WHERE id = v_lancha_id;
  END IF;

  -- 2. Voadeira Flecha das Couves (Aprovada, Online em Picinguaba/Prumirim)
  SELECT id INTO v_voadeira_id
    FROM public.barco_embarcacoes
   WHERE lower(nome_embarcacao) = lower('Flecha das Couves')
   LIMIT 1;

  IF v_voadeira_id IS NULL THEN
    INSERT INTO public.barco_embarcacoes (
      prestador_id, nome_embarcacao, tipo_embarcacao,
      capacidade_min_passageiros, capacidade_max_passageiros,
      inscricao_capitania, categoria_habilitacao, ponto_embarque_principal,
      kyc_status, kyc_aprovado_em, kyc_aprovado_por,
      aceita_passeio, aceita_taxi_boat, aceita_encomenda,
      tarifa_base_taxi_boat, tarifa_base_encomenda,
      is_online, modalidade_ativa, lat, lng, heading, speed_knots, gps_updated_at, is_teste
    ) VALUES (
      v_cap2_uid, 'Flecha das Couves', 'voadeira',
      2, 6,
      '381M2026008812', 'MAC / Aquaviário', 'Picinguaba',
      'approved', now(), v_founder_uid,
      true, true, true,
      120.00, 65.00,
      true, 'taxi_boat', -23.3774, -44.8388, 210, 18.0, now(), true
    ) RETURNING id INTO v_voadeira_id;
  ELSE
    UPDATE public.barco_embarcacoes
       SET prestador_id = v_cap2_uid,
           is_online = true,
           kyc_status = 'approved',
           modalidade_ativa = 'taxi_boat',
           endereco_embarque = 'Rua dos Pescadores, Píer da Vila de Picinguaba — Ubatuba - SP',
           contato_confirmacao = '(12) 99100-0015',
           lat = -23.3774,
           lng = -44.8388,
           gps_updated_at = now(),
           updated_at = now()
     WHERE id = v_voadeira_id;
  END IF;

  -- 3. Chatinha Maré Mansa (KYC Pendente para teste de aprovação no Admin)
  SELECT id INTO v_chatinha_id
    FROM public.barco_embarcacoes
   WHERE lower(nome_embarcacao) = lower('Maré Mansa')
   LIMIT 1;

  IF v_chatinha_id IS NULL THEN
    INSERT INTO public.barco_embarcacoes (
      prestador_id, nome_embarcacao, tipo_embarcacao,
      capacidade_min_passageiros, capacidade_max_passageiros,
      inscricao_capitania, categoria_habilitacao, ponto_embarque_principal,
      kyc_status,
      aceita_passeio, aceita_taxi_boat, aceita_encomenda,
      tarifa_base_taxi_boat, tarifa_base_encomenda,
      is_online, modalidade_ativa, lat, lng, gps_updated_at, is_teste
    ) VALUES (
      v_cap3_uid, 'Maré Mansa', 'chatinha',
      6, 20,
      '381M2026009931', 'Patrão', 'Cais do Itaguá',
      'pending',
      true, false, false,
      NULL, NULL,
      false, NULL, -23.4526, -45.0604, NULL, true
    ) RETURNING id INTO v_chatinha_id;
  END IF;

  -- ROTEIRO 1: Ilha Anchieta + Praia das Sete Fontes (Lancha Caiçara Express 28)
  SELECT id INTO v_roteiro_anchieta_id
    FROM public.barco_roteiros
   WHERE embarcacao_id = v_lancha_id AND lower(titulo) = lower('Ilha Anchieta + Praia das Sete Fontes')
   LIMIT 1;

  IF v_roteiro_anchieta_id IS NULL THEN
    INSERT INTO public.barco_roteiros (
      embarcacao_id, prestador_id, titulo, descricao,
      ponto_embarque, ponto_embarque_lat, ponto_embarque_lng,
      paradas, duracao_minutos, horarios_saida, dias_semana,
      min_passageiros, max_passageiros,
      aceita_individual, preco_individual,
      aceita_grupo_fechado, preco_grupo_fechado,
      combos, ativo, destaque
    ) VALUES (
      v_lancha_id, v_cap1_uid,
      'Ilha Anchieta + Praia das Sete Fontes',
      'Passeio panorâmico com parada para snorkel na Praia do Presídio e banho nas águas calmas das Sete Fontes.',
      'Saco da Ribeira', -23.5042, -45.1258,
      jsonb_build_array(
        jsonb_build_object('nome', 'Praia do Presídio (Ilha Anchieta)', 'duracao_min', 90, 'lat', -23.5419, 'lng', -45.0664),
        jsonb_build_object('nome', 'Praia das Palmas', 'duracao_min', 40, 'lat', -23.5471, 'lng', -45.0725),
        jsonb_build_object('nome', 'Praia das Sete Fontes', 'duracao_min', 90, 'lat', -23.5245, 'lng', -45.1092)
      ),
      270,
      '["09:00","13:30"]'::jsonb,
      '["seg","ter","qua","qui","sex","sab","dom"]'::jsonb,
      4, 12,
      true, 150.00,
      true, 1450.00,
      jsonb_build_array(
        jsonb_build_object(
          'id', 'combo-familia-anchieta',
          'nome', 'Valor-Família (4 passageiros)',
          'qtd_passageiros', 4,
          'preco_bruto', 480.00,
          'descricao', 'Pacote especial para família ou grupo de 4 pessoas com desconto.',
          'ativo', true
        )
      ),
      true, true
    ) RETURNING id INTO v_roteiro_anchieta_id;
  ELSE
    UPDATE public.barco_roteiros
       SET prestador_id = v_cap1_uid,
           itens_inclusos = '["Coletes inclusos","Cooler com gelo","Snorkel","Água mineral"]'::jsonb,
           updated_at = now()
     WHERE id = v_roteiro_anchieta_id;
  END IF;

  -- ROTEIRO 2: Ilha das Couves Expresso (Voadeira Flecha das Couves)
  SELECT id INTO v_roteiro_couves_id
    FROM public.barco_roteiros
   WHERE embarcacao_id = v_voadeira_id AND lower(titulo) = lower('Ilha das Couves Expresso')
   LIMIT 1;

  IF v_roteiro_couves_id IS NULL THEN
    INSERT INTO public.barco_roteiros (
      embarcacao_id, prestador_id, titulo, descricao,
      ponto_embarque, ponto_embarque_lat, ponto_embarque_lng,
      paradas, duracao_minutos, horarios_saida, dias_semana,
      min_passageiros, max_passageiros,
      aceita_individual, preco_individual,
      aceita_grupo_fechado, preco_grupo_fechado,
      combos, ativo, destaque
    ) VALUES (
      v_voadeira_id, v_cap2_uid,
      'Ilha das Couves Expresso',
      'Travessia rápida em voadeira saindo de Picinguaba com parada na Praia de Fora e Praia de Dentro da Ilha das Couves.',
      'Picinguaba', -23.3774, -44.8388,
      jsonb_build_array(
        jsonb_build_object('nome', 'Ilha das Couves (Praia de Fora)', 'duracao_min', 120, 'lat', -23.4211, 'lng', -44.8531),
        jsonb_build_object('nome', 'Ilha das Couves (Praia de Dentro)', 'duracao_min', 60, 'lat', -23.4184, 'lng', -44.8548)
      ),
      210,
      '["08:30","11:30","14:00"]'::jsonb,
      '["seg","ter","qua","qui","sex","sab","dom"]'::jsonb,
      2, 6,
      true, 110.00,
      true, 560.00,
      jsonb_build_array(
        jsonb_build_object(
          'id', 'combo-familia-couves',
          'nome', 'Valor-Família (4 passageiros)',
          'qtd_passageiros', 4,
          'preco_bruto', 380.00,
          'descricao', '4 lugares na voadeira com economia garantida.',
          'ativo', true
        )
      ),
      true, true
    ) RETURNING id INTO v_roteiro_couves_id;
  ELSE
    UPDATE public.barco_roteiros
       SET prestador_id = v_cap2_uid,
           itens_inclusos = '["Coletes inclusos","Cooler com gelo","Som a bordo"]'::jsonb,
           updated_at = now()
     WHERE id = v_roteiro_couves_id;
  END IF;

  -- ROTAS & TARIFAS OFICIAIS HML (TÁXI BOAT & ENCOMENDAS — v1.56.0)
  IF NOT EXISTS (
    SELECT 1 FROM public.barco_rotas_tarifas
     WHERE embarcacao_id = v_lancha_id
       AND lower(origem_local) = lower('Cais do Itaguá')
       AND lower(destino_local) = lower('Ilha Anchieta')
  ) THEN
    INSERT INTO public.barco_rotas_tarifas (
      embarcacao_id, prestador_id, origem_local, destino_local,
      tempo_estimado_min, aceita_taxi_boat, preco_taxi_boat,
      aceita_encomenda, preco_encomenda, observacoes, ativo
    ) VALUES (
      v_lancha_id, v_cap1_uid, 'Cais do Itaguá', 'Ilha Anchieta',
      25, true, 180.00, true, 75.00, 'Travessia direta em lancha rápida', true
    );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.barco_rotas_tarifas
     WHERE embarcacao_id = v_voadeira_id
       AND lower(origem_local) = lower('Prumirim')
       AND lower(destino_local) = lower('Ilha do Prumirim')
  ) THEN
    INSERT INTO public.barco_rotas_tarifas (
      embarcacao_id, prestador_id, origem_local, destino_local,
      tempo_estimado_min, aceita_taxi_boat, preco_taxi_boat,
      aceita_encomenda, preco_encomenda, observacoes, ativo
    ) VALUES (
      v_voadeira_id, v_cap2_uid, 'Prumirim', 'Ilha do Prumirim',
      10, true, 90.00, true, 45.00, 'Travessia expressa de voadeira', true
    );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.barco_rotas_tarifas
     WHERE embarcacao_id = v_voadeira_id
       AND lower(origem_local) = lower('Picinguaba')
       AND lower(destino_local) = lower('Ilha das Couves')
  ) THEN
    INSERT INTO public.barco_rotas_tarifas (
      embarcacao_id, prestador_id, origem_local, destino_local,
      tempo_estimado_min, aceita_taxi_boat, preco_taxi_boat,
      aceita_encomenda, preco_encomenda, observacoes, ativo
    ) VALUES (
      v_voadeira_id, v_cap2_uid, 'Picinguaba', 'Ilha das Couves',
      15, true, 120.00, true, 65.00, 'Travessia tradicional Picinguaba → Ilha das Couves', true
    );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.barco_rotas_tarifas
     WHERE embarcacao_id = v_lancha_id
       AND lower(origem_local) = lower('Enseada')
       AND lower(destino_local) = lower('Ilha Anchieta')
  ) THEN
    INSERT INTO public.barco_rotas_tarifas (
      embarcacao_id, prestador_id, origem_local, destino_local,
      tempo_estimado_min, aceita_taxi_boat, preco_taxi_boat,
      aceita_encomenda, preco_encomenda, observacoes, ativo
    ) VALUES (
      v_lancha_id, v_cap1_uid, 'Enseada', 'Ilha Anchieta',
      20, true, 160.00, true, 60.00, 'Saída direta do canto direito da Praia da Enseada', true
    );
  END IF;

  UPDATE public.barco_rotas_tarifas
     SET prestador_id = v_cap1_uid, updated_at = now()
   WHERE embarcacao_id IN (v_lancha_id, v_voadeira_id);

  -- Atualizar dimensões exemplo na encomenda HML
  UPDATE public.barco_reservas
     SET encomenda_dimensoes_cm = '{"comprimento":45,"largura":32,"altura":28}'::jsonb
   WHERE codigo_curto = 'BRC-ENC01'
     AND encomenda_dimensoes_cm IS NULL;

  -- Garantir que as reservas demo pertençam à Persona #10 (hml.ambulante@ubt.com.br)
  UPDATE public.barco_reservas
     SET prestador_id = v_cap1_uid,
         data_agendada = CURRENT_DATE,
         updated_at = now()
   WHERE codigo_curto IN ('BRC-PAS01', 'BRC-TAX01', 'BRC-ENC01');

  -- RESERVAS DE DEMONSTRAÇÃO (1 passeio, 1 taxi_boat, 1 encomenda)
  IF NOT EXISTS (SELECT 1 FROM public.barco_reservas WHERE codigo_curto = 'BRC-PAS01') THEN
    INSERT INTO public.barco_reservas (
      codigo_curto, tipo_servico, embarcacao_id, roteiro_id,
      prestador_id, tomador_id, data_agendada, horario_agendado,
      modalidade_preco, combo_nome, qtd_passageiros,
      origem_local, origem_lat, origem_lng,
      destino_local, destino_lat, destino_lng,
      valor_bruto, taxa_ubt_valor, valor_liquido_prestador,
      status, payment_status, delivery_pin, observacoes
    ) VALUES (
      'BRC-PAS01', 'passeio', v_lancha_id, v_roteiro_anchieta_id,
      v_cap1_uid, v_cliente_uid, CURRENT_DATE, '09:00',
      'combo', 'Valor-Família (4 passageiros)', 4,
      'Saco da Ribeira', -23.5042, -45.1258,
      'Ilha Anchieta + Sete Fontes', -23.5419, -45.0664,
      480.00, 84.00, 396.00,
      'confirmed', 'paid', '4821', 'Família com 2 crianças — coletes infantis.'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.barco_reservas WHERE codigo_curto = 'BRC-TAX01') THEN
    INSERT INTO public.barco_reservas (
      codigo_curto, tipo_servico, embarcacao_id, roteiro_id,
      prestador_id, tomador_id, data_agendada, horario_agendado,
      modalidade_preco, qtd_passageiros,
      origem_local, origem_lat, origem_lng,
      destino_local, destino_lat, destino_lng,
      valor_bruto, taxa_ubt_valor, valor_liquido_prestador,
      status, payment_status, delivery_pin, observacoes
    ) VALUES (
      'BRC-TAX01', 'taxi_boat', v_voadeira_id, NULL,
      v_cap2_uid, v_cliente_uid, CURRENT_DATE, '10:30',
      'taxi_boat', 3,
      'Picinguaba', -23.3774, -44.8388,
      'Ilha do Prumirim', -23.3869, -44.9592,
      140.00, 24.50, 115.50,
      'in_progress', 'paid', '7390', 'Travessia direta ida.'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.barco_reservas WHERE codigo_curto = 'BRC-ENC01') THEN
    INSERT INTO public.barco_reservas (
      codigo_curto, tipo_servico, embarcacao_id, roteiro_id,
      prestador_id, tomador_id, data_agendada, horario_agendado,
      modalidade_preco, qtd_passageiros,
      origem_local, origem_lat, origem_lng,
      destino_local, destino_lat, destino_lng,
      encomenda_descricao, encomenda_peso_kg, encomenda_destinatario_nome, encomenda_destinatario_telefone,
      valor_bruto, taxa_ubt_valor, valor_liquido_prestador,
      status, payment_status, delivery_pin, observacoes
    ) VALUES (
      'BRC-ENC01', 'encomenda', v_voadeira_id, NULL,
      v_cap2_uid, v_cliente_uid, CURRENT_DATE, '11:15',
      'encomenda', 1,
      'Picinguaba', -23.3774, -44.8388,
      'Praia das Sete Fontes', -23.5245, -45.1092,
      'Caixa térmica com suprimentos para quiosque', 12.50, 'Seu Zé Quiosque', '(12) 99111-8899',
      75.00, 13.13, 61.87,
      'confirmed', 'paid', '9104', 'Entregar no píer principal.'
    );
  END IF;
END $$;
COMMIT;
`;

const tmpSqlPath = path.resolve(
  process.cwd(),
  `supabase/.temp/seed_hml_barcos_${crypto.randomBytes(4).toString("hex")}.sql`,
);
fs.writeFileSync(tmpSqlPath, sql, "utf-8");

try {
  execSync(`npx supabase db query --linked --yes -f "${tmpSqlPath}"`, {
    stdio: "inherit",
  });
} finally {
  try {
    fs.unlinkSync(tmpSqlPath);
  } catch {
    // ignore cleanup error
  }
}

console.log("[OK] Seed HML de Barcos aplicado: 3 embarcações (Lancha, Voadeira, Chatinha KYC pending), 2 roteiros e 3 reservas.");
