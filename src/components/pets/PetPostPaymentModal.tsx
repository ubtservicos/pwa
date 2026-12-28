import React, { useState } from "react";
import { CheckCircle2, Copy, Lock, MessageCircle, PawPrint, X } from "lucide-react";
import { toast } from "sonner";
import { formatPetBrl } from "@/lib/petsCatalog";

export interface PetPostPaymentModalProps {
  open: boolean;
  kind: "pet_pedido" | "pet_servico";
  pin: string;
  providerName: string;
  providerWhatsapp?: string | null;
  totalAmount: number;
  summaryText: string;
  onClose: () => void;
  onGoToOrders: () => void;
}

export const PetPostPaymentModal: React.FC<PetPostPaymentModalProps> = ({
  open,
  kind,
  pin,
  providerName,
  providerWhatsapp,
  totalAmount,
  summaryText,
  onClose,
  onGoToOrders,
}) => {
  const [copied, setCopied] = useState(false);
  if (!open) return null;

  const cleanPin = String(pin || "----").slice(0, 4);
  const digits = cleanPin.padEnd(4, "•").split("");
  const releaseMoment = kind === "pet_pedido" ? "na entrega do pedido" : "no check-in do atendimento";

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(cleanPin);
      setCopied(true);
      toast.success("PIN de 4 dígitos copiado!");
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.info(`Seu PIN de 4 dígitos: ${cleanPin}`);
    }
  };

  const cleanPhone = String(providerWhatsapp || "").replace(/\D/g, "");
  const waMsg = encodeURIComponent(
    `Olá ${providerName}! Acabei de pagar pela UBT Serviços (${summaryText} · ${formatPetBrl(totalAmount)}). Combinamos os detalhes por aqui!`,
  );
  const waHref = cleanPhone
    ? `https://wa.me/${cleanPhone.startsWith("55") ? cleanPhone : `55${cleanPhone}`}?text=${waMsg}`
    : `https://wa.me/?text=${waMsg}`;

  return (
    <div
      data-testid="pet-post-payment-modal"
      className="fixed inset-0 z-[90] bg-black/85 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full sm:max-w-md max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#0D0D10] border border-emerald-500/40 p-5 space-y-4 shadow-2xl">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="m-0 text-base font-extrabold text-white">Pagamento Confirmado!</h2>
              <p className="m-0 text-xs text-emerald-300 font-semibold">
                🔒 Retido em Escrow UBT ({formatPetBrl(totalAmount)})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="w-8 h-8 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-2xl bg-amber-500/10 border border-amber-400/40 p-4 text-center space-y-2.5">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-300">
            <Lock className="w-3.5 h-3.5" />
            Seu Código PIN (informe {releaseMoment})
          </div>
          <div
            data-testid="pet-post-payment-pin-value"
            className="flex items-center justify-center gap-2"
          >
            {digits.map((d, i) => (
              <span
                key={i}
                className="w-12 h-14 rounded-xl bg-[#09090B] border-2 border-amber-400/70 flex items-center justify-center text-2xl font-mono font-black text-amber-300 shadow"
              >
                {d}
              </span>
            ))}
          </div>
          <p className="m-0 text-[11px] text-zinc-300 leading-relaxed">
            O repasse para <strong className="text-white">{providerName}</strong> só é liberado
            quando você informar estes 4 dígitos {releaseMoment}.
          </p>
          <button
            type="button"
            data-testid="pet-copy-pin-btn"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-400 text-zinc-950 text-xs font-extrabold hover:bg-amber-300"
          >
            <Copy className="w-3.5 h-3.5" />
            {copied ? "PIN Copiado!" : "Copiar PIN"}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="pet-post-payment-whatsapp-btn"
            className="flex items-center justify-center gap-2 py-3 px-3 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-extrabold hover:bg-emerald-500/25 no-underline"
          >
            <MessageCircle className="w-4 h-4" />
            Falar no WhatsApp
          </a>
          <button
            type="button"
            data-testid="pet-post-payment-orders-btn"
            onClick={onGoToOrders}
            className="flex items-center justify-center gap-2 py-3 px-3 rounded-xl bg-white text-zinc-950 text-xs font-extrabold hover:bg-zinc-200"
          >
            <PawPrint className="w-4 h-4" />
            Meus Pets & Pedidos
          </button>
        </div>
      </div>
    </div>
  );
};
