import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  CupSoda,
  Flame,
  Globe2,
  Loader2,
  Package,
  Pizza,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Wine,
  X,
} from "lucide-react";
import {
  PIZZA_BEBIDA_CATEGORIAS,
  PIZZA_PROMO_OPTIONS,
  PIZZA_SABOR_CATEGORIAS,
  PIZZA_TAMANHOS,
  PIZZA_VINHO_NACIONALIDADES,
  formatBrl,
  type PizzaPromoOption,
  type PizzaSaborCategoria,
  type PizzaSizePricesMap,
  type PizzaTamanhoKey,
} from "@/lib/pizzasCatalog";

export type StructuredPizzaItemKind = "sabor" | "borda" | "bebida" | "outros";
export type StructuredPizzaModalMode = "create" | "edit" | "duplicate";

export interface StructuredPizzaDraft {
  kind: StructuredPizzaItemKind;
  nome: string;
  // Sabor
  promocao: PizzaPromoOption;
  categoria_sabor: PizzaSaborCategoria;
  categorias_sabor: PizzaSaborCategoria[];
  ingredientes: string[];
  descricao: string;
  permite_meio_a_meio: boolean;
  tamanhos_disponiveis: Record<PizzaTamanhoKey, boolean>;
  precos_tamanhos: Record<PizzaTamanhoKey, string>;
  // Borda, Bebida & Outros
  preco: string;
  // Bebida
  volume: string;
  bebida_categoria: string;
  nacionalidade: string;
}

export interface PizzaStructuredItemModalProps {
  open: boolean;
  mode: StructuredPizzaModalMode;
  initialDraft: StructuredPizzaDraft;
  saving?: boolean;
  onClose: () => void;
  onSave: (draft: StructuredPizzaDraft, computedSizes: PizzaSizePricesMap) => Promise<void> | void;
}

export const DEFAULT_SABOR_INGREDIENTES: readonly string[] = [
  "Abobrinha",
  "Alho frito",
  "Alho-poró",
  "Azeitona preta",
  "Azeitona verde",
  "Bacon",
  "Banana",
  "Berinjela",
  "Brócolis",
  "Calabresa",
  "Camarão",
  "Canela",
  "Carne seca",
  "Catupiry",
  "Cebola",
  "Cebola roxa",
  "Champignon",
  "Cheddar",
  "Chocolate ao leite",
  "Chocolate branco",
  "Coco ralado",
  "Cream cheese",
  "Doce de leite",
  "Escarola",
  "Frango desfiado",
  "Gorgonzola",
  "Goiabada",
  "Leite condensado",
  "Lombo canadense",
  "Manjericão",
  "Milho verde",
  "Molho de tomate",
  "Morango",
  "Muçarela",
  "Nutella",
  "Orégano",
  "Ovo",
  "Palmito",
  "Parmesão",
  "Peito de peru",
  "Pepperoni",
  "Pimentão",
  "Presunto",
  "Provolone",
  "Queijo coalho",
  "Requeijão",
  "Rúcula",
  "Salame",
  "Tomate",
  "Tomate seco",
];

export const DEFAULT_BORDA_INGREDIENTES: readonly string[] = [
  "Alho",
  "Bacon",
  "Calabresa",
  "Catupiry",
  "Cheddar",
  "Chocolate ao leite",
  "Chocolate branco",
  "Cream cheese",
  "Doce de leite",
  "Goiabada",
  "Gorgonzola",
  "Muçarela",
  "Nutella",
  "Orégano",
  "Parmesão",
  "Provolone",
  "Requeijão cremoso",
];

const QUICK_VOLUMES = ["350ml", "500ml", "600ml", "750ml", "1L", "1,5L", "2L"];

export function buildDescriptionFromIngredients(items: string[]): string {
  const clean = items.map((s) => s.trim()).filter(Boolean);
  if (clean.length === 0) return "";
  if (clean.length === 1) return clean[0];
  if (clean.length === 2) return `${clean[0]} e ${clean[1]}`;
  return `${clean.slice(0, -1).join(", ")} e ${clean[clean.length - 1]}`;
}

export function parseBrlNumber(raw: string): number {
  const cleaned = String(raw || "")
    .replace(/[^\d.,]/g, "")
    .replace(",", ".");
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? Math.round((n + Number.EPSILON) * 100) / 100 : 0;
}

function normalizeDraftSnapshot(d: StructuredPizzaDraft): string {
  return JSON.stringify({
    kind: d.kind,
    nome: d.nome.trim(),
    promocao: d.promocao,
    categoria_sabor: d.categoria_sabor,
    categorias_sabor: [...(d.categorias_sabor || [d.categoria_sabor])].sort(),
    ingredientes: [...d.ingredientes]
      .map((i) => i.trim().toLowerCase())
      .filter(Boolean)
      .sort(),
    descricao: d.descricao.trim(),
    permite_meio_a_meio: Boolean(d.permite_meio_a_meio),
    tamanhos_disponiveis: {
      broto: Boolean(d.tamanhos_disponiveis?.broto),
      media: Boolean(d.tamanhos_disponiveis?.media),
      grande: Boolean(d.tamanhos_disponiveis?.grande),
      familia: Boolean(d.tamanhos_disponiveis?.familia),
    },
    precos_tamanhos: {
      broto: d.precos_tamanhos.broto.trim(),
      media: d.precos_tamanhos.media.trim(),
      grande: d.precos_tamanhos.grande.trim(),
      familia: d.precos_tamanhos.familia.trim(),
    },
    preco: d.preco.trim(),
    volume: d.volume.trim(),
    bebida_categoria: d.bebida_categoria.trim(),
    nacionalidade: d.nacionalidade.trim(),
  });
}

function sortPtBr(list: string[]): string[] {
  return [...list].sort((a, b) => a.localeCompare(b, "pt-BR", { sensitivity: "base" }));
}

export function PizzaStructuredItemModal({
  open,
  mode,
  initialDraft,
  saving = false,
  onClose,
  onSave,
}: PizzaStructuredItemModalProps) {
  const [draft, setDraft] = useState<StructuredPizzaDraft>(initialDraft);
  const [ingSearch, setIngSearch] = useState("");
  const [customIngredientsPool, setCustomIngredientsPool] = useState<string[]>([]);
  const [descManuallyEdited, setDescManuallyEdited] = useState(false);

  // Vinhos — adicionar nacionalidade customizada
  const [customNationalities, setCustomNationalities] = useState<string[]>([]);
  const [addingCustomNat, setAddingCustomNat] = useState(false);
  const [customNatInput, setCustomNatInput] = useState("");

  const initialSnapshotRef = useRef<string>(normalizeDraftSnapshot(initialDraft));

  useEffect(() => {
    if (!open) return;
    setDraft(initialDraft);
    initialSnapshotRef.current = normalizeDraftSnapshot(initialDraft);
    setIngSearch("");
    setDescManuallyEdited(Boolean(initialDraft.descricao.trim()));
    setAddingCustomNat(false);
    setCustomNatInput("");

    // Se o item já vier com ingredientes ou nacionalidade fora da lista padrão, incluir no pool
    const basePool =
      initialDraft.kind === "borda" ? DEFAULT_BORDA_INGREDIENTES : DEFAULT_SABOR_INGREDIENTES;
    const baseLower = new Set(basePool.map((x) => x.toLowerCase()));
    const extraIngs = (initialDraft.ingredientes || []).filter(
      (x) => x.trim() && !baseLower.has(x.trim().toLowerCase()),
    );
    setCustomIngredientsPool(extraIngs);

    const natBase = new Set(PIZZA_VINHO_NACIONALIDADES.map((n) => n.toLowerCase()));
    if (
      initialDraft.nacionalidade?.trim() &&
      !natBase.has(initialDraft.nacionalidade.trim().toLowerCase())
    ) {
      setCustomNationalities([initialDraft.nacionalidade.trim()]);
    } else {
      setCustomNationalities([]);
    }
  }, [open, initialDraft]);

  const allIngredientsAlphabetical = useMemo(() => {
    const base = draft.kind === "borda" ? DEFAULT_BORDA_INGREDIENTES : DEFAULT_SABOR_INGREDIENTES;
    const seen = new Map<string, string>();
    for (const item of [...base, ...customIngredientsPool, ...draft.ingredientes]) {
      const trimmed = item.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (!seen.has(key)) seen.set(key, trimmed);
    }
    return sortPtBr(Array.from(seen.values()));
  }, [draft.kind, draft.ingredientes, customIngredientsPool]);

  const filteredIngredients = useMemo(() => {
    const q = ingSearch.trim().toLowerCase();
    if (!q) return allIngredientsAlphabetical;
    return allIngredientsAlphabetical.filter((i) => i.toLowerCase().includes(q));
  }, [allIngredientsAlphabetical, ingSearch]);

  const canAddCustomIngredient = useMemo(() => {
    const q = ingSearch.trim();
    if (q.length < 2) return false;
    return !allIngredientsAlphabetical.some((i) => i.toLowerCase() === q.toLowerCase());
  }, [ingSearch, allIngredientsAlphabetical]);

  const allNationalities = useMemo(() => {
    const seen = new Map<string, string>();
    for (const n of [...PIZZA_VINHO_NACIONALIDADES, ...customNationalities]) {
      const t = n.trim();
      if (!t) continue;
      if (!seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t);
    }
    return Array.from(seen.values());
  }, [customNationalities]);

  const isDirty = useMemo(() => {
    return normalizeDraftSnapshot(draft) !== initialSnapshotRef.current;
  }, [draft]);

  const enabledSizesList = useMemo<PizzaTamanhoKey[]>(() => {
    if (draft.kind !== "sabor") return [];
    return PIZZA_TAMANHOS.map((t) => t.key).filter((k) => Boolean(draft.tamanhos_disponiveis?.[k]));
  }, [draft.kind, draft.tamanhos_disponiveis]);

  const computedSizePrices = useMemo<PizzaSizePricesMap>(() => {
    if (draft.kind !== "sabor") return {};
    const out: PizzaSizePricesMap = {};
    for (const key of enabledSizesList) {
      out[key] = parseBrlNumber(draft.precos_tamanhos[key]);
    }
    return out;
  }, [draft.kind, draft.precos_tamanhos, enabledSizesList]);

  const isValid = useMemo(() => {
    if (!draft.nome.trim()) return false;
    if (draft.kind === "sabor") {
      if (enabledSizesList.length === 0) return false;
      if ((draft.categorias_sabor || []).length === 0) return false;
      return enabledSizesList.every((k) => Number(computedSizePrices[k] || 0) > 0);
    }
    return parseBrlNumber(draft.preco) >= 0;
  }, [draft.nome, draft.kind, draft.preco, draft.categorias_sabor, enabledSizesList, computedSizePrices]);

  // Regra obrigatória: Salvar inicia DISABLED e habilita SOMENTE após alteração efetiva + formulário válido
  const canSave = isDirty && isValid && !saving;

  if (!open) return null;

  const isSelectedIngredient = (name: string) =>
    draft.ingredientes.some((i) => i.toLowerCase() === name.toLowerCase());

  const toggleIngredient = (name: string) => {
    setDraft((prev) => {
      const exists = prev.ingredientes.some((i) => i.toLowerCase() === name.toLowerCase());
      const nextIngs = exists
        ? prev.ingredientes.filter((i) => i.toLowerCase() !== name.toLowerCase())
        : sortPtBr([...prev.ingredientes, name]);
      return {
        ...prev,
        ingredientes: nextIngs,
        descricao: descManuallyEdited ? prev.descricao : buildDescriptionFromIngredients(nextIngs),
      };
    });
  };

  const handleAddCustomIngredient = () => {
    const clean = ingSearch.trim();
    if (!clean) return;
    const formatted = clean.charAt(0).toUpperCase() + clean.slice(1);
    setCustomIngredientsPool((prev) =>
      prev.some((x) => x.toLowerCase() === formatted.toLowerCase()) ? prev : [...prev, formatted],
    );
    setDraft((prev) => {
      const nextIngs = sortPtBr([...prev.ingredientes, formatted]);
      return {
        ...prev,
        ingredientes: nextIngs,
        descricao: descManuallyEdited ? prev.descricao : buildDescriptionFromIngredients(nextIngs),
      };
    });
    setIngSearch("");
  };

  const handleConfirmCustomNationality = () => {
    const clean = customNatInput.trim();
    if (!clean) return;
    const formatted = clean.charAt(0).toUpperCase() + clean.slice(1);
    setCustomNationalities((prev) =>
      prev.some((x) => x.toLowerCase() === formatted.toLowerCase()) ? prev : [...prev, formatted],
    );
    setDraft((prev) => ({ ...prev, nacionalidade: formatted }));
    setCustomNatInput("");
    setAddingCustomNat(false);
  };

  const modalVerb =
    mode === "create" ? "Criar" : mode === "duplicate" ? "Duplicar" : "Editar";
  const kindLabel =
    draft.kind === "sabor"
      ? "Sabor"
      : draft.kind === "borda"
        ? "Borda"
        : draft.kind === "outros"
          ? "Outros"
          : "Bebida";

  const toggleFlavorCategory = (cat: PizzaSaborCategoria) => {
    setDraft((prev) => {
      const current = prev.categorias_sabor?.length ? prev.categorias_sabor : [prev.categoria_sabor];
      const exists = current.includes(cat);
      if (exists && current.length <= 1) return prev; // exige pelo menos 1 categoria
      const next = exists ? current.filter((c) => c !== cat) : [...current, cat];
      return {
        ...prev,
        categorias_sabor: next,
        categoria_sabor: next[0] || "Queijo",
      };
    });
  };

  const isWineSelected = draft.bebida_categoria === "Vinhos";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${modalVerb} ${kindLabel}`}
      data-testid="pizza-structured-modal"
      className="fixed inset-0 z-[1700] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-2 sm:p-4"
      onClick={() => !saving && onClose()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden rounded-2xl bg-[#121215] border border-zinc-800 shadow-[0_24px_64px_rgba(0,0,0,0.85)] text-zinc-100"
      >
        {/* Header fixo */}
        <div className="shrink-0 px-5 py-4 border-b border-zinc-800 bg-[#09090B] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-mono font-bold uppercase tracking-wider text-[#00E676]">
              {draft.kind === "sabor" ? (
                <Pizza size={12} />
              ) : draft.kind === "borda" ? (
                <Sparkles size={12} />
              ) : draft.kind === "outros" ? (
                <Package size={12} />
              ) : (
                <CupSoda size={12} />
              )}
              <span>
                {modalVerb} · {kindLabel}
              </span>
            </span>
            <h2 className="font-display text-base sm:text-lg font-extrabold text-white m-0 truncate">
              {modalVerb} {kindLabel}
              {mode === "duplicate" ? " (Nova Cópia)" : ""}
            </h2>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Fechar modal"
            className="w-8 h-8 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        {/* Corpo rolável */}
        <div className="flex-1 overflow-y-auto no-scrollbar p-4 sm:p-5 space-y-4">
          {mode === "duplicate" && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-400/35 px-3 py-2 text-[11px] text-amber-200">
              Você está criando uma <strong>nova cópia independente</strong>. Ajuste o nome ou
              qualquer campo para habilitar <strong>Salvar</strong> — o item original não será
              alterado.
            </div>
          )}

          {/* ===================== EDITOR 3A: SABOR ===================== */}
          {draft.kind === "sabor" && (
            <>
              {/* Nome do Sabor */}
              <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-1.5">
                <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 block">
                  Nome do Sabor *
                </label>
                <input
                  type="text"
                  data-testid="pizza-editor-nome-input"
                  value={draft.nome}
                  onChange={(e) => setDraft((prev) => ({ ...prev, nome: e.target.value }))}
                  placeholder="Ex.: Calabresa Especial, Portuguesa da Casa..."
                  className="w-full h-10 px-3 rounded-xl bg-[#121215] border border-zinc-700 focus:border-[#00E676] text-sm font-semibold text-white outline-none"
                />
              </div>

              {/* Box 1 — Promoção */}
              <section
                data-testid="pizza-editor-box-promocao"
                className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
                    <Flame size={13} className="text-amber-400" />
                    1. Promoção
                  </span>
                  <span className="text-[10px] text-zinc-500">Seleção exclusiva</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {PIZZA_PROMO_OPTIONS.map((opt) => {
                    const active = draft.promocao === opt;
                    const isPromo = opt !== "Vazio";
                    return (
                      <button
                        key={opt}
                        type="button"
                        data-testid={`pizza-editor-promo-${opt}`}
                        onClick={() => setDraft((prev) => ({ ...prev, promocao: opt }))}
                        className={`h-9 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                          active
                            ? isPromo
                              ? "bg-amber-400 text-zinc-950 border-amber-300 shadow-[0_0_12px_rgba(245,158,11,0.3)]"
                              : "bg-zinc-200 text-zinc-950 border-white"
                            : "bg-[#121215] text-zinc-300 border-zinc-800 hover:border-zinc-600"
                        }`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Box 2 — Categorias (Multi-Select ON/OFF) */}
              <section
                data-testid="pizza-editor-box-categoria"
                className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-300">
                    2. Categorias
                  </span>
                  <span className="text-[10px] text-zinc-500">
                    Múltipla escolha ({(draft.categorias_sabor || []).length} ativa(s))
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {PIZZA_SABOR_CATEGORIAS.map((cat) => {
                    const active = (draft.categorias_sabor || [draft.categoria_sabor]).includes(cat);
                    return (
                      <button
                        key={cat}
                        type="button"
                        aria-pressed={active}
                        data-testid={`pizza-editor-categoria-${cat}`}
                        onClick={() => toggleFlavorCategory(cat)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all inline-flex items-center gap-1 cursor-pointer ${
                          active
                            ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                            : "bg-[#121215] text-zinc-300 border-zinc-800 hover:border-zinc-600"
                        }`}
                      >
                        {active && <Check size={11} />}
                        <span>{cat}</span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Box 3 — Ingredientes (A→Z + autocomplete + adicionar) */}
              <section
                data-testid="pizza-editor-box-ingredientes"
                className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-300">
                    3. Ingredientes (A → Z)
                  </span>
                  <span className="text-[10px] font-mono text-[#00E676]">
                    {draft.ingredientes.length} selecionado(s)
                  </span>
                </div>

                <div className="relative">
                  <Search size={14} className="text-zinc-500 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    data-testid="pizza-editor-ingrediente-search"
                    value={ingSearch}
                    onChange={(e) => setIngSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && canAddCustomIngredient) {
                        e.preventDefault();
                        handleAddCustomIngredient();
                      }
                    }}
                    placeholder="Buscar ou digitar novo ingrediente..."
                    className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-xs text-white placeholder:text-zinc-500 outline-none"
                  />
                </div>

                {canAddCustomIngredient && (
                  <button
                    type="button"
                    data-testid="pizza-editor-ingrediente-add-custom"
                    onClick={handleAddCustomIngredient}
                    className="w-full py-2 px-3 rounded-xl bg-[#00E676]/15 hover:bg-[#00E676]/25 border border-[#00E676]/50 text-[#00E676] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Plus size={14} />
                    <span>Adicionar &ldquo;{ingSearch.trim()}&rdquo;</span>
                  </button>
                )}

                <div className="max-h-40 overflow-y-auto no-scrollbar flex flex-wrap gap-1.5 pt-0.5">
                  {filteredIngredients.map((ing) => {
                    const active = isSelectedIngredient(ing);
                    return (
                      <button
                        key={ing}
                        type="button"
                        data-testid={`pizza-editor-ing-chip-${ing}`}
                        onClick={() => toggleIngredient(ing)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all inline-flex items-center gap-1 cursor-pointer ${
                          active
                            ? "bg-[#00E676]/20 border-[#00E676] text-[#00E676]"
                            : "bg-[#121215] border-zinc-800 text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {active && <Check size={11} />}
                        <span>{ing}</span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Box 4 — Descrição */}
              <section
                data-testid="pizza-editor-box-descricao"
                className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-300">
                    4. Descrição
                  </span>
                  {draft.ingredientes.length > 0 && (
                    <button
                      type="button"
                      data-testid="pizza-editor-regerar-desc-btn"
                      onClick={() => {
                        setDescManuallyEdited(false);
                        setDraft((prev) => ({
                          ...prev,
                          descricao: buildDescriptionFromIngredients(prev.ingredientes),
                        }));
                      }}
                      className="text-[10px] font-semibold text-zinc-400 hover:text-[#00E676] inline-flex items-center gap-1 bg-transparent border-0 cursor-pointer"
                    >
                      <RefreshCw size={11} />
                      <span>Regerar pelos ingredientes</span>
                    </button>
                  )}
                </div>
                <textarea
                  rows={2}
                  data-testid="pizza-editor-descricao-input"
                  value={draft.descricao}
                  onChange={(e) => {
                    setDescManuallyEdited(true);
                    setDraft((prev) => ({ ...prev, descricao: e.target.value }));
                  }}
                  placeholder="Gerada pelos ingredientes acima ou edite livremente..."
                  className="w-full p-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-xs text-white placeholder:text-zinc-500 outline-none resize-none"
                />
              </section>

              {/* Box 5 — Meio a Meio */}
              <section
                data-testid="pizza-editor-box-meio-a-meio"
                className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5"
              >
                <label className="flex items-center justify-between gap-3 cursor-pointer select-none">
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-300 block">
                      5. Meio a Meio
                    </span>
                    <span className="text-xs text-zinc-400">
                      Permite meio a meio (combinar com outro sabor)
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    data-testid="pizza-editor-meio-a-meio-checkbox"
                    checked={draft.permite_meio_a_meio}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        permite_meio_a_meio: e.target.checked,
                      }))
                    }
                    className="w-5 h-5 accent-[#00E676] cursor-pointer shrink-0"
                  />
                </label>
              </section>

              {/* Box 6 — Valores (Checkbox por Tamanho + R$ Condicional) */}
              <section
                data-testid="pizza-editor-box-valores"
                className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-300">
                    6. Tamanhos &amp; Valores
                  </span>
                  <span className="text-[10px] text-zinc-500">
                    {enabledSizesList.length} de 4 disponíveis
                  </span>
                </div>
                {enabledSizesList.length === 0 && (
                  <p
                    data-testid="pizza-editor-no-size-warning"
                    className="text-[11px] text-rose-300 m-0"
                  >
                    Marque pelo menos 1 tamanho disponível para salvar este sabor.
                  </p>
                )}
                <div className="grid grid-cols-2 gap-2.5">
                  {PIZZA_TAMANHOS.filter(
                    (sz) =>
                      sz.key === "broto" ||
                      sz.key === "grande" ||
                      Boolean(draft.tamanhos_disponiveis?.[sz.key]),
                  ).map((sz) => {
                    const isSizeEnabled = Boolean(draft.tamanhos_disponiveis?.[sz.key]);
                    return (
                      <div
                        key={sz.key}
                        className={`rounded-xl border p-2.5 space-y-2 transition-colors ${
                          isSizeEnabled
                            ? "bg-[#121215] border-zinc-700"
                            : "bg-[#121215]/40 border-zinc-800/70 opacity-65"
                        }`}
                      >
                        <label className="flex items-center justify-between gap-2 cursor-pointer select-none">
                          <span className="text-[11px] font-semibold text-zinc-200">
                            {sz.label}{" "}
                            <span className="text-[10px] text-zinc-500">({sz.fatias}f)</span>
                          </span>
                          <input
                            type="checkbox"
                            data-testid={`pizza-editor-size-check-${sz.key}`}
                            checked={isSizeEnabled}
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                tamanhos_disponiveis: {
                                  ...prev.tamanhos_disponiveis,
                                  [sz.key]: e.target.checked,
                                },
                              }))
                            }
                            className="w-4 h-4 accent-[#00E676] cursor-pointer shrink-0"
                          />
                        </label>
                        {isSizeEnabled ? (
                          <div className="relative">
                            <span className="absolute left-2.5 top-2 text-[11px] font-mono text-zinc-500">
                              R$
                            </span>
                            <input
                              type="text"
                              inputMode="decimal"
                              data-testid={`pizza-editor-preco-${sz.key}`}
                              value={draft.precos_tamanhos[sz.key]}
                              onChange={(e) =>
                                setDraft((prev) => ({
                                  ...prev,
                                  precos_tamanhos: {
                                    ...prev.precos_tamanhos,
                                    [sz.key]: e.target.value,
                                  },
                                }))
                              }
                              placeholder="0,00"
                              className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[#09090B] border border-zinc-700 focus:border-[#00E676] font-mono text-xs font-bold text-white outline-none"
                            />
                          </div>
                        ) : (
                          <p className="text-[10px] text-zinc-500 m-0 py-1.5 text-center">
                            Não ofertado
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
                {PIZZA_TAMANHOS.filter(
                  (sz) =>
                    (sz.key === "media" || sz.key === "familia") &&
                    !draft.tamanhos_disponiveis?.[sz.key],
                ).length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {PIZZA_TAMANHOS.filter(
                      (sz) =>
                        (sz.key === "media" || sz.key === "familia") &&
                        !draft.tamanhos_disponiveis?.[sz.key],
                    ).map((sz) => (
                      <button
                        key={sz.key}
                        type="button"
                        data-testid={`pizza-editor-add-size-${sz.key}`}
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            tamanhos_disponiveis: {
                              ...prev.tamanhos_disponiveis,
                              [sz.key]: true,
                            },
                          }))
                        }
                        className="h-8 px-3 rounded-xl bg-[#121215] hover:bg-zinc-800 border border-dashed border-zinc-700 text-[11px] font-bold text-zinc-300 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus size={12} className="text-[#00E676]" />
                        <span>
                          Adicionar tamanho {sz.label} ({sz.fatias}f)
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </section>

              {/* Box 7 — Pré-visualização */}
              <section
                data-testid="pizza-editor-box-preview"
                className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-2"
              >
                <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 block">
                  7. Pré-visualização no App
                </span>
                <div
                  data-testid="pizza-live-preview-card"
                  className="rounded-xl bg-[#121215] border border-zinc-700/80 p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-extrabold text-white m-0 truncate">
                        {draft.nome.trim() || "Nome do Sabor"}
                      </p>
                      <div className="flex flex-wrap items-center gap-1 mt-1">
                        {draft.promocao !== "Vazio" && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-400/20 border border-amber-400/50 text-amber-300 text-[10px] font-extrabold">
                            🔥 {draft.promocao}
                          </span>
                        )}
                        {(draft.categorias_sabor || [draft.categoria_sabor]).map((cat) => (
                          <span
                            key={cat}
                            className="px-1.5 py-0.5 rounded bg-[#00E676]/15 border border-[#00E676]/40 text-[#00E676] text-[10px] font-bold"
                          >
                            {cat}
                          </span>
                        ))}
                        {draft.permite_meio_a_meio && (
                          <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-400/40 text-sky-300 text-[10px] font-bold">
                            ½ Meio a meio
                          </span>
                        )}
                      </div>
                    </div>
                    <span className="font-mono text-xs font-extrabold text-[#00E676] shrink-0">
                      {formatBrl(
                        computedSizePrices.grande ||
                          computedSizePrices.media ||
                          computedSizePrices.familia ||
                          computedSizePrices.broto ||
                          0,
                      )}
                    </span>
                  </div>
                  {draft.descricao.trim() && (
                    <p className="text-[11px] text-zinc-400 m-0 leading-relaxed">
                      {draft.descricao.trim()}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-1.5 pt-1 border-t border-zinc-800/80">
                    {PIZZA_TAMANHOS.filter((sz) => enabledSizesList.includes(sz.key)).map((sz) => (
                      <div
                        key={sz.key}
                        className="flex-1 min-w-[68px] text-center rounded-lg bg-[#09090B] py-1 px-1.5"
                      >
                        <span className="text-[9px] text-zinc-500 block">{sz.label}</span>
                        <span className="font-mono text-[10px] font-bold text-zinc-200">
                          {formatBrl(computedSizePrices[sz.key])}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            </>
          )}

          {/* ===================== EDITOR 3B: BORDA ===================== */}
          {draft.kind === "borda" && (
            <>
              <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-1.5">
                <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 block">
                  Nome da Borda *
                </label>
                <input
                  type="text"
                  data-testid="pizza-editor-nome-input"
                  value={draft.nome}
                  onChange={(e) => setDraft((prev) => ({ ...prev, nome: e.target.value }))}
                  placeholder="Ex.: Borda Catupiry Original, Borda Vulcão Cheddar..."
                  className="w-full h-10 px-3 rounded-xl bg-[#121215] border border-zinc-700 focus:border-[#00E676] text-sm font-semibold text-white outline-none"
                />
              </div>

              {/* Box 1 — Ingredientes */}
              <section
                data-testid="pizza-editor-box-ingredientes"
                className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-300">
                    1. Ingredientes (A → Z)
                  </span>
                  <span className="text-[10px] font-mono text-[#00E676]">
                    {draft.ingredientes.length} selecionado(s)
                  </span>
                </div>

                <div className="relative">
                  <Search size={14} className="text-zinc-500 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    data-testid="pizza-editor-ingrediente-search"
                    value={ingSearch}
                    onChange={(e) => setIngSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && canAddCustomIngredient) {
                        e.preventDefault();
                        handleAddCustomIngredient();
                      }
                    }}
                    placeholder="Buscar ou adicionar ingrediente da borda..."
                    className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-xs text-white placeholder:text-zinc-500 outline-none"
                  />
                </div>

                {canAddCustomIngredient && (
                  <button
                    type="button"
                    data-testid="pizza-editor-ingrediente-add-custom"
                    onClick={handleAddCustomIngredient}
                    className="w-full py-2 px-3 rounded-xl bg-[#00E676]/15 hover:bg-[#00E676]/25 border border-[#00E676]/50 text-[#00E676] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Plus size={14} />
                    <span>Adicionar &ldquo;{ingSearch.trim()}&rdquo;</span>
                  </button>
                )}

                <div className="max-h-40 overflow-y-auto no-scrollbar flex flex-wrap gap-1.5">
                  {filteredIngredients.map((ing) => {
                    const active = isSelectedIngredient(ing);
                    return (
                      <button
                        key={ing}
                        type="button"
                        data-testid={`pizza-editor-ing-chip-${ing}`}
                        onClick={() => toggleIngredient(ing)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all inline-flex items-center gap-1 cursor-pointer ${
                          active
                            ? "bg-[#00E676]/20 border-[#00E676] text-[#00E676]"
                            : "bg-[#121215] border-zinc-800 text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {active && <Check size={11} />}
                        <span>{ing}</span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Box 2 — Descrição */}
              <section
                data-testid="pizza-editor-box-descricao"
                className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-300">
                    2. Descrição
                  </span>
                  {draft.ingredientes.length > 0 && (
                    <button
                      type="button"
                      data-testid="pizza-editor-regerar-desc-btn"
                      onClick={() => {
                        setDescManuallyEdited(false);
                        setDraft((prev) => ({
                          ...prev,
                          descricao: buildDescriptionFromIngredients(prev.ingredientes),
                        }));
                      }}
                      className="text-[10px] font-semibold text-zinc-400 hover:text-[#00E676] inline-flex items-center gap-1 bg-transparent border-0 cursor-pointer"
                    >
                      <RefreshCw size={11} />
                      <span>Regerar pelos ingredientes</span>
                    </button>
                  )}
                </div>
                <textarea
                  rows={2}
                  data-testid="pizza-editor-descricao-input"
                  value={draft.descricao}
                  onChange={(e) => {
                    setDescManuallyEdited(true);
                    setDraft((prev) => ({ ...prev, descricao: e.target.value }));
                  }}
                  placeholder="Descrição da borda (editável livremente)..."
                  className="w-full p-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-xs text-white placeholder:text-zinc-500 outline-none resize-none"
                />
              </section>

              {/* Box 3 — Valor */}
              <section
                data-testid="pizza-editor-box-valor"
                className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-2"
              >
                <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-300 block">
                  3. Valor (R$)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-xs font-mono text-zinc-500">
                    R$
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    data-testid="pizza-editor-preco-unico"
                    value={draft.preco}
                    onChange={(e) => setDraft((prev) => ({ ...prev, preco: e.target.value }))}
                    placeholder="12,00"
                    className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] font-mono text-sm font-bold text-white outline-none"
                  />
                </div>
              </section>

              {/* Box 4 — Pré-visualização */}
              <section
                data-testid="pizza-editor-box-preview"
                className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-2"
              >
                <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 block">
                  4. Pré-visualização no App
                </span>
                <div
                  data-testid="pizza-live-preview-card"
                  className="rounded-xl bg-[#121215] border border-zinc-700/80 p-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <span className="inline-block px-1.5 py-0.5 rounded bg-amber-400/15 border border-amber-400/40 text-amber-300 text-[9px] font-extrabold uppercase mb-1">
                      Borda Recheada
                    </span>
                    <p className="text-sm font-extrabold text-white m-0 truncate">
                      {draft.nome.trim() || "Nome da Borda"}
                    </p>
                    {draft.descricao.trim() && (
                      <p className="text-[11px] text-zinc-400 m-0 mt-0.5 line-clamp-2">
                        {draft.descricao.trim()}
                      </p>
                    )}
                  </div>
                  <span className="font-mono text-sm font-extrabold text-[#00E676] shrink-0">
                    + {formatBrl(parseBrlNumber(draft.preco))}
                  </span>
                </div>
              </section>
            </>
          )}

          {/* ===================== EDITOR 3C: BEBIDA ===================== */}
          {draft.kind === "bebida" && (
            <>
              {/* Box 1 — Dados da Bebida */}
              <section
                data-testid="pizza-editor-box-dados-bebida"
                className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-3"
              >
                <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-300 block">
                  1. Dados da Bebida
                </span>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-zinc-400 block">Nome *</label>
                  <input
                    type="text"
                    data-testid="pizza-editor-nome-input"
                    value={draft.nome}
                    onChange={(e) => setDraft((prev) => ({ ...prev, nome: e.target.value }))}
                    placeholder="Ex.: Coca-Cola, Vinho Malbec, Suco Natural..."
                    className="w-full h-10 px-3 rounded-xl bg-[#121215] border border-zinc-700 focus:border-[#00E676] text-sm font-semibold text-white outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-semibold text-zinc-400 block">Volume</label>
                  <input
                    type="text"
                    data-testid="pizza-editor-volume-input"
                    value={draft.volume}
                    onChange={(e) => setDraft((prev) => ({ ...prev, volume: e.target.value }))}
                    placeholder="Ex.: 350ml, 600ml, 750ml, 1L, 2L"
                    className="w-full h-9 px-3 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_VOLUMES.map((vol) => (
                      <button
                        key={vol}
                        type="button"
                        onClick={() => setDraft((prev) => ({ ...prev, volume: vol }))}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold border cursor-pointer ${
                          draft.volume === vol
                            ? "bg-[#00E676]/20 border-[#00E676] text-[#00E676]"
                            : "bg-[#121215] border-zinc-800 text-zinc-400"
                        }`}
                      >
                        {vol}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-semibold text-zinc-400 block">
                    Categoria
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {PIZZA_BEBIDA_CATEGORIAS.map((cat) => {
                      const active = draft.bebida_categoria === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          data-testid={`pizza-editor-bebida-cat-${cat}`}
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              bebida_categoria: cat,
                              nacionalidade: cat === "Vinhos" ? prev.nacionalidade : "",
                            }))
                          }
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer transition-all inline-flex items-center gap-1 ${
                            active
                              ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                              : "bg-[#121215] text-zinc-300 border-zinc-800 hover:border-zinc-600"
                          }`}
                        >
                          {cat === "Vinhos" && <Wine size={12} />}
                          <span>{cat}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Regra condicional: Vinhos -> Nacionalidade */}
                {isWineSelected && (
                  <div
                    data-testid="pizza-editor-vinho-nacionalidade-box"
                    className="rounded-xl bg-purple-500/10 border border-purple-400/35 p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-purple-200 flex items-center gap-1.5">
                        <Globe2 size={13} />
                        Nacionalidade do Vinho
                      </span>
                      {draft.nacionalidade && (
                        <span className="text-[10px] font-bold text-[#00E676]">
                          {draft.nacionalidade}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {allNationalities.map((nat) => {
                        const active =
                          draft.nacionalidade.toLowerCase() === nat.toLowerCase();
                        return (
                          <button
                            key={nat}
                            type="button"
                            data-testid={`pizza-editor-vinho-nat-${nat}`}
                            onClick={() =>
                              setDraft((prev) => ({ ...prev, nacionalidade: nat }))
                            }
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                              active
                                ? "bg-purple-400 text-zinc-950 border-purple-300"
                                : "bg-[#121215] text-zinc-300 border-zinc-700 hover:border-purple-400/60"
                            }`}
                          >
                            {nat}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        data-testid="pizza-editor-vinho-add-nacionalidade-btn"
                        onClick={() => setAddingCustomNat((v) => !v)}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-bold border border-dashed border-[#00E676]/60 bg-[#00E676]/10 text-[#00E676] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus size={11} />
                        <span>Adicionar Nacionalidade</span>
                      </button>
                    </div>

                    {addingCustomNat && (
                      <div className="flex items-center gap-2 pt-1">
                        <input
                          type="text"
                          data-testid="pizza-editor-vinho-custom-input"
                          value={customNatInput}
                          onChange={(e) => setCustomNatInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              handleConfirmCustomNationality();
                            }
                          }}
                          placeholder="Ex.: Uruguai, África do Sul..."
                          className="flex-1 h-8 px-2.5 rounded-lg bg-[#121215] border border-zinc-700 focus:border-[#00E676] text-xs text-white outline-none"
                        />
                        <button
                          type="button"
                          data-testid="pizza-editor-vinho-custom-confirm"
                          disabled={!customNatInput.trim()}
                          onClick={handleConfirmCustomNationality}
                          className="h-8 px-3 rounded-lg bg-[#00E676] text-[#09090B] text-xs font-extrabold border-0 cursor-pointer disabled:opacity-40"
                        >
                          Adicionar
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* Box 2 — Valor */}
              <section
                data-testid="pizza-editor-box-valor"
                className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-2"
              >
                <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-300 block">
                  2. Valor (R$)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-xs font-mono text-zinc-500">
                    R$
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    data-testid="pizza-editor-preco-unico"
                    value={draft.preco}
                    onChange={(e) => setDraft((prev) => ({ ...prev, preco: e.target.value }))}
                    placeholder="14,00"
                    className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] font-mono text-sm font-bold text-white outline-none"
                  />
                </div>
              </section>

              {/* Box 3 — Pré-visualização */}
              <section
                data-testid="pizza-editor-box-preview"
                className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-2"
              >
                <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 block">
                  3. Pré-visualização no App
                </span>
                <div
                  data-testid="pizza-live-preview-card"
                  className="rounded-xl bg-[#121215] border border-zinc-700/80 p-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1 mb-1">
                      <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-400/40 text-sky-300 text-[9px] font-extrabold uppercase">
                        {draft.bebida_categoria || "Bebida"}
                      </span>
                      {draft.volume.trim() && (
                        <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 text-[9px] font-mono font-bold">
                          {draft.volume.trim()}
                        </span>
                      )}
                      {isWineSelected && draft.nacionalidade.trim() && (
                        <span className="px-1.5 py-0.5 rounded bg-purple-500/20 border border-purple-400/45 text-purple-200 text-[9px] font-bold">
                          🍷 {draft.nacionalidade.trim()}
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-extrabold text-white m-0 truncate">
                      {draft.nome.trim() || "Nome da Bebida"}
                    </p>
                  </div>
                  <span className="font-mono text-sm font-extrabold text-[#00E676] shrink-0">
                    {formatBrl(parseBrlNumber(draft.preco))}
                  </span>
                </div>
              </section>
            </>
          )}

          {/* ===================== EDITOR 3D: OUTROS ===================== */}
          {draft.kind === "outros" && (
            <>
              {/* Box 1 — Nome + Descrição curta opcional */}
              <section
                data-testid="pizza-editor-box-outros-dados"
                className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-3"
              >
                <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-300 block">
                  1. Dados do Item
                </span>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-zinc-400 block">Nome *</label>
                  <input
                    type="text"
                    data-testid="pizza-editor-nome-input"
                    value={draft.nome}
                    onChange={(e) => setDraft((prev) => ({ ...prev, nome: e.target.value }))}
                    placeholder="Ex.: Bombom Sonho de Valsa, Copos descartáveis..."
                    className="w-full h-10 px-3 rounded-xl bg-[#121215] border border-zinc-700 focus:border-[#00E676] text-sm font-semibold text-white outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-zinc-400 block">
                    Descrição curta (opcional)
                  </label>
                  <textarea
                    rows={2}
                    data-testid="pizza-editor-descricao-input"
                    value={draft.descricao}
                    onChange={(e) => setDraft((prev) => ({ ...prev, descricao: e.target.value }))}
                    placeholder="Ex.: Unidade, pacote com 10 unidades..."
                    className="w-full p-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-xs text-white placeholder:text-zinc-500 outline-none resize-none"
                  />
                </div>
              </section>

              {/* Box 2 — Valor */}
              <section
                data-testid="pizza-editor-box-valor"
                className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-2"
              >
                <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-300 block">
                  2. Valor (R$)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-xs font-mono text-zinc-500">
                    R$
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    data-testid="pizza-editor-preco-unico"
                    value={draft.preco}
                    onChange={(e) => setDraft((prev) => ({ ...prev, preco: e.target.value }))}
                    placeholder="5,00"
                    className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] font-mono text-sm font-bold text-white outline-none"
                  />
                </div>
              </section>

              {/* Box 3 — Pré-visualização */}
              <section
                data-testid="pizza-editor-box-preview"
                className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-2"
              >
                <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 block">
                  3. Pré-visualização no App
                </span>
                <div
                  data-testid="pizza-live-preview-card"
                  className="rounded-xl bg-[#121215] border border-zinc-700/80 p-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <span className="inline-block px-1.5 py-0.5 rounded bg-violet-500/15 border border-violet-400/40 text-violet-300 text-[9px] font-bold uppercase mb-1">
                      Outros
                    </span>
                    <p className="text-sm font-bold text-white m-0 truncate">
                      {draft.nome.trim() || "Nome do Item"}
                    </p>
                    {draft.descricao.trim() && (
                      <p className="text-[11px] text-zinc-400 m-0 mt-0.5 line-clamp-2">
                        {draft.descricao.trim()}
                      </p>
                    )}
                  </div>
                  <span className="font-mono text-sm font-extrabold text-[#00E676] shrink-0">
                    {formatBrl(parseBrlNumber(draft.preco))}
                  </span>
                </div>
              </section>
            </>
          )}
        </div>

        {/* Rodapé fixo */}
        <div className="shrink-0 px-5 py-3.5 border-t border-zinc-800 bg-[#09090B] flex items-center justify-end gap-2.5">
          <button
            type="button"
            data-testid="pizza-editor-cancel-btn"
            disabled={saving}
            onClick={onClose}
            className="h-10 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-bold cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            data-testid="pizza-editor-save-btn"
            disabled={!canSave}
            onClick={() => void onSave(draft, computedSizePrices)}
            className="h-10 px-5 rounded-xl bg-[#00E676] hover:bg-[#00c853] text-[#09090B] font-display text-xs font-extrabold border-0 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-opacity"
          >
            {saving && <Loader2 size={14} className="animate-spin" />}
            <span>Salvar</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export default PizzaStructuredItemModal;
