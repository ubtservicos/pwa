import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

// ---- Hoisted mocks ----
const {
  mockRpc,
  mockSignOut,
  mockToast,
  mockAuthUserRef,
  mockAccessCtxRef,
  mockEstabRef,
  mockUsuarioStatusRef,
} = vi.hoisted(() => ({
  mockRpc: vi.fn(),
  mockSignOut: vi.fn().mockResolvedValue({ error: null }),
  mockToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  mockAuthUserRef: {
    current: { id: "estab-owner-1", email: "estabelecimento.pizzas@ubt.com.br" } as any,
  },
  mockAccessCtxRef: { current: null as any },
  mockEstabRef: { current: null as any },
  mockUsuarioStatusRef: { current: "active" as string },
}));

const BASE_ESTAB = {
  id: "estab-pizza-1",
  nome_fantasia: "Teste Pizzaria",
  razao_social: "Teste Pizzaria LTDA",
  cnpj: "32923555000100",
  inscricao_estadual: "123456789",
  categoria_principal: "pizzas",
  descricao: "Pizzaria de teste em Ubatuba",
  telefone: "12999990000",
  whatsapp: "12999990000",
  email_comercial: "estabelecimento.pizzas@ubt.com.br",
  responsavel_legal_nome: "Carlos Gestor",
  responsavel_legal_cpf: "52998224725",
  responsavel_legal_email: "estabelecimento.pizzas@ubt.com.br",
  responsavel_legal_telefone: "12999990000",
  cep: "11680000",
  rua: "Av. Iperoig",
  numero: "250",
  complemento: null,
  bairro: "Centro",
  cidade: "Ubatuba",
  estado: "SP",
  bairros_atendidos: ["Centro", "Itaguá"],
  horario_funcionamento: "18h às 23h",
  chave_pix: "32923555000100",
  titular_pix: "Teste Pizzaria LTDA",
  mp_connected: true,
  mp_user_id: "MP-123456",
  aberto_para_pedidos: true,
  status: "active" as const,
  codigo_apadrinhamento: "teste-pizzaria",
  owner_user_id: "estab-owner-1",
  created_at: "2026-12-07T10:00:00.000Z",
  updated_at: "2026-12-07T10:00:00.000Z",
};

const TODAY_ISO = new Date().toISOString();

const SAMPLE_ORDERS = [
  {
    id: "ord-fila-1",
    modalidade: "entrega",
    endereco_entrega: "Rua Conceição, 100 - Centro",
    subtotal: 65,
    taxa_entrega: 10,
    total: 75,
    status: "confirmed",
    payment_status: "paid",
    created_at: TODAY_ISO,
  },
  {
    id: "ord-entrega-1",
    modalidade: "entrega",
    endereco_entrega: "Av. Leovigildo, 500 - Itaguá",
    subtotal: 80,
    taxa_entrega: 10,
    total: 90,
    status: "out_for_delivery",
    payment_status: "paid",
    created_at: TODAY_ISO,
  },
  {
    id: "ord-fim-1",
    modalidade: "retirada",
    endereco_entrega: null,
    subtotal: 55,
    taxa_entrega: 0,
    total: 55,
    status: "completed",
    payment_status: "paid",
    created_at: TODAY_ISO,
  },
];

const SAMPLE_PIZZA_CATALOG = [
  {
    id: "pizza-item-1",
    prestador_id: null,
    secao: "tradicionais",
    ingrediente_principal: "queijos",
    nome: "Mussarela Especial",
    descricao: "Molho artesanal, mussarela e orégano",
    preco_padrao: 58,
    ordem: 1,
    ativo: true,
  },
];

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

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: (...args: any[]) => mockRpc(...args),
    from: (table: string) => ({
      select: () => {
        if (table === "estabelecimentos") return makeQueryChain(mockEstabRef.current);
        if (table === "pizza_pedidos") return makeQueryChain(SAMPLE_ORDERS);
        if (table === "pizza_catalogo_itens") return makeQueryChain(SAMPLE_PIZZA_CATALOG);
        if (table === "prestador_pizza_cardapio_config") return makeQueryChain([]);
        if (table === "prestador_pizza") {
          return makeQueryChain({
            aceita_entrega: true,
            aceita_retirada: true,
            taxa_entrega: 10,
            permite_meio_a_meio: true,
            tamanhos_ativos: ["broto", "media", "grande", "familia"],
          });
        }
        if (table === "estabelecimento_memberships") {
          return makeQueryChain([
            { id: "m1", role: "gestao", ativo: true },
            { id: "m2", role: "gerencia", ativo: true },
          ]);
        }
        if (table === "usuarios") {
          return makeQueryChain({
            role: mockAccessCtxRef.current?.global_role || "usuario",
            status: mockUsuarioStatusRef.current || "active",
            is_blocked: false,
            blocked_until: null,
            block_duration_label: null,
            blocked_reason: null,
          });
        }
        if (table === "user_consents") {
          return makeQueryChain([
            { document_type: "terms", document_version: "terms_v1" },
            { document_type: "privacy", document_version: "privacy_v1" },
            { document_type: "cookies", document_version: "cookies_v1" },
          ]);
        }
        return makeQueryChain([]);
      },
      update: () => ({
        eq: () => Promise.resolve({ data: null, error: null }),
      }),
      upsert: () => Promise.resolve({ data: null, error: null }),
    }),
    auth: {
      getSession: vi.fn().mockImplementation(async () => ({
        data: {
          session: mockAuthUserRef.current ? { user: mockAuthUserRef.current } : null,
        },
        error: null,
      })),
      getUser: vi.fn().mockImplementation(async () => ({
        data: { user: mockAuthUserRef.current },
        error: null,
      })),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
      signOut: (...args: any[]) => mockSignOut(...args),
      updateUser: vi.fn().mockResolvedValue({ data: null, error: null }),
      resetPasswordForEmail: vi.fn().mockResolvedValue({ data: null, error: null }),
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
  useCurrentUser: () => ({
    uid: mockAccessCtxRef.current?.user_id || "estab-owner-1",
    email: mockAccessCtxRef.current?.email || "estabelecimento.pizzas@ubt.com.br",
    name: mockAccessCtxRef.current?.nome || "Teste Pizzaria",
    role: mockAccessCtxRef.current?.global_role || "usuario",
    isLoading: false,
  }),
}));

vi.mock("sonner", () => ({
  toast: mockToast,
}));

vi.mock("qrcode.react", () => ({
  QRCodeCanvas: ({ id, value }: { id?: string; value: string }) => (
    <canvas id={id} data-testid="mock-qr-canvas" data-qr-value={value} />
  ),
}));

import {
  resolvePostLoginDestination,
  resolveEstablishmentAppHomeRoute,
  resolveEstablishmentMobileAdminRoute,
  type AccessContextData,
  type AssociationRole,
} from "@/lib/accessControl";
import { AdminRoute } from "@/components/admin/AdminRoute";
import LgpdGuard from "@/components/app/LgpdGuard";
import GlobalBottomNav from "@/components/app/GlobalBottomNav";
import PendingApprovalPage from "@/pages/PendingApprovalPage";
import { EstabelecimentoBottomNav } from "@/components/estabelecimento/EstabelecimentoBottomNav";
import EstabelecimentoAdminMobilePage from "@/pages/estabelecimento/EstabelecimentoAdminMobilePage";
import EstabelecimentoHomePage from "@/pages/estabelecimento/EstabelecimentoHomePage";
import EstabelecimentoGerenciarPage from "@/pages/estabelecimento/EstabelecimentoGerenciarPage";
import EstabelecimentoCardapioPage from "@/pages/estabelecimento/EstabelecimentoCardapioPage";

function makeEstabCtx(role: AssociationRole, overrides: Partial<AccessContextData> = {}): AccessContextData {
  return {
    user_id: `user-${role}-1`,
    email: role === "gestao" ? "estabelecimento.pizzas@ubt.com.br" : `${role}@pizzaria.com.br`,
    nome: `Membro ${role}`,
    tipo_pessoa: role === "gestao" ? "PJ" : "PF",
    is_cnpj: role === "gestao",
    global_role: "usuario",
    has_admin_access: role === "gestao" || role === "gerencia",
    has_app_access: role !== "gestao",
    memberships: [],
    establishment_memberships: [
      {
        membership_id: `mem-${role}-1`,
        estabelecimento_id: "estab-pizza-1",
        estabelecimento_nome: "Teste Pizzaria",
        role,
        ativo: true,
      },
    ],
    pending_unlink_requests: [],
    ...overrides,
  };
}

function LocationProbe() {
  const loc = useLocation();
  return <div data-testid="current-location">{loc.pathname}</div>;
}

describe("v1.36.2 — App Mobile-First de Estabelecimento, BottomNav 4 Abas e Matriz dos 4 Perfis", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUsuarioStatusRef.current = "active";
    mockEstabRef.current = { ...BASE_ESTAB };
    mockAuthUserRef.current = {
      id: "estab-owner-1",
      email: "estabelecimento.pizzas@ubt.com.br",
    };
    mockRpc.mockImplementation(async (fnName: string, params?: any) => {
      if (fnName === "admin_list_establishment_collaborators") {
        return { data: [], error: null };
      }
      if (fnName === "admin_update_establishment") {
        const nextEst = {
          ...mockEstabRef.current,
          ...(params?.p_patch || {}),
        };
        mockEstabRef.current = nextEst;
        return { data: nextEst, error: null };
      }
      if (fnName === "establishment_set_open_status") {
        return {
          data: { aberto_para_pedidos: Boolean(params?.p_aberto) },
          error: null,
        };
      }
      return { data: null, error: null };
    });
  });

  it("1. Pós-login e AdminRoute garantem entrada 100% mobile-first em /app/estabelecimento/:id/home e bloqueiam tabela desktop para contas de Estabelecimento", async () => {
    const gestorCtx = makeEstabCtx("gestao");
    const colabCtx = makeEstabCtx("colaborador");
    const assocCtx: AccessContextData = {
      user_id: "assoc-1",
      email: "cocoeciacooperativa@gmail.com",
      nome: "Cooperativa Côco & Cia",
      is_cnpj: true,
      global_role: "usuario",
      has_admin_access: true,
      has_app_access: false,
      memberships: [
        {
          membership_id: "am-1",
          associacao_id: "assoc-coco-1",
          associacao_nome: "Côco & Cia",
          categoria: "coleta_seletiva",
          role: "gestao",
        },
      ],
      establishment_memberships: [],
    };
    const superAdminCtx: AccessContextData = {
      user_id: "sa-1",
      email: "fepasantander@gmail.com",
      nome: "Super Admin",
      is_cnpj: false,
      global_role: "super_admin",
      has_admin_access: true,
      has_app_access: true,
      memberships: [],
      establishment_memberships: [],
    };

    // Pós-login: Estabelecimento (qualquer cargo) SEMPRE cai em /app/estabelecimento/:id/home
    expect(resolveEstablishmentAppHomeRoute(gestorCtx)).toBe("/app/estabelecimento/estab-pizza-1/home");
    expect(resolvePostLoginDestination(gestorCtx, { preLaunchMode: true })).toBe(
      "/app/estabelecimento/estab-pizza-1/home",
    );
    expect(resolvePostLoginDestination(colabCtx, { preLaunchMode: true })).toBe(
      "/app/estabelecimento/estab-pizza-1/home",
    );
    expect(resolveEstablishmentMobileAdminRoute(gestorCtx)).toBe(
      "/app/estabelecimento/estab-pizza-1/admin",
    );
    expect(resolveEstablishmentMobileAdminRoute(colabCtx)).toBe(
      "/app/estabelecimento/estab-pizza-1/home",
    );

    // Associação (Côco & Cia) e Super Admin preservam seus fluxos intactos
    expect(resolvePostLoginDestination(assocCtx, { preLaunchMode: true })).toBe("/admin/coco");
    expect(resolvePostLoginDestination(superAdminCtx, { preLaunchMode: false })).toBe("/app/home");

    // AdminRoute: conta de estabelecimento 'gestao' tentando /admin/estabelecimentos -> redirecionada para /app/estabelecimento/:id/admin
    mockAccessCtxRef.current = gestorCtx;
    const r1 = render(
      <MemoryRouter initialEntries={["/admin/estabelecimentos"]}>
        <Routes>
          <Route
            path="/admin/estabelecimentos"
            element={
              <AdminRoute>
                <div data-testid="desktop-admin-table">Tabela Desktop</div>
              </AdminRoute>
            }
          />
          <Route path="/app/estabelecimento/:id/admin" element={<LocationProbe />} />
          <Route path="/app/estabelecimento/:id/home" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByTestId("current-location")).toHaveTextContent(
        "/app/estabelecimento/estab-pizza-1/admin",
      );
    });
    expect(screen.queryByTestId("desktop-admin-table")).toBeNull();
    r1.unmount();

    // AdminRoute: conta de estabelecimento 'colaborador' tentando /admin/estabelecimentos -> redirecionada para /app/estabelecimento/:id/home
    mockAccessCtxRef.current = colabCtx;
    const r2 = render(
      <MemoryRouter initialEntries={["/admin/estabelecimentos"]}>
        <Routes>
          <Route
            path="/admin/estabelecimentos"
            element={
              <AdminRoute>
                <div data-testid="desktop-admin-table">Tabela Desktop</div>
              </AdminRoute>
            }
          />
          <Route path="/app/estabelecimento/:id/home" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByTestId("current-location")).toHaveTextContent(
        "/app/estabelecimento/estab-pizza-1/home",
      );
    });
    r2.unmount();

    // AdminRoute: Super Admin mantém acesso integral ao desktop /admin/estabelecimentos
    mockAccessCtxRef.current = superAdminCtx;
    mockAuthUserRef.current = { id: "sa-1", email: "fepasantander@gmail.com" };
    render(
      <MemoryRouter initialEntries={["/admin/estabelecimentos"]}>
        <Routes>
          <Route
            path="/admin/estabelecimentos"
            element={
              <AdminRoute>
                <div data-testid="desktop-admin-table">Tabela Desktop Super Admin</div>
              </AdminRoute>
            }
          />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByTestId("desktop-admin-table")).toBeInTheDocument();
  });

  it("2. EstabelecimentoBottomNav liga aba Admin a /app/estabelecimento/:id/admin e EstabelecimentoAdminMobilePage renderiza 100% mobile-first", async () => {
    const gestorCtx = makeEstabCtx("gestao");
    const colabCtx = makeEstabCtx("colaborador");
    const prestadorCtx = makeEstabCtx("prestador");

    // BottomNav para gestao -> 4 abas e link mobile /app/estabelecimento/:id/admin
    const navGestor = render(
      <MemoryRouter initialEntries={["/app/estabelecimento/estab-pizza-1/home"]}>
        <EstabelecimentoBottomNav estabelecimentoId="estab-pizza-1" accessContextOverride={gestorCtx} />
      </MemoryRouter>,
    );
    const adminLink = screen.getByTestId("estab-bottom-nav-admin");
    expect(adminLink.getAttribute("href")).toBe("/app/estabelecimento/estab-pizza-1/admin");
    navGestor.unmount();

    // BottomNav para prestador -> 3 abas (sem Admin)
    const navPrestador = render(
      <MemoryRouter initialEntries={["/app/estabelecimento/estab-pizza-1/home"]}>
        <EstabelecimentoBottomNav estabelecimentoId="estab-pizza-1" accessContextOverride={prestadorCtx} />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("estab-bottom-nav-home")).toBeInTheDocument();
    expect(screen.getByTestId("estab-bottom-nav-gerenciar")).toBeInTheDocument();
    expect(screen.getByTestId("estab-bottom-nav-cardapio")).toBeInTheDocument();
    expect(screen.queryByTestId("estab-bottom-nav-admin")).toBeNull();
    navPrestador.unmount();

    // EstabelecimentoAdminMobilePage para gestao -> sem "Voltar para Estabelecimentos", com "Sair da conta" e 4 abas
    const mobileAdmin = render(
      <MemoryRouter initialEntries={["/app/estabelecimento/estab-pizza-1/admin"]}>
        <Routes>
          <Route
            path="/app/estabelecimento/:id/admin"
            element={<EstabelecimentoAdminMobilePage accessContextOverride={gestorCtx} />}
          />
        </Routes>
      </MemoryRouter>,
    );
    await screen.findByTestId("estab-mobile-logout-btn");
    expect(screen.queryByText(/Voltar para Estabelecimentos/i)).toBeNull();
    expect(screen.getByTestId("estab-tab-dados")).toBeInTheDocument();
    expect(screen.getByTestId("estab-tab-colaboradores")).toBeInTheDocument();
    expect(screen.getByTestId("estab-tab-dashboard")).toBeInTheDocument();
    expect(screen.getByTestId("estab-tab-marketing")).toBeInTheDocument();
    expect(screen.getByTestId("estab-payment-chave-pix-input")).toBeInTheDocument();
    expect(screen.getByTestId("establishment-password-section")).toBeInTheDocument();
    mobileAdmin.unmount();

    // EstabelecimentoAdminMobilePage para colaborador -> redireciona para /app/estabelecimento/:id/home
    render(
      <MemoryRouter initialEntries={["/app/estabelecimento/estab-pizza-1/admin"]}>
        <Routes>
          <Route
            path="/app/estabelecimento/:id/admin"
            element={<EstabelecimentoAdminMobilePage accessContextOverride={colabCtx} />}
          />
          <Route path="/app/estabelecimento/:id/home" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByTestId("current-location")).toHaveTextContent(
      "/app/estabelecimento/estab-pizza-1/home",
    );
  });

  it("3. Matriz dos 4 perfis em Home e Gerenciar: gestao, gerencia, colaborador e prestador", async () => {
    // A) gestao na Home -> badge Gestor, toggle aberto interativo, Ganhos do dia visível e 3 abas na ordem exata
    const gestorHome = render(
      <MemoryRouter initialEntries={["/app/estabelecimento/estab-pizza-1/home"]}>
        <Routes>
          <Route
            path="/app/estabelecimento/:id/home"
            element={<EstabelecimentoHomePage accessContextOverride={makeEstabCtx("gestao")} />}
          />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByTestId("estab-home-role-badge")).toHaveTextContent("Gestor");
    expect(screen.getByTestId("estab-open-toggle-switch")).toBeInTheDocument();
    expect(screen.getByTestId("estab-daily-earnings-card")).toBeInTheDocument();
    expect(screen.queryByTestId("estab-home-logout-btn")).toBeNull();
    const tabsContainer = screen.getByTestId("estab-orders-tablist");
    const tabButtons = Array.from(tabsContainer.querySelectorAll("button")).map((b) =>
      b.textContent?.trim(),
    );
    expect(tabButtons[0]).toMatch(/Pedidos na fila/i);
    expect(tabButtons[1]).toMatch(/Pedidos em entrega/i);
    expect(tabButtons[2]).toMatch(/Pedidos finalizados/i);
    gestorHome.unmount();

    // B) colaborador na Home -> badge Colaborador, botão Sair no header, SEM Ganhos do dia, SEM toggle interativo
    const colabHome = render(
      <MemoryRouter initialEntries={["/app/estabelecimento/estab-pizza-1/home"]}>
        <Routes>
          <Route
            path="/app/estabelecimento/:id/home"
            element={<EstabelecimentoHomePage accessContextOverride={makeEstabCtx("colaborador")} />}
          />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByTestId("estab-home-role-badge")).toHaveTextContent("Colaborador");
    expect(screen.getByTestId("estab-home-logout-btn")).toBeInTheDocument();
    expect(screen.queryByTestId("estab-daily-earnings-card")).toBeNull();
    expect(screen.queryByTestId("estab-open-toggle-switch")).toBeNull();
    expect(screen.getByTestId("estab-open-readonly-pill")).toBeInTheDocument();
    colabHome.unmount();

    // C) prestador em Gerenciar -> resumo simples do turno + Sair da conta, SEM seção financeira
    const prestadorGer = render(
      <MemoryRouter initialEntries={["/app/estabelecimento/estab-pizza-1/gerenciar"]}>
        <Routes>
          <Route
            path="/app/estabelecimento/:id/gerenciar"
            element={<EstabelecimentoGerenciarPage accessContextOverride={makeEstabCtx("prestador")} />}
          />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByTestId("estab-gerenciar-prestador-summary")).toBeInTheDocument();
    expect(screen.getByTestId("estab-gerenciar-logout-btn")).toBeInTheDocument();
    expect(screen.queryByTestId("estab-gerenciar-payment-section")).toBeNull();
    prestadorGer.unmount();

    // D) gerencia em Gerenciar -> Dados de Pagamento somente leitura
    const gerenciaGer = render(
      <MemoryRouter initialEntries={["/app/estabelecimento/estab-pizza-1/gerenciar"]}>
        <Routes>
          <Route
            path="/app/estabelecimento/:id/gerenciar"
            element={<EstabelecimentoGerenciarPage accessContextOverride={makeEstabCtx("gerencia")} />}
          />
        </Routes>
      </MemoryRouter>,
    );
    await screen.findByTestId("estab-gerenciar-payment-section");
    expect(screen.getByTestId("estab-gerenciar-payment-readonly-badge")).toBeInTheDocument();
    expect(screen.queryByTestId("estab-gerenciar-save-payment-btn")).toBeNull();
    gerenciaGer.unmount();
  });

  it("4. Cardápio exibe seletor Pizzas/Adegas quando categoria_principal='outro' e respeita stock_only (colaborador) e read_only (prestador)", async () => {
    // A) categoria_principal = 'outro' -> seletor de segmento para gestao chama admin_update_establishment
    mockEstabRef.current = { ...BASE_ESTAB, categoria_principal: "outro" };
    const pickerRender = render(
      <MemoryRouter initialEntries={["/app/estabelecimento/estab-pizza-1/cardapio"]}>
        <Routes>
          <Route
            path="/app/estabelecimento/:id/cardapio"
            element={<EstabelecimentoCardapioPage accessContextOverride={makeEstabCtx("gestao")} />}
          />
        </Routes>
      </MemoryRouter>,
    );
    await screen.findByTestId("estab-cardapio-segment-picker");
    expect(screen.getByTestId("estab-select-segment-pizzas")).toHaveTextContent(
      "Pizzas (57 itens padrão)",
    );
    expect(screen.getByTestId("estab-select-segment-adegas")).toHaveTextContent(
      "Adegas (122 itens padrão)",
    );

    fireEvent.click(screen.getByTestId("estab-select-segment-pizzas"));
    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("admin_update_establishment", {
        p_estabelecimento_id: "estab-pizza-1",
        p_patch: { categoria_principal: "pizzas" },
      });
    });
    pickerRender.unmount();

    // B) colaborador em Cardápio de Pizzas -> stock_only (toggle de disponibilidade presente, sem Novo Sabor / Resetar / input de preço)
    mockEstabRef.current = { ...BASE_ESTAB, categoria_principal: "pizzas" };
    const colabMenu = render(
      <MemoryRouter initialEntries={["/app/estabelecimento/estab-pizza-1/cardapio"]}>
        <Routes>
          <Route
            path="/app/estabelecimento/:id/cardapio"
            element={
              <EstabelecimentoCardapioPage accessContextOverride={makeEstabCtx("colaborador")} />
            }
          />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText("Mussarela Especial")).toBeInTheDocument();
    expect(screen.getByTestId("pizza-toggle-pizza-item-1")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Novo Sabor/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Resetar/i })).toBeNull();
    expect(screen.queryByTestId("pizza-price-input-pizza-item-1")).toBeNull();
    colabMenu.unmount();

    // C) prestador em Cardápio de Pizzas -> read_only (sem toggle de estoque, sem Novo Sabor, sem Resetar)
    render(
      <MemoryRouter initialEntries={["/app/estabelecimento/estab-pizza-1/cardapio"]}>
        <Routes>
          <Route
            path="/app/estabelecimento/:id/cardapio"
            element={<EstabelecimentoCardapioPage accessContextOverride={makeEstabCtx("prestador")} />}
          />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText("Mussarela Especial")).toBeInTheDocument();
    expect(screen.queryByTestId("pizza-toggle-pizza-item-1")).toBeNull();
    expect(screen.queryByRole("button", { name: /Novo Sabor/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Resetar/i })).toBeNull();
  });

  it("5. (v1.36.3) LgpdGuard elimina o loop /app/estabelecimento/:id/home <-> /app/pendente mesmo com usuarios.status='pending' e estabelecimentos.status='pending', exibe banner discreto + abas sem truncate e remove 'Visitante' de /app/pendente", async () => {
    const gestorCtx = makeEstabCtx("gestao");
    mockAccessCtxRef.current = gestorCtx;
    mockAuthUserRef.current = {
      id: gestorCtx.user_id,
      email: "estabelecimento.pizzas@ubt.com.br",
    };
    mockUsuarioStatusRef.current = "pending";
    mockEstabRef.current = { ...BASE_ESTAB, status: "pending" as const };

    const stabRender = render(
      <MemoryRouter initialEntries={["/app/estabelecimento/estab-pizza-1/home"]}>
        <Routes>
          <Route element={<LgpdGuard />}>
            <Route
              path="/app/estabelecimento/:id/home"
              element={
                <>
                  <LocationProbe />
                  <EstabelecimentoHomePage accessContextOverride={gestorCtx} />
                </>
              }
            />
            <Route path="/app/pendente" element={<LocationProbe />} />
          </Route>
          <Route path="/sou-fundador" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>,
    );

    // Permanece estável em /app/estabelecimento/estab-pizza-1/home (zero redirect para /app/pendente)
    await screen.findByTestId("estab-pending-status-banner");
    expect(screen.getByTestId("current-location")).toHaveTextContent(
      "/app/estabelecimento/estab-pizza-1/home",
    );
    expect(screen.getByTestId("estab-pending-status-banner")).toHaveTextContent(
      /Estabelecimento aguardando ativação pela UBT/i,
    );

    // As 3 abas não possuem 'truncate' para exibir título completo em 375px
    const tabFila = screen.getByTestId("estab-orders-tab-fila");
    const tabEntrega = screen.getByTestId("estab-orders-tab-entrega");
    const tabFinalizados = screen.getByTestId("estab-orders-tab-finalizados");
    expect(tabFila.innerHTML).not.toContain("truncate");
    expect(tabEntrega.innerHTML).not.toContain("truncate");
    expect(tabFinalizados.innerHTML).not.toContain("truncate");
    stabRender.unmount();

    // PendingApprovalPage nunca renderiza "Olá, Visitante!"
    mockAccessCtxRef.current = {
      ...gestorCtx,
      nome: "Visitante",
      establishment_memberships: [],
      is_cnpj: false,
    };
    const pendingRender = render(
      <MemoryRouter initialEntries={["/app/pendente"]}>
        <PendingApprovalPage />
      </MemoryRouter>,
    );
    const greeting = screen.getByTestId("pending-approval-greeting");
    expect(greeting.textContent).not.toMatch(/Visitante/i);
    expect(greeting.textContent).toMatch(/Olá!/i);
    pendingRender.unmount();
  });

  it("6. (v1.36.3) GlobalBottomNav renderiza EstabelecimentoBottomNav visível em /app/estabelecimento/:id/* fora da allowlist PF em PRE_LAUNCH_MODE=true, e mantém PF comum bloqueado fora de /app/*", async () => {
    // A) Conta PJ de estabelecimento fora da allowlist PF -> GlobalBottomNav renderiza EstabelecimentoBottomNav com 4 abas para gestao
    const gestorCtx = makeEstabCtx("gestao");
    mockAccessCtxRef.current = gestorCtx;
    mockAuthUserRef.current = {
      id: gestorCtx.user_id,
      email: "estabelecimento.pizzas@ubt.com.br",
    };

    const gNavGestor = render(
      <MemoryRouter initialEntries={["/app/estabelecimento/estab-pizza-1/home"]}>
        <GlobalBottomNav accessContextOverride={gestorCtx} />
      </MemoryRouter>,
    );
    const navEl = screen.getByTestId("estabelecimento-bottom-nav");
    expect(navEl).toBeInTheDocument();
    expect(navEl.className).toContain("fixed");
    expect(navEl.className).toContain("bottom-0");
    expect(navEl.className).toContain("z-[1500]");
    expect(screen.getByTestId("estab-bottom-nav-home")).toBeInTheDocument();
    expect(screen.getByTestId("estab-bottom-nav-gerenciar")).toBeInTheDocument();
    expect(screen.getByTestId("estab-bottom-nav-cardapio")).toBeInTheDocument();
    expect(screen.getByTestId("estab-bottom-nav-admin")).toBeInTheDocument();
    gNavGestor.unmount();

    // B) Colaborador em /app/estabelecimento/:id/home -> 3 abas (Admin oculto)
    const colabCtx = makeEstabCtx("colaborador");
    mockAccessCtxRef.current = colabCtx;
    const gNavColab = render(
      <MemoryRouter initialEntries={["/app/estabelecimento/estab-pizza-1/home"]}>
        <GlobalBottomNav accessContextOverride={colabCtx} />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("estabelecimento-bottom-nav")).toBeInTheDocument();
    expect(screen.queryByTestId("estab-bottom-nav-admin")).toBeNull();
    gNavColab.unmount();

    // C) PF comum sem vínculo de estabelecimento continua bloqueado em PRE_LAUNCH_MODE = true (LgpdGuard -> /sou-fundador e GlobalBottomNav -> null)
    const pfComumCtx: AccessContextData = {
      user_id: "pf-comum-1",
      email: "cidadao.comum@gmail.com",
      nome: "Cidadão Comum",
      tipo_pessoa: "PF",
      is_cnpj: false,
      global_role: "usuario",
      has_admin_access: false,
      has_app_access: true,
      memberships: [],
      establishment_memberships: [],
      pending_unlink_requests: [],
    };
    mockAccessCtxRef.current = pfComumCtx;
    mockAuthUserRef.current = { id: "pf-comum-1", email: "cidadao.comum@gmail.com" };

    const gNavPf = render(
      <MemoryRouter initialEntries={["/app/home"]}>
        <GlobalBottomNav accessContextOverride={pfComumCtx} />
      </MemoryRouter>,
    );
    expect(screen.queryByTestId("estabelecimento-bottom-nav")).toBeNull();
    expect(gNavPf.container.firstChild).toBeNull();
    gNavPf.unmount();

    render(
      <MemoryRouter initialEntries={["/app/home"]}>
        <Routes>
          <Route element={<LgpdGuard />}>
            <Route path="/app/home" element={<div data-testid="pf-app-home">App Home</div>} />
          </Route>
          <Route path="/sou-fundador" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByTestId("current-location")).toHaveTextContent("/sou-fundador");
    expect(screen.queryByTestId("pf-app-home")).toBeNull();
  });
});
