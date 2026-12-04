import { useState, useEffect, useCallback } from "react";
import {
  Activity,
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  DollarSign,
  MapPin,
  Package,
  RefreshCw,
  ShoppingBag,
  Star,
  Store,
  TrendingUp,
  Users,
  XCircle,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAssociationPermissions } from "@/hooks/useAssociationPermissions";

type PeriodKey = "hoje" | "7d" | "30d" | "tudo";

interface BeachOnlineStat {
  praia: string;
  onlineCount: number;
  approvedCount: number;
}

interface TopProductStat {
  key: string;
  nome: string;
  qty: number;
  revenue: number;
}

interface ZeroStockAlert {
  id: string;
  ambulanteNome: string;
  praia: string;
  produtoNome: string;
}

const PERIOD_OPTIONS: Array<{ key: PeriodKey; label: string }> = [
  { key: "hoje", label: "Hoje" },
  { key: "7d", label: "7 Dias" },
  { key: "30d", label: "30 Dias" },
  { key: "tudo", label: "Todo o Período" },
];

const SETTLED_PAYMENT_STATUSES = new Set(["approved", "paid", "confirmed", "captured"]);

function formatBRL(value: number): string {
  return (
    "R$ " +
    Number(value || 0).toLocaleString("pt-BR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

export default function AdminAmbulantesDashboardPage() {
  const perms = useAssociationPermissions("ambulantes");
  const canViewFinancial = perms.effectiveRole !== null ? perms.canViewFinancial : true;
  const [period, setPeriod] = useState<PeriodKey>("30d");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Dynamic Association Scope
  const [assocScopeName, setAssocScopeName] = useState<string | null>(null);

  // Order KPIs
  const [totalOrders, setTotalOrders] = useState(0);
  const [activeOrders, setActiveOrders] = useState(0);
  const [completedOrders, setCompletedOrders] = useState(0);
  const [cancelledOrders, setCancelledOrders] = useState(0);

  // Financial KPIs (pagamentos_split service_type='ambulante')
  const [gmvTotal, setGmvTotal] = useState(0);
  const [repasseLiquido, setRepasseLiquido] = useState(0);

  // Vendor KPIs
  const [approvedVendors, setApprovedVendors] = useState(0);
  const [pendingKycVendors, setPendingKycVendors] = useState(0);
  const [onlineVendors, setOnlineVendors] = useState(0);

  // Real Rating
  const [avgRating, setAvgRating] = useState<number | null>(null);
  const [ratingCount, setRatingCount] = useState(0);

  // Beachfront Blocks
  const [beachesOnline, setBeachesOnline] = useState<BeachOnlineStat[]>([]);
  const [topProducts, setTopProducts] = useState<TopProductStat[]>([]);
  const [zeroStockAlerts, setZeroStockAlerts] = useState<ZeroStockAlert[]>([]);

  const loadDashboard = useCallback(
    async (isManualRefresh = false) => {
      if (isManualRefresh) setRefreshing(true);
      else setLoading(true);

      try {
        // 1. Detect Association scope (if caller is associacao categoria='ambulante')
        let scopedVendorIds: Set<string> | null = null;
        let resolvedAssocName: string | null = null;

        try {
          if (typeof (supabase as any).rpc === "function") {
            const { data: scopeData } = await (supabase as any).rpc("get_my_association_scope");
            const scopeRole = String(scopeData?.caller_role || "").toLowerCase();
            const scopeCat = String(scopeData?.associacao_categoria || "").toLowerCase();

            if (scopeRole === "associacao" && scopeCat === "ambulante") {
              const { data: overviewData } = await (supabase as any).rpc(
                "admin_get_ambulante_associacao_overview",
                { p_associacao_id: scopeData?.associacao_id || null },
              );
              const assocList = Array.isArray(overviewData?.associacoes)
                ? overviewData.associacoes
                : [];
              const vendorList = Array.isArray(overviewData?.ambulantes)
                ? overviewData.ambulantes
                : [];
              resolvedAssocName =
                assocList[0]?.nome || scopeData?.associacao_nome || "Associação de Ambulantes";
              scopedVendorIds = new Set<string>(vendorList.map((v: any) => String(v.id)));
            }
          }
        } catch {
          // Superadmin / non-association caller
        }

        setAssocScopeName(resolvedAssocName);

        // 2. Date threshold
        const now = new Date();
        let startDateIso: string | null = null;
        if (period === "hoje") {
          const d = new Date(now);
          d.setHours(0, 0, 0, 0);
          startDateIso = d.toISOString();
        } else if (period === "7d") {
          const d = new Date(now);
          d.setDate(d.getDate() - 7);
          startDateIso = d.toISOString();
        } else if (period === "30d") {
          const d = new Date(now);
          d.setDate(d.getDate() - 30);
          startDateIso = d.toISOString();
        }

        // 3. Real parallel queries
        let pedidosQuery = supabase
          .from("pedidos")
          .select("id, prestador_id, status, total, subtotal, delivery_fee, created_at");
        if (startDateIso) pedidosQuery = pedidosQuery.gte("created_at", startDateIso);

        let splitsQuery = supabase
          .from("pagamentos_split")
          .select("id, service_id, provider_id, service_type, total_amount, provider_amount, status, created_at")
          .eq("service_type", "ambulante");
        if (startDateIso) splitsQuery = splitsQuery.gte("created_at", startDateIso);

        const [
          { data: pedidosRows },
          { data: splitsRows },
          { data: prestadoresRows },
          { data: sessionsRows },
          { data: estoqueRows },
          { data: produtosRows },
          { data: avaliacoesRows },
        ] = await Promise.all([
          pedidosQuery,
          splitsQuery,
          supabase
            .from("prestador_ambulante")
            .select("user_id, nome_comercial, kyc_status, praia_referencia, ponto_referencia, is_online"),
          supabase
            .from("ambulante_sessions")
            .select("id, prestador_id, is_online, praia_referencia, ponto_referencia"),
          supabase
            .from("estoque_ambulante")
            .select("id, id_ambulante, id_produto_padrao, quantidade, disponivel"),
          supabase.from("produtos_padrao").select("id, nome_produto"),
          supabase
            .from("ambulante_avaliacoes")
            .select("id, reviewed_id, rating, reviewer_role"),
        ]);

        const matchesScope = (vendorId?: string | null) => {
          if (!scopedVendorIds) return true;
          if (!vendorId) return false;
          return scopedVendorIds.has(String(vendorId));
        };

        // Filter datasets by scope
        const pedidos = (pedidosRows || []).filter((p: any) => matchesScope(p.prestador_id));
        const splits = (splitsRows || []).filter((s: any) => matchesScope(s.provider_id));
        const prestadores = (prestadoresRows || []).filter((p: any) => matchesScope(p.user_id));
        const sessions = (sessionsRows || []).filter((s: any) =>
          matchesScope(s.prestador_id || s.id),
        );
        const estoque = (estoqueRows || []).filter((e: any) => matchesScope(e.id_ambulante));
        const avaliacoes = (avaliacoesRows || []).filter(
          (a: any) =>
            matchesScope(a.reviewed_id) &&
            (!a.reviewer_role || a.reviewer_role === "tomador"),
        );

        // Fetch pedido_itens for the scoped pedidos
        const pedidoIds = pedidos.map((p: any) => p.id).filter(Boolean);
        let pedidoItens: any[] = [];
        if (pedidoIds.length > 0) {
          const { data: itensRows } = await supabase
            .from("pedido_itens")
            .select("id, pedido_id, produto_id, nome, qty, subtotal")
            .in("pedido_id", pedidoIds);
          pedidoItens = itensRows || [];
        }

        // Order KPIs
        setTotalOrders(pedidos.length);
        setActiveOrders(
          pedidos.filter((p: any) =>
            ["pending", "confirmed", "preparing", "ready"].includes(String(p.status || "")),
          ).length,
        );
        setCompletedOrders(
          pedidos.filter((p: any) =>
            ["completed", "paid"].includes(String(p.status || "")),
          ).length,
        );
        setCancelledOrders(
          pedidos.filter((p: any) => String(p.status || "") === "cancelled").length,
        );

        // Financial KPIs from pagamentos_split
        const settledSplits = splits.filter((s: any) =>
          SETTLED_PAYMENT_STATUSES.has(String(s.status || "").toLowerCase()),
        );
        const totalGmv = settledSplits.reduce(
          (acc: number, s: any) => acc + Number(s.total_amount || 0),
          0,
        );
        const totalProviderNet = settledSplits.reduce(
          (acc: number, s: any) => acc + Number(s.provider_amount || 0),
          0,
        );
        setGmvTotal(Number(totalGmv.toFixed(2)));
        setRepasseLiquido(Number(totalProviderNet.toFixed(2)));

        // Vendor KPIs & Online per beach
        const vendorMap = new Map<string, any>();
        prestadores.forEach((p: any) => vendorMap.set(String(p.user_id), p));

        const approved = prestadores.filter((p: any) => p.kyc_status === "approved");
        const pendingKyc = prestadores.filter((p: any) => p.kyc_status === "pending");
        setApprovedVendors(approved.length);
        setPendingKycVendors(pendingKyc.length);

        const onlineVendorIds = new Set<string>();
        const beachMap = new Map<string, { online: number; approved: number }>();

        approved.forEach((v: any) => {
          const praia = String(v.praia_referencia || "").trim() || "Praia não informada";
          const cur = beachMap.get(praia) || { online: 0, approved: 0 };
          cur.approved += 1;
          beachMap.set(praia, cur);
        });

        sessions.forEach((s: any) => {
          if (!s.is_online) return;
          const vid = String(s.prestador_id || s.id);
          const prof = vendorMap.get(vid);
          if (prof && prof.kyc_status !== "approved") return;
          if (onlineVendorIds.has(vid)) return;
          onlineVendorIds.add(vid);

          const praia =
            String(s.praia_referencia || prof?.praia_referencia || "").trim() ||
            "Praia não informada";
          const cur = beachMap.get(praia) || { online: 0, approved: 0 };
          cur.online += 1;
          beachMap.set(praia, cur);
        });

        setOnlineVendors(onlineVendorIds.size);

        const beachStats: BeachOnlineStat[] = Array.from(beachMap.entries())
          .map(([praia, counts]) => ({
            praia,
            onlineCount: counts.online,
            approvedCount: counts.approved,
          }))
          .sort((a, b) => b.onlineCount - a.onlineCount || b.approvedCount - a.approvedCount);
        setBeachesOnline(beachStats);

        // Real average rating
        if (avaliacoes.length > 0) {
          const sum = avaliacoes.reduce((acc: number, a: any) => acc + Number(a.rating || 0), 0);
          setAvgRating(Number((sum / avaliacoes.length).toFixed(1)));
          setRatingCount(avaliacoes.length);
        } else {
          setAvgRating(null);
          setRatingCount(0);
        }

        // Top Products Sold (pedido_itens + produtos_padrao)
        const produtoNameMap = new Map<string, string>();
        (produtosRows || []).forEach((pr: any) => {
          produtoNameMap.set(String(pr.id), String(pr.nome_produto || "Produto"));
        });

        const productAgg = new Map<string, TopProductStat>();
        const cancelledPedidoIds = new Set(
          pedidos
            .filter((p: any) => String(p.status || "") === "cancelled")
            .map((p: any) => String(p.id)),
        );

        pedidoItens.forEach((item: any) => {
          if (cancelledPedidoIds.has(String(item.pedido_id))) return;
          const prodId = item.produto_id ? String(item.produto_id) : "";
          const resolvedName =
            (prodId && produtoNameMap.get(prodId)) || String(item.nome || "Produto");
          const key = prodId || resolvedName.toLowerCase();
          const cur = productAgg.get(key) || { key, nome: resolvedName, qty: 0, revenue: 0 };
          cur.qty += Number(item.qty || 1);
          cur.revenue = Number((cur.revenue + Number(item.subtotal || 0)).toFixed(2));
          productAgg.set(key, cur);
        });

        setTopProducts(
          Array.from(productAgg.values())
            .sort((a, b) => b.qty - a.qty || b.revenue - a.revenue)
            .slice(0, 8),
        );

        // Zero-Stock Alerts (estoque_ambulante with quantidade === 0)
        const zeroAlerts: ZeroStockAlert[] = estoque
          .filter((e: any) => Number(e.quantidade ?? 0) === 0)
          .map((e: any) => {
            const vid = String(e.id_ambulante || "");
            const prof = vendorMap.get(vid);
            const pid = String(e.id_produto_padrao || "");
            return {
              id: String(e.id || `${vid}-${pid}`),
              ambulanteNome: prof?.nome_comercial || "Ambulante UBT",
              praia: prof?.praia_referencia || "Praia não informada",
              produtoNome: produtoNameMap.get(pid) || "Produto do catálogo",
            };
          })
          .slice(0, 12);
        setZeroStockAlerts(zeroAlerts);
      } catch (err) {
        console.error("Erro ao carregar dashboard real de Ambulantes:", err);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [period],
  );

  useEffect(() => {
    void loadDashboard(false);
  }, [loadDashboard]);

  return (
    <div className="p-4 sm:p-6 md:p-8 min-h-screen bg-[#09090B] text-zinc-100 space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
              <ShoppingBag className="w-5 h-5 text-[#00E676]" />
            </div>
            <h1 className="font-display text-2xl font-bold text-zinc-50 m-0">
              Ambulantes · Dashboard
            </h1>
            {assocScopeName && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/15 border border-emerald-500/30 text-[#00E676]">
                <Building2 className="w-3.5 h-3.5" />
                Visão da Associação · {assocScopeName}
              </span>
            )}
          </div>
          <p className="text-xs sm:text-sm text-zinc-400 mt-1.5 mb-0">
            Operação em tempo real na orla de Ubatuba: pedidos, GMV 90/10, praias ativas e alertas de estoque.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-[#121215] border border-zinc-800 p-1">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setPeriod(opt.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  period === opt.key
                    ? "bg-[#00E676] text-black"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadDashboard(true)}
            className="h-9 px-3.5 rounded-xl bg-[#121215] border border-zinc-800 hover:border-zinc-700 text-zinc-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin text-[#00E676]" : ""}`} />
            Atualizar
          </button>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {canViewFinancial && (
          <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span className="font-mono uppercase">GMV Ambulantes</span>
              <DollarSign className="w-4 h-4 text-[#00E676]" />
            </div>
            <div className="font-display text-2xl font-extrabold text-zinc-50 mt-2">
              {loading ? "—" : formatBRL(gmvTotal)}
            </div>
            <p className="text-xs text-[#00E676] mt-1 mb-0">
              Repasse líquido (90%): {loading ? "—" : formatBRL(repasseLiquido)}
            </p>
          </div>
        )}

        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span className="font-mono uppercase">Pedidos no Período</span>
            <Activity className="w-4 h-4 text-sky-400" />
          </div>
          <div className="font-display text-2xl font-extrabold text-zinc-50 mt-2">
            {loading ? "—" : totalOrders}
          </div>
          <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[11px] text-zinc-400">
            <span className="inline-flex items-center gap-1 text-amber-400">
              <Clock className="w-3 h-3" /> {activeOrders} ativos
            </span>
            <span className="inline-flex items-center gap-1 text-[#00E676]">
              <CheckCircle2 className="w-3 h-3" /> {completedOrders} concluídos
            </span>
            <span className="inline-flex items-center gap-1 text-rose-400">
              <XCircle className="w-3 h-3" /> {cancelledOrders} canc.
            </span>
          </div>
        </div>

        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span className="font-mono uppercase">Ambulantes na Orla</span>
            <Users className="w-4 h-4 text-[#00E676]" />
          </div>
          <div className="font-display text-2xl font-extrabold text-[#00E676] mt-2">
            {loading ? "—" : `${onlineVendors} online`}
          </div>
          <p className="text-xs text-zinc-400 mt-1 mb-0">
            {approvedVendors} aprovados · {pendingKycVendors} KYC pendente(s)
          </p>
        </div>

        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span className="font-mono uppercase">Avaliação Média Real</span>
            <Star className="w-4 h-4 text-amber-400" />
          </div>
          <div className="font-display text-2xl font-extrabold text-zinc-50 mt-2">
            {loading ? "—" : avgRating !== null ? `${avgRating.toFixed(1)} ★` : "Sem avaliações"}
          </div>
          <p className="text-xs text-zinc-400 mt-1 mb-0">
            {ratingCount > 0
              ? `Baseado em ${ratingCount} avaliação(ões) reais`
              : "Nenhuma avaliação registrada ainda"}
          </p>
        </div>
      </div>

      {/* Beachfront Operations Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Ambulantes Online por Praia */}
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#00E676]" />
              <h2 className="font-display text-base font-bold text-zinc-100 m-0">
                Ambulantes Online por Praia
              </h2>
            </div>
            <span className="text-xs font-mono text-zinc-500">{beachesOnline.length} praias</span>
          </div>

          <div className="mt-4 space-y-2.5 flex-1">
            {beachesOnline.length === 0 ? (
              <div className="py-10 text-center text-xs text-zinc-500">
                Nenhum ambulante aprovado ou online registrado até o momento.
              </div>
            ) : (
              beachesOnline.map((b) => (
                <div
                  key={b.praia}
                  className="rounded-xl bg-[#09090B] border border-zinc-800/80 px-3.5 py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-zinc-100 truncate m-0">{b.praia}</p>
                    <p className="text-[11px] text-zinc-500 m-0">
                      {b.approvedCount} aprovado(s) na praia
                    </p>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-xs font-bold shrink-0 ${
                      b.onlineCount > 0
                        ? "bg-emerald-500/15 text-[#00E676] border border-emerald-500/30"
                        : "bg-zinc-900 text-zinc-500 border border-zinc-800"
                    }`}
                  >
                    {b.onlineCount} online
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Top Produtos Vendidos */}
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#00E676]" />
              <h2 className="font-display text-base font-bold text-zinc-100 m-0">
                Top Produtos Vendidos
              </h2>
            </div>
            <span className="text-xs font-mono text-zinc-500">pedido_itens</span>
          </div>

          <div className="mt-4 space-y-2.5 flex-1">
            {topProducts.length === 0 ? (
              <div className="py-10 text-center text-xs text-zinc-500">
                Nenhuma venda de produto registrada no período selecionado.
              </div>
            ) : (
              topProducts.map((prod, idx) => (
                <div
                  key={prod.key}
                  className="rounded-xl bg-[#09090B] border border-zinc-800/80 px-3.5 py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-6 h-6 rounded-lg bg-zinc-900 border border-zinc-800 text-[11px] font-mono text-zinc-400 flex items-center justify-center shrink-0">
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-zinc-100 truncate m-0">
                        {prod.nome}
                      </p>
                      <p className="text-[11px] text-zinc-500 m-0">{prod.qty} unidade(s)</p>
                    </div>
                  </div>
                  <span className="text-xs font-bold text-[#00E676] shrink-0">
                    {formatBRL(prod.revenue)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Alertas de Estoque Zerado */}
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              <h2 className="font-display text-base font-bold text-zinc-100 m-0">
                Alertas de Estoque Zerado
              </h2>
            </div>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                zeroStockAlerts.length > 0
                  ? "bg-amber-500/15 text-amber-400 border border-amber-500/30"
                  : "bg-zinc-900 text-zinc-500 border border-zinc-800"
              }`}
            >
              {zeroStockAlerts.length} alerta(s)
            </span>
          </div>

          <div className="mt-4 space-y-2.5 flex-1">
            {zeroStockAlerts.length === 0 ? (
              <div className="py-10 text-center text-xs text-zinc-500 flex flex-col items-center gap-2">
                <Package className="w-6 h-6 text-zinc-700" />
                <span>Nenhum produto com estoque zerado no momento.</span>
              </div>
            ) : (
              zeroStockAlerts.map((alert) => (
                <div
                  key={alert.id}
                  className="rounded-xl bg-amber-500/5 border border-amber-500/25 px-3.5 py-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-amber-300 truncate">
                      {alert.produtoNome}
                    </span>
                    <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 shrink-0">
                      0 un.
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400 mt-1 mb-0 flex items-center gap-1.5">
                    <Store className="w-3 h-3 text-zinc-500 shrink-0" />
                    <span className="truncate">
                      {alert.ambulanteNome} · {alert.praia}
                    </span>
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
