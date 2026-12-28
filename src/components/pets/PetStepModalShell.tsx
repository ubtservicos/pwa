import React from "react";
import { ArrowLeft, X } from "lucide-react";

export interface PetStepModalShellProps {
  open: boolean;
  title: string;
  subtitle?: string;
  step: number;
  totalSteps?: number;
  onClose: () => void;
  onBack?: () => void;
  footer?: React.ReactNode;
  testId?: string;
  children: React.ReactNode;
}

export const PetStepModalShell: React.FC<PetStepModalShellProps> = ({
  open,
  title,
  subtitle,
  step,
  totalSteps = 4,
  onClose,
  onBack,
  footer,
  testId = "pet-step-modal-shell",
  children,
}) => {
  if (!open) return null;

  const pct = Math.max(0, Math.min(100, Math.round((step / totalSteps) * 100)));

  return (
    <div
      data-testid={testId}
      className="fixed inset-0 z-[85] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full sm:max-w-lg max-h-[90dvh] rounded-t-3xl sm:rounded-3xl bg-[#0D0D10] border border-zinc-800 shadow-2xl flex flex-col overflow-hidden">
        {/* Header fixo */}
        <div className="px-4 pt-4 pb-3 border-b border-zinc-800 bg-[#121216] shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {step > 1 && onBack ? (
                <button
                  type="button"
                  data-testid="pet-modal-back-btn"
                  onClick={onBack}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-zinc-900 border border-zinc-700 text-zinc-200 text-xs font-bold hover:bg-zinc-800 shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Voltar
                </button>
              ) : null}
              <div className="min-w-0">
                <p
                  data-testid="pet-modal-step-indicator"
                  className="m-0 text-[11px] font-mono font-bold uppercase tracking-wider text-emerald-400"
                >
                  Etapa {step} de {totalSteps}
                </p>
                <h2 className="m-0 text-sm sm:text-base font-extrabold text-white truncate">
                  {title}
                </h2>
                {subtitle ? (
                  <p className="m-0 text-[11px] text-zinc-400 truncate">{subtitle}</p>
                ) : null}
              </div>
            </div>
            <button
              type="button"
              data-testid="pet-modal-close-btn"
              onClick={onClose}
              aria-label="Fechar modal"
              className="w-8 h-8 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="mt-2.5 h-1.5 rounded-full bg-zinc-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-amber-400 transition-all duration-300"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        {/* Corpo rolável */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 no-scrollbar">
          {children}
        </div>

        {/* Rodapé CTA fixo */}
        {footer ? (
          <div
            className="px-4 pt-3 pb-4 border-t border-zinc-800 bg-[#121216] shrink-0"
            style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
          >
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
};
