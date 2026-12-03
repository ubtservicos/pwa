import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import {
  GLOBAL_ROLES,
  GLOBAL_ROLE_LABELS,
  normalizeGlobalRole,
  type GlobalRole,
} from "@/lib/accessControl";

export interface UserRoleSelectProps {
  userId: string;
  currentRole?: string | null;
  canEdit: boolean;
  isSelf?: boolean;
  onUpdated?: (newRole: GlobalRole) => void;
}

export function UserRoleSelect({
  userId,
  currentRole,
  canEdit,
  isSelf = false,
  onUpdated,
}: UserRoleSelectProps) {
  const normalized = normalizeGlobalRole(currentRole);
  const [value, setValue] = useState<GlobalRole>(normalized);
  const [saving, setSaving] = useState(false);

  // Mantém sincronizado caso prop mude externamente
  if (!saving && value !== normalized) {
    setValue(normalized);
  }

  const handleChange = async (nextRole: GlobalRole) => {
    if (!canEdit || isSelf || nextRole === value) return;
    const prev = value;
    setValue(nextRole);
    setSaving(true);
    try {
      const { error } = await (supabase as any).rpc("admin_update_user_role", {
        p_user_id: userId,
        p_new_role: nextRole,
      });
      if (error) throw error;
      toast.success(`Role atualizada para "${GLOBAL_ROLE_LABELS[nextRole]}"!`);
      onUpdated?.(nextRole);
    } catch (err: any) {
      setValue(prev);
      toast.error(err?.message || "Não foi possível atualizar a role do usuário.");
    } finally {
      setSaving(false);
    }
  };

  if (!canEdit || isSelf) {
    return (
      <span
        data-testid={`user-role-badge-${userId}`}
        title={isSelf ? "Você não pode alterar a própria role global" : "Somente Super Admin pode alterar roles"}
        className="inline-flex items-center px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-[11px] font-mono font-semibold text-zinc-300"
      >
        {GLOBAL_ROLE_LABELS[value]}
      </span>
    );
  }

  return (
    <div className="inline-flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
      <select
        aria-label={`Role global do usuário ${userId}`}
        data-testid={`user-role-select-${userId}`}
        value={value}
        disabled={saving}
        onChange={(e) => void handleChange(e.target.value as GlobalRole)}
        className="h-8 px-2 rounded-lg bg-[#09090B] border border-zinc-700 hover:border-[#00E676] focus:border-[#00E676] text-[11px] font-mono text-zinc-100 outline-none cursor-pointer disabled:opacity-50"
      >
        {GLOBAL_ROLES.map((r) => (
          <option key={r} value={r}>
            {GLOBAL_ROLE_LABELS[r]}
          </option>
        ))}
      </select>
      {saving && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00E676]" />}
    </div>
  );
}

export default UserRoleSelect;
