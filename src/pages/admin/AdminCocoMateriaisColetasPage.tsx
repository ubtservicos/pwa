import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Edit3,
  Package,
  Plus,
  RefreshCw,
  Search,
  CheckCircle2,
  X,
} from "lucide-react";
import { Card, Pill } from "@/components/admin/ui";
import { useAdminToast } from "@/components/admin/AdminToast";
import { useTableSort } from "@/hooks/useTableSort";
import { SortableTableHeader } from "@/components/admin/SortableTableHeader";
import { supabase } from "@/lib/supabase";
import {
  COCO_OPTION_GROUPS,
  slugifyCocoOptionCode,
  type CocoOptionGroup,
  type CocoOptionItem,
} from "@/lib/cocoOptionsCatalog";

type StatusFilter = "todos" | "ativos" | "inativos";

interface OptionModalState {
  mode: "create" | "edit";
  item?: CocoOptionItem;
  grupo: CocoOptionGroup;
}

export default function AdminCocoMateriaisColetasPage() {
  const toast = useAdminToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;

  const [items, setItems] = useState<CocoOptionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<CocoOptionGroup>("material");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("todos");
  const [searchQuery, setSearchQuery] = useState("");
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Modal Criar / Editar
  const [modal, setModal] = useState<OptionModalState | null>(null);
  const [formLabel, setFormLabel] = useState("");
  const [formDescricao, setFormDescricao] = useState("");
  const [formIcone, setFormIcone] = useState("");
  const [formOrdem, setFormOrdem] = useState("10");
  const [formAtivo, setFormAtivo] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const fetchItems = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await (supabase as any)
        .from("coco_opcoes_coleta")
        .select("id, grupo, codigo, label, descricao, icone, ordem, ativo, created_at, updated_at")
        .order("ordem", { ascending: true })
        .order("label", { ascending: true });

      if (error) throw error;
      setItems(Array.isArray(data) ? (data as CocoOptionItem[]) : []);
    } catch (err: any) {
      toastRef.current.show(
        `Erro ao carregar opções de coleta: ${err?.message || "tente novamente"}`,
        "error",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchItems();
  }, [fetchItems]);

  const countsByGroup = useMemo(() => {
    const map: Record<CocoOptionGroup, { active: number; total: number }> = {
      material: { active: 0, total: 0 },
      quantidade: { active: 0, total: 0 },
      local_coleta: { active: 0, total: 0 },
      embalagem: { active: 0, total: 0 },
    };
    for (const item of items) {
      if (!map[item.grupo]) continue;
      map[item.grupo].total += 1;
      if (item.ativo) map[item.grupo].active += 1;
    }
    return map;
  }, [items]);

  const activeGroupMeta = useMemo(
    () => COCO_OPTION_GROUPS.find((g) => g.key === activeTab) || COCO_OPTION_GROUPS[0],
    [activeTab],
  );

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (item.grupo !== activeTab) return false;
      if (statusFilter === "ativos" && !item.ativo) return false;
      if (statusFilter === "inativos" && item.ativo) return false;
      if (!q) return true;
      const hay = [item.label, item.codigo, item.descricao, item.icone]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [items, activeTab, statusFilter, searchQuery]);

  const sortExtractors = useMemo(
    () => ({
      ordem: (r: CocoOptionItem) => Number(r.ordem || 0),
      label: (r: CocoOptionItem) => r.label.toLowerCase(),
      codigo: (r: CocoOptionItem) => r.codigo.toLowerCase(),
      ativo: (r: CocoOptionItem) => (r.ativo ? 1 : 0),
    }),
    [],
  );

  const { sortedRows, sortConfig, toggleSort } = useTableSort(filteredRows, sortExtractors, {
    key: "ordem",
    direction: "asc",
  });

  const handleToggleAtivo = async (item: CocoOptionItem) => {
    if (togglingId === item.id) return;
    const nextAtivo = !item.ativo;
    setTogglingId(item.id);

    // Atualização otimista com reversão automática em caso de erro
    setItems((prev) =>
      prev.map((row) => (row.id === item.id ? { ...row, ativo: nextAtivo } : row)),
    );

    try {
      const { error } = await (supabase as any)
        .from("coco_opcoes_coleta")
        .update({ ativo: nextAtivo })
        .eq("id", item.id);

      if (error) throw error;
      toast.show(
        nextAtivo
          ? `"${item.label}" ativado no App da Côco & Cia.`
          : `"${item.label}" desativado para novas coletas.`,
        "success",
      );
    } catch (err: any) {
      setItems((prev) =>
        prev.map((row) => (row.id === item.id ? { ...row, ativo: item.ativo } : row)),
      );
      toast.show(
        `Não foi possível atualizar "${item.label}": ${err?.message || "tente novamente"}`,
        "error",
      );
    } finally {
      setTogglingId(null);
    }
  };

  const openCreateModal = () => {
    const groupItems = items.filter((i) => i.grupo === activeTab);
    const maxOrdem = groupItems.reduce((acc, cur) => Math.max(acc, Number(cur.ordem || 0)), 0);
    setFormLabel("");
    setFormDescricao("");
    setFormIcone("");
    setFormOrdem(String(maxOrdem + 10));
    setFormAtivo(true);
    setFormError(null);
    setModal({ mode: "create", grupo: activeTab });
  };

  const openEditModal = (item: CocoOptionItem) => {
    setFormLabel(item.label || "");
    setFormDescricao(item.descricao || "");
    setFormIcone(item.icone || "");
    setFormOrdem(String(item.ordem ?? 0));
    setFormAtivo(Boolean(item.ativo));
    setFormError(null);
    setModal({ mode: "edit", item, grupo: item.grupo });
  };

  const handleSaveModal = async (e: FormEvent) => {
    e.preventDefault();
    if (!modal || saving) return;

    const cleanLabel = formLabel.trim();
    if (!cleanLabel) {
      setFormError("Informe o nome/rótulo da opção.");
      return;
    }

    const parsedOrdem = Number.parseInt(formOrdem, 10);
    const safeOrdem = Number.isFinite(parsedOrdem) ? parsedOrdem : 0;

    setSaving(true);
    setFormError(null);

    try {
      if (modal.mode === "create") {
        const groupItems = items.filter((i) => i.grupo === modal.grupo);
        const duplicateLabel = groupItems.some(
          (i) => i.label.trim().toLowerCase() === cleanLabel.toLowerCase(),
        );
        if (duplicateLabel) {
          setFormError("Já existe uma opção com este mesmo nome nesta aba.");
          setSaving(false);
          return;
        }

        const existingCodes = groupItems.map((i) => i.codigo);
        const codigo = slugifyCocoOptionCode(modal.grupo, cleanLabel, existingCodes);

        const payload = {
          grupo: modal.grupo,
          codigo,
          label: cleanLabel,
          descricao: formDescricao.trim() || null,
          icone: formIcone.trim() || null,
          ordem: safeOrdem,
          ativo: formAtivo,
        };

        const { data, error } = await (supabase as any)
          .from("coco_opcoes_coleta")
          .insert(payload)
          .select("id, grupo, codigo, label, descricao, icone, ordem, ativo, created_at, updated_at")
          .single();

        if (error) {
          if (String(error.code) === "23505") {
            setFormError("Já existe uma opção com código equivalente neste grupo.");
            setSaving(false);
            return;
          }
          throw error;
        }

        if (data) {
          setItems((prev) => [...prev, data as CocoOptionItem]);
        } else {
          await fetchItems();
        }
        toast.show(`"${cleanLabel}" adicionado com sucesso!`, "success");
        setModal(null);
      } else if (modal.item) {
        const patch = {
          label: cleanLabel,
          descricao: formDescricao.trim() || null,
          icone: formIcone.trim() || null,
          ordem: safeOrdem,
          ativo: formAtivo,
        };

        const { error } = await (supabase as any)
          .from("coco_opcoes_coleta")
          .update(patch)
          .eq("id", modal.item.id);

        if (error) throw error;

        setItems((prev) =>
          prev.map((row) => (row.id === modal.item!.id ? { ...row, ...patch } : row)),
        );
        toast.show(`"${cleanLabel}" atualizado com sucesso!`, "success");
        setModal(null);
      }
    } catch (err: any) {
      setFormError(err?.message || "Erro ao salvar opção de coleta.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ maxWidth: 1220, margin: "0 auto", padding: "24px 20px 64px" }}>
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 mb-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#00E676]/15 border border-[#00E676]/35 text-[#00E676] flex items-center justify-center shrink-0">
            <Package size={20} />
          </div>
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-extrabold text-white m-0">
              Materiais e Coletas
            </h1>
            <p className="font-sans text-xs sm:text-sm text-zinc-400 m-0 mt-0.5">
              Ligue, desligue ou adicione opções exibidas em tempo real no agendamento da Coleta Seletiva.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchItems()}
            className="h-10 px-3.5 rounded-xl bg-[#121215] border border-zinc-800 hover:border-zinc-700 text-zinc-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            <span>Atualizar</span>
          </button>
          <button
            type="button"
            data-testid="coco-options-add-btn"
            onClick={openCreateModal}
            className="h-10 px-4 rounded-xl bg-[#00E676] hover:bg-emerald-400 text-[#09090B] font-display text-xs font-extrabold inline-flex items-center gap-1.5 border-0 cursor-pointer"
          >
            <Plus size={15} />
            <span>+ Adicionar novo</span>
          </button>
        </div>
      </div>

      {/* 4 Abas Principais com contador Ativos / Total */}
      <div
        role="tablist"
        aria-label="Grupos de opções de coleta"
        className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-2 mb-4"
      >
        {COCO_OPTION_GROUPS.map((group) => {
          const isActive = activeTab === group.key;
          const counts = countsByGroup[group.key];
          return (
            <button
              key={group.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              data-testid={`coco-options-tab-${group.key}`}
              onClick={() => setActiveTab(group.key)}
              className={`px-3.5 py-2.5 rounded-xl border text-xs font-bold whitespace-nowrap inline-flex items-center gap-2 cursor-pointer transition-all shrink-0 ${
                isActive
                  ? "bg-[#00E676]/15 border-[#00E676] text-[#00E676]"
                  : "bg-[#121215] border-zinc-800 text-zinc-300 hover:border-zinc-700"
              }`}
            >
              <span>{group.label}</span>
              <span
                data-testid={`coco-options-count-${group.key}`}
                className={`px-2 py-0.5 rounded-full font-mono text-[10px] font-extrabold ${
                  isActive
                    ? "bg-[#00E676] text-[#09090B]"
                    : "bg-zinc-900 text-zinc-400 border border-zinc-800"
                }`}
              >
                {counts.active} / {counts.total}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filtros da Aba Ativa */}
      <Card style={{ padding: 14, marginBottom: 16 }}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-bold text-white">{activeGroupMeta.label}</div>
            <div className="text-[11px] text-zinc-400">{activeGroupMeta.description}</div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: "todos", label: "Todos" },
                { id: "ativos", label: "Ativos" },
                { id: "inativos", label: "Inativos" },
              ] as const
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                data-testid={`coco-options-status-${btn.id}`}
                onClick={() => setStatusFilter(btn.id)}
                className={`px-3 py-1.5 rounded-full text-[11px] font-bold border cursor-pointer transition-colors ${
                  statusFilter === btn.id
                    ? "bg-[#00E676]/15 border-[#00E676] text-[#00E676]"
                    : "bg-[#09090B] border-zinc-800 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {btn.label}
              </button>
            ))}

            <div className="relative min-w-[200px]">
              <Search size={13} className="text-zinc-500 absolute left-2.5 top-2.5" />
              <input
                type="text"
                data-testid="coco-options-search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar opção..."
                className="w-full h-8 pl-8 pr-3 rounded-lg bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-white placeholder:text-zinc-500 outline-none"
              />
            </div>
          </div>
        </div>
      </Card>

      {/* Tabela com OrderBy e cabeçalhos compactos */}
      <Card style={{ padding: 0, overflow: "hidden" }}>
        <div className="overflow-x-auto no-scrollbar">
          <table className="w-full border-collapse min-w-[720px]">
            <thead>
              <tr style={{ background: "var(--admin-bg)", borderBottom: "1px solid var(--admin-border)" }}>
                <SortableTableHeader
                  label="Ordem"
                  sortKey="ordem"
                  activeKey={sortConfig.key}
                  direction={sortConfig.direction}
                  onSort={toggleSort}
                  className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 whitespace-nowrap"
                />
                <SortableTableHeader
                  label="Nome / Rótulo"
                  sortKey="label"
                  activeKey={sortConfig.key}
                  direction={sortConfig.direction}
                  onSort={toggleSort}
                  className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 whitespace-nowrap"
                />
                <SortableTableHeader
                  label="Código"
                  sortKey="codigo"
                  activeKey={sortConfig.key}
                  direction={sortConfig.direction}
                  onSort={toggleSort}
                  className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 whitespace-nowrap"
                />
                <SortableTableHeader
                  label="Status"
                  sortKey="ativo"
                  activeKey={sortConfig.key}
                  direction={sortConfig.direction}
                  onSort={toggleSort}
                  align="center"
                  className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 whitespace-nowrap"
                />
                <th className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 whitespace-nowrap text-right">
                  Ações
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-xs text-zinc-400">
                    Carregando catálogo de opções...
                  </td>
                </tr>
              ) : sortedRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-xs text-zinc-400">
                    Nenhuma opção encontrada nesta aba. Clique em &ldquo;+ Adicionar novo&rdquo; para criar.
                  </td>
                </tr>
              ) : (
                sortedRows.map((row) => (
                  <tr
                    key={row.id}
                    data-testid={`coco-option-row-${row.codigo}`}
                    className="border-b border-zinc-800/70 hover:bg-white/[0.02] transition-colors"
                  >
                    <td className="px-3.5 py-3 text-xs font-mono text-zinc-400 whitespace-nowrap">
                      #{row.ordem}
                    </td>
                    <td className="px-3.5 py-3">
                      <div className="flex items-center gap-2">
                        {row.icone && <span className="text-base leading-none">{row.icone}</span>}
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-white">{row.label}</div>
                          {row.descricao && (
                            <div className="text-[11px] text-zinc-400 mt-0.5">{row.descricao}</div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-3.5 py-3 text-[11px] font-mono text-zinc-400 whitespace-nowrap">
                      {row.codigo}
                    </td>
                    <td className="px-3.5 py-3 text-center whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <Pill
                          bg={row.ativo ? "rgba(0,230,118,0.16)" : "rgba(161,161,170,0.16)"}
                          color={row.ativo ? "#00E676" : "#A1A1AA"}
                          size="sm"
                        >
                          {row.ativo ? "Ativo" : "Inativo"}
                        </Pill>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={row.ativo}
                          aria-label={`Alternar status de ${row.label}`}
                          data-testid={`coco-option-toggle-${row.codigo}`}
                          disabled={togglingId === row.id}
                          onClick={() => void handleToggleAtivo(row)}
                          className={`w-10 h-5.5 rounded-full p-0.5 transition-colors border cursor-pointer flex items-center ${
                            row.ativo
                              ? "bg-[#00E676]/25 border-[#00E676] justify-end"
                              : "bg-zinc-900 border-zinc-700 justify-start"
                          }`}
                        >
                          <span
                            className={`w-4 h-4 rounded-full block transition-colors ${
                              row.ativo ? "bg-[#00E676]" : "bg-zinc-500"
                            }`}
                          />
                        </button>
                      </div>
                    </td>
                    <td className="px-3.5 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        data-testid={`coco-option-edit-${row.codigo}`}
                        onClick={() => openEditModal(row)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[11px] font-semibold cursor-pointer"
                      >
                        <Edit3 size={12} />
                        <span>Editar</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Modal Criar / Editar (max-h-[90dvh] flex flex-col overflow-hidden) */}
      {modal && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="coco-option-modal"
          onClick={() => !saving && setModal(null)}
          className="fixed inset-0 z-[10500] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden rounded-2xl bg-[#121215] border border-zinc-800 shadow-2xl text-white"
          >
            <div className="shrink-0 px-5 py-4 border-b border-zinc-800 bg-[#09090B] flex items-center justify-between gap-2">
              <div>
                <div className="text-[10px] font-mono uppercase tracking-wider text-[#00E676] font-bold">
                  {COCO_OPTION_GROUPS.find((g) => g.key === modal.grupo)?.label}
                </div>
                <h2 className="font-display text-base font-extrabold text-white m-0 mt-0.5">
                  {modal.mode === "create" ? "Adicionar nova opção" : "Editar opção"}
                </h2>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => setModal(null)}
                aria-label="Fechar modal"
                className="w-8 h-8 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveModal} className="flex flex-col flex-1 min-h-0">
              <div className="p-5 space-y-4 overflow-y-auto no-scrollbar flex-1">
                {formError && (
                  <div
                    role="alert"
                    data-testid="coco-option-modal-error"
                    className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs"
                  >
                    {formError}
                  </div>
                )}

                {modal.mode === "edit" && modal.item && (
                  <div className="p-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-[11px] font-mono text-zinc-400">
                    Código histórico (imutável): <span className="text-zinc-200">{modal.item.codigo}</span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                    Nome / Rótulo *
                  </label>
                  <input
                    type="text"
                    required
                    data-testid="coco-option-label-input"
                    value={formLabel}
                    onChange={(e) => {
                      setFormLabel(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    placeholder="Ex.: Pilhas e Baterias"
                    className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white placeholder:text-zinc-600 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                    Descrição / Orientação curta (opcional)
                  </label>
                  <input
                    type="text"
                    data-testid="coco-option-descricao-input"
                    value={formDescricao}
                    onChange={(e) => setFormDescricao(e.target.value)}
                    placeholder="Ex.: Separadas em garrafa ou caixa fechada"
                    className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white placeholder:text-zinc-600 outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                      Ícone / Emoji (opcional)
                    </label>
                    <input
                      type="text"
                      data-testid="coco-option-icone-input"
                      value={formIcone}
                      onChange={(e) => setFormIcone(e.target.value)}
                      placeholder={
                        COCO_OPTION_GROUPS.find((g) => g.key === modal.grupo)?.defaultIconPlaceholder ||
                        "Ex.: ♻️"
                      }
                      className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white placeholder:text-zinc-600 outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                      Ordem de exibição
                    </label>
                    <input
                      type="number"
                      data-testid="coco-option-ordem-input"
                      value={formOrdem}
                      onChange={(e) => setFormOrdem(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                    />
                  </div>
                </div>

                <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#09090B] border border-zinc-800 cursor-pointer">
                  <div>
                    <div className="text-xs font-bold text-white">Ativo ao salvar</div>
                    <div className="text-[11px] text-zinc-400">
                      Quando ligado, aparece imediatamente no App da Côco & Cia.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    data-testid="coco-option-ativo-checkbox"
                    checked={formAtivo}
                    onChange={(e) => setFormAtivo(e.target.checked)}
                    className="w-4 h-4 accent-[#00E676] cursor-pointer"
                  />
                </label>
              </div>

              <div className="shrink-0 px-5 py-3.5 border-t border-zinc-800 bg-[#0E0E11] flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setModal(null)}
                  className="h-10 px-4 rounded-xl bg-zinc-900 border border-zinc-700 text-zinc-300 text-xs font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  data-testid="coco-option-save-btn"
                  disabled={saving}
                  className="h-10 px-5 rounded-xl bg-[#00E676] hover:bg-emerald-400 text-[#09090B] font-display text-xs font-extrabold inline-flex items-center gap-1.5 border-0 cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 size={14} />
                  <span>{saving ? "Salvando..." : "Salvar"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
