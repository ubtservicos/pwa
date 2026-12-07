import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Database,
  Dumbbell,
  Flag,
  RefreshCw,
  ShieldCheck,
  Users,
  Wine,
  Wrench,
  Pizza,
  Palette,
  PawPrint,
  HeartHandshake,
  ArrowRight,
  Lock,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAssociationPermissions } from "@/hooks/useAssociationPermissions";
import { useVerticalFlags } from "@/hooks/useVerticalFlags";
import type { AssociationCategory } from "@/lib/accessControl";

export type NewVerticalCategory =
  | "adegas"
  | "arte_cultura"
  | "pizzas"
  | "pets"
  | "casa_reparos"
  | "esportes_bem_estar";
export type NewVerticalProviderTable =
  | "prestador_adega"
  | "arte_cultura_organizacoes"
  | "prestador_pizza"
  | "prestador_pet"
  | "prestador_casa_reparos"
  | "prestador_esportes_bem_estar";

export interface AdminVerticalScaffoldDashboardProps {
  categoria: NewVerticalCategory;
  title: string;
  subtitle: string;
  providerTable: NewVerticalProviderTable;
  collaboratorsPath: string;
  isLiveInApp?: boolean;
  isSocialNonProfit?: boolean;
  ordersTable?: "adega_pedidos" | "pizza_pedidos" | "arte_cultura_doacoes";
}

interface VerticalKpis {
  totalProviders: number;
  approvedKyc: number;
  pendingKyc: number;
  activeMembers: number;
  linkedAssociations: number;
  totalOrders: number;
  totalDonated: number;
  publishedEvents: number;
  openReports: number;
}

const INITIAL_KPIS: VerticalKpis = {
  totalProviders: 0,
  approvedKyc: 0,
  pendingKyc: 0,
  activeMembers: 0,
  linkedAssociations: 0,
  totalOrders: 0,
  totalDonated: 0,
  publishedEvents: 0,
  openReports: 0,
};

function getCategoryIcon(categoria: NewVerticalCategory) {
  if (categoria === "adegas") return Wine;
  if (categoria === "arte_cultura") return Palette;
  if (categoria === "pizzas") return Pizza;
  if (categoria === "pets") return PawPrint;
  if (categoria === "casa_reparos") return Wrench;
  return Dumbbell;
}

export default function AdminVerticalScaffoldDashboardPage({
  categoria,
  title,
  subtitle,
  providerTable,
  collaboratorsPath,
  isLiveInApp = false,
  isSocialNonProfit = false,
  ordersTable,
}: AdminVerticalScaffoldDashboardProps) {
  const navigate = useNavigate();
  const perms = useAssociationPermissions(categoria as AssociationCategory);
  const { isVerticalActive, hasFlagOverride } = useVerticalFlags();
  const effectiveLiveInApp = hasFlagOverride(categoria)
    ? isVerticalActive(categoria)
    : isLiveInApp;
  const [kpis, setKpis] = useState<VerticalKpis>(INITIAL_KPIS);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string>("");

  const Icon = getCategoryIcon(categoria);

  const loadKpis = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [providersRes, membershipsRes, associationsRes, ordersRes, arteEventsRes, arteReportsRes] = await Promise.all([
        supabase.from(providerTable).select("id, kyc_status, ativo"),
        supabase
          .from("association_memberships")
          .select("id, role, associacao_id")
          .eq("categoria", categoria)
          .eq("is_active", true),
        supabase.from("associations").select("id, categoria").eq("categoria", categoria),
        ordersTable === "arte_cultura_doacoes"
          ? supabase.from("arte_cultura_doacoes").select("id, valor_doacao, payment_status")
          : ordersTable
          ? supabase.from(ordersTable).select("id")
          : Promise.resolve({ data: [], error: null }),
        categoria === "arte_cultura"
          ? supabase.from("arte_cultura_eventos").select("id, status")
          : Promise.resolve({ data: [], error: null }),
        categoria === "arte_cultura"
          ? supabase.from("arte_cultura_denuncias").select("id, status")
          : Promise.resolve({ data: [], error: null }),
      ]);

      if (providersRes.error) {
        console.warn(`[AdminVerticalScaffold] Erro ao consultar ${providerTable}:`, providersRes.error);
      }

      const providerRows = Array.isArray(providersRes.data) ? providersRes.data : [];
      const memberRows = Array.isArray(membershipsRes.data) ? membershipsRes.data : [];
      const assocRows = Array.isArray(associationsRes.data) ? associationsRes.data : [];
      const orderRows = Array.isArray(ordersRes.data) ? ordersRes.data : [];
      const eventRows = Array.isArray(arteEventsRes.data) ? arteEventsRes.data : [];
      const reportRows = Array.isArray(arteReportsRes.data) ? arteReportsRes.data : [];

      const approvedKyc = providerRows.filter(
        (r: any) => String(r?.kyc_status || "").toLowerCase() === "approved",
      ).length;
      const pendingKyc = providerRows.filter(
        (r: any) => String(r?.kyc_status || "").toLowerCase() === "pending",
      ).length;

      const totalDonated =
        ordersTable === "arte_cultura_doacoes"
          ? orderRows
              .filter((r: any) => String(r?.payment_status || "") === "paid")
              .reduce((acc: number, r: any) => acc + Number(r?.valor_doacao || 0), 0)
          : 0;

      const publishedEvents = eventRows.filter(
        (r: any) => String(r?.status || "").toLowerCase() === "published",
      ).length;
      const openReports = reportRows.filter(
        (r: any) => String(r?.status || "").toLowerCase() === "open",
      ).length;

      setKpis({
        totalProviders: providerRows.length,
        approvedKyc,
        pendingKyc,
        activeMembers: memberRows.length,
        linkedAssociations: assocRows.length,
        totalOrders: orderRows.length,
        totalDonated,
        publishedEvents,
        openReports,
      });
      setLastUpdated(new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }));
    } catch (err: any) {
      console.error(`[AdminVerticalScaffold] Falha ao carregar KPIs (${categoria}):`, err);
      setErrorMsg(err?.message || "Não foi possível carregar os indicadores desta vertical.");
    } finally {
      setLoading(false);
    }
  }, [providerTable, categoria, ordersTable]);

  useEffect(() => {
    void loadKpis();
  }, [loadKpis]);

  return (
    <div
      data-testid={`admin-vertical-scaffold-${categoria}`}
      className="min-h-full bg-[#09090B] text-white font-sans p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto"
    >
      {/* Header Dark Gamer/Bet */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[#09090B] border border-[#00E676]/35 flex items-center justify-center text-[#00E676] shrink-0">
            <Icon size={24} />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-sans text-xl font-bold text-white m-0">{title}</h1>
              {effectiveLiveInApp ? (
                <span
                  data-testid={`vertical-live-badge-${categoria}`}
                  className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-[#00E676]/15 text-[#00E676] border border-[#00E676]/35"
                >
                  ATIVA NO APP
                </span>
              ) : (
                <span
                  data-testid={`vertical-soon-badge-${categoria}`}
                  className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-amber-500/15 text-amber-300 border border-amber-500/35"
                >
                  EM BREVE NO APP
                </span>
              )}
              {isSocialNonProfit && (
                <span
                  data-testid={`vertical-social-badge-${categoria}`}
                  className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-[#00E676] text-[#09090B] inline-flex items-center gap-1"
                >
                  <HeartHandshake size={11} />
                  Zero intermediação financeira UBT · 0% Taxa
                </span>
              )}
              {perms.isReadOnlyCollaborator && (
                <span
                  data-testid={`vertical-readonly-badge-${categoria}`}
                  className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-zinc-800 text-zinc-300 border border-zinc-700"
                >
                  Modo Somente Leitura
                </span>
              )}
            </div>
            <p className="text-xs text-zinc-400 mt-1 m-0">{subtitle}</p>
            {lastUpdated && (
              <p className="text-[11px] font-mono text-zinc-500 mt-1 m-0">
                Sincronizado com Supabase às {lastUpdated}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            data-testid={`vertical-refresh-btn-${categoria}`}
            onClick={() => void loadKpis()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#09090B] hover:bg-zinc-900 border border-zinc-800 hover:border-[#00E676]/40 text-xs font-bold text-zinc-200 cursor-pointer disabled:opacity-50 transition-colors"
          >
            <RefreshCw size={14} className={loading ? "animate-spin text-[#00E676]" : "text-[#00E676]"} />
            <span>Atualizar</span>
          </button>

          <button
            type="button"
            data-testid={`vertical-goto-collaborators-${categoria}`}
            onClick={() => navigate(collaboratorsPath)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] text-xs font-extrabold border-0 cursor-pointer transition-colors"
          >
            <Users size={14} />
            <span>Gerenciar Colaboradores</span>
            <ArrowRight size={14} />
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl px-4 py-3 bg-rose-500/10 border border-rose-500/35 text-xs text-rose-300">
          {errorMsg}
        </div>
      )}

      {/* 4 Cards de KPIs Reais do Banco (Zero Mocks) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div
          data-testid={`kpi-total-providers-${categoria}`}
          className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 flex items-center justify-between"
        >
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 m-0">
              {categoria === "arte_cultura" ? "Troupes Cadastradas" : "Total de Prestadores"}
            </p>
            <p className="text-3xl font-extrabold text-white mt-1.5 mb-0 font-mono">
              {loading ? "—" : kpis.totalProviders}
            </p>
            <p className="text-[11px] text-zinc-500 mt-1 m-0">{providerTable}</p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-[#09090B] border border-zinc-800 flex items-center justify-center text-[#00E676]">
            <Icon size={20} />
          </div>
        </div>

        <div
          data-testid={`kpi-approved-kyc-${categoria}`}
          className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 flex items-center justify-between"
        >
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 m-0">
              KYC Aprovado
            </p>
            <p className="text-3xl font-extrabold text-[#00E676] mt-1.5 mb-0 font-mono">
              {loading ? "—" : kpis.approvedKyc}
            </p>
            <p className="text-[11px] text-zinc-500 mt-1 m-0">Aptos para ativação</p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-[#09090B] border border-[#00E676]/25 flex items-center justify-center text-[#00E676]">
            <CheckCircle2 size={20} />
          </div>
        </div>

        <div
          data-testid={`kpi-pending-kyc-${categoria}`}
          className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 flex items-center justify-between"
        >
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 m-0">
              KYC Pendente
            </p>
            <p className="text-3xl font-extrabold text-amber-300 mt-1.5 mb-0 font-mono">
              {loading ? "—" : kpis.pendingKyc}
            </p>
            <p className="text-[11px] text-zinc-500 mt-1 m-0">Aguardando revisão</p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-[#09090B] border border-amber-500/25 flex items-center justify-center text-amber-300">
            <Clock size={20} />
          </div>
        </div>

        <div
          data-testid={`kpi-members-assocs-${categoria}`}
          className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 flex items-center justify-between"
        >
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 m-0">
              Equipe &amp; Associações
            </p>
            <p className="text-3xl font-extrabold text-white mt-1.5 mb-0 font-mono">
              {loading ? "—" : kpis.activeMembers}
            </p>
            <p className="text-[11px] text-zinc-400 mt-1 m-0">
              {loading
                ? "Carregando..."
                : `${kpis.activeMembers} ${kpis.activeMembers === 1 ? "membro ativo" : "membros ativos"} · ${kpis.linkedAssociations} ${kpis.linkedAssociations === 1 ? "associação" : "associações"}`}
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-[#09090B] border border-zinc-800 flex items-center justify-center text-sky-400">
            <Building2 size={20} />
          </div>
        </div>
      </div>

      {/* KPIs Específicos de Arte & Cultura (Eventos Publicados & Denúncias Antifraude) */}
      {categoria === "arte_cultura" && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div
            data-testid="kpi-published-events-arte_cultura"
            className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 flex items-center justify-between"
          >
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 m-0">
                Eventos Publicados
              </p>
              <p className="text-3xl font-extrabold text-[#00E676] mt-1.5 mb-0 font-mono">
                {loading ? "—" : kpis.publishedEvents}
              </p>
              <p className="text-[11px] text-zinc-500 mt-1 m-0">arte_cultura_eventos (status published)</p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-[#09090B] border border-[#00E676]/25 flex items-center justify-center text-[#00E676]">
              <Calendar size={20} />
            </div>
          </div>

          <div
            data-testid="kpi-open-reports-arte_cultura"
            className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 flex items-center justify-between"
          >
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 m-0">
                Denúncias em Aberto
              </p>
              <p className="text-3xl font-extrabold text-rose-400 mt-1.5 mb-0 font-mono">
                {loading ? "—" : kpis.openReports}
              </p>
              <p className="text-[11px] text-zinc-500 mt-1 m-0">arte_cultura_denuncias (status open)</p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-[#09090B] border border-rose-500/25 flex items-center justify-center text-rose-400">
              <Flag size={20} />
            </div>
          </div>
        </div>
      )}

      {/* Painel de Prontidão Operacional */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck size={18} className="text-[#00E676]" />
            <h2 className="font-sans text-sm font-bold text-white m-0">
              Prontidão Operacional &amp; Estrutura no Banco
            </h2>
          </div>
          <span className="text-[11px] font-mono text-[#00E676] font-bold">
            Slug: {categoria}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-4 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-bold text-white">
              <Database size={14} className="text-[#00E676]" />
              <span>Tabela &amp; RLS Ativas</span>
            </div>
            <p className="text-xs text-zinc-400 m-0 leading-relaxed">
              <code className="text-[#00E676]">public.{providerTable}</code> criada com isolamento RLS e trava anti-autoaprovação de KYC.
            </p>
          </div>

          <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-4 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-bold text-white">
              <Users size={14} className="text-[#00E676]" />
              <span>Sync Automático de Colaboradores</span>
            </div>
            <p className="text-xs text-zinc-400 m-0 leading-relaxed">
              Todo prestador cadastrado é persistido automaticamente em{" "}
              <code className="text-zinc-200">association_memberships</code> nos 4 papéis unificados (Gestão, Gerência, Colaborador, Prestador).
            </p>
          </div>

          <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-4 space-y-1.5">
            {isLiveInApp && categoria === "arte_cultura" ? (
              <>
                <div className="flex items-center gap-2 text-xs font-bold text-[#00E676]">
                  <HeartHandshake size={14} className="text-[#00E676]" />
                  <span>Ativa no App · Zero intermediação financeira UBT</span>
                </div>
                <p className="text-xs text-zinc-400 m-0 leading-relaxed">
                  Agenda cultural pública liberada em Produção e Homologação sem checkout nem cobrança UBT ·{" "}
                  <strong className="text-[#00E676] font-mono">{loading ? "—" : kpis.publishedEvents}</strong>{" "}
                  evento(s) publicado(s) ·{" "}
                  <strong className="text-rose-300 font-mono">{loading ? "—" : kpis.openReports}</strong>{" "}
                  denúncia(s) em aberto.
                </p>
              </>
            ) : isLiveInApp ? (
              <>
                <div className="flex items-center gap-2 text-xs font-bold text-white">
                  <CheckCircle2 size={14} className="text-[#00E676]" />
                  <span>Ativa no App Público</span>
                </div>
                <p className="text-xs text-zinc-400 m-0 leading-relaxed">
                  Operação oficial liberada em Produção e Homologação
                  {ordersTable
                    ? ` · ${loading ? "—" : kpis.totalOrders} ${kpis.totalOrders === 1 ? "pedido registrado" : "pedidos registrados"} em ${ordersTable}.`
                    : "."}
                </p>
              </>
            ) : isSocialNonProfit ? (
              <>
                <div className="flex items-center gap-2 text-xs font-bold text-[#00E676]">
                  <HeartHandshake size={14} className="text-[#00E676]" />
                  <span>Responsabilidade Social · 0% Taxa UBT</span>
                </div>
                <p className="text-xs text-zinc-400 m-0 leading-relaxed">
                  Doação direta ao CNPJ do evento cultural/arte (sem lucro UBT). Total doado:{" "}
                  <strong className="text-[#00E676] font-mono">
                    {loading
                      ? "—"
                      : `R$ ${kpis.totalDonated.toFixed(2).replace(".", ",")}`}
                  </strong>{" "}
                  ({loading ? "—" : kpis.totalOrders}{" "}
                  {kpis.totalOrders === 1 ? "doação" : "doações"}). Mantida como{" "}
                  <strong className="text-amber-300">Em breve</strong> no App.
                </p>
              </>
            ) : (
              <>
                <div className="flex items-center gap-2 text-xs font-bold text-white">
                  <Lock size={14} className="text-amber-300" />
                  <span>Bloqueio no App Público</span>
                </div>
                <p className="text-xs text-zinc-400 m-0 leading-relaxed">
                  Mantida como <strong className="text-amber-300">Em breve</strong> na vitrine do App público até a ativação oficial da vertical.
                </p>
              </>
            )}
          </div>
        </div>

        <div className="pt-2 flex justify-end">
          <button
            type="button"
            onClick={() => navigate(collaboratorsPath)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#18181B] hover:bg-zinc-800 border border-zinc-700 hover:border-[#00E676]/50 text-xs font-bold text-[#00E676] cursor-pointer transition-colors"
          >
            <Users size={14} />
            <span>Abrir Gestão de Colaboradores de {title}</span>
            <ArrowRight size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
