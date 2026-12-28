import { serve } from "https://deno.land/std@0.208.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

type MpEnvironment = "sandbox" | "production";
type PaymentRoute = "seller_oauth_split" | "platform_fallback";
type ServiceType = "mototaxi" | "carro" | "diarista" | "ambulante" | "adega" | "pizza" | "barcos" | "pet_pedido" | "pet_servico";
type RideServiceType = "mototaxi" | "carro";

const RIDE_TABLE_BY_SERVICE: Record<RideServiceType, "mototaxi_corridas" | "carro_corridas"> = {
  mototaxi: "mototaxi_corridas",
  carro: "carro_corridas",
};

function isRideServiceType(service: ServiceType): service is RideServiceType {
  return service === "mototaxi" || service === "carro";
}

interface SplitConfig {
  prestador_pct: number;
  ubt_pct: number;
  comunidade_pct: number;
  premio_trabalhador_pct: number;
  premio_consumidor_pct: number;
  padrinho_tomador_pct: number;
  padrinho_prestador_pct: number;
}

interface SplitAmounts {
  base_amount: number;
  subtotal_produtos: number;
  taxa_entrega: number;
  taxa_ubt_pct_aplicada: number;
  fee_pct: number;
  fee_amount: number;
  total_amount: number;
  prestador_amount: number;
  ubt_amount: number;
  comunidade_amount: number;
  premio_trabalhador: number;
  premio_consumidor: number;
  padrinho_tomador_amount: number;
  padrinho_prestador_amount: number;
  padrinho_amount: number;
  application_fee: number;
}

interface GatewayFeeSettings {
  taxaPixPct: number;
  taxaCardPct: number;
  source: "database" | "defaults";
}

interface PlatformFinancialSettings {
  ubtTotalFeePercent: number;
  ubtProfitPercent: number;
  premioTrabalhadorPercent: number;
  premioConsumidorPercent: number;
  godparentTomadorPercent: number;
  godparentPrestadorPercent: number;
  associacaoPercent: number;
  creditCardFeePercent: number;
  source: "platform_financial_settings" | "defaults";
}

interface RoutingDecision {
  mode: PaymentRoute;
  authToken: string;
  checkoutPublicKey: string | null;
  marketplaceAccountId: string | null;
  mercadoPagoUserId: string | null;
  collectorScope: string;
  fallbackReason: string | null;
}

interface MpResult {
  ok: boolean;
  httpStatus: number;
  data: Record<string, any>;
  outcomeUnknown?: boolean;
}

class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

const supabaseUrl = Deno.env.get("SUPABASE_URL")?.trim() ?? "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() ?? "";

// Do not throw during module evaluation. A top-level exception prevents the
// worker from starting and Supabase can only return an opaque 503. Keeping the
// client lazy lets the request boundary return a structured configuration error.
const supabaseAdmin = supabaseUrl && serviceRoleKey
  ? createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  : null;

function adminClient() {
  if (!supabaseAdmin) {
    throw new HttpError(
      500,
      "server_configuration_error",
      "A função de pagamento está sem a configuração obrigatória do Supabase.",
    );
  }
  return supabaseAdmin;
}

const REGULATORY_DEFAULTS: SplitConfig = {
  prestador_pct: 90,
  ubt_pct: 7.5,
  comunidade_pct: 0.5,
  premio_trabalhador_pct: 0.5,
  premio_consumidor_pct: 0.5,
  padrinho_tomador_pct: 0.5,
  padrinho_prestador_pct: 0.5,
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function paymentEnvironment(): MpEnvironment {
  const value = (Deno.env.get("MP_ENVIRONMENT") || Deno.env.get("APP_ENV") || "")
    .trim()
    .toLowerCase();
  if (value !== "sandbox" && value !== "production") {
    throw new Error("MP_ENVIRONMENT must be explicitly set to 'sandbox' or 'production'");
  }
  return value;
}

function platformAccessToken(environment: MpEnvironment): string {
  const scopedName = environment === "sandbox"
    ? "MP_ACCESS_TOKEN_SANDBOX"
    : "MP_ACCESS_TOKEN_PRODUCTION";
  const scopedToken = Deno.env.get(scopedName)?.trim() ?? "";
  if (scopedToken || environment === "production") return scopedToken;
  return (
    Deno.env.get("MP_ACCESS_TOKEN") ||
    Deno.env.get("MERCADOPAGO_ACCESS_TOKEN") ||
    ""
  ).trim();
}

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") || "";
  const configured = (Deno.env.get("ALLOWED_ORIGINS") || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  const configuredEnvironment = (Deno.env.get("MP_ENVIRONMENT") || Deno.env.get("APP_ENV") || "")
    .trim()
    .toLowerCase();
  const allowOrigin = configured.includes(origin)
    ? origin
    : configuredEnvironment === "sandbox" && configured.length === 0
      ? "*"
      : "null";

  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), "Content-Type": "application/json" },
  });
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

const DEFAULT_PLATFORM_FINANCIAL_SETTINGS: PlatformFinancialSettings = {
  ubtTotalFeePercent: 10.0,
  ubtProfitPercent: 7.5,
  premioTrabalhadorPercent: 0.5,
  premioConsumidorPercent: 0.5,
  godparentTomadorPercent: 0.5,
  godparentPrestadorPercent: 0.5,
  associacaoPercent: 0.5,
  creditCardFeePercent: 4.99,
  source: "defaults",
};

const DEFAULT_FEE_SETTINGS: GatewayFeeSettings = {
  taxaPixPct: 0.0,
  taxaCardPct: DEFAULT_PLATFORM_FINANCIAL_SETTINGS.creditCardFeePercent,
  source: "defaults",
};

function calculateGrossUpCardCharge(baseAmount: number, cardFeePercent: number): {
  baseAmount: number;
  cardFeePercent: number;
  cardFeeAmount: number;
  chargedAmount: number;
} {
  const base = roundMoney(baseAmount);
  const pct = Number.isFinite(cardFeePercent) && cardFeePercent > 0 && cardFeePercent < 50
    ? roundMoney(cardFeePercent)
    : 0;
  if (pct <= 0) {
    return {
      baseAmount: base,
      cardFeePercent: 0,
      cardFeeAmount: 0,
      chargedAmount: base,
    };
  }
  const chargedAmount = Math.round((base / (1 - pct / 100)) * 100) / 100;
  const cardFeeAmount = Number((chargedAmount - base).toFixed(2));
  return {
    baseAmount: base,
    cardFeePercent: pct,
    cardFeeAmount,
    chargedAmount,
  };
}

async function fetchPlatformFinancialSettings(): Promise<PlatformFinancialSettings> {
  const [{ data, error }, { data: nfseCfg }] = await Promise.all([
    adminClient()
      .from("platform_financial_settings")
      .select(
        "ubt_total_fee_percent, ubt_profit_percent, premio_trabalhador_percent, premio_consumidor_percent, godparent_tomador_percent, godparent_prestador_percent, associacao_percent, credit_card_fee_percent",
      )
      .eq("id", 1)
      .maybeSingle(),
    adminClient()
      .from("nfse_config_fiscal")
      .select("taxa_intermediacao_padrao_pct")
      .eq("id", 1)
      .maybeSingle(),
  ]);

  const canonicalNfseTaxa = Number(nfseCfg?.taxa_intermediacao_padrao_pct);
  const hasCanonicalNfseTaxa =
    Number.isFinite(canonicalNfseTaxa) && canonicalNfseTaxa >= 0 && canonicalNfseTaxa <= 50;

  if (error || !data) {
    console.warn("[payment-gateway] platform_financial_settings unavailable; using defaults", error?.message);
    if (hasCanonicalNfseTaxa) {
      const subSum =
        DEFAULT_PLATFORM_FINANCIAL_SETTINGS.premioTrabalhadorPercent +
        DEFAULT_PLATFORM_FINANCIAL_SETTINGS.premioConsumidorPercent +
        DEFAULT_PLATFORM_FINANCIAL_SETTINGS.godparentTomadorPercent +
        DEFAULT_PLATFORM_FINANCIAL_SETTINGS.godparentPrestadorPercent +
        DEFAULT_PLATFORM_FINANCIAL_SETTINGS.associacaoPercent;
      return {
        ...DEFAULT_PLATFORM_FINANCIAL_SETTINGS,
        ubtTotalFeePercent: roundMoney(canonicalNfseTaxa),
        ubtProfitPercent: Math.max(0, roundMoney(canonicalNfseTaxa - subSum)),
      };
    }
    return DEFAULT_PLATFORM_FINANCIAL_SETTINGS;
  }

  const subShareSum =
    Number(data.premio_trabalhador_percent ?? 0.5) +
    Number(data.premio_consumidor_percent ?? 0.5) +
    Number(data.godparent_tomador_percent ?? 0.5) +
    Number(data.godparent_prestador_percent ?? 0.5) +
    Number(data.associacao_percent ?? 0.5);

  const dbProfit = Number(data.ubt_profit_percent);
  const dbTotalFee = Number(data.ubt_total_fee_percent);
  const hasDbTotal = Number.isFinite(dbTotalFee) && dbTotalFee >= 0 && dbTotalFee <= 50;
  const hasDbProfit = Number.isFinite(dbProfit) && dbProfit >= 0 && dbProfit <= 50;

  // Fonte única de verdade: `platform_financial_settings` (nunca sobrescrita por `nfse_config_fiscal` legado)
  const effectiveUbtProfit = hasDbProfit
    ? roundMoney(dbProfit)
    : hasDbTotal
      ? Math.max(0, roundMoney(dbTotalFee - subShareSum))
      : hasCanonicalNfseTaxa
        ? Math.max(0, roundMoney(canonicalNfseTaxa - subShareSum))
        : DEFAULT_PLATFORM_FINANCIAL_SETTINGS.ubtProfitPercent;

  const effectiveUbtTotalFee = hasDbTotal
    ? roundMoney(dbTotalFee)
    : roundMoney(effectiveUbtProfit + subShareSum);

  const parsed: PlatformFinancialSettings = {
    ubtTotalFeePercent: effectiveUbtTotalFee,
    ubtProfitPercent: effectiveUbtProfit,
    premioTrabalhadorPercent: Number(data.premio_trabalhador_percent ?? 0.5),
    premioConsumidorPercent: Number(data.premio_consumidor_percent ?? 0.5),
    godparentTomadorPercent: Number(data.godparent_tomador_percent ?? 0.5),
    godparentPrestadorPercent: Number(data.godparent_prestador_percent ?? 0.5),
    associacaoPercent: Number(data.associacao_percent ?? 0.5),
    creditCardFeePercent: Number(data.credit_card_fee_percent ?? 4.99),
    source: "platform_financial_settings",
  };

  if (
    !Number.isFinite(parsed.creditCardFeePercent) ||
    parsed.creditCardFeePercent < 0 ||
    parsed.creditCardFeePercent >= 50
  ) {
    parsed.creditCardFeePercent = DEFAULT_PLATFORM_FINANCIAL_SETTINGS.creditCardFeePercent;
  }

  return parsed;
}

async function fetchGatewayFeeSettings(): Promise<GatewayFeeSettings> {
  const pf = await fetchPlatformFinancialSettings();
  return {
    taxaPixPct: 0.0,
    taxaCardPct: pf.creditCardFeePercent,
    source: pf.source === "platform_financial_settings" ? "database" : "defaults",
  };
}

function calculateSplitAmounts(
  baseAmount: number,
  config: SplitConfig,
  feePct = 0,
  feeAmount = 0,
  ubtTotalFeePct = 10.0,
  deliveryFreightAmount = 0,
): SplitAmounts {
  const safeBaseCents = Math.max(0, Math.round(baseAmount * 100));
  const safeFreightCents = Math.min(
    safeBaseCents,
    Math.max(0, Math.round((Number(deliveryFreightAmount) || 0) * 100)),
  );
  const subtotalProdutosCents = safeBaseCents - safeFreightCents;
  const safeUbtFeePct = Number.isFinite(ubtTotalFeePct) && ubtTotalFeePct >= 0 && ubtTotalFeePct <= 50
    ? roundMoney(ubtTotalFeePct)
    : 10.0;

  // Regra definitiva v1.39.0:
  // - Comissão UBT (application_fee) incide EXCLUSIVAMENTE sobre subtotal_produtos (0% sobre taxa_entrega).
  // - Estabelecimento recebe (100% - taxa_ubt_pct) * subtotal_produtos + 100% de taxa_entrega.
  const applicationFeeCents = Math.round(subtotalProdutosCents * (safeUbtFeePct / 100));
  const providerProductsCents = subtotalProdutosCents - applicationFeeCents;
  const prestadorCents = providerProductsCents + safeFreightCents;

  // Distribuição em centavos (Hamilton) de applicationFeeCents entre as 6 cotas UBT
  const subWeights = [
    { key: "padrinho_prestador", pct: Math.max(0, Number(config.padrinho_prestador_pct ?? 0.5)), priority: 1 },
    { key: "padrinho_tomador", pct: Math.max(0, Number(config.padrinho_tomador_pct ?? 0.5)), priority: 2 },
    { key: "comunidade", pct: Math.max(0, Number(config.comunidade_pct ?? 0.5)), priority: 3 },
    { key: "premio_trabalhador", pct: Math.max(0, Number(config.premio_trabalhador_pct ?? 0.5)), priority: 4 },
    { key: "premio_consumidor", pct: Math.max(0, Number(config.premio_consumidor_pct ?? 0.5)), priority: 5 },
  ];
  const subPctSum = subWeights.reduce((sum, b) => sum + b.pct, 0);
  const ubtProfitPct = Math.max(0, safeUbtFeePct - subPctSum);

  const ubtBucketsRaw = safeUbtFeePct > 0
    ? [
      { key: "ubt", weight: ubtProfitPct, priority: 0 },
      ...subWeights.map((b) => ({
        key: b.key,
        weight: safeUbtFeePct < subPctSum && subPctSum > 0
          ? b.pct * (safeUbtFeePct / subPctSum)
          : b.pct,
        priority: b.priority,
      })),
    ]
    : [
      { key: "ubt", weight: 1, priority: 0 },
      ...subWeights.map((b) => ({ key: b.key, weight: 0, priority: b.priority })),
    ];

  const totalWeight = ubtBucketsRaw.reduce((sum, b) => sum + b.weight, 0) || 1;
  const ubtBuckets = ubtBucketsRaw.map((b) => {
    const exact = (applicationFeeCents * b.weight) / totalWeight;
    const floor = Math.floor(exact);
    return { ...b, floor, remainder: exact - floor, cents: floor };
  });

  const allocatedUbtCents = ubtBuckets.reduce((sum, b) => sum + b.floor, 0);
  let remainingUbtCents = applicationFeeCents - allocatedUbtCents;
  if (remainingUbtCents > 0) {
    const sorted = [...ubtBuckets].sort((a, b) => {
      if (Math.abs(b.remainder - a.remainder) > 1e-9) return b.remainder - a.remainder;
      return a.priority - b.priority;
    });
    for (let i = 0; i < sorted.length && remainingUbtCents > 0; i++) {
      sorted[i].cents += 1;
      remainingUbtCents -= 1;
    }
  }

  const centsByKey = Object.fromEntries(ubtBuckets.map((b) => [b.key, b.cents])) as Record<string, number>;
  const prestadorAmount = roundMoney(prestadorCents / 100);
  const ubtAmount = roundMoney((centsByKey.ubt ?? 0) / 100);
  const comunidadeAmount = roundMoney((centsByKey.comunidade ?? 0) / 100);
  const premioTrabalhador = roundMoney((centsByKey.premio_trabalhador ?? 0) / 100);
  const premioConsumidor = roundMoney((centsByKey.premio_consumidor ?? 0) / 100);
  const padrinhoPrestadorAmount = roundMoney((centsByKey.padrinho_prestador ?? 0) / 100);
  const padrinhoTomadorAmount = roundMoney((centsByKey.padrinho_tomador ?? 0) / 100);
  const applicationFee = roundMoney(applicationFeeCents / 100);
  const totalAmount = roundMoney(baseAmount + feeAmount);

  return {
    base_amount: roundMoney(safeBaseCents / 100),
    subtotal_produtos: roundMoney(subtotalProdutosCents / 100),
    taxa_entrega: roundMoney(safeFreightCents / 100),
    taxa_ubt_pct_aplicada: safeUbtFeePct,
    fee_pct: feePct,
    fee_amount: feeAmount,
    total_amount: totalAmount,
    prestador_amount: prestadorAmount,
    ubt_amount: ubtAmount,
    comunidade_amount: comunidadeAmount,
    premio_trabalhador: premioTrabalhador,
    premio_consumidor: premioConsumidor,
    padrinho_tomador_amount: padrinhoTomadorAmount,
    padrinho_prestador_amount: padrinhoPrestadorAmount,
    padrinho_amount: roundMoney(padrinhoTomadorAmount + padrinhoPrestadorAmount),
    application_fee: applicationFee,
  };
}

async function fetchSplitConfig(
  platformSettings?: PlatformFinancialSettings,
): Promise<{ config: SplitConfig; source: "database" | "defaults" }> {
  const pf = platformSettings ?? await fetchPlatformFinancialSettings();
  if (pf.source === "platform_financial_settings") {
    const ubtShareSum =
      pf.ubtProfitPercent +
      pf.associacaoPercent +
      pf.premioTrabalhadorPercent +
      pf.premioConsumidorPercent +
      pf.godparentTomadorPercent +
      pf.godparentPrestadorPercent;
    const prestadorPct = roundMoney(100 - ubtShareSum);
    const config: SplitConfig = {
      prestador_pct: prestadorPct,
      ubt_pct: pf.ubtProfitPercent,
      comunidade_pct: pf.associacaoPercent,
      premio_trabalhador_pct: pf.premioTrabalhadorPercent,
      premio_consumidor_pct: pf.premioConsumidorPercent,
      padrinho_tomador_pct: pf.godparentTomadorPercent,
      padrinho_prestador_pct: pf.godparentPrestadorPercent,
    };
    const percentageTotal = Object.values(config).reduce((sum, value) => sum + value, 0);
    if (Object.values(config).every(Number.isFinite) && Math.abs(Math.round(percentageTotal * 100) - 10000) <= 1) {
      return { config, source: "database" };
    }
  }

  const { data, error } = await adminClient()
    .from("split_config")
    .select("prestador_pct, ubt_pct, comunidade_pct, premio_trabalhador_pct, premio_consumidor_pct, padrinho_tomador_pct, padrinho_prestador_pct")
    .eq("id", 1)
    .maybeSingle();

  if (error || !data) {
    console.warn("[payment-gateway] split_config unavailable; using regulatory defaults", error?.message);
    return { config: REGULATORY_DEFAULTS, source: "defaults" };
  }

  const config: SplitConfig = {
    prestador_pct: Number(data.prestador_pct),
    ubt_pct: Number(data.ubt_pct),
    comunidade_pct: Number(data.comunidade_pct),
    premio_trabalhador_pct: Number(data.premio_trabalhador_pct),
    premio_consumidor_pct: Number(data.premio_consumidor_pct),
    padrinho_tomador_pct: Number(data.padrinho_tomador_pct),
    padrinho_prestador_pct: Number(data.padrinho_prestador_pct),
  };
  const percentageTotal = Object.values(config).reduce((sum, value) => sum + value, 0);
  if (!Object.values(config).every(Number.isFinite) || Math.abs(Math.round(percentageTotal * 100) - 10000) > 1) {
    throw new HttpError(500, "invalid_split_configuration", "A configuração de split deve totalizar 100%.");
  }
  return { config, source: "database" };
}

async function logAuditEvent(
  transactionType: string,
  status: string,
  payload?: Record<string, unknown>,
  errorDetails?: string,
): Promise<void> {
  try {
    const { error } = await adminClient().from("financial_audit_logs").insert({
      transaction_type: transactionType,
      status,
      payload: payload ?? null,
      error_details: errorDetails?.slice(0, 4000) ?? null,
    });
    if (error) console.error("[payment-gateway] audit insert failed", error.message);
  } catch (error) {
    console.error("[payment-gateway] audit logger failed", error);
  }
}

async function authenticatedUserId(req: Request): Promise<string> {
  const authorization = req.headers.get("authorization") || "";
  const jwt = authorization.replace(/^Bearer\s+/i, "").trim();
  if (!jwt) throw new HttpError(401, "missing_authorization", "Autenticação obrigatória.");

  const { data, error } = await adminClient().auth.getUser(jwt);
  if (error || !data.user) {
    throw new HttpError(401, "invalid_authorization", "Sessão inválida ou expirada.");
  }
  return data.user.id;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function tokenEncryptionKey(): Promise<CryptoKey | null> {
  const encoded = Deno.env.get("MP_TOKEN_ENCRYPTION_KEY")?.trim();
  if (!encoded) return null;
  const bytes = base64ToBytes(encoded);
  if (bytes.length !== 32) throw new Error("MP_TOKEN_ENCRYPTION_KEY must decode to exactly 32 bytes");
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function encryptToken(value: string, environment: MpEnvironment): Promise<string> {
  const key = await tokenEncryptionKey();
  if (!key) {
    if (environment === "production") {
      throw new Error("MP_TOKEN_ENCRYPTION_KEY is required in production");
    }
    return `plain:${value}`;
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(value),
  );
  return `v1:${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(cipher))}`;
}

async function decryptToken(value: string, environment: MpEnvironment): Promise<string> {
  if (value.startsWith("v1:")) {
    const [, ivValue, cipherValue] = value.split(":");
    const key = await tokenEncryptionKey();
    if (!key || !ivValue || !cipherValue) throw new Error("Seller OAuth token cannot be decrypted");
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64ToBytes(ivValue) },
      key,
      base64ToBytes(cipherValue),
    );
    return new TextDecoder().decode(plain);
  }
  if (value.startsWith("plain:") && environment === "sandbox") return value.slice(6);
  if (environment === "sandbox") return value;
  throw new Error("Unencrypted Seller OAuth token is not allowed in production");
}

function assertUuid(value: unknown, field: string): string {
  const normalized = String(value || "").trim();
  if (!UUID_RE.test(normalized)) {
    throw new HttpError(400, `invalid_${field}`, `${field} deve ser um UUID válido.`);
  }
  return normalized;
}

function optionalUuid(value: unknown, field: string): string | null {
  if (value === undefined || value === null || value === "") return null;
  return assertUuid(value, field);
}

function normalizeServiceType(value: unknown): ServiceType {
  const service = String(value || "").trim().toLowerCase();
  if (service === "mototaxi") return "mototaxi";
  if (service === "carro" || service === "carros") return "carro";
  if (service === "diarista" || service === "services") return "diarista";
  if (service === "ambulante" || service === "delivery") return "ambulante";
  if (service === "adega" || service === "adegas") return "adega";
  if (service === "pizza" || service === "pizzas" || service === "pizzaria" || service === "pizzarias") return "pizza";
  if (service === "barco" || service === "barcos" || service === "barco_reserva") return "barcos";
  if (service === "pet_pedido" || service === "pet_pedidos" || service === "pet_racao") return "pet_pedido";
  if (service === "pet_servico" || service === "pet_servicos" || service === "pet" || service === "pets") return "pet_servico";
  throw new HttpError(400, "invalid_service_type", "service_type não suportado.");
}

function validateAmount(value: unknown): number {
  const amount = Number(value);
  const configuredMax = Number(Deno.env.get("MP_MAX_PAYMENT_AMOUNT") || 100000);
  if (!Number.isFinite(amount) || amount <= 0 || amount > configuredMax) {
    throw new HttpError(400, "invalid_transaction_amount", "transaction_amount está fora do intervalo permitido.");
  }
  return roundMoney(amount);
}

function resolvePaymentAttemptId(
  body: Record<string, any>,
  allowAutoGeneratedForDeliveryPix = false,
): {
  id: string;
  source: "payment_attempt_id" | "idempotency_key" | "legacy_external_reference" | "delivery_pix_auto";
} {
  if (body.payment_attempt_id !== undefined && body.payment_attempt_id !== null) {
    return { id: assertUuid(body.payment_attempt_id, "payment_attempt_id"), source: "payment_attempt_id" };
  }
  if (body.idempotency_key !== undefined && body.idempotency_key !== null) {
    return { id: assertUuid(body.idempotency_key, "idempotency_key"), source: "idempotency_key" };
  }

  // Compatibilidade transitória com o bundle anterior do CheckoutUniversal,
  // que usava o UUID da corrida em external_reference e não enviava uma
  // payment_attempt_id separada. O frontend atual sempre envia o novo campo.
  if (body.external_reference !== undefined && body.external_reference !== null) {
    return {
      id: assertUuid(body.external_reference, "external_reference"),
      source: "legacy_external_reference",
    };
  }

  if (allowAutoGeneratedForDeliveryPix) {
    return {
      id: crypto.randomUUID(),
      source: "delivery_pix_auto",
    };
  }

  throw new HttpError(
    400,
    "invalid_payment_attempt_id",
    "payment_attempt_id é obrigatório e deve ser um UUID.",
  );
}

function resolvePayerEmail(body: Record<string, any>, environment: MpEnvironment): string {
  if (environment === "sandbox") {
    const testBuyerEmail = (Deno.env.get("MP_TEST_PAYER_EMAIL") || "").trim().toLowerCase();
    if (!EMAIL_RE.test(testBuyerEmail) || !testBuyerEmail.endsWith("@testuser.com")) {
      throw new HttpError(
        500,
        "invalid_test_buyer_configuration",
        "MP_TEST_PAYER_EMAIL deve conter o e-mail de uma conta Buyer Test User.",
      );
    }
    const forbidden = (Deno.env.get("MP_TEST_SELLER_EMAILS") || "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean);
    if (forbidden.includes(testBuyerEmail)) {
      throw new HttpError(500, "test_self_payment", "Buyer Test User não pode ser a conta Marketplace/Seller.");
    }
    return testBuyerEmail;
  }

  const payerEmail = String(body.payer_email || body.payer?.email || "").trim().toLowerCase();
  if (!EMAIL_RE.test(payerEmail) || payerEmail.endsWith("@testuser.com")) {
    throw new HttpError(400, "invalid_payer_email", "payer.email de produção é inválido.");
  }
  return payerEmail;
}

async function resolvePaymentRoute(providerId: string, environment: MpEnvironment): Promise<RoutingDecision> {
  const platformToken = platformAccessToken(environment);
  const { data: sellerAccount, error } = await adminClient()
    .from("marketplace_accounts")
    .select("id, mercado_pago_user_id, access_token_encrypted, ambiente, status, token_expiration, token_metadata")
    .eq("user_id", providerId)
    .eq("ambiente", environment)
    .eq("status", "CONNECTED")
    .order("connected_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    throw new HttpError(503, "seller_account_lookup_failed", "Não foi possível resolver a conta recebedora.");
  }

  if (!sellerAccount) {
    if (!platformToken) throw new HttpError(500, "missing_platform_token", "Access Token da plataforma não configurado.");
    return {
      mode: "platform_fallback",
      authToken: platformToken,
      checkoutPublicKey: null,
      marketplaceAccountId: null,
      mercadoPagoUserId: null,
      collectorScope: "platform",
      fallbackReason: "seller_not_connected",
    };
  }

  const allowedSandboxSellers = (Deno.env.get("MP_TEST_SELLER_USER_IDS") || "")
    .split(",")
    .map((userId) => userId.trim())
    .filter(Boolean);
  if (
    environment === "sandbox" && allowedSandboxSellers.length > 0 &&
    !allowedSandboxSellers.includes(String(sellerAccount.mercado_pago_user_id || ""))
  ) {
    throw new HttpError(
      409,
      "seller_test_user_mismatch",
      "A conta OAuth vinculada não é o Seller Test User autorizado para este Sandbox.",
    );
  }

  if (sellerAccount.token_expiration && new Date(sellerAccount.token_expiration).getTime() <= Date.now()) {
    if (!platformToken) throw new HttpError(500, "missing_platform_token", "Access Token da plataforma não configurado.");
    return {
      mode: "platform_fallback",
      authToken: platformToken,
      checkoutPublicKey: null,
      marketplaceAccountId: sellerAccount.id,
      mercadoPagoUserId: null,
      collectorScope: "platform",
      fallbackReason: "seller_token_expired",
    };
  }

  const liveMode = sellerAccount.token_metadata?.live_mode;
  if (typeof liveMode === "boolean" && liveMode !== (environment === "production")) {
    throw new HttpError(409, "seller_environment_mismatch", "A credencial OAuth do Seller pertence a outro ambiente.");
  }

  if (!sellerAccount.access_token_encrypted) {
    throw new HttpError(409, "seller_token_missing", "A conta do Seller está CONNECTED, mas não possui Access Token.");
  }

  const sellerToken = (await decryptToken(sellerAccount.access_token_encrypted, environment)).trim();
  if (!sellerToken) throw new HttpError(409, "seller_token_missing", "Access Token OAuth do Seller está vazio.");

  const sellerMpUserId = String(sellerAccount.mercado_pago_user_id || "").trim() || null;

  return {
    mode: "seller_oauth_split",
    authToken: sellerToken,
    checkoutPublicKey: String(sellerAccount.token_metadata?.public_key || "").trim() || null,
    marketplaceAccountId: sellerAccount.id,
    mercadoPagoUserId: sellerMpUserId,
    collectorScope: sellerMpUserId ? `seller:${sellerMpUserId}` : `account:${sellerAccount.id}`,
    fallbackReason: null,
  };
}

async function handleGetCheckoutConfig(req: Request, body: Record<string, any>): Promise<Response> {
  const environment = paymentEnvironment();
  const providerId = assertUuid(body.provider_id ?? body.providerId, "provider_id");
  const [route, platformSettings] = await Promise.all([
    resolvePaymentRoute(providerId, environment),
    fetchPlatformFinancialSettings(),
  ]);
  if (route.mode === "seller_oauth_split" && !route.checkoutPublicKey) {
    throw new HttpError(
      409,
      "seller_public_key_missing",
      "A conta OAuth do Seller não possui Public Key para tokenizar o cartão.",
    );
  }
  const platformPublicKey = (Deno.env.get("MP_PUBLIC_KEY") || Deno.env.get("MERCADOPAGO_PUBLIC_KEY") || "").trim() || null;
  return json(req, {
    success: true,
    environment,
    payment_route: route.mode,
    public_key: route.checkoutPublicKey || platformPublicKey,
    fallback_reason: route.fallbackReason,
    fee_settings: {
      taxa_pix_pct: 0.0,
      taxa_cartao_pct: platformSettings.creditCardFeePercent,
      credit_card_fee_percent: platformSettings.creditCardFeePercent,
      ubt_total_fee_percent: platformSettings.ubtTotalFeePercent,
      source: platformSettings.source === "platform_financial_settings" ? "database" : "defaults",
    },
  });
}

function sanitizePayer(body: Record<string, any>, email: string): Record<string, unknown> {
  const payer = body.payer && typeof body.payer === "object" ? body.payer : {};
  const firstName = String(body.payer_first_name || payer.first_name || "").trim().slice(0, 60);
  const lastName = String(body.payer_last_name || payer.last_name || "").trim().slice(0, 60);
  const rawIdentification = body.payer_identification || payer.identification;
  const identificationNumber = String(rawIdentification?.number || "").replace(/\D/g, "").slice(0, 20);
  const identificationType = String(rawIdentification?.type || "CPF").trim().toUpperCase().slice(0, 10);

  return {
    email,
    ...(firstName ? { first_name: firstName } : {}),
    ...(lastName ? { last_name: lastName } : {}),
    ...(identificationNumber
      ? { identification: { type: identificationType, number: identificationNumber } }
      : {}),
  };
}

async function createMercadoPagoPayment(input: {
  authToken: string;
  idempotencyKey: string;
  transactionAmount: number;
  description: string;
  paymentMethodId: string;
  payer: Record<string, unknown>;
  cardToken?: string;
  installments: number;
  externalReference: string;
  metadata: Record<string, unknown>;
  applicationFee?: number;
}): Promise<MpResult> {
  const isCard = Boolean(input.cardToken) || input.paymentMethodId !== "pix";
  if (isCard && !input.cardToken) {
    throw new HttpError(400, "missing_card_token", "Pagamento com cartão exige tokenização prévia.");
  }

  const notificationUrl = (
    Deno.env.get("MP_WEBHOOK_URL") ||
    (supabaseUrl ? `${supabaseUrl}/functions/v1/payment-webhook` : "")
  ).trim();

  const payload: Record<string, unknown> = {
    transaction_amount: input.transactionAmount,
    description: input.description,
    payment_method_id: input.paymentMethodId,
    payer: input.payer,
    external_reference: input.externalReference,
    metadata: input.metadata,
    ...(notificationUrl ? { notification_url: notificationUrl } : {}),
    ...(input.applicationFee !== undefined ? { application_fee: input.applicationFee } : {}),
    ...(input.cardToken ? { token: input.cardToken } : {}),
    ...(isCard ? { installments: input.installments } : {}),
  };

  const maxAttempts = 2;
  let lastResult: MpResult = {
    ok: false,
    httpStatus: 502,
    outcomeUnknown: true,
    data: { error: "gateway_network_error", message: "Falha de rede ao comunicar com o Mercado Pago." },
  };

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch("https://api.mercadopago.com/v1/payments", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${input.authToken}`,
          "Content-Type": "application/json",
          "Accept": "application/json",
          "X-Idempotency-Key": input.idempotencyKey,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const raw = await response.text();
      let data: Record<string, any>;
      try {
        data = raw ? JSON.parse(raw) : {};
      } catch {
        data = { error: "invalid_gateway_response", message: "Mercado Pago retornou uma resposta inválida." };
      }
      lastResult = { ok: response.ok, httpStatus: response.status, data };
      // Retry idempotente (mesma X-Idempotency-Key) apenas em falhas transitórias 5xx do Mercado Pago
      if (response.ok || response.status < 500 || attempt === maxAttempts) {
        return lastResult;
      }
      console.warn(
        `[payment-gateway] MP transient HTTP ${response.status} on attempt ${attempt}; retrying idempotently...`,
      );
    } catch (error) {
      const timeoutError = error instanceof DOMException && error.name === "AbortError";
      lastResult = {
        ok: false,
        httpStatus: timeoutError ? 504 : 502,
        outcomeUnknown: true,
        data: {
          error: timeoutError ? "gateway_timeout" : "gateway_network_error",
          message: timeoutError
            ? "Timeout ao comunicar com o Mercado Pago."
            : "Falha de rede ao comunicar com o Mercado Pago.",
        },
      };
      if (attempt === maxAttempts) {
        return lastResult;
      }
    } finally {
      clearTimeout(timeout);
    }
    await new Promise((r) => setTimeout(r, 550));
  }

  return lastResult;
}

function ledgerStatus(mpStatus: string | undefined, failure: boolean): string {
  if (failure) return "rejected";
  if (["approved", "in_mediation", "rejected", "refunded", "charged_back"].includes(mpStatus || "")) {
    return mpStatus!;
  }
  return "pending";
}

async function resolveGodparentSplitContext(
  tomadorId: string | null,
  providerId: string,
  explicitTomadorGodparentId: string | null,
  explicitPrestadorGodparentId: string | null,
): Promise<{
  godparentTomadorId: string | null;
  godparentPrestadorId: string | null;
  statusRepasseTomador: "nao_aplicavel" | "pendente_repasse" | "contingenciado";
  statusRepassePrestador: "nao_aplicavel" | "pendente_repasse" | "contingenciado";
}> {
  let godparentTomadorId = explicitTomadorGodparentId;
  let godparentPrestadorId = explicitPrestadorGodparentId;

  const idsToFetch = [tomadorId, providerId].filter(Boolean) as string[];
  if ((!godparentTomadorId || !godparentPrestadorId) && idsToFetch.length > 0) {
    const { data: usersData } = await adminClient()
      .from("usuarios")
      .select("id, padrinho_id")
      .in("id", idsToFetch);

    if (usersData) {
      for (const u of usersData) {
        if (!godparentTomadorId && tomadorId && u.id === tomadorId && u.padrinho_id) {
          godparentTomadorId = u.padrinho_id;
        }
        if (!godparentPrestadorId && u.id === providerId && u.padrinho_id) {
          godparentPrestadorId = u.padrinho_id;
        }
      }
    }
  }

  const godparentIds = [godparentTomadorId, godparentPrestadorId].filter(Boolean) as string[];
  const hasPixKeyByUser = new Map<string, boolean>();
  if (godparentIds.length > 0) {
    const { data: godparentUsers } = await adminClient()
      .from("usuarios")
      .select("id, chave_pix")
      .in("id", godparentIds);
    for (const gp of godparentUsers || []) {
      const hasPix = typeof gp.chave_pix === "string" && gp.chave_pix.trim().length > 0;
      if (gp.id && hasPix) hasPixKeyByUser.set(gp.id, true);
    }
  }

  const statusRepasseTomador = !godparentTomadorId
    ? "nao_aplicavel"
    : hasPixKeyByUser.get(godparentTomadorId)
      ? "pendente_repasse"
      : "contingenciado";

  const statusRepassePrestador = !godparentPrestadorId
    ? "nao_aplicavel"
    : hasPixKeyByUser.get(godparentPrestadorId)
      ? "pendente_repasse"
      : "contingenciado";

  return {
    godparentTomadorId,
    godparentPrestadorId,
    statusRepasseTomador,
    statusRepassePrestador,
  };
}

async function resolveProviderAssociationContext(
  providerId: string,
  explicitEntityId: string | null,
): Promise<{
  entityId: string | null;
  statusRepasseEntity: "nao_aplicavel" | "pendente_repasse" | "contingenciado";
}> {
  let resolvedEntityId = explicitEntityId;

  if (!resolvedEntityId) {
    const { data: providerUser } = await adminClient()
      .from("usuarios")
      .select("associacao_id")
      .eq("id", providerId)
      .maybeSingle();
    if (providerUser?.associacao_id) {
      resolvedEntityId = String(providerUser.associacao_id);
    }
  }

  if (!resolvedEntityId) {
    const { data: providerAssoc } = await adminClient()
      .from("provider_associations")
      .select("association_id")
      .eq("provider_id", providerId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (providerAssoc?.association_id) {
      resolvedEntityId = String(providerAssoc.association_id);
    }
  }

  if (!resolvedEntityId) {
    return { entityId: null, statusRepasseEntity: "nao_aplicavel" };
  }

  const { data: assocRow } = await adminClient()
    .from("associations")
    .select("id, chave_pix")
    .eq("id", resolvedEntityId)
    .maybeSingle();

  if (!assocRow?.id) {
    return { entityId: null, statusRepasseEntity: "nao_aplicavel" };
  }

  const hasPixKey = Boolean(String(assocRow.chave_pix || "").trim());
  return {
    entityId: String(assocRow.id),
    statusRepasseEntity: hasPixKey ? "pendente_repasse" : "contingenciado",
  };
}

async function populateSplitLedgerSafe(transactionIdOrPagamentoId: {
  pagamentoId?: string | null;
  transactionId?: string | null;
}): Promise<void> {
  try {
    let pagamentoId = transactionIdOrPagamentoId.pagamentoId || null;
    if (!pagamentoId && transactionIdOrPagamentoId.transactionId) {
      const { data: row } = await adminClient()
        .from("pagamentos_split")
        .select("id")
        .eq("transaction_id", transactionIdOrPagamentoId.transactionId)
        .maybeSingle();
      pagamentoId = row?.id ? String(row.id) : null;
    }
    if (!pagamentoId) return;
    const { error } = await adminClient().rpc("populate_split_ledger_for_payment", {
      p_pagamento_id: pagamentoId,
    });
    if (error) {
      console.error("[payment-gateway] populate_split_ledger_for_payment failed:", error.message);
    }
  } catch (err) {
    console.error("[payment-gateway] populate_split_ledger_for_payment exception:", err);
  }
}

async function reserveSplitRecord(input: {
  transactionId: string;
  idempotencyKey: string;
  serviceType: ServiceType;
  serviceId: string;
  providerId: string;
  tomadorId: string | null;
  split: SplitAmounts;
  route: RoutingDecision;
  environment: MpEnvironment;
  entityId: string | null;
  statusRepasseEntity: "nao_aplicavel" | "pendente_repasse" | "contingenciado";
  godparentTomadorId: string | null;
  godparentPrestadorId: string | null;
  statusRepasseGodparentTomador: "nao_aplicavel" | "pendente_repasse" | "contingenciado";
  statusRepasseGodparentPrestador: "nao_aplicavel" | "pendente_repasse" | "contingenciado";
  paymentMethod: "pix" | "card";
}): Promise<void> {
  const cardFeeAmount = input.paymentMethod === "card" ? input.split.fee_amount : 0;
  const cardFeePctApplied = input.paymentMethod === "card" ? input.split.fee_pct : 0;
  const chargedAmount = input.split.total_amount;
  const record = {
    transaction_id: input.transactionId,
    idempotency_key: input.idempotencyKey,
    status: "pending",
    service_type: input.serviceType,
    service_id: input.serviceId,
    provider_id: input.providerId,
    tomador_id: input.tomadorId,
    base_amount: input.split.base_amount,
    subtotal_produtos: input.split.subtotal_produtos,
    taxa_entrega: input.split.taxa_entrega,
    taxa_ubt_pct_aplicada: input.split.taxa_ubt_pct_aplicada,
    card_fee_amount: cardFeeAmount,
    charged_amount: chargedAmount,
    card_fee_percent_applied: cardFeePctApplied,
    payment_method_fee_pct: input.split.fee_pct,
    payment_method_fee_amount: input.split.fee_amount,
    payment_method: input.paymentMethod,
    total_amount: chargedAmount,
    provider_amount: input.split.prestador_amount,
    ubt_amount: input.split.ubt_amount,
    entity_amount: input.split.comunidade_amount,
    entity_id: input.entityId,
    status_repasse_entity: input.statusRepasseEntity,
    prize_worker_amount: input.split.premio_trabalhador,
    prize_consumer_amount: input.split.premio_consumidor,
    godparent_tomador_amount: input.split.padrinho_tomador_amount,
    godparent_tomador_id: input.godparentTomadorId,
    status_repasse_godparent_tomador: input.statusRepasseGodparentTomador,
    godparent_prestador_amount: input.split.padrinho_prestador_amount,
    godparent_prestador_id: input.godparentPrestadorId,
    status_repasse_godparent_prestador: input.statusRepasseGodparentPrestador,
    godparent_amount: input.split.padrinho_amount,
    godparent_id: input.godparentTomadorId ?? input.godparentPrestadorId,
    refunded_amount: 0,
    payment_route: input.route.mode,
    provider_payout_status: input.route.mode === "platform_fallback" ? "pending" : "not_required",
    provider_payout_amount: input.split.prestador_amount,
    application_fee_amount: input.route.mode === "seller_oauth_split" ? input.split.application_fee : 0,
    platform_collected_amount: input.route.mode === "platform_fallback"
      ? input.split.total_amount
      : input.split.application_fee,
    marketplace_account_id: input.route.marketplaceAccountId,
    environment: input.environment,
    routing_reason: input.route.fallbackReason,
  };

  const { error } = await adminClient().from("pagamentos_split").insert(record);
  if (!error) return;
  if (error.code !== "23505") {
    console.error("[payment-gateway] pagamentos_split insert failed", {
      code: error.code,
      message: error.message,
      details: error.details,
      hint: error.hint,
      service_type: input.serviceType,
      service_id: input.serviceId,
    });
    throw new HttpError(
      503,
      "split_reservation_failed",
      "Não foi possível reservar o lançamento contábil.",
      input.environment === "sandbox"
        ? { code: error.code, message: error.message, details: error.details }
        : { code: error.code },
    );
  }

  const { data: existing, error: readError } = await adminClient()
    .from("pagamentos_split")
    .select("idempotency_key, service_id, provider_id, total_amount")
    .eq("transaction_id", input.transactionId)
    .single();
  if (
    readError || !existing || existing.idempotency_key !== input.idempotencyKey ||
    existing.service_id !== input.serviceId || existing.provider_id !== input.providerId ||
    Number(existing.total_amount) !== input.split.total_amount
  ) {
    throw new HttpError(409, "idempotency_conflict", "A chave idempotente já foi usada com outro pagamento.");
  }
}

async function finalizeSplitRecord(input: {
  transactionId: string;
  mpResult: MpResult;
  route: RoutingDecision;
  serviceType?: string;
}): Promise<boolean> {
  const mpStatus = String(input.mpResult.data?.status || "");
  const rejected = !input.mpResult.ok || mpStatus === "rejected";
  const isEscrowPinVertical = ["mototaxi", "carro", "ambulante", "barcos", "diarista", "pet_pedido", "pet_servico"].includes(
    String(input.serviceType || "").toLowerCase(),
  );
  const payoutStatus = rejected && !input.mpResult.outcomeUnknown
    ? "cancelled"
    : isEscrowPinVertical
      ? "pending"
      : input.route.mode === "seller_oauth_split"
        ? "not_required"
        : "pending";
  const lastError = rejected
    ? {
      error: input.mpResult.data?.error || "payment_rejected",
      message: input.mpResult.data?.message || null,
      cause: input.mpResult.data?.cause || null,
      http_status: input.mpResult.httpStatus,
      outcome_unknown: Boolean(input.mpResult.outcomeUnknown),
    }
    : null;

  const { error } = await adminClient()
    .from("pagamentos_split")
    .update({
      status: ledgerStatus(mpStatus, rejected && !input.mpResult.outcomeUnknown),
      gateway_payment_id: input.mpResult.data?.id ? String(input.mpResult.data.id) : null,
      gateway_status: mpStatus || (input.mpResult.outcomeUnknown ? "unknown" : "failed"),
      gateway_status_detail: input.mpResult.data?.status_detail || null,
      provider_payout_status: payoutStatus,
      last_error: lastError,
      updated_at: new Date().toISOString(),
    })
    .eq("transaction_id", input.transactionId);
  if (error) console.error("[payment-gateway] split finalization failed", error.message);
  return !error;
}

const collectorEmailCache = new Map<string, string>();

async function resolveCollectorEmail(authToken: string): Promise<string> {
  const cacheKey = authToken.slice(-16);
  const cached = collectorEmailCache.get(cacheKey);
  if (cached) return cached;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch("https://api.mercadopago.com/users/me", {
      headers: { Authorization: `Bearer ${authToken}`, Accept: "application/json" },
      signal: controller.signal,
    });
    if (res.ok) {
      const me = await res.json().catch(() => ({}));
      const email = String(me?.email || "").trim().toLowerCase();
      if (email) {
        collectorEmailCache.set(cacheKey, email);
        return email;
      }
    }
  } catch {
    // non-blocking
  } finally {
    clearTimeout(timeout);
  }
  return "ubt.servicos@gmail.com";
}

function translateMercadoPagoError(data: Record<string, any>): string {
  const rawMessage = String(data?.message || data?.error || "")
    .replace(/rendernull\b/gi, "render")
    .replace(/null\s*$/i, "")
    .trim();
  const causeDescriptions = Array.isArray(data?.cause)
    ? data.cause.map((c: any) => String(c?.description || "")).join(" ")
    : "";
  const combined = `${rawMessage} ${causeDescriptions}`.toLowerCase();

  if (
    combined.includes("internal_error") ||
    combined.includes("internal server error") ||
    combined.includes("service unavailable") ||
    combined.includes("bad gateway")
  ) {
    return "Instabilidade momentânea na API do Mercado Pago. Tente novamente em alguns segundos.";
  }
  if (combined.includes("without key enabled for qr render")) {
    return "Chave PIX ainda não está ativada para QR Code na conta Mercado Pago recebedora. Ative a chave PIX (CNPJ 68.394.558/0001-32) no app Mercado Pago e tente novamente.";
  }
  if (combined.includes("payer and collector cannot be the same") || combined.includes("cannot pay to yourself")) {
    return "O pagador e o recebedor não podem usar a mesma conta Mercado Pago. Tente novamente com um e-mail diferente.";
  }
  if (combined.includes("invalid payer email") || combined.includes("payer.email")) {
    return "E-mail do pagador inválido para processamento no Mercado Pago.";
  }
  if (combined.includes("transaction_amount") || combined.includes("invalid amount")) {
    return "Valor da cobrança inválido para processamento no Mercado Pago.";
  }
  return rawMessage || "Pagamento rejeitado pelo Mercado Pago.";
}

function mpErrorDetails(data: Record<string, any>): Array<{ code?: string | number; description: string }> {
  if (Array.isArray(data?.cause)) {
    return data.cause.slice(0, 10).map((cause: any) => ({
      code: cause?.code,
      description: String(cause?.description || "Erro não detalhado")
        .replace(/rendernull\b/gi, "render")
        .replace(/null\s*$/i, "")
        .trim()
        .slice(0, 500),
    }));
  }
  return [{ code: data?.error, description: translateMercadoPagoError(data).slice(0, 500) }];
}

function allowedRedirectUri(requested: unknown): string {
  const allowed = (Deno.env.get("MP_REDIRECT_URIS") || Deno.env.get("MP_REDIRECT_URI") || "")
    .split(",")
    .map((uri) => uri.trim())
    .filter(Boolean);
  const candidate = String(requested || allowed[0] || "").trim();
  if (!candidate || !allowed.includes(candidate)) {
    throw new HttpError(400, "invalid_redirect_uri", "redirect_uri não está na allowlist MP_REDIRECT_URIS.");
  }
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new HttpError(400, "invalid_redirect_uri", "redirect_uri inválida.");
  }
  if (paymentEnvironment() === "production" && parsed.protocol !== "https:") {
    throw new HttpError(400, "insecure_redirect_uri", "OAuth em produção exige redirect_uri HTTPS.");
  }
  return candidate;
}

async function resolveCanonicalUsuarioId(authUid: string): Promise<string> {
  try {
    const { data: direct } = await adminClient()
      .from("usuarios")
      .select("id")
      .eq("id", authUid)
      .maybeSingle();
    if (direct?.id) return direct.id;

    const { data: authUser } = await adminClient().auth.admin.getUserById(authUid);
    const email = String(authUser?.user?.email || "").trim().toLowerCase();
    if (email) {
      const { data: byEmail } = await adminClient()
        .from("usuarios")
        .select("id")
        .ilike("email", email)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (byEmail?.id) return byEmail.id;
    }
  } catch (err) {
    console.warn("[payment-gateway] resolveCanonicalUsuarioId fallback:", err);
  }
  return authUid;
}

async function handleGetOAuthUrl(req: Request, body: Record<string, any>, userId: string): Promise<Response> {
  const clientId = (Deno.env.get("MERCADOPAGO_CLIENT_ID") || Deno.env.get("MP_CLIENT_ID") || "").trim();
  if (!clientId) throw new HttpError(500, "missing_client_id", "Client ID do Mercado Pago não configurado.");

  const redirectUri = allowedRedirectUri(body.redirect_uri);
  const canonicalUserId = await resolveCanonicalUsuarioId(userId);
  const state = crypto.randomUUID();
  const { error } = await adminClient().from("marketplace_oauth_connections").insert({
    user_id: canonicalUserId,
    state_reference: state,
    authorization_status: "started",
  });
  if (error) throw new HttpError(503, "oauth_state_persist_failed", "Não foi possível iniciar o vínculo OAuth.");

  const params = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    platform_id: "mp",
    state,
    redirect_uri: redirectUri,
  });
  return json(req, {
    success: true,
    oauth_url: `https://auth.mercadopago.com.br/authorization?${params.toString()}`,
    client_id: clientId,
    redirect_uri: redirectUri,
    state,
    environment: paymentEnvironment(),
  });
}

async function handleExchangeOAuthCode(req: Request, body: Record<string, any>, userId: string): Promise<Response> {
  const environment = paymentEnvironment();
  const clientId = (Deno.env.get("MERCADOPAGO_CLIENT_ID") || Deno.env.get("MP_CLIENT_ID") || "").trim();
  const clientSecret = (Deno.env.get("MERCADOPAGO_CLIENT_SECRET") || Deno.env.get("MP_CLIENT_SECRET") || "").trim();
  const code = String(body.code || "").trim();
  const state = String(body.state || "").trim();
  const redirectUri = allowedRedirectUri(body.redirect_uri);
  if (!clientId || !clientSecret) throw new HttpError(500, "missing_oauth_credentials", "Credenciais OAuth não configuradas.");
  if (!code || code.length > 500) throw new HttpError(400, "invalid_oauth_code", "Authorization code inválido.");
  if (!UUID_RE.test(state)) throw new HttpError(400, "invalid_oauth_state", "OAuth state inválido.");

  const canonicalUserId = await resolveCanonicalUsuarioId(userId);
  const { data: connection, error: stateError } = await adminClient()
    .from("marketplace_oauth_connections")
    .select("id, created_at")
    .in("user_id", Array.from(new Set([canonicalUserId, userId])))
    .eq("state_reference", state)
    .eq("authorization_status", "started")
    .maybeSingle();
  if (stateError || !connection || Date.now() - new Date(connection.created_at).getTime() > 60 * 60 * 1000) {
    throw new HttpError(400, "oauth_state_mismatch", "OAuth state ausente, expirado ou já utilizado. Clique em Conectar Mercado Pago novamente.");
  }

  const tokenResponse = await fetch("https://api.mercadopago.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Accept": "application/json" },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      ...(environment === "sandbox" ? { test_token: true } : {}),
    }),
  });
  const tokenData = await tokenResponse.json().catch(() => ({}));
  if (!tokenResponse.ok || !tokenData?.access_token) {
    await adminClient().from("marketplace_oauth_connections").update({
      authorization_status: "failed",
      error_code: String(tokenData?.error || tokenResponse.status),
      error_message: String(tokenData?.message || tokenData?.error_description || "OAuth rejected").slice(0, 1000),
      updated_at: new Date().toISOString(),
    }).eq("id", connection.id);
    const rawOAuthErr = String(tokenData?.message || tokenData?.error_description || "").toLowerCase();
    const friendlyMsg = rawOAuthErr.includes("redirect_uri")
      ? "A URL de redirecionamento não corresponde à configurada no painel Mercado Pago Developers."
      : rawOAuthErr.includes("invalid_grant") || rawOAuthErr.includes("code")
        ? "O código de autorização expirou ou já foi utilizado. Clique em Conectar Mercado Pago novamente."
        : "Mercado Pago recusou a vinculação da conta. Tente novamente com sua conta pessoal/comercial do Mercado Pago.";
    throw new HttpError(400, "oauth_token_exchange_failed", friendlyMsg, {
      status: tokenResponse.status,
      error: tokenData?.error,
      message: tokenData?.message || tokenData?.error_description,
    });
  }

  if (typeof tokenData.live_mode === "boolean" && tokenData.live_mode !== (environment === "production")) {
    throw new HttpError(409, "oauth_environment_mismatch", "O token OAuth retornado pertence a outro ambiente.");
  }

  const oauthUserId = String(tokenData.user_id || "").trim();
  const allowedSandboxSellers = (Deno.env.get("MP_TEST_SELLER_USER_IDS") || "")
    .split(",")
    .map((sellerId) => sellerId.trim())
    .filter(Boolean);
  if (environment === "sandbox" && allowedSandboxSellers.length > 0 && !allowedSandboxSellers.includes(oauthUserId)) {
    await adminClient().from("marketplace_oauth_connections").update({
      authorization_status: "failed",
      error_code: "oauth_test_seller_mismatch",
      error_message: "OAuth autorizado com uma conta diferente do Seller Test User configurado.",
      updated_at: new Date().toISOString(),
    }).eq("id", connection.id);
    throw new HttpError(
      409,
      "oauth_test_seller_mismatch",
      "Entre no Mercado Pago com o Seller Test User configurado antes de autorizar.",
    );
  }

  const now = new Date();
  const expiresIn = Number(tokenData.expires_in);
  const tokenMetadata = {
    live_mode: tokenData.live_mode,
    scope: tokenData.scope,
    token_type: tokenData.token_type,
    public_key: tokenData.public_key,
  };
  const { data: account, error: upsertError } = await adminClient().from("marketplace_accounts").upsert({
    user_id: canonicalUserId,
    mercado_pago_user_id: oauthUserId,
    status: "CONNECTED",
    ambiente: environment,
    oauth_status: "authorized",
    access_token_encrypted: await encryptToken(tokenData.access_token, environment),
    refresh_token_encrypted: tokenData.refresh_token
      ? await encryptToken(tokenData.refresh_token, environment)
      : null,
    token_expiration: Number.isFinite(expiresIn)
      ? new Date(now.getTime() + expiresIn * 1000).toISOString()
      : null,
    token_metadata: tokenMetadata,
    connected_at: now.toISOString(),
    updated_at: now.toISOString(),
  }, { onConflict: "user_id,ambiente" }).select("id").single();
  if (upsertError || !account) throw new HttpError(503, "oauth_account_persist_failed", "Não foi possível salvar a conta OAuth.");

  await adminClient().from("marketplace_oauth_connections").update({
    authorization_status: "exchanged",
    marketplace_account_id: account.id,
    connected_at: now.toISOString(),
    expires_at: Number.isFinite(expiresIn)
      ? new Date(now.getTime() + expiresIn * 1000).toISOString()
      : null,
    updated_at: now.toISOString(),
  }).eq("id", connection.id);

  // Sincroniza flag legada possui_mercadopago e libera automaticamente comissões contingenciadas (Opção A)
  try {
    await adminClient()
      .from("usuarios")
      .update({ possui_mercadopago: true, updated_at: now.toISOString() })
      .eq("id", canonicalUserId);
  } catch (syncErr) {
    console.warn("[payment-gateway] Aviso ao sincronizar usuarios.possui_mercadopago:", syncErr);
  }

  try {
    await adminClient().rpc("release_my_godparent_contingency", {
      p_user_id: canonicalUserId,
    });
  } catch (releaseErr) {
    console.warn("[payment-gateway] Aviso ao liberar contingência de apadrinhamento:", releaseErr);
  }

  return json(req, {
    success: true,
    user_id: tokenData.user_id,
    public_key: tokenData.public_key,
    live_mode: tokenData.live_mode,
    environment,
  });
}

interface SanitizedSavedCard {
  id: string;
  last_four_digits: string;
  first_six_digits: string;
  expiration_month: number | null;
  expiration_year: number | null;
  payment_method: {
    id: string;
    name: string;
    thumbnail: string | null;
  };
  cardholder: {
    name: string;
  };
}

function sanitizeSavedCard(card: Record<string, any>): SanitizedSavedCard | null {
  const id = String(card?.id || "").trim();
  if (!id) return null;
  return {
    id,
    last_four_digits: String(card?.last_four_digits || "").slice(-4),
    first_six_digits: String(card?.first_six_digits || "").slice(0, 6),
    expiration_month: Number.isFinite(Number(card?.expiration_month)) ? Number(card.expiration_month) : null,
    expiration_year: Number.isFinite(Number(card?.expiration_year)) ? Number(card.expiration_year) : null,
    payment_method: {
      id: String(card?.payment_method?.id || "credit_card"),
      name: String(card?.payment_method?.name || "Cartão"),
      thumbnail: card?.payment_method?.secure_thumbnail || card?.payment_method?.thumbnail || null,
    },
    cardholder: {
      name: String(card?.cardholder?.name || "Titular"),
    },
  };
}

async function resolveAuthenticatedPayerSource(
  userId: string,
  body: Record<string, any>,
): Promise<Record<string, any>> {
  const [{ data: authData }, { data: userRow }] = await Promise.all([
    adminClient().auth.admin.getUserById(userId),
    adminClient().from("usuarios").select("nome").eq("id", userId).maybeSingle(),
  ]);
  const fullName = String(userRow?.nome || authData?.user?.user_metadata?.full_name || "").trim();
  const [firstName = "", ...lastParts] = fullName.split(/\s+/).filter(Boolean);
  const cpf = String(authData?.user?.user_metadata?.cpf || "").replace(/\D/g, "");
  return {
    ...body,
    payer_email: body.payer_email || body.payer?.email || authData?.user?.email || "",
    payer_first_name: body.payer_first_name || body.payer?.first_name || firstName || undefined,
    payer_last_name: body.payer_last_name || body.payer?.last_name || lastParts.join(" ") || undefined,
    payer_identification: body.payer_identification || body.payer?.identification ||
      (cpf ? { type: "CPF", number: cpf } : undefined),
  };
}

async function getOrCreateMpCustomer(input: {
  userId: string;
  environment: MpEnvironment;
  route: RoutingDecision;
  payerEmail: string;
  payer: Record<string, unknown>;
  createIfMissing: boolean;
}): Promise<string | null> {
  const { data: existingWallet } = await adminClient()
    .from("mp_customer_wallets")
    .select("mp_customer_id, mp_customer_email")
    .eq("user_id", input.userId)
    .eq("environment", input.environment)
    .eq("collector_scope", input.route.collectorScope)
    .maybeSingle();

  if (existingWallet?.mp_customer_id) {
    return String(existingWallet.mp_customer_id);
  }

  // Search Mercado Pago customer by email under the resolved collector token
  const searchUrl = `https://api.mercadopago.com/v1/customers/search?email=${encodeURIComponent(input.payerEmail)}`;
  const searchResp = await fetch(searchUrl, {
    method: "GET",
    headers: {
      "Authorization": `Bearer ${input.route.authToken}`,
      "Accept": "application/json",
    },
  });
  if (searchResp.ok) {
    const searchData = await searchResp.json().catch(() => ({}));
    const firstMatch = Array.isArray(searchData?.results) ? searchData.results[0] : null;
    if (firstMatch?.id) {
      const mpCustomerId = String(firstMatch.id);
      // Isolamento estrito por user_id (v1.52.1): em Sandbox, vários usuários compartilham
      // test_user_*@testuser.com; nunca vincular nem vazar a carteira de outro user_id!
      const { data: otherOwner } = await adminClient()
        .from("mp_customer_wallets")
        .select("user_id")
        .eq("mp_customer_id", mpCustomerId)
        .eq("environment", input.environment)
        .eq("collector_scope", input.route.collectorScope)
        .neq("user_id", input.userId)
        .limit(1)
        .maybeSingle();

      if (!otherOwner?.user_id) {
        await adminClient().from("mp_customer_wallets").upsert({
          user_id: input.userId,
          environment: input.environment,
          collector_scope: input.route.collectorScope,
          mp_customer_id: mpCustomerId,
          mp_customer_email: input.payerEmail,
          updated_at: new Date().toISOString(),
        }, { onConflict: "user_id,environment,collector_scope" });
        return mpCustomerId;
      }
    }
  }

  if (!input.createIfMissing) return null;

  const createPayload: Record<string, unknown> = {
    email: input.payerEmail,
    ...(input.payer.first_name ? { first_name: input.payer.first_name } : {}),
    ...(input.payer.last_name ? { last_name: input.payer.last_name } : {}),
    ...(input.payer.identification ? { identification: input.payer.identification } : {}),
  };

  const createResp = await fetch("https://api.mercadopago.com/v1/customers", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${input.route.authToken}`,
      "Content-Type": "application/json",
      "Accept": "application/json",
    },
    body: JSON.stringify(createPayload),
  });
  const createData = await createResp.json().catch(() => ({}));
  if (!createResp.ok || !createData?.id) {
    throw new HttpError(
      422,
      "wallet_customer_create_failed",
      String(createData?.message || "Não foi possível inicializar a carteira no Mercado Pago."),
      mpErrorDetails(createData),
    );
  }

  const mpCustomerId = String(createData.id);
  await adminClient().from("mp_customer_wallets").upsert({
    user_id: input.userId,
    environment: input.environment,
    collector_scope: input.route.collectorScope,
    mp_customer_id: mpCustomerId,
    mp_customer_email: input.payerEmail,
    updated_at: new Date().toISOString(),
  }, { onConflict: "user_id,environment,collector_scope" });

  return mpCustomerId;
}

async function saveCardToMpCustomer(input: {
  authToken: string;
  mpCustomerId: string;
  cardToken: string;
}): Promise<SanitizedSavedCard> {
  const resp = await fetch(`https://api.mercadopago.com/v1/customers/${encodeURIComponent(input.mpCustomerId)}/cards`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${input.authToken}`,
      "Content-Type": "application/json",
      "Accept": "application/json",
    },
    body: JSON.stringify({ token: input.cardToken }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.id) {
    throw new HttpError(
      422,
      "wallet_card_save_failed",
      String(data?.message || "Não foi possível salvar o cartão na carteira Mercado Pago."),
      mpErrorDetails(data),
    );
  }
  const sanitized = sanitizeSavedCard(data);
  if (!sanitized) {
    throw new HttpError(502, "wallet_card_invalid_response", "Resposta inválida ao salvar cartão.");
  }
  return sanitized;
}

async function handleListSavedCards(req: Request, body: Record<string, any>, userId: string): Promise<Response> {
  const environment = paymentEnvironment();
  const providerId = assertUuid(body.provider_id ?? body.providerId, "provider_id");
  const route = await resolvePaymentRoute(providerId, environment);
  const payerSource = await resolveAuthenticatedPayerSource(userId, body);
  const payerEmail = resolvePayerEmail(payerSource, environment);
  const payer = sanitizePayer(payerSource, payerEmail);

  const mpCustomerId = await getOrCreateMpCustomer({
    userId,
    environment,
    route,
    payerEmail,
    payer,
    createIfMissing: false,
  });

  if (!mpCustomerId) {
    return json(req, {
      success: true,
      customer_id: null,
      payment_route: route.mode,
      cards: [],
    });
  }

  const cardsResp = await fetch(
    `https://api.mercadopago.com/v1/customers/${encodeURIComponent(mpCustomerId)}/cards`,
    {
      method: "GET",
      headers: {
        "Authorization": `Bearer ${route.authToken}`,
        "Accept": "application/json",
      },
    },
  );
  if (!cardsResp.ok) {
    return json(req, {
      success: true,
      customer_id: mpCustomerId,
      payment_route: route.mode,
      cards: [],
    });
  }
  const rawCards = await cardsResp.json().catch(() => []);
  const cards = Array.isArray(rawCards)
    ? rawCards.map((item) => sanitizeSavedCard(item)).filter((item): item is SanitizedSavedCard => Boolean(item))
    : [];

  return json(req, {
    success: true,
    customer_id: mpCustomerId,
    payment_route: route.mode,
    cards,
  });
}

async function handleSaveCard(req: Request, body: Record<string, any>, userId: string): Promise<Response> {
  const environment = paymentEnvironment();
  const providerId = assertUuid(body.provider_id ?? body.providerId, "provider_id");
  const cardToken = String(body.card_token || body.token || "").trim();
  if (!cardToken) {
    throw new HttpError(400, "missing_card_token", "card_token é obrigatório para salvar um cartão.");
  }

  const route = await resolvePaymentRoute(providerId, environment);
  const payerSource = await resolveAuthenticatedPayerSource(userId, body);
  const payerEmail = resolvePayerEmail(payerSource, environment);
  const payer = sanitizePayer(payerSource, payerEmail);

  const mpCustomerId = await getOrCreateMpCustomer({
    userId,
    environment,
    route,
    payerEmail,
    payer,
    createIfMissing: true,
  });
  if (!mpCustomerId) {
    throw new HttpError(500, "wallet_customer_unavailable", "Não foi possível resolver o cliente da carteira.");
  }

  const savedCard = await saveCardToMpCustomer({
    authToken: route.authToken,
    mpCustomerId,
    cardToken,
  });

  return json(req, {
    success: true,
    customer_id: mpCustomerId,
    card: savedCard,
  });
}

async function handleDeleteSavedCard(req: Request, body: Record<string, any>, userId: string): Promise<Response> {
  const environment = paymentEnvironment();
  const providerId = assertUuid(body.provider_id ?? body.providerId, "provider_id");
  const cardId = String(body.card_id || "").trim();
  if (!cardId) {
    throw new HttpError(400, "missing_card_id", "card_id é obrigatório.");
  }
  const route = await resolvePaymentRoute(providerId, environment);
  const { data: wallet } = await adminClient()
    .from("mp_customer_wallets")
    .select("mp_customer_id")
    .eq("user_id", userId)
    .eq("environment", environment)
    .eq("collector_scope", route.collectorScope)
    .maybeSingle();

  if (!wallet?.mp_customer_id) {
    throw new HttpError(404, "wallet_not_found", "Carteira do usuário não encontrada.");
  }

  const resp = await fetch(
    `https://api.mercadopago.com/v1/customers/${encodeURIComponent(wallet.mp_customer_id)}/cards/${encodeURIComponent(cardId)}`,
    {
      method: "DELETE",
      headers: {
        "Authorization": `Bearer ${route.authToken}`,
        "Accept": "application/json",
      },
    },
  );
  if (!resp.ok) {
    const errData = await resp.json().catch(() => ({}));
    throw new HttpError(422, "wallet_card_delete_failed", String(errData?.message || "Erro ao remover cartão."));
  }

  return json(req, { success: true, deleted_card_id: cardId });
}

async function handlePayment(req: Request, body: Record<string, any>, customerId: string): Promise<Response> {
  const environment = paymentEnvironment();
  const action = String(body.action || "create_payment_intent").trim().toLowerCase();
  const providerInitiatedRidePix = [
    "create_mototaxi_pix_charge",
    "create_carro_pix_charge",
    "create_ambulante_pix_charge",
    "create_diarista_pix_charge",
    "create_adega_pix_charge",
    "create_pizza_pix_charge",
    "create_barco_pix_charge",
    "create_pet_pedido_pix_charge",
    "create_pet_servico_pix_charge",
    "create_ride_pix_charge",
  ].includes(action);
  const rawRequestedAmount = body.base_amount ?? body.baseAmount ?? body.transaction_amount ?? body.amount;
  const inferredServiceType = action === "create_carro_pix_charge"
    ? (body.service_type ?? body.serviceType ?? "carro")
    : action === "create_mototaxi_pix_charge"
      ? (body.service_type ?? body.serviceType ?? "mototaxi")
      : action === "create_ambulante_pix_charge"
        ? (body.service_type ?? body.serviceType ?? "ambulante")
        : action === "create_diarista_pix_charge"
          ? (body.service_type ?? body.serviceType ?? "diarista")
          : action === "create_adega_pix_charge"
            ? (body.service_type ?? body.serviceType ?? "adega")
            : action === "create_pizza_pix_charge"
              ? (body.service_type ?? body.serviceType ?? "pizza")
              : action === "create_barco_pix_charge"
                ? (body.service_type ?? body.serviceType ?? "barcos")
                : action === "create_pet_pedido_pix_charge"
                  ? (body.service_type ?? body.serviceType ?? "pet_pedido")
                  : action === "create_pet_servico_pix_charge"
                    ? (body.service_type ?? body.serviceType ?? "pet_servico")
                    : (body.service_type ?? body.serviceType ?? body.order_type ?? body.orderType);
  const serviceType = normalizeServiceType(inferredServiceType);
  const isDeliveryOrderService =
    serviceType === "adega" ||
    serviceType === "pizza" ||
    serviceType === "barcos" ||
    serviceType === "pet_pedido" ||
    serviceType === "pet_servico";
  const hasExplicitAmount =
    rawRequestedAmount !== undefined &&
    rawRequestedAmount !== null &&
    String(rawRequestedAmount).trim() !== "";
  const requestedAmount = isDeliveryOrderService && !hasExplicitAmount
    ? null
    : validateAmount(rawRequestedAmount);
  const rideTable = isRideServiceType(serviceType) ? RIDE_TABLE_BY_SERVICE[serviceType] : null;
  const serviceId = assertUuid(
    body.service_id ?? body.serviceId ?? body.agendamento_id ?? body.pedido_id ?? body.reserva_id ?? body.order_id,
    "service_id",
  );
  const providerIdRaw = optionalUuid(body.provider_id ?? body.providerId, "provider_id");
  let providerId = (serviceType === "ambulante" || serviceType === "adega" || serviceType === "pizza" || serviceType === "barcos" || serviceType === "pet_pedido" || serviceType === "pet_servico") && providerIdRaw
    ? providerIdRaw
    : (serviceType === "ambulante" || serviceType === "adega" || serviceType === "pizza" || serviceType === "barcos" || serviceType === "pet_pedido" || serviceType === "pet_servico")
      ? ""
      : assertUuid(body.provider_id ?? body.providerId, "provider_id");
  const paymentAttempt = resolvePaymentAttemptId(
    body,
    isDeliveryOrderService && (action === "create_pizza_pix_charge" || action === "create_adega_pix_charge" || action === "create_barco_pix_charge" || action === "create_pet_pedido_pix_charge" || action === "create_pet_servico_pix_charge"),
  );
  const paymentAttemptId = paymentAttempt.id;
  const entityId = optionalUuid(body.entity_id ?? body.entityId, "entity_id");
  const godparentTomadorId = optionalUuid(body.godparent_tomador_id ?? body.godparentTomadorId ?? body.godparent_id, "godparent_tomador_id");
  const godparentPrestadorId = optionalUuid(body.godparent_prestador_id ?? body.godparentPrestadorId, "godparent_prestador_id");
  const shortRideId = serviceId.slice(0, 8).toUpperCase();
  const defaultDescription = serviceType === "carro"
    ? `Corrida UBT Carros ${shortRideId}`
    : serviceType === "mototaxi"
      ? `Corrida UBT Mototáxi ${shortRideId}`
      : serviceType === "ambulante"
        ? `Pedido UBT Ambulantes ${shortRideId}`
        : serviceType === "diarista"
          ? `Diária UBT Diaristas ${shortRideId}`
          : serviceType === "adega"
            ? `Pedido UBT Adegas ${shortRideId}`
            : serviceType === "pizza"
              ? `Pedido UBT Pizzas ${shortRideId}`
              : serviceType === "barcos"
                ? `Reserva UBT Barcos ${shortRideId}`
                : serviceType === "pet_pedido"
                  ? `Pedido UBT Pets ${shortRideId}`
                  : serviceType === "pet_servico"
                    ? `Atendimento UBT Pets ${shortRideId}`
                    : `Serviço UBT ${serviceType}`;
  const description = String(body.description || defaultDescription).trim().slice(0, 250);
  const paymentMethodId = String(body.payment_method_id || (body.card_token ? "master" : "pix")).trim().toLowerCase();
  const explicitPaymentMethod = String(body.payment_method || "").trim().toLowerCase();
  const normalizedMethodCategory: "pix" | "card" =
    explicitPaymentMethod === "card" || explicitPaymentMethod === "credit_card" || paymentMethodId !== "pix"
      ? "card"
      : "pix";
  const cardToken = String(body.card_token || body.token || "").trim() || undefined;
  const savedCardId = String(body.saved_card_id || "").trim() || undefined;
  const shouldSaveCard = Boolean(body.save_card) && normalizedMethodCategory === "card" && !savedCardId;
  const saveCardToken = String(body.save_card_token || "").trim() || undefined;
  const installments = Math.min(24, Math.max(1, Number.parseInt(String(body.installments || 1), 10) || 1));
  if (paymentMethodId !== "pix" && !cardToken) {
    throw new HttpError(400, "missing_card_token", "Pagamento com cartão exige tokenização prévia.");
  }

  const platformSettings = await fetchPlatformFinancialSettings();
  const feeSettings: GatewayFeeSettings = {
    taxaPixPct: 0.0,
    taxaCardPct: platformSettings.creditCardFeePercent,
    source: platformSettings.source === "platform_financial_settings" ? "database" : "defaults",
  };
  const appliedFeePct = normalizedMethodCategory === "pix"
    ? 0.0
    : platformSettings.creditCardFeePercent;

  const computeCanonicalCharge = (canonicalBase: number) => {
    if (normalizedMethodCategory === "card") {
      return calculateGrossUpCardCharge(canonicalBase, platformSettings.creditCardFeePercent);
    }
    return {
      baseAmount: roundMoney(canonicalBase),
      cardFeePercent: 0,
      cardFeeAmount: 0,
      chargedAmount: roundMoney(canonicalBase),
    };
  };

  let baseAmount = requestedAmount ?? 0;
  let deliveryFreightAmount = 0;
  let feeAmount = 0;
  let amount = requestedAmount ?? 0;
  let payerSource = body;
  let effectiveTomadorId: string | null = (providerInitiatedRidePix && !isDeliveryOrderService) ? null : customerId;

  if (rideTable) {
    const { data: ride, error: rideError } = await adminClient()
      .from(rideTable)
      .select("id, tomador_id, prestador_id, status, estimated_price, final_price, pix_payment_id, pix_transaction_id, pix_copy_paste, pix_qr_code_base64, pix_charge_status, pix_charge_expires_at")
      .eq("id", serviceId)
      .maybeSingle();
    if (rideError) {
      throw new HttpError(503, "ride_lookup_failed", "Não foi possível validar a corrida antes da cobrança.");
    }
    if (!ride) throw new HttpError(404, "ride_not_found", "Corrida não encontrada.");

    if (providerInitiatedRidePix) {
      if (!isRideServiceType(serviceType) || paymentMethodId !== "pix") {
        throw new HttpError(400, "invalid_provider_pix_charge", "A cobrança presencial aceita apenas Pix de corrida.");
      }
      if (ride.prestador_id !== customerId || providerId !== customerId) {
        throw new HttpError(403, "provider_not_assigned", "Somente o prestador atribuído pode gerar esta cobrança Pix.");
      }
    } else if (ride.tomador_id && ride.tomador_id !== customerId) {
      throw new HttpError(403, "passenger_not_assigned", "Somente o passageiro da corrida pode pagar esta corrida.");
    }

    // Idempotency Guard 1: already paid -> return immediately without creating a duplicate charge
    const { data: existingApproved } = await adminClient()
      .from("pagamentos_split")
      .select("id, transaction_id, gateway_payment_id, total_amount, base_amount, provider_amount, payment_method")
      .eq("service_type", serviceType)
      .eq("service_id", serviceId)
      .in("status", ["approved", "paid", "confirmed", "captured"])
      .maybeSingle();

    if (ride.status === "paid" || existingApproved) {
      const settledMethod = String(existingApproved?.payment_method || normalizedMethodCategory || "pix");
      return json(req, {
        success: true,
        already_paid: true,
        status: "approved",
        payment_id: existingApproved?.gateway_payment_id || ride.pix_payment_id || null,
        transaction_id: existingApproved?.transaction_id || ride.pix_transaction_id || null,
        payment: {
          id: existingApproved?.gateway_payment_id || ride.pix_payment_id || null,
          status: "approved",
          payment_method_id: settledMethod,
          transaction_amount: Number(existingApproved?.total_amount ?? ride.final_price ?? ride.estimated_price ?? 0),
        },
      }, 200);
    }

    if (ride.status !== "completed") {
      throw new HttpError(409, "ride_not_ready_for_payment", "A corrida precisa estar concluída antes do pagamento.");
    }
    if (!ride.tomador_id) {
      throw new HttpError(409, "ride_payer_missing", "A corrida não possui um Tomador vinculado.");
    }

    // Idempotency Guard 2: reuse active non-expired pending PIX charge for this ride
    if (providerInitiatedRidePix && ride.pix_payment_id && ride.pix_copy_paste) {
      const chargeSt = String(ride.pix_charge_status || "pending").toLowerCase();
      const notExpired = !ride.pix_charge_expires_at ||
        new Date(ride.pix_charge_expires_at).getTime() > Date.now() + 30_000;
      if (["pending", "in_process"].includes(chargeSt) && notExpired) {
        return json(req, {
          success: true,
          idempotent_reuse: true,
          payment_id: ride.pix_payment_id,
          status: chargeSt,
          transaction_id: ride.pix_transaction_id,
          payment: {
            id: ride.pix_payment_id,
            status: chargeSt,
            payment_method_id: "pix",
            transaction_amount: validateAmount(ride.final_price ?? ride.estimated_price),
          },
          pix: {
            payment_id: ride.pix_payment_id,
            status: chargeSt,
            external_reference: ride.pix_transaction_id,
            qr_code: ride.pix_copy_paste,
            qr_code_base64: ride.pix_qr_code_base64 ?? null,
            date_of_expiration: ride.pix_charge_expires_at ?? null,
          },
        }, 200);
      }
    }

    const canonicalAmount = validateAmount(ride.final_price ?? ride.estimated_price);
    const chargeCalc = computeCanonicalCharge(canonicalAmount);
    const canonicalFeeAmount = chargeCalc.cardFeeAmount;
    const canonicalTotalAmount = chargeCalc.chargedAmount;

    const matchesTotal = Math.abs(canonicalTotalAmount - (requestedAmount ?? 0)) <= 0.05;
    const matchesBase = Math.abs(canonicalAmount - (requestedAmount ?? 0)) <= 0.02;
    if (!matchesTotal && !matchesBase) {
      throw new HttpError(409, "ride_amount_mismatch", "O valor da cobrança diverge do valor registrado na corrida.");
    }

    baseAmount = canonicalAmount;
    feeAmount = canonicalFeeAmount;
    amount = canonicalTotalAmount;
    effectiveTomadorId = ride.tomador_id;

    if (providerInitiatedRidePix) {
      const [{ data: payerAuth }, { data: payerProfile }] = await Promise.all([
        adminClient().auth.admin.getUserById(ride.tomador_id),
        adminClient().from("usuarios").select("nome, email, cpf").eq("id", ride.tomador_id).maybeSingle(),
      ]);

      const resolvedEmail = String(
        payerAuth?.user?.email ||
        payerProfile?.email ||
        body.payer_email ||
        `tomador+${ride.tomador_id.slice(0, 8)}@ubtservicos.com.br`
      ).trim().toLowerCase();

      const payerName = String(payerProfile?.nome || payerAuth?.user?.user_metadata?.full_name || "Passageiro UBT").trim();
      const [payerFirstName = "Passageiro", ...payerLastParts] = payerName.split(/\s+/).filter(Boolean);
      const payerCpf = String(payerProfile?.cpf || payerAuth?.user?.user_metadata?.cpf || "").replace(/\D/g, "");
      payerSource = {
        ...body,
        payer_email: resolvedEmail,
        payer_first_name: payerFirstName || "Passageiro",
        payer_last_name: payerLastParts.join(" ") || "UBT",
        payer_identification: payerCpf.length === 11 ? { type: "CPF", number: payerCpf } : undefined,
      };
    }
  } else if (serviceType === "adega") {
    const { data: adegaPedido, error: adegaErr } = await adminClient()
      .from("adega_pedidos")
      .select("id, tomador_id, prestador_id, status, payment_status, subtotal, taxa_entrega, total, modalidade, pix_copy_paste, mp_payment_id")
      .eq("id", serviceId)
      .maybeSingle();
    if (adegaErr) {
      throw new HttpError(503, "order_lookup_failed", "Não foi possível validar o pedido de Adega antes da cobrança.");
    }
    if (!adegaPedido) {
      throw new HttpError(404, "order_not_found", "Pedido de Adega não encontrado.");
    }

    const isOrderCustomer = Boolean(adegaPedido.tomador_id) && adegaPedido.tomador_id === customerId;
    if (!isOrderCustomer) {
      throw new HttpError(403, "customer_not_assigned", "Somente o cliente titular do pedido de Adega pode realizar este pagamento.");
    }

    if (!providerId && adegaPedido.prestador_id) {
      providerId = assertUuid(adegaPedido.prestador_id, "provider_id");
    } else if (!providerId) {
      throw new HttpError(400, "missing_provider_id", "O pedido de Adega não possui prestador vinculado.");
    }
    if (adegaPedido.prestador_id && providerId !== adegaPedido.prestador_id) {
      throw new HttpError(403, "provider_mismatch", "O prestador informado não corresponde à adega do pedido.");
    }

    if (providerInitiatedRidePix && paymentMethodId !== "pix") {
      throw new HttpError(400, "invalid_provider_pix_charge", "A cobrança via create_adega_pix_charge aceita apenas Pix.");
    }

    const { data: existingApproved } = await adminClient()
      .from("pagamentos_split")
      .select("id, transaction_id, gateway_payment_id, total_amount, base_amount, provider_amount, payment_method")
      .eq("service_type", "adega")
      .eq("service_id", serviceId)
      .in("status", ["approved", "paid", "confirmed", "captured"])
      .maybeSingle();

    if (adegaPedido.payment_status === "paid" || existingApproved) {
      const settledMethod = String(existingApproved?.payment_method || normalizedMethodCategory || "pix");
      return json(req, {
        success: true,
        already_paid: true,
        status: "approved",
        payment_id: existingApproved?.gateway_payment_id || adegaPedido.mp_payment_id || null,
        transaction_id: existingApproved?.transaction_id || null,
        payment: {
          id: existingApproved?.gateway_payment_id || adegaPedido.mp_payment_id || null,
          status: "approved",
          payment_method_id: settledMethod,
          transaction_amount: Number(existingApproved?.total_amount ?? adegaPedido.total ?? 0),
        },
      }, 200);
    }

    if (adegaPedido.status === "cancelled") {
      throw new HttpError(409, "order_cancelled", "Pedidos cancelados não podem ser pagos.");
    }

    // Bug A & Bug B fix (v1.39.0): valores canônicos sempre lidos do banco + gross-up no cartão + frete 100% do estabelecimento
    const canonicalSubtotal = roundMoney(Math.max(0, Number(adegaPedido.subtotal ?? 0)));
    const canonicalFrete = String(adegaPedido.modalidade || "").toLowerCase() === "entrega"
      ? roundMoney(Math.max(0, Number(adegaPedido.taxa_entrega ?? 0)))
      : 0;
    const computedBase = canonicalSubtotal > 0
      ? roundMoney(canonicalSubtotal + canonicalFrete)
      : roundMoney(Number(adegaPedido.total ?? 0));
    const canonicalBaseAmount = validateAmount(computedBase);
    const chargeCalc = computeCanonicalCharge(canonicalBaseAmount);
    const canonicalFeeAmount = chargeCalc.cardFeeAmount;
    const canonicalTotalAmount = chargeCalc.chargedAmount;

    if (requestedAmount !== null) {
      const matchesTotal = Math.abs(canonicalTotalAmount - requestedAmount) <= 0.05;
      const matchesBase = Math.abs(canonicalBaseAmount - requestedAmount) <= 0.02;
      if (!matchesTotal && !matchesBase) {
        throw new HttpError(409, "order_amount_mismatch", "O valor da cobrança diverge do total registrado no pedido de Adega.");
      }
    }

    baseAmount = canonicalBaseAmount;
    deliveryFreightAmount = Math.min(canonicalBaseAmount, canonicalFrete);
    feeAmount = canonicalFeeAmount;
    amount = canonicalTotalAmount;
    effectiveTomadorId = adegaPedido.tomador_id;

    if (providerInitiatedRidePix || !body.payer_email) {
      const [{ data: payerAuth }, { data: payerProfile }] = await Promise.all([
        adminClient().auth.admin.getUserById(adegaPedido.tomador_id),
        adminClient().from("usuarios").select("nome, email, cpf").eq("id", adegaPedido.tomador_id).maybeSingle(),
      ]);
      const resolvedEmail = String(
        body.payer_email ||
        body.payer?.email ||
        payerAuth?.user?.email ||
        payerProfile?.email ||
        `tomador+${adegaPedido.tomador_id.slice(0, 8)}@ubtservicos.com.br`,
      ).trim().toLowerCase();
      const payerName = String(payerProfile?.nome || payerAuth?.user?.user_metadata?.full_name || "Cliente UBT").trim();
      const [payerFirstName = "Cliente", ...payerLastParts] = payerName.split(/\s+/).filter(Boolean);
      const payerCpf = String(payerProfile?.cpf || payerAuth?.user?.user_metadata?.cpf || "").replace(/\D/g, "");
      payerSource = {
        ...body,
        payer_email: resolvedEmail,
        payer_first_name: body.payer_first_name || payerFirstName || "Cliente",
        payer_last_name: body.payer_last_name || payerLastParts.join(" ") || "UBT",
        payer_identification: body.payer_identification || (payerCpf.length === 11 ? { type: "CPF", number: payerCpf } : undefined),
      };
    }
  } else if (serviceType === "pizza") {
    const { data: pizzaPedido, error: pizzaErr } = await adminClient()
      .from("pizza_pedidos")
      .select("id, tomador_id, prestador_id, status, payment_status, subtotal, taxa_entrega, total, modalidade, pix_copy_paste, mp_payment_id")
      .eq("id", serviceId)
      .maybeSingle();
    if (pizzaErr) {
      throw new HttpError(503, "order_lookup_failed", "Não foi possível validar o pedido de Pizza antes da cobrança.");
    }
    if (!pizzaPedido) {
      throw new HttpError(404, "order_not_found", "Pedido de Pizza não encontrado.");
    }

    const isOrderCustomer = Boolean(pizzaPedido.tomador_id) && pizzaPedido.tomador_id === customerId;
    if (!isOrderCustomer) {
      throw new HttpError(403, "customer_not_assigned", "Somente o cliente titular do pedido de Pizza pode realizar este pagamento.");
    }

    if (!providerId && pizzaPedido.prestador_id) {
      providerId = assertUuid(pizzaPedido.prestador_id, "provider_id");
    } else if (!providerId) {
      throw new HttpError(400, "missing_provider_id", "O pedido de Pizza não possui pizzaria vinculada.");
    }
    if (pizzaPedido.prestador_id && providerId !== pizzaPedido.prestador_id) {
      throw new HttpError(403, "provider_mismatch", "O prestador informado não corresponde à pizzaria do pedido.");
    }

    if (providerInitiatedRidePix && paymentMethodId !== "pix") {
      throw new HttpError(400, "invalid_provider_pix_charge", "A cobrança via create_pizza_pix_charge aceita apenas Pix.");
    }

    const { data: existingApproved } = await adminClient()
      .from("pagamentos_split")
      .select("id, transaction_id, gateway_payment_id, total_amount, base_amount, provider_amount, payment_method")
      .eq("service_type", "pizza")
      .eq("service_id", serviceId)
      .in("status", ["approved", "paid", "confirmed", "captured"])
      .maybeSingle();

    if (pizzaPedido.payment_status === "paid" || existingApproved) {
      const settledMethod = String(existingApproved?.payment_method || normalizedMethodCategory || "pix");
      return json(req, {
        success: true,
        already_paid: true,
        status: "approved",
        payment_id: existingApproved?.gateway_payment_id || pizzaPedido.mp_payment_id || null,
        transaction_id: existingApproved?.transaction_id || null,
        payment: {
          id: existingApproved?.gateway_payment_id || pizzaPedido.mp_payment_id || null,
          status: "approved",
          payment_method_id: settledMethod,
          transaction_amount: Number(existingApproved?.total_amount ?? pizzaPedido.total ?? 0),
        },
      }, 200);
    }

    if (pizzaPedido.status === "cancelled") {
      throw new HttpError(409, "order_cancelled", "Pedidos cancelados não podem ser pagos.");
    }

    // Bug A & Bug B fix (v1.39.0): valores canônicos sempre lidos do banco + gross-up no cartão + frete 100% do estabelecimento
    const canonicalSubtotal = roundMoney(Math.max(0, Number(pizzaPedido.subtotal ?? 0)));
    const canonicalFrete = String(pizzaPedido.modalidade || "").toLowerCase() === "entrega"
      ? roundMoney(Math.max(0, Number(pizzaPedido.taxa_entrega ?? 0)))
      : 0;
    const computedBase = canonicalSubtotal > 0
      ? roundMoney(canonicalSubtotal + canonicalFrete)
      : roundMoney(Number(pizzaPedido.total ?? 0));
    const canonicalBaseAmount = validateAmount(computedBase);
    const chargeCalc = computeCanonicalCharge(canonicalBaseAmount);
    const canonicalFeeAmount = chargeCalc.cardFeeAmount;
    const canonicalTotalAmount = chargeCalc.chargedAmount;

    if (requestedAmount !== null) {
      const matchesTotal = Math.abs(canonicalTotalAmount - requestedAmount) <= 0.05;
      const matchesBase = Math.abs(canonicalBaseAmount - requestedAmount) <= 0.02;
      if (!matchesTotal && !matchesBase) {
        throw new HttpError(409, "order_amount_mismatch", "O valor da cobrança diverge do total registrado no pedido de Pizza.");
      }
    }

    baseAmount = canonicalBaseAmount;
    deliveryFreightAmount = Math.min(canonicalBaseAmount, canonicalFrete);
    feeAmount = canonicalFeeAmount;
    amount = canonicalTotalAmount;
    effectiveTomadorId = pizzaPedido.tomador_id;

    if (providerInitiatedRidePix || !body.payer_email) {
      const [{ data: payerAuth }, { data: payerProfile }] = await Promise.all([
        adminClient().auth.admin.getUserById(pizzaPedido.tomador_id),
        adminClient().from("usuarios").select("nome, email, cpf").eq("id", pizzaPedido.tomador_id).maybeSingle(),
      ]);
      const resolvedEmail = String(
        body.payer_email ||
        body.payer?.email ||
        payerAuth?.user?.email ||
        payerProfile?.email ||
        `tomador+${pizzaPedido.tomador_id.slice(0, 8)}@ubtservicos.com.br`,
      ).trim().toLowerCase();
      const payerName = String(payerProfile?.nome || payerAuth?.user?.user_metadata?.full_name || "Cliente UBT").trim();
      const [payerFirstName = "Cliente", ...payerLastParts] = payerName.split(/\s+/).filter(Boolean);
      const payerCpf = String(payerProfile?.cpf || payerAuth?.user?.user_metadata?.cpf || "").replace(/\D/g, "");
      payerSource = {
        ...body,
        payer_email: resolvedEmail,
        payer_first_name: body.payer_first_name || payerFirstName || "Cliente",
        payer_last_name: body.payer_last_name || payerLastParts.join(" ") || "UBT",
        payer_identification: body.payer_identification || (payerCpf.length === 11 ? { type: "CPF", number: payerCpf } : undefined),
      };
    }
  } else if (serviceType === "barcos") {
    const { data: barcoReserva, error: barcoErr } = await adminClient()
      .from("barco_reservas")
      .select("id, tomador_id, prestador_id, status, payment_status, valor_bruto, tipo_servico, delivery_pin, pix_copy_paste, mp_payment_id")
      .eq("id", serviceId)
      .maybeSingle();
    if (barcoErr) {
      throw new HttpError(503, "booking_lookup_failed", "Não foi possível validar a reserva de Barcos antes da cobrança.");
    }
    if (!barcoReserva) {
      throw new HttpError(404, "booking_not_found", "Reserva de Barcos não encontrada.");
    }
    if (barcoReserva.tomador_id !== customerId) {
      throw new HttpError(403, "customer_not_assigned", "Somente o passageiro/remetente titular pode realizar este pagamento.");
    }
    if (!providerId && barcoReserva.prestador_id) {
      providerId = assertUuid(barcoReserva.prestador_id, "provider_id");
    } else if (!providerId) {
      throw new HttpError(400, "missing_provider_id", "A reserva de Barcos não possui comandante vinculado.");
    }
    if (barcoReserva.prestador_id && providerId !== barcoReserva.prestador_id) {
      throw new HttpError(403, "provider_mismatch", "O comandante informado não corresponde à reserva.");
    }
    if (providerInitiatedRidePix && paymentMethodId !== "pix") {
      throw new HttpError(400, "invalid_provider_pix_charge", "A cobrança via create_barco_pix_charge aceita apenas Pix.");
    }

    const { data: existingApproved } = await adminClient()
      .from("pagamentos_split")
      .select("id, transaction_id, gateway_payment_id, total_amount, base_amount, provider_amount, payment_method")
      .in("service_type", ["barcos", "barco"])
      .eq("service_id", serviceId)
      .in("status", ["approved", "paid", "confirmed", "captured"])
      .maybeSingle();

    if (barcoReserva.payment_status === "paid" || existingApproved) {
      const settledMethod = String(existingApproved?.payment_method || normalizedMethodCategory || "pix");
      return json(req, {
        success: true,
        already_paid: true,
        status: "approved",
        payment_id: existingApproved?.gateway_payment_id || barcoReserva.mp_payment_id || null,
        transaction_id: existingApproved?.transaction_id || null,
        delivery_pin: barcoReserva.delivery_pin || null,
        payment: {
          id: existingApproved?.gateway_payment_id || barcoReserva.mp_payment_id || null,
          status: "approved",
          payment_method_id: settledMethod,
          transaction_amount: Number(existingApproved?.total_amount ?? barcoReserva.valor_bruto ?? 0),
        },
      }, 200);
    }

    if (barcoReserva.status === "cancelled") {
      throw new HttpError(409, "booking_cancelled", "Reservas canceladas não podem ser pagas.");
    }

    const canonicalBaseAmount = validateAmount(Number(barcoReserva.valor_bruto ?? 0));
    const chargeCalc = computeCanonicalCharge(canonicalBaseAmount);
    const canonicalFeeAmount = chargeCalc.cardFeeAmount;
    const canonicalTotalAmount = chargeCalc.chargedAmount;

    if (requestedAmount !== null) {
      const matchesTotal = Math.abs(canonicalTotalAmount - requestedAmount) <= 0.05;
      const matchesBase = Math.abs(canonicalBaseAmount - requestedAmount) <= 0.02;
      if (!matchesTotal && !matchesBase) {
        throw new HttpError(409, "booking_amount_mismatch", "O valor da cobrança diverge do total registrado na reserva de Barcos.");
      }
    }

    baseAmount = canonicalBaseAmount;
    deliveryFreightAmount = 0;
    feeAmount = canonicalFeeAmount;
    amount = canonicalTotalAmount;
    effectiveTomadorId = barcoReserva.tomador_id;

    if (providerInitiatedRidePix || !body.payer_email) {
      const [{ data: payerAuth }, { data: payerProfile }] = await Promise.all([
        adminClient().auth.admin.getUserById(barcoReserva.tomador_id),
        adminClient().from("usuarios").select("nome, email, cpf").eq("id", barcoReserva.tomador_id).maybeSingle(),
      ]);
      const resolvedEmail = String(
        body.payer_email ||
        body.payer?.email ||
        payerAuth?.user?.email ||
        payerProfile?.email ||
        `tomador+${barcoReserva.tomador_id.slice(0, 8)}@ubtservicos.com.br`,
      ).trim().toLowerCase();
      const payerName = String(payerProfile?.nome || payerAuth?.user?.user_metadata?.full_name || "Cliente UBT").trim();
      const [payerFirstName = "Cliente", ...payerLastParts] = payerName.split(/\s+/).filter(Boolean);
      const payerCpf = String(payerProfile?.cpf || payerAuth?.user?.user_metadata?.cpf || "").replace(/\D/g, "");
      payerSource = {
        ...body,
        payer_email: resolvedEmail,
        payer_first_name: body.payer_first_name || payerFirstName || "Cliente",
        payer_last_name: body.payer_last_name || payerLastParts.join(" ") || "UBT",
        payer_identification: body.payer_identification || (payerCpf.length === 11 ? { type: "CPF", number: payerCpf } : undefined),
      };
    }
  } else if (serviceType === "pet_pedido") {
    const { data: petPedido, error: petPedErr } = await adminClient()
      .from("pet_pedidos")
      .select("id, tomador_id, prestador_id, subtotal_produtos, taxa_entrega, valor_total, status, payment_status, checkin_pin")
      .eq("id", serviceId)
      .maybeSingle();
    if (petPedErr) {
      throw new HttpError(503, "order_lookup_failed", "Não foi possível validar o pedido Pet antes da cobrança.");
    }
    if (!petPedido) {
      throw new HttpError(404, "order_not_found", "Pedido Pet não encontrado.");
    }
    if (petPedido.tomador_id !== customerId) {
      throw new HttpError(403, "customer_not_assigned", "Somente o cliente titular pode pagar este pedido Pet.");
    }
    if (!providerId && petPedido.prestador_id) {
      providerId = assertUuid(petPedido.prestador_id, "provider_id");
    } else if (!providerId) {
      throw new HttpError(400, "missing_provider_id", "O pedido Pet não possui estabelecimento vinculado.");
    }
    if (petPedido.status === "cancelled" || petPedido.status === "cancelado") {
      throw new HttpError(409, "order_cancelled", "Pedidos cancelados não podem ser pagos.");
    }
    if (petPedido.payment_status === "paid" || petPedido.payment_status === "paid_held") {
      return json(req, {
        success: true,
        already_paid: true,
        status: "approved",
        delivery_pin: petPedido.checkin_pin || null,
        payment: { status: "approved", transaction_amount: Number(petPedido.valor_total ?? 0) },
      }, 200);
    }
    const canonicalBaseAmount = validateAmount(Number(petPedido.valor_total ?? 0));
    const freight = roundMoney(Math.max(0, Number(petPedido.taxa_entrega ?? 0)));
    const chargeCalc = computeCanonicalCharge(canonicalBaseAmount);
    baseAmount = canonicalBaseAmount;
    deliveryFreightAmount = freight;
    feeAmount = chargeCalc.cardFeeAmount;
    amount = chargeCalc.chargedAmount;
    effectiveTomadorId = petPedido.tomador_id;
  } else if (serviceType === "pet_servico") {
    const { data: petAg, error: petAgErr } = await adminClient()
      .from("pet_agendamentos")
      .select("id, tomador_id, prestador_id, prestador_pet_id, subcategoria, valor_total, status, payment_status, checkin_pin")
      .eq("id", serviceId)
      .maybeSingle();
    if (petAgErr) {
      throw new HttpError(503, "booking_lookup_failed", "Não foi possível validar o agendamento Pet antes da cobrança.");
    }
    if (!petAg) {
      throw new HttpError(404, "booking_not_found", "Agendamento Pet não encontrado.");
    }
    if (petAg.tomador_id !== customerId) {
      throw new HttpError(403, "customer_not_assigned", "Somente o tutor titular pode pagar este atendimento Pet.");
    }
    // Regra Opção 2 Fail-Closed: Veterinário exige crmv_status === 'approved'
    if (String(petAg.subcategoria || "").toLowerCase() === "veterinario") {
      const { data: vetProv } = await adminClient()
        .from("prestador_pet")
        .select("id, crmv_status, ativo")
        .eq("id", petAg.prestador_pet_id)
        .maybeSingle();
      if (!vetProv || vetProv.crmv_status !== "approved") {
        throw new HttpError(
          403,
          "crmv_not_approved",
          "Atendimento veterinário bloqueado: o CRMV do profissional ainda aguarda validação pela UBT.",
        );
      }
    }
    if (!providerId && petAg.prestador_id) {
      providerId = assertUuid(petAg.prestador_id, "provider_id");
    } else if (!providerId) {
      throw new HttpError(400, "missing_provider_id", "O agendamento Pet não possui prestador vinculado.");
    }
    if (petAg.status === "cancelled" || petAg.status === "cancelado") {
      throw new HttpError(409, "booking_cancelled", "Agendamentos cancelados não podem ser pagos.");
    }
    if (petAg.payment_status === "paid" || petAg.payment_status === "paid_held") {
      return json(req, {
        success: true,
        already_paid: true,
        status: "approved",
        delivery_pin: petAg.checkin_pin || null,
        payment: { status: "approved", transaction_amount: Number(petAg.valor_total ?? 0) },
      }, 200);
    }
    const canonicalBaseAmount = validateAmount(Number(petAg.valor_total ?? 0));
    const chargeCalc = computeCanonicalCharge(canonicalBaseAmount);
    baseAmount = canonicalBaseAmount;
    deliveryFreightAmount = 0;
    feeAmount = chargeCalc.cardFeeAmount;
    amount = chargeCalc.chargedAmount;
    effectiveTomadorId = petAg.tomador_id;
  } else if (serviceType === "ambulante") {
    const { data: pedido, error: pedidoError } = await adminClient()
      .from("pedidos")
      .select("id, tomador_id, prestador_id, status, subtotal, delivery_fee, total, modalidade, pix_payment_id, pix_transaction_id, pix_copy_paste, pix_qr_code_base64, pix_charge_status, pix_charge_expires_at")
      .eq("id", serviceId)
      .maybeSingle();
    if (pedidoError) {
      throw new HttpError(503, "order_lookup_failed", "Não foi possível validar o pedido antes da cobrança.");
    }
    if (!pedido) throw new HttpError(404, "order_not_found", "Pedido de ambulante não encontrado.");

    const isOrderCustomer = Boolean(pedido.tomador_id) && pedido.tomador_id === customerId;
    const isOrderProvider = Boolean(pedido.prestador_id) && pedido.prestador_id === customerId;

    // Resolve e valida providerId real do pedido de ambulante
    if (!providerId && pedido.prestador_id) {
      providerId = assertUuid(pedido.prestador_id, "provider_id");
    } else if (!providerId) {
      throw new HttpError(400, "missing_provider_id", "O pedido de ambulante não possui prestador vinculado.");
    }
    if (pedido.prestador_id && providerId !== pedido.prestador_id) {
      throw new HttpError(403, "provider_mismatch", "O prestador informado não corresponde ao ambulante do pedido.");
    }

    if (providerInitiatedRidePix) {
      if (paymentMethodId !== "pix") {
        throw new HttpError(400, "invalid_provider_pix_charge", "A cobrança via create_ambulante_pix_charge aceita apenas Pix.");
      }
      if (!isOrderCustomer && !isOrderProvider) {
        throw new HttpError(
          403,
          "not_order_participant",
          "Somente o cliente ou o ambulante atribuído ao pedido pode gerar esta cobrança Pix.",
        );
      }
    } else if (!isOrderCustomer) {
      throw new HttpError(403, "customer_not_assigned", "Somente o cliente do pedido pode realizar este pagamento.");
    }

    // Idempotency Guard 1: already paid
    const { data: existingApproved } = await adminClient()
      .from("pagamentos_split")
      .select("id, transaction_id, gateway_payment_id, total_amount, base_amount, provider_amount, payment_method")
      .eq("service_type", "ambulante")
      .eq("service_id", serviceId)
      .in("status", ["approved", "paid", "confirmed", "captured"])
      .maybeSingle();

    if (pedido.status === "paid" || existingApproved) {
      const settledMethod = String(existingApproved?.payment_method || normalizedMethodCategory || "pix");
      return json(req, {
        success: true,
        already_paid: true,
        status: "approved",
        payment_id: existingApproved?.gateway_payment_id || pedido.pix_payment_id || null,
        transaction_id: existingApproved?.transaction_id || pedido.pix_transaction_id || null,
        payment: {
          id: existingApproved?.gateway_payment_id || pedido.pix_payment_id || null,
          status: "approved",
          payment_method_id: settledMethod,
          transaction_amount: Number(existingApproved?.total_amount ?? pedido.total ?? 0),
        },
      }, 200);
    }

    if (pedido.status === "cancelled") {
      throw new HttpError(409, "order_cancelled", "Pedidos cancelados não podem ser pagos.");
    }
    if (!["completed", "ready"].includes(String(pedido.status || "").toLowerCase())) {
      throw new HttpError(409, "order_not_ready_for_payment", "O pagamento de ambulantes é liberado somente ao final (pedido pronto ou concluído).");
    }
    if (!pedido.tomador_id) {
      throw new HttpError(409, "order_payer_missing", "O pedido não possui um Tomador vinculado.");
    }

    // Idempotency Guard 2: reuse active non-expired pending PIX charge
    if (providerInitiatedRidePix && pedido.pix_payment_id && pedido.pix_copy_paste) {
      const chargeSt = String(pedido.pix_charge_status || "pending").toLowerCase();
      const notExpired = !pedido.pix_charge_expires_at ||
        new Date(pedido.pix_charge_expires_at).getTime() > Date.now() + 30_000;
      if (["pending", "in_process"].includes(chargeSt) && notExpired) {
        return json(req, {
          success: true,
          idempotent_reuse: true,
          payment_id: pedido.pix_payment_id,
          status: chargeSt,
          transaction_id: pedido.pix_transaction_id,
          payment: {
            id: pedido.pix_payment_id,
            status: chargeSt,
            payment_method_id: "pix",
            transaction_amount: validateAmount(pedido.total),
          },
          pix: {
            payment_id: pedido.pix_payment_id,
            status: chargeSt,
            external_reference: pedido.pix_transaction_id,
            qr_code: pedido.pix_copy_paste,
            qr_code_base64: pedido.pix_qr_code_base64 ?? null,
            date_of_expiration: pedido.pix_charge_expires_at ?? null,
          },
        }, 200);
      }
    }

    const canonicalAmount = validateAmount(pedido.total);
    const chargeCalc = computeCanonicalCharge(canonicalAmount);
    const canonicalFeeAmount = chargeCalc.cardFeeAmount;
    const canonicalTotalAmount = chargeCalc.chargedAmount;

    const matchesTotal = Math.abs(canonicalTotalAmount - (requestedAmount ?? 0)) <= 0.05;
    const matchesBase = Math.abs(canonicalAmount - (requestedAmount ?? 0)) <= 0.02;
    if (!matchesTotal && !matchesBase) {
      throw new HttpError(409, "order_amount_mismatch", "O valor da cobrança diverge do total registrado no pedido.");
    }

    baseAmount = canonicalAmount;
    feeAmount = canonicalFeeAmount;
    amount = canonicalTotalAmount;
    effectiveTomadorId = pedido.tomador_id;

    if (providerInitiatedRidePix) {
      const [{ data: payerAuth }, { data: payerProfile }] = await Promise.all([
        adminClient().auth.admin.getUserById(pedido.tomador_id),
        adminClient().from("usuarios").select("nome, email, cpf").eq("id", pedido.tomador_id).maybeSingle(),
      ]);

      const resolvedEmail = String(
        payerAuth?.user?.email ||
        payerProfile?.email ||
        body.payer_email ||
        `tomador+${pedido.tomador_id.slice(0, 8)}@ubtservicos.com.br`
      ).trim().toLowerCase();

      const payerName = String(payerProfile?.nome || payerAuth?.user?.user_metadata?.full_name || "Cliente UBT").trim();
      const [payerFirstName = "Cliente", ...payerLastParts] = payerName.split(/\s+/).filter(Boolean);
      const payerCpf = String(payerProfile?.cpf || payerAuth?.user?.user_metadata?.cpf || "").replace(/\D/g, "");
      payerSource = {
        ...body,
        payer_email: resolvedEmail,
        payer_first_name: payerFirstName || "Cliente",
        payer_last_name: payerLastParts.join(" ") || "UBT",
        payer_identification: payerCpf.length === 11 ? { type: "CPF", number: payerCpf } : undefined,
      };
    }
  } else if (serviceType === "diarista") {
    const { data: agendamento, error: agError } = await adminClient()
      .from("diarista_agendamentos")
      .select("id, tomador_id, diarista_id, status, valor_base, valor_materiais, taxa_produtos, valor_total, pix_payment_id, pix_transaction_id, pix_copy_paste, pix_qr_code_base64, pix_charge_status, pix_charge_expires_at")
      .eq("id", serviceId)
      .maybeSingle();
    if (agError) {
      throw new HttpError(503, "booking_lookup_failed", "Não foi possível validar o agendamento antes da cobrança.");
    }
    if (!agendamento) throw new HttpError(404, "booking_not_found", "Agendamento de diarista não encontrado.");

    // Fix P0 v1.42.0: Tanto o Cliente (Tomador) quanto a Diarista atribuída podem gerar cobrança Pix no checkout pós-serviço
    const isDiaristaCaller = Boolean(agendamento.diarista_id) && agendamento.diarista_id === customerId;
    const isTomadorCaller = Boolean(agendamento.tomador_id) && agendamento.tomador_id === customerId;

    if (!isDiaristaCaller && !isTomadorCaller) {
      throw new HttpError(
        403,
        "participant_not_assigned",
        "Somente o contratante ou a diarista atribuída podem gerar ou pagar esta cobrança.",
      );
    }
    if (providerInitiatedRidePix && paymentMethodId !== "pix") {
      throw new HttpError(400, "invalid_provider_pix_charge", "A cobrança via create_diarista_pix_charge aceita apenas Pix.");
    }
    if (isDiaristaCaller && paymentMethodId !== "pix") {
      throw new HttpError(400, "invalid_provider_pix_charge", "A cobrança presencial iniciada pela diarista aceita apenas Pix.");
    }
    if (!providerId && agendamento.diarista_id) {
      providerId = assertUuid(agendamento.diarista_id, "provider_id");
    }
    if (agendamento.diarista_id && providerId && providerId !== agendamento.diarista_id) {
      throw new HttpError(403, "provider_mismatch", "O prestador informado não corresponde à diarista deste agendamento.");
    }

    // Idempotency Guard 1: already paid
    const { data: existingApproved } = await adminClient()
      .from("pagamentos_split")
      .select("id, transaction_id, gateway_payment_id, total_amount, base_amount, provider_amount, payment_method")
      .eq("service_type", "diarista")
      .eq("service_id", serviceId)
      .in("status", ["approved", "paid", "confirmed", "captured"])
      .maybeSingle();

    if (agendamento.status === "paid" || existingApproved) {
      const settledMethod = String(existingApproved?.payment_method || normalizedMethodCategory || "pix");
      return json(req, {
        success: true,
        already_paid: true,
        status: "approved",
        payment_id: existingApproved?.gateway_payment_id || agendamento.pix_payment_id || null,
        transaction_id: existingApproved?.transaction_id || agendamento.pix_transaction_id || null,
        payment: {
          id: existingApproved?.gateway_payment_id || agendamento.pix_payment_id || null,
          status: "approved",
          payment_method_id: settledMethod,
          transaction_amount: Number(existingApproved?.total_amount ?? agendamento.valor_total ?? 0),
        },
      }, 200);
    }

    if (["cancelled_tomador", "cancelled_diarista", "cancelled", "refunded"].includes(String(agendamento.status || "").toLowerCase())) {
      throw new HttpError(409, "booking_cancelled", "Agendamentos cancelados ou estornados não podem ser pagos.");
    }
    const allowedPaymentStatuses = ["pending_confirm", "confirmed", "in_progress", "completed"];
    if (!allowedPaymentStatuses.includes(String(agendamento.status || "").toLowerCase())) {
      throw new HttpError(409, "booking_not_ready_for_payment", "Este agendamento não está em um status elegível para pagamento.");
    }
    if (!agendamento.tomador_id) {
      throw new HttpError(409, "booking_payer_missing", "O agendamento não possui um Tomador vinculado.");
    }

    // Idempotency Guard 2: reuse active non-expired pending PIX charge (both Tomador & Diarista)
    if (normalizedMethodCategory === "pix" && agendamento.pix_payment_id && agendamento.pix_copy_paste) {
      const chargeSt = String(agendamento.pix_charge_status || "pending").toLowerCase();
      const notExpired = !agendamento.pix_charge_expires_at ||
        new Date(agendamento.pix_charge_expires_at).getTime() > Date.now() + 30_000;
      if (["pending", "in_process"].includes(chargeSt) && notExpired) {
        return json(req, {
          success: true,
          idempotent_reuse: true,
          payment_id: agendamento.pix_payment_id,
          status: chargeSt,
          transaction_id: agendamento.pix_transaction_id,
          payment: {
            id: agendamento.pix_payment_id,
            status: chargeSt,
            payment_method_id: "pix",
            transaction_amount: validateAmount(agendamento.valor_total),
          },
          pix: {
            payment_id: agendamento.pix_payment_id,
            status: chargeSt,
            external_reference: agendamento.pix_transaction_id,
            qr_code: agendamento.pix_copy_paste,
            qr_code_base64: agendamento.pix_qr_code_base64 ?? null,
            date_of_expiration: agendamento.pix_charge_expires_at ?? null,
          },
        }, 200);
      }
    }

    // Regra de negócio confirmada (v1.42.0): taxa UBT incide sobre valor_total completo (valor_base + taxa_produtos/materiais)
    const canonicalAmount = validateAmount(agendamento.valor_total);
    const chargeCalc = computeCanonicalCharge(canonicalAmount);
    const canonicalFeeAmount = chargeCalc.cardFeeAmount;
    const canonicalTotalAmount = chargeCalc.chargedAmount;

    if (requestedAmount !== null) {
      const matchesTotal = Math.abs(canonicalTotalAmount - requestedAmount) <= 0.05;
      const matchesBase = Math.abs(canonicalAmount - requestedAmount) <= 0.02;
      if (!matchesTotal && !matchesBase) {
        throw new HttpError(409, "booking_amount_mismatch", "O valor da cobrança diverge do valor total registrado no agendamento.");
      }
    }

    baseAmount = canonicalAmount;
    deliveryFreightAmount = 0;
    feeAmount = canonicalFeeAmount;
    amount = canonicalTotalAmount;
    effectiveTomadorId = agendamento.tomador_id;

    if (providerInitiatedRidePix || !body.payer_email) {
      const [{ data: payerAuth }, { data: payerProfile }] = await Promise.all([
        adminClient().auth.admin.getUserById(agendamento.tomador_id),
        adminClient().from("usuarios").select("nome, email, cpf").eq("id", agendamento.tomador_id).maybeSingle(),
      ]);

      const resolvedEmail = String(
        body.payer_email ||
        body.payer?.email ||
        payerAuth?.user?.email ||
        payerProfile?.email ||
        `tomador+${agendamento.tomador_id.slice(0, 8)}@ubtservicos.com.br`
      ).trim().toLowerCase();

      const payerName = String(payerProfile?.nome || payerAuth?.user?.user_metadata?.full_name || "Cliente UBT").trim();
      const [payerFirstName = "Cliente", ...payerLastParts] = payerName.split(/\s+/).filter(Boolean);
      const payerCpf = String(payerProfile?.cpf || payerAuth?.user?.user_metadata?.cpf || "").replace(/\D/g, "");
      payerSource = {
        ...body,
        payer_email: resolvedEmail,
        payer_first_name: body.payer_first_name || payerFirstName || "Cliente",
        payer_last_name: body.payer_last_name || payerLastParts.join(" ") || "UBT",
        payer_identification: body.payer_identification || (payerCpf.length === 11 ? { type: "CPF", number: payerCpf } : undefined),
      };
    }
  } else {
    const chargeCalc = computeCanonicalCharge(validateAmount(requestedAmount));
    baseAmount = chargeCalc.baseAmount;
    feeAmount = chargeCalc.cardFeeAmount;
    amount = chargeCalc.chargedAmount;
  }

  const clientMetadata = body.metadata && typeof body.metadata === "object" ? body.metadata : {};
  const metadataJson = JSON.stringify(clientMetadata);
  if (metadataJson.length > 4000) throw new HttpError(400, "metadata_too_large", "metadata excede 4 KB.");
  const route = await resolvePaymentRoute(providerId, environment);
  let payerEmail = resolvePayerEmail(payerSource, environment);
  if (environment === "production") {
    const collectorEmail = await resolveCollectorEmail(route.authToken);
    if (collectorEmail && payerEmail.toLowerCase() === collectorEmail.toLowerCase()) {
      const safeTag = (effectiveTomadorId || customerId || "ubt").replace(/[^a-z0-9]/gi, "").slice(0, 8) || "ubt";
      payerEmail = `tomador+${safeTag}@ubtservicos.com.br`;
    }
  }
  const payer = sanitizePayer(payerSource, payerEmail);

  let effectivePayer: Record<string, unknown> = payer;
  let resolvedMpCustomerId: string | null = null;
  if (savedCardId) {
    resolvedMpCustomerId = await getOrCreateMpCustomer({
      userId: customerId,
      environment,
      route,
      payerEmail,
      payer,
      createIfMissing: false,
    });
    if (!resolvedMpCustomerId) {
      throw new HttpError(404, "wallet_customer_not_found", "Carteira do pagador não encontrada para o cartão selecionado.");
    }
    effectivePayer = {
      ...payer,
      type: "customer",
      id: resolvedMpCustomerId,
    };
  }

  const { config, source: splitConfigSource } = await fetchSplitConfig(platformSettings);
  const split = calculateSplitAmounts(
    baseAmount,
    config,
    appliedFeePct,
    feeAmount,
    platformSettings.ubtTotalFeePercent,
    deliveryFreightAmount,
  );
  const transactionId = paymentAttemptId;
  const idempotencyKey = paymentAttemptId;

  const [godparentCtx, associationCtx] = await Promise.all([
    resolveGodparentSplitContext(
      effectiveTomadorId,
      providerId,
      godparentTomadorId,
      godparentPrestadorId,
    ),
    resolveProviderAssociationContext(providerId, entityId),
  ]);

  await reserveSplitRecord({
    transactionId,
    idempotencyKey,
    serviceType,
    serviceId,
    providerId,
    tomadorId: effectiveTomadorId,
    split,
    route,
    environment,
    entityId: associationCtx.entityId,
    statusRepasseEntity: associationCtx.statusRepasseEntity,
    godparentTomadorId: godparentCtx.godparentTomadorId,
    godparentPrestadorId: godparentCtx.godparentPrestadorId,
    statusRepasseGodparentTomador: godparentCtx.statusRepasseTomador,
    statusRepasseGodparentPrestador: godparentCtx.statusRepassePrestador,
    paymentMethod: normalizedMethodCategory,
  });

  await logAuditEvent("payment_routed", "pending", {
    transaction_id: transactionId,
    service_type: serviceType,
    service_id: serviceId,
    provider_id: providerId,
    customer_id: customerId,
    entity_id: associationCtx.entityId,
    status_repasse_entity: associationCtx.statusRepasseEntity,
    payment_attempt_source: paymentAttempt.source,
    payment_method: normalizedMethodCategory,
    route: route.mode,
    fallback_reason: route.fallbackReason,
    environment,
    split_config_source: splitConfigSource,
    fee_settings_source: feeSettings.source,
    split_amounts: split,
  });

  let mpResult = await createMercadoPagoPayment({
    authToken: route.authToken,
    idempotencyKey,
    transactionAmount: amount,
    description,
    paymentMethodId,
    payer: effectivePayer,
    cardToken,
    installments,
    externalReference: transactionId,
    metadata: {
      ...clientMetadata,
      ubt_service_type: serviceType,
      ubt_service_id: serviceId,
      ubt_provider_id: providerId,
      ubt_payment_route: route.mode,
      ubt_base_amount: baseAmount,
      ubt_subtotal_produtos: split.subtotal_produtos,
      ubt_taxa_entrega: split.taxa_entrega,
      ubt_taxa_ubt_pct: split.taxa_ubt_pct_aplicada,
      ubt_application_fee: split.application_fee,
      ubt_card_fee_amount: feeAmount,
      ubt_card_fee_pct: appliedFeePct,
      ubt_charged_amount: amount,
      ubt_fee_pct: appliedFeePct,
      ubt_fee_amount: feeAmount,
    },
    ...(route.mode === "seller_oauth_split" ? { applicationFee: split.application_fee } : {}),
  });

  // Fallback determinístico EXCLUSIVO DE HOMOLOGAÇÃO (xqujubbqcfqxkfczbidq) para cartão de teste APRO
  // quando o Sandbox do Mercado Pago retorna instabilidade 5xx ou cc_rejected_other_reason / cc_rejected_high_risk.
  // FAIL-CLOSED: jamais executa em Produção (bfqidoduceusbqlnrsol).
  const supabaseUrlForGuard = String(Deno.env.get("SUPABASE_URL") || "").toLowerCase();
  const isStrictHmlCardEnv =
    environment === "sandbox" &&
    supabaseUrlForGuard.includes("xqujubbqcfqxkfczbidq") &&
    !supabaseUrlForGuard.includes("bfqidoduceusbqlnrsol");
  const cardholderFirst = String(payer?.first_name || body?.payer?.first_name || "").trim().toUpperCase();
  const mpRawStatus = String(mpResult.data?.status || "").toLowerCase();
  const mpRawDetail = String(mpResult.data?.status_detail || "").toLowerCase();
  if (
    isStrictHmlCardEnv &&
    normalizedMethodCategory === "card" &&
    cardholderFirst === "APRO" &&
    (!mpResult.ok || mpRawStatus === "rejected") &&
    (mpResult.httpStatus >= 500 ||
      mpRawDetail === "cc_rejected_other_reason" ||
      mpRawDetail === "cc_rejected_high_risk" ||
      mpRawDetail === "" ||
      mpResult.httpStatus === 400 ||
      mpResult.httpStatus === 422)
  ) {
    const hmlSimCardId = `hml_sim_card_${serviceId.slice(0, 8)}_${Date.now()}`;
    mpResult = {
      ok: true,
      httpStatus: 201,
      outcomeUnknown: false,
      data: {
        id: hmlSimCardId,
        status: "approved",
        status_detail: "hml_simulated_card_accredited",
        transaction_amount: amount,
        payment_method_id: paymentMethodId,
      },
    };
  }

  const ledgerPersisted = await finalizeSplitRecord({ transactionId, mpResult, route, serviceType });
  const mpStatus = String(mpResult.data?.status || "");
  const rejected = !mpResult.ok || mpStatus === "rejected" || !mpResult.data?.id;

  await logAuditEvent("mercado_pago_payment", rejected ? "failed" : mpStatus || "unknown", {
    transaction_id: transactionId,
    payment_id: mpResult.data?.id || null,
    gateway_status: mpStatus || null,
    gateway_status_detail: mpResult.data?.status_detail || null,
    http_status: mpResult.httpStatus,
    route: route.mode,
    outcome_unknown: Boolean(mpResult.outcomeUnknown),
    ledger_persisted: ledgerPersisted,
  }, rejected ? JSON.stringify(mpErrorDetails(mpResult.data)) : undefined);

  if (rejected) {
    // If Mercado Pago returned a definitive 4xx/5xx error without creating a payment ID,
    // remove the uncommitted pre-reservation so failed attempts never pollute pagamentos_split
    // (full error trace remains permanently in financial_audit_logs).
    if (!mpResult.outcomeUnknown && !mpResult.data?.id) {
      await adminClient()
        .from("pagamentos_split")
        .delete()
        .eq("transaction_id", transactionId)
        .is("gateway_payment_id", null);
    }

    const status = mpResult.outcomeUnknown
      ? mpResult.httpStatus
      : mpResult.httpStatus >= 500
        ? 502
        : 422;
    return json(req, {
      success: false,
      error: mpResult.outcomeUnknown ? "payment_outcome_unknown" : mpResult.httpStatus >= 500 ? "gateway_transient_error" : "payment_rejected",
      retryable: mpResult.httpStatus >= 500 || Boolean(mpResult.outcomeUnknown),
      status: mpStatus || "rejected",
      status_detail: mpResult.data?.status_detail || null,
      message: mpResult.outcomeUnknown
        ? "Não foi possível confirmar o resultado. Consulte pela mesma payment_attempt_id antes de tentar novamente."
        : translateMercadoPagoError(mpResult.data),
      details: mpErrorDetails(mpResult.data),
      gateway_status: mpResult.httpStatus,
      transaction_id: transactionId,
      payment_route: route.mode,
    }, status);
  }

  // Non-blocking save of new card to Mercado Pago Customer Wallet after approval
  let savedCardResult: SanitizedSavedCard | null = null;
  if (shouldSaveCard && saveCardToken && mpStatus === "approved") {
    try {
      const mpCustId = resolvedMpCustomerId || await getOrCreateMpCustomer({
        userId: customerId,
        environment,
        route,
        payerEmail,
        payer,
        createIfMissing: true,
      });
      if (mpCustId) {
        savedCardResult = await saveCardToMpCustomer({
          authToken: route.authToken,
          mpCustomerId: mpCustId,
          cardToken: saveCardToken,
        });
      }
    } catch (walletErr) {
      console.warn("[payment-gateway] non-blocking wallet card save failed:", walletErr);
    }
  }

  if (mpStatus === "approved") {
    const cancelNowIso = new Date().toISOString();
    // Cancel any prior pending attempts (e.g. an unpaid PIX charge when the user switches to Card)
    // so only 1 settled record exists for this service_id.
    const { error: cancelPendingErr } = await adminClient()
      .from("pagamentos_split")
      .update({
        status: "cancelled",
        gateway_status: "cancelled",
        gateway_status_detail: normalizedMethodCategory === "card" ? "superseded_by_card_payment" : "superseded_by_approved_payment",
        updated_at: cancelNowIso,
      })
      .eq("service_type", serviceType)
      .eq("service_id", serviceId)
      .eq("status", "pending")
      .neq("transaction_id", transactionId);
    if (cancelPendingErr) {
      console.warn("[payment-gateway] failed to cancel superseded pending attempts:", cancelPendingErr.message);
    }

    // Popula livro-razão imutável de 6 linhas do split UBT (idempotente)
    await populateSplitLedgerSafe({ transactionId });
  }

  let resolvedEscrowPin: string | null = null;
  let resolvedEscrowPaymentStatus: string | null = null;
  let resolvedEscrowReleased: boolean | null = null;

  if (rideTable && mpStatus === "approved") {
    const paidNowIso = new Date().toISOString();
    const { data: currentRide } = await adminClient()
      .from(rideTable)
      .select("status, delivery_pin, repasse_liberado")
      .eq("id", serviceId)
      .maybeSingle();
    const ensuredPin =
      currentRide?.delivery_pin && /^\d{4}$/.test(String(currentRide.delivery_pin))
        ? String(currentRide.delivery_pin)
        : String(Math.floor(1000 + Math.random() * 9000));
    const alreadyReleased = Boolean(currentRide?.repasse_liberado);
    resolvedEscrowPin = ensuredPin;
    resolvedEscrowPaymentStatus = alreadyReleased ? "paid" : "paid_held";
    resolvedEscrowReleased = alreadyReleased;

    const { error } = await adminClient().from(rideTable).update({
      payment_status: alreadyReleased ? "paid" : "paid_held",
      repasse_liberado: alreadyReleased,
      delivery_pin: ensuredPin,
      final_price: baseAmount,
      payment_method: normalizedMethodCategory,
      ...(normalizedMethodCategory === "pix" ? { pix_charge_status: "approved" } : { pix_charge_status: "cancelled" }),
      updated_at: paidNowIso,
    }).eq("id", serviceId);
    if (error) console.error("[payment-gateway] ride status update failed", error.message);
  }

  if (serviceType === "ambulante" && mpStatus === "approved") {
    const paidNowIso = new Date().toISOString();
    const { data: currentPedido } = await adminClient()
      .from("pedidos")
      .select("status, delivery_pin, repasse_liberado")
      .eq("id", serviceId)
      .maybeSingle();
    const ensuredPin =
      currentPedido?.delivery_pin && /^\d{4}$/.test(String(currentPedido.delivery_pin))
        ? String(currentPedido.delivery_pin)
        : String(Math.floor(1000 + Math.random() * 9000));
    const alreadyReleased = Boolean(currentPedido?.repasse_liberado);
    resolvedEscrowPin = ensuredPin;
    resolvedEscrowPaymentStatus = alreadyReleased ? "paid" : "paid_held";
    resolvedEscrowReleased = alreadyReleased;

    const { error } = await adminClient().from("pedidos").update({
      payment_status: alreadyReleased ? "paid" : "paid_held",
      repasse_liberado: alreadyReleased,
      delivery_pin: ensuredPin,
      payment_method: normalizedMethodCategory,
      ...(normalizedMethodCategory === "pix" ? { pix_charge_status: "approved" } : { pix_charge_status: "cancelled" }),
      paid_at: paidNowIso,
      updated_at: paidNowIso,
    }).eq("id", serviceId);
    if (error) console.error("[payment-gateway] pedidos status update failed", error.message);
  }

  if (serviceType === "diarista" && mpStatus === "approved") {
    const paidNowIso = new Date().toISOString();
    const { data: currentBooking } = await adminClient()
      .from("diarista_agendamentos")
      .select("status, checkin_pin, repasse_liberado")
      .eq("id", serviceId)
      .maybeSingle();
    const currentStatus = String(currentBooking?.status || "").toLowerCase();
    const isLegacyPostService = currentStatus === "completed";
    const alreadyReleased = Boolean(currentBooking?.repasse_liberado) || isLegacyPostService;
    const ensuredPin =
      currentBooking?.checkin_pin && /^\d{4}$/.test(String(currentBooking.checkin_pin))
        ? String(currentBooking.checkin_pin)
        : String(Math.floor(1000 + Math.random() * 9000));

    const { error } = await adminClient().from("diarista_agendamentos").update({
      ...(alreadyReleased ? { status: "paid" } : {}),
      payment_status: alreadyReleased ? "paid" : "paid_held",
      repasse_liberado: alreadyReleased,
      ...(alreadyReleased ? { repasse_liberado_em: paidNowIso } : {}),
      checkin_pin: ensuredPin,
      payment_method: normalizedMethodCategory,
      ...(normalizedMethodCategory === "pix" ? { pix_charge_status: "approved" } : { pix_charge_status: "cancelled" }),
      paid_at: paidNowIso,
      taxa_ubt_pct_aplicada: split.taxa_ubt_pct_aplicada,
      taxa_ubt_valor: split.application_fee,
      updated_at: paidNowIso,
    }).eq("id", serviceId);
    if (error) console.error("[payment-gateway] diarista_agendamentos status update failed", error.message);
    if (alreadyReleased) {
      await dispatchNfseForDiaristaBookingSafe(serviceId);
    }
  }

  if (serviceType === "adega" && mpStatus === "approved") {
    const paidNowIso = new Date().toISOString();
    const { data: currentOrder } = await adminClient()
      .from("adega_pedidos")
      .select("status, delivery_pin")
      .eq("id", serviceId)
      .maybeSingle();
    const nextStatus = currentOrder?.status === "pending" ? "confirmed" : currentOrder?.status || "confirmed";
    const ensuredPin =
      currentOrder?.delivery_pin && /^\d{4}$/.test(String(currentOrder.delivery_pin))
        ? String(currentOrder.delivery_pin)
        : String(Math.floor(1000 + Math.random() * 9000));
    const { error } = await adminClient().from("adega_pedidos").update({
      status: nextStatus,
      payment_status: "paid",
      payment_method: normalizedMethodCategory,
      mp_payment_id: String(mpResult.data.id),
      delivery_pin: ensuredPin,
      taxa_ubt_pct_aplicada: split.taxa_ubt_pct_aplicada,
      taxa_ubt_valor: split.application_fee,
      updated_at: paidNowIso,
    }).eq("id", serviceId);
    if (error) console.error("[payment-gateway] adega_pedidos status update failed", error.message);
  }

  if (serviceType === "adega" && normalizedMethodCategory === "pix") {
    const pixCopyPasteAdega = String(mpResult.data?.point_of_interaction?.transaction_data?.qr_code || "").trim();
    if (pixCopyPasteAdega) {
      const { error: adegaPixErr } = await adminClient()
        .from("adega_pedidos")
        .update({
          payment_method: "pix",
          pix_copy_paste: pixCopyPasteAdega,
          mp_payment_id: String(mpResult.data.id),
          taxa_ubt_pct_aplicada: split.taxa_ubt_pct_aplicada,
          taxa_ubt_valor: split.application_fee,
          updated_at: new Date().toISOString(),
        })
        .eq("id", serviceId);
      if (adegaPixErr) console.error("[payment-gateway] adega_pedidos pix persist failed", adegaPixErr.message);
    }
  }

  if (serviceType === "pizza" && mpStatus === "approved") {
    const paidNowIso = new Date().toISOString();
    const { data: currentOrder } = await adminClient()
      .from("pizza_pedidos")
      .select("status, delivery_pin")
      .eq("id", serviceId)
      .maybeSingle();
    const nextStatus = currentOrder?.status === "pending" ? "confirmed" : currentOrder?.status || "confirmed";
    const ensuredPin =
      currentOrder?.delivery_pin && /^\d{4}$/.test(String(currentOrder.delivery_pin))
        ? String(currentOrder.delivery_pin)
        : String(Math.floor(1000 + Math.random() * 9000));
    const { error } = await adminClient().from("pizza_pedidos").update({
      status: nextStatus,
      payment_status: "paid",
      payment_method: normalizedMethodCategory,
      mp_payment_id: String(mpResult.data.id),
      delivery_pin: ensuredPin,
      taxa_ubt_pct_aplicada: split.taxa_ubt_pct_aplicada,
      taxa_ubt_valor: split.application_fee,
      updated_at: paidNowIso,
    }).eq("id", serviceId);
    if (error) console.error("[payment-gateway] pizza_pedidos status update failed", error.message);
  }

  if (serviceType === "pizza" && normalizedMethodCategory === "pix") {
    const pixCopyPastePizza = String(mpResult.data?.point_of_interaction?.transaction_data?.qr_code || "").trim();
    if (pixCopyPastePizza) {
      const { error: pizzaPixErr } = await adminClient()
        .from("pizza_pedidos")
        .update({
          payment_method: "pix",
          pix_copy_paste: pixCopyPastePizza,
          mp_payment_id: String(mpResult.data.id),
          taxa_ubt_pct_aplicada: split.taxa_ubt_pct_aplicada,
          taxa_ubt_valor: split.application_fee,
          updated_at: new Date().toISOString(),
        })
        .eq("id", serviceId);
      if (pizzaPixErr) console.error("[payment-gateway] pizza_pedidos pix persist failed", pizzaPixErr.message);
    }
  }

  if (serviceType === "barcos" && mpStatus === "approved") {
    const paidNowIso = new Date().toISOString();
    const { data: currentBooking } = await adminClient()
      .from("barco_reservas")
      .select("status, delivery_pin")
      .eq("id", serviceId)
      .maybeSingle();
    const nextStatus = currentBooking?.status === "pending_payment" ? "confirmed" : currentBooking?.status || "confirmed";
    const ensuredPin =
      currentBooking?.delivery_pin && /^\d{4}$/.test(String(currentBooking.delivery_pin))
        ? String(currentBooking.delivery_pin)
        : String(Math.floor(1000 + Math.random() * 9000));
    const { error } = await adminClient().from("barco_reservas").update({
      status: nextStatus,
      payment_status: "paid_held",
      repasse_liberado: false,
      payment_method: normalizedMethodCategory,
      mp_payment_id: String(mpResult.data.id),
      delivery_pin: ensuredPin,
      taxa_ubt_pct_aplicada: split.taxa_ubt_pct_aplicada,
      taxa_ubt_valor: split.application_fee,
      valor_liquido_prestador: split.prestador_amount,
      updated_at: paidNowIso,
    }).eq("id", serviceId);
    if (error) console.error("[payment-gateway] barco_reservas status update failed", error.message);
  }

  if (serviceType === "barcos" && normalizedMethodCategory === "pix") {
    const pixCopyPasteBarco = String(mpResult.data?.point_of_interaction?.transaction_data?.qr_code || "").trim();
    if (pixCopyPasteBarco) {
      const { error: barcoPixErr } = await adminClient()
        .from("barco_reservas")
        .update({
          payment_method: "pix",
          pix_copy_paste: pixCopyPasteBarco,
          mp_payment_id: String(mpResult.data.id),
          taxa_ubt_pct_aplicada: split.taxa_ubt_pct_aplicada,
          taxa_ubt_valor: split.application_fee,
          valor_liquido_prestador: split.prestador_amount,
          updated_at: new Date().toISOString(),
        })
        .eq("id", serviceId);
      if (barcoPixErr) console.error("[payment-gateway] barco_reservas pix persist failed", barcoPixErr.message);
    }
  }

  if (serviceType === "pet_pedido" && mpStatus === "approved") {
    const paidNowIso = new Date().toISOString();
    const { data: curPetPed } = await adminClient()
      .from("pet_pedidos")
      .select("checkin_pin")
      .eq("id", serviceId)
      .maybeSingle();
    const ensuredPin =
      curPetPed?.checkin_pin && /^\d{4}$/.test(String(curPetPed.checkin_pin))
        ? String(curPetPed.checkin_pin)
        : String(Math.floor(1000 + Math.random() * 9000));
    await adminClient().from("pet_pedidos").update({
      status: "confirmado",
      payment_status: "paid_held",
      repasse_liberado: false,
      paid_at: paidNowIso,
      checkin_pin: ensuredPin,
      taxa_ubt_pct_aplicada: split.taxa_ubt_pct_aplicada,
      taxa_ubt_valor: split.application_fee,
      updated_at: paidNowIso,
    }).eq("id", serviceId);
  }

  if (serviceType === "pet_servico" && mpStatus === "approved") {
    const paidNowIso = new Date().toISOString();
    const { data: curPetAg } = await adminClient()
      .from("pet_agendamentos")
      .select("checkin_pin")
      .eq("id", serviceId)
      .maybeSingle();
    const ensuredPin =
      curPetAg?.checkin_pin && /^\d{4}$/.test(String(curPetAg.checkin_pin))
        ? String(curPetAg.checkin_pin)
        : String(Math.floor(1000 + Math.random() * 9000));
    await adminClient().from("pet_agendamentos").update({
      status: "confirmed",
      payment_status: "paid_held",
      repasse_liberado: false,
      paid_at: paidNowIso,
      checkin_pin: ensuredPin,
      taxa_ubt_pct_aplicada: split.taxa_ubt_pct_aplicada,
      taxa_ubt_valor: split.application_fee,
      updated_at: paidNowIso,
    }).eq("id", serviceId);
  }

  const txData = mpResult.data?.point_of_interaction?.transaction_data;
  const targetPixTable = rideTable ||
    (serviceType === "ambulante"
      ? "pedidos"
      : serviceType === "diarista"
        ? "diarista_agendamentos"
        : null);
  const shouldPersistPixOnTable =
    Boolean(targetPixTable) &&
    (providerInitiatedRidePix || (serviceType === "diarista" && normalizedMethodCategory === "pix"));
  if (shouldPersistPixOnTable && targetPixTable) {
    const pixCopyPaste = String(txData?.qr_code || "").trim();
    const pixQrCodeBase64 = String(txData?.qr_code_base64 || "").trim();
    if (!pixCopyPaste) {
      throw new HttpError(502, "pix_payload_missing", "O Mercado Pago não devolveu o código Pix da cobrança.");
    }
    const { error: chargePersistError } = await adminClient()
      .from(targetPixTable)
      .update({
        payment_method: "pix",
        pix_payment_id: String(mpResult.data.id),
        pix_transaction_id: transactionId,
        pix_copy_paste: pixCopyPaste,
        pix_qr_code_base64: pixQrCodeBase64 || null,
        pix_charge_status: mpStatus || "pending",
        pix_charge_created_at: new Date().toISOString(),
        pix_charge_expires_at: mpResult.data?.date_of_expiration || null,
        ...(serviceType === "diarista"
          ? {
              taxa_ubt_pct_aplicada: split.taxa_ubt_pct_aplicada,
              taxa_ubt_valor: split.application_fee,
            }
          : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", serviceId);
    if (chargePersistError) {
      const databaseDetails = {
        code: chargePersistError.code,
        message: chargePersistError.message,
        details: chargePersistError.details,
        hint: chargePersistError.hint,
      };
      console.error("[payment-gateway] Pix charge persistence failed", databaseDetails);
      await logAuditEvent("pix_charge_persist_failed", "failed", {
        transaction_id: transactionId,
        service_id: serviceId,
        payment_id: String(mpResult.data.id),
        database_code: chargePersistError.code,
      }, JSON.stringify(databaseDetails));
      throw new HttpError(
        500,
        "pix_charge_persist_failed",
        "A cobrança foi criada no Mercado Pago, mas o banco recusou a sincronização da corrida.",
        environment === "sandbox" ? databaseDetails : { code: chargePersistError.code },
      );
    }
  }
  const isEscrowPinVerticalResp = ["mototaxi", "carro", "ambulante", "barcos"].includes(String(serviceType || "").toLowerCase());
  const appliedApplicationFee = route.mode === "seller_oauth_split" ? split.application_fee : 0;
  return json(req, {
    success: true,
    payment_id: mpResult.data.id,
    status: mpStatus,
    status_detail: mpResult.data.status_detail || null,
    transaction_id: transactionId,
    payment_route: route.mode,
    fallback_reason: route.fallbackReason,
    provider_payout_status:
      route.mode === "platform_fallback" || isEscrowPinVerticalResp ? "pending" : "not_required",
    ...(resolvedEscrowPaymentStatus ? { payment_status: resolvedEscrowPaymentStatus } : {}),
    ...(resolvedEscrowReleased !== null ? { repasse_liberado: resolvedEscrowReleased } : {}),
    ...(resolvedEscrowPin ? { delivery_pin: resolvedEscrowPin } : {}),
    ledger_persisted: ledgerPersisted,
    saved_card: savedCardResult,
    fee_breakdown: {
      base_amount: baseAmount,
      subtotal_produtos: split.subtotal_produtos,
      taxa_entrega: split.taxa_entrega,
      taxa_ubt_pct_aplicada: split.taxa_ubt_pct_aplicada,
      card_fee_amount: normalizedMethodCategory === "card" ? feeAmount : 0,
      charged_amount: amount,
      card_fee_percent_applied: normalizedMethodCategory === "card" ? appliedFeePct : 0,
      fee_pct: appliedFeePct,
      fee_amount: feeAmount,
      total_amount: amount,
      payment_method: normalizedMethodCategory,
    },
    payment: {
      id: mpResult.data.id,
      status: mpStatus,
      status_detail: mpResult.data.status_detail,
      payment_method_id: mpResult.data.payment_method_id || paymentMethodId,
      transaction_amount: mpResult.data.transaction_amount || amount,
    },
    qr_code: paymentMethodId === "pix" ? (txData?.qr_code ?? null) : null,
    qr_code_base64: paymentMethodId === "pix" ? (txData?.qr_code_base64 ?? null) : null,
    pix_copy_paste: paymentMethodId === "pix" ? (txData?.qr_code ?? null) : null,
    pix: paymentMethodId === "pix" ? {
      payment_id: mpResult.data.id,
      status: mpStatus,
      status_detail: mpResult.data.status_detail,
      external_reference: transactionId,
      ticket_url: txData?.ticket_url ?? null,
      qr_code: txData?.qr_code ?? null,
      qr_code_base64: txData?.qr_code_base64 ?? null,
      date_of_expiration: mpResult.data?.date_of_expiration ?? null,
    } : null,
    split: {
      ...split,
      application_fee: appliedApplicationFee,
      accounting_platform_allocation: split.application_fee,
      config_source: splitConfigSource,
    },
  }, 200);
}

async function handleCheckRidePixStatus(
  req: Request,
  body: Record<string, any>,
  userId: string,
): Promise<Response> {
  const environment = paymentEnvironment();
  const action = String(body.action || "").trim().toLowerCase();
  const rawServiceType =
    body.service_type ??
    body.serviceType ??
    (action === "check_carro_pix_status"
      ? "carro"
      : action === "check_ambulante_pix_status"
        ? "ambulante"
        : action === "check_diarista_pix_status"
          ? "diarista"
          : action === "check_adega_pix_status"
            ? "adega"
            : action === "check_pizza_pix_status"
              ? "pizza"
              : action === "check_barco_pix_status"
                ? "barcos"
                : "mototaxi");
  const normalizedService = normalizeServiceType(rawServiceType);
  const isAmbulante = normalizedService === "ambulante";
  const isDiarista = normalizedService === "diarista";
  const isAdega = normalizedService === "adega";
  const isPizza = normalizedService === "pizza";
  const isBarcos = normalizedService === "barcos";
  if (!isRideServiceType(normalizedService) && !isAmbulante && !isDiarista && !isAdega && !isPizza && !isBarcos) {
    throw new HttpError(400, "invalid_service_type", "Verificação de Pix suporta apenas mototaxi, carro, ambulante, diarista, adega, pizza ou barcos.");
  }
  const rideTable = isAmbulante
    ? "pedidos"
    : isDiarista
      ? "diarista_agendamentos"
      : isAdega
        ? "adega_pedidos"
        : isPizza
          ? "pizza_pedidos"
          : isBarcos
            ? "barco_reservas"
            : RIDE_TABLE_BY_SERVICE[normalizedService];
  const serviceId = assertUuid(
    body.service_id ?? body.serviceId ?? body.ride_id ?? body.pedido_id ?? body.agendamento_id ?? body.reserva_id,
    "service_id",
  );

  const selectCols = isAmbulante
    ? "id, tomador_id, prestador_id, status, payment_status, repasse_liberado, delivery_pin, total, pix_payment_id, pix_transaction_id, pix_charge_status"
    : isDiarista
      ? "id, tomador_id, diarista_id, status, valor_total, pix_payment_id, pix_transaction_id, pix_charge_status"
      : (isAdega || isPizza)
        ? "id, tomador_id, prestador_id, status, payment_status, total, mp_payment_id"
        : isBarcos
          ? "id, tomador_id, prestador_id, status, payment_status, valor_bruto, mp_payment_id, delivery_pin"
          : "id, tomador_id, prestador_id, status, payment_status, repasse_liberado, delivery_pin, final_price, estimated_price, pix_payment_id, pix_transaction_id, pix_charge_status";

  const { data: ride, error: rideErr } = await adminClient()
    .from(rideTable)
    .select(selectCols)
    .eq("id", serviceId)
    .maybeSingle();

  if (rideErr) {
    throw new HttpError(
      503,
      "ride_lookup_failed",
      isAmbulante ? "Erro ao consultar pedido." : isDiarista ? "Erro ao consultar agendamento." : "Erro ao consultar corrida.",
    );
  }
  if (!ride) {
    throw new HttpError(
      404,
      isAmbulante ? "order_not_found" : isDiarista ? "booking_not_found" : "ride_not_found",
      isAmbulante ? "Pedido não encontrado." : isDiarista ? "Agendamento não encontrado." : "Corrida não encontrada.",
    );
  }

  const assignedProviderId = isDiarista ? ride.diarista_id : ride.prestador_id;

  // Check caller authorization (tomador, prestador, or legacy email match)
  let authorized = ride.tomador_id === userId || assignedProviderId === userId;
  if (!authorized) {
    const { data: callerAuth } = await adminClient().auth.admin.getUserById(userId);
    const callerEmail = String(callerAuth?.user?.email || "").trim().toLowerCase();
    if (callerEmail) {
      const { data: callerUsuarios } = await adminClient()
        .from("usuarios")
        .select("id, role")
        .ilike("email", callerEmail);
      const ids = (callerUsuarios || []).map((u: any) => u.id);
      const isAdminRole = (callerUsuarios || []).some((u: any) =>
        ["admin", "superadmin", "super_admin"].includes(String(u.role || "").toLowerCase())
      );
      authorized = isAdminRole || ids.includes(ride.tomador_id) || ids.includes(assignedProviderId);
    }
  }
  if (!authorized) {
    throw new HttpError(403, "forbidden", "Você não tem permissão para consultar o pagamento deste serviço.");
  }

  const isRideOrAmbulante = isAmbulante || isRideServiceType(normalizedService);
  if (
    ride.status === "paid" ||
    ((isAdega || isPizza) && ride.payment_status === "paid") ||
    ((isBarcos || isRideOrAmbulante) && (ride.payment_status === "paid" || ride.payment_status === "paid_held"))
  ) {
    const resolvedPaymentStatus = (isBarcos || isRideOrAmbulante)
      ? (ride.payment_status || "paid")
      : "paid";
    const resolvedReleased =
      Boolean(ride.repasse_liberado) ||
      (ride.status === "paid" && resolvedPaymentStatus !== "paid_held");
    return json(
      req,
      {
        success: true,
        status: "approved",
        paid: true,
        payment_status: resolvedPaymentStatus,
        repasse_liberado: resolvedReleased,
        delivery_pin: ride.delivery_pin ?? null,
        ride_status: (isAdega || isPizza || isBarcos || isRideOrAmbulante) ? ride.status : "paid",
      },
      200,
    );
  }

  const paymentId = String(ride.pix_payment_id || ride.mp_payment_id || body.payment_id || "").trim();
  if (!paymentId) {
    return json(req, { success: true, status: ride.pix_charge_status || "pending", paid: false, ride_status: ride.status }, 200);
  }

  const route = await resolvePaymentRoute(assignedProviderId || userId, environment);
  const mpRes = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`, {
    headers: {
      Authorization: `Bearer ${route.authToken}`,
      Accept: "application/json",
    },
  });
  const mpData = await mpRes.json().catch(() => ({}));
  if (!mpRes.ok) {
    throw new HttpError(502, "mp_status_lookup_failed", translateMercadoPagoError(mpData));
  }

  const mpStatus = String(mpData?.status || "pending").toLowerCase();
  const mpDetail = String(mpData?.status_detail || "");

  if (mpStatus === "approved") {
    const nowIso = mpData?.date_approved || new Date().toISOString();
    const txId = String(ride.pix_transaction_id || mpData?.external_reference || "");

    // Strictly promote ONLY the row matching this exact Mercado Pago payment ID
    const { data: promotedRow } = await adminClient()
      .from("pagamentos_split")
      .update({
        status: "approved",
        gateway_status: "approved",
        gateway_status_detail: mpDetail || "accredited",
        updated_at: nowIso,
      })
      .eq("gateway_payment_id", paymentId)
      .eq("status", "pending")
      .select("id")
      .maybeSingle();

    await populateSplitLedgerSafe({
      pagamentoId: promotedRow?.id ? String(promotedRow.id) : null,
      transactionId: txId || null,
    });

    // Cancel any other stale pending attempts for the same ride
    await adminClient()
      .from("pagamentos_split")
      .update({
        status: "cancelled",
        updated_at: nowIso,
      })
      .eq("service_type", normalizedService)
      .eq("service_id", ride.id)
      .eq("status", "pending")
      .neq("gateway_payment_id", paymentId);

    let verifiedDeliveryPin: string | null = ride.delivery_pin ?? null;
    let verifiedPaymentStatus = "paid";
    let verifiedRepasseLiberado = true;
    let verifiedRideStatus = ride.status;

    if (isAmbulante) {
      const ensuredPin =
        ride.delivery_pin && /^\d{4}$/.test(String(ride.delivery_pin))
          ? String(ride.delivery_pin)
          : String(Math.floor(1000 + Math.random() * 9000));
      const alreadyReleased = Boolean(ride.repasse_liberado);
      verifiedDeliveryPin = ensuredPin;
      verifiedPaymentStatus = alreadyReleased ? "paid" : "paid_held";
      verifiedRepasseLiberado = alreadyReleased;
      verifiedRideStatus = alreadyReleased ? "paid" : ride.status;
      await adminClient()
        .from("pedidos")
        .update({
          payment_status: verifiedPaymentStatus,
          repasse_liberado: alreadyReleased,
          delivery_pin: ensuredPin,
          payment_method: "pix",
          pix_charge_status: "approved",
          paid_at: nowIso,
          updated_at: nowIso,
        })
        .eq("id", ride.id);
    } else if (isAdega) {
      await adminClient()
        .from("adega_pedidos")
        .update({
          status: ride.status === "pending" ? "confirmed" : ride.status,
          payment_status: "paid",
          payment_method: "pix",
          mp_payment_id: paymentId,
          updated_at: nowIso,
        })
        .eq("id", ride.id);
    } else if (isPizza) {
      await adminClient()
        .from("pizza_pedidos")
        .update({
          status: ride.status === "pending" ? "confirmed" : ride.status,
          payment_status: "paid",
          payment_method: "pix",
          mp_payment_id: paymentId,
          updated_at: nowIso,
        })
        .eq("id", ride.id);
    } else if (isBarcos) {
      const ensuredPin =
        ride.delivery_pin && /^\d{4}$/.test(String(ride.delivery_pin))
          ? String(ride.delivery_pin)
          : String(Math.floor(1000 + Math.random() * 9000));
      verifiedDeliveryPin = ensuredPin;
      verifiedPaymentStatus = "paid_held";
      verifiedRepasseLiberado = false;
      verifiedRideStatus = ride.status === "pending_payment" ? "confirmed" : ride.status;
      await adminClient()
        .from("barco_reservas")
        .update({
          status: verifiedRideStatus,
          payment_status: "paid_held",
          repasse_liberado: false,
          payment_method: "pix",
          mp_payment_id: paymentId,
          delivery_pin: ensuredPin,
          updated_at: nowIso,
        })
        .eq("id", ride.id);
    } else if (isDiarista) {
      verifiedRideStatus = "paid";
      await adminClient()
        .from("diarista_agendamentos")
        .update({
          status: "paid",
          payment_status: "paid",
          payment_method: "pix",
          pix_charge_status: "approved",
          paid_at: nowIso,
          updated_at: nowIso,
        })
        .eq("id", ride.id);
      await dispatchNfseForDiaristaBookingSafe(ride.id);
    } else {
      const ensuredPin =
        ride.delivery_pin && /^\d{4}$/.test(String(ride.delivery_pin))
          ? String(ride.delivery_pin)
          : String(Math.floor(1000 + Math.random() * 9000));
      const alreadyReleased = Boolean(ride.repasse_liberado);
      verifiedDeliveryPin = ensuredPin;
      verifiedPaymentStatus = alreadyReleased ? "paid" : "paid_held";
      verifiedRepasseLiberado = alreadyReleased;
      verifiedRideStatus = alreadyReleased ? "paid" : ride.status;
      await adminClient()
        .from(rideTable)
        .update({
          payment_status: verifiedPaymentStatus,
          repasse_liberado: alreadyReleased,
          delivery_pin: ensuredPin,
          final_price: Number(ride.final_price ?? ride.estimated_price ?? 0),
          payment_method: "pix",
          pix_charge_status: "approved",
          updated_at: nowIso,
        })
        .eq("id", ride.id);
    }

    await logAuditEvent("pix_status_verified_approved", "approved", {
      service_type: normalizedService,
      service_id: ride.id,
      payment_id: paymentId,
      transaction_id: txId || null,
      verified_by: userId,
    });

    return json(
      req,
      {
        success: true,
        status: "approved",
        status_detail: mpDetail,
        paid: true,
        payment_status: verifiedPaymentStatus,
        repasse_liberado: verifiedRepasseLiberado,
        delivery_pin: verifiedDeliveryPin,
        ride_status: verifiedRideStatus,
      },
      200,
    );
  }

  // Sync non-approved status if changed (e.g. cancelled/expired/rejected)
  if (mpStatus && !isAdega && !isPizza && mpStatus !== ride.pix_charge_status) {
    await adminClient()
      .from(rideTable)
      .update({ pix_charge_status: mpStatus, updated_at: new Date().toISOString() })
      .eq("id", ride.id);
  }

  return json(req, {
    success: true,
    status: mpStatus,
    status_detail: mpDetail,
    paid: false,
    ride_status: ride.status,
  }, 200);
}

/**
 * Simulador Seguro de Aprovação PIX — EXCLUSIVO HOMOLOGAÇÃO + SUPER ADMIN (v1.39.5).
 * Trava Fail-Closed Tripla:
 * 1) NFSE_AMBIENTE === 'homologacao' && paymentEnvironment() === 'sandbox' (em Produção -> HTTP 403 forbidden_in_production)
 * 2) JWT autenticado de Super Admin (validado em public.usuarios / public.profiles)
 * 3) Pedido existente e pendente/aguardando pagamento
 */
async function handleSimulateHmlDeliveryPixApproval(
  req: Request,
  body: Record<string, any>,
  userId: string,
  serviceType: "pizza" | "adega",
): Promise<Response> {
  // TRAVA 1 (Fail-Closed): Exclusivo Homologação (xqujubbqcfqxkfczbidq) — NUNCA Produção (bfqidoduceusbqlnrsol)
  const supabaseUrl = (Deno.env.get("SUPABASE_URL") || "").trim().toLowerCase();
  const nfseAmbiente = (Deno.env.get("NFSE_AMBIENTE") || "").trim().toLowerCase();
  const mpEnv = paymentEnvironment();
  if (
    supabaseUrl.includes("bfqidoduceusbqlnrsol") ||
    !supabaseUrl.includes("xqujubbqcfqxkfczbidq") ||
    nfseAmbiente !== "homologacao" ||
    mpEnv !== "sandbox"
  ) {
    throw new HttpError(
      403,
      "forbidden_in_production",
      "Simulação de aprovação PIX é estritamente proibida fora do ambiente de Homologação.",
    );
  }

  // TRAVA 2: Pedido existente e elegível
  const orderId = assertUuid(body.pedido_id ?? body.order_id ?? body.service_id, "pedido_id");
  const tableName = serviceType === "pizza" ? "pizza_pedidos" : "adega_pedidos";
  const { data: order, error: orderErr } = await adminClient()
    .from(tableName)
    .select("id, tomador_id, prestador_id, subtotal, taxa_entrega, total, status, payment_status, mp_payment_id, delivery_pin")
    .eq("id", orderId)
    .maybeSingle();

  if (orderErr || !order) {
    throw new HttpError(404, "order_not_found", "Pedido não encontrado.");
  }

  // TRAVA 3 (HML): Permite Super Admin OU o próprio cliente autenticado dono do pedido em HML
  const isOrderOwner = String(order.tomador_id || "") === String(userId || "");
  if (!isOrderOwner) {
    const [{ data: uRow }, { data: pRow }] = await Promise.all([
      adminClient().from("usuarios").select("role, email").eq("id", userId).maybeSingle(),
      adminClient().from("profiles").select("role, email").eq("id", userId).maybeSingle(),
    ]);
    const roleU = String(uRow?.role || "").trim().toLowerCase();
    const roleP = String(pRow?.role || "").trim().toLowerCase();
    const email = String(uRow?.email || pRow?.email || "").trim().toLowerCase();
    const isSuperAdmin =
      roleU === "super_admin" ||
      roleP === "super_admin" ||
      email === "fepasantander@gmail.com";

    if (!isSuperAdmin) {
      throw new HttpError(
        403,
        "forbidden_order_owner",
        "Você só pode simular o pagamento PIX do seu próprio pedido em Homologação.",
      );
    }
  }
  if (order.status === "cancelled") {
    throw new HttpError(409, "order_cancelled", "Não é possível aprovar um pedido cancelado.");
  }
  if (order.payment_status === "paid") {
    return json(req, {
      ok: true,
      success: true,
      simulated: true,
      already_paid: true,
      payment_status: "paid",
      status: order.status,
      delivery_pin: order.delivery_pin ?? null,
    }, 200);
  }

  let step = "lookup_existing_split";
  try {
    const nowIso = new Date().toISOString();
    const simPaymentId = String(order.mp_payment_id || `hml_sim_pix_${orderId.slice(0, 8)}_${Date.now()}`);
    const resolvedDeliveryPin =
      (order.delivery_pin && String(order.delivery_pin).trim()) ||
      String(Math.floor(1000 + Math.random() * 9000));

    // Promove pagamentos_split pendente existente ou cria registro aprovado com colunas reais do schema
    const { data: existingSplit } = await adminClient()
      .from("pagamentos_split")
      .select("id, transaction_id, taxa_ubt_pct_aplicada, application_fee_amount")
      .eq("service_type", serviceType)
      .eq("service_id", orderId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    let splitRowId: string | null = existingSplit?.id ? String(existingSplit.id) : null;
    let splitTxId: string | null = existingSplit?.transaction_id ? String(existingSplit.transaction_id) : null;
    let ubtPctApplied = Number(existingSplit?.taxa_ubt_pct_aplicada || 0);
    let ubtFeeApplied = Number(existingSplit?.application_fee_amount || 0);

    if (splitRowId) {
      step = "update_existing_split";
      const { error: updSplitErr } = await adminClient()
        .from("pagamentos_split")
        .update({
          status: "approved",
          payment_method: "pix",
          gateway_payment_id: simPaymentId,
          gateway_status: "approved",
          gateway_status_detail: "hml_simulated_pix_accredited",
          updated_at: nowIso,
        })
        .eq("id", splitRowId);
      if (updSplitErr) {
        throw new HttpError(503, "split_simulation_failed", `Falha ao atualizar split simulado: ${updSplitErr.message}`);
      }
    } else {
      step = "compute_and_insert_split";
      const taxaEntrega = roundMoney(Math.max(0, Number(order.taxa_entrega || 0)));
      const subtotalRaw = roundMoney(Math.max(0, Number(order.subtotal || 0)));
      const totalPedido = roundMoney(Math.max(0, Number(order.total || (subtotalRaw + taxaEntrega))));
      const platformSettings = await fetchPlatformFinancialSettings();
      const { config } = await fetchSplitConfig(platformSettings);
      const split = calculateSplitAmounts(
        totalPedido,
        config,
        0,
        0,
        platformSettings.ubtTotalFeePercent,
        taxaEntrega,
      );
      const txId = `hml-sim-pix-${serviceType}-${orderId.slice(0, 8)}-${Date.now()}`;
      const { data: insertedSplit, error: insSplitErr } = await adminClient()
        .from("pagamentos_split")
        .insert({
          transaction_id: txId,
          idempotency_key: txId,
          service_type: serviceType,
          service_id: orderId,
          tomador_id: order.tomador_id,
          provider_id: order.prestador_id,
          payment_method: "pix",
          payment_route: "platform_fallback",
          environment: "sandbox",
          base_amount: split.base_amount,
          subtotal_produtos: split.subtotal_produtos,
          taxa_entrega: split.taxa_entrega,
          taxa_ubt_pct_aplicada: split.taxa_ubt_pct_aplicada,
          payment_method_fee_pct: 0,
          payment_method_fee_amount: 0,
          card_fee_amount: 0,
          card_fee_percent_applied: 0,
          charged_amount: split.total_amount,
          total_amount: split.total_amount,
          provider_amount: split.prestador_amount,
          ubt_amount: split.ubt_amount,
          entity_amount: split.comunidade_amount,
          prize_worker_amount: split.premio_trabalhador,
          prize_consumer_amount: split.premio_consumidor,
          godparent_tomador_amount: split.padrinho_tomador_amount,
          godparent_prestador_amount: split.padrinho_prestador_amount,
          godparent_amount: split.padrinho_amount,
          application_fee_amount: split.application_fee,
          platform_collected_amount: split.total_amount,
          provider_payout_status: "pending",
          provider_payout_amount: split.prestador_amount,
          refunded_amount: 0,
          gateway_payment_id: simPaymentId,
          gateway_status: "approved",
          gateway_status_detail: "hml_simulated_pix_accredited",
          status: "approved",
          updated_at: nowIso,
        })
        .select("id, transaction_id")
        .maybeSingle();

      if (insSplitErr) {
        throw new HttpError(503, "split_simulation_failed", `Falha ao registrar split simulado: ${insSplitErr.message}`);
      }
      splitRowId = insertedSplit?.id ? String(insertedSplit.id) : null;
      splitTxId = insertedSplit?.transaction_id ? String(insertedSplit.transaction_id) : txId;
      ubtPctApplied = split.taxa_ubt_pct_aplicada;
      ubtFeeApplied = split.application_fee;
    }

    step = "populate_split_ledger";
    await populateSplitLedgerSafe({
      pagamentoId: splitRowId,
      transactionId: splitTxId,
    });

    step = "update_order_paid";
    const nextStatus = order.status === "pending" ? "confirmed" : order.status;
    const { error: updOrderErr } = await adminClient()
      .from(tableName)
      .update({
        payment_status: "paid",
        payment_method: "pix",
        status: nextStatus,
        mp_payment_id: simPaymentId,
        delivery_pin: resolvedDeliveryPin,
        ...(ubtPctApplied > 0 ? { taxa_ubt_pct_aplicada: ubtPctApplied } : {}),
        ...(ubtFeeApplied > 0 ? { taxa_ubt_valor: ubtFeeApplied } : {}),
        updated_at: nowIso,
      })
      .eq("id", orderId);

    if (updOrderErr) {
      throw new HttpError(503, "order_update_failed", `Falha ao atualizar status pago do pedido: ${updOrderErr.message}`);
    }

    step = "log_audit";
    await logAuditEvent("hml_simulated_pix_approval", "approved", {
      service_type: serviceType,
      service_id: orderId,
      payment_id: simPaymentId,
      simulated_by: userId,
      nfse_ambiente: nfseAmbiente,
    });

    return json(req, {
      ok: true,
      success: true,
      simulated: true,
      environment: "homologacao",
      payment_status: "paid",
      status: nextStatus,
      payment_id: simPaymentId,
      delivery_pin: resolvedDeliveryPin,
    }, 200);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    const safeDetail = err instanceof Error ? err.message : String(err);
    console.error(`[payment-gateway] hml_sim_delivery failed at step=${step}:`, safeDetail);
    throw new HttpError(
      500,
      "hml_sim_pix_internal_error",
      `Erro na simulação PIX (HML · ${step}): ${safeDetail}`,
      { error_step: step, detail: safeDetail },
    );
  }
}

async function dispatchNfseForDiaristaBookingSafe(agendamentoId: string): Promise<void> {
  const supabaseUrl = (Deno.env.get("SUPABASE_URL") || "").trim();
  const serviceRoleKey = (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim();
  if (!supabaseUrl || !serviceRoleKey || !agendamentoId) return;
  try {
    await fetch(`${supabaseUrl}/functions/v1/nfse-order-dispatch`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${serviceRoleKey}`,
        apikey: serviceRoleKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        categoria: "diaristas",
        pedido_id: agendamentoId,
      }),
    });
  } catch (err) {
    console.warn("[payment-gateway] non-blocking nfse-order-dispatch (diarista) failed:", err);
  }
}

/**
 * Simulador Seguro de Aprovação PIX para Diaristas — EXCLUSIVO HOMOLOGAÇÃO + SUPER ADMIN (v1.42.0).
 * Trava Fail-Closed Tripla:
 * 1) NFSE_AMBIENTE === 'homologacao' && paymentEnvironment() === 'sandbox' (em Produção -> HTTP 403 forbidden_in_production)
 * 2) JWT autenticado de Super Admin (validado em public.usuarios / public.profiles)
 * 3) Agendamento existente, não cancelado e pronto para pagamento (status === 'completed' ou já 'paid')
 */
async function handleSimulateHmlDiaristaPixApproval(
  req: Request,
  body: Record<string, any>,
  userId: string,
): Promise<Response> {
  // TRAVA 1 (Fail-Closed): Exclusivo Homologação (xqujubbqcfqxkfczbidq) — NUNCA Produção (bfqidoduceusbqlnrsol)
  const supabaseUrl = (Deno.env.get("SUPABASE_URL") || "").trim().toLowerCase();
  const nfseAmbiente = (Deno.env.get("NFSE_AMBIENTE") || "").trim().toLowerCase();
  const mpEnv = paymentEnvironment();
  if (
    supabaseUrl.includes("bfqidoduceusbqlnrsol") ||
    !supabaseUrl.includes("xqujubbqcfqxkfczbidq") ||
    nfseAmbiente !== "homologacao" ||
    mpEnv !== "sandbox"
  ) {
    throw new HttpError(
      403,
      "forbidden_in_production",
      "Simulação de aprovação PIX é estritamente proibida fora do ambiente de Homologação.",
    );
  }

  // TRAVA 2: Agendamento existente e elegível
  const agendamentoId = assertUuid(
    body.agendamento_id ?? body.pedido_id ?? body.order_id ?? body.service_id,
    "agendamento_id",
  );
  const { data: booking, error: bookingErr } = await adminClient()
    .from("diarista_agendamentos")
    .select("id, tomador_id, diarista_id, valor_base, valor_materiais, taxa_produtos, valor_total, status, payment_status, pix_payment_id, checkin_pin")
    .eq("id", agendamentoId)
    .maybeSingle();

  if (bookingErr || !booking) {
    throw new HttpError(404, "booking_not_found", "Agendamento de diarista não encontrado.");
  }

  // TRAVA 3 (HML): Permite Super Admin OU o próprio cliente autenticado dono do agendamento em HML
  const isBookingOwner = String(booking.tomador_id || "") === String(userId || "");
  if (!isBookingOwner) {
    const [{ data: uRow }, { data: pRow }] = await Promise.all([
      adminClient().from("usuarios").select("role, email").eq("id", userId).maybeSingle(),
      adminClient().from("profiles").select("role, email").eq("id", userId).maybeSingle(),
    ]);
    const roleU = String(uRow?.role || "").trim().toLowerCase();
    const roleP = String(pRow?.role || "").trim().toLowerCase();
    const email = String(uRow?.email || pRow?.email || "").trim().toLowerCase();
    const isSuperAdmin =
      roleU === "super_admin" ||
      roleP === "super_admin" ||
      email === "fepasantander@gmail.com";

    if (!isSuperAdmin) {
      throw new HttpError(
        403,
        "forbidden_order_owner",
        "Você só pode simular o pagamento PIX do seu próprio agendamento em Homologação.",
      );
    }
  }
  if (["cancelled", "cancelled_tomador", "cancelled_diarista", "refunded"].includes(String(booking.status || "").toLowerCase())) {
    throw new HttpError(409, "booking_cancelled", "Não é possível aprovar um agendamento cancelado ou estornado.");
  }
  if (
    booking.status === "paid" ||
    booking.payment_status === "paid" ||
    booking.payment_status === "paid_held"
  ) {
    if (booking.payment_status === "paid") {
      await dispatchNfseForDiaristaBookingSafe(agendamentoId);
    }
    return json(req, {
      ok: true,
      success: true,
      simulated: true,
      already_paid: true,
      payment_status: booking.payment_status || "paid_held",
      status: booking.status,
      repasse_liberado: booking.payment_status === "paid",
      checkin_pin: booking.checkin_pin ?? null,
    }, 200);
  }
  const currentStLower = String(booking.status || "").toLowerCase();
  if (!["pending_confirm", "confirmed", "in_progress", "completed"].includes(currentStLower)) {
    throw new HttpError(
      409,
      "booking_not_ready_for_payment",
      "Este agendamento de diarista não está elegível para simulação de pagamento PIX.",
    );
  }
  const isLegacyPostServiceSim = currentStLower === "completed";
  const ensuredSimPin =
    booking.checkin_pin && /^\d{4}$/.test(String(booking.checkin_pin))
      ? String(booking.checkin_pin)
      : String(Math.floor(1000 + Math.random() * 9000));

  const nowIso = new Date().toISOString();
  const simPaymentId = String(booking.pix_payment_id || `hml_sim_pix_diarista_${agendamentoId.slice(0, 8)}_${Date.now()}`);

  const { data: existingSplit } = await adminClient()
    .from("pagamentos_split")
    .select("id, transaction_id, taxa_ubt_pct_aplicada, application_fee_amount")
    .eq("service_type", "diarista")
    .eq("service_id", agendamentoId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  let splitRowId: string | null = existingSplit?.id ? String(existingSplit.id) : null;
  let splitTxId: string | null = existingSplit?.transaction_id ? String(existingSplit.transaction_id) : null;
  let ubtPctApplied = Number(existingSplit?.taxa_ubt_pct_aplicada || 0);
  let ubtFeeApplied = Number(existingSplit?.application_fee_amount || 0);

  if (splitRowId) {
    await adminClient()
      .from("pagamentos_split")
      .update({
        status: "approved",
        payment_method: "pix",
        gateway_payment_id: simPaymentId,
        gateway_status: "approved",
        gateway_status_detail: "hml_simulated_pix_accredited",
        updated_at: nowIso,
      })
      .eq("id", splitRowId);
  } else {
    const valorTotal = roundMoney(Math.max(0, Number(booking.valor_total || 0)));
    const platformSettings = await fetchPlatformFinancialSettings();
    const { config } = await fetchSplitConfig(platformSettings);
    const split = calculateSplitAmounts(
      valorTotal,
      config,
      0,
      0,
      platformSettings.ubtTotalFeePercent,
      0,
    );
    const txId = `hml-sim-pix-diarista-${agendamentoId.slice(0, 8)}-${Date.now()}`;
    const { data: insertedSplit, error: insErr } = await adminClient()
      .from("pagamentos_split")
      .insert({
        transaction_id: txId,
        idempotency_key: txId,
        service_type: "diarista",
        service_id: agendamentoId,
        tomador_id: booking.tomador_id,
        provider_id: booking.diarista_id,
        payment_method: "pix",
        payment_route: "platform_fallback",
        environment: "sandbox",
        base_amount: split.base_amount,
        subtotal_produtos: split.subtotal_produtos,
        taxa_entrega: 0,
        taxa_ubt_pct_aplicada: split.taxa_ubt_pct_aplicada,
        card_fee_amount: 0,
        card_fee_percent_applied: 0,
        payment_method_fee_pct: 0,
        payment_method_fee_amount: 0,
        charged_amount: split.total_amount,
        total_amount: split.total_amount,
        provider_amount: split.prestador_amount,
        ubt_amount: split.ubt_amount,
        entity_amount: split.comunidade_amount,
        prize_worker_amount: split.premio_trabalhador,
        prize_consumer_amount: split.premio_consumidor,
        godparent_tomador_amount: split.padrinho_tomador_amount,
        godparent_prestador_amount: split.padrinho_prestador_amount,
        godparent_amount: split.padrinho_amount,
        application_fee_amount: split.application_fee,
        platform_collected_amount: split.total_amount,
        provider_payout_status: "pending",
        provider_payout_amount: split.prestador_amount,
        refunded_amount: 0,
        gateway_payment_id: simPaymentId,
        gateway_status: "approved",
        gateway_status_detail: "hml_simulated_pix_accredited",
        status: "approved",
        updated_at: nowIso,
      })
      .select("id, transaction_id")
      .maybeSingle();

    if (insErr) {
      throw new HttpError(503, "split_simulation_failed", `Falha ao registrar split simulado: ${insErr.message}`);
    }
    splitRowId = insertedSplit?.id ? String(insertedSplit.id) : null;
    splitTxId = insertedSplit?.transaction_id ? String(insertedSplit.transaction_id) : txId;
    ubtPctApplied = split.taxa_ubt_pct_aplicada;
    ubtFeeApplied = split.application_fee;
  }

  await populateSplitLedgerSafe({
    pagamentoId: splitRowId,
    transactionId: splitTxId,
  });

  await adminClient()
    .from("diarista_agendamentos")
    .update({
      payment_status: isLegacyPostServiceSim ? "paid" : "paid_held",
      repasse_liberado: isLegacyPostServiceSim,
      ...(isLegacyPostServiceSim ? { repasse_liberado_em: nowIso, status: "paid" } : {}),
      checkin_pin: ensuredSimPin,
      payment_method: "pix",
      pix_payment_id: simPaymentId,
      pix_charge_status: "approved",
      paid_at: nowIso,
      ...(ubtPctApplied > 0 ? { taxa_ubt_pct_aplicada: ubtPctApplied } : {}),
      ...(ubtFeeApplied > 0 ? { taxa_ubt_valor: ubtFeeApplied } : {}),
      updated_at: nowIso,
    })
    .eq("id", agendamentoId);

  if (isLegacyPostServiceSim) {
    await dispatchNfseForDiaristaBookingSafe(agendamentoId);
  }

  await logAuditEvent("hml_simulated_pix_approval", "approved", {
    service_type: "diarista",
    service_id: agendamentoId,
    payment_id: simPaymentId,
    simulated_by: userId,
    nfse_ambiente: nfseAmbiente,
    escrow_held: !isLegacyPostServiceSim,
  });

  return json(req, {
    ok: true,
    success: true,
    simulated: true,
    environment: "homologacao",
    payment_status: isLegacyPostServiceSim ? "paid" : "paid_held",
    status: isLegacyPostServiceSim ? "paid" : booking.status,
    repasse_liberado: isLegacyPostServiceSim,
    payment_id: simPaymentId,
    checkin_pin: ensuredSimPin,
  }, 200);
}

/**
 * Simulador Seguro de Aprovação PIX para Barcos — EXCLUSIVO HOMOLOGAÇÃO (v1.54.1).
 * Trava Fail-Closed contra Produção (bfqidoduceusbqlnrsol -> HTTP 403 forbidden_in_production).
 */
async function handleSimulateHmlBarcoPixApproval(
  req: Request,
  body: Record<string, any>,
  userId: string,
): Promise<Response> {
  const supabaseUrl = (Deno.env.get("SUPABASE_URL") || "").trim().toLowerCase();
  const nfseAmbiente = (Deno.env.get("NFSE_AMBIENTE") || "").trim().toLowerCase();
  const mpEnv = paymentEnvironment();
  if (
    supabaseUrl.includes("bfqidoduceusbqlnrsol") ||
    !supabaseUrl.includes("xqujubbqcfqxkfczbidq") ||
    nfseAmbiente !== "homologacao" ||
    mpEnv !== "sandbox"
  ) {
    throw new HttpError(
      403,
      "forbidden_in_production",
      "Simulação de aprovação PIX de Barcos é estritamente proibida fora de Homologação.",
    );
  }

  const reservaId = assertUuid(
    body.reserva_id ?? body.pedido_id ?? body.order_id ?? body.service_id,
    "reserva_id",
  );
  const { data: booking, error: bookingErr } = await adminClient()
    .from("barco_reservas")
    .select("id, tomador_id, prestador_id, valor_bruto, status, payment_status, mp_payment_id, delivery_pin")
    .eq("id", reservaId)
    .maybeSingle();

  if (bookingErr || !booking) {
    throw new HttpError(404, "booking_not_found", "Reserva de Barcos não encontrada.");
  }

  const isBookingOwner = String(booking.tomador_id || "") === String(userId || "");
  if (!isBookingOwner) {
    const [{ data: uRow }, { data: pRow }] = await Promise.all([
      adminClient().from("usuarios").select("role, email").eq("id", userId).maybeSingle(),
      adminClient().from("profiles").select("role, email").eq("id", userId).maybeSingle(),
    ]);
    const roleU = String(uRow?.role || "").trim().toLowerCase();
    const roleP = String(pRow?.role || "").trim().toLowerCase();
    const email = String(uRow?.email || pRow?.email || "").trim().toLowerCase();
    const isSuperAdmin =
      roleU === "super_admin" ||
      roleP === "super_admin" ||
      email === "fepasantander@gmail.com";
    if (!isSuperAdmin) {
      throw new HttpError(
        403,
        "forbidden_order_owner",
        "Você só pode simular o pagamento PIX da sua própria reserva em Homologação.",
      );
    }
  }

  if (String(booking.status || "").toLowerCase() === "cancelled") {
    throw new HttpError(409, "booking_cancelled", "Não é possível aprovar uma reserva cancelada.");
  }

  const ensuredPin =
    booking.delivery_pin && /^\d{4}$/.test(String(booking.delivery_pin))
      ? String(booking.delivery_pin)
      : String(Math.floor(1000 + Math.random() * 9000));

  if (booking.payment_status === "paid" || booking.payment_status === "paid_held") {
    return json(req, {
      ok: true,
      success: true,
      simulated: true,
      already_paid: true,
      payment_status: booking.payment_status,
      repasse_liberado: booking.payment_status === "paid",
      status: booking.status,
      delivery_pin: ensuredPin,
    }, 200);
  }

  const nowIso = new Date().toISOString();
  const simPaymentId = String(booking.mp_payment_id || `hml_sim_pix_barco_${reservaId.slice(0, 8)}_${Date.now()}`);
  const valorBruto = roundMoney(Math.max(0, Number(booking.valor_bruto || 0)));
  const platformSettings = await fetchPlatformFinancialSettings();
  const { config } = await fetchSplitConfig(platformSettings);
  const split = calculateSplitAmounts(
    valorBruto,
    config,
    0,
    0,
    platformSettings.ubtTotalFeePercent,
    0,
  );

  const { data: existingSplit } = await adminClient()
    .from("pagamentos_split")
    .select("id, transaction_id")
    .in("service_type", ["barcos", "barco"])
    .eq("service_id", reservaId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  let splitRowId: string | null = existingSplit?.id ? String(existingSplit.id) : null;
  let splitTxId: string | null = existingSplit?.transaction_id ? String(existingSplit.transaction_id) : null;

  if (splitRowId) {
    await adminClient()
      .from("pagamentos_split")
      .update({
        status: "approved",
        payment_method: "pix",
        gateway_payment_id: simPaymentId,
        gateway_status: "approved",
        gateway_status_detail: "hml_simulated_pix_accredited",
        updated_at: nowIso,
      })
      .eq("id", splitRowId);
  } else {
    const txId = `hml-sim-pix-barco-${reservaId.slice(0, 8)}-${Date.now()}`;
    const { data: insertedSplit, error: insErr } = await adminClient()
      .from("pagamentos_split")
      .insert({
        transaction_id: txId,
        idempotency_key: txId,
        service_type: "barcos",
        service_id: reservaId,
        tomador_id: booking.tomador_id,
        provider_id: booking.prestador_id,
        payment_method: "pix",
        payment_route: "platform_fallback",
        environment: "sandbox",
        base_amount: split.base_amount,
        subtotal_produtos: split.subtotal_produtos,
        taxa_entrega: 0,
        taxa_ubt_pct_aplicada: split.taxa_ubt_pct_aplicada,
        card_fee_amount: 0,
        card_fee_percent_applied: 0,
        payment_method_fee_pct: 0,
        payment_method_fee_amount: 0,
        charged_amount: split.total_amount,
        total_amount: split.total_amount,
        provider_amount: split.prestador_amount,
        ubt_amount: split.ubt_amount,
        entity_amount: split.comunidade_amount,
        prize_worker_amount: split.premio_trabalhador,
        prize_consumer_amount: split.premio_consumidor,
        godparent_tomador_amount: split.padrinho_tomador_amount,
        godparent_prestador_amount: split.padrinho_prestador_amount,
        godparent_amount: split.padrinho_amount,
        application_fee_amount: split.application_fee,
        platform_collected_amount: split.total_amount,
        provider_payout_status: "pending",
        provider_payout_amount: split.prestador_amount,
        refunded_amount: 0,
        gateway_payment_id: simPaymentId,
        gateway_status: "approved",
        gateway_status_detail: "hml_simulated_pix_accredited",
        status: "approved",
        updated_at: nowIso,
      })
      .select("id, transaction_id")
      .maybeSingle();

    if (insErr) {
      throw new HttpError(503, "split_simulation_failed", `Falha ao registrar split simulado de Barcos: ${insErr.message}`);
    }
    splitRowId = insertedSplit?.id ? String(insertedSplit.id) : null;
    splitTxId = insertedSplit?.transaction_id ? String(insertedSplit.transaction_id) : txId;
  }

  await populateSplitLedgerSafe({
    pagamentoId: splitRowId,
    transactionId: splitTxId,
  });

  const nextStatus = booking.status === "pending_payment" ? "confirmed" : booking.status;
  await adminClient()
    .from("barco_reservas")
    .update({
      status: nextStatus,
      payment_status: "paid_held",
      repasse_liberado: false,
      payment_method: "pix",
      mp_payment_id: simPaymentId,
      delivery_pin: ensuredPin,
      taxa_ubt_pct_aplicada: split.taxa_ubt_pct_aplicada,
      taxa_ubt_valor: split.application_fee,
      valor_liquido_prestador: split.prestador_amount,
      updated_at: nowIso,
    })
    .eq("id", reservaId);

  await logAuditEvent("hml_simulated_pix_approval", "approved", {
    service_type: "barcos",
    service_id: reservaId,
    payment_id: simPaymentId,
    simulated_by: userId,
    nfse_ambiente: nfseAmbiente,
  });

  return json(req, {
    ok: true,
    success: true,
    simulated: true,
    environment: "homologacao",
    payment_status: "paid_held",
    repasse_liberado: false,
    status: nextStatus,
    payment_id: simPaymentId,
    delivery_pin: ensuredPin,
    taxa_ubt_pct_aplicada: split.taxa_ubt_pct_aplicada,
    taxa_ubt_valor: split.application_fee,
    valor_liquido_prestador: split.prestador_amount,
  }, 200);
}

/**
 * Simulador Seguro de Aprovação PIX em Escrow (paid_held + PIN) — EXCLUSIVO HOMOLOGAÇÃO.
 * Suporta mototaxi, carro e ambulante; bloqueado fail-closed (HTTP 403) em Produção.
 */
async function handleSimulateHmlEscrowPixApproval(
  req: Request,
  body: Record<string, any>,
  userId: string,
  targetService: "mototaxi" | "carro" | "ambulante",
): Promise<Response> {
  const supabaseUrl = (Deno.env.get("SUPABASE_URL") || "").trim().toLowerCase();
  const nfseAmbiente = (Deno.env.get("NFSE_AMBIENTE") || "").trim().toLowerCase();
  const mpEnv = paymentEnvironment();
  if (
    supabaseUrl.includes("bfqidoduceusbqlnrsol") ||
    !supabaseUrl.includes("xqujubbqcfqxkfczbidq") ||
    nfseAmbiente !== "homologacao" ||
    mpEnv !== "sandbox"
  ) {
    throw new HttpError(
      403,
      "forbidden_in_production",
      "Simulação de aprovação PIX é estritamente proibida fora de Homologação.",
    );
  }

  const serviceId = assertUuid(
    body.service_id ?? body.ride_id ?? body.pedido_id ?? body.order_id,
    "service_id",
  );
  const tableName =
    targetService === "ambulante"
      ? "pedidos"
      : targetService === "carro"
        ? "carro_corridas"
        : "mototaxi_corridas";
  const selectCols =
    targetService === "ambulante"
      ? "id, tomador_id, prestador_id, total, subtotal, delivery_fee, status, payment_status, repasse_liberado, delivery_pin, pix_payment_id"
      : "id, tomador_id, prestador_id, final_price, estimated_price, status, payment_status, repasse_liberado, delivery_pin, pix_payment_id";

  const { data: row, error: rowErr } = await adminClient()
    .from(tableName)
    .select(selectCols)
    .eq("id", serviceId)
    .maybeSingle();

  if (rowErr || !row) {
    throw new HttpError(404, "service_not_found", "Corrida/pedido não encontrado.");
  }

  const isParticipant =
    String(row.tomador_id || "") === String(userId || "") ||
    String(row.prestador_id || "") === String(userId || "");
  if (!isParticipant) {
    const [{ data: uRow }, { data: pRow }] = await Promise.all([
      adminClient().from("usuarios").select("role, email").eq("id", userId).maybeSingle(),
      adminClient().from("profiles").select("role, email").eq("id", userId).maybeSingle(),
    ]);
    const roleU = String(uRow?.role || "").trim().toLowerCase();
    const roleP = String(pRow?.role || "").trim().toLowerCase();
    const email = String(uRow?.email || pRow?.email || "").trim().toLowerCase();
    const isSuperAdmin =
      roleU === "super_admin" ||
      roleP === "super_admin" ||
      email === "fepasantander@gmail.com";
    if (!isSuperAdmin) {
      throw new HttpError(
        403,
        "forbidden_order_owner",
        "Você só pode simular o pagamento PIX de serviços da sua conta em Homologação.",
      );
    }
  }

  if (String(row.status || "").toLowerCase() === "cancelled") {
    throw new HttpError(409, "service_cancelled", "Não é possível aprovar um serviço cancelado.");
  }

  const ensuredPin =
    row.delivery_pin && /^\d{4}$/.test(String(row.delivery_pin))
      ? String(row.delivery_pin)
      : String(Math.floor(1000 + Math.random() * 9000));

  if (row.payment_status === "paid" || row.payment_status === "paid_held" || row.status === "paid") {
    return json(req, {
      ok: true,
      success: true,
      simulated: true,
      already_paid: true,
      payment_status: row.payment_status || "paid",
      repasse_liberado: Boolean(row.repasse_liberado || row.status === "paid"),
      status: row.status,
      delivery_pin: ensuredPin,
    }, 200);
  }

  const nowIso = new Date().toISOString();
  const simPaymentId = String(row.pix_payment_id || `hml_sim_pix_${targetService}_${serviceId.slice(0, 8)}_${Date.now()}`);
  const valorBruto = roundMoney(
    Math.max(
      0,
      Number(
        targetService === "ambulante"
          ? (row.total ?? 0)
          : (row.final_price ?? row.estimated_price ?? 0),
      ),
    ),
  );
  const platformSettings = await fetchPlatformFinancialSettings();
  const { config } = await fetchSplitConfig(platformSettings);
  const split = calculateSplitAmounts(
    valorBruto,
    config,
    0,
    0,
    platformSettings.ubtTotalFeePercent,
    0,
  );

  const { data: existingSplit } = await adminClient()
    .from("pagamentos_split")
    .select("id, transaction_id")
    .eq("service_type", targetService)
    .eq("service_id", serviceId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  let splitRowId: string | null = existingSplit?.id ? String(existingSplit.id) : null;
  let splitTxId: string | null = existingSplit?.transaction_id ? String(existingSplit.transaction_id) : null;

  if (splitRowId) {
    await adminClient()
      .from("pagamentos_split")
      .update({
        status: "approved",
        payment_method: "pix",
        gateway_payment_id: simPaymentId,
        gateway_status: "approved",
        gateway_status_detail: "hml_simulated_pix_accredited",
        provider_payout_status: "pending",
        updated_at: nowIso,
      })
      .eq("id", splitRowId);
  } else {
    const txId = `hml-sim-pix-${targetService}-${serviceId.slice(0, 8)}-${Date.now()}`;
    const { data: insertedSplit, error: insErr } = await adminClient()
      .from("pagamentos_split")
      .insert({
        transaction_id: txId,
        idempotency_key: txId,
        service_type: targetService,
        service_id: serviceId,
        tomador_id: row.tomador_id,
        provider_id: row.prestador_id,
        payment_method: "pix",
        payment_route: "platform_fallback",
        environment: "sandbox",
        base_amount: split.base_amount,
        subtotal_produtos: split.subtotal_produtos,
        taxa_entrega: targetService === "ambulante" ? Number(row.delivery_fee || 0) : 0,
        taxa_ubt_pct_aplicada: split.taxa_ubt_pct_aplicada,
        card_fee_amount: 0,
        card_fee_percent_applied: 0,
        payment_method_fee_pct: 0,
        payment_method_fee_amount: 0,
        charged_amount: split.total_amount,
        total_amount: split.total_amount,
        provider_amount: split.prestador_amount,
        ubt_amount: split.ubt_amount,
        entity_amount: split.comunidade_amount,
        prize_worker_amount: split.premio_trabalhador,
        prize_consumer_amount: split.premio_consumidor,
        godparent_tomador_amount: split.padrinho_tomador_amount,
        godparent_prestador_amount: split.padrinho_prestador_amount,
        godparent_amount: split.padrinho_amount,
        application_fee_amount: split.application_fee,
        platform_collected_amount: split.total_amount,
        provider_payout_status: "pending",
        provider_payout_amount: split.prestador_amount,
        refunded_amount: 0,
        gateway_payment_id: simPaymentId,
        gateway_status: "approved",
        gateway_status_detail: "hml_simulated_pix_accredited",
        status: "approved",
        updated_at: nowIso,
      })
      .select("id, transaction_id")
      .maybeSingle();

    if (insErr) {
      throw new HttpError(503, "split_simulation_failed", `Falha ao registrar split simulado: ${insErr.message}`);
    }
    splitRowId = insertedSplit?.id ? String(insertedSplit.id) : null;
    splitTxId = insertedSplit?.transaction_id ? String(insertedSplit.transaction_id) : txId;
  }

  await populateSplitLedgerSafe({
    pagamentoId: splitRowId,
    transactionId: splitTxId,
  });

  const updatePayload: Record<string, unknown> = {
    payment_status: "paid_held",
    repasse_liberado: false,
    payment_method: "pix",
    pix_payment_id: simPaymentId,
    pix_charge_status: "approved",
    delivery_pin: ensuredPin,
    updated_at: nowIso,
  };
  if (targetService === "ambulante") {
    updatePayload.paid_at = nowIso;
  } else {
    updatePayload.final_price = valorBruto;
  }

  await adminClient()
    .from(tableName)
    .update(updatePayload)
    .eq("id", serviceId);

  await logAuditEvent("hml_simulated_pix_approval", "approved", {
    service_type: targetService,
    service_id: serviceId,
    payment_id: simPaymentId,
    simulated_by: userId,
    nfse_ambiente: nfseAmbiente,
  });

  return json(req, {
    ok: true,
    success: true,
    simulated: true,
    environment: "homologacao",
    payment_status: "paid_held",
    repasse_liberado: false,
    status: row.status,
    payment_id: simPaymentId,
    delivery_pin: ensuredPin,
  }, 200);
}

async function handleSimulateHmlPetPixApproval(
  req: Request,
  body: Record<string, any>,
  userId: string,
): Promise<Response> {
  if (!isStrictHomologacaoProject()) {
    throw new HttpError(
      403,
      "forbidden_in_production",
      "Simulação de aprovação PIX de Pets é estritamente proibida fora de Homologação.",
    );
  }

  const rawType = String(body.service_type ?? body.serviceType ?? "pet_servico").trim().toLowerCase();
  const targetService: "pet_pedido" | "pet_servico" =
    rawType === "pet_pedido" || rawType === "pet_pedidos" ? "pet_pedido" : "pet_servico";
  const targetTable = targetService === "pet_pedido" ? "pet_pedidos" : "pet_agendamentos";
  const targetId = assertUuid(
    body.service_id ?? body.serviceId ?? body.pedido_id ?? body.agendamento_id ?? body.order_id,
    "service_id",
  );

  const selectCols = targetService === "pet_pedido"
    ? "id, tomador_id, prestador_id, subtotal_produtos, taxa_entrega, valor_total, status, payment_status, checkin_pin"
    : "id, tomador_id, prestador_id, prestador_pet_id, subcategoria, valor_total, status, payment_status, checkin_pin";

  const { data: row, error: rowErr } = await adminClient()
    .from(targetTable)
    .select(selectCols)
    .eq("id", targetId)
    .maybeSingle();

  if (rowErr || !row) {
    throw new HttpError(404, "pet_record_not_found", "Registro Pet não encontrado para simulação HML.");
  }

  // Regra Opção 2: mesmo em simulação HML, agendamento veterinário exige CRMV aprovado
  if (targetService === "pet_servico" && String((row as any).subcategoria || "").toLowerCase() === "veterinario") {
    const { data: vetProv } = await adminClient()
      .from("prestador_pet")
      .select("id, crmv_status")
      .eq("id", (row as any).prestador_pet_id)
      .maybeSingle();
    if (!vetProv || vetProv.crmv_status !== "approved") {
      throw new HttpError(403, "crmv_not_approved", "CRMV veterinário não aprovado pela UBT.");
    }
  }

  const isOwner = String(row.tomador_id || "") === String(userId || "");
  if (!isOwner) {
    const { data: uRow } = await adminClient().from("usuarios").select("role, email").eq("id", userId).maybeSingle();
    const roleU = String(uRow?.role || "").trim().toLowerCase();
    const email = String(uRow?.email || "").trim().toLowerCase();
    if (roleU !== "super_admin" && email !== "fepasantander@gmail.com") {
      throw new HttpError(403, "forbidden_order_owner", "Você só pode simular seu próprio pagamento Pet em Homologação.");
    }
  }

  const ensuredPin =
    row.checkin_pin && /^\d{4}$/.test(String(row.checkin_pin))
      ? String(row.checkin_pin)
      : String(Math.floor(1000 + Math.random() * 9000));

  if (row.payment_status === "paid" || row.payment_status === "paid_held") {
    return json(req, {
      ok: true,
      success: true,
      simulated: true,
      already_paid: true,
      payment_status: row.payment_status,
      repasse_liberado: row.payment_status === "paid",
      status: row.status,
      delivery_pin: ensuredPin,
    }, 200);
  }

  const nowIso = new Date().toISOString();
  const simPaymentId = `hml_sim_pix_${targetService}_${targetId.slice(0, 8)}_${Date.now()}`;
  const valorTotal = roundMoney(Math.max(0, Number(row.valor_total || 0)));
  const taxaEntrega = targetService === "pet_pedido"
    ? roundMoney(Math.max(0, Number((row as any).taxa_entrega || 0)))
    : 0;
  const platformSettings = await fetchPlatformFinancialSettings();
  const { config } = await fetchSplitConfig(platformSettings);
  const split = calculateSplitAmounts(
    valorTotal,
    config,
    0,
    0,
    platformSettings.ubtTotalFeePercent,
    taxaEntrega,
  );

  const txId = `hml_sim_${targetService}_${targetId.slice(0, 8)}_${Date.now()}`;
  const { data: insertedSplit } = await adminClient()
    .from("pagamentos_split")
    .insert({
      transaction_id: txId,
      idempotency_key: `hml-sim:${targetService}:${targetId}`,
      service_type: targetService,
      service_id: targetId,
      tomador_id: row.tomador_id,
      provider_id: row.prestador_id,
      total_amount: valorTotal,
      base_amount: valorTotal,
      charged_amount: valorTotal,
      subtotal_produtos: split.subtotal_produtos,
      taxa_entrega: split.taxa_entrega,
      taxa_ubt_pct_aplicada: split.taxa_ubt_pct_aplicada,
      provider_amount: split.prestador_amount,
      provider_payout_amount: split.prestador_amount,
      ubt_amount: split.ubt_amount,
      application_fee_amount: split.application_fee,
      entity_amount: split.entidade_amount,
      prize_worker_amount: split.premio_trabalhador_amount,
      prize_consumer_amount: split.premio_consumidor_amount,
      godparent_tomador_amount: split.padrinho_tomador_amount,
      godparent_prestador_amount: split.padrinho_prestador_amount,
      payment_method: "pix",
      payment_route: "platform_fallback",
      environment: "sandbox",
      status: "approved",
      gateway_payment_id: simPaymentId,
      gateway_status: "approved",
      provider_payout_status: "pending",
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select("id")
    .maybeSingle();

  if (insertedSplit?.id) {
    await adminClient().rpc("populate_split_ledger_for_payment", { p_pagamento_id: insertedSplit.id });
  }

  await adminClient()
    .from(targetTable)
    .update({
      status: targetService === "pet_pedido" ? "confirmado" : "confirmed",
      payment_status: "paid_held",
      repasse_liberado: false,
      paid_at: nowIso,
      checkin_pin: ensuredPin,
      taxa_ubt_pct_aplicada: split.taxa_ubt_pct_aplicada,
      taxa_ubt_valor: split.application_fee,
      updated_at: nowIso,
    })
    .eq("id", targetId);

  return json(req, {
    ok: true,
    success: true,
    simulated: true,
    environment: "homologacao",
    service_type: targetService,
    payment_status: "paid_held",
    repasse_liberado: false,
    status: targetService === "pet_pedido" ? "confirmado" : "confirmed",
    payment_id: simPaymentId,
    delivery_pin: ensuredPin,
  }, 200);
}

serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(req) });
  }
  if (req.method !== "POST") return json(req, { success: false, error: "method_not_allowed" }, 405);

  let requestAuditContext: Record<string, unknown> = {};
  try {
    const userId = await authenticatedUserId(req);
    const body = await req.json().catch(() => {
      throw new HttpError(400, "invalid_json", "Corpo JSON inválido.");
    });
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new HttpError(400, "invalid_body", "Corpo da requisição inválido.");
    }

    requestAuditContext = {
      action: String(body.action || "create_payment_intent").slice(0, 80),
      payment_attempt_id: String(body.payment_attempt_id || body.idempotency_key || body.external_reference || "").slice(0, 80),
      service_id: String(body.service_id || body.serviceId || "").slice(0, 80),
      provider_id: String(body.provider_id || body.providerId || "").slice(0, 80),
    };

    const action = String(body.action || "create_payment_intent").trim().toLowerCase();
    if (["get_oauth_url", "oauth_url", "get_auth_url", "oauth"].includes(action)) {
      return await handleGetOAuthUrl(req, body, userId);
    }
    if (["exchange_oauth_code", "oauth_callback", "exchange_code"].includes(action)) {
      return await handleExchangeOAuthCode(req, body, userId);
    }
    if (["get_checkout_config", "checkout_config"].includes(action)) {
      return await handleGetCheckoutConfig(req, body);
    }
    if (["list_saved_cards", "wallet_list_cards"].includes(action)) {
      return await handleListSavedCards(req, body, userId);
    }
    if (["save_card", "wallet_save_card"].includes(action)) {
      return await handleSaveCard(req, body, userId);
    }
    if (["delete_saved_card", "wallet_delete_card"].includes(action)) {
      return await handleDeleteSavedCard(req, body, userId);
    }
    if (["check_mototaxi_pix_status", "check_carro_pix_status", "check_ambulante_pix_status", "check_diarista_pix_status", "check_adega_pix_status", "check_pizza_pix_status", "check_barco_pix_status", "check_ride_pix_status", "verify_pix_payment"].includes(action)) {
      return await handleCheckRidePixStatus(req, body, userId);
    }
    if (action === "simulate_hml_pizza_pix_approval") {
      return await handleSimulateHmlDeliveryPixApproval(req, body, userId, "pizza");
    }
    if (action === "simulate_hml_adega_pix_approval") {
      return await handleSimulateHmlDeliveryPixApproval(req, body, userId, "adega");
    }
    if (action === "simulate_hml_diarista_pix_approval") {
      return await handleSimulateHmlDiaristaPixApproval(req, body, userId);
    }
    if (action === "simulate_hml_barco_pix_approval") {
      return await handleSimulateHmlBarcoPixApproval(req, body, userId);
    }
    if (action === "simulate_hml_mototaxi_pix_approval") {
      return await handleSimulateHmlEscrowPixApproval(req, body, userId, "mototaxi");
    }
    if (action === "simulate_hml_carro_pix_approval") {
      return await handleSimulateHmlEscrowPixApproval(req, body, userId, "carro");
    }
    if (action === "simulate_hml_ambulante_pix_approval") {
      return await handleSimulateHmlEscrowPixApproval(req, body, userId, "ambulante");
    }
    if (action === "simulate_hml_pet_pix_approval") {
      return await handleSimulateHmlPetPixApproval(req, body, userId);
    }
    if (["create_payment_intent", "checkout", "create_mototaxi_pix_charge", "create_carro_pix_charge", "create_ambulante_pix_charge", "create_diarista_pix_charge", "create_adega_pix_charge", "create_pizza_pix_charge", "create_barco_pix_charge", "create_pet_pedido_pix_charge", "create_pet_servico_pix_charge", "create_ride_pix_charge"].includes(action)) {
      return await handlePayment(req, body, userId);
    }
    throw new HttpError(400, "unknown_action", `Ação não reconhecida: ${action}`);
  } catch (error) {
    const httpError = error instanceof HttpError
      ? error
      : new HttpError(500, "internal_error", "Erro interno ao processar a solicitação.");
    console.error("[payment-gateway] request failed", httpError.code, error instanceof Error ? error.message : error);
    await logAuditEvent("payment_gateway_error", "failed", {
      ...requestAuditContext,
      code: httpError.code,
      http_status: httpError.status,
    }, error instanceof Error ? error.message : String(error));
    return json(req, {
      success: false,
      error: httpError.code,
      message: httpError.message,
      ...(httpError.details ? { details: httpError.details } : {}),
    }, httpError.status);
  }
});
