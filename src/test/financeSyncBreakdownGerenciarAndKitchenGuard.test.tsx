import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const {
  mockRpc,
  mockToast,
  mockPaymentHistoryRef,
  mockAdminTxRef,
  mockEstabOrdersRef,
  mockEstabVinculosRef,
  mockUpdateOrder,
} = vi.hoisted(() => ({
  mockRpc: vi.fn(),
  mockToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  mockPaymentHistoryRef: { current: [] as any[] },
  mockAdminTxRef: { current: [] as any[] },
  mockEstabOrdersRef: { current: [] as any[] },
  mockEstabVinculosRef: { current: [] as any[] },
  mockUpdateOrder: vi.fn().mockResolvedValue({ data: null, error: null }),
}));

function makeQueryChain(rows: any[] | any) {
  const arr = Array.isArray(rows) ? rows : rows ? [rows] : [];
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    or: () => chain,
    order: () => chain,
    limit: () => chain,
    maybeSingle: () => Promise.resolve({ data: arr[0] ?? null, error: null }),
    single: () => Promise.resolve({ data: arr[0] ?? null, error: null }),
    then: (resolve: any, reject?: any) =>
      Promise.resolve({ data: arr, error: null }).then(resolve, reject),
  };
  return chain;
}

const SAMPLE_ESTAB = {
  id: "estab-v1396-1",
  nome_fantasia: "Teste Pizzaria",
  razao_social: "Teste Pizzaria",
  cnpj: "32923555000100",
  categoria_principal: "pizzas",
  aberto_para_pedidos: true,
  status: "active" as const,
  owner_user_id: "owner-pizza-v1396",
  created_at: "2026-12-10T10:00:00.000Z",
  updated_at: "2026-12-10T10:00:00.000Z",
};

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: (...args: any[]) => mockRpc(...args),
    from: (table: string) => ({
      select: () => {
        if (table === "estabelecimentos") return makeQueryChain(SAMPLE_ESTAB);
        if (table === "pizza_pedidos") return makeQueryChain(mockEstabOrdersRef.current);
        if (table === "adega_pedidos") return makeQueryChain([]);
        if (table === "mototaxi_corridas") return makeQueryChain([]);
        if (table === "carro_corridas") return makeQueryChain([]);
        if (table === "pedidos") return makeQueryChain([]);
        if (table === "diarista_agendamentos") return makeQueryChain([]);
        return makeQueryChain([]);
      },
      update: (payload: any) => ({
        eq: (_col: string, val: any) => mockUpdateOrder(table, val, payload),
      }),
    }),
    functions: {
      invoke: vi.fn().mockResolvedValue({ data: { ok: true }, error: null }),
    },
    auth: {
      signOut: vi.fn().mockResolvedValue({ error: null }),
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "tomador-v1396" } }, error: null }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "tomador-v1396",
    email: "fepasantander@gmail.com",
    name: "Felipe Santander",
    role: "super_admin",
    isLoading: false,
  }),
}));

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({
    context: {
      user_id: "owner-pizza-v1396",
      email: "estabelecimento.pizzas@ubt.com.br",
      nome: "Teste Pizzaria",
      tipo_pessoa: "PJ",
      is_cnpj: true,
      global_role: "usuario",
      has_admin_access: true,
      has_app_access: false,
      memberships: [],
      establishment_memberships: [
        {
          membership_id: "mem-gestor-1",
          estabelecimento_id: "estab-v1396-1",
          estabelecimento_nome: "Teste Pizzaria",
          role: "gestao",
        },
      ],
      pending_unlink_requests: [],
    },
    loading: false,
    refresh: vi.fn(),
  }),
  clearAccessContextCache: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: mockToast }));

import { paymentToTransaction } from "@/services/PaymentHistoryService";
import { filterByPeriod, getSaoPauloDateKey } from "@/utils/dateFilter";
import GerenciarPage from "@/pages/GerenciarPage";
import AdminFinanceiroPage, {
  mapServiceTypeToCategory,
} from "@/pages/admin/AdminFinanceiroPage";
import EstabelecimentoHomePage from "@/pages/estabelecimento/EstabelecimentoHomePage";

describe("v1.39.6 — Fechamento Financeiro (/app/gerenciar, /admin/financeiro) e Blindagem da Cozinha + Despacho", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    const nowIso = new Date().toISOString();

    mockPaymentHistoryRef.current = [
      {
        payment_id: "pay-pizza-5d608cfa",
        transaction_id: "152505926843",
        payment_status: "approved",
        service_id: "5d608cfa-e9d4-4c95-94b7-2d84ce525055",
        service_type: "pizza",
        total_amount: 267.13,
        provider_amount: 229.62,
        ubt_amount: 18.13,
        entity_amount: 1.21,
        prize_worker_amount: 1.21,
        prize_consumer_amount: 1.21,
        godparent_amount: 2.42,
        payment_route: "seller_oauth_split",
        paid_at: nowIso,
        participant_role: "tomador",
        origin: { address: "Teste Pizzaria" },
        destination: { address: "Rua Otávio da Silva Frade, 420" },
        distance_km: null,
        duration_min: null,
        ride_type: "entrega",
        ride_status: "confirmed",
        payment_method: "credit_card",
      },
      {
        payment_id: "pay-adega-1111aaaa",
        transaction_id: "152505926844",
        payment_status: "approved",
        service_id: "1111aaaa-0000-0000-0000-000000000001",
        service_type: "adega",
        total_amount: 80,
        provider_amount: 72,
        ubt_amount: 6,
        entity_amount: 0.4,
        prize_worker_amount: 0.4,
        prize_consumer_amount: 0.4,
        godparent_amount: 0.8,
        payment_route: "seller_oauth_split",
        paid_at: nowIso,
        participant_role: "tomador",
        origin: { address: "Adega Ubatuba" },
        destination: { address: "Av. Iperoig, 100" },
        distance_km: null,
        duration_min: null,
        ride_type: "entrega",
        ride_status: "confirmed",
        payment_method: "pix",
      },
    ];

    mockAdminTxRef.current = [
      {
        id: "tx-pizza-ok",
        created_at: nowIso,
        service_type: "pizza",
        service_id: "5d608cfa-e9d4-4c95-94b7-2d84ce525055",
        payment_method: "credit_card",
        status: "approved",
        base_amount: 253.8,
        charged_amount: 267.13,
        total_amount: 267.13,
        card_fee_amount: 13.33,
        provider_amount: 229.62,
        ubt_amount: 18.13,
        entity_amount: 1.21,
        prize_worker_amount: 1.21,
        prize_consumer_amount: 1.21,
        godparent_tomador_amount: 1.21,
        godparent_prestador_amount: 1.21,
        tomador_nome: "Felipe Santander",
        prestador_nome: "Teste Pizzaria",
        mp_payment_id: "152505926843",
        mp_status_detail: "accredited",
      },
      {
        id: "tx-adega-ok",
        created_at: nowIso,
        service_type: "adega",
        service_id: "1111aaaa-0000-0000-0000-000000000001",
        payment_method: "pix",
        status: "approved",
        base_amount: 100,
        charged_amount: 100,
        total_amount: 100,
        card_fee_amount: 0,
        provider_amount: 90,
        ubt_amount: 7.5,
        entity_amount: 0.5,
        prize_worker_amount: 0.5,
        prize_consumer_amount: 0.5,
        godparent_tomador_amount: 0.5,
        godparent_prestador_amount: 0.5,
        tomador_nome: "Maria Cliente",
        prestador_nome: "Adega Ubatuba",
        mp_payment_id: "152505926844",
        mp_status_detail: "accredited",
      },
      {
        id: "tx-pizza-rejected-card",
        created_at: nowIso,
        service_type: "pizza",
        service_id: "5d608cfa-e9d4-4c95-94b7-2d84ce525055",
        payment_method: "credit_card",
        status: "rejected",
        base_amount: 253.8,
        charged_amount: 267.13,
        total_amount: 267.13,
        card_fee_amount: 13.33,
        provider_amount: 229.62,
        ubt_amount: 18.13,
        entity_amount: 1.21,
        prize_worker_amount: 1.21,
        prize_consumer_amount: 1.21,
        godparent_tomador_amount: 1.21,
        godparent_prestador_amount: 1.21,
        tomador_nome: "Felipe Santander",
        prestador_nome: "Teste Pizzaria",
        mp_payment_id: "152505926800",
        mp_status_detail: "cc_rejected_other_reason",
      },
      {
        id: "tx-pizza-abandoned-pix",
        created_at: nowIso,
        service_type: "pizza",
        service_id: "5d608cfa-e9d4-4c95-94b7-2d84ce525055",
        payment_method: "pix",
        status: "cancelled",
        base_amount: 253.8,
        charged_amount: 253.8,
        total_amount: 253.8,
        card_fee_amount: 0,
        provider_amount: 229.62,
        ubt_amount: 18.13,
        entity_amount: 1.21,
        prize_worker_amount: 1.21,
        prize_consumer_amount: 1.21,
        godparent_tomador_amount: 1.21,
        godparent_prestador_amount: 1.21,
        tomador_nome: "Felipe Santander",
        prestador_nome: "Teste Pizzaria",
        mp_payment_id: "152505926799",
        mp_status_detail: "superseded_by_card_payment",
      },
    ];

    mockEstabOrdersRef.current = [
      {
        id: "aaaa1111-unpaid-order",
        modalidade: "entrega",
        endereco_entrega: "Rua Conceição, 100 - Centro, Ubatuba",
        subtotal: 60,
        taxa_entrega: 12,
        total: 72,
        status: "pending",
        payment_status: "pending",
        entregador_user_id: null,
        entregador_nome: null,
        entregador_assignment_status: "unassigned",
        created_at: nowIso,
      },
      {
        id: "5d608cfa-e9d4-4c95-94b7-2d84ce525055",
        modalidade: "entrega",
        endereco_entrega: "Rua Otávio da Silva Frade, 420 - Estufa II, Ubatuba",
        subtotal: 241.8,
        taxa_entrega: 12,
        total: 253.8,
        status: "confirmed",
        payment_status: "paid",
        entregador_user_id: null,
        entregador_nome: null,
        entregador_assignment_status: "unassigned",
        created_at: nowIso,
      },
    ];

    mockEstabVinculosRef.current = [
      {
        vinculo_id: "vinc-entregador-teste",
        estabelecimento_id: "estab-v1396-1",
        entregador_user_id: "driver-hml-1",
        categoria: "pizzas",
        status: "approved",
        is_online_shift: true,
        entregador_nome: "Entregador Teste UBT",
        entregador_telefone: "12991234567",
      },
    ];

    mockRpc.mockImplementation(async (fn: string, params?: any) => {
      if (fn === "get_user_payment_history") {
        return { data: mockPaymentHistoryRef.current, error: null };
      }
      if (fn === "admin_list_financial_transactions") {
        return { data: mockAdminTxRef.current, error: null };
      }
      if (fn === "establishment_list_entregador_vinculos") {
        return { data: mockEstabVinculosRef.current, error: null };
      }
      if (fn === "establishment_assign_order_entregador") {
        return {
          data: {
            id: params?.p_pedido_id,
            entregador_user_id: params?.p_entregador_user_id,
            entregador_nome: "Entregador Teste UBT",
            entregador_assignment_status: "assigned",
            entregador_frete_valor: 12,
          },
          error: null,
        };
      }
      return { data: null, error: null };
    });
  });

  it("1. /app/gerenciar exibe saídas pagas de Pizzas (#5D608CFA) e Adegas e respeita fuso America/Sao_Paulo", async () => {
    // Verifica fuso horário America/Sao_Paulo: 2026-12-11T01:30:00Z ainda é 2026-12-10 em São Paulo (22h30)
    expect(getSaoPauloDateKey("2026-12-11T01:30:00.000Z")).toBe("2026-12-10");
    expect(getSaoPauloDateKey("2026-12-10T23:00:00-03:00")).toBe("2026-12-10");

    const pizzaTx = paymentToTransaction(mockPaymentHistoryRef.current[0]);
    expect(pizzaTx.type).toBe("saida");
    expect(pizzaTx.amount).toBe(267.13);
    expect(pizzaTx.serviceType).toBe("pizza");
    expect(pizzaTx.description).toContain("Pizzas · Pedido #5D608CFA");

    const filteredToday = filterByPeriod([pizzaTx], "dia");
    expect(filteredToday.length).toBe(1);

    render(
      <MemoryRouter initialEntries={["/app/gerenciar"]}>
        <GerenciarPage />
      </MemoryRouter>,
    );

    // Total de saídas = 267,13 + 80,00 = R$ 347,13 (nunca R$ 0,00!)
    const totalMatches = await screen.findAllByText(/347,13/);
    expect(totalMatches.length).toBeGreaterThanOrEqual(1);

    // Clica na aba Saídas para inspecionar o extrato detalhado
    const saidasButtons = screen.getAllByRole("button", { name: /Saídas/i });
    fireEvent.click(saidasButtons[0]);

    expect(await screen.findByText(/Pizzas · Pedido #5D608CFA/i)).toBeInTheDocument();
    expect(screen.getByText(/Adegas · Pedido #1111AAAA/i)).toBeInTheDocument();
  });

  it("2. /admin/financeiro mapeia todas as 8 categorias sem fallback 'Geral', oculta tentativas por padrão e exibe KPIs reais do split", async () => {
    expect(mapServiceTypeToCategory("pizza")).toBe("Pizzas");
    expect(mapServiceTypeToCategory("adega")).toBe("Adegas");
    expect(mapServiceTypeToCategory("mototaxi")).toBe("Mototáxi");
    expect(mapServiceTypeToCategory("carro")).toBe("Carros");
    expect(mapServiceTypeToCategory("diarista")).toBe("Diarista");
    expect(mapServiceTypeToCategory("ambulante")).toBe("Ambulante");
    expect(mapServiceTypeToCategory("coco")).toBe("Coco & Cia / Reciclagem");
    expect(mapServiceTypeToCategory("arte_cultura")).toBe("Arte & Cultura");

    render(
      <MemoryRouter initialEntries={["/admin/financeiro"]}>
        <AdminFinanceiroPage />
      </MemoryRouter>,
    );

    // KPIs reais do split (sem percentuais obsoletos 4% / 3% / 2%)
    expect(await screen.findByText(/UBT Líquido \(7,5%\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Taxa UBT Total \(10% · NFS-e\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Fundo Prêmios \(1%\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Entidades Sociais \(0,5%\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Repassado Prestadores \(90% \+ Frete\)/i)).toBeInTheDocument();

    // Por padrão ("Confirmados (Padrão)"), exibe apenas os 2 lançamentos confirmados (oculta PIX abandonado e cartão recusado)
    expect(screen.getByText(/2 Lançamentos/i)).toBeInTheDocument();
    expect(screen.queryByText(/Tentativa não concluída \(PIX\)/i)).toBeNull();
    expect(screen.queryByText(/Cartão recusado/i)).toBeNull();

    // Abre aba Breakdown Categorias e confirma Pizzas + Adegas sem "Geral"
    fireEvent.click(screen.getByRole("button", { name: /Breakdown Categorias/i }));
    expect(await screen.findByText(/Distribuição do Volume \(GMV\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Métricas por Categoria de Serviço/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Pizzas/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText(/Adegas/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/Isento 0%/i)).toBeInTheDocument();

    // Ao trocar o filtro para "Tentativas Canceladas/Recusadas", mostra os rótulos claros
    const statusFilter = screen.getByTestId("financeiro-status-filter");
    fireEvent.change(statusFilter, { target: { value: "attempts" } });

    const pixAttempts = await screen.findAllByText(/Tentativa não concluída \(PIX\)/i);
    expect(pixAttempts.length).toBeGreaterThanOrEqual(1);
    const cardAttempts = screen.getAllByText(/Cartão recusado/i);
    expect(cardAttempts.length).toBeGreaterThanOrEqual(1);
  });

  it("3. EstabelecimentoHomePage bloqueia preparo/despacho de pedido não pago e despacha pedido pago para Entregador Online movendo para aba Entrega", async () => {
    render(
      <MemoryRouter initialEntries={["/app/estabelecimento/estab-v1396-1/home"]}>
        <Routes>
          <Route
            path="/app/estabelecimento/:id/home"
            element={<EstabelecimentoHomePage />}
          />
        </Routes>
      </MemoryRouter>,
    );

    // 1. Pedido NÃO PAGO: exibe badge ⏳ AGUARDANDO PAGAMENTO + aviso + botões desabilitados
    expect(
      await screen.findByTestId("estab-order-unpaid-badge-aaaa1111-unpaid-order"),
    ).toHaveTextContent(/AGUARDANDO PAGAMENTO/i);
    expect(
      screen.getByTestId("estab-order-unpaid-guard-aaaa1111-unpaid-order"),
    ).toHaveTextContent(/Aguardando pagamento confirmado/i);
    expect(screen.getByTestId("estab-start-prep-btn-aaaa1111-unpaid-order")).toBeDisabled();
    expect(
      screen.getByTestId("estab-dispatch-to-driver-btn-aaaa1111-unpaid-order"),
    ).toBeDisabled();
    expect(
      screen.getByTestId("estab-dispatch-own-btn-aaaa1111-unpaid-order"),
    ).toBeDisabled();
    expect(
      screen.getByTestId("estab-assign-driver-btn-aaaa1111-unpaid-order"),
    ).toBeDisabled();

    // 2. Pedido PAGO: exibe badge ✓ PAGO, mostra 1 online e botão "Despachar para Entregador (Entregador Teste UBT)" + "Entrega Própria da Loja"
    expect(
      screen.getByTestId("estab-order-paid-badge-5d608cfa-e9d4-4c95-94b7-2d84ce525055"),
    ).toHaveTextContent(/PAGO/i);
    expect(screen.getByTestId("estab-online-drivers-pill")).toHaveTextContent("1 online");

    const dispatchToDriverBtn = screen.getByTestId(
      "estab-dispatch-to-driver-btn-5d608cfa-e9d4-4c95-94b7-2d84ce525055",
    );
    expect(dispatchToDriverBtn).not.toBeDisabled();
    expect(dispatchToDriverBtn).toHaveTextContent(
      /Despachar para Entregador \(Entregador Teste UBT\)/i,
    );
    expect(
      screen.getByTestId("estab-dispatch-own-btn-5d608cfa-e9d4-4c95-94b7-2d84ce525055"),
    ).toHaveTextContent(/Entrega Própria da Loja/i);

    // 3. Clicar em Despachar para Entregador designa, atualiza para out_for_delivery, exibe toast com PIN e troca para aba Entrega destacando o card
    fireEvent.click(dispatchToDriverBtn);

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("establishment_assign_order_entregador", {
        p_categoria: "pizzas",
        p_pedido_id: "5d608cfa-e9d4-4c95-94b7-2d84ce525055",
        p_entregador_user_id: "driver-hml-1",
      });
      expect(mockUpdateOrder).toHaveBeenCalledWith(
        "pizza_pedidos",
        "5d608cfa-e9d4-4c95-94b7-2d84ce525055",
        expect.objectContaining({ status: "out_for_delivery" }),
      );
    });

    expect(mockToast.success).toHaveBeenCalledWith(
      expect.stringMatching(/#5D608CFA.*confirme o PIN de 4 dígitos na aba Entrega/i),
    );
    expect(screen.getByTestId("estab-orders-tab-entrega")).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(
      screen.getByTestId("estab-order-card-5d608cfa-e9d4-4c95-94b7-2d84ce525055"),
    ).toHaveAttribute("data-highlighted", "true");
  });
});
