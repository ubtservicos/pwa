import { serve } from "https://deno.land/std@0.208.0/http/server.ts";
import {
  NfseHttpError,
  corsHeaders,
  getAdminSupabaseClient,
  jsonResponse,
  requireSuperAdminOrServiceRole,
} from "../_shared/nfseNacional.ts";

type MpEnvironment = "sandbox" | "production";

function paymentEnvironment(): MpEnvironment {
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

function platformAccessToken(environment: MpEnvironment): string {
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

async function decryptSellerToken(value: string, environment: MpEnvironment): Promise<string> {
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
  environment: MpEnvironment,
): Promise<{ accessToken: string; route: "seller_oauth_split" | "platform_fallback" }> {
  if (split.payment_route !== "seller_oauth_split") {
    return { accessToken: platformAccessToken(environment), route: "platform_fallback" };
  }
  if (!split.marketplace_account_id) {
    throw new NfseHttpError(
      409,
      "missing_marketplace_account",
      "Pagamento seller_oauth_split sem marketplace_account_id vinculado.",
    );
  }
  const { data: account, error } = await supabaseAdmin
    .from("marketplace_accounts")
    .select("access_token_encrypted, ambiente, status")
    .eq("id", split.marketplace_account_id)
    .maybeSingle();
  if (error || !account || account.status !== "CONNECTED" || !account.access_token_encrypted) {
    throw new NfseHttpError(
      409,
      "seller_oauth_unavailable",
      "Conta OAuth do vendedor indisponível para executar o estorno no Mercado Pago.",
    );
  }
  const token = (await decryptSellerToken(account.access_token_encrypted, environment)).trim();
  return { accessToken: token, route: "seller_oauth_split" };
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

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      throw new NfseHttpError(400, "invalid_body", "Corpo JSON inválido.");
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

    const { accessToken, route } = await resolveRefundCredential(supabaseAdmin, split, environment);
    const totalCharged = Number(split.charged_amount ?? split.total_amount ?? 0);
    const isPartial = requestedAmount !== null && requestedAmount > 0 && requestedAmount < totalCharged;
    const mpRefundBody = isPartial ? { amount: requestedAmount } : {};
    const idempotencyKey = `ubt-refund-${split.id}-${isPartial ? requestedAmount : "full"}`;

    // 2) Executar estorno real no Mercado Pago
    const mpResp = await fetch(
      `https://api.mercadopago.com/v1/payments/${encodeURIComponent(String(split.gateway_payment_id))}/refunds`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
          "X-Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify(mpRefundBody),
      },
    );
    const mpData = await mpResp.json().catch(() => ({}));
    if (!mpResp.ok) {
      await supabaseAdmin.from("financial_audit_logs").insert({
        transaction_type: "refund_failed",
        status: "failed",
        payload: {
          split_id: split.id,
          gateway_payment_id: split.gateway_payment_id,
          route,
          http_status: mpResp.status,
          mp_response: mpData,
          actor: caller.email,
        },
        error_details: String(mpData?.message || mpData?.error || `HTTP_${mpResp.status}`),
      });
      throw new NfseHttpError(
        mpResp.status >= 500 ? 502 : 422,
        "mp_refund_rejected",
        String(mpData?.message || mpData?.error || "Mercado Pago recusou o estorno."),
      );
    }

    const nowIso = new Date().toISOString();
    const refundedAmount = isPartial ? requestedAmount! : totalCharged;

    // 3) Atualizar pagamentos_split + reverter ledger de 6 linhas
    await supabaseAdmin
      .from("pagamentos_split")
      .update({
        status: "refunded",
        gateway_status: "refunded",
        gateway_status_detail: "refunded",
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

    // 4) Sincronizar pedido de delivery (pizza_pedidos / adega_pedidos) + cancelar NFS-e autorizada (e101101)
    let nfseCancelResult: Record<string, unknown> | null = null;
    const svcType = String(split.service_type || "").toLowerCase();
    const ordersTable =
      svcType === "pizza" ? "pizza_pedidos" : svcType === "adega" ? "adega_pedidos" : null;

    let authorizedNfseId: string | null = null;
    if (ordersTable && split.service_id) {
      const { data: orderRow } = await supabaseAdmin
        .from(ordersTable)
        .select("id, nfse_emissao_id")
        .eq("id", split.service_id)
        .maybeSingle();

      await supabaseAdmin
        .from(ordersTable)
        .update({
          payment_status: "refunded",
          status: "cancelled",
          updated_at: nowIso,
        })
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
        mp_refund_id: mpData?.id ?? null,
        refunded_amount: refundedAmount,
        route,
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
      mp_refund_id: mpData?.id ?? null,
      refunded_amount: refundedAmount,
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
