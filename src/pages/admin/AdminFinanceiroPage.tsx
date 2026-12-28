import { useCallback, useMemo, useState, useEffect } from "react";
import { Link } from "react-router-dom";
import {
  Download,
  TrendingUp,
  Clock,
  Hash,
  Percent,
  Award,
  Gift,
  Building2,
  Search,
  Filter,
  ArrowUpRight,
  ArrowDownLeft,
  Heart,
  Sliders,
  DollarSign,
  CheckCircle2,
  AlertCircle,
  FileText,
  RotateCcw,
  Users
} from "lucide-react";
import { useAccessContext } from "@/hooks/useAccessContext";
import { canSeeAdminItem } from "@/lib/accessControl";
import { Card, GhostButton, Pill } from "@/components/admin/ui";
import { useAdminToast } from "@/components/admin/AdminToast";
import { useTableSort } from "@/hooks/useTableSort";
import { SortableTableHeader } from "@/components/admin/SortableTableHeader";
import {
  AdminRefundConfirmModal,
  type LinkedNfseSummary,
  type RefundModalTarget,
} from "@/components/admin/AdminRefundConfirmModal";
import { supabase } from "@/lib/supabase";
import { trackEvent } from "@/services/AnalyticsService";
import { logSystem } from "@/services/LoggingService";
import { getSaoPauloDateKey } from "@/utils/dateFilter";

// Types matching the system domain
type Periodo = "hoje" | "semana" | "mes" | "ano" | "todos";
type ActiveTab = "geral" | "split" | "categories" | "entities";

type FinancialCategory =
  | "Pizzas"
  | "Adegas"
  | "Barcos"
  | "Pets"
  | "Mototáxi"
  | "Carros"
  | "Diarista"
  | "Ambulante"
  | "Coco & Cia / Reciclagem"
  | "Arte & Cultura"
  | "Geral";

type FinancialTxStatus = "confirmed" | "refunded" | "pending" | "attempt_failed";

interface TransactionRow {
  id: string;
  date: string;
  category: FinancialCategory;
  type: "entrada" | "saida" | "split" | "doacao";
  description: string;
  amount: number;
  status: FinancialTxStatus;
  statusLabel?: string;
  paymentMethod?: string;
  providerAmount?: number;
  ubtAmount?: number;
  totalUbtFee?: number;
  taxaUbtPctApplied?: number;
  cardFeeAmount?: number;
  entityAmount?: number;
  entityId?: string | null;
  prizeWorkerAmount?: number;
  prizeConsumerAmount?: number;
  godparentTomadorAmount?: number;
  godparentPrestadorAmount?: number;
  serviceId?: string;
  serviceType?: string;
  gatewayPaymentId?: string;
  recipient?: string;
  isRefundablePayment?: boolean;
  escrowReleaseState?: "retido_pin" | "liberado" | null;
}

const CANONICAL_CATEGORIES: ReadonlyArray<{
  name: Exclude<FinancialCategory, "Geral">;
  color: string;
  bg: string;
  exemptNote?: string;
}> = [
  { name: "Pizzas", color: "#F97316", bg: "rgba(249,115,22,0.12)" },
  { name: "Adegas", color: "#EC4899", bg: "rgba(236,72,153,0.12)" },
  { name: "Barcos", color: "#38BDF8", bg: "rgba(56,189,248,0.12)" },
  { name: "Pets", color: "#10B981", bg: "rgba(16,185,129,0.12)" },
  { name: "Mototáxi", color: "#2B6EE8", bg: "rgba(43,110,232,0.10)" },
  { name: "Carros", color: "#06B6D4", bg: "rgba(6,182,212,0.12)" },
  { name: "Diarista", color: "#0DB87E", bg: "rgba(13,184,126,0.10)" },
  { name: "Ambulante", color: "#F5A623", bg: "rgba(245,166,35,0.12)" },
  { name: "Coco & Cia / Reciclagem", color: "#9B59B6", bg: "rgba(155,89,182,0.12)" },
  { name: "Arte & Cultura", color: "#A855F7", bg: "rgba(168,85,247,0.12)", exemptNote: "Isento 0%" },
];

const CATEGORY_STYLE_MAP: Record<FinancialCategory, { color: string; bg: string }> = {
  Pizzas: { color: "#F97316", bg: "rgba(249,115,22,0.12)" },
  Adegas: { color: "#EC4899", bg: "rgba(236,72,153,0.12)" },
  Barcos: { color: "#38BDF8", bg: "rgba(56,189,248,0.12)" },
  Pets: { color: "#10B981", bg: "rgba(16,185,129,0.12)" },
  Mototáxi: { color: "#2B6EE8", bg: "rgba(43,110,232,0.10)" },
  Carros: { color: "#06B6D4", bg: "rgba(6,182,212,0.12)" },
  Diarista: { color: "#0DB87E", bg: "rgba(13,184,126,0.10)" },
  Ambulante: { color: "#F5A623", bg: "rgba(245,166,35,0.12)" },
  "Coco & Cia / Reciclagem": { color: "#9B59B6", bg: "rgba(155,89,182,0.12)" },
  "Arte & Cultura": { color: "#A855F7", bg: "rgba(168,85,247,0.12)" },
  Geral: { color: "#94A3B8", bg: "rgba(148,163,184,0.12)" },
};

export function mapServiceTypeToCategory(serviceType?: string | null): FinancialCategory {
  const s = String(serviceType || "").trim().toLowerCase();
  if (s === "pizza" || s === "pizzas" || s === "pizzaria") return "Pizzas";
  if (s === "adega" || s === "adegas") return "Adegas";
  if (s === "barco" || s === "barcos" || s === "barco_reserva") return "Barcos";
  if (s === "pet" || s === "pets" || s === "pet_pedido" || s === "pet_pedidos" || s === "pet_servico" || s === "pet_servicos") return "Pets";
  if (s === "mototaxi" || s === "mototaxista" || s === "mototaxistas") return "Mototáxi";
  if (s === "carro" || s === "carros") return "Carros";
  if (s === "diarista" || s === "diaristas") return "Diarista";
  if (s === "ambulante" || s === "ambulantes") return "Ambulante";
  if (s === "coco" || s === "reciclagem" || s === "coleta_seletiva" || s === "coco_cia") {
    return "Coco & Cia / Reciclagem";
  }
  if (s === "arte_cultura" || s === "arte" || s === "cultura") return "Arte & Cultura";
  return "Geral";
}

export interface EffectiveUbtFeePctInput {
  taxaUbtPctAplicada?: number | null;
  subtotalProdutos?: number | null;
  baseAmount?: number | null;
  taxaEntrega?: number | null;
  grossAmount?: number | null;
  cardFeeAmount?: number | null;
  totalUbtFee?: number | null;
  entityAmount?: number | null;
  entityPercent?: number | null;
}

export function computeEffectiveUbtFeePercent(
  input: EffectiveUbtFeePctInput,
): number | undefined {
  const rawPct = Number(input.taxaUbtPctAplicada ?? 0);
  if (Number.isFinite(rawPct) && rawPct > 0) {
    return Number(rawPct.toFixed(2));
  }

  const totalUbtFee = Number(input.totalUbtFee ?? 0);
  if (!Number.isFinite(totalUbtFee) || totalUbtFee <= 0) {
    return undefined;
  }

  const subtotalProdutos = Number(input.subtotalProdutos ?? 0);
  if (Number.isFinite(subtotalProdutos) && subtotalProdutos > 0) {
    return Number(((totalUbtFee / subtotalProdutos) * 100).toFixed(2));
  }

  const baseAmount = Number(input.baseAmount ?? 0);
  const taxaEntrega = Number(input.taxaEntrega ?? 0);
  if (
    Number.isFinite(baseAmount) &&
    baseAmount > 0 &&
    Number.isFinite(taxaEntrega) &&
    taxaEntrega > 0 &&
    baseAmount > taxaEntrega
  ) {
    const productBase = baseAmount - taxaEntrega;
    return Number(((totalUbtFee / productBase) * 100).toFixed(2));
  }

  // Quando a RPC não retorna subtotal_produtos nem taxa_entrega, entity_amount
  // representa 0,5% da base real de produtos/serviço (isenta de frete e taxa de cartão).
  const entityAmt = Number(input.entityAmount ?? 0);
  const entityPct = Number(input.entityPercent ?? 0.5);
  if (
    Number.isFinite(entityAmt) &&
    entityAmt > 0 &&
    Number.isFinite(entityPct) &&
    entityPct > 0
  ) {
    const inferredProductBase = entityAmt / (entityPct / 100);
    if (inferredProductBase > 0) {
      const inferredPct = (totalUbtFee / inferredProductBase) * 100;
      if (Number.isFinite(inferredPct) && inferredPct > 0 && inferredPct <= 50) {
        return Number(inferredPct.toFixed(1));
      }
    }
  }

  if (Number.isFinite(baseAmount) && baseAmount > 0) {
    return Number(((totalUbtFee / baseAmount) * 100).toFixed(2));
  }

  const grossAmount = Number(input.grossAmount ?? 0);
  const cardFeeAmount = Number(input.cardFeeAmount ?? 0);
  const netOfCard =
    Number.isFinite(grossAmount) && Number.isFinite(cardFeeAmount) && cardFeeAmount > 0
      ? grossAmount - cardFeeAmount
      : grossAmount;
  if (Number.isFinite(netOfCard) && netOfCard > 0) {
    return Number(((totalUbtFee / netOfCard) * 100).toFixed(2));
  }

  return undefined;
}

const formatPaymentMethodLabel = (method?: string | null): string => {
  const m = String(method || "").trim().toLowerCase();
  if (m.includes("pix")) return "PIX";
  if (["card", "cartao", "cartão", "credit", "debit", "visa", "master"].some((tok) => m.includes(tok))) return "Cartão";
  if (["cash", "dinheiro", "por_fora"].some((tok) => m.includes(tok))) return "Dinheiro";
  return "Outro";
};

const ENTITY_BADGE_PALETTE = ["#00E676", "#38BDF8", "#A855F7", "#F59E0B", "#EC4899"];

interface RealAssociationRow {
  id: string;
  name?: string | null;
  nome?: string | null;
  cnpj?: string | null;
  categoria?: string | null;
  is_active?: boolean | null;
}

const buildEntityAcronym = (label: string): string => {
  const words = label
    .replace(/[^a-zA-ZÀ-ÿ0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2);
  if (words.length === 0) return "ENT";
  return words
    .slice(0, 3)
    .map((w) => w[0]?.toUpperCase() || "")
    .join("");
};

const formatBR = (n: number) =>
  "R$ " + n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const PAGE_SIZE = 10;

export default function AdminFinanceiroPage() {
  const toast = useAdminToast();
  const { context: accessCtx } = useAccessContext();
  const [periodo, setPeriodo] = useState<Periodo>("mes");
  const [activeTab, setActiveTab] = useState<ActiveTab>("geral");
  const [page, setPage] = useState(0);
  
  // Table search and filters (padrão = Confirmados para não poluir com tentativas recusadas/abandonadas)
  const [searchQuery, setSearchQuery] = useState("");
  const [filterCategory, setFilterCategory] = useState<string>("all");
  const [filterType, setFilterType] = useState<string>("confirmed");

  // Real Database state
  const [loading, setLoading] = useState(true);
  const [payments, setPayments] = useState<any[]>([]);
  const [splits, setSplits] = useState<any[]>([]);
  const [payouts, setPayouts] = useState<any[]>([]);
  const [disputes, setDisputes] = useState<any[]>([]);
  const [refunds, setRefunds] = useState<any[]>([]);
  const [cancellations, setCancellations] = useState<any[]>([]);
  const [realAssociations, setRealAssociations] = useState<RealAssociationRow[]>([]);
  const [splitMetaById, setSplitMetaById] = useState<Record<string, any>>({});
  const [nfseByOrigin, setNfseByOrigin] = useState<Record<string, LinkedNfseSummary>>({});
  const [refundTarget, setRefundTarget] = useState<RefundModalTarget | null>(null);

  // Simulation & DB-backed split settings (fonte única: platform_financial_settings id = 1)
  const [simSplit, setSimSplit] = useState({
    prestador: 82.5,
    ubt: 15.0,
    premioTrab: 0.5,
    premioCons: 0.5,
    entidades: 0.5,
    padrinhoTomador: 0.5,
    padrinhoPrestador: 0.5,
  });
  const [dbSplit, setDbSplit] = useState({
    prestador: 82.5,
    ubt: 15.0,
    ubtTotal: 17.5,
    premioTrab: 0.5,
    premioCons: 0.5,
    entidades: 0.5,
    padrinhoTomador: 0.5,
    padrinhoPrestador: 0.5,
    cardFeePercent: 4.99,
    minPayoutAmount: 10.0,
    caixinhasPayoutDay: 10,
    thirdPartyPayoutDay: 15,
  });
  const [cardFeeInput, setCardFeeInput] = useState(4.99);
  const [savingSplit, setSavingSplit] = useState(false);

  const loadPlatformSplit = useCallback(async () => {
    try {
      const { data } = await supabase
        .from("platform_financial_settings")
        .select(
          "ubt_total_fee_percent, ubt_profit_percent, premio_trabalhador_percent, premio_consumidor_percent, godparent_tomador_percent, godparent_prestador_percent, associacao_percent, credit_card_fee_percent, min_payout_amount, caixinhas_payout_day, third_party_payout_day",
        )
        .eq("id", 1)
        .maybeSingle();
      if (data) {
        const row = data as any;
        const ubt = Number(row.ubt_profit_percent ?? 15.0);
        const premioTrab = Number(row.premio_trabalhador_percent ?? 0.5);
        const premioCons = Number(row.premio_consumidor_percent ?? 0.5);
        const entidades = Number(row.associacao_percent ?? 0.5);
        const padrinhoTomador = Number(row.godparent_tomador_percent ?? 0.5);
        const padrinhoPrestador = Number(row.godparent_prestador_percent ?? 0.5);
        const ubtTotal = Number(
          (ubt + premioTrab + premioCons + entidades + padrinhoTomador + padrinhoPrestador).toFixed(2),
        );
        const prestador = Number((100 - ubtTotal).toFixed(2));
        const cardFeePercent = Number(row.credit_card_fee_percent ?? 4.99);

        setDbSplit({
          prestador,
          ubt,
          ubtTotal,
          premioTrab,
          premioCons,
          entidades,
          padrinhoTomador,
          padrinhoPrestador,
          cardFeePercent,
          minPayoutAmount: Number(row.min_payout_amount ?? 10),
          caixinhasPayoutDay: Number(row.caixinhas_payout_day ?? 10),
          thirdPartyPayoutDay: Number(row.third_party_payout_day ?? 15),
        });
        setSimSplit({
          prestador,
          ubt,
          premioTrab,
          premioCons,
          entidades,
          padrinhoTomador,
          padrinhoPrestador,
        });
        setCardFeeInput(cardFeePercent);
      }
    } catch {
      // keep defaults
    }
  }, []);

  const fetchData = useCallback(async () => {
    const startTime = Date.now();
    try {
      setLoading(true);
      const [
        rpcTxResult,
        { data: payoutData },
        { data: disputeData },
        { data: refundData },
        { data: cancelData },
        nfseResult,
        assocResult,
        splitMetaResult,
      ] = await Promise.all([
        (supabase as any).rpc("admin_list_financial_transactions"),
        supabase.from("payouts").select("*"),
        supabase.from("disputes").select("*"),
        supabase.from("refunds").select("*"),
        supabase.from("cancellations").select("*"),
        Promise.resolve()
          .then(() =>
            supabase
              .from("nfse_emissoes")
              .select("id, origem_id, numero_dps, status, chave_acesso")
              .eq("status", "authorized")
              .order("created_at", { ascending: false }),
          )
          .catch(() => ({ data: [] as any[] })),
        Promise.resolve()
          .then(() =>
            supabase
              .from("associations")
              .select("id, name, nome, cnpj, categoria, is_active")
              .eq("is_active", true)
              .order("created_at", { ascending: true }),
          )
          .catch(() => ({ data: [] as RealAssociationRow[] })),
        Promise.resolve()
          .then(() =>
            supabase
              .from("pagamentos_split")
              .select(
                "id, taxa_ubt_pct_aplicada, subtotal_produtos, taxa_entrega, card_fee_amount, payment_method_fee_amount, base_amount, provider_payout_status",
              ),
          )
          .catch(() => ({ data: [] as any[] })),
      ]);

      let realTransactions: any[] = [];
      if (!rpcTxResult.error && Array.isArray(rpcTxResult.data)) {
        realTransactions = rpcTxResult.data;
      } else {
        // Fallback directly to pagamentos_split if RPC is unavailable
        const { data: fallbackSplits } = await supabase
          .from("pagamentos_split")
          .select("*")
          .order("created_at", { ascending: false });
        realTransactions = fallbackSplits || [];
      }

      const nextSplitMeta: Record<string, any> = {};
      if (Array.isArray(splitMetaResult?.data)) {
        for (const row of splitMetaResult.data as any[]) {
          if (row?.id) {
            nextSplitMeta[String(row.id)] = row;
          }
        }
      }

      const nfseMap: Record<string, LinkedNfseSummary> = {};
      if (Array.isArray(nfseResult?.data)) {
        for (const row of nfseResult.data as any[]) {
          const oid = row?.origem_id ? String(row.origem_id) : "";
          if (oid && !nfseMap[oid]) {
            nfseMap[oid] = {
              id: String(row.id),
              numero_dps: row.numero_dps ?? null,
              status: String(row.status),
              chave_acesso: row.chave_acesso ?? null,
            };
          }
        }
      }

      const duration = Date.now() - startTime;

      setPayments(realTransactions);
      setSplits(realTransactions);
      setSplitMetaById(nextSplitMeta);
      setNfseByOrigin(nfseMap);
      setRealAssociations(
        Array.isArray(assocResult?.data)
          ? (assocResult.data as RealAssociationRow[]).filter((a) => a.is_active !== false)
          : [],
      );
      if (payoutData) setPayouts(payoutData);
      if (disputeData) setDisputes(disputeData);
      if (refundData) setRefunds(refundData);
      if (cancelData) setCancellations(cancelData);

      logSystem("INFO", "PAYMENTS", "fetch_financial_dashboard", "success", duration, undefined, undefined, {
        paymentsCount: realTransactions.length,
        payoutsCount: payoutData?.length || 0
      });
    } catch (err: any) {
      const duration = Date.now() - startTime;
      logSystem("ERROR", "PAYMENTS", "fetch_financial_dashboard", "failed", duration, err.message, err.code);
      console.error("Erro ao carregar dados financeiros reais:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
    void loadPlatformSplit();
  }, [fetchData, loadPlatformSplit]);

  // Merge database tables into transaction list
  const allTransactions = useMemo(() => {
    const txs: TransactionRow[] = [];

    // Map real PIX & Card transactions from pagamentos_split / admin_list_financial_transactions
    payments.forEach((p) => {
      const rawStatus = String(p.status || "").toLowerCase();
      const validStatus: TransactionRow["status"] =
        ["approved", "paid", "confirmed", "captured", "authorized"].includes(rawStatus)
          ? "confirmed"
          : ["refunded", "charged_back", "chargeback"].includes(rawStatus)
            ? "refunded"
            : ["pending", "in_process", "in_mediation"].includes(rawStatus)
              ? "pending"
              : "attempt_failed";

      const category = mapServiceTypeToCategory(p.service_type);
      const methodLabel = formatPaymentMethodLabel(p.payment_method);
      const shortService = p.service_id ? ` · #${String(p.service_id).slice(0, 8).toUpperCase()}` : "";
      const meta = splitMetaById[String(p.id)] || {};
      const grossAmount = Number(p.charged_amount ?? p.total_amount ?? p.amount ?? 0);
      const baseAmount = Number(p.base_amount ?? meta.base_amount ?? 0);
      const providerAmt = Number(p.provider_amount ?? 0);

      const ubtAmt = Number(p.ubt_amount ?? 0);
      const entityAmt = Number(p.entity_amount ?? 0);
      const prizeWorkerAmt = Number(p.prize_worker_amount ?? 0);
      const prizeConsumerAmt = Number(p.prize_consumer_amount ?? 0);
      const godparentTomadorAmt = Number(p.godparent_tomador_amount ?? 0);
      const godparentPrestadorAmt = Number(p.godparent_prestador_amount ?? 0);
      const godparentFallback =
        godparentTomadorAmt + godparentPrestadorAmt > 0
          ? godparentTomadorAmt + godparentPrestadorAmt
          : Number(p.godparent_amount ?? 0);
      const totalRowUbtFee = Number(
        (
          p.application_fee ??
          p.application_fee_amount ??
          ubtAmt + entityAmt + prizeWorkerAmt + prizeConsumerAmt + godparentFallback
        ).toFixed(2),
      );
      const explicitCardFee = Number(
        p.card_fee_amount ??
          meta.card_fee_amount ??
          p.payment_method_fee_amount ??
          meta.payment_method_fee_amount ??
          0,
      );
      const derivedCardFee =
        Number.isFinite(explicitCardFee) && explicitCardFee > 0
          ? Number(explicitCardFee.toFixed(2))
          : baseAmount > 0 && grossAmount > baseAmount + 0.005
            ? Number((grossAmount - baseAmount).toFixed(2))
            : methodLabel === "Cartão" && grossAmount > providerAmt + totalRowUbtFee + 0.005
              ? Number((grossAmount - providerAmt - totalRowUbtFee).toFixed(2))
              : 0;
      const derivedPct = computeEffectiveUbtFeePercent({
        taxaUbtPctAplicada: p.taxa_ubt_pct_aplicada ?? meta.taxa_ubt_pct_aplicada,
        subtotalProdutos: p.subtotal_produtos ?? meta.subtotal_produtos,
        baseAmount,
        taxaEntrega: p.taxa_entrega ?? meta.taxa_entrega,
        grossAmount,
        cardFeeAmount: derivedCardFee,
        totalUbtFee: totalRowUbtFee,
        entityAmount: entityAmt,
        entityPercent: dbSplit.entidades,
      });

      let statusLabel = "Confirmado";
      let description = `${category}${shortService} via ${methodLabel}`;
      if (validStatus === "refunded") {
        statusLabel = "Estornado";
        description = `${category}${shortService} · Estornado (${methodLabel})`;
      } else if (validStatus === "pending") {
        statusLabel = "Pendente";
      } else if (validStatus === "attempt_failed") {
        if (methodLabel === "PIX") {
          statusLabel = "Tentativa não concluída (PIX)";
          description = `${category}${shortService} · Tentativa não concluída (PIX)`;
        } else if (methodLabel === "Cartão") {
          statusLabel = "Cartão recusado";
          description = `${category}${shortService} · Cartão recusado`;
        } else {
          statusLabel = "Tentativa cancelada";
          description = `${category}${shortService} · Tentativa cancelada`;
        }
      }

      // Para pagamentos confirmados ou estornados, usa a data efetiva de liquidação (`updated_at`)
      // quando mais recente que `created_at`, garantindo que pedidos pagos hoje (mesmo criados antes)
      // apareçam em "Hoje" e "Últimos 7 dias".
      const effectiveDate =
        validStatus === "confirmed" || validStatus === "refunded"
          ? p.updated_at || p.created_at || new Date().toISOString()
          : p.created_at || p.updated_at || new Date().toISOString();

      const rawPayoutStatus = String(
        p.provider_payout_status ?? meta.provider_payout_status ?? "",
      ).toLowerCase();
      const rawServiceTypeLower = String(p.service_type || "").toLowerCase();
      const isEscrowCategory = [
        "mototaxi",
        "carro",
        "ambulante",
        "barcos",
        "barco",
        "diarista",
        "diaristas",
        "pet_pedido",
        "pet_pedidos",
        "pet_servico",
        "pet_servicos",
      ].includes(rawServiceTypeLower);
      const escrowReleaseState: TransactionRow["escrowReleaseState"] =
        validStatus === "confirmed" && isEscrowCategory
          ? rawPayoutStatus === "pending"
            ? "retido_pin"
            : rawPayoutStatus === "paid"
              ? "liberado"
              : null
          : null;

      txs.push({
        id: p.id,
        date: effectiveDate,
        category,
        type: "entrada",
        description,
        amount: grossAmount,
        status: validStatus,
        statusLabel,
        paymentMethod: methodLabel,
        providerAmount: providerAmt,
        ubtAmount: ubtAmt,
        totalUbtFee: totalRowUbtFee,
        taxaUbtPctApplied: derivedPct,
        cardFeeAmount: derivedCardFee,
        entityAmount: entityAmt,
        entityId: p.entity_id ? String(p.entity_id) : null,
        prizeWorkerAmount: prizeWorkerAmt,
        prizeConsumerAmount: prizeConsumerAmt,
        godparentTomadorAmount: godparentTomadorAmt,
        godparentPrestadorAmount: godparentPrestadorAmt,
        serviceId: p.service_id || undefined,
        serviceType: p.service_type || undefined,
        gatewayPaymentId: p.gateway_payment_id || undefined,
        isRefundablePayment: true,
        escrowReleaseState,
      });
    });

    // Map payouts
    payouts.forEach((po) => {
      const validStatus: TransactionRow["status"] =
        po.status === "paid" ? "confirmed" :
        po.status === "failed" ? "attempt_failed" : "pending";

      txs.push({
        id: po.id,
        date: po.created_at || new Date().toISOString(),
        category: "Geral",
        type: "saida",
        description: `Saque Pix #${po.id.slice(0, 4)}`,
        amount: Number(po.amount || 0),
        status: validStatus
      });
    });

    // Map disputes
    disputes.forEach((disp) => {
      const validStatus: TransactionRow["status"] =
        disp.status === "closed" || disp.status.startsWith("resolved") ? "confirmed" : "pending";

      const category = mapServiceTypeToCategory(disp.service_type);

      txs.push({
        id: disp.id,
        date: disp.created_at || new Date().toISOString(),
        category,
        type: "saida",
        description: `Disputa #${disp.id.slice(0, 4)}: ${disp.reason}`,
        amount: Number(disp.amount || 0),
        status: validStatus
      });
    });

    // Map refunds
    refunds.forEach((ref) => {
      const validStatus: TransactionRow["status"] =
        ref.status === "processed" ? "refunded" :
        ref.status === "failed" ? "attempt_failed" : "pending";

      txs.push({
        id: ref.id,
        date: ref.created_at || new Date().toISOString(),
        category: mapServiceTypeToCategory(ref.service_type),
        type: "saida",
        description: `Reembolso #${ref.id.slice(0, 4)} - ${ref.reason}`,
        amount: Number(ref.amount || 0),
        status: validStatus,
        statusLabel: validStatus === "refunded" ? "Estornado" : undefined,
      });
    });

    // Map cancellations
    cancellations.forEach((can) => {
      const category = mapServiceTypeToCategory(can.service_type);

      txs.push({
        id: can.id,
        date: can.created_at || new Date().toISOString(),
        category,
        type: "entrada",
        description: `Cancelamento #${can.id.slice(0, 4)}: ${can.reason}`,
        amount: Number(can.cancellation_fee || 0),
        status: "confirmed"
      });
    });

    return txs.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [payments, splitMetaById, dbSplit.entidades, payouts, disputes, refunds, cancellations]);

  // Filter transactions by selected Period
  const periodFilteredTransactions = useMemo(() => {
    const now = new Date();
    if (periodo === "hoje") {
      const todayKey = getSaoPauloDateKey(now);
      return allTransactions.filter((t) => {
        const dt = new Date(t.date);
        return !Number.isNaN(dt.getTime()) && getSaoPauloDateKey(dt) === todayKey;
      });
    }
    const limitDate = new Date();
    if (periodo === "semana") limitDate.setDate(now.getDate() - 7);
    else if (periodo === "mes") limitDate.setDate(now.getDate() - 30);
    else if (periodo === "ano") limitDate.setFullYear(now.getFullYear() - 1);
    else return allTransactions; // "todos"

    return allTransactions.filter((t) => new Date(t.date) >= limitDate);
  }, [allTransactions, periodo]);

  // Volume calculations for the active period
  const financialTotals = useMemo(() => {
    const confirmedPayments = periodFilteredTransactions.filter(t => t.type === "entrada" && t.status === "confirmed");
    const pendingPayments = periodFilteredTransactions.filter(t => t.type === "entrada" && t.status === "pending");
    
    const totalGmv = confirmedPayments.reduce((acc, t) => acc + t.amount, 0);
    const totalPending = pendingPayments.reduce((acc, t) => acc + t.amount, 0);
    const totalTransactions = confirmedPayments.length + pendingPayments.length;

    // Split breakdowns directly from settled pagamentos_split rows in the active period
    const platformRevenue = confirmedPayments.reduce((acc, t) => acc + Number(t.ubtAmount || 0), 0);
    const totalUbtFee = confirmedPayments.reduce(
      (acc, t) => acc + Number(t.totalUbtFee ?? t.ubtAmount ?? 0),
      0,
    );
    const prizeWorker = confirmedPayments.reduce((acc, t) => acc + Number(t.prizeWorkerAmount || 0), 0);
    const prizeConsumer = confirmedPayments.reduce((acc, t) => acc + Number(t.prizeConsumerAmount || 0), 0);
    const awardsAccumulated = prizeWorker + prizeConsumer;

    const collectiveDonations = confirmedPayments.reduce((acc, t) => acc + Number(t.entityAmount || 0), 0);
    const providerVolume = confirmedPayments.reduce((acc, t) => acc + Number(t.providerAmount || 0), 0);
    const godparentTomador = confirmedPayments.reduce((acc, t) => acc + Number(t.godparentTomadorAmount || 0), 0);
    const godparentPrestador = confirmedPayments.reduce((acc, t) => acc + Number(t.godparentPrestadorAmount || 0), 0);
    const totalGodparents = Number((godparentTomador + godparentPrestador).toFixed(2));
    const totalCardFees = Number(
      confirmedPayments.reduce((acc, t) => acc + Number(t.cardFeeAmount || 0), 0).toFixed(2),
    );

    return {
      totalGmv,
      totalPending,
      totalTransactions,
      platformRevenue,
      totalUbtFee,
      awardsAccumulated,
      collectiveDonations,
      providerVolume,
      godparentTomador,
      godparentPrestador,
      totalGodparents,
      totalCardFees,
    };
  }, [periodFilteredTransactions]);

  // Category breakdown calculations (100% das 8 categorias reais fechando exatamente 100% do GMV)
  const categoryData = useMemo(() => {
    return CANONICAL_CATEGORIES.map((meta) => {
      const catConfirmed = periodFilteredTransactions.filter(
        (t) => t.category === meta.name && t.status === "confirmed" && t.type === "entrada",
      );
      const totalAmount = catConfirmed.reduce((acc, t) => acc + t.amount, 0);
      const count = catConfirmed.length;
      const ticketMedio = count > 0 ? totalAmount / count : 0;
      const percentage = financialTotals.totalGmv > 0 ? (totalAmount / financialTotals.totalGmv) * 100 : 0;

      return {
        name: meta.name,
        amount: totalAmount,
        percentage,
        count,
        ticketMedio,
        color: meta.color,
        exemptNote: meta.exemptNote,
      };
    });
  }, [periodFilteredTransactions, financialTotals]);

  // Distribuição real do Fundo Coletivo por Entidade vinculada + parcela oficial "Sem associações vinculadas"
  const entityDistribution = useMemo(() => {
    const confirmedPayments = periodFilteredTransactions.filter(
      (t) => t.type === "entrada" && t.status === "confirmed",
    );
    const totalFund = financialTotals.collectiveDonations;
    const assocById = new Map(realAssociations.map((a) => [String(a.id), a]));
    const allocatedByAssocId = new Map<string, number>();
    let unlinkedAmount = 0;

    for (const tx of confirmedPayments) {
      const val = Number(tx.entityAmount || 0);
      if (val <= 0) continue;
      const eid = tx.entityId ? String(tx.entityId) : "";
      if (eid && assocById.has(eid)) {
        allocatedByAssocId.set(eid, (allocatedByAssocId.get(eid) || 0) + val);
      } else {
        unlinkedAmount += val;
      }
    }

    const linkedEntries = Array.from(allocatedByAssocId.entries())
      .filter(([, amount]) => amount > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([assocId, amount], idx) => {
        const assoc = assocById.get(assocId)!;
        const displayName = String(assoc.nome || assoc.name || "Associação Ativa").trim();
        const pct = totalFund > 0 ? (amount / totalFund) * 100 : 0;
        return {
          id: assocId,
          displayName,
          sigla: buildEntityAcronym(displayName),
          amount,
          pct,
          color: ENTITY_BADGE_PALETTE[idx % ENTITY_BADGE_PALETTE.length],
        };
      });

    const linkedPctSum = linkedEntries.reduce((acc, item) => acc + item.pct, 0);
    const unlinkedPct =
      totalFund > 0
        ? Math.max(0, Number((100 - linkedPctSum).toFixed(1)))
        : linkedEntries.length === 0
          ? 100
          : 0;

    return {
      totalFund,
      linkedEntries,
      unlinkedAmount,
      unlinkedPct,
    };
  }, [periodFilteredTransactions, financialTotals.collectiveDonations, realAssociations]);

  // Calculations for simulated split
  const simulatedTotals = useMemo(() => {
    const gmv = financialTotals.totalGmv;
    const sum = simSplit.prestador + simSplit.ubt + simSplit.premioTrab + simSplit.premioCons + simSplit.entidades + simSplit.padrinhoTomador + simSplit.padrinhoPrestador;
    const isValid = Math.abs(sum - 100.0) < 0.01;

    return {
      isValid,
      sum,
      prestadorVal: (gmv * simSplit.prestador) / 100,
      ubtVal: (gmv * simSplit.ubt) / 100,
      premioTrabVal: (gmv * simSplit.premioTrab) / 100,
      premioConsVal: (gmv * simSplit.premioCons) / 100,
      entidadesVal: (gmv * simSplit.entidades) / 100,
      padrinhoTomadorVal: (gmv * simSplit.padrinhoTomador) / 100,
      padrinhoPrestadorVal: (gmv * simSplit.padrinhoPrestador) / 100
    };
  }, [financialTotals, simSplit]);

  // Filters applied to the table display list
  const tableFilteredTransactions = useMemo(() => {
    const q = searchQuery.toLowerCase();
    return periodFilteredTransactions.filter((t) => {
      const matchesSearch =
        !q ||
        t.description.toLowerCase().includes(q) ||
        t.id.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        (t.serviceId && t.serviceId.toLowerCase().includes(q)) ||
        (t.gatewayPaymentId && t.gatewayPaymentId.toLowerCase().includes(q)) ||
        (t.paymentMethod && t.paymentMethod.toLowerCase().includes(q));
      
      const matchesCategory = filterCategory === "all" || t.category === filterCategory;
      const matchesStatus =
        filterType === "all"
          ? true
          : filterType === "confirmed"
            ? t.status === "confirmed" || t.status === "refunded"
            : filterType === "attempts"
              ? t.status === "attempt_failed"
              : t.status === filterType;

      return matchesSearch && matchesCategory && matchesStatus;
    });
  }, [periodFilteredTransactions, searchQuery, filterCategory, filterType]);

  const txSortExtractors = useMemo(
    () => ({
      id: (t: TransactionRow) => t.id,
      date: (t: TransactionRow) => new Date(t.date || 0).getTime(),
      category: (t: TransactionRow) => t.category,
      method: (t: TransactionRow) => t.paymentMethod || "",
      description: (t: TransactionRow) => t.description,
      amount: (t: TransactionRow) => t.amount,
      provider: (t: TransactionRow) => t.providerAmount ?? -1,
      ubt: (t: TransactionRow) => t.ubtAmount ?? -1,
      status: (t: TransactionRow) => t.statusLabel || t.status,
    }),
    [],
  );

  const {
    sortedRows: sortedTransactions,
    sortConfig: txSort,
    toggleSort: toggleTxSort,
  } = useTableSort(tableFilteredTransactions, txSortExtractors, { key: "date", direction: "desc" }, () => setPage(0));

  const totalTableCount = sortedTransactions.length;
  const pagedTransactions = sortedTransactions.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const totalPages = Math.max(1, Math.ceil(totalTableCount / PAGE_SIZE));

  // Timeline points for Area chart (Daily total confirmed volumes)
  const timelinePoints = useMemo(() => {
    const size = periodo === "semana" ? 7 : 15;
    const points = [...Array(size)].map((_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - (size - 1 - i));
      d.setHours(0, 0, 0, 0);
      return d;
    });

    return points.map((d) => {
      const next = new Date(d);
      next.setDate(d.getDate() + 1);
      const dayTx = periodFilteredTransactions.filter((t) => {
        const td = new Date(t.date);
        return td >= d && td < next && t.status === "confirmed" && t.type === "entrada";
      });
      const realAmount = dayTx.reduce((a, t) => a + t.amount, 0);
      
      return {
        label: d.toLocaleDateString("pt-BR", { day: "numeric", month: "short" }),
        amount: realAmount
      };
    });
  }, [periodFilteredTransactions, periodo]);

  const maxTimelineVal = Math.max(1, ...timelinePoints.map((p) => p.amount));

  const exportCsv = () => {
    const csvContent =
      "ID,Data,Categoria,Descricao,Valor,Status\n" +
      tableFilteredTransactions
        .map((t) => `${t.id},${t.date},${t.category},"${t.description}",${t.amount.toFixed(2)},${t.status}`)
        .join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `ubt-relatorio-financeiro-${periodo}.csv`);
    link.click();
    URL.revokeObjectURL(url);
    toast.show("Relatório CSV exportado com sucesso!");
  };

  const handleSliderChange = (key: keyof typeof simSplit, val: number) => {
    setSimSplit((prev) => ({
      ...prev,
      [key]: parseFloat(val.toFixed(1))
    }));
  };

  const resetSliders = () => {
    setSimSplit({
      prestador: dbSplit.prestador,
      ubt: dbSplit.ubt,
      premioTrab: dbSplit.premioTrab,
      premioCons: dbSplit.premioCons,
      entidades: dbSplit.entidades,
      padrinhoTomador: dbSplit.padrinhoTomador,
      padrinhoPrestador: dbSplit.padrinhoPrestador,
    });
    setCardFeeInput(dbSplit.cardFeePercent);
    toast.show("Percentuais restaurados ao valor salvo no banco.");
  };

  const handleSaveSplitToDb = async () => {
    if (!simulatedTotals.isValid || savingSplit) return;
    setSavingSplit(true);
    try {
      const ubtTotal = Number(
        (
          simSplit.ubt +
          simSplit.entidades +
          simSplit.premioTrab +
          simSplit.premioCons +
          simSplit.padrinhoTomador +
          simSplit.padrinhoPrestador
        ).toFixed(2),
      );
      const safeCardFee = Number(Math.max(0, Math.min(20, cardFeeInput)).toFixed(2));

      const { error: rpcErr } = await (supabase as any).rpc("admin_update_financial_settings", {
        p_min_payout_amount: dbSplit.minPayoutAmount,
        p_credit_card_fee_percent: safeCardFee,
        p_caixinhas_payout_day: dbSplit.caixinhasPayoutDay,
        p_third_party_payout_day: dbSplit.thirdPartyPayoutDay,
      });
      if (rpcErr) throw rpcErr;

      const { error: updErr } = await supabase
        .from("platform_financial_settings")
        .update({
          ubt_total_fee_percent: ubtTotal,
          ubt_profit_percent: Number(simSplit.ubt.toFixed(2)),
          associacao_percent: Number(simSplit.entidades.toFixed(2)),
          premio_trabalhador_percent: Number(simSplit.premioTrab.toFixed(2)),
          premio_consumidor_percent: Number(simSplit.premioCons.toFixed(2)),
          godparent_tomador_percent: Number(simSplit.padrinhoTomador.toFixed(2)),
          godparent_prestador_percent: Number(simSplit.padrinhoPrestador.toFixed(2)),
          updated_at: new Date().toISOString(),
        } as any)
        .eq("id", 1);
      if (updErr) throw updErr;

      try {
        await (supabase as any)
          .from("nfse_config_fiscal")
          .update({
            taxa_intermediacao_padrao_pct: ubtTotal,
            updated_at: new Date().toISOString(),
          })
          .eq("id", 1);
      } catch {
        // non-blocking
      }

      await loadPlatformSplit();
      toast.show(`Composição salva no banco (${ubtTotal.toFixed(2).replace(".", ",")}% UBT / ${(100 - ubtTotal).toFixed(2).replace(".", ",")}% Parceiro)!`);
    } catch (err: any) {
      toast.show(`Erro ao salvar split: ${err?.message || "falha inesperada"}`);
    } finally {
      setSavingSplit(false);
    }
  };

  const STATUS_PILL: Record<FinancialTxStatus, { bg: string; color: string; label: string }> = {
    confirmed: { bg: "rgba(13,184,126,0.12)", color: "#0DB87E", label: "Confirmado" },
    refunded: { bg: "rgba(168,85,247,0.14)", color: "#C084FC", label: "Estornado" },
    pending: { bg: "rgba(245,166,35,0.12)", color: "#F5A623", label: "Pendente" },
    attempt_failed: { bg: "rgba(232,64,64,0.10)", color: "#E84040", label: "Tentativa não concluída" },
  };

  return (
    <div style={{ padding: 32 }}>
      {/* Title & CSV Export */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 20 }}>
        <div>
          <h1 style={{ fontFamily: "Syne", fontSize: 24, fontWeight: 700, color: "var(--admin-text)", margin: 0 }}>Financeiro</h1>
          <p style={{ fontFamily: "DM Sans", fontSize: 13, color: "var(--admin-muted)", marginTop: 4 }}>
            Demonstrativos de receita, repasse coletivo e projeção de split.
          </p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <Link
            to="/admin/financeiro/fechamento"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              padding: "9px 16px",
              borderRadius: 10,
              background: "#00E676",
              color: "#09090B",
              fontFamily: "Syne",
              fontSize: 13,
              fontWeight: 800,
              textDecoration: "none",
            }}
          >
            <CheckCircle2 size={16} /> Fechamento &amp; Repasses
          </Link>
          {canSeeAdminItem(accessCtx, "/admin/financeiro/nfse") && (
            <Link
              to="/admin/financeiro/nfse"
              data-testid="financeiro-shortcut-nfse"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
                padding: "9px 14px",
                borderRadius: 10,
                background: "rgba(245,158,11,0.14)",
                border: "1px solid rgba(245,158,11,0.45)",
                color: "#FCD34D",
                fontFamily: "Syne",
                fontSize: 13,
                fontWeight: 800,
                textDecoration: "none",
              }}
            >
              <FileText size={16} /> NFS-e Nacional
            </Link>
          )}
          <GhostButton onClick={exportCsv}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <Download size={16} /> Exportar Relatório CSV
            </span>
          </GhostButton>
        </div>
      </div>

      {/* Primary Timeline Filters — Dark Gamer/Bet com "Hoje" em 1º lugar */}
      <div
        data-testid="financeiro-period-chips"
        style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 24 }}
      >
        {[
          { key: "hoje", label: "Hoje" },
          { key: "semana", label: "Últimos 7 dias" },
          { key: "mes", label: "Último mês" },
          { key: "ano", label: "Último ano" },
          { key: "todos", label: "Todo o período" }
        ].map((o) => {
          const active = periodo === o.key;
          return (
            <button
              key={o.key}
              type="button"
              data-testid={`financeiro-period-${o.key}`}
              onClick={() => {
                setPeriodo(o.key as Periodo);
                setPage(0);
              }}
              style={{
                background: active ? "#00E676" : "#121215",
                color: active ? "#09090B" : "#D4D4D8",
                border: active ? "1px solid #00E676" : "1px solid #27272A",
                borderRadius: 999,
                padding: "7px 16px",
                fontFamily: "DM Sans",
                fontSize: 13,
                fontWeight: active ? 800 : 600,
                cursor: "pointer",
                transition: "all 0.2s ease"
              }}
            >
              {o.label}
            </button>
          );
        })}
      </div>

      {/* Tabs navigation */}
      <div style={{ display: "flex", gap: 24, borderBottom: "1px solid var(--admin-border)", marginBottom: 24 }}>
        {[
          { key: "geral", label: "Visão Geral", icon: TrendingUp },
          { key: "split", label: "Split & Simulador", icon: Sliders },
          { key: "categories", label: "Breakdown Categorias", icon: Percent },
          { key: "entities", label: "Impacto Entidades", icon: Heart }
        ].map((t) => {
          const active = activeTab === t.key;
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              onClick={() => setActiveTab(t.key as ActiveTab)}
              style={{
                background: "none",
                border: "none",
                borderBottom: active ? "2.5px solid #0DB87E" : "2.5px solid transparent",
                padding: "10px 4px 12px",
                fontFamily: "Syne",
                fontSize: 14,
                fontWeight: 700,
                color: active ? "#0DB87E" : "var(--admin-subtle)",
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
                transition: "all 0.2s ease"
              }}
            >
              <Icon size={16} />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Tab Contents: Visão Geral */}
      {activeTab === "geral" && (
        <>
          {/* Dashboard KPIs Grid */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16, marginBottom: 24 }}>
            {[
              {
                key: "gmv",
                label: "Volume Total (GMV)",
                value: formatBR(financialTotals.totalGmv),
                sub:
                  financialTotals.totalCardFees > 0
                    ? `Serviços confirmados · Taxa cartão (MP): ${formatBR(financialTotals.totalCardFees)}`
                    : "Serviços confirmados",
                subTestId: "financeiro-kpi-gmv-sub",
                Icon: DollarSign,
                color: "#2B6EE8",
              },
              {
                key: "ubt-net",
                label: `UBT Líquido (${dbSplit.ubt.toFixed(1).replace(".", ",")}%)`,
                value: formatBR(financialTotals.platformRevenue),
                sub: `Taxa UBT Total (${dbSplit.ubtTotal.toFixed(2).replace(".", ",")}% · NFS-e): ${formatBR(financialTotals.totalUbtFee)}`,
                Icon: TrendingUp,
                color: "#0DB87E",
              },
              {
                key: "awards",
                label: `Fundo Prêmios (${(dbSplit.premioTrab + dbSplit.premioCons).toFixed(1).replace(".", ",")}%)`,
                value: formatBR(financialTotals.awardsAccumulated),
                sub: `${dbSplit.premioTrab.toFixed(1).replace(".", ",")}% Trab. + ${dbSplit.premioCons.toFixed(1).replace(".", ",")}% Cons.`,
                Icon: Award,
                color: "#9B59B6",
              },
              {
                key: "entities",
                label: `Entidades Sociais (${dbSplit.entidades.toFixed(1).replace(".", ",")}%)`,
                value: formatBR(financialTotals.collectiveDonations),
                sub: "Fundo social ONGs",
                Icon: Heart,
                color: "#F5A623",
              },
              {
                key: "godparents",
                cardTestId: "financeiro-kpi-godparents",
                label: `Padrinhos (${(dbSplit.padrinhoTomador + dbSplit.padrinhoPrestador).toFixed(1).replace(".", ",")}%)`,
                value: formatBR(financialTotals.totalGodparents),
                sub: `${dbSplit.padrinhoTomador.toFixed(1).replace(".", ",")}% Cliente + ${dbSplit.padrinhoPrestador.toFixed(1).replace(".", ",")}% Vendedor`,
                Icon: Users,
                color: "#10B981",
              },
              {
                key: "providers",
                label: `Repassado Prestadores (${dbSplit.prestador.toFixed(1).replace(".", ",")}% + Frete)`,
                value: formatBR(financialTotals.providerVolume),
                sub: "Volume trabalhadores + frete",
                Icon: Gift,
                color: "var(--admin-subtle)",
              },
            ].map((k) => (
              <Card key={k.key} data-testid={k.cardTestId} style={{ padding: 20, position: "relative" }}>
                <div
                  style={{
                    position: "absolute",
                    top: 18,
                    right: 18,
                    width: 36,
                    height: 36,
                    borderRadius: 8,
                    background: k.color + "16",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <k.Icon size={18} color={k.color} />
                </div>
                <div style={{ fontFamily: "DM Sans", fontSize: 11, fontWeight: 600, color: "var(--admin-muted)", textTransform: "uppercase", letterSpacing: 0.5 }}>
                  {k.label}
                </div>
                <div style={{ fontFamily: "Syne", fontSize: 22, fontWeight: 700, color: "var(--admin-text)", marginTop: 8 }}>
                  {k.value}
                </div>
                <div
                  data-testid={k.subTestId}
                  style={{ fontFamily: "DM Sans", fontSize: 12, color: "var(--admin-subtle)", marginTop: 4 }}
                >
                  {k.sub}
                </div>
              </Card>
            ))}
          </div>

          {/* Area Chart: GMV Progression */}
          <Card style={{ padding: 24, marginBottom: 24 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
              <div>
                <h3 style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 700, color: "var(--admin-text)", margin: 0 }}>Progressão de Volume (GMV)</h3>
                <p style={{ fontFamily: "DM Sans", fontSize: 12, color: "var(--admin-muted)", marginTop: 2 }}>Volume financeiro diário consolidado das entradas confirmadas</p>
              </div>
              <Pill bg="rgba(43,110,232,0.08)" color="#2B6EE8" size="sm">Histórico e Realtime</Pill>
            </div>
            
            {/* SVG Area Line Chart */}
            <div style={{ position: "relative", width: "100%", height: 180 }}>
              <svg width="100%" height="100%" viewBox="0 0 600 160" preserveAspectRatio="none" style={{ overflow: "visible" }}>
                <defs>
                  <linearGradient id="areaGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#0DB87E" stopOpacity="0.3" />
                    <stop offset="100%" stopColor="#0DB87E" stopOpacity="0.0" />
                  </linearGradient>
                </defs>
                
                {/* Grid Lines */}
                <line x1="0" y1="40" x2="600" y2="40" stroke="var(--admin-bg)" strokeWidth="1" />
                <line x1="0" y1="80" x2="600" y2="80" stroke="var(--admin-bg)" strokeWidth="1" />
                <line x1="0" y1="120" x2="600" y2="120" stroke="var(--admin-bg)" strokeWidth="1" />
                
                {/* Render Area path */}
                {(() => {
                  const size = timelinePoints.length;
                  const stepX = 600 / (size - 1);
                  const pathD = timelinePoints.map((p, idx) => {
                    const x = idx * stepX;
                    const y = 140 - (p.amount / maxTimelineVal) * 120;
                    return `${idx === 0 ? "M" : "L"} ${x} ${y}`;
                  }).join(" ");
                  const areaD = `${pathD} L 600 140 L 0 140 Z`;
                  
                  return (
                    <>
                      <path d={areaD} fill="url(#areaGradient)" />
                      <path d={pathD} fill="none" stroke="#0DB87E" strokeWidth="2.5" strokeLinecap="round" />
                    </>
                  );
                })()}

                {/* Circle Dots on points */}
                {timelinePoints.map((p, idx) => {
                  const size = timelinePoints.length;
                  const stepX = 600 / (size - 1);
                  const cx = idx * stepX;
                  const cy = 140 - (p.amount / maxTimelineVal) * 120;
                  return (
                    <g key={idx}>
                      <circle cx={cx} cy={cy} r="4.5" fill="#fff" stroke="#0DB87E" strokeWidth="2" />
                      <text cx={cx} x={cx} y={155} textAnchor="middle" style={{ fontFamily: "DM Sans", fontSize: 8, fill: "var(--admin-muted)" }}>
                        {p.label}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
            
            {/* Chart Legend */}
            <div style={{ display: "flex", gap: 16, marginTop: 14, justifyContent: "center" }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontFamily: "DM Sans", fontSize: 12, color: "var(--admin-subtle)" }}>
                <span style={{ width: 10, height: 10, background: "#0DB87E", borderRadius: 999 }} /> Volume Diário Confirmado (GMV)
              </span>
            </div>
          </Card>
        </>
      )}

      {/* Tab Contents: Split & Simulador */}
      {activeTab === "split" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 24, marginBottom: 24 }}>
          {/* Slider Controls Card */}
          <Card style={{ padding: 24 }}>
            <h3 style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 700, color: "var(--admin-text)", margin: 0 }}>Simulador de Split de Transação</h3>
            <p style={{ fontFamily: "DM Sans", fontSize: 12, color: "var(--admin-muted)", marginTop: 4, marginBottom: 20 }}>
              Simule a distribuição percentual de taxas por transação. A soma total deve ser igual a 100%.
            </p>

            <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              {/* Sliders */}
              {[
                { key: "prestador", label: "Prestador", color: "var(--admin-subtle)" },
                { key: "ubt", label: "Taxa UBT (Plataforma)", color: "#0DB87E" },
                { key: "premioTrab", label: "Prêmio Trabalhador (1/5)", color: "#9B59B6" },
                { key: "premioCons", label: "Prêmio Consumidor (1/11)", color: "#2B6EE8" },
                { key: "entidades", label: "Entidades Coletivo / Social", color: "#F5A623" },
                { key: "padrinhoTomador", label: "Padrinho do Cliente", color: "#0DB87E" },
                { key: "padrinhoPrestador", label: "Padrinho Prestador", color: "#10B981" }
              ].map((slider) => {
                const val = simSplit[slider.key as keyof typeof simSplit];
                return (
                  <div key={slider.key}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                      <span style={{ fontFamily: "DM Sans", fontSize: 13, fontWeight: 600, color: "var(--admin-subtle)" }}>{slider.label}</span>
                      <span style={{ fontFamily: "Syne", fontSize: 14, fontWeight: 700, color: slider.color }}>{val.toFixed(1)}%</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="100"
                      step="0.1"
                      value={val}
                      onChange={(e) => handleSliderChange(slider.key as keyof typeof simSplit, parseFloat(e.target.value))}
                      style={{
                        width: "100%",
                        height: 6,
                        background: "#E2E8F0",
                        borderRadius: 999,
                        outline: "none",
                        accentColor: slider.color,
                        cursor: "pointer"
                      }}
                    />
                  </div>
                );
              })}
            </div>

            {/* Gross-up Cartão */}
            <div style={{ marginTop: 18, paddingTop: 14, borderTop: "1px solid var(--admin-border)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                <div>
                  <span style={{ fontFamily: "DM Sans", fontSize: 13, fontWeight: 600, color: "var(--admin-subtle)" }}>
                    Gross-up Cartão de Crédito (%)
                  </span>
                  <div style={{ fontFamily: "DM Sans", fontSize: 11, color: "var(--admin-muted)" }}>
                    PIX permanece 0,00%; taxa aplicada sobre o checkout no cartão
                  </div>
                </div>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="20"
                  data-testid="financeiro-split-card-fee-input"
                  value={cardFeeInput}
                  onChange={(e) => setCardFeeInput(parseFloat(e.target.value || "0"))}
                  style={{
                    width: 88,
                    height: 36,
                    background: "var(--admin-bg)",
                    border: "1px solid var(--admin-border)",
                    borderRadius: 8,
                    padding: "0 10px",
                    fontFamily: "Syne",
                    fontSize: 14,
                    fontWeight: 700,
                    color: "#00E676",
                    textAlign: "right",
                  }}
                />
              </div>
            </div>

            {/* Sum validation indicator & Persist Button */}
            <div style={{ marginTop: 20, borderTop: "1px solid var(--admin-border)", paddingTop: 18, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                {simulatedTotals.isValid ? (
                  <CheckCircle2 size={18} color="#0DB87E" />
                ) : (
                  <AlertCircle size={18} color="#E84040" />
                )}
                <span style={{ fontFamily: "DM Sans", fontSize: 13, color: "var(--admin-subtle)" }}>
                  Soma Total: <strong>{simulatedTotals.sum.toFixed(1)}%</strong>
                </span>
              </div>
              
              <div style={{ display: "flex", gap: 8 }}>
                <GhostButton onClick={resetSliders} style={{ padding: "6px 12px", fontSize: 12 }}>
                  Restaurar
                </GhostButton>
                <button
                  type="button"
                  data-testid="financeiro-save-split-btn"
                  disabled={!simulatedTotals.isValid || savingSplit}
                  onClick={() => void handleSaveSplitToDb()}
                  style={{
                    padding: "7px 14px",
                    borderRadius: 10,
                    border: "none",
                    background: simulatedTotals.isValid ? "#00E676" : "#27272A",
                    color: simulatedTotals.isValid ? "#09090B" : "#71717A",
                    fontFamily: "Syne",
                    fontSize: 12,
                    fontWeight: 800,
                    cursor: simulatedTotals.isValid && !savingSplit ? "pointer" : "not-allowed",
                  }}
                >
                  {savingSplit ? "Salvando..." : "Salvar Split no Banco"}
                </button>
              </div>
            </div>
            
            {!simulatedTotals.isValid && (
              <div style={{ background: "rgba(232,64,64,0.06)", border: "1px solid rgba(232,64,64,0.15)", borderRadius: 10, padding: "10px 12px", marginTop: 12 }}>
                <p style={{ fontFamily: "DM Sans", fontSize: 12, color: "#E84040", margin: 0, lineHeight: 1.4 }}>
                  ⚠️ A soma das taxas está em {simulatedTotals.sum.toFixed(1)}%. Ajuste os valores para atingir exatamente 100.0% para projetar a divisão.
                </p>
              </div>
            )}
          </Card>

          {/* Projections Card */}
          <Card style={{ padding: 24, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
            <div>
              <h3 style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 700, color: "var(--admin-text)", margin: 0 }}>Projeção de Repasse do Período</h3>
              <p style={{ fontFamily: "DM Sans", fontSize: 12, color: "var(--admin-muted)", marginTop: 4, marginBottom: 20 }}>
                Baseado no volume de <strong>{formatBR(financialTotals.totalGmv)}</strong> do período selecionado.
              </p>

              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                {[
                  { label: "Prestadores", simVal: simulatedTotals.prestadorVal, defaultVal: financialTotals.providerVolume, color: "var(--admin-subtle)", pct: simSplit.prestador },
                  { label: "Plataforma UBT", simVal: simulatedTotals.ubtVal, defaultVal: financialTotals.platformRevenue, color: "#0DB87E", pct: simSplit.ubt },
                  { label: "Prêmio Trabalhador", simVal: simulatedTotals.premioTrabVal, defaultVal: financialTotals.awardsAccumulated * 0.5, color: "#9B59B6", pct: simSplit.premioTrab },
                  { label: "Prêmio Consumidor", simVal: simulatedTotals.premioConsVal, defaultVal: financialTotals.awardsAccumulated * 0.5, color: "#2B6EE8", pct: simSplit.premioCons },
                  { label: "Coletivo (ONGs)", simVal: simulatedTotals.entidadesVal, defaultVal: financialTotals.collectiveDonations, color: "#F5A623", pct: simSplit.entidades },
                  { label: "Padrinho do Cliente", simVal: simulatedTotals.padrinhoTomadorVal, defaultVal: financialTotals.godparentTomador, color: "#0DB87E", pct: simSplit.padrinhoTomador },
                  { label: "Padrinho Prestador", simVal: simulatedTotals.padrinhoPrestadorVal, defaultVal: financialTotals.godparentPrestador, color: "#10B981", pct: simSplit.padrinhoPrestador }
                ].map((p, idx) => (
                  <div key={idx} style={{ background: "var(--admin-bg)", border: "1px solid var(--admin-bg)", borderRadius: 12, padding: 14 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                      <span style={{ fontFamily: "DM Sans", fontSize: 13, fontWeight: 600, color: "var(--admin-subtle)" }}>{p.label}</span>
                      <span style={{ fontFamily: "Syne", fontSize: 12, fontWeight: 700, color: p.color }}>({p.pct.toFixed(1)}%)</span>
                    </div>
                    
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
                      <div>
                        <span style={{ fontFamily: "DM Sans", fontSize: 11, color: "var(--admin-muted)" }}>Padrão UBT:</span>
                        <div style={{ fontFamily: "DM Sans", fontSize: 13, color: "var(--admin-subtle)", fontWeight: 500 }}>{formatBR(p.defaultVal)}</div>
                      </div>
                      <div style={{ textAlign: "right" }}>
                        <span style={{ fontFamily: "DM Sans", fontSize: 11, color: "var(--admin-muted)" }}>Simulado:</span>
                        <div style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 800, color: simulatedTotals.isValid ? "var(--admin-text)" : "var(--admin-muted)" }}>
                          {simulatedTotals.isValid ? formatBR(p.simVal) : "—"}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Tab Contents: Breakdown Categorias */}
      {activeTab === "categories" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 24, marginBottom: 24 }}>
          {/* Categories Rosca Chart */}
          <Card style={{ padding: 24, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
            <h3 style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 700, color: "var(--admin-text)", margin: 0, alignSelf: "flex-start", marginBottom: 24 }}>
              Distribuição do Volume (GMV)
            </h3>
            
            {/* SVG Donut Chart */}
            <div style={{ position: "relative", width: 150, height: 150, marginBottom: 20 }}>
              <svg width="150" height="150" viewBox="0 0 100 100">
                <circle cx="50" cy="50" r="40" fill="none" stroke="var(--admin-bg)" strokeWidth="12" />
                {(() => {
                  let accumulatedOffset = 0;
                  const perimeter = 2 * Math.PI * 40; // 251.2
                  
                  return categoryData.map((c, i) => {
                    const strokeDash =
                      financialTotals.totalGmv > 0
                        ? (c.amount / financialTotals.totalGmv) * perimeter
                        : 0;
                    const strokeOffset = perimeter - strokeDash + accumulatedOffset;
                    accumulatedOffset -= strokeDash;
                    
                    return (
                      <circle
                        key={i}
                        cx="50"
                        cy="50"
                        r="40"
                        fill="none"
                        stroke={c.color}
                        strokeWidth="12"
                        strokeDasharray={`${strokeDash} ${perimeter}`}
                        strokeDashoffset={strokeOffset}
                        transform="rotate(-90 50 50)"
                        style={{ transition: "stroke-dashoffset 0.5s ease" }}
                      />
                    );
                  });
                })()}
              </svg>
              {/* Central Text inside donut */}
              <div style={{ position: "absolute", top: "50%", left: "50%", transform: "translate(-50%, -50%)", textAlign: "center" }}>
                <span style={{ fontFamily: "DM Sans", fontSize: 10, color: "var(--admin-muted)", textTransform: "uppercase" }}>GMV</span>
                <div style={{ fontFamily: "Syne", fontSize: 14, fontWeight: 700, color: "var(--admin-text)" }}>{formatBR(financialTotals.totalGmv).split(",")[0]}</div>
              </div>
            </div>

            {/* Colored Category Legends */}
            <div style={{ width: "100%", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              {categoryData.map((c, i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ width: 10, height: 10, borderRadius: 3, background: c.color }} />
                  <span style={{ fontFamily: "DM Sans", fontSize: 12, color: "var(--admin-subtle)" }}>
                    {c.name}: <strong>{c.percentage.toFixed(1)}%</strong>
                  </span>
                </div>
              ))}
            </div>
          </Card>

          {/* Categories metrics detail table */}
          <Card style={{ padding: 24 }}>
            <h3 style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 700, color: "var(--admin-text)", margin: 0, marginBottom: 16 }}>
              Métricas por Categoria de Serviço
            </h3>
            
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {categoryData.map((c) => (
                <div key={c.name} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid var(--admin-bg)", paddingBottom: 10 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <div style={{ width: 8, height: 28, borderRadius: 2, background: c.color }} />
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <span style={{ fontFamily: "DM Sans", fontSize: 14, fontWeight: 600, color: "var(--admin-text)" }}>{c.name}</span>
                        {c.exemptNote && (
                          <Pill bg="rgba(168,85,247,0.14)" color="#C084FC" size="sm">
                            {c.exemptNote}
                          </Pill>
                        )}
                      </div>
                      <div style={{ fontFamily: "DM Sans", fontSize: 11, color: "var(--admin-muted)" }}>
                        {c.count} transações · Ticket {formatBR(c.ticketMedio)}
                      </div>
                    </div>
                  </div>
                  
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontFamily: "Syne", fontSize: 15, fontWeight: 700, color: "var(--admin-text)" }}>
                      {formatBR(c.amount)}
                    </div>
                    <span style={{ fontFamily: "DM Sans", fontSize: 11, color: c.color, fontWeight: 600 }}>
                      {c.percentage.toFixed(1)}% do GMV
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {/* Tab Contents: Impacto Entidades (Coletivo) */}
      {activeTab === "entities" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 24, marginBottom: 24 }}>
          {/* Fund Details */}
          <Card style={{ padding: 24 }}>
            <h3 style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 700, color: "var(--admin-text)", margin: 0 }}>
              Fundo Coletivo de Solidariedade
            </h3>
            <p style={{ fontFamily: "DM Sans", fontSize: 12, color: "var(--admin-muted)", marginTop: 4, marginBottom: 20 }}>
              Corresponde a <strong>0,5%</strong> do volume de serviços transacionados na plataforma, destinado a apoiar entidades e ONGs de Ubatuba.
            </p>

            <div style={{ background: "rgba(155, 89, 182, 0.06)", border: "1px dashed rgba(155, 89, 182, 0.25)", borderRadius: 14, padding: 20, textAlign: "center", marginBottom: 20 }}>
              <Building2 size={36} color="#9B59B6" style={{ margin: "0 auto 12px" }} />
              <div style={{ fontFamily: "DM Sans", fontSize: 12, color: "var(--admin-muted)", textTransform: "uppercase" }}>Arrecadado no Período</div>
              <div style={{ fontFamily: "Syne", fontSize: 28, fontWeight: 800, color: "#9B59B6", marginTop: 6 }}>
                {formatBR(financialTotals.collectiveDonations)}
              </div>
            </div>

            <p style={{ fontFamily: "DM Sans", fontSize: 12, color: "var(--admin-subtle)", margin: 0, lineHeight: 1.5 }}>
              💡 O fundo do Coletivo é recolhido a cada transação confirmada no Superapp e dividido proporcionalmente entre as ONGs habilitadas de acordo com as preferências selecionadas pelos clientes na finalização de seus pedidos.
            </p>
          </Card>

          {/* Recipient Entities List — 100% Dados Reais do Banco + Categoria Oficial "Sem associações vinculadas" */}
          <Card style={{ padding: 24 }}>
            <h3 style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 700, color: "var(--admin-text)", margin: 0, marginBottom: 16 }}>
              Repasses Proporcionais por Entidade
            </h3>

            <div data-testid="impacto-entidades-real-list" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {entityDistribution.linkedEntries.map((item) => (
                <div
                  key={item.id}
                  data-testid={`impacto-entidade-row-${item.id}`}
                  style={{
                    background: "var(--admin-bg)",
                    border: "1px solid var(--admin-border)",
                    borderRadius: 12,
                    padding: 14,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 10 }}>
                    <div>
                      <span style={{ fontFamily: "DM Sans", fontSize: 14, fontWeight: 600, color: "var(--admin-text)" }}>
                        {item.displayName}
                      </span>
                      <div style={{ marginTop: 4 }}>
                        <Pill bg={item.color + "16"} color={item.color} size="sm">
                          {item.sigla} · {item.pct.toFixed(1)}%
                        </Pill>
                      </div>
                    </div>

                    <div style={{ textAlign: "right" }}>
                      <span style={{ fontFamily: "DM Sans", fontSize: 11, color: "var(--admin-muted)" }}>Total Destinado</span>
                      <div style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 800, color: "var(--admin-text)", marginTop: 2 }}>
                        {formatBR(item.amount)}
                      </div>
                    </div>
                  </div>

                  {/* Share Bar */}
                  <div style={{ width: "100%", background: "var(--admin-border)", height: 6, borderRadius: 99 }}>
                    <div style={{ width: `${Math.min(100, Math.max(0, item.pct))}%`, height: "100%", background: item.color, borderRadius: 99 }} />
                  </div>
                </div>
              ))}

              {/* Linha/Card oficial obrigatória: Sem associações vinculadas */}
              <div
                data-testid="impacto-entidades-sem-vinculo"
                style={{
                  background: "var(--admin-bg)",
                  border: "1px solid rgba(148, 163, 184, 0.35)",
                  borderRadius: 12,
                  padding: 14,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 10 }}>
                  <div>
                    <span style={{ fontFamily: "DM Sans", fontSize: 14, fontWeight: 700, color: "var(--admin-text)" }}>
                      Sem associações vinculadas
                    </span>
                    <div style={{ marginTop: 4 }}>
                      <Pill bg="rgba(148,163,184,0.16)" color="#CBD5E1" size="sm">
                        SEM VÍNCULO · {entityDistribution.unlinkedPct.toFixed(1)}%
                      </Pill>
                    </div>
                  </div>

                  <div style={{ textAlign: "right" }}>
                    <span style={{ fontFamily: "DM Sans", fontSize: 11, color: "var(--admin-muted)" }}>
                      Parcela sem Associação
                    </span>
                    <div style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 800, color: "var(--admin-text)", marginTop: 2 }}>
                      {formatBR(entityDistribution.unlinkedAmount)}
                    </div>
                  </div>
                </div>

                <div style={{ width: "100%", background: "var(--admin-border)", height: 6, borderRadius: 99 }}>
                  <div
                    style={{
                      width: `${Math.min(100, Math.max(0, entityDistribution.unlinkedPct))}%`,
                      height: "100%",
                      background: "#94A3B8",
                      borderRadius: 99,
                    }}
                  />
                </div>
                <p style={{ fontFamily: "DM Sans", fontSize: 11, color: "var(--admin-muted)", marginTop: 8, marginBottom: 0 }}>
                  Parcela do fundo coletivo cuja transação ainda não possui associação vinculada.
                </p>
              </div>

              {financialTotals.collectiveDonations <= 0 && (
                <div
                  data-testid="impacto-entidades-empty-state"
                  style={{
                    background: "rgba(255,255,255,0.03)",
                    border: "1px dashed var(--admin-border)",
                    borderRadius: 12,
                    padding: "16px 14px",
                    textAlign: "center",
                  }}
                >
                  <p style={{ fontFamily: "DM Sans", fontSize: 12, fontWeight: 600, color: "var(--admin-text)", margin: 0 }}>
                    Nenhuma associação/entidade habilitada com repasses registrados neste período.
                  </p>
                  <p style={{ fontFamily: "DM Sans", fontSize: 11, color: "var(--admin-muted)", marginTop: 4, marginBottom: 0 }}>
                    {realAssociations.length > 0
                      ? `${realAssociations.length} associação(ões) ativa(s) cadastrada(s) no banco — aguardando transações confirmadas com fundo coletivo no período.`
                      : "Cadastre e ative associações ou ONGs em Entidades & Associações para visualizar a distribuição real."}
                  </p>
                </div>
              )}
            </div>
          </Card>
        </div>
      )}

      {/* Advanced Search & Filtering Tabela Card */}
      <Card style={{ padding: 0, overflow: "hidden" }}>
        {/* Table Search & Filters bar */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", justifyContent: "space-between", padding: "16px 20px", borderBottom: "1px solid var(--admin-border)", background: "var(--admin-bg)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontFamily: "Syne", fontSize: 15, fontWeight: 700, color: "var(--admin-text)" }}>Transações do Período</span>
            <Pill bg="rgba(71,85,105,0.08)" color="var(--admin-subtle)" size="sm">{totalTableCount} Lançamentos</Pill>
          </div>
          
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
            {/* Text Search */}
            <div style={{ position: "relative", minWidth: 200 }}>
              <Search size={14} color="var(--admin-muted)" style={{ position: "absolute", left: 10, top: 11 }} />
              <input
                type="text"
                placeholder="Buscar descrição ou ID..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(0);
                }}
                style={{
                  width: "100%",
                  height: 36,
                  background: "var(--admin-bg)",
                  border: "1px solid var(--admin-border)",
                  borderRadius: 8,
                  padding: "0 10px 0 32px",
                  fontFamily: "DM Sans",
                  fontSize: 13,
                  color: "var(--admin-text)",
                  outline: "none"
                }}
              />
            </div>

            {/* Category Select Filter */}
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <Filter size={12} color="var(--admin-subtle)" />
              <select
                data-testid="financeiro-category-filter"
                value={filterCategory}
                onChange={(e) => {
                  setFilterCategory(e.target.value);
                  setPage(0);
                }}
                style={{
                  height: 36,
                  background: "var(--admin-bg)",
                  border: "1px solid var(--admin-border)",
                  borderRadius: 8,
                  padding: "0 10px",
                  fontFamily: "DM Sans",
                  fontSize: 13,
                  color: "var(--admin-subtle)",
                  outline: "none",
                  cursor: "pointer"
                }}
              >
                <option value="all">Todas Categorias</option>
                {CANONICAL_CATEGORIES.map((cat) => (
                  <option key={cat.name} value={cat.name}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>
            
            {/* Status Select Filter */}
            <select
              data-testid="financeiro-status-filter"
              value={filterType}
              onChange={(e) => {
                setFilterType(e.target.value);
                setPage(0);
              }}
              style={{
                height: 36,
                background: "var(--admin-bg)",
                border: "1px solid var(--admin-border)",
                borderRadius: 8,
                padding: "0 10px",
                fontFamily: "DM Sans",
                fontSize: 13,
                color: "var(--admin-subtle)",
                outline: "none",
                cursor: "pointer"
              }}
            >
              <option value="confirmed">Confirmados (Padrão)</option>
              <option value="refunded">Estornados</option>
              <option value="pending">Pendentes</option>
              <option value="attempts">Tentativas Canceladas/Recusadas</option>
              <option value="all">Todos os Logs</option>
            </select>
          </div>
        </div>

        {/* Transactions list table */}
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead style={{ background: "var(--admin-bg)" }}>
              <tr>
                {(
                  [
                    { key: "id", label: "ID", align: "left", defaultDir: "asc" },
                    { key: "date", label: "Data/Hora", align: "left", defaultDir: "desc" },
                    { key: "category", label: "Categoria", align: "left", defaultDir: "asc" },
                    { key: "method", label: "Meio", align: "left", defaultDir: "asc" },
                    { key: "description", label: "Descrição", align: "left", defaultDir: "asc" },
                    { key: "amount", label: "Valor Bruto", align: "right", defaultDir: "desc" },
                    { key: "provider", label: "Prestador", align: "right", defaultDir: "desc" },
                    { key: "ubt", label: "Taxa UBT", align: "right", defaultDir: "desc" },
                    { key: "status", label: "Status", align: "left", defaultDir: "asc" },
                  ] as const
                ).map((h) => (
                  <SortableTableHeader
                    key={h.key}
                    label={h.label}
                    sortKey={h.key}
                    activeKey={txSort.key}
                    direction={txSort.direction}
                    onSort={(k) => toggleTxSort(k, h.defaultDir)}
                    testId={`financeiro-sort-${h.key}`}
                    align={h.align}
                    style={{
                      padding: "12px 20px",
                      fontFamily: "DM Sans",
                      fontSize: 11,
                      fontWeight: 600,
                      color: "var(--admin-muted)",
                      textTransform: "uppercase",
                      letterSpacing: 0.5,
                      borderBottom: "1px solid var(--admin-border)",
                    }}
                  />
                ))}
                <th
                  style={{
                    textAlign: "right",
                    padding: "12px 20px",
                    fontFamily: "DM Sans",
                    fontSize: 11,
                    fontWeight: 600,
                    color: "var(--admin-muted)",
                    textTransform: "uppercase",
                    letterSpacing: 0.5,
                    borderBottom: "1px solid var(--admin-border)",
                  }}
                >
                  Ações
                </th>
              </tr>
            </thead>
            <tbody>
              {pagedTransactions.map((t) => {
                const sp = STATUS_PILL[t.status] || STATUS_PILL.confirmed;
                const catStyle = CATEGORY_STYLE_MAP[t.category] || CATEGORY_STYLE_MAP.Geral;
                const displayStatusLabel = t.statusLabel || sp.label;
                return (
                  <tr key={t.id} style={{ borderBottom: "1px solid var(--admin-border)", transition: "background 0.15s ease" }}>
                    <td style={{ padding: "14px 20px", fontFamily: "DM Sans", fontSize: 13, color: "var(--admin-muted)" }}>
                      #{t.id.slice(0, 6)}
                    </td>
                    <td style={{ padding: "14px 20px", fontFamily: "DM Sans", fontSize: 13, color: "var(--admin-subtle)" }}>
                      {new Date(t.date).toLocaleString("pt-BR", {
                        timeZone: "America/Sao_Paulo",
                        dateStyle: "short",
                        timeStyle: "short",
                      })}
                    </td>
                    <td style={{ padding: "14px 20px" }}>
                      <Pill bg={catStyle.bg} color={catStyle.color} size="sm">
                        {t.category}
                      </Pill>
                    </td>
                    <td style={{ padding: "14px 20px" }}>
                      <Pill
                        bg={t.paymentMethod === "PIX" ? "rgba(13,184,126,0.12)" : t.paymentMethod === "Cartão" ? "rgba(155,89,182,0.12)" : "rgba(148,163,184,0.12)"}
                        color={t.paymentMethod === "PIX" ? "#0DB87E" : t.paymentMethod === "Cartão" ? "#9B59B6" : "var(--admin-subtle)"}
                        size="sm"
                      >
                        {t.paymentMethod || "Outro"}
                      </Pill>
                    </td>
                    <td style={{ padding: "14px 20px", fontFamily: "DM Sans", fontSize: 13, color: "var(--admin-text)", maxWidth: 280, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {t.description}
                    </td>
                    <td style={{ padding: "14px 20px", textAlign: "right", fontFamily: "Syne", fontSize: 14, fontWeight: 700, color: t.type === "saida" ? "#E84040" : "#0DB87E" }}>
                      {formatBR(t.amount)}
                    </td>
                    <td style={{ padding: "14px 20px", textAlign: "right", fontFamily: "DM Sans", fontSize: 13, color: "var(--admin-subtle)" }}>
                      {t.providerAmount != null ? formatBR(t.providerAmount) : "—"}
                    </td>
                    <td
                      style={{ padding: "14px 20px", textAlign: "right", fontFamily: "DM Sans", fontSize: 13, color: "#0DB87E", fontWeight: 600 }}
                      title={
                        t.totalUbtFee != null
                          ? (() => {
                              const pctVal = t.taxaUbtPctApplied ?? dbSplit.ubtTotal;
                              const pctStr = Number.isInteger(pctVal)
                                ? String(pctVal)
                                : pctVal.toFixed(1).replace(".", ",");
                              return `Líquido UBT: ${formatBR(t.ubtAmount ?? 0)} | Taxa Total UBT (${pctStr}% · NFS-e): ${formatBR(t.totalUbtFee)}`;
                            })()
                          : undefined
                      }
                    >
                      {t.ubtAmount != null ? formatBR(t.ubtAmount) : "—"}
                      {t.totalUbtFee != null && t.totalUbtFee > (t.ubtAmount ?? 0) + 0.005 && (
                        <div
                          data-testid={`financeiro-tx-total-pct-${t.id}`}
                          style={{ fontSize: 10, color: "var(--admin-muted)", fontWeight: 500 }}
                        >
                          {(() => {
                            const pctVal = t.taxaUbtPctApplied ?? dbSplit.ubtTotal;
                            const pctStr = Number.isInteger(pctVal)
                              ? String(pctVal)
                              : pctVal.toFixed(1).replace(".", ",");
                            return `Total ${pctStr}%: ${formatBR(t.totalUbtFee)}`;
                          })()}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: "14px 20px" }}>
                      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 4 }}>
                        <Pill bg={sp.bg} color={sp.color} size="sm">{displayStatusLabel}</Pill>
                        {t.escrowReleaseState === "retido_pin" && (
                          <Pill
                            bg="rgba(245,166,35,0.14)"
                            color="#F5A623"
                            size="sm"
                          >
                            🔒 Retido (PIN)
                          </Pill>
                        )}
                        {t.escrowReleaseState === "liberado" && (
                          <Pill
                            bg="rgba(0,230,118,0.12)"
                            color="#00E676"
                            size="sm"
                          >
                            ✅ Liberado
                          </Pill>
                        )}
                      </div>
                    </td>
                    <td style={{ padding: "14px 20px", textAlign: "right" }}>
                      {t.isRefundablePayment && t.status === "confirmed" ? (
                        <button
                          type="button"
                          data-testid={`financeiro-refund-btn-${t.id}`}
                          onClick={() =>
                            setRefundTarget({
                              paymentId: t.id,
                              serviceId: t.serviceId ?? null,
                              serviceType: t.serviceType ?? null,
                              categoryLabel: t.category,
                              paymentMethodLabel: t.paymentMethod || "Outro",
                              amount: t.amount,
                              createdAt: t.date,
                              gatewayPaymentId: t.gatewayPaymentId ?? null,
                              description: t.description,
                              linkedNfse: t.serviceId ? nfseByOrigin[t.serviceId] ?? null : null,
                            })
                          }
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 5,
                            padding: "5px 10px",
                            borderRadius: 8,
                            border: "1px solid rgba(239,68,68,0.45)",
                            background: "rgba(239,68,68,0.12)",
                            color: "#FCA5A5",
                            fontFamily: "Syne",
                            fontSize: 11,
                            fontWeight: 800,
                            cursor: "pointer",
                          }}
                        >
                          <RotateCcw size={12} /> Estornar
                        </button>
                      ) : (
                        <span style={{ fontSize: 12, color: "var(--admin-muted)" }}>—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
              
              {pagedTransactions.length === 0 && (
                <tr>
                  <td colSpan={10} style={{ padding: 40, textAlign: "center", color: "var(--admin-muted)", fontFamily: "DM Sans" }}>
                    Nenhuma transação encontrada correspondente aos filtros.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        
        {/* Pagination Footer */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 20px", borderTop: "1px solid #E2E8F0", flexWrap: "wrap", gap: 12 }}>
          <span style={{ fontFamily: "DM Sans", fontSize: 13, color: "var(--admin-muted)" }}>
            Mostrando {totalTableCount === 0 ? 0 : page * PAGE_SIZE + 1}–{Math.min(totalTableCount, (page + 1) * PAGE_SIZE)} de {totalTableCount} transações
          </span>
          <div style={{ display: "flex", gap: 6 }}>
            <button
              disabled={page === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              style={{
                background: "var(--admin-bg)",
                border: "1px solid var(--admin-border)",
                borderRadius: 8,
                padding: "6px 12px",
                fontFamily: "DM Sans",
                fontSize: 13,
                color: "var(--admin-subtle)",
                cursor: page === 0 ? "not-allowed" : "pointer",
                opacity: page === 0 ? 0.5 : 1
              }}
            >
              ← Anterior
            </button>
            <button
              disabled={page >= totalPages - 1}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              style={{
                background: "var(--admin-bg)",
                border: "1px solid var(--admin-border)",
                borderRadius: 8,
                padding: "6px 12px",
                fontFamily: "DM Sans",
                fontSize: 13,
                color: "var(--admin-subtle)",
                cursor: page >= totalPages - 1 ? "not-allowed" : "pointer",
                opacity: page >= totalPages - 1 ? 0.5 : 1
              }}
            >
              Próximo →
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
          await fetchData();
        }}
      />
    </div>
  );
}
