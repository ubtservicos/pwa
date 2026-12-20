import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Award,
  BarChart3,
  Clock,
  CreditCard,
  Layers,
  Loader2,
  Pizza,
  RefreshCw,
  Shield,
  Store,
  TrendingDown,
  TrendingUp,
  Truck,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAccessContext } from "@/hooks/useAccessContext";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useActivePlatformSplit } from "@/hooks/useActivePlatformSplit";
import { formatBrl } from "@/lib/pizzasCatalog";
import {
  formatSplitPercentPtBr,
  grossToNetPrice,
  roundCurrency2,
} from "@/lib/splitPriceCalculator";
import { AdminVerticalActivationToggle } from "@/components/admin/AdminVerticalActivationToggle";
import type { AccessContextData } from "@/lib/accessControl";

export type PizzaDashboardPeriodKey = "today" | "7d" | "30d" | "365d" | "all";

const PERIOD_OPTIONS: ReadonlyArray<{ key: PizzaDashboardPeriodKey; label: string }> = [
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

const SIZE_LABELS: Record<string, string> = {
  broto: "Broto",
  media: "Média",
  grande: "Grande",
  familia: "Família",
};

interface RawPizzaOrderRow {
  id: string;
  prestador_id?: string | null;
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

interface RawPizzaOrderItemRow {
  id?: string;
  pedido_id: string;
  tipo_item: string | null;
  tamanho: string | null;
  is_meio_a_meio: boolean | null;
  sabor_1_id: string | null;
  sabor_1_nome: string | null;
  sabor_1_preco: number | null;
  sabor_2_id: string | null;
  sabor_2_nome: string | null;
  sabor_2_preco: number | null;
  borda_id: string | null;
  borda_nome: string | null;
  borda_preco: number | null;
  borda_custom_id?: string | null;
  bebida_id?: string | null;
  quantidade: number;
  preco_unitario: number;
  subtotal: number;
}

interface RawPizzaStoreRow {
  id: string;
  nome_fantasia?: string | null;
  kyc_status?: string | null;
  ativo?: boolean | null;
  online?: boolean | null;
}

interface ActivePizzaCatalogRef {
  id: string;
  nome: string;
  kind: "sabor" | "borda" | "bebida" | "outros";
}

function getPeriodStartIso(period: PizzaDashboardPeriodKey): string | null {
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

function classifyPizzaOrderItemType(oi: RawPizzaOrderItemRow): "sabor" | "borda" | "bebida" | "outros" {
  const raw = String(oi.tipo_item || "").toLowerCase().trim();
  if (raw === "borda" || raw === "bordas") return "borda";
  if (raw === "bebida" || raw === "bebidas" || oi.bebida_id) return "bebida";
  if (raw === "outro" || raw === "outros") return "outros";
  return "sabor";
}

function normalizeLookupKey(text: string): string {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export interface AdminPizzasDashboardPageProps {
  accessContextOverride?: AccessContextData | null;
}

export default function AdminPizzasDashboardPage({
  accessContextOverride,
}: AdminPizzasDashboardPageProps = {}) {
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

  const [period, setPeriod] = useState<PizzaDashboardPeriodKey>("30d");
  const [orders, setOrders] = useState<RawPizzaOrderRow[]>([]);
  const [orderItems, setOrderItems] = useState<RawPizzaOrderItemRow[]>([]);
  const [stores, setStores] = useState<RawPizzaStoreRow[]>([]);
  const [activeProducts, setActiveProducts] = useState<ActivePizzaCatalogRef[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [ordersRes, itemsRes, storesRes, catRes, bordasRes, bebidasRes] = await Promise.all([
        supabase
          .from("pizza_pedidos")
          .select(
            "id, prestador_id, subtotal, taxa_entrega, total, status, payment_status, payment_method, modalidade, taxa_ubt_pct_aplicada, taxa_ubt_valor, created_at",
          )
          .order("created_at", { ascending: false })
          .limit(1000),
        supabase
          .from("pizza_pedido_itens")
          .select(
            "id, pedido_id, tipo_item, tamanho, is_meio_a_meio, sabor_1_id, sabor_1_nome, sabor_1_preco, sabor_2_id, sabor_2_nome, sabor_2_preco, borda_id, borda_nome, borda_preco, borda_custom_id, bebida_id, quantidade, preco_unitario, subtotal",
          )
          .limit(3000),
        supabase
          .from("prestador_pizza")
          .select("id, nome_fantasia, kyc_status, ativo, online")
          .limit(500),
        supabase
          .from("pizza_catalogo_itens")
          .select("id, nome, secao, ativo_padrao")
          .eq("ativo_padrao", true),
        (supabase as any)
          .from("prestador_pizza_bordas")
          .select("id, nome, ativo")
          .eq("ativo", true)
          .limit(500),
        (supabase as any)
          .from("prestador_pizza_bebidas")
          .select("id, nome, categoria, ativo")
          .eq("ativo", true)
          .limit(500),
      ]);

      if (ordersRes.error) throw ordersRes.error;
      setOrders(Array.isArray(ordersRes.data) ? (ordersRes.data as RawPizzaOrderRow[]) : []);
      setOrderItems(
        Array.isArray(itemsRes.data) ? (itemsRes.data as RawPizzaOrderItemRow[]) : [],
      );
      setStores(Array.isArray(storesRes.data) ? (storesRes.data as RawPizzaStoreRow[]) : []);

      const activeList: ActivePizzaCatalogRef[] = [];
      const seenKeys = new Set<string>();

      if (Array.isArray(catRes.data)) {
        for (const cat of catRes.data as Array<{
          id?: string;
          nome?: string;
          secao?: string;
        }>) {
          if (!cat.id || !cat.nome) continue;
          const kind: ActivePizzaCatalogRef["kind"] =
            cat.secao === "bordas"
              ? "borda"
              : cat.secao === "bebidas"
                ? "bebida"
                : "sabor";
          activeList.push({
            id: String(cat.id),
            nome: String(cat.nome),
            kind,
          });
          seenKeys.add(`${kind}:${normalizeLookupKey(cat.nome)}`);
        }
      }

      if (Array.isArray(bordasRes?.data)) {
        for (const b of bordasRes.data as Array<{ id?: string; nome?: string }>) {
          if (!b.id || !b.nome) continue;
          const dedupe = `borda:${normalizeLookupKey(b.nome)}`;
          if (seenKeys.has(dedupe)) continue;
          seenKeys.add(dedupe);
          activeList.push({ id: `borda:${b.id}`, nome: String(b.nome), kind: "borda" });
        }
      }

      if (Array.isArray(bebidasRes?.data)) {
        for (const bev of bebidasRes.data as Array<{
          id?: string;
          nome?: string;
          categoria?: string;
        }>) {
          if (!bev.id || !bev.nome) continue;
          const kind: ActivePizzaCatalogRef["kind"] =
            String(bev.categoria || "").toLowerCase() === "outros" ? "outros" : "bebida";
          const dedupe = `${kind}:${normalizeLookupKey(bev.nome)}`;
          if (seenKeys.has(dedupe)) continue;
          seenKeys.add(dedupe);
          activeList.push({ id: `${kind}:${bev.id}`, nome: String(bev.nome), kind });
        }
      }

      setActiveProducts(activeList);
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao carregar analytics de Pizzas.");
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

    // Cálculo dinâmico da fatia UBT (sobre subtotal de produtos; 0% sobre frete)
    let totalUbtFee = 0;
    const orderNetMap = new Map<string, number>();
    for (const o of paidOrders) {
      let fee = 0;
      if (
        o.taxa_ubt_valor !== null &&
        o.taxa_ubt_valor !== undefined &&
        Number(o.taxa_ubt_valor) > 0
      ) {
        fee = Number(o.taxa_ubt_valor);
      } else {
        const pct =
          o.taxa_ubt_pct_aplicada !== null &&
          o.taxa_ubt_pct_aplicada !== undefined &&
          Number(o.taxa_ubt_pct_aplicada) > 0
            ? Number(o.taxa_ubt_pct_aplicada)
            : split.ubtTotalFeePercent;
        fee = Number(o.subtotal || 0) * (pct / 100);
      }
      fee = roundCurrency2(fee);
      totalUbtFee += fee;
      orderNetMap.set(o.id, roundCurrency2(Number(o.subtotal || 0) - fee + Number(o.taxa_entrega || 0)));
    }
    totalUbtFee = roundCurrency2(totalUbtFee);
    const partnerProductsNet = roundCurrency2(Math.max(0, totalProductsSubtotal - totalUbtFee));
    const partnerPayout = roundCurrency2(partnerProductsNet + totalFreight);
    const ubtNetProfit = roundCurrency2(
      totalUbtFee *
        (split.ubtTotalFeePercent > 0
          ? split.ubtProfitPercent / split.ubtTotalFeePercent
          : 0.85),
    );

    // Pizzarias ativas / online
    const activeStores = stores.filter((s) => Boolean(s.ativo)).length;
    const onlineStores = stores.filter((s) => Boolean(s.ativo && s.online)).length;

    // Mix Pagamento e Modalidade
    const pixCount = paidOrders.filter((o) =>
      String(o.payment_method || "").toLowerCase().includes("pix"),
    ).length;
    const cardCount = paidOrders.length - pixCount;
    const deliveryCount = paidOrders.filter((o) => o.modalidade !== "retirada").length;
    const pickupCount = paidOrders.length - deliveryCount;

    // Agregação por Produto (Campeões & Piores Vendas) + Distribuição por Tamanho e Tipo
    const paidOrderIdSet = new Set(paidOrders.map((o) => o.id));
    const activeById = new Map(activeProducts.map((p) => [p.id, p]));
    const activeIdByNormName = new Map<string, string>();
    for (const p of activeProducts) {
      activeIdByNormName.set(normalizeLookupKey(p.nome), p.id);
    }

    const salesByProduct = new Map<
      string,
      { id: string; nome: string; kind: ActivePizzaCatalogRef["kind"]; units: number; revenue: number }
    >();

    for (const prod of activeProducts) {
      salesByProduct.set(prod.id, {
        id: prod.id,
        nome: prod.nome,
        kind: prod.kind,
        units: 0,
        revenue: 0,
      });
    }

    const sizeCounts: Record<string, number> = {
      broto: 0,
      media: 0,
      grande: 0,
      familia: 0,
    };
    const typeCounts: Record<ActivePizzaCatalogRef["kind"], number> = {
      sabor: 0,
      borda: 0,
      bebida: 0,
      outros: 0,
    };

    const addSale = (
      key: string,
      nome: string,
      kind: ActivePizzaCatalogRef["kind"],
      units: number,
      revenue: number,
    ) => {
      const cleanName = String(nome || "").trim();
      if (!cleanName) return;
      const resolvedKey =
        salesByProduct.has(key)
          ? key
          : activeIdByNormName.get(normalizeLookupKey(cleanName)) || key || normalizeLookupKey(cleanName);
      const existing = salesByProduct.get(resolvedKey) || {
        id: resolvedKey,
        nome: activeById.get(resolvedKey)?.nome || cleanName,
        kind,
        units: 0,
        revenue: 0,
      };
      existing.units += units;
      existing.revenue = roundCurrency2(existing.revenue + revenue);
      salesByProduct.set(resolvedKey, existing);
    };

    for (const oi of orderItems) {
      if (!paidOrderIdSet.has(oi.pedido_id)) continue;
      const qty = Math.max(1, Number(oi.quantidade || 1));
      const rev = roundCurrency2(Number(oi.subtotal || Number(oi.preco_unitario || 0) * qty || 0));
      const kind = classifyPizzaOrderItemType(oi);
      typeCounts[kind] += qty;

      if (kind === "sabor") {
        const sz = String(oi.tamanho || "grande").toLowerCase().trim();
        if (sz in sizeCounts) sizeCounts[sz] += qty;

        const bordaRev =
          oi.borda_nome && Number(oi.borda_preco || 0) > 0
            ? roundCurrency2(Number(oi.borda_preco) * qty)
            : 0;
        const pizzaRev = roundCurrency2(Math.max(0, rev - bordaRev));

        if (oi.is_meio_a_meio && oi.sabor_2_nome) {
          const halfRev = roundCurrency2(pizzaRev / 2);
          addSale(
            oi.sabor_1_id || normalizeLookupKey(oi.sabor_1_nome || ""),
            oi.sabor_1_nome || "Sabor 1",
            "sabor",
            qty,
            halfRev,
          );
          addSale(
            oi.sabor_2_id || normalizeLookupKey(oi.sabor_2_nome),
            oi.sabor_2_nome,
            "sabor",
            qty,
            roundCurrency2(pizzaRev - halfRev),
          );
        } else {
          addSale(
            oi.sabor_1_id || normalizeLookupKey(oi.sabor_1_nome || ""),
            oi.sabor_1_nome || "Pizza",
            "sabor",
            qty,
            pizzaRev,
          );
        }

        if (oi.borda_nome && !/^sem\s+borda/i.test(oi.borda_nome.trim())) {
          typeCounts.borda += qty;
          addSale(
            oi.borda_id || (oi.borda_custom_id ? `borda:${oi.borda_custom_id}` : normalizeLookupKey(oi.borda_nome)),
            oi.borda_nome,
            "borda",
            qty,
            bordaRev,
          );
        }
      } else {
        const itemName = oi.sabor_1_nome || oi.borda_nome || "Item";
        const itemKey =
          (kind === "bebida" && oi.bebida_id ? `bebida:${oi.bebida_id}` : null) ||
          (kind === "borda" && oi.borda_id ? oi.borda_id : null) ||
          (kind === "borda" && oi.borda_custom_id ? `borda:${oi.borda_custom_id}` : null) ||
          oi.sabor_1_id ||
          normalizeLookupKey(itemName);
        addSale(itemKey, itemName, kind, qty, rev);
      }
    }

    const allRanked = Array.from(salesByProduct.values()).map((entry) => ({
      ...entry,
      netRevenue: grossToNetPrice(entry.revenue, split.ubtTotalFeePercent),
    }));

    const topProducts = allRanked
      .filter((p) => p.units > 0)
      .sort((a, b) => b.units - a.units || b.revenue - a.revenue)
      .slice(0, 10);

    const worstProducts = [...allRanked]
      .sort(
        (a, b) =>
          a.units - b.units || a.revenue - b.revenue || a.nome.localeCompare(b.nome, "pt-BR"),
      )
      .slice(0, 10);

    // Dias da semana e faixas horárias mais lucrativas (America/Sao_Paulo)
    const weekdayStats = WEEKDAY_LABELS.map((label, idx) => ({
      idx,
      label,
      orders: 0,
      revenue: 0,
      netRevenue: 0,
    }));
    const hourStats = HOUR_BUCKETS.map((b) => ({
      ...b,
      orders: 0,
      revenue: 0,
      netRevenue: 0,
    }));

    for (const o of paidOrders) {
      const { weekdayIdx, hour } = getSaoPauloDayAndHour(o.created_at);
      const val = Number(o.total || 0);
      const netVal = orderNetMap.get(o.id) ?? grossToNetPrice(val, split.ubtTotalFeePercent);
      if (weekdayStats[weekdayIdx]) {
        weekdayStats[weekdayIdx].orders += 1;
        weekdayStats[weekdayIdx].revenue = roundCurrency2(weekdayStats[weekdayIdx].revenue + val);
        weekdayStats[weekdayIdx].netRevenue = roundCurrency2(
          weekdayStats[weekdayIdx].netRevenue + netVal,
        );
      }
      const bucket = hourStats.find((b) => hour >= b.start && hour < b.end);
      if (bucket) {
        bucket.orders += 1;
        bucket.revenue = roundCurrency2(bucket.revenue + val);
        bucket.netRevenue = roundCurrency2(bucket.netRevenue + netVal);
      }
    }

    const bestWeekdays = [...weekdayStats].sort(
      (a, b) => b.revenue - a.revenue || b.orders - a.orders,
    );
    const bestHours = [...hourStats].sort(
      (a, b) => b.revenue - a.revenue || b.orders - a.orders,
    );

    const totalSizeUnits = Object.values(sizeCounts).reduce((a, b) => a + b, 0);
    const totalTypeUnits = Object.values(typeCounts).reduce((a, b) => a + b, 0);

    return {
      totalOrders: paidOrders.length,
      gmv,
      totalProductsSubtotal,
      ticketMedio,
      partnerProductsNet,
      partnerPayout,
      totalFreight,
      conversionRate,
      activeStores,
      onlineStores,
      totalUbtFee,
      ubtNetProfit,
      pixCount,
      cardCount,
      deliveryCount,
      pickupCount,
      sizeCounts,
      totalSizeUnits,
      typeCounts,
      totalTypeUnits,
      topProducts,
      worstProducts,
      bestWeekdays,
      bestHours,
    };
  }, [orders, orderItems, stores, activeProducts, period, split]);

  return (
    <div
      data-testid="admin-pizzas-dashboard-page"
      className="min-h-full bg-[#09090B] text-white font-sans p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto"
    >
      <AdminVerticalActivationToggle verticalKey="pizzas" />

      {/* Header + Filtro de Período */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#09090B] border border-[#00E676]/35 flex items-center justify-center text-[#00E676] shrink-0">
              <Pizza size={24} />
            </div>
            <div>
              <h1 className="font-sans text-xl font-bold text-white m-0">
                Pizzas — Dashboard Analítico &amp; Financeiro
              </h1>
              <p className="text-xs text-zinc-400 mt-1 m-0">
                GMV bruto, repasse líquido às pizzarias ({formatSplitPercentPtBr(split.partnerPercent)}),
                campeões, baixa saída e horários de pico (America/Sao_Paulo).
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
                data-testid={`admin-pizzas-period-${opt.key}`}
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
          <span>Calculando métricas de Pizzas...</span>
        </div>
      ) : (
        <>
          {/* KPIs Operacionais & Financeiros das Pizzarias */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4">
              <span className="text-[10px] font-bold uppercase text-zinc-400 block">
                GMV (Volume Bruto)
              </span>
              <p
                data-testid="admin-pizzas-kpi-gmv"
                className="font-mono text-lg font-black text-white m-0 mt-1"
              >
                {formatBrl(analytics.gmv)}
              </p>
              <span className="text-[10px] font-mono text-zinc-500 block mt-0.5">
                Prod.: {formatBrl(analytics.totalProductsSubtotal)}
              </span>
            </div>

            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4">
              <span className="text-[10px] font-bold uppercase text-zinc-400 block">
                Total de Pedidos
              </span>
              <p
                data-testid="admin-pizzas-kpi-orders"
                className="font-mono text-lg font-black text-[#00E676] m-0 mt-1"
              >
                {analytics.totalOrders}
              </p>
              <span className="text-[10px] text-zinc-500 block mt-0.5">Pagos no período</span>
            </div>

            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4">
              <span className="text-[10px] font-bold uppercase text-zinc-400 block">
                Ticket Médio
              </span>
              <p
                data-testid="admin-pizzas-kpi-ticket"
                className="font-mono text-lg font-black text-white m-0 mt-1"
              >
                {formatBrl(analytics.ticketMedio)}
              </p>
              <span className="text-[10px] font-mono text-emerald-300/90 block mt-0.5">
                Líq.: {formatBrl(grossToNetPrice(analytics.ticketMedio, split.ubtTotalFeePercent))}
              </span>
            </div>

            <div className="rounded-2xl bg-[#121215] border border-emerald-500/30 p-4">
              <span className="text-[10px] font-bold uppercase text-emerald-300/90 block">
                Repasse Líquido Pizzarias
              </span>
              <p
                data-testid="admin-pizzas-kpi-partner-payout"
                className="font-mono text-lg font-black text-emerald-300 m-0 mt-1"
              >
                {formatBrl(analytics.partnerPayout)}
              </p>
              <span className="text-[10px] font-mono text-zinc-400 block mt-0.5">
                Líq. prod.: {formatBrl(analytics.partnerProductsNet)}
              </span>
            </div>

            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4">
              <span className="text-[10px] font-bold uppercase text-zinc-400 block">
                Frete Total (100% Loja)
              </span>
              <p
                data-testid="admin-pizzas-kpi-freight"
                className="font-mono text-lg font-black text-amber-300 m-0 mt-1"
              >
                {formatBrl(analytics.totalFreight)}
              </p>
              <span className="text-[10px] text-zinc-500 block mt-0.5">Zero comissão UBT</span>
            </div>

            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4">
              <span className="text-[10px] font-bold uppercase text-zinc-400 block">
                Taxa de Conclusão
              </span>
              <p
                data-testid="admin-pizzas-kpi-conversion"
                className="font-mono text-lg font-black text-sky-300 m-0 mt-1"
              >
                {analytics.conversionRate}%
              </p>
              <span className="text-[10px] text-zinc-500 block mt-0.5">Pedidos concluídos</span>
            </div>

            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4">
              <span className="text-[10px] font-bold uppercase text-zinc-400 block">
                Pizzarias Ativas / Online
              </span>
              <p
                data-testid="admin-pizzas-kpi-stores"
                className="font-mono text-lg font-black text-white m-0 mt-1"
              >
                <span className="text-[#00E676]">{analytics.onlineStores}</span>
                <span className="text-zinc-500 text-sm"> / {analytics.activeStores}</span>
              </p>
              <span className="text-[10px] text-zinc-500 block mt-0.5">Online / ativas</span>
            </div>
          </div>

          {/* BLINDAGEM RBAC STRICT SUPER_ADMIN ONLY: Fatia Financeira UBT */}
          {isStrictSuperAdmin && (
            <section
              data-testid="admin-pizzas-ubt-finance-section"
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
                  {formatSplitPercentPtBr(split.partnerPercent)} Pizzarias
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5">
                  <span className="text-[10px] font-bold uppercase text-zinc-400 block">
                    Taxa UBT Total / Base NFS-e
                  </span>
                  <p
                    data-testid="admin-pizzas-ubt-fee-total"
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
                    data-testid="admin-pizzas-ubt-net-profit"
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

          {/* Métricas Complementares: Pagamento, Modalidade, Tamanhos & Tipos */}
          <div
            data-testid="admin-pizzas-complementary-metrics"
            className="grid grid-cols-1 md:grid-cols-3 gap-3"
          >
            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-zinc-200">
                <CreditCard size={14} className="text-[#00E676]" />
                <span>Mix de Pagamento</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-400">PIX</span>
                <span className="font-mono font-bold text-[#00E676]">
                  {analytics.pixCount} pedido(s)
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-400">Cartão</span>
                <span className="font-mono font-bold text-amber-300">
                  {analytics.cardCount} pedido(s)
                </span>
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

            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-zinc-200">
                <Layers size={14} className="text-amber-300" />
                <span>Distribuição por Tamanho &amp; Tipo</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                {(["broto", "media", "grande", "familia"] as const).map((sz) => {
                  const cnt = analytics.sizeCounts[sz] || 0;
                  const pct =
                    analytics.totalSizeUnits > 0
                      ? Math.round((cnt / analytics.totalSizeUnits) * 100)
                      : 0;
                  return (
                    <div
                      key={sz}
                      className="rounded-lg bg-[#09090B] border border-zinc-800/80 px-2 py-1 flex items-center justify-between"
                    >
                      <span className="text-zinc-400">{SIZE_LABELS[sz]}</span>
                      <span className="font-mono font-bold text-white">
                        {cnt} <span className="text-zinc-500">({pct}%)</span>
                      </span>
                    </div>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-zinc-800/80 text-[10px] font-mono">
                <span className="px-2 py-0.5 rounded bg-[#00E676]/10 text-[#00E676]">
                  Sabores: {analytics.typeCounts.sabor}
                </span>
                <span className="px-2 py-0.5 rounded bg-amber-400/10 text-amber-300">
                  Bordas: {analytics.typeCounts.borda}
                </span>
                <span className="px-2 py-0.5 rounded bg-sky-500/10 text-sky-300">
                  Bebidas: {analytics.typeCounts.bebida}
                </span>
                <span className="px-2 py-0.5 rounded bg-violet-500/10 text-violet-300">
                  Outros: {analytics.typeCounts.outros}
                </span>
              </div>
            </div>
          </div>

          {/* Campeões de Venda (Top 10) vs Piores Vendas (Bottom 10) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section
              data-testid="admin-pizzas-top-products"
              className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-3"
            >
              <div className="flex items-center gap-2">
                <Award size={16} className="text-[#00E676]" />
                <h2 className="font-sans text-sm font-extrabold text-white m-0">
                  Campeões de Venda (Top 10)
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
                        <div className="flex items-center justify-end gap-2">
                          <span className="text-[#00E676] font-extrabold">{p.units} un.</span>
                          <span className="text-zinc-200 font-bold">{formatBrl(p.revenue)}</span>
                        </div>
                        <div className="text-[10px] text-emerald-300/90">
                          Líq. {formatBrl(p.netRevenue)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section
              data-testid="admin-pizzas-worst-products"
              className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-3"
            >
              <div className="flex items-center gap-2">
                <TrendingDown size={16} className="text-amber-300" />
                <h2 className="font-sans text-sm font-extrabold text-white m-0">
                  Piores Resultados (Bottom 10 Ativos)
                </h2>
              </div>
              {analytics.worstProducts.length === 0 ? (
                <p className="text-xs text-zinc-500 m-0 py-4">
                  Nenhum item ativo para análise de baixa saída.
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
                      <div className="text-right font-mono shrink-0">
                        <span
                          className={`font-bold block ${
                            p.units === 0 ? "text-rose-300" : "text-zinc-400"
                          }`}
                        >
                          {p.units} un.
                        </span>
                        {p.revenue > 0 && (
                          <span className="text-[10px] text-emerald-300/80 block">
                            Líq. {formatBrl(p.netRevenue)}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Dias e Horários Mais Lucrativos (America/Sao_Paulo) */}
          <section
            data-testid="admin-pizzas-best-days-hours"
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
                      className="rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2 flex items-center justify-between text-xs gap-2"
                    >
                      <span className="font-bold text-white">{d.label}</span>
                      <div className="text-right font-mono text-zinc-300">
                        <div>
                          <strong className="text-[#00E676]">{formatBrl(d.revenue)}</strong> ·{" "}
                          {d.orders} ped.
                        </div>
                        <div className="text-[10px] text-emerald-300/85">
                          Líq. {formatBrl(d.netRevenue)}
                        </div>
                      </div>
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
                      className="rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2 flex items-center justify-between text-xs gap-2"
                    >
                      <span className="font-mono font-bold text-white">{h.label}</span>
                      <div className="text-right font-mono text-zinc-300">
                        <div>
                          <strong className="text-amber-300">{formatBrl(h.revenue)}</strong> ·{" "}
                          {h.orders} ped.
                        </div>
                        <div className="text-[10px] text-emerald-300/85">
                          Líq. {formatBrl(h.netRevenue)}
                        </div>
                      </div>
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
