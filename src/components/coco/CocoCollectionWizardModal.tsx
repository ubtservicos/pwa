import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Camera,
  Check,
  CheckCircle,
  CheckCircle2,
  Crosshair,
  Loader2,
  MapPin,
  Package,
  X,
} from "lucide-react";
import { MATERIAIS_COCO, getMaterial } from "@/mocks/cocoMateriais";
import {
  DEFAULT_COCO_OPTIONS_BY_GROUP,
  resolveCocoMaterialVisual,
  resolveCocoOptionLabel,
  type CocoOptionItem,
  type CocoOptionsByGroup,
} from "@/lib/cocoOptionsCatalog";
import {
  formatAgendaDayShort,
  getModalidadeMeta,
  getTurnoDisplay,
  resolveEntryFrequencia,
  type CocoAgendaLocationGroup,
  type CocoAgendaMatchResult,
} from "@/lib/cocoAgendaMatcher";

export const QUANTIDADE_OPTIONS = [
  { id: "1 a 2 sacolas (pequeno)", label: "1 a 2 sacolas", desc: "Pequeno" },
  { id: "3 a 5 sacolas (médio)", label: "3 a 5 sacolas", desc: "Médio" },
  { id: "Volume grande (+5 sacolas)", label: "Grande volume", desc: "+5 sacolas" },
  { id: "Caixas / Fardos fechados", label: "Caixas / Fardos", desc: "Comércio" },
] as const;

export const LOCAL_COLETA_OPTIONS = [
  { id: "Na calçada / frente de casa", label: "Na calçada / frente de casa", desc: "Acesso livre" },
  { id: "No portão / garagem", label: "No portão / garagem", desc: "Chamar no portão" },
  { id: "Portaria / condomínio", label: "Portaria / condomínio", desc: "Identificado" },
  { id: "Comércio / estabelecimento", label: "Comércio / estabelecimento", desc: "Ponto comercial" },
  { id: "Quiosque / ponto de praia", label: "Quiosque / ponto de praia", desc: "Orla marítima" },
  { id: "Outro local", label: "Outro local", desc: "Informe abaixo" },
] as const;

export const EMBALAGEM_OPTIONS = [
  { id: "preset_saco_verde", label: "Saco Verde", emoji: "🟢" },
  { id: "preset_caixa_papelao", label: "Caixa Papelão", emoji: "📦" },
  { id: "preset_caixote_plastico", label: "Caixote Plástico", emoji: "🗑️" },
  { id: "preset_sacola_comum", label: "Sacola Comum", emoji: "🛍️" },
] as const;

const STEPS = [
  { num: 1, short: "Material", title: "1. Tipo de material reciclável" },
  { num: 2, short: "Qtd.", title: "2. Quantidade de materiais" },
  { num: 3, short: "Local", title: "3. Local da coleta" },
  { num: 4, short: "Embalagem", title: "4. Foto ou tipo da embalagem" },
  { num: 5, short: "Endereço", title: "5. Endereço para coleta" },
] as const;

export interface CocoCollectionWizardModalProps {
  isOpen: boolean;
  onClose: () => void;
  materiaisSel: string[];
  onToggleMaterial: (id: string) => void;
  dicasMateriais: Record<string, { titulo: string; conteudo_html: string }>;
  onOpenMaterialDica: (dica: {
    id: string;
    nome: string;
    emoji: string;
    cor: string;
    titulo: string;
    html: string;
  }) => void;
  quantidadesSel: string[];
  onToggleQuantidade: (id: string) => void;
  quantidadeExtra: string;
  onChangeQuantidadeExtra: (val: string) => void;
  localColeta: string;
  onChangeLocalColeta: (val: string) => void;
  localObservacao: string;
  onChangeLocalObservacao: (val: string) => void;
  embalagensSel: string[];
  onToggleEmbalagem: (id: string) => void;
  fotoFile: File | null;
  fotoPreviewUrl: string | null;
  uploadingPhoto: boolean;
  onSelectPhotoFile: (file: File | null) => void;
  endereco: string;
  onChangeEndereco: (val: string) => void;
  locatingGps: boolean;
  onRequestGps: () => void;
  matchedBairroAgenda: any | null;
  agendaMatch?: CocoAgendaMatchResult | null;
  onSelectDisambiguatedOption?: (option: CocoAgendaLocationGroup) => void;
  isBairroHoje: boolean;
  submitting: boolean;
  errorMessage?: string | null;
  onSubmit: () => void;
  optionsByGroup?: CocoOptionsByGroup;
  allCatalogOptions?: CocoOptionItem[];
}

export function CocoCollectionWizardModal({
  isOpen,
  onClose,
  materiaisSel,
  onToggleMaterial,
  dicasMateriais,
  onOpenMaterialDica,
  quantidadesSel,
  onToggleQuantidade,
  quantidadeExtra,
  onChangeQuantidadeExtra,
  localColeta,
  onChangeLocalColeta,
  localObservacao,
  onChangeLocalObservacao,
  embalagensSel,
  onToggleEmbalagem,
  fotoFile,
  fotoPreviewUrl,
  uploadingPhoto,
  onSelectPhotoFile,
  endereco,
  onChangeEndereco,
  locatingGps,
  onRequestGps,
  matchedBairroAgenda,
  agendaMatch,
  onSelectDisambiguatedOption,
  isBairroHoje,
  submitting,
  errorMessage,
  onSubmit,
  optionsByGroup,
  allCatalogOptions,
}: CocoCollectionWizardModalProps) {
  const [step, setStep] = useState<number>(1);

  const effectiveGroups = optionsByGroup ?? DEFAULT_COCO_OPTIONS_BY_GROUP;
  const materialItems = effectiveGroups.material;
  const quantidadeItems = effectiveGroups.quantidade;
  const localColetaItems = effectiveGroups.local_coleta;
  const embalagemItems = effectiveGroups.embalagem;

  useEffect(() => {
    if (isOpen) {
      setStep(1);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const isStepComplete = (num: number): boolean => {
    switch (num) {
      case 1:
        return materiaisSel.length > 0;
      case 2:
        return quantidadesSel.length > 0 || quantidadeExtra.trim().length > 0;
      case 3:
        return localColeta.trim().length > 0 || localObservacao.trim().length > 0;
      case 4:
        return Boolean(fotoFile) || embalagensSel.length > 0;
      case 5:
        return endereco.trim().length > 0;
      default:
        return false;
    }
  };

  const currentStepMeta = STEPS[step - 1];

  const embalagemLabelById = (id: string) => {
    const foundDyn = embalagemItems.find((e) => e.codigo === id);
    if (foundDyn) {
      return foundDyn.icone ? `${foundDyn.icone} ${foundDyn.label}` : foundDyn.label;
    }
    const foundLegacy = EMBALAGEM_OPTIONS.find((e) => e.id === id);
    if (foundLegacy) return `${foundLegacy.emoji} ${foundLegacy.label}`;
    return resolveCocoOptionLabel("embalagem", id, allCatalogOptions);
  };

  const modalContent = (
    <div
      data-testid="coco-wizard-modal"
      className="fixed inset-0 z-[10050] flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm sm:p-4"
      style={{ zIndex: 10050 }}
      role="dialog"
      aria-modal="true"
      aria-label="Agendar coleta seletiva em 5 etapas"
    >
      <div className="w-full max-w-lg max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#121215] border border-emerald-500/35 shadow-2xl overflow-hidden text-zinc-100">
        {/* Top Header + 5 Clickable Steps */}
        <div className="px-4 sm:px-5 pt-4 pb-3 border-b border-zinc-800 bg-[#09090B]/90 shrink-0">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <span className="text-[10px] font-mono uppercase tracking-widest text-[#00E676] font-bold">
                Coleta Seletiva · Etapa {step} de 5
              </span>
              <h2 className="font-display text-base font-extrabold text-white m-0 mt-0.5">
                {currentStepMeta.title}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar modal de coleta"
              className="w-8 h-8 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Clickable 5-step progress bar */}
          <div className="grid grid-cols-5 gap-1" role="tablist" aria-label="Etapas da coleta">
            {STEPS.map((s) => {
              const active = step === s.num;
              const done = isStepComplete(s.num);
              return (
                <button
                  key={s.num}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`coco-wizard-step-${s.num}`}
                  onClick={() => setStep(s.num)}
                  className={`flex flex-col items-center justify-center gap-1 py-1.5 px-0.5 rounded-xl border transition-all cursor-pointer ${
                    active
                      ? "bg-[#00E676]/15 border-[#00E676] text-[#00E676]"
                      : done
                        ? "bg-emerald-950/40 border-emerald-500/40 text-emerald-300"
                        : "bg-[#09090B] border-zinc-800 text-zinc-400 hover:border-zinc-700"
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full text-[10px] font-extrabold flex items-center justify-center ${
                      active
                        ? "bg-[#00E676] text-[#09090B]"
                        : done
                          ? "bg-emerald-500/25 text-[#00E676]"
                          : "bg-zinc-800 text-zinc-400"
                    }`}
                  >
                    {done && !active ? <Check className="w-3 h-3 stroke-[3]" /> : s.num}
                  </span>
                  <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-tight leading-none whitespace-nowrap">
                    {s.short}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Step Body */}
        <div className="flex-1 overflow-y-auto min-h-0 px-4 sm:px-5 py-4 space-y-4">
          {/* STEP 1: Tipo de material reciclável (MULTI-SELEÇÃO) */}
          {step === 1 && (
            <div data-testid="coco-wizard-panel-1" className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-zinc-400 m-0">
                  Selecione <strong className="text-zinc-200">um ou mais</strong> tipos de material:
                </p>
                <span
                  data-testid="coco-materiais-count"
                  className="text-[11px] font-mono font-bold text-[#00E676]"
                >
                  {materiaisSel.length} selecionado{materiaisSel.length === 1 ? "" : "s"}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {materialItems.map((item) => {
                  const visual = resolveCocoMaterialVisual(item.codigo, allCatalogOptions);
                  const sel = materiaisSel.includes(item.codigo);
                  const dica = dicasMateriais[item.codigo];
                  return (
                    <div
                      key={item.codigo}
                      className={`relative rounded-2xl border transition-all ${
                        sel
                          ? "bg-[#00E676]/15 border-[#00E676] shadow-[0_0_12px_rgba(0,230,118,0.18)]"
                          : "bg-[#09090B] border-zinc-800 hover:border-zinc-700"
                      }`}
                    >
                      <button
                        type="button"
                        data-testid={`coco-material-opt-${item.codigo}`}
                        onClick={() => onToggleMaterial(item.codigo)}
                        className="w-full py-3 px-2 bg-transparent border-0 flex flex-col items-center gap-1.5 cursor-pointer"
                      >
                        <span className="text-2xl leading-none">{item.icone || visual.emoji}</span>
                        <span
                          className={`text-[11px] font-bold text-center leading-tight ${
                            sel ? "text-[#00E676]" : "text-zinc-200"
                          }`}
                        >
                          {item.label.split("/")[0].trim()}
                        </span>
                      </button>

                      {/* Info icon (i) preserved */}
                      <button
                        type="button"
                        aria-label={`Dicas de descarte para ${item.label}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenMaterialDica({
                            id: item.codigo,
                            nome: item.label,
                            emoji: item.icone || visual.emoji,
                            cor: visual.cor,
                            titulo: dica?.titulo || `Manual de Descarte: ${item.label}`,
                            html:
                              dica?.conteudo_html ||
                              `<p>${item.descricao || "Separe o material limpo e seco para os caminhões da Coleta Seletiva."}</p>`,
                          });
                        }}
                        className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-zinc-800/90 text-zinc-300 hover:text-white text-[10px] font-bold flex items-center justify-center border-0 cursor-pointer"
                      >
                        ⓘ
                      </button>
                    </div>
                  );
                })}
              </div>

              <p className="text-[11px] text-zinc-500 m-0">
                Toque no ícone ⓘ em qualquer material para abrir o manual de descarte.
              </p>
            </div>
          )}

          {/* STEP 2: Quantidade de materiais (MULTI-SELEÇÃO) */}
          {step === 2 && (
            <div data-testid="coco-wizard-panel-2" className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-zinc-400 m-0">
                  Selecione <strong className="text-zinc-200">uma ou mais</strong> quantidades aproximadas:
                </p>
                <span
                  data-testid="coco-quantidades-count"
                  className="text-[11px] font-mono font-bold text-[#00E676]"
                >
                  {quantidadesSel.length} selecionada{quantidadesSel.length === 1 ? "" : "s"}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {quantidadeItems.map((item) => {
                  const sel = quantidadesSel.includes(item.codigo);
                  return (
                    <button
                      key={item.codigo}
                      type="button"
                      data-testid={`coco-qty-opt-${item.codigo}`}
                      onClick={() => onToggleQuantidade(item.codigo)}
                      className={`p-3 rounded-2xl border text-left transition-all cursor-pointer flex flex-col gap-1 ${
                        sel
                          ? "bg-[#00E676]/15 border-[#00E676] text-[#00E676]"
                          : "bg-[#09090B] border-zinc-800 text-zinc-100 hover:border-zinc-700"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-extrabold">
                          {item.icone ? `${item.icone} ` : ""}
                          {item.label}
                        </span>
                        {sel && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </div>
                      {item.descricao && (
                        <span className={`text-[11px] ${sel ? "text-emerald-300" : "text-zinc-500"}`}>
                          {item.descricao}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div>
                <label className="block text-[11px] uppercase tracking-wider font-bold text-zinc-400 mb-1.5">
                  Detalhe adicional de volume (opcional)
                </label>
                <input
                  type="text"
                  value={quantidadeExtra}
                  onChange={(e) => onChangeQuantidadeExtra(e.target.value)}
                  placeholder="Ex.: 2 bombonas de 20L, 3 caixas grandes"
                  className="w-full h-10 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] px-3 text-sm text-white placeholder-zinc-600 outline-none"
                />
              </div>
            </div>
          )}

          {/* STEP 3: Local da coleta */}
          {step === 3 && (
            <div data-testid="coco-wizard-panel-3" className="space-y-3">
              <p className="text-xs text-zinc-400 m-0">
                Onde o material estará posicionado para o coletor encontrar com segurança?
              </p>

              <div className="grid grid-cols-2 gap-2.5">
                {localColetaItems.map((item) => {
                  const sel = localColeta === item.codigo;
                  return (
                    <button
                      key={item.codigo}
                      type="button"
                      data-testid={`coco-local-opt-${item.codigo}`}
                      onClick={() => onChangeLocalColeta(sel ? "" : item.codigo)}
                      className={`p-3 rounded-2xl border text-left transition-all cursor-pointer flex flex-col gap-1 ${
                        sel
                          ? "bg-[#00E676]/15 border-[#00E676] text-[#00E676]"
                          : "bg-[#09090B] border-zinc-800 text-zinc-100 hover:border-zinc-700"
                      }`}
                    >
                      <span className="text-xs font-extrabold leading-snug">
                        {item.icone ? `${item.icone} ` : ""}
                        {item.label}
                      </span>
                      {item.descricao && (
                        <span className={`text-[11px] ${sel ? "text-emerald-300" : "text-zinc-500"}`}>
                          {item.descricao}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div>
                <label className="block text-[11px] uppercase tracking-wider font-bold text-zinc-400 mb-1.5">
                  Observação / Ponto de referência (opcional)
                </label>
                <input
                  type="text"
                  value={localObservacao}
                  onChange={(e) => onChangeLocalObservacao(e.target.value)}
                  placeholder="Ex.: Ao lado do portão preto, falar com zelador"
                  className="w-full h-10 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] px-3 text-sm text-white placeholder-zinc-600 outline-none"
                />
              </div>
            </div>
          )}

          {/* STEP 4: Foto ou tipo da embalagem (MULTI-SELEÇÃO) */}
          {step === 4 && (
            <div data-testid="coco-wizard-panel-4" className="space-y-3.5">
              <p className="text-xs text-zinc-400 m-0">
                Tire uma foto e/ou selecione <strong className="text-zinc-200">um ou mais</strong> tipos de embalagem:
              </p>

              <label
                className={`w-full rounded-2xl py-3.5 px-4 border-2 border-dashed flex items-center justify-center gap-2 text-xs font-bold cursor-pointer transition-colors ${
                  fotoFile
                    ? "bg-[#00E676]/15 border-[#00E676] text-[#00E676]"
                    : "bg-[#09090B] border-zinc-700 hover:border-[#00E676]/60 text-zinc-200"
                }`}
              >
                <Camera className="w-4 h-4 text-[#00E676]" />
                <span>
                  {uploadingPhoto
                    ? "Enviando foto..."
                    : fotoFile
                      ? "Foto anexada (toque para trocar)"
                      : "Tirar Foto com a Câmera"}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => {
                    const file = e.target.files?.[0] || null;
                    if (file) onSelectPhotoFile(file);
                  }}
                  className="hidden"
                />
              </label>

              {fotoPreviewUrl && (
                <div className="relative rounded-2xl overflow-hidden border border-[#00E676]/40">
                  <img
                    src={fotoPreviewUrl}
                    alt="Prévia da foto selecionada"
                    className="w-full max-h-36 object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => onSelectPhotoFile(null)}
                    className="absolute top-2 right-2 px-2.5 py-1 rounded-lg bg-black/80 text-red-400 text-[11px] font-bold border border-red-500/40 cursor-pointer"
                  >
                    Remover foto
                  </button>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                {embalagemItems.map((p) => {
                  const sel = embalagensSel.includes(p.codigo);
                  return (
                    <button
                      key={p.codigo}
                      type="button"
                      data-testid={`coco-embalagem-opt-${p.codigo}`}
                      onClick={() => onToggleEmbalagem(p.codigo)}
                      className={`p-3 rounded-2xl border flex items-center justify-between gap-2 text-xs font-bold cursor-pointer transition-all ${
                        sel
                          ? "bg-[#00E676]/15 border-[#00E676] text-[#00E676]"
                          : "bg-[#09090B] border-zinc-800 text-zinc-200 hover:border-zinc-700"
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        {p.icone && <span>{p.icone}</span>}
                        <span>{p.label}</span>
                      </span>
                      {sel && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>

              {embalagensSel.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {embalagensSel.map((id) => (
                    <span
                      key={id}
                      data-testid={`coco-embalagem-chip-${id}`}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#00E676]/15 border border-[#00E676]/40 text-[11px] font-bold text-[#00E676]"
                    >
                      <span>{embalagemLabelById(id)}</span>
                      <button
                        type="button"
                        aria-label={`Remover ${id}`}
                        onClick={() => onToggleEmbalagem(id)}
                        className="bg-transparent border-0 text-emerald-300 hover:text-white cursor-pointer p-0 leading-none"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* STEP 5: Endereço para coleta & Confirmação */}
          {step === 5 && (
            <div data-testid="coco-wizard-panel-5" className="space-y-4">
              {errorMessage && (
                <div
                  role="alert"
                  data-testid="coco-wizard-error-banner"
                  className="rounded-2xl bg-rose-500/15 border border-rose-500/45 px-3.5 py-2.5 text-xs font-semibold text-rose-200 leading-relaxed"
                >
                  {errorMessage}
                </div>
              )}

              <div className="space-y-2.5">
                <button
                  type="button"
                  data-testid="coco-wizard-gps-btn"
                  onClick={onRequestGps}
                  disabled={locatingGps}
                  aria-label="Usar meu GPS para preencher a rua exata"
                  className="w-full min-h-[54px] px-4 py-3 rounded-2xl bg-emerald-500/15 hover:bg-emerald-500/25 border-2 border-[#00E676]/65 text-left flex items-center gap-3 cursor-pointer transition-all disabled:opacity-60 shadow-[0_0_18px_rgba(0,230,118,0.16)]"
                >
                  <div className="w-10 h-10 rounded-xl bg-[#00E676] text-[#09090B] flex items-center justify-center shrink-0">
                    <Crosshair className={`w-5 h-5 ${locatingGps ? "animate-spin" : ""}`} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs sm:text-sm font-display font-extrabold text-white leading-tight">
                      {locatingGps
                        ? "Localizando sua rua via GPS..."
                        : "📍 Usar meu GPS para preencher a rua exata"}
                    </div>
                    <div className="text-[11px] text-emerald-200/85 mt-0.5 leading-snug">
                      Identifica sua rua pelo GPS ou permite buscar por CEP e confirmar o número.
                    </div>
                  </div>
                </button>

                <div>
                  <label className="block text-[11px] uppercase tracking-wider font-bold text-zinc-400 mb-1.5">
                    Endereço completo para coleta *
                  </label>
                  <div className="flex items-center gap-2 rounded-xl bg-[#09090B] border border-emerald-500/40 focus-within:border-[#00E676] px-3 h-12">
                    <MapPin className="w-4 h-4 text-[#00E676] shrink-0" />
                    <input
                      data-testid="coco-wizard-address-input"
                      type="text"
                      value={endereco}
                      onChange={(e) => onChangeEndereco(e.target.value)}
                      placeholder="Rua, número, bairro — Ubatuba, SP"
                      className="flex-1 min-w-0 bg-transparent border-0 outline-none text-sm text-white placeholder-zinc-600"
                    />
                  </div>
                </div>
              </div>

              {/* Aviso de Rota Automático Inteligente (Modalidades, Quinzenal e Desambiguação Sumaré) */}
              {agendaMatch?.needsDisambiguation && agendaMatch.disambiguationOptions.length >= 2 ? (
                <div
                  data-testid="coco-agenda-disambiguation-box"
                  className="p-3.5 rounded-2xl border border-amber-500/45 bg-amber-500/10 space-y-2.5 text-xs"
                >
                  <div className="font-bold text-amber-200 flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>Qual região do Sumaré você está?</span>
                  </div>
                  <p className="text-[11px] text-amber-100/80 m-0">
                    Existem dois dias de rota distintos. Toque na opção correta (ou use o GPS acima para seleção automática):
                  </p>
                  <div className="grid grid-cols-1 gap-2">
                    {agendaMatch.disambiguationOptions.map((opt) => {
                      const first = opt.entries[0];
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          data-testid={`coco-disambiguate-opt-${opt.key}`}
                          onClick={() => onSelectDisambiguatedOption?.(opt)}
                          className="w-full text-left px-3 py-2.5 rounded-xl bg-[#09090B] hover:bg-zinc-900 border border-amber-400/40 hover:border-[#00E676] text-white cursor-pointer flex items-center justify-between gap-2 transition-colors"
                        >
                          <span className="font-bold text-xs">
                            {opt.canonicalName}
                          </span>
                          {first && (
                            <span className="text-[11px] font-mono text-[#00E676] shrink-0">
                              {formatAgendaDayShort(first.dia_semana)} · {getTurnoDisplay(first)}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : agendaMatch?.matched && agendaMatch.entries.length > 0 ? (
                <div
                  data-testid="coco-agenda-match-card"
                  className={`p-3.5 rounded-2xl border space-y-2 text-xs leading-relaxed ${
                    isBairroHoje
                      ? "bg-emerald-500/10 border-emerald-500/40 text-emerald-200"
                      : "bg-[#09090B] border-zinc-700 text-zinc-200"
                  }`}
                >
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {Array.from(
                      new Set(agendaMatch.entries.map((e) => getModalidadeMeta(e.modalidade).key)),
                    ).map((modKey) => {
                      const meta = getModalidadeMeta(modKey);
                      return (
                        <span
                          key={modKey}
                          data-testid={`coco-agenda-modality-badge-${modKey}`}
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                            meta.tone === "emerald"
                              ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                              : meta.tone === "amber"
                                ? "bg-amber-500/20 text-amber-200 border border-amber-500/45"
                                : "bg-sky-500/20 text-sky-200 border border-sky-500/45"
                          }`}
                        >
                          {meta.badgeText}
                        </span>
                      );
                    })}
                    {agendaMatch.hasQuinzenal && (
                      <span
                        data-testid="coco-agenda-quinzenal-badge"
                        className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/50 text-amber-200 text-[10px] font-extrabold"
                      >
                        ⏱ Coleta a cada 15 dias
                      </span>
                    )}
                  </div>

                  <div className="space-y-1">
                    {agendaMatch.entries.map((entry) => {
                      const meta = getModalidadeMeta(entry.modalidade);
                      const isQuinz = resolveEntryFrequencia(entry) === "quinzenal";
                      return (
                        <div
                          key={entry.id}
                          className="flex items-center justify-between gap-2 text-[11px] bg-white/[0.03] rounded-lg px-2.5 py-1.5"
                        >
                          <span className="font-bold text-white truncate">
                            {entry.bairro_nome}
                            {agendaMatch.entries.length > 1 ? ` · ${meta.label}` : ""}
                          </span>
                          <span className="font-mono text-[#00E676] shrink-0">
                            {formatAgendaDayShort(entry.dia_semana)} · {getTurnoDisplay(entry)}
                            {isQuinz ? " (15x15)" : ""}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  <p className="text-[11px] text-zinc-400 m-0">
                    {getModalidadeMeta(agendaMatch.primaryEntry?.modalidade).description}
                  </p>
                </div>
              ) : matchedBairroAgenda ? (
                <div
                  className={`p-3 rounded-2xl border flex items-start gap-2.5 text-xs leading-relaxed ${
                    isBairroHoje
                      ? "bg-emerald-500/10 border-emerald-500/35 text-emerald-300"
                      : "bg-amber-500/10 border-amber-500/35 text-amber-300"
                  }`}
                >
                  {isBairroHoje ? (
                    <CheckCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <Calendar className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <div>
                    {isBairroHoje ? (
                      <>
                        <strong>Rota Ativa Hoje!</strong> Coleta em{" "}
                        <strong>{matchedBairroAgenda.bairro_nome}</strong> hoje (
                        {matchedBairroAgenda.horario_inicio} às {matchedBairroAgenda.horario_fim}).
                      </>
                    ) : (
                      <>
                        <strong>Aviso de Rota:</strong> O caminhão passa em{" "}
                        <strong>{matchedBairroAgenda.bairro_nome}</strong> às{" "}
                        <strong>{matchedBairroAgenda.dia_semana}s</strong> (
                        {matchedBairroAgenda.horario_inicio} às {matchedBairroAgenda.horario_fim}).
                      </>
                    )}
                  </div>
                </div>
              ) : null}

              {/* Resumo compacto dos 4 passos anteriores com atalho de edição */}
              <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-2 text-xs">
                <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 font-bold flex items-center gap-1.5">
                  <Package className="w-3.5 h-3.5 text-[#00E676]" />
                  Resumo do descarte
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-400">
                    <strong className="text-zinc-200">Materiais:</strong>{" "}
                    {materiaisSel.length > 0
                      ? materiaisSel
                          .map((id) =>
                            resolveCocoOptionLabel("material", id, allCatalogOptions)
                              .split("/")[0]
                              .trim(),
                          )
                          .join(", ")
                      : "Misto (padrão)"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="text-[11px] font-bold text-[#00E676] bg-transparent border-0 cursor-pointer shrink-0"
                  >
                    Editar
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-400">
                    <strong className="text-zinc-200">Quantidade:</strong>{" "}
                    {[
                      ...quantidadesSel.map((id) =>
                        resolveCocoOptionLabel("quantidade", id, allCatalogOptions),
                      ),
                      quantidadeExtra.trim(),
                    ]
                      .filter(Boolean)
                      .join(", ") || "Não informada"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="text-[11px] font-bold text-[#00E676] bg-transparent border-0 cursor-pointer shrink-0"
                  >
                    Editar
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-400">
                    <strong className="text-zinc-200">Local:</strong>{" "}
                    {[
                      localColeta
                        ? resolveCocoOptionLabel("local_coleta", localColeta, allCatalogOptions)
                        : "",
                      localObservacao.trim(),
                    ]
                      .filter(Boolean)
                      .join(" — ") || "Não informado"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="text-[11px] font-bold text-[#00E676] bg-transparent border-0 cursor-pointer shrink-0"
                  >
                    Editar
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-400" data-testid="coco-summary-embalagem">
                    <strong className="text-zinc-200">Embalagem:</strong>{" "}
                    {[
                      fotoFile ? "Foto anexada" : null,
                      ...embalagensSel.map(embalagemLabelById),
                    ]
                      .filter(Boolean)
                      .join(", ") || "Não informada"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setStep(4)}
                    className="text-[11px] font-bold text-[#00E676] bg-transparent border-0 cursor-pointer shrink-0"
                  >
                    Editar
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Fixed Footer Navigation (always visible above nav-bottom) */}
        <div
          data-testid="coco-wizard-footer"
          className="shrink-0 border-t border-zinc-800 bg-[#09090B]/95 px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))] flex items-center justify-between gap-3"
        >
          <button
            type="button"
            data-testid="coco-wizard-prev-btn"
            disabled={step === 1}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            className="min-h-[48px] px-4 rounded-xl bg-zinc-900 border border-zinc-700 hover:border-zinc-500 text-zinc-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>Voltar</span>
          </button>

          {step < 5 ? (
            <button
              type="button"
              data-testid="coco-wizard-next-btn"
              onClick={() => setStep((s) => Math.min(5, s + 1))}
              className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] font-display text-xs font-extrabold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer border-0"
            >
              <span>Próximo</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          ) : (
            <button
              type="button"
              data-testid="coco-wizard-submit-btn"
              disabled={!endereco.trim() || submitting || uploadingPhoto}
              onClick={onSubmit}
              className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] font-display text-xs font-extrabold uppercase tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer border-0 disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {submitting || uploadingPhoto ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              )}
              <span>{submitting || uploadingPhoto ? "Enviando..." : "Concluir"}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );

  if (typeof document !== "undefined") {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
}

export default CocoCollectionWizardModal;
