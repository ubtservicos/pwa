import { useMemo } from "react";
import {
  getActiveMembershipForCategory,
  type AccessContextData,
  type AssociationCategory,
  type AssociationRole,
} from "@/lib/accessControl";
import { useAccessContext } from "@/hooks/useAccessContext";

export type EffectiveAssociationRole =
  | "super_admin"
  | "admin"
  | "operator"
  | "gestao"
  | "gerencia"
  | "colaborador"
  | null;

export interface AssociationPermissions {
  effectiveRole: EffectiveAssociationRole;
  scopedAssociationId: string | null;
  scopedAssociationName: string | null;
  canViewFinancial: boolean;
  canEditFinancialOrPix: boolean;
  canEditSensitiveOrLegal: boolean;
  canEditSlugOrAffiliate: boolean;
  canManageCollaborators: boolean;
  canManageRole: (targetRole: AssociationRole) => boolean;
  assignableRoles: AssociationRole[];
  isReadOnlyCollaborator: boolean;
}

/**
 * Helper puro e testável para calcular todas as travas granulares de tela
 * dentro das 5 categorias profissionais (Mototaxistas, Carros, Ambulantes, Diaristas, Coleta Seletiva).
 */
export function resolveAssociationPermissions(
  ctx: AccessContextData | null | undefined,
  categoria: AssociationCategory,
): AssociationPermissions {
  if (!ctx || !ctx.user_id) {
    return {
      effectiveRole: null,
      scopedAssociationId: null,
      scopedAssociationName: null,
      canViewFinancial: false,
      canEditFinancialOrPix: false,
      canEditSensitiveOrLegal: false,
      canEditSlugOrAffiliate: false,
      canManageCollaborators: false,
      canManageRole: () => false,
      assignableRoles: [],
      isReadOnlyCollaborator: false,
    };
  }

  const membership = getActiveMembershipForCategory(ctx, categoria);
  const g = ctx.global_role;

  let effectiveRole: EffectiveAssociationRole = null;
  if (g === "super_admin" || g === "admin" || g === "operator") {
    effectiveRole = g;
  } else if (membership && membership.role !== "prestador") {
    effectiveRole = membership.role;
  }

  const isGlobalManager = effectiveRole === "super_admin" || effectiveRole === "admin";
  const isFullControl = isGlobalManager || effectiveRole === "gestao";
  const isGerencia = effectiveRole === "gerencia";
  const isReadOnly = effectiveRole === "colaborador" || effectiveRole === "operator";

  const scopedAssociationId =
    !isGlobalManager && effectiveRole !== "operator" ? (membership?.associacao_id ?? null) : null;
  const scopedAssociationName =
    !isGlobalManager && effectiveRole !== "operator" ? (membership?.associacao_nome ?? null) : null;

  const assignableRoles: AssociationRole[] = isFullControl
    ? ["gestao", "gerencia", "colaborador", "prestador"]
    : isGerencia
      ? ["colaborador", "prestador"]
      : [];

  const canManageRole = (targetRole: AssociationRole): boolean => {
    if (isFullControl) return true;
    if (isGerencia) return targetRole === "colaborador" || targetRole === "prestador";
    return false;
  };

  return {
    effectiveRole,
    scopedAssociationId,
    scopedAssociationName,
    canViewFinancial: isFullControl,
    canEditFinancialOrPix: isFullControl,
    canEditSensitiveOrLegal: isFullControl || isGerencia,
    canEditSlugOrAffiliate: isFullControl,
    canManageCollaborators: isFullControl || isGerencia,
    canManageRole,
    assignableRoles,
    isReadOnlyCollaborator: isReadOnly,
  };
}

export function useAssociationPermissions(
  categoria: AssociationCategory,
  accessContextOverride?: AccessContextData | null,
) {
  const hook = useAccessContext();
  const ctx = accessContextOverride !== undefined ? accessContextOverride : hook.context;

  const permissions = useMemo(
    () => resolveAssociationPermissions(ctx, categoria),
    [ctx, categoria],
  );

  return {
    ...permissions,
    context: ctx,
    loading: accessContextOverride !== undefined ? false : hook.loading,
  };
}
