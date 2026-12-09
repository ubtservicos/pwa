import { serve } from "https://deno.land/std@0.208.0/http/server.ts";
import {
  NFSE_CHAVE_ACESSO_RE,
  NFSE_XML_CONTENT_TYPE,
  NfseHttpError,
  SEFIN_PRODUCAO_RESTRITA_BASE,
  assertHomologacaoAmbiente,
  corsHeaders,
  extractNumeroNfseFromXml,
  extractSefinError,
  fetchDanfsePdfMtlsDetailed,
  getAdminSupabaseClient,
  gunzipBase64ToString,
  jsonResponse,
  loadCertificateA1FromEnv,
  mtlsRequest,
  normalizeChaveAcesso,
  requireSuperAdminOrServiceRole,
  uploadNfseDocToStorage,
} from "../_shared/nfseNacional.ts";

serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(req) });
  }
  if (req.method !== "POST") {
    return jsonResponse(req, 405, {
      success: false,
      error: "method_not_allowed",
      message: "Use POST para consultar NFS-e.",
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

    assertHomologacaoAmbiente(cfg?.ambiente);

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      throw new NfseHttpError(400, "invalid_body", "Corpo JSON inválido.");
    }

    const emissaoId = body.emissao_id ? String(body.emissao_id).trim() : null;
    let chaveAcesso = body.chave_acesso ? normalizeChaveAcesso(body.chave_acesso) : "";

    let emissaoRow: Record<string, unknown> | null = null;
    if (emissaoId) {
      const { data } = await supabaseAdmin
        .from("nfse_emissoes")
        .select("*")
        .eq("id", emissaoId)
        .maybeSingle();
      emissaoRow = data;
      if (data?.chave_acesso) {
        chaveAcesso = normalizeChaveAcesso(data.chave_acesso);
      }
    } else if (chaveAcesso) {
      const { data } = await supabaseAdmin
        .from("nfse_emissoes")
        .select("*")
        .eq("chave_acesso", chaveAcesso)
        .maybeSingle();
      emissaoRow = data;
    }

    if (!chaveAcesso) {
      throw new NfseHttpError(
        400,
        "missing_chave_acesso",
        "Chave de acesso ausente para reconsulta na SEFIN.",
      );
    }
    if (!NFSE_CHAVE_ACESSO_RE.test(chaveAcesso)) {
      throw new NfseHttpError(
        400,
        "invalid_chave_acesso",
        `Chave de acesso inválida (${chaveAcesso.length} caracteres; esperado 50 alfanuméricos [0-9A-Z]).`,
      );
    }

    const cert = loadCertificateA1FromEnv();
    if (!cert.configured) {
      return jsonResponse(req, 412, {
        success: false,
        configured: false,
        error: "certificate_not_configured",
        missing_secrets: cert.missingSecrets,
        message: "Certificado A1 não configurado via Secrets.",
      });
    }

    const sefinRes = await mtlsRequest(
      {
        url: `${SEFIN_PRODUCAO_RESTRITA_BASE}/nfse/${chaveAcesso}`,
        method: "GET",
        headers: { Accept: "application/json" },
        timeoutMs: 20_000,
      },
      cert,
    );

    let parsedJson: Record<string, unknown> | null = null;
    try {
      parsedJson = JSON.parse(sefinRes.bodyText);
    } catch {
      parsedJson = { raw_body: sefinRes.bodyText.slice(0, 4000) };
    }

    if (!sefinRes.ok) {
      const sefinErr = extractSefinError(parsedJson, sefinRes.status);
      return jsonResponse(req, 422, {
        success: false,
        error: sefinErr.code,
        message: sefinErr.message,
        sefin_status: sefinRes.status,
        transport: sefinRes.transport,
        elapsed_ms: sefinRes.elapsedMs,
      });
    }

    const safePrefix = `homologacao/${String(emissaoRow?.dps_id || chaveAcesso)}`;
    let xmlNfsePath = (emissaoRow?.xml_nfse_path as string | null) ?? null;
    let numeroNfse = (emissaoRow?.numero_nfse as string | null) ?? null;

    if (typeof parsedJson?.nfseXmlGZipB64 === "string" && parsedJson.nfseXmlGZipB64) {
      try {
        const nfseXml = gunzipBase64ToString(parsedJson.nfseXmlGZipB64);
        numeroNfse = numeroNfse || extractNumeroNfseFromXml(nfseXml);
        xmlNfsePath = await uploadNfseDocToStorage(
          supabaseAdmin,
          `${safePrefix}/nfse.xml`,
          nfseXml,
          NFSE_XML_CONTENT_TYPE,
        );
      } catch (e) {
        console.error("[nfse-consultar] erro ao descompactar nfseXmlGZipB64:", e);
      }
    }

    let danfsePdfPath = (emissaoRow?.danfse_pdf_path as string | null) ?? null;
    let danfseStatus: number | null = null;
    let danfseErrorPreview: string | null = null;
    let danfseAttempts: unknown[] | null = null;
    if (!danfsePdfPath) {
      const danfseRes = await fetchDanfsePdfMtlsDetailed(chaveAcesso, cert);
      danfseStatus = danfseRes.status;
      danfseErrorPreview = danfseRes.errorPreview ?? null;
      danfseAttempts = danfseRes.attempts;
      if (danfseRes.bytes) {
        danfsePdfPath = await uploadNfseDocToStorage(
          supabaseAdmin,
          `${safePrefix}/danfse.pdf`,
          danfseRes.bytes,
          "application/pdf",
        );
      }
    }

    let updatedRow = emissaoRow;
    if (emissaoRow?.id) {
      const { data: synced } = await supabaseAdmin
        .from("nfse_emissoes")
        .update({
          xml_nfse_path: xmlNfsePath,
          danfse_pdf_path: danfsePdfPath,
          numero_nfse: numeroNfse,
          resposta_bruta: parsedJson,
        })
        .eq("id", emissaoRow.id)
        .select("*")
        .single();
      if (synced) updatedRow = synced;
    }

    return jsonResponse(req, 200, {
      success: true,
      emissao: updatedRow,
      sefin_status: sefinRes.status,
      transport: sefinRes.transport,
      elapsed_ms: sefinRes.elapsedMs,
      danfse_synced: Boolean(danfsePdfPath),
      ...(danfseStatus !== null ? { danfse_status: danfseStatus } : {}),
      ...(danfseErrorPreview ? { danfse_error_preview: danfseErrorPreview } : {}),
      ...(danfseAttempts ? { danfse_attempts: danfseAttempts } : {}),
    });
  } catch (err) {
    if (err instanceof NfseHttpError) {
      return jsonResponse(req, err.status, {
        success: false,
        error: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      });
    }
    const safeMsg = err instanceof Error ? err.message.slice(0, 300) : "Erro interno.";
    console.error("[nfse-consultar] unexpected error");
    return jsonResponse(req, 500, {
      success: false,
      error: "internal_error",
      message: `Erro interno ao consultar NFS-e na SEFIN: ${safeMsg}`,
    });
  }
});
