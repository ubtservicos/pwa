export const DEFAULT_UBT_TOTAL_FEE_PERCENT = 17.5;
export const DEFAULT_PARTNER_PERCENT = 82.5;

export function roundCurrency2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function clampFeePercent(ubtTotalFeePercent?: number | null): number {
  const num = Number(ubtTotalFeePercent);
  if (!Number.isFinite(num) || num < 0 || num >= 99) {
    return DEFAULT_UBT_TOTAL_FEE_PERCENT;
  }
  return roundCurrency2(num);
}

/**
 * Converte string monetária pt-BR ("1.250,50", "82,50", "100.00") em número.
 */
export function parseBrlNumberInput(raw?: string | number | null): number {
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? raw : NaN;
  }
  const clean = String(raw || "")
    .trim()
    .replace(/R\$/gi, "")
    .replace(/\s+/g, "");
  if (!clean) return NaN;

  // Se tiver vírgula e ponto, ponto é milhar e vírgula é decimal
  if (clean.includes(",") && clean.includes(".")) {
    const normalized = clean.replace(/\./g, "").replace(",", ".");
    return Number(normalized);
  }
  if (clean.includes(",")) {
    return Number(clean.replace(",", "."));
  }
  return Number(clean);
}

export function formatBrlInputValue(value: number): string {
  if (!Number.isFinite(value) || value < 0) return "";
  return roundCurrency2(value).toFixed(2).replace(".", ",");
}

export function formatSplitPercentPtBr(percent: number): string {
  const safe = Number.isFinite(percent) ? percent : 0;
  return `${roundCurrency2(safe).toFixed(2).replace(".", ",")}%`;
}

/**
 * Calcula o Valor Líquido que o estabelecimento recebe a partir do Valor Bruto (Cliente).
 * grossToNetPrice(100, 17.5) => 82.50
 */
export function grossToNetPrice(gross: number, ubtTotalFeePercent: number): number {
  if (!Number.isFinite(gross) || gross <= 0) return 0;
  const fee = clampFeePercent(ubtTotalFeePercent);
  const partnerFactor = (100 - fee) / 100;
  return roundCurrency2(gross * partnerFactor);
}

/**
 * Calcula o Valor Bruto (Cliente) necessário para que o estabelecimento receba o Valor Líquido desejado.
 * netToGrossPrice(50, 17.5) => 60.61
 * netToGrossPrice(82.5, 17.5) => 100.00
 */
export function netToGrossPrice(net: number, ubtTotalFeePercent: number): number {
  if (!Number.isFinite(net) || net <= 0) return 0;
  const fee = clampFeePercent(ubtTotalFeePercent);
  const partnerFactor = (100 - fee) / 100;
  if (partnerFactor <= 0) return 0;
  return roundCurrency2(net / partnerFactor);
}
