import React, { useState } from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Lock,
  MapPin,
  MessageCircle,
} from "lucide-react";
import {
  BARCO_TIPO_SERVICO_LABELS,
  formatBarcoBrl,
  resolveBoardingPointAddress,
  type BarcoEmbarcacaoRow,
  type BarcoReservaRow,
} from "@/lib/barcosCatalog";
import BarcoStepModalShell from "./BarcoStepModalShell";
import type { CaptainContactSummary } from "./BarcoPasseioModal";

export interface PostPaymentBookingData extends BarcoReservaRow {
  boat?: BarcoEmbarcacaoRow | null;
  route_titulo?: string | null;
}

interface BarcoPostPaymentModalProps {
  booking: PostPaymentBookingData;
  captain?: CaptainContactSummary;
  onGoToMyBookings: () => void;
  onClose: () => void;
}

export const BarcoPostPaymentModal: React.FC<BarcoPostPaymentModalProps> = ({
  booking,
  captain,
  onGoToMyBookings,
  onClose,
}) => {
  const [copiedPin, setCopiedPin] = useState(false);
  const cleanPin = String(booking.delivery_pin || "").replace(/\D/g, "").slice(0, 4);
  const isEncomenda = booking.tipo_servico === "encomenda";
  const boardingAddress = resolveBoardingPointAddress(
    booking.origem_local || booking.boat?.ponto_embarque_principal || "Ubatuba",
    booking.boat,
  );
  const captainName = captain?.nome || "Comandante Credenciado UBT";
  const contactPhone = String(booking.boat?.contato_confirmacao || captain?.telefone || "").trim();
  const phoneDigits = contactPhone.replace(/\D+/g, "");
  const waHref = phoneDigits
    ? `https://wa.me/${phoneDigits.startsWith("55") ? phoneDigits : `55${phoneDigits}`}`
    : null;

  const handleCopyPin = async () => {
    if (!cleanPin) return;
    try {
      await navigator.clipboard?.writeText(cleanPin);
      setCopiedPin(true);
      window.setTimeout(() => setCopiedPin(false), 2500);
    } catch {
      // noop
    }
  };

  const footer = (
    <button
      type="button"
      data-testid="barcos-post-payment-go-bookings-btn"
      onClick={onGoToMyBookings}
      className="w-full h-11 rounded-xl bg-[#00E676] hover:bg-[#00d46a] text-[#09090B] font-sans text-sm font-extrabold border-0 cursor-pointer"
    >
      Acompanhar em Minhas Reservas
    </button>
  );

  return (
    <BarcoStepModalShell
      testId="barcos-post-payment-modal"
      categoryBadge={BARCO_TIPO_SERVICO_LABELS[booking.tipo_servico]}
      title="Pagamento Confirmado!"
      subtitle={`#${booking.codigo_curto || booking.id.slice(0, 6).toUpperCase()} · ${formatBarcoBrl(booking.valor_bruto)}`}
      onClose={onClose}
      zIndexClassName="z-[2260]"
      footer={footer}
    >
      <div className="space-y-4 text-xs">
        <div className="flex flex-col items-center text-center gap-1.5">
          <div className="w-12 h-12 rounded-2xl bg-[#00E676]/15 border border-[#00E676]/40 text-[#00E676] flex items-center justify-center">
            <CheckCircle2 size={26} />
          </div>
          <p className="text-sm font-extrabold text-white m-0">
            {booking.route_titulo ||
              `${booking.origem_local || "Ubatuba"} → ${booking.destino_local || ""}`}
          </p>
          <p className="text-[11px] text-zinc-400 m-0">
            {booking.boat?.nome_embarcacao || "Embarcação UBT"} · {captainName}
          </p>
        </div>

        {/* PIN de 4 dígitos em destaque */}
        <div className="rounded-2xl bg-[#09090B] border-2 border-[#00E676]/50 p-4 text-center space-y-2">
          <span className="text-[11px] uppercase tracking-widest font-extrabold text-[#00E676] inline-flex items-center gap-1.5">
            <KeyRound size={13} /> Seu PIN de Confirmação
          </span>
          <div
            data-testid="barcos-post-payment-pin"
            className="font-mono text-4xl font-black tracking-[0.35em] text-[#00E676] leading-none py-1 select-all"
          >
            {cleanPin || "••••"}
          </div>
          {cleanPin && (
            <button
              type="button"
              onClick={() => void handleCopyPin()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-900 border border-zinc-700 text-zinc-100 text-[11px] font-bold cursor-pointer"
            >
              {copiedPin ? <Check size={12} className="text-[#00E676]" /> : <Copy size={12} />}
              {copiedPin ? "PIN copiado!" : "Copiar PIN"}
            </button>
          )}
        </div>

        {/* Selo Escrow */}
        <div
          data-testid="barcos-post-payment-escrow-badge"
          className="rounded-xl bg-amber-400/10 border border-amber-400/40 px-3.5 py-2.5 text-[11px] text-amber-200 font-bold flex items-start gap-2"
        >
          <Lock size={14} className="shrink-0 mt-0.5 text-amber-300" />
          <span>
            🔒 Pagamento retido até confirmação do PIN{" "}
            {isEncomenda ? "na entrega do pacote." : "no embarque com o marinheiro."}
          </span>
        </div>

        {/* Endereço exato */}
        <div
          data-testid="barcos-post-payment-address"
          className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-1"
        >
          <span className="text-[10px] uppercase tracking-wider font-bold text-zinc-400 flex items-center gap-1">
            <MapPin size={11} className="text-[#00E676]" />
            {isEncomenda ? "Endereço para entrega do pacote" : "Endereço exato de embarque"}
          </span>
          <p className="text-xs font-bold text-white m-0 leading-relaxed">{boardingAddress}</p>
        </div>

        {/* Atalho WhatsApp do marinheiro */}
        {waHref && (
          <a
            data-testid="barcos-post-payment-whatsapp"
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full h-10 rounded-xl bg-[#00E676]/15 border border-[#00E676]/45 text-[#00E676] font-sans text-xs font-extrabold inline-flex items-center justify-center gap-2 no-underline"
          >
            <MessageCircle size={14} /> WhatsApp do marinheiro ({contactPhone})
          </a>
        )}
      </div>
    </BarcoStepModalShell>
  );
};

export default BarcoPostPaymentModal;
