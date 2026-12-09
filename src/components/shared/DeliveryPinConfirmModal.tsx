import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, CheckCircle2, KeyRound, Loader2, ShieldCheck, X } from "lucide-react";

export interface DeliveryPinConfirmModalProps {
  isOpen: boolean;
  orderLabel?: string;
  addressLabel?: string | null;
  submitting?: boolean;
  errorMessage?: string | null;
  onClose: () => void;
  onConfirmPin: (pin: string) => void | Promise<void>;
}

export function DeliveryPinConfirmModal({
  isOpen,
  orderLabel,
  addressLabel,
  submitting = false,
  errorMessage = null,
  onClose,
  onConfirmPin,
}: DeliveryPinConfirmModalProps) {
  const [digits, setDigits] = useState<[string, string, string, string]>(["", "", "", ""]);
  const inputRefs = useRef<Array<HTMLInputElement | null>>([null, null, null, null]);

  useEffect(() => {
    if (!isOpen) return;
    setDigits(["", "", "", ""]);
    const t = window.setTimeout(() => {
      inputRefs.current[0]?.focus();
    }, 60);
    return () => window.clearTimeout(t);
  }, [isOpen]);

  if (!isOpen) return null;

  const pinValue = digits.join("");
  const isComplete = /^\d{4}$/.test(pinValue);

  const handleDigitChange = (index: number, raw: string) => {
    const clean = raw.replace(/\D/g, "");
    if (!clean) {
      setDigits((prev) => {
        const next = [...prev] as [string, string, string, string];
        next[index] = "";
        return next;
      });
      return;
    }

    // Se colou ou digitou vários dígitos de uma vez
    if (clean.length > 1) {
      const chars = clean.slice(0, 4).split("");
      const next: [string, string, string, string] = [
        chars[0] || "",
        chars[1] || "",
        chars[2] || "",
        chars[3] || "",
      ];
      setDigits(next);
      const focusIdx = Math.min(chars.length, 3);
      inputRefs.current[focusIdx]?.focus();
      return;
    }

    setDigits((prev) => {
      const next = [...prev] as [string, string, string, string];
      next[index] = clean[0];
      return next;
    });

    if (index < 3) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace" && !digits[index] && index > 0) {
      e.preventDefault();
      setDigits((prev) => {
        const next = [...prev] as [string, string, string, string];
        next[index - 1] = "";
        return next;
      });
      inputRefs.current[index - 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 4);
    if (!pasted) return;
    e.preventDefault();
    const chars = pasted.split("");
    setDigits([chars[0] || "", chars[1] || "", chars[2] || "", chars[3] || ""]);
    inputRefs.current[Math.min(chars.length, 3)]?.focus();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isComplete || submitting) return;
    void onConfirmPin(pinValue);
  };

  const modal = (
    <div
      data-testid="delivery-pin-confirm-modal"
      className="fixed inset-0 z-[10200] flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm"
      style={{ zIndex: 10200 }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="delivery-pin-modal-title"
    >
      <div className="w-full max-w-sm rounded-3xl bg-[#121215] border border-[#00E676]/45 shadow-2xl overflow-hidden text-white">
        <div className="px-5 py-4 border-b border-zinc-800 bg-[#09090B]/80 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-[#00E676]/15 border border-[#00E676]/40 flex items-center justify-center text-[#00E676] shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="delivery-pin-modal-title"
                className="text-base font-extrabold text-white m-0"
              >
                Código PIN da Entrega
              </h2>
              <p className="text-[11px] text-zinc-400 mt-0.5 mb-0">
                Solicite os 4 dígitos exibidos no celular do cliente.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Fechar validação de PIN"
            className="w-8 h-8 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {(orderLabel || addressLabel) && (
            <div className="rounded-2xl bg-[#09090B] border border-zinc-800 px-3.5 py-2.5 text-xs space-y-0.5">
              {orderLabel && <p className="font-bold text-white m-0">{orderLabel}</p>}
              {addressLabel && <p className="text-zinc-400 m-0 truncate">{addressLabel}</p>}
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-center gap-3">
              {[0, 1, 2, 3].map((idx) => (
                <input
                  key={idx}
                  ref={(el) => {
                    inputRefs.current[idx] = el;
                  }}
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="one-time-code"
                  maxLength={4}
                  data-testid={`delivery-pin-digit-${idx}`}
                  aria-label={`Dígito ${idx + 1} do PIN`}
                  disabled={submitting}
                  value={digits[idx]}
                  onChange={(e) => handleDigitChange(idx, e.target.value)}
                  onKeyDown={(e) => handleKeyDown(idx, e)}
                  onPaste={handlePaste}
                  className="w-14 h-16 rounded-2xl bg-[#09090B] border-2 border-zinc-700 focus:border-[#00E676] text-center font-mono text-3xl font-black text-[#00E676] outline-none transition"
                />
              ))}
            </div>
            <p className="text-center text-[11px] text-zinc-400 m-0 flex items-center justify-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-[#00E676]" />
              Proteção anti-disputa na entrega UBT
            </p>
          </div>

          {errorMessage && (
            <div
              data-testid="delivery-pin-error"
              className="rounded-xl bg-rose-500/15 border border-rose-500/40 px-3 py-2.5 text-xs font-semibold text-rose-200 flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          <div className="pt-1 flex items-center gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="h-12 px-4 rounded-2xl bg-[#09090B] border border-zinc-700 text-zinc-300 text-xs font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              data-testid="delivery-pin-submit-btn"
              disabled={!isComplete || submitting}
              className="flex-1 h-12 px-4 rounded-2xl bg-[#00E676] hover:bg-[#00d36b] disabled:opacity-45 text-[#09090B] border-0 font-extrabold text-xs uppercase tracking-wide inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Validando...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Confirmar Entrega com PIN</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  if (typeof document !== "undefined") {
    return createPortal(modal, document.body);
  }
  return modal;
}

export default DeliveryPinConfirmModal;
