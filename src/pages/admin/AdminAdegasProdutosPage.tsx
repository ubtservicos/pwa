import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Copy,
  Edit3,
  Layers,
  List,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Wine,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useTableSort } from "@/hooks/useTableSort";
import { SortableTableHeader } from "@/components/admin/SortableTableHeader";
import { useAssociationPermissions } from "@/hooks/useAssociationPermissions";
import {
  ADEGA_SECOES,
  ADEGA_SECAO_LABELS,
  formatBrl,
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

  const [items, setItems] = useState<AdegaCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeSecao, setActiveSecao] = useState<"todas" | AdegaSecaoKey>("todas");
  const [activeSubgrupo, setActiveSubgrupo] = useState<string>("todos");
  const [activeMarca, setActiveMarca] = useState<string>("todas");
  const [search, setSearch] = useState("");
  const [viewMode, setViewMode] = useState<"table" | "grouped">("table");
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  // Modal-Wizard 3 passos
  const [showFormModal, setShowFormModal] = useState(false);
  const [wizardTitle, setWizardTitle] = useState("Novo Produto no Catálogo de Adegas");
  const [draft, setDraft] = useState<AdegaWizardDraft>(() => buildEmptyAdminDraft());
  const [saving, setSaving] = useState(false);

  // Modal Excluir (modal customizado)
  const [deleteTarget, setDeleteTarget] = useState<AdegaCatalogItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const { data, error } = await (supabase as any).rpc("admin_list_adega_catalog_with_avg");
      if (error) throw error;
      setItems(Array.isArray(data) ? (data as AdegaCatalogItem[]) : []);
    } catch (err: any) {
      setErrorMsg(err?.message || "Não foi possível carregar o catálogo oficial de Adegas.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  // Opções em cascata: Seção -> Subgrupo -> Marca
  const subgroupOptions = useMemo(
    () => extractAdegaSubgroups(items, activeSecao),
    [items, activeSecao],
  );
  const brandOptions = useMemo(
    () => extractAdegaBrands(items, activeSecao, activeSubgrupo),
    [items, activeSecao, activeSubgrupo],
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const subKey = activeSubgrupo !== "todos" ? normalizeTaxonomyKey(activeSubgrupo) : null;
    const marcaKey = activeMarca !== "todas" ? normalizeTaxonomyKey(activeMarca) : null;

    return items.filter((item) => {
      if (activeSecao !== "todas" && item.secao !== activeSecao) return false;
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
  }, [items, activeSecao, activeSubgrupo, activeMarca, search]);

  const adegaSortExtractors = useMemo(
    () => ({
      tipo: (item: any) => item.tipo_produto || "",
      marca: (item: any) => item.marca || "",
      nome: (item: any) => item.nome || "",
      preco_sugerido: (item: any) => Number(item.preco_sugerido || 0),
      media_prestadores: (item: any) => Number(item.media_preco_prestadores || 0),
      ativo: (item: any) => Boolean(item.ativo_padrao),
    }),
    [],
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

  const countsBySecao = useMemo(() => {
    const map: Record<string, number> = { todas: items.length };
    for (const s of ADEGA_SECOES) map[s.key] = 0;
    for (const i of items) {
      map[i.secao] = (map[i.secao] || 0) + 1;
    }
    return map;
  }, [items]);

  const openCreateModal = () => {
    if (isReadOnly) return;
    const secaoInit: AdegaSecaoKey =
      activeSecao === "todas" ? "bebidas_alcoolicas" : activeSecao;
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

  const openCloneModal = (item: AdegaCatalogItem) => {
    if (isReadOnly) return;
    setWizardTitle(`Duplicar: ${item.nome}`);
    setDraft({
      secao: item.secao,
      tipo_produto: item.tipo_produto,
      marca: item.marca,
      nome: `${item.nome} (Cópia)`,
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
      ativo_padrao: true,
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

  const renderTableRow = (item: AdegaCatalogItem) => (
    <tr
      key={item.id}
      data-testid={`admin-adega-row-${item.id}`}
      className="border-b border-zinc-800/70 hover:bg-zinc-900/50 transition-colors"
    >
      <td className="py-3 px-4 text-xs text-zinc-300">
        <div className="font-semibold text-white">{item.tipo_produto}</div>
        <div className="text-[10px] text-zinc-500">{ADEGA_SECAO_LABELS[item.secao]}</div>
      </td>
      <td className="py-3 px-4 text-xs font-semibold text-zinc-200">{item.marca}</td>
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
        </div>
        {item.descricao && (
          <div className="text-[11px] text-zinc-400 mt-0.5">{item.descricao}</div>
        )}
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
        {item.media_preco_prestadores !== null &&
        item.media_preco_prestadores !== undefined &&
        Number(item.total_prestadores_ativos || 0) > 0 ? (
          <div>
            <span className="font-bold text-[#00E676]">
              {formatBrl(item.media_preco_prestadores)}
            </span>
            <span className="block text-[10px] text-zinc-500">
              {item.total_prestadores_ativos}{" "}
              {item.total_prestadores_ativos === 1 ? "adega ativa" : "adegas ativas"}
            </span>
          </div>
        ) : (
          <span className="text-zinc-500">—</span>
        )}
      </td>
      <td className="py-3 px-4 text-center">
        <button
          type="button"
          disabled={isReadOnly}
          onClick={() => void handleToggleActive(item)}
          className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase border cursor-pointer disabled:cursor-default ${
            item.ativo_padrao
              ? "bg-[#00E676]/15 text-[#00E676] border-[#00E676]/35"
              : "bg-zinc-800 text-zinc-400 border-zinc-700"
          }`}
        >
          {item.ativo_padrao ? "Ativo" : "Inativo"}
        </button>
      </td>
      {!isReadOnly && (
        <td className="py-3 px-4 text-right">
          <div className="inline-flex items-center justify-end gap-1.5">
            <button
              type="button"
              data-testid={`admin-adega-clone-${item.id}`}
              aria-label={`Duplicar ${item.nome}`}
              title="Duplicar produto"
              onClick={() => openCloneModal(item)}
              className="w-8 h-8 rounded-full bg-amber-400/10 hover:bg-amber-400/20 border border-amber-400/35 text-amber-300 inline-flex items-center justify-center cursor-pointer"
            >
              <Copy size={13} />
            </button>
            <button
              type="button"
              data-testid={`admin-adega-edit-${item.id}`}
              aria-label={`Editar ${item.nome}`}
              title="Editar produto"
              onClick={() => openEditModal(item)}
              className="w-8 h-8 rounded-full bg-[#09090B] hover:bg-zinc-800 border border-zinc-700 text-zinc-200 inline-flex items-center justify-center cursor-pointer"
            >
              <Edit3 size={13} />
            </button>
            <button
              type="button"
              data-testid={`admin-adega-delete-${item.id}`}
              aria-label={`Excluir ${item.nome}`}
              title="Excluir produto"
              onClick={() => setDeleteTarget(item)}
              className="w-8 h-8 rounded-full bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-400 inline-flex items-center justify-center cursor-pointer"
            >
              <Trash2 size={13} />
            </button>
          </div>
        </td>
      )}
    </tr>
  );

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
                Adegas · Produtos &amp; Cardápio Oficial
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase bg-[#00E676]/15 text-[#00E676] border border-[#00E676]/35">
                {items.length} itens globais
              </span>
              {isReadOnly && (
                <span
                  data-testid="admin-adegas-readonly-badge"
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-zinc-800 text-zinc-300 border border-zinc-700"
                >
                  <Lock size={10} />
                  Modo Somente Leitura
                </span>
              )}
            </div>
            <p className="text-xs text-zinc-400 mt-1 m-0">
              Hierarquia Seção › Subgrupo › Marca refletida para todas as adegas, com Preço Sugerido vs. Média real praticada.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadCatalog()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#09090B] hover:bg-zinc-900 border border-zinc-800 text-xs font-bold text-zinc-200 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={14} className={loading ? "animate-spin text-[#00E676]" : "text-[#00E676]"} />
            <span>Atualizar</span>
          </button>

          {!isReadOnly && (
            <button
              type="button"
              data-testid="admin-adegas-add-btn"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold cursor-pointer transition-colors"
            >
              <Plus size={15} />
              <span>Adicionar Produto</span>
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl px-4 py-3 bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {/* Filtros em Cascata: Seção → Subgrupo → Marca + Busca + Toggle Agrupamento */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3.5">
        <div className="flex flex-wrap items-center gap-2" data-testid="admin-adegas-secoes-tabs">
          <button
            type="button"
            data-testid="admin-adegas-tab-todas"
            onClick={() => {
              setActiveSecao("todas");
              setActiveSubgrupo("todos");
              setActiveMarca("todas");
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer transition-colors ${
              activeSecao === "todas"
                ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                : "bg-[#09090B] text-zinc-300 border-zinc-800 hover:border-zinc-600"
            }`}
          >
            Todas ({countsBySecao.todas || 0})
          </button>
          {ADEGA_SECOES.map((sec) => (
            <button
              key={sec.key}
              type="button"
              data-testid={`admin-adegas-tab-${sec.key}`}
              onClick={() => {
                setActiveSecao(sec.key);
                setActiveSubgrupo("todos");
                setActiveMarca("todas");
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer transition-colors ${
                activeSecao === sec.key
                  ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                  : "bg-[#09090B] text-zinc-300 border-zinc-800 hover:border-zinc-600"
              }`}
            >
              {sec.label} ({countsBySecao[sec.key] || 0})
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <div className="relative md:col-span-5">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
            <input
              data-testid="admin-adegas-search"
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por tipo, marca, produto ou descrição..."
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
            className="md:col-span-3 h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none"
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
            className="md:col-span-2 h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none"
          >
            <option value="todas">Marca: Todas ({brandOptions.length})</option>
            {brandOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.value} ({opt.count})
              </option>
            ))}
          </select>

          <div className="md:col-span-2 flex items-center rounded-xl bg-[#09090B] border border-zinc-800 p-1">
            <button
              type="button"
              data-testid="admin-adegas-view-table"
              onClick={() => setViewMode("table")}
              className={`flex-1 h-8 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 border-0 cursor-pointer ${
                viewMode === "table"
                  ? "bg-[#00E676] text-[#09090B]"
                  : "bg-transparent text-zinc-400 hover:text-white"
              }`}
            >
              <List size={13} /> Tabela
            </button>
            <button
              type="button"
              data-testid="admin-adegas-view-grouped"
              onClick={() => setViewMode("grouped")}
              className={`flex-1 h-8 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 border-0 cursor-pointer ${
                viewMode === "grouped"
                  ? "bg-[#00E676] text-[#09090B]"
                  : "bg-transparent text-zinc-400 hover:text-white"
              }`}
            >
              <Layers size={13} /> Grupos
            </button>
          </div>
        </div>
      </div>

      {/* Listagem (Tabela Ordenável ou Agrupada por Subgrupo) */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800 overflow-hidden">
        {loading ? (
          <div className="p-10 flex items-center justify-center gap-2 text-xs text-zinc-400">
            <Loader2 size={16} className="animate-spin text-[#00E676]" />
            <span>Carregando catálogo oficial...</span>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="p-10 text-center text-xs text-zinc-400">
            Nenhum produto encontrado para o filtro atual.
          </div>
        ) : viewMode === "grouped" ? (
          <div className="divide-y divide-zinc-800" data-testid="admin-adegas-grouped-list">
            {groupedBuckets.map((bucket) => {
              const isCollapsed = Boolean(collapsedGroups[bucket.key]);
              return (
                <div key={bucket.key} data-testid={`admin-adega-subgroup-${bucket.key}`}>
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsedGroups((prev) => ({ ...prev, [bucket.key]: !prev[bucket.key] }))
                    }
                    className="w-full px-4 py-3 bg-[#09090B]/70 hover:bg-zinc-900 flex items-center justify-between text-left border-0 cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      {isCollapsed ? (
                        <ChevronRight size={15} className="text-zinc-400" />
                      ) : (
                        <ChevronDown size={15} className="text-[#00E676]" />
                      )}
                      <span className="font-display text-sm font-bold text-white">
                        {bucket.label}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[#00E676]/15 text-[#00E676] text-[10px] font-mono font-bold">
                        {bucket.items.length}
                      </span>
                    </div>
                  </button>
                  {!isCollapsed && (
                    <div className="overflow-x-auto no-scrollbar">
                      <table className="w-full text-left border-collapse">
                        <tbody>{bucket.items.map(renderTableRow)}</tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="overflow-x-auto no-scrollbar">
            <table className="w-full text-left border-collapse" data-testid="admin-adegas-table">
              <thead>
                <tr className="border-b border-zinc-800 bg-[#09090B] text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                  <SortableTableHeader
                    label="Tipo"
                    sortKey="tipo"
                    activeKey={adegaSort.key}
                    direction={adegaSort.direction}
                    onSort={(k) => toggleAdegaSort(k, "asc")}
                    className="py-3 px-4"
                  />
                  <SortableTableHeader
                    label="Marca"
                    sortKey="marca"
                    activeKey={adegaSort.key}
                    direction={adegaSort.direction}
                    onSort={(k) => toggleAdegaSort(k, "asc")}
                    className="py-3 px-4"
                  />
                  <SortableTableHeader
                    label="Produto & Descrição"
                    sortKey="nome"
                    activeKey={adegaSort.key}
                    direction={adegaSort.direction}
                    onSort={(k) => toggleAdegaSort(k, "asc")}
                    className="py-3 px-4"
                  />
                  <SortableTableHeader
                    label="Preço Sugerido (R$)"
                    sortKey="preco_sugerido"
                    activeKey={adegaSort.key}
                    direction={adegaSort.direction}
                    onSort={(k) => toggleAdegaSort(k, "desc")}
                    align="right"
                    className="py-3 px-4"
                  />
                  <SortableTableHeader
                    label="Média dos Prestadores (R$)"
                    sortKey="media_prestadores"
                    activeKey={adegaSort.key}
                    direction={adegaSort.direction}
                    onSort={(k) => toggleAdegaSort(k, "desc")}
                    align="right"
                    className="py-3 px-4"
                  />
                  <SortableTableHeader
                    label="Status"
                    sortKey="ativo"
                    activeKey={adegaSort.key}
                    direction={adegaSort.direction}
                    onSort={(k) => toggleAdegaSort(k, "desc")}
                    align="center"
                    className="py-3 px-4"
                  />
                  {!isReadOnly && <th className="py-3 px-4 text-right">Ações</th>}
                </tr>
              </thead>
              <tbody>{sortedAdegaItems.map(renderTableRow)}</tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal-Wizard Guiado em 3 Passos + Prévia ao Vivo */}
      <AdegaMenuWizardModal
        isOpen={showFormModal && !isReadOnly}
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

      {/* Modal Dark Gamer/Bet de Confirmação de Exclusão (zero window.confirm) */}
      {deleteTarget && !isReadOnly && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="admin-adegas-delete-modal"
          className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          style={{ zIndex: 10050 }}
        >
          <div className="w-full max-w-md rounded-3xl bg-[#121215] border border-rose-500/40 p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/15 flex items-center justify-center text-rose-400 shrink-0">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h2 className="font-sans text-base font-bold text-white m-0">
                  Excluir produto oficial?
                </h2>
                <p className="text-xs text-zinc-400 mt-1 m-0 leading-relaxed">
                  Deseja remover <strong className="text-white">{deleteTarget.nome}</strong> ({deleteTarget.marca}) do catálogo padrão global de Adegas?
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
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white border-0 text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {deleting ? "Excluindo..." : "Confirmar Exclusão"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
