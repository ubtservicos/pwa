import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Award,
  BarChart3,
  Clock,
  CreditCard,
  Flame,
  Loader2,
  Package,
  RefreshCw,
  Shield,
  Store,
  TrendingDown,
  TrendingUp,
  Truck,
  Wine,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAccessContext } from "@/hooks/useAccessContext";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useActivePlatformSplit } from "@/hooks/useActivePlatformSplit";
import { formatBrl } from "@/lib/adegasCatalog";
import { formatSplitPercentPtBr, roundCurrency2 } from "@/lib/splitPriceCalculator";
import { AdminVerticalActivationToggle } from "@/components/admin/AdminVerticalActivationToggle";
import type { AccessContextData } from "@/lib/accessControl";

export type AdegaDashboardPeriodKey = "today" | "7d" | "30d" | "365d" | "all";

const PERIOD_OPTIONS: ReadonlyArray<{ key: AdegaDashboardPeriodKey; label: string }> = [
  { key: "today", label: "Hoje" },
  { key: "7d", label: "Últimos 7 dias" },
  { key: "30d", label: "Último mês" },
  { key: "365d", label: "Último ano" },
  { key: "all", label: "Todo o período" },
];

const WEEKDAY_LABELS = [
  "Domingo",
  "Segunda",
  "Terça",
  "Quarta",
  "Quinta",
  "Sexta",
  "Sábado",
];

const HOUR_BUCKETS = [
  { key: "00-03", label: "00h–03h", start: 0, end: 3 },
  { key: "03-06", label: "03h–06h", start: 3, end: 6 },
  { key: "06-09", label: "06h–09h", start: 6, end: 9 },
  { key: "09-12", label: "09h–12h", start: 9, end: 12 },
  { key: "12-15", label: "12h–15h", start: 12, end: 15 },
  { key: "15-18", label: "15h–18h", start: 15, end: 18 },
  { key: "18-21", label: "18h–21h", start: 18, end: 21 },
  { key: "21-00", label: "21h–00h", start: 21, end: 24 },
];

interface RawOrderRow {
  id: string;
  subtotal: number;
  taxa_entrega: number;
  total: number;
  status: string;
  payment_status: string;
  payment_method: string | null;
  modalidade: string | null;
  taxa_ubt_pct_aplicada?: number | null;
  taxa_ubt_valor?: number | null;
  created_at: string;
}

interface RawOrderItemRow {
  pedido_id: string;
  item_id: string | null;
  nome_snapshot: string;
  quantidade: number;
  preco_unitario: number;
  subtotal: number;
}

interface ActiveCatalogRef {
  id: string;
  nome: string;
  is_combo: boolean;
  em_promocao: boolean;
}

function getPeriodStartIso(period: AdegaDashboardPeriodKey): string | null {
  if (period === "all") return null;
  const now = new Date();
  if (period === "today") {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    return start.toISOString();
  }
  const days = period === "7d" ? 7 : period === "30d" ? 30 : 365;
  return new Date(now.getTime() - days * 86_400_000).toISOString();
}

function getSaoPauloDayAndHour(iso: string): { weekdayIdx: number; hour: number } {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return { weekdayIdx: 0, hour: 12 };
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Sao_Paulo",
      weekday: "short",
      hour: "2-digit",
      hour12: false,
    }).formatToParts(date);
    const wd = parts.find((p) => p.type === "weekday")?.value || "Sun";
    const hrStr = parts.find((p) => p.type === "hour")?.value || "12";
    const wdMap: Record<string, number> = {
      Sun: 0,
      Mon: 1,
      Tue: 2,
      Wed: 3,
      Thu: 4,
      Fri: 5,
      Sat: 6,
    };
    return {
      weekdayIdx: wdMap[wd] ?? 0,
      hour: Number.parseInt(hrStr, 10) % 24,
    };
  } catch {
    return { weekdayIdx: date.getDay(), hour: date.getHours() };
  }
}

export interface AdminAdegasDashboardPageProps {
  accessContextOverride?: AccessContextData | null;
}

export default function AdminAdegasDashboardPage({
  accessContextOverride,
}: AdminAdegasDashboardPageProps = {}) {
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

  const [period, setPeriod] = useState<AdegaDashboardPeriodKey>("30d");
  const [orders, setOrders] = useState<RawOrderRow[]>([]);
  const [orderItems, setOrderItems] = useState<RawOrderItemRow[]>([]);
  const [activeProducts, setActiveProducts] = useState<ActiveCatalogRef[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [ordersRes, itemsRes, catRes, cfgRes] = await Promise.all([
        supabase
          .from("adega_pedidos")
          .select(
            "id, subtotal, taxa_entrega, total, status, payment_status, payment_method, modalidade, taxa_ubt_pct_aplicada, taxa_ubt_valor, created_at",
          )
          .order("created_at", { ascending: false })
          .limit(1000),
        supabase
          .from("adega_pedido_itens")
          .select("pedido_id, item_id, nome_snapshot, quantidade, preco_unitario, subtotal")
          .limit(3000),
        supabase
          .from("adega_catalogo_itens")
          .select("id, nome, is_combo, ativo_padrao")
          .eq("ativo_padrao", true),
        supabase
          .from("prestador_adega_cardapio_config")
          .select("item_id, is_combo, em_promocao, ativo")
          .eq("ativo", true),
      ]);

      if (ordersRes.error) throw ordersRes.error;
      setOrders(Array.isArray(ordersRes.data) ? (ordersRes.data as RawOrderRow[]) : []);
      setOrderItems(Array.isArray(itemsRes.data) ? (itemsRes.data as RawOrderItemRow[]) : []);

      const promoByItem = new Set<string>();
      const comboByItem = new Set<string>();
      if (Array.isArray(cfgRes.data)) {
        for (const c of cfgRes.data as Array<{
          item_id?: string;
          is_combo?: boolean;
          em_promocao?: boolean;
        }>) {
          if (c.item_id && c.em_promocao) promoByItem.add(String(c.item_id));
          if (c.item_id && c.is_combo) comboByItem.add(String(c.item_id));
        }
      }

      const activeList: ActiveCatalogRef[] = Array.isArray(catRes.data)
        ? (catRes.data as any[]).map((cat) => ({
            id: String(cat.id),
            nome: String(cat.nome || "Produto"),
            is_combo: Boolean(cat.is_combo || comboByItem.has(String(cat.id))),
            em_promocao: promoByItem.has(String(cat.id)),
          }))
        : [];
      setActiveProducts(activeList);
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao carregar analytics de Adegas.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const analytics = useMemo(() => {
    const startIso = getPeriodStartIso(period);
    const periodOrders = startIso
      ? orders.filter((o) => String(o.created_at) >= startIso)
      : orders;

    const paidOrders = periodOrders.filter(
      (o) =>
        String(o.payment_status || "").toLowerCase() === "paid" &&
        String(o.status || "").toLowerCase() !== "cancelled",
    );
    const completedOrders = paidOrders.filter(
      (o) => String(o.status || "").toLowerCase() === "completed",
    );

    const gmv = roundCurrency2(paidOrders.reduce((acc, o) => acc + Number(o.total || 0), 0));
    const totalProductsSubtotal = roundCurrency2(
      paidOrders.reduce((acc, o) => acc + Number(o.subtotal || 0), 0),
    );
    const totalFreight = roundCurrency2(
      paidOrders.reduce((acc, o) => acc + Number(o.taxa_entrega || 0), 0),
    );
    const ticketMedio = paidOrders.length > 0 ? roundCurrency2(gmv / paidOrders.length) : 0;
    const conversionRate =
      periodOrders.length > 0
        ? Math.round((completedOrders.length / periodOrders.length) * 100)
        : 0;

    // Cálculo da fatia UBT (sobre subtotal de produtos; 0% sobre frete)
    let totalUbtFee = 0;
    for (const o of paidOrders) {
      if (o.taxa_ubt_valor !== null && o.taxa_ubt_valor !== undefined && Number(o.taxa_ubt_valor) > 0) {
        totalUbtFee += Number(o.taxa_ubt_valor);
      } else {
        const pct =
          o.taxa_ubt_pct_aplicada !== null &&
          o.taxa_ubt_pct_aplicada !== undefined &&
          Number(o.taxa_ubt_pct_aplicada) > 0
            ? Number(o.taxa_ubt_pct_aplicada)
            : split.ubtTotalFeePercent;
        totalUbtFee += Number(o.subtotal || 0) * (pct / 100);
      }
    }
    totalUbtFee = roundCurrency2(totalUbtFee);
    const partnerPayout = roundCurrency2(totalProductsSubtotal - totalUbtFee + totalFreight);
    const ubtNetProfit = roundCurrency2(
      totalUbtFee *
        (split.ubtTotalFeePercent > 0
          ? split.ubtProfitPercent / split.ubtTotalFeePercent
          : 0.85),
    );

    // Mix Pagamento e Modalidade
    const pixCount = paidOrders.filter((o) =>
      String(o.payment_method || "").toLowerCase().includes("pix"),
    ).length;
    const cardCount = paidOrders.length - pixCount;
    const deliveryCount = paidOrders.filter((o) => o.modalidade !== "retirada").length;
    const pickupCount = paidOrders.length - deliveryCount;

    // Agregação por Produto (Campeões & Piores Vendas) + Participação Combos/Promoções
    const paidOrderIdSet = new Set(paidOrders.map((o) => o.id));
    const activeById = new Map(activeProducts.map((p) => [p.id, p]));
    const salesByProduct = new Map<
      string,
      { id: string; nome: string; units: number; revenue: number; isCombo: boolean; isPromo: boolean }
    >();

    for (const prod of activeProducts) {
      salesByProduct.set(prod.id, {
        id: prod.id,
        nome: prod.nome,
        units: 0,
        revenue: 0,
        isCombo: prod.is_combo,
        isPromo: prod.em_promocao,
      });
    }

    let totalUnitsSold = 0;
    let comboUnits = 0;
    let promoUnits = 0;

    for (const oi of orderItems) {
      if (!paidOrderIdSet.has(oi.pedido_id)) continue;
      const qty = Math.max(1, Number(oi.quantidade || 1));
      const rev = Number(oi.subtotal || oi.preco_unitario * qty || 0);
      const key = oi.item_id || oi.nome_snapshot;
      const meta = oi.item_id ? activeById.get(oi.item_id) : undefined;
      const existing = salesByProduct.get(key) || {
        id: key,
        nome: oi.nome_snapshot || meta?.nome || "Produto",
        units: 0,
        revenue: 0,
        isCombo: Boolean(meta?.is_combo || /combo/i.test(oi.nome_snapshot || "")),
        isPromo: Boolean(meta?.em_promocao),
      };
      existing.units += qty;
      existing.revenue = roundCurrency2(existing.revenue + rev);
      salesByProduct.set(key, existing);

      totalUnitsSold += qty;
      if (existing.isCombo) comboUnits += qty;
      if (existing.isPromo) promoUnits += qty;
    }

    const allRanked = Array.from(salesByProduct.values());
    const topProducts = allRanked
      .filter((p) => p.units > 0)
      .sort((a, b) => b.units - a.units || b.revenue - a.revenue)
      .slice(0, 10);

    const worstProducts = [...allRanked]
      .sort((a, b) => a.units - b.units || a.revenue - b.revenue || a.nome.localeCompare(b.nome, "pt-BR"))
      .slice(0, 10);

    // Dias da semana e faixas horárias mais lucrativas (America/Sao_Paulo)
    const weekdayStats = WEEKDAY_LABELS.map((label, idx) => ({
      idx,
      label,
      orders: 0,
      revenue: 0,
    }));
    const hourStats = HOUR_BUCKETS.map((b) => ({
      ...b,
      orders: 0,
      revenue: 0,
    }));

    for (const o of paidOrders) {
      const { weekdayIdx, hour } = getSaoPauloDayAndHour(o.created_at);
      const val = Number(o.total || 0);
      if (weekdayStats[weekdayIdx]) {
        weekdayStats[weekdayIdx].orders += 1;
        weekdayStats[weekdayIdx].revenue = roundCurrency2(weekdayStats[weekdayIdx].revenue + val);
      }
      const bucket = hourStats.find((b) => hour >= b.start && hour < b.end);
      if (bucket) {
        bucket.orders += 1;
        bucket.revenue = roundCurrency2(bucket.revenue + val);
      }
    }

    const bestWeekdays = [...weekdayStats].sort((a, b) => b.revenue - a.revenue || b.orders - a.orders);
    const bestHours = [...hourStats].sort((a, b) => b.revenue - a.revenue || b.orders - a.orders);

    return {
      totalOrders: paidOrders.length,
      gmv,
      ticketMedio,
      partnerPayout,
      totalFreight,
      conversionRate,
      totalUbtFee,
      ubtNetProfit,
      pixCount,
      cardCount,
      deliveryCount,
      pickupCount,
      comboSharePct: totalUnitsSold > 0 ? Math.round((comboUnits / totalUnitsSold) * 100) : 0,
      promoSharePct: totalUnitsSold > 0 ? Math.round((promoUnits / totalUnitsSold) * 100) : 0,
      topProducts,
      worstProducts,
      bestWeekdays,
      bestHours,
    };
  }, [orders, orderItems, activeProducts, period, split]);

  return (
    <div
      data-testid="admin-adegas-dashboard-page"
      className="min-h-full bg-[#09090B] text-white font-sans p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto"
    >
      <AdminVerticalActivationToggle verticalKey="adegas" />

      {/* Header + Filtro de Período */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#09090B] border border-[#00E676]/35 flex items-center justify-center text-[#00E676] shrink-0">
              <Wine size={24} />
            </div>
            <div>
              <h1 className="font-sans text-xl font-bold text-white m-0">
                Adegas — Dashboard Analítico &amp; Financeiro
              </h1>
              <p className="text-xs text-zinc-400 mt-1 m-0">
                Desempenho de vendas, campeões, itens de baixa saída e horários de pico (America/Sao_Paulo).
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadAnalytics()}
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

        {/* Filtros de período (padrão Financeiro Dark Gamer/Bet) */}
        <div className="flex flex-wrap items-center gap-2">
          {PERIOD_OPTIONS.map((opt) => {
            const active = period === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                data-testid={`admin-adegas-period-${opt.key}`}
                onClick={() => setPeriod(opt.key)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold border cursor-pointer transition ${
                  active
                    ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                    : "bg-[#09090B] text-zinc-300 border-zinc-800 hover:border-zinc-600"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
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
          <span>Calculando métricas de Adegas...</span>
        </div>
      ) : (
        <>
          {/* KPIs Operacionais & Financeiros das Adegas (visíveis à gestão autorizada) */}
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4">
              <span className="text-[10px] font-bold uppercase text-zinc-400 block">
                GMV (Volume Bruto)
              </span>
              <p
                data-testid="admin-adegas-kpi-gmv"
                className="font-mono text-lg font-black text-white m-0 mt-1"
              >
                {formatBrl(analytics.gmv)}
              </p>
            </div>
            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4">
              <span className="text-[10px] font-bold uppercase text-zinc-400 block">
                Pedidos Pagos
              </span>
              <p
                data-testid="admin-adegas-kpi-orders"
                className="font-mono text-lg font-black text-[#00E676] m-0 mt-1"
              >
                {analytics.totalOrders}
              </p>
            </div>
            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4">
              <span className="text-[10px] font-bold uppercase text-zinc-400 block">
                Ticket Médio
              </span>
              <p className="font-mono text-lg font-black text-white m-0 mt-1">
                {formatBrl(analytics.ticketMedio)}
              </p>
            </div>
            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4">
              <span className="text-[10px] font-bold uppercase text-zinc-400 block">
                Repasse às Adegas
              </span>
              <p className="font-mono text-lg font-black text-emerald-300 m-0 mt-1">
                {formatBrl(analytics.partnerPayout)}
              </p>
            </div>
            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4">
              <span className="text-[10px] font-bold uppercase text-zinc-400 block">
                Frete Total (100% Loja)
              </span>
              <p className="font-mono text-lg font-black text-amber-300 m-0 mt-1">
                {formatBrl(analytics.totalFreight)}
              </p>
            </div>
            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4">
              <span className="text-[10px] font-bold uppercase text-zinc-400 block">
                Taxa de Conclusão
              </span>
              <p className="font-mono text-lg font-black text-sky-300 m-0 mt-1">
                {analytics.conversionRate}%
              </p>
            </div>
          </div>

          {/* BLINDAGEM RBAC STRICT SUPER_ADMIN ONLY: Fatia Financeira UBT */}
          {isStrictSuperAdmin && (
            <section
              data-testid="admin-adegas-ubt-finance-section"
              className="rounded-2xl bg-gradient-to-br from-[#00E676]/10 via-[#121215] to-[#121215] border border-[#00E676]/35 p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <Shield size={16} className="text-[#00E676]" />
                  <h2 className="font-sans text-sm font-extrabold text-white m-0">
                    Fatia Financeira UBT (Exclusivo Super Admin)
                  </h2>
                </div>
                <span className="text-[11px] font-mono text-emerald-300">
                  Split vigente: {formatSplitPercentPtBr(split.ubtTotalFeePercent)} UBT ·{" "}
                  {formatSplitPercentPtBr(split.partnerPercent)} Adegas
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5">
                  <span className="text-[10px] font-bold uppercase text-zinc-400 block">
                    Taxa UBT Total / Base NFS-e
                  </span>
                  <p
                    data-testid="admin-adegas-ubt-fee-total"
                    className="font-mono text-lg font-black text-[#00E676] m-0 mt-1"
                  >
                    {formatBrl(analytics.totalUbtFee)}
                  </p>
                </div>
                <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5">
                  <span className="text-[10px] font-bold uppercase text-zinc-400 block">
                    UBT Líquido ({formatSplitPercentPtBr(split.ubtProfitPercent)})
                  </span>
                  <p
                    data-testid="admin-adegas-ubt-net-profit"
                    className="font-mono text-lg font-black text-white m-0 mt-1"
                  >
                    {formatBrl(analytics.ubtNetProfit)}
                  </p>
                </div>
                <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 text-[11px] text-zinc-300 space-y-1">
                  <span className="text-[10px] font-bold uppercase text-zinc-400 block">
                    Composição do Split Vigente
                  </span>
                  <div>
                    Prêmios (Trab. + Cons.):{" "}
                    <strong className="font-mono text-white">
                      {formatSplitPercentPtBr(
                        split.premioTrabalhadorPercent + split.premioConsumidorPercent,
                      )}
                    </strong>
                  </div>
                  <div>
                    Padrinhos (Comp. + Vend.):{" "}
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

          {/* Métricas Complementares: Pagamento, Modalidade, Combos & Promoções */}
          <div
            data-testid="admin-adegas-complementary-metrics"
            className="grid grid-cols-1 md:grid-cols-3 gap-3"
          >
            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-zinc-200">
                <CreditCard size={14} className="text-[#00E676]" />
                <span>Mix de Pagamento</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-400">PIX</span>
                <span className="font-mono font-bold text-[#00E676]">{analytics.pixCount} pedido(s)</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-400">Cartão</span>
                <span className="font-mono font-bold text-amber-300">{analytics.cardCount} pedido(s)</span>
              </div>
            </div>

            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-zinc-200">
                <Truck size={14} className="text-sky-300" />
                <span>Modalidade de Entrega</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-400 inline-flex items-center gap-1">
                  <Truck size={11} /> Entrega
                </span>
                <span className="font-mono font-bold text-white">{analytics.deliveryCount}</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-400 inline-flex items-center gap-1">
                  <Store size={11} /> Retirada no Balcão
                </span>
                <span className="font-mono font-bold text-white">{analytics.pickupCount}</span>
              </div>
            </div>

            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-zinc-200">
                <Package size={14} className="text-amber-300" />
                <span>Participação Combos &amp; Promoções</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-400">Combos nas unidades</span>
                <span className="font-mono font-bold text-sky-300">{analytics.comboSharePct}%</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-400 inline-flex items-center gap-1">
                  <Flame size={11} className="text-amber-300" /> Promoções nas unidades
                </span>
                <span className="font-mono font-bold text-amber-300">{analytics.promoSharePct}%</span>
              </div>
            </div>
          </div>

          {/* Campeões de Venda (Top 10) vs Piores Vendas (Bottom 10) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section
              data-testid="admin-adegas-top-products"
              className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-3"
            >
              <div className="flex items-center gap-2">
                <Award size={16} className="text-[#00E676]" />
                <h2 className="font-sans text-sm font-extrabold text-white m-0">
                  Produtos Campeões de Venda (Top 10)
                </h2>
              </div>
              {analytics.topProducts.length === 0 ? (
                <p className="text-xs text-zinc-500 m-0 py-4">
                  Nenhuma venda paga registrada no período selecionado.
                </p>
              ) : (
                <div className="space-y-2">
                  {analytics.topProducts.map((p, idx) => (
                    <div
                      key={p.id}
                      className="rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-6 h-6 rounded-lg bg-[#00E676]/15 text-[#00E676] font-mono font-extrabold text-[11px] flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <span className="font-bold text-white truncate">{p.nome}</span>
                      </div>
                      <div className="text-right font-mono shrink-0">
                        <span className="text-[#00E676] font-extrabold">{p.units} un.</span>
                        <span className="text-zinc-400 ml-2">{formatBrl(p.revenue)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section
              data-testid="admin-adegas-worst-products"
              className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-3"
            >
              <div className="flex items-center gap-2">
                <TrendingDown size={16} className="text-amber-300" />
                <h2 className="font-sans text-sm font-extrabold text-white m-0">
                  Pior Registro de Vendas (Bottom 10 Ativos)
                </h2>
              </div>
              {analytics.worstProducts.length === 0 ? (
                <p className="text-xs text-zinc-500 m-0 py-4">
                  Nenhum produto ativo para análise de baixa saída.
                </p>
              ) : (
                <div className="space-y-2">
                  {analytics.worstProducts.map((p) => (
                    <div
                      key={p.id}
                      className="rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="font-bold text-zinc-200 truncate block">{p.nome}</span>
                        {p.units === 0 && (
                          <span className="text-[10px] text-amber-300">
                            Oportunidade de promoção / ajuste de preço
                          </span>
                        )}
                      </div>
                      <span
                        className={`font-mono font-bold shrink-0 ${
                          p.units === 0 ? "text-rose-300" : "text-zinc-400"
                        }`}
                      >
                        {p.units} un.
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Dias e Horários Mais Lucrativos (America/Sao_Paulo) */}
          <section
            data-testid="admin-adegas-best-days-hours"
            className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4"
          >
            <div className="flex items-center gap-2">
              <Clock size={16} className="text-[#00E676]" />
              <h2 className="font-sans text-sm font-extrabold text-white m-0">
                Dias e Horários Mais Lucrativos (America/Sao_Paulo)
              </h2>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 m-0 flex items-center gap-1.5">
                  <BarChart3 size={12} className="text-[#00E676]" />
                  <span>Ranking por Dia da Semana</span>
                </p>
                <div className="space-y-1.5">
                  {analytics.bestWeekdays.map((d) => (
                    <div
                      key={d.idx}
                      className="rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2 flex items-center justify-between text-xs"
                    >
                      <span className="font-bold text-white">{d.label}</span>
                      <span className="font-mono text-zinc-300">
                        <strong className="text-[#00E676]">{formatBrl(d.revenue)}</strong> ·{" "}
                        {d.orders} ped.
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 m-0 flex items-center gap-1.5">
                  <TrendingUp size={12} className="text-amber-300" />
                  <span>Ranking por Faixa Horária</span>
                </p>
                <div className="space-y-1.5">
                  {analytics.bestHours.map((h) => (
                    <div
                      key={h.key}
                      className="rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2 flex items-center justify-between text-xs"
                    >
                      <span className="font-mono font-bold text-white">{h.label}</span>
                      <span className="font-mono text-zinc-300">
                        <strong className="text-amber-300">{formatBrl(h.revenue)}</strong> ·{" "}
                        {h.orders} ped.
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
