/**
 * Script idempotente de criação/sincronização das 14 personas de teste
 * EXCLUSIVAMENTE em Homologação (xqujubbqcfqxkfczbidq).
 *
 * TRAVA FAIL-CLOSED OBRIGATÓRIA:
 * - Só executa se o destino for EXATAMENTE `xqujubbqcfqxkfczbidq`.
 * - Aborta imediatamente com `process.exit(1)` se detectar `bfqidoduceusbqlnrsol`
 *   ou qualquer domínio/variável de Produção.
 * - ZERO usuários/personas de teste em `supabase/migrations/`.
 *
 * REGRA PERMANENTE PARA FUTURAS CATEGORIAS:
 * Ao liberar nova vertical (Beleza, Casa & Reparos, Esportes & Bem-estar, Pets),
 * adicionar a persona correspondente aqui e em `src/lib/hmlPersonasRegistry.ts`.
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

function failClosedEnvironmentGuard() {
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

  const isUrlHml = targetUrl ? targetUrl.includes(HML_PROJECT_REF) : true;
  const isLinkedHml = linkedRef === HML_PROJECT_REF;

  if (!isUrlHml || !isLinkedHml) {
    console.error(
      `[FAIL-CLOSED] ABORTADO: destino não confirmado como Homologação (${HML_PROJECT_REF}). linkedRef=${linkedRef}`,
    );
    process.exit(1);
  }
}

import { fileURLToPath } from "node:url";

const isDirectCli =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectCli) {
  failClosedEnvironmentGuard();
}

const HML_TEST_PASSWORD =
  process.env.HML_PERSONA_PASSWORD ||
  `Hml_${crypto.randomBytes(14).toString("base64url")}!9aA`;

// Gerador & Validador Módulo 11 oficial (CPF / CNPJ) — exigido pela SEFIN Nacional (fix [E0206])
export function computeValidCpf(base9) {
  const digits = String(base9).replace(/\D/g, "").slice(0, 9).padStart(9, "0").split("").map(Number);
  const sum1 = digits.reduce((acc, d, i) => acc + d * (10 - i), 0);
  const r1 = sum1 % 11;
  const d1 = r1 < 2 ? 0 : 11 - r1;
  const withD1 = [...digits, d1];
  const sum2 = withD1.reduce((acc, d, i) => acc + d * (11 - i), 0);
  const r2 = sum2 % 11;
  const d2 = r2 < 2 ? 0 : 11 - r2;
  return [...withD1, d2].join("");
}

export function isValidCpf(raw) {
  const cpf = String(raw || "").replace(/\D/g, "");
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  return computeValidCpf(cpf.slice(0, 9)) === cpf;
}

export function computeValidCnpj(base12) {
  const digits = String(base12).replace(/\D/g, "").slice(0, 12).padStart(12, "0").split("").map(Number);
  const w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const r1 = digits.reduce((acc, d, i) => acc + d * w1[i], 0) % 11;
  const d1 = r1 < 2 ? 0 : 11 - r1;
  const withD1 = [...digits, d1];
  const w2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const r2 = withD1.reduce((acc, d, i) => acc + d * w2[i], 0) % 11;
  const d2 = r2 < 2 ? 0 : 11 - r2;
  return [...withD1, d2].join("");
}

export function isValidCnpj(raw) {
  const cnpj = String(raw || "").replace(/\D/g, "");
  if (cnpj.length !== 14 || /^(\d)\1{13}$/.test(cnpj)) return false;
  return computeValidCnpj(cnpj.slice(0, 12)) === cnpj;
}

// Personas #2 a #14 (#1 é a conta real fepasantander@gmail.com, nunca sobrescrita)
// Todos os CPFs e CNPJs abaixo passam estritamente no Módulo 11 da Receita / SEFIN Nacional
export const SEED_SPECS = [
  {
    order: 2,
    email: "hml.admin@ubt.com.br",
    nome: "Admin HML Teste",
    telefone: "12991000002",
    cpf: computeValidCpf("111222332"),
    role: "admin",
    profileRole: "admin",
    isCnpj: false,
    kind: "admin",
  },
  {
    order: 3,
    email: "hml.cliente@ubt.com.br",
    nome: "Cliente Morador HML",
    telefone: "12991000003",
    cpf: computeValidCpf("111222333"), // 11122233396 (Módulo 11 válido!)
    role: "usuario",
    profileRole: "usuario",
    isCnpj: false,
    kind: "cliente",
  },
  {
    order: 4,
    email: "estabelecimento.pizzas@ubt.com.br",
    nome: "Teste Pizzaria",
    telefone: "11953423953",
    cnpj: "32923555000100", // Módulo 11 válido
    role: "usuario",
    profileRole: "usuario",
    isCnpj: true,
    kind: "reuse_estab_pizza",
  },
  {
    order: 5,
    email: "estabelecimento.adegas@ubt.com.br",
    nome: "Teste Adega",
    telefone: "12991000005",
    cnpj: computeValidCnpj("445556660001"),
    role: "usuario",
    profileRole: "usuario",
    isCnpj: true,
    kind: "reuse_estab_adega",
  },
  {
    order: 6,
    email: "entregador.pizzas@ubt.com.br",
    nome: "Entregador Teste HML",
    telefone: "12991000006",
    cpf: computeValidCpf("111222336"),
    role: "usuario",
    profileRole: "usuario",
    isCnpj: false,
    kind: "reuse_entregador",
  },
  {
    order: 7,
    email: "diarista.teste@ubt.com.br",
    nome: "Diarista Teste HML",
    telefone: "12991000007",
    cpf: computeValidCpf("111222337"),
    role: "usuario",
    profileRole: "usuario",
    isCnpj: false,
    kind: "reuse_diarista",
  },
  {
    order: 8,
    email: "hml.mototaxi@ubt.com.br",
    nome: "Mototaxista HML Teste",
    telefone: "12991000008",
    cpf: computeValidCpf("111222338"),
    role: "usuario",
    profileRole: "usuario",
    isCnpj: false,
    kind: "mototaxi",
  },
  {
    order: 9,
    email: "hml.carro@ubt.com.br",
    nome: "Motorista Carro HML",
    telefone: "12991000009",
    cpf: computeValidCpf("111222339"),
    role: "usuario",
    profileRole: "usuario",
    isCnpj: false,
    kind: "carro",
  },
  {
    order: 10,
    email: "hml.ambulante@ubt.com.br",
    nome: "Ambulante Praia HML",
    telefone: "12991000010",
    cpf: computeValidCpf("111222340"),
    role: "usuario",
    profileRole: "usuario",
    isCnpj: false,
    kind: "ambulante",
  },
  {
    order: 11,
    email: "hml.gestor.coco@ubt.com.br",
    nome: "Gestor Côco & Cia HML",
    telefone: "12991000011",
    cnpj: computeValidCnpj("112223330001"),
    role: "usuario",
    profileRole: "usuario",
    isCnpj: true,
    kind: "gestor_coco",
  },
  {
    order: 12,
    email: "coco.coleta@ubt.com.br",
    nome: "José Coleta",
    telefone: "12991000012",
    cpf: computeValidCpf("111222342"),
    role: "usuario",
    profileRole: "usuario",
    isCnpj: false,
    kind: "reuse_coletor_coco",
  },
  {
    order: 13,
    email: "hml.arte.cultura@ubt.com.br",
    nome: "Coletivo Arte & Cultura HML",
    telefone: "12991000013",
    cpf: computeValidCpf("111222343"),
    role: "usuario",
    profileRole: "usuario",
    isCnpj: false,
    kind: "arte_cultura",
  },
  {
    order: 14,
    email: "hml.pj.sem.vinculo@ubt.com.br",
    nome: "PJ Sem Vínculo HML",
    telefone: "12991000014",
    cnpj: computeValidCnpj("998887770001"),
    role: "usuario",
    profileRole: "usuario",
    isCnpj: true,
    kind: "pj_sem_vinculo",
  },
  {
    order: 15,
    email: "hml.marinheiro@ubt.com.br",
    nome: "Marinheiro Caiçara HML",
    telefone: "12991000015",
    cpf: computeValidCpf("111222345"),
    role: "usuario",
    profileRole: "usuario",
    isCnpj: false,
    kind: "marinheiro_barcos",
  },
];

// Validação em runtime antes de emitir qualquer SQL
for (const spec of SEED_SPECS) {
  if (spec.cpf && !isValidCpf(spec.cpf)) {
    throw new Error(`[INVALID_CPF] Persona #${spec.order} (${spec.email}) tem CPF inválido: ${spec.cpf}`);
  }
  if (spec.cnpj && !isValidCnpj(spec.cnpj)) {
    throw new Error(`[INVALID_CNPJ] Persona #${spec.order} (${spec.email}) tem CNPJ inválido: ${spec.cnpj}`);
  }
}

function sqlLiteral(val) {
  if (val === null || val === undefined) return "NULL";
  return `'${String(val).replace(/'/g, "''")}'`;
}

function buildPersonaBlockSql(spec) {
  const emailLower = spec.email.toLowerCase();
  const slug = `hml-${spec.order}-${spec.kind.replace(/[^a-z0-9]/g, "")}`;
  const rawMeta = JSON.stringify({
    full_name: spec.nome,
    nome: spec.nome,
    telefone: spec.telefone,
    tipo_pessoa: spec.isCnpj ? "PJ" : "PF",
    ...(spec.cpf ? { cpf: spec.cpf } : {}),
    ...(spec.cnpj ? { cnpj: spec.cnpj } : {}),
    is_hml_persona: true,
  });

  const isReuse = spec.kind.startsWith("reuse_");

  const usuariosSql = isReuse
    ? `
  INSERT INTO public.usuarios (id, email, nome, telefone, role, status, cadastro_completo, is_teste, welcome_modal_seen_at, onboard_completed_at, cnpj, cpf, tipo_pessoa)
  VALUES (v_uid, ${sqlLiteral(emailLower)}, ${sqlLiteral(spec.nome)}, ${sqlLiteral(spec.telefone)}, ${sqlLiteral(spec.role)}, 'active', true, true, now(), now(), ${sqlLiteral(spec.cnpj || null)}, ${sqlLiteral(spec.cpf || null)}, ${sqlLiteral(spec.isCnpj ? "PJ" : "PF")})
  ON CONFLICT (id) DO UPDATE SET
    status = 'active',
    is_teste = true,
    cpf = COALESCE(EXCLUDED.cpf, public.usuarios.cpf),
    cnpj = COALESCE(EXCLUDED.cnpj, public.usuarios.cnpj),
    welcome_modal_seen_at = COALESCE(public.usuarios.welcome_modal_seen_at, now()),
    onboard_completed_at = COALESCE(public.usuarios.onboard_completed_at, now());
`
    : `
  INSERT INTO public.usuarios (id, email, nome, telefone, role, status, cadastro_completo, is_teste, welcome_modal_seen_at, onboard_completed_at, pix_key_completed_at, tipo_pessoa, cpf, cnpj, razao_social, nome_fantasia, referral_code, chave_pix, tipo_chave_pix)
  VALUES (
    v_uid,
    ${sqlLiteral(emailLower)},
    ${sqlLiteral(spec.nome)},
    ${sqlLiteral(spec.telefone)},
    ${sqlLiteral(spec.role)},
    'active',
    true,
    true,
    now(),
    now(),
    now(),
    ${sqlLiteral(spec.isCnpj ? "PJ" : "PF")},
    ${sqlLiteral(spec.cpf || null)},
    ${sqlLiteral(spec.cnpj || null)},
    ${sqlLiteral(spec.isCnpj ? spec.nome : null)},
    ${sqlLiteral(spec.isCnpj ? spec.nome : null)},
    ${sqlLiteral(slug)},
    ${sqlLiteral(emailLower)},
    'email'
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    nome = EXCLUDED.nome,
    telefone = COALESCE(public.usuarios.telefone, EXCLUDED.telefone),
    role = EXCLUDED.role,
    status = 'active',
    cadastro_completo = true,
    is_teste = true,
    tipo_pessoa = EXCLUDED.tipo_pessoa,
    welcome_modal_seen_at = COALESCE(public.usuarios.welcome_modal_seen_at, now()),
    onboard_completed_at = COALESCE(public.usuarios.onboard_completed_at, now()),
    pix_key_completed_at = COALESCE(public.usuarios.pix_key_completed_at, now()),
    cpf = EXCLUDED.cpf,
    cnpj = EXCLUDED.cnpj,
    chave_pix = COALESCE(public.usuarios.chave_pix, EXCLUDED.chave_pix),
    tipo_chave_pix = COALESCE(public.usuarios.tipo_chave_pix, EXCLUDED.tipo_chave_pix);
`;

  let verticalSql = "";

  if (spec.kind === "mototaxi") {
    verticalSql = `
  IF NOT EXISTS (SELECT 1 FROM public.prestador_mototaxi WHERE user_id = v_uid) THEN
    INSERT INTO public.prestador_mototaxi (user_id, cpf, cnh, plate, placa, brand_model, marca_modelo, cor, gender, modalidade, kyc_status, is_online, atender_somente_mulheres)
    VALUES (v_uid, ${sqlLiteral(spec.cpf)}, '04918273645', 'HML8M01', 'HML8M01', 'Honda CG 160 Start', 'Honda CG 160 Start', 'Preta', 'masculino', 'carona_entrega', 'approved', false, false);
  ELSE
    UPDATE public.prestador_mototaxi SET cpf = ${sqlLiteral(spec.cpf)}, kyc_status = 'approved' WHERE user_id = v_uid;
  END IF;
`;
  } else if (spec.kind === "carro") {
    verticalSql = `
  IF NOT EXISTS (SELECT 1 FROM public.prestador_carro WHERE user_id = v_uid) THEN
    INSERT INTO public.prestador_carro (user_id, cpf, cnh, plate, placa, brand_model, marca_modelo, cor, ano, portas, qtd_portas, ar_condicionado, gender, modalidade, vehicle_subtype, subtipo_veiculo, kyc_status, is_online, atender_somente_mulheres, possui_ear, ear_cnh)
    VALUES (v_uid, ${sqlLiteral(spec.cpf)}, '05827364519', 'HML9C02', 'HML9C02', 'Chevrolet Onix Plus', 'Chevrolet Onix Plus', 'Prata', 2023, 4, 4, true, 'masculino', 'carona_entrega', 'sedan', 'sedan', 'approved', false, false, true, true);
  ELSE
    UPDATE public.prestador_carro SET cpf = ${sqlLiteral(spec.cpf)}, kyc_status = 'approved' WHERE user_id = v_uid;
  END IF;
`;
  } else if (spec.kind === "ambulante") {
    verticalSql = `
  IF NOT EXISTS (SELECT 1 FROM public.prestador_ambulante WHERE user_id = v_uid) THEN
    INSERT INTO public.prestador_ambulante (user_id, nome_comercial, cpf, telefone, chave_pix, modalidades, praia_referencia, praia_atuacao, delivery_fee, kyc_status, is_online, aceita_entrega, aceita_retirada, taxa_entrega)
    VALUES (v_uid, 'Barraca HML Praia Grande', ${sqlLiteral(spec.cpf)}, '12991000010', 'hml.ambulante@ubt.com.br', ARRAY['beira_mar','orla'], 'Praia Grande', 'Praia Grande', 5.00, 'approved', false, true, true, 5.00);
  ELSE
    UPDATE public.prestador_ambulante SET cpf = ${sqlLiteral(spec.cpf)}, kyc_status = 'approved' WHERE user_id = v_uid;
  END IF;
`;
  } else if (spec.kind === "gestor_coco") {
    verticalSql = `
  DECLARE
    v_assoc_id uuid;
  BEGIN
    SELECT associacao_id INTO v_assoc_id
    FROM public.association_memberships
    WHERE categoria = 'coleta_seletiva' AND associacao_id IS NOT NULL
    LIMIT 1;

    IF NOT EXISTS (
      SELECT 1 FROM public.association_memberships
      WHERE user_id = v_uid AND categoria = 'coleta_seletiva'
    ) THEN
      INSERT INTO public.association_memberships (user_id, associacao_id, categoria, role, is_active)
      VALUES (v_uid, v_assoc_id, 'coleta_seletiva', 'gestao', true);
    ELSE
      UPDATE public.association_memberships
      SET role = 'gestao', is_active = true, associacao_id = COALESCE(associacao_id, v_assoc_id)
      WHERE user_id = v_uid AND categoria = 'coleta_seletiva';
    END IF;
  END;
`;
  } else if (spec.kind === "arte_cultura") {
    verticalSql = `
  IF NOT EXISTS (
    SELECT 1 FROM public.arte_cultura_organizacoes WHERE user_id = v_uid
  ) THEN
    INSERT INTO public.arte_cultura_organizacoes (
      user_id, nome_evento_ou_entidade, descricao, chave_pix_doacao, titular_pix_doacao,
      cidade, kyc_status, ativo, tipo_atuacao, segmento_cultural, declaracao_veracidade_aceita, declaracao_veracidade_em
    ) VALUES (
      v_uid, 'Coletivo Caiçara HML', 'Ações culturais e musicais em Ubatuba (conta de teste HML)',
      'hml.arte.cultura@ubt.com.br', 'Coletivo Caiçara HML',
      'Ubatuba', 'approved', true, 'coletivo', 'musica', true, now()
    );
  ELSE
    UPDATE public.arte_cultura_organizacoes
    SET kyc_status = 'approved', ativo = true
    WHERE user_id = v_uid;
  END IF;
`;
  } else if (spec.kind === "pj_sem_vinculo") {
    verticalSql = `
  DELETE FROM public.estabelecimento_memberships WHERE user_id = v_uid;
  DELETE FROM public.association_memberships WHERE user_id = v_uid;
`;
  }

  return `
-- Persona #${spec.order}: ${emailLower}
DO $$
DECLARE
  v_uid uuid;
BEGIN
  SELECT id INTO v_uid FROM auth.users WHERE lower(email) = ${sqlLiteral(emailLower)} LIMIT 1;

  IF v_uid IS NULL THEN
    v_uid := gen_random_uuid();
    INSERT INTO auth.users (
      instance_id, id, aud, role, email, encrypted_password,
      email_confirmed_at, confirmation_token, recovery_token,
      email_change_token_new, email_change,
      raw_app_meta_data, raw_user_meta_data,
      created_at, updated_at, is_sso_user, is_anonymous
    ) VALUES (
      '00000000-0000-0000-0000-000000000000',
      v_uid,
      'authenticated',
      'authenticated',
      ${sqlLiteral(emailLower)},
      extensions.crypt(${sqlLiteral(HML_TEST_PASSWORD)}, extensions.gen_salt('bf')),
      now(), '', '', '', '',
      '{"provider":"email","providers":["email"]}'::jsonb,
      ${sqlLiteral(rawMeta)}::jsonb,
      now(), now(), false, false
    );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM auth.identities WHERE user_id = v_uid AND provider = 'email'
  ) THEN
    INSERT INTO auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) VALUES (
      gen_random_uuid(),
      v_uid,
      jsonb_build_object(
        'sub', v_uid::text,
        'email', ${sqlLiteral(emailLower)},
        'email_verified', true,
        'phone_verified', false
      ),
      'email',
      v_uid::text,
      now(), now(), now()
    );
  END IF;

  ${usuariosSql}

  INSERT INTO public.profiles (id, email, name, phone, role, cpf, welcome_modal_seen_at, onboard_completed_at, pix_key_completed_at)
  VALUES (v_uid, ${sqlLiteral(emailLower)}, ${sqlLiteral(spec.nome)}, ${sqlLiteral(spec.telefone)}, ${sqlLiteral(spec.profileRole)}, ${sqlLiteral(spec.cpf || null)}, now(), now(), now())
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    name = COALESCE(NULLIF(public.profiles.name, ''), EXCLUDED.name),
    cpf = COALESCE(EXCLUDED.cpf, public.profiles.cpf),
    role = CASE WHEN ${sqlLiteral(spec.kind)} = 'admin' THEN 'admin' ELSE public.profiles.role END,
    welcome_modal_seen_at = COALESCE(public.profiles.welcome_modal_seen_at, now()),
    onboard_completed_at = COALESCE(public.profiles.onboard_completed_at, now());

  IF ${sqlLiteral(spec.cpf || null)} IS NOT NULL THEN
    UPDATE auth.users
    SET raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('cpf', ${sqlLiteral(spec.cpf || null)})
    WHERE id = v_uid;
  END IF;

  IF to_regclass('public.user_consents') IS NOT NULL THEN
    INSERT INTO public.user_consents (user_id, document_type, document_version, accepted_at)
    SELECT v_uid, dt, dv, now()
    FROM (VALUES ('terms', 'terms_v1'), ('privacy', 'privacy_v1'), ('cookies', 'cookies_v1')) AS t(dt, dv)
    WHERE NOT EXISTS (
      SELECT 1 FROM public.user_consents uc
      WHERE uc.user_id = v_uid AND uc.document_type = t.dt AND uc.document_version = t.dv
    );
  END IF;

  ${verticalSql}
END $$;
`;
}

function main() {
  const blocks = ["BEGIN;"];
  for (const spec of SEED_SPECS) {
    blocks.push(buildPersonaBlockSql(spec));
  }
  blocks.push("COMMIT;");

  const tmpSqlPath = path.resolve(
    process.cwd(),
    `supabase/.temp/seed_hml_personas_${crypto.randomBytes(4).toString("hex")}.sql`,
  );
  fs.writeFileSync(tmpSqlPath, blocks.join("\n"), "utf-8");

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

  console.log(`\n[OK] 14 personas de Homologação (${HML_PROJECT_REF}) sincronizadas com sucesso.`);
}

if (isDirectCli) {
  main();
}
