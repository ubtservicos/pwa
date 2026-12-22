import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowDown,
  ArrowRight,
  Calculator,
  Check,
  ChevronDown,
  MessageCircle,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  X,
} from "lucide-react";
import {
  PROVIDER_LANDING_CATALOG,
  PROVIDER_LANDING_LIST,
  UBT_COMMERCIAL_TRANSPARENCY_NOTE,
  computeExtraProfitEstimate,
  type ProfitScenarioId,
  type ProviderLandingSlug,
} from "./providerLandingCatalog";

export interface PublicProviderLandingPageProps {
  slug: ProviderLandingSlug;
}

const SCENARIO_ORDER: ProfitScenarioId[] = ["conservador", "otimista", "alta_temporada"];

function formatBrl(value: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 0,
  }).format(Math.max(0, Math.round(value)));
}

export default function PublicProviderLandingPage({ slug }: PublicProviderLandingPageProps) {
  const config = PROVIDER_LANDING_CATALOG[slug];
  const [scenarioId, setScenarioId] = useState<ProfitScenarioId>("otimista");
  const [monthlyProfit, setMonthlyProfit] = useState<number>(config.defaultMonthlyProfitBrl);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);

  // Sync defaults and dynamic SEO tags when switching category
  useEffect(() => {
    setScenarioId("otimista");
    setMonthlyProfit(config.defaultMonthlyProfitBrl);
    setOpenFaqIdx(0);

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

  const activeScenario = config.profitScenarios[scenarioId];
  const altaTemporadaPct = config.profitScenarios.alta_temporada.totalPct;
  const cadastroHref = `/cadastro?categoria=${config.slug}`;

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

  const scrollToComparison = () => {
    const el = document.getElementById("comparativo");
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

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

  return (
    <div
      className="min-h-screen bg-[#09090B] text-zinc-100 font-sans antialiased selection:bg-[#00E676]/30 selection:text-white"
      data-testid={`public-provider-landing-${config.slug}`}
    >
      {/* 1. Header Comercial Limpo */}
      <header className="sticky top-0 z-40 border-b border-zinc-800/80 bg-[#09090B]/92 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 py-3">
          <Link to="/" className="flex min-w-0 items-center gap-2.5 focus:outline-none">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#00E676]/40 bg-[#00E676]/15 text-sm font-black tracking-tight text-[#00E676]">
              UBT
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-extrabold tracking-tight text-white">
                UBT Serviços
              </div>
              <div className="truncate text-[11px] font-medium text-[#00E676]">
                Ubatuba · Para Parceiros
              </div>
            </div>
          </Link>

          <div className="flex shrink-0 items-center gap-2">
            <Link
              to="/login"
              className="rounded-xl border border-zinc-700/80 bg-zinc-900/90 px-3 py-2 text-xs font-semibold text-zinc-200 transition hover:border-zinc-500 hover:text-white"
            >
              Entrar
            </Link>
            <Link
              to="/cadastro"
              className="rounded-xl bg-[#00E676] px-3.5 py-2 text-xs font-extrabold text-zinc-950 shadow-lg shadow-[#00E676]/20 transition hover:bg-[#19f088]"
            >
              Cadastrar grátis
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pb-28 pt-6 sm:pb-16 sm:pt-10">
        {/* 2. Hero Persuasivo */}
        <section
          className="relative overflow-hidden rounded-3xl border border-zinc-800 bg-gradient-to-b from-[#121215] via-[#101214] to-[#0B0D0F] p-5 shadow-2xl sm:p-8 md:p-10"
          data-testid="provider-landing-hero"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-[#00E676]/15 blur-3xl"
          />

          <div className="relative flex flex-col gap-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#00E676]/40 bg-[#00E676]/15 px-3 py-1 text-xs font-extrabold text-[#00E676]">
                <TrendingUp className="h-3.5 w-3.5 shrink-0" />
                Até +{altaTemporadaPct}% a mais de lucro na UBT
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700 bg-zinc-900/90 px-3 py-1 text-xs font-semibold text-zinc-200">
                <span>{config.badgeEmoji}</span>
                {config.title}
              </span>
            </div>

            <div className="max-w-3xl space-y-3">
              <h1 className="text-2xl font-black leading-tight tracking-tight text-white sm:text-4xl">
                {config.heroHeadline}
              </h1>
              <p className="text-sm leading-relaxed text-zinc-300 sm:text-base">
                {config.heroSubheadline}
              </p>
            </div>

            {/* 3 Pílulas de Vantagem Imediata */}
            <div className="flex flex-wrap gap-2">
              {config.heroPills.map((pill) => (
                <span
                  key={pill}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950/90 px-3 py-1.5 text-xs font-bold text-zinc-100"
                >
                  <Check className="h-3.5 w-3.5 shrink-0 text-[#00E676]" />
                  {pill}
                </span>
              ))}
            </div>

            {/* CTAs do Hero */}
            <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center">
              <Link
                to={cadastroHref}
                data-testid="provider-landing-hero-cta"
                className="inline-flex items-center justify-center gap-2 rounded-2xl bg-[#00E676] px-6 py-3.5 text-sm font-black text-zinc-950 shadow-lg shadow-[#00E676]/25 transition hover:bg-[#19f088]"
              >
                Quero lucrar mais na UBT
                <ArrowRight className="h-4 w-4 shrink-0" />
              </Link>
              <button
                type="button"
                onClick={scrollToComparison}
                className="inline-flex items-center justify-center gap-2 rounded-2xl border border-zinc-700 bg-zinc-900/80 px-5 py-3.5 text-sm font-bold text-zinc-100 transition hover:border-zinc-500 hover:bg-zinc-800"
              >
                Ver comparativo e % de ganho
                <ArrowDown className="h-4 w-4 shrink-0 text-[#00E676]" />
              </button>
            </div>
          </div>
        </section>

        {/* 3. Bloco 1 — Comparativo Direto */}
        <section
          id="comparativo"
          data-testid="provider-landing-comparison"
          className="mt-8 scroll-mt-20 space-y-4 sm:mt-12"
        >
          <div className="space-y-1">
            <p className="text-xs font-bold uppercase tracking-wider text-[#00E676]">
              Comparativo real
            </p>
            <h2 className="text-xl font-black tracking-tight text-white sm:text-2xl">
              Por que a UBT é muito mais vantajosa?
            </h2>
            <p className="text-sm text-zinc-400">
              Veja lado a lado a diferença entre continuar no modelo antigo e trabalhar na UBT Serviços em Ubatuba.
            </p>
          </div>

          <div className="overflow-hidden rounded-3xl border border-zinc-800 bg-[#121215]">
            <div className="hidden grid-cols-12 border-b border-zinc-800 bg-zinc-950/80 px-5 py-3 text-xs font-bold uppercase tracking-wider sm:grid">
              <div className="col-span-3 text-zinc-400">Critério</div>
              <div className="col-span-4 text-rose-400">
                Como é hoje · {config.comparisonCompetitorLabel}
              </div>
              <div className="col-span-5 text-[#00E676]">Na UBT Serviços</div>
            </div>

            <div className="divide-y divide-zinc-800/80">
              {config.comparisonRows.map((row) => (
                <div
                  key={row.topic}
                  className="grid grid-cols-1 gap-2.5 p-4 sm:grid-cols-12 sm:items-center sm:gap-4 sm:px-5 sm:py-4"
                >
                  <div className="text-xs font-bold uppercase tracking-wide text-zinc-400 sm:col-span-3 sm:text-sm sm:normal-case sm:text-zinc-200">
                    {row.topic}
                  </div>
                  <div className="flex items-start gap-2 rounded-xl border border-rose-500/20 bg-rose-500/5 px-3 py-2 text-xs text-rose-200 sm:col-span-4 sm:text-sm">
                    <X className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                    <span>{row.other}</span>
                  </div>
                  <div className="flex items-start gap-2 rounded-xl border border-[#00E676]/25 bg-[#00E676]/10 px-3 py-2 text-xs font-semibold text-emerald-100 sm:col-span-5 sm:text-sm">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#00E676]" />
                    <span>{row.ubt}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Cartão Conta na Ponta do Lápis */}
          <div className="rounded-3xl border border-amber-400/30 bg-gradient-to-br from-amber-500/10 via-[#121215] to-[#121215] p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-400/15 text-amber-300">
                <Calculator className="h-5 w-5" />
              </div>
              <div className="space-y-2.5">
                <div className="text-xs font-extrabold uppercase tracking-wider text-amber-300">
                  Conta na ponta do lápis
                </div>
                <h3 className="text-base font-black text-white sm:text-lg">
                  {config.leverageExplanation.title}
                </h3>
                <p className="text-sm leading-relaxed text-zinc-300">
                  {config.leverageExplanation.summary}
                </p>
                <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-2">
                  <div className="rounded-2xl border border-rose-500/25 bg-zinc-950/80 p-3 text-xs leading-relaxed text-zinc-300">
                    <span className="font-bold text-rose-300">Antes: </span>
                    {config.leverageExplanation.exampleBefore}
                  </div>
                  <div className="rounded-2xl border border-[#00E676]/30 bg-zinc-950/80 p-3 text-xs leading-relaxed text-zinc-200">
                    <span className="font-bold text-[#00E676]">Na UBT: </span>
                    {config.leverageExplanation.exampleAfter}
                  </div>
                </div>
                <p className="text-xs font-bold text-amber-200 sm:text-sm">
                  {config.leverageExplanation.takeAway}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 4. Bloco 2 — Simulador em % a mais de lucro */}
        <section
          id="simulador"
          data-testid="provider-landing-profit-simulator"
          className="mt-8 scroll-mt-20 rounded-3xl border border-[#00E676]/30 bg-[#121215] p-5 shadow-xl sm:mt-12 sm:p-8"
        >
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#00E676]">
              <Sparkles className="h-3.5 w-3.5" />
              Projeção transparente de ganho
            </div>
            <h2 className="text-xl font-black tracking-tight text-white sm:text-2xl">
              Simulador de % a mais de lucro em {config.shortLabel}
            </h2>
            <p className="text-sm text-zinc-400">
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
                  className={`flex flex-col items-center justify-center rounded-2xl border px-2 py-3 text-center transition ${
                    isSelected
                      ? "border-[#00E676] bg-[#00E676] text-zinc-950 shadow-lg shadow-[#00E676]/25"
                      : "border-zinc-800 bg-zinc-950/90 text-zinc-200 hover:border-zinc-600"
                  }`}
                >
                  <span className="text-xs font-extrabold leading-tight sm:text-sm">
                    {sc.label}
                  </span>
                  <span
                    className={`mt-0.5 text-xs font-black ${
                      isSelected ? "text-zinc-950" : "text-[#00E676]"
                    }`}
                  >
                    +{sc.totalPct}%
                  </span>
                </button>
              );
            })}
          </div>

          {/* Destaque Gigante Esmeralda */}
          <div className="mt-5 rounded-3xl border border-[#00E676]/35 bg-gradient-to-br from-[#00E676]/15 via-zinc-950 to-zinc-950 p-5 text-center sm:p-6">
            <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              {activeScenario.subtitle}
            </p>
            <div
              data-testid="profit-total-pct"
              className="mt-1.5 text-3xl font-black tracking-tight text-[#00E676] sm:text-5xl"
            >
              +{activeScenario.totalPct}% a mais de lucro estimado
            </div>
            <p className="mt-2 text-xs text-zinc-300">
              Composição exata: +{activeScenario.economiaTaxasPct}% taxas/mensalidade +{" "}
              +{activeScenario.novosClientesPct}% novos clientes + +{activeScenario.zeroCalotePinPct}% proteção PIN
            </p>
          </div>

          {/* 3 Barras de Decomposição Visual */}
          <div className="mt-5 space-y-3.5">
            <div className="rounded-2xl border border-zinc-800/90 bg-zinc-950/80 p-3.5">
              <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                <span className="font-semibold text-zinc-200">{activeScenario.economiaLabel}</span>
                <span className="shrink-0 font-black text-[#00E676]">
                  +{activeScenario.economiaTaxasPct}%
                </span>
              </div>
              <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full rounded-full bg-[#00E676] transition-all duration-300"
                  style={{ width: leverBarWidth(activeScenario.economiaTaxasPct) }}
                />
              </div>
            </div>

            <div className="rounded-2xl border border-zinc-800/90 bg-zinc-950/80 p-3.5">
              <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                <span className="font-semibold text-zinc-200">{activeScenario.clientesLabel}</span>
                <span className="shrink-0 font-black text-cyan-400">
                  +{activeScenario.novosClientesPct}%
                </span>
              </div>
              <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full rounded-full bg-cyan-400 transition-all duration-300"
                  style={{ width: leverBarWidth(activeScenario.novosClientesPct) }}
                />
              </div>
            </div>

            <div className="rounded-2xl border border-zinc-800/90 bg-zinc-950/80 p-3.5">
              <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                <span className="font-semibold text-zinc-200">{activeScenario.pinLabel}</span>
                <span className="shrink-0 font-black text-amber-300">
                  +{activeScenario.zeroCalotePinPct}%
                </span>
              </div>
              <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full rounded-full bg-amber-300 transition-all duration-300"
                  style={{ width: leverBarWidth(activeScenario.zeroCalotePinPct) }}
                />
              </div>
            </div>
          </div>

          {/* Simulador Opcional do Bolso do Prestador */}
          <div className="mt-6 rounded-2xl border border-zinc-800 bg-zinc-950/90 p-4 sm:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-extrabold text-white">
                  Aplique esse % no seu ganho atual
                </h3>
                <p className="text-xs text-zinc-400">
                  Informe quanto você lucra hoje por mês para estimar o extra no seu bolso:
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-zinc-400">R$</span>
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="Lucro mensal atual em reais"
                  data-testid="profit-base-input"
                  value={monthlyProfit === 0 ? "" : String(monthlyProfit)}
                  onChange={(e) => handleNumericInput(e.target.value)}
                  className="w-28 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-right text-sm font-black text-white focus:border-[#00E676] focus:outline-none"
                />
                <span className="text-xs text-zinc-400">/mês</span>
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
                className="h-2 w-full cursor-pointer accent-[#00E676]"
              />
              <div className="mt-1 flex justify-between text-[11px] text-zinc-500">
                <span>{formatBrl(config.minMonthlyProfitBrl)}</span>
                <span>{formatBrl(config.maxMonthlyProfitBrl)}</span>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-2xl border border-[#00E676]/30 bg-[#00E676]/10 p-3.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-200">
                  Ganho extra no mês
                </div>
                <div
                  data-testid="profit-extra-monthly"
                  className="mt-1 text-xl font-black text-[#00E676]"
                >
                  +{formatBrl(estimate.extraMonthlyBrl)} / mês a mais
                </div>
              </div>

              <div className="rounded-2xl border border-amber-400/30 bg-amber-500/10 p-3.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-200">
                  Ganho extra no ano
                </div>
                <div
                  data-testid="profit-extra-yearly"
                  className="mt-1 text-xl font-black text-amber-300"
                >
                  +{formatBrl(estimate.extraYearlyBrl)} / ano a mais
                </div>
              </div>

              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/90 p-3.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
                  Novo lucro mensal estimado
                </div>
                <div className="mt-1 text-xl font-black text-white">
                  {formatBrl(estimate.projectedMonthlyBrl)} / mês
                </div>
              </div>
            </div>
          </div>

          <p className="mt-4 flex items-start gap-2 text-[11px] leading-relaxed text-zinc-400">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500" />
            <span>{UBT_COMMERCIAL_TRANSPARENCY_NOTE}</span>
          </p>
        </section>

        {/* 5. Bloco 3 — Passo a Passo em 4 Etapas */}
        <section
          data-testid="provider-landing-steps"
          className="mt-8 space-y-4 sm:mt-12"
        >
          <div className="space-y-1">
            <p className="text-xs font-bold uppercase tracking-wider text-[#00E676]">
              Como começar hoje
            </p>
            <h2 className="text-xl font-black tracking-tight text-white sm:text-2xl">
              Do cadastro ao repasse no seu bolso em 4 passos
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            {config.steps.map((step) => (
              <div
                key={step.number}
                className="rounded-3xl border border-zinc-800 bg-[#121215] p-5 transition hover:border-[#00E676]/40"
              >
                <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#00E676]/15 text-sm font-black text-[#00E676]">
                  {step.number}
                </div>
                <h3 className="mt-3 text-base font-extrabold text-white">{step.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">
                  {step.description}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* 6. Bloco 4 — FAQ (Accordion) */}
        <section
          data-testid="provider-landing-faq"
          className="mt-8 space-y-4 sm:mt-12"
        >
          <div className="space-y-1">
            <p className="text-xs font-bold uppercase tracking-wider text-[#00E676]">
              Dúvidas frequentes
            </p>
            <h2 className="text-xl font-black tracking-tight text-white sm:text-2xl">
              Perguntas diretas de quem trabalha em {config.shortLabel}
            </h2>
          </div>

          <div className="space-y-2.5">
            {config.faqs.map((faq, idx) => {
              const isOpen = openFaqIdx === idx;
              return (
                <div
                  key={faq.question}
                  className="overflow-hidden rounded-2xl border border-zinc-800 bg-[#121215]"
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                    className="flex w-full items-center justify-between gap-3 px-4 py-4 text-left text-sm font-bold text-white transition hover:bg-zinc-900/70 sm:px-5"
                  >
                    <span>{faq.question}</span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-[#00E676] transition-transform ${
                        isOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="border-t border-zinc-800/80 px-4 py-3.5 text-sm leading-relaxed text-zinc-300 sm:px-5">
                      {faq.answer}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Troca Rápida de Categorias + Compartilhar WhatsApp */}
        <section className="mt-8 space-y-5 rounded-3xl border border-zinc-800 bg-[#121215] p-5 sm:mt-12 sm:p-6">
          <div className="space-y-1">
            <h3 className="text-sm font-extrabold text-white">
              Conheça todas as categorias de parceiros em Ubatuba
            </h3>
            <p className="text-xs text-zinc-400">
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
                      ? "border-[#00E676] bg-[#00E676] text-zinc-950"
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
              className="inline-flex items-center justify-center gap-2 rounded-2xl border border-[#00E676]/40 bg-[#00E676]/10 px-5 py-3 text-sm font-extrabold text-[#00E676] transition hover:bg-[#00E676]/20"
            >
              <MessageCircle className="h-4 w-4 shrink-0" />
              Enviar esta página no WhatsApp
            </a>

            <Link
              to={cadastroHref}
              className="hidden items-center justify-center gap-2 rounded-2xl bg-[#00E676] px-6 py-3 text-sm font-black text-zinc-950 shadow-lg shadow-[#00E676]/20 transition hover:bg-[#19f088] sm:inline-flex"
            >
              Cadastrar grátis em {config.shortLabel}
              <ArrowRight className="h-4 w-4 shrink-0" />
            </Link>
          </div>
        </section>
      </main>

      {/* Rodapé Fixo Mobile */}
      <div className="sticky bottom-0 z-40 border-t border-zinc-800/90 bg-[#09090B]/95 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur-md sm:hidden">
        <Link
          to={cadastroHref}
          data-testid="provider-landing-sticky-cta"
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#00E676] px-5 py-3.5 text-sm font-black text-zinc-950 shadow-lg shadow-[#00E676]/25 transition active:scale-[0.99]"
        >
          Cadastrar grátis em {config.shortLabel}
          <ArrowRight className="h-4 w-4 shrink-0" />
        </Link>
      </div>
    </div>
  );
}
