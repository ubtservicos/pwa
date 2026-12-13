import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const {
  mockRpc,
  mockGetSession,
  mockActivationDataRef,
  mockUsuariosRef,
  mockEstabelecimentosRef,
  mockMarketplaceAccountsRef,
} = vi.hoisted(() => ({
  mockRpc: vi.fn(),
  mockGetSession: vi.fn(),
  mockActivationDataRef: { current: null as any },
  mockUsuariosRef: { current: [] as any[] },
  mockEstabelecimentosRef: { current: [] as any[] },
  mockMarketplaceAccountsRef: { current: [] as any[] },
}));

function makeChain(rows: any[]) {
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    or: () => chain,
    order: () => chain,
    limit: () => chain,
    maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
    single: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
    upsert: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
    update: () => chain,
    then: (resolve: any, reject?: any) =>
      Promise.resolve({ data: rows, error: null }).then(resolve, reject),
  };
  return chain;
}

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: (...args: any[]) => mockRpc(...args),
    from: (table: string) => {
      if (table === "usuarios") return makeChain(mockUsuariosRef.current);
      if (table === "estabelecimentos") return makeChain(mockEstabelecimentosRef.current);
      if (table === "marketplace_accounts") return makeChain(mockMarketplaceAccountsRef.current);
      return makeChain([]);
    },
    functions: {
      invoke: vi.fn().mockResolvedValue({ data: { auth_url: "https://auth.mercadopago.com/mock" }, error: null }),
    },
    auth: {
      getSession: () => mockGetSession(),
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "pf-user-1", email: "morador@ubatuba.com" } }, error: null }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
    channel: vi.fn(() => ({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn().mockReturnThis(),
    })),
    removeChannel: vi.fn(),
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  setCurrentUid: vi.fn(),
  useCurrentUser: () => ({
    uid: "pf-user-1",
    email: "morador@ubatuba.com",
    name: "Maria Silva",
    role: "tomador",
    status: "active",
    isLoading: false,
    kycStatus: null,
    carroKycStatus: null,
    ambulanteKycStatus: null,
    diaristaKycStatus: null,
  }),
}));

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({
    context: {
      user_id: "pf-user-1",
      email: "morador@ubatuba.com",
      nome: "Maria Silva",
      tipo_pessoa: "PF",
      is_cnpj: false,
      global_role: "super_admin",
      has_admin_access: true,
      has_app_access: true,
      memberships: [],
      establishment_memberships: [],
      pending_unlink_requests: [],
    },
    loading: false,
    refresh: vi.fn(),
  }),
  clearAccessContextCache: vi.fn(),
  fetchAccessContext: vi.fn(),
}));

vi.mock("@/hooks/useVerticalFlags", () => ({
  useVerticalFlags: () => ({
    isVerticalActive: () => true,
    hasFlagOverride: () => false,
  }),
}));

vi.mock("@/components/admin/AdminToast", () => ({
  useAdminToast: () => ({ show: vi.fn() }),
}));

vi.mock("@/components/notifications/InAppNotificationBell", () => ({
  default: () => null,
}));

vi.mock("@/components/prestador/MototaxiIncomingRideListener", () => ({
  default: () => null,
}));

vi.mock("@/components/prestador/CarroIncomingRideListener", () => ({
  default: () => null,
}));

import { PRE_LAUNCH_MODE } from "@/config/verticalFlags";
import { resolvePostLoginDestination } from "@/lib/accessControl";
import { canBypassPreLaunchAppLock } from "@/lib/preLaunchAccess";
import { clearActivationStatusCache } from "@/hooks/useActivationStatus";
import { NAV_ITEMS } from "@/layouts/AdminLayout";
import AppHome from "@/pages/AppHome";
import PrestadorHome from "@/pages/PrestadorHome";
import AdminClientesPage from "@/pages/admin/AdminClientesPage";
import AdminEstabelecimentosPage from "@/pages/admin/AdminEstabelecimentosPage";
import AdminEntidadesPage from "@/pages/admin/AdminEntidadesPage";
import { AdminRefundConfirmModal } from "@/components/admin/AdminRefundConfirmModal";

describe("v1.40.0 — Abertura Geral Ubatuba (Comprar/Vender, Zero Wishlist, Funil 3 Steps, Admin OrderBy & Auto-Scroll)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearActivationStatusCache();
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem("tour_completed", "true");
    localStorage.setItem("ubt_onboarded_cliente", "true");
    localStorage.setItem("ubt_onboarded_prestador", "true");

    mockActivationDataRef.current = {
      user_id: "pf-user-1",
      step1_initial_done: true,
      step2_complementary_done: true,
      step3_mp_connected: false,
      step3_pix_done: false,
      has_pix_key: false,
      chave_pix: null,
      tipo_chave_pix: null,
      onboard_completed_at: "2026-12-13T10:00:00Z",
      welcome_modal_seen_at: "2026-12-13T10:05:00Z",
      pix_key_completed_at: null,
      mp_linked_at: null,
      has_godparent_commission: false,
      godparent_commission_total: 0,
      next_step: "pix",
      completed_steps: 1,
      provider_next_step: "pix",
      provider_completed_steps: 1,
      total_steps: 3,
      mp_connected_at: null,
      has_any_provider_profile: false,
    };

    mockRpc.mockImplementation(async (fnName: string) => {
      if (fnName === "get_my_activation_status") {
        return { data: mockActivationDataRef.current, error: null };
      }
      if (fnName === "mark_my_welcome_modal_seen") {
        return { data: { ok: true }, error: null };
      }
      if (fnName === "save_my_pix_key") {
        mockActivationDataRef.current = {
          ...mockActivationDataRef.current,
          has_pix_key: true,
          step3_pix_done: true,
          chave_pix: "11999998888",
          tipo_chave_pix: "telefone",
          pix_key_completed_at: "2026-12-13T10:10:00Z",
          completed_steps: 2,
          next_step: "mercadopago",
        };
        return { data: { ok: true, chave_pix: "11999998888", tipo_chave_pix: "telefone" }, error: null };
      }
      return { data: null, error: null };
    });

    mockGetSession.mockResolvedValue({
      data: { session: { access_token: "jwt-token-test" } },
      error: null,
    });
  });

  it("1. PRE_LAUNCH_MODE = false libera PF imediatamente em /app/home, sidebar sem Wishlist e abas principais Comprar / Vender", async () => {
    expect(PRE_LAUNCH_MODE).toBe(false);
    expect(canBypassPreLaunchAppLock({ email: "cidadao@ubatuba.com", isSuperAdmin: false })).toBe(true);
    expect(
      resolvePostLoginDestination({
        user_id: "pf-1",
        email: "cidadao@ubatuba.com",
        nome: "Cidadão Ubatuba",
        tipo_pessoa: "PF",
        is_cnpj: false,
        global_role: "usuario",
        has_admin_access: false,
        has_app_access: true,
        memberships: [],
        establishment_memberships: [],
        pending_unlink_requests: [],
      }),
    ).toBe("/app/home");

    // Sidebar do Admin não contém Wishlist / Fila de Espera
    expect(NAV_ITEMS.some((i) => i.path === "/admin/waitlist" || i.path === "/admin/wishlist")).toBe(false);

    // AppHome renderiza abas "Comprar" e "Vender" (e NÃO renderiza "Localização — Bairros e Praias")
    const { container } = render(
      <MemoryRouter initialEntries={["/app/home"]}>
        <AppHome />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("mode-tab-comprar")).toHaveTextContent("Comprar");
      expect(screen.getByTestId("mode-tab-vender")).toHaveTextContent("Vender");
    });
    expect(container.textContent).not.toContain("bairros e praias");
  });

  it("2. Step 1 (Onboard): PF recém-cadastrado recebe Modal de Boas-Vindas e clica 'Começar a Comprar'", async () => {
    mockActivationDataRef.current = {
      ...mockActivationDataRef.current,
      welcome_modal_seen_at: null,
    };

    render(
      <MemoryRouter initialEntries={["/app/home?boas-vindas=1"]}>
        <AppHome />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("user-welcome-onboard-modal")).toBeInTheDocument();
    });
    expect(screen.getByTestId("user-welcome-onboard-modal")).toHaveTextContent(
      "Bem-vindo à UBT! Você já pode contratar serviços e comprar produtos em toda Ubatuba.",
    );

    fireEvent.click(screen.getByTestId("welcome-onboard-cta"));
    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("mark_my_welcome_modal_seen");
      expect(screen.queryByTestId("user-welcome-onboard-modal")).not.toBeInTheDocument();
    });
  });

  it("3. Step 2 (Chave-Pix) dispara por 1ª comissão de apadrinhamento em AppHome (Comprar)", async () => {
    mockActivationDataRef.current = {
      ...mockActivationDataRef.current,
      welcome_modal_seen_at: "2026-12-13T10:05:00Z",
      has_pix_key: false,
      has_godparent_commission: true,
      godparent_commission_total: 12.5,
    };

    render(
      <MemoryRouter initialEntries={["/app/home"]}>
        <AppHome />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("user-pix-key-step-modal")).toBeInTheDocument();
    });
    expect(screen.getByTestId("user-pix-key-step-modal")).toHaveAttribute(
      "data-trigger",
      "godparent_commission",
    );
  });

  it("4. Na aba Vender (PrestadorHome), clicar em categoria sem Chave-Pix abre Step 2 e, após salvar, avança para Step 3 (Vínculo MP)", async () => {
    render(
      <MemoryRouter initialEntries={["/app/prestador/home"]}>
        <PrestadorHome />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("mode-tab-comprar")).toHaveTextContent("Comprar");
      expect(screen.getByTestId("mode-tab-vender")).toHaveTextContent("Vender");
      expect(screen.getByTestId("prestador-opportunity-mototaxi")).toBeInTheDocument();
    });

    // Clica para se cadastrar em Mototaxi sem Chave-Pix -> abre Step 2 (Chave-Pix)
    fireEvent.click(screen.getByTestId("prestador-opportunity-mototaxi"));
    await waitFor(() => {
      expect(screen.getByTestId("user-pix-key-step-modal")).toBeInTheDocument();
    });

    // Seleciona Telefone, preenche e salva -> avança automaticamente para Step 3 (Vínculo MP)
    fireEvent.click(screen.getByRole("button", { name: "Telefone" }));
    fireEvent.change(screen.getByTestId("user-pix-step-input"), {
      target: { value: "11999998888" },
    });
    fireEvent.click(screen.getByTestId("user-pix-step-submit"));

    await waitFor(() => {
      expect(screen.getByTestId("user-mp-link-step-modal")).toBeInTheDocument();
    });
  });

  it("5. Na aba Vender (PrestadorHome), usuário que já concluiu Step 2 (Chave-Pix) vai direto ao Step 3 (Vínculo MP)", async () => {
    mockActivationDataRef.current = {
      ...mockActivationDataRef.current,
      has_pix_key: true,
      step3_pix_done: true,
      chave_pix: "11999998888",
      step3_mp_connected: false,
      completed_steps: 2,
      next_step: "mercadopago",
    };

    render(
      <MemoryRouter initialEntries={["/app/prestador/home"]}>
        <PrestadorHome />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("prestador-opportunity-carros")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("prestador-opportunity-carros"));
    await waitFor(() => {
      expect(screen.getByTestId("user-mp-link-step-modal")).toBeInTheDocument();
    });
  });

  it("6. Admin Clientes exibe 3 badges de funil (Onboard / Chave-Pix / Vínculo MP) e OrderBy clicável inverte ASC/DESC em Clientes, Estabelecimentos e Associações", async () => {
    mockUsuariosRef.current = [
      {
        id: "cli-z",
        nome: "Zélia Costa",
        email: "zelia@ubatuba.com",
        tipo_pessoa: "PF",
        role: "tomador",
        status: "active",
        onboard_completed_at: "2026-12-10T10:00:00Z",
        chave_pix: "11988887777",
        pix_key_completed_at: "2026-12-11T10:00:00Z",
        mp_linked_at: "2026-12-12T10:00:00Z",
        created_at: "2026-12-10T10:00:00Z",
      },
      {
        id: "cli-a",
        nome: "Ana Beatriz",
        email: "ana@ubatuba.com",
        tipo_pessoa: "PF",
        role: "tomador",
        status: "active",
        onboard_completed_at: "2026-12-12T10:00:00Z",
        created_at: "2026-12-12T10:00:00Z",
      },
      {
        id: "assoc-z",
        nome: "Zeta Associação",
        razao_social: "Zeta Associação Ubatuba",
        email: "zeta@ong.org",
        tipo_pessoa: "PJ",
        role: "associacao",
        cnpj: "11222333000181",
        status: "active",
        created_at: "2026-12-10T10:00:00Z",
      },
      {
        id: "assoc-a",
        nome: "Alfa ONG",
        razao_social: "Alfa ONG Ubatuba",
        email: "alfa@ong.org",
        tipo_pessoa: "PJ",
        role: "associacao",
        cnpj: "22333444000172",
        status: "active",
        created_at: "2026-12-12T10:00:00Z",
      },
    ];
    mockEstabelecimentosRef.current = [
      {
        id: "est-z",
        nome_fantasia: "Zumbi Pizzaria",
        razao_social: "Zumbi Pizzaria LTDA",
        cnpj: "32923555000100",
        categoria_principal: "pizzas",
        status: "active",
        codigo_apadrinhamento: "ZUMBI1",
        cidade: "Ubatuba",
        estado: "SP",
        bairros_atendidos: [],
        created_at: "2026-12-10T10:00:00Z",
        updated_at: "2026-12-10T10:00:00Z",
      },
      {
        id: "est-a",
        nome_fantasia: "Adega Atlântico",
        razao_social: "Adega Atlântico LTDA",
        cnpj: "44555666000199",
        categoria_principal: "adegas",
        status: "active",
        codigo_apadrinhamento: "ATLANT1",
        cidade: "Ubatuba",
        estado: "SP",
        bairros_atendidos: [],
        created_at: "2026-12-12T10:00:00Z",
        updated_at: "2026-12-12T10:00:00Z",
      },
    ];

    // 6A. Admin Clientes: 3 badges + OrderBy Nome ASC/DESC
    const clientesView = render(
      <MemoryRouter>
        <AdminClientesPage />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByTestId("cliente-funnel-badges-cli-z")).toBeInTheDocument();
    });
    expect(screen.getByTestId("cliente-funnel-badges-cli-z")).toHaveTextContent("Onboard");
    expect(screen.getByTestId("cliente-funnel-badges-cli-z")).toHaveTextContent("Chave-Pix");
    expect(screen.getByTestId("cliente-funnel-badges-cli-z")).toHaveTextContent("Vínculo MP");

    fireEvent.click(screen.getByTestId("clientes-sort-name"));
    let bodyRows = clientesView.container.querySelectorAll("tbody tr");
    expect(bodyRows[0].textContent).toContain("Ana Beatriz");
    fireEvent.click(screen.getByTestId("clientes-sort-name"));
    bodyRows = clientesView.container.querySelectorAll("tbody tr");
    expect(bodyRows[0].textContent).toContain("Zélia Costa");
    clientesView.unmount();

    // 6B. Admin Estabelecimentos: OrderBy Nome ASC/DESC
    const estabView = render(
      <MemoryRouter>
        <AdminEstabelecimentosPage />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByTestId("estab-sort-nome")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("estab-sort-nome"));
    let estabRows = estabView.container.querySelectorAll("tbody tr");
    expect(estabRows[0].textContent).toContain("Adega Atlântico");
    fireEvent.click(screen.getByTestId("estab-sort-nome"));
    estabRows = estabView.container.querySelectorAll("tbody tr");
    expect(estabRows[0].textContent).toContain("Zumbi Pizzaria");
    estabView.unmount();

    // 6C. Admin Associações (Entidades): OrderBy Razão Social ASC/DESC
    const assocView = render(
      <MemoryRouter>
        <AdminEntidadesPage />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByTestId("entidades-sort-razaoSocial")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("entidades-sort-razaoSocial"));
    let assocRows = assocView.container.querySelectorAll("tbody tr");
    expect(assocRows[0].textContent).toContain("Alfa ONG");
    fireEvent.click(screen.getByTestId("entidades-sort-razaoSocial"));
    assocRows = assocView.container.querySelectorAll("tbody tr");
    expect(assocRows[0].textContent).toContain("Zeta Associação");
    assocView.unmount();
  });

  it("7. Auto-scroll de erro em AdminRefundConfirmModal chama scrollIntoView quando estorno falha", async () => {
    const scrollIntoViewMock = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock;

    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          error: "mp_refund_rejected",
          message: "Erro interno 500 do Mercado Pago Sandbox.",
          mp_http_status: 500,
          retryable: true,
          can_hml_sandbox_bypass: true,
        }),
        { status: 502, headers: { "Content-Type": "application/json" } },
      ),
    ) as any;

    try {
      render(
        <AdminRefundConfirmModal
          open
          target={{
            paymentId: "pay-1",
            serviceId: "ped-1",
            serviceType: "pizza",
            categoryLabel: "Pizzas",
            paymentMethodLabel: "Cartão",
            amount: 100,
            createdAt: "2026-12-13T10:00:00Z",
            gatewayPaymentId: "1356955903",
            linkedNfse: null,
          }}
          onClose={vi.fn()}
        />,
      );

      fireEvent.click(screen.getByRole("button", { name: "Erro operacional / teste em homologação" }));
      fireEvent.click(screen.getByTestId("confirm-refund-submit-btn"));

      await waitFor(() => {
        expect(screen.getByTestId("refund-error-banner")).toBeInTheDocument();
      });
      expect(scrollIntoViewMock).toHaveBeenCalledWith({
        behavior: "smooth",
        block: "nearest",
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("8. AtualizacaoCadastral não possui mais os steps Bairros / Praias na barra STEPS", () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/AtualizacaoCadastral.tsx"),
      "utf8",
    );
    expect(src).not.toContain('{ id: 2, title: "Bairros"');
    expect(src).not.toContain('{ id: 3, title: "Praias"');
  });
});
