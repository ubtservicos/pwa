import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AdvancedMarker } from "@vis.gl/react-google-maps";
import {
  ArrowLeft,
  Clock,
  List,
  Loader2,
  Map as MapIcon,
  MapPin,
  Navigation,
  RefreshCw,
  Search,
  Star,
  Store,
  Truck,
  Wine,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useFounderTestMode } from "@/lib/testModeAccess";
import { FounderStorefrontTestToggle, StoreTestBadge } from "@/components/common/TestModeControls";
import { UBTMap, UBATUBA_CENTER, isValidLatLng } from "@/components/UBTMap";
import { formatBrl, resolveEffectiveAdegaPrice } from "@/lib/adegasCatalog";
import {
  calculateDistanceKm,
  formatAdegaAddress,
  formatDistanceKm,
  type AdegaStoreSummary,
} from "@/lib/adegaCart";

type DistanceLimit = 2 | 5 | 10 | 20 | "all";

const DISTANCE_OPTIONS: Array<{ value: DistanceLimit; label: string }> = [
  { value: 2, label: "Até 2 km" },
  { value: 5, label: "Até 5 km" },
  { value: 10, label: "Até 10 km" },
  { value: 20, label: "Até 20 km" },
  { value: "all", label: "Todas" },
];

interface AdegaWithDistance extends AdegaStoreSummary {
  distanceKm: number | null;
}

export default function AdegasDiscoveryPage() {
  const navigate = useNavigate();
  const currentUser = useCurrentUser();
  const { canToggleTestMode, toggleEnabled, showTestRecords, toggleShowTestRecords } =
    useFounderTestMode(currentUser?.email);

  const [stores, setStores] = useState<AdegaStoreSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<"list" | "map">("list");
  const [distanceLimit, setDistanceLimit] = useState<DistanceLimit>("all");
  const [onlyDelivery, setOnlyDelivery] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedMapStoreId, setSelectedMapStoreId] = useState<string | null>(null);

  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number }>({
    lat: UBATUBA_CENTER.lat,
    lng: UBATUBA_CENTER.lng,
  });
  const [hasGpsFix, setHasGpsFix] = useState(false);

  const requestUserLocation = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        if (isValidLatLng(latitude, longitude)) {
          setUserCoords({ lat: latitude, lng: longitude });
          setHasGpsFix(true);
        }
      },
      () => {
        // Mantém fallback Ubatuba Centro sem quebrar
      },
      { enableHighAccuracy: false, timeout: 6000, maximumAge: 60000 },
    );
  }, []);

  const fetchStores = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const { data, error } = await supabase
        .from("prestador_adega")
        .select(
          "user_id, nome_fantasia, rua, numero, bairro, cidade, latitude, longitude, online, aceita_entrega, aceita_retirada, taxa_entrega, aviso_frete_ativo, horario_funcionamento, tempo_medio_preparo_min, avaliacao_media, total_avaliacoes, is_teste",
        )
        .eq("kyc_status", "approved")
        .eq("online", true)
        .order("nome_fantasia", { ascending: true });

      if (error) throw error;

      const rawRows = Array.isArray(data) ? data : [];
      const storeIds = rawRows.map((r: any) => String(r.user_id)).filter(Boolean);

      // Calcula dinamicamente a faixa de preços efetivos (considerando promoções) por adega
      const priceRangeByStore = new Map<string, { min: number; max: number }>();
      if (storeIds.length > 0) {
        try {
          const { data: cfgRows } = await supabase
            .from("prestador_adega_cardapio_config")
            .select("prestador_id, preco_venda, em_promocao, preco_promocional")
            .in("prestador_id", storeIds)
            .eq("ativo", true)
            .eq("em_estoque", true);

          const activeCfgs = Array.isArray(cfgRows) ? cfgRows : [];
          for (const cfg of activeCfgs) {
            const pid = String(cfg.prestador_id || "");
            if (!pid) continue;
            const effective = resolveEffectiveAdegaPrice(
              Number(cfg.preco_venda || 0),
              Boolean(cfg.em_promocao),
              cfg.preco_promocional ?? null,
            );
            if (!Number.isFinite(effective) || effective <= 0) continue;
            const cur = priceRangeByStore.get(pid);
            if (!cur) {
              priceRangeByStore.set(pid, { min: effective, max: effective });
            } else {
              cur.min = Math.min(cur.min, effective);
              cur.max = Math.max(cur.max, effective);
            }
          }
        } catch {
          // fallback silencioso se mock/RLS não expuser cardápio
        }
      }

      const normalized: AdegaStoreSummary[] = rawRows.map((row: any) => {
        const uid = String(row.user_id);
        const range = priceRangeByStore.get(uid);
        const rawRating =
          row.avaliacao_media !== null && row.avaliacao_media !== undefined
            ? Number(row.avaliacao_media)
            : null;
        return {
          user_id: uid,
          nome_fantasia: String(row.nome_fantasia || "Adega Parceira UBT"),
          rua: row.rua ?? null,
          numero: row.numero ?? null,
          bairro: row.bairro ?? null,
          cidade: row.cidade ?? "Ubatuba",
          latitude:
            typeof row.latitude === "number" ? row.latitude : row.latitude ? Number(row.latitude) : null,
          longitude:
            typeof row.longitude === "number" ? row.longitude : row.longitude ? Number(row.longitude) : null,
          online: Boolean(row.online),
          aceita_entrega: row.aceita_entrega !== false,
          aceita_retirada: row.aceita_retirada !== false,
          taxa_entrega: Number(row.taxa_entrega || 0),
          aviso_frete_ativo: row.aviso_frete_ativo !== false,
          horario_funcionamento: row.horario_funcionamento ?? null,
          tempo_medio_preparo_min: Number(row.tempo_medio_preparo_min || 25),
          avaliacao_media: rawRating !== null && Number.isFinite(rawRating) ? rawRating : null,
          total_avaliacoes: Number(row.total_avaliacoes || 0),
          priceMin: range ? range.min : null,
          priceMax: range ? range.max : null,
          is_teste: Boolean(row.is_teste),
        };
      });

      setStores(normalized);
    } catch (err: any) {
      setErrorMsg(err?.message || "Não foi possível carregar as adegas abertas no momento.");
      setStores([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    requestUserLocation();
    void fetchStores();
  }, [requestUserLocation, fetchStores]);

  const testStoresCount = useMemo(
    () => stores.filter((s) => Boolean(s.is_teste)).length,
    [stores],
  );

  const filteredStores = useMemo<AdegaWithDistance[]>(() => {
    const q = searchTerm.trim().toLowerCase();
    return stores
      .filter((s) => showTestRecords || !s.is_teste)
      .map((s) => {
        const hasCoords = isValidLatLng(s.latitude, s.longitude);
        const distanceKm = hasCoords
          ? calculateDistanceKm(userCoords.lat, userCoords.lng, s.latitude!, s.longitude!)
          : null;
        return { ...s, distanceKm };
      })
      .filter((s) => {
        if (onlyDelivery && !s.aceita_entrega) return false;
        if (distanceLimit !== "all") {
          if (s.distanceKm === null || s.distanceKm > distanceLimit) return false;
        }
        if (q) {
          const hay = `${s.nome_fantasia} ${s.bairro || ""} ${s.rua || ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.distanceKm !== null && b.distanceKm !== null) {
          return a.distanceKm - b.distanceKm;
        }
        if (a.distanceKm !== null) return -1;
        if (b.distanceKm !== null) return 1;
        return a.nome_fantasia.localeCompare(b.nome_fantasia, "pt-BR");
      });
  }, [stores, showTestRecords, userCoords, onlyDelivery, distanceLimit, searchTerm]);

  const selectedMapStore = useMemo(
    () => filteredStores.find((s) => s.user_id === selectedMapStoreId) || filteredStores[0] || null,
    [filteredStores, selectedMapStoreId],
  );

  return (
    <div
      data-testid="adegas-discovery-page"
      className="min-h-dvh overflow-y-auto bg-[#09090B] text-white font-sans px-5 pt-5 pb-32 pb-[calc(8rem+env(safe-area-inset-bottom))]"
    >
      <div className="max-w-xl mx-auto space-y-5">
        {/* Header */}
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Voltar"
              onClick={() => navigate("/app/home")}
              className="w-10 h-10 rounded-full bg-[#121215] border border-zinc-800 flex items-center justify-center text-white cursor-pointer shrink-0"
            >
              <ArrowLeft size={18} />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Wine size={16} className="text-[#00E676] shrink-0" />
                <h1 className="font-sans text-lg font-bold text-white m-0 truncate">
                  Adegas em Ubatuba
                </h1>
              </div>
              {hasGpsFix ? (
                <p className="text-xs text-zinc-400 m-0 flex items-center gap-1">
                  <Navigation size={11} className="text-[#00E676]" />
                  <span>Ordenado pela sua localização</span>
                </p>
              ) : (
                <button
                  type="button"
                  data-testid="adegas-activate-gps-btn"
                  onClick={requestUserLocation}
                  className="text-xs text-emerald-300 hover:text-emerald-200 m-0 p-0 bg-transparent border-0 flex items-center gap-1 cursor-pointer font-semibold"
                >
                  <Navigation size={11} className="text-[#00E676]" />
                  <span>Ative o GPS para ver a distância</span>
                </button>
              )}
            </div>
          </div>

          <button
            type="button"
            aria-label="Atualizar adegas"
            onClick={() => void fetchStores()}
            className="w-10 h-10 rounded-full bg-[#121215] border border-zinc-800 flex items-center justify-center text-zinc-300 cursor-pointer shrink-0"
          >
            <RefreshCw size={16} className={loading ? "animate-spin text-[#00E676]" : ""} />
          </button>
        </header>

        <FounderStorefrontTestToggle
          visible={canToggleTestMode}
          enabled={toggleEnabled}
          onToggle={toggleShowTestRecords}
          label="Modo Teste: Mostrar lojas de teste"
          testCount={testStoresCount}
        />

        {/* Barra de busca + Toggle Lista / Mapa */}
        <div className="space-y-3">
          <div className="relative">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar adega ou bairro..."
              className="w-full pl-10 pr-4 py-3 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm text-white placeholder:text-zinc-500 outline-none"
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            {/* Switch Lista / Mapa */}
            <div className="inline-flex rounded-xl p-1 bg-[#121215] border border-zinc-800">
              <button
                type="button"
                data-testid="adegas-view-list-btn"
                onClick={() => setViewMode("list")}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border-0 inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  viewMode === "list"
                    ? "bg-[#00E676] text-[#09090B]"
                    : "bg-transparent text-zinc-400 hover:text-white"
                }`}
              >
                <List size={14} />
                <span>Lista</span>
              </button>
              <button
                type="button"
                data-testid="adegas-view-map-btn"
                onClick={() => setViewMode("map")}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border-0 inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  viewMode === "map"
                    ? "bg-[#00E676] text-[#09090B]"
                    : "bg-transparent text-zinc-400 hover:text-white"
                }`}
              >
                <MapIcon size={14} />
                <span>Mapa</span>
              </button>
            </div>

            {/* Toggle Somente Entrega */}
            <button
              type="button"
              role="switch"
              aria-checked={onlyDelivery}
              data-testid="adegas-only-delivery-toggle"
              onClick={() => setOnlyDelivery((prev) => !prev)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-colors border ${
                onlyDelivery
                  ? "bg-[#00E676]/15 border-[#00E676] text-[#00E676]"
                  : "bg-[#121215] border-zinc-800 text-zinc-300 hover:border-zinc-700"
              }`}
            >
              <Truck size={14} />
              <span>Somente entrega</span>
            </button>
          </div>

          {/* Filtro de Distância sem scrollbar feia */}
          <div
            data-testid="adegas-distance-row"
            className="flex items-center gap-2 overflow-x-auto no-scrollbar scrollbar-none pb-1"
          >
            {DISTANCE_OPTIONS.map((opt) => {
              const active = distanceLimit === opt.value;
              return (
                <button
                  key={String(opt.value)}
                  type="button"
                  data-testid={`adegas-distance-${opt.value}`}
                  onClick={() => setDistanceLimit(opt.value)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                    active
                      ? "bg-[#00E676] border-[#00E676] text-[#09090B]"
                      : "bg-[#121215] border-zinc-800 text-zinc-400 hover:text-white"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-xl px-4 py-3 bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}

        {loading ? (
          <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-8 flex items-center justify-center gap-2 text-sm text-zinc-400">
            <Loader2 size={18} className="animate-spin text-[#00E676]" />
            <span>Buscando adegas abertas...</span>
          </div>
        ) : filteredStores.length === 0 ? (
          <div
            data-testid="adegas-empty-state"
            className="rounded-2xl bg-[#121215] border border-zinc-800 p-8 text-center space-y-2.5"
          >
            <div className="w-12 h-12 rounded-2xl bg-zinc-900 border border-zinc-800 mx-auto flex items-center justify-center text-zinc-500">
              <Wine size={22} />
            </div>
            <h2 className="text-base font-bold text-white m-0">
              Nenhuma adega aberta para os filtros selecionados
            </h2>
            <p className="text-xs text-zinc-400 m-0 max-w-xs mx-auto leading-relaxed">
              {onlyDelivery || distanceLimit !== "all" || searchTerm.trim()
                ? "Tente ampliar o raio de distância ou desativar o filtro 'Somente entrega'."
                : "No momento não há adegas online em Ubatuba. Volte em instantes ou atualize a lista."}
            </p>
            {(onlyDelivery || distanceLimit !== "all" || searchTerm.trim()) && (
              <button
                type="button"
                onClick={() => {
                  setOnlyDelivery(false);
                  setDistanceLimit("all");
                  setSearchTerm("");
                }}
                className="mt-2 px-4 py-2 rounded-xl bg-[#00E676] text-[#09090B] text-xs font-extrabold border-0 cursor-pointer"
              >
                Limpar filtros
              </button>
            )}
          </div>
        ) : viewMode === "map" ? (
          <div data-testid="adegas-map-view" className="space-y-4">
            <div className="rounded-2xl overflow-hidden border border-zinc-800">
              <UBTMap
                center={[userCoords.lat, userCoords.lng]}
                zoom={13}
                style={{ width: "100%", height: "360px" }}
              >
                {filteredStores
                  .filter((s) => isValidLatLng(s.latitude, s.longitude))
                  .map((store) => {
                    const isSelected = selectedMapStore?.user_id === store.user_id;
                    return (
                      <AdvancedMarker
                        key={store.user_id}
                        position={{ lat: store.latitude!, lng: store.longitude! }}
                        onClick={() => setSelectedMapStoreId(store.user_id)}
                      >
                        <div
                          className={`px-2.5 py-1.5 rounded-full text-[11px] font-extrabold shadow-lg border flex items-center gap-1 cursor-pointer ${
                            isSelected
                              ? "bg-[#00E676] text-[#09090B] border-white scale-105"
                              : "bg-[#121215] text-white border-[#00E676]/60"
                          }`}
                        >
                          <Wine size={12} />
                          <span className="max-w-[110px] truncate">{store.nome_fantasia}</span>
                        </div>
                      </AdvancedMarker>
                    );
                  })}
              </UBTMap>
            </div>

            {selectedMapStore && (
              <div
                data-testid="adegas-map-selected-card"
                className="rounded-2xl bg-[#121215] border border-[#00E676]/40 p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-base font-bold text-white m-0 truncate">
                        {selectedMapStore.nome_fantasia}
                      </h3>
                      <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/35 text-[11px] font-extrabold text-amber-300 inline-flex items-center gap-1 shrink-0">
                        <Star size={11} className="fill-amber-400 text-amber-400" />
                        {selectedMapStore.total_avaliacoes &&
                        selectedMapStore.total_avaliacoes > 0 &&
                        selectedMapStore.avaliacao_media &&
                        selectedMapStore.avaliacao_media > 0
                          ? `${selectedMapStore.avaliacao_media.toFixed(1).replace(".", ",")} (${selectedMapStore.total_avaliacoes})`
                          : "Novo"}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400 m-0 mt-0.5 flex items-center gap-1">
                      <MapPin size={12} className="text-[#00E676] shrink-0" />
                      <span className="truncate">{formatAdegaAddress(selectedMapStore)}</span>
                    </p>
                  </div>
                  {selectedMapStore.distanceKm !== null && (
                    <span className="px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-[11px] font-mono text-[#00E676] shrink-0">
                      {formatDistanceKm(selectedMapStore.distanceKm)}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  {selectedMapStore.aceita_entrega && (
                    <span className="px-2.5 py-1 rounded-full bg-[#00E676]/15 border border-[#00E676]/35 text-[11px] font-bold text-[#00E676] inline-flex items-center gap-1">
                      <Truck size={12} />
                      Entrega ·{" "}
                      {selectedMapStore.taxa_entrega > 0
                        ? `Frete ${formatBrl(selectedMapStore.taxa_entrega)}`
                        : "Frete grátis"}
                    </span>
                  )}
                  {selectedMapStore.aceita_retirada && (
                    <span className="px-2.5 py-1 rounded-full bg-[#00E676]/15 border border-[#00E676]/35 text-[11px] font-bold text-[#00E676] inline-flex items-center gap-1">
                      <Store size={12} />
                      Retirada no balcão
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => navigate(`/app/adegas/${selectedMapStore.user_id}`)}
                  className="w-full py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-extrabold text-sm border-0 cursor-pointer"
                >
                  Ver Cardápio da Adega
                </button>
              </div>
            )}
          </div>
        ) : (
          <div data-testid="adegas-list-view" className="space-y-3">
            {filteredStores.map((store) => (
              <button
                key={store.user_id}
                type="button"
                data-testid={`adega-store-card-${store.user_id}`}
                onClick={() => navigate(`/app/adegas/${store.user_id}`)}
                className="w-full text-left rounded-2xl bg-[#121215] hover:bg-[#17171B] border border-zinc-800 hover:border-[#00E676]/45 p-4 space-y-3 cursor-pointer transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="w-2 h-2 rounded-full bg-[#00E676] shrink-0" />
                      <h2 className="text-base font-bold text-white m-0 truncate">
                        {store.nome_fantasia}
                      </h2>
                      {store.is_teste && <StoreTestBadge />}
                      <span
                        data-testid={`adega-store-rating-${store.user_id}`}
                        className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/35 text-[11px] font-extrabold text-amber-300 inline-flex items-center gap-1 shrink-0"
                      >
                        <Star size={11} className="fill-amber-400 text-amber-400" />
                        {store.total_avaliacoes &&
                        store.total_avaliacoes > 0 &&
                        store.avaliacao_media &&
                        store.avaliacao_media > 0
                          ? `${store.avaliacao_media.toFixed(1).replace(".", ",")} (${store.total_avaliacoes})`
                          : "Novo"}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400 m-0 mt-1 flex items-center gap-1">
                      <MapPin size={12} className="text-zinc-500 shrink-0" />
                      <span className="truncate">{formatAdegaAddress(store)}</span>
                    </p>
                    {store.priceMin !== null &&
                      store.priceMin !== undefined &&
                      store.priceMax !== null &&
                      store.priceMax !== undefined && (
                        <p
                          data-testid={`adega-store-price-range-${store.user_id}`}
                          className="text-xs font-extrabold text-emerald-300 font-mono m-0 mt-1.5"
                        >
                          {store.priceMin === store.priceMax
                            ? `Itens: ${formatBrl(store.priceMin)}`
                            : `Itens: de ${formatBrl(store.priceMin)} a ${formatBrl(store.priceMax)}`}
                        </p>
                      )}
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    {store.distanceKm !== null && (
                      <span className="px-2.5 py-1 rounded-full bg-[#09090B] border border-zinc-800 text-[11px] font-mono text-[#00E676]">
                        {formatDistanceKm(store.distanceKm)}
                      </span>
                    )}
                    <span className="text-[11px] text-zinc-400 inline-flex items-center gap-1">
                      <Clock size={11} /> ~{store.tempo_medio_preparo_min || 25} min
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {store.aceita_entrega ? (
                    <span
                      data-testid={`adega-store-delivery-badge-${store.user_id}`}
                      className="px-2.5 py-1 rounded-full bg-[#00E676]/15 border border-[#00E676]/35 text-[11px] font-bold text-[#00E676] inline-flex items-center gap-1"
                    >
                      <Truck size={12} />
                      Entrega ·{" "}
                      {store.taxa_entrega > 0
                        ? `Frete ${formatBrl(store.taxa_entrega)}`
                        : "Frete grátis"}
                    </span>
                  ) : (
                    <span className="px-2.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-[11px] font-bold text-amber-300 inline-flex items-center gap-1">
                      <Store size={12} />
                      Somente Retirada no Local
                    </span>
                  )}

                  {store.aceita_entrega && store.aceita_retirada && (
                    <span
                      data-testid={`adega-store-pickup-badge-${store.user_id}`}
                      className="px-2.5 py-1 rounded-full bg-[#00E676]/15 border border-[#00E676]/35 text-[11px] font-bold text-[#00E676] inline-flex items-center gap-1"
                    >
                      <Store size={12} />
                      Retirada no balcão
                    </span>
                  )}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
