import { useState } from "react";
import { AdvancedMarker } from "@vis.gl/react-google-maps";
import { ChevronRight, MapPin, ShoppingBag, Star } from "lucide-react";
import UBTMap, { isValidLatLng } from "@/components/UBTMap";
import { UBATUBA_CENTER } from "@/lib/googleMapsConfig";
import {
  formatDeliveryFeeLabel,
  formatDistanceLabel,
} from "@/components/ambulantes/AmbulanteTrustBadges";

export interface AmbulanteMapPin {
  sessionId: string;
  nome: string;
  emoji: string;
  lat: number | null;
  lng: number | null;
  praiaReferencia: string | null;
  pontoReferencia: string | null;
  deliveryFee: number;
  rating?: number;
  distanceKm?: number | null;
  itensDisponiveis?: number;
}

interface AmbulantesLiveMapViewProps {
  center: { lat: number; lng: number };
  vendors: AmbulanteMapPin[];
  onOpenVendor: (sessionId: string) => void;
  emptyTitle?: string;
  emptySubtitle?: string;
}

export default function AmbulantesLiveMapView({
  center,
  vendors,
  onOpenVendor,
  emptyTitle = "Nenhum ambulante online no mapa agora",
  emptySubtitle = "Apenas ambulantes aprovados, online com localização ativa e estoque disponível aparecem aqui.",
}: AmbulantesLiveMapViewProps) {
  const [selected, setSelected] = useState<AmbulanteMapPin | null>(null);

  const mappableVendors = vendors.filter(
    (v) => v.lat !== null && v.lng !== null && isValidLatLng({ lat: v.lat, lng: v.lng }),
  );

  const safeCenter = isValidLatLng(center) ? center : UBATUBA_CENTER;
  const activeSelected =
    selected && mappableVendors.some((v) => v.sessionId === selected.sessionId)
      ? selected
      : mappableVendors[0] || null;

  if (mappableVendors.length === 0) {
    return (
      <div
        data-testid="ambulantes-map-empty"
        className="mt-5 rounded-2xl border border-white/10 bg-white/[0.04] p-8 flex flex-col items-center text-center"
      >
        <ShoppingBag size={40} className="text-white/30" />
        <p className="font-display text-[16px] font-bold text-white mt-3">{emptyTitle}</p>
        <p className="font-sans text-[13px] text-white/55 mt-1 max-w-xs">{emptySubtitle}</p>
      </div>
    );
  }

  return (
    <div data-testid="ambulantes-live-map" className="mt-4 space-y-3">
      <div className="relative w-full h-[360px] rounded-2xl overflow-hidden border border-emerald-500/30 shadow-xl">
        <UBTMap
          center={
            activeSelected && activeSelected.lat !== null && activeSelected.lng !== null
              ? { lat: activeSelected.lat, lng: activeSelected.lng }
              : safeCenter
          }
          zoom={14}
          height="100%"
        >
          {mappableVendors.map((vendor) => {
            const isActive = activeSelected?.sessionId === vendor.sessionId;
            return (
              <AdvancedMarker
                key={vendor.sessionId}
                position={{ lat: vendor.lat!, lng: vendor.lng! }}
                onClick={() => setSelected(vendor)}
              >
                <button
                  type="button"
                  data-testid={`ambulante-map-pin-${vendor.sessionId}`}
                  onClick={() => setSelected(vendor)}
                  className={`flex items-center justify-center rounded-full border-2 cursor-pointer transition-transform ${
                    isActive
                      ? "w-11 h-11 bg-[#00E676] border-white scale-110 shadow-[0_0_18px_rgba(0,230,118,0.65)]"
                      : "w-9 h-9 bg-[#09090B] border-[#00E676] shadow-lg"
                  }`}
                  title={vendor.nome}
                >
                  <span className="text-lg leading-none">{vendor.emoji || "🛍️"}</span>
                </button>
              </AdvancedMarker>
            );
          })}
        </UBTMap>
      </div>

      {activeSelected && (
        <div
          data-testid="ambulantes-map-preview-card"
          className="rounded-2xl bg-[#121215] border border-emerald-500/35 p-4 flex items-center justify-between gap-3 shadow-lg"
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="text-xl leading-none">{activeSelected.emoji || "🛍️"}</span>
              <h3 className="font-display text-[15px] font-bold text-white truncate m-0">
                {activeSelected.nome}
              </h3>
              {typeof activeSelected.rating === "number" && (
                <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-[#F5A623] shrink-0">
                  <Star size={11} fill="#F5A623" color="#F5A623" />
                  {activeSelected.rating.toFixed(1)}
                </span>
              )}
            </div>
            <p className="font-sans text-[12px] text-zinc-400 mt-1 flex items-center gap-1 truncate m-0">
              <MapPin size={12} className="text-[#00E676] shrink-0" />
              <span className="truncate">
                {[activeSelected.praiaReferencia, activeSelected.pontoReferencia]
                  .filter(Boolean)
                  .join(" • ") || "Ubatuba, SP"}
              </span>
            </p>
            <div className="flex items-center gap-2 mt-1.5 text-[11px] text-zinc-400">
              <span className="text-[#00E676] font-semibold">
                {formatDeliveryFeeLabel(activeSelected.deliveryFee)}
              </span>
              {activeSelected.distanceKm !== undefined &&
                activeSelected.distanceKm !== null && (
                  <span>• {formatDistanceLabel(activeSelected.distanceKm)}</span>
                )}
              {typeof activeSelected.itensDisponiveis === "number" && (
                <span>• {activeSelected.itensDisponiveis} itens</span>
              )}
            </div>
          </div>

          <button
            type="button"
            data-testid="ambulantes-map-open-catalog-btn"
            onClick={() => onOpenVendor(activeSelected.sessionId)}
            className="px-3.5 py-2.5 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] font-display text-xs font-extrabold uppercase tracking-wider inline-flex items-center gap-1 cursor-pointer border-0 shrink-0"
          >
            <span>Cardápio</span>
            <ChevronRight size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
