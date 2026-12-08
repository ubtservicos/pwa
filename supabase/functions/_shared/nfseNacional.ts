import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import forge from "https://esm.sh/node-forge@1.3.1";

/**
 * Módulo Compartilhado NFS-e Padrão Nacional (v1.00) — EXCLUSIVO HOMOLOGAÇÃO (Produção Restrita)
 *
 * SEGURANÇA:
 * - Trava dura de ambiente: recusa qualquer operação se NFSE_AMBIENTE ou nfse_config_fiscal.ambiente !== 'homologacao'.
 * - Certificado A1 lido EXCLUSIVAMENTE em memória a partir de Secrets NFSE_CERT_PFX_B64 e NFSE_CERT_PASSWORD.
 * - NUNCA loga senha, base64 do .pfx ou chave privada PEM.
 */

export const NFSE_LOCKED_AMBIENTE = "homologacao" as const;
export const NFSE_TP_AMB_HOMOLOGACAO = 2 as const;
export const SEFIN_PRODUCAO_RESTRITA_BASE =
  "https://sefin.producaorestrita.nfse.gov.br/SefinNacional";
export const ADN_PRODUCAO_RESTRITA_BASE =
  "https://adn.producaorestrita.nfse.gov.br";

const SUPERADMIN_EMAILS = new Set([
  "ubt.servicos@gmail.com",
  "admin@ubt.app",
  "fepasantander@gmail.com",
]);

export class NfseHttpError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") || "*";
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

export function jsonResponse(
  req: Request,
  status: number,
  body: Record<string, unknown>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), "Content-Type": "application/json" },
  });
}

export function getAdminSupabaseClient(): SupabaseClient {
  const supabaseUrl = Deno.env.get("SUPABASE_URL")?.trim() ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() ?? "";
  if (!supabaseUrl || !serviceRoleKey) {
    throw new NfseHttpError(
      500,
      "server_configuration_error",
      "Variáveis SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY ausentes.",
    );
  }
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export interface AuthCallerResult {
  isServiceRole: boolean;
  userId: string | null;
  email: string | null;
}

/**
 * RBAC estrito: permite APENAS global_role = 'super_admin' (ou e-mail Super Admin) ou service_role.
 */
export async function requireSuperAdminOrServiceRole(
  req: Request,
  supabaseAdmin: SupabaseClient,
): Promise<AuthCallerResult> {
  const authorization = req.headers.get("authorization") || "";
  const jwt = authorization.replace(/^Bearer\s+/i, "").trim();
  if (!jwt) {
    throw new NfseHttpError(401, "missing_authorization", "Autenticação obrigatória.");
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")?.trim() ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() ?? "";
  if (serviceRoleKey && jwt === serviceRoleKey) {
    return { isServiceRole: true, userId: null, email: "service_role" };
  }

  // Suporte seguro a chamadas server-to-server com legacy service_role JWT validado criptograficamente pelo GoTrue
  if (supabaseUrl && (jwt.startsWith("sb_secret_") || jwt.split(".").length === 3)) {
    let looksLikeServiceRole = jwt.startsWith("sb_secret_");
    if (!looksLikeServiceRole) {
      try {
        const payloadPart = jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
        const parsed = JSON.parse(atob(payloadPart));
        looksLikeServiceRole = parsed?.role === "service_role";
      } catch {
        looksLikeServiceRole = false;
      }
    }
    if (looksLikeServiceRole) {
      try {
        const verifyRes = await fetch(`${supabaseUrl}/auth/v1/admin/users?per_page=1`, {
          method: "GET",
          headers: { Authorization: `Bearer ${jwt}`, apikey: jwt },
        });
        if (verifyRes.ok) {
          return { isServiceRole: true, userId: null, email: "service_role" };
        }
      } catch {
        // segue para validação padrão de usuário
      }
    }
  }

  const { data: callerAuth, error: callerErr } = await supabaseAdmin.auth.getUser(jwt);
  if (callerErr || !callerAuth?.user) {
    throw new NfseHttpError(401, "invalid_session", "Sessão expirada ou inválida.");
  }

  const caller = callerAuth.user;
  const callerEmail = String(caller.email || "").trim().toLowerCase();

  if (SUPERADMIN_EMAILS.has(callerEmail)) {
    return { isServiceRole: false, userId: caller.id, email: callerEmail };
  }

  const [{ data: userRow }, { data: profileRow }] = await Promise.all([
    supabaseAdmin.from("usuarios").select("role").eq("id", caller.id).maybeSingle(),
    supabaseAdmin.from("profiles").select("role").eq("id", caller.id).maybeSingle(),
  ]);

  const role = String(userRow?.role || profileRow?.role || "").trim().toLowerCase();
  if (role === "super_admin" || role === "superadmin") {
    return { isServiceRole: false, userId: caller.id, email: callerEmail };
  }

  throw new NfseHttpError(
    403,
    "super_admin_required",
    "Acesso restrito exclusivamente a Super Admin ou serviço interno.",
  );
}

/**
 * Trava dura de ambiente na v1.37.0: recusa qualquer operação fora de 'homologacao'.
 */
export function assertHomologacaoAmbiente(configAmbiente?: string | null): void {
  const envAmb = (Deno.env.get("NFSE_AMBIENTE")?.trim() || "homologacao").toLowerCase();
  const cfgAmb = String(configAmbiente ?? "homologacao").trim().toLowerCase();
  if (envAmb !== NFSE_LOCKED_AMBIENTE || cfgAmb !== NFSE_LOCKED_AMBIENTE) {
    throw new NfseHttpError(
      403,
      "production_locked_in_v1370",
      "Emissão em produção bloqueada na v1.37.0. Ambiente restrito à Produção Restrita (tpAmb = 2).",
    );
  }
}

export function onlyDigits(value: string | number | null | undefined): string {
  return String(value ?? "").replace(/\D/g, "");
}

export function round2(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export function escapeXml(raw: string): string {
  return String(raw)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export type CertAlertLevel =
  | "ok"
  | "warning_30d"
  | "warning_15d"
  | "critical_7d"
  | "expired";

export interface LoadedCertificateA1 {
  configured: true;
  certPem: string;
  keyPem: string;
  leafCertDerB64: string;
  privateKeyObj: forge.pki.rsa.PrivateKey;
  subject: string;
  cnpj: string | null;
  notBefore: string;
  notAfter: string;
  daysRemaining: number;
  alertLevel: CertAlertLevel;
}

export interface UnconfiguredCertificateA1 {
  configured: false;
  ambiente: "homologacao";
  missingSecrets: string[];
}

export function classifyCertExpiry(
  notAfter: Date,
  now: Date = new Date(),
): { daysRemaining: number; alertLevel: CertAlertLevel } {
  const diffMs = notAfter.getTime() - now.getTime();
  const daysRemaining = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (diffMs <= 0 || daysRemaining <= 0) {
    return { daysRemaining: Math.min(0, daysRemaining), alertLevel: "expired" };
  }
  if (daysRemaining <= 7) {
    return { daysRemaining, alertLevel: "critical_7d" };
  }
  if (daysRemaining <= 15) {
    return { daysRemaining, alertLevel: "warning_15d" };
  }
  if (daysRemaining <= 30) {
    return { daysRemaining, alertLevel: "warning_30d" };
  }
  return { daysRemaining, alertLevel: "ok" };
}

function extractCnpjFromCert(cert: forge.pki.Certificate): string | null {
  // 1) Padrão ICP-Brasil CN: "RAZAO SOCIAL:68394558000132"
  const cnAttr = cert.subject.getField("CN");
  if (cnAttr?.value) {
    const cnMatch = String(cnAttr.value).match(/(\d{14})/);
    if (cnMatch) return cnMatch[1];
  }
  // 2) SubjectAltName / serialNumber fallback
  for (const attr of cert.subject.attributes || []) {
    const m = String(attr.value || "").match(/(\d{14})/);
    if (m) return m[1];
  }
  return null;
}

/**
 * Carrega Certificado A1 exclusivamente em memória via Secrets NFSE_CERT_PFX_B64 + NFSE_CERT_PASSWORD.
 * Nunca loga a senha ou a chave privada.
 */
export function loadCertificateA1FromEnv():
  | LoadedCertificateA1
  | UnconfiguredCertificateA1 {
  const pfxB64 = Deno.env.get("NFSE_CERT_PFX_B64")?.trim() ?? "";
  const password = Deno.env.get("NFSE_CERT_PASSWORD") ?? "";

  const missingSecrets: string[] = [];
  if (!pfxB64) missingSecrets.push("NFSE_CERT_PFX_B64");
  if (!password) missingSecrets.push("NFSE_CERT_PASSWORD");

  if (missingSecrets.length > 0) {
    return {
      configured: false,
      ambiente: "homologacao",
      missingSecrets,
    };
  }

  try {
    const cleanedB64 = pfxB64.replace(/\s+/g, "");
    const pfxDer = forge.util.decode64(cleanedB64);
    const pfxAsn1 = forge.asn1.fromDer(pfxDer);
    const p12 = forge.pkcs12.pkcs12FromAsn1(pfxAsn1, false, password);

    const keyBags = p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[
      forge.pki.oids.pkcs8ShroudedKeyBag
    ] || [];
    const plainKeyBags =
      p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] || [];
    const selectedKeyBag = keyBags[0] || plainKeyBags[0];

    const certBags =
      p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || [];

    if (!selectedKeyBag?.key || certBags.length === 0) {
      throw new NfseHttpError(
        400,
        "invalid_certificate_structure",
        "Certificado A1 não contém par chave privada + certificado X.509.",
      );
    }

    const certs = certBags
      .map((b) => b.cert)
      .filter((c): c is forge.pki.Certificate => Boolean(c));

    // Identificar o certificado folha (correspondente à chave privada ou primeiro não-CA)
    const leafCert =
      certs.find((c) => {
        const bc = c.getExtension("basicConstraints") as { cA?: boolean } | null;
        return !bc?.cA;
      }) || certs[0];

    const orderedCerts = [leafCert, ...certs.filter((c) => c !== leafCert)];
    const certPem = orderedCerts.map((c) => forge.pki.certificateToPem(c)).join("\n");
    const keyPem = forge.pki.privateKeyToPem(selectedKeyBag.key);
    const leafAsn1 = forge.pki.certificateToAsn1(leafCert);
    const leafDerBytes = forge.asn1.toDer(leafAsn1).getBytes();
    const leafCertDerB64 = forge.util.encode64(leafDerBytes);

    const cn = String(leafCert.subject.getField("CN")?.value || "").trim();
    const org = String(leafCert.subject.getField("O")?.value || "").trim();
    const subject = [cn, org].filter(Boolean).join(" · ") || "Certificado A1 ICP-Brasil";
    const cnpj = extractCnpjFromCert(leafCert);
    const notBefore = leafCert.validity.notBefore.toISOString();
    const notAfter = leafCert.validity.notAfter.toISOString();
    const { daysRemaining, alertLevel } = classifyCertExpiry(leafCert.validity.notAfter);

    return {
      configured: true,
      certPem,
      keyPem,
      leafCertDerB64,
      privateKeyObj: selectedKeyBag.key as forge.pki.rsa.PrivateKey,
      subject,
      cnpj,
      notBefore,
      notAfter,
      daysRemaining,
      alertLevel,
    };
  } catch (err) {
    if (err instanceof NfseHttpError) throw err;
    throw new NfseHttpError(
      400,
      "invalid_certificate_or_password",
      "Falha ao abrir o Certificado A1 (verifique NFSE_CERT_PFX_B64 e NFSE_CERT_PASSWORD).",
    );
  }
}

/**
 * Cria cliente HTTP mTLS no Deno Edge Runtime (compatível com Deno 2 `{ cert, key }` e fallback `{ certChain, privateKey }`).
 */
export function createMtlsHttpClient(certPem: string, keyPem: string): Deno.HttpClient {
  const createFn = (Deno as unknown as {
    createHttpClient?: (opts: Record<string, unknown>) => Deno.HttpClient;
  }).createHttpClient;

  if (typeof createFn !== "function") {
    throw new NfseHttpError(
      500,
      "mtls_runtime_unsupported",
      "Deno.createHttpClient indisponível neste Edge Runtime.",
    );
  }

  try {
    return createFn({ cert: certPem, key: keyPem });
  } catch {
    return createFn({ certChain: certPem, privateKey: keyPem });
  }
}

export interface CalculateNfseBaseResult {
  exempt: boolean;
  reason?: "skipped_exempt";
  categoriaNormalizada: string;
  valorTransacaoBruta: number;
  valorFreteRetido: number;
  taxaIntermediacaoPct: number;
  valorServicoNfse: number;
}

export function calculateNfseBase(input: {
  categoria: string;
  categoriasIsentas?: string[];
  valorTransacaoBruta?: number;
  valorFreteRetido?: number;
  taxaIntermediacaoPct: number;
  valorServicoNfseOverride?: number | null;
}): CalculateNfseBaseResult {
  const categoriaNormalizada = String(input.categoria || "")
    .trim()
    .toLowerCase()
    .replace(/-/g, "_");

  const isentas = new Set(
    (input.categoriasIsentas && input.categoriasIsentas.length > 0
      ? input.categoriasIsentas
      : ["arte_cultura"]
    ).map((c) => String(c).trim().toLowerCase().replace(/-/g, "_")),
  );
  isentas.add("arte_cultura");

  const valorTransacaoBruta = Math.max(0, round2(Number(input.valorTransacaoBruta ?? 0)));
  const valorFreteRetido = Math.max(0, round2(Number(input.valorFreteRetido ?? 0)));
  const taxaIntermediacaoPct = Math.max(0, round2(Number(input.taxaIntermediacaoPct ?? 0)));

  if (isentas.has(categoriaNormalizada) || taxaIntermediacaoPct <= 0) {
    return {
      exempt: true,
      reason: "skipped_exempt",
      categoriaNormalizada,
      valorTransacaoBruta,
      valorFreteRetido,
      taxaIntermediacaoPct: 0,
      valorServicoNfse: 0,
    };
  }

  const hasOverride =
    input.valorServicoNfseOverride !== undefined &&
    input.valorServicoNfseOverride !== null &&
    Number.isFinite(Number(input.valorServicoNfseOverride));

  const valorServicoNfse = hasOverride
    ? round2(Number(input.valorServicoNfseOverride))
    : round2((valorTransacaoBruta * taxaIntermediacaoPct) / 100);

  if (!Number.isFinite(valorServicoNfse) || valorServicoNfse <= 0) {
    return {
      exempt: true,
      reason: "skipped_exempt",
      categoriaNormalizada,
      valorTransacaoBruta,
      valorFreteRetido,
      taxaIntermediacaoPct,
      valorServicoNfse: 0,
    };
  }

  return {
    exempt: false,
    categoriaNormalizada,
    valorTransacaoBruta,
    valorFreteRetido,
    taxaIntermediacaoPct,
    valorServicoNfse,
  };
}

export function buildDpsId(input: {
  codigoMunicipioIbge: string;
  cnpjEmitente: string;
  serieDps: string | number;
  numeroDps: number | string;
}): string {
  const cLocEmi = onlyDigits(input.codigoMunicipioIbge).padStart(7, "0").slice(-7);
  const cnpj = onlyDigits(input.cnpjEmitente).padStart(14, "0").slice(-14);
  const serie = onlyDigits(input.serieDps).padStart(5, "0").slice(-5);
  const nDps = onlyDigits(input.numeroDps).padStart(15, "0").slice(-15);
  const dpsId = `DPS${cLocEmi}2${cnpj}${serie}${nDps}`;
  if (dpsId.length !== 45 || !/^DPS\d{42}$/.test(dpsId)) {
    throw new NfseHttpError(400, "invalid_dps_id", `DPS ID inválido (${dpsId.length} chars).`);
  }
  return dpsId;
}

export function formatSefinDateTimeBr(date: Date = new Date()): {
  dhEmi: string;
  dCompet: string;
} {
  const br = new Date(date.getTime() - 3 * 60 * 60 * 1000);
  const yyyy = br.getUTCFullYear();
  const mm = String(br.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(br.getUTCDate()).padStart(2, "0");
  const hh = String(br.getUTCHours()).padStart(2, "0");
  const mi = String(br.getUTCMinutes()).padStart(2, "0");
  const ss = String(br.getUTCSeconds()).padStart(2, "0");
  return {
    dhEmi: `${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}-03:00`,
    dCompet: `${yyyy}-${mm}-${dd}`,
  };
}

/**
 * Monta XML DPS v1.00 e retorna também o bloco canônico `<infDPS xmlns="..." Id="...">...</infDPS>` para XML-DSig C14N.
 */
export function buildDpsXmlForSigning(input: {
  ambiente: string;
  emitenteCnpj: string;
  emitenteInscricaoMunicipal?: string | null;
  codigoMunicipioIbge: string;
  serieDps: string | number;
  numeroDps: number | string;
  tomadorTipo: "cpf" | "cnpj";
  tomadorDocumento: string;
  tomadorNome: string;
  tomadorEmail?: string | null;
  codigoTributacaoNacional: string;
  codigoNbs: string;
  descricaoServico: string;
  valorServicoNfse: number;
  aliquotaSimplesNacional: number;
}): {
  dpsId: string;
  infDpsInner: string;
  canonicalInfDps: string;
} {
  assertHomologacaoAmbiente(input.ambiente);

  const cnpjEmit = onlyDigits(input.emitenteCnpj);
  const cLocEmi = onlyDigits(input.codigoMunicipioIbge).padStart(7, "0").slice(-7);
  const serieClean = String(parseInt(onlyDigits(input.serieDps) || "900", 10));
  const numeroClean = String(parseInt(onlyDigits(input.numeroDps) || "1", 10));
  const dpsId = buildDpsId({
    codigoMunicipioIbge: cLocEmi,
    cnpjEmitente: cnpjEmit,
    serieDps: serieClean,
    numeroDps: numeroClean,
  });

  const tomDoc = onlyDigits(input.tomadorDocumento);
  if (input.tomadorTipo === "cpf" && tomDoc.length !== 11) {
    throw new NfseHttpError(400, "invalid_tomador_cpf", "CPF do tomador deve conter 11 dígitos.");
  }
  if (input.tomadorTipo === "cnpj" && tomDoc.length !== 14) {
    throw new NfseHttpError(400, "invalid_tomador_cnpj", "CNPJ do tomador deve conter 14 dígitos.");
  }

  const vServ = round2(input.valorServicoNfse);
  const cTribNac = onlyDigits(input.codigoTributacaoNacional).padStart(6, "0").slice(-6);
  const cNBS = onlyDigits(input.codigoNbs).padStart(9, "0").slice(-9);
  const aliquotaSn = Math.max(0, round2(Number(input.aliquotaSimplesNacional ?? 15.5)));

  const { dhEmi, dCompet } = formatSefinDateTimeBr();
  const imTag = input.emitenteInscricaoMunicipal
    ? `<IM>${escapeXml(String(input.emitenteInscricaoMunicipal).trim())}</IM>`
    : "";
  const tomDocTag =
    input.tomadorTipo === "cnpj" ? `<CNPJ>${tomDoc}</CNPJ>` : `<CPF>${tomDoc}</CPF>`;
  const tomEmailTag = input.tomadorEmail
    ? `<email>${escapeXml(String(input.tomadorEmail).trim())}</email>`
    : "";

  const infDpsInner =
    `<tpAmb>${NFSE_TP_AMB_HOMOLOGACAO}</tpAmb>` +
    `<dhEmi>${dhEmi}</dhEmi>` +
    `<verAplic>UBT_NFSE_1.37.0</verAplic>` +
    `<serie>${serieClean}</serie>` +
    `<nDPS>${numeroClean}</nDPS>` +
    `<dCompet>${dCompet}</dCompet>` +
    `<tpEmit>1</tpEmit>` +
    `<cLocEmi>${cLocEmi}</cLocEmi>` +
    `<prest>` +
    `<CNPJ>${cnpjEmit}</CNPJ>` +
    imTag +
    `<regTrib><opSimpNac>3</opSimpNac><regEspTrib>0</regEspTrib></regTrib>` +
    `</prest>` +
    `<toma>` +
    tomDocTag +
    `<xNome>${escapeXml(String(input.tomadorNome || "").trim().slice(0, 150))}</xNome>` +
    tomEmailTag +
    `</toma>` +
    `<serv>` +
    `<locPrest><cLocPrestacao>${cLocEmi}</cLocPrestacao></locPrest>` +
    `<cServ>` +
    `<cTribNac>${cTribNac}</cTribNac>` +
    `<xDescServ>${escapeXml(String(input.descricaoServico || "").trim().slice(0, 2000))}</xDescServ>` +
    `<cNBS>${cNBS}</cNBS>` +
    `</cServ>` +
    `</serv>` +
    `<valores>` +
    `<vServPrest><vServ>${vServ.toFixed(2)}</vServ></vServPrest>` +
    `<trib>` +
    `<tribMun><tribISSQN>1</tribISSQN><tpRetISSQN>1</tpRetISSQN></tribMun>` +
    `<totTrib><pTotTribSN>${aliquotaSn.toFixed(2)}</pTotTribSN></totTrib>` +
    `</trib>` +
    `</valores>`;

  // Inclusive C14N 1.0: namespace herdado primeiro, atributos ordenados lexicograficamente
  const canonicalInfDps = `<infDPS xmlns="http://www.sped.fazenda.gov.br/nfse" Id="${dpsId}">${infDpsInner}</infDPS>`;
  return { dpsId, infDpsInner, canonicalInfDps };
}

/**
 * Monta XML do Pedido de Registro de Evento de Cancelamento (e101101) — Padrão Nacional NFS-e v1.00.
 */
export function buildCancelEventXmlForSigning(input: {
  ambiente: string;
  chaveAcesso: string;
  cnpjAutor: string;
  motivo: string;
  codigoMotivo?: "1" | "2" | "9";
  sequenciaEvento?: number;
}): {
  eventId: string;
  infPedRegInner: string;
  canonicalInfPedReg: string;
} {
  assertHomologacaoAmbiente(input.ambiente);
  const chNFSe = onlyDigits(input.chaveAcesso);
  if (chNFSe.length < 44) {
    throw new NfseHttpError(400, "invalid_chave_acesso", "Chave de acesso NFS-e inválida.");
  }
  const cnpjAutor = onlyDigits(input.cnpjAutor).padStart(14, "0").slice(-14);
  const seq = String(input.sequenciaEvento ?? 1).padStart(3, "0");
  const eventId = `PRE${chNFSe}101101${seq}`;
  const { dhEmi } = formatSefinDateTimeBr();
  const cMotivo = input.codigoMotivo || "2";
  const xMotivo = escapeXml(String(input.motivo || "").trim().slice(0, 255));

  const infPedRegInner =
    `<tpAmb>${NFSE_TP_AMB_HOMOLOGACAO}</tpAmb>` +
    `<verAplic>UBT_NFSE_1.37.0</verAplic>` +
    `<dhEvento>${dhEmi}</dhEvento>` +
    `<CNPJAutor>${cnpjAutor}</CNPJAutor>` +
    `<chNFSe>${chNFSe}</chNFSe>` +
    `<nPedRegEvento>${parseInt(seq, 10)}</nPedRegEvento>` +
    `<e101101>` +
    `<xDesc>Cancelamento de NFS-e</xDesc>` +
    `<cMotivo>${cMotivo}</cMotivo>` +
    `<xMotivo>${xMotivo}</xMotivo>` +
    `</e101101>`;

  const canonicalInfPedReg = `<infPedReg xmlns="http://www.sped.fazenda.gov.br/nfse" Id="${eventId}">${infPedRegInner}</infPedReg>`;
  return { eventId, infPedRegInner, canonicalInfPedReg };
}

/**
 * Assinatura XML-DSig Enveloped + Inclusive C14N (Padrão Nacional NFS-e / SPED: SHA-1 + RSA-SHA1).
 */
export function buildXmlDsigSignatureBlock(
  referenceId: string,
  canonicalTargetElement: string,
  cert: LoadedCertificateA1,
): string {
  // 1) DigestValue = Base64(SHA1(UTF-8(canonicalTargetElement)))
  const digestMd = forge.md.sha1.create();
  digestMd.update(canonicalTargetElement, "utf8");
  const digestValueB64 = forge.util.encode64(digestMd.digest().getBytes());

  // 2) SignedInfo em forma canônica Inclusive C14N 1.0 (tags expandidas, namespace herdado)
  const signedInfoInner =
    `<CanonicalizationMethod Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"></CanonicalizationMethod>` +
    `<SignatureMethod Algorithm="http://www.w3.org/2000/09/xmldsig#rsa-sha1"></SignatureMethod>` +
    `<Reference URI="#${referenceId}">` +
    `<Transforms>` +
    `<Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"></Transform>` +
    `<Transform Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"></Transform>` +
    `</Transforms>` +
    `<DigestMethod Algorithm="http://www.w3.org/2000/09/xmldsig#sha1"></DigestMethod>` +
    `<DigestValue>${digestValueB64}</DigestValue>` +
    `</Reference>`;

  const canonicalSignedInfo = `<SignedInfo xmlns="http://www.w3.org/2000/09/xmldsig#">${signedInfoInner}</SignedInfo>`;

  // 3) SignatureValue = Base64(RSA-SHA1(UTF-8(canonicalSignedInfo)))
  const sigMd = forge.md.sha1.create();
  sigMd.update(canonicalSignedInfo, "utf8");
  const rawSignature = cert.privateKeyObj.sign(sigMd);
  const signatureValueB64 = forge.util.encode64(rawSignature);

  return (
    `<Signature xmlns="http://www.w3.org/2000/09/xmldsig#">` +
    `<SignedInfo>${signedInfoInner}</SignedInfo>` +
    `<SignatureValue>${signatureValueB64}</SignatureValue>` +
    `<KeyInfo><X509Data><X509Certificate>${cert.leafCertDerB64}</X509Certificate></X509Data></KeyInfo>` +
    `</Signature>`
  );
}

export function signDpsXml(
  dps: { dpsId: string; infDpsInner: string; canonicalInfDps: string },
  cert: LoadedCertificateA1,
): string {
  const sigBlock = buildXmlDsigSignatureBlock(dps.dpsId, dps.canonicalInfDps, cert);
  return (
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.00">` +
    `<infDPS Id="${dps.dpsId}">${dps.infDpsInner}</infDPS>` +
    sigBlock +
    `</DPS>`
  );
}

export function signCancelEventXml(
  evt: { eventId: string; infPedRegInner: string; canonicalInfPedReg: string },
  cert: LoadedCertificateA1,
): string {
  const sigBlock = buildXmlDsigSignatureBlock(evt.eventId, evt.canonicalInfPedReg, cert);
  return (
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<pedRegEvento xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.00">` +
    `<infPedReg Id="${evt.eventId}">${evt.infPedRegInner}</infPedReg>` +
    sigBlock +
    `</pedRegEvento>`
  );
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64.replace(/\s+/g, ""));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export async function gzipStringToBase64(xml: string): Promise<string> {
  const inputBytes = new TextEncoder().encode(xml);
  const cs = new CompressionStream("gzip");
  const writer = cs.writable.getWriter();
  await writer.write(inputBytes);
  await writer.close();
  const compressed = new Uint8Array(await new Response(cs.readable).arrayBuffer());
  return uint8ToBase64(compressed);
}

export async function gunzipBase64ToString(gzipB64: string): Promise<string> {
  const compressed = base64ToUint8(gzipB64);
  const ds = new DecompressionStream("gzip");
  const writer = ds.writable.getWriter();
  await writer.write(compressed);
  await writer.close();
  const decompressed = new Uint8Array(await new Response(ds.readable).arrayBuffer());
  return new TextDecoder("utf-8").decode(decompressed);
}

export async function fetchDanfsePdfMtls(
  chaveAcesso: string,
  client: Deno.HttpClient,
): Promise<Uint8Array | null> {
  const cleanKey = onlyDigits(chaveAcesso);
  if (!cleanKey) return null;
  try {
    const res = await fetch(`${ADN_PRODUCAO_RESTRITA_BASE}/danfse/${cleanKey}`, {
      method: "GET",
      headers: { Accept: "application/pdf" },
      // @ts-ignore Deno fetch supports client option
      client,
    });
    if (!res.ok) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    return buf.length > 0 ? buf : null;
  } catch {
    return null;
  }
}

export async function uploadNfseDocToStorage(
  supabaseAdmin: SupabaseClient,
  path: string,
  payload: Uint8Array | string,
  contentType: string,
): Promise<string | null> {
  const bytes =
    typeof payload === "string" ? new TextEncoder().encode(payload) : payload;
  const { error } = await supabaseAdmin.storage
    .from("nfse-docs")
    .upload(path, bytes, { contentType, upsert: true });
  if (error) {
    console.error("[nfse-docs] storage upload error:", error.message);
    return null;
  }
  return path;
}

export function extractSefinError(payload: unknown, fallbackStatus: number): {
  code: string;
  message: string;
} {
  if (payload && typeof payload === "object") {
    const obj = payload as Record<string, unknown>;
    const erros = Array.isArray(obj.erros)
      ? obj.erros
      : Array.isArray(obj.erro)
        ? obj.erro
        : null;
    if (erros && erros.length > 0) {
      const first = erros[0] as Record<string, unknown>;
      const code = String(first?.Codigo || first?.codigo || `HTTP_${fallbackStatus}`);
      const msg = String(
        first?.Descricao || first?.descricao || first?.Mensagem || first?.mensagem || JSON.stringify(first),
      );
      return { code, message: msg };
    }
    if (obj.erro && typeof obj.erro === "object") {
      const e = obj.erro as Record<string, unknown>;
      return {
        code: String(e.Codigo || e.codigo || `HTTP_${fallbackStatus}`),
        message: String(e.Descricao || e.descricao || e.mensagem || JSON.stringify(e)),
      };
    }
    if (typeof obj.message === "string" || typeof obj.mensagem === "string") {
      return {
        code: String(obj.code || obj.codigo || `HTTP_${fallbackStatus}`),
        message: String(obj.message || obj.mensagem),
      };
    }
  }
  return {
    code: `HTTP_${fallbackStatus}`,
    message: `SEFIN Produção Restrita retornou status HTTP ${fallbackStatus}.`,
  };
}

export function extractNumeroNfseFromXml(xml: string | null): string | null {
  if (!xml) return null;
  const match = xml.match(/<nNFSe>(\d+)<\/nNFSe>/i);
  return match ? match[1] : null;
}
