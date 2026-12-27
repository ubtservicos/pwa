import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  Smartphone,
  User,
  X,
} from "lucide-react";
import {
  PROVIDER_LANDING_CATALOG,
  PROVIDER_LANDING_LIST,
  type CommercialDefaultAccountMode,
  type ProviderLandingSlug,
} from "./providerLandingCatalog";
import {
  generateReferralSlug,
  isValidCNPJ,
  isValidCPF,
  maskCNPJ,
  maskCPF,
  maskPhone,
} from "@/utils/masks";
import { translateFriendlySignupError } from "@/lib/friendlyAuthErrors";
import {
  PRIVACY_POLICY_DOC,
  TERMS_OF_USE_DOC,
  type LegalDocumentKey,
} from "@/content/legalDocuments";

export interface CommercialSignupPayload {
  accountMode: CommercialDefaultAccountMode;
  categoriaSlug: ProviderLandingSlug;
  nome: string;
  cpf: string;
  razaoSocial: string;
  cnpj: string;
  responsavelNome: string;
  responsavelCpf: string;
  telefone: string;
  email: string;
  senha: string;
}

export interface CommercialSignupResult {
  ok: boolean;
  userId?: string | null;
  hasSession?: boolean;
  errorMessage?: string;
  showLoginShortcut?: boolean;
}

export interface CommercialInlineSignupFormProps {
  initialSlug: ProviderLandingSlug;
  theme?: "light" | "dark";
  /** Opcional para testes unitários determinísticos (em produção usa dynamic import de @/lib/supabase somente no onSubmit). */
  onSubmitOverride?: (payload: CommercialSignupPayload) => Promise<CommercialSignupResult>;
}

const RECENT_FOUNDER_SIGNUP_STORAGE_KEY = "ubt_recent_founder_signup";
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function executeDefaultCommercialSignup(
  payload: CommercialSignupPayload,
): Promise<CommercialSignupResult> {
  // Dynamic import garante ZERO carregamento/execução do cliente Supabase no mount anônimo
  const { supabase } = await import("@/lib/supabase");

  const isPF = payload.accountMode === "pessoa_fisica";
  const cleanEmail = payload.email.trim().toLowerCase();
  const cleanCpf = payload.cpf.replace(/\D/g, "");
  const cleanCnpj = payload.cnpj.replace(/\D/g, "");
  const cleanRespCpf = payload.responsavelCpf.replace(/\D/g, "");
  const nomeFinal = isPF ? payload.nome.trim() : payload.razaoSocial.trim();
  const tipoPessoa = isPF ? "PF" : "PJ";
  const tipoCadastro = isPF ? "pf" : "estabelecimento";
  const authRole = isPF ? "morador" : "estabelecimento";
  const usuariosRole = isPF ? "tomador" : "estabelecimento";
  const nowIso = new Date().toISOString();
  const generatedRefSlug = generateReferralSlug(
    nomeFinal,
    cleanCpf || cleanCnpj || cleanEmail,
  );

  const { data: authData, error: authError } = await supabase.auth.signUp({
    email: cleanEmail,
    password: payload.senha,
    options: {
      data: {
        nome: nomeFinal,
        full_name: nomeFinal,
        tipo_pessoa: tipoPessoa,
        tipo_cadastro: tipoCadastro,
        cpf: isPF ? cleanCpf : cleanRespCpf,
        cnpj: isPF ? null : cleanCnpj,
        telefone: payload.telefone.trim(),
        role: authRole,
        perfil: [authRole],
        categoria_interesse: payload.categoriaSlug,
        origem_comercial: "landing_publica",
        padrinho_id: null,
        indicado_por_estabelecimento_id: null,
        referral_slug: null,
      },
    },
  });

  if (authError) {
    const friendly = translateFriendlySignupError(authError);
    return {
      ok: false,
      errorMessage: friendly.message,
      showLoginShortcut: friendly.showLoginShortcut,
    };
  }

  const createdUser = authData?.user ?? null;
  const hasSession = Boolean(authData?.session?.access_token);

  if (!createdUser?.id) {
    return {
      ok: false,
      errorMessage: "Não foi possível concluir o cadastro agora. Tente novamente em instantes.",
      showLoginShortcut: false,
    };
  }

  // Sincronização não-bloqueante de public.usuarios, public.profiles e estabelecimento (espelho do CadastroForm)
  try {
    await supabase.from("usuarios").upsert(
      {
        id: createdUser.id,
        nome: nomeFinal,
        email: cleanEmail,
        tipo_pessoa: tipoPessoa,
        role: usuariosRole,
        cpf: isPF ? cleanCpf : cleanRespCpf,
        cnpj: isPF ? null : cleanCnpj,
        telefone: payload.telefone.trim(),
        status: "active",
        cadastro_completo: isPF,
        onboard_completed_at: nowIso,
        welcome_modal_seen_at: null,
        padrinho_id: null,
        metadata: {
          tipo_cadastro: tipoCadastro,
          referral_slug: generatedRefSlug || null,
          razao_social: isPF ? null : payload.razaoSocial.trim(),
          responsavel_legal: isPF ? null : payload.responsavelNome.trim(),
          cnpj: isPF ? null : cleanCnpj,
          origem: "landing_comercial",
          categoria_interesse: payload.categoriaSlug,
        },
      },
      { onConflict: "id" },
    );
  } catch {
    // non-blocking sync
  }

  try {
    await supabase.from("profiles").upsert(
      {
        id: createdUser.id,
        name: nomeFinal,
        cpf: isPF ? cleanCpf : cleanRespCpf,
        phone: payload.telefone.trim(),
        onboard_completed_at: nowIso,
        updated_at: nowIso,
      },
      { onConflict: "id" },
    );
  } catch {
    // non-blocking sync
  }

  if (!isPF && typeof (supabase as any).rpc === "function") {
    try {
      await (supabase as any).rpc("register_pending_estabelecimento_from_signup", {
        p_nome_fantasia: nomeFinal,
        p_razao_social: payload.razaoSocial.trim(),
        p_cnpj: cleanCnpj,
        p_responsavel_nome: payload.responsavelNome.trim(),
        p_responsavel_cpf: cleanRespCpf,
        p_email: cleanEmail,
        p_telefone: payload.telefone.trim(),
        p_owner_user_id: createdUser.id,
      });
    } catch {
      // non-blocking sync
    }
  }

  try {
    sessionStorage.setItem(
      RECENT_FOUNDER_SIGNUP_STORAGE_KEY,
      JSON.stringify({
        id: createdUser.id,
        waitlistId: null,
        nome: nomeFinal,
        email: cleanEmail,
        referral_code: generatedRefSlug,
        tipoCadastro,
        createdAt: Date.now(),
      }),
    );
    if (isPF) {
      sessionStorage.setItem("ubt_show_welcome_onboard_modal", "1");
    }
  } catch {
    // ignore storage errors
  }

  return {
    ok: true,
    userId: createdUser.id,
    hasSession,
  };
}

export default function CommercialInlineSignupForm({
  initialSlug,
  theme = "light",
  onSubmitOverride,
}: CommercialInlineSignupFormProps) {
  const isLight = theme === "light";
  const initialConfig = PROVIDER_LANDING_CATALOG[initialSlug];
  const [selectedSlug, setSelectedSlug] = useState<ProviderLandingSlug>(initialSlug);
  const [accountMode, setAccountMode] = useState<CommercialDefaultAccountMode>(
    initialConfig.defaultAccountMode,
  );

  const [nome, setNome] = useState("");
  const [cpf, setCpf] = useState("");
  const [razaoSocial, setRazaoSocial] = useState("");
  const [cnpj, setCnpj] = useState("");
  const [responsavelNome, setResponsavelNome] = useState("");
  const [responsavelCpf, setResponsavelCpf] = useState("");
  const [telefone, setTelefone] = useState("");
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [confirmarSenha, setConfirmarSenha] = useState("");
  const [acceptLgpd, setAcceptLgpd] = useState(true);

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitErrorShowLogin, setSubmitErrorShowLogin] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successState, setSuccessState] = useState<{
    hasSession: boolean;
    email: string;
    accountMode: CommercialDefaultAccountMode;
  } | null>(null);
  const [openLegalDoc, setOpenLegalDoc] = useState<LegalDocumentKey | null>(null);

  useEffect(() => {
    const nextCfg = PROVIDER_LANDING_CATALOG[initialSlug];
    setSelectedSlug(initialSlug);
    setAccountMode(nextCfg.defaultAccountMode);
    setFieldErrors({});
    setSubmitError(null);
    setSubmitErrorShowLogin(false);
  }, [initialSlug]);

  const activeConfig = PROVIDER_LANDING_CATALOG[selectedSlug];
  const isPF = accountMode === "pessoa_fisica";

  const handleCategoryChange = (nextSlug: ProviderLandingSlug) => {
    setSelectedSlug(nextSlug);
    setAccountMode(PROVIDER_LANDING_CATALOG[nextSlug].defaultAccountMode);
    setFieldErrors({});
  };

  const validateForm = (): Record<string, string> => {
    const errs: Record<string, string> = {};

    if (isPF) {
      if (nome.trim().length < 3) {
        errs.nome = "Informe seu nome completo (mínimo 3 caracteres).";
      }
      const cleanCpf = cpf.replace(/\D/g, "");
      if (cleanCpf.length !== 11 || !isValidCPF(cpf)) {
        errs.cpf = "CPF inválido. Verifique os 11 dígitos.";
      }
    } else {
      if (razaoSocial.trim().length < 2) {
        errs.razaoSocial = "Informe o nome do estabelecimento ou Razão Social.";
      }
      const cleanCnpj = cnpj.replace(/\D/g, "");
      if (cleanCnpj.length !== 14 || !isValidCNPJ(cnpj)) {
        errs.cnpj = "CNPJ inválido. Verifique os 14 dígitos.";
      }
      if (responsavelNome.trim().length < 3) {
        errs.responsavelNome = "Informe o nome completo do responsável legal.";
      }
      const cleanRespCpf = responsavelCpf.replace(/\D/g, "");
      if (cleanRespCpf.length !== 11 || !isValidCPF(responsavelCpf)) {
        errs.responsavelCpf = "CPF do responsável inválido.";
      }
    }

    const cleanPhone = telefone.replace(/\D/g, "");
    if (cleanPhone.length < 10) {
      errs.telefone = "Informe um WhatsApp válido com DDD.";
    }

    if (!EMAIL_REGEX.test(email.trim())) {
      errs.email = "Informe um e-mail válido.";
    }

    if (senha.length < 6) {
      errs.senha = "A senha deve conter no mínimo 6 caracteres.";
    }

    if (confirmarSenha !== senha || confirmarSenha.length === 0) {
      errs.confirmarSenha = "As senhas não conferem.";
    }

    if (!acceptLgpd) {
      errs.acceptLgpd = "Você precisa aceitar os Termos de Uso e a Política de Privacidade.";
    }

    return errs;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSubmitErrorShowLogin(false);

    const validationErrors = validateForm();
    setFieldErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    setIsSubmitting(true);
    try {
      const payload: CommercialSignupPayload = {
        accountMode,
        categoriaSlug: selectedSlug,
        nome,
        cpf,
        razaoSocial,
        cnpj,
        responsavelNome,
        responsavelCpf,
        telefone,
        email,
        senha,
      };
      const executor = onSubmitOverride || executeDefaultCommercialSignup;
      const result = await executor(payload);

      if (!result.ok) {
        setSubmitError(
          result.errorMessage ||
            "Não foi possível concluir seu cadastro agora. Tente novamente.",
        );
        setSubmitErrorShowLogin(Boolean(result.showLoginShortcut));
        return;
      }

      setSuccessState({
        hasSession: Boolean(result.hasSession),
        email: email.trim().toLowerCase(),
        accountMode,
      });
    } catch (err) {
      const friendly = translateFriendlySignupError(err);
      setSubmitError(friendly.message);
      setSubmitErrorShowLogin(friendly.showLoginShortcut);
    } finally {
      setIsSubmitting(false);
    }
  };

  const legalDoc = openLegalDoc === "terms" ? TERMS_OF_USE_DOC : openLegalDoc === "privacy" ? PRIVACY_POLICY_DOC : null;

  const labelClass = isLight
    ? "mb-1.5 block text-xs font-bold text-slate-800"
    : "mb-1.5 block text-xs font-bold text-zinc-200";
  const inputBaseClass = isLight
    ? "w-full rounded-xl border border-slate-300 bg-white py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
    : "w-full rounded-xl border border-zinc-700 bg-zinc-900 py-3 text-sm text-white placeholder:text-zinc-500 focus:border-[#00E676] focus:outline-none";
  const errClass = isLight
    ? "mt-1 text-xs font-semibold text-rose-700"
    : "mt-1 text-xs font-semibold text-rose-400";
  const iconClass = isLight
    ? "pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
    : "pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500";
  const primaryBtnClass = isLight
    ? "flex w-full items-center justify-center gap-2 rounded-2xl bg-[#059669] px-6 py-4 text-sm font-black text-white shadow-lg shadow-emerald-600/25 transition hover:bg-[#047857] disabled:cursor-not-allowed disabled:opacity-60"
    : "flex w-full items-center justify-center gap-2 rounded-2xl bg-[#00E676] px-6 py-4 text-sm font-black text-zinc-950 shadow-lg shadow-[#00E676]/25 transition hover:bg-[#19f088] disabled:cursor-not-allowed disabled:opacity-60";

  return (
    <section
      id="cadastro-parceiro"
      data-testid="commercial-inline-signup-section"
      className={
        isLight
          ? "mt-10 scroll-mt-20 overflow-hidden rounded-3xl border-2 border-emerald-200 bg-gradient-to-b from-[#F0FDF4] via-white to-[#F8FAFC] p-5 shadow-xl shadow-emerald-950/5 sm:mt-14 sm:p-8"
          : "mt-10 scroll-mt-20 overflow-hidden rounded-3xl border border-[#00E676]/40 bg-gradient-to-b from-[#121614] via-[#121215] to-[#0B0B0E] p-5 shadow-2xl shadow-[#00E676]/10 sm:mt-14 sm:p-8"
      }
    >
      {/* Cabeçalho persuasivo */}
      <div className="mx-auto max-w-2xl text-center">
        <span
          className={
            isLight
              ? "inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-100/80 px-3.5 py-1 text-[11px] font-extrabold uppercase tracking-wider text-emerald-800"
              : "inline-flex items-center gap-1.5 rounded-full border border-[#00E676]/40 bg-[#00E676]/15 px-3.5 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#00E676]"
          }
        >
          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
          Cadastro 100% Gratuito · R$ 0 Mensalidade · Sem Fidelidade
        </span>

        <h2
          className={
            isLight
              ? "mt-3 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl"
              : "mt-3 text-2xl font-black tracking-tight text-white sm:text-3xl"
          }
        >
          Cadastre-se agora como {activeConfig.shortLabel} na UBT Serviços
        </h2>

        <p
          className={
            isLight
              ? "mt-2 text-sm leading-relaxed text-slate-600"
              : "mt-2 text-sm leading-relaxed text-zinc-300"
          }
        >
          Preencha em menos de 2 minutos e já deixe sua conta pronta para faturar em Ubatuba.
        </p>
      </div>

      {successState ? (
        <div
          data-testid="commercial-signup-success"
          className={
            isLight
              ? "mx-auto mt-6 max-w-xl rounded-3xl border border-emerald-200 bg-white p-6 text-center shadow-lg sm:p-8"
              : "mx-auto mt-6 max-w-xl rounded-3xl border border-[#00E676]/40 bg-zinc-950/90 p-6 text-center sm:p-8"
          }
        >
          <div
            className={
              isLight
                ? "mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-emerald-300 bg-emerald-50 text-emerald-600"
                : "mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-[#00E676]/40 bg-[#00E676]/15 text-[#00E676]"
            }
          >
            <CheckCircle2 className="h-8 w-8" />
          </div>
          <h3 className={`mt-4 text-2xl font-black ${isLight ? "text-slate-900" : "text-white"}`}>
            Cadastro realizado com sucesso!
          </h3>
          {successState.hasSession ? (
            <>
              <p className={`mt-2 text-sm leading-relaxed ${isLight ? "text-slate-600" : "text-zinc-300"}`}>
                Sua conta para <strong className={isLight ? "text-slate-900" : "text-white"}>{activeConfig.title}</strong> já está ativa em Ubatuba. Agora entre no app para ativar sua operação e começar a receber.
              </p>
              <div className="mt-6 flex flex-col gap-3">
                <Link
                  to={
                    successState.accountMode === "pessoa_fisica"
                      ? "/app/home?boas-vindas=1"
                      : "/app/home"
                  }
                  data-testid="commercial-signup-enter-app-cta"
                  className={primaryBtnClass}
                >
                  Entrar no App e Configurar Meu Perfil
                  <ArrowRight className="h-4 w-4 shrink-0" />
                </Link>
                <Link
                  to="/login"
                  className={
                    isLight
                      ? "text-xs font-semibold text-slate-600 underline-offset-4 hover:text-slate-900 hover:underline"
                      : "text-xs font-semibold text-zinc-400 underline-offset-4 hover:text-white hover:underline"
                  }
                >
                  Já tem conta? Entrar
                </Link>
              </div>
            </>
          ) : (
            <>
              <p className={`mt-2 text-sm leading-relaxed ${isLight ? "text-slate-600" : "text-zinc-300"}`}>
                Enviamos um link de confirmação para{" "}
                <strong className={isLight ? "text-slate-900" : "text-white"}>{successState.email}</strong>. Confirme seu e-mail (verifique também o spam) e entre na sua conta para configurar seu perfil de{" "}
                <strong className={isLight ? "text-emerald-700" : "text-[#00E676]"}>{activeConfig.shortLabel}</strong>.
              </p>
              <div className="mt-6 flex flex-col gap-3">
                <Link
                  to="/login"
                  data-testid="commercial-signup-go-login-cta"
                  className={primaryBtnClass}
                >
                  Ir para Login
                  <ArrowRight className="h-4 w-4 shrink-0" />
                </Link>
              </div>
            </>
          )}
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          noValidate
          data-testid="commercial-inline-signup-form"
          className={
            isLight
              ? "mx-auto mt-6 max-w-xl space-y-5 rounded-3xl border border-slate-200 bg-white p-5 shadow-lg shadow-slate-900/5 sm:p-7"
              : "mx-auto mt-6 max-w-xl space-y-5 rounded-3xl border border-zinc-800 bg-zinc-950/90 p-5 sm:p-7"
          }
        >
          {/* Selo visual da categoria pré-selecionada + opção de alternar */}
          <div
            className={
              isLight
                ? "flex flex-col gap-2 rounded-2xl border border-emerald-200 bg-[#F0FDF4] p-3.5 sm:flex-row sm:items-center sm:justify-between"
                : "flex flex-col gap-2 rounded-2xl border border-zinc-800 bg-[#121215] p-3.5 sm:flex-row sm:items-center sm:justify-between"
            }
          >
            <div className="flex items-center gap-2">
              <span className="text-lg">{activeConfig.badgeEmoji}</span>
              <div>
                <div
                  className={
                    isLight
                      ? "text-[11px] font-bold uppercase tracking-wider text-emerald-700"
                      : "text-[11px] font-bold uppercase tracking-wider text-[#00E676]"
                  }
                >
                  Categoria selecionada
                </div>
                <div
                  data-testid="commercial-signup-selected-category"
                  className={`text-sm font-extrabold ${isLight ? "text-slate-900" : "text-white"}`}
                >
                  Categoria: {activeConfig.shortLabel}
                </div>
              </div>
            </div>
            <label className={`flex items-center gap-2 text-xs ${isLight ? "text-slate-600" : "text-zinc-400"}`}>
              <span className="sr-only">Alterar categoria</span>
              <select
                aria-label="Categoria do cadastro"
                data-testid="commercial-signup-category-select"
                value={selectedSlug}
                onChange={(e) => handleCategoryChange(e.target.value as ProviderLandingSlug)}
                className={
                  isLight
                    ? "rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 focus:border-emerald-600 focus:outline-none"
                    : "rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-bold text-white focus:border-[#00E676] focus:outline-none"
                }
              >
                {PROVIDER_LANDING_LIST.map((item) => (
                  <option key={item.slug} value={item.slug}>
                    {item.badgeEmoji} {item.shortLabel}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Seletor de Tipo de Conta (espelhando /cadastro: Pessoa Física vs Estabelecimento PJ) */}
          <div
            className="grid grid-cols-2 gap-2"
            role="group"
            aria-label="Tipo de cadastro"
          >
            <button
              type="button"
              data-testid="commercial-mode-pf"
              aria-pressed={isPF}
              onClick={() => {
                setAccountMode("pessoa_fisica");
                setFieldErrors({});
              }}
              className={`flex items-center justify-center gap-2 rounded-2xl border px-3 py-2.5 text-xs font-extrabold transition ${
                isPF
                  ? isLight
                    ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                    : "border-[#00E676] bg-[#00E676]/15 text-[#00E676]"
                  : isLight
                    ? "border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300"
                    : "border-zinc-800 bg-zinc-900/70 text-zinc-300 hover:border-zinc-600"
              }`}
            >
              <User className="h-4 w-4 shrink-0" />
              Pessoa Física (CPF)
            </button>
            <button
              type="button"
              data-testid="commercial-mode-pj"
              aria-pressed={!isPF}
              onClick={() => {
                setAccountMode("estabelecimento");
                setFieldErrors({});
              }}
              className={`flex items-center justify-center gap-2 rounded-2xl border px-3 py-2.5 text-xs font-extrabold transition ${
                !isPF
                  ? isLight
                    ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                    : "border-[#00E676] bg-[#00E676]/15 text-[#00E676]"
                  : isLight
                    ? "border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300"
                    : "border-zinc-800 bg-zinc-900/70 text-zinc-300 hover:border-zinc-600"
              }`}
            >
              <Building2 className="h-4 w-4 shrink-0" />
              Estabelecimento (CNPJ)
            </button>
          </div>

          {/* Campos PF ou PJ */}
          {isPF ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="commercial-nome" className={labelClass}>
                  Nome completo *
                </label>
                <div className="relative">
                  <User className={iconClass} />
                  <input
                    id="commercial-nome"
                    data-testid="commercial-input-nome"
                    type="text"
                    autoComplete="name"
                    placeholder="Ex.: João Silva"
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                    className={`${inputBaseClass} pl-10 pr-3.5`}
                  />
                </div>
                {fieldErrors.nome && <p className={errClass}>{fieldErrors.nome}</p>}
              </div>

              <div>
                <label htmlFor="commercial-cpf" className={labelClass}>
                  CPF *
                </label>
                <input
                  id="commercial-cpf"
                  data-testid="commercial-input-cpf"
                  type="text"
                  inputMode="numeric"
                  placeholder="000.000.000-00"
                  value={cpf}
                  onChange={(e) => setCpf(maskCPF(e.target.value))}
                  className={`${inputBaseClass} px-3.5`}
                />
                {fieldErrors.cpf && <p className={errClass}>{fieldErrors.cpf}</p>}
              </div>

              <div>
                <label htmlFor="commercial-telefone" className={labelClass}>
                  WhatsApp / Telefone *
                </label>
                <div className="relative">
                  <Smartphone className={iconClass} />
                  <input
                    id="commercial-telefone"
                    data-testid="commercial-input-telefone"
                    type="tel"
                    autoComplete="tel"
                    placeholder="(12) 99999-9999"
                    value={telefone}
                    onChange={(e) => setTelefone(maskPhone(e.target.value))}
                    className={`${inputBaseClass} pl-10 pr-3.5`}
                  />
                </div>
                {fieldErrors.telefone && <p className={errClass}>{fieldErrors.telefone}</p>}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="commercial-razao" className={labelClass}>
                  Nome do Estabelecimento / Razão Social *
                </label>
                <div className="relative">
                  <Building2 className={iconClass} />
                  <input
                    id="commercial-razao"
                    data-testid="commercial-input-razao"
                    type="text"
                    placeholder={`Ex.: ${activeConfig.shortLabel} do Litoral`}
                    value={razaoSocial}
                    onChange={(e) => setRazaoSocial(e.target.value)}
                    className={`${inputBaseClass} pl-10 pr-3.5`}
                  />
                </div>
                {fieldErrors.razaoSocial && <p className={errClass}>{fieldErrors.razaoSocial}</p>}
              </div>

              <div>
                <label htmlFor="commercial-cnpj" className={labelClass}>
                  CNPJ *
                </label>
                <input
                  id="commercial-cnpj"
                  data-testid="commercial-input-cnpj"
                  type="text"
                  inputMode="numeric"
                  placeholder="00.000.000/0001-00"
                  value={cnpj}
                  onChange={(e) => setCnpj(maskCNPJ(e.target.value))}
                  className={`${inputBaseClass} px-3.5`}
                />
                {fieldErrors.cnpj && <p className={errClass}>{fieldErrors.cnpj}</p>}
              </div>

              <div>
                <label htmlFor="commercial-telefone" className={labelClass}>
                  WhatsApp comercial *
                </label>
                <div className="relative">
                  <Smartphone className={iconClass} />
                  <input
                    id="commercial-telefone"
                    data-testid="commercial-input-telefone"
                    type="tel"
                    autoComplete="tel"
                    placeholder="(12) 99999-9999"
                    value={telefone}
                    onChange={(e) => setTelefone(maskPhone(e.target.value))}
                    className={`${inputBaseClass} pl-10 pr-3.5`}
                  />
                </div>
                {fieldErrors.telefone && <p className={errClass}>{fieldErrors.telefone}</p>}
              </div>

              <div>
                <label htmlFor="commercial-resp-nome" className={labelClass}>
                  Nome do responsável legal *
                </label>
                <input
                  id="commercial-resp-nome"
                  data-testid="commercial-input-resp-nome"
                  type="text"
                  placeholder="Nome completo"
                  value={responsavelNome}
                  onChange={(e) => setResponsavelNome(e.target.value)}
                  className={`${inputBaseClass} px-3.5`}
                />
                {fieldErrors.responsavelNome && (
                  <p className={errClass}>{fieldErrors.responsavelNome}</p>
                )}
              </div>

              <div>
                <label htmlFor="commercial-resp-cpf" className={labelClass}>
                  CPF do responsável *
                </label>
                <input
                  id="commercial-resp-cpf"
                  data-testid="commercial-input-resp-cpf"
                  type="text"
                  inputMode="numeric"
                  placeholder="000.000.000-00"
                  value={responsavelCpf}
                  onChange={(e) => setResponsavelCpf(maskCPF(e.target.value))}
                  className={`${inputBaseClass} px-3.5`}
                />
                {fieldErrors.responsavelCpf && (
                  <p className={errClass}>{fieldErrors.responsavelCpf}</p>
                )}
              </div>
            </div>
          )}

          {/* E-mail e Senha */}
          <div className="space-y-4">
            <div>
              <label htmlFor="commercial-email" className={labelClass}>
                E-mail de acesso *
              </label>
              <div className="relative">
                <Mail className={iconClass} />
                <input
                  id="commercial-email"
                  data-testid="commercial-input-email"
                  type="email"
                  autoComplete="email"
                  placeholder="voce@exemplo.com.br"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={`${inputBaseClass} pl-10 pr-3.5`}
                />
              </div>
              {fieldErrors.email && <p className={errClass}>{fieldErrors.email}</p>}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="commercial-senha" className={labelClass}>
                  Senha (mín. 6 caracteres) *
                </label>
                <div className="relative">
                  <Lock className={iconClass} />
                  <input
                    id="commercial-senha"
                    data-testid="commercial-input-senha"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    placeholder="••••••"
                    value={senha}
                    onChange={(e) => setSenha(e.target.value)}
                    className={`${inputBaseClass} pl-10 pr-10`}
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                    onClick={() => setShowPassword((v) => !v)}
                    className={
                      isLight
                        ? "absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                        : "absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
                    }
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {fieldErrors.senha && <p className={errClass}>{fieldErrors.senha}</p>}
              </div>

              <div>
                <label htmlFor="commercial-confirmar-senha" className={labelClass}>
                  Confirmar senha *
                </label>
                <div className="relative">
                  <Lock className={iconClass} />
                  <input
                    id="commercial-confirmar-senha"
                    data-testid="commercial-input-confirmar-senha"
                    type={showConfirmPassword ? "text" : "password"}
                    autoComplete="new-password"
                    placeholder="Repita a senha"
                    value={confirmarSenha}
                    onChange={(e) => setConfirmarSenha(e.target.value)}
                    className={`${inputBaseClass} pl-10 pr-10`}
                  />
                  <button
                    type="button"
                    aria-label={
                      showConfirmPassword ? "Ocultar confirmação de senha" : "Mostrar confirmação de senha"
                    }
                    onClick={() => setShowConfirmPassword((v) => !v)}
                    className={
                      isLight
                        ? "absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                        : "absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
                    }
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
                {fieldErrors.confirmarSenha && (
                  <p className={errClass}>{fieldErrors.confirmarSenha}</p>
                )}
              </div>
            </div>
          </div>

          {/* Checkbox obrigatório LGPD */}
          <div className="space-y-1">
            <label
              className={`flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed ${
                isLight ? "text-slate-600" : "text-zinc-300"
              }`}
            >
              <input
                type="checkbox"
                data-testid="commercial-checkbox-lgpd"
                checked={acceptLgpd}
                onChange={(e) => setAcceptLgpd(e.target.checked)}
                className={
                  isLight
                    ? "mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 bg-white accent-emerald-600"
                    : "mt-0.5 h-4 w-4 shrink-0 rounded border-zinc-600 bg-zinc-900 accent-[#00E676]"
                }
              />
              <span>
                Li e aceito os{" "}
                <button
                  type="button"
                  onClick={() => setOpenLegalDoc("terms")}
                  className={
                    isLight
                      ? "font-bold text-emerald-700 underline underline-offset-2 hover:text-emerald-900"
                      : "font-bold text-[#00E676] underline underline-offset-2 hover:text-[#19f088]"
                  }
                >
                  Termos de Uso
                </button>{" "}
                e a{" "}
                <button
                  type="button"
                  onClick={() => setOpenLegalDoc("privacy")}
                  className={
                    isLight
                      ? "font-bold text-emerald-700 underline underline-offset-2 hover:text-emerald-900"
                      : "font-bold text-[#00E676] underline underline-offset-2 hover:text-[#19f088]"
                  }
                >
                  Política de Privacidade (LGPD)
                </button>{" "}
                da UBT Serviços.
              </span>
            </label>
            {fieldErrors.acceptLgpd && <p className={errClass}>{fieldErrors.acceptLgpd}</p>}
          </div>

          {/* Banner de erro inline (PT-BR) */}
          {submitError && (
            <div
              role="alert"
              data-testid="commercial-signup-error"
              className={
                isLight
                  ? "rounded-2xl border border-rose-300 bg-rose-50 p-3.5 text-xs leading-relaxed text-rose-900"
                  : "rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs leading-relaxed text-rose-200"
              }
            >
              <p className="font-semibold">{submitError}</p>
              {submitErrorShowLogin && (
                <Link
                  to="/login"
                  data-testid="commercial-signup-error-login-link"
                  className={
                    isLight
                      ? "mt-2 inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-1.5 font-extrabold text-white hover:bg-rose-700"
                      : "mt-2 inline-flex items-center gap-1.5 rounded-xl bg-rose-500/20 px-3 py-1.5 font-extrabold text-white hover:bg-rose-500/30"
                  }
                >
                  Fazer Login na minha conta
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              )}
            </div>
          )}

          {/* Botão Submit */}
          <button
            type="submit"
            disabled={isSubmitting}
            data-testid="commercial-signup-submit-btn"
            className={primaryBtnClass}
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Criando sua conta grátis...
              </>
            ) : (
              <>
                Criar minha conta grátis em {activeConfig.shortLabel}
                <ArrowRight className="h-4 w-4 shrink-0" />
              </>
            )}
          </button>

          <p className={`text-center text-xs ${isLight ? "text-slate-600" : "text-zinc-400"}`}>
            Já tem cadastro na UBT?{" "}
            <Link
              to="/login"
              className={
                isLight
                  ? "font-bold text-emerald-700 underline-offset-4 hover:underline"
                  : "font-bold text-[#00E676] underline-offset-4 hover:underline"
              }
            >
              Entrar na minha conta
            </Link>
          </p>
        </form>
      )}

      {/* Modal leve autônomo de Termos / Privacidade (sem perder o preenchimento e sem 404) */}
      {legalDoc && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={legalDoc.title}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <div
            className={
              isLight
                ? "flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl"
                : "flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-zinc-800 bg-[#121215] shadow-2xl"
            }
          >
            <div
              className={`flex shrink-0 items-center justify-between gap-2 border-b px-5 py-4 ${
                isLight ? "border-slate-200" : "border-zinc-800"
              }`}
            >
              <div>
                <h3 className={`text-sm font-black ${isLight ? "text-slate-900" : "text-white"}`}>
                  {legalDoc.title}
                </h3>
                <p className={`text-[11px] ${isLight ? "text-slate-500" : "text-zinc-400"}`}>
                  {legalDoc.updatedAt}
                </p>
              </div>
              <button
                type="button"
                aria-label="Fechar documento"
                onClick={() => setOpenLegalDoc(null)}
                className={
                  isLight
                    ? "rounded-xl border border-slate-200 bg-slate-50 p-2 text-slate-600 hover:text-slate-900"
                    : "rounded-xl border border-zinc-700 bg-zinc-900 p-2 text-zinc-300 hover:text-white"
                }
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div
              className={`min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 text-xs leading-relaxed ${
                isLight ? "text-slate-700" : "text-zinc-300"
              }`}
            >
              {legalDoc.sections.map((sec) => (
                <div key={sec.heading} className="space-y-1.5">
                  <h4 className={`font-extrabold ${isLight ? "text-slate-900" : "text-white"}`}>
                    {sec.heading}
                  </h4>
                  {sec.paragraphs.map((p, i) => (
                    <p key={i}>{p}</p>
                  ))}
                  {sec.bullets && (
                    <ul
                      className={`list-disc space-y-1 pl-5 ${
                        isLight ? "text-slate-600" : "text-zinc-400"
                      }`}
                    >
                      {sec.bullets.map((b, i) => (
                        <li key={i}>{b}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
            <div
              className={`shrink-0 border-t px-5 py-3 ${
                isLight ? "border-slate-200" : "border-zinc-800"
              }`}
            >
              <button
                type="button"
                onClick={() => setOpenLegalDoc(null)}
                className={
                  isLight
                    ? "w-full rounded-2xl bg-[#059669] py-2.5 text-xs font-black text-white"
                    : "w-full rounded-2xl bg-[#00E676] py-2.5 text-xs font-black text-zinc-950"
                }
              >
                Entendi e voltar ao cadastro
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
