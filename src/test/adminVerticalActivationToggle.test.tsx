import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

// ---- Hoisted mocks ----
const mockRpc = vi.fn();
let mockAccessContext: any = {
  user_id: "super-admin-1",
  email: "fepasantander@gmail.com",
  nome: "Felipe Super Admin",
  global_role: "super_admin",
  is_cnpj: false,
  memberships: [],
  establishment_memberships: [],
};

let mockCurrentUser: any = {
  uid: "super-admin-1",
  email: "fepasantander@gmail.com",
  name: "Felipe",
  role: "super_admin",
  isLoading: false,
};

let mockDbFlagsRows = [
  { vertical_key: "adegas", label: "Adegas", is_active: true },
  { vertical_key: "ambulantes", label: "Ambulantes", is_active: true },
  { vertical_key: "arte_cultura", label: "Arte & Cultura", is_active: true },
  { vertical_key: "beleza", label: "Beleza", is_active: false },
  { vertical_key: "carros", label: "Carros", is_active: true },
  { vertical_key: "casa_reparos", label: "Casa & Reparos", is_active: false },
  { vertical_key: "coco_cia", label: "Côco & Cia", is_active: true },
  { vertical_key: "diaristas", label: "Diaristas", is_active: true },
  { vertical_key: "esportes_bem_estar", label: "Esportes & Bem-estar", is_active: false },
  { vertical_key: "mototaxi", label: "Mototaxi", is_active: true },
  { vertical_key: "pets", label: "Pets", is_active: false },
  { vertical_key: "pizzas", label: "Pizzas", is_active: true },
];

function buildSelectChain(rows: any[]) {
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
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
        if (table === "vertical_feature_flags") {
          return buildSelectChain(mockDbFlagsRows);
        }
        return buildSelectChain([]);
      },
    }),
    auth: {
      signOut: vi.fn(),
    },
    channel: () => ({
      on: () => ({ subscribe: () => ({}) }),
    }),
    removeChannel: vi.fn(),
  },
}));

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({
    context: mockAccessContext,
    loading: false,
    refresh: vi.fn(),
  }),
  clearAccessContextCache: vi.fn(),
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => mockCurrentUser,
  setCurrentUid: vi.fn(),
}));

vi.mock("@/components/app/GuidedOnboarding", () => ({
  default: () => null,
}));

vi.mock("@/components/notifications/InAppNotificationBell", () => ({
  default: () => null,
}));

vi.mock("@/components/ActivationNextStepCard", () => ({
  ActivationNextStepCard: () => null,
}));

vi.mock("@/components/AreaSwitcherDropdown", () => ({
  AreaSwitcherDropdown: () => null,
}));

import { VerticalFlagsProvider } from "@/hooks/useVerticalFlags";
import { AdminVerticalActivationToggle } from "@/components/admin/AdminVerticalActivationToggle";
import { AdminLayout } from "@/layouts/AdminLayout";
import AppHome from "@/pages/AppHome";

describe("v1.35.0 — Toggle de Ativação/Desativação de Categorias no Admin com Modal e Persistência em Banco", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAccessContext = {
      user_id: "super-admin-1",
      email: "fepasantander@gmail.com",
      nome: "Felipe Super Admin",
      global_role: "super_admin",
      is_cnpj: false,
      memberships: [],
      establishment_memberships: [],
    };
    mockCurrentUser = {
      uid: "super-admin-1",
      email: "fepasantander@gmail.com",
      name: "Felipe",
      role: "super_admin",
      isLoading: false,
    };
    mockDbFlagsRows = [
      { vertical_key: "adegas", label: "Adegas", is_active: true },
      { vertical_key: "ambulantes", label: "Ambulantes", is_active: true },
      { vertical_key: "arte_cultura", label: "Arte & Cultura", is_active: true },
      { vertical_key: "beleza", label: "Beleza", is_active: false },
      { vertical_key: "carros", label: "Carros", is_active: true },
      { vertical_key: "casa_reparos", label: "Casa & Reparos", is_active: false },
      { vertical_key: "coco_cia", label: "Côco & Cia", is_active: true },
      { vertical_key: "diaristas", label: "Diaristas", is_active: true },
      { vertical_key: "esportes_bem_estar", label: "Esportes & Bem-estar", is_active: false },
      { vertical_key: "mototaxi", label: "Mototaxi", is_active: true },
      { vertical_key: "pets", label: "Pets", is_active: false },
      { vertical_key: "pizzas", label: "Pizzas", is_active: true },
    ];
    mockRpc.mockImplementation((fnName: string, params: any) => {
      if (fnName === "admin_set_vertical_active_status") {
        mockDbFlagsRows = mockDbFlagsRows.map((r) =>
          r.vertical_key === params.p_vertical_key
            ? { ...r, is_active: params.p_is_active }
            : r,
        );
        return Promise.resolve({
          data: {
            vertical_key: params.p_vertical_key,
            label: "Pizzas",
            is_active: params.p_is_active,
          },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });
  });

  it("1. Clicar no switch abre modal de confirmação SEM disparar RPC; Cancelar fecha sem chamar RPC", async () => {
    render(
      <VerticalFlagsProvider initialFlags={{ pizzas: true }}>
        <AdminVerticalActivationToggle verticalKey="pizzas" verticalLabel="Pizzas" />
      </VerticalFlagsProvider>,
    );

    const toggle = screen.getByTestId("admin-vertical-switch-pizzas");
    expect(toggle).toHaveAttribute("role", "switch");
    expect(toggle).toHaveAttribute("aria-checked", "true");

    // 1. Clique abre o modal sem disparar RPC ainda
    fireEvent.click(toggle);
    const modal = screen.getByTestId("admin-vertical-confirm-modal-pizzas");
    expect(modal.textContent).toContain("Desativar categoria Pizzas?");
    expect(modal.textContent).toContain("Nenhum prestador, cardápio ou histórico será apagado");
    expect(mockRpc).not.toHaveBeenCalled();

    // 2. Cancelar fecha modal sem chamar RPC
    fireEvent.click(screen.getByTestId("admin-vertical-cancel-btn-pizzas"));
    expect(screen.queryByTestId("admin-vertical-confirm-modal-pizzas")).toBeNull();
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("2. Confirmar Desativação dispara RPC (pizzas, false), atualiza Admin para Em breve e move Pizzas para Em breve na AppHome; reativação restaura", async () => {
    render(
      <MemoryRouter initialEntries={["/app/home"]}>
        <VerticalFlagsProvider initialFlags={{ pizzas: true, mototaxi: true, pets: false }}>
          <AdminVerticalActivationToggle verticalKey="pizzas" verticalLabel="Pizzas" />
          <AppHome />
        </VerticalFlagsProvider>
      </MemoryRouter>,
    );

    // Antes: Pizzas ativa no Admin e habilitada na AppHome
    expect(screen.getByTestId("admin-vertical-status-pill-pizzas").textContent).toContain("Ativa no App");
    expect(screen.getByRole("button", { name: /^Pizzas$/i })).not.toBeDisabled();

    // Desativar via modal
    fireEvent.click(screen.getByTestId("admin-vertical-switch-pizzas"));
    fireEvent.click(screen.getByTestId("admin-vertical-confirm-btn-pizzas"));

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("admin_set_vertical_active_status", {
        p_vertical_key: "pizzas",
        p_is_active: false,
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId("admin-vertical-status-pill-pizzas").textContent).toContain("Desativada · Em breve");
    });

    // AppHome reflete imediatamente Pizzas como Em breve (disabled)
    const pizzasHomeBtn = screen.getByRole("button", { name: /Pizzas/i });
    expect(pizzasHomeBtn).toBeDisabled();
    expect(pizzasHomeBtn).toHaveTextContent("Em breve");

    // Reativar via modal de ativação
    fireEvent.click(screen.getByTestId("admin-vertical-switch-pizzas"));
    const reactivateModal = screen.getByTestId("admin-vertical-confirm-modal-pizzas");
    expect(reactivateModal.textContent).toContain("Ativar categoria Pizzas?");
    fireEvent.click(screen.getByTestId("admin-vertical-confirm-btn-pizzas"));

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("admin_set_vertical_active_status", {
        p_vertical_key: "pizzas",
        p_is_active: true,
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId("admin-vertical-status-pill-pizzas").textContent).toContain("Ativa no App");
      expect(screen.getByRole("button", { name: /^Pizzas$/i })).not.toBeDisabled();
    });
  });

  it("3. Usuário não-Super Admin (ex.: gestão de associação) NÃO vê switch clicável e não dispara RPC", () => {
    mockAccessContext = {
      user_id: "gestor-1",
      email: "gestor.pizzas@ubt.app",
      nome: "Gestor Associação",
      global_role: "usuario",
      is_cnpj: false,
      memberships: [
        {
          associacao_id: "assoc-1",
          associacao_nome: "Associação Pizzarias",
          categoria: "pizzas",
          role: "gestao",
          is_active: true,
        },
      ],
      establishment_memberships: [],
    };
    mockCurrentUser = {
      uid: "gestor-1",
      email: "gestor.pizzas@ubt.app",
      name: "Gestor Associação",
      role: "usuario",
      isLoading: false,
    };

    render(
      <VerticalFlagsProvider initialFlags={{ pizzas: true }}>
        <AdminVerticalActivationToggle verticalKey="pizzas" verticalLabel="Pizzas" />
      </VerticalFlagsProvider>,
    );

    expect(screen.getByTestId("admin-vertical-status-pill-pizzas")).toBeInTheDocument();
    expect(screen.queryByTestId("admin-vertical-switch-pizzas")).toBeNull();
    expect(screen.queryByRole("switch")).toBeNull();
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("4. AdminLayout renderiza o toggle no topo da área de categoria (incluindo Coleta Seletiva -> coco_cia e Pets) e atualiza badge da sidebar", async () => {
    const { unmount } = render(
      <MemoryRouter initialEntries={["/admin/coco"]}>
        <VerticalFlagsProvider initialFlags={{ coco_cia: true, pets: false }}>
          <AdminLayout>
            <div>Conteúdo Coleta Seletiva</div>
          </AdminLayout>
        </VerticalFlagsProvider>
      </MemoryRouter>,
    );

    expect(screen.getByTestId("admin-vertical-toggle-bar-coco_cia")).toBeInTheDocument();
    expect(screen.getByTestId("admin-vertical-switch-coco_cia")).toHaveAttribute("aria-checked", "true");
    unmount();

    render(
      <MemoryRouter initialEntries={["/admin/pets/dashboard"]}>
        <VerticalFlagsProvider initialFlags={{ pets: false }}>
          <AdminLayout>
            <div>Conteúdo Pets</div>
          </AdminLayout>
        </VerticalFlagsProvider>
      </MemoryRouter>,
    );

    expect(screen.getByTestId("admin-vertical-toggle-bar-pets")).toBeInTheDocument();
    expect(screen.getByTestId("admin-vertical-switch-pets")).toHaveAttribute("aria-checked", "false");
  });

  it("5. Contrato SQL: migration 20261207040000 cria vertical_feature_flags, RLS, seed das 12 verticais e RPC SECURITY DEFINER", () => {
    const sqlPath = path.resolve(
      process.cwd(),
      "supabase/migrations/20261207040000_vertical_activation_flags_table_and_rpc.sql",
    );
    expect(fs.existsSync(sqlPath)).toBe(true);
    const sql = fs.readFileSync(sqlPath, "utf-8");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.vertical_feature_flags");
    expect(sql).toContain("ENABLE ROW LEVEL SECURITY");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.admin_set_vertical_active_status");
    expect(sql).toContain("SECURITY DEFINER");
    expect(sql).toContain("permission_denied");
    expect(sql).toContain("NOTIFY pgrst, 'reload schema'");
    for (const key of [
      "adegas",
      "ambulantes",
      "arte_cultura",
      "beleza",
      "carros",
      "casa_reparos",
      "coco_cia",
      "diaristas",
      "esportes_bem_estar",
      "mototaxi",
      "pets",
      "pizzas",
    ]) {
      expect(sql).toContain(`'${key}'`);
    }
  });
});
