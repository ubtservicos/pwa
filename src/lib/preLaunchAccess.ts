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

export const RECENT_FOUNDER_SIGNUP_KEY = "ubt_recent_founder_signup";

export interface RecentFounderSignupState {
  id: string;
  waitlistId?: string | null;
  nome: string;
  email: string;
  referral_code: string;
  createdAt: number;
}

export function isPreLaunchAllowedEmail(email?: string | null): boolean {
  const normalized = String(email || "").trim().toLowerCase();
  if (!normalized) return false;
  return PRE_LAUNCH_ALLOWED_EMAILS.includes(normalized);
}

export interface PreLaunchBypassInput {
  email?: string | null;
  isSuperAdmin?: boolean;
  preLaunchMode?: boolean;
}

/**
 * Enquanto PRE_LAUNCH_MODE === true, libera acesso às rotas /app/* e à BottomNav
 * imediatamente para e-mails na allowlist (ex.: fepasantander@gmail.com) ou Super Admin,
 * sem depender de RPC lenta para evitar redirect falso durante o loading.
 */
export function canBypassPreLaunchAppLock({
  email,
  isSuperAdmin = false,
  preLaunchMode = PRE_LAUNCH_MODE,
}: PreLaunchBypassInput): boolean {
  if (!preLaunchMode) return true;
  if (isPreLaunchAllowedEmail(email)) return true;
  if (isSuperAdmin) return true;
  return false;
}

/**
 * Retorna os destinos administrativos elegíveis para o 4º botão "Admin" na BottomNav.
 * Regra estrita v1.34.1:
 * - Super Admin / Admin / allowlist (fepasantander@gmail.com) -> /admin
 * - gestao / gerencia de Estabelecimento -> /admin/estabelecimentos/:id (se 1) ou /admin/estabelecimentos (>1)
 * - gestao / gerencia de Associação -> dashboard da categoria (/admin/:categoria/dashboard)
 * - colaborador, prestador e tomador comum -> [] (botão Admin oculto)
 */
export function getBottomNavAdminAreas(
  ctx: AccessContextData | null | undefined,
  fallbackEmail?: string | null,
): SwitchableArea[] {
  if (ctx?.is_cnpj) return [];

  const effectiveEmail = ctx?.email || fallbackEmail || null;
  const isAllowedEmail = isPreLaunchAllowedEmail(effectiveEmail);
  const hasGlobalAdminRole =
    ctx?.global_role === "super_admin" || ctx?.global_role === "admin";

  if (!ctx?.user_id && !isAllowedEmail) return [];

  const areas: SwitchableArea[] = [];

  if (hasGlobalAdminRole && ctx) {
    areas.push({
      id: `admin-${ctx.global_role}`,
      label: "Admin UBT",
      sublabel: GLOBAL_ROLE_LABELS[ctx.global_role],
      path: resolveGlobalAdminHomeRoute(ctx.global_role),
      kind: "admin_ubt",
    });
  } else if (isAllowedEmail) {
    areas.push({
      id: "admin-allowlist",
      label: "Admin UBT",
      sublabel: "Painel Administrativo",
      path: "/admin",
      kind: "admin_ubt",
    });
  }

  const eligibleEstabs = (ctx?.establishment_memberships || []).filter(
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

  const eligibleAssocs = (ctx?.memberships || []).filter(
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
