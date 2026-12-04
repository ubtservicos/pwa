import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";
import {
  ASSOCIATION_ROLES,
  ASSOCIATION_ROLE_LABELS,
  canSeeAdminGroup,
  canSeeAdminItem,
  getAvailableAreas,
  type AccessContextData,
} from "@/lib/accessControl";
import { resolveAssociationPermissions } from "@/hooks/useAssociationPermissions";
import { normalizeAccessContextPayload } from "@/hooks/useAccessContext";

const { mockUseAccessContext, mockRpc } = vi.hoisted(() => ({
  mockUseAccessContext: vi.fn(),
  mockRpc: vi.fn(),
}));

vi.mock("@/hooks/useAccessContext", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/hooks/useAccessContext")>();
  return {
    ...actual,
    useAccessContext: () => mockUseAccessContext(),
    clearAccessContextCache: vi.fn(),
  };
});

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
    from: vi.fn(),
    rpc: (...args: any[]) => mockRpc(...args),
  },
}));

import AdminCocoColaboradores from "@/pages/admin/AdminCocoColaboradores";
import { COCO_NAV_ITEMS } from "@/layouts/AdminLayout";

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

describe("v1.19.0 — Unificação do papel Prestador no droplist de Colaboradores", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("1. Droplist oficial contém Gestão, Gerência, Colaborador e Prestador; gerencia atribui apenas Colaborador e Prestador", () => {
    expect([...ASSOCIATION_ROLES]).toEqual(["gestao", "gerencia", "colaborador", "prestador"]);
    expect(ASSOCIATION_ROLE_LABELS).toEqual({
      gestao: "Gestão",
      gerencia: "Gerência",
      colaborador: "Colaborador",
      prestador: "Prestador",
    });

    const superPerms = resolveAssociationPermissions(
      makeCtx({ global_role: "super_admin" }),
      "coleta_seletiva",
    );
    expect(superPerms.assignableRoles).toEqual(["gestao", "gerencia", "colaborador", "prestador"]);

    const gerenciaPerms = resolveAssociationPermissions(
      makeCtx({
        memberships: [
          {
            membership_id: "m-ger",
            associacao_id: "assoc-coco",
            associacao_nome: "Côco & Cia",
            categoria: "coleta_seletiva",
            role: "gerencia",
          },
        ],
      }),
      "coleta_seletiva",
    );
    expect(gerenciaPerms.assignableRoles).toEqual(["colaborador", "prestador"]);
    expect(gerenciaPerms.canManageRole("prestador")).toBe(true);
    expect(gerenciaPerms.canManageRole("colaborador")).toBe(true);
    expect(gerenciaPerms.canManageRole("gestao")).toBe(false);
    expect(gerenciaPerms.canManageRole("gerencia")).toBe(false);
  });

  it("2. Usuário apenas com vínculo 'prestador' NÃO recebe has_admin_access nem acesso a grupos/rotas Admin", () => {
    const normalized = normalizeAccessContextPayload({
      user_id: "u-prest-1",
      email: "prestador@ubt.com.br",
      nome: "Carlos Coletor",
      tipo_pessoa: "PF",
      is_cnpj: false,
      global_role: "usuario",
      memberships: [
        {
          membership_id: "m-prest",
          associacao_id: "assoc-coco",
          associacao_nome: "Côco & Cia",
          categoria: "coleta_seletiva",
          role: "prestador",
        },
      ],
    });

    expect(normalized).not.toBeNull();
    expect(normalized!.has_admin_access).toBe(false);
    expect(canSeeAdminGroup(normalized, "coleta_seletiva")).toBe(false);
    expect(canSeeAdminItem(normalized, "/admin/coco/colaboradores")).toBe(false);

    const areas = getAvailableAreas(normalized);
    expect(areas.some((a) => a.kind === "association")).toBe(false);
  });

  it("3. AdminCocoColaboradores exibe atalho Gestão de Frota e droplist com os 4 papéis; menu Coleta Seletiva NÃO tem item separado 'Prestadores'", async () => {
    expect(COCO_NAV_ITEMS.some((i) => i.path === "/admin/coco/prestadores")).toBe(false);
    expect(COCO_NAV_ITEMS.some((i) => i.label === "Prestadores")).toBe(false);
    expect(COCO_NAV_ITEMS.some((i) => i.path === "/admin/coco/colaboradores")).toBe(true);
    expect(
      fs.existsSync(path.resolve(process.cwd(), "src/pages/admin/AdminCocoPrestadoresPage.tsx")),
    ).toBe(false);

    mockUseAccessContext.mockReturnValue({
      loading: false,
      refresh: vi.fn(),
      context: makeCtx({ global_role: "super_admin" }),
    });

    mockRpc.mockImplementation((fn: string) => {
      if (fn === "get_my_access_context") {
        return Promise.resolve({
          data: makeCtx({ global_role: "super_admin" }),
          error: null,
        });
      }
      if (fn === "admin_list_association_collaborators") {
        return Promise.resolve({
          data: {
            associacao: { id: "assoc-coco", nome: "Côco & Cia", categoria: "coleta_seletiva" },
            caller_effective_role: "super_admin",
            collaborators: [
              {
                membership_id: "m-p1",
                user_id: "u-p1",
                nome: "Carlos Coletor",
                email: "carlos@ubt.com.br",
                cpf: "111.222.333-44",
                telefone: "(12) 99999-1111",
                role: "prestador",
                created_at: "2026-12-04T10:00:00Z",
              },
            ],
            unlink_requests: [],
            associations_options: [
              { id: "assoc-coco", nome: "Côco & Cia", categoria: "coleta_seletiva" },
            ],
          },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    render(
      <MemoryRouter initialEntries={["/admin/coco/colaboradores"]}>
        <AdminCocoColaboradores />
      </MemoryRouter>,
    );

    await screen.findByText("Carlos Coletor");
    expect(screen.getByTestId("btn-shortcut-gestao-frota")).toBeTruthy();

    const select = (await screen.findByTestId("collab-role-select-u-p1")) as HTMLSelectElement;
    const optionLabels = Array.from(select.options).map((o) => o.textContent);
    expect(optionLabels).toEqual(["Gestão", "Gerência", "Colaborador", "Prestador"]);

    // Filtro rápido por papel funciona
    fireEvent.click(screen.getByRole("button", { name: "Gestão" }));
    expect(screen.queryByText("Carlos Coletor")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Prestador" }));
    expect(screen.getByText("Carlos Coletor")).toBeTruthy();
  });

  it("4. Contrato da migration 20261204190000 inclui CHECK com prestador, sincronia Frota e bloqueio has_admin_access", () => {
    const sql = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261204190000_add_prestador_role_to_association_memberships.sql",
      ),
      "utf8",
    );
    expect(sql).toContain("association_memberships_role_check");
    expect(sql).toContain("'prestador'::text");
    expect(sql).toContain("v_has_admin_membership");
    expect(sql).toContain("coco_colaboradores");
    expect(sql).toContain("admin_upsert_association_membership");
  });
});
