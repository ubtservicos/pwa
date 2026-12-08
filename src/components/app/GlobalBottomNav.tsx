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

  const hasEstabMembership = Boolean(
    estabIdFromPath && getActiveEstablishmentMembership(accessCtx, estabIdFromPath),
  );
  const isSuperAdminOrAdmin =
    accessCtx?.global_role === "super_admin" || accessCtx?.global_role === "admin";

  // Contexto dedicado de Estabelecimento (CNPJ / equipe PJ) -> BottomNav exclusiva com Home / Gerenciar / Cardápio / Admin
  // Totalmente independente da trava PRE_LAUNCH_MODE do App PF (aplica-se a qualquer membro ativo do estabelecimento ou Super Admin).
  if (estabIdFromPath) {
    if (!isAuthenticated) return null;
    const allowedForEstab =
      hasEstabMembership ||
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

  // Durante PRE_LAUNCH_MODE = true, renderiza EXCLUSIVAMENTE para autenticado na allowlist ou Super Admin
  if (PRE_LAUNCH_MODE) {
    if (!isAuthenticated) return null;
    const allowed = canBypassPreLaunchAppLock({
      email: accessCtx?.email || user?.email,
      isSuperAdmin: accessCtx?.global_role === "super_admin",
    });
    if (!allowed) return null;
  }

  const isPrestador =
    ["prestador", "cocoecia", "cocoecia-colaborador", "cocoecia-dirigentes"].includes(user.role) ||
    user.kycStatus === "approved" ||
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
    return <BottomNavLight />;
  }

  return <BottomNav />;
};

export default GlobalBottomNav;
