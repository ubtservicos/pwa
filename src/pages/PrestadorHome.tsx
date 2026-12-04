import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bike, Car, ChevronRight, Recycle, ShoppingBag, Sparkles, Wallet, MapPin, CheckCircle, AlertTriangle } from "lucide-react";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { supabase } from "@/lib/supabase";
import { isVerticalEnabled } from "@/config/verticalFlags";
import { getStatusRules, STATUS_THEMES } from "@/lib/statusRules";
import GuidedOnboarding from "@/components/app/GuidedOnboarding";
import MototaxiIncomingRideListener from "@/components/prestador/MototaxiIncomingRideListener";
import CarroIncomingRideListener from "@/components/prestador/CarroIncomingRideListener";
import { ActivationNextStepCard } from "@/components/ActivationNextStepCard";
import { AreaSwitcherDropdown } from "@/components/AreaSwitcherDropdown";

import { useTheme } from "@/hooks/useTheme";

const PrestadorHome = () => {
  const navigate = useNavigate();
  const user = useCurrentUser();
  const theme = useTheme();
  const [showOnboarding, setShowOnboarding] = useState(false);

  useEffect(() => {
    const isTourCompleted =
      localStorage.getItem("ubt_onboarded_prestador") === "true" ||
      localStorage.getItem("ubt_tour_completed_prestador") === "true" ||
      localStorage.getItem("tour_completed") === "true" ||
      (user.uid ? localStorage.getItem(`ubt_tour_completed_${user.uid}`) === "true" : false);

    if (!isTourCompleted && !user.isLoading) {
      setShowOnboarding(true);
    }
  }, [user.uid, user.isLoading]);

  // Load status rules and find rule for current user status
  const rules = getStatusRules();
  const activeRule = user.status && user.status !== "active" ? rules.find((r) => r.key === user.status) : null;
  const colors = activeRule ? (STATUS_THEMES[activeRule.theme] || STATUS_THEMES.Grey) : null;

  if (activeRule && activeRule.blockLogin) {
    return (
      <div
        className="min-h-[100svh] bg-[#0A1128] text-white flex flex-col items-center justify-center p-6 text-center"
        style={{ fontFamily: "DM Sans" }}
      >
        <div
          style={{
            padding: 24,
            borderRadius: "50%",
            background: colors?.bg || "rgba(232,64,64,0.15)",
            color: colors?.color || "#E84040",
            marginBottom: 24,
          }}
        >
          <AlertTriangle size={48} />
        </div>
        <h1 style={{ fontFamily: "Syne", fontSize: 24, fontWeight: 700, color: "white", marginBottom: 12 }}>
          Conta sob {activeRule.label}
        </h1>
        <p style={{ fontSize: 15, color: "rgba(255,255,255,0.70)", maxWidth: 360, lineHeight: 1.6, marginBottom: 20 }}>
          Sua conta foi suspensa temporariamente sob a regra administrativa de <strong>{activeRule.label}</strong> do Superapp UBT.
        </p>

        {/* List of active blocks */}
        <div
          style={{
            background: "rgba(255,255,255,0.05)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: 12,
            padding: 16,
            marginBottom: 28,
            textAlign: "left",
            width: "100%",
            maxWidth: 360,
          }}
        >
          <span style={{ fontSize: 12, fontWeight: 600, color: "rgba(255,255,255,0.50)", display: "block", marginBottom: 8 }}>
            Restrições de Conta Ativas:
          </span>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: "rgba(255,255,255,0.85)", display: "flex", flexDirection: "column", gap: 5 }}>
            {activeRule.blockLogin && <li>Bloqueio de acesso ao aplicativo</li>}
            {activeRule.blockRequests && <li>Bloqueio de prestação/configuração de serviços</li>}
            {activeRule.blockChat && <li>Bloqueio de envio de mensagens no chat</li>}
            {activeRule.blockPayments && <li>Bloqueio de pagamentos e saques</li>}
            {activeRule.hideProfile && <li>Ocultação do perfil em pesquisas públicas</li>}
          </ul>
          {activeRule.durationDays && (
            <span style={{ display: "block", fontSize: 11, color: "rgba(255,255,255,0.40)", marginTop: 12 }}>
              Duração estimada: {activeRule.durationDays} dias
            </span>
          )}
        </div>

        <button
          onClick={async () => {
            await supabase.auth.signOut();
            window.location.href = "/login";
          }}
          style={{
            background: colors?.color || "#E84040",
            color: "white",
            border: "none",
            borderRadius: 12,
            padding: "12px 28px",
            fontSize: 14,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          Sair da Conta
        </button>
      </div>
    );
  }

  const initials = user.name.split(" ").map((p) => p[0]).slice(0, 2).join("");


  // States for toggling services on the home page
  const [activeServices, setActiveServices] = useState<Record<string, boolean>>({
    mototaxi: false,
    carro: false,
    ambulante: false,
    diarista: false,
    coco: false
  });

  const [registeredServices, setRegisteredServices] = useState<{
    mototaxi: boolean;
    carro: boolean;
    ambulante: boolean;
    diarista: boolean;
    coco: boolean;
    loaded: boolean;
  }>({
    mototaxi: false,
    carro: false,
    ambulante: false,
    diarista: false,
    coco: false,
    loaded: false,
  });

  const hasMototaxi = !!registeredServices.mototaxi;
  const isMototaxiPending = user.kycStatus === "pending";
  const carrosEnabled = isVerticalEnabled("carros");
  const hasCarro = carrosEnabled && !!registeredServices.carro;
  const isCarroPending = user.carroKycStatus === "pending";
  const ambulantesEnabled = isVerticalEnabled("ambulantes");
  const diaristasEnabled = isVerticalEnabled("diaristas");
  const hasAmbulante = ambulantesEnabled && !!registeredServices.ambulante;
  const isAmbulantePending = user.ambulanteKycStatus === "pending";
  const hasDiarista = diaristasEnabled && !!registeredServices.diarista;
  const isDiaristaPending = user.diaristaKycStatus === "pending";
  const hasCoco = !!registeredServices.coco;

  const [pedidosAmbulante, setPedidosAmbulante] = useState<any[]>([]);
  const [activeCaminhao, setActiveCaminhao] = useState<any | null>(null);

  useEffect(() => {
    if (!user.uid) return;

    const fetchAllServiceStatuses = async () => {
      try {
        // 1. Mototáxi, Carros, Ambulante, Diarista e Vínculo Administrativo Côco & Cia
        const [
          { data: motoData },
          { data: motoPerfil },
          { data: carroData },
          { data: carroPerfil },
          { data: ambData },
          { data: ambPerfil },
          { data: diaData },
          { data: cocoColab }
        ] = await Promise.all([
          supabase.from("mototaxi_sessoes").select("is_online").eq("prestador_id", user.uid).maybeSingle(),
          supabase.from("prestador_mototaxi").select("user_id, kyc_status").eq("user_id", user.uid).maybeSingle(),
          supabase.from("carro_sessoes").select("is_online").eq("prestador_id", user.uid).maybeSingle(),
          supabase.from("prestador_carro").select("user_id, kyc_status").eq("user_id", user.uid).maybeSingle(),
          supabase.from("ambulante_sessions").select("is_online").eq("id", user.uid).maybeSingle(),
          supabase.from("prestador_ambulante").select("user_id, kyc_status").eq("user_id", user.uid).maybeSingle(),
          supabase.from("diarista_perfis").select("is_online, kyc_status").eq("user_id", user.uid).maybeSingle(),
          supabase
            .from("coco_colaboradores")
            .select("id, perfil, is_ativo, status_aprovacao")
            .eq("user_id", user.uid)
            .eq("is_ativo", true)
            .eq("status_aprovacao", "aprovado")
            .maybeSingle()
        ]);

        const hasMoto = !!motoPerfil || !!motoData || user.role === "mototaxista" || user.role === "mototaxi" || user.kycStatus === "approved" || localStorage.getItem(`moto_session_${user.uid}`) === "1";
        const hasCar = Boolean(carroPerfil?.kyc_status === "approved" || carroData || user.carroKycStatus === "approved");
        const hasAmb = Boolean(ambPerfil?.kyc_status === "approved" || user.ambulanteKycStatus === "approved");
        const hasDia = Boolean(diaData?.kyc_status === "approved" || user.diaristaKycStatus === "approved");
        // Botão Côco & Cia só aparece para usuários efetivamente cadastrados e ativos em coco_colaboradores
        const hasCc = Boolean(cocoColab);

        if (cocoColab && !localStorage.getItem("caminhaoId")) {
          const { data: linkedTrucks } = await supabase
            .from("coco_caminhoes")
            .select("id, is_online, colaboradores_ids, prestador_id")
            .eq("status_aprovacao", "approved");
          const matchTruck = (linkedTrucks || []).find(
            (tr: any) =>
              tr.prestador_id === user.uid ||
              (Array.isArray(tr.colaboradores_ids) && tr.colaboradores_ids.includes(cocoColab.id))
          );
          if (matchTruck) {
            localStorage.setItem("caminhaoId", matchTruck.id);
            setActiveCaminhao(matchTruck);
            setActiveServices((prev) => ({ ...prev, coco: !!matchTruck.is_online }));
          }
        }

        setRegisteredServices({
          mototaxi: hasMoto,
          carro: hasCar,
          ambulante: hasAmb,
          diarista: hasDia,
          coco: hasCc,
          loaded: true,
        });

        setActiveServices((prev) => ({
          ...prev,
          mototaxi: !!motoData?.is_online,
          carro: !!carroData?.is_online,
          ambulante: !!ambData?.is_online,
          diarista: !!diaData?.is_online,
        }));
      } catch (err) {
        console.error("Erro ao sincronizar status dos serviços do prestador:", err);
      }
    };

    fetchAllServiceStatuses();
  }, [user.uid, user.role, user.kycStatus, user.carroKycStatus, user.ambulanteKycStatus, user.diaristaKycStatus]);

  useEffect(() => {
    const caminhaoId = localStorage.getItem("caminhaoId");
    if (!caminhaoId) {
      setActiveCaminhao(null);
      setActiveServices(prev => ({ ...prev, coco: false }));
      return;
    }

    const fetchActiveCaminhao = async () => {
      try {
        const { data, error } = await supabase
          .from("coco_caminhoes")
          .select("*")
          .eq("id", caminhaoId)
          .single();
        if (data) {
          setActiveCaminhao(data);
          setActiveServices(prev => ({ ...prev, coco: !!data.is_online }));
        } else {
          setActiveCaminhao(null);
          setActiveServices(prev => ({ ...prev, coco: false }));
        }
      } catch (err) {
        console.error("Erro ao buscar caminhão ativo no home:", err);
      }
    };

    fetchActiveCaminhao();

    const channel = supabase
      .channel(`public:coco_caminhoes:active:${caminhaoId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "coco_caminhoes", filter: `id=eq.${caminhaoId}` },
        (payload) => {
          const updated = payload.new as any;
          setActiveCaminhao(updated);
          setActiveServices(prev => ({ ...prev, coco: !!updated.is_online }));
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const toggleService = async (e: React.MouseEvent, key: string) => {
    e.stopPropagation();
    if (activeRule && activeRule.blockRequests) {
      alert(`Serviço temporariamente bloqueado devido ao status: ${activeRule.label}`);
      return;
    }
    if (key === 'coco') {
      const caminhaoId = localStorage.getItem("caminhaoId");
      if (!caminhaoId) {
        alert("Selecione um veículo na Central do Coletor antes de ficar online.");
        navigate("/app/prestador/coco/online");
        return;
      }
      const newStatus = !activeServices.coco;
      try {
        const { error } = await supabase
          .from("coco_caminhoes")
          .update({ is_online: newStatus })
          .eq("id", caminhaoId);
        if (error) throw error;
        setActiveServices(prev => ({ ...prev, coco: newStatus }));
      } catch (err) {
        console.error("Erro ao alterar status do caminhão:", err);
      }
      return;
    }

    const nextStatus = !activeServices[key];
    setActiveServices(prev => ({ ...prev, [key]: nextStatus }));

    if (!user.uid) return;

    try {
      if (key === 'mototaxi') {
        const { data: existing } = await supabase
          .from('mototaxi_sessoes')
          .select('id')
          .eq('prestador_id', user.uid)
          .maybeSingle();

        if (existing) {
          await supabase
            .from('mototaxi_sessoes')
            .update({ is_online: nextStatus, updated_at: new Date().toISOString() })
            .eq('prestador_id', user.uid);
        } else {
          await supabase
            .from('mototaxi_sessoes')
            .insert({ prestador_id: user.uid, is_online: nextStatus, updated_at: new Date().toISOString() });
        }
      } else if (key === 'carro') {
        await supabase
          .from('carro_sessoes')
          .upsert(
            { prestador_id: user.uid, is_online: nextStatus, updated_at: new Date().toISOString() },
            { onConflict: 'prestador_id' }
          );
        await supabase
          .from('prestador_carro')
          .update({ is_online: nextStatus, updated_at: new Date().toISOString() })
          .eq('user_id', user.uid);
      } else if (key === 'ambulante') {
        if (nextStatus && user.ambulanteKycStatus !== 'approved') {
          setActiveServices((prev) => ({ ...prev, ambulante: false }));
          navigate(
            user.ambulanteKycStatus === 'pending'
              ? '/app/prestador/ambulantes/kyc-pending'
              : '/app/prestador/ambulantes/onboarding',
          );
          return;
        }
        const { data: existing } = await supabase
          .from('ambulante_sessions')
          .select('id')
          .eq('id', user.uid)
          .maybeSingle();

        if (existing) {
          const { error } = await supabase
            .from('ambulante_sessions')
            .update({ is_online: nextStatus, updated_at: new Date().toISOString() })
            .eq('id', user.uid);
          if (error) throw error;
        } else {
          const { error } = await supabase
            .from('ambulante_sessions')
            .insert({
              id: user.uid,
              prestador_id: user.uid,
              modalidade: 'both',
              is_online: nextStatus,
              updated_at: new Date().toISOString(),
            });
          if (error) throw error;
        }
      } else if (key === 'diarista') {
        if (nextStatus && user.diaristaKycStatus !== 'approved') {
          setActiveServices((prev) => ({ ...prev, diarista: false }));
          navigate(
            user.diaristaKycStatus === 'pending'
              ? '/app/prestador/diaristas/kyc-pending'
              : '/app/prestador/diaristas/onboarding',
          );
          return;
        }
        const { error } = await supabase
          .from('diarista_perfis')
          .update({ is_online: nextStatus })
          .eq('user_id', user.uid);
        if (error) throw error;
      }
    } catch (err) {
      console.error(`Erro ao persistir status online do serviço ${key}:`, err);
    }
  };

  // Fetch Ambulante Pedidos if Ambulante is active
  useEffect(() => {
    if (!activeServices.ambulante || !user.uid) return;

    const fetchPedidos = async () => {
      const { data } = await supabase
        .from('pedidos')
        .select(`id, status, total, modalidade, delivery_address, delivery_referencia, pedido_itens(nome, qty, emoji)`)
        .eq('prestador_id', user.uid)
        .eq('status', 'pending');
      
      if (data) setPedidosAmbulante(data);
    };

    fetchPedidos();

    const channel = supabase
      .channel('public:pedidos:prestador')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'pedidos', filter: `prestador_id=eq.${user.uid}` }, () => {
        fetchPedidos();
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'pedidos', filter: `prestador_id=eq.${user.uid}` }, () => {
        fetchPedidos();
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [activeServices.ambulante, user.uid]);

  const hasAnyActive = Object.values(activeServices).some(v => v);

  const handleServiceNavigate = (to: string) => {
    if (activeRule && activeRule.blockRequests) {
      alert(`Serviço temporariamente bloqueado devido ao status: ${activeRule.label}`);
      return;
    }
    navigate(to);
  };

  return (
    <div
      className="min-h-[100svh] overflow-y-auto text-zinc-100"
      style={{ background: theme.bg, padding: "24px", paddingBottom: "100px" }}
    >
      <MototaxiIncomingRideListener isOnline={activeServices.mototaxi} />
      <CarroIncomingRideListener isOnline={activeServices.carro} />
      {activeRule && (
        <div
          style={{
            background: colors?.bg || "rgba(245,166,35,0.08)",
            border: `1px solid ${colors?.border || "rgba(245,166,35,0.20)"}`,
            color: colors?.color || "#F5A623",
            borderRadius: 20,
            padding: 16,
            marginBottom: 20,
            fontFamily: "DM Sans",
            fontSize: 13,
            lineHeight: 1.5,
            display: "flex",
            flexDirection: "column",
            gap: 6
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 700 }}>
            <AlertTriangle size={16} /> Atenção: Conta sob {activeRule.label}
          </div>
          <div>
            Sua conta está sob o status <strong>{activeRule.label}</strong>.
            As seguintes restrições estão ativas para você:
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 4 }}>
            {activeRule.blockRequests && <span style={{ background: "rgba(255,255,255,0.05)", borderRadius: 6, padding: "2px 6px", fontSize: 11 }}>Prestar/Configurar serviços</span>}
            {activeRule.blockChat && <span style={{ background: "rgba(255,255,255,0.05)", borderRadius: 6, padding: "2px 6px", fontSize: 11 }}>Chat e mensagens</span>}
            {activeRule.blockPayments && <span style={{ background: "rgba(255,255,255,0.05)", borderRadius: 6, padding: "2px 6px", fontSize: 11 }}>Pagamentos/Saques</span>}
            {activeRule.hideProfile && <span style={{ background: "rgba(255,255,255,0.05)", borderRadius: 6, padding: "2px 6px", fontSize: 11 }}>Perfil oculto</span>}
          </div>
        </div>
      )}

      {/* Header */}
      <header className="flex items-start justify-between">
        <div>
          <h1 className="font-display text-[22px] font-bold" style={{ color: theme.text }}>
            Olá, {user.name.split(" ")[0]} 👋
          </h1>
          <p className="mt-1 font-sans text-[14px]" style={{ color: theme.subtle }}>
            Pronto para ganhar dinheiro hoje?
          </p>
        </div>
        <div className="flex items-center gap-3">
          <AreaSwitcherDropdown desktopOnly />
          <div
            className="w-11 h-11 rounded-full flex items-center justify-center"
            style={{ background: "rgba(13,184,126,0.15)", border: "2px solid #0DB87E" }}
          >
            <span className="font-display text-[14px] font-bold" style={{ color: "#0DB87E" }}>
              {initials}
            </span>
          </div>
        </div>
      </header>

      {/* Switch Hub no Topo */}
      <section className="mt-5 flex">
        <div
          className="inline-flex items-center rounded-full p-1 w-full"
          style={{ background: theme.surface }}
        >
          <button
            type="button"
            onClick={() => {
              const activeRideStr = sessionStorage.getItem("ubt_active_ride");
              if (activeRideStr) {
                try {
                  const activeRide = JSON.parse(activeRideStr);
                  if (activeRide.prestador_id && activeRide.prestador_id === user.uid) {
                    sessionStorage.removeItem("ubt_active_ride");
                  }
                } catch {
                  sessionStorage.removeItem("ubt_active_ride");
                }
              }
              navigate("/app/home");
            }}
            className="font-sans text-[13px] flex-1"
            style={{ color: theme.muted, padding: "8px 0" }}
          >
            Tomador
          </button>
          <button
            type="button"
            className="rounded-full font-display text-[13px] font-semibold text-white shadow-sm flex-1"
            style={{ background: "#0DB87E", padding: "8px 0" }}
          >
            Prestador
          </button>
        </div>
      </section>

      {/* Trilha de Ativação Progressiva — Prestador (Cadastro Complementar -> Mercado Pago OAuth) */}
      <ActivationNextStepCard mode="provider" returnTo="/app/prestador/home" className="mt-5" />

      {/* Ganhos Resumo - Clicável */}
      <button
        type="button"
        onClick={() => navigate("/app/gerenciar")}
        className="mt-6 w-full rounded-[20px] flex items-center justify-between text-left transition-transform active:scale-95"
        style={{
          background: theme.surface,
          padding: "20px",
          border: `1px solid ${theme.border}`,
          boxShadow: "0 4px 16px rgba(0,0,0,0.15)",
        }}
      >
        <div>
          <p className="font-sans text-[12px] uppercase" style={{ color: theme.muted, letterSpacing: "1px" }}>
            Ganhos da semana
          </p>
          <div className="flex items-center gap-2 mt-1">
            <span className="font-display text-[24px] font-bold" style={{ color: theme.text }}>R$ 0,00</span>
          </div>
        </div>
        <div className="w-12 h-12 rounded-full bg-white/10 flex items-center justify-center">
          <Wallet size={24} color="#0DB87E" />
        </div>
      </button>

      {/* Serviços Configurados */}
      <section className="mt-8">
        <h2 className="font-display text-[16px] font-bold" style={{ color: theme.text, marginBottom: 12 }}>
          Meus Serviços Ativos
        </h2>
        <div className="flex flex-col gap-3">
          
          {registeredServices.mototaxi && (
            <div
              className="flex items-center w-full rounded-[20px] p-4 text-left"
              style={{ background: theme.surface, border: `1px solid ${theme.border}` }}
            >
              <div className="w-12 h-12 rounded-2xl flex items-center justify-center flex-shrink-0" style={{ background: "rgba(13,184,126,0.15)" }}>
                <Bike size={24} color="#0DB87E" />
              </div>
              <div className="ml-4 flex-1 cursor-pointer" onClick={() => handleServiceNavigate("/app/prestador/mototaxi/online")}>
                <h3 className="font-display text-[16px] font-bold" style={{ color: theme.text }}>Mototaxi</h3>
                <p className="font-sans text-[13px]" style={{ color: theme.subtle, marginTop: 2 }}>Corridas e Entregas</p>
              </div>
              <button
                type="button"
                onClick={(e) => toggleService(e, 'mototaxi')}
                className="w-[52px] h-[28px] rounded-full relative transition-colors"
                style={{ background: activeServices.mototaxi ? "#0DB87E" : theme.border }}
              >
                <span
                  className="block w-6 h-6 bg-white rounded-full absolute top-[2px] transition-transform"
                  style={{ transform: activeServices.mototaxi ? "translateX(24px)" : "translateX(2px)", boxShadow: "0 2px 4px rgba(0,0,0,0.2)" }}
                />
              </button>
            </div>
          )}

          {hasCarro && (
            <div
              className="flex items-center w-full rounded-[20px] p-4 text-left"
              style={{ background: theme.surface, border: `1px solid ${theme.border}` }}
            >
              <div className="w-12 h-12 rounded-2xl flex items-center justify-center flex-shrink-0" style={{ background: "rgba(13,184,126,0.15)" }}>
                <Car size={24} color="#0DB87E" />
              </div>
              <div className="ml-4 flex-1 cursor-pointer" onClick={() => handleServiceNavigate("/app/prestador/carros/online")}>
                <h3 className="font-display text-[16px] font-bold" style={{ color: theme.text }}>Carros</h3>
                <p className="font-sans text-[13px]" style={{ color: theme.subtle, marginTop: 2 }}>Corridas e Entregas de Carro</p>
              </div>
              <button
                type="button"
                onClick={(e) => toggleService(e, 'carro')}
                className="w-[52px] h-[28px] rounded-full relative transition-colors"
                style={{ background: activeServices.carro ? "#0DB87E" : theme.border }}
              >
                <span
                  className="block w-6 h-6 bg-white rounded-full absolute top-[2px] transition-transform"
                  style={{ transform: activeServices.carro ? "translateX(24px)" : "translateX(2px)", boxShadow: "0 2px 4px rgba(0,0,0,0.2)" }}
                />
              </button>
            </div>
          )}

          {hasAmbulante && (
            <div
              className="flex items-center w-full rounded-[20px] p-4 text-left"
              style={{ background: theme.surface, border: `1px solid ${theme.border}` }}
            >
              <div className="w-12 h-12 rounded-2xl flex items-center justify-center flex-shrink-0" style={{ background: "rgba(13,184,126,0.15)" }}>
                <ShoppingBag size={24} color="#0DB87E" />
              </div>
              <div className="ml-4 flex-1 cursor-pointer" onClick={() => handleServiceNavigate("/app/prestador/ambulantes/online")}>
                <h3 className="font-display text-[16px] font-bold" style={{ color: theme.text }}>Ambulante</h3>
                <p className="font-sans text-[13px]" style={{ color: theme.subtle, marginTop: 2 }}>Vendas de produtos</p>
              </div>
              <button
                type="button"
                onClick={(e) => toggleService(e, 'ambulante')}
                className="w-[52px] h-[28px] rounded-full relative transition-colors"
                style={{ background: activeServices.ambulante ? "#0DB87E" : theme.border }}
              >
                <span
                  className="block w-6 h-6 bg-white rounded-full absolute top-[2px] transition-transform"
                  style={{ transform: activeServices.ambulante ? "translateX(24px)" : "translateX(2px)", boxShadow: "0 2px 4px rgba(0,0,0,0.2)" }}
                />
              </button>
            </div>
          )}

          {hasDiarista && (
            <div
              className="flex items-center w-full rounded-[20px] p-4 text-left"
              style={{ background: theme.surface, border: `1px solid ${theme.border}` }}
            >
              <div className="w-12 h-12 rounded-2xl flex items-center justify-center flex-shrink-0" style={{ background: "rgba(13,184,126,0.15)" }}>
                <Sparkles size={24} color="#0DB87E" />
              </div>
              <div className="ml-4 flex-1 cursor-pointer" onClick={() => handleServiceNavigate("/app/prestador/diaristas/agenda")}>
                <h3 className="font-display text-[16px] font-bold" style={{ color: theme.text }}>Diarista</h3>
                <p className="font-sans text-[13px]" style={{ color: theme.subtle, marginTop: 2 }}>Limpeza e Faxina</p>
              </div>
              <button
                type="button"
                onClick={(e) => toggleService(e, 'diarista')}
                className="w-[52px] h-[28px] rounded-full relative transition-colors"
                style={{ background: activeServices.diarista ? "#0DB87E" : theme.border }}
              >
                <span
                  className="block w-6 h-6 bg-white rounded-full absolute top-[2px] transition-transform"
                  style={{ transform: activeServices.diarista ? "translateX(24px)" : "translateX(2px)", boxShadow: "0 2px 4px rgba(0,0,0,0.2)" }}
                />
              </button>
            </div>
          )}

          {isVerticalEnabled("coco_cia") && registeredServices.coco && (
            <div
              className="flex items-center w-full rounded-[20px] p-4 text-left"
              style={{ background: theme.surface, border: `1px solid ${theme.border}` }}
            >
              <div className="w-12 h-12 rounded-2xl flex items-center justify-center flex-shrink-0" style={{ background: "rgba(13,184,126,0.15)" }}>
                <Recycle size={24} color="#0DB87E" />
              </div>
              <div className="ml-4 flex-1 cursor-pointer" onClick={() => handleServiceNavigate("/app/prestador/coco/online")}>
                <h3 className="font-display text-[16px] font-bold" style={{ color: theme.text }}>Côco & Cia</h3>
                <p className="font-sans text-[13px]" style={{ color: theme.subtle, marginTop: 2 }}>Coleta e Reciclagem</p>
              </div>
              <button
                type="button"
                onClick={(e) => toggleService(e, 'coco')}
                className="w-[52px] h-[28px] rounded-full relative transition-colors"
                style={{ background: activeServices.coco ? "#0DB87E" : theme.border }}
              >
                <span
                  className="block w-6 h-6 bg-white rounded-full absolute top-[2px] transition-transform"
                  style={{ transform: activeServices.coco ? "translateX(24px)" : "translateX(2px)", boxShadow: "0 2px 4px rgba(0,0,0,0.2)" }}
                />
              </button>
            </div>
          )}

          {registeredServices.loaded && !registeredServices.mototaxi && !hasCarro && !registeredServices.ambulante && !registeredServices.diarista && !registeredServices.coco && (
            <div className="text-center py-6">
              <p className="font-sans text-[14px]" style={{ color: theme.muted }}>Você ainda não configurou nenhum serviço.</p>
            </div>
          )}
        </div>
      </section>

      {/* Pedidos Recebidos Area */}
      {hasAnyActive && (
        <section className="mt-8">
          <div className="flex items-center gap-2 mb-4">
            <span
              className="block w-2.5 h-2.5 rounded-full"
              style={{ background: "#0DB87E", animation: "ubt-pulse-dot 1.4s ease-in-out infinite" }}
            />
            <h2 className="font-display text-[16px] font-bold" style={{ color: theme.text }}>
              Recebendo Pedidos...
            </h2>
          </div>

          <div className="flex flex-col gap-3">
            {/* Ambulante Orders */}
            {activeServices.ambulante && pedidosAmbulante.map(p => (
              <div key={p.id} className="rounded-2xl p-4 border border-[#0DB87E] shadow-sm relative overflow-hidden" style={{ background: theme.surface }}>
                <div className="absolute top-0 right-0 bg-[#0DB87E] text-white font-sans text-[10px] font-bold uppercase px-3 py-1 rounded-bl-xl">
                  Novo Pedido
                </div>
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-10 h-10 rounded-full bg-[#E6FAF4]/15 flex items-center justify-center text-[18px]">
                    {p.pedido_itens?.[0]?.emoji || '🛍️'}
                  </div>
                  <div>
                    <p className="font-display text-[15px] font-bold" style={{ color: theme.text }}>Venda Ambulante</p>
                    <p className="font-sans text-[12px]" style={{ color: theme.subtle }}>
                      {p.pedido_itens?.length || 0} itens • {(p.modalidade === 'delivery' || p.modalidade === 'entrega') ? 'Entrega' : 'Retirada'}
                    </p>
                  </div>
                  <div className="ml-auto text-right">
                    <p className="font-display text-[16px] font-bold text-[#0DB87E]">R$ {Number(p.total || 0).toFixed(2)}</p>
                  </div>
                </div>
                
                {(p.modalidade === 'delivery' || p.modalidade === 'entrega') && (
                  <div className="rounded-xl p-3 mb-3" style={{ background: theme.bg }}>
                    <p className="font-sans text-[12px] flex items-center gap-1" style={{ color: theme.subtle }}>
                      <MapPin size={14} color="#E84040"/> {p.delivery_address || "Endereço não informado"}
                    </p>
                    {p.delivery_referencia && (
                      <p className="font-sans text-[11px] font-semibold mt-1" style={{ color: theme.text }}>
                        Ref: {p.delivery_referencia}
                      </p>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => handleServiceNavigate(`/app/prestador/ambulantes/pedido/${p.id}`)}
                  className="w-full bg-[#0DB87E] text-white font-display font-bold text-[14px] py-3 rounded-xl flex items-center justify-center gap-2"
                >
                  <CheckCircle size={16} /> Aceitar Pedido
                </button>
              </div>
            ))}

            {/* Ambulante Placeholder */}
            {activeServices.ambulante && pedidosAmbulante.length === 0 && (
              <div className="rounded-2xl p-4 shadow-sm text-center" style={{ background: theme.surface, border: `1px solid ${theme.border}` }}>
                <ShoppingBag size={28} className="mx-auto mb-2 opacity-50" style={{ color: theme.muted }} />
                <p className="font-sans text-[13px]" style={{ color: theme.subtle }}>Aguardando novos pedidos de Ambulante...</p>
              </div>
            )}

            {/* Mototaxi Placeholder */}
            {activeServices.mototaxi && (
              <div className="rounded-2xl p-4 shadow-sm text-center" style={{ background: theme.surface, border: `1px solid ${theme.border}` }}>
                <Bike size={28} className="mx-auto mb-2 opacity-50" style={{ color: theme.muted }} />
                <p className="font-sans text-[13px]" style={{ color: theme.subtle }}>Aguardando chamados de Mototaxi na sua região...</p>
              </div>
            )}

            {/* Carros Placeholder */}
            {activeServices.carro && (
              <div className="rounded-2xl p-4 shadow-sm text-center" style={{ background: theme.surface, border: `1px solid ${theme.border}` }}>
                <Car size={28} className="mx-auto mb-2 opacity-50" style={{ color: theme.muted }} />
                <p className="font-sans text-[13px]" style={{ color: theme.subtle }}>Aguardando chamados de Carros na sua região...</p>
              </div>
            )}

            {/* Diarista Placeholder */}
            {activeServices.diarista && (
              <div className="rounded-2xl p-4 shadow-sm text-center" style={{ background: theme.surface, border: `1px solid ${theme.border}` }}>
                <Sparkles size={28} className="mx-auto mb-2 opacity-50" style={{ color: theme.muted }} />
                <p className="font-sans text-[13px]" style={{ color: theme.subtle }}>Você será notificado se surgirem serviços de limpeza compatíveis.</p>
              </div>
            )}
            
            {/* Coco Placeholder */}
            {activeServices.coco && (
              <div className="rounded-2xl p-4 shadow-sm text-center" style={{ background: theme.surface, border: `1px solid ${theme.border}` }}>
                <Recycle size={28} className="mx-auto mb-2 opacity-50" style={{ color: theme.muted }} />
                <p className="font-sans text-[13px]" style={{ color: theme.subtle }}>Aguardando rotas de coleta na região.</p>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Adicionar Novo Serviço */}
      <section className="mt-8">
        <h2 className="font-display text-[14px] font-bold" style={{ color: theme.muted, marginBottom: 12, textTransform: "uppercase", letterSpacing: "1px" }}>
          Mais Oportunidades
        </h2>
        <div className="flex flex-col gap-3">
          {!hasMototaxi && (
            <button
              type="button"
              onClick={() => handleServiceNavigate(isMototaxiPending ? "/app/prestador/mototaxi/kyc-pending" : "/app/prestador/mototaxi/onboarding")}
              className="flex items-center w-full bg-transparent border-2 border-dashed rounded-[20px] p-4 text-left transition-colors"
              style={{ borderColor: isMototaxiPending ? "rgba(245,166,35,0.4)" : theme.border }}
            >
              <div
                className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0"
                style={{ background: isMototaxiPending ? "rgba(245,166,35,0.12)" : theme.bg }}
              >
                <Bike size={20} color={isMototaxiPending ? "#F5A623" : theme.muted} />
              </div>
              <div className="ml-3 flex-1">
                <h3 className="font-display text-[15px] font-bold" style={{ color: theme.text }}>Mototaxi</h3>
                {isMototaxiPending ? (
                  <p className="font-sans text-[12px] font-medium flex items-center gap-1.5" style={{ color: "#F5A623" }}>
                    <span>Em análise</span>
                    <span style={{ fontSize: 10 }}>⏳</span>
                  </p>
                ) : (
                  <p className="font-sans text-[12px]" style={{ color: theme.muted }}>Configurar serviço</p>
                )}
              </div>
              <ChevronRight size={18} color={isMototaxiPending ? "#F5A623" : theme.border} />
            </button>
          )}
          {!hasCarro && carrosEnabled && (
            <button
              type="button"
              onClick={() => handleServiceNavigate(isCarroPending ? "/app/prestador/carros/kyc-pending" : "/app/prestador/carros/onboarding")}
              className="flex items-center w-full bg-transparent border-2 border-dashed rounded-[20px] p-4 text-left transition-colors"
              style={{ borderColor: isCarroPending ? "rgba(245,166,35,0.4)" : theme.border }}
            >
              <div
                className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0"
                style={{ background: isCarroPending ? "rgba(245,166,35,0.12)" : theme.bg }}
              >
                <Car size={20} color={isCarroPending ? "#F5A623" : theme.muted} />
              </div>
              <div className="ml-3 flex-1">
                <h3 className="font-display text-[15px] font-bold" style={{ color: theme.text }}>Carros</h3>
                {isCarroPending ? (
                  <p className="font-sans text-[12px] font-medium flex items-center gap-1.5" style={{ color: "#F5A623" }}>
                    <span>Em análise</span>
                    <span style={{ fontSize: 10 }}>⏳</span>
                  </p>
                ) : (
                  <p className="font-sans text-[12px]" style={{ color: theme.muted }}>Configurar serviço</p>
                )}
              </div>
              <ChevronRight size={18} color={isCarroPending ? "#F5A623" : theme.border} />
            </button>
          )}
          {!hasAmbulante && (
            <button
              type="button"
              disabled={!ambulantesEnabled}
              aria-disabled={!ambulantesEnabled}
              onClick={() => {
                if (ambulantesEnabled) {
                  handleServiceNavigate(
                    isAmbulantePending
                      ? "/app/prestador/ambulantes/kyc-pending"
                      : "/app/prestador/ambulantes/onboarding",
                  );
                }
              }}
              className="flex items-center w-full bg-transparent border-2 border-dashed rounded-[20px] p-4 text-left"
              style={{
                borderColor:
                  ambulantesEnabled && isAmbulantePending ? "rgba(245,166,35,0.4)" : theme.border,
                opacity: ambulantesEnabled ? 1 : 0.45,
                cursor: ambulantesEnabled ? "pointer" : "not-allowed",
              }}
            >
              <div
                className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0"
                style={{
                  background:
                    ambulantesEnabled && isAmbulantePending ? "rgba(245,166,35,0.12)" : theme.bg,
                }}
              >
                <ShoppingBag
                  size={20}
                  color={ambulantesEnabled && isAmbulantePending ? "#F5A623" : theme.muted}
                />
              </div>
              <div className="ml-3 flex-1">
                <h3 className="font-display text-[15px] font-bold" style={{ color: theme.text }}>
                  Ambulante
                </h3>
                {!ambulantesEnabled ? (
                  <p className="font-sans text-[12px]" style={{ color: theme.muted }}>
                    Disponível em breve
                  </p>
                ) : isAmbulantePending ? (
                  <p
                    className="font-sans text-[12px] font-medium flex items-center gap-1.5"
                    style={{ color: "#F5A623" }}
                  >
                    <span>Em análise</span>
                    <span style={{ fontSize: 10 }}>⏳</span>
                  </p>
                ) : (
                  <p className="font-sans text-[12px]" style={{ color: theme.muted }}>
                    Configurar vendas
                  </p>
                )}
              </div>
              {ambulantesEnabled ? (
                <ChevronRight
                  size={18}
                  color={isAmbulantePending ? "#F5A623" : theme.border}
                />
              ) : (
                <span
                  className="px-2 py-0.5 rounded-full font-sans text-[10px] font-semibold"
                  style={{ background: "rgba(255,255,255,0.10)", color: "rgba(255,255,255,0.65)" }}
                >
                  Em breve
                </span>
              )}
            </button>
          )}
          {!hasDiarista && (
            <button
              type="button"
              disabled={!diaristasEnabled}
              aria-disabled={!diaristasEnabled}
              onClick={() => {
                if (diaristasEnabled) {
                  handleServiceNavigate(
                    isDiaristaPending
                      ? "/app/prestador/diaristas/kyc-pending"
                      : "/app/prestador/diaristas/onboarding",
                  );
                }
              }}
              className="flex items-center w-full bg-transparent border-2 border-dashed rounded-[20px] p-4 text-left"
              style={{
                borderColor:
                  diaristasEnabled && isDiaristaPending ? "rgba(245,166,35,0.4)" : theme.border,
                opacity: diaristasEnabled ? 1 : 0.45,
                cursor: diaristasEnabled ? "pointer" : "not-allowed",
              }}
            >
              <div
                className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0"
                style={{
                  background:
                    diaristasEnabled && isDiaristaPending ? "rgba(245,166,35,0.12)" : theme.bg,
                }}
              >
                <Sparkles
                  size={20}
                  color={diaristasEnabled && isDiaristaPending ? "#F5A623" : theme.muted}
                />
              </div>
              <div className="ml-3 flex-1">
                <h3 className="font-display text-[15px] font-bold" style={{ color: theme.text }}>Diarista</h3>
                {!diaristasEnabled ? (
                  <p className="font-sans text-[12px]" style={{ color: theme.muted }}>
                    Disponível em breve
                  </p>
                ) : isDiaristaPending ? (
                  <p
                    className="font-sans text-[12px] font-medium flex items-center gap-1.5"
                    style={{ color: "#F5A623" }}
                  >
                    <span>Em análise</span>
                    <span style={{ fontSize: 10 }}>⏳</span>
                  </p>
                ) : (
                  <p className="font-sans text-[12px]" style={{ color: theme.muted }}>
                    Configurar agenda e KYC
                  </p>
                )}
              </div>
              {diaristasEnabled ? (
                <ChevronRight size={18} color={isDiaristaPending ? "#F5A623" : theme.border} />
              ) : (
                <span
                  className="px-2 py-0.5 rounded-full font-sans text-[10px] font-semibold"
                  style={{ background: "rgba(255,255,255,0.10)", color: "rgba(255,255,255,0.65)" }}
                >
                  Em breve
                </span>
              )}
            </button>
          )}

        </div>
      </section>

      <style>{`
        @keyframes ubt-pulse-dot {
          0%,100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.5; transform: scale(0.85); }
        }
      `}</style>

      {showOnboarding && (
        <GuidedOnboarding
          role="prestador"
          onClose={() => {
            localStorage.setItem("ubt_onboarded_prestador", "true");
            localStorage.setItem("ubt_tour_completed_prestador", "true");
            localStorage.setItem("tour_completed", "true");
            if (user.uid) {
              localStorage.setItem(`ubt_tour_completed_${user.uid}`, "true");
            }
            setShowOnboarding(false);
          }}
        />
      )}
    </div>
  );
};

export default PrestadorHome;
