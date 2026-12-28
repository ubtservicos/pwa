import { useEffect, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  LayoutDashboard,
  Users,
  BarChart2,
  Divide,
  Building2,
  Zap,
  Scale,
  Megaphone,
  Recycle,
  Sparkles,
  LogOut,
  Menu,
  X,
  Clock,
  CreditCard,
  Landmark,
  ShieldAlert,
  RefreshCw,
  Ban,
  Activity,
  ShieldCheck,
  BarChart3,
  CheckCircle2,
  Shield,
  Settings,
  BookOpen,
  FileCheck,
  FileText,
  QrCode,
  MapPin,
  Calendar,
  Truck,
  Send,
  Bike,
  Car,
  ShoppingBag,
  Utensils,
  ClipboardCheck,
  Wine,
  Wrench,
  Dumbbell,
  Pizza,
  Heart,
  Palette,
  PawPrint,
  Store,
  MessageSquareWarning,
  Package,
  Anchor,
  Compass,
  Ship,
} from "lucide-react";
import { AdminToastProvider } from "@/components/admin/AdminToast";
import { AdminVerticalActivationToggle } from "@/components/admin/AdminVerticalActivationToggle";
import { supabase } from "@/lib/supabase";
import { isAdminVerticalEnabled } from "@/config/verticalFlags";
import { useVerticalFlags } from "@/hooks/useVerticalFlags";
import { clearAccessContextCache, useAccessContext } from "@/hooks/useAccessContext";
import {
  ASSOCIATION_CATEGORY_LABELS,
  ASSOCIATION_ROLE_LABELS,
  GLOBAL_ROLE_LABELS,
  canSeeAdminGroup,
  canSeeAdminItem,
  getActiveMembershipForCategory,
  getCategoryFromAdminPath,
  type AccessContextData,
  type AdminGroupId,
} from "@/lib/accessControl";
import { AreaSwitcherDropdown } from "@/components/AreaSwitcherDropdown";
import {
  isHmlFounderSwitcherEnabled,
  openHmlPersonaSwitcherModal,
} from "@/lib/hmlOnlyGate";

export const COCO_NAV_ITEMS = [
  { icon: BarChart3, label: "Indicadores (Dashboard)", path: "/admin/coco" },
  { icon: MapPin, label: "Mapa Operacional", path: "/admin/coco/mapa-operacional" },
  { icon: Calendar, label: "Escala de Bairros", path: "/admin/coco/agenda" },
  { icon: BookOpen, label: "Dicas & Manuais", path: "/admin/coco/manuais" },
  { icon: Package, label: "Materiais e Coletas", path: "/admin/coco/materiais-coletas" },
  { icon: QrCode, label: "Captação & Afiliados", path: "/admin/coco/captacao" },
  { icon: Truck, label: "Gestão de Frota", path: "/admin/coco/frota" },
  { icon: Users, label: "Equipe", path: "/admin/coco/colaboradores" },
  { icon: Settings, label: "Configurações", path: "/admin/coco/config" },
];

export const DIARISTAS_NAV_ITEMS = [
  { icon: LayoutDashboard, label: "Dashboard", path: "/admin/diaristas/dashboard" },
  { icon: Sparkles, label: "Materiais & Kit", path: "/admin/diaristas/materiais" },
  { icon: Building2, label: "Associação", path: "/admin/diaristas/associacao" },
  { icon: Users, label: "Equipe", path: "/admin/diaristas/colaboradores" },
];

export const MOTOTAXI_NAV_ITEMS = [
  { icon: LayoutDashboard, label: "Dashboard", path: "/admin/mototaxistas/dashboard" },
  { icon: Zap, label: "Tarifas & Preço Dinâmico", path: "/admin/mototaxistas/preco-dinamico" },
  { icon: Building2, label: "Associação", path: "/admin/mototaxistas/associacao" },
  { icon: Users, label: "Equipe", path: "/admin/mototaxistas/colaboradores" },
];

export const CARROS_NAV_ITEMS = [
  { icon: LayoutDashboard, label: "Dashboard", path: "/admin/carros" },
  { icon: Zap, label: "Tarifas & Preço Dinâmico", path: "/admin/carros/preco-dinamico" },
  { icon: Building2, label: "Associação", path: "/admin/carros/associacao" },
  { icon: Users, label: "Equipe", path: "/admin/carros/colaboradores" },
];

export const AMBULANTES_NAV_ITEMS = [
  { icon: LayoutDashboard, label: "Dashboard", path: "/admin/ambulantes/dashboard" },
  { icon: Utensils, label: "Produtos & Catálogo", path: "/admin/ambulantes/produtos" },
  { icon: Building2, label: "Associação", path: "/admin/ambulantes/associacao" },
  { icon: Users, label: "Equipe", path: "/admin/ambulantes/colaboradores" },
];

export const ADEGAS_NAV_ITEMS = [
  { icon: LayoutDashboard, label: "Dashboard", path: "/admin/adegas/dashboard" },
  { icon: Utensils, label: "Produtos & Cardápio", path: "/admin/adegas/produtos" },
  { icon: Users, label: "Equipe", path: "/admin/adegas/colaboradores" },
];

export const PIZZAS_NAV_ITEMS = [
  { icon: LayoutDashboard, label: "Dashboard", path: "/admin/pizzas/dashboard" },
  { icon: Utensils, label: "Produtos & Cardápio", path: "/admin/pizzas/produtos" },
  { icon: Users, label: "Equipe", path: "/admin/pizzas/colaboradores" },
];

export const ARTE_CULTURA_NAV_ITEMS = [
  { icon: LayoutDashboard, label: "Dashboard", path: "/admin/arte-cultura/dashboard" },
  { icon: Users, label: "Equipe", path: "/admin/arte-cultura/colaboradores" },
];

export const BARCOS_NAV_ITEMS = [
  { icon: LayoutDashboard, label: "Dashboard", path: "/admin/barcos" },
  { icon: Ship, label: "Embarcações / Frota", path: "/admin/barcos/embarcacoes" },
  { icon: Compass, label: "Roteiros & Combos", path: "/admin/barcos/roteiros" },
  { icon: Calendar, label: "Reservas & Serviços", path: "/admin/barcos/reservas" },
  { icon: MapPin, label: "Mapa Operacional", path: "/admin/barcos/mapa-operacional" },
];

export const PETS_NAV_ITEMS = [
  { icon: LayoutDashboard, label: "Dashboard", path: "/admin/pets/dashboard" },
  { icon: Store, label: "Estabelecimentos (CNPJ)", path: "/admin/pets/estabelecimentos" },
  { icon: Users, label: "Profissionais & Vets", path: "/admin/pets/profissionais" },
  { icon: ShieldCheck, label: "KYC & CRMV", path: "/admin/pets/kyc" },
  { icon: ClipboardCheck, label: "Operações & PIN", path: "/admin/pets/operacoes" },
  { icon: Heart, label: "Comunidade", path: "/admin/pets/comunidade" },
  { icon: Users, label: "Equipe", path: "/admin/pets/colaboradores" },
];

export const CASA_REPAROS_NAV_ITEMS = [
  { icon: LayoutDashboard, label: "Dashboard", path: "/admin/casa-reparos/dashboard" },
  { icon: Users, label: "Equipe", path: "/admin/casa-reparos/colaboradores" },
];

export const ESPORTES_BEM_ESTAR_NAV_ITEMS = [
  { icon: LayoutDashboard, label: "Dashboard", path: "/admin/esportes-bem-estar/dashboard" },
  { icon: Users, label: "Equipe", path: "/admin/esportes-bem-estar/colaboradores" },
];

export const NAV_ITEMS = [
  // Painel de Controle
  { icon: LayoutDashboard, label: "Dashboard", path: "/admin" },
  { icon: Activity, label: "Operações Realtime", path: "/admin/operacoes" },
  { icon: Activity, label: "Saúde da Plataforma", path: "/admin/health" },
  // Operações & Cadastro (sem Wishlist/Fila de Espera — v1.40.0 abertura geral)
  { icon: Clock, label: "KYCs Pendentes", path: "/admin/kyc-pendentes" },
  { icon: Building2, label: "Associações", path: "/admin/entidades" },
  { icon: Store, label: "Estabelecimentos", path: "/admin/estabelecimentos" },
  { icon: Users, label: "Clientes", path: "/admin/clientes" },
  { icon: MessageSquareWarning, label: "Feedback usuários", path: "/admin/feedbacks" },
  // Comunicação & Marketing (Conteúdo oculto até CMS real no banco — v1.44.0)
  { icon: Send, label: "Mensageria", path: "/admin/mensageria" },
  // Financeiro (inclui Logs Financeiros migrado de Compliance & Risco; Saques legado consolidado em Fechamento)
  { icon: BarChart2, label: "Financeiro", path: "/admin/financeiro" },
  { icon: ClipboardCheck, label: "Fechamento & Repasses", path: "/admin/financeiro/fechamento" },
  { icon: ShieldCheck, label: "Logs Financeiros", path: "/admin/compliance/logs-financeiros" },
  { icon: CreditCard, label: "Transações", path: "/admin/payments" },
  { icon: RefreshCw, label: "Estornos", path: "/admin/refunds" },
  { icon: Divide, label: "Taxa de Serviço", path: "/admin/split" },
  { icon: Landmark, label: "Contas UBT & PIX", path: "/admin/financeiro/contas-ubt" },
  { icon: FileText, label: "NFS-e Nacional", path: "/admin/financeiro/nfse" },
  // Compliance & Risco (Arbitragem legada consolidada em Mediações — v1.44.0)
  { icon: FileCheck, label: "Auditoria de Docs", path: "/app/admin/documentos" },
  { icon: ShieldAlert, label: "Mediações", path: "/admin/disputes" },
  { icon: Ban, label: "Cancelamentos", path: "/admin/cancellations" },
  { icon: ShieldAlert, label: "Antifraude", path: "/admin/antifraude" },
  { icon: BarChart3, label: "Analytics Operacional", path: "/admin/analytics" },
  // Wiki (Novo Grupo à parte)
  { icon: BookOpen, label: "Wiki / Conhecimento", path: "/app/admin/wiki" },
  // Sistema & Config (Somente super_admin)
  { icon: Settings, label: "Configurações", path: "/admin/configuracoes" },
  { icon: Shield, label: "Security Center", path: "/admin/security" },
  { icon: ShieldCheck, label: "Privacidade / LGPD", path: "/admin/lgpd" },
  { icon: Clock, label: "Auditoria / Logs", path: "/admin/auditoria" },
  { icon: CheckCircle2, label: "Quality Center", path: "/admin/quality" },
  { icon: ShieldCheck, label: "Permissões RBAC", path: "/admin/permissoes" },
];

const GROUP_PATH_MAP: Record<
  "painel" | "operacoes" | "marketing" | "financeiro" | "compliance" | "wiki" | "sistema",
  string[]
> = {
  painel: ["/admin", "/admin/operacoes", "/admin/health"],
  operacoes: [
    "/admin/kyc-pendentes",
    "/admin/entidades",
    "/admin/estabelecimentos",
    "/admin/clientes",
    "/admin/feedbacks",
  ],
  marketing: ["/admin/mensageria"],
  financeiro: [
    "/admin/financeiro",
    "/admin/financeiro/fechamento",
    "/admin/compliance/logs-financeiros",
    "/admin/payments",
    "/admin/refunds",
    "/admin/split",
    "/admin/financeiro/contas-ubt",
    "/admin/financeiro/nfse",
  ],
  compliance: [
    "/app/admin/documentos",
    "/admin/disputes",
    "/admin/cancellations",
    "/admin/antifraude",
    "/admin/analytics",
  ],
  wiki: ["/app/admin/wiki"],
  sistema: [
    "/admin/configuracoes",
    "/admin/security",
    "/admin/lgpd",
    "/admin/auditoria",
    "/admin/quality",
    "/admin/permissoes",
  ],
};

const sectionTitle = (path: string) => {
  if (path === "/admin") return "Dashboard";
  if (path === "/admin/feedbacks") return "Operações & Cadastro › Feedback usuários";
  if (path === "/admin/financeiro/nfse") return "Financeiro › NFS-e Nacional";
  if (path === "/admin/estabelecimentos") return "Estabelecimentos";
  if (path.startsWith("/admin/estabelecimentos/")) return "Estabelecimentos › Detalhes";
  if (path.startsWith("/admin/carros")) {
    const match = CARROS_NAV_ITEMS.find((n) => n.path === path);
    return match ? `Carros › ${match.label}` : "Carros";
  }
  if (path.startsWith("/admin/ambulantes")) {
    const match = AMBULANTES_NAV_ITEMS.find((n) => n.path === path);
    return match ? `Ambulantes › ${match.label}` : "Ambulantes";
  }
  if (path.startsWith("/admin/diaristas")) {
    const match = DIARISTAS_NAV_ITEMS.find((n) => n.path === path);
    return match ? `Diaristas › ${match.label}` : "Diaristas";
  }
  if (path.startsWith("/admin/mototaxistas")) {
    const match = MOTOTAXI_NAV_ITEMS.find((n) => n.path === path);
    return match ? `Mototaxistas › ${match.label}` : "Mototaxistas";
  }
  if (path.startsWith("/admin/coco")) {
    const match = COCO_NAV_ITEMS.find((n) => n.path === path);
    return match ? `Coleta Seletiva › ${match.label}` : "Coleta Seletiva";
  }
  if (path.startsWith("/admin/adegas")) {
    const match = ADEGAS_NAV_ITEMS.find((n) => n.path === path);
    return match ? `Adegas › ${match.label}` : "Adegas";
  }
  if (path.startsWith("/admin/pizzas")) {
    const match = PIZZAS_NAV_ITEMS.find((n) => n.path === path);
    return match ? `Pizzas › ${match.label}` : "Pizzas";
  }
  if (path.startsWith("/admin/arte-cultura")) {
    const match = ARTE_CULTURA_NAV_ITEMS.find((n) => n.path === path);
    return match ? `Arte & Cultura › ${match.label}` : "Arte & Cultura";
  }
  if (path.startsWith("/admin/barcos")) {
    const match = BARCOS_NAV_ITEMS.find((n) => n.path === path);
    return match ? `Barcos › ${match.label}` : "Barcos";
  }
  if (path.startsWith("/admin/pets")) {
    const match = PETS_NAV_ITEMS.find((n) => n.path === path);
    return match ? `Pets › ${match.label}` : "Pets";
  }
  if (path.startsWith("/admin/casa-reparos")) {
    const match = CASA_REPAROS_NAV_ITEMS.find((n) => n.path === path);
    return match ? `Casa & Reparos › ${match.label}` : "Casa & Reparos";
  }
  if (path.startsWith("/admin/esportes-bem-estar")) {
    const match = ESPORTES_BEM_ESTAR_NAV_ITEMS.find((n) => n.path === path);
    return match ? `Esportes & Bem-estar › ${match.label}` : "Esportes & Bem-estar";
  }
  const all = [
    ...NAV_ITEMS,
    ...COCO_NAV_ITEMS,
    ...DIARISTAS_NAV_ITEMS,
    ...MOTOTAXI_NAV_ITEMS,
    ...CARROS_NAV_ITEMS,
    ...AMBULANTES_NAV_ITEMS,
    ...ADEGAS_NAV_ITEMS,
    ...ARTE_CULTURA_NAV_ITEMS,
    ...BARCOS_NAV_ITEMS,
    ...PIZZAS_NAV_ITEMS,
    ...PETS_NAV_ITEMS,
    ...CASA_REPAROS_NAV_ITEMS,
    ...ESPORTES_BEM_ESTAR_NAV_ITEMS,
  ];
  return all.find((n) => n.path === path)?.label ?? "Painel";
};

const Sidebar = ({
  context,
  onItemClick,
}: {
  context: AccessContextData | null;
  onItemClick?: () => void;
}) => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { isVerticalActive } = useVerticalFlags();

  const adminName = context?.nome || context?.email || "Admin UBT";
  const roleBadgeLabel =
    context && context.global_role !== "usuario"
      ? GLOBAL_ROLE_LABELS[context.global_role]
      : context?.memberships[0]
        ? ASSOCIATION_ROLE_LABELS[context.memberships[0].role]
        : context?.establishment_memberships?.[0]
          ? ASSOCIATION_ROLE_LABELS[context.establishment_memberships[0].role]
          : "Admin";

  const logout = async () => {
    clearAccessContextCache();
    await supabase.auth.signOut();
    navigate("/login", { replace: true });
  };

  const initials = adminName
    .split(" ")
    .filter(Boolean)
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const filterNavGroup = (
    groupId: "painel" | "operacoes" | "marketing" | "financeiro" | "compliance" | "wiki" | "sistema",
  ) => {
    if (!canSeeAdminGroup(context, groupId)) return [];
    const allowedPaths = GROUP_PATH_MAP[groupId];
    return NAV_ITEMS.filter(
      (item) => allowedPaths.includes(item.path) && canSeeAdminItem(context, item.path),
    );
  };

  const filterCategoryGroup = (
    groupId:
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
      | "esportes_bem_estar",
    items: { icon: any; label: string; path: string }[],
    verticalFlag?: "diaristas" | "carros" | "ambulantes" | "coco_cia",
  ) => {
    if (verticalFlag && !isAdminVerticalEnabled(verticalFlag)) return [];
    if (!canSeeAdminGroup(context, groupId)) return [];
    return items.filter((item) => canSeeAdminItem(context, item.path));
  };

  const painelItems = filterNavGroup("painel");
  const operacoesItems = filterNavGroup("operacoes");
  const marketingItems = filterNavGroup("marketing");
  const financeiroItems = filterNavGroup("financeiro");
  const complianceItems = filterNavGroup("compliance");
  const wikiItems = filterNavGroup("wiki");
  const sistemaItems = filterNavGroup("sistema");

  const diaristasItems = filterCategoryGroup("diaristas", DIARISTAS_NAV_ITEMS, "diaristas");
  const mototaxiItems = filterCategoryGroup("mototaxi", MOTOTAXI_NAV_ITEMS);
  const carrosItems = filterCategoryGroup("carros", CARROS_NAV_ITEMS, "carros");
  const ambulantesItems = filterCategoryGroup("ambulantes", AMBULANTES_NAV_ITEMS, "ambulantes");
  const coletaItems = filterCategoryGroup("coleta_seletiva", COCO_NAV_ITEMS, "coco_cia");
  const adegasItems = filterCategoryGroup("adegas", ADEGAS_NAV_ITEMS);
  const arteCulturaItems = filterCategoryGroup("arte_cultura", ARTE_CULTURA_NAV_ITEMS);
  const barcosItems = filterCategoryGroup("barcos", BARCOS_NAV_ITEMS);
  const pizzasItems = filterCategoryGroup("pizzas", PIZZAS_NAV_ITEMS);
  const petsItems = filterCategoryGroup("pets", PETS_NAV_ITEMS);
  const casaReparosItems = filterCategoryGroup("casa_reparos", CASA_REPAROS_NAV_ITEMS);
  const esportesItems = filterCategoryGroup("esportes_bem_estar", ESPORTES_BEM_ESTAR_NAV_ITEMS);

  const [newFeedbacksCount, setNewFeedbacksCount] = useState<number>(0);

  useEffect(() => {
    let active = true;
    const canSeeFeedbacks = canSeeAdminItem(context, "/admin/feedbacks");
    if (!canSeeFeedbacks || typeof (supabase as any)?.from !== "function") return;
    Promise.resolve()
      .then(() =>
        (supabase as any)
          .from("user_feedbacks")
          .select("id", { count: "exact", head: true })
          .eq("status", "novo"),
      )
      .then((res: any) => {
        if (active && typeof res?.count === "number") {
          setNewFeedbacksCount(res.count);
        }
      })
      .catch(() => {
        // non-blocking
      });
    return () => {
      active = false;
    };
  }, [context, pathname]);

  // Todos os grupos do menu lateral iniciam 100% recolhidos de primeira (o usuário expande ao clicar)
  const [expanded, setExpanded] = useState<Record<AdminGroupId, boolean>>({
    painel: false,
    operacoes: false,
    marketing: false,
    financeiro: false,
    compliance: false,
    wiki: false,
    sistema: false,
    diaristas: false,
    mototaxi: false,
    carros: false,
    ambulantes: false,
    coleta_seletiva: false,
    adegas: false,
    arte_cultura: false,
    barcos: false,
    pizzas: false,
    pets: false,
    casa_reparos: false,
    esportes_bem_estar: false,
  });

  const toggleCategory = (id: AdminGroupId) => {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const renderCategory = (
    id: AdminGroupId,
    title: string,
    Icon: any,
    items: { icon: any; label: string; path: string }[],
    badge?: string,
  ) => {
    if (items.length === 0) return null;
    const isExpanded = expanded[id];

    return (
      <div
        key={id}
        data-testid={`admin-nav-group-${id}`}
        style={{ display: "flex", flexDirection: "column", gap: 2, marginBottom: 8 }}
      >
        <button
          type="button"
          onClick={() => toggleCategory(id)}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
            background: "transparent",
            border: "none",
            outline: "none",
            cursor: "pointer",
            padding: "8px 12px",
            borderRadius: 8,
            color: "rgba(255,255,255,0.85)",
            fontFamily: "DM Sans",
            fontSize: 13,
            fontWeight: 600,
            transition: "background 150ms",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <Icon size={16} color="rgba(255,255,255,0.50)" style={{ flexShrink: 0 }} />
            <span style={{ fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {title}
            </span>
            {badge && (
              <span
                data-testid={`admin-nav-badge-${id}`}
                style={{
                  fontSize: 9,
                  fontWeight: 700,
                  padding: "1px 6px",
                  borderRadius: 999,
                  background: "rgba(245,158,11,0.14)",
                  border: "1px solid rgba(245,158,11,0.35)",
                  color: "#FCD34D",
                  whiteSpace: "nowrap",
                  flexShrink: 0,
                }}
              >
                {badge}
              </span>
            )}
          </div>
          <span
            style={{
              fontSize: 8,
              color: "rgba(255,255,255,0.30)",
              transition: "transform 200ms",
              transform: isExpanded ? "rotate(90deg)" : "rotate(0deg)",
            }}
          >
            ▶
          </span>
        </button>

        {isExpanded && (
          <div style={{ display: "flex", flexDirection: "column", gap: 2, paddingLeft: 12, marginTop: 2 }}>
            {items.map((item) => {
              const active = pathname === item.path;
              const ItemIcon = item.icon;
              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  onClick={onItemClick}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "8px 12px",
                    borderRadius: 8,
                    fontFamily: "DM Sans",
                    fontSize: 13,
                    fontWeight: 500,
                    background: active ? "rgba(13,184,126,0.15)" : "transparent",
                    color: active ? "#0DB87E" : "rgba(255,255,255,0.50)",
                    transition: "background 150ms",
                  }}
                >
                  <ItemIcon size={14} color={active ? "#0DB87E" : "rgba(255,255,255,0.35)"} />
                  <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {item.label}
                  </span>
                  {item.path === "/admin/feedbacks" && newFeedbacksCount > 0 && (
                    <span
                      data-testid="admin-nav-feedbacks-new-count"
                      style={{
                        fontSize: 10,
                        fontWeight: 800,
                        padding: "1px 6px",
                        borderRadius: 999,
                        background: "rgba(0,230,118,0.18)",
                        border: "1px solid rgba(0,230,118,0.45)",
                        color: "#00E676",
                        lineHeight: 1.4,
                      }}
                    >
                      {newFeedbacksCount}
                    </span>
                  )}
                </NavLink>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside
      style={{
        width: 248,
        background: "var(--admin-sidebar)",
        height: "100svh",
        display: "flex",
        flexDirection: "column",
        flexShrink: 0,
      }}
    >
      <div style={{ padding: "24px 20px 16px", display: "flex", alignItems: "center" }}>
        <span style={{ fontFamily: "Syne", fontSize: 22, fontWeight: 700, color: "#fff" }}>UBT.</span>
        <span
          style={{
            marginLeft: 8,
            background: "rgba(13,184,126,0.20)",
            color: "#0DB87E",
            fontFamily: "DM Sans",
            fontSize: 9,
            fontWeight: 600,
            borderRadius: 999,
            padding: "3px 8px",
            letterSpacing: 1,
            textTransform: "uppercase",
          }}
        >
          {roleBadgeLabel}
        </span>
      </div>

      <nav
        style={{
          flex: 1,
          padding: "8px 12px",
          display: "flex",
          flexDirection: "column",
          gap: 2,
          overflowY: "auto",
        }}
      >
        {renderCategory("painel", "Painel de Controle", BarChart3, painelItems)}
        {renderCategory("operacoes", "Operações & Cadastro", Users, operacoesItems)}
        {renderCategory("marketing", "Comunicação & Mkt", Megaphone, marketingItems)}
        {renderCategory("financeiro", "Financeiro", CreditCard, financeiroItems)}
        {renderCategory("compliance", "Compliance & Risco", ShieldAlert, complianceItems)}
        {renderCategory("sistema", "Sistema & Config", Settings, sistemaItems)}

        {(() => {
          const categoryGroups: Array<{
            id: AdminGroupId;
            title: string;
            Icon: any;
            items: { icon: any; label: string; path: string }[];
            badge?: string;
          }> = [
            { id: "adegas", title: "Adegas", Icon: Wine, items: adegasItems },
            { id: "ambulantes", title: "Ambulantes", Icon: ShoppingBag, items: ambulantesItems },
            { id: "arte_cultura", title: "Arte & Cultura", Icon: Palette, items: arteCulturaItems },
            { id: "barcos", title: "Barcos", Icon: Anchor, items: barcosItems },
            { id: "carros", title: "Carros", Icon: Car, items: carrosItems },
            { id: "casa_reparos", title: "Casa & Reparos", Icon: Wrench, items: casaReparosItems, badge: "Em breve" },
            { id: "coleta_seletiva", title: "Coleta Seletiva", Icon: Recycle, items: coletaItems },
            { id: "diaristas", title: "Diaristas", Icon: Sparkles, items: diaristasItems },
            { id: "esportes_bem_estar", title: "Esportes & Bem-estar", Icon: Dumbbell, items: esportesItems, badge: "Em breve" },
            { id: "mototaxi", title: "Mototaxistas", Icon: Bike, items: mototaxiItems },
            { id: "pets", title: "Pets", Icon: PawPrint, items: petsItems, badge: "Em breve" },
            { id: "pizzas", title: "Pizzas", Icon: Pizza, items: pizzasItems },
          ]
            .filter((g) => g.items.length > 0)
            .map((g) => ({
              ...g,
              badge: isVerticalActive(g.id) ? undefined : "Em breve",
            }))
            .sort((a, b) => a.title.localeCompare(b.title, "pt-BR", { sensitivity: "base" }));

          if (categoryGroups.length === 0) return null;

          return (
            <>
              <div
                data-testid="admin-sidebar-divider-top"
                className="border-t border-zinc-800 my-3 pt-2.5"
              >
                <span className="px-3 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                  Categorias
                </span>
              </div>
              <div data-testid="admin-sidebar-categories-section">
                {categoryGroups.map((g) =>
                  renderCategory(g.id, g.title, g.Icon, g.items, g.badge),
                )}
              </div>
            </>
          );
        })()}

        {wikiItems.length > 0 && (
          <div
            data-testid="admin-sidebar-divider-bottom"
            className="border-t border-zinc-800 my-3"
          />
        )}
        {renderCategory("wiki", "Wiki", BookOpen, wikiItems)}
      </nav>

      <div
        style={{
          padding: "16px 12px",
          borderTop: "1px solid rgba(255,255,255,0.08)",
          display: "flex",
          alignItems: "center",
          gap: 10,
        }}
      >
        <div
          style={{
            width: 32,
            height: 32,
            borderRadius: 999,
            background: "rgba(13,184,126,0.15)",
            color: "#0DB87E",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontFamily: "DM Sans",
            fontSize: 12,
            fontWeight: 600,
          }}
        >
          {initials}
        </div>
        <div style={{ display: "flex", flexDirection: "column", flex: 1, overflow: "hidden" }}>
          <span
            style={{
              fontFamily: "DM Sans",
              fontSize: 13,
              color: "rgba(255,255,255,0.90)",
              textOverflow: "ellipsis",
              overflow: "hidden",
              whiteSpace: "nowrap",
            }}
          >
            {adminName}
          </span>
          <span style={{ fontFamily: "DM Sans", fontSize: 10, color: "rgba(255,255,255,0.40)" }}>
            {roleBadgeLabel}
          </span>
        </div>
        <button
          type="button"
          onClick={logout}
          aria-label="Sair"
          style={{ background: "none", border: "none", cursor: "pointer", padding: 4 }}
        >
          <LogOut size={16} color="rgba(255,255,255,0.40)" />
        </button>
      </div>
    </aside>
  );
};

const TopBar = ({
  context,
  onMenu,
}: {
  context: AccessContextData | null;
  onMenu?: () => void;
}) => {
  const { pathname } = useLocation();
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(t);
  }, []);

  return (
    <header
      style={{
        height: 60,
        background: "#09090B",
        borderBottom: "1px solid #27272A",
        padding: "0 20px",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        position: "sticky",
        top: 0,
        zIndex: 40,
        gap: 12,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
        {onMenu && (
          <button
            type="button"
            onClick={onMenu}
            aria-label="Menu"
            style={{ background: "none", border: "none", cursor: "pointer" }}
          >
            <Menu size={20} color="#E4E4E7" />
          </button>
        )}
        <div style={{ fontFamily: "DM Sans", fontSize: 13, color: "#71717A", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          UBT Admin <span style={{ margin: "0 6px" }}>/</span>
          <span style={{ color: "#E4E4E7", fontWeight: 500 }}>{sectionTitle(pathname)}</span>
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <AreaSwitcherDropdown accessContext={context} />
        {isHmlFounderSwitcherEnabled(context?.email) && (
          <button
            type="button"
            data-testid="admin-header-hml-switcher-btn"
            onClick={() => openHmlPersonaSwitcherModal()}
            title="Trocar Usuário de Teste (HML)"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/60 text-amber-300 text-[11px] font-bold cursor-pointer transition-colors"
          >
            <span>🧪</span>
            <span className="hidden sm:inline">Personas HML</span>
          </button>
        )}
        <span className="hidden sm:inline" style={{ fontFamily: "DM Sans", fontSize: 13, color: "#71717A" }}>
          {now.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
        </span>
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            background: "rgba(13,184,126,0.10)",
            border: "1px solid rgba(13,184,126,0.25)",
            borderRadius: 999,
            padding: "3px 10px",
            fontFamily: "DM Sans",
            fontSize: 11,
            color: "#0DB87E",
          }}
        >
          <span
            className="admin-pulse"
            style={{ width: 6, height: 6, borderRadius: 999, background: "#0DB87E", display: "inline-block" }}
          />
          Ao vivo
        </span>
      </div>
    </header>
  );
};

export const AdminLayout = ({ children }: { children: React.ReactNode }) => {
  const { pathname } = useLocation();
  const { context } = useAccessContext();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const isDesktop = typeof window !== "undefined" && window.innerWidth >= 1024;
  const [desktop, setDesktop] = useState(isDesktop);

  useEffect(() => {
    const onR = () => setDesktop(window.innerWidth >= 1024);
    window.addEventListener("resize", onR);
    return () => window.removeEventListener("resize", onR);
  }, []);

  const currentCategory = getCategoryFromAdminPath(pathname);
  const matchedMembership =
    getActiveMembershipForCategory(context, currentCategory) ||
    (context && context.global_role === "usuario" && context.memberships.length > 0
      ? context.memberships[0]
      : null);

  return (
    <AdminToastProvider>
      <div style={{ height: "100svh", display: "flex", overflow: "hidden", background: "var(--admin-bg)" }}>
        {desktop && <Sidebar context={context} />}
        {!desktop && drawerOpen && (
          <>
            <div
              onClick={() => setDrawerOpen(false)}
              style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.4)", zIndex: 60 }}
            />
            <div style={{ position: "fixed", left: 0, top: 0, height: "100svh", zIndex: 70 }}>
              <Sidebar context={context} onItemClick={() => setDrawerOpen(false)} />
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Fechar"
                style={{
                  position: "absolute",
                  top: 18,
                  right: -36,
                  background: "#0F172A",
                  border: "none",
                  color: "#fff",
                  padding: 6,
                  borderRadius: 8,
                  cursor: "pointer",
                }}
              >
                <X size={16} />
              </button>
            </div>
          </>
        )}
        <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
          <TopBar context={context} onMenu={!desktop ? () => setDrawerOpen(true) : undefined} />
          <main style={{ flex: 1, overflowY: "auto", background: "var(--admin-bg)" }}>
            {matchedMembership && (
              <div
                data-testid="association-admin-banner"
                className="mx-4 sm:mx-6 mt-4 px-4 py-3 rounded-2xl bg-[#121215] border border-[#00E676]/35 flex flex-wrap items-center justify-between gap-2 shadow-md"
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-[#00E676]/15 border border-[#00E676]/30 flex items-center justify-center text-[#00E676] shrink-0">
                    <Building2 className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs sm:text-sm font-display font-extrabold text-white">
                      Área Administrativa da Associação {matchedMembership.associacao_nome}
                    </div>
                    <div className="text-[11px] text-zinc-400">
                      Categoria: {ASSOCIATION_CATEGORY_LABELS[matchedMembership.categoria]}
                    </div>
                  </div>
                </div>
                <span className="px-3 py-1 rounded-full bg-[#00E676]/15 border border-[#00E676]/35 text-[#00E676] text-[11px] font-mono font-bold uppercase">
                  {ASSOCIATION_ROLE_LABELS[matchedMembership.role]}
                </span>
              </div>
            )}
            {currentCategory && (
              <AdminVerticalActivationToggle
                verticalKey={currentCategory}
                verticalLabel={ASSOCIATION_CATEGORY_LABELS[currentCategory]}
                className="mx-4 sm:mx-6 mt-4"
              />
            )}
            {children}
          </main>
        </div>
      </div>
    </AdminToastProvider>
  );
};
