import { serve } from "https://deno.land/std@0.208.0/http/server.ts";
import {
  NFSE_SCHEMA_VERSION,
  NfseHttpError,
  corsHeaders,
  getAdminSupabaseClient,
  jsonResponse,
  requireSuperAdminOrServiceRole,
  resolveNfseRuntimeAmbiente,
} from "../_shared/nfseNacional.ts";

const GOVBR_ORIGIN = "https://www.gov.br";
const GOVBR_PROD_RESTRITA_URL =
  "https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/producao-restrita";
const GOVBR_DOC_ATUAL_URL =
  "https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual";
const FETCH_TIMEOUT_MS = 12_000;

function compareSemverPair(a: string, b: string): number {
  const pa = a.split(".").map((n) => parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function toAbsoluteGovBrUrl(rawHref: string, fallbackBase: string): string {
  const clean = String(rawHref || "").trim();
  if (!clean) return fallbackBase;
  if (/^https?:\/\//i.test(clean)) return clean;
  if (clean.startsWith("//")) return `https:${clean}`;
  if (clean.startsWith("/")) return `${GOVBR_ORIGIN}${clean}`;
  try {
    return new URL(clean, fallbackBase).toString();
  } catch {
    return fallbackBase;
  }
}

function extractAnchors(
  html: string,
  fallbackBase: string,
): Array<{ href: string; absUrl: string; text: string }> {
  const anchors: Array<{ href: string; absUrl: string; text: string }> = [];
  const regex = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const m of html.matchAll(regex)) {
    const href = m[1] || "";
    const text = (m[2] || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    anchors.push({
      href,
      absUrl: toAbsoluteGovBrUrl(href, fallbackBase),
      text,
    });
  }
  return anchors;
}

function normalizeVersion(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const normalized = raw.trim().replace(/[-_]/g, ".");
  return /^\d+\.\d{2}$/.test(normalized) ? normalized : null;
}

function extractVersionAndDate(input: string): { version: string | null; date: string | null } {
  const verMatch =
    input.match(/(?:^|[^a-z0-9])v(?:ers[aã]o[\s._-]*)?(\d+[._-]\d{2})(?!\d)/i) ||
    input.match(/vers[aã]o\s+(\d+\.\d{2})(?!\d)/i);
  const dateMatch = input.match(/(20\d{2}[01]\d[0-3]\d)/);
  return {
    version: normalizeVersion(verMatch?.[1]),
    date: dateMatch?.[1] ?? null,
  };
}

function parseGovBrSchemaInfo(hmlHtml: string, prodHtml: string): {
  govHmlVersion: string | null;
  govHmlDate: string | null;
  govHmlUrl: string | null;
  govProdVersion: string | null;
  govProdDate: string | null;
  govProdUrl: string | null;
} {
  // 1) Documentação Atual (Produção Oficial) — aceita hrefs relativos (/nfse/...) e absolutos, v1.02 / v1-02, com ou sem /@@download/file
  const prodAnchors = extractAnchors(prodHtml, GOVBR_DOC_ATUAL_URL);
  const prodCandidates: Array<{ version: string; date: string | null; url: string; priority: number }> = [];

  for (const a of prodAnchors) {
    const combined = `${a.href} ${a.text}`;
    const isXsdZip =
      /esquemas[-_]?xsd/i.test(combined) &&
      (/\.zip(?:\b|\/|$)/i.test(a.href) || /ESQUEMAS[_-]?XSD/i.test(a.text));
    const isAnexoDps =
      /anexo[_-]?i\b/i.test(combined) && /dps[_-]?nfse/i.test(combined);

    if (!isXsdZip && !isAnexoDps) continue;

    const fromHref = extractVersionAndDate(a.href);
    const fromText = extractVersionAndDate(a.text);
    const version = fromHref.version || fromText.version;
    const date = fromHref.date || fromText.date;
    if (version) {
      prodCandidates.push({
        version,
        date,
        url: a.absUrl,
        priority: isXsdZip ? 2 : 1,
      });
    }
  }

  for (const m of prodHtml.matchAll(
    /((?:https?:\/\/www\.gov\.br)?\/[^\s"'<>]*esquemas[-_]?xsd[-_]?v?(\d+[._-]\d{2})(?:[-_](20\d{6}))?\.zip(?:\/@@download\/file)?)/gi,
  )) {
    const version = normalizeVersion(m[2]);
    if (version) {
      prodCandidates.push({
        version,
        date: m[3] ?? null,
        url: toAbsoluteGovBrUrl(m[1], GOVBR_DOC_ATUAL_URL),
        priority: 2,
      });
    }
  }

  prodCandidates.sort((a, b) => {
    const vDiff = compareSemverPair(a.version, b.version);
    if (vDiff !== 0) return vDiff;
    const pDiff = a.priority - b.priority;
    if (pDiff !== 0) return pDiff;
    return (a.date || "").localeCompare(b.date || "");
  });

  const latestProd = prodCandidates[prodCandidates.length - 1] ?? null;

  // 2) Produção Restrita (Homologação)
  const hmlAnchors = extractAnchors(hmlHtml, GOVBR_PROD_RESTRITA_URL);
  let hmlZipUrl: string | null = null;
  let hmlZipDate: string | null = null;
  let hmlZipVersion: string | null = null;
  const hmlVersionCandidates: Array<{ version: string; date: string | null; priority: number }> = [];

  for (const a of hmlAnchors) {
    const combined = `${a.href} ${a.text}`;
    const isHmlXsdZip =
      /esquemas[-_]?xsd/i.test(combined) &&
      (/\.zip(?:\b|\/|$)/i.test(a.href) || /esquemas\s+xsd/i.test(a.text));
    const isAnexoDps =
      /anexo[_-]?i\b/i.test(combined) && /dps[_-]?nfse/i.test(combined);

    const fromHref = extractVersionAndDate(a.href);
    const fromText = extractVersionAndDate(a.text);
    const version = fromHref.version || fromText.version;
    const date = fromHref.date || fromText.date;

    if (isHmlXsdZip) {
      if (!hmlZipDate || (date && date >= hmlZipDate)) {
        hmlZipUrl = a.absUrl;
        hmlZipDate = date || hmlZipDate;
        if (version) hmlZipVersion = version;
      }
      if (version) {
        hmlVersionCandidates.push({ version, date, priority: 2 });
      }
    } else if (isAnexoDps && version) {
      hmlVersionCandidates.push({ version, date, priority: 1 });
    }
  }

  for (const m of hmlHtml.matchAll(
    /((?:https?:\/\/www\.gov\.br)?\/[^\s"'<>]*esquemas[-_]?xsd[-_]?producao[-_]?restrita(?:[-_]?v?(\d+[._-]\d{2}))?(?:[-_](20\d{6}))?\.zip(?:\/@@download\/file)?)/gi,
  )) {
    const version = normalizeVersion(m[2]);
    const date = m[3] ?? null;
    if (!hmlZipUrl) hmlZipUrl = toAbsoluteGovBrUrl(m[1], GOVBR_PROD_RESTRITA_URL);
    if (date && (!hmlZipDate || date >= hmlZipDate)) hmlZipDate = date;
    if (version) {
      hmlZipVersion = version;
      hmlVersionCandidates.push({ version, date, priority: 2 });
    }
  }

  hmlVersionCandidates.sort((a, b) => {
    const vDiff = compareSemverPair(a.version, b.version);
    if (vDiff !== 0) return vDiff;
    const pDiff = a.priority - b.priority;
    if (pDiff !== 0) return pDiff;
    return (a.date || "").localeCompare(b.date || "");
  });

  const bestHml = hmlVersionCandidates[hmlVersionCandidates.length - 1] ?? null;

  return {
    govHmlVersion: hmlZipVersion || bestHml?.version || latestProd?.version || null,
    govHmlDate: hmlZipDate || bestHml?.date || null,
    govHmlUrl: hmlZipUrl || GOVBR_PROD_RESTRITA_URL,
    govProdVersion: latestProd?.version ?? null,
    govProdDate: latestProd?.date ?? null,
    govProdUrl: latestProd?.url ?? GOVBR_DOC_ATUAL_URL,
  };
}

async function fetchHtmlWithTimeout(url: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: {
        "User-Agent": "UBT-NFSe-SchemaWatch/1.37.7",
        Accept: "text/html,application/xhtml+xml",
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ao consultar ${url}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(req) });
  }
  if (req.method !== "POST") {
    return jsonResponse(req, 405, {
      success: false,
      error: "method_not_allowed",
      message: "Use POST para verificar a versão XSD no portal gov.br/nfse.",
    });
  }

  try {
    const supabaseAdmin = getAdminSupabaseClient();
    await requireSuperAdminOrServiceRole(req, supabaseAdmin);

    const { data: cfg } = await supabaseAdmin
      .from("nfse_config_fiscal")
      .select("ambiente")
      .eq("id", 1)
      .maybeSingle();

    const runtime = resolveNfseRuntimeAmbiente(cfg?.ambiente);
    const isProd = runtime.ambiente === "producao";

    const checkedAt = new Date().toISOString();

    try {
      const [hmlHtml, prodHtml] = await Promise.all([
        fetchHtmlWithTimeout(GOVBR_PROD_RESTRITA_URL),
        fetchHtmlWithTimeout(GOVBR_DOC_ATUAL_URL),
      ]);

      const parsed = parseGovBrSchemaInfo(hmlHtml, prodHtml);
      const govHmlLabel = parsed.govHmlVersion
        ? parsed.govHmlDate
          ? `${parsed.govHmlVersion} (${parsed.govHmlDate})`
          : parsed.govHmlVersion
        : null;
      const govProdLabel = parsed.govProdVersion
        ? parsed.govProdDate
          ? `${parsed.govProdVersion} (${parsed.govProdDate})`
          : parsed.govProdVersion
        : null;

      // Em Produção compara contra schema_version_gov_prod; em Homologação compara contra schema_version_gov_hml
      const targetGovVersion = isProd ? parsed.govProdVersion : parsed.govHmlVersion;
      const targetGovDate = isProd ? parsed.govProdDate : parsed.govHmlDate;
      const targetGovLabel = isProd ? govProdLabel : govHmlLabel;
      const targetEnvLabel = isProd ? "Produção Oficial" : "Produção Restrita";
      const targetSourceUrl = isProd
        ? parsed.govProdUrl || GOVBR_DOC_ATUAL_URL
        : parsed.govHmlUrl || GOVBR_PROD_RESTRITA_URL;

      let status: "ok" | "drift_detected" | "check_error" = "ok";
      let message = `Motor UBT (v${NFSE_SCHEMA_VERSION}) sincronizado com o pacote XSD vigente de ${targetEnvLabel} (${targetGovLabel || `v${NFSE_SCHEMA_VERSION}`}).`;

      if (!targetGovVersion) {
        status = "check_error";
        message =
          `Portal gov.br/nfse respondeu, mas não foi possível extrair a versão do pacote esquemas-xsd-*.zip de ${targetEnvLabel}.`;
      } else if (compareSemverPair(targetGovVersion, NFSE_SCHEMA_VERSION) !== 0) {
        status = "drift_detected";
        message = `Divergência detectada (${targetEnvLabel}): portal gov.br/nfse publicou XSD v${targetGovVersion}${
          targetGovDate ? ` (${targetGovDate})` : ""
        }, enquanto o motor ativo está em v${NFSE_SCHEMA_VERSION}.`;
      }

      await supabaseAdmin
        .from("nfse_config_fiscal")
        .update({
          schema_version_backend: NFSE_SCHEMA_VERSION,
          schema_version_gov_hml: govHmlLabel,
          schema_version_gov_prod: govProdLabel,
          schema_watch_status: status,
          schema_watch_message: message,
          schema_watch_source_url: targetSourceUrl,
          schema_checked_at: checkedAt,
        })
        .eq("id", 1);

      return jsonResponse(req, 200, {
        success: true,
        ambiente: runtime.ambiente,
        schema_version_backend: NFSE_SCHEMA_VERSION,
        schema_version_gov_hml: govHmlLabel,
        schema_version_gov_prod: govProdLabel,
        schema_watch_status: status,
        schema_watch_message: message,
        schema_watch_source_url: targetSourceUrl,
        schema_checked_at: checkedAt,
      });
    } catch (fetchErr) {
      const errMsg =
        fetchErr instanceof Error
          ? fetchErr.message.slice(0, 400)
          : "Falha ao consultar portal gov.br/nfse.";

      await supabaseAdmin
        .from("nfse_config_fiscal")
        .update({
          schema_version_backend: NFSE_SCHEMA_VERSION,
          schema_watch_status: "check_error",
          schema_watch_message: `Portal gov.br/nfse indisponível ou timeout: ${errMsg}`,
          schema_watch_source_url: GOVBR_PROD_RESTRITA_URL,
          schema_checked_at: checkedAt,
        })
        .eq("id", 1);

      return jsonResponse(req, 200, {
        success: true,
        schema_version_backend: NFSE_SCHEMA_VERSION,
        schema_watch_status: "check_error",
        schema_watch_message: `Portal gov.br/nfse indisponível ou timeout: ${errMsg}`,
        schema_watch_source_url: GOVBR_PROD_RESTRITA_URL,
        schema_checked_at: checkedAt,
      });
    }
  } catch (err) {
    if (err instanceof NfseHttpError) {
      return jsonResponse(req, err.status, {
        success: false,
        error: err.code,
        message: err.message,
      });
    }
    return jsonResponse(req, 500, {
      success: false,
      error: "schema_watch_internal_error",
      message: "Erro interno ao verificar versão XSD no portal gov.br/nfse.",
    });
  }
});
