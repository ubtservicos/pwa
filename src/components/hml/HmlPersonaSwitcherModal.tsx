import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeftRight,
  CheckCircle2,
  FlaskConical,
  Loader2,
  Search,
  ShieldCheck,
  User,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { clearAccessContextCache, fetchAccessContext } from "@/hooks/useAccessContext";
import { clearActivationStatusCache } from "@/hooks/useActivationStatus";
import {
  resolvePostLoginDestination,
  sanitizePostAuthRoute,
} from "@/lib/accessControl";
import {
  HML_FOUNDER_EMAIL,
  getStoredFounderSwitchToken,
  isHmlFounderSwitcherEnabled,
  setStoredActiveHmlPersonaEmail,
  setStoredFounderSwitchToken,
  shouldShowHmlHeaderSwitcher,
  type HmlEnvCheckOverrides,
} from "@/lib/hmlOnlyGate";
import {
  HML_PERSONAS_REGISTRY,
  type HmlPersonaBadgeKind,
  type HmlPersonaDefinition,
} from "@/lib/hmlPersonasRegistry";

export interface HmlPersonaSwitcherModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentEmail?: string | null;
  currentName?: string | null;
  /** Override exclusivo para testes automatizados */
  envOverride?: HmlEnvCheckOverrides;
}

const BADGE_STYLES: Record<HmlPersonaBadgeKind, string> = {
  "Super Admin": "bg-amber-400/20 border-amber-400/50 text-amber-300",
  Admin: "bg-sky-500/20 border-sky-400/50 text-sky-300",
  PF: "bg-emerald-500/20 border-emerald-400/50 text-emerald-300",
  PJ: "bg-violet-500/20 border-violet-400/50 text-violet-300",
  Prestador: "bg-teal-500/20 border-teal-400/50 text-teal-300",
  Cooperativa: "bg-[#00E676]/20 border-[#00E676]/50 text-[#00E676]",
};

export function HmlPersonaSwitcherModal({
  isOpen,
  onClose,
  currentEmail,
  currentName,
  envOverride,
}: HmlPersonaSwitcherModalProps) {
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [switchingEmail, setSwitchingEmail] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const normalizedCurrent = String(currentEmail || "").trim().toLowerCase();
  const hasFullSwitchAuth = isHmlFounderSwitcherEnabled(currentEmail, envOverride);
  const canOpenRecoveryModal = shouldShowHmlHeaderSwitcher(currentEmail, envOverride);
  const needsFounderReauth = !hasFullSwitchAuth && canOpenRecoveryModal;

  const filteredPersonas = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return HML_PERSONAS_REGISTRY;
    return HML_PERSONAS_REGISTRY.filter((p) => {
      const hay = `${p.order} ${p.label} ${p.roleDescription} ${p.email} ${p.badge} ${p.vertical}`.toLowerCase();
      return hay.includes(q);
    });
  }, [search]);

  if (!isOpen || !canOpenRecoveryModal) return null;

  const isCurrentlyFounder = normalizedCurrent === HML_FOUNDER_EMAIL;
  const founderPersona = HML_PERSONAS_REGISTRY[0];

  const handleSwitchPersona = async (persona: HmlPersonaDefinition) => {
    if (switchingEmail) return;
    if (persona.email.toLowerCase() === normalizedCurrent) {
      onClose();
      return;
    }

    setSwitchingEmail(persona.email);
    setErrorMsg(null);

    try {
      const storedToken = getStoredFounderSwitchToken();
      const { data, error } = await supabase.functions.invoke("hml-persona-switcher", {
        body: {
          target_email: persona.email,
          founder_switch_token: storedToken || undefined,
        },
      });

      if (error || !data?.ok || !data?.token_hash) {
        let detail =
          (data && typeof data.error === "string" && data.error) ||
          error?.message ||
          "Não foi possível trocar para esta persona em Homologação.";
        try {
          const ctx = (error as { context?: { json?: () => Promise<{ error?: string }> } })?.context;
          if (ctx && typeof ctx.json === "function") {
            const parsed = await ctx.json();
            if (parsed?.error) detail = parsed.error;
          }
        } catch {
          // keep fallback
        }
        setErrorMsg(detail);
        return;
      }

      if (data.founder_switch_token) {
        setStoredFounderSwitchToken(String(data.founder_switch_token));
      }

      const { error: otpError } = await supabase.auth.verifyOtp({
        token_hash: String(data.token_hash),
        type: "magiclink",
      });

      if (otpError) {
        setErrorMsg(otpError.message || "Falha ao autenticar sessão da persona selecionada.");
        return;
      }

      if (persona.email.toLowerCase() === HML_FOUNDER_EMAIL) {
        setStoredActiveHmlPersonaEmail(null);
      } else {
        setStoredActiveHmlPersonaEmail(persona.email);
      }

      clearAccessContextCache();
      clearActivationStatusCache();

      let targetDest = persona.defaultRoute || "/app/home";
      try {
        const freshCtx = await fetchAccessContext(true);
        if (freshCtx) {
          if (
            persona.key === "estab_pizzas" ||
            persona.key === "estab_adegas" ||
            persona.key === "gestor_assoc_coco" ||
            persona.key === "coletor_caminhao_coco" ||
            persona.key === "pj_sem_vinculo"
          ) {
            targetDest = resolvePostLoginDestination(freshCtx, { preLaunchMode: false });
          } else {
            targetDest = sanitizePostAuthRoute(persona.defaultRoute, freshCtx, "/app/home");
          }
        }
      } catch {
        targetDest = persona.defaultRoute || "/app/home";
      }

      toast.success(`Sessão HML trocada: ${persona.label}`, { duration: 3000 });
      onClose();
      navigate(targetDest, { replace: true });
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : "Erro inesperado ao trocar de persona.";
      setErrorMsg(msg);
    } finally {
      setSwitchingEmail(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Trocar Usuário de Teste (HML)"
      data-testid="hml-persona-switcher-modal"
      onClick={() => !switchingEmail && onClose()}
      className="fixed inset-0 z-[11000] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden rounded-2xl bg-[#121215] border border-amber-500/45 shadow-[0_24px_60px_rgba(0,0,0,0.85)] text-zinc-100"
      >
        {/* Header Fixo */}
        <div className="shrink-0 px-5 py-4 border-b border-zinc-800 bg-[#09090B] space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-300 font-mono text-[10px] font-extrabold uppercase tracking-wider">
                <FlaskConical size={11} />
                <span>🧪 HOMOLOGAÇÃO · EXCLUSIVO FUNDADOR</span>
              </span>
              <h2 className="font-display text-base sm:text-lg font-extrabold text-white m-0 mt-1.5">
                Trocar Usuário de Teste (HML)
              </h2>
              <p className="text-[11px] text-zinc-400 m-0 mt-0.5 break-all">
                Sessão ativa:{" "}
                <strong className="text-zinc-200">{currentName || "Usuário"}</strong> (
                {currentEmail || "—"})
              </p>
            </div>
            <button
              type="button"
              disabled={Boolean(switchingEmail)}
              onClick={onClose}
              aria-label="Fechar seletor de personas"
              className="w-8 h-8 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
            >
              <X size={16} />
            </button>
          </div>

          {/* Ações rápidas: Ir para Config > Perfil + Voltar para Felipe (Super Admin) */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="hml-switcher-go-perfil-btn"
              disabled={Boolean(switchingEmail)}
              onClick={() => {
                onClose();
                navigate("/app/config/perfil");
              }}
              className="h-9 px-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <User size={13} className="text-[#00E676]" />
              <span>Ir para Config &gt; Perfil</span>
            </button>

            {!isCurrentlyFounder && !needsFounderReauth && (
              <button
                type="button"
                data-testid="hml-switcher-back-founder-btn"
                disabled={Boolean(switchingEmail)}
                onClick={() => void handleSwitchPersona(founderPersona)}
                className="h-9 px-3.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-display text-xs font-extrabold inline-flex items-center gap-1.5 border-0 cursor-pointer"
              >
                <ShieldCheck size={14} />
                <span>Voltar para Felipe (Super Admin)</span>
              </button>
            )}

            {needsFounderReauth && (
              <div
                data-testid="hml-switcher-reauth-banner"
                className="w-full rounded-xl bg-amber-500/15 border border-amber-400/50 p-3 space-y-2"
              >
                <p className="text-xs text-amber-200 m-0 leading-relaxed">
                  O token temporário de troca do Fundador expirou ou foi limpo neste dispositivo. Reautentique como Fundador para continuar alternando entre as 14 personas em HML.
                </p>
                <button
                  type="button"
                  data-testid="hml-switcher-reauth-founder-btn"
                  onClick={async () => {
                    setStoredFounderSwitchToken(null);
                    setStoredActiveHmlPersonaEmail(null);
                    clearAccessContextCache();
                    clearActivationStatusCache();
                    try {
                      await supabase.auth.signOut();
                    } catch {
                      // ignore
                    }
                    onClose();
                    navigate("/login", { replace: true });
                  }}
                  className="w-full h-9 px-3.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-display text-xs font-extrabold inline-flex items-center justify-center gap-1.5 border-0 cursor-pointer"
                >
                  <ShieldCheck size={14} />
                  <span>Reautenticar como Fundador</span>
                </button>
              </div>
            )}
          </div>

          {/* Busca rápida */}
          <div className="relative">
            <Search size={14} className="text-zinc-500 absolute left-3 top-2.5" />
            <input
              type="text"
              data-testid="hml-switcher-search-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar entre as 14 personas (ex.: pizza, carro, côco, admin)..."
              className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#121215] border border-zinc-800 focus:border-amber-400 text-xs text-white placeholder:text-zinc-500 outline-none"
            />
          </div>
        </div>

        {/* Lista Rolável das 14 Personas */}
        <div className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-2">
          {errorMsg && (
            <div
              role="alert"
              data-testid="hml-switcher-error"
              className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs"
            >
              {errorMsg}
            </div>
          )}

          {filteredPersonas.map((persona) => {
            const isActive = persona.email.toLowerCase() === normalizedCurrent;
            const isBusy = switchingEmail === persona.email;
            return (
              <button
                key={persona.key}
                type="button"
                data-testid={`hml-persona-item-${persona.order}`}
                disabled={Boolean(switchingEmail)}
                onClick={() => void handleSwitchPersona(persona)}
                className={`w-full text-left p-3 rounded-xl border transition-all flex items-start justify-between gap-2.5 cursor-pointer disabled:opacity-60 ${
                  isActive
                    ? "bg-[#00E676]/12 border-[#00E676] shadow-[0_0_16px_rgba(0,230,118,0.12)]"
                    : "bg-[#09090B] border-zinc-800 hover:border-amber-400/60 hover:bg-zinc-900/70"
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <span
                    className={`w-6 h-6 rounded-lg font-mono text-[11px] font-extrabold flex items-center justify-center shrink-0 mt-0.5 ${
                      isActive
                        ? "bg-[#00E676] text-[#09090B]"
                        : "bg-zinc-900 border border-zinc-700 text-zinc-300"
                    }`}
                  >
                    {persona.order}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-bold text-white leading-snug">
                        {persona.label}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded-md border text-[9px] font-extrabold uppercase tracking-wider ${BADGE_STYLES[persona.badge]}`}
                      >
                        {persona.badge}
                      </span>
                      <span className="px-1.5 py-0.5 rounded-md bg-zinc-900 border border-zinc-800 text-[9px] font-semibold text-zinc-400">
                        {persona.vertical}
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-400 m-0 mt-0.5 leading-snug">
                      {persona.roleDescription}
                    </p>
                    <p className="text-[10px] font-mono text-zinc-500 m-0 mt-0.5 break-all">
                      {persona.email}
                    </p>
                  </div>
                </div>

                <div className="shrink-0 flex items-center mt-1">
                  {isBusy ? (
                    <Loader2 size={15} className="text-amber-400 animate-spin" />
                  ) : isActive ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#00E676]/20 border border-[#00E676]/45 text-[#00E676] text-[10px] font-bold">
                      <CheckCircle2 size={11} />
                      Ativo
                    </span>
                  ) : (
                    <ArrowLeftRight size={14} className="text-zinc-500" />
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default HmlPersonaSwitcherModal;
