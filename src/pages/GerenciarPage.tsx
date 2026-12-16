import { useState, useMemo, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import {
  SlidersHorizontal,
  TrendingUp,
  TrendingDown,
  Wallet,
  Heart,
  ArrowDownLeft,
  ArrowUpRight,
  Divide,
  Gift,
  FileX,
  Trophy,
  Users,
  Star,
  LucideIcon,
} from "lucide-react";
import { useTheme } from "@/hooks/useTheme";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import BottomSheet from "@/components/settings/BottomSheet";
import TransactionCard from "@/components/TransactionCard";
import {
  Transaction,
  TransactionType,
} from "@/mocks/transactions";
import {
  filterByPeriod,
  sumByType,
  groupByDay,
  formatDayLabel,
  formatBRLNumber,
  Periodo,
} from "@/utils/dateFilter";
import { supabase } from "@/lib/supabase";
import {
  fetchUserPaymentHistory,
  paymentToTransaction,
  isSettledPaymentStatus,
  deduplicatePaymentHistory,
} from "@/services/PaymentHistoryService";
import { PixKeyQuickModal } from "@/components/PixKeyQuickModal";

const GREEN = "#0DB87E";

function formatPayoutDateBr(iso?: string | null): string | null {
  if (!iso || typeof iso !== "string") return null;
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return iso;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

const SummaryCard = ({
  label,
  value,
  Icon,
  color,
  negative,
}: {
  label: string;
  value: number;
  Icon: LucideIcon;
  color: string;
  negative?: boolean;
}) => {
  const t = useTheme();
  const valueColor = negative && value < 0 ? "#E84040" : t.text;
  return (
    <div
      style={{
        background: t.surface,
        border: `1px solid ${t.border}`,
        borderRadius: 14,
        padding: 14,
      }}
    >
      <div
        style={{
          width: 36,
          height: 36,
          borderRadius: 10,
          background: color + "20",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon size={18} color={color} />
      </div>
      <p
        style={{
          fontFamily: "Syne",
          fontSize: 17,
          fontWeight: 700,
          color: valueColor,
          margin: 0,
          marginTop: 8,
        }}
      >
        R$ {formatBRLNumber(value)}
      </p>
      <p
        style={{
          fontFamily: "DM Sans",
          fontSize: 11,
          color: t.muted,
          margin: 0,
          marginTop: 2,
        }}
      >
        {label}
      </p>
    </div>
  );
};

const MiniBars = ({ border, transactions }: { border: string; transactions: Transaction[] }) => {
  const last7 = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - 6 + i);
      d.setHours(0, 0, 0, 0);
      const next = new Date(d);
      next.setDate(d.getDate() + 1);
      const total = transactions.filter(
        (t) =>
          t.type === "entrada" &&
          t.status === "confirmed" &&
          new Date(t.date) >= d &&
          new Date(t.date) < next,
      ).reduce((a, t) => a + t.amount, 0);
      return { date: d, total };
    });
  }, [transactions]);
  const maxVal = Math.max(...last7.map((d) => d.total), 1);
  const W = 100;
  const H = 48;
  const gap = 2;
  const barW = (W - gap * 6) / 7;
  const days = ["D", "S", "T", "Q", "Q", "S", "S"];
  return (
    <div style={{ marginTop: 14 }}>
      <svg
        viewBox={`0 0 ${W} ${H + 10}`}
        width="100%"
        height={H + 14}
        preserveAspectRatio="none"
      >
        {last7.map((d, i) => {
          const h = (d.total / maxVal) * (H - 4);
          return (
            <rect
              key={i}
              x={i * (barW + gap)}
              y={H - h}
              width={barW}
              height={h}
              rx={1.5}
              fill={GREEN}
            />
          );
        })}
        <line x1={0} x2={W} y1={H} y2={H} stroke={border} strokeWidth={0.5} />
        {last7.map((d, i) => (
          <text
            key={"l" + i}
            x={i * (barW + gap) + barW / 2}
            y={H + 8}
            textAnchor="middle"
            fontSize={4}
            fontFamily="DM Sans"
            fill="#9399AD"
          >
            {days[d.date.getDay()]}
          </text>
        ))}
      </svg>
    </div>
  );
};

const TAB_META: Array<{
  key: TransactionType;
  label: string;
  Icon: LucideIcon;
}> = [
  { key: "entrada", label: "Entradas", Icon: ArrowDownLeft },
  { key: "saida", label: "Saídas", Icon: ArrowUpRight },
  { key: "split", label: "Split", Icon: Divide },
  { key: "sorteio", label: "Sorteios", Icon: Gift },
];

const SPLIT_DISPLAY = [
  { key: "comunidade", label: "Comunidade", Icon: Users, color: "#2B6EE8" },
  { key: "premioTrabalhador", label: "Prêmio Trabalhador", Icon: Gift, color: "#9B59B6" },
  { key: "premioTomador", label: "Prêmio Tomador", Icon: Star, color: "#E84040" },
  { key: "padrinho", label: "Padrinho/Madrinha", Icon: Heart, color: "#0DB87E" },
] as const;

const GerenciarPage = () => {
  const navigate = useNavigate();
  const t = useTheme();
  const user = useCurrentUser();
  const [periodo, setPeriodo] = useState<Periodo>("mes");
  const [activeTab, setActiveTab] = useState<TransactionType>("entrada");
  const [customStart, setCustomStart] = useState<Date | undefined>();
  const [customEnd, setCustomEnd] = useState<Date | undefined>();
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [draftStart, setDraftStart] = useState<string>("");
  const [draftEnd, setDraftEnd] = useState<string>("");
  const [dbTransactions, setDbTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [pixModalOpen, setPixModalOpen] = useState(false);
  const [referralSummary, setReferralSummary] = useState<{
    has_pix_key?: boolean;
    possui_chave_pix: boolean;
    chave_pix?: string | null;
    chave_pix_atual: string | null;
    tipo_chave_pix: string | null;
    possui_mercadopago?: boolean;
    mp_connected?: boolean;
    total_contingenciado: number;
    total_aguardando_auditoria?: number;
    total_pendente_repasse?: number;
    total_pago?: number;
    proxima_data_repasse?: string | null;
  } | null>(null);

  const reloadReferralSummary = async (uid: string) => {
    try {
      const { data } = await supabase.rpc("obter_resumo_financeiro_apadrinhamento", {
        p_padrinho_id: uid,
      });
      if (data) {
        setReferralSummary(data as any);
      }
    } catch (e) {
      console.warn("[GerenciarPage] Falha ao consultar resumo apadrinhamento:", e);
    }
  };

  useEffect(() => {
    if (!user.isLoading && user.role === "tomador") setActiveTab("saida");
  }, [user.isLoading, user.role]);

  useEffect(() => {
    if (!user.uid) return;

    const fetchAllData = async () => {
      setLoading(true);
      try {
        // 1. Fetch orders (Ambulantes — Tomador e Prestador)
        const { data: pedidos, error: errPed } = await supabase
          .from('pedidos')
          .select('*')
          .or(`prestador_id.eq.${user.uid},tomador_id.eq.${user.uid}`);

        // 2. Fetch diarista cleanings (Tomador e Diarista)
        const { data: cleanings, error: errClean } = await supabase
          .from('diarista_agendamentos')
          .select('*')
          .or(`diarista_id.eq.${user.uid},tomador_id.eq.${user.uid}`);

        // 3. Fetch mototaxi rides, carro rides, pizza orders & adega orders
        const [
          { data: rides, error: errRides },
          { data: carroRides, error: errCarroRides },
          { data: pizzaOrders, error: errPizzaOrders },
          { data: adegaOrders, error: errAdegaOrders },
        ] = await Promise.all([
          supabase
            .from('mototaxi_corridas')
            .select('*')
            .or(`prestador_id.eq.${user.uid},tomador_id.eq.${user.uid}`),
          supabase
            .from('carro_corridas')
            .select('*')
            .or(`prestador_id.eq.${user.uid},tomador_id.eq.${user.uid}`),
          supabase
            .from('pizza_pedidos')
            .select('*')
            .or(`prestador_id.eq.${user.uid},tomador_id.eq.${user.uid},entregador_user_id.eq.${user.uid}`),
          supabase
            .from('adega_pedidos')
            .select('*')
            .or(`prestador_id.eq.${user.uid},tomador_id.eq.${user.uid},entregador_user_id.eq.${user.uid}`),
        ]);

        // Ledger financeiro enriquecido por JOIN seguro no banco (inclui Pizzas e Adegas).
        const paymentHistory = await fetchUserPaymentHistory().catch(() => []);
        await reloadReferralSummary(user.uid);

        const list: Transaction[] = [];

        // Add settled/active payments from canonical pagamentos_split ledger (Mototáxi, Carros, Ambulantes, Diaristas)
        const visiblePaymentHistory = deduplicatePaymentHistory(paymentHistory);
        const paidServiceIds = new Set(visiblePaymentHistory.map((payment) => payment.service_id));
        visiblePaymentHistory.forEach((payment) => {
          const transaction = paymentToTransaction(payment);
          list.push(transaction);

          // Only emit Split ledger rows for confirmed/settled payments (never fabricated locally!)
          if (payment.participant_role === 'prestador' && isSettledPaymentStatus(payment.payment_status)) {
            const splitDate = payment.paid_at;
            const shortId = payment.service_id ? ` · #${String(payment.service_id).slice(0, 8).toUpperCase()}` : "";
            list.push(
              { id: `${payment.payment_id}-split-comunidade`, type: 'split', date: splitDate, description: `Split UBT - Comunidade${shortId}`, amount: Number(payment.entity_amount), status: 'confirmed', splitDestino: 'comunidade', splitPercent: 0.5, transactionId: payment.transaction_id, serviceId: payment.service_id },
              { id: `${payment.payment_id}-split-trabalhador`, type: 'split', date: splitDate, description: `Split UBT - Prêmio Trabalhador${shortId}`, amount: Number(payment.prize_worker_amount), status: 'confirmed', splitDestino: 'premioTrabalhador', splitPercent: 0.5, transactionId: payment.transaction_id, serviceId: payment.service_id },
              { id: `${payment.payment_id}-split-tomador`, type: 'split', date: splitDate, description: `Split UBT - Prêmio Tomador${shortId}`, amount: Number(payment.prize_consumer_amount), status: 'confirmed', splitDestino: 'premioTomador', splitPercent: 0.5, transactionId: payment.transaction_id, serviceId: payment.service_id },
              { id: `${payment.payment_id}-split-padrinho`, type: 'split', date: splitDate, description: `Split UBT - Padrinhos${shortId}`, amount: Number(payment.godparent_amount), status: 'confirmed', splitDestino: 'padrinho', splitPercent: 1, transactionId: payment.transaction_id, serviceId: payment.service_id }
            );
          }
        });

        // Keep unpaid/in-progress Diaristas bookings visible for both Tomador and Diarista without duplicating ledger rows or fabricating splits
        if (cleanings && !errClean) {
          cleanings
            .filter((c) => !paidServiceIds.has(c.id) && !String(c.status || '').startsWith('cancelled'))
            .forEach((c) => {
              const dateStr = c.created_at || (c.data ? `${c.data}T${c.hora || '08:00'}:00` : new Date().toISOString());
              const shortId = c.id ? ` · #${String(c.id).slice(0, 8).toUpperCase()}` : "";
              const loc = typeof c.local === "string" ? (() => { try { return JSON.parse(c.local); } catch { return { endereco: c.local }; } })() : c.local;
              list.push({
                id: c.id,
                type: c.tomador_id === user.uid ? 'saida' : 'entrada',
                date: dateStr,
                description: `Diária Diaristas UBT${shortId}`,
                amount: Number(c.valor_total || 0),
                status: c.status === 'paid' ? 'confirmed' : 'pending',
                serviceId: c.id,
                serviceType: 'diarista',
                destination: loc?.endereco || undefined,
                paymentMethod: c.payment_method || undefined,
              });
            });
        }

        // Keep unpaid/in-progress Ambulantes orders visible without duplicating settled ledger rows or fabricating splits
        if (pedidos && !errPed) {
          pedidos
            .filter((p) => !paidServiceIds.has(p.id) && p.status !== 'cancelled')
            .forEach((p) => {
              const shortId = p.id ? ` · #${String(p.id).slice(0, 8).toUpperCase()}` : "";
              list.push({
                id: p.id,
                type: p.tomador_id === user.uid ? 'saida' : 'entrada',
                date: p.created_at,
                description: `Pedido Ambulantes UBT${shortId}`,
                amount: Number(p.total || 0),
                status: p.status === 'paid' ? 'confirmed' : 'pending',
                serviceId: p.id,
                serviceType: 'ambulante',
                destination: p.delivery_address || (p.modalidade === 'retirada' || p.modalidade === 'local_fixo' ? 'Retirada no ponto' : undefined),
                paymentMethod: p.payment_method || undefined,
              });
            });
        }

        // Keep unpaid/in-progress rides visible without duplicating ledger rows or polluting with cancelled rides.
        if (rides && !errRides) {
          rides
            .filter((r) => !paidServiceIds.has(r.id) && r.status !== 'cancelled')
            .forEach(r => {
              const statusMapped = r.status === 'paid' ? 'confirmed' : 'pending';
              const price = Number(r.final_price || r.estimated_price);
              const shortId = r.id ? ` · #${String(r.id).slice(0, 8).toUpperCase()}` : "";

              list.push({
                id: r.id,
                type: r.tomador_id === user.uid ? 'saida' : 'entrada',
                date: r.created_at,
                description: `${r.type === 'entrega' ? 'Entrega Mototáxi UBT' : 'Corrida Mototáxi UBT'}${shortId}`,
                amount: price,
                status: statusMapped,
                serviceId: r.id,
                serviceType: 'mototaxi',
                origin: r.origin?.address,
                destination: r.destination?.address,
                paymentMethod: r.payment_method,
                durationMin: r.duration_min,
                distanceKm: Number(r.distance_km || 0)
              });
            });
        }

        if (carroRides && !errCarroRides) {
          carroRides
            .filter((r) => !paidServiceIds.has(r.id) && r.status !== 'cancelled')
            .forEach(r => {
              const statusMapped = r.status === 'paid' ? 'confirmed' : 'pending';
              const price = Number(r.final_price || r.estimated_price);
              const shortId = r.id ? ` · #${String(r.id).slice(0, 8).toUpperCase()}` : "";

              list.push({
                id: r.id,
                type: r.tomador_id === user.uid ? 'saida' : 'entrada',
                date: r.created_at,
                description: `${r.type === 'entrega' ? 'Entrega Carros UBT' : 'Corrida Carros UBT'}${shortId}`,
                amount: price,
                status: statusMapped,
                serviceId: r.id,
                serviceType: 'carro',
                origin: r.origin?.address,
                destination: r.destination?.address,
                paymentMethod: r.payment_method,
                durationMin: r.duration_min,
                distanceKm: Number(r.distance_km || 0)
              });
            });
        }

        // Pedidos de Pizzas (Tomador, Loja e Entregador Delivery)
        if (pizzaOrders && !errPizzaOrders) {
          pizzaOrders
            .filter((p: any) => p.status !== 'cancelled')
            .forEach((p: any) => {
              const shortId = p.id ? `#${String(p.id).slice(0, 8).toUpperCase()}` : "";
              const isDriverOfOrder =
                p.entregador_user_id === user.uid &&
                p.prestador_id !== user.uid &&
                p.tomador_id !== user.uid;

              if (isDriverOfOrder) {
                const st = String(p.status || '').toLowerCase();
                const assignSt = String(p.entregador_assignment_status || '').toLowerCase();
                const isDelivered =
                  st === 'completed' || st === 'delivered' || assignSt === 'delivered';
                const freteAmount = Number(p.entregador_frete_valor ?? p.taxa_entrega ?? 0);
                if (isDelivered && freteAmount > 0) {
                  list.push({
                    id: `delivery-pizza-${p.id}`,
                    type: 'entrada',
                    date: p.updated_at || p.created_at,
                    description: shortId ? `Entrega Pizzas · Pedido ${shortId}` : 'Entrega Pizzas',
                    amount: freteAmount,
                    status: 'confirmed',
                    serviceId: p.id,
                    serviceType: 'pizza',
                    destination: p.endereco_entrega || undefined,
                    paymentMethod: p.payment_method || 'frete',
                  });
                }
                return;
              }

              if (paidServiceIds.has(p.id)) return;
              const isPaidOrder = String(p.payment_status || '').toLowerCase() === 'paid';
              list.push({
                id: p.id,
                type: p.tomador_id === user.uid ? 'saida' : 'entrada',
                date: p.updated_at || p.created_at,
                description: shortId ? `Pizzas · Pedido ${shortId}` : 'Pizzas · Pedido',
                amount: Number(p.total || 0),
                status: isPaidOrder ? 'confirmed' : 'pending',
                serviceId: p.id,
                serviceType: 'pizza',
                destination: p.endereco_entrega || (p.modalidade === 'retirada' ? 'Retirada no balcão' : undefined),
                paymentMethod: p.payment_method || undefined,
              });
            });
        }

        // Pedidos de Adegas (Tomador, Loja e Entregador Delivery)
        if (adegaOrders && !errAdegaOrders) {
          adegaOrders
            .filter((a: any) => a.status !== 'cancelled')
            .forEach((a: any) => {
              const shortId = a.id ? `#${String(a.id).slice(0, 8).toUpperCase()}` : "";
              const isDriverOfOrder =
                a.entregador_user_id === user.uid &&
                a.prestador_id !== user.uid &&
                a.tomador_id !== user.uid;

              if (isDriverOfOrder) {
                const st = String(a.status || '').toLowerCase();
                const assignSt = String(a.entregador_assignment_status || '').toLowerCase();
                const isDelivered =
                  st === 'completed' || st === 'delivered' || assignSt === 'delivered';
                const freteAmount = Number(a.entregador_frete_valor ?? a.taxa_entrega ?? 0);
                if (isDelivered && freteAmount > 0) {
                  list.push({
                    id: `delivery-adega-${a.id}`,
                    type: 'entrada',
                    date: a.updated_at || a.created_at,
                    description: shortId ? `Entrega Adegas · Pedido ${shortId}` : 'Entrega Adegas',
                    amount: freteAmount,
                    status: 'confirmed',
                    serviceId: a.id,
                    serviceType: 'adega',
                    destination: a.endereco_entrega || undefined,
                    paymentMethod: a.payment_method || 'frete',
                  });
                }
                return;
              }

              if (paidServiceIds.has(a.id)) return;
              const isPaidOrder = String(a.payment_status || '').toLowerCase() === 'paid';
              list.push({
                id: a.id,
                type: a.tomador_id === user.uid ? 'saida' : 'entrada',
                date: a.updated_at || a.created_at,
                description: shortId ? `Adegas · Pedido ${shortId}` : 'Adegas · Pedido',
                amount: Number(a.total || 0),
                status: isPaidOrder ? 'confirmed' : 'pending',
                serviceId: a.id,
                serviceType: 'adega',
                destination: a.endereco_entrega || (a.modalidade === 'retirada' ? 'Retirada no balcão' : undefined),
                paymentMethod: a.payment_method || undefined,
              });
            });
        }

        setDbTransactions(list);
      } catch (err) {
        console.error('Error fetching transactions:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchAllData();
  }, [user.uid]);

  const filtered = useMemo(
    () => filterByPeriod(dbTransactions, periodo, customStart, customEnd),
    [dbTransactions, periodo, customStart, customEnd],
  );
  const entradas = sumByType(filtered, "entrada");
  const saidas = sumByType(filtered, "saida");
  const saldo = entradas - saidas;
  const contribuicoes = sumByType(filtered, "split");

  const counts = {
    entrada: filtered.filter((t) => t.type === "entrada").length,
    saida: filtered.filter((t) => t.type === "saida").length,
    split: filtered.filter((t) => t.type === "split").length,
    sorteio: filtered.filter((t) => t.type === "sorteio").length,
  };

  const tabTxs = filtered
    .filter((tx) => tx.type === activeTab)
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const grouped = groupByDay(tabTxs);
  const sortedDays = Object.keys(grouped).sort(
    (a, b) => new Date(b).getTime() - new Date(a).getTime(),
  );

  const splitTotals = SPLIT_DISPLAY.reduce(
    (acc, s) => {
      acc[s.key] = filtered
        .filter(
          (tr) =>
            tr.type === "split" &&
            tr.splitDestino === s.key &&
            tr.status === "confirmed",
        )
        .reduce((a, tr) => a + tr.amount, 0);
      return acc;
    },
    {} as Record<string, number>,
  );

  const participacoes = dbTransactions.filter(
    (tr) => tr.type === "sorteio" && tr.sorteioStatus === "participando",
  ).length;

  const periodLabel = (p: Periodo) =>
    p === "dia" ? "Hoje" : p === "semana" ? "7 dias" : p === "mes" ? "30 dias" : "Intervalo";

  const applyCustom = () => {
    if (draftStart && draftEnd) {
      setCustomStart(new Date(draftStart + "T00:00:00"));
      setCustomEnd(new Date(draftEnd + "T23:59:59"));
      setPeriodo("custom");
    }
    setShowDatePicker(false);
  };

  if (loading) {
    return (
      <div style={{ background: t.bg, minHeight: "100svh", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <p style={{ fontFamily: "Syne", fontSize: 18, color: t.text }}>Carregando dados financeiros...</p>
      </div>
    );
  }

  return (
    <div
      style={{
        background: t.bg,
        minHeight: "100svh",
        display: "flex",
        flexDirection: "column",
        paddingBottom: 96,
        overflow: "hidden",
      }}
    >
      {/* Header */}
      <div
        className="pt-12 pt-[calc(3rem+env(safe-area-inset-top))] px-6"
        style={{
          flexShrink: 0,
          background: t.bg,
          zIndex: 10,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <h1 style={{ fontFamily: "Syne", fontSize: 22, fontWeight: 700, color: t.text, margin: 0 }}>
            Gerenciar
          </h1>
          <button
            type="button"
            onClick={() => setShowDatePicker(true)}
            style={{ background: "none", border: "none", cursor: "pointer", padding: 4, display: "flex" }}
            aria-label="Filtros"
          >
            <SlidersHorizontal size={20} color={t.subtle} />
          </button>
        </div>

        {/* Chips */}
        <div
          style={{
            display: "flex",
            gap: 8,
            overflowX: "auto",
            paddingBottom: 8,
            marginTop: 14,
            scrollbarWidth: "none",
          }}
          className="no-scrollbar"
        >
          {(["dia", "semana", "mes", "custom"] as Periodo[]).map((p) => {
            const active = periodo === p;
            return (
              <button
                key={p}
                type="button"
                onClick={() => {
                  if (p === "custom") {
                    setShowDatePicker(true);
                  } else {
                    setPeriodo(p);
                  }
                }}
                style={{
                  padding: "7px 18px",
                  borderRadius: 999,
                  flexShrink: 0,
                  cursor: "pointer",
                  fontFamily: "DM Sans",
                  fontSize: 13,
                  fontWeight: active ? 600 : 400,
                  background: active ? GREEN : t.surface,
                  color: active ? "#fff" : t.subtle,
                  border: active ? "none" : `1px solid ${t.border}`,
                }}
              >
                {periodLabel(p)}
              </button>
            );
          })}
        </div>

        {/* Resumo Financeiro de Apadrinhamento (Zero Atrito — Chave Pix + Auditoria Dia 15) */}
        {user.uid &&
          referralSummary &&
          (() => {
            const hasPixKey = Boolean(
              referralSummary.has_pix_key ?? referralSummary.possui_chave_pix,
            );
            const totalContingenciado = Number(referralSummary.total_contingenciado || 0);
            const totalAuditoria = Number(referralSummary.total_aguardando_auditoria || 0);
            const totalPendente = Number(referralSummary.total_pendente_repasse || 0);
            const totalPago = Number(referralSummary.total_pago || 0);
            const proximaData = formatPayoutDateBr(referralSummary.proxima_data_repasse);

            if (
              hasPixKey &&
              totalContingenciado <= 0 &&
              totalAuditoria <= 0 &&
              totalPendente <= 0 &&
              totalPago <= 0
            ) {
              return null;
            }

            return (
              <div
                data-testid="gerenciar-pix-referral-summary"
                style={{
                  marginTop: 14,
                  padding: "16px",
                  borderRadius: 16,
                  background: "#121215",
                  border: "1px solid rgba(0,230,118,0.35)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 12,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <span style={{ fontFamily: "Syne", fontSize: 14, fontWeight: 700, color: "#FFFFFF" }}>
                    Ganhos com Seu link UBT · Repasse Dia 15
                  </span>
                  {hasPixKey ? (
                    <button
                      type="button"
                      onClick={() => setPixModalOpen(true)}
                      style={{
                        fontFamily: "DM Sans",
                        fontSize: 11,
                        fontWeight: 600,
                        color: "#00E676",
                        background: "rgba(0,230,118,0.1)",
                        border: "1px solid rgba(0,230,118,0.3)",
                        borderRadius: 999,
                        padding: "3px 10px",
                        cursor: "pointer",
                      }}
                    >
                      Pix: {referralSummary.chave_pix_atual || "Cadastrada"} · Editar
                    </button>
                  ) : (
                    <span
                      style={{
                        fontFamily: "DM Sans",
                        fontSize: 11,
                        fontWeight: 700,
                        color: "#FBBF24",
                        background: "rgba(251,191,36,0.12)",
                        border: "1px solid rgba(251,191,36,0.3)",
                        borderRadius: 999,
                        padding: "3px 10px",
                      }}
                    >
                      Chave Pix pendente
                    </span>
                  )}
                </div>

                {/* 4 estados claros do ledger de apadrinhamento */}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: 8,
                  }}
                >
                  <div
                    style={{
                      padding: "10px 12px",
                      borderRadius: 12,
                      background: "#09090B",
                      border: "1px solid rgba(251,191,36,0.25)",
                    }}
                  >
                    <p style={{ fontFamily: "DM Sans", fontSize: 11, color: "#A1A1AA", margin: 0 }}>
                      Reservado (sem Chave Pix)
                    </p>
                    <p
                      style={{
                        fontFamily: "Syne",
                        fontSize: 15,
                        fontWeight: 700,
                        color: totalContingenciado > 0 ? "#FBBF24" : "#E4E4E7",
                        margin: "4px 0 0",
                      }}
                    >
                      R$ {formatBRLNumber(totalContingenciado)}
                    </p>
                  </div>

                  <div
                    style={{
                      padding: "10px 12px",
                      borderRadius: 12,
                      background: "#09090B",
                      border: "1px solid rgba(56,189,248,0.28)",
                    }}
                  >
                    <p style={{ fontFamily: "DM Sans", fontSize: 11, color: "#A1A1AA", margin: 0 }}>
                      Em Auditoria Financeira (dia 15)
                    </p>
                    <p
                      style={{
                        fontFamily: "Syne",
                        fontSize: 15,
                        fontWeight: 700,
                        color: totalAuditoria > 0 ? "#38BDF8" : "#E4E4E7",
                        margin: "4px 0 0",
                      }}
                    >
                      R$ {formatBRLNumber(totalAuditoria)}
                    </p>
                  </div>

                  <div
                    style={{
                      padding: "10px 12px",
                      borderRadius: 12,
                      background: "#09090B",
                      border: "1px solid rgba(0,230,118,0.25)",
                    }}
                  >
                    <p style={{ fontFamily: "DM Sans", fontSize: 11, color: "#A1A1AA", margin: 0 }}>
                      Previsto para o Dia 15
                    </p>
                    <p
                      style={{
                        fontFamily: "Syne",
                        fontSize: 15,
                        fontWeight: 700,
                        color: "#00E676",
                        margin: "4px 0 0",
                      }}
                    >
                      R$ {formatBRLNumber(totalPendente)}
                    </p>
                    {proximaData && (
                      <p style={{ fontFamily: "DM Sans", fontSize: 10, color: "#71717A", margin: "2px 0 0" }}>
                        Previsto: {proximaData}
                      </p>
                    )}
                  </div>

                  <div
                    style={{
                      padding: "10px 12px",
                      borderRadius: 12,
                      background: "#09090B",
                      border: "1px solid #27272A",
                    }}
                  >
                    <p style={{ fontFamily: "DM Sans", fontSize: 11, color: "#A1A1AA", margin: 0 }}>
                      Já Recebido
                    </p>
                    <p
                      style={{
                        fontFamily: "Syne",
                        fontSize: 15,
                        fontWeight: 700,
                        color: "#FFFFFF",
                        margin: "4px 0 0",
                      }}
                    >
                      R$ {formatBRLNumber(totalPago)}
                    </p>
                  </div>
                </div>

                {totalAuditoria > 0 && (
                  <p
                    data-testid="gerenciar-audit-explanation"
                    style={{
                      fontFamily: "DM Sans",
                      fontSize: 12,
                      color: "#BAE6FD",
                      background: "rgba(56,189,248,0.08)",
                      border: "1px solid rgba(56,189,248,0.25)",
                      borderRadius: 10,
                      padding: "8px 10px",
                      margin: 0,
                      lineHeight: 1.45,
                    }}
                  >
                    Sua Chave Pix foi cadastrada e R$ {formatBRLNumber(totalAuditoria)} está em conferência pelo time financeiro para liberação no fechamento do dia 15{proximaData ? ` (${proximaData})` : ""}.
                  </p>
                )}

                {(!hasPixKey || totalContingenciado > 0) && (
                  <>
                    <p style={{ fontFamily: "DM Sans", fontSize: 12.5, color: "#A1A1AA", margin: 0, lineHeight: 1.45 }}>
                      {totalContingenciado > 0
                        ? `Você possui R$ ${formatBRLNumber(totalContingenciado)} em comissões reservadas com segurança. Cadastre sua Chave Pix para enviar o saldo para auditoria financeira e receber no dia 15.`
                        : "Cadastre sua Chave Pix (CPF/CNPJ) para receber seus ganhos do Seu link UBT todo dia 15 — sem precisar criar conta bancária nova."}
                    </p>
                    <button
                      type="button"
                      onClick={() => setPixModalOpen(true)}
                      style={{
                        width: "100%",
                        padding: "11px 14px",
                        borderRadius: 12,
                        background: "#00E676",
                        color: "#09090B",
                        border: "none",
                        fontFamily: "Syne",
                        fontSize: 12.5,
                        fontWeight: 800,
                        textTransform: "uppercase",
                        letterSpacing: "0.5px",
                        cursor: "pointer",
                      }}
                    >
                      Cadastrar Chave Pix
                    </button>
                  </>
                )}
              </div>
            );
          })()}

        {/* Summary grid */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: 10,
            marginTop: 14,
          }}
        >
          <SummaryCard label="Entradas" value={entradas} Icon={TrendingUp} color="#0DB87E" />
          <SummaryCard label="Saídas" value={saidas} Icon={TrendingDown} color="#E84040" />
          <SummaryCard label="Saldo líquido" value={saldo} Icon={Wallet} color="#2B6EE8" negative />
          <SummaryCard label="Via split" value={contribuicoes} Icon={Heart} color="#9B59B6" />
        </div>

        <MiniBars border={t.border} transactions={dbTransactions} />


        {/* Tabs */}
        <div
          style={{
            display: "flex",
            gap: 0,
            marginTop: 12,
            borderBottom: `1px solid ${t.border}`,
          }}
        >
          {TAB_META.map((tab) => {
            const active = activeTab === tab.key;
            const Icon = tab.Icon;
            const count = counts[tab.key];
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                style={{
                  flex: 1,
                  padding: "8px 0 12px",
                  background: "none",
                  border: "none",
                  cursor: "pointer",
                  position: "relative",
                  textAlign: "center",
                  color: active ? GREEN : t.muted,
                  fontFamily: "DM Sans",
                  fontSize: 13,
                  fontWeight: active ? 600 : 400,
                }}
              >
                <div style={{ position: "relative", display: "inline-flex" }}>
                  <Icon size={16} />
                  {count > 0 && (
                    <span
                      style={{
                        position: "absolute",
                        top: -6,
                        right: -12,
                        fontFamily: "DM Sans",
                        fontSize: 9,
                        color: GREEN,
                        background: "rgba(13,184,126,0.12)",
                        borderRadius: 999,
                        padding: "1px 5px",
                      }}
                    >
                      {count}
                    </span>
                  )}
                </div>
                <div style={{ marginTop: 3 }}>{tab.label}</div>
                {active && (
                  <div
                    style={{
                      position: "absolute",
                      bottom: -1,
                      left: 0,
                      right: 0,
                      height: 2,
                      background: GREEN,
                    }}
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* List */}
      <div style={{ flex: 1, overflowY: "auto", padding: "16px 24px 24px" }}>
        {/* Split totals */}
        {activeTab === "split" && tabTxs.length > 0 && (
          <div
            style={{
              background: t.surface,
              borderRadius: 14,
              padding: 16,
              marginBottom: 16,
              border: `1px solid ${t.border}`,
            }}
          >
            <p
              style={{
                fontFamily: "DM Sans",
                fontSize: 13,
                fontWeight: 600,
                color: t.text,
                margin: 0,
                marginBottom: 12,
              }}
            >
              Suas contribuições no período
            </p>
            {SPLIT_DISPLAY.map((s) => {
              const Icon = s.Icon;
              return (
                <div
                  key={s.key}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "6px 0",
                  }}
                >
                  <Icon size={14} color={s.color} />
                  <span style={{ fontFamily: "DM Sans", fontSize: 13, color: t.text, flex: 1 }}>
                    {s.label}
                  </span>
                  <span
                    style={{
                      fontFamily: "DM Sans",
                      fontSize: 13,
                      fontWeight: 600,
                      color: s.color,
                    }}
                  >
                    R$ {formatBRLNumber(splitTotals[s.key] || 0)}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {/* Sorteio next card */}
        {activeTab === "sorteio" && (
          <div
            style={{
              background: t.isDark
                ? "linear-gradient(135deg,#0B1B3E,#1C3261)"
                : "linear-gradient(135deg,#E6FAF4,#F0FFF9)",
              border: "1px solid rgba(13,184,126,0.30)",
              borderRadius: 16,
              padding: 20,
              marginBottom: 20,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <Trophy size={28} color="#F5A623" />
              <div style={{ flex: 1, textAlign: "right" }}>
                <p style={{ fontFamily: "DM Sans", fontSize: 12, color: t.muted, margin: 0 }}>
                  Próximo sorteio
                </p>
                <p
                  style={{
                    fontFamily: "Syne",
                    fontSize: 20,
                    fontWeight: 700,
                    color: t.text,
                    margin: 0,
                  }}
                >
                  01/05/2025
                </p>
              </div>
            </div>
            <div style={{ marginTop: 14 }}>
              <p style={{ fontFamily: "DM Sans", fontSize: 13, color: t.subtle, margin: 0, marginBottom: 6 }}>
                Suas participações: {participacoes}
              </p>
              <div
                style={{
                  background: t.border,
                  height: 6,
                  borderRadius: 999,
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    width: `${Math.min(participacoes * 10, 100)}%`,
                    height: "100%",
                    background: GREEN,
                  }}
                />
              </div>
            </div>
            <p
              style={{
                fontFamily: "Syne",
                fontSize: 24,
                fontWeight: 800,
                color: GREEN,
                textAlign: "center",
                margin: 0,
                marginTop: 14,
              }}
            >
              R$ 10.000
            </p>
          </div>
        )}

        {tabTxs.length === 0 ? (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              height: "100%",
              gap: 12,
              paddingTop: 60,
            }}
          >
            <FileX size={48} color={t.muted} />
            <p style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 700, color: t.text, margin: 0 }}>
              Nenhuma transação
            </p>
            <p style={{ fontFamily: "DM Sans", fontSize: 14, color: t.subtle, margin: 0 }}>
              Tente selecionar um período maior.
            </p>
          </div>
        ) : (
          sortedDays.map((day, idx) => (
            <div key={day}>
              <p
                style={{
                  fontFamily: "DM Sans",
                  fontSize: 12,
                  fontWeight: 600,
                  color: t.muted,
                  textTransform: "uppercase",
                  letterSpacing: "1px",
                  marginTop: idx === 0 ? 0 : 20,
                  marginBottom: 8,
                }}
              >
                {formatDayLabel(grouped[day][0].date)}
              </p>
              {grouped[day].map((tx: Transaction) => (
                <TransactionCard
                  key={tx.id}
                  tx={tx}
                  onClick={() => navigate(`/app/gerenciar/transacao/${tx.id}`)}
                />
              ))}
            </div>
          ))
        )}
      </div>



      {/* Date picker sheet */}
      <BottomSheet open={showDatePicker} onClose={() => setShowDatePicker(false)}>
        <h3 style={{ fontFamily: "Syne", fontSize: 18, fontWeight: 700, color: t.text, margin: 0 }}>
          Selecionar período
        </h3>
        <div style={{ marginTop: 20 }}>
          <label style={{ fontFamily: "DM Sans", fontSize: 12, fontWeight: 600, color: t.muted }}>
            De
          </label>
          <input
            type="date"
            value={draftStart}
            onChange={(e) => setDraftStart(e.target.value)}
            style={{
              width: "100%",
              marginTop: 6,
              padding: "12px 14px",
              borderRadius: 12,
              background: t.inputBg,
              border: `1px solid ${t.inputBdr}`,
              color: t.text,
              fontFamily: "DM Sans",
              fontSize: 14,
            }}
          />
        </div>
        <div style={{ marginTop: 12 }}>
          <label style={{ fontFamily: "DM Sans", fontSize: 12, fontWeight: 600, color: t.muted }}>
            Até
          </label>
          <input
            type="date"
            value={draftEnd}
            onChange={(e) => setDraftEnd(e.target.value)}
            style={{
              width: "100%",
              marginTop: 6,
              padding: "12px 14px",
              borderRadius: 12,
              background: t.inputBg,
              border: `1px solid ${t.inputBdr}`,
              color: t.text,
              fontFamily: "DM Sans",
              fontSize: 14,
            }}
          />
        </div>
        <button
          type="button"
          onClick={applyCustom}
          style={{
            marginTop: 20,
            width: "100%",
            padding: "14px 0",
            borderRadius: 12,
            background: GREEN,
            color: "#fff",
            border: "none",
            fontFamily: "DM Sans",
            fontSize: 15,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          Aplicar
        </button>
        <button
          type="button"
          onClick={() => {
            setShowDatePicker(false);
            if (periodo === "custom") setPeriodo("mes");
          }}
          style={{
            marginTop: 8,
            width: "100%",
            padding: "14px 0",
            borderRadius: 12,
            background: "transparent",
            color: t.subtle,
            border: `1px solid ${t.border}`,
            fontFamily: "DM Sans",
            fontSize: 15,
            cursor: "pointer",
          }}
        >
          Cancelar
        </button>
      </BottomSheet>

      <PixKeyQuickModal
        isOpen={pixModalOpen}
        onClose={() => setPixModalOpen(false)}
        initialPixKey={referralSummary?.chave_pix || undefined}
        initialPixKeyType={referralSummary?.tipo_chave_pix || undefined}
        onSaved={() => {
          if (user.uid) {
            void reloadReferralSummary(user.uid);
          }
        }}
      />
    </div>
  );
};

export default GerenciarPage;
