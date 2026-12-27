import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import BottomNav from "@/components/app/BottomNav";
import BottomNavLight from "@/components/prestador/BottomNavLight";
import EstabelecimentoBottomNav from "@/components/estabelecimento/EstabelecimentoBottomNav";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useAccessContext } from "@/hooks/useAccessContext";
import {
  canBypassPreLaunchAppLock,
  isAppNavEligiblePath,
} from "@/lib/preLaunchAccess";
import {
  PRE_LAUNCH_MODE,
  getActiveEstablishmentMembership,
  isCocoCollectorAccount,
  isEntregadorOnlyAccount,
  type AccessContextData,
} from "@/lib/accessControl";

function extractEstablishmentIdFromPath(path: string): string | null {
  const match = path.match(/^\/app\/estabelecimento\/([^/]+)/i);
  return match?.[1] || null;
}

export interface GlobalBottomNavProps {
  accessContextOverride?: AccessContextData | null;
}

const GlobalBottomNav = ({ accessContextOverride }: GlobalBottomNavProps = {}) => {
  const loc = useLocation();
  const path = loc.pathname;
  const user = useCurrentUser();
  const accessHook = useAccessContext();
  const accessCtx =
    accessContextOverride !== undefined ? accessContextOverride : accessHook.context;

  const estabIdFromPath = extractEstablishmentIdFromPath(path);
  const isAuthenticated = Boolean(accessCtx?.user_id || user?.uid);

  // Garante hidratação imediata do AccessContext quando o usuário faz login e navega
  // para /app/estabelecimento/:id/* (GlobalBottomNav permanece montado na raiz do App).
  useEffect(() => {
    if (
      accessContextOverride === undefined &&
      estabIdFromPath &&
      user?.uid &&
      !accessHook.context &&
      !accessHook.loading
    ) {
      void accessHook.refresh();
    }
  }, [
    accessContextOverride,
    estabIdFromPath,
    user?.uid,
    accessHook.context,
    accessHook.loading,
    accessHook.refresh,
  ]);

  // Allowlist estrita: NUNCA renderizar BottomNav fora de /app/* (jamais em /, /sou-fundador, /cadastro, /admin/* ou 404)
  if (!isAppNavEligiblePath(path)) {
    return null;
  }

  const estabMembership = estabIdFromPath
    ? getActiveEstablishmentMembership(accessCtx, estabIdFromPath)
    : null;
  const hasEstabStaffMembership = Boolean(
    estabMembership && estabMembership.role !== "prestador",
  );
  const isSuperAdminOrAdmin =
    accessCtx?.global_role === "super_admin" || accessCtx?.global_role === "admin";

  // Contexto dedicado de Estabelecimento (CNPJ / equipe interna PJ: gestao/gerencia/colaborador)
  // Entregador (role='prestador') nunca vê a BottomNav de loja com Cardápio/Admin.
  if (estabIdFromPath) {
    if (!isAuthenticated) return null;
    const allowedForEstab =
      hasEstabStaffMembership ||
      isSuperAdminOrAdmin ||
      canBypassPreLaunchAppLock({
        email: accessCtx?.email || user?.email,
        isSuperAdmin: accessCtx?.global_role === "super_admin",
      });
    if (!allowedForEstab) return null;
    return (
      <EstabelecimentoBottomNav
        estabelecimentoId={estabIdFromPath}
        accessContextOverride={accessCtx}
      />
    );
  }

  // Durante PRE_LAUNCH_MODE = true, renderiza para allowlist/Super Admin, Entregador aprovado OU Coletor Côco & Cia
  if (PRE_LAUNCH_MODE) {
    if (!isAuthenticated) return null;
    const allowed =
      isEntregadorOnlyAccount(accessCtx) ||
      isCocoCollectorAccount(accessCtx) ||
      canBypassPreLaunchAppLock({
        email: accessCtx?.email || user?.email,
        isSuperAdmin: accessCtx?.global_role === "super_admin",
      });
    if (!allowed) return null;
  }

  const isPrestador =
    ["prestador", "cocoecia", "cocoecia-colaborador", "cocoecia-dirigentes"].includes(user.role) ||
    isCocoCollectorAccount(accessCtx) ||
    user.kycStatus === "approved" ||
    user.kycStatus === "pending" ||
    (() => {
      try {
        return (
          localStorage.getItem(`diarista_perfil_${user?.uid}`) === "1" ||
          localStorage.getItem(`amb_session_${user?.uid}`) === "1" ||
          !!localStorage.getItem("caminhaoId")
        );
      } catch {
        return false;
      }
    })();

  const isPrestadorContext =
    path.startsWith("/app/prestador") ||
    (path.startsWith("/app/config") && isPrestador);

  if (isPrestadorContext) {
    return <BottomNavLight accessContextOverride={accessContextOverride} />;
  }

  return <BottomNav accessContextOverride={accessContextOverride} />;
};

export default GlobalBottomNav;
