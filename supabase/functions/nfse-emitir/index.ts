import { serve } from "https://deno.land/std@0.208.0/http/server.ts";
import {
  NfseHttpError,
  SEFIN_PRODUCAO_RESTRITA_BASE,
  assertHomologacaoAmbiente,
  buildDpsXmlForSigning,
  calculateNfseBase,
  corsHeaders,
  createMtlsHttpClient,
  extractNumeroNfseFromXml,
  extractSefinError,
  fetchDanfsePdfMtls,
  getAdminSupabaseClient,
  gunzipBase64ToString,
  gzipStringToBase64,
  jsonResponse,
  loadCertificateA1FromEnv,
  onlyDigits,
  requireSuperAdminOrServiceRole,
  signDpsXml,
  uploadNfseDocToStorage,
} from "../_shared/nfseNacional.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(req) });
  }
  if (req.method !== "POST") {
    return jsonResponse(req, 405, {
      success: false,
      error: "method_not_allowed",
      message: "Use POST para emitir NFS-e.",
    });
  }

  let httpClient: Deno.HttpClient | null = null;

  try {
    const supabaseAdmin = getAdminSupabaseClient();
    const caller = await requireSuperAdminOrServiceRole(req, supabaseAdmin);

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      throw new NfseHttpError(400, "invalid_body", "Corpo da requisição JSON inválido.");
    }

    const { data: cfg, error: cfgErr } = await supabaseAdmin
      .from("nfse_config_fiscal")
      .select("*")
      .eq("id", 1)
      .single();

    if (cfgErr || !cfg) {
      throw new NfseHttpError(
        500,
        "missing_fiscal_config",
        "Configuração fiscal nfse_config_fiscal não encontrada.",
      );
    }

    assertHomologacaoAmbiente(cfg.ambiente);

    const idempotencyKey = String(body.idempotency_key || "").trim();
    const origemTipo = String(body.origem_tipo || "manual_teste").trim();
    const origemIdRaw = body.origem_id ? String(body.origem_id).trim() : null;
    const origemId = origemIdRaw && UUID_RE.test(origemIdRaw) ? origemIdRaw : null;
    const categoria = String(body.categoria || "").trim();
    const tomadorTipo = String(body.tomador_tipo || "").trim().toLowerCase();
    const tomadorDocumento = onlyDigits(body.tomador_documento);
    const tomadorNome = String(body.tomador_nome || "").trim();
    const tomadorEmail = body.tomador_email ? String(body.tomador_email).trim() : null;
    const descricaoComplementar = body.descricao_complementar
      ? String(body.descricao_complementar).trim()
      : "";

    if (!idempotencyKey || idempotencyKey.length < 4) {
      throw new NfseHttpError(400, "invalid_idempotency_key", "idempotency_key obrigatório.");
    }
    if (!categoria) {
      throw new NfseHttpError(400, "invalid_categoria", "Categoria obrigatória.");
    }
    if (tomadorTipo !== "cpf" && tomadorTipo !== "cnpj") {
      throw new NfseHttpError(400, "invalid_tomador_tipo", "tomador_tipo deve ser 'cpf' ou 'cnpj'.");
    }
    if (tomadorTipo === "cpf" && tomadorDocumento.length !== 11) {
      throw new NfseHttpError(400, "invalid_tomador_cpf", "CPF do tomador deve ter 11 dígitos.");
    }
    if (tomadorTipo === "cnpj" && tomadorDocumento.length !== 14) {
      throw new NfseHttpError(400, "invalid_tomador_cnpj", "CNPJ do tomador deve ter 14 dígitos.");
    }
    if (tomadorNome.length < 2) {
      throw new NfseHttpError(400, "invalid_tomador_nome", "Nome/Razão Social do tomador obrigatório.");
    }

    // 1) Idempotência: nunca duplicar nota já autorizada
    const { data: existingRow } = await supabaseAdmin
      .from("nfse_emissoes")
      .select("*")
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();

    if (existingRow && existingRow.status === "authorized") {
      return jsonResponse(req, 200, {
        success: true,
        idempotent: true,
        emissao: existingRow,
      });
    }

    // 2) Regra de base de cálculo blindada (Arte & Cultura / 0% isento; frete nunca entra na base)
    const taxaPct =
      body.taxa_intermediacao_pct !== undefined && body.taxa_intermediacao_pct !== null
        ? Number(body.taxa_intermediacao_pct)
        : Number(cfg.taxa_intermediacao_padrao_pct);

    const baseCalc = calculateNfseBase({
      categoria,
      categoriasIsentas: Array.isArray(cfg.categorias_isentas)
        ? cfg.categorias_isentas
        : ["arte_cultura"],
      valorTransacaoBruta: Number(body.valor_transacao_bruta ?? 0),
      valorFreteRetido: Number(body.valor_frete_retido ?? 0),
      taxaIntermediacaoPct: taxaPct,
      valorServicoNfseOverride:
        body.valor_servico_nfse !== undefined && body.valor_servico_nfse !== null
          ? Number(body.valor_servico_nfse)
          : null,
    });

    if (baseCalc.exempt) {
      return jsonResponse(req, 200, {
        success: true,
        skipped: true,
        reason: "skipped_exempt",
        categoria: baseCalc.categoriaNormalizada,
        message:
          "Operação isenta de NFS-e (categoria sem taxa de intermediação UBT ou valor zerado).",
      });
    }

    // 3) Carregar Certificado A1 exclusivamente via Secrets em memória
    const cert = loadCertificateA1FromEnv();
    if (!cert.configured) {
      return jsonResponse(req, 412, {
        success: false,
        configured: false,
        error: "certificate_not_configured",
        missing_secrets: cert.missingSecrets,
        message:
          "Certificado A1 não configurado no servidor. Suba os Secrets NFSE_CERT_PFX_B64 e NFSE_CERT_PASSWORD pelo CLI.",
      });
    }

    if (cert.alertLevel === "expired") {
      throw new NfseHttpError(
        412,
        "certificate_expired",
        "Certificado A1 vencido. Renove o certificado antes de emitir NFS-e.",
      );
    }

    // 4) Reservar número atômico de DPS
    const { data: seqData, error: seqErr } = await supabaseAdmin.rpc("nfse_next_dps_number");
    if (seqErr || !seqData) {
      throw new NfseHttpError(
        500,
        "dps_sequence_error",
        "Falha ao reservar numeração atômica da DPS.",
      );
    }

    const serieDps = String(seqData.serie_dps || cfg.serie_dps || "900");
    const numeroDps = Number(seqData.numero_dps);

    const refSuffix = [
      `Categoria: ${baseCalc.categoriaNormalizada}`,
      origemId ? `Ref: ${origemId}` : `Origem: ${origemTipo}`,
      descricaoComplementar || null,
    ]
      .filter(Boolean)
      .join(" | ");
    const descricaoServico = `${cfg.descricao_padrao} ${refSuffix}`.trim();

    // 5) Montar e assinar DPS (XML-DSig Enveloped + C14N)
    const dpsBuild = buildDpsXmlForSigning({
      ambiente: cfg.ambiente,
      emitenteCnpj: cfg.emitente_cnpj,
      emitenteInscricaoMunicipal: cfg.emitente_inscricao_municipal,
      codigoMunicipioIbge: cfg.emitente_codigo_municipio_ibge,
      serieDps,
      numeroDps,
      tomadorTipo: tomadorTipo as "cpf" | "cnpj",
      tomadorDocumento,
      tomadorNome,
      tomadorEmail,
      codigoTributacaoNacional: cfg.codigo_tributacao_nacional,
      codigoNbs: cfg.codigo_nbs,
      descricaoServico,
      valorServicoNfse: baseCalc.valorServicoNfse,
      aliquotaSimplesNacional: Number(cfg.aliquota_simples_nacional ?? 15.5),
    });

    const signedDpsXml = signDpsXml(dpsBuild, cert);
    const dpsXmlGZipB64 = await gzipStringToBase64(signedDpsXml);

    const safePrefix = `homologacao/${dpsBuild.dpsId}`;
    const xmlDpsPath = await uploadNfseDocToStorage(
      supabaseAdmin,
      `${safePrefix}/dps.xml`,
      signedDpsXml,
      "application/xml",
    );

    // 6) Gravar registro em processing (ou atualizar tentativa anterior não-autorizada)
    const basePayload = {
      idempotency_key: idempotencyKey,
      ambiente: "homologacao",
      origem_tipo: origemTipo,
      origem_id: origemId,
      categoria: baseCalc.categoriaNormalizada,
      numero_dps: numeroDps,
      serie_dps: serieDps,
      dps_id: dpsBuild.dpsId,
      tomador_tipo: tomadorTipo,
      tomador_documento: tomadorDocumento,
      tomador_nome: tomadorNome,
      tomador_email: tomadorEmail,
      valor_transacao_bruta: baseCalc.valorTransacaoBruta,
      valor_frete_retido: baseCalc.valorFreteRetido,
      taxa_intermediacao_pct: baseCalc.taxaIntermediacaoPct,
      valor_servico_nfse: baseCalc.valorServicoNfse,
      codigo_tributacao_nacional: cfg.codigo_tributacao_nacional,
      codigo_nbs: cfg.codigo_nbs,
      descricao_servico: descricaoServico,
      status: "processing",
      xml_dps_path: xmlDpsPath,
      erro_codigo: null,
      erro_mensagem: null,
      created_by: caller.userId,
    };

    const { data: savedRow, error: saveErr } = existingRow
      ? await supabaseAdmin
          .from("nfse_emissoes")
          .update(basePayload)
          .eq("id", existingRow.id)
          .select("*")
          .single()
      : await supabaseAdmin
          .from("nfse_emissoes")
          .insert(basePayload)
          .select("*")
          .single();

    if (saveErr || !savedRow) {
      throw new NfseHttpError(
        500,
        "db_insert_error",
        saveErr?.message || "Erro ao registrar emissão em processamento.",
      );
    }

    // 7) Transmissão mTLS para SEFIN Produção Restrita (tpAmb = 2)
    httpClient = createMtlsHttpClient(cert.certPem, cert.keyPem);

    let sefinRes: Response;
    let rawResponseText = "";
    let parsedJson: Record<string, unknown> | null = null;

    try {
      sefinRes = await fetch(`${SEFIN_PRODUCAO_RESTRITA_BASE}/nfse`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ dpsXmlGZipB64 }),
        // @ts-ignore Deno mTLS client
        client: httpClient,
      });
      rawResponseText = await sefinRes.text();
      try {
        parsedJson = JSON.parse(rawResponseText);
      } catch {
        parsedJson = { raw_body: rawResponseText.slice(0, 4000) };
      }
    } catch (netErr) {
      const errMsg = netErr instanceof Error ? netErr.message : "Erro de rede/mTLS com SEFIN.";
      const { data: failedRow } = await supabaseAdmin
        .from("nfse_emissoes")
        .update({
          status: "error",
          erro_codigo: "MTLS_NETWORK_ERROR",
          erro_mensagem: errMsg.slice(0, 1000),
          resposta_bruta: { network_error: errMsg.slice(0, 1000) },
        })
        .eq("id", savedRow.id)
        .select("*")
        .single();

      return jsonResponse(req, 502, {
        success: false,
        error: "sefin_network_error",
        message: errMsg,
        emissao: failedRow || savedRow,
      });
    }

    if (!sefinRes.ok) {
      const sefinErr = extractSefinError(parsedJson, sefinRes.status);
      const nextStatus = sefinRes.status >= 400 && sefinRes.status < 500 ? "rejected" : "error";
      const { data: rejectedRow } = await supabaseAdmin
        .from("nfse_emissoes")
        .update({
          status: nextStatus,
          erro_codigo: sefinErr.code,
          erro_mensagem: sefinErr.message.slice(0, 1500),
          resposta_bruta: parsedJson,
        })
        .eq("id", savedRow.id)
        .select("*")
        .single();

      return jsonResponse(req, sefinRes.status >= 400 && sefinRes.status < 500 ? 422 : 502, {
        success: false,
        error: sefinErr.code,
        message: sefinErr.message,
        emissao: rejectedRow || savedRow,
      });
    }

    // 8) Sucesso: extrair chaveAcesso, XML da NFS-e e baixar DANFSe PDF automaticamente na ADN
    const chaveAcesso = String(
      parsedJson?.chaveAcesso || parsedJson?.chNFSe || "",
    ).trim() || null;
    const protocolo = String(
      parsedJson?.idDps || parsedJson?.protocolo || dpsBuild.dpsId,
    ).trim();

    let xmlNfsePath: string | null = null;
    let numeroNfse: string | null = parsedJson?.nNFSe ? String(parsedJson.nNFSe) : null;

    if (typeof parsedJson?.nfseXmlGZipB64 === "string" && parsedJson.nfseXmlGZipB64) {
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
        console.error("[nfse-emitir] falha ao descompactar nfseXmlGZipB64:", e);
      }
    }

    let danfsePdfPath: string | null = null;
    if (chaveAcesso) {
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

    const { data: authorizedRow } = await supabaseAdmin
      .from("nfse_emissoes")
      .update({
        status: "authorized",
        chave_acesso: chaveAcesso,
        numero_nfse: numeroNfse,
        protocolo,
        xml_nfse_path: xmlNfsePath,
        danfse_pdf_path: danfsePdfPath,
        erro_codigo: null,
        erro_mensagem: null,
        resposta_bruta: parsedJson,
      })
      .eq("id", savedRow.id)
      .select("*")
      .single();

    return jsonResponse(req, 200, {
      success: true,
      idempotent: false,
      emissao: authorizedRow || savedRow,
    });
  } catch (err) {
    if (err instanceof NfseHttpError) {
      return jsonResponse(req, err.status, {
        success: false,
        error: err.code,
        message: err.message,
      });
    }
    console.error("[nfse-emitir] unexpected error");
    return jsonResponse(req, 500, {
      success: false,
      error: "internal_error",
      message: "Erro interno ao emitir NFS-e em Produção Restrita.",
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
