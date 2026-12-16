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
import { HmlHeaderAvatarButton } from "@/components/hml/HmlHeaderAvatarButton";
import { clearAccessContextCache, useAccessContext } from "@/hooks/useAccessContext";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import {
  getActiveEstablishmentMembership,
  getEstablishmentRoleLabel,
  type AccessContextData,
} from "@/lib/accessControl";
import { isPreLaunchAllowedEmail } from "@/lib/preLaunchAllowlist";
import { PIZZA_TAMANHOS, type PizzaTamanhoKey } from "@/lib/pizzasCatalog";
import { formatCategoryLabel, type EstablishmentRow } from "@/pages/admin/AdminEstabelecimentosPage";

interface ProviderOpsSummary {
  aceita_entrega: boolean;
  aceita_retirada: boolean;
  taxa_entrega: number;
  permite_meio_a_meio?: boolean;
  tamanhos_ativos?: PizzaTamanhoKey[];
  tempo_medio_preparo_min?: number;
}

interface TeamMemberSummary {
  id: string;
  role: string;
  ativo?: boolean;
}

interface PaidOrderEntry {
  id: string;
  total: number;
  subtotal?: number | null;
  taxa_entrega?: number | null;
  payment_method?: string | null;
  status?: string | null;
  created_at: string;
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
  // - colaborador: switches Entrega e Retirada no balcão editáveis (sem frete/meio-a-meio/tamanhos/financeiro)
  // - prestador (Entregador): resumo simples do turno + Sair da conta (sem frete/controles/financeiro)
  const canEditFinancial = effectiveRole === "gestao";
  const canViewFinancial = effectiveRole === "gestao" || effectiveRole === "gerencia";
  const isPrestadorOnly = effectiveRole === "prestador";
  const canManageOps = effectiveRole === "gestao" || effectiveRole === "gerencia";
  const canEditModalitiesOnly = effectiveRole === "colaborador";

  const handleLogout = async () => {
    clearAccessContextCache();
    await supabase.auth.signOut().catch(() => {});
    navigate("/login", { replace: true });
  };

  const [establishment, setEstablishment] = useState<EstablishmentRow | null>(null);
  const [opsSummary, setOpsSummary] = useState<ProviderOpsSummary | null>(null);
  const [team, setTeam] = useState<TeamMemberSummary[]>([]);
  const [paidEntries, setPaidEntries] = useState<PaidOrderEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingOps, setSavingOps] = useState(false);
  const [savingPix, setSavingPix] = useState(false);

  // Estados editáveis de Operação (gestao e gerencia)
  const [fazEntrega, setFazEntrega] = useState(true);
  const [fazRetirada, setFazRetirada] = useState(true);
  const [taxaEntrega, setTaxaEntrega] = useState("0,00");
  const [aceitaMeioAMeio, setAceitaMeioAMeio] = useState(true);
  const [tamanhosAtivos, setTamanhosAtivos] = useState<PizzaTamanhoKey[]>([
    "broto",
    "media",
    "grande",
    "familia",
  ]);
  const [tempoPreparoMin, setTempoPreparoMin] = useState("40");

  const [chavePix, setChavePix] = useState("");
  const [titularPix, setTitularPix] = useState("");

  const hydrateOpsForm = useCallback((ops: ProviderOpsSummary | null) => {
    setFazEntrega(ops?.aceita_entrega !== false);
    setFazRetirada(ops?.aceita_retirada !== false);
    setTaxaEntrega(Number(ops?.taxa_entrega || 0).toFixed(2).replace(".", ","));
    setAceitaMeioAMeio(ops?.permite_meio_a_meio !== false);
    const validSizes =
      Array.isArray(ops?.tamanhos_ativos) && ops.tamanhos_ativos.length > 0
        ? (ops.tamanhos_ativos as PizzaTamanhoKey[]).filter((s) =>
            (["broto", "media", "grande", "familia"] as PizzaTamanhoKey[]).includes(s),
          )
        : (["broto", "media", "grande", "familia"] as PizzaTamanhoKey[]);
    setTamanhosAtivos(validSizes.length > 0 ? validSizes : ["grande"]);
    setTempoPreparoMin(String(Number(ops?.tempo_medio_preparo_min || 40)));
  }, []);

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
      let targetUid = est?.owner_user_id || user?.uid || null;

      if (
        est?.id &&
        ["pizzas", "pizza", "pizzaria", "adegas", "adega"].includes(normCat)
      ) {
        try {
          const { data: prov } = await (supabase as any).rpc(
            "ensure_establishment_operational_profile",
            { p_estabelecimento_id: est.id },
          );
          if (prov && typeof prov === "object" && prov.provider_user_id) {
            targetUid = String(prov.provider_user_id);
          }
        } catch {
          // fallback silencioso em ambientes/testes
        }
      }

      const ordersTable =
        normCat === "pizzas" || normCat === "pizza" || normCat === "pizzaria"
          ? "pizza_pedidos"
          : normCat === "adegas" || normCat === "adega"
            ? "adega_pedidos"
            : null;

      const [opsRes, teamRes, paidOrdersRes] = await Promise.all([
        targetUid && (normCat === "pizzas" || normCat === "pizza" || normCat === "pizzaria")
          ? (supabase as any)
              .from("prestador_pizza")
              .select(
                "aceita_entrega, aceita_retirada, taxa_entrega, permite_meio_a_meio, tamanhos_ativos, tempo_medio_preparo_min",
              )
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
        targetUid && ordersTable && canViewFinancial
          ? Promise.resolve(
              (supabase as any)
                .from(ordersTable)
                .select("id, total, subtotal, taxa_entrega, payment_method, status, created_at")
                .eq("prestador_id", targetUid)
                .eq("payment_status", "paid")
                .order("created_at", { ascending: false })
                .limit(20),
            ).catch(() => ({ data: [], error: null }))
          : Promise.resolve({ data: [], error: null }),
      ]);

      const loadedOps = (opsRes?.data as ProviderOpsSummary | null) || null;
      setOpsSummary(loadedOps);
      hydrateOpsForm(loadedOps);
      setTeam(Array.isArray(teamRes?.data) ? (teamRes.data as TeamMemberSummary[]) : []);
      setPaidEntries(
        Array.isArray(paidOrdersRes?.data)
          ? (paidOrdersRes.data as PaidOrderEntry[]).filter(
              (o) => String(o.status || "").toLowerCase() !== "cancelled",
            )
          : [],
      );
    } catch (err: any) {
      toast.error(err?.message || "Erro ao carregar painel de gestão do estabelecimento.");
    } finally {
      setLoading(false);
    }
  }, [id, user?.uid, hydrateOpsForm, canViewFinancial]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleToggleSize = (size: PizzaTamanhoKey) => {
    setTamanhosAtivos((prev) => {
      if (prev.includes(size)) {
        if (prev.length <= 1) {
          toast.error("Mantenha pelo menos 1 tamanho ativo no cardápio.");
          return prev;
        }
        return prev.filter((s) => s !== size);
      }
      const next = [...prev, size];
      return PIZZA_TAMANHOS.map((t) => t.key).filter((k) => next.includes(k));
    });
  };

  const handleSaveOpsConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!establishment || (!canManageOps && !canEditModalitiesOnly) || savingOps) return;

    const payload: Record<string, any> = {
      faz_entrega: fazEntrega,
      faz_retirada: fazRetirada,
    };

    if (canManageOps) {
      const parsedTaxa = Number(taxaEntrega.replace(",", ".").trim() || "0");
      if (!Number.isFinite(parsedTaxa) || parsedTaxa < 0) {
        toast.error("Informe uma taxa de entrega válida (maior ou igual a R$ 0,00).");
        return;
      }
      payload.taxa_entrega = Number(parsedTaxa.toFixed(2));

      const normCat = String(establishment.categoria_principal || "").toLowerCase();
      const isPizzaCat = normCat === "pizzas" || normCat === "pizza" || normCat === "pizzaria";
      if (isPizzaCat) {
        payload.aceita_meio_a_meio = aceitaMeioAMeio;
        payload.tamanhos_ativos = tamanhosAtivos;
        const parsedPrep = Number(tempoPreparoMin.trim() || "40");
        if (Number.isFinite(parsedPrep) && parsedPrep >= 5) {
          payload.tempo_preparo_min = Math.round(parsedPrep);
        }
      }
    }

    setSavingOps(true);
    try {
      const { data, error } = await (supabase as any).rpc(
        "establishment_update_operational_config",
        {
          p_estabelecimento_id: establishment.id,
          p_config: payload,
        },
      );
      if (error) throw error;
      const updatedCfg = (data as any)?.config as ProviderOpsSummary | undefined;
      if (updatedCfg) {
        setOpsSummary(updatedCfg);
        hydrateOpsForm(updatedCfg);
      } else {
        setOpsSummary((prev) => ({
          aceita_entrega: fazEntrega,
          aceita_retirada: fazRetirada,
          taxa_entrega: canManageOps ? Number(payload.taxa_entrega ?? 0) : Number(prev?.taxa_entrega ?? 0),
          permite_meio_a_meio: canManageOps ? aceitaMeioAMeio : prev?.permite_meio_a_meio,
          tamanhos_ativos: canManageOps ? tamanhosAtivos : prev?.tamanhos_ativos,
        }));
      }
      toast.success(
        canManageOps
          ? "Configurações operacionais salvas com sucesso!"
          : "Modalidades de atendimento salvas com sucesso!",
      );
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível salvar as configurações operacionais.");
    } finally {
      setSavingOps(false);
    }
  };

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
      className="min-h-dvh bg-[#09090B] text-white font-sans px-5 pt-12 pt-[calc(3rem+env(safe-area-inset-top))] pb-32 pb-[calc(8rem+env(safe-area-inset-bottom))]"
    >
      <div className="max-w-xl mx-auto space-y-5">
        <header className="flex items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <Store size={18} className="text-[#00E676] shrink-0" />
              <h1 className="font-display text-xl font-extrabold text-white m-0 truncate">
                Gerenciar — {establishment?.nome_fantasia || "Estabelecimento"}
              </h1>
            </div>
            <p className="text-xs text-zinc-400 m-0">
              Controles operacionais exclusivos da sua loja ({formatCategoryLabel(establishment?.categoria_principal || "outro")}).
            </p>
          </div>
          <HmlHeaderAvatarButton />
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
                <span className="text-[#00E676] font-bold" data-testid="estab-gerenciar-prestador-role">
                  {getEstablishmentRoleLabel(effectiveRole, establishment?.categoria_principal)}
                </span>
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

              {canManageOps ? (
                <form
                  onSubmit={handleSaveOpsConfig}
                  data-testid="estab-gerenciar-ops-form"
                  className="space-y-4"
                >
                  {/* Modalidades de Atendimento */}
                  <div className="space-y-2.5">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 block">
                      Modalidades de Atendimento
                    </span>

                    <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-bold text-white m-0">Entrega</p>
                        <p className="text-[11px] text-zinc-400 m-0">
                          Aceitar pedidos com entrega no endereço do cliente
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={fazEntrega}
                        aria-label="Entrega"
                        data-testid="estab-gerenciar-switch-entrega"
                        onClick={() => setFazEntrega((v) => !v)}
                        className={`relative inline-flex h-7 w-12 items-center rounded-full border transition-colors cursor-pointer shrink-0 ${
                          fazEntrega
                            ? "bg-[#00E676] border-[#00E676]"
                            : "bg-zinc-800 border-zinc-700"
                        }`}
                      >
                        <span
                          className={`inline-block h-5 w-5 transform rounded-full transition-transform ${
                            fazEntrega
                              ? "translate-x-6 bg-[#09090B]"
                              : "translate-x-1 bg-zinc-300"
                          }`}
                        />
                      </button>
                    </div>

                    <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-bold text-white m-0">Retirada no balcão</p>
                        <p className="text-[11px] text-zinc-400 m-0">
                          Permitir que o cliente retire o pedido na loja
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={fazRetirada}
                        aria-label="Retirada no balcão"
                        data-testid="estab-gerenciar-switch-retirada"
                        onClick={() => setFazRetirada((v) => !v)}
                        className={`relative inline-flex h-7 w-12 items-center rounded-full border transition-colors cursor-pointer shrink-0 ${
                          fazRetirada
                            ? "bg-[#00E676] border-[#00E676]"
                            : "bg-zinc-800 border-zinc-700"
                        }`}
                      >
                        <span
                          className={`inline-block h-5 w-5 transform rounded-full transition-transform ${
                            fazRetirada
                              ? "translate-x-6 bg-[#09090B]"
                              : "translate-x-1 bg-zinc-300"
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {/* Taxa de Entrega (Frete) quando Entrega estiver ativa */}
                  {fazEntrega && (
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold uppercase text-zinc-400">
                        Taxa de Entrega (Frete em R$)
                      </label>
                      <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono text-zinc-500">
                          R$
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          data-testid="estab-gerenciar-taxa-entrega-input"
                          value={taxaEntrega}
                          onChange={(e) => setTaxaEntrega(e.target.value)}
                          placeholder="0,00"
                          className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs font-mono text-white outline-none"
                        />
                      </div>
                    </div>
                  )}

                  {/* Configurações exclusivas de Pizzaria */}
                  {isPizza && (
                    <div className="space-y-3 pt-2 border-t border-zinc-800/80">
                      <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between gap-3">
                        <div>
                          <p className="text-xs font-bold text-white m-0">
                            Aceitar Pizza Meio a Meio
                          </p>
                          <p className="text-[11px] text-zinc-400 m-0">
                            Na combinação de 2 sabores, prevalece sempre o de maior valor.
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={aceitaMeioAMeio}
                          aria-label="Aceitar Pizza Meio a Meio"
                          data-testid="estab-gerenciar-switch-meio-a-meio"
                          onClick={() => setAceitaMeioAMeio((v) => !v)}
                          className={`relative inline-flex h-7 w-12 items-center rounded-full border transition-colors cursor-pointer shrink-0 ${
                            aceitaMeioAMeio
                              ? "bg-[#00E676] border-[#00E676]"
                              : "bg-zinc-800 border-zinc-700"
                          }`}
                        >
                          <span
                            className={`inline-block h-5 w-5 transform rounded-full transition-transform ${
                              aceitaMeioAMeio
                                ? "translate-x-6 bg-[#09090B]"
                                : "translate-x-1 bg-zinc-300"
                            }`}
                          />
                        </button>
                      </div>

                      <div className="space-y-1.5">
                        <span className="text-[11px] font-bold uppercase text-zinc-400 block">
                          Tamanhos Disponíveis (refletem no Cardápio)
                        </span>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          {PIZZA_TAMANHOS.map((sz) => {
                            const selected = tamanhosAtivos.includes(sz.key);
                            return (
                              <button
                                key={sz.key}
                                type="button"
                                data-testid={`estab-gerenciar-size-${sz.key}`}
                                onClick={() => handleToggleSize(sz.key)}
                                className={`py-2 px-2.5 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                                  selected
                                    ? "bg-[#00E676]/15 border-[#00E676] text-[#00E676]"
                                    : "bg-[#09090B] border-zinc-800 text-zinc-400 hover:text-zinc-200"
                                }`}
                              >
                                <span className="block">{sz.label}</span>
                                <span className="text-[10px] font-mono opacity-80">
                                  {sz.fatias} fatias
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    data-testid="estab-gerenciar-save-ops-btn"
                    disabled={savingOps}
                    className="w-full h-10 px-4 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {savingOps ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Save size={14} />
                    )}
                    <span>Salvar Configurações</span>
                  </button>
                </form>
              ) : canEditModalitiesOnly ? (
                <form
                  onSubmit={handleSaveOpsConfig}
                  data-testid="estab-gerenciar-colaborador-modalities-form"
                  className="space-y-4"
                >
                  <div className="space-y-2.5">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 block">
                      Modalidades de Atendimento
                    </span>

                    <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-bold text-white m-0">Entrega</p>
                        <p className="text-[11px] text-zinc-400 m-0">
                          Aceitar pedidos com entrega no endereço do cliente
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={fazEntrega}
                        aria-label="Entrega"
                        data-testid="estab-gerenciar-switch-entrega"
                        onClick={() => setFazEntrega((v) => !v)}
                        className={`relative inline-flex h-7 w-12 items-center rounded-full border transition-colors cursor-pointer shrink-0 ${
                          fazEntrega
                            ? "bg-[#00E676] border-[#00E676]"
                            : "bg-zinc-800 border-zinc-700"
                        }`}
                      >
                        <span
                          className={`inline-block h-5 w-5 transform rounded-full transition-transform ${
                            fazEntrega
                              ? "translate-x-6 bg-[#09090B]"
                              : "translate-x-1 bg-zinc-300"
                          }`}
                        />
                      </button>
                    </div>

                    <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-bold text-white m-0">Retirada no balcão</p>
                        <p className="text-[11px] text-zinc-400 m-0">
                          Permitir que o cliente retire o pedido na loja
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={fazRetirada}
                        aria-label="Retirada no balcão"
                        data-testid="estab-gerenciar-switch-retirada"
                        onClick={() => setFazRetirada((v) => !v)}
                        className={`relative inline-flex h-7 w-12 items-center rounded-full border transition-colors cursor-pointer shrink-0 ${
                          fazRetirada
                            ? "bg-[#00E676] border-[#00E676]"
                            : "bg-zinc-800 border-zinc-700"
                        }`}
                      >
                        <span
                          className={`inline-block h-5 w-5 transform rounded-full transition-transform ${
                            fazRetirada
                              ? "translate-x-6 bg-[#09090B]"
                              : "translate-x-1 bg-zinc-300"
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    data-testid="estab-gerenciar-save-modalities-btn"
                    disabled={savingOps}
                    className="w-full h-10 px-4 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {savingOps ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Save size={14} />
                    )}
                    <span>Salvar Modalidades</span>
                  </button>
                </form>
              ) : (
                <div className="grid grid-cols-1 gap-3 text-xs">
                  <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3">
                    <span className="text-[10px] font-bold uppercase text-zinc-500 block">
                      Modalidades
                    </span>
                    <span className="text-white font-semibold mt-1 block">
                      {opsSummary
                        ? [
                            opsSummary.aceita_entrega && "Entrega",
                            opsSummary.aceita_retirada && "Retirada no balcão",
                          ]
                            .filter(Boolean)
                            .join(" · ") || "Configurar no painel"
                        : "Entrega · Retirada no balcão"}
                    </span>
                  </div>
                </div>
              )}

              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => navigate(`/app/estabelecimento/${id}/cardapio`)}
                  className="w-full h-10 px-4 rounded-xl bg-[#09090B] hover:bg-zinc-900 border border-zinc-700 text-xs font-bold text-white inline-flex items-center justify-center gap-2 cursor-pointer"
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
                      new Set(
                        team.map((m) =>
                          getEstablishmentRoleLabel(m.role, establishment?.categoria_principal),
                        ),
                      ),
                    ).join(", ")}.`
                  : "Gerencie gestores, gerentes, colaboradores e entregadores na aba Equipe do Admin do Estabelecimento."}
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

            {/* Entradas & Histórico de Pedidos Pagos (somente gestao e gerencia) */}
            {canViewFinancial && (
              <section
                data-testid="estab-gerenciar-entradas-section"
                className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-sm font-extrabold text-white m-0">
                      Entradas (Pedidos Pagos)
                    </h2>
                    <p className="text-[11px] text-zinc-400 m-0 mt-0.5">
                      Histórico recente de pedidos pagos da loja
                    </p>
                  </div>
                  <span
                    data-testid="estab-gerenciar-entradas-total"
                    className="font-mono text-sm font-black text-[#00E676]"
                  >
                    R${" "}
                    {paidEntries
                      .reduce((acc, o) => acc + Number(o.total || 0), 0)
                      .toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>

                {paidEntries.length === 0 ? (
                  <p className="text-xs text-zinc-500 m-0 py-2">
                    Nenhum pedido pago registrado ainda.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {paidEntries.map((entry) => (
                      <div
                        key={entry.id}
                        data-testid={`estab-gerenciar-entrada-${entry.id}`}
                        className="rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-white m-0">
                            Pedido #{entry.id.slice(0, 8).toUpperCase()}
                          </p>
                          <p className="text-[11px] text-zinc-400 m-0 mt-0.5">
                            {entry.payment_method
                              ? String(entry.payment_method).toLowerCase().includes("pix")
                                ? "PIX"
                                : "Cartão"
                              : "Pago"}{" "}
                            ·{" "}
                            {new Date(entry.created_at).toLocaleString("pt-BR", {
                              timeZone: "America/Sao_Paulo",
                              dateStyle: "short",
                              timeStyle: "short",
                            })}
                          </p>
                        </div>
                        <span className="font-mono font-extrabold text-[#00E676] shrink-0">
                          + R${" "}
                          {Number(entry.total || 0).toLocaleString("pt-BR", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </span>
                      </div>
                    ))}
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
