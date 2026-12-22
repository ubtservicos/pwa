import React from "react";
import {
  AlertTriangle,
  Camera,
  Clock,
  MapPin,
  MessageCircle,
  Phone,
  Radio,
  Ruler,
  Ship,
  Trash2,
  UserCheck,
} from "lucide-react";
import {
  formatBarcoBrl,
  getBoatTypeEmoji,
  getBoatTypeLabel,
  resolveBoardingPointAddress,
  type BarcoEmbarcacaoRow,
  type BarcoRotaTarifaRow,
} from "@/lib/barcosCatalog";
import BarcoStepModalShell from "./BarcoStepModalShell";
import type { CaptainContactSummary } from "./BarcoPasseioModal";

export interface EncomendaSelectionData {
  boat: BarcoEmbarcacaoRow;
  routeTarifa?: BarcoRotaTarifaRow;
  origem: string;
  destino: string;
  amount: number;
  tempoEstimadoMin: number;
}

interface BarcoEncomendaModalProps {
  selection: EncomendaSelectionData;
  captain?: CaptainContactSummary;
  step: 1 | 2 | 3;
  onStepChange: (nextStep: 1 | 2 | 3) => void;
  onClose: () => void;
  descricao: string;
  onDescricaoChange: (val: string) => void;
  pesoKg: string;
  onPesoKgChange: (val: string) => void;
  compCm: string;
  onCompCmChange: (val: string) => void;
  largCm: string;
  onLargCmChange: (val: string) => void;
  altCm: string;
  onAltCmChange: (val: string) => void;
  fotos: string[];
  uploadingPhoto: boolean;
  onUploadPhotos: (files: FileList | null) => void;
  onRemovePhoto: (idx: number) => void;
  destNome: string;
  onDestNomeChange: (val: string) => void;
  destTel: string;
  onDestTelChange: (val: string) => void;
  selfPickup: boolean;
  onToggleSelfPickup: (checked: boolean) => void;
  validationError: string | null;
  onClearValidationError: () => void;
  creatingBooking: boolean;
  onTryAdvanceStep2: () => void;
  onSubmitEncomenda: () => void;
}

export const BarcoEncomendaModal: React.FC<BarcoEncomendaModalProps> = ({
  selection,
  captain,
  step,
  onStepChange,
  onClose,
  descricao,
  onDescricaoChange,
  pesoKg,
  onPesoKgChange,
  compCm,
  onCompCmChange,
  largCm,
  onLargCmChange,
  altCm,
  onAltCmChange,
  fotos,
  uploadingPhoto,
  onUploadPhotos,
  onRemovePhoto,
  destNome,
  onDestNomeChange,
  destTel,
  onDestTelChange,
  selfPickup,
  onToggleSelfPickup,
  validationError,
  onClearValidationError,
  creatingBooking,
  onTryAdvanceStep2,
  onSubmitEncomenda,
}) => {
  const { boat, origem, destino, amount, tempoEstimadoMin } = selection;
  const boardingAddress = resolveBoardingPointAddress(origem, boat);
  const captainName = captain?.nome || "Comandante Credenciado UBT";
  const contactPhone = String(boat.contato_confirmacao || captain?.telefone || "").trim();
  const phoneDigits = contactPhone.replace(/\D+/g, "");
  const waHref = phoneDigits
    ? `https://wa.me/${phoneDigits.startsWith("55") ? phoneDigits : `55${phoneDigits}`}`
    : null;

  const step2Missing: string[] = [];
  if (fotos.length === 0) step2Missing.push("1 foto do volume");
  if (
    !Number.isFinite(Number(compCm)) ||
    Number(compCm) <= 0 ||
    !Number.isFinite(Number(largCm)) ||
    Number(largCm) <= 0 ||
    !Number.isFinite(Number(altCm)) ||
    Number(altCm) <= 0
  ) {
    step2Missing.push("dimensões (C×L×A cm)");
  }
  if (!Number.isFinite(Number(pesoKg)) || Number(pesoKg) <= 0) step2Missing.push("peso (kg)");
  if (!descricao.trim()) step2Missing.push("descrição do conteúdo");

  const step3Missing: string[] = [];
  if (!destNome.trim()) step3Missing.push("nome do destinatário");
  if (!destTel.trim()) step3Missing.push("WhatsApp do destinatário");

  const footer = (
    <div data-testid="barcos-encomenda-sticky-footer" className="space-y-2">
      {step === 2 && (
        <p
          data-testid="barcos-encomenda-missing-hint"
          className={`text-[11px] m-0 leading-snug ${
            step2Missing.length > 0 ? "text-amber-200 font-semibold" : "text-[#00E676] font-bold"
          }`}
        >
          {step2Missing.length > 0
            ? `Pendente: ${step2Missing.join(" · ")}`
            : "Pacote conferido · Pronto para informar o destinatário ✓"}
        </p>
      )}
      {step === 3 && (
        <p
          data-testid="barcos-encomenda-missing-hint"
          className={`text-[11px] m-0 leading-snug ${
            step3Missing.length > 0 ? "text-amber-200 font-semibold" : "text-[#00E676] font-bold"
          }`}
        >
          {step3Missing.length > 0
            ? `Pendente: ${step3Missing.join(" · ")}`
            : `Pronto para enviar · ${origem} → ${destino}`}
        </p>
      )}

      <div className="flex items-center justify-between gap-3">
        <div>
          <span className="text-[10px] text-zinc-400 block">Tarifa fechada</span>
          <strong className="font-mono text-lg font-extrabold text-amber-300">
            {formatBarcoBrl(amount)}
          </strong>
        </div>

        {step === 1 && (
          <button
            type="button"
            data-testid="barcos-encomenda-next-btn"
            onClick={() => onStepChange(2)}
            className="px-4 h-11 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-sans text-xs font-extrabold border-0 cursor-pointer"
          >
            Informar Dados da Encomenda →
          </button>
        )}

        {step === 2 && (
          <button
            type="button"
            data-testid="barcos-encomenda-next-btn"
            onClick={onTryAdvanceStep2}
            className="px-5 h-11 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-sans text-xs font-extrabold border-0 cursor-pointer"
          >
            Dados do Destinatário →
          </button>
        )}

        {step === 3 && (
          <button
            type="button"
            data-testid="barcos-encomenda-submit-btn"
            disabled={creatingBooking}
            onClick={onSubmitEncomenda}
            className="px-4 h-11 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-sans text-xs font-extrabold border-0 cursor-pointer disabled:opacity-50"
          >
            {creatingBooking
              ? "Preparando Envio..."
              : `Enviar Encomenda e Pagar (${formatBarcoBrl(amount)})`}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <BarcoStepModalShell
      testId="barcos-encomenda-modal"
      categoryBadge="Encomenda Marítima"
      categoryBadgeClassName="bg-amber-400/15 border-amber-400/40 text-amber-200"
      title={`${origem} → ${destino}`}
      subtitle={`~${tempoEstimadoMin} min · ${boat.nome_embarcacao}`}
      step={step}
      totalSteps={3}
      onBack={() => {
        onClearValidationError();
        onStepChange(step === 3 ? 2 : 1);
      }}
      onClose={onClose}
      footer={footer}
    >
      {/* ETAPA 1 — FICHA DA ROTA & COMANDANTE */}
      {step === 1 && (
        <div data-testid="barcos-encomenda-step-1" className="space-y-3 text-xs">
          <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between gap-2">
            <div>
              <span className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold flex items-center gap-1">
                <Clock size={11} className="text-amber-300" /> Previsão de travessia
              </span>
              <p className="font-mono text-sm font-extrabold text-white m-0 mt-0.5">
                ~{tempoEstimadoMin} minutos
              </p>
            </div>
            <div className="text-right">
              <span className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold block">
                Preço fechado
              </span>
              <strong className="font-mono text-base font-extrabold text-amber-300">
                {formatBarcoBrl(amount)}
              </strong>
            </div>
          </div>

          <div
            data-testid="barcos-encomenda-pier-address"
            className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-1"
          >
            <span className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold flex items-center gap-1">
              <MapPin size={11} className="text-amber-300" /> Endereço de entrega do pacote no píer de saída
            </span>
            <p className="text-xs font-bold text-white m-0 leading-relaxed">{boardingAddress}</p>
          </div>

          <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold flex items-center gap-1">
                <Ship size={11} className="text-amber-300" /> Embarcação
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
              {getBoatTypeLabel(boat.tipo_embarcacao)} · Base: {boat.ponto_embarque_principal || origem}
            </p>
          </div>

          <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-2.5">
            <div>
              <span className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold flex items-center gap-1">
                <UserCheck size={11} className="text-[#00E676]" /> Marinheiro / Empresa
              </span>
              <p className="text-sm font-extrabold text-white m-0 mt-0.5">{captainName}</p>
            </div>
            <div className="pt-2 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs font-bold text-zinc-100">
                {contactPhone || "Disponível após confirmação"}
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

      {/* ETAPA 2 — PACOTE (FOTOS, DIMENSÕES & PESO) */}
      {step === 2 && (
        <div data-testid="barcos-encomenda-step-2" className="space-y-3.5 text-xs">
          {/* Fotos Obrigatórias (1 a 4) */}
          <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-amber-200 inline-flex items-center gap-1.5">
                <Camera size={13} /> Fotos obrigatórias do volume (1 a 4) *
              </span>
              <label className="px-3 py-1.5 rounded-lg bg-amber-400/15 border border-amber-400/40 text-amber-200 text-[11px] font-bold cursor-pointer">
                {uploadingPhoto ? "Enviando..." : `+ Foto (${fotos.length}/4)`}
                <input
                  data-testid="barcos-encomenda-photo-input"
                  type="file"
                  accept="image/*"
                  multiple
                  disabled={uploadingPhoto || fotos.length >= 4}
                  className="hidden"
                  onChange={(e) => onUploadPhotos(e.target.files)}
                />
              </label>
            </div>
            {fotos.length === 0 ? (
              <p className="text-[11px] text-zinc-400 m-0">
                Anexe ao menos 1 foto da embalagem para conferência do comandante.
              </p>
            ) : (
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                {fotos.map((url, idx) => (
                  <div
                    key={`enc-foto-${idx}`}
                    className="relative w-16 h-16 rounded-xl overflow-hidden border border-zinc-700 shrink-0"
                  >
                    <img
                      src={url}
                      alt={`Foto do volume ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      aria-label={`Remover foto ${idx + 1}`}
                      onClick={() => onRemovePhoto(idx)}
                      className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/80 text-rose-300 flex items-center justify-center border-0 cursor-pointer"
                    >
                      <Trash2 size={10} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Dimensões C × L × A em linha */}
          <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-2">
            <span className="text-xs font-extrabold text-amber-200 inline-flex items-center gap-1.5">
              <Ruler size={13} /> Dimensões obrigatórias (cm) *
            </span>
            <div className="grid grid-cols-3 gap-2">
              <label className="block space-y-1">
                <span className="text-[10px] font-bold text-zinc-400">Comprimento</span>
                <input
                  data-testid="barcos-encomenda-comp-input"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  placeholder="40"
                  value={compCm}
                  onChange={(e) => {
                    onCompCmChange(e.target.value);
                    onClearValidationError();
                  }}
                  className="w-full h-9 px-2.5 rounded-lg bg-[#121215] border border-zinc-700 text-xs font-mono text-white outline-none"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[10px] font-bold text-zinc-400">Largura</span>
                <input
                  data-testid="barcos-encomenda-larg-input"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  placeholder="30"
                  value={largCm}
                  onChange={(e) => {
                    onLargCmChange(e.target.value);
                    onClearValidationError();
                  }}
                  className="w-full h-9 px-2.5 rounded-lg bg-[#121215] border border-zinc-700 text-xs font-mono text-white outline-none"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[10px] font-bold text-zinc-400">Altura</span>
                <input
                  data-testid="barcos-encomenda-alt-input"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  placeholder="25"
                  value={altCm}
                  onChange={(e) => {
                    onAltCmChange(e.target.value);
                    onClearValidationError();
                  }}
                  className="w-full h-9 px-2.5 rounded-lg bg-[#121215] border border-zinc-700 text-xs font-mono text-white outline-none"
                />
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label className="block space-y-1">
              <span className="text-xs font-bold text-zinc-300">Peso (kg) *</span>
              <input
                data-testid="barcos-encomenda-peso-input"
                type="number"
                inputMode="decimal"
                min={0.1}
                step={0.5}
                value={pesoKg}
                onChange={(e) => {
                  onPesoKgChange(e.target.value);
                  onClearValidationError();
                }}
                className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs font-mono text-white outline-none"
              />
            </label>
            <label className="block space-y-1 sm:col-span-2">
              <span className="text-xs font-bold text-zinc-300">Descrição do conteúdo *</span>
              <input
                data-testid="barcos-encomenda-desc-input"
                type="text"
                value={descricao}
                onChange={(e) => {
                  onDescricaoChange(e.target.value);
                  onClearValidationError();
                }}
                placeholder="Ex.: Caixa térmica com mantimentos / peças"
                className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
              />
            </label>
          </div>

          {validationError && (
            <div
              data-testid="barcos-encomenda-validation-error"
              className="rounded-xl bg-rose-500/10 border border-rose-500/40 px-3 py-2 text-xs text-rose-200 font-bold flex items-center gap-2"
            >
              <AlertTriangle size={14} className="shrink-0" />
              <span>{validationError}</span>
            </div>
          )}
        </div>
      )}

      {/* ETAPA 3 — DESTINATÁRIO & REVISÃO ESCROW */}
      {step === 3 && (
        <div data-testid="barcos-encomenda-step-3" className="space-y-3.5 text-xs">
          {/* Atalho "Eu mesmo vou retirar" */}
          <label className="rounded-xl bg-[#09090B] border border-zinc-800 px-3.5 py-2.5 flex items-center justify-between gap-2 cursor-pointer">
            <div>
              <span className="text-xs font-extrabold text-white block">Eu mesmo vou retirar</span>
              <span className="text-[11px] text-zinc-400">
                Preenche automaticamente com seu nome e telefone cadastrados
              </span>
            </div>
            <input
              data-testid="barcos-encomenda-self-pickup-toggle"
              type="checkbox"
              checked={selfPickup}
              onChange={(e) => onToggleSelfPickup(e.target.checked)}
              className="w-4 h-4 accent-[#00E676] cursor-pointer"
            />
          </label>

          <div className="space-y-2.5">
            <label className="block space-y-1">
              <span className="text-xs font-bold text-zinc-300">Nome do destinatário *</span>
              <input
                data-testid="barcos-encomenda-dest-nome-input"
                type="text"
                value={destNome}
                onChange={(e) => {
                  onDestNomeChange(e.target.value);
                  onClearValidationError();
                }}
                placeholder="Quem recebe no destino"
                className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-bold text-zinc-300">WhatsApp do destinatário *</span>
              <input
                data-testid="barcos-encomenda-dest-tel-input"
                type="tel"
                value={destTel}
                onChange={(e) => {
                  onDestTelChange(e.target.value);
                  onClearValidationError();
                }}
                placeholder="(12) 99999-0000"
                className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
              />
            </label>
          </div>

          {/* Resumo consolidado do volume + rota */}
          <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-2.5">
            <span className="text-[10px] uppercase tracking-wider font-extrabold text-zinc-400 block">
              Resumo da Encomenda
            </span>
            <div className="flex items-center gap-3">
              {fotos[0] && (
                <img
                  src={fotos[0]}
                  alt="Miniatura da encomenda"
                  className="w-14 h-14 rounded-xl object-cover border border-zinc-700 shrink-0"
                />
              )}
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs font-extrabold text-white m-0 truncate">{descricao}</p>
                <p className="text-[11px] font-mono text-zinc-300 m-0">
                  {compCm}×{largCm}×{altCm} cm · {pesoKg} kg · {fotos.length} foto(s)
                </p>
                <p className="text-[11px] text-zinc-400 m-0 truncate">
                  {origem} → {destino}
                </p>
              </div>
            </div>
            <div className="pt-2 border-t border-zinc-800 flex items-center justify-between">
              <span className="text-zinc-300 font-bold">Total</span>
              <strong className="font-mono text-base font-extrabold text-amber-300">
                {formatBarcoBrl(amount)}
              </strong>
            </div>
          </div>

          <div
            data-testid="barcos-encomenda-escrow-badge"
            className="rounded-xl bg-amber-400/10 border border-amber-400/40 px-3 py-2.5 text-[11px] text-amber-200 font-bold"
          >
            🔒 Pagamento retido · Liberação somente com o PIN na entrega
          </div>

          {validationError && (
            <div
              data-testid="barcos-encomenda-validation-error"
              className="rounded-xl bg-rose-500/10 border border-rose-500/40 px-3 py-2 text-xs text-rose-200 font-bold flex items-center gap-2"
            >
              <AlertTriangle size={14} className="shrink-0" />
              <span>{validationError}</span>
            </div>
          )}
        </div>
      )}
    </BarcoStepModalShell>
  );
};

export default BarcoEncomendaModal;
