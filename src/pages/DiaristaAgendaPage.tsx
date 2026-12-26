import { useEffect, useMemo, useState } from "react";
import { useProviderNewOrderAlert } from "@/lib/providerOrderAlert";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Settings,
  Calendar,
  ShieldAlert,
  Wallet,
  Lock,
  CheckCircle2,
  Receipt,
  FileText,
  Share2,
} from "lucide-react";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useActivePlatformSplit } from "@/hooks/useActivePlatformSplit";
import { grossToNetPrice, formatSplitPercentPtBr } from "@/lib/splitPriceCalculator";
import { supabase } from "@/lib/supabase";
import { HmlHeaderAvatarButton } from "@/components/hml/HmlHeaderAvatarButton";
import { toast } from "sonner";
import { getTodaySaoPauloIso } from "@/components/diaristas/DiaristaTrustBadges";
import { formatBrlDiarista, getFaixaTitulo, getTipoLimpezaLabel } from "@/lib/diaristasSizing";

const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const DIAS_LBL = ["D", "S", "T", "Q", "Q", "S", "S"];

const STATUS_META: Record<string, { color: string; label: string }> = {
  pending_confirm: { color: "#F5A623", label: "Aguardando" },
  confirmed: { color: "#2B6EE8", label: "Confirmado" },
  in_progress: { color: "#0DB87E", label: "Em andamento" },
  completed: { color: "#F5A623", label: "Aguard. Pgto" },
  paid: { color: "#00FF66", label: "Pago" },
  cancelled_diarista: { color: "#E84040", label: "Cancelado" },
  cancelled_tomador: { color: "#E84040", label: "Cancelado" },
};

interface MaterialCatalogItem {
  id: string;
  nome: string;
  emoji: string;
  preco: number;
}

const DiaristaAgendaPage = () => {
  const navigate = useNavigate();
  const user = useCurrentUser();
  const activeSplit = useActivePlatformSplit();
  const hojeStr = useMemo(() => getTodaySaoPauloIso(), []);
  const [activeView, setActiveView] = useState<"agenda" | "extrato">("agenda");
  const [extratoPeriod, setExtratoPeriod] = useState<"hoje" | "7d" | "30d" | "tudo">("30d");
  const [nfseByAgendamento, setNfseByAgendamento] = useState<
    Record<string, { status: string; numeroNfse?: string | null; chaveAcesso?: string | null }>
  >({});
  const [initYear, initMonth] = useMemo(() => {
    const [y, m] = hojeStr.split("-").map(Number);
    return [y || new Date().getFullYear(), (m || 1) - 1];
  }, [hojeStr]);

  const [calMes, setCalMes] = useState(initMonth);
  const [calAno, setCalAno] = useState(initYear);
  const [selectedDate, setSelectedDate] = useState<string>(hojeStr);
  const [online, setOnline] = useState(false);
  const [kycStatus, setKycStatus] = useState<string>("none");
  const [agendamentos, setAgendamentos] = useState<any[]>([]);
  const [materialCatalog, setMaterialCatalog] = useState<Record<string, MaterialCatalogItem>>({});
  const [loading, setLoading] = useState(true);

  const pendingBookingIds = useMemo(
    () =>
      agendamentos
        .filter((a) => a.status === "pending_confirm")
        .map((a) => `diarista:${a.id}`),
    [agendamentos],
  );
  useProviderNewOrderAlert(pendingBookingIds, !loading, "Novo agendamento de Diarista");
  const [showCalendar, setShowCalendar] = useState(false);
  const [activeMaterials, setActiveMaterials] = useState<{ tomador: string; materiais: string[] } | null>(null);

  const diasNoMes = new Date(calAno, calMes + 1, 0).getDate();
  const primeiroDia = new Date(calAno, calMes, 1).getDay();

  const fetchAgendamentos = async () => {
    if (!user.uid) {
      setAgendamentos([]);
      setLoading(false);
      return;
    }

    try {
      // Seleção explícita SEM checkin_pin (sigilo estrito do PIN do cliente)
      const { data: agData, error: agError } = await supabase
        .from("diarista_agendamentos")
        .select(
          "id, status, payment_status, repasse_liberado, repasse_liberado_em, paid_at, created_at, diarista_id, tomador_id, data, hora, local, faixa_imovel, area_estimada_label, qtd_quartos, qtd_banheiros, tipo_limpeza, fornece_produtos, materiais_solicitados, valor_base, valor_materiais, valor_total, notes",
        )
        .eq("diarista_id", user.uid)
        .order("data", { ascending: true });

      if (agError) throw agError;

      if (agData && agData.length > 0) {
        const tomadorIds = Array.from(new Set(agData.map((a: any) => a.tomador_id).filter(Boolean)));
        const agIds = agData.map((a: any) => a.id).filter(Boolean);
        const userMap = new Map<string, string>();
        if (tomadorIds.length > 0) {
          const { data: userData } = await supabase
            .from("usuarios")
            .select("id, nome")
            .in("id", tomadorIds);
          if (userData) {
            userData.forEach((u: any) => userMap.set(u.id, u.nome));
          }
        }

        // Busca não bloqueante de NFS-e emitidas para os agendamentos
        if (agIds.length > 0) {
          try {
            const { data: nfseRows } = await supabase
              .from("nfse_emissoes")
              .select("pedido_id, status, numero_nfse, chave_acesso")
              .in("pedido_id", agIds);
            if (Array.isArray(nfseRows)) {
              const map: Record<string, { status: string; numeroNfse?: string | null; chaveAcesso?: string | null }> = {};
              nfseRows.forEach((r: any) => {
                if (r?.pedido_id) {
                  map[r.pedido_id] = {
                    status: r.status || "authorized",
                    numeroNfse: r.numero_nfse || null,
                    chaveAcesso: r.chave_acesso || null,
                  };
                }
              });
              setNfseByAgendamento(map);
            }
          } catch {
            // Optional best-effort NFS-e lookup
          }
        }

        const mapped = agData.map((a: any) => {
          const loc = typeof a.local === "string" ? (() => { try { return JSON.parse(a.local); } catch { return { endereco: a.local }; } })() : a.local;
          const localObj = loc || {};
          return {
            id: a.id,
            status: a.status,
            paymentStatus: a.payment_status || null,
            repasseLiberado: Boolean(a.repasse_liberado),
            repasseLiberadoEm: a.repasse_liberado_em || null,
            paidAt: a.paid_at || null,
            createdAt: a.created_at || null,
            diaristId: a.diarista_id,
            data: a.data,
            hora: String(a.hora || "").slice(0, 5),
            m2: localObj.m2 || 0,
            faixaImovel: a.faixa_imovel || localObj.faixa_imovel || null,
            areaEstimadaLabel: a.area_estimada_label || localObj.area_estimada_label || null,
            qtdQuartos: a.qtd_quartos ?? localObj.qtd_quartos ?? null,
            qtdBanheiros: a.qtd_banheiros ?? localObj.qtd_banheiros ?? 1,
            tipoLimpeza: a.tipo_limpeza || "padrao",
            forneceProdutos: a.fornece_produtos !== false,
            endereco: localObj.endereco || "",
            materiaisSolicitados: Array.isArray(a.materiais_solicitados) ? a.materiais_solicitados : [],
            valorBase: Number(a.valor_base || 0),
            valorMateriais: Number(a.valor_materiais || 0),
            valorTotal: Number(a.valor_total || 0),
            notes: a.notes || "",
            tomador: userMap.get(a.tomador_id) || "Cliente",
          };
        });

        setAgendamentos(mapped);
      } else {
        setAgendamentos([]);
      }
    } catch (e) {
      console.error("[DiaristaAgendaPage] Erro ao carregar agendamentos:", e);
      setAgendamentos([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!user.uid) return;
    let active = true;

    const loadProfileAndMaterials = async () => {
      try {
        const [profileRes, padraoRes, mediaRes, declaradosRes] = await Promise.all([
          Promise.resolve(supabase.rpc("get_my_diarista_profile")).catch(() => ({ data: null, error: null })),
          supabase.from("diarista_materiais_padrao").select("id, nome, emoji, preco_medio"),
          supabase.from("vw_diarista_materiais_media_7d").select("material_id, preco_medio"),
          supabase
            .from("diarista_materiais_precos_declarados")
            .select("material_id, preco, created_at")
            .eq("prestador_id", user.uid)
            .order("created_at", { ascending: false }),
        ]);

        if (!active) return;

        const profileRaw = (profileRes as any)?.data;
        const profile = profileRaw && typeof profileRaw === "object" ? profileRaw.record ?? profileRaw : null;

        if (profile) {
          setKycStatus(profile.kyc_status || "none");
          setOnline(Boolean(profile.is_online) && profile.kyc_status === "approved");
        } else {
          setKycStatus(user.diaristaKycStatus || "none");
          setOnline(false);
        }

        const mediaMap = new Map<string, number>();
        if (Array.isArray(mediaRes.data)) {
          mediaRes.data.forEach((m: any) => mediaMap.set(m.material_id, Number(m.preco_medio || 0)));
        }

        const declaredMap = new Map<string, number>();
        if (Array.isArray(declaradosRes.data)) {
          declaradosRes.data.forEach((d: any) => {
            if (!declaredMap.has(d.material_id)) {
              declaredMap.set(d.material_id, Number(d.preco || 0));
            }
          });
        }

        const profileDetailsMap = new Map<string, number>();
        if (Array.isArray(profile?.materiais_detalhes)) {
          profile.materiais_detalhes.forEach((m: any) => {
            if (m?.id && m?.precoEditado != null) {
              profileDetailsMap.set(m.id, Number(m.precoEditado));
            }
          });
        }

        const catalog: Record<string, MaterialCatalogItem> = {};
        if (Array.isArray(padraoRes.data)) {
          padraoRes.data.forEach((m: any) => {
            const preco =
              profileDetailsMap.get(m.id) ??
              declaredMap.get(m.id) ??
              mediaMap.get(m.id) ??
              Number(m.preco_medio || 0);
            catalog[m.id] = {
              id: m.id,
              nome: m.nome,
              emoji: m.emoji || "🧴",
              preco,
            };
          });
        }
        setMaterialCatalog(catalog);
      } catch (err) {
        console.error("[DiaristaAgendaPage] Erro ao carregar perfil/materiais:", err);
      }
    };

    loadProfileAndMaterials();
    fetchAgendamentos();

    const channel = supabase
      .channel(`diarista-agenda-${user.uid}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "diarista_agendamentos",
          filter: `diarista_id=eq.${user.uid}`,
        },
        () => {
          fetchAgendamentos();
        },
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [user.uid, user.diaristaKycStatus]);

  const toggleOnline = async () => {
    if (!user.uid) return;
    const nextOnline = !online;

    if (nextOnline && kycStatus !== "approved") {
      toast.error("Seu cadastro KYC de Diarista precisa estar aprovado para ficar online.");
      navigate(
        kycStatus === "pending"
          ? "/app/prestador/diaristas/kyc-pending"
          : "/app/prestador/diaristas/onboarding",
      );
      return;
    }

    let coordsPayload: { lat: number; lng: number } | undefined;
    if (nextOnline && typeof navigator !== "undefined" && navigator.geolocation) {
      coordsPayload = await new Promise<{ lat: number; lng: number } | undefined>((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
          () => resolve(undefined),
          { enableHighAccuracy: false, timeout: 4000, maximumAge: 60_000 },
        );
      });
    }

    setOnline(nextOnline);
    try {
      const updatePayload: Record<string, any> = { is_online: nextOnline };
      if (coordsPayload) {
        updatePayload.location = coordsPayload;
      }
      const { error } = await supabase
        .from("diarista_perfis")
        .update(updatePayload)
        .eq("user_id", user.uid);
      if (error) throw error;
      toast.success(nextOnline ? "Você está online e visível nas buscas!" : "Você ficou offline.");
    } catch (e: any) {
      setOnline(!nextOnline);
      toast.error(e?.message || "Não foi possível alterar seu status online.");
    }
  };

  const agendamentosDoDia = useMemo(
    () => agendamentos.filter((a) => a.data === selectedDate),
    [agendamentos, selectedDate],
  );
  const pendentes = useMemo(
    () => agendamentos.filter((a) => a.status === "pending_confirm").length,
    [agendamentos],
  );

  const proximasConfirmadas = useMemo(() => {
    return agendamentos
      .filter((a) => (a.status === "confirmed" || a.status === "in_progress" || a.status === "completed") && a.data >= hojeStr)
      .sort((a, b) => {
        if (a.data !== b.data) return a.data.localeCompare(b.data);
        return a.hora.localeCompare(b.hora);
      });
  }, [agendamentos, hojeStr]);

  const isoDate = (dia: number) => `${calAno}-${String(calMes + 1).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;

  const extratoItems = useMemo(() => {
    const todayMs = new Date(`${hojeStr}T23:59:59`).getTime();
    return agendamentos
      .filter((a) => !String(a.status || "").startsWith("cancelled"))
      .filter((a) => {
        if (extratoPeriod === "tudo") return true;
        if (extratoPeriod === "hoje") return a.data === hojeStr;
        const itemMs = new Date(`${a.data}T12:00:00`).getTime();
        if (!Number.isFinite(itemMs)) return true;
        const diffDays = Math.floor((todayMs - itemMs) / 86_400_000);
        if (extratoPeriod === "7d") return diffDays <= 7 && diffDays >= -30;
        if (extratoPeriod === "30d") return diffDays <= 30 && diffDays >= -60;
        return true;
      })
      .sort((a, b) => b.data.localeCompare(a.data) || b.hora.localeCompare(a.hora));
  }, [agendamentos, extratoPeriod, hojeStr]);

  const extratoTotals = useMemo(() => {
    let bruto = 0;
    let liquidoLiberado = 0;
    let liquidoRetido = 0;
    for (const item of extratoItems) {
      const val = Number(item.valorTotal || 0);
      const net = grossToNetPrice(val, activeSplit.ubtTotalFeePercent);
      const isReleased = Boolean(item.repasseLiberado || item.status === "paid");
      const isHeld = item.paymentStatus === "paid_held" && !isReleased;
      if (isReleased || isHeld) {
        bruto += val;
      }
      if (isReleased) {
        liquidoLiberado += net;
      } else if (isHeld) {
        liquidoRetido += net;
      }
    }
    return { bruto, liquidoLiberado, liquidoRetido };
  }, [extratoItems, activeSplit.ubtTotalFeePercent]);

  return (
    <div style={{ background: "var(--prestador-bg)", minHeight: "100svh", padding: "48px 24px 112px", color: "white" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 20 }}>
        <button
          type="button"
          onClick={() => navigate("/app/prestador/home")}
          style={{ background: "none", border: "none", cursor: "pointer", color: "#FFFFFF", padding: 4, display: "flex", alignItems: "center" }}
          aria-label="Voltar"
        >
          <ArrowLeft size={22} />
        </button>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button
            type="button"
            onClick={() => navigate("/app/prestador/diaristas/onboarding")}
            style={{
              background: "rgba(0,255,102,0.1)",
              border: "1px solid rgba(0,255,102,0.2)",
              borderRadius: 999,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              gap: 6,
              padding: "6px 14px",
              fontFamily: "DM Sans",
              fontSize: 13,
              fontWeight: 600,
              color: "#00FF66",
            }}
          >
            <Settings size={15} /> Ajustar Valores e KYC
          </button>
          <HmlHeaderAvatarButton />
        </div>
      </div>

      {kycStatus !== "approved" && (
        <div
          style={{
            background: "rgba(245,166,35,0.10)",
            border: "1px solid rgba(245,166,35,0.30)",
            borderRadius: 14,
            padding: 14,
            marginBottom: 16,
            display: "flex",
            alignItems: "center",
            gap: 10,
          }}
        >
          <ShieldAlert size={20} color="#F5A623" style={{ flexShrink: 0 }} />
          <div style={{ flex: 1 }}>
            <p style={{ fontFamily: "DM Sans", fontSize: 13, fontWeight: 600, color: "#FFFFFF", margin: 0 }}>
              {kycStatus === "pending" ? "Documentação KYC em análise" : "Cadastro KYC pendente"}
            </p>
            <p style={{ fontFamily: "DM Sans", fontSize: 11, color: "#A1A1AA", margin: "2px 0 0" }}>
              Você só poderá ficar online após a aprovação do KYC pela equipe UBT.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              navigate(
                kycStatus === "pending"
                  ? "/app/prestador/diaristas/kyc-pending"
                  : "/app/prestador/diaristas/onboarding",
              )
            }
            style={{ background: "#F5A623", color: "#09090B", border: "none", borderRadius: 999, padding: "6px 12px", fontFamily: "DM Sans", fontSize: 11, fontWeight: 700, cursor: "pointer" }}
          >
            {kycStatus === "pending" ? "Ver status" : "Enviar KYC"}
          </button>
        </div>
      )}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginBottom: 16 }}>
        <div>
          <h1 style={{ fontFamily: "Syne", fontSize: 24, fontWeight: 800, color: "#FFFFFF", margin: 0 }}>
            Minha Agenda
          </h1>
          <p style={{ fontFamily: "DM Sans", fontSize: 13, color: "#A1A1AA", margin: 0, marginTop: 4 }}>
            Gerencie seus compromissos e horários
          </p>
        </div>

        <button
          type="button"
          onClick={toggleOnline}
          aria-label="Alternar status online"
          style={{
            width: 46,
            height: 26,
            borderRadius: 999,
            background: online ? "#00FF66" : "rgba(255,255,255,0.15)",
            border: "none",
            cursor: "pointer",
            position: "relative",
            padding: 0,
            opacity: kycStatus === "approved" ? 1 : 0.5,
          }}
        >
          <span
            style={{
              display: "block",
              width: 20,
              height: 20,
              borderRadius: 999,
              background: "white",
              position: "absolute",
              top: 3,
              left: online ? 23 : 3,
              transition: "left 200ms ease-in-out",
            }}
          />
        </button>
      </div>

      <div
        style={{
          background: online ? "rgba(0,255,102,0.1)" : "var(--prestador-card)",
          border: `1px solid ${online ? "rgba(0,255,102,0.2)" : "var(--prestador-border)"}`,
          borderRadius: 14,
          padding: "10px 14px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 20,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: 999,
              background: online ? "#00FF66" : "rgba(255,255,255,0.3)",
              animation: online ? "ubt-pulse-dot 1.4s ease-in-out infinite" : undefined,
            }}
          />
          <span style={{ fontFamily: "DM Sans", fontSize: 13, fontWeight: 500, color: online ? "#00FF66" : "#A1A1AA" }}>
            {online ? "Online · Visível para novos clientes" : "Offline · Oculto para novas buscas"}
          </span>
        </div>
      </div>

      {/* Abas: Agenda | Extrato Financeiro */}
      <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#121215] border border-zinc-800 mb-5">
        <button
          type="button"
          data-testid="diarista-agenda-tab"
          onClick={() => setActiveView("agenda")}
          className={`py-2.5 px-3 rounded-xl text-xs font-extrabold border-0 cursor-pointer transition-all flex items-center justify-center gap-1.5 ${
            activeView === "agenda"
              ? "bg-[#00E676] text-[#09090B] shadow"
              : "bg-transparent text-zinc-400 hover:text-white"
          }`}
        >
          <Calendar size={14} />
          Agenda
        </button>
        <button
          type="button"
          data-testid="diarista-extrato-tab"
          onClick={() => setActiveView("extrato")}
          className={`py-2.5 px-3 rounded-xl text-xs font-extrabold border-0 cursor-pointer transition-all flex items-center justify-center gap-1.5 ${
            activeView === "extrato"
              ? "bg-[#00E676] text-[#09090B] shadow"
              : "bg-transparent text-zinc-400 hover:text-white"
          }`}
        >
          <Wallet size={14} />
          Extrato
        </button>
      </div>

      {activeView === "extrato" ? (
        <div data-testid="diarista-extrato-panel" className="space-y-4">
          {/* Filtro de período */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
            {(
              [
                { id: "hoje", label: "Hoje" },
                { id: "7d", label: "7 dias" },
                { id: "30d", label: "30 dias" },
                { id: "tudo", label: "Tudo" },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                data-testid={`diarista-extrato-period-${p.id}`}
                onClick={() => setExtratoPeriod(p.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold border cursor-pointer shrink-0 transition-colors ${
                  extratoPeriod === p.id
                    ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                    : "bg-[#121215] text-zinc-300 border-zinc-800 hover:border-zinc-700"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* KPIs Financeiros */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-3">
              <p className="text-[10px] font-bold uppercase text-zinc-400 m-0">Bruto</p>
              <p className="font-display text-sm font-black text-white mt-1 mb-0">
                {formatBrlDiarista(extratoTotals.bruto)}
              </p>
            </div>
            <div className="rounded-2xl bg-[#00E676]/10 border border-[#00E676]/35 p-3">
              <p className="text-[10px] font-bold uppercase text-[#00E676] m-0">
                Líquido ({formatSplitPercentPtBr(activeSplit.providerNetPercent)})
              </p>
              <p className="font-display text-sm font-black text-[#00E676] mt-1 mb-0">
                {formatBrlDiarista(extratoTotals.liquidoLiberado)}
              </p>
            </div>
            <div className="rounded-2xl bg-amber-500/10 border border-amber-400/35 p-3">
              <p className="text-[10px] font-bold uppercase text-amber-300 m-0">Retido (PIN)</p>
              <p className="font-display text-sm font-black text-amber-300 mt-1 mb-0">
                {formatBrlDiarista(extratoTotals.liquidoRetido)}
              </p>
            </div>
          </div>

          {/* Lista de lançamentos */}
          {extratoItems.length === 0 ? (
            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 text-center">
              <Wallet size={32} className="text-zinc-600 mx-auto mb-2" />
              <p className="text-sm font-bold text-white m-0">Nenhum lançamento neste período.</p>
              <p className="text-xs text-zinc-400 mt-1 mb-0">
                Seus atendimentos pagos (retidos via PIN ou liberados) aparecerão aqui com recibo e NFS-e.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {extratoItems.map((a) => {
                const netValue = grossToNetPrice(a.valorTotal, activeSplit.ubtTotalFeePercent);
                const isReleased = Boolean(a.repasseLiberado || a.status === "paid");
                const isHeld = a.paymentStatus === "paid_held" && !isReleased;
                const nfse = nfseByAgendamento[a.id];
                const dateLabel = a.data
                  ? new Date(`${a.data}T12:00:00`).toLocaleDateString("pt-BR")
                  : "";
                const whatsappShareText = encodeURIComponent(
                  `Resumo de Diária UBT\nCliente: ${a.tomador}\nData: ${dateLabel} às ${a.hora}\nBruto: ${formatBrlDiarista(a.valorTotal)}\nLíquido (${formatSplitPercentPtBr(activeSplit.providerNetPercent)}): ${formatBrlDiarista(netValue)}\nStatus: ${
                    isReleased ? "Liberado no check-in" : isHeld ? "Retido (PIN)" : STATUS_META[a.status]?.label || a.status
                  }`,
                );

                return (
                  <div
                    key={a.id}
                    data-testid={`diarista-extrato-item-${a.id}`}
                    className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-display text-sm font-extrabold text-white m-0">
                          {a.tomador}
                        </p>
                        <p className="text-xs text-zinc-400 mt-0.5 mb-0">
                          {dateLabel} às {a.hora}
                          {a.faixaImovel ? ` · ${getFaixaTitulo(a.faixaImovel)}` : ""}
                        </p>
                      </div>
                      {isReleased ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#00E676]/15 border border-[#00E676]/40 text-[10px] font-extrabold text-[#00E676] shrink-0">
                          <CheckCircle2 size={11} /> ✅ Liberado
                        </span>
                      ) : isHeld ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-400/40 text-[10px] font-extrabold text-amber-300 shrink-0">
                          <Lock size={11} /> 🔒 Retido (PIN)
                        </span>
                      ) : (
                        <span className="px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-700 text-[10px] font-bold text-zinc-300 shrink-0">
                          {STATUS_META[a.status]?.label || a.status}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#09090B] border border-zinc-800/80 p-2.5">
                      <div>
                        <span className="block text-[10px] text-zinc-500 uppercase font-bold">
                          Valor Bruto
                        </span>
                        <span className="text-xs font-extrabold text-white">
                          {formatBrlDiarista(a.valorTotal)}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="block text-[10px] text-[#00E676] uppercase font-bold">
                          Seu Líquido ({formatSplitPercentPtBr(activeSplit.providerNetPercent)})
                        </span>
                        <span className="text-xs font-black text-[#00E676]">
                          {formatBrlDiarista(netValue)}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => navigate(`/app/gerenciar/transacao/${a.id}`)}
                        className="flex-1 min-w-[100px] py-2 px-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-100 text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Receipt size={13} /> Recibo
                      </button>

                      {nfse && (
                        <button
                          type="button"
                          onClick={() => navigate(`/app/gerenciar/transacao/${a.id}`)}
                          className="py-2 px-3 rounded-xl bg-[#00E676]/10 border border-[#00E676]/35 text-[#00E676] text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <FileText size={13} /> NFS-e {nfse.numeroNfse ? `#${nfse.numeroNfse}` : "Emitida"}
                        </button>
                      )}

                      <a
                        href={`https://wa.me/?text=${whatsappShareText}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid={`diarista-extrato-whatsapp-${a.id}`}
                        className="py-2 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-emerald-300 text-[11px] font-bold flex items-center gap-1.5 no-underline"
                      >
                        <Share2 size={13} /> WhatsApp
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <>
      {pendentes > 0 && (
        <div style={{ marginTop: 20 }}>
          <h2 style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 700, color: "white", margin: "0 0 10px" }}>
            Solicitações Pendentes ({pendentes})
          </h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {agendamentos
              .filter((a) => a.status === "pending_confirm")
              .map((a) => (
                <div
                  key={a.id}
                  onClick={() => navigate(`/app/prestador/diaristas/servico/${a.id}`)}
                  style={{
                    background: "var(--prestador-card)",
                    borderRadius: 14,
                    padding: 16,
                    border: "1px solid var(--prestador-border)",
                    borderLeft: "4px solid #F5A623",
                    cursor: "pointer",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ fontFamily: "Syne", fontSize: 14, fontWeight: 700, color: "#FFFFFF" }}>
                      {new Date(`${a.data}T12:00:00`).toLocaleDateString("pt-BR", { day: "numeric", month: "short" })} às {a.hora}
                    </span>
                    <span style={{ fontFamily: "DM Sans", fontSize: 10, fontWeight: 600, color: "#F5A623", background: "rgba(245,166,35,0.1)", borderRadius: 999, padding: "2px 8px" }}>
                      Pendente
                    </span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8, alignItems: "center", gap: 8 }}>
                    <span style={{ fontFamily: "DM Sans", fontSize: 14, color: "#FFFFFF", fontWeight: 600 }}>{a.tomador}</span>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
                      <span style={{ fontFamily: "DM Sans", fontSize: 12, color: "#00E676", fontWeight: 600 }}>
                        {a.faixaImovel ? getFaixaTitulo(a.faixaImovel) : `${a.m2}m²`}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveMaterials({ tomador: a.tomador, materiais: a.materiaisSolicitados });
                        }}
                        style={{
                          fontFamily: "DM Sans",
                          fontSize: 10,
                          fontWeight: 600,
                          color: !a.forneceProdutos || a.materiaisSolicitados.length > 0 ? "#00FF66" : "#A1A1AA",
                          background: !a.forneceProdutos || a.materiaisSolicitados.length > 0 ? "rgba(0,255,102,0.15)" : "rgba(255,255,255,0.05)",
                          border: "none",
                          borderRadius: 6,
                          padding: "2px 6px",
                          cursor: "pointer",
                        }}
                      >
                        {!a.forneceProdutos || a.materiaisSolicitados.length > 0 ? "LEVAR PRODUTOS" : "PRODUTOS NO LOCAL"}
                      </button>
                    </div>
                  </div>
                  {a.faixaImovel && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6, fontSize: 11, color: "#A1A1AA" }}>
                      {a.areaEstimadaLabel && <span>📐 {a.areaEstimadaLabel}</span>}
                      <span>· 🛏️ {a.qtdQuartos ?? 0} qto(s)</span>
                      <span>· 🚿 {a.qtdBanheiros ?? 1} banh.</span>
                      <span>· ✨ {a.tipoLimpeza === "pesada" ? "Limpeza Pesada" : "Padrão"}</span>
                    </div>
                  )}
                  <div style={{ display: "flex", justifyContent: "space-between", marginTop: 4 }}>
                    <span style={{ fontFamily: "DM Sans", fontSize: 12, color: "#A1A1AA" }}>{a.endereco}</span>
                    <span style={{ fontFamily: "DM Sans", fontSize: 13, fontWeight: 600, color: "#00FF66" }}>
                      R$ {a.valorTotal.toFixed(2).replace(".", ",")}
                    </span>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      <div style={{ marginTop: 20 }}>
        <h2 style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 700, color: "#FFFFFF", margin: "0 0 10px" }}>
          Próximas Faxinas Marcadas ({proximasConfirmadas.length})
        </h2>
        {proximasConfirmadas.length === 0 ? (
          <p style={{ fontFamily: "DM Sans", fontSize: 14, color: "#A1A1AA", textAlign: "center", background: "var(--prestador-card)", borderRadius: 14, padding: "20px 16px", border: "1px solid var(--prestador-border)" }}>
            Nenhuma faxina confirmada agendada.
          </p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {proximasConfirmadas.map((a) => {
              const meta = STATUS_META[a.status] || STATUS_META.confirmed;
              const formattedDate = new Date(`${a.data}T12:00:00`).toLocaleDateString("pt-BR", {
                weekday: "short",
                day: "numeric",
                month: "short",
              });
              const capitalizedDate = formattedDate.charAt(0).toUpperCase() + formattedDate.slice(1);

              return (
                <div
                  key={a.id}
                  onClick={() => navigate(`/app/prestador/diaristas/servico/${a.id}`)}
                  style={{
                    background: "var(--prestador-card)",
                    borderRadius: 14,
                    padding: 16,
                    border: "1px solid var(--prestador-border)",
                    borderLeft: `4px solid ${meta.color}`,
                    cursor: "pointer",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ fontFamily: "Syne", fontSize: 14, fontWeight: 700, color: "#FFFFFF" }}>
                      {capitalizedDate} às {a.hora}
                    </span>
                    <span style={{ fontFamily: "DM Sans", fontSize: 10, fontWeight: 600, color: meta.color, background: `${meta.color}15`, borderRadius: 999, padding: "2px 8px" }}>
                      {meta.label}
                    </span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8, alignItems: "center", gap: 8 }}>
                    <span style={{ fontFamily: "DM Sans", fontSize: 14, color: "#FFFFFF", fontWeight: 600 }}>{a.tomador}</span>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
                      <span style={{ fontFamily: "DM Sans", fontSize: 12, color: "#00E676", fontWeight: 600 }}>
                        {a.faixaImovel ? getFaixaTitulo(a.faixaImovel) : `${a.m2}m²`}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveMaterials({ tomador: a.tomador, materiais: a.materiaisSolicitados });
                        }}
                        style={{
                          fontFamily: "DM Sans",
                          fontSize: 10,
                          fontWeight: 600,
                          color: !a.forneceProdutos || a.materiaisSolicitados.length > 0 ? "#00FF66" : "#A1A1AA",
                          background: !a.forneceProdutos || a.materiaisSolicitados.length > 0 ? "rgba(0,255,102,0.15)" : "rgba(255,255,255,0.05)",
                          border: "none",
                          borderRadius: 6,
                          padding: "2px 6px",
                          cursor: "pointer",
                        }}
                      >
                        {!a.forneceProdutos || a.materiaisSolicitados.length > 0 ? "LEVAR PRODUTOS" : "PRODUTOS NO LOCAL"}
                      </button>
                    </div>
                  </div>
                  {a.faixaImovel && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6, fontSize: 11, color: "#A1A1AA" }}>
                      {a.areaEstimadaLabel && <span>📐 {a.areaEstimadaLabel}</span>}
                      <span>· 🛏️ {a.qtdQuartos ?? 0} qto(s)</span>
                      <span>· 🚿 {a.qtdBanheiros ?? 1} banh.</span>
                      <span>· ✨ {a.tipoLimpeza === "pesada" ? "Limpeza Pesada" : "Padrão"}</span>
                    </div>
                  )}
                  <div style={{ display: "flex", justifyContent: "space-between", marginTop: 4 }}>
                    <span style={{ fontFamily: "DM Sans", fontSize: 12, color: "#A1A1AA" }}>{a.endereco}</span>
                    <span style={{ fontFamily: "DM Sans", fontSize: 13, fontWeight: 600, color: "#00FF66" }}>
                      R$ {a.valorTotal.toFixed(2).replace(".", ",")}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div style={{ marginTop: 24, marginBottom: showCalendar ? 16 : 0 }}>
        <button
          type="button"
          onClick={() => setShowCalendar(!showCalendar)}
          style={{
            background: showCalendar ? "rgba(255,255,255,0.05)" : "var(--prestador-card)",
            border: "1px solid var(--prestador-border)",
            borderRadius: 12,
            padding: "12px 16px",
            fontFamily: "DM Sans",
            fontSize: 14,
            fontWeight: 600,
            color: "#FFFFFF",
            cursor: "pointer",
            width: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
          }}
        >
          <Calendar size={18} />
          {showCalendar ? "Ocultar Calendário" : "Visualizar em Calendário"}
        </button>
      </div>

      {showCalendar && (
        <>
          <div style={{ background: "var(--prestador-card)", borderRadius: 16, padding: 20, border: "1px solid var(--prestador-border)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <button type="button" onClick={() => { if (calMes === 0) { setCalMes(11); setCalAno(calAno - 1); } else setCalMes(calMes - 1); }} style={{ background: "none", border: "none", cursor: "pointer" }}>
                <ChevronLeft size={20} color="#FFFFFF" />
              </button>
              <span style={{ fontFamily: "Syne", fontSize: 15, fontWeight: 700, color: "#FFFFFF" }}>
                {MESES[calMes]} {calAno}
              </span>
              <button type="button" onClick={() => { if (calMes === 11) { setCalMes(0); setCalAno(calAno + 1); } else setCalMes(calMes + 1); }} style={{ background: "none", border: "none", cursor: "pointer" }}>
                <ChevronRight size={20} color="#FFFFFF" />
              </button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 4 }}>
              {DIAS_LBL.map((l, i) => (
                <span key={`lbl${i}`} style={{ fontFamily: "DM Sans", fontSize: 11, color: "#A1A1AA", textAlign: "center" }}>{l}</span>
              ))}
              {Array.from({ length: primeiroDia }).map((_, i) => <div key={`e${i}`} />)}
              {Array.from({ length: diasNoMes }).map((_, i) => {
                const dia = i + 1;
                const iso = isoDate(dia);
                const isHoje = iso === hojeStr;
                const sel = selectedDate === iso;
                const temConfirmado = agendamentos.some(
                  (a) => a.data === iso && ["confirmed", "in_progress", "completed", "paid"].includes(a.status),
                );
                const temPendente = agendamentos.some((a) => a.data === iso && a.status === "pending_confirm");

                return (
                  <button
                    key={dia}
                    type="button"
                    onClick={() => setSelectedDate(iso)}
                    style={{
                      width: "100%",
                      aspectRatio: "1",
                      borderRadius: 999,
                      border: "none",
                      cursor: "pointer",
                      background: sel ? "rgba(0,255,102,0.15)" : isHoje ? "#00FF66" : "transparent",
                      color: isHoje && !sel ? "#09090B" : "white",
                      fontFamily: "DM Sans",
                      fontSize: 13,
                      fontWeight: sel || isHoje ? 700 : 400,
                      position: "relative",
                    }}
                  >
                    {dia}
                    {(temConfirmado || temPendente) && (
                      <div style={{ position: "absolute", bottom: 4, left: "50%", transform: "translateX(-50%)", display: "flex", gap: 3 }}>
                        {temConfirmado && <span style={{ width: 5, height: 5, borderRadius: 999, background: isHoje && !sel ? "#09090B" : "#00FF66" }} />}
                        {temPendente && <span style={{ width: 5, height: 5, borderRadius: 999, background: "#F5A623" }} />}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ marginTop: 16 }}>
            <h3 style={{ fontFamily: "Syne", fontSize: 15, fontWeight: 700, color: "#FFFFFF", marginBottom: 12 }}>
              Compromissos do dia {new Date(`${selectedDate}T12:00:00`).toLocaleDateString("pt-BR", { day: "numeric", month: "long" })}
            </h3>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {loading ? (
                <p style={{ fontFamily: "DM Sans", fontSize: 14, color: "#A1A1AA", textAlign: "center", marginTop: 12 }}>Carregando agenda...</p>
              ) : agendamentosDoDia.length === 0 ? (
                <p style={{ fontFamily: "DM Sans", fontSize: 14, color: "#A1A1AA", textAlign: "center", background: "var(--prestador-card)", borderRadius: 14, padding: "20px 16px", border: "1px solid var(--prestador-border)" }}>
                  Nenhum agendamento para este dia.
                </p>
              ) : (
                agendamentosDoDia.map((a) => {
                  const meta = STATUS_META[a.status] || STATUS_META.confirmed;
                  return (
                    <div
                      key={a.id}
                      onClick={() => navigate(`/app/prestador/diaristas/servico/${a.id}`)}
                      style={{ background: "var(--prestador-card)", borderRadius: 14, padding: 16, border: "1px solid var(--prestador-border)", borderLeft: `4px solid ${meta.color}`, cursor: "pointer" }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 700, color: "#FFFFFF" }}>{a.hora}</span>
                        <span style={{ fontFamily: "DM Sans", fontSize: 11, fontWeight: 600, color: meta.color, background: `${meta.color}15`, borderRadius: 999, padding: "3px 10px" }}>
                          {meta.label}
                        </span>
                      </div>
                      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6, alignItems: "center" }}>
                        <span style={{ fontFamily: "DM Sans", fontSize: 14, color: "#FFFFFF", fontWeight: 600 }}>{a.tomador}</span>
                        <span style={{ fontFamily: "DM Sans", fontSize: 13, color: "#A1A1AA" }}>{a.m2}m²</span>
                      </div>
                      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 4 }}>
                        <span style={{ fontFamily: "DM Sans", fontSize: 12, color: "#A1A1AA" }}>{a.endereco}</span>
                        <span style={{ fontFamily: "DM Sans", fontSize: 13, fontWeight: 600, color: "#00FF66" }}>
                          R$ {a.valorTotal.toFixed(2).replace(".", ",")}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}
        </>
      )}

      {activeMaterials && (
        <div
          onClick={() => setActiveMaterials(null)}
          style={{ position: "fixed", inset: 0, background: "rgba(11,27,62,0.65)", backdropFilter: "blur(4px)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1100, padding: 24 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ background: "var(--prestador-card)", borderRadius: 16, width: "100%", maxWidth: 380, padding: 24, border: "1px solid var(--prestador-border)" }}
          >
            <h3 style={{ fontFamily: "Syne", fontSize: 18, fontWeight: 700, color: "#FFFFFF", margin: "0 0 4px" }}>
              Materiais de Limpeza
            </h3>
            <p style={{ fontFamily: "DM Sans", fontSize: 13, color: "#A1A1AA", margin: "0 0 16px" }}>
              Cliente: <strong style={{ color: "#FFFFFF" }}>{activeMaterials.tomador}</strong>
            </p>

            {activeMaterials.materiais.length > 0 ? (
              <div>
                <p style={{ fontFamily: "DM Sans", fontSize: 13, color: "#FFFFFF", fontWeight: 600, margin: "0 0 8px" }}>
                  Levar os seguintes materiais:
                </p>
                <div style={{ display: "flex", flexDirection: "column", gap: 8, background: "var(--prestador-bg)", border: "1px solid var(--prestador-border)", borderRadius: 10, padding: 12, marginBottom: 16, maxHeight: 200, overflowY: "auto" }}>
                  {activeMaterials.materiais.map((mId) => {
                    const item = materialCatalog[mId];
                    const preco = item?.preco ?? 0;
                    return (
                      <div key={mId} style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span style={{ fontFamily: "DM Sans", fontSize: 13, color: "#FFFFFF" }}>
                          {item ? `${item.emoji} ${item.nome}` : mId}
                        </span>
                        {preco > 0 && (
                          <span style={{ fontFamily: "DM Sans", fontSize: 12, color: "#A1A1AA" }}>
                            R$ {preco.toFixed(2).replace(".", ",")}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {(() => {
                  const custoTotal = activeMaterials.materiais.reduce(
                    (acc, mId) => acc + (materialCatalog[mId]?.preco ?? 0),
                    0,
                  );
                  if (custoTotal <= 0) return null;
                  return (
                    <div style={{ background: "rgba(0,255,102,0.08)", border: "1px solid rgba(0,255,102,0.2)", borderRadius: 10, padding: 12, marginBottom: 16 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span style={{ fontFamily: "DM Sans", fontSize: 13, fontWeight: 600, color: "#FFFFFF" }}>
                          Estimativa (tabela real):
                        </span>
                        <span style={{ fontFamily: "DM Sans", fontSize: 14, fontWeight: 700, color: "#00FF66" }}>
                          R$ {custoTotal.toFixed(2).replace(".", ",")}
                        </span>
                      </div>
                    </div>
                  );
                })()}

                <p style={{ fontFamily: "DM Sans", fontSize: 12, color: "#00FF66", fontWeight: 500, margin: 0 }}>
                  ✓ O custo dos materiais já está incluído no valor total do agendamento.
                </p>
              </div>
            ) : (
              <p style={{ fontFamily: "DM Sans", fontSize: 13, color: "#A1A1AA", margin: 0 }}>
                Nenhum material adicional solicitado pelo cliente.
              </p>
            )}

            <button
              type="button"
              onClick={() => setActiveMaterials(null)}
              style={{ marginTop: 18, width: "100%", padding: 12, borderRadius: 10, background: "#00FF66", color: "#09090B", border: "none", fontFamily: "Syne", fontSize: 14, fontWeight: 700, cursor: "pointer" }}
            >
              Fechar
            </button>
          </div>
        </div>
      )}

      <style>{`@keyframes ubt-pulse-dot { 0%,100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.5; transform: scale(0.85); } }`}</style>
    </div>
  );
};

export default DiaristaAgendaPage;
