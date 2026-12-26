import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Clock,
  CheckCircle,
  Sparkles,
  Trophy,
  AlertCircle,
  XCircle,
  Star,
  Copy,
  Check,
  Loader2,
  CreditCard,
  QrCode,
  Send,
  Receipt,
  MessageSquare,
  KeyRound,
  FlaskConical,
  Lock,
  RotateCcw,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { MATERIAIS_PADRAO, MATERIAIS_DETALHADOS } from "@/mocks/diaristasMateriais";
import SplitBreakdown from "@/components/mototaxi/SplitBreakdown";
import CheckoutUniversal from "@/components/Payment/CheckoutUniversal";
import { CheckoutPriceTransparencyCard } from "@/components/Payment/CheckoutPriceTransparencyCard";
import { isHomologacaoEnv } from "@/lib/hmlOnlyGate";
import { extractEdgeFunctionErrorMessage } from "@/lib/edgeFunctionError";
import { useCheckoutFeeConfig } from "@/hooks/useCheckoutFeeConfig";
import { useActivePlatformSplit } from "@/hooks/useActivePlatformSplit";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useDiaristaQuickMessages } from "@/hooks/useDiaristaQuickMessages";
import { toast } from "sonner";

const STEPS = [
  { key: "pending_confirm", label: "Solicitado", icon: Clock },
  { key: "confirmed", label: "Confirmado", icon: CheckCircle },
  { key: "in_progress", label: "Em andamento", icon: Sparkles },
  { key: "completed", label: "Concluído", icon: Trophy },
  { key: "paid", label: "Pago", icon: Receipt },
];
const STATUS_ORDER = ["pending_confirm", "confirmed", "in_progress", "completed", "paid"];

interface Agendamento {
  id: string;
  status: string;
  diaristaId: string;
  tomadorId: string;
  data: string;
  hora: string;
  local: { endereco: string; complemento?: string; m2: number };
  materiaisSolicitados: string[];
  valorBase: number;
  valorMateriais: number;
  valorTotal: number;
  notes?: string | null;
  cancelReason?: string | null;
  checkinAt?: string | null;
  checkoutAt?: string | null;
  paidAt?: string | null;
  paymentStatus?: string | null;
  paymentMethod?: string | null;
  repasseLiberado?: boolean;
  repasseLiberadoEm?: string | null;
  pixQrCode?: string | null;
  pixQrCodeBase64?: string | null;
  pixPaymentId?: string | null;
  checkinPin?: string | null;
  pinVerifiedAt?: string | null;
  refundedAt?: string | null;
}

const DiaristaAgendamentoPage = () => {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const user = useCurrentUser();
  const activeSplit = useActivePlatformSplit();
  const [ag, setAg] = useState<Agendamento | null>(null);
  const [loading, setLoading] = useState(true);
  const [diaristaInfo, setDiaristaInfo] = useState<{ nome: string; rating: number; totalServicos: number } | null>(null);

  // Payment (ONLY at completed)
  const [paymentTab, setPaymentTab] = useState<"pix" | "card">(
    searchParams.get("pay") === "card" ? "card" : "pix",
  );
  const { creditCardFeePercent } = useCheckoutFeeConfig();
  const [pixData, setPixData] = useState<{ qr_code?: string; qr_code_base64?: string; payment_id?: string } | null>(null);
  const [pixLoading, setPixLoading] = useState(false);
  const [simulatingPix, setSimulatingPix] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [copiedPix, setCopiedPix] = useState(false);
  const pollPixRef = useRef<number | null>(null);

  // Cancellation
  const [showCancelBox, setShowCancelBox] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);

  // Quick chat
  const [chatInput, setChatInput] = useState("");

  // Rating
  const [rating, setRating] = useState(0);
  const [comentario, setComentario] = useState("");
  const [alreadyRated, setAlreadyRated] = useState(false);
  const [savingRating, setSavingRating] = useState(false);

  const chatEnabled = Boolean(
    ag && !ag.status.startsWith("cancelled") && ag.status !== "paid",
  );
  const { messages, sending, sendMessage, presets } = useDiaristaQuickMessages({
    agendamentoId: id,
    senderId: user.uid,
    senderRole: "tomador",
    enabled: chatEnabled,
  });

  const fetchAgendamento = useCallback(async () => {
    if (!id) return;
    try {
      const { data, error } = await supabase
        .from("diarista_agendamentos")
        .select("*")
        .eq("id", id)
        .maybeSingle();

      if (error) throw error;
      if (!data) {
        setAg(null);
        return;
      }

      const locObj =
        typeof data.local === "string"
          ? (() => {
              try {
                return JSON.parse(data.local);
              } catch {
                return { endereco: data.local, m2: 0 };
              }
            })()
          : data.local || { endereco: "", m2: 0 };

      const mapped: Agendamento = {
        id: data.id,
        status: data.status,
        diaristaId: data.diarista_id,
        tomadorId: data.tomador_id,
        data: data.data,
        hora: data.hora,
        local: locObj,
        materiaisSolicitados: Array.isArray(data.materiais_solicitados) ? data.materiais_solicitados : [],
        valorBase: Number(data.valor_base || 0),
        valorMateriais: Number(data.valor_materiais || 0),
        valorTotal: Number(data.valor_total || 0),
        notes: data.notes,
        cancelReason: data.cancel_reason || null,
        checkinAt: data.checkin_at || data.started_at || null,
        checkoutAt: data.checkout_at || data.completed_at || null,
        paidAt: data.paid_at || null,
        paymentStatus: data.payment_status || null,
        paymentMethod: data.payment_method || null,
        repasseLiberado: Boolean(data.repasse_liberado),
        repasseLiberadoEm: data.repasse_liberado_em || null,
        pixQrCode: data.pix_copy_paste || data.pix_qr_code || null,
        pixQrCodeBase64: data.pix_qr_code_base64 || null,
        pixPaymentId: data.pix_payment_id || null,
        checkinPin: data.checkin_pin || null,
        pinVerifiedAt: data.pin_verified_at || null,
        refundedAt: data.refunded_at || null,
      };
      setAg(mapped);

      const resolvedPixCode = data.pix_copy_paste || data.pix_qr_code || undefined;
      if (resolvedPixCode || data.pix_qr_code_base64 || data.pix_payment_id) {
        setPixData({
          qr_code: resolvedPixCode,
          qr_code_base64: data.pix_qr_code_base64 || undefined,
          payment_id: data.pix_payment_id || undefined,
        });
      }

      const snap = (data.diarista_snapshot || {}) as Record<string, any>;
      const { data: perfData } = await supabase
        .from("diarista_perfis")
        .select("nome, rating, total_servicos")
        .eq("user_id", data.diarista_id)
        .maybeSingle();

      setDiaristaInfo({
        nome: perfData?.nome || snap.nome || "Diarista UBT",
        rating: Number(perfData?.rating || 0),
        totalServicos: Number(perfData?.total_servicos || 0),
      });
    } catch (err) {
      console.error("[DiaristaAgendamentoPage] Erro ao carregar agendamento:", err);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    if (!id) return;
    fetchAgendamento();

    const channel = supabase
      .channel(`agendamento-tomador-${id}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "diarista_agendamentos",
          filter: `id=eq.${id}`,
        },
        () => {
          fetchAgendamento();
        },
      )
      .subscribe();

    const pollId = window.setInterval(fetchAgendamento, 10_000);
    return () => {
      window.clearInterval(pollId);
      supabase.removeChannel(channel);
    };
  }, [id, fetchAgendamento]);

  useEffect(() => {
    if (!id || !user.uid) return;
    let active = true;
    supabase
      .from("diarista_avaliacoes")
      .select("id")
      .eq("agendamento_id", id)
      .eq("reviewer_id", user.uid)
      .maybeSingle()
      .then(({ data }) => {
        if (active && data?.id) setAlreadyRated(true);
      });
    return () => {
      active = false;
    };
  }, [id, user.uid]);

  const isPaymentHeld = ag?.paymentStatus === "paid_held" && !ag?.repasseLiberado;
  const isPaymentReleased = Boolean(ag?.repasseLiberado || ag?.status === "paid" || ag?.paymentStatus === "paid");
  const canPayNow = Boolean(
    ag &&
      ["pending_confirm", "confirmed", "completed"].includes(ag.status) &&
      !isPaymentHeld &&
      !isPaymentReleased,
  );

  // Poll PIX status when a PIX charge is active and payment not yet confirmed/held
  useEffect(() => {
    if (pollPixRef.current) {
      window.clearInterval(pollPixRef.current);
      pollPixRef.current = null;
    }

    const canPoll =
      Boolean(id) &&
      canPayNow &&
      Boolean(pixData?.payment_id || ag?.pixPaymentId);

    if (!canPoll) return;

    pollPixRef.current = window.setInterval(async () => {
      try {
        const { data } = await supabase.functions.invoke("payment-gateway", {
          body: { action: "check_diarista_pix_status", service_id: id, agendamento_id: id },
        });
        if (
          data?.status === "approved" ||
          data?.agendamento_status === "paid" ||
          data?.payment_status === "paid_held" ||
          data?.ride_status === "paid"
        ) {
          setAg((prev) =>
            prev
              ? {
                  ...prev,
                  status: prev.status === "completed" ? "paid" : prev.status,
                  paymentStatus: prev.status === "completed" ? "paid" : "paid_held",
                  paymentMethod: "pix",
                }
              : prev,
          );
          toast.success(
            ag?.status === "completed"
              ? "Pagamento PIX confirmado! ✓"
              : "Pagamento PIX recebido e retido com segurança! Informe o PIN no check-in.",
          );
          fetchAgendamento();
        }
      } catch {
        // silent retry
      }
    }, 4000);

    return () => {
      if (pollPixRef.current) {
        window.clearInterval(pollPixRef.current);
        pollPixRef.current = null;
      }
    };
  }, [id, canPayNow, ag?.status, ag?.pixPaymentId, pixData?.payment_id, fetchAgendamento]);

  // Auto-clear payment error once paid or held
  useEffect(() => {
    if (
      ag?.status === "paid" ||
      ag?.status === "refunded" ||
      ag?.paymentStatus === "paid_held" ||
      ag?.paymentStatus === "paid"
    ) {
      setPaymentError(null);
    }
  }, [ag?.status, ag?.paymentStatus]);

  // Em Homologação (xqujubbqcfqxkfczbidq), qualquer usuário autenticado pode simular o PIX do próprio agendamento;
  // em Produção (bfqidoduceusbqlnrsol), isHomologacaoEnv() retorna estritamente false (fail-closed).
  const canSimulateHmlPix = isHomologacaoEnv();

  const handleGeneratePix = async () => {
    if (!ag || !canPayNow || pixLoading) return;
    setPixLoading(true);
    setPaymentError(null);
    try {
      const baseAmount = Number(ag.valorTotal.toFixed(2));
      const { data, error } = await supabase.functions.invoke("payment-gateway", {
        body: {
          action: "create_diarista_pix_charge",
          service_type: "diarista",
          service_id: ag.id,
          agendamento_id: ag.id,
          provider_id: ag.diaristaId,
          payment_attempt_id: crypto.randomUUID(),
          base_amount: baseAmount,
          transaction_amount: baseAmount,
          payment_method: "pix",
          payment_method_id: "pix",
        },
      });
      if (error || !data || data.error) {
        const realMsg = await extractEdgeFunctionErrorMessage(
          error,
          data,
          "Não foi possível gerar o PIX agora.",
        );
        throw new Error(realMsg);
      }
      setPixData({
        qr_code: data.pix?.qr_code || data.qr_code,
        qr_code_base64: data.pix?.qr_code_base64 || data.qr_code_base64,
        payment_id: String(data.payment_id || data.id || ""),
      });
      toast.success("PIX gerado! Copie o código ou escaneie o QR Code para pagar.");
    } catch (err: any) {
      const msg = err?.message || "Não foi possível gerar o PIX agora.";
      setPaymentError(msg);
      toast.error(msg);
    } finally {
      setPixLoading(false);
    }
  };

  const handleSimulateHmlPix = async () => {
    if (!ag || !canSimulateHmlPix || simulatingPix) return;
    setSimulatingPix(true);
    setPaymentError(null);
    try {
      const { data, error } = await supabase.functions.invoke("payment-gateway", {
        body: {
          action: "simulate_hml_diarista_pix_approval",
          agendamento_id: ag.id,
          service_id: ag.id,
        },
      });
      if (error || !data || !data.success) {
        const realMsg = await extractEdgeFunctionErrorMessage(
          error,
          data,
          "Não foi possível simular a aprovação PIX em Homologação.",
        );
        throw new Error(realMsg);
      }
      const isLegacyCompleted = ag.status === "completed";
      setAg((prev) =>
        prev
          ? {
              ...prev,
              status: isLegacyCompleted ? "paid" : prev.status,
              paymentStatus: isLegacyCompleted ? "paid" : "paid_held",
              repasseLiberado: isLegacyCompleted ? true : false,
              checkinPin: data?.checkin_pin || prev.checkinPin,
              paymentMethod: "pix",
            }
          : prev,
      );
      setPaymentError(null);
      toast.success(
        isLegacyCompleted
          ? "Pagamento PIX simulado em Homologação com sucesso! ✓"
          : "Pagamento PIX simulado (retido até o check-in via PIN)! ✓",
      );
      await fetchAgendamento();
    } catch (err: any) {
      const msg = err?.message || "Falha ao simular PIX em Homologação.";
      setPaymentError(msg);
      toast.error(msg);
    } finally {
      setSimulatingPix(false);
    }
  };

  const handleCopyPix = async () => {
    if (!pixData?.qr_code) return;
    try {
      await navigator.clipboard.writeText(pixData.qr_code);
      setCopiedPix(true);
      toast.success("Código Pix Copia e Cola copiado!");
      setTimeout(() => setCopiedPix(false), 2000);
    } catch {
      toast.error("Não foi possível copiar o código Pix.");
    }
  };

  const handleCancel = async () => {
    if (!ag || cancelling) return;
    setCancelling(true);
    try {
      const { data, error } = await supabase.rpc("cancel_diarista_agendamento", {
        p_agendamento_id: ag.id,
        p_reason: cancelReason.trim() || "Cancelado pelo cliente",
      });
      if (error) throw error;
      setAg((prev) =>
        prev
          ? {
              ...prev,
              status: (data as any)?.status || "cancelled_tomador",
              cancelReason: cancelReason.trim() || "Cancelado pelo cliente",
            }
          : prev,
      );
      setShowCancelBox(false);
      toast.success("Agendamento cancelado.");
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível cancelar o agendamento.");
    } finally {
      setCancelling(false);
    }
  };

  const handleSendChat = async (text: string) => {
    const res = await sendMessage(text);
    if (!res.ok) {
      toast.error(res.error || "Erro ao enviar mensagem.");
      return;
    }
    setChatInput("");
  };

  const handleSaveRating = async () => {
    if (!ag || !user.uid || rating < 1 || savingRating || alreadyRated) return;
    setSavingRating(true);
    try {
      const { error } = await supabase.from("diarista_avaliacoes").insert({
        agendamento_id: ag.id,
        reviewer_id: user.uid,
        reviewed_id: ag.diaristaId,
        reviewer_role: "tomador",
        rating,
        comment: comentario.trim() || null,
      });
      if (error) {
        if (error.code === "23505") {
          setAlreadyRated(true);
          toast.info("Você já avaliou este serviço.");
          return;
        }
        throw error;
      }
      setAlreadyRated(true);
      toast.success("Avaliação enviada! Obrigado pelo feedback ✓");
    } catch (err: any) {
      toast.error(err?.message || "Erro ao enviar avaliação.");
    } finally {
      setSavingRating(false);
    }
  };

  if (loading) {
    return (
      <div style={{ background: "#09090B", minHeight: "100svh", color: "white", padding: 24 }}>
        <button onClick={() => navigate("/app/home")} style={{ background: "none", border: "none", color: "white", cursor: "pointer" }}>
          <ArrowLeft size={22} />
        </button>
        <p style={{ fontFamily: "DM Sans", marginTop: 24 }}>Carregando agendamento...</p>
      </div>
    );
  }

  if (!ag) {
    return (
      <div style={{ background: "#09090B", minHeight: "100svh", color: "white", padding: 24 }}>
        <button onClick={() => navigate("/app/home")} style={{ background: "none", border: "none", color: "white", cursor: "pointer" }}>
          <ArrowLeft size={22} />
        </button>
        <p style={{ fontFamily: "DM Sans", marginTop: 24 }}>Agendamento não encontrado.</p>
      </div>
    );
  }

  const currentIdx = STATUS_ORDER.indexOf(ag.status);
  const canCancel = ag.status === "pending_confirm" || ag.status === "confirmed" || ag.status === "in_progress";
  const initials = (diaristaInfo?.nome || "DI")
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div style={{ background: "#09090B", minHeight: "100svh", padding: "24px 24px 96px" }}>
      <header style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <button onClick={() => navigate("/app/home")} style={{ background: "none", border: "none", cursor: "pointer", padding: 0 }} aria-label="Voltar">
          <ArrowLeft size={22} color="white" />
        </button>
        <h1 style={{ fontFamily: "Syne", fontSize: 20, fontWeight: 700, color: "white", margin: 0 }}>Meu Agendamento</h1>
      </header>

      {!ag.status.startsWith("cancelled") && (
        <div style={{ marginTop: 24 }}>
          {STEPS.map((step, i) => {
            const done = i <= currentIdx;
            const active = i === currentIdx;
            const Icon = step.icon;
            return (
              <div key={step.key} style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: 32 }}>
                  <div
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 999,
                      background: done ? "#0DB87E" : "rgba(255,255,255,0.08)",
                      border: active ? "2px solid #0DB87E" : "none",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}
                  >
                    <Icon size={16} color={done ? "white" : "rgba(255,255,255,0.25)"} />
                  </div>
                  {i < STEPS.length - 1 && (
                    <div
                      style={{
                        width: 2,
                        flex: 1,
                        minHeight: 20,
                        marginTop: 4,
                        background: i < currentIdx ? "#0DB87E" : "rgba(255,255,255,0.10)",
                      }}
                    />
                  )}
                </div>
                <div style={{ paddingBottom: i < STEPS.length - 1 ? 18 : 0 }}>
                  <p style={{ fontFamily: "DM Sans", fontSize: 13, fontWeight: 600, color: done ? "white" : "rgba(255,255,255,0.35)", margin: 0 }}>
                    {step.label}
                  </p>
                  {active && (
                    <p style={{ fontFamily: "DM Sans", fontSize: 11, color: "#0DB87E", marginTop: 2, marginBottom: 0 }}>
                      Etapa atual
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {ag.status === "pending_confirm" && (
        <div className="mt-5 space-y-3">
          <div style={{ background: "rgba(245,166,35,0.08)", border: "1px solid rgba(245,166,35,0.25)", borderRadius: 12, padding: 14, display: "flex", gap: 10 }}>
            <AlertCircle size={16} color="#F5A623" style={{ flexShrink: 0, marginTop: 2 }} />
            <p style={{ fontFamily: "DM Sans", fontSize: 13, color: "rgba(255,255,255,0.8)", margin: 0 }}>
              {isPaymentHeld
                ? "Pagamento recebido e retido com segurança! Aguardando confirmação da diarista — o valor só será liberado com o seu PIN de 4 dígitos no check-in presencial."
                : "Aguardando confirmação da diarista. Você já pode pagar com proteção de escrow: o valor fica retido até o check-in com PIN."}
            </p>
          </div>
          {isPaymentHeld && ag.checkinPin && (!user.uid || ag.tomadorId === user.uid) && (
            <div
              data-testid="diarista-checkin-pin-card"
              className="rounded-2xl bg-amber-500/10 border border-amber-400/40 p-4 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-amber-300">
                  <KeyRound size={16} className="shrink-0" />
                  <span className="font-display text-xs font-extrabold uppercase tracking-wider">
                    PIN de Check-in (Início da Diária)
                  </span>
                </div>
                <span
                  data-testid="diarista-escrow-held-badge"
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#09090B] border border-amber-400/40 text-[10px] font-extrabold text-amber-300"
                >
                  <Lock size={10} /> Pagamento retido
                </span>
              </div>
              <div className="flex items-center justify-center gap-2.5 py-1">
                {ag.checkinPin.split("").map((digit, idx) => (
                  <span
                    key={idx}
                    className="w-12 h-14 rounded-xl bg-[#09090B] border-2 border-amber-400/60 flex items-center justify-center font-mono text-2xl font-black text-amber-300 shadow-inner"
                  >
                    {digit}
                  </span>
                ))}
              </div>
              <p className="text-xs text-zinc-200 leading-relaxed text-center m-0">
                Informe estes 4 dígitos à diarista <strong>somente na chegada presencial</strong> para iniciar o serviço e liberar o pagamento.
              </p>
            </div>
          )}
        </div>
      )}

      {ag.status === "confirmed" && (
        <div className="mt-5 space-y-3">
          <div style={{ background: "rgba(13,184,126,0.08)", border: "1px solid rgba(13,184,126,0.25)", borderRadius: 12, padding: 14, display: "flex", gap: 10 }}>
            <CheckCircle size={16} color="#0DB87E" style={{ flexShrink: 0, marginTop: 2 }} />
            <p style={{ fontFamily: "DM Sans", fontSize: 13, color: "white", margin: 0 }}>
              Agendamento confirmado! Prepare-se para o dia {new Date(`${ag.data}T12:00:00`).toLocaleDateString("pt-BR")} às {ag.hora.slice(0, 5)}.
            </p>
          </div>

          {ag.checkinPin && (!user.uid || ag.tomadorId === user.uid) && (
            <div
              data-testid="diarista-checkin-pin-card"
              className="rounded-2xl bg-amber-500/10 border border-amber-400/40 p-4 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-amber-300">
                  <KeyRound size={16} className="shrink-0" />
                  <span className="font-display text-xs font-extrabold uppercase tracking-wider">
                    PIN de Check-in (Início da Diária)
                  </span>
                </div>
                {isPaymentHeld && (
                  <span
                    data-testid="diarista-escrow-held-badge"
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#09090B] border border-amber-400/40 text-[10px] font-extrabold text-amber-300"
                  >
                    <Lock size={10} /> Pagamento retido · PIN
                  </span>
                )}
              </div>
              <div className="flex items-center justify-center gap-2.5 py-1">
                {ag.checkinPin.split("").map((digit, idx) => (
                  <span
                    key={idx}
                    className="w-12 h-14 rounded-xl bg-[#09090B] border-2 border-amber-400/60 flex items-center justify-center font-mono text-2xl font-black text-amber-300 shadow-inner"
                  >
                    {digit}
                  </span>
                ))}
              </div>
              <p className="text-xs text-zinc-200 leading-relaxed text-center m-0">
                Informe estes 4 dígitos à diarista <strong>somente na chegada presencial</strong> para liberar o início do serviço{isPaymentHeld ? " e o pagamento retido" : ""}.
              </p>
            </div>
          )}
        </div>
      )}

      {ag.status === "in_progress" && (
        <div className="mt-5 space-y-2">
          <div style={{ background: "rgba(13,184,126,0.10)", border: "1px solid rgba(13,184,126,0.25)", borderRadius: 12, padding: 14, display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ width: 8, height: 8, borderRadius: 999, background: "#0DB87E", animation: "ubt-pulse-dot 1.4s ease-in-out infinite" }} />
            <p style={{ fontFamily: "DM Sans", fontSize: 13, color: "white", margin: 0 }}>
              Serviço em andamento{" "}
              {ag.checkinAt
                ? `(check-in às ${new Date(ag.checkinAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })})`
                : `às ${ag.hora.slice(0, 5)}`}.
            </p>
          </div>
          {ag.repasseLiberado && (
            <div
              data-testid="diarista-escrow-released-badge"
              className="rounded-xl bg-[#00E676]/10 border border-[#00E676]/35 px-3.5 py-2 flex items-center gap-2 text-xs font-bold text-[#00E676]"
            >
              <CheckCircle size={14} className="shrink-0" />
              Pagamento liberado no check-in via PIN · Check-out sem PIN.
            </div>
          )}
        </div>
      )}

      {ag.status === "paid" && (
        <div style={{ background: "rgba(13,184,126,0.12)", border: "1px solid rgba(13,184,126,0.35)", borderRadius: 14, padding: 16, marginTop: 20 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <CheckCircle size={22} color="#0DB87E" />
            <div>
              <p style={{ fontFamily: "Syne", fontSize: 15, fontWeight: 700, color: "white", margin: 0 }}>
                Pagamento confirmado e liberado!
              </p>
              <p style={{ fontFamily: "DM Sans", fontSize: 12, color: "rgba(255,255,255,0.7)", margin: "2px 0 0" }}>
                Diária quitada com split UBT ({activeSplit.providerNetPercent.toFixed(2).replace(".", ",")}% profissional · {activeSplit.ubtTotalPercent.toFixed(2).replace(".", ",")}% plataforma).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate(`/app/gerenciar/transacao/${ag.id}`)}
            style={{
              marginTop: 12,
              width: "100%",
              background: "rgba(13,184,126,0.2)",
              border: "1px solid rgba(13,184,126,0.4)",
              color: "#0DB87E",
              borderRadius: 12,
              padding: "11px 14px",
              fontFamily: "Syne",
              fontSize: 13,
              fontWeight: 700,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
            }}
          >
            <Receipt size={16} /> Ver Comprovante / Extrato
          </button>
        </div>
      )}

      {ag.status === "refunded" && (
        <div className="mt-5 rounded-2xl bg-sky-500/10 border border-sky-400/35 p-4 flex items-start gap-3">
          <RotateCcw size={18} className="text-sky-300 shrink-0 mt-0.5" />
          <div>
            <p className="font-display text-sm font-bold text-white m-0">Pagamento estornado</p>
            <p className="text-xs text-zinc-300 mt-1 mb-0">
              O estorno deste agendamento foi processado pela UBT e o serviço foi encerrado.
            </p>
          </div>
        </div>
      )}

      {ag.status.startsWith("cancelled") && (
        <div style={{ background: "rgba(232,64,64,0.08)", border: "1px solid rgba(232,64,64,0.25)", borderRadius: 12, padding: 14, marginTop: 20 }}>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <XCircle size={16} color="#E84040" />
            <p style={{ fontFamily: "DM Sans", fontSize: 13, color: "white", margin: 0 }}>
              Agendamento cancelado{ag.cancelReason ? `: ${ag.cancelReason}` : "."}
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate(`/app/diaristas/agendar/${ag.diaristaId}`)}
            style={{ marginTop: 10, width: "100%", background: "#0DB87E", color: "white", border: "none", borderRadius: 999, padding: "10px 16px", fontFamily: "Syne", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
          >
            Reagendar
          </button>
        </div>
      )}

      {/* Detalhes do Agendamento */}
      <div style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 14, padding: 16, marginTop: 20 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ width: 40, height: 40, borderRadius: 999, background: "rgba(13,184,126,0.15)", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <span style={{ fontFamily: "Syne", fontSize: 14, fontWeight: 700, color: "#0DB87E" }}>{initials}</span>
          </div>
          <span style={{ fontFamily: "DM Sans", fontSize: 14, fontWeight: 600, color: "white", flex: 1 }}>
            {diaristaInfo?.nome ?? "Diarista UBT"}
          </span>
          {diaristaInfo && diaristaInfo.rating > 0 && (
            <span style={{ fontFamily: "DM Sans", fontSize: 12, color: "#F5A623" }}>★ {diaristaInfo.rating.toFixed(1)}</span>
          )}
        </div>
        <div style={{ borderTop: "1px solid rgba(255,255,255,0.08)", marginTop: 12, paddingTop: 12, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <div>
            <p style={{ fontFamily: "DM Sans", fontSize: 11, color: "rgba(255,255,255,0.45)", margin: 0 }}>Data</p>
            <p style={{ fontFamily: "DM Sans", fontSize: 13, color: "white", margin: 0 }}>
              {new Date(`${ag.data}T12:00:00`).toLocaleDateString("pt-BR")}
            </p>
          </div>
          <div>
            <p style={{ fontFamily: "DM Sans", fontSize: 11, color: "rgba(255,255,255,0.45)", margin: 0 }}>Hora</p>
            <p style={{ fontFamily: "DM Sans", fontSize: 13, color: "white", margin: 0 }}>{ag.hora.slice(0, 5)}</p>
          </div>
          <div style={{ gridColumn: "1 / -1" }}>
            <p style={{ fontFamily: "DM Sans", fontSize: 11, color: "rgba(255,255,255,0.45)", margin: 0 }}>Endereço</p>
            <p style={{ fontFamily: "DM Sans", fontSize: 13, color: "white", margin: 0 }}>
              {ag.local.endereco}
              {ag.local.complemento ? ` · ${ag.local.complemento}` : ""}
            </p>
          </div>
          <div>
            <p style={{ fontFamily: "DM Sans", fontSize: 11, color: "rgba(255,255,255,0.45)", margin: 0 }}>Área</p>
            <p style={{ fontFamily: "DM Sans", fontSize: 13, color: "white", margin: 0 }}>{ag.local.m2}m²</p>
          </div>
          <div>
            <p style={{ fontFamily: "DM Sans", fontSize: 11, color: "rgba(255,255,255,0.45)", margin: 0 }}>Total</p>
            <p style={{ fontFamily: "Syne", fontSize: 14, fontWeight: 700, color: "#0DB87E", margin: 0 }}>
              R$ {ag.valorTotal.toFixed(2).replace(".", ",")}
            </p>
          </div>
        </div>
        {ag.materiaisSolicitados?.length > 0 && (
          <div style={{ marginTop: 12, display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            {ag.materiaisSolicitados.map((mId) => {
              const m = MATERIAIS_PADRAO.find((x) => x.id === mId) || MATERIAIS_DETALHADOS.find((x) => x.id === mId);
              return m ? <span key={mId} style={{ fontSize: 14 }} title={m.nome}>{m.emoji}</span> : null;
            })}
            <span style={{ fontFamily: "DM Sans", fontSize: 11, color: "rgba(255,255,255,0.45)", marginLeft: 4 }}>
              materiais solicitados
            </span>
          </div>
        )}
        {ag.notes && (
          <p style={{ fontFamily: "DM Sans", fontSize: 13, color: "rgba(255,255,255,0.65)", fontStyle: "italic", marginTop: 10, marginBottom: 0 }}>
            "{ag.notes}"
          </p>
        )}
      </div>

      {/* Chat Rápido Real (diarista_mensagens) */}
      {chatEnabled && (
        <div style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 14, padding: 14, marginTop: 16 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
            <MessageSquare size={15} color="#0DB87E" />
            <span style={{ fontFamily: "Syne", fontSize: 13, fontWeight: 700, color: "white" }}>Chat com a Diarista</span>
          </div>

          {messages.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 160, overflowY: "auto", marginBottom: 10 }}>
              {messages.map((m) => {
                const mine = m.sender_role === "tomador";
                return (
                  <div
                    key={m.id}
                    style={{
                      alignSelf: mine ? "flex-end" : "flex-start",
                      background: mine ? "rgba(13,184,126,0.18)" : "rgba(255,255,255,0.07)",
                      border: `1px solid ${mine ? "rgba(13,184,126,0.35)" : "rgba(255,255,255,0.10)"}`,
                      borderRadius: 10,
                      padding: "6px 10px",
                      maxWidth: "85%",
                    }}
                  >
                    <p style={{ fontFamily: "DM Sans", fontSize: 12, color: "white", margin: 0 }}>{m.message_text}</p>
                  </div>
                );
              })}
            </div>
          )}

          <div className="no-scrollbar" style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 8, scrollbarWidth: "none" }}>
            {presets.map((p) => (
              <button
                key={p}
                type="button"
                disabled={sending}
                onClick={() => handleSendChat(p)}
                style={{
                  flexShrink: 0,
                  background: "rgba(255,255,255,0.06)",
                  border: "1px solid rgba(255,255,255,0.10)",
                  borderRadius: 999,
                  padding: "5px 10px",
                  color: "rgba(255,255,255,0.75)",
                  fontFamily: "DM Sans",
                  fontSize: 11,
                  cursor: "pointer",
                }}
              >
                {p}
              </button>
            ))}
          </div>

          <div style={{ display: "flex", gap: 8 }}>
            <input
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && chatInput.trim()) handleSendChat(chatInput); }}
              placeholder="Enviar mensagem rápida..."
              style={{
                flex: 1,
                background: "rgba(0,0,0,0.3)",
                border: "1px solid rgba(255,255,255,0.12)",
                borderRadius: 10,
                padding: "9px 12px",
                color: "white",
                fontFamily: "DM Sans",
                fontSize: 13,
                outline: "none",
              }}
            />
            <button
              type="button"
              disabled={sending || !chatInput.trim()}
              onClick={() => handleSendChat(chatInput)}
              aria-label="Enviar mensagem"
              style={{
                background: "#0DB87E",
                color: "white",
                border: "none",
                borderRadius: 10,
                padding: "0 14px",
                cursor: "pointer",
                opacity: sending || !chatInput.trim() ? 0.5 : 1,
              }}
            >
              <Send size={15} />
            </button>
          </div>
        </div>
      )}

      {/* Cancelamento real via RPC (permitido antes de paid) */}
      {canCancel && (
        <div style={{ marginTop: 16 }}>
          {!showCancelBox ? (
            <button
              type="button"
              onClick={() => setShowCancelBox(true)}
              style={{ width: "100%", background: "transparent", border: "1px solid rgba(232,64,64,0.35)", color: "rgba(255,255,255,0.65)", fontFamily: "DM Sans", fontSize: 14, borderRadius: 999, padding: "12px", cursor: "pointer" }}
            >
              Cancelar agendamento
            </button>
          ) : (
            <div style={{ background: "rgba(232,64,64,0.08)", border: "1px solid rgba(232,64,64,0.25)", borderRadius: 14, padding: 14 }}>
              <p style={{ fontFamily: "DM Sans", fontSize: 13, fontWeight: 600, color: "white", margin: "0 0 8px" }}>
                Motivo do cancelamento:
              </p>
              <textarea
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Ex.: Precisei reagendar a data..."
                style={{ width: "100%", height: 68, background: "rgba(0,0,0,0.35)", border: "1px solid rgba(255,255,255,0.12)", borderRadius: 10, padding: 10, color: "white", fontFamily: "DM Sans", fontSize: 13, outline: "none", resize: "none" }}
              />
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                <button
                  type="button"
                  onClick={() => setShowCancelBox(false)}
                  style={{ flex: 1, padding: 10, borderRadius: 999, border: "1px solid rgba(255,255,255,0.15)", background: "transparent", color: "rgba(255,255,255,0.7)", fontFamily: "DM Sans", fontSize: 13, cursor: "pointer" }}
                >
                  Voltar
                </button>
                <button
                  type="button"
                  disabled={cancelling}
                  onClick={handleCancel}
                  style={{ flex: 1, padding: 10, borderRadius: 999, border: "none", background: "#E84040", color: "white", fontFamily: "DM Sans", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
                >
                  {cancelling ? "Cancelando..." : "Confirmar cancelamento"}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Pagamento REAL antecipado (escrow retido até PIN no check-in) ou legado ao final */}
      {canPayNow && (
        <div style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.10)", borderRadius: 16, padding: 16, marginTop: 20 }}>
          <p style={{ fontFamily: "Syne", fontSize: 18, fontWeight: 700, color: "white", margin: 0, textAlign: "center" }}>
            {ag.status === "completed" ? "Pagamento da Diária" : "Pagamento Protegido (Escrow)"}
          </p>
          <p style={{ fontFamily: "DM Sans", fontSize: 13, color: "rgba(255,255,255,0.65)", textAlign: "center", marginTop: 4 }}>
            {ag.status === "completed"
              ? `Serviço concluído · Total: R$ ${ag.valorTotal.toFixed(2).replace(".", ",")}`
              : `Total: R$ ${ag.valorTotal.toFixed(2).replace(".", ",")} · Valor retido até o check-in com PIN`}
          </p>

          <div style={{ margin: "14px 0" }}>
            <SplitBreakdown total={ag.valorTotal} />
          </div>

          <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
            <button
              type="button"
              onClick={() => setPaymentTab("pix")}
              style={{
                flex: 1,
                padding: "10px",
                borderRadius: 10,
                background: paymentTab === "pix" ? "#0DB87E" : "rgba(255,255,255,0.06)",
                color: "white",
                border: "none",
                fontFamily: "DM Sans",
                fontSize: 13,
                fontWeight: 600,
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
              }}
            >
              <QrCode size={15} /> PIX
            </button>
            <button
              type="button"
              onClick={() => setPaymentTab("card")}
              style={{
                flex: 1,
                padding: "10px",
                borderRadius: 10,
                background: paymentTab === "card" ? "#0DB87E" : "rgba(255,255,255,0.06)",
                color: "white",
                border: "none",
                fontFamily: "DM Sans",
                fontSize: 13,
                fontWeight: 600,
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
              }}
            >
              <CreditCard size={15} /> Cartão
            </button>
          </div>

          <CheckoutPriceTransparencyCard
            baseAmount={ag.valorTotal}
            selectedMethod={paymentTab}
            creditCardFeePercent={creditCardFeePercent}
            className="mb-3.5"
          />

          {paymentError && canPayNow && (
            <div
              data-testid="diarista-payment-error-banner"
              className="mb-3 rounded-xl bg-red-500/10 border border-red-500/35 px-3.5 py-2.5 flex items-start gap-2 text-xs text-red-200"
            >
              <AlertCircle size={15} className="text-red-400 shrink-0 mt-0.5" />
              <span>{paymentError}</span>
            </div>
          )}

          {paymentTab === "pix" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {pixData?.qr_code_base64 && (
                <div style={{ background: "white", padding: 12, borderRadius: 12, width: 196, margin: "0 auto" }}>
                  <img
                    src={`data:image/png;base64,${pixData.qr_code_base64}`}
                    alt="QR Code PIX Diarista UBT"
                    style={{ width: "100%", height: "auto", display: "block" }}
                  />
                </div>
              )}

              {pixData?.qr_code ? (
                <>
                  <div style={{ display: "flex", alignItems: "center", background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)", borderRadius: 12, padding: "10px 14px", gap: 10 }}>
                    <span style={{ fontFamily: "DM Sans", fontSize: 12, color: "rgba(255,255,255,0.7)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>
                      {pixData.qr_code}
                    </span>
                    <button type="button" onClick={handleCopyPix} style={{ background: "none", border: "none", cursor: "pointer", padding: 4, display: "flex" }} aria-label="Copiar Pix">
                      {copiedPix ? <Check size={16} color="#0DB87E" /> : <Copy size={16} color="rgba(255,255,255,0.75)" />}
                    </button>
                  </div>
                  <p style={{ fontFamily: "DM Sans", fontSize: 11, color: "#0DB87E", textAlign: "center", margin: 0 }}>
                    Aguardando confirmação automática do pagamento via Mercado Pago...
                  </p>
                </>
              ) : (
                <button
                  type="button"
                  disabled={pixLoading}
                  onClick={handleGeneratePix}
                  style={{
                    width: "100%",
                    background: "#0DB87E",
                    color: "white",
                    border: "none",
                    borderRadius: 999,
                    padding: "14px",
                    fontFamily: "Syne",
                    fontSize: 14,
                    fontWeight: 600,
                    cursor: pixLoading ? "not-allowed" : "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                  }}
                >
                  {pixLoading ? (
                    <>
                      <Loader2 size={16} className="animate-spin" /> Gerando Pix...
                    </>
                  ) : (
                    "Gerar QR Code Pix"
                  )}
                </button>
              )}

              {canSimulateHmlPix && (
                <button
                  type="button"
                  data-testid="diarista-hml-simulate-pix-btn"
                  disabled={simulatingPix}
                  onClick={handleSimulateHmlPix}
                  className="w-full py-3 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/45 text-amber-200 text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {simulatingPix ? (
                    <>
                      <Loader2 size={14} className="animate-spin" /> Simulando aprovação PIX (HML)...
                    </>
                  ) : (
                    <>
                      <FlaskConical size={14} /> Simular Pagamento PIX (HML)
                    </>
                  )}
                </button>
              )}
            </div>
          )}

          {paymentTab === "card" && (
            <CheckoutUniversal
              serviceType="diarista"
              serviceId={ag.id}
              providerId={ag.diaristaId}
              providerName={diaristaInfo?.nome || "Diarista UBT"}
              amount={ag.valorTotal}
              creditCardFeePercent={creditCardFeePercent}
              onSuccess={() => {
                const isLegacyCompleted = ag.status === "completed";
                setAg((prev) =>
                  prev
                    ? {
                        ...prev,
                        status: isLegacyCompleted ? "paid" : prev.status,
                        paymentStatus: isLegacyCompleted ? "paid" : "paid_held",
                        paymentMethod: "card",
                      }
                    : prev,
                );
                toast.success(
                  isLegacyCompleted
                    ? "Pagamento aprovado! ✓"
                    : "Pagamento protegido recebido! Informe seu PIN de 4 dígitos no check-in.",
                );
                fetchAgendamento();
              }}
              onError={(msg) => {
                toast.error(msg || "Falha ao processar pagamento.");
              }}
            />
          )}
        </div>
      )}

      {/* Avaliação real (persistida em diarista_avaliacoes) */}
      {(ag.status === "paid" || ag.status === "completed") && (
        <div style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 14, padding: 16, marginTop: 20 }}>
          {alreadyRated ? (
            <div style={{ textAlign: "center", padding: "8px 0" }}>
              <CheckCircle size={28} color="#0DB87E" style={{ margin: "0 auto 8px" }} />
              <p style={{ fontFamily: "Syne", fontSize: 15, fontWeight: 700, color: "white", margin: 0 }}>
                Avaliação registrada!
              </p>
              <p style={{ fontFamily: "DM Sans", fontSize: 12, color: "rgba(255,255,255,0.55)", margin: "4px 0 0" }}>
                Obrigado por avaliar o serviço de {diaristaInfo?.nome || "sua diarista"}.
              </p>
            </div>
          ) : (
            <>
              <p style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 700, color: "white", textAlign: "center", margin: 0 }}>
                Como foi o serviço?
              </p>
              <div style={{ display: "flex", justifyContent: "center", gap: 8, marginTop: 12 }}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} type="button" onClick={() => setRating(n)} aria-label={`Nota ${n}`} style={{ background: "none", border: "none", cursor: "pointer" }}>
                    <Star size={32} fill={n <= rating ? "#F5A623" : "transparent"} color="#F5A623" />
                  </button>
                ))}
              </div>
              <textarea
                value={comentario}
                onChange={(e) => setComentario(e.target.value)}
                placeholder="Deixe um comentário (opcional)"
                style={{ width: "100%", marginTop: 12, background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.10)", borderRadius: 12, padding: 12, fontFamily: "DM Sans", fontSize: 14, color: "white", height: 80, resize: "none", outline: "none" }}
              />
              <button
                type="button"
                disabled={rating < 1 || savingRating}
                onClick={handleSaveRating}
                style={{
                  marginTop: 12,
                  width: "100%",
                  background: rating < 1 || savingRating ? "rgba(255,255,255,0.1)" : "#0DB87E",
                  color: "white",
                  border: "none",
                  borderRadius: 999,
                  padding: "14px",
                  fontFamily: "Syne",
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: rating < 1 || savingRating ? "not-allowed" : "pointer",
                }}
              >
                {savingRating ? "Enviando..." : "Enviar avaliação"}
              </button>
            </>
          )}
        </div>
      )}

      <style>{`@keyframes ubt-pulse-dot { 0%,100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.5; transform: scale(0.85); } }`}</style>
    </div>
  );
};

export default DiaristaAgendamentoPage;
