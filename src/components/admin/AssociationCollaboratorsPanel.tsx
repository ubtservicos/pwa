import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  Eye,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import {
  ASSOCIATION_CATEGORY_LABELS,
  ASSOCIATION_ROLE_LABELS,
  type AccessContextData,
  type AssociationCategory,
  type AssociationRole,
} from "@/lib/accessControl";
import { useAssociationPermissions } from "@/hooks/useAssociationPermissions";
import { ProviderKycDossierView } from "@/components/kyc/ProviderKycDossierView";
import type { KycCategoryKey } from "@/components/kyc/ProviderKycWizardModal";

export interface CollaboratorRow {
  membership_id: string;
  user_id: string;
  nome: string;
  email: string;
  cpf: string | null;
  telefone: string;
  role: AssociationRole;
  associacao_id?: string | null;
  associacao_nome?: string | null;
  kyc_status?: string | null;
  created_at: string;
}

export interface UnlinkRequestRow {
  id: string;
  user_id: string;
  user_nome: string;
  user_email: string;
  current_role: AssociationRole;
  target_associacao_id: string | null;
  target_associacao_nome: string;
  reason: string | null;
  status: "pendente" | "aprovado" | "rejeitado" | string;
  created_at: string;
}

export interface AssociationSummaryOption {
  id: string;
  nome: string;
  categoria: AssociationCategory;
  slug?: string | null;
}

interface SearchUserResult {
  id: string;
  nome: string;
  email: string;
  cpf_masked: string | null;
  is_cnpj: boolean;
  already_in_this_association: boolean;
  same_niche_membership_id: string | null;
  same_niche_association_id: string | null;
  same_niche_association_nome: string | null;
  same_niche_role: AssociationRole | null;
}

interface NicheConflictState {
  current_membership_id: string;
  current_associacao_id: string;
  current_associacao_nome: string;
  target_associacao_id: string;
  target_associacao_nome: string;
  categoria: string;
  message: string;
}

export interface AssociationCollaboratorsPanelProps {
  categoria: AssociationCategory;
  title: string;
  subtitle?: string;
  embedded?: boolean;
  headerActions?: React.ReactNode;
  accessContextOverride?: AccessContextData | null;
}

function formatDatePtBr(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("pt-BR");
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

function kycStatusMeta(raw?: string | null): { label: string; className: string } | null {
  const norm = String(raw || "").trim().toLowerCase();
  if (!norm) return null;
  if (norm === "approved" || norm === "aprovado") {
    return {
      label: "KYC Aprovado",
      className: "bg-[#00E676]/12 text-[#00E676] border-[#00E676]/30",
    };
  }
  if (norm === "pending" || norm === "pendente" || norm === "em_analise") {
    return {
      label: "KYC Pendente",
      className: "bg-amber-500/12 text-amber-300 border-amber-500/30",
    };
  }
  if (norm === "rejected" || norm === "rejeitado") {
    return {
      label: "KYC Rejeitado",
      className: "bg-rose-500/12 text-rose-300 border-rose-500/30",
    };
  }
  return {
    label: `KYC: ${raw}`,
    className: "bg-zinc-800 text-zinc-300 border-zinc-700",
  };
}

export function AssociationCollaboratorsPanel({
  categoria,
  title,
  subtitle,
  embedded = false,
  headerActions,
  accessContextOverride,
}: AssociationCollaboratorsPanelProps) {
  const perms = useAssociationPermissions(categoria, accessContextOverride);

  const [selectedAssocId, setSelectedAssocId] = useState<string>(
    perms.scopedAssociationId || "",
  );
  const [activeAssoc, setActiveAssoc] = useState<AssociationSummaryOption | null>(null);
  const [options, setOptions] = useState<AssociationSummaryOption[]>([]);
  const [collaborators, setCollaborators] = useState<CollaboratorRow[]>([]);
  const [unlinkRequests, setUnlinkRequests] = useState<UnlinkRequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [viewingDossierRow, setViewingDossierRow] = useState<CollaboratorRow | null>(null);
  const supportsKycDossier = categoria !== "coleta_seletiva";
  const [roleFilter, setRoleFilter] = useState<"todos" | AssociationRole>("todos");

  // Estado do painel "Adicionar Colaborador"
  const [showAddBox, setShowAddBox] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchUserResult[]>([]);
  const [selectedCandidate, setSelectedCandidate] = useState<SearchUserResult | null>(null);
  const [newRole, setNewRole] = useState<AssociationRole>("colaborador");
  const [savingAdd, setSavingAdd] = useState(false);
  const [conflict, setConflict] = useState<NicheConflictState | null>(null);
  const [requestingUnlink, setRequestingUnlink] = useState(false);

  // Sincroniza associação fixa para membros de associação
  useEffect(() => {
    if (perms.scopedAssociationId) {
      setSelectedAssocId(perms.scopedAssociationId);
    }
  }, [perms.scopedAssociationId]);

  // Ajusta papel padrão de adição conforme hierarquia do usuário
  useEffect(() => {
    if (perms.assignableRoles.length > 0 && !perms.assignableRoles.includes(newRole)) {
      setNewRole(perms.assignableRoles[perms.assignableRoles.length - 1]);
    }
  }, [perms.assignableRoles, newRole]);

  const fetchCollaborators = useCallback(
    async (assocOverride?: string | null) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const rawTarget =
          perms.scopedAssociationId ||
          (assocOverride !== undefined ? assocOverride : selectedAssocId) ||
          null;
        const targetId = rawTarget && String(rawTarget).trim() !== "" ? rawTarget : null;
        const { data, error } = await (supabase as any).rpc(
          "admin_list_association_collaborators",
          {
            p_categoria: categoria,
            p_associacao_id: targetId,
          },
        );
        if (error) throw error;

        const assoc = data?.associacao || null;
        const opts: AssociationSummaryOption[] = Array.isArray(data?.associations_options)
          ? data.associations_options
          : [];
        const collabs: CollaboratorRow[] = Array.isArray(data?.collaborators)
          ? data.collaborators
          : [];
        const unlinks: UnlinkRequestRow[] = Array.isArray(data?.unlink_requests)
          ? data.unlink_requests
          : [];

        setActiveAssoc(assoc);
        setOptions(opts);
        setCollaborators(collabs);
        setUnlinkRequests(unlinks);

        if (assoc?.id && !selectedAssocId && assocOverride === undefined) {
          setSelectedAssocId(assoc.id);
        }
      } catch (err: any) {
        setErrorMsg(err?.message || "Não foi possível carregar os colaboradores da associação.");
      } finally {
        setLoading(false);
      }
    },
    [categoria, perms.scopedAssociationId, selectedAssocId],
  );

  useEffect(() => {
    if (!perms.loading) {
      void fetchCollaborators();
    }
  }, [perms.loading, fetchCollaborators]);

  const targetAssocForAdd = activeAssoc || (options.length > 0 ? options[0] : null);

  const handleSearchUsers = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!targetAssocForAdd?.id) return;
    if (searchQuery.trim().length < 2) {
      toast.error("Digite pelo menos 2 caracteres (nome, e-mail ou CPF) para buscar.");
      return;
    }
    setSearching(true);
    setConflict(null);
    try {
      const { data, error } = await (supabase as any).rpc(
        "admin_search_users_for_association",
        {
          p_query: searchQuery.trim(),
          p_associacao_id: targetAssocForAdd.id,
        },
      );
      if (error) throw error;
      setSearchResults(Array.isArray(data) ? data : []);
    } catch (err: any) {
      toast.error(err?.message || "Erro ao buscar usuários.");
    } finally {
      setSearching(false);
    }
  };

  const handleAddCollaborator = async () => {
    if (!targetAssocForAdd?.id || !selectedCandidate) return;
    setSavingAdd(true);
    setConflict(null);
    try {
      const { data, error } = await (supabase as any).rpc(
        "admin_upsert_association_membership",
        {
          p_user_id: selectedCandidate.id,
          p_associacao_id: targetAssocForAdd.id,
          p_role: newRole,
        },
      );
      if (error) throw error;

      if (data && data.ok === false && data.error_code === "NICHE_CONFLICT") {
        setConflict({
          current_membership_id: String(data.current_membership_id),
          current_associacao_id: String(data.current_associacao_id),
          current_associacao_nome: String(data.current_associacao_nome || "outra associação"),
          target_associacao_id: String(data.target_associacao_id || targetAssocForAdd.id),
          target_associacao_nome: String(data.target_associacao_nome || targetAssocForAdd.nome),
          categoria: String(data.categoria || categoria),
          message: String(data.message),
        });
        return;
      }

      toast.success(
        `${selectedCandidate.nome} vinculado(a) como ${ASSOCIATION_ROLE_LABELS[newRole]}!`,
      );
      setSelectedCandidate(null);
      setSearchQuery("");
      setSearchResults([]);
      setShowAddBox(false);
      await fetchCollaborators(selectedAssocId || null);
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível vincular o colaborador.");
    } finally {
      setSavingAdd(false);
    }
  };

  const handleRequestUnlink = async () => {
    if (!conflict) return;
    setRequestingUnlink(true);
    try {
      const { data, error } = await (supabase as any).rpc("request_association_unlink", {
        p_current_membership_id: conflict.current_membership_id,
        p_target_associacao_id: conflict.target_associacao_id,
        p_reason: `Solicitação de desvinculação para migrar à associação ${conflict.target_associacao_nome} (${conflict.categoria})`,
      });
      if (error) throw error;

      toast.success(
        data?.already_pending
          ? `Já existe um pedido pendente de desvinculação de ${conflict.current_associacao_nome}.`
          : `Pedido de desvinculação de ${conflict.current_associacao_nome} enviado com sucesso!`,
      );
      setConflict(null);
      await fetchCollaborators(selectedAssocId || null);
    } catch (err: any) {
      toast.error(err?.message || "Erro ao solicitar desvinculação.");
    } finally {
      setRequestingUnlink(false);
    }
  };

  const handleRoleChange = async (row: CollaboratorRow, nextRole: AssociationRole) => {
    const rowAssocId = row.associacao_id ?? activeAssoc?.id ?? null;
    if (!rowAssocId || nextRole === row.role) return;
    setBusyId(row.membership_id);
    try {
      const { error } = await (supabase as any).rpc("admin_upsert_association_membership", {
        p_user_id: row.user_id,
        p_associacao_id: rowAssocId,
        p_role: nextRole,
      });
      if (error) throw error;
      toast.success(`Papel de ${row.nome} atualizado para ${ASSOCIATION_ROLE_LABELS[nextRole]}.`);
      await fetchCollaborators(selectedAssocId || null);
    } catch (err: any) {
      toast.error(err?.message || "Erro ao atualizar papel do colaborador.");
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (row: CollaboratorRow) => {
    setBusyId(row.membership_id);
    try {
      const { error } = await (supabase as any).rpc("admin_remove_association_membership", {
        p_membership_id: row.membership_id,
      });
      if (error) throw error;
      toast.success(`Vínculo de ${row.nome} removido.`);
      await fetchCollaborators(selectedAssocId || null);
    } catch (err: any) {
      toast.error(err?.message || "Erro ao remover colaborador.");
    } finally {
      setBusyId(null);
    }
  };

  const handleResolveUnlink = async (req: UnlinkRequestRow, approve: boolean) => {
    setBusyId(req.id);
    try {
      const { error } = await (supabase as any).rpc("admin_resolve_association_unlink", {
        p_request_id: req.id,
        p_approve: approve,
      });
      if (error) throw error;
      toast.success(
        approve
          ? `Desvinculação de ${req.user_nome} aprovada com sucesso!`
          : `Pedido de desvinculação de ${req.user_nome} rejeitado.`,
      );
      await fetchCollaborators(selectedAssocId || null);
    } catch (err: any) {
      toast.error(err?.message || "Erro ao resolver pedido de desvinculação.");
    } finally {
      setBusyId(null);
    }
  };

  const pendingUnlinks = useMemo(
    () => unlinkRequests.filter((r) => r.status === "pendente"),
    [unlinkRequests],
  );

  const canSwitchAssociations = !perms.scopedAssociationId && options.length > 0;
  const currentUserId = perms.context?.user_id || "";

  return (
    <div
      data-testid={`association-collaborators-panel-${categoria}`}
      className={embedded ? "space-y-5" : "p-5 md:p-6 max-w-6xl mx-auto space-y-6 text-zinc-100"}
    >
      {/* Cabeçalho */}
      <div className="rounded-3xl bg-[#121215] border border-zinc-800 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#00E676]/15 border border-[#00E676]/30 text-[11px] font-mono uppercase tracking-wider text-[#00E676] font-bold">
              <Users className="w-3.5 h-3.5" />
              {ASSOCIATION_CATEGORY_LABELS[categoria]}
            </span>
            {perms.isReadOnlyCollaborator && (
              <span
                data-testid="collaborators-readonly-badge"
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-zinc-800 border border-zinc-700 text-[11px] font-mono text-zinc-300"
              >
                <Eye className="w-3 h-3" />
                Modo Somente Leitura
              </span>
            )}
          </div>
          <h1 className="font-display text-xl md:text-2xl font-extrabold text-white m-0">
            {title}
          </h1>
          <p className="text-xs text-zinc-400 m-0">
            {subtitle ||
              "Gestão unificada de papéis da associação (Gestão, Gerência, Colaborador e Prestador) e fila de pedidos de desvinculação."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {headerActions}
          {canSwitchAssociations && (
            <select
              aria-label="Selecionar Associação"
              data-testid="assoc-selector-dropdown"
              value={activeAssoc?.id || selectedAssocId}
              onChange={(e) => {
                const nextId = e.target.value;
                setSelectedAssocId(nextId);
                void fetchCollaborators(nextId || null);
              }}
              className="h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 focus:border-[#00E676] text-xs font-semibold text-zinc-100 outline-none"
            >
              <option value="">Todas (incl. sem associação)</option>
              {options.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.nome}
                </option>
              ))}
            </select>
          )}

          {!canSwitchAssociations && activeAssoc && (
            <div
              data-testid="scoped-association-pill"
              className="h-10 px-3.5 rounded-xl bg-[#09090B] border border-zinc-800 inline-flex items-center gap-2 text-xs font-semibold text-zinc-200"
            >
              <Building2 className="w-4 h-4 text-[#00E676]" />
              <span>{activeAssoc.nome}</span>
            </div>
          )}

          <button
            type="button"
            onClick={() => void fetchCollaborators(selectedAssocId || null)}
            disabled={loading}
            aria-label="Atualizar lista"
            className="h-10 px-3 rounded-xl bg-[#09090B] hover:bg-zinc-900 border border-zinc-800 text-zinc-300 inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Atualizar</span>
          </button>

          {perms.canManageCollaborators && targetAssocForAdd && (
            <button
              type="button"
              data-testid="add-collaborator-toggle-btn"
              onClick={() => {
                setShowAddBox((v) => !v);
                setConflict(null);
              }}
              className="h-10 px-4 rounded-xl bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-extrabold text-xs uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer border-0"
            >
              <Plus className="w-4 h-4" />
              <span>Adicionar Colaborador</span>
            </button>
          )}
        </div>
      </div>

      {/* Formulário de adição de colaborador */}
      {showAddBox && perms.canManageCollaborators && targetAssocForAdd && (
        <div
          data-testid="add-collaborator-box"
          className="rounded-3xl bg-[#121215] border border-[#00E676]/35 p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-[#00E676]" />
              <h2 className="font-display text-sm font-extrabold text-white m-0">
                Vincular Usuário à Associação {targetAssocForAdd.nome}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowAddBox(false);
                setConflict(null);
              }}
              aria-label="Fechar formulário"
              className="w-8 h-8 rounded-full bg-[#09090B] border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSearchUsers} className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por nome, e-mail ou CPF..."
                aria-label="Buscar usuário para associação"
                className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={searching}
              className="h-10 px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer border border-zinc-700"
            >
              {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              <span>Buscar</span>
            </button>
          </form>

          {searchResults.length > 0 && (
            <div className="space-y-2 max-h-56 overflow-y-auto">
              {searchResults.map((u) => {
                const isSelected = selectedCandidate?.id === u.id;
                const hasOtherAssocConflict =
                  Boolean(u.same_niche_association_id) && !u.already_in_this_association;
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => {
                      setSelectedCandidate(u);
                      setConflict(null);
                    }}
                    className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                      isSelected
                        ? "bg-[#00E676]/15 border-[#00E676]"
                        : "bg-[#09090B] border-zinc-800 hover:border-zinc-600"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">{u.nome}</div>
                      <div className="text-[11px] text-zinc-400 truncate">
                        {u.email}
                        {u.cpf_masked ? ` · ${u.cpf_masked}` : ""}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {u.already_in_this_association && (
                        <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 text-[10px] font-mono">
                          Já vinculado
                        </span>
                      )}
                      {hasOtherAssocConflict && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-mono">
                          Em {u.same_niche_association_nome}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {selectedCandidate && (
            <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-mono uppercase text-zinc-400">Selecionado</div>
                <div className="text-sm font-bold text-white">{selectedCandidate.nome}</div>
                <div className="text-xs text-zinc-400">{selectedCandidate.email}</div>
              </div>
              <div className="flex items-center gap-2">
                <select
                  aria-label="Papel do novo colaborador"
                  data-testid="new-collaborator-role-select"
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as AssociationRole)}
                  className="h-10 px-3 rounded-xl bg-[#121215] border border-zinc-700 text-xs font-semibold text-white outline-none"
                >
                  {perms.assignableRoles.map((r) => (
                    <option key={r} value={r}>
                      {ASSOCIATION_ROLE_LABELS[r]}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  data-testid="confirm-add-collaborator-btn"
                  disabled={savingAdd}
                  onClick={() => void handleAddCollaborator()}
                  className="h-10 px-4 rounded-xl bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-extrabold text-xs uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer border-0 disabled:opacity-50"
                >
                  {savingAdd ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserCheck className="w-3.5 h-3.5" />}
                  <span>Vincular</span>
                </button>
              </div>
            </div>
          )}

          {/* Alerta explícito de conflito de nicho (NICHE_CONFLICT) */}
          {conflict && (
            <div
              data-testid="collab-niche-conflict-alert"
              className="rounded-2xl bg-amber-500/10 border border-amber-500/40 p-4 space-y-3"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-xs font-bold text-amber-200 m-0">
                    Conflito de Nicho — Usuário já vinculado à {conflict.current_associacao_nome}
                  </p>
                  <p className="text-xs text-amber-100/90 leading-relaxed m-0">
                    {conflict.message}
                  </p>
                </div>
              </div>
              <button
                type="button"
                data-testid="collab-request-unlink-btn"
                disabled={requestingUnlink}
                onClick={() => void handleRequestUnlink()}
                className="w-full py-2.5 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-display font-extrabold text-xs uppercase tracking-wider cursor-pointer border-0 disabled:opacity-50"
              >
                {requestingUnlink
                  ? "Solicitando..."
                  : `Solicitar Desvinculação de ${conflict.current_associacao_nome}`}
              </button>
            </div>
          )}
        </div>
      )}

      {errorMsg && (
        <div className="rounded-2xl bg-rose-500/10 border border-rose-500/35 p-4 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {/* BLOCO 1: Equipe & Papéis Ativos */}
      <div className="rounded-3xl bg-[#121215] border border-zinc-800 overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#00E676]" />
            <h2 className="font-display text-sm font-extrabold text-white m-0">
              Equipe &amp; Prestadores ({collaborators.length})
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: "todos", label: "Todos" },
                { key: "gestao", label: "Gestão" },
                { key: "gerencia", label: "Gerência" },
                { key: "colaborador", label: "Colaborador" },
                { key: "prestador", label: "Prestador" },
              ] as const
            ).map((f) => {
              const active = roleFilter === f.key;
              return (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setRoleFilter(f.key)}
                  className={`h-7 px-2.5 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                    active
                      ? "bg-[#00E676]/15 border-[#00E676]/50 text-[#00E676]"
                      : "bg-[#09090B] border-zinc-800 text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>

          {perms.effectiveRole === "gerencia" && (
            <span className="text-[11px] font-mono text-sky-300">
              Gerência: pode gerenciar os papéis Colaborador e Prestador
            </span>
          )}
        </div>

        {loading ? (
          <div className="p-8 text-center text-xs text-zinc-400 flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-[#00E676]" />
            Carregando equipe...
          </div>
        ) : collaborators.filter((c) => roleFilter === "todos" || c.role === roleFilter).length === 0 ? (
          <div className="p-8 text-center text-xs text-zinc-400">
            Nenhum colaborador ativo encontrado para este filtro.
          </div>
        ) : (
          <div className="overflow-x-auto no-scrollbar">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#09090B] text-[11px] font-mono uppercase tracking-wider text-zinc-400 border-b border-zinc-800">
                  <th className="py-3 px-4">Nome</th>
                  <th className="py-3 px-4">Contato</th>
                  <th className="py-3 px-4">CPF</th>
                  <th className="py-3 px-4">Vínculo / KYC</th>
                  <th className="py-3 px-4">Papel</th>
                  <th className="py-3 px-4">Desde</th>
                  {(supportsKycDossier || perms.canManageCollaborators) && (
                    <th className="py-3 px-4 text-right">Ações</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {collaborators
                  .filter((c) => roleFilter === "todos" || c.role === roleFilter)
                  .map((row) => {
                  const isSelf = row.user_id === currentUserId;
                  const isUnlinked = row.associacao_id === null;
                  const rowAssocId = row.associacao_id ?? activeAssoc?.id ?? null;
                  const rowAssocName = row.associacao_nome || (!isUnlinked ? activeAssoc?.nome : null);
                  const kycMeta = kycStatusMeta(row.kyc_status);
                  const canEditRow =
                    perms.canManageCollaborators && perms.canManageRole(row.role) && !isSelf;
                  const canChangeRoleOnRow = canEditRow && Boolean(rowAssocId) && perms.assignableRoles.length > 1;
                  const isRowBusy = busyId === row.membership_id;

                  return (
                    <tr
                      key={row.membership_id}
                      data-testid={`collab-row-${row.user_id}`}
                      className="border-b border-zinc-800/80 hover:bg-zinc-900/50 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="text-xs font-bold text-white">
                          {row.nome}
                          {isSelf && (
                            <span className="ml-1.5 text-[10px] font-mono text-[#00E676]">
                              (Você)
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-zinc-300">
                        <div>{row.email || "—"}</div>
                        {row.telefone && (
                          <div className="text-[11px] text-zinc-500">{row.telefone}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-zinc-400">
                        {row.cpf || "—"}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {isUnlinked ? (
                            <span
                              data-testid={`collab-unlinked-badge-${row.user_id}`}
                              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-[#09090B] border border-zinc-700 text-[11px] font-mono text-zinc-300"
                            >
                              Sem associação vinculada
                            </span>
                          ) : rowAssocName ? (
                            <span className="inline-flex items-center gap-1.5 text-xs text-zinc-200 font-medium">
                              <Building2 className="w-3.5 h-3.5 text-[#00E676] shrink-0" />
                              <span className="truncate max-w-[180px]">{rowAssocName}</span>
                            </span>
                          ) : (
                            <span className="text-xs text-zinc-500">—</span>
                          )}
                          {kycMeta && (
                            <span
                              data-testid={`collab-kyc-badge-${row.user_id}`}
                              className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-mono font-semibold ${kycMeta.className}`}
                            >
                              {kycMeta.label}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        {canChangeRoleOnRow ? (
                          <select
                            aria-label={`Alterar papel de ${row.nome}`}
                            data-testid={`collab-role-select-${row.user_id}`}
                            disabled={isRowBusy}
                            value={row.role}
                            onChange={(e) =>
                              void handleRoleChange(row, e.target.value as AssociationRole)
                            }
                            className="h-8 px-2.5 rounded-lg bg-[#09090B] border border-zinc-700 focus:border-[#00E676] text-xs font-mono text-white outline-none cursor-pointer"
                          >
                            {perms.assignableRoles.map((r) => (
                              <option key={r} value={r}>
                                {ASSOCIATION_ROLE_LABELS[r]}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-lg border text-[11px] font-mono font-semibold ${roleBadgeStyle(row.role)}`}
                          >
                            {ASSOCIATION_ROLE_LABELS[row.role]}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-zinc-400">
                        {formatDatePtBr(row.created_at)}
                      </td>
                      {(supportsKycDossier || perms.canManageCollaborators) && (
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center justify-end gap-2">
                            {supportsKycDossier && (
                              <button
                                type="button"
                                data-testid={`collab-view-dossier-btn-${row.user_id}`}
                                aria-label="Ver Ficha"
                                title="Ver Ficha"
                                onClick={() => setViewingDossierRow(row)}
                                className="w-9 h-9 rounded-full bg-[#00E676]/10 hover:bg-[#00E676]/20 border border-[#00E676]/35 text-[#00E676] inline-flex items-center justify-center cursor-pointer transition-colors shrink-0"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                            )}
                            {perms.canManageCollaborators &&
                              (canEditRow ? (
                                <button
                                  type="button"
                                  disabled={isRowBusy}
                                  data-testid={`collab-remove-btn-${row.user_id}`}
                                  aria-label={`Remover ${row.nome}`}
                                  title={`Remover ${row.nome}`}
                                  onClick={() => void handleRemove(row)}
                                  className="w-9 h-9 rounded-full bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-400 inline-flex items-center justify-center cursor-pointer disabled:opacity-50 transition-colors shrink-0"
                                >
                                  {isRowBusy ? (
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                  ) : (
                                    <Trash2 className="w-4 h-4" />
                                  )}
                                </button>
                              ) : (
                                <span className="text-[11px] text-zinc-500 font-mono">Protegido</span>
                              ))}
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

      {/* BLOCO 2: Pedidos de Desvinculação */}
      <div
        data-testid="unlink-requests-section"
        className="rounded-3xl bg-[#121215] border border-zinc-800 overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-400" />
            <h2 className="font-display text-sm font-extrabold text-white m-0">
              Pedidos de Desvinculação Pendentes ({pendingUnlinks.length})
            </h2>
          </div>
        </div>

        {unlinkRequests.length === 0 ? (
          <div className="p-6 text-center text-xs text-zinc-400">
            Nenhum pedido de desvinculação registrado para esta associação.
          </div>
        ) : (
          <div className="divide-y divide-zinc-800/80">
            {unlinkRequests.map((req) => {
              const isPending = req.status === "pendente";
              const canResolve =
                isPending &&
                perms.canManageCollaborators &&
                perms.canManageRole(req.current_role);
              const isReqBusy = busyId === req.id;

              return (
                <div
                  key={req.id}
                  data-testid={`unlink-req-row-${req.id}`}
                  className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-white">{req.user_nome}</span>
                      <span className="text-[11px] text-zinc-400">{req.user_email}</span>
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[10px] font-mono ${roleBadgeStyle(req.current_role)}`}
                      >
                        {ASSOCIATION_ROLE_LABELS[req.current_role]}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-mono uppercase ${
                          req.status === "pendente"
                            ? "bg-amber-500/15 text-amber-300 border border-amber-500/35"
                            : req.status === "aprovado"
                              ? "bg-[#00E676]/15 text-[#00E676] border border-[#00E676]/35"
                              : "bg-rose-500/15 text-rose-300 border border-rose-500/35"
                        }`}
                      >
                        {req.status}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400 m-0">
                      Destino solicitado:{" "}
                      <strong className="text-zinc-200">{req.target_associacao_nome}</strong>
                      {req.reason ? ` · "${req.reason}"` : ""}
                    </p>
                  </div>

                  {canResolve && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isReqBusy}
                        data-testid={`approve-unlink-btn-${req.id}`}
                        onClick={() => void handleResolveUnlink(req, true)}
                        className="h-9 px-3 rounded-xl bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-extrabold text-[11px] uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer border-0 disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Aprovar Desvinculação</span>
                      </button>
                      <button
                        type="button"
                        disabled={isReqBusy}
                        data-testid={`reject-unlink-btn-${req.id}`}
                        onClick={() => void handleResolveUnlink(req, false)}
                        className="h-9 px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 font-display font-bold text-[11px] uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Rejeitar</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal Fullscreen de Consulta Isolada por Categoria (SEM edição e SEM exportação) */}
      {viewingDossierRow && supportsKycDossier && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="collab-kyc-dossier-modal"
          className="fixed inset-0 bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
          style={{ zIndex: 10050 }}
          onClick={() => setViewingDossierRow(null)}
        >
          <div
            className="w-full max-w-4xl max-h-[90dvh] rounded-3xl bg-[#09090B] border border-zinc-800 shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-[#121215] border-b border-zinc-800 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h2 className="font-sans text-base font-bold text-white m-0 truncate">
                  Ficha KYC — {viewingDossierRow.nome}
                </h2>
                <p className="text-xs text-zinc-400 m-0 mt-0.5">
                  Categoria: {ASSOCIATION_CATEGORY_LABELS[categoria]} · Consulta isolada somente leitura
                </p>
              </div>
              <button
                type="button"
                data-testid="collab-kyc-dossier-close-btn"
                aria-label="Fechar ficha"
                onClick={() => setViewingDossierRow(null)}
                className="p-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 hover:text-white cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5">
              <ProviderKycDossierView
                userId={viewingDossierRow.user_id}
                categoria={categoria as KycCategoryKey}
                mode="category_readonly"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default AssociationCollaboratorsPanel;
