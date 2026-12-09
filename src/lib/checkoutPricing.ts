/**
 * Precificação transparente do Checkout UBT Serviços (Lei 13.455/2017).
 *
 * Regras fechadas:
 * - PIX: o Tomador paga exatamente o valor base do serviço (sem acréscimo).
 * - Cartão de Crédito: o acréscimo é calculado por gross-up sobre o valor base:
 *     chargedAmount = round_cents(baseAmount / (1 - creditCardFeePercent / 100))
 *     cardFeeAmount = chargedAmount - baseAmount
 *   preservando 90% líquidos ao Prestador e 10% íntegros à UBT sobre baseAmount.
 */

export const DEFAULT_CREDIT_CARD_FEE_PERCENT = 4.99;
export const DEFAULT_UBT_TOTAL_FEE_PERCENT = 10.0;

export type CheckoutPaymentMethod = "pix" | "card";

export interface CheckoutBreakdown {
  baseAmount: number;
  cardFeeAmount: number;
  chargedAmount: number;
  cardFeePercent: number;
}

export function roundCents(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function calculateCheckoutBreakdown(
  baseAmount: number,
  paymentMethod: CheckoutPaymentMethod,
  creditCardFeePercent: number = DEFAULT_CREDIT_CARD_FEE_PERCENT,
): CheckoutBreakdown {
  const safeBase = Number.isFinite(baseAmount) && baseAmount > 0 ? roundCents(baseAmount) : 0;

  if (paymentMethod === "pix" || safeBase <= 0) {
    return {
      baseAmount: safeBase,
      cardFeeAmount: 0,
      chargedAmount: safeBase,
      cardFeePercent: 0,
    };
  }

  const safePct =
    Number.isFinite(creditCardFeePercent) && creditCardFeePercent > 0 && creditCardFeePercent < 50
      ? roundCents(creditCardFeePercent)
      : 0;

  if (safePct <= 0) {
    return {
      baseAmount: safeBase,
      cardFeeAmount: 0,
      chargedAmount: safeBase,
      cardFeePercent: 0,
    };
  }

  const chargedAmount = Math.round((safeBase / (1 - safePct / 100)) * 100) / 100;
  const cardFeeAmount = Number((chargedAmount - safeBase).toFixed(2));

  return {
    baseAmount: safeBase,
    cardFeeAmount,
    chargedAmount,
    cardFeePercent: safePct,
  };
}

export function formatFeePercentBR(percent: number): string {
  const safe = Number.isFinite(percent) ? percent : 0;
  return `${safe.toFixed(2).replace(".", ",")}%`;
}

export interface ComputeDeliverySplitInput {
  subtotal: number;
  taxaEntrega?: number;
  ubtFeePercent?: number;
  cardFeePercent?: number;
  paymentMethod: CheckoutPaymentMethod;
  subSharesPct?: {
    padrinhoPrestador?: number;
    padrinhoTomador?: number;
    comunidade?: number;
    premioTrabalhador?: number;
    premioConsumidor?: number;
  };
}

export interface DeliverySplitBreakdown {
  subtotalProdutos: number;
  taxaEntrega: number;
  baseAmount: number;
  paymentMethod: CheckoutPaymentMethod;
  cardFeePercent: number;
  cardFeeAmount: number;
  chargedAmount: number;
  ubtFeePercent: number;
  applicationFeeAmount: number;
  providerProductsAmount: number;
  providerTotalAmount: number;
  ubtProfitAmount: number;
  padrinhoPrestadorAmount: number;
  padrinhoTomadorAmount: number;
  comunidadeAmount: number;
  premioTrabalhadorAmount: number;
  premioConsumidorAmount: number;
  nfseServiceBaseAmount: number;
  nfseFreteInformativo: number;
}

/**
 * Espelho exato em centavos (Hamilton) do motor server-side (`payment-gateway/index.ts` · v1.39.0):
 * - Cliente paga `subtotal + taxaEntrega` (Pix 0% | Cartão gross-up `cardFeePercent`).
 * - Taxa UBT (`application_fee`) incide EXCLUSIVAMENTE sobre `subtotal` (0% sobre `taxaEntrega`).
 * - Estabelecimento recebe `(100% - ubtFeePercent) * subtotal + 100% * taxaEntrega`.
 * - Base da NFS-e = `applicationFeeAmount` (frete retido/informativo JAMAIS soma na base fiscal).
 */
export function computeDeliverySplit(input: ComputeDeliverySplitInput): DeliverySplitBreakdown {
  const subtotalCents = Math.max(0, Math.round((Number(input.subtotal) || 0) * 100));
  const taxaEntregaCents = Math.max(0, Math.round((Number(input.taxaEntrega) || 0) * 100));
  const baseCents = subtotalCents + taxaEntregaCents;
  const baseAmount = roundCents(baseCents / 100);

  const ubtFeePercent =
    Number.isFinite(input.ubtFeePercent) && (input.ubtFeePercent ?? 10) >= 0 && (input.ubtFeePercent ?? 10) <= 50
      ? roundCents(input.ubtFeePercent ?? DEFAULT_UBT_TOTAL_FEE_PERCENT)
      : DEFAULT_UBT_TOTAL_FEE_PERCENT;

  const checkout = calculateCheckoutBreakdown(
    baseAmount,
    input.paymentMethod,
    input.cardFeePercent ?? DEFAULT_CREDIT_CARD_FEE_PERCENT,
  );

  const applicationFeeCents = Math.round(subtotalCents * (ubtFeePercent / 100));
  const providerProductsCents = subtotalCents - applicationFeeCents;
  const providerTotalCents = providerProductsCents + taxaEntregaCents;

  const sub = input.subSharesPct ?? {};
  const subWeights = [
    { key: "padrinho_prestador", pct: Math.max(0, Number(sub.padrinhoPrestador ?? 0.5)), priority: 1 },
    { key: "padrinho_tomador", pct: Math.max(0, Number(sub.padrinhoTomador ?? 0.5)), priority: 2 },
    { key: "comunidade", pct: Math.max(0, Number(sub.comunidade ?? 0.5)), priority: 3 },
    { key: "premio_trabalhador", pct: Math.max(0, Number(sub.premioTrabalhador ?? 0.5)), priority: 4 },
    { key: "premio_consumidor", pct: Math.max(0, Number(sub.premioConsumidor ?? 0.5)), priority: 5 },
  ];
  const subPctSum = subWeights.reduce((sum, item) => sum + item.pct, 0);
  const ubtProfitPct = Math.max(0, ubtFeePercent - subPctSum);

  const rawBuckets =
    ubtFeePercent > 0
      ? [
          { key: "ubt", weight: ubtProfitPct, priority: 0 },
          ...subWeights.map((b) => ({
            key: b.key,
            weight: ubtFeePercent < subPctSum && subPctSum > 0 ? b.pct * (ubtFeePercent / subPctSum) : b.pct,
            priority: b.priority,
          })),
        ]
      : [
          { key: "ubt", weight: 1, priority: 0 },
          ...subWeights.map((b) => ({ key: b.key, weight: 0, priority: b.priority })),
        ];

  const totalWeight = rawBuckets.reduce((sum, b) => sum + b.weight, 0) || 1;
  const buckets = rawBuckets.map((b) => {
    const exact = (applicationFeeCents * b.weight) / totalWeight;
    const floor = Math.floor(exact);
    return { ...b, floor, remainder: exact - floor, cents: floor };
  });

  const allocated = buckets.reduce((sum, b) => sum + b.floor, 0);
  let remaining = applicationFeeCents - allocated;
  if (remaining > 0) {
    const sorted = [...buckets].sort((a, b) => {
      if (Math.abs(b.remainder - a.remainder) > 1e-9) return b.remainder - a.remainder;
      return a.priority - b.priority;
    });
    for (let i = 0; i < sorted.length && remaining > 0; i++) {
      sorted[i].cents += 1;
      remaining -= 1;
    }
  }

  const byKey = Object.fromEntries(buckets.map((b) => [b.key, b.cents])) as Record<string, number>;
  const applicationFeeAmount = roundCents(applicationFeeCents / 100);
  const taxaEntrega = roundCents(taxaEntregaCents / 100);

  return {
    subtotalProdutos: roundCents(subtotalCents / 100),
    taxaEntrega,
    baseAmount,
    paymentMethod: input.paymentMethod,
    cardFeePercent: checkout.cardFeePercent,
    cardFeeAmount: checkout.cardFeeAmount,
    chargedAmount: checkout.chargedAmount,
    ubtFeePercent,
    applicationFeeAmount,
    providerProductsAmount: roundCents(providerProductsCents / 100),
    providerTotalAmount: roundCents(providerTotalCents / 100),
    ubtProfitAmount: roundCents((byKey.ubt ?? 0) / 100),
    padrinhoPrestadorAmount: roundCents((byKey.padrinho_prestador ?? 0) / 100),
    padrinhoTomadorAmount: roundCents((byKey.padrinho_tomador ?? 0) / 100),
    comunidadeAmount: roundCents((byKey.comunidade ?? 0) / 100),
    premioTrabalhadorAmount: roundCents((byKey.premio_trabalhador ?? 0) / 100),
    premioConsumidorAmount: roundCents((byKey.premio_consumidor ?? 0) / 100),
    nfseServiceBaseAmount: applicationFeeAmount,
    nfseFreteInformativo: taxaEntrega,
  };
}
