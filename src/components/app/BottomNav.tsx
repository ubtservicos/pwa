import { useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { Home, BarChart2, Share2, Settings, ShieldCheck, Building2, Store, X } from "lucide-react";
import { useAccessContext } from "@/hooks/useAccessContext";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import {
  PRE_LAUNCH_MODE,
  isCocoCollectorAccount,
  isEntregadorOnlyAccount,
  type AccessContextData,
} from "@/lib/accessControl";
import {
  canBypassPreLaunchAppLock,
  getBottomNavAdminAreas,
  isAppNavEligiblePath,
  isPreLaunchAllowedEmail,
} from "@/lib/preLaunchAccess";

const navItemsBeforeLink = [
  { to: "/app/home", label: "Início", Icon: Home },
  { to: "/app/gerenciar", label: "Gerenciar", Icon: BarChart2 },
];

const BottomNav = ({
  accessContextOverride,
}: { accessContextOverride?: AccessContextData | null } = {}) => {
  const navigate = useNavigate();
  const loc = useLocation();
  const accessHook = useAccessContext();
  const context =
    accessContextOverride !== undefined ? accessContextOverride : accessHook.context;
  const user = useCurrentUser();
  const [sheetOpen, setSheetOpen] = useState(false);

  // Blindagem de rota: nunca renderiza fora de /app/*
  if (!isAppNavEligiblePath(loc.pathname)) {
    return null;
  }

  const effectiveEmail = context?.email || user?.email || null;
  const isAuthenticated = Boolean(context?.user_id || user?.uid);

  // Blindagem de pré-lançamento: quando PRE_LAUNCH_MODE = true, só renderiza para autenticado autorizado
  if (PRE_LAUNCH_MODE) {
    if (!isAuthenticated) return null;
    if (
      !isEntregadorOnlyAccount(context) &&
      !isCocoCollectorAccount(context) &&
      !canBypassPreLaunchAppLock({
        email: effectiveEmail,
        isSuperAdmin: context?.global_role === "super_admin",
      })
    ) {
      return null;
    }
  }

  const isDirectAdminRoot =
    context?.global_role === "super_admin" || isPreLaunchAllowedEmail(effectiveEmail);
  const adminAreas = getBottomNavAdminAreas(context, effectiveEmail);
  const showAdminTab = isDirectAdminRoot || adminAreas.length > 0;

  const handleAdminClick = () => {
    if (isDirectAdminRoot) {
      navigate("/admin");
      return;
    }
    if (adminAreas.length === 1) {
      navigate(adminAreas[0].path);
    } else if (adminAreas.length > 1) {
      setSheetOpen(true);
    }
  };

  const isSeuLinkActive =
    loc.pathname === "/app/config/perfil" && loc.hash === "#seu-link-ubt";

  return (
    <>
      <nav
        data-testid="bottom-nav"
        className="fixed bottom-0 left-0 right-0 min-h-16 pt-1 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-navy border-t flex items-center justify-around px-1 z-[1500]"
        style={{ borderTopColor: "rgba(255,255,255,0.07)", zIndex: 1500 }}
      >
        {navItemsBeforeLink.map(({ to, label, Icon }) => (
          <NavLink
            key={to}
            to={to}
            end
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-1 flex-1 min-w-0 px-1 h-full transition-colors ${
                isActive ? "text-green" : ""
              }`
            }
            style={({ isActive }) => ({
              color: isActive ? "#0DB87E" : "rgba(255,255,255,0.35)",
            })}
          >
            <Icon size={20} strokeWidth={2} />
            <span className="font-sans text-[10px] font-medium whitespace-nowrap leading-none">
              {label}
            </span>
          </NavLink>
        ))}

        <button
          type="button"
          onClick={() => navigate("/app/config/perfil#seu-link-ubt")}
          aria-label="Seu link UBT"
          aria-current={isSeuLinkActive ? "page" : undefined}
          data-testid="bottom-nav-seu-link-tab"
          className={`flex flex-col items-center justify-center gap-1 flex-1 min-w-0 px-1 h-full bg-transparent border-0 cursor-pointer transition-colors ${
            isSeuLinkActive ? "text-green" : ""
          }`}
          style={{
            color: isSeuLinkActive ? "#0DB87E" : "rgba(255,255,255,0.35)",
          }}
        >
          <Share2 size={20} strokeWidth={2} />
          <span className="font-sans text-[10px] font-medium whitespace-nowrap leading-none">
            Seu link
          </span>
        </button>

        <NavLink
          to="/app/config"
          end
          className={({ isActive }) =>
            `flex flex-col items-center justify-center gap-1 flex-1 min-w-0 px-1 h-full transition-colors ${
              isActive && !isSeuLinkActive ? "text-green" : ""
            }`
          }
          style={({ isActive }) => ({
            color: isActive && !isSeuLinkActive ? "#0DB87E" : "rgba(255,255,255,0.35)",
          })}
        >
          <Settings size={20} strokeWidth={2} />
          <span className="font-sans text-[10px] font-medium whitespace-nowrap leading-none">
            Config
          </span>
        </NavLink>

        {showAdminTab && (
          <button
            type="button"
            onClick={handleAdminClick}
            data-testid="bottom-nav-admin-tab"
            className="flex flex-col items-center justify-center gap-1 flex-1 min-w-0 px-1 h-full bg-transparent border-0 cursor-pointer transition-colors"
            style={{ color: "#00E676" }}
          >
            <ShieldCheck size={20} strokeWidth={2} />
            <span className="font-sans text-[10px] font-semibold whitespace-nowrap leading-none">
              Admin
            </span>
          </button>
        )}
      </nav>

      {sheetOpen && adminAreas.length > 1 && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="mobile-admin-area-sheet"
          className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-end justify-center p-4"
          style={{ zIndex: 10000 }}
          onClick={() => setSheetOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-[#121215] border border-zinc-800 p-5 space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="font-display text-sm font-extrabold text-white">
                Escolher Área Administrativa
              </span>
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                aria-label="Fechar seletor de área"
                className="w-8 h-8 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-400 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2">
              {adminAreas.map((area) => (
                <button
                  key={area.id}
                  type="button"
                  onClick={() => {
                    setSheetOpen(false);
                    navigate(area.path);
                  }}
                  className="w-full text-left p-3 rounded-2xl bg-[#09090B] hover:bg-zinc-900 border border-zinc-800 hover:border-[#00E676]/40 flex items-center gap-3 cursor-pointer"
                >
                  <div className="w-9 h-9 rounded-xl bg-[#00E676]/15 border border-[#00E676]/30 flex items-center justify-center text-[#00E676] shrink-0">
                    {area.kind === "establishment" ? (
                      <Store className="w-4 h-4" />
                    ) : area.kind === "association" ? (
                      <Building2 className="w-4 h-4" />
                    ) : (
                      <ShieldCheck className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white truncate">{area.label}</div>
                    <div className="text-[11px] text-zinc-400 truncate">{area.sublabel}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default BottomNav;
