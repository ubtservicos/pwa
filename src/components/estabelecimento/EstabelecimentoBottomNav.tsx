import { NavLink } from "react-router-dom";
import { Home, BarChart2, UtensilsCrossed, Settings, ShieldCheck } from "lucide-react";
import { useAccessContext } from "@/hooks/useAccessContext";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import {
  getActiveEstablishmentMembership,
  type AccessContextData,
} from "@/lib/accessControl";
import { isPreLaunchAllowedEmail } from "@/lib/preLaunchAllowlist";

export interface EstabelecimentoBottomNavProps {
  estabelecimentoId: string;
  accessContextOverride?: AccessContextData | null;
}

export function EstabelecimentoBottomNav({
  estabelecimentoId,
  accessContextOverride,
}: EstabelecimentoBottomNavProps) {
  const accessHook = useAccessContext();
  const user = useCurrentUser();
  const accessCtx =
    accessContextOverride !== undefined ? accessContextOverride : accessHook.context;

  const effectiveEmail = accessCtx?.email || user?.email || null;
  const isSuperAdminOrAllowed =
    accessCtx?.global_role === "super_admin" ||
    accessCtx?.global_role === "admin" ||
    isPreLaunchAllowedEmail(effectiveEmail);

  const membership = getActiveEstablishmentMembership(accessCtx, estabelecimentoId);
  const showAdminTab =
    isSuperAdminOrAllowed ||
    membership?.role === "gestao" ||
    membership?.role === "gerencia";

  const navItems = [
    {
      to: `/app/estabelecimento/${estabelecimentoId}/home`,
      label: "Home",
      Icon: Home,
      testId: "estab-bottom-nav-home",
    },
    {
      to: `/app/estabelecimento/${estabelecimentoId}/gerenciar`,
      label: "Gerenciar",
      Icon: BarChart2,
      testId: "estab-bottom-nav-gerenciar",
    },
    {
      to: `/app/estabelecimento/${estabelecimentoId}/cardapio`,
      label: "Cardápio",
      Icon: UtensilsCrossed,
      testId: "estab-bottom-nav-cardapio",
    },
    {
      to: `/app/estabelecimento/${estabelecimentoId}/config`,
      label: "Config",
      Icon: Settings,
      testId: "estab-bottom-nav-config",
    },
    ...(showAdminTab
      ? [
          {
            to: `/app/estabelecimento/${estabelecimentoId}/admin`,
            label: "Admin",
            Icon: ShieldCheck,
            testId: "estab-bottom-nav-admin",
          },
        ]
      : []),
  ];

  return (
    <nav
      data-testid="estabelecimento-bottom-nav"
      aria-label="Navegação do Estabelecimento"
      className="fixed bottom-0 inset-x-0 min-h-16 pt-1 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-[#09090B] border-t border-zinc-800/90 flex items-center justify-around z-[1500]"
      style={{ zIndex: 1500 }}
    >
      {navItems.map(({ to, label, Icon, testId }) => (
        <NavLink
          key={to}
          to={to}
          end
          data-testid={testId}
          className={({ isActive }) =>
            `flex flex-col items-center justify-center gap-1 flex-1 h-full transition-colors no-underline ${
              isActive ? "text-[#00E676]" : "text-zinc-400 hover:text-zinc-200"
            }`
          }
        >
          <Icon size={21} strokeWidth={2} />
          <span className="font-sans text-[10px] font-semibold">{label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

export default EstabelecimentoBottomNav;
