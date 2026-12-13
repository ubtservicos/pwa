import { useState, useEffect, useMemo } from "react";
import {
  Plus,
  Pencil,
  Trash2,
  Check,
  X,
  Search,
  Package,
  RefreshCw,
  AlertTriangle,
} from "lucide-react";
import { Card, Pill } from "@/components/admin/ui";
import { useAdminToast } from "@/components/admin/AdminToast";
import { SortableTableHeader } from "@/components/admin/SortableTableHeader";
import { useTableSort } from "@/hooks/useTableSort";
import { supabase } from "@/lib/supabase";

interface MaterialItem {
  id: string;
  nome: string;
  categoria: string;
  preco_medio: number;
  emoji?: string;
}

export default function AdminDiaristasMateriaisPage() {
  const toast = useAdminToast();
  const [materiais, setMateriais] = useState<MaterialItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MaterialItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<MaterialItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Form state
  const [formId, setFormId] = useState("");
  const [formNome, setFormNome] = useState("");
  const [formCategoria, setFormCategoria] = useState("quimicos");
  const [formPreco, setFormPreco] = useState("");
  const [formEmoji, setFormEmoji] = useState("✨");

  useEffect(() => {
    loadMateriais();
  }, []);

  async function loadMateriais() {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from("diarista_materiais_padrao")
        .select("*")
        .order("nome", { ascending: true });

      if (error) throw error;
      if (data) {
        setMateriais(data.map((d: any) => ({
          id: d.id,
          nome: d.nome,
          categoria: d.categoria || "quimicos",
          preco_medio: Number(d.preco_medio) || 0,
          emoji: d.emoji || "✨"
        })));
      }
    } catch (e: any) {
      console.error("Erro ao carregar materiais do Supabase:", e);
      toast.show("Erro ao carregar materiais: " + (e.message || "Falha na conexão"));
    } finally {
      setLoading(false);
    }
  }

  const handleOpenAdd = () => {
    setEditingItem(null);
    setFormId("");
    setFormNome("");
    setFormCategoria("quimicos");
    setFormPreco("");
    setFormEmoji("✨");
    setIsModalOpen(true);
  };

  const handleOpenEdit = (item: MaterialItem) => {
    setEditingItem(item);
    setFormId(item.id);
    setFormNome(item.nome);
    setFormCategoria(item.categoria);
    setFormPreco(item.preco_medio.toString());
    setFormEmoji(item.emoji || "✨");
    setIsModalOpen(true);
  };

  const handleSave = async () => {
    if (!formNome.trim()) {
      toast.show("Preencha o nome do item.");
      return;
    }
    const preco = parseFloat(formPreco.replace(",", ".")) || 0;
    const generatedId = formId.trim() || formNome.toLowerCase().trim().replace(/[^a-z0-9]/g, "_") + "_" + Date.now();

    try {
      setSaving(true);
      if (editingItem) {
        const { error } = await supabase
          .from("diarista_materiais_padrao")
          .update({
            nome: formNome.trim(),
            categoria: formCategoria,
            preco_medio: preco,
            emoji: formEmoji || "✨",
          })
          .eq("id", editingItem.id);

        if (error) throw error;
        toast.show("Material atualizado no banco com sucesso!");
      } else {
        const { error } = await supabase
          .from("diarista_materiais_padrao")
          .insert({
            id: generatedId,
            nome: formNome.trim(),
            categoria: formCategoria,
            preco_medio: preco,
            emoji: formEmoji || "✨",
          });

        if (error) throw error;
        toast.show("Material salvo no banco de dados com sucesso!");
      }

      setIsModalOpen(false);
      await loadMateriais();
    } catch (err: any) {
      console.error("Erro ao salvar material no Supabase:", err);
      toast.show("Erro ao salvar: " + (err.message || "Falha na gravação"));
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const { error } = await supabase
        .from("diarista_materiais_padrao")
        .delete()
        .eq("id", deleteTarget.id);

      if (error) throw error;
      toast.show("Material excluído com sucesso!");
      setMateriais((prev) => prev.filter((m) => m.id !== deleteTarget.id));
      setDeleteTarget(null);
    } catch (err: any) {
      console.error("Erro ao deletar material:", err);
      toast.show("Erro ao excluir: " + (err.message || "Falha na exclusão"));
    } finally {
      setDeleting(false);
    }
  };

  const filtered = useMemo(
    () =>
      materiais.filter(
        (m) =>
          m.nome.toLowerCase().includes(search.toLowerCase()) ||
          m.categoria.toLowerCase().includes(search.toLowerCase()),
      ),
    [materiais, search],
  );

  const {
    sortedRows: sortedMateriais,
    sortConfig: matSort,
    toggleSort: toggleMatSort,
  } = useTableSort(
    filtered,
    {
      nome: (m) => m.nome,
      categoria: (m) => m.categoria,
      preco_medio: (m) => m.preco_medio,
    },
    { key: "nome", direction: "asc" },
  );

  return (
    <div className="p-4 sm:p-6 md:p-8 min-h-screen bg-[#0B132B] text-zinc-100 font-sans">
      {/* Header & Primary Action Button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <Package size={22} />
            </div>
            <div>
              <h1 className="font-display text-2xl md:text-3xl font-bold text-white tracking-tight">
                Gestão de Materiais • Diaristas
              </h1>
              <p className="text-zinc-400 text-xs md:text-sm mt-0.5">
                Catálogo referencial conectado em tempo real à tabela <code>diarista_materiais_padrao</code>
              </p>
            </div>
          </div>
        </div>

        {/* Primary Emerald Button */}
        <div className="flex items-center gap-2.5">
          <button
            onClick={loadMateriais}
            title="Atualizar lista do banco"
            className="p-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white border border-zinc-800 transition-colors cursor-pointer"
          >
            <RefreshCw size={16} className={loading ? "animate-spin text-emerald-400" : ""} />
          </button>
          <button
            onClick={handleOpenAdd}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm transition-all shadow-lg shadow-emerald-950 cursor-pointer shrink-0"
          >
            <Plus size={18} /> Adicionar item
          </button>
        </div>
      </div>

      {/* Filter / Search Bar */}
      <div className="flex items-center gap-3 mb-6">
        <div className="relative flex-1 max-w-md">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            placeholder="Buscar por nome do item ou categoria..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2 bg-zinc-900/90 border border-zinc-800 rounded-xl text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-500 transition-colors"
          />
        </div>
        <span className="text-xs text-zinc-400 hidden sm:inline-block">
          Total de {filtered.length} itens cadastrados no Supabase (Ordem Alfabética)
        </span>
      </div>

      {/* Table Card */}
      <Card className="w-full bg-zinc-900/90 border border-zinc-800 rounded-2xl shadow-xl overflow-hidden">
        <div className="overflow-x-auto no-scrollbar">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-zinc-800 bg-zinc-950/40 text-zinc-400 text-xs uppercase tracking-wider">
                <SortableTableHeader
                  label="Item"
                  sortKey="nome"
                  activeKey={matSort.key}
                  direction={matSort.direction}
                  onSort={toggleMatSort}
                  className="py-3.5 px-4 font-semibold"
                />
                <SortableTableHeader
                  label="Categoria"
                  sortKey="categoria"
                  activeKey={matSort.key}
                  direction={matSort.direction}
                  onSort={toggleMatSort}
                  className="py-3.5 px-4 font-semibold"
                />
                <SortableTableHeader
                  label="Preço Médio"
                  sortKey="preco_medio"
                  activeKey={matSort.key}
                  direction={matSort.direction}
                  onSort={toggleMatSort}
                  align="right"
                  className="py-3.5 px-4 font-semibold"
                />
                <th className="py-3.5 px-4 font-semibold text-center w-28">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={4} className="py-12 text-center text-zinc-400">
                    <RefreshCw className="w-6 h-6 text-emerald-500 animate-spin mx-auto mb-2" />
                    Carregando materiais do banco de dados...
                  </td>
                </tr>
              ) : sortedMateriais.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-12 text-center text-zinc-400">
                    Nenhum material encontrado no banco de dados.
                  </td>
                </tr>
              ) : (
                sortedMateriais.map((item) => (
                  <tr key={item.id} className="hover:bg-zinc-800/30 transition-colors group">
                    {/* Item (Emoji + Nome) */}
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-lg bg-zinc-800 flex items-center justify-center text-base shrink-0">
                          {item.emoji || "✨"}
                        </div>
                        <div>
                          <div className="font-medium text-zinc-100">{item.nome}</div>
                          <div className="text-[11px] font-mono text-zinc-500">{item.id}</div>
                        </div>
                      </div>
                    </td>

                    {/* Categoria */}
                    <td className="py-3.5 px-4">
                      <Pill
                        bg={
                          item.categoria.toLowerCase().includes("quimico") || item.categoria.toLowerCase().includes("químico")
                            ? "rgba(13,184,126,0.15)"
                            : item.categoria.toLowerCase().includes("utensilio") || item.categoria.toLowerCase().includes("equipamento")
                            ? "rgba(43,110,232,0.15)"
                            : "rgba(245,166,35,0.15)"
                        }
                        color={
                          item.categoria.toLowerCase().includes("quimico") || item.categoria.toLowerCase().includes("químico")
                            ? "#0DB87E"
                            : item.categoria.toLowerCase().includes("utensilio") || item.categoria.toLowerCase().includes("equipamento")
                            ? "#2B6EE8"
                            : "#F5A623"
                        }
                        size="sm"
                      >
                        {item.categoria}
                      </Pill>
                    </td>

                    {/* Preço Médio */}
                    <td className="py-3.5 px-4 text-right">
                      <span className="font-mono font-bold text-emerald-400">
                        R$ {item.preco_medio.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </td>

                    {/* Ações (Editar & Deletar) */}
                    <td className="py-3.5 px-4 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          onClick={() => handleOpenEdit(item)}
                          title="Editar item"
                          className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-all cursor-pointer"
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(item)}
                          title="Excluir item"
                          data-testid={`delete-material-${item.id}`}
                          className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-rose-950/40 transition-all cursor-pointer"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Add / Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md bg-zinc-900 border border-zinc-800 rounded-2xl shadow-2xl overflow-hidden p-6 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 mb-4 border-b border-zinc-800">
              <h3 className="text-lg font-bold text-white">
                {editingItem ? "Editar Material no Banco" : "Adicionar Novo Material"}
              </h3>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-zinc-400 hover:text-white p-1 rounded-lg"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-4 text-sm">
              <div>
                <label className="block text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-1.5">
                  Ícone / Emoji
                </label>
                <input
                  type="text"
                  maxLength={4}
                  value={formEmoji}
                  onChange={(e) => setFormEmoji(e.target.value)}
                  className="w-16 px-3 py-2 text-center bg-zinc-950 border border-zinc-800 rounded-xl text-base text-zinc-100 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-1.5">
                  Nome do Item / Material
                </label>
                <input
                  type="text"
                  placeholder="Ex: Água Sanitária (2L)"
                  value={formNome}
                  onChange={(e) => setFormNome(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-800 rounded-xl text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-1.5">
                  Categoria
                </label>
                <select
                  value={formCategoria}
                  onChange={(e) => setFormCategoria(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-800 rounded-xl text-zinc-100 focus:outline-none focus:border-emerald-500"
                >
                  <option value="quimicos">quimicos</option>
                  <option value="utensilios">utensilios</option>
                  <option value="equipamentos">equipamentos</option>
                  <option value="descartaveis">descartaveis</option>
                  <option value="geral">geral</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-1.5">
                  Preço Médio (R$)
                </label>
                <input
                  type="text"
                  placeholder="Ex: 15.50"
                  value={formPreco}
                  onChange={(e) => setFormPreco(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-800 rounded-xl text-zinc-100 font-mono placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 mt-6 pt-4 border-t border-zinc-800">
              <button
                onClick={() => setIsModalOpen(false)}
                disabled={saving}
                className="px-4 py-2 rounded-xl text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 text-xs font-semibold transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                onClick={handleSave}
                disabled={saving}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-all shadow-md shadow-emerald-950 cursor-pointer disabled:opacity-50"
              >
                {saving ? <RefreshCw size={14} className="animate-spin" /> : <Check size={14} />}
                {saving ? "Gravando..." : "Salvar no Supabase"}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Modal de Confirmação de Exclusão (Zero window.confirm) */}
      {deleteTarget && (
        <div
          data-testid="delete-material-confirm-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden bg-[#121215] border border-zinc-800 rounded-2xl shadow-2xl">
            <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-zinc-800">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400">
                  <AlertTriangle size={18} />
                </div>
                <h3 className="text-base font-bold text-white m-0">Remover material?</h3>
              </div>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                aria-label="Fechar"
                className="text-zinc-400 hover:text-white p-1 rounded-lg bg-transparent border-0 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 text-sm text-zinc-300 space-y-2">
              <p className="m-0">
                Tem certeza que deseja remover{" "}
                <strong className="text-white">
                  {deleteTarget.emoji || "✨"} {deleteTarget.nome}
                </strong>{" "}
                do catálogo referencial de Diaristas?
              </p>
              <p className="text-xs text-zinc-500 m-0">
                Esta ação remove o item da tabela <code>diarista_materiais_padrao</code> sem afetar agendamentos históricos.
              </p>
            </div>

            <div className="shrink-0 flex items-center justify-end gap-2.5 px-5 py-4 border-t border-zinc-800 bg-[#09090B]/60">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl text-zinc-300 hover:text-white bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold border-0 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="confirm-delete-material-btn"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold border-0 cursor-pointer disabled:opacity-50"
              >
                {deleting ? <RefreshCw size={14} className="animate-spin" /> : <Trash2 size={14} />}
                {deleting ? "Excluindo..." : "Confirmar exclusão"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
