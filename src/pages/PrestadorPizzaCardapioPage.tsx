import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  ChevronDown,
  ChevronUp,
  Copy,
  CupSoda,
  Download,
  Edit3,
  Eye,
  Loader2,
  Package,
  Pizza,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { HmlHeaderAvatarButton } from "@/components/hml/HmlHeaderAvatarButton";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useActivePlatformSplit } from "@/hooks/useActivePlatformSplit";
import { grossToNetPrice } from "@/lib/splitPriceCalculator";
import { resolveOperationalProviderScope } from "@/lib/establishmentProviderScope";
import {
  PIZZA_TAMANHOS,
  buildAllSizePrices,
  formatBrl,
  isPizzaFlavorSecao,
  isPromoGrupoCardapio,
  mapSaborCategoriaToLegacyFields,
  mergePizzaProviderMenu,
  type PizzaCardapioConfigRow,
  type PizzaCatalogItem,
  type PizzaPromoOption,
  type PizzaSizePricesMap,
  type PizzaTamanhoKey,
  type ResolvedPizzaProviderItem,
} from "@/lib/pizzasCatalog";
import {
  PizzaStructuredItemModal,
  parseBrlNumber,
  type StructuredPizzaDraft,
  type StructuredPizzaItemKind,
  type StructuredPizzaModalMode,
} from "@/components/menu/PizzaStructuredItemModal";
import { MenuSmartImportModal } from "@/components/MenuSmartImportModal";
import type {
  DefaultCatalogCandidate,
  MatchedImportedMenuItem,
} from "@/lib/menuImportMatcher";

export interface PrestadorPizzaCardapioPageProps {
  overrideProviderUid?: string;
  backPath?: string;
  menuAccessMode?: "full" | "stock_only" | "read_only";
}

interface StoreBordaRow {
  id: string;
  prestador_id: string;
  nome: string;
  descricao: string | null;
  ingredientes_tags?: string[] | null;
  preco: number;
  ativo: boolean;
  ordem_exibicao: number;
}

interface StoreBebidaRow {
  id: string;
  prestador_id: string;
  nome: string;
  descricao?: string | null;
  volume: string | null;
  categoria: string | null;
  nacionalidade?: string | null;
  preco: number;
  ativo: boolean;
  em_estoque: boolean;
  ordem_exibicao: number;
}

type MenuTypeFilterKey = "sabores" | "bordas" | "bebidas" | "outros";
type CardDisplayMode = "completo" | "resumido";

const MENU_TYPE_CHIPS: readonly { key: MenuTypeFilterKey; label: string }[] = [
  { key: "sabores", label: "Sabores" },
  { key: "bordas", label: "Bordas" },
  { key: "bebidas", label: "Bebidas" },
  { key: "outros", label: "Outros" },
];

const INGREDIENT_FILTER_CHIPS: readonly {
  key: string;
  emoji: string;
  label: string;
  keywords: string[];
}[] = [
  { key: "queijo", emoji: "🧀", label: "Queijo", keywords: ["queijo", "muçarela", "mussarela", "catupiry", "cheddar", "parmes", "provolone", "gorgonzola", "requeij"] },
  { key: "calabresa", emoji: "🌶️", label: "Calabresa", keywords: ["calabresa", "pepperoni", "lingui"] },
  { key: "frango", emoji: "🍗", label: "Frango", keywords: ["frango", "galinha"] },
  { key: "bacon", emoji: "🥓", label: "Bacon", keywords: ["bacon", "lombo", "presunto", "carne"] },
  { key: "camarao", emoji: "🦐", label: "Camarão", keywords: ["camar", "atum", "frutos do mar", "salm"] },
  { key: "vegetais", emoji: "🥦", label: "Vegetais", keywords: ["vegeta", "brócolis", "brocolis", "rúcula", "rucula", "escarola", "palmito", "abobrinha", "tomate", "milho", "champignon", "cebola", "manjeric"] },
  { key: "chocolate", emoji: "🍫", label: "Chocolate", keywords: ["chocolate", "nutella", "brigadeiro", "doce", "morango", "banana", "goiabada", "romeu"] },
];

const DISPLAY_MODE_OPTIONS: readonly { key: CardDisplayMode; label: string }[] = [
  { key: "completo", label: "Card completo" },
  { key: "resumido", label: "Card resumido" },
];

type UnifiedMenuCardItem =
  | {
      uid: string;
      type: "sabores";
      name: string;
      active: boolean;
      row: ResolvedPizzaProviderItem;
      searchText: string;
    }
  | {
      uid: string;
      type: "bordas";
      name: string;
      active: boolean;
      row: StoreBordaRow;
      searchText: string;
    }
  | {
      uid: string;
      type: "bebidas" | "outros";
      name: string;
      active: boolean;
      row: StoreBebidaRow;
      searchText: string;
    };

function buildEmptyStructuredDraft(kind: StructuredPizzaItemKind): StructuredPizzaDraft {
  const allSizesTrue: Record<PizzaTamanhoKey, boolean> = {
    broto: true,
    media: true,
    grande: true,
    familia: true,
  };
  if (kind === "borda") {
    return {
      kind: "borda",
      nome: "",
      promocao: "Vazio",
      categoria_sabor: "Queijo",
      categorias_sabor: ["Queijo"],
      ingredientes: [],
      descricao: "",
      permite_meio_a_meio: false,
      tamanhos_disponiveis: allSizesTrue,
      precos_tamanhos: { broto: "", media: "", grande: "", familia: "" },
      preco: "12,00",
      volume: "",
      bebida_categoria: "Outros",
      nacionalidade: "",
    };
  }
  if (kind === "bebida") {
    return {
      kind: "bebida",
      nome: "",
      promocao: "Vazio",
      categoria_sabor: "Queijo",
      categorias_sabor: ["Queijo"],
      ingredientes: [],
      descricao: "",
      permite_meio_a_meio: false,
      tamanhos_disponiveis: allSizesTrue,
      precos_tamanhos: { broto: "", media: "", grande: "", familia: "" },
      preco: "14,00",
      volume: "2L",
      bebida_categoria: "Refrigerante",
      nacionalidade: "",
    };
  }
  if (kind === "outros") {
    return {
      kind: "outros",
      nome: "",
      promocao: "Vazio",
      categoria_sabor: "Queijo",
      categorias_sabor: ["Queijo"],
      ingredientes: [],
      descricao: "",
      permite_meio_a_meio: false,
      tamanhos_disponiveis: allSizesTrue,
      precos_tamanhos: { broto: "", media: "", grande: "", familia: "" },
      preco: "5,00",
      volume: "",
      bebida_categoria: "Outros",
      nacionalidade: "",
    };
  }
  return {
    kind: "sabor",
    nome: "",
    promocao: "Vazio",
    categoria_sabor: "Queijo",
    categorias_sabor: ["Queijo"],
    ingredientes: [],
    descricao: "",
    permite_meio_a_meio: true,
    tamanhos_disponiveis: {
      broto: true,
      media: false,
      grande: true,
      familia: false,
    },
    precos_tamanhos: {
      broto: "42,00",
      media: "",
      grande: "65,00",
      familia: "",
    },
    preco: "65,00",
    volume: "",
    bebida_categoria: "Outros",
    nacionalidade: "",
  };
}

function resolvePromoOptionFromRow(row: ResolvedPizzaProviderItem): PizzaPromoOption {
  const g = String(row.effectivePromoBadge || row.effectiveGrupoCardapio || "").trim();
  if (/promo[çc][ãa]o\s*1/i.test(g)) return "Promoção 1";
  if (/promo[çc][ãa]o\s*2/i.test(g)) return "Promoção 2";
  return "Vazio";
}

function normalizeBebidaCategory(raw?: string | null): string {
  const s = String(raw || "").trim().toLowerCase();
  if (s.includes("vinho")) return "Vinhos";
  if (s.includes("cervej")) return "Cerveja";
  if (s.includes("suco")) return "Suco";
  if (s.includes("água") || s.includes("agua")) return "Água";
  if (s.includes("refrig")) return "Refrigerante";
  if (s.includes("outro")) return "Outros";
  return "Refrigerante";
}

export default function PrestadorPizzaCardapioPage({
  overrideProviderUid,
  backPath = "/app/prestador/pizzas/online",
  menuAccessMode = "full",
}: PrestadorPizzaCardapioPageProps = {}) {
  const canEditPricesAndItems = menuAccessMode === "full";
  const canToggleStock = menuAccessMode === "full" || menuAccessMode === "stock_only";
  const navigate = useNavigate();
  const user = useCurrentUser();
  const split = useActivePlatformSplit();

  const [catalogItems, setCatalogItems] = useState<PizzaCatalogItem[]>([]);
  const [configs, setConfigs] = useState<PizzaCardapioConfigRow[]>([]);
  const [storeBordas, setStoreBordas] = useState<StoreBordaRow[]>([]);
  const [storeBebidas, setStoreBebidas] = useState<StoreBebidaRow[]>([]);
  const [hiddenCatalogIds, setHiddenCatalogIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [importingKind, setImportingKind] = useState<"bordas" | "bebidas" | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Filtros multi-select ON/OFF + Modo de exibição + Accordion + Busca
  const [selectedTypes, setSelectedTypes] = useState<MenuTypeFilterKey[]>([]);
  const [selectedIngredients, setSelectedIngredients] = useState<string[]>([]);
  const [displayMode, setDisplayMode] = useState<CardDisplayMode>("completo");
  const [expandedCardUids, setExpandedCardUids] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState("");
  const [busyUid, setBusyUid] = useState<string | null>(null);

  const [sizeMultipliers, setSizeMultipliers] = useState<{
    broto: number;
    media: number;
    familia: number;
  }>({ broto: 0.65, media: 0.85, familia: 1.25 });
  const [storeTamanhosAtivos, setStoreTamanhosAtivos] = useState<PizzaTamanhoKey[] | null>(null);

  // Editor estruturado unificado (Criar / Editar / Duplicar)
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorMode, setEditorMode] = useState<StructuredPizzaModalMode>("create");
  const [editorInitialDraft, setEditorInitialDraft] = useState<StructuredPizzaDraft>(() =>
    buildEmptyStructuredDraft("sabor"),
  );
  const [editingResolved, setEditingResolved] = useState<ResolvedPizzaProviderItem | null>(null);
  const [editingBorda, setEditingBorda] = useState<StoreBordaRow | null>(null);
  const [editingBebida, setEditingBebida] = useState<StoreBebidaRow | null>(null);
  const [savingItem, setSavingItem] = useState(false);

  // Modal de confirmação de exclusão (Dark Gamer/Bet customizado)
  const [deleteTarget, setDeleteTarget] = useState<{
    kind: StructuredPizzaItemKind;
    id: string;
    nome: string;
    resolved?: ResolvedPizzaProviderItem;
  } | null>(null);
  const [deletingItem, setDeletingItem] = useState(false);

  // Modal Resetar Cardápio Padrão
  const [showResetModal, setShowResetModal] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [showSmartImportModal, setShowSmartImportModal] = useState(false);
  const [effectiveProviderUid, setEffectiveProviderUid] = useState<string | null>(null);

  const loadMenu = useCallback(async () => {
    const baseUid = overrideProviderUid || user?.uid;
    if (!baseUid) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const targetUid = overrideProviderUid
        ? overrideProviderUid
        : (await resolveOperationalProviderScope(baseUid, "pizzas")).providerUid || baseUid;
      setEffectiveProviderUid(targetUid);

      const [itemsRes, cfgRes, storeCfgRes] = await Promise.all([
        supabase
          .from("pizza_catalogo_itens")
          .select("*")
          .or(`prestador_id.is.null,prestador_id.eq.${targetUid}`)
          .order("ordem", { ascending: true })
          .order("nome", { ascending: true }),
        supabase
          .from("prestador_pizza_cardapio_config")
          .select("*")
          .eq("prestador_id", targetUid),
        supabase
          .from("prestador_pizza")
          .select("tamanhos_ativos, multiplicador_broto, multiplicador_media, multiplicador_familia")
          .eq("user_id", targetUid)
          .maybeSingle(),
      ]);

      let loadedBordas: StoreBordaRow[] = [];
      try {
        const bordasRes = await supabase
          .from("prestador_pizza_bordas")
          .select("*")
          .eq("prestador_id", targetUid)
          .order("ordem_exibicao", { ascending: true })
          .order("nome", { ascending: true });
        if (Array.isArray(bordasRes?.data)) loadedBordas = bordasRes.data as StoreBordaRow[];
      } catch {
        loadedBordas = [];
      }

      let loadedBebidas: StoreBebidaRow[] = [];
      try {
        const bebidasRes = await supabase
          .from("prestador_pizza_bebidas")
          .select("*")
          .eq("prestador_id", targetUid)
          .order("ordem_exibicao", { ascending: true })
          .order("nome", { ascending: true });
        if (Array.isArray(bebidasRes?.data)) loadedBebidas = bebidasRes.data as StoreBebidaRow[];
      } catch {
        loadedBebidas = [];
      }

      if (itemsRes.error) throw itemsRes.error;
      setCatalogItems((itemsRes.data || []) as PizzaCatalogItem[]);
      setConfigs((cfgRes.data || []) as PizzaCardapioConfigRow[]);
      setStoreBordas(loadedBordas);
      setStoreBebidas(loadedBebidas);

      const storeRow = storeCfgRes?.data as any;
      if (Array.isArray(storeRow?.tamanhos_ativos) && storeRow.tamanhos_ativos.length > 0) {
        const cleaned = (storeRow.tamanhos_ativos as PizzaTamanhoKey[]).filter((k) =>
          (["broto", "media", "grande", "familia"] as PizzaTamanhoKey[]).includes(k),
        );
        setStoreTamanhosAtivos(cleaned.length > 0 ? cleaned : ["broto", "grande"]);
      } else {
        setStoreTamanhosAtivos(null);
      }
      setSizeMultipliers({
        broto: Number(storeRow?.multiplicador_broto || 0.65),
        media: Number(storeRow?.multiplicador_media || 0.85),
        familia: Number(storeRow?.multiplicador_familia || 1.25),
      });
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao carregar cardápio da pizzaria.");
    } finally {
      setLoading(false);
    }
  }, [overrideProviderUid, user?.uid]);

  useEffect(() => {
    void loadMenu();
  }, [loadMenu]);

  const resolvedFlavorRows = useMemo(() => {
    const merged = mergePizzaProviderMenu(catalogItems, configs);
    return merged.filter(
      (r) => isPizzaFlavorSecao(r.item.secao) && !hiddenCatalogIds.includes(r.item.id),
    );
  }, [catalogItems, configs, hiddenCatalogIds]);

  const unifiedItems = useMemo<UnifiedMenuCardItem[]>(() => {
    const list: UnifiedMenuCardItem[] = [];

    for (const row of resolvedFlavorRows) {
      list.push({
        uid: `sabor:${row.item.id}`,
        type: "sabores",
        name: row.effectiveNome,
        active: row.effectiveAtivo && row.effectiveEmEstoque,
        row,
        searchText: [
          row.effectiveNome,
          row.effectiveDescricao,
          row.effectiveCategoriaSabor,
          row.effectiveGrupoCardapio,
          ...row.effectiveIngredientesTags,
        ]
          .join(" ")
          .toLowerCase(),
      });
    }

    for (const b of storeBordas) {
      list.push({
        uid: `borda:${b.id}`,
        type: "bordas",
        name: b.nome,
        active: Boolean(b.ativo),
        row: b,
        searchText: [
          b.nome,
          b.descricao || "",
          ...(Array.isArray(b.ingredientes_tags) ? b.ingredientes_tags : []),
        ]
          .join(" ")
          .toLowerCase(),
      });
    }

    for (const d of storeBebidas) {
      const normCat = normalizeBebidaCategory(d.categoria);
      const itemType: "bebidas" | "outros" = normCat === "Outros" ? "outros" : "bebidas";
      list.push({
        uid: `bebida:${d.id}`,
        type: itemType,
        name: d.nome,
        active: Boolean(d.ativo) && Boolean(d.em_estoque),
        row: d,
        searchText: [d.nome, d.volume || "", d.categoria || "", d.nacionalidade || ""]
          .join(" ")
          .toLowerCase(),
      });
    }

    return list;
  }, [resolvedFlavorRows, storeBordas, storeBebidas]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return unifiedItems.filter((entry) => {
      // Multi-select ON/OFF de tipo (vazio = exibe todos)
      if (selectedTypes.length > 0 && !selectedTypes.includes(entry.type)) {
        return false;
      }

      // Multi-select ON/OFF de ingredientes
      if (selectedIngredients.length > 0) {
        const matchesAnyIngredient = selectedIngredients.some((ingKey) => {
          const meta = INGREDIENT_FILTER_CHIPS.find((c) => c.key === ingKey);
          if (!meta) return false;
          return meta.keywords.some((kw) => entry.searchText.includes(kw));
        });
        if (!matchesAnyIngredient) return false;
      }

      if (q && !entry.searchText.includes(q)) {
        return false;
      }
      return true;
    });
  }, [unifiedItems, selectedTypes, selectedIngredients, search]);

  const toggleTypeChip = (key: MenuTypeFilterKey) => {
    setSelectedTypes((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const toggleIngredientChip = (key: string) => {
    setSelectedIngredients((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  // --- Persistência rápida: Toggle ON/OFF ---
  const handleToggleItem = async (entry: UnifiedMenuCardItem) => {
    const targetOwnerUid = effectiveProviderUid || user?.uid;
    if (!targetOwnerUid || !canToggleStock || busyUid) return;
    setBusyUid(entry.uid);
    setErrorMsg(null);
    const nextActive = !entry.active;

    try {
      if (entry.type === "sabores") {
        const row = entry.row;
        const payload = {
          prestador_id: targetOwnerUid,
          item_id: row.item.id,
          nome_custom: row.effectiveNome,
          descricao_custom: row.effectiveDescricao,
          preco_venda: row.effectivePreco,
          precos_tamanhos: row.effectivePrecosTamanhos,
          grupo_cardapio: row.effectiveGrupoCardapio,
          categoria_sabor: row.effectiveCategoriaSabor,
          permite_meio_a_meio: row.effectivePermiteMeioAMeio,
          ingredientes_tags: row.effectiveIngredientesTags,
          em_promocao: row.effectiveEmPromocao,
          promo_badge: row.effectivePromoBadge,
          ativo: nextActive,
          em_estoque: nextActive,
          updated_at: new Date().toISOString(),
        };
        const { error } = await supabase
          .from("prestador_pizza_cardapio_config")
          .upsert(payload, { onConflict: "prestador_id,item_id" });
        if (error) throw error;
        setConfigs((prev) => {
          const rest = prev.filter((c) => c.item_id !== row.item.id);
          return [...rest, payload];
        });
      } else if (entry.type === "bordas") {
        const { error } = await supabase
          .from("prestador_pizza_bordas")
          .update({ ativo: nextActive, updated_at: new Date().toISOString() })
          .eq("id", entry.row.id);
        if (error) throw error;
        setStoreBordas((prev) =>
          prev.map((b) => (b.id === entry.row.id ? { ...b, ativo: nextActive } : b)),
        );
      } else {
        const { error } = await supabase
          .from("prestador_pizza_bebidas")
          .update({
            ativo: nextActive,
            em_estoque: nextActive,
            updated_at: new Date().toISOString(),
          })
          .eq("id", entry.row.id);
        if (error) throw error;
        setStoreBebidas((prev) =>
          prev.map((d) =>
            d.id === entry.row.id ? { ...d, ativo: nextActive, em_estoque: nextActive } : d,
          ),
        );
      }
      setFeedback(`${entry.name}: ${nextActive ? "ON (ativo)" : "OFF (inativo)"} ✓`);
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao alterar status do item.");
    } finally {
      setBusyUid(null);
    }
  };

  // --- Abertura dos Modais Estruturados ---
  const openCreateModal = (kind: StructuredPizzaItemKind) => {
    if (!canEditPricesAndItems) return;
    setEditingResolved(null);
    setEditingBorda(null);
    setEditingBebida(null);
    setEditorMode("create");
    setEditorInitialDraft(buildEmptyStructuredDraft(kind));
    setEditorOpen(true);
  };

  const openEditOrDuplicateFlavor = (
    row: ResolvedPizzaProviderItem,
    mode: "edit" | "duplicate",
  ) => {
    if (!canEditPricesAndItems) return;
    const cfg = configs.find((c) => c.item_id === row.item.id);
    const allSizes = buildAllSizePrices(row.effectivePreco, cfg?.precos_tamanhos, sizeMultipliers);
    const availSet = new Set(row.effectiveTamanhosDisponiveis);
    setEditingResolved(mode === "edit" ? row : null);
    setEditingBorda(null);
    setEditingBebida(null);
    setEditorMode(mode);
    setEditorInitialDraft({
      kind: "sabor",
      nome: mode === "duplicate" ? `${row.effectiveNome} (Cópia)` : row.effectiveNome,
      promocao: resolvePromoOptionFromRow(row),
      categoria_sabor: row.effectiveCategoriaSabor,
      categorias_sabor: [...row.effectiveCategoriasSabor],
      ingredientes: [...row.effectiveIngredientesTags],
      descricao: row.effectiveDescricao,
      permite_meio_a_meio: row.effectivePermiteMeioAMeio,
      tamanhos_disponiveis: {
        broto: availSet.has("broto"),
        media: availSet.has("media"),
        grande: availSet.has("grande"),
        familia: availSet.has("familia"),
      },
      precos_tamanhos: {
        broto: allSizes.broto.toFixed(2).replace(".", ","),
        media: allSizes.media.toFixed(2).replace(".", ","),
        grande: allSizes.grande.toFixed(2).replace(".", ","),
        familia: allSizes.familia.toFixed(2).replace(".", ","),
      },
      preco: allSizes.grande.toFixed(2).replace(".", ","),
      volume: "",
      bebida_categoria: "Outros",
      nacionalidade: "",
    });
    setEditorOpen(true);
  };

  const openEditOrDuplicateBorda = (b: StoreBordaRow, mode: "edit" | "duplicate") => {
    if (!canEditPricesAndItems) return;
    setEditingResolved(null);
    setEditingBebida(null);
    setEditingBorda(mode === "edit" ? b : null);
    setEditorMode(mode);
    setEditorInitialDraft({
      ...buildEmptyStructuredDraft("borda"),
      nome: mode === "duplicate" ? `${b.nome} (Cópia)` : b.nome,
      ingredientes: Array.isArray(b.ingredientes_tags) ? [...b.ingredientes_tags] : [],
      descricao: b.descricao || "",
      preco: Number(b.preco || 0).toFixed(2).replace(".", ","),
    });
    setEditorOpen(true);
  };

  const openEditOrDuplicateBebida = (d: StoreBebidaRow, mode: "edit" | "duplicate") => {
    if (!canEditPricesAndItems) return;
    const normCat = normalizeBebidaCategory(d.categoria);
    const isOutros = normCat === "Outros";
    setEditingResolved(null);
    setEditingBorda(null);
    setEditingBebida(mode === "edit" ? d : null);
    setEditorMode(mode);
    setEditorInitialDraft({
      ...buildEmptyStructuredDraft(isOutros ? "outros" : "bebida"),
      nome: mode === "duplicate" ? `${d.nome} (Cópia)` : d.nome,
      descricao: d.descricao || "",
      volume: d.volume || "",
      bebida_categoria: normCat,
      nacionalidade: d.nacionalidade || "",
      preco: Number(d.preco || 0).toFixed(2).replace(".", ","),
    });
    setEditorOpen(true);
  };

  // --- Salvar dos 3 Editores Estruturados ---
  const handleSaveStructured = async (
    draft: StructuredPizzaDraft,
    computedSizes: PizzaSizePricesMap,
  ) => {
    const targetOwnerUid = effectiveProviderUid || user?.uid;
    if (!targetOwnerUid) return;
    setSavingItem(true);
    setErrorMsg(null);

    try {
      // 1) BORDA
      if (draft.kind === "borda") {
        const precoNum = parseBrlNumber(draft.preco);
        if (editorMode === "edit" && editingBorda) {
          const { error } = await supabase
            .from("prestador_pizza_bordas")
            .update({
              nome: draft.nome.trim(),
              descricao: draft.descricao.trim() || null,
              ingredientes_tags: draft.ingredientes,
              preco: precoNum,
              updated_at: new Date().toISOString(),
            })
            .eq("id", editingBorda.id);
          if (error) throw error;
        } else {
          // create OU duplicate -> SEMPRE INSERT nova linha!
          const { error } = await supabase.from("prestador_pizza_bordas").insert({
            prestador_id: targetOwnerUid,
            nome: draft.nome.trim(),
            descricao: draft.descricao.trim() || null,
            ingredientes_tags: draft.ingredientes,
            preco: precoNum,
            ativo: true,
            ordem_exibicao: (storeBordas.length + 1) * 10,
          });
          if (error) throw error;
        }
        setEditorOpen(false);
        setFeedback(
          editorMode === "duplicate"
            ? "Borda duplicada como novo item ✓"
            : "Borda salva no cardápio ✓",
        );
        await loadMenu();
        return;
      }

      // 2) BEBIDA ou OUTROS
      if (draft.kind === "bebida" || draft.kind === "outros") {
        const precoNum = parseBrlNumber(draft.preco);
        const isOutrosKind = draft.kind === "outros";
        const resolvedCat = isOutrosKind ? "Outros" : draft.bebida_categoria || "Refrigerante";
        const natValue =
          !isOutrosKind && resolvedCat === "Vinhos" ? draft.nacionalidade.trim() || null : null;
        if (editorMode === "edit" && editingBebida) {
          const { error } = await supabase
            .from("prestador_pizza_bebidas")
            .update({
              nome: draft.nome.trim(),
              descricao: isOutrosKind ? draft.descricao.trim() || null : editingBebida.descricao ?? null,
              volume: isOutrosKind ? editingBebida.volume ?? null : draft.volume.trim() || null,
              categoria: resolvedCat,
              nacionalidade: natValue,
              preco: precoNum,
              updated_at: new Date().toISOString(),
            })
            .eq("id", editingBebida.id);
          if (error) throw error;
        } else {
          // create OU duplicate -> SEMPRE INSERT nova linha!
          const { error } = await supabase.from("prestador_pizza_bebidas").insert({
            prestador_id: targetOwnerUid,
            nome: draft.nome.trim(),
            descricao: isOutrosKind ? draft.descricao.trim() || null : null,
            volume: isOutrosKind ? null : draft.volume.trim() || null,
            categoria: resolvedCat,
            nacionalidade: natValue,
            preco: precoNum,
            ativo: true,
            em_estoque: true,
            ordem_exibicao: (storeBebidas.length + 1) * 10,
          });
          if (error) throw error;
        }
        setEditorOpen(false);
        setFeedback(
          editorMode === "duplicate"
            ? `${isOutrosKind ? "Item" : "Bebida"} duplicado como novo item ✓`
            : `${isOutrosKind ? "Item salvo em Outros" : "Bebida salva no cardápio"} ✓`,
        );
        await loadMenu();
        return;
      }

      // 3) SABOR
      const primaryCat = draft.categorias_sabor?.[0] || draft.categoria_sabor;
      const allSelectedCats =
        draft.categorias_sabor && draft.categorias_sabor.length > 0
          ? draft.categorias_sabor
          : [primaryCat];
      const availableSizes = PIZZA_TAMANHOS.map((t) => t.key).filter((k) =>
        Boolean(draft.tamanhos_disponiveis?.[k]),
      );
      const legacy = mapSaborCategoriaToLegacyFields(primaryCat);
      const isPromo = draft.promocao !== "Vazio";
      const grupoCardapio = isPromo ? draft.promocao : legacy.grupo_padrao;
      const baseGrande =
        Number(computedSizes.grande || 0) ||
        Number(computedSizes.media || 0) ||
        Number(computedSizes.familia || 0) ||
        Number(computedSizes.broto || 0);

      if (editorMode === "edit" && editingResolved) {
        const payload = {
          prestador_id: targetOwnerUid,
          item_id: editingResolved.item.id,
          nome_custom: draft.nome.trim(),
          descricao_custom: draft.descricao.trim(),
          preco_venda: baseGrande,
          precos_tamanhos: computedSizes,
          tamanhos_disponiveis: availableSizes,
          grupo_cardapio: grupoCardapio,
          categoria_sabor: primaryCat,
          categorias_sabor: allSelectedCats,
          permite_meio_a_meio: draft.permite_meio_a_meio,
          ingredientes_tags: draft.ingredientes,
          em_promocao: isPromo,
          promo_badge: isPromo ? draft.promocao : null,
          ativo: editingResolved.effectiveAtivo,
          em_estoque: editingResolved.effectiveEmEstoque,
          updated_at: new Date().toISOString(),
        };
        const { error } = await supabase
          .from("prestador_pizza_cardapio_config")
          .upsert(payload, { onConflict: "prestador_id,item_id" });
        if (error) throw error;
      } else {
        // create OU duplicate -> SEMPRE INSERT nova linha em pizza_catalogo_itens + upsert config!
        const { data: created, error } = await supabase
          .from("pizza_catalogo_itens")
          .insert({
            prestador_id: targetOwnerUid,
            secao: legacy.secao,
            ingrediente_principal: legacy.ingrediente_principal,
            nome: draft.nome.trim(),
            descricao: draft.descricao.trim() || null,
            ingredientes_tags: draft.ingredientes,
            preco_sugerido: baseGrande,
            permite_meio_a_meio: draft.permite_meio_a_meio,
            ativo_padrao: true,
          })
          .select("*")
          .single();
        if (error) throw error;

        if (created?.id) {
          const { error: cfgErr } = await supabase
            .from("prestador_pizza_cardapio_config")
            .upsert(
              {
                prestador_id: targetOwnerUid,
                item_id: created.id,
                nome_custom: draft.nome.trim(),
                descricao_custom: draft.descricao.trim(),
                preco_venda: baseGrande,
                precos_tamanhos: computedSizes,
                tamanhos_disponiveis: availableSizes,
                grupo_cardapio: grupoCardapio,
                categoria_sabor: primaryCat,
                categorias_sabor: allSelectedCats,
                permite_meio_a_meio: draft.permite_meio_a_meio,
                ingredientes_tags: draft.ingredientes,
                em_promocao: isPromo,
                promo_badge: isPromo ? draft.promocao : null,
                ativo: true,
                em_estoque: true,
                updated_at: new Date().toISOString(),
              },
              { onConflict: "prestador_id,item_id" },
            );
          if (cfgErr) throw cfgErr;
        }
      }

      setEditorOpen(false);
      setFeedback(
        editorMode === "duplicate"
          ? "Sabor duplicado como novo item ✓"
          : "Sabor salvo no cardápio ✓",
      );
      await loadMenu();
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao salvar item no cardápio.");
    } finally {
      setSavingItem(false);
    }
  };

  // --- Exclusão com Modal de Confirmação Dark Gamer/Bet ---
  const handleConfirmDelete = async () => {
    const targetOwnerUid = effectiveProviderUid || user?.uid;
    if (!deleteTarget || deletingItem || !targetOwnerUid) return;
    setDeletingItem(true);
    setErrorMsg(null);

    try {
      if (deleteTarget.kind === "borda") {
        const { error } = await supabase
          .from("prestador_pizza_bordas")
          .delete()
          .eq("id", deleteTarget.id);
        if (error) throw error;
        setStoreBordas((prev) => prev.filter((b) => b.id !== deleteTarget.id));
      } else if (deleteTarget.kind === "bebida" || deleteTarget.kind === "outros") {
        const { error } = await supabase
          .from("prestador_pizza_bebidas")
          .delete()
          .eq("id", deleteTarget.id);
        if (error) throw error;
        setStoreBebidas((prev) => prev.filter((d) => d.id !== deleteTarget.id));
      } else {
        const row = deleteTarget.resolved;
        if (row?.isCustomOwn) {
          await supabase
            .from("prestador_pizza_cardapio_config")
            .delete()
            .eq("prestador_id", targetOwnerUid)
            .eq("item_id", deleteTarget.id);
          const { error } = await supabase
            .from("pizza_catalogo_itens")
            .delete()
            .eq("id", deleteTarget.id)
            .eq("prestador_id", targetOwnerUid);
          if (error) throw error;
          setCatalogItems((prev) => prev.filter((i) => i.id !== deleteTarget.id));
        } else {
          // Item do catálogo padrão UBT: desativa para esta pizzaria e remove da lista visível
          const { error } = await supabase
            .from("prestador_pizza_cardapio_config")
            .upsert(
              {
                prestador_id: targetOwnerUid,
                item_id: deleteTarget.id,
                preco_venda: row?.effectivePreco || 0,
                ativo: false,
                em_estoque: false,
                updated_at: new Date().toISOString(),
              },
              { onConflict: "prestador_id,item_id" },
            );
          if (error) throw error;
          setHiddenCatalogIds((prev) =>
            prev.includes(deleteTarget.id) ? prev : [...prev, deleteTarget.id],
          );
        }
      }
      setDeleteTarget(null);
      setFeedback(`"${deleteTarget.nome}" excluído do cardápio ✓`);
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao excluir item.");
    } finally {
      setDeletingItem(false);
    }
  };

  // --- Importar padrão UBT (Bordas / Bebidas) ---
  const handleImportDefaultBordas = async () => {
    const targetOwnerUid = effectiveProviderUid || user?.uid;
    if (!targetOwnerUid || importingKind) return;
    setImportingKind("bordas");
    setErrorMsg(null);
    try {
      const defaults = catalogItems.filter((i) => i.secao === "bordas");
      const rows = (
        defaults.length > 0
          ? defaults.map((b, idx) => ({
              prestador_id: targetOwnerUid,
              nome: b.nome,
              descricao: b.descricao || null,
              ingredientes_tags: Array.isArray(b.ingredientes_tags) ? b.ingredientes_tags : [],
              preco: Number(b.preco_sugerido || 12),
              ativo: true,
              ordem_exibicao: (idx + 1) * 10,
            }))
          : [
              { prestador_id: targetOwnerUid, nome: "Borda Catupiry", descricao: "Requeijão cremoso", ingredientes_tags: ["Catupiry"], preco: 12, ativo: true, ordem_exibicao: 10 },
              { prestador_id: targetOwnerUid, nome: "Borda Cheddar", descricao: "Cheddar cremoso", ingredientes_tags: ["Cheddar"], preco: 12, ativo: true, ordem_exibicao: 20 },
            ]
      );
      const { error } = await supabase.from("prestador_pizza_bordas").insert(rows);
      if (error) throw error;
      setFeedback(`${rows.length} bordas padrão UBT importadas ✓`);
      await loadMenu();
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao importar bordas padrão UBT.");
    } finally {
      setImportingKind(null);
    }
  };

  const handleImportDefaultBebidas = async () => {
    const targetOwnerUid = effectiveProviderUid || user?.uid;
    if (!targetOwnerUid || importingKind) return;
    setImportingKind("bebidas");
    setErrorMsg(null);
    try {
      const defaults = catalogItems.filter((i) => i.secao === "bebidas");
      const rows = (
        defaults.length > 0
          ? defaults.map((d, idx) => ({
              prestador_id: targetOwnerUid,
              nome: d.nome,
              volume: null,
              categoria: "Refrigerante",
              preco: Number(d.preco_sugerido || 14),
              ativo: true,
              em_estoque: true,
              ordem_exibicao: (idx + 1) * 10,
            }))
          : [
              { prestador_id: targetOwnerUid, nome: "Coca-Cola 2L", volume: "2L", categoria: "Refrigerante", preco: 14, ativo: true, em_estoque: true, ordem_exibicao: 10 },
              { prestador_id: targetOwnerUid, nome: "Guaraná Antarctica 2L", volume: "2L", categoria: "Refrigerante", preco: 12, ativo: true, em_estoque: true, ordem_exibicao: 20 },
            ]
      );
      const { error } = await supabase.from("prestador_pizza_bebidas").insert(rows);
      if (error) throw error;
      setFeedback(`${rows.length} bebidas padrão UBT importadas ✓`);
      await loadMenu();
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao importar bebidas padrão UBT.");
    } finally {
      setImportingKind(null);
    }
  };

  // --- Resetar Cardápio Padrão ---
  const handleConfirmResetDefault = async () => {
    const targetOwnerUid = effectiveProviderUid || user?.uid;
    if (!targetOwnerUid) return;
    setResetting(true);
    setErrorMsg(null);
    try {
      const { error: delCfgErr } = await supabase
        .from("prestador_pizza_cardapio_config")
        .delete()
        .eq("prestador_id", targetOwnerUid);
      if (delCfgErr) throw delCfgErr;

      const { error: delOwnErr } = await supabase
        .from("pizza_catalogo_itens")
        .delete()
        .eq("prestador_id", targetOwnerUid);
      if (delOwnErr) throw delOwnErr;

      setHiddenCatalogIds([]);
      setShowResetModal(false);
      setFeedback("Cardápio restaurado para a configuração padrão ✓");
      await loadMenu();
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao resetar cardápio padrão.");
    } finally {
      setResetting(false);
    }
  };

  const showImportBordasBanner =
    canEditPricesAndItems &&
    storeBordas.length === 0 &&
    (selectedTypes.length === 0 || selectedTypes.includes("bordas"));
  const showImportBebidasBanner =
    canEditPricesAndItems &&
    storeBebidas.length === 0 &&
    (selectedTypes.length === 0 || selectedTypes.includes("bebidas"));

  const defaultPizzaImportCatalog = useMemo<DefaultCatalogCandidate[]>(() => {
    const list: DefaultCatalogCandidate[] = [];
    for (const c of catalogItems) {
      if (c.prestador_id) continue;
      list.push({
        id: c.id,
        nome: c.nome,
        tipo_item:
          c.secao === "bordas" ? "borda" : c.secao === "bebidas" ? "bebida" : "sabor",
        categoria: c.secao,
        descricao: c.descricao ?? null,
        preco_sugerido: Number(c.preco_sugerido || 0),
      });
    }
    return list;
  }, [catalogItems]);

  const handleApplyPizzaSmartImport = async (
    selectedItems: MatchedImportedMenuItem[],
  ): Promise<{ matchedSaved: number; newSaved: number }> => {
    const targetOwnerUid = effectiveProviderUid || user?.uid;
    if (!targetOwnerUid) throw new Error("Sessão da pizzaria não identificada.");

    let matchedSaved = 0;
    let newSaved = 0;
    const nowIso = new Date().toISOString();

    for (const item of selectedItems) {
      const cleanName = item.nome.trim();
      if (!cleanName) continue;

      if (item.tipo_item === "borda") {
        const price = Number(item.preco_unico ?? item.preco_grande ?? 0);
        const { error } = await supabase.from("prestador_pizza_bordas").insert({
          prestador_id: targetOwnerUid,
          nome: cleanName,
          descricao: item.descricao.trim() || null,
          preco: Number(price.toFixed(2)),
          ativo: true,
          ordem_exibicao: 99,
        });
        if (error) throw error;
        newSaved++;
        continue;
      }

      if (item.tipo_item === "bebida" || item.tipo_item === "outro") {
        const price = Number(item.preco_unico ?? item.preco_grande ?? 0);
        const cat =
          item.tipo_item === "outro"
            ? "Outros"
            : item.categoria.trim() || "Refrigerante";
        const { error } = await supabase.from("prestador_pizza_bebidas").insert({
          prestador_id: targetOwnerUid,
          nome: cleanName,
          descricao: item.descricao.trim() || null,
          volume: item.volume.trim() || null,
          categoria: cat,
          preco: Number(price.toFixed(2)),
          ativo: true,
          em_estoque: true,
          ordem_exibicao: 99,
        });
        if (error) throw error;
        newSaved++;
        continue;
      }

      // Sabor de pizza (Match Padrão ou Novo Sabor customizado)
      const precosTamanhos: PizzaSizePricesMap = {};
      const tamanhosDisp: PizzaTamanhoKey[] = [];
      const candidatesSizes: ReadonlyArray<{ key: PizzaTamanhoKey; val: number | null }> = [
        { key: "broto", val: item.preco_broto },
        { key: "media", val: item.preco_media },
        { key: "grande", val: item.preco_grande },
        { key: "familia", val: item.preco_familia },
      ];
      for (const s of candidatesSizes) {
        if (s.val !== null && s.val > 0) {
          precosTamanhos[s.key] = Number(s.val.toFixed(2));
          tamanhosDisp.push(s.key);
        }
      }
      const fallbackMain =
        precosTamanhos.grande ??
        precosTamanhos.media ??
        precosTamanhos.familia ??
        precosTamanhos.broto ??
        Number(item.preco_unico ?? 0);
      if (tamanhosDisp.length === 0 && fallbackMain > 0) {
        precosTamanhos.grande = Number(fallbackMain.toFixed(2));
        tamanhosDisp.push("grande");
      }

      if (item.status === "MATCH_PADRAO" && item.matchedCatalogId) {
        const { error } = await supabase.from("prestador_pizza_cardapio_config").upsert(
          {
            prestador_id: targetOwnerUid,
            item_id: item.matchedCatalogId,
            preco_venda: Number(fallbackMain.toFixed(2)),
            precos_tamanhos: precosTamanhos,
            tamanhos_disponiveis: tamanhosDisp.length > 0 ? tamanhosDisp : ["broto", "grande"],
            descricao_custom: item.descricao.trim() || null,
            ativo: true,
            em_estoque: true,
            updated_at: nowIso,
          },
          { onConflict: "prestador_id,item_id" },
        );
        if (error) throw error;
        matchedSaved++;
      } else {
        const catLower = item.categoria.toLowerCase();
        const secao = catLower.includes("doce")
          ? "doces"
          : catLower.includes("veg")
            ? "vegetarianas"
            : catLower.includes("especi")
              ? "especiais"
              : "tradicionais";
        const ingPrincipal =
          secao === "doces" ? "doces" : secao === "vegetarianas" ? "vegetais" : "queijos";

        const { data: inserted, error: insErr } = await supabase
          .from("pizza_catalogo_itens")
          .insert({
            prestador_id: targetOwnerUid,
            secao,
            ingrediente_principal: ingPrincipal,
            nome: cleanName,
            descricao: item.descricao.trim() || null,
            preco_sugerido: Number(fallbackMain.toFixed(2)),
            permite_meio_a_meio: true,
            ativo_padrao: true,
            ordem: 99,
          })
          .select("id")
          .single();
        if (insErr || !inserted?.id) {
          throw insErr || new Error(`Falha ao cadastrar novo sabor "${cleanName}".`);
        }

        const { error: cfgErr } = await supabase.from("prestador_pizza_cardapio_config").upsert(
          {
            prestador_id: targetOwnerUid,
            item_id: inserted.id,
            nome_custom: cleanName,
            descricao_custom: item.descricao.trim() || null,
            preco_venda: Number(fallbackMain.toFixed(2)),
            precos_tamanhos: precosTamanhos,
            tamanhos_disponiveis: tamanhosDisp.length > 0 ? tamanhosDisp : ["broto", "grande"],
            ativo: true,
            em_estoque: true,
            updated_at: nowIso,
          },
          { onConflict: "prestador_id,item_id" },
        );
        if (cfgErr) throw cfgErr;
        newSaved++;
      }
    }

    setFeedback(
      `Importação concluída: ${matchedSaved} do Padrão + ${newSaved} novos salvos ✓`,
    );
    await loadMenu();
    return { matchedSaved, newSaved };
  };

  return (
    <div
      data-testid="prestador-pizza-cardapio-page"
      className="min-h-dvh overflow-y-auto bg-[#09090B] text-white font-sans px-4 sm:px-5 pt-12 pb-28 pb-[calc(7rem+env(safe-area-inset-bottom))]"
    >
      <div className="max-w-xl mx-auto space-y-4">
        {/* Header limpo com respiro superior para não colidir com Informar problemas */}
        <header className="flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Voltar"
              onClick={() => navigate(backPath)}
              className="w-10 h-10 rounded-full bg-[#121215] border border-zinc-800 flex items-center justify-center text-white cursor-pointer shrink-0"
            >
              <ArrowLeft size={18} />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Pizza size={15} className="text-[#00E676] shrink-0" />
                <h1 className="font-display text-lg font-extrabold text-white m-0 truncate">
                  Cardápio da Pizzaria
                </h1>
              </div>
              <p className="text-[11px] text-zinc-400 m-0">
                {unifiedItems.length} itens · sincronizado em tempo real
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {canEditPricesAndItems && (
              <button
                type="button"
                data-testid="pizza-reset-menu-btn"
                onClick={() => setShowResetModal(true)}
                title="Restaurar cardápio padrão UBT"
                className="h-9 px-3 rounded-xl bg-[#121215] hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <RotateCcw size={13} />
                <span className="hidden sm:inline">Padrão</span>
              </button>
            )}
            <HmlHeaderAvatarButton />
          </div>
        </header>

        {/* Feedback / Erro */}
        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl bg-rose-500/15 border border-rose-500/40 px-3.5 py-2.5 text-xs text-rose-200 flex items-center gap-2"
          >
            <AlertTriangle size={14} className="shrink-0 text-rose-400" />
            <span>{errorMsg}</span>
          </div>
        )}
        {feedback && (
          <div
            data-testid="pizza-menu-feedback"
            className="rounded-xl bg-[#00E676]/12 border border-[#00E676]/40 px-3.5 py-2 text-xs text-[#00E676] font-semibold"
          >
            {feedback}
          </div>
        )}

        {/* 1. 4 BOTÕES DE CRIAÇÃO POR TIPO (font-sans limpa, peso médio/semibold, grid 2x2 mobile / 4 col desktop) */}
        {canEditPricesAndItems && (
          <div
            data-testid="pizza-create-buttons-grid"
            className="grid grid-cols-2 sm:grid-cols-4 gap-2"
          >
            <button
              type="button"
              data-testid="pizza-add-sabor-btn"
              onClick={() => openCreateModal("sabor")}
              className="h-10 rounded-xl bg-[#00E676] hover:bg-[#00c853] text-[#09090B] font-sans text-xs font-semibold border-0 flex items-center justify-center gap-1.5 cursor-pointer shadow-[0_4px_14px_rgba(0,230,118,0.2)]"
            >
              <Plus size={14} />
              <span>Sabor</span>
            </button>
            <button
              type="button"
              data-testid="pizza-add-borda-btn"
              onClick={() => openCreateModal("borda")}
              className="h-10 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-sans text-xs font-semibold border-0 flex items-center justify-center gap-1.5 cursor-pointer shadow-[0_4px_14px_rgba(245,158,11,0.18)]"
            >
              <Plus size={14} />
              <span>Borda</span>
            </button>
            <button
              type="button"
              data-testid="pizza-add-bebida-btn"
              onClick={() => openCreateModal("bebida")}
              className="h-10 rounded-xl bg-sky-400 hover:bg-sky-300 text-zinc-950 font-sans text-xs font-semibold border-0 flex items-center justify-center gap-1.5 cursor-pointer shadow-[0_4px_14px_rgba(56,189,248,0.18)]"
            >
              <Plus size={14} />
              <span>Bebidas</span>
            </button>
            <button
              type="button"
              data-testid="pizza-add-outros-btn"
              onClick={() => openCreateModal("outros")}
              className="h-10 rounded-xl bg-violet-400 hover:bg-violet-300 text-zinc-950 font-sans text-xs font-semibold border-0 flex items-center justify-center gap-1.5 cursor-pointer shadow-[0_4px_14px_rgba(167,139,250,0.18)]"
            >
              <Plus size={14} />
              <span>Outros</span>
            </button>
          </div>
        )}

        {/* Ação de destaque: Importar Cardápio (Foto IA ou Planilha Excel/CSV) */}
        {canEditPricesAndItems && (
          <button
            type="button"
            data-testid="pizza-smart-import-btn"
            onClick={() => setShowSmartImportModal(true)}
            className="w-full py-2.5 px-3.5 rounded-xl bg-gradient-to-r from-[#00E676]/15 via-[#121215] to-amber-400/15 hover:border-[#00E676]/60 border border-[#00E676]/35 text-white font-sans text-xs font-bold flex items-center justify-between gap-2 cursor-pointer transition"
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <Camera size={15} className="text-[#00E676] shrink-0" />
              <span className="truncate">Importar Cardápio (Foto ou Excel)</span>
            </span>
            <span className="px-2 py-0.5 rounded-full bg-[#00E676]/20 text-[#00E676] text-[10px] font-extrabold shrink-0">
              IA + XLSX
            </span>
          </button>
        )}

        {/* 2. CHIPS DE TIPO MULTI-SELECT ON/OFF (Sem chip "Todos") */}
        <div
          data-testid="pizza-type-filter-bar"
          className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5"
        >
          {MENU_TYPE_CHIPS.map((chip) => {
            const active = selectedTypes.includes(chip.key);
            return (
              <button
                key={chip.key}
                type="button"
                data-testid={`pizza-type-chip-${chip.key}`}
                aria-pressed={active}
                onClick={() => toggleTypeChip(chip.key)}
                className={`h-9 px-3.5 rounded-full text-xs font-extrabold border whitespace-nowrap transition-all cursor-pointer shrink-0 ${
                  active
                    ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                    : "bg-[#121215] text-zinc-300 border-zinc-800 hover:border-zinc-600"
                }`}
              >
                {chip.label}
              </button>
            );
          })}
          {selectedTypes.length > 0 && (
            <button
              type="button"
              onClick={() => setSelectedTypes([])}
              className="h-9 px-2.5 rounded-full text-[11px] font-semibold text-zinc-400 hover:text-white bg-transparent border-0 cursor-pointer shrink-0"
            >
              Limpar
            </button>
          )}
        </div>

        {/* 3. FILTRO DE INGREDIENTES (CHIPS ON/OFF COM ÍCONE + TEXTO) */}
        <div
          data-testid="pizza-ingredient-chips-bar"
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
        >
          {INGREDIENT_FILTER_CHIPS.map((chip) => {
            const active = selectedIngredients.includes(chip.key);
            return (
              <button
                key={chip.key}
                type="button"
                data-testid={`pizza-ing-filter-${chip.key}`}
                aria-pressed={active}
                onClick={() => toggleIngredientChip(chip.key)}
                className={`h-8 px-3 rounded-xl text-[11px] font-bold border whitespace-nowrap inline-flex items-center gap-1.5 transition-all cursor-pointer shrink-0 ${
                  active
                    ? "bg-amber-400/20 border-amber-400 text-amber-300"
                    : "bg-[#121215] border-zinc-800 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <span>{chip.emoji}</span>
                <span>{chip.label}</span>
              </button>
            );
          })}
        </div>

        {/* 4. BOTÃO "MOSTRAR" (SELETOR DE DENSIDADE EM font-sans LIMPA + PESO REDUZIDO) */}
        <div
          data-testid="pizza-display-mode-selector"
          className="rounded-xl bg-[#121215] border border-zinc-800 p-2 flex items-center justify-between gap-2 font-sans"
        >
          <span
            data-testid="pizza-display-mode-label"
            className="font-sans text-xs font-medium text-zinc-300 inline-flex items-center gap-1.5 pl-1 shrink-0"
          >
            <Eye size={13} className="text-[#00E676]" />
            <span>Mostrar</span>
          </span>
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {DISPLAY_MODE_OPTIONS.map((opt) => {
              const active = displayMode === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  data-testid={`pizza-display-mode-${opt.key}`}
                  aria-pressed={active}
                  onClick={() => {
                    setDisplayMode(opt.key);
                    setExpandedCardUids({});
                  }}
                  className={`h-7 px-2.5 rounded-lg font-sans text-[11px] font-medium whitespace-nowrap border transition-all cursor-pointer shrink-0 ${
                    active
                      ? "bg-[#00E676] text-[#09090B] border-[#00E676] font-semibold"
                      : "bg-[#09090B] text-zinc-400 border-zinc-800 hover:text-white"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 5. INPUT DE BUSCA — ÚLTIMO ITEM IMEDIATAMENTE ANTES DA LISTA DE CARDS */}
        <div className="relative" data-testid="pizza-menu-search-container">
          <Search size={15} className="text-zinc-500 absolute left-3.5 top-3" />
          <input
            type="text"
            data-testid="pizza-menu-search-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar sabor, borda, bebida ou ingrediente..."
            className="w-full h-11 pl-10 pr-4 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-xs font-medium text-white placeholder:text-zinc-500 outline-none"
          />
        </div>

        {/* Atalhos discretos para importar padrão UBT quando Bordas ou Bebidas estiverem vazias */}
        {(showImportBordasBanner || showImportBebidasBanner) && !loading && (
          <div className="flex flex-wrap gap-2">
            {showImportBordasBanner && (
              <button
                type="button"
                data-testid="pizza-import-default-bordas-btn"
                disabled={importingKind !== null}
                onClick={() => void handleImportDefaultBordas()}
                className="flex-1 min-w-[150px] h-9 px-3 rounded-xl bg-[#121215] hover:bg-zinc-900 border border-amber-400/35 text-amber-300 text-[11px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {importingKind === "bordas" ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Download size={13} />
                )}
                <span>Importar bordas padrão</span>
              </button>
            )}
            {showImportBebidasBanner && (
              <button
                type="button"
                data-testid="pizza-import-default-bebidas-btn"
                disabled={importingKind !== null}
                onClick={() => void handleImportDefaultBebidas()}
                className="flex-1 min-w-[150px] h-9 px-3 rounded-xl bg-[#121215] hover:bg-zinc-900 border border-sky-400/35 text-sky-300 text-[11px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {importingKind === "bebidas" ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Download size={13} />
                )}
                <span>Importar bebidas padrão</span>
              </button>
            )}
          </div>
        )}

        {/* 6. LISTA DE CARDS */}
        {loading ? (
          <div className="py-12 flex flex-col items-center justify-center gap-2 text-zinc-400 text-xs">
            <Loader2 size={20} className="animate-spin text-[#00E676]" />
            <span>Carregando cardápio...</span>
          </div>
        ) : filteredItems.length === 0 ? (
          <div
            data-testid="pizza-menu-empty-state"
            className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 text-center space-y-2"
          >
            <p className="text-sm font-bold text-white m-0">Nenhum item encontrado</p>
            <p className="text-xs text-zinc-400 m-0">
              Ajuste os filtros acima ou use os botões <strong>+ Sabor</strong>,{" "}
              <strong>+ Borda</strong> ou <strong>+ Bebidas</strong> para cadastrar.
            </p>
          </div>
        ) : (
          <div data-testid="pizza-menu-cards-list" className="space-y-2.5">
            {filteredItems.map((entry) => {
              const isBusy = busyUid === entry.uid;
              const isSabor = entry.type === "sabores";
              const isBorda = entry.type === "bordas";
              const isBebida = entry.type === "bebidas" || entry.type === "outros";
              const isCompactMode = displayMode === "resumido";
              const isExpanded = !isCompactMode || Boolean(expandedCardUids[entry.uid]);
              const showBadges = true;
              const showDetails = isExpanded;
              const showFullActions = isExpanded;

              return (
                <article
                  key={entry.uid}
                  data-testid={`pizza-menu-card-${entry.uid}`}
                  className={`rounded-2xl bg-[#121215] border p-3.5 flex items-stretch justify-between gap-3 transition-all ${
                    entry.active
                      ? "border-zinc-800"
                      : "border-zinc-800/60 opacity-65"
                  }`}
                >
                  {/* Conteúdo à esquerda conforme o modo de exibição / accordion */}
                  <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                    <div className="space-y-1.5">
                      <h3
                        data-testid={`pizza-card-title-${entry.uid}`}
                        className="font-sans text-sm font-semibold text-white m-0 leading-snug break-words"
                      >
                        {entry.name}
                      </h3>

                      {/* Labels / Badges (Completo, Resumido ou quando expandido via accordion) */}
                      {showBadges && (
                        <div
                          data-testid={`pizza-card-badges-${entry.uid}`}
                          className="flex flex-wrap items-center gap-1"
                        >
                          {isSabor && (
                            <>
                              {entry.row.effectiveEmPromocao && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-400/20 border border-amber-400/50 text-amber-300 text-[10px] font-bold">
                                  🔥 {entry.row.effectivePromoBadge || entry.row.effectiveGrupoCardapio}
                                </span>
                              )}
                              {entry.row.effectiveCategoriasSabor.map((cat) => (
                                <span
                                  key={cat}
                                  className="px-1.5 py-0.5 rounded bg-[#00E676]/15 border border-[#00E676]/35 text-[#00E676] text-[10px] font-semibold"
                                >
                                  {cat}
                                </span>
                              ))}
                              {entry.row.effectivePermiteMeioAMeio && (
                                <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-400/35 text-sky-300 text-[10px] font-semibold">
                                  ½ Meio a meio
                                </span>
                              )}
                            </>
                          )}
                          {isBorda && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-400/15 border border-amber-400/35 text-amber-300 text-[10px] font-semibold inline-flex items-center gap-1">
                              <Sparkles size={10} />
                              Borda
                            </span>
                          )}
                          {isBebida && (
                            <>
                              <span
                                className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold inline-flex items-center gap-1 ${
                                  entry.type === "outros"
                                    ? "bg-violet-500/15 border-violet-400/35 text-violet-300"
                                    : "bg-sky-500/15 border-sky-400/35 text-sky-300"
                                }`}
                              >
                                {entry.type === "outros" ? (
                                  <Package size={10} />
                                ) : (
                                  <CupSoda size={10} />
                                )}
                                {normalizeBebidaCategory(entry.row.categoria)}
                              </span>
                              {entry.row.volume && (
                                <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 text-[10px] font-mono font-semibold">
                                  {entry.row.volume}
                                </span>
                              )}
                              {entry.row.nacionalidade && (
                                <span className="px-1.5 py-0.5 rounded bg-purple-500/20 border border-purple-400/40 text-purple-200 text-[10px] font-semibold">
                                  🍷 {entry.row.nacionalidade}
                                </span>
                              )}
                            </>
                          )}
                        </div>
                      )}

                      {/* Resumo compacto de Preço Bruto / Líquido no modo Card resumido (recolhido) */}
                      {!showDetails && (
                        <div
                          data-testid={`pizza-card-compact-price-${entry.uid}`}
                          className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono pt-0.5"
                        >
                          {isSabor ? (() => {
                            const effectiveSizes = entry.row.effectiveTamanhosDisponiveis;
                            const visibleKeys =
                              storeTamanhosAtivos && storeTamanhosAtivos.length > 0
                                ? effectiveSizes.filter((k) => storeTamanhosAtivos.includes(k))
                                : effectiveSizes;
                            const finalKeys = visibleKeys.length > 0 ? visibleKeys : effectiveSizes;
                            const refKey = finalKeys.includes("grande")
                              ? "grande"
                              : finalKeys[0] || "grande";
                            const refGross = Number(
                              entry.row.effectivePrecosTamanhos[refKey] ?? entry.row.effectivePreco ?? 0,
                            );
                            const refNet = grossToNetPrice(refGross, split.ubtTotalFeePercent);
                            const sizeMeta = PIZZA_TAMANHOS.find((s) => s.key === refKey);
                            return (
                              <>
                                <span className="text-zinc-400 text-[10px]">
                                  {sizeMeta?.label || "Grande"}:
                                </span>
                                <span className="font-bold text-[#00E676]">
                                  {formatBrl(refGross)}
                                </span>
                                <span
                                  data-testid={`pizza-card-compact-net-${entry.uid}`}
                                  className="text-[10px] font-semibold text-emerald-300"
                                >
                                  Líq. {formatBrl(refNet)}
                                </span>
                              </>
                            );
                          })() : (
                            <>
                              <span className="font-bold text-[#00E676]">
                                {formatBrl(entry.row.preco)}
                              </span>
                              <span
                                data-testid={`pizza-card-compact-net-${entry.uid}`}
                                className="text-[10px] font-semibold text-emerald-300"
                              >
                                Líq.{" "}
                                {formatBrl(
                                  grossToNetPrice(
                                    Number(entry.row.preco || 0),
                                    split.ubtTotalFeePercent,
                                  ),
                                )}
                              </span>
                            </>
                          )}
                        </div>
                      )}

                      {/* Descrição + Valores (Card completo ou quando expandido via accordion) */}
                      {showDetails && (
                        <div
                          data-testid={`pizza-card-details-${entry.uid}`}
                          className="space-y-1.5 pt-0.5"
                        >
                          {isSabor && (
                            <>
                              {entry.row.effectiveDescricao && (
                                <p className="text-[11px] text-zinc-400 m-0 leading-relaxed">
                                  {entry.row.effectiveDescricao}
                                </p>
                              )}
                              <div className="flex flex-wrap gap-1.5 pt-1">
                                {(() => {
                                  const effectiveSizes = entry.row.effectiveTamanhosDisponiveis;
                                  const visibleKeys =
                                    storeTamanhosAtivos && storeTamanhosAtivos.length > 0
                                      ? effectiveSizes.filter((k) => storeTamanhosAtivos.includes(k))
                                      : effectiveSizes;
                                  const finalKeys =
                                    visibleKeys.length > 0 ? visibleKeys : effectiveSizes;
                                  return PIZZA_TAMANHOS.filter((sz) =>
                                    finalKeys.includes(sz.key),
                                  ).map((sz) => {
                                    const sizeGross = Number(
                                      entry.row.effectivePrecosTamanhos[sz.key] || 0,
                                    );
                                    const sizeNet = grossToNetPrice(
                                      sizeGross,
                                      split.ubtTotalFeePercent,
                                    );
                                    return (
                                      <div
                                        key={sz.key}
                                        data-testid={`pizza-card-size-${entry.row.item.id}-${sz.key}`}
                                        className="flex-1 min-w-[78px] rounded-lg bg-[#09090B] border border-zinc-800/90 px-2 py-1"
                                      >
                                        <span className="text-[9px] text-zinc-500 block">
                                          {sz.label}
                                        </span>
                                        <span className="font-mono text-[11px] font-bold text-[#00E676] block">
                                          {formatBrl(sizeGross)}
                                        </span>
                                        <span
                                          data-testid={`pizza-card-size-net-${entry.row.item.id}-${sz.key}`}
                                          className="font-mono text-[9px] font-semibold text-emerald-300/90 block"
                                        >
                                          Líq. {formatBrl(sizeNet)}
                                        </span>
                                      </div>
                                    );
                                  });
                                })()}
                              </div>
                              <p
                                data-testid={`pizza-suggested-price-${entry.row.item.id}`}
                                className="text-[10px] text-zinc-500 m-0 font-mono"
                              >
                                Sugerido: {formatBrl(entry.row.item.preco_sugerido)} · Líq.{" "}
                                {formatBrl(
                                  grossToNetPrice(
                                    Number(entry.row.item.preco_sugerido || 0),
                                    split.ubtTotalFeePercent,
                                  ),
                                )}
                              </p>
                            </>
                          )}

                          {isBorda && (
                            <>
                              {entry.row.descricao && (
                                <p className="text-[11px] text-zinc-400 m-0 leading-relaxed">
                                  {entry.row.descricao}
                                </p>
                              )}
                              <div className="flex flex-wrap items-baseline gap-2">
                                <p className="font-mono text-xs font-bold text-[#00E676] m-0">
                                  {formatBrl(entry.row.preco)}
                                </p>
                                <span
                                  data-testid={`pizza-card-net-${entry.uid}`}
                                  className="font-mono text-[10px] font-semibold text-emerald-300"
                                >
                                  Líq.{" "}
                                  {formatBrl(
                                    grossToNetPrice(
                                      Number(entry.row.preco || 0),
                                      split.ubtTotalFeePercent,
                                    ),
                                  )}
                                </span>
                              </div>
                            </>
                          )}

                          {isBebida && (
                            <>
                              {entry.row.descricao && (
                                <p className="text-[11px] text-zinc-400 m-0 leading-relaxed">
                                  {entry.row.descricao}
                                </p>
                              )}
                              <div className="flex flex-wrap items-baseline gap-2">
                                <p className="font-mono text-xs font-bold text-[#00E676] m-0">
                                  {formatBrl(entry.row.preco)}
                                </p>
                                <span
                                  data-testid={`pizza-card-net-${entry.uid}`}
                                  className="font-mono text-[10px] font-semibold text-emerald-300"
                                >
                                  Líq.{" "}
                                  {formatBrl(
                                    grossToNetPrice(
                                      Number(entry.row.preco || 0),
                                      split.ubtTotalFeePercent,
                                    ),
                                  )}
                                </span>
                              </div>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Coluna vertical à direita:
                      - Card completo: ON/OFF + Editar + Duplicar + Excluir
                      - Card resumido / simples: APENAS ON/OFF + botão accordion (expandir revela Editar/Duplicar/Excluir inline) */}
                  {(canToggleStock || canEditPricesAndItems || isCompactMode) && (
                    <div
                      data-testid={`pizza-card-actions-${entry.uid}`}
                      className="w-[92px] shrink-0 flex flex-col gap-1.5 justify-center border-l border-zinc-800/80 pl-2.5"
                    >
                      {/* a) ON / OFF explícito */}
                      {canToggleStock && (
                        <button
                          type="button"
                          data-testid={`pizza-item-toggle-${entry.uid}`}
                          disabled={isBusy}
                          onClick={() => void handleToggleItem(entry)}
                          className={`w-full h-7 rounded-lg text-[10px] font-mono font-bold border flex items-center justify-center gap-1 cursor-pointer transition-all disabled:opacity-50 ${
                            entry.active
                              ? "bg-[#00E676]/20 border-[#00E676] text-[#00E676]"
                              : "bg-zinc-900 border-zinc-700 text-zinc-400"
                          }`}
                        >
                          {isBusy ? (
                            <Loader2 size={11} className="animate-spin" />
                          ) : (
                            <>
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  entry.active ? "bg-[#00E676]" : "bg-zinc-500"
                                }`}
                              />
                              <span>{entry.active ? "ON" : "OFF"}</span>
                            </>
                          )}
                        </button>
                      )}

                      {/* Ícone de expandir card (accordion) nos modos Card resumido e Card simples */}
                      {isCompactMode && (
                        <button
                          type="button"
                          data-testid={`pizza-card-expand-${entry.uid}`}
                          aria-expanded={isExpanded}
                          aria-label={isExpanded ? "Recolher card" : "Expandir card"}
                          onClick={() =>
                            setExpandedCardUids((prev) => ({
                              ...prev,
                              [entry.uid]: !prev[entry.uid],
                            }))
                          }
                          className="w-full h-7 rounded-lg bg-[#09090B] hover:bg-zinc-800 border border-zinc-700 text-zinc-300 text-[10px] font-sans font-medium flex items-center justify-center gap-1 cursor-pointer"
                        >
                          {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                          <span>{isExpanded ? "Fechar" : "Abrir"}</span>
                        </button>
                      )}

                      {/* b) Editar (visível no Card completo ou quando expandido) */}
                      {showFullActions && canEditPricesAndItems && (
                        <button
                          type="button"
                          data-testid={`pizza-item-edit-${entry.uid}`}
                          onClick={() => {
                            if (isSabor) openEditOrDuplicateFlavor(entry.row, "edit");
                            else if (isBorda) openEditOrDuplicateBorda(entry.row, "edit");
                            else openEditOrDuplicateBebida(entry.row, "edit");
                          }}
                          className="w-full h-7 rounded-lg bg-[#09090B] hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[10px] font-sans font-medium flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Edit3 size={11} />
                          <span>Editar</span>
                        </button>
                      )}

                      {/* c) Duplicar */}
                      {showFullActions && canEditPricesAndItems && (
                        <button
                          type="button"
                          data-testid={`pizza-item-duplicate-${entry.uid}`}
                          onClick={() => {
                            if (isSabor) openEditOrDuplicateFlavor(entry.row, "duplicate");
                            else if (isBorda) openEditOrDuplicateBorda(entry.row, "duplicate");
                            else openEditOrDuplicateBebida(entry.row, "duplicate");
                          }}
                          className="w-full h-7 rounded-lg bg-[#09090B] hover:bg-zinc-800 border border-zinc-700 text-zinc-300 text-[10px] font-sans font-medium flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Copy size={11} />
                          <span>Duplicar</span>
                        </button>
                      )}

                      {/* d) Excluir */}
                      {showFullActions && canEditPricesAndItems && (
                        <button
                          type="button"
                          data-testid={`pizza-item-delete-${entry.uid}`}
                          onClick={() =>
                            setDeleteTarget({
                              kind: isSabor
                                ? "sabor"
                                : isBorda
                                  ? "borda"
                                  : entry.type === "outros"
                                    ? "outros"
                                    : "bebida",
                              id: isSabor ? entry.row.item.id : entry.row.id,
                              nome: entry.name,
                              resolved: isSabor ? entry.row : undefined,
                            })
                          }
                          className="w-full h-7 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/35 text-rose-300 text-[10px] font-sans font-medium flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Trash2 size={11} />
                          <span>Excluir</span>
                        </button>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Editor Estruturado Unificado (Sabor / Borda / Bebida) */}
      <PizzaStructuredItemModal
        open={editorOpen}
        mode={editorMode}
        initialDraft={editorInitialDraft}
        saving={savingItem}
        onClose={() => !savingItem && setEditorOpen(false)}
        onSave={handleSaveStructured}
      />

      {/* Modal de Confirmação de Exclusão (Dark Gamer/Bet customizado) */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="pizza-delete-confirm-modal"
          className="fixed inset-0 z-[1750] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !deletingItem && setDeleteTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-[#121215] border border-rose-500/40 p-5 space-y-4 shadow-2xl"
          >
            <div className="space-y-1.5">
              <h3 className="font-display text-base font-extrabold text-white m-0">
                Excluir {deleteTarget.nome}?
              </h3>
              <p className="text-xs text-zinc-400 m-0 leading-relaxed">
                Este item deixará de aparecer no seu cardápio para os clientes. Você poderá
                cadastrá-lo novamente quando quiser.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                data-testid="pizza-delete-cancel-btn"
                disabled={deletingItem}
                onClick={() => setDeleteTarget(null)}
                className="h-9 px-4 rounded-xl bg-zinc-900 border border-zinc-700 text-zinc-200 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="pizza-delete-confirm-btn"
                disabled={deletingItem}
                onClick={() => void handleConfirmDelete()}
                className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold border-0 inline-flex items-center gap-1.5 cursor-pointer"
              >
                {deletingItem && <Loader2 size={13} className="animate-spin" />}
                <span>Sim, excluir</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Resetar Cardápio Padrão (Dark Gamer/Bet customizado) */}
      {showResetModal && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="pizza-reset-modal"
          className="fixed inset-0 z-[1750] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !resetting && setShowResetModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4 shadow-2xl"
          >
            <div className="space-y-1.5">
              <h3 className="font-display text-base font-extrabold text-white m-0">
                Restaurar cardápio padrão?
              </h3>
              <p className="text-xs text-zinc-400 m-0 leading-relaxed">
                Isso limpa customizações e sabores próprios desta loja, voltando ao catálogo padrão
                UBT.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={resetting}
                onClick={() => setShowResetModal(false)}
                className="h-9 px-4 rounded-xl bg-zinc-900 border border-zinc-700 text-zinc-200 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="pizza-confirm-reset-btn"
                disabled={resetting}
                onClick={() => void handleConfirmResetDefault()}
                className="h-9 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-extrabold border-0 inline-flex items-center gap-1.5 cursor-pointer"
              >
                {resetting && <Loader2 size={13} className="animate-spin" />}
                <span>Restaurar Padrão</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Importação Inteligente (Foto IA ou Planilha Excel/CSV) */}
      <MenuSmartImportModal
        open={showSmartImportModal}
        vertical="pizzas"
        defaultCatalog={defaultPizzaImportCatalog}
        onClose={() => setShowSmartImportModal(false)}
        onApplyImport={handleApplyPizzaSmartImport}
      />
    </div>
  );
}
