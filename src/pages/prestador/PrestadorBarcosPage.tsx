import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Anchor,
  ArrowLeft,
  CheckCircle2,
  CloudRain,
  Compass,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileText,
  KeyRound,
  Loader2,
  MapPin,
  MessageCircle,
  Navigation,
  Package,
  Plus,
  Printer,
  Radio,
  Receipt,
  RefreshCw,
  Route,
  ShieldCheck,
  Ship,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useGeolocation } from "@/hooks/useGeolocation";
import { useActivePlatformSplit } from "@/hooks/useActivePlatformSplit";
import { SplitBrutoLiquidoInputs } from "@/components/SplitBrutoLiquidoInputs";
import { HmlHeaderAvatarButton } from "@/components/hml/HmlHeaderAvatarButton";
import { ProviderKycDocumentsCard } from "@/components/provider/ProviderKycDocumentsCard";
import {
  formatBrlInputValue,
  parseBrlNumberInput,
  roundCurrency2,
} from "@/lib/splitPriceCalculator";
import {
  BARCO_ITENS_INCLUSOS_OPTIONS,
  BARCO_KYC_DOC_DEFINITIONS,
  BARCO_KYC_NON_RESTRICTIVE_NOTICE,
  BARCO_KYC_STATUS_LABELS,
  BARCO_MODALIDADE_ATIVA_LABELS,
  BARCO_RESERVA_STATUS_LABELS,
  BARCO_TIPO_SERVICO_LABELS,
  BOAT_TYPES,
  DEFAULT_BARCO_ADVANCE_HOURS,
  DEFAULT_BARCO_CANCELLATION_POLICY,
  DIAS_SEMANA_BARCOS,
  HABILITACAO_OPTIONS,
  UBATUBA_BOARDING_POINTS,
  calculateBarcoBookingPrice,
  evaluatePasseioQuorum,
  formatBarcoBrl,
  formatBarcoCancellationPolicySummary,
  formatBoatGpsStatus,
  getBoatTypeEmoji,
  isBarcoPaymentConfirmed,
  isBarcoPaymentHeld,
  normalizeBarcoKycDocsStatus,
  type BarcoEmbarcacaoRow,
  type BarcoKycDocKey,
  type BarcoKycDocsStatusMap,
  type BarcoModalidadeAtiva,
  type BarcoReservaRow,
  type BarcoRotaTarifaRow,
  type BarcoRoteiroCombo,
  type BarcoRoteiroRow,
  type BarcoTipoKey,
} from "@/lib/barcosCatalog";
import {
  buildOrderReceiptText,
  buildOrderReceiptWhatsAppUrl,
  downloadOrderReceiptTextFile,
  type ExtratoNfseInfo,
  type ExtratoReceiptOrder,
} from "@/lib/establishmentReceipt";

type SellerTabKey = "operacao" | "roteiros" | "rotas" | "kyc" | "extrato";
type OpsSubFilter = "hoje" | "proximos" | "taxi_boat" | "encomenda" | "finalizados";

interface ComboFormRow {
  id: string;
  nome: string;
  qtd_passageiros: string;
  preco_bruto: string;
  descricao: string;
  ativo: boolean;
}

interface EnrichedReserva extends BarcoReservaRow {
  customer_name?: string | null;
  customer_phone?: string | null;
  roteiro_titulo?: string | null;
  nfse?: ExtratoNfseInfo | null;
}

const OPS_FILTERS: ReadonlyArray<{ key: OpsSubFilter; label: string }> = [
  { key: "hoje", label: "Hoje" },
  { key: "proximos", label: "Próximos" },
  { key: "taxi_boat", label: "Táxi Boat" },
  { key: "encomenda", label: "Encomendas" },
  { key: "finalizados", label: "Finalizados" },
];

const MODALIDADE_OPTIONS: ReadonlyArray<{ key: BarcoModalidadeAtiva; label: string }> = [
  { key: "disponivel", label: "Disponível" },
  { key: "passeio", label: "Em Passeio" },
  { key: "taxi_boat", label: "Táxi Boat" },
  { key: "encomenda", label: "Encomenda" },
];

function todayIsoBr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export default function PrestadorBarcosPage() {
  const navigate = useNavigate();
  const currentUser = useCurrentUser();
  const split = useActivePlatformSplit();

  const [activeTab, setActiveTab] = useState<SellerTabKey>("operacao");
  const [opsFilter, setOpsFilter] = useState<OpsSubFilter>("hoje");
  const [loading, setLoading] = useState(true);
  const [uid, setUid] = useState<string>("");

  const [boats, setBoats] = useState<BarcoEmbarcacaoRow[]>([]);
  const [selectedBoatId, setSelectedBoatId] = useState<string>("");
  const [routes, setRoutes] = useState<BarcoRoteiroRow[]>([]);
  const [rotasTarifas, setRotasTarifas] = useState<BarcoRotaTarifaRow[]>([]);
  const [bookings, setBookings] = useState<EnrichedReserva[]>([]);

  // GPS + Wake Lock
  const [isOnlineLocal, setIsOnlineLocal] = useState(false);
  const [modalidadeAtiva, setModalidadeAtiva] = useState<BarcoModalidadeAtiva>("disponivel");
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [lastGpsSentAt, setLastGpsSentAt] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const wakeLockRef = useRef<any>(null);
  const lastGpsPushRef = useRef<number>(0);

  // GPS limpo SEM reverseGeocode (evita flood Nominatim durante navegação)
  const geo = useGeolocation(isOnlineLocal, { skipReverseGeocode: true });

  // Form Embarcação & KYC Náutico
  const [creatingNewBoat, setCreatingNewBoat] = useState(false);
  const [boatNome, setBoatNome] = useState("");
  const [boatTipo, setBoatTipo] = useState<BarcoTipoKey>("lancha");
  const [boatMinPax, setBoatMinPax] = useState("2");
  const [boatMaxPax, setBoatMaxPax] = useState("10");
  const [boatInscricao, setBoatInscricao] = useState("");
  const [boatHabilitacao, setBoatHabilitacao] = useState<string>(HABILITACAO_OPTIONS[0]);
  const [boatPonto, setBoatPonto] = useState<string>(UBATUBA_BOARDING_POINTS[0].nome);
  const [boatPontoLivre, setBoatPontoLivre] = useState("");
  const [boatEnderecoEmbarque, setBoatEnderecoEmbarque] = useState("");
  const [boatContatoConfirmacao, setBoatContatoConfirmacao] = useState("");
  const [boatDocEmbarcacao, setBoatDocEmbarcacao] = useState("");
  const [boatDocHabilitacao, setBoatDocHabilitacao] = useState("");
  const [boatFotos, setBoatFotos] = useState<string[]>([]);
  const [boatAceitaPasseio, setBoatAceitaPasseio] = useState(true);
  const [boatAceitaTaxi, setBoatAceitaTaxi] = useState(false);
  const [boatAceitaEncomenda, setBoatAceitaEncomenda] = useState(false);
  const [boatTarifaTaxi, setBoatTarifaTaxi] = useState("120,00");
  const [boatTarifaEncomenda, setBoatTarifaEncomenda] = useState("60,00");
  // Regras configuráveis (Antecedência & Cancelamento) + 5 docs não restritivos
  const [boatAdvanceHours, setBoatAdvanceHours] = useState(String(DEFAULT_BARCO_ADVANCE_HOURS));
  const [boatCancelFullHours, setBoatCancelFullHours] = useState(
    String(DEFAULT_BARCO_CANCELLATION_POLICY.cancelFullHours),
  );
  const [boatCancelPartialHours, setBoatCancelPartialHours] = useState(
    String(DEFAULT_BARCO_CANCELLATION_POLICY.cancelPartialHours),
  );
  const [boatCancelPartialPct, setBoatCancelPartialPct] = useState(
    String(DEFAULT_BARCO_CANCELLATION_POLICY.cancelPartialPct),
  );
  const [boatKycDocs, setBoatKycDocs] = useState<
    Record<BarcoKycDocKey, { url: string | null; nao_possui: boolean }>
  >(() => normalizeBarcoKycDocsStatus(null));
  const [savingBoat, setSavingBoat] = useState(false);
  const [uploadingField, setUploadingField] = useState<string | null>(null);

  // Modal Roteiro CRUD
  const [routeModalOpen, setRouteModalOpen] = useState(false);
  const [editingRouteId, setEditingRouteId] = useState<string | null>(null);
  const [routeTitulo, setRouteTitulo] = useState("");
  const [routeDescricao, setRouteDescricao] = useState("");
  const [routePonto, setRoutePonto] = useState<string>(UBATUBA_BOARDING_POINTS[0].nome);
  const [routeParadasText, setRouteParadasText] = useState("");
  const [routeItensInclusos, setRouteItensInclusos] = useState<string[]>([
    "Coletes inclusos",
    "Cooler com gelo",
  ]);
  const [routeDuracao, setRouteDuracao] = useState("240");
  const [routeHorarios, setRouteHorarios] = useState("09:00, 13:30");
  const [routeDias, setRouteDias] = useState<string[]>(["sex", "sab", "dom"]);
  const [routeMinPax, setRouteMinPax] = useState("4");
  const [routeMaxPax, setRouteMaxPax] = useState("12");
  const [routeAceitaIndiv, setRouteAceitaIndiv] = useState(true);
  const [routePrecoIndiv, setRoutePrecoIndiv] = useState("150,00");
  const [routeAceitaGrupo, setRouteAceitaGrupo] = useState(true);
  const [routePrecoGrupo, setRoutePrecoGrupo] = useState("1200,00");
  const [routeCombos, setRouteCombos] = useState<ComboFormRow[]>([]);
  const [savingRoute, setSavingRoute] = useState(false);
  const [deleteRouteTarget, setDeleteRouteTarget] = useState<BarcoRoteiroRow | null>(null);

  // Modal Rota/Tarifa CRUD (Táxi Boat & Encomendas)
  const [rotaTarifaModalOpen, setRotaTarifaModalOpen] = useState(false);
  const [editingRotaTarifaId, setEditingRotaTarifaId] = useState<string | null>(null);
  const [rtOrigem, setRtOrigem] = useState<string>(UBATUBA_BOARDING_POINTS[0].nome);
  const [rtDestino, setRtDestino] = useState("Ilha Anchieta");
  const [rtTempoMin, setRtTempoMin] = useState("25");
  const [rtAceitaTaxi, setRtAceitaTaxi] = useState(true);
  const [rtPrecoTaxi, setRtPrecoTaxi] = useState("180,00");
  const [rtAceitaEnc, setRtAceitaEnc] = useState(true);
  const [rtPrecoEnc, setRtPrecoEnc] = useState("65,00");
  const [rtObs, setRtObs] = useState("");
  const [savingRotaTarifa, setSavingRotaTarifa] = useState(false);
  const [deleteRotaTarifaTarget, setDeleteRotaTarifaTarget] = useState<BarcoRotaTarifaRow | null>(null);

  // Modais de Quórum & Mau Tempo + Preview de Foto de Encomenda
  const [quorumActionModal, setQuorumActionModal] = useState<{
    booking: EnrichedReserva;
    mode: "proceed" | "cancel";
  } | null>(null);
  const [weatherModalBooking, setWeatherModalBooking] = useState<EnrichedReserva | null>(null);
  const [weatherMotivo, setWeatherMotivo] = useState("Aviso de ressaca / chuva forte / Marinha");
  const [processingOpsDecision, setProcessingOpsDecision] = useState(false);
  const [previewPhotoUrl, setPreviewPhotoUrl] = useState<string | null>(null);

  // Modal PIN Conclusão
  const [pinModalBooking, setPinModalBooking] = useState<EnrichedReserva | null>(null);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinSubmitting, setPinSubmitting] = useState(false);

  // Modal Recibo
  const [receiptBooking, setReceiptBooking] = useState<EnrichedReserva | null>(null);
  const [nfseOpeningId, setNfseOpeningId] = useState<string | null>(null);

  const selectedBoat = useMemo(
    () => boats.find((b) => b.id === selectedBoatId) ?? boats[0] ?? null,
    [boats, selectedBoatId],
  );

  const syncBoatForm = useCallback((boat: BarcoEmbarcacaoRow | null) => {
    if (!boat) {
      setBoatNome("");
      setBoatTipo("lancha");
      setBoatMinPax("2");
      setBoatMaxPax("10");
      setBoatInscricao("");
      setBoatHabilitacao(HABILITACAO_OPTIONS[0]);
      setBoatPonto(UBATUBA_BOARDING_POINTS[0].nome);
      setBoatPontoLivre("");
      setBoatEnderecoEmbarque("");
      setBoatContatoConfirmacao("");
      setBoatDocEmbarcacao("");
      setBoatDocHabilitacao("");
      setBoatFotos([]);
      setBoatAceitaPasseio(true);
      setBoatAceitaTaxi(false);
      setBoatAceitaEncomenda(false);
      setBoatTarifaTaxi("120,00");
      setBoatTarifaEncomenda("60,00");
      setBoatAdvanceHours(String(DEFAULT_BARCO_ADVANCE_HOURS));
      setBoatCancelFullHours(String(DEFAULT_BARCO_CANCELLATION_POLICY.cancelFullHours));
      setBoatCancelPartialHours(String(DEFAULT_BARCO_CANCELLATION_POLICY.cancelPartialHours));
      setBoatCancelPartialPct(String(DEFAULT_BARCO_CANCELLATION_POLICY.cancelPartialPct));
      setBoatKycDocs(normalizeBarcoKycDocsStatus(null));
      return;
    }
    setBoatNome(boat.nome_embarcacao || "");
    setBoatTipo(boat.tipo_embarcacao || "lancha");
    setBoatMinPax(String(boat.capacidade_min_passageiros ?? 2));
    setBoatMaxPax(String(boat.capacidade_max_passageiros ?? 10));
    setBoatInscricao(boat.inscricao_capitania || "");
    setBoatHabilitacao(boat.categoria_habilitacao || HABILITACAO_OPTIONS[0]);
    const isOfficialPier = UBATUBA_BOARDING_POINTS.some(
      (p) => p.nome.toLowerCase() === String(boat.ponto_embarque_principal || "").toLowerCase(),
    );
    setBoatPonto(isOfficialPier ? String(boat.ponto_embarque_principal) : "__custom__");
    setBoatPontoLivre(isOfficialPier ? "" : String(boat.ponto_embarque_principal || ""));
    setBoatEnderecoEmbarque(boat.endereco_embarque || "");
    setBoatContatoConfirmacao(boat.contato_confirmacao || "");
    setBoatDocEmbarcacao(boat.documento_embarcacao_url || "");
    setBoatDocHabilitacao(boat.documento_habilitacao_url || "");
    setBoatFotos(Array.isArray(boat.fotos_embarcacao) ? boat.fotos_embarcacao : []);
    setBoatAceitaPasseio(Boolean(boat.aceita_passeio));
    setBoatAceitaTaxi(Boolean(boat.aceita_taxi_boat));
    setBoatAceitaEncomenda(Boolean(boat.aceita_encomenda));
    setBoatTarifaTaxi(
      boat.tarifa_base_taxi_boat ? formatBrlInputValue(boat.tarifa_base_taxi_boat) : "120,00",
    );
    setBoatTarifaEncomenda(
      boat.tarifa_base_encomenda ? formatBrlInputValue(boat.tarifa_base_encomenda) : "60,00",
    );
    setBoatAdvanceHours(String(boat.prazo_antecedencia_horas ?? DEFAULT_BARCO_ADVANCE_HOURS));
    setBoatCancelFullHours(
      String(boat.cancel_full_hours ?? DEFAULT_BARCO_CANCELLATION_POLICY.cancelFullHours),
    );
    setBoatCancelPartialHours(
      String(boat.cancel_partial_hours ?? DEFAULT_BARCO_CANCELLATION_POLICY.cancelPartialHours),
    );
    setBoatCancelPartialPct(
      String(boat.cancel_partial_pct ?? DEFAULT_BARCO_CANCELLATION_POLICY.cancelPartialPct),
    );
    setBoatKycDocs(normalizeBarcoKycDocsStatus(boat));
  }, []);

  const loadAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      let resolvedUid = currentUser?.uid || "";
      if (!resolvedUid && typeof supabase?.auth?.getUser === "function") {
        const uRes = await supabase.auth.getUser();
        resolvedUid = uRes?.data?.user?.id || "";
      }
      setUid(resolvedUid);
      if (!resolvedUid) {
        setBoats([]);
        setRoutes([]);
        setBookings([]);
        return;
      }

      const [boatsRes, routesRes, rotasTarifasRes, bookingsRes] = await Promise.all([
        supabase
          .from("barco_embarcacoes")
          .select("*")
          .eq("prestador_id", resolvedUid)
          .order("created_at", { ascending: true }),
        supabase
          .from("barco_roteiros")
          .select("*")
          .eq("prestador_id", resolvedUid)
          .order("created_at", { ascending: false }),
        (supabase as any)
          .from("barco_rotas_tarifas")
          .select("*")
          .eq("prestador_id", resolvedUid)
          .order("created_at", { ascending: false }),
        supabase
          .from("barco_reservas")
          .select("*")
          .eq("prestador_id", resolvedUid)
          .order("data_agendada", { ascending: true })
          .order("created_at", { ascending: false })
          .limit(200),
      ]);

      const loadedBoats = Array.isArray(boatsRes.data)
        ? (boatsRes.data as unknown as BarcoEmbarcacaoRow[])
        : [];
      const loadedRoutes = Array.isArray(routesRes.data)
        ? (routesRes.data as unknown as BarcoRoteiroRow[])
        : [];
      const loadedRotasTarifas = Array.isArray(rotasTarifasRes?.data)
        ? (rotasTarifasRes.data as BarcoRotaTarifaRow[])
        : [];
      const rawBookings = Array.isArray(bookingsRes.data)
        ? (bookingsRes.data as unknown as BarcoReservaRow[])
        : [];
      setRotasTarifas(loadedRotasTarifas);

      // Enriquecer clientes + NFS-e
      const buyerIds = Array.from(new Set(rawBookings.map((b) => b.tomador_id).filter(Boolean)));
      const bookingIds = rawBookings.map((b) => b.id);
      const buyerMap = new Map<string, { nome: string; telefone: string | null }>();
      const nfseMap = new Map<string, ExtratoNfseInfo>();

      if (buyerIds.length > 0) {
        try {
          const uRes = await supabase
            .from("usuarios")
            .select("id, nome, email, telefone")
            .in("id", buyerIds);
          if (Array.isArray(uRes.data)) {
            for (const u of uRes.data as any[]) {
              buyerMap.set(String(u.id), {
                nome: u.nome || u.email?.split("@")[0] || "Passageiro UBT",
                telefone: u.telefone || null,
              });
            }
          }
        } catch {
          // non-blocking
        }
      }

      if (bookingIds.length > 0) {
        try {
          const nRes = await supabase
            .from("nfse_emissoes")
            .select("id, origem_id, status, numero_nfse, chave_acesso, danfse_pdf_path")
            .in("origem_id", bookingIds);
          if (Array.isArray(nRes.data)) {
            for (const row of nRes.data as any[]) {
              nfseMap.set(String(row.origem_id), {
                id: String(row.id),
                status: String(row.status || "pending"),
                numero_nfse: row.numero_nfse ?? null,
                chave_acesso: row.chave_acesso ?? null,
                danfse_pdf_path: row.danfse_pdf_path ?? null,
              });
            }
          }
        } catch {
          // non-blocking
        }
      }

      const routeTitleById = new Map<string, string>();
      for (const r of loadedRoutes) routeTitleById.set(r.id, r.titulo);

      const enrichedBookings: EnrichedReserva[] = rawBookings.map((b) => {
        const buyer = buyerMap.get(b.tomador_id);
        return {
          ...b,
          customer_name: buyer?.nome || "Passageiro UBT",
          customer_phone: b.encomenda_destinatario_telefone || buyer?.telefone || null,
          roteiro_titulo: b.roteiro_id ? routeTitleById.get(b.roteiro_id) ?? null : null,
          nfse: nfseMap.get(b.id) ?? null,
        };
      });

      setBoats(loadedBoats);
      setRoutes(loadedRoutes);
      setBookings(enrichedBookings);

      if (loadedBoats.length === 0) {
        setActiveTab("kyc");
        setCreatingNewBoat(true);
      } else {
        const nextSelected =
          loadedBoats.find((b) => b.id === selectedBoatId) ?? loadedBoats[0];
        setSelectedBoatId(nextSelected.id);
        setIsOnlineLocal(Boolean(nextSelected.is_online && nextSelected.kyc_status !== "rejected"));
        setModalidadeAtiva((nextSelected.modalidade_ativa as BarcoModalidadeAtiva) || "disponivel");
        setLastGpsSentAt(nextSelected.gps_updated_at || null);
        if (!creatingNewBoat) syncBoatForm(nextSelected);
      }
    } catch (err: any) {
      toast.error(err?.message || "Erro ao carregar dados náuticos.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [currentUser?.uid, selectedBoatId, creatingNewBoat, syncBoatForm]);

  useEffect(() => {
    void loadAll(false);
  }, [currentUser?.uid]);

  // Sincroniza form quando muda embarcação selecionada
  useEffect(() => {
    if (!creatingNewBoat && selectedBoat) {
      syncBoatForm(selectedBoat);
      setIsOnlineLocal(Boolean(selectedBoat.is_online && selectedBoat.kyc_status !== "rejected"));
      setModalidadeAtiva((selectedBoat.modalidade_ativa as BarcoModalidadeAtiva) || "disponivel");
      setLastGpsSentAt(selectedBoat.gps_updated_at || null);
    }
  }, [selectedBoat?.id, creatingNewBoat]);

  // Realtime em barco_reservas do comandante
  useEffect(() => {
    if (!uid || typeof (supabase as any).channel !== "function") return;
    const ch = supabase
      .channel(`prestador-barcos-reservas-${uid}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "barco_reservas", filter: `prestador_id=eq.${uid}` },
        () => {
          void loadAll(true);
        },
      )
      .subscribe();
    return () => {
      if (typeof (supabase as any).removeChannel === "function") {
        void supabase.removeChannel(ch);
      }
    };
  }, [uid, loadAll]);

  // Ticker 1s para idade do GPS
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Screen Wake Lock com re-aquisição em visibilitychange enquanto Online
  useEffect(() => {
    let cancelled = false;

    const acquireWakeLock = async () => {
      if (!isOnlineLocal) return;
      const wl = (navigator as any)?.wakeLock;
      if (!wl || typeof wl.request !== "function") return;
      try {
        const sentinel = await wl.request("screen");
        if (cancelled) {
          await sentinel?.release?.();
          return;
        }
        wakeLockRef.current = sentinel;
        setWakeLockActive(true);
        sentinel?.addEventListener?.("release", () => {
          if (!cancelled) setWakeLockActive(false);
        });
      } catch {
        if (!cancelled) setWakeLockActive(false);
      }
    };

    const releaseWakeLock = async () => {
      try {
        if (wakeLockRef.current && typeof wakeLockRef.current.release === "function") {
          await wakeLockRef.current.release();
        }
      } catch {
        // ignore
      } finally {
        wakeLockRef.current = null;
        if (!cancelled) setWakeLockActive(false);
      }
    };

    if (isOnlineLocal) {
      void acquireWakeLock();
    } else {
      void releaseWakeLock();
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible" && isOnlineLocal) {
        void acquireWakeLock();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      void releaseWakeLock();
    };
  }, [isOnlineLocal]);

  // Envia atualização de GPS para public.barco_embarcacoes (throttle 5s)
  useEffect(() => {
    if (!isOnlineLocal || !selectedBoat || !geo.coords) return;
    const now = Date.now();
    if (now - lastGpsPushRef.current < 5000) return;
    lastGpsPushRef.current = now;
    const iso = new Date(now).toISOString();
    setLastGpsSentAt(iso);

    void Promise.resolve(
      supabase
        .from("barco_embarcacoes")
        .update({
          is_online: true,
          modalidade_ativa: modalidadeAtiva,
          lat: geo.coords.lat,
          lng: geo.coords.lng,
          gps_updated_at: iso,
          updated_at: iso,
        })
        .eq("id", selectedBoat.id),
    ).catch(() => undefined);
  }, [isOnlineLocal, selectedBoat?.id, geo.coords?.lat, geo.coords?.lng, modalidadeAtiva]);

  const handleToggleOnline = async () => {
    if (!selectedBoat) return;
    if (selectedBoat.kyc_status === "rejected") {
      toast.error("Esta embarcação foi sinalizada pelo Admin. Revise os dados na aba Gestão & Docs.");
      return;
    }
    const nextOnline = !isOnlineLocal;
    setIsOnlineLocal(nextOnline);
    const nowIso = new Date().toISOString();
    const { error } = await supabase
      .from("barco_embarcacoes")
      .update({
        is_online: nextOnline,
        modalidade_ativa: nextOnline ? modalidadeAtiva : null,
        ...(nextOnline && geo.coords
          ? { lat: geo.coords.lat, lng: geo.coords.lng, gps_updated_at: nowIso }
          : {}),
        updated_at: nowIso,
      })
      .eq("id", selectedBoat.id);

    if (error) {
      setIsOnlineLocal(!nextOnline);
      toast.error(error.message || "Falha ao atualizar status online.");
      return;
    }
    if (nextOnline) setLastGpsSentAt(nowIso);
    setBoats((prev) =>
      prev.map((b) =>
        b.id === selectedBoat.id
          ? {
              ...b,
              is_online: nextOnline,
              modalidade_ativa: nextOnline ? modalidadeAtiva : null,
              gps_updated_at: nextOnline ? nowIso : b.gps_updated_at,
            }
          : b,
      ),
    );
    toast.success(nextOnline ? "Embarcação ONLINE no mapa operacional!" : "Embarcação colocada offline.");
  };

  const handleChangeModalidadeAtiva = async (nextMod: BarcoModalidadeAtiva) => {
    setModalidadeAtiva(nextMod);
    if (!selectedBoat || !isOnlineLocal) return;
    await supabase
      .from("barco_embarcacoes")
      .update({ modalidade_ativa: nextMod, updated_at: new Date().toISOString() })
      .eq("id", selectedBoat.id);
    toast.success(`Status operacional: ${BARCO_MODALIDADE_ATIVA_LABELS[nextMod]}`);
  };

  // Upload de documento KYC (5 itens não restritivos) ou foto adicional para bucket kyc-documents
  const handleUploadFile = async (
    file: File | null | undefined,
    kind: BarcoKycDocKey | "foto",
  ) => {
    if (!file || !uid) return;
    setUploadingField(kind);
    try {
      const ext = (file.name.split(".").pop() || "jpg").replace(/[^a-z0-9]/gi, "").toLowerCase() || "jpg";
      const filePath = `barcos/${uid}/${kind}-${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from("kyc-documents")
        .upload(filePath, file, { upsert: true });
      if (upErr) throw upErr;

      const { data: pubData } = supabase.storage.from("kyc-documents").getPublicUrl(filePath);
      const url = pubData?.publicUrl || filePath;
      if (kind === "foto") {
        setBoatFotos((prev) => [...prev, url]);
      } else {
        setBoatKycDocs((prev) => ({
          ...prev,
          [kind]: { url, nao_possui: false },
        }));
        if (kind === "tie_tiem") setBoatDocEmbarcacao(url);
        else if (kind === "habilitacao") setBoatDocHabilitacao(url);
        else if (kind === "coletes_embarcacao") setBoatFotos((prev) => (prev.includes(url) ? prev : [...prev, url]));
      }
      toast.success("Arquivo enviado com sucesso!");
    } catch (err: any) {
      toast.error(err?.message || "Erro ao enviar arquivo para o Storage.");
    } finally {
      setUploadingField(null);
    }
  };

  const handleToggleKycNaoPossui = (key: BarcoKycDocKey, checked: boolean) => {
    setBoatKycDocs((prev) => ({
      ...prev,
      [key]: {
        url: checked ? null : prev[key]?.url ?? null,
        nao_possui: checked,
      },
    }));
    if (checked && key === "tie_tiem") setBoatDocEmbarcacao("");
    if (checked && key === "habilitacao") setBoatDocHabilitacao("");
  };

  const handleSaveBoatKyc = async () => {
    if (!uid) return;
    if (!boatNome.trim()) {
      toast.error("Informe o nome da embarcação.");
      return;
    }
    const minP = Math.max(1, Number.parseInt(boatMinPax || "1", 10) || 1);
    const maxP = Math.max(minP, Number.parseInt(boatMaxPax || String(minP), 10) || minP);
    const advanceHrs = Math.max(
      0,
      Math.min(72, Number.parseInt(boatAdvanceHours || String(DEFAULT_BARCO_ADVANCE_HOURS), 10) || 0),
    );
    const fullHrs = Math.max(
      0,
      Number.parseInt(boatCancelFullHours || String(DEFAULT_BARCO_CANCELLATION_POLICY.cancelFullHours), 10) || 0,
    );
    const partialHrs = Math.max(
      0,
      Number.parseInt(boatCancelPartialHours || String(DEFAULT_BARCO_CANCELLATION_POLICY.cancelPartialHours), 10) || 0,
    );
    const partialPct = Math.max(
      0,
      Math.min(
        100,
        Number.parseInt(boatCancelPartialPct || String(DEFAULT_BARCO_CANCELLATION_POLICY.cancelPartialPct), 10) || 0,
      ),
    );
    if (fullHrs < partialHrs) {
      toast.error("A janela de reembolso 100% deve ser maior ou igual à janela de reembolso parcial.");
      return;
    }

    const resolvedPonto = boatPonto === "__custom__" ? boatPontoLivre.trim() || "Ubatuba" : boatPonto;
    const taxiVal = parseBrlNumberInput(boatTarifaTaxi);
    const encVal = parseBrlNumberInput(boatTarifaEncomenda);

    const kycDocsPayload: BarcoKycDocsStatusMap = {};
    for (const def of BARCO_KYC_DOC_DEFINITIONS) {
      const entry = boatKycDocs[def.key] || { url: null, nao_possui: false };
      kycDocsPayload[def.key] = {
        url: entry.nao_possui ? null : entry.url || null,
        nao_possui: Boolean(entry.nao_possui),
      };
    }

    const resolvedTieUrl = kycDocsPayload.tie_tiem?.url || boatDocEmbarcacao || null;
    const resolvedHabUrl = kycDocsPayload.habilitacao?.url || boatDocHabilitacao || null;

    setSavingBoat(true);
    try {
      const payload: Record<string, any> = {
        prestador_id: uid,
        nome_embarcacao: boatNome.trim(),
        tipo_embarcacao: boatTipo,
        capacidade_min_passageiros: minP,
        capacidade_max_passageiros: maxP,
        inscricao_capitania: boatInscricao.trim() || null,
        categoria_habilitacao: boatHabilitacao || null,
        ponto_embarque_principal: resolvedPonto,
        endereco_embarque: boatEnderecoEmbarque.trim() || null,
        contato_confirmacao: boatContatoConfirmacao.trim() || null,
        documento_embarcacao_url: resolvedTieUrl,
        documento_habilitacao_url: resolvedHabUrl,
        fotos_embarcacao: boatFotos,
        aceita_passeio: boatAceitaPasseio,
        aceita_taxi_boat: boatAceitaTaxi,
        aceita_encomenda: boatAceitaEncomenda,
        tarifa_base_taxi_boat: boatAceitaTaxi && Number.isFinite(taxiVal) && taxiVal > 0 ? roundCurrency2(taxiVal) : null,
        tarifa_base_encomenda: boatAceitaEncomenda && Number.isFinite(encVal) && encVal > 0 ? roundCurrency2(encVal) : null,
        prazo_antecedencia_horas: advanceHrs,
        cancel_full_hours: fullHrs,
        cancel_partial_hours: partialHrs,
        cancel_partial_pct: partialPct,
        kyc_docs_status: kycDocsPayload,
        updated_at: new Date().toISOString(),
      };

      if (creatingNewBoat || !selectedBoat) {
        // Documentos não restritivos: embarcação já nasce liberada para operar (kyc_status='approved')
        // e permanece com kyc_aprovado_em=null para conferência opcional em Operações & Cadastro > KYC.
        payload.kyc_status = "approved";
        const { data, error } = await supabase
          .from("barco_embarcacoes")
          .insert(payload)
          .select("*")
          .single();
        if (error) throw error;
        toast.success("Embarcação cadastrada e liberada para operar! Documentos salvos para conferência.");
        setCreatingNewBoat(false);
        if (data?.id) setSelectedBoatId(String(data.id));
      } else {
        if (selectedBoat.kyc_status === "rejected") {
          payload.kyc_status = "approved";
          payload.kyc_observacoes = null;
        }
        const { error } = await supabase
          .from("barco_embarcacoes")
          .update(payload)
          .eq("id", selectedBoat.id);
        if (error) throw error;
        toast.success("Embarcação, regras de reserva e documentação atualizadas!");
      }
      await loadAll(true);
    } catch (err: any) {
      toast.error(err?.message || "Erro ao salvar embarcação.");
    } finally {
      setSavingBoat(false);
    }
  };

  // CRUD de Roteiros
  const openRouteModal = (route?: BarcoRoteiroRow) => {
    const capMin = selectedBoat?.capacidade_min_passageiros ?? 2;
    const capMax = selectedBoat?.capacidade_max_passageiros ?? 12;
    if (route) {
      setEditingRouteId(route.id);
      setRouteTitulo(route.titulo);
      setRouteDescricao(route.descricao || "");
      setRoutePonto(route.ponto_embarque || selectedBoat?.ponto_embarque_principal || UBATUBA_BOARDING_POINTS[0].nome);
      setRouteParadasText(
        Array.isArray(route.paradas) ? route.paradas.map((p) => p.nome).join(", ") : "",
      );
      setRouteItensInclusos(
        Array.isArray(route.itens_inclusos) ? route.itens_inclusos : [],
      );
      setRouteDuracao(String(route.duracao_minutos || 240));
      setRouteHorarios(
        Array.isArray(route.horarios_saida) ? route.horarios_saida.join(", ") : "09:00",
      );
      setRouteDias(Array.isArray(route.dias_semana) ? route.dias_semana : ["sab", "dom"]);
      setRouteMinPax(String(route.min_passageiros ?? capMin));
      setRouteMaxPax(String(route.max_passageiros ?? capMax));
      setRouteAceitaIndiv(Boolean(route.aceita_individual));
      setRoutePrecoIndiv(
        route.preco_individual ? formatBrlInputValue(route.preco_individual) : "150,00",
      );
      setRouteAceitaGrupo(Boolean(route.aceita_grupo_fechado));
      setRoutePrecoGrupo(
        route.preco_grupo_fechado ? formatBrlInputValue(route.preco_grupo_fechado) : "1200,00",
      );
      setRouteCombos(
        Array.isArray(route.combos)
          ? route.combos.map((c) => ({
              id: c.id || crypto.randomUUID(),
              nome: c.nome || "Combo Família",
              qtd_passageiros: String(c.qtd_passageiros || 4),
              preco_bruto: formatBrlInputValue(c.preco_bruto || 0),
              descricao: c.descricao || "",
              ativo: c.ativo !== false,
            }))
          : [],
      );
    } else {
      setEditingRouteId(null);
      setRouteTitulo("");
      setRouteDescricao("");
      setRoutePonto(selectedBoat?.ponto_embarque_principal || UBATUBA_BOARDING_POINTS[0].nome);
      setRouteParadasText("Ilha Anchieta, Praia das Sete Fontes");
      setRouteItensInclusos(["Coletes inclusos", "Cooler com gelo"]);
      setRouteDuracao("240");
      setRouteHorarios("09:00, 13:30");
      setRouteDias(["qui", "sex", "sab", "dom"]);
      setRouteMinPax(String(capMin));
      setRouteMaxPax(String(capMax));
      setRouteAceitaIndiv(true);
      setRoutePrecoIndiv("150,00");
      setRouteAceitaGrupo(true);
      setRoutePrecoGrupo("1200,00");
      setRouteCombos([
        {
          id: `combo-${Date.now()}`,
          nome: "Valor-Família (4 passageiros)",
          qtd_passageiros: "4",
          preco_bruto: "500,00",
          descricao: "Ideal para família ou amigos",
          ativo: true,
        },
      ]);
    }
    setRouteModalOpen(true);
  };

  const handleSaveRoute = async () => {
    if (!selectedBoat || !uid) return;
    if (!routeTitulo.trim()) {
      toast.error("Informe o título do roteiro.");
      return;
    }
    const maxCap = selectedBoat.capacidade_max_passageiros || 12;
    const minP = Math.max(1, Math.min(maxCap, Number.parseInt(routeMinPax || "1", 10) || 1));
    const maxP = Math.max(minP, Math.min(maxCap, Number.parseInt(routeMaxPax || String(maxCap), 10) || maxCap));

    const paradas = routeParadasText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((nome) => ({ nome }));
    const horarios = routeHorarios
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const pier = UBATUBA_BOARDING_POINTS.find((p) => p.nome === routePonto);
    const indivVal = parseBrlNumberInput(routePrecoIndiv);
    const grupoVal = parseBrlNumberInput(routePrecoGrupo);

    const parsedCombos: BarcoRoteiroCombo[] = routeCombos
      .map((c) => ({
        id: c.id || `combo-${Date.now()}`,
        nome: c.nome.trim() || "Combo",
        qtd_passageiros: Math.max(2, Math.min(maxP, Number.parseInt(c.qtd_passageiros || "2", 10) || 2)),
        preco_bruto: roundCurrency2(Math.max(0, parseBrlNumberInput(c.preco_bruto) || 0)),
        descricao: c.descricao.trim() || undefined,
        ativo: c.ativo,
      }))
      .filter((c) => c.preco_bruto > 0);

    setSavingRoute(true);
    try {
      const payload = {
        embarcacao_id: selectedBoat.id,
        prestador_id: uid,
        titulo: routeTitulo.trim(),
        descricao: routeDescricao.trim() || null,
        ponto_embarque: routePonto,
        ponto_embarque_lat: pier?.lat ?? selectedBoat.lat ?? null,
        ponto_embarque_lng: pier?.lng ?? selectedBoat.lng ?? null,
        paradas,
        itens_inclusos: routeItensInclusos,
        duracao_minutos: Math.max(30, Number.parseInt(routeDuracao || "240", 10) || 240),
        horarios_saida: horarios.length > 0 ? horarios : ["09:00"],
        dias_semana: routeDias.length > 0 ? routeDias : ["sab", "dom"],
        min_passageiros: minP,
        max_passageiros: maxP,
        aceita_individual: routeAceitaIndiv,
        preco_individual: routeAceitaIndiv && Number.isFinite(indivVal) && indivVal > 0 ? roundCurrency2(indivVal) : null,
        aceita_grupo_fechado: routeAceitaGrupo,
        preco_grupo_fechado: routeAceitaGrupo && Number.isFinite(grupoVal) && grupoVal > 0 ? roundCurrency2(grupoVal) : null,
        combos: parsedCombos,
        updated_at: new Date().toISOString(),
      };

      if (editingRouteId) {
        const { error } = await supabase
          .from("barco_roteiros")
          .update(payload)
          .eq("id", editingRouteId);
        if (error) throw error;
        toast.success("Roteiro atualizado!");
      } else {
        const { error } = await supabase
          .from("barco_roteiros")
          .insert({ ...payload, ativo: true });
        if (error) throw error;
        toast.success("Novo roteiro publicado!");
      }
      setRouteModalOpen(false);
      await loadAll(true);
    } catch (err: any) {
      toast.error(err?.message || "Erro ao salvar roteiro.");
    } finally {
      setSavingRoute(false);
    }
  };

  const handleToggleRouteActive = async (route: BarcoRoteiroRow) => {
    const next = !route.ativo;
    const { error } = await supabase
      .from("barco_roteiros")
      .update({ ativo: next, updated_at: new Date().toISOString() })
      .eq("id", route.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(next ? "Roteiro ativado na vitrine." : "Roteiro pausado.");
    void loadAll(true);
  };

  const handleDuplicateRoute = async (route: BarcoRoteiroRow) => {
    const { error } = await supabase.from("barco_roteiros").insert({
      embarcacao_id: route.embarcacao_id,
      prestador_id: route.prestador_id,
      titulo: `${route.titulo} (Cópia)`,
      descricao: route.descricao,
      ponto_embarque: route.ponto_embarque,
      ponto_embarque_lat: route.ponto_embarque_lat,
      ponto_embarque_lng: route.ponto_embarque_lng,
      paradas: route.paradas,
      itens_inclusos: Array.isArray(route.itens_inclusos) ? route.itens_inclusos : [],
      duracao_minutos: route.duracao_minutos,
      horarios_saida: route.horarios_saida,
      dias_semana: route.dias_semana,
      min_passageiros: route.min_passageiros,
      max_passageiros: route.max_passageiros,
      aceita_individual: route.aceita_individual,
      preco_individual: route.preco_individual,
      aceita_grupo_fechado: route.aceita_grupo_fechado,
      preco_grupo_fechado: route.preco_grupo_fechado,
      combos: route.combos,
      ativo: false,
    });
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Roteiro duplicado (pausado para revisão).");
    void loadAll(true);
  };

  const handleConfirmDeleteRoute = async () => {
    if (!deleteRouteTarget) return;
    const { error } = await supabase
      .from("barco_roteiros")
      .delete()
      .eq("id", deleteRouteTarget.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Roteiro excluído.");
    setDeleteRouteTarget(null);
    void loadAll(true);
  };

  // CRUD de Rotas & Tarifas (Táxi Boat / Encomendas)
  const openRotaTarifaModal = (rt?: BarcoRotaTarifaRow) => {
    if (rt) {
      setEditingRotaTarifaId(rt.id);
      setRtOrigem(rt.origem_local || UBATUBA_BOARDING_POINTS[0].nome);
      setRtDestino(rt.destino_local || "");
      setRtTempoMin(String(rt.tempo_estimado_min || 25));
      setRtAceitaTaxi(Boolean(rt.aceita_taxi_boat));
      setRtPrecoTaxi(
        rt.preco_taxi_boat ? formatBrlInputValue(rt.preco_taxi_boat) : "180,00",
      );
      setRtAceitaEnc(Boolean(rt.aceita_encomenda));
      setRtPrecoEnc(
        rt.preco_encomenda ? formatBrlInputValue(rt.preco_encomenda) : "65,00",
      );
      setRtObs(rt.observacoes || "");
    } else {
      setEditingRotaTarifaId(null);
      setRtOrigem(selectedBoat?.ponto_embarque_principal || UBATUBA_BOARDING_POINTS[0].nome);
      setRtDestino("Ilha Anchieta");
      setRtTempoMin("25");
      setRtAceitaTaxi(true);
      setRtPrecoTaxi("180,00");
      setRtAceitaEnc(true);
      setRtPrecoEnc("65,00");
      setRtObs("");
    }
    setRotaTarifaModalOpen(true);
  };

  const handleSaveRotaTarifa = async () => {
    if (!selectedBoat || !uid) return;
    if (!rtOrigem.trim() || !rtDestino.trim()) {
      toast.error("Informe a origem e o destino da rota.");
      return;
    }
    if (!rtAceitaTaxi && !rtAceitaEnc) {
      toast.error("Ative ao menos Táxi Boat ou Encomendas nesta rota.");
      return;
    }
    const taxiVal = parseBrlNumberInput(rtPrecoTaxi);
    const encVal = parseBrlNumberInput(rtPrecoEnc);
    if (rtAceitaTaxi && (!Number.isFinite(taxiVal) || taxiVal <= 0)) {
      toast.error("Informe o preço bruto de Táxi Boat para esta rota.");
      return;
    }
    if (rtAceitaEnc && (!Number.isFinite(encVal) || encVal <= 0)) {
      toast.error("Informe o preço bruto de Encomenda para esta rota.");
      return;
    }

    setSavingRotaTarifa(true);
    try {
      const payload = {
        embarcacao_id: selectedBoat.id,
        prestador_id: uid,
        origem_local: rtOrigem.trim(),
        destino_local: rtDestino.trim(),
        tempo_estimado_min: Math.max(5, Number.parseInt(rtTempoMin || "20", 10) || 20),
        aceita_taxi_boat: rtAceitaTaxi,
        preco_taxi_boat: rtAceitaTaxi ? roundCurrency2(taxiVal) : null,
        aceita_encomenda: rtAceitaEnc,
        preco_encomenda: rtAceitaEnc ? roundCurrency2(encVal) : null,
        observacoes: rtObs.trim() || null,
        updated_at: new Date().toISOString(),
      };
      if (editingRotaTarifaId) {
        const { error } = await (supabase as any)
          .from("barco_rotas_tarifas")
          .update(payload)
          .eq("id", editingRotaTarifaId);
        if (error) throw error;
        toast.success("Rota & tarifa atualizada!");
      } else {
        const { error } = await (supabase as any)
          .from("barco_rotas_tarifas")
          .insert({ ...payload, ativo: true });
        if (error) throw error;
        toast.success("Nova rota publicada para Táxi Boat / Encomendas!");
      }
      setRotaTarifaModalOpen(false);
      await loadAll(true);
    } catch (err: any) {
      toast.error(err?.message || "Erro ao salvar rota.");
    } finally {
      setSavingRotaTarifa(false);
    }
  };

  const handleToggleRotaTarifaAtivo = async (rt: BarcoRotaTarifaRow) => {
    const next = !rt.ativo;
    const { error } = await (supabase as any)
      .from("barco_rotas_tarifas")
      .update({ ativo: next, updated_at: new Date().toISOString() })
      .eq("id", rt.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(next ? "Rota ativada na vitrine." : "Rota pausada.");
    void loadAll(true);
  };

  const handleConfirmDeleteRotaTarifa = async () => {
    if (!deleteRotaTarifaTarget) return;
    const { error } = await (supabase as any)
      .from("barco_rotas_tarifas")
      .delete()
      .eq("id", deleteRotaTarifaTarget.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Rota removida.");
    setDeleteRotaTarifaTarget(null);
    void loadAll(true);
  };

  // Decisão do Comandante sobre Quórum Insuficiente
  const handleConfirmQuorumDecision = async () => {
    if (!quorumActionModal) return;
    const { booking, mode } = quorumActionModal;
    setProcessingOpsDecision(true);
    try {
      const nowIso = new Date().toISOString();
      if (mode === "proceed") {
        const { error } = await supabase
          .from("barco_reservas")
          .update({
            saida_autorizada_sem_quorum: true,
            status: "confirmed",
            updated_at: nowIso,
          } as any)
          .eq("id", booking.id);
        if (error) throw error;
        toast.success("Saída confirmada pelo comandante mesmo abaixo do quórum mínimo!");
      } else {
        const { error } = await supabase
          .from("barco_reservas")
          .update({
            status: "cancelled",
            cancelamento_tipo: "quorum_insuficiente",
            cancelamento_motivo: "Saída cancelada por quórum insuficiente (reembolso integral 100%).",
            reembolso_pct_aplicado: 100,
            updated_at: nowIso,
          } as any)
          .eq("id", booking.id);
        if (error) throw error;
        toast.success("Saída cancelada por quórum insuficiente — reembolso 100% registrado.");
      }
      setQuorumActionModal(null);
      void loadAll(true);
    } catch (err: any) {
      toast.error(err?.message || "Erro ao registrar decisão de quórum.");
    } finally {
      setProcessingOpsDecision(false);
    }
  };

  // Cancelamento ou Reagendamento por Mau Tempo (Força Maior = 100% sem penalidade)
  const handleConfirmWeatherAction = async (mode: "reschedule" | "refund") => {
    if (!weatherModalBooking) return;
    setProcessingOpsDecision(true);
    try {
      const nowIso = new Date().toISOString();
      const motivo =
        weatherMotivo.trim() || "Condições climáticas / segurança náutica (Força Maior)";
      if (mode === "reschedule") {
        const { error } = await supabase
          .from("barco_reservas")
          .update({
            cancelamento_tipo: "mau_tempo",
            cancelamento_motivo: motivo,
            reembolso_pct_aplicado: 100,
            reagendamento_solicitado: true,
            updated_at: nowIso,
          } as any)
          .eq("id", weatherModalBooking.id);
        if (error) throw error;
        toast.success("Reagendamento por Mau Tempo registrado (sem penalidade).");
      } else {
        const { error } = await supabase
          .from("barco_reservas")
          .update({
            status: "cancelled",
            cancelamento_tipo: "mau_tempo",
            cancelamento_motivo: motivo,
            reembolso_pct_aplicado: 100,
            reagendamento_solicitado: false,
            updated_at: nowIso,
          } as any)
          .eq("id", weatherModalBooking.id);
        if (error) throw error;
        toast.success("Cancelamento por Mau Tempo registrado com reembolso integral (100%).");
      }
      setWeatherModalBooking(null);
      void loadAll(true);
    } catch (err: any) {
      toast.error(err?.message || "Erro ao registrar ação de Mau Tempo.");
    } finally {
      setProcessingOpsDecision(false);
    }
  };

  // Ações operacionais na fila de reservas
  const handleAdvanceStatus = async (
    booking: EnrichedReserva,
    nextStatus: "boarding" | "in_progress",
  ) => {
    const { error } = await supabase
      .from("barco_reservas")
      .update({ status: nextStatus, updated_at: new Date().toISOString() })
      .eq("id", booking.id);
    if (error) {
      toast.error(error.message || "Falha ao atualizar status.");
      return;
    }
    toast.success(
      nextStatus === "boarding" ? "Embarque iniciado!" : "Navegação em andamento!",
    );
    void loadAll(true);
  };

  const handleConcludeWithPin = async () => {
    if (!pinModalBooking) return;
    const cleanPin = pinInput.replace(/\D/g, "").slice(0, 4);
    if (cleanPin.length !== 4) {
      setPinError("Digite os 4 dígitos do PIN fornecido pelo passageiro/destinatário.");
      return;
    }
    const expectedPin = String(pinModalBooking.delivery_pin || "").trim();
    if (expectedPin && expectedPin !== cleanPin) {
      setPinError("PIN incorreto. Confirme os 4 dígitos com o cliente.");
      return;
    }

    setPinSubmitting(true);
    setPinError(null);
    try {
      const nowIso = new Date().toISOString();
      let handledViaRpc = false;

      if (typeof (supabase as any).rpc === "function") {
        const rpcRes = await supabase.rpc("confirm_barco_pin_and_release_escrow", {
          p_reserva_id: pinModalBooking.id,
          p_pin: cleanPin,
        });
        const rpcData = rpcRes?.data as any;
        if (rpcData && typeof rpcData === "object" && "ok" in rpcData) {
          if (!rpcData.ok) {
            if (rpcData.error === "invalid_pin") {
              setPinError("PIN incorreto. Confirme os 4 dígitos com o cliente.");
              return;
            }
            throw new Error(rpcData.error || "Não foi possível validar o PIN.");
          }
          handledViaRpc = true;
        }
      }

      if (!handledViaRpc) {
        const { error } = await supabase
          .from("barco_reservas")
          .update({
            status: "completed",
            payment_status: "paid",
            repasse_liberado: true,
            repasse_liberado_em: nowIso,
            pin_validado_em: nowIso,
            updated_at: nowIso,
          } as any)
          .eq("id", pinModalBooking.id);
        if (error) throw error;
      }

      // Disparo non-blocking de NFS-e somente após PIN validado e repasse liberado
      if (isBarcoPaymentConfirmed(pinModalBooking.payment_status)) {
        void Promise.resolve(
          supabase.functions.invoke("nfse-order-dispatch", {
            body: { categoria: "barcos", pedido_id: pinModalBooking.id },
          }),
        ).catch(() => undefined);
      }

      toast.success("PIN validado! Serviço concluído e repasse líquido liberado.");
      setPinModalBooking(null);
      setPinInput("");
      void loadAll(true);
    } catch (err: any) {
      setPinError(err?.message || "Erro ao concluir serviço.");
    } finally {
      setPinSubmitting(false);
    }
  };

  const handleOpenNfsePdf = async (booking: EnrichedReserva) => {
    const pdfPath = booking.nfse?.danfse_pdf_path;
    if (!pdfPath) {
      toast.info("DANFSe PDF ainda não disponível para esta reserva.");
      return;
    }
    setNfseOpeningId(booking.id);
    try {
      const { data, error } = await supabase.storage
        .from("nfse-docs")
        .createSignedUrl(pdfPath, 300);
      if (error || !data?.signedUrl) throw error || new Error("Não foi possível gerar link da NFS-e.");
      window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    } catch (err: any) {
      toast.error(err?.message || "Erro ao abrir NFS-e.");
    } finally {
      setNfseOpeningId(null);
    }
  };

  const buildBookingReceiptOrder = (b: EnrichedReserva): ExtratoReceiptOrder => ({
    id: b.id,
    total: Number(b.valor_bruto || 0),
    subtotal: Number(b.valor_bruto || 0),
    taxa_entrega: 0,
    payment_method: (b as any).payment_method || "pix",
    status: b.status,
    modalidade: BARCO_TIPO_SERVICO_LABELS[b.tipo_servico],
    endereco_entrega: b.origem_local && b.destino_local
      ? `${b.origem_local} → ${b.destino_local}`
      : b.origem_local || "Ubatuba",
    created_at: b.created_at,
    customer_name: b.customer_name || "Passageiro UBT",
    customer_phone: b.customer_phone || null,
    items: [
      {
        nome: `${BARCO_TIPO_SERVICO_LABELS[b.tipo_servico]}${b.roteiro_titulo ? ` · ${b.roteiro_titulo}` : ""}${b.combo_nome ? ` (${b.combo_nome})` : ""}`,
        quantidade: b.qtd_passageiros || 1,
        preco_unitario: roundCurrency2(Number(b.valor_bruto || 0) / Math.max(1, b.qtd_passageiros || 1)),
        subtotal: Number(b.valor_bruto || 0),
      },
    ],
    nfse: b.nfse || null,
  });

  // Cálculos derivados para Operação & Extrato
  const todayStr = todayIsoBr();
  const filteredOpsBookings = useMemo(() => {
    return bookings.filter((b) => {
      if (opsFilter === "finalizados") {
        return b.status === "completed" || b.status === "cancelled";
      }
      if (b.status === "completed" || b.status === "cancelled") return false;
      if (opsFilter === "taxi_boat") return b.tipo_servico === "taxi_boat";
      if (opsFilter === "encomenda") return b.tipo_servico === "encomenda";
      if (opsFilter === "hoje") return b.data_agendada === todayStr;
      if (opsFilter === "proximos") return b.data_agendada > todayStr;
      return true;
    });
  }, [bookings, opsFilter, todayStr]);

  const quorumBySlot = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of bookings) {
      if (
        b.tipo_servico === "passeio" &&
        b.roteiro_id &&
        b.status !== "cancelled" &&
        b.status !== "pending_payment"
      ) {
        const key = `${b.roteiro_id}|${b.data_agendada}|${b.horario_agendado || ""}`;
        map.set(key, (map.get(key) || 0) + (b.qtd_passageiros || 1));
      }
    }
    return map;
  }, [bookings]);

  const boatRoutes = useMemo(
    () => (selectedBoat ? routes.filter((r) => r.embarcacao_id === selectedBoat.id) : routes),
    [routes, selectedBoat?.id],
  );

  const boatRotasTarifas = useMemo(
    () =>
      selectedBoat
        ? rotasTarifas.filter((rt) => rt.embarcacao_id === selectedBoat.id)
        : rotasTarifas,
    [rotasTarifas, selectedBoat?.id],
  );

  const paidBookings = useMemo(
    () =>
      bookings.filter(
        (b) =>
          isBarcoPaymentConfirmed(b.payment_status) &&
          b.status !== "cancelled",
      ),
    [bookings],
  );

  const extratoTotals = useMemo(() => {
    let bruto = 0;
    let taxa = 0;
    let liquido = 0;
    for (const b of paidBookings) {
      const vBruto = Number(b.valor_bruto || 0);
      const vTaxa =
        b.taxa_ubt_valor !== null && b.taxa_ubt_valor !== undefined
          ? Number(b.taxa_ubt_valor)
          : roundCurrency2(vBruto * (split.ubtPct / 100));
      const vLiq =
        b.valor_liquido_prestador !== null && b.valor_liquido_prestador !== undefined
          ? Number(b.valor_liquido_prestador)
          : roundCurrency2(vBruto - vTaxa);
      bruto += vBruto;
      taxa += vTaxa;
      liquido += vLiq;
    }
    return {
      bruto: roundCurrency2(bruto),
      taxa: roundCurrency2(taxa),
      liquido: roundCurrency2(liquido),
    };
  }, [paidBookings, split.ubtPct]);

  const gpsInfo = formatBoatGpsStatus(lastGpsSentAt, isOnlineLocal, nowMs);

  return (
    <div
      data-testid="prestador-barcos-page"
      className="min-h-[100dvh] bg-[#09090B] text-white font-sans pb-28"
    >
      {/* Header Mobile-First com respiro superior livre da pílula Informar Problemas */}
      <header className="sticky top-0 z-30 bg-[#09090B]/95 backdrop-blur-md border-b border-zinc-800 px-4 pt-12 sm:pt-5 pb-3">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => navigate("/app/prestador/home")}
              aria-label="Voltar para Vender"
              className="w-9 h-9 rounded-xl bg-[#121215] border border-zinc-800 flex items-center justify-center text-zinc-200 cursor-pointer shrink-0"
            >
              <ArrowLeft size={16} />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Anchor size={15} className="text-[#00E676] shrink-0" />
                <h1 className="font-sans text-base font-extrabold text-white m-0 truncate">
                  Barcos · Comandante
                </h1>
              </div>
              <p className="text-[11px] text-zinc-400 m-0 truncate">
                {selectedBoat
                  ? `${getBoatTypeEmoji(selectedBoat.tipo_embarcacao)} ${selectedBoat.nome_embarcacao}`
                  : "Cadastre sua embarcação para operar"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadAll(false)}
              aria-label="Atualizar"
              className="w-9 h-9 rounded-xl bg-[#121215] border border-zinc-800 flex items-center justify-center text-[#00E676] cursor-pointer"
            >
              <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
            </button>
            <HmlHeaderAvatarButton />
          </div>
        </div>

        {/* Seletor de Embarcação quando o comandante tem mais de 1 barco */}
        {boats.length > 1 && (
          <div className="max-w-3xl mx-auto mt-2.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {boats.map((b) => {
              const active = !creatingNewBoat && b.id === selectedBoat?.id;
              return (
                <button
                  key={b.id}
                  type="button"
                  data-testid={`barcos-vender-boat-pill-${b.id}`}
                  onClick={() => {
                    setCreatingNewBoat(false);
                    setSelectedBoatId(b.id);
                  }}
                  className={`px-3 py-1.5 rounded-full text-xs whitespace-nowrap shrink-0 border cursor-pointer transition font-sans ${
                    active
                      ? "bg-[#00E676] text-[#09090B] border-[#00E676] font-extrabold"
                      : "bg-[#121215] text-zinc-300 border-zinc-800 font-semibold"
                  }`}
                >
                  {getBoatTypeEmoji(b.tipo_embarcacao)} {b.nome_embarcacao}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setCreatingNewBoat(true);
                syncBoatForm(null);
                setActiveTab("kyc");
              }}
              className="px-3 py-1.5 rounded-full text-xs whitespace-nowrap shrink-0 border border-dashed border-zinc-700 text-zinc-300 hover:text-white bg-transparent cursor-pointer font-sans font-bold"
            >
              + Nova Embarcação
            </button>
          </div>
        )}

        {/* 5 Abas Limpas (ZERO aba de Equipe) */}
        <div
          data-testid="barcos-vender-tabs"
          className="max-w-3xl mx-auto mt-3 flex items-center gap-1.5 overflow-x-auto no-scrollbar"
        >
          {(
            [
              { key: "operacao", label: "Operação", Icon: Radio },
              { key: "roteiros", label: "Roteiros", Icon: Compass },
              { key: "rotas", label: "Rotas", Icon: Route },
              { key: "kyc", label: "Gestão & Docs", Icon: Ship },
              { key: "extrato", label: "Extrato", Icon: Receipt },
            ] as const
          ).map(({ key, label, Icon }) => {
            const active = activeTab === key;
            return (
              <button
                key={key}
                type="button"
                data-testid={`barcos-vender-tab-${key}`}
                onClick={() => setActiveTab(key)}
                className={`px-3.5 py-2 rounded-xl text-xs font-sans font-semibold tracking-normal whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 border cursor-pointer transition ${
                  active
                    ? "bg-[#00E676] text-[#09090B] border-[#00E676] font-extrabold"
                    : "bg-[#121215] text-zinc-300 border-zinc-800 hover:border-zinc-600"
                }`}
              >
                <Icon size={13} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 pt-4 space-y-4">
        {loading ? (
          <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-10 flex items-center justify-center gap-2 text-xs text-zinc-400">
            <Loader2 size={16} className="animate-spin text-[#00E676]" />
            <span>Carregando painel do comandante...</span>
          </div>
        ) : (
          <>
            {/* ============================================================
                ABA 1: OPERAÇÃO (ONLINE GPS + WAKE LOCK + FILA DE RESERVAS)
               ============================================================ */}
            {activeTab === "operacao" && (
              <div className="space-y-4" data-testid="barcos-vender-operacao-panel">
                {!selectedBoat ? (
                  <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 text-center space-y-3">
                    <Ship size={30} className="mx-auto text-[#00E676]" />
                    <p className="text-sm font-bold text-white m-0">
                      Nenhuma embarcação cadastrada ainda
                    </p>
                    <p className="text-xs text-zinc-400 m-0">
                      Complete o cadastro da embarcação e envie os documentos da Capitania para começar a receber reservas.
                    </p>
                    <button
                      type="button"
                      onClick={() => setActiveTab("kyc")}
                      className="px-4 py-2.5 rounded-xl bg-[#00E676] text-[#09090B] text-xs font-sans font-extrabold border-0 cursor-pointer"
                    >
                      Cadastrar Embarcação &amp; KYC
                    </button>
                  </div>
                ) : (
                  <>
                    {/* Card Online / Offline + GPS + Wake Lock */}
                    <section className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`w-2.5 h-2.5 rounded-full ${
                                isOnlineLocal ? "bg-[#00E676] animate-pulse" : "bg-zinc-600"
                              }`}
                            />
                            <h2 className="font-sans text-sm font-extrabold text-white m-0">
                              {isOnlineLocal ? "Embarcação Online no Mar" : "Embarcação Offline"}
                            </h2>
                          </div>
                          <p className="text-[11px] text-zinc-400 mt-0.5 m-0">
                            {selectedBoat.kyc_status !== "rejected"
                              ? "Ative para transmitir GPS ao vivo e receber Passeios, Táxi Boat e Encomendas."
                              : `Documentação sinalizada (${BARCO_KYC_STATUS_LABELS[selectedBoat.kyc_status]}): revise na aba Gestão & Docs.`}
                          </p>
                        </div>

                        <button
                          type="button"
                          data-testid="barcos-vender-online-toggle"
                          disabled={selectedBoat.kyc_status === "rejected"}
                          onClick={handleToggleOnline}
                          className={`px-4 py-2.5 rounded-xl font-sans text-xs font-extrabold border-0 cursor-pointer transition shrink-0 disabled:opacity-45 disabled:cursor-not-allowed ${
                            isOnlineLocal
                              ? "bg-rose-500/20 text-rose-200 border border-rose-500/45"
                              : "bg-[#00E676] text-[#09090B]"
                          }`}
                        >
                          {isOnlineLocal ? "Ficar Offline" : "Ficar Online"}
                        </button>
                      </div>

                      {isOnlineLocal && (
                        <>
                          {/* Status Operacional Rápido */}
                          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1">
                            {MODALIDADE_OPTIONS.map((m) => (
                              <button
                                key={m.key}
                                type="button"
                                onClick={() => void handleChangeModalidadeAtiva(m.key)}
                                className={`px-3 py-1.5 rounded-full text-[11px] font-sans font-bold whitespace-nowrap shrink-0 border cursor-pointer ${
                                  modalidadeAtiva === m.key
                                    ? "bg-sky-400 text-zinc-950 border-sky-300"
                                    : "bg-[#09090B] text-zinc-300 border-zinc-800"
                                }`}
                              >
                                {m.label}
                              </button>
                            ))}
                          </div>

                          {/* Telemetria GPS + Wake Lock */}
                          <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              <span
                                data-testid="barcos-vender-gps-status"
                                className="inline-flex items-center gap-1.5 font-mono font-bold text-[#00E676]"
                              >
                                <Navigation size={12} />
                                GPS ativo · último envio {gpsInfo.relativeLabel}
                              </span>
                              <span
                                data-testid="barcos-vender-wakelock-badge"
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                  wakeLockActive
                                    ? "bg-amber-400/15 border-amber-400/40 text-amber-200"
                                    : "bg-zinc-900 border-zinc-700 text-zinc-400"
                                }`}
                              >
                                <Sun size={11} />
                                {wakeLockActive ? "Tela mantida acesa" : "Wake Lock indisponível"}
                              </span>
                            </div>
                            <p className="text-[11px] text-zinc-400 m-0">
                              Mantenha esta tela aberta durante a navegação para transmissão contínua de GPS no Mapa Operacional.
                            </p>
                          </div>
                        </>
                      )}
                    </section>

                    {/* Fila de Reservas & Chamados */}
                    <section className="space-y-3">
                      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                        {OPS_FILTERS.map((f) => (
                          <button
                            key={f.key}
                            type="button"
                            onClick={() => setOpsFilter(f.key)}
                            className={`px-3 py-1.5 rounded-full text-xs font-sans whitespace-nowrap shrink-0 border cursor-pointer ${
                              opsFilter === f.key
                                ? "bg-[#00E676] text-[#09090B] border-[#00E676] font-extrabold"
                                : "bg-[#121215] text-zinc-300 border-zinc-800 font-semibold"
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>

                      {filteredOpsBookings.length === 0 ? (
                        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-8 text-center text-xs text-zinc-500">
                          Nenhuma reserva ou chamado neste filtro.
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {filteredOpsBookings.map((b) => {
                            const matchedRoute = routes.find((r) => r.id === b.roteiro_id);
                            const slotKey = `${b.roteiro_id || ""}|${b.data_agendada}|${b.horario_agendado || ""}`;
                            const slotPax = quorumBySlot.get(slotKey) || b.qtd_passageiros;
                            const quorum = matchedRoute
                              ? evaluatePasseioQuorum(
                                  slotPax,
                                  matchedRoute.min_passageiros,
                                  matchedRoute.max_passageiros,
                                )
                              : null;
                            const waDigits = String(b.customer_phone || "").replace(/\D+/g, "");
                            const waLink = waDigits
                              ? `https://wa.me/${waDigits.startsWith("55") ? waDigits : `55${waDigits}`}`
                              : null;

                            return (
                              <div
                                key={b.id}
                                data-testid={`barcos-vender-booking-card-${b.id}`}
                                className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="px-2 py-0.5 rounded-md bg-sky-500/15 border border-sky-500/35 text-sky-200 text-[10px] font-extrabold">
                                        {BARCO_TIPO_SERVICO_LABELS[b.tipo_servico]}
                                      </span>
                                      <span className="text-[11px] font-mono text-zinc-400">
                                        #{b.codigo_curto || b.id.slice(0, 6).toUpperCase()}
                                      </span>
                                      <span className="px-2 py-0.5 rounded-full bg-zinc-900 border border-zinc-700 text-[10px] font-bold text-zinc-200">
                                        {BARCO_RESERVA_STATUS_LABELS[b.status]}
                                      </span>
                                    </div>
                                    <h3 className="font-sans text-sm font-extrabold text-white m-0 mt-1.5">
                                      {b.roteiro_titulo ||
                                        `${b.origem_local || "Ubatuba"} → ${b.destino_local || "Destino"}`}
                                    </h3>
                                    <p className="text-xs text-zinc-400 m-0 mt-0.5">
                                      {b.customer_name} · {b.data_agendada}
                                      {b.horario_agendado ? ` às ${b.horario_agendado}` : ""} ·{" "}
                                      {b.qtd_passageiros} pax
                                    </p>
                                  </div>

                                  <div className="text-right shrink-0">
                                    <p className="font-mono text-sm font-extrabold text-[#00E676] m-0">
                                      {formatBarcoBrl(b.valor_bruto)}
                                    </p>
                                    <p className="text-[10px] text-zinc-400 m-0">
                                      {isBarcoPaymentHeld(b)
                                        ? "Retido (PIN) 🔒"
                                        : isBarcoPaymentConfirmed(b.payment_status)
                                          ? "Liberado ✅"
                                          : "Pendente"}
                                    </p>
                                  </div>
                                </div>

                                {/* Selo de Pagamento Retido (Escrow) aguardando PIN no embarque/entrega */}
                                {isBarcoPaymentHeld(b) && b.status !== "cancelled" && (
                                  <div
                                    data-testid={`barcos-vender-escrow-badge-${b.id}`}
                                    className="rounded-xl bg-amber-400/10 border border-amber-400/35 px-3 py-2 text-[11px] text-amber-200 font-bold flex items-center justify-between gap-2"
                                  >
                                    <span>🔒 Pagamento retido · Liberação no embarque via PIN</span>
                                    <span className="text-[10px] text-amber-300/90 shrink-0">
                                      Digite o PIN de 4 dígitos
                                    </span>
                                  </div>
                                )}

                                {/* Selo de Quórum em Passeios + Decisão do Comandante */}
                                {quorum && (
                                  <div
                                    className={`rounded-xl px-3 py-2 text-[11px] font-bold border space-y-2 ${
                                      quorum.quorumMet || b.saida_autorizada_sem_quorum
                                        ? "bg-[#00E676]/10 border-[#00E676]/35 text-[#00E676]"
                                        : "bg-amber-400/10 border-amber-400/35 text-amber-200"
                                    }`}
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="inline-flex items-center gap-1.5">
                                        <Users size={12} />
                                        Quórum: {quorum.confirmedPassengers} / {quorum.maxPassengers} passageiros
                                      </span>
                                      <span>
                                        {quorum.quorumMet
                                          ? "Mínimo atingido ✅"
                                          : b.saida_autorizada_sem_quorum
                                            ? "Saída liberada pelo comandante ✅"
                                            : `Faltam ${quorum.missingForMin} pax`}
                                      </span>
                                    </div>
                                    {!quorum.quorumMet &&
                                      !b.saida_autorizada_sem_quorum &&
                                      b.status !== "cancelled" &&
                                      b.status !== "completed" && (
                                        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-amber-400/20">
                                          <button
                                            type="button"
                                            data-testid={`barcos-quorum-proceed-btn-${b.id}`}
                                            onClick={() =>
                                              setQuorumActionModal({ booking: b, mode: "proceed" })
                                            }
                                            className="flex-1 min-w-[130px] px-2.5 py-1.5 rounded-lg bg-[#00E676] text-[#09090B] font-sans text-[11px] font-extrabold border-0 cursor-pointer"
                                          >
                                            Confirmar saída mesmo assim
                                          </button>
                                          <button
                                            type="button"
                                            data-testid={`barcos-quorum-cancel-btn-${b.id}`}
                                            onClick={() =>
                                              setQuorumActionModal({ booking: b, mode: "cancel" })
                                            }
                                            className="flex-1 min-w-[130px] px-2.5 py-1.5 rounded-lg bg-rose-500/20 border border-rose-500/40 text-rose-200 font-sans text-[11px] font-bold cursor-pointer"
                                          >
                                            Cancelar e reembolsar 100%
                                          </button>
                                        </div>
                                      )}
                                  </div>
                                )}

                                {/* Badge de Cancelamento / Mau Tempo */}
                                {(b.cancelamento_tipo || b.reagendamento_solicitado) && (
                                  <div className="rounded-xl bg-sky-500/10 border border-sky-500/35 px-3 py-2 text-[11px] text-sky-200 flex flex-wrap items-center justify-between gap-2">
                                    <span className="font-bold inline-flex items-center gap-1.5">
                                      <CloudRain size={12} />
                                      {b.cancelamento_tipo === "mau_tempo"
                                        ? b.reagendamento_solicitado
                                          ? "Reagendamento por Mau Tempo (sem penalidade)"
                                          : "Cancelado por Mau Tempo (Reembolso 100%)"
                                        : b.cancelamento_tipo === "quorum_insuficiente"
                                          ? "Cancelado por quórum insuficiente (Reembolso 100%)"
                                          : `Cancelamento (${b.reembolso_pct_aplicado ?? 0}% reembolso)`}
                                    </span>
                                    {b.cancelamento_motivo && (
                                      <span className="text-zinc-300 text-[10px]">
                                        {b.cancelamento_motivo}
                                      </span>
                                    )}
                                  </div>
                                )}

                                {/* Detalhes de Encomenda Marítima (Fotos + Dimensões + Peso) */}
                                {b.tipo_servico === "encomenda" && (
                                  <div
                                    data-testid={`barcos-vender-encomenda-details-${b.id}`}
                                    className="rounded-xl bg-[#09090B] border border-zinc-800 p-2.5 text-[11px] text-zinc-300 space-y-2"
                                  >
                                    <p className="m-0 font-bold text-amber-200 inline-flex items-center gap-1 flex-wrap">
                                      <Package size={12} /> {b.encomenda_descricao || "Volume marítimo"}
                                      {b.encomenda_peso_kg ? ` · ${b.encomenda_peso_kg} kg` : ""}
                                      {b.encomenda_dimensoes_cm && (
                                        <span className="font-mono text-zinc-300">
                                          · {b.encomenda_dimensoes_cm.comprimento}×{b.encomenda_dimensoes_cm.largura}×{b.encomenda_dimensoes_cm.altura} cm
                                        </span>
                                      )}
                                    </p>
                                    {b.encomenda_destinatario_nome && (
                                      <p className="m-0 text-zinc-400">
                                        Destinatário: {b.encomenda_destinatario_nome}
                                      </p>
                                    )}
                                    {Array.isArray(b.encomenda_fotos) && b.encomenda_fotos.length > 0 && (
                                      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
                                        {b.encomenda_fotos.map((url, fIdx) => (
                                          <button
                                            key={`${b.id}-foto-${fIdx}`}
                                            type="button"
                                            onClick={() => setPreviewPhotoUrl(url)}
                                            className="relative w-12 h-12 rounded-lg overflow-hidden border border-zinc-700 bg-zinc-900 shrink-0 p-0 cursor-pointer group"
                                            aria-label={`Ver foto ${fIdx + 1} da encomenda`}
                                          >
                                            <img
                                              src={url}
                                              alt={`Encomenda ${fIdx + 1}`}
                                              className="w-full h-full object-cover"
                                            />
                                            <span className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                                              <Eye size={12} className="text-white" />
                                            </span>
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                )}

                                {/* Botões Operacionais + Mau Tempo + WhatsApp */}
                                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-800">
                                  {(b.status === "confirmed" || b.status === "waiting_min_passengers") && (
                                    <button
                                      type="button"
                                      data-testid={`barcos-vender-boarding-btn-${b.id}`}
                                      onClick={() => void handleAdvanceStatus(b, "boarding")}
                                      className="flex-1 min-w-[130px] h-9 px-3 rounded-xl bg-sky-400 text-zinc-950 font-sans text-xs font-extrabold border-0 cursor-pointer"
                                    >
                                      Iniciar Embarque
                                    </button>
                                  )}
                                  {b.status === "boarding" && (
                                    <button
                                      type="button"
                                      data-testid={`barcos-vender-navigate-btn-${b.id}`}
                                      onClick={() => void handleAdvanceStatus(b, "in_progress")}
                                      className="flex-1 min-w-[130px] h-9 px-3 rounded-xl bg-amber-400 text-zinc-950 font-sans text-xs font-extrabold border-0 cursor-pointer"
                                    >
                                      Em Navegação
                                    </button>
                                  )}
                                  {(b.status === "confirmed" || b.status === "boarding" || b.status === "in_progress") &&
                                    isBarcoPaymentConfirmed(b.payment_status) && (
                                    <button
                                      type="button"
                                      data-testid={`barcos-vender-conclude-pin-btn-${b.id}`}
                                      onClick={() => {
                                        setPinModalBooking(b);
                                        setPinInput("");
                                        setPinError(null);
                                      }}
                                      className="flex-1 min-w-[140px] h-9 px-3 rounded-xl bg-[#00E676] text-[#09090B] font-sans text-xs font-extrabold border-0 cursor-pointer inline-flex items-center justify-center gap-1.5"
                                    >
                                      <KeyRound size={13} />
                                      <span>Validar PIN &amp; Liberar</span>
                                    </button>
                                  )}
                                  {b.status !== "completed" && b.status !== "cancelled" && (
                                    <button
                                      type="button"
                                      data-testid={`barcos-weather-cancel-btn-${b.id}`}
                                      onClick={() => {
                                        setWeatherModalBooking(b);
                                        setWeatherMotivo("Aviso de ressaca / chuva forte / Marinha");
                                      }}
                                      className="h-9 px-3 rounded-xl bg-sky-500/15 border border-sky-500/40 text-sky-200 font-sans text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                                    >
                                      <CloudRain size={13} />
                                      <span>Mau Tempo</span>
                                    </button>
                                  )}
                                  {waLink && (
                                    <a
                                      href={waLink}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="h-9 px-3 rounded-xl bg-[#09090B] border border-[#00E676]/40 text-[#00E676] font-sans text-xs font-bold inline-flex items-center gap-1.5 no-underline"
                                    >
                                      <MessageCircle size={13} />
                                      <span>WhatsApp</span>
                                    </a>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  </>
                )}
              </div>
            )}

            {/* ============================================================
                ABA 2: ROTEIROS & COMBOS (BRUTO ↔ LÍQUIDO)
               ============================================================ */}
            {activeTab === "roteiros" && (
              <div className="space-y-4" data-testid="barcos-vender-roteiros-panel">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-sans text-base font-extrabold text-white m-0">
                      Meus Roteiros de Passeio
                    </h2>
                    <p className="text-xs text-zinc-400 m-0">
                      Individual, Grupo Fechado e Combos com cálculo Bruto ↔ Líquido.
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="barcos-vender-new-route-btn"
                    disabled={!selectedBoat}
                    onClick={() => openRouteModal()}
                    className="px-3.5 py-2 rounded-xl bg-[#00E676] text-[#09090B] font-sans text-xs font-extrabold border-0 cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-45 shrink-0"
                  >
                    <Plus size={14} />
                    <span>Novo Roteiro</span>
                  </button>
                </div>

                {boatRoutes.length === 0 ? (
                  <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-8 text-center text-xs text-zinc-500">
                    Nenhum roteiro cadastrado para esta embarcação. Clique em "+ Novo Roteiro".
                  </div>
                ) : (
                  <div className="space-y-3">
                    {boatRoutes.map((r) => (
                      <div
                        key={r.id}
                        className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="font-sans text-sm font-extrabold text-white m-0">
                                {r.titulo}
                              </h3>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                  r.ativo
                                    ? "bg-[#00E676]/15 border-[#00E676]/40 text-[#00E676]"
                                    : "bg-zinc-900 border-zinc-700 text-zinc-400"
                                }`}
                              >
                                {r.ativo ? "Ativo" : "Pausado"}
                              </span>
                            </div>
                            <p className="text-[11px] text-zinc-400 m-0 mt-1">
                              <MapPin size={11} className="inline mr-1 text-[#00E676]" />
                              {r.ponto_embarque} · {r.min_passageiros}–{r.max_passageiros} pax ·{" "}
                              {Math.round((r.duracao_minutos || 240) / 60)}h
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleToggleRouteActive(r)}
                            className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold border cursor-pointer ${
                              r.ativo
                                ? "bg-[#00E676]/15 border-[#00E676]/40 text-[#00E676]"
                                : "bg-zinc-900 border-zinc-700 text-zinc-300"
                            }`}
                          >
                            {r.ativo ? "ON" : "OFF"}
                          </button>
                        </div>

                        <div className="grid grid-cols-3 gap-2 text-[11px]">
                          <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-2">
                            <span className="text-zinc-500 block text-[10px]">Individual</span>
                            <strong className="font-mono text-[#00E676]">
                              {r.aceita_individual ? formatBarcoBrl(r.preco_individual) : "—"}
                            </strong>
                          </div>
                          <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-2">
                            <span className="text-zinc-500 block text-[10px]">Privativo</span>
                            <strong className="font-mono text-sky-300">
                              {r.aceita_grupo_fechado ? formatBarcoBrl(r.preco_grupo_fechado) : "—"}
                            </strong>
                          </div>
                          <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-2">
                            <span className="text-zinc-500 block text-[10px]">Combos</span>
                            <strong className="font-mono text-amber-300">
                              {(r.combos || []).length} pacote(s)
                            </strong>
                          </div>
                        </div>

                        {Array.isArray(r.itens_inclusos) && r.itens_inclusos.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {r.itens_inclusos.map((item) => (
                              <span
                                key={`${r.id}-inc-${item}`}
                                className="px-2 py-0.5 rounded-full bg-[#00E676]/10 border border-[#00E676]/30 text-[#00E676] text-[10px] font-bold"
                              >
                                ✓ {item}
                              </span>
                            ))}
                          </div>
                        )}

                        <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-800">
                          <button
                            type="button"
                            onClick={() => openRouteModal(r)}
                            className="px-3 py-1.5 rounded-xl bg-[#09090B] border border-zinc-700 text-zinc-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 size={12} /> Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDuplicateRoute(r)}
                            className="px-3 py-1.5 rounded-xl bg-[#09090B] border border-zinc-700 text-zinc-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Copy size={12} /> Duplicar
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteRouteTarget(r)}
                            className="px-3 py-1.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 size={12} /> Excluir
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ============================================================
                ABA 3: ROTAS & TARIFAS (TÁXI BOAT & ENCOMENDAS)
               ============================================================ */}
            {activeTab === "rotas" && (
              <div className="space-y-4" data-testid="barcos-vender-rotas-panel">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-sans text-base font-extrabold text-white m-0">
                      Rotas &amp; Tarifas (Táxi Boat e Encomendas)
                    </h2>
                    <p className="text-xs text-zinc-400 m-0">
                      Preço fechado origem → destino com cálculo Bruto ↔ Líquido.
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="barcos-vender-new-rota-tarifa-btn"
                    disabled={!selectedBoat}
                    onClick={() => openRotaTarifaModal()}
                    className="px-3.5 py-2 rounded-xl bg-[#00E676] text-[#09090B] font-sans text-xs font-extrabold border-0 cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-45 shrink-0"
                  >
                    <Plus size={14} />
                    <span>Nova Rota</span>
                  </button>
                </div>

                {boatRotasTarifas.length === 0 ? (
                  <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-8 text-center text-xs text-zinc-500 space-y-2">
                    <p className="m-0">
                      Nenhuma rota ponto-a-ponto publicada para esta embarcação ainda.
                    </p>
                    <p className="m-0 text-[11px] text-zinc-400">
                      Cadastre trechos como <strong>Cais do Itaguá → Ilha Anchieta</strong> ou <strong>Picinguaba → Ilha das Couves</strong> para aparecer nas abas Táxi Boat e Encomendas.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {boatRotasTarifas.map((rt) => (
                      <div
                        key={rt.id}
                        data-testid={`barcos-vender-rota-card-${rt.id}`}
                        className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="font-sans text-sm font-extrabold text-white m-0">
                                {rt.origem_local} → {rt.destino_local}
                              </h3>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                  rt.ativo
                                    ? "bg-[#00E676]/15 border-[#00E676]/40 text-[#00E676]"
                                    : "bg-zinc-900 border-zinc-700 text-zinc-400"
                                }`}
                              >
                                {rt.ativo ? "Ativa" : "Pausada"}
                              </span>
                            </div>
                            <p className="text-[11px] text-zinc-400 m-0 mt-1">
                              Tempo estimado: ~{rt.tempo_estimado_min || 20} min
                              {rt.observacoes ? ` · ${rt.observacoes}` : ""}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleToggleRotaTarifaAtivo(rt)}
                            className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold border cursor-pointer ${
                              rt.ativo
                                ? "bg-[#00E676]/15 border-[#00E676]/40 text-[#00E676]"
                                : "bg-zinc-900 border-zinc-700 text-zinc-300"
                            }`}
                          >
                            {rt.ativo ? "ON" : "OFF"}
                          </button>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-[11px]">
                          <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-2.5">
                            <span className="text-zinc-500 block text-[10px]">Táxi Boat</span>
                            <strong className="font-mono text-sky-300">
                              {rt.aceita_taxi_boat && rt.preco_taxi_boat
                                ? formatBarcoBrl(rt.preco_taxi_boat)
                                : "Não atendido"}
                            </strong>
                          </div>
                          <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-2.5">
                            <span className="text-zinc-500 block text-[10px]">Encomenda</span>
                            <strong className="font-mono text-amber-300">
                              {rt.aceita_encomenda && rt.preco_encomenda
                                ? formatBarcoBrl(rt.preco_encomenda)
                                : "Não atendido"}
                            </strong>
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-800">
                          <button
                            type="button"
                            onClick={() => openRotaTarifaModal(rt)}
                            className="px-3 py-1.5 rounded-xl bg-[#09090B] border border-zinc-700 text-zinc-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 size={12} /> Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteRotaTarifaTarget(rt)}
                            className="px-3 py-1.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 size={12} /> Excluir
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ============================================================
                ABA 4: GESTÃO & DOCS (REGRAS + 5 DOCS NÃO RESTRITIVOS)
               ============================================================ */}
            {activeTab === "kyc" && (
              <div className="space-y-4" data-testid="barcos-vender-kyc-panel">
                {/* Banner de Status KYC */}
                {!creatingNewBoat && selectedBoat && (
                  <div
                    data-testid="barcos-vender-kyc-banner"
                    className={`rounded-2xl p-4 border flex items-start gap-3 ${
                      selectedBoat.kyc_status === "approved"
                        ? "bg-[#00E676]/10 border-[#00E676]/40 text-[#00E676]"
                        : selectedBoat.kyc_status === "rejected"
                          ? "bg-rose-500/10 border-rose-500/40 text-rose-200"
                          : "bg-amber-400/10 border-amber-400/40 text-amber-200"
                    }`}
                  >
                    {selectedBoat.kyc_status === "approved" ? (
                      <CheckCircle2 size={18} className="shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle size={18} className="shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 text-xs space-y-1">
                      <p className="font-extrabold m-0">
                        {selectedBoat.kyc_status === "approved"
                          ? "KYC Náutico Aprovado ✅"
                          : selectedBoat.kyc_status === "rejected"
                            ? "KYC Náutico Reprovado — ajuste e reenvie"
                            : "Em análise pelo Admin ⏳"}
                      </p>
                      {selectedBoat.kyc_observacoes && (
                        <p className="m-0 text-zinc-200">
                          Motivo/Obs.: {selectedBoat.kyc_observacoes}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {uid && (
                  <ProviderKycDocumentsCard
                    userId={uid}
                    category="barcos"
                    boatId={selectedBoat?.id ?? null}
                  />
                )}

                <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-sans text-sm font-extrabold text-white m-0">
                      {creatingNewBoat ? "Cadastrar Nova Embarcação" : "Dados da Embarcação & Capitania"}
                    </h2>
                    {creatingNewBoat && boats.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setCreatingNewBoat(false)}
                        className="text-xs text-zinc-400 hover:text-white bg-transparent border-0 cursor-pointer"
                      >
                        Cancelar nova
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block space-y-1 sm:col-span-2">
                      <span className="text-xs font-bold text-zinc-300">Nome da Embarcação *</span>
                      <input
                        data-testid="barcos-kyc-nome-input"
                        type="text"
                        value={boatNome}
                        onChange={(e) => setBoatNome(e.target.value)}
                        placeholder="Ex.: Caiçara Express 28"
                        className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-sm text-white outline-none focus:border-[#00E676]"
                      />
                    </label>

                    <label className="block space-y-1">
                      <span className="text-xs font-bold text-zinc-300">Tipo de Embarcação *</span>
                      <select
                        data-testid="barcos-kyc-tipo-select"
                        value={boatTipo}
                        onChange={(e) => setBoatTipo(e.target.value as BarcoTipoKey)}
                        className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                      >
                        {BOAT_TYPES.map((bt) => (
                          <option key={bt.key} value={bt.key}>
                            {bt.emoji} {bt.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <div className="grid grid-cols-2 gap-2">
                      <label className="block space-y-1">
                        <span className="text-xs font-bold text-zinc-300">Mín. Pax *</span>
                        <input
                          type="number"
                          min={1}
                          value={boatMinPax}
                          onChange={(e) => setBoatMinPax(e.target.value)}
                          className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs font-mono text-white outline-none"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-xs font-bold text-zinc-300">Máx. Pax *</span>
                        <input
                          type="number"
                          min={1}
                          value={boatMaxPax}
                          onChange={(e) => setBoatMaxPax(e.target.value)}
                          className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs font-mono text-white outline-none"
                        />
                      </label>
                    </div>

                    <label className="block space-y-1">
                      <span className="text-xs font-bold text-zinc-300">Inscrição Capitania (TIE/TIEM)</span>
                      <input
                        data-testid="barcos-kyc-tie-input"
                        type="text"
                        value={boatInscricao}
                        onChange={(e) => setBoatInscricao(e.target.value)}
                        placeholder="Ex.: 381M2026001245"
                        className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs font-mono text-white outline-none"
                      />
                    </label>

                    <label className="block space-y-1">
                      <span className="text-xs font-bold text-zinc-300">Categoria de Habilitação</span>
                      <select
                        value={boatHabilitacao}
                        onChange={(e) => setBoatHabilitacao(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                      >
                        {HABILITACAO_OPTIONS.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block space-y-1 sm:col-span-2">
                      <span className="text-xs font-bold text-zinc-300">Ponto de Embarque Principal</span>
                      <select
                        value={boatPonto}
                        onChange={(e) => setBoatPonto(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                      >
                        {UBATUBA_BOARDING_POINTS.map((p) => (
                          <option key={p.id} value={p.nome}>
                            {p.nome} ({p.regiao})
                          </option>
                        ))}
                        <option value="__custom__">Outro ponto / praia em Ubatuba...</option>
                      </select>
                      {boatPonto === "__custom__" && (
                        <input
                          type="text"
                          value={boatPontoLivre}
                          onChange={(e) => setBoatPontoLivre(e.target.value)}
                          placeholder="Digite o nome do píer ou praia"
                          className="w-full h-10 px-3 mt-1.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                        />
                      )}
                    </label>

                    <label className="block space-y-1 sm:col-span-2">
                      <span className="text-xs font-bold text-zinc-300">
                        Endereço exato de embarque / referência (exibido no Táxi Boat)
                      </span>
                      <input
                        data-testid="barcos-kyc-endereco-embarque-input"
                        type="text"
                        value={boatEnderecoEmbarque}
                        onChange={(e) => setBoatEnderecoEmbarque(e.target.value)}
                        placeholder="Ex.: Av. Leovigildo Dias Vieira, Píer 2 — Itaguá, Ubatuba - SP"
                        className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none focus:border-[#00E676]"
                      />
                    </label>

                    <label className="block space-y-1 sm:col-span-2">
                      <span className="text-xs font-bold text-zinc-300">
                        Telefone / WhatsApp para confirmação de embarque
                      </span>
                      <input
                        data-testid="barcos-kyc-contato-input"
                        type="tel"
                        value={boatContatoConfirmacao}
                        onChange={(e) => setBoatContatoConfirmacao(e.target.value)}
                        placeholder="Ex.: (12) 99123-4567"
                        className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none focus:border-[#00E676]"
                      />
                    </label>
                  </div>

                  {/* Regras de Reserva & Cancelamento Configuráveis */}
                  <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-3">
                    <div>
                      <p className="text-xs font-extrabold text-white m-0">
                        Regras de Reserva &amp; Cancelamento (Pelo Cliente)
                      </p>
                      <p className="text-[11px] text-zinc-400 m-0 mt-0.5">
                        Exibidas transparentemente ao turista antes do pagamento. Mau tempo / força maior tem sempre 100% de reembolso ou reagendamento.
                      </p>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <label className="block space-y-1">
                        <span className="text-[10px] font-bold text-zinc-300">Antecedência mín. (h)</span>
                        <input
                          data-testid="barcos-policy-advance-hours"
                          type="number"
                          min={0}
                          max={72}
                          value={boatAdvanceHours}
                          onChange={(e) => setBoatAdvanceHours(e.target.value)}
                          className="w-full h-9 px-2.5 rounded-lg bg-[#121215] border border-zinc-700 text-xs font-mono text-white outline-none"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[10px] font-bold text-zinc-300">100% até (h antes)</span>
                        <input
                          data-testid="barcos-policy-full-hours"
                          type="number"
                          min={0}
                          max={168}
                          value={boatCancelFullHours}
                          onChange={(e) => setBoatCancelFullHours(e.target.value)}
                          className="w-full h-9 px-2.5 rounded-lg bg-[#121215] border border-zinc-700 text-xs font-mono text-white outline-none"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[10px] font-bold text-zinc-300">Parcial até (h antes)</span>
                        <input
                          data-testid="barcos-policy-partial-hours"
                          type="number"
                          min={0}
                          max={168}
                          value={boatCancelPartialHours}
                          onChange={(e) => setBoatCancelPartialHours(e.target.value)}
                          className="w-full h-9 px-2.5 rounded-lg bg-[#121215] border border-zinc-700 text-xs font-mono text-white outline-none"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[10px] font-bold text-zinc-300">% Parcial</span>
                        <input
                          data-testid="barcos-policy-partial-pct"
                          type="number"
                          min={0}
                          max={100}
                          value={boatCancelPartialPct}
                          onChange={(e) => setBoatCancelPartialPct(e.target.value)}
                          className="w-full h-9 px-2.5 rounded-lg bg-[#121215] border border-zinc-700 text-xs font-mono text-white outline-none"
                        />
                      </label>
                    </div>
                    <p
                      data-testid="barcos-policy-preview"
                      className="text-[11px] text-[#00E676] m-0 rounded-lg bg-[#00E676]/10 border border-[#00E676]/25 px-2.5 py-1.5"
                    >
                      {formatBarcoCancellationPolicySummary({
                        cancel_full_hours: Number.parseInt(boatCancelFullHours || "24", 10),
                        cancel_partial_hours: Number.parseInt(boatCancelPartialHours || "12", 10),
                        cancel_partial_pct: Number.parseInt(boatCancelPartialPct || "50", 10),
                      })}
                    </p>
                  </div>

                  {/* Documentação Náutica (5 Docs — NÃO RESTRITIVA) */}
                  <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-extrabold text-white m-0 inline-flex items-center gap-1.5">
                          <ShieldCheck size={14} className="text-[#00E676]" />
                          Documentação Náutica (5 itens — Opcional / Não Restritiva)
                        </p>
                      </div>
                      <label className="px-2.5 py-1 rounded-lg border border-zinc-700 bg-[#121215] text-[10px] font-bold text-amber-200 cursor-pointer shrink-0">
                        + Foto extra ({boatFotos.length})
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => void handleUploadFile(e.target.files?.[0], "foto")}
                        />
                      </label>
                    </div>

                    <div
                      data-testid="barcos-kyc-nonrestrictive-banner"
                      className="rounded-xl bg-sky-500/10 border border-sky-500/30 px-3 py-2 text-[11px] text-sky-200 leading-relaxed"
                    >
                      {BARCO_KYC_NON_RESTRICTIVE_NOTICE}
                    </div>

                    <div className="space-y-2">
                      {BARCO_KYC_DOC_DEFINITIONS.map((doc) => {
                        const state = boatKycDocs[doc.key] || { url: null, nao_possui: false };
                        const hasFile = Boolean(state.url && !state.nao_possui);
                        return (
                          <div
                            key={doc.key}
                            data-testid={`barcos-kyc-doc-row-${doc.key}`}
                            className="rounded-xl border border-zinc-800 bg-[#121215] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-white m-0">{doc.label}</p>
                              <p className="text-[11px] text-zinc-400 m-0 mt-0.5">{doc.description}</p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 flex-wrap">
                              <label
                                className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                                  state.nao_possui
                                    ? "opacity-45 pointer-events-none bg-zinc-900 border-zinc-800 text-zinc-500"
                                    : hasFile
                                      ? "bg-[#00E676]/15 border-[#00E676]/40 text-[#00E676]"
                                      : "bg-[#09090B] border-zinc-700 text-zinc-200 hover:border-[#00E676]/50"
                                }`}
                              >
                                <Upload size={12} />
                                <span>
                                  {uploadingField === doc.key
                                    ? "Enviando..."
                                    : hasFile
                                      ? "Anexado ✅"
                                      : "Anexar"}
                                </span>
                                <input
                                  type="file"
                                  accept={doc.key === "coletes_embarcacao" ? "image/*" : "image/*,application/pdf"}
                                  disabled={state.nao_possui}
                                  className="hidden"
                                  onChange={(e) => void handleUploadFile(e.target.files?.[0], doc.key)}
                                />
                              </label>
                              <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer px-2 py-1.5 rounded-lg bg-[#09090B] border border-zinc-800">
                                <input
                                  type="checkbox"
                                  data-testid={`barcos-kyc-doc-naopossui-${doc.key}`}
                                  checked={state.nao_possui}
                                  onChange={(e) => handleToggleKycNaoPossui(doc.key, e.target.checked)}
                                  className="accent-amber-400"
                                />
                                <span>Não possui</span>
                              </label>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Modalidades & Tarifas Base Bruto ↔ Líquido */}
                  <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-3">
                    <p className="text-xs font-extrabold text-white m-0">
                      Modalidades Atendidas &amp; Tarifas Base
                    </p>
                    <div className="flex flex-wrap gap-3 text-xs">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={boatAceitaPasseio}
                          onChange={(e) => setBoatAceitaPasseio(e.target.checked)}
                          className="accent-[#00E676]"
                        />
                        <span>Aceita Passeios</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={boatAceitaTaxi}
                          onChange={(e) => setBoatAceitaTaxi(e.target.checked)}
                          className="accent-sky-400"
                        />
                        <span>Aceita Táxi Boat</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={boatAceitaEncomenda}
                          onChange={(e) => setBoatAceitaEncomenda(e.target.checked)}
                          className="accent-amber-400"
                        />
                        <span>Aceita Encomendas</span>
                      </label>
                    </div>

                    {boatAceitaTaxi && (
                      <SplitBrutoLiquidoInputs
                        grossLabel="Tarifa Base Táxi Boat Bruto (Cliente)"
                        netLabel="Líquido (Comandante)"
                        grossValue={boatTarifaTaxi}
                        onGrossChange={setBoatTarifaTaxi}
                        grossInputTestId="barcos-kyc-taxi-bruto"
                        netInputTestId="barcos-kyc-taxi-liquido"
                      />
                    )}

                    {boatAceitaEncomenda && (
                      <SplitBrutoLiquidoInputs
                        accent="amber"
                        grossLabel="Tarifa Base Encomenda Bruto (Cliente)"
                        netLabel="Líquido (Comandante)"
                        grossValue={boatTarifaEncomenda}
                        onGrossChange={setBoatTarifaEncomenda}
                        grossInputTestId="barcos-kyc-encomenda-bruto"
                        netInputTestId="barcos-kyc-encomenda-liquido"
                        hideLegend={boatAceitaTaxi}
                      />
                    )}
                  </div>

                  <button
                    type="button"
                    data-testid="barcos-kyc-save-btn"
                    disabled={savingBoat}
                    onClick={() => void handleSaveBoatKyc()}
                    className="w-full h-11 rounded-xl bg-[#00E676] text-[#09090B] font-sans text-sm font-extrabold border-0 cursor-pointer inline-flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {savingBoat ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
                    <span>{creatingNewBoat ? "Enviar Cadastro & KYC Náutico" : "Salvar Alterações"}</span>
                  </button>
                </div>
              </div>
            )}

            {/* ============================================================
                ABA 4: EXTRATO (FINANCEIRO, RECIBO, NFS-e & WHATSAPP)
               ============================================================ */}
            {activeTab === "extrato" && (
              <div className="space-y-4" data-testid="barcos-vender-extrato-panel">
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-3">
                    <span className="text-[10px] text-zinc-400 block">Bruto Pago</span>
                    <strong className="font-mono text-sm text-white">
                      {formatBarcoBrl(extratoTotals.bruto)}
                    </strong>
                  </div>
                  <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-3">
                    <span className="text-[10px] text-zinc-400 block">Taxa UBT</span>
                    <strong className="font-mono text-sm text-amber-300">
                      {formatBarcoBrl(extratoTotals.taxa)}
                    </strong>
                  </div>
                  <div className="rounded-2xl bg-[#121215] border border-[#00E676]/35 p-3">
                    <span className="text-[10px] text-[#00E676] block">Líquido</span>
                    <strong className="font-mono text-sm text-[#00E676]">
                      {formatBarcoBrl(extratoTotals.liquido)}
                    </strong>
                  </div>
                </div>

                {paidBookings.length === 0 ? (
                  <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-8 text-center text-xs text-zinc-500">
                    Nenhuma reserva paga registrada ainda no seu extrato.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {paidBookings.map((b) => {
                      const receiptOrder = buildBookingReceiptOrder(b);
                      const storeName = selectedBoat?.nome_embarcacao || "Barcos UBT";
                      const waUrl = buildOrderReceiptWhatsAppUrl({
                        phone: b.customer_phone,
                        storeName,
                        order: receiptOrder,
                      });
                      const vBruto = Number(b.valor_bruto || 0);
                      const vTaxa =
                        b.taxa_ubt_valor !== null && b.taxa_ubt_valor !== undefined
                          ? Number(b.taxa_ubt_valor)
                          : roundCurrency2(vBruto * (split.ubtPct / 100));
                      const vLiq =
                        b.valor_liquido_prestador !== null && b.valor_liquido_prestador !== undefined
                          ? Number(b.valor_liquido_prestador)
                          : roundCurrency2(vBruto - vTaxa);

                      return (
                        <div
                          key={b.id}
                          data-testid={`barcos-extrato-card-${b.id}`}
                          className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-xs font-extrabold text-white m-0">
                                {BARCO_TIPO_SERVICO_LABELS[b.tipo_servico]} ·{" "}
                                {b.roteiro_titulo || `${b.origem_local || ""} → ${b.destino_local || ""}`}
                              </p>
                              <p className="text-[11px] text-zinc-400 m-0 mt-0.5">
                                {b.customer_name} · {b.data_agendada} · #{b.codigo_curto || b.id.slice(0, 6).toUpperCase()}
                              </p>
                            </div>
                            <div className="text-right shrink-0 font-mono text-xs">
                              <div className="font-extrabold text-[#00E676]">
                                Líq. {formatBarcoBrl(vLiq)}
                              </div>
                              <div className="text-[10px] text-zinc-400">
                                Bruto {formatBarcoBrl(vBruto)} · Taxa {formatBarcoBrl(vTaxa)}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-800">
                            <button
                              type="button"
                              data-testid={`barcos-extrato-receipt-btn-${b.id}`}
                              onClick={() => setReceiptBooking(b)}
                              className="px-3 py-1.5 rounded-xl bg-[#09090B] border border-zinc-700 text-zinc-100 font-sans text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <FileText size={12} /> Recibo
                            </button>

                            {b.nfse?.status === "authorized" && b.nfse?.danfse_pdf_path ? (
                              <button
                                type="button"
                                data-testid={`barcos-extrato-nfse-btn-${b.id}`}
                                disabled={nfseOpeningId === b.id}
                                onClick={() => void handleOpenNfsePdf(b)}
                                className="px-3 py-1.5 rounded-xl bg-sky-500/15 border border-sky-500/40 text-sky-200 font-sans text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Download size={12} /> Baixar NFS-e (PDF)
                              </button>
                            ) : (
                              <span className="px-2.5 py-1 rounded-xl bg-zinc-900 border border-zinc-800 text-[10px] text-zinc-400 font-bold">
                                NFS-e: {b.nfse?.status || "Aguardando conclusão"}
                              </span>
                            )}

                            {waUrl && (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                data-testid={`barcos-extrato-wa-btn-${b.id}`}
                                className="px-3 py-1.5 rounded-xl bg-[#00E676]/15 border border-[#00E676]/40 text-[#00E676] font-sans text-xs font-bold inline-flex items-center gap-1.5 no-underline"
                              >
                                <MessageCircle size={12} /> Enviar via WhatsApp
                                <ExternalLink size={11} />
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </main>

      {/* MODAL: CRIAR / EDITAR ROTEIRO (BOTTOM-SHEET MOBILE-FIRST) */}
      {routeModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="barcos-vender-route-modal"
          className="fixed inset-0 z-[2200] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full max-w-xl max-h-[90dvh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl bg-[#121215] border border-zinc-800 shadow-2xl">
            <div className="shrink-0 px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
              <h3 className="font-sans text-base font-extrabold text-white m-0">
                {editingRouteId ? "Editar Roteiro" : "Novo Roteiro de Passeio"}
              </h3>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setRouteModalOpen(false)}
                className="w-8 h-8 rounded-xl bg-[#09090B] border border-zinc-800 text-zinc-300 flex items-center justify-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
              <label className="block space-y-1">
                <span className="text-xs font-bold text-zinc-300">Título do Roteiro *</span>
                <input
                  data-testid="barcos-route-titulo-input"
                  type="text"
                  value={routeTitulo}
                  onChange={(e) => setRouteTitulo(e.target.value)}
                  placeholder="Ex.: Ilha Anchieta + Praia das Sete Fontes"
                  className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-sm text-white outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-bold text-zinc-300">Descrição</span>
                <textarea
                  rows={2}
                  value={routeDescricao}
                  onChange={(e) => setRouteDescricao(e.target.value)}
                  className="w-full p-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none resize-none"
                />
              </label>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Ponto de Embarque</span>
                  <select
                    value={routePonto}
                    onChange={(e) => setRoutePonto(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                  >
                    {UBATUBA_BOARDING_POINTS.map((p) => (
                      <option key={p.id} value={p.nome}>
                        {p.nome}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Duração (min)</span>
                  <input
                    type="number"
                    min={30}
                    value={routeDuracao}
                    onChange={(e) => setRouteDuracao(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs font-mono text-white outline-none"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-bold text-zinc-300">Paradas (separadas por vírgula)</span>
                <input
                  type="text"
                  value={routeParadasText}
                  onChange={(e) => setRouteParadasText(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                />
              </label>

              {/* Itens Inclusos (Chips Multi-Seleção) */}
              <div className="space-y-1.5">
                <span className="text-xs font-bold text-zinc-300 block">Itens Inclusos no Passeio</span>
                <div className="flex flex-wrap gap-1.5">
                  {BARCO_ITENS_INCLUSOS_OPTIONS.map((item) => {
                    const active = routeItensInclusos.includes(item);
                    return (
                      <button
                        key={item}
                        type="button"
                        data-testid={`barcos-route-item-chip-${item}`}
                        onClick={() =>
                          setRouteItensInclusos((prev) =>
                            prev.includes(item)
                              ? prev.filter((x) => x !== item)
                              : [...prev, item],
                          )
                        }
                        className={`px-2.5 py-1 rounded-full text-[11px] font-sans font-bold border cursor-pointer transition ${
                          active
                            ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                            : "bg-[#09090B] text-zinc-300 border-zinc-800 hover:border-zinc-600"
                        }`}
                      >
                        {active ? "✓ " : "+ "}
                        {item}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Horários</span>
                  <input
                    type="text"
                    value={routeHorarios}
                    onChange={(e) => setRouteHorarios(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs font-mono text-white outline-none"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Mín. Pax</span>
                  <input
                    type="number"
                    min={1}
                    max={selectedBoat?.capacidade_max_passageiros || 50}
                    value={routeMinPax}
                    onChange={(e) => setRouteMinPax(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs font-mono text-white outline-none"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Máx. Pax</span>
                  <input
                    type="number"
                    min={1}
                    max={selectedBoat?.capacidade_max_passageiros || 50}
                    value={routeMaxPax}
                    onChange={(e) => setRouteMaxPax(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs font-mono text-white outline-none"
                  />
                </label>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {DIAS_SEMANA_BARCOS.map((d) => {
                  const active = routeDias.includes(d.key);
                  return (
                    <button
                      key={d.key}
                      type="button"
                      onClick={() =>
                        setRouteDias((prev) =>
                          prev.includes(d.key) ? prev.filter((k) => k !== d.key) : [...prev, d.key],
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                        active
                          ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                          : "bg-[#09090B] text-zinc-400 border-zinc-800"
                      }`}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>

              {/* Bloco 1: Individual */}
              <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-2">
                <label className="inline-flex items-center gap-2 text-xs font-extrabold text-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={routeAceitaIndiv}
                    onChange={(e) => setRouteAceitaIndiv(e.target.checked)}
                    className="accent-[#00E676]"
                  />
                  <span>1. Individual (por passageiro)</span>
                </label>
                {routeAceitaIndiv && (
                  <SplitBrutoLiquidoInputs
                    grossLabel="Individual Bruto (Cliente)"
                    netLabel="Líquido (Comandante)"
                    grossValue={routePrecoIndiv}
                    onGrossChange={setRoutePrecoIndiv}
                    grossInputTestId="barcos-vender-route-indiv-bruto"
                    netInputTestId="barcos-vender-route-indiv-liquido"
                  />
                )}
              </div>

              {/* Bloco 2: Grupo Fechado */}
              <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-2">
                <label className="inline-flex items-center gap-2 text-xs font-extrabold text-sky-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={routeAceitaGrupo}
                    onChange={(e) => setRouteAceitaGrupo(e.target.checked)}
                    className="accent-sky-400"
                  />
                  <span>2. Grupo Fechado (Privativo)</span>
                </label>
                {routeAceitaGrupo && (
                  <SplitBrutoLiquidoInputs
                    grossLabel="Grupo Fechado Bruto (Cliente)"
                    netLabel="Líquido (Comandante)"
                    grossValue={routePrecoGrupo}
                    onGrossChange={setRoutePrecoGrupo}
                    grossInputTestId="barcos-vender-route-grupo-bruto"
                    netInputTestId="barcos-vender-route-grupo-liquido"
                  />
                )}
              </div>

              {/* Bloco 3: Combos */}
              <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-amber-300 inline-flex items-center gap-1">
                    <Sparkles size={12} /> 3. Combos / Pacotes
                  </span>
                  <button
                    type="button"
                    data-testid="barcos-vender-add-combo-btn"
                    onClick={() =>
                      setRouteCombos((prev) => [
                        ...prev,
                        {
                          id: `combo-${Date.now()}-${prev.length}`,
                          nome: "Combo Amigos (4 pax)",
                          qtd_passageiros: "4",
                          preco_bruto: "480,00",
                          descricao: "",
                          ativo: true,
                        },
                      ])
                    }
                    className="px-2.5 py-1 rounded-lg bg-amber-400/15 border border-amber-400/40 text-amber-200 text-[11px] font-bold cursor-pointer"
                  >
                    + Adicionar Combo
                  </button>
                </div>

                {routeCombos.map((c, idx) => {
                  const preview = calculateBarcoBookingPrice({
                    mode: "combo",
                    precoIndividual: parseBrlNumberInput(routePrecoIndiv) || 0,
                    combo: {
                      nome: c.nome,
                      qtd_passageiros: Math.max(1, Number.parseInt(c.qtd_passageiros || "1", 10) || 1),
                      preco_bruto: parseBrlNumberInput(c.preco_bruto) || 0,
                    },
                  });
                  return (
                    <div
                      key={c.id}
                      className="rounded-xl bg-[#121215] border border-zinc-800 p-2.5 space-y-2"
                    >
                      <div className="grid grid-cols-12 gap-2 items-end">
                        <label className="col-span-7 block space-y-1">
                          <span className="text-[10px] text-zinc-400">Nome do Combo</span>
                          <input
                            type="text"
                            value={c.nome}
                            onChange={(e) =>
                              setRouteCombos((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, nome: e.target.value } : it)),
                              )
                            }
                            className="w-full h-9 px-2.5 rounded-lg bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                          />
                        </label>
                        <label className="col-span-3 block space-y-1">
                          <span className="text-[10px] text-zinc-400">Pax</span>
                          <input
                            type="number"
                            min={2}
                            value={c.qtd_passageiros}
                            onChange={(e) =>
                              setRouteCombos((prev) =>
                                prev.map((it, i) =>
                                  i === idx ? { ...it, qtd_passageiros: e.target.value } : it,
                                ),
                              )
                            }
                            className="w-full h-9 px-2 rounded-lg bg-[#09090B] border border-zinc-700 text-xs font-mono text-white outline-none"
                          />
                        </label>
                        <button
                          type="button"
                          aria-label="Remover combo"
                          onClick={() =>
                            setRouteCombos((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="col-span-2 h-9 rounded-lg bg-rose-500/15 border border-rose-500/35 text-rose-300 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>

                      <SplitBrutoLiquidoInputs
                        accent="amber"
                        compact
                        grossLabel="Combo Bruto (Cliente)"
                        netLabel="Líquido (Comandante)"
                        grossValue={c.preco_bruto}
                        onGrossChange={(val) =>
                          setRouteCombos((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, preco_bruto: val } : it)),
                          )
                        }
                        grossInputTestId={`barcos-vender-combo-bruto-${idx}`}
                        netInputTestId={`barcos-vender-combo-liquido-${idx}`}
                      />

                      {preview.savingsAmount > 0 && (
                        <p className="text-[11px] font-mono text-[#00E676] m-0">
                          Economia automática: {formatBarcoBrl(preview.savingsAmount)} ({preview.savingsPercent}% OFF vs individual)
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="shrink-0 px-5 py-3.5 border-t border-zinc-800 bg-[#09090B]/95 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setRouteModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-bold text-zinc-300 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="barcos-vender-route-save-btn"
                disabled={savingRoute}
                onClick={() => void handleSaveRoute()}
                className="px-5 py-2 rounded-xl bg-[#00E676] text-[#09090B] font-sans text-xs font-extrabold border-0 cursor-pointer"
              >
                {savingRoute ? "Salvando..." : "Salvar Roteiro"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CONFIRMAR EXCLUSÃO DE ROTEIRO (ZERO window.confirm) */}
      {deleteRouteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[2250] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm max-h-[90dvh] flex flex-col overflow-hidden rounded-3xl bg-[#121215] border border-zinc-800 p-5 space-y-4">
            <h3 className="font-sans text-base font-extrabold text-white m-0">
              Excluir Roteiro?
            </h3>
            <p className="text-xs text-zinc-400 m-0">
              Tem certeza que deseja excluir <strong className="text-white">{deleteRouteTarget.titulo}</strong>? Esta ação não afeta reservas já pagas.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteRouteTarget(null)}
                className="px-4 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-bold text-zinc-300 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDeleteRoute()}
                className="px-4 py-2 rounded-xl bg-rose-500 text-white font-sans text-xs font-extrabold border-0 cursor-pointer"
              >
                Confirmar Exclusão
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CONCLUIR SERVIÇO COM PIN DE 4 DÍGITOS */}
      {pinModalBooking && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="barcos-vender-pin-modal"
          className="fixed inset-0 z-[2250] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm max-h-[90dvh] flex flex-col overflow-hidden rounded-3xl bg-[#121215] border border-zinc-800 shadow-2xl">
            <div className="shrink-0 px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
              <h3 className="font-sans text-base font-extrabold text-white m-0 inline-flex items-center gap-2">
                <KeyRound size={16} className="text-[#00E676]" />
                Concluir com PIN
              </h3>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setPinModalBooking(null)}
                className="w-8 h-8 rounded-xl bg-[#09090B] border border-zinc-800 text-zinc-300 flex items-center justify-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3">
              <p className="text-xs text-zinc-400 m-0">
                Solicite os <strong className="text-white">4 dígitos do PIN</strong> exibido no celular do passageiro/destinatário (<strong className="text-white">{pinModalBooking.customer_name}</strong>).
              </p>
              <input
                data-testid="barcos-vender-pin-input"
                type="text"
                inputMode="numeric"
                maxLength={4}
                value={pinInput}
                onChange={(e) => {
                  setPinInput(e.target.value.replace(/\D/g, "").slice(0, 4));
                  setPinError(null);
                }}
                placeholder="0000"
                className="w-full h-14 text-center font-mono text-2xl tracking-[0.5em] font-extrabold rounded-2xl bg-[#09090B] border border-zinc-700 focus:border-[#00E676] text-[#00E676] outline-none"
              />
              {pinError && (
                <p data-testid="barcos-vender-pin-error" className="text-xs text-rose-300 m-0 font-bold">
                  {pinError}
                </p>
              )}
            </div>

            <div className="shrink-0 px-5 py-3.5 border-t border-zinc-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPinModalBooking(null)}
                className="px-4 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-bold text-zinc-300 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="barcos-vender-pin-confirm-btn"
                disabled={pinSubmitting}
                onClick={() => void handleConcludeWithPin()}
                className="px-5 py-2 rounded-xl bg-[#00E676] text-[#09090B] font-sans text-xs font-extrabold border-0 cursor-pointer"
              >
                {pinSubmitting ? "Validando..." : "Confirmar PIN & Concluir"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CRIAR / EDITAR ROTA & TARIFA (TÁXI BOAT / ENCOMENDAS) */}
      {rotaTarifaModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="barcos-rota-tarifa-modal"
          className="fixed inset-0 z-[2200] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl bg-[#121215] border border-zinc-800 shadow-2xl">
            <div className="shrink-0 px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
              <h3 className="font-sans text-base font-extrabold text-white m-0">
                {editingRotaTarifaId ? "Editar Rota & Tarifa" : "Nova Rota (Táxi Boat / Encomenda)"}
              </h3>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setRotaTarifaModalOpen(false)}
                className="w-8 h-8 rounded-xl bg-[#09090B] border border-zinc-800 text-zinc-300 flex items-center justify-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Origem *</span>
                  <input
                    data-testid="barcos-rt-origem-input"
                    type="text"
                    list="barcos-piers-datalist"
                    value={rtOrigem}
                    onChange={(e) => setRtOrigem(e.target.value)}
                    placeholder="Ex.: Cais do Itaguá"
                    className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none focus:border-[#00E676]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Destino *</span>
                  <input
                    data-testid="barcos-rt-destino-input"
                    type="text"
                    list="barcos-piers-datalist"
                    value={rtDestino}
                    onChange={(e) => setRtDestino(e.target.value)}
                    placeholder="Ex.: Ilha Anchieta"
                    className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none focus:border-[#00E676]"
                  />
                </label>
              </div>
              <datalist id="barcos-piers-datalist">
                {UBATUBA_BOARDING_POINTS.map((p) => (
                  <option key={p.id} value={p.nome} />
                ))}
                <option value="Ilha Anchieta" />
                <option value="Ilha do Prumirim" />
                <option value="Ilha das Couves" />
                <option value="Praia das Sete Fontes" />
              </datalist>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Tempo estimado (min)</span>
                  <input
                    type="number"
                    min={5}
                    value={rtTempoMin}
                    onChange={(e) => setRtTempoMin(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs font-mono text-white outline-none"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Observação (opcional)</span>
                  <input
                    type="text"
                    value={rtObs}
                    onChange={(e) => setRtObs(e.target.value)}
                    placeholder="Ex.: Travessia direta"
                    className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                  />
                </label>
              </div>

              <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-2">
                <label className="inline-flex items-center gap-2 text-xs font-extrabold text-sky-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rtAceitaTaxi}
                    onChange={(e) => setRtAceitaTaxi(e.target.checked)}
                    className="accent-sky-400"
                  />
                  <span>Atender Táxi Boat nesta rota</span>
                </label>
                {rtAceitaTaxi && (
                  <SplitBrutoLiquidoInputs
                    grossLabel="Táxi Boat Bruto (Cliente)"
                    netLabel="Líquido (Comandante)"
                    grossValue={rtPrecoTaxi}
                    onGrossChange={setRtPrecoTaxi}
                    grossInputTestId="barcos-rt-taxi-bruto"
                    netInputTestId="barcos-rt-taxi-liquido"
                  />
                )}
              </div>

              <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-2">
                <label className="inline-flex items-center gap-2 text-xs font-extrabold text-amber-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rtAceitaEnc}
                    onChange={(e) => setRtAceitaEnc(e.target.checked)}
                    className="accent-amber-400"
                  />
                  <span>Atender Encomendas nesta rota</span>
                </label>
                {rtAceitaEnc && (
                  <SplitBrutoLiquidoInputs
                    accent="amber"
                    grossLabel="Encomenda Bruto (Cliente)"
                    netLabel="Líquido (Comandante)"
                    grossValue={rtPrecoEnc}
                    onGrossChange={setRtPrecoEnc}
                    grossInputTestId="barcos-rt-enc-bruto"
                    netInputTestId="barcos-rt-enc-liquido"
                    hideLegend={rtAceitaTaxi}
                  />
                )}
              </div>
            </div>

            <div className="shrink-0 px-5 py-3.5 border-t border-zinc-800 bg-[#09090B]/95 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setRotaTarifaModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-bold text-zinc-300 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="barcos-rt-save-btn"
                disabled={savingRotaTarifa}
                onClick={() => void handleSaveRotaTarifa()}
                className="px-5 py-2 rounded-xl bg-[#00E676] text-[#09090B] font-sans text-xs font-extrabold border-0 cursor-pointer"
              >
                {savingRotaTarifa ? "Salvando..." : "Salvar Rota"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CONFIRMAR EXCLUSÃO DE ROTA (ZERO window.confirm) */}
      {deleteRotaTarifaTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[2250] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm max-h-[90dvh] flex flex-col overflow-hidden rounded-3xl bg-[#121215] border border-zinc-800 p-5 space-y-4">
            <h3 className="font-sans text-base font-extrabold text-white m-0">
              Excluir Rota &amp; Tarifa?
            </h3>
            <p className="text-xs text-zinc-400 m-0">
              Remover <strong className="text-white">{deleteRotaTarifaTarget.origem_local} → {deleteRotaTarifaTarget.destino_local}</strong>? Reservas já realizadas permanecem intactas.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteRotaTarifaTarget(null)}
                className="px-4 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-bold text-zinc-300 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDeleteRotaTarifa()}
                className="px-4 py-2 rounded-xl bg-rose-500 text-white font-sans text-xs font-extrabold border-0 cursor-pointer"
              >
                Confirmar Exclusão
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: DECISÃO DE QUÓRUM INSUFICIENTE (ZERO window.confirm) */}
      {quorumActionModal && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="barcos-quorum-decision-modal"
          className="fixed inset-0 z-[2250] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm max-h-[90dvh] flex flex-col overflow-hidden rounded-3xl bg-[#121215] border border-zinc-800 p-5 space-y-4">
            <h3 className="font-sans text-base font-extrabold text-white m-0">
              {quorumActionModal.mode === "proceed"
                ? "Confirmar saída mesmo sem quórum?"
                : "Cancelar por quórum insuficiente?"}
            </h3>
            <p className="text-xs text-zinc-400 m-0">
              {quorumActionModal.mode === "proceed"
                ? "A reserva será confirmada e liberada para embarque mesmo abaixo do mínimo de passageiros configurado."
                : "A reserva será cancelada com reembolso integral (100%) ao passageiro e sem penalidade ao comandante."}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setQuorumActionModal(null)}
                className="px-4 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-bold text-zinc-300 cursor-pointer"
              >
                Voltar
              </button>
              <button
                type="button"
                data-testid="barcos-quorum-confirm-btn"
                disabled={processingOpsDecision}
                onClick={() => void handleConfirmQuorumDecision()}
                className={`px-4 py-2 rounded-xl font-sans text-xs font-extrabold border-0 cursor-pointer ${
                  quorumActionModal.mode === "proceed"
                    ? "bg-[#00E676] text-[#09090B]"
                    : "bg-rose-500 text-white"
                }`}
              >
                {processingOpsDecision
                  ? "Processando..."
                  : quorumActionModal.mode === "proceed"
                    ? "Confirmar saída"
                    : "Cancelar e reembolsar 100%"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CANCELAR / REAGENDAR POR MAU TEMPO (FORÇA MAIOR) */}
      {weatherModalBooking && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="barcos-weather-modal"
          className="fixed inset-0 z-[2250] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden rounded-3xl bg-[#121215] border border-zinc-800 shadow-2xl">
            <div className="shrink-0 px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
              <h3 className="font-sans text-base font-extrabold text-white m-0 inline-flex items-center gap-2">
                <CloudRain size={16} className="text-sky-400" />
                Mau Tempo / Força Maior
              </h3>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setWeatherModalBooking(null)}
                className="w-8 h-8 rounded-xl bg-[#09090B] border border-zinc-800 text-zinc-300 flex items-center justify-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3">
              <p className="text-xs text-zinc-300 m-0">
                Em casos de chuva forte, ressaca ou aviso da Marinha, não há penalidade. Escolha entre oferecer <strong>reagendamento gratuito</strong> ou <strong>cancelar com reembolso integral (100%)</strong>.
              </p>
              <label className="block space-y-1">
                <span className="text-xs font-bold text-zinc-300">Motivo registrado</span>
                <input
                  data-testid="barcos-weather-motivo-input"
                  type="text"
                  value={weatherMotivo}
                  onChange={(e) => setWeatherMotivo(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                />
              </label>
            </div>
            <div className="shrink-0 px-5 py-3.5 border-t border-zinc-800 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                data-testid="barcos-weather-reschedule-btn"
                disabled={processingOpsDecision}
                onClick={() => void handleConfirmWeatherAction("reschedule")}
                className="px-3.5 py-2 rounded-xl bg-sky-500/20 border border-sky-400/40 text-sky-200 font-sans text-xs font-bold cursor-pointer"
              >
                Reagendar (sem taxa)
              </button>
              <button
                type="button"
                data-testid="barcos-weather-refund-btn"
                disabled={processingOpsDecision}
                onClick={() => void handleConfirmWeatherAction("refund")}
                className="px-4 py-2 rounded-xl bg-rose-500 text-white font-sans text-xs font-extrabold border-0 cursor-pointer"
              >
                Cancelar + Reembolso 100%
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: PREVIEW DE FOTO DA ENCOMENDA */}
      {previewPhotoUrl && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[2300] bg-black/90 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewPhotoUrl(null)}
        >
          <div
            className="max-w-lg max-h-[90dvh] flex flex-col overflow-hidden rounded-2xl bg-[#121215] border border-zinc-800"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="shrink-0 px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
              <span className="text-xs font-bold text-white">Foto da Encomenda</span>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setPreviewPhotoUrl(null)}
                className="w-8 h-8 rounded-lg bg-[#09090B] border border-zinc-800 text-zinc-300 flex items-center justify-center cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>
            <div className="p-3 overflow-auto">
              <img
                src={previewPhotoUrl}
                alt="Foto ampliada da encomenda"
                className="max-h-[75dvh] w-auto mx-auto rounded-xl object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {/* MODAL: RECIBO DO EXTRATO */}
      {receiptBooking && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="barcos-vender-receipt-modal"
          className="fixed inset-0 z-[2250] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden rounded-3xl bg-[#121215] border border-zinc-800 shadow-2xl">
            <div className="shrink-0 px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
              <h3 className="font-sans text-base font-extrabold text-white m-0">
                Recibo da Reserva
              </h3>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setReceiptBooking(null)}
                className="w-8 h-8 rounded-xl bg-[#09090B] border border-zinc-800 text-zinc-300 flex items-center justify-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4">
              <pre className="p-3 rounded-xl bg-[#09090B] border border-zinc-800 text-[11px] font-mono text-zinc-200 whitespace-pre-wrap m-0">
                {buildOrderReceiptText(
                  buildBookingReceiptOrder(receiptBooking),
                  selectedBoat?.nome_embarcacao || "Barcos UBT",
                )}
              </pre>
            </div>
            <div className="shrink-0 px-5 py-3.5 border-t border-zinc-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() =>
                  downloadOrderReceiptTextFile(
                    buildBookingReceiptOrder(receiptBooking),
                    selectedBoat?.nome_embarcacao || "Barcos UBT",
                  )
                }
                className="px-3.5 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-bold text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download size={13} /> .txt
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-2 rounded-xl bg-[#00E676] text-[#09090B] font-sans text-xs font-extrabold border-0 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer size={13} /> Imprimir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
