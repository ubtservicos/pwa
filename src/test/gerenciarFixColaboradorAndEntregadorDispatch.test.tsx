import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const { mockRpc, mockToast, mockAccessCtxRef, mockOrdersRef, mockVinculosRef } = vi.hoisted(() => ({
  mockRpc: vi.fn(),
  mockToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  mockAccessCtxRef: { current: null as any },
  mockOrdersRef: { current: [] as any[] },
  mockVinculosRef: { current: [] as any[] },
}));

const SAMPLE_ESTAB = {
  id: "estab-v1365-1",
  nome_fantasia: "Pizzaria Itaguá",
  razao_social: "Pizzaria Itaguá LTDA",
  cnpj: "32923555000100",
  inscricao_estadual: "123456789",
  categoria_principal: "pizzas",
  descricao: "Forno a lenha",
  telefone: "12999990000",
  whatsapp: "12999990000",
  email_comercial: "estabelecimento.pizzas@ubt.com.br",
  responsavel_legal_nome: "Carlos Gestor",
  responsavel_legal_cpf: "52998224725",
  responsavel_legal_email: "estabelecimento.pizzas@ubt.com.br",
  responsavel_legal_telefone: "12999990000",
  cep: "11680000",
  rua: "Av. Leovigildo",
  numero: "250",
  complemento: null,
  bairro: "Itaguá",
  cidade: "Ubatuba",
  estado: "SP",
  bairros_atendidos: ["Itaguá", "Centro"],
  horario_funcionamento: "18h às 23h",
  chave_pix: "32923555000100",
  titular_pix: "Pizzaria Itaguá LTDA",
  mp_connected: true,
  mp_user_id: "MP-123",
  aberto_para_pedidos: true,
  status: "active" as const,
  codigo_apadrinhamento: "pizzaria-itagua",
  owner_user_id: "owner-pizza-v1365",
  created_at: "2026-12-08T10:00:00.000Z",
  updated_at: "2026-12-08T10:00:00.000Z",
};

function makeQueryChain(rows: any[] | any) {
  const arr = Array.isArray(rows) ? rows : rows ? [rows] : [];
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    order: () => chain,
    limit: () => chain,
    maybeSingle: () => Promise.resolve({ data: arr[0] ?? null, error: null }),
    single: () => Promise.resolve({ data: arr[0] ?? null, error: null }),
    then: (resolve: any, reject?: any) =>
      Promise.resolve({ data: arr, error: null }).then(resolve, reject),
  };
  return chain;
}

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: (...args: any[]) => mockRpc(...args),
    from: (table: string) => ({
      select: () => {
        if (table === "estabelecimentos") return makeQueryChain(SAMPLE_ESTAB);
        if (table === "prestador_pizza") {
          return makeQueryChain({
            aceita_entrega: true,
            aceita_retirada: true,
            taxa_entrega: 12,
            permite_meio_a_meio: true,
            tamanhos_ativos: ["broto", "media", "grande", "familia"],
            tempo_medio_preparo_min: 35,
          });
        }
        if (table === "pizza_pedidos") return makeQueryChain(mockOrdersRef.current);
        if (table === "estabelecimento_memberships") {
          return makeQueryChain([
            { id: "m1", role: "gestao", ativo: true },
            { id: "m2", role: "colaborador", ativo: true },
          ]);
        }
        return makeQueryChain([]);
      },
      update: () => ({ eq: () => Promise.resolve({ data: null, error: null }) }),
    }),
    auth: {
      signOut: vi.fn().mockResolvedValue({ error: null }),
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "u-test" } }, error: null }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
  },
}));

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({
    context: mockAccessCtxRef.current,
    loading: false,
    refresh: vi.fn(),
  }),
  clearAccessContextCache: vi.fn(),
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: mockAccessCtxRef.current?.user_id || "u-test",
    email: mockAccessCtxRef.current?.email || "user@ubt.app",
    name: mockAccessCtxRef.current?.nome || "Usuário Teste",
    role: mockAccessCtxRef.current?.global_role || "usuario",
    isLoading: false,
  }),
}));

vi.mock("sonner", () => ({ toast: mockToast }));

import {
  isEntregadorOnlyAccount,
  resolveEstablishmentAppHomeRoute,
  resolvePostLoginDestination,
  type AccessContextData,
  type AssociationRole,
} from "@/lib/accessControl";
import GlobalBottomNav from "@/components/app/GlobalBottomNav";
import EstabelecimentoGerenciarPage from "@/pages/estabelecimento/EstabelecimentoGerenciarPage";
import EstabelecimentoHomePage from "@/pages/estabelecimento/EstabelecimentoHomePage";
import PrestadorPizzaOnlinePage from "@/pages/PrestadorPizzaOnlinePage";
import {
  buildGoogleMapsDirectionsUrl,
  calculateHaversineKm,
  estimateDeliveryMinutes,
} from "@/components/entregador/EntregadorMultiStorePanel";

function makeCtx(role: AssociationRole): AccessContextData {
  return {
    user_id: `u-${role}`,
    email: `${role}@pizzaria.com.br`,
    nome: `Membro ${role}`,
    tipo_pessoa: role === "gestao" ? "PJ" : "PF",
    is_cnpj: role === "gestao",
    global_role: "usuario",
    has_admin_access: role === "gestao" || role === "gerencia",
    has_app_access: role !== "gestao",
    memberships: [],
    establishment_memberships: [
      {
        membership_id: `mem-${role}`,
        estabelecimento_id: "estab-v1365-1",
        estabelecimento_nome: "Pizzaria Itaguá",
        role,
      },
    ],
    pending_unlink_requests: [],
  };
}

describe("v1.36.5 — Fix Gerenciar 403, Switches Colaborador e Fluxo Multi-Loja + Despacho do Entregador", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    const nowIso = new Date().toISOString();
    mockOrdersRef.current = [
      {
        id: "ord-delivery-1",
        modalidade: "entrega",
        endereco_entrega: "Rua Conceição, 100 - Centro, Ubatuba",
        subtotal: 65,
        taxa_entrega: 12,
        total: 77,
        status: "confirmed",
        payment_status: "paid",
        entregador_user_id: null,
        entregador_nome: null,
        entregador_assignment_status: "unassigned",
        created_at: nowIso,
      },
    ];
    mockVinculosRef.current = [
      {
        vinculo_id: "vinc-pending-1",
        estabelecimento_id: "estab-v1365-1",
        entregador_user_id: "driver-pending-1",
        categoria: "pizzas",
        status: "pending",
        is_online_shift: false,
        entregador_nome: "Lucas Novo",
        entregador_telefone: "12991112222",
      },
      {
        vinculo_id: "vinc-online-1",
        estabelecimento_id: "estab-v1365-1",
        entregador_user_id: "driver-online-1",
        categoria: "pizzas",
        status: "approved",
        is_online_shift: true,
        entregador_nome: "Bruno Moto",
        entregador_telefone: "12993334444",
      },
      {
        vinculo_id: "vinc-online-2",
        estabelecimento_id: "estab-v1365-1",
        entregador_user_id: "driver-online-2",
        categoria: "pizzas",
        status: "approved",
        is_online_shift: true,
        entregador_nome: "Rafael Entrega",
        entregador_telefone: "12995556666",
      },
    ];

    mockRpc.mockImplementation(async (fn: string, params?: any) => {
      if (fn === "ensure_establishment_operational_profile") {
        return { data: { ok: true, provider_user_id: "owner-pizza-v1365" }, error: null };
      }
      if (fn === "establishment_update_operational_config") {
        return {
          data: {
            ok: true,
            config: {
              aceita_entrega: params?.p_config?.faz_entrega ?? true,
              aceita_retirada: params?.p_config?.faz_retirada ?? true,
              taxa_entrega: 12,
              permite_meio_a_meio: true,
              tamanhos_ativos: ["broto", "media", "grande", "familia"],
            },
          },
          error: null,
        };
      }
      if (fn === "establishment_list_entregador_vinculos") {
        return { data: mockVinculosRef.current, error: null };
      }
      if (fn === "establishment_review_entregador_link") {
        return { data: { id: params?.p_vinculo_id, status: params?.p_status }, error: null };
      }
      if (fn === "establishment_assign_order_entregador") {
        const d = mockVinculosRef.current.find(
          (v) => v.entregador_user_id === params?.p_entregador_user_id,
        );
        return {
          data: {
            id: params?.p_pedido_id,
            entregador_user_id: params?.p_entregador_user_id,
            entregador_nome: d?.entregador_nome || "Entregador",
            entregador_assignment_status: "assigned",
            entregador_frete_valor: 12,
          },
          error: null,
        };
      }
      if (fn === "cancel_order_entregador_assignment") {
        return { data: { ok: true }, error: null };
      }
      if (fn === "entregador_list_available_establishments") {
        return {
          data: [
            {
              estabelecimento_id: "estab-v1365-1",
              nome_fantasia: "Pizzaria Itaguá",
              bairro: "Itaguá",
              cidade: "Ubatuba",
              vinculo_id: "v1",
              vinculo_status: "approved",
              is_online_shift: true,
            },
            {
              estabelecimento_id: "estab-v1365-2",
              nome_fantasia: "Pizzaria Perequê",
              bairro: "Perequê-Açu",
              cidade: "Ubatuba",
              vinculo_id: null,
              vinculo_status: null,
              is_online_shift: false,
            },
          ],
          error: null,
        };
      }
      if (fn === "entregador_request_establishment_link") {
        return { data: { id: "v-new", status: "pending" }, error: null };
      }
      if (fn === "entregador_set_active_shift") {
        return { data: { is_online_shift: Boolean(params?.p_online) }, error: null };
      }
      if (fn === "entregador_list_my_assigned_orders") {
        return {
          data: [
            {
              id: "ord-assigned-77",
              categoria: "pizzas",
              status: "confirmed",
              entregador_assignment_status: "assigned",
              entregador_frete_valor: 14.5,
              endereco_entrega: "Av. Iperoig, 500 - Centro, Ubatuba",
              delivery_lat: -23.434,
              delivery_lng: -45.071,
              observacoes: "Sem cebola",
              subtotal: 65,
              taxa_entrega: 14.5,
              total: 79.5,
              created_at: nowIso,
              estabelecimento_nome: "Pizzaria Itaguá",
              loja_lat: -23.452,
              loja_lng: -45.063,
              loja_endereco: "Av. Leovigildo, 250, Itaguá, Ubatuba",
              itens: [
                {
                  id: "it-1",
                  tipo_item: "pizza",
                  tamanho: "grande",
                  is_meio_a_meio: true,
                  sabor_1_nome: "Calabresa",
                  sabor_2_nome: "Portuguesa",
                  borda_nome: "Catupiry",
                  quantidade: 1,
                },
                {
                  id: "it-2",
                  tipo_item: "bebida",
                  sabor_1_nome: "Coca-Cola 2L",
                  quantidade: 1,
                },
              ],
            },
          ],
          error: null,
        };
      }
      if (fn === "entregador_update_assigned_order_status") {
        return { data: { ok: true }, error: null };
      }
      return { data: null, error: null };
    });
  });

  it("1. EstabelecimentoGerenciarPage remove botão geral Mototaxista e libera switches Entrega/Retirada para Colaborador (sem frete/financeiro)", async () => {
    // A) Gestor: ZERO botão geral Chamar Mototaxista UBT
    const gestorRender = render(
      <MemoryRouter initialEntries={["/app/estabelecimento/estab-v1365-1/gerenciar"]}>
        <Routes>
          <Route
            path="/app/estabelecimento/:id/gerenciar"
            element={<EstabelecimentoGerenciarPage accessContextOverride={makeCtx("gestao")} />}
          />
        </Routes>
      </MemoryRouter>,
    );
    await screen.findByTestId("estab-gerenciar-ops-form");
    expect(screen.queryByTestId("estab-gerenciar-call-mototaxi")).toBeNull();
    expect(screen.queryByText(/Chamar Mototaxista UBT/i)).toBeNull();
    gestorRender.unmount();

    // B) Colaborador: switches Entrega e Retirada editáveis + Salvar Modalidades (enviando SOMENTE faz_entrega/faz_retirada)
    render(
      <MemoryRouter initialEntries={["/app/estabelecimento/estab-v1365-1/gerenciar"]}>
        <Routes>
          <Route
            path="/app/estabelecimento/:id/gerenciar"
            element={<EstabelecimentoGerenciarPage accessContextOverride={makeCtx("colaborador")} />}
          />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByTestId("estab-gerenciar-colaborador-modalities-form");
    expect(screen.queryByTestId("estab-gerenciar-taxa-entrega-input")).toBeNull();
    expect(screen.queryByTestId("estab-gerenciar-payment-section")).toBeNull();
    expect(screen.queryByText(/Chamar Mototaxista UBT/i)).toBeNull();

    fireEvent.click(screen.getByTestId("estab-gerenciar-switch-retirada"));
    fireEvent.click(screen.getByTestId("estab-gerenciar-save-modalities-btn"));

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("establishment_update_operational_config", {
        p_estabelecimento_id: "estab-v1365-1",
        p_config: {
          faz_entrega: true,
          faz_retirada: false,
        },
      });
    });
  });

  it("2. EstabelecimentoHomePage permite Colaborador/Gestor aprovar vínculo de Entregador, designar, trocar, cancelar designação (modal) e chamar Mototaxista UBT apenas no card do pedido", async () => {
    const colabCtx = makeCtx("colaborador");
    mockAccessCtxRef.current = colabCtx;

    render(
      <MemoryRouter initialEntries={["/app/estabelecimento/estab-v1365-1/home"]}>
        <Routes>
          <Route
            path="/app/estabelecimento/:id/home"
            element={<EstabelecimentoHomePage accessContextOverride={colabCtx} />}
          />
        </Routes>
      </MemoryRouter>,
    );

    // Aprovação de solicitação pendente de entregador
    await screen.findByTestId("estab-driver-requests-card");
    fireEvent.click(screen.getByTestId("estab-approve-driver-vinc-pending-1"));
    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("establishment_review_entregador_link", {
        p_vinculo_id: "vinc-pending-1",
        p_status: "approved",
      });
    });

    // v1.52.0: Botão Chamar Mototaxista UBT oculto via SHOW_MOTOTAXI_DISPATCH_CTA = false
    expect(screen.queryByTestId("estab-call-mototaxi-ord-delivery-1")).toBeNull();

    // Designar entregador online via Modal de 2 etapas (Iniciar Preparo -> Etapa 2 -> Selecionar Entregador)
    fireEvent.click(screen.getByTestId("estab-start-prep-btn-ord-delivery-1"));
    expect(await screen.findByTestId("estab-prep-dispatch-modal")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("estab-prep-step1-next-btn"));
    fireEvent.click(await screen.findByTestId("estab-modal-driver-pick-driver-online-1"));
    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("establishment_assign_order_entregador", {
        p_categoria: "pizzas",
        p_pedido_id: "ord-delivery-1",
        p_entregador_user_id: "driver-online-1",
      });
    });
    expect(await screen.findByTestId("estab-assigned-driver-badge-ord-delivery-1")).toHaveTextContent(
      /Bruno Moto/i,
    );

    // Trocar Entregador
    fireEvent.click(screen.getByTestId("estab-swap-driver-btn-ord-delivery-1"));
    fireEvent.change(screen.getByTestId("estab-assign-driver-select-ord-delivery-1"), {
      target: { value: "driver-online-2" },
    });
    fireEvent.click(screen.getByTestId("estab-assign-driver-btn-ord-delivery-1"));
    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("establishment_assign_order_entregador", {
        p_categoria: "pizzas",
        p_pedido_id: "ord-delivery-1",
        p_entregador_user_id: "driver-online-2",
      });
    });

    // Cancelar Designação via modal customizado (zero window.confirm)
    fireEvent.click(screen.getByTestId("estab-cancel-driver-btn-ord-delivery-1"));
    expect(screen.getByTestId("estab-cancel-dispatch-modal")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("estab-confirm-cancel-dispatch-btn"));
    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("cancel_order_entregador_assignment", {
        p_categoria: "pizzas",
        p_pedido_id: "ord-delivery-1",
        p_motivo: "Cancelado pela equipe do estabelecimento",
      });
    });
  });

  it("3. Entregador (role='prestador') roteia para o App PF padrão (sem Cardápio/Admin) e opera turno multi-loja + pedidos designados com itens, distância, Google Maps, frete e cancelamento", async () => {
    const entregadorCtx = makeCtx("prestador");
    mockAccessCtxRef.current = entregadorCtx;

    // Roteamento: Entregador NÃO cai em /app/estabelecimento/:id/home; entra no App PF (/app/home)
    expect(isEntregadorOnlyAccount(entregadorCtx)).toBe(true);
    expect(resolveEstablishmentAppHomeRoute(entregadorCtx)).toBeNull();
    expect(resolvePostLoginDestination(entregadorCtx, { preLaunchMode: true })).toBe("/app/home");

    // GlobalBottomNav em /app/prestador/pizzas/online renderiza BottomNav PF (sem EstabelecimentoBottomNav / Cardápio)
    const navRender = render(
      <MemoryRouter initialEntries={["/app/prestador/pizzas/online"]}>
        <GlobalBottomNav accessContextOverride={entregadorCtx} />
      </MemoryRouter>,
    );
    expect(screen.queryByTestId("estabelecimento-bottom-nav")).toBeNull();
    expect(screen.queryByTestId("estab-bottom-nav-cardapio")).toBeNull();
    navRender.unmount();

    // Tela Operacional do Entregador (PrestadorPizzaOnlinePage)
    render(
      <MemoryRouter initialEntries={["/app/prestador/pizzas/online"]}>
        <PrestadorPizzaOnlinePage />
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("entregador-multistore-panel-pizzas")).toBeInTheDocument();
    expect(screen.getByTestId("entregador-approved-store-estab-v1365-1")).toHaveTextContent(
      "Pizzaria Itaguá",
    );

    // Pedido designado com frete em destaque, itens completos, distância/tempo e link Google Maps
    const orderCard = await screen.findByTestId("entregador-assigned-order-ord-assigned-77");
    expect(orderCard).toHaveTextContent(/Calabresa/i);
    expect(orderCard).toHaveTextContent(/Portuguesa/i);
    expect(orderCard).toHaveTextContent(/Catupiry/i);
    expect(orderCard).toHaveTextContent(/Coca-Cola 2L/i);
    expect(orderCard).toHaveTextContent(/Sem cebola/i);
    expect(screen.getByTestId("entregador-order-frete-ord-assigned-77")).toHaveTextContent(
      /14,50/,
    );

    const dist = calculateHaversineKm(-23.452, -45.063, -23.434, -45.071);
    expect(dist).toBeGreaterThan(1);
    expect(estimateDeliveryMinutes(dist)).toBeGreaterThanOrEqual(5);
    expect(screen.getByTestId("entregador-order-distance-ord-assigned-77").textContent).toMatch(
      /km.*min/i,
    );

    const mapsAnchor = screen.getByTestId("entregador-order-maps-ord-assigned-77") as HTMLAnchorElement;
    expect(mapsAnchor.href).toBe(
      buildGoogleMapsDirectionsUrl({ delivery_lat: -23.434, delivery_lng: -45.071 }),
    );

    // Solicitar vínculo em outra Pizzaria
    fireEvent.click(screen.getByTestId("entregador-link-store-btn"));
    expect(screen.getByTestId("entregador-link-store-modal")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("entregador-request-link-estab-v1365-2"));
    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("entregador_request_establishment_link", {
        p_estabelecimento_id: "estab-v1365-2",
      });
    });

    // Cancelar Designação pelo Entregador (devolvendo pedido à loja)
    fireEvent.click(screen.getByTestId("entregador-cancel-order-btn-ord-assigned-77"));
    expect(screen.getByTestId("entregador-cancel-order-modal")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("entregador-confirm-cancel-order-btn"));
    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("cancel_order_entregador_assignment", {
        p_categoria: "pizzas",
        p_pedido_id: "ord-assigned-77",
        p_motivo: "Cancelado pelo entregador",
      });
    });
  });
});
