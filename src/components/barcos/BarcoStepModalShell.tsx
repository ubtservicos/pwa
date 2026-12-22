import React from "react";
import { ArrowLeft, X } from "lucide-react";

export interface BarcoStepModalShellProps {
  testId: string;
  title: string;
  subtitle?: string;
  categoryBadge?: string;
  categoryBadgeClassName?: string;
  step?: number;
  totalSteps?: number;
  onBack?: () => void;
  onClose: () => void;
  zIndexClassName?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export const BarcoStepModalShell: React.FC<BarcoStepModalShellProps> = ({
  testId,
  title,
  subtitle,
  categoryBadge,
  categoryBadgeClassName = "bg-[#00E676]/15 border-[#00E676]/40 text-[#00E676]",
  step,
  totalSteps,
  onBack,
  onClose,
  zIndexClassName = "z-[2240]",
  footer,
  children,
}) => {
  const showStepper =
    typeof step === "number" && typeof totalSteps === "number" && totalSteps > 1;
  const pct = showStepper ? Math.min(100, Math.max(0, (step / totalSteps) * 100)) : 100;

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-testid={testId}
      className={`fixed inset-0 ${zIndexClassName} bg-black/85 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4`}
    >
      <div className="w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl bg-[#121215] border border-zinc-800 shadow-2xl text-white font-sans">
        {/* Cabeçalho Fixo */}
        <div className="shrink-0 px-5 pt-4 pb-3 border-b border-zinc-800 space-y-2.5">
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-2.5 min-w-0">
              {showStepper && step > 1 && onBack && (
                <button
                  type="button"
                  data-testid="barcos-modal-back-btn"
                  aria-label="Voltar etapa anterior"
                  onClick={onBack}
                  className="mt-0.5 w-8 h-8 rounded-xl bg-[#09090B] border border-zinc-800 hover:border-zinc-600 text-zinc-200 flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <ArrowLeft size={15} />
                </button>
              )}
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {categoryBadge && (
                    <span
                      className={`px-2 py-0.5 rounded-md border text-[10px] font-extrabold uppercase tracking-wider ${categoryBadgeClassName}`}
                    >
                      {categoryBadge}
                    </span>
                  )}
                  {showStepper && (
                    <span
                      data-testid={`${testId}-step-indicator`}
                      className="px-2 py-0.5 rounded-md bg-zinc-900 border border-zinc-700 text-[10px] font-bold text-zinc-300"
                    >
                      Etapa {step} de {totalSteps}
                    </span>
                  )}
                </div>
                <h3 className="font-sans text-base font-extrabold text-white m-0 mt-1 truncate">
                  {title}
                </h3>
                {subtitle && (
                  <p className="text-[11px] text-zinc-400 m-0 truncate">{subtitle}</p>
                )}
              </div>
            </div>

            <button
              type="button"
              aria-label="Fechar"
              onClick={onClose}
              className="w-8 h-8 rounded-xl bg-[#09090B] border border-zinc-800 hover:border-zinc-600 text-zinc-300 flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X size={15} />
            </button>
          </div>

          {showStepper && (
            <div className="w-full h-1 rounded-full bg-zinc-800 overflow-hidden">
              <div
                className="h-full bg-[#00E676] transition-all duration-200"
                style={{ width: `${pct}%` }}
              />
            </div>
          )}
        </div>

        {/* Corpo Rolável */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
          {children}
        </div>

        {/* Rodapé CTA Fixo acima da barra do Android */}
        {footer && (
          <div className="shrink-0 px-5 pt-3.5 border-t border-zinc-800 bg-[#09090B] pb-[calc(0.875rem+env(safe-area-inset-bottom))]">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

export default BarcoStepModalShell;
