import React, { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, KeyRound, Lock, ShieldCheck, X } from "lucide-react";
import {
  ESCROW_MAX_PIN_ATTEMPTS,
  sanitizeEscrowPinInput,
  type EscrowServiceVertical,
} from "@/lib/escrowPin";

interface ServiceEscrowPinModalProps {
  open: boolean;
  onClose: () => void;
  vertical: EscrowServiceVertical;
  serviceLabel: string;
  serviceCode?: string;
  amountLabel?: string;
  pinAttempts?: number;
  submitting?: boolean;
  errorMessage?: string | null;
  onConfirmPin: (pin: string) => void | Promise<void>;
}

export const ServiceEscrowPinModal: React.FC<ServiceEscrowPinModalProps> = ({
  open,
  onClose,
  vertical,
  serviceLabel,
  serviceCode,
  amountLabel,
  pinAttempts = 0,
  submitting = false,
  errorMessage = null,
  onConfirmPin,
}) => {
  const [pin, setPin] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setPin("");
      setLocalError(null);
    }
  }, [open]);

  if (!open) return null;

  const isLocked = pinAttempts >= ESCROW_MAX_PIN_ATTEMPTS;
  const remaining = Math.max(0, ESCROW_MAX_PIN_ATTEMPTS - pinAttempts);
  const effectiveError = localError || errorMessage;
  const customerPrompt =
    vertical === "ambulante"
      ? "Peça ao cliente o código PIN de 4 dígitos exibido no app dele no momento da entrega ou retirada."
      : "Peça ao passageiro o código PIN de 4 dígitos exibido no app dele para concluir a corrida e liberar o pagamento.";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const cleaned = sanitizeEscrowPinInput(pin);
    if (cleaned.length !== 4) {
      setLocalError("Digite os 4 números do PIN informado pelo cliente.");
      return;
    }
    await onConfirmPin(cleaned);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="escrow-pin-modal-title"
      data-testid="service-escrow-pin-modal"
      className="fixed inset-0 z-[1700] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 pb-[calc(5.25rem+env(safe-area-inset-bottom))] sm:p-4"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden rounded-3xl bg-[#121215] border border-zinc-800 shadow-2xl text-white"
      >
        {/* Header fixo */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-zinc-800/90 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/15 border border-amber-400/40 text-amber-300 flex items-center justify-center shrink-0">
              <KeyRound size={20} />
            </div>
            <div className="min-w-0">
              <h2
                id="escrow-pin-modal-title"
                className="font-sans text-[16px] font-extrabold text-white leading-tight truncate"
              >
                Finalizar / Liberar com PIN
              </h2>
              <p className="font-sans text-[11px] text-zinc-400 truncate mt-0.5">
                {serviceLabel}
                {serviceCode ? ` · ${serviceCode}` : ""}
                {amountLabel ? ` · ${amountLabel}` : ""}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Fechar modal de PIN"
            className="w-9 h-9 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
          >
            <X size={18} />
          </button>
        </div>

        {/* Corpo rolável */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <div className="rounded-2xl p-3.5 bg-amber-500/10 border border-amber-400/35 flex items-start gap-2.5">
            <Lock size={16} className="text-amber-300 shrink-0 mt-0.5" />
            <p className="font-sans text-[12px] text-amber-100 leading-relaxed m-0">
              <strong>Pagamento retido com segurança.</strong> {customerPrompt}
            </p>
          </div>

          <div>
            <label
              htmlFor="escrow-pin-input"
              className="block font-sans text-[12px] font-bold uppercase tracking-wider text-zinc-400 mb-2"
            >
              PIN de 4 dígitos do cliente
            </label>
            <input
              id="escrow-pin-input"
              data-testid="service-escrow-pin-input"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="one-time-code"
              maxLength={4}
              disabled={submitting || isLocked}
              value={pin}
              onChange={(e) => {
                setPin(sanitizeEscrowPinInput(e.target.value));
                if (localError) setLocalError(null);
              }}
              placeholder="0000"
              className="w-full h-16 rounded-2xl bg-[#09090B] border-2 border-zinc-700 focus:border-[#00E676] text-center font-mono text-[32px] font-black tracking-[0.55em] text-white placeholder:text-zinc-600 outline-none disabled:opacity-50"
            />
            <div className="mt-2 flex items-center justify-between text-[11px] font-sans text-zinc-400">
              <span>Somente números (4 dígitos)</span>
              <span>
                Tentativas restantes:{" "}
                <strong className={remaining <= 2 ? "text-amber-300" : "text-zinc-200"}>
                  {remaining}/{ESCROW_MAX_PIN_ATTEMPTS}
                </strong>
              </span>
            </div>
          </div>

          {effectiveError && (
            <div
              role="alert"
              data-testid="service-escrow-pin-error"
              className="rounded-2xl p-3.5 bg-rose-500/15 border border-rose-500/45 text-rose-200 font-sans text-[12px] flex items-start gap-2"
            >
              <AlertTriangle size={16} className="text-rose-400 shrink-0 mt-0.5" />
              <span>{effectiveError}</span>
            </div>
          )}

          {isLocked && (
            <div className="rounded-2xl p-3.5 bg-zinc-900 border border-zinc-700 text-zinc-300 font-sans text-[12px] flex items-start gap-2">
              <ShieldCheck size={16} className="text-amber-300 shrink-0 mt-0.5" />
              <span>
                Por segurança, o PIN foi bloqueado após 5 tentativas incorretas. Peça suporte ao
                Admin UBT para validação manual e liberação do repasse.
              </span>
            </div>
          )}
        </div>

        {/* Rodapé fixo sempre acessível */}
        <div className="px-5 py-4 border-t border-zinc-800/90 bg-[#09090B]/90 flex gap-2.5 shrink-0">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="flex-1 h-12 rounded-xl bg-zinc-900 border border-zinc-700 text-zinc-200 font-sans text-[13px] font-bold cursor-pointer disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="submit"
            data-testid="service-escrow-pin-submit"
            disabled={submitting || isLocked || pin.length !== 4}
            className="flex-[1.6] h-12 rounded-xl bg-[#00E676] text-[#09090B] font-sans text-[13px] font-extrabold border-none flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45"
          >
            <CheckCircle2 size={16} />
            {submitting ? "Validando PIN..." : "Validar PIN e Liberar"}
          </button>
        </div>
      </form>
    </div>
  );
};

export default ServiceEscrowPinModal;
