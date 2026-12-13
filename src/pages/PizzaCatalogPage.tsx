import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Crosshair,
  Edit3,
  Flame,
  HelpCircle,
  Info,
  Loader2,
  MapPin,
  Minus,
  Pizza,
  Plus,
  QrCode,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Store,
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
import { PizzaInstructionsModal } from "@/components/pizza/PizzaInstructionsModal";
import { usePizzaInstructionsModal } from "@/hooks/usePizzaInstructionsModal";
import { PizzaStep2AssemblyBoard } from "@/components/pizza/PizzaStep2AssemblyBoard";
import { PizzaStep3ReorderBoard } from "@/components/pizza/PizzaStep3ReorderBoard";
import {
  PizzaStep4Bordas,
  PizzaStep5Bebidas,
} from "@/components/pizza/PizzaStep4And5BordasBebidas";
import {
  clearPizzaWizardDraft,
  readPizzaWizardDraft,
  writePizzaWizardDraft,
  type PizzaBebidaOption,
  type PizzaBordaOption,
  type PizzaWizardStep,
  type SelectedFlavorEntry,
} from "@/components/pizza/PizzaWizardTypes";

type QuickChipKey =
  | "frango"
  | "calabresa"
  | "queijos"
  | "bacon"
  | "frutos_do_mar"
  | "vegetais"
  | "doces";

const QUICK_CHIPS: ReadonlyArray<{ key: QuickChipKey; label: string }> = [
  { key: "frango", label: "Frango" },
  { key: "calabresa", label: "Calabresa" },
  { key: "queijos", label: "Queijos" },
  { key: "bacon", label: "Bacon" },
  { key: "frutos_do_mar", label: "Frutos do Mar" },
  { key: "vegetais", label: "Vegetariana" },
  { key: "doces", label: "Doces" },
];

const SORT_OPTIONS: ReadonlyArray<{ key: PizzaSortMode; label: string }> = [
  { key: "alfabetica", label: "Listar: A–Z" },
  { key: "alfabetica_desc", label: "Listar: Z–A" },
  { key: "preco_asc", label: "+ Baratas" },
  { key: "preco_desc", label: "+ Caras" },
];

const WIZARD_STEPS_META: ReadonlyArray<{ key: PizzaWizardStep; shortNum: string; label: string }> = [
  { key: 1, shortNum: "1", label: "Sabores" },
  { key: 2, shortNum: "2", label: "Tamanhos" },
  { key: 3, shortNum: "3", label: "Reorganizar" },
  { key: 4, shortNum: "4", label: "Bordas" },
  { key: 5, shortNum: "5", label: "Bebidas" },
  { key: "cart", shortNum: "✓", label: "Carrinho" },
];

function inferDefaultGrupo(secao: PizzaSecaoKey, ing: PizzaIngredientePrincipalKey): string {
  if (secao === "doces") return "Doces";
  if (ing === "frutos_do_mar") return "Frutos do Mar";
  if (secao === "especiais") return "Especiais";
  return "Tradicionais";
}

function matchesQuickChip(item: ForgeVitrineItem, chip: QuickChipKey | null): boolean {
  if (!chip) return true;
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

function round2(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export default function PizzaCatalogPage() {
  const { prestadorId } = useParams<{ prestadorId: string }>();
  const navigate = useNavigate();
  const user = useCurrentUser();
  const instructionsModal = usePizzaInstructionsModal();
  const { creditCardFeePercent } = useCheckoutFeeConfig();

  const [store, setStore] = useState<PizzaStoreSummary | null>(null);
  const [allItems, setAllItems] = useState<ForgeVitrineItem[]>([]);
  const [customBordas, setCustomBordas] = useState<PizzaBordaOption[]>([]);
  const [customBebidas, setCustomBebidas] = useState<PizzaBebidaOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Estado do Wizard de 5 Steps (restaurado de localStorage por pizzaria)
  const initialDraft = useMemo(
    () => (prestadorId ? readPizzaWizardDraft(prestadorId) : null),
    [prestadorId],
  );
  const [wizardStep, setWizardStep] = useState<PizzaWizardStep>(initialDraft?.step || 1);
  const [selectedFlavors, setSelectedFlavors] = useState<SelectedFlavorEntry[]>(
    initialDraft?.selectedFlavors || [],
  );
  const [drinkQuantities, setDrinkQuantities] = useState<Record<string, number>>(
    initialDraft?.drinkQuantities || {},
  );
  const [expandedDetailId, setExpandedDetailId] = useState<string | null>(null);

  // Filtros e ordenação do Step 1
  const [search, setSearch] = useState("");
  const [activePromo, setActivePromo] = useState<string | null>(null);
  const [activeChip, setActiveChip] = useState<QuickChipKey | null>(null);
  const [sortMode, setSortMode] = useState<PizzaSortMode>("alfabetica");
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const filterMenuRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!filterMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (filterMenuRef.current && !filterMenuRef.current.contains(e.target as Node)) {
        setFilterMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [filterMenuOpen]);

  // Scroll automático para o topo em toda troca de step
  useEffect(() => {
    if (scrollContainerRef.current && typeof scrollContainerRef.current.scrollTo === "function") {
      scrollContainerRef.current.scrollTo({ top: 0, behavior: "smooth" });
    } else if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
    if (typeof window !== "undefined" && typeof window.scrollTo === "function") {
      try {
        window.scrollTo(0, 0);
      } catch {
        // jsdom fallback
      }
    }
  }, [wizardStep]);

  // Carrinho persistido em localStorage por loja
  const [cartItems, setCartItems] = useState<PizzaCartItem[]>(() => {
    if (initialDraft && initialDraft.cartItems.length > 0) return initialDraft.cartItems;
    return prestadorId ? readPizzaCartForStore(prestadorId) : [];
  });
  const [hudPulseKey, setHudPulseKey] = useState(0);

  // Quick-Forge Modal (para montagem individual rápida e compatibilidade total)
  const [forgeSession, setForgeSession] = useState<{
    instanceKey: string;
    editingCartItemId: string | null;
    flavor1: ForgeVitrineItem;
    size: PizzaTamanhoKey;
    isHalf: boolean;
    flavor2Id: string;
    bordaId: string;
  } | null>(null);

  // Modal de Otimização + Modal de Carrinho legado (quando acionado pelo Floating HUD no Step 1)
  const [optimizerOpen, setOptimizerOpen] = useState(false);
  const [optimizationPrompt, setOptimizationPrompt] =
    useState<PizzaComboOptimizationResult | null>(null);
  const [cartModalOpen, setCartModalOpen] = useState(false);

  // Checkout / Entrega / Pagamento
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
    window.setTimeout(() => setToastMsg(null), 3400);
  }, []);

  // Persiste draft do Wizard em localStorage automaticamente
  useEffect(() => {
    if (!prestadorId) return;
    writePizzaWizardDraft(prestadorId, {
      step: wizardStep,
      selectedFlavors,
      drinkQuantities,
      cartItems,
    });
  }, [prestadorId, wizardStep, selectedFlavors, drinkQuantities, cartItems]);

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

      // Carrega cardápio + bordas dedicadas + bebidas dedicadas em paralelo
      const [cfgRes, bordasRes, bebidasRes] = await Promise.all([
        supabase
          .from("prestador_pizza_cardapio_config")
          .select(
            "item_id, nome_custom, descricao_custom, preco_venda, precos_tamanhos, ativo, em_estoque, grupo_cardapio, em_promocao, promo_badge, ingredientes_tags, ordem_exibicao, foto_url",
          )
          .eq("prestador_id", prestadorId)
          .eq("ativo", true)
          .eq("em_estoque", true),
        supabase
          .from("prestador_pizza_bordas")
          .select("id, nome, descricao, preco, ordem_exibicao")
          .eq("prestador_id", prestadorId)
          .eq("ativo", true)
          .order("ordem_exibicao", { ascending: true }),
        supabase
          .from("prestador_pizza_bebidas")
          .select("id, nome, volume, categoria, preco, foto_url, ordem_exibicao")
          .eq("prestador_id", prestadorId)
          .eq("ativo", true)
          .eq("em_estoque", true)
          .order("ordem_exibicao", { ascending: true }),
      ]);

      if (cfgRes.error) throw cfgRes.error;

      if (!bordasRes.error && Array.isArray(bordasRes.data) && bordasRes.data.length > 0) {
        setCustomBordas(
          bordasRes.data.map((b: any) => ({
            id: String(b.id),
            nome: String(b.nome || ""),
            descricao: b.descricao ?? null,
            preco: Number(b.preco || 0),
            source: "custom_table",
            ordem_exibicao: Number(b.ordem_exibicao ?? 100),
          })),
        );
      } else {
        setCustomBordas([]);
      }

      if (!bebidasRes.error && Array.isArray(bebidasRes.data) && bebidasRes.data.length > 0) {
        setCustomBebidas(
          bebidasRes.data.map((d: any) => ({
            id: String(d.id),
            nome: String(d.nome || ""),
            volume: d.volume ?? null,
            categoria: d.categoria ?? null,
            preco: Number(d.preco || 0),
            foto_url: d.foto_url ?? null,
            source: "custom_table",
            ordem_exibicao: Number(d.ordem_exibicao ?? 100),
          })),
        );
      } else {
        setCustomBebidas([]);
      }

      const activeConfigs = Array.isArray(cfgRes.data) ? cfgRes.data : [];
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
  const catalogBordas = useMemo(
    () =>
      allItems
        .filter((i) => i.secao === "bordas")
        .sort((a, b) => a.preco_venda - b.preco_venda || a.nome.localeCompare(b.nome, "pt-BR")),
    [allItems],
  );
  const catalogBebidas = useMemo(
    () => allItems.filter((i) => i.secao === "bebidas"),
    [allItems],
  );

  // Bordas efetivas (prioriza tabela dedicada prestador_pizza_bordas, com fallback para catálogo)
  const effectiveBordas = useMemo<PizzaBordaOption[]>(() => {
    if (customBordas.length > 0) return customBordas;
    const fromCatalog: PizzaBordaOption[] = catalogBordas.map((b, idx) => ({
      id: b.item_id,
      nome: b.nome,
      descricao: b.descricao,
      preco: b.preco_venda,
      source: "catalog",
      ordem_exibicao: (idx + 1) * 10,
    }));
    const hasFree = fromCatalog.some((b) => b.preco <= 0);
    return hasFree
      ? fromCatalog
      : [
          {
            id: "sem-borda",
            nome: "Tradicional / Sem borda",
            descricao: "Massa tradicional sem recheio extra",
            preco: 0,
            source: "custom_table",
            ordem_exibicao: 0,
          },
          ...fromCatalog,
        ];
  }, [customBordas, catalogBordas]);

  // Bebidas efetivas (prioriza tabela dedicada prestador_pizza_bebidas, com fallback para catálogo)
  const effectiveBebidas = useMemo<PizzaBebidaOption[]>(() => {
    if (customBebidas.length > 0) return customBebidas;
    return catalogBebidas.map((d, idx) => ({
      id: d.item_id,
      nome: d.nome,
      volume: null,
      categoria: "Bebidas",
      preco: d.preco_venda,
      foto_url: d.foto_url,
      source: "catalog",
      ordem_exibicao: (idx + 1) * 10,
    }));
  }, [customBebidas, catalogBebidas]);

  // Exatamente até 2 promoções fixas (Promoção 1 e Promoção 2) com preço Grande
  const promoCards = useMemo(() => {
    const counts = new Map<string, { count: number; minGrande: number }>();
    for (const item of pizzaFlavors) {
      const g = (item.grupo_cardapio || "").trim();
      if (g !== "Promoção 1" && g !== "Promoção 2") continue;
      const cur = counts.get(g) || { count: 0, minGrande: Infinity };
      cur.count += 1;
      cur.minGrande = Math.min(cur.minGrande, item.preco_venda);
      counts.set(g, cur);
    }

    const promos: Array<{ key: "Promoção 1" | "Promoção 2"; label: string; minPrice: number; count: number }> = [];
    for (const key of ["Promoção 1", "Promoção 2"] as const) {
      const info = counts.get(key);
      if (info && info.count > 0 && Number.isFinite(info.minGrande)) {
        promos.push({
          key,
          label: `🔥 ${key}`,
          minPrice: info.minGrande,
          count: info.count,
        });
      }
    }
    return promos;
  }, [pizzaFlavors]);

  const availableSizes = useMemo(() => {
    const list = store?.tamanhos_ativos || ["broto", "media", "grande", "familia"];
    return PIZZA_TAMANHOS.filter((t) => list.includes(t.key));
  }, [store]);

  const defaultSizeKey: PizzaTamanhoKey = useMemo(
    () =>
      availableSizes.some((s) => s.key === "grande")
        ? "grande"
        : availableSizes[0]?.key || "grande",
    [availableSizes],
  );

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
      const prices = availableSizes.map((s) => getItemPriceForSize(item, s.key)).filter((p) => p > 0);
      return prices.length > 0 ? Math.min(...prices) : item.preco_venda;
    },
    [availableSizes, getItemPriceForSize],
  );

  const displayedFlavors = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = pizzaFlavors.filter((item) => {
      if (activePromo && item.grupo_cardapio !== activePromo) return false;
      if (!matchesQuickChip(item, activeChip)) return false;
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
      } else if (sortMode === "alfabetica_desc") {
        return b.nome.localeCompare(a.nome, "pt-BR", { sensitivity: "base" });
      }
      return a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" });
    });
  }, [pizzaFlavors, activePromo, activeChip, search, sortMode]);

  // Separa pizzas e bebidas no estado
  const wizardPizzas = useMemo(
    () => cartItems.filter((i) => i.tipo_item === "pizza"),
    [cartItems],
  );

  const selectedDrinksList = useMemo(() => {
    const list: Array<{ drink: PizzaBebidaOption; qty: number }> = [];
    for (const d of effectiveBebidas) {
      const q = Math.max(0, Number(drinkQuantities[d.id] || 0));
      if (q > 0) list.push({ drink: d, qty: q });
    }
    return list;
  }, [effectiveBebidas, drinkQuantities]);

  const pizzasSubtotal = useMemo(
    () => round2(wizardPizzas.reduce((acc, p) => acc + p.preco_unitario * p.quantidade, 0)),
    [wizardPizzas],
  );
  const drinksSubtotal = useMemo(
    () => round2(selectedDrinksList.reduce((acc, d) => acc + d.drink.preco * d.qty, 0)),
    [selectedDrinksList],
  );
  const legacyCartDrinksSubtotal = useMemo(
    () =>
      round2(
        cartItems
          .filter((i) => i.tipo_item === "bebida")
          .reduce((acc, b) => acc + b.preco_unitario * b.quantidade, 0),
      ),
    [cartItems],
  );
  const effectiveSubtotal = round2(
    pizzasSubtotal + (selectedDrinksList.length > 0 ? drinksSubtotal : legacyCartDrinksSubtotal),
  );

  const trayCountByFlavor = useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of selectedFlavors) {
      map.set(entry.item_id, (map.get(entry.item_id) || 0) + 1);
    }
    return map;
  }, [selectedFlavors]);

  // Step 1: Adicionar / remover sabor na bandeja
  const handleAddFlavorToTray = (flavor: ForgeVitrineItem) => {
    setSelectedFlavors((prev) => [
      ...prev,
      { entryId: generatePizzaCartItemId(), item_id: flavor.item_id, nome: flavor.nome },
    ]);
  };

  const handleDecrementFlavorFromTray = (flavorId: string) => {
    setSelectedFlavors((prev) => {
      const lastIdx = [...prev].reverse().findIndex((e) => e.item_id === flavorId);
      if (lastIdx < 0) return prev;
      const realIdx = prev.length - 1 - lastIdx;
      return prev.filter((_, idx) => idx !== realIdx);
    });
  };

  const handleRemoveTrayEntry = (entryId: string) => {
    setSelectedFlavors((prev) => prev.filter((e) => e.entryId !== entryId));
  };

  // Avançar Step 1 -> Step 2 (converte sabores novos da bandeja em pizzas preservando existentes!)
  const handleAdvanceFromStep1 = () => {
    if (selectedFlavors.length === 0 && wizardPizzas.length === 0) return;

    if (selectedFlavors.length > 0) {
      const newPizzas: PizzaCartItem[] = [];
      for (const entry of selectedFlavors) {
        const flavor = pizzaFlavors.find((f) => f.item_id === entry.item_id);
        if (!flavor) continue;
        const price = getItemPriceForSize(flavor, defaultSizeKey);
        const id = generatePizzaCartItemId();
        newPizzas.push({
          cartItemId: id,
          cart_key: id,
          tipo_item: "pizza",
          tamanho: defaultSizeKey,
          is_meio_a_meio: false,
          sabor_1_id: flavor.item_id,
          sabor_1_nome: flavor.nome,
          sabor_1_preco: price,
          sabor_2_id: null,
          sabor_2_nome: null,
          sabor_2_preco: null,
          winning_half: null,
          borda_id: null,
          borda_nome: null,
          borda_preco: 0,
          quantidade: 1,
          preco_unitario: price,
        });
      }
      updateCart((prev) => [...prev, ...newPizzas]);
      setSelectedFlavors([]);
    }
    setWizardStep(2);
  };

  // Step 2: Operações de tamanho e Inteira <-> Meia-a-Meia
  const handleStep2ChangeSize = (pizzaKey: string, nextSize: PizzaTamanhoKey) => {
    updateCart((prev) =>
      prev.map((it) => {
        if (getPizzaItemKey(it) !== pizzaKey) return it;
        const f1 = pizzaFlavors.find((f) => f.item_id === it.sabor_1_id);
        const f2 = it.sabor_2_id ? pizzaFlavors.find((f) => f.item_id === it.sabor_2_id) : null;
        const p1 = f1 ? getItemPriceForSize(f1, nextSize) : it.sabor_1_preco;
        const p2 = it.is_meio_a_meio && f2 ? getItemPriceForSize(f2, nextSize) : null;
        const basePrice = p2 !== null ? Math.max(p1, p2) : p1;
        return {
          ...it,
          tamanho: nextSize,
          sabor_1_preco: p1,
          sabor_2_preco: p2,
          winning_half:
            p2 === null ? null : p1 > p2 ? 1 : p2 > p1 ? 2 : "equal",
          preco_unitario: round2(basePrice + (it.borda_preco || 0)),
        };
      }),
    );
  };

  const handleStep2PairTwoWholes = (key1: string, key2: string) => {
    updateCart((prev) => {
      const p1 = prev.find((i) => getPizzaItemKey(i) === key1);
      const p2 = prev.find((i) => getPizzaItemKey(i) === key2);
      if (!p1 || !p2) return prev;
      const targetSize = p1.tamanho || defaultSizeKey;
      const f1 = pizzaFlavors.find((f) => f.item_id === p1.sabor_1_id);
      const f2 = pizzaFlavors.find((f) => f.item_id === p2.sabor_1_id);
      const pr1 = f1 ? getItemPriceForSize(f1, targetSize) : p1.sabor_1_preco;
      const pr2 = f2 ? getItemPriceForSize(f2, targetSize) : p2.sabor_1_preco;
      const id = generatePizzaCartItemId();
      const combined: PizzaCartItem = {
        cartItemId: id,
        cart_key: id,
        tipo_item: "pizza",
        tamanho: targetSize,
        is_meio_a_meio: true,
        sabor_1_id: p1.sabor_1_id,
        sabor_1_nome: p1.sabor_1_nome,
        sabor_1_preco: pr1,
        sabor_2_id: p2.sabor_1_id,
        sabor_2_nome: p2.sabor_1_nome,
        sabor_2_preco: pr2,
        winning_half: pr1 > pr2 ? 1 : pr2 > pr1 ? 2 : "equal",
        borda_id: p1.borda_id,
        borda_nome: p1.borda_nome,
        borda_preco: p1.borda_preco,
        quantidade: 1,
        preco_unitario: round2(Math.max(pr1, pr2) + (p1.borda_preco || 0)),
      };
      return prev
        .filter((i) => getPizzaItemKey(i) !== key1 && getPizzaItemKey(i) !== key2)
        .concat(combined);
    });
    showToast("✓ Sabores combinados em 1 pizza Meia-a-Meia!");
  };

  const handleStep2PairAllWholes = () => {
    updateCart((prev) => {
      const nonWholes = prev.filter((i) => i.tipo_item !== "pizza" || i.is_meio_a_meio);
      const wholes = prev.filter((i) => i.tipo_item === "pizza" && !i.is_meio_a_meio);
      const paired: PizzaCartItem[] = [];
      for (let i = 0; i < wholes.length; i += 2) {
        const a = wholes[i];
        const b = wholes[i + 1];
        if (!b) {
          paired.push(a);
          break;
        }
        const sz = a.tamanho || defaultSizeKey;
        const f1 = pizzaFlavors.find((f) => f.item_id === a.sabor_1_id);
        const f2 = pizzaFlavors.find((f) => f.item_id === b.sabor_1_id);
        const pr1 = f1 ? getItemPriceForSize(f1, sz) : a.sabor_1_preco;
        const pr2 = f2 ? getItemPriceForSize(f2, sz) : b.sabor_1_preco;
        const id = generatePizzaCartItemId();
        paired.push({
          cartItemId: id,
          cart_key: id,
          tipo_item: "pizza",
          tamanho: sz,
          is_meio_a_meio: true,
          sabor_1_id: a.sabor_1_id,
          sabor_1_nome: a.sabor_1_nome,
          sabor_1_preco: pr1,
          sabor_2_id: b.sabor_1_id,
          sabor_2_nome: b.sabor_1_nome,
          sabor_2_preco: pr2,
          winning_half: pr1 > pr2 ? 1 : pr2 > pr1 ? 2 : "equal",
          borda_id: a.borda_id,
          borda_nome: a.borda_nome,
          borda_preco: a.borda_preco,
          quantidade: 1,
          preco_unitario: round2(Math.max(pr1, pr2) + (a.borda_preco || 0)),
        });
      }
      return [...nonWholes, ...paired];
    });
    showToast("✓ Pares combinados em pizzas Meia-a-Meia!");
  };

  const handleStep2ConvertWholeWithFlavor = (pizzaKey: string, flavor2: ForgeVitrineItem) => {
    updateCart((prev) =>
      prev.map((it) => {
        if (getPizzaItemKey(it) !== pizzaKey) return it;
        const sz = it.tamanho || defaultSizeKey;
        const pr1 = it.sabor_1_preco;
        const pr2 = getItemPriceForSize(flavor2, sz);
        return {
          ...it,
          is_meio_a_meio: true,
          sabor_2_id: flavor2.item_id,
          sabor_2_nome: flavor2.nome,
          sabor_2_preco: pr2,
          winning_half: pr1 > pr2 ? 1 : pr2 > pr1 ? 2 : "equal",
          preco_unitario: round2(Math.max(pr1, pr2) + (it.borda_preco || 0)),
        };
      }),
    );
  };

  const handleStep2SplitHalf = (pizzaKey: string) => {
    updateCart((prev) => {
      const target = prev.find((i) => getPizzaItemKey(i) === pizzaKey);
      if (!target || !target.is_meio_a_meio || !target.sabor_2_id || !target.sabor_2_nome) {
        return prev;
      }
      const id1 = generatePizzaCartItemId();
      const id2 = generatePizzaCartItemId();
      const w1: PizzaCartItem = {
        ...target,
        cartItemId: id1,
        cart_key: id1,
        is_meio_a_meio: false,
        sabor_2_id: null,
        sabor_2_nome: null,
        sabor_2_preco: null,
        winning_half: null,
        preco_unitario: round2(target.sabor_1_preco + (target.borda_preco || 0)),
      };
      const w2: PizzaCartItem = {
        ...target,
        cartItemId: id2,
        cart_key: id2,
        is_meio_a_meio: false,
        sabor_1_id: target.sabor_2_id,
        sabor_1_nome: target.sabor_2_nome,
        sabor_1_preco: Number(target.sabor_2_preco || 0),
        sabor_2_id: null,
        sabor_2_nome: null,
        sabor_2_preco: null,
        winning_half: null,
        preco_unitario: round2(Number(target.sabor_2_preco || 0) + (target.borda_preco || 0)),
      };
      const idx = prev.findIndex((i) => getPizzaItemKey(i) === pizzaKey);
      return [...prev.slice(0, idx), w1, w2, ...prev.slice(idx + 1)];
    });
  };

  // Step 3: Substituir pizzas reorganizadas
  const handleStep3ReplacePizzas = (nextPizzas: PizzaCartItem[], msg?: string) => {
    updateCart((prev) => {
      const nonPizzas = prev.filter((i) => i.tipo_item !== "pizza");
      return [...nextPizzas, ...nonPizzas];
    });
    if (msg) showToast(msg);
  };

  // Step 4: Selecionar borda por pizza ou em todas
  const handleStep4SelectBorda = (pizzaKey: string, borda: PizzaBordaOption | null) => {
    updateCart((prev) =>
      prev.map((it) => {
        if (getPizzaItemKey(it) !== pizzaKey) return it;
        const basePizza = it.is_meio_a_meio
          ? Math.max(it.sabor_1_preco, Number(it.sabor_2_preco || 0))
          : it.sabor_1_preco;
        const bordaPreco = borda ? Number(borda.preco || 0) : 0;
        return {
          ...it,
          borda_id: borda ? borda.id : null,
          borda_nome: borda ? borda.nome : null,
          borda_preco: bordaPreco,
          preco_unitario: round2(basePizza + bordaPreco),
        };
      }),
    );
  };

  const handleStep4ApplyBordaToAll = (borda: PizzaBordaOption | null) => {
    updateCart((prev) =>
      prev.map((it) => {
        if (it.tipo_item !== "pizza") return it;
        const basePizza = it.is_meio_a_meio
          ? Math.max(it.sabor_1_preco, Number(it.sabor_2_preco || 0))
          : it.sabor_1_preco;
        const bordaPreco = borda ? Number(borda.preco || 0) : 0;
        return {
          ...it,
          borda_id: borda ? borda.id : null,
          borda_nome: borda ? borda.nome : null,
          borda_preco: bordaPreco,
          preco_unitario: round2(basePizza + bordaPreco),
        };
      }),
    );
    showToast(
      borda
        ? `✓ Borda ${borda.nome} aplicada em todas as pizzas!`
        : "✓ Todas as pizzas ajustadas para Tradicional (sem borda).",
    );
  };

  // Step 5: Quantidade de bebidas
  const handleStep5ChangeDrinkQty = (drinkId: string, delta: number) => {
    setDrinkQuantities((prev) => {
      const nextQty = Math.max(0, Number(prev[drinkId] || 0) + delta);
      return { ...prev, [drinkId]: nextQty };
    });
  };

  // Quick-Forge Modal handlers (preserva compatibilidade 100%)
  const openForgeForNewPizza = (flavor: ForgeVitrineItem) => {
    setForgeSession({
      instanceKey: generatePizzaCartItemId(),
      editingCartItemId: null,
      flavor1: flavor,
      size: defaultSizeKey,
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
      size: item.tamanho || defaultSizeKey,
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

    let nextCount = 0;
    updateCart((prev) => {
      const next = payload.editingCartItemId
        ? prev.map((it) =>
            getPizzaItemKey(it) === payload.editingCartItemId
              ? { ...forgedPizza, quantidade: it.quantidade }
              : it,
          )
        : [...prev, forgedPizza];
      nextCount = next
        .filter((x) => x.tipo_item === "pizza")
        .reduce((acc, x) => acc + x.quantidade, 0);
      return next;
    });

    setForgeSession(null);
    setHudPulseKey((k) => k + 1);
    showToast(
      payload.editingCartItemId
        ? "✓ Pizza atualizada no seu pedido!"
        : `✓ Pizza adicionada! Agora você tem ${nextCount} ${
            nextCount === 1 ? "pizza" : "pizzas"
          } no pedido.`,
    );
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
    setSelectedFlavors([]);
    setDrinkQuantities({});
    if (prestadorId) {
      clearPizzaCartForStore(prestadorId);
      clearPizzaWizardDraft(prestadorId);
    }
    setWizardStep(1);
    showToast("Pedido limpo.");
  };

  const liveOptimization = useMemo(() => optimizeHalfAndHalfPizzas(cartItems), [cartItems]);

  const handleProceedToCartModal = () => {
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

  // GPS + Modal Rua Exata / ViaCEP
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

  // Submissão final do pedido (suporta tanto Step Final "cart" quanto Modal de Carrinho)
  const handleCreateOrder = async () => {
    if (!store) return;
    const hasAnything =
      wizardPizzas.length > 0 ||
      selectedDrinksList.length > 0 ||
      cartItems.length > 0;
    if (!hasAnything) return;

    if (!user?.uid) {
      setCartErrorMsg("Faça login para concluir seu pedido.");
      return;
    }
    if (modalidade === "entrega" && !enderecoEntrega.trim()) {
      setCartErrorMsg(
        "Confirme seu endereço de entrega (com rua exata e número) antes de concluir.",
      );
      return;
    }

    const deliveryFee = modalidade === "entrega" ? Number(store.taxa_entrega || 0) : 0;
    const orderSubtotal = effectiveSubtotal;
    const orderBaseTotal = round2(orderSubtotal + deliveryFee);

    setSubmittingOrder(true);
    setCartErrorMsg(null);
    let createdOrderId: string | null = null;
    try {
      const bordaMap = new Map(effectiveBordas.map((b) => [b.id, b]));
      const itensDetalhados = {
        pizzas: wizardPizzas.map((p) => ({
          tamanho: p.tamanho,
          is_meio_a_meio: p.is_meio_a_meio,
          sabor_1_nome: p.sabor_1_nome,
          sabor_2_nome: p.sabor_2_nome,
          borda_nome: p.borda_nome,
          borda_preco: p.borda_preco,
          quantidade: p.quantidade,
          preco_unitario: p.preco_unitario,
        })),
        bebidas: selectedDrinksList.map(({ drink, qty }) => ({
          id: drink.id,
          nome: drink.nome,
          volume: drink.volume,
          preco_unitario: drink.preco,
          quantidade: qty,
          subtotal: round2(drink.preco * qty),
        })),
      };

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
          subtotal: orderSubtotal,
          taxa_entrega: round2(deliveryFee),
          total: orderBaseTotal,
          status: "pending",
          payment_status: "pending",
          payment_method: selectedPayMethod,
          itens_detalhados: itensDetalhados,
        })
        .select("id")
        .single();

      if (orderErr || !orderData?.id) {
        throw orderErr || new Error("Não foi possível criar o pedido.");
      }

      createdOrderId = String(orderData.id);

      const pizzaItemRows = wizardPizzas.map((it) => {
        const matchedBorda = it.borda_id ? bordaMap.get(it.borda_id) : null;
        const isCatalogBorda = matchedBorda?.source === "catalog";
        const isCustomBorda = matchedBorda?.source === "custom_table";
        return {
          pedido_id: createdOrderId,
          tipo_item: "pizza" as const,
          tamanho: it.tamanho,
          is_meio_a_meio: it.is_meio_a_meio,
          sabor_1_id: it.sabor_1_id,
          sabor_1_nome: it.sabor_1_nome,
          sabor_1_preco: it.sabor_1_preco,
          sabor_2_id: it.sabor_2_id,
          sabor_2_nome: it.sabor_2_nome,
          sabor_2_preco: it.sabor_2_preco,
          borda_id: isCatalogBorda ? it.borda_id : null,
          borda_custom_id: isCustomBorda ? it.borda_id : null,
          borda_nome: it.borda_nome,
          borda_preco: it.borda_preco,
          quantidade: it.quantidade,
          preco_unitario: it.preco_unitario,
          subtotal: round2(it.preco_unitario * it.quantidade),
        };
      });

      const drinkItemRows =
        selectedDrinksList.length > 0
          ? selectedDrinksList.map(({ drink, qty }) => ({
              pedido_id: createdOrderId,
              tipo_item: "bebida" as const,
              tamanho: null,
              is_meio_a_meio: false,
              sabor_1_id: drink.source === "catalog" ? drink.id : null,
              bebida_id: drink.source === "custom_table" ? drink.id : null,
              sabor_1_nome: drink.nome,
              sabor_1_preco: drink.preco,
              sabor_2_id: null,
              sabor_2_nome: null,
              sabor_2_preco: null,
              borda_id: null,
              borda_custom_id: null,
              borda_nome: null,
              borda_preco: 0,
              quantidade: qty,
              preco_unitario: drink.preco,
              subtotal: round2(drink.preco * qty),
            }))
          : cartItems
              .filter((i) => i.tipo_item === "bebida")
              .map((it) => ({
                pedido_id: createdOrderId,
                tipo_item: "bebida" as const,
                tamanho: null,
                is_meio_a_meio: false,
                sabor_1_id: it.sabor_1_id,
                bebida_id: null,
                sabor_1_nome: it.sabor_1_nome,
                sabor_1_preco: it.sabor_1_preco,
                sabor_2_id: null,
                sabor_2_nome: null,
                sabor_2_preco: null,
                borda_id: null,
                borda_custom_id: null,
                borda_nome: null,
                borda_preco: 0,
                quantidade: it.quantidade,
                preco_unitario: it.preco_unitario,
                subtotal: round2(it.preco_unitario * it.quantidade),
              }));

      const allPayload = [...pizzaItemRows, ...drinkItemRows];
      if (allPayload.length > 0) {
        const { error: itemsErr } = await supabase.from("pizza_pedido_itens").insert(allPayload);
        if (itemsErr) {
          await supabase
            .from("pizza_pedidos")
            .update({ status: "cancelled", updated_at: new Date().toISOString() })
            .eq("id", createdOrderId);
          throw itemsErr;
        }
      }

      clearPizzaCartForStore(store.user_id);
      clearPizzaWizardDraft(store.user_id);
      setCartItems([]);
      setSelectedFlavors([]);
      setDrinkQuantities({});
      setCartModalOpen(false);
      navigate(`/app/pizzas/pedido/${createdOrderId}?pay=${selectedPayMethod}`);
    } catch (err: any) {
      setCartErrorMsg(err?.message || "Erro ao registrar pedido. Tente novamente.");
    } finally {
      setSubmittingOrder(false);
    }
  };

  const deliveryFee = modalidade === "entrega" && store ? Number(store.taxa_entrega || 0) : 0;
  const orderBaseTotal = round2(effectiveSubtotal + deliveryFee);
  const cardCheckoutBreakdown = useMemo(
    () => calculateCheckoutBreakdown(orderBaseTotal, "card", creditCardFeePercent),
    [orderBaseTotal, creditCardFeePercent],
  );

  const canJumpToStep = (target: PizzaWizardStep): boolean => {
    if (target === 1) return true;
    const hasPizzasOrTray = wizardPizzas.length > 0 || selectedFlavors.length > 0;
    if (target === 2) return hasPizzasOrTray;
    return wizardPizzas.length > 0;
  };

  const handleClickStepTab = (target: PizzaWizardStep) => {
    if (!canJumpToStep(target)) return;
    if (wizardStep === 1 && target === 2 && selectedFlavors.length > 0) {
      handleAdvanceFromStep1();
      return;
    }
    setWizardStep(target);
  };

  const totalSelectedInStep1 = selectedFlavors.length + wizardPizzas.length;
  const activeSortLabel =
    SORT_OPTIONS.find((opt) => opt.key === sortMode)?.label || "Listar: A–Z";
  const hasCustomSort = sortMode !== "alfabetica";

  return (
    <div
      data-testid="pizza-wizard-viewport"
      className="h-[calc(100dvh-64px)] flex flex-col overflow-hidden bg-[#09090B] text-white"
    >
      {/* ===================================================================== */}
      {/* BLOCO 1 (shrink-0): CABEÇALHO + STEPPER + BARRA FIXA DO STEP 1        */}
      {/* ===================================================================== */}
      <div
        data-testid="pizza-5step-header"
        className="shrink-0 z-40 bg-[#09090B]/95 backdrop-blur-md border-b border-zinc-800/90"
      >
        <div className="max-w-xl mx-auto px-4 pt-3.5 pb-3 space-y-2.5">
          <div className="flex items-center gap-3">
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
                <p
                  data-testid="pizza-store-header-subline"
                  className="text-[11px] text-zinc-400 m-0 truncate"
                >
                  {formatPizzaStoreAddress(store)} · ~{store.tempo_medio_preparo_min} min
                  {store.aceita_entrega
                    ? ` · Frete ${store.taxa_entrega > 0 ? formatBrl(store.taxa_entrega) : "Grátis"}`
                    : " · Somente Retirada"}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                data-testid="pizza-instructions-btn"
                onClick={instructionsModal.openModal}
                className="h-9 px-2.5 sm:px-3 rounded-xl border border-amber-400/50 bg-amber-400/10 text-amber-300 hover:bg-amber-400/20 text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer transition shrink-0"
              >
                <HelpCircle size={14} />
                <span>Instruções</span>
              </button>
              {effectiveSubtotal > 0 && (
                <div className="text-right shrink-0">
                  <span className="block text-[9px] uppercase tracking-wider font-bold text-zinc-400">
                    Parcial
                  </span>
                  <span
                    data-testid="wizard-header-subtotal"
                    className="font-mono text-sm font-black text-emerald-400"
                  >
                    {formatBrl(effectiveSubtotal)}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Barra Horizontal de 5 Steps Game + Carrinho */}
          <div
            data-testid="pizza-5step-stepper"
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar scrollbar-none pb-0.5"
          >
            {WIZARD_STEPS_META.map((st) => {
              const active = wizardStep === st.key;
              const clickable = canJumpToStep(st.key);
              return (
                <button
                  key={String(st.key)}
                  type="button"
                  disabled={!clickable}
                  data-testid={`wizard-step-tab-${st.key}`}
                  onClick={() => handleClickStepTab(st.key)}
                  className={`shrink-0 whitespace-nowrap px-3 py-1.5 rounded-full text-[11px] font-extrabold border transition flex items-center gap-1.5 ${
                    active
                      ? st.key === "cart"
                        ? "bg-amber-400 text-zinc-950 border-amber-300 shadow-[0_0_12px_rgba(251,191,36,0.35)]"
                        : "bg-emerald-400 text-zinc-950 border-emerald-300 shadow-[0_0_12px_rgba(52,211,153,0.3)]"
                      : clickable
                        ? "bg-[#121215] text-zinc-200 border-zinc-700 hover:border-emerald-400/60 cursor-pointer"
                        : "bg-zinc-950 text-zinc-600 border-zinc-800/70 cursor-not-allowed"
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full text-[10px] font-black inline-flex items-center justify-center ${
                      active ? "bg-zinc-950/20 text-zinc-950" : "bg-zinc-800 text-zinc-400"
                    }`}
                  >
                    {st.shortNum}
                  </span>
                  <span>{st.label}</span>
                </button>
              );
            })}
          </div>

          {/* BARRA FIXA DE 3 LINHAS DO STEP 1 (Busca+Filtro | 7 Chips Liga/Desliga | 2 Promoções grid-cols-2) */}
          {!loading && store && wizardStep === 1 && (
            <div data-testid="pizza-step1-fixed-filters" className="space-y-2 pt-0.5">
              {/* Linha 1: Busca com foco chamativo + Botão Ordenar dedicado com popover de 4 ordenações */}
              <div className="flex items-center gap-2">
                <div
                  data-testid="pizza-search-wrapper"
                  className={`relative flex-1 min-w-0 flex items-center rounded-xl border transition-all duration-150 bg-[#121215] focus-within:border-amber-400 focus-within:ring-2 focus-within:ring-amber-400/40 focus-within:bg-zinc-900/95 focus-within:shadow-[0_0_18px_rgba(251,191,36,0.22)] ${
                    search.trim().length > 0
                      ? "border-amber-400/80 bg-zinc-900/95 shadow-[0_0_14px_rgba(251,191,36,0.18)]"
                      : "border-zinc-700"
                  }`}
                >
                  <Search
                    size={15}
                    className={`ml-3 shrink-0 pointer-events-none ${
                      search.trim().length > 0 ? "text-amber-300" : "text-zinc-400"
                    }`}
                  />
                  <input
                    type="text"
                    data-testid="pizza-search-input"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Buscar sabor ou ingrediente..."
                    className="w-full h-10 pl-2 pr-2 bg-transparent border-0 text-xs text-white placeholder-zinc-400 outline-none"
                  />
                  {search.trim().length > 0 && (
                    <button
                      type="button"
                      data-testid="pizza-search-clear-btn"
                      aria-label="Limpar busca"
                      onClick={() => setSearch("")}
                      className="mr-1.5 px-2 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 text-amber-300 text-[11px] font-bold border-0 cursor-pointer inline-flex items-center gap-1 shrink-0"
                    >
                      <span>Limpar</span>
                      <X size={12} />
                    </button>
                  )}
                </div>

                <div ref={filterMenuRef} className="relative shrink-0">
                  <button
                    type="button"
                    data-testid="pizza-filter-menu-btn"
                    aria-expanded={filterMenuOpen}
                    aria-haspopup="menu"
                    onClick={() => setFilterMenuOpen((prev) => !prev)}
                    className={`h-10 px-3.5 rounded-xl border text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition ${
                      hasCustomSort || filterMenuOpen
                        ? "bg-amber-400 text-zinc-950 border-amber-300 shadow-[0_0_12px_rgba(251,191,36,0.3)]"
                        : "bg-[#121215] text-zinc-100 border-zinc-700 hover:border-zinc-500"
                    }`}
                  >
                    <SlidersHorizontal size={14} />
                    <span>Ordenar</span>
                    {hasCustomSort && (
                      <span
                        data-testid="pizza-filter-active-dot"
                        className="w-1.5 h-1.5 rounded-full bg-zinc-950"
                      />
                    )}
                  </button>

                  {filterMenuOpen && (
                    <div
                      role="menu"
                      data-testid="pizza-filter-popover"
                      className="absolute right-0 mt-1.5 w-48 rounded-2xl bg-[#121215] border border-zinc-700 shadow-2xl p-1.5 z-50 space-y-1"
                    >
                      <p className="text-[10px] uppercase tracking-wider font-extrabold text-zinc-400 px-2.5 pt-1 pb-0.5 m-0">
                        Ordenar cardápio
                      </p>
                      {SORT_OPTIONS.map((opt) => {
                        const selected = sortMode === opt.key;
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            role="menuitemradio"
                            aria-checked={selected}
                            data-testid={`pizza-sort-${opt.key}`}
                            onClick={() => {
                              setSortMode(opt.key);
                              setFilterMenuOpen(false);
                            }}
                            className={`w-full px-2.5 py-2 rounded-xl text-left text-xs font-bold flex items-center justify-between gap-2 border-0 cursor-pointer transition ${
                              selected
                                ? "bg-amber-400 text-zinc-950 font-extrabold"
                                : "bg-transparent text-zinc-200 hover:bg-zinc-800"
                            }`}
                          >
                            <span>{opt.label}</span>
                            {selected && <Check size={13} className="stroke-[3]" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Linha 2: 7 Chips de Sabores (SEM "Todos", toggle Liga/Desliga + Resgate automático da busca) */}
              <div
                data-testid="pizza-flavor-chips-row"
                className="flex items-center gap-1.5 overflow-x-auto no-scrollbar scrollbar-none pb-0.5"
              >
                {QUICK_CHIPS.map((chip) => {
                  const active = activeChip === chip.key;
                  return (
                    <button
                      key={chip.key}
                      type="button"
                      aria-pressed={active}
                      data-testid={`pizza-ing-filter-${chip.key}`}
                      onClick={() => {
                        const prevSearch = search.trim();
                        if (prevSearch.length > 0) {
                          setSearch("");
                          showToast(`Busca "${prevSearch}" limpa para mostrar ${chip.label}`);
                        }
                        setActiveChip((prev) => (prev === chip.key ? null : chip.key));
                      }}
                      className={`min-h-[36px] py-1.5 px-3 whitespace-nowrap shrink-0 rounded-full text-xs border cursor-pointer transition inline-flex items-center gap-1.5 ${
                        active
                          ? "bg-emerald-400 text-zinc-950 font-extrabold border-emerald-300 shadow-[0_0_12px_rgba(52,211,153,0.3)]"
                          : "bg-zinc-900 text-zinc-200 border-zinc-700/80 hover:border-zinc-500 font-semibold"
                      }`}
                    >
                      {active && <Check size={12} className="stroke-[3]" />}
                      <span>{chip.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Linha 3: Somente 2 Promoções Liga/Desliga ABAIXO dos Chips (grid-cols-2, 100% na tela) */}
              {promoCards.length > 0 && (
                <div
                  data-testid="pizza-promo-grid"
                  className={`grid gap-2 ${
                    promoCards.length >= 2 ? "grid-cols-2" : "grid-cols-1"
                  }`}
                >
                  {promoCards.map((promo) => {
                    const active = activePromo === promo.key;
                    return (
                      <button
                        key={promo.key}
                        type="button"
                        aria-pressed={active}
                        data-testid={`pizza-group-tab-${promo.key}`}
                        onClick={() => {
                          const prevSearch = search.trim();
                          if (prevSearch.length > 0) {
                            setSearch("");
                            showToast(`Busca "${prevSearch}" limpa para mostrar ${promo.key}`);
                          }
                          setActivePromo((prev) => (prev === promo.key ? null : promo.key));
                        }}
                        className={`min-h-[40px] py-2 px-3 rounded-xl text-xs border transition cursor-pointer flex items-center justify-between gap-1.5 ${
                          active
                            ? "bg-amber-400 text-zinc-950 font-extrabold shadow-[0_0_16px_rgba(251,191,36,0.35)] border-amber-300"
                            : "bg-amber-500/10 text-amber-200 border-amber-500/35 hover:bg-amber-500/20 font-bold"
                        }`}
                      >
                        <span className="truncate">{promo.label}</span>
                        <span
                          className={`text-[11px] font-mono font-extrabold px-1.5 py-0.5 rounded-md shrink-0 ${
                            active
                              ? "bg-zinc-950/15 text-zinc-950"
                              : "bg-amber-500/20 text-amber-200"
                          }`}
                        >
                          {formatBrl(promo.minPrice)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ===================================================================== */}
      {/* BLOCO 2 (flex-1 min-h-0 overflow-y-auto): ÁREA EXCLUSIVA DE ROLAGEM   */}
      {/* ===================================================================== */}
      <div
        ref={scrollContainerRef}
        data-testid="pizza-wizard-scroll-area"
        className="flex-1 min-h-0 overflow-y-auto"
      >
        <div className="max-w-xl mx-auto px-4 pt-4 pb-6 space-y-4">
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
          ) : !store ? null : wizardStep === 1 ? (
            /* ================================================================= */
            /* STEP 1 — ESCOLHA TODOS OS SABORES QUE VOCÊ DESEJA                  */
            /* ================================================================= */
            <div data-testid="wizard-step-1" className="space-y-3">
              {/* Título 100% Full-Width sem nenhum badge competindo ao lado */}
              <div className="w-full space-y-1">
                <h2
                  data-testid="wizard-step-title"
                  className="w-full text-base font-extrabold text-white m-0"
                >
                  Escolha todos os sabores desejados
                </h2>
                <p className="w-full text-xs text-zinc-400 m-0">
                  Toque em <strong className="text-emerald-300">+ Quero</strong> para escolher os sabores
                  {hasCustomSort ? ` · Ordenado por ${activeSortLabel}` : ""}.
                </p>
              </div>

              {/* Lista de Sabores com Acordeão de Detalhes + Contador +/- (SEM botão ½) */}
              {displayedFlavors.length === 0 ? (
                <div
                  data-testid="pizza-empty-search-state"
                  className="rounded-2xl bg-[#121215] border border-amber-500/35 p-8 text-center space-y-3"
                >
                  <Pizza size={30} className="mx-auto text-amber-300" />
                  <p className="text-sm font-extrabold text-white m-0">
                    {search.trim()
                      ? `Não encontramos "${search.trim()}" neste cardápio`
                      : "Nenhum sabor encontrado com esse filtro."}
                  </p>
                  <p className="text-xs text-zinc-400 m-0">
                    {search.trim()
                      ? "Limpe a busca abaixo ou toque em um chip de ingrediente para ver outros sabores."
                      : "Limpe os filtros para ver todo o cardápio da pizzaria."}
                  </p>
                  <button
                    type="button"
                    data-testid="pizza-empty-clear-search-btn"
                    onClick={() => {
                      setSearch("");
                      setActivePromo(null);
                      setActiveChip(null);
                      setSortMode("alfabetica");
                    }}
                    className="mt-1 px-5 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-extrabold border-0 cursor-pointer shadow-[0_0_16px_rgba(251,191,36,0.3)]"
                  >
                    Limpar busca e ver todos os sabores
                  </button>
                </div>
              ) : (
                <div data-testid="pizza-catalog-list" className="space-y-2.5">
                  {displayedFlavors.map((item) => {
                    const minPrice = getMinPriceForItem(item);
                    const isPromo = item.em_promocao || isPromoGrupoCardapio(item.grupo_cardapio);
                    const diet = getPizzaDietaryBadge(
                      item.nome,
                      item.descricao,
                      item.ingredientes_tags,
                    );
                    const trayCount = trayCountByFlavor.get(item.item_id) || 0;
                    const isExpanded = expandedDetailId === item.item_id;

                    return (
                      <div
                        key={item.item_id}
                        data-testid={`pizza-card-${item.item_id}`}
                        className={`rounded-2xl border transition overflow-hidden ${
                          trayCount > 0
                            ? "bg-emerald-500/10 border-emerald-400/55"
                            : "bg-[#121215] border-zinc-800/90 hover:border-zinc-700"
                        }`}
                      >
                        <div className="px-3.5 py-3 flex items-center justify-between gap-2.5">
                          <div className="min-w-0 flex-1 space-y-1">
                            <button
                              type="button"
                              data-testid={`pizza-expand-details-${item.item_id}`}
                              onClick={() =>
                                setExpandedDetailId(isExpanded ? null : item.item_id)
                              }
                              className="w-full text-left bg-transparent border-0 p-0 cursor-pointer space-y-1"
                            >
                              <div className="flex items-center flex-wrap gap-1.5">
                                <h3 className="text-sm font-extrabold text-white m-0 leading-tight">
                                  {item.nome}
                                </h3>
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
                                {diet && (
                                  <span className="text-[10px] font-bold text-zinc-300">
                                    {diet.emoji}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-xs font-mono font-extrabold text-emerald-400">
                                  Grande {formatBrl(getItemPriceForSize(item, "grande"))}
                                </span>
                                <span className="text-[11px] text-zinc-400 font-mono">
                                  · a partir de {formatBrl(minPrice)}
                                </span>
                                <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-zinc-400">
                                  <Info size={10} />
                                  {isExpanded ? (
                                    <ChevronUp size={11} />
                                  ) : (
                                    <ChevronDown size={11} />
                                  )}
                                </span>
                              </div>
                            </button>
                          </div>

                          {/* Controle único do Step 1: + Quero ou - N + (sem botão ½) */}
                          <div className="flex items-center shrink-0">
                            {trayCount > 0 ? (
                              <div className="inline-flex items-center gap-1 rounded-xl bg-[#09090B] border border-emerald-400/60 p-1">
                                <button
                                  type="button"
                                  data-testid={`wizard-flavor-dec-${item.item_id}`}
                                  aria-label={`Remover ${item.nome}`}
                                  onClick={() => handleDecrementFlavorFromTray(item.item_id)}
                                  className="w-7 h-7 rounded-lg bg-zinc-900 text-white border-0 flex items-center justify-center cursor-pointer"
                                >
                                  <Minus size={13} />
                                </button>
                                <span
                                  data-testid={`wizard-flavor-count-${item.item_id}`}
                                  className="w-5 text-center font-mono text-xs font-black text-emerald-300"
                                >
                                  {trayCount}
                                </span>
                                <button
                                  type="button"
                                  data-testid={`wizard-flavor-add-${item.item_id}`}
                                  aria-label={`Adicionar mais ${item.nome}`}
                                  onClick={() => handleAddFlavorToTray(item)}
                                  className="w-7 h-7 rounded-lg bg-emerald-400 text-zinc-950 border-0 flex items-center justify-center cursor-pointer"
                                >
                                  <Plus size={13} className="stroke-[3]" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                data-testid={`wizard-flavor-add-${item.item_id}`}
                                onClick={() => handleAddFlavorToTray(item)}
                                className="h-9 px-3.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-zinc-950 border-0 font-extrabold text-xs inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Plus size={14} className="stroke-[3]" />
                                <span>Quero</span>
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Micro-acordeão de Detalhes (foto condicional absorvida 100% se null!) */}
                        {isExpanded && (
                          <div
                            data-testid={`pizza-accordion-details-${item.item_id}`}
                            className="px-3.5 pb-3.5 pt-2 border-t border-zinc-800/80 bg-[#09090B]/70 space-y-2.5"
                          >
                            {item.foto_url && (
                              <div className="w-full h-36 rounded-xl overflow-hidden bg-zinc-950">
                                <img
                                  src={item.foto_url}
                                  alt={item.nome}
                                  className="w-full h-full object-cover"
                                />
                              </div>
                            )}
                            {item.descricao && (
                              <p className="text-xs text-zinc-300 m-0 leading-relaxed">
                                <strong className="text-zinc-100">Ingredientes:</strong> {item.descricao}
                              </p>
                            )}
                            <div className="grid grid-cols-4 gap-1.5">
                              {availableSizes.map((sz) => (
                                <div
                                  key={`${item.item_id}-sz-${sz.key}`}
                                  className="rounded-lg bg-[#121215] border border-zinc-800 px-2 py-1.5 text-center"
                                >
                                  <span className="block text-[10px] font-bold text-zinc-400">
                                    {sz.label}
                                  </span>
                                  <span className="block text-[11px] font-mono font-extrabold text-emerald-400">
                                    {formatBrl(getItemPriceForSize(item, sz.key))}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : wizardStep === 2 ? (
            /* ================================================================= */
            /* STEP 2 — TAMANHOS E INTEIRA VS MEIA A MEIA                         */
            /* ================================================================= */
            <PizzaStep2AssemblyBoard
              pizzas={wizardPizzas}
              availableSizes={availableSizes}
              allFlavors={pizzaFlavors}
              allowsHalfAndHalf={store.permite_meio_a_meio}
              getItemPriceForSize={getItemPriceForSize}
              onChangeSize={handleStep2ChangeSize}
              onPairTwoWholePizzas={handleStep2PairTwoWholes}
              onPairAllWholePizzas={handleStep2PairAllWholes}
              onConvertWholeToHalfWithFlavor={handleStep2ConvertWholeWithFlavor}
              onSplitHalfIntoTwoWholes={handleStep2SplitHalf}
              onRemovePizza={handleRemoveCartItem}
              onAddMoreFlavors={() => setWizardStep(1)}
            />
          ) : wizardStep === 3 ? (
            /* ================================================================= */
            /* STEP 3 — REORGANIZAR SABORES (DRAG & DROP + TOQUE + OTIMIZADOR)    */
            /* ================================================================= */
            <PizzaStep3ReorderBoard
              pizzas={wizardPizzas}
              onReplacePizzas={handleStep3ReplacePizzas}
              onGoToStep2={() => setWizardStep(2)}
            />
          ) : wizardStep === 4 ? (
            /* ================================================================= */
            /* STEP 4 — ESCOLHER A BORDA DE CADA PIZZA                            */
            /* ================================================================= */
            <PizzaStep4Bordas
              pizzas={wizardPizzas}
              bordas={effectiveBordas}
              onSelectBorda={handleStep4SelectBorda}
              onApplyBordaToAll={handleStep4ApplyBordaToAll}
            />
          ) : wizardStep === 5 ? (
            /* ================================================================= */
            /* STEP 5 — ESCOLHER SUA BEBIDA                                       */
            /* ================================================================= */
            <PizzaStep5Bebidas
              bebidas={effectiveBebidas}
              drinkQuantities={drinkQuantities}
              onChangeDrinkQty={handleStep5ChangeDrinkQty}
            />
          ) : (
            /* ================================================================= */
            /* CARRINHO FINAL — ENTREGA/BALCÃO, PIX/CARTÃO, EDITAR E CONCLUIR    */
            /* ================================================================= */
            <div data-testid="wizard-step-cart" className="space-y-4">
              {/* Título 100% Full-Width sem botão competindo ao lado */}
              <div className="w-full space-y-1">
                <h2
                  data-testid="wizard-step-title"
                  className="w-full text-base font-extrabold text-white m-0"
                >
                  Revise seu carrinho
                </h2>
                <p className="w-full text-xs text-zinc-400 m-0">
                  Confira suas pizzas, bordas, bebidas, endereço e forma de pagamento antes de concluir.
                </p>
              </div>

            {/* Pizzas montadas */}
            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-2.5">
              <p className="text-[11px] uppercase tracking-wider font-extrabold text-zinc-400 m-0">
                Pizzas ({wizardPizzas.length})
              </p>
              {wizardPizzas.map((p, idx) => {
                const szLabel =
                  PIZZA_TAMANHOS.find((t) => t.key === p.tamanho)?.label || p.tamanho || "Grande";
                return (
                  <div
                    key={getPizzaItemKey(p)}
                    className="flex items-start justify-between gap-2 pb-2 border-b border-zinc-800/80 last:border-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-white m-0">
                        {idx + 1}. {szLabel} ·{" "}
                        {p.is_meio_a_meio && p.sabor_2_nome
                          ? `½ ${p.sabor_1_nome} + ½ ${p.sabor_2_nome}`
                          : p.sabor_1_nome}
                      </p>
                      <p className="text-[11px] text-zinc-400 m-0 mt-0.5">
                        Borda: {p.borda_nome ? `${p.borda_nome} (+${formatBrl(p.borda_preco)})` : "Tradicional (Grátis)"}
                      </p>
                    </div>
                    <span className="font-mono text-xs font-black text-emerald-400 shrink-0">
                      {formatBrl(p.preco_unitario * p.quantidade)}
                    </span>
                  </div>
                );
              })}

              {selectedDrinksList.length > 0 && (
                <div className="pt-2 border-t border-zinc-800 space-y-1.5">
                  <p className="text-[11px] uppercase tracking-wider font-extrabold text-zinc-400 m-0">
                    Bebidas
                  </p>
                  {selectedDrinksList.map(({ drink, qty }) => (
                    <div key={drink.id} className="flex items-center justify-between text-xs">
                      <span className="text-zinc-200 font-semibold">
                        {qty}x {drink.nome}
                      </span>
                      <span className="font-mono font-bold text-emerald-400">
                        {formatBrl(drink.preco * qty)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Entrega ou Balcão */}
            <div className="space-y-2.5">
              <p className="text-[11px] uppercase tracking-wider font-extrabold text-zinc-400 m-0">
                Entrega ou Retirada no Balcão
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-testid="wizard-cart-mode-entrega"
                  disabled={!store.aceita_entrega}
                  onClick={() => setModalidade("entrega")}
                  className={`p-3 rounded-2xl border text-left cursor-pointer disabled:opacity-40 transition ${
                    modalidade === "entrega"
                      ? "bg-emerald-400 text-zinc-950 border-emerald-300 font-extrabold"
                      : "bg-[#121215] border-zinc-800 text-zinc-200 font-bold"
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs">
                    <Truck size={14} />
                    <span>Entrega</span>
                  </div>
                  <div
                    className={`text-[11px] font-mono mt-0.5 ${
                      modalidade === "entrega" ? "text-zinc-900" : "text-emerald-400"
                    }`}
                  >
                    {store.taxa_entrega > 0 ? `+ ${formatBrl(store.taxa_entrega)}` : "Grátis"}
                  </div>
                </button>

                <button
                  type="button"
                  data-testid="wizard-cart-mode-retirada"
                  disabled={!store.aceita_retirada}
                  onClick={() => setModalidade("retirada")}
                  className={`p-3 rounded-2xl border text-left cursor-pointer disabled:opacity-40 transition ${
                    modalidade === "retirada"
                      ? "bg-emerald-400 text-zinc-950 border-emerald-300 font-extrabold"
                      : "bg-[#121215] border-zinc-800 text-zinc-200 font-bold"
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs">
                    <Store size={14} />
                    <span>Retirada no Balcão</span>
                  </div>
                  <div
                    className={`text-[11px] font-mono mt-0.5 ${
                      modalidade === "retirada" ? "text-zinc-900" : "text-emerald-400"
                    }`}
                  >
                    Grátis
                  </div>
                </button>
              </div>

              {modalidade === "entrega" && (
                <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-3.5 space-y-2.5">
                  <span className="text-[11px] font-bold text-zinc-300 flex items-center gap-1.5">
                    <MapPin size={13} className="text-emerald-400" />
                    Endereço de Entrega
                  </span>

                  {/* Botão GPS Chamativo de largura total */}
                  <button
                    type="button"
                    data-testid="wizard-cart-gps-btn"
                    disabled={gpsLoading}
                    onClick={handleUseGps}
                    className="w-full p-3 rounded-2xl border border-emerald-400/60 bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-50 text-left flex items-center gap-3 cursor-pointer transition"
                  >
                    <div className="w-9 h-9 rounded-xl bg-emerald-400 text-zinc-950 flex items-center justify-center shrink-0">
                      {gpsLoading ? (
                        <Loader2 size={16} className="animate-spin" />
                      ) : (
                        <Crosshair size={16} />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-extrabold text-emerald-300 m-0">
                        📍 Usar meu GPS para preencher a rua exata
                      </p>
                      <p className="text-[11px] text-zinc-300 m-0 mt-0.5">
                        Identificamos sua rua automaticamente — você só digita o número
                      </p>
                    </div>
                  </button>

                  {enderecoEntrega ? (
                    <div className="flex items-center justify-between gap-2 rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2">
                      <span
                        data-testid="wizard-cart-confirmed-address"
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
                        className="text-[11px] font-bold text-emerald-400 bg-transparent border-0 cursor-pointer shrink-0"
                      >
                        Alterar
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      data-testid="wizard-cart-open-address-btn"
                      onClick={() => {
                        setGpsInitialAddress("");
                        setGpsModalOpen(true);
                      }}
                      className="w-full py-2.5 px-3 rounded-xl bg-[#09090B] border border-dashed border-amber-400/55 text-xs font-bold text-amber-200 text-left cursor-pointer"
                    >
                      Ou digite pelo CEP / nome da rua manualmente →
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
                className="w-full px-3 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 text-xs text-white placeholder-zinc-500 outline-none focus:border-emerald-400"
              />
            </div>

            {/* Forma de Pagamento (PIX 0% vs Cartão +4,99%) */}
            <div className="space-y-2">
              <p className="text-[11px] uppercase tracking-wider font-extrabold text-zinc-400 m-0">
                Forma de Pagamento
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  data-testid="wizard-cart-pay-pix"
                  onClick={() => setSelectedPayMethod("pix")}
                  className={`p-3 rounded-2xl border text-left cursor-pointer transition ${
                    selectedPayMethod === "pix"
                      ? "bg-emerald-400 text-zinc-950 border-emerald-300 shadow-[0_0_16px_rgba(52,211,153,0.3)]"
                      : "bg-[#121215] border-zinc-800 text-zinc-200"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="inline-flex items-center gap-1.5 text-xs font-extrabold">
                      <QrCode size={14} />
                      PIX
                    </span>
                    <span
                      className={`text-[10px] font-extrabold ${
                        selectedPayMethod === "pix" ? "text-zinc-900" : "text-emerald-400"
                      }`}
                    >
                      Sem acréscimo · 0%
                    </span>
                  </div>
                  <div className="text-base font-mono font-black mt-1">
                    {formatBrl(orderBaseTotal)}
                  </div>
                </button>

                <button
                  type="button"
                  data-testid="wizard-cart-pay-card"
                  onClick={() => setSelectedPayMethod("card")}
                  className={`p-3 rounded-2xl border text-left cursor-pointer transition ${
                    selectedPayMethod === "card"
                      ? "bg-emerald-400 text-zinc-950 border-emerald-300 shadow-[0_0_16px_rgba(52,211,153,0.3)]"
                      : "bg-[#121215] border-zinc-800 text-zinc-200"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="inline-flex items-center gap-1.5 text-xs font-extrabold">
                      <CreditCard size={14} />
                      Cartão de Crédito
                    </span>
                    <span
                      className={`text-[10px] font-extrabold ${
                        selectedPayMethod === "card" ? "text-zinc-900" : "text-amber-300"
                      }`}
                    >
                      +{formatFeePercentBR(cardCheckoutBreakdown.cardFeePercent)}
                    </span>
                  </div>
                  <div className="text-base font-mono font-black mt-1">
                    {formatBrl(cardCheckoutBreakdown.chargedAmount)}
                  </div>
                </button>
              </div>
            </div>

            {/* Valor Total Cristalino */}
            <div className="rounded-2xl bg-[#121215] border border-emerald-500/40 p-4 space-y-1.5 text-xs">
              <div className="flex justify-between text-zinc-300">
                <span>Subtotal (Pizzas + Bordas + Bebidas)</span>
                <span className="font-mono font-bold">{formatBrl(effectiveSubtotal)}</span>
              </div>
              <div className="flex justify-between text-zinc-300">
                <span>Taxa de entrega</span>
                <span className="font-mono font-bold">
                  {deliveryFee > 0 ? formatBrl(deliveryFee) : "Grátis"}
                </span>
              </div>
              {selectedPayMethod === "card" && (
                <div className="flex justify-between text-amber-300">
                  <span>
                    Taxa do cartão (+{formatFeePercentBR(cardCheckoutBreakdown.cardFeePercent)})
                  </span>
                  <span className="font-mono font-bold">
                    +{formatBrl(cardCheckoutBreakdown.cardFeeAmount)}
                  </span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-zinc-800 text-base font-extrabold text-white">
                <span>Valor Total</span>
                <span
                  data-testid="wizard-cart-total-value"
                  className="font-mono font-black text-emerald-400"
                >
                  {formatBrl(
                    selectedPayMethod === "pix"
                      ? orderBaseTotal
                      : cardCheckoutBreakdown.chargedAmount,
                  )}
                </span>
              </div>
            </div>

            {cartErrorMsg && (
              <div
                data-testid="wizard-cart-error"
                className="rounded-xl bg-rose-500/15 border border-rose-500/40 px-3 py-2.5 text-xs font-semibold text-rose-200"
              >
                {cartErrorMsg}
              </div>
            )}
          </div>
        )}
        </div>
      </div>

      {/* ===================================================================== */}
      {/* BLOCO 3 (shrink-0): DOCK DE AÇÃO DEDICADO EM OURO/ÂMBAR (ZERO OVERLAP) */}
      {/* ===================================================================== */}
      {!loading &&
        store &&
        ((wizardStep === 1 && (selectedFlavors.length > 0 || cartItems.length > 0)) ||
          wizardStep !== 1) && (
          <div
            data-testid="wizard-action-dock"
            className="shrink-0 relative z-[1600] bg-zinc-950 border-t-2 border-amber-500/45 shadow-[0_-8px_24px_rgba(0,0,0,0.65)] px-4 py-3"
          >
            <div className="max-w-xl mx-auto space-y-2.5">
              {wizardStep === 1 && selectedFlavors.length > 0 ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      data-testid="wizard-dock-status"
                      className="text-[10px] uppercase tracking-wider font-extrabold text-amber-300"
                    >
                      PRÓXIMA AÇÃO · {totalSelectedInStep1}{" "}
                      {totalSelectedInStep1 === 1 ? "SABOR ESCOLHIDO" : "SABORES ESCOLHIDOS"}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedFlavors([])}
                      className="text-[11px] font-bold text-zinc-400 hover:text-rose-300 bg-transparent border-0 p-0 cursor-pointer"
                    >
                      Limpar
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar scrollbar-none">
                    {selectedFlavors.map((entry) => (
                      <span
                        key={entry.entryId}
                        className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-zinc-900 border border-amber-400/45 text-[11px] font-bold text-amber-200"
                      >
                        <span>{entry.nome}</span>
                        <button
                          type="button"
                          aria-label={`Remover ${entry.nome}`}
                          onClick={() => handleRemoveTrayEntry(entry.entryId)}
                          className="text-zinc-400 hover:text-rose-300 bg-transparent border-0 p-0 cursor-pointer flex items-center"
                        >
                          <X size={11} />
                        </button>
                      </span>
                    ))}
                  </div>

                  <button
                    type="button"
                    data-testid="wizard-step1-next-btn"
                    onClick={handleAdvanceFromStep1}
                    className="w-full h-12 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 active:bg-amber-500 text-zinc-950 border-0 font-extrabold text-sm flex items-center justify-between gap-2 shadow-[0_0_22px_rgba(251,191,36,0.38)] cursor-pointer transition"
                  >
                    <span>Avançar: Tamanhos & Montagem ({totalSelectedInStep1})</span>
                    <ArrowRight size={17} className="stroke-[3]" />
                  </button>
                </>
              ) : wizardStep === 1 && cartItems.length > 0 ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      data-testid="wizard-dock-status"
                      className="text-[10px] uppercase tracking-wider font-extrabold text-amber-300"
                    >
                      PRÓXIMA AÇÃO · {wizardPizzas.length}{" "}
                      {wizardPizzas.length === 1 ? "PIZZA NO PEDIDO" : "PIZZAS NO PEDIDO"}
                    </span>
                    {liveOptimization.hasSavings && (
                      <span
                        data-testid="pizza-hud-savings-badge"
                        className="text-[10px] font-extrabold text-amber-200 bg-amber-500/20 border border-amber-400/40 px-2 py-0.5 rounded-full"
                      >
                        ⚡ Economize {formatBrl(liveOptimization.savingsAmount)}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      data-testid="wizard-step1-next-btn"
                      onClick={handleAdvanceFromStep1}
                      className="h-12 px-3.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 font-bold text-xs cursor-pointer shrink-0"
                    >
                      Montagem
                    </button>
                    <button
                      type="button"
                      data-testid="pizza-goto-cart-btn"
                      onClick={handleProceedToCartModal}
                      className="flex-1 h-12 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 active:bg-amber-500 text-zinc-950 border-0 font-extrabold text-sm flex items-center justify-between gap-2 shadow-[0_0_22px_rgba(251,191,36,0.38)] cursor-pointer transition"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <ShoppingBag size={16} className="stroke-[2.5]" />
                        <span>Ver Carrinho</span>
                      </span>
                      <span className="font-mono font-black">{formatBrl(effectiveSubtotal)}</span>
                    </button>
                  </div>
                </>
              ) : wizardStep === "cart" ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      data-testid="wizard-dock-status"
                      className="text-[10px] uppercase tracking-wider font-extrabold text-amber-300"
                    >
                      PRÓXIMA AÇÃO · FINALIZAR PEDIDO
                    </span>
                    <span className="text-[11px] font-mono font-extrabold text-zinc-300">
                      {selectedPayMethod === "pix" ? "PIX · 0%" : "Cartão"}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      data-testid="wizard-cart-edit-order-btn"
                      onClick={() => setWizardStep(2)}
                      className="h-12 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 font-extrabold text-xs inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <Edit3 size={14} />
                      <span>Editar pedido</span>
                    </button>
                    <button
                      type="button"
                      data-testid="wizard-cart-finish-order-btn"
                      disabled={submittingOrder}
                      onClick={() => void handleCreateOrder()}
                      className="flex-1 h-12 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 active:bg-amber-500 disabled:opacity-50 text-zinc-950 border-0 font-extrabold text-sm inline-flex items-center justify-center gap-2 shadow-[0_0_22px_rgba(251,191,36,0.38)] cursor-pointer transition"
                    >
                      {submittingOrder ? (
                        <>
                          <Loader2 size={16} className="animate-spin" />
                          <span>Concluindo...</span>
                        </>
                      ) : (
                        <>
                          <Check size={16} className="stroke-[3]" />
                          <span>
                            Concluir Pedido ·{" "}
                            {formatBrl(
                              selectedPayMethod === "pix"
                                ? orderBaseTotal
                                : cardCheckoutBreakdown.chargedAmount,
                            )}
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span
                      data-testid="wizard-dock-status"
                      className="text-[10px] uppercase tracking-wider font-extrabold text-amber-300"
                    >
                      {wizardStep === 2 && liveOptimization.hasSavings
                        ? `⚡ ECONOMIA DISPONÍVEL DE ${formatBrl(liveOptimization.savingsAmount)} NO PRÓXIMO PASSO!`
                        : `PRÓXIMA AÇÃO · PASSO ${wizardStep} DE 5`}
                    </span>
                    <span className="text-[11px] font-mono font-extrabold text-zinc-300">
                      Parcial {formatBrl(effectiveSubtotal)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      data-testid={`wizard-step${wizardStep}-back-btn`}
                      onClick={() =>
                        setWizardStep((prev) =>
                          prev === 2 ? 1 : prev === 3 ? 2 : prev === 4 ? 3 : 4,
                        )
                      }
                      className="h-12 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 font-bold text-xs cursor-pointer shrink-0"
                    >
                      ← Voltar
                    </button>

                    {wizardStep === 2 && (
                      <button
                        type="button"
                        data-testid="wizard-step2-next-btn"
                        disabled={wizardPizzas.length === 0}
                        onClick={() => setWizardStep(3)}
                        className="flex-1 h-12 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 active:bg-amber-500 disabled:opacity-45 text-zinc-950 border-0 font-extrabold text-sm flex items-center justify-between gap-2 shadow-[0_0_22px_rgba(251,191,36,0.38)] cursor-pointer transition"
                      >
                        <span className="truncate">
                          {liveOptimization.hasSavings
                            ? `Reorganizar e economizar ${formatBrl(liveOptimization.savingsAmount)}`
                            : "Avançar: Reorganizar"}
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono font-black shrink-0">
                          {formatBrl(effectiveSubtotal)}
                          <ArrowRight size={15} className="stroke-[3]" />
                        </span>
                      </button>
                    )}

                    {wizardStep === 3 && (
                      <button
                        type="button"
                        data-testid="wizard-step3-next-btn"
                        onClick={() => setWizardStep(4)}
                        className="flex-1 h-12 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 active:bg-amber-500 text-zinc-950 border-0 font-extrabold text-sm flex items-center justify-between gap-2 shadow-[0_0_22px_rgba(251,191,36,0.38)] cursor-pointer transition"
                      >
                        <span>Avançar: Escolher Bordas</span>
                        <span className="inline-flex items-center gap-1 font-mono font-black">
                          {formatBrl(effectiveSubtotal)}
                          <ArrowRight size={15} className="stroke-[3]" />
                        </span>
                      </button>
                    )}

                    {wizardStep === 4 && (
                      <button
                        type="button"
                        data-testid="wizard-step4-next-btn"
                        onClick={() => setWizardStep(5)}
                        className="flex-1 h-12 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 active:bg-amber-500 text-zinc-950 border-0 font-extrabold text-sm flex items-center justify-between gap-2 shadow-[0_0_22px_rgba(251,191,36,0.38)] cursor-pointer transition"
                      >
                        <span>Avançar: Escolher Bebidas</span>
                        <span className="inline-flex items-center gap-1 font-mono font-black">
                          {formatBrl(effectiveSubtotal)}
                          <ArrowRight size={15} className="stroke-[3]" />
                        </span>
                      </button>
                    )}

                    {wizardStep === 5 && (
                      <button
                        type="button"
                        data-testid="wizard-step5-goto-cart-btn"
                        onClick={() => setWizardStep("cart")}
                        className="flex-1 h-12 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 active:bg-amber-500 text-zinc-950 border-0 font-extrabold text-sm flex items-center justify-between gap-2 shadow-[0_0_22px_rgba(251,191,36,0.38)] cursor-pointer transition"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <ShoppingBag size={16} className="stroke-[2.5]" />
                          <span>Ir para carrinho</span>
                        </span>
                        <span className="font-mono font-black">{formatBrl(effectiveSubtotal)}</span>
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        )}

      {/* Modal Rápido Pizza Forge (para botão ½ e edição rápida) */}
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
          activeBordas={catalogBordas}
          getItemPriceForSize={getItemPriceForSize}
          onClose={() => setForgeSession(null)}
          onConfirm={handleConfirmForge}
        />
      )}

      {/* Modal de Sugestão Rápida de Economia (acionado pelo HUD no Step 1) */}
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

            <div className="space-y-2 pt-1">
              <button
                type="button"
                data-testid="pizza-optimizer-accept-btn"
                onClick={handleAcceptOptimization}
                className="w-full h-12 rounded-2xl bg-emerald-400 hover:bg-emerald-300 text-zinc-950 border-0 font-extrabold text-sm cursor-pointer"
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

      {/* Modal de Carrinho + Swap Workbench (acionado pelo HUD no Step 1) */}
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
          onConfirmOrder={() => void handleCreateOrder()}
        />
      )}

      {/* Modal Estrito de Rua Exata + CEP (ViaCEP) */}
      <GpsAddressNumberModal
        isOpen={gpsModalOpen}
        initialAddress={gpsInitialAddress}
        onClose={() => setGpsModalOpen(false)}
        onConfirm={handleConfirmGpsModal}
        onRequestGps={handleUseGps}
        gpsLoading={gpsLoading}
      />

      {/* Modal de Instruções do Pedido de Pizza (6 passos) */}
      <PizzaInstructionsModal
        isOpen={instructionsModal.isOpen}
        openedAutomatically={instructionsModal.openedAutomatically}
        onClose={instructionsModal.closeModal}
      />
    </div>
  );
}
