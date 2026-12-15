import { FormEvent, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import AuthTopBar from "@/components/auth/AuthTopBar";
import { supabase } from "@/lib/supabase";
import { isValidEmail } from "@/utils/masks";

type TokenValidationState =
  | { status: "loading" }
  | { status: "valid"; expiresAt?: string | null }
  | { status: "invalid"; reason: "missing" | "invalid" | "expired" | "used" | "locked" | "error" };

const INVALID_REASON_COPY: Record<
  "missing" | "invalid" | "expired" | "used" | "locked" | "error",
  { title: string; description: string }
> = {
  missing: {
    title: "Link de redefinição ausente",
    description:
      "Este endereço não contém um código válido de redefinição de senha. Solicite um novo link ao suporte da UBT.",
  },
  invalid: {
    title: "Link de redefinição inválido",
    description:
      "Não encontramos este link de redefinição de senha. Confira se o endereço foi copiado completo ou solicite um novo link ao suporte UBT.",
  },
  expired: {
    title: "Este link expirou",
    description:
      "Por segurança, links de redefinição de senha valem por 24 horas. Solicite um novo link pelo WhatsApp do suporte UBT.",
  },
  used: {
    title: "Link já utilizado",
    description:
      "Esta redefinição de senha já foi concluída anteriormente. Se precisar alterar novamente, solicite um novo link.",
  },
  locked: {
    title: "Link bloqueado por segurança",
    description:
      "Este link foi bloqueado após várias tentativas com e-mail divergente. Solicite um novo link ao suporte UBT.",
  },
  error: {
    title: "Não foi possível validar o link",
    description:
      "Ocorreu uma falha de conexão ao verificar seu link de segurança. Tente novamente em instantes.",
  },
};

async function extractInvokeErrorPayload(
  invokeError: unknown,
): Promise<Record<string, unknown> | null> {
  if (!invokeError || typeof invokeError !== "object") return null;
  const errObj = invokeError as { context?: { json?: () => Promise<unknown>; clone?: () => { json?: () => Promise<unknown> } }; message?: string };
  try {
    if (errObj.context && typeof errObj.context.clone === "function") {
      const cloned = errObj.context.clone();
      if (cloned && typeof cloned.json === "function") {
        const parsed = await cloned.json();
        if (parsed && typeof parsed === "object") {
          return parsed as Record<string, unknown>;
        }
      }
    }
    if (errObj.context && typeof errObj.context.json === "function") {
      const parsed = await errObj.context.json();
      if (parsed && typeof parsed === "object") {
        return parsed as Record<string, unknown>;
      }
    }
  } catch {
    // fallback para mensagem padrao
  }
  return null;
}

export default function RedefinirSenhaPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const token = (searchParams.get("token") || "").trim();

  const [validation, setValidation] = useState<TokenValidationState>(() =>
    token ? { status: "loading" } : { status: "invalid", reason: "missing" },
  );

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    if (!token) {
      setValidation({ status: "invalid", reason: "missing" });
      return;
    }

    let active = true;
    const validateToken = async () => {
      setValidation({ status: "loading" });
      try {
        const { data, error } = await supabase.functions.invoke("password-reset-link", {
          body: { action: "validate", token },
        });
        if (!active) return;

        if (error) {
          const payload = await extractInvokeErrorPayload(error);
          const reason = String(payload?.reason || "error");
          if (reason === "invalid" || reason === "expired" || reason === "used" || reason === "locked") {
            setValidation({ status: "invalid", reason });
          } else {
            setValidation({ status: "invalid", reason: "error" });
          }
          return;
        }

        if (data?.valid === true) {
          setValidation({ status: "valid", expiresAt: data.expires_at ?? null });
        } else {
          const reason = String(data?.reason || "invalid");
          const safeReason =
            reason === "expired" || reason === "used" || reason === "locked" ? reason : "invalid";
          setValidation({ status: "invalid", reason: safeReason });
        }
      } catch {
        if (active) {
          setValidation({ status: "invalid", reason: "error" });
        }
      }
    };

    void validateToken();
    return () => {
      active = false;
    };
  }, [token]);

  const passwordHasMinLength = password.length >= 6;
  const passwordsMatch = confirmPassword.length > 0 && password === confirmPassword;
  const passwordsMismatch = confirmPassword.length > 0 && password !== confirmPassword;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMessage("Informe o e-mail cadastrado nesta conta.");
      return;
    }
    if (!isValidEmail(trimmedEmail)) {
      setErrorMessage("Informe um e-mail válido.");
      return;
    }
    if (password.length < 6) {
      setErrorMessage("A nova senha deve ter no mínimo 6 caracteres.");
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage("As senhas informadas não coincidem.");
      return;
    }

    setSubmitting(true);
    try {
      const { data, error } = await supabase.functions.invoke("password-reset-link", {
        body: {
          action: "confirm",
          token,
          email: trimmedEmail,
          password,
          confirm_password: confirmPassword,
        },
      });

      if (error) {
        const payload = await extractInvokeErrorPayload(error);
        const reason = String(payload?.reason || "");
        const serverMsg =
          typeof payload?.error === "string" && payload.error.trim()
            ? payload.error
            : "Não foi possível redefinir a senha. Confira o e-mail cadastrado e tente novamente.";

        if (reason === "locked" || payload?.locked === true) {
          setValidation({ status: "invalid", reason: "locked" });
          return;
        }
        if (reason === "expired" || reason === "used" || reason === "invalid") {
          setValidation({ status: "invalid", reason });
          return;
        }

        setErrorMessage(serverMsg);
        return;
      }

      if (data?.ok === true) {
        setSuccess(true);
        return;
      }

      const reason = String(data?.reason || "");
      if (reason === "locked" || data?.locked === true) {
        setValidation({ status: "invalid", reason: "locked" });
        return;
      }
      if (reason === "expired" || reason === "used" || reason === "invalid") {
        setValidation({ status: "invalid", reason });
        return;
      }

      setErrorMessage(
        typeof data?.error === "string" && data.error.trim()
          ? data.error
          : "Não foi possível redefinir a senha. Tente novamente.",
      );
    } catch {
      setErrorMessage("Erro de conexão ao redefinir sua senha. Tente novamente.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[100svh] bg-[#09090B] text-zinc-100 flex flex-col px-5 pb-10">
      <div className="w-full max-w-md mx-auto">
        <AuthTopBar backTo="/login" />
      </div>

      <main className="flex-1 flex items-center justify-center py-4">
        <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-[#121215] p-6 shadow-2xl space-y-5">
          {success ? (
            <div data-testid="redefinir-senha-success" className="text-center space-y-4 py-2">
              <div className="w-16 h-16 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center mx-auto">
                <CheckCircle2 size={32} className="text-[#00E676]" />
              </div>
              <div className="space-y-1.5">
                <h1 className="font-display text-2xl font-bold text-white">
                  Senha redefinida com sucesso!
                </h1>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  Sua nova senha já está ativa. Agora você pode entrar normalmente na sua conta UBT Serviços.
                </p>
              </div>
              <button
                type="button"
                data-testid="redefinir-senha-go-login-btn"
                onClick={() => navigate("/login")}
                className="w-full h-12 rounded-xl bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <span>Ir para o Login →</span>
              </button>
            </div>
          ) : validation.status === "loading" ? (
            <div data-testid="redefinir-senha-loading" className="py-10 text-center space-y-3">
              <Loader2 size={30} className="text-[#00E676] animate-spin mx-auto" />
              <p className="font-display text-base font-bold text-white">
                Validando link de segurança...
              </p>
              <p className="text-xs text-zinc-400">
                Aguarde um instante enquanto verificamos a validade do link.
              </p>
            </div>
          ) : validation.status === "invalid" ? (
            <div data-testid="redefinir-senha-invalid" className="text-center space-y-4 py-2">
              <div className="w-16 h-16 rounded-2xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center mx-auto">
                <ShieldAlert size={30} className="text-amber-400" />
              </div>
              <div className="space-y-1.5">
                <h1 className="font-display text-xl font-bold text-white">
                  {INVALID_REASON_COPY[validation.reason].title}
                </h1>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  {INVALID_REASON_COPY[validation.reason].description}
                </p>
              </div>
              <div className="flex flex-col gap-2.5 pt-2">
                <Link
                  to="/login"
                  className="w-full h-11 rounded-xl bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-bold text-sm flex items-center justify-center gap-2 transition-colors"
                >
                  <span>Voltar para o Login</span>
                  <ArrowRight size={15} />
                </Link>
                <Link
                  to="/recuperar-senha"
                  className="w-full h-11 rounded-xl border border-zinc-800 hover:bg-zinc-900 text-zinc-300 font-semibold text-sm flex items-center justify-center transition-colors"
                >
                  Solicitar recuperação por e-mail
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center shrink-0">
                  <KeyRound size={20} className="text-[#00E676]" />
                </div>
                <div>
                  <h1 className="font-display text-xl font-bold text-white leading-tight">
                    Redefinir senha
                  </h1>
                  <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                    Para sua segurança, confirme o <strong className="text-zinc-200">e-mail cadastrado</strong> na conta e escolha sua nova senha.
                  </p>
                </div>
              </div>

              {errorMessage && (
                <div
                  role="alert"
                  data-testid="redefinir-senha-error"
                  className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/35 text-red-300 text-xs leading-relaxed flex items-start gap-2.5"
                >
                  <AlertCircle size={16} className="text-red-400 shrink-0 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {/* 1. E-mail cadastrado */}
              <div className="space-y-1.5">
                <label
                  htmlFor="reset-email"
                  className="block text-xs font-semibold text-zinc-300"
                >
                  E-mail cadastrado
                </label>
                <div className="flex items-center gap-2.5 h-12 px-3.5 rounded-xl bg-[#09090B] border border-zinc-800 focus-within:border-[#00E676] transition-colors">
                  <Mail size={16} className="text-zinc-500 shrink-0" />
                  <input
                    id="reset-email"
                    data-testid="redefinir-senha-email-input"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    placeholder="seuemail@exemplo.com"
                    className="flex-1 bg-transparent text-sm text-white placeholder:text-zinc-600 outline-none"
                  />
                </div>
              </div>

              {/* 2. Nova senha */}
              <div className="space-y-1.5">
                <label
                  htmlFor="reset-password"
                  className="block text-xs font-semibold text-zinc-300"
                >
                  Nova senha
                </label>
                <div className="flex items-center gap-2.5 h-12 px-3.5 rounded-xl bg-[#09090B] border border-zinc-800 focus-within:border-[#00E676] transition-colors">
                  <Lock size={16} className="text-zinc-500 shrink-0" />
                  <input
                    id="reset-password"
                    data-testid="redefinir-senha-password-input"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    required
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    placeholder="Mínimo de 6 caracteres"
                    className="flex-1 bg-transparent text-sm text-white placeholder:text-zinc-600 outline-none"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? "Ocultar nova senha" : "Mostrar nova senha"}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="text-zinc-400 hover:text-white p-1 cursor-pointer"
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                <p
                  className={`text-[11px] flex items-center gap-1.5 ${
                    password.length === 0
                      ? "text-zinc-500"
                      : passwordHasMinLength
                        ? "text-[#00E676]"
                        : "text-amber-400"
                  }`}
                >
                  <ShieldCheck size={12} />
                  <span>Mínimo de 6 caracteres</span>
                </p>
              </div>

              {/* 3. Repetir nova senha */}
              <div className="space-y-1.5">
                <label
                  htmlFor="reset-confirm-password"
                  className="block text-xs font-semibold text-zinc-300"
                >
                  Repetir nova senha
                </label>
                <div
                  className={`flex items-center gap-2.5 h-12 px-3.5 rounded-xl bg-[#09090B] border transition-colors ${
                    passwordsMismatch
                      ? "border-red-500/70"
                      : passwordsMatch
                        ? "border-emerald-500/70"
                        : "border-zinc-800 focus-within:border-[#00E676]"
                  }`}
                >
                  <Lock size={16} className="text-zinc-500 shrink-0" />
                  <input
                    id="reset-confirm-password"
                    data-testid="redefinir-senha-confirm-input"
                    type={showConfirmPassword ? "text" : "password"}
                    autoComplete="new-password"
                    required
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    placeholder="Digite a nova senha novamente"
                    className="flex-1 bg-transparent text-sm text-white placeholder:text-zinc-600 outline-none"
                  />
                  <button
                    type="button"
                    aria-label={showConfirmPassword ? "Ocultar confirmação de senha" : "Mostrar confirmação de senha"}
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    className="text-zinc-400 hover:text-white p-1 cursor-pointer"
                  >
                    {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                {passwordsMismatch && (
                  <p className="text-[11px] text-red-400">As senhas não coincidem.</p>
                )}
                {passwordsMatch && (
                  <p className="text-[11px] text-[#00E676]">Senhas conferem ✓</p>
                )}
              </div>

              <button
                type="submit"
                data-testid="redefinir-senha-submit-btn"
                disabled={submitting}
                className="w-full h-12 rounded-xl bg-[#00E676] hover:bg-emerald-400 disabled:opacity-50 text-zinc-950 font-display font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer mt-2"
              >
                {submitting ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    <span>Atualizando senha...</span>
                  </>
                ) : (
                  <span>Redefinir senha</span>
                )}
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
