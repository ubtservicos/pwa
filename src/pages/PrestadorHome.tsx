import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Anchor,
  Bike,
  Car,
  ChevronRight,
  Dumbbell,
  Recycle,
  Scissors,
  ShoppingBag,
  Sparkles,
  Wallet,
  Wine,
  Pizza,
  Palette,
  PawPrint,
  Wrench,
  MapPin,
  CheckCircle,
  AlertTriangle,
} from "lucide-react";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useAccessContext } from "@/hooks/useAccessContext";
import { isCocoCollectorAccount } from "@/lib/accessControl";
import { cleanNonPlaceholderName } from "@/hooks/useCanonicalUserPrefill";
import { supabase } from "@/lib/supabase";
import { sortVerticalItems } from "@/config/verticalFlags";
import { useVerticalFlags } from "@/hooks/useVerticalFlags";
import { getStatusRules, STATUS_THEMES } from "@/lib/statusRules";
import GuidedOnboarding from "@/components/app/GuidedOnboarding";
import MototaxiIncomingRideListener from "@/components/prestador/MototaxiIncomingRideListener";
import CarroIncomingRideListener from "@/components/prestador/CarroIncomingRideListener";
import { EntregadorHomeIncomingSection } from "@/components/entregador/EntregadorHomeIncomingSection";
import { ActivationNextStepCard } from "@/components/ActivationNextStepCard";
import { AreaSwitcherDropdown } from "@/components/AreaSwitcherDropdown";
import { useActivationStatus } from "@/hooks/useActivationStatus";
import { UserPixKeyStepModal } from "@/components/funnel/UserPixKeyStepModal";
import { UserMpLinkStepModal } from "@/components/funnel/UserMpLinkStepModal";
import {
  ProviderKycWizardModal,
  type KycCategoryKey,
} from "@/components/kyc/ProviderKycWizardModal";
import {
  readKycWizardResume,
  clearKycWizardResume,
} from "@/components/financeiro/MercadoPagoConnectBox";

import { useTheme } from "@/hooks/useTheme";
import {
  isHmlFounderSwitcherEnabled,
  openHmlPersonaSwitcherModal,
} from "@/lib/hmlOnlyGate";

const PrestadorHome = () => {
  const navigate = useNavigate();
  const user = useCurrentUser();
  const { context: accessCtx } = useAccessContext();
  const theme = useTheme();
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [kycWizardCategory, setKycWizardCategory] = useState<KycCategoryKey | null>(null);
  const [kycWizardInitialStep, setKycWizardInitialStep] = useState<number>(1);
  const {
    status: activationStatus,
    hasPixKey,
    step3MpDone,
    refresh: refreshActivation,
  } = useActivationStatus();
  const [funnelPixModal, setFunnelPixModal] = useState<{
    category: KycCategoryKey;
    label: string;
  } | null>(null);
  const [funnelMpModal, setFunnelMpModal] = useState<{
    category: KycCategoryKey;
    label: string;
  } | null>(null);
  const [sessionEmail, setSessionEmail] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (typeof supabase?.auth?.getSession === "function") {
      void Promise.resolve(supabase.auth.getSession())
        .then((res) => {
          if (active) setSessionEmail(res?.data?.session?.user?.email ?? null);
        })
        .catch(() => undefined);
    }
    const sub =
      typeof supabase?.auth?.onAuthStateChange === "function"
        ? supabase.auth.onAuthStateChange((_evt, session) => {
            if (active) setSessionEmail(session?.user?.email ?? null);
          })
        : null;
    return () => {
      active = false;
      sub?.data?.subscription?.unsubscribe?.();
    };
  }, []);

  // Retomada automática do Wizard KYC após callback OAuth do Mercado Pago
  useEffect(() => {
    const resume = readKycWizardResume();
    if (resume && resume.returnPath === "/app/prestador/home") {
      setKycWizardCategory(resume.category as KycCategoryKey);
      setKycWizardInitialStep(resume.step || 2);
      clearKycWizardResume();
    }
  }, []);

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

  const resolvedDisplayName =
    cleanNonPlaceholderName(user.name) ||
    (user.email ? user.email.split("@")[0] : "");
  const displayFirstName = resolvedDisplayName ? resolvedDisplayName.split(" ")[0] : "";
  const initials = (resolvedDisplayName || "UB")
    .split(" ")
    .filter(Boolean)
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();


  // States for toggling services on the home page
  const [activeServices, setActiveServices] = useState<Record<string, boolean>>({
    mototaxi: false,
    carro: false,
    ambulante: false,
    diarista: false,
    coco: false,
    adega: false,
    pizza: false,
  });

  const [registeredServices, setRegisteredServices] = useState<{
    mototaxi: boolean;
    carro: boolean;
    ambulante: boolean;
    diarista: boolean;
    coco: boolean;
    adega: boolean;
    pizza: boolean;
    arteCultura: boolean;
    barco: boolean;
    loaded: boolean;
  }>({
    mototaxi: false,
    carro: false,
    ambulante: false,
    diarista: false,
    coco: false,
    adega: false,
    pizza: false,
    arteCultura: false,
    barco: false,
    loaded: false,
  });
  const [motoDbStatus, setMotoDbStatus] = useState<string | null>(null);
  const [carroDbStatus, setCarroDbStatus] = useState<string | null>(null);
  const [ambDbStatus, setAmbDbStatus] = useState<string | null>(null);
  const [diaDbStatus, setDiaDbStatus] = useState<string | null>(null);
  const [adegaKycStatus, setAdegaKycStatus] = useState<string | null>(null);
  const [pizzaKycStatus, setPizzaKycStatus] = useState<string | null>(null);
  const [arteCulturaKycStatus, setArteCulturaKycStatus] = useState<string | null>(null);
  const [barcoKycStatus, setBarcoKycStatus] = useState<string | null>(null);
  const [adegaProviderUid, setAdegaProviderUid] = useState<string | null>(null);
  const [pizzaProviderUid, setPizzaProviderUid] = useState<string | null>(null);
  const [adegaEstabRole, setAdegaEstabRole] = useState<string | null>(null);
  const [pizzaEstabRole, setPizzaEstabRole] = useState<string | null>(null);

  const { isVerticalActive } = useVerticalFlags();

  const mototaxiEnabled = isVerticalActive("mototaxi");
  const carrosEnabled = isVerticalActive("carros");
  const ambulantesEnabled = isVerticalActive("ambulantes");
  const diaristasEnabled = isVerticalActive("diaristas");
  const adegasEnabled = isVerticalActive("adegas");
  const pizzasEnabled = isVerticalActive("pizzas");
  const arteCulturaEnabled = isVerticalActive("arte_cultura");
  const barcosEnabled = isVerticalActive("barcos");
  const cocoEnabled = isVerticalActive("coco_cia");
  const belezaEnabled = isVerticalActive("beleza");
  const casaReparosEnabled = isVerticalActive("casa_reparos");
  const esportesEnabled = isVerticalActive("esportes_bem_estar");
  const petsEnabled = isVerticalActive("pets");

  const hasMototaxi = !!registeredServices.mototaxi;
  const isMototaxiPending = (motoDbStatus || user.kycStatus) === "pending";
  const hasCarro = !!registeredServices.carro;
  const isCarroPending = (carroDbStatus || user.carroKycStatus) === "pending";
  const hasAmbulante = !!registeredServices.ambulante;
  const isAmbulantePending = (ambDbStatus || user.ambulanteKycStatus) === "pending";
  const hasDiarista = !!registeredServices.diarista;
  const isDiaristaPending = (diaDbStatus || user.diaristaKycStatus) === "pending";
  const hasAdega = !!registeredServices.adega;
  const isAdegaPending = adegaKycStatus === "pending";
  const hasPizza = !!registeredServices.pizza;
  const isPizzaPending = pizzaKycStatus === "pending";
  const hasArteCultura = !!registeredServices.arteCultura;
  const isArteCulturaPending = arteCulturaKycStatus === "pending";
  const hasBarco = !!registeredServices.barco;
  const isBarcoPending = barcoKycStatus === "pending";
  const hasCoco = !!registeredServices.coco || isCocoCollectorAccount(accessCtx);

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
          { data: cocoColab },
          { data: adegaPerfil },
          { data: pizzaPerfil },
          { data: artePerfil },
          barcoBoatsRes,
          adegaEstabRes,
          pizzaEstabRes,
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
            .maybeSingle(),
          supabase.from("prestador_adega").select("user_id, kyc_status, online").eq("user_id", user.uid).maybeSingle(),
          supabase.from("prestador_pizza").select("user_id, kyc_status, online").eq("user_id", user.uid).maybeSingle(),
          supabase.from("arte_cultura_organizacoes").select("user_id, kyc_status").eq("user_id", user.uid).maybeSingle(),
          Promise.resolve()
            .then(() =>
              supabase
                .from("barco_embarcacoes")
                .select("id, kyc_status, is_online")
                .eq("prestador_id", user.uid),
            )
            .catch(() => ({ data: [] })),
          typeof (supabase as any).rpc === "function"
            ? Promise.resolve()
                .then(() =>
                  (supabase as any).rpc("get_my_operational_establishment_provider", {
                    p_categoria: "adegas",
                  }),
                )
                .catch(() => ({ data: null }))
            : Promise.resolve({ data: null }),
          typeof (supabase as any).rpc === "function"
            ? Promise.resolve()
                .then(() =>
                  (supabase as any).rpc("get_my_operational_establishment_provider", {
                    p_categoria: "pizzas",
                  }),
                )
                .catch(() => ({ data: null }))
            : Promise.resolve({ data: null }),
        ]);

        const adegaEstab = adegaEstabRes?.data?.found ? adegaEstabRes.data : null;
        const pizzaEstab = pizzaEstabRes?.data?.found ? pizzaEstabRes.data : null;
        const rawAdegaRole = adegaEstab?.member_role || adegaEstab?.role || null;
        const rawPizzaRole = pizzaEstab?.member_role || pizzaEstab?.role || null;
        setAdegaEstabRole(rawAdegaRole ? String(rawAdegaRole).toLowerCase() : null);
        setPizzaEstabRole(rawPizzaRole ? String(rawPizzaRole).toLowerCase() : null);

        let effectiveAdegaOnline = !!adegaPerfil?.online;
        let effectivePizzaOnline = !!pizzaPerfil?.online;

        if (!adegaPerfil && adegaEstab?.provider_user_id) {
          const { data: ownerAdega } = await supabase
            .from("prestador_adega")
            .select("online")
            .eq("user_id", adegaEstab.provider_user_id)
            .maybeSingle();
          effectiveAdegaOnline = !!ownerAdega?.online;
        }
        if (!pizzaPerfil && pizzaEstab?.provider_user_id) {
          const { data: ownerPizza } = await supabase
            .from("prestador_pizza")
            .select("online")
            .eq("user_id", pizzaEstab.provider_user_id)
            .maybeSingle();
          effectivePizzaOnline = !!ownerPizza?.online;
        }

        const resolvedAdegaUid = adegaPerfil?.user_id || adegaEstab?.provider_user_id || user.uid;
        const resolvedPizzaUid = pizzaPerfil?.user_id || pizzaEstab?.provider_user_id || user.uid;
        setAdegaProviderUid(resolvedAdegaUid);
        setPizzaProviderUid(resolvedPizzaUid);

        const hasMoto = Boolean(
          motoPerfil?.kyc_status === "approved" ||
            motoPerfil?.kyc_status === "pending" ||
            motoPerfil ||
            motoData ||
            user.role === "mototaxista" ||
            user.role === "mototaxi" ||
            user.kycStatus === "approved" ||
            user.kycStatus === "pending" ||
            localStorage.getItem(`moto_session_${user.uid}`) === "1",
        );
        const hasCar = Boolean(
          carroPerfil?.kyc_status === "approved" ||
            carroPerfil?.kyc_status === "pending" ||
            carroData ||
            user.carroKycStatus === "approved" ||
            user.carroKycStatus === "pending",
        );
        const hasAmb = Boolean(
          ambPerfil?.kyc_status === "approved" ||
            ambPerfil?.kyc_status === "pending" ||
            user.ambulanteKycStatus === "approved" ||
            user.ambulanteKycStatus === "pending",
        );
        const hasDia = Boolean(
          diaData?.kyc_status === "approved" ||
            diaData?.kyc_status === "pending" ||
            user.diaristaKycStatus === "approved" ||
            user.diaristaKycStatus === "pending",
        );

        const hasAdg = Boolean(
          adegaPerfil?.kyc_status === "approved" ||
            adegaPerfil?.kyc_status === "pending" ||
            adegaEstab,
        );
        const hasPiz = Boolean(
          pizzaPerfil?.kyc_status === "approved" ||
            pizzaPerfil?.kyc_status === "pending" ||
            pizzaEstab,
        );
        const hasArte = Boolean(
          artePerfil?.kyc_status === "approved" ||
            artePerfil?.kyc_status === "pending",
        );
        const barcoRows = Array.isArray((barcoBoatsRes as any)?.data)
          ? ((barcoBoatsRes as any).data as Array<{ kyc_status?: string; is_online?: boolean }>)
          : [];
        const hasBar = barcoRows.length > 0;
        const resolvedBarcoStatus = barcoRows.some((b) => b.kyc_status === "approved")
          ? "approved"
          : barcoRows.some((b) => b.kyc_status === "pending")
            ? "pending"
            : barcoRows[0]?.kyc_status ?? null;
        setMotoDbStatus(motoPerfil?.kyc_status ?? null);
        setCarroDbStatus(carroPerfil?.kyc_status ?? null);
        setAmbDbStatus(ambPerfil?.kyc_status ?? null);
        setDiaDbStatus(diaData?.kyc_status ?? null);
        setAdegaKycStatus(adegaPerfil?.kyc_status ?? null);
        setPizzaKycStatus(pizzaPerfil?.kyc_status ?? null);
        setArteCulturaKycStatus(artePerfil?.kyc_status ?? null);
        setBarcoKycStatus(resolvedBarcoStatus);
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
          adega: hasAdg,
          pizza: hasPiz,
          arteCultura: hasArte,
          barco: hasBar,
          loaded: true,
        });

        setActiveServices((prev) => ({
          ...prev,
          mototaxi: !!motoData?.is_online,
          carro: !!carroData?.is_online,
          ambulante: !!ambData?.is_online,
          diarista: !!diaData?.is_online,
          adega: effectiveAdegaOnline,
          pizza: effectivePizzaOnline,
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
      } else if (key === 'adega') {
        const { error } = await supabase
          .from('prestador_adega')
          .update({ online: nextStatus, updated_at: new Date().toISOString() })
          .eq('user_id', adegaProviderUid || user.uid);
        if (error) throw error;
      } else if (key === 'pizza') {
        const { error } = await supabase
          .from('prestador_pizza')
          .update({ online: nextStatus, updated_at: new Date().toISOString() })
          .eq('user_id', pizzaProviderUid || user.uid);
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
      className="min-h-dvh overflow-y-auto px-6 pt-12 pt-[calc(3rem+env(safe-area-inset-top))] pb-32 pb-[calc(8rem+env(safe-area-inset-bottom))] text-zinc-100"
      style={{ background: theme.bg }}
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
          <h1
            data-testid="prestador-home-greeting"
            className="font-display text-[22px] font-bold"
            style={{ color: theme.text }}
          >
            {displayFirstName ? `Olá, ${displayFirstName} 👋` : "Olá 👋"}
          </h1>
          <p className="mt-1 font-sans text-[14px]" style={{ color: theme.subtle }}>
            Pronto para ganhar dinheiro hoje?
          </p>
        </div>
        <div className="flex items-center gap-3">
          <AreaSwitcherDropdown desktopOnly />
          {(() => {
            const effectiveHeaderEmail = accessCtx?.email || user?.email || sessionEmail || null;
            const hmlSwitcherOn = isHmlFounderSwitcherEnabled(effectiveHeaderEmail);
            return (
              <button
                type="button"
                data-testid="prestador-home-header-avatar"
                aria-label={hmlSwitcherOn ? "Trocar Usuário de Teste (HML) ou abrir Perfil" : "Abrir perfil"}
                title={hmlSwitcherOn ? "Trocar Usuário de Teste (HML)" : "Configurações > Perfil"}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (hmlSwitcherOn) {
                    openHmlPersonaSwitcherModal();
                  } else {
                    navigate("/app/config/perfil");
                  }
                }}
                className={`w-11 h-11 rounded-full flex items-center justify-center cursor-pointer transition-all ${
                  hmlSwitcherOn
                    ? "ring-2 ring-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.4)] border-0"
                    : ""
                }`}
                style={{
                  background: "rgba(13,184,126,0.15)",
                  ...(hmlSwitcherOn ? {} : { border: "2px solid #0DB87E" }),
                }}
              >
                <span className="font-display text-[14px] font-bold" style={{ color: "#0DB87E" }}>
                  {initials}
                </span>
              </button>
            );
          })()}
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
            data-testid="mode-tab-comprar"
            className="font-sans text-[13px] flex-1"
            style={{ color: theme.muted, padding: "8px 0" }}
          >
            Comprar
          </button>
          <button
            type="button"
            data-testid="mode-tab-vender"
            className="rounded-full font-display text-[13px] font-semibold text-white shadow-sm flex-1"
            style={{ background: "#0DB87E", padding: "8px 0" }}
          >
            Vender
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
        <div className="flex flex-col gap-3" data-testid="prestador-active-services-list">
          {sortVerticalItems(
            [
              hasAdega && {
                key: "adega",
                label: "Adegas",
                subtitle: isAdegaPending
                  ? "Cadastro em análise KYC"
                  : accessCtx?.global_role === "super_admin" ||
                      accessCtx?.global_role === "admin" ||
                      accessCtx?.is_cnpj ||
                      ["gestao", "gerencia", "colaborador"].includes(adegaEstabRole || "")
                    ? "Bebidas, entrega e retirada"
                    : "Entregador de Adegas parceiras",
                Icon: Wine,
                to: "/app/prestador/adegas/online",
                cardapioTo:
                  isAdegaPending ||
                  !adegasEnabled ||
                  !(
                    accessCtx?.global_role === "super_admin" ||
                    accessCtx?.global_role === "admin" ||
                    accessCtx?.is_cnpj ||
                    ["gestao", "gerencia", "colaborador"].includes(adegaEstabRole || "")
                  )
                    ? undefined
                    : "/app/prestador/adegas/cardapio",
                entregadorOnlineOnly:
                  !isAdegaPending &&
                  adegasEnabled &&
                  !(
                    accessCtx?.global_role === "super_admin" ||
                    accessCtx?.global_role === "admin" ||
                    accessCtx?.is_cnpj ||
                    ["gestao", "gerencia", "colaborador"].includes(adegaEstabRole || "")
                  ),
                available: true,
                pending: isAdegaPending,
                paused: !adegasEnabled,
                hideToggle: isAdegaPending || !adegasEnabled,
              },
              hasAmbulante && {
                key: "ambulante",
                label: "Ambulantes",
                subtitle: isAmbulantePending ? "Cadastro em análise KYC" : "Vendas de produtos",
                Icon: ShoppingBag,
                to: "/app/prestador/ambulantes/online",
                available: true,
                pending: isAmbulantePending,
                paused: !ambulantesEnabled,
                hideToggle: isAmbulantePending || !ambulantesEnabled,
              },
              hasArteCultura && {
                key: "arte_cultura",
                label: "Arte & Cultura",
                subtitle: isArteCulturaPending ? "Cadastro em análise" : "Gerenciar meus eventos culturais",
                Icon: Palette,
                to: "/app/prestador/arte-cultura/eventos",
                available: true,
                pending: isArteCulturaPending,
                paused: !arteCulturaEnabled,
                hideToggle: true,
              },
              hasBarco && barcosEnabled && {
                key: "barco",
                label: "Barcos",
                subtitle: isBarcoPending ? "KYC Náutico em análise" : "Operação, Roteiros, Táxi Boat & Encomendas",
                Icon: Anchor,
                to: "/app/vender/barcos",
                available: true,
                pending: isBarcoPending,
                paused: !barcosEnabled,
                hideToggle: true,
              },
              hasCarro && {
                key: "carro",
                label: "Carros",
                subtitle: isCarroPending ? "Cadastro em análise KYC" : "Corridas e Entregas de Carro",
                Icon: Car,
                to: "/app/prestador/carros/online",
                available: true,
                pending: isCarroPending,
                paused: !carrosEnabled,
                hideToggle: isCarroPending || !carrosEnabled,
              },
              hasCoco && {
                key: "coco",
                label: "Côco & Cia",
                subtitle: "Coleta e Reciclagem",
                Icon: Recycle,
                to: "/app/prestador/coco/online",
                available: true,
                paused: !cocoEnabled,
                hideToggle: !cocoEnabled,
              },
              hasDiarista && {
                key: "diarista",
                label: "Diaristas",
                subtitle: isDiaristaPending ? "Cadastro em análise KYC" : "Limpeza e Faxina",
                Icon: Sparkles,
                to: "/app/prestador/diaristas/agenda",
                available: true,
                pending: isDiaristaPending,
                paused: !diaristasEnabled,
                hideToggle: isDiaristaPending || !diaristasEnabled,
              },
              hasMototaxi && {
                key: "mototaxi",
                label: "Mototaxi",
                subtitle: isMototaxiPending ? "Cadastro em análise KYC" : "Corridas e Entregas",
                Icon: Bike,
                to: "/app/prestador/mototaxi/online",
                available: true,
                pending: isMototaxiPending,
                paused: !mototaxiEnabled,
                hideToggle: isMototaxiPending || !mototaxiEnabled,
              },
              hasPizza && {
                key: "pizza",
                label: "Pizzas",
                subtitle: isPizzaPending
                  ? "Cadastro em análise KYC"
                  : accessCtx?.global_role === "super_admin" ||
                      accessCtx?.global_role === "admin" ||
                      accessCtx?.is_cnpj ||
                      ["gestao", "gerencia", "colaborador"].includes(pizzaEstabRole || "")
                    ? "Pizzaria, entrega e retirada"
                    : "Entregador de Pizzarias parceiras",
                Icon: Pizza,
                to: "/app/prestador/pizzas/online",
                cardapioTo:
                  isPizzaPending ||
                  !pizzasEnabled ||
                  !(
                    accessCtx?.global_role === "super_admin" ||
                    accessCtx?.global_role === "admin" ||
                    accessCtx?.is_cnpj ||
                    ["gestao", "gerencia", "colaborador"].includes(pizzaEstabRole || "")
                  )
                    ? undefined
                    : "/app/prestador/pizzas/cardapio",
                entregadorOnlineOnly:
                  !isPizzaPending &&
                  pizzasEnabled &&
                  !(
                    accessCtx?.global_role === "super_admin" ||
                    accessCtx?.global_role === "admin" ||
                    accessCtx?.is_cnpj ||
                    ["gestao", "gerencia", "colaborador"].includes(pizzaEstabRole || "")
                  ),
                available: true,
                pending: isPizzaPending,
                paused: !pizzasEnabled,
                hideToggle: isPizzaPending || !pizzasEnabled,
              },
            ].filter(Boolean) as Array<{
              key: string;
              label: string;
              subtitle: string;
              Icon: typeof Bike;
              to: string;
              cardapioTo?: string;
              entregadorOnlineOnly?: boolean;
              available: boolean;
              pending?: boolean;
              paused?: boolean;
              hideToggle?: boolean;
            }>,
          ).map(({ key, label, subtitle, Icon, to, cardapioTo, entregadorOnlineOnly, pending, paused, hideToggle }) => (
            <div
              key={key}
              data-testid={`prestador-active-card-${key}`}
              className="flex flex-col w-full rounded-[20px] p-4 text-left gap-3"
              style={{
                background: theme.surface,
                border: `1px solid ${paused ? "rgba(245,158,11,0.35)" : theme.border}`,
                opacity: paused ? 0.78 : 1,
              }}
            >
              <div className="flex items-center w-full">
                <div className="w-12 h-12 rounded-2xl flex items-center justify-center flex-shrink-0" style={{ background: paused ? "rgba(245,158,11,0.12)" : "rgba(13,184,126,0.15)" }}>
                  <Icon size={24} color={paused ? "#F59E0B" : "#0DB87E"} />
                </div>
                <div className="ml-4 flex-1 cursor-pointer" onClick={() => !paused && handleServiceNavigate(to)}>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-display text-[16px] font-bold" style={{ color: theme.text }}>{label}</h3>
                    {paused && (
                      <span
                        data-testid={`prestador-active-paused-badge-${key}`}
                        className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-[10px] font-bold text-amber-300"
                      >
                        Categoria pausada pelo Admin
                      </span>
                    )}
                    {!paused && pending && (
                      <span
                        data-testid={`prestador-active-pending-badge-${key}`}
                        className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-[10px] font-bold text-amber-300"
                      >
                        Em análise
                      </span>
                    )}
                  </div>
                  <p className="font-sans text-[13px]" style={{ color: theme.subtle, marginTop: 2 }}>
                    {paused ? "Seus dados e histórico estão preservados." : subtitle}
                  </p>
                </div>
                {paused ? null : hideToggle ? (
                  <button
                    type="button"
                    onClick={() => handleServiceNavigate(to)}
                    aria-label={`Abrir ${label}`}
                    className="p-2 rounded-xl bg-transparent border-0 cursor-pointer"
                  >
                    <ChevronRight size={20} color="#0DB87E" />
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid={`prestador-active-toggle-${key}`}
                    onClick={(e) => toggleService(e, key)}
                    className="w-[52px] h-[28px] rounded-full relative transition-colors"
                    style={{ background: activeServices[key] ? "#0DB87E" : theme.border }}
                  >
                    <span
                      className="block w-6 h-6 bg-white rounded-full absolute top-[2px] transition-transform"
                      style={{ transform: activeServices[key] ? "translateX(24px)" : "translateX(2px)", boxShadow: "0 2px 4px rgba(0,0,0,0.2)" }}
                    />
                  </button>
                )}
              </div>

              {cardapioTo ? (
                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-zinc-800/70">
                  <button
                    type="button"
                    data-testid={`prestador-card-${key}-cardapio`}
                    onClick={() => handleServiceNavigate(cardapioTo)}
                    className="h-9 px-3 rounded-xl bg-[#09090B] hover:bg-zinc-900 border border-zinc-700 hover:border-[#00E676]/50 text-xs font-bold text-zinc-100 cursor-pointer transition-colors"
                  >
                    Editar Cardápio
                  </button>
                  <button
                    type="button"
                    data-testid={`prestador-card-${key}-online`}
                    onClick={() => handleServiceNavigate(to)}
                    className="h-9 px-3 rounded-xl bg-[#00E676] hover:bg-[#00d46c] text-[#09090B] text-xs font-extrabold cursor-pointer border-0 transition-colors"
                  >
                    Painel &amp; Pedidos
                  </button>
                </div>
              ) : entregadorOnlineOnly ? (
                <div className="pt-2 border-t border-zinc-800/70">
                  <button
                    type="button"
                    data-testid={`prestador-card-${key}-online`}
                    onClick={() => handleServiceNavigate(to)}
                    className="w-full h-9 px-3 rounded-xl bg-[#00E676] hover:bg-[#00d46c] text-[#09090B] text-xs font-extrabold cursor-pointer border-0 transition-colors"
                  >
                    Painel de Entregas (Online)
                  </button>
                </div>
              ) : null}
            </div>
          ))}

          {registeredServices.loaded && !registeredServices.mototaxi && !hasCarro && !hasAmbulante && !hasDiarista && !hasAdega && !hasPizza && !hasArteCultura && !hasBarco && !registeredServices.coco && (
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
            {/* Recebimento direto na Home para Entregadores de Pizzas e Adegas */}
            {user.uid && (activeServices.pizza || activeServices.adega) && (
              <EntregadorHomeIncomingSection
                userId={user.uid}
                pizzaActive={Boolean(activeServices.pizza)}
                adegaActive={Boolean(activeServices.adega)}
              />
            )}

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
            
            {/* Adega Placeholder */}
            {activeServices.adega && (
              <div className="rounded-2xl p-4 shadow-sm text-center" style={{ background: theme.surface, border: `1px solid ${theme.border}` }}>
                <Wine size={28} className="mx-auto mb-2 opacity-50" style={{ color: theme.muted }} />
                <p className="font-sans text-[13px]" style={{ color: theme.subtle }}>Adega aberta! Aguardando novos pedidos...</p>
              </div>
            )}

            {/* Pizza Placeholder */}
            {activeServices.pizza && (
              <div className="rounded-2xl p-4 shadow-sm text-center" style={{ background: theme.surface, border: `1px solid ${theme.border}` }}>
                <Pizza size={28} className="mx-auto mb-2 opacity-50" style={{ color: theme.muted }} />
                <p className="font-sans text-[13px]" style={{ color: theme.subtle }}>Pizzaria aberta! Aguardando novos pedidos...</p>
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
        <div className="flex flex-col gap-3" data-testid="prestador-opportunities-list">
          {sortVerticalItems(
            [
              !hasAmbulante && {
                key: "ambulantes",
                label: "Ambulantes",
                Icon: ShoppingBag,
                available: ambulantesEnabled,
                isPending: isAmbulantePending,
                subtitle: "Configurar vendas",
                to: isAmbulantePending
                  ? "/app/prestador/ambulantes/kyc-pending"
                  : "/app/prestador/ambulantes/onboarding",
              },
              !hasCarro && {
                key: "carros",
                label: "Carros",
                Icon: Car,
                available: carrosEnabled,
                isPending: isCarroPending,
                subtitle: "Configurar serviço",
                to: isCarroPending
                  ? "/app/prestador/carros/kyc-pending"
                  : "/app/prestador/carros/onboarding",
              },
              !hasDiarista && {
                key: "diaristas",
                label: "Diaristas",
                Icon: Sparkles,
                available: diaristasEnabled,
                isPending: isDiaristaPending,
                subtitle: "Configurar agenda e KYC",
                to: isDiaristaPending
                  ? "/app/prestador/diaristas/kyc-pending"
                  : "/app/prestador/diaristas/onboarding",
              },
              !hasMototaxi && {
                key: "mototaxi",
                label: "Mototaxi",
                Icon: Bike,
                available: mototaxiEnabled,
                isPending: isMototaxiPending,
                subtitle: "Configurar serviço",
                to: isMototaxiPending
                  ? "/app/prestador/mototaxi/kyc-pending"
                  : "/app/prestador/mototaxi/onboarding",
              },
              !hasAdega && {
                key: "adegas",
                label: "Adegas",
                Icon: Wine,
                available: adegasEnabled,
                isPending: isAdegaPending,
                subtitle: "Configurar adega e cardápio",
                to: "/app/prestador/adegas/online",
              },
              !hasPizza && {
                key: "pizzas",
                label: "Pizzas",
                Icon: Pizza,
                available: pizzasEnabled,
                isPending: isPizzaPending,
                subtitle: "Configurar pizzaria e cardápio",
                to: "/app/prestador/pizzas/online",
              },
              !hasArteCultura && {
                key: "arte_cultura",
                label: "Arte & Cultura",
                Icon: Palette,
                available: arteCulturaEnabled,
                isPending: isArteCulturaPending,
                subtitle: "Divulgar eventos culturais (gratuito)",
                to: "/app/prestador/arte-cultura/eventos",
              },
              (!hasBarco || !barcosEnabled) && {
                key: "barcos",
                label: "Barcos",
                Icon: Anchor,
                available: barcosEnabled,
                isPending: barcosEnabled ? isBarcoPending : false,
                subtitle: "Passeios, Táxi Boat e Encomendas Marítimas",
                to: barcosEnabled ? "/app/vender/barcos" : null,
              },
              {
                key: "beleza",
                label: "Beleza",
                Icon: Scissors,
                available: belezaEnabled,
                isPending: false,
                subtitle: "Configurar serviço",
                to: null,
              },
              {
                key: "casa_reparos",
                label: "Casa & Reparos",
                Icon: Wrench,
                available: casaReparosEnabled,
                isPending: false,
                subtitle: "Configurar serviço",
                to: null,
              },
              {
                key: "esportes_bem_estar",
                label: "Esportes & Bem-estar",
                Icon: Dumbbell,
                available: esportesEnabled,
                isPending: false,
                subtitle: "Configurar serviço",
                to: null,
              },
              {
                key: "pets",
                label: "Pets",
                Icon: PawPrint,
                available: petsEnabled,
                isPending: false,
                subtitle: "Configurar serviço",
                to: null,
              },
            ].filter(Boolean) as Array<{
              key: string;
              label: string;
              Icon: typeof Bike;
              available: boolean;
              isPending: boolean;
              subtitle: string;
              to: string | null;
            }>,
          ).map(({ key, label, Icon, available, isPending, subtitle, to }) => (
            <button
              key={key}
              type="button"
              data-testid={`prestador-opportunity-${key}`}
              data-coming-soon={available ? "false" : "true"}
              disabled={!available}
              aria-disabled={!available}
              onClick={() => {
                if (!available) return;
                if (activeRule && activeRule.blockRequests) {
                  handleServiceNavigate(to || "/app/prestador/home");
                  return;
                }
                if (key === "barcos" && to) {
                  handleServiceNavigate(to);
                  return;
                }
                if (isPending && to) {
                  handleServiceNavigate(to);
                  return;
                }
                // Funil de 3 Steps (v1.40.0): Step 2 (Chave-Pix) -> Step 3 (Vínculo MP) antes do cadastro de categoria
                if (activationStatus?.user_id && !hasPixKey) {
                  setFunnelPixModal({ category: key as KycCategoryKey, label });
                  return;
                }
                if (activationStatus?.user_id && !step3MpDone) {
                  setFunnelMpModal({ category: key as KycCategoryKey, label });
                  return;
                }
                setKycWizardInitialStep(1);
                setKycWizardCategory(key as KycCategoryKey);
              }}
              className="flex items-center w-full bg-transparent border-2 border-dashed rounded-[20px] p-4 text-left transition-colors"
              style={{
                borderColor: available && isPending ? "rgba(245,166,35,0.4)" : theme.border,
                opacity: available ? 1 : 0.45,
                cursor: available ? "pointer" : "not-allowed",
              }}
            >
              <div
                className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0"
                style={{
                  background: available && isPending ? "rgba(245,166,35,0.12)" : theme.bg,
                }}
              >
                <Icon
                  size={20}
                  color={available && isPending ? "#F5A623" : theme.muted}
                />
              </div>
              <div className="ml-3 flex-1">
                <h3 className="font-display text-[15px] font-bold" style={{ color: theme.text }}>
                  {label}
                </h3>
                {!available ? (
                  <p className="font-sans text-[12px]" style={{ color: theme.muted }}>
                    Disponível em breve
                  </p>
                ) : isPending ? (
                  <p
                    className="font-sans text-[12px] font-medium flex items-center gap-1.5"
                    style={{ color: "#F5A623" }}
                  >
                    <span>Em análise</span>
                    <span style={{ fontSize: 10 }}>⏳</span>
                  </p>
                ) : (
                  <p className="font-sans text-[12px]" style={{ color: theme.muted }}>
                    {subtitle}
                  </p>
                )}
              </div>
              {available ? (
                <ChevronRight
                  size={18}
                  color={isPending ? "#F5A623" : theme.border}
                />
              ) : (
                <span
                  data-testid={`prestador-opportunity-badge-${key}`}
                  className="px-2 py-0.5 rounded-full font-sans text-[10px] font-semibold"
                  style={{ background: "rgba(255,255,255,0.10)", color: "rgba(255,255,255,0.65)" }}
                >
                  Em breve
                </span>
              )}
            </button>
          ))}
        </div>
      </section>

      <style>{`
        @keyframes ubt-pulse-dot {
          0%,100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.5; transform: scale(0.85); }
        }
      `}</style>

      {kycWizardCategory && (
        <ProviderKycWizardModal
          isOpen
          category={kycWizardCategory}
          initialStep={kycWizardInitialStep}
          returnPath="/app/prestador/home"
          onClose={() => setKycWizardCategory(null)}
          onComplete={(completedCat) => {
            setKycWizardCategory(null);
            const destMap: Record<KycCategoryKey, string> = {
              mototaxi: "/app/prestador/mototaxi/kyc-pending",
              carros: "/app/prestador/carros/kyc-pending",
              ambulantes: "/app/prestador/ambulantes/kyc-pending",
              diaristas: "/app/prestador/diaristas/kyc-pending",
              beleza: "/app/prestador/home",
              esportes_bem_estar: "/app/prestador/home",
              casa_reparos: "/app/prestador/home",
              adegas: "/app/prestador/home",
              pizzas: "/app/prestador/home",
              arte_cultura: "/app/prestador/arte-cultura/eventos",
            };
            navigate(destMap[completedCat] || "/app/prestador/home");
          }}
        />
      )}

      <UserPixKeyStepModal
        isOpen={Boolean(funnelPixModal)}
        onClose={() => setFunnelPixModal(null)}
        triggerReason="provider_onboarding"
        verticalName={funnelPixModal?.label}
        initialPixKey={activationStatus?.chave_pix}
        initialPixKeyType={activationStatus?.tipo_chave_pix}
        onSaved={() => {
          const target = funnelPixModal;
          setFunnelPixModal(null);
          void refreshActivation();
          if (target) {
            if (!step3MpDone) {
              setFunnelMpModal(target);
            } else {
              setKycWizardInitialStep(1);
              setKycWizardCategory(target.category);
            }
          }
        }}
      />

      <UserMpLinkStepModal
        isOpen={Boolean(funnelMpModal)}
        onClose={() => setFunnelMpModal(null)}
        verticalName={funnelMpModal?.label}
        returnTo="/app/prestador/home"
      />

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
