import { RefreshCw } from "lucide-react";

export interface KycReusedDocBadgeProps {
  onReplace: () => void;
  className?: string;
}

export function KycReusedDocBadge({
  onReplace,
  className = "",
}: KycReusedDocBadgeProps) {
  return (
    <div
      data-testid="kyc-reused-doc-badge"
      className={`mt-1.5 flex items-center justify-between gap-2 rounded-xl bg-emerald-500/10 border border-[#00E676]/30 px-3 py-1.5 ${className}`}
    >
      <span className="text-[11px] font-semibold text-[#00E676] leading-tight">
        ✓ Reaproveitado do seu cadastro
      </span>
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onReplace();
        }}
        className="inline-flex items-center gap-1 text-[11px] font-bold text-zinc-200 hover:text-white bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-700 rounded-lg px-2 py-1 cursor-pointer transition-colors shrink-0"
      >
        <RefreshCw className="w-3 h-3" />
        <span>Substituir arquivo</span>
      </button>
    </div>
  );
}

export default KycReusedDocBadge;
