import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AdvancedMarker } from "@vis.gl/react-google-maps";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Clock,
  MapPin,
  Navigation,
  Radio,
  RefreshCw,
  Truck,
  X,
} from "lucide-react";
import { getMaterial, getMaterialsList } from "@/mocks/cocoMateriais";
import { useCocoColetaOptions } from "@/hooks/useCocoColetaOptions";
import { resolveCocoMaterialVisual } from "@/lib/cocoOptionsCatalog";
import { CaminhaoMarker, ColetaMarker } from "@/lib/mapIcons";
import { formatDist, haversineKm } from "@/utils/geo";
import {
  COCO_GPS_INFERENCE_RADIUS_M,
  formatGpsRelativeAge,
  getSaoPauloDateParts,
  sortCocoPointsByTruckProximity,
} from "@/lib/cocoGpsInference";
import UBTMap, { isValidLatLng } from "@/components/UBTMap";
import { supabase } from "@/lib/supabase";
import { HmlHeaderAvatarButton } from "@/components/hml/HmlHeaderAvatarButton";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useAccessContext } from "@/hooks/useAccessContext";
import { isCocoCollectorAccount } from "@/lib/accessControl";
import { useSimpleToast } from "@/hooks/useToast2";
import { useGeolocation } from "@/hooks/useGeolocation";
import { trackEvent } from "@/services/AnalyticsService";
import { logSystem } from "@/services/LoggingService";
import Toast from "@/components/auth/Toast";
import { resolveCocoPontoPhotoUrl } from "@/utils/cocoStorage";
import {
  filterOfficialCocoAgendaEntries,
  formatAgendaDayShort,
  getModalidadeMeta,
  getSaoPauloWeekdayName,
  resolveEntryFrequencia,
  resolveEntryTurno,
  sortAgendaEntries,
  type CocoAgendaEntry,
} from "@/lib/cocoAgendaMatcher";

export const COCO_OCCURRENCE_REASONS = [
  "Material não encontrado no local",
  "Local fechado / sem acesso",
  "Material contaminado / fora do padrão",
] as const;

interface CaminhaoVinculado {
  id: string;
  plate: string;
  apelido: string;
  prestador_id?: string | null;
  colaboradores_ids?: string[] | null;
  areas_atendidas?: string[] | null;
  hora_saida?: string | null;
  expectativa_retorno?: string | null;
  status_aprovacao: string;
  is_online?: boolean;
  lat?: number | null;
  lng?: number | null;
  collections_today?: number | null;
  total_collections?: number | null;
}

interface PontoOperacional {
  id: string;
  tomador_id?: string | null;
  lat: number;
  lng: number;
  address: string;
  material: string;
  status: string;
  createdAt: number;
  coletadoAt: number | null;
  coletadoPorNome?: string | null;
  fotoUrl?: string | null;
  horarioPrevisto?: string | null;
  quantidadeEstimada?: string | null;
  localArmazenamento?: string | null;
  caminhaoId?: string | null;
  coletaInferida?: boolean;
  coletaInferidaAt?: number | null;
  coletaInferidaDistanciaM?: number | null;
  naoHouveColeta?: boolean;
}

type CocoTruckTab = "coletar" | "coletados" | "rota";

function normalizeMatchText(value?: string | null): string {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[-–—]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function formatSaoPauloHourMin(tsMs?: number | null): string {
  if (!tsMs || !Number.isFinite(tsMs)) return "--:--";
  try {
    return new Date(tsMs).toLocaleTimeString("pt-BR", {
      timeZone: "America/Sao_Paulo",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "--:--";
  }
}

const CocoOnlinePage = () => {
  const navigate = useNavigate();
  const user = useCurrentUser();
  const { context: accessCtx } = useAccessContext();
  const { toast: toastState, showToast } = useSimpleToast();
  const { allOptions: cocoCatalogOptions } = useCocoColetaOptions();

  const resolvePointMaterials = (raw?: string | null) => {
    const parts = String(raw || "")
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length === 0) return getMaterialsList("misto");
    const seen = new Set<string>();
    const list: Array<{ id: string; nome: string; emoji: string; cor: string }> = [];
    for (const part of parts) {
      const vis = resolveCocoMaterialVisual(part, cocoCatalogOptions);
      if (!seen.has(vis.codigo)) {
        seen.add(vis.codigo);
        list.push({ id: vis.codigo, nome: vis.label, emoji: vis.emoji, cor: vis.cor });
      }
    }
    return list.length > 0 ? list : getMaterialsList(raw);
  };

  const [activeCaminhaoId, setActiveCaminhaoId] = useState<string>(() => {
    try {
      return localStorage.getItem("caminhaoId") || "";
    } catch {
      return "";
    }
  });

  const [caminhao, setCaminhao] = useState<CaminhaoVinculado | null>(null);
  const [myTrucks, setMyTrucks] = useState<CaminhaoVinculado[]>([]);
  const [loadingInit, setLoadingInit] = useState(true);
  const [isOnline, setIsOnline] = useState(false);
  const [pontos, setPontos] = useState<PontoOperacional[]>([]);
  const [myLocation, setMyLocation] = useState({ lat: -23.4332, lng: -45.0834 });
  const [collectionsToday, setCollectionsToday] = useState(0);
  const [selectedPonto, setSelectedPonto] = useState<PontoOperacional | null>(null);
  const [selectedPhotoUrl, setSelectedPhotoUrl] = useState<string | null>(null);
  const [occurrenceTarget, setOccurrenceTarget] = useState<PontoOperacional | null>(null);
  const [occurrenceReason, setOccurrenceReason] = useState<string>(COCO_OCCURRENCE_REASONS[0]);
  const [submittingOccurrence, setSubmittingOccurrence] = useState(false);
  const [todayOfficialAgenda, setTodayOfficialAgenda] = useState<CocoAgendaEntry[]>([]);
  const [mounted, setMounted] = useState(false);
  const [activeTab, setActiveTab] = useState<CocoTruckTab>("coletar");
  const [bairroFilter, setBairroFilter] = useState<string | null>(null);
  const [confirmingPontoId, setConfirmingPontoId] = useState<string | null>(null);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [lastGpsSentAt, setLastGpsSentAt] = useState<number | null>(null);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const wakeLockSentinelRef = useRef<any>(null);
  const lastGpsInferenceRef = useRef<{ lat: number; lng: number; at: number } | null>(null);
  const inferringGpsRef = useRef(false);
  const prevColetarOrderRef = useRef<string[]>([]);
  const pontosVersionRef = useRef(0);

  const todayWeekdayName = useMemo(() => getSaoPauloWeekdayName(), []);
  const todayManhaRoutes = useMemo(
    () =>
      sortAgendaEntries(
        todayOfficialAgenda.filter((item) => resolveEntryTurno(item) === "manha"),
      ),
    [todayOfficialAgenda],
  );
  const todayTardeRoutes = useMemo(
    () =>
      sortAgendaEntries(
        todayOfficialAgenda.filter((item) => resolveEntryTurno(item) === "tarde"),
      ),
    [todayOfficialAgenda],
  );

  useEffect(() => {
    let active = true;
    if (!selectedPonto?.fotoUrl) {
      setSelectedPhotoUrl(null);
      return;
    }
    resolveCocoPontoPhotoUrl(selectedPonto.fotoUrl).then((url) => {
      if (active) setSelectedPhotoUrl(url);
    });
    return () => {
      active = false;
    };
  }, [selectedPonto?.id, selectedPonto?.fotoUrl]);

  const { coords: geoCoords } = useGeolocation(isOnline, { skipReverseGeocode: true });

  // Screen Wake Lock automático enquanto o caminhão estiver ONLINE (com re-aquisição ao voltar ao primeiro plano)
  useEffect(() => {
    let cancelled = false;

    const releaseWakeLock = async () => {
      const sentinel = wakeLockSentinelRef.current;
      wakeLockSentinelRef.current = null;
      if (sentinel && typeof sentinel.release === "function") {
        try {
          await sentinel.release();
        } catch {
          // ignore
        }
      }
      if (!cancelled) {
        setWakeLockActive(false);
      }
    };

    const requestWakeLock = async () => {
      if (cancelled || !isOnline) return;
      const wl = typeof navigator !== "undefined" ? (navigator as any).wakeLock : null;
      if (!wl || typeof wl.request !== "function") {
        setWakeLockActive(false);
        return;
      }
      try {
        const sentinel = await wl.request("screen");
        if (cancelled) {
          await sentinel?.release?.().catch?.(() => undefined);
          return;
        }
        wakeLockSentinelRef.current = sentinel;
        setWakeLockActive(true);
        if (typeof sentinel?.addEventListener === "function") {
          sentinel.addEventListener("release", () => {
            if (wakeLockSentinelRef.current === sentinel) {
              wakeLockSentinelRef.current = null;
            }
            if (!cancelled) {
              setWakeLockActive(false);
            }
          });
        }
      } catch {
        if (!cancelled) {
          setWakeLockActive(false);
        }
      }
    };

    const handleVisibilityChange = () => {
      if (
        typeof document !== "undefined" &&
        document.visibilityState === "visible" &&
        isOnline &&
        !wakeLockSentinelRef.current
      ) {
        void requestWakeLock();
      }
    };

    if (isOnline) {
      void requestWakeLock();
      if (typeof document !== "undefined") {
        document.addEventListener("visibilitychange", handleVisibilityChange);
      }
    } else {
      void releaseWakeLock();
    }

    return () => {
      cancelled = true;
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
      }
      const sentinel = wakeLockSentinelRef.current;
      wakeLockSentinelRef.current = null;
      if (sentinel && typeof sentinel.release === "function") {
        Promise.resolve()
          .then(() => sentinel.release())
          .catch(() => undefined);
      }
    };
  }, [isOnline]);

  // Ticker de 1s para manter "último envio há Xs" atualizado enquanto ONLINE
  useEffect(() => {
    if (!isOnline) return;
    setNowTick(Date.now());
    const id = window.setInterval(() => {
      setNowTick(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [isOnline]);

  useEffect(() => {
    setMounted(true);
  }, []);

  // 1. Carregar vínculo de colaborador e caminhões vinculados (colaboradores_ids ou prestador_id)
  const fetchLinkedTrucks = async () => {
    if (!user.uid) return;
    try {
      const [{ data: colabData }, { data: allApprovedTrucks, error }] = await Promise.all([
        supabase
          .from("coco_colaboradores")
          .select("id, nome, perfil, is_ativo, status_aprovacao")
          .eq("user_id", user.uid)
          .eq("is_ativo", true)
          .eq("status_aprovacao", "aprovado")
          .maybeSingle(),
        supabase
          .from("coco_caminhoes")
          .select(
            "id, plate, apelido, prestador_id, colaboradores_ids, areas_atendidas, hora_saida, expectativa_retorno, status_aprovacao, is_online, lat, lng, collections_today, total_collections"
          )
          .eq("status_aprovacao", "approved")
          .order("created_at", { ascending: false }),
      ]);

      if (error) throw error;

      const colabId = colabData?.id || null;
      const isAdminOrGestao =
        user.role === "admin" ||
        user.role === "super_admin" ||
        user.role === "superadmin" ||
        user.role === "cocoecia" ||
        user.role === "cocoecia-dirigentes" ||
        accessCtx?.global_role === "super_admin" ||
        accessCtx?.global_role === "admin" ||
        colabData?.perfil === "alta_gestao";

      const linked = (allApprovedTrucks || []).filter((tr: any) => {
        if (tr.prestador_id === user.uid) return true;
        if (colabId && Array.isArray(tr.colaboradores_ids) && tr.colaboradores_ids.includes(colabId)) {
          return true;
        }
        return isAdminOrGestao;
      }) as CaminhaoVinculado[];

      // Fallback amigável: se é coletor aprovado em association_memberships e existe apenas 1 caminhão aprovado,
      // permite visualizar caso o admin ainda esteja vinculando colaboradores_ids.
      const effectiveLinked =
        linked.length > 0
          ? linked
          : isCocoCollectorAccount(accessCtx) && (allApprovedTrucks || []).length === 1
            ? (allApprovedTrucks as CaminhaoVinculado[])
            : [];

      setMyTrucks(effectiveLinked);

      // Resolver caminhão ativo
      let targetId = activeCaminhaoId;
      if (targetId && !effectiveLinked.some((t) => t.id === targetId)) {
        targetId = "";
        localStorage.removeItem("caminhaoId");
      }
      if (!targetId && effectiveLinked.length === 1) {
        targetId = effectiveLinked[0].id;
        localStorage.setItem("caminhaoId", targetId);
        setActiveCaminhaoId(targetId);
      }

      if (targetId) {
        const found = effectiveLinked.find((t) => t.id === targetId) || null;
        setCaminhao(found);
        if (found) {
          setIsOnline(Boolean(found.is_online));
          setCollectionsToday(found.collections_today || 0);
          if (found.lat && found.lng) {
            setMyLocation({ lat: Number(found.lat), lng: Number(found.lng) });
          }
        }
      } else {
        setCaminhao(null);
      }
    } catch (err) {
      console.error("Erro ao carregar caminhões vinculados:", err);
    } finally {
      setLoadingInit(false);
    }
  };

  // 2. Carregar pontos pendentes/não recolhidos e coletas concluídas hoje (GPS + Manuais, America/Sao_Paulo)
  const fetchPontos = async () => {
    const reqVersion = ++pontosVersionRef.current;
    try {
      const { data, error } = await supabase
        .from("coco_pontos")
        .select(
          "id, tomador_id, lat, lng, address, material, status, created_at, coletado_at, coletado_por_nome, foto_url, horario_previsto, quantidade_estimada, local_armazenamento, caminhao_id, coleta_inferida, coleta_inferida_at, coleta_inferida_distancia_m, nao_houve_coleta"
        )
        .in("status", ["aguardando", "confirmado", "nao_coletado", "coletado"])
        .order("created_at", { ascending: true });

      if (error) throw error;
      if (reqVersion !== pontosVersionRef.current) return;
      if (data) {
        const todaySp = getSaoPauloDateParts().dateKey;
        const filtered = data.filter((p: any) => {
          if (
            p.status === "aguardando" ||
            p.status === "confirmado" ||
            p.status === "nao_coletado"
          ) {
            return true;
          }
          if (p.status === "coletado" && !p.nao_houve_coleta) {
            const refIso = p.coletado_at || p.coleta_inferida_at || p.created_at;
            if (!refIso) return true;
            const refDay = getSaoPauloDateParts(new Date(refIso)).dateKey;
            const createdDay = p.created_at
              ? getSaoPauloDateParts(new Date(p.created_at)).dateKey
              : "";
            return refDay === todaySp || createdDay === todaySp;
          }
          return false;
        });

        setPontos(
          filtered.map((p: any) => ({
            id: p.id,
            tomador_id: p.tomador_id,
            lat: Number(p.lat),
            lng: Number(p.lng),
            address: p.address || "Endereço não informado",
            material: p.material || "misto",
            status: p.status,
            createdAt: new Date(p.created_at).getTime(),
            coletadoAt: p.coletado_at ? new Date(p.coletado_at).getTime() : null,
            coletadoPorNome: p.coletado_por_nome ?? null,
            fotoUrl: p.foto_url,
            horarioPrevisto: p.horario_previsto,
            quantidadeEstimada: p.quantidade_estimada,
            localArmazenamento: p.local_armazenamento,
            caminhaoId: p.caminhao_id,
            coletaInferida: Boolean(p.coleta_inferida),
            coletaInferidaAt: p.coleta_inferida_at ? new Date(p.coleta_inferida_at).getTime() : null,
            coletaInferidaDistanciaM:
              p.coleta_inferida_distancia_m != null ? Number(p.coleta_inferida_distancia_m) : null,
            naoHouveColeta: Boolean(p.nao_houve_coleta),
          }))
        );
      }
    } catch (err) {
      console.error("Erro ao buscar pontos de coleta:", err);
    }
  };

  const fetchTodayOfficialAgenda = async () => {
    try {
      const { data, error } = await supabase
        .from("coco_agenda_bairros")
        .select("*")
        .eq("is_active", true)
        .eq("dia_semana", todayWeekdayName);
      if (!error && Array.isArray(data)) {
        setTodayOfficialAgenda(filterOfficialCocoAgendaEntries(data as CocoAgendaEntry[]));
      }
    } catch (err) {
      console.warn("Erro ao carregar rota oficial do dia:", err);
    }
  };

  useEffect(() => {
    if (!user.uid) {
      if (!user.isLoading) setLoadingInit(false);
      return;
    }
    fetchLinkedTrucks();
    fetchPontos();
    fetchTodayOfficialAgenda();

    const channelPontos = supabase
      .channel("realtime-pontos-online-v2")
      .on("postgres_changes", { event: "*", schema: "public", table: "coco_pontos" }, () => {
        fetchPontos();
      })
      .subscribe();

    const channelTrucks = supabase
      .channel("realtime-caminhoes-online-v2")
      .on("postgres_changes", { event: "*", schema: "public", table: "coco_caminhoes" }, () => {
        fetchLinkedTrucks();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channelPontos);
      supabase.removeChannel(channelTrucks);
    };
  }, [user.uid, user.isLoading, activeCaminhaoId]);

  useEffect(() => {
    if (!isOnline || !geoCoords || !activeCaminhaoId) return;

    setMyLocation({ lat: geoCoords.lat, lng: geoCoords.lng });
    const sentIso = new Date().toISOString();
    supabase
      .from("coco_caminhoes")
      .update({ lat: geoCoords.lat, lng: geoCoords.lng, updated_at: sentIso })
      .eq("id", activeCaminhaoId)
      .then(({ error }) => {
        if (error) {
          console.warn("Erro ao atualizar GPS do caminhão:", error.message);
        } else {
          setLastGpsSentAt(Date.now());
        }
      });

    // Inferência automática de coleta por passagem GPS (com throttle seguro: 8s ou >= 15m)
    const nowMs = Date.now();
    const prev = lastGpsInferenceRef.current;
    const movedMeters = prev
      ? haversineKm(prev.lat, prev.lng, geoCoords.lat, geoCoords.lng) * 1000
      : Number.POSITIVE_INFINITY;
    const elapsedMs = prev ? nowMs - prev.at : Number.POSITIVE_INFINITY;

    if (inferringGpsRef.current || (elapsedMs < 8000 && movedMeters < 15)) {
      return;
    }

    lastGpsInferenceRef.current = { lat: geoCoords.lat, lng: geoCoords.lng, at: nowMs };
    inferringGpsRef.current = true;

    Promise.resolve()
      .then(() =>
        (supabase as any).rpc("coco_infer_collections_from_truck_gps", {
          p_lat: geoCoords.lat,
          p_lng: geoCoords.lng,
          p_radius_m: COCO_GPS_INFERENCE_RADIUS_M,
          p_caminhao_id: activeCaminhaoId,
        }),
      )
      .then((res: any) => {
        const inferredCount = Number(res?.data?.inferred_count || 0);
        if (!res?.error && inferredCount > 0) {
          setCollectionsToday((curr) => curr + inferredCount);
          void fetchPontos();
          trackEvent("pickup_inferred_gps", "operational", {
            vertical: "coco",
            inferred_count: inferredCount,
            caminhao_id: activeCaminhaoId,
          });
          logSystem("INFO", "COCO", "pickup_inferred_gps", "success", undefined, undefined, undefined, {
            inferred_count: inferredCount,
            caminhao_id: activeCaminhaoId,
          });
          showToast(
            inferredCount === 1
              ? "✓ Coleta inferida automaticamente por GPS!"
              : `✓ ${inferredCount} coletas inferidas automaticamente por GPS!`,
          );
        }
      })
      .catch((err: any) => {
        console.warn("Erro na inferência automática GPS:", err?.message || err);
      })
      .finally(() => {
        inferringGpsRef.current = false;
      });
  }, [isOnline, geoCoords?.lat, geoCoords?.lng, activeCaminhaoId]);

  const toggleOnline = async () => {
    if (!activeCaminhaoId) return;
    const next = !isOnline;
    setIsOnline(next);
    if (!next) {
      lastGpsInferenceRef.current = null;
    }
    try {
      const { error } = await supabase
        .from("coco_caminhoes")
        .update({ is_online: next, updated_at: new Date().toISOString() })
        .eq("id", activeCaminhaoId);
      if (error) throw error;
      showToast(next ? "🟢 Caminhão ONLINE na rota (inferência GPS ativa)!" : "⚪ Caminhão OFFLINE.");
    } catch (err: any) {
      setIsOnline(!next);
      showToast(`Erro ao alterar status: ${err?.message || "tente novamente"}`);
    }
  };

  // Registrar ocorrência / recusa (status = 'recusado') sem alert/confirm nativo
  const handleConfirmOccurrence = async () => {
    const ponto = occurrenceTarget;
    if (!ponto || submittingOccurrence || !occurrenceReason.trim()) return;
    setSubmittingOccurrence(true);
    const startTime = Date.now();
    try {
      let rpcDone = false;
      if (typeof (supabase as any).rpc === "function") {
        const { error: rpcErr } = await (supabase as any).rpc("registrar_ocorrencia_ponto_coco", {
          p_ponto_id: ponto.id,
          p_motivo: occurrenceReason.trim(),
          p_caminhao_id: activeCaminhaoId || null,
        });
        if (!rpcErr) {
          rpcDone = true;
        } else if (!/does not exist|Could not find the function/i.test(String(rpcErr.message || ""))) {
          throw rpcErr;
        }
      }

      if (!rpcDone) {
        const { error: updErr } = await supabase
          .from("coco_pontos")
          .update({
            status: "recusado",
            motivo_ocorrencia: occurrenceReason.trim(),
            caminhao_id: activeCaminhaoId || ponto.caminhaoId || null,
          } as any)
          .eq("id", ponto.id);
        if (updErr) throw updErr;
      }

      pontosVersionRef.current++;
      setPontos((prev) => prev.filter((item) => item.id !== ponto.id));
      if (selectedPonto?.id === ponto.id) {
        setSelectedPonto(null);
      }
      setOccurrenceTarget(null);

      const duration = Date.now() - startTime;
      logSystem("INFO", "COCO", "pickup_occurrence_recorded", "success", duration, undefined, undefined, {
        ponto_id: ponto.id,
        motivo: occurrenceReason.trim(),
      });
      showToast(`⚠️ Ocorrência registrada: ${occurrenceReason.trim()}`);
    } catch (err: any) {
      logSystem("ERROR", "COCO", "pickup_occurrence_recorded", "failed", undefined, err?.message, err?.code, {
        ponto_id: ponto.id,
      });
      showToast(`Erro ao registrar ocorrência: ${err?.message || "tente novamente"}`);
    } finally {
      setSubmittingOccurrence(false);
    }
  };

  // Baixa manual explícita pelo motorista ("Confirmar coleta"): grava status = 'coletado' + coleta_inferida = false
  const handleManualConfirmCollection = async (ponto: PontoOperacional) => {
    if (!ponto || confirmingPontoId) return;
    setConfirmingPontoId(ponto.id);
    const startTime = Date.now();
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();
    try {
      const { error } = await supabase
        .from("coco_pontos")
        .update({
          status: "coletado",
          coleta_inferida: false,
          coleta_inferida_at: null,
          coleta_inferida_distancia_m: null,
          coletado_at: nowIso,
          coletado_por: user.uid || null,
          coletado_por_nome: user.name || null,
          caminhao_id: activeCaminhaoId || ponto.caminhaoId || null,
          nao_houve_coleta: false,
        } as any)
        .eq("id", ponto.id);
      if (error) throw error;

      pontosVersionRef.current++;
      setPontos((prev) =>
        prev.map((item) =>
          item.id === ponto.id
            ? {
                ...item,
                status: "coletado",
                coletaInferida: false,
                coletaInferidaAt: null,
                coletaInferidaDistanciaM: null,
                coletadoAt: nowMs,
                coletadoPorNome: user.name || null,
                caminhaoId: activeCaminhaoId || item.caminhaoId || null,
                naoHouveColeta: false,
              }
            : item,
        ),
      );
      setCollectionsToday((curr) => curr + 1);
      if (selectedPonto?.id === ponto.id) {
        setSelectedPonto(null);
      }

      const duration = Date.now() - startTime;
      trackEvent("pickup_confirmed_manual", "operational", {
        vertical: "coco",
        ponto_id: ponto.id,
        caminhao_id: activeCaminhaoId || null,
      });
      logSystem("INFO", "COCO", "pickup_confirmed_manual", "success", duration, undefined, undefined, {
        ponto_id: ponto.id,
        caminhao_id: activeCaminhaoId || null,
      });
      showToast("✋ Coleta confirmada manualmente!");
    } catch (err: any) {
      logSystem("ERROR", "COCO", "pickup_confirmed_manual", "failed", undefined, err?.message, err?.code, {
        ponto_id: ponto.id,
      });
      showToast(`Erro ao confirmar coleta: ${err?.message || "tente novamente"}`);
    } finally {
      setConfirmingPontoId(null);
    }
  };

  // Separação operacional: Coletar (pendentes/não recolhidos) vs Coletados hoje (GPS + Manuais)
  const allPendingPontos = useMemo(
    () =>
      pontos.filter(
        (p) =>
          p.status === "aguardando" ||
          p.status === "confirmado" ||
          p.status === "nao_coletado",
      ),
    [pontos],
  );

  const collectedTodayPontos = useMemo(
    () =>
      pontos
        .filter((p) => p.status === "coletado")
        .sort(
          (a, b) =>
            (b.coletadoAt ?? b.coletaInferidaAt ?? b.createdAt) -
            (a.coletadoAt ?? a.coletaInferidaAt ?? a.createdAt),
        ),
    [pontos],
  );

  const collectedGpsCount = useMemo(
    () => collectedTodayPontos.filter((p) => Boolean(p.coletaInferida)).length,
    [collectedTodayPontos],
  );
  const collectedManualCount = useMemo(
    () => collectedTodayPontos.filter((p) => !p.coletaInferida).length,
    [collectedTodayPontos],
  );

  const matchesBairroEntry = (
    address: string,
    bairroNome: string,
    apelidos?: string[] | null,
  ): boolean => {
    const normAddr = normalizeMatchText(address);
    if (!normAddr) return false;
    const candidates = [bairroNome, ...(Array.isArray(apelidos) ? apelidos : [])]
      .map((c) => normalizeMatchText(c))
      .filter((c) => c.length >= 3);
    return candidates.some((term) => normAddr.includes(term));
  };

  const filteredPendingPontos = useMemo(() => {
    if (!bairroFilter) return allPendingPontos;
    const matchedAgenda = todayOfficialAgenda.find(
      (a) => normalizeMatchText(a.bairro_nome) === normalizeMatchText(bairroFilter),
    );
    return allPendingPontos.filter((p) =>
      matchesBairroEntry(p.address, bairroFilter, matchedAgenda?.apelidos),
    );
  }, [allPendingPontos, bairroFilter, todayOfficialAgenda]);

  // Reordenação viva por GPS (prioridade de mesma rua <= 300m + histerese anti-pulo >= 25m)
  const sortedPendingEntries = useMemo(() => {
    const ordered = sortCocoPointsByTruckProximity({
      points: filteredPendingPontos,
      truckLocation: myLocation,
      previousOrderIds: prevColetarOrderRef.current,
    });
    return ordered;
  }, [filteredPendingPontos, myLocation.lat, myLocation.lng]);

  useEffect(() => {
    prevColetarOrderRef.current = sortedPendingEntries.map((e) => e.point.id);
  }, [sortedPendingEntries]);

  const sortedPontos = useMemo(
    () => sortedPendingEntries.map((e) => e.point),
    [sortedPendingEntries],
  );

  const getBairroProgress = (entry: CocoAgendaEntry) => {
    const toCollect = allPendingPontos.filter((p) =>
      matchesBairroEntry(p.address, entry.bairro_nome, entry.apelidos),
    ).length;
    const collected = collectedTodayPontos.filter((p) =>
      matchesBairroEntry(p.address, entry.bairro_nome, entry.apelidos),
    ).length;
    return { toCollect, collected };
  };

  const handleSelectTruck = (truck: CaminhaoVinculado) => {
    localStorage.setItem("caminhaoId", truck.id);
    setActiveCaminhaoId(truck.id);
    setCaminhao(truck);
    setIsOnline(Boolean(truck.is_online));
    setCollectionsToday(truck.collections_today || 0);
  };

  const handleTrocarVeiculo = async () => {
    if (isOnline && activeCaminhaoId) {
      await toggleOnline();
    }
    localStorage.removeItem("caminhaoId");
    setActiveCaminhaoId("");
    setCaminhao(null);
  };

  if (loadingInit) {
    return (
      <div
        style={{
          minHeight: "100svh",
          background: "#0B0F14",
          color: "#9CA3AF",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontFamily: "DM Sans",
        }}
      >
        Carregando Central de Coletas...
      </div>
    );
  }

  // Tela de Seleção de Caminhão (quando vinculado a 0 ou múltiplos veículos)
  if (!caminhao) {
    return (
      <div
        style={{
          minHeight: "100svh",
          background: "#0B0F14",
          color: "#F9FAFB",
          padding: "48px 18px 112px",
          fontFamily: "DM Sans",
        }}
      >
        <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 24 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
          <button
            type="button"
            onClick={() => navigate("/app/prestador/home")}
            style={{
              width: 40,
              height: 40,
              borderRadius: 999,
              background: "#111827",
              border: "1px solid rgba(16,185,129,0.30)",
              color: "#FFFFFF",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              flexShrink: 0,
            }}
          >
            <ArrowLeft size={19} />
          </button>
          <div>
            <span style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.14em", color: "#10B981" }}>
              Côco &amp; Cia · Operação de Campo
            </span>
            <h1 style={{ fontFamily: "Syne", fontSize: 19, fontWeight: 700, margin: 0, color: "#FFFFFF" }}>
              Meus Caminhões &amp; Rotas
            </h1>
          </div>
          </div>
          <HmlHeaderAvatarButton />
        </header>

        {myTrucks.length === 0 ? (
          <div
            style={{
              background: "#111827",
              border: "1px solid rgba(16,185,129,0.28)",
              borderRadius: 18,
              padding: 28,
              textAlign: "center",
              maxWidth: 440,
              margin: "32px auto",
            }}
          >
            <Truck size={40} color="#10B981" style={{ margin: "0 auto 12px" }} />
            <h2 style={{ fontFamily: "Syne", fontSize: 18, fontWeight: 700, color: "#FFFFFF", margin: 0 }}>
              Nenhum caminhão vinculado ainda
            </h2>
            <p style={{ fontSize: 13, color: "#9CA3AF", marginTop: 8, lineHeight: 1.5 }}>
              Peça ao administrativo da <strong>Côco &amp; Cia</strong> para vincular você a um veículo em <strong>Gestão de Frota</strong>.
            </p>
            <button
              type="button"
              onClick={fetchLinkedTrucks}
              style={{
                marginTop: 18,
                padding: "11px 18px",
                borderRadius: 12,
                background: "#10B981",
                color: "#0B0F14",
                border: "none",
                fontFamily: "Syne",
                fontWeight: 700,
                fontSize: 13,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
              }}
            >
              <RefreshCw size={15} /> Verificar Vínculos
            </button>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 520, margin: "0 auto" }}>
            {myTrucks.map((tr) => (
              <div
                key={tr.id}
                onClick={() => handleSelectTruck(tr)}
                style={{
                  background: "#111827",
                  border: "1px solid rgba(16,185,129,0.32)",
                  boxShadow: "0 0 22px rgba(16,185,129,0.08)",
                  borderRadius: 18,
                  padding: 18,
                  cursor: "pointer",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                    <div
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 12,
                        background: "rgba(16,185,129,0.14)",
                        color: "#10B981",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Truck size={22} />
                    </div>
                    <div>
                      <div style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 700, color: "#FFFFFF" }}>
                        {tr.apelido}
                      </div>
                      <div style={{ fontFamily: "monospace", fontSize: 12, color: "#10B981" }}>
                        {tr.plate}
                      </div>
                    </div>
                  </div>
                  <span
                    style={{
                      fontSize: 10,
                      fontWeight: 700,
                      textTransform: "uppercase",
                      letterSpacing: "0.08em",
                      padding: "4px 10px",
                      borderRadius: 999,
                      background: tr.is_online ? "rgba(16,185,129,0.18)" : "rgba(255,255,255,0.07)",
                      color: tr.is_online ? "#10B981" : "#9CA3AF",
                    }}
                  >
                    {tr.is_online ? "ONLINE" : "OFFLINE"}
                  </span>
                </div>

                {(tr.hora_saida || tr.expectativa_retorno) && (
                  <div style={{ marginTop: 10, display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "#D1D5DB", fontFamily: "monospace" }}>
                    <Clock size={13} color="#10B981" />
                    Saída: {tr.hora_saida || "--:--"} → Retorno: {tr.expectativa_retorno || "--:--"}
                  </div>
                )}

                {tr.areas_atendidas && tr.areas_atendidas.length > 0 && (
                  <div style={{ marginTop: 10, display: "flex", flexWrap: "wrap", gap: 5 }}>
                    {tr.areas_atendidas.map((b, idx) => (
                      <span
                        key={`${b}-${idx}`}
                        style={{
                          fontSize: 11,
                          padding: "3px 8px",
                          borderRadius: 6,
                          background: "#0B0F14",
                          border: "1px solid rgba(16,185,129,0.25)",
                          color: "#E5E7EB",
                        }}
                      >
                        <strong style={{ color: "#10B981" }}>{idx + 1}º</strong> {b}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        <Toast message={toastState.msg} visible={toastState.visible} />
      </div>
    );
  }

  const rotaOrdenada = caminhao.areas_atendidas || [];

  return (
    <div style={{ minHeight: "100svh", background: "#0B0F14", color: "#F9FAFB", position: "relative" }}>
      {/* Botão Voltar */}
      <button
        type="button"
        onClick={() => navigate("/app/prestador/home")}
        aria-label="voltar"
        style={{
          position: "absolute",
          top: 16,
          left: 16,
          zIndex: 1020,
          width: 40,
          height: 40,
          borderRadius: 999,
          background: "rgba(11,15,20,0.88)",
          border: "1px solid rgba(16,185,129,0.35)",
          color: "#FFFFFF",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          cursor: "pointer",
        }}
      >
        <ArrowLeft size={19} />
      </button>

      {/* Mapa Operacional */}
      <div style={{ height: "42svh", position: "relative" }}>
        {mounted && (
          <UBTMap
            center={{ lat: myLocation.lat, lng: myLocation.lng }}
            zoom={14}
            style={{ width: "100%", height: "100%" }}
          >
            <AdvancedMarker position={{ lat: myLocation.lat, lng: myLocation.lng }}>
              <CaminhaoMarker isOnline={isOnline} />
            </AdvancedMarker>
            {sortedPontos.map((p) => {
              if (!isValidLatLng(p.lat, p.lng)) return null;
              return (
                <AdvancedMarker
                  key={p.id}
                  position={{ lat: p.lat, lng: p.lng }}
                  onClick={() => setSelectedPonto(p)}
                >
                  <ColetaMarker material={p.material} />
                </AdvancedMarker>
              );
            })}
          </UBTMap>
        )}
      </div>

      {/* Painel Dark Gamer / Bets de Operação */}
      <div
        style={{
          position: "relative",
          marginTop: -20,
          zIndex: 1010,
          background: "#0B0F14",
          borderTop: "1px solid rgba(16,185,129,0.35)",
          borderRadius: "24px 24px 0 0",
          padding: "16px 18px 96px",
          minHeight: "60svh",
          boxShadow: "0 -10px 30px rgba(0,0,0,0.55)",
        }}
      >
        <div
          style={{
            width: 42,
            height: 4,
            borderRadius: 999,
            background: "rgba(16,185,129,0.35)",
            margin: "0 auto 14px",
          }}
        />

        {/* Card do Caminhão + Toggle Online/Offline + Rota Ordenada + Horários */}
        <div
          style={{
            background: "#111827",
            border: "1px solid rgba(16,185,129,0.30)",
            borderRadius: 16,
            padding: 16,
            boxShadow: "0 0 24px rgba(16,185,129,0.08)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <div
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 12,
                  background: "rgba(16,185,129,0.16)",
                  color: "#10B981",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Truck size={20} />
              </div>
              <div>
                <div style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 700, color: "#FFFFFF" }}>
                  {caminhao.apelido}
                </div>
                <div style={{ fontFamily: "monospace", fontSize: 12, color: "#10B981" }}>
                  {caminhao.plate} · Coletas hoje: {collectionsToday}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={toggleOnline}
              style={{
                padding: "8px 14px",
                borderRadius: 999,
                border: "1px solid",
                borderColor: isOnline ? "#10B981" : "rgba(255,255,255,0.18)",
                background: isOnline ? "rgba(16,185,129,0.18)" : "rgba(255,255,255,0.06)",
                color: isOnline ? "#10B981" : "#9CA3AF",
                fontFamily: "Syne",
                fontSize: 11,
                fontWeight: 700,
                textTransform: "uppercase",
                letterSpacing: "0.08em",
                cursor: "pointer",
              }}
            >
              {isOnline ? "● ONLINE" : "○ OFFLINE"}
            </button>
          </div>

          {/* Banner informativo: Coleta automática por passagem GPS */}
          <div
            data-testid="coco-gps-inference-banner"
            style={{
              marginTop: 12,
              padding: "9px 12px",
              borderRadius: 10,
              background: isOnline ? "rgba(16,185,129,0.10)" : "rgba(255,255,255,0.04)",
              border: `1px solid ${isOnline ? "rgba(16,185,129,0.32)" : "rgba(255,255,255,0.10)"}`,
              display: "flex",
              alignItems: "center",
              gap: 8,
              fontSize: 11,
              color: isOnline ? "#A7F3D0" : "#9CA3AF",
              lineHeight: 1.4,
            }}
          >
            <Radio size={14} color={isOnline ? "#10B981" : "#9CA3AF"} style={{ flexShrink: 0 }} />
            <span>
              {isOnline
                ? `Inferência automática por GPS ativa (raio ${COCO_GPS_INFERENCE_RADIUS_M}m): basta dirigir pela rota — sem precisar confirmar coletas manualmente.`
                : "Fique ONLINE para ativar o registro automático de coletas pela passagem do GPS do caminhão."}
            </span>
          </div>

          {/* Telemetria de campo em tempo real + Screen Wake Lock + aviso operacional */}
          {isOnline && (
            <div
              data-testid="coco-field-telemetry-card"
              style={{
                marginTop: 10,
                padding: "10px 12px",
                borderRadius: 10,
                background: "#0B0F14",
                border: "1px solid rgba(0,230,118,0.28)",
                display: "flex",
                flexDirection: "column",
                gap: 6,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                <span
                  data-testid="coco-gps-last-send-status"
                  style={{
                    fontSize: 11,
                    fontFamily: "monospace",
                    fontWeight: 700,
                    color: "#00E676",
                  }}
                >
                  GPS ativo · último envio {lastGpsSentAt ? formatGpsRelativeAge(lastGpsSentAt, nowTick) : "aguardando sinal"}
                </span>
                {wakeLockActive && (
                  <span
                    data-testid="coco-wakelock-badge"
                    style={{
                      fontSize: 10,
                      fontWeight: 800,
                      textTransform: "uppercase",
                      letterSpacing: "0.06em",
                      padding: "2px 8px",
                      borderRadius: 999,
                      background: "rgba(0,230,118,0.16)",
                      border: "1px solid rgba(0,230,118,0.45)",
                      color: "#00E676",
                    }}
                  >
                    Tela mantida acesa
                  </span>
                )}
              </div>
              <p
                data-testid="coco-keep-screen-open-notice"
                style={{
                  margin: 0,
                  fontSize: 11,
                  color: "#D1D5DB",
                  lineHeight: 1.4,
                }}
              >
                Mantenha esta tela aberta no painel do caminhão para o mapa atualizar o trajeto em tempo real.
              </p>
            </div>
          )}

          {/* Horários de Saída / Retorno */}
          {(caminhao.hora_saida || caminhao.expectativa_retorno) && (
            <div
              style={{
                marginTop: 12,
                padding: "8px 12px",
                borderRadius: 10,
                background: "#0B0F14",
                border: "1px solid rgba(255,255,255,0.08)",
                display: "flex",
                alignItems: "center",
                gap: 8,
                fontSize: 12,
                fontFamily: "monospace",
                color: "#E5E7EB",
              }}
            >
              <Clock size={14} color="#10B981" />
              <span>Saída: {caminhao.hora_saida || "--:--"}</span>
              <span style={{ color: "#6B7280" }}>→</span>
              <span>Retorno previsto: {caminhao.expectativa_retorno || "--:--"}</span>
            </div>
          )}

          {/* Rota Ordenada (Bairro a Bairro) */}
          {rotaOrdenada.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  textTransform: "uppercase",
                  letterSpacing: "0.12em",
                  color: "#10B981",
                  display: "block",
                  marginBottom: 6,
                }}
              >
                Rota Ordenada (Bairro a Bairro)
              </span>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                {rotaOrdenada.map((b, idx) => (
                  <span
                    key={`${b}-${idx}`}
                    style={{
                      fontSize: 11,
                      fontWeight: 600,
                      padding: "3px 8px",
                      borderRadius: 6,
                      background: "#0B0F14",
                      border: "1px solid rgba(16,185,129,0.28)",
                      color: "#F3F4F6",
                    }}
                  >
                    <strong style={{ color: "#10B981", fontFamily: "monospace" }}>{idx + 1}º</strong> {b}
                  </span>
                ))}
              </div>
            </div>
          )}

          {myTrucks.length > 1 && (
            <button
              type="button"
              onClick={handleTrocarVeiculo}
              style={{
                marginTop: 12,
                width: "100%",
                padding: "8px 12px",
                borderRadius: 10,
                background: "rgba(255,255,255,0.05)",
                border: "1px solid rgba(255,255,255,0.12)",
                color: "#D1D5DB",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Trocar de Veículo
            </button>
          )}
        </div>

        {/* 3 Abas Operacionais: Coletar | Coletados | Rota do dia */}
        <div
          data-testid="coco-truck-tabs"
          className="no-scrollbar"
          style={{
            marginTop: 14,
            display: "grid",
            gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
            gap: 6,
            padding: 4,
            borderRadius: 14,
            background: "#111827",
            border: "1px solid rgba(255,255,255,0.08)",
          }}
        >
          {(
            [
              { key: "coletar" as const, label: "Coletar", count: allPendingPontos.length },
              { key: "coletados" as const, label: "Coletados", count: collectedTodayPontos.length },
              { key: "rota" as const, label: "Rota do dia", count: todayOfficialAgenda.length },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                data-testid={`coco-tab-${tab.key}`}
                aria-selected={active}
                onClick={() => setActiveTab(tab.key)}
                style={{
                  padding: "9px 6px",
                  borderRadius: 10,
                  border: active ? "1px solid #00E676" : "1px solid transparent",
                  background: active ? "#00E676" : "transparent",
                  color: active ? "#09090B" : "#D1D5DB",
                  fontFamily: "Syne",
                  fontSize: 11,
                  fontWeight: 800,
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 5,
                  whiteSpace: "nowrap",
                  transition: "all 0.15s ease",
                }}
              >
                <span>{tab.label}</span>
                <span
                  data-testid={`coco-tab-count-${tab.key}`}
                  style={{
                    fontFamily: "monospace",
                    fontSize: 10,
                    fontWeight: 800,
                    padding: "1px 6px",
                    borderRadius: 999,
                    background: active ? "rgba(9,9,11,0.18)" : "rgba(255,255,255,0.08)",
                    color: active ? "#09090B" : "#00E676",
                  }}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Detalhes do Ponto Selecionado no Mapa */}
        {selectedPonto && (
          <div
            style={{
              marginTop: 14,
              background: "#111827",
              border: "1px solid rgba(16,185,129,0.45)",
              borderRadius: 16,
              padding: 16,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
              <div>
                <span style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.1em", color: "#10B981" }}>
                  Ponto Selecionado
                </span>
                <h3 style={{ fontFamily: "Syne", fontSize: 15, fontWeight: 700, color: "#FFFFFF", margin: "4px 0 0" }}>
                  {selectedPonto.address}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPonto(null)}
                style={{ background: "none", border: "none", color: "#9CA3AF", cursor: "pointer" }}
              >
                <X size={18} />
              </button>
            </div>

            <div
              data-testid={`coco-selected-materials-${selectedPonto.id}`}
              style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}
            >
              {resolvePointMaterials(selectedPonto.material).map((mat) => (
                <span
                  key={mat.id}
                  data-testid={`coco-selected-material-badge-${mat.id}`}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "3px 8px",
                    borderRadius: 999,
                    fontSize: 11,
                    fontWeight: 700,
                    background: `${mat.cor}22`,
                    border: `1px solid ${mat.cor}66`,
                    color: "#F9FAFB",
                  }}
                >
                  <span>{mat.emoji}</span>
                  <span>{mat.nome.split("/")[0].trim()}</span>
                </span>
              ))}
            </div>

            {(selectedPonto.quantidadeEstimada || selectedPonto.localArmazenamento) && (
              <div style={{ marginTop: 8, fontSize: 12, color: "#D1D5DB" }}>
                {selectedPonto.quantidadeEstimada && <div>Volume: {selectedPonto.quantidadeEstimada}</div>}
                {selectedPonto.localArmazenamento && <div>Local: {selectedPonto.localArmazenamento}</div>}
              </div>
            )}

            {selectedPhotoUrl && (
              <div style={{ marginTop: 10 }}>
                <img
                  src={selectedPhotoUrl}
                  alt="Foto do ponto de descarte"
                  style={{
                    width: "100%",
                    maxHeight: 180,
                    objectFit: "cover",
                    borderRadius: 12,
                    border: "1px solid rgba(16,185,129,0.28)",
                  }}
                />
              </div>
            )}

            {selectedPonto.status === "coletado" && (
              <div
                data-testid={
                  selectedPonto.coletaInferida
                    ? `coco-selected-inferred-badge-${selectedPonto.id}`
                    : `coco-selected-manual-badge-${selectedPonto.id}`
                }
                style={{
                  marginTop: 10,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "5px 10px",
                  borderRadius: 999,
                  background: selectedPonto.coletaInferida
                    ? "rgba(16,185,129,0.16)"
                    : "rgba(245,158,11,0.18)",
                  border: selectedPonto.coletaInferida
                    ? "1px solid rgba(16,185,129,0.45)"
                    : "1px solid rgba(245,158,11,0.5)",
                  color: selectedPonto.coletaInferida ? "#6EE7B7" : "#FCD34D",
                  fontSize: 11,
                  fontWeight: 700,
                }}
              >
                <span>
                  {selectedPonto.coletaInferida ? "📡 Automático (GPS)" : "✋ Coleta Manual"}
                </span>
              </div>
            )}

            <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
              <a
                href={`https://www.google.com/maps/dir/?api=1&destination=${selectedPonto.lat},${selectedPonto.lng}`}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  flex: 1,
                  textDecoration: "none",
                  padding: "10px 12px",
                  borderRadius: 10,
                  background: "rgba(16,185,129,0.14)",
                  border: "1px solid rgba(16,185,129,0.38)",
                  color: "#A7F3D0",
                  fontSize: 12,
                  fontWeight: 700,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                }}
              >
                <Navigation size={14} /> Abrir Rota
              </a>
              {selectedPonto.status !== "coletado" && (
                <button
                  type="button"
                  disabled={confirmingPontoId === selectedPonto.id}
                  onClick={() => void handleManualConfirmCollection(selectedPonto)}
                  style={{
                    flex: 1,
                    padding: "10px 12px",
                    borderRadius: 10,
                    background: "#00E676",
                    border: "none",
                    color: "#09090B",
                    fontFamily: "Syne",
                    fontSize: 12,
                    fontWeight: 800,
                    cursor: confirmingPontoId === selectedPonto.id ? "wait" : "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                  }}
                >
                  <Check size={14} />
                  <span>{confirmingPontoId === selectedPonto.id ? "Salvando..." : "Confirmar coleta"}</span>
                </button>
              )}
            </div>
            {selectedPonto.status !== "coletado" && (
              <button
                type="button"
                data-testid={`coco-selected-occurrence-btn-${selectedPonto.id}`}
                disabled={submittingOccurrence}
                onClick={() => {
                  setOccurrenceReason(COCO_OCCURRENCE_REASONS[0]);
                  setOccurrenceTarget(selectedPonto);
                }}
                style={{
                  width: "100%",
                  marginTop: 8,
                  padding: "9px 12px",
                  borderRadius: 10,
                  background: "rgba(245,158,11,0.10)",
                  border: "1px solid rgba(245,158,11,0.35)",
                  color: "#FCD34D",
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                }}
              >
                <AlertTriangle size={13} />
                <span>Ocorrência / Não encontrado</span>
              </button>
            )}
          </div>
        )}

        {/* CONTEÚDO DA ABA 1: COLETAR (reordenação viva por GPS + Confirmar coleta) */}
        {activeTab === "coletar" && (
          <div data-testid="coco-panel-coletar" style={{ marginTop: 16 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10, gap: 8 }}>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  textTransform: "uppercase",
                  letterSpacing: "0.12em",
                  color: "#10B981",
                }}
              >
                Pontos para Coletar ({sortedPendingEntries.length})
              </span>
              <button
                type="button"
                onClick={fetchPontos}
                style={{
                  background: "none",
                  border: "none",
                  color: "#9CA3AF",
                  fontSize: 11,
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                }}
              >
                <RefreshCw size={12} /> Atualizar
              </button>
            </div>

            {bairroFilter && (
              <div
                data-testid="coco-active-bairro-filter"
                style={{
                  marginBottom: 10,
                  padding: "8px 12px",
                  borderRadius: 10,
                  background: "rgba(0,230,118,0.10)",
                  border: "1px solid rgba(0,230,118,0.35)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  fontSize: 12,
                  color: "#A7F3D0",
                }}
              >
                <span>
                  Bairro filtrado: <strong>{bairroFilter}</strong>
                </span>
                <button
                  type="button"
                  data-testid="coco-clear-bairro-filter-btn"
                  onClick={() => setBairroFilter(null)}
                  style={{
                    background: "rgba(255,255,255,0.08)",
                    border: "1px solid rgba(255,255,255,0.16)",
                    borderRadius: 999,
                    color: "#FFFFFF",
                    fontSize: 11,
                    fontWeight: 700,
                    padding: "3px 10px",
                    cursor: "pointer",
                  }}
                >
                  Mostrar todos
                </button>
              </div>
            )}

            {sortedPendingEntries.length === 0 ? (
              <div
                style={{
                  background: "#111827",
                  border: "1px dashed rgba(16,185,129,0.28)",
                  borderRadius: 14,
                  padding: 24,
                  textAlign: "center",
                  color: "#9CA3AF",
                  fontSize: 13,
                }}
              >
                {bairroFilter
                  ? `Nenhum ponto pendente em ${bairroFilter} agora.`
                  : "Nenhum ponto pendente de coleta no momento. Bom trabalho! 🌱"}
              </div>
            ) : (
              <div data-testid="coco-coletar-list" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {sortedPendingEntries.map((entry) => {
                  const p = entry.point;
                  const materialsList = resolvePointMaterials(p.material);
                  const primaryMat = materialsList[0] || getMaterial(p.material);
                  const isNotCollectedFlag =
                    p.status === "nao_coletado" ||
                    Boolean(p.naoHouveColeta) ||
                    (isOnline && entry.distanceM <= 120);
                  const isSavingThis = confirmingPontoId === p.id;

                  return (
                    <div
                      key={p.id}
                      data-testid={`coco-ponto-card-${p.id}`}
                      data-point-id={p.id}
                      onClick={() => setSelectedPonto(p)}
                      style={{
                        background: "#111827",
                        border: entry.isNearby
                          ? "1px solid rgba(0,230,118,0.55)"
                          : isNotCollectedFlag
                            ? "1px solid rgba(245,158,11,0.45)"
                            : "1px solid rgba(16,185,129,0.25)",
                        borderRadius: 14,
                        padding: 14,
                        display: "flex",
                        flexDirection: "column",
                        gap: 10,
                        cursor: "pointer",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
                        <div
                          style={{
                            width: 40,
                            height: 40,
                            borderRadius: 12,
                            background: `${primaryMat.cor}22`,
                            border: `1px solid ${primaryMat.cor}55`,
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: 20,
                            flexShrink: 0,
                          }}
                        >
                          {primaryMat.emoji}
                        </div>

                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginBottom: 4 }}>
                            <span
                              data-testid={`coco-ponto-dist-${p.id}`}
                              style={{
                                fontFamily: "monospace",
                                fontSize: 11,
                                fontWeight: 800,
                                color: entry.isNearby ? "#00E676" : "#9CA3AF",
                              }}
                            >
                              {Number.isFinite(entry.distanceKm) ? formatDist(entry.distanceKm) : "—"}
                            </span>
                            {entry.isNearby && (
                              <span
                                data-testid={`coco-nearby-badge-${p.id}`}
                                style={{
                                  fontSize: 10,
                                  fontWeight: 800,
                                  textTransform: "uppercase",
                                  padding: "2px 7px",
                                  borderRadius: 999,
                                  background: "rgba(0,230,118,0.18)",
                                  border: "1px solid rgba(0,230,118,0.50)",
                                  color: "#00E676",
                                }}
                              >
                                Próximo
                              </span>
                            )}
                            {entry.sameStreetPriority && (
                              <span
                                style={{
                                  fontSize: 10,
                                  fontWeight: 700,
                                  padding: "2px 7px",
                                  borderRadius: 999,
                                  background: "rgba(56,189,248,0.14)",
                                  border: "1px solid rgba(56,189,248,0.40)",
                                  color: "#7DD3FC",
                                }}
                              >
                                Mesma rua
                              </span>
                            )}
                            {isNotCollectedFlag && (
                              <span
                                data-testid={`coco-not-collected-alert-${p.id}`}
                                style={{
                                  fontSize: 10,
                                  fontWeight: 800,
                                  padding: "2px 7px",
                                  borderRadius: 999,
                                  background: "rgba(239,68,68,0.16)",
                                  border: "1px solid rgba(239,68,68,0.45)",
                                  color: "#FCA5A5",
                                }}
                              >
                                Não recolhido
                              </span>
                            )}
                          </div>

                          <div
                            style={{
                              fontSize: 13,
                              fontWeight: 700,
                              color: "#FFFFFF",
                              display: "flex",
                              alignItems: "center",
                              gap: 4,
                            }}
                          >
                            <MapPin size={12} color="#10B981" style={{ flexShrink: 0 }} />
                            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {p.address}
                            </span>
                          </div>

                          <div
                            data-testid={`coco-ponto-materials-${p.id}`}
                            style={{ display: "flex", flexWrap: "wrap", gap: 5, marginTop: 6 }}
                          >
                            {materialsList.map((mat) => (
                              <span
                                key={mat.id}
                                data-testid={`coco-ponto-material-badge-${p.id}-${mat.id}`}
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 4,
                                  padding: "2px 7px",
                                  borderRadius: 999,
                                  fontSize: 10,
                                  fontWeight: 700,
                                  background: `${mat.cor}22`,
                                  border: `1px solid ${mat.cor}66`,
                                  color: "#F3F4F6",
                                }}
                              >
                                <span>{mat.emoji}</span>
                                <span>{mat.nome.split("/")[0].trim()}</span>
                              </span>
                            ))}
                          </div>

                          {p.quantidadeEstimada && (
                            <div style={{ fontSize: 11, color: "#9CA3AF", marginTop: 5 }}>
                              Volume: {p.quantidadeEstimada}
                            </div>
                          )}
                          {p.localArmazenamento && (
                            <div style={{ fontSize: 11, color: "#6EE7B7", marginTop: 2 }}>
                              📍 {p.localArmazenamento}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Ações do card: Confirmar coleta (destaque confortável) + Rota + Ocorrência */}
                      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        <button
                          type="button"
                          data-testid={`coco-manual-confirm-btn-${p.id}`}
                          disabled={isSavingThis}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleManualConfirmCollection(p);
                          }}
                          style={{
                            width: "100%",
                            minHeight: 42,
                            padding: "10px 14px",
                            borderRadius: 11,
                            background: isSavingThis ? "rgba(0,230,118,0.45)" : "#00E676",
                            border: "none",
                            color: "#09090B",
                            fontFamily: "Syne",
                            fontSize: 13,
                            fontWeight: 800,
                            cursor: isSavingThis ? "wait" : "pointer",
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            gap: 6,
                          }}
                        >
                          {isSavingThis ? (
                            <RefreshCw size={14} className="animate-spin" />
                          ) : (
                            <Check size={15} />
                          )}
                          <span>{isSavingThis ? "Confirmando..." : "Confirmar coleta"}</span>
                        </button>

                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <a
                            href={`https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            style={{
                              padding: "8px 10px",
                              borderRadius: 10,
                              background: "rgba(16,185,129,0.10)",
                              border: "1px solid rgba(16,185,129,0.32)",
                              color: "#A7F3D0",
                              fontSize: 11,
                              fontWeight: 700,
                              textDecoration: "none",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              gap: 5,
                            }}
                          >
                            <Navigation size={12} />
                            <span>Mapa</span>
                          </a>
                          <button
                            type="button"
                            data-testid={`coco-occurrence-btn-${p.id}`}
                            disabled={submittingOccurrence}
                            onClick={(e) => {
                              e.stopPropagation();
                              setOccurrenceReason(COCO_OCCURRENCE_REASONS[0]);
                              setOccurrenceTarget(p);
                            }}
                            style={{
                              flex: 1,
                              padding: "8px 10px",
                              borderRadius: 10,
                              background: "rgba(245,158,11,0.10)",
                              border: "1px solid rgba(245,158,11,0.35)",
                              color: "#FCD34D",
                              fontSize: 11,
                              fontWeight: 700,
                              cursor: "pointer",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              gap: 5,
                            }}
                          >
                            <AlertTriangle size={12} />
                            <span>Ocorrência / Não encontrado</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* CONTEÚDO DA ABA 2: COLETADOS HOJE (GPS vs Manual nitidamente diferenciados) */}
        {activeTab === "coletados" && (
          <div data-testid="coco-panel-coletados" style={{ marginTop: 16 }}>
            <div
              data-testid="coco-coletados-audit-summary"
              style={{
                marginBottom: 12,
                padding: "10px 14px",
                borderRadius: 12,
                background: "#111827",
                border: "1px solid rgba(255,255,255,0.10)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              <span style={{ fontSize: 11, fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.1em", color: "#9CA3AF" }}>
                Resumo de hoje
              </span>
              <span style={{ fontFamily: "monospace", fontSize: 12, fontWeight: 700, color: "#F3F4F6" }}>
                <span style={{ color: "#00E676" }}>{collectedGpsCount} por GPS</span>
                {" · "}
                <span style={{ color: "#FBBF24" }}>{collectedManualCount} manuais</span>
              </span>
            </div>

            {collectedTodayPontos.length === 0 ? (
              <div
                style={{
                  background: "#111827",
                  border: "1px dashed rgba(255,255,255,0.16)",
                  borderRadius: 14,
                  padding: 24,
                  textAlign: "center",
                  color: "#9CA3AF",
                  fontSize: 13,
                }}
              >
                Nenhuma coleta registrada hoje ainda.
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {collectedTodayPontos.map((p) => {
                  const isGps = Boolean(p.coletaInferida);
                  const collectedTimeStr = formatSaoPauloHourMin(
                    isGps ? p.coletaInferidaAt ?? p.coletadoAt : p.coletadoAt ?? p.createdAt,
                  );
                  const materialsList = resolvePointMaterials(p.material);

                  return (
                    <div
                      key={p.id}
                      data-testid={`coco-collected-card-${p.id}`}
                      data-collection-mode={isGps ? "gps" : "manual"}
                      onClick={() => setSelectedPonto(p)}
                      style={{
                        background: isGps ? "rgba(16,185,129,0.06)" : "rgba(245,158,11,0.08)",
                        border: isGps
                          ? "1px solid rgba(16,185,129,0.32)"
                          : "1px solid rgba(245,158,11,0.45)",
                        borderLeft: isGps ? "4px solid #00E676" : "4px solid #F59E0B",
                        borderRadius: 14,
                        padding: 14,
                        display: "flex",
                        flexDirection: "column",
                        gap: 8,
                        cursor: "pointer",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                        {isGps ? (
                          <span
                            data-testid={`coco-inferred-badge-${p.id}`}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 5,
                              padding: "3px 9px",
                              borderRadius: 999,
                              background: "rgba(0,230,118,0.16)",
                              border: "1px solid rgba(0,230,118,0.45)",
                              color: "#00E676",
                              fontSize: 11,
                              fontWeight: 800,
                            }}
                          >
                            <span>📡 Automático (GPS)</span>
                            {p.coletaInferidaDistanciaM != null && (
                              <span style={{ fontFamily: "monospace", fontSize: 10 }}>
                                · {Math.round(p.coletaInferidaDistanciaM)}m
                              </span>
                            )}
                          </span>
                        ) : (
                          <span
                            data-testid={`coco-manual-badge-${p.id}`}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 5,
                              padding: "3px 9px",
                              borderRadius: 999,
                              background: "rgba(245,158,11,0.22)",
                              border: "1px solid rgba(245,158,11,0.60)",
                              color: "#FDE68A",
                              fontSize: 11,
                              fontWeight: 800,
                            }}
                          >
                            ✋ Coleta Manual
                          </span>
                        )}

                        <span style={{ fontFamily: "monospace", fontSize: 11, color: isGps ? "#6EE7B7" : "#FCD34D" }}>
                          {isGps
                            ? `Inferida por GPS às ${collectedTimeStr}`
                            : `Confirmada manualmente às ${collectedTimeStr}`}
                        </span>
                      </div>

                      <div style={{ fontSize: 13, fontWeight: 700, color: "#FFFFFF" }}>
                        {p.address}
                      </div>

                      <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                        {materialsList.map((mat) => (
                          <span
                            key={mat.id}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 4,
                              padding: "2px 7px",
                              borderRadius: 999,
                              fontSize: 10,
                              fontWeight: 700,
                              background: `${mat.cor}22`,
                              border: `1px solid ${mat.cor}55`,
                              color: "#E5E7EB",
                            }}
                          >
                            <span>{mat.emoji}</span>
                            <span>{mat.nome.split("/")[0].trim()}</span>
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* CONTEÚDO DA ABA 3: ROTA DO DIA (Agenda Oficial 07.2025 + progresso ao vivo + filtro rápido) */}
        {activeTab === "rota" && (
          <div data-testid="coco-panel-rota" style={{ marginTop: 16 }}>
            <div
              data-testid="coco-online-today-route-card"
              style={{
                background: "#111827",
                border: "1px solid rgba(16,185,129,0.28)",
                borderRadius: 16,
                padding: 14,
              }}
            >
              <div style={{ marginBottom: 12 }}>
                <span style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.12em", color: "#10B981" }}>
                  Rota Oficial do Dia (07.2025) · {formatAgendaDayShort(todayWeekdayName)}
                </span>
                <div style={{ fontSize: 12, color: "#D1D5DB", marginTop: 2 }}>
                  Toque em um bairro para filtrar a aba Coletar.
                </div>
              </div>

              {todayOfficialAgenda.length === 0 ? (
                <div style={{ padding: "18px 8px", textAlign: "center", color: "#9CA3AF", fontSize: 13 }}>
                  Nenhuma parada oficial cadastrada para {todayWeekdayName}.
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  {[
                    { key: "manha", title: "☀️ Manhã (08:00)", color: "#FDE68A", list: todayManhaRoutes },
                    { key: "tarde", title: "🌤️ Tarde (13:00)", color: "#93C5FD", list: todayTardeRoutes },
                  ]
                    .filter((g) => g.list.length > 0)
                    .map((group) => (
                      <div key={group.key} data-testid={`coco-online-today-${group.key}`}>
                        <div style={{ fontSize: 11, fontWeight: 700, color: group.color, marginBottom: 8 }}>
                          {group.title}
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                          {group.list.map((item) => {
                            const meta = getModalidadeMeta(item.modalidade);
                            const isQuinz = resolveEntryFrequencia(item) === "quinzenal";
                            const prog = getBairroProgress(item);
                            const isFiltered =
                              bairroFilter != null &&
                              normalizeMatchText(bairroFilter) === normalizeMatchText(item.bairro_nome);
                            return (
                              <button
                                key={item.id}
                                type="button"
                                data-testid={`coco-rota-bairro-btn-${item.id}`}
                                onClick={() => {
                                  setBairroFilter(item.bairro_nome);
                                  setActiveTab("coletar");
                                }}
                                style={{
                                  width: "100%",
                                  textAlign: "left",
                                  padding: "10px 12px",
                                  borderRadius: 12,
                                  background: isFiltered ? "rgba(0,230,118,0.12)" : "#0B0F14",
                                  border: isFiltered
                                    ? "1px solid #00E676"
                                    : "1px solid rgba(255,255,255,0.10)",
                                  cursor: "pointer",
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "space-between",
                                  gap: 10,
                                }}
                              >
                                <div style={{ minWidth: 0 }}>
                                  <div style={{ fontSize: 13, fontWeight: 700, color: "#FFFFFF" }}>
                                    {item.bairro_nome}
                                  </div>
                                  <div style={{ fontSize: 11, color: "#9CA3AF", marginTop: 2 }}>
                                    {meta.label}
                                    {isQuinz ? " · 15x15" : ""}
                                  </div>
                                </div>
                                <div
                                  data-testid={`coco-rota-progress-${item.id}`}
                                  style={{
                                    textAlign: "right",
                                    fontFamily: "monospace",
                                    fontSize: 11,
                                    fontWeight: 700,
                                    flexShrink: 0,
                                  }}
                                >
                                  <div style={{ color: prog.toCollect > 0 ? "#FCD34D" : "#9CA3AF" }}>
                                    {prog.toCollect} para coletar
                                  </div>
                                  <div style={{ color: "#00E676" }}>
                                    {prog.collected} coletados
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Modal Dark Gamer/Bet: Registrar Ocorrência / Não encontrado (zero window.confirm) */}
      {occurrenceTarget && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="coco-occurrence-modal"
          onClick={() => !submittingOccurrence && setOccurrenceTarget(null)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 10050,
            background: "rgba(0,0,0,0.82)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: 420,
              background: "#121215",
              border: "1px solid rgba(245,158,11,0.45)",
              borderRadius: 20,
              padding: 20,
              color: "#F9FAFB",
              boxShadow: "0 20px 50px rgba(0,0,0,0.65)",
            }}
          >
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 12,
                    background: "rgba(245,158,11,0.16)",
                    border: "1px solid rgba(245,158,11,0.4)",
                    color: "#FBBF24",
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
                    Registrar Ocorrência
                  </h3>
                  <p style={{ fontSize: 12, color: "#A1A1AA", margin: "2px 0 0" }}>
                    {occurrenceTarget.address}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={submittingOccurrence}
                onClick={() => setOccurrenceTarget(null)}
                aria-label="Fechar modal de ocorrência"
                style={{ background: "none", border: "none", color: "#A1A1AA", cursor: "pointer", padding: 4 }}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 8 }}>
              {COCO_OCCURRENCE_REASONS.map((reason) => {
                const selected = occurrenceReason === reason;
                return (
                  <button
                    key={reason}
                    type="button"
                    data-testid={`coco-occurrence-reason-${reason}`}
                    onClick={() => setOccurrenceReason(reason)}
                    style={{
                      width: "100%",
                      textAlign: "left",
                      padding: "11px 13px",
                      borderRadius: 12,
                      background: selected ? "rgba(245,158,11,0.16)" : "#09090B",
                      border: selected ? "1px solid #F59E0B" : "1px solid #27272A",
                      color: selected ? "#FEF3C7" : "#D4D4D8",
                      fontSize: 13,
                      fontWeight: selected ? 700 : 500,
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                    }}
                  >
                    <span>{reason}</span>
                    {selected && <Check size={15} color="#FBBF24" />}
                  </button>
                );
              })}
            </div>

            <div style={{ display: "flex", gap: 8, marginTop: 18 }}>
              <button
                type="button"
                disabled={submittingOccurrence}
                onClick={() => setOccurrenceTarget(null)}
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
                data-testid="coco-occurrence-confirm-btn"
                disabled={submittingOccurrence || !occurrenceReason.trim()}
                onClick={() => void handleConfirmOccurrence()}
                style={{
                  flex: 1.4,
                  height: 42,
                  borderRadius: 12,
                  background: "#F59E0B",
                  border: "none",
                  color: "#09090B",
                  fontFamily: "Syne",
                  fontSize: 12,
                  fontWeight: 800,
                  cursor: submittingOccurrence ? "wait" : "pointer",
                }}
              >
                {submittingOccurrence ? "Registrando..." : "Confirmar Ocorrência"}
              </button>
            </div>
          </div>
        </div>
      )}

      <Toast message={toastState.msg} visible={toastState.visible} />
    </div>
  );
};

export default CocoOnlinePage;
