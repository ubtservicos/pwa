import { serve } from "https://deno.land/std@0.208.0/http/server.ts";
import {
  NFSE_XML_CONTENT_TYPE,
  NfseHttpError,
  buildDpsId,
  buildDpsXmlForSigning,
  calculateNfseBase,
  corsHeaders,
  extractNumeroNfseFromXml,
  extractSefinError,
  fetchDanfsePdfMtls,
  getAdminSupabaseClient,
  gunzipBase64ToString,
  gzipStringToBase64,
  jsonResponse,
  loadCertificateA1FromEnv,
  mtlsRequest,
  normalizeChaveAcesso,
  onlyDigits,
  recordSchemaDriftIfDetected,
  requireSuperAdminOrServiceRole,
  resolveNfseRuntimeAmbiente,
  signDpsXml,
  uploadNfseDocToStorage,
} from "../_shared/nfseNacional.ts";
import {
  generateLocalDanfsePdf,
  parseNfseXmlForDanfse,
} from "../_shared/danfsePdfGenerator.ts";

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

    const runtime = resolveNfseRuntimeAmbiente(cfg.ambiente);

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

    // 1) Idempotência: nunca duplicar nota já autorizada; tentativas em error/rejected permitem novo disparo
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

    // 3) Carregar Certificado A1 em memória (bridge PBKDF2 nativo + cache por isolate)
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

    // 4) Reservar número atômico de DPS e PERSISTIR IMEDIATAMENTE em nfse_emissoes (status='processing')
    //    ANTES de assinatura, upload ou chamada mTLS (garante 100% de rastreabilidade mesmo em falha)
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
    const dpsId = buildDpsId({
      codigoMunicipioIbge: cfg.emitente_codigo_municipio_ibge,
      cnpjEmitente: cfg.emitente_cnpj,
      serieDps,
      numeroDps,
    });

    const refSuffix = [
      `Categoria: ${baseCalc.categoriaNormalizada}`,
      origemId ? `Ref: ${origemId}` : `Origem: ${origemTipo}`,
      descricaoComplementar || null,
    ]
      .filter(Boolean)
      .join(" | ");
    const descricaoServico = `${cfg.descricao_padrao} ${refSuffix}`.trim();

    const initialPayload = {
      idempotency_key: idempotencyKey,
      ambiente: runtime.ambiente,
      origem_tipo: origemTipo,
      origem_id: origemId,
      categoria: baseCalc.categoriaNormalizada,
      numero_dps: numeroDps,
      serie_dps: serieDps,
      dps_id: dpsId,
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
      xml_dps_path: null,
      erro_codigo: null,
      erro_mensagem: null,
      resposta_bruta: null,
      created_by: caller.userId,
    };

    const { data: savedRow, error: saveErr } = existingRow
      ? await supabaseAdmin
          .from("nfse_emissoes")
          .update(initialPayload)
          .eq("id", existingRow.id)
          .select("*")
          .single()
      : await supabaseAdmin
          .from("nfse_emissoes")
          .insert(initialPayload)
          .select("*")
          .single();

    if (saveErr || !savedRow) {
      throw new NfseHttpError(
        500,
        "db_insert_error",
        saveErr?.message || "Erro ao registrar emissão em processamento.",
      );
    }

    // 5) Daqui em diante, QUALQUER falha atualiza savedRow para status='error' com diagnóstico exato
    try {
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

      // Assinatura XML-DSig nativa (< 1ms) + GZip nativo (< 1ms)
      const signedDpsXml = signDpsXml(dpsBuild, cert);
      const dpsXmlGZipB64 = gzipStringToBase64(signedDpsXml);

      const safePrefix = `${runtime.storagePrefix}/${dpsBuild.dpsId}`;
      const xmlDpsPath = await uploadNfseDocToStorage(
        supabaseAdmin,
        `${safePrefix}/dps.xml`,
        signedDpsXml,
        NFSE_XML_CONTENT_TYPE,
      );

      if (xmlDpsPath) {
        await supabaseAdmin
          .from("nfse_emissoes")
          .update({ xml_dps_path: xmlDpsPath })
          .eq("id", savedRow.id);
      }

      // Transmissão mTLS resiliente com timeout explícito (20s) e trava de host por ambiente
      const sefinRes = await mtlsRequest(
        {
          url: `${runtime.sefinBaseUrl}/nfse`,
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({ dpsXmlGZipB64 }),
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
        const nextStatus =
          sefinRes.status >= 400 && sefinRes.status < 500 ? "rejected" : "error";
        const { data: rejectedRow } = await supabaseAdmin
          .from("nfse_emissoes")
          .update({
            status: nextStatus,
            xml_dps_path: xmlDpsPath,
            erro_codigo: sefinErr.code,
            erro_mensagem: sefinErr.message.slice(0, 1500),
            resposta_bruta: {
              ...(parsedJson || {}),
              _meta: { transport: sefinRes.transport, elapsed_ms: sefinRes.elapsedMs, http_status: sefinRes.status },
            },
          })
          .eq("id", savedRow.id)
          .select("*")
          .single();

        return jsonResponse(
          req,
          sefinRes.status >= 400 && sefinRes.status < 500 ? 422 : 502,
          {
            success: false,
            error: sefinErr.code,
            message: sefinErr.message,
            emissao: rejectedRow || savedRow,
          },
        );
      }

      // Sucesso: extrair chaveAcesso (50 chars alfanuméricos v1.02), XML da NFS-e e baixar DANFSe PDF na ADN
      const rawChave = String(parsedJson?.chaveAcesso || parsedJson?.chNFSe || "").trim();
      const chaveAcesso = rawChave ? normalizeChaveAcesso(rawChave) || rawChave : null;
      const protocolo = String(
        parsedJson?.idDps || parsedJson?.protocolo || dpsBuild.dpsId,
      ).trim();

      let xmlNfsePath: string | null = null;
      let nfseXmlText: string | null = null;
      let numeroNfse: string | null = parsedJson?.nNFSe ? String(parsedJson.nNFSe) : null;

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
          console.error("[nfse-emitir] falha ao descompactar nfseXmlGZipB64:", e);
        }
      }

      let danfsePdfPath: string | null = null;
      if (chaveAcesso) {
        let pdfBytes = await fetchDanfsePdfMtls(chaveAcesso, cert, runtime.ambiente);
        if (!pdfBytes) {
          // Fallback local oficial: gera DANFSe PDF a partir do nfse.xml autorizado
          try {
            const danfseData = parseNfseXmlForDanfse(nfseXmlText, {
              ambiente: runtime.ambiente,
              status: "authorized",
              numeroNfse,
              chaveAcesso,
              serieDps,
              numeroDps,
              emitenteRazaoSocial: cfg.emitente_razao_social,
              emitenteCnpj: cfg.emitente_cnpj,
              emitenteIm: cfg.emitente_inscricao_municipal,
              emitenteUf: cfg.emitente_uf,
              emitenteCodigoIbge: cfg.emitente_codigo_municipio_ibge,
              tomadorTipo,
              tomadorDocumento,
              tomadorNome,
              tomadorEmail,
              codigoTributacaoNacional: cfg.codigo_tributacao_nacional,
              codigoNbs: cfg.codigo_nbs,
              descricaoServico,
              valorServico: baseCalc.valorServicoNfse,
              valorLiquido: baseCalc.valorServicoNfse,
              aliquotaSimplesNacional: Number(cfg.aliquota_simples_nacional ?? 6),
            });
            pdfBytes = generateLocalDanfsePdf(danfseData);
          } catch (pdfErr) {
            console.error("[nfse-emitir] falha ao gerar DANFSe PDF local:", pdfErr);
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

      const { data: authorizedRow } = await supabaseAdmin
        .from("nfse_emissoes")
        .update({
          status: "authorized",
          chave_acesso: chaveAcesso,
          numero_nfse: numeroNfse,
          protocolo,
          xml_dps_path: xmlDpsPath,
          xml_nfse_path: xmlNfsePath,
          danfse_pdf_path: danfsePdfPath,
          erro_codigo: null,
          erro_mensagem: null,
          resposta_bruta: {
            ...(parsedJson || {}),
            _meta: { transport: sefinRes.transport, elapsed_ms: sefinRes.elapsedMs, cert_parse_ms: cert.parseMs },
          },
        })
        .eq("id", savedRow.id)
        .select("*")
        .single();

      return jsonResponse(req, 200, {
        success: true,
        idempotent: false,
        emissao: authorizedRow || savedRow,
      });
    } catch (stageErr) {
      const errCode =
        stageErr instanceof NfseHttpError ? stageErr.code : "nfse_pipeline_error";
      const errMsg =
        stageErr instanceof Error
          ? stageErr.message.slice(0, 1500)
          : "Erro inesperado durante assinatura/transmissão da DPS.";
      const errStatus = stageErr instanceof NfseHttpError ? stageErr.status : 502;
      const errDetails = stageErr instanceof NfseHttpError ? stageErr.details : undefined;

      const { data: failedRow } = await supabaseAdmin
        .from("nfse_emissoes")
        .update({
          status: "error",
          erro_codigo: errCode,
          erro_mensagem: errMsg,
          resposta_bruta: {
            stage_error: errCode,
            message: errMsg,
            ...(errDetails ? { details: errDetails } : {}),
          },
        })
        .eq("id", savedRow.id)
        .select("*")
        .single();

      return jsonResponse(req, errStatus, {
        success: false,
        error: errCode,
        message: errMsg,
        emissao: failedRow || savedRow,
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
    console.error("[nfse-emitir] unexpected error");
    return jsonResponse(req, 500, {
      success: false,
      error: "internal_error",
      message: "Erro interno ao emitir NFS-e em Produção Restrita.",
    });
  }
});
