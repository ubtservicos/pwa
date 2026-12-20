import { useCallback, useEffect, useMemo, useState } from "react";
import { AdvancedMarker } from "@vis.gl/react-google-maps";
import {
  AlertTriangle,
  Anchor,
  Compass,
  Loader2,
  MapPin,
  Package,
  Radio,
  RefreshCw,
  Ship,
  Users,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import UBTMap, { UBATUBA_CENTER, isValidLatLng } from "@/components/UBTMap";
import {
  BARCO_MODALIDADE_ATIVA_LABELS,
  BARCO_TIPO_SERVICO_LABELS,
  UBATUBA_BOARDING_POINTS,
  formatBoatGpsStatus,
  getBoatTypeEmoji,
  getBoatTypeLabel,
  type BarcoEmbarcacaoRow,
  type BarcoReservaRow,
} from "@/lib/barcosCatalog";

interface BoatMapRow extends BarcoEmbarcacaoRow {
  captain_name?: string | null;
}

type MapFilterKey = "all_online" | "passeio" | "taxi_boat" | "encomenda" | "pieres";

const UBATUBA_COAST_CENTER = { lat: -23.455, lng: -45.065 };

export default function AdminBarcosMapaPage() {
  const [boats, setBoats] = useState<BoatMapRow[]>([]);
  const [todayBookings, setTodayBookings] = useState<BarcoReservaRow[]>([]);
  const [selectedBoat, setSelectedBoat] = useState<BoatMapRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [activeFilter, setActiveFilter] = useState<MapFilterKey>("all_online");
  const [showPiers, setShowPiers] = useState(true);

  const fetchData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const todayIso = new Date().toISOString().slice(0, 10);
      const [boatsRes, bookingsRes] = await Promise.all([
        supabase
          .from("barco_embarcacoes")
          .select("*")
          .order("is_online", { ascending: false })
          .order("updated_at", { ascending: false }),
        supabase
          .from("barco_reservas")
          .select("*")
          .eq("data_agendada", todayIso)
          .in("status", ["confirmed", "waiting_min_passengers", "boarding", "in_progress"]),
      ]);

      const rawBoats = Array.isArray(boatsRes.data)
        ? (boatsRes.data as unknown as BarcoEmbarcacaoRow[])
        : [];
      const capIds = Array.from(new Set(rawBoats.map((b) => b.prestador_id).filter(Boolean)));
      const capNames = new Map<string, string>();
      if (capIds.length > 0) {
        try {
          const uRes = await supabase
            .from("usuarios")
            .select("id, nome, email")
            .in("id", capIds);
          if (Array.isArray(uRes.data)) {
            for (const u of uRes.data as any[]) {
              capNames.set(String(u.id), u.nome || u.email?.split("@")[0] || "Comandante");
            }
          }
        } catch {
          // fallback silencioso
        }
      }

      const enriched: BoatMapRow[] = rawBoats.map((b) => ({
        ...b,
        captain_name: capNames.get(b.prestador_id) || "Comandante UBT",
      }));
      setBoats(enriched);
      setTodayBookings(
        Array.isArray(bookingsRes.data) ? (bookingsRes.data as unknown as BarcoReservaRow[]) : [],
      );

      // Mantém drawer sincronizado no Realtime
      setSelectedBoat((prev) => (prev ? enriched.find((b) => b.id === prev.id) ?? prev : null));
    } catch {
      // erro silencioso para não quebrar polling/realtime
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchData(false);

    if (typeof (supabase as any).channel !== "function") {
      return;
    }

    const chBoats = supabase
      .channel("admin-barcos-mapa-embarcacoes")
      .on("postgres_changes", { event: "*", schema: "public", table: "barco_embarcacoes" }, () => {
        void fetchData(true);
      })
      .subscribe();

    const chBookings = supabase
      .channel("admin-barcos-mapa-reservas")
      .on("postgres_changes", { event: "*", schema: "public", table: "barco_reservas" }, () => {
        void fetchData(true);
      })
      .subscribe();

    return () => {
      if (typeof (supabase as any).removeChannel === "function") {
        supabase.removeChannel(chBoats);
        supabase.removeChannel(chBookings);
      }
    };
  }, [fetchData]);

  // Ticker 1s para atualizar idade do último sinal GPS e alerta > 2 min
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const onlineBoats = useMemo(
    () => boats.filter((b) => Boolean(b.is_online)),
    [boats],
  );

  const visibleBoats = useMemo(() => {
    if (activeFilter === "pieres") return onlineBoats;
    if (activeFilter === "all_online") return onlineBoats;
    return onlineBoats.filter(
      (b) =>
        b.modalidade_ativa === activeFilter ||
        (activeFilter === "passeio" && b.aceita_passeio) ||
        (activeFilter === "taxi_boat" && b.aceita_taxi_boat) ||
        (activeFilter === "encomenda" && b.aceita_encomenda),
    );
  }, [onlineBoats, activeFilter]);

  const selectedGps = useMemo(
    () =>
      selectedBoat
        ? formatBoatGpsStatus(selectedBoat.gps_updated_at, selectedBoat.is_online, nowMs)
        : null,
    [selectedBoat, nowMs],
  );

  return (
    <div
      data-testid="admin-barcos-mapa-page"
      className="min-h-full bg-[#09090B] text-white font-sans p-4 sm:p-6 lg:p-8 space-y-5 max-w-7xl mx-auto"
    >
      {/* Header Ao Vivo */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[#09090B] border border-[#00E676]/35 flex items-center justify-center text-[#00E676] shrink-0">
            <MapPin size={24} />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="font-sans text-xl font-bold text-white m-0">
                Barcos — Mapa Operacional Ao Vivo
              </h1>
              <span
                data-testid="admin-barcos-mapa-live-badge"
                className="px-2.5 py-0.5 rounded-full bg-[#00E676]/15 border border-[#00E676]/40 text-[10px] font-extrabold text-[#00E676] inline-flex items-center gap-1"
              >
                <Radio size={11} className="animate-pulse" />
                Ao vivo
              </span>
            </div>
            <p className="text-xs text-zinc-400 mt-1 m-0">
              {onlineBoats.length} embarcação(ões) online · {todayBookings.length} serviço(s) ativo(s)
              hoje na costa de Ubatuba.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void fetchData(false)}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#09090B] border border-zinc-800 text-xs font-bold text-zinc-200 cursor-pointer self-start md:self-auto"
        >
          <RefreshCw
            size={14}
            className={loading ? "animate-spin text-[#00E676]" : "text-[#00E676]"}
          />
          <span>Atualizar</span>
        </button>
      </div>

      {/* Filtros Rápidos no Mapa */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { key: "all_online", label: `Todas Online (${onlineBoats.length})` },
            { key: "passeio", label: "Passeios" },
            { key: "taxi_boat", label: "Táxi Boat" },
            { key: "encomenda", label: "Encomendas" },
          ] as const
        ).map((f) => (
          <button
            key={f.key}
            type="button"
            data-testid={`admin-barcos-map-filter-${f.key}`}
            onClick={() => setActiveFilter(f.key)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold border cursor-pointer transition ${
              activeFilter === f.key
                ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                : "bg-[#121215] text-zinc-300 border-zinc-800"
            }`}
          >
            {f.label}
          </button>
        ))}

        <button
          type="button"
          data-testid="admin-barcos-map-filter-pieres"
          aria-pressed={showPiers}
          onClick={() => setShowPiers((v) => !v)}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold border cursor-pointer transition inline-flex items-center gap-1 ${
            showPiers
              ? "bg-amber-400 text-zinc-950 border-amber-300"
              : "bg-[#121215] text-zinc-400 border-zinc-800"
          }`}
        >
          <Anchor size={12} />
          <span>Píeres ({UBATUBA_BOARDING_POINTS.length})</span>
        </button>
      </div>

      {/* Grid Mapa + Lista Lateral / Drawer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 rounded-2xl bg-[#121215] border border-zinc-800 overflow-hidden relative min-h-[420px]">
          {loading ? (
            <div className="h-[420px] flex items-center justify-center gap-2 text-xs text-zinc-400">
              <Loader2 size={16} className="animate-spin text-[#00E676]" />
              <span>Carregando mapa operacional...</span>
            </div>
          ) : (
            <div className="h-[460px] w-full">
              <UBTMap
                defaultCenter={UBATUBA_COAST_CENTER || UBATUBA_CENTER}
                defaultZoom={11}
                style={{ width: "100%", height: "100%" }}
              >
                {/* Píeres / Pontos de Embarque */}
                {showPiers &&
                  UBATUBA_BOARDING_POINTS.map((pier) => (
                    <AdvancedMarker
                      key={pier.id}
                      position={{ lat: pier.lat, lng: pier.lng }}
                      title={pier.nome}
                    >
                      <div className="px-2 py-1 rounded-lg bg-[#09090B]/90 border border-amber-400/60 text-amber-300 text-[10px] font-bold shadow-lg whitespace-nowrap">
                        ⚓ {pier.nome}
                      </div>
                    </AdvancedMarker>
                  ))}

                {/* Embarcações Online */}
                {visibleBoats
                  .filter((b) => isValidLatLng(b.lat, b.lng))
                  .map((boat) => {
                    const gps = formatBoatGpsStatus(boat.gps_updated_at, boat.is_online, nowMs);
                    const badgeColor =
                      gps.isStale
                        ? "bg-rose-500 border-rose-300 text-white"
                        : boat.modalidade_ativa === "taxi_boat"
                          ? "bg-sky-400 border-sky-200 text-zinc-950"
                          : boat.modalidade_ativa === "encomenda"
                            ? "bg-amber-400 border-amber-200 text-zinc-950"
                            : "bg-[#00E676] border-emerald-200 text-[#09090B]";
                    return (
                      <AdvancedMarker
                        key={boat.id}
                        position={{ lat: Number(boat.lat), lng: Number(boat.lng) }}
                        onClick={() => setSelectedBoat(boat)}
                      >
                        <button
                          type="button"
                          data-testid={`admin-barco-map-pin-${boat.id}`}
                          className={`px-2.5 py-1 rounded-full border-2 text-[11px] font-extrabold shadow-xl cursor-pointer whitespace-nowrap ${badgeColor}`}
                        >
                          {getBoatTypeEmoji(boat.tipo_embarcacao)} {boat.nome_embarcacao}
                        </button>
                      </AdvancedMarker>
                    );
                  })}

                {/* Reservas / Chamados Ativos de Hoje */}
                {todayBookings
                  .filter((r) => isValidLatLng(r.origem_lat, r.origem_lng))
                  .map((r) => (
                    <AdvancedMarker
                      key={r.id}
                      position={{ lat: Number(r.origem_lat), lng: Number(r.origem_lng) }}
                    >
                      <div className="px-2 py-0.5 rounded-md bg-purple-500/90 border border-purple-200 text-[10px] font-bold text-white shadow">
                        {r.codigo_curto || BARCO_TIPO_SERVICO_LABELS[r.tipo_servico]}
                      </div>
                    </AdvancedMarker>
                  ))}
              </UBTMap>
            </div>
          )}
        </div>

        {/* Painel Lateral: Lista de Embarcações Online + Detalhe / Telemetria GPS */}
        <div className="lg:col-span-4 space-y-3">
          {selectedBoat && selectedGps && (
            <div
              data-testid="admin-barco-selected-drawer"
              className="rounded-2xl bg-[#121215] border border-[#00E676]/45 p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[10px] font-bold uppercase text-zinc-400">
                    {getBoatTypeEmoji(selectedBoat.tipo_embarcacao)}{" "}
                    {getBoatTypeLabel(selectedBoat.tipo_embarcacao)}
                  </span>
                  <h2 className="font-sans text-base font-extrabold text-white m-0">
                    {selectedBoat.nome_embarcacao}
                  </h2>
                  <p className="text-xs text-zinc-400 m-0">
                    Comandante: <strong className="text-white">{selectedBoat.captain_name}</strong>
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Fechar detalhes"
                  onClick={() => setSelectedBoat(null)}
                  className="w-7 h-7 rounded-lg bg-[#09090B] border border-zinc-800 text-zinc-400 flex items-center justify-center cursor-pointer"
                >
                  <X size={13} />
                </button>
              </div>

              <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400">Modalidade ativa</span>
                  <strong className="text-sky-300">
                    {selectedBoat.modalidade_ativa
                      ? BARCO_MODALIDADE_ATIVA_LABELS[selectedBoat.modalidade_ativa]
                      : "Disponível"}
                  </strong>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400">Lotação</span>
                  <strong className="font-mono text-white inline-flex items-center gap-1">
                    <Users size={11} className="text-[#00E676]" />
                    {selectedBoat.capacidade_min_passageiros}–{selectedBoat.capacidade_max_passageiros}{" "}
                    pax
                  </strong>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400">Último sinal GPS</span>
                  <strong
                    data-testid="admin-barco-drawer-gps-age"
                    className={`font-mono ${selectedGps.isStale ? "text-rose-300" : "text-[#00E676]"}`}
                  >
                    {selectedGps.relativeLabel}
                  </strong>
                </div>
              </div>

              {selectedGps.isStale && (
                <div
                  data-testid="admin-barco-gps-stale-badge"
                  className="rounded-xl bg-rose-500/15 border border-rose-500/45 px-3 py-2 text-xs font-extrabold text-rose-200 flex items-center gap-2"
                >
                  <AlertTriangle size={14} className="shrink-0" />
                  <span>Sinal GPS parado (&gt;2 min)</span>
                </div>
              )}
            </div>
          )}

          {/* Lista clicável das embarcações online */}
          <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-2.5">
            <h3 className="font-sans text-xs font-extrabold uppercase tracking-wider text-zinc-400 m-0 flex items-center gap-1.5">
              <Ship size={13} className="text-[#00E676]" />
              <span>Embarcações Online ({visibleBoats.length})</span>
            </h3>

            {visibleBoats.length === 0 ? (
              <p className="text-xs text-zinc-500 m-0 py-4 text-center">
                Nenhuma embarcação online para este filtro.
              </p>
            ) : (
              <div className="space-y-2 max-h-[340px] overflow-y-auto no-scrollbar">
                {visibleBoats.map((boat) => {
                  const gps = formatBoatGpsStatus(boat.gps_updated_at, boat.is_online, nowMs);
                  const isSelected = selectedBoat?.id === boat.id;
                  return (
                    <button
                      key={boat.id}
                      type="button"
                      data-testid={`admin-barco-list-item-${boat.id}`}
                      onClick={() => setSelectedBoat(boat)}
                      className={`w-full text-left rounded-xl border p-3 space-y-1 cursor-pointer transition ${
                        isSelected
                          ? "bg-[#00E676]/10 border-[#00E676]"
                          : "bg-[#09090B] border-zinc-800 hover:border-zinc-600"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-white truncate">
                          {getBoatTypeEmoji(boat.tipo_embarcacao)} {boat.nome_embarcacao}
                        </span>
                        <span
                          className={`text-[10px] font-mono font-bold shrink-0 ${
                            gps.isStale ? "text-rose-300" : "text-[#00E676]"
                          }`}
                        >
                          {gps.relativeLabel}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-zinc-400">
                        <span className="truncate">{boat.captain_name}</span>
                        <span className="inline-flex items-center gap-1 shrink-0">
                          {boat.modalidade_ativa === "passeio" ? (
                            <Compass size={10} className="text-[#00E676]" />
                          ) : boat.modalidade_ativa === "encomenda" ? (
                            <Package size={10} className="text-amber-300" />
                          ) : (
                            <Ship size={10} className="text-sky-300" />
                          )}
                          {boat.modalidade_ativa
                            ? BARCO_MODALIDADE_ATIVA_LABELS[boat.modalidade_ativa]
                            : "Disponível"}
                        </span>
                      </div>
                      {gps.isStale && (
                        <div className="text-[10px] font-bold text-rose-300">
                          ⚠ Sinal GPS parado (&gt;2 min)
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
