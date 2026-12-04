import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  rpc: vi.fn(),
  from: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getUser: mocks.getUser,
      signOut: vi.fn().mockResolvedValue({}),
    },
    rpc: mocks.rpc,
    from: mocks.from,
  },
}));

vi.mock("@/services/AnalyticsService", () => ({ trackEvent: vi.fn() }));
vi.mock("@/services/LoggingService", () => ({ logSystem: vi.fn() }));

import { AdminLayout } from "@/layouts/AdminLayout";
import AdminAmbulantesDashboardPage from "@/pages/admin/AdminAmbulantesDashboardPage";
import AdminAmbulantesAssociacaoPage from "@/pages/admin/AdminAmbulantesAssociacaoPage";
import AdminKycListPage from "@/pages/admin/AdminKycListPage";
import AdminKycDetailPage from "@/pages/admin/AdminKycDetailPage";
import AdminFinanceiroPage from "@/pages/admin/AdminFinanceiroPage";
import { AdminToastProvider } from "@/components/admin/AdminToast";

function buildChain(result: { data?: any; error?: any; count?: number | null }) {
  const promise = Promise.resolve({
    data: result.data ?? null,
    error: result.error ?? null,
    count: result.count ?? null,
  });
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    gte: () => chain,
    order: () => chain,
    limit: () => chain,
    insert: vi.fn(() => chain),
    update: vi.fn(() => chain),
    single: () => promise,
    maybeSingle: () => promise,
    then: (resolve: any, reject: any) => promise.then(resolve, reject),
  };
  return chain;
}

describe("Módulo Admin da Vertical Ambulantes (Fase 3 — v1.10.2)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("1. AdminLayout: Superadmin vê grupo Ambulantes completo (Dashboard, Produtos & Catálogo, Associação)", async () => {
    mocks.getUser.mockResolvedValue({
      data: { user: { id: "super-1", email: "ubt.servicos@gmail.com" } },
    });
    mocks.from.mockImplementation(() => buildChain({ data: null }));

    render(
      <MemoryRouter initialEntries={["/admin/ambulantes/dashboard"]}>
        <AdminLayout>
          <div>Conteúdo Ambulantes</div>
        </AdminLayout>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Ambulantes")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText("Ambulantes"));
    await waitFor(() => {
      expect(screen.getByText("Produtos & Catálogo")).toBeInTheDocument();
    });
    expect(screen.getAllByText("Dashboard").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Associação").length).toBeGreaterThan(0);
  });

  it("2. Isolamento RBAC de 3 categorias: gestor Associação Ambulantes vê só Dashboard/Associação; Mototáxi e Carros não veem Ambulantes", async () => {
    // 2A: Gestor de Associação Ambulantes
    mocks.getUser.mockResolvedValue({
      data: { user: { id: "assoc-amb-1", email: "orla@assoc.ubt" } },
    });
    mocks.from.mockImplementation((table: string) => {
      if (table === "profiles") {
        return buildChain({ data: { role: "associacao", name: "Gestor Orla" } });
      }
      return buildChain({ data: null });
    });
    mocks.rpc.mockImplementation((fn: string) => {
      if (fn === "get_my_association_scope") {
        return Promise.resolve({
          data: {
            caller_role: "associacao",
            associacao_id: "assoc-amb-id",
            associacao_categoria: "ambulante",
          },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={["/admin/ambulantes/dashboard"]}>
        <AdminLayout>
          <div>Área Associação Ambulantes</div>
        </AdminLayout>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Ambulantes")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText("Ambulantes"));
    await waitFor(() => {
      expect(screen.getByText("Dashboard")).toBeInTheDocument();
      expect(screen.getByText("Produtos & Catálogo")).toBeInTheDocument();
      expect(screen.getByText("Associação")).toBeInTheDocument();
    });

    // Must NOT see Mototaxistas or Carros (isolamento estrito de categoria)
    expect(screen.queryByText("Mototaxistas")).not.toBeInTheDocument();
    expect(screen.queryByText("Carros")).not.toBeInTheDocument();

    unmount();

    // 2B: Gestor de Associação Mototáxi must NOT see Ambulantes
    mocks.rpc.mockImplementation((fn: string) => {
      if (fn === "get_my_association_scope") {
        return Promise.resolve({
          data: {
            caller_role: "associacao",
            associacao_id: "assoc-moto-id",
            associacao_categoria: "mototaxi",
          },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    const { unmount: unmountMoto } = render(
      <MemoryRouter initialEntries={["/admin/mototaxistas/dashboard"]}>
        <AdminLayout>
          <div>Área Mototáxi</div>
        </AdminLayout>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Mototaxistas")).toBeInTheDocument();
    });
    expect(screen.queryByText("Ambulantes")).not.toBeInTheDocument();
    expect(screen.queryByText("Carros")).not.toBeInTheDocument();
    unmountMoto();

    // 2C: Gestor de Associação Carros must NOT see Ambulantes
    mocks.rpc.mockImplementation((fn: string) => {
      if (fn === "get_my_association_scope") {
        return Promise.resolve({
          data: {
            caller_role: "associacao",
            associacao_id: "assoc-car-id",
            associacao_categoria: "carro",
          },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    render(
      <MemoryRouter initialEntries={["/admin/carros"]}>
        <AdminLayout>
          <div>Área Carros</div>
        </AdminLayout>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Carros")).toBeInTheDocument();
    });
    expect(screen.queryByText("Ambulantes")).not.toBeInTheDocument();
    expect(screen.queryByText("Mototaxistas")).not.toBeInTheDocument();
  });

  it("3. AdminAmbulantesDashboardPage renderiza KPIs reais, praias, top produtos e alertas de estoque zerado sem mocks", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: null });
    mocks.from.mockImplementation((table: string) => {
      if (table === "pedidos") {
        return buildChain({
          data: [
            { id: "p-1", prestador_id: "v-1", status: "paid", total: 60, created_at: new Date().toISOString() },
            { id: "p-2", prestador_id: "v-1", status: "preparing", total: 25, created_at: new Date().toISOString() },
          ],
        });
      }
      if (table === "pagamentos_split") {
        return buildChain({
          data: [
            {
              id: "sp-1",
              service_id: "p-1",
              provider_id: "v-1",
              service_type: "ambulante",
              total_amount: 60,
              provider_amount: 54,
              status: "approved",
              created_at: new Date().toISOString(),
            },
          ],
        });
      }
      if (table === "prestador_ambulante") {
        return buildChain({
          data: [
            {
              user_id: "v-1",
              nome_comercial: "Barraca Caiçara",
              kyc_status: "approved",
              praia_referencia: "Praia do Lázaro",
              is_online: true,
            },
          ],
        });
      }
      if (table === "ambulante_sessions") {
        return buildChain({
          data: [
            { id: "s-1", prestador_id: "v-1", is_online: true, praia_referencia: "Praia do Lázaro" },
          ],
        });
      }
      if (table === "estoque_ambulante") {
        return buildChain({
          data: [
            { id: "est-1", id_ambulante: "v-1", id_produto_padrao: "prod-1", quantidade: 0, disponivel: true },
          ],
        });
      }
      if (table === "produtos_padrao") {
        return buildChain({
          data: [{ id: "prod-1", nome_produto: "Água de Coco Gelada" }],
        });
      }
      if (table === "pedido_itens") {
        return buildChain({
          data: [{ id: "it-1", pedido_id: "p-1", produto_id: "prod-1", nome: "Água de Coco Gelada", qty: 5, subtotal: 60 }],
        });
      }
      if (table === "ambulante_avaliacoes") {
        return buildChain({ data: [] });
      }
      return buildChain({ data: [] });
    });

    render(<AdminAmbulantesDashboardPage />);

    await waitFor(() => {
      expect(screen.getByText("Praia do Lázaro")).toBeInTheDocument();
    });
    expect(screen.getAllByText(/60,00/).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/54,00/)).toBeInTheDocument();
    expect(screen.getByText("Sem avaliações")).toBeInTheDocument();
    expect(screen.queryByText("5.0 ★")).not.toBeInTheDocument();
    expect(screen.getAllByText("Água de Coco Gelada").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/Barraca Caiçara · Praia do Lázaro/)).toBeInTheDocument();
  });

  it("4. AdminAmbulantesAssociacaoPage: Superadmin vê dropdown+coluna Associação; Associação usa praias_atuacao e modelos rápidos da orla", async () => {
    const overviewSuper = {
      caller_role: "super_admin",
      caller_associacao_id: null,
      associacoes: [
        {
          id: "assoc-1",
          cnpj: "12.345.678/0001-90",
          nome: "Associação Orla Sul",
          endereco_sede: "Av. da Praia, 100",
          presidente_nome: "Carlos Praia",
          presidente_cpf: "111.222.333-44",
          email_oficial: "orlasul@ubt.app",
          telefone_responsavel: "12999990000",
          praias_atuacao: ["Praia Grande", "Toninhas"],
          categoria: "ambulante",
          total_ambulantes: 1,
        },
      ],
      ambulantes: [
        {
          id: "amb-1",
          nome: "Barraca do Zé",
          email: "ze@ubt.app",
          telefone: "12988887777",
          status: "ativo",
          associacao_id: "assoc-1",
          associacao_nome: "Associação Orla Sul",
          data_filiacao: "2026-05-10T12:00:00Z",
          praia_referencia: "Praia Grande",
          possui_alvara: true,
          alvara_verificado: true,
          kyc_status: "approved",
          is_online: true,
          total_itens_estoque: 8,
        },
      ],
      mensagens_recentes: [],
    };

    mocks.from.mockImplementation(() => buildChain({ data: [] }));
    mocks.rpc.mockImplementation((fn: string) => {
      if (fn === "admin_get_ambulante_associacao_overview") {
        return Promise.resolve({ data: overviewSuper, error: null });
      }
      if (fn === "admin_send_ambulante_associacao_mass_message") {
        return Promise.resolve({ data: { id: "msg-1", total_destinatarios: 1 }, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    });

    render(
      <AdminToastProvider>
        <AdminAmbulantesAssociacaoPage />
      </AdminToastProvider>,
    );

    await waitFor(() => {
      expect(screen.getByLabelText("Filtrar Associação")).toBeInTheDocument();
      expect(screen.getByText("Barraca do Zé")).toBeInTheDocument();
    });
    // Consolidated view shows Associação column
    expect(screen.getByText("Associação Orla Sul")).toBeInTheDocument();
    expect(screen.getByText("Verificado")).toBeInTheDocument();
    expect(screen.getByText("WhatsApp")).toBeInTheDocument();

    // Filter to specific association to see praias_atuacao chips
    fireEvent.change(screen.getByLabelText("Filtrar Associação"), {
      target: { value: "assoc-1" },
    });

    await waitFor(() => {
      expect(screen.getByText("Toninhas")).toBeInTheDocument();
    });

    // Open mass message modal and apply 1-click beachfront template
    fireEvent.click(screen.getByRole("button", { name: /Enviar Mensagem em Massa/i }));
    fireEvent.click(screen.getByRole("button", { name: "Aviso de Clima / Ressaca" }));
    fireEvent.click(screen.getByRole("button", { name: /Disparar Comunicado/i }));

    await waitFor(() => {
      expect(mocks.rpc).toHaveBeenCalledWith(
        "admin_send_ambulante_associacao_mass_message",
        expect.objectContaining({
          p_associacao_id: "assoc-1",
          p_titulo: "Aviso de Clima / Ressaca na Orla",
        }),
      );
    });
  });

  it("5. Telas transversais: KYC reconhece prestador_ambulante com alvara_verificado e Financeiro mapeia service_type='ambulante'", async () => {
    const ambUpdateSpy = vi.fn(() => buildChain({ data: null }));

    mocks.getUser.mockResolvedValue({ data: { user: { id: "admin-1" } } });
    mocks.rpc.mockImplementation((fn: string) => {
      if (fn === "admin_list_financial_transactions") {
        return Promise.resolve({
          data: [
            {
              id: "tx-amb-fin-1",
              service_type: "ambulante",
              service_id: "ped-99887766",
              total_amount: 40,
              provider_amount: 36,
              ubt_amount: 3,
              status: "approved",
              payment_method: "pix",
              created_at: new Date().toISOString(),
            },
          ],
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    mocks.from.mockImplementation((table: string) => {
      if (table === "prestador_ambulante") {
        const ch = buildChain({
          data: {
            user_id: "amb-kyc-1",
            nome_comercial: "Quiosque do Mar",
            cpf: "12345678909",
            telefone: "12999991111",
            chave_pix: "12345678909",
            praia_referencia: "Itaguá",
            delivery_fee: 3,
            modalidades: ["entrega", "retirada"],
            rg_cnh_frente_url: "https://cdn/frente.jpg",
            rg_cnh_verso_url: "https://cdn/verso.jpg",
            selfie_url: "https://cdn/selfie.jpg",
            possui_alvara: true,
            alvara_numero: "PMU-2026/001",
            alvara_verificado: false,
            kyc_status: "pending",
            created_at: new Date().toISOString(),
          },
        });
        // For list page `.eq("kyc_status", "pending").order(...)`, return array
        ch.order = () =>
          Promise.resolve({
            data: [
              {
                user_id: "amb-kyc-1",
                nome_comercial: "Quiosque do Mar",
                kyc_status: "pending",
                praia_referencia: "Itaguá",
                created_at: new Date().toISOString(),
              },
            ],
            error: null,
          });
        ch.update = ambUpdateSpy;
        return ch;
      }
      if (table === "usuarios") {
        const userRow = {
          id: "amb-kyc-1",
          nome: "Maria da Orla",
          email: "maria@ubt.app",
          role: "tomador",
          created_at: new Date().toISOString(),
        };
        const ch = buildChain({ data: [userRow] });
        ch.maybeSingle = () => Promise.resolve({ data: userRow, error: null });
        ch.single = () => Promise.resolve({ data: userRow, error: null });
        return ch;
      }
      return buildChain({ data: [] });
    });

    // 5A: KYC List recognizes Ambulantes candidate
    const { unmount: unmountList } = render(
      <AdminToastProvider>
        <MemoryRouter initialEntries={["/admin/kyc-pendentes"]}>
          <AdminKycListPage />
        </MemoryRouter>
      </AdminToastProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("Quiosque do Mar")).toBeInTheDocument();
    });
    expect(screen.getByRole("option", { name: "Ambulantes" })).toBeInTheDocument();
    unmountList();

    // 5B: KYC Detail displays non-blocking badges + Alvará Verificado toggle
    const { unmount: unmountDetail } = render(
      <AdminToastProvider>
        <MemoryRouter initialEntries={["/admin/kyc/amb-kyc-1?vertical=ambulante"]}>
          <Routes>
            <Route path="/admin/kyc/:id" element={<AdminKycDetailPage />} />
            <Route path="/admin/kyc-pendentes" element={<div>Lista KYC</div>} />
          </Routes>
        </MemoryRouter>
      </AdminToastProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Selos de Confiança & Estrutura \(Ambulantes\)/i)).toBeInTheDocument();
    });
    const alvaraCheckbox = screen.getByLabelText("Alvará Verificado") as HTMLInputElement;
    expect(alvaraCheckbox.checked).toBe(false);
    fireEvent.click(alvaraCheckbox);
    expect(alvaraCheckbox.checked).toBe(true);
    unmountDetail();

    // 5C: Financeiro maps service_type='ambulante'
    render(
      <AdminToastProvider>
        <MemoryRouter initialEntries={["/admin/financeiro"]}>
          <AdminFinanceiroPage />
        </MemoryRouter>
      </AdminToastProvider>,
    );

    await waitFor(() => {
      expect(screen.getAllByText(/Ambulante/i).length).toBeGreaterThan(0);
    });
  });
});
