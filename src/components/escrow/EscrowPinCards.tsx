import React, { useState } from "react";
import { Check, CheckCircle2, Copy, KeyRound, Lock, ShieldCheck } from "lucide-react";
import type { EscrowServiceVertical } from "@/lib/escrowPin";

export const EscrowCheckoutNotice: React.FC<{ className?: string }> = ({ className = "" }) => (
  <div
    data-testid="escrow-checkout-notice"
    className={`rounded-2xl px-3.5 py-2.5 bg-amber-500/12 border border-amber-400/40 flex items-center gap-2.5 ${className}`}
  >
    <Lock size={16} className="text-amber-300 shrink-0" />
    <p className="font-sans text-[12px] font-semibold text-amber-100 leading-snug m-0">
      🔒 Pagamento retido · Liberação somente após informar o PIN ao prestador
    </p>
  </div>
);

interface TomadorEscrowPinCardProps {
  pin: string | null | undefined;
  vertical: EscrowServiceVertical;
  amountLabel?: string;
  className?: string;
}

export const TomadorEscrowPinCard: React.FC<TomadorEscrowPinCardProps> = ({
  pin,
  vertical,
  amountLabel,
  className = "",
}) => {
  const [copied, setCopied] = useState(false);
  const cleanPin = String(pin || "").replace(/\D/g, "").slice(0, 4);
  const legend =
    vertical === "ambulante"
      ? "Informe este PIN de 4 dígitos ao ambulante somente ao receber seu pedido."
      : "Informe este PIN de 4 dígitos ao motorista para concluir a corrida e liberar o pagamento.";

  const handleCopy = async () => {
    if (!cleanPin) return;
    try {
      await navigator.clipboard.writeText(cleanPin);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // fallback noop
    }
  };

  return (
    <section
      data-testid="tomador-escrow-pin-card"
      className={`rounded-3xl p-5 bg-[#121215] border-2 border-amber-400/55 shadow-2xl space-y-4 ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span
          data-testid="tomador-escrow-held-badge"
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-400/45 font-sans text-[11px] font-extrabold text-amber-200"
        >
          <Lock size={12} />
          🔒 Pagamento retido · Liberação via PIN
        </span>
        {amountLabel && (
          <span className="font-sans text-[13px] font-extrabold text-[#00E676]">
            {amountLabel}
          </span>
        )}
      </div>

      <div className="rounded-2xl bg-[#09090B] border border-zinc-800 py-5 px-4 text-center">
        <p className="font-sans text-[11px] font-bold uppercase tracking-widest text-zinc-400 m-0">
          Seu PIN de Segurança
        </p>
        <div
          data-testid="tomador-escrow-pin-value"
          className="mt-2 font-mono text-[40px] font-black tracking-[0.35em] text-[#00E676] leading-none select-all"
        >
          {cleanPin || "••••"}
        </div>
        {cleanPin && (
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-zinc-900 border border-zinc-700 hover:border-[#00E676]/60 text-zinc-100 font-sans text-[12px] font-bold cursor-pointer transition-colors"
          >
            {copied ? <Check size={14} className="text-[#00E676]" /> : <Copy size={14} />}
            {copied ? "PIN copiado!" : "Copiar PIN"}
          </button>
        )}
      </div>

      <p className="font-sans text-[13px] text-zinc-200 text-center leading-relaxed m-0">
        {legend}
      </p>

      <div className="flex items-center justify-center gap-2 text-[12px] font-sans text-amber-300 font-semibold">
        <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
        Aguardando validação do PIN pelo prestador...
      </div>
    </section>
  );
};

export const TomadorEscrowReleasedBadge: React.FC<{ className?: string }> = ({
  className = "",
}) => (
  <span
    data-testid="tomador-escrow-released-badge"
    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#00E676]/15 border border-[#00E676]/45 font-sans text-[12px] font-extrabold text-[#00E676] ${className}`}
  >
    <CheckCircle2 size={14} />
    ✅ Pagamento liberado
  </span>
);

interface PrestadorEscrowHeldCardProps {
  vertical: EscrowServiceVertical;
  amountLabel?: string;
  onOpenPinModal: () => void;
  className?: string;
}

export const PrestadorEscrowHeldCard: React.FC<PrestadorEscrowHeldCardProps> = ({
  vertical,
  amountLabel,
  onOpenPinModal,
  className = "",
}) => {
  const guidance =
    vertical === "ambulante"
      ? "O pagamento do cliente já foi confirmado e está retido em garantia. Peça o PIN de 4 dígitos ao entregar o pedido para concluir e liberar seu repasse."
      : "O pagamento do passageiro já foi confirmado e está retido em garantia. Peça o PIN de 4 dígitos no celular do passageiro para concluir a corrida e liberar seu repasse.";

  return (
    <section
      data-testid="prestador-escrow-held-card"
      className={`rounded-3xl p-5 bg-[#121215] border-2 border-amber-400/55 shadow-2xl space-y-4 text-left ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span
          data-testid="prestador-escrow-held-badge"
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-400/45 font-sans text-[11px] font-extrabold text-amber-200"
        >
          <Lock size={12} />
          🔒 Pagamento retido · Aguardando PIN
        </span>
        {amountLabel && (
          <span className="font-sans text-[13px] font-extrabold text-[#00E676]">
            {amountLabel}
          </span>
        )}
      </div>

      <p className="font-sans text-[13px] text-zinc-200 leading-relaxed m-0">{guidance}</p>

      <button
        type="button"
        data-testid="escrow-open-pin-modal-btn"
        onClick={onOpenPinModal}
        className="w-full h-12 rounded-xl bg-[#00E676] hover:bg-[#00d46a] text-[#09090B] font-sans text-[14px] font-extrabold border-none flex items-center justify-center gap-2 shadow-lg cursor-pointer active:scale-[0.99] transition-all"
      >
        <KeyRound size={17} />
        Finalizar / Liberar com PIN
      </button>
    </section>
  );
};

export const PrestadorEscrowReleasedBadge: React.FC<{ className?: string }> = ({
  className = "",
}) => (
  <span
    data-testid="prestador-escrow-released-badge"
    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#00E676]/15 border border-[#00E676]/45 font-sans text-[12px] font-extrabold text-[#00E676] ${className}`}
  >
    <ShieldCheck size={14} />
    ✅ Repasse liberado via PIN
  </span>
);
