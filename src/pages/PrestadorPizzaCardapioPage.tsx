import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Copy,
  CupSoda,
  Download,
  Edit3,
  Flame,
  Loader2,
  Pizza,
  Plus,
  RotateCcw,
  Search,
  Trash2,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { resolveOperationalProviderScope } from "@/lib/establishmentProviderScope";
import {
  PIZZA_INGREDIENTES_PRINCIPAIS,
  PIZZA_INGREDIENTE_LABELS,
  PIZZA_SECOES,
  PIZZA_TAMANHOS,
  buildAllSizePrices,
  filterAndSortPizzas,
  formatBrl,
  isPizzaFlavorSecao,
  isPromoGrupoCardapio,
  mergePizzaProviderMenu,
  type PizzaCardapioConfigRow,
  type PizzaCatalogItem,
  type PizzaIngredientePrincipalKey,
  type PizzaSecaoKey,
  type PizzaSizePricesMap,
  type PizzaTamanhoKey,
  type ResolvedPizzaProviderItem,
} from "@/lib/pizzasCatalog";
import {
  PizzaMenuWizardModal,
  type PizzaWizardDraft,
  type PizzaWizardKind,
} from "@/components/menu/PizzaMenuWizardModal";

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
  preco: number;
  ativo: boolean;
  ordem_exibicao: number;
}

interface StoreBebidaRow {
  id: string;
  prestador_id: string;
  nome: string;
  volume: string | null;
  categoria: string | null;
  preco: number;
  ativo: boolean;
  em_estoque: boolean;
  ordem_exibicao: number;
}

function buildEmptyPizzaStoreDraft(
  kind: PizzaWizardKind = "sabor",
  secao: PizzaSecaoKey = "especiais",
): PizzaWizardDraft {
  if (kind === "borda") {
    return {
      kind: "borda",
      secao: "bordas",
      ingrediente_principal: "bordas_adicionais",
      grupo_cardapio: "Tradicionais",
      em_promocao: false,
      nome: "",
      descricao: "",
      ingredientes_tags: [],
      preco: "12,00",
      precos_tamanhos: {},
      permite_meio_a_meio: false,
      ativo_padrao: true,
      ordem: "10",
    };
  }
  if (kind === "bebida") {
    return {
      kind: "bebida",
      secao: "bebidas",
      ingrediente_principal: "bebidas",
      grupo_cardapio: "Tradicionais",
      em_promocao: false,
      nome: "",
      descricao: "",
      volume: "2L",
      bebida_categoria: "Refrigerantes",
      ingredientes_tags: [],
      preco: "14,00",
      precos_tamanhos: {},
      permite_meio_a_meio: false,
      ativo_padrao: true,
      ordem: "10",
    };
  }
  const flavorSecao: PizzaSecaoKey = isPizzaFlavorSecao(secao) ? secao : "especiais";
  return {
    kind: "sabor",
    secao: flavorSecao,
    ingrediente_principal: flavorSecao === "doces" ? "doces" : "queijos",
    grupo_cardapio:
      flavorSecao === "doces"
        ? "Doces"
        : flavorSecao === "especiais"
          ? "Especiais"
          : "Tradicionais",
    em_promocao: false,
    nome: "",
    descricao: "",
    ingredientes_tags: [],
    preco: "65,00",
    precos_tamanhos: {},
    permite_meio_a_meio: true,
    ativo_padrao: true,
    ordem: "100",
  };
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

  const [catalogItems, setCatalogItems] = useState<PizzaCatalogItem[]>([]);
  const [configs, setConfigs] = useState<PizzaCardapioConfigRow[]>([]);
  const [storeBordas, setStoreBordas] = useState<StoreBordaRow[]>([]);
  const [storeBebidas, setStoreBebidas] = useState<StoreBebidaRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [importingKind, setImportingKind] = useState<"bordas" | "bebidas" | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [activeGroup, setActiveGroup] = useState<"all" | "sabores" | "bordas" | "bebidas">("all");
  const [activeSecao, setActiveSecao] = useState<"all" | PizzaSecaoKey>("all");
  const [activeIngrediente, setActiveIngrediente] = useState<"all" | PizzaIngredientePrincipalKey>(
    "all",
  );
  const [search, setSearch] = useState("");
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [bordaPriceDrafts, setBordaPriceDrafts] = useState<Record<string, string>>({});
  const [bebidaPriceDrafts, setBebidaPriceDrafts] = useState<Record<string, string>>({});
  const [sizePriceDrafts, setSizePriceDrafts] = useState<
    Record<string, Partial<Record<PizzaTamanhoKey, string>>>
  >({});
  const [activeSizes, setActiveSizes] = useState<PizzaTamanhoKey[]>([
    "broto",
    "media",
    "grande",
    "familia",
  ]);
  const [sizeMultipliers, setSizeMultipliers] = useState<{
    broto: number;
    media: number;
    familia: number;
  }>({ broto: 0.65, media: 0.85, familia: 1.25 });
  const [busyItemId, setBusyItemId] = useState<string | null>(null);

  // Modal-Wizard 3 Passos
  const [showItemModal, setShowItemModal] = useState(false);
  const [wizardTitle, setWizardTitle] = useState("Adicionar Sabor / Item Próprio");
  const [editingResolved, setEditingResolved] = useState<ResolvedPizzaProviderItem | null>(null);
  const [editingBorda, setEditingBorda] = useState<StoreBordaRow | null>(null);
  const [editingBebida, setEditingBebida] = useState<StoreBebidaRow | null>(null);
  const [wizardDraft, setWizardDraft] = useState<PizzaWizardDraft>(() =>
    buildEmptyPizzaStoreDraft(),
  );
  const [savingItem, setSavingItem] = useState(false);

  // Modal Excluir Borda / Bebida (modal customizado)
  const [deleteCustomTarget, setDeleteCustomTarget] = useState<{
    kind: "borda" | "bebida";
    id: string;
    nome: string;
  } | null>(null);
  const [deletingCustom, setDeletingCustom] = useState(false);

  // Modal Resetar Cardápio Padrão (modal customizado)
  const [showResetModal, setShowResetModal] = useState(false);
  const [resetting, setResetting] = useState(false);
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

      const [itemsRes, cfgRes, storeCfgRes, bordasRes, bebidasRes] = await Promise.all([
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
        Promise.resolve()
          .then(() =>
            supabase
              .from("prestador_pizza_bordas")
              .select("*")
              .eq("prestador_id", targetUid)
              .order("ordem_exibicao", { ascending: true })
              .order("nome", { ascending: true }),
          )
          .catch(() => ({ data: [] as StoreBordaRow[], error: null })),
        Promise.resolve()
          .then(() =>
            supabase
              .from("prestador_pizza_bebidas")
              .select("*")
              .eq("prestador_id", targetUid)
              .order("ordem_exibicao", { ascending: true })
              .order("nome", { ascending: true }),
          )
          .catch(() => ({ data: [] as StoreBebidaRow[], error: null })),
      ]);

      if (itemsRes.error) throw itemsRes.error;
      const loadedItems = (itemsRes.data || []) as PizzaCatalogItem[];
      const loadedCfgs = (cfgRes.data || []) as PizzaCardapioConfigRow[];
      const loadedBordas = Array.isArray(bordasRes?.data)
        ? (bordasRes.data as StoreBordaRow[])
        : [];
      const loadedBebidas = Array.isArray(bebidasRes?.data)
        ? (bebidasRes.data as StoreBebidaRow[])
        : [];

      setCatalogItems(loadedItems);
      setConfigs(loadedCfgs);
      setStoreBordas(loadedBordas);
      setStoreBebidas(loadedBebidas);

      const nextBordaDrafts: Record<string, string> = {};
      for (const b of loadedBordas) {
        nextBordaDrafts[b.id] = Number(b.preco || 0).toFixed(2).replace(".", ",");
      }
      setBordaPriceDrafts(nextBordaDrafts);

      const nextBebidaDrafts: Record<string, string> = {};
      for (const d of loadedBebidas) {
        nextBebidaDrafts[d.id] = Number(d.preco || 0).toFixed(2).replace(".", ",");
      }
      setBebidaPriceDrafts(nextBebidaDrafts);

      const storeRow = storeCfgRes?.data as any;
      const resolvedSizes: PizzaTamanhoKey[] =
        Array.isArray(storeRow?.tamanhos_ativos) && storeRow.tamanhos_ativos.length > 0
          ? (storeRow.tamanhos_ativos as PizzaTamanhoKey[]).filter((s) =>
              (["broto", "media", "grande", "familia"] as PizzaTamanhoKey[]).includes(s),
            )
          : ["broto", "media", "grande", "familia"];
      const orderedSizes = PIZZA_TAMANHOS.map((t) => t.key).filter((k) =>
        resolvedSizes.includes(k),
      );
      setActiveSizes(orderedSizes.length > 0 ? orderedSizes : ["grande"]);

      const mults = {
        broto: Number(storeRow?.multiplicador_broto || 0.65),
        media: Number(storeRow?.multiplicador_media || 0.85),
        familia: Number(storeRow?.multiplicador_familia || 1.25),
      };
      setSizeMultipliers(mults);

      const merged = mergePizzaProviderMenu(loadedItems, loadedCfgs);
      const nextDrafts: Record<string, string> = {};
      const nextSizeDrafts: Record<string, Partial<Record<PizzaTamanhoKey, string>>> = {};
      const cfgByItem = new Map<string, PizzaCardapioConfigRow>();
      for (const c of loadedCfgs) cfgByItem.set(c.item_id, c);

      for (const row of merged) {
        nextDrafts[row.item.id] = row.effectivePreco.toFixed(2).replace(".", ",");
        const rawSizes = cfgByItem.get(row.item.id)?.precos_tamanhos ?? null;
        const computed = buildAllSizePrices(row.effectivePreco, rawSizes, mults);
        nextSizeDrafts[row.item.id] = {
          broto: computed.broto.toFixed(2).replace(".", ","),
          media: computed.media.toFixed(2).replace(".", ","),
          grande: computed.grande.toFixed(2).replace(".", ","),
          familia: computed.familia.toFixed(2).replace(".", ","),
        };
      }
      setPriceDrafts(nextDrafts);
      setSizePriceDrafts(nextSizeDrafts);
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao carregar cardápio da sua pizzaria.");
    } finally {
      setLoading(false);
    }
  }, [overrideProviderUid, user?.uid]);

  useEffect(() => {
    void loadMenu();
  }, [loadMenu]);

  const mergedItems = useMemo(
    () => mergePizzaProviderMenu(catalogItems, configs),
    [catalogItems, configs],
  );

  const filteredItems = useMemo(() => {
    const base = filterAndSortPizzas(mergedItems, {
      secao: activeSecao,
      ingredientePrincipal: activeIngrediente,
      search,
      sortMode: "alfabetica",
    });
    if (activeGroup === "sabores") {
      return base.filter((r) => isPizzaFlavorSecao(r.item.secao));
    }
    if (activeGroup === "all") {
      return base;
    }
    return base;
  }, [mergedItems, activeGroup, activeSecao, activeIngrediente, search]);

  const filteredBordas = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return storeBordas;
    return storeBordas.filter(
      (b) =>
        b.nome.toLowerCase().includes(q) ||
        String(b.descricao || "").toLowerCase().includes(q),
    );
  }, [storeBordas, search]);

  const filteredBebidas = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return storeBebidas;
    return storeBebidas.filter(
      (d) =>
        d.nome.toLowerCase().includes(q) ||
        String(d.volume || "").toLowerCase().includes(q) ||
        String(d.categoria || "").toLowerCase().includes(q),
    );
  }, [storeBebidas, search]);

  const defaultSizeKey: PizzaTamanhoKey = activeSizes.includes("grande")
    ? "grande"
    : activeSizes[0] || "grande";

  const upsertConfig = async (
    row: ResolvedPizzaProviderItem,
    patch: Partial<{
      preco_venda: number;
      precos_tamanhos: PizzaSizePricesMap;
      ativo: boolean;
      nome_custom: string | null;
      descricao_custom: string | null;
      grupo_cardapio: string;
      em_promocao: boolean;
      promo_badge: string | null;
    }>,
  ) => {
    const targetOwnerUid = effectiveProviderUid || user?.uid;
    if (!targetOwnerUid) return;
    setBusyItemId(row.item.id);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const existingCfg = configs.find((c) => c.item_id === row.item.id);
      const nextPrecosTamanhos =
        patch.precos_tamanhos !== undefined
          ? patch.precos_tamanhos
          : existingCfg?.precos_tamanhos || {};
      const nextGrupo =
        patch.grupo_cardapio !== undefined
          ? patch.grupo_cardapio
          : row.effectiveGrupoCardapio || "Tradicionais";
      const nextEmPromocao =
        patch.em_promocao !== undefined
          ? patch.em_promocao
          : Boolean(existingCfg?.em_promocao || isPromoGrupoCardapio(nextGrupo));
      const nextPromoBadge =
        patch.promo_badge !== undefined
          ? patch.promo_badge
          : nextEmPromocao
            ? nextGrupo
            : null;

      const payload: PizzaCardapioConfigRow & { updated_at: string } = {
        prestador_id: targetOwnerUid,
        item_id: row.item.id,
        nome_custom:
          patch.nome_custom !== undefined
            ? patch.nome_custom
            : row.effectiveNome !== row.item.nome
              ? row.effectiveNome
              : null,
        descricao_custom:
          patch.descricao_custom !== undefined
            ? patch.descricao_custom
            : row.effectiveDescricao !== (row.item.descricao || "")
              ? row.effectiveDescricao
              : null,
        preco_venda: patch.preco_venda !== undefined ? patch.preco_venda : row.effectivePreco,
        precos_tamanhos: nextPrecosTamanhos,
        grupo_cardapio: nextGrupo,
        em_promocao: nextEmPromocao,
        promo_badge: nextPromoBadge,
        ativo: patch.ativo !== undefined ? patch.ativo : row.effectiveAtivo,
        em_estoque: true,
        updated_at: new Date().toISOString(),
      };

      const { error } = await supabase
        .from("prestador_pizza_cardapio_config")
        .upsert(payload, { onConflict: "prestador_id,item_id" });
      if (error) throw error;

      setConfigs((prev) => {
        const filtered = prev.filter((c) => c.item_id !== row.item.id);
        return [...filtered, payload];
      });
      setFeedback("Cardápio atualizado ✓");
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao atualizar item do cardápio.");
    } finally {
      setBusyItemId(null);
    }
  };

  const handleSaveInlinePrice = (row: ResolvedPizzaProviderItem) => {
    const isMultiSizeFlavor = isPizzaFlavorSecao(row.item.secao) && activeSizes.length > 1;
    if (isMultiSizeFlavor) {
      const drafts = sizePriceDrafts[row.item.id] || {};
      const nextMap: PizzaSizePricesMap = {};
      for (const sz of activeSizes) {
        const raw = drafts[sz] ?? String(row.effectivePrecosTamanhos[sz] ?? row.effectivePreco);
        const parsed = Number(raw.replace(",", ".").trim());
        if (!Number.isFinite(parsed) || parsed < 0) {
          setErrorMsg(`Informe um preço válido para o tamanho ${sz}.`);
          return;
        }
        nextMap[sz] = Number(parsed.toFixed(2));
      }
      const syncedBasePrice =
        nextMap[defaultSizeKey] ?? nextMap[activeSizes[0]] ?? row.effectivePreco;
      setPriceDrafts((prev) => ({
        ...prev,
        [row.item.id]: syncedBasePrice.toFixed(2).replace(".", ","),
      }));
      void upsertConfig(row, {
        preco_venda: Number(syncedBasePrice.toFixed(2)),
        precos_tamanhos: nextMap,
      });
      return;
    }

    const raw = priceDrafts[row.item.id] ?? String(row.effectivePreco);
    const parsed = Number(raw.replace(",", ".").trim());
    if (!Number.isFinite(parsed) || parsed < 0) {
      setErrorMsg("Informe um preço de venda válido.");
      return;
    }
    void upsertConfig(row, { preco_venda: Number(parsed.toFixed(2)) });
  };

  // --- CRUD DIRETO: prestador_pizza_bordas ---
  const handleToggleBordaAtivo = async (b: StoreBordaRow) => {
    setBusyItemId(b.id);
    setErrorMsg(null);
    try {
      const { error } = await supabase
        .from("prestador_pizza_bordas")
        .update({ ativo: !b.ativo, updated_at: new Date().toISOString() })
        .eq("id", b.id);
      if (error) throw error;
      setStoreBordas((prev) =>
        prev.map((row) => (row.id === b.id ? { ...row, ativo: !b.ativo } : row)),
      );
      setFeedback("Borda atualizada ✓");
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao atualizar borda.");
    } finally {
      setBusyItemId(null);
    }
  };

  const handleSaveBordaInlinePrice = async (b: StoreBordaRow) => {
    const raw = bordaPriceDrafts[b.id] ?? String(b.preco);
    const parsed = Number(raw.replace(",", ".").trim());
    if (!Number.isFinite(parsed) || parsed < 0) {
      setErrorMsg("Informe um preço válido para a borda.");
      return;
    }
    setBusyItemId(b.id);
    setErrorMsg(null);
    try {
      const nextPrice = Number(parsed.toFixed(2));
      const { error } = await supabase
        .from("prestador_pizza_bordas")
        .update({ preco: nextPrice, updated_at: new Date().toISOString() })
        .eq("id", b.id);
      if (error) throw error;
      setStoreBordas((prev) =>
        prev.map((row) => (row.id === b.id ? { ...row, preco: nextPrice } : row)),
      );
      setFeedback("Preço da borda atualizado ✓");
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao salvar preço da borda.");
    } finally {
      setBusyItemId(null);
    }
  };

  const handleImportDefaultBordas = async () => {
    const targetOwnerUid = effectiveProviderUid || user?.uid;
    if (!targetOwnerUid || importingKind) return;
    setImportingKind("bordas");
    setErrorMsg(null);
    try {
      const globalBordas = catalogItems.filter(
        (i) => i.secao === "bordas" && i.ativo_padrao !== false,
      );
      const fallbackRows =
        globalBordas.length > 0
          ? globalBordas.map((b, idx) => ({
              prestador_id: targetOwnerUid,
              nome: b.nome,
              descricao: b.descricao || null,
              preco: Number(b.preco_sugerido || 0),
              ativo: true,
              ordem_exibicao: (idx + 1) * 10,
            }))
          : [
              {
                prestador_id: targetOwnerUid,
                nome: "Borda de Catupiry",
                descricao: "Requeijão cremoso tipo Catupiry",
                preco: 12,
                ativo: true,
                ordem_exibicao: 10,
              },
              {
                prestador_id: targetOwnerUid,
                nome: "Borda de Cheddar",
                descricao: "Cheddar cremoso",
                preco: 12,
                ativo: true,
                ordem_exibicao: 20,
              },
              {
                prestador_id: targetOwnerUid,
                nome: "Borda de Chocolate",
                descricao: "Chocolate ao leite cremoso",
                preco: 14,
                ativo: true,
                ordem_exibicao: 30,
              },
            ];

      const { error } = await supabase.from("prestador_pizza_bordas").insert(fallbackRows);
      if (error) throw error;
      setFeedback(`${fallbackRows.length} bordas padrão UBT importadas ✓`);
      await loadMenu();
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao importar bordas padrão UBT.");
    } finally {
      setImportingKind(null);
    }
  };

  // --- CRUD DIRETO: prestador_pizza_bebidas ---
  const handleToggleBebidaAtivo = async (d: StoreBebidaRow) => {
    setBusyItemId(d.id);
    setErrorMsg(null);
    try {
      const nextActive = !(d.ativo && d.em_estoque);
      const { error } = await supabase
        .from("prestador_pizza_bebidas")
        .update({
          ativo: nextActive,
          em_estoque: nextActive,
          updated_at: new Date().toISOString(),
        })
        .eq("id", d.id);
      if (error) throw error;
      setStoreBebidas((prev) =>
        prev.map((row) =>
          row.id === d.id ? { ...row, ativo: nextActive, em_estoque: nextActive } : row,
        ),
      );
      setFeedback("Bebida atualizada ✓");
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao atualizar bebida.");
    } finally {
      setBusyItemId(null);
    }
  };

  const handleSaveBebidaInlinePrice = async (d: StoreBebidaRow) => {
    const raw = bebidaPriceDrafts[d.id] ?? String(d.preco);
    const parsed = Number(raw.replace(",", ".").trim());
    if (!Number.isFinite(parsed) || parsed < 0) {
      setErrorMsg("Informe um preço válido para a bebida.");
      return;
    }
    setBusyItemId(d.id);
    setErrorMsg(null);
    try {
      const nextPrice = Number(parsed.toFixed(2));
      const { error } = await supabase
        .from("prestador_pizza_bebidas")
        .update({ preco: nextPrice, updated_at: new Date().toISOString() })
        .eq("id", d.id);
      if (error) throw error;
      setStoreBebidas((prev) =>
        prev.map((row) => (row.id === d.id ? { ...row, preco: nextPrice } : row)),
      );
      setFeedback("Preço da bebida atualizado ✓");
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao salvar preço da bebida.");
    } finally {
      setBusyItemId(null);
    }
  };

  const handleImportDefaultBebidas = async () => {
    const targetOwnerUid = effectiveProviderUid || user?.uid;
    if (!targetOwnerUid || importingKind) return;
    setImportingKind("bebidas");
    setErrorMsg(null);
    try {
      const globalBebidas = catalogItems.filter(
        (i) => i.secao === "bebidas" && i.ativo_padrao !== false,
      );
      const fallbackRows =
        globalBebidas.length > 0
          ? globalBebidas.map((d, idx) => ({
              prestador_id: targetOwnerUid,
              nome: d.nome,
              volume: d.descricao || null,
              categoria: "Bebidas",
              preco: Number(d.preco_sugerido || 0),
              ativo: true,
              em_estoque: true,
              ordem_exibicao: (idx + 1) * 10,
            }))
          : [
              {
                prestador_id: targetOwnerUid,
                nome: "Coca-Cola",
                volume: "2L",
                categoria: "Refrigerantes",
                preco: 15,
                ativo: true,
                em_estoque: true,
                ordem_exibicao: 10,
              },
              {
                prestador_id: targetOwnerUid,
                nome: "Guaraná Antarctica",
                volume: "2L",
                categoria: "Refrigerantes",
                preco: 13,
                ativo: true,
                em_estoque: true,
                ordem_exibicao: 20,
              },
            ];

      const { error } = await supabase.from("prestador_pizza_bebidas").insert(fallbackRows);
      if (error) throw error;
      setFeedback(`${fallbackRows.length} bebidas padrão UBT importadas ✓`);
      await loadMenu();
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao importar bebidas padrão UBT.");
    } finally {
      setImportingKind(null);
    }
  };

  const handleConfirmDeleteCustom = async () => {
    if (!deleteCustomTarget || deletingCustom) return;
    setDeletingCustom(true);
    setErrorMsg(null);
    try {
      const tbl =
        deleteCustomTarget.kind === "borda"
          ? "prestador_pizza_bordas"
          : "prestador_pizza_bebidas";
      const { error } = await supabase.from(tbl).delete().eq("id", deleteCustomTarget.id);
      if (error) throw error;
      if (deleteCustomTarget.kind === "borda") {
        setStoreBordas((prev) => prev.filter((r) => r.id !== deleteCustomTarget.id));
      } else {
        setStoreBebidas((prev) => prev.filter((r) => r.id !== deleteCustomTarget.id));
      }
      setDeleteCustomTarget(null);
      setFeedback("Item removido com sucesso ✓");
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao excluir item.");
    } finally {
      setDeletingCustom(false);
    }
  };

  // --- Aberturas do Modal-Wizard ---
  const openCreateOwnModal = (forcedKind?: PizzaWizardKind) => {
    setEditingResolved(null);
    setEditingBorda(null);
    setEditingBebida(null);
    const kind: PizzaWizardKind =
      forcedKind ??
      (activeGroup === "bordas"
        ? "borda"
        : activeGroup === "bebidas"
          ? "bebida"
          : "sabor");
    const sec: PizzaSecaoKey = activeSecao === "all" ? "especiais" : activeSecao;
    setWizardTitle(
      kind === "borda"
        ? "Nova Borda Recheada"
        : kind === "bebida"
          ? "Nova Bebida"
          : "Adicionar Sabor Próprio",
    );
    setWizardDraft(buildEmptyPizzaStoreDraft(kind, sec));
    setShowItemModal(true);
  };

  const openEditRowModal = (row: ResolvedPizzaProviderItem) => {
    setEditingResolved(row);
    setEditingBorda(null);
    setEditingBebida(null);
    const cfg = configs.find((c) => c.item_id === row.item.id);
    const allSizes = buildAllSizePrices(row.effectivePreco, cfg?.precos_tamanhos, sizeMultipliers);
    setWizardTitle(`Editar: ${row.effectiveNome}`);
    setWizardDraft({
      id: row.item.id,
      kind: isPizzaFlavorSecao(row.item.secao)
        ? "sabor"
        : row.item.secao === "bordas"
          ? "borda"
          : "bebida",
      secao: row.item.secao,
      ingrediente_principal: row.item.ingrediente_principal,
      grupo_cardapio: row.effectiveGrupoCardapio || "Tradicionais",
      em_promocao: Boolean(row.effectiveEmPromocao),
      nome: row.effectiveNome,
      descricao: row.effectiveDescricao,
      ingredientes_tags: Array.isArray(row.item.ingredientes_tags)
        ? [...row.item.ingredientes_tags]
        : [],
      preco: row.effectivePreco.toFixed(2).replace(".", ","),
      precos_tamanhos: {
        broto: allSizes.broto.toFixed(2).replace(".", ","),
        media: allSizes.media.toFixed(2).replace(".", ","),
        grande: allSizes.grande.toFixed(2).replace(".", ","),
        familia: allSizes.familia.toFixed(2).replace(".", ","),
      },
      permite_meio_a_meio: Boolean(row.item.permite_meio_a_meio),
      ativo_padrao: row.effectiveAtivo,
      ordem: String(row.item.ordem ?? 100),
    });
    setShowItemModal(true);
  };

  const openCloneRowModal = (row: ResolvedPizzaProviderItem) => {
    setEditingResolved(null);
    setEditingBorda(null);
    setEditingBebida(null);
    const cfg = configs.find((c) => c.item_id === row.item.id);
    const allSizes = buildAllSizePrices(row.effectivePreco, cfg?.precos_tamanhos, sizeMultipliers);
    setWizardTitle(`Duplicar: ${row.effectiveNome}`);
    setWizardDraft({
      kind: isPizzaFlavorSecao(row.item.secao)
        ? "sabor"
        : row.item.secao === "bordas"
          ? "borda"
          : "bebida",
      secao: row.item.secao,
      ingrediente_principal: row.item.ingrediente_principal,
      grupo_cardapio: row.effectiveGrupoCardapio || "Tradicionais",
      em_promocao: Boolean(row.effectiveEmPromocao),
      nome: `${row.effectiveNome} (Especial)`,
      descricao: row.effectiveDescricao,
      ingredientes_tags: Array.isArray(row.item.ingredientes_tags)
        ? [...row.item.ingredientes_tags]
        : [],
      preco: row.effectivePreco.toFixed(2).replace(".", ","),
      precos_tamanhos: {
        broto: allSizes.broto.toFixed(2).replace(".", ","),
        media: allSizes.media.toFixed(2).replace(".", ","),
        grande: allSizes.grande.toFixed(2).replace(".", ","),
        familia: allSizes.familia.toFixed(2).replace(".", ","),
      },
      permite_meio_a_meio: Boolean(row.item.permite_meio_a_meio),
      ativo_padrao: true,
      ordem: "100",
    });
    setShowItemModal(true);
  };

  const openEditBordaModal = (b: StoreBordaRow, clone = false) => {
    setEditingResolved(null);
    setEditingBebida(null);
    setEditingBorda(clone ? null : b);
    setWizardTitle(clone ? `Duplicar: ${b.nome}` : `Editar Borda: ${b.nome}`);
    setWizardDraft({
      ...buildEmptyPizzaStoreDraft("borda"),
      id: clone ? undefined : b.id,
      nome: clone ? `${b.nome} (Cópia)` : b.nome,
      descricao: b.descricao || "",
      preco: Number(b.preco || 0).toFixed(2).replace(".", ","),
    });
    setShowItemModal(true);
  };

  const openEditBebidaModal = (d: StoreBebidaRow, clone = false) => {
    setEditingResolved(null);
    setEditingBorda(null);
    setEditingBebida(clone ? null : d);
    setWizardTitle(clone ? `Duplicar: ${d.nome}` : `Editar Bebida: ${d.nome}`);
    setWizardDraft({
      ...buildEmptyPizzaStoreDraft("bebida"),
      id: clone ? undefined : d.id,
      nome: clone ? `${d.nome} (Cópia)` : d.nome,
      volume: d.volume || "",
      bebida_categoria: d.categoria || "Refrigerantes",
      preco: Number(d.preco || 0).toFixed(2).replace(".", ","),
    });
    setShowItemModal(true);
  };

  const handleSaveWizard = async (
    resolved: PizzaWizardDraft,
    computedSizePrices: PizzaSizePricesMap,
  ) => {
    const targetOwnerUid = effectiveProviderUid || user?.uid;
    if (!targetOwnerUid) return;
    const parsedPrice = Number(resolved.preco.replace(",", ".").trim());

    setSavingItem(true);
    setErrorMsg(null);
    try {
      // 1) BORDA -> tabela dedicada prestador_pizza_bordas
      if (resolved.kind === "borda" && !editingResolved) {
        if (editingBorda) {
          const { error } = await supabase
            .from("prestador_pizza_bordas")
            .update({
              nome: resolved.nome.trim(),
              descricao: resolved.descricao.trim() || null,
              preco: Number(parsedPrice.toFixed(2)),
              updated_at: new Date().toISOString(),
            })
            .eq("id", editingBorda.id);
          if (error) throw error;
        } else {
          const { error } = await supabase.from("prestador_pizza_bordas").insert({
            prestador_id: targetOwnerUid,
            nome: resolved.nome.trim(),
            descricao: resolved.descricao.trim() || null,
            preco: Number(parsedPrice.toFixed(2)),
            ativo: true,
            ordem_exibicao: (storeBordas.length + 1) * 10,
          });
          if (error) throw error;
        }
        setShowItemModal(false);
        setFeedback("Borda salva no cardápio ✓");
        await loadMenu();
        return;
      }

      // 2) BEBIDA -> tabela dedicada prestador_pizza_bebidas
      if (resolved.kind === "bebida" && !editingResolved) {
        if (editingBebida) {
          const { error } = await supabase
            .from("prestador_pizza_bebidas")
            .update({
              nome: resolved.nome.trim(),
              volume: resolved.volume?.trim() || null,
              categoria: resolved.bebida_categoria || "Bebidas",
              preco: Number(parsedPrice.toFixed(2)),
              updated_at: new Date().toISOString(),
            })
            .eq("id", editingBebida.id);
          if (error) throw error;
        } else {
          const { error } = await supabase.from("prestador_pizza_bebidas").insert({
            prestador_id: targetOwnerUid,
            nome: resolved.nome.trim(),
            volume: resolved.volume?.trim() || null,
            categoria: resolved.bebida_categoria || "Bebidas",
            preco: Number(parsedPrice.toFixed(2)),
            ativo: true,
            em_estoque: true,
            ordem_exibicao: (storeBebidas.length + 1) * 10,
          });
          if (error) throw error;
        }
        setShowItemModal(false);
        setFeedback("Bebida salva no cardápio ✓");
        await loadMenu();
        return;
      }

      // 3) SABOR DE PIZZA (Edição ou Criação com persistência imediata de grupo_cardapio, em_promocao, promo_badge e precos_tamanhos!)
      const effectivePromo =
        resolved.em_promocao || isPromoGrupoCardapio(resolved.grupo_cardapio);
      const baseSyncedPrice =
        computedSizePrices[defaultSizeKey] ?? Number(parsedPrice.toFixed(2));

      if (editingResolved) {
        await upsertConfig(editingResolved, {
          nome_custom: resolved.nome.trim(),
          descricao_custom: resolved.descricao.trim(),
          preco_venda: baseSyncedPrice,
          precos_tamanhos:
            Object.keys(computedSizePrices).length > 0 ? computedSizePrices : undefined,
          grupo_cardapio: resolved.grupo_cardapio,
          em_promocao: effectivePromo,
          promo_badge: effectivePromo ? resolved.grupo_cardapio : null,
        });
        setPriceDrafts((prev) => ({
          ...prev,
          [editingResolved.item.id]: baseSyncedPrice.toFixed(2).replace(".", ","),
        }));
      } else {
        const permiteMeioAMeio = resolved.secao !== "bordas" && resolved.secao !== "bebidas";
        const { data: created, error } = await supabase
          .from("pizza_catalogo_itens")
          .insert({
            prestador_id: targetOwnerUid,
            secao: resolved.secao,
            ingrediente_principal: resolved.ingrediente_principal,
            nome: resolved.nome.trim(),
            descricao: resolved.descricao.trim() || null,
            ingredientes_tags: resolved.ingredientes_tags,
            preco_sugerido: baseSyncedPrice,
            permite_meio_a_meio: permiteMeioAMeio,
            ativo_padrao: true,
          })
          .select("*")
          .single();
        if (error) throw error;

        if (created?.id) {
          // FIX v1.43.0: persiste grupo_cardapio, em_promocao, promo_badge e precos_tamanhos já na criação!
          const { error: cfgErr } = await supabase
            .from("prestador_pizza_cardapio_config")
            .upsert(
              {
                prestador_id: targetOwnerUid,
                item_id: created.id,
                preco_venda: baseSyncedPrice,
                precos_tamanhos: computedSizePrices,
                grupo_cardapio: resolved.grupo_cardapio,
                em_promocao: effectivePromo,
                promo_badge: effectivePromo ? resolved.grupo_cardapio : null,
                ativo: true,
                em_estoque: true,
                updated_at: new Date().toISOString(),
              },
              { onConflict: "prestador_id,item_id" },
            );
          if (cfgErr) throw cfgErr;
        }
        await loadMenu();
      }
      setShowItemModal(false);
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao salvar item no cardápio.");
    } finally {
      setSavingItem(false);
    }
  };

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

      setShowResetModal(false);
      setFeedback("Cardápio restaurado para a configuração padrão ✓");
      await loadMenu();
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao resetar cardápio padrão.");
    } finally {
      setResetting(false);
    }
  };

  return (
    <div
      data-testid="prestador-pizza-cardapio-page"
      className="min-h-dvh overflow-y-auto bg-[#09090B] text-white font-sans px-5 pt-5 pb-40 pb-[calc(10rem+env(safe-area-inset-bottom))]"
    >
      <div className="max-w-xl mx-auto space-y-5">
        {/* Header */}
        <header className="flex items-center justify-between gap-3">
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
                <h1 className="font-sans text-lg font-bold text-white m-0 truncate">
                  Cardápio da Pizzaria
                </h1>
              </div>
              <p className="text-xs text-zinc-400 m-0">
                Sabores (4 tamanhos), bordas e bebidas sincronizados com o App
              </p>
            </div>
          </div>

          {canEditPricesAndItems ? (
            <button
              type="button"
              data-testid="pizza-reset-menu-btn"
              onClick={() => setShowResetModal(true)}
              className="px-3 py-2 rounded-xl bg-[#121215] hover:bg-zinc-900 border border-zinc-800 text-[11px] font-bold text-zinc-300 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <RotateCcw size={13} className="text-amber-300" />
              <span>Resetar Padrão</span>
            </button>
          ) : (
            <span
              data-testid="pizza-menu-mode-badge"
              className="px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-700 text-[10px] font-bold text-zinc-300 shrink-0"
            >
              {menuAccessMode === "stock_only" ? "Estoque / Disponibilidade" : "Somente consulta"}
            </span>
          )}
        </header>

        {errorMsg && (
          <div className="rounded-xl px-4 py-3 bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}
        {feedback && (
          <div className="rounded-xl px-4 py-2.5 bg-[#00E676]/10 border border-[#00E676]/35 text-xs text-[#00E676] font-semibold">
            {feedback}
          </div>
        )}

        {/* Ação Adicionar Item + Busca + Abas Principais */}
        <div className="space-y-3">
          {canEditPricesAndItems && (
            <button
              type="button"
              data-testid="pizza-add-own-item-btn"
              onClick={() => openCreateOwnModal()}
              className="w-full py-3 px-4 rounded-xl bg-[#00E676]/15 hover:bg-[#00E676]/25 border border-[#00E676]/40 text-[#00E676] text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Plus size={15} />
              <span>
                {activeGroup === "bordas"
                  ? "Adicionar Nova Borda Recheada"
                  : activeGroup === "bebidas"
                    ? "Adicionar Nova Bebida"
                    : "Adicionar Sabor / Item Próprio"}
              </span>
            </button>
          )}

          <div className="relative">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                activeGroup === "bordas"
                  ? "Buscar borda recheada..."
                  : activeGroup === "bebidas"
                    ? "Buscar bebida ou volume..."
                    : "Buscar sabor ou ingrediente..."
              }
              className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-xs text-white placeholder:text-zinc-500 outline-none"
            />
          </div>

          {/* Abas principais touch-friendly: Todos / Sabores / Bordas / Bebidas */}
          <div
            data-testid="pizza-group-tabs"
            className="grid grid-cols-4 gap-1.5 rounded-2xl bg-[#121215] border border-zinc-800 p-1"
          >
            {(
              [
                { key: "all", label: "Todos" },
                { key: "sabores", label: "Sabores" },
                { key: "bordas", label: `Bordas (${storeBordas.length})` },
                { key: "bebidas", label: `Bebidas (${storeBebidas.length})` },
              ] as const
            ).map((grp) => {
              const active = activeGroup === grp.key;
              return (
                <button
                  key={grp.key}
                  type="button"
                  data-testid={`pizza-group-tab-${grp.key}`}
                  onClick={() => {
                    setActiveGroup(grp.key);
                    if (grp.key === "bordas") setActiveSecao("bordas");
                    else if (grp.key === "bebidas") setActiveSecao("bebidas");
                    else setActiveSecao("all");
                  }}
                  className={`py-2 px-1.5 rounded-xl text-[11px] font-bold cursor-pointer border transition-colors truncate ${
                    active
                      ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                      : "bg-transparent text-zinc-400 border-transparent hover:text-zinc-200"
                  }`}
                >
                  {grp.label}
                </button>
              );
            })}
          </div>

          {(activeGroup === "all" || activeGroup === "sabores") && (
            <>
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                <button
                  type="button"
                  onClick={() => {
                    setActiveGroup("all");
                    setActiveSecao("all");
                  }}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap cursor-pointer border ${
                    activeSecao === "all" && activeGroup === "all"
                      ? "bg-[#00E676] border-[#00E676] text-[#09090B]"
                      : "bg-[#121215] border-zinc-800 text-zinc-400"
                  }`}
                >
                  Todas
                </button>
                {PIZZA_SECOES.filter((s) => isPizzaFlavorSecao(s.key)).map((sec) => (
                  <button
                    key={sec.key}
                    type="button"
                    onClick={() => {
                      setActiveSecao(sec.key);
                      setActiveGroup("sabores");
                    }}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap cursor-pointer border ${
                      activeSecao === sec.key
                        ? "bg-[#00E676] border-[#00E676] text-[#09090B]"
                        : "bg-[#121215] border-zinc-800 text-zinc-400"
                    }`}
                  >
                    {sec.shortLabel}
                  </button>
                ))}
              </div>

              <select
                value={activeIngrediente}
                onChange={(e) => setActiveIngrediente(e.target.value as any)}
                className="w-full px-3 py-2 rounded-xl bg-[#121215] border border-zinc-800 text-xs text-zinc-300 outline-none"
              >
                <option value="all">Ingrediente principal: Todos</option>
                {PIZZA_INGREDIENTES_PRINCIPAIS.filter(
                  (i) => i.key !== "bordas_adicionais" && i.key !== "bebidas",
                ).map((ing) => (
                  <option key={ing.key} value={ing.key}>
                    {ing.label}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>

        {/* CONTEÚDO PRINCIPAL */}
        {loading ? (
          <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-8 flex items-center justify-center gap-2 text-xs text-zinc-400">
            <Loader2 size={16} className="animate-spin text-[#00E676]" />
            <span>Carregando cardápio...</span>
          </div>
        ) : activeGroup === "bordas" ? (
          /* === ABA BORDAS: CRUD DIRETO EM prestador_pizza_bordas === */
          <div className="space-y-3" data-testid="pizza-bordas-direct-panel">
            {storeBordas.length === 0 ? (
              <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 text-center space-y-3">
                <p className="font-display text-sm font-extrabold text-white m-0">
                  Nenhuma borda recheada cadastrada
                </p>
                <p className="text-xs text-zinc-400 m-0 leading-relaxed">
                  Enquanto esta lista estiver vazia, o Step 4 do cliente exibirá{" "}
                  <strong className="text-amber-300">Sem borda recheada</strong> pré-selecionada e bloqueada automaticamente.
                </p>
                {canEditPricesAndItems && (
                  <div className="flex flex-col sm:flex-row gap-2 justify-center pt-1">
                    <button
                      type="button"
                      data-testid="pizza-import-default-bordas-btn"
                      disabled={importingKind === "bordas"}
                      onClick={() => void handleImportDefaultBordas()}
                      className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {importingKind === "bordas" ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Download size={14} />
                      )}
                      <span>Importar padrão UBT</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openCreateOwnModal("borda")}
                      className="px-4 py-2.5 rounded-xl bg-[#00E676] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Plus size={14} />
                      <span>Cadastrar Borda</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              filteredBordas.map((b) => (
                <div
                  key={b.id}
                  data-testid={`pizza-borda-row-${b.id}`}
                  className={`rounded-2xl bg-[#121215] border p-4 space-y-3 transition-opacity ${
                    b.ativo ? "border-zinc-800 opacity-100" : "border-zinc-900 opacity-55"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-white m-0">{b.nome}</h3>
                      {b.descricao && (
                        <p className="text-[11px] text-zinc-400 m-0 mt-0.5">{b.descricao}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {canEditPricesAndItems && (
                        <>
                          <button
                            type="button"
                            aria-label={`Duplicar ${b.nome}`}
                            onClick={() => openEditBordaModal(b, true)}
                            className="w-8 h-8 rounded-full bg-amber-400/10 border border-amber-400/35 text-amber-300 flex items-center justify-center cursor-pointer"
                          >
                            <Copy size={12} />
                          </button>
                          <button
                            type="button"
                            aria-label={`Editar ${b.nome}`}
                            onClick={() => openEditBordaModal(b, false)}
                            className="w-8 h-8 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-300 flex items-center justify-center cursor-pointer"
                          >
                            <Edit3 size={13} />
                          </button>
                          <button
                            type="button"
                            aria-label={`Excluir ${b.nome}`}
                            onClick={() =>
                              setDeleteCustomTarget({ kind: "borda", id: b.id, nome: b.nome })
                            }
                            className="w-8 h-8 rounded-full bg-rose-500/10 border border-rose-500/30 text-rose-400 flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 size={13} />
                          </button>
                        </>
                      )}
                      {canToggleStock && (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={b.ativo}
                          data-testid={`pizza-borda-toggle-${b.id}`}
                          disabled={busyItemId === b.id}
                          onClick={() => void handleToggleBordaAtivo(b)}
                          className={`w-11 h-6 rounded-full relative border-0 cursor-pointer transition-colors ${
                            b.ativo ? "bg-[#00E676]" : "bg-zinc-700"
                          }`}
                        >
                          <span
                            className={`block w-5 h-5 rounded-full bg-white absolute top-0.5 transition-transform ${
                              b.ativo ? "translate-x-5" : "translate-x-0.5"
                            }`}
                          />
                        </button>
                      )}
                    </div>
                  </div>

                  {canEditPricesAndItems ? (
                    <div className="flex items-center gap-2 pt-2 border-t border-zinc-800/70">
                      <div className="flex-1 relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono text-zinc-500">
                          R$
                        </span>
                        <input
                          data-testid={`pizza-borda-price-input-${b.id}`}
                          type="text"
                          inputMode="decimal"
                          value={bordaPriceDrafts[b.id] ?? ""}
                          onChange={(e) =>
                            setBordaPriceDrafts((prev) => ({ ...prev, [b.id]: e.target.value }))
                          }
                          className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs font-mono text-white outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        data-testid={`pizza-borda-price-save-${b.id}`}
                        disabled={busyItemId === b.id}
                        onClick={() => void handleSaveBordaInlinePrice(b)}
                        className="px-3.5 py-2 rounded-lg bg-[#00E676] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Check size={13} />
                        <span>Salvar</span>
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between pt-2 border-t border-zinc-800/70 text-xs">
                      <span className="text-zinc-400">Adicional</span>
                      <span className="font-mono font-bold text-[#00E676]">
                        {b.preco > 0 ? `+${formatBrl(b.preco)}` : "Grátis"}
                      </span>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        ) : activeGroup === "bebidas" ? (
          /* === ABA BEBIDAS: CRUD DIRETO EM prestador_pizza_bebidas === */
          <div className="space-y-3" data-testid="pizza-bebidas-direct-panel">
            {storeBebidas.length === 0 ? (
              <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 text-center space-y-3">
                <CupSoda size={26} className="mx-auto text-zinc-500" />
                <p className="font-display text-sm font-extrabold text-white m-0">
                  Nenhuma bebida cadastrada na loja
                </p>
                <p className="text-xs text-zinc-400 m-0 leading-relaxed">
                  Importe o catálogo padrão de bebidas da UBT em 1 clique ou cadastre suas próprias bebidas para aparecerem no Step 5 do cliente.
                </p>
                {canEditPricesAndItems && (
                  <div className="flex flex-col sm:flex-row gap-2 justify-center pt-1">
                    <button
                      type="button"
                      data-testid="pizza-import-default-bebidas-btn"
                      disabled={importingKind === "bebidas"}
                      onClick={() => void handleImportDefaultBebidas()}
                      className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {importingKind === "bebidas" ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Download size={14} />
                      )}
                      <span>Importar padrão UBT</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openCreateOwnModal("bebida")}
                      className="px-4 py-2.5 rounded-xl bg-[#00E676] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Plus size={14} />
                      <span>Cadastrar Bebida</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              filteredBebidas.map((d) => {
                const isActive = d.ativo && d.em_estoque;
                return (
                  <div
                    key={d.id}
                    data-testid={`pizza-bebida-row-${d.id}`}
                    className={`rounded-2xl bg-[#121215] border p-4 space-y-3 transition-opacity ${
                      isActive ? "border-zinc-800 opacity-100" : "border-zinc-900 opacity-55"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[10px] font-mono uppercase text-zinc-500">
                            {d.categoria || "Bebidas"}
                          </span>
                          {d.volume && (
                            <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/35 text-[10px] font-bold text-sky-300">
                              {d.volume}
                            </span>
                          )}
                        </div>
                        <h3 className="text-sm font-bold text-white m-0 mt-0.5">{d.nome}</h3>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {canEditPricesAndItems && (
                          <>
                            <button
                              type="button"
                              aria-label={`Duplicar ${d.nome}`}
                              onClick={() => openEditBebidaModal(d, true)}
                              className="w-8 h-8 rounded-full bg-amber-400/10 border border-amber-400/35 text-amber-300 flex items-center justify-center cursor-pointer"
                            >
                              <Copy size={12} />
                            </button>
                            <button
                              type="button"
                              aria-label={`Editar ${d.nome}`}
                              onClick={() => openEditBebidaModal(d, false)}
                              className="w-8 h-8 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-300 flex items-center justify-center cursor-pointer"
                            >
                              <Edit3 size={13} />
                            </button>
                            <button
                              type="button"
                              aria-label={`Excluir ${d.nome}`}
                              onClick={() =>
                                setDeleteCustomTarget({ kind: "bebida", id: d.id, nome: d.nome })
                              }
                              className="w-8 h-8 rounded-full bg-rose-500/10 border border-rose-500/30 text-rose-400 flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 size={13} />
                            </button>
                          </>
                        )}
                        {canToggleStock && (
                          <button
                            type="button"
                            role="switch"
                            aria-checked={isActive}
                            data-testid={`pizza-bebida-toggle-${d.id}`}
                            disabled={busyItemId === d.id}
                            onClick={() => void handleToggleBebidaAtivo(d)}
                            className={`w-11 h-6 rounded-full relative border-0 cursor-pointer transition-colors ${
                              isActive ? "bg-[#00E676]" : "bg-zinc-700"
                            }`}
                          >
                            <span
                              className={`block w-5 h-5 rounded-full bg-white absolute top-0.5 transition-transform ${
                                isActive ? "translate-x-5" : "translate-x-0.5"
                              }`}
                            />
                          </button>
                        )}
                      </div>
                    </div>

                    {canEditPricesAndItems ? (
                      <div className="flex items-center gap-2 pt-2 border-t border-zinc-800/70">
                        <div className="flex-1 relative">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono text-zinc-500">
                            R$
                          </span>
                          <input
                            data-testid={`pizza-bebida-price-input-${d.id}`}
                            type="text"
                            inputMode="decimal"
                            value={bebidaPriceDrafts[d.id] ?? ""}
                            onChange={(e) =>
                              setBebidaPriceDrafts((prev) => ({ ...prev, [d.id]: e.target.value }))
                            }
                            className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs font-mono text-white outline-none"
                          />
                        </div>
                        <button
                          type="button"
                          data-testid={`pizza-bebida-price-save-${d.id}`}
                          disabled={busyItemId === d.id}
                          onClick={() => void handleSaveBebidaInlinePrice(d)}
                          className="px-3.5 py-2 rounded-lg bg-[#00E676] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Check size={13} />
                          <span>Salvar</span>
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between pt-2 border-t border-zinc-800/70 text-xs">
                        <span className="text-zinc-400">Preço</span>
                        <span className="font-mono font-bold text-[#00E676]">
                          {formatBrl(d.preco)}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        ) : (
          /* === ABA SABORES / TODOS === */
          <div className="space-y-3">
            {filteredItems.map((row) => {
              const busy = busyItemId === row.item.id;
              return (
                <div
                  key={row.item.id}
                  data-testid={`pizza-menu-item-${row.item.id}`}
                  className={`rounded-2xl bg-[#121215] border p-4 space-y-3 transition-opacity ${
                    row.effectiveAtivo
                      ? "border-zinc-800 opacity-100"
                      : "border-zinc-900 opacity-55"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] font-mono uppercase text-zinc-500">
                          {PIZZA_INGREDIENTE_LABELS[row.item.ingrediente_principal]}
                        </span>
                        {isPizzaFlavorSecao(row.item.secao) && row.effectiveGrupoCardapio && (
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold inline-flex items-center gap-0.5 ${
                              row.effectiveEmPromocao ||
                              isPromoGrupoCardapio(row.effectiveGrupoCardapio)
                                ? "bg-amber-400/20 border border-amber-400/40 text-amber-300"
                                : "bg-zinc-900 border border-zinc-700 text-zinc-300"
                            }`}
                          >
                            {(row.effectiveEmPromocao ||
                              isPromoGrupoCardapio(row.effectiveGrupoCardapio)) && (
                              <Flame size={9} />
                            )}
                            {row.effectiveGrupoCardapio}
                          </span>
                        )}
                        {row.isCustomOwn && (
                          <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/35 text-[10px] font-bold text-sky-300">
                            Próprio
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-bold text-white m-0">{row.effectiveNome}</h3>
                      {row.effectiveDescricao && (
                        <p className="text-[11px] text-zinc-400 m-0">{row.effectiveDescricao}</p>
                      )}
                      <p
                        data-testid={`pizza-suggested-price-${row.item.id}`}
                        className="text-xs text-zinc-500 m-0 font-mono"
                      >
                        Sugerido: {formatBrl(row.item.preco_sugerido)}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {canEditPricesAndItems && (
                        <>
                          <button
                            type="button"
                            data-testid={`pizza-clone-${row.item.id}`}
                            aria-label={`Duplicar ${row.effectiveNome}`}
                            title="Duplicar sabor"
                            onClick={() => openCloneRowModal(row)}
                            className="w-8 h-8 rounded-full bg-amber-400/10 border border-amber-400/35 text-amber-300 flex items-center justify-center cursor-pointer"
                          >
                            <Copy size={12} />
                          </button>
                          <button
                            type="button"
                            aria-label={`Editar ${row.effectiveNome}`}
                            onClick={() => openEditRowModal(row)}
                            className="w-8 h-8 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-300 flex items-center justify-center cursor-pointer"
                          >
                            <Edit3 size={13} />
                          </button>
                        </>
                      )}

                      {canToggleStock ? (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={row.effectiveAtivo}
                          data-testid={`pizza-toggle-${row.item.id}`}
                          disabled={busy}
                          onClick={() => void upsertConfig(row, { ativo: !row.effectiveAtivo })}
                          className={`w-11 h-6 rounded-full relative border-0 cursor-pointer transition-colors ${
                            row.effectiveAtivo ? "bg-[#00E676]" : "bg-zinc-700"
                          }`}
                        >
                          <span
                            className={`block w-5 h-5 rounded-full bg-white absolute top-0.5 transition-transform ${
                              row.effectiveAtivo ? "translate-x-5" : "translate-x-0.5"
                            }`}
                          />
                        </button>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-zinc-900 border border-zinc-800 text-[10px] font-bold text-zinc-300">
                          {row.effectiveAtivo ? "Ativo" : "Pausado"}
                        </span>
                      )}
                    </div>
                  </div>

                  {isPizzaFlavorSecao(row.item.secao) && activeSizes.length > 1 ? (
                    <div
                      data-testid={`pizza-size-prices-${row.item.id}`}
                      className="space-y-2.5 pt-2 border-t border-zinc-800/70"
                    >
                      <div className="grid grid-cols-2 gap-2">
                        {activeSizes.map((sz) => {
                          const meta = PIZZA_TAMANHOS.find((t) => t.key === sz);
                          const isDefaultSize = sz === defaultSizeKey;
                          const valStr =
                            sizePriceDrafts[row.item.id]?.[sz] ??
                            buildAllSizePrices(
                              row.effectivePreco,
                              configs.find((c) => c.item_id === row.item.id)?.precos_tamanhos,
                              sizeMultipliers,
                            )[sz]
                              .toFixed(2)
                              .replace(".", ",");

                          return (
                            <div
                              key={sz}
                              className="rounded-xl bg-[#09090B] border border-zinc-800/90 px-2.5 py-2 space-y-1"
                            >
                              <div className="flex items-center justify-between text-[10px] font-bold">
                                <span className="text-zinc-300">{meta?.label || sz}</span>
                                <span className="text-zinc-500 font-mono">
                                  {meta ? `${meta.fatias}f` : ""}
                                </span>
                              </div>
                              {canEditPricesAndItems ? (
                                <div className="relative">
                                  <span className="absolute left-2 top-1/2 -translate-y-1/2 text-[11px] font-mono text-zinc-500">
                                    R$
                                  </span>
                                  <input
                                    data-testid={
                                      isDefaultSize
                                        ? `pizza-price-input-${row.item.id}`
                                        : `pizza-size-price-input-${row.item.id}-${sz}`
                                    }
                                    aria-label={`Preço ${meta?.label || sz} ${row.effectiveNome}`}
                                    type="text"
                                    inputMode="decimal"
                                    value={valStr}
                                    onChange={(e) => {
                                      const nextVal = e.target.value;
                                      setSizePriceDrafts((prev) => ({
                                        ...prev,
                                        [row.item.id]: {
                                          ...(prev[row.item.id] || {}),
                                          [sz]: nextVal,
                                        },
                                      }));
                                      if (isDefaultSize) {
                                        setPriceDrafts((prev) => ({
                                          ...prev,
                                          [row.item.id]: nextVal,
                                        }));
                                      }
                                    }}
                                    className="w-full pl-7 pr-2 py-1.5 rounded-lg bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-xs font-mono text-white outline-none"
                                  />
                                </div>
                              ) : (
                                <p className="text-xs font-mono font-bold text-[#00E676] m-0">
                                  R$ {valStr}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {canEditPricesAndItems && (
                        <button
                          type="button"
                          data-testid={`pizza-price-save-${row.item.id}`}
                          disabled={busy}
                          onClick={() => handleSaveInlinePrice(row)}
                          className="w-full py-2 px-3.5 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Check size={13} />
                          <span>Salvar preços</span>
                        </button>
                      )}
                    </div>
                  ) : canEditPricesAndItems ? (
                    <div className="flex items-center gap-2">
                      <div className="flex-1 relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono text-zinc-500">
                          R$
                        </span>
                        <input
                          data-testid={`pizza-price-input-${row.item.id}`}
                          type="text"
                          inputMode="decimal"
                          value={priceDrafts[row.item.id] ?? ""}
                          onChange={(e) =>
                            setPriceDrafts((prev) => ({ ...prev, [row.item.id]: e.target.value }))
                          }
                          className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs font-mono text-white outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        data-testid={`pizza-price-save-${row.item.id}`}
                        disabled={busy}
                        onClick={() => handleSaveInlinePrice(row)}
                        className="px-3.5 py-2 rounded-lg bg-[#00E676] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Check size={13} />
                        <span>Salvar</span>
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between pt-1 border-t border-zinc-800/70 text-xs">
                      <span className="text-zinc-400">Preço atual</span>
                      <span className="font-mono font-bold text-[#00E676]">
                        {formatBrl(row.effectivePreco)}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* CTA Fixo CONCLUIR em z-[1600] acima da BottomNav (1500) */}
      <div className="fixed left-0 right-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-[1600] px-5 pointer-events-none">
        <div className="max-w-xl mx-auto pointer-events-auto">
          <button
            type="button"
            data-testid="pizza-cardapio-concluir-btn"
            onClick={() => navigate(backPath)}
            className="w-full py-3.5 rounded-2xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 shadow-2xl shadow-black/60 font-extrabold text-sm tracking-wide cursor-pointer"
          >
            CONCLUIR
          </button>
        </div>
      </div>

      {/* Modal-Wizard Guiado em 3 Passos + 4 Tamanhos + Prévia ao Vivo */}
      <PizzaMenuWizardModal
        isOpen={showItemModal}
        mode="store"
        title={wizardTitle}
        isEditing={Boolean(editingResolved || editingBorda || editingBebida)}
        initialDraft={wizardDraft}
        activeSizes={activeSizes}
        sizeMultipliers={sizeMultipliers}
        saving={savingItem}
        errorMsg={errorMsg}
        onClose={() => setShowItemModal(false)}
        onSubmit={handleSaveWizard}
      />

      {/* Modal Confirmar Exclusão de Borda/Bebida (modal customizado) */}
      {deleteCustomTarget && (
        <div
          data-testid="pizza-delete-custom-modal"
          className="fixed inset-0 z-[10050] bg-black/80 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-[#121215] border border-rose-500/40 p-5 space-y-4">
            <div className="flex items-center gap-2 text-rose-300 font-bold text-sm">
              <AlertTriangle size={18} />
              <span>Excluir {deleteCustomTarget.kind === "borda" ? "borda" : "bebida"}?</span>
            </div>
            <p className="text-xs text-zinc-400 m-0 leading-relaxed">
              Deseja remover <strong className="text-white">{deleteCustomTarget.nome}</strong> do
              cardápio da sua pizzaria?
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deletingCustom}
                onClick={() => setDeleteCustomTarget(null)}
                className="px-4 py-2 rounded-xl bg-zinc-800 text-white border-0 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="pizza-confirm-delete-custom-btn"
                disabled={deletingCustom}
                onClick={() => void handleConfirmDeleteCustom()}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white border-0 text-xs font-extrabold cursor-pointer"
              >
                {deletingCustom ? "Excluindo..." : "Confirmar Exclusão"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Resetar Cardápio Padrão (z-[10050], modal customizado) */}
      {showResetModal && (
        <div
          data-testid="pizza-reset-modal"
          className="fixed inset-0 z-[10050] bg-black/80 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4">
            <div className="flex items-center gap-2 text-amber-300 font-bold text-sm">
              <AlertTriangle size={18} />
              <span>Resetar Cardápio Padrão?</span>
            </div>
            <p className="text-xs text-zinc-400 m-0 leading-relaxed">
              Isso removerá suas personalizações individuais de preço/nome e itens próprios da sua
              pizzaria, restaurando o catálogo oficial UBT. O catálogo global e outras pizzarias não
              serão afetados.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={resetting}
                onClick={() => setShowResetModal(false)}
                className="px-4 py-2 rounded-xl bg-zinc-800 text-white border-0 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="pizza-confirm-reset-btn"
                disabled={resetting}
                onClick={() => void handleConfirmResetDefault()}
                className="px-4 py-2 rounded-xl bg-amber-400 text-[#09090B] border-0 text-xs font-extrabold cursor-pointer"
              >
                {resetting ? "Resetando..." : "Confirmar Reset"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
