import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Edit3,
  Loader2,
  Lock,
  Pizza,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useTableSort } from "@/hooks/useTableSort";
import { SortableTableHeader } from "@/components/admin/SortableTableHeader";
import { useAssociationPermissions } from "@/hooks/useAssociationPermissions";
import {
  PIZZA_INGREDIENTES_PRINCIPAIS,
  PIZZA_INGREDIENTE_LABELS,
  PIZZA_SECOES,
  PIZZA_SECAO_LABELS,
  filterAndSortPizzas,
  formatBrl,
  type PizzaCatalogItem,
  type PizzaIngredientePrincipalKey,
  type PizzaSecaoKey,
} from "@/lib/pizzasCatalog";

interface PizzaDraft {
  id?: string;
  secao: PizzaSecaoKey;
  ingrediente_principal: PizzaIngredientePrincipalKey;
  nome: string;
  descricao: string;
  ingredientes_tags_text: string;
  preco_sugerido: string;
  permite_meio_a_meio: boolean;
  ativo_padrao: boolean;
}

const EMPTY_DRAFT: PizzaDraft = {
  secao: "tradicionais",
  ingrediente_principal: "queijos",
  nome: "",
  descricao: "",
  ingredientes_tags_text: "",
  preco_sugerido: "58,00",
  permite_meio_a_meio: true,
  ativo_padrao: true,
};

export default function AdminPizzasProdutosPage() {
  const perms = useAssociationPermissions("pizzas");
  const isReadOnly = perms.isReadOnlyCollaborator;

  const [items, setItems] = useState<PizzaCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeSecao, setActiveSecao] = useState<"all" | PizzaSecaoKey>("all");
  const [activeIngrediente, setActiveIngrediente] = useState<"all" | PizzaIngredientePrincipalKey>("all");
  const [search, setSearch] = useState("");

  const [showFormModal, setShowFormModal] = useState(false);
  const [draft, setDraft] = useState<PizzaDraft>(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<PizzaCatalogItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const { data, error } = await (supabase as any).rpc("admin_list_pizza_catalog_with_avg");
      if (error) throw error;
      setItems(Array.isArray(data) ? (data as PizzaCatalogItem[]) : []);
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
      media_prestadores: (item: any) => Number(item.media_prestadores || 0),
    }),
    [],
  );

  const {
    sortedRows: sortedPizzaItems,
    sortConfig: pizzaSort,
    toggleSort: togglePizzaSort,
  } = useTableSort(filteredItems, pizzaSortExtractors, { key: "nome", direction: "asc" });

  const openCreateModal = () => {
    if (isReadOnly) return;
    const secaoInit: PizzaSecaoKey = activeSecao === "all" ? "tradicionais" : activeSecao;
    const secMeta = PIZZA_SECOES.find((s) => s.key === secaoInit);
    const defaultIng: PizzaIngredientePrincipalKey =
      secaoInit === "bordas"
        ? "bordas_adicionais"
        : secaoInit === "bebidas"
        ? "bebidas"
        : secaoInit === "doces"
        ? "doces"
        : secaoInit === "vegetarianas"
        ? "vegetais"
        : "queijos";

    setDraft({
      ...EMPTY_DRAFT,
      secao: secaoInit,
      ingrediente_principal: defaultIng,
      permite_meio_a_meio: secMeta?.permiteMeioAMeioDefault ?? true,
    });
    setShowFormModal(true);
  };

  const openEditModal = (item: PizzaCatalogItem) => {
    if (isReadOnly) return;
    setDraft({
      id: item.id,
      secao: item.secao,
      ingrediente_principal: item.ingrediente_principal,
      nome: item.nome,
      descricao: item.descricao || "",
      ingredientes_tags_text: (item.ingredientes_tags || []).join(", "),
      preco_sugerido: Number(item.preco_sugerido || 0).toFixed(2).replace(".", ","),
      permite_meio_a_meio: Boolean(item.permite_meio_a_meio),
      ativo_padrao: Boolean(item.ativo_padrao),
    });
    setShowFormModal(true);
  };

  const handleSave = async () => {
    if (isReadOnly) return;
    if (!draft.nome.trim()) {
      setErrorMsg("Informe o nome do sabor ou item.");
      return;
    }
    const parsedPrice = Number(draft.preco_sugerido.replace(",", ".").trim());
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      setErrorMsg("Informe um preço sugerido válido.");
      return;
    }

    const tags = draft.ingredientes_tags_text
      .split(",")
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);

    setSaving(true);
    setErrorMsg(null);
    try {
      const payload = {
        prestador_id: null,
        secao: draft.secao,
        ingrediente_principal: draft.ingrediente_principal,
        nome: draft.nome.trim(),
        descricao: draft.descricao.trim() || null,
        ingredientes_tags: tags,
        preco_sugerido: Number(parsedPrice.toFixed(2)),
        permite_meio_a_meio: draft.permite_meio_a_meio,
        ativo_padrao: draft.ativo_padrao,
        updated_at: new Date().toISOString(),
      };

      if (draft.id) {
        const { error } = await supabase
          .from("pizza_catalogo_itens")
          .update(payload)
          .eq("id", draft.id);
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
          <div className="overflow-x-auto">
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
                    label="Preço Sugerido (R$)"
                    sortKey="preco_sugerido"
                    activeKey={pizzaSort.key}
                    direction={pizzaSort.direction}
                    onSort={(k) => togglePizzaSort(k, "desc")}
                    align="right"
                    className="py-3 px-4"
                  />
                  <SortableTableHeader
                    label="Média dos Prestadores (R$)"
                    sortKey="media_prestadores"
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
                {sortedPizzaItems.map((item) => (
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
                      className="py-3 px-4 text-right font-mono font-bold text-white"
                    >
                      {formatBrl(item.preco_sugerido)}
                    </td>
                    <td
                      data-testid={`admin-pizza-avg-${item.id}`}
                      className="py-3 px-4 text-right font-mono"
                    >
                      {item.media_preco_prestadores !== null &&
                      item.media_preco_prestadores !== undefined &&
                      Number(item.total_prestadores_ativos || 0) > 0 ? (
                        <div className="inline-flex flex-col items-end">
                          <span className="font-bold text-[#00E676]">
                            {formatBrl(item.media_preco_prestadores)}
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
                    {!isReadOnly && (
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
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
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Criar / Editar Item Global */}
      {showFormModal && (
        <div className="fixed inset-0 z-[10050] bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white m-0">
                {draft.id ? "Editar Item do Catálogo de Pizzas" : "Novo Item Global de Pizzas"}
              </h2>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setShowFormModal(false)}
                className="w-8 h-8 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-400 flex items-center justify-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-xs font-bold text-zinc-300">Seção</span>
                <select
                  value={draft.secao}
                  onChange={(e) => setDraft((d) => ({ ...d, secao: e.target.value as PizzaSecaoKey }))}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-white outline-none"
                >
                  {PIZZA_SECOES.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-xs font-bold text-zinc-300">Ingrediente Principal</span>
                <select
                  value={draft.ingrediente_principal}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      ingrediente_principal: e.target.value as PizzaIngredientePrincipalKey,
                    }))
                  }
                  className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-white outline-none"
                >
                  {PIZZA_INGREDIENTES_PRINCIPAIS.map((ing) => (
                    <option key={ing.key} value={ing.key}>
                      {ing.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-bold text-zinc-300">Nome do Sabor / Item</span>
              <input
                data-testid="admin-pizza-form-nome"
                type="text"
                value={draft.nome}
                onChange={(e) => setDraft((d) => ({ ...d, nome: e.target.value }))}
                placeholder="Ex.: Calabresa Especial"
                className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-white outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-bold text-zinc-300">Descrição / Ingredientes</span>
              <textarea
                rows={2}
                value={draft.descricao}
                onChange={(e) => setDraft((d) => ({ ...d, descricao: e.target.value }))}
                placeholder="Molho de tomate, muçarela..."
                className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-white outline-none"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-xs font-bold text-zinc-300">Preço Sugerido Grande (R$)</span>
                <input
                  data-testid="admin-pizza-form-preco"
                  type="text"
                  inputMode="decimal"
                  value={draft.preco_sugerido}
                  onChange={(e) => setDraft((d) => ({ ...d, preco_sugerido: e.target.value }))}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 font-mono text-xs text-white outline-none"
                />
              </label>

              <label className="space-y-1">
                <span className="text-xs font-bold text-zinc-300">Tags de Busca (vírgula)</span>
                <input
                  type="text"
                  value={draft.ingredientes_tags_text}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, ingredientes_tags_text: e.target.value }))
                  }
                  placeholder="calabresa, cebola, mussarela"
                  className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-white outline-none"
                />
              </label>
            </div>

            <div className="flex flex-wrap gap-4 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.permite_meio_a_meio}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, permite_meio_a_meio: e.target.checked }))
                  }
                  className="accent-[#00E676] w-4 h-4"
                />
                <span>Permite Meio a Meio</span>
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.ativo_padrao}
                  onChange={(e) => setDraft((d) => ({ ...d, ativo_padrao: e.target.checked }))}
                  className="accent-[#00E676] w-4 h-4"
                />
                <span>Ativo por padrão</span>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setShowFormModal(false)}
                className="px-4 py-2 rounded-xl bg-zinc-800 text-white border-0 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="admin-pizza-form-submit"
                disabled={saving}
                onClick={() => void handleSave()}
                className="px-5 py-2 rounded-xl bg-[#00E676] text-[#09090B] border-0 text-xs font-extrabold cursor-pointer"
              >
                {saving ? "Salvando..." : "Salvar Item"}
              </button>
            </div>
          </div>
        </div>
      )}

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
