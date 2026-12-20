import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Edit3,
  Flame,
  Layers,
  List,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Store,
  Trash2,
  Wine,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useTableSort } from "@/hooks/useTableSort";
import { SortableTableHeader } from "@/components/admin/SortableTableHeader";
import { useAssociationPermissions } from "@/hooks/useAssociationPermissions";
import { useActivePlatformSplit } from "@/hooks/useActivePlatformSplit";
import { grossToNetPrice } from "@/lib/splitPriceCalculator";
import { SplitBrutoLiquidoInputs } from "@/components/SplitBrutoLiquidoInputs";
import {
  ADEGA_SECOES,
  ADEGA_SECAO_LABELS,
  formatBrl,
  normalizeAdegaProductName,
  supportsTemperatureForSection,
  type AdegaCatalogItem,
  type AdegaSecaoKey,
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
  groupAdegaHomologos,
  type AdegaHomologoGroup,
  type RawAdegaNewProductRecord,
} from "@/lib/adegaHomologosSanitizer";

interface StoreOfferRow {
  configId: string;
  prestadorId: string;
  storeName: string;
  precoVenda: number;
  emPromocao: boolean;
  precoPromocional: number | null;
  ativo: boolean;
}

function buildEmptyAdminDraft(secao: AdegaSecaoKey = "bebidas_alcoolicas"): AdegaWizardDraft {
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
    ordem: "99",
  };
}

export default function AdminAdegasProdutosPage() {
  const perms = useAssociationPermissions("adegas");
  const isReadOnly = perms.isReadOnlyCollaborator;
  const split = useActivePlatformSplit();

  const [activeTab, setActiveTab] = useState<"padrao" | "novos">("padrao");
  const [items, setItems] = useState<AdegaCatalogItem[]>([]);
  const [offersByStandardId, setOffersByStandardId] = useState<Record<string, StoreOfferRow[]>>({});
  const [unitsSoldByStandardId, setUnitsSoldByStandardId] = useState<Record<string, number>>({});
  const [newProductRecords, setNewProductRecords] = useState<RawAdegaNewProductRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Filtros multi-select ON/OFF na aba Padrão
  const [activeSecoes, setActiveSecoes] = useState<AdegaSecaoKey[]>([]);
  const [onlyCombos, setOnlyCombos] = useState(false);
  const [onlyPromos, setOnlyPromos] = useState(false);
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [activeSubgrupo, setActiveSubgrupo] = useState<string>("todos");
  const [activeMarca, setActiveMarca] = useState<string>("todas");
  const [search, setSearch] = useState("");
  const [novosSearch, setNovosSearch] = useState("");
  const [viewMode, setViewMode] = useState<"table" | "grouped">("table");
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  // Modal-Wizard 3 passos (Criar/Editar no Padrão)
  const [showFormModal, setShowFormModal] = useState(false);
  const [wizardTitle, setWizardTitle] = useState("Novo Produto no Catálogo de Adegas");
  const [draft, setDraft] = useState<AdegaWizardDraft>(() => buildEmptyAdminDraft());
  const [saving, setSaving] = useState(false);

  // Modal Ver Adegas
  const [viewingStoresItem, setViewingStoresItem] = useState<AdegaCatalogItem | null>(null);

  // Modal Excluir (zero window.confirm)
  const [deleteTarget, setDeleteTarget] = useState<AdegaCatalogItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Modal Padronizar & Mesclar Homólogos (Aba Novos -> Padrão)
  const [promoteGroup, setPromoteGroup] = useState<AdegaHomologoGroup | null>(null);
  const [promoteNome, setPromoteNome] = useState("");
  const [promoteSecao, setPromoteSecao] = useState<AdegaSecaoKey>("bebidas_alcoolicas");
  const [promoteTipo, setPromoteTipo] = useState("");
  const [promoteMarca, setPromoteMarca] = useState("");
  const [promoteVolume, setPromoteVolume] = useState("");
  const [promotePreco, setPromotePreco] = useState("0,00");
  const [selectedHomologoConfigIds, setSelectedHomologoConfigIds] = useState<string[]>([]);
  const [extraHomologoSearch, setExtraHomologoSearch] = useState("");
  const [promoting, setPromoting] = useState(false);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const { data, error } = await (supabase as any).rpc("admin_list_adega_catalog_with_avg");
      if (error) throw error;
      const officialItems = Array.isArray(data) ? (data as AdegaCatalogItem[]) : [];
      setItems(officialItems);

      const officialIdSet = new Set(officialItems.map((i) => String(i.id)));

      // Carregamento auxiliar não-bloqueante: configs das lojas, catálogo próprio, nomes das lojas e vendas pagas
      try {
        const [cfgRes, customCatRes, storesRes, ordersRes, orderItemsRes] = await Promise.all([
          supabase
            .from("prestador_adega_cardapio_config")
            .select(
              "id, prestador_id, item_id, produto_padrao_id, nome_custom, marca_custom, descricao_custom, preco_venda, em_promocao, preco_promocional, is_combo, ativo, em_estoque",
            ),
          supabase
            .from("adega_catalogo_itens")
            .select("id, prestador_id, secao, tipo_produto, marca, nome, descricao, proibido_menores, suporta_temperatura, is_combo")
            .not("prestador_id", "is", null),
          supabase.from("prestador_adega").select("user_id, nome_fantasia"),
          supabase
            .from("adega_pedidos")
            .select("id, status, payment_status")
            .eq("payment_status", "paid"),
          supabase
            .from("adega_pedido_itens")
            .select("pedido_id, item_id, quantidade"),
        ]);

        const storeNameByUid = new Map<string, string>();
        if (Array.isArray(storesRes?.data)) {
          for (const s of storesRes.data as Array<{ user_id: string; nome_fantasia?: string }>) {
            storeNameByUid.set(String(s.user_id), String(s.nome_fantasia || "Adega Parceira"));
          }
        }

        const customCatById = new Map<string, any>();
        if (Array.isArray(customCatRes?.data)) {
          for (const c of customCatRes.data) {
            customCatById.set(String(c.id), c);
          }
        }

        const validOrderIds = new Set<string>();
        if (Array.isArray(ordersRes?.data)) {
          for (const o of ordersRes.data as Array<{ id: string; status?: string }>) {
            if (String(o.status || "").toLowerCase() !== "cancelled") {
              validOrderIds.add(String(o.id));
            }
          }
        }

        const unitsByItemId = new Map<string, number>();
        if (Array.isArray(orderItemsRes?.data)) {
          for (const oi of orderItemsRes.data as Array<{
            pedido_id: string;
            item_id?: string | null;
            quantidade?: number;
          }>) {
            if (!oi.item_id || !validOrderIds.has(String(oi.pedido_id))) continue;
            const prev = unitsByItemId.get(String(oi.item_id)) || 0;
            unitsByItemId.set(String(oi.item_id), prev + Math.max(0, Number(oi.quantidade || 0)));
          }
        }

        const nextOffers: Record<string, StoreOfferRow[]> = {};
        const nextUnitsByStd: Record<string, number> = {};
        for (const stdId of officialIdSet) {
          nextUnitsByStd[stdId] = unitsByItemId.get(stdId) || 0;
        }

        const nextNewRecords: RawAdegaNewProductRecord[] = [];
        const allConfigs = Array.isArray(cfgRes?.data) ? (cfgRes.data as any[]) : [];

        for (const cfg of allConfigs) {
          const itemId = String(cfg.item_id || "");
          const explicitStdId = cfg.produto_padrao_id ? String(cfg.produto_padrao_id) : null;
          const resolvedStdId =
            explicitStdId && officialIdSet.has(explicitStdId)
              ? explicitStdId
              : officialIdSet.has(itemId)
                ? itemId
                : null;

          const prestadorId = String(cfg.prestador_id || "");
          const storeName = storeNameByUid.get(prestadorId) || "Adega Parceira";
          const precoVenda = Number(cfg.preco_venda || 0);

          if (resolvedStdId) {
            if (!nextOffers[resolvedStdId]) nextOffers[resolvedStdId] = [];
            nextOffers[resolvedStdId].push({
              configId: String(cfg.id || `${prestadorId}-${itemId}`),
              prestadorId,
              storeName,
              precoVenda,
              emPromocao: Boolean(cfg.em_promocao),
              precoPromocional:
                cfg.preco_promocional !== undefined && cfg.preco_promocional !== null
                  ? Number(cfg.preco_promocional)
                  : null,
              ativo: Boolean(cfg.ativo),
            });
            // Agrega vendas de homólogos vinculados via produto_padrao_id
            if (itemId && itemId !== resolvedStdId) {
              nextUnitsByStd[resolvedStdId] =
                (nextUnitsByStd[resolvedStdId] || 0) + (unitsByItemId.get(itemId) || 0);
            }
          } else {
            const customMeta = customCatById.get(itemId);
            const isCombo = Boolean(cfg.is_combo || customMeta?.is_combo);
            const originalName = String(
              (cfg.nome_custom && String(cfg.nome_custom).trim()) || customMeta?.nome || "",
            ).trim();
            if (!originalName || isCombo) continue;
            nextNewRecords.push({
              configId: String(cfg.id || `${prestadorId}-${itemId}`),
              itemId,
              prestadorId,
              storeName,
              originalName,
              secao: (customMeta?.secao as AdegaSecaoKey) || "bebidas_alcoolicas",
              tipoProduto: String(customMeta?.tipo_produto || "Cerveja"),
              marca: String(
                (cfg.marca_custom && String(cfg.marca_custom).trim()) ||
                  customMeta?.marca ||
                  "Diversos",
              ),
              descricao: cfg.descricao_custom ?? customMeta?.descricao ?? null,
              precoVenda,
              unitsSold: unitsByItemId.get(itemId) || 0,
              isCombo,
              proibidoMenores: Boolean(customMeta?.proibido_menores),
              suportaTemperatura: Boolean(customMeta?.suporta_temperatura ?? true),
            });
          }
        }

        setOffersByStandardId(nextOffers);
        setUnitsSoldByStandardId(nextUnitsByStd);
        setNewProductRecords(nextNewRecords);
      } catch {
        // Fallback gracioso em testes com mocks parciais
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Não foi possível carregar o catálogo oficial de Adegas.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const homologoGroups = useMemo(
    () => groupAdegaHomologos(newProductRecords),
    [newProductRecords],
  );

  const filteredHomologoGroups = useMemo(() => {
    const q = novosSearch.trim().toLowerCase();
    if (!q) return homologoGroups;
    return homologoGroups.filter(
      (g) =>
        g.suggestedName.toLowerCase().includes(q) ||
        g.variants.some((v) => v.toLowerCase().includes(q)) ||
        g.items.some((it) => it.storeName.toLowerCase().includes(q)),
    );
  }, [homologoGroups, novosSearch]);

  const singleSecaoForTaxonomy: "todas" | AdegaSecaoKey =
    activeSecoes.length === 1 ? activeSecoes[0] : "todas";

  const subgroupOptions = useMemo(
    () => extractAdegaSubgroups(items, singleSecaoForTaxonomy),
    [items, singleSecaoForTaxonomy],
  );
  const brandOptions = useMemo(
    () => extractAdegaBrands(items, singleSecaoForTaxonomy, activeSubgrupo),
    [items, singleSecaoForTaxonomy, activeSubgrupo],
  );

  const getItemLiveMetrics = useCallback(
    (item: AdegaCatalogItem) => {
      const offers = (offersByStandardId[item.id] || []).filter(
        (o) => o.ativo && o.precoVenda > 0,
      );
      const hasLiveOffers = offers.length > 0;
      const liveAvg = hasLiveOffers
        ? Number(
            (offers.reduce((acc, o) => acc + o.precoVenda, 0) / offers.length).toFixed(2),
          )
        : item.media_preco_prestadores !== null &&
            item.media_preco_prestadores !== undefined &&
            Number(item.media_preco_prestadores) > 0
          ? Number(item.media_preco_prestadores)
          : null;
      const activeStoresCount = hasLiveOffers
        ? offers.length
        : Number(item.total_prestadores_ativos || 0);
      const hasAnyPromo = offers.some((o) => o.emPromocao);
      const unitsSold = unitsSoldByStandardId[item.id] || 0;
      return { offers, liveAvg, activeStoresCount, hasAnyPromo, unitsSold };
    },
    [offersByStandardId, unitsSoldByStandardId],
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const subKey = activeSubgrupo !== "todos" ? normalizeTaxonomyKey(activeSubgrupo) : null;
    const marcaKey = activeMarca !== "todas" ? normalizeTaxonomyKey(activeMarca) : null;

    return items.filter((item) => {
      if (activeSecoes.length > 0 && !activeSecoes.includes(item.secao)) return false;
      if (onlyCombos && !item.is_combo) return false;
      if (onlyPromos && !getItemLiveMetrics(item).hasAnyPromo) return false;
      if (statusFilter === "active" && !item.ativo_padrao) return false;
      if (statusFilter === "inactive" && item.ativo_padrao) return false;
      if (subKey && normalizeTaxonomyKey(item.tipo_produto) !== subKey) return false;
      if (marcaKey && normalizeTaxonomyKey(item.marca) !== marcaKey) return false;
      if (!q) return true;
      return (
        item.nome.toLowerCase().includes(q) ||
        item.marca.toLowerCase().includes(q) ||
        item.tipo_produto.toLowerCase().includes(q) ||
        String(item.descricao || "").toLowerCase().includes(q)
      );
    });
  }, [
    items,
    activeSecoes,
    onlyCombos,
    onlyPromos,
    statusFilter,
    activeSubgrupo,
    activeMarca,
    search,
    getItemLiveMetrics,
  ]);

  const adegaSortExtractors = useMemo(
    () => ({
      tipo: (item: AdegaCatalogItem) => item.tipo_produto || "",
      marca: (item: AdegaCatalogItem) => item.marca || "",
      nome: (item: AdegaCatalogItem) => item.nome || "",
      preco_sugerido: (item: AdegaCatalogItem) => Number(item.preco_sugerido || 0),
      media_prestadores: (item: AdegaCatalogItem) =>
        Number(getItemLiveMetrics(item).liveAvg || 0),
      unidades_vendidas: (item: AdegaCatalogItem) => getItemLiveMetrics(item).unitsSold,
      ativo: (item: AdegaCatalogItem) => Boolean(item.ativo_padrao),
    }),
    [getItemLiveMetrics],
  );

  const {
    sortedRows: sortedAdegaItems,
    sortConfig: adegaSort,
    toggleSort: toggleAdegaSort,
  } = useTableSort(filteredItems, adegaSortExtractors, { key: "nome", direction: "asc" });

  const groupedBuckets = useMemo(
    () => groupAdegaItemsBySubgroup(sortedAdegaItems, (i) => i.tipo_produto),
    [sortedAdegaItems],
  );

  const openCreateModal = () => {
    if (isReadOnly) return;
    const secaoInit: AdegaSecaoKey =
      activeSecoes.length === 1 ? activeSecoes[0] : "bebidas_alcoolicas";
    const base = buildEmptyAdminDraft(secaoInit);
    if (activeSubgrupo !== "todos") base.tipo_produto = activeSubgrupo;
    if (activeMarca !== "todas") base.marca = activeMarca;
    setWizardTitle("Novo Produto no Catálogo de Adegas");
    setDraft(base);
    setShowFormModal(true);
  };

  const openEditModal = (item: AdegaCatalogItem) => {
    if (isReadOnly) return;
    setWizardTitle("Editar Produto Oficial");
    setDraft({
      id: item.id,
      secao: item.secao,
      tipo_produto: item.tipo_produto,
      marca: item.marca,
      nome: item.nome,
      descricao: item.descricao || "",
      preco: Number(item.preco_sugerido || 0).toFixed(2).replace(".", ","),
      preco_promocional: "",
      proibido_menores: Boolean(item.proibido_menores),
      suporta_temperatura:
        item.suporta_temperatura !== undefined
          ? Boolean(item.suporta_temperatura)
          : supportsTemperatureForSection(item.secao),
      is_combo: Boolean(item.is_combo),
      em_promocao: false,
      ativo_padrao: Boolean(item.ativo_padrao),
      ordem: String(item.ordem ?? 99),
    });
    setShowFormModal(true);
  };

  const handleSaveWizard = async (resolved: AdegaWizardDraft) => {
    if (isReadOnly) return;
    const parsedPrice = Number(resolved.preco.replace(",", ".").trim());
    const parsedOrdem = Math.max(1, Number.parseInt(resolved.ordem || "99", 10) || 99);

    setSaving(true);
    setErrorMsg(null);
    try {
      const payload = {
        secao: resolved.secao,
        tipo_produto: resolved.tipo_produto.trim(),
        marca: resolved.marca.trim(),
        nome: resolved.nome.trim(),
        nome_normalizado: normalizeAdegaProductName(resolved.nome),
        descricao: resolved.descricao.trim() || null,
        preco_sugerido: Number(parsedPrice.toFixed(2)),
        proibido_menores: resolved.proibido_menores,
        suporta_temperatura: resolved.suporta_temperatura,
        is_combo: resolved.is_combo,
        ativo_padrao: resolved.ativo_padrao,
        ordem: parsedOrdem,
        updated_at: new Date().toISOString(),
      };

      if (resolved.id) {
        const { error } = await supabase
          .from("adega_catalogo_itens")
          .update(payload)
          .eq("id", resolved.id)
          .is("prestador_id", null);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("adega_catalogo_itens").insert({
          ...payload,
          prestador_id: null,
        });
        if (error) throw error;
      }

      setShowFormModal(false);
      await loadCatalog();
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao salvar produto no catálogo global de Adegas.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (item: AdegaCatalogItem) => {
    if (isReadOnly) return;
    try {
      const { error } = await supabase
        .from("adega_catalogo_itens")
        .update({ ativo_padrao: !item.ativo_padrao, updated_at: new Date().toISOString() })
        .eq("id", item.id)
        .is("prestador_id", null);
      if (error) throw error;
      setItems((prev) =>
        prev.map((row) =>
          row.id === item.id ? { ...row, ativo_padrao: !item.ativo_padrao } : row,
        ),
      );
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao atualizar status do produto.");
    }
  };

  const handleConfirmDelete = async () => {
    if (isReadOnly || !deleteTarget) return;
    setDeleting(true);
    try {
      const { error } = await supabase
        .from("adega_catalogo_itens")
        .delete()
        .eq("id", deleteTarget.id)
        .is("prestador_id", null);
      if (error) throw error;
      setDeleteTarget(null);
      await loadCatalog();
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao excluir produto.");
    } finally {
      setDeleting(false);
    }
  };

  const openPromoteModal = (group: AdegaHomologoGroup) => {
    if (isReadOnly) return;
    setPromoteGroup(group);
    setPromoteNome(group.suggestedName);
    setPromoteSecao(group.suggestedSecao);
    setPromoteTipo(group.suggestedTipo || "Cerveja");
    setPromoteMarca(group.suggestedMarca || "Diversos");
    setPromoteVolume(group.suggestedVolume || "");
    setPromotePreco(
      group.averagePrice > 0 ? group.averagePrice.toFixed(2).replace(".", ",") : "0,00",
    );
    setSelectedHomologoConfigIds(group.items.map((it) => it.configId));
    setExtraHomologoSearch("");
  };

  const extraHomologoCandidates = useMemo(() => {
    if (!promoteGroup) return [];
    const inGroupIds = new Set(promoteGroup.items.map((i) => i.configId));
    const q = extraHomologoSearch.trim().toLowerCase();
    return newProductRecords
      .filter((rec) => !inGroupIds.has(rec.configId))
      .filter((rec) => {
        if (!q) return false;
        return (
          rec.originalName.toLowerCase().includes(q) ||
          rec.storeName.toLowerCase().includes(q)
        );
      })
      .slice(0, 12);
  }, [promoteGroup, newProductRecords, extraHomologoSearch]);

  const handleConfirmPromoteHomologos = async () => {
    if (isReadOnly || !promoteGroup) return;
    const cleanName = promoteNome.trim();
    if (!cleanName) {
      toast.error("Informe o nome oficial canônico do produto.");
      return;
    }
    const parsedPrice = Number(promotePreco.replace(",", ".").trim());
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      toast.error("Informe um preço sugerido válido.");
      return;
    }
    if (selectedHomologoConfigIds.length === 0) {
      toast.error("Selecione pelo menos um item homólogo para vincular ao Padrão.");
      return;
    }

    setPromoting(true);
    setErrorMsg(null);
    try {
      const normName = normalizeAdegaProductName(cleanName);
      const existingCanonical = items.find(
        (it) => normalizeAdegaProductName(it.nome) === normName,
      );

      let canonicalId = existingCanonical?.id || null;
      if (!canonicalId) {
        const firstSelected = newProductRecords.find((r) =>
          selectedHomologoConfigIds.includes(r.configId),
        );
        const { data: inserted, error: insErr } = await supabase
          .from("adega_catalogo_itens")
          .insert({
            prestador_id: null,
            secao: promoteSecao,
            tipo_produto: promoteTipo.trim() || "Cerveja",
            marca: promoteMarca.trim() || "Diversos",
            nome: cleanName,
            nome_normalizado: normName,
            descricao: promoteVolume.trim() || null,
            preco_sugerido: Number(parsedPrice.toFixed(2)),
            proibido_menores:
              firstSelected?.proibidoMenores ??
              (promoteSecao === "bebidas_alcoolicas" || promoteSecao === "cigarros_tabacaria"),
            suporta_temperatura:
              firstSelected?.suportaTemperatura ?? supportsTemperatureForSection(promoteSecao),
            is_combo: false,
            ativo_padrao: true,
            ordem: 99,
            updated_at: new Date().toISOString(),
          })
          .select("id")
          .single();
        if (insErr || !inserted?.id) {
          throw insErr || new Error("Não foi possível criar o produto oficial no Padrão.");
        }
        canonicalId = String(inserted.id);
      }

      // Atualiza produto_padrao_id e nome_normalizado nos homólogos selecionados PRESERVANDO preco_venda de cada loja!
      const { error: updErr } = await supabase
        .from("prestador_adega_cardapio_config")
        .update({
          produto_padrao_id: canonicalId,
          nome_normalizado: normName,
          updated_at: new Date().toISOString(),
        })
        .in("id", selectedHomologoConfigIds);
      if (updErr) throw updErr;

      toast.success(
        `"${cleanName}" padronizado com ${selectedHomologoConfigIds.length} vínculo(s) preservando os preços de cada Adega.`,
      );
      setPromoteGroup(null);
      await loadCatalog();
    } catch (err: any) {
      const msg = err?.message || "Erro ao mesclar homólogos no Cardápio Padrão.";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setPromoting(false);
    }
  };

  const renderTableRow = (item: AdegaCatalogItem) => {
    const metrics = getItemLiveMetrics(item);
    const displayAvg = metrics.liveAvg;
    const estNetAvg =
      displayAvg !== null ? grossToNetPrice(displayAvg, split.ubtTotalFeePercent) : null;

    return (
      <tr
        key={item.id}
        data-testid={`admin-adega-row-${item.id}`}
        className="border-b border-zinc-800/70 hover:bg-zinc-900/50 transition-colors"
      >
        <td className="py-3 px-4 text-xs">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="font-bold text-white">{item.nome}</span>
            {item.proibido_menores && (
              <span className="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/35 text-[10px] font-mono font-bold text-rose-300">
                +18
              </span>
            )}
            {item.suporta_temperatura && (
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-[10px] font-bold text-emerald-300">
                ❄️ Temp
              </span>
            )}
            {item.is_combo && (
              <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/35 text-[10px] font-bold text-sky-300">
                🧊 Combo
              </span>
            )}
            {metrics.hasAnyPromo && (
              <span className="px-1.5 py-0.5 rounded bg-amber-400/15 border border-amber-400/35 text-[10px] font-bold text-amber-300 inline-flex items-center gap-0.5">
                <Flame size={9} /> Promo
              </span>
            )}
          </div>
          <div className="text-[11px] text-zinc-400 mt-0.5">
            {item.tipo_produto} · {item.marca}
            {item.descricao ? ` · ${item.descricao}` : ""} ·{" "}
            <span className="text-zinc-500">{ADEGA_SECAO_LABELS[item.secao]}</span>
          </div>
        </td>

        <td
          data-testid={`admin-adega-sugerido-${item.id}`}
          className="py-3 px-4 text-right font-mono text-xs font-bold text-zinc-200 whitespace-nowrap"
        >
          {formatBrl(item.preco_sugerido)}
        </td>

        <td
          data-testid={`admin-adega-media-${item.id}`}
          className="py-3 px-4 text-right font-mono text-xs whitespace-nowrap"
        >
          {displayAvg !== null ? (
            <div>
              <span className="font-bold text-[#00E676]">{formatBrl(displayAvg)}</span>
              {estNetAvg !== null && (
                <div className="text-[10px] text-emerald-300/80">
                  Líq. {formatBrl(estNetAvg)}
                </div>
              )}
              <div className="text-[10px] text-zinc-500">
                {metrics.activeStoresCount}{" "}
                {metrics.activeStoresCount === 1 ? "adega ativa" : "adegas ativas"}
              </div>
            </div>
          ) : (
            <span className="text-zinc-500">—</span>
          )}
        </td>

        <td
          data-testid={`admin-adega-sold-${item.id}`}
          className="py-3 px-4 text-right font-mono text-xs font-bold text-white whitespace-nowrap"
        >
          {metrics.unitsSold}
        </td>

        {/* Exatamente 4 ações: Editar, ON/OFF, Ver Adegas, Excluir */}
        <td className="py-3 px-4 text-right whitespace-nowrap">
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              data-testid={`admin-adega-view-stores-${item.id}`}
              onClick={() => setViewingStoresItem(item)}
              className="px-2.5 py-1.5 rounded-lg bg-[#09090B] hover:bg-zinc-800 border border-zinc-700 text-[11px] font-bold text-sky-300 inline-flex items-center gap-1 cursor-pointer"
            >
              <Store size={12} />
              <span>Ver Adegas</span>
            </button>

            {!isReadOnly && (
              <>
                <button
                  type="button"
                  data-testid={`admin-adega-toggle-${item.id}`}
                  onClick={() => void handleToggleActive(item)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                    item.ativo_padrao
                      ? "bg-[#00E676]/15 border-[#00E676]/40 text-[#00E676]"
                      : "bg-zinc-900 border-zinc-700 text-zinc-400"
                  }`}
                >
                  {item.ativo_padrao ? "ON" : "OFF"}
                </button>
                <button
                  type="button"
                  data-testid={`admin-adega-edit-${item.id}`}
                  aria-label={`Editar ${item.nome}`}
                  onClick={() => openEditModal(item)}
                  className="px-2.5 py-1.5 rounded-lg bg-[#09090B] hover:bg-zinc-800 border border-zinc-700 text-[11px] font-bold text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Edit3 size={12} />
                  <span>Editar</span>
                </button>
                <button
                  type="button"
                  data-testid={`admin-adega-delete-${item.id}`}
                  aria-label={`Excluir ${item.nome}`}
                  onClick={() => setDeleteTarget(item)}
                  className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/35 text-[11px] font-bold text-rose-300 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 size={12} />
                  <span>Excluir</span>
                </button>
              </>
            )}
          </div>
        </td>
      </tr>
    );
  };

  const viewingStoresOffers = useMemo(() => {
    if (!viewingStoresItem) return [];
    return offersByStandardId[viewingStoresItem.id] || [];
  }, [viewingStoresItem, offersByStandardId]);

  return (
    <div
      data-testid="admin-adegas-produtos-page"
      className="min-h-full bg-[#09090B] text-white font-sans p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto"
    >
      {/* Header */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[#09090B] border border-[#00E676]/35 flex items-center justify-center text-[#00E676] shrink-0">
            <Wine size={24} />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-sans text-xl font-bold text-white m-0">
                Adegas — Cardápio Padrão &amp; Homólogos
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#00E676]/15 text-[#00E676] border border-[#00E676]/35">
                {items.length} no Padrão
              </span>
              {homologoGroups.length > 0 && (
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-400/15 text-amber-300 border border-amber-400/35">
                  {homologoGroups.length} novo(s) p/ sanitizar
                </span>
              )}
              {isReadOnly && (
                <span
                  data-testid="admin-adegas-readonly-badge"
                  className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-zinc-800 text-zinc-300 border border-zinc-700 inline-flex items-center gap-1"
                >
                  <Lock size={11} />
                  Somente leitura
                </span>
              )}
            </div>
            <p className="text-xs text-zinc-400 mt-1 m-0">
              Gerencie o catálogo oficial com Preço Médio real, Unidades Vendidas e padronize
              produtos novos mesclando homólogos sem alterar o preço individual de cada Adega.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadCatalog()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#09090B] hover:bg-zinc-900 border border-zinc-800 text-xs font-bold text-zinc-200 cursor-pointer"
          >
            <RefreshCw
              size={14}
              className={loading ? "animate-spin text-[#00E676]" : "text-[#00E676]"}
            />
            <span>Atualizar</span>
          </button>

          {!isReadOnly && (
            <button
              type="button"
              data-testid="admin-adegas-add-btn"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] text-xs font-extrabold border-0 cursor-pointer"
            >
              <Plus size={15} />
              <span>Novo Produto Padrão</span>
            </button>
          )}
        </div>
      </div>

      {/* 2 Abas com contadores ao vivo: Padrão | Novos */}
      <div
        role="tablist"
        data-testid="admin-adegas-cardapio-tabs"
        className="grid grid-cols-2 gap-2 rounded-2xl bg-[#121215] border border-zinc-800 p-1.5 max-w-md"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "padrao"}
          data-testid="admin-adegas-tab-padrao"
          onClick={() => setActiveTab("padrao")}
          className={`py-2.5 px-4 rounded-xl text-xs font-extrabold border cursor-pointer transition flex items-center justify-center gap-2 ${
            activeTab === "padrao"
              ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
              : "bg-transparent text-zinc-300 border-transparent hover:bg-zinc-900"
          }`}
        >
          <span>Padrão</span>
          <span
            className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono ${
              activeTab === "padrao" ? "bg-zinc-950/15 text-zinc-950" : "bg-zinc-800 text-zinc-300"
            }`}
          >
            {items.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "novos"}
          data-testid="admin-adegas-tab-novos"
          onClick={() => setActiveTab("novos")}
          className={`py-2.5 px-4 rounded-xl text-xs font-extrabold border cursor-pointer transition flex items-center justify-center gap-2 ${
            activeTab === "novos"
              ? "bg-amber-400 text-[#09090B] border-amber-300"
              : "bg-transparent text-zinc-300 border-transparent hover:bg-zinc-900"
          }`}
        >
          <Sparkles size={13} />
          <span>Novos</span>
          <span
            className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono ${
              activeTab === "novos"
                ? "bg-zinc-950/15 text-zinc-950"
                : "bg-amber-400/20 text-amber-300"
            }`}
          >
            {homologoGroups.length}
          </span>
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-xl px-4 py-3 bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {/* ===================== ABA A: PADRÃO ===================== */}
      {activeTab === "padrao" && (
        <>
          <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3">
            {/* Chips ON/OFF multi-select (Seções + Combos + Promoções + Status) */}
            <div className="flex flex-wrap items-center gap-1.5">
              {ADEGA_SECOES.map((sec) => {
                const active = activeSecoes.includes(sec.key);
                return (
                  <button
                    key={sec.key}
                    type="button"
                    aria-pressed={active}
                    data-testid={`admin-adegas-chip-${sec.key}`}
                    onClick={() => {
                      setActiveSecoes((prev) =>
                        prev.includes(sec.key)
                          ? prev.filter((s) => s !== sec.key)
                          : [...prev, sec.key],
                      );
                      setActiveSubgrupo("todos");
                      setActiveMarca("todas");
                    }}
                    className={`px-3 py-1.5 rounded-full text-xs border cursor-pointer transition inline-flex items-center gap-1 ${
                      active
                        ? "bg-emerald-400 text-zinc-950 font-extrabold border-emerald-300"
                        : "bg-zinc-900 text-zinc-300 border-zinc-800 hover:border-zinc-600 font-semibold"
                    }`}
                  >
                    {active && <Check size={11} className="stroke-[3]" />}
                    <span>{sec.shortLabel}</span>
                  </button>
                );
              })}

              <button
                type="button"
                aria-pressed={onlyCombos}
                data-testid="admin-adegas-chip-combos"
                onClick={() => setOnlyCombos((v) => !v)}
                className={`px-3 py-1.5 rounded-full text-xs border cursor-pointer transition ${
                  onlyCombos
                    ? "bg-emerald-400 text-zinc-950 font-extrabold border-emerald-300"
                    : "bg-zinc-900 text-sky-300 border-sky-400/35 font-bold"
                }`}
              >
                🧊 Combos
              </button>

              <button
                type="button"
                aria-pressed={onlyPromos}
                data-testid="admin-adegas-chip-promos"
                onClick={() => setOnlyPromos((v) => !v)}
                className={`px-3 py-1.5 rounded-full text-xs border cursor-pointer transition ${
                  onlyPromos
                    ? "bg-emerald-400 text-zinc-950 font-extrabold border-emerald-300"
                    : "bg-zinc-900 text-amber-300 border-amber-400/35 font-bold"
                }`}
              >
                🔥 Promoções
              </button>

              <button
                type="button"
                aria-pressed={statusFilter === "active"}
                data-testid="admin-adegas-chip-ativos"
                onClick={() =>
                  setStatusFilter((prev) => (prev === "active" ? "all" : "active"))
                }
                className={`px-3 py-1.5 rounded-full text-xs border cursor-pointer transition ${
                  statusFilter === "active"
                    ? "bg-emerald-400 text-zinc-950 font-extrabold border-emerald-300"
                    : "bg-zinc-900 text-zinc-300 border-zinc-800 font-semibold"
                }`}
              >
                Ativos
              </button>

              <button
                type="button"
                aria-pressed={statusFilter === "inactive"}
                data-testid="admin-adegas-chip-inativos"
                onClick={() =>
                  setStatusFilter((prev) => (prev === "inactive" ? "all" : "inactive"))
                }
                className={`px-3 py-1.5 rounded-full text-xs border cursor-pointer transition ${
                  statusFilter === "inactive"
                    ? "bg-amber-400 text-zinc-950 font-extrabold border-amber-300"
                    : "bg-zinc-900 text-zinc-300 border-zinc-800 font-semibold"
                }`}
              >
                Inativos
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
              <div className="md:col-span-4 relative">
                <Search
                  size={15}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500"
                />
                <input
                  data-testid="admin-adegas-search"
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar por nome, marca ou subgrupo..."
                  className="w-full h-10 pl-10 pr-4 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none"
                />
              </div>

              <select
                data-testid="admin-adegas-filter-tipo"
                value={activeSubgrupo}
                onChange={(e) => {
                  setActiveSubgrupo(e.target.value);
                  setActiveMarca("todas");
                }}
                className="md:col-span-3 h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-white outline-none"
              >
                <option value="todos">Subgrupo: Todos ({subgroupOptions.length})</option>
                {subgroupOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.value} ({opt.count})
                  </option>
                ))}
              </select>

              <select
                data-testid="admin-adegas-filter-marca"
                value={activeMarca}
                onChange={(e) => setActiveMarca(e.target.value)}
                className="md:col-span-3 h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-white outline-none"
              >
                <option value="todas">Marca: Todas ({brandOptions.length})</option>
                {brandOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.value} ({opt.count})
                  </option>
                ))}
              </select>

              <div className="md:col-span-2 inline-flex rounded-xl bg-[#09090B] border border-zinc-800 p-1">
                <button
                  type="button"
                  data-testid="admin-adegas-view-table"
                  onClick={() => setViewMode("table")}
                  className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 border-0 cursor-pointer ${
                    viewMode === "table"
                      ? "bg-[#00E676] text-[#09090B]"
                      : "bg-transparent text-zinc-400"
                  }`}
                >
                  <List size={13} />
                  <span>Lista</span>
                </button>
                <button
                  type="button"
                  data-testid="admin-adegas-view-grouped"
                  onClick={() => setViewMode("grouped")}
                  className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 border-0 cursor-pointer ${
                    viewMode === "grouped"
                      ? "bg-[#00E676] text-[#09090B]"
                      : "bg-transparent text-zinc-400"
                  }`}
                >
                  <Layers size={13} />
                  <span>Grupos</span>
                </button>
              </div>
            </div>
          </div>

          {loading ? (
            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-10 flex items-center justify-center gap-2 text-xs text-zinc-400">
              <Loader2 size={16} className="animate-spin text-[#00E676]" />
              <span>Carregando catálogo oficial de Adegas...</span>
            </div>
          ) : viewMode === "table" ? (
            <div className="rounded-2xl bg-[#121215] border border-zinc-800 overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-zinc-800 bg-[#09090B]/60">
                    <SortableTableHeader
                      label="Produto"
                      sortKey="nome"
                      sortConfig={adegaSort}
                      onSort={toggleAdegaSort}
                    />
                    <SortableTableHeader
                      label="Preço Sugerido"
                      sortKey="preco_sugerido"
                      sortConfig={adegaSort}
                      onSort={toggleAdegaSort}
                      align="right"
                    />
                    <SortableTableHeader
                      label="Preço Médio (Adegas)"
                      sortKey="media_prestadores"
                      sortConfig={adegaSort}
                      onSort={toggleAdegaSort}
                      align="right"
                    />
                    <SortableTableHeader
                      label="Unid. Vendidas"
                      sortKey="unidades_vendidas"
                      sortConfig={adegaSort}
                      onSort={toggleAdegaSort}
                      align="right"
                    />
                    <th className="py-3 px-4 text-right text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sortedAdegaItems.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-xs text-zinc-500">
                        Nenhum produto encontrado para os filtros aplicados.
                      </td>
                    </tr>
                  ) : (
                    sortedAdegaItems.map(renderTableRow)
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="space-y-3">
              {groupedBuckets.map((bucket) => {
                const isCollapsed = Boolean(collapsedGroups[bucket.key]);
                return (
                  <div
                    key={bucket.key}
                    data-testid={`admin-adega-subgroup-${bucket.key}`}
                    className="rounded-2xl bg-[#121215] border border-zinc-800 overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedGroups((prev) => ({
                          ...prev,
                          [bucket.key]: !prev[bucket.key],
                        }))
                      }
                      className="w-full px-4 py-3 bg-[#09090B]/60 hover:bg-zinc-900 flex items-center justify-between border-0 cursor-pointer text-left"
                    >
                      <span className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-white">
                        {isCollapsed ? (
                          <ChevronRight size={14} className="text-zinc-400" />
                        ) : (
                          <ChevronDown size={14} className="text-[#00E676]" />
                        )}
                        {bucket.label}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[#00E676]/15 text-[#00E676] text-[10px] font-mono font-bold">
                        {bucket.items.length} itens
                      </span>
                    </button>
                    {!isCollapsed && (
                      <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-left">
                          <tbody>{bucket.items.map(renderTableRow)}</tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* ===================== ABA B: NOVOS (HOMÓLOGOS) ===================== */}
      {activeTab === "novos" && (
        <div data-testid="admin-adegas-novos-panel" className="space-y-4">
          <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1">
              <Search
                size={15}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500"
              />
              <input
                data-testid="admin-adegas-novos-search"
                type="text"
                value={novosSearch}
                onChange={(e) => setNovosSearch(e.target.value)}
                placeholder="Buscar produto novo, variante escrita ou adega..."
                className="w-full h-10 pl-10 pr-4 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-amber-400 text-xs text-white outline-none"
              />
            </div>
            <p className="text-[11px] text-zinc-400 m-0">
              Agrupamento automático de homólogos (acentos, caixa e volumes).
            </p>
          </div>

          <div className="rounded-2xl bg-[#121215] border border-zinc-800 overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-zinc-800 bg-[#09090B]/60">
                  <th className="py-3 px-4 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                    Produto Sugerido &amp; Variantes Encontradas
                  </th>
                  <th className="py-3 px-4 text-right text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                    Qtd. Adegas
                  </th>
                  <th className="py-3 px-4 text-right text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                    Unid. Vendidas
                  </th>
                  <th className="py-3 px-4 text-right text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                    Preço Médio
                  </th>
                  <th className="py-3 px-4 text-right text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                    Ação
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredHomologoGroups.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-xs text-zinc-500">
                      Nenhum produto fora do catálogo Padrão aguardando padronização.
                    </td>
                  </tr>
                ) : (
                  filteredHomologoGroups.map((group) => {
                    const estNet = grossToNetPrice(group.averagePrice, split.ubtTotalFeePercent);
                    return (
                      <tr
                        key={group.groupKey}
                        data-testid={`admin-adega-novo-row-${group.groupKey}`}
                        className="border-b border-zinc-800/70 hover:bg-zinc-900/50"
                      >
                        <td className="py-3 px-4 text-xs">
                          <div className="font-bold text-white">{group.suggestedName}</div>
                          <div className="flex flex-wrap gap-1 mt-1">
                            {group.variants.map((variant) => (
                              <span
                                key={variant}
                                className="px-2 py-0.5 rounded-md bg-zinc-900 border border-zinc-700 text-[10px] text-zinc-300"
                              >
                                {variant}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td
                          data-testid={`admin-adega-novo-stores-${group.groupKey}`}
                          className="py-3 px-4 text-right font-mono text-xs font-bold text-amber-300"
                        >
                          {group.storesCount}
                        </td>
                        <td
                          data-testid={`admin-adega-novo-sold-${group.groupKey}`}
                          className="py-3 px-4 text-right font-mono text-xs font-bold text-white"
                        >
                          {group.totalUnitsSold}
                        </td>
                        <td
                          data-testid={`admin-adega-novo-avg-${group.groupKey}`}
                          className="py-3 px-4 text-right font-mono text-xs whitespace-nowrap"
                        >
                          <div className="font-bold text-[#00E676]">
                            {formatBrl(group.averagePrice)}
                          </div>
                          <div className="text-[10px] text-emerald-300/80">
                            Líq. {formatBrl(estNet)}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {!isReadOnly && (
                            <button
                              type="button"
                              data-testid={`admin-adega-promote-group-${group.groupKey}`}
                              onClick={() => openPromoteModal(group)}
                              className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 border-0 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Sparkles size={12} />
                              <span>Add ao cardápio Padrão</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal-Wizard Guiado em 3 Passos (com Bruto ↔ Líquido) */}
      <AdegaMenuWizardModal
        isOpen={showFormModal}
        mode="admin"
        title={wizardTitle}
        isEditing={Boolean(draft.id)}
        initialDraft={draft}
        catalogItems={items}
        saving={saving}
        errorMsg={errorMsg}
        onClose={() => setShowFormModal(false)}
        onSubmit={handleSaveWizard}
      />

      {/* Modal Ver Adegas */}
      {viewingStoresItem && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="admin-adega-stores-modal"
          className="fixed inset-0 z-[2200] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden rounded-3xl bg-[#121215] border border-zinc-800 shadow-2xl">
            <div className="shrink-0 px-5 py-4 border-b border-zinc-800 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="font-sans text-sm font-extrabold text-white m-0 truncate">
                  Adegas que vendem: {viewingStoresItem.nome}
                </h3>
                <p className="text-[11px] text-zinc-400 m-0">
                  Preço Bruto (Cliente) e Líquido estimado ({split.partnerPercent.toFixed(2).replace(".", ",")}%)
                </p>
              </div>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setViewingStoresItem(null)}
                className="w-8 h-8 rounded-xl bg-[#09090B] border border-zinc-800 text-zinc-300 flex items-center justify-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-2">
              {viewingStoresOffers.length === 0 ? (
                <p className="text-xs text-zinc-400 text-center py-6 m-0">
                  Nenhuma Adega vinculada a este produto ainda.
                </p>
              ) : (
                viewingStoresOffers.map((offer) => (
                  <div
                    key={offer.configId}
                    className="rounded-xl bg-[#09090B] border border-zinc-800 px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-white m-0 truncate">{offer.storeName}</p>
                      <p className="text-[10px] text-zinc-400 m-0">
                        {offer.ativo ? "Ativo no cardápio" : "Pausado"}
                      </p>
                    </div>
                    <div className="text-right font-mono shrink-0">
                      <div className="font-bold text-[#00E676]">
                        Bruto: {formatBrl(offer.precoVenda)}
                      </div>
                      <div className="text-[10px] text-emerald-300/80">
                        Líq.: {formatBrl(grossToNetPrice(offer.precoVenda, split.ubtTotalFeePercent))}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Padronização & Mesclagem de Homólogos */}
      {promoteGroup && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="admin-adega-homologos-modal"
          className="fixed inset-0 z-[2200] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-xl max-h-[90dvh] flex flex-col overflow-hidden rounded-3xl bg-[#121215] border border-amber-400/40 shadow-2xl">
            <div className="shrink-0 px-5 py-4 border-b border-zinc-800 flex items-center justify-between gap-2">
              <div>
                <h3 className="font-sans text-base font-extrabold text-white m-0">
                  Padronizar &amp; Mesclar Homólogos
                </h3>
                <p className="text-[11px] text-zinc-400 m-0">
                  Cria/vincula o produto no Padrão preservando o preço individual de cada Adega.
                </p>
              </div>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setPromoteGroup(null)}
                className="w-8 h-8 rounded-xl bg-[#09090B] border border-zinc-800 text-zinc-300 flex items-center justify-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-xs font-extrabold text-white">Nome Oficial Canônico *</span>
                  <input
                    data-testid="admin-homologo-nome-input"
                    type="text"
                    value={promoteNome}
                    onChange={(e) => setPromoteNome(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-700 focus:border-[#00E676] text-sm text-white outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Seção / Grupo</span>
                  <select
                    value={promoteSecao}
                    onChange={(e) => setPromoteSecao(e.target.value as AdegaSecaoKey)}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                  >
                    {ADEGA_SECOES.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Subgrupo / Tipo</span>
                  <input
                    type="text"
                    value={promoteTipo}
                    onChange={(e) => setPromoteTipo(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Marca</span>
                  <input
                    type="text"
                    value={promoteMarca}
                    onChange={(e) => setPromoteMarca(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Volume / Descrição</span>
                  <input
                    type="text"
                    value={promoteVolume}
                    onChange={(e) => setPromoteVolume(e.target.value)}
                    placeholder="Ex.: 600ml, 1L, Lata 350ml"
                    className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                  />
                </label>
              </div>

              <SplitBrutoLiquidoInputs
                grossLabel="Preço Sugerido Bruto (Cliente) *"
                netLabel="Valor Líquido (Estabelecimento)"
                grossValue={promotePreco}
                onGrossChange={setPromotePreco}
                grossInputTestId="admin-homologo-preco-bruto"
                netInputTestId="admin-homologo-preco-liquido"
              />

              {/* Lista de Homólogos Detectados */}
              <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-2">
                <p className="text-xs font-extrabold text-amber-300 m-0">
                  Homólogos detectados ({selectedHomologoConfigIds.length} selecionado(s))
                </p>
                <div className="space-y-1.5">
                  {promoteGroup.items.map((it) => {
                    const checked = selectedHomologoConfigIds.includes(it.configId);
                    return (
                      <label
                        key={it.configId}
                        className="flex items-center justify-between gap-2 rounded-xl bg-[#121215] border border-zinc-800 px-3 py-2 text-xs cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setSelectedHomologoConfigIds((prev) =>
                                e.target.checked
                                  ? [...prev, it.configId]
                                  : prev.filter((id) => id !== it.configId),
                              )
                            }
                            className="accent-[#00E676] w-4 h-4 shrink-0"
                          />
                          <span className="truncate">
                            <strong className="text-white">{it.originalName}</strong>{" "}
                            <span className="text-zinc-400">· {it.storeName}</span>
                          </span>
                        </span>
                        <span className="font-mono font-bold text-[#00E676] shrink-0">
                          {formatBrl(it.precoVenda)}
                        </span>
                      </label>
                    );
                  })}
                </div>

                {/* Busca manual para incluir outros itens da fila Novos na mesma mesclagem */}
                <div className="pt-2 border-t border-zinc-800 space-y-1.5">
                  <input
                    data-testid="admin-homologo-extra-search"
                    type="text"
                    value={extraHomologoSearch}
                    onChange={(e) => setExtraHomologoSearch(e.target.value)}
                    placeholder="Buscar outro item da aba Novos para mesclar junto..."
                    className="w-full h-9 px-3 rounded-xl bg-[#121215] border border-zinc-800 text-xs text-white outline-none"
                  />
                  {extraHomologoCandidates.map((cand) => {
                    const checked = selectedHomologoConfigIds.includes(cand.configId);
                    return (
                      <label
                        key={cand.configId}
                        className="flex items-center justify-between gap-2 rounded-xl bg-[#121215] border border-zinc-800 px-3 py-2 text-xs cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setSelectedHomologoConfigIds((prev) =>
                                e.target.checked
                                  ? [...prev, cand.configId]
                                  : prev.filter((id) => id !== cand.configId),
                              )
                            }
                            className="accent-amber-400 w-4 h-4 shrink-0"
                          />
                          <span className="truncate">
                            <strong className="text-white">{cand.originalName}</strong>{" "}
                            <span className="text-zinc-400">· {cand.storeName}</span>
                          </span>
                        </span>
                        <span className="font-mono text-[#00E676] shrink-0">
                          {formatBrl(cand.precoVenda)}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="shrink-0 px-5 py-3.5 border-t border-zinc-800 bg-[#09090B]/90 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPromoteGroup(null)}
                className="px-4 py-2 rounded-xl bg-[#121215] border border-zinc-700 text-xs font-bold text-zinc-300 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="admin-homologo-confirm-btn"
                disabled={promoting}
                onClick={() => void handleConfirmPromoteHomologos()}
                className="px-5 py-2 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {promoting ? "Padronizando..." : "Confirmar e Vincular ao Padrão"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Excluir (zero window.confirm) */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="admin-adega-delete-modal"
          className="fixed inset-0 z-[2200] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-3xl bg-[#121215] border border-rose-500/40 p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/15 flex items-center justify-center text-rose-400 shrink-0">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h2 className="font-sans text-base font-bold text-white m-0">
                  Excluir produto do catálogo padrão?
                </h2>
                <p className="text-xs text-zinc-400 mt-1 m-0">
                  <strong>{deleteTarget.nome}</strong> será removido do catálogo oficial de Adegas.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-xs font-bold text-zinc-300 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="admin-adega-confirm-delete-btn"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white border-0 text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {deleting ? "Excluindo..." : "Sim, excluir"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
