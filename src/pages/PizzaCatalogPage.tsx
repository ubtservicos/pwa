import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  Clock,
  Flame,
  Loader2,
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
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useCheckoutFeeConfig } from "@/hooks/useCheckoutFeeConfig";
import { reverseGeocode } from "@/lib/geoService";
import {
  GpsAddressNumberModal,
  type GpsConfirmedAddress,
} from "@/components/shared/GpsAddressNumberModal";
import {
  PIZZA_GRUPOS_CARDAPIO,
  PIZZA_TAMANHOS,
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
  clearPizzaCartForStore,
  formatPizzaStoreAddress,
  generatePizzaCartItemId,
  getPizzaDietaryBadge,
  getPizzaItemKey,
  readPizzaCartForStore,
  writePizzaCartForStore,
  type PizzaCartItem,
  type PizzaStoreSummary,
} from "@/lib/pizzaCart";
import {
  optimizeHalfAndHalfPizzas,
  type PizzaComboOptimizationResult,
} from "@/lib/pizzaComboOptimizer";
import {
  PizzaForgeWizardModal,
  type ForgeVitrineItem,
  type PizzaForgeConfirmPayload,
} from "@/components/pizza/PizzaForgeWizardModal";
import { PizzaFloatingCartHud } from "@/components/pizza/PizzaFloatingCartHud";
import { PizzaCartCheckoutModal } from "@/components/pizza/PizzaCartCheckoutModal";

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

function matchesQuickChip(item: ForgeVitrineItem, chip: QuickChipKey): boolean {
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
  const [allItems, setAllItems] = useState<ForgeVitrineItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Filtros e ordenação
  const [search, setSearch] = useState("");
  const [activeGroupTab, setActiveGroupTab] = useState<string>("all");
  const [activeChip, setActiveChip] = useState<QuickChipKey>("all");
  const [sortMode, setSortMode] = useState<PizzaSortMode>("alfabetica");

  // Carrinho persistido em localStorage por loja (ubt_pizza_cart_v2:${prestadorId})
  const [cartItems, setCartItems] = useState<PizzaCartItem[]>(() =>
    prestadorId ? readPizzaCartForStore(prestadorId) : [],
  );
  const [hudPulseKey, setHudPulseKey] = useState(0);

  // Pizza Forge Wizard state (montar nova pizza ou editar existente sem perder as demais)
  const [forgeSession, setForgeSession] = useState<{
    instanceKey: string;
    editingCartItemId: string | null;
    flavor1: ForgeVitrineItem;
    size: PizzaTamanhoKey;
    isHalf: boolean;
    flavor2Id: string;
    bordaId: string;
  } | null>(null);

  // Modal 2 — Otimizador pré-carrinho
  const [optimizerOpen, setOptimizerOpen] = useState(false);
  const [optimizationPrompt, setOptimizationPrompt] =
    useState<PizzaComboOptimizationResult | null>(null);

  // Modal 3 — Carrinho & Mesa de Trocas + Finalização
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

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg(null), 3500);
  }, []);

  // Recarrega o carrinho salvo se o usuário trocar de pizzaria
  useEffect(() => {
    if (!prestadorId) return;
    setCartItems(readPizzaCartForStore(prestadorId));
  }, [prestadorId]);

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

      const vitrine: ForgeVitrineItem[] = [];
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

  // Atualizador funcional imutável do carrinho (NUNCA sobrescreve ou perde pizzas anteriores)
  const updateCart = useCallback(
    (updater: (prev: PizzaCartItem[]) => PizzaCartItem[]) => {
      setCartItems((prev) => {
        const next = updater(prev);
        if (prestadorId) {
          writePizzaCartForStore(prestadorId, store, next);
        }
        return next;
      });
    },
    [prestadorId, store],
  );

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
    (item: ForgeVitrineItem, size: PizzaTamanhoKey): number =>
      resolvePizzaPriceForSize(
        item.preco_venda,
        size,
        item.precos_tamanhos ?? null,
        storeMultipliers,
      ),
    [storeMultipliers],
  );

  const getMinPriceForItem = useCallback(
    (item: ForgeVitrineItem): number => {
      if (item.secao === "bebidas") return item.preco_venda;
      const prices = availableSizes.map((s) => getItemPriceForSize(item, s.key)).filter((p) => p > 0);
      return prices.length > 0 ? Math.min(...prices) : item.preco_venda;
    },
    [availableSizes, getItemPriceForSize],
  );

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

  const openForgeForNewPizza = (flavor: ForgeVitrineItem) => {
    const defaultSize: PizzaTamanhoKey = availableSizes.some((s) => s.key === "grande")
      ? "grande"
      : availableSizes[0]?.key || "grande";
    setForgeSession({
      instanceKey: generatePizzaCartItemId(),
      editingCartItemId: null,
      flavor1: flavor,
      size: defaultSize,
      isHalf: false,
      flavor2Id: "",
      bordaId: "",
    });
  };

  const handleEditCartPizza = (item: PizzaCartItem) => {
    const foundFlavor1 =
      pizzaFlavors.find((f) => f.item_id === item.sabor_1_id) || pizzaFlavors[0];
    if (!foundFlavor1) return;
    setCartModalOpen(false);
    setForgeSession({
      instanceKey: generatePizzaCartItemId(),
      editingCartItemId: getPizzaItemKey(item),
      flavor1: foundFlavor1,
      size: item.tamanho || "grande",
      isHalf: Boolean(item.is_meio_a_meio && item.sabor_2_id),
      flavor2Id: item.sabor_2_id || "",
      bordaId: item.borda_id || "",
    });
  };

  const handleConfirmForge = (payload: PizzaForgeConfirmPayload) => {
    const itemId = payload.editingCartItemId || generatePizzaCartItemId();
    const forgedPizza: PizzaCartItem = {
      cartItemId: itemId,
      cart_key: itemId,
      tipo_item: "pizza",
      tamanho: payload.tamanho,
      is_meio_a_meio: payload.isMeioAMeio,
      sabor_1_id: payload.flavor1.item_id,
      sabor_1_nome: payload.flavor1.nome,
      sabor_1_preco: payload.sabor1Price,
      sabor_2_id: payload.isMeioAMeio && payload.flavor2 ? payload.flavor2.item_id : null,
      sabor_2_nome: payload.isMeioAMeio && payload.flavor2 ? payload.flavor2.nome : null,
      sabor_2_preco: payload.isMeioAMeio ? payload.sabor2Price : null,
      winning_half: payload.winningHalf,
      borda_id: payload.borda?.item_id || null,
      borda_nome: payload.borda?.nome || null,
      borda_preco: payload.bordaPrice,
      quantidade: 1,
      preco_unitario: payload.finalPrice,
    };

    let nextTotalPizzas = 0;
    updateCart((prev) => {
      let next: PizzaCartItem[];
      if (payload.editingCartItemId) {
        next = prev.map((it) =>
          getPizzaItemKey(it) === payload.editingCartItemId
            ? { ...forgedPizza, quantidade: it.quantidade }
            : it,
        );
      } else {
        // Sempre append imutável com cartItemId único — nunca apaga a pizza anterior
        next = [...prev, forgedPizza];
      }
      nextTotalPizzas = next
        .filter((x) => x.tipo_item === "pizza")
        .reduce((acc, x) => acc + x.quantidade, 0);
      return next;
    });

    setForgeSession(null);
    setHudPulseKey((k) => k + 1);
    showToast(
      payload.editingCartItemId
        ? "✓ Pizza atualizada no seu pedido!"
        : `✓ Pizza adicionada! Agora você tem ${nextTotalPizzas} ${
            nextTotalPizzas === 1 ? "pizza" : "pizzas"
          } no pedido.`,
    );
  };

  const handleAddBebida = (bebida: ForgeVitrineItem) => {
    updateCart((prev) => {
      const existing = prev.find(
        (i) => i.tipo_item === "bebida" && i.sabor_1_id === bebida.item_id,
      );
      if (existing) {
        const key = getPizzaItemKey(existing);
        return prev.map((i) =>
          getPizzaItemKey(i) === key ? { ...i, quantidade: i.quantidade + 1 } : i,
        );
      }
      const id = generatePizzaCartItemId();
      return [
        ...prev,
        {
          cartItemId: id,
          cart_key: id,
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
        },
      ];
    });
    setHudPulseKey((k) => k + 1);
    showToast(`✓ ${bebida.nome} adicionada ao pedido!`);
  };

  const handleUpdateCartQty = (itemKey: string, delta: number) => {
    updateCart((prev) =>
      prev
        .map((i) =>
          getPizzaItemKey(i) === itemKey ? { ...i, quantidade: i.quantidade + delta } : i,
        )
        .filter((i) => i.quantidade > 0),
    );
  };

  const handleRemoveCartItem = (itemKey: string) => {
    updateCart((prev) => prev.filter((i) => getPizzaItemKey(i) !== itemKey));
  };

  const handleReplaceCartItems = (nextItems: PizzaCartItem[], msg?: string) => {
    updateCart(() => nextItems);
    setHudPulseKey((k) => k + 1);
    if (msg) showToast(msg);
  };

  const handleClearCart = () => {
    updateCart(() => []);
    if (prestadorId) clearPizzaCartForStore(prestadorId);
    showToast("Carrinho esvaziado.");
  };

  const totalQty = useMemo(
    () => cartItems.reduce((acc, i) => acc + i.quantidade, 0),
    [cartItems],
  );
  const subtotalCart = useMemo(
    () => cartItems.reduce((acc, i) => acc + i.preco_unitario * i.quantidade, 0),
    [cartItems],
  );
  const liveOptimization = useMemo(
    () => optimizeHalfAndHalfPizzas(cartItems),
    [cartItems],
  );

  // Ao clicar "Ver Carrinho" no HUD: se houver economia, apresenta o modal de economia rápida antes do carrinho
  const handleProceedToCart = () => {
    if (!store || cartItems.length === 0) return;
    setCartErrorMsg(null);
    if (liveOptimization.hasSavings) {
      setOptimizationPrompt(liveOptimization);
      setOptimizerOpen(true);
      return;
    }
    setCartModalOpen(true);
  };

  const handleAcceptOptimization = () => {
    if (optimizationPrompt) {
      handleReplaceCartItems(
        optimizationPrompt.optimizedCartItems,
        `Economia aplicada: -${formatBrl(optimizationPrompt.savingsAmount)}!`,
      );
    }
    setOptimizerOpen(false);
    setCartModalOpen(true);
  };

  const handleKeepOriginalAssembly = () => {
    setOptimizerOpen(false);
    setCartModalOpen(true);
  };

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

  const handleCreateOrderFromModal = async () => {
    if (!store || cartItems.length === 0) return;
    if (!user?.uid) {
      setCartErrorMsg("Faça login para concluir seu pedido.");
      return;
    }
    if (modalidade === "entrega" && !enderecoEntrega.trim()) {
      setCartErrorMsg(
        "Confirme seu endereço de entrega (com rua exata e número) antes de finalizar.",
      );
      return;
    }

    const deliveryFee = modalidade === "entrega" ? Number(store.taxa_entrega || 0) : 0;
    const orderBaseTotal = Number((subtotalCart + deliveryFee).toFixed(2));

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

      clearPizzaCartForStore(store.user_id);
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
    <div className="min-h-dvh bg-[#09090B] text-white pb-64">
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
              <Pizza size={17} className="text-emerald-400 shrink-0" />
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
              className="h-10 px-3 rounded-xl bg-emerald-400 text-zinc-950 border-0 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shrink-0 shadow-[0_0_12px_rgba(52,211,153,0.3)]"
            >
              <ShoppingBag size={14} className="stroke-[2.5]" />
              <span>{totalQty}</span>
            </button>
          )}
        </div>

        {/* Store status & delivery chips */}
        {store && (
          <div className="max-w-xl mx-auto mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-200">
              <Clock size={11} className="text-emerald-400" />
              {store.tempo_medio_preparo_min} min
            </span>
            {store.aceita_entrega && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 font-semibold">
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
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-400/35 text-amber-200 font-semibold">
                <Sparkles size={11} className="text-amber-300" />
                ½ + ½ otimizado
              </span>
            )}
          </div>
        )}
      </div>

      {/* Sticky Search + WCAG AAA Group Tabs + Quick Chips (zero horizontal scrollbar) */}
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
                className="w-full h-11 pl-9 pr-9 rounded-xl bg-[#121215] border border-zinc-700 focus:border-emerald-400 text-xs text-white placeholder-zinc-400 outline-none"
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

            {/* Abas horizontais de Grupos — WCAG AAA + no-scrollbar + 42px touch target */}
            <div
              data-testid="pizza-group-tabs"
              className="flex gap-2 overflow-x-auto no-scrollbar scrollbar-none pb-0.5"
            >
              {groupTabs.map((tab) => {
                const active = activeGroupTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    data-testid={`pizza-group-tab-${tab.key}`}
                    onClick={() => setActiveGroupTab(tab.key)}
                    className={`min-h-[42px] py-2.5 px-4 whitespace-nowrap shrink-0 rounded-xl text-xs border transition cursor-pointer flex items-center gap-1.5 ${
                      active
                        ? tab.isPromo
                          ? "bg-amber-400 text-zinc-950 font-extrabold shadow-[0_0_16px_rgba(251,191,36,0.35)] border-amber-300"
                          : "bg-emerald-400 text-zinc-950 font-extrabold shadow-[0_0_14px_rgba(52,211,153,0.3)] border-emerald-300"
                        : tab.isPromo
                          ? "bg-amber-500/10 text-amber-200 border-amber-500/30 hover:bg-amber-500/20 font-bold"
                          : "bg-[#121215] text-zinc-200 border-zinc-700/80 hover:border-zinc-500 font-bold"
                    }`}
                  >
                    <span>{tab.label}</span>
                    {tab.isPromo && tab.minPrice !== undefined && (
                      <span
                        className={`text-[10px] font-mono font-extrabold px-1.5 py-0.5 rounded-md ${
                          active ? "bg-zinc-950/15 text-zinc-950" : "bg-amber-500/20 text-amber-200"
                        }`}
                      >
                        {formatBrl(tab.minPrice)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Chips rápidos de ingrediente + ordenação — alto contraste + no-scrollbar */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar scrollbar-none pb-0.5">
              {QUICK_CHIPS.map((chip) => {
                const active = activeChip === chip.key;
                return (
                  <button
                    key={chip.key}
                    type="button"
                    data-testid={`pizza-ing-filter-${chip.key}`}
                    onClick={() => setActiveChip(chip.key)}
                    className={`min-h-[38px] py-2 px-3.5 whitespace-nowrap shrink-0 rounded-full text-xs border cursor-pointer transition inline-flex items-center gap-1.5 ${
                      active
                        ? "bg-emerald-500 text-zinc-950 font-bold border-emerald-400"
                        : "bg-zinc-900 text-zinc-200 border-zinc-700/80 hover:border-zinc-500 font-semibold"
                    }`}
                  >
                    {active && <Check size={12} className="stroke-[3]" />}
                    <span>{chip.label}</span>
                  </button>
                );
              })}
              <span className="text-zinc-700 px-0.5 shrink-0">|</span>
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
                  className={`min-h-[38px] py-2 px-3 whitespace-nowrap shrink-0 rounded-full text-xs font-bold border cursor-pointer transition ${
                    sortMode === opt.key
                      ? "bg-zinc-100 text-zinc-950 border-zinc-100"
                      : "bg-zinc-900 text-zinc-200 border-zinc-700/80 hover:border-zinc-500"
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
          <div
            data-testid="pizza-catalog-toast"
            className="rounded-xl bg-emerald-500/15 border border-emerald-400/50 px-3.5 py-2.5 text-xs font-extrabold text-emerald-300 flex items-center gap-2"
          >
            <Check size={15} className="stroke-[3]" />
            <span>{toastMsg}</span>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 p-3.5 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}

        {loading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-2 text-zinc-400 text-xs">
            <Loader2 size={22} className="animate-spin text-emerald-400" />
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
          <div data-testid="pizza-catalog-list" className="space-y-2.5">
            {displayedItems.map((item) => {
              const isDrink = item.secao === "bebidas";
              const minPrice = getMinPriceForItem(item);
              const isPromo = item.em_promocao || isPromoGrupoCardapio(item.grupo_cardapio);
              const diet = !isDrink
                ? getPizzaDietaryBadge(item.nome, item.descricao, item.ingredientes_tags)
                : null;
              return (
                <div
                  key={item.item_id}
                  data-testid={`pizza-card-${item.item_id}`}
                  className="rounded-2xl bg-[#121215] border border-zinc-800/90 hover:border-emerald-500/40 px-3.5 py-3 flex items-center justify-between gap-3 transition"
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
                              ? "bg-amber-500/20 text-amber-200 border border-amber-400/40"
                              : "bg-zinc-900 text-zinc-300 border border-zinc-700"
                          }`}
                        >
                          {isPromo && <Flame size={10} className="text-amber-300" />}
                          {item.promo_badge || item.grupo_cardapio}
                        </span>
                      )}
                      {diet && (
                        <span className="text-[10px] font-bold text-zinc-400">
                          {diet.emoji}
                        </span>
                      )}
                    </div>
                    <div className="flex items-baseline gap-2 flex-wrap">
                      {isDrink ? (
                        <span className="text-sm font-mono font-extrabold text-emerald-400">
                          {formatBrl(item.preco_venda)}
                        </span>
                      ) : (
                        <>
                          <span className="text-xs font-mono font-extrabold text-emerald-400">
                            A partir de {formatBrl(minPrice)}
                          </span>
                          <span className="text-[11px] text-zinc-400 font-mono">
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
                      className="shrink-0 h-10 px-3.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-zinc-950 font-extrabold text-xs inline-flex items-center gap-1 border-0 cursor-pointer"
                    >
                      <Plus size={14} className="stroke-[2.5]" />
                      <span>Adicionar</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      data-testid={`pizza-select-flavor-${item.item_id}`}
                      onClick={() => openForgeForNewPizza(item)}
                      className="shrink-0 h-10 px-3.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-400 hover:text-zinc-950 border border-emerald-400/55 text-emerald-300 font-extrabold text-xs inline-flex items-center gap-1.5 cursor-pointer transition"
                    >
                      <span>Montar</span>
                      <Plus size={14} className="stroke-[2.5]" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Floating Cart HUD Persistente (z-[1600] acima da BottomNav z-[1500]) */}
      <PizzaFloatingCartHud
        cartItems={cartItems}
        subtotal={subtotalCart}
        savingsAmount={liveOptimization.hasSavings ? liveOptimization.savingsAmount : 0}
        pulseKey={hudPulseKey}
        onOpenCart={handleProceedToCart}
      />

      {/* Modal 1 — Pizza Forge Wizard Interativo (SVG Disc + Stepper + Fixed Footer) */}
      {forgeSession && store && (
        <PizzaForgeWizardModal
          key={forgeSession.instanceKey}
          isOpen
          editingCartItemId={forgeSession.editingCartItemId}
          store={store}
          initialFlavor1={forgeSession.flavor1}
          initialSize={forgeSession.size}
          initialIsHalf={forgeSession.isHalf}
          initialFlavor2Id={forgeSession.flavor2Id}
          initialBordaId={forgeSession.bordaId}
          availableSizes={availableSizes}
          halfEligibleFlavors={halfEligibleFlavors}
          activeBordas={activeBordas}
          getItemPriceForSize={getItemPriceForSize}
          onClose={() => setForgeSession(null)}
          onConfirm={handleConfirmForge}
        />
      )}

      {/* Modal 2 — Sugestão Rápida de Economia em Metades (com acesso livre à Mesa de Trocas no Carrinho) */}
      {optimizerOpen && optimizationPrompt && (
        <div
          data-testid="pizza-optimizer-modal"
          className="fixed inset-0 z-[9950] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-3xl bg-[#121215] border border-amber-400/50 shadow-2xl p-5 space-y-4 text-white">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-amber-400 text-zinc-950 flex items-center justify-center shrink-0">
                <Sparkles size={20} />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-white m-0">
                  Encontramos uma combinação mais barata!
                </h2>
                <p
                  data-testid="pizza-optimizer-savings"
                  className="text-xs font-extrabold text-emerald-400 mt-1 mb-0"
                >
                  Economize {formatBrl(optimizationPrompt.savingsAmount)} com os mesmos sabores e o mesmo tamanho.
                </p>
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-3 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-bold text-zinc-400">
                  <span>Sua montagem atual</span>
                  <span className="font-mono line-through text-zinc-500">
                    {formatBrl(optimizationPrompt.originalHalfTotal)}
                  </span>
                </div>
                {optimizationPrompt.originalPairs.map((pair, idx) => (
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

              <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/50 p-3 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-extrabold text-emerald-300">
                  <span>Combinação mais barata</span>
                  <span className="font-mono text-sm">
                    {formatBrl(optimizationPrompt.optimizedHalfTotal)}
                  </span>
                </div>
                {optimizationPrompt.optimizedPairs.map((pair, idx) => (
                  <div
                    key={`opt-${idx}`}
                    className="flex items-center justify-between text-xs text-white font-semibold"
                  >
                    <span className="truncate pr-2">
                      ½ {pair.sabor1Nome} + ½ {pair.sabor2Nome}
                    </span>
                    <span className="font-mono text-emerald-300 shrink-0">
                      {formatBrl(pair.price)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <p className="text-[11px] text-zinc-400 m-0">
              Dica: dentro do carrinho você também pode trocar qualquer metade manualmente (ex.: separar vegetariana ou doce).
            </p>

            <div className="space-y-2 pt-1">
              <button
                type="button"
                data-testid="pizza-optimizer-accept-btn"
                onClick={handleAcceptOptimization}
                className="w-full h-12 rounded-2xl bg-emerald-400 hover:bg-emerald-300 text-zinc-950 border-0 font-extrabold text-sm cursor-pointer shadow-[0_0_16px_rgba(52,211,153,0.3)]"
              >
                Trocar e economizar {formatBrl(optimizationPrompt.savingsAmount)}
              </button>
              <button
                type="button"
                data-testid="pizza-optimizer-keep-btn"
                onClick={handleKeepOriginalAssembly}
                className="w-full h-11 rounded-2xl bg-[#09090B] border border-zinc-700 text-zinc-200 hover:text-white text-xs font-bold cursor-pointer"
              >
                Manter minha montagem
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 3 — Carrinho & Mesa de Trocas Manuais ("Swap Workbench") + Checkout */}
      {store && (
        <PizzaCartCheckoutModal
          isOpen={cartModalOpen}
          store={store}
          cartItems={cartItems}
          creditCardFeePercent={creditCardFeePercent}
          modalidade={modalidade}
          enderecoEntrega={enderecoEntrega}
          observacoes={observacoes}
          selectedPayMethod={selectedPayMethod}
          gpsLoading={gpsLoading}
          submittingOrder={submittingOrder}
          cartErrorMsg={cartErrorMsg}
          onClose={() => setCartModalOpen(false)}
          onSetModalidade={setModalidade}
          onSetObservacoes={setObservacoes}
          onSetSelectedPayMethod={setSelectedPayMethod}
          onUseGps={handleUseGps}
          onOpenManualAddress={() => {
            setGpsInitialAddress(enderecoEntrega || "");
            setGpsModalOpen(true);
          }}
          onUpdateQty={handleUpdateCartQty}
          onRemoveItem={handleRemoveCartItem}
          onEditItem={handleEditCartPizza}
          onReplaceCartItems={handleReplaceCartItems}
          onClearCart={handleClearCart}
          onConfirmOrder={() => void handleCreateOrderFromModal()}
        />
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
