import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";
import { translateFriendlySignupError } from "@/lib/friendlyAuthErrors";

// Mocks for AdminLayout & detail pages
const mockUseAccessContext = vi.fn();
const mockRpc = vi.fn();
const mockFrom = vi.fn();
const mockToastShow = vi.fn();

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => mockUseAccessContext(),
  clearAccessContextCache: vi.fn(),
}));

vi.mock("@/components/admin/AdminToast", () => ({
  AdminToastProvider: ({ children }: any) => children,
  useAdminToast: () => ({ show: mockToastShow }),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "u-1", email: "super@ubt.com.br" } } }),
      getSession: vi.fn().mockResolvedValue({ data: { session: { user: { id: "u-1" } } } }),
      signOut: vi.fn().mockResolvedValue({}),
      onAuthStateChange: vi.fn().mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
    rpc: (...args: any[]) => mockRpc(...args),
    from: (...args: any[]) => mockFrom(...args),
  },
}));

vi.mock("@/components/admin/AdminPixQuickEditor", () => ({
  default: () => <div data-testid="pix-quick-editor-stub" />,
}));

vi.mock("@/components/admin/AdminClienteActionsModals", () => ({
  DeleteClientAlertModal: () => null,
  BlockClientModal: () => null,
  WhatsAppClientModal: () => null,
  ClientHistoryModal: () => null,
  isUserBlockedActive: () => false,
  formatBlockedSummary: () => "",
}));

import { AdminLayout } from "@/layouts/AdminLayout";
import AdminEntidadeDetailPage from "@/pages/admin/AdminEntidadeDetailPage";
import AdminClienteDetailPage from "@/pages/admin/AdminClienteDetailPage";

function buildChain(resolvedData: any) {
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    neq: () => chain,
    in: () => chain,
    is: () => chain,
    not: () => chain,
    ilike: () => chain,
    or: () => chain,
    limit: () => chain,
    order: () => chain,
    maybeSingle: () => Promise.resolve({ data: resolvedData, error: null }),
    single: () => Promise.resolve({ data: resolvedData, error: null }),
    then: (resolve: any) => Promise.resolve({ data: resolvedData ? [resolvedData] : [], error: null }).then(resolve),
  };
  return chain;
}

describe("v1.18.0 — Friendly signup errors, Admin sidebar, UTF-8 migration & super_admin edit mode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRpc.mockResolvedValue({ data: [], error: null });
  });

  describe("1. translateFriendlySignupError", () => {
    it("translates idx_waitlist_email_unique without exposing raw SQL/constraint text", () => {
      const res = translateFriendlySignupError({
        code: "23505",
        message: 'duplicate key value violates unique constraint "idx_waitlist_email_unique"',
      });
      expect(res.isDuplicate).toBe(true);
      expect(res.showLoginShortcut).toBe(true);
      expect(res.message).toContain("e-mail");
      expect(res.message.toLowerCase()).not.toContain("duplicate key");
      expect(res.message.toLowerCase()).not.toContain("constraint");
      expect(res.message.toLowerCase()).not.toContain("idx_waitlist");
    });

    it("translates CPF and CNPJ duplicate constraints cleanly", () => {
      const cpfRes = translateFriendlySignupError({
        code: "23505",
        message: 'duplicate key value violates unique constraint "usuarios_cpf_key"',
      });
      expect(cpfRes.isDuplicate).toBe(true);
      expect(cpfRes.showLoginShortcut).toBe(true);
      expect(cpfRes.message).toContain("CPF");

      const cnpjRes = translateFriendlySignupError({
        code: "23505",
        message: 'duplicate key value violates unique constraint "usuarios_cnpj_key"',
      });
      expect(cnpjRes.isDuplicate).toBe(true);
      expect(cnpjRes.showLoginShortcut).toBe(true);
      expect(cnpjRes.message).toContain("CNPJ");
    });
  });

  describe("2. AdminLayout sidebar: Wiki last, 100% collapsed by default, 'Comunicação & Mkt'", () => {
    it("starts with all groups collapsed, shows 'Comunicação & Mkt', and places 'Wiki' last", async () => {
      mockUseAccessContext.mockReturnValue({
        loading: false,
        refresh: vi.fn(),
        context: {
          user_id: "sa-1",
          email: "super@ubt.com.br",
          nome: "Super Admin",
          tipo_pessoa: "PF",
          is_cnpj: false,
          global_role: "super_admin",
          has_admin_access: true,
          has_app_access: true,
          memberships: [],
          pending_unlink_requests: [],
        },
      });

      const { container } = render(
        <MemoryRouter initialEntries={["/admin"]}>
          <AdminLayout>
            <div>Conteúdo Admin</div>
          </AdminLayout>
        </MemoryRouter>,
      );

      // Renamed label
      await screen.findByText("Comunicação & Mkt");
      expect(screen.queryByText("Comunicação & Marketing")).toBeNull();

      // Starts 100% collapsed: child links like "Mapa Operacional" or "Fechamento & Repasses" must NOT be visible initially
      expect(screen.queryByText("Mapa Operacional")).toBeNull();
      expect(screen.queryByText("Fechamento & Repasses")).toBeNull();
      expect(screen.queryByText("Configurações & Equipe")).toBeNull();

      // Wiki must be the absolute last group in the nav
      const nav = container.querySelector("nav");
      expect(nav).toBeTruthy();
      const groupButtons = Array.from(nav!.querySelectorAll("button")).map((b) =>
        (b.textContent || "").trim(),
      );
      expect(groupButtons.length).toBeGreaterThan(5);
      expect(groupButtons[groupButtons.length - 1]).toContain("Wiki");

      // Clicking a group expands it on demand
      fireEvent.click(screen.getByText("Coleta Seletiva"));
      expect(screen.getByText("Mapa Operacional")).toBeTruthy();
    });
  });

  describe("3. Exclusive super_admin edit mode on AdminEntidadeDetailPage & AdminClienteDetailPage", () => {
    it("renders 'Editar Dados' and calls superadmin_update_entidade_details for super_admin", async () => {
      mockUseAccessContext.mockReturnValue({
        loading: false,
        refresh: vi.fn(),
        context: {
          user_id: "sa-1",
          email: "super@ubt.com.br",
          nome: "Super Admin",
          tipo_pessoa: "PF",
          is_cnpj: false,
          global_role: "super_admin",
          has_admin_access: true,
          has_app_access: true,
          memberships: [],
          pending_unlink_requests: [],
        },
      });

      mockFrom.mockImplementation((table: string) => {
        if (table === "usuarios") {
          return buildChain({
            id: "ent-1",
            tipo_pessoa: "PJ",
            razao_social: "Associação Teste LTDA",
            nome: "Associação Teste",
            cnpj: "12345678000199",
            email: "contato@associacao.org",
            telefone: "12999990000",
            responsavel_legal: "Maria Silva",
            bairro: "Itaguá",
            created_at: "2026-01-01T00:00:00Z",
          });
        }
        return buildChain(null);
      });

      mockRpc.mockImplementation((fnName: string) => {
        if (fnName === "superadmin_update_entidade_details") {
          return Promise.resolve({
            data: {
              ok: true,
              user_id: "ent-1",
              usuario: {
                id: "ent-1",
                tipo_pessoa: "PJ",
                razao_social: "Associação Atualizada LTDA",
                nome: "Associação Atualizada",
                cnpj: "12345678000199",
                email: "contato@associacao.org",
                telefone: "12999990000",
                responsavel_legal: "Maria Silva",
                bairro: "Itaguá",
                created_at: "2026-01-01T00:00:00Z",
              },
            },
            error: null,
          });
        }
        return Promise.resolve({ data: [], error: null });
      });

      render(
        <MemoryRouter initialEntries={["/admin/entidades/ent-1"]}>
          <Routes>
            <Route path="/admin/entidades/:id" element={<AdminEntidadeDetailPage />} />
          </Routes>
        </MemoryRouter>,
      );

      const editBtn = await screen.findByTestId("superadmin-edit-entidade-btn");
      expect(editBtn).toBeTruthy();

      fireEvent.click(editBtn);
      expect(screen.getByTestId("superadmin-edit-entidade-panel")).toBeTruthy();

      fireEvent.click(screen.getByTestId("superadmin-save-entidade-btn"));
      await waitFor(() => {
        expect(mockRpc).toHaveBeenCalledWith(
          "superadmin_update_entidade_details",
          expect.objectContaining({ p_user_id: "ent-1" }),
        );
      });
    });

    it("hides 'Editar Dados' on AdminEntidadeDetailPage for non-super_admin (admin)", async () => {
      mockUseAccessContext.mockReturnValue({
        loading: false,
        refresh: vi.fn(),
        context: {
          user_id: "adm-1",
          email: "admin@ubt.com.br",
          nome: "Admin Comum",
          tipo_pessoa: "PF",
          is_cnpj: false,
          global_role: "admin",
          has_admin_access: true,
          has_app_access: true,
          memberships: [],
          pending_unlink_requests: [],
        },
      });

      mockFrom.mockImplementation((table: string) => {
        if (table === "usuarios") {
          return buildChain({
            id: "ent-1",
            tipo_pessoa: "PJ",
            razao_social: "Associação Teste LTDA",
            nome: "Associação Teste",
            cnpj: "12345678000199",
            email: "contato@associacao.org",
            created_at: "2026-01-01T00:00:00Z",
          });
        }
        return buildChain(null);
      });

      render(
        <MemoryRouter initialEntries={["/admin/entidades/ent-1"]}>
          <Routes>
            <Route path="/admin/entidades/:id" element={<AdminEntidadeDetailPage />} />
          </Routes>
        </MemoryRouter>,
      );

      const matches = await screen.findAllByText("Associação Teste LTDA");
      expect(matches.length).toBeGreaterThan(0);
      expect(screen.queryByTestId("superadmin-edit-entidade-btn")).toBeNull();
    });

    it("renders 'Editar Dados' for super_admin and hides it for operator on AdminClienteDetailPage", async () => {
      mockFrom.mockImplementation((table: string) => {
        if (table === "usuarios") {
          return buildChain({
            id: "cli-1",
            tipo_pessoa: "PF",
            nome: "João Cliente",
            email: "joao@teste.com",
            cpf: "12345678901",
            telefone: "12988887777",
            role: "usuario",
            created_at: "2026-01-01T00:00:00Z",
          });
        }
        return buildChain(null);
      });

      // First: operator -> hidden
      mockUseAccessContext.mockReturnValue({
        loading: false,
        refresh: vi.fn(),
        context: {
          user_id: "op-1",
          email: "op@ubt.com.br",
          nome: "Operador",
          tipo_pessoa: "PF",
          is_cnpj: false,
          global_role: "operator",
          has_admin_access: true,
          has_app_access: true,
          memberships: [],
          pending_unlink_requests: [],
        },
      });

      const { unmount } = render(
        <MemoryRouter initialEntries={["/admin/clientes/cli-1"]}>
          <Routes>
            <Route path="/admin/clientes/:id" element={<AdminClienteDetailPage />} />
          </Routes>
        </MemoryRouter>,
      );

      const clienteMatches = await screen.findAllByText("João Cliente");
      expect(clienteMatches.length).toBeGreaterThan(0);
      expect(screen.queryByTestId("superadmin-edit-cliente-btn")).toBeNull();
      unmount();

      // Second: super_admin -> visible & calls RPC
      mockUseAccessContext.mockReturnValue({
        loading: false,
        refresh: vi.fn(),
        context: {
          user_id: "sa-1",
          email: "super@ubt.com.br",
          nome: "Super Admin",
          tipo_pessoa: "PF",
          is_cnpj: false,
          global_role: "super_admin",
          has_admin_access: true,
          has_app_access: true,
          memberships: [],
          pending_unlink_requests: [],
        },
      });

      mockRpc.mockImplementation((fnName: string) => {
        if (fnName === "superadmin_update_cliente_details") {
          return Promise.resolve({
            data: {
              ok: true,
              user_id: "cli-1",
              usuario: {
                id: "cli-1",
                tipo_pessoa: "PF",
                nome: "João Atualizado",
                email: "joao@teste.com",
                cpf: "12345678901",
                telefone: "12988887777",
                role: "usuario",
                created_at: "2026-01-01T00:00:00Z",
              },
            },
            error: null,
          });
        }
        return Promise.resolve({ data: [], error: null });
      });

      render(
        <MemoryRouter initialEntries={["/admin/clientes/cli-1"]}>
          <Routes>
            <Route path="/admin/clientes/:id" element={<AdminClienteDetailPage />} />
          </Routes>
        </MemoryRouter>,
      );

      const editBtn = await screen.findByTestId("superadmin-edit-cliente-btn");
      fireEvent.click(editBtn);
      expect(screen.getByTestId("superadmin-edit-cliente-panel")).toBeTruthy();

      fireEvent.click(screen.getByTestId("superadmin-save-cliente-btn"));
      await waitFor(() => {
        expect(mockRpc).toHaveBeenCalledWith(
          "superadmin_update_cliente_details",
          expect.objectContaining({ p_user_id: "cli-1" }),
        );
      });
    });
  });

  describe("4. SQL migration 20261204120000 contract", () => {
    it("contains UTF-8 cleanup, unique index, and both strict super_admin RPCs", () => {
      const migrationPath = path.resolve(
        process.cwd(),
        "supabase/migrations/20261204120000_utf8_agenda_cleanup_and_superadmin_profile_edit.sql",
      );
      const sql = fs.readFileSync(migrationPath, "utf8");
      expect(sql).toContain("idx_coco_agenda_bairros_unique_dia_bairro");
      expect(sql).toContain("superadmin_update_entidade_details");
      expect(sql).toContain("superadmin_update_cliente_details");
      expect(sql).toContain("is_strict_super_admin()");
      expect(sql).toContain("42501");
    });
  });
});
