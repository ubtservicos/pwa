import React, { useState } from "react";
import { AlertTriangle, Building2, Loader2, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import {
  ASSOCIATION_CATEGORY_LABELS,
  ASSOCIATION_ROLES,
  ASSOCIATION_ROLE_LABELS,
  type AssociationCategory,
  type AssociationMembership,
  type AssociationRole,
} from "@/lib/accessControl";

export interface AssociationOption {
  id: string;
  nome: string;
  categoria: AssociationCategory;
  slug?: string | null;
}

export interface NicheConflictInfo {
  current_membership_id: string;
  current_associacao_id: string;
  current_associacao_nome: string;
  target_associacao_id: string;
  target_associacao_nome: string;
  categoria: AssociationCategory;
  message: string;
}

export interface UserAssociationMembershipModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  userName: string;
  associations: AssociationOption[];
  memberships: AssociationMembership[];
  canManage: boolean;
  onChanged: () => void;
}

export function UserAssociationMembershipModal({
  isOpen,
  onClose,
  userId,
  userName,
  associations,
  memberships,
  canManage,
  onChanged,
}: UserAssociationMembershipModalProps) {
  const [selectedAssocId, setSelectedAssocId] = useState("");
  const [selectedRole, setSelectedRole] = useState<AssociationRole>("colaborador");
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState<NicheConflictInfo | null>(null);
  const [requestingUnlink, setRequestingUnlink] = useState(false);

  if (!isOpen) return null;

  const handleUpsert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAssocId) {
      toast.error("Selecione uma associação.");
      return;
    }

    setBusy(true);
    setConflict(null);
    try {
      const { data, error } = await (supabase as any).rpc(
        "admin_upsert_association_membership",
        {
          p_user_id: userId,
          p_associacao_id: selectedAssocId,
          p_role: selectedRole,
        },
      );
      if (error) throw error;

      if (data && data.ok === false && data.error_code === "NICHE_CONFLICT") {
        setConflict({
          current_membership_id: String(data.current_membership_id),
          current_associacao_id: String(data.current_associacao_id),
          current_associacao_nome: String(data.current_associacao_nome),
          target_associacao_id: String(data.target_associacao_id),
          target_associacao_nome: String(data.target_associacao_nome),
          categoria: data.categoria,
          message: String(data.message),
        });
        return;
      }

      toast.success("Vínculo de associação salvo com sucesso!");
      setSelectedAssocId("");
      onChanged();
    } catch (err: any) {
      toast.error(err?.message || "Erro ao salvar vínculo de associação.");
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (membershipId: string) => {
    setBusy(true);
    setConflict(null);
    try {
      const { error } = await (supabase as any).rpc(
        "admin_remove_association_membership",
        { p_membership_id: membershipId },
      );
      if (error) throw error;
      toast.success("Vínculo removido com sucesso!");
      onChanged();
    } catch (err: any) {
      toast.error(err?.message || "Erro ao remover vínculo.");
    } finally {
      setBusy(false);
    }
  };

  const handleRequestUnlink = async () => {
    if (!conflict) return;
    setRequestingUnlink(true);
    try {
      const { data, error } = await (supabase as any).rpc(
        "request_association_unlink",
        {
          p_current_membership_id: conflict.current_membership_id,
          p_target_associacao_id: conflict.target_associacao_id,
          p_reason: `Solicitação de troca para ${conflict.target_associacao_nome} (${conflict.categoria})`,
        },
      );
      if (error) throw error;

      toast.success(
        data?.already_pending
          ? `Já existe um pedido pendente de desvinculação de ${conflict.current_associacao_nome}.`
          : `Pedido de desvinculação de ${conflict.current_associacao_nome} registrado com sucesso!`,
      );
      setConflict(null);
      onChanged();
    } catch (err: any) {
      toast.error(err?.message || "Erro ao solicitar desvinculação.");
    } finally {
      setRequestingUnlink(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-testid="user-association-membership-modal"
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden rounded-3xl bg-[#121215] border border-zinc-800 p-6 shadow-2xl space-y-5 overflow-y-auto no-scrollbar"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-mono uppercase tracking-widest text-[#00E676] font-bold m-0">
              Matriz N:N de Associações
            </p>
            <h2 className="font-display text-lg font-extrabold text-white m-0 mt-1">
              Associações de {userName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modal de associações"
            className="w-9 h-9 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Vínculos ativos */}
        <div className="space-y-2">
          <p className="text-[11px] font-mono uppercase tracking-wider text-zinc-400 font-bold m-0">
            Vínculos Ativos ({memberships.length})
          </p>
          {memberships.length === 0 ? (
            <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 text-xs text-zinc-400">
              Nenhum vínculo de associação ativo para esta conta.
            </div>
          ) : (
            <div className="space-y-2">
              {memberships.map((m) => (
                <div
                  key={m.membership_id}
                  className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Building2 className="w-4 h-4 text-[#00E676] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">
                        {m.associacao_nome}
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        {ASSOCIATION_CATEGORY_LABELS[m.categoria]} ·{" "}
                        <strong className="text-[#00E676]">
                          {ASSOCIATION_ROLE_LABELS[m.role]}
                        </strong>
                      </div>
                    </div>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRemove(m.membership_id)}
                      aria-label={`Remover vínculo com ${m.associacao_nome}`}
                      className="p-2 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-400 cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Alerta explícito de conflito de nicho (NICHE_CONFLICT) */}
        {conflict && (
          <div
            data-testid="niche-conflict-alert"
            className="rounded-2xl bg-amber-500/10 border border-amber-500/40 p-4 space-y-3"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-xs font-bold text-amber-200 m-0">
                  Conflito de Nicho Detectado ({ASSOCIATION_CATEGORY_LABELS[conflict.categoria] || conflict.categoria})
                </p>
                <p className="text-xs text-amber-100/90 leading-relaxed m-0">
                  {conflict.message}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={requestingUnlink}
              data-testid="request-unlink-btn"
              onClick={() => void handleRequestUnlink()}
              className="w-full py-2.5 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-display font-extrabold text-xs uppercase tracking-wider cursor-pointer border-0 disabled:opacity-50"
            >
              {requestingUnlink
                ? "Enviando solicitação..."
                : `Solicitar Desvinculação de ${conflict.current_associacao_nome}`}
            </button>
          </div>
        )}

        {/* Formulário de novo vínculo / edição */}
        {canManage && (
          <form onSubmit={handleUpsert} className="space-y-3 pt-2 border-t border-zinc-800">
            <p className="text-[11px] font-mono uppercase tracking-wider text-zinc-400 font-bold m-0">
              Adicionar ou Atualizar Vínculo
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <select
                aria-label="Selecionar Associação"
                value={selectedAssocId}
                onChange={(e) => {
                  setSelectedAssocId(e.target.value);
                  setConflict(null);
                }}
                className="sm:col-span-2 h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-zinc-100 outline-none"
              >
                <option value="">Selecione a associação...</option>
                {associations.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.nome} ({ASSOCIATION_CATEGORY_LABELS[a.categoria] || a.categoria})
                  </option>
                ))}
              </select>

              <select
                aria-label="Papel na Associação"
                value={selectedRole}
                onChange={(e) => setSelectedRole(e.target.value as AssociationRole)}
                className="h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-zinc-100 outline-none"
              >
                {ASSOCIATION_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ASSOCIATION_ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="submit"
              disabled={busy || !selectedAssocId}
              className="w-full py-3 px-4 rounded-xl bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-extrabold text-xs uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer border-0 disabled:opacity-40"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              <span>Salvar Vínculo</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

export default UserAssociationMembershipModal;
