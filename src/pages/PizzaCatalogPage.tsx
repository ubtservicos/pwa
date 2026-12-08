import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowUpDown,
  Clock,
  Loader2,
  MapPin,
  Minus,
  Pizza,
  Plus,
  Search,
  ShoppingBag,
  Sparkles,
  Store,
  Truck,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import {
  PIZZA_INGREDIENTES_PRINCIPAIS,
  PIZZA_INGREDIENTE_LABELS,
  PIZZA_SECOES,
  PIZZA_SECAO_LABELS,
  PIZZA_TAMANHOS,
  calculatePizzaHalfAndHalfPrice,
  filterAndSortPizzas,
  formatBrl,
  resolvePizzaPriceForSize,
  type PizzaIngredientePrincipalKey,
  type PizzaSecaoKey,
  type PizzaSizePricesMap,
  type PizzaSortMode,
  type PizzaTamanhoKey,
} from "@/lib/pizzasCatalog";
import {
  formatPizzaStoreAddress,
  getStoreSizeMultiplier,
  readPizzaCart,
  writePizzaCart,
  type PizzaCartItem,
  type PizzaStoreSummary,
} from "@/lib/pizzaCart";

interface ProviderPizzaVitrineItem {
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
}

const FLAVOR_INGREDIENT_FILTERS: Array<{ key: "all" | PizzaIngredientePrincipalKey; label: string }> = [
  { key: "all", label: "Todos" },
  ...PIZZA_INGREDIENTES_PRINCIPAIS.filter(
    (ing) => ing.key !== "bordas_adicionais" && ing.key !== "bebidas",
  ),
];

export default function PizzaCatalogPage() {
  const { prestadorId } = useParams<{ prestadorId: string }>();
  const navigate = useNavigate();

  const [store, setStore] = useState<PizzaStoreSummary | null>(null);
  const [allItems, setAllItems] = useState<ProviderPizzaVitrineItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // 3 Filtros combináveis: Ordenação (A->Z / Preço), Ingrediente Principal + Busca, Seção
  const [sortMode, setSortMode] = useState<PizzaSortMode>("alfabetica");
  const [ingredienteFilter, setIngredienteFilter] = useState<"all" | PizzaIngredientePrincipalKey>("all");
  const [secaoFilter, setSecaoFilter] = useState<"all" | PizzaSecaoKey>("all");
  const [searchTerm, setSearchTerm] = useState("");

  // Carrinho sincronizado em sessionStorage
  const [cartItems, setCartItems] = useState<PizzaCartItem[]>([]);

  // Modal Montador de Pizza (Inteira / Meio a Meio)
  const [builderOpen, setBuilderOpen] = useState(false);
  const [builderSize, setBuilderSize] = useState<PizzaTamanhoKey>("grande");
  const [builderIsHalf, setBuilderIsHalf] = useState(false);
  const [builderFlavor1, setBuilderFlavor1] = useState<ProviderPizzaVitrineItem | null>(null);
  const [builderFlavor2, setBuilderFlavor2] = useState<ProviderPizzaVitrineItem | null>(null);
  const [builderBordaId, setBuilderBordaId] = useState<string | null>(null);
  const [builderQty, setBuilderQty] = useState(1);
  const [half2Search, setHalf2Search] = useState("");
  const [half2Ingrediente, setHalf2Ingrediente] = useState<"all" | PizzaIngredientePrincipalKey>("all");

  const loadVitrine = useCallback(async () => {
    if (!prestadorId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [storeRes, cfgRes] = await Promise.all([
        supabase
          .from("prestador_pizza")
          .select(
            "user_id, nome_fantasia, rua, numero, bairro, cidade, latitude, longitude, online, aceita_entrega, aceita_retirada, taxa_entrega, aviso_frete_ativo, horario_funcionamento, tempo_medio_preparo_min, permite_meio_a_meio, tamanhos_ativos, multiplicador_broto, multiplicador_media, multiplicador_familia",
          )
          .eq("user_id", prestadorId)
          .maybeSingle(),
        supabase
          .from("prestador_pizza_cardapio_config")
          .select("item_id, nome_custom, descricao_custom, preco_venda, precos_tamanhos, ativo, em_estoque")
          .eq("prestador_id", prestadorId)
          .eq("ativo", true)
          .eq("em_estoque", true),
      ]);

      if (storeRes.error) throw storeRes.error;
      if (!storeRes.data) {
        setErrorMsg("Pizzaria não encontrada ou indisponível.");
        setStore(null);
        setAllItems([]);
        return;
      }

      const d = storeRes.data as any;
      const loadedStore: PizzaStoreSummary = {
        user_id: String(d.user_id),
        nome_fantasia: String(d.nome_fantasia || "Pizzaria Parceira UBT"),
        rua: d.rua ?? null,
        numero: d.numero ?? null,
        bairro: d.bairro ?? null,
        cidade: d.cidade ?? "Ubatuba",
        latitude: typeof d.latitude === "number" ? d.latitude : d.latitude ? Number(d.latitude) : null,
        longitude: typeof d.longitude === "number" ? d.longitude : d.longitude ? Number(d.longitude) : null,
        online: Boolean(d.online),
        aceita_entrega: d.aceita_entrega !== false,
        aceita_retirada: d.aceita_retirada !== false,
        taxa_entrega: Number(d.taxa_entrega || 0),
        aviso_frete_ativo: d.aviso_frete_ativo !== false,
        horario_funcionamento: d.horario_funcionamento ?? null,
        tempo_medio_preparo_min: Number(d.tempo_medio_preparo_min || 40),
        permite_meio_a_meio: d.permite_meio_a_meio !== false,
        tamanhos_ativos:
          Array.isArray(d.tamanhos_ativos) && d.tamanhos_ativos.length > 0
            ? (d.tamanhos_ativos as PizzaTamanhoKey[])
            : ["broto", "media", "grande", "familia"],
        multiplicador_broto: Number(d.multiplicador_broto || 0.65),
        multiplicador_media: Number(d.multiplicador_media || 0.85),
        multiplicador_familia: Number(d.multiplicador_familia || 1.25),
      };
      setStore(loadedStore);

      const activeConfigs = (Array.isArray(cfgRes.data) ? cfgRes.data : []).filter(
        (c: any) => Boolean(c.ativo) && Boolean(c.em_estoque) && Number(c.preco_venda) >= 0,
      );

      if (activeConfigs.length === 0) {
        setAllItems([]);
        return;
      }

      const itemIds = activeConfigs.map((c: any) => String(c.item_id));
      const { data: catalogRows, error: catErr } = await supabase
        .from("pizza_catalogo_itens")
        .select("id, secao, ingrediente_principal, nome, descricao, ingredientes_tags, permite_meio_a_meio, ordem")
        .in("id", itemIds);

      if (catErr) throw catErr;

      const metaById = new Map<string, any>();
      for (const row of Array.isArray(catalogRows) ? catalogRows : []) {
        metaById.set(String(row.id), row);
      }

      const vitrine: ProviderPizzaVitrineItem[] = [];
      for (const cfg of activeConfigs) {
        const meta = metaById.get(String(cfg.item_id));
        if (!meta) continue;
        const secao = meta.secao as PizzaSecaoKey;
        const precoVenda = Number(cfg.preco_venda);
        if (secao !== "bordas" && precoVenda <= 0) continue;
        vitrine.push({
          item_id: String(cfg.item_id),
          secao,
          ingrediente_principal: meta.ingrediente_principal as PizzaIngredientePrincipalKey,
          nome: String((cfg.nome_custom && String(cfg.nome_custom).trim()) || meta.nome || ""),
          descricao:
            cfg.descricao_custom !== undefined && cfg.descricao_custom !== null
              ? String(cfg.descricao_custom)
              : String(meta.descricao || ""),
          ingredientes_tags: Array.isArray(meta.ingredientes_tags) ? meta.ingredientes_tags : [],
          preco_venda: precoVenda,
          precos_tamanhos:
            cfg.precos_tamanhos && typeof cfg.precos_tamanhos === "object"
              ? (cfg.precos_tamanhos as PizzaSizePricesMap)
              : null,
          permite_meio_a_meio: Boolean(meta.permite_meio_a_meio),
          ordem: Number(meta.ordem || 0),
        });
      }

      setAllItems(vitrine);

      // Restaura carrinho existente desta mesma pizzaria
      const existing = readPizzaCart();
      if (existing && existing.prestador_id === loadedStore.user_id) {
        setCartItems(existing.items);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao carregar cardápio desta pizzaria.");
      setAllItems([]);
    } finally {
      setLoading(false);
    }
  }, [prestadorId]);

  useEffect(() => {
    void loadVitrine();
  }, [loadVitrine]);

  // Separa sabores de pizza, bordas e bebidas
  const pizzaFlavors = useMemo(
    () => allItems.filter((i) => i.secao !== "bordas" && i.secao !== "bebidas"),
    [allItems],
  );
  const halfEligibleFlavors = useMemo(
    () => pizzaFlavors.filter((i) => i.permite_meio_a_meio),
    [pizzaFlavors],
  );
  const activeBordas = useMemo(
    () =>
      allItems
        .filter((i) => i.secao === "bordas")
        .sort((a, b) => a.preco_venda - b.preco_venda || a.nome.localeCompare(b.nome, "pt-BR")),
    [allItems],
  );
  const activeBebidas = useMemo(
    () => allItems.filter((i) => i.secao === "bebidas"),
    [allItems],
  );

  // Seções exibidas na vitrine (exclui bordas, que ficam no montador)
  const visibleSections = useMemo(() => {
    const present = new Set(allItems.filter((i) => i.secao !== "bordas").map((i) => i.secao));
    return PIZZA_SECOES.filter((s) => s.key !== "bordas" && present.has(s.key));
  }, [allItems]);

  const catalogDisplayItems = useMemo(() => {
    const base = allItems.filter((i) => i.secao !== "bordas");
    return filterAndSortPizzas(base, {
      sortMode,
      secao: secaoFilter,
      ingredientePrincipal: ingredienteFilter,
      search: searchTerm,
    });
  }, [allItems, sortMode, secaoFilter, ingredienteFilter, searchTerm]);

  const persistCart = useCallback(
    (nextItems: PizzaCartItem[]) => {
      setCartItems(nextItems);
      if (!store) return;
      writePizzaCart(
        nextItems.length > 0 ? { prestador_id: store.user_id, store, items: nextItems } : null,
      );
    },
    [store],
  );

  const openPizzaBuilder = (initialFlavor: ProviderPizzaVitrineItem | null, startHalf = false) => {
    if (!store) return;
    const defaultSize: PizzaTamanhoKey = store.tamanhos_ativos.includes("grande")
      ? "grande"
      : store.tamanhos_ativos[0] || "grande";
    const f1 = initialFlavor || halfEligibleFlavors[0] || pizzaFlavors[0] || null;
    if (!f1) return;

    const canHalf = Boolean(store.permite_meio_a_meio && f1.permite_meio_a_meio && halfEligibleFlavors.length > 1);
    const useHalf = Boolean(startHalf && canHalf);
    const defaultBorda = activeBordas.find((b) => b.preco_venda === 0) || activeBordas[0] || null;

    setBuilderSize(defaultSize);
    setBuilderFlavor1(f1);
    setBuilderIsHalf(useHalf);
    setBuilderFlavor2(useHalf ? halfEligibleFlavors.find((f) => f.item_id !== f1.item_id) || null : null);
    setBuilderBordaId(defaultBorda?.item_id || null);
    setBuilderQty(1);
    setHalf2Search("");
    setHalf2Ingrediente("all");
    setBuilderOpen(true);
  };

  const selectedBorda = useMemo(
    () => activeBordas.find((b) => b.item_id === builderBordaId) || null,
    [activeBordas, builderBordaId],
  );

  const builderPricing = useMemo(() => {
    if (!store || !builderFlavor1) return null;
    const multipliers = {
      broto: store.multiplicador_broto,
      media: store.multiplicador_media,
      familia: store.multiplicador_familia,
    };
    const s1ForSize = resolvePizzaPriceForSize(
      builderFlavor1.preco_venda,
      builderSize,
      builderFlavor1.precos_tamanhos,
      multipliers,
    );
    const s2ForSize =
      builderIsHalf && builderFlavor2
        ? resolvePizzaPriceForSize(
            builderFlavor2.preco_venda,
            builderSize,
            builderFlavor2.precos_tamanhos,
            multipliers,
          )
        : s1ForSize;
    const bordaPrice = selectedBorda ? Number(selectedBorda.preco_venda) : 0;
    // Regra estrita: no Meio a Meio prevalece o maior valor entre os sabores no tamanho selecionado + borda
    return calculatePizzaHalfAndHalfPrice(s1ForSize, s2ForSize, 1, bordaPrice);
  }, [store, builderFlavor1, builderFlavor2, builderIsHalf, builderSize, selectedBorda]);

  const filteredHalf2Options = useMemo(() => {
    return filterAndSortPizzas(halfEligibleFlavors, {
      sortMode: "alfabetica",
      ingredientePrincipal: half2Ingrediente,
      search: half2Search,
    });
  }, [halfEligibleFlavors, half2Ingrediente, half2Search]);

  const handleAddBuiltPizza = () => {
    if (!store || !builderFlavor1 || !builderPricing) return;
    if (builderIsHalf && !builderFlavor2) return;

    const cartKey = [
      "pizza",
      builderSize,
      builderIsHalf ? "half" : "full",
      builderFlavor1.item_id,
      builderIsHalf && builderFlavor2 ? builderFlavor2.item_id : "none",
      selectedBorda?.item_id || "none",
    ].join(":");

    const newItem: PizzaCartItem = {
      cart_key: cartKey,
      tipo_item: "pizza",
      tamanho: builderSize,
      is_meio_a_meio: builderIsHalf && Boolean(builderFlavor2),
      sabor_1_id: builderFlavor1.item_id,
      sabor_1_nome: builderFlavor1.nome,
      sabor_1_preco: builderPricing.sabor1Scaled,
      sabor_2_id: builderIsHalf && builderFlavor2 ? builderFlavor2.item_id : null,
      sabor_2_nome: builderIsHalf && builderFlavor2 ? builderFlavor2.nome : null,
      sabor_2_preco: builderIsHalf && builderFlavor2 ? builderPricing.sabor2Scaled : null,
      winning_half: builderIsHalf && builderFlavor2 ? builderPricing.winningHalf : null,
      borda_id: selectedBorda?.item_id || null,
      borda_nome: selectedBorda?.nome || null,
      borda_preco: builderPricing.bordaPrice,
      quantidade: builderQty,
      preco_unitario: builderPricing.finalPrice,
    };

    const existingIdx = cartItems.findIndex((i) => i.cart_key === cartKey);
    const next = [...cartItems];
    if (existingIdx >= 0) {
      next[existingIdx] = {
        ...next[existingIdx],
        quantidade: next[existingIdx].quantidade + builderQty,
      };
    } else {
      next.push(newItem);
    }
    persistCart(next);
    setBuilderOpen(false);
  };

  const handleQuickAddBebida = (bebida: ProviderPizzaVitrineItem) => {
    const cartKey = `bebida:${bebida.item_id}`;
    const existingIdx = cartItems.findIndex((i) => i.cart_key === cartKey);
    const next = [...cartItems];
    if (existingIdx >= 0) {
      next[existingIdx] = { ...next[existingIdx], quantidade: next[existingIdx].quantidade + 1 };
    } else {
      next.push({
        cart_key: cartKey,
        tipo_item: "bebida",
        tamanho: null,
        is_meio_a_meio: false,
        sabor_1_id: bebida.item_id,
        sabor_1_nome: bebida.nome,
        sabor_1_preco: bebida.preco_venda,
        sabor_2_id: null,
        sabor_2_nome: null,
        sabor_2_preco: null,
        winning_half: null,
        borda_id: null,
        borda_nome: null,
        borda_preco: 0,
        quantidade: 1,
        preco_unitario: bebida.preco_venda,
      });
    }
    persistCart(next);
  };

  const cartSummary = useMemo(() => {
    let count = 0;
    let subtotal = 0;
    for (const it of cartItems) {
      count += it.quantidade;
      subtotal += it.quantidade * it.preco_unitario;
    }
    return { count, subtotal: Number(subtotal.toFixed(2)) };
  }, [cartItems]);

  const winningFlavorName = useMemo(() => {
    if (!builderPricing || !builderFlavor1) return "";
    if (builderPricing.winningHalf === 2 && builderFlavor2) return builderFlavor2.nome;
    if (builderPricing.winningHalf === 1) return builderFlavor1.nome;
    return "Metades com mesmo valor";
  }, [builderPricing, builderFlavor1, builderFlavor2]);

  return (
    <div
      data-testid="pizza-catalog-page"
      className="min-h-dvh overflow-y-auto bg-[#09090B] text-white font-sans px-5 pt-5 pb-40 pb-[calc(10rem+env(safe-area-inset-bottom))]"
    >
      <div className="max-w-xl mx-auto space-y-5">
        {/* Header */}
        <header className="flex items-start gap-3">
          <button
            type="button"
            aria-label="Voltar"
            onClick={() => navigate("/app/pizzas")}
            className="w-10 h-10 rounded-full bg-[#121215] border border-zinc-800 flex items-center justify-center text-white cursor-pointer shrink-0 mt-0.5"
          >
            <ArrowLeft size={18} />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <Pizza size={16} className="text-[#00E676] shrink-0" />
              <h1 className="font-sans text-lg font-bold text-white m-0 truncate">
                {store?.nome_fantasia || "Cardápio da Pizzaria"}
              </h1>
            </div>
            {store && (
              <>
                <p className="text-xs text-zinc-400 m-0 mt-0.5 flex items-center gap-1">
                  <MapPin size={12} className="text-zinc-500 shrink-0" />
                  <span className="truncate">{formatPizzaStoreAddress(store)}</span>
                </p>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  <span className="px-2.5 py-0.5 rounded-full bg-zinc-900 border border-zinc-800 text-[11px] text-zinc-300 inline-flex items-center gap-1">
                    <Clock size={11} /> ~{store.tempo_medio_preparo_min} min
                  </span>
                  {store.aceita_entrega && (
                    <span className="px-2.5 py-0.5 rounded-full bg-[#00E676]/15 border border-[#00E676]/30 text-[11px] font-semibold text-[#00E676] inline-flex items-center gap-1">
                      <Truck size={11} />
                      Entrega · {store.taxa_entrega > 0 ? formatBrl(store.taxa_entrega) : "Grátis"}
                    </span>
                  )}
                  {store.aceita_retirada && (
                    <span className="px-2.5 py-0.5 rounded-full bg-zinc-900 border border-zinc-800 text-[11px] font-semibold text-zinc-300 inline-flex items-center gap-1">
                      <Store size={11} />
                      Retirada
                    </span>
                  )}
                </div>
              </>
            )}
          </div>
        </header>

        {/* Atalho rápido Montar Pizza Meio a Meio */}
        {!loading && store?.permite_meio_a_meio && halfEligibleFlavors.length > 1 && (
          <button
            type="button"
            data-testid="pizza-open-half-builder-btn"
            onClick={() => openPizzaBuilder(halfEligibleFlavors[0], true)}
            className="w-full py-3.5 px-4 rounded-2xl bg-[#00E676]/15 hover:bg-[#00E676]/25 border border-[#00E676]/45 text-[#00E676] text-sm font-extrabold flex items-center justify-between cursor-pointer transition-colors"
          >
            <span className="inline-flex items-center gap-2">
              <Sparkles size={16} />
              <span>Montar Pizza Meio a Meio (2 sabores)</span>
            </span>
            <span className="text-xs font-mono">Montar →</span>
          </button>
        )}

        {/* Painel dos 3 Filtros Combináveis */}
        {!loading && allItems.length > 0 && (
          <div className="space-y-3">
            {/* Busca instantânea por sabor ou ingrediente */}
            <div className="relative">
              <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
              <input
                data-testid="pizza-catalog-search-input"
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar por sabor ou ingrediente (ex.: catupiry, bacon, camarão)..."
                className="w-full pl-10 pr-4 py-3 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm text-white placeholder:text-zinc-500 outline-none"
              />
            </div>

            {/* 1. Ordenação: Ordem Alfabética vs. Por Preço */}
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold text-zinc-500 inline-flex items-center gap-1 shrink-0">
                <ArrowUpDown size={12} /> Ordenar:
              </span>
              <div className="grid grid-cols-3 gap-1.5 flex-1 p-1 rounded-xl bg-[#121215] border border-zinc-800">
                {(
                  [
                    { key: "alfabetica", label: "A → Z" },
                    { key: "preco_asc", label: "Menor Preço" },
                    { key: "preco_desc", label: "Maior Preço" },
                  ] as Array<{ key: PizzaSortMode; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    data-testid={`pizza-sort-${opt.key}`}
                    onClick={() => setSortMode(opt.key)}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border-0 cursor-pointer transition-colors ${
                      sortMode === opt.key
                        ? "bg-[#00E676] text-[#09090B]"
                        : "bg-transparent text-zinc-400 hover:text-white"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 2. Filtro por Ingrediente Principal */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold text-zinc-500 block">
                Ingrediente Principal:
              </span>
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {FLAVOR_INGREDIENT_FILTERS.map((ing) => {
                  const active = ingredienteFilter === ing.key;
                  return (
                    <button
                      key={ing.key}
                      type="button"
                      data-testid={`pizza-ing-filter-${ing.key}`}
                      onClick={() => setIngredienteFilter(ing.key)}
                      className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap cursor-pointer border ${
                        active
                          ? "bg-[#00E676] border-[#00E676] text-[#09090B]"
                          : "bg-[#121215] border-zinc-800 text-zinc-400 hover:text-white"
                      }`}
                    >
                      {ing.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. Abas de Seção */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                data-testid="pizza-sec-filter-all"
                onClick={() => setSecaoFilter("all")}
                className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap cursor-pointer border ${
                  secaoFilter === "all"
                    ? "bg-white text-[#09090B] border-white"
                    : "bg-[#121215] border-zinc-800 text-zinc-400 hover:text-white"
                }`}
              >
                Todas as seções
              </button>
              {visibleSections.map((sec) => (
                <button
                  key={sec.key}
                  type="button"
                  data-testid={`pizza-sec-filter-${sec.key}`}
                  onClick={() => setSecaoFilter(sec.key)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap cursor-pointer border ${
                    secaoFilter === sec.key
                      ? "bg-white text-[#09090B] border-white"
                      : "bg-[#121215] border-zinc-800 text-zinc-400 hover:text-white"
                  }`}
                >
                  {sec.shortLabel}
                </button>
              ))}
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl px-4 py-3 bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}

        {loading ? (
          <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-8 flex items-center justify-center gap-2 text-sm text-zinc-400">
            <Loader2 size={18} className="animate-spin text-[#00E676]" />
            <span>Carregando cardápio da pizzaria...</span>
          </div>
        ) : allItems.length === 0 ? (
          <div
            data-testid="pizza-catalog-empty"
            className="rounded-2xl bg-[#121215] border border-zinc-800 p-8 text-center space-y-2"
          >
            <Pizza size={24} className="mx-auto text-zinc-600" />
            <h2 className="text-base font-bold text-white m-0">
              Cardápio sem itens disponíveis no momento
            </h2>
            <p className="text-xs text-zinc-400 m-0">
              Esta pizzaria ainda não possui sabores ativos em estoque para venda online.
            </p>
          </div>
        ) : catalogDisplayItems.length === 0 ? (
          <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 text-center text-xs text-zinc-400">
            Nenhum sabor encontrado para os filtros aplicados.
          </div>
        ) : (
          <div data-testid="pizza-catalog-list" className="space-y-3">
            {catalogDisplayItems.map((item) => {
              const isBebida = item.secao === "bebidas";
              return (
                <div
                  key={item.item_id}
                  data-testid={`pizza-vitrine-item-${item.item_id}`}
                  className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                        {PIZZA_SECAO_LABELS[item.secao]}
                      </span>
                      {!isBebida && (
                        <span className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[10px] text-zinc-400">
                          {PIZZA_INGREDIENTE_LABELS[item.ingrediente_principal]}
                        </span>
                      )}
                    </div>
                    <h3 className="text-sm font-bold text-white m-0 leading-snug">
                      {item.nome}
                    </h3>
                    {item.descricao && (
                      <p className="text-[11px] text-zinc-400 m-0 leading-relaxed">
                        {item.descricao}
                      </p>
                    )}
                    <p
                      data-testid={`pizza-vitrine-price-${item.item_id}`}
                      className="text-base font-mono font-extrabold text-[#00E676] m-0 pt-1"
                    >
                      {formatBrl(item.preco_venda)}
                      {!isBebida && (
                        <span className="text-[11px] font-sans font-normal text-zinc-500 ml-1">
                          (Grande)
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="shrink-0">
                    {isBebida ? (
                      <button
                        type="button"
                        data-testid={`pizza-add-bebida-${item.item_id}`}
                        onClick={() => handleQuickAddBebida(item)}
                        className="px-3.5 py-2 rounded-xl bg-[#00E676] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus size={14} />
                        <span>Adicionar</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        data-testid={`pizza-select-flavor-${item.item_id}`}
                        onClick={() => openPizzaBuilder(item, false)}
                        className="px-3.5 py-2 rounded-xl bg-[#00E676] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Pizza size={14} />
                        <span>Escolher</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Barra Flutuante Ver Carrinho em z-[1600] acima da BottomNav (1500) */}
      {cartSummary.count > 0 && (
        <div
          data-testid="pizza-floating-cart-bar"
          className="fixed left-0 right-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-[1600] px-5 pointer-events-none"
        >
          <div className="max-w-xl mx-auto pointer-events-auto">
            <button
              type="button"
              data-testid="pizza-goto-cart-btn"
              onClick={() => navigate("/app/pizzas/carrinho")}
              className="w-full py-3.5 px-4 rounded-2xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 shadow-2xl shadow-black/60 flex items-center justify-between cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 font-extrabold text-sm">
                <ShoppingBag size={18} />
                <span>Ver carrinho ({cartSummary.count})</span>
              </span>
              <span className="font-mono font-extrabold text-sm">
                {formatBrl(cartSummary.subtotal)}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Modal Montador de Pizza Dark Gamer/Bet (z-[10050]) */}
      {builderOpen && store && builderFlavor1 && builderPricing && (
        <div
          data-testid="pizza-builder-modal"
          className="fixed inset-0 z-[10050] bg-black/85 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full max-w-lg rounded-t-3xl sm:rounded-2xl bg-[#121215] border border-zinc-800 max-h-[92dvh] flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="p-4 border-b border-zinc-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-white m-0 truncate">
                  {builderIsHalf ? "Montar Pizza Meio a Meio" : builderFlavor1.nome}
                </h2>
                <p className="text-xs text-zinc-400 m-0 truncate">
                  Personalize tamanho, sabores e borda
                </p>
              </div>
              <button
                type="button"
                aria-label="Fechar montador"
                onClick={() => setBuilderOpen(false)}
                className="w-8 h-8 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-400 flex items-center justify-center cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-4 overflow-y-auto space-y-5 flex-1">
              {/* 1. Tamanho */}
              <div className="space-y-2">
                <span className="text-xs font-bold uppercase tracking-wider text-zinc-400 block">
                  1. Tamanho
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {PIZZA_TAMANHOS.filter((t) => store.tamanhos_ativos.includes(t.key)).map((tam) => {
                    const mult = getStoreSizeMultiplier(store, tam.key);
                    const samplePrice = calculatePizzaHalfAndHalfPrice(
                      builderFlavor1.preco_venda,
                      builderFlavor1.preco_venda,
                      mult,
                      0,
                    ).finalPrice;
                    const selected = builderSize === tam.key;
                    return (
                      <button
                        key={tam.key}
                        type="button"
                        data-testid={`builder-size-${tam.key}`}
                        onClick={() => setBuilderSize(tam.key)}
                        className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                          selected
                            ? "bg-[#00E676]/15 border-[#00E676] text-white"
                            : "bg-[#09090B] border-zinc-800 text-zinc-300"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-extrabold">{tam.label}</span>
                          <span className="text-[10px] font-mono text-zinc-400">{tam.fatias} fatias</span>
                        </div>
                        <span className="text-xs font-mono text-[#00E676] font-bold block mt-1">
                          {formatBrl(samplePrice)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. Inteira vs Meio a Meio */}
              <div className="space-y-2.5">
                <span className="text-xs font-bold uppercase tracking-wider text-zinc-400 block">
                  2. Inteira ou Meio a Meio
                </span>
                <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#09090B] border border-zinc-800">
                  <button
                    type="button"
                    data-testid="builder-mode-full"
                    onClick={() => {
                      setBuilderIsHalf(false);
                      setBuilderFlavor2(null);
                    }}
                    className={`py-2.5 rounded-lg text-xs font-extrabold border-0 cursor-pointer ${
                      !builderIsHalf
                        ? "bg-[#00E676] text-[#09090B]"
                        : "bg-transparent text-zinc-400"
                    }`}
                  >
                    Inteira (1 sabor)
                  </button>
                  <button
                    type="button"
                    data-testid="builder-mode-half"
                    disabled={!store.permite_meio_a_meio || !builderFlavor1.permite_meio_a_meio || halfEligibleFlavors.length < 2}
                    onClick={() => {
                      setBuilderIsHalf(true);
                      if (!builderFlavor2) {
                        setBuilderFlavor2(
                          halfEligibleFlavors.find((f) => f.item_id !== builderFlavor1.item_id) || null,
                        );
                      }
                    }}
                    className={`py-2.5 rounded-lg text-xs font-extrabold border-0 disabled:opacity-40 cursor-pointer ${
                      builderIsHalf
                        ? "bg-[#00E676] text-[#09090B]"
                        : "bg-transparent text-zinc-400"
                    }`}
                  >
                    Meio a Meio (2 sabores)
                  </button>
                </div>

                {/* 1º Sabor */}
                <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-mono uppercase text-zinc-500 block">
                      {builderIsHalf ? "1ª Metade" : "Sabor escolhido"}
                    </span>
                    <span className="text-xs font-bold text-white">{builderFlavor1.nome}</span>
                  </div>
                  <span className="font-mono text-xs font-bold text-zinc-300">
                    {formatBrl(builderPricing.sabor1Scaled)}
                  </span>
                </div>

                {/* Seletor 2ª Metade */}
                {builderIsHalf && (
                  <div className="space-y-2.5 rounded-xl bg-[#09090B] border border-[#00E676]/35 p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#00E676]">
                        Escolha a 2ª Metade:
                      </span>
                      {builderFlavor2 && (
                        <span className="text-xs font-mono text-white font-bold">
                          {builderFlavor2.nome} ({formatBrl(builderPricing.sabor2Scaled)})
                        </span>
                      )}
                    </div>

                    <input
                      data-testid="builder-half2-search"
                      type="text"
                      value={half2Search}
                      onChange={(e) => setHalf2Search(e.target.value)}
                      placeholder="Buscar 2º sabor ou ingrediente..."
                      className="w-full px-3 py-2 rounded-lg bg-[#121215] border border-zinc-800 text-xs text-white outline-none"
                    />

                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                      {FLAVOR_INGREDIENT_FILTERS.map((ing) => (
                        <button
                          key={ing.key}
                          type="button"
                          onClick={() => setHalf2Ingrediente(ing.key)}
                          className={`px-2.5 py-1 rounded-full text-[10px] font-bold whitespace-nowrap cursor-pointer border ${
                            half2Ingrediente === ing.key
                              ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                              : "bg-[#121215] text-zinc-400 border-zinc-800"
                          }`}
                        >
                          {ing.label}
                        </button>
                      ))}
                    </div>

                    <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                      {filteredHalf2Options.map((opt) => {
                        const mult = getStoreSizeMultiplier(store, builderSize);
                        const scaled = calculatePizzaHalfAndHalfPrice(opt.preco_venda, opt.preco_venda, mult, 0).finalPrice;
                        const active = builderFlavor2?.item_id === opt.item_id;
                        return (
                          <button
                            key={opt.item_id}
                            type="button"
                            data-testid={`builder-half2-opt-${opt.item_id}`}
                            onClick={() => setBuilderFlavor2(opt)}
                            className={`w-full px-3 py-2 rounded-lg text-left flex items-center justify-between gap-2 cursor-pointer border ${
                              active
                                ? "bg-[#00E676]/15 border-[#00E676] text-white"
                                : "bg-[#121215] border-zinc-800 text-zinc-300"
                            }`}
                          >
                            <span className="text-xs font-semibold truncate">{opt.nome}</span>
                            <span className="text-xs font-mono text-[#00E676] shrink-0">
                              {formatBrl(scaled)}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Destaque transparente da Regra Meio a Meio pelo maior valor */}
                    {builderFlavor2 && (
                      <div
                        data-testid="builder-half-rule-banner"
                        className="rounded-lg p-2.5 bg-amber-500/10 border border-amber-400/35 text-[11px] text-amber-200 leading-relaxed"
                      >
                        <strong>Regra Meio a Meio:</strong> prevalece o maior valor (
                        <strong>
                          {formatBrl(Math.max(builderPricing.sabor1Scaled, builderPricing.sabor2Scaled))}
                        </strong>{" "}
                        — {winningFlavorName}).
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 3. Borda Recheada */}
              {activeBordas.length > 0 && (
                <div className="space-y-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-zinc-400 block">
                    3. Borda Recheada
                  </span>
                  <div className="space-y-1.5">
                    {activeBordas.map((borda) => {
                      const active = builderBordaId === borda.item_id;
                      return (
                        <button
                          key={borda.item_id}
                          type="button"
                          data-testid={`builder-borda-${borda.item_id}`}
                          onClick={() => setBuilderBordaId(borda.item_id)}
                          className={`w-full px-3 py-2.5 rounded-xl flex items-center justify-between gap-2 text-xs cursor-pointer border ${
                            active
                              ? "bg-[#00E676]/15 border-[#00E676] text-white font-bold"
                              : "bg-[#09090B] border-zinc-800 text-zinc-300"
                          }`}
                        >
                          <span>{borda.nome}</span>
                          <span className="font-mono text-[#00E676]">
                            {borda.preco_venda > 0 ? `+ ${formatBrl(borda.preco_venda)}` : "R$ 0,00"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer: Quantidade + Adicionar ao Carrinho */}
            <div className="p-4 border-t border-zinc-800 bg-[#09090B] flex items-center gap-3">
              <div className="flex items-center gap-2 rounded-xl bg-[#121215] border border-zinc-800 p-1">
                <button
                  type="button"
                  aria-label="Diminuir quantidade"
                  onClick={() => setBuilderQty((q) => Math.max(1, q - 1))}
                  className="w-8 h-8 rounded-lg bg-zinc-800 text-white border-0 flex items-center justify-center cursor-pointer"
                >
                  <Minus size={14} />
                </button>
                <span className="w-6 text-center font-mono text-sm font-bold">{builderQty}</span>
                <button
                  type="button"
                  aria-label="Aumentar quantidade"
                  onClick={() => setBuilderQty((q) => q + 1)}
                  className="w-8 h-8 rounded-lg bg-[#00E676] text-[#09090B] border-0 flex items-center justify-center cursor-pointer"
                >
                  <Plus size={14} />
                </button>
              </div>

              <button
                type="button"
                data-testid="builder-add-to-cart-btn"
                disabled={builderIsHalf && !builderFlavor2}
                onClick={handleAddBuiltPizza}
                className="flex-1 py-3 px-4 rounded-xl bg-[#00E676] hover:bg-[#00d36b] disabled:opacity-45 text-[#09090B] border-0 text-xs font-extrabold cursor-pointer"
              >
                Adicionar ao Carrinho · {formatBrl(builderPricing.finalPrice * builderQty)}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
