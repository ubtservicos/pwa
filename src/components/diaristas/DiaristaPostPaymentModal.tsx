import React, { useState } from "react";
import { Calendar, Check, CheckCircle2, Copy, Lock, MapPin, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { formatBrlDiarista } from "@/lib/diaristasSizing";
import DiaristaStepModalShell from "./DiaristaStepModalShell";

export interface DiaristaPostPaymentInfo {
  agendamentoId: string;
  diaristaNome: string;
  diaristaTelefone?: string | null;
  dataLabel: string;
  horaLabel: string;
  endereco: string;
  faixaTitulo: string;
  valorTotal: number;
  checkinPin: string | null;
}

export interface DiaristaPostPaymentModalProps {
  info: DiaristaPostPaymentInfo | null;
  onClose: () => void;
  onGoToAgendamentos: (agendamentoId: string) => void;
}

export const DiaristaPostPaymentModal: React.FC<DiaristaPostPaymentModalProps> = ({
  info,
  onClose,
  onGoToAgendamentos,
}) => {
  const [copied, setCopied] = useState(false);

  if (!info) return null;

  const pinDisplay =
    info.checkinPin && /^\d{4}$/.test(info.checkinPin) ? info.checkinPin : "----";

  const handleCopyPin = () => {
    if (!info.checkinPin) return;
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(info.checkinPin).catch(() => {});
    }
    setCopied(true);
    toast.success("PIN de check-in copiado!");
    setTimeout(() => setCopied(false), 2500);
  };

  const cleanPhone = String(info.diaristaTelefone || "").replace(/\D/g, "");
  const whatsappUrl = cleanPhone
    ? `https://wa.me/${cleanPhone.startsWith("55") ? cleanPhone : `55${cleanPhone}`}?text=${encodeURIComponent(
        `Olá ${info.diaristaNome}! Acabei de confirmar e pagar meu agendamento na UBT para ${info.dataLabel} às ${info.horaLabel}.`,
      )}`
    : null;

  return (
    <DiaristaStepModalShell
      testId="diarista-post-payment-modal"
      title="Pagamento Protegido & Agendamento Confirmado!"
      subtitle={`${info.diaristaNome} · ${info.faixaTitulo}`}
      categoryBadge="Diaristas · Pago (Retido)"
      categoryBadgeClassName="bg-[#00E676]/15 border-[#00E676]/40 text-[#00E676]"
      onClose={onClose}
      footer={
        <div className="space-y-2">
          {whatsappUrl && (
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="diarista-post-payment-whatsapp"
              className="w-full py-3 rounded-2xl bg-zinc-900 hover:bg-zinc-800 border border-[#00E676]/40 text-[#00E676] text-xs font-extrabold flex items-center justify-center gap-2 no-underline"
            >
              <MessageCircle size={15} />
              WhatsApp da Diarista
            </a>
          )}
          <button
            type="button"
            data-testid="diarista-post-payment-track-btn"
            onClick={() => onGoToAgendamentos(info.agendamentoId)}
            className="w-full py-3.5 rounded-2xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] text-sm font-black border-0 cursor-pointer"
          >
            Acompanhar em Meus Agendamentos
          </button>
        </div>
      }
    >
      {/* Confirmação + Selo Escrow */}
      <div className="rounded-2xl bg-[#00E676]/10 border border-[#00E676]/35 p-4 text-center space-y-2">
        <div className="mx-auto w-11 h-11 rounded-full bg-[#00E676]/20 border border-[#00E676]/40 flex items-center justify-center text-[#00E676]">
          <CheckCircle2 size={24} />
        </div>
        <p className="text-sm font-extrabold text-white m-0">
          Valor recebido: {formatBrlDiarista(info.valorTotal)}
        </p>
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#09090B] border border-amber-400/40 text-[11px] font-extrabold text-amber-300">
          <Lock size={12} />
          🔒 Pagamento retido até confirmação do PIN no check-in
        </div>
      </div>

      {/* Card PIN de 4 dígitos */}
      <div
        data-testid="diarista-post-payment-pin-card"
        className="rounded-2xl bg-[#09090B] border border-[#00E676]/40 p-4 text-center space-y-2.5"
      >
        <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
          Seu PIN de Check-in (4 dígitos)
        </div>
        <div
          data-testid="diarista-post-payment-pin-value"
          className="font-mono text-4xl font-black tracking-[0.35em] text-[#00E676] pl-[0.35em]"
        >
          {pinDisplay}
        </div>
        <p className="text-xs text-zinc-300 leading-relaxed m-0">
          Informe este PIN para <strong className="text-white">{info.diaristaNome}</strong>{" "}
          <strong className="text-amber-300">somente na chegada dela ao imóvel (check-in)</strong> para iniciar o serviço e liberar o pagamento.
        </p>
        <button
          type="button"
          data-testid="diarista-post-payment-copy-pin"
          onClick={handleCopyPin}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-bold text-white cursor-pointer"
        >
          {copied ? <Check size={14} className="text-[#00E676]" /> : <Copy size={14} />}
          {copied ? "PIN Copiado" : "Copiar PIN"}
        </button>
      </div>

      {/* Resumo de Data & Endereço */}
      <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-2 text-xs text-zinc-300">
        <div className="flex items-center gap-2">
          <Calendar size={14} className="text-[#00E676] shrink-0" />
          <span>
            <strong className="text-white">{info.dataLabel}</strong> às{" "}
            <strong className="text-white">{info.horaLabel}</strong>
          </span>
        </div>
        <div className="flex items-start gap-2">
          <MapPin size={14} className="text-[#00E676] shrink-0 mt-0.5" />
          <span className="leading-relaxed">{info.endereco}</span>
        </div>
      </div>
    </DiaristaStepModalShell>
  );
};

export default DiaristaPostPaymentModal;
