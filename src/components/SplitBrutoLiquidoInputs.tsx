import { useEffect, useState } from "react";
import { ArrowLeftRight } from "lucide-react";
import { useActivePlatformSplit } from "@/hooks/useActivePlatformSplit";
import {
  formatBrlInputValue,
  formatSplitPercentPtBr,
  grossToNetPrice,
  netToGrossPrice,
  parseBrlNumberInput,
} from "@/lib/splitPriceCalculator";

export interface SplitBrutoLiquidoInputsProps {
  grossValue: string;
  onGrossChange: (nextGross: string) => void;
  ubtFeePercentOverride?: number;
  compact?: boolean;
  grossLabel?: string;
  netLabel?: string;
  grossInputTestId?: string;
  netInputTestId?: string;
  grossPlaceholder?: string;
  netPlaceholder?: string;
  disabled?: boolean;
  accent?: "emerald" | "amber";
  hideLegend?: boolean;
}

export function SplitBrutoLiquidoInputs({
  grossValue,
  onGrossChange,
  ubtFeePercentOverride,
  compact = false,
  grossLabel = "Valor Bruto (Cliente) *",
  netLabel = "Valor Líquido (Você recebe)",
  grossInputTestId,
  netInputTestId,
  grossPlaceholder = "0,00",
  netPlaceholder = "0,00",
  disabled = false,
  accent = "emerald",
  hideLegend = false,
}: SplitBrutoLiquidoInputsProps) {
  const split = useActivePlatformSplit(ubtFeePercentOverride);
  const [activeField, setActiveField] = useState<"gross" | "net" | null>(null);
  const [netDraft, setNetDraft] = useState<string>(() => {
    const parsed = parseBrlNumberInput(grossValue);
    return Number.isFinite(parsed) && parsed > 0
      ? formatBrlInputValue(grossToNetPrice(parsed, split.ubtTotalFeePercent))
      : "";
  });

  // Mantém o campo Líquido sincronizado quando o Bruto muda externamente ou o split carrega
  useEffect(() => {
    if (activeField === "net") return;
    const parsed = parseBrlNumberInput(grossValue);
    if (Number.isFinite(parsed) && parsed > 0) {
      setNetDraft(formatBrlInputValue(grossToNetPrice(parsed, split.ubtTotalFeePercent)));
    } else if (!grossValue.trim()) {
      setNetDraft("");
    } else if (Number.isFinite(parsed) && parsed === 0) {
      setNetDraft("0,00");
    }
  }, [grossValue, split.ubtTotalFeePercent, activeField]);

  const handleGrossInputChange = (raw: string) => {
    onGrossChange(raw);
    const parsed = parseBrlNumberInput(raw);
    if (!raw.trim()) {
      setNetDraft("");
      return;
    }
    if (Number.isFinite(parsed) && parsed >= 0) {
      setNetDraft(
        parsed === 0
          ? "0,00"
          : formatBrlInputValue(grossToNetPrice(parsed, split.ubtTotalFeePercent)),
      );
    }
  };

  const handleNetInputChange = (raw: string) => {
    setNetDraft(raw);
    const parsed = parseBrlNumberInput(raw);
    if (!raw.trim()) {
      onGrossChange("");
      return;
    }
    if (Number.isFinite(parsed) && parsed >= 0) {
      onGrossChange(
        parsed === 0
          ? "0,00"
          : formatBrlInputValue(netToGrossPrice(parsed, split.ubtTotalFeePercent)),
      );
    }
  };

  const accentBorder =
    accent === "amber"
      ? "border-amber-400/50 focus:border-amber-300 text-amber-300"
      : "border-zinc-700 focus:border-[#00E676] text-[#00E676]";

  return (
    <div data-testid="split-bruto-liquido-group" className={compact ? "space-y-1.5" : "space-y-2"}>
      <div className="grid grid-cols-2 gap-2">
        <label className="block space-y-1 min-w-0">
          <span
            className={`block truncate ${
              compact
                ? "text-[10px] font-bold text-zinc-300"
                : accent === "amber"
                  ? "text-xs font-extrabold text-amber-300"
                  : "text-xs font-extrabold text-white"
            }`}
          >
            {grossLabel}
          </span>
          <div className="relative">
            <span
              className={`pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 font-mono font-bold text-zinc-500 ${
                compact ? "text-[10px]" : "text-xs"
              }`}
            >
              R$
            </span>
            <input
              data-testid={grossInputTestId}
              type="text"
              inputMode="decimal"
              disabled={disabled}
              value={grossValue}
              onFocus={() => setActiveField("gross")}
              onBlur={() => setActiveField(null)}
              onChange={(e) => handleGrossInputChange(e.target.value)}
              placeholder={grossPlaceholder}
              className={`w-full rounded-xl bg-[#09090B] border font-mono font-bold outline-none disabled:opacity-50 ${accentBorder} ${
                compact ? "h-8 pl-7 pr-2 text-xs" : "px-3 py-2.5 pl-8 text-sm"
              }`}
            />
          </div>
        </label>

        <label className="block space-y-1 min-w-0">
          <span
            className={`block truncate ${
              compact
                ? "text-[10px] font-bold text-emerald-300"
                : "text-xs font-extrabold text-emerald-300"
            }`}
          >
            {netLabel}
          </span>
          <div className="relative">
            <span
              className={`pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 font-mono font-bold text-zinc-500 ${
                compact ? "text-[10px]" : "text-xs"
              }`}
            >
              R$
            </span>
            <input
              data-testid={netInputTestId}
              type="text"
              inputMode="decimal"
              disabled={disabled}
              value={netDraft}
              onFocus={() => setActiveField("net")}
              onBlur={() => setActiveField(null)}
              onChange={(e) => handleNetInputChange(e.target.value)}
              placeholder={netPlaceholder}
              className={`w-full rounded-xl bg-[#09090B] border border-emerald-500/40 focus:border-[#00E676] font-mono font-bold text-emerald-200 outline-none disabled:opacity-50 ${
                compact ? "h-8 pl-7 pr-2 text-xs" : "px-3 py-2.5 pl-8 text-sm"
              }`}
            />
          </div>
        </label>
      </div>

      {!hideLegend && (
        <p
          data-testid="split-bruto-liquido-legend"
          className={`m-0 flex items-center gap-1.5 text-zinc-400 ${
            compact ? "text-[10px]" : "text-[11px]"
          }`}
        >
          <ArrowLeftRight size={11} className="text-[#00E676] shrink-0" />
          <span>
            Split vigente:{" "}
            <strong className="font-mono text-zinc-200">
              {formatSplitPercentPtBr(split.ubtTotalFeePercent)} UBT
            </strong>{" "}
            ·{" "}
            <strong className="font-mono text-[#00E676]">
              {formatSplitPercentPtBr(split.partnerPercent)} Estabelecimento
            </strong>
          </span>
        </p>
      )}
    </div>
  );
}
