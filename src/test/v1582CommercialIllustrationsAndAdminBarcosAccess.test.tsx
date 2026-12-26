import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const { mockFrom, mockIsVerticalActive, mockSetVerticalActive, mockAccessCtx } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockIsVerticalActive: vi.fn((vertical: string) => vertical !== "barcos"),
  mockSetVerticalActive: vi.fn(() => Promise.resolve({ ok: true })),
  mockAccessCtx: {
    user_id: "u-sa-1",
    email: "fepasantander@gmail.com",
    nome: "Super Admin UBT",
    tipo_pessoa: "PF",
    is_cnpj: false,
    global_role: "super_admin",
    has_admin_access: true,
    has_app_access: true,
    memberships: [],
    establishment_memberships: [],
    pending_unlink_requests: [],
  } as any,
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (...args: any[]) => mockFrom(...args),
    rpc: vi.fn(() => Promise.resolve({ data: null, error: null })),
    channel: vi.fn(() => {
      const ch: any = { on: vi.fn(() => ch), subscribe: vi.fn(() => ch) };
      return ch;
    }),
    removeChannel: vi.fn(),
    auth: {
      getUser: vi.fn(() => Promise.resolve({ data: { user: { id: "u-sa-1" } }, error: null })),
      getSession: vi.fn(() => Promise.resolve({ data: { session: null }, error: null })),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      signOut: vi.fn(() => Promise.resolve({ error: null })),
    },
  },
}));

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({ context: mockAccessCtx, loading: false, refresh: vi.fn() }),
  clearAccessContextCache: vi.fn(),
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "u-sa-1",
    name: "Super Admin UBT",
    email: "fepasantander@gmail.com",
    role: "super_admin",
    isLoading: false,
  }),
}));

vi.mock("@/hooks/useVerticalFlags", () => ({
  useVerticalFlags: () => ({
    flags: { barcos: false },
    loading: false,
    isVerticalActive: (v: string) => mockIsVerticalActive(v),
    setVerticalActive: (...args: any[]) => mockSetVerticalActive(...args),
    refresh: vi.fn(),
  }),
}));

vi.mock("@/hooks/useActivePlatformSplit", () => ({
  useActivePlatformSplit: () => ({
    ubtTotalFeePct: 17.5,
    providerNetPct: 82.5,
    creditCardFeePct: 4.99,
    loading: false,
  }),
}));

import PublicProviderLandingPage from "@/commercial/PublicProviderLandingPage";
import { PROVIDER_LANDING_LIST } from "@/commercial/providerLandingCatalog";
import { AdminLayout } from "@/layouts/AdminLayout";
import AdminBarcosDashboardPage from "@/pages/admin/AdminBarcosDashboardPage";
import { FEEDBACK_APP_VERSION, FEEDBACK_SW_VERSION } from "@/lib/feedbackContextTracker";

const ROOT = process.cwd();

function makeChain(rows: any[] = []) {
  const ch: any = {
    select: vi.fn(() => ch),
    eq: vi.fn(() => ch),
    in: vi.fn(() => ch),
    order: vi.fn(() => ch),
    limit: vi.fn(() => ch),
    maybeSingle: vi.fn(() => Promise.resolve({ data: rows[0] ?? null, error: null })),
    single: vi.fn(() => Promise.resolve({ data: rows[0] ?? null, error: null })),
    then: (resolve: any) => Promise.resolve({ data: rows, error: null }).then(resolve),
  };
  return ch;
}

describe("v1.58.2 — Ilustrações Comerciais Exclusivas, Tabela Visual, Acesso Admin Barcos (OFF) e QR Estático Permanente", () => {
  let fetchSpy: ReturnType<typeof vi.spyOn> | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
    mockIsVerticalActive.mockImplementation((v: string) => v !== "barcos");
    mockFrom.mockImplementation(() => makeChain([]));
    if (typeof globalThis.fetch === "function") {
      fetchSpy = vi.spyOn(globalThis, "fetch");
    }
  });

  afterEach(() => {
    fetchSpy?.mockRestore();
    fetchSpy = null;
  });

  it("1. Renderiza ilustração SVG exclusiva, selos de ecossistema UBT, tabela comparativa visual, 6 CTAs e #cadastro-parceiro nas 8 rotas com ZERO fetch", () => {
    for (const item of PROVIDER_LANDING_LIST) {
      const { unmount } = render(
        <MemoryRouter
          initialEntries={[`/${item.slug}`]}
          future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
        >
          <PublicProviderLandingPage slug={item.slug} />
        </MemoryRouter>,
      );

      // Ilustração exclusiva da vertical
      const illus = screen.getByTestId("commercial-hero-illustration");
      expect(illus).toHaveAttribute("data-category", item.slug);
      expect(illus.querySelector("svg")).not.toBeNull();

      // Identidade oficial local + 3 selos de ecossistema UBT
      expect(screen.getByTestId("provider-landing-campaign-ribbon")).toHaveTextContent(
        "O APP DE UBATUBA · 63 PRAIAS · 54 BAIRROS · 100% LOCAL",
      );
      expect(screen.getByTestId("provider-landing-campaign-ribbon")).toHaveTextContent(
        "O dinheiro de Ubatuba gira na economia local!",
      );

      const eco = screen.getByTestId("provider-landing-ecosystem-badges");
      expect(eco).toHaveTextContent("Indicou, Ganhou!");
      expect(eco).toHaveTextContent("Associações Parceiras");
      expect(eco).toHaveTextContent("Prêmios Todo Ano!");

      // Tabela comparativa visual semântica
      const table = screen.getByTestId("provider-landing-comparison-table");
      expect(table.tagName).toBe("TABLE");
      expect(table).toHaveTextContent("Critério");
      expect(table).toHaveTextContent("Outros Apps / Intermediários");
      expect(table).toHaveTextContent("UBT Serviços");
      expect(table).toHaveTextContent("MELHOR ESCOLHA");

      // CTAs e formulário embutido
      expect(screen.getByTestId("provider-landing-header-cta")).toBeInTheDocument();
      expect(screen.getByTestId("provider-landing-hero-cta")).toBeInTheDocument();
      expect(screen.getByTestId("provider-landing-comparison-cta")).toBeInTheDocument();
      expect(screen.getByTestId("provider-landing-simulator-cta")).toBeInTheDocument();
      expect(screen.getByTestId("provider-landing-steps-cta")).toBeInTheDocument();
      expect(screen.getByTestId("provider-landing-sticky-cta")).toBeInTheDocument();
      expect(screen.getByTestId("commercial-inline-signup-section")).toBeInTheDocument();

      unmount();
    }

    if (fetchSpy) {
      expect(fetchSpy).not.toHaveBeenCalled();
    }
  });

  it("2. AdminLayout permite expandir 'Barcos' e navegar para /admin/barcos MESMO quando barcos está OFF (Em breve)", () => {
    render(
      <MemoryRouter
        initialEntries={["/admin"]}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
      >
        <AdminLayout>
          <div>Admin Home</div>
        </AdminLayout>
      </MemoryRouter>,
    );

    // Exibe selo 'Em breve' indicando que está OFF no App, mas permanece clicável e expansível no Admin
    expect(screen.getByTestId("admin-nav-badge-barcos")).toHaveTextContent("Em breve");

    const barcosGroup = screen.getByTestId("admin-nav-group-barcos");
    const barcosBtn = barcosGroup.querySelector("button") as HTMLButtonElement;
    fireEvent.click(barcosBtn);

    expect(within(barcosGroup).getByText("Dashboard")).toBeInTheDocument();
    expect(within(barcosGroup).getByText("Embarcações / Frota")).toBeInTheDocument();
    expect(within(barcosGroup).getByText("Roteiros & Combos")).toBeInTheDocument();
    expect(within(barcosGroup).getByText("Reservas & Serviços")).toBeInTheDocument();
    expect(within(barcosGroup).getByText("Mapa Operacional")).toBeInTheDocument();

    // Confirma em App.tsx que /admin/barcos* NÃO usa VerticalRouteGuard (enquanto /app/barcos mantém a trava)
    const appSrc = fs.readFileSync(path.join(ROOT, "src", "App.tsx"), "utf8");
    expect(appSrc).toContain(
      '<Route path="/admin/barcos" element={adminGuard(<AdminBarcosDashboardPage />',
    );
    expect(appSrc).not.toMatch(/path="\/admin\/barcos[^"]*"[^>]*VerticalRouteGuard/);
    expect(appSrc).toContain(
      '<Route path="/app/barcos" element={<VerticalRouteGuard vertical="barcos"',
    );
  });

  it("3. AdminBarcosDashboardPage renderiza o toggle ON/OFF (Em breve) acessível mesmo com barcos = false", async () => {
    render(
      <MemoryRouter
        initialEntries={["/admin/barcos"]}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
      >
        <AdminBarcosDashboardPage accessContextOverride={mockAccessCtx} />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("admin-vertical-toggle-bar-barcos")).toBeInTheDocument();
    });
    expect(screen.getByTestId("admin-vertical-status-pill-barcos")).toHaveTextContent(
      /Desativada · Em breve/i,
    );
    const toggleSwitch = screen.getByTestId("admin-vertical-switch-barcos");
    expect(toggleSwitch).toHaveAttribute("aria-checked", "false");
    fireEvent.click(toggleSwitch);
    expect(screen.getByTestId("admin-vertical-confirm-modal-barcos")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("admin-vertical-confirm-btn-barcos"));
    await waitFor(() => {
      expect(mockSetVerticalActive).toHaveBeenCalledWith("barcos", true);
    });
  });

  it("4. QR Code Estático Permanente gerado em SVG e PNG 1200x1200 com payload https://ubtservicos.vercel.app e SW v104 sincronizado", () => {
    const svgPath = path.join(ROOT, "docs", "materiais-impressos", "ubt-qr-permanente-producao.svg");
    const pngPath = path.join(ROOT, "docs", "materiais-impressos", "ubt-qr-permanente-producao-1200px.png");

    expect(fs.existsSync(svgPath)).toBe(true);
    expect(fs.existsSync(pngPath)).toBe(true);

    const svgContent = fs.readFileSync(svgPath, "utf8");
    expect(svgContent).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svgContent).toContain("https://ubtservicos.vercel.app");
    expect(svgContent).toContain('fill="#FFFFFF"');
    expect(svgContent).toContain('fill="#000000"');

    const pngBuf = fs.readFileSync(pngPath);
    expect(pngBuf.length).toBeGreaterThan(1000);
    // PNG magic signature
    expect(pngBuf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
    // IHDR width = 1200, height = 1200
    expect(pngBuf.readUInt32BE(16)).toBe(1200);
    expect(pngBuf.readUInt32BE(20)).toBe(1200);

    const swSrc = fs.readFileSync(path.join(ROOT, "public", "sw.js"), "utf8");
    const htmlSrc = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
    expect(swSrc).toContain("ubt-v105-prod-20261222");
    expect(htmlSrc).toContain("/sw.js?v=20261222_v105");
    expect(FEEDBACK_APP_VERSION).toBe("v1.59.0");
    expect(FEEDBACK_SW_VERSION).toBe("v105");
  });
});
