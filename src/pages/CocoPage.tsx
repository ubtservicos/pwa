import { useEffect, useRef, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { AdvancedMarker } from '@vis.gl/react-google-maps';
import { toast } from "sonner";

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
import { MATERIAIS_COCO, getMaterial, normalizeMaterialId, formatMaterialsLabel } from "@/mocks/cocoMateriais";
import type { PontoColeta, CaminhaoCoco } from "@/mocks/cocoMock";
import { getTruckIconUrl } from "@/utils/cocoIcons";
import { TomadorMarker, ColetaMarker, CaminhaoMarker } from "@/lib/mapIcons";
import { reverseGeocode } from "@/lib/geoService";
import UBTMap, { MapFlyTo, isValidLatLng } from "@/components/UBTMap";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useGeolocation } from "@/hooks/useGeolocation";
import {
  formatCanonicalAddressLine,
  useCanonicalUserPrefill,
} from "@/hooks/useCanonicalUserPrefill";
import { validateGeofence } from "@/services/GeofenceService";
import InAppNotificationBell, { sendInAppNotification } from "@/components/notifications/InAppNotificationBell";
import CocoSmartBanner from "@/components/notifications/CocoSmartBanner";
import { CocoCollectionWizardModal } from "@/components/coco/CocoCollectionWizardModal";
import { GpsAddressNumberModal } from "@/components/shared/GpsAddressNumberModal";
import { uploadCocoPontoPhoto, resolveCocoPontoPhotoUrl, stripHtmlToParagraphs } from "@/utils/cocoStorage";
import {
  filterOfficialCocoAgendaEntries,
  formatAgendaDayShort,
  getModalidadeMeta,
  getSaoPauloWeekdayName,
  getTurnoDisplay,
  matchCocoAgendaEntries,
  resolveEntryFrequencia,
  resolveEntryModalidade,
  sortAgendaEntries,
  type CocoAgendaEntry,
  type CocoAgendaLocationGroup,
} from "@/lib/cocoAgendaMatcher";
import { canReportCocoNotCollected } from "@/lib/cocoGpsInference";
import { useCocoColetaOptions } from "@/hooks/useCocoColetaOptions";
import { formatCocoMaterialsWithCatalog, resolveCocoMaterialVisual } from "@/lib/cocoOptionsCatalog";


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
  const { optionsByGroup: cocoOptionsByGroup, allOptions: cocoAllOptions } = useCocoColetaOptions();
  const [activeTab, setActiveTab] = useState<Tab>("informar");
  const [endereco, setEndereco] = useState("");
  const [coordenadas, setCoordenadas] = useState<{ lat: number; lng: number } | null>(null);
  const [materiaisSel, setMateriaisSel] = useState<string[]>([]);
  const [embalagensSel, setEmbalagensSel] = useState<string[]>([]);
  const [fotoFile, setFotoFile] = useState<File | null>(null);
  const [fotoPreviewUrl, setFotoPreviewUrl] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [quantidadesSel, setQuantidadesSel] = useState<string[]>([]);
  const [quantidadeExtra, setQuantidadeExtra] = useState<string>("");
  const [localColeta, setLocalColeta] = useState<string>("");
  const [localObservacao, setLocalObservacao] = useState<string>("");
  const [isWizardOpen, setIsWizardOpen] = useState(false);
  const [submittingPonto, setSubmittingPonto] = useState(false);
  const [pontoErrorMsg, setPontoErrorMsg] = useState<string | null>(null);
  const [gpsConfirm, setGpsConfirm] = useState<{
    coords: { lat: number; lng: number };
    rawAddress: string;
  } | null>(null);
  const [dicasMateriais, setDicasMateriais] = useState<Record<string, { titulo: string; conteudo_html: string }>>({});
  const [activeMaterialDica, setActiveMaterialDica] = useState<{ id: string; nome: string; emoji: string; cor: string; titulo?: string; html?: string } | null>(null);
  const [agendaBairros, setAgendaBairros] = useState<CocoAgendaEntry[]>([]);
  const [agendaSearchQuery, setAgendaSearchQuery] = useState("");
  const [agendaModalityFilter, setAgendaModalityFilter] = useState<"todos" | "porta_a_porta" | "pontos_pev">("todos");
  const [selectedDisambiguatedOpt, setSelectedDisambiguatedOpt] = useState<CocoAgendaLocationGroup | null>(null);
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
  const [notCollectedTarget, setNotCollectedTarget] = useState<PontoColeta | null>(null);
  const [notCollectedObs, setNotCollectedObs] = useState("");
  const [submittingNotCollected, setSubmittingNotCollected] = useState(false);
  const [notCollectedError, setNotCollectedError] = useState<string | null>(null);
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
  const { prefill: canonicalPrefill } = useCanonicalUserPrefill(Boolean(user?.uid));

  useEffect(() => {
    const savedLine = formatCanonicalAddressLine(canonicalPrefill.address);
    if (savedLine) {
      setEndereco((prev) => prev || savedLine);
    }
  }, [canonicalPrefill.address]);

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
          const officialAgenda = filterOfficialCocoAgendaEntries(agendaData as CocoAgendaEntry[]);
          setAgendaBairros(officialAgenda);
          const uniqueAgendaBairros = new Set(
            officialAgenda.map((a) => a.bairro_nome).filter(Boolean),
          );
          setBairrosCount(uniqueAgendaBairros.size);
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

  const hojeNome = getSaoPauloWeekdayName();

  const rawAgendaMatch = useMemo(() => {
    if (!endereco) return null;
    const coordsForMatch = coordenadas || geoCoords || null;
    return matchCocoAgendaEntries({
      query: endereco,
      lat: coordsForMatch?.lat ?? null,
      lng: coordsForMatch?.lng ?? null,
      agenda: agendaBairros,
    });
  }, [endereco, coordenadas?.lat, coordenadas?.lng, geoCoords?.lat, geoCoords?.lng, agendaBairros]);

  const effectiveAgendaMatch = useMemo(() => {
    if (!rawAgendaMatch) return null;
    if (selectedDisambiguatedOpt && rawAgendaMatch.needsDisambiguation) {
      const matchedOpt = rawAgendaMatch.disambiguationOptions.find(
        (opt) => opt.key === selectedDisambiguatedOpt.key,
      );
      if (matchedOpt) {
        const entries = sortAgendaEntries(matchedOpt.entries);
        const mods = entries.map((e) => resolveEntryModalidade(e));
        return {
          ...rawAgendaMatch,
          needsDisambiguation: false,
          entries,
          primaryEntry: entries[0] ?? null,
          hasPortaAPorta: mods.includes("porta_a_porta"),
          hasPev: mods.includes("pev"),
          hasPontoColeta: mods.includes("ponto_coleta"),
          hasColetaPontual: mods.includes("coleta_pontual"),
          hasQuinzenal: entries.some((e) => resolveEntryFrequencia(e) === "quinzenal"),
        };
      }
    }
    return rawAgendaMatch;
  }, [rawAgendaMatch, selectedDisambiguatedOpt]);

  const matchedBairroAgenda = effectiveAgendaMatch?.primaryEntry ?? null;

  const isBairroHoje = effectiveAgendaMatch?.matched
    ? effectiveAgendaMatch.entries.some((e) => e.dia_semana === hojeNome)
    : true;

  const agendaExplorerMatch = useMemo(() => {
    if (!agendaSearchQuery.trim()) return null;
    return matchCocoAgendaEntries({
      query: agendaSearchQuery,
      lat: coordenadas?.lat ?? geoCoords?.lat ?? null,
      lng: coordenadas?.lng ?? geoCoords?.lng ?? null,
      agenda: agendaBairros,
    });
  }, [agendaSearchQuery, coordenadas?.lat, coordenadas?.lng, geoCoords?.lat, geoCoords?.lng, agendaBairros]);

  const filteredWeeklyAgenda = useMemo(() => {
    const base = agendaExplorerMatch?.matched ? agendaExplorerMatch.entries : agendaBairros;
    const sorted = sortAgendaEntries(base);
    if (agendaModalityFilter === "porta_a_porta") {
      return sorted.filter((e) => resolveEntryModalidade(e) === "porta_a_porta");
    }
    if (agendaModalityFilter === "pontos_pev") {
      return sorted.filter((e) => {
        const m = resolveEntryModalidade(e);
        return m === "pev" || m === "ponto_coleta";
      });
    }
    return sorted;
  }, [agendaExplorerMatch, agendaBairros, agendaModalityFilter]);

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
      const mapped: PontoColeta[] = data.map((p: any) => ({
        id: p.id,
        lat: Number(p.lat),
        lng: Number(p.lng),
        address: p.address,
        material: p.material,
        status: p.status as any,
        createdAt: new Date(p.created_at).getTime(),
        coletadoAt: p.coletado_at ? new Date(p.coletado_at).getTime() : null,
        fotoUrl: p.foto_url,
        horarioPrevisto: p.horario_previsto,
        coletaInferida: Boolean(p.coleta_inferida),
        coletaInferidaAt: p.coleta_inferida_at ? new Date(p.coleta_inferida_at).getTime() : null,
        coletaInferidaDistanciaM:
          p.coleta_inferida_distancia_m != null ? Number(p.coleta_inferida_distancia_m) : null,
        naoHouveColeta: Boolean(p.nao_houve_coleta),
        naoHouveColetaAt: p.nao_houve_coleta_at ? new Date(p.nao_houve_coleta_at).getTime() : null,
        naoHouveColetaObservacao: p.nao_houve_coleta_observacao ?? null,
      }));
      setPontos(mapped);
    }
  };

  const handleReportNotCollected = async () => {
    if (!notCollectedTarget || submittingNotCollected) return;
    setSubmittingNotCollected(true);
    setNotCollectedError(null);
    try {
      const { error } = await (supabase as any).rpc("coco_report_not_collected", {
        p_ponto_id: notCollectedTarget.id,
        p_observacao: notCollectedObs.trim() || null,
      });
      if (error) {
        const msg = String(error.message || "");
        if (/before_18h_not_allowed/i.test(msg)) {
          setNotCollectedError(
            "O aviso de 'NÃO HOUVE COLETA' só é liberado a partir das 18h (horário de Brasília/Ubatuba).",
          );
          return;
        }
        throw error;
      }

      setPontos((prev) =>
        prev.map((item) =>
          item.id === notCollectedTarget.id
            ? {
                ...item,
                status: "nao_coletado",
                naoHouveColeta: true,
                naoHouveColetaAt: Date.now(),
                naoHouveColetaObservacao: notCollectedObs.trim() || null,
              }
            : item,
        ),
      );
      setNotCollectedTarget(null);
      setNotCollectedObs("");
      toast.success("Aviso registrado! A equipe Côco & Cia foi informada de que não houve coleta.");
    } catch (err: any) {
      setNotCollectedError(err?.message || "Não foi possível registrar o aviso agora. Tente novamente.");
    } finally {
      setSubmittingNotCollected(false);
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

  const toggleInArray = (setter: React.Dispatch<React.SetStateAction<string[]>>, id: string) => {
    setter((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const handleSelectPhotoFile = (file: File | null) => {
    setFotoFile(file);
    if (file) {
      try {
        setFotoPreviewUrl(URL.createObjectURL(file));
      } catch {
        setFotoPreviewUrl(null);
      }
    } else {
      setFotoPreviewUrl(null);
    }
  };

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
      setGpsConfirm({
        coords: targetCoords,
        rawAddress: resolvedFullAddress || geoAddress || "Ubatuba, SP",
      });
    } finally {
      setLocatingGps(false);
    }
  };

  const confirmarPonto = async () => {
    setPontoErrorMsg(null);
    if (!user.uid) {
      const msg = "Você precisa estar logado para registrar um ponto.";
      setPontoErrorMsg(msg);
      toast.error(msg);
      return;
    }
    const lat = coordenadas?.lat ?? center.lat;
    const lng = coordenadas?.lng ?? center.lng;

    // Validar Geofence
    const geoRes = validateGeofence(endereco, { lat, lng });
    if (!geoRes.inside) {
      const msg =
        geoRes.reason ||
        "Atendimento indisponível: A UBT atende apenas no município de Ubatuba-SP.";
      setPontoErrorMsg(msg);
      toast.error(msg);
      return;
    }

    const horarioPrevisto = matchedBairroAgenda
      ? isBairroHoje
        ? `Hoje (${matchedBairroAgenda.horario_inicio} às ${matchedBairroAgenda.horario_fim})`
        : `Agendado: ${matchedBairroAgenda.dia_semana} (${matchedBairroAgenda.horario_inicio} às ${matchedBairroAgenda.horario_fim})`
      : "Aguardando rota";

    const serializedMaterial = materiaisSel.length > 0 ? materiaisSel.join(", ") : "misto";
    const serializedQuantidade =
      [...quantidadesSel, quantidadeExtra.trim()].filter(Boolean).join(", ") || null;
    const serializedLocal =
      [localColeta, localObservacao.trim()].filter(Boolean).join(" — ") || null;
    const serializedEmbalagem = embalagensSel.length > 0 ? embalagensSel.join(", ") : null;

    setSubmittingPonto(true);
    try {
      let finalFotoUrl: string | null = serializedEmbalagem;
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
          material: serializedMaterial,
          foto_url: finalFotoUrl,
          embalagem: serializedEmbalagem,
          quantidade_estimada: serializedQuantidade,
          local_armazenamento: serializedLocal,
          horario_previsto: horarioPrevisto,
          status: "aguardando"
        })
        .select()
        .single();

      if (error) throw error;
      setPontoConfirmadoId(data.id);
      setIsWizardOpen(false);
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
      const msg = "Erro ao salvar ponto de coleta: " + (err?.message || "tente novamente.");
      setPontoErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSubmittingPonto(false);
    }
  };

  const resetForm = () => {
    setShowSuccess(false);
    setEndereco("");
    setMateriaisSel([]);
    setEmbalagensSel([]);
    setFotoFile(null);
    setFotoPreviewUrl(null);
    setQuantidadesSel([]);
    setQuantidadeExtra("");
    setLocalColeta("");
    setLocalObservacao("");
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
                  {resolveCocoMaterialVisual(selectedPonto.material.split(",")[0], cocoAllOptions).emoji}{" "}
                  {formatCocoMaterialsWithCatalog(selectedPonto.material, cocoAllOptions)}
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
        data-testid="coco-bottom-sheet"
        className="absolute left-0 right-0 bottom-0 z-[1010] pb-28 px-5 pt-3"
        style={{
          background: "linear-gradient(180deg, #111827 0%, #0B0F14 100%)",
          borderTop: "1px solid rgba(16,185,129,0.38)",
          borderRadius: "24px 24px 0 0",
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
        <CocoSmartBanner
          currentAddress={endereco}
          currentCoords={coordenadas || geoCoords || null}
          onCtaClick={() => {
            setActiveTab("informar");
            setShowSuccess(false);
            setIsWizardOpen(true);
          }}
        />

        {/* Tabs Padronizadas: ícone em cima, texto reduzido embaixo */}
        <div
          data-testid="coco-top-tabs"
          className="grid grid-cols-3 border-b border-white/10 mb-4"
        >
          {(
            [
              { key: "informar", icon: "📍", label: "Informar" },
              { key: "acompanhar", icon: "🗺️", label: "Acompanhar" },
              { key: "contribuir", icon: "💚", label: "Contribuir" },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                data-testid={`coco-tab-${tab.key}`}
                onClick={() => setActiveTab(tab.key)}
                className={`flex flex-col items-center justify-center gap-1 pb-2.5 pt-1 bg-transparent border-0 border-b-2 cursor-pointer transition-colors ${
                  active
                    ? "border-[#10B981] text-[#10B981]"
                    : "border-transparent text-white/50 hover:text-white/80"
                }`}
              >
                <span className="text-base leading-none" aria-hidden="true">
                  {tab.icon}
                </span>
                <span className="font-display text-[10px] sm:text-xs font-bold tracking-wide uppercase whitespace-nowrap">
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>

        {/* INFORMAR TAB — Apresentação limpa + abertura do Modal de 5 Etapas */}
        {activeTab === "informar" && (
          <div>
            {!showSuccess && (
              <div className="space-y-4">
                <div className="rounded-2xl bg-[#121215]/90 border border-emerald-500/30 p-4 space-y-3">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#00E676]/15 border border-[#00E676]/35 flex items-center justify-center shrink-0 text-[#00E676]">
                      <MapPin className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h2 className="font-display text-base font-extrabold text-white m-0">
                        Onde está seu reciclável?
                      </h2>
                      <p className="text-xs text-zinc-400 mt-1 mb-0 leading-relaxed">
                        Informe os materiais, quantidade, local, embalagem e endereço em 5 passos rápidos para os caminhões planejarem a rota.
                      </p>
                    </div>
                  </div>

                  {effectiveAgendaMatch?.matched && matchedBairroAgenda && (
                    <div
                      data-testid="coco-informar-agenda-summary"
                      className={`p-3 rounded-xl border space-y-1.5 text-xs ${
                        isBairroHoje
                          ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                          : "bg-amber-500/10 border-amber-500/30 text-amber-200"
                      }`}
                    >
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {Array.from(
                          new Set(
                            effectiveAgendaMatch.entries.map(
                              (e) => getModalidadeMeta(e.modalidade).key,
                            ),
                          ),
                        ).map((modKey) => {
                          const meta = getModalidadeMeta(modKey);
                          return (
                            <span
                              key={modKey}
                              className="inline-flex items-center px-2 py-0.5 rounded-full bg-black/30 border border-white/15 text-[10px] font-bold"
                            >
                              {meta.badgeText}
                            </span>
                          );
                        })}
                        {effectiveAgendaMatch.hasQuinzenal && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/50 text-amber-200 text-[10px] font-extrabold">
                            ⏱ Coleta a cada 15 dias
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {isBairroHoje ? (
                          <CheckCircle size={15} className="shrink-0" />
                        ) : (
                          <Calendar size={15} className="shrink-0" />
                        )}
                        <span>
                          <strong>{matchedBairroAgenda.bairro_nome}:</strong>{" "}
                          {effectiveAgendaMatch.entries
                            .map((e) => `${formatAgendaDayShort(e.dia_semana)} · ${getTurnoDisplay(e)}`)
                            .join(" | ")}
                        </span>
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    data-testid="coco-open-wizard-btn"
                    onClick={() => setIsWizardOpen(true)}
                    className="w-full min-h-[48px] px-5 py-3.5 rounded-2xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] font-display text-xs sm:text-sm font-extrabold uppercase tracking-wide flex items-center justify-center gap-2 cursor-pointer border-0 transition-colors"
                  >
                    <MapPin className="w-4 h-4 shrink-0" />
                    <span>Informar Reciclável / Marcar Ponto</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                      Caminhões Online
                    </div>
                    <div className="font-display text-lg font-extrabold text-[#00E676] mt-0.5">
                      {onlineCount}
                    </div>
                  </div>
                  <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                      Seus Pontos Ativos
                    </div>
                    <div className="font-display text-lg font-extrabold text-white mt-0.5">
                      {aguardandoCount}
                    </div>
                  </div>
                </div>

                {/* Consulta Interativa da Agenda Oficial Côco & Cia (Porta a Porta vs PEVs & Pontos de Coleta) */}
                {agendaBairros.length > 0 && (
                  <div
                    data-testid="coco-weekly-agenda-card"
                    className="rounded-2xl bg-[#121215]/90 border border-zinc-800 p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-mono uppercase tracking-widest text-[#00E676] font-bold">
                          Agenda Oficial · Controle 07.2025
                        </span>
                        <h3 className="font-display text-sm font-extrabold text-white m-0 mt-0.5">
                          Consulte seu bairro, PEV ou ponto
                        </h3>
                      </div>
                    </div>

                    <input
                      type="text"
                      data-testid="coco-agenda-search-input"
                      value={agendaSearchQuery}
                      onChange={(e) => setAgendaSearchQuery(e.target.value)}
                      placeholder="Ex.: PVSul, Itamambuca, Almada, Estufa 2, Sumaré..."
                      className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 focus:border-[#00E676] text-xs text-white placeholder-zinc-500 outline-none"
                    />

                    <div className="flex gap-1.5 flex-wrap">
                      {(
                        [
                          { key: "todos", label: "Todos" },
                          { key: "porta_a_porta", label: "🟢 Porta a Porta" },
                          { key: "pontos_pev", label: "🟡 PEVs & Pontos" },
                        ] as const
                      ).map((tab) => {
                        const active = agendaModalityFilter === tab.key;
                        return (
                          <button
                            key={tab.key}
                            type="button"
                            data-testid={`coco-agenda-filter-${tab.key}`}
                            onClick={() => setAgendaModalityFilter(tab.key)}
                            className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border cursor-pointer transition-colors ${
                              active
                                ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                                : "bg-[#09090B] text-zinc-300 border-zinc-800 hover:border-zinc-600"
                            }`}
                          >
                            {tab.label}
                          </button>
                        );
                      })}
                    </div>

                    {agendaExplorerMatch?.needsDisambiguation && (
                      <div
                        data-testid="coco-agenda-explorer-disambiguation"
                        className="rounded-xl bg-amber-500/10 border border-amber-500/40 p-2.5 text-[11px] text-amber-200 space-y-1.5"
                      >
                        <div className="font-bold">Duas regiões com este nome — escolha abaixo:</div>
                        {agendaExplorerMatch.disambiguationOptions.map((opt) => (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() => setAgendaSearchQuery(opt.canonicalName)}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg bg-[#09090B] border border-amber-400/35 text-white flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <span className="font-bold">{opt.canonicalName}</span>
                            <span className="font-mono text-[#00E676]">
                              {formatAgendaDayShort(opt.entries[0]?.dia_semana)} ·{" "}
                              {opt.entries[0] ? getTurnoDisplay(opt.entries[0]) : ""}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                      {filteredWeeklyAgenda.length === 0 ? (
                        <p className="text-xs text-zinc-500 text-center py-4 m-0">
                          Nenhuma localidade encontrada para "{agendaSearchQuery}".
                        </p>
                      ) : (
                        filteredWeeklyAgenda.slice(0, agendaSearchQuery.trim() ? 20 : 12).map((item) => {
                          const meta = getModalidadeMeta(item.modalidade);
                          const isQuinz = resolveEntryFrequencia(item) === "quinzenal";
                          return (
                            <div
                              key={item.id}
                              data-testid={`coco-agenda-row-${item.id}`}
                              className="rounded-xl bg-[#09090B] border border-zinc-800/90 px-3 py-2 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-white truncate">
                                  {item.bairro_nome}
                                </div>
                                <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                  <span
                                    className={`text-[10px] font-bold ${
                                      meta.tone === "emerald"
                                        ? "text-emerald-400"
                                        : meta.tone === "amber"
                                          ? "text-amber-300"
                                          : "text-sky-300"
                                    }`}
                                  >
                                    {meta.badgeText}
                                  </span>
                                  {isQuinz && (
                                    <span className="text-[10px] font-extrabold text-amber-200 bg-amber-500/20 px-1.5 py-0.5 rounded-full">
                                      ⏱ 15x15 dias
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                <div className="text-[11px] font-mono font-bold text-[#00E676]">
                                  {formatAgendaDayShort(item.dia_semana)}
                                </div>
                                <div className="text-[10px] font-mono text-zinc-400">
                                  {getTurnoDisplay(item)}
                                </div>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>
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
                const isNotCollected = p.status === "nao_coletado" || Boolean(p.naoHouveColeta);
                const showNotCollectedBtn =
                  !isNotCollected &&
                  p.status !== "recusado" &&
                  canReportCocoNotCollected(p.createdAt);

                return (
                  <div
                    key={p.id}
                    data-testid={`coco-morador-ponto-${p.id}`}
                    onClick={() => {
                      if (isValidLatLng(p.lat, p.lng)) {
                        setSelectedCaminhao(null);
                        setSelectedPonto(p);
                        flyMapTo(Number(p.lat), Number(p.lng), 17);
                      }
                    }}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 8,
                      padding: "10px 0",
                      borderBottom: "1px solid rgba(255,255,255,0.07)",
                      cursor: "pointer",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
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
                            color: "rgba(255,255,255,0.45)",
                            marginTop: 2,
                          }}
                        >
                          {isNotCollected ? (
                            <span style={{ color: "#F87171", fontWeight: 600 }}>
                              ⚠️ Reportado: Não houve coleta
                              {p.naoHouveColetaObservacao ? ` · ${p.naoHouveColetaObservacao}` : ""}
                            </span>
                          ) : p.status === "coletado" ? (
                            <span style={{ color: "#10B981", fontWeight: 600 }}>
                              {p.coletaInferida
                                ? "✓ Coleta registrada pela passagem do caminhão"
                                : "✅ Recolhido pela Côco & Cia"}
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
                          background: isNotCollected
                            ? "rgba(239,68,68,0.14)"
                            : p.status === "coletado"
                              ? "rgba(13,184,126,0.12)"
                              : p.status === "confirmado"
                                ? "rgba(13,184,126,0.12)"
                                : p.status === "recusado"
                                  ? "rgba(232,64,64,0.12)"
                                  : "rgba(245,166,35,0.12)",
                          border: `1px solid ${
                            isNotCollected
                              ? "rgba(239,68,68,0.38)"
                              : p.status === "coletado"
                                ? "rgba(13,184,126,0.30)"
                                : p.status === "confirmado"
                                  ? "rgba(13,184,126,0.30)"
                                  : p.status === "recusado"
                                    ? "rgba(232,64,64,0.30)"
                                    : "rgba(245,166,35,0.30)"
                          }`,
                          color: isNotCollected
                            ? "#F87171"
                            : p.status === "coletado"
                              ? "#0DB87E"
                              : p.status === "confirmado"
                                ? "#0DB87E"
                                : p.status === "recusado"
                                  ? "#E84040"
                                  : "#F5A623",
                        }}
                      >
                        {isNotCollected
                          ? "⚠️"
                          : p.status === "coletado"
                            ? "✅"
                            : p.status === "confirmado"
                              ? "🚚"
                              : p.status === "recusado"
                                ? "❌"
                                : "⏳"}
                      </span>
                    </div>

                    {showNotCollectedBtn && (
                      <div style={{ display: "flex", justifyContent: "flex-end" }}>
                        <button
                          type="button"
                          data-testid={`coco-report-not-collected-btn-${p.id}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setNotCollectedError(null);
                            setNotCollectedObs("");
                            setNotCollectedTarget(p);
                          }}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                            padding: "6px 12px",
                            borderRadius: 10,
                            background: "rgba(239,68,68,0.12)",
                            border: "1px solid rgba(239,68,68,0.42)",
                            color: "#FCA5A5",
                            fontFamily: "Syne",
                            fontSize: 11,
                            fontWeight: 800,
                            letterSpacing: "0.04em",
                            cursor: "pointer",
                          }}
                        >
                          <AlertTriangle size={13} />
                          NÃO HOUVE COLETA
                        </button>
                      </div>
                    )}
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
          data-testid="coco-material-dica-modal"
          role="dialog"
          aria-modal="true"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 10200,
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
                setMateriaisSel((prev) =>
                  prev.includes(activeMaterialDica.id) ? prev : [...prev, activeMaterialDica.id],
                );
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

      {/* Modal de 5 Etapas Clicáveis com Multi-Seleção */}
      <CocoCollectionWizardModal
        isOpen={isWizardOpen}
        onClose={() => {
          setIsWizardOpen(false);
          setPontoErrorMsg(null);
        }}
        materiaisSel={materiaisSel}
        onToggleMaterial={(id) => toggleInArray(setMateriaisSel, id)}
        dicasMateriais={dicasMateriais}
        onOpenMaterialDica={(dica) => setActiveMaterialDica(dica)}
        quantidadesSel={quantidadesSel}
        onToggleQuantidade={(id) => toggleInArray(setQuantidadesSel, id)}
        quantidadeExtra={quantidadeExtra}
        onChangeQuantidadeExtra={setQuantidadeExtra}
        localColeta={localColeta}
        onChangeLocalColeta={setLocalColeta}
        localObservacao={localObservacao}
        onChangeLocalObservacao={setLocalObservacao}
        embalagensSel={embalagensSel}
        onToggleEmbalagem={(id) => toggleInArray(setEmbalagensSel, id)}
        fotoFile={fotoFile}
        fotoPreviewUrl={fotoPreviewUrl}
        uploadingPhoto={uploadingPhoto}
        onSelectPhotoFile={handleSelectPhotoFile}
        endereco={endereco}
        onChangeEndereco={(val) => {
          setEndereco(val);
          setSelectedDisambiguatedOpt(null);
          if (pontoErrorMsg) setPontoErrorMsg(null);
        }}
        locatingGps={locatingGps}
        onRequestGps={() => void useGps()}
        matchedBairroAgenda={matchedBairroAgenda}
        agendaMatch={effectiveAgendaMatch}
        onSelectDisambiguatedOption={(opt) => {
          setSelectedDisambiguatedOpt(opt);
          if (!endereco.toLowerCase().includes(opt.canonicalName.toLowerCase())) {
            setEndereco((prev) =>
              prev.trim() ? `${prev.trim()} (${opt.referenciaGeo || opt.canonicalName})` : opt.canonicalName,
            );
          }
        }}
        isBairroHoje={isBairroHoje}
        submitting={submittingPonto}
        errorMessage={pontoErrorMsg}
        onSubmit={() => void confirmarPonto()}
        optionsByGroup={cocoOptionsByGroup}
        allCatalogOptions={cocoAllOptions}
      />

      {/* Modal Dark Gamer/Bet: Confirmar "NÃO HOUVE COLETA" após as 18h (zero window.confirm) */}
      {notCollectedTarget && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="coco-not-collected-modal"
          onClick={() => !submittingNotCollected && setNotCollectedTarget(null)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 10250,
            background: "rgba(0,0,0,0.82)",
            backdropFilter: "blur(6px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
        >
          <div
            className="max-h-[90dvh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: 420,
              background: "#121215",
              border: "1px solid rgba(239,68,68,0.45)",
              borderRadius: 20,
              color: "#F9FAFB",
              boxShadow: "0 20px 50px rgba(0,0,0,0.7)",
            }}
          >
            <div
              style={{
                padding: "18px 20px 14px",
                borderBottom: "1px solid #27272A",
                display: "flex",
                alignItems: "flex-start",
                justifyContent: "space-between",
                gap: 10,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 12,
                    background: "rgba(239,68,68,0.16)",
                    border: "1px solid rgba(239,68,68,0.4)",
                    color: "#F87171",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                  }}
                >
                  <AlertTriangle size={18} />
                </div>
                <div>
                  <h3 style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 800, margin: 0, color: "#FFFFFF" }}>
                    Informar: Não Houve Coleta
                  </h3>
                  <p style={{ fontSize: 12, color: "#A1A1AA", margin: "2px 0 0" }}>
                    {notCollectedTarget.address}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={submittingNotCollected}
                onClick={() => setNotCollectedTarget(null)}
                aria-label="Fechar modal"
                style={{ background: "none", border: "none", color: "#A1A1AA", cursor: "pointer", padding: 4 }}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ padding: "16px 20px", overflowY: "auto" }}>
              <p style={{ fontFamily: "DM Sans", fontSize: 13, color: "#D4D4D8", margin: 0, lineHeight: 1.5 }}>
                Confirma que o material informado neste endereço ainda não foi recolhido hoje? A ocorrência será registrada imediatamente para a gestão da <strong>Côco &amp; Cia</strong>.
              </p>

              <label
                style={{
                  display: "block",
                  fontFamily: "DM Sans",
                  fontSize: 11,
                  fontWeight: 700,
                  textTransform: "uppercase",
                  letterSpacing: "0.08em",
                  color: "#A1A1AA",
                  marginTop: 14,
                  marginBottom: 6,
                }}
              >
                Observação (opcional)
              </label>
              <textarea
                data-testid="coco-not-collected-obs-input"
                rows={3}
                maxLength={400}
                value={notCollectedObs}
                onChange={(e) => setNotCollectedObs(e.target.value)}
                placeholder="Ex.: Saco ficou na calçada desde 08h e o caminhão não passou..."
                style={{
                  width: "100%",
                  borderRadius: 12,
                  background: "#09090B",
                  border: "1px solid #27272A",
                  color: "#FFFFFF",
                  padding: "10px 12px",
                  fontFamily: "DM Sans",
                  fontSize: 13,
                  resize: "none",
                  outline: "none",
                }}
              />

              {notCollectedError && (
                <p
                  data-testid="coco-not-collected-error"
                  style={{
                    marginTop: 10,
                    marginBottom: 0,
                    padding: "8px 10px",
                    borderRadius: 10,
                    background: "rgba(239,68,68,0.12)",
                    border: "1px solid rgba(239,68,68,0.35)",
                    color: "#FCA5A5",
                    fontSize: 12,
                    fontWeight: 600,
                  }}
                >
                  {notCollectedError}
                </p>
              )}
            </div>

            <div
              style={{
                padding: "12px 20px 18px",
                borderTop: "1px solid #27272A",
                display: "flex",
                gap: 8,
              }}
            >
              <button
                type="button"
                disabled={submittingNotCollected}
                onClick={() => setNotCollectedTarget(null)}
                style={{
                  flex: 1,
                  height: 42,
                  borderRadius: 12,
                  background: "#18181B",
                  border: "1px solid #3F3F46",
                  color: "#D4D4D8",
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="coco-not-collected-confirm-btn"
                disabled={submittingNotCollected}
                onClick={() => void handleReportNotCollected()}
                style={{
                  flex: 1.4,
                  height: 42,
                  borderRadius: 12,
                  background: "#EF4444",
                  border: "none",
                  color: "#FFFFFF",
                  fontFamily: "Syne",
                  fontSize: 12,
                  fontWeight: 800,
                  cursor: submittingNotCollected ? "wait" : "pointer",
                }}
              >
                {submittingNotCollected ? "Enviando..." : "Confirmar: Não Houve Coleta"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Compartilhado de Confirmação de Rua & Número via GPS */}
      <GpsAddressNumberModal
        isOpen={Boolean(gpsConfirm)}
        initialAddress={gpsConfirm?.rawAddress || ""}
        onClose={() => setGpsConfirm(null)}
        onConfirm={(confirmed) => {
          if (gpsConfirm) {
            setCoordenadas(gpsConfirm.coords);
          }
          setEndereco(confirmed.fullAddress);
          setGpsConfirm(null);
        }}
      />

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
