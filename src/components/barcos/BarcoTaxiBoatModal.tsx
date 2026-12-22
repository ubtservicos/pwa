import React from "react";
import {
  Clock,
  MapPin,
  MessageCircle,
  Minus,
  Phone,
  Plus,
  Radio,
  Ship,
  UserCheck,
} from "lucide-react";
import {
  estimateTaxiBoatSchedule,
  formatBarcoBrl,
  getBoatTypeEmoji,
  getBoatTypeLabel,
  resolveBoardingPointAddress,
  type BarcoEmbarcacaoRow,
  type BarcoRotaTarifaRow,
} from "@/lib/barcosCatalog";
import BarcoStepModalShell from "./BarcoStepModalShell";
import type { CaptainContactSummary } from "./BarcoPasseioModal";

export interface TaxiDetailSelectionData {
  boat: BarcoEmbarcacaoRow;
  routeTarifa?: BarcoRotaTarifaRow;
  origem: string;
  destino: string;
  amount: number;
  tempoEstimadoMin: number;
}

interface BarcoTaxiBoatModalProps {
  selection: TaxiDetailSelectionData;
  captain?: CaptainContactSummary;
  step: 1 | 2;
  onStepChange: (nextStep: 1 | 2) => void;
  onClose: () => void;
  minDateIso: string;
  quando: "agora" | "agendar";
  onQuandoChange: (val: "agora" | "agendar") => void;
  dataAgendada: string;
  onDataChange: (val: string) => void;
  horarioAgendado: string;
  onHorarioChange: (val: string) => void;
  pax: number;
  onPaxChange: (val: number) => void;
  notes: string;
  onNotesChange: (val: string) => void;
  creatingBooking: boolean;
  onConfirmAndPay: () => void;
}

export const BarcoTaxiBoatModal: React.FC<BarcoTaxiBoatModalProps> = ({
  selection,
  captain,
  step,
  onStepChange,
  onClose,
  minDateIso,
  quando,
  onQuandoChange,
  dataAgendada,
  onDataChange,
  horarioAgendado,
  onHorarioChange,
  pax,
  onPaxChange,
  notes,
  onNotesChange,
  creatingBooking,
  onConfirmAndPay,
}) => {
  const { boat, origem, destino, amount, tempoEstimadoMin } = selection;
  const maxPax = Math.max(1, Number(boat.capacidade_max_passageiros || 12));
  const safePax = Math.min(Math.max(1, pax), maxPax);

  const schedule = estimateTaxiBoatSchedule({
    quando,
    horarioAgendado,
    tempoEstimadoMin,
  });
  const boardingAddress = resolveBoardingPointAddress(origem, boat);
  const captainName = captain?.nome || "Comandante Credenciado UBT";
  const contactPhone = String(boat.contato_confirmacao || captain?.telefone || "").trim();
  const phoneDigits = contactPhone.replace(/\D+/g, "");
  const waHref = phoneDigits
    ? `https://wa.me/${phoneDigits.startsWith("55") ? phoneDigits : `55${phoneDigits}`}`
    : null;

  const footer = (
    <div className="flex items-center justify-between gap-3">
      <div>
        <span className="text-[10px] text-zinc-400 block">
          Preço fechado ({safePax} pax)
        </span>
        <strong className="font-mono text-lg font-extrabold text-[#00E676]">
          {formatBarcoBrl(amount)}
        </strong>
      </div>

      {step === 1 ? (
        <button
          type="button"
          data-testid="barcos-taxi-next-btn"
          onClick={() => onStepChange(2)}
          className="px-5 h-11 rounded-xl bg-[#00E676] hover:bg-[#00d46a] text-[#09090B] font-sans text-xs font-extrabold border-0 cursor-pointer"
        >
          Definir Embarque e Passageiros →
        </button>
      ) : (
        <button
          type="button"
          data-testid="barcos-taxi-detail-confirm-btn"
          disabled={creatingBooking}
          onClick={onConfirmAndPay}
          className="px-5 h-11 rounded-xl bg-[#00E676] hover:bg-[#00d46a] text-[#09090B] font-sans text-xs font-extrabold border-0 cursor-pointer disabled:opacity-50"
        >
          {creatingBooking ? "Preparando..." : "Confirmar e Pagar"}
        </button>
      )}
    </div>
  );

  return (
    <BarcoStepModalShell
      testId="barcos-taxi-detail-modal"
      categoryBadge="Táxi Boat"
      categoryBadgeClassName="bg-sky-500/15 border-sky-500/35 text-sky-200"
      title={`${origem} → ${destino}`}
      subtitle={`~${tempoEstimadoMin} min · ${boat.nome_embarcacao}`}
      step={step}
      totalSteps={2}
      onBack={() => onStepChange(1)}
      onClose={onClose}
      footer={footer}
    >
      {/* ETAPA 1 — FICHA COMPLETA DO TRECHO & COMANDANTE */}
      {step === 1 && (
        <div data-testid="barcos-taxi-step-1" className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2.5">
            <div
              data-testid="barcos-taxi-detail-embarque"
              className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-1"
            >
              <span className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold flex items-center gap-1">
                <Clock size={11} className="text-[#00E676]" /> Embarque estimado
              </span>
              <p className="font-mono text-sm font-extrabold text-white m-0">
                {schedule.boardingTimeLabel}
              </p>
            </div>
            <div
              data-testid="barcos-taxi-detail-desembarque"
              className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-1"
            >
              <span className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold flex items-center gap-1">
                <Clock size={11} className="text-sky-400" /> Desembarque estimado
              </span>
              <p className="font-mono text-sm font-extrabold text-sky-300 m-0">
                {schedule.disembarkTimeLabel}
              </p>
            </div>
          </div>

          <div
            data-testid="barcos-taxi-detail-endereco"
            className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-1"
          >
            <span className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold flex items-center gap-1">
              <MapPin size={11} className="text-[#00E676]" /> Endereço exato de saída
            </span>
            <p className="text-xs font-bold text-white m-0 leading-relaxed">
              {boardingAddress}
            </p>
          </div>

          <div
            data-testid="barcos-taxi-detail-boat"
            className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold flex items-center gap-1">
                <Ship size={11} className="text-sky-400" /> Embarcação
              </span>
              {boat.is_online && (
                <span className="px-2 py-0.5 rounded-full bg-[#00E676]/15 border border-[#00E676]/45 text-[#00E676] text-[10px] font-extrabold inline-flex items-center gap-1">
                  <Radio size={10} /> Online agora
                </span>
              )}
            </div>
            <p className="text-sm font-extrabold text-white m-0">
              {getBoatTypeEmoji(boat.tipo_embarcacao)} {boat.nome_embarcacao}
            </p>
            <p className="text-[11px] text-zinc-400 m-0">
              {getBoatTypeLabel(boat.tipo_embarcacao)} · Lotação até {maxPax} passageiros
            </p>
          </div>

          <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-2.5">
            <div data-testid="barcos-taxi-detail-captain">
              <span className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold flex items-center gap-1">
                <UserCheck size={11} className="text-[#00E676]" /> Marinheiro / Empresa
              </span>
              <p className="text-sm font-extrabold text-white m-0 mt-0.5">{captainName}</p>
            </div>

            <div
              data-testid="barcos-taxi-detail-contact"
              className="pt-2 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-2"
            >
              <div>
                <span className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold block">
                  Contato para confirmação
                </span>
                <span className="font-mono text-xs font-bold text-zinc-100">
                  {contactPhone || "Disponível após confirmação no chat/reserva"}
                </span>
              </div>
              {phoneDigits && (
                <div className="flex items-center gap-1.5">
                  <a
                    href={`tel:${phoneDigits}`}
                    className="px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-100 text-[11px] font-bold inline-flex items-center gap-1 no-underline"
                  >
                    <Phone size={11} /> Ligar
                  </a>
                  {waHref && (
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1.5 rounded-lg bg-[#00E676]/15 border border-[#00E676]/40 text-[#00E676] text-[11px] font-bold inline-flex items-center gap-1 no-underline"
                    >
                      <MessageCircle size={11} /> WhatsApp
                    </a>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ETAPA 2 — QUANDO, PASSAGEIROS & REVISÃO */}
      {step === 2 && (
        <div data-testid="barcos-taxi-step-2" className="space-y-4 text-xs">
          <div className="space-y-2">
            <span className="text-xs font-bold text-zinc-300 block">Quando embarcar?</span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="barcos-taxi-when-agora"
                onClick={() => onQuandoChange("agora")}
                className={`h-10 rounded-xl text-xs font-sans font-extrabold border cursor-pointer ${
                  quando === "agora"
                    ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                    : "bg-[#09090B] text-zinc-300 border-zinc-800"
                }`}
              >
                Embarcar Agora
              </button>
              <button
                type="button"
                data-testid="barcos-taxi-when-agendar"
                onClick={() => onQuandoChange("agendar")}
                className={`h-10 rounded-xl text-xs font-sans font-extrabold border cursor-pointer ${
                  quando === "agendar"
                    ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                    : "bg-[#09090B] text-zinc-300 border-zinc-800"
                }`}
              >
                Agendar Data/Hora
              </button>
            </div>
          </div>

          {quando === "agendar" && (
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <span className="text-[11px] font-bold text-zinc-400">Data</span>
                <input
                  data-testid="barcos-taxi-date-input"
                  type="date"
                  min={minDateIso}
                  value={dataAgendada}
                  onChange={(e) => onDataChange(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-bold text-zinc-400">Horário</span>
                <input
                  data-testid="barcos-taxi-time-input"
                  type="time"
                  value={horarioAgendado}
                  onChange={(e) => onHorarioChange(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs font-mono text-white outline-none"
                />
              </label>
            </div>
          )}

          {/* Previsão recalculada ao vivo */}
          <div
            data-testid="barcos-taxi-live-schedule"
            className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between gap-2"
          >
            <div>
              <span className="text-[10px] text-zinc-400 block">Embarque</span>
              <strong className="font-mono text-xs text-white">{schedule.boardingTimeLabel}</strong>
            </div>
            <div className="text-right">
              <span className="text-[10px] text-zinc-400 block">Desembarque previsto</span>
              <strong className="font-mono text-xs text-sky-300">
                {schedule.disembarkTimeLabel}
              </strong>
            </div>
          </div>

          {/* Stepper de passageiros respeitando lotação máxima */}
          <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 flex items-center justify-between">
            <div>
              <p className="text-xs font-extrabold text-white m-0">Passageiros</p>
              <p className="text-[11px] text-zinc-400 m-0">Máximo de {maxPax} nesta embarcação</p>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                data-testid="barcos-taxi-pax-minus"
                onClick={() => onPaxChange(Math.max(1, safePax - 1))}
                className="w-8 h-8 rounded-lg bg-zinc-900 border border-zinc-700 text-white flex items-center justify-center cursor-pointer"
              >
                <Minus size={14} />
              </button>
              <span
                data-testid="barcos-taxi-pax-value"
                className="font-mono text-base font-extrabold text-white w-6 text-center"
              >
                {safePax}
              </span>
              <button
                type="button"
                data-testid="barcos-taxi-pax-plus"
                onClick={() => onPaxChange(Math.min(maxPax, safePax + 1))}
                className="w-8 h-8 rounded-lg bg-zinc-900 border border-zinc-700 text-white flex items-center justify-center cursor-pointer"
              >
                <Plus size={14} />
              </button>
            </div>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-bold text-zinc-300">
              Observações (bagagens / referência no píer — opcional)
            </span>
            <input
              data-testid="barcos-taxi-notes-input"
              type="text"
              value={notes}
              onChange={(e) => onNotesChange(e.target.value)}
              placeholder="Ex.: 2 pranchas, próximo ao restaurante..."
              className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
            />
          </label>

          <div
            data-testid="barcos-taxi-escrow-badge"
            className="rounded-xl bg-amber-400/10 border border-amber-400/35 px-3 py-2.5 text-[11px] text-amber-200 font-bold"
          >
            🔒 Pagamento retido · Liberação no embarque via PIN
          </div>
        </div>
      )}
    </BarcoStepModalShell>
  );
};

export default BarcoTaxiBoatModal;
