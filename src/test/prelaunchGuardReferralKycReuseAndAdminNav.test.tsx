import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";

const {
  mockRpc,
  mockFrom,
  mockGetUser,
  mockGetSession,
  mockAccessCtxRef,
  mockCurrentUserRef,
} = vi.hoisted(() => ({
  mockRpc: vi.fn(),
  mockFrom: vi.fn(),
  mockGetUser: vi.fn(),
  mockGetSession: vi.fn(),
  mockAccessCtxRef: { current: null as any },
  mockCurrentUserRef: {
    current: {
      uid: "user-1",
      name: "Felipe Teste",
      email: "fepasantander@gmail.com",
      role: "prestador",
      status: "active",
      kycStatus: "approved",
      carroKycStatus: null,
      ambulanteKycStatus: null,
      diaristaKycStatus: null,
      isLoading: false,
    } as any,
  },
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: mockRpc,
    from: mockFrom,
    channel: vi.fn(() => ({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn(),
    })),
    removeChannel: vi.fn(),
    auth: {
      getUser: mockGetUser,
      getSession: mockGetSession,
      signOut: vi.fn().mockResolvedValue({ error: null }),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
    },
    storage: {
      from: vi.fn(() => ({
        upload: vi.fn().mockResolvedValue({ error: null }),
        getPublicUrl: vi.fn(() => ({ data: { publicUrl: "https://cdn.ubt/doc.jpg" } })),
      })),
    },
  },
}));

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({
    context: mockAccessCtxRef.current,
    loading: false,
    refresh: vi.fn(),
  }),
  fetchAccessContext: vi.fn(async () => mockAccessCtxRef.current),
  clearAccessContextCache: vi.fn(),
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => mockCurrentUserRef.current,
}));

vi.mock("@/hooks/useKycVault", () => ({
  useKycVault: () => ({ vault: null, loading: false }),
}));

vi.mock("@/hooks/useActivationStatus", () => ({
  useActivationStatus: () => ({
    status: { step2_done: false, step3_mp_done: false },
    loading: false,
    step2Done: false,
    step3MpDone: false,
    refresh: vi.fn(),
  }),
  clearActivationStatusCache: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("react-confetti", () => ({ default: () => null }));
vi.mock("canvas-confetti", () => ({ default: vi.fn() }));
vi.mock("@/services/AnalyticsService", () => ({ trackEvent: vi.fn() }));

import {
  canBypassPreLaunchAppLock,
  getBottomNavAdminAreas,
  PRE_LAUNCH_ALLOWED_EMAILS,
} from "@/lib/preLaunchAccess";
import { buildReferralLink, PENDING_REF_STORAGE_KEY } from "@/lib/referralLink";
import LgpdGuard from "@/components/app/LgpdGuard";
import GlobalBottomNav from "@/components/app/GlobalBottomNav";
import BottomNav from "@/components/app/BottomNav";
import VanitySlugRedirectPage from "@/pages/VanitySlugRedirectPage";
import SouFundadorPage from "@/pages/SouFundadorPage";
import { ProviderKycWizardModal } from "@/components/kyc/ProviderKycWizardModal";
import PrestadorHome from "@/pages/PrestadorHome";
import type { AccessContextData } from "@/lib/accessControl";

function makeQueryChain(result: { data?: any; error?: any } = { data: null, error: null }) {
  const chain: any = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    or: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    insert: vi.fn(() => chain),
    update: vi.fn(() => chain),
    upsert: vi.fn(() => chain),
    single: vi.fn(() => Promise.resolve(result)),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    then: (resolve: any, reject?: any) => Promise.resolve(result).then(resolve, reject),
  };
  return chain;
}

function makeCtx(overrides: Partial<AccessContextData> = {}): AccessContextData {
  return {
    user_id: "user-1",
    email: "fepasantander@gmail.com",
    nome: "Felipe Teste",
    tipo_pessoa: "PF",
    is_cnpj: false,
    global_role: "usuario",
    has_admin_access: false,
    has_app_access: true,
    memberships: [],
    establishment_memberships: [],
    pending_unlink_requests: [],
    ...overrides,
  };
}

function LocationProbe() {
  const loc = useLocation();
  return <div data-testid="location-probe">{`${loc.pathname}${loc.search}`}</div>;
}

describe("v1.34.0 — Trava PRE_LAUNCH_MODE, BottomNav + Admin RBAC, 404 Apadrinhamento, iPhone 16, Reuso KYC e Operação Adegas/Pizzas", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    localStorage.clear();
    localStorage.setItem("ubt_tour_completed_prestador", "true");
    mockAccessCtxRef.current = makeCtx();
    mockCurrentUserRef.current = {
      uid: "user-1",
      name: "Felipe Teste",
      email: "fepasantander@gmail.com",
      role: "prestador",
      status: "active",
      kycStatus: "approved",
      carroKycStatus: null,
      ambulanteKycStatus: null,
      diaristaKycStatus: null,
      isLoading: false,
    };
  });

  it("1. canBypassPreLaunchAppLock + LgpdGuard: libera fepasantander@gmail.com e Super Admin; bloqueia usuário comum -> /sou-fundador e anônimo -> /", async () => {
    expect(PRE_LAUNCH_ALLOWED_EMAILS).toContain("fepasantander@gmail.com");
    expect(canBypassPreLaunchAppLock({ email: "fepasantander@gmail.com" })).toBe(true);
    expect(canBypassPreLaunchAppLock({ email: "FEPASANTANDER@GMAIL.COM" })).toBe(true);
    expect(canBypassPreLaunchAppLock({ email: "qualquer@ubatuba.app", isSuperAdmin: true })).toBe(true);
    expect(canBypassPreLaunchAppLock({ email: "comum@ubatuba.app", isSuperAdmin: false })).toBe(false);

    // Usuário autenticado comum tentando entrar em /app/home -> redireciona para /sou-fundador
    mockGetUser.mockResolvedValue({
      data: { user: { id: "u-comum", email: "comum@ubatuba.app" } },
      error: null,
    });
    mockAccessCtxRef.current = makeCtx({
      user_id: "u-comum",
      email: "comum@ubatuba.app",
      global_role: "usuario",
    });
    mockFrom.mockImplementation(() => makeQueryChain({ data: { status: "active" }, error: null }));

    const { unmount } = render(
      <MemoryRouter initialEntries={["/app/home"]}>
        <Routes>
          <Route path="/" element={<LocationProbe />} />
          <Route path="/sou-fundador" element={<LocationProbe />} />
          <Route element={<LgpdGuard />}>
            <Route path="/app/home" element={<div data-testid="app-home-secret">App</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("location-probe")).toHaveTextContent("/sou-fundador");
    });
    expect(screen.queryByTestId("app-home-secret")).not.toBeInTheDocument();
    unmount();

    // Usuário não autenticado tentando entrar em /app/home -> redireciona para /
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });
    render(
      <MemoryRouter initialEntries={["/app/home"]}>
        <Routes>
          <Route path="/" element={<LocationProbe />} />
          <Route element={<LgpdGuard />}>
            <Route path="/app/home" element={<div data-testid="app-home-secret">App</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("location-probe")).toHaveTextContent("/");
    });
  });

  it("2. GlobalBottomNav e BottomNav: NUNCA renderizam em /, /sou-fundador, /404 ou fora da allowlist; botão Admin somente para Super Admin / gestao / gerencia (nunca colaborador/prestador)", () => {
    // 2A: Fora de /app/* (/, /sou-fundador, /rota-404) -> zero BottomNav mesmo para usuário allowlist
    for (const path of ["/", "/sou-fundador", "/nao-existe-404"]) {
      const { unmount } = render(
        <MemoryRouter initialEntries={[path]}>
          <GlobalBottomNav />
        </MemoryRouter>,
      );
      expect(screen.queryByTestId("bottom-nav")).not.toBeInTheDocument();
      expect(screen.queryByTestId("bottom-nav-light")).not.toBeInTheDocument();
      unmount();
    }

    // 2B: Em /app/home para usuário fora da allowlist -> oculto em PRE_LAUNCH_MODE
    mockAccessCtxRef.current = makeCtx({
      user_id: "u-comum",
      email: "comum@ubatuba.app",
      global_role: "usuario",
    });
    mockCurrentUserRef.current = { ...mockCurrentUserRef.current, uid: "u-comum", email: "comum@ubatuba.app" };
    const { unmount: unmountBlocked } = render(
      <MemoryRouter initialEntries={["/app/home"]}>
        <GlobalBottomNav />
      </MemoryRouter>,
    );
    expect(screen.queryByTestId("bottom-nav")).not.toBeInTheDocument();
    unmountBlocked();

    // 2C: Botão Admin na BottomNav — gestao/gerencia/Super Admin VEEM; colaborador/prestador NÃO VEEM
    const gestorCtx = makeCtx({
      email: "fepasantander@gmail.com",
      establishment_memberships: [
        {
          membership_id: "m1",
          estabelecimento_id: "estab-1",
          estabelecimento_nome: "Adega PG",
          role: "gestao",
        },
      ],
    });
    expect(getBottomNavAdminAreas(gestorCtx)).toHaveLength(1);
    expect(getBottomNavAdminAreas(gestorCtx)[0].path).toBe("/admin/estabelecimentos/estab-1");

    mockAccessCtxRef.current = gestorCtx;
    const { unmount: unmountGestor } = render(
      <MemoryRouter initialEntries={["/app/home"]}>
        <BottomNav />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("bottom-nav-admin-tab")).toBeInTheDocument();
    unmountGestor();

    const colabCtx = makeCtx({
      email: "fepasantander@gmail.com",
      establishment_memberships: [
        {
          membership_id: "m2",
          estabelecimento_id: "estab-1",
          estabelecimento_nome: "Adega PG",
          role: "colaborador",
        },
      ],
    });
    expect(getBottomNavAdminAreas(colabCtx)).toHaveLength(0);

    mockAccessCtxRef.current = colabCtx;
    const { unmount: unmountColab } = render(
      <MemoryRouter initialEntries={["/app/home"]}>
        <BottomNav />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("bottom-nav")).toBeInTheDocument();
    expect(screen.queryByTestId("bottom-nav-admin-tab")).not.toBeInTheDocument();
    unmountColab();
  });

  it("3. VanitySlugRedirectPage resolve /teste-9b00 (fundador ou estabelecimento) -> /?ref=teste-9b00 sem 404 e buildReferralLink padroniza /?ref=", async () => {
    expect(buildReferralLink("teste-9b00", "https://ubtservicos.com.br")).toBe(
      "https://ubtservicos.com.br/?ref=teste-9b00",
    );

    mockRpc.mockImplementation(async (fnName: string) => {
      if (fnName === "resolve_referral_slug_details") {
        return { data: { found: false, allowed: false }, error: null };
      }
      if (fnName === "resolve_establishment_referral_code") {
        return {
          data: {
            found: true,
            id: "estab-9b00",
            nome_fantasia: "Bar Teste",
            codigo_apadrinhamento: "teste-9b00",
          },
          error: null,
        };
      }
      return { data: null, error: null };
    });

    render(
      <MemoryRouter initialEntries={["/teste-9b00"]}>
        <Routes>
          <Route path="/" element={<LocationProbe />} />
          <Route path="/:slug" element={<VanitySlugRedirectPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("location-probe")).toHaveTextContent("/?ref=teste-9b00");
    });
    expect(sessionStorage.getItem(PENDING_REF_STORAGE_KEY)).toBe("teste-9b00");
  });

  it("4. SouFundadorPage aplica classes anti-overflow mobile (iPhone 16 393px) e texto atualizado das frentes de Ubatuba", async () => {
    mockGetSession.mockResolvedValue({
      data: { session: { user: { id: "u-fund-1", email: "fundador.muito.longo@ubatuba.app" } } },
    });
    mockRpc.mockImplementation(async (fnName: string) => {
      if (fnName === "get_my_cadastral_profile") {
        return {
          data: {
            id: "u-fund-1",
            nome: "Ana Caiçara",
            email: "fundador.muito.longo@ubatuba.app",
            referral_code: "ana-caicara",
            referral_link_enabled: true,
            cadastro_completo: false,
          },
          error: null,
        };
      }
      return { data: null, error: null };
    });

    render(
      <MemoryRouter initialEntries={["/sou-fundador"]}>
        <SouFundadorPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("sou-fundador-root")).toBeInTheDocument();
    });

    const root = screen.getByTestId("sou-fundador-root");
    expect(root.className).toContain("overflow-x-hidden");
    expect(root.className).toContain("max-w-full");
    expect(screen.getByTestId("section-lancamento-ubt")).toHaveTextContent(
      /Frentes já preparadas para Ubatuba/i,
    );
    expect(screen.getByTestId("official-referral-url")).toHaveTextContent("/?ref=ana-caicara");
  });

  it("5. ProviderKycWizardModal (adegas e arte_cultura) reutiliza automaticamente CNH salva de get_my_saved_kyc_personal_docs() e permite avançar sem reupload", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-1", email: "fepasantander@gmail.com" } },
      error: null,
    });
    mockFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return makeQueryChain({
          data: {
            name: "Felipe Teste",
            cpf: "52998224725",
            data_nascimento: "1990-05-10",
            genero: "masculino",
          },
          error: null,
        });
      }
      return makeQueryChain({ data: null, error: null });
    });
    mockRpc.mockImplementation(async (fnName: string) => {
      if (fnName === "get_my_saved_kyc_personal_docs") {
        return {
          data: {
            doc_tipo: "cnh",
            doc_frente_url: "https://cdn.ubt/cnh-frente.jpg",
            doc_verso_url: "https://cdn.ubt/cnh-verso.jpg",
            selfie_doc_url: "https://cdn.ubt/cnh-selfie.jpg",
            cnh_frente_url: "https://cdn.ubt/cnh-frente.jpg",
            cnh_verso_url: "https://cdn.ubt/cnh-verso.jpg",
            cnh_selfie_url: "https://cdn.ubt/cnh-selfie.jpg",
            has_saved_docs: true,
          },
          error: null,
        };
      }
      return { data: null, error: null };
    });

    // 5A: Adegas na etapa 4 (id_docs)
    const { unmount } = render(
      <MemoryRouter>
        <ProviderKycWizardModal
          isOpen
          category="adegas"
          initialStep={4}
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("kyc-reused-docs-banner")).toHaveTextContent(
        /Documento já cadastrado no seu perfil/i,
      );
      expect(screen.getByTestId("kyc-upload-doc-frente-reused-badge")).toHaveTextContent(
        "Já cadastrado ✓",
      );
    });

    // Avança sem precisar reenviar nenhum arquivo -> vai para etapa 5 (Localização)
    fireEvent.click(screen.getByTestId("kyc-wizard-next-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("kyc-step-adega-location")).toBeInTheDocument();
    });
    unmount();

    // 5B: Arte & Cultura na etapa 1 (arte_responsavel)
    render(
      <MemoryRouter>
        <ProviderKycWizardModal
          isOpen
          category="arte_cultura"
          initialStep={1}
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("kyc-reused-docs-banner")).toHaveTextContent(
        /Documento já cadastrado no seu perfil/i,
      );
      expect(screen.getByTestId("kyc-upload-arte-doc-frente-reused-badge")).toHaveTextContent(
        "Já cadastrado ✓",
      );
    });
  });

  it("6. PrestadorHome exibe botões diretos 'Editar Cardápio' e 'Painel & Pedidos' para Adegas e Pizzas (inclusive via estabelecimento_memberships)", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "prestador_adega") {
        return makeQueryChain({
          data: { user_id: "owner-adega-1", kyc_status: "approved", online: true },
          error: null,
        });
      }
      return makeQueryChain({ data: null, error: null });
    });

    mockRpc.mockImplementation(async (fnName: string, params?: any) => {
      if (fnName === "get_my_operational_establishment_provider" && params?.p_categoria === "pizzas") {
        return {
          data: {
            found: true,
            estabelecimento_id: "estab-pizza-1",
            nome_fantasia: "Pizzaria Caiçara",
            categoria_principal: "pizzas",
            provider_user_id: "owner-pizza-1",
            member_role: "gerencia",
          },
          error: null,
        };
      }
      return { data: { found: false }, error: null };
    });

    render(
      <MemoryRouter initialEntries={["/app/prestador/home"]}>
        <PrestadorHome />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("prestador-card-adega-cardapio")).toHaveTextContent("Editar Cardápio");
      expect(screen.getByTestId("prestador-card-adega-online")).toHaveTextContent("Painel & Pedidos");
      expect(screen.getByTestId("prestador-card-pizza-cardapio")).toHaveTextContent("Editar Cardápio");
      expect(screen.getByTestId("prestador-card-pizza-online")).toHaveTextContent("Painel & Pedidos");
    });
  });
});
