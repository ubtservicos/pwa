import { serve } from "https://deno.land/std@0.208.0/http/server.ts";
import {
  NfseHttpError,
  corsHeaders,
  getAdminSupabaseClient,
  getMtlsRelayConfig,
  jsonResponse,
  loadCertificateA1FromEnv,
  mtlsRequest,
  requireSuperAdminOrServiceRole,
  resolveNfseRuntimeAmbiente,
} from "../_shared/nfseNacional.ts";

serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(req) });
  }
  if (req.method !== "POST") {
    return jsonResponse(req, 405, {
      success: false,
      error: "method_not_allowed",
      message: "Use POST para consultar a saúde do Certificado A1.",
    });
  }

  try {
    const supabaseAdmin = getAdminSupabaseClient();
    await requireSuperAdminOrServiceRole(req, supabaseAdmin);

    const body = await req.json().catch(() => ({}));
    const probeMtls = Boolean(body && typeof body === "object" && body.probe_mtls);

    const { data: cfg } = await supabaseAdmin
      .from("nfse_config_fiscal")
      .select("ambiente")
      .eq("id", 1)
      .maybeSingle();

    const runtime = resolveNfseRuntimeAmbiente(cfg?.ambiente);

    const relayCfg = getMtlsRelayConfig();
    const cert = loadCertificateA1FromEnv();

    if (!cert.configured) {
      return jsonResponse(req, 200, {
        success: true,
        configured: false,
        relay_configured: relayCfg.configured,
        relay_missing_secrets: relayCfg.missingSecrets,
        ambiente: runtime.ambiente,
        missing_secrets: cert.missingSecrets,
        message:
          "Secrets NFSE_CERT_PFX_B64 e NFSE_CERT_PASSWORD ainda não configurados no servidor.",
      });
    }

    const checkedAt = new Date().toISOString();
    await supabaseAdmin
      .from("nfse_config_fiscal")
      .update({
        cert_subject: cert.subject,
        cert_cnpj: cert.cnpj,
        cert_not_after: cert.notAfter,
        cert_checked_at: checkedAt,
        updated_at: checkedAt,
      })
      .eq("id", 1);

    let mtlsProbe: Record<string, unknown> | undefined;
    if (probeMtls) {
      const probeUrl = `${runtime.sefinBaseUrl}/nfse/00000000000000000000000000000000000000000000000000`;
      try {
        const res = await mtlsRequest(
          {
            url: probeUrl,
            method: "GET",
            headers: { Accept: "application/json" },
            timeoutMs: 20_000,
            probe: true,
            expectedAmbiente: runtime.ambiente,
          },
          cert,
        );
        // Fail-closed: relay não pode responder de ambiente diferente do runtime
        if (res.ambiente && res.ambiente !== runtime.ambiente) {
          throw new NfseHttpError(
            409,
            "nfse_environment_mismatch",
            `Relay mTLS operando em '${res.ambiente}', divergindo do ambiente do servidor '${runtime.ambiente}'.`,
            { relay_ambiente: res.ambiente, server_ambiente: runtime.ambiente },
          );
        }
        mtlsProbe = {
          ok: true,
          ambiente: res.ambiente || runtime.ambiente,
          upstream_host: res.upstreamHost || new URL(runtime.sefinBaseUrl).hostname,
          transport: res.transport,
          sefin_status: res.status,
          elapsed_ms: res.elapsedMs,
          tls_protocol: res.tlsProtocol,
          tls_cipher: res.tlsCipher,
          server_header: res.serverHeader,
          endpoint: probeUrl,
          body_preview: res.bodyText.slice(0, 300),
        };
      } catch (probeErr) {
        mtlsProbe = {
          ok: false,
          ambiente: runtime.ambiente,
          endpoint: probeUrl,
          error: probeErr instanceof NfseHttpError ? probeErr.code : "mtls_probe_failed",
          message: probeErr instanceof Error ? probeErr.message : "Falha na sondagem mTLS.",
          details: probeErr instanceof NfseHttpError ? probeErr.details : undefined,
        };
      }
    }

    return jsonResponse(req, 200, {
      success: true,
      configured: true,
      relay_configured: relayCfg.configured,
      relay_missing_secrets: relayCfg.missingSecrets,
      ambiente: runtime.ambiente,
      sefin_base_url: runtime.sefinBaseUrl,
      subject: cert.subject,
      cnpj: cert.cnpj,
      not_before: cert.notBefore,
      not_after: cert.notAfter,
      days_remaining: cert.daysRemaining,
      alert_level: cert.alertLevel,
      checked_at: checkedAt,
      parse_ms: cert.parseMs,
      from_cache: cert.fromCache,
      ...(mtlsProbe ? { mtls_probe: mtlsProbe } : {}),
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
    console.error("[nfse-cert-health] unexpected error");
    return jsonResponse(req, 500, {
      success: false,
      error: "internal_error",
      message: "Erro interno ao verificar o Certificado A1.",
    });
  }
});
