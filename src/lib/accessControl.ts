import { PRE_LAUNCH_MODE } from "@/config/verticalFlags";
import { isPreLaunchAllowedEmail } from "@/lib/preLaunchAllowlist";
export { PRE_LAUNCH_MODE };

export const GLOBAL_ROLES = [
  "usuario",
  "super_admin",
  "admin",
  "financeiro",
  "operator",
  "moderador",
  "marketing",
] as const;

export type GlobalRole = (typeof GLOBAL_ROLES)[number];

export const ASSOCIATION_ROLES = [
  "gestao",
  "gerencia",
  "colaborador",
  "prestador",
] as const;

export type AssociationRole = (typeof ASSOCIATION_ROLES)[number];

export const ASSOCIATION_CATEGORIES = [
  "mototaxi",
  "carros",
  "ambulantes",
  "diaristas",
  "coleta_seletiva",
  "adegas",
  "arte_cultura",
  "pizzas",
  "pets",
  "casa_reparos",
  "esportes_bem_estar",
] as const;

export type AssociationCategory = (typeof ASSOCIATION_CATEGORIES)[number];

export type AdminGroupId =
  | "painel"
  | "operacoes"
  | "marketing"
  | "financeiro"
  | "compliance"
  | "wiki"
  | "sistema"
  | "diaristas"
  | "mototaxi"
  | "carros"
  | "ambulantes"
  | "coleta_seletiva"
  | "adegas"
  | "arte_cultura"
  | "barcos"
  | "pizzas"
  | "pets"
  | "casa_reparos"
  | "esportes_bem_estar";

export interface AssociationMembership {
  membership_id: string;
  associacao_id: string;
  associacao_nome: string;
  categoria: AssociationCategory;
  role: AssociationRole;
}

export interface EstablishmentMembership {
  membership_id: string;
  estabelecimento_id: string;
  estabelecimento_nome: string;
  status?: string | null;
  role: AssociationRole;
  codigo_apadrinhamento?: string | null;
}

export interface PendingUnlinkRequest {
  id: string;
  current_membership_id: string;
  current_associacao_id: string;
  current_associacao_nome?: string | null;
  target_associacao_id?: string | null;
  target_associacao_nome?: string | null;
  categoria: AssociationCategory;
  reason?: string | null;
  status: string;
  created_at: string;
}

export interface AccessContextData {
  user_id: string | null;
  email: string | null;
  nome: string | null;
  tipo_pessoa: "PF" | "PJ";
  is_cnpj: boolean;
  global_role: GlobalRole;
  has_admin_access: boolean;
  has_app_access: boolean;
  memberships: AssociationMembership[];
  establishment_memberships?: EstablishmentMembership[];
  pending_unlink_requests: PendingUnlinkRequest[];
}

export interface SwitchableArea {
  id: string;
  label: string;
  sublabel: string;
  path: string;
  kind: "app" | "admin_ubt" | "association" | "establishment";
  membership?: AssociationMembership;
  establishmentMembership?: EstablishmentMembership;
}

export const GLOBAL_ROLE_LABELS: Record<GlobalRole, string> = {
  usuario: "Usuário",
  super_admin: "Super Admin",
  admin: "Admin",
  financeiro: "Financeiro",
  operator: "Operador",
  moderador: "Jurídico / Moderador",
  marketing: "Comunicação & Marketing",
};

export const ASSOCIATION_ROLE_LABELS: Record<AssociationRole, string> = {
  gestao: "Gestão",
  gerencia: "Gerência",
  colaborador: "Colaborador",
  prestador: "Prestador",
};

/**
 * Rótulo canônico de cargo dentro de um Estabelecimento (PJ).
 * Em Pizzarias e Adegas, o cargo base `prestador` é exibido como "Entregador".
 * O cargo `colaborador` é preservado integralmente como "Colaborador".
 */
export function getEstablishmentRoleLabel(
  role?: AssociationRole | string | null,
  categoria?: string | null,
): string {
  const normRole = String(role || "").trim().toLowerCase();
  const normCat = String(categoria || "").trim().toLowerCase();
  const isDeliveryCategory =
    normCat === "pizzas" ||
    normCat === "pizza" ||
    normCat === "pizzaria" ||
    normCat === "adegas" ||
    normCat === "adega";

  if (normRole === "gestao") return "Gestor";
  if (normRole === "gerencia") return "Gerente";
  if (normRole === "colaborador") return "Colaborador";
  return isDeliveryCategory ? "Entregador" : "Prestador";
}

export const ASSOCIATION_CATEGORY_LABELS: Record<AssociationCategory, string> = {
  mototaxi: "Mototaxistas",
  carros: "Carros",
  ambulantes: "Ambulantes",
  diaristas: "Diaristas",
  coleta_seletiva: "Coleta Seletiva",
  adegas: "Adegas",
  arte_cultura: "Arte & Cultura",
  pizzas: "Pizzas",
  pets: "Pets",
  casa_reparos: "Casa & Reparos",
  esportes_bem_estar: "Esportes & Bem-estar",
};

export function normalizeGlobalRole(raw?: string | null): GlobalRole {
  const clean = String(raw || "").trim().toLowerCase();
  if (clean === "super_admin" || clean === "superadmin") return "super_admin";
  if (
    clean === "admin" ||
    clean === "financeiro" ||
    clean === "operator" ||
    clean === "moderador" ||
    clean === "marketing" ||
    clean === "usuario"
  ) {
    return clean;
  }
  return "usuario";
}

export function normalizeAssociationCategory(raw?: string | null): AssociationCategory {
  const clean = String(raw || "").trim().toLowerCase();
  if (["coleta_seletiva", "coleta-seletiva", "coco", "cocoecia", "reciclagem"].includes(clean)) {
    return "coleta_seletiva";
  }
  if (clean === "carro" || clean === "carros") return "carros";
  if (clean === "ambulante" || clean === "ambulantes") return "ambulantes";
  if (clean === "diarista" || clean === "diaristas") return "diaristas";
  if (clean === "adega" || clean === "adegas") return "adegas";
  if (["arte_cultura", "arte-cultura", "arte_e_cultura", "arte e cultura", "arte & cultura"].includes(clean)) {
    return "arte_cultura";
  }
  if (["pizza", "pizzas", "pizzaria", "pizzarias"].includes(clean)) return "pizzas";
  if (clean === "pet" || clean === "pets") return "pets";
  if (["casa_reparos", "casa-reparos", "casa e reparos", "casa & reparos"].includes(clean)) {
    return "casa_reparos";
  }
  if (
    [
      "esportes_bem_estar",
      "esportes-bem-estar",
      "esportes e bem-estar",
      "esportes & bem-estar",
    ].includes(clean)
  ) {
    return "esportes_bem_estar";
  }
  return "mototaxi";
}

export function normalizeAssociationRole(raw?: string | null): AssociationRole {
  const clean = String(raw || "").trim().toLowerCase();
  if (
    clean === "gestao" ||
    clean === "gerencia" ||
    clean === "colaborador" ||
    clean === "prestador"
  ) {
    return clean;
  }
  return "colaborador";
}

export function getAssociationCategoryRoute(categoria: string): string {
  const cat = normalizeAssociationCategory(categoria);
  switch (cat) {
    case "coleta_seletiva":
      return "/admin/coco";
    case "carros":
      return "/admin/carros";
    case "ambulantes":
      return "/admin/ambulantes/dashboard";
    case "diaristas":
      return "/admin/diaristas/dashboard";
    case "adegas":
      return "/admin/adegas/dashboard";
    case "arte_cultura":
      return "/admin/arte-cultura/dashboard";
    case "pizzas":
      return "/admin/pizzas/dashboard";
    case "pets":
      return "/admin/pets/dashboard";
    case "casa_reparos":
      return "/admin/casa-reparos/dashboard";
    case "esportes_bem_estar":
      return "/admin/esportes-bem-estar/dashboard";
    case "mototaxi":
    default:
      return "/admin/mototaxistas/dashboard";
  }
}

export function getMembershipHomeRoute(membership: AssociationMembership): string {
  if (membership.categoria === "coleta_seletiva" && membership.role === "colaborador") {
    return "/admin/coco/mapa-operacional";
  }
  return getAssociationCategoryRoute(membership.categoria);
}

export function getCategoryFromAdminPath(pathname: string): AssociationCategory | null {
  if (pathname.startsWith("/admin/coco")) return "coleta_seletiva";
  if (pathname.startsWith("/admin/mototaxistas")) return "mototaxi";
  if (pathname.startsWith("/admin/carros")) return "carros";
  if (pathname.startsWith("/admin/ambulantes")) return "ambulantes";
  if (pathname.startsWith("/admin/diaristas")) return "diaristas";
  if (pathname.startsWith("/admin/adegas")) return "adegas";
  if (pathname.startsWith("/admin/arte-cultura")) return "arte_cultura";
  if (pathname.startsWith("/admin/pizzas")) return "pizzas";
  if (pathname.startsWith("/admin/pets")) return "pets";
  if (pathname.startsWith("/admin/casa-reparos")) return "casa_reparos";
  if (pathname.startsWith("/admin/esportes-bem-estar")) return "esportes_bem_estar";
  return null;
}

export function resolveGlobalAdminHomeRoute(role: GlobalRole): string {
  switch (role) {
    case "super_admin":
    case "admin":
      return "/admin";
    case "financeiro":
      return "/admin/financeiro/fechamento";
    case "operator":
      return "/admin/clientes";
    case "moderador":
      return "/admin/disputes";
    case "marketing":
      return "/admin/mensageria";
    default:
      return "/admin";
  }
}

export function getActiveEstablishmentMemberships(
  ctx: AccessContextData | null | undefined,
): EstablishmentMembership[] {
  if (!ctx || !Array.isArray(ctx.establishment_memberships)) return [];
  return ctx.establishment_memberships.filter((m) => Boolean(m?.estabelecimento_id) && m.role !== "prestador");
}

export function getActiveEstablishmentMembership(
  ctx: AccessContextData | null | undefined,
  estabelecimentoId: string | null | undefined,
): EstablishmentMembership | null {
  if (!ctx || !estabelecimentoId || !Array.isArray(ctx.establishment_memberships)) return null;
  return ctx.establishment_memberships.find((m) => m.estabelecimento_id === estabelecimentoId) ?? null;
}

/**
 * Retorna `true` quando a conta PF possui vínculo de estabelecimento EXCLUSIVAMENTE
 * no cargo `prestador` (`Entregador`), sem vínculos administrativos/operacionais de loja
 * (`gestao`, `gerencia`, `colaborador`) ou de associação.
 * Entregadores operam no App PF padrão da UBT (`Início` / `Gerenciar` / `Config`),
 * nunca no shell de loja (`/app/estabelecimento/:id/*`) nem com aba `Cardápio`/`Admin`.
 */
export function isEntregadorOnlyAccount(
  ctx: AccessContextData | null | undefined,
): boolean {
  if (!ctx || !ctx.user_id) return false;
  if (ctx.is_cnpj || ctx.global_role !== "usuario") return false;
  const hasAdminAssoc = (ctx.memberships || []).some((m) => m.role !== "prestador");
  if (hasAdminAssoc) return false;
  const staffEstabs = getActiveEstablishmentMemberships(ctx);
  if (staffEstabs.length > 0) return false;
  return (ctx.establishment_memberships || []).some(
    (m) => Boolean(m?.estabelecimento_id) && m.role === "prestador",
  );
}

/**
 * Retorna `true` quando a conta possui vínculo ativo na vertical `coleta_seletiva`
 * (Côco & Cia — coletor/motorista `prestador` ou operacional `colaborador`/`gerencia`/`gestao`),
 * permitindo acesso ao App operacional de coleta mesmo em `PRE_LAUNCH_MODE = true`.
 */
export function isCocoCollectorAccount(
  ctx: AccessContextData | null | undefined,
): boolean {
  if (!ctx || !ctx.user_id) return false;
  return (ctx.memberships || []).some(
    (m) =>
      normalizeAssociationCategory(m.categoria) === "coleta_seletiva" &&
      ["prestador", "colaborador", "gerencia", "gestao"].includes(
        normalizeAssociationRole(m.role),
      ),
  );
}

/**
 * Retorna `true` quando a conta PF possui vínculo em `coleta_seletiva` EXCLUSIVAMENTE
 * como coletor de campo (`role === 'prestador'`), sem vínculos administrativos/operacionais
 * de associação ou loja — direcionando diretamente para `/app/prestador/coco/online`.
 */
export function isCocoCollectorOnlyAccount(
  ctx: AccessContextData | null | undefined,
): boolean {
  if (!ctx || !ctx.user_id) return false;
  if (ctx.is_cnpj || ctx.global_role !== "usuario") return false;
  const hasAdminAssoc = (ctx.memberships || []).some((m) => m.role !== "prestador");
  if (hasAdminAssoc) return false;
  const staffEstabs = getActiveEstablishmentMemberships(ctx);
  if (staffEstabs.length > 0) return false;
  return (ctx.memberships || []).some(
    (m) =>
      normalizeAssociationCategory(m.categoria) === "coleta_seletiva" &&
      normalizeAssociationRole(m.role) === "prestador",
  );
}

/**
 * Retorna a rota mobile-first `/app/estabelecimento/:id/home` para contas de Estabelecimento
 * não-Super-Admin com papel de equipe interna (`gestao`, `gerencia` ou `colaborador`).
 * - Super Admin / Admin global e Associações retornam `null` (mantêm fluxo desktop `/admin/*`).
 * - Contas `prestador` (`Entregador`) retornam `null` (operam no App PF padrão, sem Cardápio/Admin).
 */
export function resolveEstablishmentAppHomeRoute(
  ctx: AccessContextData | null | undefined,
): string | null {
  if (!ctx || !ctx.user_id) return null;
  if (ctx.global_role !== "usuario") return null;
  const hasAdminAssoc = (ctx.memberships || []).some((m) => m.role !== "prestador");
  if (hasAdminAssoc) return null;
  const staffEstabs = getActiveEstablishmentMemberships(ctx);
  if (staffEstabs.length === 0) return null;
  return `/app/estabelecimento/${staffEstabs[0].estabelecimento_id}/home`;
}

/**
 * Quando uma conta não-Super-Admin de Estabelecimento tenta acessar `/admin/estabelecimentos*`,
 * redireciona para o shell mobile-first:
 * - gestao / gerencia -> `/app/estabelecimento/:id/admin`
 * - colaborador -> `/app/estabelecimento/:id/home`
 * - prestador (Entregador) -> `/app/prestador/home` (App PF padrão)
 */
export function resolveEstablishmentMobileAdminRoute(
  ctx: AccessContextData | null | undefined,
  requestedEstabId?: string | null,
): string | null {
  if (!ctx || !ctx.user_id) return null;
  if (ctx.global_role !== "usuario") return null;
  const hasAdminAssoc = (ctx.memberships || []).some((m) => m.role !== "prestador");
  if (hasAdminAssoc) return null;
  if (isEntregadorOnlyAccount(ctx)) {
    return "/app/prestador/home";
  }
  const staffEstabs = getActiveEstablishmentMemberships(ctx);
  if (staffEstabs.length === 0) return null;
  const matched =
    (requestedEstabId
      ? staffEstabs.find((m) => m.estabelecimento_id === requestedEstabId)
      : null) || staffEstabs[0];
  if (matched.role === "gestao" || matched.role === "gerencia") {
    return `/app/estabelecimento/${matched.estabelecimento_id}/admin`;
  }
  return `/app/estabelecimento/${matched.estabelecimento_id}/home`;
}

export function hasEffectiveAdminDestination(
  ctx: AccessContextData | null | undefined,
): boolean {
  if (!ctx || !ctx.user_id) return false;
  if (isPreLaunchAllowedEmail(ctx.email)) return true;
  if (ctx.global_role !== "usuario") return true;
  if ((ctx.memberships || []).some((m) => m.role !== "prestador")) return true;
  if (getActiveEstablishmentMemberships(ctx).length > 0) return true;
  return false;
}

export function resolveAdminDestination(ctx: AccessContextData): string {
  if (ctx.global_role !== "usuario") {
    return resolveGlobalAdminHomeRoute(ctx.global_role);
  }
  const adminMemberships = ctx.memberships.filter((m) => m.role !== "prestador");
  if (adminMemberships.length > 0) {
    return getMembershipHomeRoute(adminMemberships[0]);
  }
  const estabMemberships = getActiveEstablishmentMemberships(ctx);
  if (estabMemberships.length === 1) {
    return `/admin/estabelecimentos/${estabMemberships[0].estabelecimento_id}`;
  }
  if (estabMemberships.length > 1) {
    return "/admin/estabelecimentos";
  }
  if (isPreLaunchAllowedEmail(ctx.email)) {
    return "/admin";
  }
  // Nunca envia conta sem vínculo/role administrativo para /admin (evita loop /login <-> /admin)
  return "/app/home";
}

/**
 * Sanitizador definitivo de rotas pós-login e pós-cadastro (v1.48.1):
 * - Rejeita URLs externas/protocol-relative;
 * - Normaliza rota legada `/app/perfil` para `/app/config/perfil`;
 * - Descarta `/admin*` ou `/app/admin*` quando o usuário não tem permissão na rota;
 * - Evita devolução para `/login` em sessões autenticadas.
 */
export function sanitizePostAuthRoute(
  rawTarget: string | null | undefined,
  ctx?: AccessContextData | null,
  fallback = "/app/home",
): string {
  const safeFallback = fallback && fallback.startsWith("/") && !fallback.startsWith("//")
    ? fallback
    : "/app/home";

  if (!rawTarget || typeof rawTarget !== "string") return safeFallback;
  const trimmed = rawTarget.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return safeFallback;

  const [pathAndQuery, hashPart] = trimmed.split("#");
  const [rawPathname, queryPart] = pathAndQuery.split("?");
  const normalizedPathname =
    rawPathname === "/app/perfil" || rawPathname === "/perfil"
      ? "/app/config/perfil"
      : rawPathname;

  if (normalizedPathname === "/login") {
    return safeFallback;
  }

  const isAdminPath =
    normalizedPathname === "/admin" ||
    normalizedPathname.startsWith("/admin/") ||
    normalizedPathname.startsWith("/app/admin/");

  if (isAdminPath) {
    if (!ctx) return safeFallback;
    if (!canSeeAdminItem(ctx, normalizedPathname)) {
      return hasEffectiveAdminDestination(ctx)
        ? resolveAdminDestination(ctx)
        : safeFallback;
    }
  }

  const rebuilt = `${normalizedPathname}${queryPart ? `?${queryPart}` : ""}${hashPart ? `#${hashPart}` : ""}`;
  return rebuilt;
}

/**
 * Regra fechada pós-login:
 * - Equipe interna de Estabelecimento -> `/app/estabelecimento/:id/home`
 * - PJ (CNPJ) com vínculo administrativo/associação ativo -> área Admin correspondente
 * - PJ (CNPJ) recém-cadastrado ainda sem vínculo/role administrativo -> `/app/home` (nunca loop `/login <-> /admin`)
 * - PF (CPF) com PRE_LAUNCH_MODE = true -> `/sou-fundador`; com PRE_LAUNCH_MODE = false -> `/app/home`
 */
export function resolvePostLoginDestination(
  ctx: AccessContextData,
  options?: { preLaunchMode?: boolean },
): string {
  const estabHome = resolveEstablishmentAppHomeRoute(ctx);
  if (estabHome) {
    return estabHome;
  }
  if (ctx.is_cnpj) {
    if (hasEffectiveAdminDestination(ctx)) {
      return resolveAdminDestination(ctx);
    }
    return "/app/home";
  }
  // Coletor PF da Côco & Cia (coleta_seletiva:prestador) vai direto para a Central de Coletas
  if (isCocoCollectorOnlyAccount(ctx)) {
    return "/app/prestador/coco/online";
  }
  // Entregador PF com vínculo ativo entra no App PF padrão (sem Cardápio/Admin de loja)
  if (isEntregadorOnlyAccount(ctx)) {
    return "/app/home";
  }
  const preLaunch = options?.preLaunchMode ?? PRE_LAUNCH_MODE;
  return preLaunch ? "/sou-fundador" : "/app/home";
}

export function getActiveMembershipForCategory(
  ctx: AccessContextData | null | undefined,
  categoria: AssociationCategory | null,
): AssociationMembership | null {
  if (!ctx || !categoria) return null;
  return ctx.memberships.find((m) => m.categoria === categoria) ?? null;
}

export function getAvailableAreas(ctx: AccessContextData | null | undefined): SwitchableArea[] {
  if (!ctx || !ctx.user_id) return [];
  const areas: SwitchableArea[] = [];

  if (!ctx.is_cnpj && ctx.has_app_access) {
    areas.push({
      id: "app-user",
      label: "App (Visão Usuário)",
      sublabel: "Tomador / Prestador",
      path: "/app/home",
      kind: "app",
    });
  }

  if (ctx.global_role !== "usuario") {
    areas.push({
      id: `admin-${ctx.global_role}`,
      label: "Admin UBT",
      sublabel: GLOBAL_ROLE_LABELS[ctx.global_role],
      path: resolveGlobalAdminHomeRoute(ctx.global_role),
      kind: "admin_ubt",
    });
  }

  for (const m of ctx.memberships) {
    if (m.role === "prestador") continue;
    areas.push({
      id: m.membership_id || `${m.associacao_id}-${m.categoria}`,
      label: `Área Administrativa · ${m.associacao_nome}`,
      sublabel: `${ASSOCIATION_CATEGORY_LABELS[m.categoria]} · ${ASSOCIATION_ROLE_LABELS[m.role]}`,
      path: getMembershipHomeRoute(m),
      kind: "association",
      membership: m,
    });
  }

  for (const em of getActiveEstablishmentMemberships(ctx)) {
    areas.push({
      id: em.membership_id || `estab-${em.estabelecimento_id}`,
      label: `Estabelecimento · ${em.estabelecimento_nome}`,
      sublabel: `PJ · ${ASSOCIATION_ROLE_LABELS[em.role]}`,
      path: `/admin/estabelecimentos/${em.estabelecimento_id}`,
      kind: "establishment",
      establishmentMembership: em,
    });
  }

  return areas;
}

// ----------------------------------------------------------------------------
// Matriz fechada de visibilidade no AdminLayout e validação no AdminRoute
// ----------------------------------------------------------------------------
const PAINEL_PATHS = new Set(["/admin", "/admin/operacoes", "/admin/health"]);
const OPERACOES_PATHS = new Set([
  "/admin/kyc-pendentes",
  "/admin/entidades",
  "/admin/estabelecimentos",
  "/admin/clientes",
  "/admin/feedbacks",
]);
const MARKETING_PATHS = new Set(["/admin/mensageria"]);
const FINANCEIRO_PATHS = new Set([
  "/admin/financeiro",
  "/admin/financeiro/fechamento",
  "/admin/compliance/logs-financeiros",
  "/admin/payments",
  "/admin/refunds",
  "/admin/split",
  "/admin/financeiro/contas-ubt",
]);
const COMPLIANCE_PATHS = new Set([
  "/app/admin/documentos",
  "/admin/disputes",
  "/admin/cancellations",
  "/admin/antifraude",
  "/admin/analytics",
]);
const WIKI_PATHS = new Set(["/app/admin/wiki"]);
const SISTEMA_PATHS = new Set([
  "/admin/configuracoes",
  "/admin/security",
  "/admin/lgpd",
  "/admin/auditoria",
  "/admin/quality",
  "/admin/permissoes",
]);

const COCO_RESTRICTED_PATHS = new Set(["/admin/coco/captacao", "/admin/coco/config"]);
const BARCOS_PATHS = new Set([
  "/admin/barcos",
  "/admin/barcos/embarcacoes",
  "/admin/barcos/roteiros",
  "/admin/barcos/reservas",
  "/admin/barcos/mapa-operacional",
]);

export function canSeeAdminGroup(
  ctx: AccessContextData | null | undefined,
  groupId: AdminGroupId,
): boolean {
  if (!ctx || !ctx.user_id) return false;
  if (isPreLaunchAllowedEmail(ctx.email)) return true;
  const r = ctx.global_role;

  switch (groupId) {
    case "sistema":
      return r === "super_admin";
    case "painel":
      return r === "super_admin" || r === "admin";
    case "financeiro":
      return r === "super_admin" || r === "admin" || r === "financeiro";
    case "operacoes":
      return (
        r === "super_admin" ||
        r === "admin" ||
        r === "operator" ||
        getActiveEstablishmentMemberships(ctx).length > 0
      );
    case "marketing":
      return r === "super_admin" || r === "admin" || r === "marketing";
    case "compliance":
      return r === "super_admin" || r === "admin" || r === "moderador";
    case "wiki":
      return r === "super_admin" || r === "admin" || r === "marketing" || r === "moderador";
    case "barcos":
      // Categoria Barcos opera diretamente sem módulo de Equipe/Associação (somente admins globais)
      return r === "super_admin" || r === "admin" || r === "operator";
    case "diaristas":
    case "mototaxi":
    case "carros":
    case "ambulantes":
    case "coleta_seletiva":
    case "adegas":
    case "arte_cultura":
    case "pizzas":
    case "pets":
    case "casa_reparos":
    case "esportes_bem_estar": {
      if (r === "super_admin" || r === "admin" || r === "operator") return true;
      return ctx.memberships.some((m) => m.categoria === groupId && m.role !== "prestador");
    }
    default:
      return false;
  }
}

export function canSeeAdminItem(
  ctx: AccessContextData | null | undefined,
  path: string,
): boolean {
  if (!ctx || !ctx.user_id) return false;
  const r = ctx.global_role;

  if (r === "super_admin" || isPreLaunchAllowedEmail(ctx.email)) return true;

  // Infraestrutura Fiscal NFS-e Nacional (Homologação · v1.37.0): exclusivo Super Admin
  if (path === "/admin/financeiro/nfse") return false;

  // Rotas de Estabelecimentos (PJ): escopo estrito por estabelecimento vinculado para não-admins
  if (path === "/admin/estabelecimentos") {
    return (
      r === "admin" ||
      r === "operator" ||
      getActiveEstablishmentMemberships(ctx).length > 0
    );
  }
  if (path.startsWith("/admin/estabelecimentos/")) {
    if (r === "admin" || r === "operator") return true;
    const estabId = path.slice("/admin/estabelecimentos/".length).split("/")[0]?.trim();
    if (!estabId) return false;
    return getActiveEstablishmentMemberships(ctx).some((m) => m.estabelecimento_id === estabId);
  }

  // Rotas com detalhe dinâmico (restritas a global ops: super_admin/admin/operator)
  if (path.startsWith("/admin/clientes/") || path.startsWith("/admin/entidades/") || path.startsWith("/admin/kyc/")) {
    return r === "admin" || r === "operator";
  }
  if (path.startsWith("/admin/payments/")) {
    return canSeeAdminGroup(ctx, "financeiro");
  }
  if (path.startsWith("/admin/ambulantes/produtos")) {
    return r === "admin" || r === "operator" || ctx.memberships.some((m) => m.categoria === "ambulantes");
  }

  if (SISTEMA_PATHS.has(path)) return canSeeAdminGroup(ctx, "sistema");
  if (PAINEL_PATHS.has(path)) return canSeeAdminGroup(ctx, "painel");
  if (OPERACOES_PATHS.has(path)) {
    return r === "admin" || r === "operator";
  }
  if (MARKETING_PATHS.has(path)) return canSeeAdminGroup(ctx, "marketing");
  if (FINANCEIRO_PATHS.has(path)) return canSeeAdminGroup(ctx, "financeiro");
  if (COMPLIANCE_PATHS.has(path)) return canSeeAdminGroup(ctx, "compliance");
  if (WIKI_PATHS.has(path)) return canSeeAdminGroup(ctx, "wiki");
  if (BARCOS_PATHS.has(path)) return canSeeAdminGroup(ctx, "barcos");

  const cat = getCategoryFromAdminPath(path);
  if (cat) {
    if (r === "admin") return true;

    if (cat === "coleta_seletiva") {
      if (r === "operator") {
        return !COCO_RESTRICTED_PATHS.has(path);
      }
      const mem = getActiveMembershipForCategory(ctx, "coleta_seletiva");
      if (!mem || mem.role === "prestador") return false;
      if (mem.role === "gestao") return true;
      if (mem.role === "gerencia") {
        return !COCO_RESTRICTED_PATHS.has(path);
      }
      // colaborador: apenas os itens operacionais (sem dashboard de gestão, captação ou config)
      return !COCO_RESTRICTED_PATHS.has(path) && path !== "/admin/coco";
    }

    // Demais 4 categorias: mototaxi, carros, ambulantes, diaristas
    if (r === "operator") {
      // Operador tem travas de colaborador nas associações: sem tarifas/preço dinâmico financeiro
      if (path.endsWith("/preco-dinamico")) return false;
      return true;
    }

    const mem = getActiveMembershipForCategory(ctx, cat);
    if (!mem || mem.role === "prestador") return false;

    // Gestão vê tudo no grupo (idêntico ao super_admin)
    if (mem.role === "gestao") return true;

    // Tarifas / Preço Dinâmico (financeiro): bloqueado para gerencia e colaborador
    if (path.endsWith("/preco-dinamico")) {
      return false;
    }

    // Catálogo / Materiais operacionais: visíveis para gerencia, ocultos para colaborador
    if (
      path.endsWith("/materiais") ||
      path.endsWith("/produtos") ||
      path.endsWith("/cardapios")
    ) {
      return mem.role === "gerencia";
    }

    // Dashboard, Associação e Colaboradores: acessíveis para gestao, gerencia e colaborador (somente leitura para colaborador)
    return true;
  }

  // Fallback para rotas administrativas auxiliares (ex.: /app/admin/aprovacoes)
  if (path === "/app/admin/aprovacoes") {
    return r === "admin";
  }

  return false;
}
