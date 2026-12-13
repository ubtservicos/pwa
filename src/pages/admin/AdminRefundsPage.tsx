import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  FileText,
  Filter,
  History,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { Card, PageTitle, Pill } from "@/components/admin/ui";
import { useAdminToast } from "@/components/admin/AdminToast";
import {
  ADMIN_CANONICAL_CATEGORIES,
  ADMIN_CATEGORY_STYLE_MAP,
  AdminRefundConfirmModal,
  formatAdminPaymentMethod,
  mapServiceTypeToAdminCategory,
  type AdminFinancialCategory,
  type LinkedNfseSummary,
  type RefundModalTarget,
} from "@/components/admin/AdminRefundConfirmModal";
import { supabase } from "@/lib/supabase";

type RefundTab = "eligible" | "history";
type SortDir = "asc" | "desc";
type EligibleSortKey =
  | "order"
  | "created_at"
  | "category"
  | "method"
  | "amount"
  | "nfse"
  | "gateway";
type HistorySortKey =
  | "created_at"
  | "order"
  | "category"
  | "reason"
  | "amount"
  | "status"
  | "nfse";

interface EligiblePaymentRow {
  id: string;
  serviceId: string | null;
  serviceType: string | null;
  orderCode: string;
  category: AdminFinancialCategory;
  paymentMethod: string;
  description: string;
  amount: number;
  createdAt: string;
  gatewayPaymentId: string | null;
  linkedNfse: LinkedNfseSummary | null;
}

interface RefundHistoryRow {
  id: string;
  paymentId: string;
  orderCode: string;
  category: AdminFinancialCategory;
  reason: string;
  amount: number;
  status: "processed" | "pending" | "failed";
  gatewayRefundId: string | null;
  gatewayPaymentId: string | null;
  nfseStatusLabel: string;
  nfseStatusTone: "cancelled" | "warning" | "none";
  createdAt: string;
}

const PAGE_SIZE = 10;

const ELIGIBLE_STATUSES = new Set(["approved", "confirmed", "paid", "captured", "authorized"]);

const formatBR = (n: number) =>
  "R$ " + Number(n || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const formatDateTimeBR = (iso?: string | null) => {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("pt-BR", {
      timeZone: "America/Sao_Paulo",
      dateStyle: "short",
      timeStyle: "short",
    });
  } catch {
    return iso;
  }
};

export default function AdminRefundsPage() {
  const toast = useAdminToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const [activeTab, setActiveTab] = useState<RefundTab>("eligible");
  const [eligibleRows, setEligibleRows] = useState<EligiblePaymentRow[]>([]);
  const [historyRows, setHistoryRows] = useState<RefundHistoryRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(0);

  // OrderBy states
  const [eligibleSort, setEligibleSort] = useState<{ key: EligibleSortKey; dir: SortDir }>({
    key: "created_at",
    dir: "desc",
  });
  const [historySort, setHistorySort] = useState<{ key: HistorySortKey; dir: SortDir }>({
    key: "created_at",
    dir: "desc",
  });

  // Confirm Refund Modal
  const [refundTarget, setRefundTarget] = useState<RefundModalTarget | null>(null);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const [rpcTxResult, refundsRes, nfseRes, auditLogsRes] = await Promise.all([
        Promise.resolve()
          .then(() => (supabase as any).rpc("admin_list_financial_transactions"))
          .catch(() => ({ data: null, error: { message: "rpc_unavailable" } })),
        Promise.resolve()
          .then(() => supabase.from("refunds").select("*").order("created_at", { ascending: false }))
          .catch(() => ({ data: [] as any[] })),
        Promise.resolve()
          .then(() =>
            supabase
              .from("nfse_emissoes")
              .select("id, origem_id, numero_dps, status, chave_acesso, created_at")
              .order("created_at", { ascending: false }),
          )
          .catch(() => ({ data: [] as any[] })),
        Promise.resolve()
          .then(() =>
            supabase
              .from("financial_audit_logs")
              .select("id, created_at, payload")
              .eq("transaction_type", "refund_processed")
              .order("created_at", { ascending: false }),
          )
          .catch(() => ({ data: [] as any[] })),
      ]);

      let splitRows: any[] = [];
      if (!rpcTxResult?.error && Array.isArray(rpcTxResult?.data)) {
        splitRows = rpcTxResult.data;
      } else {
        const { data: fallbackSplits } = await supabase
          .from("pagamentos_split")
          .select("*")
          .order("created_at", { ascending: false });
        splitRows = Array.isArray(fallbackSplits) ? fallbackSplits : [];
      }

      const nfseList: any[] = Array.isArray(nfseRes?.data) ? nfseRes.data : [];
      const nfseByOrigin = new Map<string, LinkedNfseSummary>();
      const cancelledNfseByOrigin = new Map<string, LinkedNfseSummary>();
      for (const n of nfseList) {
        const origId = n?.origem_id ? String(n.origem_id) : "";
        if (!origId) continue;
        if (n.status === "authorized" && !nfseByOrigin.has(origId)) {
          nfseByOrigin.set(origId, {
            id: String(n.id),
            numero_dps: n.numero_dps ?? null,
            status: String(n.status),
            chave_acesso: n.chave_acesso ?? null,
          });
        }
        if (n.status === "cancelled" && !cancelledNfseByOrigin.has(origId)) {
          cancelledNfseByOrigin.set(origId, {
            id: String(n.id),
            numero_dps: n.numero_dps ?? null,
            status: String(n.status),
            chave_acesso: n.chave_acesso ?? null,
          });
        }
      }

      const auditBySplitId = new Map<string, { created_at: string; payload: any }>();
      const auditLogs: any[] = Array.isArray(auditLogsRes?.data) ? auditLogsRes.data : [];
      for (const log of auditLogs) {
        const sid = log?.payload?.split_id ? String(log.payload.split_id) : "";
        if (sid && !auditBySplitId.has(sid)) {
          auditBySplitId.set(sid, { created_at: log.created_at, payload: log.payload });
        }
      }

      const nextEligible: EligiblePaymentRow[] = [];
      const nextHistory: RefundHistoryRow[] = [];
      const seenHistoryPaymentIds = new Set<string>();

      for (const p of splitRows) {
        const rawStatus = String(p?.status || "").toLowerCase();
        const category = mapServiceTypeToAdminCategory(p?.service_type);
        const method = formatAdminPaymentMethod(p?.payment_method);
        const serviceId = p?.service_id ? String(p.service_id) : null;
        const orderCode = serviceId
          ? `#${serviceId.slice(0, 8).toUpperCase()}`
          : `#${String(p.id).slice(0, 8).toUpperCase()}`;
        const amount = Number(p?.charged_amount ?? p?.total_amount ?? p?.amount ?? 0);
        const description = `${category} · ${orderCode} via ${method}`;

        if (ELIGIBLE_STATUSES.has(rawStatus)) {
          nextEligible.push({
            id: String(p.id),
            serviceId,
            serviceType: p?.service_type ? String(p.service_type) : null,
            orderCode,
            category,
            paymentMethod: method,
            description,
            amount,
            createdAt: String(p?.created_at || p?.updated_at || new Date().toISOString()),
            gatewayPaymentId: p?.gateway_payment_id ? String(p.gateway_payment_id) : null,
            linkedNfse: serviceId ? nfseByOrigin.get(serviceId) ?? null : null,
          });
        } else if (["refunded", "charged_back", "chargeback"].includes(rawStatus)) {
          seenHistoryPaymentIds.add(String(p.id));
          const audit = auditBySplitId.get(String(p.id));
          const auditPayload = audit?.payload || {};
          const nfseCancel = auditPayload?.nfse_cancel;
          const cancelledNfse = serviceId ? cancelledNfseByOrigin.get(serviceId) : null;

          let nfseStatusLabel = "Sem NFS-e";
          let nfseStatusTone: RefundHistoryRow["nfseStatusTone"] = "none";
          if (nfseCancel?.attempted) {
            if (nfseCancel.ok) {
              nfseStatusLabel = cancelledNfse?.numero_dps
                ? `Cancelada e101101 · DPS #${cancelledNfse.numero_dps}`
                : "Cancelada e101101";
              nfseStatusTone = "cancelled";
            } else {
              nfseStatusLabel = `Falha cancelamento (${nfseCancel.error || "SEFIN"})`;
              nfseStatusTone = "warning";
            }
          } else if (cancelledNfse) {
            nfseStatusLabel = cancelledNfse.numero_dps
              ? `Cancelada · DPS #${cancelledNfse.numero_dps}`
              : "Cancelada";
            nfseStatusTone = "cancelled";
          }

          nextHistory.push({
            id: String(p.id),
            paymentId: String(p.id),
            orderCode,
            category,
            reason: String(auditPayload?.reason || "Estorno administrativo UBT"),
            amount: Number(p?.refunded_amount || auditPayload?.refunded_amount || amount),
            status: "processed",
            gatewayRefundId: auditPayload?.mp_refund_id
              ? String(auditPayload.mp_refund_id)
              : auditPayload?.mp_refund_status === "sandbox_simulated_after_mp_5xx"
                ? "HML-SANDBOX-5XX"
                : null,
            gatewayPaymentId: p?.gateway_payment_id ? String(p.gateway_payment_id) : null,
            nfseStatusLabel,
            nfseStatusTone,
            createdAt: String(audit?.created_at || p?.updated_at || p?.created_at || new Date().toISOString()),
          });
        }
      }

      // Include legacy public.refunds records not already represented via pagamentos_split
      const legacyRefunds: any[] = Array.isArray(refundsRes?.data) ? refundsRes.data : [];
      for (const r of legacyRefunds) {
        const payId = String(r?.payment_id || "");
        if (payId && seenHistoryPaymentIds.has(payId)) continue;
        const normalizedStatus: RefundHistoryRow["status"] =
          r?.status === "processed"
            ? "processed"
            : r?.status === "pending"
              ? "pending"
              : "failed";
        nextHistory.push({
          id: String(r.id),
          paymentId: payId || String(r.id),
          orderCode: `#${(payId || String(r.id)).slice(0, 8).toUpperCase()}`,
          category: mapServiceTypeToAdminCategory(r?.service_type),
          reason: String(r?.reason || "Estorno registrado"),
          amount: Number(r?.amount || 0),
          status: normalizedStatus,
          gatewayRefundId: r?.gateway_refund_id ? String(r.gateway_refund_id) : null,
          gatewayPaymentId: null,
          nfseStatusLabel: "Sem NFS-e",
          nfseStatusTone: "none",
          createdAt: String(r?.created_at || new Date().toISOString()),
        });
      }

      setEligibleRows(nextEligible);
      setHistoryRows(nextHistory);
    } catch (err) {
      console.error("Erro ao carregar dados de estorno:", err);
      toastRef.current.show("Erro ao carregar registros de estorno.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const toggleEligibleSort = (key: EligibleSortKey) => {
    setPage(0);
    setEligibleSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === "asc" ? "desc" : "asc" }
        : { key, dir: key === "created_at" || key === "amount" ? "desc" : "asc" },
    );
  };

  const toggleHistorySort = (key: HistorySortKey) => {
    setPage(0);
    setHistorySort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === "asc" ? "desc" : "asc" }
        : { key, dir: key === "created_at" || key === "amount" ? "desc" : "asc" },
    );
  };

  const filteredEligible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = eligibleRows.filter((row) => {
      const matchSearch =
        !q ||
        row.id.toLowerCase().includes(q) ||
        row.orderCode.toLowerCase().includes(q) ||
        (row.serviceId && row.serviceId.toLowerCase().includes(q)) ||
        (row.gatewayPaymentId && row.gatewayPaymentId.toLowerCase().includes(q)) ||
        row.description.toLowerCase().includes(q) ||
        row.category.toLowerCase().includes(q) ||
        row.paymentMethod.toLowerCase().includes(q);
      const matchCategory = categoryFilter === "all" || row.category === categoryFilter;
      return matchSearch && matchCategory;
    });

    const mult = eligibleSort.dir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      switch (eligibleSort.key) {
        case "order":
          return a.orderCode.localeCompare(b.orderCode) * mult;
        case "category":
          return a.category.localeCompare(b.category) * mult;
        case "method":
          return a.paymentMethod.localeCompare(b.paymentMethod) * mult;
        case "amount":
          return (a.amount - b.amount) * mult;
        case "nfse": {
          const av = a.linkedNfse ? a.linkedNfse.numero_dps ?? 1 : -1;
          const bv = b.linkedNfse ? b.linkedNfse.numero_dps ?? 1 : -1;
          return (av - bv) * mult;
        }
        case "gateway":
          return String(a.gatewayPaymentId || "").localeCompare(String(b.gatewayPaymentId || "")) * mult;
        case "created_at":
        default:
          return (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) * mult;
      }
    });
  }, [eligibleRows, search, categoryFilter, eligibleSort]);

  const filteredHistory = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = historyRows.filter((row) => {
      const matchSearch =
        !q ||
        row.id.toLowerCase().includes(q) ||
        row.paymentId.toLowerCase().includes(q) ||
        row.orderCode.toLowerCase().includes(q) ||
        row.reason.toLowerCase().includes(q) ||
        row.category.toLowerCase().includes(q) ||
        (row.gatewayRefundId && row.gatewayRefundId.toLowerCase().includes(q)) ||
        (row.gatewayPaymentId && row.gatewayPaymentId.toLowerCase().includes(q));
      const matchCategory = categoryFilter === "all" || row.category === categoryFilter;
      const matchStatus = statusFilter === "all" || row.status === statusFilter;
      return matchSearch && matchCategory && matchStatus;
    });

    const mult = historySort.dir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      switch (historySort.key) {
        case "order":
          return a.orderCode.localeCompare(b.orderCode) * mult;
        case "category":
          return a.category.localeCompare(b.category) * mult;
        case "reason":
          return a.reason.localeCompare(b.reason) * mult;
        case "amount":
          return (a.amount - b.amount) * mult;
        case "status":
          return a.status.localeCompare(b.status) * mult;
        case "nfse":
          return a.nfseStatusLabel.localeCompare(b.nfseStatusLabel) * mult;
        case "created_at":
        default:
          return (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) * mult;
      }
    });
  }, [historyRows, search, categoryFilter, statusFilter, historySort]);

  const activeListLength = activeTab === "eligible" ? filteredEligible.length : filteredHistory.length;
  const totalPages = Math.max(1, Math.ceil(activeListLength / PAGE_SIZE));
  const pagedEligible = filteredEligible.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const pagedHistory = filteredHistory.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  const kpis = useMemo(() => {
    const eligibleTotal = eligibleRows.reduce((acc, r) => acc + r.amount, 0);
    const historyTotal = historyRows
      .filter((r) => r.status === "processed")
      .reduce((acc, r) => acc + r.amount, 0);
    return {
      eligibleCount: eligibleRows.length,
      eligibleTotal,
      historyCount: historyRows.length,
      historyTotal,
    };
  }, [eligibleRows, historyRows]);

  const renderSortIcon = (isActive: boolean, dir: SortDir) => {
    if (!isActive) return <ArrowUpDown size={12} style={{ opacity: 0.45 }} />;
    return dir === "asc" ? <ArrowUp size={12} color="#00E676" /> : <ArrowDown size={12} color="#00E676" />;
  };

  const getStatusPill = (status: RefundHistoryRow["status"]) => {
    switch (status) {
      case "processed":
        return <Pill bg="rgba(13,184,126,0.14)" color="#0DB87E">Processado</Pill>;
      case "pending":
        return <Pill bg="rgba(245,166,35,0.14)" color="#F5A623">Pendente</Pill>;
      default:
        return <Pill bg="rgba(232,64,64,0.12)" color="#E84040">Falhou</Pill>;
    }
  };

  const openRefundModal = (row: EligiblePaymentRow) => {
    setRefundTarget({
      paymentId: row.id,
      serviceId: row.serviceId,
      serviceType: row.serviceType,
      categoryLabel: row.category,
      paymentMethodLabel: row.paymentMethod,
      amount: row.amount,
      createdAt: row.createdAt,
      gatewayPaymentId: row.gatewayPaymentId,
      description: row.description,
      linkedNfse: row.linkedNfse,
    });
  };

  return (
    <div style={{ padding: 32 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          flexWrap: "wrap",
          gap: 12,
          marginBottom: 20,
        }}
      >
        <PageTitle sub="Acionamento auditado de reembolso no Mercado Pago com reversão do split ledger e cancelamento automático de NFS-e (e101101)">
          Estornos / Reembolsos
        </PageTitle>
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            height: 40,
            padding: "0 14px",
            borderRadius: 10,
            border: "1px solid var(--admin-border)",
            background: "var(--admin-card)",
            color: "var(--admin-text)",
            fontFamily: "DM Sans",
            fontSize: 13,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Atualizar
        </button>
      </div>

      {/* KPI Strip */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
          gap: 14,
          marginBottom: 20,
        }}
      >
        <Card style={{ padding: 16 }}>
          <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", color: "var(--admin-muted)" }}>
            Elegíveis p/ Estorno
          </div>
          <div style={{ fontFamily: "Syne", fontSize: 22, fontWeight: 800, color: "#00E676", marginTop: 6 }}>
            {kpis.eligibleCount}
          </div>
          <div style={{ fontSize: 12, color: "var(--admin-subtle)", marginTop: 2 }}>
            Volume: {formatBR(kpis.eligibleTotal)}
          </div>
        </Card>
        <Card style={{ padding: 16 }}>
          <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", color: "var(--admin-muted)" }}>
            Estornos Realizados
          </div>
          <div style={{ fontFamily: "Syne", fontSize: 22, fontWeight: 800, color: "#C084FC", marginTop: 6 }}>
            {kpis.historyCount}
          </div>
          <div style={{ fontSize: 12, color: "var(--admin-subtle)", marginTop: 2 }}>
            Total reembolsado: {formatBR(kpis.historyTotal)}
          </div>
        </Card>
      </div>

      {/* 2 Tabs: Elegíveis para Estorno | Histórico de Estornos */}
      <div
        style={{
          display: "flex",
          gap: 10,
          marginBottom: 20,
          borderBottom: "1px solid var(--admin-border)",
          paddingBottom: 12,
          flexWrap: "wrap",
        }}
      >
        <button
          type="button"
          data-testid="refunds-tab-eligible"
          onClick={() => {
            setActiveTab("eligible");
            setPage(0);
          }}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            padding: "10px 18px",
            borderRadius: 12,
            border: activeTab === "eligible" ? "1px solid #00E676" : "1px solid var(--admin-border)",
            background: activeTab === "eligible" ? "#00E676" : "var(--admin-card)",
            color: activeTab === "eligible" ? "#09090B" : "var(--admin-text)",
            fontFamily: "Syne",
            fontSize: 13,
            fontWeight: 800,
            cursor: "pointer",
          }}
        >
          <ShieldCheck size={16} />
          Elegíveis para Estorno ({eligibleRows.length})
        </button>

        <button
          type="button"
          data-testid="refunds-tab-history"
          onClick={() => {
            setActiveTab("history");
            setPage(0);
          }}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            padding: "10px 18px",
            borderRadius: 12,
            border: activeTab === "history" ? "1px solid #C084FC" : "1px solid var(--admin-border)",
            background: activeTab === "history" ? "rgba(192,132,252,0.18)" : "var(--admin-card)",
            color: activeTab === "history" ? "#E9D5FF" : "var(--admin-text)",
            fontFamily: "Syne",
            fontSize: 13,
            fontWeight: 800,
            cursor: "pointer",
          }}
        >
          <History size={16} />
          Histórico de Estornos ({historyRows.length})
        </button>
      </div>

      {/* Filter Panel */}
      <Card style={{ padding: 18, marginBottom: 20, display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
        <div style={{ position: "relative", flex: 1, minWidth: 240 }}>
          <Search size={16} color="var(--admin-muted)" style={{ position: "absolute", left: 12, top: 12 }} />
          <input
            data-testid="refunds-search-input"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            placeholder={
              activeTab === "eligible"
                ? "Buscar por pedido, ID, Gateway MP, descrição..."
                : "Buscar por pedido, ID, motivo, Gateway Refund ID..."
            }
            style={{
              width: "100%",
              height: 40,
              border: "1px solid var(--admin-border)",
              background: "var(--admin-bg)",
              color: "var(--admin-text)",
              borderRadius: 10,
              padding: "0 12px 0 38px",
              fontFamily: "DM Sans",
              fontSize: 14,
              outline: "none",
            }}
          />
        </div>

        <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <Filter size={14} color="var(--admin-muted)" />
          <select
            data-testid="refunds-category-filter"
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setPage(0);
            }}
            style={{
              height: 40,
              border: "1px solid var(--admin-border)",
              background: "var(--admin-bg)",
              color: "var(--admin-text)",
              borderRadius: 10,
              padding: "0 12px",
              fontFamily: "DM Sans",
              fontSize: 13,
            }}
          >
            <option value="all">Todas Categorias</option>
            {ADMIN_CANONICAL_CATEGORIES.map((cat) => (
              <option key={cat.name} value={cat.name}>
                {cat.name}
              </option>
            ))}
          </select>
        </div>

        {activeTab === "history" && (
          <select
            data-testid="refunds-status-filter"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(0);
            }}
            style={{
              height: 40,
              border: "1px solid var(--admin-border)",
              background: "var(--admin-bg)",
              color: "var(--admin-text)",
              borderRadius: 10,
              padding: "0 12px",
              fontFamily: "DM Sans",
              fontSize: 13,
            }}
          >
            <option value="all">Todos os Status</option>
            <option value="processed">Processado</option>
            <option value="pending">Pendente</option>
            <option value="failed">Falhou</option>
          </select>
        )}
      </Card>

      {/* Main Table Card */}
      <Card style={{ padding: 0, overflow: "hidden" }}>
        {loading ? (
          <div style={{ padding: 40, textAlign: "center", color: "var(--admin-muted)", fontFamily: "DM Sans" }}>
            Carregando transações e registros de estorno...
          </div>
        ) : activeTab === "eligible" ? (
          pagedEligible.length === 0 ? (
            <div style={{ padding: 40, textAlign: "center", color: "var(--admin-muted)", fontFamily: "DM Sans" }}>
              Nenhum pagamento confirmado elegível para estorno encontrado.
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table data-testid="refunds-eligible-table" style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead style={{ background: "var(--admin-bg)" }}>
                  <tr>
                    {(
                      [
                        { key: "order", label: "Pedido / ID", align: "left" },
                        { key: "created_at", label: "Data / Hora", align: "left" },
                        { key: "category", label: "Categoria", align: "left" },
                        { key: "method", label: "Meio", align: "left" },
                        { key: "amount", label: "Valor", align: "right" },
                        { key: "nfse", label: "NFS-e", align: "left" },
                        { key: "gateway", label: "Gateway MP", align: "left" },
                      ] as Array<{ key: EligibleSortKey; label: string; align: "left" | "right" }>
                    ).map((col) => (
                      <th
                        key={col.key}
                        style={{
                          textAlign: col.align,
                          padding: "12px 16px",
                          fontFamily: "DM Sans",
                          fontSize: 11,
                          fontWeight: 700,
                          color: "var(--admin-muted)",
                          textTransform: "uppercase",
                          letterSpacing: 0.7,
                          borderBottom: "1px solid var(--admin-border)",
                        }}
                      >
                        <button
                          type="button"
                          data-testid={`eligible-sort-${col.key}`}
                          onClick={() => toggleEligibleSort(col.key)}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 5,
                            background: "transparent",
                            border: "none",
                            color: eligibleSort.key === col.key ? "#00E676" : "var(--admin-muted)",
                            fontFamily: "inherit",
                            fontSize: "inherit",
                            fontWeight: "inherit",
                            textTransform: "uppercase",
                            letterSpacing: "inherit",
                            cursor: "pointer",
                            padding: 0,
                          }}
                        >
                          {col.label}
                          {renderSortIcon(eligibleSort.key === col.key, eligibleSort.dir)}
                        </button>
                      </th>
                    ))}
                    <th
                      style={{
                        textAlign: "right",
                        padding: "12px 16px",
                        fontFamily: "DM Sans",
                        fontSize: 11,
                        fontWeight: 700,
                        color: "var(--admin-muted)",
                        textTransform: "uppercase",
                        letterSpacing: 0.7,
                        borderBottom: "1px solid var(--admin-border)",
                      }}
                    >
                      Ação
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pagedEligible.map((row) => {
                    const catStyle = ADMIN_CATEGORY_STYLE_MAP[row.category] || ADMIN_CATEGORY_STYLE_MAP.Geral;
                    return (
                      <tr key={row.id} style={{ borderBottom: "1px solid var(--admin-border)" }}>
                        <td style={{ padding: "14px 16px", fontFamily: "DM Sans", fontSize: 13 }}>
                          <div style={{ fontWeight: 700, color: "var(--admin-text)" }}>{row.orderCode}</div>
                          <div style={{ fontSize: 11, color: "var(--admin-muted)", fontFamily: "monospace" }}>
                            split #{row.id.slice(0, 8)}
                          </div>
                        </td>
                        <td style={{ padding: "14px 16px", fontFamily: "DM Sans", fontSize: 13, color: "var(--admin-subtle)" }}>
                          {formatDateTimeBR(row.createdAt)}
                        </td>
                        <td style={{ padding: "14px 16px" }}>
                          <Pill bg={catStyle.bg} color={catStyle.color} size="sm">
                            {row.category}
                          </Pill>
                        </td>
                        <td style={{ padding: "14px 16px" }}>
                          <Pill
                            bg={row.paymentMethod === "PIX" ? "rgba(13,184,126,0.14)" : "rgba(155,89,182,0.14)"}
                            color={row.paymentMethod === "PIX" ? "#0DB87E" : "#C084FC"}
                            size="sm"
                          >
                            {row.paymentMethod}
                          </Pill>
                        </td>
                        <td
                          style={{
                            padding: "14px 16px",
                            textAlign: "right",
                            fontFamily: "Syne",
                            fontSize: 14,
                            fontWeight: 700,
                            color: "#00E676",
                          }}
                        >
                          {formatBR(row.amount)}
                        </td>
                        <td style={{ padding: "14px 16px" }}>
                          {row.linkedNfse ? (
                            <Pill bg="rgba(245,158,11,0.16)" color="#FCD34D" size="sm">
                              <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                                <FileText size={11} /> DPS #{row.linkedNfse.numero_dps ?? "—"}
                              </span>
                            </Pill>
                          ) : (
                            <span style={{ fontSize: 12, color: "var(--admin-muted)" }}>—</span>
                          )}
                        </td>
                        <td style={{ padding: "14px 16px", fontFamily: "monospace", fontSize: 12, color: "var(--admin-subtle)" }}>
                          {row.gatewayPaymentId || "—"}
                        </td>
                        <td style={{ padding: "14px 16px", textAlign: "right" }}>
                          <button
                            type="button"
                            data-testid={`refund-row-btn-${row.id}`}
                            onClick={() => openRefundModal(row)}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 6,
                              padding: "7px 12px",
                              borderRadius: 9,
                              border: "1px solid rgba(239,68,68,0.45)",
                              background: "rgba(239,68,68,0.14)",
                              color: "#FCA5A5",
                              fontFamily: "Syne",
                              fontSize: 12,
                              fontWeight: 800,
                              cursor: "pointer",
                            }}
                          >
                            <RotateCcw size={13} /> Estornar
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : pagedHistory.length === 0 ? (
          <div style={{ padding: 40, textAlign: "center", color: "var(--admin-muted)", fontFamily: "DM Sans" }}>
            Nenhum registro de estorno localizado no histórico.
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table data-testid="refunds-history-table" style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead style={{ background: "var(--admin-bg)" }}>
                <tr>
                  {(
                    [
                      { key: "created_at", label: "Data / Hora", align: "left" },
                      { key: "order", label: "Pedido / Pagamento", align: "left" },
                      { key: "category", label: "Categoria", align: "left" },
                      { key: "reason", label: "Motivo do Estorno", align: "left" },
                      { key: "amount", label: "Valor Estornado", align: "right" },
                      { key: "status", label: "Status MP", align: "left" },
                      { key: "nfse", label: "NFS-e", align: "left" },
                    ] as Array<{ key: HistorySortKey; label: string; align: "left" | "right" }>
                  ).map((col) => (
                    <th
                      key={col.key}
                      style={{
                        textAlign: col.align,
                        padding: "12px 16px",
                        fontFamily: "DM Sans",
                        fontSize: 11,
                        fontWeight: 700,
                        color: "var(--admin-muted)",
                        textTransform: "uppercase",
                        letterSpacing: 0.7,
                        borderBottom: "1px solid var(--admin-border)",
                      }}
                    >
                      <button
                        type="button"
                        data-testid={`history-sort-${col.key}`}
                        onClick={() => toggleHistorySort(col.key)}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 5,
                          background: "transparent",
                          border: "none",
                          color: historySort.key === col.key ? "#00E676" : "var(--admin-muted)",
                          fontFamily: "inherit",
                          fontSize: "inherit",
                          fontWeight: "inherit",
                          textTransform: "uppercase",
                          letterSpacing: "inherit",
                          cursor: "pointer",
                          padding: 0,
                        }}
                      >
                        {col.label}
                        {renderSortIcon(historySort.key === col.key, historySort.dir)}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pagedHistory.map((p) => {
                  const catStyle = ADMIN_CATEGORY_STYLE_MAP[p.category] || ADMIN_CATEGORY_STYLE_MAP.Geral;
                  return (
                    <tr key={p.id} style={{ borderBottom: "1px solid var(--admin-border)" }}>
                      <td style={{ padding: "14px 16px", fontFamily: "DM Sans", fontSize: 13, color: "var(--admin-subtle)" }}>
                        {formatDateTimeBR(p.createdAt)}
                      </td>
                      <td style={{ padding: "14px 16px", fontFamily: "DM Sans", fontSize: 13 }}>
                        <div style={{ fontWeight: 700, color: "var(--admin-text)" }}>{p.orderCode}</div>
                        <div style={{ fontSize: 11, color: "var(--admin-muted)", fontFamily: "monospace" }}>
                          {p.gatewayRefundId ? `MP Refund #${p.gatewayRefundId}` : `ID #${p.paymentId.slice(0, 8)}`}
                        </div>
                      </td>
                      <td style={{ padding: "14px 16px" }}>
                        <Pill bg={catStyle.bg} color={catStyle.color} size="sm">
                          {p.category}
                        </Pill>
                      </td>
                      <td
                        style={{
                          padding: "14px 16px",
                          fontFamily: "DM Sans",
                          fontSize: 13,
                          color: "var(--admin-subtle)",
                          maxWidth: 260,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                        title={p.reason}
                      >
                        {p.reason}
                      </td>
                      <td
                        style={{
                          padding: "14px 16px",
                          textAlign: "right",
                          fontFamily: "Syne",
                          fontSize: 14,
                          fontWeight: 700,
                          color: "#C084FC",
                        }}
                      >
                        {formatBR(p.amount)}
                      </td>
                      <td style={{ padding: "14px 16px" }}>{getStatusPill(p.status)}</td>
                      <td style={{ padding: "14px 16px" }}>
                        {p.nfseStatusTone === "cancelled" ? (
                          <Pill bg="rgba(13,184,126,0.14)" color="#0DB87E" size="sm">
                            {p.nfseStatusLabel}
                          </Pill>
                        ) : p.nfseStatusTone === "warning" ? (
                          <Pill bg="rgba(245,166,35,0.16)" color="#F5A623" size="sm">
                            {p.nfseStatusLabel}
                          </Pill>
                        ) : (
                          <span style={{ fontSize: 12, color: "var(--admin-muted)" }}>{p.nfseStatusLabel}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "16px 20px",
            borderTop: "1px solid var(--admin-border)",
          }}
        >
          <span style={{ fontFamily: "DM Sans", fontSize: 13, color: "var(--admin-subtle)" }}>
            {activeTab === "eligible"
              ? `Total de ${filteredEligible.length} pagamentos elegíveis para estorno`
              : `Total de ${filteredHistory.length} estornos no histórico`}
          </span>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
              style={{
                padding: "6px 12px",
                border: "1px solid var(--admin-border)",
                background: "var(--admin-bg)",
                color: "var(--admin-text)",
                borderRadius: 8,
                cursor: page === 0 ? "not-allowed" : "pointer",
                opacity: page === 0 ? 0.5 : 1,
              }}
            >
              Anterior
            </button>
            <span style={{ padding: "6px 12px", fontFamily: "DM Sans", fontSize: 13, color: "var(--admin-subtle)" }}>
              Página {page + 1} de {totalPages}
            </span>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              disabled={page >= totalPages - 1}
              style={{
                padding: "6px 12px",
                border: "1px solid var(--admin-border)",
                background: "var(--admin-bg)",
                color: "var(--admin-text)",
                borderRadius: 8,
                cursor: page >= totalPages - 1 ? "not-allowed" : "pointer",
                opacity: page >= totalPages - 1 ? 0.5 : 1,
              }}
            >
              Próxima
            </button>
          </div>
        </div>
      </Card>

      <AdminRefundConfirmModal
        open={Boolean(refundTarget)}
        target={refundTarget}
        onClose={() => setRefundTarget(null)}
        onSuccess={async (res) => {
          toast.show(
            res.nfse_cancel?.attempted && res.nfse_cancel.ok
              ? "Estorno confirmado no Mercado Pago e NFS-e cancelada (e101101)!"
              : "Estorno processado com sucesso no Mercado Pago!",
          );
          await loadData();
        }}
      />
    </div>
  );
}
