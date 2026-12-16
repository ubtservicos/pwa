import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Bell,
  CreditCard,
  Eye,
  Loader2,
  Lock,
  LogOut,
  Play,
  Save,
  Settings,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Store,
  Volume2,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { HmlHeaderAvatarButton } from "@/components/hml/HmlHeaderAvatarButton";
import { clearAccessContextCache, useAccessContext } from "@/hooks/useAccessContext";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useNotificationPreferences } from "@/lib/notificationPreferences";
import { triggerProviderOrderAlert } from "@/lib/providerOrderAlert";
import {
  getActiveEstablishmentMembership,
  getEstablishmentRoleLabel,
  type AccessContextData,
} from "@/lib/accessControl";
import { isPreLaunchAllowedEmail } from "@/lib/preLaunchAllowlist";
import { formatCategoryLabel, type EstablishmentRow } from "@/pages/admin/AdminEstabelecimentosPage";

export interface EstabelecimentoConfigPageProps {
  accessContextOverride?: AccessContextData | null;
}

export default function EstabelecimentoConfigPage({
  accessContextOverride,
}: EstabelecimentoConfigPageProps = {}) {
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
  const effectiveRole = isSuperAdmin ? "gestao" : myMembership?.role || "prestador";
  const canEditFinancial = effectiveRole === "gestao";
  const canViewFinancial = effectiveRole === "gestao" || effectiveRole === "gerencia";

  const [establishment, setEstablishment] = useState<EstablishmentRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingPix, setSavingPix] = useState(false);
  const [chavePix, setChavePix] = useState("");
  const [titularPix, setTitularPix] = useState("");
  const {
    prefs: notifPrefs,
    loading: notifLoading,
    saving: notifSaving,
    togglePref: toggleNotifPref,
  } = useNotificationPreferences();

  const handleToggleAlertPref = async (key: "sound" | "visual" | "vibration") => {
    await toggleNotifPref(key);
    toast.success("Preferência de alerta atualizada!");
  };

  const handleTestStoreAlerts = () => {
    if (!notifPrefs.sound && !notifPrefs.visual && !notifPrefs.vibration) {
      toast.error("Ative ao menos um sinal de alerta acima para testar.");
      return;
    }
    triggerProviderOrderAlert({
      forceTest: true,
      prefsOverride: notifPrefs,
      label: "Teste de alerta da loja UBT",
    });
    toast.success("Testando alertas sensoriais da loja!");
  };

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
    } catch (err: any) {
      toast.error(err?.message || "Erro ao carregar configurações do estabelecimento.");
    } finally {
      setLoading(false);
    }
  }, [id]);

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

  const handleLogout = async () => {
    clearAccessContextCache();
    try {
      await supabase.auth.signOut();
    } catch {
      // ignore
    }
    navigate("/login", { replace: true });
  };

  return (
    <div
      data-testid="estabelecimento-config-page"
      className="min-h-dvh bg-[#09090B] text-white font-sans px-5 pt-12 pt-[calc(3rem+env(safe-area-inset-top))] pb-32 pb-[calc(8rem+env(safe-area-inset-bottom))]"
    >
      <div className="max-w-xl mx-auto space-y-5">
        <header className="flex items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <Settings size={18} className="text-[#00E676] shrink-0" />
              <h1 className="font-display text-xl font-extrabold text-white m-0 truncate">
                Configurações — {establishment?.nome_fantasia || "Estabelecimento"}
              </h1>
            </div>
            <p className="text-xs text-zinc-400 m-0">
              Dados da loja, recebimento (PIX / Mercado Pago) e preferências da conta.
            </p>
          </div>
          <HmlHeaderAvatarButton />
        </header>

        {loading ? (
          <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-8 flex items-center justify-center gap-2 text-xs text-zinc-400">
            <Loader2 size={16} className="animate-spin text-[#00E676]" />
            <span>Carregando configurações...</span>
          </div>
        ) : (
          <>
            {/* (a) Dados do Estabelecimento */}
            <section
              data-testid="estab-config-store-section"
              className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-3"
            >
              <div className="flex items-center gap-2">
                <Store size={17} className="text-[#00E676]" />
                <h2 className="font-display text-sm font-extrabold text-white m-0">
                  Dados do Estabelecimento
                </h2>
              </div>
              <div className="space-y-2 text-xs">
                <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between gap-2">
                  <span className="text-zinc-400">Nome Fantasia</span>
                  <span className="text-white font-bold text-right">
                    {establishment?.nome_fantasia || "—"}
                  </span>
                </div>
                <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between gap-2">
                  <span className="text-zinc-400">Categoria</span>
                  <span className="text-[#00E676] font-bold">
                    {formatCategoryLabel(establishment?.categoria_principal || "outro")}
                  </span>
                </div>
                {establishment?.cnpj && (
                  <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between gap-2">
                    <span className="text-zinc-400">CNPJ</span>
                    <span className="font-mono text-zinc-200">{establishment.cnpj}</span>
                  </div>
                )}
                <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between gap-2">
                  <span className="text-zinc-400">Seu Perfil</span>
                  <span className="text-zinc-200 font-semibold">
                    {getEstablishmentRoleLabel(effectiveRole, establishment?.categoria_principal)}
                  </span>
                </div>
                <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between gap-2">
                  <span className="text-zinc-400">Conta</span>
                  <span className="font-mono text-zinc-300 truncate">{effectiveEmail || "—"}</span>
                </div>
              </div>
            </section>

            {/* (b) Dados Financeiros & Recebimento */}
            {canViewFinancial && (
              <section
                data-testid="estab-config-payment-section"
                className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <CreditCard size={17} className="text-[#00E676]" />
                    <h2 className="font-display text-sm font-extrabold text-white m-0">
                      Dados Financeiros &amp; Recebimento
                    </h2>
                  </div>
                  {canEditFinancial ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#00E676]/15 border border-[#00E676]/35 text-[10px] font-bold text-[#00E676]">
                      <ShieldCheck size={11} />
                      <span>Gestão · Edição Liberada</span>
                    </span>
                  ) : (
                    <span
                      data-testid="estab-config-payment-readonly-badge"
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
                        data-testid="estab-config-pix-input"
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
                        data-testid="estab-config-titular-pix-input"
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
                      data-testid="estab-config-save-payment-btn"
                      disabled={savingPix}
                      className="w-full h-10 px-4 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      {savingPix ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Save size={14} />
                      )}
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

            {/* (c) Notificações & Preferências (controles inline + atalho completo dentro do shell da loja) */}
            <section
              data-testid="estab-config-prefs-section"
              className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-3"
            >
              <div className="flex items-center gap-2">
                <Bell size={17} className="text-[#00E676]" />
                <h2 className="font-display text-sm font-extrabold text-white m-0">
                  Notificações &amp; Alertas de Pedidos
                </h2>
              </div>
              <p className="text-xs text-zinc-400 m-0">
                Configure alertas sonoros (Tangará Dançarino), borda neon e vibração para novos pedidos.
              </p>

              <div className="space-y-2">
                {(
                  [
                    {
                      key: "sound",
                      label: "Sinal sonoro (Tangará Dançarino)",
                      Icon: Volume2,
                    },
                    {
                      key: "visual",
                      label: "Sinal visual (borda verde-neon 3x)",
                      Icon: Sparkles,
                    },
                    {
                      key: "vibration",
                      label: "Vibração (3 pulsos)",
                      Icon: Smartphone,
                    },
                  ] as const
                ).map(({ key, label, Icon }) => {
                  const active = Boolean(notifPrefs[key]);
                  return (
                    <div
                      key={key}
                      className="rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2.5 flex items-center justify-between gap-2"
                    >
                      <span className="text-xs font-semibold text-zinc-100 inline-flex items-center gap-2">
                        <Icon size={14} className="text-[#00E676] shrink-0" />
                        <span>{label}</span>
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={active}
                        aria-label={label}
                        data-testid={`estab-config-alert-toggle-${key}`}
                        disabled={notifLoading || notifSaving}
                        onClick={() => void handleToggleAlertPref(key)}
                        className={`relative inline-flex h-6 w-11 items-center rounded-full border transition-colors cursor-pointer shrink-0 ${
                          active
                            ? "bg-[#00E676] border-[#00E676]"
                            : "bg-zinc-800 border-zinc-700"
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                            active
                              ? "translate-x-5 bg-[#09090B]"
                              : "translate-x-1 bg-zinc-300"
                          }`}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  data-testid="estab-config-test-alerts-btn"
                  disabled={notifLoading || notifSaving}
                  onClick={handleTestStoreAlerts}
                  className="w-full h-10 px-4 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Play size={14} fill="currentColor" />
                  <span>Testar Alertas Agora</span>
                </button>

                <button
                  type="button"
                  data-testid="estab-config-notifications-btn"
                  onClick={() =>
                    navigate(
                      id
                        ? `/app/estabelecimento/${id}/config/notificacoes`
                        : "/app/config/notificacoes",
                    )
                  }
                  className="w-full h-10 px-4 rounded-xl bg-[#09090B] hover:bg-zinc-900 border border-zinc-700 text-xs font-bold text-white inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Bell size={15} className="text-[#00E676]" />
                  <span>Configurar Alertas &amp; Notificações</span>
                </button>
              </div>

              <button
                type="button"
                data-testid="estab-config-logout-btn"
                onClick={() => void handleLogout()}
                className="w-full h-10 px-4 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/35 text-xs font-bold text-rose-300 inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut size={15} />
                <span>Sair da conta</span>
              </button>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
