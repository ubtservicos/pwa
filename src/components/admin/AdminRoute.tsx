import { Navigate, useLocation } from "react-router-dom";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { fetchAccessContext } from "@/hooks/useAccessContext";
import {
  canSeeAdminItem,
  hasEffectiveAdminDestination,
  normalizeAssociationCategory,
  resolveAdminDestination,
  resolveEstablishmentAppHomeRoute,
  resolveEstablishmentMobileAdminRoute,
} from "@/lib/accessControl";
import { isPreLaunchAllowedEmail } from "@/lib/preLaunchAllowlist";
import { UbtSplashScreen } from "@/components/app/UbtSplashLogo";

export const ADMIN_ROLES = [
  "super_admin",
  "admin",
  "financeiro",
  "operator",
  "moderador",
  "marketing",
];

interface AdminRouteProps {
  children: React.ReactNode;
  allowedRoles?: string[];
  permission?: string;
  associationCategory?:
    | "mototaxi"
    | "carro"
    | "carros"
    | "ambulante"
    | "ambulantes"
    | "diarista"
    | "diaristas"
    | "coleta_seletiva"
    | "adegas"
    | "arte_cultura"
    | "pizzas"
    | "pets"
    | "casa_reparos"
    | "esportes_bem_estar";
}

export const AdminRoute = ({
  children,
  associationCategory,
}: AdminRouteProps) => {
  const location = useLocation();
  const [loading, setLoading] = useState(true);
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [redirectPath, setRedirectPath] = useState<string>("/login");

  useEffect(() => {
    let active = true;

    const checkAdmin = async () => {
      setLoading(true);
      try {
        const ctx = await fetchAccessContext(false);
        if (!active) return;

        let fallbackAuthEmail: string | null = null;
        if (!ctx?.email && supabase?.auth && typeof supabase.auth.getUser === "function") {
          try {
            const { data: authRes } = await supabase.auth.getUser();
            fallbackAuthEmail = authRes?.user?.email ?? null;
          } catch {
            // ignore
          }
        }
        if (!active) return;

        const effectiveEmail = ctx?.email || fallbackAuthEmail;
        if (isPreLaunchAllowedEmail(effectiveEmail)) {
          setIsAuthorized(true);
          return;
        }

        if (!ctx || !ctx.user_id) {
          setIsAuthorized(false);
          setRedirectPath("/login");
          return;
        }

        if (ctx.global_role === "super_admin") {
          setIsAuthorized(true);
          return;
        }

        // Regra absoluta mobile-first (v1.36.2): contas não-Super-Admin de Estabelecimento
        // JAMAIS entram no shell desktop /admin ou na tabela multi-tenant /admin/estabelecimentos
        const estabHome = resolveEstablishmentAppHomeRoute(ctx);
        if (estabHome) {
          setIsAuthorized(false);
          if (location.pathname.startsWith("/admin/estabelecimentos")) {
            const match = location.pathname.match(/^\/admin\/estabelecimentos\/([^/]+)/i);
            setRedirectPath(resolveEstablishmentMobileAdminRoute(ctx, match?.[1]) || estabHome);
          } else {
            setRedirectPath(estabHome);
          }
          return;
        }

        const itemAllowed = canSeeAdminItem(ctx, location.pathname);
        let categoryAllowed = true;
        if (associationCategory && ctx.global_role === "usuario") {
          const normalizedCat = normalizeAssociationCategory(associationCategory);
          categoryAllowed = ctx.memberships.some((m) => m.categoria === normalizedCat);
        }

        if (itemAllowed && categoryAllowed) {
          setIsAuthorized(true);
        } else {
          setIsAuthorized(false);
          if (hasEffectiveAdminDestination(ctx)) {
            const adminDest = resolveAdminDestination(ctx);
            setRedirectPath(adminDest !== location.pathname ? adminDest : "/app/home");
          } else {
            // Usuário autenticado sem permissão administrativa (inclusive PJ recém-cadastrado)
            // nunca deve voltar para /login (evita loop infinito /login <-> /admin)
            setRedirectPath("/app/home");
          }
        }
      } catch (err) {
        console.error("Erro ao validar credenciais admin RBAC:", err);
        if (active) {
          setIsAuthorized(false);
          setRedirectPath("/login");
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void checkAdmin();
    return () => {
      active = false;
    };
  }, [location.pathname, associationCategory]);

  if (loading) {
    return (
      <UbtSplashScreen
        testId="admin-route-splash-loader"
        subtitle="Validando credenciais administrativas (RBAC)..."
      />
    );
  }

  return isAuthorized ? <>{children}</> : <Navigate to={redirectPath} replace />;
};
