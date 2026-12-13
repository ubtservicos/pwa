import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import {
  getEstablishmentRoleLabel,
  type AssociationRole,
} from "@/lib/accessControl";

export interface EstablishmentCollaboratorRow {
  membership_id: string;
  estabelecimento_id: string;
  user_id: string;
  role: AssociationRole;
  ativo: boolean;
  nome: string;
  email: string;
  telefone: string;
  cpf: string;
  created_at: string;
  updated_at?: string;
}

interface SearchCandidate {
  id: string;
  nome: string;
  email: string;
  cpf_masked: string | null;
  already_in_this_establishment: boolean;
  current_role: AssociationRole | null;
}

export interface EstablishmentCollaboratorsTabProps {
  estabelecimentoId: string;
  estabelecimentoNome: string;
  categoriaPrincipal?: string | null;
  isSuperAdmin: boolean;
  myEstablishmentRole: AssociationRole | null;
  currentUserId: string | null;
}

function roleBadgeStyle(role: AssociationRole): string {
  if (role === "gestao") {
    return "bg-[#00E676]/15 text-[#00E676] border-[#00E676]/35";
  }
  if (role === "gerencia") {
    return "bg-sky-500/15 text-sky-300 border-sky-500/35";
  }
  if (role === "prestador") {
    return "bg-amber-500/15 text-amber-300 border-amber-500/35";
  }
  return "bg-zinc-800 text-zinc-200 border-zinc-700";
}

function formatDatePtBr(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("pt-BR");
}

export function resolveEstablishmentCollaboratorPermissions(
  isSuperAdmin: boolean,
  myRole: AssociationRole | null,
) {
  const assignableRoles: AssociationRole[] = isSuperAdmin
    ? ["gestao", "gerencia", "colaborador", "prestador"]
    : myRole === "gestao"
      ? ["gerencia", "colaborador", "prestador"]
      : myRole === "gerencia"
        ? ["colaborador", "prestador"]
        : [];

  const canAdd = assignableRoles.length > 0;

  const canManageTarget = (targetRole: AssociationRole): boolean => {
    if (isSuperAdmin) return true;
    if (myRole === "gestao") {
      return targetRole === "gerencia" || targetRole === "colaborador" || targetRole === "prestador";
    }
    if (myRole === "gerencia") {
      return targetRole === "colaborador" || targetRole === "prestador";
    }
    return false;
  };

  return {
    assignableRoles,
    canAdd,
    canManageTarget,
    isReadOnly: !canAdd,
  };
}

export function EstablishmentCollaboratorsTab({
  estabelecimentoId,
  estabelecimentoNome,
  categoriaPrincipal,
  isSuperAdmin,
  myEstablishmentRole,
  currentUserId,
}: EstablishmentCollaboratorsTabProps) {
  const roleLabelFor = useCallback(
    (r: AssociationRole) => getEstablishmentRoleLabel(r, categoriaPrincipal),
    [categoriaPrincipal],
  );
  const perms = useMemo(
    () => resolveEstablishmentCollaboratorPermissions(isSuperAdmin, myEstablishmentRole),
    [isSuperAdmin, myEstablishmentRole],
  );

  const [collaborators, setCollaborators] = useState<EstablishmentCollaboratorRow[]>([]);
  const [driverLinks, setDriverLinks] = useState<
    Array<{
      vinculo_id: string;
      entregador_user_id: string;
      status: "pending" | "approved" | "rejected" | "revoked";
      is_online_shift: boolean;
      entregador_nome: string;
      entregador_telefone?: string;
    }>
  >([]);
  const [reviewingLinkId, setReviewingLinkId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [roleFilter, setRoleFilter] = useState<"todos" | AssociationRole>("todos");
  const [busyId, setBusyId] = useState<string | null>(null);

  // Modal Adicionar Colaborador
  const [showAddModal, setShowAddModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [candidates, setCandidates] = useState<SearchCandidate[]>([]);
  const [selectedCandidate, setSelectedCandidate] = useState<SearchCandidate | null>(null);
  const [manualEmail, setManualEmail] = useState("");
  const [newRole, setNewRole] = useState<AssociationRole>(
    perms.assignableRoles[perms.assignableRoles.length - 1] || "colaborador",
  );
  const [savingAdd, setSavingAdd] = useState(false);

  // Modal Remover Colaborador (zero window.confirm)
  const [removeTarget, setRemoveTarget] = useState<EstablishmentCollaboratorRow | null>(null);
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    if (perms.assignableRoles.length > 0 && !perms.assignableRoles.includes(newRole)) {
      setNewRole(perms.assignableRoles[perms.assignableRoles.length - 1]);
    }
  }, [perms.assignableRoles, newRole]);

  const isDeliveryCategory = ["pizzas", "pizza", "pizzaria", "adegas", "adega"].includes(
    String(categoriaPrincipal || "").trim().toLowerCase(),
  );
  const canReviewDriverLinks =
    isSuperAdmin ||
    myEstablishmentRole === "gestao" ||
    myEstablishmentRole === "gerencia" ||
    myEstablishmentRole === "colaborador";

  const fetchCollaborators = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await (supabase as any).rpc(
        "admin_list_establishment_collaborators",
        { p_estabelecimento_id: estabelecimentoId },
      );
      if (error) throw error;
      setCollaborators(Array.isArray(data) ? data : []);

      if (isDeliveryCategory && canReviewDriverLinks) {
        try {
          const { data: links } = await (supabase as any).rpc(
            "establishment_list_entregador_vinculos",
            { p_estabelecimento_id: estabelecimentoId },
          );
          if (Array.isArray(links)) setDriverLinks(links);
        } catch {
          // fallback silencioso
        }
      }
    } catch (err: any) {
      console.error("[EstablishmentCollaboratorsTab] Erro ao listar colaboradores:", err);
      toast.error(err?.message || "Não foi possível carregar os colaboradores.");
      setCollaborators([]);
    } finally {
      setLoading(false);
    }
  }, [estabelecimentoId, isDeliveryCategory, canReviewDriverLinks]);

  const handleReviewDriverLink = async (
    vinculoId: string,
    status: "approved" | "rejected" | "revoked",
  ) => {
    setReviewingLinkId(vinculoId);
    try {
      const { error } = await (supabase as any).rpc("establishment_review_entregador_link", {
        p_vinculo_id: vinculoId,
        p_status: status,
      });
      if (error) throw error;
      setDriverLinks((prev) =>
        status === "approved"
          ? prev.map((v) => (v.vinculo_id === vinculoId ? { ...v, status: "approved" } : v))
          : prev.filter((v) => v.vinculo_id !== vinculoId),
      );
      toast.success(
        status === "approved"
          ? "Entregador aprovado!"
          : status === "rejected"
            ? "Solicitação recusada."
            : "Vínculo do entregador revogado.",
      );
    } catch (err: any) {
      toast.error(err?.message || "Erro ao atualizar vínculo do entregador.");
    } finally {
      setReviewingLinkId(null);
    }
  };

  useEffect(() => {
    void fetchCollaborators();
  }, [fetchCollaborators]);

  const filteredCollaborators = useMemo(() => {
    if (roleFilter === "todos") return collaborators;
    return collaborators.filter((c) => c.role === roleFilter);
  }, [collaborators, roleFilter]);

  const handleSearchUsers = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const q = searchQuery.trim();
    if (q.length < 2) {
      toast.error("Digite pelo menos 2 caracteres (nome, e-mail ou CPF).");
      return;
    }
    setSearching(true);
    try {
      const { data, error } = await (supabase as any).rpc(
        "admin_search_users_for_establishment",
        {
          p_query: q,
          p_estabelecimento_id: estabelecimentoId,
        },
      );
      if (error) throw error;
      setCandidates(Array.isArray(data) ? data : []);
    } catch (err: any) {
      toast.error(err?.message || "Erro ao buscar usuários.");
    } finally {
      setSearching(false);
    }
  };

  const handleAddCollaborator = async () => {
    const identifier = selectedCandidate?.id || manualEmail.trim();
    if (!identifier) {
      toast.error("Selecione um usuário encontrado ou informe o e-mail cadastrado.");
      return;
    }
    if (!perms.assignableRoles.includes(newRole)) {
      toast.error("Você não tem permissão para atribuir este cargo.");
      return;
    }

    setSavingAdd(true);
    try {
      const { error } = await (supabase as any).rpc("admin_upsert_establishment_membership", {
        p_estabelecimento_id: estabelecimentoId,
        p_email_or_user_id: identifier,
        p_role: newRole,
        p_ativo: true,
      });
      if (error) throw error;
      toast.success(
        `${selectedCandidate?.nome || identifier} vinculado(a) como ${roleLabelFor(newRole)}!`,
      );
      setShowAddModal(false);
      setSelectedCandidate(null);
      setManualEmail("");
      setSearchQuery("");
      setCandidates([]);
      await fetchCollaborators();
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível vincular o colaborador.");
    } finally {
      setSavingAdd(false);
    }
  };

  const handleChangeRole = async (
    row: EstablishmentCollaboratorRow,
    nextRole: AssociationRole,
  ) => {
    if (!perms.canManageTarget(row.role) || !perms.assignableRoles.includes(nextRole)) {
      toast.error("Permissão insuficiente para alterar este cargo.");
      return;
    }
    setBusyId(row.membership_id);
    try {
      const { error } = await (supabase as any).rpc("admin_upsert_establishment_membership", {
        p_estabelecimento_id: estabelecimentoId,
        p_email_or_user_id: row.user_id,
        p_role: nextRole,
        p_ativo: true,
      });
      if (error) throw error;
      setCollaborators((prev) =>
        prev.map((c) => (c.membership_id === row.membership_id ? { ...c, role: nextRole } : c)),
      );
      toast.success(`Cargo de ${row.nome} atualizado para ${roleLabelFor(nextRole)}.`);
    } catch (err: any) {
      toast.error(err?.message || "Erro ao alterar cargo do colaborador.");
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmRemove = async () => {
    if (!removeTarget) return;
    setRemoving(true);
    try {
      const { error } = await (supabase as any).rpc("admin_remove_establishment_membership", {
        p_membership_id: removeTarget.membership_id,
      });
      if (error) throw error;
      setCollaborators((prev) =>
        prev.filter((c) => c.membership_id !== removeTarget.membership_id),
      );
      toast.success(`${removeTarget.nome} removido(a) do estabelecimento.`);
      setRemoveTarget(null);
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível remover o colaborador.");
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div data-testid="estab-tab-colaboradores-panel" className="space-y-5">
      {/* Barra superior */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-2xl bg-[#121215] border border-zinc-800/90 p-4">
        <div className="flex items-center gap-2.5 flex-wrap">
          {(["todos", "gestao", "gerencia", "colaborador", "prestador"] as const).map((r) => {
            const active = roleFilter === r;
            const count =
              r === "todos"
                ? collaborators.length
                : collaborators.filter((c) => c.role === r).length;
            return (
              <button
                key={r}
                type="button"
                data-testid={`estab-collab-filter-${r}`}
                onClick={() => setRoleFilter(r)}
                className={`h-8 px-3 rounded-full text-xs font-semibold border cursor-pointer transition-colors ${
                  active
                    ? "bg-[#00E676]/15 border-[#00E676]/50 text-[#00E676]"
                    : "bg-[#09090B] border-zinc-800 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {r === "todos" ? "Todos" : roleLabelFor(r)} ({count})
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchCollaborators()}
            className="h-9 px-3 rounded-xl bg-[#09090B] hover:bg-zinc-900 border border-zinc-800 text-zinc-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Atualizar</span>
          </button>

          {perms.canAdd && (
            <button
              type="button"
              data-testid="estab-btn-add-collaborator"
              onClick={() => setShowAddModal(true)}
              className="h-9 px-3.5 rounded-xl bg-[#00E676] hover:bg-[#00d46c] text-[#09090B] font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Adicionar à Equipe</span>
            </button>
          )}
        </div>
      </div>

      {/* Aviso de hierarquia */}
      {perms.isReadOnly && (
        <div
          data-testid="estab-collab-readonly-banner"
          className="rounded-xl bg-zinc-900/80 border border-zinc-800 px-4 py-3 text-xs text-zinc-400 flex items-center gap-2"
        >
          <Shield className="w-4 h-4 text-zinc-500 shrink-0" />
          <span>
            Visualização somente leitura — apenas <strong className="text-zinc-200">Gestão</strong> e{" "}
            <strong className="text-zinc-200">Gerência</strong> podem gerenciar a equipe de{" "}
            {estabelecimentoNome}.
          </span>
        </div>
      )}

      {/* Tabela da Equipe */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800/90 overflow-hidden">
        {loading ? (
          <div className="p-10 flex items-center justify-center gap-2 text-sm text-zinc-400">
            <Loader2 className="w-4 h-4 animate-spin text-[#00E676]" />
            <span>Carregando equipe...</span>
          </div>
        ) : filteredCollaborators.length === 0 ? (
          <div className="p-10 text-center space-y-1.5">
            <Users className="w-7 h-7 text-zinc-600 mx-auto" />
            <p className="text-sm font-semibold text-zinc-200">Nenhum membro encontrado.</p>
            <p className="text-xs text-zinc-500">
              {perms.canAdd
                ? "Use o botão 'Adicionar à Equipe' para vincular membros à equipe."
                : "Nenhum membro cadastrado para este filtro."}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto no-scrollbar">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-800 bg-[#09090B]/70 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                  <th className="py-3 px-4">Membro</th>
                  <th className="py-3 px-4">Contato</th>
                  <th className="py-3 px-4">Cargo / Hierarquia</th>
                  <th className="py-3 px-4">Desde</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70 text-sm">
                {filteredCollaborators.map((row) => {
                  const canManageRow =
                    perms.canManageTarget(row.role) &&
                    !(row.user_id === currentUserId && !isSuperAdmin);

                  return (
                    <tr
                      key={row.membership_id}
                      data-testid={`estab-collab-row-${row.user_id}`}
                      className="hover:bg-zinc-900/40 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="font-semibold text-white">{row.nome}</div>
                        {row.cpf && (
                          <div className="text-[11px] font-mono text-zinc-500">{row.cpf}</div>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        <div className="text-xs text-zinc-200">{row.email || "—"}</div>
                        {row.telefone && (
                          <div className="text-[11px] text-zinc-500">{row.telefone}</div>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        {canManageRow ? (
                          <select
                            aria-label={`Cargo de ${row.nome}`}
                            data-testid={`estab-collab-role-select-${row.user_id}`}
                            value={row.role}
                            disabled={busyId === row.membership_id}
                            onChange={(e) =>
                              void handleChangeRole(row, e.target.value as AssociationRole)
                            }
                            className={`text-xs font-bold px-2.5 py-1 rounded-full border outline-none cursor-pointer bg-[#09090B] ${roleBadgeStyle(row.role)}`}
                          >
                            {perms.assignableRoles.map((r) => (
                              <option key={r} value={r}>
                                {roleLabelFor(r)}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span
                            data-testid={`estab-collab-role-badge-${row.user_id}`}
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border ${roleBadgeStyle(row.role)}`}
                          >
                            {roleLabelFor(row.role)}
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-xs text-zinc-400">
                        {formatDatePtBr(row.created_at)}
                      </td>

                      <td className="py-3 px-4 text-right">
                        {canManageRow ? (
                          <button
                            type="button"
                            data-testid={`estab-collab-remove-${row.user_id}`}
                            onClick={() => setRemoveTarget(row)}
                            aria-label={`Remover ${row.nome}`}
                            title="Remover colaborador"
                            className="w-8 h-8 rounded-full bg-[#09090B] hover:bg-rose-500/15 border border-zinc-800 hover:border-rose-500/50 text-zinc-400 hover:text-rose-400 inline-flex items-center justify-center cursor-pointer transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <span className="text-[11px] text-zinc-600">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Seção dedicada na aba Equipe: Solicitações & Entregadores Vinculados (Pizzas/Adegas) */}
      {isDeliveryCategory && canReviewDriverLinks && driverLinks.length > 0 && (
        <div
          data-testid="estab-equipe-driver-links-section"
          className="rounded-2xl bg-[#121215] border border-zinc-800/90 p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-white m-0">
              Entregadores Vinculados &amp; Solicitações ({driverLinks.length})
            </h3>
            <span className="text-[11px] font-mono text-[#00E676]">
              {driverLinks.filter((d) => d.status === "approved" && d.is_online_shift).length} online agora
            </span>
          </div>
          <div className="space-y-2">
            {driverLinks.map((d) => {
              const busyLink = reviewingLinkId === d.vinculo_id;
              return (
                <div
                  key={d.vinculo_id}
                  className="rounded-xl bg-[#09090B] border border-zinc-800 px-3.5 py-2.5 flex items-center justify-between gap-2 flex-wrap"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-white">{d.entregador_nome}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          d.status === "pending"
                            ? "bg-amber-500/15 text-amber-300 border-amber-500/35"
                            : d.is_online_shift
                              ? "bg-[#00E676]/15 text-[#00E676] border-[#00E676]/35"
                              : "bg-zinc-800 text-zinc-300 border-zinc-700"
                        }`}
                      >
                        {d.status === "pending"
                          ? "Pendente"
                          : d.is_online_shift
                            ? "Aprovado · Online"
                            : "Aprovado · Offline"}
                      </span>
                    </div>
                    {d.entregador_telefone && (
                      <div className="text-[11px] text-zinc-500">{d.entregador_telefone}</div>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {d.status === "pending" ? (
                      <>
                        <button
                          type="button"
                          disabled={busyLink}
                          onClick={() => void handleReviewDriverLink(d.vinculo_id, "approved")}
                          className="h-8 px-2.5 rounded-lg bg-[#00E676] text-[#09090B] border-0 text-[11px] font-extrabold cursor-pointer"
                        >
                          Aprovar
                        </button>
                        <button
                          type="button"
                          disabled={busyLink}
                          onClick={() => void handleReviewDriverLink(d.vinculo_id, "rejected")}
                          className="h-8 px-2.5 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-300 text-[11px] font-bold cursor-pointer"
                        >
                          Recusar
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={busyLink}
                        onClick={() => void handleReviewDriverLink(d.vinculo_id, "revoked")}
                        className="h-8 px-2.5 rounded-lg bg-rose-500/10 border border-rose-500/35 text-rose-300 text-[11px] font-bold cursor-pointer"
                      >
                        Revogar
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Modal: Adicionar Colaborador */}
      {showAddModal && perms.canAdd && (
        <div
          data-testid="estab-modal-add-collaborator"
          className="fixed inset-0 z-[2000] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg max-h-[90dvh] flex flex-col rounded-2xl bg-[#121215] border border-zinc-800 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-[#00E676]/15 border border-[#00E676]/30 flex items-center justify-center text-[#00E676]">
                  <Plus className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-display font-bold text-sm text-white">
                    Vincular à Equipe
                  </h3>
                  <p className="text-[11px] text-zinc-400">{estabelecimentoNome}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                aria-label="Fechar"
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white bg-transparent border-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Busca na base */}
              <form onSubmit={handleSearchUsers} className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    data-testid="estab-collab-search-input"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar usuário por nome, e-mail ou CPF..."
                    className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={searching}
                  className="h-10 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-semibold text-white cursor-pointer"
                >
                  {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Buscar"}
                </button>
              </form>

              {candidates.length > 0 && (
                <div className="max-h-40 overflow-y-auto rounded-xl border border-zinc-800 divide-y divide-zinc-800/80 bg-[#09090B]">
                  {candidates.map((cand) => {
                    const selected = selectedCandidate?.id === cand.id;
                    return (
                      <button
                        key={cand.id}
                        type="button"
                        onClick={() => {
                          setSelectedCandidate(cand);
                          setManualEmail(cand.email);
                        }}
                        className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-2 cursor-pointer border-0 transition-colors ${
                          selected
                            ? "bg-[#00E676]/12 text-white"
                            : "bg-transparent hover:bg-zinc-900 text-zinc-300"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold truncate">{cand.nome}</div>
                          <div className="text-[11px] text-zinc-400 truncate">
                            {cand.email} {cand.cpf_masked ? `• ${cand.cpf_masked}` : ""}
                          </div>
                        </div>
                        {cand.current_role && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300 shrink-0">
                            Atual: {roleLabelFor(cand.current_role)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Ou e-mail direto */}
              <div className="space-y-1">
                <label className="text-[11px] font-bold uppercase text-zinc-400">
                  E-mail do Usuário Cadastrado
                </label>
                <input
                  type="email"
                  data-testid="estab-collab-email-input"
                  value={manualEmail}
                  onChange={(e) => {
                    setManualEmail(e.target.value);
                    if (selectedCandidate && selectedCandidate.email !== e.target.value) {
                      setSelectedCandidate(null);
                    }
                  }}
                  placeholder="colaborador@exemplo.com"
                  className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none"
                />
              </div>

              {/* Cargo permitido pela hierarquia */}
              <div className="space-y-1">
                <label className="text-[11px] font-bold uppercase text-zinc-400">
                  Cargo na Equipe
                </label>
                <select
                  aria-label="Cargo do novo colaborador"
                  data-testid="estab-collab-new-role-select"
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as AssociationRole)}
                  className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs font-semibold text-white outline-none"
                >
                  {perms.assignableRoles.map((r) => (
                    <option key={r} value={r}>
                      {roleLabelFor(r)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-zinc-800">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="h-9 px-4 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-semibold text-zinc-300 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  data-testid="estab-collab-confirm-add"
                  disabled={savingAdd}
                  onClick={() => void handleAddCollaborator()}
                  className="h-9 px-4 rounded-xl bg-[#00E676] hover:bg-[#00d46c] text-[#09090B] font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {savingAdd && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Confirmar Vínculo</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Remover Colaborador (zero window.confirm) */}
      {removeTarget && (
        <div
          data-testid="estab-modal-remove-collaborator"
          className="fixed inset-0 z-[2000] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden rounded-2xl bg-[#121215] border border-rose-500/40 p-6 space-y-4 overflow-y-auto no-scrollbar">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/35 flex items-center justify-center text-rose-400">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display font-bold text-base text-white">Remover da Equipe</h3>
                <p className="text-xs text-zinc-400">
                  O usuário perderá acesso a este estabelecimento.
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-zinc-300">
              Remover <strong className="text-white">{removeTarget.nome}</strong> (
              {roleLabelFor(removeTarget.role)}) da equipe de{" "}
              <strong className="text-white">{estabelecimentoNome}</strong>?
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRemoveTarget(null)}
                disabled={removing}
                className="h-9 px-4 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-semibold text-zinc-300 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="estab-collab-confirm-remove"
                onClick={() => void handleConfirmRemove()}
                disabled={removing}
                className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {removing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Remover</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
