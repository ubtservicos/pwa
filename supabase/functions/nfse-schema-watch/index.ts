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

function parseGovBrSchemaInfo(hmlHtml: string, prodHtml: string): {
  govHmlVersion: string | null;
  govHmlDate: string | null;
  govHmlUrl: string | null;
  govProdVersion: string | null;
  govProdDate: string | null;
  govProdUrl: string | null;
} {
  // 1) Produção Restrita (Homologação) — extrair estritamente de esquemas-xsd-* ou anexo_i-...-dps_nfse-... (nunca de manuais 2.1/1.4)
  const hmlZipMatch = hmlHtml.match(
    /https?:\/\/[^\s"'<>]+esquemas-xsd-producao-restrita(?:-v?(\d+[.-]\d{2}))?-(\d{8})\.zip/i,
  );
  const hmlVerMatches = Array.from(
    hmlHtml.matchAll(
      /(?:esquemas-xsd[^\s"'<>]*v(\d+[.-]\d{2})|anexo_i[^\s"'<>]*dps_nfse[^\s"'<>]*v(\d+[.-]\d{2}))/gi,
    ),
  )
    .map((m) => (m[1] || m[2] || "").replace("-", "."))
    .filter((v) => /^\d+\.\d{2}$/.test(v));

  let govHmlVersion: string | null = hmlZipMatch?.[1]
    ? hmlZipMatch[1].replace("-", ".")
    : null;
  if (!govHmlVersion && hmlVerMatches.length > 0) {
    hmlVerMatches.sort(compareSemverPair);
    govHmlVersion = hmlVerMatches[hmlVerMatches.length - 1];
  }
  const govHmlDate = hmlZipMatch?.[2] ?? null;
  const govHmlUrl = hmlZipMatch?.[0] ?? GOVBR_PROD_RESTRITA_URL;

  // 2) Documentação Atual (Produção)
  const prodZipMatches = Array.from(
    prodHtml.matchAll(
      /(https?:\/\/[^\s"'<>]+esquemas-xsd-v(\d+\.\d+)-(\d{8})\.zip)/gi,
    ),
  ).map((m) => ({
    url: m[1],
    version: m[2],
    date: m[3],
  }));

  prodZipMatches.sort((a, b) => {
    const vDiff = compareSemverPair(a.version, b.version);
    if (vDiff !== 0) return vDiff;
    return a.date.localeCompare(b.date);
  });

  const latestProd = prodZipMatches[prodZipMatches.length - 1] ?? null;

  return {
    govHmlVersion: govHmlVersion || latestProd?.version || null,
    govHmlDate,
    govHmlUrl,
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
