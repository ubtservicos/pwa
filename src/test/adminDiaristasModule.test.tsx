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
import AdminDiaristasDashboardPage from "@/pages/admin/AdminDiaristasDashboardPage";
import AdminDiaristasAssociacaoPage from "@/pages/admin/AdminDiaristasAssociacaoPage";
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

describe("Módulo Admin da Vertical Diaristas (Fase 3 — v1.11.2)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("1. AdminLayout: Superadmin vê grupo Diaristas completo (Dashboard, Materiais & Kit, Associação)", async () => {
    mocks.getUser.mockResolvedValue({
      data: { user: { id: "super-1", email: "ubt.servicos@gmail.com" } },
    });
    mocks.from.mockImplementation(() => buildChain({ data: null }));

    render(
      <MemoryRouter initialEntries={["/admin/diaristas/dashboard"]}>
        <AdminLayout>
          <div>Conteúdo Diaristas</div>
        </AdminLayout>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Diaristas")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText("Diaristas"));
    await waitFor(() => {
      expect(screen.getByText("Materiais & Kit")).toBeInTheDocument();
    });
    expect(screen.getAllByText("Dashboard").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Associação").length).toBeGreaterThan(0);
  });

  it("2. Isolamento RBAC de 4 categorias: gestor Associação Diaristas vê só Dashboard/Associação; Mototáxi, Carros e Ambulantes não veem Diaristas", async () => {
    // 2A: Gestor de Associação Diaristas
    mocks.getUser.mockResolvedValue({
      data: { user: { id: "assoc-dia-1", email: "diaristas@assoc.ubt" } },
    });
    mocks.from.mockImplementation((table: string) => {
      if (table === "profiles") {
        return buildChain({ data: { role: "associacao", name: "Gestora Diaristas" } });
      }
      return buildChain({ data: null });
    });
    mocks.rpc.mockImplementation((fn: string) => {
      if (fn === "get_my_association_scope") {
        return Promise.resolve({
          data: {
            caller_role: "associacao",
            associacao_id: "assoc-dia-id",
            associacao_categoria: "diarista",
          },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={["/admin/diaristas/dashboard"]}>
        <AdminLayout>
          <div>Área Associação Diaristas</div>
        </AdminLayout>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Diaristas")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText("Diaristas"));
    await waitFor(() => {
      expect(screen.getByText("Dashboard")).toBeInTheDocument();
      expect(screen.getByText("Materiais & Kit")).toBeInTheDocument();
      expect(screen.getByText("Associação")).toBeInTheDocument();
    });

    // Must NOT see Mototaxistas, Carros, or Ambulantes (isolamento estrito de categoria)
    expect(screen.queryByText("Mototaxistas")).not.toBeInTheDocument();
    expect(screen.queryByText("Carros")).not.toBeInTheDocument();
    expect(screen.queryByText("Ambulantes")).not.toBeInTheDocument();

    unmount();

    // 2B: Gestor de Associação Mototáxi must NOT see Diaristas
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
    expect(screen.queryByText("Diaristas")).not.toBeInTheDocument();
    expect(screen.queryByText("Ambulantes")).not.toBeInTheDocument();
    expect(screen.queryByText("Carros")).not.toBeInTheDocument();
    unmountMoto();

    // 2C: Gestor de Associação Carros must NOT see Diaristas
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

    const { unmount: unmountCarro } = render(
      <MemoryRouter initialEntries={["/admin/carros"]}>
        <AdminLayout>
          <div>Área Carros</div>
        </AdminLayout>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Carros")).toBeInTheDocument();
    });
    expect(screen.queryByText("Diaristas")).not.toBeInTheDocument();
    expect(screen.queryByText("Ambulantes")).not.toBeInTheDocument();
    expect(screen.queryByText("Mototaxistas")).not.toBeInTheDocument();
    unmountCarro();

    // 2D: Gestor de Associação Ambulantes must NOT see Diaristas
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

    render(
      <MemoryRouter initialEntries={["/admin/ambulantes/dashboard"]}>
        <AdminLayout>
          <div>Área Ambulantes</div>
        </AdminLayout>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Ambulantes")).toBeInTheDocument();
    });
    expect(screen.queryByText("Diaristas")).not.toBeInTheDocument();
    expect(screen.queryByText("Carros")).not.toBeInTheDocument();
    expect(screen.queryByText("Mototaxistas")).not.toBeInTheDocument();
  });

  it("3. AdminDiaristasDashboardPage renderiza KPIs reais, status pending_confirm, bairros reais e 'Sem avaliações' sem mocks", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: null });
    mocks.from.mockImplementation((table: string) => {
      if (table === "diarista_agendamentos") {
        return buildChain({
          data: [
            {
              id: "ag-1",
              diarista_id: "d-1",
              tomador_id: "t-1",
              status: "paid",
              valor_total: 250,
              local: "Itaguá — Rua das Palmeiras, 45",
              created_at: new Date().toISOString(),
            },
            {
              id: "ag-2",
              diarista_id: "d-1",
              tomador_id: "t-2",
              status: "pending_confirm",
              valor_total: 180,
              local: "Perequê-Açu — Av. Marginal, 10",
              created_at: new Date().toISOString(),
            },
          ],
        });
      }
      if (table === "pagamentos_split") {
        return buildChain({
          data: [
            {
              id: "sp-d-1",
              service_id: "ag-1",
              provider_id: "d-1",
              service_type: "diarista",
              total_amount: 250,
              provider_amount: 225,
              status: "approved",
              created_at: new Date().toISOString(),
            },
          ],
        });
      }
      if (table === "diarista_perfis") {
        return buildChain({
          data: [
            {
              user_id: "d-1",
              kyc_status: "approved",
              is_online: true,
              bairros_atendimento: ["Itaguá", "Perequê-Açu"],
              antecedentes_verificado: true,
              total_servicos: 14,
            },
          ],
        });
      }
      if (table === "diarista_avaliacoes") {
        return buildChain({ data: [] });
      }
      return buildChain({ data: [] });
    });

    render(<AdminDiaristasDashboardPage />);

    await waitFor(() => {
      expect(screen.getByText("Itaguá")).toBeInTheDocument();
    });
    expect(screen.getAllByText(/250,00/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/225,00/)).toBeInTheDocument();
    expect(screen.getAllByText("Sem avaliações").length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText("5.0 ★")).not.toBeInTheDocument();
    expect(screen.getByText("Perequê-Açu")).toBeInTheDocument();
  });

  it("4. AdminDiaristasAssociacaoPage: Superadmin vê dropdown+coluna Associação; bairros_atuacao, selo antecedentes e modelos rápidos", async () => {
    const overviewSuper = {
      caller_role: "super_admin",
      caller_associacao_id: null,
      caller_associacao_categoria: null,
      associacoes: [
        {
          id: "assoc-dia-1",
          cnpj: "98.765.432/0001-10",
          nome: "Associação Diaristas Ubatuba",
          endereco_sede: "Rua Conceição, 200",
          presidente_nome: "Lúcia Almeida",
          presidente_cpf: "222.333.444-55",
          email_oficial: "diaristas@ubt.app",
          telefone_responsavel: "12991112222",
          bairros_atuacao: ["Centro", "Itaguá"],
          categoria: "diarista",
          total_diaristas: 1,
        },
      ],
      diaristas: [
        {
          id: "dia-1",
          nome: "Rosana Silva",
          email: "rosana@ubt.app",
          telefone: "12988886666",
          status: "ativo",
          associacao_id: "assoc-dia-1",
          associacao_nome: "Associação Diaristas Ubatuba",
          data_filiacao: "2026-06-15T12:00:00Z",
          bairros_atendimento: ["Centro", "Itaguá"],
          valor_por_m2: 3.5,
          possui_antecedentes: true,
          antecedentes_verificado: true,
          kyc_status: "approved",
          is_online: true,
          total_servicos: 22,
        },
      ],
      mensagens_recentes: [],
    };

    mocks.from.mockImplementation(() => buildChain({ data: [] }));
    mocks.rpc.mockImplementation((fn: string) => {
      if (fn === "admin_get_diarista_associacao_overview") {
        return Promise.resolve({ data: overviewSuper, error: null });
      }
      if (fn === "admin_send_diarista_associacao_mass_message") {
        return Promise.resolve({ data: { id: "msg-d-1", total_destinatarios: 1 }, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    });

    render(
      <AdminToastProvider>
        <AdminDiaristasAssociacaoPage />
      </AdminToastProvider>,
    );

    await waitFor(() => {
      expect(screen.getByLabelText("Filtrar Associação")).toBeInTheDocument();
      expect(screen.getByText("Rosana Silva")).toBeInTheDocument();
    });
    expect(screen.getByText("Associação Diaristas Ubatuba")).toBeInTheDocument();
    expect(screen.getByText("Antecedentes Verificados")).toBeInTheDocument();
    expect(screen.getByText("WhatsApp")).toBeInTheDocument();

    // Select specific association to view bairros_atuacao chips
    fireEvent.change(screen.getByLabelText("Filtrar Associação"), {
      target: { value: "assoc-dia-1" },
    });

    await waitFor(() => {
      expect(screen.getByText("Bairros de Atuação")).toBeInTheDocument();
    });

    // Open mass message modal and apply 1-click template
    fireEvent.click(screen.getByRole("button", { name: /Enviar Mensagem em Massa/i }));
    fireEvent.click(screen.getByRole("button", { name: "Tabela de Materiais / Referência" }));
    fireEvent.click(screen.getByRole("button", { name: /Disparar Comunicado/i }));

    await waitFor(() => {
      expect(mocks.rpc).toHaveBeenCalledWith(
        "admin_send_diarista_associacao_mass_message",
        expect.objectContaining({
          p_associacao_id: "assoc-dia-1",
          p_titulo: "Atualização: Tabela de Materiais e Valores de Referência",
        }),
      );
    });
  });

  it("5. Telas transversais: KYC reconhece diarista_perfis com 4 docs + selos + antecedentes_verificado e Financeiro mapeia service_type='diarista'", async () => {
    const diaUpdateSpy = vi.fn(() => buildChain({ data: null }));

    mocks.getUser.mockResolvedValue({ data: { user: { id: "admin-1" } } });
    mocks.rpc.mockImplementation((fn: string) => {
      if (fn === "admin_list_financial_transactions") {
        return Promise.resolve({
          data: [
            {
              id: "tx-dia-fin-1",
              service_type: "diarista",
              service_id: "ag-11223344",
              total_amount: 200,
              provider_amount: 180,
              ubt_amount: 15,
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
      if (table === "diarista_perfis") {
        const ch = buildChain({
          data: {
            user_id: "dia-kyc-1",
            cpf: "98765432100",
            telefone: "12999992222",
            chave_pix: "98765432100",
            valor_por_m2: 3.0,
            bairros_atendimento: ["Centro", "Itaguá"],
            rg_cnh_frente_url: "https://cdn/dia-frente.jpg",
            rg_cnh_verso_url: "https://cdn/dia-verso.jpg",
            selfie_url: "https://cdn/dia-selfie.jpg",
            comprovante_residencia_url: "https://cdn/dia-residencia.jpg",
            antecedentes_photo_url: "https://cdn/dia-antecedentes.jpg",
            anos_experiencia: 5,
            leva_kit_proprio: true,
            atende_pets: true,
            referencias_text: "Condomínio Praia Grande",
            antecedentes_verificado: false,
            kyc_status: "pending",
            created_at: new Date().toISOString(),
          },
        });
        ch.order = () =>
          Promise.resolve({
            data: [
              {
                user_id: "dia-kyc-1",
                kyc_status: "pending",
                bairros_atendimento: ["Centro", "Itaguá"],
                valor_por_m2: 3.0,
                created_at: new Date().toISOString(),
              },
            ],
            error: null,
          });
        ch.update = diaUpdateSpy;
        return ch;
      }
      if (table === "usuarios") {
        const userRow = {
          id: "dia-kyc-1",
          nome: "Carla Limpeza",
          email: "carla@ubt.app",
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

    // 5A: KYC List recognizes Diaristas candidate
    const { unmount: unmountList } = render(
      <AdminToastProvider>
        <MemoryRouter initialEntries={["/admin/kyc-pendentes"]}>
          <AdminKycListPage />
        </MemoryRouter>
      </AdminToastProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("Carla Limpeza")).toBeInTheDocument();
    });
    expect(screen.getByRole("option", { name: "Diaristas" })).toBeInTheDocument();
    unmountList();

    // 5B: KYC Detail displays 4 mandatory docs + non-blocking trust badges + Antecedentes Verificados toggle
    const { unmount: unmountDetail } = render(
      <AdminToastProvider>
        <MemoryRouter initialEntries={["/admin/kyc/dia-kyc-1?vertical=diarista"]}>
          <Routes>
            <Route path="/admin/kyc/:id" element={<AdminKycDetailPage />} />
            <Route path="/admin/kyc-pendentes" element={<div>Lista KYC</div>} />
          </Routes>
        </MemoryRouter>
      </AdminToastProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Selos de Confiança & Experiência \(Informativos · Não Impeditivos\)/i)).toBeInTheDocument();
    });
    expect(screen.getByText("Comprovante de Residência")).toBeInTheDocument();
    const antecedentesCheckbox = screen.getByLabelText("Antecedentes Verificados") as HTMLInputElement;
    expect(antecedentesCheckbox.checked).toBe(false);
    fireEvent.click(antecedentesCheckbox);
    expect(antecedentesCheckbox.checked).toBe(true);
    unmountDetail();

    // 5C: Financeiro maps service_type='diarista'
    render(
      <AdminToastProvider>
        <MemoryRouter initialEntries={["/admin/financeiro"]}>
          <AdminFinanceiroPage />
        </MemoryRouter>
      </AdminToastProvider>,
    );

    await waitFor(() => {
      expect(screen.getAllByText(/Diarista/i).length).toBeGreaterThan(0);
    });
  });
});
