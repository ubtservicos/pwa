import { useState, useEffect } from "react";
import { MapPin, Truck, Layers, RefreshCw, X } from "lucide-react";
import { AdvancedMarker } from "@vis.gl/react-google-maps";
import { Card, Pill } from "@/components/admin/ui";
import { supabase } from "@/lib/supabase";
import UBTMap, { MapFlyTo, UBATUBA_CENTER, isValidLatLng } from "@/components/UBTMap";
import { CaminhaoMarker, ColetaMarker } from "@/lib/mapIcons";
import { getMaterial } from "@/mocks/cocoMateriais";
import { resolveCocoPontoPhotoUrl } from "@/utils/cocoStorage";

export default function AdminCocoMapa() {
  const [pontos, setPontos] = useState<any[]>([]);
  const [caminhoes, setCaminhoes] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedPonto, setSelectedPonto] = useState<any | null>(null);
  const [selectedPontoPhotoUrl, setSelectedPontoPhotoUrl] = useState<string | null>(null);
  const [selectedCaminhao, setSelectedCaminhao] = useState<any | null>(null);
  const [mapCamera, setMapCamera] = useState<{ lat: number; lng: number; zoom: number } | null>(null);

  const fetchDados = async () => {
    setLoading(true);
    try {
      const [{ data: dataCaminhoes }, { data: dataPontos }] = await Promise.all([
        supabase.from("coco_caminhoes").select("*").order("created_at", { ascending: false }),
        supabase
          .from("coco_pontos")
          .select("*")
          .in("status", ["aguardando", "confirmado", "nao_coletado"])
          .order("created_at", { ascending: false }),
      ]);
      if (dataCaminhoes) setCaminhoes(dataCaminhoes);
      if (dataPontos) setPontos(dataPontos);
    } catch (e) {
      console.error("Erro ao carregar dados do mapa operacional:", e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDados();

    const chTrucks = supabase
      .channel("admin-coco-mapa-caminhoes")
      .on("postgres_changes", { event: "*", schema: "public", table: "coco_caminhoes" }, () => {
        fetchDados();
      })
      .subscribe();

    const chPontos = supabase
      .channel("admin-coco-mapa-pontos")
      .on("postgres_changes", { event: "*", schema: "public", table: "coco_pontos" }, () => {
        fetchDados();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(chTrucks);
      supabase.removeChannel(chPontos);
    };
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

  const caminhoesOnline = caminhoes.filter((c) => Boolean(c.is_online));

  const focusMap = (lat: any, lng: any, zoom = 16) => {
    const numLat = Number(lat);
    const numLng = Number(lng);
    if (isValidLatLng(numLat, numLng)) {
      setMapCamera({ lat: numLat, lng: numLng, zoom });
    }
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
            Monitoramento ao vivo dos caminhões em trânsito e dos pontos de descarte aguardando coleta em Ubatuba.
          </p>
        </div>

        <button
          type="button"
          onClick={fetchDados}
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
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16, marginBottom: 20 }}>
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
                {pontos.length} aguardando
              </div>
            </div>
          </div>
        </Card>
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

          {pontos.map((p) => {
            const lat = Number(p.lat);
            const lng = Number(p.lng);
            if (!isValidLatLng(lat, lng)) return null;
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
                <ColetaMarker material={p.material || "misto"} />
              </AdvancedMarker>
            );
          })}
        </UBTMap>

        {/* Painel de detalhe do pin clicado */}
        {(selectedPonto || selectedCaminhao) && (
          <div
            style={{
              position: "absolute",
              top: 16,
              right: 16,
              zIndex: 20,
              width: 310,
              maxWidth: "calc(100% - 32px)",
              background: "rgba(18,18,21,0.96)",
              border: "1px solid rgba(0,230,118,0.45)",
              borderRadius: 14,
              padding: 14,
              color: "#F4F4F5",
              boxShadow: "0 16px 40px rgba(0,0,0,0.65)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
              {selectedPonto ? (
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 10, fontFamily: "monospace", textTransform: "uppercase", color: "#00E676" }}>
                    Ponto Aguardando Coleta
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
              ) : selectedCaminhao ? (
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 10, fontFamily: "monospace", textTransform: "uppercase", color: "#00E676" }}>
                    Caminhão · {selectedCaminhao.is_online ? "Online" : "Offline"}
                  </div>
                  <div style={{ fontSize: 14, fontWeight: 700, marginTop: 2 }}>
                    {selectedCaminhao.apelido || "Caminhão"} ({selectedCaminhao.plate || "—"})
                  </div>
                  <div style={{ fontSize: 12, color: "#A1A1AA", marginTop: 4 }}>
                    Bairros: {(selectedCaminhao.areas_atendidas || []).join(", ") || "Não definidos"}
                  </div>
                </div>
              ) : null}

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

      {/* Lista de Caminhões e Pontos Pendentes */}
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
              {caminhoes.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setSelectedPonto(null);
                    setSelectedCaminhao(c);
                    focusMap(c.lat, c.lng, 15);
                  }}
                  style={{
                    textAlign: "left",
                    padding: 12,
                    borderRadius: 10,
                    border: "1px solid var(--admin-border)",
                    background: "var(--admin-bg)",
                    cursor: "pointer",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 10,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 13, color: "var(--admin-text)" }}>
                      {c.apelido || "Caminhão"} · {c.plate || "—"}
                    </div>
                    <div style={{ fontSize: 11, color: "var(--admin-subtle)", marginTop: 2 }}>
                      {(c.areas_atendidas || []).join(", ") || "Sem bairros definidos"}
                    </div>
                  </div>
                  <Pill
                    bg={c.is_online ? "rgba(13,184,126,0.15)" : "rgba(148,163,184,0.15)"}
                    color={c.is_online ? "#0DB87E" : "#94A3B8"}
                    size="sm"
                  >
                    {c.is_online ? "Online" : "Offline"}
                  </Pill>
                </button>
              ))}
            </div>
          )}
        </Card>

        <Card style={{ padding: 20 }}>
          <h3 style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 700, color: "var(--admin-text)", margin: "0 0 14px 0" }}>
            Descartes em Espera por Coleta ({pontos.length})
          </h3>
          {pontos.length === 0 ? (
            <div style={{ textAlign: "center", padding: "24px 0", color: "var(--admin-muted)", fontFamily: "DM Sans" }}>
              Nenhum ponto de descarte pendente no momento.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {pontos.map((p) => {
                const mat = getMaterial(p.material);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setSelectedCaminhao(null);
                      setSelectedPonto(p);
                      focusMap(p.lat, p.lng, 16);
                    }}
                    style={{
                      textAlign: "left",
                      padding: 12,
                      borderRadius: 10,
                      border: "1px solid var(--admin-border)",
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
                      <Pill bg="rgba(13,184,126,0.15)" color="#0DB87E" size="sm">
                        {mat.emoji} {mat.nome}
                      </Pill>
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
