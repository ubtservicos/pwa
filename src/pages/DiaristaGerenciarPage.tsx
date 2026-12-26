import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  MapPin,
  Ruler,
  AlertTriangle,
  CheckCircle,
  Star,
  Clock,
  QrCode,
  Copy,
  Check,
  Loader2,
  Send,
  MessageSquare,
  Receipt,
  KeyRound,
  Lock,
  RotateCcw,
} from "lucide-react";
import { MATERIAIS_PADRAO } from "@/mocks/diaristasMateriais";
import PrimaryButtonLight from "@/components/prestador/PrimaryButtonLight";
import { calcSplit, SPLIT_META, formatBRL } from "@/utils/ride";
import { supabase } from "@/lib/supabase";
import { extractEdgeFunctionErrorMessage } from "@/lib/edgeFunctionError";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useActivePlatformSplit } from "@/hooks/useActivePlatformSplit";
import { grossToNetPrice, formatSplitPercentPtBr } from "@/lib/splitPriceCalculator";
import { useDiaristaQuickMessages } from "@/hooks/useDiaristaQuickMessages";
import { isTodayInSaoPaulo } from "@/components/diaristas/DiaristaTrustBadges";
import { getFaixaTitulo, getTipoLimpezaLabel } from "@/lib/diaristasSizing";
import { toast } from "sonner";

type AgStatus =
  | "pending_confirm"
  | "confirmed"
  | "in_progress"
  | "completed"
  | "paid"
  | "refunded"
  | "cancelled"
  | "cancelled_diarista"
  | "cancelled_tomador";

interface Agendamento {
  id: string;
  status: AgStatus;
  diaristaId: string;
  tomadorId: string;
  tomador: string;
  data: string;
  hora: string;
  endereco: string;
  m2: number;
  faixaImovel?: string | null;
  areaEstimadaLabel?: string | null;
  qtdQuartos?: number | null;
  qtdBanheiros?: number | null;
  tipoLimpeza?: string | null;
  forneceProdutos?: boolean;
  valorTotal: number;
  materiaisSolicitados: string[];
  notes?: string;
  cancelReason?: string | null;
  checkinAt?: string | null;
  checkoutAt?: string | null;
  paidAt?: string | null;
  paymentStatus?: string | null;
  repasseLiberado?: boolean;
  repasseLiberadoEm?: string | null;
  pixQrCode?: string | null;
  pixQrCodeBase64?: string | null;
  pixPaymentId?: string | null;
}

const DiaristaGerenciarPage = () => {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const user = useCurrentUser();
  const activeSplit = useActivePlatformSplit();
  const [agendamento, setAgendamento] = useState<Agendamento | null>(null);
  const [status, setStatus] = useState<AgStatus>("pending_confirm");
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [, tick] = useState(0);
  const [updating, setUpdating] = useState(false);

  // Check-in PIN (4 dígitos fornecidos pelo cliente na chegada — NUNCA exibido na tela da diarista)
  const [checkinPinInput, setCheckinPinInput] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinAttempts, setPinAttempts] = useState<number>(0);

  // PIX presencial at completed
  const [pixData, setPixData] = useState<{ qr_code?: string; qr_code_base64?: string; payment_id?: string } | null>(null);
  const [pixLoading, setPixLoading] = useState(false);
  const [copiedPix, setCopiedPix] = useState(false);
  const pollPixRef = useRef<number | null>(null);

  // Quick chat
  const [chatInput, setChatInput] = useState("");

  // Rating
  const [rating, setRating] = useState(0);
  const [comentario, setComentario] = useState("");
  const [alreadyRated, setAlreadyRated] = useState(false);
  const [savingRating, setSavingRating] = useState(false);
  const [loading, setLoading] = useState(true);

  const chatEnabled = Boolean(
    agendamento && !status.startsWith("cancelled") && status !== "paid",
  );
  const { messages, sending, sendMessage, presets } = useDiaristaQuickMessages({
    agendamentoId: id,
    senderId: user.uid,
    senderRole: "diarista",
    enabled: chatEnabled,
  });

  const fetchAgendamento = useCallback(async () => {
    if (!id) return;
    try {
      // Seleção explícita SEM checkin_pin (sigilo estrito: PIN existe apenas no app do cliente)
      const { data, error } = await supabase
        .from("diarista_agendamentos")
        .select(
          "id, status, diarista_id, tomador_id, data, hora, local, materiais_solicitados, valor_base, valor_materiais, valor_total, payment_status, payment_method, repasse_liberado, repasse_liberado_em, notes, cancel_reason, checkin_at, started_at, checkout_at, completed_at, paid_at, refunded_at, pix_copy_paste, pix_qr_code_base64, pix_payment_id, pix_charge_status, faixa_imovel, area_estimada_label, qtd_quartos, qtd_banheiros, tipo_limpeza, fornece_produtos, taxa_produtos, pin_verified_at, pin_attempts",
        )
        .eq("id", id)
        .maybeSingle();

      if (error) throw error;
      if (!data) {
        setAgendamento(null);
        return;
      }

      const { data: userData } = await supabase
        .from("usuarios")
        .select("nome")
        .eq("id", data.tomador_id)
        .maybeSingle();

      const loc =
        typeof data.local === "string"
          ? (() => {
              try {
                return JSON.parse(data.local);
              } catch {
                return { endereco: data.local, m2: 0 };
              }
            })()
          : data.local;

      const resolvedPixCode = (data as any).pix_copy_paste || (data as any).pix_qr_code || null;

      const mapped: Agendamento = {
        id: data.id,
        status: data.status as AgStatus,
        diaristaId: data.diarista_id,
        tomadorId: data.tomador_id,
        tomador: userData?.nome || "Cliente",
        data: data.data,
        hora: String(data.hora || "").slice(0, 5),
        endereco: loc?.endereco || "",
        m2: Number(loc?.m2 || 0),
        faixaImovel: data.faixa_imovel || loc?.faixa_imovel || null,
        areaEstimadaLabel: data.area_estimada_label || loc?.area_estimada_label || null,
        qtdQuartos: data.qtd_quartos ?? loc?.qtd_quartos ?? null,
        qtdBanheiros: data.qtd_banheiros ?? loc?.qtd_banheiros ?? 1,
        tipoLimpeza: data.tipo_limpeza || "padrao",
        forneceProdutos: data.fornece_produtos !== false,
        valorTotal: Number(data.valor_total || 0),
        materiaisSolicitados: Array.isArray(data.materiais_solicitados) ? data.materiais_solicitados : [],
        notes: data.notes || "",
        cancelReason: data.cancel_reason || null,
        checkinAt: data.checkin_at || data.started_at || null,
        checkoutAt: data.checkout_at || data.completed_at || null,
        paidAt: data.paid_at || null,
        paymentStatus: (data as any).payment_status || null,
        repasseLiberado: Boolean((data as any).repasse_liberado),
        repasseLiberadoEm: (data as any).repasse_liberado_em || null,
        pixQrCode: resolvedPixCode,
        pixQrCodeBase64: data.pix_qr_code_base64 || null,
        pixPaymentId: data.pix_payment_id || null,
      };
      setAgendamento(mapped);
      setStatus(data.status as AgStatus);
      setPinAttempts(Number((data as any).pin_attempts || 0));

      if (resolvedPixCode || data.pix_qr_code_base64 || data.pix_payment_id) {
        setPixData({
          qr_code: resolvedPixCode || undefined,
          qr_code_base64: data.pix_qr_code_base64 || undefined,
          payment_id: data.pix_payment_id || undefined,
        });
      }
    } catch (e) {
      console.error("[DiaristaGerenciarPage] Erro ao buscar agendamento:", e);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchAgendamento();

    if (!id) return;
    const channel = supabase
      .channel(`diarista-gerenciar-${id}`)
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

  useEffect(() => {
    if (status !== "in_progress") return;
    const iv = window.setInterval(() => tick((n) => n + 1), 30_000);
    return () => window.clearInterval(iv);
  }, [status]);

  // Poll PIX status when PIX presencial is active during completed status
  useEffect(() => {
    if (pollPixRef.current) {
      window.clearInterval(pollPixRef.current);
      pollPixRef.current = null;
    }

    const canPoll =
      Boolean(id) &&
      status === "completed" &&
      Boolean(pixData?.payment_id || agendamento?.pixPaymentId);

    if (!canPoll) return;

    pollPixRef.current = window.setInterval(async () => {
      try {
        const { data } = await supabase.functions.invoke("payment-gateway", {
          body: { action: "check_diarista_pix_status", service_id: id, agendamento_id: id },
        });
        if (data?.status === "approved" || data?.agendamento_status === "paid" || data?.ride_status === "paid") {
          setStatus("paid");
          setAgendamento((prev) => (prev ? { ...prev, status: "paid" } : prev));
          toast.success(
            `Pagamento PIX confirmado! Repasse (${formatSplitPercentPtBr(activeSplit.providerNetPercent)} profissional) registrado ✓`,
          );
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
  }, [id, status, pixData?.payment_id, agendamento?.pixPaymentId]);

  const handleConfirm = async () => {
    if (!id || updating) return;
    setUpdating(true);
    try {
      const { error } = await supabase.rpc("confirm_diarista_agendamento", { p_agendamento_id: id });
      if (error) throw error;
      setStatus("confirmed");
      setAgendamento((prev) => (prev ? { ...prev, status: "confirmed" } : prev));
      toast.success("Agendamento confirmado! ✓");
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível confirmar o agendamento.");
    } finally {
      setUpdating(false);
    }
  };

  const handleCancel = async () => {
    if (!id || updating || !motivo.trim()) return;
    setUpdating(true);
    try {
      const { error } = await supabase.rpc("cancel_diarista_agendamento", {
        p_agendamento_id: id,
        p_reason: motivo.trim(),
      });
      if (error) throw error;
      setStatus("cancelled_diarista");
      setAgendamento((prev) =>
        prev ? { ...prev, status: "cancelled_diarista", cancelReason: motivo.trim() } : prev,
      );
      setShowCancelModal(false);
      toast.success("Agendamento cancelado.");
    } catch (err: any) {
      toast.error(err?.message || "Erro ao cancelar agendamento.");
    } finally {
      setUpdating(false);
    }
  };

  const handleCheckin = async () => {
    if (!id || updating) return;
    const cleanPin = checkinPinInput.replace(/\D/g, "");
    if (cleanPin.length !== 4) {
      setPinError("Digite os 4 dígitos do PIN informado pelo cliente.");
      toast.error("Informe o PIN de 4 dígitos do cliente para iniciar.");
      return;
    }
    setUpdating(true);
    setPinError(null);
    try {
      const { data, error } = await supabase.rpc("checkin_diarista_agendamento", {
        p_agendamento_id: id,
        p_pin: cleanPin,
      });
      if (error) throw error;
      if (data && (data as any).ok === false) {
        const attempts = Number((data as any).pin_attempts || pinAttempts + 1);
        setPinAttempts(attempts);
        const msg =
          (data as any).message ||
          "Código PIN incorreto. Confirme os 4 dígitos exibidos no app do cliente.";
        setPinError(msg);
        toast.error(msg);
        return;
      }
      const nowIso = (data as any)?.checkin_at || (data as any)?.started_at || new Date().toISOString();
      const escrowReleased = Boolean((data as any)?.escrow_released);
      setStatus("in_progress");
      setAgendamento((prev) =>
        prev
          ? {
              ...prev,
              status: "in_progress",
              checkinAt: nowIso,
              repasseLiberado: escrowReleased || prev.repasseLiberado,
              paymentStatus: escrowReleased ? "paid" : prev.paymentStatus,
            }
          : prev,
      );
      setCheckinPinInput("");
      setPinError(null);
      if (escrowReleased) {
        toast.success("PIN validado! Serviço iniciado e pagamento liberado com sucesso ✓");
        void (async () => {
          try {
            await supabase.functions.invoke("nfse-order-dispatch", {
              body: { service_type: "diarista", pedido_id: id },
            });
          } catch {
            // Non-blocking best-effort NFS-e dispatch
          }
        })();
      } else {
        toast.success("PIN validado! Serviço iniciado e cronômetro registrado.");
      }
    } catch (err: any) {
      const msg = err?.message || "Não foi possível iniciar o serviço.";
      setPinError(msg);
      toast.error(msg);
    } finally {
      setUpdating(false);
    }
  };

  const handleCheckout = async () => {
    if (!id || updating) return;
    setUpdating(true);
    try {
      const { data, error } = await supabase.rpc("checkout_diarista_agendamento", { p_agendamento_id: id });
      if (error) throw error;
      const outIso = (data as any)?.checkout_at || (data as any)?.completed_at || new Date().toISOString();
      const nextStatus = ((data as any)?.status || "completed") as AgStatus;
      setStatus(nextStatus);
      setAgendamento((prev) =>
        prev
          ? {
              ...prev,
              status: nextStatus,
              checkoutAt: outIso,
              repasseLiberado: Boolean((data as any)?.repasse_liberado) || prev.repasseLiberado,
            }
          : prev,
      );
      toast.success(
        nextStatus === "paid"
          ? "Serviço concluído e quitado! ✓"
          : "Serviço concluído! Aguarde o cliente pagar ou gere um PIX presencial.",
      );
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível concluir o serviço.");
    } finally {
      setUpdating(false);
    }
  };

  const handleChargePixPresencial = async () => {
    if (!agendamento || status !== "completed" || pixLoading) return;
    setPixLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("payment-gateway", {
        body: {
          action: "create_diarista_pix_charge",
          service_type: "diarista",
          service_id: agendamento.id,
          agendamento_id: agendamento.id,
          provider_id: agendamento.diaristaId,
          transaction_amount: Number(agendamento.valorTotal.toFixed(2)),
          payment_method_id: "pix",
        },
      });
      if (error || !data || data.error) {
        const realMsg = await extractEdgeFunctionErrorMessage(
          error,
          data,
          "Erro ao gerar cobrança PIX.",
        );
        throw new Error(realMsg);
      }
      setPixData({
        qr_code: data.pix?.qr_code || data.qr_code,
        qr_code_base64: data.pix?.qr_code_base64 || data.qr_code_base64,
        payment_id: String(data.payment_id || data.id || ""),
      });
      toast.success("QR Code PIX gerado! Mostre ao cliente para pagamento.");
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível gerar o PIX.");
    } finally {
      setPixLoading(false);
    }
  };

  const handleCopyPix = async () => {
    if (!pixData?.qr_code) return;
    try {
      await navigator.clipboard.writeText(pixData.qr_code);
      setCopiedPix(true);
      toast.success("Código Pix copiado!");
      setTimeout(() => setCopiedPix(false), 2000);
    } catch {
      toast.error("Não foi possível copiar o código Pix.");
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
    if (!agendamento || !user.uid || rating < 1 || savingRating || alreadyRated) return;
    setSavingRating(true);
    try {
      const { error } = await supabase.from("diarista_avaliacoes").insert({
        agendamento_id: agendamento.id,
        reviewer_id: user.uid,
        reviewed_id: agendamento.tomadorId,
        reviewer_role: "diarista",
        rating,
        comment: comentario.trim() || null,
      });
      if (error) {
        if (error.code === "23505") {
          setAlreadyRated(true);
          toast.info("Você já avaliou este cliente.");
          return;
        }
        throw error;
      }
      setAlreadyRated(true);
      toast.success("Avaliação do cliente registrada ✓");
    } catch (err: any) {
      toast.error(err?.message || "Erro ao salvar avaliação.");
    } finally {
      setSavingRating(false);
    }
  };

  if (loading) {
    return (
      <div style={{ background: "var(--prestador-bg)", minHeight: "100svh", padding: 24, color: "white" }}>
        <button onClick={() => navigate(-1)} style={{ background: "none", border: "none", cursor: "pointer" }}>
          <ArrowLeft size={22} color="#FFFFFF" />
        </button>
        <p style={{ fontFamily: "DM Sans", marginTop: 24, color: "#FFFFFF" }}>Carregando agendamento...</p>
      </div>
    );
  }

  if (!agendamento) {
    return (
      <div style={{ background: "var(--prestador-bg)", minHeight: "100svh", padding: 24, color: "white" }}>
        <button onClick={() => navigate(-1)} style={{ background: "none", border: "none", cursor: "pointer" }}>
          <ArrowLeft size={22} color="#FFFFFF" />
        </button>
        <p style={{ fontFamily: "DM Sans", marginTop: 24, color: "#FFFFFF" }}>Agendamento não encontrado.</p>
      </div>
    );
  }

  const original = agendamento;
  const isToday = isTodayInSaoPaulo(original.data);
  const split = calcSplit(original.valorTotal);
  const ganhos = grossToNetPrice(original.valorTotal, activeSplit.ubtTotalFeePercent);
  const isPaymentHeld = original.paymentStatus === "paid_held" && !original.repasseLiberado;

  const startMs = original.checkinAt ? new Date(original.checkinAt).getTime() : null;
  const endMs = original.checkoutAt ? new Date(original.checkoutAt).getTime() : Date.now();
  const minutos =
    startMs && Number.isFinite(startMs)
      ? Math.max(0, Math.floor((endMs - startMs) / 60_000))
      : 0;
  const tempoLabel = minutos < 60 ? `${minutos} min` : `${Math.floor(minutos / 60)}h ${minutos % 60}m`;

  return (
    <div style={{ background: "var(--prestador-bg)", minHeight: "100svh", padding: "24px 24px 100px", color: "white" }}>
      <header style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <button onClick={() => navigate("/app/prestador/diaristas/agenda")} style={{ background: "none", border: "none", cursor: "pointer", padding: 0 }} aria-label="Voltar">
          <ArrowLeft size={22} color="#FFFFFF" />
        </button>
        <h1 style={{ fontFamily: "Syne", fontSize: 18, fontWeight: 700, color: "#FFFFFF", margin: 0 }}>Agendamento</h1>
      </header>

      <div style={{ background: "var(--prestador-card)", borderRadius: 16, padding: 20, border: "1px solid var(--prestador-border)", marginTop: 20 }}>
        <p style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 700, color: "#FFFFFF", margin: 0 }}>
          {new Date(`${original.data}T12:00:00`).toLocaleDateString("pt-BR", { day: "numeric", month: "long" })} às {original.hora}
        </p>
        <p style={{ fontFamily: "DM Sans", fontSize: 14, color: "#FFFFFF", marginTop: 6, marginBottom: 0 }}>{original.tomador}</p>
        <div style={{ borderTop: "1px solid var(--prestador-border)", marginTop: 12, paddingTop: 12, display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <MapPin size={16} color="#00FF66" />
            <span style={{ fontFamily: "DM Sans", fontSize: 13, color: "#A1A1AA" }}>{original.endereco}</span>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }} data-testid="diarista-gerenciar-sizing-summary">
            <Ruler size={16} color="#00E676" style={{ marginTop: 2, flexShrink: 0 }} />
            <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
              <span style={{ fontFamily: "DM Sans", fontSize: 13, color: "#FFFFFF", fontWeight: 600 }}>
                {original.faixaImovel
                  ? `${getFaixaTitulo(original.faixaImovel)}${original.areaEstimadaLabel ? ` · ${original.areaEstimadaLabel}` : ""}`
                  : `${original.m2}m²`}
              </span>
              {original.faixaImovel && (
                <span style={{ fontFamily: "DM Sans", fontSize: 12, color: "#A1A1AA" }}>
                  {original.qtdQuartos ?? 0} quarto(s) · {original.qtdBanheiros ?? 1} banheiro(s) · {getTipoLimpezaLabel(original.tipoLimpeza)} ·{" "}
                  {original.forneceProdutos ? "Produtos no imóvel" : "Profissional leva produtos"}
                </span>
              )}
            </div>
          </div>
          {original.materiaisSolicitados.length > 0 && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {original.materiaisSolicitados.map((mId) => {
                const m = MATERIAIS_PADRAO.find((x) => x.id === mId);
                return m ? <span key={mId} style={{ fontSize: 16 }} title={m.nome}>{m.emoji}</span> : null;
              })}
            </div>
          )}
          {original.notes && (
            <p style={{ fontFamily: "DM Sans", fontSize: 13, color: "#A1A1AA", fontStyle: "italic", margin: 0 }}>"{original.notes}"</p>
          )}
        </div>
        <div style={{ borderTop: "1px solid var(--prestador-border)", marginTop: 12, paddingTop: 12, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ fontFamily: "DM Sans", fontSize: 12, color: "#A1A1AA" }}>Total</span>
          <span style={{ fontFamily: "Syne", fontSize: 20, fontWeight: 700, color: "#00FF66" }}>
            R$ {original.valorTotal.toFixed(2).replace(".", ",")}
          </span>
        </div>
      </div>

      {/* Pendente de confirmação */}
      {status === "pending_confirm" && (
        <div style={{ marginTop: 20, display: "flex", flexDirection: "column", gap: 10 }}>
          <PrimaryButtonLight onClick={handleConfirm} loading={updating}>
            Confirmar agendamento
          </PrimaryButtonLight>
          <button
            type="button"
            onClick={() => setShowCancelModal(true)}
            style={{ width: "100%", background: "rgba(232,64,64,0.1)", color: "#E84040", border: "1px solid rgba(232,64,64,0.2)", borderRadius: 999, padding: "14px", fontFamily: "DM Sans", fontSize: 14, fontWeight: 600, cursor: "pointer" }}
          >
            Recusar
          </button>
        </div>
      )}

      {/* Confirmado: check-in em America/Sao_Paulo com PIN de 4 dígitos do cliente */}
      {status === "confirmed" && (
        <div className="mt-5 space-y-3" data-testid="diarista-checkin-pin-box">
          {isPaymentHeld && (
            <div
              data-testid="diarista-provider-escrow-held-banner"
              className="rounded-xl bg-amber-500/10 border border-amber-400/35 px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold text-amber-200"
            >
              <Lock size={14} className="text-amber-300 shrink-0" />
              Pagamento do cliente retido em escrow · Valide o PIN no check-in para liberar seu repasse ({formatBRL(ganhos)} líquido).
            </div>
          )}
          <div style={{ background: "rgba(245,166,35,0.10)", border: "1px solid rgba(245,166,35,0.25)", borderRadius: 12, padding: 14, display: "flex", gap: 10 }}>
            <AlertTriangle size={18} color="#F5A623" style={{ flexShrink: 0 }} />
            <p style={{ fontFamily: "DM Sans", fontSize: 13, color: "#A1A1AA", margin: 0 }}>
              Serviço agendado para {new Date(`${original.data}T12:00:00`).toLocaleDateString("pt-BR")} às {original.hora}. Ao chegar ao imóvel, solicite o <strong>PIN de 4 dígitos</strong> exibido no app do cliente.
            </p>
          </div>

          <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="diarista-checkin-pin-input"
                className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-amber-300"
              >
                <KeyRound size={15} />
                <span>PIN de Check-in (4 dígitos)</span>
              </label>
              {pinAttempts > 0 && (
                <span className="text-[11px] font-mono text-zinc-400">
                  Tentativas: {pinAttempts}
                </span>
              )}
            </div>

            <input
              id="diarista-checkin-pin-input"
              data-testid="diarista-checkin-pin-input"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={4}
              disabled={!isToday || updating}
              value={checkinPinInput}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, "").slice(0, 4);
                setCheckinPinInput(digits);
                if (pinError) setPinError(null);
              }}
              placeholder="0000"
              className="w-full h-14 rounded-xl bg-[#09090B] border border-zinc-700 focus:border-[#00E676] focus:ring-2 focus:ring-[#00E676]/25 text-center font-mono text-2xl font-black tracking-[0.5em] text-white placeholder:text-zinc-600 outline-none disabled:opacity-45"
            />

            {pinError && (
              <p
                data-testid="diarista-checkin-pin-error"
                className="text-xs text-red-400 font-semibold text-center m-0"
              >
                {pinError}
              </p>
            )}

            <button
              type="button"
              data-testid="diarista-checkin-submit-btn"
              disabled={!isToday || updating || checkinPinInput.replace(/\D/g, "").length !== 4}
              onClick={handleCheckin}
              className="w-full py-3.5 rounded-full bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 font-display text-sm font-extrabold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              {!isToday
                ? "Disponível no dia marcado"
                : updating
                  ? "Validando PIN..."
                  : "Validar PIN e Iniciar serviço"}
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowCancelModal(true)}
            style={{ width: "100%", background: "transparent", color: "#E84040", border: "1px solid rgba(232,64,64,0.3)", borderRadius: 999, padding: "12px", fontFamily: "DM Sans", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
          >
            Cancelar agendamento
          </button>
        </div>
      )}

      {showCancelModal && (status === "pending_confirm" || status === "confirmed") && (
        <div style={{ background: "var(--prestador-card)", borderRadius: 12, padding: 16, marginTop: 12, border: "1px solid var(--prestador-border)" }}>
          <p style={{ fontFamily: "DM Sans", fontSize: 13, fontWeight: 600, color: "#FFFFFF", margin: 0 }}>
            {status === "pending_confirm" ? "Motivo da recusa:" : "Motivo do cancelamento:"}
          </p>
          <textarea
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Indisponível neste horário..."
            style={{ width: "100%", marginTop: 8, height: 70, border: "1px solid var(--prestador-border)", borderRadius: 8, padding: 10, fontFamily: "DM Sans", fontSize: 13, color: "#FFFFFF", background: "var(--prestador-bg)", outline: "none", resize: "none" }}
          />
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <button
              type="button"
              onClick={() => setShowCancelModal(false)}
              style={{ flex: 1, padding: 10, border: "1px solid var(--prestador-border)", background: "rgba(255,255,255,0.05)", borderRadius: 999, fontFamily: "DM Sans", fontSize: 13, color: "#A1A1AA", cursor: "pointer" }}
            >
              Voltar
            </button>
            <button
              type="button"
              disabled={!motivo.trim() || updating}
              onClick={handleCancel}
              style={{ flex: 1, padding: 10, border: "none", background: motivo.trim() ? "#E84040" : "rgba(255,255,255,0.10)", color: "white", borderRadius: 999, fontFamily: "DM Sans", fontSize: 13, cursor: motivo.trim() ? "pointer" : "not-allowed" }}
            >
              Confirmar
            </button>
          </div>
        </div>
      )}

      {/* Em andamento: cronômetro real persistido em checkin_at */}
      {status === "in_progress" && (
        <div style={{ marginTop: 20 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ width: 10, height: 10, borderRadius: 999, background: "#00FF66", animation: "ubt-pulse-dot 1.4s ease-in-out infinite" }} />
            <span style={{ fontFamily: "DM Sans", fontSize: 13, fontWeight: 600, color: "#00FF66" }}>Em andamento</span>
          </div>
          {original.repasseLiberado && (
            <div
              data-testid="diarista-provider-escrow-released-banner"
              className="mt-2.5 rounded-xl bg-[#00E676]/10 border border-[#00E676]/35 px-3.5 py-2 flex items-center gap-2 text-xs font-bold text-[#00E676]"
            >
              <CheckCircle size={14} className="shrink-0" />
              Repasse de {formatBRL(ganhos)} liberado no check-in via PIN · Check-out sem PIN.
            </div>
          )}
          <p style={{ fontFamily: "DM Sans", fontSize: 14, color: "#FFFFFF", marginTop: 8 }}>
            Em andamento há <strong>{tempoLabel}</strong>
            {original.checkinAt
              ? ` (início às ${new Date(original.checkinAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })})`
              : ""}
          </p>
          <PrimaryButtonLight className="mt-4" onClick={handleCheckout} loading={updating}>
            Concluir serviço
          </PrimaryButtonLight>
        </div>
      )}

      {/* Concluído mas NÃO PAGO: Aguardando pagamento do cliente + Cobrar PIX Presencial (NUNCA mostrar "Você recebeu"!) */}
      {status === "completed" && (
        <div style={{ marginTop: 20 }}>
          <div style={{ background: "rgba(245,166,35,0.10)", border: "1px solid rgba(245,166,35,0.30)", borderRadius: 16, padding: 18, textAlign: "center" }}>
            <Clock size={36} color="#F5A623" style={{ margin: "0 auto" }} />
            <h2 style={{ fontFamily: "Syne", fontSize: 18, fontWeight: 700, color: "#FFFFFF", margin: "10px 0 4px" }}>
              Aguardando pagamento do cliente
            </h2>
            <p style={{ fontFamily: "DM Sans", fontSize: 13, color: "#A1A1AA", margin: 0 }}>
              O cliente pode pagar via PIX ou Cartão no app, ou você pode gerar o QR Code PIX presencial abaixo.
            </p>
            {original.checkinAt && original.checkoutAt && (
              <p style={{ fontFamily: "DM Sans", fontSize: 12, color: "rgba(255,255,255,0.6)", marginTop: 8, marginBottom: 0 }}>
                Duração registrada: {tempoLabel}
              </p>
            )}
          </div>

          <div style={{ background: "var(--prestador-card)", border: "1px solid var(--prestador-border)", borderRadius: 16, padding: 16, marginTop: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
              <QrCode size={18} color="#00FF66" />
              <span style={{ fontFamily: "Syne", fontSize: 15, fontWeight: 700, color: "#FFFFFF" }}>
                Cobrar PIX Presencial
              </span>
            </div>

            {pixData?.qr_code_base64 && (
              <div style={{ background: "white", padding: 12, borderRadius: 12, width: 196, margin: "0 auto 12px" }}>
                <img
                  src={`data:image/png;base64,${pixData.qr_code_base64}`}
                  alt="QR Code PIX Presencial"
                  style={{ width: "100%", height: "auto", display: "block" }}
                />
              </div>
            )}

            {pixData?.qr_code ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, background: "var(--prestador-bg)", border: "1px solid var(--prestador-border)", borderRadius: 10, padding: "10px 12px" }}>
                  <span style={{ flex: 1, fontFamily: "DM Sans", fontSize: 12, color: "#A1A1AA", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {pixData.qr_code}
                  </span>
                  <button type="button" onClick={handleCopyPix} style={{ background: "none", border: "none", cursor: "pointer", padding: 4 }} aria-label="Copiar Pix">
                    {copiedPix ? <Check size={16} color="#00FF66" /> : <Copy size={16} color="#FFFFFF" />}
                  </button>
                </div>
                <p style={{ fontFamily: "DM Sans", fontSize: 11, color: "#00FF66", textAlign: "center", margin: 0 }}>
                  Verificando pagamento automaticamente a cada 4 segundos...
                </p>
              </div>
            ) : (
              <button
                type="button"
                disabled={pixLoading}
                onClick={handleChargePixPresencial}
                style={{
                  width: "100%",
                  background: "#00FF66",
                  color: "#09090B",
                  border: "none",
                  borderRadius: 999,
                  padding: "13px",
                  fontFamily: "Syne",
                  fontSize: 14,
                  fontWeight: 700,
                  cursor: pixLoading ? "not-allowed" : "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                }}
              >
                {pixLoading ? (
                  <>
                    <Loader2 size={16} className="animate-spin" /> Gerando PIX...
                  </>
                ) : (
                  <>
                    <QrCode size={16} /> Cobrar PIX Presencial (R$ {original.valorTotal.toFixed(2).replace(".", ",")})
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}

      {/* SOMENTE QUANDO PAGO (status === 'paid'): exibe recebimento e split real */}
      {status === "paid" && (
        <div style={{ marginTop: 20, textAlign: "center" }}>
          <CheckCircle size={48} color="#00FF66" style={{ margin: "0 auto" }} />
          <h2 style={{ fontFamily: "Syne", fontSize: 22, fontWeight: 700, color: "#FFFFFF", marginTop: 12 }}>
            Pagamento confirmado!
          </h2>
          <div style={{ background: "var(--prestador-card)", border: "1px solid var(--prestador-border)", borderRadius: 14, padding: 20, marginTop: 16 }}>
            <p style={{ fontFamily: "DM Sans", fontSize: 12, color: "#A1A1AA", margin: 0 }}>Você recebeu</p>
            <p style={{ fontFamily: "Syne", fontSize: 28, fontWeight: 700, color: "#00FF66", margin: 0 }}>
              R$ {ganhos.toFixed(2).replace(".", ",")}
            </p>
            <div style={{ borderTop: "1px solid var(--prestador-border)", marginTop: 14, paddingTop: 14 }}>
              <p style={{ fontFamily: "DM Sans", fontSize: 11, fontWeight: 600, color: "#A1A1AA", textTransform: "uppercase", textAlign: "left" }}>
                Divisão do valor ({formatSplitPercentPtBr(activeSplit.providerNetPercent)} profissional · {formatSplitPercentPtBr(activeSplit.ubtTotalFeePercent)} UBT)
              </p>
              {SPLIT_META.map((m) => (
                <div key={m.key} style={{ display: "flex", justifyContent: "space-between", marginTop: 6 }}>
                  <span style={{ fontFamily: "DM Sans", fontSize: 12, color: "#A1A1AA" }}>{m.label}</span>
                  <span style={{ fontFamily: "DM Sans", fontSize: 12, fontWeight: 600, color: "#FFFFFF" }}>{formatBRL(split[m.key])}</span>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => navigate(`/app/gerenciar/transacao/${original.id}`)}
              style={{
                marginTop: 14,
                width: "100%",
                padding: 11,
                borderRadius: 10,
                background: "rgba(0,255,102,0.12)",
                border: "1px solid rgba(0,255,102,0.3)",
                color: "#00FF66",
                fontFamily: "Syne",
                fontSize: 13,
                fontWeight: 700,
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
              }}
            >
              <Receipt size={15} /> Ver Comprovante / PDF
            </button>
          </div>

          <div style={{ background: "var(--prestador-card)", border: "1px solid var(--prestador-border)", borderRadius: 14, padding: 20, marginTop: 16 }}>
            {alreadyRated ? (
              <p style={{ fontFamily: "DM Sans", fontSize: 13, fontWeight: 600, color: "#00FF66", margin: 0 }}>
                ✓ Avaliação do cliente registrada!
              </p>
            ) : (
              <>
                <p style={{ fontFamily: "DM Sans", fontSize: 13, fontWeight: 600, color: "#FFFFFF", margin: 0 }}>
                  Avalie o cliente
                </p>
                <div style={{ display: "flex", justifyContent: "center", gap: 6, marginTop: 10 }}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} type="button" onClick={() => setRating(n)} aria-label={`Nota ${n}`} style={{ background: "none", border: "none", cursor: "pointer" }}>
                      <Star size={28} fill={n <= rating ? "#F5A623" : "transparent"} color="#F5A623" />
                    </button>
                  ))}
                </div>
                <textarea
                  value={comentario}
                  onChange={(e) => setComentario(e.target.value)}
                  placeholder="Comentário (opcional)"
                  style={{ width: "100%", marginTop: 10, height: 70, border: "1px solid var(--prestador-border)", background: "var(--prestador-bg)", borderRadius: 8, padding: 10, fontFamily: "DM Sans", fontSize: 13, color: "#FFFFFF", outline: "none", resize: "none" }}
                />
                <button
                  type="button"
                  disabled={rating < 1 || savingRating}
                  onClick={handleSaveRating}
                  style={{
                    marginTop: 10,
                    width: "100%",
                    padding: 12,
                    borderRadius: 999,
                    border: "none",
                    background: rating < 1 || savingRating ? "rgba(255,255,255,0.1)" : "#00FF66",
                    color: rating < 1 || savingRating ? "#A1A1AA" : "#09090B",
                    fontFamily: "Syne",
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: rating < 1 || savingRating ? "not-allowed" : "pointer",
                  }}
                >
                  {savingRating ? "Enviando..." : "Salvar avaliação"}
                </button>
              </>
            )}
          </div>

          <PrimaryButtonLight className="mt-4" onClick={() => navigate("/app/prestador/diaristas/agenda")}>
            Voltar para agenda
          </PrimaryButtonLight>
        </div>
      )}

      {/* Chat Rápido Real (diarista_mensagens) */}
      {chatEnabled && (
        <div style={{ background: "var(--prestador-card)", border: "1px solid var(--prestador-border)", borderRadius: 14, padding: 14, marginTop: 18 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
            <MessageSquare size={15} color="#00FF66" />
            <span style={{ fontFamily: "Syne", fontSize: 13, fontWeight: 700, color: "#FFFFFF" }}>
              Chat com {original.tomador}
            </span>
          </div>

          {messages.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 160, overflowY: "auto", marginBottom: 10 }}>
              {messages.map((m) => {
                const mine = m.sender_role === "diarista";
                return (
                  <div
                    key={m.id}
                    style={{
                      alignSelf: mine ? "flex-end" : "flex-start",
                      background: mine ? "rgba(0,255,102,0.15)" : "rgba(255,255,255,0.06)",
                      border: `1px solid ${mine ? "rgba(0,255,102,0.30)" : "var(--prestador-border)"}`,
                      borderRadius: 10,
                      padding: "6px 10px",
                      maxWidth: "85%",
                    }}
                  >
                    <p style={{ fontFamily: "DM Sans", fontSize: 12, color: "#FFFFFF", margin: 0 }}>{m.message_text}</p>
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
                  background: "var(--prestador-bg)",
                  border: "1px solid var(--prestador-border)",
                  borderRadius: 999,
                  padding: "5px 10px",
                  color: "#A1A1AA",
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
              placeholder="Mensagem rápida para o cliente..."
              style={{ flex: 1, background: "var(--prestador-bg)", border: "1px solid var(--prestador-border)", borderRadius: 10, padding: "9px 12px", color: "#FFFFFF", fontFamily: "DM Sans", fontSize: 13, outline: "none" }}
            />
            <button
              type="button"
              disabled={sending || !chatInput.trim()}
              onClick={() => handleSendChat(chatInput)}
              aria-label="Enviar mensagem"
              style={{ background: "#00FF66", color: "#09090B", border: "none", borderRadius: 10, padding: "0 14px", cursor: "pointer", opacity: sending || !chatInput.trim() ? 0.5 : 1 }}
            >
              <Send size={15} />
            </button>
          </div>
        </div>
      )}

      {status === "refunded" && (
        <div className="mt-5 rounded-2xl bg-sky-500/10 border border-sky-400/35 p-4 flex items-start gap-3">
          <RotateCcw size={18} className="text-sky-300 shrink-0 mt-0.5" />
          <div>
            <p className="font-display text-sm font-bold text-white m-0">Pagamento estornado</p>
            <p className="text-xs text-zinc-300 mt-1 mb-0">
              Este agendamento foi estornado administrativamente pela UBT.
            </p>
          </div>
        </div>
      )}

      {status.startsWith("cancelled") && (
        <div style={{ marginTop: 20, background: "rgba(232,64,64,0.08)", border: "1px solid rgba(232,64,64,0.25)", borderRadius: 12, padding: 14 }}>
          <p style={{ fontFamily: "DM Sans", fontSize: 13, color: "#E84040", margin: 0, fontWeight: 600 }}>
            Agendamento cancelado{original.cancelReason ? `: ${original.cancelReason}` : "."}
          </p>
        </div>
      )}

      <style>{`@keyframes ubt-pulse-dot { 0%,100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.5; transform: scale(0.85); } }`}</style>
    </div>
  );
};

export default DiaristaGerenciarPage;
