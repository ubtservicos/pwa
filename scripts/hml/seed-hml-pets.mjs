/**
 * Script idempotente de seed de demonstração da vertical PETS (v1.61.0)
 * EXCLUSIVAMENTE em Homologação (xqujubbqcfqxkfczbidq).
 *
 * TRAVA FAIL-CLOSED OBRIGATÓRIA:
 * - Só executa se o destino for EXATAMENTE `xqujubbqcfqxkfczbidq`.
 * - Aborta imediatamente com `process.exit(1)` se detectar `bfqidoduceusbqlnrsol`
 *   ou qualquer domínio de Produção.
 */

import fs from "node:fs";
import path from "node:path";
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
  v_founder_uid uuid;
  v_cliente_uid uuid;
  v_loja_uid uuid;
  v_pf_uid uuid;
  v_vet_ok_uid uuid;
  v_vet_pend_uid uuid;

  v_loja_id uuid;
  v_pf_id uuid;
  v_vet_ok_id uuid;
  v_vet_pend_id uuid;
  v_pet_id uuid;
BEGIN
  PERFORM set_config('app.pet_crmv_admin_rpc', 'true', true);

  SELECT id INTO v_founder_uid FROM auth.users WHERE lower(email) = 'fepasantander@gmail.com' LIMIT 1;
  SELECT id INTO v_cliente_uid FROM auth.users WHERE lower(email) = 'hml.cliente@ubt.com.br' LIMIT 1;
  SELECT id INTO v_loja_uid FROM auth.users WHERE lower(email) = 'estabelecimento.pizzas@ubt.com.br' LIMIT 1;
  SELECT id INTO v_pf_uid FROM auth.users WHERE lower(email) = 'hml.diarista@ubt.com.br' LIMIT 1;
  SELECT id INTO v_vet_ok_uid FROM auth.users WHERE lower(email) = 'hml.ambulante@ubt.com.br' LIMIT 1;
  SELECT id INTO v_vet_pend_uid FROM auth.users WHERE lower(email) = 'hml.mototaxi@ubt.com.br' LIMIT 1;

  v_cliente_uid := COALESCE(v_cliente_uid, v_founder_uid);
  v_loja_uid := COALESCE(v_loja_uid, v_founder_uid);
  v_pf_uid := COALESCE(v_pf_uid, v_founder_uid);
  v_vet_ok_uid := COALESCE(v_vet_ok_uid, v_founder_uid);
  v_vet_pend_uid := COALESCE(v_vet_pend_uid, v_founder_uid);

  -- 1. Casa de Ração CNPJ (opera imediatamente sem trava KYC)
  SELECT id INTO v_loja_id FROM public.prestador_pet WHERE nome_fantasia = 'Casa de Ração Caiçara Pet (HML)' LIMIT 1;
  IF v_loja_id IS NULL THEN
    INSERT INTO public.prestador_pet (
      user_id, nome_fantasia, razao_social, descricao, cidade, bairro,
      tipo_pessoa, tipo_perfil, subcategorias, cnpj, whatsapp, telefone,
      taxa_entrega, oferece_taxi_dog, taxa_taxi_dog, is_online, ativo, rating,
      kyc_status, crmv_status, is_teste
    ) VALUES (
      v_loja_uid, 'Casa de Ração Caiçara Pet (HML)', 'Caiçara Pet Alimentos Ltda',
      'Rações Super Premium, petiscos naturais e areias com entrega rápida em Ubatuba.',
      'Ubatuba', 'Itaguá', 'PJ', 'casa_racao_pj', ARRAY['casa_racao'],
      '45.123.789/0001-40', '12997001122', '12997001122',
      12.00, false, 0, true, true, 4.9, 'pending', 'not_applicable', true
    ) RETURNING id INTO v_loja_id;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.pet_catalogo_itens WHERE prestador_pet_id = v_loja_id) THEN
    INSERT INTO public.pet_catalogo_itens (prestador_pet_id, user_id, nome, categoria, especie_alvo, marca, peso_volume, preco_bruto, estoque, ativo, is_teste)
    VALUES
      (v_loja_id, v_loja_uid, 'Ração Golden Fórmula Cães Adultos Frango 15kg', 'Ração Seca', 'Cães', 'Premier', '15kg', 169.90, 25, true, true),
      (v_loja_id, v_loja_uid, 'Ração Premier Gatos Castrados Salmão 7,5kg', 'Ração Seca', 'Gatos', 'Premier', '7,5kg', 189.90, 18, true, true),
      (v_loja_id, v_loja_uid, 'Areia Higiênica Biodegradável Fina 4kg', 'Higiene & Areia', 'Gatos', 'Viva Verde', '4kg', 44.90, 40, true, true);
  END IF;

  -- 2. Profissional PF (Dog Walker / Banho & Tosa / Pet Sitter — opera imediatamente sem trava KYC)
  SELECT id INTO v_pf_id FROM public.prestador_pet WHERE nome_fantasia = 'Patas & Praias · Banho & Dog Walker (HML)' LIMIT 1;
  IF v_pf_id IS NULL THEN
    INSERT INTO public.prestador_pet (
      user_id, nome_fantasia, descricao, cidade, bairro,
      tipo_pessoa, tipo_perfil, subcategorias, cpf, whatsapp, telefone,
      taxa_entrega, oferece_taxi_dog, taxa_taxi_dog, atende_domicilio, is_online, ativo, rating,
      kyc_status, crmv_status, is_teste
    ) VALUES (
      v_pf_uid, 'Patas & Praias · Banho & Dog Walker (HML)',
      'Banho & Tosa carinhoso, passeios na orla e Pet Sitter em domicílio.',
      'Ubatuba', 'Praia Grande', 'PF', 'servico_pf', ARRAY['banho_tosa', 'dog_walker', 'pet_sitter'],
      '39053344705', '12997003344', '12997003344',
      0, true, 25.00, true, true, true, 4.95, 'pending', 'not_applicable', true
    ) RETURNING id INTO v_pf_id;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.pet_servicos_catalogo WHERE prestador_pet_id = v_pf_id) THEN
    INSERT INTO public.pet_servicos_catalogo (prestador_pet_id, user_id, subcategoria, nome, descricao, duracao_minutos, preco_porte_p, preco_porte_m, preco_porte_g, preco_porte_gg, adicionais, atende_domicilio, atende_unidade, ativo, is_teste)
    VALUES
      (v_pf_id, v_pf_uid, 'banho_tosa', 'Banho & Tosa Completa', 'Banho hipoalergênico, hidratação, corte de unhas e tosa higiênica.', 90, 75.00, 95.00, 125.00, 160.00, '[{"id":"hidratacao","nome":"Hidratação de Pelos","preco":25},{"id":"tosa-tesoura","nome":"Tosa na Tesoura","preco":35}]'::jsonb, false, true, true, true),
      (v_pf_id, v_pf_uid, 'dog_walker', 'Passeio Dog Walker (60 min)', 'Passeio individual ou em dupla com envio de fotos em tempo real.', 60, 45.00, 50.00, 60.00, 70.00, '[]'::jsonb, true, false, true, true);
  END IF;

  -- 3. Veterinário APROVADO (crmv_status = 'approved' — visível com selo CRMV Verificado ✓)
  SELECT id INTO v_vet_ok_id FROM public.prestador_pet WHERE nome_fantasia = 'Dra. Camila Mendes · Vet Ubatuba (HML)' LIMIT 1;
  IF v_vet_ok_id IS NULL THEN
    INSERT INTO public.prestador_pet (
      user_id, nome_fantasia, descricao, cidade, bairro,
      tipo_pessoa, tipo_perfil, subcategorias, cpf, whatsapp, telefone,
      atende_domicilio, aceita_emergencia, is_online, ativo, rating,
      kyc_status, crmv_numero, crmv_uf, crmv_status, crmv_doc_url, crmv_selfie_url, crmv_reviewed_at, is_teste
    ) VALUES (
      v_vet_ok_uid, 'Dra. Camila Mendes · Vet Ubatuba (HML)',
      'Clínica geral, vacinação importada V10/Antirrábica e atendimento de plantão domiciliar.',
      'Ubatuba', 'Centro', 'PF', 'veterinario', ARRAY['veterinario'],
      '52998224725', '12997005566', '12997005566',
      true, true, true, true, 5.0,
      'approved', '48291', 'SP', 'approved',
      'https://xqujubbqcfqxkfczbidq.supabase.co/storage/v1/object/public/kyc-documents/hml-sample-crmv.jpg',
      'https://xqujubbqcfqxkfczbidq.supabase.co/storage/v1/object/public/kyc-documents/hml-sample-selfie.jpg',
      now(), true
    ) RETURNING id INTO v_vet_ok_id;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.pet_servicos_catalogo WHERE prestador_pet_id = v_vet_ok_id) THEN
    INSERT INTO public.pet_servicos_catalogo (prestador_pet_id, user_id, subcategoria, nome, descricao, duracao_minutos, preco_porte_p, preco_porte_m, preco_porte_g, preco_porte_gg, adicionais, atende_domicilio, atende_unidade, ativo, is_teste)
    VALUES
      (v_vet_ok_id, v_vet_ok_uid, 'veterinario', 'Consulta Veterinária Clínica', 'Avaliação completa, ausculta, receita digital e orientação preventiva.', 45, 140.00, 140.00, 150.00, 160.00, '[{"id":"vacina-v10","nome":"Vacina V10 Importada","preco":95},{"id":"antirrabica","nome":"Vacina Antirrábica","preco":65}]'::jsonb, true, true, true, true);
  END IF;

  -- 4. Veterinário PENDENTE (crmv_status = 'pending' — BLOQUEADO na vitrine, aparece em /admin/pets/kyc)
  SELECT id INTO v_vet_pend_id FROM public.prestador_pet WHERE nome_fantasia = 'Dr. Marcos Silva · Vet Pendente CRMV (HML)' LIMIT 1;
  IF v_vet_pend_id IS NULL THEN
    INSERT INTO public.prestador_pet (
      user_id, nome_fantasia, descricao, cidade, bairro,
      tipo_pessoa, tipo_perfil, subcategorias, cpf, whatsapp, telefone,
      atende_domicilio, aceita_emergencia, is_online, ativo, rating,
      kyc_status, crmv_numero, crmv_uf, crmv_status, crmv_doc_url, crmv_selfie_url, is_teste
    ) VALUES (
      v_vet_pend_uid, 'Dr. Marcos Silva · Vet Pendente CRMV (HML)',
      'Médico Veterinário aguardando conferência documental do CRMV pela UBT.',
      'Ubatuba', 'Perequê-Açu', 'PF', 'veterinario', ARRAY['veterinario'],
      '11144477735', '12997007788', '12997007788',
      true, false, true, true, 5.0,
      'pending', '55109', 'SP', 'pending',
      'https://xqujubbqcfqxkfczbidq.supabase.co/storage/v1/object/public/kyc-documents/hml-pending-crmv.jpg',
      'https://xqujubbqcfqxkfczbidq.supabase.co/storage/v1/object/public/kyc-documents/hml-pending-selfie.jpg',
      true
    ) RETURNING id INTO v_vet_pend_id;
  END IF;

  -- 5. Pet na Carteirinha Digital do cliente HML + Vacina
  SELECT id INTO v_pet_id FROM public.pet_perfis WHERE user_id = v_cliente_uid AND nome = 'Thor (HML)' LIMIT 1;
  IF v_pet_id IS NULL THEN
    INSERT INTO public.pet_perfis (user_id, nome, especie, raca, porte, peso_kg, idade_anos, castrado, sociavel_com_outros_pets, sociavel_com_pessoas, alergias_medicacoes, is_teste)
    VALUES (v_cliente_uid, 'Thor (HML)', 'cachorro', 'Golden Retriever', 'G', 31.5, 3, true, true, true, 'Nenhuma alergia conhecida', true)
    RETURNING id INTO v_pet_id;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.pet_vacinas_historico WHERE pet_id = v_pet_id) THEN
    INSERT INTO public.pet_vacinas_historico (pet_id, user_id, nome_vacina, data_aplicacao, proxima_dose, clinica_ou_vet)
    VALUES (v_pet_id, v_cliente_uid, 'Vacina V10 Importada', current_date - interval '90 days', current_date + interval '275 days', 'Dra. Camila Mendes');
  END IF;

  -- 6. Comunidade Gratuita (1 Adoção + 1 Pet Perdido — R$ 0)
  IF NOT EXISTS (SELECT 1 FROM public.pet_comunidade_posts WHERE titulo = 'Filhote Caramelo para Adoção Responsável (HML)') THEN
    INSERT INTO public.pet_comunidade_posts (user_id, tipo, titulo, descricao, especie, porte, bairro_ou_praia, whatsapp_contato, nome_contato, is_ong_ou_protetor, nome_ong, status, is_teste)
    VALUES (v_cliente_uid, 'adocao', 'Filhote Caramelo para Adoção Responsável (HML)', 'Macho de 4 meses, vacinado e vermifugado, super dócil esperando uma família em Ubatuba. Adoção 100% gratuita.', 'cachorro', 'M', 'Centro', '12997009900', 'Protetores de Ubatuba', true, 'ONG Patinhas Caiçaras', 'ativo', true);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.pet_comunidade_posts WHERE titulo = 'Gata Mel Perdida no Itaguá (HML)') THEN
    INSERT INTO public.pet_comunidade_posts (user_id, tipo, titulo, descricao, especie, porte, bairro_ou_praia, whatsapp_contato, nome_contato, is_ong_ou_protetor, status, is_teste)
    VALUES (v_cliente_uid, 'perdido', 'Gata Mel Perdida no Itaguá (HML)', 'Gata tricolor com coleira azul vista perto da orla do Itaguá ontem à tarde. Qualquer notícia chamar no WhatsApp.', 'gato', 'P', 'Itaguá', '12997009911', 'Cliente HML', false, 'ativo', true);
  END IF;
END $$;
COMMIT;
`;

const tmpFile = path.resolve(process.cwd(), "tmp_seed_hml_pets.sql");
fs.writeFileSync(tmpFile, sql, "utf-8");
try {
  const out = execSync(
    `npx supabase db query --remote=${HML_PROJECT_REF} --yes --file "${tmpFile}"`,
    { encoding: "utf-8", stdio: ["pipe", "pipe", "pipe"] },
  );
  console.log(out);
  console.log("SEED_HML_PETS_OK");
} finally {
  if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
}
