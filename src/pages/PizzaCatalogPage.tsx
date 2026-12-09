import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  Clock,
  CreditCard,
  Crosshair,
  Flame,
  Loader2,
  MapPin,
  Minus,
  Pizza,
  Plus,
  QrCode,
  Search,
  ShoppingBag,
  Sparkles,
  Store,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useCheckoutFeeConfig } from "@/hooks/useCheckoutFeeConfig";
import { calculateCheckoutBreakdown, formatFeePercentBR } from "@/lib/checkoutPricing";
import { reverseGeocode } from "@/lib/geoService";
import {
  GpsAddressNumberModal,
  type GpsConfirmedAddress,
} from "@/components/shared/GpsAddressNumberModal";
import {
  PIZZA_GRUPOS_CARDAPIO,
  PIZZA_TAMANHOS,
  calculatePizzaHalfAndHalfPrice,
  formatBrl,
  isPromoGrupoCardapio,
  resolvePizzaPriceForSize,
  type PizzaIngredientePrincipalKey,
  type PizzaSecaoKey,
  type PizzaSizePricesMap,
  type PizzaSortMode,
  type PizzaTamanhoKey,
} from "@/lib/pizzasCatalog";
import {
  clearPizzaCart,
  formatPizzaStoreAddress,
  readPizzaCart,
  writePizzaCart,
  type PizzaCartItem,
  type PizzaStoreSummary,
} from "@/lib/pizzaCart";
import {
  optimizeHalfAndHalfPizzas,
  type PizzaComboOptimizationResult,
} from "@/lib/pizzaComboOptimizer";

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
  grupo_cardapio: string;
  em_promocao: boolean;
  promo_badge: string | null;
  ordem_exibicao: number;
  foto_url: string | null;
}

type QuickChipKey =
  | "all"
  | "frango"
  | "calabresa"
  | "queijos"
  | "bacon"
  | "frutos_do_mar"
  | "vegetais"
  | "doces";

const QUICK_CHIPS: ReadonlyArray<{ key: QuickChipKey; label: string }> = [
  { key: "all", label: "Todos" },
  { key: "frango", label: "Frango" },
  { key: "calabresa", label: "Calabresa" },
  { key: "queijos", label: "Queijos" },
  { key: "bacon", label: "Bacon" },
  { key: "frutos_do_mar", label: "Frutos do Mar" },
  { key: "vegetais", label: "Vegetariana" },
  { key: "doces", label: "Doce" },
];

function inferDefaultGrupo(secao: PizzaSecaoKey, ing: PizzaIngredientePrincipalKey): string {
  if (secao === "doces") return "Doces";
  if (ing === "frutos_do_mar") return "Frutos do Mar";
  if (secao === "especiais") return "Especiais";
  return "Tradicionais";
}

function matchesQuickChip(item: ProviderPizzaVitrineItem, chip: QuickChipKey): boolean {
  if (chip === "all") return true;
  if (chip === "frango") {
    return (
      item.ingrediente_principal === "frango" ||
      /frango/i.test(`${item.nome} ${item.descricao} ${item.ingredientes_tags.join(" ")}`)
    );
  }
  if (chip === "calabresa") {
    return /calabresa|pepperoni|peperoni|toscana/i.test(
      `${item.nome} ${item.descricao} ${item.ingredientes_tags.join(" ")}`,
    );
  }
  if (chip === "queijos") {
    return (
      item.ingrediente_principal === "queijos" ||
      /queijo|mussarela|muçarela|catupiry|parmes|provolone|gorgonzola|cheddar/i.test(
        `${item.nome} ${item.descricao}`,
      )
    );
  }
  if (chip === "bacon") {
    return /bacon/i.test(`${item.nome} ${item.descricao} ${item.ingredientes_tags.join(" ")}`);
  }
  if (chip === "frutos_do_mar") {
    return (
      item.ingrediente_principal === "frutos_do_mar" ||
      item.grupo_cardapio === "Frutos do Mar" ||
      /camar|siri|atum|bacalhau|lula|polvo/i.test(
        `${item.nome} ${item.descricao} ${item.ingredientes_tags.join(" ")}`,
      )
    );
  }
  if (chip === "vegetais") {
    return (
      item.secao === "vegetarianas" ||
      item.ingrediente_principal === "vegetais" ||
      /br[óo]colis|escarola|r[úu]cula|milho|marguerita|napolitana|alho|palmito|vegetariana/i.test(
        `${item.nome} ${item.descricao}`,
      )
    );
  }
  if (chip === "doces") {
    return item.secao === "doces" || item.grupo_cardapio === "Doces";
  }
  return true;
}

export default function PizzaCatalogPage() {
  const { prestadorId } = useParams<{ prestadorId: string }>();
  const navigate = useNavigate();
  const user = useCurrentUser();
  const { creditCardFeePercent } = useCheckoutFeeConfig();

  const [store, setStore] = useState<PizzaStoreSummary | null>(null);
  const [allItems, setAllItems] = useState<ProviderPizzaVitrineItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Filtros e ordenação
  const [search, setSearch] = useState("");
  const [activeGroupTab, setActiveGroupTab] = useState<string>("all");
  const [activeChip, setActiveChip] = useState<QuickChipKey>("all");
  const [sortMode, setSortMode] = useState<PizzaSortMode>("alfabetica");

  // Carrinho
  const [cartItems, setCartItems] = useState<PizzaCartItem[]>([]);

  // Modal 1 — Detalhes & Escolha do Sabor / Meio-a-Meio
  const [builderOpen, setBuilderOpen] = useState(false);
  const [builderFlavor1, setBuilderFlavor1] = useState<ProviderPizzaVitrineItem | null>(null);
  const [builderSize, setBuilderSize] = useState<PizzaTamanhoKey>("grande");
  const [builderIsHalf, setBuilderIsHalf] = useState(false);
  const [builderFlavor2Id, setBuilderFlavor2Id] = useState<string>("");
  const [builderHalfSearch, setBuilderHalfSearch] = useState("");
  const [builderPickingHalf1, setBuilderPickingHalf1] = useState(false);
  const [builderBordaId, setBuilderBordaId] = useState<string>("");

  // Modal 2 — Otimizador de Metades Mais Baratas
  const [optimizerOpen, setOptimizerOpen] = useState(false);
  const [optimizationResult, setOptimizationResult] =
    useState<PizzaComboOptimizationResult | null>(null);

  // Modal 3 — Carrinho & Finalização em Overlay
  const [cartModalOpen, setCartModalOpen] = useState(false);
  const [modalidade, setModalidade] = useState<"entrega" | "retirada">("entrega");
  const [enderecoEntrega, setEnderecoEntrega] = useState("");
  const [deliveryLat, setDeliveryLat] = useState<number | null>(null);
  const [deliveryLng, setDeliveryLng] = useState<number | null>(null);
  const [observacoes, setObservacoes] = useState("");
  const [selectedPayMethod, setSelectedPayMethod] = useState<"pix" | "card">("pix");
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsModalOpen, setGpsModalOpen] = useState(false);
  const [gpsInitialAddress, setGpsInitialAddress] = useState("");
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [cartErrorMsg, setCartErrorMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg(null), 3200);
  };

  const loadVitrine = useCallback(async () => {
    if (!prestadorId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const { data: storeData, error: storeErr } = await supabase
        .from("prestador_pizza")
        .select(
          "user_id, nome_fantasia, rua, numero, bairro, cidade, latitude, longitude, online, aceita_entrega, aceita_retirada, taxa_entrega, aviso_frete_ativo, horario_funcionamento, tempo_medio_preparo_min, permite_meio_a_meio, tamanhos_ativos, multiplicador_broto, multiplicador_media, multiplicador_familia",
        )
        .eq("user_id", prestadorId)
        .maybeSingle();

      if (storeErr) throw storeErr;
      if (!storeData) {
        setErrorMsg("Pizzaria não encontrada ou indisponível no momento.");
        setStore(null);
        setAllItems([]);
        return;
      }

      const loadedStore: PizzaStoreSummary = {
        user_id: String(storeData.user_id),
        nome_fantasia: String(storeData.nome_fantasia || "Pizzaria UBT"),
        rua: storeData.rua ?? null,
        numero: storeData.numero ?? null,
        bairro: storeData.bairro ?? null,
        cidade: storeData.cidade ?? "Ubatuba",
        latitude: storeData.latitude !== null ? Number(storeData.latitude) : null,
        longitude: storeData.longitude !== null ? Number(storeData.longitude) : null,
        online: Boolean(storeData.online),
        aceita_entrega: Boolean(storeData.aceita_entrega),
        aceita_retirada: Boolean(storeData.aceita_retirada),
        taxa_entrega: Number(storeData.taxa_entrega || 0),
        aviso_frete_ativo: storeData.aviso_frete_ativo !== false,
        horario_funcionamento: storeData.horario_funcionamento ?? null,
        tempo_medio_preparo_min: Number(storeData.tempo_medio_preparo_min || 40),
        permite_meio_a_meio: storeData.permite_meio_a_meio !== false,
        tamanhos_ativos:
          Array.isArray(storeData.tamanhos_ativos) && storeData.tamanhos_ativos.length > 0
            ? (storeData.tamanhos_ativos as PizzaTamanhoKey[])
            : ["broto", "media", "grande", "familia"],
        multiplicador_broto: Number(storeData.multiplicador_broto || 0.65),
        multiplicador_media: Number(storeData.multiplicador_media || 0.85),
        multiplicador_familia: Number(storeData.multiplicador_familia || 1.25),
      };
      setStore(loadedStore);
      setModalidade(loadedStore.aceita_entrega ? "entrega" : "retirada");

      const { data: cfgRows, error: cfgErr } = await supabase
        .from("prestador_pizza_cardapio_config")
        .select(
          "item_id, nome_custom, descricao_custom, preco_venda, precos_tamanhos, ativo, em_estoque, grupo_cardapio, em_promocao, promo_badge, ingredientes_tags, ordem_exibicao, foto_url",
        )
        .eq("prestador_id", prestadorId)
        .eq("ativo", true)
        .eq("em_estoque", true);

      if (cfgErr) throw cfgErr;
      const activeConfigs = Array.isArray(cfgRows) ? cfgRows : [];
      if (activeConfigs.length === 0) {
        setAllItems([]);
        return;
      }

      const itemIds = activeConfigs.map((c: any) => String(c.item_id));
      const { data: catalogRows, error: catErr } = await supabase
        .from("pizza_catalogo_itens")
        .select(
          "id, secao, ingrediente_principal, nome, descricao, ingredientes_tags, permite_meio_a_meio, ordem",
        )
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
        const ing = meta.ingrediente_principal as PizzaIngredientePrincipalKey;
        const precoVenda = Number(cfg.preco_venda);
        if (secao !== "bordas" && precoVenda <= 0) continue;

        const grupo =
          (cfg.grupo_cardapio && String(cfg.grupo_cardapio).trim()) ||
          inferDefaultGrupo(secao, ing);
        const emPromocao = Boolean(cfg.em_promocao || isPromoGrupoCardapio(grupo));
        const mergedTags = Array.from(
          new Set([
            ...(Array.isArray(meta.ingredientes_tags) ? meta.ingredientes_tags : []),
            ...(Array.isArray(cfg.ingredientes_tags) ? cfg.ingredientes_tags : []),
          ]),
        );

        vitrine.push({
          item_id: String(cfg.item_id),
          secao,
          ingrediente_principal: ing,
          nome: String((cfg.nome_custom && String(cfg.nome_custom).trim()) || meta.nome || ""),
          descricao:
            cfg.descricao_custom !== undefined && cfg.descricao_custom !== null
              ? String(cfg.descricao_custom)
              : String(meta.descricao || ""),
          ingredientes_tags: mergedTags,
          preco_venda: precoVenda,
          precos_tamanhos:
            cfg.precos_tamanhos && typeof cfg.precos_tamanhos === "object"
              ? (cfg.precos_tamanhos as PizzaSizePricesMap)
              : null,
          permite_meio_a_meio: Boolean(meta.permite_meio_a_meio),
          ordem: Number(meta.ordem || 0),
          grupo_cardapio: grupo,
          em_promocao: emPromocao,
          promo_badge: cfg.promo_badge ? String(cfg.promo_badge) : emPromocao ? grupo : null,
          ordem_exibicao: Number(cfg.ordem_exibicao ?? meta.ordem ?? 100),
          foto_url: cfg.foto_url && String(cfg.foto_url).trim() ? String(cfg.foto_url).trim() : null,
        });
      }

      setAllItems(vitrine);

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

  // Abas de grupos disponíveis (mostra os grupos de promoção e padrões presentes ou relevantes)
  const groupTabs = useMemo(() => {
    const counts = new Map<string, { count: number; minGrande: number }>();
    for (const item of pizzaFlavors) {
      const g = item.grupo_cardapio || "Tradicionais";
      const cur = counts.get(g) || { count: 0, minGrande: Infinity };
      cur.count += 1;
      cur.minGrande = Math.min(cur.minGrande, item.preco_venda);
      counts.set(g, cur);
    }

    const tabs: Array<{ key: string; label: string; isPromo: boolean; minPrice?: number; count: number }> = [
      { key: "all", label: "Todos", isPromo: false, count: pizzaFlavors.length },
    ];

    for (const g of PIZZA_GRUPOS_CARDAPIO) {
      const info = counts.get(g);
      if (info && info.count > 0) {
        tabs.push({
          key: g,
          label: isPromoGrupoCardapio(g) ? `🔥 ${g}` : g,
          isPromo: isPromoGrupoCardapio(g),
          minPrice: Number.isFinite(info.minGrande) ? info.minGrande : undefined,
          count: info.count,
        });
      }
    }

    if (activeBebidas.length > 0) {
      tabs.push({
        key: "bebidas",
        label: "Bebidas",
        isPromo: false,
        count: activeBebidas.length,
      });
    }

    return tabs;
  }, [pizzaFlavors, activeBebidas]);

  const availableSizes = useMemo(() => {
    const list = store?.tamanhos_ativos || ["broto", "media", "grande", "familia"];
    return PIZZA_TAMANHOS.filter((t) => list.includes(t.key));
  }, [store]);

  const storeMultipliers = useMemo(
    () => ({
      broto: store?.multiplicador_broto || 0.65,
      media: store?.multiplicador_media || 0.85,
      familia: store?.multiplicador_familia || 1.25,
    }),
    [store],
  );

  const getItemPriceForSize = useCallback(
    (item: ProviderPizzaVitrineItem, size: PizzaTamanhoKey): number => {
      return resolvePizzaPriceForSize(
        item.preco_venda,
        size,
        item.precos_tamanhos ?? null,
        storeMultipliers,
      );
    },
    [storeMultipliers],
  );

  const getMinPriceForItem = useCallback(
    (item: ProviderPizzaVitrineItem): number => {
      if (item.secao === "bebidas") return item.preco_venda;
      const prices = availableSizes.map((s) => getItemPriceForSize(item, s.key)).filter((p) => p > 0);
      return prices.length > 0 ? Math.min(...prices) : item.preco_venda;
    },
    [availableSizes, getItemPriceForSize],
  );

  // Lista filtrada e ordenada (padrão A -> Z para compatibilidade total)
  const displayedItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base = activeGroupTab === "bebidas" ? activeBebidas : pizzaFlavors;

    const filtered = base.filter((item) => {
      if (activeGroupTab !== "all" && activeGroupTab !== "bebidas") {
        if (item.grupo_cardapio !== activeGroupTab) return false;
      }
      if (activeGroupTab !== "bebidas" && !matchesQuickChip(item, activeChip)) {
        return false;
      }
      if (q) {
        const hay = [
          item.nome,
          item.descricao,
          item.grupo_cardapio,
          ...item.ingredientes_tags,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortMode === "preco_asc") {
        const diff = a.preco_venda - b.preco_venda;
        if (diff !== 0) return diff;
      } else if (sortMode === "preco_desc") {
        const diff = b.preco_venda - a.preco_venda;
        if (diff !== 0) return diff;
      }
      return a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" });
    });
  }, [activeGroupTab, activeBebidas, pizzaFlavors, activeChip, search, sortMode]);

  const persistCart = useCallback(
    (next: PizzaCartItem[]) => {
      setCartItems(next);
      if (store) {
        writePizzaCart(next.length > 0 ? { prestador_id: store.user_id, store, items: next } : null);
      }
    },
    [store],
  );

  const openPizzaBuilder = (flavor: ProviderPizzaVitrineItem, startHalf = false) => {
    const defaultSize: PizzaTamanhoKey = availableSizes.some((s) => s.key === "grande")
      ? "grande"
      : availableSizes[0]?.key || "grande";
    setBuilderFlavor1(flavor);
    setBuilderSize(defaultSize);
    setBuilderIsHalf(startHalf);
    setBuilderFlavor2Id("");
    setBuilderHalfSearch("");
    setBuilderPickingHalf1(false);
    setBuilderBordaId("");
    setBuilderOpen(true);
  };

  const selectedBorda = useMemo(
    () => activeBordas.find((b) => b.item_id === builderBordaId) || null,
    [activeBordas, builderBordaId],
  );

  const selectedFlavor2 = useMemo(
    () => halfEligibleFlavors.find((f) => f.item_id === builderFlavor2Id) || null,
    [halfEligibleFlavors, builderFlavor2Id],
  );

  const filteredHalfOptions = useMemo(() => {
    const q = builderHalfSearch.trim().toLowerCase();
    return halfEligibleFlavors.filter((f) => {
      if (!builderPickingHalf1 && builderFlavor1 && f.item_id === builderFlavor1.item_id) {
        return false;
      }
      if (!q) return true;
      return `${f.nome} ${f.descricao} ${f.ingredientes_tags.join(" ")}`.toLowerCase().includes(q);
    });
  }, [halfEligibleFlavors, builderFlavor1, builderHalfSearch, builderPickingHalf1]);

  const builderPricing = useMemo(() => {
    if (!builderFlavor1 || !store) return null;
    const bordaPrice = selectedBorda ? Number(selectedBorda.preco_venda) : 0;
    const p1 = getItemPriceForSize(builderFlavor1, builderSize);
    const p2 = builderIsHalf && selectedFlavor2 ? getItemPriceForSize(selectedFlavor2, builderSize) : p1;
    return calculatePizzaHalfAndHalfPrice(p1, p2, 1, bordaPrice);
  }, [builderFlavor1, store, selectedBorda, builderSize, builderIsHalf, selectedFlavor2, getItemPriceForSize]);

  const handleConfirmBuilder = () => {
    if (!builderFlavor1 || !store || !builderPricing) return;
    if (builderIsHalf && !selectedFlavor2) return;

    const isHalf = builderIsHalf && Boolean(selectedFlavor2);
    const key = [
      "pizza",
      builderSize,
      isHalf ? "half" : "whole",
      builderFlavor1.item_id,
      isHalf ? selectedFlavor2!.item_id : "none",
      selectedBorda?.item_id || "noborda",
    ].join(":");

    const existing = cartItems.find((i) => i.cart_key === key);
    let next: PizzaCartItem[];
    if (existing) {
      next = cartItems.map((i) =>
        i.cart_key === key ? { ...i, quantidade: i.quantidade + 1 } : i,
      );
    } else {
      next = [
        ...cartItems,
        {
          cart_key: key,
          tipo_item: "pizza",
          tamanho: builderSize,
          is_meio_a_meio: isHalf,
          sabor_1_id: builderFlavor1.item_id,
          sabor_1_nome: builderFlavor1.nome,
          sabor_1_preco: builderPricing.sabor1Scaled,
          sabor_2_id: isHalf ? selectedFlavor2!.item_id : null,
          sabor_2_nome: isHalf ? selectedFlavor2!.nome : null,
          sabor_2_preco: isHalf ? builderPricing.sabor2Scaled : null,
          winning_half: isHalf ? builderPricing.winningHalf : null,
          borda_id: selectedBorda?.item_id || null,
          borda_nome: selectedBorda?.nome || null,
          borda_preco: builderPricing.bordaPrice,
          quantidade: 1,
          preco_unitario: builderPricing.finalPrice,
        },
      ];
    }

    persistCart(next);
    setBuilderOpen(false);
    showToast(
      isHalf
        ? `½ ${builderFlavor1.nome} + ½ ${selectedFlavor2!.nome} adicionada!`
        : `${builderFlavor1.nome} adicionada ao carrinho!`,
    );
  };

  const handleAddBebida = (bebida: ProviderPizzaVitrineItem) => {
    if (!store) return;
    const key = `bebida:${bebida.item_id}`;
    const existing = cartItems.find((i) => i.cart_key === key);
    const next = existing
      ? cartItems.map((i) => (i.cart_key === key ? { ...i, quantidade: i.quantidade + 1 } : i))
      : [
          ...cartItems,
          {
            cart_key: key,
            tipo_item: "bebida" as const,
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
          },
        ];
    persistCart(next);
    showToast(`${bebida.nome} adicionada ao carrinho!`);
  };

  const handleUpdateCartQty = (cartKey: string, delta: number) => {
    const next = cartItems
      .map((i) => (i.cart_key === cartKey ? { ...i, quantidade: i.quantidade + delta } : i))
      .filter((i) => i.quantidade > 0);
    persistCart(next);
  };

  const handleRemoveCartItem = (cartKey: string) => {
    const next = cartItems.filter((i) => i.cart_key !== cartKey);
    persistCart(next);
  };

  const totalQty = useMemo(
    () => cartItems.reduce((acc, i) => acc + i.quantidade, 0),
    [cartItems],
  );
  const subtotalCart = useMemo(
    () => cartItems.reduce((acc, i) => acc + i.preco_unitario * i.quantidade, 0),
    [cartItems],
  );

  // Ao clicar "Finalizar / Ir para o Carrinho": roda otimizador de metades mais baratas
  const handleProceedToCart = () => {
    if (!store || cartItems.length === 0) return;
    setCartErrorMsg(null);
    const opt = optimizeHalfAndHalfPizzas(cartItems);
    if (opt.hasSavings) {
      setOptimizationResult(opt);
      setOptimizerOpen(true);
      return;
    }
    setCartModalOpen(true);
  };

  const handleAcceptOptimization = () => {
    if (optimizationResult) {
      persistCart(optimizationResult.optimizedCartItems);
      showToast(`Economia aplicada: -${formatBrl(optimizationResult.savingsAmount)}!`);
    }
    setOptimizerOpen(false);
    setCartModalOpen(true);
  };

  const handleKeepOriginalAssembly = () => {
    setOptimizerOpen(false);
    setCartModalOpen(true);
  };

  // GPS + Modal de Endereço Estrito dentro do Modal do Carrinho
  const handleUseGps = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGpsInitialAddress(enderecoEntrega || "");
      setGpsModalOpen(true);
      return;
    }
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setDeliveryLat(lat);
        setDeliveryLng(lng);
        try {
          const resolved = await reverseGeocode(lat, lng);
          setGpsInitialAddress(resolved || "");
        } catch {
          setGpsInitialAddress("");
        } finally {
          setGpsLoading(false);
          setGpsModalOpen(true);
        }
      },
      () => {
        setGpsLoading(false);
        setGpsInitialAddress(enderecoEntrega || "");
        setGpsModalOpen(true);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 10000 },
    );
  };

  const handleConfirmGpsModal = (result: GpsConfirmedAddress) => {
    setEnderecoEntrega(result.fullAddress);
    setGpsModalOpen(false);
    setCartErrorMsg(null);
  };

  const deliveryFee =
    modalidade === "entrega" && store ? Number(store.taxa_entrega || 0) : 0;
  const orderBaseTotal = Number((subtotalCart + deliveryFee).toFixed(2));
  const cardCheckoutBreakdown = useMemo(
    () => calculateCheckoutBreakdown(orderBaseTotal, "card", creditCardFeePercent),
    [orderBaseTotal, creditCardFeePercent],
  );

  const handleCreateOrderFromModal = async () => {
    if (!store || cartItems.length === 0) return;
    if (!user?.uid) {
      setCartErrorMsg("Faça login para concluir seu pedido.");
      return;
    }
    if (modalidade === "entrega" && !enderecoEntrega.trim()) {
      setCartErrorMsg("Confirme seu endereço de entrega (com rua exata e número) antes de finalizar.");
      return;
    }

    setSubmittingOrder(true);
    setCartErrorMsg(null);
    let createdOrderId: string | null = null;
    try {
      const { data: orderData, error: orderErr } = await supabase
        .from("pizza_pedidos")
        .insert({
          tomador_id: user.uid,
          prestador_id: store.user_id,
          modalidade,
          endereco_entrega: modalidade === "entrega" ? enderecoEntrega.trim() : null,
          delivery_lat: modalidade === "entrega" ? deliveryLat : null,
          delivery_lng: modalidade === "entrega" ? deliveryLng : null,
          observacoes: observacoes.trim() || null,
          subtotal: Number(subtotalCart.toFixed(2)),
          taxa_entrega: Number(deliveryFee.toFixed(2)),
          total: orderBaseTotal,
          status: "pending",
          payment_status: "pending",
          payment_method: selectedPayMethod,
        })
        .select("id")
        .single();

      if (orderErr || !orderData?.id) {
        throw orderErr || new Error("Não foi possível criar o pedido.");
      }

      createdOrderId = String(orderData.id);

      const itemsPayload = cartItems.map((it) => ({
        pedido_id: createdOrderId,
        tipo_item: it.tipo_item,
        tamanho: it.tamanho,
        is_meio_a_meio: it.is_meio_a_meio,
        sabor_1_id: it.sabor_1_id,
        sabor_1_nome: it.sabor_1_nome,
        sabor_1_preco: it.sabor_1_preco,
        sabor_2_id: it.sabor_2_id,
        sabor_2_nome: it.sabor_2_nome,
        sabor_2_preco: it.sabor_2_preco,
        borda_id: it.borda_id,
        borda_nome: it.borda_nome,
        borda_preco: it.borda_preco,
        quantidade: it.quantidade,
        preco_unitario: it.preco_unitario,
        subtotal: Number((it.preco_unitario * it.quantidade).toFixed(2)),
      }));

      const { error: itemsErr } = await supabase.from("pizza_pedido_itens").insert(itemsPayload);
      if (itemsErr) {
        await supabase
          .from("pizza_pedidos")
          .update({ status: "cancelled", updated_at: new Date().toISOString() })
          .eq("id", createdOrderId);
        throw itemsErr;
      }

      clearPizzaCart();
      setCartItems([]);
      setCartModalOpen(false);
      navigate(`/app/pizzas/pedido/${createdOrderId}?pay=${selectedPayMethod}`);
    } catch (err: any) {
      setCartErrorMsg(err?.message || "Erro ao registrar pedido. Tente novamente.");
    } finally {
      setSubmittingOrder(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#09090B] text-white pb-40">
      {/* Top Header */}
      <div className="px-4 pt-5 pb-3 border-b border-zinc-800/80 bg-[#09090B]">
        <div className="max-w-xl mx-auto flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate("/app/pizzas")}
            aria-label="Voltar para pizzarias"
            className="w-10 h-10 rounded-full bg-[#121215] border border-zinc-800 flex items-center justify-center text-zinc-200 cursor-pointer shrink-0"
          >
            <ArrowLeft size={18} />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="text-base font-extrabold text-white m-0 truncate flex items-center gap-2">
              <Pizza size={17} className="text-[#00E676] shrink-0" />
              <span className="truncate">{store?.nome_fantasia || "Cardápio da Pizzaria"}</span>
            </h1>
            {store && (
              <p className="text-[11px] text-zinc-400 m-0 truncate">
                {formatPizzaStoreAddress(store)}
              </p>
            )}
          </div>
          {totalQty > 0 && (
            <button
              type="button"
              onClick={handleProceedToCart}
              aria-label="Abrir carrinho"
              className="h-10 px-3 rounded-xl bg-[#00E676]/15 border border-[#00E676]/40 text-[#00E676] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <ShoppingBag size={14} />
              <span>{totalQty}</span>
            </button>
          )}
        </div>

        {/* Store status & delivery chips */}
        {store && (
          <div className="max-w-xl mx-auto mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-200">
              <Clock size={11} className="text-[#00E676]" />
              {store.tempo_medio_preparo_min} min
            </span>
            {store.aceita_entrega && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 font-semibold">
                <Truck size={11} />
                Entrega {store.taxa_entrega > 0 ? formatBrl(store.taxa_entrega) : "Grátis"}
              </span>
            )}
            {store.aceita_retirada && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-300">
                <Store size={11} />
                Retirada grátis
              </span>
            )}
            {store.permite_meio_a_meio && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/25 text-amber-300 font-semibold">
                <Sparkles size={11} />
                ½ a ½ otimizado
              </span>
            )}
          </div>
        )}
      </div>

      {/* Sticky Search + Group Tabs + Quick Chips */}
      {!loading && store && (
        <div className="sticky top-0 z-30 bg-[#09090B]/95 backdrop-blur-md border-b border-zinc-800/80 px-4 py-3 space-y-2.5">
          <div className="max-w-xl mx-auto space-y-2.5">
            {/* Busca instantânea por sabor OU ingrediente */}
            <div className="relative">
              <Search
                size={15}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none"
              />
              <input
                type="text"
                data-testid="pizza-search-input"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar sabor ou ingrediente (ex.: camarão, catupiry, bacon...)"
                className="w-full pl-9 pr-9 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-xs text-white placeholder-zinc-500 outline-none"
              />
              {search && (
                <button
                  type="button"
                  aria-label="Limpar busca"
                  onClick={() => setSearch("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-white bg-transparent border-0 cursor-pointer"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {/* Abas horizontais de Grupos (Promoções + Categorias) */}
            <div
              data-testid="pizza-group-tabs"
              className="flex gap-1.5 overflow-x-auto pb-0.5 no-scrollbar"
            >
              {groupTabs.map((tab) => {
                const active = activeGroupTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    data-testid={`pizza-group-tab-${tab.key}`}
                    onClick={() => setActiveGroupTab(tab.key)}
                    className={`shrink-0 px-3 py-1.5 rounded-xl text-[11px] font-extrabold border transition cursor-pointer flex items-center gap-1.5 ${
                      active
                        ? tab.isPromo
                          ? "bg-amber-400 text-[#09090B] border-amber-300"
                          : "bg-[#00E676] text-[#09090B] border-[#00E676]"
                        : tab.isPromo
                          ? "bg-amber-500/10 text-amber-300 border-amber-500/35 hover:border-amber-400"
                          : "bg-[#121215] text-zinc-300 border-zinc-800 hover:border-zinc-700"
                    }`}
                  >
                    <span>{tab.label}</span>
                    {tab.isPromo && tab.minPrice !== undefined && (
                      <span
                        className={`text-[10px] font-mono px-1.5 py-0.5 rounded-md ${
                          active ? "bg-black/20 text-[#09090B]" : "bg-amber-500/20 text-amber-200"
                        }`}
                      >
                        {formatBrl(tab.minPrice)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Chips rápidos de filtro + ordenação */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
              {QUICK_CHIPS.map((chip) => {
                const active = activeChip === chip.key;
                return (
                  <button
                    key={chip.key}
                    type="button"
                    data-testid={`pizza-ing-filter-${chip.key}`}
                    onClick={() => setActiveChip(chip.key)}
                    className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold border cursor-pointer transition ${
                      active
                        ? "bg-[#00E676]/20 text-[#00E676] border-[#00E676]/60"
                        : "bg-zinc-900/90 text-zinc-400 border-zinc-800 hover:text-zinc-200"
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
              <span className="text-zinc-700 px-0.5">|</span>
              {(
                [
                  { key: "alfabetica", label: "A→Z" },
                  { key: "preco_asc", label: "Menor R$" },
                  { key: "preco_desc", label: "Maior R$" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  data-testid={`pizza-sort-${opt.key}`}
                  onClick={() => setSortMode(opt.key)}
                  className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold border cursor-pointer transition ${
                    sortMode === opt.key
                      ? "bg-zinc-100 text-[#09090B] border-zinc-100"
                      : "bg-zinc-900/90 text-zinc-400 border-zinc-800"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="max-w-xl mx-auto px-4 pt-4 space-y-3">
        {toastMsg && (
          <div className="rounded-xl bg-[#00E676]/15 border border-[#00E676]/40 px-3.5 py-2.5 text-xs font-bold text-[#00E676] flex items-center gap-2">
            <Check size={15} />
            <span>{toastMsg}</span>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3.5 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}

        {loading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-2 text-zinc-400 text-xs">
            <Loader2 size={22} className="animate-spin text-[#00E676]" />
            <span>Carregando cardápio da pizzaria...</span>
          </div>
        ) : displayedItems.length === 0 ? (
          <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-8 text-center space-y-2">
            <Pizza size={28} className="mx-auto text-zinc-600" />
            <p className="text-sm font-bold text-zinc-200 m-0">
              Nenhum sabor encontrado com esse filtro.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setActiveGroupTab("all");
                setActiveChip("all");
              }}
              className="mt-2 px-4 py-2 rounded-xl bg-zinc-800 text-xs font-bold text-white border-0 cursor-pointer"
            >
              Limpar filtros
            </button>
          </div>
        ) : (
          <div data-testid="pizza-catalog-list" className="space-y-2">
            {displayedItems.map((item) => {
              const isDrink = item.secao === "bebidas";
              const minPrice = getMinPriceForItem(item);
              const isPromo = item.em_promocao || isPromoGrupoCardapio(item.grupo_cardapio);
              return (
                <div
                  key={item.item_id}
                  data-testid={`pizza-card-${item.item_id}`}
                  className="rounded-2xl bg-[#121215] border border-zinc-800/90 hover:border-zinc-700 px-3.5 py-3 flex items-center justify-between gap-3 transition"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center flex-wrap gap-1.5">
                      <h3 className="text-sm font-extrabold text-white m-0 leading-tight">
                        {item.nome}
                      </h3>
                      {!isDrink && (
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                            isPromo
                              ? "bg-amber-500/15 text-amber-300 border border-amber-500/35"
                              : "bg-zinc-900 text-zinc-400 border border-zinc-800"
                          }`}
                        >
                          {isPromo && <Flame size={10} />}
                          {item.promo_badge || item.grupo_cardapio}
                        </span>
                      )}
                    </div>
                    <div className="flex items-baseline gap-2">
                      {isDrink ? (
                        <span className="text-sm font-mono font-extrabold text-[#00E676]">
                          {formatBrl(item.preco_venda)}
                        </span>
                      ) : (
                        <>
                          <span className="text-xs font-mono font-extrabold text-[#00E676]">
                            A partir de {formatBrl(minPrice)}
                          </span>
                          <span className="text-[11px] text-zinc-500 font-mono">
                            · Grande {formatBrl(getItemPriceForSize(item, "grande"))}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {isDrink ? (
                    <button
                      type="button"
                      data-testid={`pizza-add-drink-${item.item_id}`}
                      onClick={() => handleAddBebida(item)}
                      className="shrink-0 h-9 px-3.5 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] font-extrabold text-xs inline-flex items-center gap-1 border-0 cursor-pointer"
                    >
                      <Plus size={14} />
                      <span>Adicionar</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      data-testid={`pizza-select-flavor-${item.item_id}`}
                      onClick={() => openPizzaBuilder(item, false)}
                      className="shrink-0 h-9 px-3.5 rounded-xl bg-[#00E676]/15 hover:bg-[#00E676]/25 border border-[#00E676]/45 text-[#00E676] font-extrabold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>Escolher</span>
                      <Plus size={14} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Barra Flutuante do Carrinho em z-[1600] acima da BottomNav (1500) */}
      {totalQty > 0 && (
        <div
          data-testid="pizza-floating-cart-bar"
          className="fixed left-0 right-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-[1600] px-4 pointer-events-none"
        >
          <div className="max-w-xl mx-auto pointer-events-auto">
            <button
              type="button"
              data-testid="pizza-goto-cart-btn"
              onClick={handleProceedToCart}
              className="w-full py-3.5 px-4 rounded-2xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 shadow-2xl shadow-black/70 flex items-center justify-between gap-3 cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 text-xs font-extrabold">
                <span className="w-6 h-6 rounded-full bg-[#09090B] text-[#00E676] inline-flex items-center justify-center text-[11px] font-black">
                  {totalQty}
                </span>
                <span>Finalizar / Ver Carrinho</span>
              </span>
              <span className="font-mono font-black text-sm">{formatBrl(subtotalCart)}</span>
            </button>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 1 — DETALHES DO SABOR, TAMANHOS, INTEIRA OU ½ A ½               */}
      {/* ===================================================================== */}
      {builderOpen && builderFlavor1 && store && builderPricing && (
        <div
          data-testid="pizza-builder-modal"
          className="fixed inset-0 z-[9900] bg-black/85 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#121215] border border-zinc-800 shadow-2xl text-white">
            {/* Espaço de Foto Condicional — ABSORVIDO 100% quando foto_url é null/vazio */}
            {builderFlavor1.foto_url && (
              <div className="w-full h-44 bg-zinc-950 overflow-hidden">
                <img
                  data-testid="pizza-detail-photo"
                  src={builderFlavor1.foto_url}
                  alt={builderFlavor1.nome}
                  className="w-full h-full object-cover"
                />
              </div>
            )}

            {/* Header do Modal 1 */}
            <div className="px-5 pt-4 pb-3 border-b border-zinc-800 flex items-start justify-between gap-3 sticky top-0 bg-[#121215] z-10">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-lg font-extrabold text-white m-0">{builderFlavor1.nome}</h2>
                  {(builderFlavor1.em_promocao || isPromoGrupoCardapio(builderFlavor1.grupo_cardapio)) && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/35 text-[10px] font-extrabold text-amber-300">
                      🔥 {builderFlavor1.promo_badge || builderFlavor1.grupo_cardapio}
                    </span>
                  )}
                </div>
                {builderFlavor1.descricao && (
                  <p
                    data-testid="pizza-detail-ingredients"
                    className="text-xs text-zinc-300 mt-1.5 mb-0 leading-relaxed"
                  >
                    {builderFlavor1.descricao}
                  </p>
                )}
              </div>
              <button
                type="button"
                aria-label="Fechar detalhes do sabor"
                onClick={() => setBuilderOpen(false)}
                className="w-8 h-8 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-5">
              {/* Tabela / Seletor Interativo de Tamanhos com Valores */}
              <div className="space-y-2">
                <p className="text-[11px] uppercase tracking-wider font-extrabold text-zinc-400 m-0">
                  1. Escolha o Tamanho
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {availableSizes.map((sz) => {
                    const priceForSz = getItemPriceForSize(builderFlavor1, sz.key);
                    const active = builderSize === sz.key;
                    return (
                      <button
                        key={sz.key}
                        type="button"
                        data-testid={`builder-size-${sz.key}`}
                        onClick={() => setBuilderSize(sz.key)}
                        className={`p-3 rounded-2xl border text-left transition cursor-pointer ${
                          active
                            ? "bg-[#00E676]/15 border-[#00E676] text-white"
                            : "bg-[#09090B] border-zinc-800 text-zinc-300 hover:border-zinc-700"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold">{sz.label}</span>
                          <span className="text-[10px] text-zinc-400">{sz.fatias} fatias</span>
                        </div>
                        <div className="text-sm font-mono font-black text-[#00E676] mt-1">
                          {formatBrl(priceForSz)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Modo: Inteira vs Fazer ½ deste sabor */}
              {store.permite_meio_a_meio && builderFlavor1.permite_meio_a_meio && (
                <div className="space-y-2">
                  <p className="text-[11px] uppercase tracking-wider font-extrabold text-zinc-400 m-0">
                    2. Como deseja montar?
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      data-testid="builder-mode-whole"
                      onClick={() => {
                        setBuilderIsHalf(false);
                        setBuilderFlavor2Id("");
                        setBuilderPickingHalf1(false);
                      }}
                      className={`py-2.5 px-3 rounded-xl border text-xs font-extrabold cursor-pointer transition ${
                        !builderIsHalf
                          ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                          : "bg-[#09090B] text-zinc-300 border-zinc-800"
                      }`}
                    >
                      Pizza Inteira
                    </button>
                    <button
                      type="button"
                      data-testid="builder-mode-half"
                      onClick={() => setBuilderIsHalf(true)}
                      className={`py-2.5 px-3 rounded-xl border text-xs font-extrabold cursor-pointer transition ${
                        builderIsHalf
                          ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                          : "bg-[#09090B] text-zinc-300 border-zinc-800"
                      }`}
                    >
                      Fazer ½ deste sabor
                    </button>
                  </div>
                </div>
              )}

              {/* Seleção guiada de Metades (quando ½ a ½ ativo) */}
              {builderIsHalf && (
                <div className="space-y-3 rounded-2xl bg-[#09090B] border border-zinc-800 p-3.5">
                  <div className="grid grid-cols-2 gap-2">
                    {/* Slot 1ª metade */}
                    <div className="rounded-xl bg-[#121215] border border-[#00E676]/40 p-2.5 space-y-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] font-bold uppercase text-[#00E676]">
                          1ª Metade
                        </span>
                        <button
                          type="button"
                          data-testid="builder-remove-half1-btn"
                          onClick={() => setBuilderPickingHalf1((v) => !v)}
                          className="text-[10px] font-bold text-rose-400 hover:text-rose-300 bg-transparent border-0 p-0 cursor-pointer"
                        >
                          {builderPickingHalf1 ? "Cancelar" : "Trocar"}
                        </button>
                      </div>
                      <p className="text-xs font-bold text-white m-0 truncate">
                        {builderFlavor1.nome}
                      </p>
                      <p className="text-[11px] font-mono text-zinc-400 m-0">
                        {formatBrl(builderPricing.sabor1Scaled)}
                      </p>
                    </div>

                    {/* Slot 2ª metade */}
                    <div
                      className={`rounded-xl bg-[#121215] border p-2.5 space-y-1 ${
                        selectedFlavor2 ? "border-[#00E676]/40" : "border-dashed border-amber-500/50"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] font-bold uppercase text-amber-300">
                          2ª Metade
                        </span>
                        {selectedFlavor2 && (
                          <button
                            type="button"
                            data-testid="builder-remove-half2-btn"
                            onClick={() => setBuilderFlavor2Id("")}
                            className="text-[10px] font-bold text-rose-400 hover:text-rose-300 bg-transparent border-0 p-0 cursor-pointer"
                          >
                            Retirar
                          </button>
                        )}
                      </div>
                      {selectedFlavor2 ? (
                        <>
                          <p className="text-xs font-bold text-white m-0 truncate">
                            {selectedFlavor2.nome}
                          </p>
                          <p className="text-[11px] font-mono text-zinc-400 m-0">
                            {formatBrl(builderPricing.sabor2Scaled)}
                          </p>
                        </>
                      ) : (
                        <p className="text-[11px] text-amber-300/90 m-0">
                          Escolha abaixo no mesmo tamanho
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Banner da regra do maior valor */}
                  {selectedFlavor2 && (
                    <div
                      data-testid="builder-half-rule-banner"
                      className="rounded-xl bg-amber-500/10 border border-amber-500/35 px-3 py-2 text-[11px] text-amber-200"
                    >
                      Regra ½ a ½: prevalece o maior valor —{" "}
                      <strong className="text-white">
                        {builderPricing.winningHalf === 2
                          ? selectedFlavor2.nome
                          : builderFlavor1.nome}
                      </strong>{" "}
                      ({formatBrl(Math.max(builderPricing.sabor1Scaled, builderPricing.sabor2Scaled))})
                    </div>
                  )}

                  {/* Busca e lista para escolher 2ª metade (ou trocar 1ª metade) */}
                  <div className="space-y-2">
                    <div className="relative">
                      <Search
                        size={13}
                        className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500"
                      />
                      <input
                        type="text"
                        value={builderHalfSearch}
                        onChange={(e) => setBuilderHalfSearch(e.target.value)}
                        placeholder={
                          builderPickingHalf1
                            ? "Buscar nova 1ª metade..."
                            : "Buscar 2ª metade (nome ou ingrediente)..."
                        }
                        className="w-full pl-8 pr-3 py-2 rounded-xl bg-[#121215] border border-zinc-800 text-xs text-white placeholder-zinc-500 outline-none focus:border-[#00E676]"
                      />
                    </div>
                    <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
                      {filteredHalfOptions.map((opt) => {
                        const optPrice = getItemPriceForSize(opt, builderSize);
                        const isSelected = !builderPickingHalf1 && builderFlavor2Id === opt.item_id;
                        return (
                          <button
                            key={opt.item_id}
                            type="button"
                            data-testid={`builder-half2-opt-${opt.item_id}`}
                            onClick={() => {
                              if (builderPickingHalf1) {
                                setBuilderFlavor1(opt);
                                if (builderFlavor2Id === opt.item_id) setBuilderFlavor2Id("");
                                setBuilderPickingHalf1(false);
                              } else {
                                setBuilderFlavor2Id(opt.item_id);
                              }
                            }}
                            className={`w-full px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2 cursor-pointer transition ${
                              isSelected
                                ? "bg-[#00E676]/15 border-[#00E676] text-white"
                                : "bg-[#121215] border-zinc-800 text-zinc-200 hover:border-zinc-700"
                            }`}
                          >
                            <span className="min-w-0">
                              <span className="block text-xs font-bold truncate">{opt.nome}</span>
                              {opt.descricao && (
                                <span className="block text-[10px] text-zinc-400 truncate">
                                  {opt.descricao}
                                </span>
                              )}
                            </span>
                            <span className="text-xs font-mono font-extrabold text-[#00E676] shrink-0">
                              {formatBrl(optPrice)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* Bordas Recheadas (se cadastradas) */}
              {activeBordas.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] uppercase tracking-wider font-extrabold text-zinc-400 m-0">
                    Borda Recheada (opcional)
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setBuilderBordaId("")}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                        !builderBordaId
                          ? "bg-zinc-100 text-[#09090B] border-zinc-100"
                          : "bg-[#09090B] text-zinc-300 border-zinc-800"
                      }`}
                    >
                      Sem borda
                    </button>
                    {activeBordas.map((b) => {
                      const active = builderBordaId === b.item_id;
                      return (
                        <button
                          key={b.item_id}
                          type="button"
                          data-testid={`builder-borda-${b.item_id}`}
                          onClick={() => setBuilderBordaId(active ? "" : b.item_id)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                            active
                              ? "bg-[#00E676]/20 text-[#00E676] border-[#00E676]"
                              : "bg-[#09090B] text-zinc-300 border-zinc-800"
                          }`}
                        >
                          {b.nome} (+{formatBrl(b.preco_venda)})
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* CTA Principal do Modal 1 */}
              <div className="pt-2 border-t border-zinc-800 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setBuilderOpen(false)}
                  className="h-12 px-4 rounded-2xl bg-[#09090B] border border-zinc-700 text-zinc-300 text-xs font-bold cursor-pointer"
                >
                  Voltar
                </button>
                <button
                  type="button"
                  data-testid="builder-add-to-cart-btn"
                  disabled={builderIsHalf && !selectedFlavor2}
                  onClick={handleConfirmBuilder}
                  className="flex-1 h-12 px-4 rounded-2xl bg-[#00E676] hover:bg-[#00d36b] disabled:opacity-45 text-[#09090B] border-0 font-extrabold text-sm flex items-center justify-between cursor-pointer"
                >
                  <span>
                    {builderIsHalf
                      ? selectedFlavor2
                        ? "Adicionar ½ a ½"
                        : "Escolha a 2ª metade"
                      : "Adicionar Inteira"}
                  </span>
                  <span className="font-mono font-black">{formatBrl(builderPricing.finalPrice)}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 2 — OTIMIZADOR INTELIGENTE DE METADES MAIS BARATAS              */}
      {/* ===================================================================== */}
      {optimizerOpen && optimizationResult && (
        <div
          data-testid="pizza-optimizer-modal"
          className="fixed inset-0 z-[9950] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-3xl bg-[#121215] border border-[#00E676]/50 shadow-2xl p-5 space-y-4 text-white">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-[#00E676]/15 border border-[#00E676]/40 flex items-center justify-center text-[#00E676] shrink-0">
                <Sparkles size={20} />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-white m-0">
                  Encontramos uma combinação mais barata!
                </h2>
                <p
                  data-testid="pizza-optimizer-savings"
                  className="text-xs font-bold text-[#00E676] mt-1 mb-0"
                >
                  Economize {formatBrl(optimizationResult.savingsAmount)} com os mesmos sabores e o mesmo tamanho.
                </p>
              </div>
            </div>

            <div className="space-y-2.5">
              {/* Sua montagem atual */}
              <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-3 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-bold text-zinc-400">
                  <span>Sua montagem atual</span>
                  <span className="font-mono line-through text-zinc-500">
                    {formatBrl(optimizationResult.originalHalfTotal)}
                  </span>
                </div>
                {optimizationResult.originalPairs.map((pair, idx) => (
                  <div
                    key={`orig-${idx}`}
                    className="flex items-center justify-between text-xs text-zinc-300"
                  >
                    <span className="truncate pr-2">
                      ½ {pair.sabor1Nome} + ½ {pair.sabor2Nome}
                    </span>
                    <span className="font-mono shrink-0">{formatBrl(pair.price)}</span>
                  </div>
                ))}
              </div>

              {/* Combinação otimizada */}
              <div className="rounded-2xl bg-[#00E676]/10 border border-[#00E676]/45 p-3 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-extrabold text-[#00E676]">
                  <span>Combinação mais barata</span>
                  <span className="font-mono text-sm">
                    {formatBrl(optimizationResult.optimizedHalfTotal)}
                  </span>
                </div>
                {optimizationResult.optimizedPairs.map((pair, idx) => (
                  <div
                    key={`opt-${idx}`}
                    className="flex items-center justify-between text-xs text-white font-semibold"
                  >
                    <span className="truncate pr-2">
                      ½ {pair.sabor1Nome} + ½ {pair.sabor2Nome}
                    </span>
                    <span className="font-mono text-[#00E676] shrink-0">
                      {formatBrl(pair.price)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <button
                type="button"
                data-testid="pizza-optimizer-accept-btn"
                onClick={handleAcceptOptimization}
                className="w-full h-12 rounded-2xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 font-extrabold text-sm cursor-pointer"
              >
                Trocar e economizar {formatBrl(optimizationResult.savingsAmount)}
              </button>
              <button
                type="button"
                data-testid="pizza-optimizer-keep-btn"
                onClick={handleKeepOriginalAssembly}
                className="w-full h-11 rounded-2xl bg-[#09090B] border border-zinc-700 text-zinc-300 hover:text-white text-xs font-bold cursor-pointer"
              >
                Manter minha montagem
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 3 — CARRINHO & FINALIZAÇÃO EM OVERLAY SOBRE A TELA              */}
      {/* ===================================================================== */}
      {cartModalOpen && store && (
        <div
          data-testid="pizza-cart-modal"
          className="fixed inset-0 z-[9960] bg-black/85 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg max-h-[94dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#121215] border border-zinc-800 shadow-2xl text-white">
            {/* Header do Carrinho */}
            <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between gap-3 sticky top-0 bg-[#121215] z-10">
              <div className="flex items-center gap-2">
                <ShoppingBag size={18} className="text-[#00E676]" />
                <div>
                  <h2 className="text-base font-extrabold text-white m-0">Seu Pedido</h2>
                  <p className="text-[11px] text-zinc-400 m-0">{store.nome_fantasia}</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Fechar carrinho"
                onClick={() => setCartModalOpen(false)}
                className="w-8 h-8 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-5">
              {/* Voltar para escolher mais sabores */}
              <button
                type="button"
                data-testid="cart-modal-back-to-menu-btn"
                onClick={() => setCartModalOpen(false)}
                className="w-full py-2.5 px-3 rounded-xl bg-[#09090B] border border-zinc-800 hover:border-[#00E676]/50 text-xs font-extrabold text-[#00E676] flex items-center justify-center gap-2 cursor-pointer"
              >
                <ArrowLeft size={14} />
                <span>← Escolher mais sabores</span>
              </button>

              {cartItems.length === 0 ? (
                <div className="py-8 text-center text-xs text-zinc-400">
                  Seu carrinho está vazio. Volte ao cardápio para adicionar pizzas.
                </div>
              ) : (
                <>
                  {/* Itens do Carrinho com remoção explícita */}
                  <div className="space-y-2">
                    {cartItems.map((it, idx) => {
                      const sizeLabel = it.tamanho
                        ? PIZZA_TAMANHOS.find((t) => t.key === it.tamanho)?.label || it.tamanho
                        : null;
                      return (
                        <div
                          key={it.cart_key}
                          className="rounded-2xl bg-[#09090B] border border-zinc-800 p-3 flex items-start justify-between gap-3"
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="text-xs font-extrabold text-white m-0 leading-snug">
                              {it.is_meio_a_meio && it.sabor_2_nome
                                ? `½ ${it.sabor_1_nome} + ½ ${it.sabor_2_nome}`
                                : it.sabor_1_nome}
                            </p>
                            <p className="text-[11px] text-zinc-400 m-0">
                              {sizeLabel ? `Tamanho ${sizeLabel}` : "Bebida"}
                              {it.borda_nome ? ` · ${it.borda_nome}` : ""}
                            </p>
                            <p className="text-xs font-mono font-bold text-[#00E676] m-0">
                              {formatBrl(it.preco_unitario * it.quantidade)}
                            </p>
                          </div>

                          <div className="flex flex-col items-end gap-2 shrink-0">
                            <div className="inline-flex items-center gap-1.5 rounded-xl bg-[#121215] border border-zinc-800 px-1.5 py-1">
                              <button
                                type="button"
                                aria-label="Diminuir quantidade"
                                onClick={() => handleUpdateCartQty(it.cart_key, -1)}
                                className="w-6 h-6 rounded-lg bg-zinc-900 text-zinc-200 border-0 flex items-center justify-center cursor-pointer"
                              >
                                <Minus size={12} />
                              </button>
                              <span className="text-xs font-mono font-bold w-5 text-center">
                                {it.quantidade}
                              </span>
                              <button
                                type="button"
                                aria-label="Aumentar quantidade"
                                onClick={() => handleUpdateCartQty(it.cart_key, 1)}
                                className="w-6 h-6 rounded-lg bg-zinc-900 text-zinc-200 border-0 flex items-center justify-center cursor-pointer"
                              >
                                <Plus size={12} />
                              </button>
                            </div>
                            <button
                              type="button"
                              data-testid={`cart-modal-remove-${idx}`}
                              onClick={() => handleRemoveCartItem(it.cart_key)}
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-400 hover:text-rose-300 bg-transparent border-0 p-0 cursor-pointer"
                            >
                              <Trash2 size={12} />
                              <span>Retirar</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Recebimento: Entrega vs Retirada */}
                  <div className="space-y-2.5">
                    <p className="text-[11px] uppercase tracking-wider font-extrabold text-zinc-400 m-0">
                      Recebimento
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        data-testid="cart-modal-mode-entrega"
                        disabled={!store.aceita_entrega}
                        onClick={() => setModalidade("entrega")}
                        className={`p-3 rounded-2xl border text-left cursor-pointer disabled:opacity-40 ${
                          modalidade === "entrega"
                            ? "bg-[#00E676]/15 border-[#00E676] text-white"
                            : "bg-[#09090B] border-zinc-800 text-zinc-300"
                        }`}
                      >
                        <div className="flex items-center gap-1.5 text-xs font-extrabold">
                          <Truck size={14} className="text-[#00E676]" />
                          <span>Entrega</span>
                        </div>
                        <div className="text-[11px] font-mono text-zinc-400 mt-0.5">
                          Frete {store.taxa_entrega > 0 ? formatBrl(store.taxa_entrega) : "Grátis"}
                        </div>
                      </button>

                      <button
                        type="button"
                        data-testid="cart-modal-mode-retirada"
                        disabled={!store.aceita_retirada}
                        onClick={() => setModalidade("retirada")}
                        className={`p-3 rounded-2xl border text-left cursor-pointer disabled:opacity-40 ${
                          modalidade === "retirada"
                            ? "bg-[#00E676]/15 border-[#00E676] text-white"
                            : "bg-[#09090B] border-zinc-800 text-zinc-300"
                        }`}
                      >
                        <div className="flex items-center gap-1.5 text-xs font-extrabold">
                          <Store size={14} className="text-[#00E676]" />
                          <span>Retirada no balcão</span>
                        </div>
                        <div className="text-[11px] font-mono text-[#00E676] mt-0.5">
                          Frete grátis
                        </div>
                      </button>
                    </div>

                    {modalidade === "entrega" && (
                      <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-zinc-300 flex items-center gap-1.5">
                            <MapPin size={13} className="text-[#00E676]" />
                            Endereço de Entrega
                          </span>
                          <button
                            type="button"
                            data-testid="cart-modal-gps-btn"
                            disabled={gpsLoading}
                            onClick={handleUseGps}
                            className="px-2.5 py-1 rounded-lg bg-[#00E676]/15 border border-[#00E676]/40 text-[#00E676] text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                          >
                            {gpsLoading ? (
                              <Loader2 size={12} className="animate-spin" />
                            ) : (
                              <Crosshair size={12} />
                            )}
                            <span>GPS / CEP</span>
                          </button>
                        </div>
                        {enderecoEntrega ? (
                          <div className="flex items-center justify-between gap-2 rounded-xl bg-[#121215] border border-zinc-800 px-3 py-2">
                            <span
                              data-testid="cart-modal-confirmed-address"
                              className="text-xs text-white font-medium"
                            >
                              {enderecoEntrega}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setGpsInitialAddress(enderecoEntrega);
                                setGpsModalOpen(true);
                              }}
                              className="text-[11px] font-bold text-[#00E676] bg-transparent border-0 cursor-pointer shrink-0"
                            >
                              Alterar
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            data-testid="cart-modal-open-address-btn"
                            onClick={() => {
                              setGpsInitialAddress("");
                              setGpsModalOpen(true);
                            }}
                            className="w-full py-2.5 px-3 rounded-xl bg-[#121215] border border-dashed border-amber-500/45 text-xs font-bold text-amber-300 text-left cursor-pointer"
                          >
                            + Informar rua exata, CEP e número de entrega
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Observações */}
                  <div>
                    <label className="block text-[11px] uppercase tracking-wider font-extrabold text-zinc-400 mb-1.5">
                      Observações (opcional)
                    </label>
                    <input
                      type="text"
                      value={observacoes}
                      onChange={(e) => setObservacoes(e.target.value)}
                      placeholder="Ex.: Sem cebola, cortar em 8 pedaços..."
                      className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-white placeholder-zinc-500 outline-none focus:border-[#00E676]"
                    />
                  </div>

                  {/* Comparativo Transparente de Forma de Pagamento (PIX vs Cartão) */}
                  <div className="space-y-2">
                    <p className="text-[11px] uppercase tracking-wider font-extrabold text-zinc-400 m-0">
                      Forma de Pagamento (Comparativo)
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        data-testid="cart-modal-pay-pix"
                        onClick={() => setSelectedPayMethod("pix")}
                        className={`p-3 rounded-2xl border text-left cursor-pointer transition ${
                          selectedPayMethod === "pix"
                            ? "bg-[#00E676]/15 border-[#00E676] text-white"
                            : "bg-[#09090B] border-zinc-800 text-zinc-300"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold">
                            <QrCode size={14} className="text-[#00E676]" />
                            PIX
                          </span>
                          <span className="text-[10px] font-extrabold text-[#00E676]">
                            Sem acréscimo · 0%
                          </span>
                        </div>
                        <div className="text-base font-mono font-black text-white mt-1">
                          {formatBrl(orderBaseTotal)}
                        </div>
                      </button>

                      <button
                        type="button"
                        data-testid="cart-modal-pay-card"
                        onClick={() => setSelectedPayMethod("card")}
                        className={`p-3 rounded-2xl border text-left cursor-pointer transition ${
                          selectedPayMethod === "card"
                            ? "bg-[#00E676]/15 border-[#00E676] text-white"
                            : "bg-[#09090B] border-zinc-800 text-zinc-300"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold">
                            <CreditCard size={14} className="text-sky-400" />
                            Cartão de Crédito
                          </span>
                          <span className="text-[10px] font-bold text-amber-300">
                            +{formatFeePercentBR(cardCheckoutBreakdown.cardFeePercent)}
                          </span>
                        </div>
                        <div className="text-base font-mono font-black text-white mt-1">
                          {formatBrl(cardCheckoutBreakdown.chargedAmount)}
                        </div>
                      </button>
                    </div>

                    <div className="rounded-xl bg-[#09090B] border border-zinc-800/80 px-3 py-2 text-[11px] text-zinc-400 space-y-1">
                      <div className="flex justify-between">
                        <span>Subtotal dos itens</span>
                        <span className="font-mono text-zinc-200">{formatBrl(subtotalCart)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Taxa de entrega</span>
                        <span className="font-mono text-zinc-200">
                          {deliveryFee > 0 ? formatBrl(deliveryFee) : "Grátis"}
                        </span>
                      </div>
                      {selectedPayMethod === "card" && (
                        <div className="flex justify-between text-amber-300">
                          <span>Taxa do cartão (+{formatFeePercentBR(cardCheckoutBreakdown.cardFeePercent)})</span>
                          <span className="font-mono">
                            +{formatBrl(cardCheckoutBreakdown.cardFeeAmount)}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between pt-1 border-t border-zinc-800 text-xs font-extrabold text-white">
                        <span>Total ({selectedPayMethod === "pix" ? "PIX" : "Cartão"})</span>
                        <span className="font-mono text-[#00E676]">
                          {formatBrl(
                            selectedPayMethod === "pix"
                              ? orderBaseTotal
                              : cardCheckoutBreakdown.chargedAmount,
                          )}
                        </span>
                      </div>
                    </div>
                  </div>

                  {cartErrorMsg && (
                    <div
                      data-testid="cart-modal-error"
                      className="rounded-xl bg-rose-500/15 border border-rose-500/35 px-3 py-2 text-xs text-rose-200"
                    >
                      {cartErrorMsg}
                    </div>
                  )}

                  <button
                    type="button"
                    data-testid="cart-modal-confirm-order-btn"
                    disabled={submittingOrder}
                    onClick={() => void handleCreateOrderFromModal()}
                    className="w-full h-12 rounded-2xl bg-[#00E676] hover:bg-[#00d36b] disabled:opacity-50 text-[#09090B] border-0 font-extrabold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {submittingOrder ? (
                      <>
                        <Loader2 size={16} className="animate-spin" />
                        <span>Registrando pedido...</span>
                      </>
                    ) : (
                      <>
                        <Check size={16} />
                        <span>
                          Confirmar Pedido ·{" "}
                          {formatBrl(
                            selectedPayMethod === "pix"
                              ? orderBaseTotal
                              : cardCheckoutBreakdown.chargedAmount,
                          )}
                        </span>
                      </>
                    )}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Estrito de Rua Exata + CEP (ViaCEP) */}
      <GpsAddressNumberModal
        isOpen={gpsModalOpen}
        initialAddress={gpsInitialAddress}
        onClose={() => setGpsModalOpen(false)}
        onConfirm={handleConfirmGpsModal}
      />
    </div>
  );
}
