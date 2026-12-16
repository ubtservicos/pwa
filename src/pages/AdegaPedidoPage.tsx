import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  KeyRound,
  Loader2,
  MapPin,
  MessageSquare,
  Package,
  QrCode,
  ShieldCheck,
  Snowflake,
  Store,
  Thermometer,
  Truck,
  Wine,
  XCircle,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { isHomologacaoEnv } from "@/lib/hmlOnlyGate";
import { extractEdgeFunctionErrorMessage } from "@/lib/edgeFunctionError";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { formatBrl } from "@/lib/adegasCatalog";
import { formatAdegaAddress } from "@/lib/adegaCart";
import CheckoutUniversal from "@/components/Payment/CheckoutUniversal";
import { CheckoutPriceTransparencyCard } from "@/components/Payment/CheckoutPriceTransparencyCard";
import { useCheckoutFeeConfig } from "@/hooks/useCheckoutFeeConfig";
import { calculateCheckoutBreakdown, formatFeePercentBR } from "@/lib/checkoutPricing";

type AdegaOrderStatus =
  | "pending"
  | "confirmed"
  | "preparing"
  | "out_for_delivery"
  | "ready_for_pickup"
  | "completed"
  | "cancelled";

interface AdegaPedidoItemRow {
  id: string;
  item_id: string | null;
  nome_snapshot: string;
  marca_snapshot: string | null;
  temperatura?: "gelada" | "natural" | null;
  quantidade: number;
  preco_unitario: number;
  subtotal: number;
}

interface AdegaPedidoRow {
  id: string;
  tomador_id: string;
  prestador_id: string;
  modalidade: "entrega" | "retirada";
  endereco_entrega: string | null;
  observacoes?: string | null;
  subtotal: number;
  taxa_entrega: number;
  total: number;
  status: AdegaOrderStatus;
  payment_status: string;
  payment_method: string | null;
  pix_copy_paste: string | null;
  mp_payment_id: string | null;
  delivery_pin?: string | null;
  delivery_pin_verified_at?: string | null;
  created_at: string;
  adega_pedido_itens?: AdegaPedidoItemRow[];
}

interface AdegaStoreInfo {
  nome_fantasia: string;
  rua?: string | null;
  numero?: string | null;
  bairro?: string | null;
  cidade?: string | null;
}

const DELIVERY_STEPS: Array<{ key: AdegaOrderStatus; label: string }> = [
  { key: "pending", label: "Criado" },
  { key: "confirmed", label: "Pago / Confirmado" },
  { key: "preparing", label: "Separando" },
  { key: "out_for_delivery", label: "Saiu p/ Entrega" },
  { key: "completed", label: "Concluído" },
];

const PICKUP_STEPS: Array<{ key: AdegaOrderStatus; label: string }> = [
  { key: "pending", label: "Criado" },
  { key: "confirmed", label: "Pago / Confirmado" },
  { key: "preparing", label: "Separando" },
  { key: "ready_for_pickup", label: "Pronto p/ Retirada" },
  { key: "completed", label: "Concluído" },
];

function isStrictHmlRuntime(): boolean {
  const supaUrl = String(import.meta.env.VITE_SUPABASE_URL || "").toLowerCase();
  if (supaUrl.includes("bfqidoduceusbqlnrsol")) return false;
  if (supaUrl.includes("xqujubbqcfqxkfczbidq")) return true;
  if (typeof window !== "undefined") {
    const host = window.location.hostname.toLowerCase();
    if (host.includes("homologacao") || host === "localhost" || host === "127.0.0.1") {
      return true;
    }
  }
  return false;
}

export default function AdegaPedidoPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const currentUser = useCurrentUser();
  const { creditCardFeePercent } = useCheckoutFeeConfig();

  const [pedido, setPedido] = useState<AdegaPedidoRow | null>(null);
  const [store, setStore] = useState<AdegaStoreInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [payTab, setPayTab] = useState<"pix" | "card">(
    searchParams.get("pay") === "card" ? "card" : "pix",
  );
  const [pixLoading, setPixLoading] = useState(false);
  const [simulatingPix, setSimulatingPix] = useState(false);
  const [pixData, setPixData] = useState<{
    qr_code?: string;
    qr_code_base64?: string;
    payment_id?: string | number;
  } | null>(null);
  const [copiedPix, setCopiedPix] = useState(false);

  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  const pollPixRef = useRef<number | null>(null);

  const showTempToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg(null), 4000);
  };

  const fetchPedido = useCallback(async () => {
    if (!id) return;
    try {
      const { data, error } = await supabase
        .from("adega_pedidos")
        .select(
          "id, tomador_id, prestador_id, modalidade, endereco_entrega, observacoes, subtotal, taxa_entrega, total, status, payment_status, payment_method, pix_copy_paste, mp_payment_id, delivery_pin, delivery_pin_verified_at, created_at, adega_pedido_itens(id, item_id, nome_snapshot, marca_snapshot, temperatura, quantidade, preco_unitario, subtotal)",
        )
        .eq("id", id)
        .maybeSingle();

      if (error) throw error;
      if (!data) {
        setErrorMsg("Pedido não encontrado.");
        setPedido(null);
        return;
      }

      const row = data as unknown as AdegaPedidoRow;
      setPedido(row);

      if (row.pix_copy_paste || row.mp_payment_id) {
        setPixData((prev) => ({
          qr_code: row.pix_copy_paste || prev?.qr_code,
          qr_code_base64: prev?.qr_code_base64,
          payment_id: row.mp_payment_id || prev?.payment_id,
        }));
      }

      if (row.prestador_id) {
        const { data: st } = await supabase
          .from("prestador_adega")
          .select("nome_fantasia, rua, numero, bairro, cidade")
          .eq("user_id", row.prestador_id)
          .maybeSingle();
        if (st) {
          setStore(st as AdegaStoreInfo);
        }
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao carregar dados do pedido.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void fetchPedido();
  }, [fetchPedido]);

  // Limpa imediatamente qualquer erro de pagamento anterior quando o pedido estiver pago ou avançar de status
  useEffect(() => {
    if (!pedido) return;
    if (
      pedido.payment_status === "paid" ||
      ["confirmed", "preparing", "out_for_delivery", "ready_for_pickup", "completed"].includes(
        pedido.status,
      )
    ) {
      setErrorMsg(null);
    }
  }, [pedido?.payment_status, pedido?.status]);

  // Sincronização em tempo real do pedido + polling fallback
  useEffect(() => {
    if (!id) return;
    const channel = supabase
      .channel(`adega-pedido-tomador-${id}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "adega_pedidos", filter: `id=eq.${id}` },
        (payload) => {
          const updated = payload.new as Partial<AdegaPedidoRow>;
          if (!updated) return;
          setPedido((prev) => (prev ? { ...prev, ...updated } : prev));
        },
      )
      .subscribe();

    const fallbackPoll = window.setInterval(() => void fetchPedido(), 8000);
    return () => {
      window.clearInterval(fallbackPoll);
      supabase.removeChannel(channel);
    };
  }, [id, fetchPedido]);

  // Polling de status PIX enquanto pendente
  useEffect(() => {
    if (pollPixRef.current) {
      window.clearInterval(pollPixRef.current);
      pollPixRef.current = null;
    }

    const canPoll =
      Boolean(id) &&
      Boolean(pixData?.payment_id || pedido?.mp_payment_id) &&
      pedido &&
      pedido.payment_status !== "paid" &&
      pedido.status !== "cancelled";

    if (!canPoll) return;

    pollPixRef.current = window.setInterval(async () => {
      try {
        const { data } = await supabase.functions.invoke("payment-gateway", {
          body: { action: "check_adega_pix_status", pedido_id: id },
        });
        if (data?.status === "approved" || data?.payment_status === "paid") {
          setErrorMsg(null);
          setPedido((prev) =>
            prev
              ? {
                  ...prev,
                  payment_status: "paid",
                  payment_method: "pix",
                  status: prev.status === "pending" ? "confirmed" : prev.status,
                }
              : prev,
          );
          showTempToast("Pagamento PIX confirmado!");
        }
      } catch {
        // Retry silencioso
      }
    }, 4000);

    return () => {
      if (pollPixRef.current) {
        window.clearInterval(pollPixRef.current);
        pollPixRef.current = null;
      }
    };
  }, [id, pixData?.payment_id, pedido]);

  const handleGeneratePix = async () => {
    if (!pedido) return;
    setPixLoading(true);
    setErrorMsg(null);
    try {
      const { data, error } = await supabase.functions.invoke("payment-gateway", {
        body: { action: "create_adega_pix_charge", pedido_id: pedido.id },
      });
      if (error || data?.error || data?.success === false) {
        const realMsg = await extractEdgeFunctionErrorMessage(
          error,
          data,
          "Erro ao gerar cobrança PIX no Mercado Pago.",
        );
        throw new Error(realMsg);
      }

      if (data?.already_paid) {
        setPedido((prev) =>
          prev
            ? {
                ...prev,
                payment_status: "paid",
                status: prev.status === "pending" ? "confirmed" : prev.status,
              }
            : prev,
        );
        showTempToast("Pedido já está pago!");
        return;
      }

      setPixData({
        qr_code: data?.qr_code || data?.pix?.qr_code,
        qr_code_base64: data?.qr_code_base64 || data?.pix?.qr_code_base64,
        payment_id: data?.payment_id,
      });
      showTempToast("QR Code PIX gerado! Efetue o pagamento no seu banco.");
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao gerar cobrança PIX no Mercado Pago.");
    } finally {
      setPixLoading(false);
    }
  };

  // Em Homologação (xqujubbqcfqxkfczbidq), qualquer usuário autenticado pode simular o PIX do próprio pedido;
  // em Produção (bfqidoduceusbqlnrsol), isHomologacaoEnv() retorna estritamente false (fail-closed).
  const canShowHmlPixSimulator = isHomologacaoEnv();

  const handleSimulateHmlPix = async () => {
    if (!pedido || !canShowHmlPixSimulator || simulatingPix) return;
    setSimulatingPix(true);
    setErrorMsg(null);
    try {
      const { data, error } = await supabase.functions.invoke("payment-gateway", {
        body: { action: "simulate_hml_adega_pix_approval", pedido_id: pedido.id },
      });
      if (error || data?.error || data?.success === false) {
        const realMsg = await extractEdgeFunctionErrorMessage(
          error,
          data,
          "Não foi possível simular a aprovação PIX em Homologação.",
        );
        throw new Error(realMsg);
      }
      setPedido((prev) =>
        prev
          ? {
              ...prev,
              payment_status: "paid",
              payment_method: "pix",
              status: prev.status === "pending" ? "confirmed" : prev.status,
              delivery_pin: data?.delivery_pin ?? prev.delivery_pin,
            }
          : prev,
      );
      showTempToast("⚡ Pagamento PIX simulado em Homologação com sucesso!");
      toast.success("⚡ Pagamento PIX simulado em Homologação com sucesso!");
      await fetchPedido();
    } catch (err: any) {
      const msg = err?.message || "Erro ao simular aprovação PIX em Homologação.";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSimulatingPix(false);
    }
  };

  const handleCopyPix = async () => {
    const code = pixData?.qr_code || pedido?.pix_copy_paste;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopiedPix(true);
      window.setTimeout(() => setCopiedPix(false), 2500);
    } catch {
      showTempToast("Copie o código PIX manualmente.");
    }
  };

  const handleConfirmCancel = async () => {
    if (!pedido) return;
    setCancelling(true);
    try {
      const { error } = await supabase
        .from("adega_pedidos")
        .update({ status: "cancelled", updated_at: new Date().toISOString() })
        .eq("id", pedido.id);
      if (error) throw error;
      setPedido((prev) => (prev ? { ...prev, status: "cancelled" } : prev));
      setShowCancelModal(false);
      showTempToast("Pedido cancelado.");
    } catch (err: any) {
      setErrorMsg(err?.message || "Não foi possível cancelar o pedido.");
    } finally {
      setCancelling(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-dvh bg-[#09090B] text-white flex items-center justify-center gap-2 text-sm text-zinc-400">
        <Loader2 size={18} className="animate-spin text-[#00E676]" />
        <span>Carregando pedido...</span>
      </div>
    );
  }

  if (!pedido) {
    return (
      <div className="min-h-dvh bg-[#09090B] text-white px-5 pt-10 text-center space-y-4">
        <p className="text-sm text-rose-300">{errorMsg || "Pedido não encontrado."}</p>
        <button
          type="button"
          onClick={() => navigate("/app/adegas")}
          className="px-5 py-2.5 rounded-xl bg-[#00E676] text-[#09090B] font-extrabold text-xs border-0 cursor-pointer"
        >
          Voltar para Adegas
        </button>
      </div>
    );
  }

  const isPaid = pedido.payment_status === "paid";
  const isCancelled = pedido.status === "cancelled";
  const steps = pedido.modalidade === "entrega" ? DELIVERY_STEPS : PICKUP_STEPS;
  const activeStepIdx = steps.findIndex((s) => s.key === pedido.status);
  const baseTotal = Number(pedido.total || 0);
  const cardBreakdown = calculateCheckoutBreakdown(baseTotal, "card", creditCardFeePercent);

  return (
    <div
      data-testid="adega-pedido-page"
      className="min-h-dvh overflow-y-auto bg-[#09090B] text-white font-sans px-5 pt-5 pb-32 pb-[calc(8rem+env(safe-area-inset-bottom))]"
    >
      <div className="max-w-xl mx-auto space-y-5">
        {/* Header */}
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Voltar"
              onClick={() => navigate("/app/adegas")}
              className="w-10 h-10 rounded-full bg-[#121215] border border-zinc-800 flex items-center justify-center text-white cursor-pointer shrink-0"
            >
              <ArrowLeft size={18} />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Wine size={15} className="text-[#00E676] shrink-0" />
                <h1 className="font-sans text-lg font-bold text-white m-0 truncate">
                  {store?.nome_fantasia || "Pedido Adega"}
                </h1>
              </div>
              <p className="text-xs font-mono text-zinc-400 m-0">
                Pedido #{pedido.id.slice(0, 8).toUpperCase()}
              </p>
            </div>
          </div>

          <span
            data-testid="adega-payment-status-badge"
            className={`px-3 py-1 rounded-full text-[11px] font-bold uppercase shrink-0 border ${
              isCancelled
                ? "bg-rose-500/15 border-rose-500/40 text-rose-300"
                : isPaid
                ? "bg-[#00E676]/15 border-[#00E676]/40 text-[#00E676]"
                : "bg-amber-500/15 border-amber-500/40 text-amber-300"
            }`}
          >
            {isCancelled ? "Cancelado" : isPaid ? "Pago" : "Aguardando pagamento"}
          </span>
        </header>

        {toastMsg && (
          <div className="rounded-xl px-4 py-2.5 bg-[#00E676]/15 border border-[#00E676]/40 text-xs font-semibold text-[#00E676]">
            {toastMsg}
          </div>
        )}

        {errorMsg && !isPaid && (
          <div
            data-testid="pedido-error-banner"
            className="rounded-xl px-4 py-3 bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200"
          >
            {errorMsg}
          </div>
        )}

        {/* Status Timeline */}
        <section className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-white m-0 flex items-center gap-1.5">
              <Package size={15} className="text-[#00E676]" />
              <span>Acompanhamento em tempo real</span>
            </h2>
            <span className="text-[11px] text-zinc-400 inline-flex items-center gap-1">
              {pedido.modalidade === "entrega" ? <Truck size={12} /> : <Store size={12} />}
              {pedido.modalidade === "entrega" ? "Entrega" : "Retirada no balcão"}
            </span>
          </div>

          {isCancelled ? (
            <div className="rounded-xl p-3 bg-rose-500/10 border border-rose-500/30 flex items-center gap-2 text-xs text-rose-200">
              <XCircle size={16} />
              <span>Este pedido foi cancelado.</span>
            </div>
          ) : (
            <div className="grid grid-cols-5 gap-1.5 pt-1">
              {steps.map((step, idx) => {
                const done = activeStepIdx >= idx;
                return (
                  <div key={step.key} className="flex flex-col items-center text-center gap-1.5">
                    <div
                      className={`w-full h-1.5 rounded-full ${
                        done ? "bg-[#00E676]" : "bg-zinc-800"
                      }`}
                    />
                    <span
                      className={`text-[10px] leading-tight font-semibold ${
                        done ? "text-white" : "text-zinc-500"
                      }`}
                    >
                      {step.label}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {pedido.modalidade === "entrega" && pedido.endereco_entrega ? (
            <p className="text-xs text-zinc-300 m-0 pt-2 border-t border-zinc-800/80 flex items-start gap-1.5">
              <MapPin size={14} className="text-[#00E676] shrink-0 mt-0.5" />
              <span>{pedido.endereco_entrega}</span>
            </p>
          ) : store ? (
            <p className="text-xs text-zinc-300 m-0 pt-2 border-t border-zinc-800/80 flex items-start gap-1.5">
              <Store size={14} className="text-[#00E676] shrink-0 mt-0.5" />
              <span>Retirada em: {formatAdegaAddress(store)}</span>
            </p>
          ) : null}
        </section>

        {/* Cartão de Código PIN de 4 Dígitos na Entrega (Cliente) */}
        {isPaid &&
          !isCancelled &&
          pedido.status !== "completed" &&
          pedido.modalidade === "entrega" &&
          pedido.delivery_pin &&
          /^\d{4}$/.test(pedido.delivery_pin) && (
            <section
              data-testid="delivery-pin-customer-card"
              className="rounded-3xl bg-gradient-to-br from-[#00E676]/15 via-[#121215] to-[#121215] border-2 border-[#00E676]/55 p-5 space-y-3 shadow-xl"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-[#00E676]/20 border border-[#00E676]/40 flex items-center justify-center text-[#00E676]">
                    <KeyRound size={16} />
                  </div>
                  <div>
                    <p className="text-xs font-extrabold uppercase tracking-wider text-[#00E676] m-0">
                      Código PIN da Entrega
                    </p>
                    <p className="text-[11px] text-zinc-400 m-0">
                      Confirmação segura na porta
                    </p>
                  </div>
                </div>
                <ShieldCheck size={18} className="text-[#00E676]" />
              </div>

              <div
                data-testid="delivery-pin-digits"
                className="flex items-center justify-center gap-3 py-1"
              >
                {pedido.delivery_pin.split("").map((digit, idx) => (
                  <span
                    key={idx}
                    className="w-14 h-16 rounded-2xl bg-[#09090B] border-2 border-[#00E676]/70 flex items-center justify-center font-mono text-3xl font-black text-[#00E676] shadow-inner"
                  >
                    {digit}
                  </span>
                ))}
              </div>

              <p className="text-xs font-bold text-amber-200 text-center bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2 m-0">
                Informe este código de 4 dígitos ao entregador SOMENTE ao receber seu pedido.
              </p>
            </section>
          )}

        {/* Checkout Unificado Mercado Pago (PIX / Cartão) */}
        {!isPaid && !isCancelled && (
          <section
            data-testid="adega-payment-checkout"
            className="rounded-2xl bg-[#121215] border border-[#00E676]/35 p-4 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white m-0">Pagamento Mercado Pago</h2>
              <span className="text-[11px] font-mono text-zinc-400">PIX ou Cartão</span>
            </div>

            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#09090B] border border-zinc-800">
              <button
                type="button"
                data-testid="adega-pay-tab-pix"
                onClick={() => {
                  setErrorMsg(null);
                  setPayTab("pix");
                }}
                className={`py-2.5 rounded-lg text-xs font-extrabold border-0 inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                  payTab === "pix"
                    ? "bg-[#00E676] text-[#09090B]"
                    : "bg-transparent text-zinc-400 hover:text-white"
                }`}
              >
                <QrCode size={14} />
                <span>PIX (Sem acréscimo)</span>
              </button>
              <button
                type="button"
                data-testid="adega-pay-tab-card"
                onClick={() => {
                  setErrorMsg(null);
                  setPayTab("card");
                }}
                className={`py-2.5 rounded-lg text-xs font-extrabold border-0 inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                  payTab === "card"
                    ? "bg-[#00E676] text-[#09090B]"
                    : "bg-transparent text-zinc-400 hover:text-white"
                }`}
              >
                <CreditCard size={14} />
                <span>Cartão (+{formatFeePercentBR(creditCardFeePercent)})</span>
              </button>
            </div>

            <CheckoutPriceTransparencyCard
              baseAmount={baseTotal}
              selectedMethod={payTab}
              creditCardFeePercent={creditCardFeePercent}
            />

            {payTab === "pix" ? (
              <div data-testid="adega-pix-panel" className="space-y-3">
                {pixData?.qr_code ? (
                  <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-4 space-y-3 text-center">
                    {pixData.qr_code_base64 && (
                      <img
                        src={`data:image/png;base64,${pixData.qr_code_base64}`}
                        alt="QR Code PIX Mercado Pago"
                        className="w-48 h-48 mx-auto rounded-xl bg-white p-2"
                      />
                    )}
                    <p className="text-xs text-zinc-400 m-0">
                      Copie o código PIX abaixo e pague no aplicativo do seu banco:
                    </p>
                    <div className="rounded-lg bg-[#121215] border border-zinc-800 p-2.5 text-[11px] font-mono text-zinc-300 break-all text-left">
                      {pixData.qr_code}
                    </div>
                    <button
                      type="button"
                      data-testid="adega-copy-pix-btn"
                      onClick={() => void handleCopyPix()}
                      className="w-full py-3 rounded-xl bg-[#00E676] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      {copiedPix ? <Check size={15} /> : <Copy size={15} />}
                      <span>{copiedPix ? "Código PIX copiado!" : "Copiar código PIX"}</span>
                    </button>

                    {canShowHmlPixSimulator && (
                      <button
                        type="button"
                        data-testid="adega-simulate-hml-pix-btn"
                        disabled={simulatingPix}
                        onClick={() => void handleSimulateHmlPix()}
                        className="w-full py-2.5 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/45 text-amber-300 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        {simulatingPix ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          <Zap size={14} />
                        )}
                        <span>
                          {simulatingPix
                            ? "Simulando pagamento PIX..."
                            : "⚡ Simular Pagamento PIX (Somente HML)"}
                        </span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      data-testid="adega-generate-pix-btn"
                      disabled={pixLoading}
                      onClick={() => void handleGeneratePix()}
                      className="w-full py-3.5 rounded-xl bg-[#00E676] hover:bg-[#00d36b] disabled:opacity-50 text-[#09090B] border-0 text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {pixLoading ? <Loader2 size={16} className="animate-spin" /> : <QrCode size={16} />}
                      <span>
                        {pixLoading
                          ? "Gerando PIX..."
                          : `Gerar PIX de ${formatBrl(baseTotal)}`}
                      </span>
                    </button>

                    {canShowHmlPixSimulator && (
                      <button
                        type="button"
                        data-testid="adega-simulate-hml-pix-btn"
                        disabled={simulatingPix}
                        onClick={() => void handleSimulateHmlPix()}
                        className="w-full py-2.5 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/45 text-amber-300 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        {simulatingPix ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          <Zap size={14} />
                        )}
                        <span>
                          {simulatingPix
                            ? "Simulando pagamento PIX..."
                            : "⚡ Simular Pagamento PIX (Somente HML)"}
                        </span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div data-testid="adega-card-panel">
                <CheckoutUniversal
                  serviceType="adega"
                  serviceId={pedido.id}
                  providerId={pedido.prestador_id}
                  providerName={store?.nome_fantasia || "Adega UBT"}
                  amount={baseTotal}
                  creditCardFeePercent={creditCardFeePercent}
                  metadata={{
                    modalidade: pedido.modalidade,
                    taxa_entrega: pedido.taxa_entrega,
                    card_total_charged: cardBreakdown.chargedAmount,
                  }}
                  onSuccess={() => {
                    setErrorMsg(null);
                    setPedido((prev) =>
                      prev
                        ? {
                            ...prev,
                            payment_status: "paid",
                            payment_method: "credit_card",
                            status: prev.status === "pending" ? "confirmed" : prev.status,
                          }
                        : prev,
                    );
                    showTempToast("Pagamento no cartão aprovado!");
                  }}
                  onError={(msg) => setErrorMsg(msg)}
                />
              </div>
            )}
          </section>
        )}

        {isPaid && !isCancelled && (
          <div className="rounded-2xl bg-[#00E676]/10 border border-[#00E676]/35 p-4 flex items-center gap-3">
            <CheckCircle2 size={22} className="text-[#00E676] shrink-0" />
            <div>
              <p className="text-sm font-bold text-white m-0">Pagamento confirmado!</p>
              <p className="text-xs text-zinc-300 m-0">
                A adega já recebeu seu pedido e está acompanhando a preparação.
              </p>
            </div>
          </div>
        )}

        {/* Resumo detalhado do Pedido */}
        <section className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3">
          <h2 className="text-sm font-bold text-white m-0">Resumo do Pedido</h2>

          <div className="space-y-2">
            {(pedido.adega_pedido_itens || []).map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-2 text-xs text-zinc-200">
                <span className="flex items-center gap-1.5 flex-wrap min-w-0">
                  <span>
                    {item.quantidade}x {item.nome_snapshot}
                  </span>
                  {item.temperatura === "gelada" && (
                    <span
                      data-testid={`adega-pedido-item-temp-${item.id}`}
                      className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-400/40 text-[10px] font-extrabold text-sky-300 inline-flex items-center gap-0.5"
                    >
                      <Snowflake size={10} /> ❄️ Gelada
                    </span>
                  )}
                  {item.temperatura === "natural" && (
                    <span
                      data-testid={`adega-pedido-item-temp-${item.id}`}
                      className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/40 text-[10px] font-extrabold text-amber-300 inline-flex items-center gap-0.5"
                    >
                      <Thermometer size={10} /> 🌡️ Natural
                    </span>
                  )}
                </span>
                <span className="font-mono font-semibold shrink-0">{formatBrl(item.subtotal)}</span>
              </div>
            ))}
          </div>

          {pedido.observacoes && (
            <div
              data-testid="adega-pedido-observacoes"
              className="rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2 text-xs text-zinc-300 flex items-start gap-2"
            >
              <MessageSquare size={13} className="text-amber-300 shrink-0 mt-0.5" />
              <span>{pedido.observacoes}</span>
            </div>
          )}

          <div className="pt-3 border-t border-zinc-800 space-y-1.5 text-xs">
            <div className="flex justify-between text-zinc-400">
              <span>Subtotal</span>
              <span className="font-mono text-zinc-200">{formatBrl(pedido.subtotal)}</span>
            </div>
            <div className="flex justify-between text-zinc-400">
              <span>Preço do frete</span>
              <span className="font-mono text-amber-300">{formatBrl(pedido.taxa_entrega)}</span>
            </div>
            <div className="flex justify-between text-sm font-extrabold text-white pt-1">
              <span>Total</span>
              <span className="font-mono text-[#00E676]">{formatBrl(pedido.total)}</span>
            </div>
          </div>
        </section>

        {/* Cancelar pedido se ainda pendente e não pago */}
        {!isPaid && !isCancelled && pedido.status === "pending" && (
          <button
            type="button"
            onClick={() => setShowCancelModal(true)}
            className="w-full py-3 rounded-xl bg-transparent border border-rose-500/35 text-rose-300 text-xs font-bold cursor-pointer"
          >
            Cancelar pedido
          </button>
        )}
      </div>

      {/* Modal customizado de cancelamento (ZERO window.confirm) */}
      {showCancelModal && (
        <div className="fixed inset-0 z-[10100] bg-black/80 flex items-center justify-center p-5">
          <div className="w-full max-w-sm rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4">
            <h3 className="text-base font-bold text-white m-0">Cancelar este pedido?</h3>
            <p className="text-xs text-zinc-400 m-0 leading-relaxed">
              Esta ação cancelará o pedido pendente na adega. Você poderá montar um novo carrinho quando quiser.
            </p>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                disabled={cancelling}
                onClick={() => setShowCancelModal(false)}
                className="flex-1 py-2.5 rounded-xl bg-zinc-800 text-white border-0 text-xs font-bold cursor-pointer"
              >
                Manter pedido
              </button>
              <button
                type="button"
                disabled={cancelling}
                onClick={() => void handleConfirmCancel()}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 text-white border-0 text-xs font-extrabold cursor-pointer"
              >
                {cancelling ? "Cancelando..." : "Sim, cancelar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
