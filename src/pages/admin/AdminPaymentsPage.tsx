import { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Search, CreditCard, ArrowRight, RefreshCw, QrCode, Banknote, CircleHelp } from "lucide-react";
import { Card, PageTitle, Pill } from "@/components/admin/ui";
import { useAdminToast } from "@/components/admin/AdminToast";
import { useTableSort } from "@/hooks/useTableSort";
import { SortableTableHeader } from "@/components/admin/SortableTableHeader";
import { supabase } from "@/lib/supabase";

interface PaymentRecord {
  id: string;
  transaction_id: string;
  service_type: string;
  service_id: string;
  total_amount: number;
  provider_amount: number;
  ubt_amount: number;
  status: string;
  payment_method: string;
  created_at: string;
}

type PaymentMethodKey = "pix" | "card" | "cash" | "unknown";

const normalizePaymentMethod = (value: unknown): PaymentMethodKey => {
  const method = String(value || "").trim().toLowerCase();
  if (method.includes("pix")) return "pix";
  if (["card", "cartao", "cartão", "credit_card", "credit", "master", "visa"].some((token) => method.includes(token))) return "card";
  if (["cash", "dinheiro", "por_fora", "por fora", "outside", "manual"].some((token) => method.includes(token))) return "cash";
  return "unknown";
};

const paymentMethodLabel = (method: PaymentMethodKey) => ({
  pix: "Pix",
  card: "Cartão",
  cash: "Dinheiro / Por Fora",
  unknown: "Não informado",
}[method]);

const PaymentMethodBadge = ({ method }: { method: string }) => {
  const normalized = normalizePaymentMethod(method);
  const iconClass = normalized === "pix" ? "text-emerald-400" : normalized === "card" ? "text-purple-400" : normalized === "cash" ? "text-amber-400" : "text-zinc-500";
  const Icon = normalized === "pix" ? QrCode : normalized === "card" ? CreditCard : normalized === "cash" ? Banknote : CircleHelp;
  return (
    <span className="inline-flex items-center gap-1 font-semibold text-xs text-zinc-200">
      <Icon size={13} className={iconClass} /> {paymentMethodLabel(normalized)}
    </span>
  );
};

const serviceTypeLabel = (serviceType?: string | null): string => {
  const s = String(serviceType || "").toLowerCase().trim();
  if (s === "carro") return "Carros";
  if (s === "mototaxi") return "Mototáxi";
  if (s === "diarista") return "Diaristas";
  if (s === "ambulante") return "Ambulantes";
  if (s === "coco") return "Côco & Cia";
  return serviceType || "Geral";
};

const PAGE_SIZE = 10;

export default function AdminPaymentsPage() {
  const navigate = useNavigate();
  const toast = useAdminToast();
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [serviceFilter, setServiceFilter] = useState("all");
  const [paymentMethodFilter, setPaymentMethodFilter] = useState("all");
  const [page, setPage] = useState(0);

  const fetchPayments = async () => {
    try {
      setLoading(true);
      const rpcRes = await (supabase as any).rpc("admin_list_financial_transactions");
      if (!rpcRes.error && Array.isArray(rpcRes.data)) {
        const mapped: PaymentRecord[] = (rpcRes.data as any[]).map((d) => ({
          id: d.id,
          transaction_id: d.transaction_id,
          service_type: d.service_type || "mototaxi",
          service_id: d.service_id,
          total_amount: Number(d.total_amount || 0),
          provider_amount: Number(d.provider_amount || 0),
          ubt_amount: Number(d.ubt_amount || 0),
          status: d.status,
          payment_method: String(d.payment_method || "unknown"),
          created_at: d.created_at,
        }));
        setPayments(mapped);
        return;
      }

      const [splitResult, transactionResult] = await Promise.all([
        supabase
          .from("pagamentos_split")
          .select("id, transaction_id, service_type, service_id, total_amount, ubt_amount, provider_amount, status, payment_method, created_at")
          .order("created_at", { ascending: false }),
        supabase.from("payments").select("*"),
      ]);

      if (splitResult.error) throw splitResult.error;
      const data = splitResult.data;
      if (data) {
        const transactionMethods = new Map<string, unknown>();
        if (transactionResult.error) {
          console.warn("Não foi possível enriquecer métodos pela tabela payments:", transactionResult.error.message);
        } else {
          (transactionResult.data || []).forEach((transaction: any) => {
            const method = transaction.payment_method ?? transaction.payment_method_id ?? transaction.method;
            const metadata = transaction.metadata && typeof transaction.metadata === "object" ? transaction.metadata : {};
            [
              transaction.service_id,
              metadata.service_id,
              transaction.transaction_id,
              transaction.external_reference,
              transaction.gateway_payment_id,
            ].filter(Boolean).forEach((key) => transactionMethods.set(String(key), method));
          });
        }

        const mototaxiIds = data
          .filter((row) => (row.service_type || "mototaxi") === "mototaxi")
          .map((row) => row.service_id)
          .filter(Boolean);
        const carroIds = data
          .filter((row) => row.service_type === "carro")
          .map((row) => row.service_id)
          .filter(Boolean);
        const ambulanteIds = data
          .filter((row) => row.service_type === "ambulante")
          .map((row) => row.service_id)
          .filter(Boolean);
        const diaristaIds = data
          .filter((row) => row.service_type === "diarista")
          .map((row) => row.service_id)
          .filter(Boolean);
        const rideMethods = new Map<string, unknown>();
        if (mototaxiIds.length > 0) {
          const { data: rides, error: ridesError } = await supabase
            .from("mototaxi_corridas")
            .select("id, payment_method")
            .in("id", mototaxiIds);
          if (ridesError) {
            console.warn("Não foi possível enriquecer métodos das corridas:", ridesError.message);
          } else {
            (rides || []).forEach((ride) => rideMethods.set(String(ride.id), ride.payment_method));
          }
        }
        if (carroIds.length > 0) {
          const { data: carRides, error: carRidesError } = await supabase
            .from("carro_corridas")
            .select("id, payment_method")
            .in("id", carroIds);
          if (carRidesError) {
            console.warn("Não foi possível enriquecer métodos das corridas de carro:", carRidesError.message);
          } else {
            (carRides || []).forEach((ride) => rideMethods.set(String(ride.id), ride.payment_method));
          }
        }
        if (ambulanteIds.length > 0) {
          const { data: ambPedidos } = await supabase
            .from("pedidos")
            .select("id, payment_method")
            .in("id", ambulanteIds);
          (ambPedidos || []).forEach((ped: any) =>
            rideMethods.set(String(ped.id), ped.payment_method),
          );
        }
        if (diaristaIds.length > 0) {
          const { data: diaAgs } = await supabase
            .from("diarista_agendamentos")
            .select("id, payment_method")
            .in("id", diaristaIds);
          (diaAgs || []).forEach((ag: any) =>
            rideMethods.set(String(ag.id), ag.payment_method),
          );
        }

        const mapped: PaymentRecord[] = data.map((d) => ({
          id: d.id,
          transaction_id: d.transaction_id,
          service_type: d.service_type || "mototaxi",
          service_id: d.service_id,
          total_amount: Number(d.total_amount),
          provider_amount: Number(d.provider_amount),
          ubt_amount: Number(d.ubt_amount),
          status: d.status,
          payment_method: String(
            transactionMethods.get(String(d.service_id))
              ?? transactionMethods.get(String(d.transaction_id))
              ?? rideMethods.get(String(d.service_id))
              ?? "unknown"
          ),
          created_at: d.created_at,
        }));
        setPayments(mapped);
      }
    } catch (err) {
      console.error("Erro ao carregar pagamentos:", err);
      toast.show("Erro ao carregar pagamentos.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPayments();
  }, []);

  const filtered = useMemo(() => {
    return payments.filter((p) => {
      const matchSearch =
        p.id.toLowerCase().includes(search.toLowerCase()) ||
        (p.transaction_id && p.transaction_id.toLowerCase().includes(search.toLowerCase())) ||
        (p.service_id && p.service_id.toLowerCase().includes(search.toLowerCase()));

      const matchStatus =
        statusFilter === "all" ||
        (statusFilter === "approved" && (p.status === "approved" || p.status === "captured")) ||
        p.status === statusFilter;

      const matchService = serviceFilter === "all" || p.service_type === serviceFilter;
      const matchPaymentMethod = paymentMethodFilter === "all" || normalizePaymentMethod(p.payment_method) === paymentMethodFilter;

      return matchSearch && matchStatus && matchService && matchPaymentMethod;
    });
  }, [payments, search, statusFilter, serviceFilter, paymentMethodFilter]);

  const paymentSortExtractors = useMemo(
    () => ({
      transaction_id: (p: PaymentRecord) => p.transaction_id || p.id,
      created_at: (p: PaymentRecord) => new Date(p.created_at || 0).getTime(),
      service_type: (p: PaymentRecord) => serviceTypeLabel(p.service_type),
      payment_method: (p: PaymentRecord) => paymentMethodLabel(normalizePaymentMethod(p.payment_method)),
      total_amount: (p: PaymentRecord) => Number(p.total_amount || 0),
      provider_amount: (p: PaymentRecord) => Number(p.provider_amount || 0),
      status: (p: PaymentRecord) => p.status || "",
    }),
    [],
  );

  const {
    sortedRows: sortedFiltered,
    sortConfig: paymentSort,
    toggleSort: togglePaymentSort,
  } = useTableSort(filtered, paymentSortExtractors, { key: "created_at", direction: "desc" }, () => setPage(0));

  const paged = sortedFiltered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const totalPages = Math.max(1, Math.ceil(sortedFiltered.length / PAGE_SIZE));

  const formatBR = (n: number) =>
    "R$ " + n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const getStatusPill = (status: string) => {
    switch (status) {
      case "approved":
      case "captured":
      case "authorized":
        return (
          <Pill bg="rgba(13,184,126,0.15)" color="#0DB87E" border="rgba(13,184,126,0.3)">
            Aprovado
          </Pill>
        );
      case "pending":
        return (
          <Pill bg="rgba(245,166,35,0.15)" color="#F5A623" border="rgba(245,166,35,0.3)">
            Pendente
          </Pill>
        );
      case "refunded":
        return (
          <Pill bg="rgba(43,110,232,0.15)" color="#2B6EE8" border="rgba(43,110,232,0.3)">
            Estornado
          </Pill>
        );
      default:
        return (
          <Pill bg="rgba(232,64,64,0.12)" color="#E84040" border="rgba(232,64,64,0.3)">
            {status}
          </Pill>
        );
    }
  };

  const totalGMV = payments.reduce((acc, p) => acc + (p.total_amount || 0), 0);
  const totalUBT = payments.reduce((acc, p) => acc + (p.ubt_amount || 0), 0);

  return (
    <div className="p-6 md:p-8 min-h-screen bg-[#0B132B] text-zinc-100 font-sans">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        <PageTitle sub="Registro completo de pagamentos capturados no Mercado Pago e distribuídos pelo Motor de Split">
          Pagamentos & Splits
        </PageTitle>

        <button
          onClick={fetchPayments}
          disabled={loading}
          className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 font-semibold text-xs transition-colors self-start md:self-auto cursor-pointer"
        >
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Atualizar
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
        <Card className="p-5 bg-zinc-900/90 border border-zinc-800 rounded-2xl shadow-lg">
          <div className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">GMV Total Transacionado</div>
          <div className="text-3xl font-bold text-white mt-1.5">{formatBR(totalGMV)}</div>
          <div className="text-xs text-zinc-400 mt-1">{payments.length} transações registradas</div>
        </Card>

        <Card className="p-5 bg-zinc-900/90 border border-zinc-800 rounded-2xl shadow-lg">
          <div className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">Receita UBT Retida (7,5%)</div>
          <div className="text-3xl font-bold text-emerald-400 mt-1.5">{formatBR(totalUBT)}</div>
          <div className="text-xs text-emerald-400/80 mt-1">Taxa da plataforma garantida</div>
        </Card>

        <Card className="p-5 bg-zinc-900/90 border border-zinc-800 rounded-2xl shadow-lg sm:col-span-2 lg:col-span-1">
          <div className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">Líquido Repassado aos Prestadores</div>
          <div className="text-3xl font-bold text-amber-400 mt-1.5">
            {formatBR(payments.reduce((acc, p) => acc + (p.provider_amount || 0), 0))}
          </div>
          <div className="text-xs text-zinc-400 mt-1">90.0% do valor total das corridas</div>
        </Card>
      </div>

      {/* Filter panel with Dark Mode High Contrast */}
      <Card className="p-4 mb-6 bg-zinc-900/90 border border-zinc-800 rounded-2xl shadow-lg flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[240px]">
          <Search size={16} className="absolute left-3.5 top-3 text-zinc-400" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            placeholder="Buscar por ID, Código do Gateway..."
            className="w-full h-10 bg-zinc-950/80 border border-zinc-700 text-zinc-100 placeholder-zinc-500 rounded-xl pl-10 pr-3 text-sm focus:outline-none focus:border-emerald-500 transition-colors"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(0);
          }}
          className="h-10 bg-zinc-950/80 border border-zinc-700 text-zinc-200 rounded-xl px-3 text-sm focus:outline-none focus:border-emerald-500 transition-colors cursor-pointer"
        >
          <option value="all">Todos os Status</option>
          <option value="approved">Aprovado (Captured)</option>
          <option value="pending">Pendente</option>
          <option value="refunded">Estornado</option>
        </select>

        <select
          value={serviceFilter}
          onChange={(e) => {
            setServiceFilter(e.target.value);
            setPage(0);
          }}
          className="h-10 bg-zinc-950/80 border border-zinc-700 text-zinc-200 rounded-xl px-3 text-sm focus:outline-none focus:border-emerald-500 transition-colors cursor-pointer"
        >
          <option value="all">Todas as Verticais</option>
          <option value="mototaxi">Mototáxi</option>
          <option value="carro">Carros</option>
          <option value="diarista">Diaristas</option>
          <option value="ambulante">Ambulantes</option>
        </select>

        <select
          value={paymentMethodFilter}
          onChange={(e) => {
            setPaymentMethodFilter(e.target.value);
            setPage(0);
          }}
          aria-label="Filtrar por método de pagamento"
          className="h-10 bg-zinc-950/80 border border-zinc-700 text-zinc-200 rounded-xl px-3 text-sm focus:outline-none focus:border-emerald-500 transition-colors cursor-pointer"
        >
          <option value="all">Todos os Métodos</option>
          <option value="pix">Pix</option>
          <option value="card">Cartão</option>
          <option value="cash">Dinheiro / Por Fora</option>
        </select>
      </Card>

      {/* Payments Table */}
      <Card className="p-0 bg-zinc-900/90 border border-zinc-800 rounded-2xl shadow-lg overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-zinc-400 flex flex-col items-center justify-center">
            <RefreshCw className="w-6 h-6 text-emerald-500 animate-spin mb-3" />
            <span>Carregando transações financeiras...</span>
          </div>
        ) : paged.length === 0 ? (
          <div className="p-12 text-center text-zinc-400">
            Nenhum pagamento correspondente encontrado.
          </div>
        ) : (
          <div className="overflow-x-auto no-scrollbar">
            <table className="w-full text-left border-collapse">
              <thead className="bg-zinc-950/70 border-b border-zinc-800 text-zinc-400 text-xs font-semibold uppercase tracking-wider">
                <tr>
                  <SortableTableHeader
                    label="Código / Transação"
                    sortKey="transaction_id"
                    activeKey={paymentSort.key}
                    direction={paymentSort.direction}
                    onSort={(k) => togglePaymentSort(k, "asc")}
                    className="py-3 px-4"
                  />
                  <SortableTableHeader
                    label="Data / Hora"
                    sortKey="created_at"
                    activeKey={paymentSort.key}
                    direction={paymentSort.direction}
                    onSort={(k) => togglePaymentSort(k, "desc")}
                    className="py-3 px-4"
                  />
                  <SortableTableHeader
                    label="Vertical"
                    sortKey="service_type"
                    activeKey={paymentSort.key}
                    direction={paymentSort.direction}
                    onSort={(k) => togglePaymentSort(k, "asc")}
                    className="py-3 px-4"
                  />
                  <SortableTableHeader
                    label="Método"
                    sortKey="payment_method"
                    activeKey={paymentSort.key}
                    direction={paymentSort.direction}
                    onSort={(k) => togglePaymentSort(k, "asc")}
                    className="py-3 px-4"
                  />
                  <SortableTableHeader
                    label="Valor Bruto"
                    sortKey="total_amount"
                    activeKey={paymentSort.key}
                    direction={paymentSort.direction}
                    onSort={(k) => togglePaymentSort(k, "desc")}
                    align="right"
                    className="py-3 px-4"
                  />
                  <SortableTableHeader
                    label="Prestador (90%)"
                    sortKey="provider_amount"
                    activeKey={paymentSort.key}
                    direction={paymentSort.direction}
                    onSort={(k) => togglePaymentSort(k, "desc")}
                    align="right"
                    className="py-3 px-4"
                  />
                  <SortableTableHeader
                    label="Status"
                    sortKey="status"
                    activeKey={paymentSort.key}
                    direction={paymentSort.direction}
                    onSort={(k) => togglePaymentSort(k, "asc")}
                    align="center"
                    className="py-3 px-4"
                  />
                  <th className="py-3 px-4 text-center">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60 text-sm">
                {paged.map((p) => (
                  <tr
                    key={p.id}
                    onClick={() => window.open(`/admin/payments/${p.id}`, "_blank", "noopener,noreferrer")}
                    className="hover:bg-zinc-800/40 transition-colors cursor-pointer"
                  >
                    <td className="py-3.5 px-4">
                      <div className="font-mono text-xs font-semibold text-emerald-400">
                        {p.transaction_id || `mp_${p.id.slice(0, 8)}`}
                      </div>
                      <div className="text-[11px] text-zinc-400 font-mono">ID: #{p.id.slice(0, 8)}...</div>
                    </td>
                    <td className="py-3.5 px-4 text-zinc-300 text-xs">
                      {new Date(p.created_at).toLocaleString("pt-BR")}
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`font-medium ${
                          p.service_type === "carro"
                            ? "text-cyan-400"
                            : "text-zinc-200"
                        }`}
                      >
                        {serviceTypeLabel(p.service_type)}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <PaymentMethodBadge method={p.payment_method} />
                    </td>
                    <td className="py-3.5 px-4 text-right font-bold text-white">
                      {formatBR(p.total_amount)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-semibold text-emerald-400">
                      {formatBR(p.provider_amount)}
                    </td>
                    <td className="py-3.5 px-4 text-center">{getStatusPill(p.status)}</td>
                    <td className="py-3.5 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                      <a
                        href={`/admin/payments/${p.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-emerald-600 text-zinc-100 hover:text-white border border-zinc-700 hover:border-emerald-500 font-semibold text-xs transition-all cursor-pointer no-underline"
                      >
                        Ver Detalhes <ArrowRight size={13} />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-4 bg-zinc-950/70 border-t border-zinc-800 text-xs text-zinc-400">
          <span>Total de {filtered.length} pagamentos registrados</span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
              className="px-3 py-1.5 rounded-lg border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 disabled:cursor-not-allowed font-medium text-zinc-200 cursor-pointer"
            >
              Anterior
            </button>
            <span className="px-2 font-medium text-zinc-300">
              Página {page + 1} de {totalPages}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              disabled={page >= totalPages - 1}
              className="px-3 py-1.5 rounded-lg border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 disabled:cursor-not-allowed font-medium text-zinc-200 cursor-pointer"
            >
              Próxima
            </button>
          </div>
        </div>
      </Card>
    </div>
  );
}
