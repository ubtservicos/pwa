import { AlertCircle, Eye, EyeOff, Fingerprint, Lock, LogIn, Mail } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import AuthTopBar from "@/components/auth/AuthTopBar";
import FormField from "@/components/auth/FormField";
import GhostButton from "@/components/auth/GhostButton";
import PrimaryButton from "@/components/auth/PrimaryButton";
import Toast from "@/components/auth/Toast";
import { useSimpleToast } from "@/hooks/useToast2";
import { isValidEmail } from "@/utils/masks";

import { supabase } from "@/lib/supabase";
import { trackEvent } from "@/services/AnalyticsService";
import { logSystem } from "@/services/LoggingService";
import { clearAccessContextCache, fetchAccessContext } from "@/hooks/useAccessContext";
import {
  hasEffectiveAdminDestination,
  isCocoCollectorOnlyAccount,
  isEntregadorOnlyAccount,
  resolveAdminDestination,
  resolvePostLoginDestination,
  sanitizePostAuthRoute,
  type AccessContextData,
} from "@/lib/accessControl";
import { PRE_LAUNCH_MODE } from "@/config/verticalFlags";
import { canBypassPreLaunchAppLock } from "@/lib/preLaunchAccess";
import {
  getStoredBiometricHints,
  isPlatformBiometricsAvailable,
  loginWithDeviceBiometrics,
} from "@/lib/webauthnBiometrics";

const Login = () => {
  const navigate = useNavigate();
  const { toast, showToast } = useSimpleToast();
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; senha?: string }>({});
  const [loginError, setLoginError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [biometricLoading, setBiometricLoading] = useState(false);

  const resolveLoginRedirect = (
    authEmail?: string | null,
    accessCtx?: AccessContextData | null,
  ): string => {
    const staffEstabs = (accessCtx?.establishment_memberships || []).filter(
      (m) => Boolean(m?.estabelecimento_id) && m.role !== "prestador",
    );
    const activeAdminAssocs = (accessCtx?.memberships || []).filter(
      (m) => m.role !== "prestador",
    );

    if (accessCtx?.is_cnpj) {
      if (activeAdminAssocs.length === 0 && staffEstabs.length > 0) {
        return `/app/estabelecimento/${staffEstabs[0].estabelecimento_id}/home`;
      }
      if (hasEffectiveAdminDestination(accessCtx)) {
        return sanitizePostAuthRoute(resolveAdminDestination(accessCtx), accessCtx, "/app/home");
      }
      return "/app/home";
    }

    const bypassPreLaunch = canBypassPreLaunchAppLock({
      email: authEmail || accessCtx?.email,
      isSuperAdmin: accessCtx?.global_role === "super_admin",
    });
    if (bypassPreLaunch) {
      return "/app/home";
    }

    // Membro de equipe interna (gestao/gerencia/colaborador) entra no App do Estabelecimento
    if (staffEstabs.length > 0) {
      return `/app/estabelecimento/${staffEstabs[0].estabelecimento_id}/home`;
    }

    // Coletor PF da Côco & Cia (coleta_seletiva:prestador) vai direto para a Central de Coletas (sem /sou-fundador)
    if (isCocoCollectorOnlyAccount(accessCtx)) {
      return "/app/prestador/coco/online";
    }

    // Entregador (role='prestador') entra no App PF padrão (Início / Gerenciar / Config), sem shell de loja
    if (isEntregadorOnlyAccount(accessCtx)) {
      return "/app/home";
    }

    return accessCtx
      ? resolvePostLoginDestination(accessCtx)
      : PRE_LAUNCH_MODE
        ? "/sou-fundador"
        : "/app/home";
  };

  // Se o usuário já possui sessão autenticada persistida no Supabase (ex.: PWA instalado),
  // redireciona automaticamente sem exigir novo login.
  useEffect(() => {
    let cancelled = false;
    const checkPersistedSession = async () => {
      try {
        if (!supabase?.auth || typeof supabase.auth.getSession !== "function") return;
        const { data } = await supabase.auth.getSession();
        if (!data?.session?.user || cancelled) return;

        clearAccessContextCache();
        const accessCtx = await fetchAccessContext(true);
        if (cancelled) return;

        const dest = resolveLoginRedirect(data.session.user.email, accessCtx);
        navigate(dest, { replace: true });
      } catch {
        // Permanece na tela de login
      }
    };

    void checkPersistedSession();
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  const validate = () => {
    const next: { email?: string; senha?: string } = {};
    if (!email) next.email = "Informe seu e-mail";
    else if (!isValidEmail(email)) next.email = "E-mail inválido";
    if (!senha) next.senha = "Informe sua senha";
    else if (senha.length < 6) next.senha = "Mínimo 6 caracteres";
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoginError(false);
    if (!validate()) return;
    setLoading(true);
    const startTime = Date.now();
    logSystem("INFO", "AUTH", "login_submit", "started", undefined, undefined, undefined, { email });
    
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password: senha,
      });

      const duration = Date.now() - startTime;

      if (error) {
        setLoginError(true);
        showToast("Credenciais inválidas. Por favor, verifique seu e-mail e senha. ❌");
        trackEvent("login_failed", "ux", { reason: error.message });
        logSystem("WARNING", "AUTH", "login_submit", "failed", duration, error.message, error.status?.toString() || "AUTH_FAILED", { email });
      } else if (data?.user) {
        // Verifica bloqueio administrativo ativo antes de prosseguir
        const { data: blockCheck } = await supabase
          .from("usuarios")
          .select("is_blocked, blocked_until, block_duration_label, blocked_reason")
          .eq("id", data.user.id)
          .maybeSingle();

        const isBlockActive =
          Boolean(blockCheck?.is_blocked) &&
          (!blockCheck?.blocked_until || new Date(blockCheck.blocked_until).getTime() > Date.now());

        if (isBlockActive) {
          await supabase.auth.signOut().catch(() => {});
          const untilText = blockCheck?.blocked_until
            ? `até ${new Date(blockCheck.blocked_until).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}`
            : "por tempo indefinido";
          const reasonSuffix = blockCheck?.blocked_reason ? ` Motivo: ${blockCheck.blocked_reason}` : "";
          setLoginError(true);
          showToast(`Conta bloqueada ${untilText}.${reasonSuffix}`);
          setLoading(false);
          return;
        }

        trackEvent("login", "ux", { user_id: data.user.id });
        logSystem("INFO", "AUTH", "login_submit", "success", duration, undefined, undefined, { email });

        // Resolução unificada via get_my_access_context() + exceção pré-lançamento
        clearAccessContextCache();
        const accessCtx = await fetchAccessContext(true);
        const dest = resolveLoginRedirect(data.user.email || email, accessCtx);
        console.log("[Login] Autenticado com sucesso.", {
          role: accessCtx?.global_role ?? "usuario",
          is_cnpj: accessCtx?.is_cnpj ?? false,
          dest,
        });
        navigate(dest, { replace: true });
      }
    } catch (error: any) {
      const duration = Date.now() - startTime;
      setLoginError(true);
      trackEvent("login_failed", "ux", { reason: error?.message });
      logSystem("ERROR", "AUTH", "login_submit", "failed", duration, error?.message, "UNEXPECTED_ERROR", { email });
    } finally {
      setLoading(false);
    }
  };

  const handleBiometricLogin = async () => {
    if (biometricLoading || loading) return;
    setLoginError(false);
    setBiometricLoading(true);
    try {
      const supported = await isPlatformBiometricsAvailable();
      if (!supported) {
        showToast("Este aparelho ou navegador não suporta login por biometria.");
        return;
      }

      const hints = getStoredBiometricHints();
      const result = await loginWithDeviceBiometrics(email.trim() || hints.emailHint || undefined);

      trackEvent("login", "ux", { method: "webauthn_biometrics", email: result.email });
      clearAccessContextCache();
      const accessCtx = await fetchAccessContext(true);
      const dest = resolveLoginRedirect(result.email, accessCtx);
      navigate(dest, { replace: true });
    } catch (err: any) {
      showToast(
        err?.message ||
          "Nenhuma biometria vinculada a este aparelho ainda. Entre com e-mail e senha uma primeira vez e ative em Configurações.",
      );
    } finally {
      setBiometricLoading(false);
    }
  };

  return (
    <div className="min-h-[100svh] bg-navy text-white flex flex-col px-6 overflow-hidden">
      <AuthTopBar backTo="/" />

      <main className="flex-1 flex flex-col">
        <div className="mt-10">
          <div
            className="w-14 h-14 rounded-2xl flex items-center justify-center"
            style={{ background: "hsl(var(--green) / 0.12)" }}
          >
            <LogIn size={28} className="text-green" />
          </div>
          <h1 className="font-display font-extrabold text-[26px] leading-tight text-white mt-4">
            Bem-vindo de volta.
          </h1>
          <p className="font-sans text-sm text-white/60 mt-1.5">
            Entre com seu e-mail e senha ou use a biometria.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-8 flex flex-col gap-4" noValidate>
          <FormField
            label="E-mail"
            icon={Mail}
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="seu@email.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={errors.email}
            disabled={loading}
          />

          <FormField
            label="Senha"
            icon={Lock}
            type={showPwd ? "text" : "password"}
            autoComplete="current-password"
            placeholder="••••••••"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            error={errors.senha}
            disabled={loading}
            rightSlot={
              <button
                type="button"
                onClick={() => setShowPwd((v) => !v)}
                aria-label={showPwd ? "Ocultar senha" : "Mostrar senha"}
                className="text-white/40 hover:text-white/70 transition-colors"
              >
                {showPwd ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            }
          />

          <div className="-mt-2 flex justify-end">
            <Link
              to="/recuperar-senha"
              className="font-sans text-[13px] text-green hover:text-green-dark"
            >
              Esqueci minha senha
            </Link>
          </div>

          {loginError && (
            <div
              className="flex items-center gap-2.5 rounded-[10px] px-3 py-3 border"
              style={{
                background: "hsl(var(--red) / 0.10)",
                borderColor: "hsl(var(--red))",
              }}
            >
              <AlertCircle size={16} className="text-[hsl(var(--red))] shrink-0" />
              <span className="font-sans text-[13px] text-[hsl(var(--red))]">
                E-mail ou senha incorretos.
              </span>
            </div>
          )}

          <PrimaryButton
            type="submit"
            loading={loading}
            loadingText="Entrando..."
            className="mt-1"
          >
            Entrar
          </PrimaryButton>
        </form>

        <div className="flex items-center gap-3 my-7">
          <div className="flex-1 h-px bg-white/10" />
          <span className="font-sans text-[12px] text-white/40">ou</span>
          <div className="flex-1 h-px bg-white/10" />
        </div>

        <div className="flex flex-col gap-3">
          <GhostButton
            data-testid="login-biometrics-btn"
            disabled={biometricLoading || loading}
            onClick={handleBiometricLogin}
          >
            <Fingerprint size={20} className="text-green" />
            {biometricLoading ? "Validando biometria..." : "Acessar com biometria"}
          </GhostButton>
        </div>

        <div className="mt-auto pt-8 pb-6 text-center">
          <span className="font-sans text-sm text-white/55">Não tem conta? </span>
          <button
            type="button"
            onClick={() => navigate("/cadastro")}
            className="font-sans text-sm font-semibold text-green hover:text-green-dark"
          >
            Cadastre-se
          </button>
        </div>
      </main>

      <Toast message={toast.msg} visible={toast.visible} />
    </div>
  );
};

export default Login;
