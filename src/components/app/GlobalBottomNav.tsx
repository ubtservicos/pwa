import { useLocation } from "react-router-dom";
import BottomNav from "@/components/app/BottomNav";
import BottomNavLight from "@/components/prestador/BottomNavLight";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useAccessContext } from "@/hooks/useAccessContext";
import {
  canBypassPreLaunchAppLock,
  isAppNavEligiblePath,
} from "@/lib/preLaunchAccess";
import { PRE_LAUNCH_MODE } from "@/lib/accessControl";

const GlobalBottomNav = () => {
  const loc = useLocation();
  const path = loc.pathname;
  const user = useCurrentUser();
  const { context: accessCtx } = useAccessContext();

  // Allowlist estrita: NUNCA renderizar BottomNav fora de /app/* (jamais em /, /sou-fundador, /cadastro, /admin/* ou 404)
  if (!isAppNavEligiblePath(path)) {
    return null;
  }

  // Durante PRE_LAUNCH_MODE = true, renderiza EXCLUSIVAMENTE para autenticado na allowlist ou Super Admin
  const isAuthenticated = Boolean(accessCtx?.user_id || user?.uid);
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
