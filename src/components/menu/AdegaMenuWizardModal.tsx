import { useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  Flame,
  Plus,
  Snowflake,
  Sparkles,
  Wine,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import {
  ADEGA_SECOES,
  ADEGA_SECAO_LABELS,
  computeAdegaAveragePrice,
  formatBrl,
  normalizeAdegaProductName,
  supportsTemperatureForSection,
  type AdegaAveragePriceStats,
  type AdegaCatalogItem,
  type AdegaSecaoKey,
} from "@/lib/adegasCatalog";
import {
  extractAdegaBrands,
  extractAdegaSubgroups,
  resolveCanonicalTaxonomyValue,
} from "@/lib/catalogTaxonomy";

export interface AdegaWizardDraft {
  id?: string;
  secao: AdegaSecaoKey;
  tipo_produto: string;
  marca: string;
  nome: string;
  descricao: string;
  preco: string;
  preco_promocional: string;
  proibido_menores: boolean;
  suporta_temperatura: boolean;
  is_combo: boolean;
  em_promocao: boolean;
  ativo_padrao: boolean;
  ordem: string;
}

export interface AdegaMenuWizardModalProps {
  isOpen: boolean;
  mode: "admin" | "store";
  title: string;
  isEditing: boolean;
  isEditingGlobalCatalogItemInStore?: boolean;
  initialDraft: AdegaWizardDraft;
  catalogItems: readonly Pick<AdegaCatalogItem, "secao" | "tipo_produto" | "marca">[];
  saving: boolean;
  errorMsg?: string | null;
  onClose: () => void;
  onSubmit: (resolvedDraft: AdegaWizardDraft) => Promise<void> | void;
}

const STEP_META = [
  { num: 1 as const, label: "Hierarquia" },
  { num: 2 as const, label: "Detalhes & Regras" },
  { num: 3 as const, label: "Preço & Prévia" },
];

export function AdegaMenuWizardModal({
  isOpen,
  mode,
  title,
  isEditing,
  isEditingGlobalCatalogItemInStore = false,
  initialDraft,
  catalogItems,
  saving,
  errorMsg,
  onClose,
  onSubmit,
}: AdegaMenuWizardModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [draft, setDraft] = useState<AdegaWizardDraft>(initialDraft);
  const [creatingNewTipo, setCreatingNewTipo] = useState(false);
  const [creatingNewMarca, setCreatingNewMarca] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [avgStats, setAvgStats] = useState<AdegaAveragePriceStats>({
    average: null,
    count: 0,
    min: null,
    max: null,
  });
  const [loadingAvg, setLoadingAvg] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setDraft(initialDraft);
    setStep(1);
    setCreatingNewTipo(false);
    setCreatingNewMarca(false);
    setLocalError(null);
  }, [isOpen, initialDraft]);

  // Consulta o Preço Médio vigente nas Adegas da plataforma (Criação e Edição)
  useEffect(() => {
    if (!isOpen || mode !== "store") return;
    const normName = normalizeAdegaProductName(draft.nome);
    const targetItemId = draft.id || null;
    if (!targetItemId && normName.length < 3) {
      setAvgStats({ average: null, count: 0, min: null, max: null });
      setLoadingAvg(false);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoadingAvg(true);
      try {
        const prices: number[] = [];
        if (targetItemId) {
          const res = await supabase
            .from("prestador_adega_cardapio_config")
            .select("preco_venda")
            .eq("item_id", targetItemId)
            .eq("ativo", true);
          if (!res.error && Array.isArray(res.data)) {
            for (const r of res.data as Array<{ preco_venda?: number }>) {
              if (Number(r.preco_venda) > 0) prices.push(Number(r.preco_venda));
            }
          }
        }
        if (prices.length === 0 && normName.length >= 3) {
          const resByNorm = await supabase
            .from("prestador_adega_cardapio_config")
            .select("preco_venda")
            .eq("nome_normalizado", normName)
            .eq("ativo", true);
          if (!resByNorm.error && Array.isArray(resByNorm.data)) {
            for (const r of resByNorm.data as Array<{ preco_venda?: number }>) {
              if (Number(r.preco_venda) > 0) prices.push(Number(r.preco_venda));
            }
          }
        }
        if (!cancelled) {
          setAvgStats(computeAdegaAveragePrice(prices));
        }
      } catch {
        if (!cancelled) {
          setAvgStats({ average: null, count: 0, min: null, max: null });
        }
      } finally {
        if (!cancelled) {
          setLoadingAvg(false);
        }
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isOpen, mode, draft.id, draft.nome]);

  const subgroupOptions = useMemo(
    () => extractAdegaSubgroups(catalogItems, draft.secao),
    [catalogItems, draft.secao],
  );
  const existingSubgroupNames = useMemo(
    () => subgroupOptions.map((o) => o.value),
    [subgroupOptions],
  );

  const brandOptions = useMemo(
    () =>
      extractAdegaBrands(
        catalogItems,
        draft.secao,
        draft.tipo_produto.trim() ? draft.tipo_produto : undefined,
      ),
    [catalogItems, draft.secao, draft.tipo_produto],
  );
  const allBrandsInSecao = useMemo(
    () => extractAdegaBrands(catalogItems, draft.secao).map((o) => o.value),
    [catalogItems, draft.secao],
  );

  const tipoResolution = useMemo(
    () => resolveCanonicalTaxonomyValue(draft.tipo_produto, existingSubgroupNames),
    [draft.tipo_produto, existingSubgroupNames],
  );
  const marcaResolution = useMemo(
    () => resolveCanonicalTaxonomyValue(draft.marca, allBrandsInSecao),
    [draft.marca, allBrandsInSecao],
  );

  if (!isOpen) return null;

  const parsedPrice = Number(draft.preco.replace(",", ".").trim());
  const safePrice = Number.isFinite(parsedPrice) && parsedPrice >= 0 ? parsedPrice : 0;
  const parsedPromo = Number(draft.preco_promocional.replace(",", ".").trim());
  const hasValidPromo =
    mode === "store" &&
    draft.em_promocao &&
    Number.isFinite(parsedPromo) &&
    parsedPromo > 0 &&
    parsedPromo < safePrice;

  const effectiveTipoPreview = tipoResolution.value || "Subgrupo";
  const effectiveMarcaPreview = marcaResolution.value || "Marca";
  const secaoLabel = ADEGA_SECAO_LABELS[draft.secao] || draft.secao;

  const handleSaveClick = () => {
    const resolvedTipo = tipoResolution.value;
    const resolvedMarca = marcaResolution.value;
    if (!resolvedTipo || !resolvedMarca || !draft.nome.trim()) {
      setLocalError("Preencha Subgrupo (Tipo), Marca e Nome do produto.");
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      setLocalError("Informe um preço válido.");
      return;
    }
    setLocalError(null);
    void onSubmit({
      ...draft,
      tipo_produto: resolvedTipo,
      marca: resolvedMarca,
      nome: draft.nome.trim(),
      descricao: draft.descricao.trim(),
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-testid={mode === "admin" ? "admin-adegas-form-modal" : "adega-item-modal"}
      className="fixed inset-0 z-[10050] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
    >
      <div className="w-full max-w-xl max-h-[90dvh] flex flex-col overflow-hidden rounded-3xl bg-[#121215] border border-zinc-800 shadow-2xl">
        {/* Cabeçalho fixo */}
        <div className="shrink-0 px-5 pt-4 pb-3 border-b border-zinc-800 space-y-3 bg-[#121215]">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="font-sans text-base font-extrabold text-white m-0 truncate">
                {title}
              </h2>
              {/* Breadcrumb dinâmico de hierarquia */}
              <div
                data-testid="adega-wizard-breadcrumb"
                className="flex flex-wrap items-center gap-1 text-[11px] text-zinc-400 mt-1"
              >
                <span className="text-[#00E676] font-bold">{secaoLabel}</span>
                <span>›</span>
                <span className={tipoResolution.value ? "text-zinc-200 font-semibold" : "text-zinc-500"}>
                  {effectiveTipoPreview}
                </span>
                <span>›</span>
                <span className={marcaResolution.value ? "text-amber-300 font-semibold" : "text-zinc-500"}>
                  {effectiveMarcaPreview}
                </span>
                {draft.nome.trim() && (
                  <>
                    <span>›</span>
                    <span className="text-white font-bold truncate max-w-[160px]">
                      {draft.nome.trim()}
                    </span>
                  </>
                )}
              </div>
            </div>
            <button
              type="button"
              aria-label="Fechar"
              onClick={onClose}
              className="w-9 h-9 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
            >
              <X size={16} />
            </button>
          </div>

          {/* Stepper 1/3 · 2/3 · 3/3 */}
          <div className="grid grid-cols-3 gap-1.5">
            {STEP_META.map((s) => {
              const active = step === s.num;
              const done = step > s.num;
              return (
                <button
                  key={s.num}
                  type="button"
                  data-testid={`adega-wizard-step-tab-${s.num}`}
                  onClick={() => setStep(s.num)}
                  className={`py-2 px-2 rounded-xl text-[11px] font-extrabold border cursor-pointer transition flex items-center justify-center gap-1.5 ${
                    active
                      ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                      : done
                        ? "bg-[#00E676]/15 text-[#00E676] border-[#00E676]/35"
                        : "bg-[#09090B] text-zinc-400 border-zinc-800 hover:text-white"
                  }`}
                >
                  <span className="font-mono">
                    {done ? "✓" : `${s.num}/3`}
                  </span>
                  <span className="truncate">{s.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Corpo rolável */}
        <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-5 py-4 space-y-4">
          {(localError || errorMsg) && (
            <div className="rounded-xl px-3.5 py-2.5 bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200">
              {localError || errorMsg}
            </div>
          )}

          {/* PASSO 1 — HIERARQUIA (SEÇÃO → SUBGRUPO → MARCA) */}
          <div className={step === 1 ? "space-y-4" : "hidden"} data-testid="adega-wizard-step-1">
            {/* Nível 1: Seção */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-white">
                  1. Seção da Vitrine (Grupo) *
                </span>
                <span className="text-[10px] text-zinc-500">
                  Define a aba principal no app do cliente
                </span>
              </div>
              <select
                data-testid="admin-adega-input-secao"
                disabled={isEditingGlobalCatalogItemInStore}
                value={draft.secao}
                onChange={(e) => {
                  const sec = e.target.value as AdegaSecaoKey;
                  const meta = ADEGA_SECOES.find((s) => s.key === sec);
                  setDraft((d) => ({
                    ...d,
                    secao: sec,
                    proibido_menores: meta?.proibidoMenoresDefault ?? d.proibido_menores,
                    suporta_temperatura: supportsTemperatureForSection(sec),
                  }));
                }}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs font-bold text-white outline-none disabled:opacity-50"
              >
                {ADEGA_SECOES.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
              <div className="flex flex-wrap gap-1.5">
                {ADEGA_SECOES.map((s) => {
                  const selected = draft.secao === s.key;
                  return (
                    <button
                      key={s.key}
                      type="button"
                      disabled={isEditingGlobalCatalogItemInStore}
                      onClick={() =>
                        setDraft((d) => ({
                          ...d,
                          secao: s.key,
                          proibido_menores: s.proibidoMenoresDefault,
                          suporta_temperatura: supportsTemperatureForSection(s.key),
                        }))
                      }
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer transition disabled:opacity-45 ${
                        selected
                          ? "bg-[#00E676]/20 text-[#00E676] border-[#00E676]/60"
                          : "bg-[#09090B] text-zinc-400 border-zinc-800 hover:text-white"
                      }`}
                    >
                      {s.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Nível 2: Subgrupo (tipo_produto) */}
            <div className="space-y-2 rounded-2xl bg-[#09090B]/70 border border-zinc-800/90 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-white">
                  2. Subgrupo (Tipo de Produto) *
                </span>
                {!isEditingGlobalCatalogItemInStore && (
                  <button
                    type="button"
                    data-testid="adega-wizard-new-tipo-btn"
                    onClick={() => setCreatingNewTipo((v) => !v)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-400/15 border border-amber-400/40 text-amber-300 text-[11px] font-bold cursor-pointer"
                  >
                    <Plus size={12} />
                    <span>Novo subgrupo</span>
                  </button>
                )}
              </div>

              {subgroupOptions.length > 0 && !isEditingGlobalCatalogItemInStore && (
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto no-scrollbar">
                  {subgroupOptions.map((opt) => {
                    const selected =
                      tipoResolution.matchedExisting &&
                      tipoResolution.canonicalMatch === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        data-testid={`adega-wizard-tipo-chip-${opt.value}`}
                        onClick={() => {
                          setDraft((d) => ({ ...d, tipo_produto: opt.value }));
                          setCreatingNewTipo(false);
                        }}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer transition ${
                          selected
                            ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                            : "bg-[#121215] text-zinc-300 border-zinc-800 hover:border-zinc-600"
                        }`}
                      >
                        {opt.value} <span className="opacity-65">({opt.count})</span>
                      </button>
                    );
                  })}
                </div>
              )}

              <input
                data-testid="admin-adega-input-tipo"
                type="text"
                disabled={isEditingGlobalCatalogItemInStore}
                value={draft.tipo_produto}
                onChange={(e) => setDraft((d) => ({ ...d, tipo_produto: e.target.value }))}
                placeholder={
                  creatingNewTipo
                    ? "Digite o nome do novo subgrupo (ex.: Chopp Artesanal)"
                    : "Selecione acima ou digite o subgrupo (ex.: Cerveja, Whisky)"
                }
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-xs text-white placeholder:text-zinc-500 outline-none disabled:opacity-50"
              />

              {draft.tipo_produto.trim() && tipoResolution.matchedExisting && tipoResolution.canonicalMatch !== draft.tipo_produto.trim() && (
                <p
                  data-testid="adega-wizard-tipo-canonical-hint"
                  className="text-[11px] text-[#00E676] font-semibold m-0"
                >
                  ✓ Anti-duplicidade: será vinculado ao subgrupo canônico existente{" "}
                  <strong>{tipoResolution.canonicalMatch}</strong>.
                </p>
              )}
            </div>

            {/* Nível 3: Marca */}
            <div className="space-y-2 rounded-2xl bg-[#09090B]/70 border border-zinc-800/90 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-white">
                  3. Marca / Fabricante *
                </span>
                <button
                  type="button"
                  data-testid="adega-wizard-new-marca-btn"
                  onClick={() => setCreatingNewMarca((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-400/15 border border-amber-400/40 text-amber-300 text-[11px] font-bold cursor-pointer"
                >
                  <Plus size={12} />
                  <span>Nova marca</span>
                </button>
              </div>

              {brandOptions.length > 0 && (
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto no-scrollbar">
                  {brandOptions.slice(0, 18).map((opt) => {
                    const selected =
                      marcaResolution.matchedExisting &&
                      marcaResolution.canonicalMatch === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        data-testid={`adega-wizard-marca-chip-${opt.value}`}
                        onClick={() => {
                          setDraft((d) => ({ ...d, marca: opt.value }));
                          setCreatingNewMarca(false);
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition ${
                          selected
                            ? "bg-amber-400 text-[#09090B] border-amber-300"
                            : "bg-[#121215] text-zinc-300 border-zinc-800 hover:border-zinc-600"
                        }`}
                      >
                        {opt.value}
                      </button>
                    );
                  })}
                </div>
              )}

              <input
                data-testid="admin-adega-input-marca"
                type="text"
                value={draft.marca}
                onChange={(e) => setDraft((d) => ({ ...d, marca: e.target.value }))}
                placeholder={
                  creatingNewMarca
                    ? "Digite o nome da nova marca (ex.: Eisenbahn)"
                    : "Selecione acima ou digite a marca (ex.: Heineken)"
                }
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-xs text-white placeholder:text-zinc-500 outline-none"
              />

              {draft.marca.trim() && marcaResolution.matchedExisting && marcaResolution.canonicalMatch !== draft.marca.trim() && (
                <p
                  data-testid="adega-wizard-marca-canonical-hint"
                  className="text-[11px] text-[#00E676] font-semibold m-0"
                >
                  ✓ Anti-duplicidade: será vinculado à marca canônica existente{" "}
                  <strong>{marcaResolution.canonicalMatch}</strong>.
                </p>
              )}
            </div>
          </div>

          {/* PASSO 2 — IDENTIFICAÇÃO & REGRAS */}
          <div className={step === 2 ? "space-y-4" : "hidden"} data-testid="adega-wizard-step-2">
            <label className="block space-y-1">
              <span className="text-xs font-extrabold text-white">Nome do Produto *</span>
              <span className="block text-[10px] text-zinc-500">
                Título exibido em destaque no card do cliente (ex.: Heineken Long Neck)
              </span>
              <input
                data-testid="admin-adega-input-nome"
                type="text"
                value={draft.nome}
                onChange={(e) => setDraft((d) => ({ ...d, nome: e.target.value }))}
                placeholder="Ex.: Heineken Long Neck 330ml"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-extrabold text-white">Descrição / Volume</span>
                <input
                  data-testid="admin-adega-input-descricao"
                  type="text"
                  value={draft.descricao}
                  onChange={(e) => setDraft((d) => ({ ...d, descricao: e.target.value }))}
                  placeholder="Ex.: 330ml, 1L, Pack c/ 6"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none"
                />
              </label>

              {mode === "admin" && (
                <label className="block space-y-1">
                  <span className="text-xs font-extrabold text-white">Ordem de exibição</span>
                  <input
                    data-testid="admin-adega-input-ordem"
                    type="number"
                    min={1}
                    max={9999}
                    value={draft.ordem}
                    onChange={(e) => setDraft((d) => ({ ...d, ordem: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs font-mono text-white outline-none"
                  />
                </label>
              )}
            </div>

            {/* Regras de exibição no App */}
            <div className="rounded-2xl bg-[#09090B]/70 border border-zinc-800 p-3.5 space-y-2.5">
              <p className="text-xs font-extrabold text-white m-0">
                Regras e Selos no App do Cliente
              </p>

              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  data-testid="adega-wizard-check-temp"
                  type="checkbox"
                  checked={draft.suporta_temperatura}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, suporta_temperatura: e.target.checked }))
                  }
                  className="mt-0.5 accent-[#00E676] w-4 h-4 shrink-0"
                />
                <span className="text-xs text-zinc-200 leading-snug">
                  <strong className="text-emerald-300">❄️ Gelada / Natural</strong> — exibe seletor de temperatura para o cliente no cardápio
                </span>
              </label>

              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  data-testid="adega-wizard-check-combo"
                  type="checkbox"
                  checked={draft.is_combo}
                  onChange={(e) => setDraft((d) => ({ ...d, is_combo: e.target.checked }))}
                  className="mt-0.5 accent-sky-400 w-4 h-4 shrink-0"
                />
                <span className="text-xs text-zinc-200 leading-snug">
                  <strong className="text-sky-300">🧊 Combo</strong> — destaca o item no filtro rápido de Combos da loja
                </span>
              </label>

              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  data-testid="adega-wizard-check-18"
                  type="checkbox"
                  disabled={isEditingGlobalCatalogItemInStore}
                  checked={draft.proibido_menores}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, proibido_menores: e.target.checked }))
                  }
                  className="mt-0.5 accent-rose-400 w-4 h-4 shrink-0"
                />
                <span className="text-xs text-zinc-200 leading-snug">
                  <strong className="text-rose-300">🔞 Produto +18</strong> — exige confirmação de maioridade no checkout
                </span>
              </label>

              {mode === "store" && (
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    data-testid="adega-wizard-check-promo"
                    type="checkbox"
                    checked={draft.em_promocao}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, em_promocao: e.target.checked }))
                    }
                    className="mt-0.5 accent-amber-400 w-4 h-4 shrink-0"
                  />
                  <span className="text-xs text-zinc-200 leading-snug">
                    <strong className="text-amber-300">🔥 Em Promoção</strong> — entra no filtro de Promoções com preço riscado
                  </span>
                </label>
              )}

              {mode === "admin" && (
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    data-testid="adega-wizard-check-ativo"
                    type="checkbox"
                    checked={draft.ativo_padrao}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, ativo_padrao: e.target.checked }))
                    }
                    className="mt-0.5 accent-[#00E676] w-4 h-4 shrink-0"
                  />
                  <span className="text-xs text-zinc-200 leading-snug">
                    <strong>Ativo por padrão</strong> — disponível automaticamente para novas adegas
                  </span>
                </label>
              )}
            </div>
          </div>

          {/* PASSO 3 — PREÇOS & PRÉVIA AO VIVO */}
          <div className={step === 3 ? "space-y-4" : "hidden"} data-testid="adega-wizard-step-3">
            {mode === "store" && (
              <div
                data-testid="adega-wizard-avg-price-card"
                className="rounded-2xl bg-[#09090B] border border-zinc-800 px-3.5 py-2.5 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <BarChart3 size={15} className="text-amber-300 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold text-zinc-300 m-0">
                      Preço Médio nas Adegas da UBT
                    </p>
                    <p className="text-[11px] text-zinc-400 m-0">
                      {loadingAvg ? (
                        "Calculando média vigente..."
                      ) : avgStats.average !== null ? (
                        <>
                          Média:{" "}
                          <strong className="font-mono text-amber-300">
                            {formatBrl(avgStats.average)}
                          </strong>{" "}
                          ({avgStats.count} {avgStats.count === 1 ? "oferta ativa" : "ofertas ativas"}
                          {avgStats.min !== null && avgStats.max !== null && avgStats.min !== avgStats.max
                            ? ` · ${formatBrl(avgStats.min)} a ${formatBrl(avgStats.max)}`
                            : ""}
                          )
                        </>
                      ) : (
                        "Produto inédito — sem média cadastrada ainda"
                      )}
                    </p>
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-extrabold text-white">
                  {mode === "admin" ? "Valor Sugerido (R$) *" : "Seu Preço de Venda (R$) *"}
                </span>
                <input
                  data-testid="admin-adega-input-preco"
                  type="text"
                  inputMode="decimal"
                  value={draft.preco}
                  onChange={(e) => setDraft((d) => ({ ...d, preco: e.target.value }))}
                  placeholder="0,00"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm font-mono font-bold text-[#00E676] outline-none"
                />
              </label>

              {mode === "store" && draft.em_promocao && (
                <label className="block space-y-1">
                  <span className="text-xs font-extrabold text-amber-300">
                    Preço Promocional (R$)
                  </span>
                  <input
                    data-testid="adega-wizard-input-promo-preco"
                    type="text"
                    inputMode="decimal"
                    value={draft.preco_promocional}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, preco_promocional: e.target.value }))
                    }
                    placeholder="Menor que o normal"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-amber-400/50 text-sm font-mono font-bold text-amber-300 outline-none"
                  />
                </label>
              )}
            </div>

            {/* PRÉVIA AO VIVO DO CARD NO APP DO CLIENTE */}
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-amber-300">
                <Eye size={13} />
                <span>Como o cliente vai ver no App</span>
              </div>

              <div
                data-testid="adega-live-preview-card"
                className="rounded-2xl bg-[#09090B] border border-zinc-800 p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                        {effectiveTipoPreview} · {effectiveMarcaPreview}
                      </span>
                      {draft.proibido_menores && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/35 text-[9px] font-extrabold text-rose-300">
                          +18
                        </span>
                      )}
                      {draft.em_promocao && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-400 text-zinc-950 text-[9px] font-extrabold inline-flex items-center gap-0.5">
                          <Flame size={9} /> Promo
                        </span>
                      )}
                      {draft.is_combo && (
                        <span className="px-1.5 py-0.5 rounded bg-sky-400/20 border border-sky-400/40 text-sky-300 text-[9px] font-extrabold">
                          🧊 Combo
                        </span>
                      )}
                    </div>
                    <p className="font-display text-sm font-extrabold text-white m-0 leading-snug">
                      {draft.nome.trim() || "Nome do produto aparece aqui"}
                    </p>
                    {draft.descricao.trim() && (
                      <p className="text-xs text-zinc-400 m-0">{draft.descricao.trim()}</p>
                    )}
                  </div>
                  <div className="w-10 h-10 rounded-xl bg-[#121215] border border-zinc-800 flex items-center justify-center text-[#00E676] shrink-0">
                    <Wine size={18} />
                  </div>
                </div>

                {draft.suporta_temperatura && (
                  <div className="flex items-center gap-1.5">
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-400/15 border border-emerald-400/40 text-[10px] font-bold text-emerald-300 inline-flex items-center gap-1">
                      <Snowflake size={10} /> Gelada
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-700 text-[10px] font-bold text-zinc-300">
                      🌡️ Natural
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between pt-2 border-t border-zinc-800/80">
                  <div className="flex items-baseline gap-2">
                    {hasValidPromo ? (
                      <>
                        <span className="text-xs font-mono line-through text-zinc-500">
                          {formatBrl(safePrice)}
                        </span>
                        <span className="font-mono text-base font-black text-amber-300">
                          {formatBrl(parsedPromo)}
                        </span>
                      </>
                    ) : (
                      <span className="font-mono text-base font-black text-[#00E676]">
                        {formatBrl(safePrice)}
                      </span>
                    )}
                  </div>
                  <span className="px-3 py-1.5 rounded-xl bg-[#00E676] text-[#09090B] text-[11px] font-extrabold inline-flex items-center gap-1">
                    <Sparkles size={11} /> + Adicionar
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Rodapé fixo */}
        <div className="shrink-0 px-5 py-3.5 border-t border-zinc-800 bg-[#09090B]/80 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                className="inline-flex items-center gap-1 px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-700 text-xs font-bold text-zinc-200 cursor-pointer"
              >
                <ChevronLeft size={14} />
                <span>Voltar</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-700 text-xs font-bold text-zinc-300 cursor-pointer"
              >
                Cancelar
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {step < 3 && (
              <button
                type="button"
                data-testid="adega-wizard-next-btn"
                onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
                className="inline-flex items-center gap-1 px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#09090B] border-0 text-xs font-extrabold cursor-pointer"
              >
                <span>Próximo</span>
                <ChevronRight size={14} />
              </button>
            )}
            <button
              type="button"
              data-testid={mode === "admin" ? "admin-adega-save-btn" : "adega-own-save-btn"}
              disabled={saving}
              onClick={handleSaveClick}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold cursor-pointer disabled:opacity-50"
            >
              <Check size={14} />
              <span>
                {saving
                  ? "Salvando..."
                  : isEditing
                    ? "Salvar Alterações"
                    : "Salvar Produto"}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
