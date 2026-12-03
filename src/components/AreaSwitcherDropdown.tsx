import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Building2, Check, ChevronDown, Shield, Smartphone } from "lucide-react";
import {
  getAvailableAreas,
  type AccessContextData,
  type SwitchableArea,
} from "@/lib/accessControl";
import { useAccessContext } from "@/hooks/useAccessContext";

export interface AreaSwitcherDropdownProps {
  /** Permite injetar contexto já carregado para evitar fetch extra */
  accessContext?: AccessContextData | null;
  /** Em headers do App, normalmente visível em desktop/notebook (md+); no AdminLayout, sempre visível */
  desktopOnly?: boolean;
  className?: string;
}

export function AreaSwitcherDropdown({
  accessContext,
  desktopOnly = false,
  className = "",
}: AreaSwitcherDropdownProps) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const hook = useAccessContext();
  const ctx = accessContext !== undefined ? accessContext : hook.context;

  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [open]);

  const areas = getAvailableAreas(ctx);

  // Usuário comum sem áreas extras não precisa de switcher
  if (!ctx || !ctx.has_admin_access || areas.length === 0) {
    return null;
  }

  // Se CNPJ tem apenas 1 área, ainda exibe o indicador da área ativa sem opção de App
  const activeArea: SwitchableArea =
    areas.find((a) => {
      if (a.kind === "app") return pathname.startsWith("/app");
      if (a.kind === "association" && a.membership) {
        if (a.membership.categoria === "coleta_seletiva") return pathname.startsWith("/admin/coco");
        if (a.membership.categoria === "mototaxi") return pathname.startsWith("/admin/mototaxistas");
        if (a.membership.categoria === "carros") return pathname.startsWith("/admin/carros");
        if (a.membership.categoria === "ambulantes") return pathname.startsWith("/admin/ambulantes");
        if (a.membership.categoria === "diaristas") return pathname.startsWith("/admin/diaristas");
      }
      return pathname.startsWith("/admin");
    }) || areas[0];

  const handleSelect = (area: SwitchableArea) => {
    setOpen(false);
    navigate(area.path);
  };

  return (
    <div
      ref={containerRef}
      data-testid="area-switcher-dropdown"
      className={`relative ${desktopOnly ? "hidden md:inline-flex" : "inline-flex"} ${className}`}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid="area-switcher-trigger"
        className="h-9 px-3 rounded-xl bg-[#121215] hover:bg-zinc-900 border border-zinc-700 hover:border-[#00E676]/60 text-zinc-100 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors"
      >
        {activeArea.kind === "app" ? (
          <Smartphone className="w-3.5 h-3.5 text-[#00E676] shrink-0" />
        ) : activeArea.kind === "association" ? (
          <Building2 className="w-3.5 h-3.5 text-[#00E676] shrink-0" />
        ) : (
          <Shield className="w-3.5 h-3.5 text-[#00E676] shrink-0" />
        )}
        <span className="max-w-[190px] truncate">{activeArea.label}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-zinc-400 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div
          role="menu"
          data-testid="area-switcher-menu"
          className="absolute right-0 top-11 z-50 w-72 rounded-2xl bg-[#121215] border border-zinc-800 p-1.5 shadow-2xl space-y-1"
        >
          <div className="px-2.5 py-1.5 text-[10px] font-mono uppercase tracking-wider text-zinc-500">
            Alternar Área ({ctx.is_cnpj ? "Conta CNPJ" : "Conta CPF"})
          </div>

          {areas.map((area) => {
            const isSelected = area.id === activeArea.id;
            return (
              <button
                key={area.id}
                type="button"
                role="menuitem"
                onClick={() => handleSelect(area)}
                className={`w-full text-left px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 cursor-pointer border-0 transition-colors ${
                  isSelected
                    ? "bg-[#00E676]/15 text-[#00E676]"
                    : "bg-transparent hover:bg-zinc-900 text-zinc-200"
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  {area.kind === "app" ? (
                    <Smartphone className="w-4 h-4 shrink-0 mt-0.5 text-[#00E676]" />
                  ) : area.kind === "association" ? (
                    <Building2 className="w-4 h-4 shrink-0 mt-0.5 text-[#00E676]" />
                  ) : (
                    <Shield className="w-4 h-4 shrink-0 mt-0.5 text-[#00E676]" />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-bold truncate">{area.label}</div>
                    <div className="text-[10px] text-zinc-400 truncate">{area.sublabel}</div>
                  </div>
                </div>
                {isSelected && <Check className="w-3.5 h-3.5 text-[#00E676] shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default AreaSwitcherDropdown;
