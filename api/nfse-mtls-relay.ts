import crypto from "node:crypto";
import https from "node:https";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { TLSSocket } from "node:tls";
import forge from "node-forge";

// Bridge PBKDF2 nativo (C/OpenSSL) no node-forge para extração rápida (~30ms cold) de PKCS#12 legado (RC2/3DES)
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
        return crypto
          .pbkdf2Sync(
            Buffer.from(password, "latin1"),
            Buffer.from(salt, "latin1"),
            iterations,
            dkLen,
            algo,
          )
          .toString("latin1");
      } catch {
        return origPbkdf2(password, salt, iterations, dkLen, md as never);
      }
    } as typeof forge.pkcs5.pbkdf2;
  } catch {
    // fallback padrão do node-forge
  }
}

/**
 * Micro-Relay mTLS OpenSSL (Node.js Runtime / Vercel) — v1.38.0 (DUAL-AMBIENTE FAIL-CLOSED)
 *
 * PROPÓSITO:
 * - Executar handshake mTLS com Certificado Digital A1 e renegociação TLS 1.2 (RFC 5746 HelloRequest)
 *   exigida pelo Microsoft-IIS/10.0 da SEFIN Nacional e ADN, tanto em Homologação (Produção Restrita)
 *   quanto em Produção Oficial.
 *
 * SEGURANÇA:
 * - Aceita estritamente `process.env.NFSE_AMBIENTE === 'homologacao'` OU `'producao'` (qualquer outro valor -> 403).
 * - Autenticação server-to-server obrigatória via `x-nfse-relay-secret` com `crypto.timingSafeEqual`.
 * - Allowlist fechada anti-SSRF estrita por ambiente (jamais cruza Homologação <-> Produção).
 * - Validação estrita de cadeia TLS (`rejectUnauthorized: true` — `*.producaorestrita.nfse.gov.br` e `*.nfse.gov.br`
 *   encadeiam em `AC SERPRO AR46 OV TLS CA 2025` -> `GlobalSign Root R46`, confiável nativamente no OpenSSL do Node.js).
 * - Zero exposição ou log de `.pfx`, senha ou segredo.
 */

export type RelayAmbiente = "homologacao" | "producao";

export const ALLOWED_TARGETS_BY_ENV = {
  homologacao: {
    sefin: {
      hostname: "sefin.producaorestrita.nfse.gov.br",
      allowedPrefixes: ["/SefinNacional/"],
    },
    adn: {
      hostname: "adn.producaorestrita.nfse.gov.br",
      allowedPrefixes: ["/danfse/", "/DFe/", "/parametros_municipais/"],
    },
  },
  producao: {
    sefin: {
      hostname: "sefin.nfse.gov.br",
      allowedPrefixes: ["/SefinNacional/"],
    },
    adn: {
      hostname: "adn.nfse.gov.br",
      allowedPrefixes: ["/danfse/", "/DFe/", "/parametros_municipais/"],
    },
  },
} as const;

export const ALLOWED_TARGETS = ALLOWED_TARGETS_BY_ENV.homologacao;

export type RelayTarget = "sefin" | "adn";

export function parseRelayAmbiente(raw: string | undefined | null): RelayAmbiente | null {
  const clean = String(raw ?? "").trim().toLowerCase();
  if (clean === "homologacao" || clean === "producao") return clean;
  return null;
}

const PROBE_DUMMY_PATH =
  "/SefinNacional/nfse/00000000000000000000000000000000000000000000000000";
const REQUEST_TIMEOUT_MS = 15_000;
const SAFE_FORWARD_HEADERS = new Set(["accept", "content-type"]);

export interface RelayRequest extends IncomingMessage {
  body?: unknown;
}

export interface RelayResponse extends ServerResponse {
  status?: (code: number) => RelayResponse;
  json?: (payload: unknown) => void;
}

export interface RelayPayload {
  target?: string;
  path?: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string | null;
  expectBinary?: boolean;
  probe?: boolean;
}

export interface ResolvedUpstream {
  target: RelayTarget;
  hostname: string;
  path: string;
  method: "GET" | "POST";
  isProbe: boolean;
}

interface CachedAgentEntry {
  fingerprint: string;
  agent: https.Agent;
}

let cachedAgent: CachedAgentEntry | null = null;

function sendJson(res: RelayResponse, statusCode: number, payload: Record<string, unknown>): void {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

export function timingSafeSecretEquals(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = crypto.createHash("sha256").update(provided, "utf8").digest();
  const b = crypto.createHash("sha256").update(expected, "utf8").digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * Validação estrita anti-SSRF: permite apenas os dois hosts autorizados do ambiente ativo (`homologacao` ou `producao`).
 */
export function resolveAllowedUpstream(
  payload: RelayPayload,
  ambiente: RelayAmbiente = "homologacao",
): ResolvedUpstream {
  const envTargets = ALLOWED_TARGETS_BY_ENV[ambiente];
  if (!envTargets) {
    throw new Error("invalid_nfse_environment: ambiente do relay inválido.");
  }

  if (payload.probe === true || payload.path === "/__probe") {
    return {
      target: "sefin",
      hostname: envTargets.sefin.hostname,
      path: PROBE_DUMMY_PATH,
      method: "GET",
      isProbe: true,
    };
  }

  const targetRaw = String(payload.target || "").trim().toLowerCase();
  if (targetRaw !== "sefin" && targetRaw !== "adn") {
    throw new Error("invalid_target: target deve ser 'sefin' ou 'adn'.");
  }
  const target: RelayTarget = targetRaw;

  const methodRaw = String(payload.method || "GET").trim().toUpperCase();
  if (methodRaw !== "GET" && methodRaw !== "POST") {
    throw new Error("invalid_method: method deve ser 'GET' ou 'POST'.");
  }
  const method: "GET" | "POST" = methodRaw;

  const rawPath = String(payload.path || "");
  if (
    !rawPath ||
    !rawPath.startsWith("/") ||
    rawPath.includes("..") ||
    rawPath.includes("@") ||
    rawPath.includes("\\") ||
    rawPath.includes("://") ||
    /[\r\n\s]/.test(rawPath)
  ) {
    throw new Error("invalid_path: path contém caracteres ou sequência proibida (anti-SSRF).");
  }

  const spec = envTargets[target];
  const hasAllowedPrefix = spec.allowedPrefixes.some((prefix) => rawPath.startsWith(prefix));
  if (!hasAllowedPrefix) {
    throw new Error(
      `forbidden_path_prefix: path '${rawPath}' não permitido para o destino '${target}' (${ambiente}).`,
    );
  }

  return {
    target,
    hostname: spec.hostname,
    path: rawPath,
    method,
    isProbe: false,
  };
}

export interface ExtractedPemBundle {
  certPem: string;
  keyPem: string;
  certCount: number;
}

/**
 * Extrai em memória `{ certPem, keyPem }` de um `.pfx`/`.p12` (inclusive cifras PKCS#12 legadas
 * ICP-Brasil como RC2-40-CBC que o OpenSSL 3.x rejeita nativamente em `https.Agent({ pfx })`).
 * Garante ordenação leaf-first (certificado do CNPJ primeiro, seguido pelos intermediários)
 * e chave privada PKCS#8 PEM compatível com OpenSSL 3.x. Nunca loga senha ou chave.
 */
export function extractPemFromPkcs12(
  pfxB64: string,
  passphrase: string,
): ExtractedPemBundle {
  ensureNativePbkdf2Bridge();

  const cleanedB64 = pfxB64.replace(/\s+/g, "");
  const pfxDer = Buffer.from(cleanedB64, "base64").toString("latin1");
  const pfxAsn1 = forge.asn1.fromDer(pfxDer);
  const p12 = forge.pkcs12.pkcs12FromAsn1(pfxAsn1, false, passphrase);

  const shroudedKeyBags =
    p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[
      forge.pki.oids.pkcs8ShroudedKeyBag
    ] || [];
  const plainKeyBags =
    p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] || [];
  const selectedKeyBag = shroudedKeyBags[0] || plainKeyBags[0];

  const certBags =
    p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || [];

  if (!selectedKeyBag?.key || certBags.length === 0) {
    throw new Error("invalid_pkcs12_contents: Certificado A1 sem par chave privada + X.509.");
  }

  const certs = certBags
    .map((b) => b.cert)
    .filter((c): c is forge.pki.Certificate => Boolean(c));

  const privKey = selectedKeyBag.key as forge.pki.rsa.PrivateKey;

  // 1) Identificar o certificado folha (correspondente à chave privada; fallback: primeiro não-CA)
  const leafCert =
    certs.find((c) => {
      try {
        const pub = c.publicKey as forge.pki.rsa.PublicKey;
        return Boolean(pub?.n && privKey?.n && pub.n.compareTo(privKey.n) === 0);
      } catch {
        return false;
      }
    }) ||
    certs.find((c) => {
      const bc = c.getExtension("basicConstraints") as { cA?: boolean } | null;
      return !bc?.cA;
    }) ||
    certs[0];

  // 2) Ordenar cadeia: folha primeiro, seguida pelos emissores intermediários
  const ordered: forge.pki.Certificate[] = [leafCert];
  const remaining = certs.filter((c) => c !== leafCert);
  let current = leafCert;
  while (remaining.length > 0) {
    const nextIdx = remaining.findIndex((cand) => {
      try {
        return (
          cand.subject.hash === current.issuer.hash &&
          cand.subject.hash !== current.subject.hash
        );
      } catch {
        return false;
      }
    });
    if (nextIdx === -1) break;
    const [nextCert] = remaining.splice(nextIdx, 1);
    ordered.push(nextCert);
    current = nextCert;
  }
  for (const extra of remaining) {
    ordered.push(extra);
  }

  const certPem = ordered.map((c) => forge.pki.certificateToPem(c)).join("\n");
  const rawKeyPem = forge.pki.privateKeyToPem(privKey);
  const keyPem = crypto
    .createPrivateKey(rawKeyPem)
    .export({ type: "pkcs8", format: "pem" })
    .toString();

  return {
    certPem,
    keyPem,
    certCount: ordered.length,
  };
}

function getOrCreateMtlsAgent(pfxB64: string, passphrase: string): https.Agent {
  const cleanedB64 = pfxB64.replace(/\s+/g, "");
  const fingerprint = crypto
    .createHash("sha256")
    .update(cleanedB64)
    .update(":")
    .update(passphrase)
    .digest("hex");

  if (cachedAgent && cachedAgent.fingerprint === fingerprint) {
    return cachedAgent.agent;
  }

  const { certPem, keyPem } = extractPemFromPkcs12(cleanedB64, passphrase);
  const agent = new https.Agent({
    cert: certPem,
    key: keyPem,
    minVersion: "TLSv1.2",
    maxVersion: "TLSv1.2",
    rejectUnauthorized: true,
    keepAlive: false,
  });

  cachedAgent = { fingerprint, agent };
  return agent;
}

async function readJsonBody(req: RelayRequest): Promise<RelayPayload | null> {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === "object") {
      return req.body as RelayPayload;
    }
    if (typeof req.body === "string") {
      try {
        return JSON.parse(req.body) as RelayPayload;
      } catch {
        return null;
      }
    }
  }

  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw) as RelayPayload;
  } catch {
    return null;
  }
}

export interface UpstreamDispatchResult {
  upstream_status: number;
  content_type: string;
  server_header: string | null;
  tls_protocol: string | null;
  tls_cipher: string | null;
  latency_ms: number;
  bodyBuffer: Buffer;
}

function dispatchOpenSslMtls(
  upstream: ResolvedUpstream,
  agent: https.Agent,
  headersInput: Record<string, string> | undefined,
  body: string | null | undefined,
): Promise<UpstreamDispatchResult> {
  const t0 = Date.now();
  const safeHeaders: Record<string, string | number> = {
    "User-Agent": "UBT-NFSe-Relay/1.37.2",
  };
  if (headersInput && typeof headersInput === "object") {
    for (const [key, val] of Object.entries(headersInput)) {
      const lower = key.toLowerCase();
      if (SAFE_FORWARD_HEADERS.has(lower) && typeof val === "string") {
        safeHeaders[key] = val;
      }
    }
  }
  if (!safeHeaders.Accept && !safeHeaders.accept) {
    safeHeaders.Accept = "application/json";
  }

  const bodyBuf =
    upstream.method === "POST" && typeof body === "string" && body.length > 0
      ? Buffer.from(body, "utf8")
      : null;

  if (bodyBuf) {
    safeHeaders["Content-Length"] = bodyBuf.byteLength;
  }

  return new Promise<UpstreamDispatchResult>((resolve, reject) => {
    const req = https.request(
      {
        protocol: "https:",
        hostname: upstream.hostname,
        port: 443,
        path: upstream.path,
        method: upstream.method,
        headers: safeHeaders,
        agent,
        servername: upstream.hostname,
        timeout: REQUEST_TIMEOUT_MS,
      },
      (res) => {
        const tlsSocket = res.socket as TLSSocket | undefined;
        let tlsProtocol: string | null = null;
        let tlsCipher: string | null = null;
        try {
          tlsProtocol = typeof tlsSocket?.getProtocol === "function" ? tlsSocket.getProtocol() : null;
          const cipherInfo =
            typeof tlsSocket?.getCipher === "function" ? tlsSocket.getCipher() : null;
          tlsCipher = cipherInfo?.standardName || cipherInfo?.name || null;
        } catch {
          // ignore
        }

        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer | Uint8Array) => {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        });
        res.on("end", () => {
          const combined = Buffer.concat(chunks);
          const contentType = String(res.headers["content-type"] || "application/octet-stream");
          const serverHeader = res.headers["server"] ? String(res.headers["server"]) : null;
          resolve({
            upstream_status: res.statusCode ?? 0,
            content_type: contentType,
            server_header: serverHeader,
            tls_protocol: tlsProtocol,
            tls_cipher: tlsCipher,
            latency_ms: Date.now() - t0,
            bodyBuffer: combined,
          });
        });
        res.on("error", (err) => reject(err));
      },
    );

    req.on("timeout", () => {
      req.destroy(new Error(`Upstream mTLS timeout after ${REQUEST_TIMEOUT_MS}ms`));
    });
    req.on("error", (err) => reject(err));

    if (bodyBuf) {
      req.write(bodyBuf);
    }
    req.end();
  });
}

export async function handleNfseMtlsRelay(
  req: RelayRequest,
  res: RelayResponse,
  deps?: {
    env?: Record<string, string | undefined>;
    dispatcher?: typeof dispatchOpenSslMtls;
  },
): Promise<void> {
  const env = deps?.env ?? process.env;

  // 1) Somente POST
  if ((req.method || "").toUpperCase() !== "POST") {
    sendJson(res, 405, {
      ok: false,
      error_code: "method_not_allowed",
      message: "Método não permitido. Utilize POST.",
    });
    return;
  }

  // 2) Verificar env vars do segredo antes da autenticação (sem vazar valores)
  const relaySecret = (env.NFSE_MTLS_RELAY_SECRET || "").trim();
  const pfxB64 = (env.NFSE_CERT_PFX_B64 || "").trim();
  const passphrase = env.NFSE_CERT_PASSWORD || "";
  const ambiente = (env.NFSE_AMBIENTE || "").trim().toLowerCase();

  if (!relaySecret) {
    const missingEnv = ["NFSE_MTLS_RELAY_SECRET"];
    if (!pfxB64) missingEnv.push("NFSE_CERT_PFX_B64");
    if (!passphrase) missingEnv.push("NFSE_CERT_PASSWORD");
    sendJson(res, 503, {
      ok: false,
      error_code: "relay_not_configured",
      missing_env: missingEnv,
      message: "Variáveis de ambiente obrigatórias do Relay mTLS não configuradas.",
    });
    return;
  }

  // 3) Autenticação Server-to-Server com timingSafeEqual (antes de expor estado interno)
  const rawHeaderSecret = req.headers["x-nfse-relay-secret"];
  const providedSecret = Array.isArray(rawHeaderSecret)
    ? String(rawHeaderSecret[0] || "").trim()
    : String(rawHeaderSecret || "").trim();

  if (!timingSafeSecretEquals(providedSecret, relaySecret)) {
    sendJson(res, 401, {
      ok: false,
      error_code: "unauthorized",
      message: "Credencial do relay ausente ou inválida.",
    });
    return;
  }

  // 4) Trava estrita de ambiente dual (fail-closed: aceita apenas 'homologacao' ou 'producao')
  const parsedAmbiente = parseRelayAmbiente(ambiente);
  if (!parsedAmbiente) {
    sendJson(res, 403, {
      ok: false,
      error_code: "invalid_nfse_environment",
      message:
        "Variável NFSE_AMBIENTE ausente ou inválida no Relay mTLS (valores aceitos: 'homologacao' ou 'producao').",
    });
    return;
  }

  // 5) Verificar credenciais do Certificado A1 no runtime Node.js
  const missingCertEnv: string[] = [];
  if (!pfxB64) missingCertEnv.push("NFSE_CERT_PFX_B64");
  if (!passphrase) missingCertEnv.push("NFSE_CERT_PASSWORD");
  if (missingCertEnv.length > 0) {
    sendJson(res, 503, {
      ok: false,
      error_code: "relay_not_configured",
      missing_env: missingCertEnv,
      message: "Certificado A1 ainda não configurado nas variáveis do Relay mTLS.",
    });
    return;
  }

  // 6) Parse e validação anti-SSRF restrita ao ambiente ativo
  const payload = await readJsonBody(req);
  if (!payload || typeof payload !== "object") {
    sendJson(res, 400, {
      ok: false,
      error_code: "invalid_json_body",
      message: "Corpo JSON inválido.",
    });
    return;
  }

  let upstream: ResolvedUpstream;
  try {
    upstream = resolveAllowedUpstream(payload, parsedAmbiente);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Destino ou path inválido.";
    const isForbidden = msg.startsWith("forbidden_path_prefix");
    sendJson(res, isForbidden ? 403 : 400, {
      ok: false,
      error_code: isForbidden ? "forbidden_path" : "invalid_request",
      message: msg,
    });
    return;
  }

  // 7) Dispatch mTLS OpenSSL (TLS 1.2 + renegociação IIS/SERPRO)
  try {
    const dispatcher = deps?.dispatcher ?? dispatchOpenSslMtls;
    const agent = deps?.dispatcher
      ? (null as unknown as https.Agent)
      : getOrCreateMtlsAgent(pfxB64, passphrase);

    const result = await dispatcher(upstream, agent, payload.headers, payload.body);

    if (upstream.isProbe) {
      sendJson(res, 200, {
        ok: true,
        probe: true,
        ambiente: parsedAmbiente,
        upstream_host: upstream.hostname,
        upstream_status: result.upstream_status,
        latency_ms: result.latency_ms,
        tls_protocol: result.tls_protocol,
        tls_cipher: result.tls_cipher,
        server_header: result.server_header,
        body_preview: result.bodyBuffer.toString("utf8").slice(0, 300),
      });
      return;
    }

    const expectBinary = Boolean(payload.expectBinary);
    sendJson(res, 200, {
      ok: true,
      ambiente: parsedAmbiente,
      upstream_status: result.upstream_status,
      content_type: result.content_type,
      latency_ms: result.latency_ms,
      tls_protocol: result.tls_protocol,
      tls_cipher: result.tls_cipher,
      ...(expectBinary
        ? { body_base64: result.bodyBuffer.toString("base64") }
        : { body_text: result.bodyBuffer.toString("utf8") }),
    });
  } catch (err) {
    const rawMsg =
      err instanceof Error
        ? `${err.name}: ${err.message}`
        : "Erro no transporte mTLS OpenSSL.";
    const safeMsg = rawMsg
      .replace(/-----BEGIN[\s\S]*?END[^-]+-----/g, "[REDACTED_PEM]")
      .slice(0, 400);
    sendJson(res, 502, {
      ok: false,
      error_code: "upstream_mtls_error",
      message: safeMsg,
    });
  }
}

export default async function handler(req: RelayRequest, res: RelayResponse): Promise<void> {
  await handleNfseMtlsRelay(req, res);
}
