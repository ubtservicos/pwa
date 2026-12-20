import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Edit3,
  Flame,
  Loader2,
  Package,
  Plus,
  RotateCcw,
  Search,
  Wine,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { HmlHeaderAvatarButton } from "@/components/hml/HmlHeaderAvatarButton";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { resolveOperationalProviderScope } from "@/lib/establishmentProviderScope";
import {
  ADEGA_SECOES,
  computeAdegaComboSummary,
  formatBrl,
  mergeAdegaProviderMenu,
  normalizeAdegaProductName,
  supportsTemperatureForSection,
  type AdegaCardapioConfigRow,
  type AdegaCatalogItem,
  type AdegaSecaoKey,
  type ResolvedAdegaProviderItem,
} from "@/lib/adegasCatalog";
import {
  extractAdegaBrands,
  extractAdegaSubgroups,
  groupAdegaItemsBySubgroup,
  normalizeTaxonomyKey,
} from "@/lib/catalogTaxonomy";
import {
  AdegaMenuWizardModal,
  type AdegaWizardDraft,
} from "@/components/menu/AdegaMenuWizardModal";
import {
  AdegaComboBuilderModal,
  type AdegaComboDraft,
} from "@/components/menu/AdegaComboBuilderModal";
import { MenuSmartImportModal } from "@/components/MenuSmartImportModal";
import type {
  DefaultCatalogCandidate,
  MatchedImportedMenuItem,
} from "@/lib/menuImportMatcher";

export interface PrestadorAdegaCardapioPageProps {
  overrideProviderUid?: string;
  backPath?: string;
  menuAccessMode?: "full" | "stock_only" | "read_only";
}

function buildEmptyStoreDraft(secao: AdegaSecaoKey = "bebidas_alcoolicas"): AdegaWizardDraft {
  const secMeta = ADEGA_SECOES.find((s) => s.key === secao);
  return {
    secao,
    tipo_produto: "",
    marca: "",
    nome: "",
    descricao: "",
    preco: "0,00",
    preco_promocional: "",
    proibido_menores: secMeta?.proibidoMenoresDefault ?? false,
    suporta_temperatura: supportsTemperatureForSection(secao),
    is_combo: false,
    em_promocao: false,
    ativo_padrao: true,
    ordem: "999",
  };
}

export default function PrestadorAdegaCardapioPage({
  overrideProviderUid,
  backPath = "/app/prestador/adegas/online",
  menuAccessMode = "full",
}: PrestadorAdegaCardapioPageProps = {}) {
  const canEditPricesAndItems = menuAccessMode === "full";
  const canToggleStock = menuAccessMode === "full" || menuAccessMode === "stock_only";
  const navigate = useNavigate();
  const user = useCurrentUser();

  const [catalogItems, setCatalogItems] = useState<AdegaCatalogItem[]>([]);
  const [configs, setConfigs] = useState<AdegaCardapioConfigRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeSecoes, setActiveSecoes] = useState<AdegaSecaoKey[]>([]);
  const [onlyCombos, setOnlyCombos] = useState(false);
  const [onlyPromos, setOnlyPromos] = useState(false);
  const [sortOrder, setSortOrder] = useState<"az" | "za">("az");
  const [activeSubgrupo, setActiveSubgrupo] = useState<string>("todos");
  const [activeMarca, setActiveMarca] = useState<string>("todas");
  // Grupos iniciam SEMPRE FECHADOS por padrão (expansão sob toque ou automaticamente ao buscar)
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState("");
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [promoPriceDrafts, setPromoPriceDrafts] = useState<Record<string, string>>({});
  const [busyItemId, setBusyItemId] = useState<string | null>(null);

  // Modal-Wizard 3 Passos (Produto)
  const [showItemModal, setShowItemModal] = useState(false);
  const [wizardTitle, setWizardTitle] = useState("Adicionar Produto");
  const [editingResolved, setEditingResolved] = useState<ResolvedAdegaProviderItem | null>(null);
  const [wizardDraft, setWizardDraft] = useState<AdegaWizardDraft>(() => buildEmptyStoreDraft());
  const [savingItem, setSavingItem] = useState(false);

  // Modal Construtor de Combos (+ Combo)
  const [showComboModal, setShowComboModal] = useState(false);
  const [editingCombo, setEditingCombo] = useState<ResolvedAdegaProviderItem | null>(null);
  const [savingCombo, setSavingCombo] = useState(false);

  // Modal Resetar Cardápio Padrão (zero window.confirm)
  const [showResetModal, setShowResetModal] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [showSmartImportModal, setShowSmartImportModal] = useState(false);
  const [effectiveProviderUid, setEffectiveProviderUid] = useState<string | null>(null);

  const defaultAdegaImportCatalog = useMemo<DefaultCatalogCandidate[]>(
    () =>
      catalogItems
        .filter((c) => !c.prestador_id)
        .map((c) => ({
          id: c.id,
          nome: c.nome,
          tipo_item: "produto",
          categoria: c.tipo_produto || c.secao,
          descricao: c.descricao ?? null,
          preco_sugerido: Number(c.preco_sugerido || 0),
        })),
    [catalogItems],
  );

  const loadMenu = useCallback(async () => {
    const baseUid = overrideProviderUid || user?.uid;
    if (!baseUid) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const targetUid = overrideProviderUid
        ? overrideProviderUid
        : (await resolveOperationalProviderScope(baseUid, "adegas")).providerUid || baseUid;
      setEffectiveProviderUid(targetUid);

      const [itemsRes, cfgRes] = await Promise.all([
        supabase
          .from("adega_catalogo_itens")
          .select("*")
          .or(`prestador_id.is.null,prestador_id.eq.${targetUid}`)
          .order("ordem", { ascending: true })
          .order("nome", { ascending: true }),
        supabase
          .from("prestador_adega_cardapio_config")
          .select("*")
          .eq("prestador_id", targetUid),
      ]);

      if (itemsRes.error) throw itemsRes.error;
      const loadedItems = (itemsRes.data || []) as AdegaCatalogItem[];
      const loadedCfgs = (cfgRes.data || []) as AdegaCardapioConfigRow[];
      setCatalogItems(loadedItems);
      setConfigs(loadedCfgs);

      const merged = mergeAdegaProviderMenu(loadedItems, loadedCfgs);
      const nextDrafts: Record<string, string> = {};
      const nextPromoDrafts: Record<string, string> = {};
      for (const row of merged) {
        nextDrafts[row.item.id] = row.effectivePreco.toFixed(2).replace(".", ",");
        nextPromoDrafts[row.item.id] =
          row.effectivePrecoPromocional !== null
            ? row.effectivePrecoPromocional.toFixed(2).replace(".", ",")
            : "";
      }
      setPriceDrafts(nextDrafts);
      setPromoPriceDrafts(nextPromoDrafts);
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao carregar o cardápio da sua Adega.");
    } finally {
      setLoading(false);
    }
  }, [overrideProviderUid, user?.uid]);

  useEffect(() => {
    void loadMenu();
  }, [loadMenu]);

  const mergedItems = useMemo(
    () => mergeAdegaProviderMenu(catalogItems, configs),
    [catalogItems, configs],
  );

  // Filtros em cascata (Seções multi-select -> Subgrupo -> Marca)
  const singleSecaoForTaxonomy: "todas" | AdegaSecaoKey =
    activeSecoes.length === 1 ? activeSecoes[0] : "todas";

  const subgroupOptions = useMemo(
    () => extractAdegaSubgroups(catalogItems, singleSecaoForTaxonomy),
    [catalogItems, singleSecaoForTaxonomy],
  );
  const brandOptions = useMemo(
    () => extractAdegaBrands(catalogItems, singleSecaoForTaxonomy, activeSubgrupo),
    [catalogItems, singleSecaoForTaxonomy, activeSubgrupo],
  );

  const combosCount = useMemo(
    () => mergedItems.filter((r) => r.effectiveIsCombo).length,
    [mergedItems],
  );
  const promosCount = useMemo(
    () => mergedItems.filter((r) => r.effectiveEmPromocao).length,
    [mergedItems],
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const subKey = activeSubgrupo !== "todos" ? normalizeTaxonomyKey(activeSubgrupo) : null;
    const marcaKey = activeMarca !== "todas" ? normalizeTaxonomyKey(activeMarca) : null;

    const list = mergedItems.filter((row) => {
      if (activeSecoes.length > 0 && !activeSecoes.includes(row.item.secao)) return false;
      if (onlyCombos && !row.effectiveIsCombo) return false;
      if (onlyPromos && !row.effectiveEmPromocao) return false;
      if (subKey && normalizeTaxonomyKey(row.item.tipo_produto) !== subKey) return false;
      if (marcaKey && normalizeTaxonomyKey(row.effectiveMarca) !== marcaKey) return false;
      if (!q) return true;
      const comboText = row.effectiveComboItens.map((c) => c.nome).join(" ");
      return (
        row.effectiveNome.toLowerCase().includes(q) ||
        row.effectiveMarca.toLowerCase().includes(q) ||
        row.item.tipo_produto.toLowerCase().includes(q) ||
        row.effectiveDescricao.toLowerCase().includes(q) ||
        comboText.toLowerCase().includes(q)
      );
    });

    const sorted = [...list].sort((a, b) =>
      sortOrder === "az"
        ? a.effectiveNome.localeCompare(b.effectiveNome, "pt-BR")
        : b.effectiveNome.localeCompare(a.effectiveNome, "pt-BR"),
    );
    return sorted;
  }, [mergedItems, activeSecoes, onlyCombos, onlyPromos, activeSubgrupo, activeMarca, search, sortOrder]);

  const groupedBuckets = useMemo(() => {
    const buckets = groupAdegaItemsBySubgroup(filteredItems, (row) => row.item.tipo_produto);
    return buckets.map((b) => ({
      ...b,
      activeCount: b.items.filter((i) => i.effectiveAtivo).length,
      items: [...b.items].sort((a, bItem) =>
        sortOrder === "az"
          ? a.effectiveNome.localeCompare(bItem.effectiveNome, "pt-BR")
          : bItem.effectiveNome.localeCompare(a.effectiveNome, "pt-BR"),
      ),
    }));
  }, [filteredItems, sortOrder]);

  const upsertConfig = async (
    row: ResolvedAdegaProviderItem,
    patch: Partial<{
      preco_venda: number;
      ativo: boolean;
      nome_custom: string | null;
      marca_custom: string | null;
      descricao_custom: string | null;
      em_promocao: boolean;
      preco_promocional: number | null;
      is_combo: boolean;
      oferece_temperatura: boolean;
    }>,
  ) => {
    const targetOwnerUid = effectiveProviderUid || user?.uid;
    if (!targetOwnerUid) return;
    setBusyItemId(row.item.id);
    setErrorMsg(null);
    try {
      const resolvedNome =
        patch.nome_custom !== undefined ? patch.nome_custom : row.effectiveNome;
      const payload = {
        prestador_id: targetOwnerUid,
        item_id: row.item.id,
        produto_padrao_id: row.item.id,
        nome_normalizado: normalizeAdegaProductName(resolvedNome || row.item.nome),
        preco_venda:
          patch.preco_venda !== undefined ? patch.preco_venda : row.effectivePreco,
        ativo: patch.ativo !== undefined ? patch.ativo : row.effectiveAtivo,
        em_estoque: row.effectiveEmEstoque,
        nome_custom: resolvedNome,
        marca_custom:
          patch.marca_custom !== undefined ? patch.marca_custom : row.effectiveMarca,
        descricao_custom:
          patch.descricao_custom !== undefined ? patch.descricao_custom : row.effectiveDescricao,
        em_promocao:
          patch.em_promocao !== undefined ? patch.em_promocao : row.effectiveEmPromocao,
        preco_promocional:
          patch.preco_promocional !== undefined
            ? patch.preco_promocional
            : row.effectivePrecoPromocional,
        is_combo: patch.is_combo !== undefined ? patch.is_combo : row.effectiveIsCombo,
        oferece_temperatura:
          patch.oferece_temperatura !== undefined
            ? patch.oferece_temperatura
            : row.effectiveOfereceTemperatura,
        updated_at: new Date().toISOString(),
      };

      const { error } = await supabase
        .from("prestador_adega_cardapio_config")
        .upsert(payload, { onConflict: "prestador_id,item_id" });
      if (error) throw error;

      setConfigs((prev) => {
        const idx = prev.findIndex((c) => c.item_id === row.item.id);
        if (idx >= 0) {
          const clone = [...prev];
          clone[idx] = { ...clone[idx], ...payload };
          return clone;
        }
        return [...prev, payload];
      });
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao atualizar item do cardápio.");
    } finally {
      setBusyItemId(null);
    }
  };

  const handlePromoPriceBlur = (row: ResolvedAdegaProviderItem) => {
    const raw = (promoPriceDrafts[row.item.id] ?? "").trim();
    if (!raw) {
      void upsertConfig(row, { preco_promocional: null });
      return;
    }
    const parsed = Number(raw.replace(",", "."));
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    const rounded = Number(parsed.toFixed(2));
    if (rounded !== row.effectivePrecoPromocional) {
      void upsertConfig(row, { preco_promocional: rounded });
    }
  };

  const handlePriceBlur = (row: ResolvedAdegaProviderItem) => {
    const raw = priceDrafts[row.item.id] ?? "";
    const parsed = Number(raw.replace(",", ".").trim());
    if (!Number.isFinite(parsed) || parsed < 0) return;
    const rounded = Number(parsed.toFixed(2));
    if (rounded !== Number(row.effectivePreco.toFixed(2))) {
      void upsertConfig(row, { preco_venda: rounded });
    }
  };

  const openAddOwnModal = () => {
    setEditingResolved(null);
    const secInit: AdegaSecaoKey =
      activeSecoes.length === 1 ? activeSecoes[0] : "bebidas_alcoolicas";
    const base = buildEmptyStoreDraft(secInit);
    if (activeSubgrupo !== "todos") base.tipo_produto = activeSubgrupo;
    if (activeMarca !== "todas") base.marca = activeMarca;
    setWizardTitle("Adicionar Produto");
    setWizardDraft(base);
    setShowItemModal(true);
  };

  const openCreateComboModal = () => {
    setEditingCombo(null);
    setShowComboModal(true);
  };

  const openEditModal = (row: ResolvedAdegaProviderItem) => {
    if (row.effectiveIsCombo && row.effectiveComboItens.length >= 2) {
      setEditingCombo(row);
      setShowComboModal(true);
      return;
    }
    setEditingResolved(row);
    setWizardTitle("Editar Item no Meu Cardápio");
    setWizardDraft({
      id: row.item.id,
      secao: row.item.secao,
      tipo_produto: row.item.tipo_produto,
      marca: row.effectiveMarca,
      nome: row.effectiveNome,
      descricao: row.effectiveDescricao,
      preco: row.effectivePreco.toFixed(2).replace(".", ","),
      preco_promocional:
        row.effectivePrecoPromocional !== null
          ? row.effectivePrecoPromocional.toFixed(2).replace(".", ",")
          : "",
      proibido_menores: Boolean(row.item.proibido_menores),
      suporta_temperatura: row.effectiveOfereceTemperatura,
      is_combo: row.effectiveIsCombo,
      em_promocao: row.effectiveEmPromocao,
      ativo_padrao: row.effectiveAtivo,
      ordem: String(row.item.ordem ?? 999),
    });
    setShowItemModal(true);
  };

  const openCloneModal = (row: ResolvedAdegaProviderItem) => {
    setEditingResolved(null);
    setWizardTitle(`Duplicar: ${row.effectiveNome}`);
    setWizardDraft({
      secao: row.item.secao,
      tipo_produto: row.item.tipo_produto,
      marca: row.effectiveMarca,
      nome: `${row.effectiveNome} (Variação)`,
      descricao: row.effectiveDescricao,
      preco: row.effectivePreco.toFixed(2).replace(".", ","),
      preco_promocional:
        row.effectivePrecoPromocional !== null
          ? row.effectivePrecoPromocional.toFixed(2).replace(".", ",")
          : "",
      proibido_menores: Boolean(row.item.proibido_menores),
      suporta_temperatura: row.effectiveOfereceTemperatura,
      is_combo: row.effectiveIsCombo,
      em_promocao: row.effectiveEmPromocao,
      ativo_padrao: true,
      ordem: "999",
    });
    setShowItemModal(true);
  };

  const handleSaveWizard = async (resolved: AdegaWizardDraft) => {
    const targetOwnerUid = effectiveProviderUid || user?.uid;
    if (!targetOwnerUid) return;
    const parsed = Number(resolved.preco.replace(",", ".").trim());
    const parsedPromoRaw = resolved.preco_promocional.trim()
      ? Number(resolved.preco_promocional.replace(",", ".").trim())
      : null;
    const validPromo =
      resolved.em_promocao &&
      parsedPromoRaw !== null &&
      Number.isFinite(parsedPromoRaw) &&
      parsedPromoRaw > 0
        ? Number(parsedPromoRaw.toFixed(2))
        : null;

    setSavingItem(true);
    setErrorMsg(null);
    try {
      if (editingResolved) {
        // Se for item próprio da loja, também permite atualizar seção, tipo_produto e +18
        if (editingResolved.isCustomOwn) {
          const { error: ownUpdErr } = await supabase
            .from("adega_catalogo_itens")
            .update({
              secao: resolved.secao,
              tipo_produto: resolved.tipo_produto.trim(),
              marca: resolved.marca.trim(),
              nome: resolved.nome.trim(),
              descricao: resolved.descricao.trim() || null,
              proibido_menores: resolved.proibido_menores,
              suporta_temperatura: resolved.suporta_temperatura,
              is_combo: resolved.is_combo,
              updated_at: new Date().toISOString(),
            })
            .eq("id", editingResolved.item.id)
            .eq("prestador_id", targetOwnerUid);
          if (ownUpdErr) throw ownUpdErr;
        }

        await upsertConfig(editingResolved, {
          nome_custom: resolved.nome.trim(),
          marca_custom: resolved.marca.trim(),
          descricao_custom: resolved.descricao.trim() || null,
          preco_venda: Number(parsed.toFixed(2)),
          em_promocao: resolved.em_promocao,
          preco_promocional: validPromo,
          is_combo: resolved.is_combo,
          oferece_temperatura: resolved.suporta_temperatura,
        });
        setPriceDrafts((prev) => ({
          ...prev,
          [editingResolved.item.id]: Number(parsed).toFixed(2).replace(".", ","),
        }));
        setPromoPriceDrafts((prev) => ({
          ...prev,
          [editingResolved.item.id]:
            validPromo !== null ? validPromo.toFixed(2).replace(".", ",") : "",
        }));
        if (editingResolved.isCustomOwn) {
          await loadMenu();
        }
      } else {
        const { data: inserted, error } = await supabase
          .from("adega_catalogo_itens")
          .insert({
            prestador_id: targetOwnerUid,
            secao: resolved.secao,
            tipo_produto: resolved.tipo_produto.trim(),
            marca: resolved.marca.trim(),
            nome: resolved.nome.trim(),
            nome_normalizado: normalizeAdegaProductName(resolved.nome),
            descricao: resolved.descricao.trim() || null,
            preco_sugerido: Number(parsed.toFixed(2)),
            proibido_menores: resolved.proibido_menores,
            suporta_temperatura: resolved.suporta_temperatura,
            is_combo: resolved.is_combo,
            ativo_padrao: true,
            ordem: 999,
          })
          .select("*")
          .single();
        if (error) throw error;

        if (inserted?.id) {
          await supabase.from("prestador_adega_cardapio_config").upsert(
            {
              prestador_id: targetOwnerUid,
              item_id: inserted.id,
              produto_padrao_id: inserted.id,
              nome_normalizado: normalizeAdegaProductName(resolved.nome),
              preco_venda: Number(parsed.toFixed(2)),
              em_promocao: resolved.em_promocao,
              preco_promocional: validPromo,
              is_combo: resolved.is_combo,
              oferece_temperatura: resolved.suporta_temperatura,
              ativo: true,
              em_estoque: true,
              updated_at: new Date().toISOString(),
            },
            { onConflict: "prestador_id,item_id" },
          );
        }
        await loadMenu();
      }
      setShowItemModal(false);
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao salvar item no seu cardápio.");
    } finally {
      setSavingItem(false);
    }
  };

  const handleSaveCombo = async (draft: AdegaComboDraft) => {
    const targetOwnerUid = effectiveProviderUid || user?.uid;
    if (!targetOwnerUid) return;
    const parsedPrice = Number(draft.preco.replace(",", ".").trim());
    const parsedPromoRaw = draft.preco_promocional.trim()
      ? Number(draft.preco_promocional.replace(",", ".").trim())
      : null;
    const validPromo =
      draft.em_promocao &&
      parsedPromoRaw !== null &&
      Number.isFinite(parsedPromoRaw) &&
      parsedPromoRaw > 0 &&
      parsedPromoRaw < parsedPrice
        ? Number(parsedPromoRaw.toFixed(2))
        : null;

    setSavingCombo(true);
    setErrorMsg(null);
    try {
      const normName = normalizeAdegaProductName(draft.nome);
      if (editingCombo) {
        if (editingCombo.isCustomOwn) {
          const { error: catUpdErr } = await supabase
            .from("adega_catalogo_itens")
            .update({
              nome: draft.nome.trim(),
              nome_normalizado: normName,
              descricao: draft.descricao.trim() || null,
              proibido_menores: draft.proibido_menores,
              suporta_temperatura: draft.oferece_temperatura,
              is_combo: true,
              combo_itens: draft.combo_itens,
              updated_at: new Date().toISOString(),
            })
            .eq("id", editingCombo.item.id)
            .eq("prestador_id", targetOwnerUid);
          if (catUpdErr) throw catUpdErr;
        }

        const { error: cfgUpdErr } = await supabase
          .from("prestador_adega_cardapio_config")
          .upsert(
            {
              prestador_id: targetOwnerUid,
              item_id: editingCombo.item.id,
              produto_padrao_id: editingCombo.item.id,
              nome_custom: draft.nome.trim(),
              nome_normalizado: normName,
              descricao_custom: draft.descricao.trim() || null,
              preco_venda: Number(parsedPrice.toFixed(2)),
              em_promocao: draft.em_promocao,
              preco_promocional: validPromo,
              is_combo: true,
              combo_itens: draft.combo_itens,
              oferece_temperatura: draft.oferece_temperatura,
              ativo: true,
              em_estoque: true,
              updated_at: new Date().toISOString(),
            },
            { onConflict: "prestador_id,item_id" },
          );
        if (cfgUpdErr) throw cfgUpdErr;
      } else {
        const { data: inserted, error: insErr } = await supabase
          .from("adega_catalogo_itens")
          .insert({
            prestador_id: targetOwnerUid,
            secao: "bebidas_alcoolicas",
            tipo_produto: "Combos",
            marca: "Combo da Loja",
            nome: draft.nome.trim(),
            nome_normalizado: normName,
            descricao: draft.descricao.trim() || null,
            preco_sugerido: Number(parsedPrice.toFixed(2)),
            proibido_menores: draft.proibido_menores,
            suporta_temperatura: draft.oferece_temperatura,
            is_combo: true,
            combo_itens: draft.combo_itens,
            ativo_padrao: true,
            ordem: 10,
          })
          .select("*")
          .single();
        if (insErr) throw insErr;

        if (inserted?.id) {
          const { error: cfgErr } = await supabase
            .from("prestador_adega_cardapio_config")
            .upsert(
              {
                prestador_id: targetOwnerUid,
                item_id: inserted.id,
                produto_padrao_id: inserted.id,
                nome_custom: draft.nome.trim(),
                nome_normalizado: normName,
                descricao_custom: draft.descricao.trim() || null,
                preco_venda: Number(parsedPrice.toFixed(2)),
                em_promocao: draft.em_promocao,
                preco_promocional: validPromo,
                is_combo: true,
                combo_itens: draft.combo_itens,
                oferece_temperatura: draft.oferece_temperatura,
                ativo: true,
                em_estoque: true,
                updated_at: new Date().toISOString(),
              },
              { onConflict: "prestador_id,item_id" },
            );
          if (cfgErr) throw cfgErr;
        }
      }

      setShowComboModal(false);
      setEditingCombo(null);
      await loadMenu();
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao salvar combo no seu cardápio.");
    } finally {
      setSavingCombo(false);
    }
  };

  const handleConfirmResetDefault = async () => {
    const targetOwnerUid = effectiveProviderUid || user?.uid;
    if (!targetOwnerUid) return;
    setResetting(true);
    setErrorMsg(null);
    try {
      const { error: cfgErr } = await supabase
        .from("prestador_adega_cardapio_config")
        .delete()
        .eq("prestador_id", targetOwnerUid);
      if (cfgErr) throw cfgErr;

      const { error: ownErr } = await supabase
        .from("adega_catalogo_itens")
        .delete()
        .eq("prestador_id", targetOwnerUid);
      if (ownErr) throw ownErr;

      setShowResetModal(false);
      await loadMenu();
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao resetar o cardápio para o padrão.");
    } finally {
      setResetting(false);
    }
  };

  return (
    <div
      data-testid="prestador-adega-cardapio-page"
      className="min-h-dvh overflow-y-auto bg-[#09090B] text-white font-sans px-5 pt-12 pt-[calc(3rem+env(safe-area-inset-top))] pb-40 pb-[calc(10rem+env(safe-area-inset-bottom))]"
    >
      <div className="max-w-xl mx-auto space-y-4">
        {/* Header */}
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Voltar"
              onClick={() => navigate(backPath)}
              className="w-10 h-10 rounded-full bg-[#121215] border border-zinc-800 flex items-center justify-center text-white cursor-pointer"
            >
              <ArrowLeft size={18} />
            </button>
            <div>
              <div className="flex items-center gap-1.5">
                <Wine size={15} className="text-[#00E676]" />
                <h1 className="font-sans text-lg font-bold text-white m-0">
                  Cardápio da Adega
                </h1>
              </div>
              <p className="text-xs text-zinc-400 m-0">
                Organizado por Seção › Subgrupo › Marca
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {canEditPricesAndItems ? (
              <button
                type="button"
                data-testid="adega-reset-default-btn"
                onClick={() => setShowResetModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#121215] hover:bg-zinc-800 border border-zinc-800 text-[11px] font-bold text-zinc-300 cursor-pointer shrink-0"
              >
                <RotateCcw size={13} className="text-amber-300" />
                <span>Resetar Cardápio Padrão</span>
              </button>
            ) : (
              <span
                data-testid="adega-menu-mode-badge"
                className="px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-700 text-[10px] font-bold text-zinc-300 shrink-0"
              >
                {menuAccessMode === "stock_only" ? "Estoque / Disponibilidade" : "Somente consulta"}
              </span>
            )}
            <HmlHeaderAvatarButton />
          </div>
        </header>

        {errorMsg && (
          <div className="rounded-xl px-4 py-3 bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}

        {/* Ações rápidas (+ Produto / + Combo / Importar Foto ou Excel) */}
        {canEditPricesAndItems && (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="adega-add-own-item-btn"
                onClick={openAddOwnModal}
                className="py-3 px-3 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 font-sans text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Plus size={15} />
                <span>+ Produto</span>
              </button>
              <button
                type="button"
                data-testid="adega-add-combo-btn"
                onClick={openCreateComboModal}
                className="py-3 px-3 rounded-xl bg-sky-400 hover:bg-sky-300 text-[#09090B] border-0 font-sans text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Package size={15} />
                <span>+ Combo</span>
              </button>
            </div>
            <button
              type="button"
              data-testid="adega-smart-import-btn"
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
          </div>
        )}

        {/* Chips multi-select ON/OFF (Seções + Combos + Promoções) + Filtros em Cascata + Busca & OrderBy */}
        <div className="space-y-2">
          <div
            data-testid="adega-store-chips-row"
            className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1"
          >
            {ADEGA_SECOES.map((sec) => {
              const active = activeSecoes.includes(sec.key);
              return (
                <button
                  key={sec.key}
                  type="button"
                  aria-pressed={active}
                  data-testid={`adega-store-chip-${sec.key}`}
                  onClick={() => {
                    setActiveSecoes((prev) =>
                      prev.includes(sec.key)
                        ? prev.filter((s) => s !== sec.key)
                        : [...prev, sec.key],
                    );
                    setActiveSubgrupo("todos");
                    setActiveMarca("todas");
                  }}
                  className={`px-3 py-1.5 rounded-full text-xs whitespace-nowrap border cursor-pointer transition font-sans inline-flex items-center gap-1 shrink-0 ${
                    active
                      ? "bg-emerald-400 text-zinc-950 font-extrabold border-emerald-300"
                      : "bg-zinc-900 text-zinc-200 border-zinc-800 hover:border-zinc-600 font-semibold"
                  }`}
                >
                  {active && <Check size={11} className="stroke-[3]" />}
                  <span>{sec.shortLabel}</span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              aria-pressed={onlyCombos}
              data-testid="adega-store-chip-combos"
              onClick={() => setOnlyCombos((v) => !v)}
              className={`min-h-[36px] py-1.5 px-3 rounded-xl text-xs border cursor-pointer transition flex items-center justify-between gap-1.5 font-sans ${
                onlyCombos
                  ? "bg-emerald-400 text-zinc-950 font-extrabold border-emerald-300"
                  : "bg-zinc-900 text-sky-200 border-sky-400/35 hover:bg-sky-500/15 font-bold"
              }`}
            >
              <span className="truncate">🧊 Combos</span>
              <span className="text-[11px] font-mono font-extrabold">{combosCount}</span>
            </button>

            <button
              type="button"
              aria-pressed={onlyPromos}
              data-testid="adega-store-chip-promos"
              onClick={() => setOnlyPromos((v) => !v)}
              className={`min-h-[36px] py-1.5 px-3 rounded-xl text-xs border cursor-pointer transition flex items-center justify-between gap-1.5 font-sans ${
                onlyPromos
                  ? "bg-emerald-400 text-zinc-950 font-extrabold border-emerald-300"
                  : "bg-zinc-900 text-amber-200 border-amber-500/35 hover:bg-amber-500/15 font-bold"
              }`}
            >
              <span className="truncate">🔥 Promoções</span>
              <span className="text-[11px] font-mono font-extrabold">{promosCount}</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <select
              data-testid="adega-store-filter-tipo"
              value={activeSubgrupo}
              onChange={(e) => {
                setActiveSubgrupo(e.target.value);
                setActiveMarca("todas");
              }}
              className="h-9 px-3 rounded-xl bg-[#121215] border border-zinc-800 text-xs text-white outline-none"
            >
              <option value="todos">Subgrupo: Todos ({subgroupOptions.length})</option>
              {subgroupOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.value} ({opt.count})
                </option>
              ))}
            </select>

            <select
              data-testid="adega-store-filter-marca"
              value={activeMarca}
              onChange={(e) => setActiveMarca(e.target.value)}
              className="h-9 px-3 rounded-xl bg-[#121215] border border-zinc-800 text-xs text-white outline-none"
            >
              <option value="todas">Marca: Todas ({brandOptions.length})</option>
              {brandOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.value} ({opt.count})
                </option>
              ))}
            </select>
          </div>

          {/* Busca + OrderBy A-Z / Z-A */}
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1 min-w-0">
              <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
              <input
                data-testid="adega-cardapio-search"
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar cerveja, combo, marca..."
                className="w-full h-10 pl-10 pr-3 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none"
              />
            </div>

            <div className="inline-flex rounded-xl bg-[#121215] border border-zinc-800 p-0.5 shrink-0">
              <button
                type="button"
                data-testid="adega-store-sort-az"
                aria-pressed={sortOrder === "az"}
                onClick={() => setSortOrder("az")}
                className={`px-2.5 py-2 rounded-lg text-[11px] font-mono font-extrabold border-0 cursor-pointer transition ${
                  sortOrder === "az"
                    ? "bg-[#00E676] text-[#09090B]"
                    : "bg-transparent text-zinc-400 hover:text-white"
                }`}
              >
                A–Z
              </button>
              <button
                type="button"
                data-testid="adega-store-sort-za"
                aria-pressed={sortOrder === "za"}
                onClick={() => setSortOrder("za")}
                className={`px-2.5 py-2 rounded-lg text-[11px] font-mono font-extrabold border-0 cursor-pointer transition ${
                  sortOrder === "za"
                    ? "bg-[#00E676] text-[#09090B]"
                    : "bg-transparent text-zinc-400 hover:text-white"
                }`}
              >
                Z–A
              </button>
            </div>
          </div>
        </div>

        {/* Lista Agrupada por Subgrupo (Inicia FECHADA por padrão; abre sob clique ou automaticamente na busca) */}
        {loading ? (
          <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-8 flex items-center justify-center gap-2 text-xs text-zinc-400">
            <Loader2 size={16} className="animate-spin text-[#00E676]" />
            <span>Carregando cardápio...</span>
          </div>
        ) : (
          <div className="space-y-3" data-testid="adega-cardapio-list">
            {groupedBuckets.map((bucket) => {
              const isSearching = search.trim().length > 0;
              const isExpanded = isSearching || Boolean(expandedGroups[bucket.key]);
              return (
                <div
                  key={bucket.key}
                  data-testid={`adega-subgroup-section-${bucket.key}`}
                  className="space-y-2.5"
                >
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    data-testid={`adega-subgroup-toggle-${bucket.key}`}
                    onClick={() =>
                      setExpandedGroups((prev) => ({
                        ...prev,
                        [bucket.key]: !prev[bucket.key],
                      }))
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 hover:border-zinc-700 flex items-center justify-between text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {isExpanded ? (
                        <ChevronDown size={15} className="text-[#00E676] shrink-0" />
                      ) : (
                        <ChevronRight size={15} className="text-zinc-400 shrink-0" />
                      )}
                      <span className="font-sans text-xs font-extrabold uppercase tracking-wider text-white truncate">
                        {bucket.label}
                      </span>
                    </div>
                    <span
                      data-testid={`adega-subgroup-count-${bucket.key}`}
                      className="px-2 py-0.5 rounded-full bg-[#00E676]/15 text-[#00E676] text-[10px] font-mono font-bold shrink-0"
                    >
                      {bucket.activeCount}/{bucket.items.length} ativos
                    </span>
                  </button>

                  {isExpanded && (
                    <div className="space-y-2.5">
                      {bucket.items.map((row) => (
                        <div
                          key={row.item.id}
                          data-testid={`adega-cardapio-item-${row.item.id}`}
                          className={`rounded-2xl bg-[#121215] border p-4 space-y-3 transition-opacity ${
                            row.effectiveAtivo
                              ? "border-zinc-800 opacity-100"
                              : "border-zinc-900 opacity-55"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-[10px] font-mono uppercase text-zinc-400">
                                  {row.item.tipo_produto} · {row.effectiveMarca}
                                </span>
                                {row.isCustomOwn && (
                                  <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[10px] font-bold">
                                    Próprio
                                  </span>
                                )}
                                {row.effectiveIsCombo && (
                                  <span className="px-1.5 py-0.5 rounded bg-sky-400/20 border border-sky-400/35 text-sky-200 text-[10px] font-extrabold">
                                    🧊 Combo
                                  </span>
                                )}
                                {row.effectiveEmPromocao && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-400/20 border border-amber-400/35 text-amber-200 text-[10px] font-extrabold inline-flex items-center gap-0.5">
                                    <Flame size={9} /> Promoção
                                  </span>
                                )}
                              </div>
                              <h3 className="font-sans text-sm font-bold text-white m-0 mt-0.5">
                                {row.effectiveNome}
                              </h3>
                              {row.effectiveDescricao && (
                                <p className="text-xs text-zinc-400 m-0 mt-0.5">
                                  {row.effectiveDescricao}
                                </p>
                              )}
                              {row.effectiveIsCombo && row.effectiveComboItens.length > 0 && (() => {
                                const cs = computeAdegaComboSummary(
                                  row.effectiveComboItens,
                                  row.effectiveEmPromocao && row.effectivePrecoPromocional
                                    ? row.effectivePrecoPromocional
                                    : row.effectivePreco,
                                );
                                return (
                                  <p className="text-[11px] text-sky-200 m-0 mt-1">
                                    <strong className="text-sky-300">Combo:</strong> {cs.summaryText}
                                    {cs.savingsAmount > 0
                                      ? ` · Economia ${formatBrl(cs.savingsAmount)} (${cs.savingsPercent}% OFF)`
                                      : ""}
                                  </p>
                                );
                              })()}
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {canEditPricesAndItems && (
                                <>
                                  <button
                                    type="button"
                                    data-testid={`adega-clone-${row.item.id}`}
                                    aria-label={`Duplicar ${row.effectiveNome}`}
                                    title="Duplicar item"
                                    onClick={() => openCloneModal(row)}
                                    className="w-8 h-8 rounded-full bg-amber-400/10 border border-amber-400/35 text-amber-300 flex items-center justify-center cursor-pointer"
                                  >
                                    <Copy size={12} />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`Editar ${row.effectiveNome}`}
                                    onClick={() => openEditModal(row)}
                                    className="w-8 h-8 rounded-full bg-[#09090B] border border-zinc-700 text-zinc-300 flex items-center justify-center cursor-pointer"
                                  >
                                    <Edit3 size={13} />
                                  </button>
                                </>
                              )}

                              {canToggleStock ? (
                                <button
                                  type="button"
                                  data-testid={`adega-toggle-${row.item.id}`}
                                  disabled={busyItemId === row.item.id}
                                  onClick={() =>
                                    void upsertConfig(row, { ativo: !row.effectiveAtivo })
                                  }
                                  className={`w-11 h-6 rounded-full relative border-0 cursor-pointer transition-colors ${
                                    row.effectiveAtivo ? "bg-[#00E676]" : "bg-zinc-700"
                                  }`}
                                  aria-label={`Ativar ou desativar ${row.effectiveNome}`}
                                >
                                  <span
                                    className="block w-5 h-5 rounded-full bg-white absolute top-0.5 transition-transform"
                                    style={{
                                      transform: row.effectiveAtivo
                                        ? "translateX(22px)"
                                        : "translateX(2px)",
                                    }}
                                  />
                                </button>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full bg-zinc-900 border border-zinc-800 text-[10px] font-bold text-zinc-300">
                                  {row.effectiveAtivo ? "Ativo" : "Pausado"}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Preço de Venda + Preço Sugerido Discreto (Exclusivo Área Prestador) */}
                          <div className="flex items-center justify-between gap-3 pt-2 border-t border-zinc-800/80">
                            {canEditPricesAndItems ? (
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-bold text-zinc-400">R$</span>
                                <input
                                  data-testid={`adega-price-input-${row.item.id}`}
                                  type="text"
                                  inputMode="decimal"
                                  value={priceDrafts[row.item.id] ?? ""}
                                  onChange={(e) =>
                                    setPriceDrafts((prev) => ({
                                      ...prev,
                                      [row.item.id]: e.target.value,
                                    }))
                                  }
                                  onBlur={() => handlePriceBlur(row)}
                                  className="w-24 px-2.5 py-1.5 rounded-lg bg-[#09090B] border border-zinc-700 focus:border-[#00E676] text-sm font-mono font-bold text-white outline-none"
                                />
                              </div>
                            ) : (
                              <span className="font-mono text-sm font-bold text-[#00E676]">
                                {formatBrl(row.effectivePreco)}
                              </span>
                            )}
                            <span
                              data-testid={`adega-cardapio-sugerido-${row.item.id}`}
                              className="text-zinc-500 text-xs font-mono"
                            >
                              Sugerido: {formatBrl(row.item.preco_sugerido)}
                            </span>
                          </div>

                          {/* Controles de Promoção, Combo e Temperatura (Gelada/Natural) */}
                          {canEditPricesAndItems && (
                            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-800/60">
                              <button
                                type="button"
                                data-testid={`adega-toggle-promo-${row.item.id}`}
                                disabled={busyItemId === row.item.id}
                                onClick={() =>
                                  void upsertConfig(row, {
                                    em_promocao: !row.effectiveEmPromocao,
                                  })
                                }
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition ${
                                  row.effectiveEmPromocao
                                    ? "bg-amber-400 text-zinc-950 border-amber-300"
                                    : "bg-[#09090B] text-zinc-300 border-zinc-700"
                                }`}
                              >
                                🔥 Promoção
                              </button>

                              {row.effectiveEmPromocao && (
                                <div className="flex items-center gap-1">
                                  <span className="text-[11px] font-bold text-amber-300">
                                    R$
                                  </span>
                                  <input
                                    data-testid={`adega-promo-price-input-${row.item.id}`}
                                    type="text"
                                    inputMode="decimal"
                                    placeholder="Promo"
                                    value={promoPriceDrafts[row.item.id] ?? ""}
                                    onChange={(e) =>
                                      setPromoPriceDrafts((prev) => ({
                                        ...prev,
                                        [row.item.id]: e.target.value,
                                      }))
                                    }
                                    onBlur={() => handlePromoPriceBlur(row)}
                                    className="w-20 px-2 py-1 rounded-lg bg-[#09090B] border border-amber-400/50 text-xs font-mono font-bold text-amber-200 outline-none"
                                  />
                                </div>
                              )}

                              <button
                                type="button"
                                data-testid={`adega-toggle-combo-${row.item.id}`}
                                disabled={busyItemId === row.item.id}
                                onClick={() =>
                                  void upsertConfig(row, { is_combo: !row.effectiveIsCombo })
                                }
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition ${
                                  row.effectiveIsCombo
                                    ? "bg-sky-400 text-zinc-950 border-sky-300"
                                    : "bg-[#09090B] text-zinc-300 border-zinc-700"
                                }`}
                              >
                                🧊 Combo
                              </button>

                              <button
                                type="button"
                                data-testid={`adega-toggle-temp-${row.item.id}`}
                                disabled={busyItemId === row.item.id}
                                onClick={() =>
                                  void upsertConfig(row, {
                                    oferece_temperatura: !row.effectiveOfereceTemperatura,
                                  })
                                }
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition ${
                                  row.effectiveOfereceTemperatura
                                    ? "bg-emerald-400 text-zinc-950 border-emerald-300"
                                    : "bg-[#09090B] text-zinc-300 border-zinc-700"
                                }`}
                              >
                                ❄️ Gelada/Natural
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* CTA Fixo CONCLUIR em z-[1600] acima da BottomNav (1500) */}
      {canEditPricesAndItems && (
        <div
          className="fixed left-0 right-0 bottom-20 px-5 pointer-events-none"
          style={{ zIndex: 1600 }}
        >
          <div className="max-w-xl mx-auto pointer-events-auto">
            <button
              type="button"
              data-testid="adega-cardapio-concluir-btn"
              onClick={() => navigate(backPath)}
              className="w-full py-3.5 px-5 rounded-2xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 font-sans text-sm font-extrabold uppercase tracking-wider shadow-xl inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Check size={17} />
              <span>CONCLUIR</span>
            </button>
          </div>
        </div>
      )}

      {/* Modal-Wizard Guiado em 3 Passos + Prévia ao Vivo */}
      <AdegaMenuWizardModal
        isOpen={showItemModal}
        mode="store"
        title={wizardTitle}
        isEditing={Boolean(editingResolved)}
        isEditingGlobalCatalogItemInStore={Boolean(
          editingResolved && !editingResolved.isCustomOwn,
        )}
        initialDraft={wizardDraft}
        catalogItems={catalogItems}
        saving={savingItem}
        errorMsg={errorMsg}
        onClose={() => setShowItemModal(false)}
        onSubmit={handleSaveWizard}
      />

      {/* Modal Construtor de Combos (+ Combo) */}
      <AdegaComboBuilderModal
        isOpen={showComboModal}
        editingCombo={editingCombo}
        availableItems={mergedItems}
        saving={savingCombo}
        errorMsg={errorMsg}
        onClose={() => {
          setShowComboModal(false);
          setEditingCombo(null);
        }}
        onSubmit={handleSaveCombo}
      />

      {/* Modal Dark Gamer/Bet Resetar Cardápio Padrão (zero window.confirm) */}
      {showResetModal && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="adega-reset-confirm-modal"
          className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          style={{ zIndex: 10050 }}
        >
          <div className="w-full max-w-md rounded-3xl bg-[#121215] border border-amber-500/40 p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 flex items-center justify-center text-amber-300 shrink-0">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h2 className="font-sans text-base font-bold text-white m-0">
                  Resetar Cardápio Padrão?
                </h2>
                <p className="text-xs text-zinc-400 mt-1 m-0 leading-relaxed">
                  Isso restaurará todos os preços e itens da sua adega para o catálogo padrão oficial da UBT e removerá seus itens próprios. O catálogo global e outras adegas não são afetados.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowResetModal(false)}
                className="px-4 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-xs font-bold text-zinc-300 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="adega-confirm-reset-btn"
                disabled={resetting}
                onClick={() => void handleConfirmResetDefault()}
                className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#09090B] border-0 text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {resetting ? "Restaurando..." : "Sim, restaurar padrão"}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Modal Importação Inteligente (Foto IA ou Planilha Excel/CSV) */}
      <MenuSmartImportModal
        open={showSmartImportModal}
        vertical="adegas"
        defaultCatalog={defaultAdegaImportCatalog}
        onClose={() => setShowSmartImportModal(false)}
        onApplyImport={async (selectedItems: MatchedImportedMenuItem[]) => {
          const targetUid = effectiveProviderUid || overrideProviderUid || user?.uid;
          if (!targetUid) throw new Error("Sessão da adega não identificada.");
          let matchedSaved = 0;
          let newSaved = 0;
          const nowIso = new Date().toISOString();

          for (const item of selectedItems) {
            const cleanName = item.nome.trim();
            if (!cleanName) continue;
            const fullName =
              item.volume.trim() &&
              !cleanName.toLowerCase().includes(item.volume.trim().toLowerCase())
                ? `${cleanName} ${item.volume.trim()}`
                : cleanName;
            const price = Number(item.preco_unico ?? 0);
            const normName = normalizeAdegaProductName(fullName);

            if (item.status === "MATCH_PADRAO" && item.matchedCatalogId) {
              const { error } = await supabase.from("prestador_adega_cardapio_config").upsert(
                {
                  prestador_id: targetUid,
                  item_id: item.matchedCatalogId,
                  produto_padrao_id: item.matchedCatalogId,
                  nome_normalizado: normName,
                  preco_venda: Number(price.toFixed(2)),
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
              const secao: AdegaSecaoKey =
                catLower.includes("nao alcool") ||
                catLower.includes("não alcool") ||
                catLower.includes("refri") ||
                catLower.includes("agua") ||
                catLower.includes("água") ||
                catLower.includes("suco") ||
                catLower.includes("energ")
                  ? "nao_alcoolicos"
                  : catLower.includes("tabac") || catLower.includes("cigar") || catLower.includes("essenc")
                    ? "cigarros_tabacaria"
                    : catLower.includes("gelo") || catLower.includes("carv") || catLower.includes("conven") || catLower.includes("petisc")
                      ? "conveniencia"
                      : "bebidas_alcoolicas";

              const { data: inserted, error: insErr } = await supabase
                .from("adega_catalogo_itens")
                .insert({
                  prestador_id: targetUid,
                  secao,
                  tipo_produto: item.categoria.trim() || "Diversos",
                  marca: "Próprio",
                  nome: fullName,
                  nome_normalizado: normName,
                  descricao: item.descricao.trim() || item.volume.trim() || null,
                  preco_sugerido: Number(price.toFixed(2)),
                  proibido_menores: secao === "bebidas_alcoolicas" || secao === "cigarros_tabacaria",
                  suporta_temperatura: supportsTemperatureForSection(secao),
                  is_combo: false,
                  ativo_padrao: true,
                  ordem: 999,
                })
                .select("id")
                .single();
              if (insErr || !inserted?.id) {
                throw insErr || new Error(`Falha ao cadastrar "${fullName}".`);
              }

              const { error: cfgErr } = await supabase
                .from("prestador_adega_cardapio_config")
                .upsert(
                  {
                    prestador_id: targetUid,
                    item_id: inserted.id,
                    produto_padrao_id: null,
                    nome_custom: fullName,
                    nome_normalizado: normName,
                    descricao_custom: item.descricao.trim() || null,
                    preco_venda: Number(price.toFixed(2)),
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

          await loadMenu();
          return { matchedSaved, newSaved };
        }}
      />
    </div>
  );
}
