import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const {
  invokeMock,
  verifyOtpMock,
  navigateMock,
  fetchAccessContextMock,
  getSessionMock,
  onAuthStateChangeMock,
  mockCurrentUserState,
  mockAccessContextState,
} = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  verifyOtpMock: vi.fn(),
  navigateMock: vi.fn(),
  fetchAccessContextMock: vi.fn(),
  getSessionMock: vi.fn(),
  onAuthStateChangeMock: vi.fn(),
  mockCurrentUserState: {
    current: {
      uid: "founder-uid-1",
      name: "Felipe Santander",
      email: "fepasantander@gmail.com",
      role: "admin",
      status: "active",
      isLoading: false,
    } as any,
  },
  mockAccessContextState: {
    current: {
      user_id: "founder-uid-1",
      email: "fepasantander@gmail.com",
      nome: "Felipe Santander",
      global_role: "super_admin",
      is_super_admin: true,
      is_cnpj: false,
      estabelecimento_memberships: [],
      association_memberships: [],
    } as any,
  },
}));

vi.mock("react-router-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router-dom")>();
  return {
    ...actual,
    useNavigate: () => navigateMock,
  };
});

function createChainQueryMock() {
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    order: () => chain,
    limit: () => Promise.resolve({ data: [], error: null }),
    maybeSingle: () => Promise.resolve({ data: null, error: null }),
    then: (res: any) => Promise.resolve({ data: [], error: null }).then(res),
  };
  return chain;
}

vi.mock("@/lib/supabase", () => ({
  supabase: {
    functions: {
      invoke: invokeMock,
    },
    auth: {
      verifyOtp: verifyOtpMock,
      getSession: getSessionMock,
      onAuthStateChange: onAuthStateChangeMock,
    },
    from: () => createChainQueryMock(),
    rpc: () => Promise.resolve({ data: null, error: null }),
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => mockCurrentUserState.current,
}));

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({
    context: mockAccessContextState.current,
    loading: false,
    refresh: vi.fn(),
  }),
  clearAccessContextCache: vi.fn(),
  fetchAccessContext: fetchAccessContextMock,
}));

vi.mock("@/hooks/useActivationStatus", () => ({
  useActivationStatus: () => ({
    status: { user_id: "founder-uid-1" },
    hasPixKey: true,
    welcomeModalSeenAt: "2026-12-01T00:00:00Z",
    hasGodparentCommission: false,
    godparentCommissionTotal: 0,
    refresh: vi.fn(),
  }),
  clearActivationStatusCache: vi.fn(),
}));

vi.mock("@/hooks/useVerticalFlags", () => ({
  useVerticalFlags: () => ({
    isVerticalActive: () => true,
    hasFlagOverride: () => false,
    flags: {},
    loading: false,
  }),
}));

vi.mock("@/hooks/useHomeOnlineProviderCounts", () => ({
  useHomeOnlineProviderCounts: () => ({ counts: {}, loading: false }),
  getOnlineCountForVertical: () => 0,
}));

vi.mock("@/components/notifications/InAppNotificationBell", () => ({
  default: () => <div data-testid="mock-notification-bell" />,
  InAppNotificationBell: () => <div data-testid="mock-notification-bell" />,
}));

vi.mock("@/components/AreaSwitcherDropdown", () => ({
  AreaSwitcherDropdown: () => <div data-testid="mock-area-switcher" />,
}));

vi.mock("@/components/app/GuidedOnboarding", () => ({
  default: () => null,
}));

vi.mock("@/components/ActivationNextStepCard", () => ({
  ActivationNextStepCard: () => null,
}));

vi.mock("@/components/funnel/WelcomeOnboardModal", () => ({
  WelcomeOnboardModal: () => null,
}));

vi.mock("@/components/funnel/UserPixKeyStepModal", () => ({
  UserPixKeyStepModal: () => null,
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

import {
  HML_FOUNDER_EMAIL,
  HML_PROJECT_REF,
  PROD_PROJECT_REF,
  isHomologacaoEnv,
  isHmlFounderSwitcherEnabled,
  getStoredFounderSwitchToken,
  setStoredFounderSwitchToken,
  setStoredActiveHmlPersonaEmail,
} from "@/lib/hmlOnlyGate";
import { HML_PERSONAS_REGISTRY, HML_ALLOWED_PERSONA_EMAILS } from "@/lib/hmlPersonasRegistry";
import { HmlPersonaSwitcherModal } from "@/components/hml/HmlPersonaSwitcherModal";
import { HmlPersonaSwitcherHost } from "@/components/hml/HmlPersonaSwitcherHost";
import { UbtSplashScreen } from "@/components/app/UbtSplashLogo";
import { FEEDBACK_APP_VERSION, FEEDBACK_SW_VERSION } from "@/lib/feedbackContextTracker";
import AppHome from "@/pages/AppHome";

const HML_ENV = {
  supabaseUrl: `https://${HML_PROJECT_REF}.supabase.co`,
  hostname: "ubt-homologacao.vercel.app",
};

const PROD_ENV = {
  supabaseUrl: `https://${PROD_PROJECT_REF}.supabase.co`,
  hostname: "ubtservicos.com.br",
};

describe("v1.50.0 / v1.50.1 — Seletor de 14 Personas do Fundador & Branding Exclusivo HML (Fail-Closed)", () => {
  const originalLocation = window.location;

  beforeEach(() => {
    vi.clearAllMocks();
    setStoredFounderSwitchToken(null);
    setStoredActiveHmlPersonaEmail(null);
    localStorage.setItem("tour_completed", "true");
    getSessionMock.mockResolvedValue({
      data: { session: { user: { email: HML_FOUNDER_EMAIL } } },
    });
    onAuthStateChangeMock.mockReturnValue({
      data: { subscription: { unsubscribe: vi.fn() } },
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: originalLocation,
    });
  });

  it("1. Fail-closed gate: bloqueia estritamente em Produção (URL ou domínio) mesmo para o fundador e mesmo com token", () => {
    expect(isHomologacaoEnv(PROD_ENV)).toBe(false);
    expect(isHmlFounderSwitcherEnabled(HML_FOUNDER_EMAIL, PROD_ENV)).toBe(false);
    expect(
      isHmlFounderSwitcherEnabled(HML_FOUNDER_EMAIL, {
        supabaseUrl: `https://${HML_PROJECT_REF}.supabase.co`,
        hostname: "ubtservicos.vercel.app",
        hasFounderSwitchToken: true,
      }),
    ).toBe(false);
    expect(
      isHmlFounderSwitcherEnabled(HML_FOUNDER_EMAIL, {
        supabaseUrl: `https://${HML_PROJECT_REF}.supabase.co`,
        hostname: "app.ubtservicos.com.br",
        hasFounderSwitchToken: true,
      }),
    ).toBe(false);
    expect(
      isHmlFounderSwitcherEnabled(HML_FOUNDER_EMAIL, {
        supabaseUrl: "",
        hostname: "localhost",
        hasFounderSwitchToken: true,
      }),
    ).toBe(false);

    // Em HML: não-fundador sem token é bloqueado
    expect(isHomologacaoEnv(HML_ENV)).toBe(true);
    expect(isHmlFounderSwitcherEnabled("hml.cliente@ubt.com.br", HML_ENV)).toBe(false);

    // Em HML: fundador ou sessão originada pelo fundador com token é liberada
    expect(isHmlFounderSwitcherEnabled(HML_FOUNDER_EMAIL, HML_ENV)).toBe(true);
    expect(
      isHmlFounderSwitcherEnabled("hml.cliente@ubt.com.br", {
        ...HML_ENV,
        hasFounderSwitchToken: true,
      }),
    ).toBe(true);
  });

  it("2. Registry oficial contém exatamente as 15 personas numeradas 1..15 começando por fepasantander@gmail.com e incluindo #15 Marinheiro (Barcos)", () => {
    expect(HML_PERSONAS_REGISTRY).toHaveLength(15);
    expect(HML_ALLOWED_PERSONA_EMAILS).toHaveLength(15);
    expect(new Set(HML_ALLOWED_PERSONA_EMAILS).size).toBe(15);
    expect(HML_PERSONAS_REGISTRY[0].order).toBe(1);
    expect(HML_PERSONAS_REGISTRY[0].email).toBe(HML_FOUNDER_EMAIL);
    expect(HML_PERSONAS_REGISTRY[13].order).toBe(14);
    expect(HML_PERSONAS_REGISTRY[13].email).toBe("hml.pj.sem.vinculo@ubt.com.br");
    expect(HML_PERSONAS_REGISTRY[14].order).toBe(15);
    expect(HML_PERSONAS_REGISTRY[14].email).toBe("hml.marinheiro@ubt.com.br");
  });

  it("3. HmlPersonaSwitcherModal NÃO renderiza em Produção, mas renderiza todas as 14 personas em HML e executa troca via magiclink OTP", async () => {
    const onClose = vi.fn();

    // Em Produção retorna null mesmo com isOpen=true e e-mail do fundador
    const { container: prodContainer } = render(
      <MemoryRouter>
        <HmlPersonaSwitcherModal
          isOpen
          onClose={onClose}
          currentEmail={HML_FOUNDER_EMAIL}
          currentName="Felipe"
          envOverride={PROD_ENV}
        />
      </MemoryRouter>,
    );
    expect(prodContainer.firstChild).toBeNull();

    // Em HML renderiza as 14 personas + botão Ir para Config > Perfil
    invokeMock.mockResolvedValue({
      data: {
        ok: true,
        token_hash: "hml_otp_hash_mock_123456",
        target_email: "hml.cliente@ubt.com.br",
        founder_switch_token: "signed_founder_token_payload_abcdef1234567890",
      },
      error: null,
    });
    verifyOtpMock.mockResolvedValue({ data: { session: {} }, error: null });
    fetchAccessContextMock.mockResolvedValue({
      userId: "u-3",
      email: "hml.cliente@ubt.com.br",
      role: "usuario",
      isSuperAdmin: false,
      isAdmin: false,
      isCnpj: false,
      estabelecimentoMemberships: [],
      associationMemberships: [],
    });

    render(
      <MemoryRouter>
        <HmlPersonaSwitcherModal
          isOpen
          onClose={onClose}
          currentEmail={HML_FOUNDER_EMAIL}
          currentName="Felipe"
          envOverride={HML_ENV}
        />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("hml-persona-switcher-modal")).toBeInTheDocument();
    expect(screen.getByTestId("hml-switcher-go-perfil-btn")).toBeInTheDocument();
    expect(screen.getByTestId("hml-persona-item-1")).toBeInTheDocument();
    expect(screen.getByTestId("hml-persona-item-14")).toBeInTheDocument();

    // Filtro de busca funciona
    fireEvent.change(screen.getByTestId("hml-switcher-search-input"), {
      target: { value: "hml.cliente" },
    });
    expect(screen.getByTestId("hml-persona-item-3")).toBeInTheDocument();
    expect(screen.queryByTestId("hml-persona-item-14")).not.toBeInTheDocument();

    // Clique na persona #3 chama Edge Function + verifyOtp + grava founder_switch_token
    fireEvent.click(screen.getByTestId("hml-persona-item-3"));

    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("hml-persona-switcher", {
        body: {
          target_email: "hml.cliente@ubt.com.br",
          founder_switch_token: undefined,
        },
      });
      expect(verifyOtpMock).toHaveBeenCalledWith({
        token_hash: "hml_otp_hash_mock_123456",
        type: "magiclink",
      });
      expect(getStoredFounderSwitchToken()).toBe(
        "signed_founder_token_payload_abcdef1234567890",
      );
      expect(onClose).toHaveBeenCalled();
      expect(navigateMock).toHaveBeenCalledWith("/app/home", { replace: true });
    });
  });

  it("4. UbtSplashScreen exibe selo HOMOLOGAÇÃO e anel âmbar SOMENTE em HML (nunca em Produção)", () => {
    const { rerender } = render(<UbtSplashScreen envOverride={PROD_ENV} />);
    expect(screen.queryByTestId("ubt-splash-hml-badge")).not.toBeInTheDocument();
    expect(screen.getByTestId("ubt-splash-circle").className).not.toContain("ring-amber-500");

    rerender(<UbtSplashScreen envOverride={HML_ENV} />);
    expect(screen.getByTestId("ubt-splash-hml-badge")).toBeInTheDocument();
    expect(screen.getByTestId("ubt-splash-hml-badge")).toHaveTextContent("HOMOLOGAÇÃO");
    expect(screen.getByTestId("ubt-splash-circle").className).toContain("ring-amber-500");
  });

  it("5. Contratos estáticos de isolamento HML-only, acesso estático Vite import.meta.env, zero personas em migrations e SW v81", () => {
    // 5a. hmlOnlyGate.ts usa acesso estático direto import.meta.env.VITE_SUPABASE_URL (compatível com Vite define)
    const gateSrc = readFileSync(
      resolve(process.cwd(), "src/lib/hmlOnlyGate.ts"),
      "utf-8",
    );
    expect(gateSrc).toContain("import.meta.env.VITE_SUPABASE_URL");
    expect(gateSrc).not.toContain("(import.meta as any)?.env");
    expect(gateSrc).not.toContain("import.meta?.env");

    // 5b. Script de seed falha fechado em Produção
    const seedSrc = readFileSync(
      resolve(process.cwd(), "scripts/hml/seed-hml-personas.mjs"),
      "utf-8",
    );
    expect(seedSrc).toContain(HML_PROJECT_REF);
    expect(seedSrc).toContain(PROD_PROJECT_REF);
    expect(seedSrc).toContain("process.exit(1)");

    // 5c. Edge Function falha fechada em Produção e usa allowlist + magiclink
    const edgeSrc = readFileSync(
      resolve(process.cwd(), "supabase/functions/hml-persona-switcher/index.ts"),
      "utf-8",
    );
    expect(edgeSrc).toContain(HML_PROJECT_REF);
    expect(edgeSrc).toContain(PROD_PROJECT_REF);
    expect(edgeSrc).toContain("403");
    expect(edgeSrc).toContain("generateLink");
    expect(edgeSrc).toContain("magiclink");

    // 5d. NENHUMA migration SQL insere personas HML
    const migrationsDir = resolve(process.cwd(), "supabase/migrations");
    for (const file of readdirSync(migrationsDir)) {
      if (!file.endsWith(".sql")) continue;
      const sql = readFileSync(resolve(migrationsDir, file), "utf-8");
      expect(sql).not.toContain("hml.admin@ubt.com.br");
      expect(sql).not.toContain("hml.cliente@ubt.com.br");
      expect(sql).not.toContain("hml.mototaxi@ubt.com.br");
      expect(sql).not.toContain("hml.pj.sem.vinculo@ubt.com.br");
    }

    // 5e. Manifest e ícones HML existem
    expect(existsSync(resolve(process.cwd(), "public/manifest-hml.json"))).toBe(true);
    expect(existsSync(resolve(process.cwd(), "public/icons/icon-hml-192.png"))).toBe(true);
    expect(existsSync(resolve(process.cwd(), "public/icons/icon-hml-512.png"))).toBe(true);
    expect(existsSync(resolve(process.cwd(), "public/icons/apple-touch-icon-hml.png"))).toBe(true);

    const manifestHml = JSON.parse(
      readFileSync(resolve(process.cwd(), "public/manifest-hml.json"), "utf-8"),
    );
    expect(manifestHml.name).toBe("UBT Homologação");
    expect(manifestHml.short_name).toBe("UBT HML");
    expect(manifestHml.theme_color).toBe("#F59E0B");

    // 5f. vite.config.ts condiciona branding HML estritamente ao ref HML
    const viteSrc = readFileSync(resolve(process.cwd(), "vite.config.ts"), "utf-8");
    expect(viteSrc).toContain(HML_PROJECT_REF);
    expect(viteSrc).toContain(PROD_PROJECT_REF);
    expect(viteSrc).toContain("manifest-hml.json");

    // 5g. AppHome e PrestadorHome integram avatar com isHmlFounderSwitcherEnabled e preservam fallback /app/config/perfil
    const appHomeSrc = readFileSync(resolve(process.cwd(), "src/pages/AppHome.tsx"), "utf-8");
    expect(appHomeSrc).toContain("isHmlFounderSwitcherEnabled");
    expect(appHomeSrc).toContain("openHmlPersonaSwitcherModal");
    expect(appHomeSrc).toContain('navigate("/app/config/perfil")');

    const prestadorHomeSrc = readFileSync(
      resolve(process.cwd(), "src/pages/PrestadorHome.tsx"),
      "utf-8",
    );
    expect(prestadorHomeSrc).toContain("prestador-home-header-avatar");
    expect(prestadorHomeSrc).toContain("openHmlPersonaSwitcherModal");

    // 5h. SW v81 e tracker sincronizados
    const swSrc = readFileSync(resolve(process.cwd(), "public/sw.js"), "utf-8");
    const htmlSrc = readFileSync(resolve(process.cwd(), "index.html"), "utf-8");
    expect(swSrc).toContain("ubt-v103-prod-20261222");
    expect(htmlSrc).toContain("sw.js?v=20261222_v103");
    expect(FEEDBACK_APP_VERSION).toBe("v1.58.1");
    expect(FEEDBACK_SW_VERSION).toBe("v103");
  });

  it("6. Integração AppHome + HmlPersonaSwitcherHost: clicar na bolinha em HML abre modal com 14 personas sem navegar; em PROD navega para /app/config/perfil", async () => {
    // Cenário A: Homologação (ubt-homologacao.vercel.app + xqujubbqcfqxkfczbidq)
    vi.stubEnv("VITE_SUPABASE_URL", `https://${HML_PROJECT_REF}.supabase.co`);
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...originalLocation, hostname: "ubt-homologacao.vercel.app" },
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={["/app/home"]}>
        <AppHome />
        <HmlPersonaSwitcherHost />
      </MemoryRouter>,
    );

    const hmlAvatar = screen.getByTestId("app-home-header-avatar");
    expect(hmlAvatar.className).toContain("ring-amber-400");
    fireEvent.click(hmlAvatar);

    await waitFor(() => {
      expect(screen.getByTestId("hml-persona-switcher-modal")).toBeInTheDocument();
      expect(screen.getByText("Trocar Usuário de Teste (HML)")).toBeInTheDocument();
      expect(screen.getByTestId("hml-switcher-go-perfil-btn")).toBeInTheDocument();
      expect(screen.getByTestId("hml-persona-item-1")).toBeInTheDocument();
      expect(screen.getByTestId("hml-persona-item-14")).toBeInTheDocument();
    });
    expect(navigateMock).not.toHaveBeenCalledWith("/app/config/perfil");

    unmount();
    vi.clearAllMocks();

    // Cenário B: Produção (ubtservicos.vercel.app + bfqidoduceusbqlnrsol)
    vi.stubEnv("VITE_SUPABASE_URL", `https://${PROD_PROJECT_REF}.supabase.co`);
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...originalLocation, hostname: "ubtservicos.vercel.app" },
    });

    render(
      <MemoryRouter initialEntries={["/app/home"]}>
        <AppHome />
        <HmlPersonaSwitcherHost />
      </MemoryRouter>,
    );

    const prodAvatar = screen.getByTestId("app-home-header-avatar");
    expect(prodAvatar.className).not.toContain("ring-amber-400");
    fireEvent.click(prodAvatar);

    expect(screen.queryByTestId("hml-persona-switcher-modal")).not.toBeInTheDocument();
    expect(navigateMock).toHaveBeenCalledWith("/app/config/perfil");
  });
});
