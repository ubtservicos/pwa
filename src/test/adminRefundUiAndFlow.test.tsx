import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const {
  mockToastShow,
  mockRpc,
  mockSplitsRef,
  mockRefundsRef,
  mockNfseRef,
  mockAuditLogsRef,
  mockGetSession,
} = vi.hoisted(() => ({
  mockToastShow: vi.fn(),
  mockRpc: vi.fn(),
  mockSplitsRef: { current: [] as any[] },
  mockRefundsRef: { current: [] as any[] },
  mockNfseRef: { current: [] as any[] },
  mockAuditLogsRef: { current: [] as any[] },
  mockGetSession: vi.fn(),
}));

function makeQueryChain(rows: any[]) {
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    or: () => chain,
    order: () => chain,
    limit: () => chain,
    maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
    single: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
    then: (resolve: any, reject?: any) =>
      Promise.resolve({ data: rows, error: null }).then(resolve, reject),
  };
  return chain;
}

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: (...args: any[]) => mockRpc(...args),
    from: (table: string) => ({
      select: () => {
        if (table === "pagamentos_split") return makeQueryChain(mockSplitsRef.current);
        if (table === "refunds") return makeQueryChain(mockRefundsRef.current);
        if (table === "nfse_emissoes") return makeQueryChain(mockNfseRef.current);
        if (table === "financial_audit_logs") return makeQueryChain(mockAuditLogsRef.current);
        return makeQueryChain([]);
      },
    }),
    auth: {
      getSession: () => mockGetSession(),
    },
  },
}));

vi.mock("@/components/admin/AdminToast", () => ({
  useAdminToast: () => ({ show: mockToastShow }),
}));

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({
    context: {
      user_id: "super-admin-1",
      email: "fepasantander@gmail.com",
      nome: "Super Admin",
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
}));

vi.mock("@/services/AnalyticsService", () => ({
  trackEvent: vi.fn(),
}));

vi.mock("@/services/LoggingService", () => ({
  logSystem: vi.fn(),
}));

import AdminRefundsPage from "@/pages/admin/AdminRefundsPage";
import AdminFinanceiroPage from "@/pages/admin/AdminFinanceiroPage";
import { isStrictHmlRefundRuntime } from "@/components/admin/AdminRefundConfirmModal";
import {
  evaluateHmlSandboxBypassGuard,
  executeMpRefundWithRetry,
  selectRefundCredentialPlan,
  translateMpRefundErrorMessage,
} from "../../supabase/functions/_shared/refundPolicy";

const NOW_ISO = new Date().toISOString();

const SAMPLE_PIZZA_APPROVED = {
  id: "bc518cd6-2148-4f73-bcaf-9dd408aaf377",
  service_type: "pizza",
  service_id: "5d608cfa-e9d4-4c95-94b7-2d84ce525055",
  status: "approved",
  payment_method: "card",
  charged_amount: 267.13,
  total_amount: 267.13,
  provider_amount: 229.62,
  ubt_amount: 18.13,
  application_fee: 24.18,
  gateway_payment_id: "1356955903",
  created_at: NOW_ISO,
};

const SAMPLE_ADEGA_APPROVED = {
  id: "aa112233-2148-4f73-bcaf-9dd408aaf999",
  service_type: "adega",
  service_id: "a1b2c3d4-0000-4000-8000-111122223333",
  status: "approved",
  payment_method: "pix",
  charged_amount: 89.5,
  total_amount: 89.5,
  provider_amount: 80.55,
  ubt_amount: 6.71,
  application_fee: 8.95,
  gateway_payment_id: "1356999001",
  created_at: new Date(Date.now() - 3600_000).toISOString(),
};

const SAMPLE_ALREADY_REFUNDED = {
  id: "dd445566-2148-4f73-bcaf-9dd408aaf444",
  service_type: "mototaxi",
  service_id: "99887766-1111-4000-8000-444455556666",
  status: "refunded",
  payment_method: "pix",
  charged_amount: 25.0,
  total_amount: 25.0,
  refunded_amount: 25.0,
  gateway_payment_id: "1356900000",
  created_at: new Date(Date.now() - 7200_000).toISOString(),
};

const SAMPLE_PENDING_ATTEMPT = {
  id: "ee778899-2148-4f73-bcaf-9dd408aaf555",
  service_type: "pizza",
  service_id: "58ff7e20-a7ca-4534-8e4b-0f394e22c6ed",
  status: "pending",
  payment_method: "pix",
  charged_amount: 160.9,
  total_amount: 160.9,
  gateway_payment_id: "1356955243",
  created_at: NOW_ISO,
};

const SAMPLE_REJECTED_ATTEMPT = {
  id: "ff001122-2148-4f73-bcaf-9dd408aaf666",
  service_type: "pizza",
  service_id: "5d608cfa-e9d4-4c95-94b7-2d84ce525055",
  status: "rejected",
  payment_method: "card",
  charged_amount: 267.13,
  total_amount: 267.13,
  gateway_payment_id: "1356962947",
  created_at: NOW_ISO,
};

describe("v1.39.9 — Fluxo Completo de Estorno no Admin (/admin/refunds + /admin/financeiro + Edge Function refund)", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    mockSplitsRef.current = [
      { ...SAMPLE_PIZZA_APPROVED },
      { ...SAMPLE_ADEGA_APPROVED },
      { ...SAMPLE_ALREADY_REFUNDED },
      { ...SAMPLE_PENDING_ATTEMPT },
      { ...SAMPLE_REJECTED_ATTEMPT },
    ];
    mockRefundsRef.current = [];
    mockNfseRef.current = [
      {
        id: "4ab10df0-57ad-4819-90d6-8f7a771c8015",
        origem_id: SAMPLE_PIZZA_APPROVED.service_id,
        numero_dps: 6,
        status: "authorized",
        chave_acesso: "355540622683945580001320000000000002261200900ECCH1",
      },
    ];
    mockAuditLogsRef.current = [
      {
        id: "audit-hist-1",
        created_at: new Date(Date.now() - 7000_000).toISOString(),
        payload: {
          split_id: SAMPLE_ALREADY_REFUNDED.id,
          reason: "Corrida cancelada por acordo",
          mp_refund_id: "MP-REF-001",
          refunded_amount: 25.0,
          nfse_cancel: null,
        },
      },
    ];
    mockRpc.mockImplementation(async (fnName: string) => {
      if (fnName === "admin_list_financial_transactions") {
        return { data: mockSplitsRef.current, error: null };
      }
      return { data: null, error: null };
    });
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: "jwt-super-admin-token-123" } },
      error: null,
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("1. /admin/refunds renderiza 2 abas (Elegíveis e Histórico), filtra por categoria/busca, ordena e abre AdminRefundConfirmModal com DPS vinculada", async () => {
    render(<AdminRefundsPage />);

    await waitFor(() => {
      expect(screen.getByTestId("refunds-eligible-table")).toBeInTheDocument();
    });

    // Aba 1: Elegíveis (apenas os 2 aprovados — nunca pending/rejected/refunded)
    expect(screen.getByTestId("refunds-tab-eligible")).toHaveTextContent("Elegíveis para Estorno (2)");
    expect(screen.getByTestId("refunds-tab-history")).toHaveTextContent("Histórico de Estornos (1)");
    expect(screen.getByTestId(`refund-row-btn-${SAMPLE_PIZZA_APPROVED.id}`)).toBeInTheDocument();
    expect(screen.getByTestId(`refund-row-btn-${SAMPLE_ADEGA_APPROVED.id}`)).toBeInTheDocument();
    expect(screen.queryByTestId(`refund-row-btn-${SAMPLE_ALREADY_REFUNDED.id}`)).not.toBeInTheDocument();

    // Filtro por categoria (Pizzas)
    fireEvent.change(screen.getByTestId("refunds-category-filter"), { target: { value: "Pizzas" } });
    expect(screen.getByTestId(`refund-row-btn-${SAMPLE_PIZZA_APPROVED.id}`)).toBeInTheDocument();
    expect(screen.queryByTestId(`refund-row-btn-${SAMPLE_ADEGA_APPROVED.id}`)).not.toBeInTheDocument();

    // Limpa filtro e testa OrderBy por valor
    fireEvent.change(screen.getByTestId("refunds-category-filter"), { target: { value: "all" } });
    fireEvent.click(screen.getByTestId("eligible-sort-amount"));
    expect(screen.getByTestId(`refund-row-btn-${SAMPLE_PIZZA_APPROVED.id}`)).toBeInTheDocument();

    // Abre modal de confirmação no pedido de Pizza que tem DPS #6 vinculada
    fireEvent.click(screen.getByTestId(`refund-row-btn-${SAMPLE_PIZZA_APPROVED.id}`));
    expect(screen.getByTestId("admin-refund-confirm-modal")).toBeInTheDocument();
    expect(screen.getByTestId("refund-modal-order-id")).toHaveTextContent("#5D608CFA");
    expect(screen.getByTestId("refund-modal-linked-nfse")).toHaveTextContent("DPS #6");
  });

  it("2. Valida motivo obrigatório, envia POST /functions/v1/refund com Bearer token + payload canônico, exibe cancelamento NFS-e e101101 e migra item para Histórico", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => {
      // Simula mutação real no banco após estorno bem-sucedido
      mockSplitsRef.current = mockSplitsRef.current.map((row) =>
        row.id === SAMPLE_PIZZA_APPROVED.id
          ? { ...row, status: "refunded", refunded_amount: 267.13 }
          : row,
      );
      mockNfseRef.current = [
        {
          id: "4ab10df0-57ad-4819-90d6-8f7a771c8015",
          origem_id: SAMPLE_PIZZA_APPROVED.service_id,
          numero_dps: 6,
          status: "cancelled",
          chave_acesso: "355540622683945580001320000000000002261200900ECCH1",
        },
      ];
      mockAuditLogsRef.current = [
        {
          id: "audit-hist-new",
          created_at: new Date().toISOString(),
          payload: {
            split_id: SAMPLE_PIZZA_APPROVED.id,
            reason: "Erro operacional / teste em homologação",
            mp_refund_id: "MP-REF-999888",
            refunded_amount: 267.13,
            nfse_cancel: {
              attempted: true,
              emissao_id: "4ab10df0-57ad-4819-90d6-8f7a771c8015",
              ok: true,
              status: 200,
              error: null,
            },
          },
        },
        ...mockAuditLogsRef.current,
      ];

      return new Response(
        JSON.stringify({
          success: true,
          split_id: SAMPLE_PIZZA_APPROVED.id,
          gateway_payment_id: SAMPLE_PIZZA_APPROVED.gateway_payment_id,
          mp_refund_id: "MP-REF-999888",
          refunded_amount: 267.13,
          route: "seller_oauth_split",
          nfse_cancel: {
            attempted: true,
            emissao_id: "4ab10df0-57ad-4819-90d6-8f7a771c8015",
            ok: true,
            status: 200,
            error: null,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    globalThis.fetch = fetchMock as any;

    render(<AdminRefundsPage />);
    await waitFor(() => {
      expect(screen.getByTestId(`refund-row-btn-${SAMPLE_PIZZA_APPROVED.id}`)).toBeInTheDocument();
    });

    // Abre modal
    fireEvent.click(screen.getByTestId(`refund-row-btn-${SAMPLE_PIZZA_APPROVED.id}`));

    // Tenta enviar sem motivo -> bloqueia e não chama fetch
    fireEvent.click(screen.getByTestId("confirm-refund-submit-btn"));
    expect(screen.getByTestId("refund-validation-error")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    // Clica sugestão rápida e confirma
    fireEvent.click(screen.getByRole("button", { name: "Erro operacional / teste em homologação" }));
    fireEvent.click(screen.getByTestId("confirm-refund-submit-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("refund-success-feedback")).toBeInTheDocument();
    });

    // Verifica contrato HTTP exato
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/functions\/v1\/refund$/);
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer jwt-super-admin-token-123");
    const sentBody = JSON.parse(init.body);
    expect(sentBody).toMatchObject({
      payment_id: SAMPLE_PIZZA_APPROVED.id,
      split_id: SAMPLE_PIZZA_APPROVED.id,
      gateway_payment_id: "1356955903",
      service_type: "pizza",
      service_id: SAMPLE_PIZZA_APPROVED.service_id,
      reason: "Erro operacional / teste em homologação",
    });

    // Feedback detalhado MP + cancelamento NFS-e e101101
    expect(screen.getByTestId("refund-success-feedback")).toHaveTextContent("MP-REF-999888");
    expect(screen.getByTestId("refund-success-nfse-cancelled")).toHaveTextContent("e101101");

    // Fecha modal e valida migração automática Elegíveis (1) -> Histórico (2)
    fireEvent.click(screen.getByTestId("refund-success-close-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("refunds-tab-eligible")).toHaveTextContent("Elegíveis para Estorno (1)");
      expect(screen.getByTestId("refunds-tab-history")).toHaveTextContent("Histórico de Estornos (2)");
    });

    fireEvent.click(screen.getByTestId("refunds-tab-history"));
    await waitFor(() => {
      expect(screen.getByTestId("refunds-history-table")).toHaveTextContent("Cancelada e101101 · DPS #6");
      expect(screen.getByTestId("refunds-history-table")).toHaveTextContent("Erro operacional / teste em homologação");
    });
  });

  it("3. /admin/financeiro exibe botão Estornar somente em linhas confirmadas e oculta em estornadas/pendentes/recusadas", async () => {
    render(
      <MemoryRouter>
        <AdminFinanceiroPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId(`financeiro-refund-btn-${SAMPLE_PIZZA_APPROVED.id}`)).toBeInTheDocument();
    });

    // Confirmadas têm botão Estornar; já estornada não tem
    expect(screen.getByTestId(`financeiro-refund-btn-${SAMPLE_ADEGA_APPROVED.id}`)).toBeInTheDocument();
    expect(screen.queryByTestId(`financeiro-refund-btn-${SAMPLE_ALREADY_REFUNDED.id}`)).not.toBeInTheDocument();

    // Muda filtro para "Todos os Logs" e confirma ausência em pendentes e recusadas
    fireEvent.change(screen.getByTestId("financeiro-status-filter"), { target: { value: "all" } });
    await waitFor(() => {
      expect(screen.queryByTestId(`financeiro-refund-btn-${SAMPLE_PENDING_ATTEMPT.id}`)).not.toBeInTheDocument();
      expect(screen.queryByTestId(`financeiro-refund-btn-${SAMPLE_REJECTED_ATTEMPT.id}`)).not.toBeInTheDocument();
      expect(screen.queryByTestId(`financeiro-refund-btn-${SAMPLE_ALREADY_REFUNDED.id}`)).not.toBeInTheDocument();
    });

    // Clicar Estornar na linha de Pizza abre o AdminRefundConfirmModal
    fireEvent.click(screen.getByTestId(`financeiro-refund-btn-${SAMPLE_PIZZA_APPROVED.id}`));
    expect(screen.getByTestId("admin-refund-confirm-modal")).toBeInTheDocument();
    expect(screen.getByTestId("refund-modal-linked-nfse")).toHaveTextContent("DPS #6");
  });

  it("4. Auditoria estática: zero window.confirm() e zero window.alert() no fluxo de estorno do Admin", () => {
    const modalSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/admin/AdminRefundConfirmModal.tsx"),
      "utf8",
    );
    const refundsPageSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/admin/AdminRefundsPage.tsx"),
      "utf8",
    );
    expect(modalSrc).not.toMatch(/window\.(confirm|alert)\s*\(/);
    expect(refundsPageSrc).not.toMatch(/window\.(confirm|alert)\s*\(/);
  });

  it("5. Política de credencial OAuth (seller_oauth_split vs platform_fallback), retry idempotente em 5xx (backoff 550ms) e tradução PT-BR", async () => {
    // 5A. Seleção de credencial
    expect(
      selectRefundCredentialPlan({
        id: "sp-1",
        payment_route: "seller_oauth_split",
        marketplace_account_id: "acct-123",
        provider_id: "prov-1",
      }),
    ).toMatchObject({
      route: "seller_oauth_split",
      lookupBy: "marketplace_account_id",
      marketplaceAccountId: "acct-123",
    });

    expect(
      selectRefundCredentialPlan({
        id: "sp-2",
        payment_route: "seller_oauth_split",
        marketplace_account_id: null,
        provider_id: "prov-2",
      }),
    ).toMatchObject({
      route: "seller_oauth_split",
      lookupBy: "provider_id",
      providerId: "prov-2",
    });

    expect(
      selectRefundCredentialPlan({
        id: "sp-3",
        payment_route: "platform_fallback",
        marketplace_account_id: null,
        provider_id: "prov-3",
      }),
    ).toMatchObject({
      route: "platform_fallback",
      lookupBy: "platform",
    });

    // 5B. Retry idempotente em 500/internal_error -> sucesso na 2a tentativa com mesmo X-Idempotency-Key e sleep(550)
    const sleepCalls: number[] = [];
    const mpFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: "internal_error", status: 500 }), {
          status: 500,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "MP-REF-RETRY-OK", status: "approved" }), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        }),
      );

    const retryOk = await executeMpRefundWithRetry(mpFetch as any, {
      gatewayPaymentId: "1356955903",
      accessToken: "TEST-seller-oauth-token",
      idempotencyKey: "ubt-refund-bc518cd6-full",
      body: {},
      maxAttempts: 2,
      backoffMs: 550,
      sleepImpl: async (ms) => {
        sleepCalls.push(ms);
      },
    });

    expect(retryOk.ok).toBe(true);
    expect(retryOk.attempts).toBe(2);
    expect(retryOk.data.id).toBe("MP-REF-RETRY-OK");
    expect(sleepCalls).toEqual([550]);
    expect(mpFetch).toHaveBeenCalledTimes(2);
    expect(mpFetch.mock.calls[0][1].headers["X-Idempotency-Key"]).toBe("ubt-refund-bc518cd6-full");
    expect(mpFetch.mock.calls[1][1].headers["X-Idempotency-Key"]).toBe("ubt-refund-bc518cd6-full");

    // 5C. Tradução PT-BR clara para internal_error
    const msgHml = translateMpRefundErrorMessage(500, { message: "internal_error" }, "sandbox");
    const msgProd = translateMpRefundErrorMessage(500, { message: "internal_error" }, "production");
    expect(msgHml).toContain("Mercado Pago Sandbox");
    expect(msgProd).toContain("Instabilidade temporária");
  });

  it("6. Trava fail-closed tripla: bloqueia allow_hml_sandbox_mp_bypass com forbidden_in_production fora de Homologação/Sandbox/SuperAdmin", () => {
    // Produção -> SEMPRE proibido (403 forbidden_in_production)
    const prodBlocked = evaluateHmlSandboxBypassGuard({
      bypassRequested: true,
      nfseAmbiente: "producao",
      mpEnvironment: "production",
      accessToken: "APP_USR-prod-token",
      callerIsSuperAdminJwt: true,
      mpFailedWith5xxOrInternalError: true,
    });
    expect(prodBlocked.forbidden).toBe(true);
    expect(prodBlocked.allowed).toBe(false);
    expect(prodBlocked.reasonCode).toBe("forbidden_in_production");

    // Token APP_USR em HML -> proibido
    const liveTokenBlocked = evaluateHmlSandboxBypassGuard({
      bypassRequested: true,
      nfseAmbiente: "homologacao",
      mpEnvironment: "sandbox",
      accessToken: "APP_USR-unexpected",
      callerIsSuperAdminJwt: true,
      mpFailedWith5xxOrInternalError: true,
    });
    expect(liveTokenBlocked.forbidden).toBe(true);

    // Sem JWT Super Admin (ex: service_role) -> proibido
    const noJwtBlocked = evaluateHmlSandboxBypassGuard({
      bypassRequested: true,
      nfseAmbiente: "homologacao",
      mpEnvironment: "sandbox",
      accessToken: "TEST-seller-token",
      callerIsSuperAdminJwt: false,
      mpFailedWith5xxOrInternalError: true,
    });
    expect(noJwtBlocked.forbidden).toBe(true);

    // Sem falha 5xx prévia do MP -> não libera
    const no5xxBlocked = evaluateHmlSandboxBypassGuard({
      bypassRequested: true,
      nfseAmbiente: "homologacao",
      mpEnvironment: "sandbox",
      accessToken: "TEST-seller-token",
      callerIsSuperAdminJwt: true,
      mpFailedWith5xxOrInternalError: false,
    });
    expect(no5xxBlocked.allowed).toBe(false);
    expect(no5xxBlocked.reasonCode).toBe("bypass_requires_mp_5xx");

    // Todas as 4 condições atendidas em Homologação -> liberado
    const hmlAllowed = evaluateHmlSandboxBypassGuard({
      bypassRequested: true,
      nfseAmbiente: "homologacao",
      mpEnvironment: "sandbox",
      accessToken: "TEST-seller-token",
      callerIsSuperAdminJwt: true,
      mpFailedWith5xxOrInternalError: true,
    });
    expect(hmlAllowed.allowed).toBe(true);
    expect(hmlAllowed.forbidden).toBe(false);

    // Runtime detector fail-closed no frontend
    expect(
      isStrictHmlRefundRuntime({
        supabaseUrl: "https://bfqidoduceusbqlnrsol.supabase.co",
        hostname: "app.ubtservicos.com.br",
      }),
    ).toBe(false);
    expect(
      isStrictHmlRefundRuntime({
        supabaseUrl: "https://xqujubbqcfqxkfczbidq.supabase.co",
        hostname: "ubt-homologacao.vercel.app",
      }),
    ).toBe(true);
  });

  it("7. Layout mobile do AdminRefundConfirmModal (max-h-[90dvh] flex-col + corpo rolável + rodapé fixo) e contorno HML após 502 do MP Sandbox", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            error: "mp_refund_rejected",
            message:
              "O Mercado Pago Sandbox retornou erro interno (HTTP 500 / internal_error) ao tentar estornar este pagamento de split.",
            mp_http_status: 500,
            retryable: true,
            can_hml_sandbox_bypass: true,
          }),
          { status: 502, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            split_id: SAMPLE_PIZZA_APPROVED.id,
            gateway_payment_id: SAMPLE_PIZZA_APPROVED.gateway_payment_id,
            mp_refund_id: null,
            mp_refund_status: "sandbox_simulated_after_mp_5xx",
            refunded_amount: 267.13,
            route: "seller_oauth_split",
            nfse_cancel: {
              attempted: true,
              emissao_id: "4ab10df0-57ad-4819-90d6-8f7a771c8015",
              ok: true,
              status: 200,
              error: null,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    globalThis.fetch = fetchMock as any;

    render(<AdminRefundsPage />);
    await waitFor(() => {
      expect(screen.getByTestId(`refund-row-btn-${SAMPLE_PIZZA_APPROVED.id}`)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId(`refund-row-btn-${SAMPLE_PIZZA_APPROVED.id}`));

    // Verifica estrutura mobile anti-corte (backdrop z-[2000], card max-h-[90dvh] flex flex-col overflow-hidden, header/footer shrink-0, body flex-1 min-h-0 overflow-y-auto)
    expect(screen.getByTestId("admin-refund-confirm-modal").className).toContain("z-[2000]");
    const cardClass = screen.getByTestId("admin-refund-modal-card").className;
    expect(cardClass).toContain("max-h-[90dvh]");
    expect(cardClass).toContain("flex-col");
    expect(cardClass).toContain("overflow-hidden");
    expect(screen.getByTestId("admin-refund-modal-header").className).toContain("shrink-0");
    expect(screen.getByTestId("admin-refund-modal-body").className).toContain("overflow-y-auto");
    expect(screen.getByTestId("admin-refund-modal-body").className).toContain("flex-1");
    expect(screen.getByTestId("admin-refund-modal-footer").className).toContain("shrink-0");

    // Dispara tentativa normal -> recebe 502 do MP Sandbox -> mostra erro traduzido + botão de contorno HML
    fireEvent.click(screen.getByRole("button", { name: "Erro operacional / teste em homologação" }));
    fireEvent.click(screen.getByTestId("confirm-refund-submit-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("refund-error-banner")).toHaveTextContent("Mercado Pago Sandbox");
      expect(screen.getByTestId("refund-hml-sandbox-bypass-btn")).toBeInTheDocument();
    });

    // Aciona contorno HML -> envia allow_hml_sandbox_mp_bypass: true -> sucesso + NFS-e e101101 cancelada
    fireEvent.click(screen.getByTestId("refund-hml-sandbox-bypass-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("refund-success-feedback")).toHaveTextContent("Contorno HML Sandbox");
      expect(screen.getByTestId("refund-success-nfse-cancelled")).toHaveTextContent("e101101");
    });

    const bypassBody = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(bypassBody.allow_hml_sandbox_mp_bypass).toBe(true);
  });
});
