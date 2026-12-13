import { useEffect, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  CupSoda,
  Eye,
  Flame,
  Pizza,
  Plus,
  Sparkles,
  Wand2,
  X,
} from "lucide-react";
import {
  PIZZA_GRUPOS_CARDAPIO,
  PIZZA_INGREDIENTES_PRINCIPAIS,
  PIZZA_SECOES,
  PIZZA_TAMANHOS,
  buildAllSizePrices,
  formatBrl,
  isPizzaFlavorSecao,
  isPromoGrupoCardapio,
  type PizzaIngredientePrincipalKey,
  type PizzaSecaoKey,
  type PizzaSizePricesMap,
  type PizzaTamanhoKey,
} from "@/lib/pizzasCatalog";
import {
  PIZZA_INGREDIENTE_QUICK_TAGS,
  extractIngredientTagsFromDescription,
  inferPizzaTaxonomyFromGrupo,
  normalizeTaxonomyKey,
} from "@/lib/catalogTaxonomy";

export type PizzaWizardKind = "sabor" | "borda" | "bebida";

export interface PizzaWizardDraft {
  id?: string;
  kind: PizzaWizardKind;
  secao: PizzaSecaoKey;
  ingrediente_principal: PizzaIngredientePrincipalKey;
  grupo_cardapio: string;
  em_promocao: boolean;
  nome: string;
  descricao: string;
  volume?: string;
  bebida_categoria?: string;
  ingredientes_tags: string[];
  preco: string;
  precos_tamanhos: Partial<Record<PizzaTamanhoKey, string>>;
  permite_meio_a_meio: boolean;
  ativo_padrao: boolean;
  ordem: string;
}

export interface PizzaMenuWizardModalProps {
  isOpen: boolean;
  mode: "admin" | "store";
  title: string;
  isEditing: boolean;
  initialDraft: PizzaWizardDraft;
  activeSizes?: PizzaTamanhoKey[];
  sizeMultipliers?: { broto: number; media: number; familia: number };
  saving: boolean;
  errorMsg?: string | null;
  onClose: () => void;
  onSubmit: (
    resolvedDraft: PizzaWizardDraft,
    computedSizePrices: PizzaSizePricesMap,
  ) => Promise<void> | void;
}

const STEP_META = [
  { num: 1 as const, label: "Vitrine" },
  { num: 2 as const, label: "Detalhes & Tags" },
  { num: 3 as const, label: "Preços & Prévia" },
];

export function PizzaMenuWizardModal({
  isOpen,
  mode,
  title,
  isEditing,
  initialDraft,
  activeSizes = ["broto", "media", "grande", "familia"],
  sizeMultipliers = { broto: 0.65, media: 0.85, familia: 1.25 },
  saving,
  errorMsg,
  onClose,
  onSubmit,
}: PizzaMenuWizardModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [draft, setDraft] = useState<PizzaWizardDraft>(initialDraft);
  const [customTagInput, setCustomTagInput] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setDraft(initialDraft);
    setStep(1);
    setCustomTagInput("");
    setLocalError(null);
  }, [isOpen, initialDraft]);

  if (!isOpen) return null;

  const isFlavor = draft.kind === "sabor";
  const parsedBasePrice = Number(draft.preco.replace(",", ".").trim());
  const safePrice = Number.isFinite(parsedBasePrice) && parsedBasePrice >= 0 ? parsedBasePrice : 0;

  const recalcSizePricesFromGrande = (grandeVal: number) => {
    const computed = buildAllSizePrices(grandeVal, null, sizeMultipliers);
    setDraft((d) => ({
      ...d,
      precos_tamanhos: {
        broto: computed.broto.toFixed(2).replace(".", ","),
        media: computed.media.toFixed(2).replace(".", ","),
        grande: computed.grande.toFixed(2).replace(".", ","),
        familia: computed.familia.toFixed(2).replace(".", ","),
      },
    }));
  };

  const handleSelectKind = (kind: PizzaWizardKind) => {
    if (isEditing) return;
    if (kind === "borda") {
      setDraft((d) => ({
        ...d,
        kind: "borda",
        secao: "bordas",
        ingrediente_principal: "bordas_adicionais",
        permite_meio_a_meio: false,
        em_promocao: false,
        preco: d.preco === "65,00" || d.preco === "58,00" ? "12,00" : d.preco,
      }));
      return;
    }
    if (kind === "bebida") {
      setDraft((d) => ({
        ...d,
        kind: "bebida",
        secao: "bebidas",
        ingrediente_principal: "bebidas",
        permite_meio_a_meio: false,
        em_promocao: false,
        volume: d.volume || "2L",
        bebida_categoria: d.bebida_categoria || "Refrigerantes",
        preco: d.preco === "65,00" || d.preco === "58,00" ? "14,00" : d.preco,
      }));
      return;
    }
    const inferred = inferPizzaTaxonomyFromGrupo(draft.grupo_cardapio || "Tradicionais");
    setDraft((d) => ({
      ...d,
      kind: "sabor",
      secao: inferred.secao,
      ingrediente_principal: inferred.ingrediente_principal,
      em_promocao: inferred.em_promocao,
      permite_meio_a_meio: true,
    }));
  };

  const toggleTag = (tag: string) => {
    const key = normalizeTaxonomyKey(tag);
    setDraft((d) => {
      const exists = d.ingredientes_tags.some((t) => normalizeTaxonomyKey(t) === key);
      return {
        ...d,
        ingredientes_tags: exists
          ? d.ingredientes_tags.filter((t) => normalizeTaxonomyKey(t) !== key)
          : [...d.ingredientes_tags, tag.trim().toLowerCase()],
      };
    });
  };

  const addCustomTag = () => {
    const clean = customTagInput.trim().toLowerCase();
    if (!clean) return;
    const key = normalizeTaxonomyKey(clean);
    setDraft((d) => {
      if (d.ingredientes_tags.some((t) => normalizeTaxonomyKey(t) === key)) return d;
      return { ...d, ingredientes_tags: [...d.ingredientes_tags, clean] };
    });
    setCustomTagInput("");
  };

  const handleSaveClick = () => {
    if (!draft.nome.trim()) {
      setLocalError("Informe o nome do sabor ou item.");
      return;
    }
    if (!Number.isFinite(parsedBasePrice) || parsedBasePrice < 0) {
      setLocalError("Informe um preço válido.");
      return;
    }

    const sizeMap: PizzaSizePricesMap = {};
    if (isFlavor && mode === "store") {
      const fallbackAll = buildAllSizePrices(safePrice, null, sizeMultipliers);
      for (const sz of activeSizes) {
        const rawStr = draft.precos_tamanhos[sz];
        const parsed = rawStr ? Number(rawStr.replace(",", ".").trim()) : fallbackAll[sz];
        sizeMap[sz] =
          Number.isFinite(parsed) && parsed >= 0
            ? Number(parsed.toFixed(2))
            : fallbackAll[sz];
      }
    }

    setLocalError(null);
    const mergedTags = extractIngredientTagsFromDescription(
      draft.descricao,
      draft.ingredientes_tags,
    );
    void onSubmit(
      {
        ...draft,
        nome: draft.nome.trim(),
        descricao: draft.descricao.trim(),
        ingredientes_tags: mergedTags,
        em_promocao: isFlavor
          ? draft.em_promocao || isPromoGrupoCardapio(draft.grupo_cardapio)
          : false,
      },
      sizeMap,
    );
  };

  const kindLabel =
    draft.kind === "borda"
      ? "🧀 Borda Recheada"
      : draft.kind === "bebida"
        ? "🥤 Bebida"
        : "🍕 Sabor";

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-testid={mode === "admin" ? "admin-pizzas-form-modal" : "pizza-item-modal"}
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
              {/* Breadcrumb dinâmico */}
              <div
                data-testid="pizza-wizard-breadcrumb"
                className="flex flex-wrap items-center gap-1 text-[11px] text-zinc-400 mt-1"
              >
                <span className="text-[#00E676] font-bold">{kindLabel}</span>
                {isFlavor && (
                  <>
                    <span>›</span>
                    <span className="text-amber-300 font-semibold">
                      {mode === "store" ? draft.grupo_cardapio : draft.secao}
                    </span>
                  </>
                )}
                {draft.nome.trim() && (
                  <>
                    <span>›</span>
                    <span className="text-white font-bold truncate max-w-[180px]">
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

          <div className="grid grid-cols-3 gap-1.5">
            {STEP_META.map((s) => {
              const active = step === s.num;
              const done = step > s.num;
              return (
                <button
                  key={s.num}
                  type="button"
                  data-testid={`pizza-wizard-step-tab-${s.num}`}
                  onClick={() => setStep(s.num)}
                  className={`py-2 px-2 rounded-xl text-[11px] font-extrabold border cursor-pointer transition flex items-center justify-center gap-1.5 ${
                    active
                      ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                      : done
                        ? "bg-[#00E676]/15 text-[#00E676] border-[#00E676]/35"
                        : "bg-[#09090B] text-zinc-400 border-zinc-800 hover:text-white"
                  }`}
                >
                  <span className="font-mono">{done ? "✓" : `${s.num}/3`}</span>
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

          {/* PASSO 1 — TIPO & VITRINE */}
          <div className={step === 1 ? "space-y-4" : "hidden"} data-testid="pizza-wizard-step-1">
            {!isEditing && (
              <div className="space-y-1.5">
                <span className="text-xs font-extrabold text-white block">
                  1. O que você está cadastrando? *
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { key: "sabor", label: "🍕 Sabor", desc: "Step 1 · Vitrine" },
                      { key: "borda", label: "🧀 Borda", desc: "Step 4 · Bordas" },
                      { key: "bebida", label: "🥤 Bebida", desc: "Step 5 · Bebidas" },
                    ] as const
                  ).map((k) => {
                    const active = draft.kind === k.key;
                    return (
                      <button
                        key={k.key}
                        type="button"
                        data-testid={`pizza-wizard-kind-${k.key}`}
                        onClick={() => handleSelectKind(k.key)}
                        className={`p-2.5 rounded-xl border text-left cursor-pointer transition ${
                          active
                            ? "bg-[#00E676]/15 border-[#00E676] text-white"
                            : "bg-[#09090B] border-zinc-800 text-zinc-400 hover:text-white"
                        }`}
                      >
                        <div className="text-xs font-extrabold">{k.label}</div>
                        <div className="text-[10px] opacity-75 mt-0.5">{k.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {isFlavor ? (
              <>
                {mode === "store" && (
                  <div className="space-y-2 rounded-2xl bg-[#09090B]/70 border border-zinc-800 p-3.5">
                    <div>
                      <span className="text-xs font-extrabold text-white block">
                        2. Aba da Vitrine (Onde o cliente encontra este sabor) *
                      </span>
                      <span className="text-[10px] text-zinc-400">
                        Escolher a aba já preenche automaticamente a Seção e o Ingrediente Principal.
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {PIZZA_GRUPOS_CARDAPIO.map((grupo) => {
                        const selected = draft.grupo_cardapio === grupo;
                        const promo = isPromoGrupoCardapio(grupo);
                        return (
                          <button
                            key={grupo}
                            type="button"
                            data-testid={`pizza-wizard-grupo-chip-${grupo}`}
                            onClick={() => {
                              const inf = inferPizzaTaxonomyFromGrupo(grupo);
                              setDraft((d) => ({
                                ...d,
                                grupo_cardapio: grupo,
                                secao: isEditing ? d.secao : inf.secao,
                                ingrediente_principal: isEditing
                                  ? d.ingrediente_principal
                                  : inf.ingrediente_principal,
                                em_promocao: promo ? true : d.em_promocao,
                              }));
                            }}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer transition ${
                              selected
                                ? promo
                                  ? "bg-amber-400 text-zinc-950 border-amber-300"
                                  : "bg-[#00E676] text-zinc-950 border-[#00E676]"
                                : "bg-[#121215] text-zinc-300 border-zinc-800 hover:border-zinc-600"
                            }`}
                          >
                            {promo ? `🔥 ${grupo}` : grupo}
                          </button>
                        );
                      })}
                    </div>
                    <select
                      data-testid="pizza-own-grupo-select"
                      value={draft.grupo_cardapio}
                      onChange={(e) => {
                        const grupo = e.target.value;
                        const inf = inferPizzaTaxonomyFromGrupo(grupo);
                        setDraft((d) => ({
                          ...d,
                          grupo_cardapio: grupo,
                          secao: isEditing ? d.secao : inf.secao,
                          ingrediente_principal: isEditing
                            ? d.ingrediente_principal
                            : inf.ingrediente_principal,
                          em_promocao: isPromoGrupoCardapio(grupo) ? true : d.em_promocao,
                        }));
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-[#121215] border border-zinc-800 text-xs text-white outline-none"
                    >
                      {PIZZA_GRUPOS_CARDAPIO.map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <span className="text-xs font-bold text-zinc-300">
                      Seção Técnica (Catálogo)
                    </span>
                    <select
                      data-testid="pizza-wizard-secao-select"
                      value={draft.secao}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, secao: e.target.value as PizzaSecaoKey }))
                      }
                      className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-white outline-none"
                    >
                      {PIZZA_SECOES.filter((s) =>
                        mode === "admin" ? true : isPizzaFlavorSecao(s.key),
                      ).map((s) => (
                        <option key={s.key} value={s.key}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="text-xs font-bold text-zinc-300">
                      Ingrediente Principal (Filtro)
                    </span>
                    <select
                      data-testid="pizza-wizard-ingrediente-select"
                      value={draft.ingrediente_principal}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          ingrediente_principal: e.target.value as PizzaIngredientePrincipalKey,
                        }))
                      }
                      className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-white outline-none"
                    >
                      {PIZZA_INGREDIENTES_PRINCIPAIS.map((ing) => (
                        <option key={ing.key} value={ing.key}>
                          {ing.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </>
            ) : (
              <div className="rounded-2xl bg-[#00E676]/10 border border-[#00E676]/30 p-3.5 text-xs text-emerald-100 space-y-1">
                <p className="font-extrabold text-[#00E676] m-0">
                  {draft.kind === "borda"
                    ? "🧀 Borda Recheada — Step 4 do Cliente"
                    : "🥤 Bebida — Step 5 do Cliente"}
                </p>
                <p className="m-0 text-zinc-300">
                  {mode === "store"
                    ? draft.kind === "borda"
                      ? "Salva diretamente na tabela oficial de bordas da sua pizzaria e aparece imediatamente no Step 4 do cliente."
                      : "Salva diretamente na tabela oficial de bebidas da sua pizzaria e aparece imediatamente no Step 5 do cliente."
                    : "Salvo no catálogo global UBT para que qualquer pizzaria possa importar em 1 clique."}
                </p>
              </div>
            )}
          </div>

          {/* PASSO 2 — IDENTIFICAÇÃO, TAGS & REGRAS */}
          <div className={step === 2 ? "space-y-4" : "hidden"} data-testid="pizza-wizard-step-2">
            <label className="block space-y-1">
              <span className="text-xs font-extrabold text-white">
                {draft.kind === "borda"
                  ? "Nome da Borda *"
                  : draft.kind === "bebida"
                    ? "Nome da Bebida *"
                    : "Nome do Sabor *"}
              </span>
              <input
                data-testid={mode === "admin" ? "admin-pizza-form-nome" : "pizza-own-nome-input"}
                type="text"
                value={draft.nome}
                onChange={(e) => setDraft((d) => ({ ...d, nome: e.target.value }))}
                placeholder={
                  draft.kind === "borda"
                    ? "Ex.: Borda de Catupiry Original"
                    : draft.kind === "bebida"
                      ? "Ex.: Coca-Cola"
                      : "Ex.: Calabresa Especial"
                }
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none"
              />
            </label>

            {draft.kind === "bebida" && mode === "store" ? (
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Volume / Embalagem</span>
                  <input
                    data-testid="pizza-bebida-volume-input"
                    type="text"
                    value={draft.volume || ""}
                    onChange={(e) => setDraft((d) => ({ ...d, volume: e.target.value }))}
                    placeholder="Ex.: 2L, 350ml, 600ml"
                    className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-white outline-none"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Categoria</span>
                  <select
                    value={draft.bebida_categoria || "Refrigerantes"}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, bebida_categoria: e.target.value }))
                    }
                    className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-white outline-none"
                  >
                    <option value="Refrigerantes">Refrigerantes</option>
                    <option value="Sucos">Sucos</option>
                    <option value="Águas">Águas</option>
                    <option value="Cervejas">Cervejas</option>
                    <option value="Outros">Outros</option>
                  </select>
                </label>
              </div>
            ) : (
              <label className="block space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-white">
                    Descrição / Ingredientes
                  </span>
                  {isFlavor && (
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((d) => ({
                          ...d,
                          ingredientes_tags: extractIngredientTagsFromDescription(
                            d.descricao,
                            d.ingredientes_tags,
                          ),
                        }))
                      }
                      className="inline-flex items-center gap-1 text-[10px] font-bold text-[#00E676] bg-transparent border-0 cursor-pointer"
                    >
                      <Wand2 size={11} />
                      <span>Detectar tags automaticamente</span>
                    </button>
                  )}
                </div>
                <textarea
                  rows={2}
                  value={draft.descricao}
                  onChange={(e) => setDraft((d) => ({ ...d, descricao: e.target.value }))}
                  placeholder={
                    draft.kind === "borda"
                      ? "Ex.: Recheio cremoso de Catupiry original assado na borda"
                      : "Ex.: Molho de tomate artesanal, muçarela, calabresa fatiada e cebola"
                  }
                  className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none resize-none"
                />
              </label>
            )}

            {/* Tags clicáveis (zero vírgula obrigatória) */}
            {isFlavor && (
              <div className="rounded-2xl bg-[#09090B]/70 border border-zinc-800 p-3.5 space-y-2">
                <span className="text-xs font-extrabold text-white block">
                  Tags de Busca Rápida (clique para marcar)
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {PIZZA_INGREDIENTE_QUICK_TAGS.map((tag) => {
                    const active = draft.ingredientes_tags.some(
                      (t) => normalizeTaxonomyKey(t) === normalizeTaxonomyKey(tag),
                    );
                    return (
                      <button
                        key={tag}
                        type="button"
                        data-testid={`pizza-wizard-tag-${tag}`}
                        onClick={() => toggleTag(tag)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold border cursor-pointer transition ${
                          active
                            ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                            : "bg-[#121215] text-zinc-300 border-zinc-800 hover:border-zinc-600"
                        }`}
                      >
                        {active ? `✓ ${tag}` : tag}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={customTagInput}
                    onChange={(e) => setCustomTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addCustomTag();
                      }
                    }}
                    placeholder="Outra tag (ex.: gorgonzola)..."
                    className="flex-1 px-3 py-1.5 rounded-lg bg-[#121215] border border-zinc-800 text-xs text-white outline-none"
                  />
                  <button
                    type="button"
                    onClick={addCustomTag}
                    className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-white border-0 cursor-pointer inline-flex items-center gap-1"
                  >
                    <Plus size={12} /> Adicionar
                  </button>
                </div>
              </div>
            )}

            {/* Regras contextuais */}
            <div className="flex flex-wrap gap-3 pt-1">
              {isFlavor && (
                <label className="inline-flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.permite_meio_a_meio}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, permite_meio_a_meio: e.target.checked }))
                    }
                    className="accent-[#00E676] w-4 h-4"
                  />
                  <span>Permite Meio a Meio (½ + ½)</span>
                </label>
              )}
              {isFlavor && mode === "store" && (
                <label className="inline-flex items-center gap-2 text-xs text-amber-300 font-bold cursor-pointer">
                  <input
                    data-testid="pizza-own-promocao-checkbox"
                    type="checkbox"
                    checked={draft.em_promocao}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, em_promocao: e.target.checked }))
                    }
                    className="accent-amber-400 w-4 h-4"
                  />
                  <span>Em Promoção 🔥</span>
                </label>
              )}
              {mode === "admin" && (
                <label className="inline-flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.ativo_padrao}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, ativo_padrao: e.target.checked }))
                    }
                    className="accent-[#00E676] w-4 h-4"
                  />
                  <span>Ativo por padrão</span>
                </label>
              )}
            </div>
          </div>

          {/* PASSO 3 — PREÇOS (4 TAMANHOS) & PRÉVIA AO VIVO */}
          <div className={step === 3 ? "space-y-4" : "hidden"} data-testid="pizza-wizard-step-3">
            <label className="block space-y-1">
              <span className="text-xs font-extrabold text-white">
                {isFlavor
                  ? mode === "admin"
                    ? "Preço Sugerido Grande — 8 fatias (R$) *"
                    : "Preço Base — Grande 8 fatias (R$) *"
                  : "Preço de Venda (R$) *"}
              </span>
              <div className="flex items-center gap-2">
                <input
                  data-testid={
                    mode === "admin" ? "admin-pizza-form-preco" : "pizza-own-preco-input"
                  }
                  type="text"
                  inputMode="decimal"
                  value={draft.preco}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setDraft((d) => ({
                      ...d,
                      preco: nextVal,
                      precos_tamanhos: { ...d.precos_tamanhos, grande: nextVal },
                    }));
                  }}
                  className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] font-mono text-sm font-bold text-[#00E676] outline-none"
                />
                {isFlavor && mode === "store" && (
                  <button
                    type="button"
                    data-testid="pizza-wizard-recalc-sizes-btn"
                    onClick={() => recalcSizePricesFromGrande(safePrice)}
                    className="px-3 py-2.5 rounded-xl bg-amber-400/15 border border-amber-400/40 text-amber-300 text-[11px] font-bold cursor-pointer shrink-0"
                  >
                    Sugerir 4 tamanhos
                  </button>
                )}
              </div>
            </label>

            {/* Grade dos 4 tamanhos na loja */}
            {isFlavor && mode === "store" && (
              <div className="grid grid-cols-2 gap-2.5">
                {activeSizes.map((sz) => {
                  const meta = PIZZA_TAMANHOS.find((t) => t.key === sz);
                  const fallback = buildAllSizePrices(safePrice, null, sizeMultipliers)[sz];
                  const val =
                    draft.precos_tamanhos[sz] ?? fallback.toFixed(2).replace(".", ",");
                  return (
                    <label
                      key={sz}
                      className="rounded-xl bg-[#09090B] border border-zinc-800 p-2.5 space-y-1 block"
                    >
                      <div className="flex items-center justify-between text-[11px] font-bold">
                        <span className="text-zinc-200">{meta?.label || sz}</span>
                        <span className="text-zinc-500 font-mono">{meta?.fatias}f</span>
                      </div>
                      <input
                        data-testid={`pizza-wizard-size-${sz}`}
                        type="text"
                        inputMode="decimal"
                        value={val}
                        onChange={(e) => {
                          const v = e.target.value;
                          setDraft((d) => ({
                            ...d,
                            ...(sz === "grande" ? { preco: v } : {}),
                            precos_tamanhos: { ...d.precos_tamanhos, [sz]: v },
                          }));
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[#121215] border border-zinc-800 text-xs font-mono text-white outline-none"
                      />
                    </label>
                  );
                })}
              </div>
            )}

            {/* PRÉVIA AO VIVO DO CARD NO APP DO CLIENTE */}
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-amber-300">
                <Eye size={13} />
                <span>Como o cliente vai ver no App</span>
              </div>

              <div
                data-testid="pizza-live-preview-card"
                className="rounded-2xl bg-[#09090B] border border-zinc-800 p-4 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {isFlavor && (
                        <span className="px-2 py-0.5 rounded-full bg-zinc-900 border border-zinc-700 text-[10px] font-bold text-zinc-300">
                          {mode === "store" ? draft.grupo_cardapio : draft.secao}
                        </span>
                      )}
                      {isFlavor &&
                        (draft.em_promocao || isPromoGrupoCardapio(draft.grupo_cardapio)) && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-400 text-zinc-950 text-[10px] font-extrabold inline-flex items-center gap-0.5">
                            <Flame size={10} /> Promoção
                          </span>
                        )}
                      {draft.kind === "bebida" && draft.volume && (
                        <span className="px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-500/35 text-sky-300 text-[10px] font-bold">
                          {draft.volume}
                        </span>
                      )}
                    </div>
                    <p className="font-display text-sm font-extrabold text-white m-0">
                      {draft.nome.trim() || "Nome do item aparece aqui"}
                    </p>
                    {draft.descricao.trim() && (
                      <p className="text-xs text-zinc-400 m-0 leading-snug">
                        {draft.descricao.trim()}
                      </p>
                    )}
                  </div>
                  <div className="w-10 h-10 rounded-xl bg-[#121215] border border-zinc-800 flex items-center justify-center text-[#00E676] shrink-0">
                    {draft.kind === "bebida" ? <CupSoda size={18} /> : <Pizza size={18} />}
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-zinc-800/80">
                  <div>
                    <span className="font-mono text-base font-black text-[#00E676]">
                      {draft.kind === "borda" && safePrice <= 0
                        ? "Grátis"
                        : formatBrl(safePrice)}
                    </span>
                    {isFlavor && (
                      <span className="text-[10px] text-zinc-500 ml-1.5">Grande (8 fatias)</span>
                    )}
                  </div>
                  <span className="px-3 py-1.5 rounded-xl bg-[#00E676] text-[#09090B] text-[11px] font-extrabold inline-flex items-center gap-1">
                    <Sparkles size={11} /> + Escolher
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Rodapé fixo */}
        <div className="shrink-0 px-5 py-3.5 border-t border-zinc-800 bg-[#09090B]/80 flex items-center justify-between gap-2">
          <div>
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
                data-testid="pizza-wizard-next-btn"
                onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
                className="inline-flex items-center gap-1 px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#09090B] border-0 text-xs font-extrabold cursor-pointer"
              >
                <span>Próximo</span>
                <ChevronRight size={14} />
              </button>
            )}
            <button
              type="button"
              data-testid={
                mode === "admin" ? "admin-pizza-form-submit" : "pizza-own-save-btn"
              }
              disabled={saving}
              onClick={handleSaveClick}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold cursor-pointer disabled:opacity-50"
            >
              <Check size={14} />
              <span>{saving ? "Salvando..." : isEditing ? "Salvar Alterações" : "Salvar Item"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
