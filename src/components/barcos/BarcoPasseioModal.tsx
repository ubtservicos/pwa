import React from "react";
import {
  AlertTriangle,
  Clock,
  MapPin,
  MessageCircle,
  Minus,
  Phone,
  Plus,
  ShieldCheck,
  Ship,
  Sparkles,
  UserCheck,
  Users,
} from "lucide-react";
import {
  calculateBarcoBookingPrice,
  evaluateBarcoAdvanceWindow,
  formatBarcoBrl,
  formatBarcoCancellationPolicySummary,
  getBoatTypeEmoji,
  getBoatTypeLabel,
  resolveBoardingPointAddress,
  type BarcoEmbarcacaoRow,
  type BarcoRoteiroCombo,
  type BarcoRoteiroRow,
} from "@/lib/barcosCatalog";
import BarcoStepModalShell from "./BarcoStepModalShell";

export interface CaptainContactSummary {
  nome: string;
  telefone: string | null;
}

export interface SlotOccupancySummary {
  booked_passengers: number;
  has_private_group: boolean;
  has_partial_bookings: boolean;
  active_bookings: number;
}

interface BarcoPasseioModalProps {
  route: BarcoRoteiroRow;
  boat: BarcoEmbarcacaoRow | null;
  captain?: CaptainContactSummary;
  step: 1 | 2 | 3;
  onStepChange: (nextStep: 1 | 2 | 3) => void;
  onClose: () => void;
  minDateIso: string;
  bookingDate: string;
  onDateChange: (val: string) => void;
  bookingTime: string;
  onTimeChange: (val: string) => void;
  slotOccupancy: SlotOccupancySummary;
  loadingOccupancy: boolean;
  quorum: {
    remainingSeats: number;
    quorumMet: boolean;
    missingForMin: number;
    isFull: boolean;
  } | null;
  advanceWindow: {
    allowed: boolean;
    reason?: string;
    minHours: number;
  };
  priceMode: "individual" | "combo" | "grupo_fechado";
  onPriceModeChange: (mode: "individual" | "combo" | "grupo_fechado") => void;
  indivQty: number;
  onIndivQtyChange: (qty: number) => void;
  activeCombos: BarcoRoteiroCombo[];
  selectedCombo: BarcoRoteiroCombo | null;
  onSelectComboId: (id: string) => void;
  bookingNotes: string;
  onBookingNotesChange: (val: string) => void;
  priceSummary: {
    passengersCount: number;
    totalBruto: number;
    savingsAmount: number;
    savingsPercent: number;
  } | null;
  creatingBooking: boolean;
  onConfirmAndPay: () => void;
}

export const BarcoPasseioModal: React.FC<BarcoPasseioModalProps> = ({
  route,
  boat,
  captain,
  step,
  onStepChange,
  onClose,
  minDateIso,
  bookingDate,
  onDateChange,
  bookingTime,
  onTimeChange,
  slotOccupancy,
  loadingOccupancy,
  quorum,
  advanceWindow,
  priceMode,
  onPriceModeChange,
  indivQty,
  onIndivQtyChange,
  activeCombos,
  selectedCombo,
  onSelectComboId,
  bookingNotes,
  onBookingNotesChange,
  priceSummary,
  creatingBooking,
  onConfirmAndPay,
}) => {
  const boardingAddress = resolveBoardingPointAddress(route.ponto_embarque, boat);
  const captainName = captain?.nome || "Comandante Credenciado UBT";
  const contactPhone = String(boat?.contato_confirmacao || captain?.telefone || "").trim();
  const phoneDigits = contactPhone.replace(/\D+/g, "");
  const waHref = phoneDigits
    ? `https://wa.me/${phoneDigits.startsWith("55") ? phoneDigits : `55${phoneDigits}`}`
    : null;
  const photos = Array.isArray(boat?.fotos_urls) ? boat.fotos_urls.filter(Boolean) : [];
  const durationHours = Math.max(1, Math.round((route.duracao_minutos || 240) / 60));

  const step2BlockedReason = slotOccupancy.has_private_group
    ? "Esta saída já está reservada como Grupo Fechado. Escolha outro horário ou data."
    : !advanceWindow.allowed
      ? advanceWindow.reason || "Prazo mínimo de antecedência não atendido para este horário."
      : quorum && priceSummary && priceSummary.passengersCount > quorum.remainingSeats
        ? `Restam apenas ${quorum.remainingSeats} vaga(s) nesta saída.`
        : null;

  const modeLabel =
    priceMode === "combo"
      ? selectedCombo?.nome || "Combo"
      : priceMode === "grupo_fechado"
        ? "Grupo Fechado (Privativo)"
        : "Individual";

  const footer = (
    <div className="space-y-2">
      {step === 2 && step2BlockedReason && (
        <p className="text-[11px] font-semibold text-amber-200 m-0 leading-snug">
          {step2BlockedReason}
        </p>
      )}
      <div className="flex items-center justify-between gap-3">
        <div>
          <span className="text-[10px] text-zinc-400 block">
            {step === 1
              ? "A partir de"
              : `Total (${priceSummary?.passengersCount || 1} pax)`}
          </span>
          <strong
            data-testid="barcos-booking-total-price"
            className="font-mono text-lg font-extrabold text-[#00E676]"
          >
            {formatBarcoBrl(priceSummary?.totalBruto || route.preco_individual || 0)}
          </strong>
        </div>

        {step === 1 && (
          <button
            type="button"
            data-testid="barcos-passeio-next-btn"
            onClick={() => onStepChange(2)}
            className="px-5 h-11 rounded-xl bg-[#00E676] hover:bg-[#00d46a] text-[#09090B] font-sans text-xs font-extrabold border-0 cursor-pointer"
          >
            Escolher Data e Horário →
          </button>
        )}

        {step === 2 && (
          <button
            type="button"
            data-testid="barcos-passeio-next-btn"
            disabled={Boolean(step2BlockedReason)}
            onClick={() => onStepChange(3)}
            className="px-5 h-11 rounded-xl bg-[#00E676] hover:bg-[#00d46a] text-[#09090B] font-sans text-xs font-extrabold border-0 cursor-pointer disabled:opacity-45"
          >
            Revisar Reserva →
          </button>
        )}

        {step === 3 && (
          <button
            type="button"
            data-testid="barcos-booking-confirm-pay-btn"
            disabled={creatingBooking || Boolean(step2BlockedReason)}
            onClick={onConfirmAndPay}
            className="px-5 h-11 rounded-xl bg-[#00E676] hover:bg-[#00d46a] text-[#09090B] font-sans text-xs font-extrabold border-0 cursor-pointer disabled:opacity-45"
          >
            {creatingBooking ? "Reservando..." : "Ir para Pagamento"}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <BarcoStepModalShell
      testId="barcos-passeio-modal"
      categoryBadge="Passeio Náutico"
      title={route.titulo}
      subtitle={`Embarque: ${route.ponto_embarque} · ${route.min_passageiros}–${route.max_passageiros} pax`}
      step={step}
      totalSteps={3}
      onBack={() => onStepChange(step === 3 ? 2 : 1)}
      onClose={onClose}
      footer={footer}
    >
      {/* ETAPA 1 — CONHECENDO O PASSEIO */}
      {step === 1 && (
        <div data-testid="barcos-passeio-step-1" className="space-y-3.5 text-xs">
          {photos.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
              {photos.map((url, idx) => (
                <img
                  key={`boat-photo-${idx}`}
                  src={url}
                  alt={`${boat?.nome_embarcacao || "Embarcação"} foto ${idx + 1}`}
                  className="w-44 h-28 rounded-2xl object-cover border border-zinc-800 shrink-0"
                />
              ))}
            </div>
          )}

          {/* Embarcação, Duração e Lotação */}
          <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] uppercase tracking-wider font-bold text-zinc-400 flex items-center gap-1">
                <Ship size={11} className="text-[#00E676]" /> Embarcação &amp; Lotação
              </span>
              <span className="text-[11px] font-mono text-zinc-300 inline-flex items-center gap-1">
                <Clock size={11} className="text-zinc-500" /> ~{durationHours}h
              </span>
            </div>
            <p className="text-sm font-extrabold text-white m-0">
              {boat
                ? `${getBoatTypeEmoji(boat.tipo_embarcacao)} ${boat.nome_embarcacao}`
                : "Embarcação Credenciada UBT"}
            </p>
            <p className="text-[11px] text-zinc-400 m-0 flex items-center gap-1.5 flex-wrap">
              <span>{boat ? getBoatTypeLabel(boat.tipo_embarcacao) : "Náutico"}</span>
              <span>·</span>
              <span className="inline-flex items-center gap-1">
                <Users size={11} /> Mín. {route.min_passageiros} – Máx. {route.max_passageiros} pax
              </span>
            </p>
          </div>

          {/* Paradas do Roteiro */}
          {Array.isArray(route.paradas) && route.paradas.length > 0 && (
            <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-1.5">
              <span className="text-[10px] uppercase tracking-wider font-bold text-zinc-400 block">
                Paradas do Roteiro
              </span>
              <p className="text-xs font-semibold text-zinc-100 m-0 leading-relaxed">
                {route.paradas.map((p) => p.nome).join(" → ")}
              </p>
            </div>
          )}

          {/* Itens Inclusos */}
          {Array.isArray(route.itens_inclusos) && route.itens_inclusos.length > 0 && (
            <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-2">
              <span className="text-[10px] uppercase tracking-wider font-bold text-zinc-400 block">
                Itens Inclusos
              </span>
              <div className="flex flex-wrap gap-1.5">
                {route.itens_inclusos.map((item) => (
                  <span
                    key={`p1-inc-${item}`}
                    className="px-2.5 py-1 rounded-full bg-[#00E676]/10 border border-[#00E676]/30 text-[#00E676] text-[11px] font-bold"
                  >
                    ✓ {item}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Endereço Exato de Embarque */}
          <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-1">
            <span className="text-[10px] uppercase tracking-wider font-bold text-zinc-400 flex items-center gap-1">
              <MapPin size={11} className="text-[#00E676]" /> Endereço exato de embarque
            </span>
            <p className="text-xs font-bold text-white m-0 leading-relaxed">{boardingAddress}</p>
          </div>

          {/* Marinheiro / Empresa + Ligar / WhatsApp */}
          <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-2.5">
            <div>
              <span className="text-[10px] uppercase tracking-wider font-bold text-zinc-400 flex items-center gap-1">
                <UserCheck size={11} className="text-[#00E676]" /> Marinheiro / Empresa
              </span>
              <p className="text-sm font-extrabold text-white m-0 mt-0.5">{captainName}</p>
            </div>
            <div className="pt-2 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs font-bold text-zinc-200">
                {contactPhone || "Contato liberado na reserva"}
              </span>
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

      {/* ETAPA 2 — DATA, HORÁRIO & MODALIDADE DE PREÇO */}
      {step === 2 && (
        <div data-testid="barcos-passeio-step-2" className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5">
            <label className="block space-y-1">
              <span className="text-xs font-bold text-zinc-300">Data</span>
              <input
                data-testid="barcos-booking-date-input"
                type="date"
                min={minDateIso}
                value={bookingDate}
                onChange={(e) => onDateChange(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-bold text-zinc-300">Horário de Saída</span>
              <select
                data-testid="barcos-booking-time-select"
                value={bookingTime}
                onChange={(e) => onTimeChange(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs font-mono text-white outline-none"
              >
                {(route.horarios_saida?.length ? route.horarios_saida : ["09:00"]).map((h) => {
                  const slotCheck = evaluateBarcoAdvanceWindow(
                    bookingDate,
                    h,
                    boat?.prazo_antecedencia_horas,
                  );
                  return (
                    <option key={h} value={h}>
                      {h}
                      {!slotCheck.allowed ? ` (encerrado · mín. ${slotCheck.minHours}h)` : ""}
                    </option>
                  );
                })}
              </select>
            </label>
          </div>

          {!advanceWindow.allowed && (
            <div
              data-testid="barcos-advance-cutoff-warning"
              className="rounded-xl bg-amber-400/10 border border-amber-400/40 px-3.5 py-2.5 text-xs text-amber-200 flex items-start gap-2"
            >
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              <span>{advanceWindow.reason}</span>
            </div>
          )}

          {quorum && (
            <div
              data-testid="barcos-booking-quorum-banner"
              className={`rounded-xl px-3.5 py-2.5 text-xs border flex items-center justify-between gap-2 ${
                slotOccupancy.has_private_group || quorum.isFull
                  ? "bg-rose-500/10 border-rose-500/40 text-rose-200"
                  : quorum.quorumMet
                    ? "bg-[#00E676]/10 border-[#00E676]/35 text-[#00E676]"
                    : "bg-amber-400/10 border-amber-400/35 text-amber-200"
              }`}
            >
              <span className="font-bold">
                {loadingOccupancy
                  ? "Consultando vagas..."
                  : slotOccupancy.has_private_group
                    ? "Saída lotada (Grupo Fechado)"
                    : `${quorum.remainingSeats} vaga(s) restante(s)`}
              </span>
              <span className="text-[11px]">
                {quorum.quorumMet
                  ? "Mínimo confirmado ✅"
                  : `Faltam ${quorum.missingForMin} para mínimo`}
              </span>
            </div>
          )}

          <div className="space-y-2">
            <span className="text-xs font-extrabold text-zinc-200 block">
              Modalidade de Preço
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {route.aceita_individual && (
                <button
                  type="button"
                  data-testid="barcos-mode-individual"
                  onClick={() => onPriceModeChange("individual")}
                  className={`py-2.5 px-2 rounded-xl text-xs font-sans font-extrabold border cursor-pointer ${
                    priceMode === "individual"
                      ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                      : "bg-[#09090B] text-zinc-300 border-zinc-800"
                  }`}
                >
                  Individual
                </button>
              )}
              {activeCombos.length > 0 && (
                <button
                  type="button"
                  data-testid="barcos-mode-combo"
                  onClick={() => onPriceModeChange("combo")}
                  className={`py-2.5 px-2 rounded-xl text-xs font-sans font-extrabold border cursor-pointer ${
                    priceMode === "combo"
                      ? "bg-amber-400 text-zinc-950 border-amber-300"
                      : "bg-[#09090B] text-amber-200 border-amber-400/35"
                  }`}
                >
                  ✨ Combo
                </button>
              )}
              {route.aceita_grupo_fechado && (
                <button
                  type="button"
                  data-testid="barcos-mode-grupo_fechado"
                  disabled={slotOccupancy.has_partial_bookings || slotOccupancy.has_private_group}
                  onClick={() => onPriceModeChange("grupo_fechado")}
                  className={`py-2.5 px-2 rounded-xl text-xs font-sans font-extrabold border cursor-pointer disabled:opacity-40 ${
                    priceMode === "grupo_fechado"
                      ? "bg-sky-400 text-zinc-950 border-sky-300"
                      : "bg-[#09090B] text-sky-200 border-sky-400/35"
                  }`}
                >
                  Grupo Fechado
                </button>
              )}
            </div>
          </div>

          {priceMode === "individual" && (
            <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 flex items-center justify-between">
              <div>
                <p className="text-xs font-extrabold text-white m-0">Quantidade de Passageiros</p>
                <p className="text-[11px] text-zinc-400 m-0">
                  {formatBarcoBrl(route.preco_individual)} por pessoa
                </p>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  data-testid="barcos-indiv-minus"
                  onClick={() => onIndivQtyChange(Math.max(1, indivQty - 1))}
                  className="w-8 h-8 rounded-lg bg-zinc-900 border border-zinc-700 text-white flex items-center justify-center cursor-pointer"
                >
                  <Minus size={14} />
                </button>
                <span
                  data-testid="barcos-indiv-qty"
                  className="font-mono text-base font-extrabold text-white w-6 text-center"
                >
                  {indivQty}
                </span>
                <button
                  type="button"
                  data-testid="barcos-indiv-plus"
                  onClick={() =>
                    onIndivQtyChange(
                      Math.min(quorum?.remainingSeats || route.max_passageiros, indivQty + 1),
                    )
                  }
                  className="w-8 h-8 rounded-lg bg-zinc-900 border border-zinc-700 text-white flex items-center justify-center cursor-pointer"
                >
                  <Plus size={14} />
                </button>
              </div>
            </div>
          )}

          {priceMode === "combo" && (
            <div className="space-y-2">
              {activeCombos.map((c) => {
                const calc = calculateBarcoBookingPrice({
                  mode: "combo",
                  precoIndividual: route.preco_individual,
                  combo: c,
                });
                const chosen = (selectedCombo?.id || "") === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    data-testid={`barcos-combo-option-${c.id}`}
                    onClick={() => onSelectComboId(c.id)}
                    className={`w-full text-left rounded-xl p-3 border cursor-pointer transition ${
                      chosen
                        ? "bg-amber-400/15 border-amber-400"
                        : "bg-[#09090B] border-zinc-800"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-white">
                        <Sparkles size={12} className="inline mr-1 text-amber-300" />
                        {c.nome} ({c.qtd_passageiros} passageiros)
                      </span>
                      <strong className="font-mono text-sm text-amber-300">
                        {formatBarcoBrl(c.preco_bruto)}
                      </strong>
                    </div>
                    {calc.savingsAmount > 0 && (
                      <p className="text-[11px] font-mono font-bold text-[#00E676] m-0 mt-1">
                        Economize {formatBarcoBrl(calc.savingsAmount)} · {calc.savingsPercent}% OFF
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {priceMode === "grupo_fechado" && (
            <div className="rounded-xl bg-sky-500/10 border border-sky-500/35 p-3.5 text-xs text-sky-100 space-y-1">
              <p className="font-extrabold m-0">
                Embarcação Privativa (até {route.max_passageiros} passageiros)
              </p>
              <p className="text-[11px] text-sky-200/80 m-0">
                Reserva exclusiva da embarcação para o seu grupo nesta saída.
              </p>
            </div>
          )}

          <label className="block space-y-1">
            <span className="text-xs font-bold text-zinc-300">Observações (opcional)</span>
            <input
              type="text"
              value={bookingNotes}
              onChange={(e) => onBookingNotesChange(e.target.value)}
              placeholder="Ex.: Crianças a bordo, equipamento de mergulho..."
              className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
            />
          </label>
        </div>
      )}

      {/* ETAPA 3 — REVISÃO, CANCELAMENTO & ESCROW */}
      {step === 3 && (
        <div data-testid="barcos-passeio-step-3" className="space-y-3.5 text-xs">
          <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-4 space-y-2">
            <p className="text-[11px] uppercase tracking-wider font-extrabold text-zinc-400 m-0">
              Resumo da Reserva
            </p>
            <div className="flex justify-between gap-2">
              <span className="text-zinc-400">Roteiro</span>
              <span className="font-bold text-white text-right">{route.titulo}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-zinc-400">Data e horário</span>
              <span className="font-mono font-bold text-white">
                {bookingDate} às {bookingTime}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-zinc-400">Modalidade</span>
              <span className="font-bold text-white text-right">{modeLabel}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-zinc-400">Passageiros</span>
              <span className="font-mono font-bold text-white">
                {priceSummary?.passengersCount || 1} pax
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-zinc-400">Embarque</span>
              <span className="font-semibold text-zinc-200 text-right">{boardingAddress}</span>
            </div>
            {bookingNotes.trim() && (
              <div className="flex justify-between gap-2">
                <span className="text-zinc-400">Observações</span>
                <span className="text-zinc-200 text-right">{bookingNotes.trim()}</span>
              </div>
            )}
            <div className="pt-2 border-t border-zinc-800 flex justify-between items-center">
              <span className="font-bold text-zinc-200">Total a pagar</span>
              <strong className="font-mono text-base font-extrabold text-[#00E676]">
                {formatBarcoBrl(priceSummary?.totalBruto || 0)}
              </strong>
            </div>
          </div>

          <div
            data-testid="barcos-booking-cancel-policy"
            className="rounded-2xl bg-[#09090B] border border-zinc-800 p-3.5 text-[11px] text-zinc-300 space-y-1.5"
          >
            <p className="font-extrabold text-white m-0 inline-flex items-center gap-1.5">
              <ShieldCheck size={13} className="text-[#00E676]" />
              Política de Cancelamento
            </p>
            <p className="m-0 leading-relaxed text-zinc-300">
              {formatBarcoCancellationPolicySummary(boat)}
            </p>
            <p className="m-0 leading-relaxed text-sky-300 font-semibold">
              Mau tempo / Mar revolto: reagendamento sem custo ou reembolso de 100%.
            </p>
          </div>

          <div
            data-testid="barcos-passeio-escrow-badge"
            className="rounded-2xl bg-amber-400/10 border border-amber-400/40 px-3.5 py-2.5 text-xs text-amber-200 font-bold"
          >
            🔒 Pagamento retido · Liberação no embarque via PIN
          </div>
        </div>
      )}
    </BarcoStepModalShell>
  );
};

export default BarcoPasseioModal;
