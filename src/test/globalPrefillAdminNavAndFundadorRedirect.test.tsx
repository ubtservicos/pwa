import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";

const {
  mockRpc,
  mockFrom,
  mockGetUser,
  mockGetSession,
  mockSignUp,
  mockAccessCtxRef,
  mockCurrentUserRef,
} = vi.hoisted(() => ({
  mockRpc: vi.fn(),
  mockFrom: vi.fn(),
  mockGetUser: vi.fn(),
  mockGetSession: vi.fn(),
  mockSignUp: vi.fn(),
  mockAccessCtxRef: { current: null as any },
  mockCurrentUserRef: {
    current: {
      uid: "user-fepa",
      name: "Felipe Patricio Cataldo Santander",
      email: "fepasantander@gmail.com",
      phone: "11953423954",
      role: "usuario",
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
      signUp: mockSignUp,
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

vi.mock("@/hooks/useGeolocation", () => ({
  useGeolocation: () => ({ coords: null, address: "", refresh: vi.fn() }),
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

vi.mock("@/hooks/usePwaInstall", () => ({
  usePwaInstall: () => ({
    showInstallBtn: false,
    isStandalone: false,
    isIOS: false,
    install: vi.fn(),
  }),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("react-confetti", () => ({ default: () => null }));
vi.mock("canvas-confetti", () => ({ default: vi.fn() }));
vi.mock("@/services/AnalyticsService", () => ({ trackEvent: vi.fn() }));
vi.mock("@/services/LoggingService", () => ({ logSystem: vi.fn() }));

import BottomNav from "@/components/app/BottomNav";
import { AdminRoute } from "@/components/admin/AdminRoute";
import { CadastroForm } from "@/components/CadastroForm";
import SouFundadorPage from "@/pages/SouFundadorPage";
import { ProviderKycWizardModal } from "@/components/kyc/ProviderKycWizardModal";
import { RECENT_FOUNDER_SIGNUP_KEY } from "@/lib/preLaunchAccess";
import { clearCanonicalPrefillCache } from "@/hooks/useCanonicalUserPrefill";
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
    user_id: "user-fepa",
    email: "fepasantander@gmail.com",
    nome: "Felipe Patricio Cataldo Santander",
    tipo_pessoa: "PF",
    is_cnpj: false,
    global_role: "usuario",
    has_admin_access: true,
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

const FULL_CANONICAL_PREFILL = {
  authenticated: true,
  user_id: "user-fepa",
  gender_locked_by_kyc: true,
  personal: {
    nome_completo: "Felipe Patricio Cataldo Santander",
    cpf: "30464502810",
    data_nascimento: "1982-03-19",
    email: "fepasantander@gmail.com",
    telefone: "(11) 95342-3954",
    sexo: "masculino",
    chave_pix: "fepasantander@gmail.com",
    tipo_chave_pix: "email",
  },
  documents: {
    doc_tipo: "cnh",
    doc_frente_url: "https://cdn.ubt/fepa-cnh-frente.jpg",
    doc_verso_url: "https://cdn.ubt/fepa-cnh-verso.jpg",
    selfie_doc_url: "https://cdn.ubt/fepa-cnh-selfie.jpg",
    cnh_frente_url: "https://cdn.ubt/fepa-cnh-frente.jpg",
    cnh_verso_url: "https://cdn.ubt/fepa-cnh-verso.jpg",
    cnh_selfie_url: "https://cdn.ubt/fepa-cnh-selfie.jpg",
    cnh_numero: "9988776655",
    ear_cnh: true,
  },
  address: {
    cep: "11680-000",
    rua: "Av. Iperoig",
    numero: "420",
    complemento: "Loja 2",
    bairro: "Centro",
    cidade: "Ubatuba",
    estado: "SP",
    latitude: -23.433,
    longitude: -45.083,
  },
  business: {
    nome_fantasia: "Adega do Litoral",
    razao_social: "Adega do Litoral LTDA",
    cnpj: "11222333000181",
    cnpj_doc_url: "https://cdn.ubt/cnpj-doc.pdf",
    inscricao_estadual: "123.456.789.000",
    inscricao_estadual_doc_url: "https://cdn.ubt/ie-doc.pdf",
    alvara_funcionamento_url: "https://cdn.ubt/alvara.pdf",
    bairros_atendidos: ["Centro", "Itaguá"],
    horario_funcionamento: "10h às 23h",
    titular_pix_doacao: "Felipe Santander",
    chave_pix_doacao: "fepasantander@gmail.com",
  },
  sources_found: ["auth.users", "profiles", "prestador_mototaxi", "estabelecimentos"],
};

describe("v1.34.2 — Botão Admin direto p/ /admin, Pós-Cadastro -> /sou-fundador e Pré-preenchimento Global Canônico", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    localStorage.clear();
    clearCanonicalPrefillCache();
    mockAccessCtxRef.current = makeCtx();
    mockCurrentUserRef.current = {
      uid: "user-fepa",
      name: "Felipe Patricio Cataldo Santander",
      email: "fepasantander@gmail.com",
      phone: "11953423954",
      role: "usuario",
      status: "active",
      kycStatus: "approved",
      carroKycStatus: null,
      ambulanteKycStatus: null,
      diaristaKycStatus: null,
      isLoading: false,
    };
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-fepa", email: "fepasantander@gmail.com" } },
      error: null,
    });
    mockGetSession.mockResolvedValue({ data: { session: null }, error: null });
    mockFrom.mockImplementation(() => makeQueryChain({ data: null, error: null }));
    mockRpc.mockImplementation(async (fn: string) => {
      if (fn === "get_my_canonical_prefill_data") {
        return { data: FULL_CANONICAL_PREFILL, error: null };
      }
      if (fn === "sync_my_canonical_profile_data") {
        return { data: { ok: true, user_id: "user-fepa" }, error: null };
      }
      return { data: null, error: null };
    });
  });

  it("1. Clique no botão Admin da BottomNav para fepasantander@gmail.com (mesmo com global_role='usuario' + 3 associações) navega em 1 clique para /admin e AdminRoute renderiza o painel", async () => {
    mockAccessCtxRef.current = makeCtx({
      global_role: "usuario",
      memberships: [
        {
          membership_id: "m1",
          associacao_id: "a1",
          associacao_nome: "Côco & Cia",
          categoria: "coleta_seletiva",
          role: "gestao",
        },
        {
          membership_id: "m2",
          associacao_id: "a2",
          associacao_nome: "Moto UBT",
          categoria: "mototaxi",
          role: "gestao",
        },
      ],
    });

    render(
      <MemoryRouter initialEntries={["/app/home"]}>
        <Routes>
          <Route
            path="/app/home"
            element={
              <div>
                <div data-testid="app-home-view">App Home</div>
                <BottomNav />
              </div>
            }
          />
          <Route
            path="/admin"
            element={
              <AdminRoute>
                <div data-testid="admin-dashboard-rendered">Admin UBT Liberado</div>
              </AdminRoute>
            }
          />
          <Route path="/login" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>,
    );

    const adminBtn = screen.getByTestId("bottom-nav-admin-tab");
    fireEvent.click(adminBtn);

    // Navega em 1 clique diretamente para /admin sem menu intermediário nem bounce de volta para /app/home
    await waitFor(() => {
      expect(screen.getByTestId("admin-dashboard-rendered")).toHaveTextContent("Admin UBT Liberado");
    });
    expect(screen.queryByTestId("mobile-admin-area-sheet")).not.toBeInTheDocument();
  });

  it("2. Submissão de cadastro novo em CadastroForm redireciona imediatamente para /sou-fundador?boas-vindas=1 sem ficar preso em /", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "waitlist") {
        return makeQueryChain({
          data: [
            {
              id: "wl-new-1",
              nome: "Lucas Caiçara",
              email: "lucas.caicara@ubatuba.app",
              referral_code: "lucas-caicara",
            },
          ],
          error: null,
        });
      }
      return makeQueryChain({ data: null, error: null });
    });
    mockSignUp.mockResolvedValue({
      data: { user: { id: "u-lucas", email: "lucas.caicara@ubatuba.app" }, session: null },
      error: null,
    });
    mockGetSession.mockResolvedValue({ data: { session: null }, error: null });
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });

    render(
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route path="/" element={<CadastroForm />} />
          <Route
            path="/sou-fundador"
            element={
              <>
                <LocationProbe />
                <SouFundadorPage />
              </>
            }
          />
          <Route path="/login" element={<div data-testid="login-bounce">Login</div>} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByPlaceholderText(/Nome Completo/i), {
      target: { value: "Lucas Caiçara" },
    });
    fireEvent.change(screen.getByPlaceholderText("000.000.000-00"), {
      target: { value: "52998224725" },
    });
    fireEvent.change(screen.getByPlaceholderText("(12) 99999-9999"), {
      target: { value: "12991234567" },
    });
    fireEvent.change(screen.getByPlaceholderText(/seu\.email@exemplo\.com/i), {
      target: { value: "lucas.caicara@ubatuba.app" },
    });

    const pwdInputs = screen.getAllByPlaceholderText(/Mínimo 6 caracteres|Repita sua senha|••••/i);
    fireEvent.change(pwdInputs[0], { target: { value: "senha123" } });
    fireEvent.change(pwdInputs[1], { target: { value: "senha123" } });

    const submitBtn = screen.getByRole("button", { name: /^Cadastrar$/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByTestId("location-probe")).toHaveTextContent("/sou-fundador?boas-vindas=1");
    });

    expect(screen.getByTestId("sou-fundador-root")).toBeInTheDocument();
    expect(screen.queryByTestId("login-bounce")).not.toBeInTheDocument();
    expect(sessionStorage.getItem(RECENT_FOUNDER_SIGNUP_KEY)).toContain("lucas-caicara");
  });

  it("3. ProviderKycWizardModal em Adegas (Etapas 3, 4, 5 e 6) e Arte & Cultura pré-preenche TODOS os campos de get_my_canonical_prefill_data() sem campos em branco e chama sync_my_canonical_profile_data ao avançar", async () => {
    // 3A: Adegas (fluxo institucional PJ com Docs do Local) — Etapa 3 (Dados Pessoais)
    const { unmount: unmountStep3 } = render(
      <MemoryRouter>
        <ProviderKycWizardModal isOpen category="adegas" initialStep={3} isEstablishmentAccount onClose={vi.fn()} />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("kyc-input-fullname")).toHaveValue("Felipe Patricio Cataldo Santander");
      expect(screen.getByTestId("kyc-input-cpf")).toHaveValue("304.645.028-10");
      expect(screen.getByTestId("kyc-input-email")).toHaveValue("fepasantander@gmail.com");
      expect(screen.getByTestId("kyc-input-birthdate")).toHaveValue("1982-03-19");
      expect(screen.getByTestId("kyc-select-genero")).toHaveValue("masculino");
    });

    // Avança Etapa 3 -> chama sync_my_canonical_profile_data e vai para Etapa 4 (Docs Pessoais já reutilizados)
    fireEvent.click(screen.getByTestId("kyc-wizard-next-btn"));

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith(
        "sync_my_canonical_profile_data",
        expect.objectContaining({
          p_data: expect.objectContaining({
            nome_completo: "Felipe Patricio Cataldo Santander",
            cpf: "30464502810",
            data_nascimento: "1982-03-19",
            email: "fepasantander@gmail.com",
          }),
        }),
      );
      expect(screen.getByTestId("kyc-reused-docs-banner")).toHaveTextContent(
        /Documento já cadastrado no seu perfil/i,
      );
      expect(screen.getByTestId("kyc-upload-doc-frente-reused-badge")).toHaveTextContent("Já cadastrado ✓");
    });

    // Avança Etapa 4 -> Etapa 5 (Localização já preenchida)
    fireEvent.click(screen.getByTestId("kyc-wizard-next-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("kyc-adega-cep")).toHaveValue("11680-000");
      expect(screen.getByTestId("kyc-adega-rua")).toHaveValue("Av. Iperoig");
      expect(screen.getByTestId("kyc-adega-numero")).toHaveValue("420");
      expect(screen.getByTestId("kyc-adega-bairro")).toHaveValue("Centro");
    });

    // Avança Etapa 5 -> Etapa 6 (Documentos PJ já preenchidos)
    fireEvent.click(screen.getByTestId("kyc-wizard-next-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("kyc-adega-cnpj")).toHaveValue("11.222.333/0001-81");
      expect(screen.getByTestId("kyc-adega-ie")).toHaveValue("123.456.789.000");
    });
    unmountStep3();

    // 3B: Arte & Cultura — Etapa 1 (Identificação do Responsável já preenchida)
    render(
      <MemoryRouter>
        <ProviderKycWizardModal isOpen category="arte_cultura" initialStep={1} onClose={vi.fn()} />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("kyc-arte-input-fullname")).toHaveValue("Felipe Patricio Cataldo Santander");
      expect(screen.getByTestId("kyc-arte-input-cpf")).toHaveValue("304.645.028-10");
      expect(screen.getByTestId("kyc-arte-input-birthdate")).toHaveValue("1982-03-19");
      expect(screen.getByTestId("kyc-arte-input-email")).toHaveValue("fepasantander@gmail.com");
      expect(screen.getByTestId("kyc-upload-arte-doc-frente-reused-badge")).toHaveTextContent("Já cadastrado ✓");
    });
  });
});
