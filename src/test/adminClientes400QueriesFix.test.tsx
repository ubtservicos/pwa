import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const mockFromCalls: Array<{ table: string; selectArg: string }> = [];
const mockRpc = vi.fn();

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({
    loading: false,
    refresh: vi.fn(),
    context: {
      user_id: "sa-1",
      email: "fepasantander@gmail.com",
      nome: "Super Admin",
      tipo_pessoa: "PF",
      is_cnpj: false,
      global_role: "super_admin",
      has_admin_access: true,
      has_app_access: true,
      memberships: [],
      establishment_memberships: [],
    },
  }),
}));

vi.mock("@/components/admin/AdminToast", () => ({
  useAdminToast: () => ({ show: vi.fn() }),
}));

vi.mock("@/components/admin/AdminClienteActionsModals", () => ({
  DeleteClientAlertModal: () => null,
  BlockClientModal: () => null,
  WhatsAppClientModal: () => null,
  ClientHistoryModal: () => null,
  isUserBlockedActive: () => false,
  formatBlockedSummary: () => "",
}));

vi.mock("@/components/admin/UserRoleSelect", () => ({
  UserRoleSelect: () => <span />,
}));

vi.mock("@/components/admin/UserAssociationMembershipModal", () => ({
  UserAssociationMembershipModal: () => null,
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: (...args: any[]) => mockRpc(...args),
    from: (table: string) => {
      const chain: any = {
        select: (cols: string = "*") => {
          mockFromCalls.push({ table, selectArg: cols });
          return chain;
        },
        eq: () => chain,
        or: () => chain,
        in: () => chain,
        order: () => chain,
        limit: () => chain,
        maybeSingle: () => Promise.resolve({ data: null, error: null }),
        then: (resolve: any, reject?: any) =>
          Promise.resolve({
            data:
              table === "usuarios"
                ? [
                    {
                      id: "u-pf-1",
                      nome: "Cliente Ubatuba",
                      email: "cliente@ubatuba.test",
                      cpf: "12345678901",
                      tipo_pessoa: "PF",
                      role: "usuario",
                      status: "active",
                      created_at: "2026-12-10T10:00:00Z",
                    },
                  ]
                : [],
            error: null,
          }).then(resolve, reject),
      };
      return chain;
    },
  },
}));

import AdminClientesPage from "@/pages/admin/AdminClientesPage";

describe("v1.47.2 — Hotfix HTTP 400 em /admin/clientes (prestador_carro & waitlist) + SW v75", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFromCalls.length = 0;
    mockRpc.mockResolvedValue({ data: { associations: [], memberships: [] }, error: null });
  });

  it("1. AdminClientesPage consulta prestador_carro usando brand_model (nunca model) e não dispara query legada em waitlist", async () => {
    render(
      <MemoryRouter initialEntries={["/admin/clientes"]}>
        <AdminClientesPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getAllByText("Cliente Ubatuba").length).toBeGreaterThan(0);
    });

    const carroCalls = mockFromCalls.filter((c) => c.table === "prestador_carro");
    expect(carroCalls.length).toBeGreaterThanOrEqual(1);
    for (const c of carroCalls) {
      expect(c.selectArg).toContain("brand_model");
      expect(c.selectArg).not.toMatch(/\bmodel\b/);
    }

    const waitlistCalls = mockFromCalls.filter((c) => c.table === "waitlist");
    expect(waitlistCalls).toEqual([]);
  });

  it("2. Auditoria estática: AdminClientesPage, AdminClienteDetailPage e AdminCarrosDashboardPage não selecionam colunas inexistentes (model/rating/data_nascimento) e SW está em v75", () => {
    const clientesSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/admin/AdminClientesPage.tsx"),
      "utf8",
    );
    const detailSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/admin/AdminClienteDetailPage.tsx"),
      "utf8",
    );
    const carrosDashSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/admin/AdminCarrosDashboardPage.tsx"),
      "utf8",
    );

    expect(clientesSrc).not.toContain('.from("waitlist")');
    expect(clientesSrc).not.toMatch(/from\("prestador_carro"\)\.select\([^)]*\bmodel\b/);
    expect(detailSrc).not.toMatch(/from\("prestador_carro"\)\.select\([^)]*\bmodel\b/);
    expect(detailSrc).not.toMatch(/from\("prestador_mototaxi"\)\.select\([^)]*\bmodel\b/);
    expect(carrosDashSrc).not.toMatch(/from\("prestador_carro"\)\s*\.select\(\s*[^)]*\b(model|rating)\b/);

    const swSrc = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf8");
    const htmlSrc = fs.readFileSync(path.resolve(process.cwd(), "index.html"), "utf8");
    expect(swSrc).toContain("ubt-v105-prod-20261222");
    expect(htmlSrc).toContain("sw.js?v=20261222_v105");
  });
});
