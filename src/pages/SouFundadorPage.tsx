import React, { useState, useEffect, useCallback } from "react";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  Bike,
  Car,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Fingerprint,
  Handshake,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  Recycle,
  Rocket,
  Save,
  Shield,
  Sparkles,
  Wallet,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { getAppOrigin } from "@/lib/appUrl";
import { buildReferralLink } from "@/lib/referralLink";
import { trackEvent } from "@/services/AnalyticsService";
import { toast } from "sonner";
import {
  clearActivationStatusCache,
  useActivationStatus,
} from "@/hooks/useActivationStatus";
import {
  clearAccessContextCache,
  fetchAccessContext,
} from "@/hooks/useAccessContext";
import {
  resolveAdminDestination,
  resolvePostLoginDestination,
  type AccessContextData,
} from "@/lib/accessControl";
import {
  RECENT_FOUNDER_SIGNUP_KEY,
  type RecentFounderSignupState,
} from "@/lib/preLaunchAccess";
import { AreaSwitcherDropdown } from "@/components/AreaSwitcherDropdown";
import { PixKeyQuickModal } from "@/components/PixKeyQuickModal";
import { MercadoPagoConnectModal } from "@/components/MercadoPagoConnectModal";
import WelcomeFundadorModal from "@/components/WelcomeFundadorModal";
import {
  BIOMETRIC_PROMPT_DISMISSED_KEY,
  getStoredBiometricHints,
  isPlatformBiometricsAvailable,
  registerDeviceBiometrics,
} from "@/lib/webauthnBiometrics";

interface FounderProfile {
  id: string;
  nome: string;
  email: string;
  referral_code: string;
  referral_link_enabled: boolean;
  cadastro_completo: boolean;
  chave_pix: string | null;
  tipo_chave_pix: string | null;
  possui_chave_pix: boolean;
}

const WhatsAppIcon = ({ className = "w-5 h-5" }: { className?: string }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    className={className}
    xmlns="http://www.w3.org/2000/svg"
  >
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
  </svg>
);

function sanitizeSlugInput(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-");
}

export default function SouFundadorPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { status: activationStatus, refresh: refreshActivationStatus } = useActivationStatus();

  const isWelcomeFlow =
    searchParams.get("boas-vindas") === "1" || Boolean((location.state as any)?.showWelcome);
  const [welcomeModalOpen, setWelcomeModalOpen] = useState(isWelcomeFlow);

  const [authState, setAuthState] = useState<"loading" | "unauthenticated" | "authenticated">(
    "loading",
  );
  const [isRecentSignupMode, setIsRecentSignupMode] = useState(false);
  const [recentWaitlistId, setRecentWaitlistId] = useState<string | null>(null);
  const [accessCtx, setAccessCtx] = useState<AccessContextData | null>(null);
  const [profile, setProfile] = useState<FounderProfile | null>(null);

  // Modais auxiliares
  const [pixModalOpen, setPixModalOpen] = useState(false);
  const [mpModalOpen, setMpModalOpen] = useState(false);

  // Convite discreto pós-login para ativar biometria (Digital / Face ID)
  const [showBiometricInvite, setShowBiometricInvite] = useState(false);
  const [activatingBiometrics, setActivatingBiometrics] = useState(false);

  useEffect(() => {
    if (authState !== "authenticated") return;
    let cancelled = false;
    const checkBiometricInvite = async () => {
      try {
        const dismissed = sessionStorage.getItem(BIOMETRIC_PROMPT_DISMISSED_KEY) === "1";
        const hints = getStoredBiometricHints();
        if (dismissed || hints.credentialId) return;
        const supported = await isPlatformBiometricsAvailable();
        if (!cancelled && supported) {
          setShowBiometricInvite(true);
        }
      } catch {
        // ignore
      }
    };
    void checkBiometricInvite();
    return () => {
      cancelled = true;
    };
  }, [authState]);

  const handleActivateBiometricsFromBanner = async () => {
    setActivatingBiometrics(true);
    try {
      await registerDeviceBiometrics();
      setShowBiometricInvite(false);
      toast.success("Biometria ativada! Na próxima vez, entre com 1 toque.");
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível ativar a biometria agora.");
    } finally {
      setActivatingBiometrics(false);
    }
  };

  const handleDismissBiometricInvite = () => {
    setShowBiometricInvite(false);
    try {
      sessionStorage.setItem(BIOMETRIC_PROMPT_DISMISSED_KEY, "1");
    } catch {
      // ignore
    }
  };

  // Customizador de Slug & Cópia
  const [slugInput, setSlugInput] = useState("");
  const [isSavingSlug, setIsSavingSlug] = useState(false);
  const [slugError, setSlugError] = useState("");
  const [slugSavedFeedback, setSlugSavedFeedback] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const loadAuthenticatedProfile = useCallback(
    async (authUser: { id: string; email?: string | null; user_metadata?: Record<string, any> }) => {
      try {
        let row: any = null;
        if (typeof (supabase as any).rpc === "function") {
          const { data: rpcProfile, error: rpcErr } = await (supabase as any).rpc(
            "get_my_cadastral_profile",
          );
          if (!rpcErr && rpcProfile && typeof rpcProfile === "object") {
            row = rpcProfile;
          }
        }

        if (!row && typeof (supabase as any).from === "function") {
          const { data: directRow } = await (supabase as any)
            .from("usuarios")
            .select(
              "id, nome, email, referral_code, referral_link_enabled, cadastro_completo, chave_pix, tipo_chave_pix, metadata",
            )
            .eq("id", authUser.id)
            .maybeSingle();
          row = directRow;
        }

        const fallbackName =
          String(
            row?.nome ||
              authUser.user_metadata?.nome ||
              authUser.user_metadata?.full_name ||
              "",
          ).trim() ||
          String(authUser.email || "").split("@")[0] ||
          "Fundador UBT";

        const rawSlug =
          String(row?.referral_code || row?.metadata?.referral_code || "").trim() ||
          sanitizeSlugInput(fallbackName).replace(/^-+|-+$/g, "") ||
          "fundador";

        const chavePix =
          typeof row?.chave_pix === "string" && row.chave_pix.trim()
            ? row.chave_pix.trim()
            : null;
        const tipoChavePix =
          typeof row?.tipo_chave_pix === "string" && row.tipo_chave_pix.trim()
            ? row.tipo_chave_pix.trim()
            : null;

        setProfile({
          id: String(row?.id || authUser.id),
          nome: fallbackName,
          email: String(row?.email || authUser.email || ""),
          referral_code: rawSlug,
          referral_link_enabled: row?.referral_link_enabled !== false,
          cadastro_completo: Boolean(row?.cadastro_completo),
          chave_pix: chavePix,
          tipo_chave_pix: tipoChavePix,
          possui_chave_pix: Boolean(chavePix),
        });
        setSlugInput(rawSlug);
      } catch (err) {
        console.error("[SouFundadorPage] Erro ao carregar perfil autenticado:", err);
        const fallbackName = String(authUser.email || "").split("@")[0] || "Fundador UBT";
        const fallbackSlug = sanitizeSlugInput(fallbackName).replace(/^-+|-+$/g, "") || "fundador";
        setProfile({
          id: authUser.id,
          nome: fallbackName,
          email: authUser.email || "",
          referral_code: fallbackSlug,
          referral_link_enabled: true,
          cadastro_completo: false,
          chave_pix: null,
          tipo_chave_pix: null,
          possui_chave_pix: false,
        });
        setSlugInput(fallbackSlug);
      }
    },
    [],
  );

  // Hidratação estritamente autenticada (sem login embutido: deslogado vai para /login)
  useEffect(() => {
    let cancelled = false;

    const bootstrap = async () => {
      try {
        let authUser: { id: string; email?: string | null; user_metadata?: Record<string, any> } | null =
          null;

        if (supabase?.auth && typeof supabase.auth.getSession === "function") {
          const { data } = await supabase.auth.getSession();
          authUser = data?.session?.user ?? null;
        }
        if (!authUser && supabase?.auth && typeof supabase.auth.getUser === "function") {
          const { data } = await supabase.auth.getUser();
          authUser = data?.user ?? null;
        }

        if (!authUser) {
          // Suporte seguro para fundador recém-cadastrado na Home (mesmo quando Auth aguarda confirmação de e-mail)
          let recentFounder: RecentFounderSignupState | null =
            ((location.state as any)?.recentFounder as RecentFounderSignupState | null) || null;

          if (!recentFounder) {
            try {
              const raw = sessionStorage.getItem(RECENT_FOUNDER_SIGNUP_KEY);
              if (raw) {
                const parsed = JSON.parse(raw) as RecentFounderSignupState;
                if (
                  parsed &&
                  parsed.email &&
                  parsed.referral_code &&
                  Date.now() - Number(parsed.createdAt || 0) < 30 * 60 * 1000
                ) {
                  recentFounder = parsed;
                }
              }
            } catch {
              recentFounder = null;
            }
          }

          if (recentFounder && !cancelled) {
            setIsRecentSignupMode(true);
            setRecentWaitlistId(recentFounder.waitlistId ?? null);
            setProfile({
              id: recentFounder.id,
              nome: recentFounder.nome || "Fundador UBT",
              email: recentFounder.email,
              referral_code: recentFounder.referral_code,
              referral_link_enabled: true,
              cadastro_completo: false,
              chave_pix: null,
              tipo_chave_pix: null,
              possui_chave_pix: false,
            });
            setSlugInput(recentFounder.referral_code);
            setAuthState("authenticated");
            return;
          }

          if (!cancelled) setAuthState("unauthenticated");
          return;
        }

        const ctx = await fetchAccessContext(false);
        if (cancelled) return;
        setAccessCtx(ctx);

        // Regra estrita: CNPJ nunca vê /sou-fundador — exceto recém-cadastrado no fluxo ?boas-vindas=1
        if (ctx?.is_cnpj && !isWelcomeFlow) {
          navigate(resolvePostLoginDestination(ctx), { replace: true });
          return;
        }

        await loadAuthenticatedProfile(authUser);
        if (!cancelled) {
          setAuthState("authenticated");
        }
      } catch {
        if (!cancelled) setAuthState("unauthenticated");
      }
    };

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [loadAuthenticatedProfile, navigate]);

  const handleSignOut = async () => {
    clearAccessContextCache();
    clearActivationStatusCache();
    try {
      sessionStorage.removeItem(RECENT_FOUNDER_SIGNUP_KEY);
    } catch {
      // ignore
    }
    await supabase.auth.signOut().catch(() => {});
    navigate("/login", { replace: true });
  };

  if (authState === "unauthenticated") {
    return <Navigate to="/login" replace />;
  }

  // Preview e Seu link UBT (URL curta canônica: https://origem/<slug>)
  const appOrigin = getAppOrigin();
  const normalizedDraftSlug = sanitizeSlugInput(slugInput).replace(/^-+|-+$/g, "");
  const activeSlug = profile?.referral_code || normalizedDraftSlug || "";
  const previewSlug = normalizedDraftSlug || activeSlug;
  const officialReferralUrl = activeSlug
    ? buildReferralLink(activeSlug, appOrigin)
    : `${appOrigin}/cadastro`;
  const previewReferralUrl = previewSlug
    ? buildReferralLink(previewSlug, appOrigin)
    : `${appOrigin}/cadastro`;

  const isSlugDirty = Boolean(
    profile && normalizedDraftSlug && normalizedDraftSlug !== profile.referral_code,
  );
  const isSlugFormatValid =
    normalizedDraftSlug.length >= 3 &&
    normalizedDraftSlug.length <= 40 &&
    /^[a-z0-9]+(-[a-z0-9]+)*$/.test(normalizedDraftSlug);

  const handleSaveSlug = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!profile) return;

    setSlugError("");
    setSlugSavedFeedback(false);

    if (normalizedDraftSlug.length < 3 || normalizedDraftSlug.length > 40) {
      setSlugError("O slug deve ter entre 3 e 40 caracteres.");
      return;
    }

    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(normalizedDraftSlug)) {
      setSlugError("Use apenas letras minúsculas, números e hífens (sem espaços).");
      return;
    }

    setIsSavingSlug(true);
    try {
      let savedSlug = normalizedDraftSlug;

      if (isRecentSignupMode) {
        if (recentWaitlistId) {
          const { error: wlErr } = await supabase
            .from("waitlist")
            .update({ referral_code: normalizedDraftSlug })
            .eq("id", recentWaitlistId);
          if (wlErr) throw wlErr;
        }
        try {
          const raw = sessionStorage.getItem(RECENT_FOUNDER_SIGNUP_KEY);
          if (raw) {
            const parsed = JSON.parse(raw);
            sessionStorage.setItem(
              RECENT_FOUNDER_SIGNUP_KEY,
              JSON.stringify({ ...parsed, referral_code: normalizedDraftSlug }),
            );
          }
        } catch {
          // ignore
        }
      } else {
        const { data: res, error: rpcErr } = await (supabase as any).rpc("update_my_referral_slug", {
          p_slug: normalizedDraftSlug,
        });

        if (rpcErr) throw rpcErr;

        if (!res?.success) {
          setSlugError(res?.error || "Este slug já está em uso. Escolha outro identificador.");
          return;
        }

        savedSlug = String(res.slug || normalizedDraftSlug);
      }

      setProfile((prev) => (prev ? { ...prev, referral_code: savedSlug } : prev));
      setSlugInput(savedSlug);
      setSlugSavedFeedback(true);
      toast.success(`Slug @${savedSlug} salvo com sucesso!`);
      trackEvent("founder_unified_slug_saved", "referral", { slug: savedSlug });
      setTimeout(() => setSlugSavedFeedback(false), 3000);
    } catch (err: any) {
      console.error("[SouFundadorPage] Erro ao salvar slug:", err);
      setSlugError(err?.message || "Não foi possível salvar o slug agora.");
    } finally {
      setIsSavingSlug(false);
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(officialReferralUrl);
      setCopiedLink(true);
      toast.success("Seu link UBT copiado!");
      trackEvent("founder_unified_link_copied", "referral", { slug: activeSlug });
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      toast.error("Não foi possível copiar o link.");
    }
  };

  const rawName = (profile?.nome || accessCtx?.nome || "").trim();
  const firstName = rawName ? rawName.split(/\s+/)[0] : "Fundador";
  const isComplementaryDone = Boolean(
    activationStatus?.step2_complementary_done ?? profile?.cadastro_completo ?? false,
  );
  const hasPixKey = Boolean(activationStatus?.has_pix_key ?? profile?.possui_chave_pix ?? false);
  const currentPixKey = activationStatus?.chave_pix || profile?.chave_pix || null;
  const currentPixType = activationStatus?.tipo_chave_pix || profile?.tipo_chave_pix || null;
  const isMpConnected = Boolean(activationStatus?.step3_mp_connected);

  const whatsAppMessage = `Olá! A UBT Serviços está em Ubatuba com Mobilidade, Praia, Adegas, Pizzas, Diaristas, Arte & Cultura e Coleta Seletiva.\n\nFaça seu cadastro gratuito por aqui:\n${officialReferralUrl}`;
  const whatsAppShareUrl = `https://wa.me/?text=${encodeURIComponent(whatsAppMessage)}`;

  return (
    <div
      data-testid="sou-fundador-root"
      className="min-h-screen w-full max-w-full overflow-x-hidden bg-[#09090B] text-zinc-50 flex flex-col selection:bg-[#00E676] selection:text-zinc-950"
    >
      {/* Glow sutil Dark Gamer / Bets */}
      <div className="fixed top-0 left-1/2 -translate-x-1/2 w-[min(720px,100vw)] h-[320px] bg-[#00E676]/10 blur-[130px] pointer-events-none rounded-full" />

      {/* Cabeçalho */}
      <header className="relative z-30 w-full max-w-full border-b border-zinc-800 bg-[#09090B]/95 backdrop-blur-md sticky top-0 px-3.5 sm:px-8 py-3.5 sm:py-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
          <Link to="/" className="flex items-center gap-1.5 shrink-0 min-w-0">
            <span className="font-display font-extrabold text-base sm:text-lg tracking-wider text-zinc-50 whitespace-nowrap">
              UBT <span className="text-[#00E676] text-xs sm:text-sm font-sans font-semibold">SERVIÇOS</span>
            </span>
          </Link>
          {profile && (
            <span className="hidden sm:inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#121215] border border-zinc-800 text-xs text-zinc-300 truncate max-w-[240px]">
              <span className="w-2 h-2 rounded-full bg-[#00E676] shrink-0" />
              <span className="truncate">Olá, {firstName}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {accessCtx?.has_admin_access && (
            <>
              <AreaSwitcherDropdown accessContext={accessCtx} desktopOnly />
              <button
                type="button"
                data-testid="founder-go-admin-mobile-btn"
                onClick={() => navigate(resolveAdminDestination(accessCtx))}
                className="md:hidden h-9 px-2.5 sm:px-3 rounded-xl bg-[#00E676]/15 border border-[#00E676]/40 text-[#00E676] text-xs font-display font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Shield className="w-3.5 h-3.5 shrink-0" />
                <span>Admin</span>
              </button>
            </>
          )}

          <button
            type="button"
            data-testid="founder-signout-btn"
            onClick={() => void handleSignOut()}
            className="h-9 px-2.5 sm:px-3.5 rounded-xl border border-zinc-700 hover:border-zinc-500 bg-zinc-900 hover:bg-zinc-800 text-zinc-100 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
            title="Sair desta conta"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            <span>Sair</span>
          </button>
        </div>
      </header>

      {/* Conteúdo Principal */}
      <main className="relative z-10 flex-1 max-w-2xl mx-auto w-full min-w-0 px-3.5 sm:px-6 pt-6 sm:pt-10 pb-20 sm:pb-16 flex flex-col gap-5 sm:gap-6">
        {authState === "loading" ? (
          <div className="flex flex-col items-center justify-center py-24 gap-3 my-auto">
            <Loader2 className="w-9 h-9 text-[#00E676] animate-spin" />
            <span className="text-xs font-mono text-zinc-400 tracking-wider">
              Carregando seu espaço UBT...
            </span>
          </div>
        ) : (
          <>
            {/* Saudação compacta mobile */}
            <div className="flex flex-col gap-1 min-w-0">
              <p className="text-[11px] font-mono uppercase tracking-widest text-[#00E676] font-bold m-0 break-words">
                Espaço do Fundador • Pré-Lançamento
              </p>
              <h1
                data-testid="founder-greeting-heading"
                className="font-display font-extrabold text-2xl sm:text-3xl leading-tight text-white m-0 tracking-tight break-words"
              >
                Olá, {firstName}!
              </h1>
              {profile?.email && (
                <p className="text-xs font-mono text-zinc-400 m-0 break-all">{profile.email}</p>
              )}
            </div>

            {showBiometricInvite && (
              <div
                data-testid="founder-biometrics-invite"
                className="rounded-2xl border border-[#00E676]/35 bg-[#121215] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#00E676]/15 border border-[#00E676]/30 flex items-center justify-center shrink-0 text-[#00E676]">
                    <Fingerprint className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-xs font-extrabold text-white m-0">
                      Ative o login por biometria (Digital / Face ID)
                    </p>
                    <p className="text-[11px] text-zinc-400 m-0 mt-0.5">
                      Acesse sua conta UBT com 1 toque sem precisar digitar senha.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleDismissBiometricInvite}
                    className="px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white text-[11px] font-bold cursor-pointer"
                  >
                    Agora não
                  </button>
                  <button
                    type="button"
                    data-testid="founder-activate-biometrics-btn"
                    disabled={activatingBiometrics}
                    onClick={handleActivateBiometricsFromBanner}
                    className="px-3.5 py-2 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] text-[11px] font-extrabold uppercase tracking-wider cursor-pointer border-0 inline-flex items-center gap-1.5 disabled:opacity-60"
                  >
                    {activatingBiometrics && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Ativar</span>
                  </button>
                </div>
              </div>
            )}

            {/* ============================================================== */}
            {/* SEÇÃO 1 — LANÇAMENTO UBT                                       */}
            {/* ============================================================== */}
            <section
              data-testid="section-lancamento-ubt"
              className="rounded-3xl bg-gradient-to-br from-[#121215] via-[#121215] to-[#00E676]/10 border border-[#00E676]/30 p-4 sm:p-6 shadow-xl space-y-4 min-w-0"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-[#00E676]/15 border border-[#00E676]/35 flex items-center justify-center text-[#00E676] shrink-0">
                  <Rocket className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-mono uppercase tracking-widest text-[#00E676] font-bold block">
                    Seção 1 · Em breve em Ubatuba
                  </span>
                  <h2 className="font-display font-extrabold text-lg sm:text-xl leading-tight text-white m-0 break-words">
                    Lançamento UBT
                  </h2>
                </div>
              </div>

              <p className="text-sm text-zinc-300 leading-relaxed m-0 break-words">
                Falta muito pouco para a abertura oficial da{" "}
                <strong className="text-white">UBT Serviços</strong> em Ubatuba! Estamos nos
                ajustes finais para entregar uma plataforma feita para fortalecer a economia
                caiçara, valorizando quem trabalha e beneficiando quem mora ou visita a cidade.
              </p>

              <div className="space-y-2.5 min-w-0">
                <p className="text-[11px] font-mono uppercase tracking-wider text-zinc-400 font-bold m-0 break-words leading-relaxed">
                  Frentes já preparadas para Ubatuba: Mobilidade, Praia, Adegas, Pizzas, Diaristas, Arte &amp; Cultura e Coleta Seletiva
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="rounded-2xl bg-[#09090B]/90 border border-zinc-800 p-3.5 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-[#00E676] shrink-0">
                      <Recycle className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-white">Coleta Seletiva</div>
                      <div className="text-[11px] text-zinc-400">Impacto &amp; logística</div>
                    </div>
                  </div>

                  <div className="rounded-2xl bg-[#09090B]/90 border border-zinc-800 p-3.5 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-[#00E676] shrink-0">
                      <Bike className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-white">Mototaxistas</div>
                      <div className="text-[11px] text-zinc-400">Corridas &amp; entregas</div>
                    </div>
                  </div>

                  <div className="rounded-2xl bg-[#09090B]/90 border border-zinc-800 p-3.5 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-[#00E676] shrink-0">
                      <Car className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-white">Carros por app</div>
                      <div className="text-[11px] text-zinc-400">Mobilidade local</div>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* ============================================================== */}
            {/* SEÇÃO 2 — APADRINHAMENTO                                       */}
            {/* ============================================================== */}
            <section
              data-testid="section-apadrinhamento"
              className="rounded-3xl bg-[#121215] border border-zinc-800 p-4 sm:p-6 shadow-xl space-y-5 min-w-0"
            >
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-[#00E676]/15 border border-[#00E676]/35 flex items-center justify-center text-[#00E676] shrink-0">
                  <Handshake className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[10px] font-mono uppercase tracking-widest text-[#00E676] font-bold block">
                    Seção 2 · Compartilhe e ganhe
                  </span>
                  <h2 className="font-display font-extrabold text-lg sm:text-xl text-white m-0">
                    Seu link UBT
                  </h2>
                </div>
              </div>

              <p className="text-xs text-zinc-300 leading-relaxed m-0">
                É o seu link pessoal na UBT: quem entrar por ele garante a você uma parte do valor de compra e/ou venda de produtos e serviços dentro da plataforma.
              </p>

              {profile?.referral_link_enabled === false ? (
                <div className="rounded-2xl bg-amber-500/10 border border-amber-500/35 p-4 text-xs text-amber-200 flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    Seu link UBT está temporariamente pausado pela moderação da UBT.
                  </span>
                </div>
              ) : (
                <>
                  {/* Customizador de Vanity Slug */}
                  <form onSubmit={handleSaveSlug} className="space-y-2.5">
                    <label
                      htmlFor="founder-slug-input"
                      className="text-xs font-mono uppercase tracking-wider text-zinc-400 font-bold block break-words"
                    >
                      Personalize seu link oficial (/?ref=slug)
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2 min-w-0">
                      <div className="flex-1 min-w-0 flex items-center rounded-xl bg-[#09090B] border border-zinc-700 focus-within:border-[#00E676] px-3 h-11 overflow-hidden">
                        <span className="text-xs font-mono text-zinc-500 shrink-0 select-none truncate max-w-[48%]">
                          {appOrigin.replace(/^https?:\/\//, "")}/?ref=
                        </span>
                        <input
                          id="founder-slug-input"
                          type="text"
                          value={slugInput}
                          onChange={(e) => {
                            setSlugInput(sanitizeSlugInput(e.target.value));
                            setSlugError("");
                            setSlugSavedFeedback(false);
                          }}
                          placeholder="seu-nome-ubatuba"
                          className="flex-1 bg-transparent border-0 outline-none text-xs font-mono text-[#00E676] font-bold min-w-0"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={isSavingSlug || !isSlugDirty || !isSlugFormatValid}
                        data-testid="save-slug-btn"
                        className="h-11 px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-45 text-white font-display font-bold text-xs uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer border border-zinc-700 transition-colors"
                      >
                        {isSavingSlug ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : slugSavedFeedback ? (
                          <Check className="w-3.5 h-3.5 text-[#00E676]" />
                        ) : (
                          <Save className="w-3.5 h-3.5 text-[#00E676]" />
                        )}
                        <span>{slugSavedFeedback ? "Salvo!" : "Salvar Slug"}</span>
                      </button>
                    </div>
                    {slugError && (
                      <p className="text-xs text-rose-400 m-0 flex items-center gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        {slugError}
                      </p>
                    )}
                    {isSlugDirty && !slugError && (
                      <p className="text-[11px] font-mono text-zinc-400 m-0 break-all">
                        Prévia: <span className="text-zinc-200">{previewReferralUrl}</span>
                      </p>
                    )}
                    <p
                      data-testid="slug-persistence-notice"
                      className="text-[11px] text-zinc-400 leading-relaxed m-0 break-words"
                    >
                      Os vínculos já concluídos pelo Seu link UBT permanecem <strong className="text-zinc-200">100% garantidos</strong> na sua conta. Ao renomear seu slug, lembre-se de compartilhar o novo link atualizado.
                    </p>
                  </form>

                  {/* Link Oficial + Copiar + WhatsApp */}
                  <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono uppercase text-zinc-400 flex items-center gap-1.5">
                        <Link2 className="w-3.5 h-3.5 text-[#00E676]" />
                        Seu link UBT
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopyLink()}
                        data-testid="copy-referral-link-btn"
                        className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-semibold text-zinc-100 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {copiedLink ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-[#00E676]" />
                            <span className="text-[#00E676]">Copiado!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5 text-[#00E676]" />
                            <span>Copiar seu link UBT</span>
                          </>
                        )}
                      </button>
                    </div>

                    <div
                      data-testid="official-referral-url"
                      className="font-mono text-xs sm:text-sm text-[#00E676] break-all bg-[#121215] border border-zinc-800 rounded-xl px-3.5 py-2.5"
                    >
                      {officialReferralUrl}
                    </div>

                    <a
                      href={whatsAppShareUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="share-whatsapp-btn"
                      onClick={() =>
                        trackEvent("founder_whatsapp_share_clicked", "referral", {
                          slug: activeSlug,
                        })
                      }
                      className="w-full rounded-2xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] font-display font-extrabold uppercase min-h-[48px] px-5 py-3.5 flex items-center justify-center text-center gap-2.5 text-xs sm:text-sm leading-snug tracking-wide transition-colors shadow-lg shadow-[#00E676]/15"
                    >
                      <WhatsAppIcon className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                      <span>Compartilhar seu link UBT</span>
                    </a>
                  </div>

                  {/* Aviso transparente de Chave Pix para Padrinhos/Madrinhas */}
                  {!hasPixKey && (
                    <div
                      data-testid="referral-option-a-notice"
                      className="rounded-2xl bg-amber-500/10 border border-amber-500/35 p-4 flex flex-col gap-3.5"
                    >
                      <div className="space-y-1">
                        <div className="text-xs font-bold text-amber-200 flex items-center gap-1.5">
                          <KeyRound className="w-4 h-4 text-amber-400 shrink-0" />
                          <span>Cadastre sua Chave Pix para receber suas comissões todo dia 15</span>
                        </div>
                        <p className="text-xs text-amber-100/85 leading-relaxed m-0">
                          Seu link já está 100% ativo! Para{" "}
                          <strong className="text-white">Padrinhos e Madrinhas</strong> receberem
                          suas comissões todo dia 15 (ou dia útil subsequente), basta cadastrar uma{" "}
                          <strong className="text-white">Chave Pix</strong> no próprio CPF.
                        </p>
                      </div>
                      <button
                        type="button"
                        data-testid="open-pix-modal-from-referral-btn"
                        onClick={() => setPixModalOpen(true)}
                        className="w-full rounded-2xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] font-display font-extrabold uppercase min-h-[48px] px-5 py-3.5 flex items-center justify-center text-center gap-2.5 text-xs sm:text-sm leading-snug tracking-wide transition-colors shadow-lg shadow-[#00E676]/15 cursor-pointer border-0"
                      >
                        <KeyRound className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                        <span>Cadastrar Chave Pix agora</span>
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>

            {/* ============================================================== */}
            {/* SEÇÃO 3 — ATUALIZAÇÃO CADASTRAL                                */}
            {/* ============================================================== */}
            <section
              data-testid="section-atualizacao-cadastral"
              className="rounded-3xl bg-[#121215] border border-zinc-800 p-4 sm:p-6 shadow-xl space-y-5 min-w-0"
            >
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-[#00E676]/15 border border-[#00E676]/35 flex items-center justify-center text-[#00E676] shrink-0">
                  <ClipboardCheck className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[10px] font-mono uppercase tracking-widest text-[#00E676] font-bold block">
                    Seção 3 · Status da sua conta
                  </span>
                  <h2 className="font-display font-extrabold text-lg sm:text-xl text-white m-0">
                    Atualização Cadastral
                  </h2>
                </div>
              </div>

              {isComplementaryDone ? (
                <div
                  data-testid="cadastral-complete-card"
                  className="rounded-2xl bg-[#00E676]/10 border border-[#00E676]/35 p-5 space-y-4"
                >
                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="w-6 h-6 text-[#00E676] shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <h3 className="font-display font-extrabold text-base text-white m-0">
                        Cadastro completo! Parabéns
                      </h3>
                      <p className="text-xs sm:text-sm text-zinc-200 leading-relaxed m-0">
                        Seu perfil já está pronto para o lançamento oficial da UBT Serviços.
                      </p>
                    </div>
                  </div>

                  {/* Resumo limpo do status da Chave Pix */}
                  <div className="rounded-xl bg-[#09090B]/90 border border-zinc-800 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <span className="text-[10px] font-mono uppercase text-zinc-400 block">
                        Chave Pix (Repasses do Seu link UBT · Dia 15)
                      </span>
                      {hasPixKey ? (
                        <div className="text-xs font-semibold text-[#00E676] flex items-center gap-1.5">
                          <Check className="w-3.5 h-3.5" />
                          <span>
                            Chave Pix configurada
                            {currentPixType ? ` (${currentPixType.toUpperCase()})` : ""}
                            {currentPixKey ? ` · ${currentPixKey}` : ""}
                          </span>
                        </div>
                      ) : (
                        <div className="text-xs font-semibold text-amber-300">
                          Chave Pix ainda não informada
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      data-testid="cadastral-pix-action-btn"
                      onClick={() => setPixModalOpen(true)}
                      className="h-9 px-3.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 hover:border-[#00E676] text-xs font-semibold text-zinc-100 shrink-0 cursor-pointer"
                    >
                      {hasPixKey ? "Atualizar Chave Pix" : "Cadastrar Chave Pix"}
                    </button>
                  </div>

                  <div className="flex justify-end">
                    <Link
                      to="/atualizacao-cadastral?returnTo=/sou-fundador"
                      state={{ fromSouFundador: true }}
                      className="text-xs font-mono text-zinc-400 hover:text-[#00E676] underline"
                    >
                      Revisar bairros, praias e dados cadastrais →
                    </Link>
                  </div>
                </div>
              ) : (
                <div
                  data-testid="cadastral-incomplete-card"
                  className="rounded-2xl bg-amber-500/10 border border-amber-500/35 p-5 space-y-4"
                >
                  <div className="flex items-start gap-3">
                    <Sparkles className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <h3 className="font-display font-extrabold text-base text-white m-0">
                        Falta apenas completar seu cadastro
                      </h3>
                      <p className="text-xs sm:text-sm text-zinc-200 leading-relaxed m-0">
                        Informe seus bairros, praias e Chave Pix para deixar sua conta 100% pronta
                        para a estreia da UBT Serviços em Ubatuba.
                      </p>
                    </div>
                  </div>

                  <Link
                    to="/atualizacao-cadastral?returnTo=/sou-fundador"
                    state={{ fromSouFundador: true }}
                    data-testid="complete-cadastral-btn"
                    className="w-full rounded-2xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] font-display font-extrabold uppercase min-h-[48px] px-5 py-3.5 flex items-center justify-center text-center gap-2.5 text-xs sm:text-sm leading-snug tracking-wide transition-colors shadow-lg shadow-[#00E676]/15"
                  >
                    <ClipboardCheck className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                    <span>Completar meu cadastro</span>
                  </Link>
                </div>
              )}

              {/* Nota Informativa Clara: Mercado Pago (Prestadores) vs Chave Pix (Padrinhos/Madrinhas) */}
              <div
                data-testid="mp-vs-pix-info-note"
                className="rounded-2xl bg-[#09090B] border border-zinc-800 p-4 space-y-3"
              >
                <div className="flex items-start gap-2.5">
                  <Wallet className="w-4 h-4 text-[#00E676] shrink-0 mt-0.5" />
                  <p className="text-xs text-zinc-300 leading-relaxed m-0">
                    <strong className="text-white">Importante:</strong> o vínculo com o{" "}
                    <strong className="text-white">Mercado Pago é gratuito e obrigatório apenas para quem desejar atuar como Prestador</strong>.
                    {" "}Para{" "}
                    <strong className="text-[#00E676]">Padrinhos e Madrinhas</strong> (e
                    Associações), basta cadastrar a <strong className="text-white">Chave Pix</strong>.
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-800/80 flex-wrap">
                  {isMpConnected ? (
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#00E676]">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Conta Mercado Pago vinculada (Prestador pronto)
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setMpModalOpen(true)}
                      className="text-[11px] font-mono text-zinc-400 hover:text-[#00E676] underline bg-transparent border-0 p-0 cursor-pointer"
                    >
                      Pretende atuar como Prestador? Adiantar vínculo gratuito do Mercado Pago →
                    </button>
                  )}
                </div>
              </div>
            </section>
          </>
        )}
      </main>

      {/* Modais */}
      <PixKeyQuickModal
        isOpen={pixModalOpen}
        onClose={() => setPixModalOpen(false)}
        initialPixKey={currentPixKey}
        initialPixKeyType={currentPixType}
        onSuccess={() => {
          setPixModalOpen(false);
          setProfile((prev) => (prev ? { ...prev, possui_chave_pix: true } : prev));
          void refreshActivationStatus();
        }}
      />

      <MercadoPagoConnectModal
        isOpen={mpModalOpen}
        onClose={() => setMpModalOpen(false)}
      />

      <WelcomeFundadorModal
        isOpen={welcomeModalOpen && authState === "authenticated" && Boolean(profile)}
        onClose={() => {
          setWelcomeModalOpen(false);
          if (searchParams.has("boas-vindas")) {
            const next = new URLSearchParams(searchParams);
            next.delete("boas-vindas");
            setSearchParams(next, { replace: true });
          }
        }}
        userName={profile?.nome}
        userEmail={profile?.email}
        userId={profile?.id}
        referralCode={activeSlug}
        ctaText="Personalizar meu link / Continuar"
        onCtaClick={() => {
          setWelcomeModalOpen(false);
          if (searchParams.has("boas-vindas")) {
            const next = new URLSearchParams(searchParams);
            next.delete("boas-vindas");
            setSearchParams(next, { replace: true });
          }
          setTimeout(() => {
            const el = document.getElementById("founder-slug-input");
            if (el) {
              el.scrollIntoView({ behavior: "smooth", block: "center" });
              el.focus();
            }
          }, 120);
        }}
      />
    </div>
  );
}
