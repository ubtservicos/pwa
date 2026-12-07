import { PRE_LAUNCH_MODE } from "@/config/verticalFlags";
import {
  ASSOCIATION_CATEGORY_LABELS,
  ASSOCIATION_ROLE_LABELS,
  GLOBAL_ROLE_LABELS,
  getMembershipHomeRoute,
  resolveGlobalAdminHomeRoute,
  type AccessContextData,
  type SwitchableArea,
} from "@/lib/accessControl";

export const PRE_LAUNCH_ALLOWED_EMAILS: readonly string[] = [
  "fepasantander@gmail.com",
];

export interface PreLaunchBypassInput {
  email?: string | null;
  isSuperAdmin?: boolean;
  preLaunchMode?: boolean;
}

/**
 * Enquanto PRE_LAUNCH_MODE === true, libera acesso às rotas /app/* e à BottomNav
 * exclusivamente para Super Admin ou e-mails na allowlist de testes/operação.
 */
export function canBypassPreLaunchAppLock({
  email,
  isSuperAdmin = false,
  preLaunchMode = PRE_LAUNCH_MODE,
}: PreLaunchBypassInput): boolean {
  if (!preLaunchMode) return true;
  if (isSuperAdmin) return true;
  const normalized = String(email || "").trim().toLowerCase();
  if (!normalized) return false;
  return PRE_LAUNCH_ALLOWED_EMAILS.includes(normalized);
}

/**
 * Retorna os destinos administrativos elegíveis para o 4º botão "Admin" na BottomNav.
 * Regra estrita v1.34.0:
 * - Super Admin -> /admin
 * - gestao / gerencia de Estabelecimento -> /admin/estabelecimentos/:id (se 1) ou /admin/estabelecimentos (>1)
 * - gestao / gerencia de Associação -> dashboard da categoria (/admin/:categoria/dashboard)
 * - colaborador, prestador e tomador comum -> [] (botão Admin oculto)
 */
export function getBottomNavAdminAreas(
  ctx: AccessContextData | null | undefined,
): SwitchableArea[] {
  if (!ctx || !ctx.user_id || ctx.is_cnpj) return [];

  const areas: SwitchableArea[] = [];

  if (ctx.global_role === "super_admin" || ctx.global_role === "admin") {
    areas.push({
      id: `admin-${ctx.global_role}`,
      label: "Admin UBT",
      sublabel: GLOBAL_ROLE_LABELS[ctx.global_role],
      path: resolveGlobalAdminHomeRoute(ctx.global_role),
      kind: "admin_ubt",
    });
  }

  const eligibleEstabs = (ctx.establishment_memberships || []).filter(
    (m) => Boolean(m?.estabelecimento_id) && (m.role === "gestao" || m.role === "gerencia"),
  );

  if (eligibleEstabs.length === 1) {
    const em = eligibleEstabs[0];
    areas.push({
      id: em.membership_id || `estab-${em.estabelecimento_id}`,
      label: `Estabelecimento · ${em.estabelecimento_nome}`,
      sublabel: `PJ · ${ASSOCIATION_ROLE_LABELS[em.role]}`,
      path: `/admin/estabelecimentos/${em.estabelecimento_id}`,
      kind: "establishment",
      establishmentMembership: em,
    });
  } else if (eligibleEstabs.length > 1) {
    areas.push({
      id: "estab-list",
      label: "Meus Estabelecimentos",
      sublabel: `${eligibleEstabs.length} estabelecimentos (Gestão/Gerência)`,
      path: "/admin/estabelecimentos",
      kind: "establishment",
    });
  }

  const eligibleAssocs = (ctx.memberships || []).filter(
    (m) => Boolean(m?.associacao_id) && (m.role === "gestao" || m.role === "gerencia"),
  );

  for (const m of eligibleAssocs) {
    areas.push({
      id: m.membership_id || `${m.associacao_id}-${m.categoria}`,
      label: `Admin · ${m.associacao_nome}`,
      sublabel: `${ASSOCIATION_CATEGORY_LABELS[m.categoria]} · ${ASSOCIATION_ROLE_LABELS[m.role]}`,
      path: getMembershipHomeRoute(m),
      kind: "association",
      membership: m,
    });
  }

  return areas;
}

export function isAppNavEligiblePath(pathname: string): boolean {
  const path = String(pathname || "");
  if (!path.startsWith("/app/")) return false;
  if (
    path.startsWith("/app/admin") ||
    path === "/app/consentimento" ||
    path === "/app/pendente" ||
    path === "/app/indicacao" ||
    path.includes("/agendar") ||
    path.includes("/agendamento") ||
    path.includes("/corrida") ||
    path.includes("/transacao") ||
    path.includes("/pedido") ||
    path.includes("/suporte/ticket") ||
    (path.includes("/servico/") && !path.startsWith("/app/config"))
  ) {
    return false;
  }
  return true;
}
