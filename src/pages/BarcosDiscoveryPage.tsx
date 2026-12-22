import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AdvancedMarker } from "@vis.gl/react-google-maps";
import {
  AlertTriangle,
  Anchor,
  ArrowLeft,
  ArrowUpDown,
  Calendar,
  Camera,
  CheckCircle2,
  Clock,
  Compass,
  Copy,
  CreditCard,
  Download,
  FileText,
  KeyRound,
  Loader2,
  MapPin,
  MessageCircle,
  Minus,
  Package,
  Phone,
  Plus,
  QrCode,
  Radio,
  RefreshCw,
  Ruler,
  Search,
  ShieldCheck,
  Ship,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import CheckoutUniversal from "@/components/Payment/CheckoutUniversal";
import UBTMap, { isValidLatLng } from "@/components/UBTMap";
import { HmlHeaderAvatarButton } from "@/components/hml/HmlHeaderAvatarButton";
import { isHomologacaoEnv } from "@/lib/hmlOnlyGate";
import {
  BARCO_RESERVA_STATUS_LABELS,
  BARCO_TIPO_SERVICO_LABELS,
  BOAT_TYPES,
  UBATUBA_BOARDING_POINTS,
  calculateBarcoBookingPrice,
  estimateTaxiBoatSchedule,
  evaluateBarcoAdvanceWindow,
  evaluateBarcoCancellationRefund,
  evaluatePasseioQuorum,
  formatBarcoBrl,
  formatBarcoCancellationPolicySummary,
  getBoatTypeEmoji,
  getBoatTypeLabel,
  isBarcoPaymentConfirmed,
  isBarcoPaymentHeld,
  resolveBoardingPointAddress,
  validateBarcoEncomendaPayload,
  type BarcoEmbarcacaoRow,
  type BarcoReservaRow,
  type BarcoRotaTarifaRow,
  type BarcoRoteiroCombo,
  type BarcoRoteiroRow,
  type BarcoTipoKey,
} from "@/lib/barcosCatalog";
import {
  buildOrderReceiptText,
  downloadOrderReceiptTextFile,
  type ExtratoNfseInfo,
  type ExtratoReceiptOrder,
} from "@/lib/establishmentReceipt";

type BuyerTabKey = "passeios" | "taxi_boat" | "encomenda" | "minhas_reservas";
type SortKey = "price_asc" | "price_desc" | "name_asc" | "name_desc" | "online_first" | "fastest";

const SORT_LABELS: Record<SortKey, string> = {
  price_asc: "+ Baratos",
  price_desc: "+ Caros",
  name_asc: "A–Z",
  name_desc: "Z–A",
  online_first: "Online agora",
  fastest: "Mais rápido",
};

interface CaptainContactInfo {
  nome: string;
  telefone: string | null;
}

interface TaxiDetailSelection {
  boat: BarcoEmbarcacaoRow;
  routeTarifa?: BarcoRotaTarifaRow;
  origem: string;
  destino: string;
  amount: number;
  tempoEstimadoMin: number;
}

interface SlotOccupancy {
  booked_passengers: number;
  has_private_group: boolean;
  has_partial_bookings: boolean;
  active_bookings: number;
}

interface BuyerReserva extends BarcoReservaRow {
  boat?: BarcoEmbarcacaoRow | null;
  route_titulo?: string | null;
  nfse?: ExtratoNfseInfo | null;
}

const UBATUBA_DESTINOS_NAUTICOS = [
  "Ilha Anchieta",
  "Ilha das Couves",
  "Ilha do Prumirim",
  "Praia das Sete Fontes",
  "Praia do Cedro do Sul",
  "Praia da Almada",
  "Ilha do Mar Virado",
  "Enseada",
  "Toninhas",
  "Barra Seca",
  "Saco da Ribeira",
  "Cais do Itaguá",
  "Picinguaba",
] as const;

function todayIsoBr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function tomorrowIsoBr(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

async function compressEncomendaPhoto(file: File): Promise<File> {
  try {
    if (typeof document === "undefined" || typeof createImageBitmap !== "function") {
      return file;
    }
    const bitmap = await createImageBitmap(file);
    const maxDim = 1280;
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/jpeg", 0.78),
    );
    if (!blob) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, ".jpg"), { type: "image/jpeg" });
  } catch {
    return file;
  }
}

export default function BarcosDiscoveryPage() {
  const navigate = useNavigate();
  const currentUser = useCurrentUser();
  const isHml = isHomologacaoEnv();

  const [activeTab, setActiveTab] = useState<BuyerTabKey>("passeios");
  const [loading, setLoading] = useState(true);
  const [uid, setUid] = useState<string>("");

  const [boats, setBoats] = useState<BarcoEmbarcacaoRow[]>([]);
  const [routes, setRoutes] = useState<BarcoRoteiroRow[]>([]);
  const [rotasTarifas, setRotasTarifas] = useState<BarcoRotaTarifaRow[]>([]);
  const [captainMap, setCaptainMap] = useState<Record<string, CaptainContactInfo>>({});
  const [myBookings, setMyBookings] = useState<BuyerReserva[]>([]);

  // Filtros e Ordenação Compartilhados (Passeios, Táxi Boat e Encomendas)
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("price_asc");
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [typeFilters, setTypeFilters] = useState<BarcoTipoKey[]>([]);
  const [pierFilters, setPierFilters] = useState<string[]>([]);
  const [onlyCombo, setOnlyCombo] = useState(false);
  const [onlyPrivate, setOnlyPrivate] = useState(false);

  // Primeira tela detalhada de confirmação do Táxi Boat (antes do pagamento)
  const [taxiDetailSelection, setTaxiDetailSelection] = useState<TaxiDetailSelection | null>(null);

  // Alvo selecionado em Encomendas (rota ou embarcação) para CTA fixo "Enviar Encomenda e Pagar"
  const [selectedEncomendaTargetKey, setSelectedEncomendaTargetKey] = useState<string>("");

  // Modal Reserva de Passeio
  const [bookingRoute, setBookingRoute] = useState<BarcoRoteiroRow | null>(null);
  const [bookingDate, setBookingDate] = useState<string>(() => todayIsoBr());
  const [bookingTime, setBookingTime] = useState<string>("09:00");
  const [slotOccupancy, setSlotOccupancy] = useState<SlotOccupancy>({
    booked_passengers: 0,
    has_private_group: false,
    has_partial_bookings: false,
    active_bookings: 0,
  });
  const [loadingOccupancy, setLoadingOccupancy] = useState(false);
  const [priceMode, setPriceMode] = useState<"individual" | "combo" | "grupo_fechado">("individual");
  const [indivQty, setIndivQty] = useState<number>(2);
  const [selectedComboId, setSelectedComboId] = useState<string>("");
  const [bookingNotes, setBookingNotes] = useState("");
  const [creatingBooking, setCreatingBooking] = useState(false);

  // Aba Táxi Boat
  const [taxiOrigem, setTaxiOrigem] = useState<string>(UBATUBA_BOARDING_POINTS[0].nome);
  const [taxiDestino, setTaxiDestino] = useState<string>(UBATUBA_DESTINOS_NAUTICOS[1]);
  const [taxiDestinoCustom, setTaxiDestinoCustom] = useState("");
  const [taxiQuando, setTaxiQuando] = useState<"agora" | "agendar">("agora");
  const [taxiData, setTaxiData] = useState<string>(() => todayIsoBr());
  const [taxiHorario, setTaxiHorario] = useState<string>("10:00");
  const [taxiPax, setTaxiPax] = useState<number>(2);

  // Aba Encomendas Marítimas (com fotos + dimensões obrigatórias)
  const [encOrigem, setEncOrigem] = useState<string>(UBATUBA_BOARDING_POINTS[4].nome);
  const [encDestino, setEncDestino] = useState<string>("Ilha das Couves");
  const [encDescricao, setEncDescricao] = useState("");
  const [encPesoKg, setEncPesoKg] = useState("5");
  const [encCompCm, setEncCompCm] = useState("");
  const [encLargCm, setEncLargCm] = useState("");
  const [encAltCm, setEncAltCm] = useState("");
  const [encFotos, setEncFotos] = useState<string[]>([]);
  const [uploadingEncPhoto, setUploadingEncPhoto] = useState(false);
  const [encValidationError, setEncValidationError] = useState<string | null>(null);
  const [encDestNome, setEncDestNome] = useState("");
  const [encDestTel, setEncDestTel] = useState("");

  // Modal Cancelamento pelo Cliente (com cálculo de reembolso transparente)
  const [cancelBookingTarget, setCancelBookingTarget] = useState<BuyerReserva | null>(null);
  const [cancellingBooking, setCancellingBooking] = useState(false);

  // Modal Pagamento (PIX + Simulador HML + CheckoutUniversal Cartão)
  const [payingBooking, setPayingBooking] = useState<BuyerReserva | null>(null);
  const [payTab, setPayTab] = useState<"pix" | "card">("pix");
  const [pixLoading, setPixLoading] = useState(false);
  const [pixCode, setPixCode] = useState<string>("");
  const [pixQrBase64, setPixQrBase64] = useState<string>("");
  const [pixSimulating, setPixSimulating] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);

  // Modal Recibo Comprador
  const [receiptBooking, setReceiptBooking] = useState<BuyerReserva | null>(null);

  const boatById = useMemo(() => {
    const map = new Map<string, BarcoEmbarcacaoRow>();
    for (const b of boats) map.set(b.id, b);
    return map;
  }, [boats]);

  const loadCatalogAndBookings = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      let resolvedUid = currentUser?.uid || "";
      if (!resolvedUid && typeof supabase?.auth?.getUser === "function") {
        const uRes = await supabase.auth.getUser();
        resolvedUid = uRes?.data?.user?.id || "";
      }
      setUid(resolvedUid);

      const [boatsRes, routesRes, rotasTarifasRes, myBookingsRes] = await Promise.all([
        supabase
          .from("barco_embarcacoes")
          .select("*")
          .eq("kyc_status", "approved")
          .order("is_online", { ascending: false })
          .order("nome_embarcacao", { ascending: true }),
        supabase
          .from("barco_roteiros")
          .select("*")
          .eq("ativo", true)
          .order("destaque", { ascending: false })
          .order("created_at", { ascending: false }),
        (supabase as any)
          .from("barco_rotas_tarifas")
          .select("*")
          .eq("ativo", true)
          .order("created_at", { ascending: false }),
        resolvedUid
          ? supabase
              .from("barco_reservas")
              .select("*")
              .eq("tomador_id", resolvedUid)
              .order("created_at", { ascending: false })
              .limit(100)
          : Promise.resolve({ data: [], error: null }),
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
      const rawBookings = Array.isArray(myBookingsRes.data)
        ? (myBookingsRes.data as unknown as BarcoReservaRow[])
        : [];
      setRotasTarifas(loadedRotasTarifas);

      const bMap = new Map(loadedBoats.map((b) => [b.id, b]));
      const rMap = new Map(loadedRoutes.map((r) => [r.id, r]));

      // Enriquecer nome e contato reais dos marinheiros/empresas (nunca UUID)
      const providerIds = Array.from(
        new Set(loadedBoats.map((b) => b.prestador_id).filter(Boolean)),
      );
      const nextCaptainMap: Record<string, CaptainContactInfo> = {};
      if (providerIds.length > 0) {
        try {
          const [uRes, pRes] = await Promise.all([
            supabase
              .from("usuarios")
              .select("id, nome, nome_fantasia, razao_social, telefone")
              .in("id", providerIds),
            supabase
              .from("profiles")
              .select("id, name, phone")
              .in("id", providerIds),
          ]);
          const profById = new Map<string, any>();
          if (Array.isArray(pRes?.data)) {
            for (const p of pRes.data as any[]) profById.set(String(p.id), p);
          }
          if (Array.isArray(uRes?.data)) {
            for (const u of uRes.data as any[]) {
              const id = String(u.id);
              const prof = profById.get(id);
              const displayName =
                String(u.nome_fantasia || u.nome || u.razao_social || prof?.name || "").trim() ||
                "Comandante Credenciado UBT";
              const displayPhone = String(u.telefone || prof?.phone || "").trim() || null;
              nextCaptainMap[id] = { nome: displayName, telefone: displayPhone };
            }
          }
          for (const [id, prof] of profById.entries()) {
            if (!nextCaptainMap[id]) {
              nextCaptainMap[id] = {
                nome: String(prof?.name || "").trim() || "Comandante Credenciado UBT",
                telefone: String(prof?.phone || "").trim() || null,
              };
            }
          }
        } catch {
          // non-blocking
        }
      }
      setCaptainMap(nextCaptainMap);

      // Buscar NFS-e das minhas reservas pagas
      const nfseMap = new Map<string, ExtratoNfseInfo>();
      const bIds = rawBookings.map((b) => b.id);
      if (bIds.length > 0) {
        try {
          const nRes = await supabase
            .from("nfse_emissoes")
            .select("id, origem_id, status, numero_nfse, chave_acesso, danfse_pdf_path")
            .in("origem_id", bIds);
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

      setBoats(loadedBoats);
      setRoutes(loadedRoutes);
      setMyBookings(
        rawBookings.map((b) => ({
          ...b,
          boat: b.embarcacao_id ? bMap.get(b.embarcacao_id) ?? null : null,
          route_titulo: b.roteiro_id ? rMap.get(b.roteiro_id)?.titulo ?? null : null,
          nfse: nfseMap.get(b.id) ?? null,
        })),
      );
    } catch (err: any) {
      toast.error(err?.message || "Erro ao carregar vitrine de Barcos.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [currentUser?.uid]);

  useEffect(() => {
    void loadCatalogAndBookings(false);
  }, [loadCatalogAndBookings]);

  // Realtime em barco_embarcacoes + barco_reservas para acompanhar embarque/navegação ao vivo
  useEffect(() => {
    if (!uid || typeof (supabase as any).channel !== "function") return;
    const ch = supabase
      .channel(`buyer-barcos-live-${uid}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "barco_reservas", filter: `tomador_id=eq.${uid}` },
        () => void loadCatalogAndBookings(true),
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "barco_embarcacoes" },
        () => void loadCatalogAndBookings(true),
      )
      .subscribe();
    return () => {
      if (typeof (supabase as any).removeChannel === "function") {
        void supabase.removeChannel(ch);
      }
    };
  }, [uid, loadCatalogAndBookings]);

  // Consulta ocupação / quórum ao vivo quando abre ou muda data/horário de um roteiro
  useEffect(() => {
    if (!bookingRoute || !bookingDate) return;
    let active = true;
    const fetchOcc = async () => {
      setLoadingOccupancy(true);
      try {
        if (typeof (supabase as any).rpc === "function") {
          const { data } = await supabase.rpc("get_barco_roteiro_slot_occupancy", {
            p_roteiro_id: bookingRoute.id,
            p_data_agendada: bookingDate,
            p_horario_agendado: bookingTime || null,
          });
          if (active && data && typeof data === "object") {
            const rec = data as any;
            setSlotOccupancy({
              booked_passengers: Number(rec.booked_passengers || 0),
              has_private_group: Boolean(rec.has_private_group),
              has_partial_bookings: Boolean(rec.has_partial_bookings),
              active_bookings: Number(rec.active_bookings || 0),
            });
            return;
          }
        }
        if (active) {
          setSlotOccupancy({
            booked_passengers: 0,
            has_private_group: false,
            has_partial_bookings: false,
            active_bookings: 0,
          });
        }
      } catch {
        // fallback silencioso
      } finally {
        if (active) setLoadingOccupancy(false);
      }
    };
    void fetchOcc();
    return () => {
      active = false;
    };
  }, [bookingRoute?.id, bookingDate, bookingTime]);

  // Lista filtrada de Passeios
  const visibleRoutes = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = routes.filter((r) => {
      const boat = boatById.get(r.embarcacao_id);
      if (!boat) return false;
      if (typeFilters.length > 0 && !typeFilters.includes(boat.tipo_embarcacao)) return false;
      if (pierFilters.length > 0 && !pierFilters.includes(r.ponto_embarque)) return false;
      const activeCombos = (r.combos || []).filter((c) => c.ativo !== false);
      if (onlyCombo && activeCombos.length === 0) return false;
      if (onlyPrivate && !r.aceita_grupo_fechado) return false;
      if (q) {
        const hay = `${r.titulo} ${r.ponto_embarque} ${boat.nome_embarcacao} ${(r.paradas || [])
          .map((p) => p.nome)
          .join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const getMinPrice = (r: BarcoRoteiroRow) => {
      const candidates: number[] = [];
      if (r.aceita_individual && r.preco_individual) candidates.push(Number(r.preco_individual));
      if (r.aceita_grupo_fechado && r.preco_grupo_fechado) candidates.push(Number(r.preco_grupo_fechado));
      for (const c of r.combos || []) {
        if (c.ativo !== false && c.preco_bruto > 0) candidates.push(Number(c.preco_bruto));
      }
      return candidates.length > 0 ? Math.min(...candidates) : 999999;
    };

    return [...list].sort((a, b) => {
      if (sortBy === "price_asc") return getMinPrice(a) - getMinPrice(b);
      if (sortBy === "price_desc") return getMinPrice(b) - getMinPrice(a);
      if (sortBy === "name_asc") return a.titulo.localeCompare(b.titulo, "pt-BR");
      if (sortBy === "name_desc") return b.titulo.localeCompare(a.titulo, "pt-BR");
      if (sortBy === "online_first") {
        const aOn = Number(Boolean(boatById.get(a.embarcacao_id)?.is_online));
        const bOn = Number(Boolean(boatById.get(b.embarcacao_id)?.is_online));
        if (bOn !== aOn) return bOn - aOn;
        return getMinPrice(a) - getMinPrice(b);
      }
      // fastest -> menor duração primeiro
      return (a.duracao_minutos || 240) - (b.duracao_minutos || 240);
    });
  }, [routes, boatById, typeFilters, pierFilters, onlyCombo, onlyPrivate, search, sortBy]);

  const availablePiers = useMemo(() => {
    const set = new Set<string>();
    for (const r of routes) if (r.ponto_embarque) set.add(r.ponto_embarque);
    return Array.from(set).sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [routes]);

  const publishedTaxiRoutes = useMemo(() => {
    const filtered = rotasTarifas
      .map((rt) => ({ rt, boat: boatById.get(rt.embarcacao_id) ?? null }))
      .filter(({ rt, boat }) => {
        if (!rt.ativo || !rt.aceita_taxi_boat || Number(rt.preco_taxi_boat || 0) <= 0 || !boat) {
          return false;
        }
        if ((boat.capacidade_max_passageiros || 1) < taxiPax) return false;
        if (typeFilters.length > 0 && !typeFilters.includes(boat.tipo_embarcacao)) return false;
        return true;
      });
    return [...filtered].sort((a, b) => {
      const pA = Number(a.rt.preco_taxi_boat || 0);
      const pB = Number(b.rt.preco_taxi_boat || 0);
      const nA = `${a.rt.origem_local} → ${a.rt.destino_local}`;
      const nB = `${b.rt.origem_local} → ${b.rt.destino_local}`;
      if (sortBy === "price_asc") return pA - pB;
      if (sortBy === "price_desc") return pB - pA;
      if (sortBy === "name_asc") return nA.localeCompare(nB, "pt-BR");
      if (sortBy === "name_desc") return nB.localeCompare(nA, "pt-BR");
      if (sortBy === "fastest") return (a.rt.tempo_estimado_min || 30) - (b.rt.tempo_estimado_min || 30);
      const onDiff = Number(Boolean(b.boat?.is_online)) - Number(Boolean(a.boat?.is_online));
      return onDiff !== 0 ? onDiff : pA - pB;
    });
  }, [rotasTarifas, boatById, taxiPax, typeFilters, sortBy]);

  const publishedEncomendaRoutes = useMemo(() => {
    const filtered = rotasTarifas
      .map((rt) => ({ rt, boat: boatById.get(rt.embarcacao_id) ?? null }))
      .filter(({ rt, boat }) => {
        if (!rt.ativo || !rt.aceita_encomenda || Number(rt.preco_encomenda || 0) <= 0 || !boat) {
          return false;
        }
        if (typeFilters.length > 0 && !typeFilters.includes(boat.tipo_embarcacao)) return false;
        return true;
      });
    return [...filtered].sort((a, b) => {
      const pA = Number(a.rt.preco_encomenda || 0);
      const pB = Number(b.rt.preco_encomenda || 0);
      const nA = `${a.rt.origem_local} → ${a.rt.destino_local}`;
      const nB = `${b.rt.origem_local} → ${b.rt.destino_local}`;
      if (sortBy === "price_asc") return pA - pB;
      if (sortBy === "price_desc") return pB - pA;
      if (sortBy === "name_asc") return nA.localeCompare(nB, "pt-BR");
      if (sortBy === "name_desc") return nB.localeCompare(nA, "pt-BR");
      if (sortBy === "fastest") return (a.rt.tempo_estimado_min || 30) - (b.rt.tempo_estimado_min || 30);
      const onDiff = Number(Boolean(b.boat?.is_online)) - Number(Boolean(a.boat?.is_online));
      return onDiff !== 0 ? onDiff : pA - pB;
    });
  }, [rotasTarifas, boatById, typeFilters, sortBy]);

  const taxiBoats = useMemo(() => {
    const filtered = boats.filter((b) => {
      if (!b.aceita_taxi_boat || (b.capacidade_max_passageiros || 1) < taxiPax) return false;
      if (typeFilters.length > 0 && !typeFilters.includes(b.tipo_embarcacao)) return false;
      return true;
    });
    return [...filtered].sort((a, b) => {
      const pA = Number(a.tarifa_base_taxi_boat || 120);
      const pB = Number(b.tarifa_base_taxi_boat || 120);
      if (sortBy === "price_asc") return pA - pB;
      if (sortBy === "price_desc") return pB - pA;
      if (sortBy === "name_asc") return a.nome_embarcacao.localeCompare(b.nome_embarcacao, "pt-BR");
      if (sortBy === "name_desc") return b.nome_embarcacao.localeCompare(a.nome_embarcacao, "pt-BR");
      const onDiff = Number(Boolean(b.is_online)) - Number(Boolean(a.is_online));
      return onDiff !== 0 ? onDiff : pA - pB;
    });
  }, [boats, taxiPax, typeFilters, sortBy]);

  const encomendaBoats = useMemo(() => {
    const filtered = boats.filter((b) => {
      if (!b.aceita_encomenda) return false;
      if (typeFilters.length > 0 && !typeFilters.includes(b.tipo_embarcacao)) return false;
      return true;
    });
    return [...filtered].sort((a, b) => {
      const pA = Number(a.tarifa_base_encomenda || 65);
      const pB = Number(b.tarifa_base_encomenda || 65);
      if (sortBy === "price_asc") return pA - pB;
      if (sortBy === "price_desc") return pB - pA;
      if (sortBy === "name_asc") return a.nome_embarcacao.localeCompare(b.nome_embarcacao, "pt-BR");
      if (sortBy === "name_desc") return b.nome_embarcacao.localeCompare(a.nome_embarcacao, "pt-BR");
      const onDiff = Number(Boolean(b.is_online)) - Number(Boolean(a.is_online));
      return onDiff !== 0 ? onDiff : pA - pB;
    });
  }, [boats, typeFilters, sortBy]);

  // Alvo ativo de Encomenda (sempre pré-seleciona a 1ª rota ou barco disponível para o rodapé fixo)
  const resolvedEncomendaTarget = useMemo(() => {
    if (selectedEncomendaTargetKey.startsWith("rt:")) {
      const id = selectedEncomendaTargetKey.slice(3);
      const match = publishedEncomendaRoutes.find((x) => x.rt.id === id);
      if (match?.boat) {
        return {
          key: `rt:${match.rt.id}`,
          boat: match.boat,
          routeTarifa: match.rt,
          price: Number(match.rt.preco_encomenda || 65),
          label: `${match.rt.origem_local} → ${match.rt.destino_local} (${match.boat.nome_embarcacao})`,
        };
      }
    }
    if (selectedEncomendaTargetKey.startsWith("boat:")) {
      const id = selectedEncomendaTargetKey.slice(5);
      const match = encomendaBoats.find((b) => b.id === id);
      if (match) {
        return {
          key: `boat:${match.id}`,
          boat: match,
          routeTarifa: undefined,
          price: Number(match.tarifa_base_encomenda || 65),
          label: `${match.nome_embarcacao} (${encOrigem} → ${encDestino})`,
        };
      }
    }
    if (publishedEncomendaRoutes[0]?.boat) {
      const first = publishedEncomendaRoutes[0];
      return {
        key: `rt:${first.rt.id}`,
        boat: first.boat!,
        routeTarifa: first.rt,
        price: Number(first.rt.preco_encomenda || 65),
        label: `${first.rt.origem_local} → ${first.rt.destino_local} (${first.boat!.nome_embarcacao})`,
      };
    }
    if (encomendaBoats[0]) {
      const first = encomendaBoats[0];
      return {
        key: `boat:${first.id}`,
        boat: first,
        routeTarifa: undefined,
        price: Number(first.tarifa_base_encomenda || 65),
        label: `${first.nome_embarcacao} (${encOrigem} → ${encDestino})`,
      };
    }
    return null;
  }, [selectedEncomendaTargetKey, publishedEncomendaRoutes, encomendaBoats, encOrigem, encDestino]);

  const encomendaMissingChecklist = useMemo(() => {
    const missing: string[] = [];
    if (!encDescricao.trim()) missing.push("descrição do pacote");
    if (!Number.isFinite(Number(encPesoKg)) || Number(encPesoKg) <= 0) missing.push("peso (kg)");
    if (!encDestNome.trim()) missing.push("nome do destinatário");
    if (
      !Number.isFinite(Number(encCompCm)) ||
      Number(encCompCm) <= 0 ||
      !Number.isFinite(Number(encLargCm)) ||
      Number(encLargCm) <= 0 ||
      !Number.isFinite(Number(encAltCm)) ||
      Number(encAltCm) <= 0
    ) {
      missing.push("dimensões (C×L×A cm)");
    }
    if (encFotos.length === 0) missing.push("1 foto do volume");
    if (!encDestTel.trim()) missing.push("WhatsApp do destinatário");
    if (!resolvedEncomendaTarget) missing.push("embarcação disponível");
    return missing;
  }, [
    encDescricao,
    encPesoKg,
    encDestNome,
    encCompCm,
    encLargCm,
    encAltCm,
    encFotos.length,
    encDestTel,
    resolvedEncomendaTarget,
  ]);

  const openTaxiDetailModal = (boat: BarcoEmbarcacaoRow, routeTarifa?: BarcoRotaTarifaRow) => {
    const origem = routeTarifa ? routeTarifa.origem_local : taxiOrigem;
    const destino = routeTarifa
      ? routeTarifa.destino_local
      : taxiDestino === "__custom__"
        ? taxiDestinoCustom.trim()
        : taxiDestino;
    if (!destino) {
      toast.error("Informe o destino desejado.");
      return;
    }
    const amount = Number(routeTarifa?.preco_taxi_boat || boat.tarifa_base_taxi_boat || 120);
    const tempoEstimadoMin = Math.max(5, Number(routeTarifa?.tempo_estimado_min) || 20);
    setTaxiDetailSelection({
      boat,
      routeTarifa,
      origem,
      destino,
      amount,
      tempoEstimadoMin,
    });
  };

  const openRouteBookingModal = (r: BarcoRoteiroRow) => {
    const boat = boatById.get(r.embarcacao_id);
    const times = Array.isArray(r.horarios_saida) && r.horarios_saida.length > 0 ? r.horarios_saida : ["09:00"];
    const today = todayIsoBr();
    const firstAllowedToday = times.find(
      (h) => evaluateBarcoAdvanceWindow(today, h, boat?.prazo_antecedencia_horas).allowed,
    );
    setBookingRoute(r);
    setBookingDate(firstAllowedToday ? today : tomorrowIsoBr());
    setBookingTime(firstAllowedToday || times[0]);
    setBookingNotes("");
    const activeCombos = (r.combos || []).filter((c) => c.ativo !== false);
    setSelectedComboId(activeCombos[0]?.id || "");
    if (r.aceita_individual) {
      setPriceMode("individual");
      setIndivQty(Math.min(2, r.max_passageiros || 2));
    } else if (activeCombos.length > 0) {
      setPriceMode("combo");
    } else {
      setPriceMode("grupo_fechado");
    }
  };

  const bookingBoat = useMemo(
    () => (bookingRoute ? boatById.get(bookingRoute.embarcacao_id) ?? null : null),
    [bookingRoute, boatById],
  );

  const bookingAdvanceWindow = useMemo(
    () =>
      evaluateBarcoAdvanceWindow(
        bookingDate,
        bookingTime,
        bookingBoat?.prazo_antecedencia_horas,
      ),
    [bookingDate, bookingTime, bookingBoat?.prazo_antecedencia_horas],
  );

  // Cálculo ao vivo da reserva do passeio no modal
  const bookingQuorum = useMemo(() => {
    if (!bookingRoute) return null;
    return evaluatePasseioQuorum(
      slotOccupancy.booked_passengers,
      bookingRoute.min_passageiros,
      bookingRoute.max_passageiros,
    );
  }, [bookingRoute, slotOccupancy.booked_passengers]);

  const activeBookingCombos: BarcoRoteiroCombo[] = useMemo(
    () => (bookingRoute?.combos || []).filter((c) => c.ativo !== false),
    [bookingRoute],
  );

  const selectedCombo = useMemo(
    () => activeBookingCombos.find((c) => c.id === selectedComboId) ?? activeBookingCombos[0] ?? null,
    [activeBookingCombos, selectedComboId],
  );

  const bookingPriceSummary = useMemo(() => {
    if (!bookingRoute) return null;
    return calculateBarcoBookingPrice({
      mode: priceMode,
      passengers: priceMode === "grupo_fechado" ? bookingRoute.max_passageiros : indivQty,
      precoIndividual: bookingRoute.preco_individual,
      precoGrupoFechado: bookingRoute.preco_grupo_fechado,
      combo: selectedCombo,
    });
  }, [bookingRoute, priceMode, indivQty, selectedCombo]);

  const openPaymentForBooking = (booking: BuyerReserva) => {
    setPayingBooking(booking);
    setPayTab("pix");
    setPixCode((booking as any).pix_copy_paste || "");
    setPixQrBase64("");
    setPayError(null);
  };

  // Criar reserva de Passeio e abrir checkout
  const handleCreatePasseioBooking = async () => {
    if (!bookingRoute || !bookingPriceSummary || !uid) {
      toast.error("Faça login para reservar.");
      return;
    }
    const boat = boatById.get(bookingRoute.embarcacao_id);
    if (!boat) return;
    const advCheck = evaluateBarcoAdvanceWindow(
      bookingDate,
      bookingTime,
      boat.prazo_antecedencia_horas,
    );
    if (!advCheck.allowed) {
      toast.error(advCheck.reason || "Prazo mínimo de antecedência não atendido para este horário.");
      return;
    }
    if (slotOccupancy.has_private_group) {
      toast.error("Esta saída já está reservada como Grupo Fechado.");
      return;
    }
    if (priceMode === "grupo_fechado" && slotOccupancy.has_partial_bookings) {
      toast.error("Já existem reservas parciais nesta saída; escolha Individual ou Combo.");
      return;
    }
    const remaining = bookingQuorum?.remainingSeats ?? bookingRoute.max_passageiros;
    if (bookingPriceSummary.passengersCount > remaining) {
      toast.error(`Restam apenas ${remaining} vaga(s) nesta saída.`);
      return;
    }
    if (bookingPriceSummary.totalBruto <= 0) {
      toast.error("Preço da modalidade selecionada inválido.");
      return;
    }

    setCreatingBooking(true);
    try {
      const shortCode = `BRC-${Math.floor(1000 + Math.random() * 9000)}`;
      const { data, error } = await supabase
        .from("barco_reservas")
        .insert({
          codigo_curto: shortCode,
          tipo_servico: "passeio",
          embarcacao_id: boat.id,
          roteiro_id: bookingRoute.id,
          prestador_id: bookingRoute.prestador_id,
          tomador_id: uid,
          data_agendada: bookingDate,
          horario_agendado: bookingTime,
          modalidade_preco: priceMode,
          combo_nome: priceMode === "combo" ? selectedCombo?.nome || null : null,
          qtd_passageiros: bookingPriceSummary.passengersCount,
          origem_local: bookingRoute.ponto_embarque,
          destino_local: bookingRoute.titulo,
          valor_bruto: bookingPriceSummary.totalBruto,
          status: "pending_payment",
          payment_status: "pending",
          observacoes: bookingNotes.trim() || null,
        })
        .select("*")
        .single();

      if (error) throw error;
      const created: BuyerReserva = {
        ...(data as unknown as BarcoReservaRow),
        boat,
        route_titulo: bookingRoute.titulo,
      };
      setBookingRoute(null);
      openPaymentForBooking(created);
      void loadCatalogAndBookings(true);
    } catch (err: any) {
      toast.error(err?.message || "Erro ao criar reserva.");
    } finally {
      setCreatingBooking(false);
    }
  };

  // Criar reserva de Táxi Boat (via rota publicada OU tarifa base)
  const handleCreateTaxiBoat = async (
    boat: BarcoEmbarcacaoRow,
    routeTarifa?: BarcoRotaTarifaRow,
  ) => {
    if (!uid) {
      toast.error("Faça login para solicitar Táxi Boat.");
      return;
    }
    const origem = routeTarifa ? routeTarifa.origem_local : taxiOrigem;
    const dest = routeTarifa
      ? routeTarifa.destino_local
      : taxiDestino === "__custom__"
        ? taxiDestinoCustom.trim()
        : taxiDestino;
    if (!dest) {
      toast.error("Informe o destino desejado.");
      return;
    }
    const amount = Number(routeTarifa?.preco_taxi_boat || boat.tarifa_base_taxi_boat || 120);
    setCreatingBooking(true);
    try {
      const nowTime = new Date().toTimeString().slice(0, 5);
      const { data, error } = await supabase
        .from("barco_reservas")
        .insert({
          codigo_curto: `TXB-${Math.floor(1000 + Math.random() * 9000)}`,
          tipo_servico: "taxi_boat",
          embarcacao_id: boat.id,
          roteiro_id: null,
          rota_tarifa_id: routeTarifa?.id ?? null,
          prestador_id: boat.prestador_id,
          tomador_id: uid,
          data_agendada: taxiQuando === "agora" ? todayIsoBr() : taxiData,
          horario_agendado: taxiQuando === "agora" ? nowTime : taxiHorario,
          modalidade_preco: "taxi_boat",
          qtd_passageiros: taxiPax,
          origem_local: origem,
          destino_local: dest,
          valor_bruto: amount,
          status: "pending_payment",
          payment_status: "pending",
        } as any)
        .select("*")
        .single();
      if (error) throw error;
      openPaymentForBooking({ ...(data as unknown as BarcoReservaRow), boat });
      void loadCatalogAndBookings(true);
    } catch (err: any) {
      toast.error(err?.message || "Erro ao chamar Táxi Boat.");
    } finally {
      setCreatingBooking(false);
    }
  };

  // Upload obrigatório de 1 a 4 fotos da Encomenda para kyc-documents/barcos-encomendas/<uid>/...
  const handleUploadEncomendaPhotos = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    if (!uid) {
      toast.error("Faça login para enviar fotos do volume.");
      return;
    }
    const remainingSlots = Math.max(0, 4 - encFotos.length);
    if (remainingSlots <= 0) {
      toast.info("Limite de 4 fotos por encomenda atingido.");
      return;
    }
    const selectedFiles = Array.from(files).slice(0, remainingSlots);
    setUploadingEncPhoto(true);
    setEncValidationError(null);
    try {
      const uploadedUrls: string[] = [];
      for (const rawFile of selectedFiles) {
        const compressed = await compressEncomendaPhoto(rawFile);
        const ext = (compressed.name.split(".").pop() || "jpg")
          .replace(/[^a-z0-9]/gi, "")
          .toLowerCase() || "jpg";
        const filePath = `barcos-encomendas/${uid}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
        const { error: upErr } = await supabase.storage
          .from("kyc-documents")
          .upload(filePath, compressed, { upsert: true });
        if (upErr) throw upErr;
        const { data: pubData } = supabase.storage.from("kyc-documents").getPublicUrl(filePath);
        uploadedUrls.push(pubData?.publicUrl || filePath);
      }
      setEncFotos((prev) => [...prev, ...uploadedUrls].slice(0, 4));
      toast.success(`${uploadedUrls.length} foto(s) da encomenda anexada(s)!`);
    } catch (err: any) {
      toast.error(err?.message || "Erro ao enviar foto da encomenda.");
    } finally {
      setUploadingEncPhoto(false);
    }
  };

  // Criar Encomenda Marítima (validando 1-4 fotos + C×L×A cm + peso kg + destinatário)
  const handleCreateEncomenda = async (
    boat: BarcoEmbarcacaoRow,
    routeTarifa?: BarcoRotaTarifaRow,
  ) => {
    if (!uid) {
      toast.error("Faça login para contratar envio marítimo.");
      return;
    }
    const validation = validateBarcoEncomendaPayload({
      descricao: encDescricao,
      destinatarioNome: encDestNome,
      destinatarioTelefone: encDestTel,
      pesoKg: Number(encPesoKg),
      fotos: encFotos,
      comprimentoCm: Number(encCompCm),
      larguraCm: Number(encLargCm),
      alturaCm: Number(encAltCm),
    });
    if (!validation.valid) {
      const msg = validation.errors[0] || "Preencha todos os dados obrigatórios da encomenda.";
      setEncValidationError(msg);
      toast.error(msg);
      return;
    }
    setEncValidationError(null);

    const amount = Number(routeTarifa?.preco_encomenda || boat.tarifa_base_encomenda || 65);
    const origem = routeTarifa ? routeTarifa.origem_local : encOrigem;
    const destino = routeTarifa ? routeTarifa.destino_local : encDestino;
    setCreatingBooking(true);
    try {
      const { data, error } = await supabase
        .from("barco_reservas")
        .insert({
          codigo_curto: `ENC-${Math.floor(1000 + Math.random() * 9000)}`,
          tipo_servico: "encomenda",
          embarcacao_id: boat.id,
          roteiro_id: null,
          rota_tarifa_id: routeTarifa?.id ?? null,
          prestador_id: boat.prestador_id,
          tomador_id: uid,
          data_agendada: todayIsoBr(),
          horario_agendado: new Date().toTimeString().slice(0, 5),
          modalidade_preco: "encomenda",
          qtd_passageiros: 1,
          origem_local: origem,
          destino_local: destino,
          encomenda_descricao: encDescricao.trim(),
          encomenda_peso_kg: Number(encPesoKg),
          encomenda_fotos: encFotos,
          encomenda_dimensoes_cm: {
            comprimento: Number(encCompCm),
            largura: Number(encLargCm),
            altura: Number(encAltCm),
          },
          encomenda_destinatario_nome: encDestNome.trim(),
          encomenda_destinatario_telefone: encDestTel.trim() || null,
          valor_bruto: amount,
          status: "pending_payment",
          payment_status: "pending",
        } as any)
        .select("*")
        .single();
      if (error) throw error;
      openPaymentForBooking({ ...(data as unknown as BarcoReservaRow), boat });
      void loadCatalogAndBookings(true);
    } catch (err: any) {
      toast.error(err?.message || "Erro ao criar encomenda marítima.");
    } finally {
      setCreatingBooking(false);
    }
  };

  // Cancelamento transparente pelo cliente em Minhas Reservas
  const handleConfirmBuyerCancel = async () => {
    if (!cancelBookingTarget) return;
    setCancellingBooking(true);
    try {
      const calc = evaluateBarcoCancellationRefund(
        cancelBookingTarget.data_agendada,
        cancelBookingTarget.horario_agendado,
        cancelBookingTarget.boat,
        "cliente",
      );
      const { error } = await supabase
        .from("barco_reservas")
        .update({
          status: "cancelled",
          cancelamento_tipo: "cliente",
          cancelamento_motivo: calc.ruleLabel,
          reembolso_pct_aplicado:
            isBarcoPaymentConfirmed(cancelBookingTarget.payment_status) ? calc.refundPercent : 0,
          updated_at: new Date().toISOString(),
        } as any)
        .eq("id", cancelBookingTarget.id);
      if (error) throw error;
      toast.success(
        isBarcoPaymentConfirmed(cancelBookingTarget.payment_status)
          ? `Reserva cancelada · ${calc.ruleLabel}`
          : "Reserva pendente cancelada.",
      );
      setCancelBookingTarget(null);
      void loadCatalogAndBookings(true);
    } catch (err: any) {
      toast.error(err?.message || "Erro ao cancelar reserva.");
    } finally {
      setCancellingBooking(false);
    }
  };

  // Gerar PIX real no payment-gateway
  const handleGeneratePix = async () => {
    if (!payingBooking) return;
    setPixLoading(true);
    setPayError(null);
    try {
      const { data, error } = await supabase.functions.invoke("payment-gateway", {
        body: {
          action: "create_barco_pix_charge",
          service_type: "barcos",
          service_id: payingBooking.id,
          provider_id: payingBooking.prestador_id,
          payment_method: "pix",
          payment_method_id: "pix",
          base_amount: Number(payingBooking.valor_bruto),
          transaction_amount: Number(payingBooking.valor_bruto),
          payment_attempt_id: crypto.randomUUID(),
        },
      });
      if (error) throw error;
      if (!data?.success) {
        throw new Error(data?.message || data?.error || "Não foi possível gerar o PIX.");
      }
      if (data.already_paid || data.status === "approved") {
        toast.success("Reserva paga com sucesso!");
        setPayingBooking(null);
        setActiveTab("minhas_reservas");
        void loadCatalogAndBookings(true);
        return;
      }
      setPixCode(String(data.pix?.qr_code || ""));
      setPixQrBase64(String(data.pix?.qr_code_base64 || ""));
      toast.success("QR Code PIX gerado! Copie o código ou simule em HML.");
    } catch (err: any) {
      setPayError(err?.message || "Erro ao gerar cobrança PIX.");
    } finally {
      setPixLoading(false);
    }
  };

  // Simular Pagamento PIX (EXCLUSIVO HML — bloqueado com 403 no servidor em Produção)
  const handleSimulateHmlPix = async () => {
    if (!payingBooking || !isHml) return;
    setPixSimulating(true);
    setPayError(null);
    try {
      const { data, error } = await supabase.functions.invoke("payment-gateway", {
        body: {
          action: "simulate_hml_barco_pix_approval",
          reserva_id: payingBooking.id,
          service_id: payingBooking.id,
        },
      });
      if (error) throw error;
      if (!data?.success) {
        throw new Error(data?.message || data?.error || "Falha na simulação PIX HML.");
      }
      toast.success(
        `Pagamento PIX (HML) aprovado! PIN: ${data.delivery_pin || "gerado"}`,
      );
      setPayingBooking(null);
      setActiveTab("minhas_reservas");
      void loadCatalogAndBookings(true);
    } catch (err: any) {
      setPayError(err?.message || "Erro ao simular pagamento PIX (HML).");
    } finally {
      setPixSimulating(false);
    }
  };

  const activeBookingsCount = useMemo(
    () =>
      myBookings.filter((b) =>
        ["confirmed", "waiting_min_passengers", "boarding", "in_progress"].includes(b.status),
      ).length,
    [myBookings],
  );

  const renderSortControls = (includeFastest: boolean) => {
    const options: SortKey[] = includeFastest
      ? ["price_asc", "price_desc", "name_asc", "name_desc", "online_first", "fastest"]
      : ["price_asc", "price_desc", "name_asc", "name_desc", "online_first"];
    return (
      <div className="relative">
        <button
          type="button"
          data-testid="barcos-comprar-sort-btn"
          aria-expanded={sortMenuOpen}
          onClick={() => setSortMenuOpen((open) => !open)}
          className={`h-10 px-3 rounded-xl border text-xs font-sans font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition ${
            sortMenuOpen
              ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
              : "bg-[#121215] border-zinc-800 text-zinc-100 hover:border-zinc-600"
          }`}
        >
          <SlidersHorizontal size={13} className={sortMenuOpen ? "text-[#09090B]" : "text-[#00E676]"} />
          <span>Ordenar: {SORT_LABELS[sortBy]}</span>
        </button>

        {sortMenuOpen && (
          <div
            data-testid="barcos-sort-options-menu"
            className="mt-2 p-2 rounded-2xl bg-[#121215] border border-zinc-700 shadow-2xl flex flex-wrap gap-1.5"
          >
            {options.map((opt) => {
              const active = sortBy === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  data-testid={`barcos-sort-option-${opt}`}
                  onClick={() => {
                    setSortBy(opt);
                    setSortMenuOpen(false);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-sans font-bold border cursor-pointer transition ${
                    active
                      ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                      : "bg-[#09090B] text-zinc-200 border-zinc-800 hover:border-zinc-600"
                  }`}
                >
                  {SORT_LABELS[opt]}
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      data-testid="barcos-discovery-page"
      className="min-h-[100dvh] bg-[#09090B] text-white font-sans pb-28"
    >
      {/* Header com respiro superior livre da pílula Informar Problemas */}
      <header className="sticky top-0 z-30 bg-[#09090B]/95 backdrop-blur-md border-b border-zinc-800 px-4 pt-12 sm:pt-5 pb-3">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => navigate("/app/home")}
              aria-label="Voltar para Comprar"
              className="w-9 h-9 rounded-xl bg-[#121215] border border-zinc-800 flex items-center justify-center text-zinc-200 cursor-pointer shrink-0"
            >
              <ArrowLeft size={16} />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Anchor size={15} className="text-[#00E676] shrink-0" />
                <h1 className="font-sans text-base font-extrabold text-white m-0 truncate">
                  Barcos · Ubatuba
                </h1>
              </div>
              <p className="text-[11px] text-zinc-400 m-0 truncate">
                Passeios, Táxi Boat e Encomendas Marítimas
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="barcos-comprar-my-bookings-btn"
              onClick={() => setActiveTab("minhas_reservas")}
              className={`px-3 h-9 rounded-xl text-xs font-sans font-extrabold border cursor-pointer inline-flex items-center gap-1.5 ${
                activeTab === "minhas_reservas"
                  ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                  : "bg-[#121215] text-zinc-100 border-zinc-800"
              }`}
            >
              <Calendar size={13} />
              <span className="hidden xs:inline">Minhas Reservas</span>
              <span className="xs:hidden">Reservas</span>
              {activeBookingsCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-zinc-950 text-[10px] font-black leading-none">
                  {activeBookingsCount}
                </span>
              )}
            </button>
            <HmlHeaderAvatarButton />
          </div>
        </div>

        {/* 3 Abas Principais */}
        <div className="max-w-3xl mx-auto mt-3 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {(
            [
              { key: "passeios", label: "Passeios", Icon: Compass },
              { key: "taxi_boat", label: "Táxi Boat", Icon: Ship },
              { key: "encomenda", label: "Encomendas", Icon: Package },
            ] as const
          ).map(({ key, label, Icon }) => {
            const active = activeTab === key;
            return (
              <button
                key={key}
                type="button"
                data-testid={`barcos-comprar-tab-${key}`}
                onClick={() => setActiveTab(key)}
                className={`flex-1 min-w-[100px] px-3.5 py-2 rounded-xl text-xs font-sans font-extrabold whitespace-nowrap inline-flex items-center justify-center gap-1.5 border cursor-pointer transition ${
                  active
                    ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                    : "bg-[#121215] text-zinc-300 border-zinc-800"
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
            <span>Carregando embarcações e roteiros de Ubatuba...</span>
          </div>
        ) : (
          <>
            {/* ============================================================
                ABA 1: PASSEIOS
               ============================================================ */}
            {activeTab === "passeios" && (
              <div className="space-y-3.5" data-testid="barcos-comprar-passeios-panel">
                {/* Busca + Ordenar (+ Baratos, + Caros, A–Z, Z–A, Online agora) */}
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
                      <input
                        data-testid="barcos-comprar-search-input"
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Buscar ilha, praia, roteiro ou barco..."
                        className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      data-testid="barcos-comprar-sort-btn"
                      aria-expanded={sortMenuOpen}
                      onClick={() => setSortMenuOpen((open) => !open)}
                      className={`h-10 px-3 rounded-xl border text-xs font-sans font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition ${
                        sortMenuOpen
                          ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                          : "bg-[#121215] border-zinc-800 text-zinc-200 hover:border-zinc-600"
                      }`}
                    >
                      <ArrowUpDown size={13} className={sortMenuOpen ? "text-[#09090B]" : "text-[#00E676]"} />
                      <span>{SORT_LABELS[sortBy]}</span>
                    </button>
                  </div>

                  {sortMenuOpen && (
                    <div
                      data-testid="barcos-sort-options-menu"
                      className="p-2 rounded-2xl bg-[#121215] border border-zinc-700 shadow-2xl flex flex-wrap gap-1.5"
                    >
                      {(["price_asc", "price_desc", "name_asc", "name_desc", "online_first"] as SortKey[]).map((opt) => {
                        const active = sortBy === opt;
                        return (
                          <button
                            key={opt}
                            type="button"
                            data-testid={`barcos-sort-option-${opt}`}
                            onClick={() => {
                              setSortBy(opt);
                              setSortMenuOpen(false);
                            }}
                            className={`px-3 py-1.5 rounded-xl text-xs font-sans font-bold border cursor-pointer transition ${
                              active
                                ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                                : "bg-[#09090B] text-zinc-200 border-zinc-800 hover:border-zinc-600"
                            }`}
                          >
                            {SORT_LABELS[opt]}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Chips ON/OFF: Tipo de Embarcação + Modalidades */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  <button
                    type="button"
                    data-testid="barcos-filter-combo"
                    aria-pressed={onlyCombo}
                    onClick={() => setOnlyCombo((v) => !v)}
                    className={`px-3 py-1.5 rounded-full text-xs whitespace-nowrap shrink-0 border cursor-pointer transition ${
                      onlyCombo
                        ? "bg-amber-400 text-zinc-950 font-extrabold border-amber-300"
                        : "bg-[#121215] text-amber-200 border-amber-400/35 font-semibold"
                    }`}
                  >
                    ✨ Com Combo
                  </button>
                  <button
                    type="button"
                    data-testid="barcos-filter-private"
                    aria-pressed={onlyPrivate}
                    onClick={() => setOnlyPrivate((v) => !v)}
                    className={`px-3 py-1.5 rounded-full text-xs whitespace-nowrap shrink-0 border cursor-pointer transition ${
                      onlyPrivate
                        ? "bg-sky-400 text-zinc-950 font-extrabold border-sky-300"
                        : "bg-[#121215] text-sky-200 border-sky-400/35 font-semibold"
                    }`}
                  >
                    🔒 Grupo Fechado
                  </button>
                  {BOAT_TYPES.map((bt) => {
                    const active = typeFilters.includes(bt.key);
                    return (
                      <button
                        key={bt.key}
                        type="button"
                        data-testid={`barcos-filter-type-${bt.key}`}
                        aria-pressed={active}
                        onClick={() =>
                          setTypeFilters((prev) =>
                            prev.includes(bt.key) ? prev.filter((k) => k !== bt.key) : [...prev, bt.key],
                          )
                        }
                        className={`px-3 py-1.5 rounded-full text-xs whitespace-nowrap shrink-0 border cursor-pointer transition ${
                          active
                            ? "bg-[#00E676] text-[#09090B] font-extrabold border-[#00E676]"
                            : "bg-[#121215] text-zinc-300 border-zinc-800 font-semibold"
                        }`}
                      >
                        {bt.emoji} {bt.label}
                      </button>
                    );
                  })}
                </div>

                {/* Chips Ponto de Embarque */}
                {availablePiers.length > 0 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    {availablePiers.map((pier) => {
                      const active = pierFilters.includes(pier);
                      return (
                        <button
                          key={pier}
                          type="button"
                          aria-pressed={active}
                          onClick={() =>
                            setPierFilters((prev) =>
                              prev.includes(pier) ? prev.filter((p) => p !== pier) : [...prev, pier],
                            )
                          }
                          className={`px-2.5 py-1 rounded-full text-[11px] whitespace-nowrap shrink-0 border cursor-pointer ${
                            active
                              ? "bg-white text-zinc-950 font-extrabold border-white"
                              : "bg-[#09090B] text-zinc-400 border-zinc-800 font-semibold"
                          }`}
                        >
                          ⚓ {pier}
                        </button>
                      );
                    })}
                  </div>
                )}

                {visibleRoutes.length === 0 ? (
                  <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-8 text-center text-xs text-zinc-500">
                    Nenhum roteiro encontrado para os filtros aplicados.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {visibleRoutes.map((r) => {
                      const boat = boatById.get(r.embarcacao_id);
                      const activeCombos = (r.combos || []).filter((c) => c.ativo !== false);
                      const fromPrice = r.aceita_individual && r.preco_individual
                        ? r.preco_individual
                        : activeCombos[0]?.preco_bruto ?? r.preco_grupo_fechado ?? 0;

                      return (
                        <article
                          key={r.id}
                          data-testid={`barcos-route-card-${r.id}`}
                          className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {boat && (
                                  <span className="px-2 py-0.5 rounded-md bg-zinc-900 border border-zinc-700 text-[10px] font-bold text-zinc-200">
                                    {getBoatTypeEmoji(boat.tipo_embarcacao)}{" "}
                                    {getBoatTypeLabel(boat.tipo_embarcacao)} · {boat.nome_embarcacao}
                                  </span>
                                )}
                                {activeCombos.length > 0 && (
                                  <span className="px-2 py-0.5 rounded-full bg-amber-400/15 border border-amber-400/35 text-amber-200 text-[10px] font-extrabold">
                                    Combo disponível
                                  </span>
                                )}
                                {r.aceita_grupo_fechado && (
                                  <span className="px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-500/35 text-sky-200 text-[10px] font-extrabold">
                                    Privativo
                                  </span>
                                )}
                              </div>
                              <h2 className="font-sans text-base font-extrabold text-white m-0 mt-1.5">
                                {r.titulo}
                              </h2>
                              <p className="text-xs text-zinc-400 m-0 mt-1">
                                <MapPin size={11} className="inline mr-1 text-[#00E676]" />
                                {r.ponto_embarque} ·{" "}
                                <Clock size={11} className="inline mx-1 text-zinc-500" />
                                {Math.round((r.duracao_minutos || 240) / 60)}h ·{" "}
                                <Users size={11} className="inline mx-1 text-zinc-500" />
                                {r.min_passageiros}–{r.max_passageiros} pax
                              </p>
                            </div>

                            <div className="text-right shrink-0">
                              <span className="text-[10px] text-zinc-400 block">A partir de</span>
                              <strong className="font-mono text-base font-extrabold text-[#00E676]">
                                {formatBarcoBrl(fromPrice)}
                              </strong>
                            </div>
                          </div>

                          {Array.isArray(r.paradas) && r.paradas.length > 0 && (
                            <p className="text-[11px] text-zinc-300 m-0">
                              Paradas: {r.paradas.map((p) => p.nome).join(" → ")}
                            </p>
                          )}

                          {Array.isArray(r.itens_inclusos) && r.itens_inclusos.length > 0 && (
                            <div
                              data-testid={`barcos-route-itens-${r.id}`}
                              className="flex flex-wrap gap-1.5"
                            >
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

                          <button
                            type="button"
                            data-testid={`barcos-open-route-btn-${r.id}`}
                            onClick={() => openRouteBookingModal(r)}
                            className="w-full h-10 rounded-xl bg-[#00E676] text-[#09090B] font-sans text-xs font-extrabold border-0 cursor-pointer"
                          >
                            Escolher Data &amp; Reservar
                          </button>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ============================================================
                ABA 2: TÁXI BOAT
               ============================================================ */}
            {activeTab === "taxi_boat" && (
              <div className="space-y-4" data-testid="barcos-comprar-taxi-panel">
                <section className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3">
                  <h2 className="font-sans text-sm font-extrabold text-white m-0">
                    Travessia Rápida · Táxi Boat
                  </h2>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <label className="block space-y-1">
                      <span className="text-xs font-bold text-zinc-300">Origem (Píer / Praia)</span>
                      <select
                        value={taxiOrigem}
                        onChange={(e) => setTaxiOrigem(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                      >
                        {UBATUBA_BOARDING_POINTS.map((p) => (
                          <option key={p.id} value={p.nome}>
                            {p.nome}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block space-y-1">
                      <span className="text-xs font-bold text-zinc-300">Destino (Ilha / Praia)</span>
                      <select
                        value={taxiDestino}
                        onChange={(e) => setTaxiDestino(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                      >
                        {UBATUBA_DESTINOS_NAUTICOS.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                        <option value="__custom__">Outro destino...</option>
                      </select>
                      {taxiDestino === "__custom__" && (
                        <input
                          type="text"
                          value={taxiDestinoCustom}
                          onChange={(e) => setTaxiDestinoCustom(e.target.value)}
                          placeholder="Digite a praia ou ilha"
                          className="w-full h-9 px-3 mt-1 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                        />
                      )}
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 items-end">
                    <div className="space-y-1">
                      <span className="text-xs font-bold text-zinc-300 block">Quando</span>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setTaxiQuando("agora")}
                          className={`h-10 rounded-xl text-xs font-extrabold border cursor-pointer ${
                            taxiQuando === "agora"
                              ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                              : "bg-[#09090B] text-zinc-300 border-zinc-800"
                          }`}
                        >
                          Agora
                        </button>
                        <button
                          type="button"
                          onClick={() => setTaxiQuando("agendar")}
                          className={`h-10 rounded-xl text-xs font-extrabold border cursor-pointer ${
                            taxiQuando === "agendar"
                              ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                              : "bg-[#09090B] text-zinc-300 border-zinc-800"
                          }`}
                        >
                          Agendar
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <span className="text-xs font-bold text-zinc-300 block">Passageiros</span>
                      <div className="h-10 px-2 rounded-xl bg-[#09090B] border border-zinc-700 flex items-center justify-between">
                        <button
                          type="button"
                          onClick={() => setTaxiPax((v) => Math.max(1, v - 1))}
                          className="w-7 h-7 rounded-lg bg-zinc-900 text-white flex items-center justify-center border-0 cursor-pointer"
                        >
                          <Minus size={13} />
                        </button>
                        <span className="font-mono text-sm font-extrabold text-white">{taxiPax}</span>
                        <button
                          type="button"
                          onClick={() => setTaxiPax((v) => Math.min(30, v + 1))}
                          className="w-7 h-7 rounded-lg bg-zinc-900 text-white flex items-center justify-center border-0 cursor-pointer"
                        >
                          <Plus size={13} />
                        </button>
                      </div>
                    </div>
                  </div>

                  {taxiQuando === "agendar" && (
                    <div className="grid grid-cols-2 gap-2.5">
                      <input
                        type="date"
                        value={taxiData}
                        onChange={(e) => setTaxiData(e.target.value)}
                        className="h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                      />
                      <input
                        type="time"
                        value={taxiHorario}
                        onChange={(e) => setTaxiHorario(e.target.value)}
                        className="h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                      />
                    </div>
                  )}
                </section>

                {/* Ordenação & Chips de Tipo de Embarcação no Táxi Boat */}
                <div className="space-y-2">
                  {renderSortControls(true)}
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                    {BOAT_TYPES.map((bt) => {
                      const active = typeFilters.includes(bt.key);
                      return (
                        <button
                          key={`taxi-type-${bt.key}`}
                          type="button"
                          aria-pressed={active}
                          onClick={() =>
                            setTypeFilters((prev) =>
                              prev.includes(bt.key) ? prev.filter((k) => k !== bt.key) : [...prev, bt.key],
                            )
                          }
                          className={`px-3 py-1.5 rounded-full text-xs whitespace-nowrap shrink-0 border cursor-pointer transition ${
                            active
                              ? "bg-[#00E676] text-[#09090B] font-extrabold border-[#00E676]"
                              : "bg-[#121215] text-zinc-300 border-zinc-800 font-semibold"
                          }`}
                        >
                          {bt.emoji} {bt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Rotas Publicadas com Preço Fechado (Táxi Boat) */}
                {publishedTaxiRoutes.length > 0 && (
                  <div className="space-y-2.5" data-testid="barcos-taxi-published-routes">
                    <h3 className="font-sans text-xs font-extrabold text-sky-300 uppercase tracking-wider m-0">
                      Rotas com Tarifa Fechada
                    </h3>
                    {publishedTaxiRoutes.map(({ rt, boat }) => {
                      if (!boat) return null;
                      return (
                        <div
                          key={rt.id}
                          data-testid={`barcos-taxi-route-card-${rt.id}`}
                          className="rounded-2xl bg-[#121215] border border-sky-500/30 p-4 space-y-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {boat.is_online && (
                                  <span className="px-2 py-0.5 rounded-full bg-[#00E676]/15 border border-[#00E676]/45 text-[#00E676] text-[10px] font-extrabold inline-flex items-center gap-1">
                                    <Radio size={10} /> Online agora
                                  </span>
                                )}
                                <span className="text-[11px] text-zinc-400">
                                  {getBoatTypeEmoji(boat.tipo_embarcacao)} {boat.nome_embarcacao}
                                </span>
                              </div>
                              <h4 className="font-sans text-sm font-extrabold text-white m-0 mt-1">
                                {rt.origem_local} → {rt.destino_local}
                              </h4>
                              <p className="text-xs text-zinc-400 m-0">
                                ~{rt.tempo_estimado_min || 20} min · Até {boat.capacidade_max_passageiros} pax
                                {rt.observacoes ? ` · ${rt.observacoes}` : ""}
                              </p>
                            </div>
                            <div className="text-right shrink-0">
                              <span className="text-[10px] text-zinc-400 block">Preço fechado</span>
                              <strong className="font-mono text-base font-extrabold text-[#00E676]">
                                {formatBarcoBrl(rt.preco_taxi_boat)}
                              </strong>
                            </div>
                          </div>

                          <button
                            type="button"
                            data-testid={`barcos-call-taxi-route-btn-${rt.id}`}
                            disabled={creatingBooking}
                            onClick={() => openTaxiDetailModal(boat, rt)}
                            className="w-full h-10 rounded-xl bg-[#00E676] text-[#09090B] font-sans text-xs font-extrabold border-0 cursor-pointer"
                          >
                            Reservar Rota ({formatBarcoBrl(rt.preco_taxi_boat)})
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="space-y-3">
                  {taxiBoats.length === 0 ? (
                    <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-8 text-center text-xs text-zinc-500">
                      Nenhuma embarcação compatível com {taxiPax} passageiros disponível para Táxi Boat.
                    </div>
                  ) : (
                    taxiBoats.map((boat) => (
                      <div
                        key={boat.id}
                        className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {boat.is_online && (
                                <span className="px-2 py-0.5 rounded-full bg-[#00E676]/15 border border-[#00E676]/45 text-[#00E676] text-[10px] font-extrabold inline-flex items-center gap-1">
                                  <Radio size={10} /> Online agora
                                </span>
                              )}
                              <span className="text-[11px] text-zinc-400">
                                {getBoatTypeEmoji(boat.tipo_embarcacao)} {getBoatTypeLabel(boat.tipo_embarcacao)}
                              </span>
                            </div>
                            <h3 className="font-sans text-sm font-extrabold text-white m-0 mt-1">
                              {boat.nome_embarcacao}
                            </h3>
                            <p className="text-xs text-zinc-400 m-0">
                              Base: {boat.ponto_embarque_principal || "Ubatuba"} · Até {boat.capacidade_max_passageiros} pax
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <span className="text-[10px] text-zinc-400 block">Tarifa estimada</span>
                            <strong className="font-mono text-base font-extrabold text-[#00E676]">
                              {formatBarcoBrl(boat.tarifa_base_taxi_boat || 120)}
                            </strong>
                          </div>
                        </div>

                        <button
                          type="button"
                          data-testid={`barcos-call-taxi-btn-${boat.id}`}
                          disabled={creatingBooking}
                          onClick={() => openTaxiDetailModal(boat)}
                          className="w-full h-10 rounded-xl bg-[#00E676] text-[#09090B] font-sans text-xs font-extrabold border-0 cursor-pointer"
                        >
                          Ver Detalhes &amp; Reservar Táxi Boat
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* ============================================================
                ABA 3: ENCOMENDAS MARÍTIMAS
               ============================================================ */}
            {activeTab === "encomenda" && (
              <div className="space-y-4" data-testid="barcos-comprar-encomenda-panel">
                <section className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3">
                  <h2 className="font-sans text-sm font-extrabold text-white m-0">
                    Envio Marítimo de Encomendas
                  </h2>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <label className="block space-y-1">
                      <span className="text-xs font-bold text-zinc-300">Origem (Píer / Praia)</span>
                      <select
                        value={encOrigem}
                        onChange={(e) => setEncOrigem(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                      >
                        {UBATUBA_BOARDING_POINTS.map((p) => (
                          <option key={p.id} value={p.nome}>
                            {p.nome}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-bold text-zinc-300">Destino (Ilha / Praia)</span>
                      <input
                        type="text"
                        value={encDestino}
                        onChange={(e) => setEncDestino(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                      />
                    </label>
                    <label className="block space-y-1 sm:col-span-2">
                      <span className="text-xs font-bold text-zinc-300">Descrição do Pacote *</span>
                      <input
                        data-testid="barcos-encomenda-desc-input"
                        type="text"
                        value={encDescricao}
                        onChange={(e) => setEncDescricao(e.target.value)}
                        placeholder="Ex.: Caixa térmica com mantimentos / peças náuticas"
                        className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-bold text-zinc-300">Peso estimado (kg) *</span>
                      <input
                        data-testid="barcos-encomenda-peso-input"
                        type="number"
                        min={0.1}
                        step={0.5}
                        value={encPesoKg}
                        onChange={(e) => {
                          setEncPesoKg(e.target.value);
                          setEncValidationError(null);
                        }}
                        className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs font-mono text-white outline-none"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-bold text-zinc-300">Nome do Destinatário *</span>
                      <input
                        data-testid="barcos-encomenda-dest-nome-input"
                        type="text"
                        value={encDestNome}
                        onChange={(e) => {
                          setEncDestNome(e.target.value);
                          setEncValidationError(null);
                        }}
                        placeholder="Quem recebe no destino"
                        className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                      />
                    </label>

                    {/* Dimensões Obrigatórias em cm (C × L × A) */}
                    <div className="sm:col-span-2 rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-2">
                      <span className="text-xs font-extrabold text-amber-200 inline-flex items-center gap-1.5">
                        <Ruler size={13} /> Dimensões obrigatórias do volume (cm) *
                      </span>
                      <div className="grid grid-cols-3 gap-2">
                        <label className="block space-y-1">
                          <span className="text-[10px] font-bold text-zinc-400">Comprimento</span>
                          <input
                            data-testid="barcos-encomenda-comp-input"
                            type="number"
                            min={1}
                            placeholder="Ex.: 40"
                            value={encCompCm}
                            onChange={(e) => {
                              setEncCompCm(e.target.value);
                              setEncValidationError(null);
                            }}
                            className="w-full h-9 px-2.5 rounded-lg bg-[#121215] border border-zinc-700 text-xs font-mono text-white outline-none"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="text-[10px] font-bold text-zinc-400">Largura</span>
                          <input
                            data-testid="barcos-encomenda-larg-input"
                            type="number"
                            min={1}
                            placeholder="Ex.: 30"
                            value={encLargCm}
                            onChange={(e) => {
                              setEncLargCm(e.target.value);
                              setEncValidationError(null);
                            }}
                            className="w-full h-9 px-2.5 rounded-lg bg-[#121215] border border-zinc-700 text-xs font-mono text-white outline-none"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="text-[10px] font-bold text-zinc-400">Altura</span>
                          <input
                            data-testid="barcos-encomenda-alt-input"
                            type="number"
                            min={1}
                            placeholder="Ex.: 25"
                            value={encAltCm}
                            onChange={(e) => {
                              setEncAltCm(e.target.value);
                              setEncValidationError(null);
                            }}
                            className="w-full h-9 px-2.5 rounded-lg bg-[#121215] border border-zinc-700 text-xs font-mono text-white outline-none"
                          />
                        </label>
                      </div>
                    </div>

                    {/* Fotos Obrigatórias do Volume (1 a 4 fotos) */}
                    <div className="sm:col-span-2 rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-amber-200 inline-flex items-center gap-1.5">
                          <Camera size={13} /> Fotos obrigatórias do volume (1 a 4) *
                        </span>
                        <label className="px-3 py-1.5 rounded-lg bg-amber-400/15 border border-amber-400/40 text-amber-200 text-[11px] font-bold cursor-pointer">
                          {uploadingEncPhoto
                            ? "Enviando..."
                            : `+ Adicionar foto (${encFotos.length}/4)`}
                          <input
                            data-testid="barcos-encomenda-photo-input"
                            type="file"
                            accept="image/*"
                            multiple
                            disabled={uploadingEncPhoto || encFotos.length >= 4}
                            className="hidden"
                            onChange={(e) => void handleUploadEncomendaPhotos(e.target.files)}
                          />
                        </label>
                      </div>
                      {encFotos.length === 0 ? (
                        <p className="text-[11px] text-zinc-400 m-0">
                          Anexe ao menos 1 foto do pacote para o comandante conferir o volume antes do embarque.
                        </p>
                      ) : (
                        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                          {encFotos.map((url, idx) => (
                            <div
                              key={`enc-foto-${idx}`}
                              className="relative w-16 h-16 rounded-xl overflow-hidden border border-zinc-700 shrink-0"
                            >
                              <img
                                src={url}
                                alt={`Foto do volume ${idx + 1}`}
                                className="w-full h-full object-cover"
                              />
                              <button
                                type="button"
                                aria-label={`Remover foto ${idx + 1}`}
                                onClick={() =>
                                  setEncFotos((prev) => prev.filter((_, i) => i !== idx))
                                }
                                className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/80 text-rose-300 flex items-center justify-center border-0 cursor-pointer"
                              >
                                <Trash2 size={10} />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <label className="block space-y-1 sm:col-span-2">
                      <span className="text-xs font-bold text-zinc-300">WhatsApp do Destinatário *</span>
                      <input
                        data-testid="barcos-encomenda-dest-tel-input"
                        type="tel"
                        value={encDestTel}
                        onChange={(e) => {
                          setEncDestTel(e.target.value);
                          setEncValidationError(null);
                        }}
                        placeholder="(12) 99999-0000"
                        className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                      />
                    </label>
                  </div>

                  {encValidationError && (
                    <div
                      data-testid="barcos-encomenda-validation-error"
                      className="rounded-xl bg-rose-500/10 border border-rose-500/40 px-3 py-2 text-xs text-rose-200 font-bold flex items-center gap-2"
                    >
                      <AlertTriangle size={14} className="shrink-0" />
                      <span>{encValidationError}</span>
                    </div>
                  )}
                </section>

                {/* Ordenação na aba Encomendas */}
                {renderSortControls(true)}

                {/* Rotas Publicadas para Encomendas */}
                {publishedEncomendaRoutes.length > 0 && (
                  <div className="space-y-2.5" data-testid="barcos-encomenda-published-routes">
                    <h3 className="font-sans text-xs font-extrabold text-amber-300 uppercase tracking-wider m-0">
                      Rotas com Tarifa Fechada para Encomendas
                    </h3>
                    {publishedEncomendaRoutes.map(({ rt, boat }) => {
                      if (!boat) return null;
                      const isSelected = resolvedEncomendaTarget?.key === `rt:${rt.id}`;
                      return (
                        <div
                          key={rt.id}
                          onClick={() => setSelectedEncomendaTargetKey(`rt:${rt.id}`)}
                          className={`rounded-2xl bg-[#121215] border p-4 space-y-3 cursor-pointer transition ${
                            isSelected ? "border-amber-400 ring-1 ring-amber-400/50" : "border-amber-400/30"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {isSelected && (
                                  <span className="px-2 py-0.5 rounded-full bg-amber-400 text-zinc-950 text-[10px] font-extrabold">
                                    Selecionada ✓
                                  </span>
                                )}
                                {boat.is_online && (
                                  <span className="px-2 py-0.5 rounded-full bg-[#00E676]/15 border border-[#00E676]/45 text-[#00E676] text-[10px] font-extrabold">
                                    Online agora
                                  </span>
                                )}
                                <span className="text-[11px] text-zinc-400">
                                  {getBoatTypeEmoji(boat.tipo_embarcacao)} {boat.nome_embarcacao}
                                </span>
                              </div>
                              <h4 className="font-sans text-sm font-extrabold text-white m-0 mt-1">
                                {rt.origem_local} → {rt.destino_local}
                              </h4>
                              <p className="text-xs text-zinc-400 m-0">
                                ~{rt.tempo_estimado_min || 20} min · Pagamento retido até PIN de 4 dígitos
                              </p>
                            </div>
                            <strong className="font-mono text-base font-extrabold text-amber-300">
                              {formatBarcoBrl(rt.preco_encomenda)}
                            </strong>
                          </div>

                          <button
                            type="button"
                            data-testid={`barcos-send-encomenda-route-btn-${rt.id}`}
                            disabled={creatingBooking}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedEncomendaTargetKey(`rt:${rt.id}`);
                              void handleCreateEncomenda(boat, rt);
                            }}
                            className="w-full h-10 rounded-xl bg-amber-400 text-zinc-950 font-sans text-xs font-extrabold border-0 cursor-pointer"
                          >
                            Enviar nesta Rota ({formatBarcoBrl(rt.preco_encomenda)})
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="space-y-3">
                  {encomendaBoats.length === 0 ? (
                    <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 text-center text-xs text-zinc-400">
                      Nenhuma embarcação habilitada para Encomendas Marítimas no momento.
                    </div>
                  ) : (
                    encomendaBoats.map((boat) => {
                      const isSelected = resolvedEncomendaTarget?.key === `boat:${boat.id}`;
                      return (
                        <div
                          key={boat.id}
                          onClick={() => setSelectedEncomendaTargetKey(`boat:${boat.id}`)}
                          className={`rounded-2xl bg-[#121215] border p-4 space-y-3 cursor-pointer transition ${
                            isSelected ? "border-amber-400 ring-1 ring-amber-400/50" : "border-zinc-800"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {isSelected && (
                                  <span className="px-2 py-0.5 rounded-full bg-amber-400 text-zinc-950 text-[10px] font-extrabold">
                                    Selecionada ✓
                                  </span>
                                )}
                                {boat.is_online && (
                                  <span className="px-2 py-0.5 rounded-full bg-[#00E676]/15 border border-[#00E676]/45 text-[#00E676] text-[10px] font-extrabold">
                                    Online agora
                                  </span>
                                )}
                                <span className="text-[11px] text-zinc-400">
                                  {getBoatTypeEmoji(boat.tipo_embarcacao)} {getBoatTypeLabel(boat.tipo_embarcacao)}
                                </span>
                              </div>
                              <h3 className="font-sans text-sm font-extrabold text-white m-0 mt-1">
                                {boat.nome_embarcacao}
                              </h3>
                              <p className="text-xs text-zinc-400 m-0">
                                Base: {boat.ponto_embarque_principal || "Ubatuba"} · Pagamento retido até PIN de 4 dígitos
                              </p>
                            </div>
                            <strong className="font-mono text-base font-extrabold text-amber-300">
                              {formatBarcoBrl(boat.tarifa_base_encomenda || 65)}
                            </strong>
                          </div>

                          <button
                            type="button"
                            data-testid={`barcos-send-encomenda-btn-${boat.id}`}
                            disabled={creatingBooking}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedEncomendaTargetKey(`boat:${boat.id}`);
                              void handleCreateEncomenda(boat);
                            }}
                            className="w-full h-10 rounded-xl bg-amber-400 text-zinc-950 font-sans text-xs font-extrabold border-0 cursor-pointer"
                          >
                            Contratar Envio Marítimo
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Rodapé CTA Fixo Sempre Visível acima da BottomNav / barra Android (fix P0 botão Enviar) */}
                <div
                  data-testid="barcos-encomenda-sticky-footer"
                  className="sticky bottom-20 sm:bottom-4 z-30 shrink-0 rounded-2xl bg-[#121215]/95 backdrop-blur-md border border-amber-400/50 p-3.5 shadow-2xl space-y-2 pb-[calc(0.875rem+env(safe-area-inset-bottom))]"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span
                      data-testid="barcos-encomenda-missing-hint"
                      className={
                        encomendaMissingChecklist.length > 0
                          ? "text-amber-200 font-semibold leading-snug"
                          : "text-[#00E676] font-bold leading-snug"
                      }
                    >
                      {encomendaMissingChecklist.length > 0
                        ? `Pendente: ${encomendaMissingChecklist.join(" · ")}`
                        : `Pronto para enviar · ${resolvedEncomendaTarget?.label || ""}`}
                    </span>
                    {resolvedEncomendaTarget && (
                      <strong className="font-mono text-sm font-extrabold text-amber-300 shrink-0">
                        {formatBarcoBrl(resolvedEncomendaTarget.price)}
                      </strong>
                    )}
                  </div>

                  <button
                    type="button"
                    data-testid="barcos-encomenda-submit-btn"
                    disabled={creatingBooking}
                    onClick={() => {
                      if (!resolvedEncomendaTarget) {
                        const msg = "Nenhuma embarcação disponível para Encomendas Marítimas no momento.";
                        setEncValidationError(msg);
                        toast.error(msg);
                        return;
                      }
                      void handleCreateEncomenda(
                        resolvedEncomendaTarget.boat,
                        resolvedEncomendaTarget.routeTarifa,
                      );
                    }}
                    className="w-full h-11 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-sans text-sm font-extrabold border-0 cursor-pointer transition disabled:opacity-50"
                  >
                    {creatingBooking
                      ? "Preparando Envio..."
                      : resolvedEncomendaTarget
                        ? `Enviar Encomenda e Pagar (${formatBarcoBrl(resolvedEncomendaTarget.price)})`
                        : "Enviar Encomenda e Pagar"}
                  </button>
                </div>
              </div>
            )}

            {/* ============================================================
                MINHAS RESERVAS (ACOMPANHAMENTO + PIN + MAPA AO VIVO)
               ============================================================ */}
            {activeTab === "minhas_reservas" && (
              <div className="space-y-3" data-testid="barcos-comprar-minhas-reservas-panel">
                <div className="flex items-center justify-between">
                  <h2 className="font-sans text-base font-extrabold text-white m-0">
                    Minhas Reservas Náuticas
                  </h2>
                  <button
                    type="button"
                    onClick={() => void loadCatalogAndBookings(false)}
                    className="px-2.5 py-1.5 rounded-xl bg-[#121215] border border-zinc-800 text-xs text-[#00E676] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw size={12} /> Atualizar
                  </button>
                </div>

                {myBookings.length === 0 ? (
                  <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-8 text-center text-xs text-zinc-500">
                    Você ainda não fez nenhuma reserva de Barcos.
                  </div>
                ) : (
                  myBookings.map((b) => {
                    const liveTracking =
                      (b.status === "boarding" || b.status === "in_progress") &&
                      b.boat &&
                      isValidLatLng(b.boat.lat, b.boat.lng);

                    return (
                      <div
                        key={b.id}
                        data-testid={`barcos-my-booking-card-${b.id}`}
                        className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="px-2 py-0.5 rounded-md bg-sky-500/15 border border-sky-500/35 text-sky-200 text-[10px] font-extrabold">
                                {BARCO_TIPO_SERVICO_LABELS[b.tipo_servico]}
                              </span>
                              <span className="px-2 py-0.5 rounded-full bg-zinc-900 border border-zinc-700 text-[10px] font-bold text-zinc-200">
                                {BARCO_RESERVA_STATUS_LABELS[b.status]}
                              </span>
                            </div>
                            <h3 className="font-sans text-sm font-extrabold text-white m-0 mt-1">
                              {b.route_titulo || `${b.origem_local || "Ubatuba"} → ${b.destino_local || ""}`}
                            </h3>
                            <p className="text-xs text-zinc-400 m-0">
                              {b.boat?.nome_embarcacao || "Embarcação UBT"} · {b.data_agendada}
                              {b.horario_agendado ? ` às ${b.horario_agendado}` : ""} · {b.qtd_passageiros} pax
                            </p>
                          </div>
                          <strong className="font-mono text-sm font-extrabold text-[#00E676] shrink-0">
                            {formatBarcoBrl(b.valor_bruto)}
                          </strong>
                        </div>

                        {/* Selo de Pagamento Retido (Escrow) + PIN de 4 dígitos destacado */}
                        {isBarcoPaymentHeld(b) && b.status !== "cancelled" && (
                          <div
                            data-testid={`barcos-buyer-escrow-badge-${b.id}`}
                            className="rounded-xl bg-amber-400/10 border border-amber-400/35 px-3 py-2 text-[11px] text-amber-200 font-bold"
                          >
                            🔒 Pagamento retido · Liberação no embarque via PIN
                          </div>
                        )}

                        {b.delivery_pin && isBarcoPaymentConfirmed(b.payment_status) && b.status !== "completed" && (
                          <div
                            data-testid={`barcos-my-booking-pin-${b.id}`}
                            className="rounded-xl bg-[#00E676]/10 border border-[#00E676]/40 px-3.5 py-2.5 flex items-center justify-between gap-2"
                          >
                            <div className="text-xs text-[#00E676]">
                              <span className="font-extrabold inline-flex items-center gap-1">
                                <KeyRound size={13} /> Seu PIN de Confirmação
                              </span>
                              <p className="text-[11px] text-zinc-300 m-0">
                                Informe ao marinheiro no embarque/entrega para liberar o pagamento.
                              </p>
                            </div>
                            <span className="font-mono text-xl font-black tracking-widest text-[#00E676]">
                              {b.delivery_pin}
                            </span>
                          </div>
                        )}

                        {/* Mapa ao Vivo durante Embarque / Navegação */}
                        {liveTracking && b.boat && (
                          <div className="rounded-xl overflow-hidden border border-zinc-800 h-44">
                            <UBTMap
                              defaultCenter={{
                                lat: Number(b.boat.lat),
                                lng: Number(b.boat.lng),
                              }}
                              defaultZoom={13}
                              style={{ width: "100%", height: "100%" }}
                            >
                              <AdvancedMarker
                                position={{
                                  lat: Number(b.boat.lat),
                                  lng: Number(b.boat.lng),
                                }}
                              >
                                <div className="px-2.5 py-1 rounded-full bg-[#00E676] text-[#09090B] text-[11px] font-extrabold shadow-lg">
                                  {getBoatTypeEmoji(b.boat.tipo_embarcacao)} {b.boat.nome_embarcacao}
                                </div>
                              </AdvancedMarker>
                            </UBTMap>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-800">
                          {!isBarcoPaymentConfirmed(b.payment_status) && b.status === "pending_payment" && (
                            <button
                              type="button"
                              onClick={() => openPaymentForBooking(b)}
                              className="px-4 py-2 rounded-xl bg-[#00E676] text-[#09090B] font-sans text-xs font-extrabold border-0 cursor-pointer"
                            >
                              Pagar Agora
                            </button>
                          )}
                          {isBarcoPaymentConfirmed(b.payment_status) && (
                            <button
                              type="button"
                              onClick={() => setReceiptBooking(b)}
                              className="px-3 py-1.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs font-bold text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <FileText size={12} /> Recibo
                            </button>
                          )}
                          {(b.status === "pending_payment" ||
                            b.status === "confirmed" ||
                            b.status === "waiting_min_passengers") && (
                            <button
                              type="button"
                              data-testid={`barcos-cancel-booking-btn-${b.id}`}
                              onClick={() => setCancelBookingTarget(b)}
                              className="px-3 py-1.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs font-bold text-rose-200 cursor-pointer"
                            >
                              Cancelar reserva
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </>
        )}
      </main>

      {/* =====================================================================
          MODAL BOTTOM-SHEET: RESERVAR PASSEIO (INDIVIDUAL / COMBO / GRUPO)
         ===================================================================== */}
      {bookingRoute && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="barcos-booking-modal"
          className="fixed inset-0 z-[2200] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl bg-[#121215] border border-zinc-800 shadow-2xl">
            <div className="shrink-0 px-5 py-4 border-b border-zinc-800 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="font-sans text-base font-extrabold text-white m-0 truncate">
                  {bookingRoute.titulo}
                </h3>
                <p className="text-[11px] text-zinc-400 m-0">
                  Embarque: {bookingRoute.ponto_embarque} · {bookingRoute.min_passageiros}–{bookingRoute.max_passageiros} pax
                </p>
              </div>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setBookingRoute(null)}
                className="w-8 h-8 rounded-xl bg-[#09090B] border border-zinc-800 text-zinc-300 flex items-center justify-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
              {/* Data & Horário */}
              <div className="grid grid-cols-2 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Data</span>
                  <input
                    data-testid="barcos-booking-date-input"
                    type="date"
                    min={todayIsoBr()}
                    value={bookingDate}
                    onChange={(e) => setBookingDate(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Horário de Saída</span>
                  <select
                    data-testid="barcos-booking-time-select"
                    value={bookingTime}
                    onChange={(e) => setBookingTime(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs font-mono text-white outline-none"
                  >
                    {(bookingRoute.horarios_saida?.length ? bookingRoute.horarios_saida : ["09:00"]).map((h) => {
                      const slotCheck = evaluateBarcoAdvanceWindow(
                        bookingDate,
                        h,
                        bookingBoat?.prazo_antecedencia_horas,
                      );
                      return (
                        <option key={h} value={h}>
                          {h}
                          {!slotCheck.allowed
                            ? ` (encerrado · mín. ${slotCheck.minHours}h)`
                            : ""}
                        </option>
                      );
                    })}
                  </select>
                </label>
              </div>

              {/* Alerta de Prazo Mínimo de Antecedência */}
              {!bookingAdvanceWindow.allowed && (
                <div
                  data-testid="barcos-advance-cutoff-warning"
                  className="rounded-xl bg-amber-400/10 border border-amber-400/40 px-3.5 py-2.5 text-xs text-amber-200 flex items-start gap-2"
                >
                  <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                  <span>{bookingAdvanceWindow.reason}</span>
                </div>
              )}

              {/* Itens Inclusos do Passeio */}
              {Array.isArray(bookingRoute.itens_inclusos) && bookingRoute.itens_inclusos.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {bookingRoute.itens_inclusos.map((item) => (
                    <span
                      key={`modal-inc-${item}`}
                      className="px-2 py-0.5 rounded-full bg-[#00E676]/10 border border-[#00E676]/30 text-[#00E676] text-[10px] font-bold"
                    >
                      ✓ {item}
                    </span>
                  ))}
                </div>
              )}

              {/* Status de Vagas & Quórum ao Vivo */}
              {bookingQuorum && (
                <div
                  data-testid="barcos-booking-quorum-banner"
                  className={`rounded-xl px-3.5 py-2.5 text-xs border flex items-center justify-between gap-2 ${
                    slotOccupancy.has_private_group || bookingQuorum.isFull
                      ? "bg-rose-500/10 border-rose-500/40 text-rose-200"
                      : bookingQuorum.quorumMet
                        ? "bg-[#00E676]/10 border-[#00E676]/35 text-[#00E676]"
                        : "bg-amber-400/10 border-amber-400/35 text-amber-200"
                  }`}
                >
                  <span className="font-bold">
                    {loadingOccupancy
                      ? "Consultando vagas..."
                      : slotOccupancy.has_private_group
                        ? "Saída lotada (Grupo Fechado)"
                        : `${bookingQuorum.remainingSeats} vaga(s) restante(s)`}
                  </span>
                  <span className="text-[11px]">
                    {bookingQuorum.quorumMet
                      ? "Mínimo confirmado ✅"
                      : `Faltam ${bookingQuorum.missingForMin} para mínimo`}
                  </span>
                </div>
              )}

              {/* Seletor de Modalidade: Individual | Combo | Grupo Fechado */}
              <div className="space-y-2">
                <span className="text-xs font-extrabold text-zinc-200 block">
                  Modalidade de Cobrança
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {bookingRoute.aceita_individual && (
                    <button
                      type="button"
                      data-testid="barcos-mode-individual"
                      onClick={() => setPriceMode("individual")}
                      className={`py-2.5 px-2 rounded-xl text-xs font-sans font-extrabold border cursor-pointer ${
                        priceMode === "individual"
                          ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                          : "bg-[#09090B] text-zinc-300 border-zinc-800"
                      }`}
                    >
                      Individual
                    </button>
                  )}
                  {activeBookingCombos.length > 0 && (
                    <button
                      type="button"
                      data-testid="barcos-mode-combo"
                      onClick={() => setPriceMode("combo")}
                      className={`py-2.5 px-2 rounded-xl text-xs font-sans font-extrabold border cursor-pointer ${
                        priceMode === "combo"
                          ? "bg-amber-400 text-zinc-950 border-amber-300"
                          : "bg-[#09090B] text-amber-200 border-amber-400/35"
                      }`}
                    >
                      ✨ Combo
                    </button>
                  )}
                  {bookingRoute.aceita_grupo_fechado && (
                    <button
                      type="button"
                      data-testid="barcos-mode-grupo_fechado"
                      disabled={slotOccupancy.has_partial_bookings || slotOccupancy.has_private_group}
                      onClick={() => setPriceMode("grupo_fechado")}
                      className={`py-2.5 px-2 rounded-xl text-xs font-sans font-extrabold border cursor-pointer disabled:opacity-40 ${
                        priceMode === "grupo_fechado"
                          ? "bg-sky-400 text-zinc-950 border-sky-300"
                          : "bg-[#09090B] text-sky-200 border-sky-400/35"
                      }`}
                    >
                      Grupo Fechado
                    </button>
                  )}
                </div>
              </div>

              {/* Detalhes por Modalidade */}
              {priceMode === "individual" && (
                <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-extrabold text-white m-0">Quantidade de Passageiros</p>
                    <p className="text-[11px] text-zinc-400 m-0">
                      {formatBarcoBrl(bookingRoute.preco_individual)} por pessoa
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      data-testid="barcos-indiv-minus"
                      onClick={() => setIndivQty((q) => Math.max(1, q - 1))}
                      className="w-8 h-8 rounded-lg bg-zinc-900 border border-zinc-700 text-white flex items-center justify-center cursor-pointer"
                    >
                      <Minus size={14} />
                    </button>
                    <span
                      data-testid="barcos-indiv-qty"
                      className="font-mono text-base font-extrabold text-white w-6 text-center"
                    >
                      {indivQty}
                    </span>
                    <button
                      type="button"
                      data-testid="barcos-indiv-plus"
                      onClick={() =>
                        setIndivQty((q) =>
                          Math.min(
                            bookingQuorum?.remainingSeats || bookingRoute.max_passageiros,
                            q + 1,
                          ),
                        )
                      }
                      className="w-8 h-8 rounded-lg bg-zinc-900 border border-zinc-700 text-white flex items-center justify-center cursor-pointer"
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                </div>
              )}

              {priceMode === "combo" && (
                <div className="space-y-2">
                  {activeBookingCombos.map((c) => {
                    const calc = calculateBarcoBookingPrice({
                      mode: "combo",
                      precoIndividual: bookingRoute.preco_individual,
                      combo: c,
                    });
                    const chosen = (selectedCombo?.id || "") === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        data-testid={`barcos-combo-option-${c.id}`}
                        onClick={() => setSelectedComboId(c.id)}
                        className={`w-full text-left rounded-xl p-3 border cursor-pointer transition ${
                          chosen
                            ? "bg-amber-400/15 border-amber-400"
                            : "bg-[#09090B] border-zinc-800"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-white">
                            <Sparkles size={12} className="inline mr-1 text-amber-300" />
                            {c.nome} ({c.qtd_passageiros} passageiros)
                          </span>
                          <strong className="font-mono text-sm text-amber-300">
                            {formatBarcoBrl(c.preco_bruto)}
                          </strong>
                        </div>
                        {calc.savingsAmount > 0 && (
                          <p className="text-[11px] font-mono font-bold text-[#00E676] m-0 mt-1">
                            Economize {formatBarcoBrl(calc.savingsAmount)} · {calc.savingsPercent}% OFF
                          </p>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {priceMode === "grupo_fechado" && (
                <div className="rounded-xl bg-sky-500/10 border border-sky-500/35 p-3.5 text-xs text-sky-100 space-y-1">
                  <p className="font-extrabold m-0">
                    Embarcação Privativa (até {bookingRoute.max_passageiros} passageiros)
                  </p>
                  <p className="text-[11px] text-sky-200/80 m-0">
                    Reserva exclusiva da embarcação para o seu grupo nesta saída.
                  </p>
                </div>
              )}

              <label className="block space-y-1">
                <span className="text-xs font-bold text-zinc-300">Observações (opcional)</span>
                <input
                  type="text"
                  value={bookingNotes}
                  onChange={(e) => setBookingNotes(e.target.value)}
                  placeholder="Ex.: Crianças a bordo, equipamento de mergulho..."
                  className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                />
              </label>

              {/* Política Transparente de Cancelamento & Pagamento Retido (Escrow) */}
              <div
                data-testid="barcos-booking-cancel-policy"
                className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 text-[11px] text-zinc-300 space-y-1.5"
              >
                <p className="font-extrabold text-white m-0 inline-flex items-center gap-1.5">
                  <ShieldCheck size={13} className="text-[#00E676]" />
                  Pagamento Retido (Escrow) &amp; Cancelamento
                </p>
                <p className="m-0 leading-relaxed text-[#00E676] font-semibold">
                  🔒 Pagamento retido · Liberação no embarque via PIN de 4 dígitos.
                </p>
                <p className="m-0 leading-relaxed text-zinc-400">
                  {formatBarcoCancellationPolicySummary(bookingBoat)}
                </p>
              </div>
            </div>

            {/* Rodapé CTA com Total */}
            <div className="shrink-0 px-5 py-4 border-t border-zinc-800 bg-[#09090B] flex items-center justify-between gap-3">
              <div>
                <span className="text-[10px] text-zinc-400 block">
                  Total ({bookingPriceSummary?.passengersCount || 1} pax)
                </span>
                <strong
                  data-testid="barcos-booking-total-price"
                  className="font-mono text-lg font-extrabold text-[#00E676]"
                >
                  {formatBarcoBrl(bookingPriceSummary?.totalBruto || 0)}
                </strong>
              </div>
              <button
                type="button"
                data-testid="barcos-booking-confirm-pay-btn"
                disabled={
                  creatingBooking ||
                  slotOccupancy.has_private_group ||
                  !bookingAdvanceWindow.allowed
                }
                onClick={() => void handleCreatePasseioBooking()}
                className="px-5 h-11 rounded-xl bg-[#00E676] text-[#09090B] font-sans text-xs font-extrabold border-0 cursor-pointer disabled:opacity-45"
              >
                {creatingBooking ? "Reservando..." : "Reservar e Pagar"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL PAGAMENTO: PIX (COM SIMULADOR HML) + CARTÃO (CHECKOUTUNIVERSAL)
         ===================================================================== */}
      {payingBooking && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="barcos-payment-modal"
          className="fixed inset-0 z-[2250] bg-black/85 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl bg-[#121215] border border-zinc-800 shadow-2xl">
            <div className="shrink-0 px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
              <div>
                <h3 className="font-sans text-base font-extrabold text-white m-0">
                  Pagamento da Reserva · {formatBarcoBrl(payingBooking.valor_bruto)}
                </h3>
                <p className="text-[11px] text-zinc-400 m-0">
                  {BARCO_TIPO_SERVICO_LABELS[payingBooking.tipo_servico]} · #{payingBooking.codigo_curto || payingBooking.id.slice(0, 6).toUpperCase()}
                </p>
              </div>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setPayingBooking(null)}
                className="w-8 h-8 rounded-xl bg-[#09090B] border border-zinc-800 text-zinc-300 flex items-center justify-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
              <div
                data-testid="barcos-payment-escrow-notice"
                className="rounded-xl bg-amber-400/10 border border-amber-400/35 px-3 py-2 text-[11px] text-amber-200 font-semibold leading-relaxed"
              >
                🔒 <strong>Pagamento retido com segurança:</strong> o valor só é liberado ao marinheiro após você informar seu <strong>PIN de 4 dígitos</strong> no embarque ou entrega.
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-testid="barcos-pay-tab-pix"
                  onClick={() => setPayTab("pix")}
                  className={`h-10 rounded-xl text-xs font-sans font-extrabold border cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                    payTab === "pix"
                      ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                      : "bg-[#09090B] text-zinc-300 border-zinc-800"
                  }`}
                >
                  <QrCode size={14} /> PIX (0% taxa)
                </button>
                <button
                  type="button"
                  data-testid="barcos-pay-tab-card"
                  onClick={() => setPayTab("card")}
                  className={`h-10 rounded-xl text-xs font-sans font-extrabold border cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                    payTab === "card"
                      ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                      : "bg-[#09090B] text-zinc-300 border-zinc-800"
                  }`}
                >
                  <CreditCard size={14} /> Cartão
                </button>
              </div>

              {payError && (
                <div className="rounded-xl bg-rose-500/10 border border-rose-500/40 p-3 text-xs text-rose-200 font-bold">
                  {payError}
                </div>
              )}

              {payTab === "pix" ? (
                <div className="space-y-3">
                  {!pixCode ? (
                    <button
                      type="button"
                      data-testid="barcos-generate-pix-btn"
                      disabled={pixLoading}
                      onClick={() => void handleGeneratePix()}
                      className="w-full h-11 rounded-xl bg-[#00E676] text-[#09090B] font-sans text-xs font-extrabold border-0 cursor-pointer inline-flex items-center justify-center gap-2"
                    >
                      {pixLoading ? <Loader2 size={15} className="animate-spin" /> : <QrCode size={15} />}
                      <span>Gerar QR Code PIX ({formatBarcoBrl(payingBooking.valor_bruto)})</span>
                    </button>
                  ) : (
                    <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-4 space-y-3 text-center">
                      {pixQrBase64 && (
                        <img
                          src={`data:image/png;base64,${pixQrBase64}`}
                          alt="QR Code PIX"
                          className="w-44 h-44 mx-auto rounded-xl bg-white p-2"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(pixCode);
                          toast.success("Código PIX Copia e Cola copiado!");
                        }}
                        className="w-full h-10 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-bold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Copy size={13} /> Copiar PIX Copia e Cola
                      </button>
                    </div>
                  )}

                  {/* Simulador PIX EXCLUSIVO HOMOLOGAÇÃO (bloqueado fail-closed em Produção) */}
                  {isHml && (
                    <button
                      type="button"
                      data-testid="barcos-simulate-hml-pix-btn"
                      disabled={pixSimulating}
                      onClick={() => void handleSimulateHmlPix()}
                      className="w-full h-11 rounded-xl bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/60 text-amber-200 font-sans text-xs font-extrabold cursor-pointer inline-flex items-center justify-center gap-2"
                    >
                      {pixSimulating ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
                      <span>🧪 Simular Pagamento PIX (Somente HML)</span>
                    </button>
                  )}
                </div>
              ) : (
                <CheckoutUniversal
                  amount={Number(payingBooking.valor_bruto)}
                  providerId={payingBooking.prestador_id}
                  providerName={payingBooking.boat?.nome_embarcacao || "Barcos UBT"}
                  serviceType="barcos"
                  serviceId={payingBooking.id}
                  metadata={{
                    origem_tipo: "barco_reserva",
                    tipo_servico: payingBooking.tipo_servico,
                  }}
                  onSuccess={() => {
                    toast.success("Pagamento com cartão aprovado! Reserva confirmada.");
                    setPayingBooking(null);
                    setActiveTab("minhas_reservas");
                    void loadCatalogAndBookings(true);
                  }}
                  onError={(msg) => setPayError(msg)}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          PRIMEIRA TELA DE DETALHES: CONFIRMAR TÁXI BOAT (ANTES DO PAGAMENTO)
         ===================================================================== */}
      {taxiDetailSelection && (() => {
        const { boat, routeTarifa, origem, destino, amount, tempoEstimadoMin } = taxiDetailSelection;
        const schedule = estimateTaxiBoatSchedule({
          quando: taxiQuando,
          horarioAgendado: taxiHorario,
          tempoEstimadoMin,
        });
        const boardingAddress = resolveBoardingPointAddress(origem, boat);
        const captain = captainMap[boat.prestador_id];
        const captainName = captain?.nome || "Comandante Credenciado UBT";
        const contactPhone = String(boat.contato_confirmacao || captain?.telefone || "").trim();
        const phoneDigits = contactPhone.replace(/\D+/g, "");
        const waHref = phoneDigits
          ? `https://wa.me/${phoneDigits.startsWith("55") ? phoneDigits : `55${phoneDigits}`}`
          : null;

        return (
          <div
            role="dialog"
            aria-modal="true"
            data-testid="barcos-taxi-detail-modal"
            className="fixed inset-0 z-[2240] bg-black/85 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <div className="w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl bg-[#121215] border border-zinc-800 shadow-2xl">
              <div className="shrink-0 px-5 py-4 border-b border-zinc-800 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="px-2 py-0.5 rounded-md bg-sky-500/15 border border-sky-500/35 text-sky-200 text-[10px] font-extrabold uppercase tracking-wider">
                    Detalhes do Táxi Boat
                  </span>
                  <h3 className="font-sans text-base font-extrabold text-white m-0 mt-1 truncate">
                    {origem} → {destino}
                  </h3>
                </div>
                <button
                  type="button"
                  aria-label="Fechar"
                  onClick={() => setTaxiDetailSelection(null)}
                  className="w-8 h-8 rounded-xl bg-[#09090B] border border-zinc-800 text-zinc-300 flex items-center justify-center cursor-pointer shrink-0"
                >
                  <X size={15} />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3 text-xs">
                {/* 1 & 2. Horários estimados de embarque e desembarque */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div
                    data-testid="barcos-taxi-detail-embarque"
                    className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-1"
                  >
                    <span className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold flex items-center gap-1">
                      <Clock size={11} className="text-[#00E676]" /> Embarque estimado
                    </span>
                    <p className="font-mono text-sm font-extrabold text-white m-0">
                      {schedule.boardingTimeLabel}
                    </p>
                  </div>
                  <div
                    data-testid="barcos-taxi-detail-desembarque"
                    className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-1"
                  >
                    <span className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold flex items-center gap-1">
                      <Clock size={11} className="text-sky-400" /> Desembarque estimado
                    </span>
                    <p className="font-mono text-sm font-extrabold text-sky-300 m-0">
                      {schedule.disembarkTimeLabel}
                    </p>
                  </div>
                </div>

                {/* 3. Endereço exato de saída */}
                <div
                  data-testid="barcos-taxi-detail-endereco"
                  className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-1"
                >
                  <span className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold flex items-center gap-1">
                    <MapPin size={11} className="text-[#00E676]" /> Endereço exato de saída
                  </span>
                  <p className="text-xs font-bold text-white m-0 leading-relaxed">
                    {boardingAddress}
                  </p>
                </div>

                {/* 4. Nome do barco + tipo + lotação */}
                <div
                  data-testid="barcos-taxi-detail-boat"
                  className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-1"
                >
                  <span className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold flex items-center gap-1">
                    <Ship size={11} className="text-sky-400" /> Embarcação
                  </span>
                  <p className="text-sm font-extrabold text-white m-0">
                    {getBoatTypeEmoji(boat.tipo_embarcacao)} {boat.nome_embarcacao}
                  </p>
                  <p className="text-[11px] text-zinc-400 m-0">
                    {getBoatTypeLabel(boat.tipo_embarcacao)} · Lotação até {boat.capacidade_max_passageiros} passageiros · {taxiPax} pax nesta travessia
                  </p>
                </div>

                {/* 5 & 6. Nome do marinheiro/empresa + Contato para confirmação */}
                <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-2.5">
                  <div data-testid="barcos-taxi-detail-captain">
                    <span className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold flex items-center gap-1">
                      <UserCheck size={11} className="text-[#00E676]" /> Marinheiro / Empresa
                    </span>
                    <p className="text-sm font-extrabold text-white m-0 mt-0.5">
                      {captainName}
                    </p>
                  </div>

                  <div
                    data-testid="barcos-taxi-detail-contact"
                    className="pt-2 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold block">
                        Contato para confirmação
                      </span>
                      <span className="font-mono text-xs font-bold text-zinc-100">
                        {contactPhone || "Disponível após confirmação no chat/reserva"}
                      </span>
                    </div>
                    {phoneDigits && (
                      <div className="flex items-center gap-1.5">
                        <a
                          href={`tel:${phoneDigits}`}
                          className="px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-100 text-[11px] font-bold inline-flex items-center gap-1 no-underline"
                        >
                          <Phone size={11} /> Ligar
                        </a>
                        {waHref && (
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2.5 py-1.5 rounded-lg bg-[#00E676]/15 border border-[#00E676]/40 text-[#00E676] text-[11px] font-bold inline-flex items-center gap-1 no-underline"
                          >
                            <MessageCircle size={11} /> WhatsApp
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Aviso Pagamento Retido (Escrow) */}
                <div className="rounded-xl bg-amber-400/10 border border-amber-400/35 px-3 py-2 text-[11px] text-amber-200 font-semibold">
                  🔒 Pagamento retido · Liberação somente no embarque ao informar o PIN de 4 dígitos.
                </div>
              </div>

              <div className="shrink-0 px-5 py-4 border-t border-zinc-800 bg-[#09090B] flex items-center justify-between gap-3">
                <div>
                  <span className="text-[10px] text-zinc-400 block">
                    Total ({taxiPax} pax)
                  </span>
                  <strong className="font-mono text-lg font-extrabold text-[#00E676]">
                    {formatBarcoBrl(amount)}
                  </strong>
                </div>
                <button
                  type="button"
                  data-testid="barcos-taxi-detail-confirm-btn"
                  disabled={creatingBooking}
                  onClick={() => {
                    const sel = taxiDetailSelection;
                    setTaxiDetailSelection(null);
                    void handleCreateTaxiBoat(sel.boat, sel.routeTarifa);
                  }}
                  className="px-5 h-11 rounded-xl bg-[#00E676] text-[#09090B] font-sans text-xs font-extrabold border-0 cursor-pointer disabled:opacity-50"
                >
                  {creatingBooking ? "Preparando..." : "Confirmar e Pagar"}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL CANCELAR RESERVA (CLIENTE — POLÍTICA TRANSPARENTE) */}
      {cancelBookingTarget && (() => {
        const calc = evaluateBarcoCancellationRefund(
          cancelBookingTarget.data_agendada,
          cancelBookingTarget.horario_agendado,
          cancelBookingTarget.boat,
          "cliente",
        );
        const isPaid = isBarcoPaymentConfirmed(cancelBookingTarget.payment_status);
        const estRefund = isPaid
          ? Number(cancelBookingTarget.valor_bruto || 0) * (calc.refundPercent / 100)
          : 0;
        return (
          <div
            role="dialog"
            aria-modal="true"
            data-testid="barcos-buyer-cancel-modal"
            className="fixed inset-0 z-[2260] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <div className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden rounded-3xl bg-[#121215] border border-zinc-800 shadow-2xl">
              <div className="shrink-0 px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
                <h3 className="font-sans text-base font-extrabold text-white m-0">
                  Cancelar Reserva
                </h3>
                <button
                  type="button"
                  aria-label="Fechar"
                  onClick={() => setCancelBookingTarget(null)}
                  className="w-8 h-8 rounded-xl bg-[#09090B] border border-zinc-800 text-zinc-300 flex items-center justify-center cursor-pointer"
                >
                  <X size={15} />
                </button>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3 text-xs">
                <p className="text-zinc-300 m-0">
                  Deseja cancelar <strong className="text-white">{cancelBookingTarget.route_titulo || `${cancelBookingTarget.origem_local} → ${cancelBookingTarget.destino_local}`}</strong> ({cancelBookingTarget.data_agendada}
                  {cancelBookingTarget.horario_agendado ? ` às ${cancelBookingTarget.horario_agendado}` : ""})?
                </p>
                {isPaid ? (
                  <div
                    data-testid="barcos-buyer-cancel-refund-box"
                    className={`rounded-xl p-3 border space-y-1 ${
                      calc.refundPercent === 100
                        ? "bg-[#00E676]/10 border-[#00E676]/35 text-[#00E676]"
                        : calc.refundPercent > 0
                          ? "bg-amber-400/10 border-amber-400/35 text-amber-200"
                          : "bg-rose-500/10 border-rose-500/35 text-rose-200"
                    }`}
                  >
                    <p className="font-extrabold m-0">
                      Reembolso aplicável: {calc.refundPercent}% ({formatBarcoBrl(estRefund)})
                    </p>
                    <p className="text-[11px] m-0 opacity-90">{calc.ruleLabel}</p>
                  </div>
                ) : (
                  <p className="text-zinc-400 m-0">
                    Como o pagamento ainda não foi concluído, o cancelamento não gera cobrança.
                  </p>
                )}
                <p className="text-[11px] text-zinc-400 m-0">
                  {formatBarcoCancellationPolicySummary(cancelBookingTarget.boat)}
                </p>
              </div>
              <div className="shrink-0 px-5 py-3.5 border-t border-zinc-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCancelBookingTarget(null)}
                  className="px-4 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-bold text-zinc-300 cursor-pointer"
                >
                  Voltar
                </button>
                <button
                  type="button"
                  data-testid="barcos-buyer-cancel-confirm-btn"
                  disabled={cancellingBooking}
                  onClick={() => void handleConfirmBuyerCancel()}
                  className="px-4 py-2 rounded-xl bg-rose-500 text-white font-sans text-xs font-extrabold border-0 cursor-pointer"
                >
                  {cancellingBooking ? "Cancelando..." : "Confirmar Cancelamento"}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL RECIBO COMPRADOR */}
      {receiptBooking && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[2250] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden rounded-3xl bg-[#121215] border border-zinc-800 shadow-2xl">
            <div className="shrink-0 px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
              <h3 className="font-sans text-base font-extrabold text-white m-0">Recibo</h3>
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
              {(() => {
                const order: ExtratoReceiptOrder = {
                  id: receiptBooking.id,
                  total: Number(receiptBooking.valor_bruto || 0),
                  subtotal: Number(receiptBooking.valor_bruto || 0),
                  taxa_entrega: 0,
                  payment_method: (receiptBooking as any).payment_method || "pix",
                  status: receiptBooking.status,
                  modalidade: BARCO_TIPO_SERVICO_LABELS[receiptBooking.tipo_servico],
                  created_at: receiptBooking.created_at,
                  customer_name: currentUser?.name || "Passageiro UBT",
                  nfse: receiptBooking.nfse || null,
                };
                const txt = buildOrderReceiptText(
                  order,
                  receiptBooking.boat?.nome_embarcacao || "Barcos UBT",
                );
                return (
                  <div className="space-y-3">
                    <pre className="p-3 rounded-xl bg-[#09090B] border border-zinc-800 text-[11px] font-mono text-zinc-200 whitespace-pre-wrap m-0">
                      {txt}
                    </pre>
                    <button
                      type="button"
                      onClick={() =>
                        downloadOrderReceiptTextFile(
                          order,
                          receiptBooking.boat?.nome_embarcacao || "Barcos UBT",
                        )
                      }
                      className="w-full h-10 rounded-xl bg-[#00E676] text-[#09090B] font-sans text-xs font-extrabold border-0 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Download size={13} /> Baixar Recibo (.txt)
                    </button>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
