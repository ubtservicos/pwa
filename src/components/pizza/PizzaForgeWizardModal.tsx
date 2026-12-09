import { useMemo, useState } from "react";
import {
  Check,
  Flame,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import {
  PIZZA_TAMANHOS,
  calculatePizzaHalfAndHalfPrice,
  formatBrl,
  isPromoGrupoCardapio,
  type PizzaIngredientePrincipalKey,
  type PizzaSecaoKey,
  type PizzaSizePricesMap,
  type PizzaTamanhoKey,
} from "@/lib/pizzasCatalog";
import {
  getPizzaDietaryBadge,
  type PizzaStoreSummary,
} from "@/lib/pizzaCart";

export interface ForgeVitrineItem {
  item_id: string;
  secao: PizzaSecaoKey;
  ingrediente_principal: PizzaIngredientePrincipalKey;
  nome: string;
  descricao: string;
  ingredientes_tags: string[];
  preco_venda: number;
  precos_tamanhos?: PizzaSizePricesMap | null;
  permite_meio_a_meio: boolean;
  ordem: number;
  grupo_cardapio: string;
  em_promocao: boolean;
  promo_badge: string | null;
  ordem_exibicao: number;
  foto_url: string | null;
}

export interface PizzaForgeConfirmPayload {
  editingCartItemId: string | null;
  tamanho: PizzaTamanhoKey;
  isMeioAMeio: boolean;
  flavor1: ForgeVitrineItem;
  flavor2: ForgeVitrineItem | null;
  borda: ForgeVitrineItem | null;
  sabor1Price: number;
  sabor2Price: number | null;
  bordaPrice: number;
  winningHalf: 1 | 2 | "equal" | null;
  finalPrice: number;
}

export interface PizzaForgeWizardModalProps {
  isOpen: boolean;
  editingCartItemId?: string | null;
  store: PizzaStoreSummary;
  initialFlavor1: ForgeVitrineItem;
  initialSize: PizzaTamanhoKey;
  initialIsHalf?: boolean;
  initialFlavor2Id?: string;
  initialBordaId?: string;
  availableSizes: ReadonlyArray<(typeof PIZZA_TAMANHOS)[number]>;
  halfEligibleFlavors: ForgeVitrineItem[];
  activeBordas: ForgeVitrineItem[];
  getItemPriceForSize: (item: ForgeVitrineItem, size: PizzaTamanhoKey) => number;
  onClose: () => void;
  onConfirm: (payload: PizzaForgeConfirmPayload) => void;
}

type MiniHalfFilter = "all" | "promo" | "veg" | "doces";

export function PizzaForgeWizardModal({
  isOpen,
  editingCartItemId = null,
  store,
  initialFlavor1,
  initialSize,
  initialIsHalf = false,
  initialFlavor2Id = "",
  initialBordaId = "",
  availableSizes,
  halfEligibleFlavors,
  activeBordas,
  getItemPriceForSize,
  onClose,
  onConfirm,
}: PizzaForgeWizardModalProps) {
  const [flavor1, setFlavor1] = useState<ForgeVitrineItem>(initialFlavor1);
  const [size, setSize] = useState<PizzaTamanhoKey>(initialSize);
  const [isHalf, setIsHalf] = useState<boolean>(initialIsHalf);
  const [flavor2Id, setFlavor2Id] = useState<string>(initialFlavor2Id);
  const [bordaId, setBordaId] = useState<string>(initialBordaId);
  const [halfSearch, setHalfSearch] = useState("");
  const [miniFilter, setMiniFilter] = useState<MiniHalfFilter>("all");
  const [pickingHalf1, setPickingHalf1] = useState(false);

  const selectedBorda = useMemo(
    () => activeBordas.find((b) => b.item_id === bordaId) || null,
    [activeBordas, bordaId],
  );

  const selectedFlavor2 = useMemo(
    () => halfEligibleFlavors.find((f) => f.item_id === flavor2Id) || null,
    [halfEligibleFlavors, flavor2Id],
  );

  const pricing = useMemo(() => {
    const bordaPrice = selectedBorda ? Number(selectedBorda.preco_venda) : 0;
    const p1 = getItemPriceForSize(flavor1, size);
    const p2 = isHalf && selectedFlavor2 ? getItemPriceForSize(selectedFlavor2, size) : p1;
    return calculatePizzaHalfAndHalfPrice(p1, p2, 1, bordaPrice);
  }, [flavor1, size, isHalf, selectedFlavor2, selectedBorda, getItemPriceForSize]);

  const filteredHalfOptions = useMemo(() => {
    const q = halfSearch.trim().toLowerCase();
    return halfEligibleFlavors.filter((f) => {
      if (!pickingHalf1 && f.item_id === flavor1.item_id) return false;
      if (miniFilter === "promo" && !(f.em_promocao || isPromoGrupoCardapio(f.grupo_cardapio))) {
        return false;
      }
      if (miniFilter === "veg") {
        const badge = getPizzaDietaryBadge(f.nome, f.descricao, f.ingredientes_tags);
        if (badge?.key !== "veg") return false;
      }
      if (miniFilter === "doces") {
        if (f.secao !== "doces" && f.grupo_cardapio !== "Doces") return false;
      }
      if (!q) return true;
      return `${f.nome} ${f.descricao} ${f.grupo_cardapio} ${f.ingredientes_tags.join(" ")}`
        .toLowerCase()
        .includes(q);
    });
  }, [halfEligibleFlavors, flavor1.item_id, halfSearch, miniFilter, pickingHalf1]);

  if (!isOpen) return null;

  const isReadyToConfirm = !isHalf || Boolean(selectedFlavor2);
  const activeStep: 1 | 2 | 3 = !isReadyToConfirm ? 2 : 3;
  const f1Dietary = getPizzaDietaryBadge(flavor1.nome, flavor1.descricao, flavor1.ingredientes_tags);
  const f2Dietary = selectedFlavor2
    ? getPizzaDietaryBadge(
        selectedFlavor2.nome,
        selectedFlavor2.descricao,
        selectedFlavor2.ingredientes_tags,
      )
    : null;
  const currentSizeMeta = PIZZA_TAMANHOS.find((t) => t.key === size);

  const handleConfirmClick = () => {
    if (!isReadyToConfirm) return;
    onConfirm({
      editingCartItemId,
      tamanho: size,
      isMeioAMeio: isHalf && Boolean(selectedFlavor2),
      flavor1,
      flavor2: isHalf ? selectedFlavor2 : null,
      borda: selectedBorda,
      sabor1Price: pricing.sabor1Scaled,
      sabor2Price: isHalf && selectedFlavor2 ? pricing.sabor2Scaled : null,
      bordaPrice: pricing.bordaPrice,
      winningHalf: isHalf && selectedFlavor2 ? pricing.winningHalf : null,
      finalPrice: pricing.finalPrice,
    });
  };

  return (
    <div
      data-testid="pizza-builder-modal"
      className="fixed inset-0 z-[9900] bg-black/85 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Montar pizza ${flavor1.nome}`}
    >
      <div className="w-full max-w-lg max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#121215] border border-emerald-500/35 shadow-2xl overflow-hidden text-white">
        {/* Foto Condicional: ABSORVE 100% do espaço quando foto_url é null/vazio */}
        {flavor1.foto_url && (
          <div className="w-full h-36 bg-zinc-950 overflow-hidden shrink-0">
            <img
              data-testid="pizza-detail-photo"
              src={flavor1.foto_url}
              alt={flavor1.nome}
              className="w-full h-full object-cover"
            />
          </div>
        )}

        {/* Header Fixo com Stepper de Game + Disco SVG Interativo */}
        <div className="px-5 pt-4 pb-3.5 border-b border-zinc-800 bg-[#09090B]/95 shrink-0 space-y-3">
          {/* Stepper + Preço + Fechar */}
          <div className="flex items-center justify-between gap-2">
            <div
              data-testid="pizza-forge-stepper"
              className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider"
            >
              <span className="px-2 py-0.5 rounded-full bg-emerald-400 text-zinc-950">
                1. Tamanho
              </span>
              <span className="text-zinc-600">›</span>
              <span
                className={`px-2 py-0.5 rounded-full ${
                  activeStep >= 2
                    ? "bg-emerald-400 text-zinc-950"
                    : "bg-zinc-800 text-zinc-400"
                }`}
              >
                2. Sabores
              </span>
              <span className="text-zinc-600">›</span>
              <span
                className={`px-2 py-0.5 rounded-full ${
                  isReadyToConfirm
                    ? "bg-amber-400 text-zinc-950"
                    : "bg-zinc-800 text-zinc-400"
                }`}
              >
                3. Confirmar
              </span>
            </div>

            <button
              type="button"
              aria-label="Fechar montador de pizza"
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-zinc-900 border border-zinc-700 text-zinc-300 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
            >
              <X size={16} />
            </button>
          </div>

          {/* Disco Visual SVG de Pizza + Loadout Resumido */}
          <div className="flex items-center gap-3.5">
            <div className="relative w-20 h-20 shrink-0">
              <svg
                data-testid="pizza-forge-svg-disc"
                viewBox="0 0 120 120"
                className="w-20 h-20 drop-shadow-[0_0_12px_rgba(16,185,129,0.28)]"
                aria-hidden="true"
              >
                {/* Anel externo de progresso */}
                <circle
                  cx="60"
                  cy="60"
                  r="55"
                  fill="#09090B"
                  stroke={isReadyToConfirm ? "#34d399" : "#fbbf24"}
                  strokeWidth="3.5"
                />

                {/* Metade Esquerda (Slot 1 — sempre preenchida em esmeralda) */}
                <path
                  d="M 60 11 A 49 49 0 0 0 60 109 Z"
                  fill="rgba(16,185,129,0.28)"
                  stroke="#34d399"
                  strokeWidth="2"
                />

                {/* Metade Direita (Inteira = esmeralda; ½ vazia = âmbar tracejado pulsante; ½ preenchida = esmeralda) */}
                <path
                  d="M 60 11 A 49 49 0 0 1 60 109 Z"
                  fill={
                    !isHalf || selectedFlavor2
                      ? "rgba(16,185,129,0.28)"
                      : "rgba(251,191,36,0.16)"
                  }
                  stroke={!isHalf || selectedFlavor2 ? "#34d399" : "#fbbf24"}
                  strokeWidth="2"
                  strokeDasharray={!isHalf || selectedFlavor2 ? undefined : "5 4"}
                  className={!isHalf || selectedFlavor2 ? undefined : "animate-pulse"}
                />

                {/* Linhas sutis de fatias */}
                <line x1="60" y1="11" x2="60" y2="109" stroke={isHalf ? "#f4f4f5" : "rgba(52,211,153,0.4)"} strokeWidth={isHalf ? "2" : "1"} />
                <line x1="11" y1="60" x2="109" y2="60" stroke="rgba(255,255,255,0.14)" strokeWidth="1" />
                <line x1="25" y1="25" x2="95" y2="95" stroke="rgba(255,255,255,0.10)" strokeWidth="1" />
                <line x1="95" y1="25" x2="25" y2="95" stroke="rgba(255,255,255,0.10)" strokeWidth="1" />

                {/* Labels nos slots */}
                {isHalf ? (
                  <>
                    <text x="35" y="64" textAnchor="middle" fill="#6ee7b7" fontSize="13" fontWeight="900">
                      ½ 1
                    </text>
                    <text
                      x="85"
                      y="64"
                      textAnchor="middle"
                      fill={selectedFlavor2 ? "#6ee7b7" : "#fde68a"}
                      fontSize="13"
                      fontWeight="900"
                    >
                      {selectedFlavor2 ? "½ 2" : "?"}
                    </text>
                  </>
                ) : (
                  <text x="60" y="64" textAnchor="middle" fill="#6ee7b7" fontSize="12" fontWeight="900">
                    INTEIRA
                  </text>
                )}
              </svg>
            </div>

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h2 className="text-base font-extrabold text-white m-0 leading-tight truncate">
                  {isHalf
                    ? selectedFlavor2
                      ? `½ ${flavor1.nome} + ½ ${selectedFlavor2.nome}`
                      : `½ ${flavor1.nome} + ½ ?`
                    : flavor1.nome}
                </h2>
              </div>

              {flavor1.descricao && (
                <p
                  data-testid="pizza-detail-ingredients"
                  className="text-[11px] text-zinc-300 m-0 line-clamp-2 leading-snug"
                >
                  {flavor1.descricao}
                </p>
              )}

              <div className="flex items-center flex-wrap gap-1.5 pt-0.5">
                <span className="px-2 py-0.5 rounded-md bg-zinc-800 text-[10px] font-bold text-zinc-200">
                  {currentSizeMeta?.label || size} ({currentSizeMeta?.fatias || 8} fatias)
                </span>
                {f1Dietary && (
                  <span className="px-2 py-0.5 rounded-md bg-zinc-900 border border-zinc-700 text-[10px] font-bold text-zinc-200">
                    {f1Dietary.emoji} {f1Dietary.label}
                  </span>
                )}
                {f2Dietary && f2Dietary.key !== f1Dietary?.key && (
                  <span className="px-2 py-0.5 rounded-md bg-zinc-900 border border-zinc-700 text-[10px] font-bold text-zinc-200">
                    {f2Dietary.emoji} {f2Dietary.label}
                  </span>
                )}
                <span className="ml-auto font-mono text-sm font-black text-emerald-400">
                  {formatBrl(pricing.finalPrice)}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Corpo Rolável do Wizard */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Etapa 1 — 4 Cards Tier de Tamanho */}
          <div className="space-y-2">
            <p className="text-[11px] uppercase tracking-wider font-extrabold text-zinc-400 m-0">
              1. Escolha o Tamanho
            </p>
            <div className="grid grid-cols-2 gap-2">
              {availableSizes.map((sz) => {
                const priceForSz = getItemPriceForSize(flavor1, sz.key);
                const active = size === sz.key;
                return (
                  <button
                    key={sz.key}
                    type="button"
                    data-testid={`builder-size-${sz.key}`}
                    onClick={() => setSize(sz.key)}
                    className={`p-3 rounded-2xl border text-left transition cursor-pointer ${
                      active
                        ? "bg-emerald-400 text-zinc-950 border-emerald-300 shadow-[0_0_16px_rgba(52,211,153,0.3)]"
                        : "bg-[#09090B] border-zinc-800 text-zinc-200 hover:border-zinc-600"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold">{sz.label}</span>
                      <span
                        className={`text-[10px] font-bold ${
                          active ? "text-zinc-900" : "text-zinc-400"
                        }`}
                      >
                        {sz.fatias} fatias
                      </span>
                    </div>
                    <div
                      className={`text-sm font-mono font-black mt-1 ${
                        active ? "text-zinc-950" : "text-emerald-400"
                      }`}
                    >
                      {formatBrl(priceForSz)}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Etapa 2 — Modo: Inteira vs ½ + ½ Meia-a-Meia */}
          {store.permite_meio_a_meio && flavor1.permite_meio_a_meio && (
            <div className="space-y-2">
              <p className="text-[11px] uppercase tracking-wider font-extrabold text-zinc-400 m-0">
                2. Montagem dos Sabores
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-testid="builder-mode-whole"
                  onClick={() => {
                    setIsHalf(false);
                    setFlavor2Id("");
                    setPickingHalf1(false);
                  }}
                  className={`min-h-[44px] py-2.5 px-3 rounded-xl border text-xs font-extrabold cursor-pointer transition ${
                    !isHalf
                      ? "bg-emerald-400 text-zinc-950 border-emerald-300 shadow-[0_0_14px_rgba(52,211,153,0.3)]"
                      : "bg-[#09090B] text-zinc-200 border-zinc-700 hover:border-zinc-500"
                  }`}
                >
                  Pizza Inteira
                </button>
                <button
                  type="button"
                  data-testid="builder-mode-half"
                  onClick={() => setIsHalf(true)}
                  className={`min-h-[44px] py-2.5 px-3 rounded-xl border text-xs font-extrabold cursor-pointer transition ${
                    isHalf
                      ? "bg-amber-400 text-zinc-950 border-amber-300 shadow-[0_0_16px_rgba(251,191,36,0.35)]"
                      : "bg-amber-500/10 text-amber-200 border-amber-500/35 hover:bg-amber-500/20"
                  }`}
                >
                  ½ + ½ Meia-a-Meia
                </button>
              </div>
            </div>
          )}

          {/* Slots da Meia-a-Meia + Seletor com Busca & Mini-Filtros */}
          {isHalf && (
            <div className="space-y-3 rounded-2xl bg-[#09090B] border border-zinc-800 p-3.5">
              <div className="grid grid-cols-2 gap-2">
                {/* Slot 1 */}
                <div className="rounded-xl bg-[#121215] border border-emerald-500/45 p-2.5 space-y-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10px] font-extrabold uppercase text-emerald-400">
                      ½ Esquerda
                    </span>
                    <button
                      type="button"
                      data-testid="builder-remove-half1-btn"
                      onClick={() => setPickingHalf1((v) => !v)}
                      className="inline-flex items-center gap-0.5 text-[10px] font-bold text-amber-300 hover:text-amber-200 bg-transparent border-0 p-0 cursor-pointer"
                    >
                      <RefreshCw size={10} />
                      <span>{pickingHalf1 ? "Cancelar" : "Trocar 1ª"}</span>
                    </button>
                  </div>
                  <p className="text-xs font-extrabold text-white m-0 truncate">{flavor1.nome}</p>
                  <p className="text-[11px] font-mono text-zinc-400 m-0">
                    {formatBrl(pricing.sabor1Scaled)}
                  </p>
                </div>

                {/* Slot 2 */}
                <div
                  className={`rounded-xl bg-[#121215] border p-2.5 space-y-1 ${
                    selectedFlavor2
                      ? "border-emerald-500/45"
                      : "border-dashed border-amber-400/70 bg-amber-500/5"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`text-[10px] font-extrabold uppercase ${
                        selectedFlavor2 ? "text-emerald-400" : "text-amber-300"
                      }`}
                    >
                      ½ Direita
                    </span>
                    {selectedFlavor2 && (
                      <button
                        type="button"
                        data-testid="builder-remove-half2-btn"
                        onClick={() => setFlavor2Id("")}
                        className="text-[10px] font-bold text-rose-400 hover:text-rose-300 bg-transparent border-0 p-0 cursor-pointer"
                      >
                        Retirar 2ª
                      </button>
                    )}
                  </div>
                  {selectedFlavor2 ? (
                    <>
                      <p className="text-xs font-extrabold text-white m-0 truncate">
                        {selectedFlavor2.nome}
                      </p>
                      <p className="text-[11px] font-mono text-zinc-400 m-0">
                        {formatBrl(pricing.sabor2Scaled)}
                      </p>
                    </>
                  ) : (
                    <p className="text-[11px] font-bold text-amber-200 m-0">
                      Escolha a 2ª metade abaixo
                    </p>
                  )}
                </div>
              </div>

              {/* Banner da Regra do Maior Valor */}
              {selectedFlavor2 && (
                <div
                  data-testid="builder-half-rule-banner"
                  className="rounded-xl bg-amber-500/15 border border-amber-400/40 px-3 py-2 text-[11px] text-amber-100 flex items-center gap-2"
                >
                  <Sparkles size={14} className="text-amber-300 shrink-0" />
                  <span>
                    Regra do maior valor:{" "}
                    <strong className="text-white">
                      {pricing.winningHalf === 2 ? selectedFlavor2.nome : flavor1.nome}
                    </strong>{" "}
                    (
                    <strong className="font-mono text-amber-300">
                      {formatBrl(Math.max(pricing.sabor1Scaled, pricing.sabor2Scaled))}
                    </strong>
                    )
                  </span>
                </div>
              )}

              {/* Busca + Mini-Filtros rápidos dentro do modal */}
              <div className="space-y-2">
                <div className="relative">
                  <Search
                    size={13}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400"
                  />
                  <input
                    type="text"
                    value={halfSearch}
                    onChange={(e) => setHalfSearch(e.target.value)}
                    placeholder={
                      pickingHalf1
                        ? "Buscar nova 1ª metade (sabor ou ingrediente)..."
                        : "Buscar 2ª metade (ex.: camarão, mussarela, chocolate)..."
                    }
                    className="w-full pl-8 pr-3 py-2 rounded-xl bg-[#121215] border border-zinc-700 text-xs text-white placeholder-zinc-500 outline-none focus:border-emerald-400"
                  />
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  {(
                    [
                      { key: "all", label: "Todos" },
                      { key: "promo", label: "🔥 Promoções" },
                      { key: "veg", label: "🌿 Sem Carne" },
                      { key: "doces", label: "🍫 Doces" },
                    ] as const
                  ).map((mf) => {
                    const active = miniFilter === mf.key;
                    return (
                      <button
                        key={mf.key}
                        type="button"
                        data-testid={`pizza-forge-mini-filter-${mf.key}`}
                        onClick={() => setMiniFilter(mf.key)}
                        className={`shrink-0 whitespace-nowrap px-3 py-1.5 rounded-full text-[11px] font-extrabold border cursor-pointer transition ${
                          active
                            ? mf.key === "promo"
                              ? "bg-amber-400 text-zinc-950 border-amber-300"
                              : "bg-emerald-400 text-zinc-950 border-emerald-300"
                            : "bg-zinc-900 text-zinc-200 border-zinc-700 hover:border-zinc-500"
                        }`}
                      >
                        {mf.label}
                      </button>
                    );
                  })}
                </div>

                {/* Lista de opções para 2ª metade com delta transparente (+R$ 0,00 vs +R$ X,XX) */}
                <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                  {filteredHalfOptions.length === 0 ? (
                    <p className="text-center text-xs text-zinc-400 py-4 m-0">
                      Nenhum sabor encontrado nesse filtro.
                    </p>
                  ) : (
                    filteredHalfOptions.map((opt) => {
                      const optPrice = getItemPriceForSize(opt, size);
                      const baseRefPrice = pricing.sabor1Scaled;
                      const delta = Math.max(0, Number((optPrice - baseRefPrice).toFixed(2)));
                      const isSelected = !pickingHalf1 && flavor2Id === opt.item_id;
                      const optDiet = getPizzaDietaryBadge(
                        opt.nome,
                        opt.descricao,
                        opt.ingredientes_tags,
                      );
                      const isPromo = opt.em_promocao || isPromoGrupoCardapio(opt.grupo_cardapio);
                      return (
                        <button
                          key={opt.item_id}
                          type="button"
                          data-testid={`builder-half2-opt-${opt.item_id}`}
                          onClick={() => {
                            if (pickingHalf1) {
                              setFlavor1(opt);
                              if (flavor2Id === opt.item_id) setFlavor2Id("");
                              setPickingHalf1(false);
                            } else {
                              setFlavor2Id(opt.item_id);
                            }
                          }}
                          className={`w-full px-3 py-2.5 rounded-xl border text-left flex items-center justify-between gap-2 cursor-pointer transition ${
                            isSelected
                              ? "bg-emerald-500/20 border-emerald-400 text-white"
                              : "bg-[#121215] border-zinc-800 text-zinc-200 hover:border-zinc-600"
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-extrabold truncate">{opt.nome}</span>
                              {isPromo && (
                                <Flame size={11} className="text-amber-400 shrink-0" />
                              )}
                              {optDiet && (
                                <span className="text-[10px] text-zinc-400">
                                  {optDiet.emoji}
                                </span>
                              )}
                            </div>
                            {opt.descricao && (
                              <span className="block text-[10px] text-zinc-400 truncate mt-0.5">
                                {opt.descricao}
                              </span>
                            )}
                          </div>

                          <div className="text-right shrink-0">
                            <span className="block text-xs font-mono font-extrabold text-emerald-400">
                              {formatBrl(optPrice)}
                            </span>
                            {!pickingHalf1 && (
                              <span
                                className={`block text-[10px] font-mono font-bold ${
                                  delta === 0 ? "text-emerald-300" : "text-amber-300"
                                }`}
                              >
                                {delta === 0 ? "+R$ 0,00" : `+${formatBrl(delta)}`}
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Bordas Recheadas (se existirem) */}
          {activeBordas.length > 0 && (
            <div className="space-y-2">
              <p className="text-[11px] uppercase tracking-wider font-extrabold text-zinc-400 m-0">
                Borda Recheada (opcional)
              </p>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setBordaId("")}
                  className={`px-3 py-2 rounded-xl text-xs font-extrabold border cursor-pointer ${
                    !bordaId
                      ? "bg-zinc-100 text-zinc-950 border-zinc-100"
                      : "bg-[#09090B] text-zinc-300 border-zinc-800"
                  }`}
                >
                  Sem borda
                </button>
                {activeBordas.map((b) => {
                  const active = bordaId === b.item_id;
                  return (
                    <button
                      key={b.item_id}
                      type="button"
                      data-testid={`builder-borda-${b.item_id}`}
                      onClick={() => setBordaId(active ? "" : b.item_id)}
                      className={`px-3 py-2 rounded-xl text-xs font-extrabold border cursor-pointer ${
                        active
                          ? "bg-emerald-400 text-zinc-950 border-emerald-300"
                          : "bg-[#09090B] text-zinc-200 border-zinc-700"
                      }`}
                    >
                      {b.nome} (+{formatBrl(b.preco_venda)})
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Rodapé Fixo — CTA Primário SEMPRE visível e nunca cortado */}
        <div className="px-5 py-3.5 border-t border-zinc-800 bg-[#09090B]/95 shrink-0 flex items-center gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="h-12 px-4 rounded-2xl bg-zinc-900 border border-zinc-700 text-zinc-200 hover:text-white text-xs font-bold cursor-pointer shrink-0"
          >
            Voltar
          </button>
          <button
            type="button"
            data-testid="builder-add-to-cart-btn"
            disabled={!isReadyToConfirm}
            onClick={handleConfirmClick}
            className="flex-1 h-12 px-4 rounded-2xl bg-emerald-400 hover:bg-emerald-300 disabled:opacity-45 text-zinc-950 border-0 font-extrabold text-sm flex items-center justify-between gap-2 shadow-[0_0_20px_rgba(52,211,153,0.3)] cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              <Check size={16} className="stroke-[3]" />
              <span>
                {editingCartItemId
                  ? "Salvar Pizza"
                  : isHalf
                    ? selectedFlavor2
                      ? "Adicionar ao Pedido"
                      : "Escolha a 2ª metade"
                    : "Adicionar ao Pedido"}
              </span>
            </span>
            <span className="font-mono font-black">{formatBrl(pricing.finalPrice)}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export default PizzaForgeWizardModal;
