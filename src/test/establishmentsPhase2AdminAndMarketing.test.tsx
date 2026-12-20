import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";

const {
  mockRpc,
  mockFrom,
  mockUpdateUser,
  mockResetPasswordForEmail,
  mockToast,
  mockPdfSave,
  mockAccessCtxRef,
} = vi.hoisted(() => ({
  mockRpc: vi.fn(),
  mockFrom: vi.fn(),
  mockUpdateUser: vi.fn(),
  mockResetPasswordForEmail: vi.fn(),
  mockToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  mockPdfSave: vi.fn(),
  mockAccessCtxRef: { current: null as any },
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: mockRpc,
    from: mockFrom,
    auth: {
      updateUser: mockUpdateUser,
      resetPasswordForEmail: mockResetPasswordForEmail,
      signOut: vi.fn().mockResolvedValue({ error: null }),
      getUser: vi.fn().mockResolvedValue({ data: { user: null } }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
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

vi.mock("sonner", () => ({
  toast: mockToast,
}));

vi.mock("qrcode.react", () => ({
  QRCodeCanvas: ({ id, value }: { id?: string; value: string }) => (
    <canvas id={id} data-testid="mock-qr-canvas" data-qr-value={value} />
  ),
}));

vi.mock("jspdf", () => ({
  jsPDF: vi.fn().mockImplementation(() => ({
    internal: { pageSize: { getWidth: () => 210, getHeight: () => 297 } },
    setFillColor: vi.fn(),
    rect: vi.fn(),
    setDrawColor: vi.fn(),
    setLineWidth: vi.fn(),
    roundedRect: vi.fn(),
    setTextColor: vi.fn(),
    setFont: vi.fn(),
    setFontSize: vi.fn(),
    splitTextToSize: (txt: string) => [txt],
    text: vi.fn(),
    addImage: vi.fn(),
    save: mockPdfSave,
  })),
}));

import { AdminLayout } from "@/layouts/AdminLayout";
import AdminEstabelecimentosPage, {
  type EstablishmentRow,
} from "@/pages/admin/AdminEstabelecimentosPage";
import AdminEstabelecimentoDetailPage from "@/pages/admin/AdminEstabelecimentoDetailPage";
import {
  canSeeAdminGroup,
  canSeeAdminItem,
  resolveAdminDestination,
  type AccessContextData,
} from "@/lib/accessControl";

function makeQueryChain(result: { data?: any; error?: any } = { data: null, error: null }) {
  const chain: any = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    order: vi.fn(() => chain),
    insert: vi.fn(() => chain),
    update: vi.fn(() => chain),
    single: vi.fn(() => Promise.resolve(result)),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    then: (resolve: any, reject?: any) => Promise.resolve(result).then(resolve, reject),
  };
  return chain;
}

const SAMPLE_ESTAB: EstablishmentRow = {
  id: "estab-001",
  nome_fantasia: "Adega Praia Grande",
  razao_social: "Adega Praia Grande Ltda",
  cnpj: "11222333000181",
  inscricao_estadual: "123456789",
  categoria_principal: "adegas",
  descricao: "Bebidas geladas e gelo em Ubatuba",
  telefone: "12991112233",
  whatsapp: "12991112233",
  email_comercial: "contato@adegapg.com.br",
  responsavel_legal_nome: "Carlos Caiçara",
  responsavel_legal_cpf: "52998224725",
  responsavel_legal_email: "carlos@adegapg.com.br",
  responsavel_legal_telefone: "12991112233",
  cep: "11680000",
  rua: "Av. Atlântica",
  numero: "420",
  complemento: "Loja 2",
  bairro: "Praia Grande",
  cidade: "Ubatuba",
  estado: "SP",
  bairros_atendidos: ["Praia Grande", "Itaguá"],
  horario_funcionamento: "Seg a Dom • 10h às 23h",
  status: "active",
  codigo_apadrinhamento: "adega-praia-grande",
  owner_user_id: "user-gestor-1",
  created_at: "2026-12-06T12:00:00Z",
  updated_at: "2026-12-06T12:00:00Z",
};

const SAMPLE_COLLABORATORS = [
  {
    membership_id: "mem-gestor",
    estabelecimento_id: "estab-001",
    user_id: "user-gestor-1",
    role: "gestao",
    ativo: true,
    nome: "Carlos Gestor",
    email: "gestor@adegapg.com.br",
    telefone: "12991112233",
    cpf: "52998224725",
    created_at: "2026-12-01T12:00:00Z",
  },
  {
    membership_id: "mem-gerente",
    estabelecimento_id: "estab-001",
    user_id: "user-gerente-1",
    role: "gerencia",
    ativo: true,
    nome: "Paula Gerente",
    email: "gerente@adegapg.com.br",
    telefone: "12992223344",
    cpf: "",
    created_at: "2026-12-02T12:00:00Z",
  },
  {
    membership_id: "mem-colab",
    estabelecimento_id: "estab-001",
    user_id: "user-colab-1",
    role: "colaborador",
    ativo: true,
    nome: "Lucas Colaborador",
    email: "colab@adegapg.com.br",
    telefone: "12993334455",
    cpf: "",
    created_at: "2026-12-03T12:00:00Z",
  },
];

function makeCtx(overrides: Partial<AccessContextData> = {}): AccessContextData {
  return {
    user_id: "user-1",
    email: "user@ubatuba.app",
    nome: "Usuário Teste",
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

describe("v1.33.1 — Release 2 Estabelecimentos (PJ): Menu Operações & Cadastro, RBAC, 4 Abas e Marketing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    mockResetPasswordForEmail.mockResolvedValue({ data: {}, error: null });
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  it("1. AdminLayout exibe 'Operações & Cadastro' com os 4 itens na ordem exata (sem Fila de Espera em v1.40.0), preservando os 2 divisores + 11 categorias A→Z + Wiki", () => {
    mockAccessCtxRef.current = makeCtx({
      user_id: "sa-1",
      global_role: "super_admin",
      nome: "Super Admin UBT",
    });

    render(
      <MemoryRouter initialEntries={["/admin/estabelecimentos"]}>
        <AdminLayout>
          <div>Conteúdo</div>
        </AdminLayout>
      </MemoryRouter>,
    );

    const groupBtn = screen.getByRole("button", { name: /Operações & Cadastro/i });
    expect(groupBtn).toBeInTheDocument();
    expect(screen.queryByText("Operações & Entidades")).not.toBeInTheDocument();

    fireEvent.click(groupBtn);
    const operacoesContainer = groupBtn.parentElement as HTMLElement;
    const links = within(operacoesContainer).getAllByRole("link");
    expect(links.map((l) => l.textContent?.trim())).toEqual([
      "KYCs Pendentes",
      "Associações",
      "Estabelecimentos",
      "Clientes",
      "Feedback usuários",
    ]);

    // Divisores + 12 categorias A→Z (inclui Barcos em v1.54.0) + Wiki intactos
    expect(screen.getByTestId("admin-sidebar-divider-top")).toBeInTheDocument();
    expect(screen.getByTestId("admin-sidebar-divider-bottom")).toBeInTheDocument();
    const catSection = screen.getByTestId("admin-sidebar-categories-section");
    const catButtons = within(catSection).getAllByRole("button");
    expect(catButtons).toHaveLength(12);
    expect(screen.getByRole("button", { name: /^Wiki/i })).toBeInTheDocument();
  });

  it("2. RBAC de Estabelecimento isola acesso estritamente ao(s) próprio(s) estabelecimento(s) sem vazar Admin global", () => {
    const gestorCtx = makeCtx({
      user_id: "user-gestor-1",
      global_role: "usuario",
      establishment_memberships: [
        {
          membership_id: "mem-1",
          estabelecimento_id: "estab-001",
          estabelecimento_nome: "Adega Praia Grande",
          role: "gestao",
        },
      ],
    });

    expect(canSeeAdminGroup(gestorCtx, "operacoes")).toBe(true);
    expect(canSeeAdminItem(gestorCtx, "/admin/estabelecimentos")).toBe(true);
    expect(canSeeAdminItem(gestorCtx, "/admin/estabelecimentos/estab-001")).toBe(true);
    expect(canSeeAdminItem(gestorCtx, "/admin/estabelecimentos/estab-OUTRO")).toBe(false);
    expect(canSeeAdminItem(gestorCtx, "/admin/clientes")).toBe(false);
    expect(canSeeAdminItem(gestorCtx, "/admin/entidades")).toBe(false);
    expect(canSeeAdminItem(gestorCtx, "/admin/waitlist")).toBe(false);
    expect(canSeeAdminItem(gestorCtx, "/admin/financeiro")).toBe(false);
    expect(resolveAdminDestination(gestorCtx)).toBe("/admin/estabelecimentos/estab-001");
  });

  it("3. AdminEstabelecimentosPage exibe KPIs reais, filtra por busca/status/categoria e cria estabelecimento (Super Admin)", async () => {
    mockAccessCtxRef.current = makeCtx({
      user_id: "sa-1",
      global_role: "super_admin",
    });

    const insertSpy = vi.fn(() =>
      makeQueryChain({
        data: {
          ...SAMPLE_ESTAB,
          id: "estab-002",
          nome_fantasia: "Pizzaria Itaguá",
          categoria_principal: "pizzas",
          codigo_apadrinhamento: "pizzaria-itagua",
        },
        error: null,
      }),
    );

    mockFrom.mockImplementation((table: string) => {
      if (table === "estabelecimentos") {
        const ch = makeQueryChain({
          data: [
            SAMPLE_ESTAB,
            {
              ...SAMPLE_ESTAB,
              id: "estab-pend",
              nome_fantasia: "Pizzaria Perequê",
              cnpj: "45997418000153",
              categoria_principal: "pizzas",
              status: "pending",
              codigo_apadrinhamento: "pizzaria-pereque",
            },
          ],
          error: null,
        });
        ch.insert = insertSpy;
        return ch;
      }
      if (table === "estabelecimento_memberships") {
        return makeQueryChain({
          data: [
            { estabelecimento_id: "estab-001", ativo: true },
            { estabelecimento_id: "estab-001", ativo: true },
          ],
          error: null,
        });
      }
      return makeQueryChain();
    });

    render(
      <MemoryRouter initialEntries={["/admin/estabelecimentos"]}>
        <AdminEstabelecimentosPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("kpi-estab-total")).toHaveTextContent("2");
      expect(screen.getByTestId("kpi-estab-ativos")).toHaveTextContent("1");
      expect(screen.getByTestId("kpi-estab-pendentes")).toHaveTextContent("1");
      expect(screen.getByTestId("kpi-estab-colaboradores")).toHaveTextContent("2");
    });

    // Filtro por categoria Pizzas
    fireEvent.change(screen.getByTestId("estab-category-filter"), { target: { value: "pizzas" } });
    expect(screen.getByText("Pizzaria Perequê")).toBeInTheDocument();
    expect(screen.queryByText("Adega Praia Grande")).not.toBeInTheDocument();

    // Limpa filtro e testa modal + Novo Estabelecimento
    fireEvent.change(screen.getByTestId("estab-category-filter"), { target: { value: "all" } });
    fireEvent.click(screen.getByTestId("btn-novo-estabelecimento"));
    expect(screen.getByTestId("modal-novo-estabelecimento")).toBeInTheDocument();

    fireEvent.change(screen.getByTestId("create-estab-nome"), {
      target: { value: "Pizzaria Itaguá" },
    });
    fireEvent.change(screen.getByTestId("create-estab-cnpj"), {
      target: { value: "11222333000181" },
    });
    fireEvent.click(screen.getByTestId("create-estab-submit"));

    await waitFor(() => {
      expect(insertSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          nome_fantasia: "Pizzaria Itaguá",
          cnpj: "11222333000181",
        }),
      );
    });
  });

  it("4. AdminEstabelecimentoDetailPage (perfil GESTÃO): exibe 4 abas, inputs editáveis, Salvar, Excluir e seção 'Gestão de senha' operacional", async () => {
    const gestorCtx = makeCtx({
      user_id: "user-gestor-1",
      global_role: "usuario",
      establishment_memberships: [
        {
          membership_id: "mem-gestor",
          estabelecimento_id: "estab-001",
          estabelecimento_nome: "Adega Praia Grande",
          role: "gestao",
        },
      ],
    });
    mockAccessCtxRef.current = gestorCtx;

    mockFrom.mockImplementation((table: string) => {
      if (table === "estabelecimentos") {
        return makeQueryChain({ data: SAMPLE_ESTAB, error: null });
      }
      return makeQueryChain();
    });
    mockRpc.mockResolvedValue({ data: SAMPLE_ESTAB, error: null });

    render(
      <MemoryRouter initialEntries={["/admin/estabelecimentos/estab-001"]}>
        <Routes>
          <Route
            path="/admin/estabelecimentos/:id"
            element={<AdminEstabelecimentoDetailPage accessContextOverride={gestorCtx} />}
          />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("estab-detail-tabs")).toBeInTheDocument();
    });

    // Exatamente 4 abas
    const tabs = within(screen.getByTestId("estab-detail-tabs")).getAllByRole("tab");
    expect(tabs).toHaveLength(4);
    expect(tabs[0]).toHaveTextContent("Dados do Estabelecimento");
    expect(tabs[1]).toHaveTextContent("Equipe");
    expect(tabs[2]).toHaveTextContent(/Dashboard/i);
    expect(tabs[2]).toHaveTextContent(/Em breve/i);
    expect(tabs[3]).toHaveTextContent("Marketing");

    // Gestor vê inputs editáveis, Salvar, Excluir e Gestão de senha
    expect(screen.getByTestId("estab-input-nome-fantasia")).toBeInTheDocument();
    expect(screen.getByTestId("estab-btn-save")).toBeInTheDocument();
    expect(screen.getByTestId("estab-btn-delete")).toBeInTheDocument();
    expect(screen.getByTestId("establishment-password-section")).toBeInTheDocument();

    // Testa Gestão de senha: atualizar senha própria + enviar e-mail de redefinição
    fireEvent.change(screen.getByTestId("estab-new-password-input"), {
      target: { value: "NovaSenha123!" },
    });
    fireEvent.change(screen.getByTestId("estab-confirm-password-input"), {
      target: { value: "NovaSenha123!" },
    });
    fireEvent.click(screen.getByTestId("estab-btn-update-password"));

    await waitFor(() => {
      expect(mockUpdateUser).toHaveBeenCalledWith({ password: "NovaSenha123!" });
    });

    fireEvent.click(screen.getByTestId("estab-btn-send-reset-email"));
    await waitFor(() => {
      expect(mockResetPasswordForEmail).toHaveBeenCalledWith(
        "contato@adegapg.com.br",
        expect.objectContaining({ redirectTo: expect.stringContaining("/redefinir-senha") }),
      );
    });
  });

  it("5. Perfis GERÊNCIA e COLABORADOR: modo somente leitura em Dados, sem Salvar/Excluir e SEM 'Gestão de senha' no DOM; hierarquia estrita em Colaboradores", async () => {
    const gerenciaCtx = makeCtx({
      user_id: "user-gerente-1",
      global_role: "usuario",
      establishment_memberships: [
        {
          membership_id: "mem-gerente",
          estabelecimento_id: "estab-001",
          estabelecimento_nome: "Adega Praia Grande",
          role: "gerencia",
        },
      ],
    });
    mockAccessCtxRef.current = gerenciaCtx;

    mockFrom.mockImplementation((table: string) => {
      if (table === "estabelecimentos") {
        return makeQueryChain({ data: SAMPLE_ESTAB, error: null });
      }
      return makeQueryChain();
    });
    mockRpc.mockImplementation(async (fnName: string) => {
      if (fnName === "admin_list_establishment_collaborators") {
        return { data: SAMPLE_COLLABORATORS, error: null };
      }
      return { data: null, error: null };
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={["/admin/estabelecimentos/estab-001"]}>
        <Routes>
          <Route
            path="/admin/estabelecimentos/:id"
            element={<AdminEstabelecimentoDetailPage accessContextOverride={gerenciaCtx} />}
          />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("estab-readonly-view")).toBeInTheDocument();
    });

    // Gerência NÃO vê inputs editáveis, NÃO vê Salvar/Excluir e NÃO vê Gestão de senha no DOM
    expect(screen.queryByTestId("estab-input-nome-fantasia")).not.toBeInTheDocument();
    expect(screen.queryByTestId("estab-btn-save")).not.toBeInTheDocument();
    expect(screen.queryByTestId("estab-btn-delete")).not.toBeInTheDocument();
    expect(screen.queryByTestId("establishment-password-section")).not.toBeInTheDocument();
    expect(screen.queryByText(/Gestão de senha/i)).not.toBeInTheDocument();

    // Aba Colaboradores para GERÊNCIA: pode gerenciar Colaborador, NÃO pode alterar Gestor nem Gerente
    fireEvent.click(screen.getByTestId("estab-tab-colaboradores"));
    await waitFor(() => {
      expect(screen.getByTestId("estab-collab-row-user-colab-1")).toBeInTheDocument();
    });

    expect(screen.getByTestId("estab-collab-role-badge-user-gestor-1")).toBeInTheDocument();
    expect(screen.queryByTestId("estab-collab-remove-user-gestor-1")).not.toBeInTheDocument();
    expect(screen.getByTestId("estab-collab-role-select-user-colab-1")).toBeInTheDocument();
    const colabSelect = screen.getByTestId("estab-collab-role-select-user-colab-1") as HTMLSelectElement;
    expect(Array.from(colabSelect.options).map((o) => o.value)).toEqual([
      "colaborador",
      "prestador",
    ]);

    unmount();

    // Agora testa perfil COLABORADOR: somente leitura total em Dados E em Colaboradores
    const colabCtx = makeCtx({
      user_id: "user-colab-1",
      global_role: "usuario",
      establishment_memberships: [
        {
          membership_id: "mem-colab",
          estabelecimento_id: "estab-001",
          estabelecimento_nome: "Adega Praia Grande",
          role: "colaborador",
        },
      ],
    });
    mockAccessCtxRef.current = colabCtx;

    render(
      <MemoryRouter initialEntries={["/admin/estabelecimentos/estab-001"]}>
        <Routes>
          <Route
            path="/admin/estabelecimentos/:id"
            element={<AdminEstabelecimentoDetailPage accessContextOverride={colabCtx} />}
          />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("estab-readonly-view")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("establishment-password-section")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("estab-tab-colaboradores"));
    await waitFor(() => {
      expect(screen.getByTestId("estab-collab-readonly-banner")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("estab-btn-add-collaborator")).not.toBeInTheDocument();
    expect(screen.queryByTestId("estab-collab-remove-user-colab-1")).not.toBeInTheDocument();
  });

  it("6. Abas Dashboard (Em breve) e Marketing (QR Code ?ref=, stats reais, WhatsApp wa.me e PDF de balcão)", async () => {
    const gestorCtx = makeCtx({
      user_id: "user-gestor-1",
      global_role: "usuario",
      establishment_memberships: [
        {
          membership_id: "mem-gestor",
          estabelecimento_id: "estab-001",
          estabelecimento_nome: "Adega Praia Grande",
          role: "gestao",
        },
      ],
    });
    mockAccessCtxRef.current = gestorCtx;

    mockFrom.mockImplementation((table: string) => {
      if (table === "estabelecimentos") {
        return makeQueryChain({ data: SAMPLE_ESTAB, error: null });
      }
      return makeQueryChain();
    });
    mockRpc.mockImplementation(async (fnName: string) => {
      if (fnName === "admin_get_establishment_marketing_stats") {
        return {
          data: {
            estabelecimento_id: "estab-001",
            codigo_apadrinhamento: "adega-praia-grande",
            total: 14,
            ultimos_7_dias: 5,
            ultimos_30_dias: 11,
          },
          error: null,
        };
      }
      return { data: null, error: null };
    });

    render(
      <MemoryRouter initialEntries={["/admin/estabelecimentos/estab-001"]}>
        <Routes>
          <Route
            path="/admin/estabelecimentos/:id"
            element={<AdminEstabelecimentoDetailPage accessContextOverride={gestorCtx} />}
          />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("estab-tab-dashboard")).toBeInTheDocument();
    });

    // Aba Dashboard (Em breve) — zero números mockados
    fireEvent.click(screen.getByTestId("estab-tab-dashboard"));
    const dashPanel = screen.getByTestId("estab-tab-dashboard-panel");
    expect(dashPanel).toHaveTextContent(/Em breve/i);
    expect(dashPanel).toHaveTextContent(/Adega Praia Grande/i);

    // Aba Marketing — 100% operacional
    fireEvent.click(screen.getByTestId("estab-tab-marketing"));
    await waitFor(() => {
      expect(screen.getByTestId("marketing-stat-total")).toHaveTextContent("14");
      expect(screen.getByTestId("marketing-stat-7d")).toHaveTextContent("5");
      expect(screen.getByTestId("marketing-stat-30d")).toHaveTextContent("11");
    });

    const qrCanvas = screen.getByTestId("mock-qr-canvas");
    expect(qrCanvas.getAttribute("data-qr-value")).toContain("?ref=adega-praia-grande");

    // 3 templates de WhatsApp com links wa.me
    const waBalcao = screen.getByTestId("marketing-wa-send-balcao") as HTMLAnchorElement;
    const waGrupos = screen.getByTestId("marketing-wa-send-grupos") as HTMLAnchorElement;
    const waVip = screen.getByTestId("marketing-wa-send-vip") as HTMLAnchorElement;
    expect(waBalcao.href).toContain("https://wa.me/?text=");
    expect(decodeURIComponent(waBalcao.href)).toContain("Adega Praia Grande");
    expect(decodeURIComponent(waGrupos.href)).toContain("adega-praia-grande");
    expect(waVip.href).toContain("https://wa.me/?text=");

    // Cópia de link e geração do PDF Display de Balcão
    fireEvent.click(screen.getByTestId("marketing-btn-copy-link"));
    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
        expect.stringContaining("?ref=adega-praia-grande"),
      );
    });

    fireEvent.click(screen.getByTestId("marketing-btn-download-pdf"));
    expect(mockPdfSave).toHaveBeenCalledWith("ubt-display-balcao-adega-praia-grande.pdf");
  });
});
