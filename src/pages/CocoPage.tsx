import { useEffect, useRef, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { AdvancedMarker } from '@vis.gl/react-google-maps';

import { 
  ArrowLeft, 
  Check, 
  CheckCircle, 
  Crosshair, 
  MapPin, 
  Info, 
  Camera, 
  Package, 
  Home, 
  Sparkles, 
  HelpCircle, 
  X,
  UploadCloud,
  Layers,
  Clock,
  Calendar,
  AlertTriangle
} from "lucide-react";
import { MATERIAIS_COCO, getMaterial, normalizeMaterialId } from "@/mocks/cocoMateriais";
import type { PontoColeta, CaminhaoCoco } from "@/mocks/cocoMock";
import { getTruckIconUrl } from "@/utils/cocoIcons";
import { TomadorMarker, ColetaMarker, CaminhaoMarker } from "@/lib/mapIcons";
import { reverseGeocode } from "@/lib/geoService";
import UBTMap, { MapFlyTo, isValidLatLng } from "@/components/UBTMap";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useGeolocation } from "@/hooks/useGeolocation";
import { validateGeofence } from "@/services/GeofenceService";
import InAppNotificationBell, { sendInAppNotification } from "@/components/notifications/InAppNotificationBell";
import CocoSmartBanner from "@/components/notifications/CocoSmartBanner";
import { uploadCocoPontoPhoto, resolveCocoPontoPhotoUrl, stripHtmlToParagraphs } from "@/utils/cocoStorage";


type Tab = "informar" | "acompanhar" | "contribuir";

const FALLBACK_CENTER = { lat: -23.4332, lng: -45.0834 };

const MapFallback = ({ pontos }: { pontos: PontoColeta[] }) => (
  <div
    className="absolute inset-0"
    style={{
      background: "radial-gradient(circle at 50% 40%, #1C3261 0%, #111827 40%, #0B0F14 100%)",
    }}
  >
    <div
      className="absolute inset-0 opacity-30"
      style={{
        backgroundImage:
          "linear-gradient(rgba(28,50,97,0.6) 1px, transparent 1px), linear-gradient(90deg, rgba(28,50,97,0.6) 1px, transparent 1px)",
        backgroundSize: "48px 48px",
      }}
    />
    {pontos.slice(0, 5).map((p, i) => {
      const m = getMaterial(p.material);
      const angle = (i / pontos.length) * Math.PI * 2;
      const r = 100 + (i % 2) * 40;
      const x = Math.cos(angle) * r;
      const y = Math.sin(angle) * r;
      return (
        <div
          key={p.id}
          className="absolute left-1/2 top-1/3 rounded-full flex items-center justify-center"
          style={{
            transform: `translate(calc(-50% + ${x}px), calc(-50% + ${y}px))`,
            width: 36,
            height: 36,
            background: m.cor,
            border: "2px solid white",
            opacity: p.status === "coletado" ? 0.4 : 1,
            fontSize: 16,
          }}
        >
          {m.emoji}
        </div>
      );
    })}
  </div>
);

const CocoPage = () => {
  const navigate = useNavigate();
  const user = useCurrentUser();
  const [activeTab, setActiveTab] = useState<Tab>("informar");
  const [endereco, setEndereco] = useState("");
  const [coordenadas, setCoordenadas] = useState<{ lat: number; lng: number } | null>(null);
  const [materialSel, setMaterialSel] = useState<string | null>(null);
  const [fotoSel, setFotoSel] = useState<string | null>(null);
  const [fotoFile, setFotoFile] = useState<File | null>(null);
  const [fotoPreviewUrl, setFotoPreviewUrl] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [quantidadeEstimada, setQuantidadeEstimada] = useState<string>("");
  const [localArmazenamento, setLocalArmazenamento] = useState<string>("");
  const [dicasMateriais, setDicasMateriais] = useState<Record<string, { titulo: string; conteudo_html: string }>>({});
  const [activeMaterialDica, setActiveMaterialDica] = useState<{ id: string; nome: string; emoji: string; cor: string; titulo?: string; html?: string } | null>(null);
  const [agendaBairros, setAgendaBairros] = useState<any[]>([]);
  const [showSuccess, setShowSuccess] = useState(false);
  const [pontoConfirmadoId, setPontoConfirmadoId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showManualKey, setShowManualKey] = useState(false);
  const [pontos, setPontos] = useState<PontoColeta[]>([]);
  const [caminhoes, setCaminhoes] = useState<CaminhaoCoco[]>([]);
  const [cocoConfig, setCocoConfig] = useState<{
    pixKey: string;
    missao: string;
    descricao: string;
    logoUrl: string | null;
  }>({
    pixKey: "",
    missao: "",
    descricao: "",
    logoUrl: null,
  });
  const [bairrosCount, setBairrosCount] = useState(0);
  const [center, setCenter] = useState(FALLBACK_CENTER);
  const [mapCamera, setMapCamera] = useState<{ lat: number; lng: number; zoom: number } | null>(null);
  const [selectedPonto, setSelectedPonto] = useState<PontoColeta | null>(null);
  const [selectedPontoPhotoUrl, setSelectedPontoPhotoUrl] = useState<string | null>(null);
  const [selectedCaminhao, setSelectedCaminhao] = useState<CaminhaoCoco | null>(null);
  const [mounted, setMounted] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [recentCollectedBanner, setRecentCollectedBanner] = useState<{ address: string; at: string } | null>(null);
  const addressInputRef = useRef<HTMLInputElement | null>(null);

  const flyMapTo = (lat: number, lng: number, zoom = 16) => {
    if (!isValidLatLng(lat, lng)) return;
    setMapCamera({ lat: Number(lat), lng: Number(lng), zoom });
  };

  useEffect(() => {
    let active = true;
    if (!selectedPonto?.fotoUrl) {
      setSelectedPontoPhotoUrl(null);
      return;
    }
    resolveCocoPontoPhotoUrl(selectedPonto.fotoUrl).then((url) => {
      if (active) setSelectedPontoPhotoUrl(url);
    });
    return () => {
      active = false;
    };
  }, [selectedPonto?.id, selectedPonto?.fotoUrl]);

  const { coords: geoCoords, address: geoAddress, refresh: refreshGeo } = useGeolocation();

  useEffect(() => {
    setMounted(true);
  }, []);

  // Fetch educational tips, active neighborhood agenda, and official coco_config
  useEffect(() => {
    const fetchDicasEAgenda = async () => {
      try {
        const [{ data: dicasData }, { data: agendaData }, { data: cfgData }] = await Promise.all([
          supabase.from("coco_dicas_materiais").select("*"),
          supabase.from("coco_agenda_bairros").select("*").eq("is_active", true),
          supabase.from("coco_config").select("pix_key, missao, descricao, logo_url").eq("id", 1).maybeSingle(),
        ]);

        if (dicasData && dicasData.length > 0) {
          const mapped: Record<string, { titulo: string; conteudo_html: string }> = {};
          dicasData.forEach((d: any) => {
            if (d.is_active !== false) {
              const entry = {
                titulo: d.titulo || `Como descartar ${getMaterial(d.material_id).nome}`,
                conteudo_html: d.conteudo_html,
              };
              mapped[d.material_id] = entry;
              mapped[normalizeMaterialId(d.material_id)] = entry;
            }
          });
          setDicasMateriais(mapped);
        }

        if (agendaData) {
          setAgendaBairros(agendaData);
          if (agendaData.length > 0) {
            const uniqueAgendaBairros = new Set(agendaData.map((a: any) => a.bairro_nome).filter(Boolean));
            setBairrosCount((prev) => Math.max(prev, uniqueAgendaBairros.size));
          }
        }

        if (cfgData) {
          setCocoConfig({
            pixKey: String(cfgData.pix_key || "").trim(),
            missao: String(cfgData.missao || "").trim(),
            descricao: String(cfgData.descricao || "").trim(),
            logoUrl: cfgData.logo_url || null,
          });
        }
      } catch (e) {
        console.warn("Erro ao carregar dicas/agenda/config Côco & Cia:", e);
      }
    };
    fetchDicasEAgenda();
  }, []);

  const DIAS_MAP: Record<number, string> = {
    0: "Domingo",
    1: "Segunda-feira",
    2: "Terça-feira",
    3: "Quarta-feira",
    4: "Quinta-feira",
    5: "Sexta-feira",
    6: "Sábado"
  };
  const hojeNome = DIAS_MAP[new Date().getDay()];

  const matchedBairroAgenda = useMemo(() => {
    if (!endereco) return null;
    const endLower = endereco.toLowerCase();
    return agendaBairros.find((a) => endLower.includes(a.bairro_nome.toLowerCase())) || null;
  }, [endereco, agendaBairros]);

  const isBairroHoje = matchedBairroAgenda ? matchedBairroAgenda.dia_semana === hojeNome : true;

  const fetchCaminhoes = async () => {
    const { data, error } = await supabase
      .from("coco_caminhoes")
      .select("*")
      .eq("status_aprovacao", "approved");

    if (data) {
      const mapped = data.map((c) => ({
        id: c.id,
        plate: c.plate,
        apelido: c.apelido,
        isOnline: c.is_online,
        location: { lat: Number(c.lat || -23.432), lng: Number(c.lng || -45.083) },
        collectionsToday: c.collections_today || 0,
        totalCollections: c.total_collections || 0,
        pixKey: c.pix_key
      }));
      setCaminhoes(mapped);

      const uniqueBairros = new Set<string>();
      data.forEach(c => {
        if (c.areas_atendidas) {
          c.areas_atendidas.forEach((a: string) => uniqueBairros.add(a));
        }
      });
      if (uniqueBairros.size > 0) {
        setBairrosCount((prev) => Math.max(prev, uniqueBairros.size));
      }
    }
  };

  const fetchPontos = async () => {
    if (!user.uid) return;
    const { data, error } = await supabase
      .from("coco_pontos")
      .select("*")
      .eq("tomador_id", user.uid)
      .order("created_at", { ascending: false });

    if (data) {
      const mapped = data.map((p) => ({
        id: p.id,
        lat: Number(p.lat),
        lng: Number(p.lng),
        address: p.address,
        material: p.material,
        status: p.status as any,
        createdAt: new Date(p.created_at).getTime(),
        coletadoAt: p.coletado_at ? new Date(p.coletado_at).getTime() : null,
        fotoUrl: p.foto_url,
        horarioPrevisto: p.horario_previsto
      }));
      setPontos(mapped);
    }
  };

  useEffect(() => {
    if (geoCoords) {
      setCenter({ lat: geoCoords.lat, lng: geoCoords.lng });
    }
  }, [geoCoords?.lat, geoCoords?.lng]);

  useEffect(() => {
    fetchCaminhoes();
    fetchPontos();

    const channelCaminhoes = supabase
      .channel("realtime-caminhoes")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "coco_caminhoes" },
        () => {
          fetchCaminhoes();
        }
      )
      .subscribe();

    const channelPontos = supabase
      .channel("realtime-pontos")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "coco_pontos" },
        (payload: any) => {
          if (
            payload?.eventType === "UPDATE" &&
            payload?.new?.tomador_id === user.uid &&
            payload?.new?.status === "coletado"
          ) {
            const hora = payload.new.coletado_at
              ? new Date(payload.new.coletado_at).toLocaleTimeString("pt-BR", {
                  hour: "2-digit",
                  minute: "2-digit",
                })
              : new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
            setRecentCollectedBanner({
              address: payload.new.address || "seu endereço informado",
              at: hora,
            });
          }
          fetchPontos();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channelCaminhoes);
      supabase.removeChannel(channelPontos);
    };
  }, [user.uid]);

  const useGps = async () => {
    setLocatingGps(true);
    try {
      let targetCoords = geoCoords;

      if (typeof navigator !== "undefined" && navigator.geolocation) {
        const fresh = await new Promise<{ lat: number; lng: number } | null>((resolve) => {
          navigator.geolocation.getCurrentPosition(
            (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
            () => resolve(null),
            { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
          );
        });
        if (fresh) targetCoords = fresh;
      }

      if (!targetCoords) {
        refreshGeo();
        return;
      }

      setCoordenadas(targetCoords);
      setCenter(targetCoords);
      flyMapTo(targetCoords.lat, targetCoords.lng, 16);

      const resolvedFullAddress = await reverseGeocode(targetCoords.lat, targetCoords.lng);
      setEndereco(resolvedFullAddress || geoAddress || "");

      // Mantém o input totalmente editável e foca para o Tomador ajustar o número ou ponto de referência
      window.setTimeout(() => {
        addressInputRef.current?.focus();
      }, 100);
    } finally {
      setLocatingGps(false);
    }
  };

  const confirmarPonto = async () => {
    if (!user.uid) {
      alert("Você precisa estar logado para registrar um ponto.");
      return;
    }
    const lat = coordenadas?.lat ?? center.lat;
    const lng = coordenadas?.lng ?? center.lng;

    // Validar Geofence
    const geoRes = validateGeofence(endereco, { lat, lng });
    if (!geoRes.inside) {
      alert(geoRes.reason || "Atendimento indisponível: A UBT atende apenas no município de Ubatuba-SP.");
      return;
    }

    const horarioPrevisto = matchedBairroAgenda
      ? isBairroHoje
        ? `Hoje (${matchedBairroAgenda.horario_inicio} às ${matchedBairroAgenda.horario_fim})`
        : `Agendado: ${matchedBairroAgenda.dia_semana} (${matchedBairroAgenda.horario_inicio} às ${matchedBairroAgenda.horario_fim})`
      : "Aguardando rota";

    try {
      let finalFotoUrl: string | null = fotoSel || null;
      if (fotoFile) {
        setUploadingPhoto(true);
        try {
          finalFotoUrl = await uploadCocoPontoPhoto(user.uid, fotoFile);
        } finally {
          setUploadingPhoto(false);
        }
      }

      const { data, error } = await supabase
        .from("coco_pontos")
        .insert({
          tomador_id: user.uid,
          lat,
          lng,
          address: endereco,
          material: materialSel ?? "misto",
          foto_url: finalFotoUrl,
          quantidade_estimada: quantidadeEstimada || null,
          local_armazenamento: localArmazenamento || null,
          horario_previsto: horarioPrevisto,
          status: "aguardando"
        })
        .select()
        .single();

      if (error) throw error;
      setPontoConfirmadoId(data.id);
      setShowSuccess(true);
      fetchPontos();

      // Trigger In-App Notification (Req 6)
      await sendInAppNotification(
        user.uid,
        matchedBairroAgenda && !isBairroHoje ? "Coleta Agendada 📅" : "Descarte Registrado ♻️",
        matchedBairroAgenda && !isBairroHoje
          ? `O caminhão passa em ${matchedBairroAgenda.bairro_nome} às ${matchedBairroAgenda.dia_semana}s (${matchedBairroAgenda.horario_inicio} às ${matchedBairroAgenda.horario_fim}). Seu resíduo foi agendado.`
          : `Seu ponto de coleta em "${endereco}" foi registrado e já está visível para os caminhões da Côco & Cia!`,
        "/app/coco"
      );
    } catch (err: any) {
      alert("Erro ao salvar ponto no Supabase: " + err.message);
    }
  };

  const resetForm = () => {
    setShowSuccess(false);
    setEndereco("");
    setMaterialSel(null);
    setFotoSel(null);
    setFotoFile(null);
    setFotoPreviewUrl(null);
    setQuantidadeEstimada("");
    setLocalArmazenamento("");
    setCoordenadas(null);
  };

  const copyPix = async () => {
    if (!cocoConfig.pixKey) return;
    try {
      await navigator.clipboard.writeText(cocoConfig.pixKey);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 3000);
    } catch {
      setShowManualKey(true);
    }
  };

  const aguardandoCount = pontos.filter((p) => p.status === "aguardando").length;
  const coletadosCount = pontos.filter((p) => p.status === "coletado").length;
  const onlineCount = caminhoes.filter((c) => c.isOnline).length;

  return (
    <div
      className="relative overflow-hidden"
      style={{ height: "100svh", background: "#0B0F14" }}
    >
      {/* Top bar with Back Button and InApp Notification Bell */}
      <div className="absolute top-4 left-4 right-4 z-[1010] flex items-center justify-between pointer-events-none">
        <button
          onClick={() => navigate("/app/home")}
          aria-label="voltar"
          className="pointer-events-auto flex items-center justify-center rounded-full w-10 h-10 bg-[#0B0F14]/90 backdrop-blur-md border border-emerald-400/35 text-white hover:border-emerald-400/70 transition-colors cursor-pointer shadow-[0_0_16px_rgba(16,185,129,0.20)]"
        >
          <ArrowLeft size={20} />
        </button>

        <div className="pointer-events-auto">
          <InAppNotificationBell />
        </div>
      </div>

      {/* Map */}
      <div style={{ position: "absolute", inset: 0 }}>
        {mounted && (
          <UBTMap
            center={{ lat: center?.lat ?? -23.4332, lng: center?.lng ?? -45.0834 }}
            zoom={14}
            style={{ width: "100%", height: "100%" }}
          >
            {mapCamera && <MapFlyTo center={{ lat: mapCamera.lat, lng: mapCamera.lng }} zoom={mapCamera.zoom} />}
            <AdvancedMarker position={{ lat: center?.lat ?? -23.4332, lng: center?.lng ?? -45.0834 }}>
              <TomadorMarker />
            </AdvancedMarker>
            {pontos.map((p) => {
              if (!p.lat || !p.lng || isNaN(Number(p.lat)) || isNaN(Number(p.lng))) return null;
              return (
                <AdvancedMarker
                  key={p.id}
                  position={{ lat: Number(p.lat), lng: Number(p.lng) }}
                  onClick={() => {
                    setSelectedCaminhao(null);
                    setSelectedPonto(p);
                    flyMapTo(Number(p.lat), Number(p.lng), 16);
                  }}
                >
                  <ColetaMarker material={p.material} />
                </AdvancedMarker>
              );
            })}
            {caminhoes.map((c) => {
              if (!c.location?.lat || !c.location?.lng || isNaN(Number(c.location.lat)) || isNaN(Number(c.location.lng))) return null;
              return (
                <AdvancedMarker
                  key={c.id}
                  position={{ lat: Number(c.location.lat), lng: Number(c.location.lng) }}
                  onClick={() => {
                    setSelectedPonto(null);
                    setSelectedCaminhao(c);
                    flyMapTo(Number(c.location.lat), Number(c.location.lng), 16);
                  }}
                >
                  <CaminhaoMarker isOnline={c.isOnline} />
                </AdvancedMarker>
              );
            })}
          </UBTMap>
        )}
      </div>

      {/* Pin Detail Card (Selected Truck or Collection Point) */}
      {(selectedPonto || selectedCaminhao) && (
        <div
          className="absolute top-16 left-4 right-4 z-[1015] max-w-md mx-auto rounded-2xl bg-[#121215]/95 backdrop-blur-md border border-emerald-500/40 p-3.5 text-zinc-100 shadow-2xl"
        >
          <div className="flex items-start justify-between gap-2">
            {selectedPonto ? (
              <div className="min-w-0 flex-1">
                <span className="text-[10px] font-mono uppercase tracking-wider text-[#00E676]">
                  Ponto de Coleta · {selectedPonto.status === "coletado" ? "Coletado" : "Aguardando"}
                </span>
                <p className="text-sm font-semibold text-white truncate mt-0.5">{selectedPonto.address}</p>
                <p className="text-xs text-zinc-400 mt-0.5">
                  {getMaterial(selectedPonto.material).emoji} {getMaterial(selectedPonto.material).nome}
                  {selectedPonto.horarioPrevisto ? ` · ${selectedPonto.horarioPrevisto}` : ""}
                </p>
                {selectedPontoPhotoUrl && (
                  <img
                    src={selectedPontoPhotoUrl}
                    alt="Foto do ponto de descarte"
                    className="mt-2 w-full max-h-32 object-cover rounded-xl border border-zinc-800"
                  />
                )}
              </div>
            ) : selectedCaminhao ? (
              <div className="min-w-0 flex-1">
                <span className="text-[10px] font-mono uppercase tracking-wider text-[#00E676]">
                  Caminhão · {selectedCaminhao.isOnline ? "Online em Rota" : "Offline"}
                </span>
                <p className="text-sm font-semibold text-white truncate mt-0.5">{selectedCaminhao.apelido}</p>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Placa {selectedCaminhao.plate || "—"} · {selectedCaminhao.collectionsToday} coletas hoje
                </p>
              </div>
            ) : null}
            <button
              type="button"
              aria-label="Fechar detalhes do mapa"
              onClick={() => {
                setSelectedPonto(null);
                setSelectedCaminhao(null);
              }}
              className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Bottom sheet */}
      <div
        className="absolute left-0 right-0 bottom-0 z-[1010]"
        style={{
          background: "linear-gradient(180deg, #111827 0%, #0B0F14 100%)",
          borderTop: "1px solid rgba(16,185,129,0.38)",
          borderRadius: "24px 24px 0 0",
          padding: "12px 20px 96px",
          maxHeight: "72svh",
          overflowY: "auto",
          boxShadow: "0 -10px 32px rgba(0,0,0,0.65), 0 -2px 18px rgba(16,185,129,0.12)",
        }}
      >
        <div
          style={{
            width: 40,
            height: 4,
            background: "rgba(255,255,255,0.15)",
            borderRadius: 999,
            margin: "0 auto 12px",
          }}
        />

        {/* Confirmação em Tempo Real de Recolhimento ao Tomador */}
        {recentCollectedBanner && (
          <div
            style={{
              marginBottom: 12,
              padding: "12px 14px",
              borderRadius: 14,
              background: "rgba(16,185,129,0.14)",
              border: "1px solid rgba(16,185,129,0.50)",
              boxShadow: "0 0 20px rgba(16,185,129,0.18)",
              display: "flex",
              alignItems: "flex-start",
              gap: 10,
            }}
          >
            <CheckCircle size={20} color="#10B981" style={{ flexShrink: 0, marginTop: 2 }} />
            <div style={{ flex: 1 }}>
              <span style={{ display: "block", fontSize: 10, fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.12em", color: "#10B981" }}>
                Pacote Recolhido pela Côco &amp; Cia · {recentCollectedBanner.at}
              </span>
              <p style={{ fontFamily: "DM Sans", fontSize: 12, color: "#ECFDF5", margin: "3px 0 0", lineHeight: 1.4 }}>
                Confirmamos o recolhimento do seu reciclável em <strong>{recentCollectedBanner.address}</strong>.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setRecentCollectedBanner(null)}
              style={{ background: "none", border: "none", color: "#6EE7B7", cursor: "pointer", padding: 2 }}
            >
              <X size={15} />
            </button>
          </div>
        )}

        {/* Smart Scheduled Pickup Notification Banner */}
        <CocoSmartBanner currentAddress={endereco} onCtaClick={() => setActiveTab("informar")} />

        {/* Tabs */}
        <div
          style={{
            display: "flex",
            borderBottom: "1px solid rgba(255,255,255,0.10)",
            marginBottom: 16,
          }}
        >
          {(
            [
              { key: "informar", label: "📍 Informar" },
              { key: "acompanhar", label: "🗺️ Acompanhar" },
              { key: "contribuir", label: "💚 Contribuir" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              style={{
                flex: 1,
                padding: "0 0 12px",
                background: "none",
                border: "none",
                cursor: "pointer",
                borderBottom: `2px solid ${activeTab === tab.key ? "#10B981" : "transparent"}`,
                fontFamily: "Syne",
                fontSize: 12,
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                fontWeight: activeTab === tab.key ? 700 : 500,
                color: activeTab === tab.key ? "#10B981" : "rgba(255,255,255,0.48)",
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* INFORMAR TAB */}
        {activeTab === "informar" && (
          <div>
            <h2 style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 700, color: "white" }}>
              Onde está seu reciclável?
            </h2>
            <p
              style={{
                fontFamily: "DM Sans",
                fontSize: 13,
                color: "rgba(255,255,255,0.55)",
                marginTop: 4,
              }}
            >
              Informe o local e ajude os caminhões a planejar a rota.
            </p>

            {!showSuccess && (
              <>
                <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 14 }}>
                  <div
                    style={{
                      flex: 1,
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      background: "#0B0F14",
                      border: "1px solid rgba(16,185,129,0.35)",
                      borderRadius: 12,
                      height: 48,
                      padding: "0 14px",
                      boxShadow: "0 0 14px rgba(16,185,129,0.08)",
                    }}
                  >
                    <MapPin size={16} color="#10B981" style={{ flexShrink: 0 }} />
                    <input
                      ref={addressInputRef}
                      value={endereco}
                      onChange={(e) => setEndereco(e.target.value)}
                      placeholder="Rua, número, bairro — Ubatuba, SP"
                      style={{
                        flex: 1,
                        minWidth: 0,
                        background: "transparent",
                        border: "none",
                        outline: "none",
                        fontFamily: "DM Sans",
                        fontSize: 14,
                        color: "#FFFFFF",
                      }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={useGps}
                    disabled={locatingGps}
                    aria-label="Usar GPS"
                    title="Preencher endereço completo via GPS (editável)"
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 12,
                      background: "rgba(16,185,129,0.16)",
                      border: "1px solid rgba(16,185,129,0.45)",
                      boxShadow: "0 0 16px rgba(16,185,129,0.20)",
                      cursor: locatingGps ? "wait" : "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}
                  >
                    <Crosshair size={19} color="#10B981" className={locatingGps ? "animate-spin" : ""} />
                  </button>
                </div>
                <p style={{ fontFamily: "DM Sans", fontSize: 11, color: "rgba(167,243,208,0.75)", marginTop: 6 }}>
                  {locatingGps
                    ? "Buscando endereço completo pelo GPS..."
                    : "Toque no alvo para preencher o endereço completo via GPS e ajuste o número ou referência se precisar."}
                </p>

                {/* 2. Tipo de material com Tooltip Educativo */}
                <div style={{ marginTop: 16 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                    <p style={{ fontFamily: "DM Sans", fontSize: 12, color: "rgba(255,255,255,0.70)", fontWeight: 600 }}>
                      Tipo de material reciclável (opcional)
                    </p>
                    <span style={{ fontSize: 11, color: "#0DB87E", fontFamily: "DM Sans" }}>
                      Toque no ⓘ para ver o manual
                    </span>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 8 }}>
                    {MATERIAIS_COCO.map((m) => {
                      const sel = materialSel === m.id;
                      const dica = dicasMateriais[m.id];
                      return (
                        <div
                          key={m.id}
                          style={{
                            position: "relative",
                            borderRadius: 12,
                            border: "1.5px solid",
                            borderColor: sel ? m.cor : "rgba(255,255,255,0.10)",
                            background: sel ? `${m.cor}25` : "rgba(255,255,255,0.04)",
                            transition: "all 0.2s",
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => setMaterialSel(sel ? null : m.id)}
                            style={{
                              width: "100%",
                              padding: "10px 4px 8px",
                              cursor: "pointer",
                              background: "none",
                              border: "none",
                              display: "flex",
                              flexDirection: "column",
                              alignItems: "center",
                              gap: 4,
                            }}
                          >
                            <span style={{ fontSize: 22 }}>{m.emoji}</span>
                            <span
                              style={{
                                fontFamily: "DM Sans",
                                fontSize: 10,
                                fontWeight: 600,
                                color: sel ? m.cor : "rgba(255,255,255,0.75)",
                                textAlign: "center",
                                lineHeight: 1.2,
                              }}
                            >
                              {m.nome.split("/")[0]}
                            </span>
                          </button>
                          
                          {/* Info Button for Educational Modal */}
                          <button
                            type="button"
                            aria-label={`Dicas de descarte para ${m.nome}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveMaterialDica({
                                id: m.id,
                                nome: m.nome,
                                emoji: m.emoji,
                                cor: m.cor,
                                titulo: dica?.titulo || `Manual de Descarte: ${m.nome}`,
                                html: dica?.conteudo_html || `<p>Separe o material limpo e seco para os caminhões da Côco & Cia.</p>`
                              });
                            }}
                            style={{
                              position: "absolute",
                              top: 4,
                              right: 4,
                              width: 18,
                              height: 18,
                              borderRadius: 999,
                              background: "rgba(255,255,255,0.12)",
                              border: "none",
                              color: "rgba(255,255,255,0.7)",
                              fontSize: 10,
                              fontWeight: "bold",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              cursor: "pointer",
                            }}
                          >
                            ⓘ
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Quantidade Estimada de Resíduos (Novo Requisito) */}
                <div style={{ marginTop: 16 }}>
                  <label style={{ display: "block", fontFamily: "DM Sans", fontSize: 12, color: "rgba(255,255,255,0.70)", fontWeight: 600, marginBottom: 8 }}>
                    Quantidade Aproximada
                  </label>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(2,1fr)", gap: 6, marginBottom: 8 }}>
                    {[
                      { id: "1 a 2 sacolas (pequeno)", label: "1 a 2 sacolas", desc: "Pequeno" },
                      { id: "3 a 5 sacolas (médio)", label: "3 a 5 sacolas", desc: "Médio" },
                      { id: "Volume grande (+5 sacolas)", label: "Grande volume", desc: "+5 sacolas" },
                      { id: "Caixas / Fardos fechados", label: "Caixas / Fardos", desc: "Comércio" },
                    ].map((item) => {
                      const isSelected = quantidadeEstimada === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setQuantidadeEstimada(isSelected ? "" : item.id)}
                          style={{
                            padding: "8px 10px",
                            borderRadius: 10,
                            background: isSelected ? "rgba(13,184,126,0.15)" : "rgba(255,255,255,0.04)",
                            border: "1px solid",
                            borderColor: isSelected ? "#0DB87E" : "rgba(255,255,255,0.10)",
                            color: isSelected ? "#0DB87E" : "white",
                            fontFamily: "DM Sans",
                            fontSize: 12,
                            textAlign: "left",
                            cursor: "pointer",
                            display: "flex",
                            flexDirection: "column",
                            gap: 2,
                            transition: "all 0.2s"
                          }}
                        >
                          <span style={{ fontWeight: 600 }}>{item.label}</span>
                          <span style={{ fontSize: 10, color: isSelected ? "rgba(13,184,126,0.8)" : "rgba(255,255,255,0.4)" }}>{item.desc}</span>
                        </button>
                      );
                    })}
                  </div>
                  <input
                    type="text"
                    value={quantidadeEstimada}
                    onChange={(e) => setQuantidadeEstimada(e.target.value)}
                    placeholder="Ou especifique o volume (ex: 2 bombonas de 20L)"
                    style={{
                      width: "100%",
                      padding: "10px 14px",
                      borderRadius: 10,
                      background: "rgba(255,255,255,0.04)",
                      border: "1px solid rgba(255,255,255,0.10)",
                      outline: "none",
                      color: "white",
                      fontSize: 13,
                      fontFamily: "DM Sans"
                    }}
                  />
                </div>

                {/* 4. Local de Armazenamento (Novo Requisito) */}
                <div style={{ marginTop: 16 }}>
                  <label style={{ display: "block", fontFamily: "DM Sans", fontSize: 12, color: "rgba(255,255,255,0.70)", fontWeight: 600, marginBottom: 8 }}>
                    Onde o material estará guardado?
                  </label>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(2,1fr)", gap: 6, marginBottom: 8 }}>
                    {[
                      { id: "Na calçada / lixeira externa", label: "Calçada / Lixeira", desc: "Acesso livre" },
                      { id: "Na portaria / condomínio", label: "Portaria / Prédio", desc: "Identificado" },
                      { id: "Garagem / Quintal visível", label: "Garagem / Quintal", desc: "Chamar no portão" },
                      { id: "Quiosque / Ponto de Praia", label: "Quiosque / Praia", desc: "Orla marítima" },
                    ].map((item) => {
                      const isSelected = localArmazenamento === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setLocalArmazenamento(isSelected ? "" : item.id)}
                          style={{
                            padding: "8px 10px",
                            borderRadius: 10,
                            background: isSelected ? "rgba(13,184,126,0.15)" : "rgba(255,255,255,0.04)",
                            border: "1px solid",
                            borderColor: isSelected ? "#0DB87E" : "rgba(255,255,255,0.10)",
                            color: isSelected ? "#0DB87E" : "white",
                            fontFamily: "DM Sans",
                            fontSize: 12,
                            textAlign: "left",
                            cursor: "pointer",
                            display: "flex",
                            flexDirection: "column",
                            gap: 2,
                            transition: "all 0.2s"
                          }}
                        >
                          <span style={{ fontWeight: 600 }}>{item.label}</span>
                          <span style={{ fontSize: 10, color: isSelected ? "rgba(13,184,126,0.8)" : "rgba(255,255,255,0.4)" }}>{item.desc}</span>
                        </button>
                      );
                    })}
                  </div>
                  <input
                    type="text"
                    value={localArmazenamento}
                    onChange={(e) => setLocalArmazenamento(e.target.value)}
                    placeholder="Ponto de referência (ex: Ao lado do portão preto)"
                    style={{
                      width: "100%",
                      padding: "10px 14px",
                      borderRadius: 10,
                      background: "rgba(255,255,255,0.04)",
                      border: "1px solid rgba(255,255,255,0.10)",
                      outline: "none",
                      color: "white",
                      fontSize: 13,
                      fontFamily: "DM Sans"
                    }}
                  />
                </div>

                {/* 5. Foto da Embalagem / Sacola (Exposição Direta sem Drag/Slide) */}
                <div style={{ marginTop: 16 }}>
                  <label style={{ display: "block", fontFamily: "DM Sans", fontSize: 12, color: "rgba(255,255,255,0.70)", fontWeight: 600, marginBottom: 8 }}>
                    Foto ou Tipo de Embalagem (opcional)
                  </label>
                  
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                    {/* Botão Direto de Câmera / Upload (Storage privado coco-pontos) */}
                    <label
                      style={{
                        gridColumn: "span 2",
                        borderRadius: 12,
                        padding: "12px 16px",
                        background: fotoFile ? "rgba(13,184,126,0.20)" : "rgba(255,255,255,0.06)",
                        border: "1.5px dashed",
                        borderColor: fotoFile ? "#0DB87E" : "rgba(255,255,255,0.20)",
                        color: "white",
                        fontFamily: "DM Sans",
                        fontSize: 13,
                        fontWeight: 600,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 8,
                        cursor: "pointer",
                        transition: "all 0.2s"
                      }}
                    >
                      <Camera size={18} color="#0DB87E" />
                      <span>
                        {uploadingPhoto
                          ? "Enviando foto..."
                          : fotoFile
                            ? `Foto selecionada: ${fotoFile.name}`
                            : "Tirar Foto com a Câmera"}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            setFotoFile(file);
                            setFotoSel(null);
                            try {
                              setFotoPreviewUrl(URL.createObjectURL(file));
                            } catch {
                              setFotoPreviewUrl(null);
                            }
                          }
                        }}
                        style={{ display: "none" }}
                      />
                    </label>
                    {fotoPreviewUrl && (
                      <div style={{ gridColumn: "span 2", position: "relative" }}>
                        <img
                          src={fotoPreviewUrl}
                          alt="Prévia da foto selecionada"
                          style={{
                            width: "100%",
                            maxHeight: 140,
                            objectFit: "cover",
                            borderRadius: 10,
                            border: "1px solid rgba(13,184,126,0.35)",
                          }}
                        />
                      </div>
                    )}

                    {/* Presets Rápidos de Embalagem */}
                    {[
                      { id: "preset_saco_verde", label: "Saco Verde", emoji: "🟢" },
                      { id: "preset_caixa_papelao", label: "Caixa Papelão", emoji: "📦" },
                      { id: "preset_caixote_plastico", label: "Caixote Plástico", emoji: "🗑️" },
                      { id: "preset_sacola_comum", label: "Sacola Comum", emoji: "🛍️" },
                    ].map((p) => {
                      const sel = fotoSel === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setFotoFile(null);
                            setFotoPreviewUrl(null);
                            setFotoSel(sel ? null : p.id);
                          }}
                          style={{
                            borderRadius: 10,
                            padding: "8px 12px",
                            background: sel ? "rgba(13,184,126,0.15)" : "rgba(255,255,255,0.04)",
                            border: "1px solid",
                            borderColor: sel ? "#0DB87E" : "rgba(255,255,255,0.10)",
                            color: "white",
                            fontFamily: "DM Sans",
                            fontSize: 12,
                            display: "flex",
                            alignItems: "center",
                            gap: 6,
                            cursor: "pointer",
                            transition: "all 0.2s"
                          }}
                        >
                          <span>{p.emoji}</span>
                          <span>{p.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {fotoSel && (
                    <div style={{ marginTop: 10, display: "flex", alignItems: "center", gap: 10, background: "rgba(13,184,126,0.08)", padding: "8px 12px", borderRadius: 10 }}>
                      {fotoSel.startsWith("preset_") ? (
                        <span style={{ fontSize: 13, color: "#0DB87E", fontFamily: "DM Sans" }}>
                          Identificado como: <strong>{
                            fotoSel === "preset_saco_verde" ? "Saco Verde 🟢" :
                            fotoSel === "preset_caixa_papelao" ? "Caixa Papelão 📦" :
                            fotoSel === "preset_caixote_plastico" ? "Caixote Plástico 🗑️" : "Sacola Comum 🛍️"
                          }</strong>
                        </span>
                      ) : (
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <img src={fotoSel} alt="Preview" style={{ width: 36, height: 36, borderRadius: 8, objectFit: "cover", border: "1px solid rgba(255,255,255,0.2)" }} />
                          <span style={{ fontSize: 12, color: "#0DB87E", fontFamily: "DM Sans", fontWeight: 600 }}>Foto anexada com sucesso!</span>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => setFotoSel(null)}
                        style={{
                          background: "none",
                          border: "none",
                          color: "#E84040",
                          fontSize: 12,
                          fontFamily: "DM Sans",
                          cursor: "pointer",
                          marginLeft: "auto",
                          fontWeight: 600
                        }}
                      >
                        Remover
                      </button>
                    </div>
                  )}
                </div>

                {/* Trava Geográfica de Bairros (Req 5) */}
                {matchedBairroAgenda && (
                  <div
                    style={{
                      marginTop: 14,
                      padding: "12px 14px",
                      borderRadius: 12,
                      background: isBairroHoje ? "rgba(13,184,126,0.12)" : "rgba(245,166,35,0.12)",
                      border: "1px solid",
                      borderColor: isBairroHoje ? "rgba(13,184,126,0.30)" : "rgba(245,166,35,0.30)",
                      display: "flex",
                      gap: 10,
                      alignItems: "center"
                    }}
                  >
                    {isBairroHoje ? (
                      <CheckCircle size={20} color="#0DB87E" style={{ flexShrink: 0 }} />
                    ) : (
                      <Calendar size={20} color="#F5A623" style={{ flexShrink: 0 }} />
                    )}
                    <div
                      style={{
                        fontFamily: "DM Sans",
                        fontSize: 12,
                        color: isBairroHoje ? "#0DB87E" : "#F5A623",
                        lineHeight: 1.4
                      }}
                    >
                      {isBairroHoje ? (
                        <>
                          <strong>Rota Ativa Hoje!</strong> O caminhão da Côco & Cia atende <strong>{matchedBairroAgenda.bairro_nome}</strong> hoje ({matchedBairroAgenda.horario_inicio} às {matchedBairroAgenda.horario_fim}).
                        </>
                      ) : (
                        <>
                          <strong>Aviso de Rota:</strong> O caminhão passa em <strong>{matchedBairroAgenda.bairro_nome}</strong> às <strong>{matchedBairroAgenda.dia_semana}s</strong> ({matchedBairroAgenda.horario_inicio} às {matchedBairroAgenda.horario_fim}). Seu resíduo será <strong>agendado</strong> para a próxima data.
                        </>
                      )}
                    </div>
                  </div>
                )}

                <button
                  onClick={confirmarPonto}
                  disabled={!endereco}
                  style={{
                    marginTop: 14,
                    width: "100%",
                    minHeight: 48,
                    borderRadius: 999,
                    border: "none",
                    cursor: endereco ? "pointer" : "not-allowed",
                    background: matchedBairroAgenda && !isBairroHoje ? "#F5A623" : "#0DB87E",
                    color: matchedBairroAgenda && !isBairroHoje ? "#0B0F14" : "white",
                    fontFamily: "Syne",
                    fontSize: 15,
                    fontWeight: 700,
                    opacity: endereco ? 1 : 0.5,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                    transition: "all 0.2s"
                  }}
                >
                  {matchedBairroAgenda && !isBairroHoje ? (
                    <>
                      <Calendar size={18} />
                      <span>Agendar Coleta ({matchedBairroAgenda.dia_semana})</span>
                    </>
                  ) : (
                    <>
                      <Check size={18} />
                      <span>Confirmar Ponto de Descarte</span>
                    </>
                  )}
                </button>
              </>
            )}

            {showSuccess && (
              <div style={{ animation: "ubt-fadeIn 300ms ease" }}>
                <div style={{ textAlign: "center", marginTop: 8 }}>
                  <CheckCircle size={40} color="#0DB87E" style={{ margin: "0 auto" }} />
                </div>
                <p
                  style={{
                    fontFamily: "Syne",
                    fontSize: 18,
                    fontWeight: 700,
                    color: "white",
                    textAlign: "center",
                    marginTop: 12,
                  }}
                >
                  Ponto registrado!
                </p>
                <p
                  style={{
                    fontFamily: "DM Sans",
                    fontSize: 13,
                    color: "rgba(255,255,255,0.65)",
                    textAlign: "center",
                    marginTop: 6,
                  }}
                >
                  Os caminhões da Côco & Cia passarão por lá. Obrigado! 🌱
                </p>
                {(() => {
                  const p = pontos.find((x) => x.id === pontoConfirmadoId);
                  const m = p ? getMaterial(p.material) : null;
                  return (
                    <div
                      style={{
                        background: "rgba(255,255,255,0.05)",
                        border: "1px solid rgba(255,255,255,0.08)",
                        borderRadius: 12,
                        padding: 14,
                        marginTop: 14,
                        display: "flex",
                        gap: 10,
                        alignItems: "center",
                      }}
                    >
                      <span style={{ fontSize: 24 }}>{m?.emoji}</span>
                      <div style={{ flex: 1 }}>
                        <p style={{ fontFamily: "DM Sans", fontSize: 13, color: "white" }}>
                          {p?.address}
                        </p>
                        <span
                          style={{
                            display: "inline-block",
                            marginTop: 4,
                            background: "rgba(245,166,35,0.15)",
                            border: "1px solid rgba(245,166,35,0.30)",
                            color: "#F5A623",
                            borderRadius: 999,
                            padding: "2px 8px",
                            fontFamily: "DM Sans",
                            fontSize: 10,
                            fontWeight: 600,
                          }}
                        >
                          ⏳ Aguardando coleta
                        </span>
                      </div>
                    </div>
                  );
                })()}
                <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
                  <button
                    onClick={resetForm}
                    style={{
                      flex: 1,
                      minHeight: 44,
                      borderRadius: 999,
                      background: "transparent",
                      border: "1px solid rgba(255,255,255,0.15)",
                      color: "white",
                      fontFamily: "DM Sans",
                      fontSize: 13,
                      cursor: "pointer",
                    }}
                  >
                    Informar outro ponto
                  </button>
                  <button
                    onClick={() => {
                      const p = pontos.find((x) => x.id === pontoConfirmadoId);
                      if (p && isValidLatLng(p.lat, p.lng)) {
                        setSelectedCaminhao(null);
                        setSelectedPonto(p);
                        flyMapTo(Number(p.lat), Number(p.lng), 17);
                      }
                    }}
                    style={{
                      flex: 1,
                      minHeight: 44,
                      borderRadius: 999,
                      background: "transparent",
                      border: "1px solid rgba(13,184,126,0.40)",
                      color: "#0DB87E",
                      fontFamily: "DM Sans",
                      fontSize: 13,
                      cursor: "pointer",
                    }}
                  >
                    Ver no mapa
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ACOMPANHAR TAB */}
        {activeTab === "acompanhar" && (
          <div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
              {[
                { cor: "#0DB87E", label: "Caminhão ativo" },
                { cor: "#9399AD", label: "Caminhão offline" },
                { cor: "#F5A623", label: "Aguardando coleta" },
                { cor: "rgba(255,255,255,0.25)", label: "Coletado" },
              ].map((item, i) => (
                <span
                  key={i}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 5,
                    background: "rgba(255,255,255,0.05)",
                    border: "1px solid rgba(255,255,255,0.08)",
                    borderRadius: 999,
                    padding: "4px 10px",
                  }}
                >
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 999,
                      background: item.cor,
                      flexShrink: 0,
                    }}
                  />
                  <span
                    style={{
                      fontFamily: "DM Sans",
                      fontSize: 10,
                      color: "rgba(255,255,255,0.65)",
                    }}
                  >
                    {item.label}
                  </span>
                </span>
              ))}
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {caminhoes.map((c) => (
                <div
                  key={c.id}
                  onClick={() => {
                    if (c?.location && isValidLatLng(c.location.lat, c.location.lng)) {
                      setSelectedPonto(null);
                      setSelectedCaminhao(c);
                      flyMapTo(Number(c.location.lat), Number(c.location.lng), 16);
                    }
                  }}
                  style={{
                    background: "rgba(255,255,255,0.05)",
                    border: "1px solid rgba(255,255,255,0.08)",
                    borderRadius: 12,
                    padding: "12px 14px",
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    cursor: "pointer",
                  }}
                >
                  <img
                    src={getTruckIconUrl(c.isOnline)}
                    width={32}
                    height={24}
                    alt=""
                    style={{ flexShrink: 0 }}
                  />
                  <div style={{ flex: 1 }}>
                    <p
                      style={{
                        fontFamily: "Syne",
                        fontSize: 14,
                        fontWeight: 700,
                        color: "white",
                      }}
                    >
                      {c.apelido}
                    </p>
                    <p
                      style={{
                        fontFamily: "DM Sans",
                        fontSize: 11,
                        color: "rgba(255,255,255,0.45)",
                        marginTop: 2,
                      }}
                    >
                      {c.plate}
                    </p>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 4,
                        justifyContent: "flex-end",
                      }}
                    >
                      <div
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: 999,
                          background: c.isOnline ? "#0DB87E" : "#9399AD",
                          animation: c.isOnline ? "ubt-pulse-dot 1.4s infinite" : undefined,
                        }}
                      />
                      <span
                        style={{
                          fontFamily: "DM Sans",
                          fontSize: 11,
                          color: c.isOnline ? "#0DB87E" : "rgba(255,255,255,0.40)",
                        }}
                      >
                        {c.isOnline ? "Online" : "Offline"}
                      </span>
                    </div>
                    <p
                      style={{
                        fontFamily: "DM Sans",
                        fontSize: 11,
                        color: "rgba(255,255,255,0.40)",
                        marginTop: 3,
                      }}
                    >
                      {c.collectionsToday} hoje
                    </p>
                  </div>
                </div>
              ))}
            </div>

            <div style={{ marginTop: 14 }}>
              {coletadosCount > 0 && (
                <div
                  style={{
                    marginBottom: 12,
                    padding: "12px 14px",
                    borderRadius: 14,
                    background: "rgba(16,185,129,0.12)",
                    border: "1px solid rgba(16,185,129,0.40)",
                    boxShadow: "0 0 18px rgba(16,185,129,0.12)",
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                  }}
                >
                  <CheckCircle size={20} color="#10B981" style={{ flexShrink: 0 }} />
                  <div>
                    <span style={{ display: "block", fontSize: 10, fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.12em", color: "#10B981" }}>
                      Confirmação de Recolhimento
                    </span>
                    <p style={{ fontFamily: "DM Sans", fontSize: 12, color: "#ECFDF5", margin: "2px 0 0" }}>
                      {coletadosCount === 1
                        ? "1 pacote seu já foi recolhido pela equipe Côco & Cia no endereço informado!"
                        : `${coletadosCount} pacotes seus já foram recolhidos pela equipe Côco & Cia nos endereços informados!`}
                    </p>
                  </div>
                </div>
              )}

              <p
                style={{
                  fontFamily: "Syne",
                  fontSize: 11,
                  fontWeight: 700,
                  textTransform: "uppercase",
                  color: "#10B981",
                  letterSpacing: "0.12em",
                  marginBottom: 8,
                }}
              >
                Meus pontos
              </p>
              {pontos.map((p) => {
                const m = getMaterial(p.material);
                return (
                  <div
                    key={p.id}
                    onClick={() => {
                      if (isValidLatLng(p.lat, p.lng)) {
                        setSelectedCaminhao(null);
                        setSelectedPonto(p);
                        flyMapTo(Number(p.lat), Number(p.lng), 17);
                      }
                    }}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      padding: "10px 0",
                      borderBottom: "1px solid rgba(255,255,255,0.07)",
                      cursor: "pointer",
                    }}
                  >
                    <span style={{ fontSize: 20 }}>{m.emoji}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <p
                        style={{
                          fontFamily: "DM Sans",
                          fontSize: 13,
                          color: "white",
                          overflow: "hidden",
                          whiteSpace: "nowrap",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {p.address}
                      </p>
                      <p
                        style={{
                          fontFamily: "DM Sans",
                          fontSize: 11,
                          color: "rgba(255,255,255,0.40)",
                          marginTop: 2,
                        }}
                      >
                        {p.status === "coletado" ? (
                          <span style={{ color: "#10B981", fontWeight: 600 }}>
                            ✅ Recolhido pela Côco &amp; Cia
                            {p.coletadoAt
                              ? ` às ${new Date(p.coletadoAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`
                              : ""}
                          </span>
                        ) : (
                          <>
                            {new Date(p.createdAt).toLocaleTimeString("pt-BR", {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}{" "}
                            · {m.nome}
                            {p.horarioPrevisto && ` · Previsão: ${p.horarioPrevisto}`}
                          </>
                        )}
                      </p>
                    </div>
                    <span
                      style={{
                        borderRadius: 999,
                        padding: "3px 8px",
                        fontFamily: "DM Sans",
                        fontSize: 10,
                        fontWeight: 600,
                        flexShrink: 0,
                        background:
                          p.status === "coletado"
                            ? "rgba(13,184,126,0.12)"
                            : p.status === "confirmado"
                            ? "rgba(13,184,126,0.12)"
                            : p.status === "recusado"
                            ? "rgba(232,64,64,0.12)"
                            : "rgba(245,166,35,0.12)",
                        border: `1px solid ${
                          p.status === "coletado"
                            ? "rgba(13,184,126,0.30)"
                            : p.status === "confirmado"
                            ? "rgba(13,184,126,0.30)"
                            : p.status === "recusado"
                            ? "rgba(232,64,64,0.30)"
                            : "rgba(245,166,35,0.30)"
                        }`,
                        color:
                          p.status === "coletado"
                            ? "#0DB87E"
                            : p.status === "confirmado"
                            ? "#0DB87E"
                            : p.status === "recusado"
                            ? "#E84040"
                            : "#F5A623",
                      }}
                    >
                      {p.status === "coletado"
                        ? "✅"
                        : p.status === "confirmado"
                        ? "🚚"
                        : p.status === "recusado"
                        ? "❌"
                        : "⏳"}
                    </span>
                  </div>
                );
              })}
            </div>

            <div
              style={{
                background: "rgba(255,255,255,0.04)",
                borderRadius: 12,
                padding: 14,
                marginTop: 12,
                display: "grid",
                gridTemplateColumns: "repeat(3,1fr)",
                gap: 8,
                textAlign: "center",
              }}
            >
              {[
                { e: "🗑️", v: aguardandoCount, l: "Aguardando", c: "white" },
                { e: "♻️", v: coletadosCount, l: "Coletados", c: "#0DB87E" },
                { e: "🚚", v: onlineCount, l: "Ativos", c: "#0DB87E" },
              ].map((s, i) => (
                <div key={i}>
                  <p style={{ fontSize: 16 }}>{s.e}</p>
                  <p
                    style={{
                      fontFamily: "Syne",
                      fontSize: 18,
                      fontWeight: 700,
                      color: s.c,
                    }}
                  >
                    {s.v}
                  </p>
                  <p
                    style={{
                      fontFamily: "DM Sans",
                      fontSize: 10,
                      color: "rgba(255,255,255,0.45)",
                    }}
                  >
                    {s.l}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* CONTRIBUIR TAB */}
        {activeTab === "contribuir" && (
          <div>
            <div
              style={{
                background: "rgba(13,184,126,0.08)",
                border: "1px solid rgba(13,184,126,0.20)",
                borderRadius: 16,
                padding: 20,
                textAlign: "center",
              }}
            >
              {cocoConfig.logoUrl && (
                <img
                  src={cocoConfig.logoUrl}
                  alt="Logo Côco & Cia"
                  style={{
                    width: 56,
                    height: 56,
                    objectFit: "cover",
                    borderRadius: 14,
                    margin: "0 auto 10px",
                    border: "1px solid rgba(13,184,126,0.35)",
                  }}
                />
              )}
              <p style={{ fontFamily: "Syne", fontSize: 18, fontWeight: 700, color: "white" }}>
                🌴 Côco & Cia
              </p>
              <p
                style={{
                  fontFamily: "DM Sans",
                  fontSize: 13,
                  color: "rgba(255,255,255,0.75)",
                  lineHeight: 1.6,
                  marginTop: 8,
                }}
              >
                {cocoConfig.missao ||
                  "Coleta seletiva e logística reversa em Ubatuba conectando cidadãos e equipes de reciclagem."}
              </p>
              {cocoConfig.descricao && (
                <p
                  style={{
                    fontFamily: "DM Sans",
                    fontSize: 12,
                    color: "rgba(255,255,255,0.55)",
                    lineHeight: 1.5,
                    marginTop: 6,
                  }}
                >
                  {cocoConfig.descricao}
                </p>
              )}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(3,1fr)",
                  gap: 12,
                  marginTop: 16,
                }}
              >
                {[
                  {
                    v: String(
                      Math.max(
                        coletadosCount,
                        caminhoes.reduce((acc, c) => acc + (Number(c.totalCollections) || 0), 0),
                      ),
                    ),
                    l: "coletas concluídas",
                  },
                  { v: String(caminhoes.length), l: "caminhões na frota" },
                  { v: String(bairrosCount), l: "bairros atendidos" },
                ].map((it, i) => (
                  <div key={i} style={{ textAlign: "center" }}>
                    <p
                      style={{
                        fontFamily: "Syne",
                        fontSize: 22,
                        fontWeight: 700,
                        color: "#0DB87E",
                      }}
                    >
                      {it.v}
                    </p>
                    <p
                      style={{
                        fontFamily: "DM Sans",
                        fontSize: 10,
                        color: "rgba(255,255,255,0.55)",
                        marginTop: 2,
                      }}
                    >
                      {it.l}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div
              style={{
                background: "rgba(255,255,255,0.05)",
                border: "1px solid rgba(255,255,255,0.10)",
                borderRadius: 14,
                padding: 20,
                marginTop: 16,
                textAlign: "center",
              }}
            >
              <p
                style={{
                  fontFamily: "DM Sans",
                  fontSize: 13,
                  color: "rgba(255,255,255,0.75)",
                  fontWeight: 600,
                }}
              >
                Quer apoiar a iniciativa diretamente?
              </p>
              <p
                style={{
                  fontFamily: "DM Sans",
                  fontSize: 12,
                  color: "rgba(255,255,255,0.45)",
                  marginTop: 4,
                }}
              >
                Doação 100% direta no aplicativo do seu banco para a Chave PIX oficial da Côco & Cia (sem intermediação financeira da UBT).
              </p>

              {cocoConfig.pixKey ? (
                <>
                  <div
                    style={{
                      marginTop: 12,
                      padding: "10px 12px",
                      borderRadius: 10,
                      background: "rgba(0,0,0,0.35)",
                      border: "1px solid rgba(16,185,129,0.28)",
                      fontFamily: "monospace",
                      fontSize: 13,
                      color: "#ECFDF5",
                      wordBreak: "break-all",
                    }}
                  >
                    {cocoConfig.pixKey}
                  </div>
                  <button
                    type="button"
                    onClick={copyPix}
                    style={{
                      marginTop: 12,
                      width: "100%",
                      minHeight: 50,
                      borderRadius: 999,
                      border: "none",
                      cursor: "pointer",
                      background: copied ? "#0C9562" : "#0DB87E",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 10,
                      transition: "background 300ms",
                    }}
                  >
                    {copied ? (
                      <>
                        <Check size={16} color="white" />
                        <span
                          style={{
                            fontFamily: "Syne",
                            fontSize: 15,
                            fontWeight: 700,
                            color: "white",
                          }}
                        >
                          Chave PIX copiada!
                        </span>
                      </>
                    ) : (
                      <span
                        style={{
                          fontFamily: "Syne",
                          fontSize: 15,
                          fontWeight: 700,
                          color: "white",
                        }}
                      >
                        Copiar Chave PIX Oficial
                      </span>
                    )}
                  </button>
                </>
              ) : (
                <p
                  style={{
                    marginTop: 14,
                    fontFamily: "DM Sans",
                    fontSize: 12,
                    color: "rgba(255,255,255,0.45)",
                  }}
                >
                  Chave PIX oficial ainda não configurada pela gestão Côco & Cia.
                </p>
              )}

              {copied && cocoConfig.pixKey && (
                <div
                  style={{
                    marginTop: 14,
                    background: "rgba(255,255,255,0.04)",
                    border: "1px solid rgba(255,255,255,0.08)",
                    borderRadius: 12,
                    padding: 16,
                    animation: "ubt-fadeIn 300ms ease",
                    textAlign: "left",
                  }}
                >
                  {[
                    "Abra o app do seu banco",
                    "Vá em Pix → Transferir → Chave Pix",
                    "Cole a chave e transfira o valor que quiser",
                  ].map((step, i) => (
                    <div
                      key={i}
                      style={{
                        display: "flex",
                        gap: 10,
                        alignItems: "flex-start",
                        marginBottom: i < 2 ? 10 : 0,
                      }}
                    >
                      <div
                        style={{
                          width: 20,
                          height: 20,
                          borderRadius: 999,
                          background: "#0DB87E",
                          flexShrink: 0,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <span
                          style={{
                            fontFamily: "DM Sans",
                            fontSize: 11,
                            fontWeight: 700,
                            color: "white",
                          }}
                        >
                          {i + 1}
                        </span>
                      </div>
                      <p
                        style={{
                          fontFamily: "DM Sans",
                          fontSize: 13,
                          color: "white",
                          lineHeight: 1.4,
                        }}
                      >
                        {step}
                      </p>
                    </div>
                  ))}
                  <p
                    style={{
                      fontFamily: "DM Sans",
                      fontSize: 11,
                      color: "rgba(255,255,255,0.45)",
                      fontStyle: "italic",
                      marginTop: 12,
                      textAlign: "center",
                    }}
                  >
                    Chave copiada: {cocoConfig.pixKey}
                  </p>
                </div>
              )}

              {showManualKey && cocoConfig.pixKey && (
                <div
                  style={{
                    marginTop: 14,
                    background: "rgba(255,255,255,0.06)",
                    border: "1px solid rgba(255,255,255,0.10)",
                    borderRadius: 10,
                    padding: 14,
                    textAlign: "center",
                  }}
                >
                  <p
                    style={{
                      fontFamily: "DM Sans",
                      fontSize: 12,
                      color: "rgba(255,255,255,0.50)",
                      marginBottom: 8,
                    }}
                  >
                    Copie a chave abaixo:
                  </p>
                  <p
                    style={{
                      fontFamily: "DM Sans",
                      fontSize: 15,
                      fontWeight: 600,
                      color: "white",
                      userSelect: "text",
                      letterSpacing: 0.5,
                    }}
                  >
                    {cocoConfig.pixKey}
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Educational Material Guide Modal */}
      {activeMaterialDica && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 9999,
            background: "rgba(0,0,0,0.75)",
            backdropFilter: "blur(8px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16
          }}
          onClick={() => setActiveMaterialDica(null)}
        >
          <div
            style={{
              background: "#0E1B38",
              border: `1.5px solid ${activeMaterialDica.cor || "#0DB87E"}`,
              borderRadius: 24,
              padding: "24px 20px",
              maxWidth: 420,
              width: "100%",
              boxShadow: "0 20px 50px rgba(0,0,0,0.6)",
              color: "white",
              fontFamily: "DM Sans",
              position: "relative"
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              aria-label="Fechar"
              onClick={() => setActiveMaterialDica(null)}
              style={{
                position: "absolute",
                top: 16,
                right: 16,
                width: 32,
                height: 32,
                borderRadius: 999,
                background: "rgba(255,255,255,0.08)",
                border: "none",
                color: "white",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer"
              }}
            >
              <X size={16} />
            </button>

            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
              <div
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: 16,
                  background: `${activeMaterialDica.cor || "#0DB87E"}25`,
                  border: `1.5px solid ${activeMaterialDica.cor || "#0DB87E"}`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 24
                }}
              >
                {activeMaterialDica.emoji}
              </div>
              <div>
                <span style={{ fontSize: 10, fontFamily: "monospace", textTransform: "uppercase", letterSpacing: 1, color: activeMaterialDica.cor || "#0DB87E", fontWeight: 700 }}>
                  Manual Educativo de Descarte
                </span>
                <h3 style={{ fontFamily: "Syne", fontSize: 18, fontWeight: 700, margin: "2px 0 0" }}>
                  {activeMaterialDica.titulo || activeMaterialDica.nome}
                </h3>
              </div>
            </div>

            <div
              style={{
                fontSize: 13,
                color: "rgba(255,255,255,0.85)",
                lineHeight: 1.6,
                background: "rgba(255,255,255,0.03)",
                padding: "16px",
                borderRadius: 16,
                border: "1px solid rgba(255,255,255,0.06)",
                marginBottom: 20
              }}
            >
              {(stripHtmlToParagraphs(activeMaterialDica.html).length > 0
                ? stripHtmlToParagraphs(activeMaterialDica.html)
                : ["Separe o material limpo e seco para os caminhões da Côco & Cia."]
              ).map((paragraph, idx) => (
                <p key={idx} style={{ margin: idx > 0 ? "8px 0 0" : 0 }}>
                  {paragraph}
                </p>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                setMaterialSel(activeMaterialDica.id);
                setActiveMaterialDica(null);
              }}
              style={{
                width: "100%",
                padding: "14px",
                borderRadius: 14,
                background: "#0DB87E",
                color: "#0B0F14",
                border: "none",
                fontFamily: "Syne",
                fontWeight: 700,
                fontSize: 14,
                cursor: "pointer"
              }}
            >
              Selecionar {activeMaterialDica.nome.split("/")[0]} e Continuar
            </button>
          </div>
        </div>
      )}

      <style>{`
        @keyframes ubt-fadeIn {
          from { opacity: 0; transform: translateY(6px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        @keyframes ubt-pulse-dot {
          0%,100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.5; transform: scale(0.85); }
        }
      `}</style>
    </div>
  );
};

export default CocoPage;
