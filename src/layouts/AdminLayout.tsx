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
  QrCode,
  MapPin,
  Calendar,
  Truck,
  Send,
  Bike,
  Car,
  ShoppingBag,
  Utensils,
  ClipboardCheck
} from "lucide-react";
import { AdminToastProvider } from "@/components/admin/AdminToast";
import { supabase } from "@/lib/supabase";
import { isAdminVerticalEnabled } from "@/config/verticalFlags";

// Superadmin UBT e Alta Gestão Côco & Cia têm visão completa do menu Côco & Cia (8 itens)
const COCO_ALTA_GESTAO_ROLES = [
  "cocoecia",
  "cocoecia-dirigentes",
  "admin",
  "super_admin",
  "superadmin"
];

// Colaboradores Administrativos e Operadores têm acesso restrito às 5 páginas operacionais
const COCO_OPERACIONAL_ROLES = [
  ...COCO_ALTA_GESTAO_ROLES,
  "operator",
  "cocoecia-colaborador"
];

export const COCO_NAV_ITEMS = [
  { icon: BarChart3, label: "Indicadores (Dashboard)", path: "/admin/coco", roles: COCO_ALTA_GESTAO_ROLES },
  { icon: MapPin, label: "Mapa Operacional", path: "/admin/coco/mapa-operacional", roles: COCO_OPERACIONAL_ROLES },
  { icon: Calendar, label: "Escala de Bairros", path: "/admin/coco/agenda", roles: COCO_OPERACIONAL_ROLES },
  { icon: BookOpen, label: "Dicas & Manuais", path: "/admin/coco/manuais", roles: COCO_OPERACIONAL_ROLES },
  { icon: QrCode, label: "Captação & Afiliados", path: "/admin/coco/captacao", roles: COCO_ALTA_GESTAO_ROLES },
  { icon: Truck, label: "Gestão de Frota", path: "/admin/coco/frota", roles: COCO_OPERACIONAL_ROLES },
  { icon: Users, label: "Colaboradores", path: "/admin/coco/colaboradores", roles: COCO_OPERACIONAL_ROLES },
  { icon: Settings, label: "Configurações", path: "/admin/coco/config", roles: COCO_ALTA_GESTAO_ROLES },
];

export const DIARISTAS_NAV_ITEMS = [
  { icon: LayoutDashboard, label: "Dashboard", path: "/admin/diaristas/dashboard", roles: ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"] },
  { icon: Sparkles, label: "Materiais & Kit", path: "/admin/diaristas/materiais", roles: ["operator", "admin", "super_admin", "superadmin"] },
  { icon: Building2, label: "Associação", path: "/admin/diaristas/associacao", roles: ["admin", "super_admin", "superadmin", "associacao", "associacao_lider"] },
];

export const MOTOTAXI_NAV_ITEMS = [
  { icon: LayoutDashboard, label: "Dashboard", path: "/admin/mototaxistas/dashboard", roles: ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"] },
  { icon: Zap, label: "Tarifas & Preço Dinâmico", path: "/admin/mototaxistas/preco-dinamico", roles: ["operator", "admin", "super_admin", "superadmin"] },
  { icon: Building2, label: "Associação", path: "/admin/mototaxistas/associacao", roles: ["admin", "super_admin", "superadmin", "associacao", "associacao_lider"] },
];

export const CARROS_NAV_ITEMS = [
  { icon: LayoutDashboard, label: "Dashboard", path: "/admin/carros", roles: ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"] },
  { icon: Zap, label: "Tarifas & Preço Dinâmico", path: "/admin/carros/preco-dinamico", roles: ["operator", "admin", "super_admin", "superadmin"] },
  { icon: Building2, label: "Associação", path: "/admin/carros/associacao", roles: ["admin", "super_admin", "superadmin", "associacao", "associacao_lider"] },
];

export const AMBULANTES_NAV_ITEMS = [
  { icon: LayoutDashboard, label: "Dashboard", path: "/admin/ambulantes/dashboard", roles: ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"] },
  { icon: Utensils, label: "Produtos & Catálogo", path: "/admin/ambulantes/produtos", roles: ["operator", "admin", "super_admin", "superadmin"] },
  { icon: Building2, label: "Associação", path: "/admin/ambulantes/associacao", roles: ["admin", "super_admin", "superadmin", "associacao", "associacao_lider"] },
];

export const NAV_ITEMS = [
  { icon: LayoutDashboard, label: "Dashboard", path: "/admin", roles: ["admin", "super_admin"] },
  { icon: Activity, label: "Saúde da Plataforma", path: "/admin/health", roles: ["admin", "super_admin"] },
  { icon: Clock, label: "KYCs Pendentes", path: "/admin/kyc-pendentes", roles: ["operator", "admin", "super_admin"] },
  { icon: Users, label: "Clientes", path: "/admin/clientes", roles: ["operator", "moderador", "admin", "super_admin"] },
  { icon: BarChart2, label: "Financeiro", path: "/admin/financeiro", roles: ["financeiro", "admin", "super_admin"] },
  { icon: ClipboardCheck, label: "Fechamento & Repasses", path: "/admin/financeiro/fechamento", roles: ["financeiro", "admin", "super_admin"] },
  { icon: ShieldCheck, label: "Logs Financeiros", path: "/admin/compliance/logs-financeiros", roles: ["financeiro", "compliance", "auditor", "admin", "super_admin"] },
  { icon: CreditCard, label: "Transações", path: "/admin/payments", roles: ["financeiro", "admin", "super_admin"] },
  { icon: Landmark, label: "Saques / Payouts", path: "/admin/payouts", roles: ["financeiro", "admin", "super_admin"] },
  { icon: ShieldAlert, label: "Mediações", path: "/admin/disputes", roles: ["moderador", "admin", "super_admin"] },
  { icon: RefreshCw, label: "Estornos", path: "/admin/refunds", roles: ["financeiro", "admin", "super_admin"] },
  { icon: Ban, label: "Cancelamentos", path: "/admin/cancellations", roles: ["operator", "financeiro", "admin", "super_admin"] },
  { icon: Activity, label: "Operações Realtime", path: "/admin/operacoes", roles: ["admin", "super_admin"] },
  { icon: ShieldCheck, label: "Privacidade / LGPD", path: "/admin/lgpd", roles: ["super_admin"] },
  { icon: Clock, label: "Auditoria / Logs", path: "/admin/auditoria", roles: ["super_admin"] },
  { icon: ShieldAlert, label: "Antifraude", path: "/admin/antifraude", roles: ["admin", "super_admin"] },
  { icon: BarChart3, label: "Analytics Operacional", path: "/admin/analytics", roles: ["admin", "super_admin"] },
  { icon: ShieldCheck, label: "Permissões RBAC", path: "/admin/permissoes", roles: ["admin", "super_admin"] },
  { icon: Users, label: "Fila de Espera (Waitlist)", path: "/admin/waitlist", roles: ["marketing", "admin", "super_admin"] },
  { icon: CheckCircle2, label: "Quality Center", path: "/admin/quality", roles: ["admin", "super_admin"] },
  { icon: Shield, label: "Security Center", path: "/admin/security", roles: ["admin", "super_admin"] },
  { icon: Settings, label: "Configurações", path: "/admin/configuracoes", roles: ["admin", "super_admin"] },
  { icon: Divide, label: "Taxa de Serviço", path: "/admin/split", roles: ["financeiro", "admin", "super_admin"] },
  { icon: Landmark, label: "Contas UBT & PIX", path: "/admin/financeiro/contas-ubt", roles: ["financeiro", "admin", "super_admin"] },
  { icon: Building2, label: "Entidades", path: "/admin/entidades", roles: ["operator", "admin", "super_admin"] },
  { icon: Scale, label: "Arbitragem", path: "/admin/arbitragem", roles: ["moderador", "admin", "super_admin"] },
  { icon: Megaphone, label: "Conteúdo", path: "/admin/conteudo", roles: ["operator", "admin", "super_admin"] },
  { icon: Send, label: "Mensageria", path: "/admin/mensageria", roles: ["admin", "super_admin", "superadmin"] },
  { icon: BookOpen, label: "Wiki / Conhecimento", path: "/app/admin/wiki", roles: ["operator", "operations_manager", "financeiro", "moderador", "admin", "super_admin"] },
  { icon: FileCheck, label: "Auditoria de Docs", path: "/app/admin/documentos", roles: ["admin", "super_admin"] },
];

const sectionTitle = (path: string) => {
  if (path === "/admin") return "Dashboard";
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
  if (path.startsWith("/admin/coco")) {
    const match = COCO_NAV_ITEMS.find((n) => n.path === path);
    return match ? `Côco & Cia › ${match.label}` : "Côco & Cia";
  }
  const all = [...NAV_ITEMS, ...COCO_NAV_ITEMS, ...DIARISTAS_NAV_ITEMS, ...MOTOTAXI_NAV_ITEMS, ...CARROS_NAV_ITEMS, ...AMBULANTES_NAV_ITEMS];
  return all.find((n) => n.path === path)?.label ?? "Painel";
};

const Sidebar = ({ onItemClick }: { onItemClick?: () => void }) => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [role, setRole] = useState<string>("");
  const [adminName, setAdminName] = useState<string>("Admin UBT");
  const [assocCategory, setAssocCategory] = useState<string | null>(null);

  useEffect(() => {
    const fetchUserRole = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          let resolvedRole: string | null = user.email === "ubt.servicos@gmail.com" ? "super_admin" : null;
          let resolvedName = user.email || "Admin UBT";

          if (!resolvedRole) {
            const { data: profile } = await supabase
              .from("profiles")
              .select("role, name")
              .eq("id", user.id)
              .maybeSingle();
            if (profile?.role) {
              resolvedRole = profile.role;
              if (profile.name) resolvedName = profile.name;
            }
          }

          if (!resolvedRole) {
            const { data: dbUser } = await supabase
              .from("usuarios")
              .select("nome, role")
              .eq("id", user.id)
              .maybeSingle();
            if (dbUser?.role) {
              resolvedRole = dbUser.role;
              if (dbUser.nome) resolvedName = dbUser.nome;
            }
          }

          if (!resolvedRole || resolvedRole === "tomador" || resolvedRole === "prestador" || resolvedRole === "user") {
            const { data: cocoColab } = await supabase
              .from("coco_colaboradores")
              .select("perfil, status_aprovacao, is_ativo")
              .eq("user_id", user.id)
              .eq("status_aprovacao", "aprovado")
              .eq("is_ativo", true)
              .maybeSingle();
            if (cocoColab && (cocoColab.perfil === "alta_gestao" || cocoColab.perfil === "colaborador_administrativo")) {
              resolvedRole = cocoColab.perfil === "alta_gestao" ? "cocoecia-dirigentes" : "cocoecia-colaborador";
            }
          }

          if (!resolvedRole) {
            resolvedRole = (user.app_metadata?.role as string) || "tomador";
          }

          if (resolvedRole === "associacao" || resolvedRole === "associacao_lider") {
            let resolvedCat: string | null = null;
            if (typeof (supabase as any).rpc === "function") {
              try {
                const { data: scope } = await (supabase as any).rpc("get_my_association_scope");
                if (scope && typeof scope === "object" && (scope as any).associacao_categoria) {
                  resolvedCat = String((scope as any).associacao_categoria).toLowerCase().trim();
                }
              } catch {
                // fallback below
              }
            }
            setAssocCategory(resolvedCat || "mototaxi");
          } else {
            setAssocCategory(null);
          }

          setRole(resolvedRole);
          setAdminName(resolvedName);
        }
      } catch (e) {
        console.warn("Erro ao buscar role no AdminLayout:", e);
      }
    };
    fetchUserRole();
  }, []);

  const logout = async () => {
    await supabase.auth.signOut();
    navigate("/admin/login");
  };

  const initials = adminName
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const isSuperOrAdmin =
    role === "super_admin" || role === "superadmin" || role === "admin";
  const isAssocRole = role === "associacao" || role === "associacao_lider";

  const filteredItems = NAV_ITEMS.filter((item) => {
    if (!item.roles) return true;
    if (role === "super_admin" || role === "superadmin") return true;
    return item.roles.includes(role);
  });

  const cocoItems =
    !isAdminVerticalEnabled("coco_cia") || isAssocRole
      ? []
      : COCO_NAV_ITEMS.filter((item) => {
          if (!item.roles) return true;
          return item.roles.includes(role);
        });

  // Categorize filtered items
  const painelItems = filteredItems.filter(item => ["/admin", "/admin/operacoes", "/admin/health"].includes(item.path));
  const operacoesItems = filteredItems.filter(item => ["/admin/clientes", "/admin/kyc-pendentes", "/admin/mensageria", "/admin/waitlist", "/admin/entidades", "/admin/conteudo"].includes(item.path));
  const financeiroItems = filteredItems.filter(item => ["/admin/payments", "/admin/payouts", "/admin/refunds", "/admin/split", "/admin/financeiro/fechamento", "/admin/financeiro/contas-ubt", "/admin/financeiro", "/admin/sorteio/1-5", "/admin/sorteio/1-11"].includes(item.path));
  const complianceItems = filteredItems.filter(item => ["/admin/compliance/logs-financeiros", "/app/admin/documentos", "/admin/disputes", "/admin/arbitragem", "/admin/cancellations", "/admin/antifraude", "/admin/analytics"].includes(item.path));
  const sistemaItems = filteredItems.filter(item => ["/admin/configuracoes", "/admin/security", "/admin/lgpd", "/admin/auditoria", "/app/admin/wiki", "/admin/quality", "/admin/permissoes"].includes(item.path));

  const diaristasItems =
    !isAdminVerticalEnabled("diaristas") || (isAssocRole && assocCategory !== "diarista")
      ? []
      : DIARISTAS_NAV_ITEMS.filter((item) => !item.roles || isSuperOrAdmin || item.roles.includes(role));
  const mototaxiItems =
    isAssocRole && assocCategory !== "mototaxi"
      ? []
      : MOTOTAXI_NAV_ITEMS.filter((item) => !item.roles || isSuperOrAdmin || item.roles.includes(role));
  const carrosItems =
    !isAdminVerticalEnabled("carros") || (isAssocRole && assocCategory !== "carro")
      ? []
      : CARROS_NAV_ITEMS.filter((item) => !item.roles || isSuperOrAdmin || item.roles.includes(role));
  const ambulantesItems =
    !isAdminVerticalEnabled("ambulantes") || (isAssocRole && assocCategory !== "ambulante")
      ? []
      : AMBULANTES_NAV_ITEMS.filter((item) => !item.roles || isSuperOrAdmin || item.roles.includes(role));

  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {
      painel: false,
      operacoes: false,
      financeiro: false,
      compliance: false,
      sistema: false,
      diaristas: false,
      mototaxi: false,
      carros: false,
      ambulantes: false,
      coco: false
    };
    // Auto expand active section
    if (painelItems.some(item => pathname === item.path)) initial.painel = true;
    else if (operacoesItems.some(item => pathname === item.path)) initial.operacoes = true;
    else if (financeiroItems.some(item => pathname === item.path)) initial.financeiro = true;
    else if (complianceItems.some(item => pathname === item.path)) initial.compliance = true;
    else if (sistemaItems.some(item => pathname === item.path)) initial.sistema = true;
    else if (diaristasItems.some(item => pathname === item.path || pathname.startsWith("/admin/diaristas"))) initial.diaristas = true;
    else if (mototaxiItems.some(item => pathname === item.path || pathname.startsWith("/admin/mototaxistas"))) initial.mototaxi = true;
    else if (carrosItems.some(item => pathname === item.path || pathname.startsWith("/admin/carros"))) initial.carros = true;
    else if (ambulantesItems.some(item => pathname === item.path || pathname.startsWith("/admin/ambulantes"))) initial.ambulantes = true;
    else if (cocoItems.some(item => pathname === item.path || pathname.startsWith("/admin/coco"))) initial.coco = true;
    else initial.painel = true;
    return initial;
  });

  useEffect(() => {
    if (pathname.startsWith("/admin/carros")) {
      setExpanded((prev) => ({ ...prev, carros: true }));
    } else if (pathname.startsWith("/admin/mototaxistas")) {
      setExpanded((prev) => ({ ...prev, mototaxi: true }));
    } else if (pathname.startsWith("/admin/ambulantes")) {
      setExpanded((prev) => ({ ...prev, ambulantes: true }));
    } else if (pathname.startsWith("/admin/diaristas")) {
      setExpanded((prev) => ({ ...prev, diaristas: true }));
    } else if (pathname.startsWith("/admin/coco")) {
      setExpanded((prev) => ({ ...prev, coco: true }));
    } else if (isAssocRole && assocCategory === "carro") {
      setExpanded((prev) => ({ ...prev, carros: true }));
    } else if (isAssocRole && assocCategory === "mototaxi") {
      setExpanded((prev) => ({ ...prev, mototaxi: true }));
    } else if (isAssocRole && assocCategory === "ambulante") {
      setExpanded((prev) => ({ ...prev, ambulantes: true }));
    } else if (isAssocRole && assocCategory === "diarista") {
      setExpanded((prev) => ({ ...prev, diaristas: true }));
    } else if (role === "cocoecia" || role === "cocoecia-dirigentes" || role === "cocoecia-colaborador") {
      setExpanded((prev) => ({ ...prev, coco: true }));
    }
  }, [pathname, isAssocRole, assocCategory, role]);

  const toggleCategory = (id: string) => {
    setExpanded(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const renderCategory = (id: string, title: string, Icon: any, items: typeof filteredItems) => {
    if (items.length === 0) return null;
    const isExpanded = expanded[id];

    return (
      <div key={id} style={{ display: "flex", flexDirection: "column", gap: 2, marginBottom: 8 }}>
        <button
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
            transition: "background 150ms"
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = "rgba(255,255,255,0.04)";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = "transparent";
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Icon size={16} color="rgba(255,255,255,0.50)" />
            <span style={{ fontSize: 13 }}>{title}</span>
          </div>
          <span style={{ fontSize: 8, color: "rgba(255,255,255,0.30)", transition: "transform 200ms", transform: isExpanded ? "rotate(90deg)" : "rotate(0deg)" }}>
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
                  onMouseEnter={(e) => {
                    if (!active) e.currentTarget.style.background = "rgba(255,255,255,0.04)";
                  }}
                  onMouseLeave={(e) => {
                    if (!active) e.currentTarget.style.background = "transparent";
                  }}
                >
                  <ItemIcon size={14} color={active ? "#0DB87E" : "rgba(255,255,255,0.35)"} />
                  {item.label}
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
        width: 240,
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
            textTransform: "uppercase"
          }}
        >
          {role.replace("_", " ")}
        </span>
      </div>
      <nav style={{ flex: 1, padding: "8px 12px", display: "flex", flexDirection: "column", gap: 2, overflowY: "auto" }}>
        {renderCategory("painel", "Painel de Controle", BarChart3, painelItems)}
        {renderCategory("operacoes", "Operações & Entidades", Users, operacoesItems)}
        {renderCategory("financeiro", "Financeiro", CreditCard, financeiroItems)}
        {renderCategory("compliance", "Compliance & Risco", ShieldAlert, complianceItems)}
        {renderCategory("sistema", "Sistema & Config", Settings, sistemaItems)}
        {renderCategory("diaristas", "Diaristas", Sparkles, diaristasItems)}
        {renderCategory("mototaxi", "Mototaxistas", Bike, mototaxiItems)}
        {renderCategory("carros", "Carros", Car, carrosItems)}
        {renderCategory("ambulantes", "Ambulantes", ShoppingBag, ambulantesItems)}
        {renderCategory("coco", "Côco & Cia", Recycle, cocoItems)}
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
          <span style={{ fontFamily: "DM Sans", fontSize: 13, color: "rgba(255,255,255,0.90)", textOverflow: "ellipsis", overflow: "hidden", whiteSpace: "nowrap" }}>
            {adminName}
          </span>
          <span style={{ fontFamily: "DM Sans", fontSize: 10, color: "rgba(255,255,255,0.40)", textTransform: "capitalize" }}>
            {role.replace("_", " ")}
          </span>
        </div>
        <button onClick={logout} aria-label="Sair" style={{ background: "none", border: "none", cursor: "pointer", padding: 4 }}>
          <LogOut size={16} color="rgba(255,255,255,0.40)" />
        </button>
      </div>
    </aside>
  );
};

const TopBar = ({ onMenu }: { onMenu?: () => void }) => {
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
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        {onMenu && (
          <button onClick={onMenu} aria-label="Menu" style={{ background: "none", border: "none", cursor: "pointer" }}>
            <Menu size={20} color="#E4E4E7" />
          </button>
        )}
        <div style={{ fontFamily: "DM Sans", fontSize: 13, color: "#71717A" }}>
          UBT Admin <span style={{ margin: "0 6px" }}>/</span>
          <span style={{ color: "#E4E4E7", fontWeight: 500 }}>{sectionTitle(pathname)}</span>
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <span style={{ fontFamily: "DM Sans", fontSize: 13, color: "#71717A" }}>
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
          <span className="admin-pulse" style={{ width: 6, height: 6, borderRadius: 999, background: "#0DB87E", display: "inline-block" }} />
          Ao vivo
        </span>
      </div>
    </header>
  );
};

export const AdminLayout = ({ children }: { children: React.ReactNode }) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const isDesktop = typeof window !== "undefined" && window.innerWidth >= 1024;
  const [desktop, setDesktop] = useState(isDesktop);
  useEffect(() => {
    const onR = () => setDesktop(window.innerWidth >= 1024);
    window.addEventListener("resize", onR);
    return () => window.removeEventListener("resize", onR);
  }, []);

  return (
    <AdminToastProvider>
      <div style={{ height: "100svh", display: "flex", overflow: "hidden", background: "var(--admin-bg)" }}>
        {desktop && <Sidebar />}
        {!desktop && drawerOpen && (
          <>
            <div
              onClick={() => setDrawerOpen(false)}
              style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.4)", zIndex: 60 }}
            />
            <div style={{ position: "fixed", left: 0, top: 0, height: "100svh", zIndex: 70 }}>
              <Sidebar onItemClick={() => setDrawerOpen(false)} />
              <button
                onClick={() => setDrawerOpen(false)}
                aria-label="Fechar"
                style={{ position: "absolute", top: 18, right: -36, background: "#0F172A", border: "none", color: "#fff", padding: 6, borderRadius: 8, cursor: "pointer" }}
              >
                <X size={16} />
              </button>
            </div>
          </>
        )}
        <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
          <TopBar onMenu={!desktop ? () => setDrawerOpen(true) : undefined} />
          <main style={{ flex: 1, overflowY: "auto", background: "var(--admin-bg)" }}>{children}</main>
        </div>
      </div>
    </AdminToastProvider>
  );
};
