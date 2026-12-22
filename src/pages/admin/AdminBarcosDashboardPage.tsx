import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Anchor,
  Award,
  Clock,
  Compass,
  Loader2,
  Package,
  RefreshCw,
  Shield,
  Ship,
  Waves,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAccessContext } from "@/hooks/useAccessContext";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useActivePlatformSplit } from "@/hooks/useActivePlatformSplit";
import { AdminVerticalActivationToggle } from "@/components/admin/AdminVerticalActivationToggle";
import { formatSplitPercentPtBr, roundCurrency2 } from "@/lib/splitPriceCalculator";
import {
  BARCO_TIPO_SERVICO_LABELS,
  BOAT_TYPES,
  formatBarcoBrl,
  getBoatTypeLabel,
  isBarcoPaymentConfirmed,
  type BarcoEmbarcacaoRow,
  type BarcoReservaRow,
  type BarcoRoteiroRow,
} from "@/lib/barcosCatalog";
import type { AccessContextData } from "@/lib/accessControl";

export type BarcoPeriodKey = "today" | "7d" | "30d" | "365d" | "all";

const PERIOD_OPTIONS: ReadonlyArray<{ key: BarcoPeriodKey; label: string }> = [
  { key: "today", label: "Hoje" },
  { key: "7d", label: "Últimos 7 dias" },
  { key: "30d", label: "Último mês" },
  { key: "365d", label: "Último ano" },
  { key: "all", label: "Todo o período" },
];

const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

function getPeriodStartIso(period: BarcoPeriodKey): string | null {
  if (period === "all") return null;
  const now = new Date();
  if (period === "today") {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    return d.toISOString();
  }
  const days = period === "7d" ? 7 : period === "30d" ? 30 : 365;
  return new Date(now.getTime() - days * 86_400_000).toISOString();
}

export interface AdminBarcosDashboardPageProps {
  accessContextOverride?: AccessContextData | null;
}

export default function AdminBarcosDashboardPage({
  accessContextOverride,
}: AdminBarcosDashboardPageProps = {}) {
  const accessHook = useAccessContext();
  const currentUser = useCurrentUser();
  const split = useActivePlatformSplit();

  const effectiveCtx =
    accessContextOverride !== undefined ? accessContextOverride : accessHook.context;

  // BLINDAGEM RBAC FAIL-CLOSED: fatia financeira da UBT visível EXCLUSIVAMENTE para super_admin
  const isStrictSuperAdmin = useMemo(() => {
    if (effectiveCtx) {
      return String(effectiveCtx.global_role || "").toLowerCase() === "super_admin";
    }
    return String(currentUser?.role || "").toLowerCase() === "super_admin";
  }, [effectiveCtx, currentUser?.role]);

  const [period, setPeriod] = useState<BarcoPeriodKey>("30d");
  const [boats, setBoats] = useState<BarcoEmbarcacaoRow[]>([]);
  const [routes, setRoutes] = useState<BarcoRoteiroRow[]>([]);
  const [bookings, setBookings] = useState<BarcoReservaRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [boatsRes, routesRes, bookingsRes] = await Promise.all([
        supabase.from("barco_embarcacoes").select("*"),
        supabase.from("barco_roteiros").select("id, titulo, embarcacao_id, ativo"),
        supabase
          .from("barco_reservas")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(1000),
      ]);
      if (boatsRes.error) throw boatsRes.error;
      setBoats(Array.isArray(boatsRes.data) ? (boatsRes.data as unknown as BarcoEmbarcacaoRow[]) : []);
      setRoutes(Array.isArray(routesRes.data) ? (routesRes.data as unknown as BarcoRoteiroRow[]) : []);
      setBookings(
        Array.isArray(bookingsRes.data) ? (bookingsRes.data as unknown as BarcoReservaRow[]) : [],
      );
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao carregar dashboard de Barcos.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const analytics = useMemo(() => {
    const startIso = getPeriodStartIso(period);
    const filteredBookings = startIso
      ? bookings.filter((b) => String(b.created_at) >= startIso)
      : bookings;

    const validBookings = filteredBookings.filter(
      (b) => b.status !== "cancelled" && isBarcoPaymentConfirmed(b.payment_status),
    );

    const gmv = roundCurrency2(validBookings.reduce((acc, b) => acc + Number(b.valor_bruto || 0), 0));
    const totalReservations = validBookings.length;
    const ticketMedio = totalReservations > 0 ? roundCurrency2(gmv / totalReservations) : 0;

    let totalUbtFee = 0;
    let totalCaptainPayout = 0;
    for (const b of validBookings) {
      const gross = Number(b.valor_bruto || 0);
      const fee =
        b.taxa_ubt_valor !== null && b.taxa_ubt_valor !== undefined
          ? Number(b.taxa_ubt_valor)
          : roundCurrency2(gross * (split.ubtTotalFeePercent / 100));
      const net =
        b.valor_liquido_prestador !== null && b.valor_liquido_prestador !== undefined
          ? Number(b.valor_liquido_prestador)
          : roundCurrency2(gross - fee);
      totalUbtFee += fee;
      totalCaptainPayout += net;
    }
    totalUbtFee = roundCurrency2(totalUbtFee);
    totalCaptainPayout = roundCurrency2(totalCaptainPayout);

    const ubtNetProfit = roundCurrency2(
      totalUbtFee *
        (split.ubtTotalFeePercent > 0
          ? split.ubtProfitPercent / split.ubtTotalFeePercent
          : 0.85),
    );

    const approvedBoats = boats.filter((b) => b.kyc_status === "approved").length;
    const onlineBoats = boats.filter((b) => b.kyc_status === "approved" && b.is_online).length;
    const pendingKyc = boats.filter((b) => b.kyc_status === "pending").length;

    // Breakdown por Modalidade
    const byModality = {
      passeio: { count: 0, revenue: 0 },
      taxi_boat: { count: 0, revenue: 0 },
      encomenda: { count: 0, revenue: 0 },
    };
    for (const b of validBookings) {
      const bucket = byModality[b.tipo_servico];
      if (bucket) {
        bucket.count += 1;
        bucket.revenue = roundCurrency2(bucket.revenue + Number(b.valor_bruto || 0));
      }
    }

    // Breakdown por Tipo de Embarcação
    const boatById = new Map(boats.map((b) => [b.id, b]));
    const byBoatType = new Map<string, { tipo: string; boatsCount: number; bookingsCount: number; revenue: number }>();
    for (const bt of BOAT_TYPES) {
      byBoatType.set(bt.key, { tipo: bt.key, boatsCount: 0, bookingsCount: 0, revenue: 0 });
    }
    for (const b of boats) {
      const entry = byBoatType.get(b.tipo_embarcacao) || {
        tipo: b.tipo_embarcacao,
        boatsCount: 0,
        bookingsCount: 0,
        revenue: 0,
      };
      entry.boatsCount += 1;
      byBoatType.set(b.tipo_embarcacao, entry);
    }
    for (const r of validBookings) {
      const boat = r.embarcacao_id ? boatById.get(r.embarcacao_id) : undefined;
      const key = boat?.tipo_embarcacao || "outro";
      const entry = byBoatType.get(key) || {
        tipo: key,
        boatsCount: 0,
        bookingsCount: 0,
        revenue: 0,
      };
      entry.bookingsCount += 1;
      entry.revenue = roundCurrency2(entry.revenue + Number(r.valor_bruto || 0));
      byBoatType.set(key, entry);
    }
    const boatTypeBreakdown = Array.from(byBoatType.values())
      .filter((v) => v.boatsCount > 0 || v.bookingsCount > 0)
      .sort((a, b) => b.revenue - a.revenue || b.boatsCount - a.boatsCount);

    // Top Roteiros Campeões
    const routeById = new Map(routes.map((r) => [r.id, r]));
    const routeStats = new Map<string, { id: string; titulo: string; count: number; pax: number; revenue: number }>();
    for (const r of validBookings) {
      if (r.tipo_servico !== "passeio") continue;
      const key = r.roteiro_id || r.destino_local || "Passeio Avulso";
      const meta = r.roteiro_id ? routeById.get(r.roteiro_id) : undefined;
      const cur = routeStats.get(key) || {
        id: key,
        titulo: meta?.titulo || r.destino_local || "Passeio",
        count: 0,
        pax: 0,
        revenue: 0,
      };
      cur.count += 1;
      cur.pax += Number(r.qtd_passageiros || 1);
      cur.revenue = roundCurrency2(cur.revenue + Number(r.valor_bruto || 0));
      routeStats.set(key, cur);
    }
    const topRoutes = Array.from(routeStats.values())
      .sort((a, b) => b.revenue - a.revenue || b.pax - a.pax)
      .slice(0, 8);

    // Dias e horários mais procurados
    const dayCounts = WEEKDAYS.map((label, idx) => ({ idx, label, count: 0, revenue: 0 }));
    const hourCounts = new Map<string, { horario: string; count: number; revenue: number }>();
    for (const r of validBookings) {
      const dt = new Date(`${r.data_agendada}T12:00:00`);
      const wd = Number.isNaN(dt.getTime()) ? 0 : dt.getDay();
      if (dayCounts[wd]) {
        dayCounts[wd].count += 1;
        dayCounts[wd].revenue = roundCurrency2(dayCounts[wd].revenue + Number(r.valor_bruto || 0));
      }
      const hr = r.horario_agendado || "Livre";
      const cur = hourCounts.get(hr) || { horario: hr, count: 0, revenue: 0 };
      cur.count += 1;
      cur.revenue = roundCurrency2(cur.revenue + Number(r.valor_bruto || 0));
      hourCounts.set(hr, cur);
    }

    return {
      gmv,
      totalReservations,
      ticketMedio,
      approvedBoats,
      onlineBoats,
      pendingKyc,
      totalCaptainPayout,
      totalUbtFee,
      ubtNetProfit,
      byModality,
      boatTypeBreakdown,
      topRoutes,
      bestDays: [...dayCounts].sort((a, b) => b.revenue - a.revenue || b.count - a.count),
      bestHours: Array.from(hourCounts.values())
        .sort((a, b) => b.count - a.count || b.revenue - a.revenue)
        .slice(0, 6),
    };
  }, [boats, routes, bookings, period, split]);

  return (
    <div
      data-testid="admin-barcos-dashboard-page"
      className="min-h-full bg-[#09090B] text-white font-sans p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto"
    >
      {/* Toggle ON/OFF (Em breve) da Categoria Barcos no App */}
      <AdminVerticalActivationToggle verticalKey="barcos" verticalLabel="Barcos" />

      {/* Header + Filtro de período */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#09090B] border border-[#00E676]/35 flex items-center justify-center text-[#00E676] shrink-0">
              <Anchor size={24} />
            </div>
            <div>
              <h1 className="font-sans text-xl font-bold text-white m-0">
                Barcos — Dashboard Náutico &amp; Financeiro
              </h1>
              <p className="text-xs text-zinc-400 mt-1 m-0">
                Passeios, Táxi Boat e Encomendas Marítimas em Ubatuba (operação direta do comandante).
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#09090B] hover:bg-zinc-900 border border-zinc-800 text-xs font-bold text-zinc-200 cursor-pointer self-start md:self-auto"
          >
            <RefreshCw
              size={14}
              className={loading ? "animate-spin text-[#00E676]" : "text-[#00E676]"}
            />
            <span>Atualizar</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {PERIOD_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              data-testid={`admin-barcos-period-${opt.key}`}
              onClick={() => setPeriod(opt.key)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold border cursor-pointer transition ${
                period === opt.key
                  ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                  : "bg-[#09090B] text-zinc-300 border-zinc-800 hover:border-zinc-600"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl px-4 py-3 bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-12 flex items-center justify-center gap-2 text-xs text-zinc-400">
          <Loader2 size={16} className="animate-spin text-[#00E676]" />
          <span>Carregando indicadores náuticos...</span>
        </div>
      ) : (
        <>
          {/* KPIs Operacionais & Comandantes */}
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4">
              <span className="text-[10px] font-bold uppercase text-zinc-400 block">GMV Total</span>
              <p
                data-testid="admin-barcos-kpi-gmv"
                className="font-mono text-lg font-black text-white m-0 mt-1"
              >
                {formatBarcoBrl(analytics.gmv)}
              </p>
            </div>
            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4">
              <span className="text-[10px] font-bold uppercase text-zinc-400 block">
                Reservas / Serviços
              </span>
              <p
                data-testid="admin-barcos-kpi-count"
                className="font-mono text-lg font-black text-[#00E676] m-0 mt-1"
              >
                {analytics.totalReservations}
              </p>
            </div>
            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4">
              <span className="text-[10px] font-bold uppercase text-zinc-400 block">
                Ticket Médio
              </span>
              <p className="font-mono text-lg font-black text-white m-0 mt-1">
                {formatBarcoBrl(analytics.ticketMedio)}
              </p>
            </div>
            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4">
              <span className="text-[10px] font-bold uppercase text-zinc-400 block">
                Aprovadas / Online
              </span>
              <p
                data-testid="admin-barcos-kpi-boats"
                className="font-mono text-lg font-black text-sky-300 m-0 mt-1"
              >
                {analytics.approvedBoats} / {analytics.onlineBoats}
              </p>
            </div>
            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4">
              <span className="text-[10px] font-bold uppercase text-zinc-400 block">
                KYC Pendentes
              </span>
              <p
                data-testid="admin-barcos-kpi-kyc-pending"
                className="font-mono text-lg font-black text-amber-300 m-0 mt-1"
              >
                {analytics.pendingKyc}
              </p>
            </div>
            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4">
              <span className="text-[10px] font-bold uppercase text-zinc-400 block">
                Repasse Comandantes
              </span>
              <p className="font-mono text-lg font-black text-emerald-300 m-0 mt-1">
                {formatBarcoBrl(analytics.totalCaptainPayout)}
              </p>
            </div>
          </div>

          {/* BLINDAGEM RBAC STRICT SUPER_ADMIN ONLY */}
          {isStrictSuperAdmin && (
            <section
              data-testid="admin-barcos-ubt-finance-section"
              className="rounded-2xl bg-gradient-to-br from-[#00E676]/10 via-[#121215] to-[#121215] border border-[#00E676]/35 p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <Shield size={16} className="text-[#00E676]" />
                  <h2 className="font-sans text-sm font-extrabold text-white m-0">
                    Fatia Financeira UBT — Barcos (Exclusivo Super Admin)
                  </h2>
                </div>
                <span className="text-[11px] font-mono text-emerald-300">
                  Split vigente: {formatSplitPercentPtBr(split.ubtTotalFeePercent)} UBT ·{" "}
                  {formatSplitPercentPtBr(split.partnerPercent)} Comandante
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5">
                  <span className="text-[10px] font-bold uppercase text-zinc-400 block">
                    Taxa UBT Total / Base NFS-e
                  </span>
                  <p
                    data-testid="admin-barcos-ubt-fee-total"
                    className="font-mono text-lg font-black text-[#00E676] m-0 mt-1"
                  >
                    {formatBarcoBrl(analytics.totalUbtFee)}
                  </p>
                </div>
                <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5">
                  <span className="text-[10px] font-bold uppercase text-zinc-400 block">
                    UBT Líquido ({formatSplitPercentPtBr(split.ubtProfitPercent)})
                  </span>
                  <p className="font-mono text-lg font-black text-white m-0 mt-1">
                    {formatBarcoBrl(analytics.ubtNetProfit)}
                  </p>
                </div>
                <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 text-[11px] text-zinc-300 space-y-1">
                  <span className="text-[10px] font-bold uppercase text-zinc-400 block">
                    Composição do Split Vigente
                  </span>
                  <div>
                    Prêmios:{" "}
                    <strong className="font-mono text-white">
                      {formatSplitPercentPtBr(
                        split.premioTrabalhadorPercent + split.premioConsumidorPercent,
                      )}
                    </strong>
                  </div>
                  <div>
                    Padrinhos:{" "}
                    <strong className="font-mono text-white">
                      {formatSplitPercentPtBr(
                        split.godparentTomadorPercent + split.godparentPrestadorPercent,
                      )}
                    </strong>
                  </div>
                  <div>
                    Associação:{" "}
                    <strong className="font-mono text-white">
                      {formatSplitPercentPtBr(split.associacaoPercent)}
                    </strong>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Breakdown por Modalidade & Tipo de Embarcação */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section
              data-testid="admin-barcos-modality-breakdown"
              className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-3"
            >
              <div className="flex items-center gap-2">
                <Waves size={16} className="text-sky-300" />
                <h2 className="font-sans text-sm font-extrabold text-white m-0">
                  Breakdown por Modalidade
                </h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {(["passeio", "taxi_boat", "encomenda"] as const).map((mod) => {
                  const data = analytics.byModality[mod];
                  return (
                    <div
                      key={mod}
                      className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-1"
                    >
                      <span className="text-[10px] font-bold uppercase text-zinc-400 flex items-center gap-1">
                        {mod === "passeio" ? (
                          <Compass size={11} className="text-[#00E676]" />
                        ) : mod === "taxi_boat" ? (
                          <Ship size={11} className="text-sky-300" />
                        ) : (
                          <Package size={11} className="text-amber-300" />
                        )}
                        {BARCO_TIPO_SERVICO_LABELS[mod]}
                      </span>
                      <p className="font-mono text-base font-black text-white m-0">
                        {formatBarcoBrl(data.revenue)}
                      </p>
                      <p className="text-[11px] font-mono text-zinc-400 m-0">
                        {data.count} serviço(s)
                      </p>
                    </div>
                  );
                })}
              </div>
            </section>

            <section
              data-testid="admin-barcos-type-breakdown"
              className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-3"
            >
              <div className="flex items-center gap-2">
                <Ship size={16} className="text-[#00E676]" />
                <h2 className="font-sans text-sm font-extrabold text-white m-0">
                  Por Tipo de Embarcação
                </h2>
              </div>
              <div className="space-y-1.5">
                {analytics.boatTypeBreakdown.length === 0 ? (
                  <p className="text-xs text-zinc-500 m-0 py-3">
                    Nenhuma embarcação cadastrada ainda.
                  </p>
                ) : (
                  analytics.boatTypeBreakdown.map((item) => (
                    <div
                      key={item.tipo}
                      className="rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2 flex items-center justify-between text-xs"
                    >
                      <span className="font-bold text-white">
                        {getBoatTypeLabel(item.tipo)}{" "}
                        <span className="text-zinc-500 font-normal">
                          ({item.boatsCount} emb.)
                        </span>
                      </span>
                      <span className="font-mono text-zinc-300">
                        <strong className="text-[#00E676]">{formatBarcoBrl(item.revenue)}</strong> ·{" "}
                        {item.bookingsCount} res.
                      </span>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>

          {/* Top Roteiros & Dias/Horários mais procurados */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section
              data-testid="admin-barcos-top-routes"
              className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-3"
            >
              <div className="flex items-center gap-2">
                <Award size={16} className="text-[#00E676]" />
                <h2 className="font-sans text-sm font-extrabold text-white m-0">
                  Roteiros / Passeios Campeões
                </h2>
              </div>
              {analytics.topRoutes.length === 0 ? (
                <p className="text-xs text-zinc-500 m-0 py-3">
                  Nenhum passeio pago registrado no período.
                </p>
              ) : (
                <div className="space-y-2">
                  {analytics.topRoutes.map((r, idx) => (
                    <div
                      key={r.id}
                      className="rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2 flex items-center justify-between text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-6 h-6 rounded-lg bg-[#00E676]/15 text-[#00E676] font-mono font-extrabold text-[11px] flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <span className="font-bold text-white truncate">{r.titulo}</span>
                      </div>
                      <span className="font-mono text-zinc-300 shrink-0">
                        <strong className="text-[#00E676]">{formatBarcoBrl(r.revenue)}</strong> ·{" "}
                        {r.pax} pax
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section
              data-testid="admin-barcos-peak-schedule"
              className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-3"
            >
              <div className="flex items-center gap-2">
                <Clock size={16} className="text-amber-300" />
                <h2 className="font-sans text-sm font-extrabold text-white m-0">
                  Dias &amp; Horários Mais Procurados
                </h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <p className="text-[10px] font-bold uppercase text-zinc-400 m-0">Por dia</p>
                  {analytics.bestDays.slice(0, 4).map((d) => (
                    <div
                      key={d.idx}
                      className="rounded-lg bg-[#09090B] border border-zinc-800 px-2.5 py-1.5 flex items-center justify-between text-xs"
                    >
                      <span className="font-semibold text-white">{d.label}</span>
                      <span className="font-mono text-[11px] text-[#00E676]">{d.count} res.</span>
                    </div>
                  ))}
                </div>
                <div className="space-y-1.5">
                  <p className="text-[10px] font-bold uppercase text-zinc-400 m-0">Por horário</p>
                  {analytics.bestHours.length === 0 ? (
                    <p className="text-xs text-zinc-500 m-0">Sem saídas no período.</p>
                  ) : (
                    analytics.bestHours.map((h) => (
                      <div
                        key={h.horario}
                        className="rounded-lg bg-[#09090B] border border-zinc-800 px-2.5 py-1.5 flex items-center justify-between text-xs"
                      >
                        <span className="font-mono font-bold text-white">{h.horario}</span>
                        <span className="font-mono text-[11px] text-amber-300">{h.count} res.</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
