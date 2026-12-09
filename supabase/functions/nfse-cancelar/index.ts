import { serve } from "https://deno.land/std@0.208.0/http/server.ts";
import {
  NFSE_CHAVE_ACESSO_RE,
  NFSE_XML_CONTENT_TYPE,
  NfseHttpError,
  buildCancelEventXmlForSigning,
  corsHeaders,
  downloadTextFromNfseDocs,
  extractSefinError,
  getAdminSupabaseClient,
  gzipStringToBase64,
  jsonResponse,
  loadCertificateA1FromEnv,
  mtlsRequest,
  normalizeChaveAcesso,
  recordSchemaDriftIfDetected,
  requireSuperAdminOrServiceRole,
  resolveNfseRuntimeAmbiente,
  signCancelEventXml,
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
      message: "Use POST para cancelar NFS-e.",
    });
  }

  try {
    const supabaseAdmin = getAdminSupabaseClient();
    const caller = await requireSuperAdminOrServiceRole(req, supabaseAdmin);

    const { data: cfg, error: cfgErr } = await supabaseAdmin
      .from("nfse_config_fiscal")
      .select(
        "ambiente, emitente_cnpj, emitente_razao_social, emitente_inscricao_municipal, emitente_codigo_municipio_ibge, emitente_uf, aliquota_simples_nacional, codigo_tributacao_nacional, codigo_nbs",
      )
      .eq("id", 1)
      .single();

    if (cfgErr || !cfg) {
      throw new NfseHttpError(500, "missing_fiscal_config", "Configuração fiscal ausente.");
    }

    const runtime = resolveNfseRuntimeAmbiente(cfg.ambiente);

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      throw new NfseHttpError(400, "invalid_body", "Corpo JSON inválido.");
    }

    const emissaoId = String(body.emissao_id || "").trim();
    const motivo = String(body.motivo || "").trim();
    const codigoMotivoRaw = String(body.codigo_motivo || "2").trim();
    const codigoMotivo: "1" | "2" | "9" =
      codigoMotivoRaw === "1" || codigoMotivoRaw === "9" ? codigoMotivoRaw : "2";

    if (!emissaoId) {
      throw new NfseHttpError(400, "missing_emissao_id", "emissao_id obrigatório.");
    }
    if (motivo.length < 15) {
      throw new NfseHttpError(
        400,
        "invalid_motivo",
        "Justificativa de cancelamento deve conter no mínimo 15 caracteres.",
      );
    }

    const { data: emissao, error: emissaoErr } = await supabaseAdmin
      .from("nfse_emissoes")
      .select("*")
      .eq("id", emissaoId)
      .maybeSingle();

    if (emissaoErr || !emissao) {
      throw new NfseHttpError(404, "emissao_not_found", "Emissão NFS-e não encontrada.");
    }
    if (emissao.status === "cancelled") {
      return jsonResponse(req, 200, {
        success: true,
        idempotent: true,
        emissao,
      });
    }
    if (emissao.status !== "authorized" || !emissao.chave_acesso) {
      throw new NfseHttpError(
        409,
        "cannot_cancel_status",
        "Apenas notas autorizadas com chave de acesso podem ser canceladas.",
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

    const chaveAcesso = normalizeChaveAcesso(emissao.chave_acesso);
    if (!NFSE_CHAVE_ACESSO_RE.test(chaveAcesso)) {
      throw new NfseHttpError(
        400,
        "invalid_chave_acesso",
        `Chave de acesso NFS-e inválida (${chaveAcesso.length} caracteres; esperado 50 alfanuméricos [0-9A-Z]).`,
      );
    }
    const evtBuild = buildCancelEventXmlForSigning({
      ambiente: cfg.ambiente,
      chaveAcesso,
      cnpjAutor: cfg.emitente_cnpj,
      motivo,
      codigoMotivo,
    });

    const signedEventXml = signCancelEventXml(evtBuild, cert);
    const pedidoRegistroEventoXmlGZipB64 = gzipStringToBase64(signedEventXml);

    await uploadNfseDocToStorage(
      supabaseAdmin,
      `${runtime.storagePrefix}/${emissao.dps_id}/cancelamento_e101101.xml`,
      signedEventXml,
      NFSE_XML_CONTENT_TYPE,
    );

    const sefinRes = await mtlsRequest(
      {
        url: `${runtime.sefinBaseUrl}/nfse/${chaveAcesso}/eventos`,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ pedidoRegistroEventoXmlGZipB64 }),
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
      await recordSchemaDriftIfDetected(supabaseAdmin, sefinErr);
      return jsonResponse(req, 422, {
        success: false,
        error: sefinErr.code,
        message: sefinErr.message,
      });
    }

    const cancelledAt = new Date().toISOString();

    // Regera DANFSe PDF local com carimbo "NOTA CANCELADA" + motivo e data
    let danfsePdfPath = (emissao.danfse_pdf_path as string | null) ?? null;
    try {
      const nfseXmlText = await downloadTextFromNfseDocs(supabaseAdmin, emissao.xml_nfse_path);
      const danfseData = parseNfseXmlForDanfse(nfseXmlText, {
        ambiente: String(emissao.ambiente || cfg.ambiente || "homologacao"),
        status: "cancelled",
        numeroNfse: emissao.numero_nfse,
        chaveAcesso,
        serieDps: emissao.serie_dps,
        numeroDps: emissao.numero_dps,
        dataEmissaoIso: emissao.created_at,
        emitenteRazaoSocial: cfg.emitente_razao_social || "UBT PLATAFORMA DIGITAL LTDA",
        emitenteCnpj: cfg.emitente_cnpj,
        emitenteIm: cfg.emitente_inscricao_municipal || null,
        emitenteUf: cfg.emitente_uf || "SP",
        emitenteCodigoIbge: cfg.emitente_codigo_municipio_ibge || "3555406",
        tomadorTipo: emissao.tomador_tipo,
        tomadorDocumento: emissao.tomador_documento,
        tomadorNome: emissao.tomador_nome,
        tomadorEmail: emissao.tomador_email,
        codigoTributacaoNacional:
          emissao.codigo_tributacao_nacional || cfg.codigo_tributacao_nacional || "100202",
        codigoNbs: emissao.codigo_nbs || cfg.codigo_nbs || "102010000",
        descricaoServico: emissao.descricao_servico,
        valorServico: Number(emissao.valor_servico_nfse ?? 0),
        valorLiquido: Number(emissao.valor_servico_nfse ?? 0),
        aliquotaSimplesNacional: Number(cfg.aliquota_simples_nacional ?? 6),
        cancelamentoMotivo: motivo,
        canceladoEm: cancelledAt,
      });
      const cancelledPdfBytes = generateLocalDanfsePdf(danfseData);
      danfsePdfPath = await uploadNfseDocToStorage(
        supabaseAdmin,
        `${runtime.storagePrefix}/${emissao.dps_id}/danfse.pdf`,
        cancelledPdfBytes,
        "application/pdf",
      );
    } catch (pdfErr) {
      console.error("[nfse-cancelar] falha ao regerar DANFSe PDF cancelada:", pdfErr);
    }

    const { data: cancelledRow } = await supabaseAdmin
      .from("nfse_emissoes")
      .update({
        status: "cancelled",
        danfse_pdf_path: danfsePdfPath,
        cancelamento_motivo: motivo,
        cancelado_em: cancelledAt,
        cancelado_por: caller.userId,
        resposta_bruta: {
          ...(typeof emissao.resposta_bruta === "object" && emissao.resposta_bruta
            ? emissao.resposta_bruta
            : {}),
          cancelamento_e101101: parsedJson,
        },
      })
      .eq("id", emissao.id)
      .select("*")
      .single();

    return jsonResponse(req, 200, {
      success: true,
      emissao: cancelledRow || emissao,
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
    console.error("[nfse-cancelar] unexpected error");
    return jsonResponse(req, 500, {
      success: false,
      error: "internal_error",
      message: `Erro interno ao registrar evento de cancelamento (e101101): ${safeMsg}`,
    });
  }
});
