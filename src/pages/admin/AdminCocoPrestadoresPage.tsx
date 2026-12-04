import { useState, useEffect, useMemo } from "react";
import {
  Truck,
  Plus,
  Trash2,
  Edit3,
  Phone,
  X,
  Search,
  AlertCircle,
  Loader2,
  RefreshCw,
  Clock,
  UserCheck,
  UserX,
  Link2,
  Hash,
  CheckCircle2,
  Eye,
  Users,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAdminToast } from "@/components/admin/AdminToast";
import { supabase } from "@/lib/supabase";
import { useAssociationPermissions } from "@/hooks/useAssociationPermissions";
import {
  PHONE_REGEX,
  formatPhoneRegexMask,
  type ColaboradorStatusAprovacao,
} from "@/pages/admin/AdminCocoColaboradores";

export interface PrestadorColeta {
  id: string;
  nome: string;
  telefone: string;
  status: string;
  is_ativo: boolean;
  user_id: string | null;
  ubt_slug: string | null;
  perfil: "prestador";
  status_aprovacao: ColaboradorStatusAprovacao;
  aprovado_em: string | null;
  created_at?: string;
}

interface UbtAccountOption {
  id: string;
  nome?: string | null;
  email?: string | null;
  telefone?: string | null;
  referral_code?: string | null;
  role?: string | null;
}

const SELECT_COLS =
  "id, nome, telefone, status, is_ativo, user_id, ubt_slug, perfil, status_aprovacao, aprovado_em, created_at";

export default function AdminCocoPrestadoresPage() {
  const toast = useAdminToast();
  const navigate = useNavigate();
  const perms = useAssociationPermissions("coleta_seletiva");

  const canManage = perms.canManageCollaborators && !perms.isReadOnlyCollaborator;
  const isReadOnly = perms.isReadOnlyCollaborator;

  const [assocName, setAssocName] = useState<string | null>(perms.scopedAssociationName);
  const [prestadores, setPrestadores] = useState<PrestadorColeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"todos" | "aprovado" | "pendente" | "rejeitado">("todos");

  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<PrestadorColeta | null>(null);
  const [nome, setNome] = useState("");
  const [telefone, setTelefone] = useState("");
  const [ubtSlugInput, setUbtSlugInput] = useState("");
  const [resolvedAccount, setResolvedAccount] = useState<UbtAccountOption | null>(null);
  const [resolvingSlug, setResolvingSlug] = useState(false);
  const [slugLookupError, setSlugLookupError] = useState<string | null>(null);
  const [initialApproval, setInitialApproval] = useState<"aprovado" | "pendente">("aprovado");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Row action loading states
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    if (perms.scopedAssociationName) {
      setAssocName(perms.scopedAssociationName);
      return;
    }
    let active = true;
    const loadActiveAssoc = async () => {
      try {
        const { data } = await supabase
          .from("associations")
          .select("nome")
          .eq("categoria", "coleta_seletiva")
          .order("created_at", { ascending: true })
          .limit(1)
          .maybeSingle();
        if (active && data?.nome) {
          setAssocName(String(data.nome));
        }
      } catch {
        // non-blocking
      }
    };
    void loadActiveAssoc();
    return () => {
      active = false;
    };
  }, [perms.scopedAssociationName]);

  const normalizeRow = (row: any): PrestadorColeta => ({
    id: String(row.id),
    nome: String(row.nome || ""),
    telefone: String(row.telefone || ""),
    status: String(row.status || "Ativo"),
    is_ativo:
      typeof row.is_ativo === "boolean"
        ? row.is_ativo
        : String(row.status || "Ativo").toLowerCase() !== "inativo",
    user_id: row.user_id || null,
    ubt_slug: row.ubt_slug || null,
    perfil: "prestador",
    status_aprovacao:
      row.status_aprovacao === "pendente" || row.status_aprovacao === "rejeitado"
        ? row.status_aprovacao
        : "aprovado",
    aprovado_em: row.aprovado_em || null,
    created_at: row.created_at,
  });

  const fetchPrestadores = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const { data, error } = await supabase
        .from("coco_colaboradores")
        .select(SELECT_COLS)
        .eq("perfil", "prestador")
        .order("created_at", { ascending: false });

      if (error) throw error;
      const rows = (data || [])
        .filter((r: any) => !r.perfil || r.perfil === "prestador")
        .map(normalizeRow);
      setPrestadores(rows);
    } catch (err: any) {
      const msg = err?.message || "Erro ao carregar prestadores de campo.";
      console.error("[AdminCocoPrestadoresPage] Erro ao buscar:", err);
      setLoadError(msg);
      toast.show(`Erro ao carregar prestadores: ${msg}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchPrestadores();
  }, []);

  const resolveSlugAccount = async (rawSlug: string): Promise<UbtAccountOption | null> => {
    const clean = rawSlug.trim();
    if (!clean) {
      setResolvedAccount(null);
      setSlugLookupError(null);
      return null;
    }

    setResolvingSlug(true);
    setSlugLookupError(null);
    try {
      const { data, error } = await supabase.rpc("resolver_usuario_por_slug_ubt", {
        p_slug: clean,
      });
      if (error) throw error;
      const found = Array.isArray(data) && data.length > 0 ? (data[0] as UbtAccountOption) : null;
      if (!found) {
        setResolvedAccount(null);
        setSlugLookupError(`Nenhuma conta UBT encontrada com o ID/Slug "${clean}".`);
        return null;
      }

      setResolvedAccount(found);
      if (!nome.trim() && found.nome) {
        setNome(found.nome);
      }
      if (!telefone.trim() && found.telefone) {
        setTelefone(formatPhoneRegexMask(found.telefone));
      }
      return found;
    } catch (err: any) {
      setResolvedAccount(null);
      setSlugLookupError(err?.message || "Erro ao validar o ID/Slug na Plataforma UBT.");
      return null;
    } finally {
      setResolvingSlug(false);
    }
  };

  const handleOpenModal = (item?: PrestadorColeta) => {
    if (!canManage) return;
    setFormError(null);
    setSlugLookupError(null);
    if (item) {
      setEditingItem(item);
      setNome(item.nome);
      setTelefone(item.telefone ? formatPhoneRegexMask(item.telefone) : "");
      setUbtSlugInput(item.ubt_slug || "");
      setResolvedAccount(item.user_id ? { id: item.user_id, nome: item.nome, referral_code: item.ubt_slug } : null);
      setInitialApproval(item.status_aprovacao === "pendente" ? "pendente" : "aprovado");
    } else {
      setEditingItem(null);
      setNome("");
      setTelefone("");
      setUbtSlugInput("");
      setResolvedAccount(null);
      setInitialApproval("aprovado");
    }
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    setFormError(null);

    const cleanNome = nome.trim();
    const formattedTelefone = formatPhoneRegexMask(telefone);
    const cleanSlug = ubtSlugInput.trim();

    if (!cleanNome) {
      setFormError("Informe o nome completo do prestador.");
      return;
    }
    if (!PHONE_REGEX.test(formattedTelefone)) {
      setFormError("Informe um Telefone / WhatsApp válido no formato (XX) XXXXX-XXXX.");
      return;
    }

    setSubmitting(true);
    try {
      let targetUserId: string | null = resolvedAccount?.id || null;
      let targetSlug: string | null = cleanSlug || null;

      if (cleanSlug) {
        const matchesCurrent =
          resolvedAccount &&
          ((resolvedAccount.referral_code || "").toLowerCase() === cleanSlug.toLowerCase() ||
            resolvedAccount.id === cleanSlug);

        if (!matchesCurrent) {
          const found = await resolveSlugAccount(cleanSlug);
          if (!found) {
            setFormError(`ID/Slug "${cleanSlug}" não encontrado na Plataforma UBT.`);
            setSubmitting(false);
            return;
          }
          targetUserId = found.id;
          targetSlug = found.referral_code || cleanSlug;
        } else if (resolvedAccount) {
          targetUserId = resolvedAccount.id;
          targetSlug = resolvedAccount.referral_code || cleanSlug;
        }
      } else {
        targetUserId = null;
        targetSlug = null;
      }

      if (editingItem) {
        const { data, error } = await supabase
          .from("coco_colaboradores")
          .update({
            nome: cleanNome,
            telefone: formattedTelefone,
            perfil: "prestador",
            user_id: targetUserId,
            ubt_slug: targetSlug,
            updated_at: new Date().toISOString(),
          })
          .eq("id", editingItem.id)
          .select(SELECT_COLS)
          .maybeSingle();

        if (error) throw error;
        if (!data) throw new Error("Nenhuma alteração aplicada. Verifique suas permissões.");

        if (data.status_aprovacao === "aprovado" && targetUserId) {
          await supabase.rpc("gerenciar_vinculo_colaborador_coco", {
            p_colaborador_id: editingItem.id,
            p_acao: "alterar_perfil",
            p_perfil: "prestador",
          });
        }

        setPrestadores((prev) =>
          prev.map((p) => (p.id === editingItem.id ? normalizeRow(data) : p)),
        );
        toast.show("Prestador atualizado com sucesso!");
      } else {
        const isApproved = initialApproval === "aprovado";
        const { data, error } = await supabase
          .from("coco_colaboradores")
          .insert([
            {
              nome: cleanNome,
              telefone: formattedTelefone,
              perfil: "prestador",
              user_id: targetUserId,
              ubt_slug: targetSlug,
              status_aprovacao: initialApproval,
              status: isApproved ? "Ativo" : "Pendente",
              is_ativo: isApproved,
            },
          ])
          .select(SELECT_COLS)
          .single();

        if (error) throw error;
        if (!data) throw new Error("Não foi possível confirmar o cadastro do prestador.");

        if (isApproved && targetUserId) {
          await supabase.rpc("gerenciar_vinculo_colaborador_coco", {
            p_colaborador_id: data.id,
            p_acao: "aprovar",
            p_perfil: "prestador",
          });
        }

        setPrestadores((prev) => [normalizeRow(data), ...prev]);
        toast.show(
          isApproved
            ? "Prestador cadastrado e aprovado com sucesso!"
            : "Prestador registrado como pendente de aprovação!",
        );
      }

      setIsModalOpen(false);
    } catch (err: any) {
      const msg = err?.message || "Erro ao salvar prestador.";
      setFormError(msg);
      toast.show(`Erro ao salvar: ${msg}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAprovar = async (item: PrestadorColeta) => {
    if (!canManage || processingId) return;
    setProcessingId(item.id);
    try {
      const { error } = await supabase.rpc("gerenciar_vinculo_colaborador_coco", {
        p_colaborador_id: item.id,
        p_acao: "aprovar",
        p_perfil: "prestador",
      });
      if (error) throw error;

      setPrestadores((prev) =>
        prev.map((p) =>
          p.id === item.id
            ? {
                ...p,
                status_aprovacao: "aprovado",
                is_ativo: true,
                status: "Ativo",
                aprovado_em: new Date().toISOString(),
              }
            : p,
        ),
      );
      toast.show(`Prestador "${item.nome}" aprovado com sucesso!`);
    } catch (err: any) {
      toast.show(`Erro ao aprovar: ${err?.message || "Tente novamente."}`);
    } finally {
      setProcessingId(null);
    }
  };

  const handleRejeitar = async (item: PrestadorColeta) => {
    if (!canManage || processingId) return;
    if (!window.confirm(`Tem certeza que deseja rejeitar o cadastro de "${item.nome}"?`)) return;

    setProcessingId(item.id);
    try {
      const { error } = await supabase.rpc("gerenciar_vinculo_colaborador_coco", {
        p_colaborador_id: item.id,
        p_acao: "rejeitar",
        p_perfil: "prestador",
      });
      if (error) throw error;

      setPrestadores((prev) =>
        prev.map((p) =>
          p.id === item.id
            ? { ...p, status_aprovacao: "rejeitado", is_ativo: false, status: "Inativo" }
            : p,
        ),
      );
      toast.show(`Cadastro de "${item.nome}" rejeitado.`);
    } catch (err: any) {
      toast.show(`Erro ao rejeitar: ${err?.message || "Tente novamente."}`);
    } finally {
      setProcessingId(null);
    }
  };

  const handleToggleStatus = async (item: PrestadorColeta) => {
    if (!canManage || togglingId) return;
    const nextStatus = !item.is_ativo;
    setTogglingId(item.id);
    setPrestadores((prev) =>
      prev.map((p) =>
        p.id === item.id
          ? { ...p, is_ativo: nextStatus, status: nextStatus ? "Ativo" : "Inativo" }
          : p,
      ),
    );
    try {
      const { data, error } = await supabase
        .from("coco_colaboradores")
        .update({
          is_ativo: nextStatus,
          status: nextStatus ? "Ativo" : "Inativo",
          updated_at: new Date().toISOString(),
        })
        .eq("id", item.id)
        .select("id, is_ativo, status")
        .maybeSingle();

      if (error) throw error;
      if (!data) throw new Error("Sem permissão ou prestador não encontrado.");
      toast.show(`Prestador ${nextStatus ? "ativado" : "desativado"} com sucesso!`);
    } catch (err: any) {
      setPrestadores((prev) =>
        prev.map((p) =>
          p.id === item.id
            ? { ...p, is_ativo: item.is_ativo, status: item.status }
            : p,
        ),
      );
      toast.show(`Erro ao alterar status: ${err?.message || "Tente novamente."}`);
    } finally {
      setTogglingId(null);
    }
  };

  const handleDelete = async (item: PrestadorColeta) => {
    if (!canManage || deletingId) return;
    if (!window.confirm(`Tem certeza que deseja remover o prestador "${item.nome}"?`)) return;

    setDeletingId(item.id);
    try {
      const { data, error } = await supabase
        .from("coco_colaboradores")
        .delete()
        .eq("id", item.id)
        .select("id");

      if (error) throw error;
      if (!data || data.length === 0) {
        throw new Error("Nenhuma linha removida. Verifique suas permissões.");
      }

      setPrestadores((prev) => prev.filter((p) => p.id !== item.id));
      toast.show("Prestador removido com sucesso!");
    } catch (err: any) {
      toast.show(`Erro ao remover prestador: ${err?.message || "Tente novamente."}`);
    } finally {
      setDeletingId(null);
    }
  };

  const kpis = useMemo(() => {
    const total = prestadores.length;
    const aprovados = prestadores.filter((p) => p.status_aprovacao === "aprovado").length;
    const pendentes = prestadores.filter((p) => p.status_aprovacao === "pendente").length;
    const rejeitados = prestadores.filter((p) => p.status_aprovacao === "rejeitado").length;
    return { total, aprovados, pendentes, rejeitados };
  }, [prestadores]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    const cleanQ = q.replace(/\D/g, "");
    return prestadores.filter((p) => {
      if (statusFilter !== "todos" && p.status_aprovacao !== statusFilter) return false;
      if (!q) return true;
      const matchName = p.nome.toLowerCase().includes(q);
      const matchPhone =
        p.telefone.toLowerCase().includes(q) ||
        (cleanQ.length > 0 && p.telefone.replace(/\D/g, "").includes(cleanQ));
      const matchSlug = (p.ubt_slug || "").toLowerCase().includes(q);
      return matchName || matchPhone || matchSlug;
    });
  }, [prestadores, statusFilter, search]);

  return (
    <div className="max-w-[1260px] mx-auto px-5 py-6 text-zinc-100">
      {/* Header Dark Gamer/Bets */}
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1.5">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-[#00E676]/15 text-[#00E676] border border-[#00E676]/30">
              <Truck className="w-3.5 h-3.5" />
              COLETA SELETIVA
            </span>
            {assocName && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-zinc-900 text-zinc-300 border border-zinc-800">
                {assocName}
              </span>
            )}
            {isReadOnly && (
              <span
                data-testid="prestadores-readonly-badge"
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-zinc-900 text-zinc-400 border border-zinc-700"
              >
                <Eye className="w-3 h-3" />
                Modo Somente Leitura
              </span>
            )}
          </div>
          <h1 className="font-display text-2xl font-extrabold text-zinc-100 m-0">
            Prestadores — Coleta Seletiva
          </h1>
          <p className="text-sm text-zinc-400 mt-1 mb-0">
            Motoristas e coletores de campo que operam rotas e confirmam coletas no aplicativo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void fetchPrestadores()}
            disabled={loading}
            className="h-10 px-3.5 rounded-xl bg-[#121215] border border-zinc-800 hover:border-zinc-700 text-zinc-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Atualizar
          </button>

          <button
            type="button"
            onClick={() => navigate("/admin/coco/frota")}
            className="h-10 px-3.5 rounded-xl bg-[#121215] border border-zinc-800 hover:border-[#00E676]/50 text-zinc-100 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Truck className="w-3.5 h-3.5 text-[#00E676]" />
            Gestão de Frota
          </button>

          {canManage && (
            <button
              type="button"
              data-testid="btn-cadastrar-prestador-coco"
              onClick={() => handleOpenModal()}
              className="h-10 px-4 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] text-xs font-extrabold uppercase tracking-wide inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
              + Cadastrar Prestador
            </button>
          )}
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 mb-6">
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4">
          <div className="text-[11px] uppercase tracking-wider font-bold text-zinc-500">Total de Prestadores</div>
          <div className="font-display text-2xl font-extrabold text-zinc-100 mt-1">{kpis.total}</div>
        </div>
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4">
          <div className="text-[11px] uppercase tracking-wider font-bold text-zinc-500">Aprovados</div>
          <div className="font-display text-2xl font-extrabold text-[#00E676] mt-1">{kpis.aprovados}</div>
        </div>
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4">
          <div className="text-[11px] uppercase tracking-wider font-bold text-zinc-500">Pendentes</div>
          <div className="font-display text-2xl font-extrabold text-amber-400 mt-1">{kpis.pendentes}</div>
        </div>
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4">
          <div className="text-[11px] uppercase tracking-wider font-bold text-zinc-500">Rejeitados</div>
          <div className="font-display text-2xl font-extrabold text-red-400 mt-1">{kpis.rejeitados}</div>
        </div>
      </div>

      {/* Filtros e Busca */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nome, telefone ou ID/Slug UBT..."
            className="w-full h-10 pl-10 pr-4 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-zinc-100 outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: "todos", label: "Todos" },
              { key: "aprovado", label: "Aprovados" },
              { key: "pendente", label: "Pendentes" },
              { key: "rejeitado", label: "Rejeitados" },
            ] as const
          ).map((tab) => {
            const active = statusFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`h-9 px-3.5 rounded-xl text-xs font-bold border cursor-pointer transition-colors ${
                  active
                    ? "bg-[#00E676]/15 border-[#00E676]/50 text-[#00E676]"
                    : "bg-[#09090B] border-zinc-800 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {loadError && (
        <div className="rounded-2xl bg-red-950/40 border border-red-500/40 p-4 mb-5 flex items-center gap-2.5 text-sm text-red-300">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {/* Listagem */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800 overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-zinc-400 flex flex-col items-center gap-2">
            <Loader2 className="w-6 h-6 animate-spin text-[#00E676]" />
            <span className="text-sm">Carregando prestadores de campo...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center text-zinc-400">
            <Users className="w-8 h-8 mx-auto mb-2 text-zinc-600" />
            <div className="text-sm font-semibold text-zinc-300">Nenhum prestador encontrado</div>
            <div className="text-xs text-zinc-500 mt-1">
              Ajuste os filtros ou cadastre um novo motorista/coletor de campo.
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-800 bg-[#09090B]/60 text-[11px] uppercase tracking-wider text-zinc-500">
                  <th className="py-3 px-4 font-bold">Prestador (Campo)</th>
                  <th className="py-3 px-4 font-bold">Telefone / WhatsApp</th>
                  <th className="py-3 px-4 font-bold">Vínculo UBT</th>
                  <th className="py-3 px-4 font-bold">Aprovação</th>
                  <th className="py-3 px-4 font-bold">Status Operacional</th>
                  {canManage && <th className="py-3 px-4 font-bold text-right">Ações</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70 text-sm">
                {filtered.map((item) => {
                  const isBusy =
                    processingId === item.id || togglingId === item.id || deletingId === item.id;
                  return (
                    <tr key={item.id} className="hover:bg-zinc-900/40 transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-zinc-100">{item.nome}</div>
                        <div className="text-[11px] text-emerald-400 font-medium mt-0.5">
                          Prestador (Campo / Frota)
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-zinc-300 font-mono text-xs">
                        <span className="inline-flex items-center gap-1.5">
                          <Phone className="w-3.5 h-3.5 text-zinc-500" />
                          {item.telefone || "—"}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        {item.ubt_slug ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#09090B] border border-zinc-800 text-zinc-200 font-mono">
                            <Hash className="w-3 h-3 text-[#00E676]" />
                            {item.ubt_slug}
                          </span>
                        ) : item.user_id ? (
                          <span className="inline-flex items-center gap-1 text-emerald-400">
                            <Link2 className="w-3.5 h-3.5" /> Vinculado
                          </span>
                        ) : (
                          <span className="text-zinc-500">Sem vínculo UBT</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        {item.status_aprovacao === "aprovado" && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#00E676]/15 text-[#00E676] border border-[#00E676]/30">
                            <CheckCircle2 className="w-3 h-3" /> Aprovado
                          </span>
                        )}
                        {item.status_aprovacao === "pendente" && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                            <Clock className="w-3 h-3" /> Pendente
                          </span>
                        )}
                        {item.status_aprovacao === "rejeitado" && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-red-500/15 text-red-400 border border-red-500/30">
                            <UserX className="w-3 h-3" /> Rejeitado
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        {canManage ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleStatus(item)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                              item.is_ativo
                                ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20"
                                : "bg-zinc-900 border-zinc-700 text-zinc-400 hover:text-zinc-200"
                            }`}
                          >
                            {item.is_ativo ? "Ativo" : "Inativo"}
                          </button>
                        ) : (
                          <span
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                              item.is_ativo
                                ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
                                : "bg-zinc-900 border-zinc-700 text-zinc-400"
                            }`}
                          >
                            {item.is_ativo ? "Ativo" : "Inativo"}
                          </span>
                        )}
                      </td>
                      {canManage && (
                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {item.status_aprovacao === "pendente" && (
                              <>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleAprovar(item)}
                                  title="Aprovar prestador"
                                  className="h-8 px-2.5 rounded-lg bg-[#00E676]/15 border border-[#00E676]/40 text-[#00E676] hover:bg-[#00E676]/25 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <UserCheck className="w-3.5 h-3.5" /> Aprovar
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleRejeitar(item)}
                                  title="Rejeitar prestador"
                                  className="h-8 px-2.5 rounded-lg bg-red-950/40 border border-red-500/40 text-red-400 hover:bg-red-950/70 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <UserX className="w-3.5 h-3.5" /> Rejeitar
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleOpenModal(item)}
                              title="Editar prestador"
                              className="h-8 w-8 rounded-lg bg-[#09090B] border border-zinc-800 hover:border-zinc-600 text-zinc-300 inline-flex items-center justify-center cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDelete(item)}
                              title="Remover prestador"
                              className="h-8 w-8 rounded-lg bg-red-950/30 border border-red-500/40 hover:bg-red-950/60 text-red-400 inline-flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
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

      {/* Modal Cadastro / Edição de Prestador (sempre perfil = 'prestador') */}
      {isModalOpen && canManage && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-[#121215] border border-zinc-800 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-extrabold text-zinc-100 m-0">
                  {editingItem ? "Editar Prestador de Campo" : "Cadastrar Prestador de Campo"}
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5 mb-0">
                  Motorista ou coletor vinculado às rotas de Coleta Seletiva.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-5 space-y-4">
              {formError && (
                <div className="rounded-xl bg-red-950/50 border border-red-500/40 px-3.5 py-2.5 text-xs text-red-300">
                  {formError}
                </div>
              )}

              <div>
                <label className="block text-[11px] uppercase tracking-wider font-bold text-zinc-400 mb-1.5">
                  ID / Slug na Plataforma UBT (opcional)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={ubtSlugInput}
                    onChange={(e) => {
                      setUbtSlugInput(e.target.value);
                      setSlugLookupError(null);
                    }}
                    placeholder="ex.: joao-motorista"
                    className="flex-1 h-10 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] px-3 text-sm text-zinc-100 outline-none font-mono"
                  />
                  <button
                    type="button"
                    disabled={resolvingSlug || !ubtSlugInput.trim()}
                    onClick={() => void resolveSlugAccount(ubtSlugInput)}
                    className="h-10 px-3.5 rounded-xl bg-[#09090B] border border-zinc-700 hover:border-[#00E676] text-xs font-bold text-zinc-200 cursor-pointer disabled:opacity-50"
                  >
                    {resolvingSlug ? "Buscando..." : "Validar"}
                  </button>
                </div>
                {slugLookupError && (
                  <p className="text-[11px] text-red-400 mt-1 mb-0">{slugLookupError}</p>
                )}
                {resolvedAccount && (
                  <p className="text-[11px] text-[#00E676] mt-1 mb-0">
                    Conta UBT vinculada: {resolvedAccount.nome || resolvedAccount.email || resolvedAccount.id}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-[11px] uppercase tracking-wider font-bold text-zinc-400 mb-1.5">
                  Nome Completo *
                </label>
                <input
                  type="text"
                  required
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  placeholder="Nome do motorista ou coletor"
                  className="w-full h-10 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] px-3 text-sm text-zinc-100 outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] uppercase tracking-wider font-bold text-zinc-400 mb-1.5">
                  Telefone / WhatsApp *
                </label>
                <input
                  type="text"
                  required
                  value={telefone}
                  onChange={(e) => setTelefone(formatPhoneRegexMask(e.target.value))}
                  placeholder="(12) 99999-9999"
                  className="w-full h-10 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] px-3 text-sm text-zinc-100 outline-none font-mono"
                />
              </div>

              {!editingItem && (
                <div>
                  <label className="block text-[11px] uppercase tracking-wider font-bold text-zinc-400 mb-1.5">
                    Status Inicial de Aprovação
                  </label>
                  <select
                    value={initialApproval}
                    onChange={(e) => setInitialApproval(e.target.value as "aprovado" | "pendente")}
                    className="w-full h-10 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] px-3 text-sm text-zinc-100 outline-none"
                  >
                    <option value="aprovado">Aprovado imediatamente (Ativo)</option>
                    <option value="pendente">Pendente de aprovação</option>
                  </select>
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-zinc-800">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setIsModalOpen(false)}
                  className="h-10 px-4 rounded-xl bg-[#09090B] border border-zinc-700 text-zinc-300 hover:bg-zinc-800 text-xs font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-10 px-5 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] text-xs font-extrabold uppercase tracking-wide inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {editingItem ? "Salvar Alterações" : "Cadastrar Prestador"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
