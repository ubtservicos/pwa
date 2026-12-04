import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { canSeeAdminItem, type AccessContextData } from "@/lib/accessControl";

const mockUseAccessContext = vi.fn();
const mockFrom = vi.fn();
const mockRpc = vi.fn();

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => mockUseAccessContext(),
  clearAccessContextCache: vi.fn(),
}));

vi.mock("@/components/admin/AdminToast", () => ({
  AdminToastProvider: ({ children }: any) => children,
  useAdminToast: () => ({ show: vi.fn() }),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "u-1", email: "super@ubt.com.br" } } }),
      getSession: vi.fn().mockResolvedValue({ data: { session: { user: { id: "u-1" } } } }),
      signOut: vi.fn().mockResolvedValue({}),
      onAuthStateChange: vi.fn().mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
    from: (...args: any[]) => mockFrom(...args),
    rpc: (...args: any[]) => mockRpc(...args),
  },
}));

import AdminCocoColaboradores from "@/pages/admin/AdminCocoColaboradores";
import AdminCocoPrestadoresPage from "@/pages/admin/AdminCocoPrestadoresPage";
import { AdminLayout, COCO_NAV_ITEMS } from "@/layouts/AdminLayout";

function makeCtx(overrides: Partial<AccessContextData> = {}): AccessContextData {
  return {
    user_id: "u-1",
    email: "user@ubt.com.br",
    nome: "Usuário Teste",
    tipo_pessoa: "PF",
    is_cnpj: false,
    global_role: "usuario",
    has_admin_access: true,
    has_app_access: true,
    memberships: [],
    pending_unlink_requests: [],
    ...overrides,
  };
}

function buildChain(rows: any) {
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    order: () => chain,
    limit: () => chain,
    maybeSingle: () =>
      Promise.resolve({ data: Array.isArray(rows) ? rows[0] || null : rows, error: null }),
    single: () =>
      Promise.resolve({ data: Array.isArray(rows) ? rows[0] || null : rows, error: null }),
    then: (resolve: any) =>
      Promise.resolve({ data: Array.isArray(rows) ? rows : rows ? [rows] : [], error: null }).then(resolve),
  };
  return chain;
}

describe("v1.18.2 — Coleta Seletiva: separação definitiva Colaboradores vs. Prestadores", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("1. /admin/coco/colaboradores renderiza exclusivamente AssociationCollaboratorsPanel sem rótulos legados", async () => {
    mockUseAccessContext.mockReturnValue({
      loading: false,
      refresh: vi.fn(),
      context: makeCtx({ global_role: "super_admin" }),
    });

    mockRpc.mockImplementation((fn: string) => {
      if (fn === "admin_list_association_collaborators") {
        return Promise.resolve({
          data: {
            associacao: { id: "assoc-coco", nome: "Côco & Cia", categoria: "coleta_seletiva" },
            caller_effective_role: "super_admin",
            collaborators: [],
            unlink_requests: [],
            associations_options: [{ id: "assoc-coco", nome: "Côco & Cia", categoria: "coleta_seletiva" }],
          },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    const { container } = render(
      <MemoryRouter initialEntries={["/admin/coco/colaboradores"]}>
        <AdminCocoColaboradores />
      </MemoryRouter>,
    );

    await screen.findByText("Colaboradores — Associação de Coleta Seletiva");
    const fullText = container.textContent || "";
    expect(fullText).not.toContain("Colaboradores & Aprovações — Côco & Cia");
    expect(fullText).not.toContain("Alta Gestão");
    expect(fullText).not.toContain("Colaborador Administrativo");
  });

  it("2. /admin/coco/prestadores exibe gestão de Prestadores (Campo) para super_admin/gestao/gerencia e Modo Somente Leitura para colaborador/operator", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "associations") {
        return buildChain([{ nome: "Associação Coleta Verde" }]);
      }
      if (table === "coco_colaboradores") {
        return buildChain([
          {
            id: "p-1",
            nome: "Carlos Coletor",
            telefone: "(12) 99999-1111",
            perfil: "prestador",
            status_aprovacao: "aprovado",
            is_ativo: true,
            ubt_slug: "carlos-coletor",
          },
          {
            id: "p-legacy",
            nome: "Registro Legado Admin",
            telefone: "(12) 99999-2222",
            perfil: "alta_gestao",
            status_aprovacao: "aprovado",
            is_ativo: true,
          },
        ]);
      }
      return buildChain([]);
    });

    // 2A: gerencia -> pode cadastrar e gerenciar
    mockUseAccessContext.mockReturnValue({
      loading: false,
      refresh: vi.fn(),
      context: makeCtx({
        memberships: [
          {
            membership_id: "m-1",
            associacao_id: "assoc-coco",
            associacao_nome: "Associação Coleta Verde",
            categoria: "coleta_seletiva",
            role: "gerencia",
          },
        ],
      }),
    });

    const { unmount, container } = render(
      <MemoryRouter initialEntries={["/admin/coco/prestadores"]}>
        <AdminCocoPrestadoresPage />
      </MemoryRouter>,
    );

    await screen.findByText("Carlos Coletor");
    expect(screen.getByText("Prestadores — Coleta Seletiva")).toBeTruthy();
    expect(screen.getByTestId("btn-cadastrar-prestador-coco")).toBeTruthy();
    expect(screen.queryByTestId("prestadores-readonly-badge")).toBeNull();
    // Registro legado de alta_gestao filtrado fora da lista de prestadores de campo
    expect(screen.queryByText("Registro Legado Admin")).toBeNull();
    const textGerencia = container.textContent || "";
    expect(textGerencia).not.toContain("Alta Gestão");
    expect(textGerencia).not.toContain("Colaborador Administrativo");
    unmount();

    // 2B: colaborador -> Modo Somente Leitura (zero botões de escrita)
    mockUseAccessContext.mockReturnValue({
      loading: false,
      refresh: vi.fn(),
      context: makeCtx({
        memberships: [
          {
            membership_id: "m-2",
            associacao_id: "assoc-coco",
            associacao_nome: "Associação Coleta Verde",
            categoria: "coleta_seletiva",
            role: "colaborador",
          },
        ],
      }),
    });

    const { unmount: unmountColab } = render(
      <MemoryRouter initialEntries={["/admin/coco/prestadores"]}>
        <AdminCocoPrestadoresPage />
      </MemoryRouter>,
    );

    await screen.findByText("Carlos Coletor");
    expect(screen.getByTestId("prestadores-readonly-badge")).toBeTruthy();
    expect(screen.queryByTestId("btn-cadastrar-prestador-coco")).toBeNull();
    expect(screen.queryByTitle("Editar prestador")).toBeNull();
    expect(screen.queryByTitle("Remover prestador")).toBeNull();
    unmountColab();

    // 2C: operator -> Modo Somente Leitura
    mockUseAccessContext.mockReturnValue({
      loading: false,
      refresh: vi.fn(),
      context: makeCtx({ global_role: "operator" }),
    });

    render(
      <MemoryRouter initialEntries={["/admin/coco/prestadores"]}>
        <AdminCocoPrestadoresPage />
      </MemoryRouter>,
    );

    await screen.findByText("Carlos Coletor");
    expect(screen.getByTestId("prestadores-readonly-badge")).toBeTruthy();
    expect(screen.queryByTestId("btn-cadastrar-prestador-coco")).toBeNull();
  });

  it("3. AdminLayout e accessControl exibem tanto 'Prestadores' quanto 'Colaboradores' em Coleta Seletiva", async () => {
    expect(COCO_NAV_ITEMS.some((i) => i.path === "/admin/coco/prestadores" && i.label === "Prestadores")).toBe(true);
    expect(COCO_NAV_ITEMS.some((i) => i.path === "/admin/coco/colaboradores" && i.label === "Colaboradores")).toBe(true);

    const operatorCtx = makeCtx({ global_role: "operator" });
    expect(canSeeAdminItem(operatorCtx, "/admin/coco/prestadores")).toBe(true);
    expect(canSeeAdminItem(operatorCtx, "/admin/coco/colaboradores")).toBe(true);

    const colabCtx = makeCtx({
      memberships: [
        {
          membership_id: "m-3",
          associacao_id: "assoc-coco",
          associacao_nome: "Côco & Cia",
          categoria: "coleta_seletiva",
          role: "colaborador",
        },
      ],
    });
    expect(canSeeAdminItem(colabCtx, "/admin/coco/prestadores")).toBe(true);
    expect(canSeeAdminItem(colabCtx, "/admin/coco/colaboradores")).toBe(true);

    mockUseAccessContext.mockReturnValue({
      loading: false,
      refresh: vi.fn(),
      context: colabCtx,
    });

    render(
      <MemoryRouter initialEntries={["/admin/coco/prestadores"]}>
        <AdminLayout>
          <div>Prestadores</div>
        </AdminLayout>
      </MemoryRouter>,
    );

    await screen.findByText("Coleta Seletiva");
    fireEvent.click(screen.getByText("Coleta Seletiva"));
    expect(screen.getByRole("link", { name: "Prestadores" })).toHaveAttribute(
      "href",
      "/admin/coco/prestadores",
    );
    expect(screen.getByRole("link", { name: "Colaboradores" })).toHaveAttribute(
      "href",
      "/admin/coco/colaboradores",
    );
  });
});
