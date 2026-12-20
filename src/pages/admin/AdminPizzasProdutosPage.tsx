import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Copy,
  Edit3,
  Loader2,
  Lock,
  Pizza,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useTableSort } from "@/hooks/useTableSort";
import { SortableTableHeader } from "@/components/admin/SortableTableHeader";
import { useAssociationPermissions } from "@/hooks/useAssociationPermissions";
import { useActivePlatformSplit } from "@/hooks/useActivePlatformSplit";
import {
  formatSplitPercentPtBr,
  grossToNetPrice,
} from "@/lib/splitPriceCalculator";
import {
  PIZZA_INGREDIENTES_PRINCIPAIS,
  PIZZA_INGREDIENTE_LABELS,
  PIZZA_SECOES,
  PIZZA_SECAO_LABELS,
  buildAllSizePrices,
  filterAndSortPizzas,
  formatBrl,
  isPizzaFlavorSecao,
  type PizzaCatalogItem,
  type PizzaIngredientePrincipalKey,
  type PizzaSecaoKey,
} from "@/lib/pizzasCatalog";
import {
  PizzaMenuWizardModal,
  type PizzaWizardDraft,
  type PizzaWizardKind,
} from "@/components/menu/PizzaMenuWizardModal";

function buildEmptyAdminPizzaDraft(secao: PizzaSecaoKey = "tradicionais"): PizzaWizardDraft {
  const secMeta = PIZZA_SECOES.find((s) => s.key === secao);
  const kind: PizzaWizardKind =
    secao === "bordas" ? "borda" : secao === "bebidas" ? "bebida" : "sabor";
  const defaultIng: PizzaIngredientePrincipalKey =
    secao === "bordas"
      ? "bordas_adicionais"
      : secao === "bebidas"
        ? "bebidas"
        : secao === "doces"
          ? "doces"
          : secao === "vegetarianas"
            ? "vegetais"
            : "queijos";
  return {
    kind,
    secao,
    ingrediente_principal: defaultIng,
    grupo_cardapio: secao === "doces" ? "Doces" : secao === "especiais" ? "Especiais" : "Tradicionais",
    em_promocao: false,
    nome: "",
    descricao: "",
    ingredientes_tags: [],
    preco: "58,00",
    precos_tamanhos: {},
    permite_meio_a_meio: secMeta?.permiteMeioAMeioDefault ?? true,
    ativo_padrao: true,
    ordem: "99",
  };
}

export default function AdminPizzasProdutosPage() {
  const perms = useAssociationPermissions("pizzas");
  const isReadOnly = perms.isReadOnlyCollaborator;
  const split = useActivePlatformSplit();

  const [items, setItems] = useState<PizzaCatalogItem[]>([]);
  const [soldByItemId, setSoldByItemId] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeSecao, setActiveSecao] = useState<"all" | PizzaSecaoKey>("all");
  const [activeIngrediente, setActiveIngrediente] = useState<"all" | PizzaIngredientePrincipalKey>("all");
  const [search, setSearch] = useState("");

  const [showFormModal, setShowFormModal] = useState(false);
  const [wizardTitle, setWizardTitle] = useState("Novo Item Global de Pizzas");
  const [draft, setDraft] = useState<PizzaWizardDraft>(() => buildEmptyAdminPizzaDraft());
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<PizzaCatalogItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const { data, error } = await (supabase as any).rpc("admin_list_pizza_catalog_with_avg");
      if (error) throw error;
      const catalogList = Array.isArray(data) ? (data as PizzaCatalogItem[]) : [];
      setItems(catalogList);

      // Agregação segura de unidades vendidas (pedidos pagos não cancelados)
      try {
        const [ordersRes, orderItemsRes] = await Promise.all([
          (supabase as any)
            .from("pizza_pedidos")
            .select("id, status, payment_status")
            .eq("payment_status", "paid")
            .limit(1000),
          (supabase as any)
            .from("pizza_pedido_itens")
            .select(
              "pedido_id, sabor_1_id, sabor_1_nome, sabor_2_id, sabor_2_nome, borda_id, borda_nome, bebida_id, quantidade",
            )
            .limit(3000),
        ]);
        const paidIds = new Set<string>(
          Array.isArray(ordersRes?.data)
            ? ordersRes.data
                .filter((o: any) => String(o?.status || "").toLowerCase() !== "cancelled")
                .map((o: any) => String(o.id))
            : [],
        );
        const norm = (v?: string | null) =>
          String(v || "")
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase()
            .trim();
        const idByNormName = new Map<string, string>();
        for (const cat of catalogList) {
          idByNormName.set(norm(cat.nome), cat.id);
        }
        const counts: Record<string, number> = {};
        const addCount = (idCandidate?: string | null, nameCandidate?: string | null, qty = 1) => {
          const resolvedId =
            (idCandidate && catalogList.some((c) => c.id === idCandidate) ? idCandidate : null) ||
            (nameCandidate ? idByNormName.get(norm(nameCandidate)) || null : null);
          if (!resolvedId) return;
          counts[resolvedId] = (counts[resolvedId] || 0) + qty;
        };
        if (Array.isArray(orderItemsRes?.data) && paidIds.size > 0) {
          for (const oi of orderItemsRes.data as any[]) {
            if (!paidIds.has(String(oi.pedido_id))) continue;
            const qty = Math.max(1, Number(oi.quantidade || 1));
            addCount(oi.sabor_1_id, oi.sabor_1_nome, qty);
            if (oi.sabor_2_id || oi.sabor_2_nome) {
              addCount(oi.sabor_2_id, oi.sabor_2_nome, qty);
            }
            if (oi.borda_id || oi.borda_nome) {
              addCount(oi.borda_id, oi.borda_nome, qty);
            }
            if (oi.bebida_id) {
              addCount(oi.bebida_id, null, qty);
            }
          }
        }
        setSoldByItemId(counts);
      } catch {
        setSoldByItemId({});
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Não foi possível carregar o catálogo oficial de Pizzas.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const countsBySecao = useMemo(() => {
    const map: Record<string, number> = { all: items.length };
    for (const s of PIZZA_SECOES) map[s.key] = 0;
    for (const i of items) map[i.secao] = (map[i.secao] || 0) + 1;
    return map;
  }, [items]);

  const filteredItems = useMemo(
    () =>
      filterAndSortPizzas(items, {
        secao: activeSecao,
        ingredientePrincipal: activeIngrediente,
        search,
        sortMode: "alfabetica",
      }),
    [items, activeSecao, activeIngrediente, search],
  );

  const pizzaSortExtractors = useMemo(
    () => ({
      nome: (item: any) => item.nome || "",
      secao: (item: any) => item.secao || "",
      ingrediente: (item: any) => item.ingrediente_principal || "",
      preco_sugerido: (item: any) => Number(item.preco_sugerido || 0),
      media_prestadores: (item: any) => Number(item.media_preco_prestadores || 0),
      vendidos: (item: any) => Number(soldByItemId[item.id] || 0),
    }),
    [soldByItemId],
  );

  const {
    sortedRows: sortedPizzaItems,
    sortConfig: pizzaSort,
    toggleSort: togglePizzaSort,
  } = useTableSort(filteredItems, pizzaSortExtractors, { key: "nome", direction: "asc" });

  const openCreateModal = () => {
    if (isReadOnly) return;
    const secaoInit: PizzaSecaoKey = activeSecao === "all" ? "tradicionais" : activeSecao;
    setWizardTitle("Novo Item Global de Pizzas");
    setDraft(buildEmptyAdminPizzaDraft(secaoInit));
    setShowFormModal(true);
  };

  const openEditModal = (item: PizzaCatalogItem) => {
    if (isReadOnly) return;
    const kind: PizzaWizardKind =
      item.secao === "bordas" ? "borda" : item.secao === "bebidas" ? "bebida" : "sabor";
    setWizardTitle("Editar Item do Catálogo de Pizzas");
    setDraft({
      id: item.id,
      kind,
      secao: item.secao,
      ingrediente_principal: item.ingrediente_principal,
      grupo_cardapio:
        item.secao === "doces" ? "Doces" : item.secao === "especiais" ? "Especiais" : "Tradicionais",
      em_promocao: false,
      nome: item.nome,
      descricao: item.descricao || "",
      ingredientes_tags: Array.isArray(item.ingredientes_tags) ? [...item.ingredientes_tags] : [],
      preco: Number(item.preco_sugerido || 0).toFixed(2).replace(".", ","),
      precos_tamanhos: {},
      permite_meio_a_meio: Boolean(item.permite_meio_a_meio),
      ativo_padrao: Boolean(item.ativo_padrao),
      ordem: String(item.ordem ?? 99),
    });
    setShowFormModal(true);
  };

  const openCloneModal = (item: PizzaCatalogItem) => {
    if (isReadOnly) return;
    const kind: PizzaWizardKind =
      item.secao === "bordas" ? "borda" : item.secao === "bebidas" ? "bebida" : "sabor";
    setWizardTitle(`Duplicar: ${item.nome}`);
    setDraft({
      kind,
      secao: item.secao,
      ingrediente_principal: item.ingrediente_principal,
      grupo_cardapio:
        item.secao === "doces" ? "Doces" : item.secao === "especiais" ? "Especiais" : "Tradicionais",
      em_promocao: false,
      nome: `${item.nome} (Cópia)`,
      descricao: item.descricao || "",
      ingredientes_tags: Array.isArray(item.ingredientes_tags) ? [...item.ingredientes_tags] : [],
      preco: Number(item.preco_sugerido || 0).toFixed(2).replace(".", ","),
      precos_tamanhos: {},
      permite_meio_a_meio: Boolean(item.permite_meio_a_meio),
      ativo_padrao: true,
      ordem: String(item.ordem ?? 99),
    });
    setShowFormModal(true);
  };

  const handleSaveWizard = async (resolved: PizzaWizardDraft) => {
    if (isReadOnly) return;
    const parsedPrice = Number(resolved.preco.replace(",", ".").trim());
    setSaving(true);
    setErrorMsg(null);
    try {
      const payload = {
        prestador_id: null,
        secao: resolved.secao,
        ingrediente_principal: resolved.ingrediente_principal,
        nome: resolved.nome.trim(),
        descricao: resolved.descricao.trim() || null,
        ingredientes_tags: resolved.ingredientes_tags,
        preco_sugerido: Number(parsedPrice.toFixed(2)),
        permite_meio_a_meio: resolved.permite_meio_a_meio,
        ativo_padrao: resolved.ativo_padrao,
        updated_at: new Date().toISOString(),
      };

      if (resolved.id) {
        const { error } = await supabase
          .from("pizza_catalogo_itens")
          .update(payload)
          .eq("id", resolved.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("pizza_catalogo_itens").insert(payload);
        if (error) throw error;
      }

      setShowFormModal(false);
      await loadCatalog();
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao salvar item no catálogo oficial de Pizzas.");
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (isReadOnly || !deleteTarget) return;
    setDeleting(true);
    setErrorMsg(null);
    try {
      const { error } = await supabase
        .from("pizza_catalogo_itens")
        .delete()
        .eq("id", deleteTarget.id);
      if (error) throw error;
      setDeleteTarget(null);
      await loadCatalog();
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao excluir item do catálogo de Pizzas.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      data-testid="admin-pizzas-produtos-page"
      className="min-h-full bg-[#09090B] text-white font-sans p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto"
    >
      {/* Header */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[#09090B] border border-[#00E676]/35 flex items-center justify-center text-[#00E676] shrink-0">
            <Pizza size={24} />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-sans text-xl font-bold text-white m-0">
                Pizzas — Catálogo Oficial &amp; Preços
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#00E676]/15 text-[#00E676] border border-[#00E676]/35">
                {items.length} itens globais
              </span>
              <span
                data-testid="admin-pizzas-split-badge"
                className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-500/10 text-emerald-300 border border-emerald-500/30"
              >
                Split vigente: {formatSplitPercentPtBr(split.ubtTotalFeePercent)} UBT ·{" "}
                {formatSplitPercentPtBr(split.partnerPercent)} Pizzaria
              </span>
              {isReadOnly && (
                <span
                  data-testid="admin-pizzas-readonly-badge"
                  className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-zinc-800 text-zinc-300 border border-zinc-700 inline-flex items-center gap-1"
                >
                  <Lock size={11} />
                  Somente leitura
                </span>
              )}
            </div>
            <p className="text-xs text-zinc-400 mt-1 m-0">
              Gerencie os sabores padrão (Grande 8 fatias), bordas e bebidas, comparando o Preço
              Sugerido com a Média Real dos Prestadores em Ubatuba.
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
            <RefreshCw size={14} className={loading ? "animate-spin text-[#00E676]" : "text-[#00E676]"} />
            <span>Atualizar</span>
          </button>

          {!isReadOnly && (
            <button
              type="button"
              data-testid="admin-pizzas-add-btn"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] text-xs font-extrabold border-0 cursor-pointer"
            >
              <Plus size={15} />
              <span>Novo Item Global</span>
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl px-4 py-3 bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {/* Abas das 6 seções + Filtro Ingrediente Principal + Busca */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveSecao("all")}
            className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer border ${
              activeSecao === "all"
                ? "bg-[#00E676] border-[#00E676] text-[#09090B]"
                : "bg-[#09090B] border-zinc-800 text-zinc-400 hover:text-white"
            }`}
          >
            Todas ({countsBySecao.all || 0})
          </button>
          {PIZZA_SECOES.map((sec) => (
            <button
              key={sec.key}
              type="button"
              onClick={() => setActiveSecao(sec.key)}
              className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer border ${
                activeSecao === sec.key
                  ? "bg-[#00E676] border-[#00E676] text-[#09090B]"
                  : "bg-[#09090B] border-zinc-800 text-zinc-400 hover:text-white"
              }`}
            >
              {sec.shortLabel} ({countsBySecao[sec.key] || 0})
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="relative md:col-span-2">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por sabor ou ingrediente (ex.: calabresa, catupiry, camarão)..."
              className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-white placeholder:text-zinc-500 outline-none"
            />
          </div>

          <select
            data-testid="admin-pizzas-ingrediente-filter"
            value={activeIngrediente}
            onChange={(e) => setActiveIngrediente(e.target.value as any)}
            className="px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none"
          >
            <option value="all">Todos os ingredientes principais</option>
            {PIZZA_INGREDIENTES_PRINCIPAIS.map((ing) => (
              <option key={ing.key} value={ing.key}>
                {ing.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Tabela Principal com Preço Sugerido e Média dos Prestadores lado a lado */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800 overflow-hidden">
        {loading ? (
          <div className="p-10 flex items-center justify-center gap-2 text-xs text-zinc-400">
            <Loader2 size={16} className="animate-spin text-[#00E676]" />
            <span>Carregando catálogo oficial de Pizzas...</span>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="p-10 text-center text-xs text-zinc-400">
            Nenhum item encontrado para os filtros aplicados.
          </div>
        ) : (
          <div className="overflow-x-auto no-scrollbar">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-800 bg-[#09090B]/80 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                  <SortableTableHeader
                    label="Sabor / Item"
                    sortKey="nome"
                    activeKey={pizzaSort.key}
                    direction={pizzaSort.direction}
                    onSort={(k) => togglePizzaSort(k, "asc")}
                    className="py-3 px-4"
                  />
                  <SortableTableHeader
                    label="Seção"
                    sortKey="secao"
                    activeKey={pizzaSort.key}
                    direction={pizzaSort.direction}
                    onSort={(k) => togglePizzaSort(k, "asc")}
                    className="py-3 px-4"
                  />
                  <SortableTableHeader
                    label="Ingrediente Principal"
                    sortKey="ingrediente"
                    activeKey={pizzaSort.key}
                    direction={pizzaSort.direction}
                    onSort={(k) => togglePizzaSort(k, "asc")}
                    className="py-3 px-4"
                  />
                  <SortableTableHeader
                    label="Preço Sugerido (Bruto / Líq.)"
                    sortKey="preco_sugerido"
                    activeKey={pizzaSort.key}
                    direction={pizzaSort.direction}
                    onSort={(k) => togglePizzaSort(k, "desc")}
                    align="right"
                    className="py-3 px-4"
                  />
                  <SortableTableHeader
                    label="Média Prestadores (Bruto / Líq.)"
                    sortKey="media_prestadores"
                    activeKey={pizzaSort.key}
                    direction={pizzaSort.direction}
                    onSort={(k) => togglePizzaSort(k, "desc")}
                    align="right"
                    className="py-3 px-4"
                  />
                  <SortableTableHeader
                    label="Vendidos"
                    sortKey="vendidos"
                    activeKey={pizzaSort.key}
                    direction={pizzaSort.direction}
                    onSort={(k) => togglePizzaSort(k, "desc")}
                    align="right"
                    className="py-3 px-4"
                  />
                  {!isReadOnly && <th className="py-3 px-4 text-right">Ações</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/80 text-xs">
                {sortedPizzaItems.map((item) => {
                  const suggestedNet = grossToNetPrice(
                    Number(item.preco_sugerido || 0),
                    split.ubtTotalFeePercent,
                  );
                  const isFlavor = isPizzaFlavorSecao(item.secao);
                  const sizePrices = isFlavor ? buildAllSizePrices(Number(item.preco_sugerido || 0)) : null;
                  const avgGross =
                    item.media_preco_prestadores !== null &&
                    item.media_preco_prestadores !== undefined &&
                    Number(item.total_prestadores_ativos || 0) > 0
                      ? Number(item.media_preco_prestadores)
                      : null;
                  const avgNet =
                    avgGross !== null ? grossToNetPrice(avgGross, split.ubtTotalFeePercent) : null;
                  const soldUnits = Number(soldByItemId[item.id] || 0);

                  return (
                  <tr
                    key={item.id}
                    data-testid={`admin-pizza-row-${item.id}`}
                    className="hover:bg-white/[0.02]"
                  >
                    <td className="py-3 px-4">
                      <div className="font-bold text-white flex items-center gap-2">
                        <span>{item.nome}</span>
                        {item.permite_meio_a_meio && (
                          <span className="px-1.5 py-0.5 rounded bg-[#00E676]/10 border border-[#00E676]/30 text-[10px] font-semibold text-[#00E676]">
                            ½+½
                          </span>
                        )}
                      </div>
                      {item.descricao && (
                        <p className="text-[11px] text-zinc-400 m-0 mt-0.5 max-w-md">
                          {item.descricao}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-zinc-300">
                      {PIZZA_SECAO_LABELS[item.secao]}
                    </td>
                    <td className="py-3 px-4">
                      <span className="px-2 py-0.5 rounded-full bg-[#09090B] border border-zinc-800 text-[11px] text-zinc-300">
                        {PIZZA_INGREDIENTE_LABELS[item.ingrediente_principal]}
                      </span>
                    </td>
                    <td
                      data-testid={`admin-pizza-suggested-${item.id}`}
                      className="py-3 px-4 text-right font-mono"
                    >
                      <div className="inline-flex flex-col items-end">
                        <span className="font-bold text-white">
                          {formatBrl(item.preco_sugerido)}
                        </span>
                        <span
                          data-testid={`admin-pizza-suggested-net-${item.id}`}
                          className="text-[10px] font-semibold text-emerald-300"
                        >
                          Líq. {formatBrl(suggestedNet)}
                        </span>
                        {sizePrices && (
                          <span
                            data-testid={`admin-pizza-suggested-sizes-${item.id}`}
                            className="text-[9px] text-zinc-500 mt-0.5 whitespace-nowrap"
                          >
                            B {formatBrl(sizePrices.broto)} (Líq.{" "}
                            {formatBrl(grossToNetPrice(sizePrices.broto, split.ubtTotalFeePercent))}
                            ) · F {formatBrl(sizePrices.familia)} (Líq.{" "}
                            {formatBrl(
                              grossToNetPrice(sizePrices.familia, split.ubtTotalFeePercent),
                            )}
                            )
                          </span>
                        )}
                      </div>
                    </td>
                    <td
                      data-testid={`admin-pizza-avg-${item.id}`}
                      className="py-3 px-4 text-right font-mono"
                    >
                      {avgGross !== null && avgNet !== null ? (
                        <div className="inline-flex flex-col items-end">
                          <span className="font-bold text-[#00E676]">
                            {formatBrl(avgGross)}
                          </span>
                          <span
                            data-testid={`admin-pizza-avg-net-${item.id}`}
                            className="text-[10px] font-semibold text-emerald-300"
                          >
                            Líq. {formatBrl(avgNet)}
                          </span>
                          <span className="text-[10px] text-zinc-500">
                            {item.total_prestadores_ativos}{" "}
                            {item.total_prestadores_ativos === 1 ? "pizzaria" : "pizzarias"}
                          </span>
                        </div>
                      ) : (
                        <span className="text-zinc-500">Sem média ainda</span>
                      )}
                    </td>
                    <td
                      data-testid={`admin-pizza-sold-${item.id}`}
                      className="py-3 px-4 text-right font-mono"
                    >
                      <span
                        className={`font-bold ${
                          soldUnits > 0 ? "text-[#00E676]" : "text-zinc-500"
                        }`}
                      >
                        {soldUnits} un.
                      </span>
                    </td>
                    {!isReadOnly && (
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            aria-label={`Duplicar ${item.nome}`}
                            title="Duplicar item"
                            data-testid={`admin-pizza-clone-${item.id}`}
                            onClick={() => openCloneModal(item)}
                            className="w-8 h-8 rounded-full bg-amber-400/10 hover:bg-amber-400/20 border border-amber-400/35 text-amber-300 inline-flex items-center justify-center cursor-pointer"
                          >
                            <Copy size={13} />
                          </button>
                          <button
                            type="button"
                            aria-label={`Editar ${item.nome}`}
                            data-testid={`admin-pizza-edit-${item.id}`}
                            onClick={() => openEditModal(item)}
                            className="w-8 h-8 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 inline-flex items-center justify-center cursor-pointer"
                          >
                            <Edit3 size={14} />
                          </button>
                          <button
                            type="button"
                            aria-label={`Excluir ${item.nome}`}
                            data-testid={`admin-pizza-delete-${item.id}`}
                            onClick={() => setDeleteTarget(item)}
                            className="w-8 h-8 rounded-full bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/35 text-rose-300 inline-flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal-Wizard Guiado em 3 Passos + Prévia ao Vivo */}
      <PizzaMenuWizardModal
        isOpen={showFormModal && !isReadOnly}
        mode="admin"
        title={wizardTitle}
        isEditing={Boolean(draft.id)}
        initialDraft={draft}
        saving={saving}
        errorMsg={errorMsg}
        onClose={() => setShowFormModal(false)}
        onSubmit={handleSaveWizard}
      />

      {/* Modal Confirmação Exclusão (zero window.confirm) */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[10050] bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4">
            <div className="flex items-center gap-2 text-rose-300 font-bold text-sm">
              <AlertTriangle size={18} />
              <span>Excluir item global?</span>
            </div>
            <p className="text-xs text-zinc-400 m-0 leading-relaxed">
              Deseja remover <strong className="text-white">{deleteTarget.nome}</strong> do catálogo
              oficial de Pizzas?
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl bg-zinc-800 text-white border-0 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="admin-pizza-confirm-delete"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white border-0 text-xs font-extrabold cursor-pointer"
              >
                {deleting ? "Excluindo..." : "Excluir"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
