import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AdvancedMarker } from "@vis.gl/react-google-maps";
import {
  Anchor,
  ArrowLeft,
  ArrowUpDown,
  Calendar,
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
  Package,
  QrCode,
  Radio,
  RefreshCw,
  Search,
  Ship,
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
  evaluateBarcoAdvanceWindow,
  evaluateBarcoCancellationRefund,
  evaluatePasseioQuorum,
  formatBarcoBrl,
  formatBarcoCancellationPolicySummary,
  getBoatTypeEmoji,
  getBoatTypeLabel,
  isBarcoPaymentConfirmed,
  isBarcoPaymentHeld,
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
import BarcoPasseioModal, {
  type CaptainContactSummary,
  type SlotOccupancySummary,
} from "@/components/barcos/BarcoPasseioModal";
import BarcoTaxiBoatModal, {
  type TaxiDetailSelectionData,
} from "@/components/barcos/BarcoTaxiBoatModal";
import BarcoEncomendaModal, {
  type EncomendaSelectionData,
} from "@/components/barcos/BarcoEncomendaModal";
import BarcoPostPaymentModal, {
  type PostPaymentBookingData,
} from "@/components/barcos/BarcoPostPaymentModal";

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

const ALL_SORT_OPTIONS: SortKey[] = [
  "price_asc",
  "price_desc",
  "name_asc",
  "name_desc",
  "online_first",
  "fastest",
];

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
  const [buyerPhone, setBuyerPhone] = useState<string>("");

  const [boats, setBoats] = useState<BarcoEmbarcacaoRow[]>([]);
  const [routes, setRoutes] = useState<BarcoRoteiroRow[]>([]);
  const [rotasTarifas, setRotasTarifas] = useState<BarcoRotaTarifaRow[]>([]);
  const [captainMap, setCaptainMap] = useState<Record<string, CaptainContactSummary>>({});
  const [myBookings, setMyBookings] = useState<BuyerReserva[]>([]);

  // Filtros e Ordenação Compartilhados (Passeios, Táxi Boat e Encomendas)
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("price_asc");
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [typeFilters, setTypeFilters] = useState<BarcoTipoKey[]>([]);
  const [pierFilters, setPierFilters] = useState<string[]>([]);
  const [onlyCombo, setOnlyCombo] = useState(false);
  const [onlyPrivate, setOnlyPrivate] = useState(false);

  // Filtros rápidos de Origem/Destino (Táxi Boat e Encomendas)
  const [taxiOrigem, setTaxiOrigem] = useState<string>("");
  const [taxiDestino, setTaxiDestino] = useState<string>("");
  const [encOrigemFilter, setEncOrigemFilter] = useState<string>("");
  const [encDestinoFilter, setEncDestinoFilter] = useState<string>("");

  // Modal Passeios (3 etapas + Checkout)
  const [bookingRoute, setBookingRoute] = useState<BarcoRoteiroRow | null>(null);
  const [passeioStep, setPasseioStep] = useState<1 | 2 | 3>(1);
  const [bookingDate, setBookingDate] = useState<string>(() => todayIsoBr());
  const [bookingTime, setBookingTime] = useState<string>("09:00");
  const [slotOccupancy, setSlotOccupancy] = useState<SlotOccupancySummary>({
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

  // Modal Táxi Boat (2 etapas + Checkout)
  const [taxiDetailSelection, setTaxiDetailSelection] = useState<TaxiDetailSelectionData | null>(null);
  const [taxiStep, setTaxiStep] = useState<1 | 2>(1);
  const [taxiQuando, setTaxiQuando] = useState<"agora" | "agendar">("agora");
  const [taxiData, setTaxiData] = useState<string>(() => todayIsoBr());
  const [taxiHorario, setTaxiHorario] = useState<string>("10:00");
  const [taxiPax, setTaxiPax] = useState<number>(2);
  const [taxiNotes, setTaxiNotes] = useState<string>("");

  // Modal Encomendas Marítimas (3 etapas + Checkout)
  const [encomendaSelection, setEncomendaSelection] = useState<EncomendaSelectionData | null>(null);
  const [encomendaStep, setEncomendaStep] = useState<1 | 2 | 3>(1);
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
  const [encSelfPickup, setEncSelfPickup] = useState(false);

  // Modal Cancelamento pelo Cliente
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

  // Modal Pós-Pagamento Unificado (PIN 4 dígitos + Escrow + Endereço + WhatsApp)
  const [postPaymentBooking, setPostPaymentBooking] = useState<PostPaymentBookingData | null>(null);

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

      // Enriquecer nome e contato reais dos marinheiros/empresas + telefone do usuário logado
      const userIdsToFetch = Array.from(
        new Set(
          [...loadedBoats.map((b) => b.prestador_id), resolvedUid].filter(Boolean) as string[],
        ),
      );
      const nextCaptainMap: Record<string, CaptainContactSummary> = {};
      if (userIdsToFetch.length > 0) {
        try {
          const [uRes, pRes] = await Promise.all([
            supabase
              .from("usuarios")
              .select("id, nome, nome_fantasia, razao_social, telefone")
              .in("id", userIdsToFetch),
            supabase
              .from("profiles")
              .select("id, name, phone")
              .in("id", userIdsToFetch),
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
              if (id === resolvedUid && displayPhone) {
                setBuyerPhone(displayPhone);
              }
            }
          }
          for (const [id, prof] of profById.entries()) {
            if (!nextCaptainMap[id]) {
              const ph = String(prof?.phone || "").trim() || null;
              nextCaptainMap[id] = {
                nome: String(prof?.name || "").trim() || "Comandante Credenciado UBT",
                telefone: ph,
              };
              if (id === resolvedUid && ph) {
                setBuyerPhone(ph);
              }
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

  // Realtime em barco_embarcacoes + barco_reservas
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

  // Píeres disponíveis (sempre incluindo Enseada, Toninhas e Barra Seca)
  const availablePiers = useMemo(() => {
    const set = new Set<string>();
    for (const p of UBATUBA_BOARDING_POINTS) set.add(p.nome);
    for (const r of routes) if (r.ponto_embarque) set.add(r.ponto_embarque);
    for (const rt of rotasTarifas) {
      if (rt.origem_local) set.add(rt.origem_local);
      if (rt.destino_local) set.add(rt.destino_local);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [routes, rotasTarifas]);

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
      return (a.duracao_minutos || 240) - (b.duracao_minutos || 240);
    });
  }, [routes, boatById, typeFilters, pierFilters, onlyCombo, onlyPrivate, search, sortBy]);

  // Rotas e embarcações de Táxi Boat
  const publishedTaxiRoutes = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = rotasTarifas
      .map((rt) => ({ rt, boat: boatById.get(rt.embarcacao_id) ?? null }))
      .filter(({ rt, boat }) => {
        if (!rt.ativo || !rt.aceita_taxi_boat || Number(rt.preco_taxi_boat || 0) <= 0 || !boat) {
          return false;
        }
        if (typeFilters.length > 0 && !typeFilters.includes(boat.tipo_embarcacao)) return false;
        if (
          pierFilters.length > 0 &&
          !pierFilters.includes(rt.origem_local) &&
          !pierFilters.includes(rt.destino_local)
        ) {
          return false;
        }
        if (taxiOrigem && rt.origem_local !== taxiOrigem) return false;
        if (taxiDestino && rt.destino_local !== taxiDestino) return false;
        if (q) {
          const hay = `${rt.origem_local} ${rt.destino_local} ${boat.nome_embarcacao} ${rt.observacoes || ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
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
  }, [rotasTarifas, boatById, typeFilters, pierFilters, taxiOrigem, taxiDestino, search, sortBy]);

  const taxiBoats = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = boats.filter((b) => {
      if (!b.aceita_taxi_boat) return false;
      if (typeFilters.length > 0 && !typeFilters.includes(b.tipo_embarcacao)) return false;
      if (
        pierFilters.length > 0 &&
        b.ponto_embarque_principal &&
        !pierFilters.includes(b.ponto_embarque_principal)
      ) {
        return false;
      }
      if (taxiOrigem && b.ponto_embarque_principal && b.ponto_embarque_principal !== taxiOrigem) {
        return false;
      }
      if (q) {
        const hay = `${b.nome_embarcacao} ${b.ponto_embarque_principal || ""} ${getBoatTypeLabel(b.tipo_embarcacao)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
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
  }, [boats, typeFilters, pierFilters, taxiOrigem, search, sortBy]);

  // Rotas e embarcações de Encomendas
  const publishedEncomendaRoutes = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = rotasTarifas
      .map((rt) => ({ rt, boat: boatById.get(rt.embarcacao_id) ?? null }))
      .filter(({ rt, boat }) => {
        if (!rt.ativo || !rt.aceita_encomenda || Number(rt.preco_encomenda || 0) <= 0 || !boat) {
          return false;
        }
        if (typeFilters.length > 0 && !typeFilters.includes(boat.tipo_embarcacao)) return false;
        if (
          pierFilters.length > 0 &&
          !pierFilters.includes(rt.origem_local) &&
          !pierFilters.includes(rt.destino_local)
        ) {
          return false;
        }
        if (encOrigemFilter && rt.origem_local !== encOrigemFilter) return false;
        if (encDestinoFilter && rt.destino_local !== encDestinoFilter) return false;
        if (q) {
          const hay = `${rt.origem_local} ${rt.destino_local} ${boat.nome_embarcacao}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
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
  }, [rotasTarifas, boatById, typeFilters, pierFilters, encOrigemFilter, encDestinoFilter, search, sortBy]);

  const encomendaBoats = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = boats.filter((b) => {
      if (!b.aceita_encomenda) return false;
      if (typeFilters.length > 0 && !typeFilters.includes(b.tipo_embarcacao)) return false;
      if (
        pierFilters.length > 0 &&
        b.ponto_embarque_principal &&
        !pierFilters.includes(b.ponto_embarque_principal)
      ) {
        return false;
      }
      if (encOrigemFilter && b.ponto_embarque_principal && b.ponto_embarque_principal !== encOrigemFilter) {
        return false;
      }
      if (q) {
        const hay = `${b.nome_embarcacao} ${b.ponto_embarque_principal || ""} ${getBoatTypeLabel(b.tipo_embarcacao)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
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
  }, [boats, typeFilters, pierFilters, encOrigemFilter, search, sortBy]);

  // Abertura dos 3 Modais em Etapas
  const openRouteBookingModal = (r: BarcoRoteiroRow) => {
    const boat = boatById.get(r.embarcacao_id);
    const times = Array.isArray(r.horarios_saida) && r.horarios_saida.length > 0 ? r.horarios_saida : ["09:00"];
    const today = todayIsoBr();
    const firstAllowedToday = times.find(
      (h) => evaluateBarcoAdvanceWindow(today, h, boat?.prazo_antecedencia_horas).allowed,
    );
    setBookingRoute(r);
    setPasseioStep(1);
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

  const openTaxiDetailModal = (boat: BarcoEmbarcacaoRow, routeTarifa?: BarcoRotaTarifaRow) => {
    const origem = routeTarifa?.origem_local || taxiOrigem || boat.ponto_embarque_principal || UBATUBA_BOARDING_POINTS[0].nome;
    const destino = routeTarifa?.destino_local || taxiDestino || UBATUBA_DESTINOS_NAUTICOS[1];
    const amount = Number(routeTarifa?.preco_taxi_boat || boat.tarifa_base_taxi_boat || 120);
    const tempoEstimadoMin = Math.max(5, Number(routeTarifa?.tempo_estimado_min) || 20);
    setTaxiStep(1);
    setTaxiNotes("");
    setTaxiPax((prev) => Math.min(Math.max(1, prev), Math.max(1, boat.capacidade_max_passageiros || 12)));
    setTaxiDetailSelection({
      boat,
      routeTarifa,
      origem,
      destino,
      amount,
      tempoEstimadoMin,
    });
  };

  const openEncomendaModal = (boat: BarcoEmbarcacaoRow, routeTarifa?: BarcoRotaTarifaRow) => {
    const origem = routeTarifa?.origem_local || encOrigemFilter || boat.ponto_embarque_principal || UBATUBA_BOARDING_POINTS[4].nome;
    const destino = routeTarifa?.destino_local || encDestinoFilter || "Ilha das Couves";
    const amount = Number(routeTarifa?.preco_encomenda || boat.tarifa_base_encomenda || 65);
    const tempoEstimadoMin = Math.max(5, Number(routeTarifa?.tempo_estimado_min) || 20);
    setEncomendaStep(1);
    setEncValidationError(null);
    setEncomendaSelection({
      boat,
      routeTarifa,
      origem,
      destino,
      amount,
      tempoEstimadoMin,
    });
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

  const openPostPaymentModal = (booking: BuyerReserva, deliveryPin?: string | null) => {
    const resolvedPin =
      String(deliveryPin || booking.delivery_pin || "").replace(/\D/g, "").slice(0, 4) || null;
    setPayingBooking(null);
    setPostPaymentBooking({
      ...booking,
      payment_status: "paid_held",
      repasse_liberado: false,
      delivery_pin: resolvedPin,
    });
    void loadCatalogAndBookings(true);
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

  // Criar reserva de Táxi Boat
  const handleCreateTaxiBoat = async () => {
    if (!taxiDetailSelection) return;
    if (!uid) {
      toast.error("Faça login para solicitar Táxi Boat.");
      return;
    }
    const { boat, routeTarifa, origem, destino, amount } = taxiDetailSelection;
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
          qtd_passageiros: Math.min(taxiPax, Math.max(1, boat.capacidade_max_passageiros || 12)),
          origem_local: origem,
          destino_local: destino,
          valor_bruto: amount,
          observacoes: taxiNotes.trim() || null,
          status: "pending_payment",
          payment_status: "pending",
        } as any)
        .select("*")
        .single();
      if (error) throw error;
      setTaxiDetailSelection(null);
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
        const ext =
          (compressed.name.split(".").pop() || "jpg")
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

  const handleTryAdvanceEncomendaStep2 = () => {
    const errors: string[] = [];
    if (encFotos.length === 0) errors.push("Anexe ao menos 1 foto do volume.");
    if (!Number.isFinite(Number(encCompCm)) || Number(encCompCm) <= 0) {
      errors.push("Informe o comprimento (cm).");
    }
    if (!Number.isFinite(Number(encLargCm)) || Number(encLargCm) <= 0) {
      errors.push("Informe a largura (cm).");
    }
    if (!Number.isFinite(Number(encAltCm)) || Number(encAltCm) <= 0) {
      errors.push("Informe a altura (cm).");
    }
    if (!Number.isFinite(Number(encPesoKg)) || Number(encPesoKg) <= 0) {
      errors.push("Informe o peso (kg).");
    }
    if (!encDescricao.trim()) {
      errors.push("Informe a descrição do conteúdo.");
    }
    if (errors.length > 0) {
      setEncValidationError(errors[0]);
      toast.error(errors[0]);
      return;
    }
    setEncValidationError(null);
    setEncomendaStep(3);
  };

  const handleToggleSelfPickup = (checked: boolean) => {
    setEncSelfPickup(checked);
    setEncValidationError(null);
    if (checked) {
      const userName = String(currentUser?.name || captainMap[uid]?.nome || "").trim();
      const userTel = String(
        buyerPhone || captainMap[uid]?.telefone || (currentUser as any)?.phone || "",
      ).trim();
      if (userName) setEncDestNome(userName);
      if (userTel) setEncDestTel(userTel);
    }
  };

  // Criar Encomenda Marítima
  const handleCreateEncomenda = async () => {
    if (!encomendaSelection) return;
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

    const { boat, routeTarifa, origem, destino, amount } = encomendaSelection;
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
      setEncomendaSelection(null);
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
        openPostPaymentModal(payingBooking, data.delivery_pin || payingBooking.delivery_pin);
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
      toast.success(`Pagamento PIX (HML) aprovado! PIN: ${data.delivery_pin || "gerado"}`);
      openPostPaymentModal(payingBooking, data.delivery_pin);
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

  // Barra compartilhada de Busca + Ordenação + Chips de Embarcação e Píer (Passeios, Táxi Boat e Encomendas)
  const renderSharedDiscoveryFilters = (placeholder: string, includePasseioChips: boolean) => (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
          <input
            data-testid="barcos-comprar-search-input"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={placeholder}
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
          {ALL_SORT_OPTIONS.map((opt) => {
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

      {/* Chips ON/OFF: Tipo de Embarcação (+ Combo/Privativo em Passeios) */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        {includePasseioChips && (
          <>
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
          </>
        )}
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

      {/* Chips Píer de Origem / Destino (incluindo Enseada, Toninhas e Barra Seca) */}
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
    </div>
  );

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
                onClick={() => {
                  setSortMenuOpen(false);
                  setActiveTab(key);
                }}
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
                ABA 1: PASSEIOS (VITRINE LIMPA → MODAL 3 ETAPAS)
               ============================================================ */}
            {activeTab === "passeios" && (
              <div className="space-y-3.5" data-testid="barcos-comprar-passeios-panel">
                {renderSharedDiscoveryFilters("Buscar ilha, praia, roteiro ou barco...", true)}

                {visibleRoutes.length === 0 ? (
                  <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-8 text-center text-xs text-zinc-500">
                    Nenhum roteiro encontrado para os filtros aplicados.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {visibleRoutes.map((r) => {
                      const boat = boatById.get(r.embarcacao_id);
                      const activeCombos = (r.combos || []).filter((c) => c.ativo !== false);
                      const fromPrice =
                        r.aceita_individual && r.preco_individual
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
                            Ver Detalhes &amp; Reservar
                          </button>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ============================================================
                ABA 2: TÁXI BOAT (VITRINE LIMPA → MODAL 2 ETAPAS)
               ============================================================ */}
            {activeTab === "taxi_boat" && (
              <div className="space-y-4" data-testid="barcos-comprar-taxi-panel">
                {renderSharedDiscoveryFilters("Buscar píer, ilha, praia ou embarcação...", false)}

                {/* Filtro compacto Origem / Destino */}
                <div className="grid grid-cols-2 gap-2">
                  <select
                    aria-label="Filtrar origem Táxi Boat"
                    value={taxiOrigem}
                    onChange={(e) => setTaxiOrigem(e.target.value)}
                    className="h-10 px-3 rounded-xl bg-[#121215] border border-zinc-800 text-xs text-white outline-none"
                  >
                    <option value="">Qualquer origem</option>
                    {UBATUBA_BOARDING_POINTS.map((p) => (
                      <option key={`tx-orig-${p.id}`} value={p.nome}>
                        Origem: {p.nome}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Filtrar destino Táxi Boat"
                    value={taxiDestino}
                    onChange={(e) => setTaxiDestino(e.target.value)}
                    className="h-10 px-3 rounded-xl bg-[#121215] border border-zinc-800 text-xs text-white outline-none"
                  >
                    <option value="">Qualquer destino</option>
                    {UBATUBA_DESTINOS_NAUTICOS.map((d) => (
                      <option key={`tx-dest-${d}`} value={d}>
                        Destino: {d}
                      </option>
                    ))}
                  </select>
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
                      Nenhuma embarcação disponível para Táxi Boat com esses filtros.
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
                ABA 3: ENCOMENDAS MARÍTIMAS (VITRINE LIMPA SEM FORM INLINE → MODAL 3 ETAPAS)
               ============================================================ */}
            {activeTab === "encomenda" && (
              <div className="space-y-4" data-testid="barcos-comprar-encomenda-panel">
                {renderSharedDiscoveryFilters("Buscar rota, píer ou embarcação para envio...", false)}

                {/* Filtros compactos de Origem / Destino (incluindo Enseada, Toninhas e Barra Seca) */}
                <div className="grid grid-cols-2 gap-2">
                  <select
                    aria-label="Filtrar origem Encomendas"
                    data-testid="barcos-encomenda-filter-origem"
                    value={encOrigemFilter}
                    onChange={(e) => setEncOrigemFilter(e.target.value)}
                    className="h-10 px-3 rounded-xl bg-[#121215] border border-zinc-800 text-xs text-white outline-none"
                  >
                    <option value="">Qualquer origem</option>
                    {UBATUBA_BOARDING_POINTS.map((p) => (
                      <option key={`enc-orig-${p.id}`} value={p.nome}>
                        Origem: {p.nome}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Filtrar destino Encomendas"
                    data-testid="barcos-encomenda-filter-destino"
                    value={encDestinoFilter}
                    onChange={(e) => setEncDestinoFilter(e.target.value)}
                    className="h-10 px-3 rounded-xl bg-[#121215] border border-zinc-800 text-xs text-white outline-none"
                  >
                    <option value="">Qualquer destino</option>
                    {UBATUBA_DESTINOS_NAUTICOS.map((d) => (
                      <option key={`enc-dest-${d}`} value={d}>
                        Destino: {d}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Rotas Publicadas para Encomendas */}
                {publishedEncomendaRoutes.length > 0 && (
                  <div className="space-y-2.5" data-testid="barcos-encomenda-published-routes">
                    <h3 className="font-sans text-xs font-extrabold text-amber-300 uppercase tracking-wider m-0">
                      Rotas com Tarifa Fechada para Encomendas
                    </h3>
                    {publishedEncomendaRoutes.map(({ rt, boat }) => {
                      if (!boat) return null;
                      return (
                        <div
                          key={rt.id}
                          data-testid={`barcos-encomenda-route-card-${rt.id}`}
                          className="rounded-2xl bg-[#121215] border border-amber-400/35 p-4 space-y-3"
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
                                ~{rt.tempo_estimado_min || 20} min · Pagamento retido até PIN na entrega
                              </p>
                            </div>
                            <div className="text-right shrink-0">
                              <span className="text-[10px] text-zinc-400 block">Preço fechado</span>
                              <strong className="font-mono text-base font-extrabold text-amber-300">
                                {formatBarcoBrl(rt.preco_encomenda)}
                              </strong>
                            </div>
                          </div>

                          <button
                            type="button"
                            data-testid={`barcos-send-encomenda-route-btn-${rt.id}`}
                            disabled={creatingBooking}
                            onClick={() => openEncomendaModal(boat, rt)}
                            className="w-full h-10 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-sans text-xs font-extrabold border-0 cursor-pointer"
                          >
                            Enviar Encomenda ({formatBarcoBrl(rt.preco_encomenda)})
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Embarcações habilitadas para Encomendas */}
                <div className="space-y-3">
                  {encomendaBoats.length === 0 ? (
                    <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 text-center text-xs text-zinc-400">
                      Nenhuma embarcação habilitada para Encomendas Marítimas com esses filtros.
                    </div>
                  ) : (
                    encomendaBoats.map((boat) => (
                      <div
                        key={boat.id}
                        data-testid={`barcos-encomenda-boat-card-${boat.id}`}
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
                              Base: {boat.ponto_embarque_principal || "Ubatuba"} · Pagamento retido até PIN na entrega
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <span className="text-[10px] text-zinc-400 block">A partir de</span>
                            <strong className="font-mono text-base font-extrabold text-amber-300">
                              {formatBarcoBrl(boat.tarifa_base_encomenda || 65)}
                            </strong>
                          </div>
                        </div>

                        <button
                          type="button"
                          data-testid={`barcos-send-encomenda-btn-${boat.id}`}
                          disabled={creatingBooking}
                          onClick={() => openEncomendaModal(boat)}
                          className="w-full h-10 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-sans text-xs font-extrabold border-0 cursor-pointer"
                        >
                          Enviar Encomenda
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* ============================================================
                MINHAS RESERVAS (INTACTA: PIN + ESCROW + RECIBO + MAPA + CANCELAMENTO)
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
          1. MODAL PASSEIOS (3 ETAPAS + CHECKOUT)
         ===================================================================== */}
      {bookingRoute && (
        <BarcoPasseioModal
          route={bookingRoute}
          boat={bookingBoat}
          captain={captainMap[bookingRoute.prestador_id]}
          step={passeioStep}
          onStepChange={setPasseioStep}
          onClose={() => setBookingRoute(null)}
          minDateIso={todayIsoBr()}
          bookingDate={bookingDate}
          onDateChange={setBookingDate}
          bookingTime={bookingTime}
          onTimeChange={setBookingTime}
          slotOccupancy={slotOccupancy}
          loadingOccupancy={loadingOccupancy}
          quorum={bookingQuorum}
          advanceWindow={bookingAdvanceWindow}
          priceMode={priceMode}
          onPriceModeChange={setPriceMode}
          indivQty={indivQty}
          onIndivQtyChange={setIndivQty}
          activeCombos={activeBookingCombos}
          selectedCombo={selectedCombo}
          onSelectComboId={setSelectedComboId}
          bookingNotes={bookingNotes}
          onBookingNotesChange={setBookingNotes}
          priceSummary={bookingPriceSummary}
          creatingBooking={creatingBooking}
          onConfirmAndPay={() => void handleCreatePasseioBooking()}
        />
      )}

      {/* =====================================================================
          2. MODAL TÁXI BOAT (2 ETAPAS + CHECKOUT)
         ===================================================================== */}
      {taxiDetailSelection && (
        <BarcoTaxiBoatModal
          selection={taxiDetailSelection}
          captain={captainMap[taxiDetailSelection.boat.prestador_id]}
          step={taxiStep}
          onStepChange={setTaxiStep}
          onClose={() => setTaxiDetailSelection(null)}
          minDateIso={todayIsoBr()}
          quando={taxiQuando}
          onQuandoChange={setTaxiQuando}
          dataAgendada={taxiData}
          onDataChange={setTaxiData}
          horarioAgendado={taxiHorario}
          onHorarioChange={setTaxiHorario}
          pax={taxiPax}
          onPaxChange={setTaxiPax}
          notes={taxiNotes}
          onNotesChange={setTaxiNotes}
          creatingBooking={creatingBooking}
          onConfirmAndPay={() => void handleCreateTaxiBoat()}
        />
      )}

      {/* =====================================================================
          3. MODAL ENCOMENDAS MARÍTIMAS (3 ETAPAS + CHECKOUT)
         ===================================================================== */}
      {encomendaSelection && (
        <BarcoEncomendaModal
          selection={encomendaSelection}
          captain={captainMap[encomendaSelection.boat.prestador_id]}
          step={encomendaStep}
          onStepChange={setEncomendaStep}
          onClose={() => setEncomendaSelection(null)}
          descricao={encDescricao}
          onDescricaoChange={setEncDescricao}
          pesoKg={encPesoKg}
          onPesoKgChange={setEncPesoKg}
          compCm={encCompCm}
          onCompCmChange={setEncCompCm}
          largCm={encLargCm}
          onLargCmChange={setEncLargCm}
          altCm={encAltCm}
          onAltCmChange={setEncAltCm}
          fotos={encFotos}
          uploadingPhoto={uploadingEncPhoto}
          onUploadPhotos={(files) => void handleUploadEncomendaPhotos(files)}
          onRemovePhoto={(idx) => setEncFotos((prev) => prev.filter((_, i) => i !== idx))}
          destNome={encDestNome}
          onDestNomeChange={setEncDestNome}
          destTel={encDestTel}
          onDestTelChange={setEncDestTel}
          selfPickup={encSelfPickup}
          onToggleSelfPickup={handleToggleSelfPickup}
          validationError={encValidationError}
          onClearValidationError={() => setEncValidationError(null)}
          creatingBooking={creatingBooking}
          onTryAdvanceStep2={handleTryAdvanceEncomendaStep2}
          onSubmitEncomenda={() => void handleCreateEncomenda()}
        />
      )}

      {/* =====================================================================
          4. MODAL PAGAMENTO: PIX (COM SIMULADOR HML) + CARTÃO (CHECKOUTUNIVERSAL)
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
                  {BARCO_TIPO_SERVICO_LABELS[payingBooking.tipo_servico]} · #
                  {payingBooking.codigo_curto || payingBooking.id.slice(0, 6).toUpperCase()}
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

            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
              <div
                data-testid="barcos-payment-escrow-notice"
                className="rounded-xl bg-amber-400/10 border border-amber-400/35 px-3 py-2 text-[11px] text-amber-200 font-semibold leading-relaxed"
              >
                🔒 <strong>Pagamento retido com segurança:</strong> o valor só é liberado ao
                marinheiro após você informar seu <strong>PIN de 4 dígitos</strong> no embarque ou
                entrega.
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
                  onSuccess={async (result) => {
                    toast.success("Pagamento com cartão aprovado! Reserva confirmada.");
                    let pin = String((result as any)?.delivery_pin || payingBooking.delivery_pin || "").trim();
                    if (!pin) {
                      try {
                        const { data: refreshed } = await supabase
                          .from("barco_reservas")
                          .select("delivery_pin")
                          .eq("id", payingBooking.id)
                          .maybeSingle();
                        if (refreshed?.delivery_pin) pin = String(refreshed.delivery_pin);
                      } catch {
                        // non-blocking
                      }
                    }
                    openPostPaymentModal(payingBooking, pin || null);
                  }}
                  onError={(msg) => setPayError(msg)}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          5. MODAL PÓS-PAGAMENTO UNIFICADO (PIN + ESCROW + ENDEREÇO + WHATSAPP)
         ===================================================================== */}
      {postPaymentBooking && (
        <BarcoPostPaymentModal
          booking={postPaymentBooking}
          captain={captainMap[postPaymentBooking.prestador_id]}
          onClose={() => setPostPaymentBooking(null)}
          onGoToMyBookings={() => {
            setPostPaymentBooking(null);
            setActiveTab("minhas_reservas");
            void loadCatalogAndBookings(true);
          }}
        />
      )}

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
                  Deseja cancelar{" "}
                  <strong className="text-white">
                    {cancelBookingTarget.route_titulo ||
                      `${cancelBookingTarget.origem_local} → ${cancelBookingTarget.destino_local}`}
                  </strong>{" "}
                  ({cancelBookingTarget.data_agendada}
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
              <div className="shrink-0 px-5 py-3.5 border-t border-zinc-800 flex items-center justify-end gap-2 pb-[calc(0.875rem+env(safe-area-inset-bottom))]">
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
            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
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
