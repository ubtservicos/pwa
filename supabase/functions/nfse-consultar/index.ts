import { serve } from "https://deno.land/std@0.208.0/http/server.ts";
import {
  NfseHttpError,
  SEFIN_PRODUCAO_RESTRITA_BASE,
  assertHomologacaoAmbiente,
  corsHeaders,
  createMtlsHttpClient,
  extractNumeroNfseFromXml,
  extractSefinError,
  fetchDanfsePdfMtls,
  getAdminSupabaseClient,
  gunzipBase64ToString,
  jsonResponse,
  loadCertificateA1FromEnv,
  onlyDigits,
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

  let httpClient: Deno.HttpClient | null = null;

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
    let chaveAcesso = body.chave_acesso ? onlyDigits(body.chave_acesso) : "";

    let emissaoRow: Record<string, unknown> | null = null;
    if (emissaoId) {
      const { data } = await supabaseAdmin
        .from("nfse_emissoes")
        .select("*")
        .eq("id", emissaoId)
        .maybeSingle();
      emissaoRow = data;
      if (data?.chave_acesso) {
        chaveAcesso = onlyDigits(data.chave_acesso);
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

    httpClient = createMtlsHttpClient(cert.certPem, cert.keyPem);

    const sefinRes = await fetch(`${SEFIN_PRODUCAO_RESTRITA_BASE}/nfse/${chaveAcesso}`, {
      method: "GET",
      headers: { Accept: "application/json" },
      // @ts-ignore Deno mTLS client
      client: httpClient,
    });

    const rawText = await sefinRes.text();
    let parsedJson: Record<string, unknown> | null = null;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      parsedJson = { raw_body: rawText.slice(0, 4000) };
    }

    if (!sefinRes.ok) {
      const sefinErr = extractSefinError(parsedJson, sefinRes.status);
      return jsonResponse(req, 422, {
        success: false,
        error: sefinErr.code,
        message: sefinErr.message,
        sefin_status: sefinRes.status,
      });
    }

    const safePrefix = `homologacao/${String(emissaoRow?.dps_id || chaveAcesso)}`;
    let xmlNfsePath = (emissaoRow?.xml_nfse_path as string | null) ?? null;
    let numeroNfse = (emissaoRow?.numero_nfse as string | null) ?? null;

    if (!xmlNfsePath && typeof parsedJson?.nfseXmlGZipB64 === "string" && parsedJson.nfseXmlGZipB64) {
      try {
        const nfseXml = await gunzipBase64ToString(parsedJson.nfseXmlGZipB64);
        numeroNfse = numeroNfse || extractNumeroNfseFromXml(nfseXml);
        xmlNfsePath = await uploadNfseDocToStorage(
          supabaseAdmin,
          `${safePrefix}/nfse.xml`,
          nfseXml,
          "application/xml",
        );
      } catch (e) {
        console.error("[nfse-consultar] erro ao descompactar nfseXmlGZipB64:", e);
      }
    }

    let danfsePdfPath = (emissaoRow?.danfse_pdf_path as string | null) ?? null;
    if (!danfsePdfPath) {
      const pdfBytes = await fetchDanfsePdfMtls(chaveAcesso, httpClient);
      if (pdfBytes) {
        danfsePdfPath = await uploadNfseDocToStorage(
          supabaseAdmin,
          `${safePrefix}/danfse.pdf`,
          pdfBytes,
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
      danfse_synced: Boolean(danfsePdfPath),
    });
  } catch (err) {
    if (err instanceof NfseHttpError) {
      return jsonResponse(req, err.status, {
        success: false,
        error: err.code,
        message: err.message,
      });
    }
    console.error("[nfse-consultar] unexpected error");
    return jsonResponse(req, 500, {
      success: false,
      error: "internal_error",
      message: "Erro interno ao consultar NFS-e na SEFIN.",
    });
  } finally {
    if (httpClient) {
      try {
        httpClient.close();
      } catch {
        // ignore
      }
    }
  }
});
