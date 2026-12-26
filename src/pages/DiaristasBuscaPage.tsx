import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ArrowUpDown,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Crosshair,
  KeyRound,
  Loader2,
  Lock,
  MapPin,
  PawPrint,
  Search,
  ShieldCheck,
  Sparkles,
  SprayCan,
  Star,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useFounderTestMode } from "@/lib/testModeAccess";
import { FounderStorefrontTestToggle, StoreTestBadge } from "@/components/common/TestModeControls";
import { haversineKm, formatDist } from "@/utils/geo";
import { reverseGeocode } from "@/lib/geoService";
import DiaristaTrustBadges, { parseDiaristaLocation } from "@/components/diaristas/DiaristaTrustBadges";
import DiaristaContratacaoModal, { type DiaristaModalListing } from "@/components/diaristas/DiaristaContratacaoModal";
import DiaristaPostPaymentModal, { type DiaristaPostPaymentInfo } from "@/components/diaristas/DiaristaPostPaymentModal";
import { formatBrlDiarista, resolveDiaristaPricingFromProfile } from "@/lib/diaristasSizing";
import { toast } from "sonner";

type SortMode =
  | "proximidade"
  | "avaliacao"
  | "menor_preco"
  | "maior_preco"
  | "online"
  | "az"
  | "experiencia";

const SORT_OPTIONS: { key: SortMode; label: string }[] = [
  { key: "proximidade", label: "Mais próximas" },
  { key: "online", label: "Online agora" },
  { key: "avaliacao", label: "Melhor avaliadas" },
  { key: "menor_preco", label: "Menor preço (Kitnet)" },
  { key: "maior_preco", label: "+ Caros" },
  { key: "az", label: "Ordem alfabética (A–Z)" },
  { key: "experiencia", label: "Mais experientes" },
];

const DIAS = ["seg", "ter", "qua", "qui", "sex", "sab", "dom"] as const;
const LETRAS = ["S", "T", "Q", "Q", "S", "S", "D"];

const UBATUBA_CENTER = { lat: -23.4336, lng: -45.0838 };

interface DiaristaListing extends DiaristaModalListing {
  sexo: string | null;
  minimoM2: number;
  location: { lat: number; lng: number } | null;
  materiais: string[];
  is_teste: boolean;
}

interface ClientAgendamentoItem {
  id: string;
  status: string;
  paymentStatus: string | null;
  repasseLiberado: boolean;
  data: string;
  hora: string;
  valorTotal: number;
  checkinPin: string | null;
  endereco: string;
  diaristaNome: string;
}

const AGENDAMENTO_STATUS_LABEL: Record<string, string> = {
  pending_confirm: "Aguardando confirmação",
  confirmed: "Confirmado",
  in_progress: "Em andamento",
  completed: "Concluído",
  paid: "Pago",
  refunded: "Estornado",
  cancelled_tomador: "Cancelado",
  cancelled_diarista: "Recusado",
};

const DiaristasBuscaPage = () => {
  const navigate = useNavigate();
  const user = useCurrentUser();
  const { canToggleTestMode, toggleEnabled, showTestRecords, toggleShowTestRecords } =
    useFounderTestMode(user?.email);
  const [activeTab, setActiveTab] = useState<"buscar" | "agendamentos">("buscar");
  const [sortMode, setSortMode] = useState<SortMode>("proximidade");
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [busca, setBusca] = useState("");
  const [diaristas, setDiaristas] = useState<DiaristaListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedDiaristaModal, setSelectedDiaristaModal] = useState<DiaristaModalListing | null>(null);
  const [postPaymentInfo, setPostPaymentInfo] = useState<DiaristaPostPaymentInfo | null>(null);
  const [myAgendamentos, setMyAgendamentos] = useState<ClientAgendamentoItem[]>([]);
  const [loadingAgendamentos, setLoadingAgendamentos] = useState(false);

  // Toggle chips liga/desliga (sem pílula "Todas")
  const [soMulheres, setSoMulheres] = useState(false);
  const [soKitProprio, setSoKitProprio] = useState(false);
  const [soPets, setSoPets] = useState(false);
  const [soAntecedentes, setSoAntecedentes] = useState(false);

  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number }>(UBATUBA_CENTER);
  const [userLocationLabel, setUserLocationLabel] = useState<string>("Ubatuba, SP");
  const [gpsStatus, setGpsStatus] = useState<"idle" | "loading" | "active" | "denied">("idle");
  const sortMenuRef = useRef<HTMLDivElement | null>(null);

  const requestUserGps = useCallback((silent = false) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGpsStatus("denied");
      if (!silent) toast.info("GPS não disponível neste dispositivo.");
      return;
    }
    setGpsStatus("loading");
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setUserCoords(coords);
        setGpsStatus("active");
        try {
          const addr = await reverseGeocode(coords.lat, coords.lng);
          if (addr) setUserLocationLabel(addr);
        } catch {
          // Keep fallback label
        }
      },
      () => {
        setGpsStatus("denied");
        if (!silent) toast.info("Permita o GPS para ordenar pela menor distância.");
      },
      { enableHighAccuracy: false, timeout: 6000, maximumAge: 120_000 },
    );
  }, []);

  useEffect(() => {
    requestUserGps(true);
  }, [requestUserGps]);

  useEffect(() => {
    if (!sortMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) {
        setSortMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [sortMenuOpen]);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const { data, error } = await supabase
          .from("diarista_perfis")
          .select("*")
          .eq("is_online", true)
          .eq("kyc_status", "approved");

        if (!active) return;
        if (error) {
          console.error("[DiaristasBuscaPage] Erro ao buscar diaristas:", error);
          setDiaristas([]);
          return;
        }

        const formatted: DiaristaListing[] = (data || [])
          .filter((d: any) => d.is_online === true && d.kyc_status === "approved")
          .map((d: any) => {
            const bairros =
              Array.isArray(d.bairros_atendimento) && d.bairros_atendimento.length > 0
                ? d.bairros_atendimento
                : typeof d.endereco === "string"
                  ? d.endereco
                      .split(",")
                      .map((s: string) => s.trim())
                      .filter(Boolean)
                  : [];
            const bairroPrincipal =
              bairros[0] || (typeof d.endereco === "string" && d.endereco.trim()) || "Ubatuba";
            const pricing = resolveDiaristaPricingFromProfile(d);
            return {
              uid: d.user_id,
              nome: d.nome || "Diarista UBT",
              telefone: d.telefone || d.whatsapp || null,
              sexo: d.sexo || d.gender || null,
              valorPorM2: Number(d.valor_por_m2) || 0,
              valorMinimo: Number(d.valor_minimo) || 0,
              valorKitnet: pricing.valorKitnet,
              valorAte1Quarto: pricing.valorAte1Quarto,
              valorAte2Quartos: pricing.valorAte2Quartos,
              valor3Quartos: pricing.valorAte3Quartos,
              valorQuartoExtra: pricing.valorQuartoExtra,
              adicionalLimpezaPesadaPct: pricing.adicionalLimpezaPesadaPct,
              taxaLevarProdutos: pricing.taxaLevarProdutos,
              minimoM2: Number(d.minimo_m2) || 40,
              rating: Number(d.rating) || 0,
              totalServicos: Number(d.total_servicos) || 0,
              bairro: bairroPrincipal,
              bairrosAtendimento: bairros,
              location: parseDiaristaLocation(d.location),
              materiais: Array.isArray(d.materiais) ? d.materiais : [],
              disponibilidade:
                d.disponibilidade && typeof d.disponibilidade === "object"
                  ? d.disponibilidade
                  : {},
              horariosPorDia:
                d.horarios_por_dia && typeof d.horarios_por_dia === "object"
                  ? d.horarios_por_dia
                  : undefined,
              isOnline: Boolean(d.is_online),
              anosExperiencia: d.anos_experiencia != null ? Number(d.anos_experiencia) : null,
              levaKitProprio: Boolean(d.leva_kit_proprio),
              atendePets: Boolean(d.atende_pets),
              antecedentesVerificado: Boolean(d.antecedentes_verificado),
              certificadoPhotoUrl: d.certificado_photo_url || null,
              meiCnpj: d.mei_cnpj || null,
              referenciasTexto: d.referencias_texto || null,
              is_teste: Boolean(d.is_teste),
            };
          });
        setDiaristas(formatted);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  const fetchMyAgendamentos = useCallback(async () => {
    if (!user?.uid) {
      setMyAgendamentos([]);
      return;
    }
    setLoadingAgendamentos(true);
    try {
      const { data, error } = await supabase
        .from("diarista_agendamentos")
        .select(
          "id, status, payment_status, repasse_liberado, data, hora, valor_total, checkin_pin, local, diarista_snapshot",
        )
        .eq("tomador_id", user.uid)
        .order("created_at", { ascending: false })
        .limit(30);
      if (error) throw error;
      const mapped: ClientAgendamentoItem[] = (data || []).map((row: any) => {
        const loc =
          typeof row.local === "string"
            ? (() => {
                try {
                  return JSON.parse(row.local);
                } catch {
                  return { endereco: row.local };
                }
              })()
            : row.local || {};
        const snap = (row.diarista_snapshot || {}) as Record<string, any>;
        return {
          id: row.id,
          status: row.status || "pending_confirm",
          paymentStatus: row.payment_status || null,
          repasseLiberado: Boolean(row.repasse_liberado),
          data: row.data || "",
          hora: row.hora || "",
          valorTotal: Number(row.valor_total || 0),
          checkinPin: row.checkin_pin || null,
          endereco: loc.endereco || "Ubatuba, SP",
          diaristaNome: snap.nome || "Diarista UBT",
        };
      });
      setMyAgendamentos(mapped);
    } catch (err) {
      console.error("[DiaristasBuscaPage] Erro ao buscar agendamentos:", err);
      setMyAgendamentos([]);
    } finally {
      setLoadingAgendamentos(false);
    }
  }, [user?.uid]);

  useEffect(() => {
    if (activeTab === "agendamentos") {
      fetchMyAgendamentos();
    }
  }, [activeTab, fetchMyAgendamentos]);

  const isTomadoraMulher = String(user?.sexo || "").toLowerCase() === "feminino";
  const hasActiveToggleFilters = soMulheres || soKitProprio || soPets || soAntecedentes;

  const matchesSearch = useCallback(
    (d: DiaristaListing) => {
      if (!busca.trim()) return true;
      const q = busca.trim().toLowerCase();
      return (
        d.nome.toLowerCase().includes(q) ||
        d.bairro.toLowerCase().includes(q) ||
        d.bairrosAtendimento.some((b) => b.toLowerCase().includes(q))
      );
    },
    [busca],
  );

  const testDiaristasCount = useMemo(
    () => diaristas.filter((d) => d.is_teste).length,
    [diaristas],
  );

  const filtered = useMemo(() => {
    const base = diaristas.filter((d) => {
      if (!showTestRecords && d.is_teste) return false;
      if (soMulheres && String(d.sexo || "").toLowerCase() !== "feminino") return false;
      if (soKitProprio && !d.levaKitProprio) return false;
      if (soPets && !d.atendePets) return false;
      if (soAntecedentes && !d.antecedentesVerificado) return false;
      return matchesSearch(d);
    });

    return [...base].sort((a, b) => {
      if (sortMode === "online") {
        if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
        return b.rating - a.rating;
      }
      if (sortMode === "avaliacao") return b.rating - a.rating || b.totalServicos - a.totalServicos;
      if (sortMode === "menor_preco") return a.valorKitnet - b.valorKitnet;
      if (sortMode === "maior_preco") return b.valorKitnet - a.valorKitnet;
      if (sortMode === "az") return a.nome.localeCompare(b.nome, "pt-BR");
      if (sortMode === "experiencia") return (b.anosExperiencia || 0) - (a.anosExperiencia || 0);
      if (a.location && b.location) {
        const distA = haversineKm(userCoords.lat, userCoords.lng, a.location.lat, a.location.lng);
        const distB = haversineKm(userCoords.lat, userCoords.lng, b.location.lat, b.location.lng);
        return distA - distB;
      }
      return b.rating - a.rating;
    });
  }, [
    diaristas,
    showTestRecords,
    soMulheres,
    soKitProprio,
    soPets,
    soAntecedentes,
    matchesSearch,
    sortMode,
    userCoords,
  ]);

  // Auto-resgate: se busca tem resultados no catálogo geral mas os chips esconderam
  const rescuedCount = useMemo(() => {
    if (!busca.trim() || filtered.length > 0 || !hasActiveToggleFilters) return 0;
    return diaristas.filter(matchesSearch).length;
  }, [busca, filtered.length, hasActiveToggleFilters, diaristas, matchesSearch]);

  const clearToggleFilters = () => {
    setSoMulheres(false);
    setSoKitProprio(false);
    setSoPets(false);
    setSoAntecedentes(false);
  };

  const activeSortLabel = SORT_OPTIONS.find((o) => o.key === sortMode)?.label ?? "Ordenar";

  return (
    <div className="min-h-[100svh] bg-[#09090B] text-white pb-28">
      <header className="px-5 pt-5 pb-3 flex items-center gap-3">
        <button
          type="button"
          onClick={() => navigate("/app/home")}
          aria-label="Voltar"
          className="w-10 h-10 rounded-xl bg-[#121215] border border-zinc-800 flex items-center justify-center text-white hover:border-zinc-700 cursor-pointer shrink-0"
        >
          <ArrowLeft size={20} />
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="font-display text-xl font-extrabold text-white m-0 leading-tight">
            Diaristas
          </h1>
          <button
            type="button"
            onClick={() => requestUserGps(false)}
            data-testid="diaristas-gps-btn"
            className="mt-0.5 inline-flex items-center gap-1.5 text-left bg-transparent border-0 p-0 cursor-pointer max-w-full"
          >
            {gpsStatus === "loading" ? (
              <Loader2 size={12} className="text-[#00E676] animate-spin shrink-0" />
            ) : gpsStatus === "denied" ? (
              <Crosshair size={12} className="text-amber-400 shrink-0" />
            ) : (
              <MapPin size={12} className="text-[#00E676] shrink-0" />
            )}
            <span
              className={`text-xs truncate ${
                gpsStatus === "denied"
                  ? "text-amber-300 font-semibold underline"
                  : "text-zinc-400"
              }`}
            >
              {gpsStatus === "denied" ? "Ative o GPS · Ubatuba, SP" : userLocationLabel}
            </span>
          </button>
        </div>

        {/* Botão Ordenar */}
        <div className="relative shrink-0" ref={sortMenuRef}>
          <button
            type="button"
            data-testid="diaristas-sort-btn"
            onClick={() => setSortMenuOpen((o) => !o)}
            className={`inline-flex items-center gap-1.5 h-10 px-3 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
              sortMode !== "proximidade"
                ? "bg-amber-400 text-zinc-950 border-amber-300"
                : "bg-[#121215] text-zinc-200 border-zinc-800 hover:border-zinc-700"
            }`}
          >
            <ArrowUpDown size={14} />
            <span>Ordenar</span>
          </button>
          {sortMenuOpen && (
            <div
              data-testid="diaristas-sort-popover"
              className="absolute right-0 mt-2 w-56 rounded-2xl bg-[#121215] border border-zinc-800 shadow-2xl p-1.5 z-50"
            >
              <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-zinc-500 m-0">
                Ordenar profissionais
              </p>
              {SORT_OPTIONS.map((opt) => {
                const selected = sortMode === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      setSortMode(opt.key);
                      setSortMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-semibold text-left border-0 cursor-pointer transition-colors ${
                      selected
                        ? "bg-[#00E676]/15 text-[#00E676]"
                        : "bg-transparent text-zinc-200 hover:bg-zinc-800/70"
                    }`}
                  >
                    <span>{opt.label}</span>
                    {selected && <Check size={14} />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </header>

      {canToggleTestMode && (
        <div className="px-5 mb-2">
          <FounderStorefrontTestToggle
            visible={canToggleTestMode}
            enabled={toggleEnabled}
            onToggle={toggleShowTestRecords}
            label="Modo Teste: Mostrar lojas de teste"
            testCount={testDiaristasCount}
          />
        </div>
      )}

      {/* Abas superiores: Diaristas | Meus Agendamentos */}
      <div className="px-5 mb-3">
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#121215] border border-zinc-800">
          <button
            type="button"
            data-testid="diaristas-tab-buscar"
            onClick={() => setActiveTab("buscar")}
            className={`py-2.5 px-3 rounded-xl text-xs font-extrabold border-0 cursor-pointer transition-all ${
              activeTab === "buscar"
                ? "bg-[#00E676] text-[#09090B] shadow"
                : "bg-transparent text-zinc-400 hover:text-white"
            }`}
          >
            Diaristas
          </button>
          <button
            type="button"
            data-testid="diaristas-tab-agendamentos"
            onClick={() => setActiveTab("agendamentos")}
            className={`py-2.5 px-3 rounded-xl text-xs font-extrabold border-0 cursor-pointer transition-all flex items-center justify-center gap-1.5 ${
              activeTab === "agendamentos"
                ? "bg-[#00E676] text-[#09090B] shadow"
                : "bg-transparent text-zinc-400 hover:text-white"
            }`}
          >
            <Calendar size={13} />
            Meus Agendamentos
            {myAgendamentos.length > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                  activeTab === "agendamentos"
                    ? "bg-[#09090B]/20 text-[#09090B]"
                    : "bg-zinc-800 text-zinc-200"
                }`}
              >
                {myAgendamentos.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {activeTab === "agendamentos" ? (
        <div data-testid="diaristas-meus-agendamentos-panel" className="px-5 mt-2 space-y-3">
          {loadingAgendamentos ? (
            <div className="text-center py-12">
              <Loader2 size={26} className="text-[#00E676] animate-spin mx-auto mb-2" />
              <p className="text-xs text-zinc-400 m-0">Carregando seus agendamentos...</p>
            </div>
          ) : myAgendamentos.length === 0 ? (
            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 text-center space-y-2">
              <Calendar size={34} className="text-zinc-600 mx-auto" />
              <p className="font-display text-sm font-bold text-white m-0">
                Você ainda não possui agendamentos de diarista.
              </p>
              <p className="text-xs text-zinc-400 m-0">
                Escolha uma profissional na aba Diaristas e contrate em poucos cliques com proteção via PIN.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab("buscar")}
                className="mt-2 px-4 py-2 rounded-xl bg-[#00E676] text-[#09090B] text-xs font-extrabold border-0 cursor-pointer"
              >
                Ver diaristas disponíveis
              </button>
            </div>
          ) : (
            myAgendamentos.map((ag) => {
              const isHeld = ag.paymentStatus === "paid_held" && !ag.repasseLiberado;
              const isReleased = ag.repasseLiberado || ag.status === "paid";
              const showPin =
                Boolean(ag.checkinPin) &&
                !ag.repasseLiberado &&
                (ag.status === "confirmed" || (ag.status === "pending_confirm" && isHeld));
              const dateText = ag.data
                ? new Date(`${ag.data}T12:00:00`).toLocaleDateString("pt-BR")
                : "";
              return (
                <div
                  key={ag.id}
                  data-testid={`diarista-agendamento-item-${ag.id}`}
                  onClick={() => navigate(`/app/diaristas/agendamento/${ag.id}`)}
                  className="rounded-2xl bg-[#121215] border border-zinc-800 hover:border-[#00E676]/50 p-4 space-y-2.5 cursor-pointer transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-display text-sm font-extrabold text-white m-0">
                        {ag.diaristaNome}
                      </p>
                      <p className="text-xs text-zinc-400 mt-0.5 mb-0 flex items-center gap-1.5">
                        <Clock size={12} className="text-[#00E676]" />
                        {dateText} às {ag.hora.slice(0, 5)}
                      </p>
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-700 text-[10px] font-bold text-zinc-200 shrink-0">
                      {AGENDAMENTO_STATUS_LABEL[ag.status] || ag.status}
                    </span>
                  </div>

                  <p className="text-xs text-zinc-400 m-0 flex items-start gap-1.5">
                    <MapPin size={12} className="text-zinc-500 shrink-0 mt-0.5" />
                    <span className="line-clamp-2">{ag.endereco}</span>
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-800/80">
                    <span className="font-display text-sm font-extrabold text-[#00E676]">
                      {formatBrlDiarista(ag.valorTotal)}
                    </span>
                    {isHeld ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-400/40 text-[10px] font-extrabold text-amber-300">
                        <Lock size={11} /> 🔒 Pagamento retido · PIN
                      </span>
                    ) : isReleased ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#00E676]/15 border border-[#00E676]/40 text-[10px] font-extrabold text-[#00E676]">
                        <CheckCircle2 size={11} /> ✅ Liberado no check-in
                      </span>
                    ) : null}
                  </div>

                  {showPin && ag.checkinPin && (
                    <div className="rounded-xl bg-amber-500/10 border border-amber-400/35 px-3 py-2 flex items-center justify-between">
                      <span className="text-[11px] font-bold text-amber-200 flex items-center gap-1.5">
                        <KeyRound size={13} /> PIN de Check-in:
                      </span>
                      <span className="font-mono text-base font-black tracking-[0.25em] text-amber-300">
                        {ag.checkinPin}
                      </span>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      ) : (
        <>

      {/* Busca destacada com foco esmeralda */}
      <div className="px-5 mt-1">
        <div className="flex items-center gap-2.5 bg-[#121215] border border-zinc-800 focus-within:border-[#00E676] focus-within:ring-2 focus-within:ring-[#00E676]/25 rounded-2xl h-12 px-3.5 transition-all">
          <Search size={16} className="text-zinc-400 shrink-0" />
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por nome ou bairro em Ubatuba..."
            aria-label="Buscar por nome ou bairro"
            className="flex-1 bg-transparent border-0 outline-none text-sm text-white placeholder:text-zinc-500"
          />
          {busca.trim() && (
            <button
              type="button"
              onClick={() => setBusca("")}
              aria-label="Limpar busca"
              className="w-6 h-6 rounded-full bg-zinc-800 text-zinc-300 flex items-center justify-center border-0 cursor-pointer"
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      {/* Chips liga/desliga (sem pílula "Todas" e sem scrollbar cinza) */}
      <div className="px-5 mt-3 flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        <button
          type="button"
          aria-pressed={soKitProprio}
          onClick={() => setSoKitProprio((v) => !v)}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold shrink-0 border cursor-pointer transition-all ${
            soKitProprio
              ? "bg-[#00E676] text-zinc-950 border-[#00E676]"
              : "bg-[#121215] text-zinc-300 border-zinc-800 hover:border-zinc-700"
          }`}
        >
          <SprayCan size={13} />
          <span>Leva produtos</span>
        </button>

        <button
          type="button"
          aria-pressed={soPets}
          onClick={() => setSoPets((v) => !v)}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold shrink-0 border cursor-pointer transition-all ${
            soPets
              ? "bg-[#00E676] text-zinc-950 border-[#00E676]"
              : "bg-[#121215] text-zinc-300 border-zinc-800 hover:border-zinc-700"
          }`}
        >
          <PawPrint size={13} />
          <span>Aceita pets</span>
        </button>

        <button
          type="button"
          aria-pressed={soAntecedentes}
          onClick={() => setSoAntecedentes((v) => !v)}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold shrink-0 border cursor-pointer transition-all ${
            soAntecedentes
              ? "bg-[#00E676] text-zinc-950 border-[#00E676]"
              : "bg-[#121215] text-zinc-300 border-zinc-800 hover:border-zinc-700"
          }`}
        >
          <ShieldCheck size={13} />
          <span>Antecedentes</span>
        </button>

        {isTomadoraMulher && (
          <button
            type="button"
            role="switch"
            aria-checked={soMulheres}
            onClick={() => setSoMulheres((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold shrink-0 border cursor-pointer transition-all ${
              soMulheres
                ? "bg-amber-400 text-zinc-950 border-amber-300"
                : "bg-[#121215] text-zinc-300 border-zinc-800 hover:border-zinc-700"
            }`}
          >
            <span>👩 Mostrar só mulheres</span>
          </button>
        )}
      </div>

      {/* Subheader contagem + ordenação ativa */}
      {!loading && diaristas.length > 0 && (
        <div className="px-5 mt-2 flex items-center justify-between text-[11px] text-zinc-500">
          <span>
            {filtered.length}{" "}
            {filtered.length === 1 ? "profissional disponível" : "profissionais disponíveis"}
          </span>
          <span className="text-zinc-400">{activeSortLabel}</span>
        </div>
      )}

      {/* Auto-resgate da busca */}
      {!loading && rescuedCount > 0 && (
        <div className="mx-5 mt-3 rounded-2xl bg-amber-500/10 border border-amber-400/35 p-3.5 flex items-center justify-between gap-3">
          <p className="text-xs text-amber-200 m-0">
            Encontramos <strong>{rescuedCount}</strong> profissional(is) para "{busca.trim()}" fora dos filtros ativos.
          </p>
          <button
            type="button"
            onClick={clearToggleFilters}
            className="px-3 py-1.5 rounded-xl bg-amber-400 text-zinc-950 text-xs font-extrabold border-0 cursor-pointer shrink-0"
          >
            Mostrar
          </button>
        </div>
      )}

      {/* Lista */}
      <div className="px-5 mt-3 flex flex-col gap-3">
        {loading && (
          <div className="text-center mt-12">
            <Loader2 size={28} className="text-[#00E676] animate-spin mx-auto mb-2" />
            <p className="text-sm text-zinc-400 m-0">Buscando diaristas disponíveis...</p>
          </div>
        )}

        {!loading && filtered.length === 0 && (
          <div className="text-center mt-14 px-4">
            <Sparkles size={40} className="text-zinc-700 mx-auto" />
            <p className="font-display text-base font-bold text-white mt-3 mb-1">
              Nenhuma diarista encontrada.
            </p>
            <p className="text-xs text-zinc-400 m-0">
              Tente outro filtro ou aguarde profissionais ficarem online.
            </p>
            {hasActiveToggleFilters && (
              <button
                type="button"
                onClick={clearToggleFilters}
                className="mt-4 px-4 py-2 rounded-xl bg-[#00E676] text-zinc-950 text-xs font-extrabold border-0 cursor-pointer"
              >
                Limpar filtros
              </button>
            )}
          </div>
        )}

        {!loading &&
          filtered.map((d) => {
            const distKm = d.location
              ? haversineKm(userCoords.lat, userCoords.lng, d.location.lat, d.location.lng)
              : null;
            const distText = distKm !== null && Number.isFinite(distKm) ? formatDist(distKm) : null;

            return (
              <div
                key={d.uid}
                onClick={() => navigate(`/app/diaristas/${d.uid}`)}
                className="bg-[#121215] border border-zinc-800 hover:border-[#00E676]/50 rounded-2xl p-4 cursor-pointer transition-colors"
              >
                <div className="flex gap-3 items-start">
                  <div className="w-13 h-13 rounded-full bg-[#00E676]/15 border-2 border-[#00E676]/35 flex items-center justify-center shrink-0">
                    <span className="font-display text-lg font-extrabold text-[#00E676]">
                      {d.nome
                        .split(" ")
                        .map((n) => n[0])
                        .slice(0, 2)
                        .join("")
                        .toUpperCase()}
                    </span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-display text-base font-bold text-white leading-snug">
                          {d.nome}
                        </span>
                        {d.is_teste && <StoreTestBadge />}
                      </div>
                      {String(d.sexo || "").toLowerCase() === "feminino" && (
                        <span className="bg-purple-500/15 border border-purple-500/30 rounded-full px-2 py-0.5 text-[10px] font-semibold text-purple-300 shrink-0">
                          👩 Feminino
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-zinc-400 mt-0.5 mb-0">
                      {d.bairro}
                      {distText ? ` · ${distText}` : ""}
                    </p>
                    <div className="flex items-center gap-1.5 mt-1">
                      {d.totalServicos > 0 || d.rating > 0 ? (
                        <>
                          <Star size={12} className="text-amber-400 fill-amber-400" />
                          <span className="text-xs font-bold text-white">
                            {d.rating > 0 ? d.rating.toFixed(1) : "Novo"}
                          </span>
                          <span className="text-[11px] text-zinc-500">
                            ({d.totalServicos} {d.totalServicos === 1 ? "serviço" : "serviços"})
                          </span>
                        </>
                      ) : (
                        <span className="text-[11px] text-zinc-400">
                          Nova profissional verificada
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="mt-2.5">
                  <DiaristaTrustBadges
                    compact
                    info={{
                      anosExperiencia: d.anosExperiencia,
                      levaKitProprio: d.levaKitProprio,
                      atendePets: d.atendePets,
                      antecedentesVerificado: d.antecedentesVerificado,
                      certificadoPhotoUrl: d.certificadoPhotoUrl,
                      meiCnpj: d.meiCnpj,
                      bairrosAtendimento: d.bairrosAtendimento,
                    }}
                  />
                </div>

                <div className="flex items-center justify-between gap-2 mt-3 pt-3 border-t border-zinc-800/80">
                  <div>
                    <span className="font-display text-sm font-extrabold text-[#00E676]">
                      A partir de {formatBrlDiarista(d.valorKitnet)}
                    </span>
                    <span className="text-[11px] text-zinc-500 ml-1.5">
                      (Kitnet · até {formatBrlDiarista(d.valor3Quartos)})
                    </span>
                  </div>
                  <div className="flex gap-1 shrink-0">
                    {DIAS.map((dia, i) => {
                      const ok = Boolean(d.disponibilidade[dia]);
                      return (
                        <div
                          key={dia}
                          className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
                            ok
                              ? "bg-[#00E676]/20 text-[#00E676]"
                              : "bg-white/[0.04] text-zinc-600"
                          }`}
                        >
                          {LETRAS[i]}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    data-testid="diarista-card-contratar-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedDiaristaModal(d);
                    }}
                    className="w-full py-2.5 px-4 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] font-display text-xs font-black border-0 cursor-pointer transition-colors"
                  >
                    Contratar {d.nome.split(" ")[0]}
                  </button>
                </div>
              </div>
            );
          })}
      </div>
        </>
      )}

      <DiaristaContratacaoModal
        diarista={selectedDiaristaModal}
        onClose={() => setSelectedDiaristaModal(null)}
        onPaymentComplete={(info) => {
          setSelectedDiaristaModal(null);
          setPostPaymentInfo(info);
          fetchMyAgendamentos();
        }}
      />

      <DiaristaPostPaymentModal
        info={postPaymentInfo}
        onClose={() => setPostPaymentInfo(null)}
        onGoToAgendamentos={(agendamentoId) => {
          setPostPaymentInfo(null);
          setActiveTab("agendamentos");
          fetchMyAgendamentos();
          if (agendamentoId) {
            navigate(`/app/diaristas/agendamento/${agendamentoId}`);
          }
        }}
      />
    </div>
  );
};

export default DiaristasBuscaPage;
