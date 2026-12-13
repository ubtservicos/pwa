import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";
import { isEntidadePJ } from "@/lib/entityClassification";

const mockFrom = vi.fn();
const mockRpc = vi.fn();

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({
    loading: false,
    refresh: vi.fn(),
    context: {
      user_id: "sa-1",
      email: "ubt.servicos@gmail.com",
      nome: "Super Admin",
      tipo_pessoa: "PF",
      is_cnpj: false,
      global_role: "super_admin",
      has_admin_access: true,
      has_app_access: true,
      memberships: [],
      pending_unlink_requests: [],
    },
  }),
}));

vi.mock("@/components/admin/AdminToast", () => ({
  useAdminToast: () => ({ show: vi.fn() }),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (...args: any[]) => mockFrom(...args),
    rpc: (...args: any[]) => mockRpc(...args),
  },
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
  UserRoleSelect: () => <span data-testid="user-role-select-stub" />,
}));

vi.mock("@/components/admin/UserAssociationMembershipModal", () => ({
  UserAssociationMembershipModal: () => null,
}));

import AdminClientesPage from "@/pages/admin/AdminClientesPage";

function buildChain(rows: any[]) {
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    or: () => chain,
    order: () => chain,
    limit: () => chain,
    then: (resolve: any) => Promise.resolve({ data: rows, error: null }).then(resolve),
  };
  return chain;
}

describe("v1.18.1 — PF x PJ phone collision prevention & exact partition Clientes ∪ Entidades = 100%", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRpc.mockResolvedValue({ data: { associations: [], memberships: [] }, error: null });
  });

  it("1. isEntidadePJ generates an exact partition (Clientes + Entidades = 100%, intersection = 0)", () => {
    const sample = [
      { id: "pf-1", tipo_pessoa: "PF", cnpj: null, metadata: { tipo_cadastro: "pf" } },
      { id: "pf-2", tipo_pessoa: null, cnpj: "", metadata: {} },
      { id: "pj-1", tipo_pessoa: "PJ", cnpj: "48986033000189", metadata: { tipo_cadastro: "pj" } },
      { id: "pj-2", tipo_pessoa: "PF", cnpj: "50505050505050", metadata: { tipo_cadastro: "pj" } },
      { id: "pj-3", tipo_pessoa: "PF", cnpj: null, metadata: { tipo_cadastro: "PJ" } },
    ];

    const clientes = sample.filter((u) => !isEntidadePJ(u));
    const entidades = sample.filter((u) => isEntidadePJ(u));
    const intersection = clientes.filter((c) => entidades.some((e) => e.id === c.id));

    expect(clientes.map((u) => u.id)).toEqual(["pf-1", "pf-2"]);
    expect(entidades.map((u) => u.id)).toEqual(["pj-1", "pj-2", "pj-3"]);
    expect(clientes.length + entidades.length).toBe(sample.length);
    expect(intersection.length).toBe(0);
  });

  it("2. AdminClientesPage renders Carolina Veloso (PF) even when a PJ waitlist row shares the exact same phone (11) 97362-2368", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "usuarios") {
        return buildChain([
          {
            id: "c6d18cf6-5002-45ed-896a-e59a8a268740",
            nome: "Carolina Veloso",
            email: "ocvelosoambiental@gmail.com",
            cpf: "41485501890",
            cnpj: null,
            telefone: "(11) 97362-2368",
            tipo_pessoa: "PF",
            role: "usuario",
            referral_code: "carolina-veloso",
            status: "ativo",
            created_at: "2026-12-03T21:14:26Z",
          },
          {
            id: "f815934e-f889-483c-80c8-61e8c61aded3",
            nome: "Cooperativa Côco & Cia",
            email: "cocoeciacooperativa@gmail.com",
            cpf: null,
            cnpj: "48986033000189",
            telefone: "(11) 97362-2368",
            tipo_pessoa: "PJ",
            role: "usuario",
            referral_code: "cocoecia",
            status: "ativo",
            created_at: "2026-11-10T17:22:01Z",
          },
        ]);
      }
      if (table === "waitlist") {
        return buildChain([
          {
            id: "fd276966-def2-4c1c-ad87-b171f88ee01c",
            user_id: "f815934e-f889-483c-80c8-61e8c61aded3",
            email: "cocoeciacooperativa@gmail.com",
            telefone: "(11) 97362-2368",
            tipo_pessoa: "PJ",
            tipo_cadastro: "pj",
            cnpj: "48986033000189",
            referral_code: "cocoecia",
            status: "approved",
          },
        ]);
      }
      return buildChain([]);
    });

    render(
      <MemoryRouter initialEntries={["/admin/clientes"]}>
        <AdminClientesPage />
      </MemoryRouter>,
    );

    const carolMatches = await screen.findAllByText("Carolina Veloso");
    expect(carolMatches.length).toBeGreaterThan(0);
    expect(screen.queryByText("Cooperativa Côco & Cia")).toBeNull();
  });

  it("3. CadastroForm does NOT use destructive onConflict: 'telefone' upsert nor legacy waitlist insert (v1.40.0 direct signup)", () => {
    const cadastroSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/CadastroForm.tsx"),
      "utf8",
    );
    expect(cadastroSrc).not.toMatch(/onConflict:\s*["']telefone["']/);
    expect(cadastroSrc).not.toContain('.from("waitlist")');
  });

  it("4. SQL migration 20261204160000 contract enforces PF/PJ phone segregation and Carolina/Côco restoration", () => {
    const migrationSql = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261204160000_fix_pf_pj_phone_collision_and_sync.sql",
      ),
      "utf8",
    );
    expect(migrationSql).toContain("idx_usuarios_telefone_tipo_pessoa_unique");
    expect(migrationSql).toContain("idx_waitlist_telefone_tipo_pessoa_unique");
    expect(migrationSql).toContain("DROP CONSTRAINT IF EXISTS waitlist_telefone_key");
    expect(migrationSql).toContain("DROP CONSTRAINT IF EXISTS usuarios_telefone_key");
    expect(migrationSql).toContain("c6d18cf6-5002-45ed-896a-e59a8a268740");
    expect(migrationSql).toContain("f815934e-f889-483c-80c8-61e8c61aded3");
    expect(migrationSql).toContain("restore_pf_pj_phone_collision");
  });
});
