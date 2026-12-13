import { serve } from "https://deno.land/std@0.208.0/http/server.ts";
import {
  NfseHttpError,
  corsHeaders,
  getAdminSupabaseClient,
  jsonResponse,
  requireSuperAdminOrServiceRole,
} from "../_shared/nfseNacional.ts";
import {
  evaluateHmlSandboxBypassGuard,
  executeMpRefundWithRetry,
  selectRefundCredentialPlan,
  translateMpRefundErrorMessage,
  type RefundMpEnvironment,
  type RefundTokenRoute,
} from "../_shared/refundPolicy.ts";

function paymentEnvironment(): RefundMpEnvironment {
  const value = (Deno.env.get("MP_ENVIRONMENT") || Deno.env.get("APP_ENV") || "")
    .trim()
    .toLowerCase();
  if (value !== "sandbox" && value !== "production") {
    throw new NfseHttpError(
      500,
      "invalid_mp_environment",
      "MP_ENVIRONMENT deve estar configurado como 'sandbox' ou 'production'.",
    );
  }
  return value;
}

function nfseEnvironment(): string {
  return (Deno.env.get("NFSE_AMBIENTE") || "").trim().toLowerCase();
}

function platformAccessToken(environment: RefundMpEnvironment): string {
  const token =
    environment === "production"
      ? Deno.env.get("MP_ACCESS_TOKEN_PRODUCTION")?.trim()
      : (
          Deno.env.get("MP_ACCESS_TOKEN_SANDBOX") ||
          Deno.env.get("MP_ACCESS_TOKEN") ||
          Deno.env.get("MERCADOPAGO_ACCESS_TOKEN")
        )?.trim();
  if (!token) {
    throw new NfseHttpError(
      500,
      "missing_mp_platform_token",
      `Access token da plataforma Mercado Pago ausente para ${environment}.`,
    );
  }
  return token;
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function decryptSellerToken(value: string, environment: RefundMpEnvironment): Promise<string> {
  if (value.startsWith("v1:")) {
    const [, ivValue, cipherValue] = value.split(":");
    const encodedKey = Deno.env.get("MP_TOKEN_ENCRYPTION_KEY")?.trim();
    if (!encodedKey || !ivValue || !cipherValue) {
      throw new NfseHttpError(
        500,
        "seller_token_decrypt_failed",
        "MP_TOKEN_ENCRYPTION_KEY ausente para descriptografar token OAuth do vendedor.",
      );
    }
    const keyBytes = base64ToBytes(encodedKey);
    const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"]);
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64ToBytes(ivValue) },
      key,
      base64ToBytes(cipherValue),
    );
    return new TextDecoder().decode(plain);
  }
  if (environment === "sandbox" && value.startsWith("plain:")) return value.slice(6);
  if (environment === "sandbox") return value;
  throw new NfseHttpError(
    500,
    "unencrypted_seller_token_forbidden",
    "Token OAuth sem criptografia é proibido em produção.",
  );
}

async function resolveRefundCredential(
  supabaseAdmin: any,
  split: any,
  environment: RefundMpEnvironment,
): Promise<{
  accessToken: string;
  route: RefundTokenRoute;
  marketplaceAccountId: string | null;
}> {
  const plan = selectRefundCredentialPlan(split);

  if (plan.route === "platform_fallback") {
    return {
      accessToken: platformAccessToken(environment),
      route: "platform_fallback",
      marketplaceAccountId: null,
    };
  }

  let account: any = null;
  let accountId: string | null = plan.marketplaceAccountId;

  if (plan.lookupBy === "marketplace_account_id" && plan.marketplaceAccountId) {
    const { data } = await supabaseAdmin
      .from("marketplace_accounts")
      .select("id, access_token_encrypted, ambiente, status")
      .eq("id", plan.marketplaceAccountId)
      .maybeSingle();
    account = data;
  }

  // Fallback controlado por provider_id caso marketplace_account_id não tenha sido gravado na linha de split
  if ((!account || !account.access_token_encrypted) && plan.providerId) {
    const { data } = await supabaseAdmin
      .from("marketplace_accounts")
      .select("id, access_token_encrypted, ambiente, status")
      .eq("user_id", plan.providerId)
      .eq("ambiente", environment)
      .eq("status", "CONNECTED")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (data) {
      account = data;
      accountId = String(data.id);
    }
  }

  if (!account || account.status !== "CONNECTED" || !account.access_token_encrypted) {
    throw new NfseHttpError(
      409,
      "seller_oauth_unavailable",
      "Conta OAuth do vendedor indisponível ou desconectada para executar o estorno no Mercado Pago.",
    );
  }

  const token = (await decryptSellerToken(account.access_token_encrypted, environment)).trim();
  return {
    accessToken: token,
    route: "seller_oauth_split",
    marketplaceAccountId: accountId,
  };
}

serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(req) });
  }
  if (req.method !== "POST") {
    return jsonResponse(req, 405, {
      success: false,
      error: "method_not_allowed",
      message: "Use POST para processar estorno.",
    });
  }

  try {
    const supabaseAdmin = getAdminSupabaseClient();
    const caller = await requireSuperAdminOrServiceRole(req, supabaseAdmin);
    const environment = paymentEnvironment();
    const currentNfseEnv = nfseEnvironment();

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      throw new NfseHttpError(400, "invalid_body", "Corpo JSON inválido.");
    }

    const allowHmlSandboxMpBypass = body.allow_hml_sandbox_mp_bypass === true;
    const callerIsSuperAdminJwt = !caller.isServiceRole && Boolean(caller.userId);

    // Trava fail-closed imediata: em Produção (ou sem NFSE_AMBIENTE=homologacao / MP_ENVIRONMENT=sandbox / JWT Super Admin),
    // qualquer envio de allow_hml_sandbox_mp_bypass=true é bloqueado imediatamente com HTTP 403.
    if (allowHmlSandboxMpBypass) {
      const earlyBypassCheck = evaluateHmlSandboxBypassGuard({
        bypassRequested: true,
        nfseAmbiente: currentNfseEnv,
        mpEnvironment: environment,
        accessToken: "TEST-precheck",
        callerIsSuperAdminJwt,
      });
      if (earlyBypassCheck.forbidden) {
        return jsonResponse(req, 403, {
          success: false,
          error: "forbidden_in_production",
          message: earlyBypassCheck.message,
        });
      }
    }

    const rawPaymentId = String(body.payment_id ?? body.split_id ?? "").trim();
    const rawTransactionId = String(body.transaction_id ?? "").trim();
    const rawMpPaymentId = String(body.mp_payment_id ?? body.gateway_payment_id ?? "").trim();
    const rawServiceType = String(body.service_type ?? "").trim().toLowerCase();
    const rawServiceId = String(body.service_id ?? body.pedido_id ?? "").trim();
    const reason = String(body.reason ?? "Estorno administrativo UBT").trim().slice(0, 255);
    const requestedAmount =
      body.amount !== undefined && body.amount !== null && Number.isFinite(Number(body.amount))
        ? Math.round((Number(body.amount) + Number.EPSILON) * 100) / 100
        : null;

    // 1) Localizar registro canônico em pagamentos_split
    let split: any = null;
    if (rawPaymentId) {
      const { data } = await supabaseAdmin
        .from("pagamentos_split")
        .select("*")
        .or(`id.eq.${rawPaymentId},transaction_id.eq.${rawPaymentId},gateway_payment_id.eq.${rawPaymentId}`)
        .limit(1)
        .maybeSingle();
      if (data) split = data;
    }
    if (!split && rawTransactionId) {
      const { data } = await supabaseAdmin
        .from("pagamentos_split")
        .select("*")
        .eq("transaction_id", rawTransactionId)
        .limit(1)
        .maybeSingle();
      if (data) split = data;
    }
    if (!split && rawMpPaymentId) {
      const { data } = await supabaseAdmin
        .from("pagamentos_split")
        .select("*")
        .eq("gateway_payment_id", rawMpPaymentId)
        .limit(1)
        .maybeSingle();
      if (data) split = data;
    }
    if (!split && rawServiceType && rawServiceId) {
      const normalizedType =
        rawServiceType === "pizzas" ? "pizza" : rawServiceType === "adegas" ? "adega" : rawServiceType;
      const { data } = await supabaseAdmin
        .from("pagamentos_split")
        .select("*")
        .eq("service_type", normalizedType)
        .eq("service_id", rawServiceId)
        .eq("status", "approved")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (data) split = data;
    }

    if (!split) {
      throw new NfseHttpError(404, "payment_not_found", "Pagamento não encontrado em pagamentos_split.");
    }
    if (split.status === "refunded") {
      return jsonResponse(req, 200, {
        success: true,
        already_refunded: true,
        split_id: split.id,
        gateway_payment_id: split.gateway_payment_id,
      });
    }
    if (!split.gateway_payment_id) {
      throw new NfseHttpError(
        409,
        "missing_gateway_payment_id",
        "Pagamento sem gateway_payment_id do Mercado Pago.",
      );
    }

    const { accessToken, route, marketplaceAccountId } = await resolveRefundCredential(
      supabaseAdmin,
      split,
      environment,
    );

    // Segunda validação fail-closed agora confirmando também o prefixo real TEST- da credencial resolvida
    if (allowHmlSandboxMpBypass) {
      const tokenBypassCheck = evaluateHmlSandboxBypassGuard({
        bypassRequested: true,
        nfseAmbiente: currentNfseEnv,
        mpEnvironment: environment,
        accessToken,
        callerIsSuperAdminJwt,
      });
      if (tokenBypassCheck.forbidden) {
        return jsonResponse(req, 403, {
          success: false,
          error: "forbidden_in_production",
          message: tokenBypassCheck.message,
        });
      }
    }

    const totalCharged = Number(split.charged_amount ?? split.total_amount ?? 0);
    const isPartial = requestedAmount !== null && requestedAmount > 0 && requestedAmount < totalCharged;
    const mpRefundBody = isPartial ? { amount: requestedAmount } : {};
    const idempotencyKey = `ubt-refund-${split.id}-${isPartial ? requestedAmount : "full"}`;

    // 2) Executar estorno real no Mercado Pago (POST /v1/payments/{id}/refunds) com retry idempotente (maxAttempts=2, backoff=550ms)
    const mpResult = await executeMpRefundWithRetry(fetch, {
      gatewayPaymentId: String(split.gateway_payment_id),
      accessToken,
      idempotencyKey,
      body: mpRefundBody,
      maxAttempts: 2,
      backoffMs: 550,
    });

    let mpRefundStatus: "approved" | "sandbox_simulated_after_mp_5xx" = "approved";
    let mpRefundId: string | number | null = (mpResult.data?.id as string | number | undefined) ?? null;

    if (!mpResult.ok) {
      const translatedMessage = translateMpRefundErrorMessage(
        mpResult.status,
        mpResult.data,
        environment,
      );

      console.error("[refund] Mercado Pago refund failure", {
        mp_http_status: mpResult.status,
        mp_error_body: mpResult.data,
        token_route: route,
        gateway_payment_id: split.gateway_payment_id,
        attempts: mpResult.attempts,
        retryable: mpResult.retryable,
      });

      const bypassDecision = evaluateHmlSandboxBypassGuard({
        bypassRequested: allowHmlSandboxMpBypass,
        nfseAmbiente: currentNfseEnv,
        mpEnvironment: environment,
        accessToken,
        callerIsSuperAdminJwt,
        mpFailedWith5xxOrInternalError: mpResult.retryable,
      });

      if (bypassDecision.forbidden) {
        return jsonResponse(req, 403, {
          success: false,
          error: "forbidden_in_production",
          message: bypassDecision.message,
        });
      }

      if (bypassDecision.allowed) {
        mpRefundStatus = "sandbox_simulated_after_mp_5xx";
        mpRefundId = null;
      } else {
        await supabaseAdmin.from("financial_audit_logs").insert({
          transaction_type: "refund_failed",
          status: "failed",
          payload: {
            split_id: split.id,
            gateway_payment_id: split.gateway_payment_id,
            token_route: route,
            route,
            marketplace_account_id: marketplaceAccountId,
            mp_http_status: mpResult.status,
            http_status: mpResult.status,
            attempts: mpResult.attempts,
            retryable: mpResult.retryable,
            mp_error_body: mpResult.data,
            mp_response: mpResult.data,
            actor: caller.email,
          },
          error_details: String(
            mpResult.data?.message ||
              mpResult.data?.error ||
              mpResult.networkError ||
              `HTTP_${mpResult.status}`,
          ),
        });

        const canHmlSandboxBypass =
          currentNfseEnv === "homologacao" &&
          environment === "sandbox" &&
          accessToken.startsWith("TEST-") &&
          callerIsSuperAdminJwt &&
          mpResult.retryable;

        return jsonResponse(req, mpResult.status >= 500 || mpResult.status === 0 ? 502 : 422, {
          success: false,
          error: "mp_refund_rejected",
          message: translatedMessage,
          mp_http_status: mpResult.status,
          retryable: mpResult.retryable,
          token_route: route,
          attempts: mpResult.attempts,
          can_hml_sandbox_bypass: canHmlSandboxBypass,
        });
      }
    }

    const nowIso = new Date().toISOString();
    const refundedAmount = isPartial ? requestedAmount! : totalCharged;

    // 3) Atualizar pagamentos_split + reverter ledger de 6 linhas
    await supabaseAdmin
      .from("pagamentos_split")
      .update({
        status: "refunded",
        gateway_status: "refunded",
        gateway_status_detail:
          mpRefundStatus === "sandbox_simulated_after_mp_5xx"
            ? "sandbox_simulated_after_mp_5xx"
            : "refunded",
        refunded_amount: refundedAmount,
        updated_at: nowIso,
      })
      .eq("id", split.id);

    const { error: reverseErr } = await supabaseAdmin.rpc("reverse_split_ledger_for_payment", {
      p_pagamento_id: split.id,
      p_reason: reason,
    });
    if (reverseErr) {
      console.error("[refund] reverse_split_ledger_for_payment failed:", reverseErr.message);
    }

    // 4) Sincronizar pedido/serviço (pizza_pedidos / adega_pedidos / diarista_agendamentos) + cancelar NFS-e autorizada (e101101)
    let nfseCancelResult: Record<string, unknown> | null = null;
    const svcType = String(split.service_type || "").toLowerCase();
    const ordersTable =
      svcType === "pizza"
        ? "pizza_pedidos"
        : svcType === "adega"
          ? "adega_pedidos"
          : svcType === "diarista"
            ? "diarista_agendamentos"
            : null;

    let authorizedNfseId: string | null = null;
    if (ordersTable && split.service_id) {
      const { data: orderRow } = await supabaseAdmin
        .from(ordersTable)
        .select("id, nfse_emissao_id")
        .eq("id", split.service_id)
        .maybeSingle();

      await supabaseAdmin
        .from(ordersTable)
        .update(
          svcType === "diarista"
            ? {
                payment_status: "refunded",
                status: "refunded",
                refunded_at: nowIso,
                updated_at: nowIso,
              }
            : {
                payment_status: "refunded",
                status: "cancelled",
                updated_at: nowIso,
              },
        )
        .eq("id", split.service_id);

      if (orderRow?.nfse_emissao_id) {
        const { data: emissaoByOrder } = await supabaseAdmin
          .from("nfse_emissoes")
          .select("id, status")
          .eq("id", orderRow.nfse_emissao_id)
          .maybeSingle();
        if (emissaoByOrder?.status === "authorized") {
          authorizedNfseId = emissaoByOrder.id;
        }
      }
    }

    if (!authorizedNfseId && split.service_id) {
      const { data: emissaoByOrigem } = await supabaseAdmin
        .from("nfse_emissoes")
        .select("id, status")
        .eq("origem_id", split.service_id)
        .eq("status", "authorized")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (emissaoByOrigem?.id) {
        authorizedNfseId = emissaoByOrigem.id;
      }
    }

    if (authorizedNfseId) {
      try {
        const supabaseUrl = (Deno.env.get("SUPABASE_URL") || "").trim();
        const serviceRoleKey = (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim();
        const cancelMotivo = `Estorno integral do pagamento Mercado Pago do pedido ${String(split.service_id || split.id).slice(0, 8).toUpperCase()}`;
        const cancelResp = await fetch(`${supabaseUrl}/functions/v1/nfse-cancelar`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${serviceRoleKey}`,
            apikey: serviceRoleKey,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            emissao_id: authorizedNfseId,
            motivo: cancelMotivo,
            codigo_motivo: "2",
          }),
        });
        const cancelData = await cancelResp.json().catch(() => ({}));
        nfseCancelResult = {
          attempted: true,
          emissao_id: authorizedNfseId,
          ok: Boolean(cancelResp.ok && cancelData?.success),
          status: cancelResp.status,
          error: cancelData?.error ?? null,
        };
        if (ordersTable && split.service_id && cancelResp.ok && cancelData?.success) {
          await supabaseAdmin
            .from(ordersTable)
            .update({ nfse_dispatch_status: "cancelled", updated_at: new Date().toISOString() })
            .eq("id", split.service_id);
        }
      } catch (cancelErr) {
        nfseCancelResult = {
          attempted: true,
          emissao_id: authorizedNfseId,
          ok: false,
          error: cancelErr instanceof Error ? cancelErr.message : String(cancelErr),
        };
      }
    }

    await supabaseAdmin.from("financial_audit_logs").insert({
      transaction_type: "refund_processed",
      status: "refunded",
      payload: {
        split_id: split.id,
        service_type: split.service_type,
        service_id: split.service_id,
        gateway_payment_id: split.gateway_payment_id,
        mp_refund_id: mpRefundId,
        mp_refund_status: mpRefundStatus,
        mp_http_status: mpResult.status,
        mp_attempts: mpResult.attempts,
        refunded_amount: refundedAmount,
        token_route: route,
        route,
        marketplace_account_id: marketplaceAccountId,
        reason,
        metadata: body.metadata ?? null,
        nfse_cancel: nfseCancelResult,
        actor: caller.email,
      },
    });

    return jsonResponse(req, 200, {
      success: true,
      split_id: split.id,
      gateway_payment_id: split.gateway_payment_id,
      mp_refund_id: mpRefundId,
      mp_refund_status: mpRefundStatus,
      mp_http_status: mpResult.status,
      attempts: mpResult.attempts,
      refunded_amount: refundedAmount,
      token_route: route,
      route,
      nfse_cancel: nfseCancelResult,
    });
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
      error: "refund_internal_error",
      message: err instanceof Error ? err.message : "Erro interno ao processar estorno.",
    });
  }
});
