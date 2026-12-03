import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  getUser: vi.fn(),
  signOut: vi.fn(),
  signInWithPassword: vi.fn(),
  rpc: vi.fn(),
  from: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: mocks.getSession,
      getUser: mocks.getUser,
      signOut: mocks.signOut,
      signInWithPassword: mocks.signInWithPassword,
      onAuthStateChange: vi.fn().mockReturnValue({
        data: { subscription: { unsubscribe: vi.fn() } },
      }),
    },
    rpc: mocks.rpc,
    from: mocks.from,
  },
}));

vi.mock("@/services/AnalyticsService", () => ({
  trackEvent: vi.fn(),
}));

vi.mock("@/services/LoggingService", () => ({
  logSystem: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("@/components/CadastroForm", () => ({
  CadastroForm: () => <div data-testid="mock-cadastro-form">CadastroForm</div>,
}));

vi.mock("@/components/IosInstallModal", () => ({
  default: () => null,
}));

vi.mock("@/components/landing/PublicFooter", () => ({
  default: () => <footer>PublicFooter</footer>,
}));

import Index from "@/pages/Index";
import Login from "@/pages/Login";
import SouFundadorPage from "@/pages/SouFundadorPage";
import { PRE_LAUNCH_MODE, SHOW_PUBLIC_LOGIN_BUTTON } from "@/config/verticalFlags";
import { resolvePostLoginDestination, type AccessContextData } from "@/lib/accessControl";
import * as pwaStandalone from "@/lib/pwaStandalone";
import { clearAccessContextCache } from "@/hooks/useAccessContext";
import { clearActivationStatusCache } from "@/hooks/useActivationStatus";

function buildChain(result: { data?: any; error?: any } = {}) {
  const promise = Promise.resolve({
    data: result.data ?? null,
    error: result.error ?? null,
  });
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    maybeSingle: () => promise,
    single: () => promise,
    then: (resolve: any, reject: any) => promise.then(resolve, reject),
  };
  return chain;
}

function makeCtx(overrides: Partial<AccessContextData> = {}): AccessContextData {
  const isCnpj = overrides.is_cnpj ?? false;
  const globalRole = overrides.global_role ?? "usuario";
  const memberships = overrides.memberships ?? [];
  return {
    user_id: overrides.user_id ?? "u-pf-1",
    email: overrides.email ?? "morador@ubatuba.com",
    nome: overrides.nome ?? "Ana Caiçara",
    tipo_pessoa: isCnpj ? "PJ" : "PF",
    is_cnpj: isCnpj,
    global_role: globalRole,
    has_admin_access:
      overrides.has_admin_access ?? (globalRole !== "usuario" || memberships.length > 0),
    has_app_access: !isCnpj,
    memberships,
    pending_unlink_requests: [],
  };
}

describe("Modo Pré-Lançamento (v1.17.0) — Home Pública, /sou-fundador em 3 Seções e Entrada PWA Standalone", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearAccessContextCache();
    clearActivationStatusCache();
    mocks.signOut.mockResolvedValue({});
    mocks.getSession.mockResolvedValue({ data: { session: null } });
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    mocks.from.mockImplementation(() => buildChain({ data: null }));
    mocks.rpc.mockImplementation(() => Promise.resolve({ data: null, error: null }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("1. Home pública preserva SHOW_PUBLIC_LOGIN_BUTTON = false e exibe botão 'Já sou cadastrado' levando para /login", async () => {
    vi.spyOn(pwaStandalone, "isStandalonePwa").mockReturnValue(false);
    expect(SHOW_PUBLIC_LOGIN_BUTTON).toBe(false);
    expect(PRE_LAUNCH_MODE).toBe(true);

    render(
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route path="/" element={<Index />} />
          <Route path="/login" element={<div>Tela de Login UBT</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.queryByRole("button", { name: /Fazer Login/i })).not.toBeInTheDocument();
    const alreadyBtn = screen.getByTestId("home-already-registered-btn");
    expect(alreadyBtn).toHaveTextContent("Já sou cadastrado");

    fireEvent.click(alreadyBtn);
    await waitFor(() => {
      expect(screen.getByText("Tela de Login UBT")).toBeInTheDocument();
    });
  });

  it("2. resolvePostLoginDestination: PRE_LAUNCH_MODE = true envia PF para /sou-fundador e CNPJ para Admin; PRE_LAUNCH_MODE = false envia PF para /app/home", () => {
    const pfUser = makeCtx({ is_cnpj: false, global_role: "usuario" });
    const pfAdmin = makeCtx({ is_cnpj: false, global_role: "super_admin" });
    const pjAssoc = makeCtx({
      is_cnpj: true,
      global_role: "usuario",
      memberships: [
        {
          membership_id: "m1",
          associacao_id: "assoc-1",
          associacao_nome: "Associação Mototáxi Centro",
          categoria: "mototaxi",
          role: "gestao",
        },
      ],
    });

    expect(resolvePostLoginDestination(pfUser, { preLaunchMode: true })).toBe("/sou-fundador");
    expect(resolvePostLoginDestination(pfAdmin, { preLaunchMode: true })).toBe("/sou-fundador");
    expect(resolvePostLoginDestination(pjAssoc, { preLaunchMode: true })).toBe(
      "/admin/mototaxistas/dashboard",
    );

    expect(resolvePostLoginDestination(pfUser, { preLaunchMode: false })).toBe("/app/home");
    expect(resolvePostLoginDestination(pfAdmin, { preLaunchMode: false })).toBe("/app/home");
    expect(resolvePostLoginDestination(pjAssoc, { preLaunchMode: false })).toBe(
      "/admin/mototaxistas/dashboard",
    );
  });

  it("3. /sou-fundador redireciona usuário deslogado automaticamente para /login (sem formulário de login embutido)", async () => {
    mocks.getSession.mockResolvedValue({ data: { session: null } });
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });

    render(
      <MemoryRouter initialEntries={["/sou-fundador"]}>
        <Routes>
          <Route path="/sou-fundador" element={<SouFundadorPage />} />
          <Route path="/login" element={<div>Login Único Redirecionado</div>} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Login Único Redirecionado")).toBeInTheDocument();
    });
  });

  it("4. /sou-fundador autenticado renderiza as 3 seções (Lançamento UBT, Apadrinhamento com slug+WhatsApp, Atualização Cadastral incompleto vs completo + nota MP/Pix) e switcher Admin", async () => {
    const adminPfCtx = makeCtx({
      user_id: "u-pf-admin",
      nome: "Ana Caiçara",
      email: "ana@ubatuba.com",
      global_role: "super_admin",
    });

    mocks.getSession.mockResolvedValue({
      data: { session: { user: { id: "u-pf-admin", email: "ana@ubatuba.com" } } },
    });

    let step2Done = false;
    mocks.rpc.mockImplementation((fn: string) => {
      if (fn === "get_my_access_context") {
        return Promise.resolve({ data: adminPfCtx, error: null });
      }
      if (fn === "get_my_cadastral_profile") {
        return Promise.resolve({
          data: {
            id: "u-pf-admin",
            nome: "Ana Caiçara",
            email: "ana@ubatuba.com",
            referral_code: "ana-caicara",
            referral_link_enabled: true,
            cadastro_completo: step2Done,
            chave_pix: step2Done ? "ana@ubatuba.com" : null,
            tipo_chave_pix: step2Done ? "email" : null,
          },
          error: null,
        });
      }
      if (fn === "get_my_activation_status") {
        return Promise.resolve({
          data: {
            user_id: "u-pf-admin",
            step1_initial_done: true,
            step2_complementary_done: step2Done,
            step3_mp_connected: false,
            step3_pix_done: step2Done,
            has_pix_key: step2Done,
            chave_pix: step2Done ? "ana@ubatuba.com" : null,
            tipo_chave_pix: step2Done ? "email" : null,
            next_step: step2Done ? "completed" : "complementary",
            completed_steps: step2Done ? 3 : 1,
            provider_next_step: "mercadopago",
            provider_completed_steps: step2Done ? 2 : 1,
            total_steps: 3,
          },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    // 4A: Cadastro incompleto
    const { unmount } = render(
      <MemoryRouter initialEntries={["/sou-fundador"]}>
        <SouFundadorPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("section-lancamento-ubt")).toBeInTheDocument();
    });

    // Saudação exibe apenas o primeiro nome ("Olá, Ana!", sem o sobrenome "Caiçara")
    const greetingHeading = screen.getByTestId("founder-greeting-heading");
    expect(greetingHeading).toHaveTextContent("Olá, Ana!");
    expect(greetingHeading).not.toHaveTextContent("Caiçara");

    // Switcher Admin visível para PF com acesso admin
    expect(screen.getByTestId("area-switcher-dropdown")).toBeInTheDocument();
    expect(screen.getByTestId("founder-go-admin-mobile-btn")).toBeInTheDocument();

    // Seção 1: Lançamento UBT com as 3 frentes ativadas
    const sec1 = screen.getByTestId("section-lancamento-ubt");
    expect(sec1).toHaveTextContent("Lançamento UBT");
    expect(sec1).toHaveTextContent("Coleta Seletiva");
    expect(sec1).toHaveTextContent("Mototaxistas");
    expect(sec1).toHaveTextContent("Carros por app");

    // Seção 2: Apadrinhamento com slug e WhatsApp
    const sec2 = screen.getByTestId("section-apadrinhamento");
    expect(sec2).toHaveTextContent("Apadrinhamento");
    expect(screen.getByDisplayValue("ana-caicara")).toBeInTheDocument();
    expect(screen.getByTestId("share-whatsapp-btn")).toHaveAttribute(
      "href",
      expect.stringContaining("https://wa.me/?text="),
    );

    // Seção 3: Cadastro incompleto -> botão Completar meu cadastro + nota Mercado Pago vs Chave Pix
    const incompleteCard = screen.getByTestId("cadastral-incomplete-card");
    expect(incompleteCard).toBeInTheDocument();
    const completeBtn = screen.getByTestId("complete-cadastral-btn");
    expect(completeBtn).toHaveTextContent("Completar meu cadastro");
    expect(completeBtn).toHaveAttribute("href", "/atualizacao-cadastral?returnTo=/sou-fundador");
    expect(completeBtn.className).toContain("bg-[#00E676]");
    expect(completeBtn.className).toContain("text-[#09090B]");

    const pixCtaBtn = screen.getByTestId("open-pix-modal-from-referral-btn");
    expect(pixCtaBtn).toHaveTextContent("Cadastrar Chave Pix agora");
    expect(pixCtaBtn.className).toContain("bg-[#00E676]");
    expect(pixCtaBtn.className).toContain("text-[#09090B]");

    const infoNote = screen.getByTestId("mp-vs-pix-info-note");
    expect(infoNote).toHaveTextContent(/Mercado Pago é gratuito e obrigatório apenas para quem desejar atuar como Prestador/i);
    expect(infoNote).not.toHaveTextContent(/para receber os 90% em cada serviço/i);
    expect(infoNote).not.toHaveTextContent(/na hora/i);
    expect(infoNote).toHaveTextContent(/Padrinhos e Madrinhas/i);
    expect(infoNote).toHaveTextContent(/Chave Pix/i);
    unmount();

    // 4B: Cadastro completo -> estado Parabéns
    step2Done = true;
    clearActivationStatusCache();
    clearAccessContextCache();

    render(
      <MemoryRouter initialEntries={["/sou-fundador"]}>
        <SouFundadorPage />
      </MemoryRouter>,
    );

    const completeCard = await screen.findByTestId("cadastral-complete-card");
    expect(completeCard).toHaveTextContent(/Cadastro completo! Parabéns/i);
    expect(screen.queryByTestId("cadastral-incomplete-card")).not.toBeInTheDocument();
  });

  it("5. Modo PWA standalone (isStandalonePwa): deslogado em / redireciona para /login; com sessão persistida redireciona direto para /sou-fundador (e /login também auto-redireciona)", async () => {
    vi.spyOn(pwaStandalone, "isStandalonePwa").mockReturnValue(true);

    // 5A: Deslogado abrindo ícone PWA na rota / -> /login
    mocks.getSession.mockResolvedValue({ data: { session: null } });

    const { unmount: unmountUnauth } = render(
      <MemoryRouter initialEntries={["/?source=pwa"]}>
        <Routes>
          <Route path="/" element={<Index />} />
          <Route path="/login" element={<div>Login PWA</div>} />
          <Route path="/sou-fundador" element={<div>Hub Fundador PWA</div>} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Login PWA")).toBeInTheDocument();
    });
    unmountUnauth();

    // 5B: Sessão persistida abrindo ícone PWA na rota / -> /sou-fundador
    const pfCtx = makeCtx({ user_id: "u-pwa-1", is_cnpj: false });
    mocks.getSession.mockResolvedValue({
      data: { session: { user: { id: "u-pwa-1", email: "morador@ubatuba.com" } } },
    });
    mocks.rpc.mockImplementation((fn: string) => {
      if (fn === "get_my_access_context") {
        return Promise.resolve({ data: pfCtx, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    });

    const { unmount: unmountAuth } = render(
      <MemoryRouter initialEntries={["/?source=pwa"]}>
        <Routes>
          <Route path="/" element={<Index />} />
          <Route path="/login" element={<div>Login PWA</div>} />
          <Route path="/sou-fundador" element={<div>Hub Fundador PWA</div>} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Hub Fundador PWA")).toBeInTheDocument();
    });
    unmountAuth();

    // 5C: Sessão persistida abrindo diretamente /login -> auto-redireciona para /sou-fundador sem pedir senha
    render(
      <MemoryRouter initialEntries={["/login"]}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/sou-fundador" element={<div>Hub Fundador Via Login</div>} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Hub Fundador Via Login")).toBeInTheDocument();
    });
  });
});
