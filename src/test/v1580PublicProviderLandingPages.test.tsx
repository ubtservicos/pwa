import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import PublicProviderLandingPage from "@/commercial/PublicProviderLandingPage";
import {
  PROVIDER_LANDING_ALIAS_MAP,
  PROVIDER_LANDING_CATALOG,
  PROVIDER_LANDING_LIST,
  computeExtraProfitEstimate,
  getProviderLandingBySlug,
  type ProviderLandingSlug,
} from "@/commercial/providerLandingCatalog";
import { FEEDBACK_APP_VERSION, FEEDBACK_SW_VERSION } from "@/lib/feedbackContextTracker";

const ROOT = process.cwd();

function LocationEcho() {
  const loc = useLocation();
  return <div data-testid="current-pathname">{loc.pathname}</div>;
}

function CommercialRoutesHarness({ initialEntry }: { initialEntry: string }) {
  return (
    <MemoryRouter
      initialEntries={[initialEntry]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <LocationEcho />
      <Routes>
        {PROVIDER_LANDING_LIST.map((item) => (
          <Route
            key={item.slug}
            path={`/${item.slug}`}
            element={<PublicProviderLandingPage slug={item.slug} />}
          />
        ))}
        {Object.entries(PROVIDER_LANDING_ALIAS_MAP).map(([alias, target]) => (
          <Route
            key={alias}
            path={`/${alias}`}
            element={<Navigate to={`/${target}`} replace />}
          />
        ))}
        <Route path="/login" element={<div data-testid="route-login">Login</div>} />
        <Route path="/cadastro" element={<div data-testid="route-cadastro">Cadastro</div>} />
        <Route path="/app/home" element={<div data-testid="route-app-home">AppHome</div>} />
        <Route path="/admin" element={<div data-testid="route-admin">Admin</div>} />
      </Routes>
    </MemoryRouter>
  );
}

describe("v1.58.0 — Módulo Comercial Isolado (src/commercial/*) · Landings Públicas por Categoria", () => {
  it("1. Isolamento estrutural absoluto: nenhum arquivo em src/commercial/ importa AuthContext, App ou Admin nem faz import estático de supabase", () => {
    const commercialDir = path.join(ROOT, "src", "commercial");
    const files = fs
      .readdirSync(commercialDir)
      .filter((f) => /\.(ts|tsx)$/.test(f));

    expect(files.length).toBeGreaterThanOrEqual(3);
    expect(files).toContain("providerLandingCatalog.ts");
    expect(files).toContain("PublicProviderLandingPage.tsx");
    expect(files).toContain("CommercialInlineSignupForm.tsx");

    const forbiddenEverywhere = [
      /^import\s+.*from\s+["']@\/lib\/supabase["']/m,
      /createClient/,
      /AuthContext/,
      /AdminLayout/,
      /AppHome/,
      /PrestadorHome/,
      /useCurrentUser/,
      /useAccessContext/,
      /@\/pages\//,
      /@\/layouts\//,
      /@\/components\//,
      /window\.(alert|confirm|prompt)\(/,
      /\.(rpc|from)\([^)]*\)\.catch\(/,
      /\bfetch\(/,
    ];

    for (const file of files) {
      const content = fs.readFileSync(path.join(commercialDir, file), "utf8");
      for (const pattern of forbiddenEverywhere) {
        expect(content, `${file} não deve conter ${pattern}`).not.toMatch(pattern);
      }
    }

    const appSrc = fs.readFileSync(path.join(ROOT, "src", "App.tsx"), "utf8");
    expect(appSrc).toMatch(/lazy\(\s*\(\) => import\("\.\/commercial\/PublicProviderLandingPage\.tsx"\)/);
    expect(appSrc).toContain("PROVIDER_LANDING_LIST");
    expect(appSrc).toContain("PROVIDER_LANDING_ALIAS_MAP");
  });

  it("2. Catálogo estático: 8 categorias com % oficiais e soma exata das 3 alavancas em todos os cenários", () => {
    const expectedScenarios: Record<ProviderLandingSlug, [number, number, number]> = {
      pizzas: [30, 45, 55],
      adegas: [30, 45, 55],
      barcos: [35, 50, 65],
      ambulantes: [25, 40, 55],
      mototaxi: [30, 45, 60],
      carros: [30, 45, 60],
      diaristas: [25, 35, 50],
      entregadores: [20, 30, 40],
      pets: [18, 32, 48],
    };

    expect(PROVIDER_LANDING_LIST).toHaveLength(9);

    for (const [slug, [cons, otim, alta]] of Object.entries(expectedScenarios) as Array<
      [ProviderLandingSlug, [number, number, number]]
    >) {
      const cfg = PROVIDER_LANDING_CATALOG[slug];
      expect(cfg).toBeDefined();
      expect(cfg.comparisonRows.length).toBeGreaterThanOrEqual(5);
      expect(cfg.steps).toHaveLength(4);
      expect(cfg.faqs).toHaveLength(4);

      expect(cfg.profitScenarios.conservador.totalPct).toBe(cons);
      expect(cfg.profitScenarios.otimista.totalPct).toBe(otim);
      expect(cfg.profitScenarios.alta_temporada.totalPct).toBe(alta);

      for (const scenario of Object.values(cfg.profitScenarios)) {
        expect(
          scenario.economiaTaxasPct + scenario.novosClientesPct + scenario.zeroCalotePinPct,
        ).toBe(scenario.totalPct);
      }

      for (const alias of cfg.aliases) {
        expect(getProviderLandingBySlug(alias)?.slug).toBe(slug);
      }
    }

    expect(computeExtraProfitEstimate(4000, 45)).toEqual({
      extraMonthlyBrl: 1800,
      extraYearlyBrl: 21600,
      projectedMonthlyBrl: 5800,
    });
  });

  it("3. Acesso 100% sem login nas 8 rotas principais com formulário embutido e redirecionamento limpo de aliases", async () => {
    for (const item of PROVIDER_LANDING_LIST) {
      const { unmount } = render(<CommercialRoutesHarness initialEntry={`/${item.slug}`} />);
      expect(screen.getByTestId(`public-provider-landing-${item.slug}`)).toBeInTheDocument();
      expect(screen.getByTestId("provider-landing-comparison")).toBeInTheDocument();
      expect(screen.getByTestId("provider-landing-profit-simulator")).toBeInTheDocument();
      expect(screen.getByTestId("provider-landing-steps")).toBeInTheDocument();
      expect(screen.getByTestId("provider-landing-faq")).toBeInTheDocument();
      expect(screen.getByTestId("commercial-inline-signup-section")).toBeInTheDocument();
      expect(screen.getByTestId("provider-landing-hero-cta")).toBeInTheDocument();
      expect(screen.getByTestId("provider-landing-sticky-cta")).toBeInTheDocument();
      unmount();
    }

    const sampleAliases: Array<[string, ProviderLandingSlug]> = [
      ["pizzarias", "pizzas"],
      ["bebidas", "adegas"],
      ["marinheiros", "barcos"],
      ["praia", "ambulantes"],
      ["mototaxistas", "mototaxi"],
      ["motoristas", "carros"],
      ["diarista", "diaristas"],
      ["motoboy", "entregadores"],
    ];

    for (const [alias, canonical] of sampleAliases) {
      const { unmount } = render(<CommercialRoutesHarness initialEntry={`/${alias}`} />);
      await waitFor(() => {
        expect(screen.getByTestId("current-pathname").textContent).toBe(`/${canonical}`);
      });
      expect(screen.getByTestId(`public-provider-landing-${canonical}`)).toBeInTheDocument();
      unmount();
    }
  });

  it("4. Interatividade da landing: comparativo, troca de cenários, cálculo do bolso, FAQ accordion, WhatsApp e SEO dinâmico", () => {
    render(<CommercialRoutesHarness initialEntry="/barcos" />);

    expect(document.title).toBe(PROVIDER_LANDING_CATALOG.barcos.seoTitle);
    const metaDesc = document.querySelector('meta[name="description"]');
    expect(metaDesc?.getAttribute("content")).toBe(PROVIDER_LANDING_CATALOG.barcos.seoDescription);

    // Padrão Otimista (+50% em Barcos)
    expect(screen.getByTestId("profit-total-pct")).toHaveTextContent("+50% a mais de lucro estimado");
    expect(screen.getByTestId("provider-landing-simulator-cta")).toHaveTextContent(
      "Quero buscar +50% a mais de lucro",
    );

    // Troca para Conservador (+35%)
    fireEvent.click(screen.getByTestId("scenario-btn-conservador"));
    expect(screen.getByTestId("profit-total-pct")).toHaveTextContent("+35% a mais de lucro estimado");
    expect(screen.getByTestId("provider-landing-simulator-cta")).toHaveTextContent(
      "Quero buscar +35% a mais de lucro",
    );

    // Troca para Alta Temporada (+65%)
    fireEvent.click(screen.getByTestId("scenario-btn-alta_temporada"));
    expect(screen.getByTestId("profit-total-pct")).toHaveTextContent("+65% a mais de lucro estimado");
    expect(screen.getByTestId("provider-landing-simulator-cta")).toHaveTextContent(
      "Quero buscar +65% a mais de lucro",
    );

    // Simulador opcional do bolso (R$ 10.000/mês * 65% = +R$ 6.500/mês e +R$ 78.000/ano)
    const input = screen.getByTestId("profit-base-input");
    fireEvent.change(input, { target: { value: "10000" } });
    expect(screen.getByTestId("profit-extra-monthly").textContent).toMatch(/6\.500/);
    expect(screen.getByTestId("profit-extra-yearly").textContent).toMatch(/78\.000/);

    // FAQ accordion abre segunda pergunta
    const secondFaqBtn = screen.getByRole("button", {
      name: PROVIDER_LANDING_CATALOG.barcos.faqs[1].question,
    });
    fireEvent.click(secondFaqBtn);
    expect(screen.getByText(PROVIDER_LANDING_CATALOG.barcos.faqs[1].answer)).toBeInTheDocument();

    // Botão compartilhar WhatsApp
    const waLink = screen.getByTestId("provider-landing-whatsapp-share");
    const waHref = waLink.getAttribute("href") || "";
    expect(waHref).toContain("https://wa.me/?text=");
    expect(decodeURIComponent(waHref)).toContain("+50%");
  });

  it("5. Zero colisão com rotas existentes (/app/home, /admin, /login, /cadastro) e SW v103 sincronizado", () => {
    const existingRoutes = [
      { path: "/login", testId: "route-login" },
      { path: "/cadastro", testId: "route-cadastro" },
      { path: "/app/home", testId: "route-app-home" },
      { path: "/admin", testId: "route-admin" },
    ];

    for (const r of existingRoutes) {
      const { unmount } = render(<CommercialRoutesHarness initialEntry={r.path} />);
      expect(screen.getByTestId(r.testId)).toBeInTheDocument();
      unmount();
    }

    const swSrc = fs.readFileSync(path.join(ROOT, "public", "sw.js"), "utf8");
    const htmlSrc = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
    expect(swSrc).toContain("ubt-v107-prod-20261228");
    expect(htmlSrc).toContain("/sw.js?v=20261228_v107");
    expect(FEEDBACK_APP_VERSION).toBe("v1.60.0");
    expect(FEEDBACK_SW_VERSION).toBe("v107");
  });
});
