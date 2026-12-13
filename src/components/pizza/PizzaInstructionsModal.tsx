import { useEffect } from "react";
import { BookOpen, Pizza, X } from "lucide-react";
import {
  PIZZA_INSTRUCTION_STEPS,
  PIZZA_INSTRUCTIONS_MAX_AUTO_ORDERS,
} from "@/lib/pizzaInstructionsPolicy";

export interface PizzaInstructionsModalProps {
  isOpen: boolean;
  openedAutomatically?: boolean;
  onClose: () => void;
}

export function PizzaInstructionsModal({
  isOpen,
  openedAutomatically = false,
  onClose,
}: PizzaInstructionsModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      data-testid="pizza-instructions-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pizza-instructions-modal-title"
      className="fixed inset-0 z-[2000] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        data-testid="pizza-instructions-modal"
        className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden rounded-3xl bg-[#121215] border border-amber-400/35 shadow-[0_24px_80px_rgba(0,0,0,0.85)] text-zinc-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabeçalho fixo */}
        <div className="shrink-0 flex items-start justify-between gap-3 px-5 py-4 border-b border-zinc-800 bg-[#09090B]">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-amber-400/15 border border-amber-400/40 flex items-center justify-center text-amber-300 shrink-0">
              <Pizza className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-widest text-emerald-400 font-extrabold">
                <BookOpen className="w-3 h-3" />
                <span>Guia Rápido · Pizzas UBT</span>
              </span>
              <h2
                id="pizza-instructions-modal-title"
                className="font-display text-base sm:text-lg font-extrabold text-white m-0 mt-0.5 leading-snug"
              >
                Como pedir sua pizza na UBT
              </h2>
              <p className="text-xs text-zinc-400 m-0 mt-0.5 leading-snug">
                Em 6 passos rápidos, do sabor até a entrega
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="pizza-instructions-close-btn"
            aria-label="Fechar instruções"
            onClick={onClose}
            className="shrink-0 w-9 h-9 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 text-zinc-300 hover:text-white flex items-center justify-center cursor-pointer transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Corpo rolável */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-2.5">
          <ol className="list-none m-0 p-0 space-y-2.5">
            {PIZZA_INSTRUCTION_STEPS.map((step) => {
              const isHighlight = step.number === 1 || step.number === 6;
              return (
                <li
                  key={step.number}
                  data-testid={`pizza-instruction-step-${step.number}`}
                  className="flex items-start gap-3 rounded-2xl bg-[#09090B] border border-zinc-800/90 px-3.5 py-3"
                >
                  <span
                    className={`w-7 h-7 rounded-xl text-xs font-mono font-black flex items-center justify-center shrink-0 ${
                      isHighlight
                        ? "bg-amber-400 text-zinc-950 shadow-[0_0_12px_rgba(251,191,36,0.3)]"
                        : "bg-emerald-400 text-zinc-950 shadow-[0_0_10px_rgba(52,211,153,0.25)]"
                    }`}
                  >
                    {step.number}
                  </span>
                  <p className="text-[13px] sm:text-sm font-semibold text-zinc-100 leading-snug m-0 pt-0.5">
                    {step.text}
                  </p>
                </li>
              );
            })}
          </ol>
        </div>

        {/* Rodapé fixo */}
        <div className="shrink-0 border-t border-zinc-800 bg-[#09090B] px-5 py-4 space-y-3">
          {openedAutomatically && (
            <p
              data-testid="pizza-instructions-auto-rule-note"
              className="text-[11px] text-zinc-400 leading-relaxed m-0 text-center"
            >
              Mostramos este guia nos seus primeiros {PIZZA_INSTRUCTIONS_MAX_AUTO_ORDERS} pedidos.
              Depois, você pode reabri-lo a qualquer momento no botão{" "}
              <strong className="text-amber-300">Instruções</strong>.
            </p>
          )}
          <button
            type="button"
            data-testid="pizza-instructions-confirm-btn"
            onClick={onClose}
            className="w-full min-h-[46px] py-3 px-5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-display font-extrabold text-sm tracking-wide cursor-pointer border-0 shadow-[0_0_20px_rgba(251,191,36,0.3)] transition"
          >
            Entendi, vamos lá!
          </button>
        </div>
      </div>
    </div>
  );
}

export default PizzaInstructionsModal;
