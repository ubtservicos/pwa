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
