import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import forge from "https://esm.sh/node-forge@1.3.1";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { Buffer } from "node:buffer";

/**
 * Módulo Compartilhado NFS-e Padrão Nacional (v1.02) — v1.37.5 (EXCLUSIVO HOMOLOGAÇÃO)
 *
 * OTIMIZAÇÕES DE CPU & RESILIÊNCIA (anti-546 WORKER_LIMIT):
 * - Bridge PBKDF2 nativo (`node:crypto.pbkdf2Sync`) injetado em `node-forge` + cache em memória por isolate.
 * - Assinatura XML-DSig e Digest 100% nativos (`node:crypto` C/OpenSSL — < 1ms, zero RSA em JS puro).
 * - Compressão GZip nativa (`node:zlib.gzipSync` / `gunzipSync`).
 * - Transporte mTLS OpenSSL via Micro-Relay Node.js/Vercel com timeout explícito (20s).
 * - Conformidade XSD oficial v1.02 (`esquemas-xsd-producao-restrita-20261208.zip`):
 *   `versao="1.02"`, `<finNFSe>0</finNFSe>`, `<indDest>0</indDest>`, `<regApTribSN>1</regApTribSN>`,
 *   `<cServ>` (`cTribNac` -> `cNBS` -> `xDescServ`), `pedRegEvento` 59 chars sem nPedRegEvento.
 * - ZERO log ou retorno de senha, .pfx ou chave privada PEM.
 */

export type NfseAmbiente = "homologacao" | "producao";

export interface ResolvedNfseRuntimeAmbiente {
  ambiente: NfseAmbiente;
  tpAmb: 1 | 2;
  sefinBaseUrl: string;
  adnBaseUrl: string;
  storagePrefix: NfseAmbiente;
}

export const NFSE_SCHEMA_VERSION = "1.02" as const;
export const NFSE_VER_APLIC = "UBT_NFSE_1.38.0" as const;
export const NFSE_XML_CONTENT_TYPE = "application/xml; charset=utf-8" as const;
export const NFSE_CHAVE_ACESSO_RE = /^[0-9A-Z]{50}$/;
export const NFSE_LOCKED_AMBIENTE = "homologacao" as const;
export const NFSE_TP_AMB_PRODUCAO = 1 as const;
export const NFSE_TP_AMB_HOMOLOGACAO = 2 as const;
export const SEFIN_PRODUCAO_RESTRITA_BASE =
  "https://sefin.producaorestrita.nfse.gov.br/SefinNacional";
export const ADN_PRODUCAO_RESTRITA_BASE =
  "https://adn.producaorestrita.nfse.gov.br";
export const SEFIN_PRODUCAO_BASE =
  "https://sefin.nfse.gov.br/SefinNacional";
export const ADN_PRODUCAO_BASE =
  "https://adn.nfse.gov.br";

const DEFAULT_MTLS_TIMEOUT_MS = 15_000;

const SUPERADMIN_EMAILS = new Set([
  "ubt.servicos@gmail.com",
  "admin@ubt.app",
  "fepasantander@gmail.com",
]);

// =============================================================================
// Bridge PBKDF2 nativo (C/OpenSSL) para eliminar o gargalo de ~1.5s do node-forge
// =============================================================================
let pbkdf2Patched = false;
function ensureNativePbkdf2Bridge(): void {
  if (pbkdf2Patched) return;
  pbkdf2Patched = true;
  try {
    const origPbkdf2 = forge.pkcs5?.pbkdf2;
    if (typeof origPbkdf2 !== "function") return;
    forge.pkcs5.pbkdf2 = function nativePbkdf2Wrapper(
      password: string,
      salt: string,
      iterations: number,
      dkLen: number,
      md?: { algorithm?: string } | string | ((err: unknown, dk?: string) => void),
      callback?: (err: unknown, dk?: string) => void,
    ): string | void {
      if (typeof md === "function" || typeof callback === "function") {
        return origPbkdf2(password, salt, iterations, dkLen, md as never, callback as never);
      }
      try {
        const rawAlgo =
          typeof md === "string"
            ? md
            : md && typeof md === "object" && md.algorithm
              ? md.algorithm
              : "sha1";
        const algo = String(rawAlgo).toLowerCase().replace(/-/g, "");
        const supported = new Set(["sha1", "sha256", "sha384", "sha512", "md5"]);
        if (!supported.has(algo)) {
          return origPbkdf2(password, salt, iterations, dkLen, md as never);
        }
        const dkBuf = crypto.pbkdf2Sync(
          Buffer.from(password, "latin1"),
          Buffer.from(salt, "latin1"),
          iterations,
          dkLen,
          algo,
        );
        return dkBuf.toString("latin1");
      } catch {
        return origPbkdf2(password, salt, iterations, dkLen, md as never);
      }
    } as typeof forge.pkcs5.pbkdf2;
  } catch {
    // mantém fallback padrão do node-forge se patch não for permitido
  }
}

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
 * Resolve o ambiente fiscal ativo com trava cruzada FAIL-CLOSED (`NFSE_AMBIENTE` vs `nfse_config_fiscal.ambiente`).
 * - Aceita estritamente 'homologacao' ou 'producao'.
 * - Se `NFSE_AMBIENTE` divergir de `configAmbiente`, aborta imediatamente com HTTP 409 (`nfse_environment_mismatch`).
 */
export function resolveNfseRuntimeAmbiente(
  configAmbiente: string | null | undefined,
  envAmbienteOverride?: string | null,
): ResolvedNfseRuntimeAmbiente {
  const rawEnv = String(
    envAmbienteOverride !== undefined
      ? envAmbienteOverride ?? ""
      : Deno.env.get("NFSE_AMBIENTE") ?? "",
  )
    .trim()
    .toLowerCase();

  if (rawEnv !== "homologacao" && rawEnv !== "producao") {
    throw new NfseHttpError(
      403,
      "invalid_nfse_environment",
      "Secret NFSE_AMBIENTE ausente ou inválido no servidor (valores permitidos: 'homologacao' ou 'producao').",
      { env_ambiente: rawEnv || null },
    );
  }

  const rawCfg = String(configAmbiente ?? "").trim().toLowerCase();
  if (rawCfg !== "homologacao" && rawCfg !== "producao") {
    throw new NfseHttpError(
      409,
      "nfse_environment_mismatch",
      `Ambiente inválido em nfse_config_fiscal ('${rawCfg || "vazio"}') frente ao secret NFSE_AMBIENTE ('${rawEnv}').`,
      { env_ambiente: rawEnv, config_ambiente: rawCfg || null },
    );
  }

  if (rawEnv !== rawCfg) {
    throw new NfseHttpError(
      409,
      "nfse_environment_mismatch",
      `Trava fail-closed ativada: NFSE_AMBIENTE ('${rawEnv}') diverge de nfse_config_fiscal.ambiente ('${rawCfg}'). Operação fiscal bloqueada.`,
      { env_ambiente: rawEnv, config_ambiente: rawCfg },
    );
  }

  const ambiente: NfseAmbiente = rawEnv;
  if (ambiente === "producao") {
    return {
      ambiente: "producao",
      tpAmb: NFSE_TP_AMB_PRODUCAO,
      sefinBaseUrl: SEFIN_PRODUCAO_BASE,
      adnBaseUrl: ADN_PRODUCAO_BASE,
      storagePrefix: "producao",
    };
  }

  return {
    ambiente: "homologacao",
    tpAmb: NFSE_TP_AMB_HOMOLOGACAO,
    sefinBaseUrl: SEFIN_PRODUCAO_RESTRITA_BASE,
    adnBaseUrl: ADN_PRODUCAO_RESTRITA_BASE,
    storagePrefix: "homologacao",
  };
}

/**
 * Alias de compatibilidade: delega para resolveNfseRuntimeAmbiente (dual-ambiente fail-closed).
 */
export function assertHomologacaoAmbiente(configAmbiente?: string | null): ResolvedNfseRuntimeAmbiente {
  return resolveNfseRuntimeAmbiente(configAmbiente);
}

export function onlyDigits(value: string | number | null | undefined): string {
  return String(value ?? "").replace(/\D/g, "");
}

/**
 * Normaliza chave de acesso NFS-e Padrão Nacional v1.02 (50 caracteres alfanuméricos [0-9A-Z]).
 * Remove opcionalmente o prefixo "NFS" (TSIdNFSe 53 chars -> TSChaveNFSe 50 chars).
 * NUNCA usa onlyDigits(), preservando letras válidas no sufixo alfanumérico (ex.: ...M3HL9).
 */
export function normalizeChaveAcesso(value: string | null | undefined): string {
  return String(value ?? "")
    .trim()
    .toUpperCase()
    .replace(/^NFS/, "")
    .replace(/[^0-9A-Z]/g, "");
}

export function isValidChaveAcesso(value: string | null | undefined): boolean {
  return NFSE_CHAVE_ACESSO_RE.test(normalizeChaveAcesso(value));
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

/**
 * Sanitiza texto para tags XSD single-line (remove quebras de linha, tabs e espaços múltiplos).
 */
export function sanitizeXmlText(raw: string | null | undefined, maxLen: number): string {
  return String(raw ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, maxLen);
}

const VALID_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
  subject: string;
  cnpj: string | null;
  notBefore: string;
  notAfter: string;
  daysRemaining: number;
  alertLevel: CertAlertLevel;
  fromCache: boolean;
  parseMs: number;
}

export interface UnconfiguredCertificateA1 {
  configured: false;
  ambiente: "homologacao";
  missingSecrets: string[];
}

// Cache em memória por isolate (evita re-parse de .pfx enquanto o worker estiver quente)
let cachedCertFingerprint: string | null = null;
let cachedCertValue: Omit<LoadedCertificateA1, "fromCache" | "parseMs" | "daysRemaining" | "alertLevel"> | null = null;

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
  const cnAttr = cert.subject.getField("CN");
  if (cnAttr?.value) {
    const cnMatch = String(cnAttr.value).match(/(\d{14})/);
    if (cnMatch) return cnMatch[1];
  }
  for (const attr of cert.subject.attributes || []) {
    const m = String(attr.value || "").match(/(\d{14})/);
    if (m) return m[1];
  }
  return null;
}

/**
 * Carrega Certificado A1 exclusivamente em memória via Secrets NFSE_CERT_PFX_B64 + NFSE_CERT_PASSWORD.
 * Usa bridge PBKDF2 nativo + cache em memória por isolate (sem jamais logar senha ou chave privada).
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

  const t0 = Date.now();
  const fingerprint = crypto
    .createHash("sha256")
    .update(pfxB64)
    .update(":")
    .update(password)
    .digest("hex");

  if (cachedCertValue && cachedCertFingerprint === fingerprint) {
    const { daysRemaining, alertLevel } = classifyCertExpiry(new Date(cachedCertValue.notAfter));
    return {
      ...cachedCertValue,
      daysRemaining,
      alertLevel,
      fromCache: true,
      parseMs: Date.now() - t0,
    };
  }

  try {
    ensureNativePbkdf2Bridge();

    const cleanedB64 = pfxB64.replace(/\s+/g, "");
    const pfxDer = Buffer.from(cleanedB64, "base64").toString("latin1");
    const pfxAsn1 = forge.asn1.fromDer(pfxDer);
    const p12 = forge.pkcs12.pkcs12FromAsn1(pfxAsn1, false, password);

    const keyBags =
      p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[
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
    const leafCertDerB64 = Buffer.from(leafDerBytes, "latin1").toString("base64");

    const cn = String(leafCert.subject.getField("CN")?.value || "").trim();
    const org = String(leafCert.subject.getField("O")?.value || "").trim();
    const subject = [cn, org].filter(Boolean).join(" · ") || "Certificado A1 ICP-Brasil";
    const cnpj = extractCnpjFromCert(leafCert);
    const notBefore = leafCert.validity.notBefore.toISOString();
    const notAfter = leafCert.validity.notAfter.toISOString();
    const { daysRemaining, alertLevel } = classifyCertExpiry(leafCert.validity.notAfter);

    cachedCertFingerprint = fingerprint;
    cachedCertValue = {
      configured: true,
      certPem,
      keyPem,
      leafCertDerB64,
      subject,
      cnpj,
      notBefore,
      notAfter,
    };

    return {
      ...cachedCertValue,
      daysRemaining,
      alertLevel,
      fromCache: false,
      parseMs: Date.now() - t0,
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

export interface MtlsRequestOptions {
  url: string;
  method: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  expectBinary?: boolean;
  probe?: boolean;
  expectedAmbiente?: NfseAmbiente;
}

export interface MtlsResponseResult {
  ok: boolean;
  status: number;
  bodyText: string;
  bodyBytes: Uint8Array;
  transport: "openssl_mtls_relay";
  elapsedMs: number;
  ambiente?: string | null;
  upstreamHost?: string | null;
  tlsProtocol?: string | null;
  tlsCipher?: string | null;
  serverHeader?: string | null;
}

export interface MtlsRelayConfig {
  configured: boolean;
  url: string;
  secret: string;
  missingSecrets: string[];
}

const DEFAULT_RELAY_TIMEOUT_MS = 20_000;

export function getMtlsRelayConfig(): MtlsRelayConfig {
  const url = Deno.env.get("NFSE_MTLS_RELAY_URL")?.trim() ?? "";
  const secret = Deno.env.get("NFSE_MTLS_RELAY_SECRET")?.trim() ?? "";
  const missingSecrets: string[] = [];
  if (!url) missingSecrets.push("NFSE_MTLS_RELAY_URL");
  if (!secret) missingSecrets.push("NFSE_MTLS_RELAY_SECRET");
  return {
    configured: missingSecrets.length === 0,
    url,
    secret,
    missingSecrets,
  };
}

function resolveRelayTargetFromUrl(
  urlStr: string,
  expectedAmbiente?: NfseAmbiente,
): {
  target: "sefin" | "adn";
  path: string;
} {
  const parsed = new URL(urlStr);
  const host = parsed.hostname.toLowerCase();
  const path = `${parsed.pathname}${parsed.search}`;

  const expectedSefinHost =
    expectedAmbiente === "producao"
      ? "sefin.nfse.gov.br"
      : "sefin.producaorestrita.nfse.gov.br";
  const expectedAdnHost =
    expectedAmbiente === "producao"
      ? "adn.nfse.gov.br"
      : "adn.producaorestrita.nfse.gov.br";

  if (expectedAmbiente) {
    if (host === expectedSefinHost) return { target: "sefin", path };
    if (host === expectedAdnHost) return { target: "adn", path };
    throw new NfseHttpError(
      403,
      "cross_environment_host_blocked",
      `Destino '${host}' bloqueado para o ambiente ativo '${expectedAmbiente}'.`,
    );
  }

  if (host === "sefin.producaorestrita.nfse.gov.br" || host === "sefin.nfse.gov.br") {
    return { target: "sefin", path };
  }
  if (host === "adn.producaorestrita.nfse.gov.br" || host === "adn.nfse.gov.br") {
    return { target: "adn", path };
  }
  throw new NfseHttpError(
    403,
    "cross_environment_host_blocked",
    `Destino '${host}' fora da allowlist oficial da NFS-e Nacional.`,
  );
}

function sanitizeRuntimeError(err: unknown): string {
  const raw = err instanceof Error ? `${err.name}: ${err.message}` : String(err ?? "unknown");
  return raw.replace(/-----BEGIN[\s\S]*?END[^-]+-----/g, "[REDACTED_PEM]").slice(0, 600);
}

/**
 * Executa requisição mTLS OpenSSL (TLS 1.2 + renegociação IIS/SERPRO) via Micro-Relay Node.js/Vercel.
 * - NUNCA trafega .pfx, chave privada ou senha no corpo HTTP (o relay lê exclusivamente do próprio process.env).
 * - Quando NFSE_MTLS_RELAY_URL / NFSE_MTLS_RELAY_SECRET ainda não estiverem configurados, retorna erro
 *   estruturado limpo `502 / mtls_relay_not_configured` (zero 546/503).
 */
export async function mtlsRequest(
  opts: MtlsRequestOptions,
  _cert: LoadedCertificateA1,
): Promise<MtlsResponseResult> {
  const relay = getMtlsRelayConfig();
  if (!relay.configured) {
    throw new NfseHttpError(
      502,
      "mtls_relay_not_configured",
      "Relay mTLS OpenSSL ainda não configurado no servidor. Configure os Secrets NFSE_MTLS_RELAY_URL e NFSE_MTLS_RELAY_SECRET no projeto de Homologação.",
      { missing_secrets: relay.missingSecrets },
    );
  }

  const resolved = opts.probe
    ? { target: "sefin" as const, path: "/__probe" }
    : resolveRelayTargetFromUrl(opts.url, opts.expectedAmbiente);

  const timeoutMs = opts.timeoutMs ?? DEFAULT_RELAY_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const t0 = Date.now();

  try {
    const relayRes = await fetch(relay.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "x-nfse-relay-secret": relay.secret,
      },
      body: JSON.stringify({
        target: resolved.target,
        path: resolved.path,
        method: opts.method,
        headers: opts.headers || {},
        body: opts.body ?? null,
        expectBinary: Boolean(opts.expectBinary),
        probe: Boolean(opts.probe),
      }),
      signal: controller.signal,
    });

    const rawText = await relayRes.text();
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }

    if (!relayRes.ok || !parsed?.ok) {
      const errCode = String(parsed?.error_code || `RELAY_HTTP_${relayRes.status}`);
      const errMsg = String(
        parsed?.message ||
          `Relay mTLS retornou HTTP ${relayRes.status}: ${rawText.slice(0, 300)}`,
      );
      throw new NfseHttpError(502, errCode, errMsg, {
        relay_status: relayRes.status,
        ...(parsed?.missing_env ? { missing_env: parsed.missing_env } : {}),
      });
    }

    const upstreamStatus = Number(parsed.upstream_status ?? 0);
    let bodyBytes: Uint8Array;
    let bodyText: string;

    if (opts.expectBinary && typeof parsed.body_base64 === "string") {
      const buf = Buffer.from(parsed.body_base64, "base64");
      bodyBytes = new Uint8Array(buf);
      bodyText = "";
    } else {
      bodyText = String(parsed.body_text ?? parsed.body_preview ?? "");
      bodyBytes = new TextEncoder().encode(bodyText);
    }

    return {
      ok: upstreamStatus >= 200 && upstreamStatus < 300,
      status: upstreamStatus,
      bodyText,
      bodyBytes,
      transport: "openssl_mtls_relay",
      elapsedMs: Number(parsed.latency_ms ?? Date.now() - t0),
      ambiente: parsed.ambiente ? String(parsed.ambiente) : null,
      upstreamHost: parsed.upstream_host ? String(parsed.upstream_host) : null,
      tlsProtocol: parsed.tls_protocol ? String(parsed.tls_protocol) : null,
      tlsCipher: parsed.tls_cipher ? String(parsed.tls_cipher) : null,
      serverHeader: parsed.server_header ? String(parsed.server_header) : null,
    };
  } catch (err) {
    if (err instanceof NfseHttpError) throw err;
    const rawErr = sanitizeRuntimeError(err);
    throw new NfseHttpError(
      502,
      "mtls_relay_network_error",
      `Falha ao comunicar com o Relay mTLS OpenSSL: ${rawErr}`,
      { runtime_error: rawErr },
    );
  } finally {
    clearTimeout(timer);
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
  const runtime = resolveNfseRuntimeAmbiente(input.ambiente);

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
  const imClean = sanitizeXmlText(input.emitenteInscricaoMunicipal, 15);
  const imTag = imClean ? `<IM>${escapeXml(imClean)}</IM>` : "";
  const tomDocTag =
    input.tomadorTipo === "cnpj" ? `<CNPJ>${tomDoc}</CNPJ>` : `<CPF>${tomDoc}</CPF>`;
  const tomEmailClean = sanitizeXmlText(input.tomadorEmail, 80);
  const tomEmailTag =
    tomEmailClean && VALID_EMAIL_RE.test(tomEmailClean)
      ? `<email>${escapeXml(tomEmailClean)}</email>`
      : "";
  const xNome = escapeXml(sanitizeXmlText(input.tomadorNome, 150) || "Tomador UBT");
  const xDescServ = escapeXml(sanitizeXmlText(input.descricaoServico, 2000));

  const infDpsInner =
    `<tpAmb>${runtime.tpAmb}</tpAmb>` +
    `<dhEmi>${dhEmi}</dhEmi>` +
    `<verAplic>${NFSE_VER_APLIC}</verAplic>` +
    `<serie>${serieClean}</serie>` +
    `<nDPS>${numeroClean}</nDPS>` +
    `<dCompet>${dCompet}</dCompet>` +
    `<tpEmit>1</tpEmit>` +
    `<finNFSe>0</finNFSe>` +
    `<cLocEmi>${cLocEmi}</cLocEmi>` +
    `<prest>` +
    `<CNPJ>${cnpjEmit}</CNPJ>` +
    imTag +
    `<regTrib><opSimpNac>3</opSimpNac><regApTribSN>1</regApTribSN><regEspTrib>0</regEspTrib></regTrib>` +
    `</prest>` +
    `<toma>` +
    tomDocTag +
    `<xNome>${xNome}</xNome>` +
    tomEmailTag +
    `</toma>` +
    `<indDest>0</indDest>` +
    `<serv>` +
    `<locPrest><cLocPrestacao>${cLocEmi}</cLocPrestacao></locPrest>` +
    `<cServ>` +
    `<cTribNac>${cTribNac}</cTribNac>` +
    `<cNBS>${cNBS}</cNBS>` +
    `<xDescServ>${xDescServ}</xDescServ>` +
    `</cServ>` +
    `</serv>` +
    `<valores>` +
    `<vServPrest><vServ>${vServ.toFixed(2)}</vServ></vServPrest>` +
    `<trib>` +
    `<tribMun><tribISSQN>1</tribISSQN><tpRetISSQN>1</tpRetISSQN></tribMun>` +
    `<totTrib><pTotTribSN>${aliquotaSn.toFixed(2)}</pTotTribSN></totTrib>` +
    `</trib>` +
    `</valores>`;

  const canonicalInfDps = `<infDPS xmlns="http://www.sped.fazenda.gov.br/nfse" Id="${dpsId}">${infDpsInner}</infDPS>`;
  return { dpsId, infDpsInner, canonicalInfDps };
}

export function buildCancelEventXmlForSigning(input: {
  ambiente: string;
  chaveAcesso: string;
  cnpjAutor: string;
  motivo: string;
  codigoMotivo?: "1" | "2" | "9";
}): {
  eventId: string;
  infPedRegInner: string;
  canonicalInfPedReg: string;
} {
  const runtime = resolveNfseRuntimeAmbiente(input.ambiente);
  const chNFSe = normalizeChaveAcesso(input.chaveAcesso);
  if (!NFSE_CHAVE_ACESSO_RE.test(chNFSe)) {
    throw new NfseHttpError(
      400,
      "invalid_chave_acesso",
      `Chave de acesso NFS-e inválida (${chNFSe.length} caracteres; esperado 50 alfanuméricos [0-9A-Z]).`,
    );
  }
  const cnpjAutor = onlyDigits(input.cnpjAutor).padStart(14, "0").slice(-14);
  // Padrão Nacional v1.02: Id = "PRE" + chNFSe(50 alfanumérico) + cTipoEvento(6) = 59 chars (sem nPedRegEvento)
  const eventId = `PRE${chNFSe}101101`;
  const { dhEmi } = formatSefinDateTimeBr();
  const cMotivo = input.codigoMotivo || "2";
  const xMotivo = escapeXml(sanitizeXmlText(input.motivo, 255));

  const infPedRegInner =
    `<tpAmb>${runtime.tpAmb}</tpAmb>` +
    `<verAplic>${NFSE_VER_APLIC}</verAplic>` +
    `<dhEvento>${dhEmi}</dhEvento>` +
    `<CNPJAutor>${cnpjAutor}</CNPJAutor>` +
    `<chNFSe>${chNFSe}</chNFSe>` +
    `<e101101>` +
    `<xDesc>Cancelamento de NFS-e</xDesc>` +
    `<cMotivo>${cMotivo}</cMotivo>` +
    `<xMotivo>${xMotivo}</xMotivo>` +
    `</e101101>`;

  const canonicalInfPedReg = `<infPedReg xmlns="http://www.sped.fazenda.gov.br/nfse" Id="${eventId}">${infPedRegInner}</infPedReg>`;
  return { eventId, infPedRegInner, canonicalInfPedReg };
}

/**
 * Assinatura XML-DSig Enveloped + Inclusive C14N 100% NATIVA via `node:crypto` (C/OpenSSL, < 1ms).
 * Suporta RSA-SHA1 (SPED/NFS-e v1.00 XSD padrão) e RSA-SHA256.
 */
export function buildXmlDsigSignatureBlock(
  referenceId: string,
  canonicalTargetElement: string,
  cert: LoadedCertificateA1,
  algorithm: "sha1" | "sha256" = "sha1",
): string {
  const isSha256 = algorithm === "sha256";
  const sigMethodUri = isSha256
    ? "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"
    : "http://www.w3.org/2000/09/xmldsig#rsa-sha1";
  const digestMethodUri = isSha256
    ? "http://www.w3.org/2001/04/xmlenc#sha256"
    : "http://www.w3.org/2000/09/xmldsig#sha1";
  const signAlgo = isSha256 ? "RSA-SHA256" : "RSA-SHA1";

  // 1) Digest nativo C/OpenSSL (< 0.1ms)
  const digestValueB64 = crypto
    .createHash(algorithm)
    .update(canonicalTargetElement, "utf8")
    .digest("base64");

  // 2) SignedInfo canônico Inclusive C14N 1.0
  const signedInfoInner =
    `<CanonicalizationMethod Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"></CanonicalizationMethod>` +
    `<SignatureMethod Algorithm="${sigMethodUri}"></SignatureMethod>` +
    `<Reference URI="#${referenceId}">` +
    `<Transforms>` +
    `<Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"></Transform>` +
    `<Transform Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"></Transform>` +
    `</Transforms>` +
    `<DigestMethod Algorithm="${digestMethodUri}"></DigestMethod>` +
    `<DigestValue>${digestValueB64}</DigestValue>` +
    `</Reference>`;

  const canonicalSignedInfo = `<SignedInfo xmlns="http://www.w3.org/2000/09/xmldsig#">${signedInfoInner}</SignedInfo>`;

  // 3) Assinatura RSA nativa C/OpenSSL (< 1ms)
  const signer = crypto.createSign(signAlgo);
  signer.update(canonicalSignedInfo, "utf8");
  signer.end();
  const signatureValueB64 = signer.sign(cert.keyPem, "base64");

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
  const sigBlock = buildXmlDsigSignatureBlock(dps.dpsId, dps.canonicalInfDps, cert, "sha1");
  return (
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="${NFSE_SCHEMA_VERSION}">` +
    `<infDPS Id="${dps.dpsId}">${dps.infDpsInner}</infDPS>` +
    sigBlock +
    `</DPS>`
  );
}

export function signCancelEventXml(
  evt: { eventId: string; infPedRegInner: string; canonicalInfPedReg: string },
  cert: LoadedCertificateA1,
): string {
  const sigBlock = buildXmlDsigSignatureBlock(evt.eventId, evt.canonicalInfPedReg, cert, "sha1");
  return (
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<pedRegEvento xmlns="http://www.sped.fazenda.gov.br/nfse" versao="${NFSE_SCHEMA_VERSION}">` +
    `<infPedReg Id="${evt.eventId}">${evt.infPedRegInner}</infPedReg>` +
    sigBlock +
    `</pedRegEvento>`
  );
}

/**
 * Compressão e descompressão GZip estritamente em UTF-8 binário puro (zero latin1/mojibake).
 */
export function gzipStringToBase64(xml: string): string {
  const compressed = zlib.gzipSync(Buffer.from(xml, "utf8"));
  return compressed.toString("base64");
}

export function gunzipBase64ToString(gzipB64: string): string {
  const rawBytes = Buffer.from(String(gzipB64 || "").replace(/\s+/g, ""), "base64");
  const decompressed = zlib.gunzipSync(rawBytes);
  return new TextDecoder("utf-8").decode(decompressed);
}

export const decodeGzipBase64ToUtf8 = gunzipBase64ToString;

/**
 * Detecta se uma rejeição da SEFIN indica drift/alteração da versão de schema XSD (ex.: E1235 + TVerNFSe/versao).
 */
export function isSchemaVersionDriftError(code: string | null | undefined, message: string | null | undefined): boolean {
  const cleanCode = String(code || "").trim().toUpperCase();
  const cleanMsg = String(message || "");
  return cleanCode === "E1235" && /TVerNFSe|versao|versão/i.test(cleanMsg);
}

/**
 * Alarme reativo em tempo real: ao receber [E1235] citando TVerNFSe/versao,
 * marca nfse_config_fiscal.schema_watch_status = 'drift_detected' para alertar o Super Admin.
 */
export async function recordSchemaDriftIfDetected(
  supabaseAdmin: SupabaseClient,
  sefinErr: { code: string; message: string },
): Promise<boolean> {
  if (!isSchemaVersionDriftError(sefinErr.code, sefinErr.message)) {
    return false;
  }
  try {
    await supabaseAdmin
      .from("nfse_config_fiscal")
      .update({
        schema_version_backend: NFSE_SCHEMA_VERSION,
        schema_watch_status: "drift_detected",
        schema_watch_message: `[${sefinErr.code}] ${sefinErr.message}`.slice(0, 600),
        schema_checked_at: new Date().toISOString(),
      })
      .eq("id", 1);
  } catch (e) {
    console.error("[nfse] falha ao gravar alarme drift_detected:", e);
  }
  return true;
}

export async function downloadTextFromNfseDocs(
  supabaseAdmin: SupabaseClient,
  path: string | null | undefined,
): Promise<string | null> {
  if (!path) return null;
  try {
    const { data, error } = await supabaseAdmin.storage.from("nfse-docs").download(path);
    if (error || !data) return null;
    const buf = new Uint8Array(await data.arrayBuffer());
    return new TextDecoder("utf-8").decode(buf);
  } catch {
    return null;
  }
}

export interface DanfseFetchAttempt {
  url: string;
  status: number;
  bytesLen: number;
  isPdf: boolean;
  preview: string | null;
}

export interface DanfseFetchResult {
  bytes: Uint8Array | null;
  status: number;
  urlTried: string;
  errorPreview?: string | null;
  attempts: DanfseFetchAttempt[];
}

function looksLikePdf(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 5 &&
    bytes[0] === 0x25 && // %
    bytes[1] === 0x50 && // P
    bytes[2] === 0x44 && // D
    bytes[3] === 0x46 && // F
    bytes[4] === 0x2d    // -
  );
}

export async function fetchDanfsePdfMtlsDetailed(
  chaveAcesso: string,
  cert: LoadedCertificateA1,
  ambiente: NfseAmbiente = "homologacao",
): Promise<DanfseFetchResult> {
  const cleanKey = normalizeChaveAcesso(chaveAcesso);
  if (!NFSE_CHAVE_ACESSO_RE.test(cleanKey)) {
    return {
      bytes: null,
      status: 400,
      urlTried: "",
      errorPreview: `invalid_chave_acesso (${cleanKey.length} chars)`,
      attempts: [],
    };
  }

  const adnBase = ambiente === "producao" ? ADN_PRODUCAO_BASE : ADN_PRODUCAO_RESTRITA_BASE;
  const sefinBase = ambiente === "producao" ? SEFIN_PRODUCAO_BASE : SEFIN_PRODUCAO_RESTRITA_BASE;
  const candidates = [
    `${adnBase}/danfse/${cleanKey}`,
    `${sefinBase}/danfse/${cleanKey}`,
  ];
  const attempts: DanfseFetchAttempt[] = [];

  for (const url of candidates) {
    try {
      const res = await mtlsRequest(
        {
          url,
          method: "GET",
          headers: { Accept: "application/pdf, */*" },
          timeoutMs: DEFAULT_RELAY_TIMEOUT_MS,
          expectBinary: true,
          expectedAmbiente: ambiente,
        },
        cert,
      );
      const isPdf = res.ok && looksLikePdf(res.bodyBytes);
      const preview = isPdf
        ? null
        : new TextDecoder().decode(res.bodyBytes.slice(0, 300)).trim() || null;
      attempts.push({
        url,
        status: res.status,
        bytesLen: res.bodyBytes.length,
        isPdf,
        preview,
      });
      if (isPdf) {
        return {
          bytes: res.bodyBytes,
          status: res.status,
          urlTried: url,
          errorPreview: null,
          attempts,
        };
      }
    } catch (err) {
      attempts.push({
        url,
        status: 502,
        bytesLen: 0,
        isPdf: false,
        preview: err instanceof Error ? err.message.slice(0, 300) : "danfse_fetch_error",
      });
    }
  }

  const last = attempts[attempts.length - 1];
  return {
    bytes: null,
    status: last?.status ?? 404,
    urlTried: last?.url ?? candidates[0],
    errorPreview: last?.preview ?? null,
    attempts,
  };
}

export async function fetchDanfsePdfMtls(
  chaveAcesso: string,
  cert: LoadedCertificateA1,
  ambiente: NfseAmbiente = "homologacao",
): Promise<Uint8Array | null> {
  const result = await fetchDanfsePdfMtlsDetailed(chaveAcesso, cert, ambiente);
  return result.bytes;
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

function formatSefinErrorItem(
  item: Record<string, unknown>,
  fallbackStatus: number,
): { code: string; text: string } {
  const code = String(item?.Codigo || item?.codigo || `HTTP_${fallbackStatus}`).trim();
  const desc = String(
    item?.Descricao || item?.descricao || item?.Mensagem || item?.mensagem || "",
  ).trim();
  const comp = String(item?.Complemento || item?.complemento || "").trim();

  let text = "";
  if (desc && comp && !desc.includes(comp)) {
    text = `${desc} — ${comp}`;
  } else {
    text = desc || comp || JSON.stringify(item);
  }
  return { code, text };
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
      const formatted = erros
        .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === "object"))
        .map((e) => formatSefinErrorItem(e, fallbackStatus));
      if (formatted.length > 0) {
        const primary = formatted[0];
        const rest = formatted
          .slice(1)
          .map((item) => `[${item.code}] ${item.text}`);
        return {
          code: primary.code,
          message: rest.length > 0 ? `${primary.text} | ${rest.join(" | ")}` : primary.text,
        };
      }
    }
    if (obj.erro && typeof obj.erro === "object") {
      const formatted = formatSefinErrorItem(
        obj.erro as Record<string, unknown>,
        fallbackStatus,
      );
      return { code: formatted.code, message: formatted.text };
    }
    if (typeof obj.message === "string" || typeof obj.mensagem === "string") {
      const base = String(obj.message || obj.mensagem).trim();
      const comp = String(obj.Complemento || obj.complemento || "").trim();
      return {
        code: String(obj.code || obj.codigo || `HTTP_${fallbackStatus}`),
        message: comp && !base.includes(comp) ? `${base} — ${comp}` : base,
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
