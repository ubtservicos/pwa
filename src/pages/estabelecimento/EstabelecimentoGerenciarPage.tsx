import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Bike,
  CreditCard,
  Eye,
  Loader2,
  Lock,
  LogOut,
  Pizza,
  Power,
  Save,
  ShieldCheck,
  Store,
  Truck,
  Users,
  Wine,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { clearAccessContextCache, useAccessContext } from "@/hooks/useAccessContext";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import {
  ASSOCIATION_ROLE_LABELS,
  getActiveEstablishmentMembership,
  type AccessContextData,
} from "@/lib/accessControl";
import { isPreLaunchAllowedEmail } from "@/lib/preLaunchAllowlist";
import { formatCategoryLabel, type EstablishmentRow } from "@/pages/admin/AdminEstabelecimentosPage";

interface ProviderOpsSummary {
  aceita_entrega: boolean;
  aceita_retirada: boolean;
  taxa_entrega: number;
  permite_meio_a_meio?: boolean;
  tamanhos_ativos?: string[];
}

interface TeamMemberSummary {
  id: string;
  role: string;
  ativo?: boolean;
}

export interface EstabelecimentoGerenciarPageProps {
  accessContextOverride?: AccessContextData | null;
}

export default function EstabelecimentoGerenciarPage({
  accessContextOverride,
}: EstabelecimentoGerenciarPageProps = {}) {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const user = useCurrentUser();
  const accessHook = useAccessContext();
  const accessCtx =
    accessContextOverride !== undefined ? accessContextOverride : accessHook.context;

  const effectiveEmail = accessCtx?.email || user?.email || null;
  const isSuperAdmin =
    accessCtx?.global_role === "super_admin" ||
    accessCtx?.global_role === "admin" ||
    isPreLaunchAllowedEmail(effectiveEmail);
  const myMembership = useMemo(
    () => getActiveEstablishmentMembership(accessCtx, id),
    [accessCtx, id],
  );
  const myRole = myMembership?.role ?? null;
  const effectiveRole = isSuperAdmin ? "gestao" : myRole || "prestador";

  // RBAC estrito de pagamento & operação:
  // - gestao e Super Admin: operação completa + pagamento editável
  // - gerencia: operação completa + pagamento SOMENTE visualização
  // - colaborador: turno operacional (modalidades + Mototaxista UBT) sem financeiro
  // - prestador: resumo simples do turno + Sair da conta (sem frete/controles/financeiro)
  const canEditFinancial = effectiveRole === "gestao";
  const canViewFinancial = effectiveRole === "gestao" || effectiveRole === "gerencia";
  const isPrestadorOnly = effectiveRole === "prestador";
  const canManageOps = effectiveRole === "gestao" || effectiveRole === "gerencia";
  const canDispatchMototaxi =
    effectiveRole === "gestao" ||
    effectiveRole === "gerencia" ||
    effectiveRole === "colaborador";

  const handleLogout = async () => {
    clearAccessContextCache();
    await supabase.auth.signOut().catch(() => {});
    navigate("/login", { replace: true });
  };

  const [establishment, setEstablishment] = useState<EstablishmentRow | null>(null);
  const [opsSummary, setOpsSummary] = useState<ProviderOpsSummary | null>(null);
  const [team, setTeam] = useState<TeamMemberSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingPix, setSavingPix] = useState(false);

  const [chavePix, setChavePix] = useState("");
  const [titularPix, setTitularPix] = useState("");

  const loadData = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const { data: estData, error: estErr } = await (supabase as any)
        .from("estabelecimentos")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (estErr) throw estErr;

      const est = (estData as EstablishmentRow | null) || null;
      setEstablishment(est);
      setChavePix(est?.chave_pix || "");
      setTitularPix(est?.titular_pix || "");

      const normCat = String(est?.categoria_principal || "").toLowerCase();
      const targetUid = est?.owner_user_id || user?.uid || null;

      const [opsRes, teamRes] = await Promise.all([
        targetUid && (normCat === "pizzas" || normCat === "pizza" || normCat === "pizzaria")
          ? (supabase as any)
              .from("prestador_pizza")
              .select("aceita_entrega, aceita_retirada, taxa_entrega, permite_meio_a_meio, tamanhos_ativos")
              .eq("user_id", targetUid)
              .maybeSingle()
          : targetUid && (normCat === "adegas" || normCat === "adega")
            ? (supabase as any)
                .from("prestador_adega")
                .select("aceita_entrega, aceita_retirada, taxa_entrega")
                .eq("user_id", targetUid)
                .maybeSingle()
            : Promise.resolve({ data: null, error: null }),
        (supabase as any)
          .from("estabelecimento_memberships")
          .select("id, role, ativo")
          .eq("estabelecimento_id", id)
          .eq("ativo", true),
      ]);

      setOpsSummary((opsRes?.data as ProviderOpsSummary | null) || null);
      setTeam(Array.isArray(teamRes?.data) ? (teamRes.data as TeamMemberSummary[]) : []);
    } catch (err: any) {
      toast.error(err?.message || "Erro ao carregar painel de gestão do estabelecimento.");
    } finally {
      setLoading(false);
    }
  }, [id, user?.uid]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!establishment || !canEditFinancial || savingPix) return;
    setSavingPix(true);
    try {
      const { data, error } = await (supabase as any).rpc("admin_update_establishment", {
        p_estabelecimento_id: establishment.id,
        p_patch: {
          chave_pix: chavePix.trim() || null,
          titular_pix: titularPix.trim() || null,
        },
      });
      if (error) throw error;
      if (data && typeof data === "object") {
        setEstablishment(data as EstablishmentRow);
      }
      toast.success("Dados de pagamento salvos com sucesso!");
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível salvar os dados de pagamento.");
    } finally {
      setSavingPix(false);
    }
  };

  const normCat = String(establishment?.categoria_principal || "").toLowerCase();
  const isPizza = normCat === "pizzas" || normCat === "pizza" || normCat === "pizzaria";
  const isAdega = normCat === "adegas" || normCat === "adega";

  return (
    <div
      data-testid="estabelecimento-gerenciar-page"
      className="min-h-dvh bg-[#09090B] text-white font-sans px-5 pt-5 pb-32 pb-[calc(8rem+env(safe-area-inset-bottom))]"
    >
      <div className="max-w-xl mx-auto space-y-5">
        <header className="space-y-1">
          <div className="flex items-center gap-2">
            <Store size={18} className="text-[#00E676]" />
            <h1 className="font-display text-xl font-extrabold text-white m-0">
              Gerenciar — {establishment?.nome_fantasia || "Estabelecimento"}
            </h1>
          </div>
          <p className="text-xs text-zinc-400 m-0">
            Controles operacionais exclusivos da sua loja ({formatCategoryLabel(establishment?.categoria_principal || "outro")}).
          </p>
        </header>

        {loading ? (
          <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-8 flex items-center justify-center gap-2 text-xs text-zinc-400">
            <Loader2 size={16} className="animate-spin text-[#00E676]" />
            <span>Carregando configurações do estabelecimento...</span>
          </div>
        ) : isPrestadorOnly ? (
          /* Visão enxuta exclusiva do cargo Operador/Prestador (sem controles de frete/loja nem financeiro) */
          <section
            data-testid="estab-gerenciar-prestador-summary"
            className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Store size={18} className="text-[#00E676]" />
                <h2 className="font-display text-sm font-extrabold text-white m-0">
                  Resumo do Turno
                </h2>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border ${
                  establishment?.aberto_para_pedidos
                    ? "bg-[#00E676]/15 text-[#00E676] border-[#00E676]/35"
                    : "bg-zinc-900 text-zinc-400 border-zinc-700"
                }`}
              >
                {establishment?.aberto_para_pedidos ? "Loja Aberta" : "Loja Fechada"}
              </span>
            </div>

            <div className="space-y-2 text-xs">
              <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between">
                <span className="text-zinc-400">Estabelecimento</span>
                <span className="text-white font-semibold">{establishment?.nome_fantasia || "—"}</span>
              </div>
              <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between">
                <span className="text-zinc-400">Seu Perfil</span>
                <span className="text-[#00E676] font-bold">Operador</span>
              </div>
              <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between">
                <span className="text-zinc-400">Conta</span>
                <span className="text-zinc-200 font-mono">{effectiveEmail || "—"}</span>
              </div>
            </div>

            <button
              type="button"
              data-testid="estab-gerenciar-logout-btn"
              onClick={() => void handleLogout()}
              className="w-full h-10 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-bold text-zinc-200 inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogOut size={15} />
              <span>Sair da conta</span>
            </button>
          </section>
        ) : (
          <>
            {/* Resumo Operacional do Estabelecimento */}
            <section
              data-testid="estab-gerenciar-ops-card"
              className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {isPizza ? (
                    <Pizza size={18} className="text-[#00E676]" />
                  ) : isAdega ? (
                    <Wine size={18} className="text-[#00E676]" />
                  ) : (
                    <Store size={18} className="text-[#00E676]" />
                  )}
                  <h2 className="font-display text-sm font-extrabold text-white m-0">
                    Operação da Loja
                  </h2>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border ${
                    establishment?.aberto_para_pedidos
                      ? "bg-[#00E676]/15 text-[#00E676] border-[#00E676]/35"
                      : "bg-zinc-900 text-zinc-400 border-zinc-700"
                  }`}
                >
                  <Power size={10} className="inline mr-1" />
                  {establishment?.aberto_para_pedidos ? "Aberto" : "Fechado"}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3">
                  <span className="text-[10px] font-bold uppercase text-zinc-500 block">
                    Modalidades
                  </span>
                  <span className="text-white font-semibold mt-1 block">
                    {opsSummary
                      ? [
                          opsSummary.aceita_entrega && "Entrega",
                          opsSummary.aceita_retirada && "Retirada",
                        ]
                          .filter(Boolean)
                          .join(" · ") || "Configurar no painel"
                      : "Entrega · Retirada"}
                  </span>
                </div>
                {canManageOps && (
                  <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3">
                    <span className="text-[10px] font-bold uppercase text-zinc-500 block">
                      Taxa de Entrega
                    </span>
                    <span className="text-[#00E676] font-extrabold mt-1 block">
                      R$ {Number(opsSummary?.taxa_entrega || 0).toFixed(2).replace(".", ",")}
                    </span>
                  </div>
                )}
              </div>

              {isPizza && opsSummary && (
                <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-zinc-400">
                    Meio a Meio:{" "}
                    <strong className="text-white">
                      {opsSummary.permite_meio_a_meio !== false ? "Ativo" : "Desativado"}
                    </strong>
                  </span>
                  <span className="text-zinc-400">
                    Tamanhos:{" "}
                    <strong className="text-white">
                      {(opsSummary.tamanhos_ativos || ["broto", "media", "grande", "familia"]).join(", ")}
                    </strong>
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                {canDispatchMototaxi && (
                  <button
                    type="button"
                    data-testid="estab-gerenciar-call-mototaxi"
                    onClick={() => navigate("/app/mototaxi?mode=entrega")}
                    className="h-10 px-4 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Bike size={15} />
                    <span>Chamar Mototaxista UBT</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => navigate(`/app/estabelecimento/${id}/cardapio`)}
                  className="h-10 px-4 rounded-xl bg-[#09090B] hover:bg-zinc-900 border border-zinc-700 text-xs font-bold text-white inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Truck size={15} className="text-[#00E676]" />
                  <span>Abrir Cardápio da Loja</span>
                </button>
              </div>
            </section>

            {/* Equipe Vinculada */}
            <section className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Users size={16} className="text-[#00E676]" />
                  <h2 className="font-display text-sm font-extrabold text-white m-0">
                    Equipe Vinculada
                  </h2>
                </div>
                <span className="text-xs font-mono font-bold text-[#00E676]">
                  {team.length} ativo(s)
                </span>
              </div>
              <p className="text-xs text-zinc-400 m-0">
                {team.length > 0
                  ? `Perfis ativos: ${Array.from(
                      new Set(team.map((m) => ASSOCIATION_ROLE_LABELS[m.role as keyof typeof ASSOCIATION_ROLE_LABELS] || m.role)),
                    ).join(", ")}.`
                  : "Gerencie gestores, gerentes e colaboradores na aba Colaboradores do Admin do Estabelecimento."}
              </p>
            </section>

            {/* Dados de Pagamento & Recebimento — RBAC Estrito */}
            {canViewFinancial && (
              <section
                data-testid="estab-gerenciar-payment-section"
                className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <CreditCard size={17} className="text-[#00E676]" />
                    <h2 className="font-display text-sm font-extrabold text-white m-0">
                      Dados de Pagamento &amp; Recebimento
                    </h2>
                  </div>
                  {canEditFinancial ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#00E676]/15 border border-[#00E676]/35 text-[10px] font-bold text-[#00E676]">
                      <ShieldCheck size={11} />
                      <span>Gestão · Edição Liberada</span>
                    </span>
                  ) : (
                    <span
                      data-testid="estab-gerenciar-payment-readonly-badge"
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/35 text-[10px] font-bold text-amber-300"
                    >
                      <Eye size={11} />
                      <span>Somente visualização · Exclusivo do Gestor</span>
                    </span>
                  )}
                </div>

                {canEditFinancial ? (
                  <form onSubmit={handleSavePayment} className="space-y-3">
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold uppercase text-zinc-400">
                        Chave Pix do Estabelecimento
                      </label>
                      <input
                        type="text"
                        data-testid="estab-gerenciar-pix-input"
                        value={chavePix}
                        onChange={(e) => setChavePix(e.target.value)}
                        placeholder="CNPJ, e-mail, telefone ou chave aleatória"
                        className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold uppercase text-zinc-400">
                        Titular da Chave Pix
                      </label>
                      <input
                        type="text"
                        data-testid="estab-gerenciar-titular-pix-input"
                        value={titularPix}
                        onChange={(e) => setTitularPix(e.target.value)}
                        placeholder="Razão Social ou Nome Fantasia"
                        className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none"
                      />
                    </div>
                    <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between text-xs">
                      <span className="text-zinc-400">Conta Mercado Pago</span>
                      <span
                        className={
                          establishment?.mp_connected
                            ? "text-[#00E676] font-bold"
                            : "text-amber-300 font-semibold"
                        }
                      >
                        {establishment?.mp_connected
                          ? `Vinculada${establishment.mp_user_id ? ` · ID ${establishment.mp_user_id}` : ""}`
                          : "Não vinculada"}
                      </span>
                    </div>
                    <button
                      type="submit"
                      data-testid="estab-gerenciar-save-payment-btn"
                      disabled={savingPix}
                      className="h-10 px-4 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      {savingPix ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                      <span>Salvar Dados de Pagamento</span>
                    </button>
                  </form>
                ) : (
                  <div className="space-y-2.5 text-xs">
                    <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between gap-2">
                      <span className="text-zinc-400">Chave Pix</span>
                      <span className="font-mono text-white font-semibold">
                        {establishment?.chave_pix || "Não informada"}
                      </span>
                    </div>
                    <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between gap-2">
                      <span className="text-zinc-400">Titular Pix</span>
                      <span className="text-white font-semibold">
                        {establishment?.titular_pix || "—"}
                      </span>
                    </div>
                    <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between gap-2">
                      <span className="text-zinc-400">Mercado Pago</span>
                      <span className="text-zinc-200 font-semibold">
                        {establishment?.mp_connected ? "Vinculada" : "Não vinculada"}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-amber-300/90 pt-1">
                      <Lock size={13} />
                      <span>
                        Apenas o Gestor do estabelecimento pode alterar chave Pix, Mercado Pago ou senha.
                      </span>
                    </div>
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
