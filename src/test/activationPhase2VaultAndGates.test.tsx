import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";

const { mockRpc, mockFrom, mockInvoke, mockGetUser, mockCurrentUser } = vi.hoisted(() => ({
  mockRpc: vi.fn(),
  mockFrom: vi.fn(),
  mockInvoke: vi.fn(),
  mockGetUser: vi.fn(),
  mockCurrentUser: {
    uid: "user-p2-1",
    name: "Maria Caiçara",
    email: "maria@ubt.app",
    role: "tomador" as const,
    cpf: "52998224725",
    referralCode: "maria-caicara",
    referralLinkEnabled: true,
    isLoading: false,
  },
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: mockRpc,
    from: mockFrom,
    functions: {
      invoke: mockInvoke,
    },
    auth: {
      getUser: mockGetUser,
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      updateUser: vi.fn().mockResolvedValue({ error: null }),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
    },
    storage: {
      from: vi.fn(() => ({
        upload: vi.fn().mockResolvedValue({ error: null }),
        getPublicUrl: vi.fn(() => ({ data: { publicUrl: "https://storage/new.jpg" } })),
      })),
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => mockCurrentUser,
}));

vi.mock("@/hooks/useTheme", () => ({
  useTheme: () => ({
    isDark: true,
    bg: "#09090B",
    surface: "#121215",
    text: "#FFFFFF",
    subtle: "#A1A1AA",
    muted: "#71717A",
    border: "#27272A",
  }),
}));

vi.mock("@/services/PaymentHistoryService", () => ({
  fetchUserPaymentHistory: vi.fn().mockResolvedValue([]),
  paymentToTransaction: vi.fn(),
  isSettledPaymentStatus: vi.fn(() => true),
  deduplicatePaymentHistory: vi.fn((arr: any[]) => arr),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { clearActivationStatusCache } from "@/hooks/useActivationStatus";
import PrestadorCarroOnboarding from "@/pages/PrestadorCarroOnboarding";
import PrestadorMototaxiOnboarding from "@/pages/PrestadorMototaxiOnboarding";
import DiaristaOnboardingPage from "@/pages/DiaristaOnboardingPage";
import { ProviderActivationGate } from "@/components/ProviderActivationGate";
import ConfigPerfilPage from "@/pages/ConfigPerfilPage";
import GerenciarPage from "@/pages/GerenciarPage";
import { AssociationMpStatusBanner } from "@/components/admin/AssociationMpStatusBanner";

function makeChain(result: { data?: any; error?: any } = { data: null, error: null }) {
  const ch: any = {
    select: vi.fn(() => ch),
    eq: vi.fn(() => ch),
    or: vi.fn(() => ch),
    in: vi.fn(() => ch),
    order: vi.fn(() => ch),
    limit: vi.fn(() => ch),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    single: vi.fn(() => Promise.resolve(result)),
    then: (resolve: any, reject?: any) => Promise.resolve(result).then(resolve, reject),
  };
  return ch;
}

function LocationProbe() {
  const loc = useLocation();
  return <div data-testid="location-probe">{`${loc.pathname}${loc.search}`}</div>;
}

describe("Trilha de Ativação Progressiva — Fase 2 (Cofre KYC, Gates, Opção A e Associações)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearActivationStatusCache();
    sessionStorage.clear();
    window.scrollTo = vi.fn();
    Element.prototype.scrollIntoView = vi.fn();
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-p2-1", email: "maria@ubt.app", user_metadata: {} } } });
    mockFrom.mockImplementation(() => makeChain({ data: null, error: null }));
  });

  it("1. Carros reaproveita CNH/selfie do Cofre KYC e Mototáxi NUNCA reaproveita RG puro de Ambulante/Diarista como CNH", async () => {
    // 1a) Carros com CNH no cofre -> 3 badges de reaproveitamento na aba Docs Condutor
    mockRpc.mockImplementation((fn: string) => {
      if (fn === "get_my_kyc_vault") {
        return Promise.resolve({
          data: {
            user_id: "user-p2-1",
            cpf: "52998224725",
            gender: "masculino",
            cnh_categoria: "AB",
            cnh_frente_url: "https://storage/cnh_frente.jpg",
            cnh_verso_url: "https://storage/cnh_verso.jpg",
            selfie_url: "https://storage/selfie.jpg",
            rg_cnh_frente_url: "https://storage/cnh_frente.jpg",
            rg_cnh_verso_url: "https://storage/cnh_verso.jpg",
            sources: { cnh_frente_url: ["mototaxi"] },
          },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    const { unmount } = render(
      <MemoryRouter>
        <PrestadorCarroOnboarding />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Docs Condutor" }));

    await waitFor(() => {
      expect(screen.getAllByTestId("kyc-reused-doc-badge")).toHaveLength(3);
    });
    expect(screen.getAllByText(/✓ Reaproveitado do seu cadastro/i)).toHaveLength(3);
    unmount();

    // 1b) Mototáxi com cofre contendo APENAS RG (de Ambulante/Diarista) + selfie (cnh_frente_url = null)
    mockRpc.mockImplementation((fn: string) => {
      if (fn === "get_my_kyc_vault") {
        return Promise.resolve({
          data: {
            user_id: "user-p2-1",
            cpf: "52998224725",
            rg_cnh_frente_url: "https://storage/rg_ambulante_frente.jpg",
            rg_cnh_verso_url: "https://storage/rg_ambulante_verso.jpg",
            cnh_frente_url: null,
            cnh_verso_url: null,
            selfie_url: "https://storage/selfie_ambulante.jpg",
            sources: { rg_cnh_frente_url: ["ambulante"], selfie_url: ["ambulante"] },
          },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    render(
      <MemoryRouter>
        <PrestadorMototaxiOnboarding />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Docs Condutor" }));

    await waitFor(() => {
      // Apenas selfie pode ser reaproveitada; CNH Frente/Verso NÃO podem herdar RG de Ambulante!
      expect(screen.getAllByTestId("kyc-reused-doc-badge")).toHaveLength(1);
    });
  });

  it("2. Diaristas reaproveita RG/CNH, selfie e comprovante do Cofre KYC com botão 'Substituir arquivo'", async () => {
    mockFrom.mockImplementation(() => makeChain({ data: [], error: null }));
    mockRpc.mockImplementation((fn: string) => {
      if (fn === "get_my_kyc_vault") {
        return Promise.resolve({
          data: {
            user_id: "user-p2-1",
            nome: "Maria Caiçara",
            cpf: "52998224725",
            telefone: "12999998888",
            chave_pix: "maria@ubt.app",
            gender: "feminino",
            cnh_frente_url: "https://storage/cnh_frente.jpg",
            cnh_verso_url: "https://storage/cnh_verso.jpg",
            rg_cnh_frente_url: null,
            rg_cnh_verso_url: null,
            selfie_url: "https://storage/selfie.jpg",
            comprovante_residencia_url: "https://storage/comprovante.jpg",
            sources: {},
          },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    render(
      <MemoryRouter>
        <DiaristaOnboardingPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getAllByTestId("kyc-reused-doc-badge")).toHaveLength(4);
    });
    expect(screen.getAllByRole("button", { name: /Substituir arquivo/i })).toHaveLength(4);
  });

  it("3. ProviderActivationGate: bloqueia Etapa 2 (Chave-Pix), bloqueia Etapa 3 (Mercado Pago) abrindo modal MP, e libera children quando completo (v1.40.0)", async () => {
    // 3a) Falta Etapa 2 (Chave-Pix)
    mockRpc.mockResolvedValueOnce({
      data: {
        user_id: "user-p2-1",
        step1_initial_done: true,
        step2_complementary_done: true,
        has_pix_key: false,
        step3_mp_connected: false,
        next_step: "pix",
        completed_steps: 1,
        total_steps: 3,
      },
      error: null,
    });

    const { unmount: unmount1 } = render(
      <MemoryRouter initialEntries={["/app/prestador/carros/onboarding"]}>
        <Routes>
          <Route
            path="/app/prestador/carros/onboarding"
            element={
              <ProviderActivationGate verticalName="Carros" returnTo="/app/prestador/carros/onboarding">
                <div data-testid="protected-content">Conteúdo Protegido</div>
              </ProviderActivationGate>
            }
          />
          <Route path="/atualizacao-cadastral" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("provider-activation-gate")).toHaveAttribute("data-missing-step", "pix");
    });
    expect(screen.queryByTestId("protected-content")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("provider-gate-pix-cta"));
    await waitFor(() => {
      expect(screen.getByTestId("user-pix-key-step-modal")).toBeInTheDocument();
    });
    unmount1();

    // 3b) Falta Etapa 3 (Mercado Pago)
    clearActivationStatusCache();
    mockRpc.mockResolvedValueOnce({
      data: {
        user_id: "user-p2-1",
        step1_initial_done: true,
        step2_complementary_done: true,
        has_pix_key: true,
        step3_pix_done: true,
        step3_mp_connected: false,
        next_step: "mercadopago",
        completed_steps: 2,
        total_steps: 3,
      },
      error: null,
    });

    const { unmount: unmount2 } = render(
      <MemoryRouter initialEntries={["/app/prestador/carros/online"]}>
        <ProviderActivationGate verticalName="Carros" returnTo="/app/prestador/carros/online">
          <div data-testid="protected-content">Conteúdo Protegido</div>
        </ProviderActivationGate>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("provider-activation-gate")).toHaveAttribute("data-missing-step", "mercadopago");
    });
    fireEvent.click(screen.getByRole("button", { name: /Configurar Conta Mercado Pago/i }));
    await waitFor(() => {
      expect(screen.getByTestId("user-mp-link-step-modal")).toBeInTheDocument();
    });
    unmount2();

    // 3c) Etapas 2 e 3 concluídas -> libera children
    clearActivationStatusCache();
    mockRpc.mockResolvedValueOnce({
      data: {
        user_id: "user-p2-1",
        step1_initial_done: true,
        step2_complementary_done: true,
        has_pix_key: true,
        step3_pix_done: true,
        step3_mp_connected: true,
        next_step: "completed",
        completed_steps: 3,
        total_steps: 3,
      },
      error: null,
    });

    render(
      <MemoryRouter>
        <ProviderActivationGate verticalName="Carros">
          <div data-testid="protected-content">Conteúdo Protegido</div>
        </ProviderActivationGate>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("protected-content")).toBeInTheDocument();
    });
  });

  it("4. Opção A (Zero Atrito Pix) em ConfigPerfilPage e GerenciarPage: mantém link liberado, exibe aviso de Chave Pix e abre PixKeyQuickModal", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "usuarios") {
        return makeChain({
          data: { nome: "Maria Caiçara", referral_code: "maria-caicara", referral_link_enabled: true },
          error: null,
        });
      }
      return makeChain({ data: [], error: null });
    });
    mockRpc.mockImplementation((fn: string) => {
      if (fn === "get_my_activation_status") {
        return Promise.resolve({
          data: {
            user_id: "user-p2-1",
            step1_initial_done: true,
            step2_complementary_done: true,
            step3_mp_connected: false,
            step3_pix_done: false,
            has_pix_key: false,
            next_step: "pix",
            completed_steps: 2,
            provider_next_step: "mercadopago",
            provider_completed_steps: 2,
            total_steps: 3,
          },
          error: null,
        });
      }
      if (fn === "obter_resumo_financeiro_apadrinhamento") {
        return Promise.resolve({
          data: {
            has_pix_key: false,
            possui_chave_pix: false,
            chave_pix_atual: null,
            tipo_chave_pix: null,
            possui_mercadopago: false,
            mp_connected: false,
            total_contingenciado: 12.5,
            total_aguardando_auditoria: 0,
            total_pendente_repasse: 0,
            total_pago: 0,
            proxima_data_repasse: "2027-01-15",
          },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    // 4a) ConfigPerfilPage
    const { unmount } = render(
      <MemoryRouter initialEntries={["/app/config/perfil"]}>
        <ConfigPerfilPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("referral-option-a-notice")).toBeInTheDocument();
    });
    expect(screen.getByText(/Copiar Link/i)).toBeInTheDocument();
    expect(screen.getByText(/Cadastre sua Chave Pix para receber suas comissões todo dia 15/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Cadastrar Chave Pix agora/i }));
    await waitFor(() => {
      expect(screen.getByTestId("pix-key-quick-modal")).toBeInTheDocument();
    });
    unmount();

    // 4b) GerenciarPage
    render(
      <MemoryRouter initialEntries={["/app/gerenciar"]}>
        <GerenciarPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("gerenciar-pix-referral-summary")).toBeInTheDocument();
    });
    expect(screen.getByTestId("gerenciar-pix-referral-summary")).toHaveTextContent(/12,50/);
    fireEvent.click(screen.getByRole("button", { name: /Cadastrar Chave Pix/i }));
    await waitFor(() => {
      expect(screen.getByTestId("pix-key-quick-modal")).toBeInTheDocument();
    });
  });

  it("5. AssociationMpStatusBanner (compatível com AssociationPixStatusBanner) exibe alerta sem Chave Pix e badge verde quando configurada", async () => {
    // Sem Chave Pix cadastrada
    mockRpc.mockResolvedValueOnce({
      data: {
        association_id: "assoc-1",
        has_pix_key: false,
        chave_pix: null,
        tipo_chave_pix: null,
        contingent_amount: 45.0,
        audit_pending_amount: 0,
        pending_amount: 0,
        paid_amount: 0,
        next_payout_date: "2027-01-15",
      },
      error: null,
    });

    const { unmount } = render(
      <MemoryRouter>
        <AssociationMpStatusBanner associationId="assoc-1" associationName="Associação Orla Norte" />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("association-pix-missing-alert")).toBeInTheDocument();
    });
    expect(screen.getByText(/os repasses de 0,5% ficarão contingenciados/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Cadastrar Chave Pix/i })).toBeInTheDocument();
    unmount();

    // Com Chave Pix configurada
    mockRpc.mockResolvedValueOnce({
      data: {
        association_id: "assoc-1",
        has_pix_key: true,
        chave_pix: "68.394.558/0001-32",
        tipo_chave_pix: "cnpj",
        contingent_amount: 0,
        audit_pending_amount: 0,
        pending_amount: 80.5,
        paid_amount: 120,
        next_payout_date: "2027-01-15",
      },
      error: null,
    });

    render(
      <MemoryRouter>
        <AssociationMpStatusBanner associationId="assoc-1" associationName="Associação Orla Norte" />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("association-pix-configured-badge")).toBeInTheDocument();
    });
    expect(screen.getByText(/Chave Pix Configurada · Repasse Dia 15/i)).toBeInTheDocument();
    expect(screen.getByText(/68\.394\.558\/0001-32/i)).toBeInTheDocument();
  });
});
