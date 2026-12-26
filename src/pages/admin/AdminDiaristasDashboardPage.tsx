import { useCallback, useEffect, useState } from "react";
import {
  Sparkles,
  Calendar,
  CheckCircle2,
  TrendingUp,
  DollarSign,
  Star,
  Users,
  MapPin,
  Filter,
  Activity,
  RefreshCw,
  Building2,
  ShieldCheck,
} from "lucide-react";
import { Card, Pill } from "@/components/admin/ui";
import { AdminVerticalActivationToggle } from "@/components/admin/AdminVerticalActivationToggle";
import { SortableTableHeader } from "@/components/admin/SortableTableHeader";
import { useTableSort } from "@/hooks/useTableSort";
import { useActivePlatformSplit } from "@/hooks/useActivePlatformSplit";
import { formatSplitPercentPtBr, grossToNetPrice } from "@/lib/splitPriceCalculator";
import { supabase } from "@/lib/supabase";
import { useAssociationPermissions } from "@/hooks/useAssociationPermissions";

type Period = "Hoje" | "Semana" | "Mês" | "Ano" | "Todos";

interface DiaristaRow {
  id: string;
  nome: string;
  kycStatus: string;
  isOnline: boolean;
  valorPorM2: number;
  bairros: string[];
  rating: number;
  totalServicos: number;
  levaKitProprio: boolean;
  atendePets: boolean;
  antecedentesVerificado: boolean;
  meiCnpj: string | null;
}

const KNOWN_UBATUBA_BAIRROS = [
  "Centro",
  "Itaguá",
  "Tenório",
  "Praia Grande",
  "Toninhas",
  "Enseada",
  "Perequê-Mirim",
  "Lázaro",
  "Domingas Dias",
  "Maranduba",
  "Lagoinha",
  "Praia Dura",
  "Estufa I",
  "Estufa II",
  "Ipiranguinha",
  "Perequê-Açu",
  "Taquaral",
  "Sumidouro",
  "Itamambuca",
  "Félix",
  "Prumirim",
  "Ubatumirim",
  "Picinguaba",
];

function extractBairroFromAgendamento(
  ag: any,
  diaristaBairrosMap: Map<string, string[]>,
): string | null {
  const loc =
    typeof ag?.local === "string"
      ? (() => {
          try {
            return JSON.parse(ag.local);
          } catch {
            return { endereco: ag.local };
          }
        })()
      : ag?.local || {};

  if (typeof loc?.bairro === "string" && loc.bairro.trim()) {
    return loc.bairro.trim();
  }

  const addr = String(loc?.endereco || "").trim();
  if (addr) {
    const lowerAddr = addr.toLowerCase();
    const matched = KNOWN_UBATUBA_BAIRROS.find((b) => lowerAddr.includes(b.toLowerCase()));
    if (matched) return matched;
    const parts = addr
      .split(/[-,]/)
      .map((p) => p.trim())
      .filter((p) => p && !/^\d+$/.test(p) && !/^ubatuba$/i.test(p) && !/^sp$/i.test(p));
    if (parts.length > 1) return parts[parts.length - 1];
  }

  const fallbackBairros = diaristaBairrosMap.get(String(ag?.diarista_id || ""));
  if (fallbackBairros && fallbackBairros.length > 0) {
    return fallbackBairros[0];
  }
  return null;
}

export default function AdminDiaristasDashboardPage() {
  const perms = useAssociationPermissions("diaristas");
  const activeSplit = useActivePlatformSplit();
  const canViewFinancial = perms.effectiveRole !== null ? perms.canViewFinancial : true;
  const [selectedPeriod, setSelectedPeriod] = useState<Period>("Mês");
  const [loading, setLoading] = useState(true);

  const [assocScopeName, setAssocScopeName] = useState<string | null>(null);
  const [servicosPeriodo, setServicosPeriodo] = useState<number>(0);
  const [servicosAtivos, setServicosAtivos] = useState<number>(0);
  const [pendentesConfirmacao, setPendentesConfirmacao] = useState<number>(0);
  const [faturamentoTotal, setFaturamentoTotal] = useState<number>(0);
  const [repassePrestadores, setRepassePrestadores] = useState<number>(0);
  const [mediaAvaliacoes, setMediaAvaliacoes] = useState<number | null>(null);
  const [totalAvaliacoes, setTotalAvaliacoes] = useState<number>(0);
  const [taxaConclusao, setTaxaConclusao] = useState<number | null>(null);
  const [topBairros, setTopBairros] = useState<{ bairro: string; count: number; percent: string }[]>([]);
  const [diaristas, setDiaristas] = useState<DiaristaRow[]>([]);
  const [chartBars, setChartBars] = useState<{ label: string; count: number; val: number }[]>([]);

  const periods: Period[] = ["Hoje", "Semana", "Mês", "Ano", "Todos"];

  const loadDashboardData = useCallback(async () => {
    try {
      setLoading(true);

      const now = new Date();
      let startDate = new Date();
      if (selectedPeriod === "Hoje") {
        startDate.setHours(0, 0, 0, 0);
      } else if (selectedPeriod === "Semana") {
        startDate.setDate(now.getDate() - 7);
      } else if (selectedPeriod === "Mês") {
        startDate.setDate(now.getDate() - 30);
      } else if (selectedPeriod === "Ano") {
        startDate.setFullYear(now.getFullYear() - 1);
      } else {
        startDate = new Date(0);
      }

      // Detect association scope (categoria = 'diarista')
      let assocMemberIds: Set<string> | null = null;
      let resolvedAssocName: string | null = null;
      try {
        const { data: scope } = await (supabase as any).rpc("get_my_association_scope");
        const scopeRole = String(scope?.role || "").toLowerCase();
        const scopeCat = String(scope?.associacao_categoria || "").toLowerCase();
        if (
          (scopeRole === "associacao" || scopeRole === "associacao_lider") &&
          scopeCat === "diarista"
        ) {
          const { data: overview } = await (supabase as any).rpc(
            "admin_get_diarista_associacao_overview",
            { p_associacao_id: scope?.associacao_id || null },
          );
          const ovAssocs = Array.isArray(overview?.associacoes) ? overview.associacoes : [];
          const ovDiaristas = Array.isArray(overview?.diaristas) ? overview.diaristas : [];
          resolvedAssocName = ovAssocs[0]?.nome || scope?.associacao_nome || "Minha Associação";
          assocMemberIds = new Set<string>(ovDiaristas.map((d: any) => String(d.id)));
        }
      } catch {
        // Superadmin / operator view (unscoped)
      }
      setAssocScopeName(resolvedAssocName);

      const [agRes, spRes, perfisRes, avalRes] = await Promise.all([
        supabase
          .from("diarista_agendamentos")
          .select("*")
          .gte("created_at", startDate.toISOString()),
        supabase
          .from("pagamentos_split")
          .select("*")
          .eq("service_type", "diarista")
          .gte("created_at", startDate.toISOString()),
        supabase
          .from("diarista_perfis")
          .select(
            "user_id, nome, kyc_status, is_online, valor_por_m2, bairros_atendimento, endereco, rating, total_servicos, leva_kit_proprio, atende_pets, antecedentes_verificado, mei_cnpj",
          ),
        supabase
          .from("diarista_avaliacoes")
          .select("id, agendamento_id, reviewed_id, rating, created_at")
          .gte("created_at", startDate.toISOString()),
      ]);

      const rawPerfis = Array.isArray(perfisRes.data) ? perfisRes.data : [];
      const scopedPerfis = assocMemberIds
        ? rawPerfis.filter((p: any) => assocMemberIds!.has(String(p.user_id)))
        : rawPerfis;

      const diaristaBairrosMap = new Map<string, string[]>();
      const mappedDiaristas: DiaristaRow[] = scopedPerfis.map((d: any) => {
        const bairros =
          Array.isArray(d.bairros_atendimento) && d.bairros_atendimento.length > 0
            ? d.bairros_atendimento
            : typeof d.endereco === "string" && d.endereco.trim()
              ? d.endereco.split(",").map((s: string) => s.trim()).filter(Boolean)
              : [];
        diaristaBairrosMap.set(String(d.user_id), bairros);
        return {
          id: String(d.user_id),
          nome: d.nome || "Diarista UBT",
          kycStatus: String(d.kyc_status || "pending"),
          isOnline: Boolean(d.is_online),
          valorPorM2: Number(d.valor_por_m2 || 0),
          bairros,
          rating: Number(d.rating || 0),
          totalServicos: Number(d.total_servicos || 0),
          levaKitProprio: Boolean(d.leva_kit_proprio),
          atendePets: Boolean(d.atende_pets),
          antecedentesVerificado: Boolean(d.antecedentes_verificado),
          meiCnpj: d.mei_cnpj || null,
        };
      });
      setDiaristas(mappedDiaristas);

      const rawAg = Array.isArray(agRes.data) ? agRes.data : [];
      const agList = assocMemberIds
        ? rawAg.filter((a: any) => assocMemberIds!.has(String(a.diarista_id)))
        : rawAg;

      const rawSplits = Array.isArray(spRes.data) ? spRes.data : [];
      const agIdsSet = new Set(agList.map((a: any) => String(a.id)));
      const spList = (assocMemberIds
        ? rawSplits.filter(
            (s: any) =>
              assocMemberIds!.has(String(s.provider_id || "")) ||
              agIdsSet.has(String(s.service_id || "")),
          )
        : rawSplits
      ).filter((s: any) =>
        ["approved", "paid", "confirmed", "captured"].includes(String(s.status || "").toLowerCase()),
      );

      const rawAvals = Array.isArray(avalRes.data) ? avalRes.data : [];
      const avalList = assocMemberIds
        ? rawAvals.filter((r: any) => assocMemberIds!.has(String(r.reviewed_id || "")))
        : rawAvals;

      // KPIs reais
      setServicosPeriodo(agList.length);

      const pendingConfirmCount = agList.filter((a: any) => a.status === "pending_confirm").length;
      const activeCount = agList.filter((a: any) =>
        ["pending_confirm", "confirmed", "in_progress"].includes(String(a.status || "")),
      ).length;
      setPendentesConfirmacao(pendingConfirmCount);
      setServicosAtivos(activeCount);

      const grossRev = spList.reduce((acc: number, row: any) => acc + Number(row.total_amount || 0), 0);
      const providerRev = spList.reduce((acc: number, row: any) => acc + Number(row.provider_amount || 0), 0);
      setFaturamentoTotal(grossRev);
      setRepassePrestadores(
        providerRev > 0 ? providerRev : grossToNetPrice(grossRev, activeSplit.ubtTotalFeePercent),
      );

      // Qualidade & Conclusão reais (zero valores hardcoded!)
      if (avalList.length > 0) {
        const sumRating = avalList.reduce((acc: number, r: any) => acc + Number(r.rating || 0), 0);
        setMediaAvaliacoes(sumRating / avalList.length);
        setTotalAvaliacoes(avalList.length);
      } else {
        setMediaAvaliacoes(null);
        setTotalAvaliacoes(0);
      }

      if (agList.length > 0) {
        const finishedCount = agList.filter((a: any) =>
          ["completed", "paid"].includes(String(a.status || "")),
        ).length;
        setTaxaConclusao(Math.round((finishedCount / agList.length) * 100));
      } else {
        setTaxaConclusao(null);
      }

      // Top Bairros reais (de agendamentos.local e diarista_perfis.bairros_atendimento)
      const bairroMap = new Map<string, number>();
      agList.forEach((a: any) => {
        const b = extractBairroFromAgendamento(a, diaristaBairrosMap);
        if (b) bairroMap.set(b, (bairroMap.get(b) || 0) + 1);
      });
      if (bairroMap.size === 0) {
        mappedDiaristas.forEach((d) => {
          d.bairros.forEach((b) => {
            bairroMap.set(b, (bairroMap.get(b) || 0) + 1);
          });
        });
      }

      const denom = Array.from(bairroMap.values()).reduce((a, b) => a + b, 0);
      const sortedBairros = Array.from(bairroMap.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([bairro, count]) => ({
          bairro,
          count,
          percent: denom > 0 ? `${Math.round((count / denom) * 100)}%` : "0%",
        }));
      setTopBairros(sortedBairros);

      // Chart Bars por dia da semana
      const days = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
      const dayCounts = [0, 0, 0, 0, 0, 0, 0];
      agList.forEach((a: any) => {
        const dt = new Date(a.created_at || `${a.data}T12:00:00`);
        if (!Number.isNaN(dt.getTime())) {
          dayCounts[dt.getDay()]++;
        }
      });
      const maxDay = Math.max(...dayCounts, 1);
      setChartBars(
        days.map((d, i) => ({
          label: d,
          count: dayCounts[i],
          val: dayCounts[i] > 0 ? Math.max(Math.round((dayCounts[i] / maxDay) * 100), 10) : 4,
        })),
      );
    } catch (err) {
      console.error("Erro ao carregar dados do dashboard diaristas:", err);
    } finally {
      setLoading(false);
    }
  }, [selectedPeriod, activeSplit.ubtTotalFeePercent]);

  useEffect(() => {
    void loadDashboardData();
  }, [loadDashboardData]);

  const formatBR = (v: number) =>
    "R$ " + v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const onlineDiaristasCount = diaristas.filter((d) => d.isOnline && d.kycStatus === "approved").length;

  const {
    sortedRows: sortedDiaristas,
    sortConfig: diaristaSort,
    toggleSort: toggleDiaristaSort,
  } = useTableSort(
    diaristas,
    {
      nome: (d) => d.nome,
      kycStatus: (d) => `${d.kycStatus}_${d.isOnline ? "1" : "0"}`,
      valorPorM2: (d) => d.valorPorM2,
      bairros: (d) => d.bairros.join(", "),
      rating: (d) => d.rating,
    },
    { key: "rating", direction: "desc" },
  );

  return (
    <div className="p-4 sm:p-6 md:p-8 min-h-screen bg-[#09090B] text-zinc-100 font-sans">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-[#00E676]">
              <Sparkles size={22} />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-2xl md:text-3xl font-bold text-white tracking-tight m-0">
                  Diaristas • Painel de Controle
                </h1>
                {assocScopeName && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/15 border border-emerald-500/35 text-[#00E676]">
                    <Building2 size={13} />
                    Visão da Associação · {assocScopeName}
                  </span>
                )}
              </div>
              <p className="text-zinc-400 text-xs md:text-sm mt-0.5 mb-0">
                Métricas reais de agendamentos, diaristas verificadas, escrow via PIN e repasse{" "}
                {formatSplitPercentPtBr(activeSplit.providerNetPercent)} /{" "}
                {formatSplitPercentPtBr(activeSplit.ubtTotalFeePercent)}
              </p>
            </div>
          </div>
        </div>

        {/* Period Selector & Refresh */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadDashboardData()}
            title="Atualizar dados"
            className="p-2.5 rounded-xl bg-[#121215] hover:bg-zinc-800 text-zinc-400 hover:text-white border border-zinc-800 transition-colors cursor-pointer"
          >
            <RefreshCw size={15} className={loading ? "animate-spin text-[#00E676]" : ""} />
          </button>
          <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-[#121215] rounded-xl border border-zinc-800">
            <Filter size={15} className="text-zinc-400 ml-2 mr-1 shrink-0" />
            {periods.map((p) => {
              const isActive = selectedPeriod === p;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => setSelectedPeriod(p)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer border-none ${
                    isActive
                      ? "bg-[#00E676] text-black"
                      : "bg-transparent text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
                  }`}
                >
                  {p}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Toggle ON/OFF (Em breve) da vertical Diaristas */}
      <div className="mb-6">
        <AdminVerticalActivationToggle verticalKey="diaristas" verticalLabel="Diaristas" />
      </div>

      {/* Main KPI Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <Card className="p-5 bg-[#121215] border border-zinc-800 rounded-2xl">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
              Agendamentos no Período
            </span>
            <span className="p-2 rounded-lg bg-emerald-500/10 text-[#00E676]">
              <Calendar size={16} />
            </span>
          </div>
          <div className="text-3xl font-bold text-white mt-2">
            {loading ? "..." : servicosPeriodo}
          </div>
          <div className="text-xs text-zinc-400 mt-2 flex items-center gap-1.5">
            <CheckCircle2 size={13} className="text-[#00E676]" />
            {onlineDiaristasCount} diarista(s) online agora
          </div>
        </Card>

        <Card className="p-5 bg-[#121215] border border-zinc-800 rounded-2xl">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
              Agendamentos Ativos / Pendentes
            </span>
            <span className="p-2 rounded-lg bg-emerald-500/10 text-[#00E676]">
              <Activity size={16} className="animate-pulse" />
            </span>
          </div>
          <div className="text-3xl font-bold text-[#00E676] mt-2">
            {loading ? "..." : servicosAtivos}
          </div>
          <div className="text-xs text-zinc-400 mt-2">
            {pendentesConfirmacao} aguardando confirmação (`pending_confirm`)
          </div>
        </Card>

        {canViewFinancial && (
          <Card className="p-5 bg-[#121215] border border-zinc-800 rounded-2xl">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
                GMV Diaristas (Liquidado)
              </span>
              <span className="p-2 rounded-lg bg-amber-500/10 text-amber-400">
                <DollarSign size={16} />
              </span>
            </div>
            <div className="text-2xl font-bold text-white mt-2">
              {loading ? "..." : formatBR(faturamentoTotal)}
            </div>
            <div className="text-xs text-zinc-400 mt-2">
              Repasse Diaristas (90%): <strong className="text-[#00E676]">{formatBR(repassePrestadores)}</strong>
            </div>
          </Card>
        )}

        <Card className="p-5 bg-[#121215] border border-zinc-800 rounded-2xl">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
              Qualidade & Conclusão
            </span>
            <span className="p-2 rounded-lg bg-amber-500/10 text-amber-400">
              <Star size={16} />
            </span>
          </div>
          <div className="text-2xl font-bold text-white mt-2">
            {loading
              ? "..."
              : mediaAvaliacoes !== null
                ? `${mediaAvaliacoes.toFixed(1)} ★`
                : "Sem avaliações"}
          </div>
          <div className="text-xs text-zinc-400 mt-2 flex items-center gap-1.5">
            <CheckCircle2 size={13} className="text-[#00E676]" />
            {taxaConclusao !== null
              ? `Taxa de conclusão: ${taxaConclusao}% (${totalAvaliacoes} aval.)`
              : "Sem agendamentos concluídos no período"}
          </div>
        </Card>
      </div>

      {/* Fluxo de Agendamentos Chart */}
      <div className="w-full mb-6">
        <Card className="p-6 bg-[#121215] border border-zinc-800 rounded-2xl">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-display text-base font-bold text-white flex items-center gap-2 m-0">
                <TrendingUp size={18} className="text-[#00E676]" /> Fluxo de Agendamentos ({selectedPeriod})
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5 mb-0">
                Distribuição real por dia da semana em public.diarista_agendamentos
              </p>
            </div>
            <Pill bg="rgba(0,230,118,0.12)" color="#00E676">Dados Reais</Pill>
          </div>

          <div className="h-44 flex items-end justify-between gap-3 pt-6 px-2 border-b border-zinc-800">
            {chartBars.map((bar, i) => (
              <div key={i} className="flex-1 flex flex-col items-center gap-2 h-full justify-end group">
                <span className="text-[11px] font-mono text-[#00E676]">{bar.count}</span>
                <div
                  className="w-full bg-[#00E676]/20 group-hover:bg-[#00E676]/40 rounded-t-lg transition-all border-t border-x border-[#00E676]/40"
                  style={{ height: `${bar.val}%` }}
                />
                <span className="text-xs text-zinc-400 font-medium">{bar.label}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Top Bairros & Tabela de Diaristas */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="p-6 bg-[#121215] border border-zinc-800 rounded-2xl">
          <h3 className="font-display text-base font-bold text-white mb-3 flex items-center gap-2">
            <MapPin size={18} className="text-[#00E676]" /> Top Bairros de Atendimento
          </h3>
          <div className="space-y-2.5 text-sm">
            {topBairros.length === 0 ? (
              <p className="text-xs text-zinc-500 py-4 text-center">
                Nenhum bairro registrado no período.
              </p>
            ) : (
              topBairros.map((b, idx) => (
                <div key={idx} className="flex justify-between items-center py-2 border-b border-zinc-800/60 last:border-0">
                  <span className="text-zinc-200 font-medium">{b.bairro}</span>
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-zinc-400">{b.count} reg.</span>
                    <span className="font-mono font-bold text-[#00E676] text-xs">{b.percent}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card className="p-6 bg-[#121215] border border-zinc-800 rounded-2xl lg:col-span-2">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-display text-base font-bold text-white flex items-center gap-2 m-0">
              <Users size={18} className="text-[#00E676]" /> Diaristas Cadastradas ({diaristas.length})
            </h3>
            <span className="text-xs text-zinc-500">Fonte: public.diarista_perfis</span>
          </div>
          {diaristas.length === 0 ? (
            <p className="text-xs text-zinc-500 py-6 text-center">
              Nenhuma diarista encontrada neste escopo.
            </p>
          ) : (
            <div className="overflow-x-auto no-scrollbar">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-zinc-800 text-[11px] font-mono uppercase text-zinc-500">
                    <SortableTableHeader
                      label="Diarista"
                      sortKey="nome"
                      activeKey={diaristaSort.key}
                      direction={diaristaSort.direction}
                      onSort={toggleDiaristaSort}
                      className="py-2 pr-3"
                    />
                    <SortableTableHeader
                      label="KYC / Status"
                      sortKey="kycStatus"
                      activeKey={diaristaSort.key}
                      direction={diaristaSort.direction}
                      onSort={toggleDiaristaSort}
                      className="py-2 px-2"
                    />
                    <SortableTableHeader
                      label="Valor/m²"
                      sortKey="valorPorM2"
                      activeKey={diaristaSort.key}
                      direction={diaristaSort.direction}
                      onSort={toggleDiaristaSort}
                      className="py-2 px-2"
                    />
                    <SortableTableHeader
                      label="Bairros & Selos"
                      sortKey="bairros"
                      activeKey={diaristaSort.key}
                      direction={diaristaSort.direction}
                      onSort={toggleDiaristaSort}
                      className="py-2 px-2"
                    />
                    <SortableTableHeader
                      label="Nota"
                      sortKey="rating"
                      activeKey={diaristaSort.key}
                      direction={diaristaSort.direction}
                      onSort={toggleDiaristaSort}
                      align="right"
                      className="py-2 pl-2"
                    />
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {sortedDiaristas.map((d) => (
                    <tr key={d.id} className="hover:bg-white/[0.02]">
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-zinc-100">{d.nome}</div>
                        <div className="text-[11px] text-zinc-500">
                          {d.totalServicos} serviço(s)
                        </div>
                      </td>
                      <td className="py-2.5 px-2">
                        <div className="flex flex-col gap-1">
                          <span
                            className={`inline-flex w-fit items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              d.kycStatus === "approved"
                                ? "bg-emerald-500/15 text-[#00E676]"
                                : d.kycStatus === "rejected"
                                  ? "bg-red-500/15 text-red-400"
                                  : "bg-amber-500/15 text-amber-300"
                            }`}
                          >
                            KYC: {d.kycStatus}
                          </span>
                          <span className={`text-[10px] ${d.isOnline ? "text-[#00E676]" : "text-zinc-500"}`}>
                            {d.isOnline ? "● Online" : "○ Offline"}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-2 font-mono text-zinc-200">
                        R$ {d.valorPorM2.toFixed(2).replace(".", ",")}
                      </td>
                      <td className="py-2.5 px-2">
                        <div className="text-zinc-300 truncate max-w-[200px]">
                          {d.bairros.length > 0 ? d.bairros.join(", ") : "Não informado"}
                        </div>
                        <div className="flex flex-wrap gap-1 mt-1">
                          {d.antecedentesVerificado && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/15 text-[#00E676] text-[10px] font-semibold">
                              <ShieldCheck size={10} /> Antecedentes
                            </span>
                          )}
                          {d.levaKitProprio && (
                            <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[10px] font-semibold">
                              Kit Próprio
                            </span>
                          )}
                          {d.atendePets && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[10px] font-semibold">
                              Pets
                            </span>
                          )}
                          {d.meiCnpj && (
                            <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 text-[10px] font-semibold">
                              MEI
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 pl-2 text-right font-mono text-zinc-200">
                        {d.rating > 0 ? `${d.rating.toFixed(1)} ★` : "Sem avaliações"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
