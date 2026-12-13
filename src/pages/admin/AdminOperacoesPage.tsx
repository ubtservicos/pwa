import { useState, useEffect, useMemo } from "react";
import { 
  Radio, 
  Shield, 
  ListCollapse, 
  MessageSquare, 
  AlertCircle, 
  ShoppingBag, 
  Truck, 
  Calendar, 
  Sparkles,
  MapPin,
  AlertTriangle,
  Clock,
  Eye,
  Pizza,
  Wine
} from "lucide-react";
import { Card, PageTitle, Pill } from "@/components/admin/ui";
import { useAdminToast } from "@/components/admin/AdminToast";
import { useTableSort } from "@/hooks/useTableSort";
import { SortableTableHeader } from "@/components/admin/SortableTableHeader";
import { supabase } from "@/lib/supabase";
import { HelpTooltip } from "@/components/admin/HelpTooltip";

interface LiveLogItem {
  id: string;
  timestamp: string;
  source: "pedidos" | "pizzas" | "adegas" | "diaristas" | "reciclagem" | "ambulantes" | "antifraude";
  event: string;
  payload: any;
}

interface RideRecord {
  id: string;
  tomador_id?: string;
  prestador_id?: string;
  status: string;
  type?: string;
  estimated_price?: number;
  final_price?: number;
  payment_method?: string;
  origin?: { lat: number; lng: number } | any;
  destination?: { lat: number; lng: number } | any;
  distance_km?: number;
  duration_min?: number;
  real_distance_km?: number;
  real_duration_min?: number;
  average_speed_kmh?: number;
  risk_level?: "risk_low" | "risk_medium" | "risk_high" | string;
  antifraud_flags?: string[];
  trajectory_polyline?: string;
  created_at: string;
  _vertical?: "mototaxi" | "carro";
}

export default function AdminOperacoesPage() {
  const toast = useAdminToast();
  const [stats, setStats] = useState({
    activePedidos: 0,
    activePizzaPedidos: 0,
    activeAdegaPedidos: 0,
    activeAgendamentos: 0,
    activeCaminhoes: 0,
    pendingCocoPontos: 0,
    activeAmbulantes: 0,
    highRiskRides: 0
  });
  const [liveLogs, setLiveLogs] = useState<LiveLogItem[]>([]);
  const [recentRides, setRecentRides] = useState<RideRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedRide, setSelectedRide] = useState<RideRecord | null>(null);

  useEffect(() => {
    loadStatsAndRides();

    // Subscribe to realtime changes on orders (pedidos)
    const channelPedidos = supabase
      .channel("realtime-pedidos-log")
      .on("postgres_changes", { event: "*", schema: "public", table: "pedidos" }, (payload: any) => {
        if (payload.eventType === "INSERT") {
          setStats(prev => ({ ...prev, activePedidos: prev.activePedidos + 1 }));
        } else if (payload.eventType === "DELETE") {
          setStats(prev => ({ ...prev, activePedidos: Math.max(0, prev.activePedidos - 1) }));
        }

        const newLog: LiveLogItem = {
          id: payload.new?.id || Math.random().toString(),
          timestamp: new Date().toISOString(),
          source: "pedidos",
          event: `Pedido de Mototáxi/Ambulante ${payload.eventType === "INSERT" ? "criado" : payload.eventType === "UPDATE" ? "atualizado para " + payload.new.status : "deletado"}.`,
          payload: payload.new || payload.old
        };
        setLiveLogs(prev => [newLog, ...prev.slice(0, 19)]);
        toast.show("Atualização de Pedido recebida em tempo real!");
      })
      .subscribe();

    // Subscribe to realtime changes on diaristas
    const channelDiaristas = supabase
      .channel("realtime-diaristas-log")
      .on("postgres_changes", { event: "*", schema: "public", table: "diarista_agendamentos" }, (payload: any) => {
        if (payload.eventType === "INSERT") {
          setStats(prev => ({ ...prev, activeAgendamentos: prev.activeAgendamentos + 1 }));
        } else if (payload.eventType === "DELETE") {
          setStats(prev => ({ ...prev, activeAgendamentos: Math.max(0, prev.activeAgendamentos - 1) }));
        }

        const newLog: LiveLogItem = {
          id: payload.new?.id || Math.random().toString(),
          timestamp: new Date().toISOString(),
          source: "diaristas",
          event: `Agendamento de Diarista ${payload.eventType === "INSERT" ? "recebido" : payload.eventType === "UPDATE" ? "atualizado para " + payload.new.status : "removido"}.`,
          payload: payload.new || payload.old
        };
        setLiveLogs(prev => [newLog, ...prev.slice(0, 19)]);
        toast.show("Atualização de Agendamento Diarista realtime!");
      })
      .subscribe();

    // Subscribe to recycling trucks
    const channelCaminhoes = supabase
      .channel("realtime-caminhoes-log")
      .on("postgres_changes", { event: "*", schema: "public", table: "coco_caminhoes" }, (payload: any) => {
        if (payload.eventType === "INSERT") {
          setStats(prev => ({ ...prev, activeCaminhoes: prev.activeCaminhoes + 1 }));
        } else if (payload.eventType === "DELETE") {
          setStats(prev => ({ ...prev, activeCaminhoes: Math.max(0, prev.activeCaminhoes - 1) }));
        }

        const newLog: LiveLogItem = {
          id: payload.new?.id || Math.random().toString(),
          timestamp: new Date().toISOString(),
          source: "reciclagem",
          event: `Caminhão de Coleta ${payload.new?.apelido || payload.new?.nome || "Côco"} ${payload.eventType === "INSERT" ? "entrou em serviço" : payload.eventType === "DELETE" ? "saiu de serviço" : "atualizou telemetria"}.`,
          payload: payload.new || payload.old
        };
        setLiveLogs(prev => [newLog, ...prev.slice(0, 19)]);
      })
      .subscribe();

    const channelCocoPontos = supabase
      .channel("realtime-coco-pontos-log")
      .on("postgres_changes", { event: "*", schema: "public", table: "coco_pontos" }, (payload: any) => {
        if (payload.eventType === "INSERT" && payload.new?.status === "aguardando") {
          setStats((prev) => ({ ...prev, pendingCocoPontos: prev.pendingCocoPontos + 1 }));
        } else if (payload.eventType === "UPDATE") {
          if (payload.old?.status === "aguardando" && payload.new?.status !== "aguardando") {
            setStats((prev) => ({ ...prev, pendingCocoPontos: Math.max(0, prev.pendingCocoPontos - 1) }));
          } else if (payload.old?.status !== "aguardando" && payload.new?.status === "aguardando") {
            setStats((prev) => ({ ...prev, pendingCocoPontos: prev.pendingCocoPontos + 1 }));
          }
        } else if (payload.eventType === "DELETE" && payload.old?.status === "aguardando") {
          setStats((prev) => ({ ...prev, pendingCocoPontos: Math.max(0, prev.pendingCocoPontos - 1) }));
        }

        const newLog: LiveLogItem = {
          id: `coco-pt-${payload.new?.id || payload.old?.id || Math.random().toString()}`,
          timestamp: new Date().toISOString(),
          source: "reciclagem",
          event: `Ponto Côco & Cia ${payload.eventType === "INSERT" ? "registrado" : payload.eventType === "UPDATE" ? `atualizado para ${payload.new?.status}` : "removido"}.`,
          payload: payload.new || payload.old,
        };
        setLiveLogs((prev) => [newLog, ...prev.slice(0, 19)]);
      })
      .subscribe();

    // Subscribe to active ambulante sessions
    const channelAmbulantes = supabase
      .channel("realtime-ambulantes-log")
      .on("postgres_changes", { event: "*", schema: "public", table: "ambulante_sessions" }, (payload: any) => {
        if (payload.eventType === "INSERT" && payload.new?.is_online) {
          setStats(prev => ({ ...prev, activeAmbulantes: prev.activeAmbulantes + 1 }));
        } else if (payload.eventType === "UPDATE") {
          if (payload.new?.is_online && !payload.old?.is_online) {
            setStats(prev => ({ ...prev, activeAmbulantes: prev.activeAmbulantes + 1 }));
          } else if (!payload.new?.is_online && payload.old?.is_online) {
            setStats(prev => ({ ...prev, activeAmbulantes: Math.max(0, prev.activeAmbulantes - 1) }));
          }
        }

        const newLog: LiveLogItem = {
          id: payload.new?.id || Math.random().toString(),
          timestamp: new Date().toISOString(),
          source: "ambulantes",
          event: `Carrinho Ambulante ${payload.eventType === "INSERT" ? "iniciou sessão de vendas" : "atualizou status"}.`,
          payload: payload.new || payload.old
        };
        setLiveLogs(prev => [newLog, ...prev.slice(0, 19)]);
      })
      .subscribe();

    // Realtime Ghost Ride and Risk updates on mototaxi_corridas & carro_corridas
    const handleRideRealtimeEvent = (vertical: "mototaxi" | "carro", payload: any) => {
      const tagged = payload.new ? { ...payload.new, _vertical: vertical } : payload.new;
      const vLabel = vertical === "carro" ? "Carros" : "Mototáxi";
      if (payload.eventType === "INSERT" && tagged) {
        setRecentRides((prev) => [tagged, ...prev.filter((r) => r.id !== tagged.id)].slice(0, 25));
        const newLog: LiveLogItem = {
          id: `${vertical}-${tagged.id}`,
          timestamp: new Date().toISOString(),
          source: "pedidos",
          event: `Nova Corrida ${vLabel} #${tagged.id.slice(0, 8).toUpperCase()} criada (${tagged.status || "searching"}).`,
          payload: tagged,
        };
        setLiveLogs((prev) => [newLog, ...prev.slice(0, 19)]);
        toast.show(`Nova corrida ${vLabel} #${tagged.id.slice(0, 8).toUpperCase()} criada!`);
      } else if (payload.eventType === "UPDATE" && tagged) {
        setRecentRides((prev) => [tagged, ...prev.filter((r) => r.id !== tagged.id)].slice(0, 25));

        if (tagged?.risk_level === "risk_high" || tagged?.risk_level === "risk_medium") {
          setStats((prev) => ({ ...prev, highRiskRides: prev.highRiskRides + 1 }));
          const newLog: LiveLogItem = {
            id: `${vertical}-risk-${tagged.id}`,
            timestamp: new Date().toISOString(),
            source: "antifraude",
            event: `⚠️ Alerta Ghost Ride (${vLabel}): Corrida #${tagged.id.slice(0, 8).toUpperCase()} classificada como ${tagged.risk_level === "risk_high" ? "Alto Risco" : "Médio Risco"}!`,
            payload: {
              flags: tagged.antifraud_flags,
              speed: tagged.average_speed_kmh,
              distance: tagged.real_distance_km,
            },
          };
          setLiveLogs((prev) => [newLog, ...prev.slice(0, 19)]);
          toast.show(`Alerta Ghost Ride (${vLabel}): risco ${tagged.risk_level === "risk_high" ? "Alto" : "Médio"}`);
        }
      }
    };

    const channelCorridas = supabase
      .channel("realtime-corridas-risk-log")
      .on("postgres_changes", { event: "*", schema: "public", table: "mototaxi_corridas" }, (payload: any) =>
        handleRideRealtimeEvent("mototaxi", payload),
      )
      .on("postgres_changes", { event: "*", schema: "public", table: "carro_corridas" }, (payload: any) =>
        handleRideRealtimeEvent("carro", payload),
      )
      .subscribe();

    // Realtime Delivery Pizzas & Adegas (v1.44.0)
    const activeDeliverySet = new Set(["paid", "accepted", "confirmed", "preparing", "ready", "out_for_delivery", "delivering"]);
    const channelDelivery = supabase
      .channel("realtime-delivery-pizzas-adegas-log")
      .on("postgres_changes", { event: "*", schema: "public", table: "pizza_pedidos" }, (payload: any) => {
        const nextStatus = String(payload.new?.status || "").toLowerCase();
        const prevStatus = String(payload.old?.status || "").toLowerCase();
        if (payload.eventType === "INSERT" && activeDeliverySet.has(nextStatus)) {
          setStats((prev) => ({ ...prev, activePizzaPedidos: prev.activePizzaPedidos + 1 }));
        } else if (payload.eventType === "UPDATE") {
          if (!activeDeliverySet.has(prevStatus) && activeDeliverySet.has(nextStatus)) {
            setStats((prev) => ({ ...prev, activePizzaPedidos: prev.activePizzaPedidos + 1 }));
          } else if (activeDeliverySet.has(prevStatus) && !activeDeliverySet.has(nextStatus)) {
            setStats((prev) => ({ ...prev, activePizzaPedidos: Math.max(0, prev.activePizzaPedidos - 1) }));
          }
        }
        const shortId = String(payload.new?.id || payload.old?.id || "").slice(0, 8).toUpperCase();
        const newLog: LiveLogItem = {
          id: `pizza-${payload.new?.id || payload.old?.id || Math.random().toString()}`,
          timestamp: new Date().toISOString(),
          source: "pizzas",
          event: `Pedido de Pizza #${shortId} ${payload.eventType === "INSERT" ? "criado" : payload.eventType === "UPDATE" ? `atualizado para ${payload.new?.status}` : "removido"}.`,
          payload: payload.new || payload.old,
        };
        setLiveLogs((prev) => [newLog, ...prev.slice(0, 19)]);
        toast.show(`Pedido de Pizza #${shortId} atualizado em tempo real!`);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "adega_pedidos" }, (payload: any) => {
        const nextStatus = String(payload.new?.status || "").toLowerCase();
        const prevStatus = String(payload.old?.status || "").toLowerCase();
        if (payload.eventType === "INSERT" && activeDeliverySet.has(nextStatus)) {
          setStats((prev) => ({ ...prev, activeAdegaPedidos: prev.activeAdegaPedidos + 1 }));
        } else if (payload.eventType === "UPDATE") {
          if (!activeDeliverySet.has(prevStatus) && activeDeliverySet.has(nextStatus)) {
            setStats((prev) => ({ ...prev, activeAdegaPedidos: prev.activeAdegaPedidos + 1 }));
          } else if (activeDeliverySet.has(prevStatus) && !activeDeliverySet.has(nextStatus)) {
            setStats((prev) => ({ ...prev, activeAdegaPedidos: Math.max(0, prev.activeAdegaPedidos - 1) }));
          }
        }
        const shortId = String(payload.new?.id || payload.old?.id || "").slice(0, 8).toUpperCase();
        const newLog: LiveLogItem = {
          id: `adega-${payload.new?.id || payload.old?.id || Math.random().toString()}`,
          timestamp: new Date().toISOString(),
          source: "adegas",
          event: `Pedido de Adega #${shortId} ${payload.eventType === "INSERT" ? "criado" : payload.eventType === "UPDATE" ? `atualizado para ${payload.new?.status}` : "removido"}.`,
          payload: payload.new || payload.old,
        };
        setLiveLogs((prev) => [newLog, ...prev.slice(0, 19)]);
        toast.show(`Pedido de Adega #${shortId} atualizado em tempo real!`);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channelPedidos);
      supabase.removeChannel(channelDiaristas);
      supabase.removeChannel(channelCaminhoes);
      supabase.removeChannel(channelCocoPontos);
      supabase.removeChannel(channelAmbulantes);
      supabase.removeChannel(channelCorridas);
      supabase.removeChannel(channelDelivery);
    };
  }, []);

  const loadStatsAndRides = async () => {
    try {
      setLoading(true);
      const [
        { count: pedCount },
        { count: pizzaCount },
        { count: adegaCount },
        { count: agCount },
        { count: camCount },
        { count: cocoPontosCount },
        { count: ambCount },
        { count: riskCount },
        { count: carroRiskCount },
        { data: ridesData },
        { data: carroRidesData }
      ] = await Promise.all([
        supabase.from("pedidos").select("*", { count: "exact", head: true }).in("status", ["pending", "confirmed", "preparing", "ready"]),
        supabase.from("pizza_pedidos").select("*", { count: "exact", head: true }).in("status", ["paid", "accepted", "confirmed", "preparing", "ready", "out_for_delivery", "delivering"]),
        supabase.from("adega_pedidos").select("*", { count: "exact", head: true }).in("status", ["paid", "accepted", "confirmed", "preparing", "ready", "out_for_delivery", "delivering"]),
        supabase.from("diarista_agendamentos").select("*", { count: "exact", head: true }).in("status", ["pending_confirm", "confirmed", "in_progress"]),
        supabase.from("coco_caminhoes").select("*", { count: "exact", head: true }),
        supabase.from("coco_pontos").select("*", { count: "exact", head: true }).eq("status", "aguardando"),
        supabase.from("ambulante_sessions").select("*", { count: "exact", head: true }).eq("is_online", true),
        supabase.from("mototaxi_corridas").select("*", { count: "exact", head: true }).in("risk_level", ["risk_high", "risk_medium"]),
        supabase.from("carro_corridas").select("*", { count: "exact", head: true }).in("risk_level", ["risk_high", "risk_medium"]),
        supabase.from("mototaxi_corridas").select("*").order("created_at", { ascending: false }).limit(25),
        supabase.from("carro_corridas").select("*").order("created_at", { ascending: false }).limit(25)
      ]);

      const mergedRides: RideRecord[] = [
        ...(ridesData || []).map((r: any) => ({ ...r, _vertical: "mototaxi" as const })),
        ...(carroRidesData || []).map((r: any) => ({ ...r, _vertical: "carro" as const })),
      ]
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        .slice(0, 25);

      setStats({
        activePedidos: pedCount || 0,
        activePizzaPedidos: pizzaCount || 0,
        activeAdegaPedidos: adegaCount || 0,
        activeAgendamentos: agCount || 0,
        activeCaminhoes: camCount || 0,
        pendingCocoPontos: cocoPontosCount || 0,
        activeAmbulantes: ambCount || 0,
        highRiskRides: (riskCount || 0) + (carroRiskCount || 0)
      });

      setRecentRides(mergedRides);

      setLiveLogs([
        {
          id: "system_init",
          timestamp: new Date().toISOString(),
          source: "pedidos",
          event: "Conexão Realtime estabelecida. Monitoramento de Corridas e Ghost Ride ativo.",
          payload: { active_orders: pedCount, active_bookings: agCount, tracked_rides: ridesData?.length || 0 }
        }
      ]);

    } catch (err) {
      console.error("Erro ao carregar dados operacionais:", err);
    } finally {
      setLoading(false);
    }
  };

  const getSourceStyle = (source: LiveLogItem["source"]) => {
    switch (source) {
      case "pedidos":
        return { color: "#2B6EE8", bg: "rgba(43,110,232,0.1)", label: "Pedidos / Mobilidade" };
      case "pizzas":
        return { color: "#F5A623", bg: "rgba(245,166,35,0.14)", label: "Pizzas Delivery" };
      case "adegas":
        return { color: "#A855F7", bg: "rgba(168,85,247,0.14)", label: "Adegas Delivery" };
      case "diaristas":
        return { color: "#9B59B6", bg: "rgba(155,89,182,0.1)", label: "Diaristas" };
      case "reciclagem":
        return { color: "#0DB87E", bg: "rgba(13,184,126,0.1)", label: "Reciclagem" };
      case "antifraude":
        return { color: "#E84040", bg: "rgba(232,64,64,0.1)", label: "Antifraude" };
      default:
        return { color: "#F5A623", bg: "rgba(245,166,35,0.1)", label: "Ambulantes" };
    }
  };

  const getStatusPill = (status?: string) => {
    switch (status) {
      case "searching":
      case "pending":
      case "buscando":
        return <Pill bg="rgba(43,110,232,0.12)" color="#2B6EE8">Buscando</Pill>;
      case "accepted":
        return <Pill bg="rgba(245,166,35,0.12)" color="#F5A623">Aceita</Pill>;
      case "in_progress":
      case "started":
      case "em_andamento":
        return <Pill bg="rgba(155,89,182,0.12)" color="#9B59B6">Em Rota</Pill>;
      case "completed":
      case "finalizada":
        return <Pill bg="rgba(13,184,126,0.12)" color="#0DB87E">Concluída</Pill>;
      case "cancelled":
      case "cancelada":
        return <Pill bg="rgba(232,64,64,0.12)" color="#E84040">Cancelada</Pill>;
      default:
        return <Pill bg="var(--admin-bg)" color="var(--admin-subtle)">{status || "Indefinido"}</Pill>;
    }
  };

  const rideSortExtractors = useMemo(
    () => ({
      created_at: (r: any) => new Date(r.created_at || 0).getTime(),
      status: (r: any) => r.status || "",
      price: (r: any) => Number(r.final_price || r.estimated_price || 0),
      est_dist: (r: any) => Number(r.estimated_distance_km || 0),
      real_dist: (r: any) => Number(r.real_distance_km || 0),
      speed: (r: any) => Number(r.average_speed_kmh || 0),
      flags: (r: any) => (Array.isArray(r.antifraud_flags) ? r.antifraud_flags.length : 0),
      risk: (r: any) => r.risk_level || "",
    }),
    [],
  );

  const {
    sortedRows: sortedRecentRides,
    sortConfig: rideSort,
    toggleSort: toggleRideSort,
  } = useTableSort(recentRides, rideSortExtractors, { key: "created_at", direction: "desc" });

  const getRiskLabel = (level?: string) => {
    switch (level) {
      case "risk_high": return "Risco Alto";
      case "risk_medium": return "Risco Médio";
      default: return "Risco Baixo";
    }
  };

  const getRiskPill = (level?: string) => {
    switch (level) {
      case "risk_high":
        return <Pill bg="rgba(232,64,64,0.08)" color="#E84040">Alto</Pill>;
      case "risk_medium":
        return <Pill bg="rgba(245,166,35,0.08)" color="#F5A623">Médio</Pill>;
      default:
        return <Pill bg="rgba(13,184,126,0.08)" color="#0DB87E">Baixo</Pill>;
    }
  };

  const getFlagPill = (flag: string) => {
    switch (flag) {
      case "SPEED_LIMIT_EXCEEDED":
        return <span style={{ background: "rgba(232,64,64,0.08)", color: "#E84040", padding: "2px 6px", borderRadius: 4, fontSize: 10, fontWeight: 600 }}>Velocidade &gt; 120km/h</span>;
      case "INCOMPATIBLE_DISTANCE":
        return <span style={{ background: "rgba(245,166,35,0.08)", color: "#F5A623", padding: "2px 6px", borderRadius: 4, fontSize: 10, fontWeight: 600 }}>Desvio de Distância</span>;
      case "NO_DISPLACEMENT":
        return <span style={{ background: "rgba(43,110,232,0.08)", color: "#2B6EE8", padding: "2px 6px", borderRadius: 4, fontSize: 10, fontWeight: 600 }}>Sem Deslocamento</span>;
      default:
        return <span style={{ background: "var(--admin-bg)", color: "var(--admin-subtle)", padding: "2px 6px", borderRadius: 4, fontSize: 10, fontWeight: 600 }}>{flag}</span>;
    }
  };

  return (
    <div style={{ padding: 32, fontFamily: "DM Sans" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
        <PageTitle sub="Central unificada de monitoramento e auditoria antifraude locacional (Ghost Ride)">
          Operações & Segurança Locacional
        </PageTitle>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Radio className="animate-pulse" size={16} color="#0DB87E" />
          <span style={{ fontSize: 13, fontWeight: 600, color: "#0DB87E" }}>
            Transmissão Conectada Realtime
          </span>
        </div>
      </div>

      {/* Realtime KPI Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 16, marginBottom: 32 }}>
        <Card style={{ padding: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 11, fontWeight: 600, color: "var(--admin-muted)", textTransform: "uppercase", letterSpacing: 1, display: "inline-flex", alignItems: "center" }}>
              Pedidos & Corridas Ativos
              <HelpTooltip concept="admin.operacoes.corridas_ativas" />
            </span>
            <ShoppingBag size={20} color="#2B6EE8" />
          </div>
          <div style={{ fontFamily: "Syne", fontSize: 32, fontWeight: 700, color: "var(--admin-text)", marginTop: 12 }}>
            {loading ? "..." : stats.activePedidos}
          </div>
        </Card>

        <Card style={{ padding: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 11, fontWeight: 600, color: "var(--admin-muted)", textTransform: "uppercase", letterSpacing: 1, display: "inline-flex", alignItems: "center" }}>
              Alertas de Ghost Ride
              <HelpTooltip concept="admin.operacoes.ghost_ride_alerts" />
            </span>
            <AlertTriangle size={20} color="#E84040" />
          </div>
          <div style={{ fontFamily: "Syne", fontSize: 32, fontWeight: 700, color: stats.highRiskRides > 0 ? "#E84040" : "var(--admin-text)", marginTop: 12 }}>
            {loading ? "..." : stats.highRiskRides}
          </div>
        </Card>

        <Card style={{ padding: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 11, fontWeight: 600, color: "var(--admin-muted)", textTransform: "uppercase", letterSpacing: 1 }}>
              Carrinhos Ambulantes
            </span>
            <Shield size={20} color="#F5A623" />
          </div>
          <div style={{ fontFamily: "Syne", fontSize: 32, fontWeight: 700, color: "var(--admin-text)", marginTop: 12 }}>
            {loading ? "..." : stats.activeAmbulantes}
          </div>
        </Card>

        <Card data-testid="operacoes-pizzas-card" style={{ padding: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 11, fontWeight: 600, color: "var(--admin-muted)", textTransform: "uppercase", letterSpacing: 1 }}>
              Pizzas em Andamento
            </span>
            <Pizza size={20} color="#F5A623" />
          </div>
          <div style={{ fontFamily: "Syne", fontSize: 32, fontWeight: 700, color: "var(--admin-text)", marginTop: 12 }}>
            {loading ? "..." : stats.activePizzaPedidos}
          </div>
        </Card>

        <Card data-testid="operacoes-adegas-card" style={{ padding: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 11, fontWeight: 600, color: "var(--admin-muted)", textTransform: "uppercase", letterSpacing: 1 }}>
              Adegas em Andamento
            </span>
            <Wine size={20} color="#A855F7" />
          </div>
          <div style={{ fontFamily: "Syne", fontSize: 32, fontWeight: 700, color: "var(--admin-text)", marginTop: 12 }}>
            {loading ? "..." : stats.activeAdegaPedidos}
          </div>
        </Card>

        <Card style={{ padding: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 11, fontWeight: 600, color: "var(--admin-muted)", textTransform: "uppercase", letterSpacing: 1 }}>
              Côco &amp; Cia (Frota / Pontos)
            </span>
            <Truck size={20} color="#0DB87E" />
          </div>
          <div style={{ fontFamily: "Syne", fontSize: 32, fontWeight: 700, color: "var(--admin-text)", marginTop: 12 }}>
            {loading ? "..." : `${stats.activeCaminhoes} / ${stats.pendingCocoPontos}`}
          </div>
          <div style={{ fontSize: 11, color: "var(--admin-subtle)", marginTop: 4 }}>
            {stats.pendingCocoPontos} ponto(s) aguardando coleta
          </div>
        </Card>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 24, marginBottom: 32 }}>
        
        {/* Ghost Ride Audit Table */}
        <Card style={{ padding: 0, overflow: "hidden" }}>
          <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--admin-border)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h3 style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 700, color: "var(--admin-text)", margin: 0 }}>
              Auditoria Antifraude: Corridas Recentes (Mototáxi)
            </h3>
            <span style={{ fontSize: 12, color: "var(--admin-subtle)" }}>*Pagamentos nunca são bloqueados automaticamente</span>
          </div>

          {loading ? (
            <div style={{ padding: 40, textAlign: "center", color: "var(--admin-subtle)" }}>
              Carregando auditoria de telemetria...
            </div>
          ) : recentRides.length === 0 ? (
            <div style={{ padding: 40, textAlign: "center", color: "var(--admin-subtle)" }}>
              Nenhuma corrida encontrada para monitoramento locacional.
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead style={{ background: "var(--admin-bg)", borderBottom: "1px solid var(--admin-border)" }}>
                  <tr>
                    {(
                      [
                        { key: "created_at", label: "Corrida / Horário", defaultDir: "desc" },
                        { key: "status", label: "Status", defaultDir: "asc" },
                        { key: "price", label: "Valor / Pagamento", defaultDir: "desc" },
                        { key: "est_dist", label: "Dist. Estimada", defaultDir: "desc" },
                        { key: "real_dist", label: "Dist. Real", defaultDir: "desc" },
                        { key: "speed", label: "Vel. Média", defaultDir: "desc" },
                        { key: "flags", label: "Flags de Risco", defaultDir: "desc" },
                        { key: "risk", label: "Nível Risco", defaultDir: "asc" },
                      ] as const
                    ).map((col) => (
                      <SortableTableHeader
                        key={col.key}
                        label={col.label}
                        sortKey={col.key}
                        activeKey={rideSort.key}
                        direction={rideSort.direction}
                        onSort={(k) => toggleRideSort(k, col.defaultDir)}
                        style={{ padding: "12px 24px", fontSize: 11, fontWeight: 700, color: "var(--admin-subtle)", textTransform: "uppercase", letterSpacing: 1 }}
                      />
                    ))}
                    <th style={{ textAlign: "left", padding: "12px 24px", fontSize: 11, fontWeight: 700, color: "var(--admin-subtle)", textTransform: "uppercase", letterSpacing: 1 }}>
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sortedRecentRides.map((r) => {
                    const isHigh = r.risk_level === "risk_high";
                    const isMed = r.risk_level === "risk_medium";
                    const speed = r.average_speed_kmh ? Number(r.average_speed_kmh) : 0;
                    const price = r.final_price || r.estimated_price;
                    
                    return (
                      <tr key={r.id} style={{ borderBottom: "1px solid var(--admin-border)", background: isHigh ? "rgba(232,64,64,0.02)" : "transparent" }}>
                        <td style={{ padding: "16px 24px" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            <span style={{ fontSize: 13, fontWeight: 600, color: "var(--admin-text)" }}>
                              #{r.id.slice(0, 8).toUpperCase()}
                            </span>
                            <Pill
                              bg={r._vertical === "carro" ? "rgba(6,182,212,0.14)" : "rgba(43,110,232,0.12)"}
                              color={r._vertical === "carro" ? "#22D3EE" : "#60A5FA"}
                              size="sm"
                            >
                              {r._vertical === "carro" ? "Carros" : "Mototáxi"}
                            </Pill>
                          </div>
                          <span style={{ display: "block", fontSize: 11, color: "var(--admin-muted)", marginTop: 2 }}>
                            {new Date(r.created_at).toLocaleString("pt-BR")}
                          </span>
                        </td>
                        <td style={{ padding: "16px 24px" }}>
                          {getStatusPill(r.status)}
                        </td>
                        <td style={{ padding: "16px 24px" }}>
                          <span style={{ display: "block", fontSize: 13, fontWeight: 600, color: "var(--admin-text)" }}>
                            {price ? `R$ ${Number(price).toFixed(2).replace(".", ",")}` : "R$ 0,00"}
                          </span>
                          <span style={{ display: "block", fontSize: 11, color: "var(--admin-muted)", textTransform: "uppercase" }}>
                            {r.payment_method || "PIX"}
                          </span>
                        </td>
                        <td style={{ padding: "16px 24px", fontSize: 13, color: "var(--admin-subtle)" }}>
                          {r.distance_km !== undefined ? `${r.distance_km} km` : "N/A"}
                        </td>
                        <td style={{ padding: "16px 24px", fontSize: 13, color: "var(--admin-subtle)", fontWeight: 500 }}>
                          {r.real_distance_km !== undefined ? `${r.real_distance_km} km` : "N/A"}
                        </td>
                        <td style={{ padding: "16px 24px", fontSize: 13, fontWeight: speed > 120 ? 700 : 500, color: speed > 120 ? "#E84040" : "var(--admin-subtle)" }}>
                          {speed} km/h
                        </td>
                        <td style={{ padding: "16px 24px" }}>
                          {r.antifraud_flags && r.antifraud_flags.length > 0 ? (
                            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                              {r.antifraud_flags.map((f, idx) => (
                                <span key={idx}>{getFlagPill(f)}</span>
                              ))}
                            </div>
                          ) : (
                            <span style={{ fontSize: 12, color: "var(--admin-muted)", fontStyle: "italic" }}>Nenhum alerta</span>
                          )}
                        </td>
                        <td style={{ padding: "16px 24px" }}>{getRiskPill(r.risk_level)}</td>
                        <td style={{ padding: "16px 24px" }}>
                          <button
                            onClick={() => setSelectedRide(r)}
                            style={{
                              background: "var(--admin-bg)",
                              border: "1px solid var(--admin-border)",
                              borderRadius: 8,
                              padding: "6px 12px",
                              fontSize: 12,
                              fontWeight: 600,
                              color: "var(--admin-subtle)",
                              cursor: "pointer",
                              display: "flex",
                              alignItems: "center",
                              gap: 6
                            }}
                          >
                            <Eye size={12} /> Trajeto
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 24 }}>
        
        {/* Realtime Live Logs feed */}
        <div>
          <h3 style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 700, color: "var(--admin-text)", marginBottom: 16 }}>
            Feed Operacional de Eventos ao Vivo
          </h3>

          <Card style={{ padding: 24, background: "var(--admin-bg)" }}>
            {liveLogs.length === 0 ? (
              <div style={{ padding: 40, textAlign: "center", color: "var(--admin-muted)" }}>
                Aguardando eventos realtime do Supabase...
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                {liveLogs.map((log) => {
                  const src = getSourceStyle(log.source);
                  return (
                    <div
                      key={log.id}
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        gap: 16,
                        paddingBottom: 14,
                        borderBottom: "1px solid var(--admin-bg)"
                      }}
                    >
                      <div style={{ fontSize: 11, color: "var(--admin-muted)", whiteSpace: "nowrap", paddingTop: 3 }}>
                        {new Date(log.timestamp).toLocaleTimeString("pt-BR")}
                      </div>
                      <div style={{ flexShrink: 0 }}>
                        <Pill bg={src.bg} color={src.color} size="sm">
                          {src.label}
                        </Pill>
                      </div>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 13, fontWeight: 600, color: log.source === "antifraude" ? "#E84040" : "var(--admin-text)" }}>
                          {log.event}
                        </div>
                        {log.payload && (
                          <pre
                            style={{
                              background: "var(--admin-bg)",
                              padding: 10,
                              borderRadius: 8,
                              fontSize: 11,
                              fontFamily: "monospace",
                              color: "var(--admin-subtle)",
                              marginTop: 6,
                              overflowX: "auto",
                              maxHeight: 100,
                            }}
                          >
                            {JSON.stringify(log.payload, null, 2)}
                          </pre>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      </div>

      {/* Modal de Detalhes do Trajeto */}
      {selectedRide && (
        <div 
          style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.6)", zIndex: 1100, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}
          onClick={() => setSelectedRide(null)}
        >
          <div 
            style={{ background: "var(--admin-bg)", borderRadius: 16, width: "100%", maxWidth: 520, padding: 32 }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ fontFamily: "Syne", fontSize: 18, fontWeight: 700, marginBottom: 8, display: "flex", alignItems: "center", gap: 8 }}>
              <MapPin color="#2B6EE8" />
              Trajeto da Corrida #{selectedRide.id.slice(0, 8).toUpperCase()}
            </h3>
            
            <div style={{ marginTop: 20, display: "flex", flexDirection: "column", gap: 14, fontSize: 13 }}>
              <div>
                <span style={{ color: "var(--admin-subtle)", display: "block", marginBottom: 2 }}>Origem GPS:</span>
                <span style={{ color: "var(--admin-text)", fontWeight: 500 }}>
                  {selectedRide.origin ? `Lat: ${selectedRide.origin.lat}, Lng: ${selectedRide.origin.lng}` : "Não mapeado"}
                </span>
              </div>

              <div>
                <span style={{ color: "var(--admin-subtle)", display: "block", marginBottom: 2 }}>Destino GPS:</span>
                <span style={{ color: "var(--admin-text)", fontWeight: 500 }}>
                  {selectedRide.destination ? `Lat: ${selectedRide.destination.lat}, Lng: ${selectedRide.destination.lng}` : "Não mapeado"}
                </span>
              </div>

              <div>
                <span style={{ color: "var(--admin-subtle)", display: "block", marginBottom: 4 }}>Telemetria Detalhada:</span>
                <div style={{ background: "var(--admin-bg)", borderRadius: 12, padding: 14, border: "1px solid var(--admin-bg)", display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={{ color: "var(--admin-subtle)" }}>Distância Estimada:</span>
                    <span style={{ fontWeight: 600, color: "var(--admin-text)" }}>{selectedRide.distance_km} km</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={{ color: "var(--admin-subtle)" }}>Distância Real:</span>
                    <span style={{ fontWeight: 600, color: "var(--admin-text)" }}>{selectedRide.real_distance_km} km</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={{ color: "var(--admin-subtle)" }}>Velocidade Média:</span>
                    <span style={{ fontWeight: 600, color: "var(--admin-text)" }}>{selectedRide.average_speed_kmh} km/h</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={{ color: "var(--admin-subtle)" }}>Duração do Trajeto:</span>
                    <span style={{ fontWeight: 600, color: "var(--admin-text)" }}>{selectedRide.real_duration_min} min</span>
                  </div>
                </div>
              </div>

              {selectedRide.trajectory_polyline && (
                <div>
                  <span style={{ color: "var(--admin-subtle)", display: "block", marginBottom: 2 }}>Polilinha do Trajeto:</span>
                  <span style={{ fontFamily: "monospace", fontSize: 10, background: "var(--admin-bg)", padding: 6, borderRadius: 6, wordBreak: "break-all", display: "block", maxHeight: 60, overflowY: "auto" }}>
                    {selectedRide.trajectory_polyline}
                  </span>
                </div>
              )}
            </div>

            <button
              onClick={() => setSelectedRide(null)}
              style={{
                width: "100%",
                height: 42,
                background: "#2B6EE8",
                color: "#fff",
                border: "none",
                borderRadius: 12,
                fontWeight: 600,
                fontSize: 14,
                cursor: "pointer",
                marginTop: 24
              }}
            >
              Fechar Auditoria
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
