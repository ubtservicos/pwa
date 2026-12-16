import { formatBRL } from "@/utils/ride";
import {
  calculateCheckoutBreakdown,
  formatFeePercentBR,
  type CheckoutPaymentMethod,
} from "@/lib/checkoutPricing";
import { useCheckoutFeeConfig } from "@/hooks/useCheckoutFeeConfig";

interface CheckoutPriceTransparencyCardProps {
  baseAmount: number;
  selectedMethod: CheckoutPaymentMethod | null;
  creditCardFeePercent: number;
  ubtTotalFeePercent?: number;
  className?: string;
}

function formatPartnerNetPercentBr(ubtTotalFeePct: number): string {
  const net = Math.max(0, Math.min(100, Number((100 - ubtTotalFeePct).toFixed(2))));
  return Number.isInteger(net) ? String(net) : net.toFixed(1).replace(".", ",");
}

export function CheckoutPriceTransparencyCard({
  baseAmount,
  selectedMethod,
  creditCardFeePercent,
  ubtTotalFeePercent,
  className = "",
}: CheckoutPriceTransparencyCardProps) {
  const { ubtTotalFeePercent: hookUbtTotalFeePercent } = useCheckoutFeeConfig();
  const effectiveUbtTotalFeePercent =
    typeof ubtTotalFeePercent === "number" && Number.isFinite(ubtTotalFeePercent)
      ? ubtTotalFeePercent
      : hookUbtTotalFeePercent;
  const partnerNetLabel = formatPartnerNetPercentBr(effectiveUbtTotalFeePercent);
  const pixBreakdown = calculateCheckoutBreakdown(baseAmount, "pix", creditCardFeePercent);
  const cardBreakdown = calculateCheckoutBreakdown(baseAmount, "card", creditCardFeePercent);

  if (selectedMethod === "pix") {
    return (
      <div
        data-testid="checkout-price-transparency"
        data-method="pix"
        className={`rounded-xl bg-white/[0.04] border border-white/10 p-3.5 space-y-2 ${className}`}
      >
        <div className="flex items-center justify-between gap-2 font-sans text-[13px] text-white/80">
          <span>Valor do serviço:</span>
          <div className="flex items-center gap-2">
            <span className="font-semibold text-white">{formatBRL(pixBreakdown.baseAmount)}</span>
            <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold bg-[#0DB87E]/20 text-[#0DB87E] border border-[#0DB87E]/40">
              Sem acréscimo
            </span>
          </div>
        </div>
        <div className="flex items-center justify-between pt-1.5 border-t border-white/10 font-display text-[17px] font-bold text-white">
          <span>Total no PIX:</span>
          <span className="text-[#0DB87E]">{formatBRL(pixBreakdown.chargedAmount)}</span>
        </div>
      </div>
    );
  }

  if (selectedMethod === "card") {
    return (
      <div
        data-testid="checkout-price-transparency"
        data-method="card"
        className={`rounded-xl bg-amber-500/[0.07] border border-amber-400/30 p-3.5 space-y-1.5 ${className}`}
      >
        <div className="flex items-center justify-between font-sans text-[13px] text-white/80">
          <span>Valor do serviço:</span>
          <span>{formatBRL(cardBreakdown.baseAmount)}</span>
        </div>
        <div className="flex items-center justify-between font-sans text-[13px] text-amber-300 font-medium">
          <span>Taxa do cartão de crédito ({formatFeePercentBR(cardBreakdown.cardFeePercent)}):</span>
          <span>+ {formatBRL(cardBreakdown.cardFeeAmount)}</span>
        </div>
        <div className="flex items-center justify-between pt-1.5 border-t border-white/15 font-display text-[17px] font-bold text-white">
          <span>Total no cartão:</span>
          <span className="text-[#0DB87E]">{formatBRL(cardBreakdown.chargedAmount)}</span>
        </div>
        <p
          data-testid="checkout-card-legal-copy"
          className="font-sans text-[11px] text-white/50 leading-snug pt-0.5"
        >
          Diferenciação transparente (Lei 13.455/2017): no PIX não há acréscimo; no cartão, a taxa da operadora é repassada ao pagador preservando {partnerNetLabel}% líquidos ao prestador.
        </p>
      </div>
    );
  }

  return (
    <div
      data-testid="checkout-price-transparency"
      data-method="none"
      className={`rounded-xl bg-white/[0.03] border border-white/10 p-3.5 space-y-1.5 ${className}`}
    >
      <div className="flex items-center justify-between font-sans text-[13px] text-white/80">
        <span>Valor do serviço:</span>
        <span className="font-semibold text-white">{formatBRL(pixBreakdown.baseAmount)}</span>
      </div>
      <div className="flex items-center justify-between font-sans text-[12px] text-white/65">
        <span className="flex items-center gap-1.5">
          PIX
          <span className="inline-flex items-center rounded-full px-1.5 py-0.5 text-[9px] font-bold bg-[#0DB87E]/20 text-[#0DB87E] border border-[#0DB87E]/35">
            Sem acréscimo
          </span>
        </span>
        <span className="font-semibold text-[#0DB87E]">{formatBRL(pixBreakdown.chargedAmount)}</span>
      </div>
      <div className="flex items-center justify-between font-sans text-[12px] text-white/65">
        <span>Taxa do cartão de crédito ({formatFeePercentBR(cardBreakdown.cardFeePercent)}):</span>
        <span className="text-amber-300">
          + {formatBRL(cardBreakdown.cardFeeAmount)} ({formatBRL(cardBreakdown.chargedAmount)})
        </span>
      </div>
    </div>
  );
}

export default CheckoutPriceTransparencyCard;
