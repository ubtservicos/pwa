import { serve } from "https://deno.land/std@0.208.0/http/server.ts";
import {
  NFSE_CHAVE_ACESSO_RE,
  NFSE_XML_CONTENT_TYPE,
  NfseHttpError,
  SEFIN_PRODUCAO_RESTRITA_BASE,
  assertHomologacaoAmbiente,
  buildCancelEventXmlForSigning,
  corsHeaders,
  extractSefinError,
  getAdminSupabaseClient,
  gzipStringToBase64,
  jsonResponse,
  loadCertificateA1FromEnv,
  mtlsRequest,
  normalizeChaveAcesso,
  requireSuperAdminOrServiceRole,
  signCancelEventXml,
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
      message: "Use POST para cancelar NFS-e.",
    });
  }

  try {
    const supabaseAdmin = getAdminSupabaseClient();
    const caller = await requireSuperAdminOrServiceRole(req, supabaseAdmin);

    const { data: cfg, error: cfgErr } = await supabaseAdmin
      .from("nfse_config_fiscal")
      .select("ambiente, emitente_cnpj")
      .eq("id", 1)
      .single();

    if (cfgErr || !cfg) {
      throw new NfseHttpError(500, "missing_fiscal_config", "Configuração fiscal ausente.");
    }

    assertHomologacaoAmbiente(cfg.ambiente);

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
      `homologacao/${emissao.dps_id}/cancelamento_e101101.xml`,
      signedEventXml,
      NFSE_XML_CONTENT_TYPE,
    );

    const sefinRes = await mtlsRequest(
      {
        url: `${SEFIN_PRODUCAO_RESTRITA_BASE}/nfse/${chaveAcesso}/eventos`,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ pedidoRegistroEventoXmlGZipB64 }),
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
      });
    }

    const cancelledAt = new Date().toISOString();
    const { data: cancelledRow } = await supabaseAdmin
      .from("nfse_emissoes")
      .update({
        status: "cancelled",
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
