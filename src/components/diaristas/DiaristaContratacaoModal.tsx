import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  Check,
  Clock,
  Crosshair,
  Home,
  Loader2,
  Lock,
  MapPin,
  Minus,
  Plus,
  ShieldCheck,
  Sparkles,
  Star,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { reverseGeocode } from "@/lib/geoService";
import { isHomologacaoEnv } from "@/lib/hmlOnlyGate";
import {
  DIARISTA_FAIXAS_IMOVEL,
  DIARISTA_HONESTY_ALERT_TEXT,
  DIARISTA_HONESTY_CHECKBOX_LABEL,
  calculateDiaristaEstimate,
  formatBrlDiarista,
  resolveDiaristaPricingFromProfile,
  type DiaristaFaixaImovel,
  type DiaristaTipoLimpeza,
} from "@/lib/diaristasSizing";
import DiaristaTrustBadges from "@/components/diaristas/DiaristaTrustBadges";
import CheckoutUniversal from "@/components/Payment/CheckoutUniversal";
import { GpsAddressNumberModal } from "@/components/shared/GpsAddressNumberModal";
import DiaristaStepModalShell from "./DiaristaStepModalShell";
import type { DiaristaPostPaymentInfo } from "./DiaristaPostPaymentModal";

export interface DiaristaModalListing {
  uid: string;
  nome: string;
  telefone?: string | null;
  rating: number;
  totalServicos: number;
  bairro: string;
  bairrosAtendimento: string[];
  disponibilidade: Record<string, boolean>;
  horariosPorDia?: Record<string, string[]>;
  isOnline: boolean;
  anosExperiencia?: number | null;
  levaKitProprio: boolean;
  atendePets: boolean;
  antecedentesVerificado: boolean;
  certificadoPhotoUrl?: string | null;
  meiCnpj?: string | null;
  referenciasTexto?: string | null;
  valorKitnet: number;
  valorAte1Quarto?: number;
  valorAte2Quartos?: number;
  valor3Quartos: number;
  valorQuartoExtra?: number;
  adicionalLimpezaPesadaPct?: number;
  taxaLevarProdutos?: number;
  valorMinimo: number;
  valorPorM2: number;
}

export interface DiaristaContratacaoModalProps {
  diarista: DiaristaModalListing | null;
  onClose: () => void;
  onPaymentComplete: (info: DiaristaPostPaymentInfo) => void;
}

const DEFAULT_HORARIOS = ["08:00", "09:00", "10:00", "13:00", "14:00"];
const DIA_KEYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sab"] as const;
const DIA_LABELS: Record<string, string> = {
  seg: "Seg",
  ter: "Ter",
  qua: "Qua",
  qui: "Qui",
  sex: "Sex",
  sab: "Sáb",
  dom: "Dom",
};

function getTodayIsoSp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatDatePtBr(isoDate: string): string {
  if (!isoDate) return "";
  const [y, m, d] = isoDate.split("-");
  if (!y || !m || !d) return isoDate;
  return `${d}/${m}/${y}`;
}

export const DiaristaContratacaoModal: React.FC<DiaristaContratacaoModalProps> = ({
  diarista,
  onClose,
  onPaymentComplete,
}) => {
  const [step, setStep] = useState<1 | 2 | 3 | 4 | "checkout">(1);
  const [reviews, setReviews] = useState<
    Array<{ id: string; rating: number; comment: string | null; created_at: string }>
  >([]);

  // Etapa 2: Imóvel & Serviço
  const [faixaImovel, setFaixaImovel] = useState<DiaristaFaixaImovel>("ate_2_quartos");
  const [qtdQuartosExtras, setQtdQuartosExtras] = useState<number>(4);
  const [qtdBanheiros, setQtdBanheiros] = useState<number>(1);
  const [tipoLimpeza, setTipoLimpeza] = useState<DiaristaTipoLimpeza>("padrao");
  const [forneceProdutos, setForneceProdutos] = useState<boolean>(true);

  // Etapa 3: Data, Hora & Endereço
  const [selectedDate, setSelectedDate] = useState<string>(getTodayIsoSp());
  const [selectedHora, setSelectedHora] = useState<string>("08:00");
  const [endereco, setEndereco] = useState<string>("");
  const [bairroInput, setBairroInput] = useState<string>("");
  const [complemento, setComplemento] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsModalOpen, setGpsModalOpen] = useState(false);
  const [gpsPendingBase, setGpsPendingBase] = useState<string>("");

  // Etapa 4: Honestidade & Checkout
  const [honestidadeAceita, setHonestidadeAceita] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Agendamento criado aguardando pagamento
  const [createdBooking, setCreatedBooking] = useState<{
    id: string;
    checkinPin: string | null;
    valorTotal: number;
  } | null>(null);
  const [simulatingPix, setSimulatingPix] = useState(false);

  const isHml = useMemo(() => isHomologacaoEnv(), []);

  // Reset quando troca de diarista
  useEffect(() => {
    if (!diarista) return;
    setStep(1);
    setFaixaImovel("ate_2_quartos");
    setQtdQuartosExtras(4);
    setQtdBanheiros(1);
    setTipoLimpeza("padrao");
    setForneceProdutos(true);
    setSelectedDate(getTodayIsoSp());
    setSelectedHora("08:00");
    setEndereco("");
    setBairroInput(diarista.bairrosAtendimento[0] || diarista.bairro || "");
    setComplemento("");
    setNotes("");
    setHonestidadeAceita(false);
    setErrorMsg(null);
    setCreatedBooking(null);

    let active = true;
    const loadReviews = async () => {
      try {
        const { data } = await supabase
          .from("diarista_avaliacoes")
          .select("id, rating, comment, created_at")
          .eq("reviewed_id", diarista.uid)
          .order("created_at", { ascending: false })
          .limit(3);
        if (active && Array.isArray(data)) {
          setReviews(data as any[]);
        }
      } catch {
        // non-blocking
      }
    };
    void loadReviews();
    return () => {
      active = false;
    };
  }, [diarista]);

  const pricing = useMemo(() => {
    if (!diarista) return resolveDiaristaPricingFromProfile(null);
    return resolveDiaristaPricingFromProfile({
      valor_kitnet: diarista.valorKitnet,
      valor_ate_1_quarto: diarista.valorAte1Quarto,
      valor_ate_2_quartos: diarista.valorAte2Quartos,
      valor_ate_3_quartos: diarista.valor3Quartos,
      valor_quarto_extra: diarista.valorQuartoExtra,
      adicional_limpeza_pesada_pct: diarista.adicionalLimpezaPesadaPct,
      taxa_levar_produtos: diarista.taxaLevarProdutos,
      valor_minimo: diarista.valorMinimo,
      valor_por_m2: diarista.valorPorM2,
    });
  }, [diarista]);

  const estimate = useMemo(() => {
    return calculateDiaristaEstimate({
      faixaImovel,
      qtdQuartos: faixaImovel === "mais_de_3_quartos" ? qtdQuartosExtras : undefined,
      qtdBanheiros,
      tipoLimpeza,
      forneceProdutos,
      pricing,
    });
  }, [faixaImovel, qtdQuartosExtras, qtdBanheiros, tipoLimpeza, forneceProdutos, pricing]);

  const availableHours = useMemo(() => {
    if (!diarista?.horariosPorDia || !selectedDate) return DEFAULT_HORARIOS;
    const d = new Date(`${selectedDate}T12:00:00`);
    const dayKey = DIA_KEYS[d.getDay()] || "seg";
    const list = diarista.horariosPorDia[dayKey];
    return Array.isArray(list) && list.length > 0 ? list : DEFAULT_HORARIOS;
  }, [diarista?.horariosPorDia, selectedDate]);

  if (!diarista) return null;

  const canAdvanceStep3 = Boolean(
    selectedDate && selectedHora && endereco.trim().length >= 3,
  );
  const canProceedToPayment = Boolean(canAdvanceStep3 && honestidadeAceita);

  const handleUseGps = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      toast.error("GPS indisponível neste dispositivo. Digite o endereço manualmente.");
      return;
    }
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const geo = await reverseGeocode(pos.coords.latitude, pos.coords.longitude);
          const rawAddr = String(
            typeof geo === "string"
              ? geo
              : (geo as any)?.formatted || (geo as any)?.street || "",
          ).trim();
          if (rawAddr) {
            setGpsPendingBase(rawAddr);
            setGpsModalOpen(true);
          } else {
            toast.info("Localização obtida! Complete rua e número abaixo.");
          }
        } catch {
          toast.error("Não foi possível obter a rua via GPS. Digite manualmente.");
        } finally {
          setGpsLoading(false);
        }
      },
      () => {
        setGpsLoading(false);
        toast.error("Permissão de localização negada. Digite o endereço manualmente.");
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const handleCreateAndGoToCheckout = async () => {
    if (!canProceedToPayment || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const localJson = {
        endereco: endereco.trim(),
        bairro: bairroInput.trim() || diarista.bairro || "Ubatuba",
        complemento: complemento.trim() || null,
      };
      const { data: created, error: rpcErr } = await supabase.rpc(
        "create_diarista_agendamento",
        {
          p_diarista_id: diarista.uid,
          p_data: selectedDate,
          p_hora: selectedHora,
          p_local: localJson,
          p_valor_base: estimate.valorBaseSemProdutos,
          p_valor_materiais: 0,
          p_materiais_solicitados: [],
          p_notes: notes.trim() || null,
          p_faixa_imovel: estimate.faixaImovel,
          p_qtd_quartos: estimate.qtdQuartos,
          p_qtd_banheiros: estimate.qtdBanheiros,
          p_area_estimada_label: estimate.areaEstimadaLabel,
          p_tipo_limpeza: estimate.tipoLimpeza,
          p_fornece_produtos: estimate.forneceProdutos,
          p_taxa_produtos: estimate.taxaProdutos,
          p_declaracao_honestidade_aceita: true,
        },
      );

      if (rpcErr) {
        throw new Error(rpcErr.message || "Erro ao criar agendamento.");
      }

      const row = (created && typeof created === "object" ? created : {}) as Record<string, any>;
      const agId = String(row.id || "");
      if (!agId) {
        throw new Error("Agendamento criado sem identificador retornado.");
      }

      setCreatedBooking({
        id: agId,
        checkinPin: row.checkin_pin ? String(row.checkin_pin) : null,
        valorTotal: Number(row.valor_total ?? estimate.subtotal),
      });
      setStep("checkout");
    } catch (err: any) {
      const msg = String(err?.message || "Não foi possível criar o agendamento.");
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const finishWithPostPayment = (pinOverride?: string | null) => {
    if (!createdBooking) return;
    onPaymentComplete({
      agendamentoId: createdBooking.id,
      diaristaNome: diarista.nome,
      diaristaTelefone: diarista.telefone,
      dataLabel: formatDatePtBr(selectedDate),
      horaLabel: selectedHora,
      endereco: [endereco.trim(), complemento.trim(), bairroInput.trim()]
        .filter(Boolean)
        .join(" · "),
      faixaTitulo: `${estimate.faixaTitulo} · ${
        tipoLimpeza === "pesada" ? "Limpeza Pesada" : "Limpeza Padrão"
      }`,
      valorTotal: createdBooking.valorTotal,
      checkinPin: pinOverride || createdBooking.checkinPin,
    });
  };

  const handleSimulateHmlPix = async () => {
    if (!createdBooking || !isHml || simulatingPix) return;
    setSimulatingPix(true);
    try {
      const { data, error } = await supabase.functions.invoke("payment-gateway", {
        body: {
          action: "simulate_hml_diarista_pix_approval",
          agendamento_id: createdBooking.id,
        },
      });
      if (error || !data?.ok) {
        throw new Error(data?.message || error?.message || "Falha ao simular PIX HML.");
      }
      toast.success("Pagamento PIX (HML) aprovado em Escrow!");
      finishWithPostPayment(data?.checkin_pin || createdBooking.checkinPin);
    } catch (err: any) {
      toast.error(err?.message || "Erro na simulação PIX HML.");
    } finally {
      setSimulatingPix(false);
    }
  };

  const stepTitle =
    step === 1
      ? "Conhecendo a Diarista"
      : step === 2
        ? "Seu Imóvel & Serviço"
        : step === 3
          ? "Data, Horário & Endereço"
          : step === 4
            ? "Resumo, Honestidade & Pagamento"
            : "Pagamento Protegido (Escrow)";

  const renderFooter = () => {
    if (step === 1) {
      return (
        <button
          type="button"
          data-testid="diarista-modal-step1-next"
          onClick={() => setStep(2)}
          className="w-full py-3.5 rounded-2xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] text-sm font-black border-0 cursor-pointer"
        >
          Continuar: Configurar Imóvel →
        </button>
      );
    }
    if (step === 2) {
      return (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-zinc-400">Estimativa atual</span>
            <span
              data-testid="diarista-modal-live-total"
              className="text-base font-black text-[#00E676]"
            >
              {formatBrlDiarista(estimate.subtotal)}
            </span>
          </div>
          <button
            type="button"
            data-testid="diarista-modal-step2-next"
            onClick={() => setStep(3)}
            className="w-full py-3.5 rounded-2xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] text-sm font-black border-0 cursor-pointer"
          >
            Continuar: Data e Endereço →
          </button>
        </div>
      );
    }
    if (step === 3) {
      return (
        <div className="space-y-2">
          {!canAdvanceStep3 && (
            <p className="text-[11px] text-amber-300 m-0 text-center">
              Informe data, horário e endereço (mínimo 3 caracteres) para continuar.
            </p>
          )}
          <button
            type="button"
            disabled={!canAdvanceStep3}
            data-testid="diarista-modal-step3-next"
            onClick={() => setStep(4)}
            className="w-full py-3.5 rounded-2xl bg-[#00E676] hover:bg-[#00d36b] disabled:opacity-45 text-[#09090B] text-sm font-black border-0 cursor-pointer"
          >
            Revisar e Pagar ({formatBrlDiarista(estimate.subtotal)}) →
          </button>
        </div>
      );
    }
    if (step === 4) {
      return (
        <div className="space-y-2">
          {!honestidadeAceita && (
            <p className="text-[11px] text-amber-300 m-0 text-center">
              Marque o Compromisso de Honestidade acima para liberar o pagamento.
            </p>
          )}
          <button
            type="button"
            disabled={!canProceedToPayment || submitting}
            data-testid="diarista-modal-go-payment"
            onClick={() => void handleCreateAndGoToCheckout()}
            className="w-full py-3.5 rounded-2xl bg-[#00E676] hover:bg-[#00d36b] disabled:opacity-45 text-[#09090B] text-sm font-black border-0 cursor-pointer flex items-center justify-center gap-2"
          >
            {submitting && <Loader2 size={16} className="animate-spin" />}
            Ir para Pagamento ({formatBrlDiarista(estimate.subtotal)})
          </button>
        </div>
      );
    }
    return null;
  };

  return (
    <>
      <DiaristaStepModalShell
        testId="diarista-contratacao-modal"
        title={stepTitle}
        subtitle={`${diarista.nome} · ${diarista.bairro || "Ubatuba"}`}
        categoryBadge="Diaristas"
        step={typeof step === "number" ? step : undefined}
        totalSteps={typeof step === "number" ? 4 : undefined}
        onBack={
          typeof step === "number" && step > 1
            ? () => setStep((step - 1) as 1 | 2 | 3)
            : undefined
        }
        onClose={onClose}
        footer={renderFooter()}
      >
        {/* ETAPA 1 — CONHECENDO A DIARISTA */}
        {step === 1 && (
          <div className="space-y-4" data-testid="diarista-modal-step-1">
            <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h4 className="text-base font-black text-white m-0">{diarista.nome}</h4>
                  <div className="mt-1 flex items-center gap-2 text-xs text-zinc-400">
                    <span className="inline-flex items-center gap-1 text-amber-300 font-bold">
                      <Star size={13} className="fill-amber-300" />
                      {diarista.rating > 0 ? diarista.rating.toFixed(1) : "Nova"}
                    </span>
                    <span>•</span>
                    <span>{diarista.totalServicos} diárias</span>
                    {diarista.isOnline && (
                      <>
                        <span>•</span>
                        <span className="text-[#00E676] font-bold">Online agora</span>
                      </>
                    )}
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-xl bg-[#00E676]/15 border border-[#00E676]/35 text-[11px] font-extrabold text-[#00E676]">
                  KYC Aprovado
                </span>
              </div>

              <DiaristaTrustBadges
                info={{
                  anosExperiencia: diarista.anosExperiencia ?? null,
                  levaKitProprio: diarista.levaKitProprio,
                  atendePets: diarista.atendePets,
                  antecedentesVerificado: diarista.antecedentesVerificado,
                  certificadoPhotoUrl: diarista.certificadoPhotoUrl ?? null,
                  meiCnpj: diarista.meiCnpj ?? null,
                  bairrosAtendimento: diarista.bairrosAtendimento,
                }}
              />

              {diarista.referenciasTexto && (
                <p className="text-xs text-zinc-300 leading-relaxed m-0 pt-1 border-t border-zinc-800/80">
                  {diarista.referenciasTexto}
                </p>
              )}
            </div>

            {/* Bairros & Disponibilidade */}
            <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-4 space-y-3">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                  Bairros atendidos
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(diarista.bairrosAtendimento.length > 0
                    ? diarista.bairrosAtendimento
                    : [diarista.bairro || "Ubatuba"]
                  ).map((b) => (
                    <span
                      key={b}
                      className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-[11px] font-semibold text-zinc-200"
                    >
                      {b}
                    </span>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                  Dias disponíveis
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(DIA_LABELS).map(([k, lbl]) => {
                    const active = diarista.disponibilidade?.[k] !== false;
                    return (
                      <span
                        key={k}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                          active
                            ? "bg-[#00E676]/15 border-[#00E676]/40 text-[#00E676]"
                            : "bg-zinc-900/50 border-zinc-800 text-zinc-500 line-through"
                        }`}
                      >
                        {lbl}
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Tabela Transparente das 5 Faixas */}
            <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-4 space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                Tabela de valores de referência
              </div>
              <div className="divide-y divide-zinc-800/80 text-xs">
                <div className="py-1.5 flex justify-between">
                  <span className="text-zinc-300">Kitnet / Studio</span>
                  <strong className="text-white">{formatBrlDiarista(pricing.valorKitnet)}</strong>
                </div>
                <div className="py-1.5 flex justify-between">
                  <span className="text-zinc-300">Até 1 quarto</span>
                  <strong className="text-white">{formatBrlDiarista(pricing.valorAte1Quarto)}</strong>
                </div>
                <div className="py-1.5 flex justify-between">
                  <span className="text-zinc-300">Até 2 quartos</span>
                  <strong className="text-white">{formatBrlDiarista(pricing.valorAte2Quartos)}</strong>
                </div>
                <div className="py-1.5 flex justify-between">
                  <span className="text-zinc-300">Até 3 quartos</span>
                  <strong className="text-white">{formatBrlDiarista(pricing.valorAte3Quartos)}</strong>
                </div>
                <div className="py-1.5 flex justify-between">
                  <span className="text-zinc-300">Limpeza pesada</span>
                  <strong className="text-amber-300">+{pricing.adicionalLimpezaPesadaPct}%</strong>
                </div>
                <div className="py-1.5 flex justify-between">
                  <span className="text-zinc-300">Levar produtos próprios</span>
                  <strong className="text-white">+{formatBrlDiarista(pricing.taxaLevarProdutos)}</strong>
                </div>
              </div>
            </div>

            {reviews.length > 0 && (
              <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-4 space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                  Avaliações recentes
                </div>
                {reviews.map((rv) => (
                  <div key={rv.id} className="text-xs text-zinc-300 border-t border-zinc-800/70 pt-2 first:border-t-0 first:pt-0">
                    <div className="text-amber-300 font-bold">{"★".repeat(Math.max(1, Math.min(5, rv.rating)))}</div>
                    {rv.comment && <p className="m-0 mt-0.5 text-zinc-400">{rv.comment}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ETAPA 2 — SEU IMÓVEL & SERVIÇO */}
        {step === 2 && (
          <div className="space-y-4" data-testid="diarista-modal-step-2">
            <div>
              <div className="text-xs font-extrabold text-zinc-200 mb-2 flex items-center gap-1.5">
                <Home size={14} className="text-[#00E676]" />
                Tamanho do imóvel (5 faixas oficiais)
              </div>
              <div className="space-y-2">
                {DIARISTA_FAIXAS_IMOVEL.map((f) => {
                  const selected = faixaImovel === f.key;
                  return (
                    <button
                      key={f.key}
                      type="button"
                      data-testid={`diarista-faixa-${f.key}`}
                      onClick={() => setFaixaImovel(f.key)}
                      className={`w-full text-left rounded-2xl border p-3 transition cursor-pointer flex items-center justify-between gap-2 ${
                        selected
                          ? "bg-[#00E676]/15 border-[#00E676] text-white"
                          : "bg-[#09090B] border-zinc-800 text-zinc-300 hover:border-zinc-600"
                      }`}
                    >
                      <div>
                        <div className="text-xs font-extrabold">{f.titulo}</div>
                        <div className="text-[11px] text-zinc-400">
                          {f.legendaArea} · {f.duracaoRef}
                        </div>
                      </div>
                      {selected && <Check size={16} className="text-[#00E676] shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {faixaImovel === "mais_de_3_quartos" && (
              <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-3.5 flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-white">Quantidade total de quartos</div>
                  <div className="text-[11px] text-zinc-400">
                    +{formatBrlDiarista(pricing.valorQuartoExtra)} por quarto acima de 3
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Diminuir quartos"
                    onClick={() => setQtdQuartosExtras((v) => Math.max(4, v - 1))}
                    className="w-8 h-8 rounded-xl bg-zinc-900 border border-zinc-700 text-white flex items-center justify-center cursor-pointer"
                  >
                    <Minus size={14} />
                  </button>
                  <span className="w-6 text-center text-sm font-black">{qtdQuartosExtras}</span>
                  <button
                    type="button"
                    aria-label="Aumentar quartos"
                    onClick={() => setQtdQuartosExtras((v) => Math.min(12, v + 1))}
                    className="w-8 h-8 rounded-xl bg-zinc-900 border border-zinc-700 text-white flex items-center justify-center cursor-pointer"
                  >
                    <Plus size={14} />
                  </button>
                </div>
              </div>
            )}

            {/* Banheiros */}
            <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-3.5 flex items-center justify-between">
              <div>
                <div className="text-xs font-bold text-white">Quantidade de banheiros</div>
                <div className="text-[11px] text-zinc-400">
                  1 banheiro incluso · +{formatBrlDiarista(pricing.valorBanheiroExtra)} por extra
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Diminuir banheiros"
                  onClick={() => setQtdBanheiros((v) => Math.max(1, v - 1))}
                  className="w-8 h-8 rounded-xl bg-zinc-900 border border-zinc-700 text-white flex items-center justify-center cursor-pointer"
                >
                  <Minus size={14} />
                </button>
                <span className="w-6 text-center text-sm font-black">{qtdBanheiros}</span>
                <button
                  type="button"
                  aria-label="Aumentar banheiros"
                  onClick={() => setQtdBanheiros((v) => Math.min(8, v + 1))}
                  className="w-8 h-8 rounded-xl bg-zinc-900 border border-zinc-700 text-white flex items-center justify-center cursor-pointer"
                >
                  <Plus size={14} />
                </button>
              </div>
            </div>

            {/* Tipo de Limpeza */}
            <div>
              <div className="text-xs font-extrabold text-zinc-200 mb-2 flex items-center gap-1.5">
                <Sparkles size={14} className="text-[#00E676]" />
                Tipo de limpeza
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-testid="diarista-limpeza-padrao"
                  onClick={() => setTipoLimpeza("padrao")}
                  className={`rounded-2xl border p-3 text-left cursor-pointer ${
                    tipoLimpeza === "padrao"
                      ? "bg-[#00E676]/15 border-[#00E676] text-white"
                      : "bg-[#09090B] border-zinc-800 text-zinc-300"
                  }`}
                >
                  <div className="text-xs font-extrabold">Limpeza Padrão</div>
                  <div className="text-[11px] text-zinc-400">Manutenção regular</div>
                </button>
                <button
                  type="button"
                  data-testid="diarista-limpeza-pesada"
                  onClick={() => setTipoLimpeza("pesada")}
                  className={`rounded-2xl border p-3 text-left cursor-pointer ${
                    tipoLimpeza === "pesada"
                      ? "bg-amber-400/15 border-amber-400 text-white"
                      : "bg-[#09090B] border-zinc-800 text-zinc-300"
                  }`}
                >
                  <div className="text-xs font-extrabold">Limpeza Pesada</div>
                  <div className="text-[11px] text-amber-300">
                    +{pricing.adicionalLimpezaPesadaPct}% (pós-temporada)
                  </div>
                </button>
              </div>
            </div>

            {/* Produtos de limpeza */}
            <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-2">
              <div className="text-xs font-bold text-white">Produtos de limpeza</div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setForneceProdutos(true)}
                  className={`rounded-xl border py-2.5 px-3 text-xs font-bold cursor-pointer ${
                    forneceProdutos
                      ? "bg-[#00E676]/15 border-[#00E676] text-[#00E676]"
                      : "bg-zinc-900 border-zinc-800 text-zinc-400"
                  }`}
                >
                  Eu forneço (R$ 0)
                </button>
                <button
                  type="button"
                  onClick={() => setForneceProdutos(false)}
                  className={`rounded-xl border py-2.5 px-3 text-xs font-bold cursor-pointer ${
                    !forneceProdutos
                      ? "bg-amber-400/15 border-amber-400 text-amber-300"
                      : "bg-zinc-900 border-zinc-800 text-zinc-400"
                  }`}
                >
                  Diarista leva (+{formatBrlDiarista(pricing.taxaLevarProdutos)})
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ETAPA 3 — DATA, HORÁRIO & ENDEREÇO */}
        {step === 3 && (
          <div className="space-y-4" data-testid="diarista-modal-step-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-zinc-300 flex items-center gap-1.5 mb-1.5">
                  <Calendar size={13} className="text-[#00E676]" />
                  Data do serviço *
                </label>
                <input
                  type="date"
                  data-testid="diarista-modal-date-input"
                  min={getTodayIsoSp()}
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="w-full rounded-xl bg-[#09090B] border border-zinc-700 px-3 py-2.5 text-sm text-white focus:border-[#00E676] focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-zinc-300 flex items-center gap-1.5 mb-1.5">
                  <Clock size={13} className="text-[#00E676]" />
                  Horário de chegada *
                </label>
                <select
                  data-testid="diarista-modal-hour-select"
                  value={selectedHora}
                  onChange={(e) => setSelectedHora(e.target.value)}
                  className="w-full rounded-xl bg-[#09090B] border border-zinc-700 px-3 py-2.5 text-sm text-white focus:border-[#00E676] focus:outline-none"
                >
                  {availableHours.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-zinc-300 flex items-center gap-1.5">
                  <MapPin size={13} className="text-[#00E676]" />
                  Endereço do imóvel *
                </label>
                <button
                  type="button"
                  onClick={handleUseGps}
                  disabled={gpsLoading}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#00E676]/15 border border-[#00E676]/40 text-[11px] font-extrabold text-[#00E676] cursor-pointer disabled:opacity-50"
                >
                  {gpsLoading ? <Loader2 size={12} className="animate-spin" /> : <Crosshair size={12} />}
                  Usar GPS
                </button>
              </div>

              <input
                type="text"
                data-testid="diarista-modal-address-input"
                placeholder="Rua, Avenida e Número (ex.: Av. Leovigildo, 240)"
                value={endereco}
                onChange={(e) => setEndereco(e.target.value)}
                className="w-full rounded-xl bg-[#09090B] border border-zinc-700 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-[#00E676] focus:outline-none"
              />

              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="text"
                  placeholder="Bairro (ex.: Itaguá)"
                  value={bairroInput}
                  onChange={(e) => setBairroInput(e.target.value)}
                  className="w-full rounded-xl bg-[#09090B] border border-zinc-700 px-3 py-2.5 text-xs text-white placeholder:text-zinc-500 focus:border-[#00E676] focus:outline-none"
                />
                <input
                  type="text"
                  placeholder="Apto / Casa / Portaria"
                  value={complemento}
                  onChange={(e) => setComplemento(e.target.value)}
                  className="w-full rounded-xl bg-[#09090B] border border-zinc-700 px-3 py-2.5 text-xs text-white placeholder:text-zinc-500 focus:border-[#00E676] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-zinc-300 block mb-1.5">
                Observações (opcional — pets, chaves, portaria)
              </label>
              <textarea
                rows={2}
                placeholder="Ex.: Temos um cachorro dócil, chave fica na portaria..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-xl bg-[#09090B] border border-zinc-700 px-3.5 py-2.5 text-xs text-white placeholder:text-zinc-500 focus:border-[#00E676] focus:outline-none"
              />
            </div>
          </div>
        )}

        {/* ETAPA 4 — RESUMO, POLÍTICA, HONESTIDADE & ESCROW */}
        {step === 4 && (
          <div className="space-y-4" data-testid="diarista-modal-step-4">
            <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-zinc-400">Profissional</span>
                <strong className="text-white">{diarista.nome}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">Serviço</span>
                <strong className="text-white">
                  {estimate.faixaTitulo} ({tipoLimpeza === "pesada" ? "Pesada" : "Padrão"})
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">Data e horário</span>
                <strong className="text-white">
                  {formatDatePtBr(selectedDate)} às {selectedHora}
                </strong>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-zinc-400 shrink-0">Endereço</span>
                <strong className="text-white text-right truncate">
                  {endereco} {bairroInput ? `· ${bairroInput}` : ""}
                </strong>
              </div>
              <div className="border-t border-zinc-800 pt-2 mt-2 flex justify-between text-sm">
                <span className="font-bold text-zinc-200">Total a pagar (PIX sem acréscimo)</span>
                <strong className="text-[#00E676] font-black">
                  {formatBrlDiarista(estimate.subtotal)}
                </strong>
              </div>
            </div>

            {/* Política de Cancelamento */}
            <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-3.5 space-y-1 text-xs">
              <div className="font-extrabold text-white flex items-center gap-1.5">
                <ShieldCheck size={14} className="text-[#00E676]" />
                Política de Cancelamento Transparente
              </div>
              <p className="text-zinc-400 m-0 leading-relaxed">
                Cancelamento com estorno integral se a diarista recusar/cancelar ou se você cancelar com mais de 12h de antecedência.
              </p>
            </div>

            {/* Selo Escrow + PIN no Check-in */}
            <div className="rounded-2xl bg-amber-400/10 border border-amber-400/35 p-3.5 flex items-start gap-2.5 text-xs text-amber-100">
              <Lock size={15} className="text-amber-300 shrink-0 mt-0.5" />
              <div>
                <strong className="text-amber-300">
                  🔒 Pagamento retido · Liberação no check-in via PIN
                </strong>
                <p className="m-0 mt-0.5 text-zinc-300">
                  Seu dinheiro fica protegido na UBT e só é liberado quando a diarista chegar no imóvel e validar o seu PIN de 4 dígitos.
                </p>
              </div>
            </div>

            {/* Compromisso de Honestidade Obrigatório */}
            <div className="rounded-2xl bg-rose-500/10 border border-rose-500/35 p-3.5 space-y-2.5">
              <div className="flex items-start gap-2 text-xs text-rose-200">
                <AlertTriangle size={15} className="text-rose-400 shrink-0 mt-0.5" />
                <div>
                  <strong className="text-white block">Compromisso de Honestidade &amp; Respeito</strong>
                  <p className="m-0 mt-1 text-zinc-300 leading-relaxed">{DIARISTA_HONESTY_ALERT_TEXT}</p>
                </div>
              </div>
              <label className="flex items-start gap-2.5 text-xs text-white font-bold cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="diarista-modal-honesty-checkbox"
                  checked={honestidadeAceita}
                  onChange={(e) => setHonestidadeAceita(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#00E676] shrink-0"
                />
                <span>{DIARISTA_HONESTY_CHECKBOX_LABEL}</span>
              </label>
            </div>

            {errorMsg && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-500/40 p-3 text-xs text-rose-200">
                {errorMsg}
              </div>
            )}
          </div>
        )}

        {/* CHECKOUT UNIVERSAL INLINE */}
        {step === "checkout" && createdBooking && (
          <div className="space-y-4" data-testid="diarista-modal-checkout">
            <div className="rounded-2xl bg-amber-400/10 border border-amber-400/35 p-3 text-xs text-amber-200 flex items-center gap-2">
              <Lock size={14} className="text-amber-300 shrink-0" />
              <span>
                🔒 Pagamento retido · Seu PIN de check-in será exibido imediatamente após a aprovação.
              </span>
            </div>

            <CheckoutUniversal
              serviceId={createdBooking.id}
              serviceType="diarista"
              amount={createdBooking.valorTotal}
              providerId={diarista.uid}
              providerName={diarista.nome}
              onSuccess={(res: any) => {
                finishWithPostPayment(res?.checkin_pin || createdBooking.checkinPin);
              }}
              onError={(errMsg: string) => {
                toast.error(errMsg || "Falha ao processar pagamento.");
              }}
            />

            {isHml && (
              <button
                type="button"
                disabled={simulatingPix}
                data-testid="diarista-modal-sim-hml-pix"
                onClick={() => void handleSimulateHmlPix()}
                className="w-full py-3 rounded-2xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/40 text-amber-300 text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {simulatingPix
                  ? "Simulando aprovação PIX (HML)..."
                  : "🧪 Simular Pagamento PIX (Somente HML)"}
              </button>
            )}
          </div>
        )}
      </DiaristaStepModalShell>

      {gpsModalOpen && (
        <GpsAddressNumberModal
          isOpen={gpsModalOpen}
          initialAddress={gpsPendingBase}
          onConfirm={({ fullAddress, bairro, complemento: comp }) => {
            setEndereco(fullAddress);
            if (bairro) setBairroInput(bairro);
            if (comp) setComplemento(comp);
            setGpsModalOpen(false);
          }}
          onClose={() => setGpsModalOpen(false)}
        />
      )}
    </>
  );
};

export default DiaristaContratacaoModal;
