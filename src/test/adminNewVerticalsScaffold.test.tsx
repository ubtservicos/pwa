import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

import {
  ASSOCIATION_CATEGORIES,
  ASSOCIATION_CATEGORY_LABELS,
  normalizeAssociationCategory,
  getAssociationCategoryRoute,
  getCategoryFromAdminPath,
  canSeeAdminGroup,
  canSeeAdminItem,
  type AccessContextData,
} from "@/lib/accessControl";
import { resolveAssociationPermissions } from "@/hooks/useAssociationPermissions";
import {
  ADEGAS_NAV_ITEMS,
  CASA_REPAROS_NAV_ITEMS,
  ESPORTES_BEM_ESTAR_NAV_ITEMS,
} from "@/layouts/AdminLayout";
import AdminVerticalScaffoldDashboardPage from "@/pages/admin/AdminVerticalScaffoldDashboardPage";
import AssociationCollaboratorsPanel from "@/components/admin/AssociationCollaboratorsPanel";

const mockFrom = vi.fn();
const mockRpc = vi.fn();

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (...args: any[]) => mockFrom(...args),
    rpc: (...args: any[]) => mockRpc(...args),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } }, error: null }),
    },
  },
}));

let mockAccessContext: AccessContextData = {
  user_id: "admin-1",
  global_role: "super_admin",
  has_admin_access: true,
  is_super_admin: true,
  is_admin: true,
  is_operator: false,
  memberships: [],
};

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({
    context: mockAccessContext,
    loading: false,
    error: null,
    refresh: vi.fn(),
  }),
}));

function buildSelectChain(rows: any[]) {
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    order: () => chain,
    limit: () => chain,
    then: (resolve: any) => Promise.resolve({ data: rows, error: null }).then(resolve),
  };
  return chain;
}

describe("v1.26.0 — Estruturação DB + Painel Admin das 3 novas categorias (Adegas, Casa & Reparos, Esportes & Bem-estar)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAccessContext = {
      user_id: "admin-1",
      global_role: "super_admin",
      has_admin_access: true,
      is_super_admin: true,
      is_admin: true,
      is_operator: false,
      memberships: [],
    };
  });

  it("1. Sidebar AdminLayout, rotas em App.tsx e slugs canônicos cobrem Adegas, Casa & Reparos e Esportes & Bem-estar mantendo Em breve no App público", () => {
    expect(ASSOCIATION_CATEGORIES).toContain("adegas");
    expect(ASSOCIATION_CATEGORIES).toContain("casa_reparos");
    expect(ASSOCIATION_CATEGORIES).toContain("esportes_bem_estar");

    expect(ASSOCIATION_CATEGORY_LABELS.adegas).toBe("Adegas");
    expect(ASSOCIATION_CATEGORY_LABELS.casa_reparos).toBe("Casa & Reparos");
    expect(ASSOCIATION_CATEGORY_LABELS.esportes_bem_estar).toBe("Esportes & Bem-estar");

    expect(normalizeAssociationCategory("adega")).toBe("adegas");
    expect(normalizeAssociationCategory("casa-reparos")).toBe("casa_reparos");
    expect(normalizeAssociationCategory("esportes-bem-estar")).toBe("esportes_bem_estar");

    expect(getAssociationCategoryRoute("adegas")).toBe("/admin/adegas/dashboard");
    expect(getAssociationCategoryRoute("casa_reparos")).toBe("/admin/casa-reparos/dashboard");
    expect(getAssociationCategoryRoute("esportes_bem_estar")).toBe("/admin/esportes-bem-estar/dashboard");

    expect(getCategoryFromAdminPath("/admin/adegas/colaboradores")).toBe("adegas");
    expect(getCategoryFromAdminPath("/admin/casa-reparos/dashboard")).toBe("casa_reparos");
    expect(getCategoryFromAdminPath("/admin/esportes-bem-estar/colaboradores")).toBe("esportes_bem_estar");

    expect(ADEGAS_NAV_ITEMS.map((i) => i.path)).toEqual([
      "/admin/adegas/dashboard",
      "/admin/adegas/produtos",
      "/admin/adegas/colaboradores",
    ]);
    expect(CASA_REPAROS_NAV_ITEMS.map((i) => i.path)).toEqual([
      "/admin/casa-reparos/dashboard",
      "/admin/casa-reparos/colaboradores",
    ]);
    expect(ESPORTES_BEM_ESTAR_NAV_ITEMS.map((i) => i.path)).toEqual([
      "/admin/esportes-bem-estar/dashboard",
      "/admin/esportes-bem-estar/colaboradores",
    ]);

    const adminLayoutSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/layouts/AdminLayout.tsx"),
      "utf8",
    );
    expect(adminLayoutSrc).toContain('renderCategory("adegas", "Adegas"');
    expect(adminLayoutSrc).toContain('renderCategory("casa_reparos", "Casa & Reparos"');
    expect(adminLayoutSrc).toContain('renderCategory("esportes_bem_estar", "Esportes & Bem-estar"');
    expect(adminLayoutSrc).toContain('"Em breve"');

    const appTsxSrc = fs.readFileSync(path.resolve(process.cwd(), "src/App.tsx"), "utf8");
    for (const routePath of [
      "/admin/adegas/dashboard",
      "/admin/adegas/colaboradores",
      "/admin/casa-reparos/dashboard",
      "/admin/casa-reparos/colaboradores",
      "/admin/esportes-bem-estar/dashboard",
      "/admin/esportes-bem-estar/colaboradores",
    ]) {
      expect(appTsxSrc).toContain(routePath);
    }

    // Garante que AppHome ativa Adegas (v1.28.1) e mantém Casa & Reparos e Esportes & Bem-estar como "Em breve"
    const appHomeSrc = fs.readFileSync(path.resolve(process.cwd(), "src/pages/AppHome.tsx"), "utf8");
    expect(appHomeSrc).toContain('{ label: "Adegas", Icon: Wine, to: "/app/adegas", available: true, vertical: "adegas" }');
    expect(appHomeSrc).toContain('{ label: "Casa & Reparos", Icon: Wrench, available: false }');
    expect(appHomeSrc).toContain('{ label: "Esportes & Bem-estar", Icon: Dumbbell, available: false }');
  });

  it("2. AdminVerticalScaffoldDashboardPage consulta tabelas reais do Supabase (zero mocks) para as 3 verticais e navega para Colaboradores", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "prestador_adega") {
        return buildSelectChain([
          { id: "p1", kyc_status: "approved", ativo: true },
          { id: "p2", kyc_status: "pending", ativo: true },
          { id: "p3", kyc_status: "approved", ativo: true },
        ]);
      }
      if (table === "association_memberships") {
        return buildSelectChain([
          { id: "m1", role: "gestao", associacao_id: "assoc-1" },
          { id: "m2", role: "prestador", associacao_id: null },
        ]);
      }
      if (table === "associations") {
        return buildSelectChain([{ id: "assoc-1", categoria: "adegas" }]);
      }
      return buildSelectChain([]);
    });

    render(
      <MemoryRouter initialEntries={["/admin/adegas/dashboard"]}>
        <Routes>
          <Route
            path="/admin/adegas/dashboard"
            element={
              <AdminVerticalScaffoldDashboardPage
                categoria="adegas"
                title="Adegas"
                subtitle="Estrutura pronta para operação."
                providerTable="prestador_adega"
                collaboratorsPath="/admin/adegas/colaboradores"
              />
            }
          />
          <Route
            path="/admin/adegas/colaboradores"
            element={<div data-testid="adegas-collab-dest">Gestão Adegas</div>}
          />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("kpi-total-providers-adegas").textContent).toContain("3");
    });

    expect(screen.getByTestId("vertical-soon-badge-adegas").textContent).toContain("EM BREVE NO APP");
    expect(screen.getByTestId("kpi-approved-kyc-adegas").textContent).toContain("2");
    expect(screen.getByTestId("kpi-pending-kyc-adegas").textContent).toContain("1");
    expect(screen.getByTestId("kpi-members-assocs-adegas").textContent).toContain("2 membros ativos");
    expect(screen.getByTestId("kpi-members-assocs-adegas").textContent).toContain("1 associação");

    expect(mockFrom).toHaveBeenCalledWith("prestador_adega");
    expect(mockFrom).toHaveBeenCalledWith("association_memberships");
    expect(mockFrom).toHaveBeenCalledWith("associations");

    fireEvent.click(screen.getByTestId("vertical-goto-collaborators-adegas"));
    expect(screen.getByTestId("adegas-collab-dest")).toBeTruthy();
  });

  it("3. AssociationCollaboratorsPanel lista membros reais via admin_list_association_collaborators nas 3 novas verticais (incluindo prestador autônomo)", async () => {
    mockFrom.mockImplementation(() => buildSelectChain([]));
    mockRpc.mockImplementation((fnName: string, params: any) => {
      if (fnName === "admin_list_association_collaborators" && params?.p_categoria === "casa_reparos") {
        return Promise.resolve({
          data: {
            associacao: null,
            caller_effective_role: "super_admin",
            collaborators: [
              {
                membership_id: "mem-cr-1",
                user_id: "user-cr-1",
                nome: "Carlos Eletricista",
                email: "carlos@ubt.com",
                cpf: "12345678900",
                telefone: "12999990001",
                role: "prestador",
                associacao_id: null,
                associacao_nome: null,
                kyc_status: "approved",
                created_at: "2026-12-04T20:00:00Z",
              },
            ],
            unlink_requests: [],
            associations_options: [],
          },
          error: null,
        });
      }
      return Promise.resolve({ data: [], error: null });
    });

    render(
      <MemoryRouter>
        <AssociationCollaboratorsPanel
          categoria="casa_reparos"
          title="Colaboradores — Casa & Reparos"
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Carlos Eletricista")).toBeTruthy();
    });

    expect(mockRpc).toHaveBeenCalledWith(
      "admin_list_association_collaborators",
      expect.objectContaining({ p_categoria: "casa_reparos" }),
    );
    expect(screen.getByText("Sem associação vinculada")).toBeTruthy();
  });

  it("4. RBAC aplica permissões exatas por papel nas 3 novas categorias e migration SQL cumpre 100% do contrato de segurança", () => {
    const categories = ["adegas", "casa_reparos", "esportes_bem_estar"] as const;

    for (const cat of categories) {
      const gestaoCtx: AccessContextData = {
        user_id: "u-gestao",
        global_role: "user",
        has_admin_access: true,
        is_super_admin: false,
        is_admin: false,
        is_operator: false,
        memberships: [
          {
            id: "m-g",
            associacao_id: "a-1",
            associacao_nome: "Assoc Teste",
            categoria: cat,
            role: "gestao",
            is_active: true,
          },
        ],
      };

      const gerenciaCtx: AccessContextData = {
        ...gestaoCtx,
        user_id: "u-gerencia",
        memberships: [{ ...gestaoCtx.memberships[0], role: "gerencia" }],
      };

      const colabCtx: AccessContextData = {
        ...gestaoCtx,
        user_id: "u-colab",
        memberships: [{ ...gestaoCtx.memberships[0], role: "colaborador" }],
      };

      const prestadorCtx: AccessContextData = {
        ...gestaoCtx,
        user_id: "u-prest",
        has_admin_access: false,
        memberships: [{ ...gestaoCtx.memberships[0], associacao_id: null, role: "prestador" }],
      };

      const operatorCtx: AccessContextData = {
        user_id: "u-op",
        global_role: "operator",
        has_admin_access: true,
        is_super_admin: false,
        is_admin: false,
        is_operator: true,
        memberships: [],
      };

      expect(canSeeAdminGroup(gestaoCtx, cat)).toBe(true);
      expect(canSeeAdminGroup(gerenciaCtx, cat)).toBe(true);
      expect(canSeeAdminGroup(colabCtx, cat)).toBe(true);
      expect(canSeeAdminGroup(operatorCtx, cat)).toBe(true);
      expect(canSeeAdminGroup(prestadorCtx, cat)).toBe(false);
      expect(canSeeAdminItem(prestadorCtx, `/admin/${cat.replace(/_/g, "-")}/dashboard`)).toBe(false);

      const pGestao = resolveAssociationPermissions(gestaoCtx, cat);
      expect(pGestao.canManageCollaborators).toBe(true);
      expect(pGestao.isReadOnlyCollaborator).toBe(false);
      expect(pGestao.canManageRole("gestao")).toBe(true);

      const pGerencia = resolveAssociationPermissions(gerenciaCtx, cat);
      expect(pGerencia.canManageCollaborators).toBe(true);
      expect(pGerencia.canManageRole("colaborador")).toBe(true);
      expect(pGerencia.canManageRole("gestao")).toBe(false);

      const pColab = resolveAssociationPermissions(colabCtx, cat);
      expect(pColab.isReadOnlyCollaborator).toBe(true);
      expect(pColab.canManageCollaborators).toBe(false);

      const pOperator = resolveAssociationPermissions(operatorCtx, cat);
      expect(pOperator.isReadOnlyCollaborator).toBe(true);
      expect(pOperator.canManageCollaborators).toBe(false);

      const pPrest = resolveAssociationPermissions(prestadorCtx, cat);
      expect(pPrest.effectiveRole).toBeNull();
      expect(pPrest.canManageCollaborators).toBe(false);
    }

    // Contrato SQL da migration 20261205030000
    const sqlSrc = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261205030000_scaffold_new_verticals_adegas_casa_reparos_esportes.sql",
      ),
      "utf8",
    );
    expect(sqlSrc).toContain("CREATE TABLE IF NOT EXISTS public.prestador_adega");
    expect(sqlSrc).toContain("CREATE TABLE IF NOT EXISTS public.prestador_casa_reparos");
    expect(sqlSrc).toContain("CREATE TABLE IF NOT EXISTS public.prestador_esportes_bem_estar");
    expect(sqlSrc).toContain("ENABLE ROW LEVEL SECURITY");
    expect(sqlSrc).toContain("kyc_self_approval_forbidden");
    expect(sqlSrc).toContain("trg_sync_provider_adega_membership");
    expect(sqlSrc).toContain("trg_sync_provider_casa_reparos_membership");
    expect(sqlSrc).toContain("trg_sync_provider_esportes_membership");
    expect(sqlSrc).toContain("public.normalize_association_categoria");
    expect(sqlSrc).toContain("public.admin_list_association_collaborators");
    expect(sqlSrc).toContain("NOTIFY pgrst, 'reload schema'");
  });
});
