import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowDown,
  ArrowRight,
  Calculator,
  Check,
  ChevronDown,
  Flame,
  MessageCircle,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
  TrendingUp,
  Trophy,
  X,
  Zap,
} from "lucide-react";
import {
  PROVIDER_LANDING_CATALOG,
  PROVIDER_LANDING_LIST,
  UBT_COMMERCIAL_TRANSPARENCY_NOTE,
  UBT_ECOSYSTEM_BADGES,
  UBT_LOCAL_CAMPAIGN_RIBBON,
  UBT_LOCAL_ECONOMY_SLOGAN,
  UBT_WHY_ENTER_NOW_HIGHLIGHTS,
  computeExtraProfitEstimate,
  type ProfitScenarioId,
  type ProviderLandingSlug,
} from "./providerLandingCatalog";
import CategoryHeroIllustration from "./CategoryHeroIllustration";
import CommercialInlineSignupForm, {
  type CommercialSignupPayload,
  type CommercialSignupResult,
} from "./CommercialInlineSignupForm";

export interface PublicProviderLandingPageProps {
  slug: ProviderLandingSlug;
  /** Opcional para testes unitários do formulário embutido sem tocar na rede. */
  onSignupSubmit?: (payload: CommercialSignupPayload) => Promise<CommercialSignupResult>;
}

export type CommercialThemeMode = "light" | "dark";
export const COMMERCIAL_THEME_STORAGE_KEY = "ubt_commercial_theme";

const SCENARIO_ORDER: ProfitScenarioId[] = ["conservador", "otimista", "alta_temporada"];

function readInitialCommercialTheme(): CommercialThemeMode {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const saved = window.localStorage.getItem(COMMERCIAL_THEME_STORAGE_KEY);
      if (saved === "dark") return "dark";
    }
  } catch {
    // Fallback determinístico para tema light
  }
  return "light";
}

function formatBrl(value: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 0,
  }).format(Math.max(0, Math.round(value)));
}

export default function PublicProviderLandingPage({
  slug,
  onSignupSubmit,
}: PublicProviderLandingPageProps) {
  const config = PROVIDER_LANDING_CATALOG[slug];
  const [theme, setTheme] = useState<CommercialThemeMode>(() => readInitialCommercialTheme());
  const [scenarioId, setScenarioId] = useState<ProfitScenarioId>("otimista");
  const [monthlyProfit, setMonthlyProfit] = useState<number>(config.defaultMonthlyProfitBrl);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [isSignupInView, setIsSignupInView] = useState(false);

  const isLight = theme === "light";

  const toggleTheme = () => {
    setTheme((prev) => {
      const next: CommercialThemeMode = prev === "light" ? "dark" : "light";
      try {
        window.localStorage.setItem(COMMERCIAL_THEME_STORAGE_KEY, next);
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  // Sync defaults and dynamic SEO tags when switching category
  useEffect(() => {
    setScenarioId("otimista");
    setMonthlyProfit(config.defaultMonthlyProfitBrl);
    setOpenFaqIdx(0);
    setIsSignupInView(false);

    document.title = config.seoTitle;
    let metaDesc = document.querySelector('meta[name="description"]');
    if (!metaDesc) {
      metaDesc = document.createElement("meta");
      metaDesc.setAttribute("name", "description");
      document.head.appendChild(metaDesc);
    }
    metaDesc.setAttribute("content", config.seoDescription);

    if (
      typeof window !== "undefined" &&
      typeof window.scrollTo === "function" &&
      !(typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent))
    ) {
      window.scrollTo({ top: 0, behavior: "auto" });
    }
  }, [config]);

  // Oculta o rodapé fixo mobile quando #cadastro-parceiro já está visível
  useEffect(() => {
    if (typeof window === "undefined" || typeof IntersectionObserver === "undefined") {
      return;
    }
    const target = document.getElementById("cadastro-parceiro");
    if (!target) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setIsSignupInView(entry.isIntersecting);
        }
      },
      { threshold: 0.15 },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [config.slug]);

  const activeScenario = config.profitScenarios[scenarioId];
  const altaTemporadaPct = config.profitScenarios.alta_temporada.totalPct;

  const estimate = useMemo(
    () => computeExtraProfitEstimate(monthlyProfit, activeScenario.totalPct),
    [monthlyProfit, activeScenario.totalPct],
  );

  const whatsappHref = useMemo(() => {
    const currentUrl =
      typeof window !== "undefined" && window.location?.href
        ? window.location.href
        : `https://ubtservicos.com.br/${config.slug}`;
    const text = `${config.whatsappPitch} ${currentUrl}`;
    return `https://wa.me/?text=${encodeURIComponent(text)}`;
  }, [config.slug, config.whatsappPitch]);

  const scrollToElement = (elementId: string) => {
    const el = document.getElementById(elementId);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const scrollToSignup = () => scrollToElement("cadastro-parceiro");
  const scrollToComparison = () => scrollToElement("comparativo");

  const handleNumericInput = (raw: string) => {
    const digits = raw.replace(/\D/g, "");
    if (!digits) {
      setMonthlyProfit(0);
      return;
    }
    const parsed = Number(digits);
    if (Number.isFinite(parsed)) {
      setMonthlyProfit(Math.min(250000, Math.max(0, parsed)));
    }
  };

  const leverBarWidth = (partPct: number) => {
    if (activeScenario.totalPct <= 0) return "0%";
    const ratio = Math.min(100, Math.max(12, Math.round((partPct / activeScenario.totalPct) * 100)));
    return `${ratio}%`;
  };

  const whyNowIcons = [Trophy, Zap, ShieldCheck] as const;

  const ctaPrimaryClass = isLight
    ? "bg-[#059669] text-white shadow-lg shadow-emerald-600/25 hover:bg-[#047857]"
    : "bg-[#00E676] text-zinc-950 shadow-lg shadow-[#00E676]/25 hover:bg-[#19f088]";

  return (
    <div
      className={
        isLight
          ? "min-h-screen bg-[#F8FAFC] text-[#0F172A] font-sans antialiased selection:bg-emerald-200 selection:text-emerald-950"
          : "min-h-screen bg-[#09090B] text-zinc-100 font-sans antialiased selection:bg-[#00E676]/30 selection:text-white"
      }
      data-testid={`public-provider-landing-${config.slug}`}
      data-commercial-theme={theme}
    >
      {/* Header Público Comercial */}
      <header
        className={
          isLight
            ? "sticky top-0 z-40 border-b border-slate-200/90 bg-white/95 backdrop-blur-md shadow-sm shadow-slate-900/[0.03]"
            : "sticky top-0 z-40 border-b border-zinc-800/80 bg-[#09090B]/92 backdrop-blur-md"
        }
      >
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 py-3">
          <Link to="/" className="flex min-w-0 items-center gap-2.5 focus:outline-none">
            <div
              className={
                isLight
                  ? "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-600/30 bg-emerald-600 text-sm font-black tracking-tight text-white shadow-sm"
                  : "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#00E676]/40 bg-[#00E676]/15 text-sm font-black tracking-tight text-[#00E676]"
              }
            >
              UBT
            </div>
            <div className="min-w-0">
              <div
                className={`truncate text-sm font-extrabold tracking-tight ${
                  isLight ? "text-[#0F172A]" : "text-white"
                }`}
              >
                UBT Serviços
              </div>
              <div
                className={`truncate text-[11px] font-semibold ${
                  isLight ? "text-emerald-700" : "text-[#00E676]"
                }`}
              >
                Ubatuba · Para Parceiros
              </div>
            </div>
          </Link>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              data-testid="commercial-theme-toggle"
              aria-label={isLight ? "Ativar tema escuro" : "Ativar tema claro"}
              title={isLight ? "Tema escuro" : "Tema claro"}
              className={
                isLight
                  ? "inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-600 transition hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                  : "inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/80 px-2.5 py-2 text-xs font-semibold text-zinc-300 transition hover:border-zinc-600 hover:text-white cursor-pointer"
              }
            >
              {isLight ? <Moon className="h-3.5 w-3.5 shrink-0" /> : <Sun className="h-3.5 w-3.5 shrink-0 text-amber-300" />}
              <span className="hidden sm:inline">{isLight ? "Tema escuro" : "Tema claro"}</span>
            </button>

            <Link
              to="/login"
              className={
                isLight
                  ? "rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-slate-300 hover:text-slate-950"
                  : "rounded-xl border border-zinc-800 bg-zinc-900/80 px-3 py-2 text-xs font-semibold text-zinc-300 transition hover:border-zinc-600 hover:text-white"
              }
            >
              Já tenho conta
            </Link>
            <button
              type="button"
              onClick={scrollToSignup}
              data-testid="provider-landing-header-cta"
              className={`rounded-xl px-3.5 py-2 text-xs font-extrabold transition cursor-pointer ${ctaPrimaryClass}`}
            >
              Cadastrar grátis
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pb-28 pt-4 sm:pb-16 sm:pt-7">
        {/* Faixa Oficial de Campanha Local UBT */}
        <div
          data-testid="provider-landing-campaign-ribbon"
          className={
            isLight
              ? "mb-4 flex flex-col items-center justify-between gap-1.5 rounded-2xl border border-amber-300/80 bg-gradient-to-r from-[#F0FDF4] via-[#FFFBEB] to-[#F0FDF4] px-4 py-2.5 text-center shadow-sm sm:flex-row sm:text-left"
              : "mb-4 flex flex-col items-center justify-between gap-1.5 rounded-2xl border border-[#FACC15]/35 bg-gradient-to-r from-[#00E676]/15 via-[#121215] to-[#FACC15]/15 px-4 py-2.5 text-center sm:flex-row sm:text-left"
          }
        >
          <span
            className={
              isLight
                ? "text-[11px] font-black uppercase tracking-wider text-amber-900"
                : "text-[11px] font-black uppercase tracking-wider text-[#FACC15]"
            }
          >
            {UBT_LOCAL_CAMPAIGN_RIBBON}
          </span>
          <span
            className={
              isLight
                ? "text-xs font-extrabold text-emerald-800"
                : "text-xs font-extrabold text-[#00E676]"
            }
          >
            {UBT_LOCAL_ECONOMY_SLOGAN}
          </span>
        </div>

        {/* 1. Hero Publicitário de Alto Impacto + Ilustração Exclusiva da Vertical */}
        <section
          className={
            isLight
              ? "relative overflow-hidden rounded-3xl border border-emerald-200/90 bg-gradient-to-br from-white via-[#F0FDF4] to-[#FFFBEB]/60 p-5 shadow-xl shadow-emerald-950/[0.06] sm:p-8 md:p-10"
              : "relative overflow-hidden rounded-3xl border border-[#00E676]/35 bg-gradient-to-br from-[#111914] via-[#121215] to-[#0A0A0D] p-5 shadow-2xl shadow-[#00E676]/10 sm:p-8 md:p-10"
          }
          data-testid="provider-landing-hero"
        >
          <div
            aria-hidden="true"
            className={
              isLight
                ? "pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full bg-emerald-300/25 blur-3xl"
                : "pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full bg-[#00E676]/20 blur-3xl"
            }
          />
          <div
            aria-hidden="true"
            className={
              isLight
                ? "pointer-events-none absolute -bottom-24 -left-16 h-56 w-56 rounded-full bg-amber-200/40 blur-3xl"
                : "pointer-events-none absolute -bottom-24 -left-16 h-56 w-56 rounded-full bg-amber-400/10 blur-3xl"
            }
          />

          <div className="relative grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-center">
            <div className="space-y-4 lg:col-span-6">
              {/* Selo pulsante de campanha */}
              <div
                className={
                  isLight
                    ? "inline-flex items-center gap-2 rounded-full border border-emerald-300 bg-emerald-100/90 px-3.5 py-1.5 text-[11px] font-black uppercase tracking-wider text-emerald-900"
                    : "inline-flex items-center gap-2 rounded-full border border-[#00E676]/50 bg-[#00E676]/15 px-3.5 py-1.5 text-[11px] font-black uppercase tracking-wider text-[#00E676]"
                }
              >
                <span className="relative flex h-2 w-2 shrink-0">
                  <span
                    className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${
                      isLight ? "bg-emerald-600" : "bg-[#00E676]"
                    }`}
                  />
                  <span
                    className={`relative inline-flex h-2 w-2 rounded-full ${
                      isLight ? "bg-emerald-600" : "bg-[#00E676]"
                    }`}
                  />
                </span>
                <Flame className={`h-3.5 w-3.5 shrink-0 ${isLight ? "text-amber-600" : "text-amber-300"}`} />
                <span>UBATUBA · CADASTRO GRATUITO PARA {config.campaignCategoryUpper}</span>
              </div>

              <h1
                className={`text-2xl font-black leading-[1.12] tracking-tight sm:text-4xl ${
                  isLight ? "text-[#0F172A]" : "text-white"
                }`}
              >
                {config.heroHeadline}
              </h1>

              <p
                className={`text-sm leading-relaxed sm:text-base ${
                  isLight ? "text-[#334155]" : "text-zinc-300"
                }`}
              >
                {config.heroSubheadline}
              </p>

              {/* Faixa rápida de potencial + 3 selos de prova */}
              <div
                className={
                  isLight
                    ? "rounded-2xl border border-emerald-200 bg-white/95 p-3.5 shadow-sm"
                    : "rounded-2xl border border-[#00E676]/30 bg-zinc-950/85 p-3.5"
                }
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 text-sm font-black sm:text-base ${
                      isLight ? "text-emerald-700" : "text-[#00E676]"
                    }`}
                  >
                    <TrendingUp className="h-4 w-4 shrink-0" />
                    Até +{altaTemporadaPct}% a mais de lucro
                  </span>
                  <span
                    className={
                      isLight
                        ? "rounded-full border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-900"
                        : "rounded-full bg-[#FACC15]/15 px-2.5 py-0.5 text-[11px] font-extrabold text-[#FACC15]"
                    }
                  >
                    {config.badgeEmoji} {config.title}
                  </span>
                </div>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {config.heroPills.map((pill) => (
                    <span
                      key={pill}
                      className={
                        isLight
                          ? "inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-extrabold text-slate-800"
                          : "inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-[#121215] px-2.5 py-1 text-[11px] font-extrabold text-zinc-100"
                      }
                    >
                      <Check
                        className={`h-3.5 w-3.5 shrink-0 ${
                          isLight ? "text-emerald-600" : "text-[#00E676]"
                        }`}
                      />
                      {pill}
                    </span>
                  ))}
                </div>
              </div>

              {/* CTA 1 — Hero */}
              <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center">
                <button
                  type="button"
                  onClick={scrollToSignup}
                  data-testid="provider-landing-hero-cta"
                  className={`inline-flex items-center justify-center gap-2 rounded-2xl px-6 py-4 text-sm font-black transition cursor-pointer ${ctaPrimaryClass}`}
                >
                  Quero me cadastrar grátis agora
                  <ArrowRight className="h-4 w-4 shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={scrollToComparison}
                  className={
                    isLight
                      ? "inline-flex items-center justify-center gap-2 rounded-2xl border border-slate-300 bg-white px-5 py-4 text-sm font-bold text-slate-800 shadow-sm transition hover:border-emerald-400 hover:bg-emerald-50/50 cursor-pointer"
                      : "inline-flex items-center justify-center gap-2 rounded-2xl border border-zinc-700 bg-zinc-900/90 px-5 py-4 text-sm font-bold text-zinc-100 transition hover:border-zinc-500 hover:bg-zinc-800 cursor-pointer"
                  }
                >
                  Ver comparativo e simulação
                  <ArrowDown
                    className={`h-4 w-4 shrink-0 ${
                      isLight ? "text-emerald-600" : "text-[#00E676]"
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* Ilustração Temática Exclusiva por Vertical */}
            <div className="lg:col-span-6">
              <CategoryHeroIllustration slug={config.slug} theme={theme} />
            </div>
          </div>
        </section>

        {/* Strip dos 3 Selos de Ecossistema UBT */}
        <section
          data-testid="provider-landing-ecosystem-badges"
          className="mt-5 grid grid-cols-1 gap-3 sm:mt-6 sm:grid-cols-3"
        >
          {UBT_ECOSYSTEM_BADGES.map((badge) => (
            <div
              key={badge.id}
              className={
                isLight
                  ? "flex items-center gap-3 rounded-2xl border border-amber-200 bg-gradient-to-r from-[#FFFBEB] to-white px-4 py-3.5 shadow-sm"
                  : "flex items-center gap-3 rounded-2xl border border-[#FACC15]/25 bg-gradient-to-r from-[#121215] to-[#151519] px-4 py-3.5"
              }
            >
              <div
                className={
                  isLight
                    ? "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-lg"
                    : "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FACC15]/15 text-lg"
                }
              >
                {badge.emoji}
              </div>
              <div className="min-w-0">
                <div
                  className={`text-sm font-black ${
                    isLight ? "text-amber-900" : "text-[#FACC15]"
                  }`}
                >
                  {badge.title}
                </div>
                <div
                  className={`text-xs leading-snug ${
                    isLight ? "text-slate-600" : "text-zinc-300"
                  }`}
                >
                  {badge.subtitle}
                </div>
              </div>
            </div>
          ))}
        </section>

        {/* 2. Faixa Publicitária: "Por que entrar agora na UBT em Ubatuba" */}
        <section data-testid="provider-landing-why-now" className="mt-6 space-y-3 sm:mt-8">
          <div className="flex items-center justify-between gap-2">
            <h2
              className={`text-sm font-black uppercase tracking-wider ${
                isLight ? "text-emerald-800" : "text-amber-300"
              }`}
            >
              Por que entrar agora na UBT em Ubatuba
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {UBT_WHY_ENTER_NOW_HIGHLIGHTS.map((item, idx) => {
              const Icon = whyNowIcons[idx] || ShieldCheck;
              return (
                <div
                  key={item.tag}
                  className={
                    isLight
                      ? "rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-emerald-300"
                      : "rounded-2xl border border-zinc-800 bg-[#121215] p-4 transition hover:border-[#00E676]/40"
                  }
                >
                  <div
                    className={
                      isLight
                        ? "inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-emerald-800"
                        : "inline-flex items-center gap-1.5 rounded-lg bg-[#00E676]/15 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-[#00E676]"
                    }
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    {item.tag}
                  </div>
                  <h3
                    className={`mt-2.5 text-sm font-black leading-snug ${
                      isLight ? "text-[#0F172A]" : "text-white"
                    }`}
                  >
                    {item.title}
                  </h3>
                  <p
                    className={`mt-1 text-xs leading-relaxed ${
                      isLight ? "text-[#334155]" : "text-zinc-400"
                    }`}
                  >
                    {item.description}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* 3. Bloco 1 — Comparativo Direto + CTA 2 */}
        <section
          id="comparativo"
          data-testid="provider-landing-comparison"
          className="mt-10 scroll-mt-20 space-y-4 sm:mt-12"
        >
          <div className="space-y-1">
            <p
              className={`text-xs font-bold uppercase tracking-wider ${
                isLight ? "text-emerald-700" : "text-[#00E676]"
              }`}
            >
              Comparativo real
            </p>
            <h2
              className={`text-xl font-black tracking-tight sm:text-2xl ${
                isLight ? "text-[#0F172A]" : "text-white"
              }`}
            >
              Por que a UBT é muito mais vantajosa?
            </h2>
            <p className={`text-sm ${isLight ? "text-[#334155]" : "text-zinc-400"}`}>
              Veja lado a lado a diferença entre continuar no modelo antigo e trabalhar na UBT Serviços em Ubatuba.
            </p>
          </div>

          <div
            className={
              isLight
                ? "overflow-x-auto no-scrollbar rounded-3xl border border-slate-200 bg-white shadow-lg shadow-slate-900/[0.04]"
                : "overflow-x-auto no-scrollbar rounded-3xl border border-zinc-800 bg-[#121215] shadow-xl"
            }
          >
            <table
              data-testid="provider-landing-comparison-table"
              className="w-full min-w-[540px] border-collapse text-left font-sans"
            >
              <thead>
                <tr
                  className={
                    isLight
                      ? "border-b border-slate-200 bg-slate-50"
                      : "border-b border-zinc-800 bg-zinc-950/90"
                  }
                >
                  <th
                    scope="col"
                    className={`w-[24%] px-4 py-4 text-xs font-extrabold uppercase tracking-wider sm:px-5 ${
                      isLight ? "text-slate-600" : "text-zinc-400"
                    }`}
                  >
                    Critério
                  </th>
                  <th
                    scope="col"
                    className={`w-[36%] px-4 py-4 text-xs font-extrabold uppercase tracking-wider sm:px-5 ${
                      isLight ? "text-[#9F1239]" : "text-rose-400"
                    }`}
                  >
                    Outros Apps / Intermediários
                    <span
                      className={`mt-0.5 block text-[11px] font-medium normal-case ${
                        isLight ? "text-slate-500" : "text-zinc-400"
                      }`}
                    >
                      {config.comparisonCompetitorLabel}
                    </span>
                  </th>
                  <th
                    scope="col"
                    className={
                      isLight
                        ? "w-[40%] border-l-2 border-emerald-500 bg-emerald-50 px-4 py-4 text-xs font-black uppercase tracking-wider text-[#065F46] sm:px-5"
                        : "w-[40%] border-l-2 border-[#00E676]/60 bg-[#00E676]/12 px-4 py-4 text-xs font-black uppercase tracking-wider text-[#00E676] sm:px-5"
                    }
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span>UBT Serviços</span>
                      <span
                        className={
                          isLight
                            ? "rounded-full bg-[#059669] px-2 py-0.5 text-[10px] font-black text-white"
                            : "rounded-full bg-[#00E676] px-2 py-0.5 text-[10px] font-black text-zinc-950"
                        }
                      >
                        MELHOR ESCOLHA
                      </span>
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody className={isLight ? "divide-y divide-slate-200/80" : "divide-y divide-zinc-800/80"}>
                {config.comparisonRows.map((row) => (
                  <tr
                    key={row.topic}
                    className={
                      isLight
                        ? "align-top transition hover:bg-slate-50/70"
                        : "align-top transition hover:bg-zinc-900/40"
                    }
                  >
                    <th
                      scope="row"
                      className={`px-4 py-3.5 text-xs font-bold sm:px-5 sm:py-4 sm:text-sm ${
                        isLight ? "text-slate-900" : "text-zinc-200"
                      }`}
                    >
                      {row.topic}
                    </th>
                    <td className="px-4 py-3.5 sm:px-5 sm:py-4">
                      <div
                        className={
                          isLight
                            ? "flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-[#9F1239] sm:text-sm"
                            : "flex items-start gap-2 rounded-xl border border-rose-500/25 bg-rose-500/8 px-3 py-2 text-xs text-rose-200 sm:text-sm"
                        }
                      >
                        <X
                          className={`mt-0.5 h-4 w-4 shrink-0 ${
                            isLight ? "text-rose-600" : "text-rose-400"
                          }`}
                        />
                        <span>{row.other}</span>
                      </div>
                    </td>
                    <td
                      className={
                        isLight
                          ? "border-l-2 border-emerald-500 bg-emerald-50/45 px-4 py-3.5 sm:px-5 sm:py-4"
                          : "border-l-2 border-[#00E676]/50 bg-[#00E676]/[0.05] px-4 py-3.5 sm:px-5 sm:py-4"
                      }
                    >
                      <div
                        className={
                          isLight
                            ? "flex items-start gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-[#065F46] sm:text-sm"
                            : "flex items-start gap-2 rounded-xl border border-[#00E676]/35 bg-[#00E676]/12 px-3 py-2 text-xs font-bold text-emerald-100 sm:text-sm"
                        }
                      >
                        <Check
                          className={`mt-0.5 h-4 w-4 shrink-0 ${
                            isLight ? "text-emerald-700" : "text-[#00E676]"
                          }`}
                        />
                        <span>{row.ubt}</span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Cartão Conta na Ponta do Lápis */}
          <div
            className={
              isLight
                ? "rounded-3xl border border-amber-200 bg-gradient-to-br from-[#FFFBEB] via-white to-white p-5 shadow-sm sm:p-6"
                : "rounded-3xl border border-amber-400/30 bg-gradient-to-br from-amber-500/10 via-[#121215] to-[#121215] p-5 sm:p-6"
            }
          >
            <div className="flex items-start gap-3">
              <div
                className={
                  isLight
                    ? "flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-800"
                    : "flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-400/15 text-amber-300"
                }
              >
                <Calculator className="h-5 w-5" />
              </div>
              <div className="space-y-2.5">
                <div
                  className={`text-xs font-extrabold uppercase tracking-wider ${
                    isLight ? "text-amber-800" : "text-amber-300"
                  }`}
                >
                  Conta na ponta do lápis
                </div>
                <h3
                  className={`text-base font-black sm:text-lg ${
                    isLight ? "text-[#0F172A]" : "text-white"
                  }`}
                >
                  {config.leverageExplanation.title}
                </h3>
                <p
                  className={`text-sm leading-relaxed ${
                    isLight ? "text-[#334155]" : "text-zinc-300"
                  }`}
                >
                  {config.leverageExplanation.summary}
                </p>
                <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-2">
                  <div
                    className={
                      isLight
                        ? "rounded-2xl border border-rose-200 bg-rose-50/70 p-3 text-xs leading-relaxed text-slate-700"
                        : "rounded-2xl border border-rose-500/25 bg-zinc-950/80 p-3 text-xs leading-relaxed text-zinc-300"
                    }
                  >
                    <span className={`font-bold ${isLight ? "text-[#9F1239]" : "text-rose-300"}`}>
                      Antes:{" "}
                    </span>
                    {config.leverageExplanation.exampleBefore}
                  </div>
                  <div
                    className={
                      isLight
                        ? "rounded-2xl border border-emerald-200 bg-emerald-50/80 p-3 text-xs leading-relaxed text-slate-800"
                        : "rounded-2xl border border-[#00E676]/30 bg-zinc-950/80 p-3 text-xs leading-relaxed text-zinc-200"
                    }
                  >
                    <span className={`font-bold ${isLight ? "text-[#065F46]" : "text-[#00E676]"}`}>
                      Na UBT:{" "}
                    </span>
                    {config.leverageExplanation.exampleAfter}
                  </div>
                </div>
                <p
                  className={`text-xs font-bold sm:text-sm ${
                    isLight ? "text-amber-900" : "text-amber-200"
                  }`}
                >
                  {config.leverageExplanation.takeAway}
                </p>
              </div>
            </div>
          </div>

          {/* CTA 2 — Banner Inline Pós-Comparativo */}
          <div
            className={
              isLight
                ? "flex flex-col items-start justify-between gap-4 rounded-3xl border border-emerald-200 bg-gradient-to-r from-[#F0FDF4] via-white to-white p-5 shadow-sm sm:flex-row sm:items-center sm:p-6"
                : "flex flex-col items-start justify-between gap-4 rounded-3xl border border-[#00E676]/35 bg-gradient-to-r from-[#00E676]/15 via-[#121215] to-[#121215] p-5 sm:flex-row sm:items-center sm:p-6"
            }
          >
            <div className="space-y-1">
              <div
                className={`text-[11px] font-extrabold uppercase tracking-wider ${
                  isLight ? "text-emerald-700" : "text-[#00E676]"
                }`}
              >
                R$ 0 de mensalidade · Sem contrato
              </div>
              <p className={`text-base font-black ${isLight ? "text-[#0F172A]" : "text-white"}`}>
                {config.comparisonCtaHeadline}
              </p>
            </div>
            <button
              type="button"
              onClick={scrollToSignup}
              data-testid="provider-landing-comparison-cta"
              className={`inline-flex w-full shrink-0 items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-sm font-black transition sm:w-auto cursor-pointer ${ctaPrimaryClass}`}
            >
              Garantir minha vaga grátis
              <ArrowRight className="h-4 w-4 shrink-0" />
            </button>
          </div>
        </section>

        {/* 4. Bloco 2 — Simulador em % a mais de lucro + CTA 3 Dinâmico */}
        <section
          id="simulador"
          data-testid="provider-landing-profit-simulator"
          className={
            isLight
              ? "mt-10 scroll-mt-20 rounded-3xl border border-emerald-200 bg-white p-5 shadow-lg shadow-slate-900/[0.04] sm:mt-12 sm:p-8"
              : "mt-10 scroll-mt-20 rounded-3xl border border-[#00E676]/30 bg-[#121215] p-5 shadow-xl sm:mt-12 sm:p-8"
          }
        >
          <div className="space-y-1.5">
            <div
              className={`inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider ${
                isLight ? "text-emerald-700" : "text-[#00E676]"
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              Projeção transparente de ganho
            </div>
            <h2
              className={`text-xl font-black tracking-tight sm:text-2xl ${
                isLight ? "text-[#0F172A]" : "text-white"
              }`}
            >
              Simulador de % a mais de lucro em {config.shortLabel}
            </h2>
            <p className={`text-sm ${isLight ? "text-[#334155]" : "text-zinc-400"}`}>
              Escolha o cenário da sua operação em Ubatuba e veja de onde vem cada ponto percentual de ganho.
            </p>
          </div>

          {/* 3 Botões de Cenário */}
          <div
            className="mt-5 grid grid-cols-3 gap-2"
            role="group"
            aria-label="Cenários de ganho de lucro"
          >
            {SCENARIO_ORDER.map((id) => {
              const sc = config.profitScenarios[id];
              const isSelected = id === scenarioId;
              return (
                <button
                  key={id}
                  type="button"
                  data-testid={`scenario-btn-${id}`}
                  aria-pressed={isSelected}
                  onClick={() => setScenarioId(id)}
                  className={`flex flex-col items-center justify-center rounded-2xl border px-2 py-3 text-center transition cursor-pointer ${
                    isSelected
                      ? isLight
                        ? "border-emerald-600 bg-[#059669] text-white shadow-md shadow-emerald-600/25"
                        : "border-[#00E676] bg-[#00E676] text-zinc-950 shadow-lg shadow-[#00E676]/25"
                      : isLight
                        ? "border-slate-200 bg-slate-50 text-slate-800 hover:border-emerald-300"
                        : "border-zinc-800 bg-zinc-950/90 text-zinc-200 hover:border-zinc-600"
                  }`}
                >
                  <span className="text-xs font-extrabold leading-tight sm:text-sm">
                    {sc.label}
                  </span>
                  <span
                    className={`mt-0.5 text-xs font-black ${
                      isSelected
                        ? isLight
                          ? "text-emerald-50"
                          : "text-zinc-950"
                        : isLight
                          ? "text-emerald-700"
                          : "text-[#00E676]"
                    }`}
                  >
                    +{sc.totalPct}%
                  </span>
                </button>
              );
            })}
          </div>

          {/* Destaque Gigante Esmeralda */}
          <div
            className={
              isLight
                ? "mt-5 rounded-3xl border border-emerald-200 bg-gradient-to-br from-[#F0FDF4] via-emerald-50/70 to-white p-5 text-center sm:p-6"
                : "mt-5 rounded-3xl border border-[#00E676]/35 bg-gradient-to-br from-[#00E676]/15 via-zinc-950 to-zinc-950 p-5 text-center sm:p-6"
            }
          >
            <p
              className={`text-xs font-semibold uppercase tracking-wider ${
                isLight ? "text-slate-600" : "text-zinc-400"
              }`}
            >
              {activeScenario.subtitle}
            </p>
            <div
              data-testid="profit-total-pct"
              className={`mt-1.5 text-3xl font-black tracking-tight sm:text-5xl ${
                isLight ? "text-[#065F46]" : "text-[#00E676]"
              }`}
            >
              +{activeScenario.totalPct}% a mais de lucro estimado
            </div>
            <p className={`mt-2 text-xs ${isLight ? "text-slate-600" : "text-zinc-300"}`}>
              Composição exata: +{activeScenario.economiaTaxasPct}% taxas/mensalidade +{" "}
              +{activeScenario.novosClientesPct}% novos clientes + +{activeScenario.zeroCalotePinPct}% proteção PIN
            </p>
          </div>

          {/* 3 Barras de Decomposição Visual */}
          <div className="mt-5 space-y-3.5">
            <div
              className={
                isLight
                  ? "rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5"
                  : "rounded-2xl border border-zinc-800/90 bg-zinc-950/80 p-3.5"
              }
            >
              <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                <span className={`font-semibold ${isLight ? "text-slate-800" : "text-zinc-200"}`}>
                  {activeScenario.economiaLabel}
                </span>
                <span
                  className={`shrink-0 font-black ${
                    isLight ? "text-emerald-700" : "text-[#00E676]"
                  }`}
                >
                  +{activeScenario.economiaTaxasPct}%
                </span>
              </div>
              <div
                className={`mt-2 h-2.5 w-full overflow-hidden rounded-full ${
                  isLight ? "bg-slate-200" : "bg-zinc-800"
                }`}
              >
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    isLight ? "bg-emerald-600" : "bg-[#00E676]"
                  }`}
                  style={{ width: leverBarWidth(activeScenario.economiaTaxasPct) }}
                />
              </div>
            </div>

            <div
              className={
                isLight
                  ? "rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5"
                  : "rounded-2xl border border-zinc-800/90 bg-zinc-950/80 p-3.5"
              }
            >
              <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                <span className={`font-semibold ${isLight ? "text-slate-800" : "text-zinc-200"}`}>
                  {activeScenario.clientesLabel}
                </span>
                <span
                  className={`shrink-0 font-black ${
                    isLight ? "text-sky-700" : "text-cyan-400"
                  }`}
                >
                  +{activeScenario.novosClientesPct}%
                </span>
              </div>
              <div
                className={`mt-2 h-2.5 w-full overflow-hidden rounded-full ${
                  isLight ? "bg-slate-200" : "bg-zinc-800"
                }`}
              >
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    isLight ? "bg-sky-600" : "bg-cyan-400"
                  }`}
                  style={{ width: leverBarWidth(activeScenario.novosClientesPct) }}
                />
              </div>
            </div>

            <div
              className={
                isLight
                  ? "rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5"
                  : "rounded-2xl border border-zinc-800/90 bg-zinc-950/80 p-3.5"
              }
            >
              <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                <span className={`font-semibold ${isLight ? "text-slate-800" : "text-zinc-200"}`}>
                  {activeScenario.pinLabel}
                </span>
                <span
                  className={`shrink-0 font-black ${
                    isLight ? "text-amber-700" : "text-amber-300"
                  }`}
                >
                  +{activeScenario.zeroCalotePinPct}%
                </span>
              </div>
              <div
                className={`mt-2 h-2.5 w-full overflow-hidden rounded-full ${
                  isLight ? "bg-slate-200" : "bg-zinc-800"
                }`}
              >
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    isLight ? "bg-amber-500" : "bg-amber-300"
                  }`}
                  style={{ width: leverBarWidth(activeScenario.zeroCalotePinPct) }}
                />
              </div>
            </div>
          </div>

          {/* Simulador Opcional do Bolso do Prestador */}
          <div
            className={
              isLight
                ? "mt-6 rounded-2xl border border-slate-200 bg-slate-50/80 p-4 sm:p-5"
                : "mt-6 rounded-2xl border border-zinc-800 bg-zinc-950/90 p-4 sm:p-5"
            }
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className={`text-sm font-extrabold ${isLight ? "text-slate-900" : "text-white"}`}>
                  Aplique esse % no seu ganho atual
                </h3>
                <p className={`text-xs ${isLight ? "text-slate-600" : "text-zinc-400"}`}>
                  Informe quanto você lucra hoje por mês para estimar o extra no seu bolso:
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className={`text-xs font-bold ${isLight ? "text-slate-600" : "text-zinc-400"}`}>
                  R$
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="Lucro mensal atual em reais"
                  data-testid="profit-base-input"
                  value={monthlyProfit === 0 ? "" : String(monthlyProfit)}
                  onChange={(e) => handleNumericInput(e.target.value)}
                  className={
                    isLight
                      ? "w-28 rounded-xl border border-slate-300 bg-white px-3 py-2 text-right text-sm font-black text-slate-900 focus:border-emerald-600 focus:outline-none"
                      : "w-28 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-right text-sm font-black text-white focus:border-[#00E676] focus:outline-none"
                  }
                />
                <span className={`text-xs ${isLight ? "text-slate-600" : "text-zinc-400"}`}>/mês</span>
              </div>
            </div>

            <div className="mt-3">
              <input
                type="range"
                aria-label="Ajustar lucro mensal atual"
                min={config.minMonthlyProfitBrl}
                max={config.maxMonthlyProfitBrl}
                step={config.stepMonthlyProfitBrl}
                value={Math.min(
                  config.maxMonthlyProfitBrl,
                  Math.max(config.minMonthlyProfitBrl, monthlyProfit),
                )}
                onChange={(e) => setMonthlyProfit(Number(e.target.value))}
                className={`h-2 w-full cursor-pointer ${
                  isLight ? "accent-emerald-600" : "accent-[#00E676]"
                }`}
              />
              <div
                className={`mt-1 flex justify-between text-[11px] ${
                  isLight ? "text-slate-500" : "text-zinc-500"
                }`}
              >
                <span>{formatBrl(config.minMonthlyProfitBrl)}</span>
                <span>{formatBrl(config.maxMonthlyProfitBrl)}</span>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div
                className={
                  isLight
                    ? "rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5"
                    : "rounded-2xl border border-[#00E676]/30 bg-[#00E676]/10 p-3.5"
                }
              >
                <div
                  className={`text-[11px] font-semibold uppercase tracking-wide ${
                    isLight ? "text-emerald-800" : "text-emerald-200"
                  }`}
                >
                  Ganho extra no mês
                </div>
                <div
                  data-testid="profit-extra-monthly"
                  className={`mt-1 text-xl font-black ${
                    isLight ? "text-[#065F46]" : "text-[#00E676]"
                  }`}
                >
                  +{formatBrl(estimate.extraMonthlyBrl)} / mês a mais
                </div>
              </div>

              <div
                className={
                  isLight
                    ? "rounded-2xl border border-amber-200 bg-[#FFFBEB] p-3.5"
                    : "rounded-2xl border border-amber-400/30 bg-amber-500/10 p-3.5"
                }
              >
                <div
                  className={`text-[11px] font-semibold uppercase tracking-wide ${
                    isLight ? "text-amber-800" : "text-amber-200"
                  }`}
                >
                  Ganho extra no ano
                </div>
                <div
                  data-testid="profit-extra-yearly"
                  className={`mt-1 text-xl font-black ${
                    isLight ? "text-amber-900" : "text-amber-300"
                  }`}
                >
                  +{formatBrl(estimate.extraYearlyBrl)} / ano a mais
                </div>
              </div>

              <div
                className={
                  isLight
                    ? "rounded-2xl border border-slate-200 bg-white p-3.5"
                    : "rounded-2xl border border-zinc-800 bg-zinc-900/90 p-3.5"
                }
              >
                <div
                  className={`text-[11px] font-semibold uppercase tracking-wide ${
                    isLight ? "text-slate-500" : "text-zinc-400"
                  }`}
                >
                  Novo lucro mensal estimado
                </div>
                <div
                  className={`mt-1 text-xl font-black ${
                    isLight ? "text-[#0F172A]" : "text-white"
                  }`}
                >
                  {formatBrl(estimate.projectedMonthlyBrl)} / mês
                </div>
              </div>
            </div>
          </div>

          {/* CTA 3 — Dinâmico pós-simulador */}
          <div className="mt-5 flex flex-col items-center gap-3">
            <button
              type="button"
              onClick={scrollToSignup}
              data-testid="provider-landing-simulator-cta"
              className={`inline-flex w-full items-center justify-center gap-2 rounded-2xl px-6 py-4 text-sm font-black transition sm:w-auto sm:min-w-[320px] cursor-pointer ${ctaPrimaryClass}`}
            >
              Quero buscar +{activeScenario.totalPct}% a mais de lucro
              <ArrowRight className="h-4 w-4 shrink-0" />
            </button>
          </div>

          <p
            className={`mt-4 flex items-start gap-2 text-[11px] leading-relaxed ${
              isLight ? "text-slate-500" : "text-zinc-400"
            }`}
          >
            <ShieldCheck
              className={`mt-0.5 h-4 w-4 shrink-0 ${
                isLight ? "text-slate-400" : "text-zinc-500"
              }`}
            />
            <span>{UBT_COMMERCIAL_TRANSPARENCY_NOTE}</span>
          </p>
        </section>

        {/* 5. Bloco 3 — Passo a Passo em 4 Etapas + CTA 4 */}
        <section data-testid="provider-landing-steps" className="mt-10 space-y-4 sm:mt-12">
          <div className="space-y-1">
            <p
              className={`text-xs font-bold uppercase tracking-wider ${
                isLight ? "text-emerald-700" : "text-[#00E676]"
              }`}
            >
              Como começar hoje
            </p>
            <h2
              className={`text-xl font-black tracking-tight sm:text-2xl ${
                isLight ? "text-[#0F172A]" : "text-white"
              }`}
            >
              Do cadastro ao repasse no seu bolso em 4 passos
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            {config.steps.map((step) => (
              <div
                key={step.number}
                className={
                  isLight
                    ? "rounded-3xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-emerald-300"
                    : "rounded-3xl border border-zinc-800 bg-[#121215] p-5 transition hover:border-[#00E676]/40"
                }
              >
                <div
                  className={
                    isLight
                      ? "inline-flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100 text-sm font-black text-emerald-800"
                      : "inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#00E676]/15 text-sm font-black text-[#00E676]"
                  }
                >
                  {step.number}
                </div>
                <h3
                  className={`mt-3 text-base font-extrabold ${
                    isLight ? "text-[#0F172A]" : "text-white"
                  }`}
                >
                  {step.title}
                </h3>
                <p
                  className={`mt-1.5 text-sm leading-relaxed ${
                    isLight ? "text-[#334155]" : "text-zinc-400"
                  }`}
                >
                  {step.description}
                </p>
              </div>
            ))}
          </div>

          {/* CTA 4 — Pós-Passo-a-Passo */}
          <div className="pt-2 text-center">
            <button
              type="button"
              onClick={scrollToSignup}
              data-testid="provider-landing-steps-cta"
              className={
                isLight
                  ? "inline-flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-emerald-600 bg-emerald-50 px-6 py-4 text-sm font-black text-emerald-800 transition hover:bg-[#059669] hover:text-white sm:w-auto cursor-pointer"
                  : "inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-[#00E676]/50 bg-[#00E676]/15 px-6 py-4 text-sm font-black text-[#00E676] transition hover:bg-[#00E676] hover:text-zinc-950 sm:w-auto cursor-pointer"
              }
            >
              Começar o Passo 1 agora (leva 2 min)
              <ArrowRight className="h-4 w-4 shrink-0" />
            </button>
          </div>
        </section>

        {/* 6. Bloco 4 — FAQ (Accordion) */}
        <section data-testid="provider-landing-faq" className="mt-10 space-y-4 sm:mt-12">
          <div className="space-y-1">
            <p
              className={`text-xs font-bold uppercase tracking-wider ${
                isLight ? "text-emerald-700" : "text-[#00E676]"
              }`}
            >
              Dúvidas frequentes
            </p>
            <h2
              className={`text-xl font-black tracking-tight sm:text-2xl ${
                isLight ? "text-[#0F172A]" : "text-white"
              }`}
            >
              Perguntas diretas de quem trabalha em {config.shortLabel}
            </h2>
          </div>

          <div className="space-y-2.5">
            {config.faqs.map((faq, idx) => {
              const isOpen = openFaqIdx === idx;
              return (
                <div
                  key={faq.question}
                  className={
                    isLight
                      ? "overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
                      : "overflow-hidden rounded-2xl border border-zinc-800 bg-[#121215]"
                  }
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                    className={
                      isLight
                        ? "flex w-full items-center justify-between gap-3 px-4 py-4 text-left text-sm font-bold text-[#0F172A] transition hover:bg-slate-50 sm:px-5 cursor-pointer"
                        : "flex w-full items-center justify-between gap-3 px-4 py-4 text-left text-sm font-bold text-white transition hover:bg-zinc-900/70 sm:px-5 cursor-pointer"
                    }
                  >
                    <span>{faq.question}</span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 transition-transform ${
                        isLight ? "text-emerald-600" : "text-[#00E676]"
                      } ${isOpen ? "rotate-180" : ""}`}
                    />
                  </button>
                  {isOpen && (
                    <div
                      className={
                        isLight
                          ? "border-t border-slate-100 bg-slate-50/50 px-4 py-3.5 text-sm leading-relaxed text-[#334155] sm:px-5"
                          : "border-t border-zinc-800/80 px-4 py-3.5 text-sm leading-relaxed text-zinc-300 sm:px-5"
                      }
                    >
                      {faq.answer}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* 7. Formulário Real de Cadastro Embutido (#cadastro-parceiro) */}
        <CommercialInlineSignupForm
          initialSlug={config.slug}
          theme={theme}
          onSubmitOverride={onSignupSubmit}
        />

        {/* Troca Rápida de Categorias + Compartilhar WhatsApp */}
        <section
          className={
            isLight
              ? "mt-8 space-y-5 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:mt-10 sm:p-6"
              : "mt-8 space-y-5 rounded-3xl border border-zinc-800 bg-[#121215] p-5 sm:mt-10 sm:p-6"
          }
        >
          <div className="space-y-1">
            <h3 className={`text-sm font-extrabold ${isLight ? "text-[#0F172A]" : "text-white"}`}>
              Conheça todas as categorias de parceiros em Ubatuba
            </h3>
            <p className={`text-xs ${isLight ? "text-slate-600" : "text-zinc-400"}`}>
              Tem amigos em outra área? Alterne abaixo ou compartilhe direto no WhatsApp.
            </p>
          </div>

          <div
            className="no-scrollbar flex gap-2 overflow-x-auto pb-1"
            data-testid="provider-landing-category-strip"
          >
            {PROVIDER_LANDING_LIST.map((item) => {
              const isCurrent = item.slug === config.slug;
              return (
                <Link
                  key={item.slug}
                  to={`/${item.slug}`}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                    isCurrent
                      ? isLight
                        ? "border-emerald-600 bg-[#059669] text-white"
                        : "border-[#00E676] bg-[#00E676] text-zinc-950"
                      : isLight
                        ? "border-slate-200 bg-slate-50 text-slate-700 hover:border-emerald-300 hover:text-slate-950"
                        : "border-zinc-800 bg-zinc-950 text-zinc-200 hover:border-zinc-600"
                  }`}
                >
                  <span>{item.badgeEmoji}</span>
                  <span>{item.shortLabel}</span>
                </Link>
              );
            })}
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="provider-landing-whatsapp-share"
              className={
                isLight
                  ? "inline-flex items-center justify-center gap-2 rounded-2xl border border-emerald-300 bg-emerald-50 px-5 py-3 text-sm font-extrabold text-emerald-800 transition hover:bg-emerald-100"
                  : "inline-flex items-center justify-center gap-2 rounded-2xl border border-[#00E676]/40 bg-[#00E676]/10 px-5 py-3 text-sm font-extrabold text-[#00E676] transition hover:bg-[#00E676]/20"
              }
            >
              <MessageCircle className="h-4 w-4 shrink-0" />
              Compartilhar no WhatsApp
            </a>

            <button
              type="button"
              onClick={scrollToSignup}
              className={`hidden items-center justify-center gap-2 rounded-2xl px-6 py-3 text-sm font-black transition sm:inline-flex cursor-pointer ${ctaPrimaryClass}`}
            >
              Cadastrar grátis em {config.shortLabel}
              <ArrowRight className="h-4 w-4 shrink-0" />
            </button>
          </div>
        </section>
      </main>

      {/* CTA 5 — Rodapé Fixo Mobile (oculta suavemente quando #cadastro-parceiro está visível) */}
      <div
        className={`sticky bottom-0 z-40 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur-md transition-all duration-200 sm:hidden ${
          isLight
            ? "border-t border-slate-200 bg-white/95 shadow-[0_-6px_20px_rgba(15,23,42,0.08)]"
            : "border-t border-zinc-800/90 bg-[#09090B]/95"
        } ${
          isSignupInView
            ? "pointer-events-none translate-y-full opacity-0"
            : "translate-y-0 opacity-100"
        }`}
      >
        <button
          type="button"
          onClick={scrollToSignup}
          data-testid="provider-landing-sticky-cta"
          className={`flex w-full items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-sm font-black transition active:scale-[0.99] cursor-pointer ${ctaPrimaryClass}`}
        >
          Cadastrar grátis em {config.shortLabel}
          <ArrowRight className="h-4 w-4 shrink-0" />
        </button>
      </div>
    </div>
  );
}
