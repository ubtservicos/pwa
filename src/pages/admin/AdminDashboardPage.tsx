import { useState, useEffect, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  Bike,
  Building2,
  Car,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileText,
  Palette,
  Pizza,
  RefreshCw,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
  Store,
  Users,
  Wine,
  XCircle,
} from "lucide-react";
import { Card, Pill, GhostButton } from "@/components/admin/ui";
import { useAdminToast } from "@/components/admin/AdminToast";
import { supabase } from "@/lib/supabase";
import { HelpTooltip } from "@/components/admin/HelpTooltip";

const formatBR = (n: number) =>
  "R$ " +
  (Number(n) || 0).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

interface ExecutiveDashboardData {
  saude: {
    sistema_online: boolean;
    edge_functions: boolean;
    realtime: boolean;
    banco_acessivel: boolean;
    fila_notificacoes: number;
    fila_pagamentos: number;
    ultima_sincronizacao: string;
    tempo_medio_resposta_ms: number;
  };
  kpis_dia: {
    gmv: number;
    receita_ubt: number;
    pedidos: number;
    pagamentos_aprovados: number;
    pagamentos_recusados: number;
    payouts_realizados: number;
    reembolsos: number;
    cancelamentos: number;
  };
  operacao: {
    mototaxi: { requested: number; completed: number; avg_duration_min: number; cancelled: number };
    carros?: { requested: number; completed: number; avg_duration_min: number; cancelled: number };
    pizzas?: { hoje: number; ativos: number; lojasOnline: number };
    adegas?: { hoje: number; ativos: number; lojasOnline: number };
    diaristas: { agendamentos: number; concluidos: number; pendentes: number; online?: number };
    ambulantes: { pedidos: number; entregues: number; pendentes: number; online?: number };
    coco: { solicitacoes: number; coletas_concluidas: number; veiculos_ativos: number };
    arteCultura?: { organizacoes: number; eventosAtivos: number };
  };
  usuarios: {
    novos_usuarios: number;
    prestadores: number;
    tomadores: number;
    kyc_pendentes: number;
    kyc_aprovados_hoje: number;
    usuarios_bloqueados: number;
  };
  financeiro: {
    gmv_total: number;
    ticket_medio: number;
    split_total: number;
    saldo_aguardando_payout: number;
    chargebacks: number;
    disputas: number;
  };
  alertas: Array<{
    id: string;
    type: string;
    severity: string;
    message: string;
    count: number;
  }>;
  tendencias: Array<{
    day: string;
    gmv: number;
    cadastros: number;
    pedidos: number;
    pwa_installs: number;
    conversao: number;
  }>;
}

interface LaunchReadinessState {
  envLabel: "PRODUÇÃO" | "HOMOLOGAÇÃO";
  isProd: boolean;
  ubtFeePercent: number;
  creditCardFeePercent: number;
  nfseAmbiente: string;
  nfseAliquota: number;
  nfseUltimoDps: number;
  nfseEmitidasHoje: number;
  nfseErrosHoje: number;
  nfseSchemaStatus: string;
  nfseSchemaMessage: string | null;
  funnelTotalPf: number;
  funnelOnboard: number;
  funnelPix: number;
  funnelMp: number;
}

const DEFAULT_DASHBOARD: ExecutiveDashboardData = {
  saude: {
    sistema_online: true,
    edge_functions: true,
    realtime: true,
    banco_acessivel: true,
    fila_notificacoes: 0,
    fila_pagamentos: 0,
    ultima_sincronizacao: new Date().toISOString(),
    tempo_medio_resposta_ms: 0,
  },
  kpis_dia: {
    gmv: 0,
    receita_ubt: 0,
    pedidos: 0,
    pagamentos_aprovados: 0,
    pagamentos_recusados: 0,
    payouts_realizados: 0,
    reembolsos: 0,
    cancelamentos: 0,
  },
  operacao: {
    mototaxi: { requested: 0, completed: 0, avg_duration_min: 0, cancelled: 0 },
    carros: { requested: 0, completed: 0, avg_duration_min: 0, cancelled: 0 },
    pizzas: { hoje: 0, ativos: 0, lojasOnline: 0 },
    adegas: { hoje: 0, ativos: 0, lojasOnline: 0 },
    diaristas: { agendamentos: 0, concluidos: 0, pendentes: 0, online: 0 },
    ambulantes: { pedidos: 0, entregues: 0, pendentes: 0, online: 0 },
    coco: { solicitacoes: 0, coletas_concluidas: 0, veiculos_ativos: 0 },
    arteCultura: { organizacoes: 0, eventosAtivos: 0 },
  },
  usuarios: {
    novos_usuarios: 0,
    prestadores: 0,
    tomadores: 0,
    kyc_pendentes: 0,
    kyc_aprovados_hoje: 0,
    usuarios_bloqueados: 0,
  },
  financeiro: {
    gmv_total: 0,
    ticket_medio: 0,
    split_total: 0,
    saldo_aguardando_payout: 0,
    chargebacks: 0,
    disputas: 0,
  },
  alertas: [],
  tendencias: [],
};

const QUICK_OPS_SHORTCUTS = [
  { label: "KYCs Pendentes", path: "/admin/kyc-pendentes", icon: Clock, accent: "#F5A623" },
  { label: "Estornos", path: "/admin/refunds", icon: RefreshCw, accent: "#E84040" },
  { label: "Fechamento Dia 10/15", path: "/admin/financeiro/fechamento", icon: ClipboardCheck, accent: "#00E676" },
  { label: "NFS-e Nacional", path: "/admin/financeiro/nfse", icon: FileText, accent: "#38BDF8" },
  { label: "Estabelecimentos", path: "/admin/estabelecimentos", icon: Store, accent: "#A855F7" },
];

export default function AdminDashboardPage() {
  const navigate = useNavigate();
  const toast = useAdminToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const [data, setData] = useState<ExecutiveDashboardData | null>(null);
  const [readiness, setReadiness] = useState<LaunchReadinessState>({
    envLabel: "HOMOLOGAÇÃO",
    isProd: false,
    ubtFeePercent: 10,
    creditCardFeePercent: 4.99,
    nfseAmbiente: "homologacao",
    nfseAliquota: 6.0,
    nfseUltimoDps: 0,
    nfseEmitidasHoje: 0,
    nfseErrosHoje: 0,
    nfseSchemaStatus: "unknown",
    nfseSchemaMessage: null,
    funnelTotalPf: 0,
    funnelOnboard: 0,
    funnelPix: 0,
    funnelMp: 0,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<Date>(new Date());

  const loadDashboardData = useCallback(
    async (isManual = false) => {
      if (isManual) setRefreshing(true);
      try {
        const startOfTodayIso = new Date(new Date().setHours(0, 0, 0, 0)).toISOString();

        const [
          rpcRes,
          carroRidesRes,
          ambPedidosRes,
          diaristasAgRes,
          pizzaPedidosRes,
          adegaPedidosRes,
          pizzaStoresRes,
          adegaStoresRes,
          diaristaOnlineRes,
          ambOnlineRes,
          arteOrgsRes,
          arteEventosRes,
          finSettingsRes,
          nfseCfgRes,
          nfseTodayRes,
          usersFunnelRes,
        ] = await Promise.all([
          Promise.resolve()
            .then(() => supabase.rpc("get_executive_dashboard_kpis"))
            .catch(() => ({ data: null, error: null })),
          Promise.resolve()
            .then(() => supabase.from("carro_corridas").select("status, duration_min"))
            .catch(() => ({ data: [] })),
          Promise.resolve()
            .then(() => supabase.from("pedidos").select("status"))
            .catch(() => ({ data: [] })),
          Promise.resolve()
            .then(() => supabase.from("diarista_agendamentos").select("status"))
            .catch(() => ({ data: [] })),
          Promise.resolve()
            .then(() => supabase.from("pizza_pedidos").select("status, created_at"))
            .catch(() => ({ data: [] })),
          Promise.resolve()
            .then(() => supabase.from("adega_pedidos").select("status, created_at"))
            .catch(() => ({ data: [] })),
          Promise.resolve()
            .then(() =>
              supabase
                .from("prestador_pizza")
                .select("user_id", { count: "exact", head: true })
                .eq("online", true)
                .eq("kyc_status", "approved"),
            )
            .catch(() => ({ count: 0 })),
          Promise.resolve()
            .then(() =>
              supabase
                .from("prestador_adega")
                .select("user_id", { count: "exact", head: true })
                .eq("online", true)
                .eq("kyc_status", "approved"),
            )
            .catch(() => ({ count: 0 })),
          Promise.resolve()
            .then(() =>
              supabase
                .from("diarista_perfis")
                .select("user_id", { count: "exact", head: true })
                .eq("is_online", true),
            )
            .catch(() => ({ count: 0 })),
          Promise.resolve()
            .then(() =>
              supabase
                .from("ambulante_sessions")
                .select("id", { count: "exact", head: true })
                .eq("is_online", true),
            )
            .catch(() => ({ count: 0 })),
          Promise.resolve()
            .then(() =>
              supabase
                .from("arte_cultura_organizacoes")
                .select("id", { count: "exact", head: true }),
            )
            .catch(() => ({ count: 0 })),
          Promise.resolve()
            .then(() =>
              supabase
                .from("arte_cultura_eventos")
                .select("id", { count: "exact", head: true })
                .eq("ativo", true),
            )
            .catch(() => ({ count: 0 })),
          Promise.resolve()
            .then(() =>
              supabase
                .from("platform_financial_settings")
                .select("ubt_total_fee_percent, credit_card_fee_percent")
                .eq("id", 1)
                .maybeSingle(),
            )
            .catch(() => ({ data: null })),
          Promise.resolve()
            .then(() =>
              supabase
                .from("nfse_config_fiscal")
                .select(
                  "ambiente, aliquota_simples_nacional, ultimo_numero_dps, schema_watch_status, schema_watch_message",
                )
                .eq("id", 1)
                .maybeSingle(),
            )
            .catch(() => ({ data: null })),
          Promise.resolve()
            .then(() =>
              supabase
                .from("nfse_emissoes")
                .select("status, created_at")
                .gte("created_at", startOfTodayIso),
            )
            .catch(() => ({ data: [] })),
          Promise.resolve()
            .then(() =>
              supabase
                .from("usuarios")
                .select(
                  "id, cnpj, onboard_completed_at, pix_key_completed_at, mp_linked_at, chave_pix, possui_mercadopago",
                ),
            )
            .catch(() => ({ data: [] })),
        ]);

        const baseRpc: ExecutiveDashboardData =
          rpcRes?.data && typeof rpcRes.data === "object"
            ? {
                ...DEFAULT_DASHBOARD,
                ...(rpcRes.data as ExecutiveDashboardData),
                saude: { ...DEFAULT_DASHBOARD.saude, ...(rpcRes.data as any).saude },
                kpis_dia: { ...DEFAULT_DASHBOARD.kpis_dia, ...(rpcRes.data as any).kpis_dia },
                operacao: { ...DEFAULT_DASHBOARD.operacao, ...(rpcRes.data as any).operacao },
                usuarios: { ...DEFAULT_DASHBOARD.usuarios, ...(rpcRes.data as any).usuarios },
                financeiro: { ...DEFAULT_DASHBOARD.financeiro, ...(rpcRes.data as any).financeiro },
                alertas: Array.isArray((rpcRes.data as any).alertas)
                  ? (rpcRes.data as any).alertas
                  : [],
                tendencias: Array.isArray((rpcRes.data as any).tendencias)
                  ? (rpcRes.data as any).tendencias
                  : [],
              }
            : DEFAULT_DASHBOARD;

        const carroRows = (carroRidesRes as any)?.data || [];
        const completedCarros = carroRows.filter((r: any) =>
          ["completed", "finished", "concluida", "paid"].includes(
            String(r.status || "").toLowerCase(),
          ),
        );
        const cancelledCarros = carroRows.filter((r: any) =>
          ["cancelled", "canceled", "cancelada", "expired"].includes(
            String(r.status || "").toLowerCase(),
          ),
        );
        const durations = completedCarros
          .map((r: any) => Number(r.duration_min || 0))
          .filter((n: number) => n > 0);
        const avgDuration =
          durations.length > 0
            ? Math.round(durations.reduce((a: number, b: number) => a + b, 0) / durations.length)
            : 0;

        const ambRows = (ambPedidosRes as any)?.data || [];
        const ambEntregues = ambRows.filter((p: any) =>
          ["completed", "paid"].includes(String(p.status || "").toLowerCase()),
        ).length;
        const ambPendentes = ambRows.filter((p: any) =>
          ["pending", "confirmed", "preparing", "ready"].includes(
            String(p.status || "").toLowerCase(),
          ),
        ).length;

        const diaRows = (diaristasAgRes as any)?.data || [];
        const diaConcluidos = diaRows.filter((d: any) =>
          ["completed", "paid"].includes(String(d.status || "").toLowerCase()),
        ).length;
        const diaPendentes = diaRows.filter((d: any) =>
          ["pending_confirm", "confirmed", "in_progress"].includes(
            String(d.status || "").toLowerCase(),
          ),
        ).length;

        const activeDeliveryStatuses = new Set([
          "paid",
          "accepted",
          "confirmed",
          "preparing",
          "ready",
          "out_for_delivery",
          "delivering",
        ]);
        const pizzaRows = (pizzaPedidosRes as any)?.data || [];
        const pizzaHoje = pizzaRows.filter(
          (p: any) => p.created_at && p.created_at >= startOfTodayIso,
        ).length;
        const pizzaAtivos = pizzaRows.filter((p: any) =>
          activeDeliveryStatuses.has(String(p.status || "").toLowerCase()),
        ).length;

        const adegaRows = (adegaPedidosRes as any)?.data || [];
        const adegaHoje = adegaRows.filter(
          (p: any) => p.created_at && p.created_at >= startOfTodayIso,
        ).length;
        const adegaAtivos = adegaRows.filter((p: any) =>
          activeDeliveryStatuses.has(String(p.status || "").toLowerCase()),
        ).length;

        const hydrated: ExecutiveDashboardData = {
          ...baseRpc,
          operacao: {
            ...baseRpc.operacao,
            carros: {
              requested: carroRows.length,
              completed: completedCarros.length,
              avg_duration_min: avgDuration,
              cancelled: cancelledCarros.length,
            },
            pizzas: {
              hoje: pizzaHoje,
              ativos: pizzaAtivos,
              lojasOnline: Number((pizzaStoresRes as any)?.count || 0),
            },
            adegas: {
              hoje: adegaHoje,
              ativos: adegaAtivos,
              lojasOnline: Number((adegaStoresRes as any)?.count || 0),
            },
            ambulantes: {
              pedidos: ambRows.length,
              entregues: ambEntregues,
              pendentes: ambPendentes,
              online: Number((ambOnlineRes as any)?.count || 0),
            },
            diaristas: {
              agendamentos: diaRows.length,
              concluidos: diaConcluidos,
              pendentes: diaPendentes,
              online: Number((diaristaOnlineRes as any)?.count || 0),
            },
            arteCultura: {
              organizacoes: Number((arteOrgsRes as any)?.count || 0),
              eventosAtivos: Number((arteEventosRes as any)?.count || 0),
            },
          },
        };

        // Prontidão Ambiente + NFS-e + Funil 3-Steps
        const finRow = (finSettingsRes as any)?.data || null;
        const nfseRow = (nfseCfgRes as any)?.data || null;
        const nfseTodayRows = (nfseTodayRes as any)?.data || [];
        const nfseEmitidasHoje = nfseTodayRows.filter((r: any) =>
          ["authorized", "autorizada"].includes(String(r.status || "").toLowerCase()),
        ).length;
        const nfseErrosHoje = nfseTodayRows.filter((r: any) =>
          ["error", "rejected", "failed"].includes(String(r.status || "").toLowerCase()),
        ).length;

        const nfseAmb = String(nfseRow?.ambiente || "homologacao").toLowerCase();
        const isProd = nfseAmb === "producao";

        const allUsers = (usersFunnelRes as any)?.data || [];
        const pfUsers = allUsers.filter((u: any) => !String(u.cnpj || "").trim());
        const funnelOnboard = pfUsers.filter((u: any) => Boolean(u.onboard_completed_at)).length;
        const funnelPix = pfUsers.filter(
          (u: any) => Boolean(u.pix_key_completed_at) || Boolean(String(u.chave_pix || "").trim()),
        ).length;
        const funnelMp = pfUsers.filter(
          (u: any) => Boolean(u.mp_linked_at) || Boolean(u.possui_mercadopago),
        ).length;

        setReadiness({
          envLabel: isProd ? "PRODUÇÃO" : "HOMOLOGAÇÃO",
          isProd,
          ubtFeePercent: Number(finRow?.ubt_total_fee_percent ?? 10),
          creditCardFeePercent: Number(finRow?.credit_card_fee_percent ?? 4.99),
          nfseAmbiente: nfseAmb,
          nfseAliquota: Number(nfseRow?.aliquota_simples_nacional ?? 6.0),
          nfseUltimoDps: Number(nfseRow?.ultimo_numero_dps ?? 0),
          nfseEmitidasHoje,
          nfseErrosHoje,
          nfseSchemaStatus: String(nfseRow?.schema_watch_status || "unknown"),
          nfseSchemaMessage: nfseRow?.schema_watch_message || null,
          funnelTotalPf: pfUsers.length,
          funnelOnboard,
          funnelPix,
          funnelMp,
        });

        setData(hydrated);
        setLastRefreshedAt(new Date());
      } catch (err: any) {
        console.error("Erro ao carregar Dashboard Executivo:", err);
        toastRef.current.show("Erro ao sincronizar Centro de Controle.");
        setData((prev) => prev ?? DEFAULT_DASHBOARD);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [],
  );

  useEffect(() => {
    void loadDashboardData();

    const interval = setInterval(() => {
      void loadDashboardData();
    }, 30000);

    const channel = supabase
      .channel("executive_dashboard_realtime")
      .on("postgres_changes", { event: "*", schema: "public", table: "mototaxi_corridas" }, () =>
        void loadDashboardData(),
      )
      .on("postgres_changes", { event: "*", schema: "public", table: "carro_corridas" }, () =>
        void loadDashboardData(),
      )
      .on("postgres_changes", { event: "*", schema: "public", table: "pizza_pedidos" }, () =>
        void loadDashboardData(),
      )
      .on("postgres_changes", { event: "*", schema: "public", table: "adega_pedidos" }, () =>
        void loadDashboardData(),
      )
      .on("postgres_changes", { event: "*", schema: "public", table: "pedidos" }, () =>
        void loadDashboardData(),
      )
      .on("postgres_changes", { event: "*", schema: "public", table: "diarista_agendamentos" }, () =>
        void loadDashboardData(),
      )
      .on("postgres_changes", { event: "*", schema: "public", table: "payments" }, () =>
        void loadDashboardData(),
      )
      .on("postgres_changes", { event: "*", schema: "public", table: "usuarios" }, () =>
        void loadDashboardData(),
      )
      .subscribe();

    return () => {
      clearInterval(interval);
      supabase.removeChannel(channel);
    };
  }, [loadDashboardData]);

  if (loading || !data) {
    return (
      <div className="p-8 flex flex-col items-center justify-center min-h-[60vh]">
        <RefreshCw size={32} className="animate-spin text-emerald-500 mb-4" />
        <p className="text-sm text-zinc-400">Carregando Centro de Controle Operacional UBT...</p>
      </div>
    );
  }

  const { saude, kpis_dia, operacao, usuarios, financeiro, alertas, tendencias } = data;
  const pct = (part: number, total: number) =>
    total > 0 ? Math.round((part / total) * 100) : 0;

  const feePctLabel = `${readiness.ubtFeePercent.toFixed(
    Number.isInteger(readiness.ubtFeePercent) ? 0 : 1,
  )}%`;

  return (
    <div data-testid="admin-dashboard-page" className="p-4 sm:p-6 md:p-8 space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl font-extrabold text-white m-0">
              Centro de Controle Operacional
            </h1>
            <Pill bg="rgba(0,230,118,0.14)" color="#00E676" size="sm">
              Live Realtime
            </Pill>
            <span
              data-testid="dashboard-env-badge"
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold tracking-wide border ${
                readiness.isProd
                  ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/40"
                  : "bg-amber-500/15 text-amber-300 border-amber-500/40"
              }`}
            >
              {readiness.envLabel}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-zinc-400 mt-1 m-0">
            Visão executiva 5 segundos · UBT SuperApp Ubatuba
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-xs text-zinc-500">
            Atualizado: {lastRefreshedAt.toLocaleTimeString("pt-BR")}
          </span>
          <GhostButton onClick={() => void loadDashboardData(true)} disabled={refreshing}>
            <span className="inline-flex items-center gap-1.5">
              <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} />
              {refreshing ? "Atualizando..." : "Atualizar (30s)"}
            </span>
          </GhostButton>
        </div>
      </div>

      {/* BARRA DE ATALHOS RÁPIDOS DE OPERAÇÃO */}
      <div
        data-testid="dashboard-quick-shortcuts"
        className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1"
      >
        {QUICK_OPS_SHORTCUTS.map((sc) => (
          <button
            key={sc.path}
            type="button"
            onClick={() => navigate(sc.path)}
            className="shrink-0 inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#121215] hover:bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-xs font-bold text-zinc-200 cursor-pointer transition-colors"
          >
            <sc.icon size={14} style={{ color: sc.accent }} />
            <span>{sc.label}</span>
          </button>
        ))}
      </div>

      {/* VISÃO 5 SEGUNDOS: PRONTIDÃO AMBIENTE/NFS-e + FUNIL 3-STEPS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Card Prontidão do Ambiente & Motor Fiscal (NFS-e) */}
        <Card
          data-testid="dashboard-nfse-readiness-card"
          className="p-5 border border-zinc-800 bg-[#121215] space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileText size={17} className="text-sky-400" />
              <h2 className="font-display text-sm font-extrabold uppercase tracking-wider text-zinc-200 m-0">
                Prontidão Fiscal · NFS-e Nacional
              </h2>
            </div>
            <GhostButton
              onClick={() => navigate("/admin/financeiro/nfse")}
              style={{ padding: "4px 10px", fontSize: 12 }}
            >
              Abrir NFS-e →
            </GhostButton>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl bg-[#09090B] border border-zinc-800/80 p-3">
              <div className="text-[10px] font-bold uppercase text-zinc-500">Ambiente</div>
              <div
                className={`text-sm font-extrabold mt-0.5 ${
                  readiness.isProd ? "text-emerald-400" : "text-amber-400"
                }`}
              >
                {readiness.envLabel}
              </div>
            </div>
            <div className="rounded-xl bg-[#09090B] border border-zinc-800/80 p-3">
              <div className="text-[10px] font-bold uppercase text-zinc-500">Alíquota SN</div>
              <div className="text-sm font-extrabold text-white mt-0.5">
                {readiness.nfseAliquota.toFixed(2)}%
              </div>
            </div>
            <div className="rounded-xl bg-[#09090B] border border-zinc-800/80 p-3">
              <div className="text-[10px] font-bold uppercase text-zinc-500">Última DPS</div>
              <div className="text-sm font-extrabold text-sky-400 mt-0.5">
                #{readiness.nfseUltimoDps}
              </div>
            </div>
            <div className="rounded-xl bg-[#09090B] border border-zinc-800/80 p-3">
              <div className="text-[10px] font-bold uppercase text-zinc-500">Hoje (OK / Erro)</div>
              <div className="text-sm font-extrabold mt-0.5">
                <span className="text-emerald-400">{readiness.nfseEmitidasHoje}</span>
                <span className="text-zinc-600 mx-1">/</span>
                <span className={readiness.nfseErrosHoje > 0 ? "text-rose-400" : "text-zinc-400"}>
                  {readiness.nfseErrosHoje}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 text-xs pt-1 border-t border-zinc-800/70">
            <span className="text-zinc-400">Sentinela XSD SEFIN:</span>
            <span
              className={`font-bold ${
                readiness.nfseSchemaStatus === "drift_detected"
                  ? "text-rose-400"
                  : readiness.nfseSchemaStatus === "ok"
                    ? "text-emerald-400"
                    : "text-zinc-300"
              }`}
            >
              {readiness.nfseSchemaStatus === "drift_detected"
                ? "⚠️ Drift detectado — revisar XSD"
                : readiness.nfseSchemaStatus === "ok"
                  ? "✓ Schema sincronizado"
                  : "Aguardando checagem"}
            </span>
          </div>
        </Card>

        {/* Card Funil 3-Steps em Tempo Real */}
        <Card
          data-testid="dashboard-3step-funnel-card"
          className="p-5 border border-zinc-800 bg-[#121215] space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users size={17} className="text-[#00E676]" />
              <h2 className="font-display text-sm font-extrabold uppercase tracking-wider text-zinc-200 m-0">
                Funil 3-Steps (Onboard → Chave-Pix → Vínculo MP)
              </h2>
            </div>
            <GhostButton
              onClick={() => navigate("/admin/clientes")}
              style={{ padding: "4px 10px", fontSize: 12 }}
            >
              Clientes →
            </GhostButton>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            {[
              {
                label: "1. Onboard",
                val: readiness.funnelOnboard,
                pct: pct(readiness.funnelOnboard, readiness.funnelTotalPf),
                color: "#38BDF8",
              },
              {
                label: "2. Chave-Pix",
                val: readiness.funnelPix,
                pct: pct(readiness.funnelPix, readiness.funnelTotalPf),
                color: "#F5A623",
              },
              {
                label: "3. Vínculo MP",
                val: readiness.funnelMp,
                pct: pct(readiness.funnelMp, readiness.funnelTotalPf),
                color: "#00E676",
              },
            ].map((step) => (
              <div
                key={step.label}
                className="rounded-xl bg-[#09090B] border border-zinc-800/80 p-3 space-y-1.5"
              >
                <div className="text-[10px] font-bold uppercase text-zinc-400">{step.label}</div>
                <div className="flex items-baseline justify-between gap-1">
                  <span className="font-display text-lg font-extrabold text-white">{step.val}</span>
                  <span className="text-[11px] font-bold" style={{ color: step.color }}>
                    {step.pct}%
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${step.pct}%`, backgroundColor: step.color }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between text-xs text-zinc-400 pt-1 border-t border-zinc-800/70">
            <span>Base PF ativa total: {readiness.funnelTotalPf} contas</span>
            <span className="text-zinc-300 font-semibold">
              KYCs pendentes: <strong className="text-amber-400">{usuarios.kyc_pendentes}</strong>
            </span>
          </div>
        </Card>
      </div>

      {/* ALERTAS CRÍTICOS */}
      {alertas && alertas.length > 0 && (
        <div className="space-y-2.5">
          <div className="font-display text-xs font-extrabold text-rose-400 uppercase tracking-wider flex items-center gap-1.5">
            <ShieldAlert size={15} /> Alertas Críticos Operacionais
          </div>
          <div className="space-y-2">
            {alertas.map((alert) => (
              <div
                key={alert.id}
                className={`rounded-xl px-4 py-3 border flex items-center justify-between gap-3 ${
                  alert.severity === "critical"
                    ? "bg-rose-500/10 border-rose-500/30 text-rose-300"
                    : "bg-amber-500/10 border-amber-500/30 text-amber-300"
                }`}
              >
                <div className="flex items-center gap-2.5 text-xs font-semibold">
                  <AlertTriangle size={16} />
                  <span>{alert.message}</span>
                </div>
                <Pill
                  bg={
                    alert.severity === "critical"
                      ? "rgba(232,64,64,0.18)"
                      : "rgba(245,166,35,0.18)"
                  }
                  color={alert.severity === "critical" ? "#F87171" : "#FBBF24"}
                  size="sm"
                >
                  {alert.count} ocorrências
                </Pill>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* BLOCO 1: SAÚDE DA PLATAFORMA */}
      <div className="space-y-3">
        <h2 className="font-display text-sm font-extrabold text-zinc-400 uppercase tracking-wider m-0 flex items-center gap-2">
          <Activity size={15} className="text-[#00E676]" /> Saúde da Plataforma
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
          {[
            { label: "Sistema Online", ok: saude.sistema_online, sub: "Operação normal" },
            { label: "Edge Functions", ok: saude.edge_functions, sub: "Serverless ativas" },
            { label: "Realtime", ok: saude.realtime, sub: "WebSockets online" },
            { label: "Banco", ok: saude.banco_acessivel, sub: "PostgreSQL Supabase" },
          ].map((item) => (
            <Card key={item.label} className="p-3.5 border border-zinc-800 bg-[#121215]">
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-bold text-zinc-300">{item.label}</span>
                {item.ok ? (
                  <CheckCircle2 size={16} className="text-[#00E676]" />
                ) : (
                  <XCircle size={16} className="text-rose-400" />
                )}
              </div>
              <p className={`text-[11px] mt-1 m-0 ${item.ok ? "text-[#00E676]" : "text-rose-400"}`}>
                {item.sub}
              </p>
            </Card>
          ))}

          <Card className="p-3.5 border border-zinc-800 bg-[#121215]">
            <span className="text-[10px] font-bold uppercase text-zinc-500">Fila Notificações</span>
            <div className="font-display text-lg font-extrabold text-white mt-0.5">
              {saude.fila_notificacoes}
            </div>
          </Card>

          <Card className="p-3.5 border border-zinc-800 bg-[#121215]">
            <span className="text-[10px] font-bold uppercase text-zinc-500">Fila Pagamentos</span>
            <div className="font-display text-lg font-extrabold text-white mt-0.5">
              {saude.fila_pagamentos}
            </div>
          </Card>

          <Card className="p-3.5 border border-zinc-800 bg-[#121215]">
            <span className="text-[10px] font-bold uppercase text-zinc-500 inline-flex items-center">
              Resposta Média
              <HelpTooltip concept="admin.dashboard.tempo_resposta" />
            </span>
            <div className="font-display text-lg font-extrabold text-[#00E676] mt-0.5">
              {saude.tempo_medio_resposta_ms} ms
            </div>
          </Card>
        </div>
      </div>

      {/* BLOCO 2: KPIS DO DIA (TAXA DINÂMICA REAL — ZERO 4% HARDCODED) */}
      <div className="space-y-3">
        <h2 className="font-display text-sm font-extrabold text-zinc-400 uppercase tracking-wider m-0">
          KPIs do Dia
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: "GMV do Dia", val: formatBR(kpis_dia.gmv), color: "#38BDF8" },
            {
              label: `Receita UBT (${feePctLabel})`,
              val: formatBR(kpis_dia.receita_ubt),
              color: "#00E676",
            },
            { label: "Pedidos do Dia", val: kpis_dia.pedidos, color: "#FFFFFF" },
            { label: "Pagamentos Aprovados", val: kpis_dia.pagamentos_aprovados, color: "#00E676" },
            { label: "Recusados", val: kpis_dia.pagamentos_recusados, color: "#F87171" },
            { label: "Repasses Realizados", val: kpis_dia.payouts_realizados, color: "#C084FC" },
            { label: "Estornos", val: kpis_dia.reembolsos, color: "#FBBF24" },
            { label: "Cancelamentos", val: kpis_dia.cancelamentos, color: "#A1A1AA" },
          ].map((k) => (
            <Card key={k.label} className="p-4 border border-zinc-800 bg-[#121215]">
              <div className="text-[11px] font-bold uppercase text-zinc-500 inline-flex items-center">
                {k.label}
                {k.label === "GMV do Dia" && <HelpTooltip concept="admin.dashboard.gmv" />}
                {k.label.startsWith("Receita UBT") && (
                  <HelpTooltip concept="admin.dashboard.receita_ubt" />
                )}
                {k.label === "Pedidos do Dia" && <HelpTooltip concept="admin.dashboard.pedidos" />}
              </div>
              <div className="font-display text-xl font-extrabold mt-1" style={{ color: k.color }}>
                {k.val}
              </div>
            </Card>
          ))}
        </div>
      </div>

      {/* BLOCO 3: OPERAÇÃO POR VERTICAL (TODAS AS 8 VERTICAIS ATIVAS) */}
      <div className="space-y-3" data-testid="dashboard-8-verticals-grid">
        <h2 className="font-display text-sm font-extrabold text-zinc-400 uppercase tracking-wider m-0">
          Operação Hoje — 8 Verticais Ativas
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {/* 1. Mototáxi */}
          <Card
            data-testid="dashboard-vertical-mototaxi"
            onClick={() => navigate("/admin/mototaxistas/dashboard")}
            className="p-4 border border-zinc-800 bg-[#121215] hover:border-zinc-700 cursor-pointer transition-colors"
          >
            <div className="flex items-center gap-2 mb-3">
              <Bike size={18} className="text-sky-400" />
              <span className="font-display text-sm font-extrabold text-white">Mototáxi</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-xs text-zinc-400">
              <div>
                Solicitadas: <strong className="text-white">{operacao.mototaxi.requested}</strong>
              </div>
              <div>
                Concluídas: <strong className="text-[#00E676]">{operacao.mototaxi.completed}</strong>
              </div>
              <div>
                Médio: <strong className="text-white">{operacao.mototaxi.avg_duration_min}m</strong>
              </div>
              <div>
                Canceladas: <strong className="text-rose-400">{operacao.mototaxi.cancelled}</strong>
              </div>
            </div>
          </Card>

          {/* 2. Carros */}
          <Card
            data-testid="dashboard-vertical-carros"
            onClick={() => navigate("/admin/carros")}
            className="p-4 border border-zinc-800 bg-[#121215] hover:border-zinc-700 cursor-pointer transition-colors"
          >
            <div className="flex items-center gap-2 mb-3">
              <Car size={18} className="text-cyan-400" />
              <span className="font-display text-sm font-extrabold text-white">Carros</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-xs text-zinc-400">
              <div>
                Solicitadas:{" "}
                <strong className="text-white">{operacao.carros?.requested ?? 0}</strong>
              </div>
              <div>
                Concluídas:{" "}
                <strong className="text-[#00E676]">{operacao.carros?.completed ?? 0}</strong>
              </div>
              <div>
                Médio:{" "}
                <strong className="text-white">{operacao.carros?.avg_duration_min ?? 0}m</strong>
              </div>
              <div>
                Canceladas:{" "}
                <strong className="text-rose-400">{operacao.carros?.cancelled ?? 0}</strong>
              </div>
            </div>
          </Card>

          {/* 3. Pizzas */}
          <Card
            data-testid="dashboard-vertical-pizzas"
            onClick={() => navigate("/admin/pizzas/dashboard")}
            className="p-4 border border-zinc-800 bg-[#121215] hover:border-zinc-700 cursor-pointer transition-colors"
          >
            <div className="flex items-center gap-2 mb-3">
              <Pizza size={18} className="text-amber-400" />
              <span className="font-display text-sm font-extrabold text-white">Pizzas</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-xs text-zinc-400">
              <div>
                Hoje: <strong className="text-white">{operacao.pizzas?.hoje ?? 0}</strong>
              </div>
              <div>
                Ativos: <strong className="text-amber-400">{operacao.pizzas?.ativos ?? 0}</strong>
              </div>
              <div className="col-span-2">
                Pizzarias online:{" "}
                <strong className="text-[#00E676]">{operacao.pizzas?.lojasOnline ?? 0}</strong>
              </div>
            </div>
          </Card>

          {/* 4. Adegas */}
          <Card
            data-testid="dashboard-vertical-adegas"
            onClick={() => navigate("/admin/adegas/dashboard")}
            className="p-4 border border-zinc-800 bg-[#121215] hover:border-zinc-700 cursor-pointer transition-colors"
          >
            <div className="flex items-center gap-2 mb-3">
              <Wine size={18} className="text-purple-400" />
              <span className="font-display text-sm font-extrabold text-white">Adegas</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-xs text-zinc-400">
              <div>
                Hoje: <strong className="text-white">{operacao.adegas?.hoje ?? 0}</strong>
              </div>
              <div>
                Ativos: <strong className="text-amber-400">{operacao.adegas?.ativos ?? 0}</strong>
              </div>
              <div className="col-span-2">
                Adegas online:{" "}
                <strong className="text-[#00E676]">{operacao.adegas?.lojasOnline ?? 0}</strong>
              </div>
            </div>
          </Card>

          {/* 5. Diaristas */}
          <Card
            data-testid="dashboard-vertical-diaristas"
            onClick={() => navigate("/admin/diaristas/dashboard")}
            className="p-4 border border-zinc-800 bg-[#121215] hover:border-zinc-700 cursor-pointer transition-colors"
          >
            <div className="flex items-center gap-2 mb-3">
              <Sparkles size={18} className="text-fuchsia-400" />
              <span className="font-display text-sm font-extrabold text-white">Diaristas</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-xs text-zinc-400">
              <div>
                Total: <strong className="text-white">{operacao.diaristas.agendamentos}</strong>
              </div>
              <div>
                Concluídos:{" "}
                <strong className="text-[#00E676]">{operacao.diaristas.concluidos}</strong>
              </div>
              <div>
                Pendentes: <strong className="text-amber-400">{operacao.diaristas.pendentes}</strong>
              </div>
              <div>
                Online: <strong className="text-[#00E676]">{operacao.diaristas.online ?? 0}</strong>
              </div>
            </div>
          </Card>

          {/* 6. Ambulantes (rota corrigida para /admin/ambulantes/dashboard) */}
          <Card
            data-testid="dashboard-vertical-ambulantes"
            onClick={() => navigate("/admin/ambulantes/dashboard")}
            className="p-4 border border-zinc-800 bg-[#121215] hover:border-zinc-700 cursor-pointer transition-colors"
          >
            <div className="flex items-center gap-2 mb-3">
              <ShoppingBag size={18} className="text-orange-400" />
              <span className="font-display text-sm font-extrabold text-white">Ambulantes</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-xs text-zinc-400">
              <div>
                Pedidos: <strong className="text-white">{operacao.ambulantes.pedidos}</strong>
              </div>
              <div>
                Entregues:{" "}
                <strong className="text-[#00E676]">{operacao.ambulantes.entregues}</strong>
              </div>
              <div>
                Pendentes:{" "}
                <strong className="text-amber-400">{operacao.ambulantes.pendentes}</strong>
              </div>
              <div>
                Online: <strong className="text-[#00E676]">{operacao.ambulantes.online ?? 0}</strong>
              </div>
            </div>
          </Card>

          {/* 7. Côco & Cia */}
          <Card
            data-testid="dashboard-vertical-coco"
            onClick={() => navigate("/admin/coco")}
            className="p-4 border border-zinc-800 bg-[#121215] hover:border-zinc-700 cursor-pointer transition-colors"
          >
            <div className="flex items-center gap-2 mb-3">
              <Building2 size={18} className="text-[#00E676]" />
              <span className="font-display text-sm font-extrabold text-white">Côco &amp; Cia</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-xs text-zinc-400">
              <div>
                Pontos: <strong className="text-white">{operacao.coco.solicitacoes}</strong>
              </div>
              <div>
                Coletas:{" "}
                <strong className="text-[#00E676]">{operacao.coco.coletas_concluidas}</strong>
              </div>
              <div className="col-span-2">
                Veículos ativos:{" "}
                <strong className="text-white">{operacao.coco.veiculos_ativos}</strong>
              </div>
            </div>
          </Card>

          {/* 8. Arte & Cultura */}
          <Card
            data-testid="dashboard-vertical-arte"
            onClick={() => navigate("/admin/arte-cultura/dashboard")}
            className="p-4 border border-zinc-800 bg-[#121215] hover:border-zinc-700 cursor-pointer transition-colors"
          >
            <div className="flex items-center gap-2 mb-3">
              <Palette size={18} className="text-pink-400" />
              <span className="font-display text-sm font-extrabold text-white">
                Arte &amp; Cultura
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-xs text-zinc-400">
              <div>
                Organizações:{" "}
                <strong className="text-white">{operacao.arteCultura?.organizacoes ?? 0}</strong>
              </div>
              <div>
                Eventos ativos:{" "}
                <strong className="text-[#00E676]">
                  {operacao.arteCultura?.eventosAtivos ?? 0}
                </strong>
              </div>
              <div className="col-span-2 text-[11px] text-zinc-500">
                Agenda social gratuita (0% taxa)
              </div>
            </div>
          </Card>
        </div>
      </div>

      {/* BLOCO 4 & 5: CONTAS (COMPRAR / VENDER) E FINANCEIRO */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="p-5 border border-zinc-800 bg-[#121215]">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-sm font-extrabold text-zinc-300 uppercase tracking-wider m-0">
              Contas &amp; KYC
            </h2>
            <GhostButton
              onClick={() => navigate("/admin/clientes")}
              style={{ padding: "4px 10px", fontSize: 12 }}
            >
              Gerenciar →
            </GhostButton>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <div className="rounded-xl bg-[#09090B] border border-zinc-800/80 p-3">
              <span className="text-[11px] text-zinc-500">Novos (7d)</span>
              <div className="text-lg font-extrabold text-white">{usuarios.novos_usuarios}</div>
            </div>
            <div className="rounded-xl bg-[#09090B] border border-zinc-800/80 p-3">
              <span className="text-[11px] text-zinc-500">Vender (Parceiros)</span>
              <div className="text-lg font-extrabold text-[#00E676]">{usuarios.prestadores}</div>
            </div>
            <div className="rounded-xl bg-[#09090B] border border-zinc-800/80 p-3">
              <span className="text-[11px] text-zinc-500">Comprar (Clientes)</span>
              <div className="text-lg font-extrabold text-sky-400">{usuarios.tomadores}</div>
            </div>
            <div className="rounded-xl bg-[#09090B] border border-zinc-800/80 p-3">
              <span className="text-[11px] text-zinc-500">KYC Pendentes</span>
              <div className="text-lg font-extrabold text-amber-400">{usuarios.kyc_pendentes}</div>
            </div>
            <div className="rounded-xl bg-[#09090B] border border-zinc-800/80 p-3">
              <span className="text-[11px] text-zinc-500">KYC Aprovados Hoje</span>
              <div className="text-lg font-extrabold text-[#00E676]">
                {usuarios.kyc_aprovados_hoje}
              </div>
            </div>
            <div className="rounded-xl bg-[#09090B] border border-zinc-800/80 p-3">
              <span className="text-[11px] text-zinc-500">Bloqueados</span>
              <div className="text-lg font-extrabold text-rose-400">
                {usuarios.usuarios_bloqueados}
              </div>
            </div>
          </div>
        </Card>

        <Card className="p-5 border border-zinc-800 bg-[#121215]">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-sm font-extrabold text-zinc-300 uppercase tracking-wider m-0">
              Financeiro Consolidado
            </h2>
            <GhostButton
              onClick={() => navigate("/admin/financeiro")}
              style={{ padding: "4px 10px", fontSize: 12 }}
            >
              Demonstrativo →
            </GhostButton>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <div className="rounded-xl bg-[#09090B] border border-zinc-800/80 p-3">
              <span className="text-[11px] text-zinc-500">GMV Total</span>
              <div className="text-base font-extrabold text-sky-400">
                {formatBR(financeiro.gmv_total)}
              </div>
            </div>
            <div className="rounded-xl bg-[#09090B] border border-zinc-800/80 p-3">
              <span className="text-[11px] text-zinc-500">Ticket Médio</span>
              <div className="text-base font-extrabold text-[#00E676]">
                {formatBR(financeiro.ticket_medio)}
              </div>
            </div>
            <div className="rounded-xl bg-[#09090B] border border-zinc-800/80 p-3">
              <span className="text-[11px] text-zinc-500">Split Retido ({feePctLabel})</span>
              <div className="text-base font-extrabold text-amber-400">
                {formatBR(financeiro.split_total)}
              </div>
            </div>
            <div className="rounded-xl bg-[#09090B] border border-zinc-800/80 p-3">
              <span className="text-[11px] text-zinc-500">Saldo em Fechamento</span>
              <div className="text-base font-extrabold text-purple-400">
                {formatBR(financeiro.saldo_aguardando_payout)}
              </div>
            </div>
            <div className="rounded-xl bg-[#09090B] border border-zinc-800/80 p-3">
              <span className="text-[11px] text-zinc-500">Chargebacks</span>
              <div className="text-base font-extrabold text-rose-400">
                {financeiro.chargebacks}
              </div>
            </div>
            <div className="rounded-xl bg-[#09090B] border border-zinc-800/80 p-3">
              <span className="text-[11px] text-zinc-500">Mediações Abertas</span>
              <div className="text-base font-extrabold text-rose-400">{financeiro.disputas}</div>
            </div>
          </div>
        </Card>
      </div>

      {/* TENDÊNCIAS (ÚLTIMOS 7 DIAS) */}
      {tendencias.length > 0 && (
        <div className="space-y-3">
          <h2 className="font-display text-sm font-extrabold text-zinc-400 uppercase tracking-wider m-0">
            Tendências dos Últimos 7 Dias
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
            {tendencias.map((t, idx) => (
              <Card
                key={idx}
                className="p-3.5 border border-zinc-800 bg-[#121215] text-center space-y-1"
              >
                <span className="font-display text-xs font-extrabold text-[#00E676] block">
                  {t.day}
                </span>
                <div className="text-[11px] text-zinc-400 space-y-0.5">
                  <div>
                    GMV: <strong className="text-white">{formatBR(t.gmv).split(",")[0]}</strong>
                  </div>
                  <div>
                    Novos: <strong className="text-white">{t.cadastros}</strong>
                  </div>
                  <div>
                    Pedidos: <strong className="text-white">{t.pedidos}</strong>
                  </div>
                  <div>
                    Conv: <strong className="text-[#00E676]">{t.conversao}%</strong>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
