import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Bath,
  BedDouble,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  HeartHandshake,
  Home,
  MapPin,
  Minus,
  Plus,
  ShieldAlert,
  Sparkles,
  SprayCan,
} from "lucide-react";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { supabase } from "@/lib/supabase";
import { useRide } from "@/contexts/RideContext";
import { useGeolocation } from "@/hooks/useGeolocation";
import { useCheckoutFeeConfig } from "@/hooks/useCheckoutFeeConfig";
import {
  formatCanonicalAddressLine,
  useCanonicalUserPrefill,
} from "@/hooks/useCanonicalUserPrefill";
import { CheckoutPriceTransparencyCard } from "@/components/Payment/CheckoutPriceTransparencyCard";
import { GpsAddressNumberModal } from "@/components/shared/GpsAddressNumberModal";
import { reverseGeocode } from "@/lib/geoService";
import { toast } from "sonner";
import { validateGeofence } from "@/services/GeofenceService";
import { trackEvent } from "@/services/AnalyticsService";
import { logSystem } from "@/services/LoggingService";
import { getTodaySaoPauloIso } from "@/components/diaristas/DiaristaTrustBadges";
import {
  DIARISTA_FAIXAS_IMOVEL,
  DIARISTA_HONESTY_ALERT_TEXT,
  DIARISTA_HONESTY_CHECKBOX_LABEL,
  calculateDiaristaEstimate,
  formatBrlDiarista,
  getAreaEstimadaLabel,
  getTipoLimpezaLabel,
  resolveDiaristaPricingFromProfile,
  type DiaristaFaixaImovel,
  type DiaristaPricingConfig,
  type DiaristaTipoLimpeza,
} from "@/lib/diaristasSizing";

const MESES = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];
const DIAS_SEMANA_LBL = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const DIAS_SEMANA_KEY = ["dom", "seg", "ter", "qua", "qui", "sex", "sab"] as const;

const ROOM_CHIPS = [4, 5, 6, 7, 8] as const;
const BATHROOM_CHIPS = [1, 2, 3, 4] as const;

const DiaristaAgendarPage = () => {
  const navigate = useNavigate();
  const { prestadorId } = useParams<{ prestadorId: string }>();
  const user = useCurrentUser();
  const { state: rideState } = useRide();
  const { address: geoAddress } = useGeolocation();
  const { creditCardFeePercent } = useCheckoutFeeConfig();
  const { prefill } = useCanonicalUserPrefill(Boolean(user?.uid));

  const [diarista, setDiarista] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const hojeSaoPauloIso = useMemo(() => getTodaySaoPauloIso(), []);
  const [initYear, initMonth] = useMemo(() => {
    const [y, m] = hojeSaoPauloIso.split("-").map(Number);
    return [y || new Date().getFullYear(), (m || 1) - 1];
  }, [hojeSaoPauloIso]);

  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Dimensionamento estruturado por faixa/quartos (substitui campo seco de m²)
  const [faixaImovel, setFaixaImovel] = useState<DiaristaFaixaImovel>("ate_2_quartos");
  const [qtdQuartosExtra, setQtdQuartosExtra] = useState<number>(4);
  const [qtdBanheiros, setQtdBanheiros] = useState<number>(1);
  const [tipoLimpeza, setTipoLimpeza] = useState<DiaristaTipoLimpeza>("padrao");
  const [forneceProdutos, setForneceProdutos] = useState<boolean>(true);

  // Endereço + GPS
  const [endereco, setEndereco] = useState(rideState?.origin?.address || "");
  const [complemento, setComplemento] = useState("");
  const [showGpsModal, setShowGpsModal] = useState(false);
  const [gpsResolvedAddress, setGpsResolvedAddress] = useState<string>("");
  const [gpsLoading, setGpsLoading] = useState(false);

  const handleRequestGpsAddress = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      toast.error("GPS não suportado neste dispositivo. Digite sua rua ou CEP.");
      return;
    }
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const resolved = await reverseGeocode(pos.coords.latitude, pos.coords.longitude);
          if (resolved && resolved.trim()) {
            setGpsResolvedAddress(resolved.trim());
            toast.success("Endereço localizado via GPS. Confirme o número!");
          } else {
            toast.info("GPS obtido. Confirme o nome da rua ou busque pelo CEP.");
          }
        } catch {
          toast.info("Não foi possível traduzir o GPS em rua. Busque pelo CEP.");
        } finally {
          setGpsLoading(false);
        }
      },
      () => {
        setGpsLoading(false);
        toast.info("Permissão de GPS recusada ou indisponível. Digite o CEP ou endereço.");
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60_000 },
    );
  };

  useEffect(() => {
    const savedAddr = formatCanonicalAddressLine(prefill.address);
    if (savedAddr) {
      setEndereco((prev) => prev || savedAddr);
    }
    if (prefill.address.complemento) {
      setComplemento((prev) => prev || prefill.address.complemento);
    }
  }, [prefill.address]);

  // Data e Hora
  const [calMes, setCalMes] = useState(initMonth);
  const [calAno, setCalAno] = useState(initYear);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [selectedHora, setSelectedHora] = useState<string | null>(null);

  // Observações & Declaração Obrigatória de Honestidade
  const [notas, setNotas] = useState("");
  const [honestidadeAceita, setHonestidadeAceita] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showSuccessSplash, setShowSuccessSplash] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!prestadorId) {
        if (active) setLoading(false);
        return;
      }
      const { data } = await supabase
        .from("diarista_perfis")
        .select("*")
        .eq("user_id", prestadorId)
        .maybeSingle();

      if (!active) return;
      if (data) {
        const pricing = resolveDiaristaPricingFromProfile(data);
        setDiarista({
          uid: data.user_id,
          nome: data.nome || "Diarista UBT",
          sexo: data.sexo || data.gender,
          pricing,
          valorPorM2: Number(data.valor_por_m2) || 0,
          valorMinimo: Number(data.valor_minimo) || 0,
          rating: Number(data.rating) || 0,
          totalServicos: Number(data.total_servicos) || 0,
          bairro: data.endereco || "Ubatuba",
          disponibilidade: data.disponibilidade || {},
          horarios_por_dia: data.horarios_por_dia || {},
          horarios: data.horarios_por_dia ? Object.values(data.horarios_por_dia)[0] : [],
        });
      }
      setLoading(false);
    }
    void load();
    return () => {
      active = false;
    };
  }, [prestadorId]);

  useEffect(() => {
    if (rideState?.origin?.address) {
      setEndereco(rideState.origin.address);
    } else if (!endereco && geoAddress) {
      setEndereco(geoAddress);
    }
  }, [rideState, geoAddress]);

  const estimate = useMemo(() => {
    const pricing: DiaristaPricingConfig | undefined = diarista?.pricing;
    return calculateDiaristaEstimate({
      faixaImovel,
      qtdQuartos: faixaImovel === "mais_de_3_quartos" ? qtdQuartosExtra : undefined,
      qtdBanheiros,
      tipoLimpeza,
      forneceProdutos,
      pricing,
    });
  }, [diarista?.pricing, faixaImovel, qtdQuartosExtra, qtdBanheiros, tipoLimpeza, forneceProdutos]);

  if (loading) {
    return (
      <div className="min-h-dvh bg-[#09090B] text-white p-6 font-sans">
        Carregando...
      </div>
    );
  }

  if (!diarista) {
    return (
      <div className="min-h-dvh bg-[#09090B] text-white p-6 font-sans space-y-4">
        <button
          type="button"
          onClick={() => navigate("/app/diaristas")}
          className="bg-transparent border-0 text-white cursor-pointer p-0"
        >
          <ArrowLeft size={22} />
        </button>
        <p className="text-sm text-zinc-300">Diarista não encontrada.</p>
      </div>
    );
  }

  const diasNoMes = new Date(calAno, calMes + 1, 0).getDate();
  const primeiroDia = new Date(calAno, calMes, 1).getDay();
  const isoDate = (dia: number) =>
    `${calAno}-${String(calMes + 1).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;

  const initials = diarista.nome
    .split(" ")
    .map((n: string) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const canAdvanceStep1 = Boolean(endereco.trim().length >= 3);
  const canAdvanceStep2 = Boolean(selectedDate && selectedHora);
  const canSubmit = Boolean(canAdvanceStep1 && canAdvanceStep2 && honestidadeAceita);

  const handleAdvanceFromStep1 = () => {
    if (!canAdvanceStep1) {
      toast.error("Informe o endereço completo do imóvel.");
      return;
    }
    const geoRes = validateGeofence(endereco);
    if (!geoRes.inside) {
      toast.error(geoRes.reason || "A UBT opera exclusivamente no município de Ubatuba-SP.");
      return;
    }
    setStep(2);
  };

  const handleSubmit = async () => {
    if (!canSubmit || submitting) return;

    if (!user.uid || user.uid.length !== 36) {
      toast.error("Sessão expirada. Faça login novamente.");
      navigate("/login");
      return;
    }

    const diaristId = prestadorId && prestadorId.length === 36 ? prestadorId : "";
    if (!diaristId) {
      toast.error("Erro: diarista não identificada.");
      return;
    }

    setSubmitting(true);
    try {
      const { data: created, error: rpcErr } = await supabase.rpc("create_diarista_agendamento", {
        p_diarista_id: diaristId,
        p_data: selectedDate,
        p_hora: selectedHora,
        p_local: {
          endereco: endereco.trim(),
          complemento: complemento.trim() || null,
          m2: estimate.areaEstimadaM2,
          faixa_imovel: estimate.faixaImovel,
          qtd_quartos: estimate.qtdQuartos,
          qtd_banheiros: estimate.qtdBanheiros,
          area_estimada_label: estimate.areaEstimadaLabel,
        },
        p_valor_base: estimate.valorBaseSemProdutos,
        p_valor_materiais: 0,
        p_materiais_solicitados: forneceProdutos ? [] : ["kit_produtos_profissional"],
        p_notes: notas.trim() || null,
        p_faixa_imovel: estimate.faixaImovel,
        p_qtd_quartos: estimate.qtdQuartos,
        p_qtd_banheiros: estimate.qtdBanheiros,
        p_area_estimada_label: estimate.areaEstimadaLabel,
        p_tipo_limpeza: estimate.tipoLimpeza,
        p_fornece_produtos: estimate.forneceProdutos,
        p_taxa_produtos: estimate.taxaProdutos,
        p_declaracao_honestidade_aceita: true,
      });

      if (rpcErr || !created?.id) {
        const msg = String(rpcErr?.message || "");
        const isConflict =
          rpcErr?.code === "23505" ||
          /indispon[ií]vel|conflito|j[aá] possui um agendamento/i.test(msg);

        if (isConflict) {
          toast.error("Este horário já está ocupado para esta diarista. Escolha outro horário disponível.");
          setSelectedHora(null);
          setStep(2);
        } else {
          toast.error(msg || "Não foi possível confirmar o agendamento. Tente novamente.");
        }
        return;
      }

      const agId = String(created.id);
      trackEvent("booking_requested", "operational", {
        vertical: "diaristas",
        agendamento_id: agId,
        price: estimate.subtotal,
        faixa_imovel: estimate.faixaImovel,
      });
      logSystem("INFO", "DIARISTAS", "booking_requested", "success", undefined, undefined, undefined, {
        agendamento_id: agId,
        price: estimate.subtotal,
      });

      setShowSuccessSplash(true);
      setTimeout(() => {
        navigate(`/app/diaristas/agendamento/${agId}`, { replace: true });
      }, 2200);
    } catch (err: any) {
      console.error("[DiaristaAgendarPage] Erro ao criar agendamento:", err);
      toast.error(err?.message || "Erro inesperado ao criar agendamento.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      data-testid="diarista-agendar-page"
      className="min-h-dvh bg-[#09090B] text-white font-sans px-5 pt-5 pb-32 pb-[calc(8rem+env(safe-area-inset-bottom))]"
    >
      <div className="max-w-2xl mx-auto space-y-5">
        {/* Header */}
        <header className="flex items-center justify-center relative min-h-[36px]">
          <button
            type="button"
            onClick={() => {
              if (step > 1) setStep((step - 1) as 1 | 2 | 3);
              else navigate(-1);
            }}
            aria-label="Voltar"
            className="absolute left-0 w-9 h-9 rounded-full bg-[#121215] border border-zinc-800 flex items-center justify-center text-white cursor-pointer"
          >
            <ArrowLeft size={18} />
          </button>
          <h1 className="font-display text-lg font-bold text-white m-0">
            {step === 1 ? "Seu Imóvel" : step === 2 ? "Data e Hora" : "Resumo e Confirmação"}
          </h1>
        </header>

        {/* Stepper de 3 etapas */}
        <div className="flex items-center gap-2">
          {[
            { num: 1 as const, label: "1. Imóvel" },
            { num: 2 as const, label: "2. Data" },
            { num: 3 as const, label: "3. Confirmar" },
          ].map((s) => {
            const active = step >= s.num;
            return (
              <button
                key={s.num}
                type="button"
                onClick={() => {
                  if (s.num === 1) setStep(1);
                  if (s.num === 2 && canAdvanceStep1) setStep(2);
                  if (s.num === 3 && canAdvanceStep1 && canAdvanceStep2) setStep(3);
                }}
                className={`flex-1 py-2 px-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                  step === s.num
                    ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                    : active
                      ? "bg-[#00E676]/15 text-[#00E676] border-[#00E676]/40"
                      : "bg-[#121215] text-zinc-500 border-zinc-800"
                }`}
              >
                {s.label}
              </button>
            );
          })}
        </div>

        {/* Card da profissional selecionada + estimativa viva */}
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-full bg-[#00E676]/15 border border-[#00E676]/35 flex items-center justify-center shrink-0">
              <span className="font-display text-sm font-bold text-[#00E676]">{initials}</span>
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-white m-0 truncate">{diarista.nome}</p>
              <p className="text-[11px] text-zinc-400 m-0">
                {estimate.faixaTitulo} · {estimate.horasEstimadas}
              </p>
            </div>
          </div>
          <div className="text-right shrink-0">
            <span className="text-[10px] uppercase font-bold text-zinc-400 block">Estimativa</span>
            <strong
              data-testid="diarista-live-subtotal"
              className="text-base font-extrabold text-[#00E676] font-mono"
            >
              {formatBrlDiarista(estimate.subtotal)}
            </strong>
          </div>
        </div>

        {/* ETAPA 1: FAIXAS DO IMÓVEL, COMPLEMENTOS E ENDEREÇO */}
        {step === 1 && (
          <div className="space-y-5" data-testid="diarista-step-imovel">
            {/* 5 Cards de Faixa de Imóvel com legenda aproximada em m² */}
            <section className="space-y-2.5">
              <div className="flex items-center gap-2">
                <Home size={15} className="text-[#00E676]" />
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-zinc-300 m-0">
                  Qual o tamanho do imóvel?
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5" data-testid="diarista-faixas-grid">
                {DIARISTA_FAIXAS_IMOVEL.map((faixa) => {
                  const selected = faixaImovel === faixa.key;
                  const tierPreview = calculateDiaristaEstimate({
                    faixaImovel: faixa.key,
                    qtdQuartos: faixa.key === "mais_de_3_quartos" ? qtdQuartosExtra : undefined,
                    qtdBanheiros: 1,
                    tipoLimpeza: "padrao",
                    forneceProdutos: true,
                    pricing: diarista.pricing,
                  });
                  const dynamicLegend =
                    faixa.key === "mais_de_3_quartos"
                      ? getAreaEstimadaLabel("mais_de_3_quartos", qtdQuartosExtra)
                      : faixa.legendaArea;

                  return (
                    <button
                      key={faixa.key}
                      type="button"
                      data-testid={`diarista-faixa-${faixa.key}`}
                      onClick={() => setFaixaImovel(faixa.key)}
                      className={`text-left rounded-2xl p-3.5 border transition-colors cursor-pointer ${
                        selected
                          ? "bg-[#00E676]/15 border-[#00E676] text-white"
                          : "bg-[#121215] border-zinc-800 hover:border-zinc-600 text-zinc-200"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-extrabold text-white">{faixa.titulo}</span>
                        <span className="text-xs font-mono font-bold text-[#00E676]">
                          {formatBrlDiarista(tierPreview.valorBaseSemProdutos)}
                        </span>
                      </div>
                      <p
                        data-testid={`diarista-faixa-legenda-${faixa.key}`}
                        className="text-[11px] text-zinc-300 m-0 mt-1"
                      >
                        {dynamicLegend}
                      </p>
                      <p className="text-[10px] text-zinc-500 m-0 mt-0.5">
                        Duração ref.: {faixa.duracaoRef}
                      </p>
                    </button>
                  );
                })}
              </div>

              {/* Seletor numérico explícito ao escolher Mais de 3 quartos */}
              {faixaImovel === "mais_de_3_quartos" && (
                <div
                  data-testid="diarista-extra-rooms-selector"
                  className="rounded-2xl bg-[#121215] border border-[#00E676]/45 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <BedDouble size={16} className="text-[#00E676]" />
                      <span className="text-xs font-extrabold text-white">
                        Quantos quartos possui o imóvel?
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        data-testid="diarista-rooms-minus"
                        aria-label="Diminuir quartos"
                        onClick={() => setQtdQuartosExtra((q) => Math.max(4, q - 1))}
                        className="w-8 h-8 rounded-lg bg-[#09090B] border border-zinc-700 text-white flex items-center justify-center cursor-pointer"
                      >
                        <Minus size={14} />
                      </button>
                      <span
                        data-testid="diarista-rooms-count"
                        className="w-8 text-center font-mono text-sm font-extrabold text-[#00E676]"
                      >
                        {qtdQuartosExtra}
                      </span>
                      <button
                        type="button"
                        data-testid="diarista-rooms-plus"
                        aria-label="Aumentar quartos"
                        onClick={() => setQtdQuartosExtra((q) => Math.min(20, q + 1))}
                        className="w-8 h-8 rounded-lg bg-[#09090B] border border-zinc-700 text-white flex items-center justify-center cursor-pointer"
                      >
                        <Plus size={14} />
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {ROOM_CHIPS.map((n) => (
                      <button
                        key={n}
                        type="button"
                        data-testid={`diarista-rooms-chip-${n}`}
                        onClick={() => setQtdQuartosExtra(n)}
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                          qtdQuartosExtra === n
                            ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                            : "bg-[#09090B] text-zinc-300 border-zinc-800"
                        }`}
                      >
                        {n === 8 ? "8+" : `${n} quartos`}
                      </button>
                    ))}
                  </div>

                  <p
                    data-testid="diarista-extra-rooms-area-label"
                    className="text-xs font-semibold text-[#00E676] m-0"
                  >
                    {estimate.areaEstimadaLabel}
                  </p>
                </div>
              )}
            </section>

            {/* Complemento 1: Banheiros */}
            <section className="space-y-2">
              <div className="flex items-center gap-2">
                <Bath size={15} className="text-[#00E676]" />
                <span className="text-xs font-extrabold uppercase tracking-wider text-zinc-300">
                  Banheiros
                </span>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {BATHROOM_CHIPS.map((n) => (
                  <button
                    key={n}
                    type="button"
                    data-testid={`diarista-banheiros-${n}`}
                    onClick={() => setQtdBanheiros(n)}
                    className={`py-2.5 rounded-xl text-xs font-bold border cursor-pointer ${
                      qtdBanheiros === n
                        ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                        : "bg-[#121215] text-zinc-300 border-zinc-800"
                    }`}
                  >
                    {n === 4 ? "4+" : n}
                  </button>
                ))}
              </div>
            </section>

            {/* Complemento 2: Tipo de Limpeza */}
            <section className="space-y-2">
              <div className="flex items-center gap-2">
                <Sparkles size={15} className="text-[#00E676]" />
                <span className="text-xs font-extrabold uppercase tracking-wider text-zinc-300">
                  Tipo de limpeza
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  data-testid="diarista-limpeza-padrao"
                  onClick={() => setTipoLimpeza("padrao")}
                  className={`text-left rounded-2xl p-3.5 border cursor-pointer ${
                    tipoLimpeza === "padrao"
                      ? "bg-[#00E676]/15 border-[#00E676]"
                      : "bg-[#121215] border-zinc-800"
                  }`}
                >
                  <p className="text-xs font-extrabold text-white m-0">Padrão (Manutenção)</p>
                  <p className="text-[11px] text-zinc-400 m-0 mt-0.5">
                    Limpeza do dia a dia e organização geral.
                  </p>
                </button>
                <button
                  type="button"
                  data-testid="diarista-limpeza-pesada"
                  onClick={() => setTipoLimpeza("pesada")}
                  className={`text-left rounded-2xl p-3.5 border cursor-pointer ${
                    tipoLimpeza === "pesada"
                      ? "bg-[#00E676]/15 border-[#00E676]"
                      : "bg-[#121215] border-zinc-800"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-extrabold text-white m-0">
                      Pesada (Pós-temporada / Detalhada)
                    </p>
                    <span className="text-[10px] font-mono font-bold text-[#00E676]">
                      +{diarista.pricing.adicionalLimpezaPesadaPct}%
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-400 m-0 mt-0.5">
                    Limpeza profunda de cozinha, banheiros e pós-locação.
                  </p>
                </button>
              </div>
            </section>

            {/* Complemento 3: Produtos de Limpeza */}
            <section className="space-y-2">
              <div className="flex items-center gap-2">
                <SprayCan size={15} className="text-[#00E676]" />
                <span className="text-xs font-extrabold uppercase tracking-wider text-zinc-300">
                  Produtos de limpeza
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  data-testid="diarista-produtos-tenho"
                  onClick={() => setForneceProdutos(true)}
                  className={`text-left rounded-2xl p-3.5 border cursor-pointer ${
                    forneceProdutos
                      ? "bg-[#00E676]/15 border-[#00E676]"
                      : "bg-[#121215] border-zinc-800"
                  }`}
                >
                  <p className="text-xs font-extrabold text-white m-0">Tenho no imóvel</p>
                  <p className="text-[11px] text-zinc-400 m-0 mt-0.5">Sem taxa adicional de produtos.</p>
                </button>
                <button
                  type="button"
                  data-testid="diarista-produtos-levar"
                  onClick={() => setForneceProdutos(false)}
                  className={`text-left rounded-2xl p-3.5 border cursor-pointer ${
                    !forneceProdutos
                      ? "bg-[#00E676]/15 border-[#00E676]"
                      : "bg-[#121215] border-zinc-800"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-extrabold text-white m-0">
                      Preciso que a profissional leve
                    </p>
                    <span className="text-[10px] font-mono font-bold text-[#00E676]">
                      +{formatBrlDiarista(diarista.pricing.taxaLevarProdutos)}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-400 m-0 mt-0.5">
                    Kit básico levado pela profissional.
                  </p>
                </button>
              </div>
            </section>

            {/* Endereço com botão GPS (GpsAddressNumberModal) */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <MapPin size={15} className="text-[#00E676]" />
                  <span className="text-xs font-extrabold uppercase tracking-wider text-zinc-300">
                    Endereço em Ubatuba *
                  </span>
                </div>
                <button
                  type="button"
                  data-testid="diarista-gps-btn"
                  onClick={() => setShowGpsModal(true)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#00E676] bg-transparent border-0 cursor-pointer"
                >
                  <Crosshair size={13} />
                  <span>Usar meu GPS</span>
                </button>
              </div>

              <input
                data-testid="diarista-input-endereco"
                type="text"
                value={endereco}
                onChange={(e) => setEndereco(e.target.value)}
                placeholder="Endereço completo (rua, número, bairro)"
                className="w-full px-3.5 py-3 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
              />
              <input
                type="text"
                value={complemento}
                onChange={(e) => setComplemento(e.target.value)}
                placeholder="Complemento (apto, bloco, condomínio...)"
                className="w-full px-3.5 py-3 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
              />
            </section>

            <button
              type="button"
              data-testid="diarista-next-to-date-btn"
              disabled={!canAdvanceStep1}
              onClick={handleAdvanceFromStep1}
              className="w-full py-3.5 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 font-display text-sm font-extrabold cursor-pointer disabled:opacity-40"
            >
              Avançar para Data e Hora
            </button>
          </div>
        )}

        {/* ETAPA 2: DATA E HORA */}
        {step === 2 && (
          <div className="space-y-5" data-testid="diarista-step-data">
            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => {
                    if (calMes === 0) {
                      setCalMes(11);
                      setCalAno(calAno - 1);
                    } else setCalMes(calMes - 1);
                  }}
                  className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-white cursor-pointer"
                >
                  <ChevronLeft size={18} />
                </button>
                <span className="font-display text-sm font-bold text-white flex items-center gap-1.5">
                  <Calendar size={15} className="text-[#00E676]" />
                  {MESES[calMes]} {calAno}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (calMes === 11) {
                      setCalMes(0);
                      setCalAno(calAno + 1);
                    } else setCalMes(calMes + 1);
                  }}
                  className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-white cursor-pointer"
                >
                  <ChevronRight size={18} />
                </button>
              </div>

              <div className="grid grid-cols-7 gap-1">
                {DIAS_SEMANA_LBL.map((l) => (
                  <span key={l} className="text-[11px] text-zinc-500 text-center font-semibold">
                    {l}
                  </span>
                ))}
                {Array.from({ length: primeiroDia }).map((_, i) => (
                  <div key={`e${i}`} />
                ))}
                {Array.from({ length: diasNoMes }).map((_, i) => {
                  const dia = i + 1;
                  const iso = isoDate(dia);
                  const passado = iso < hojeSaoPauloIso;
                  const dt = new Date(`${iso}T12:00:00`);
                  const nomeDia = DIAS_SEMANA_KEY[dt.getDay()];
                  const disp = diarista.disponibilidade[nomeDia] === true;
                  const sel = selectedDate === iso;
                  const disabled = passado || !disp;
                  return (
                    <button
                      key={dia}
                      type="button"
                      disabled={disabled}
                      onClick={() => {
                        setSelectedDate(iso);
                        setSelectedHora(null);
                      }}
                      className={`aspect-square rounded-full text-xs font-bold border-0 cursor-pointer transition-colors ${
                        sel
                          ? "bg-[#00E676] text-[#09090B]"
                          : disabled
                            ? "bg-transparent text-zinc-700 cursor-not-allowed"
                            : "bg-transparent text-white hover:bg-zinc-800"
                      }`}
                    >
                      {dia}
                    </button>
                  );
                })}
              </div>
            </div>

            {selectedDate && (
              <div className="space-y-2.5">
                <p className="text-xs font-extrabold uppercase tracking-wider text-zinc-300 m-0">
                  Horário de chegada
                </p>
                <div className="flex flex-wrap gap-2">
                  {(() => {
                    const dataObj = new Date(`${selectedDate}T12:00:00`);
                    const nomeDia = DIAS_SEMANA_KEY[dataObj.getDay()];
                    const horasParaODia = diarista.horarios_por_dia?.[nomeDia] || diarista.horarios || [];

                    if (horasParaODia.length === 0) {
                      return (
                        <p className="text-xs text-zinc-400">
                          Nenhum horário cadastrado para este dia.
                        </p>
                      );
                    }

                    return horasParaODia.map((h: string) => {
                      const sel = selectedHora === h;
                      return (
                        <button
                          key={h}
                          type="button"
                          onClick={() => setSelectedHora(h)}
                          className={`px-4 py-2 rounded-full text-xs font-bold border cursor-pointer ${
                            sel
                              ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                              : "bg-[#121215] text-zinc-200 border-zinc-800"
                          }`}
                        >
                          {h}
                        </button>
                      );
                    });
                  })()}
                </div>
              </div>
            )}

            <button
              type="button"
              data-testid="diarista-next-to-summary-btn"
              disabled={!canAdvanceStep2}
              onClick={() => setStep(3)}
              className="w-full py-3.5 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 font-display text-sm font-extrabold cursor-pointer disabled:opacity-40"
            >
              Avançar para Resumo
            </button>
          </div>
        )}

        {/* ETAPA 3: RESUMO + TRANSPARÊNCIA FINANCEIRA + RECADO OBRIGATÓRIO DE HONESTIDADE */}
        {step === 3 && (
          <div className="space-y-4" data-testid="diarista-step-resumo">
            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-2.5 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-zinc-400">Data e Hora</span>
                <strong className="text-white">
                  {selectedDate?.split("-").reverse().join("/")} às {selectedHora}
                </strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-zinc-400">Endereço</span>
                <strong className="text-white text-right max-w-[65%]">{endereco}</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-zinc-400">Imóvel</span>
                <strong className="text-white text-right">
                  {estimate.faixaTitulo} ({estimate.areaEstimadaLabel})
                </strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-zinc-400">Cômodos</span>
                <strong className="text-white">
                  {estimate.qtdQuartos} quarto(s) · {estimate.qtdBanheiros} banheiro(s)
                </strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-zinc-400">Tipo de limpeza</span>
                <strong className="text-white">{getTipoLimpezaLabel(estimate.tipoLimpeza)}</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-zinc-400">Produtos</span>
                <strong className="text-white">
                  {estimate.forneceProdutos
                    ? "Tenho no imóvel"
                    : `Profissional leva (+${formatBrlDiarista(estimate.taxaProdutos)})`}
                </strong>
              </div>

              <div className="border-t border-dashed border-zinc-800 pt-2.5 space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-zinc-400">Base da faixa ({estimate.faixaTitulo})</span>
                  <span className="text-white font-mono">{formatBrlDiarista(estimate.valorBaseFaixa)}</span>
                </div>
                {estimate.adicionalQuartosExtras > 0 && (
                  <div className="flex justify-between">
                    <span className="text-zinc-400">Quartos adicionais</span>
                    <span className="text-white font-mono">
                      +{formatBrlDiarista(estimate.adicionalQuartosExtras)}
                    </span>
                  </div>
                )}
                {estimate.adicionalBanheiros > 0 && (
                  <div className="flex justify-between">
                    <span className="text-zinc-400">Banheiros adicionais</span>
                    <span className="text-white font-mono">
                      +{formatBrlDiarista(estimate.adicionalBanheiros)}
                    </span>
                  </div>
                )}
                {estimate.adicionalLimpezaPesada > 0 && (
                  <div className="flex justify-between">
                    <span className="text-zinc-400">Adicional limpeza pesada</span>
                    <span className="text-white font-mono">
                      +{formatBrlDiarista(estimate.adicionalLimpezaPesada)}
                    </span>
                  </div>
                )}
                {estimate.taxaProdutos > 0 && (
                  <div className="flex justify-between">
                    <span className="text-zinc-400">Kit de produtos</span>
                    <span className="text-white font-mono">
                      +{formatBrlDiarista(estimate.taxaProdutos)}
                    </span>
                  </div>
                )}
              </div>

              <div className="border-t border-zinc-800 pt-3 flex items-center justify-between">
                <span className="font-display text-sm font-bold text-white">Total (PIX)</span>
                <strong className="font-display text-lg font-extrabold text-[#00E676]">
                  {formatBrlDiarista(estimate.subtotal)}
                </strong>
              </div>
            </div>

            {/* Transparência Financeira (PIX vs Cartão) */}
            <CheckoutPriceTransparencyCard
              baseAmount={estimate.subtotal}
              creditCardFeePercent={creditCardFeePercent}
            />

            {/* Observações */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-zinc-400 block">Observações (opcional)</label>
              <textarea
                placeholder="Alguma recomendação especial para a diarista? (Pets, acesso ao condomínio...)"
                value={notas}
                onChange={(e) => setNotas(e.target.value)}
                rows={2}
                className="w-full rounded-xl bg-[#121215] border border-zinc-800 p-3 text-xs text-white outline-none resize-none"
              />
            </div>

            {/* BLOCO DESTACADO DE HONESTIDADE & RESPONSABILIDADE (OBRIGATÓRIO) */}
            <div
              data-testid="diarista-honesty-alert-box"
              className="rounded-2xl bg-amber-500/10 border border-amber-500/40 p-4 space-y-3"
            >
              <div className="flex items-start gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-300 flex items-center justify-center shrink-0">
                  <ShieldAlert size={18} />
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-extrabold text-amber-200 m-0 flex items-center gap-1.5">
                    <HeartHandshake size={14} className="text-[#00E676]" />
                    <span>Compromisso de Honestidade &amp; Respeito</span>
                  </p>
                  <p className="text-xs text-zinc-200 leading-relaxed m-0">
                    {DIARISTA_HONESTY_ALERT_TEXT}
                  </p>
                </div>
              </div>

              <label
                data-testid="diarista-honesty-checkbox-label"
                className="flex items-start gap-2.5 rounded-xl bg-[#09090B]/70 border border-zinc-800 p-3 cursor-pointer"
              >
                <input
                  data-testid="diarista-honesty-checkbox"
                  type="checkbox"
                  checked={honestidadeAceita}
                  onChange={(e) => setHonestidadeAceita(e.target.checked)}
                  className="mt-0.5 accent-[#00E676] w-4 h-4 shrink-0"
                />
                <span className="text-xs font-bold text-white leading-snug">
                  {DIARISTA_HONESTY_CHECKBOX_LABEL}
                </span>
              </label>
            </div>

            <button
              type="button"
              data-testid="diarista-confirm-booking-btn"
              disabled={submitting || !canSubmit}
              onClick={() => void handleSubmit()}
              className="w-full py-3.5 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 font-display text-sm font-extrabold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {submitting ? "Confirmando..." : "Confirmar Agendamento"}
            </button>
          </div>
        )}
      </div>

      {/* Modal GPS de Endereço (z-index 10100) */}
      <GpsAddressNumberModal
        isOpen={showGpsModal}
        initialAddress={gpsResolvedAddress || geoAddress || endereco || "Ubatuba - SP"}
        onRequestGps={handleRequestGpsAddress}
        gpsLoading={gpsLoading}
        onClose={() => setShowGpsModal(false)}
        onConfirm={(res) => {
          setEndereco(res.fullAddress);
          if (res.complemento) setComplemento(res.complemento);
          setShowGpsModal(false);
        }}
      />

      {showSuccessSplash && (
        <div
          className="fixed inset-0 bg-[#09090B]/95 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center"
          style={{ zIndex: 10080 }}
        >
          <div className="w-16 h-16 rounded-full bg-[#00E676]/20 border-2 border-[#00E676] flex items-center justify-center text-[#00E676] mb-4">
            <Check size={32} />
          </div>
          <h2 className="font-display text-xl font-extrabold text-white m-0">
            Agendamento Solicitado!
          </h2>
          <p className="text-xs text-zinc-400 mt-2 max-w-xs">
            Enviamos os detalhes do imóvel para {diarista.nome}. Você será redirecionado para acompanhar a confirmação.
          </p>
        </div>
      )}
    </div>
  );
};

export default DiaristaAgendarPage;
