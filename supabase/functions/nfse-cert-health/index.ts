import { serve } from "https://deno.land/std@0.208.0/http/server.ts";
import {
  NfseHttpError,
  assertHomologacaoAmbiente,
  corsHeaders,
  getAdminSupabaseClient,
  jsonResponse,
  loadCertificateA1FromEnv,
  requireSuperAdminOrServiceRole,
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

    const { data: cfg } = await supabaseAdmin
      .from("nfse_config_fiscal")
      .select("ambiente")
      .eq("id", 1)
      .maybeSingle();

    assertHomologacaoAmbiente(cfg?.ambiente);

    const cert = loadCertificateA1FromEnv();
    if (!cert.configured) {
      return jsonResponse(req, 200, {
        success: true,
        configured: false,
        ambiente: "homologacao",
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

    return jsonResponse(req, 200, {
      success: true,
      configured: true,
      ambiente: "homologacao",
      subject: cert.subject,
      cnpj: cert.cnpj,
      not_before: cert.notBefore,
      not_after: cert.notAfter,
      days_remaining: cert.daysRemaining,
      alert_level: cert.alertLevel,
      checked_at: checkedAt,
    });
  } catch (err) {
    if (err instanceof NfseHttpError) {
      return jsonResponse(req, err.status, {
        success: false,
        error: err.code,
        message: err.message,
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
