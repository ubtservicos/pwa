export type RefundMpEnvironment = "sandbox" | "production";
export type RefundTokenRoute = "seller_oauth_split" | "platform_fallback";

export interface RefundSplitLike {
  id: string;
  payment_route?: string | null;
  marketplace_account_id?: string | null;
  provider_id?: string | null;
  gateway_payment_id?: string | null;
}

export interface RefundCredentialSelection {
  route: RefundTokenRoute;
  lookupBy: "marketplace_account_id" | "provider_id" | "platform";
  marketplaceAccountId: string | null;
  providerId: string | null;
}

/**
 * Determina a rota canônica de credencial para o estorno no Mercado Pago:
 * - Se o pagamento foi cobrado na rota `seller_oauth_split` (ou possui `marketplace_account_id`),
 *   deve usar o OAuth access_token do vendedor (por `marketplace_account_id` ou fallback de lookup por `provider_id`);
 * - Usa o token da plataforma somente quando a rota original foi `platform_fallback` (ou pagamento da conta plataforma).
 */
export function selectRefundCredentialPlan(split: RefundSplitLike): RefundCredentialSelection {
  const rawRoute = String(split.payment_route || "").trim().toLowerCase();
  const accountId = split.marketplace_account_id ? String(split.marketplace_account_id).trim() : null;
  const providerId = split.provider_id ? String(split.provider_id).trim() : null;

  if (rawRoute === "seller_oauth_split" || (rawRoute !== "platform_fallback" && Boolean(accountId))) {
    if (accountId) {
      return {
        route: "seller_oauth_split",
        lookupBy: "marketplace_account_id",
        marketplaceAccountId: accountId,
        providerId,
      };
    }
    if (providerId) {
      return {
        route: "seller_oauth_split",
        lookupBy: "provider_id",
        marketplaceAccountId: null,
        providerId,
      };
    }
    return {
      route: "seller_oauth_split",
      lookupBy: "marketplace_account_id",
      marketplaceAccountId: null,
      providerId: null,
    };
  }

  return {
    route: "platform_fallback",
    lookupBy: "platform",
    marketplaceAccountId: null,
    providerId,
  };
}

export function isRetryableMpRefundFailure(
  httpStatus: number,
  mpData: Record<string, unknown> | null | undefined,
): boolean {
  if (httpStatus === 0 || httpStatus === 429 || httpStatus >= 500) {
    return true;
  }
  const msg = String(mpData?.message || mpData?.error || "").trim().toLowerCase();
  return msg.includes("internal_error") || msg.includes("temporarily_unavailable");
}

export function translateMpRefundErrorMessage(
  httpStatus: number,
  mpData: Record<string, unknown> | null | undefined,
  environment: RefundMpEnvironment,
): string {
  const rawMessage = String(mpData?.message || mpData?.error || "").trim();
  const normalized = rawMessage.toLowerCase();

  if (httpStatus === 0) {
    return "Falha temporária de rede ao comunicar com o Mercado Pago para processar o estorno. Tente novamente em instantes.";
  }

  if (httpStatus >= 500 || normalized.includes("internal_error")) {
    if (environment === "sandbox") {
      return "O Mercado Pago Sandbox retornou erro interno (HTTP 500 / internal_error) ao tentar estornar este pagamento de split. Trata-se de instabilidade/limitação recorrente do ambiente Sandbox do gateway.";
    }
    return "Instabilidade temporária nos servidores do Mercado Pago (HTTP 500 / internal_error) ao processar o estorno. Tente novamente em instantes.";
  }

  if (httpStatus === 404 || normalized.includes("not found") || normalized.includes("not_found")) {
    return "Pagamento não localizado na conta Mercado Pago consultada. Verifique o Gateway Payment ID e a conta OAuth vinculada.";
  }

  if (httpStatus === 401 || httpStatus === 403) {
    return "Credencial Mercado Pago sem autorização para estornar este pagamento. Verifique a conexão OAuth do vendedor.";
  }

  if (normalized.includes("already refunded") || normalized.includes("cannot be refunded")) {
    return `O Mercado Pago informou que este pagamento não pode mais ser estornado (${rawMessage}).`;
  }

  return rawMessage || `Mercado Pago recusou o estorno (HTTP ${httpStatus}).`;
}

export interface MpRefundAttemptResult {
  ok: boolean;
  status: number;
  data: Record<string, unknown>;
  attempts: number;
  retryable: boolean;
  networkError: string | null;
}

export async function executeMpRefundWithRetry(
  fetchImpl: typeof fetch,
  params: {
    gatewayPaymentId: string;
    accessToken: string;
    idempotencyKey: string;
    body: Record<string, unknown>;
    maxAttempts?: number;
    backoffMs?: number;
    sleepImpl?: (ms: number) => Promise<void>;
  },
): Promise<MpRefundAttemptResult> {
  const maxAttempts = Math.max(1, params.maxAttempts ?? 2);
  const backoffMs = Math.max(0, params.backoffMs ?? 550);
  const sleep =
    params.sleepImpl ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  const url = `https://api.mercadopago.com/v1/payments/${encodeURIComponent(params.gatewayPaymentId)}/refunds`;
  let lastStatus = 0;
  let lastData: Record<string, unknown> = {};
  let lastNetworkError: string | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const resp = await fetchImpl(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${params.accessToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
          "X-Idempotency-Key": params.idempotencyKey,
        },
        body: JSON.stringify(params.body),
      });
      const parsed = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      lastStatus = resp.status;
      lastData = parsed && typeof parsed === "object" ? parsed : {};
      lastNetworkError = null;

      if (resp.ok) {
        return {
          ok: true,
          status: resp.status,
          data: lastData,
          attempts: attempt,
          retryable: false,
          networkError: null,
        };
      }

      const retryable = isRetryableMpRefundFailure(resp.status, lastData);
      if (!retryable || attempt >= maxAttempts) {
        return {
          ok: false,
          status: resp.status,
          data: lastData,
          attempts: attempt,
          retryable,
          networkError: null,
        };
      }
    } catch (err) {
      lastStatus = 0;
      lastData = {};
      lastNetworkError = err instanceof Error ? err.message : String(err);
      if (attempt >= maxAttempts) {
        return {
          ok: false,
          status: 0,
          data: { error: "network_error", message: lastNetworkError },
          attempts: attempt,
          retryable: true,
          networkError: lastNetworkError,
        };
      }
    }

    if (backoffMs > 0) {
      await sleep(backoffMs);
    }
  }

  return {
    ok: false,
    status: lastStatus,
    data: lastData,
    attempts: maxAttempts,
    retryable: isRetryableMpRefundFailure(lastStatus, lastData),
    networkError: lastNetworkError,
  };
}

export interface HmlSandboxBypassGuardInput {
  bypassRequested: boolean;
  nfseAmbiente: string;
  mpEnvironment: string;
  accessToken: string;
  callerIsSuperAdminJwt: boolean;
  mpFailedWith5xxOrInternalError?: boolean;
}

export interface HmlSandboxBypassDecision {
  allowed: boolean;
  forbidden: boolean;
  reasonCode:
    | "not_requested"
    | "allowed_hml_sandbox_bypass"
    | "forbidden_in_production"
    | "bypass_requires_mp_5xx";
  message: string;
}

/**
 * Trava fail-closed tripla (+ validação prévia de erro 5xx/internal_error do MP Sandbox):
 * 1) NFSE_AMBIENTE === 'homologacao'
 * 2) MP_ENVIRONMENT === 'sandbox' e credencial TEST-...
 * 3) JWT autenticado de Super Admin
 * 4) Tentativa real contra o MP já retornou 5xx / internal_error
 *
 * Em Produção ou fora das condições 1..3, qualquer envio de allow_hml_sandbox_mp_bypass=true
 * DEVE ser rejeitado imediatamente com HTTP 403 / forbidden_in_production.
 */
export function evaluateHmlSandboxBypassGuard(
  input: HmlSandboxBypassGuardInput,
): HmlSandboxBypassDecision {
  if (!input.bypassRequested) {
    return {
      allowed: false,
      forbidden: false,
      reasonCode: "not_requested",
      message: "",
    };
  }

  const isHmlEnv = String(input.nfseAmbiente || "").trim().toLowerCase() === "homologacao";
  const isSandboxEnv = String(input.mpEnvironment || "").trim().toLowerCase() === "sandbox";
  const isTestToken = String(input.accessToken || "").trim().startsWith("TEST-");

  if (!isHmlEnv || !isSandboxEnv || !isTestToken || !input.callerIsSuperAdminJwt) {
    return {
      allowed: false,
      forbidden: true,
      reasonCode: "forbidden_in_production",
      message:
        "Contorno de estorno Sandbox (allow_hml_sandbox_mp_bypass) é estritamente proibido fora de Homologação/Sandbox ou sem JWT de Super Admin.",
    };
  }

  if (input.mpFailedWith5xxOrInternalError === false) {
    return {
      allowed: false,
      forbidden: false,
      reasonCode: "bypass_requires_mp_5xx",
      message:
        "O contorno de Homologação só pode ser aplicado após falha 5xx / internal_error na tentativa real contra o Mercado Pago Sandbox.",
    };
  }

  return {
    allowed: true,
    forbidden: false,
    reasonCode: "allowed_hml_sandbox_bypass",
    message: "Contorno auditado de Homologação autorizado após falha 5xx do MP Sandbox.",
  };
}
