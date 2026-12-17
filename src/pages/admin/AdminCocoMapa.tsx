import { useState, useEffect, useMemo, useCallback } from "react";
import { MapPin, Truck, Layers, RefreshCw, X, AlertTriangle, CheckCircle2, Radio } from "lucide-react";
import { AdvancedMarker } from "@vis.gl/react-google-maps";
import { Card, Pill } from "@/components/admin/ui";
import { supabase } from "@/lib/supabase";
import UBTMap, { MapFlyTo, UBATUBA_CENTER, isValidLatLng } from "@/components/UBTMap";
import { CaminhaoMarker, ColetaMarker } from "@/lib/mapIcons";
import { getMaterial } from "@/mocks/cocoMateriais";
import { resolveCocoPontoPhotoUrl } from "@/utils/cocoStorage";
import {
  formatGpsRelativeAge,
  getSaoPauloDateParts,
  isTruckGpsStale,
} from "@/lib/cocoGpsInference";
import { formatDist, haversineKm } from "@/utils/geo";

type PointBucket = "aguardando" | "inferido" | "nao_coletado";

function classifyAdminMapPoint(p: any): PointBucket {
  if (p?.status === "nao_coletado" || Boolean(p?.nao_houve_coleta)) {
    return "nao_coletado";
  }
  if (p?.status === "coletado") {
    return "inferido";
  }
  return "aguardando";
}

export default function AdminCocoMapa() {
  const [pontos, setPontos] = useState<any[]>([]);
  const [caminhoes, setCaminhoes] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedPonto, setSelectedPonto] = useState<any | null>(null);
  const [selectedPontoPhotoUrl, setSelectedPontoPhotoUrl] = useState<string | null>(null);
  const [selectedCaminhao, setSelectedCaminhao] = useState<any | null>(null);
  const [mapCamera, setMapCamera] = useState<{ lat: number; lng: number; zoom: number } | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [filters, setFilters] = useState<{
    aguardando: boolean;
    inferido: boolean;
    nao_coletado: boolean;
  }>({
    aguardando: true,
    inferido: true,
    nao_coletado: true,
  });

  const fetchDados = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [{ data: dataCaminhoes }, { data: dataPontos }] = await Promise.all([
        supabase.from("coco_caminhoes").select("*").order("created_at", { ascending: false }),
        supabase
          .from("coco_pontos")
          .select("*")
          .in("status", ["aguardando", "confirmado", "nao_coletado", "coletado"])
          .order("created_at", { ascending: false }),
      ]);

      const nextCaminhoes = Array.isArray(dataCaminhoes) ? dataCaminhoes : [];
      const todaySp = getSaoPauloDateParts().dateKey;
      const nextPontos = (Array.isArray(dataPontos) ? dataPontos : []).filter((p: any) => {
        if (
          p.status === "aguardando" ||
          p.status === "confirmado" ||
          p.status === "nao_coletado" ||
          Boolean(p.nao_houve_coleta)
        ) {
          return true;
        }
        if (p.status === "coletado") {
          const refDate = p.coleta_inferida_at || p.coletado_at || p.created_at;
          if (!refDate) return Boolean(p.coleta_inferida);
          const dayKey = getSaoPauloDateParts(new Date(refDate)).dateKey;
          return dayKey === todaySp;
        }
        return false;
      });

      setCaminhoes(nextCaminhoes);
      setPontos(nextPontos);

      // Mantém o card/drawer aberto sempre sincronizado com os pings Realtime
      setSelectedCaminhao((prev) =>
        prev ? nextCaminhoes.find((c: any) => c.id === prev.id) ?? prev : null,
      );
      setSelectedPonto((prev) =>
        prev ? nextPontos.find((p: any) => p.id === prev.id) ?? prev : null,
      );
    } catch (e) {
      console.error("Erro ao carregar dados do mapa operacional:", e);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchDados(false);

    if (typeof (supabase as any).channel !== "function") {
      return;
    }

    const chTrucks = supabase
      .channel("admin-coco-mapa-caminhoes")
      .on("postgres_changes", { event: "*", schema: "public", table: "coco_caminhoes" }, () => {
        void fetchDados(true);
      })
      .subscribe();

    const chPontos = supabase
      .channel("admin-coco-mapa-pontos")
      .on("postgres_changes", { event: "*", schema: "public", table: "coco_pontos" }, () => {
        void fetchDados(true);
      })
      .subscribe();

    return () => {
      if (typeof (supabase as any).removeChannel === "function") {
        supabase.removeChannel(chTrucks);
        supabase.removeChannel(chPontos);
      }
    };
  }, [fetchDados]);

  // Ticker de 1s para atualizar "Último sinal GPS: há Xs" e detectar sinal parado (>2 min)
  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let active = true;
    if (!selectedPonto?.foto_url) {
      setSelectedPontoPhotoUrl(null);
      return;
    }
    resolveCocoPontoPhotoUrl(selectedPonto.foto_url).then((url) => {
      if (active) setSelectedPontoPhotoUrl(url);
    });
    return () => {
      active = false;
    };
  }, [selectedPonto?.id, selectedPonto?.foto_url]);

  const caminhoesOnline = useMemo(
    () => caminhoes.filter((c) => Boolean(c.is_online)),
    [caminhoes],
  );

  const countsByBucket = useMemo(() => {
    let aguardando = 0;
    let inferido = 0;
    let nao_coletado = 0;
    for (const p of pontos) {
      const b = classifyAdminMapPoint(p);
      if (b === "aguardando") aguardando++;
      else if (b === "inferido") inferido++;
      else nao_coletado++;
    }
    return { aguardando, inferido, nao_coletado };
  }, [pontos]);

  const awaitingPontos = useMemo(
    () => pontos.filter((p) => classifyAdminMapPoint(p) === "aguardando"),
    [pontos],
  );

  const visiblePontos = useMemo(
    () =>
      pontos.filter((p) => {
        const b = classifyAdminMapPoint(p);
        return filters[b];
      }),
    [pontos, filters],
  );

  const getNearestAwaitingDistance = useCallback(
    (truck: any): { distLabel: string; address: string } | null => {
      const tLat = Number(truck?.lat);
      const tLng = Number(truck?.lng);
      if (!isValidLatLng(tLat, tLng) || awaitingPontos.length === 0) return null;
      let minKm = Number.POSITIVE_INFINITY;
      let nearestAddr = "";
      for (const p of awaitingPontos) {
        const pLat = Number(p.lat);
        const pLng = Number(p.lng);
        if (!isValidLatLng(pLat, pLng)) continue;
        const km = haversineKm(tLat, tLng, pLat, pLng);
        if (km < minKm) {
          minKm = km;
          nearestAddr = p.address || "Ponto sem endereço";
        }
      }
      if (!Number.isFinite(minKm)) return null;
      return { distLabel: formatDist(minKm), address: nearestAddr };
    },
    [awaitingPontos],
  );

  const focusMap = (lat: any, lng: any, zoom = 16) => {
    const numLat = Number(lat);
    const numLng = Number(lng);
    if (isValidLatLng(numLat, numLng)) {
      setMapCamera({ lat: numLat, lng: numLng, zoom });
    }
  };

  const toggleFilter = (key: PointBucket) => {
    setFilters((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div style={{ maxWidth: 1200, margin: "0 auto", padding: "24px 20px" }}>
      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 24, flexWrap: "wrap", gap: 16 }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
            <div style={{ width: 36, height: 36, borderRadius: 10, background: "rgba(13,184,126,0.15)", display: "flex", alignItems: "center", justifyContent: "center", color: "#0DB87E" }}>
              <MapPin size={20} />
            </div>
            <h1 style={{ fontFamily: "Syne", fontSize: 24, fontWeight: 700, margin: 0, color: "var(--admin-text)" }}>
              Mapa Operacional &amp; Rotas (Tempo Real)
            </h1>
          </div>
          <p style={{ fontFamily: "DM Sans", fontSize: 14, color: "var(--admin-subtle)", margin: 0 }}>
            Monitoramento ao vivo dos caminhões em trânsito, coletas inferidas por GPS e alertas pós-18h em Ubatuba.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void fetchDados(false)}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            background: "var(--admin-surface)",
            color: "var(--admin-text)",
            border: "1px solid var(--admin-border)",
            borderRadius: 10,
            padding: "10px 16px",
            fontFamily: "DM Sans",
            fontWeight: 600,
            fontSize: 13,
            cursor: "pointer",
          }}
        >
          <RefreshCw size={15} className={loading ? "animate-spin" : ""} /> Atualizar Rotas
        </button>
      </div>

      {/* Resumo Rápido */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16, marginBottom: 16 }}>
        <Card style={{ padding: 18 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ width: 40, height: 40, borderRadius: 10, background: "rgba(13,184,126,0.15)", display: "flex", alignItems: "center", justifyContent: "center", color: "#0DB87E" }}>
              <Truck size={20} />
            </div>
            <div>
              <div style={{ fontSize: 12, color: "var(--admin-muted)", fontFamily: "DM Sans" }}>Caminhões Ativos</div>
              <div style={{ fontSize: 20, fontWeight: 700, color: "var(--admin-text)", fontFamily: "Syne" }}>
                {caminhoesOnline.length} / {caminhoes.length}
              </div>
            </div>
          </div>
        </Card>

        <Card style={{ padding: 18 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ width: 40, height: 40, borderRadius: 10, background: "rgba(43,110,232,0.15)", display: "flex", alignItems: "center", justifyContent: "center", color: "#2B6EE8" }}>
              <Layers size={20} />
            </div>
            <div>
              <div style={{ fontSize: 12, color: "var(--admin-muted)", fontFamily: "DM Sans" }}>Pontos de Descarte</div>
              <div style={{ fontSize: 20, fontWeight: 700, color: "var(--admin-text)", fontFamily: "Syne" }}>
                {countsByBucket.aguardando} aguardando
              </div>
            </div>
          </div>
        </Card>

        <Card style={{ padding: 18 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ width: 40, height: 40, borderRadius: 10, background: "rgba(0,230,118,0.15)", display: "flex", alignItems: "center", justifyContent: "center", color: "#00E676" }}>
              <CheckCircle2 size={20} />
            </div>
            <div>
              <div style={{ fontSize: 12, color: "var(--admin-muted)", fontFamily: "DM Sans" }}>Inferidos Hoje (GPS)</div>
              <div style={{ fontSize: 20, fontWeight: 700, color: "var(--admin-text)", fontFamily: "Syne" }}>
                {countsByBucket.inferido}
              </div>
            </div>
          </div>
        </Card>

        <Card style={{ padding: 18 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ width: 40, height: 40, borderRadius: 10, background: "rgba(239,68,68,0.16)", display: "flex", alignItems: "center", justifyContent: "center", color: "#EF4444" }}>
              <AlertTriangle size={20} />
            </div>
            <div>
              <div style={{ fontSize: 12, color: "var(--admin-muted)", fontFamily: "DM Sans" }}>Não Coletado (pós-18h)</div>
              <div style={{ fontSize: 20, fontWeight: 700, color: countsByBucket.nao_coletado > 0 ? "#EF4444" : "var(--admin-text)", fontFamily: "Syne" }}>
                {countsByBucket.nao_coletado}
              </div>
            </div>
          </div>
        </Card>
      </div>

      {/* Filtros / Toggles rápidos no mapa */}
      <div
        data-testid="mapa-point-filters"
        style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 16 }}
      >
        {(
          [
            {
              key: "aguardando" as const,
              testId: "mapa-filter-aguardando",
              label: `Aguardando (${countsByBucket.aguardando})`,
              activeBg: "rgba(245,158,11,0.18)",
              activeBorder: "#F59E0B",
              activeColor: "#FCD34D",
            },
            {
              key: "inferido" as const,
              testId: "mapa-filter-inferidos",
              label: `Inferidos hoje (${countsByBucket.inferido})`,
              activeBg: "rgba(0,230,118,0.16)",
              activeBorder: "#00E676",
              activeColor: "#00E676",
            },
            {
              key: "nao_coletado" as const,
              testId: "mapa-filter-nao-coletado",
              label: `Não coletado (${countsByBucket.nao_coletado})`,
              activeBg: "rgba(239,68,68,0.20)",
              activeBorder: "#EF4444",
              activeColor: "#FCA5A5",
            },
          ] as const
        ).map((chip) => {
          const on = filters[chip.key];
          return (
            <button
              key={chip.key}
              type="button"
              data-testid={chip.testId}
              aria-pressed={on}
              onClick={() => toggleFilter(chip.key)}
              style={{
                padding: "7px 13px",
                borderRadius: 999,
                border: `1px solid ${on ? chip.activeBorder : "var(--admin-border)"}`,
                background: on ? chip.activeBg : "var(--admin-surface)",
                color: on ? chip.activeColor : "var(--admin-muted)",
                fontFamily: "DM Sans",
                fontSize: 12,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              {chip.label}
            </button>
          );
        })}
      </div>

      {/* Mapa Operacional Real (<UBTMap>) */}
      <Card style={{ padding: 0, overflow: "hidden", position: "relative", minHeight: 460, marginBottom: 24 }}>
        <UBTMap
          center={UBATUBA_CENTER}
          zoom={13}
          style={{ width: "100%", height: "460px" }}
        >
          {mapCamera && (
            <MapFlyTo center={{ lat: mapCamera.lat, lng: mapCamera.lng }} zoom={mapCamera.zoom} />
          )}

          {caminhoes.map((c) => {
            const lat = Number(c.lat);
            const lng = Number(c.lng);
            if (!isValidLatLng(lat, lng)) return null;
            return (
              <AdvancedMarker
                key={`truck-${c.id}`}
                position={{ lat, lng }}
                onClick={() => {
                  setSelectedPonto(null);
                  setSelectedCaminhao(c);
                  focusMap(lat, lng, 15);
                }}
              >
                <CaminhaoMarker isOnline={Boolean(c.is_online)} />
              </AdvancedMarker>
            );
          })}

          {visiblePontos.map((p) => {
            const lat = Number(p.lat);
            const lng = Number(p.lng);
            if (!isValidLatLng(lat, lng)) return null;
            const bucket = classifyAdminMapPoint(p);
            return (
              <AdvancedMarker
                key={`ponto-${p.id}`}
                position={{ lat, lng }}
                onClick={() => {
                  setSelectedCaminhao(null);
                  setSelectedPonto(p);
                  focusMap(lat, lng, 16);
                }}
              >
                {bucket === "nao_coletado" ? (
                  <div
                    data-testid={`mapa-pin-nao-coletado-${p.id}`}
                    title="NÃO HOUVE COLETA (pós-18h)"
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: "50%",
                      background: "#DC2626",
                      border: "2.5px solid #FEE2E2",
                      color: "#FFFFFF",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontWeight: 900,
                      fontSize: 15,
                      boxShadow: "0 0 14px rgba(239,68,68,0.75)",
                    }}
                  >
                    !
                  </div>
                ) : bucket === "inferido" ? (
                  Boolean(p.coleta_inferida) ? (
                    <div
                      data-testid={`mapa-pin-inferido-${p.id}`}
                      title="Coleta inferida hoje por GPS"
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: "50%",
                        background: "#059669",
                        border: "2px solid #A7F3D0",
                        color: "#FFFFFF",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontWeight: 900,
                        fontSize: 14,
                        boxShadow: "0 0 12px rgba(0,230,118,0.55)",
                      }}
                    >
                      ✓
                    </div>
                  ) : (
                    <div
                      data-testid={`mapa-pin-manual-${p.id}`}
                      title="Coleta confirmada manualmente pelo motorista"
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: "50%",
                        background: "#D97706",
                        border: "2px solid #FDE68A",
                        color: "#FFFFFF",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontWeight: 900,
                        fontSize: 13,
                        boxShadow: "0 0 12px rgba(245,158,11,0.6)",
                      }}
                    >
                      ✋
                    </div>
                  )
                ) : (
                  <ColetaMarker material={p.material || "misto"} />
                )}
              </AdvancedMarker>
            );
          })}
        </UBTMap>

        {/* Painel de detalhe do pin clicado */}
        {(selectedPonto || selectedCaminhao) && (
          <div
            data-testid="mapa-selected-detail-card"
            style={{
              position: "absolute",
              top: 16,
              right: 16,
              zIndex: 20,
              width: 320,
              maxWidth: "calc(100% - 32px)",
              background: "rgba(18,18,21,0.96)",
              border: `1px solid ${
                selectedPonto && classifyAdminMapPoint(selectedPonto) === "nao_coletado"
                  ? "rgba(239,68,68,0.65)"
                  : "rgba(0,230,118,0.45)"
              }`,
              borderRadius: 14,
              padding: 14,
              color: "#F4F4F5",
              boxShadow: "0 16px 40px rgba(0,0,0,0.65)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
              {selectedPonto ? (() => {
                const bucket = classifyAdminMapPoint(selectedPonto);
                return (
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 10,
                        fontFamily: "monospace",
                        textTransform: "uppercase",
                        fontWeight: 800,
                        color:
                          bucket === "nao_coletado"
                            ? "#F87171"
                            : bucket === "inferido"
                              ? "#00E676"
                              : "#FBBF24",
                      }}
                    >
                      {bucket === "nao_coletado"
                        ? "NÃO HOUVE COLETA (pós-18h)"
                        : bucket === "inferido"
                          ? selectedPonto.coleta_inferida
                            ? `Coletado (GPS${selectedPonto.coleta_inferida_distancia_m != null ? ` · ${Math.round(Number(selectedPonto.coleta_inferida_distancia_m))}m` : ""})`
                            : "✋ Manual · Confirmada pelo motorista"
                          : "Ponto Aguardando Coleta"}
                    </div>
                    <div style={{ fontSize: 14, fontWeight: 700, marginTop: 2 }}>
                      {selectedPonto.address || "Endereço não informado"}
                    </div>
                    <div style={{ fontSize: 12, color: "#A1A1AA", marginTop: 4 }}>
                      {getMaterial(selectedPonto.material).emoji} {getMaterial(selectedPonto.material).nome}
                      {selectedPonto.quantidade_estimada ? ` · ${selectedPonto.quantidade_estimada}` : ""}
                    </div>
                    {selectedPonto.local_armazenamento && (
                      <div style={{ fontSize: 11, color: "#6EE7B7", marginTop: 4 }}>
                        Local: {selectedPonto.local_armazenamento}
                      </div>
                    )}
                    {selectedPonto.nao_houve_coleta_observacao && (
                      <div style={{ fontSize: 11, color: "#FCA5A5", marginTop: 4 }}>
                        Obs. morador: {selectedPonto.nao_houve_coleta_observacao}
                      </div>
                    )}
                    {selectedPontoPhotoUrl && (
                      <img
                        src={selectedPontoPhotoUrl}
                        alt="Foto do descarte"
                        style={{
                          marginTop: 10,
                          width: "100%",
                          maxHeight: 150,
                          objectFit: "cover",
                          borderRadius: 10,
                          border: "1px solid rgba(255,255,255,0.1)",
                        }}
                      />
                    )}
                  </div>
                );
              })() : selectedCaminhao ? (() => {
                const stale = isTruckGpsStale(
                  Boolean(selectedCaminhao.is_online),
                  selectedCaminhao.updated_at,
                  nowMs,
                );
                const nearest = getNearestAwaitingDistance(selectedCaminhao);
                return (
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 10, fontFamily: "monospace", textTransform: "uppercase", color: "#00E676", display: "flex", alignItems: "center", gap: 6 }}>
                      <Radio size={12} />
                      <span>Caminhão · {selectedCaminhao.is_online ? "Online" : "Offline"}</span>
                    </div>
                    <div style={{ fontSize: 14, fontWeight: 700, marginTop: 2 }}>
                      {selectedCaminhao.apelido || "Caminhão"} ({selectedCaminhao.plate || "—"})
                    </div>
                    <div
                      data-testid="mapa-truck-last-gps"
                      style={{ fontSize: 12, fontFamily: "monospace", color: stale ? "#FCA5A5" : "#6EE7B7", marginTop: 6 }}
                    >
                      Último sinal GPS: {formatGpsRelativeAge(selectedCaminhao.updated_at, nowMs)}
                    </div>
                    {stale && (
                      <div
                        data-testid="mapa-truck-gps-stale-badge"
                        style={{
                          marginTop: 6,
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 5,
                          padding: "3px 8px",
                          borderRadius: 999,
                          background: "rgba(239,68,68,0.22)",
                          border: "1px solid rgba(239,68,68,0.55)",
                          color: "#FCA5A5",
                          fontSize: 11,
                          fontWeight: 700,
                        }}
                      >
                        <AlertTriangle size={12} />
                        Sinal GPS parado (&gt;2 min)
                      </div>
                    )}
                    {nearest && (
                      <div
                        data-testid="mapa-truck-nearest-point"
                        style={{ fontSize: 12, color: "#E4E4E7", marginTop: 6 }}
                      >
                        Próximo ponto aguardando: <strong>{nearest.distLabel}</strong>
                      </div>
                    )}
                    {isValidLatLng(Number(selectedCaminhao.lat), Number(selectedCaminhao.lng)) && (
                      <div style={{ fontSize: 11, fontFamily: "monospace", color: "#71717A", marginTop: 4 }}>
                        {Number(selectedCaminhao.lat).toFixed(5)}, {Number(selectedCaminhao.lng).toFixed(5)}
                      </div>
                    )}
                    <div style={{ fontSize: 12, color: "#A1A1AA", marginTop: 4 }}>
                      Bairros: {(selectedCaminhao.areas_atendidas || []).join(", ") || "Não definidos"}
                    </div>
                  </div>
                );
              })() : null}

              <button
                type="button"
                aria-label="Fechar detalhe"
                onClick={() => {
                  setSelectedPonto(null);
                  setSelectedCaminhao(null);
                }}
                style={{
                  background: "rgba(255,255,255,0.08)",
                  border: "none",
                  borderRadius: 8,
                  color: "#E4E4E7",
                  padding: 4,
                  cursor: "pointer",
                }}
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}
      </Card>

      {/* Lista de Caminhões e Pontos */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 16 }}>
        <Card style={{ padding: 20 }}>
          <h3 style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 700, color: "var(--admin-text)", margin: "0 0 14px 0" }}>
            Frota no Mapa ({caminhoes.length})
          </h3>
          {caminhoes.length === 0 ? (
            <div style={{ textAlign: "center", padding: "24px 0", color: "var(--admin-muted)", fontFamily: "DM Sans" }}>
              Nenhum caminhão cadastrado.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {caminhoes.map((c) => {
                const stale = isTruckGpsStale(Boolean(c.is_online), c.updated_at, nowMs);
                const nearest = getNearestAwaitingDistance(c);
                return (
                  <button
                    key={c.id}
                    type="button"
                    data-testid={`mapa-fleet-row-${c.id}`}
                    onClick={() => {
                      setSelectedPonto(null);
                      setSelectedCaminhao(c);
                      focusMap(c.lat, c.lng, 15);
                    }}
                    style={{
                      textAlign: "left",
                      padding: 12,
                      borderRadius: 10,
                      border: `1px solid ${stale ? "rgba(239,68,68,0.5)" : "var(--admin-border)"}`,
                      background: "var(--admin-bg)",
                      cursor: "pointer",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 13, color: "var(--admin-text)" }}>
                        {c.apelido || "Caminhão"} · {c.plate || "—"}
                      </div>
                      <div style={{ fontSize: 11, color: "var(--admin-subtle)", marginTop: 2 }}>
                        Último sinal GPS: {formatGpsRelativeAge(c.updated_at, nowMs)}
                        {nearest ? ` · Próx. ponto: ${nearest.distLabel}` : ""}
                      </div>
                      {stale && (
                        <div style={{ fontSize: 11, fontWeight: 700, color: "#EF4444", marginTop: 3 }}>
                          Sinal GPS parado (&gt;2 min)
                        </div>
                      )}
                    </div>
                    <Pill
                      bg={c.is_online ? "rgba(13,184,126,0.15)" : "rgba(148,163,184,0.15)"}
                      color={c.is_online ? "#0DB87E" : "#94A3B8"}
                      size="sm"
                    >
                      {c.is_online ? "Online" : "Offline"}
                    </Pill>
                  </button>
                );
              })}
            </div>
          )}
        </Card>

        <Card style={{ padding: 20 }}>
          <h3 style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 700, color: "var(--admin-text)", margin: "0 0 14px 0" }}>
            Pontos no Mapa ({visiblePontos.length})
          </h3>
          {visiblePontos.length === 0 ? (
            <div style={{ textAlign: "center", padding: "24px 0", color: "var(--admin-muted)", fontFamily: "DM Sans" }}>
              Nenhum ponto visível para os filtros selecionados.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {visiblePontos.map((p) => {
                const mat = getMaterial(p.material);
                const bucket = classifyAdminMapPoint(p);
                return (
                  <button
                    key={p.id}
                    type="button"
                    data-testid={`mapa-ponto-row-${p.id}`}
                    onClick={() => {
                      setSelectedCaminhao(null);
                      setSelectedPonto(p);
                      focusMap(p.lat, p.lng, 16);
                    }}
                    style={{
                      textAlign: "left",
                      padding: 12,
                      borderRadius: 10,
                      border: `1px solid ${bucket === "nao_coletado" ? "rgba(239,68,68,0.5)" : "var(--admin-border)"}`,
                      background: "var(--admin-bg)",
                      cursor: "pointer",
                      display: "flex",
                      flexDirection: "column",
                      gap: 4,
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                      <span style={{ fontWeight: 700, fontSize: 13, color: "var(--admin-text)" }}>
                        {p.address || "Endereço não informado"}
                      </span>
                      {bucket === "nao_coletado" ? (
                        <Pill bg="rgba(239,68,68,0.20)" color="#F87171" size="sm">
                          NÃO HOUVE COLETA
                        </Pill>
                      ) : bucket === "inferido" ? (
                        p.coleta_inferida ? (
                          <Pill bg="rgba(0,230,118,0.16)" color="#00E676" size="sm">
                            {`Coletado (GPS${p.coleta_inferida_distancia_m != null ? ` · ${Math.round(Number(p.coleta_inferida_distancia_m))}m` : ""})`}
                          </Pill>
                        ) : (
                          <Pill bg="rgba(245,158,11,0.20)" color="#FCD34D" size="sm">
                            ✋ Manual
                          </Pill>
                        )
                      ) : (
                        <Pill bg="rgba(13,184,126,0.15)" color="#0DB87E" size="sm">
                          {mat.emoji} {mat.nome}
                        </Pill>
                      )}
                    </div>
                    {p.local_armazenamento && (
                      <div style={{ fontSize: 12, color: "var(--admin-subtle)" }}>
                        Local: {p.local_armazenamento}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
