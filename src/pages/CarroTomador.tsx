import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Car,
  Clock,
  Crosshair,
  MapPin,
  Navigation,
  Package,
  ShieldAlert,
  Star,
  CheckCircle2,
  CreditCard,
  X,
  User,
  MessageSquare,
  Smartphone,
  Copy,
  Check,
  ShieldCheck,
} from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { isFemaleGenero } from "@/lib/genderRules";
import CarroMap from "@/components/carros/CarroMap";
import {
  CarVehicleDetailsCard,
  mergeCarVehicleDetails,
  type CarDriverProfile,
} from "@/components/carros/CarVehicleDetailsCard";
import SplitBreakdown from "@/components/mototaxi/SplitBreakdown";
import QuickStatusMessages, { type QuickMessageItem } from "@/components/mototaxi/QuickStatusMessages";
import { useCarroQuickMessages, type CarroChatStatus } from "@/hooks/useCarroQuickMessages";
import { FullscreenConfetti } from "@/components/ui/FullscreenConfetti";
import { calculateCheckoutBreakdown, formatFeePercentBR } from "@/lib/checkoutPricing";
import { useCheckoutFeeConfig } from "@/hooks/useCheckoutFeeConfig";
import { CheckoutPriceTransparencyCard } from "@/components/Payment/CheckoutPriceTransparencyCard";
import {
  calcCarroPrice,
  calculateCarroQuote,
  DEFAULT_CARRO_PRICING_CONFIG,
  formatBRL,
  type CarroPricingConfig,
} from "@/utils/ride";
import { fetchCarroPricingConfig } from "@/services/CarroPricingService";
import type { LatLngAddr, RideStatus, RideType } from "@/contexts/RideContext";
import {
  searchAddressesWithSessionToken,
  getPlaceDetails,
  createAutocompleteSessionToken,
  reverseGeocode,
  geocodeAddress,
  getRouteInfo,
  type AutocompleteSuggestion,
} from "@/lib/geoService";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { supabase } from "@/lib/supabase";
import { toast } from "sonner";
import { GpsAddressNumberModal } from "@/components/shared/GpsAddressNumberModal";
import { validateGeofence } from "@/services/GeofenceService";
import { trackEvent } from "@/services/AnalyticsService";
import { logSystem } from "@/services/LoggingService";
import CheckoutUniversal from "@/components/Payment/CheckoutUniversal";
import type { PaymentResult } from "@/components/Payment/types";
import { RidePaymentSummary } from "@/components/mototaxi/RidePaymentSummary";
import { useRealtimeChannel } from "@/hooks/useRealtimeChannel";
import {
  EscrowCheckoutNotice,
  TomadorEscrowPinCard,
  TomadorEscrowReleasedBadge,
} from "@/components/escrow/EscrowPinCards";
import { isEscrowPaymentHeld, isEscrowPaymentReleased } from "@/lib/escrowPin";
import { isHomologacaoEnv } from "@/lib/hmlOnlyGate";

const UBATUBA_FALLBACK = { lat: -23.4336, lng: -45.0838 };
const DEFAULT_VEHICLE_SUBTYPE = "padrao";

interface CarroRideLocalState {
  status: RideStatus;
  rideId: string | null;
  type: RideType | null;
  origin: LatLngAddr | null;
  destination: LatLngAddr | null;
  estimatedPrice: number;
  finalPrice: number;
  distanceKm: number;
  durationMin: number;
  prestadorInfo: CarDriverProfile | null;
  prestadorLocation: { lat: number; lng: number } | null;
  acceptedAt: number | null;
  paymentMethod: "pix" | "card" | null;
  somenteMulheres?: boolean;
}

const INITIAL_CARRO_STATE: CarroRideLocalState = {
  status: "idle",
  rideId: null,
  type: "carona",
  origin: null,
  destination: null,
  estimatedPrice: 0,
  finalPrice: 0,
  distanceKm: 0,
  durationMin: 0,
  prestadorInfo: null,
  prestadorLocation: null,
  acceptedAt: null,
  paymentMethod: null,
  somenteMulheres: false,
};

const Sheet = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => (
  <div
    className={`absolute left-0 right-0 bottom-0 z-[1000] ${className}`}
    style={{
      background: "#18181B",
      borderTop: "1px solid #27272A",
      borderRadius: "24px 24px 0 0",
      padding: "12px 20px 96px",
      boxShadow: "0 -10px 40px rgba(0,0,0,0.5)",
    }}
  >
    <div
      className="mx-auto mb-3 rounded-full"
      style={{ width: 40, height: 4, background: "rgba(255,255,255,0.15)" }}
    />
    {children}
  </div>
);

const appendTypedNumberIfMissing = (typed: string, finalAddress: string): string => {
  const userNumberMatch =
    typed.match(/(?:,\s*|n[º°]?\s*|\s+)(\d+[a-zA-Z]?)(?:\b|$)/i) || typed.match(/(\d+)/);
  const userTypedNumber = userNumberMatch ? userNumberMatch[1] : null;
  if (!userTypedNumber || finalAddress.match(new RegExp(`\\b${userTypedNumber}\\b`))) {
    return finalAddress;
  }
  const parts = finalAddress.split(",");
  if (parts.length > 1) {
    parts[0] = `${parts[0].trim()}, ${userTypedNumber}`;
    return parts.join(", ");
  }
  return `${finalAddress}, ${userTypedNumber}`;
};

/* -------------------- IDLE Sheet -------------------- */
const IdleSheet = ({
  type,
  setType,
  origin,
  setOrigin,
  recenter,
  destination,
  setDestination,
  distanceKm,
  durationMin,
  pricingConfig,
  isFemaleUser,
  womenOnly,
  setWomenOnly,
  confirming,
  onConfirm,
}: {
  type: RideType | null;
  setType: (t: RideType) => void;
  origin: { lat: number; lng: number; address: string } | null;
  setOrigin: (o: { lat: number; lng: number; address: string }) => void;
  recenter: () => void;
  destination: { lat: number; lng: number; address: string } | null;
  setDestination: (d: { lat: number; lng: number; address: string } | null) => void;
  distanceKm: number;
  durationMin: number;
  pricingConfig: CarroPricingConfig;
  isFemaleUser: boolean;
  womenOnly: boolean;
  setWomenOnly: (v: boolean) => void;
  confirming: boolean;
  onConfirm: (overrideDest?: { lat: number; lng: number; address: string }) => void | Promise<void>;
}) => {
  const quote = useMemo(
    () =>
      origin && destination && distanceKm > 0
        ? calculateCarroQuote(distanceKm, pricingConfig, DEFAULT_VEHICLE_SUBTYPE)
        : null,
    [origin, destination, distanceKm, pricingConfig],
  );
  const price = quote ? quote.precoFinal : 0;

  const [originQuery, setOriginQuery] = useState(origin?.address || "");
  const [originResults, setOriginResults] = useState<AutocompleteSuggestion[]>([]);
  const [searchingOrigin, setSearchingOrigin] = useState(false);
  const [originFocused, setOriginFocused] = useState(false);
  const originSessionTokenRef = useRef<any>(null);

  const [destQuery, setDestQuery] = useState(destination?.address || "");
  const [destResults, setDestResults] = useState<AutocompleteSuggestion[]>([]);
  const [searchingDest, setSearchingDest] = useState(false);
  const [destFocused, setDestFocused] = useState(false);
  const [resolvingManualDest, setResolvingManualDest] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const destSessionTokenRef = useRef<any>(null);

  useEffect(() => {
    if (origin?.address && !originFocused) {
      setOriginQuery(origin.address);
    }
  }, [origin?.address, originFocused]);

  useEffect(() => {
    if (destination?.address && !destFocused) {
      setDestQuery(destination.address);
    }
  }, [destination?.address, destFocused]);

  const initOriginSessionToken = () => {
    originSessionTokenRef.current = createAutocompleteSessionToken();
  };

  const initDestSessionToken = () => {
    destSessionTokenRef.current = createAutocompleteSessionToken();
  };

  useEffect(() => {
    initOriginSessionToken();
    initDestSessionToken();
  }, []);

  useEffect(() => {
    if (!originFocused) {
      setOriginResults([]);
      return;
    }
    const trimmed = originQuery.trim();
    if (origin && trimmed === origin.address.trim()) {
      setOriginResults([]);
      return;
    }
    if (trimmed.length < 3) {
      setOriginResults([]);
      setSearchingOrigin(false);
      return;
    }
    if (!originSessionTokenRef.current) initOriginSessionToken();
    let cancelled = false;
    const timer = setTimeout(() => {
      setSearchingOrigin(true);
      searchAddressesWithSessionToken(trimmed, originSessionTokenRef.current)
        .then((res) => {
          if (!cancelled) setOriginResults(res);
        })
        .finally(() => {
          if (!cancelled) setSearchingOrigin(false);
        });
    }, 320);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [originQuery, origin, originFocused]);

  useEffect(() => {
    const trimmed = destQuery.trim();
    if (destination && trimmed === destination.address.trim()) {
      setDestResults([]);
      return;
    }
    if (trimmed.length < 3) {
      setDestResults([]);
      setSearchingDest(false);
      return;
    }
    if (!destSessionTokenRef.current) initDestSessionToken();
    let cancelled = false;
    const timer = setTimeout(() => {
      setSearchingDest(true);
      searchAddressesWithSessionToken(trimmed, destSessionTokenRef.current)
        .then((res) => {
          if (!cancelled) setDestResults(res);
        })
        .finally(() => {
          if (!cancelled) setSearchingDest(false);
        });
    }, 320);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [destQuery, destination]);

  const handleSelectOrigin = async (r: AutocompleteSuggestion) => {
    setLocalError(null);
    setSearchingOrigin(true);
    let lat = r.lat;
    let lng = r.lng;
    let resolvedLabel = r.label;

    if (lat == null || lng == null) {
      const details = await getPlaceDetails(r.placeId, originSessionTokenRef.current);
      initOriginSessionToken();
      if (details) {
        lat = details.lat;
        lng = details.lng;
        resolvedLabel = details.formattedAddress || r.label;
      }
    }

    const finalAddress = appendTypedNumberIfMissing(originQuery, resolvedLabel);
    setOrigin({
      lat: lat ?? UBATUBA_FALLBACK.lat,
      lng: lng ?? UBATUBA_FALLBACK.lng,
      address: finalAddress,
    });
    setOriginQuery(finalAddress);
    setOriginResults([]);
    setOriginFocused(false);
    setSearchingOrigin(false);
  };

  const handleSelectDest = async (r: AutocompleteSuggestion) => {
    setLocalError(null);
    setSearchingDest(true);
    let lat = r.lat;
    let lng = r.lng;
    let resolvedLabel = r.label;

    if (lat == null || lng == null) {
      const details = await getPlaceDetails(r.placeId, destSessionTokenRef.current);
      initDestSessionToken();
      if (details) {
        lat = details.lat;
        lng = details.lng;
        resolvedLabel = details.formattedAddress || r.label;
      }
    }

    const finalAddress = appendTypedNumberIfMissing(destQuery, resolvedLabel);
    setDestination({
      lat: lat ?? UBATUBA_FALLBACK.lat,
      lng: lng ?? UBATUBA_FALLBACK.lng,
      address: finalAddress,
    });
    setDestQuery(finalAddress);
    setDestResults([]);
    setDestFocused(false);
    setSearchingDest(false);
  };

  const canConfirm = !!type && !!origin && (!!destination || destQuery.trim().length >= 3);

  const handleConfirmClick = async () => {
    setLocalError(null);
    if (!type) {
      setLocalError("Selecione Carona ou Entrega.");
      return;
    }
    if (!origin) {
      setLocalError("Aguarde a localização de origem ou digite o endereço em 'De onde?'.");
      return;
    }

    if (destination && destQuery.trim() === destination.address.trim()) {
      await onConfirm();
      return;
    }

    const typedDest = destQuery.trim();
    if (typedDest.length < 3) {
      setLocalError("Digite o endereço de destino em 'Para onde?'.");
      return;
    }

    setResolvingManualDest(true);
    try {
      const geo = await geocodeAddress(typedDest);
      if (!geo) {
        const msg = "Não encontramos esse endereço em Ubatuba. Selecione uma sugestão da lista ou adicione o bairro.";
        setLocalError(msg);
        toast.error(msg);
        return;
      }
      const finalAddress = appendTypedNumberIfMissing(typedDest, geo.label || typedDest);
      const resolvedDest = { lat: geo.lat, lng: geo.lng, address: finalAddress };
      setDestination(resolvedDest);
      setDestQuery(finalAddress);
      setDestResults([]);
      await onConfirm(resolvedDest);
    } finally {
      setResolvingManualDest(false);
    }
  };

  return (
    <Sheet className="overflow-visible">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <Car size={16} className="text-[#00E676]" />
          <span className="font-display text-[14px] font-bold text-white">UBT Carros</span>
        </div>
        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-[#00E676]/15 text-[#00E676] border border-[#00E676]/30">
          Padrão
        </span>
      </div>

      {/* Type selector */}
      <div className="flex gap-2.5">
        {([
          { key: "carona", label: "Carona", Icon: User },
          { key: "entrega", label: "Entrega", Icon: Package },
        ] as const).map(({ key, label, Icon }) => {
          const selected = type === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setType(key)}
              className="flex-1 flex items-center justify-center gap-2 rounded-xl transition-colors"
              style={{
                padding: "14px",
                background: selected ? "#0DB87E" : "rgba(255,255,255,0.05)",
                border: `1px solid ${selected ? "#0DB87E" : "rgba(255,255,255,0.10)"}`,
                color: selected ? "#fff" : "rgba(255,255,255,0.55)",
              }}
            >
              <Icon size={18} />
              <span className="font-sans text-[14px] font-semibold">{label}</span>
            </button>
          );
        })}
      </div>

      {/* Origem */}
      <div className="mt-4 relative z-40">
        <label className="font-sans text-[12px]" style={{ color: "rgba(255,255,255,0.45)" }}>
          De onde?
        </label>
        <div
          className="mt-1 flex items-center gap-2 rounded-xl"
          style={{
            background: "rgba(255,255,255,0.06)",
            border: "1px solid rgba(255,255,255,0.10)",
            height: 48,
            padding: "0 12px",
          }}
        >
          <Navigation size={16} style={{ color: "#0DB87E" }} />
          <input
            value={originQuery}
            onFocus={() => setOriginFocused(true)}
            onBlur={() => setTimeout(() => setOriginFocused(false), 180)}
            onChange={(e) => {
              const v = e.target.value;
              setOriginQuery(v);
              if (origin) setOrigin({ ...origin, address: v });
            }}
            placeholder="Sua localização ou rua em Ubatuba..."
            className="flex-1 bg-transparent outline-none font-sans text-[15px] text-white placeholder:text-white/30"
          />
          <button type="button" onClick={recenter} aria-label="Recentralizar">
            <Crosshair size={18} style={{ color: "rgba(255,255,255,0.55)" }} />
          </button>
        </div>

        {originResults.length > 0 && (
          <div
            className="mt-1.5 rounded-xl bg-[#121215] border border-zinc-800 shadow-2xl z-50 relative"
            style={{ maxHeight: 190, overflowY: "auto" }}
          >
            {originResults.map((r, i) => (
              <button
                key={r.placeId || `${r.label}-${i}`}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleSelectOrigin(r)}
                className="w-full text-left px-3.5 py-2.5 border-b border-zinc-800/80 last:border-none hover:bg-zinc-800/70 active:bg-zinc-800 transition-colors flex items-start gap-2.5"
              >
                <Navigation size={14} className="text-[#00FF66] shrink-0 mt-1" />
                <div className="min-w-0">
                  <div className="font-sans text-[13px] font-semibold text-zinc-50 truncate">{r.mainText || r.label}</div>
                  {r.secondaryText && <div className="font-sans text-[11px] text-zinc-400 truncate">{r.secondaryText}</div>}
                </div>
              </button>
            ))}
          </div>
        )}
        {searchingOrigin && (
          <div className="mt-1.5 text-[11px] text-zinc-400 px-1">Buscando endereços em Ubatuba...</div>
        )}
      </div>

      {/* Destino */}
      <div className="mt-3 relative z-30">
        <label className="font-sans text-[12px]" style={{ color: "rgba(255,255,255,0.45)" }}>
          Para onde?
        </label>
        <div
          className="mt-1 flex items-center gap-2 rounded-xl"
          style={{
            background: "rgba(255,255,255,0.06)",
            border: "1px solid rgba(255,255,255,0.10)",
            height: 48,
            padding: "0 12px",
          }}
        >
          <MapPin size={16} style={{ color: destination ? "#00FF66" : "rgba(255,255,255,0.35)" }} />
          <input
            value={destQuery}
            onFocus={() => setDestFocused(true)}
            onBlur={() => setTimeout(() => setDestFocused(false), 180)}
            onChange={(e) => {
              const v = e.target.value;
              setDestQuery(v);
              setLocalError(null);
              if (destination && v !== destination.address) {
                setDestination(null);
              }
            }}
            placeholder="Rua, bairro ou praia em Ubatuba..."
            className="flex-1 bg-transparent outline-none font-sans text-[15px] text-white placeholder:text-white/30"
          />
          {destQuery && (
            <button
              type="button"
              onClick={() => {
                setDestQuery("");
                setDestination(null);
                setDestResults([]);
                setLocalError(null);
              }}
              aria-label="Limpar destino"
              className="text-zinc-400 hover:text-white p-1"
            >
              <X size={15} />
            </button>
          )}
        </div>

        {destResults.length > 0 && (
          <div
            className="mt-1.5 rounded-xl bg-[#121215] border border-zinc-800 shadow-2xl z-50 relative"
            style={{ maxHeight: 210, overflowY: "auto" }}
          >
            {destResults.map((r, i) => (
              <button
                key={r.placeId || `${r.label}-${i}`}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleSelectDest(r)}
                className="w-full text-left px-3.5 py-2.5 border-b border-zinc-800/80 last:border-none hover:bg-zinc-800/70 active:bg-zinc-800 transition-colors flex items-start gap-2.5"
              >
                <MapPin size={14} className="text-[#00FF66] shrink-0 mt-1" />
                <div className="min-w-0">
                  <div className="font-sans text-[13px] font-semibold text-zinc-50 truncate">{r.mainText || r.label}</div>
                  {r.secondaryText && <div className="font-sans text-[11px] text-zinc-400 truncate">{r.secondaryText}</div>}
                </div>
              </button>
            ))}
          </div>
        )}

        {searchingDest && (
          <div className="mt-1.5 text-[11px] text-zinc-400 px-1">Buscando endereços em Ubatuba...</div>
        )}
      </div>

      {localError && (
        <div className="mt-2.5 rounded-xl bg-red-500/10 border border-red-500/40 px-3 py-2 text-xs text-red-200">
          {localError}
        </div>
      )}

      {/* Recurso exclusivo para passageiras mulheres: De Mulher para Mulher */}
      {isFemaleUser && (
        <div
          data-testid="carro-women-only-card"
          className={`mt-3 rounded-xl px-3.5 py-3 border flex items-center justify-between gap-3 transition-colors ${
            womenOnly
              ? "bg-[#00E676]/10 border-[#00E676]/45"
              : "bg-[#121215] border-zinc-800"
          }`}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <ShieldCheck
              size={18}
              className={womenOnly ? "text-[#00E676] shrink-0 mt-0.5" : "text-zinc-400 shrink-0 mt-0.5"}
            />
            <div className="min-w-0">
              <p className="font-sans text-[13px] font-bold text-white m-0">
                De Mulher para Mulher
              </p>
              <p className="font-sans text-[11px] text-zinc-400 m-0 mt-0.5">
                Solicitar exclusivamente motorista mulher
              </p>
            </div>
          </div>
          <Switch
            data-testid="carro-women-only-toggle"
            aria-label="De Mulher para Mulher"
            checked={womenOnly}
            onCheckedChange={setWomenOnly}
          />
        </div>
      )}

      {/* Preview preço */}
      {origin && destination && quote && (
        <div
          className="mt-3.5 rounded-xl animate-in fade-in"
          style={{
            background: "rgba(13,184,126,0.08)",
            border: "1px solid rgba(13,184,126,0.20)",
            padding: "14px 16px",
          }}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="font-sans text-[12px]" style={{ color: "rgba(255,255,255,0.55)" }}>
                Estimativa
              </span>
              {quote.idaEVoltaAtivada && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#00FF66]/15 text-[#00FF66] border border-[#00FF66]/30">
                  Ida e Volta (2× km)
                </span>
              )}
            </div>
            <span className="font-display text-[20px] font-bold" style={{ color: "#00FF66" }}>
              {formatBRL(price)}
            </span>
          </div>
          <p className="font-sans text-[12px] mt-0.5" style={{ color: "rgba(255,255,255,0.45)" }}>
            {distanceKm.toFixed(1)} km · ~{durationMin} min
          </p>
        </div>
      )}

      <button
        type="button"
        disabled={!canConfirm || confirming || resolvingManualDest}
        onClick={handleConfirmClick}
        className="mt-4 w-full rounded-xl font-display font-semibold text-navy transition-opacity"
        style={{
          height: 52,
          background: "#00FF66",
          opacity: canConfirm && !confirming && !resolvingManualDest ? 1 : 0.4,
        }}
      >
        {resolvingManualDest
          ? "Localizando endereço..."
          : confirming
          ? "Solicitando carro..."
          : "Confirmar pedido"}
      </button>
    </Sheet>
  );
};

/* -------------------- SEARCHING Sheet -------------------- */
const SearchingSheet = ({
  estimatedPrice,
  origin,
  destination,
  type,
  somenteMulheres,
  onCancel,
}: {
  estimatedPrice: number;
  origin: { address: string } | null;
  destination: { address: string } | null;
  type: RideType | null;
  somenteMulheres?: boolean;
  onCancel: () => void;
}) => {
  const [seconds, setSeconds] = useState(90);
  useEffect(() => {
    if (seconds <= 0) return;
    const id = setInterval(() => setSeconds((s) => s - 1), 1000);
    return () => clearInterval(id);
  }, [seconds]);

  const C = 213.6;
  const dash = (seconds / 90) * C;

  return (
    <Sheet>
      {seconds > 0 ? (
        <>
          <h2 className="font-display text-[18px] font-bold text-white text-center">
            Buscando motorista de carro...
          </h2>
          <div className="flex justify-center mt-4">
            <svg width="80" height="80" viewBox="0 0 80 80">
              <circle cx="40" cy="40" r="34" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="6" />
              <circle
                cx="40"
                cy="40"
                r="34"
                fill="none"
                stroke="#00FF66"
                strokeWidth="6"
                strokeLinecap="round"
                strokeDasharray={`${dash} ${C}`}
                transform="rotate(-90 40 40)"
              />
              <text x="40" y="48" textAnchor="middle" fill="#00FF66" className="font-mono text-bet-neon" fontSize="22" fontWeight="800">
                {seconds}
              </text>
            </svg>
          </div>
        </>
      ) : (
        <div className="text-center py-2">
          <Clock size={32} style={{ color: "#F5A623" }} className="mx-auto" />
          <p className="font-display text-[16px] font-bold text-white mt-2">
            Nenhum motorista de carro disponível no momento.
          </p>
          <div className="mt-3 flex flex-col gap-2">
            <button onClick={() => setSeconds(90)} className="rounded-xl h-11 font-display font-bold text-navy" style={{ background: "#00FF66" }}>
              Tentar novamente
            </button>
            <button onClick={() => setSeconds(90)} className="rounded-xl h-11 font-sans font-medium" style={{ background: "rgba(255,255,255,0.06)", color: "rgba(255,255,255,0.7)" }}>
              Continuar aguardando
            </button>
          </div>
        </div>
      )}

      <div className="mt-4 rounded-xl p-3.5" style={{ background: "rgba(255,255,255,0.04)" }}>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-sans text-[11px] font-semibold"
            style={{ background: "rgba(13,184,126,0.15)", color: "#0DB87E" }}
          >
            {type === "entrega" ? <Package size={12} /> : <Car size={12} />}
            {type === "entrega" ? "Entrega · Carro" : "Carona · Carro"}
          </span>
          {somenteMulheres && (
            <span
              data-testid="ride-women-only-badge"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-sans text-[11px] font-bold bg-[#00E676]/15 text-[#00E676] border border-[#00E676]/35"
            >
              <ShieldCheck size={11} />
              De Mulher para Mulher
            </span>
          )}
        </div>
        <p className="mt-2 font-sans text-[12px]" style={{ color: "rgba(255,255,255,0.6)" }}>
          De: <span className="text-white">{origin?.address || "—"}</span>
        </p>
        <p className="font-sans text-[12px]" style={{ color: "rgba(255,255,255,0.6)" }}>
          Para: <span className="text-white">{destination?.address || "—"}</span>
        </p>
        <p className="mt-1 font-display text-[16px] font-bold" style={{ color: "#0DB87E" }}>
          {formatBRL(estimatedPrice)}
        </p>
      </div>

      {seconds > 0 && (
        <button
          onClick={onCancel}
          className="mt-3 w-full h-11 rounded-xl font-sans text-[14px] font-medium"
          style={{ background: "transparent", color: "rgba(255,255,255,0.6)", border: "1px solid rgba(255,255,255,0.15)" }}
        >
          Cancelar
        </button>
      )}
    </Sheet>
  );
};

/* -------------------- ACCEPTED / ARRIVING Sheet -------------------- */
const AcceptedSheet = ({
  prestador,
  durationMin,
  acceptedAt,
  onCancel,
  onSendMessage,
  messages,
  chatStatus,
  isSendingMessage,
  chatError,
}: {
  prestador: CarDriverProfile;
  durationMin: number;
  acceptedAt: number;
  onCancel: () => void;
  onSendMessage: (text: string) => void | Promise<void>;
  messages: QuickMessageItem[];
  chatStatus: CarroChatStatus;
  isSendingMessage: boolean;
  chatError: string | null;
}) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const safeAcceptedAt = acceptedAt && !isNaN(acceptedAt) && acceptedAt > 0 ? acceptedAt : now;
  const elapsed = Math.max(0, Math.floor((now - safeAcceptedAt) / 1000));
  const canCancelFree = elapsed < 60;
  const remaining = Math.max(0, 60 - elapsed);

  return (
    <Sheet className="max-h-[78svh] overflow-y-auto">
      <CarVehicleDetailsCard driver={prestador} />

      <div className="mt-3.5 flex items-center gap-2">
        <Clock size={16} style={{ color: "#0DB87E" }} />
        <span className="font-sans text-[15px] font-medium text-white">
          Motorista a caminho · ~{durationMin || 5} min
        </span>
      </div>
      <div className="mt-2 h-[3px] rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.08)" }}>
        <div
          className="h-full"
          style={{
            background: "#0DB87E",
            width: `${Math.min(100, (elapsed / ((durationMin || 5) * 60)) * 100)}%`,
            transition: "width 1s linear",
          }}
        />
      </div>

      <QuickStatusMessages
        role="tomador"
        onSendMessage={onSendMessage}
        messages={messages}
        connectionStatus={chatStatus}
        isSending={isSendingMessage}
        error={chatError}
        className="mt-4"
      />

      {canCancelFree && (
        <button
          onClick={onCancel}
          className="mt-4 w-full h-11 rounded-xl font-sans text-[14px] font-semibold"
          style={{ background: "transparent", color: "#E84040", border: "1px solid rgba(232,64,64,0.35)" }}
        >
          Cancelar (gratuito por mais {remaining}s)
        </button>
      )}
    </Sheet>
  );
};

/* -------------------- IN_PROGRESS Sheet -------------------- */
const InProgressSheet = ({
  prestador,
  durationMin,
  onSendMessage,
  messages,
  chatStatus,
  isSendingMessage,
  chatError,
}: {
  prestador: CarDriverProfile | null;
  durationMin: number;
  onSendMessage: (text: string) => void | Promise<void>;
  messages: QuickMessageItem[];
  chatStatus: CarroChatStatus;
  isSendingMessage: boolean;
  chatError: string | null;
}) => {
  const [showEmergency, setShowEmergency] = useState(false);

  return (
    <Sheet className="max-h-[78svh] overflow-y-auto">
      <div className="flex items-center justify-between">
        <span
          className="px-3 py-1 rounded-full font-sans text-[12px] font-semibold"
          style={{ background: "rgba(13,184,126,0.15)", border: "1px solid #0DB87E", color: "#0DB87E" }}
        >
          Em andamento
        </span>
        <span className="font-sans text-[13px] text-white">
          Chegando em ~{durationMin || 5} min
        </span>
      </div>

      {prestador && <CarVehicleDetailsCard driver={prestador} compact className="mt-3" />}

      <QuickStatusMessages
        role="tomador"
        onSendMessage={onSendMessage}
        messages={messages}
        connectionStatus={chatStatus}
        isSending={isSendingMessage}
        error={chatError}
        className="mt-3.5"
      />

      <button
        onClick={() => setShowEmergency(true)}
        className="mt-4 w-full h-11 rounded-xl flex items-center justify-center gap-2 font-sans text-[14px] font-semibold"
        style={{ background: "rgba(232,64,64,0.10)", border: "1px solid rgba(232,64,64,0.30)", color: "#E84040" }}
      >
        <ShieldAlert size={20} />
        Emergência
      </button>

      {showEmergency && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 px-4 pb-6" onClick={() => setShowEmergency(false)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-2xl p-5" style={{ background: "#132348" }}>
            <div className="flex items-center justify-between">
              <h3 className="font-display text-[18px] font-bold text-white">Emergência</h3>
              <button onClick={() => setShowEmergency(false)} aria-label="Fechar">
                <X size={20} className="text-white" />
              </button>
            </div>
            <a href="tel:190" className="mt-4 block w-full h-12 rounded-xl flex items-center justify-center font-display font-semibold text-white" style={{ background: "#E84040" }}>
              Ligar 190
            </a>
            <button onClick={() => setShowEmergency(false)} className="mt-2 w-full h-12 rounded-xl font-sans" style={{ color: "rgba(255,255,255,0.6)" }}>
              Fechar
            </button>
          </div>
        </div>
      )}
    </Sheet>
  );
};

/* -------------------- COMPLETED / PAYMENT Screen -------------------- */
type PaymentMethodOption = "pix_checkout" | "card";

const CompletedScreen = ({
  price,
  distanceKm,
  durationMin,
  rideId,
  rideType,
  prestadorInfo,
  onPay,
}: {
  price: number;
  distanceKm: number;
  durationMin: number;
  rideId?: string | null;
  rideType?: RideType | null;
  prestadorInfo: CarDriverProfile;
  onPay: () => void;
}) => {
  const [method, setMethod] = useState<PaymentMethodOption | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [pixCopiaCola, setPixCopiaCola] = useState<string>("");
  const [pixQrBase64, setPixQrBase64] = useState<string>("");
  const [checkingPix, setCheckingPix] = useState(false);
  const [simulatingPix, setSimulatingPix] = useState(false);
  const [copiedPix, setCopiedPix] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [escrowHeld, setEscrowHeld] = useState(false);
  const [deliveryPin, setDeliveryPin] = useState<string | null>(null);
  const { creditCardFeePercent } = useCheckoutFeeConfig();
  const paidTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showHmlSim = isHomologacaoEnv();

  const rawBase = price > 0 ? price : 10.0;
  const pixCalc = calculateCheckoutBreakdown(rawBase, "pix", creditCardFeePercent);
  const cardCalc = calculateCheckoutBreakdown(rawBase, "card", creditCardFeePercent);
  const selectedTransparencyMethod = method === "card" ? "card" : method === "pix_checkout" ? "pix" : null;

  const transitionToPaid = useCallback(() => {
    setEscrowHeld(false);
    setConfirming(true);
    if (paidTimerRef.current) return;
    paidTimerRef.current = setTimeout(onPay, 1800);
  }, [onPay]);

  const applyRidePaymentState = useCallback(
    (dbRide: any) => {
      if (!dbRide) return;
      if (dbRide.pix_copy_paste) setPixCopiaCola(String(dbRide.pix_copy_paste));
      if (dbRide.pix_qr_code_base64) setPixQrBase64(String(dbRide.pix_qr_code_base64));
      if (dbRide.delivery_pin) setDeliveryPin(String(dbRide.delivery_pin));
      if (isEscrowPaymentReleased(dbRide)) {
        transitionToPaid();
      } else if (isEscrowPaymentHeld(dbRide)) {
        setEscrowHeld(true);
      }
    },
    [transitionToPaid],
  );

  useRealtimeChannel(
    rideId ? `tomador_carro_payment_${rideId}` : null,
    { event: "UPDATE", table: "carro_corridas", filter: rideId ? `id=eq.${rideId}` : undefined },
    (payload) => applyRidePaymentState(payload.new),
  );

  useEffect(() => {
    if (!rideId) return;
    const syncPayment = async () => {
      if (document.hidden) return;
      const { data } = await supabase
        .from("carro_corridas")
        .select("status, pix_copy_paste, pix_qr_code_base64, payment_status, repasse_liberado, delivery_pin")
        .eq("id", rideId)
        .maybeSingle();
      applyRidePaymentState(data);
    };
    void syncPayment();
    const timer = window.setInterval(syncPayment, 4000);
    return () => window.clearInterval(timer);
  }, [rideId, applyRidePaymentState]);

  const handleVerifyPixPayment = async () => {
    if (!rideId || checkingPix) return;
    setCheckingPix(true);
    try {
      const { data, error } = await supabase.functions.invoke("payment-gateway", {
        body: {
          action: "check_carro_pix_status",
          service_type: "carro",
          service_id: rideId,
        },
      });
      if (error) {
        toast.error("Não foi possível consultar o pagamento agora. Tente novamente em instantes.");
        return;
      }
      if (data?.paid || data?.status === "approved") {
        if (data?.delivery_pin) setDeliveryPin(String(data.delivery_pin));
        if (data?.payment_status === "paid_held" && !data?.repasse_liberado) {
          setEscrowHeld(true);
          toast.success("Pagamento PIX retido com segurança! Informe o PIN ao motorista.");
        } else {
          toast.success("Pagamento PIX confirmado!");
          transitionToPaid();
        }
      } else {
        toast.info("Pagamento ainda aguardando confirmação do banco. Aguarde alguns segundos e tente novamente.");
      }
    } catch {
      toast.error("Erro ao verificar pagamento PIX.");
    } finally {
      setCheckingPix(false);
    }
  };

  const handleSimulateHmlPix = async () => {
    if (!rideId || simulatingPix || !showHmlSim) return;
    setSimulatingPix(true);
    setPaymentError(null);
    try {
      const { data, error } = await supabase.functions.invoke("payment-gateway", {
        body: {
          action: "simulate_hml_carro_pix_approval",
          service_id: rideId,
        },
      });
      if (error || !data?.success) {
        throw new Error(data?.message || error?.message || "Falha ao simular PIX em HML.");
      }
      if (data.delivery_pin) setDeliveryPin(String(data.delivery_pin));
      setEscrowHeld(true);
      toast.success("PIX simulado em HML (retido via Escrow). Informe o PIN ao motorista!");
    } catch (err: any) {
      const msg = err?.message || "Não foi possível simular o PIX em HML.";
      setPaymentError(msg);
      toast.error(msg);
    } finally {
      setSimulatingPix(false);
    }
  };

  useEffect(
    () => () => {
      if (paidTimerRef.current) clearTimeout(paidTimerRef.current);
    },
    [],
  );

  const handleSelectMethod = async (m: PaymentMethodOption) => {
    setMethod(m);
    setPaymentError(null);
    const dbMethod = m === "pix_checkout" ? "pix" : "card";

    if (rideId) {
      try {
        const { error } = await supabase
          .from("carro_corridas")
          .update({ payment_method: dbMethod })
          .eq("id", rideId);
        if (error) {
          console.error("Erro Supabase PATCH carro_corridas:", error.message);
        }
      } catch (e: any) {
        console.error("Erro ao sincronizar escolha de pagamento (Carros):", e?.message || e);
      }
    }
  };

  const handleCardPaymentSuccess = async (result: PaymentResult) => {
    const status = String(
      result?.status || (result?.payment as { status?: string } | undefined)?.status || "",
    ).toLowerCase();
    if (status !== "approved") return;
    const rawResult = result as any;
    if (rawResult?.delivery_pin) setDeliveryPin(String(rawResult.delivery_pin));
    if (rawResult?.payment_status === "paid_held" && !rawResult?.repasse_liberado) {
      setEscrowHeld(true);
      toast.success("Cartão aprovado e retido com segurança! Informe o PIN ao motorista.");
      return;
    }
    if (rideId) {
      const { data } = await supabase
        .from("carro_corridas")
        .select("status, payment_status, repasse_liberado, delivery_pin")
        .eq("id", rideId)
        .maybeSingle();
      if (data?.delivery_pin) setDeliveryPin(String(data.delivery_pin));
      if (isEscrowPaymentHeld(data)) {
        setEscrowHeld(true);
        toast.success("Cartão aprovado e retido com segurança! Informe o PIN ao motorista.");
        return;
      }
    }
    transitionToPaid();
  };

  const handleCardPaymentError = (errorMsg: string) => {
    setPaymentError(errorMsg);
    toast.error(`Falha no pagamento: ${errorMsg}`);
  };

  const handleCopyPix = () => {
    if (pixCopiaCola) {
      navigator.clipboard.writeText(pixCopiaCola);
      setCopiedPix(true);
      toast.success("Código Pix copiado com sucesso!");
      setTimeout(() => setCopiedPix(false), 3000);
    }
  };

  return (
    <div className="min-h-[100svh] bg-navy text-white overflow-y-auto" style={{ padding: "24px 24px 96px" }}>
      <h1 className="font-display text-[22px] font-bold">Resumo e Pagamento · Carros</h1>

      <CarVehicleDetailsCard driver={prestadorInfo} compact className="mt-4" />

      <div className="mt-4 rounded-2xl p-5" style={{ background: "rgba(255,255,255,0.04)" }}>
        <div className="flex justify-between font-sans text-[14px]">
          <span style={{ color: "rgba(255,255,255,0.55)" }}>Tipo</span>
          <span>{rideType === "entrega" ? "Entrega · Carro" : "Carona · Carro"}</span>
        </div>
        <div className="flex justify-between font-sans text-[14px] mt-1.5">
          <span style={{ color: "rgba(255,255,255,0.55)" }}>Distância</span>
          <span>{distanceKm}km</span>
        </div>
        <div className="flex justify-between font-sans text-[14px] mt-1.5">
          <span style={{ color: "rgba(255,255,255,0.55)" }}>Duração aprox.</span>
          <span>{durationMin} min</span>
        </div>
        <div className="my-3 h-px" style={{ background: "rgba(255,255,255,0.08)" }} />

        <SplitBreakdown total={rawBase} />

        <div className="my-3 h-px" style={{ background: "rgba(255,255,255,0.08)" }} />

        <CheckoutPriceTransparencyCard
          baseAmount={rawBase}
          selectedMethod={selectedTransparencyMethod}
          creditCardFeePercent={creditCardFeePercent}
        />
      </div>

      <EscrowCheckoutNotice className="mt-4" />

      {escrowHeld ? (
        <TomadorEscrowPinCard
          pin={deliveryPin}
          vertical="carro"
          amountLabel={formatBRL(rawBase)}
          className="mt-4"
        />
      ) : (
        <>
          <p className="mt-6 font-sans text-[12px] font-semibold tracking-wider uppercase" style={{ color: "rgba(255,255,255,0.55)" }}>
            Escolha como deseja pagar
          </p>

          <div className="mt-3 grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => handleSelectMethod("pix_checkout")}
          className="rounded-2xl p-3 flex flex-col items-start text-left transition-all active:scale-[0.98]"
          style={{
            background: method === "pix_checkout" ? "rgba(13,184,126,0.15)" : "rgba(255,255,255,0.04)",
            border: method === "pix_checkout" ? "2px solid #0DB87E" : "1px solid rgba(255,255,255,0.08)",
          }}
        >
          <div className="w-8 h-8 rounded-full flex items-center justify-center mb-2" style={{ background: method === "pix_checkout" ? "#0DB87E" : "rgba(255,255,255,0.08)" }}>
            <Smartphone size={18} className={method === "pix_checkout" ? "text-white" : "text-white/70"} />
          </div>
          <span className="font-display text-[12px] font-bold leading-tight">Pix presencial</span>
          <span className="font-sans text-[10px] text-[#0DB87E] font-semibold mt-0.5">
            Sem acréscimo · {formatBRL(pixCalc.chargedAmount)}
          </span>
        </button>

        <button
          type="button"
          onClick={() => handleSelectMethod("card")}
          className="rounded-2xl p-3 flex flex-col items-start text-left transition-all active:scale-[0.98]"
          style={{
            background: method === "card" ? "rgba(13,184,126,0.15)" : "rgba(255,255,255,0.04)",
            border: method === "card" ? "2px solid #0DB87E" : "1px solid rgba(255,255,255,0.08)",
          }}
        >
          <div className="w-8 h-8 rounded-full flex items-center justify-center mb-2" style={{ background: method === "card" ? "#0DB87E" : "rgba(255,255,255,0.08)" }}>
            <CreditCard size={18} className={method === "card" ? "text-white" : "text-white/70"} />
          </div>
          <span className="font-display text-[12px] font-bold leading-tight">Cartão</span>
          <span className="font-sans text-[10px] text-amber-300 mt-0.5">
            Taxa {formatFeePercentBR(cardCalc.cardFeePercent)} · {formatBRL(cardCalc.chargedAmount)}
          </span>
        </button>
      </div>

      {!method && (
        <div className="mt-4 rounded-2xl border border-white/10 bg-white/5 px-4 py-5 text-center">
          <p className="font-sans text-[13px] text-white/70">
            Selecione manualmente Pix presencial ou Cartão para continuar.
          </p>
        </div>
      )}

      {method === "pix_checkout" && (
        <div className="mt-4 rounded-2xl p-5 flex flex-col items-center bg-white/5 border border-white/10">
          <div className="w-12 h-12 rounded-full bg-[#0DB87E]/20 flex items-center justify-center mb-2">
            <Smartphone size={24} className="text-[#0DB87E]" />
          </div>
          <h3 className="font-display text-[16px] font-bold text-white">Pix Presencial ({formatBRL(pixCalc.chargedAmount)})</h3>
          <p className="font-sans text-[12px] text-white/70 text-center mt-1 mb-3">
            {pixCopiaCola
              ? "Escaneie o QR Code no celular do motorista ou copie o código abaixo para pagar no app do seu banco:"
              : "O QR Code está sendo gerado automaticamente na tela do motorista..."}
          </p>

          {pixCopiaCola ? (
            <div className="w-full space-y-3">
              {pixQrBase64 && (
                <div className="flex justify-center">
                  <div className="bg-white p-3 rounded-2xl shadow-lg">
                    <img
                      src={pixQrBase64.startsWith("data:image/") ? pixQrBase64 : `data:image/png;base64,${pixQrBase64}`}
                      alt="QR Code Pix da corrida"
                      className="w-[180px] h-[180px] object-contain"
                    />
                  </div>
                </div>
              )}
              <textarea
                readOnly
                rows={3}
                value={pixCopiaCola}
                className="w-full rounded-xl p-3 bg-black/40 border border-white/15 text-white font-mono text-[11px] leading-relaxed resize-none outline-none select-all"
                onClick={(e) => (e.target as HTMLTextAreaElement).select()}
              />
              <button
                type="button"
                onClick={handleCopyPix}
                className="w-full py-3 px-4 rounded-xl bg-[#0DB87E] hover:bg-[#0DB87E]/90 text-white font-sans text-[13px] font-semibold flex items-center justify-center gap-2 shadow-lg active:scale-98 transition-all"
              >
                {copiedPix ? <Check size={16} className="text-white" /> : <Copy size={16} />}
                {copiedPix ? "Código Pix Copiado!" : "Copiar Código Pix Copia e Cola"}
              </button>
              <button
                type="button"
                disabled={checkingPix}
                onClick={() => void handleVerifyPixPayment()}
                className="w-full py-2.5 px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-sans text-[12px] font-semibold disabled:opacity-60 transition-all"
              >
                {checkingPix ? "Verificando no Mercado Pago..." : "Já paguei · Verificar pagamento"}
              </button>
              {showHmlSim && (
                <button
                  type="button"
                  data-testid="carro-hml-sim-pix-btn"
                  disabled={simulatingPix}
                  onClick={() => void handleSimulateHmlPix()}
                  className="w-full py-2.5 px-4 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-200 font-sans text-[12px] font-bold disabled:opacity-60 transition-all"
                >
                  {simulatingPix ? "Simulando PIX (HML)..." : "Simular pagamento PIX (somente HML)"}
                </button>
              )}
              <p className="text-[12px] text-center text-[#F5A623]">A confirmação acontece automaticamente após o pagamento.</p>
            </div>
          ) : (
            <div className="w-full py-6 rounded-xl flex flex-col items-center justify-center bg-white/5 border border-white/10 gap-3 px-4">
              <span className="w-8 h-8 rounded-full border-2 border-[#0DB87E] border-t-transparent animate-spin" />
              <p className="text-[12px] text-white/60 text-center">Sincronizando a cobrança em tempo real</p>
              {showHmlSim && (
                <button
                  type="button"
                  data-testid="carro-hml-sim-pix-btn"
                  disabled={simulatingPix}
                  onClick={() => void handleSimulateHmlPix()}
                  className="w-full py-2.5 px-4 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-200 font-sans text-[12px] font-bold disabled:opacity-60 transition-all"
                >
                  {simulatingPix ? "Simulando PIX (HML)..." : "Simular pagamento PIX (somente HML)"}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {method === "card" &&
        (prestadorInfo?.id ? (
          <CheckoutUniversal
            amount={rawBase}
            creditCardFeePercent={creditCardFeePercent}
            providerId={prestadorInfo.id}
            providerName={prestadorInfo.name || "Motorista UBT"}
            serviceType="carro"
            serviceId={rideId || undefined}
            onSuccess={handleCardPaymentSuccess}
            onError={handleCardPaymentError}
          />
        ) : (
          <div className="mt-4 p-3.5 rounded-xl bg-red-500/15 border border-red-500/40 text-red-300 text-xs font-medium">
            O motorista desta corrida não foi identificado. Atualize a página antes de pagar.
          </div>
        ))}
        </>
      )}

      {paymentError && (
        <div className="mt-4 p-3.5 rounded-xl bg-red-500/15 border border-red-500/40 text-red-300 text-xs font-medium flex items-center justify-between gap-2">
          <span>⚠️ {paymentError}</span>
          <button type="button" onClick={() => setPaymentError(null)} className="text-red-400 hover:text-white text-xs px-1">
            ✕
          </button>
        </div>
      )}

      {confirming && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden" style={{ background: "rgba(11,27,62,0.95)" }}>
          <FullscreenConfetti numberOfPieces={200} />
          <CheckCircle2 size={80} style={{ color: "#0DB87E", animation: "ubt-scale-in 400ms ease-out" }} />
          <p className="mt-4 font-display text-[20px] font-bold text-white">Pagamento confirmado!</p>
          <TomadorEscrowReleasedBadge className="mt-3" />
        </div>
      )}
    </div>
  );
};

/* -------------------- RATING Screen -------------------- */
const RatingScreen = ({
  prestador,
  rideId,
  origin,
  destination,
  total,
  onSubmit,
}: {
  prestador: { name: string };
  rideId?: string | null;
  origin?: string;
  destination?: string;
  total: number;
  onSubmit: () => void;
}) => {
  const [rating, setRating] = useState(0);
  const [done, setDone] = useState(false);
  const [comment, setComment] = useState("");
  const navigate = useNavigate();

  useEffect(() => {
    if (done) {
      const timer = setTimeout(() => {
        onSubmit();
        sessionStorage.removeItem("ubt_active_carro_ride");
        navigate("/app/home");
      }, 3500);
      return () => clearTimeout(timer);
    }
  }, [done, navigate, onSubmit]);

  const initials = prestador.name.split(" ").map((p) => p[0]).slice(0, 2).join("");

  if (done) {
    return (
      <div className="min-h-[100svh] bg-navy text-white flex flex-col items-center justify-center px-6 text-center relative overflow-hidden">
        <FullscreenConfetti numberOfPieces={250} />
        <CheckCircle2 size={64} style={{ color: "#0DB87E" }} />
        <h2 className="mt-4 font-display text-[22px] font-bold">Obrigado!</h2>
        <p className="mt-2 font-sans text-[14px]" style={{ color: "rgba(255,255,255,0.7)" }}>
          Avaliação enviada com sucesso.
        </p>
        <button
          onClick={() => {
            onSubmit();
            sessionStorage.removeItem("ubt_active_carro_ride");
            navigate("/app/home");
          }}
          className="mt-6 w-full max-w-xs h-12 rounded-xl font-display font-semibold text-white"
          style={{ background: "#0DB87E" }}
        >
          Voltar ao início
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-[100svh] bg-navy text-white overflow-y-auto" style={{ padding: "24px 24px 96px" }}>
      <div className="flex flex-col items-center mt-10">
        <div
          className="w-[72px] h-[72px] rounded-full flex items-center justify-center"
          style={{ background: "rgba(13,184,126,0.18)", border: "3px solid #0DB87E" }}
        >
          <span className="font-display font-bold text-white text-[22px]">{initials}</span>
        </div>
        <p className="mt-3 font-display text-[20px] font-bold">{prestador.name}</p>
        <p className="mt-1 font-sans text-[15px]" style={{ color: "rgba(255,255,255,0.6)" }}>
          Como foi sua corrida de carro?
        </p>
      </div>

      <div className="mt-6 flex justify-center gap-2">
        {[1, 2, 3, 4, 5].map((i) => (
          <button key={i} onClick={() => setRating(i)} aria-label={`${i} estrelas`}>
            <Star
              size={40}
              fill={i <= rating ? "#F5A623" : "transparent"}
              style={{ color: i <= rating ? "#F5A623" : "rgba(255,255,255,0.15)", transition: "transform 200ms" }}
            />
          </button>
        ))}
      </div>

      <label className="mt-6 block font-sans text-[12px]" style={{ color: "rgba(255,255,255,0.45)" }}>
        Comentário (opcional)
      </label>
      <textarea
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        className="mt-1 w-full rounded-xl p-3 font-sans text-[14px] text-white outline-none resize-none"
        style={{ background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.10)", height: 100 }}
      />

      <RidePaymentSummary
        rideId={rideId}
        origin={origin}
        destination={destination}
        total={total}
        serviceType="carro"
      />

      <button
        disabled={rating === 0}
        onClick={() => setDone(true)}
        className="mt-6 w-full h-12 rounded-xl font-display font-semibold text-white"
        style={{ background: "#0DB87E", opacity: rating === 0 ? 0.4 : 1 }}
      >
        Enviar avaliação
      </button>
    </div>
  );
};

/* ====================================================== */
/* Main page                                              */
/* ====================================================== */
const CarroTomadorPage = () => {
  const navigate = useNavigate();
  const user = useCurrentUser();
  const [state, setStateRaw] = useState<CarroRideLocalState>(INITIAL_CARRO_STATE);
  const setState = useCallback((patch: Partial<CarroRideLocalState>) => {
    setStateRaw((prev) => ({ ...prev, ...patch }));
  }, []);
  const resetRide = useCallback(() => setStateRaw(INITIAL_CARRO_STATE), []);

  const [center, setCenter] = useState(UBATUBA_FALLBACK);
  const [onlineDrivers, setOnlineDrivers] = useState<any[]>([]);
  const [pricingConfig, setPricingConfig] = useState<CarroPricingConfig>(DEFAULT_CARRO_PRICING_CONFIG);
  const [confirmingOrder, setConfirmingOrder] = useState(false);
  const [womenOnly, setWomenOnly] = useState(false);
  const isFemaleUser = isFemaleGenero(user.genero || user.sexo);
  const [incomingMessage, setIncomingMessage] = useState<{ text: string; sender: string } | null>(null);

  useEffect(() => {
    let active = true;
    void fetchCarroPricingConfig().then((cfg) => {
      if (active) setPricingConfig(cfg);
    });
    return () => {
      active = false;
    };
  }, []);

  const initOnce = useRef(false);
  const carroChat = useCarroQuickMessages(state.rideId, "tomador", (message) => {
    setIncomingMessage({ text: message.text, sender: "Motorista" });
  });

  useEffect(() => {
    if (incomingMessage) {
      const timer = setTimeout(() => setIncomingMessage(null), 6000);
      return () => clearTimeout(timer);
    }
  }, [incomingMessage]);

  const hydrateDriverProfile = useCallback(
    async (driverId: string, vehicleSnapshot?: unknown): Promise<{ info: CarDriverProfile; location: { lat: number; lng: number } | null }> => {
      try {
        const [{ data: userData }, { data: sessData }, { data: carData }] = await Promise.all([
          supabase.from("usuarios").select("nome").eq("id", driverId).maybeSingle(),
          supabase.from("carro_sessoes").select("lat, lng").eq("prestador_id", driverId).maybeSingle(),
          supabase
            .from("prestador_carro")
            .select(
              "plate, brand_model, carro_photo_url, carro_interno_photo_url, cor, ano, portas, ar_condicionado, cnh_categoria, possui_ear, alvara_municipal, vehicle_subtype",
            )
            .eq("user_id", driverId)
            .maybeSingle(),
        ]);

        const vehicle = mergeCarVehicleDetails(vehicleSnapshot, (carData as Record<string, unknown> | null) ?? null);
        const plate = vehicle.plate || `CAR-${driverId.slice(0, 4).toUpperCase()}`;

        return {
          info: {
            id: driverId,
            name: userData?.nome || "Motorista UBT",
            photo: vehicle.carro_photo_url || "",
            plate,
            rating: 4.9,
            vehicle,
          },
          location: sessData
            ? { lat: Number(sessData.lat), lng: Number(sessData.lng) }
            : null,
        };
      } catch {
        const vehicle = mergeCarVehicleDetails(vehicleSnapshot, null);
        return {
          info: {
            id: driverId,
            name: "Motorista UBT",
            photo: vehicle.carro_photo_url || "",
            plate: vehicle.plate || `CAR-${driverId.slice(0, 4).toUpperCase()}`,
            rating: 4.9,
            vehicle,
          },
          location: null,
        };
      }
    },
    [],
  );

  // Geolocation init
  const [gpsConfirm, setGpsConfirm] = useState<{
    coords: { lat: number; lng: number };
    rawAddress: string;
  } | null>(null);
  useEffect(() => {
    if (initOnce.current) return;
    initOnce.current = true;
    if (!navigator.geolocation) {
      setState({ origin: { ...UBATUBA_FALLBACK, address: "Ubatuba, SP" } });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const c = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setCenter(c);
        setStateRaw((prev) => {
          if (prev.origin) return prev;
          return { ...prev, origin: { ...c, address: "Localizando..." } };
        });
        const physicalAddress = await reverseGeocode(c.lat, c.lng);
        setStateRaw((prev) => {
          if (prev.origin && prev.origin.address !== "Localizando...") return prev;
          return { ...prev, origin: { ...c, address: physicalAddress } };
        });
      },
      () => {
        setStateRaw((prev) =>
          prev.origin ? prev : { ...prev, origin: { ...UBATUBA_FALLBACK, address: "Ubatuba, SP" } },
        );
      },
      { enableHighAccuracy: true, timeout: 5000 },
    );
  }, [setState]);

  // Distance/duration via road route
  useEffect(() => {
    if (!state.origin || !state.destination) return;
    let active = true;

    const R = 6371;
    const dLat = ((state.destination.lat - state.origin.lat) * Math.PI) / 180;
    const dLng = ((state.destination.lng - state.origin.lng) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos((state.origin.lat * Math.PI) / 180) *
        Math.cos((state.destination.lat * Math.PI) / 180) *
        Math.sin(dLng / 2) ** 2;
    const fallbackKm = Math.max(0.5, +(2 * R * Math.asin(Math.sqrt(a)) * 1.3).toFixed(1));
    setState({
      distanceKm: fallbackKm,
      durationMin: Math.max(3, Math.round(fallbackKm * 2.5)),
      estimatedPrice: calcCarroPrice(fallbackKm, pricingConfig, DEFAULT_VEHICLE_SUBTYPE),
    });

    void getRouteInfo(state.origin, state.destination).then((route) => {
      if (!active || !route) return;
      const km = +route.distanceKm.toFixed(1);
      setState({
        distanceKm: km,
        durationMin: Math.max(3, route.durationMin),
        estimatedPrice: calcCarroPrice(km, pricingConfig, DEFAULT_VEHICLE_SUBTYPE),
      });
    });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.origin?.lat, state.origin?.lng, state.destination?.lat, state.destination?.lng, pricingConfig]);

  // Motoristas de carro online (carro_sessoes)
  useEffect(() => {
    let channel: any = null;

    const fetchOnlineDrivers = async () => {
      if (typeof document !== "undefined" && document.hidden) return;
      const { data, error } = await supabase
        .from("carro_sessoes")
        .select("*")
        .eq("is_online", true);
      if (!error && data) {
        setOnlineDrivers(data);
      }
    };

    void fetchOnlineDrivers();
    const pollInterval = setInterval(fetchOnlineDrivers, 3000);

    const setupSessionChannel = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      if (channel) {
        try { supabase.removeChannel(channel); } catch { /* noop */ }
      }
      channel = supabase
        .channel("carro_sessoes_changes")
        .on("postgres_changes", { event: "*", schema: "public", table: "carro_sessoes" }, () => {
          void fetchOnlineDrivers();
        })
        .subscribe();
    };

    setupSessionChannel();

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        if (channel) {
          try { supabase.removeChannel(channel); } catch { /* noop */ }
          channel = null;
        }
      } else if (document.visibilityState === "visible") {
        void fetchOnlineDrivers();
        setupSessionChannel();
      }
    };

    const handlePageHide = () => {
      if (channel) {
        try { supabase.removeChannel(channel); } catch { /* noop */ }
        channel = null;
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("pageshow", setupSessionChannel);

    return () => {
      clearInterval(pollInterval);
      if (channel) {
        try { supabase.removeChannel(channel); } catch { /* noop */ }
      }
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("pageshow", setupSessionChannel);
    };
  }, []);

  // Recuperação de corrida ativa de carro no banco
  const recoveredOnceRef = useRef(false);
  useEffect(() => {
    if (recoveredOnceRef.current || state.rideId || state.status !== "idle") return;
    let active = true;

    const recoverPendingRide = async () => {
      let tomadorId = user.uid;
      if (!tomadorId) {
        const { data: authData } = await supabase.auth.getUser();
        tomadorId = authData?.user?.id || "";
      }
      if (!tomadorId || !active) return;
      recoveredOnceRef.current = true;

      const { data: dbRide, error } = await supabase
        .from("carro_corridas")
        .select("*")
        .eq("tomador_id", tomadorId)
        .in("status", ["searching", "accepted", "arriving", "in_progress", "completed"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error || !dbRide || !active) return;

      const parsePoint = (raw: any) => {
        const obj = typeof raw === "string" ? JSON.parse(raw) : raw;
        if (!obj) return null;
        return {
          lat: Number(obj.lat ?? UBATUBA_FALLBACK.lat),
          lng: Number(obj.lng ?? UBATUBA_FALLBACK.lng),
          address: String(obj.address || ""),
        };
      };

      let prestadorInfo: CarDriverProfile | null = null;
      let prestadorLocation: { lat: number; lng: number } | null = null;
      if (dbRide.prestador_id) {
        const hydrated = await hydrateDriverProfile(dbRide.prestador_id, dbRide.vehicle_snapshot);
        prestadorInfo = hydrated.info;
        prestadorLocation = hydrated.location;
      }

      if (!active) return;
      setState({
        rideId: dbRide.id,
        status: (dbRide.status === "arriving" ? "accepted" : dbRide.status) as RideStatus,
        type: (dbRide.type === "entrega" ? "entrega" : "carona") as RideType,
        origin: parsePoint(dbRide.origin),
        destination: parsePoint(dbRide.destination),
        distanceKm: Number(dbRide.distance_km || 0),
        durationMin: Number(dbRide.duration_min || 5),
        estimatedPrice: Number(dbRide.estimated_price || 0),
        finalPrice: Number(dbRide.final_price || dbRide.estimated_price || 0),
        acceptedAt: dbRide.accepted_at ? new Date(dbRide.accepted_at).getTime() : null,
        prestadorInfo,
        prestadorLocation,
        paymentMethod: dbRide.payment_method === "card" ? "card" : dbRide.payment_method === "pix" ? "pix" : null,
      });
    };

    void recoverPendingRide();
    return () => {
      active = false;
    };
  }, [user.uid, state.rideId, state.status, setState, hydrateDriverProfile]);

  // Escuta status da corrida em tempo real + polling 3s
  useEffect(() => {
    if (!state.rideId || state.status === "rating") return;
    let channel: any = null;

    const applyDbRideTransition = async (dbRide: any) => {
      if (!dbRide) return;
      const normalizedStatus = String(dbRide.status || "").toLowerCase();

      if (
        ["accepted", "arriving", "en_route", "arrived"].includes(normalizedStatus) ||
        (normalizedStatus !== "searching" && normalizedStatus !== "cancelled" && dbRide.prestador_id && state.status === "searching")
      ) {
        const driverId = dbRide.prestador_id || state.prestadorInfo?.id;
        let prestadorInfo = state.prestadorInfo;
        let prestadorLocation = state.prestadorLocation;

        if (driverId && (!prestadorInfo || prestadorInfo.id !== driverId || dbRide.vehicle_snapshot)) {
          const hydrated = await hydrateDriverProfile(driverId, dbRide.vehicle_snapshot);
          prestadorInfo = hydrated.info;
          prestadorLocation =
            hydrated.location ||
            (state.origin ? { lat: state.origin.lat - 0.005, lng: state.origin.lng - 0.005 } : null);
        }

        if (normalizedStatus === "in_progress") {
          setState({ status: "in_progress", prestadorInfo, prestadorLocation });
        } else if (normalizedStatus === "completed") {
          setState({
            status: "completed",
            finalPrice: Number(dbRide.final_price || dbRide.estimated_price || state.estimatedPrice),
            prestadorInfo,
            prestadorLocation,
          });
        } else if (normalizedStatus === "paid") {
          setState({
            status: "rating",
            finalPrice: Number(dbRide.final_price || dbRide.estimated_price || state.estimatedPrice),
            paymentMethod: dbRide.payment_method === "card" ? "card" : "pix",
            prestadorInfo,
          });
        } else {
          setState({
            status: "accepted",
            acceptedAt: dbRide.accepted_at ? new Date(dbRide.accepted_at).getTime() : Date.now(),
            prestadorInfo,
            prestadorLocation,
          });
        }
      } else if (normalizedStatus === "in_progress") {
        setState({ status: "in_progress" });
      } else if (normalizedStatus === "completed") {
        setState({
          status: "completed",
          finalPrice: Number(dbRide.final_price || dbRide.estimated_price || state.estimatedPrice),
        });
      } else if (normalizedStatus === "paid") {
        setState({
          status: "rating",
          finalPrice: Number(dbRide.final_price || dbRide.estimated_price || state.estimatedPrice),
          paymentMethod: dbRide.payment_method === "card" ? "card" : "pix",
        });
      } else if (normalizedStatus === "cancelled") {
        toast.info("A corrida foi cancelada.");
        resetRide();
      }
    };

    const syncCurrentStatus = async () => {
      if (typeof document !== "undefined" && document.hidden) return;
      const { data: dbRide, error } = await supabase
        .from("carro_corridas")
        .select("*")
        .eq("id", state.rideId)
        .maybeSingle();
      if (dbRide && !error) {
        await applyDbRideTransition(dbRide);
      }
    };

    void syncCurrentStatus();
    const pollInterval = setInterval(syncCurrentStatus, 3000);

    const setupStatusChannel = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      if (channel) {
        try { supabase.removeChannel(channel); } catch { /* noop */ }
      }
      channel = supabase
        .channel(`carro_ride_status_${state.rideId}`)
        .on(
          "postgres_changes",
          { event: "UPDATE", schema: "public", table: "carro_corridas", filter: `id=eq.${state.rideId}` },
          async (payload: any) => {
            if (payload.new) await applyDbRideTransition(payload.new);
          },
        )
        .subscribe();
    };

    setupStatusChannel();

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        if (channel) {
          try { supabase.removeChannel(channel); } catch { /* noop */ }
          channel = null;
        }
      } else if (document.visibilityState === "visible") {
        void syncCurrentStatus();
        setupStatusChannel();
      }
    };

    const handlePageHide = () => {
      if (channel) {
        try { supabase.removeChannel(channel); } catch { /* noop */ }
        channel = null;
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("pageshow", setupStatusChannel);

    return () => {
      clearInterval(pollInterval);
      if (channel) {
        try { supabase.removeChannel(channel); } catch { /* noop */ }
      }
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("pageshow", setupStatusChannel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.rideId, state.status]);

  // Localização em tempo real do motorista (carro_sessoes)
  useEffect(() => {
    if ((state.status !== "accepted" && state.status !== "in_progress") || !state.prestadorInfo || !state.rideId) return;

    let channel: any = null;
    const driverId = state.prestadorInfo.id;

    const fetchAndSubscribeDriverLoc = async () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      const { data: sessData } = await supabase
        .from("carro_sessoes")
        .select("lat, lng")
        .eq("prestador_id", driverId)
        .maybeSingle();

      if (sessData) {
        setState({ prestadorLocation: { lat: Number(sessData.lat), lng: Number(sessData.lng) } });
      }

      if (channel) {
        try { supabase.removeChannel(channel); } catch { /* noop */ }
      }

      channel = supabase
        .channel(`carro_driver_loc_${driverId}`)
        .on(
          "postgres_changes",
          { event: "UPDATE", schema: "public", table: "carro_sessoes", filter: `prestador_id=eq.${driverId}` },
          (payload: any) => {
            if (payload.new) {
              setState({
                prestadorLocation: {
                  lat: Number(payload.new.lat),
                  lng: Number(payload.new.lng),
                },
              });
            }
          },
        )
        .subscribe();
    };

    void fetchAndSubscribeDriverLoc();

    return () => {
      if (channel) {
        try { supabase.removeChannel(channel); } catch { /* noop */ }
      }
    };
  }, [state.status, state.rideId, state.prestadorInfo, setState]);

  const handleConfirm = async (overrideDest?: { lat: number; lng: number; address: string }) => {
    const effectiveDest = overrideDest || state.destination;
    if (!state.origin || !effectiveDest) return;
    setConfirmingOrder(true);
    const startTime = Date.now();

    try {
      let tomadorId = user.uid;
      if (!tomadorId) {
        const { data: authData } = await supabase.auth.getUser();
        tomadorId = authData?.user?.id || "";
      }

      if (!tomadorId) {
        toast.error("Por favor, faça login para solicitar a corrida.");
        return;
      }

      let finalDistanceKm = state.distanceKm;
      let finalDurationMin = state.durationMin;
      let finalEstimatedPrice = state.estimatedPrice;

      if (overrideDest || !finalDistanceKm || !finalEstimatedPrice) {
        const route = await getRouteInfo(state.origin, effectiveDest);
        if (route) {
          finalDistanceKm = +route.distanceKm.toFixed(1);
          finalDurationMin = Math.max(3, route.durationMin);
          finalEstimatedPrice = calcCarroPrice(finalDistanceKm, pricingConfig, DEFAULT_VEHICLE_SUBTYPE);
          setState({
            destination: effectiveDest,
            distanceKm: finalDistanceKm,
            durationMin: finalDurationMin,
            estimatedPrice: finalEstimatedPrice,
          });
        }
      }

      const originGeo = validateGeofence(state.origin.address, { lat: state.origin.lat, lng: state.origin.lng });
      const destGeo = validateGeofence(effectiveDest.address, { lat: effectiveDest.lat, lng: effectiveDest.lng });
      if (!originGeo.inside && !destGeo.inside) {
        console.warn("[Geofence Carros] Chamada fora do perímetro padrão de Ubatuba:", {
          origin: state.origin,
          destination: effectiveDest,
        });
      }

      await supabase
        .from("carro_corridas")
        .update({ status: "cancelled" })
        .eq("tomador_id", tomadorId)
        .eq("status", "searching")
        .is("prestador_id", null);

      const newRide = {
        tomador_id: tomadorId,
        status: "searching",
        type: state.type || "carona",
        vehicle_subtype: DEFAULT_VEHICLE_SUBTYPE,
        origin: {
          lat: state.origin.lat,
          lng: state.origin.lng,
          address: state.origin.address,
        },
        destination: {
          lat: effectiveDest.lat,
          lng: effectiveDest.lng,
          address: effectiveDest.address,
        },
        distance_km: finalDistanceKm,
        duration_min: finalDurationMin,
        estimated_price: finalEstimatedPrice,
        payment_method: null,
        somente_mulheres: isFemaleUser && womenOnly,
      };

      const { data, error } = await supabase
        .from("carro_corridas")
        .insert(newRide)
        .select()
        .single();

      const duration = Date.now() - startTime;

      if (error) {
        logSystem("ERROR", "CARROS", "ride_requested", "failed", duration, error.message, error.code, {
          type: state.type,
        });
        toast.error(`Erro ao solicitar carro: ${error.message || "Falha no banco de dados"}`);
        return;
      }

      try {
        const broadcastChan = supabase
          .channel("carro_chamados_broadcast")
          .on("broadcast", { event: "new_chamado" }, () => {})
          .subscribe((status) => {
            if (status === "SUBSCRIBED") {
              broadcastChan.send({
                type: "broadcast",
                event: "new_chamado",
                payload: {
                  id: data.id,
                  type: data.type || state.type,
                  origin: data.origin,
                  destination: data.destination,
                  distance_km: data.distance_km,
                  duration_min: data.duration_min,
                  estimated_price: data.estimated_price,
                  vehicle_subtype: data.vehicle_subtype || DEFAULT_VEHICLE_SUBTYPE,
                  somente_mulheres: Boolean(data.somente_mulheres ?? (isFemaleUser && womenOnly)),
                  tomador_genero: data.tomador_genero || (isFemaleUser ? "feminino" : "nao_informado"),
                },
              });
            }
          });
      } catch (e) {
        console.warn("Erro ao enviar broadcast do chamado de carro:", e);
      }

      trackEvent("ride_requested", "operational", {
        vertical: "carro",
        type: state.type,
        price: finalEstimatedPrice,
        distance_km: finalDistanceKm,
      });
      logSystem("INFO", "CARROS", "ride_requested", "success", duration, undefined, undefined, {
        type: state.type,
        price: finalEstimatedPrice,
      });

      setState({
        status: "searching",
        rideId: data.id,
        somenteMulheres: Boolean(data.somente_mulheres ?? (isFemaleUser && womenOnly)),
      });
    } finally {
      setConfirmingOrder(false);
    }
  };

  const handleCancel = async () => {
    if (state.rideId) {
      trackEvent("ride_cancelled", "operational", { vertical: "carro", ride_id: state.rideId });
      logSystem("INFO", "CARROS", "ride_cancelled", "success", undefined, undefined, undefined, {
        ride_id: state.rideId,
      });
      await supabase.from("carro_corridas").update({ status: "cancelled" }).eq("id", state.rideId);
    }
    resetRide();
  };

  const handlePay = async () => {
    if (!user.uid) {
      toast.error("Sessão expirada. Faça login novamente.");
      window.location.href = "/login";
      return;
    }
    setState({ status: "rating", paymentMethod: state.paymentMethod || "pix" });
  };

  const sendMessage = async (text: string) => {
    try {
      await carroChat.sendMessage(text);
    } catch (error) {
      console.warn("Falha ao enviar mensagem do tomador (Carros):", error);
      toast.error("Não foi possível enviar a mensagem.");
    }
  };

  if (state.status === "completed" && state.prestadorInfo) {
    return (
      <CompletedScreen
        price={state.finalPrice || state.estimatedPrice}
        distanceKm={state.distanceKm}
        durationMin={state.durationMin}
        rideId={state.rideId}
        rideType={state.type}
        prestadorInfo={state.prestadorInfo}
        onPay={handlePay}
      />
    );
  }

  if (state.status === "rating" && state.prestadorInfo) {
    return (
      <RatingScreen
        prestador={state.prestadorInfo}
        rideId={state.rideId}
        origin={state.origin?.address}
        destination={state.destination?.address}
        total={state.finalPrice || state.estimatedPrice}
        onSubmit={resetRide}
      />
    );
  }

  return (
    <div className="relative w-full h-[100svh] overflow-hidden bg-navy">
      {incomingMessage && (
        <div
          className="fixed top-4 left-4 right-4 z-[1200] max-w-md mx-auto p-3.5 rounded-2xl bg-zinc-900/95 border border-[#0DB87E] shadow-2xl backdrop-blur-md flex items-center justify-between gap-3 animate-in fade-in slide-in-from-top-4 duration-300"
          onClick={() => setIncomingMessage(null)}
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-[#0DB87E]/20 border border-[#0DB87E]/40 flex items-center justify-center shrink-0">
              <MessageSquare size={18} className="text-[#0DB87E]" />
            </div>
            <div>
              <p className="text-[11px] font-semibold text-[#0DB87E] uppercase tracking-wider">{incomingMessage.sender}</p>
              <p className="text-[13px] font-medium text-white">{incomingMessage.text}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIncomingMessage(null);
            }}
            className="text-zinc-400 hover:text-white text-xs px-2 py-1 rounded"
          >
            ✕
          </button>
        </div>
      )}

      <CarroMap
        origin={state.origin}
        destination={state.destination}
        prestadorLocation={state.prestadorLocation}
        status={state.status}
        center={center}
        onlineDrivers={onlineDrivers}
      />

      <button
        onClick={() => {
          if (state.status === "idle") navigate("/app/home");
          else if (state.status === "searching") void handleCancel();
          else navigate("/app/home");
        }}
        className="absolute top-4 left-4 z-[1000] w-10 h-10 rounded-full flex items-center justify-center"
        style={{ background: "rgba(24,24,27,0.90)", border: "1px solid #27272A" }}
        aria-label="Voltar"
      >
        <ArrowLeft size={18} className="text-white" />
      </button>

      {state.status === "idle" && (
        <IdleSheet
          type={state.type}
          setType={(t) => setState({ type: t })}
          origin={state.origin}
          setOrigin={(o) => {
            setCenter({ lat: o.lat, lng: o.lng });
            setState({ origin: o });
          }}
          recenter={() => {
            if (navigator.geolocation) {
              navigator.geolocation.getCurrentPosition(async (pos) => {
                const c = { lat: pos.coords.latitude, lng: pos.coords.longitude };
                setCenter(c);
                const addr = await reverseGeocode(c.lat, c.lng);
                setGpsConfirm({
                  coords: c,
                  rawAddress: addr || "Ubatuba, SP",
                });
              });
            }
          }}
          destination={state.destination}
          setDestination={(d) => setState({ destination: d })}
          distanceKm={state.distanceKm}
          durationMin={state.durationMin}
          pricingConfig={pricingConfig}
          isFemaleUser={isFemaleUser}
          womenOnly={womenOnly}
          setWomenOnly={setWomenOnly}
          confirming={confirmingOrder}
          onConfirm={handleConfirm}
        />
      )}

      {state.status === "searching" && (
        <SearchingSheet
          estimatedPrice={state.estimatedPrice}
          origin={state.origin}
          destination={state.destination}
          type={state.type}
          somenteMulheres={Boolean(state.somenteMulheres ?? (isFemaleUser && womenOnly))}
          onCancel={handleCancel}
        />
      )}

      {(state.status === "accepted" || state.status === "arriving") && state.prestadorInfo && (
        <AcceptedSheet
          prestador={state.prestadorInfo}
          durationMin={state.durationMin}
          acceptedAt={state.acceptedAt || Date.now()}
          onCancel={handleCancel}
          onSendMessage={sendMessage}
          messages={carroChat.messages}
          chatStatus={carroChat.status}
          isSendingMessage={carroChat.isSending}
          chatError={carroChat.error}
        />
      )}

      {state.status === "in_progress" && (
        <InProgressSheet
          prestador={state.prestadorInfo}
          durationMin={state.durationMin}
          onSendMessage={sendMessage}
          messages={carroChat.messages}
          chatStatus={carroChat.status}
          isSendingMessage={carroChat.isSending}
          chatError={carroChat.error}
        />
      )}

      <GpsAddressNumberModal
        isOpen={Boolean(gpsConfirm)}
        initialAddress={gpsConfirm?.rawAddress || ""}
        onClose={() => setGpsConfirm(null)}
        onConfirm={(confirmed) => {
          if (gpsConfirm) {
            setState({ origin: { ...gpsConfirm.coords, address: confirmed.fullAddress } });
          }
          setGpsConfirm(null);
        }}
      />

      <style>{`
        @keyframes ubt-scale-in {
          0% { transform: scale(0.5); opacity: 0; }
          100% { transform: scale(1); opacity: 1; }
        }
      `}</style>
    </div>
  );
};

export default CarroTomadorPage;
