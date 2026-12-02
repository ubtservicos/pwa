import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const { mockRpc, mockFrom, mockInvoke, mockAuth } = vi.hoisted(() => ({
  mockRpc: vi.fn(),
  mockFrom: vi.fn(),
  mockInvoke: vi.fn(),
  mockAuth: {
    getSession: vi.fn(),
    getUser: vi.fn(),
    onAuthStateChange: vi.fn(),
    signOut: vi.fn(),
  },
}));

function makeChain(result: { data: any; error: any } = { data: [], error: null }) {
  const chain: any = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    or: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    single: vi.fn(() => Promise.resolve(result)),
    then: (resolve: any, reject?: any) => Promise.resolve(result).then(resolve, reject),
  };
  return chain;
}

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: mockRpc,
    from: mockFrom,
    functions: { invoke: mockInvoke },
    auth: mockAuth,
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "user-f2-1",
    name: "João Caiçara",
    email: "joao@ubt.app",
    role: "tomador",
    referralCode: "joao-caicara",
    referralLinkEnabled: true,
    isLoading: false,
  }),
}));

vi.mock("@/hooks/useTheme", () => ({
  useTheme: () => ({
    isDark: true,
    bg: "#09090B",
    surface: "#121215",
    surfaceHover: "#18181B",
    border: "#27272A",
    text: "#FAFAFA",
    subtle: "#A1A1AA",
    muted: "#71717A",
    inputBg: "#09090B",
    inputBdr: "#27272A",
  }),
}));

vi.mock("@/services/PaymentHistoryService", () => ({
  fetchUserPaymentHistory: vi.fn().mockResolvedValue([]),
  paymentToTransaction: vi.fn(),
  isSettledPaymentStatus: vi.fn().mockReturnValue(false),
  deduplicatePaymentHistory: vi.fn().mockReturnValue([]),
}));

vi.mock("@/services/AnalyticsService", () => ({
  trackEvent: vi.fn(),
}));

import { clearActivationStatusCache } from "@/hooks/useActivationStatus";
import { ActivationNextStepCard } from "@/components/ActivationNextStepCard";
import { ProviderActivationGate } from "@/components/ProviderActivationGate";
import { PixKeyQuickModal } from "@/components/PixKeyQuickModal";
import { AssociationPixStatusBanner } from "@/components/admin/AssociationPixStatusBanner";
import SouFundadorPage from "@/pages/SouFundadorPage";
import GerenciarPage from "@/pages/GerenciarPage";

describe("Fase 2 (v1.15.1) — Trilha Zero-Atrito Pix, Trava de Auditoria e Associações", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearActivationStatusCache();
    mockFrom.mockImplementation(() => makeChain({ data: [], error: null }));
    mockAuth.getSession.mockResolvedValue({ data: { session: null } });
    mockAuth.getUser.mockResolvedValue({ data: { user: null }, error: null });
    mockAuth.onAuthStateChange.mockReturnValue({
      data: { subscription: { unsubscribe: vi.fn() } },
    });
  });

  it("1. ActivationNextStepCard mode='general' exibe Chave Pix (e NÃO Mercado Pago) no Passo 3 da AppHome", async () => {
    mockRpc.mockResolvedValueOnce({
      data: {
        user_id: "user-f2-1",
        step1_initial_done: true,
        step2_complementary_done: true,
        step3_mp_connected: false,
        step3_pix_done: false,
        has_pix_key: false,
        chave_pix: null,
        tipo_chave_pix: null,
        next_step: "pix",
        completed_steps: 2,
        provider_next_step: "mercadopago",
        provider_completed_steps: 2,
        total_steps: 3,
      },
      error: null,
    });

    render(
      <MemoryRouter initialEntries={["/app/home"]}>
        <ActivationNextStepCard mode="general" returnTo="/app/home" />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Passo 3 de 3 · Informe sua Chave Pix/i)).toBeInTheDocument();
    });

    const card = screen.getByTestId("activation-next-step-card");
    expect(card).toHaveAttribute("data-mode", "general");
    expect(card).toHaveAttribute("data-next-step", "pix");
    expect(card.textContent).not.toMatch(/Mercado Pago/i);

    fireEvent.click(screen.getByRole("button", { name: /Cadastrar Chave Pix/i }));
    await waitFor(() => {
      expect(screen.getByTestId("pix-key-quick-modal")).toBeInTheDocument();
    });
  });

  it("2. ActivationNextStepCard mode='provider' e ProviderActivationGate mantêm exigência de Mercado Pago OAuth e aviso de independência para Prestadores", async () => {
    const providerWithoutMp = {
      user_id: "user-f2-1",
      step1_initial_done: true,
      step2_complementary_done: true,
      step3_mp_connected: false,
      step3_pix_done: true,
      has_pix_key: true,
      chave_pix: "joao@ubt.app",
      tipo_chave_pix: "email",
      next_step: "completed",
      completed_steps: 3,
      provider_next_step: "mercadopago",
      provider_completed_steps: 2,
      total_steps: 3,
    };

    mockRpc.mockResolvedValue({ data: providerWithoutMp, error: null });

    // 2a) PrestadorHome: mesmo com has_pix_key = true, exige Mercado Pago OAuth
    const { unmount } = render(
      <MemoryRouter initialEntries={["/app/prestador/home"]}>
        <ActivationNextStepCard mode="provider" returnTo="/app/prestador/home" />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Passo 3 de 3 · Vincule sua conta Mercado Pago/i)).toBeInTheDocument();
    });
    expect(screen.getByTestId("activation-next-step-card")).toHaveAttribute("data-mode", "provider");
    unmount();

    // 2b) ProviderActivationGate: bloqueia mesmo com Chave Pix preenchida e mantém aviso de independência
    clearActivationStatusCache();
    render(
      <MemoryRouter initialEntries={["/app/prestador/mototaxi/online"]}>
        <ProviderActivationGate verticalName="Mototáxi" returnTo="/app/prestador/mototaxi/online">
          <div data-testid="protected-provider-view">Área do Prestador</div>
        </ProviderActivationGate>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("provider-activation-gate")).toHaveAttribute("data-missing-step", "mercadopago");
    });
    expect(screen.queryByTestId("protected-provider-view")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Configurar Conta Mercado Pago/i }));
    await waitFor(() => {
      expect(screen.getByText(/Você já tem conta no Mercado Pago\?/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /Ainda não tenho conta/i }));
    expect(
      screen.getByText(/A UBT Serviços não é uma empresa do Mercado Pago/i),
    ).toBeInTheDocument();
  });

  it("3. PixKeyQuickModal chama save_my_pix_key e informa envio do saldo contingenciado para auditoria financeira", async () => {
    mockRpc.mockResolvedValueOnce({
      data: {
        ok: true,
        chave_pix: "joao@ubt.app",
        tipo_chave_pix: "email",
        released_count: 2,
        released_amount: 18.5,
      },
      error: null,
    });

    const onSaved = vi.fn();
    render(
      <PixKeyQuickModal
        isOpen={true}
        onClose={vi.fn()}
        initialPixKeyType="email"
        onSaved={onSaved}
      />,
    );

    expect(
      screen.getByText(/Informe uma Chave Pix vinculada ao seu próprio CPF\/CNPJ/i),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/^Chave Pix$/i), {
      target: { value: "joao@ubt.app" },
    });
    fireEvent.click(screen.getByTestId("pix-key-quick-submit"));

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("save_my_pix_key", {
        p_chave_pix: "joao@ubt.app",
        p_tipo_chave_pix: "email",
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId("pix-key-quick-modal-success")).toHaveTextContent(
        /Chave Pix salva! R\$ 18,50 enviados para auditoria financeira para repasse no dia 15\./i,
      );
    });

    expect(onSaved).toHaveBeenCalledWith({
      ok: true,
      chave_pix: "joao@ubt.app",
      tipo_chave_pix: "email",
      released_count: 2,
      released_amount: 18.5,
    });
  });

  it("4. SouFundadorPage e GerenciarPage exibem aviso de Chave Pix e estado 'Em Auditoria Financeira'", async () => {
    // 4a) SouFundadorPage autenticado sem Chave Pix
    mockAuth.getSession.mockResolvedValue({
      data: { session: { access_token: "tok", user: { id: "user-f2-1", email: "joao@ubt.app" } } },
    });
    mockAuth.getUser.mockResolvedValue({
      data: { user: { id: "user-f2-1", email: "joao@ubt.app" } },
      error: null,
    });

    mockRpc.mockImplementation((fn: string) => {
      if (fn === "get_my_cadastral_profile") {
        return Promise.resolve({
          data: {
            id: "user-f2-1",
            nome: "João Caiçara",
            tipo_pessoa: "PF",
            role: "tomador",
            email: "joao@ubt.app",
            referral_code: "joao-caicara",
            referral_link_enabled: true,
            cadastro_completo: true,
            chave_pix: null,
            tipo_chave_pix: null,
            possui_chave_pix: false,
          },
          error: null,
        });
      }
      if (fn === "get_my_activation_status") {
        return Promise.resolve({
          data: {
            user_id: "user-f2-1",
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
            has_pix_key: true,
            possui_chave_pix: true,
            chave_pix: "joao@ubt.app",
            chave_pix_atual: "joa***app",
            tipo_chave_pix: "email",
            total_contingenciado: 0,
            total_aguardando_auditoria: 25.75,
            total_pendente_repasse: 14.0,
            total_pago: 50.0,
            proxima_data_repasse: "2027-01-15",
          },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={["/sou-fundador"]}>
        <SouFundadorPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("referral-option-a-notice")).toBeInTheDocument();
    });
    expect(screen.getByText(/Copiar Link/i)).toBeInTheDocument();
    expect(screen.getByText(/Cadastre sua Chave Pix para receber suas comissões todo dia 15/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Cadastrar Chave Pix agora/i })).toBeInTheDocument();
    unmount();

    // 4b) GerenciarPage com saldo Em Auditoria Financeira + Previsto Dia 15 + Já Recebido
    render(
      <MemoryRouter initialEntries={["/app/gerenciar"]}>
        <GerenciarPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("gerenciar-pix-referral-summary")).toBeInTheDocument();
    });
    expect(screen.getByText(/Em Auditoria Financeira \(dia 15\)/i)).toBeInTheDocument();
    expect(screen.getByTestId("gerenciar-audit-explanation")).toHaveTextContent(
      /Sua Chave Pix foi cadastrada e R\$ 25,75 está em conferência pelo time financeiro/i,
    );
    expect(screen.getByText(/Previsto para o Dia 15/i)).toBeInTheDocument();
    expect(screen.getByText(/Previsto: 15\/01\/2027/i)).toBeInTheDocument();
    expect(screen.getByText(/Já Recebido/i)).toBeInTheDocument();
  });

  it("5. AssociationPixStatusBanner exibe alerta sem Chave Pix, permite salvar via admin_update_association_pix_key e exibe badge verde quando preenchida", async () => {
    mockRpc
      .mockResolvedValueOnce({
        data: {
          association_id: "assoc-moto-1",
          has_pix_key: false,
          chave_pix: null,
          tipo_chave_pix: null,
          contingent_amount: 32.0,
          audit_pending_amount: 0,
          pending_amount: 0,
          paid_amount: 0,
          next_payout_date: "2027-01-15",
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          ok: true,
          association_id: "assoc-moto-1",
          chave_pix: "financeiro@assoc.org.br",
          tipo_chave_pix: "email",
          released_count: 1,
          released_amount: 32.0,
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          association_id: "assoc-moto-1",
          has_pix_key: true,
          chave_pix: "financeiro@assoc.org.br",
          tipo_chave_pix: "email",
          contingent_amount: 0,
          audit_pending_amount: 32.0,
          pending_amount: 10.0,
          paid_amount: 0,
          next_payout_date: "2027-01-15",
        },
        error: null,
      });

    render(
      <MemoryRouter>
        <AssociationPixStatusBanner
          associationId="assoc-moto-1"
          associationName="Associação Mototáxi Ubatuba"
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("association-pix-missing-alert")).toBeInTheDocument();
    });
    expect(
      screen.getByText(/Chave Pix da Associação não cadastrada — os repasses de 0,5% ficarão contingenciados/i),
    ).toBeInTheDocument();

    // Abre formulário inline, seleciona E-mail e salva
    fireEvent.click(screen.getByRole("button", { name: /Cadastrar Chave Pix/i }));
    await waitFor(() => {
      expect(screen.getByTestId("association-pix-inline-form")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "E-mail" }));
    fireEvent.change(screen.getByPlaceholderText(/email|@/i), {
      target: { value: "financeiro@assoc.org.br" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Salvar Chave Pix/i }));

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("admin_update_association_pix_key", {
        p_associacao_id: "assoc-moto-1",
        p_chave_pix: "financeiro@assoc.org.br",
        p_tipo_chave_pix: "email",
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId("association-pix-configured-badge")).toBeInTheDocument();
    });
    expect(screen.getByText(/Chave Pix Configurada · Repasse Dia 15/i)).toBeInTheDocument();
    expect(screen.getByText(/financeiro@assoc\.org\.br/i)).toBeInTheDocument();
    expect(screen.getByText(/32,00/)).toBeInTheDocument();
  });

  it("6. Contrato SQL (20261129170000) e Edge Function payment-gateway: save_my_pix_key, transição contingenciado -> aguardando_auditoria, compliance log e Chave Pix", () => {
    const sqlPath = path.resolve(
      process.cwd(),
      "supabase/migrations/20261129170000_pix_zero_friction_and_audit_contingency.sql",
    );
    const sql = fs.readFileSync(sqlPath, "utf8");

    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.usuario_possui_chave_pix(");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.release_user_pix_contingency_to_audit(");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.save_my_pix_key(");
    expect(sql).toContain("SET status = 'aguardando_auditoria'");
    expect(sql).toContain("WHERE beneficiary_user_id = p_user_id");
    expect(sql).toContain("AND status = 'contingenciado'");
    expect(sql).toContain("INSERT INTO public.financial_compliance_logs");
    expect(sql).toContain("'contingency_released'");
    expect(sql).toContain("CREATE TRIGGER trg_usuarios_pix_release_contingency");
    expect(sql).toContain("CREATE TRIGGER trg_associations_pix_release_contingency");
    expect(sql).toContain("public.usuario_possui_chave_pix(NEW.godparent_tomador_id)");
    expect(sql).toContain("public.usuario_possui_chave_pix(NEW.godparent_prestador_id)");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.get_my_activation_status()");
    expect(sql).toContain("'provider_next_step', v_provider_next_step");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.obter_resumo_financeiro_apadrinhamento(");
    expect(sql).toContain("'total_aguardando_auditoria', v_total_aguardando_auditoria");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.get_association_pix_status(");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.admin_update_association_pix_key(");
    expect(sql).toContain("NOTIFY pgrst, 'reload schema';");

    const gatewayPath = path.resolve(
      process.cwd(),
      "supabase/functions/payment-gateway/index.ts",
    );
    const gatewayCode = fs.readFileSync(gatewayPath, "utf8");
    expect(gatewayCode).toContain('.select("id, chave_pix")');
    expect(gatewayCode).toContain("hasPixKeyByUser");
  });
});
