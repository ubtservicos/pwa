import { useState, useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import GuidedOnboarding from "@/components/app/GuidedOnboarding";
import { UserWelcomeOnboardModal } from "@/components/funnel/UserWelcomeOnboardModal";
import { UserPixKeyStepModal } from "@/components/funnel/UserPixKeyStepModal";
import { useActivationStatus } from "@/hooks/useActivationStatus";
import {
  MapPin,
  Anchor,
  Bike,
  Car,
  ShoppingBag,
  Sparkles,
  Scissors,
  Wine,
  Pizza,
  Palette,
  PawPrint,
  Wrench,
  Dumbbell,
  Recycle,
  Clock,
  ChevronRight,
  AlertTriangle,
  type LucideIcon,
} from "lucide-react";
import { setCurrentUid, useCurrentUser } from "@/hooks/useCurrentUser";
import { supabase } from "@/lib/supabase";
import { getStatusRules, STATUS_THEMES } from "@/lib/statusRules";
import { formatOrderStatusPtBr } from "@/lib/orderStatusPtBr";
import InAppNotificationBell from "@/components/notifications/InAppNotificationBell";
import { ActivationNextStepCard } from "@/components/ActivationNextStepCard";
import { AreaSwitcherDropdown } from "@/components/AreaSwitcherDropdown";
import { useAccessContext } from "@/hooks/useAccessContext";
import {
  hasEffectiveAdminDestination,
  resolveAdminDestination,
  resolveEstablishmentAppHomeRoute,
} from "@/lib/accessControl";
import { isVerticalEnabled, sortVerticalItems, type VerticalKey } from "@/config/verticalFlags";
import { useVerticalFlags } from "@/hooks/useVerticalFlags";
import {
  getOnlineCountForVertical,
  useHomeOnlineProviderCounts,
} from "@/hooks/useHomeOnlineProviderCounts";
import {
  HML_FOUNDER_EMAIL,
  isHmlFounderSwitcherEnabled,
  openHmlPersonaSwitcherModal,
} from "@/lib/hmlOnlyGate";
import { findHmlPersonaByEmail } from "@/lib/hmlPersonasRegistry";

interface ServiceItem {
  label: string;
  Icon: LucideIcon;
  to?: string;
  available: boolean;
  socialImpact?: boolean;
  vertical?: VerticalKey;
}

const ALL_SERVICES: Array<ServiceItem & { vertical?: VerticalKey }> = [
  { label: "Mototaxi", Icon: Bike, to: "/app/mototaxi", available: true, vertical: "mototaxi" },
  { label: "Carros", Icon: Car, to: "/app/carros", available: true, vertical: "carros" },
  { label: "Ambulantes", Icon: ShoppingBag, to: "/app/ambulantes", available: true, vertical: "ambulantes" },
  { label: "Diaristas", Icon: Sparkles, to: "/app/diaristas", available: true, vertical: "diaristas" },
  { label: "Côco & Cia", Icon: Recycle, to: "/app/coco", available: true, vertical: "coco_cia", socialImpact: true },
  { label: "Adegas", Icon: Wine, to: "/app/adegas", available: true, vertical: "adegas" },
  { label: "Pizzas", Icon: Pizza, to: "/app/pizzas", available: true, vertical: "pizzas" },
  { label: "Arte & Cultura", Icon: Palette, to: "/app/arte-cultura", available: true, vertical: "arte_cultura", socialImpact: true },
  { label: "Barcos", Icon: Anchor, to: "/app/barcos", available: true, vertical: "barcos" },
  { label: "Beleza", Icon: Scissors, available: false },
  { label: "Casa & Reparos", Icon: Wrench, available: false },
  { label: "Esportes & Bem-estar", Icon: Dumbbell, available: false },
  { label: "Pets", Icon: PawPrint, to: "/app/pets", available: true, vertical: "pets" },
];

const EXTRA_VERTICAL_KEY_BY_LABEL: Record<string, VerticalKey> = {
  Beleza: "beleza",
  "Casa & Reparos": "casa_reparos",
  "Esportes & Bem-estar": "esportes_bem_estar",
};

export const getVisibleServices = (
  checkActive?: (vertical: VerticalKey) => boolean,
  hasOverride?: (vertical: VerticalKey) => boolean,
): ServiceItem[] =>
  sortVerticalItems(
    ALL_SERVICES.map((s) => {
      const verticalKey = s.vertical ?? EXTRA_VERTICAL_KEY_BY_LABEL[s.label];
      const enabled =
        verticalKey && hasOverride?.(verticalKey) && checkActive
          ? checkActive(verticalKey)
          : s.available && (!s.vertical || (checkActive ? checkActive(s.vertical) : isVerticalEnabled(s.vertical)));
      return {
        label: s.label,
        Icon: s.Icon,
        to: enabled ? s.to : undefined,
        available: enabled,
        socialImpact: Boolean(s.socialImpact),
        vertical: verticalKey,
      };
    }),
  );

interface ActiveOrder {
  id: string;
  modalidade?: string;
  status: string;
  total?: number;
  created_at: string;
  prestador_id?: string;
  delivery_address?: string;
}

const AppHome = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useCurrentUser();
  const { context: accessCtx } = useAccessContext();
  const { isVerticalActive, hasFlagOverride } = useVerticalFlags();
  const { counts: onlineProviderCounts, loaded: onlineCountsLoaded } = useHomeOnlineProviderCounts(
    accessCtx?.email || user?.email,
  );
  const {
    status: activationStatus,
    hasPixKey,
    welcomeModalSeenAt,
    hasGodparentCommission,
    godparentCommissionTotal,
    refresh: refreshActivation,
  } = useActivationStatus();
  const services = getVisibleServices(
    (v) => isVerticalActive(v),
    (v) => hasFlagOverride(v),
  );
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showWelcomeOnboardModal, setShowWelcomeOnboardModal] = useState(false);
  const [welcomeDismissedLocally, setWelcomeDismissedLocally] = useState(false);
  const [showGodparentPixModal, setShowGodparentPixModal] = useState(false);
  const [godparentPixDismissed, setGodparentPixDismissed] = useState(false);
  const [activeOrders, setActiveOrders] = useState<ActiveOrder[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [sessionEmail, setSessionEmail] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (typeof supabase?.auth?.getSession === "function") {
      void Promise.resolve(supabase.auth.getSession())
        .then((res) => {
          if (active) setSessionEmail(res?.data?.session?.user?.email ?? null);
        })
        .catch(() => undefined);
    }
    const sub =
      typeof supabase?.auth?.onAuthStateChange === "function"
        ? supabase.auth.onAuthStateChange((_evt, session) => {
            if (active) setSessionEmail(session?.user?.email ?? null);
          })
        : null;
    return () => {
      active = false;
      sub?.data?.subscription?.unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    const estabHome = resolveEstablishmentAppHomeRoute(accessCtx);
    if (estabHome) {
      navigate(estabHome, { replace: true });
      return;
    }
    if (accessCtx?.is_cnpj && hasEffectiveAdminDestination(accessCtx)) {
      const dest = resolveAdminDestination(accessCtx);
      if (dest && dest !== "/app/home") {
        navigate(dest, { replace: true });
      }
    }
  }, [accessCtx, navigate]);

  // Step 1 do Funil (Onboard): Modal de Boas-Vindas no 1º acesso pós-cadastro
  useEffect(() => {
    if (user.isLoading || welcomeDismissedLocally) return;
    const params = new URLSearchParams(location.search || "");
    const forcedByQuery = params.get("boas-vindas") === "1";
    const forcedBySession =
      typeof sessionStorage !== "undefined" &&
      sessionStorage.getItem("ubt_show_welcome_onboard_modal") === "1";
    const effectiveUid = activationStatus?.user_id || user.uid;
    const locallySeen = effectiveUid
      ? localStorage.getItem(`ubt_welcome_seen_${effectiveUid}`) === "1"
      : localStorage.getItem("ubt_welcome_seen_any") === "1";
    const dbUnseen = Boolean(activationStatus?.user_id && !welcomeModalSeenAt && !locallySeen);

    if (forcedByQuery || forcedBySession || dbUnseen) {
      setShowWelcomeOnboardModal(true);
      setShowOnboarding(false);
    }
  }, [
    user.isLoading,
    user.uid,
    location.search,
    activationStatus?.user_id,
    welcomeModalSeenAt,
    welcomeDismissedLocally,
  ]);

  // Step 2 do Funil (Chave-Pix): Gatilho 1 — 1º recebimento de % de apadrinhamento sem Chave-Pix
  useEffect(() => {
    if (showWelcomeOnboardModal || godparentPixDismissed) return;
    if (activationStatus?.user_id && hasGodparentCommission && !hasPixKey) {
      setShowGodparentPixModal(true);
    }
  }, [
    showWelcomeOnboardModal,
    godparentPixDismissed,
    activationStatus?.user_id,
    hasGodparentCommission,
    hasPixKey,
  ]);

  useEffect(() => {
    if (showWelcomeOnboardModal) return;
    const isTourCompleted =
      localStorage.getItem("ubt_onboarded_cliente") === "true" ||
      localStorage.getItem("ubt_tour_completed_cliente") === "true" ||
      localStorage.getItem("tour_completed") === "true" ||
      (user.uid ? localStorage.getItem(`ubt_tour_completed_${user.uid}`) === "true" : false);

    if (!isTourCompleted && !user.isLoading) {
      setShowOnboarding(true);
    }
  }, [user.uid, user.isLoading, showWelcomeOnboardModal]);

  useEffect(() => {
    let isMounted = true;
    const fetchActiveOrders = async () => {
      if (!user.uid) {
        if (isMounted) {
          setActiveOrders([]);
          setLoadingOrders(false);
        }
        return;
      }
      try {
        setLoadingOrders(true);
        const ambulantesActive = isVerticalActive("ambulantes");
        const diaristasActive = isVerticalActive("diaristas");
        const cocoActive = isVerticalActive("coco_cia");
        const adegasActive = isVerticalActive("adegas");
        const pizzasActive = isVerticalActive("pizzas");
        const [pedidosRes, carrosRes, diaristasRes, cocoRes, adegasRes, pizzasRes] = await Promise.all([
          ambulantesActive
            ? supabase
                .from("pedidos")
                .select("id, modalidade, status, total, created_at, prestador_id, delivery_address")
                .eq("tomador_id", user.uid)
                .in("status", ["pending", "confirmed", "preparing", "ready", "completed"])
                .order("created_at", { ascending: false })
                .limit(5)
            : Promise.resolve({ data: [], error: null }),
          supabase
            .from("carro_corridas")
            .select("id, status, estimated_price, final_price, created_at, prestador_id, destination, origin")
            .eq("tomador_id", user.uid)
            .in("status", ["searching", "accepted", "arriving", "in_progress", "completed"])
            .order("created_at", { ascending: false })
            .limit(5),
          diaristasActive
            ? supabase
                .from("diarista_agendamentos")
                .select("id, status, valor_total, data, hora, local, created_at, diarista_id")
                .eq("tomador_id", user.uid)
                .in("status", ["pending_confirm", "confirmed", "in_progress", "completed"])
                .order("created_at", { ascending: false })
                .limit(5)
            : Promise.resolve({ data: [], error: null }),
          cocoActive
            ? supabase
                .from("coco_pontos")
                .select("id, status, address, material, horario_previsto, created_at")
                .eq("tomador_id", user.uid)
                .eq("status", "aguardando")
                .order("created_at", { ascending: false })
                .limit(5)
            : Promise.resolve({ data: [], error: null }),
          adegasActive
            ? supabase
                .from("adega_pedidos")
                .select("id, modalidade, status, total, created_at, prestador_id, endereco_entrega")
                .eq("tomador_id", user.uid)
                .in("status", ["pending", "confirmed", "preparing", "out_for_delivery", "ready_for_pickup"])
                .order("created_at", { ascending: false })
                .limit(5)
            : Promise.resolve({ data: [], error: null }),
          pizzasActive
            ? supabase
                .from("pizza_pedidos")
                .select("id, modalidade, status, total, created_at, prestador_id, endereco_entrega")
                .eq("tomador_id", user.uid)
                .in("status", ["pending", "confirmed", "preparing", "out_for_delivery", "ready_for_pickup"])
                .order("created_at", { ascending: false })
                .limit(5)
            : Promise.resolve({ data: [], error: null }),
        ]);

        const merged: ActiveOrder[] = [];
        if (!pedidosRes.error && Array.isArray(pedidosRes.data)) {
          for (const ped of pedidosRes.data as ActiveOrder[]) {
            merged.push({
              ...ped,
              modalidade: "ambulante",
            });
          }
        }
        if (!carrosRes.error && Array.isArray(carrosRes.data)) {
          for (const ride of carrosRes.data as any[]) {
            const destObj = typeof ride.destination === "string" ? (() => { try { return JSON.parse(ride.destination); } catch { return { address: ride.destination }; } })() : ride.destination;
            const origObj = typeof ride.origin === "string" ? (() => { try { return JSON.parse(ride.origin); } catch { return { address: ride.origin }; } })() : ride.origin;
            merged.push({
              id: ride.id,
              modalidade: "carros",
              status: ride.status,
              total: Number(ride.final_price || ride.estimated_price || 0),
              created_at: ride.created_at,
              prestador_id: ride.prestador_id,
              delivery_address: destObj?.address || origObj?.address || undefined,
            });
          }
        }
        if (!diaristasRes.error && Array.isArray(diaristasRes.data)) {
          for (const ag of diaristasRes.data as any[]) {
            const locObj = typeof ag.local === "string" ? (() => { try { return JSON.parse(ag.local); } catch { return { endereco: ag.local }; } })() : ag.local;
            const datePart = ag.data ? `${ag.data.split("-").reverse().join("/")} às ${String(ag.hora || "").slice(0, 5)}` : "";
            merged.push({
              id: ag.id,
              modalidade: "diarista",
              status: ag.status,
              total: Number(ag.valor_total || 0),
              created_at: ag.created_at || (ag.data ? `${ag.data}T${ag.hora || "08:00"}:00` : new Date().toISOString()),
              prestador_id: ag.diarista_id,
              delivery_address: [datePart, locObj?.endereco].filter(Boolean).join(" · ") || undefined,
            });
          }
        }
        if (!cocoRes.error && Array.isArray(cocoRes.data)) {
          for (const pt of cocoRes.data as any[]) {
            merged.push({
              id: pt.id,
              modalidade: "coco",
              status: pt.status || "aguardando",
              total: 0,
              created_at: pt.created_at || new Date().toISOString(),
              delivery_address: [pt.address, pt.horario_previsto].filter(Boolean).join(" · ") || undefined,
            });
          }
        }
        if (!adegasRes.error && Array.isArray(adegasRes.data)) {
          for (const ad of adegasRes.data as any[]) {
            merged.push({
              id: ad.id,
              modalidade: "adega",
              status: ad.status || "pending",
              total: Number(ad.total || 0),
              created_at: ad.created_at || new Date().toISOString(),
              prestador_id: ad.prestador_id,
              delivery_address: ad.endereco_entrega || (ad.modalidade === "retirada" ? "Retirada no balcão" : undefined),
            });
          }
        }
        if (!pizzasRes.error && Array.isArray(pizzasRes.data)) {
          for (const pz of pizzasRes.data as any[]) {
            merged.push({
              id: pz.id,
              modalidade: "pizza",
              status: pz.status || "pending",
              total: Number(pz.total || 0),
              created_at: pz.created_at || new Date().toISOString(),
              prestador_id: pz.prestador_id,
              delivery_address: pz.endereco_entrega || (pz.modalidade === "retirada" ? "Retirada no balcão" : undefined),
            });
          }
        }
        merged.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

        if (isMounted) {
          setActiveOrders(merged.slice(0, 5));
        }
      } catch (err) {
        console.error("Erro ao buscar pedidos ativos:", err);
        if (isMounted) setActiveOrders([]);
      } finally {
        if (isMounted) setLoadingOrders(false);
      }
    };

    fetchActiveOrders();
    return () => { isMounted = false; };
  }, [user.uid]);

  // Load status rules and find rule for current user status
  const rules = getStatusRules();
  const activeRule = user.status && user.status !== "active" ? rules.find((r) => r.key === user.status) : null;
  const colors = activeRule ? (STATUS_THEMES[activeRule.theme] || STATUS_THEMES.Grey) : null;

  if (activeRule && activeRule.blockLogin) {
    return (
      <div
        className="min-h-[100svh] bg-[#0A1128] text-white flex flex-col items-center justify-center p-6 text-center"
        style={{ fontFamily: "DM Sans" }}
      >
        <div
          style={{
            padding: 24,
            borderRadius: "50%",
            background: colors?.bg || "rgba(232,64,64,0.15)",
            color: colors?.color || "#E84040",
            marginBottom: 24,
          }}
        >
          <AlertTriangle size={48} />
        </div>
        <h1 style={{ fontFamily: "Syne", fontSize: 24, fontWeight: 700, color: "white", marginBottom: 12 }}>
          Conta sob {activeRule.label}
        </h1>
        <p style={{ fontSize: 15, color: "rgba(255,255,255,0.70)", maxWidth: 360, lineHeight: 1.6, marginBottom: 20 }}>
          Sua conta foi suspensa temporariamente sob a regra administrativa de <strong>{activeRule.label}</strong> do Superapp UBT.
        </p>

        {/* List of active blocks */}
        <div
          style={{
            background: "rgba(255,255,255,0.05)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: 12,
            padding: 16,
            marginBottom: 28,
            textAlign: "left",
            width: "100%",
            maxWidth: 360,
          }}
        >
          <span style={{ fontSize: 12, fontWeight: 600, color: "rgba(255,255,255,0.50)", display: "block", marginBottom: 8 }}>
            Restrições de Conta Ativas:
          </span>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: "rgba(255,255,255,0.85)", display: "flex", flexDirection: "column", gap: 5 }}>
            {activeRule.blockLogin && <li>Bloqueio de acesso ao aplicativo</li>}
            {activeRule.blockRequests && <li>Bloqueio de solicitação de serviços</li>}
            {activeRule.blockChat && <li>Bloqueio de envio de mensagens no chat</li>}
            {activeRule.blockPayments && <li>Bloqueio de pagamentos e saques</li>}
            {activeRule.hideProfile && <li>Ocultação do perfil em pesquisas públicas</li>}
          </ul>
          {activeRule.durationDays && (
            <span style={{ display: "block", fontSize: 11, color: "rgba(255,255,255,0.40)", marginTop: 12 }}>
              Duração estimada: {activeRule.durationDays} dias
            </span>
          )}
        </div>

        <button
          onClick={async () => {
            await supabase.auth.signOut();
            window.location.href = "/login";
          }}
          style={{
            background: colors?.color || "#E84040",
            color: "white",
            border: "none",
            borderRadius: 12,
            padding: "12px 28px",
            fontSize: 14,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          Sair da Conta
        </button>
      </div>
    );
  }

  const userName = user.name || "Visitante";
  const initials = userName
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div
      className="min-h-[100svh] bg-navy text-white overflow-y-auto"
      style={{ padding: "24px", paddingBottom: "96px" }}
    >
      {activeRule && (
        <div
          style={{
            background: colors?.bg || "rgba(245,166,35,0.1)",
            border: `1px solid ${colors?.border || "rgba(245,166,35,0.2)"}`,
            color: colors?.color || "#F5A623",
            borderRadius: 14,
            padding: 16,
            marginBottom: 20,
            fontFamily: "DM Sans",
            fontSize: 13,
            lineHeight: 1.5,
            display: "flex",
            flexDirection: "column",
            gap: 6
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 700 }}>
            <AlertTriangle size={16} /> Atenção: Conta sob {activeRule.label}
          </div>
          <div>
            Sua conta está sob o status <strong>{activeRule.label}</strong>.
            As seguintes restrições estão ativas para você:
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 4 }}>
            {activeRule.blockRequests && <span style={{ background: "rgba(255,255,255,0.15)", borderRadius: 6, padding: "2px 6px", fontSize: 11 }}>Solicitar serviços</span>}
            {activeRule.blockChat && <span style={{ background: "rgba(255,255,255,0.15)", borderRadius: 6, padding: "2px 6px", fontSize: 11 }}>Chat e mensagens</span>}
            {activeRule.blockPayments && <span style={{ background: "rgba(255,255,255,0.15)", borderRadius: 6, padding: "2px 6px", fontSize: 11 }}>Pagamentos/Saques</span>}
            {activeRule.hideProfile && <span style={{ background: "rgba(255,255,255,0.15)", borderRadius: 6, padding: "2px 6px", fontSize: 11 }}>Perfil oculto</span>}
          </div>
        </div>
      )}

      {/* Header */}
      <header className="flex items-start justify-between">
        <div>
          <h1 className="font-display text-[20px] font-bold text-white">
            Olá, {userName.split(" ")[0]} 👋
          </h1>
          <div
            className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full"
            style={{ background: "rgba(255,255,255,0.05)" }}
          >
            <MapPin size={14} style={{ color: "#0DB87E" }} />
            <span
              className="font-sans text-[13px]"
              style={{ color: "rgba(255,255,255,0.70)" }}
            >
              Ubatuba, SP
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <AreaSwitcherDropdown desktopOnly />
          <InAppNotificationBell />

          {(() => {
            const effectiveHeaderEmail = accessCtx?.email || user?.email || sessionEmail || null;
            const hmlSwitcherOn = isHmlFounderSwitcherEnabled(effectiveHeaderEmail);
            const isSwitchedPersona =
              hmlSwitcherOn &&
              Boolean(effectiveHeaderEmail) &&
              effectiveHeaderEmail!.trim().toLowerCase() !== HML_FOUNDER_EMAIL;
            const switchedPersona = isSwitchedPersona
              ? findHmlPersonaByEmail(effectiveHeaderEmail)
              : undefined;

            return (
              <div className="flex items-center gap-2">
                {isSwitchedPersona && (
                  <button
                    type="button"
                    data-testid="app-home-hml-persona-pill"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      openHmlPersonaSwitcherModal();
                    }}
                    className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-full bg-amber-500/15 border border-amber-400/50 text-[10px] font-bold text-amber-300 cursor-pointer"
                  >
                    <span>🧪</span>
                    <span className="max-w-[110px] truncate">
                      {switchedPersona ? `#${switchedPersona.order} ${switchedPersona.vertical}` : "HML"}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="app-home-header-avatar"
                  aria-label={hmlSwitcherOn ? "Trocar Usuário de Teste (HML) ou abrir Perfil" : "Abrir perfil"}
                  title={hmlSwitcherOn ? "Trocar Usuário de Teste (HML)" : "Configurações > Perfil"}
                  className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer border-0 transition-all ${
                    hmlSwitcherOn
                      ? "ring-2 ring-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.4)]"
                      : ""
                  }`}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (hmlSwitcherOn) {
                      openHmlPersonaSwitcherModal();
                    } else {
                      navigate("/app/config/perfil");
                    }
                  }}
                  style={{ background: "rgba(13,184,126,0.15)" }}
                >
                  <span
                    className="font-display text-[14px] font-bold"
                    style={{ color: "#0DB87E" }}
                  >
                    {initials}
                  </span>
                </button>
              </div>
            );
          })()}
        </div>
      </header>

      {/* Toggle Comprar / Vender no Topo */}
      <section className="mt-5 flex">
        <div
          className="inline-flex items-center rounded-full p-1 w-full"
          style={{ background: "rgba(255,255,255,0.06)" }}
        >
          <button
            type="button"
            data-testid="mode-tab-comprar"
            className="rounded-full font-display text-[13px] font-semibold text-white flex-1 shadow-sm"
            style={{
              background: "#0DB87E",
              padding: "8px 0",
            }}
          >
            Comprar
          </button>
          <button
            type="button"
            data-testid="mode-tab-vender"
            onClick={() => {
              const activeRideStr = sessionStorage.getItem("ubt_active_ride");
              if (activeRideStr) {
                try {
                  const activeRide = JSON.parse(activeRideStr);
                  if (activeRide.prestador_id && activeRide.prestador_id !== user.uid) {
                    sessionStorage.removeItem("ubt_active_ride");
                  }
                } catch {
                  sessionStorage.removeItem("ubt_active_ride");
                }
              }
              navigate("/app/prestador/home");
            }}
            className="font-sans text-[13px] flex-1"
            style={{
              color: "rgba(255,255,255,0.45)",
              padding: "8px 0",
            }}
          >
            Vender
          </button>
        </div>
      </section>

      {/* Trilha de Ativação Progressiva (1 passo por vez) */}
      <ActivationNextStepCard returnTo="/app/home" className="mt-5" />

      {/* Services */}
      <section className="mt-7">
        <p
          className="font-sans text-[11px] font-semibold uppercase"
          style={{
            color: "rgba(255,255,255,0.40)",
            letterSpacing: "1.5px",
          }}
        >
          O que você precisa?
        </p>
        <div className="mt-4 grid grid-cols-3 gap-3" data-testid="app-home-services-grid">
          {services.map(({ label, Icon, to, available, socialImpact, vertical }) => {
            const cardSlug = label
              .toLowerCase()
              .normalize("NFD")
              .replace(/[\u0300-\u036f]/g, "")
              .replace(/[^a-z0-9]+/g, "-")
              .replace(/(^-|-$)/g, "");
            const showOnlineCounter =
              available && vertical !== "arte_cultura" && vertical !== "coco_cia";
            const onlineCount = showOnlineCounter
              ? getOnlineCountForVertical(onlineProviderCounts, vertical)
              : null;
            return (
              <button
                key={label}
                type="button"
                data-testid={`app-service-card-${cardSlug}`}
                data-social-impact={socialImpact ? "true" : "false"}
                disabled={!available}
                aria-disabled={!available}
                onClick={() => {
                  if (activeRule && activeRule.blockRequests) {
                    alert(`Solicitação de serviços bloqueada devido ao status: ${activeRule.label}`);
                    return;
                  }
                  available && to && navigate(to);
                }}
                className="relative flex flex-col items-center gap-1.5 rounded-2xl transition-transform active:scale-95"
                style={{
                  background: socialImpact ? "#00E676" : "rgba(255,255,255,0.06)",
                  border: socialImpact ? "1px solid #00E676" : "1px solid rgba(255,255,255,0.08)",
                  padding: "16px 10px 12px",
                  opacity: available ? 1 : socialImpact ? 0.88 : 0.4,
                  cursor: available ? "pointer" : "not-allowed",
                }}
              >
                {!available && (
                  <span
                    className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-full font-sans text-[9px] font-semibold"
                    style={{
                      background: socialImpact ? "#09090B" : "rgba(255,255,255,0.10)",
                      color: socialImpact ? "#00E676" : "rgba(255,255,255,0.55)",
                    }}
                  >
                    Em breve
                  </span>
                )}
                <span
                  className="w-12 h-12 rounded-xl flex items-center justify-center"
                  style={{
                    background: socialImpact ? "#09090B" : "rgba(13,184,126,0.12)",
                  }}
                >
                  <Icon size={24} style={{ color: socialImpact ? "#00E676" : "#0DB87E" }} />
                </span>
                <span
                  className="font-sans text-[12px] text-center leading-tight"
                  style={{
                    color: socialImpact ? "#09090B" : "#FFFFFF",
                    fontWeight: socialImpact ? 700 : 500,
                  }}
                >
                  {label}
                </span>
                {showOnlineCounter && (
                  <span
                    data-testid={`app-service-online-count-${cardSlug}`}
                    data-online-state={
                      !onlineCountsLoaded || onlineCount === null
                        ? "loading"
                        : onlineCount > 0
                          ? "active"
                          : "zero"
                    }
                    className="mt-auto pt-1 min-h-[16px] flex items-center justify-center gap-1 whitespace-nowrap"
                  >
                    {onlineCountsLoaded && onlineCount !== null ? (
                      <>
                        <span
                          aria-hidden="true"
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            onlineCount > 0
                              ? socialImpact
                                ? "bg-[#09090B]"
                                : "bg-emerald-400"
                              : socialImpact
                                ? "bg-[#09090B]/40"
                                : "bg-zinc-600"
                          }`}
                        />
                        <span
                          className={`text-[11px] leading-none whitespace-nowrap ${
                            onlineCount > 0
                              ? socialImpact
                                ? "font-semibold text-[#09090B]"
                                : "font-medium text-emerald-300/90"
                              : socialImpact
                                ? "font-medium text-[#09090B]/65"
                                : "font-normal text-zinc-500"
                          }`}
                        >
                          {onlineCount} online
                        </span>
                      </>
                    ) : null}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>


      {/* Pedidos em Andamento */}
      <section className="mt-8">
        <div className="flex items-center justify-between">
          <p
            className="font-sans text-[11px] font-semibold uppercase"
            style={{
              color: "rgba(255,255,255,0.40)",
              letterSpacing: "1.5px",
            }}
          >
            Pedidos em Andamento
          </p>
          {activeOrders.length > 0 && (
            <button
              onClick={() => navigate("/app/pedidos")}
              style={{ background: "none", border: "none", color: "#0DB87E", fontSize: 12, fontFamily: "DM Sans", cursor: "pointer" }}
            >
              Ver todos
            </button>
          )}
        </div>
        
        <div className="mt-4 flex flex-col gap-3">
          {loadingOrders ? (
            <div
              style={{
                background: "rgba(255,255,255,0.03)",
                borderRadius: 16,
                padding: "20px 16px",
                textAlign: "center",
                color: "rgba(255,255,255,0.4)",
                fontFamily: "DM Sans",
                fontSize: 13,
              }}
            >
              Carregando pedidos em andamento...
            </div>
          ) : activeOrders.length === 0 ? (
            /* Empty State Limpo */
            <div
              style={{
                background: "rgba(255,255,255,0.03)",
                border: "1px dashed rgba(255,255,255,0.08)",
                borderRadius: 16,
                padding: "28px 16px",
                textAlign: "center",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 8,
              }}
            >
              <div
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: "50%",
                  background: "rgba(255,255,255,0.05)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "rgba(255,255,255,0.4)",
                  marginBottom: 2,
                }}
              >
                <Clock size={20} />
              </div>
              <p
                style={{
                  fontFamily: "DM Sans",
                  fontSize: 14,
                  fontWeight: 600,
                  color: "rgba(255,255,255,0.75)",
                  margin: 0,
                }}
              >
                Nenhum pedido em andamento
              </p>
              <p
                style={{
                  fontFamily: "DM Sans",
                  fontSize: 12,
                  color: "rgba(255,255,255,0.4)",
                  margin: 0,
                  maxWidth: 260,
                  lineHeight: 1.5,
                }}
              >
                Seus chamados ativos e agendamentos confirmados aparecerão aqui em tempo real.
              </p>
            </div>
          ) : (
            activeOrders.map((order) => {
              const modalidadeLabel =
                order.modalidade === "mototaxi"
                  ? "Mototáxi"
                  : order.modalidade === "carros" || order.modalidade === "carro"
                  ? "Carros"
                  : order.modalidade === "diarista"
                  ? "Diarista"
                  : order.modalidade === "ambulante"
                  ? "Ambulante"
                  : order.modalidade === "adega"
                  ? "Adega"
                  : order.modalidade === "pizza"
                  ? "Pizza"
                  : order.modalidade === "coco"
                  ? "Côco & Cia"
                  : "Serviço";

              const ModalidadeIcon =
                order.modalidade === "mototaxi"
                  ? Bike
                  : order.modalidade === "carros" || order.modalidade === "carro"
                  ? Car
                  : order.modalidade === "diarista"
                  ? Sparkles
                  : order.modalidade === "adega"
                  ? Wine
                  : order.modalidade === "pizza"
                  ? Pizza
                  : order.modalidade === "coco"
                  ? Recycle
                  : ShoppingBag;

              const formattedDate = new Date(order.created_at).toLocaleString("pt-BR", {
                dateStyle: "short",
                timeStyle: "short",
              });

              return (
                <div
                  key={order.id}
                  style={{
                    background: "rgba(255,255,255,0.04)",
                    border: "1px solid rgba(255,255,255,0.08)",
                    borderRadius: 16,
                    padding: 16,
                  }}
                >
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <div
                        style={{
                          width: 28,
                          height: 28,
                          borderRadius: 8,
                          background: "rgba(13,184,126,0.15)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <ModalidadeIcon size={14} color="#0DB87E" />
                      </div>
                      <span style={{ fontFamily: "Syne", fontSize: 14, fontWeight: 700, color: "white" }}>
                        {modalidadeLabel}
                      </span>
                    </div>
                    <span
                      style={{
                        padding: "4px 8px",
                        borderRadius: 999,
                        background: "rgba(243,156,18,0.15)",
                        color: "#F39C12",
                        fontSize: 10,
                        fontFamily: "DM Sans",
                        fontWeight: 600,
                        textTransform: "capitalize",
                      }}
                    >
                      {formatOrderStatusPtBr(order.status)}
                    </span>
                  </div>

                  {order.delivery_address && (
                    <p style={{ fontFamily: "DM Sans", fontSize: 13, color: "rgba(255,255,255,0.6)", margin: "0 0 4px 0" }}>
                      {order.delivery_address}
                    </p>
                  )}

                  <div className="flex items-center gap-2 mb-4">
                    <Clock size={12} color="rgba(255,255,255,0.4)" />
                    <span style={{ fontFamily: "DM Sans", fontSize: 12, color: "rgba(255,255,255,0.4)" }}>
                      {formattedDate}
                    </span>
                  </div>

                  <button
                    onClick={() =>
                      navigate(
                        order.modalidade === "carros" || order.modalidade === "carro"
                          ? "/app/carros"
                          : order.modalidade === "ambulante"
                            ? `/app/ambulantes/pedido/${order.id}`
                            : order.modalidade === "adega"
                              ? `/app/adegas/pedido/${order.id}`
                              : order.modalidade === "pizza"
                                ? `/app/pizzas/pedido/${order.id}`
                                : order.modalidade === "diarista"
                                ? `/app/diaristas/agendamento/${order.id}`
                                : order.modalidade
                                  ? `/app/${order.modalidade}`
                                  : "/app/home",
                      )
                    }
                    style={{
                      width: "100%",
                      height: 36,
                      borderRadius: 8,
                      background: "rgba(255,255,255,0.05)",
                      border: "none",
                      color: "white",
                      fontFamily: "DM Sans",
                      fontSize: 13,
                      fontWeight: 600,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 6,
                      cursor: "pointer",
                    }}
                  >
                    Acompanhar Pedido <ChevronRight size={14} color="rgba(255,255,255,0.4)" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </section>
      
      {showOnboarding && !showWelcomeOnboardModal && (
        <GuidedOnboarding
          role="cliente"
          onClose={() => {
            localStorage.setItem("ubt_onboarded_cliente", "true");
            localStorage.setItem("ubt_tour_completed_cliente", "true");
            localStorage.setItem("tour_completed", "true");
            if (user.uid) {
              localStorage.setItem(`ubt_tour_completed_${user.uid}`, "true");
            }
            setShowOnboarding(false);
          }}
        />
      )}

      <UserWelcomeOnboardModal
        isOpen={showWelcomeOnboardModal}
        userId={activationStatus?.user_id || user.uid}
        userName={user.name}
        onClose={() => {
          setWelcomeDismissedLocally(true);
          setShowWelcomeOnboardModal(false);
        }}
        onCompleted={() => {
          setWelcomeDismissedLocally(true);
          void refreshActivation();
        }}
      />

      <UserPixKeyStepModal
        isOpen={showGodparentPixModal}
        onClose={() => {
          setShowGodparentPixModal(false);
          setGodparentPixDismissed(true);
        }}
        triggerReason="godparent_commission"
        commissionAmount={godparentCommissionTotal}
        initialPixKey={activationStatus?.chave_pix}
        initialPixKeyType={activationStatus?.tipo_chave_pix}
        onSaved={() => {
          setShowGodparentPixModal(false);
          void refreshActivation();
        }}
      />
    </div>
  );
};

export default AppHome;
