import { serve } from "https://deno.land/std@0.208.0/http/server.ts";
import {
  NFSE_CHAVE_ACESSO_RE,
  NFSE_XML_CONTENT_TYPE,
  NfseHttpError,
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
  resolveNfseRuntimeAmbiente,
  uploadNfseDocToStorage,
} from "../_shared/nfseNacional.ts";
import {
  generateLocalDanfsePdf,
  parseNfseXmlForDanfse,
} from "../_shared/danfsePdfGenerator.ts";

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
      .select(
        "ambiente, emitente_cnpj, emitente_razao_social, emitente_inscricao_municipal, emitente_codigo_municipio_ibge, emitente_uf, aliquota_simples_nacional, codigo_tributacao_nacional, codigo_nbs",
      )
      .eq("id", 1)
      .maybeSingle();

    const runtime = resolveNfseRuntimeAmbiente(cfg?.ambiente);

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
        url: `${runtime.sefinBaseUrl}/nfse/${chaveAcesso}`,
        method: "GET",
        headers: { Accept: "application/json" },
        timeoutMs: 20_000,
        expectedAmbiente: runtime.ambiente,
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

    const safePrefix = `${runtime.storagePrefix}/${String(emissaoRow?.dps_id || chaveAcesso)}`;
    let xmlNfsePath = (emissaoRow?.xml_nfse_path as string | null) ?? null;
    let nfseXmlText: string | null = null;
    let numeroNfse = (emissaoRow?.numero_nfse as string | null) ?? null;

    if (typeof parsedJson?.nfseXmlGZipB64 === "string" && parsedJson.nfseXmlGZipB64) {
      try {
        nfseXmlText = gunzipBase64ToString(parsedJson.nfseXmlGZipB64);
        numeroNfse = numeroNfse || extractNumeroNfseFromXml(nfseXmlText);
        xmlNfsePath = await uploadNfseDocToStorage(
          supabaseAdmin,
          `${safePrefix}/nfse.xml`,
          nfseXmlText,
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
    let danfseSource: "adn_remote" | "local_xml_pdf" | "existing" = danfsePdfPath
      ? "existing"
      : "local_xml_pdf";

    const shouldRegenerateDanfse =
      !danfsePdfPath || String(emissaoRow?.status || "") === "cancelled";

    if (shouldRegenerateDanfse) {
      let pdfBytes: Uint8Array | null = null;
      if (String(emissaoRow?.status || "") !== "cancelled") {
        const danfseRes = await fetchDanfsePdfMtlsDetailed(chaveAcesso, cert, runtime.ambiente);
        danfseStatus = danfseRes.status;
        danfseErrorPreview = danfseRes.errorPreview ?? null;
        danfseAttempts = danfseRes.attempts;
        if (danfseRes.bytes) {
          pdfBytes = danfseRes.bytes;
          danfseSource = "adn_remote";
        }
      }
      if (!pdfBytes) {
        try {
          const danfseData = parseNfseXmlForDanfse(nfseXmlText, {
            ambiente: String(emissaoRow?.ambiente || cfg?.ambiente || "homologacao"),
            status: String(emissaoRow?.status || "authorized"),
            numeroNfse,
            chaveAcesso,
            serieDps: (emissaoRow?.serie_dps as string | null) ?? "900",
            numeroDps: (emissaoRow?.numero_dps as number | null) ?? null,
            dataEmissaoIso: (emissaoRow?.created_at as string | null) ?? null,
            emitenteRazaoSocial: cfg?.emitente_razao_social || "UBT PLATAFORMA DIGITAL LTDA",
            emitenteCnpj: cfg?.emitente_cnpj || "68394558000132",
            emitenteIm: cfg?.emitente_inscricao_municipal || null,
            emitenteUf: cfg?.emitente_uf || "SP",
            emitenteCodigoIbge: cfg?.emitente_codigo_municipio_ibge || "3555406",
            tomadorTipo: (emissaoRow?.tomador_tipo as string | null) ?? "cpf",
            tomadorDocumento: (emissaoRow?.tomador_documento as string | null) ?? null,
            tomadorNome: (emissaoRow?.tomador_nome as string | null) ?? null,
            tomadorEmail: (emissaoRow?.tomador_email as string | null) ?? null,
            codigoTributacaoNacional:
              (emissaoRow?.codigo_tributacao_nacional as string | null) ||
              cfg?.codigo_tributacao_nacional ||
              "100202",
            codigoNbs: (emissaoRow?.codigo_nbs as string | null) || cfg?.codigo_nbs || "102010000",
            descricaoServico: (emissaoRow?.descricao_servico as string | null) ?? "",
            valorServico: Number(emissaoRow?.valor_servico_nfse ?? 0),
            valorLiquido: Number(emissaoRow?.valor_servico_nfse ?? 0),
            aliquotaSimplesNacional: Number(cfg?.aliquota_simples_nacional ?? 6),
            cancelamentoMotivo: (emissaoRow?.cancelamento_motivo as string | null) ?? null,
            canceladoEm: (emissaoRow?.cancelado_em as string | null) ?? null,
          });
          pdfBytes = generateLocalDanfsePdf(danfseData);
          danfseSource = "local_xml_pdf";
        } catch (pdfErr) {
          console.error("[nfse-consultar] falha ao gerar DANFSe PDF local:", pdfErr);
        }
      }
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
      transport: sefinRes.transport,
      elapsed_ms: sefinRes.elapsedMs,
      danfse_synced: Boolean(danfsePdfPath),
      danfse_source: danfseSource,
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
