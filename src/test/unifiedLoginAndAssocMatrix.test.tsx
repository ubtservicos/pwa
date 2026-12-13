import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, Navigate } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
  rpc: vi.fn(),
  from: vi.fn(),
  onAuthStateChange: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getUser: mocks.getUser,
      signInWithPassword: mocks.signInWithPassword,
      signOut: mocks.signOut,
      onAuthStateChange: mocks.onAuthStateChange,
    },
    rpc: mocks.rpc,
    from: mocks.from,
  },
}));

vi.mock("@/services/AnalyticsService", () => ({
  trackEvent: vi.fn(),
}));

vi.mock("@/services/LoggingService", () => ({
  logSystem: vi.fn(),
}));

import Login from "@/pages/Login";
import LgpdGuard from "@/components/app/LgpdGuard";
import { LegacyAssociacaoRedirect } from "@/components/associacao/AssociacaoRoute";
import { AdminLayout } from "@/layouts/AdminLayout";
import { AreaSwitcherDropdown } from "@/components/AreaSwitcherDropdown";
import BottomNav from "@/components/app/BottomNav";
import { UserRoleSelect } from "@/components/admin/UserRoleSelect";
import { UserAssociationMembershipModal } from "@/components/admin/UserAssociationMembershipModal";
import { clearAccessContextCache } from "@/hooks/useAccessContext";
import {
  resolvePostLoginDestination,
  resolveAdminDestination,
  getAvailableAreas,
  type AccessContextData,
} from "@/lib/accessControl";

function buildChain(result: { data?: any; error?: any }) {
  const promise = Promise.resolve({
    data: result.data ?? null,
    error: result.error ?? null,
  });
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    order: () => chain,
    limit: () => chain,
    single: () => promise,
    maybeSingle: () => promise,
    then: (resolve: any, reject: any) => promise.then(resolve, reject),
  };
  return chain;
}

function makeCtx(overrides: Partial<AccessContextData> = {}): AccessContextData {
  const isCnpj = overrides.is_cnpj ?? false;
  const globalRole = overrides.global_role ?? "usuario";
  const memberships = overrides.memberships ?? [];
  return {
    user_id: overrides.user_id ?? "user-1",
    email: overrides.email ?? "teste@ubt.com",
    nome: overrides.nome ?? "Usuário Teste",
    tipo_pessoa: isCnpj ? "PJ" : "PF",
    is_cnpj: isCnpj,
    global_role: globalRole,
    has_admin_access:
      overrides.has_admin_access ?? (globalRole !== "usuario" || memberships.length > 0),
    has_app_access: !isCnpj,
    memberships,
    pending_unlink_requests: overrides.pending_unlink_requests ?? [],
  };
}

describe("Nova Arquitetura de Acessos, Login Único (/login) e Matriz N:N (v1.16.0)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearAccessContextCache();
    mocks.signOut.mockResolvedValue({});
    mocks.onAuthStateChange.mockReturnValue({
      data: { subscription: { unsubscribe: vi.fn() } },
    });
    mocks.from.mockImplementation(() => buildChain({ data: null }));
    mocks.rpc.mockImplementation(() => Promise.resolve({ data: null, error: null }));
  });

  it("1. Roteamento pós-login PF vs. PJ: CPF sempre cai em /app/home (inclusive super_admin/gestao); CNPJ sempre cai direto na área Admin da Associação", async () => {
    const superAdminPf = makeCtx({
      user_id: "pf-super",
      is_cnpj: false,
      global_role: "super_admin",
    });
    expect(resolvePostLoginDestination(superAdminPf)).toBe("/app/home");
    expect(resolvePostLoginDestination(superAdminPf, { preLaunchMode: true })).toBe("/sou-fundador");
    expect(resolvePostLoginDestination(superAdminPf, { preLaunchMode: false })).toBe("/app/home");

    const gestorPf = makeCtx({
      user_id: "pf-gestor",
      is_cnpj: false,
      global_role: "usuario",
      memberships: [
        {
          membership_id: "m1",
          associacao_id: "assoc-moto",
          associacao_nome: "Associação Mototáxi Centro",
          categoria: "mototaxi",
          role: "gestao",
        },
      ],
    });
    expect(resolvePostLoginDestination(gestorPf)).toBe("/app/home");
    expect(resolvePostLoginDestination(gestorPf, { preLaunchMode: true })).toBe("/sou-fundador");
    expect(resolvePostLoginDestination(gestorPf, { preLaunchMode: false })).toBe("/app/home");
    expect(resolveAdminDestination(gestorPf)).toBe("/admin/mototaxistas/dashboard");

    const assocPj = makeCtx({
      user_id: "pj-coco",
      is_cnpj: true,
      global_role: "usuario",
      memberships: [
        {
          membership_id: "m2",
          associacao_id: "assoc-coco",
          associacao_nome: "Côco & Cia",
          categoria: "coleta_seletiva",
          role: "gestao",
        },
      ],
    });
    expect(resolvePostLoginDestination(assocPj)).toBe("/admin/coco");
    expect(assocPj.has_app_access).toBe(false);

    // Teste integrado no componente Login.tsx com CPF super_admin -> /app/home (bypass de pré-lançamento v1.34.1)
    mocks.signInWithPassword.mockResolvedValue({
      data: { user: { id: "pf-super", email: "super@ubt.com" } },
      error: null,
    });
    mocks.rpc.mockImplementation((fn: string) => {
      if (fn === "get_my_access_context") {
        return Promise.resolve({ data: superAdminPf, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={["/login"]}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/sou-fundador" element={<div>Sou Fundador PF</div>} />
          <Route path="/app/home" element={<div>App Home PF</div>} />
          <Route path="/admin" element={<div>Admin UBT</div>} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByPlaceholderText("seu@email.com"), {
      target: { value: "super@ubt.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("••••••••"), {
      target: { value: "senha123" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Entrar$/i }));

    await waitFor(() => {
      expect(screen.getByText("App Home PF")).toBeInTheDocument();
    });
    unmount();

    // Teste integrado no componente Login.tsx com CNPJ Associação -> /admin/coco
    mocks.rpc.mockImplementation((fn: string) => {
      if (fn === "get_my_access_context") {
        return Promise.resolve({ data: assocPj, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    });

    render(
      <MemoryRouter initialEntries={["/login"]}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/app/home" element={<div>App Home PF</div>} />
          <Route path="/admin/coco" element={<div>Admin Coleta Seletiva</div>} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByPlaceholderText("seu@email.com"), {
      target: { value: "coco@ubt.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("••••••••"), {
      target: { value: "senha123" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Entrar$/i }));

    await waitFor(() => {
      expect(screen.getByText("Admin Coleta Seletiva")).toBeInTheDocument();
    });
  });

  it("2. Bloqueio de CNPJ em /app/* (LgpdGuard) e redirecionamento de rotas legadas (/admin/login e /app/associacao/*)", async () => {
    const assocPj = makeCtx({
      user_id: "pj-moto",
      is_cnpj: true,
      memberships: [
        {
          membership_id: "m-moto",
          associacao_id: "assoc-moto",
          associacao_nome: "Associação Perequê",
          categoria: "mototaxi",
          role: "gestao",
        },
      ],
    });
    mocks.getUser.mockResolvedValue({
      data: { user: { id: "pj-moto", email: "moto@assoc.com" } },
      error: null,
    });
    mocks.from.mockImplementation((table: string) => {
      if (table === "usuarios") {
        return buildChain({ data: { role: "usuario", status: "active", is_blocked: false } });
      }
      return buildChain({ data: null });
    });
    mocks.rpc.mockImplementation((fn: string) => {
      if (fn === "get_my_access_context") {
        return Promise.resolve({ data: assocPj, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    });

    // 2A: LgpdGuard redireciona CNPJ tentando acessar /app/home para /admin/mototaxistas/dashboard
    const { unmount } = render(
      <MemoryRouter initialEntries={["/app/home"]}>
        <Routes>
          <Route
            path="/app/home"
            element={
              <LgpdGuard>
                <div>Conteúdo App Protegido</div>
              </LgpdGuard>
            }
          />
          <Route
            path="/admin/mototaxistas/dashboard"
            element={<div>Dashboard Mototaxi Oficial</div>}
          />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Dashboard Mototaxi Oficial")).toBeInTheDocument();
    });
    expect(screen.queryByText("Conteúdo App Protegido")).not.toBeInTheDocument();
    unmount();

    // 2B: /app/associacao/dashboard -> LegacyAssociacaoRedirect envia para /admin/mototaxistas/dashboard
    const { unmount: unmountLegacy } = render(
      <MemoryRouter initialEntries={["/app/associacao/dashboard"]}>
        <Routes>
          <Route path="/app/associacao/*" element={<LegacyAssociacaoRedirect />} />
          <Route
            path="/admin/mototaxistas/dashboard"
            element={<div>Rota Oficial Associação</div>}
          />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Rota Oficial Associação")).toBeInTheDocument();
    });
    unmountLegacy();

    // 2C: /admin/login redireciona exclusivamente para /login e AdminLoginPage.tsx foi removido
    expect(
      fs.existsSync(path.resolve(process.cwd(), "src/pages/admin/AdminLoginPage.tsx")),
    ).toBe(false);

    render(
      <MemoryRouter initialEntries={["/admin/login"]}>
        <Routes>
          <Route path="/admin/login" element={<Navigate to="/login" replace />} />
          <Route path="/login" element={<div>Login Único Ativo</div>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText("Login Único Ativo")).toBeInTheDocument();
  });

  it("3. Matriz de visibilidade no AdminLayout para super_admin, admin, financeiro, operator, moderador, marketing e gestao de associação", async () => {
    const cases: Array<{
      name: string;
      ctx: AccessContextData;
      initialPath: string;
      expandGroups?: string[];
      mustSee: string[];
      mustNotSee: string[];
      expectAssocBanner?: string;
    }> = [
      {
        name: "super_admin",
        ctx: makeCtx({ global_role: "super_admin" }),
        initialPath: "/admin/financeiro/fechamento",
        expandGroups: ["Financeiro"],
        mustSee: [
          "Sistema & Config",
          "Comunicação & Mkt",
          "Financeiro",
          "Fechamento & Repasses",
          "Logs Financeiros",
          "Compliance & Risco",
          "Wiki",
          "Coleta Seletiva",
        ],
        mustNotSee: [],
      },
      {
        name: "admin",
        ctx: makeCtx({ global_role: "admin" }),
        initialPath: "/admin",
        mustSee: [
          "Operações & Cadastro",
          "Comunicação & Mkt",
          "Financeiro",
          "Compliance & Risco",
          "Wiki",
          "Coleta Seletiva",
        ],
        mustNotSee: ["Sistema & Config"],
      },
      {
        name: "financeiro",
        ctx: makeCtx({ global_role: "financeiro" }),
        initialPath: "/admin/financeiro/fechamento",
        expandGroups: ["Financeiro"],
        mustSee: ["Financeiro", "Fechamento & Repasses", "Logs Financeiros"],
        mustNotSee: [
          "Operações & Cadastro",
          "Comunicação & Mkt",
          "Compliance & Risco",
          "Wiki",
          "Sistema & Config",
          "Coleta Seletiva",
        ],
      },
      {
        name: "operator",
        ctx: makeCtx({ global_role: "operator" }),
        initialPath: "/admin/clientes",
        expandGroups: ["Operações & Cadastro"],
        mustSee: [
          "Operações & Cadastro",
          "KYCs Pendentes",
          "Clientes",
          "Diaristas",
          "Mototaxistas",
          "Carros",
          "Ambulantes",
          "Coleta Seletiva",
        ],
        mustNotSee: [
          "Comunicação & Mkt",
          "Conteúdo",
          "Mensageria",
          "Captação & Afiliados",
          "Wiki",
          "Sistema & Config",
          "Financeiro",
        ],
      },
      {
        name: "moderador",
        ctx: makeCtx({ global_role: "moderador" }),
        initialPath: "/app/admin/documentos",
        expandGroups: ["Compliance & Risco"],
        mustSee: ["Compliance & Risco", "Auditoria de Docs", "Wiki"],
        mustNotSee: [
          "Logs Financeiros",
          "Financeiro",
          "Comunicação & Mkt",
          "Sistema & Config",
        ],
      },
      {
        name: "marketing",
        ctx: makeCtx({ global_role: "marketing" }),
        initialPath: "/admin/mensageria",
        expandGroups: ["Comunicação & Mkt"],
        mustSee: ["Comunicação & Mkt", "Mensageria", "Wiki"],
        mustNotSee: [
          "Conteúdo",
          "Financeiro",
          "Compliance & Risco",
          "Sistema & Config",
          "Fila de Espera (Waitlist)",
        ],
      },
      {
        name: "gestao-coleta",
        ctx: makeCtx({
          global_role: "usuario",
          memberships: [
            {
              membership_id: "mem-coco",
              associacao_id: "assoc-coco",
              associacao_nome: "Côco & Cia",
              categoria: "coleta_seletiva",
              role: "gestao",
            },
          ],
        }),
        initialPath: "/admin/coco",
        expandGroups: ["Coleta Seletiva"],
        mustSee: [
          "Coleta Seletiva",
          "Indicadores (Dashboard)",
          "Captação & Afiliados",
          "Configurações",
        ],
        mustNotSee: ["Sistema & Config", "Financeiro", "Wiki", "Diaristas"],
        expectAssocBanner: "Área Administrativa da Associação Côco & Cia",
      },
    ];

    for (const c of cases) {
      vi.clearAllMocks();
      clearAccessContextCache();
      mocks.getUser.mockResolvedValue({
        data: { user: { id: c.ctx.user_id, email: c.ctx.email } },
      });
      mocks.rpc.mockImplementation((fn: string) => {
        if (fn === "get_my_access_context") {
          return Promise.resolve({ data: c.ctx, error: null });
        }
        return Promise.resolve({ data: null, error: null });
      });

      const { unmount } = render(
        <MemoryRouter initialEntries={[c.initialPath]}>
          <AdminLayout>
            <div>Conteúdo {c.name}</div>
          </AdminLayout>
        </MemoryRouter>,
      );

      for (const groupLabel of c.expandGroups || []) {
        await waitFor(() => {
          expect(screen.getAllByText(groupLabel).length).toBeGreaterThanOrEqual(1);
        });
        const btn = screen.getAllByText(groupLabel).find((el) => el.closest("button"))?.closest("button");
        fireEvent.click(btn || screen.getAllByText(groupLabel)[0]);
      }

      for (const label of c.mustSee) {
        await waitFor(() => {
          expect(screen.getAllByText(label).length).toBeGreaterThanOrEqual(1);
        });
      }
      for (const hiddenLabel of c.mustNotSee) {
        expect(screen.queryByText(hiddenLabel)).not.toBeInTheDocument();
      }
      if (c.expectAssocBanner) {
        const banner = screen.getByTestId("association-admin-banner");
        expect(banner).toHaveTextContent(c.expectAssocBanner);
      }
      unmount();
    }
  });

  it("4. Switcher Mobile (BottomNav aba Admin) e Desktop (AreaSwitcherDropdown): PF vê App + áreas; CNPJ nunca vê opção App", async () => {
    const pfMulti = makeCtx({
      user_id: "pf-multi",
      email: "fepasantander@gmail.com",
      is_cnpj: false,
      global_role: "admin",
      memberships: [
        {
          membership_id: "m1",
          associacao_id: "a1",
          associacao_nome: "Côco & Cia",
          categoria: "coleta_seletiva",
          role: "gestao",
        },
      ],
    });

    const areasPf = getAvailableAreas(pfMulti);
    expect(areasPf.some((a) => a.kind === "app")).toBe(true);
    expect(areasPf.some((a) => a.kind === "admin_ubt")).toBe(true);
    expect(areasPf.some((a) => a.kind === "association")).toBe(true);

    // 4A: BottomNav mostra aba Admin para PF na allowlist/super_admin e navega direto para /admin em 1 clique (v1.34.2)
    mocks.rpc.mockImplementation((fn: string) => {
      if (fn === "get_my_access_context") {
        return Promise.resolve({ data: pfMulti, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    });

    const { unmount: unmountNav } = render(
      <MemoryRouter initialEntries={["/app/home"]}>
        <Routes>
          <Route path="/app/home" element={<BottomNav />} />
          <Route path="/admin" element={<div data-testid="admin-root-dest">Painel Admin UBT</div>} />
        </Routes>
      </MemoryRouter>,
    );

    const adminTab = await screen.findByTestId("bottom-nav-admin-tab");
    expect(adminTab).toBeInTheDocument();
    fireEvent.click(adminTab);

    expect(await screen.findByTestId("admin-root-dest")).toHaveTextContent("Painel Admin UBT");
    unmountNav();

    // 4B: AreaSwitcherDropdown PF inclui App (Visão Usuário); CNPJ NÃO inclui App
    const { unmount: unmountPfDrop } = render(
      <MemoryRouter initialEntries={["/admin"]}>
        <AreaSwitcherDropdown accessContext={pfMulti} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId("area-switcher-trigger"));
    expect(screen.getByTestId("area-switcher-menu")).toHaveTextContent("App (Visão Usuário)");
    expect(screen.getByTestId("area-switcher-menu")).toHaveTextContent("Admin UBT");
    expect(screen.getByTestId("area-switcher-menu")).toHaveTextContent("Côco & Cia");
    unmountPfDrop();

    const pjOnly = makeCtx({
      user_id: "pj-only",
      is_cnpj: true,
      global_role: "usuario",
      memberships: [
        {
          membership_id: "m-pj",
          associacao_id: "a-pj",
          associacao_nome: "Côco & Cia",
          categoria: "coleta_seletiva",
          role: "gestao",
        },
      ],
    });
    expect(getAvailableAreas(pjOnly).some((a) => a.kind === "app")).toBe(false);

    render(
      <MemoryRouter initialEntries={["/admin/coco"]}>
        <AreaSwitcherDropdown accessContext={pjOnly} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId("area-switcher-trigger"));
    expect(screen.getByTestId("area-switcher-menu")).not.toHaveTextContent("App (Visão Usuário)");
    expect(screen.getByTestId("area-switcher-menu")).toHaveTextContent("Côco & Cia");
  });

  it("5. UserRoleSelect e UserAssociationMembershipModal: atualização de role e bloqueio NICHE_CONFLICT com botão Solicitar Desvinculação", async () => {
    // 5A: UserRoleSelect bloqueia edição para não-super_admin e para a própria conta; permite para super_admin
    const onUpdated = vi.fn();
    mocks.rpc.mockImplementation((fn: string, params?: any) => {
      if (fn === "admin_update_user_role") {
        return Promise.resolve({
          data: { ok: true, new_role: params?.p_new_role },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    const { rerender } = render(
      <UserRoleSelect userId="u-2" currentRole="usuario" canEdit={false} isSelf={false} />,
    );
    expect(screen.getByTestId("user-role-badge-u-2")).toHaveTextContent("Usuário");
    expect(screen.queryByTestId("user-role-select-u-2")).not.toBeInTheDocument();

    rerender(
      <UserRoleSelect userId="u-2" currentRole="usuario" canEdit={true} isSelf={true} />,
    );
    expect(screen.getByTestId("user-role-badge-u-2")).toBeInTheDocument();

    rerender(
      <UserRoleSelect
        userId="u-2"
        currentRole="usuario"
        canEdit={true}
        isSelf={false}
        onUpdated={onUpdated}
      />,
    );
    fireEvent.change(screen.getByTestId("user-role-select-u-2"), {
      target: { value: "financeiro" },
    });

    await waitFor(() => {
      expect(mocks.rpc).toHaveBeenCalledWith("admin_update_user_role", {
        p_user_id: "u-2",
        p_new_role: "financeiro",
      });
      expect(onUpdated).toHaveBeenCalledWith("financeiro");
    });

    // 5B: UserAssociationMembershipModal trata NICHE_CONFLICT e dispara request_association_unlink
    mocks.rpc.mockImplementation((fn: string) => {
      if (fn === "admin_upsert_association_membership") {
        return Promise.resolve({
          data: {
            ok: false,
            error_code: "NICHE_CONFLICT",
            message:
              "Este usuário não pode se vincular à associação Associação Centro (mototaxi) porque já está vinculado à associação Associação Perequê.",
            current_membership_id: "mem-1",
            current_associacao_id: "assoc-1",
            current_associacao_nome: "Associação Perequê",
            target_associacao_id: "assoc-2",
            target_associacao_nome: "Associação Centro",
            categoria: "mototaxi",
          },
          error: null,
        });
      }
      if (fn === "request_association_unlink") {
        return Promise.resolve({
          data: { ok: true, request_id: "req-1", status: "pendente" },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    render(
      <UserAssociationMembershipModal
        isOpen={true}
        userId="u-2"
        userName="Carlos Mototaxista"
        canManage={true}
        associations={[
          { id: "assoc-1", nome: "Associação Perequê", categoria: "mototaxi" },
          { id: "assoc-2", nome: "Associação Centro", categoria: "mototaxi" },
        ]}
        memberships={[
          {
            membership_id: "mem-1",
            associacao_id: "assoc-1",
            associacao_nome: "Associação Perequê",
            categoria: "mototaxi",
            role: "colaborador",
          },
        ]}
        onClose={vi.fn()}
        onChanged={vi.fn()}
      />,
    );

    const assocSelect = await screen.findByLabelText("Selecionar Associação");
    fireEvent.change(assocSelect, { target: { value: "assoc-2" } });
    fireEvent.click(screen.getByRole("button", { name: /Salvar Vínculo/i }));

    const conflictAlert = await screen.findByTestId("niche-conflict-alert");
    expect(conflictAlert).toHaveTextContent("Associação Perequê");
    expect(conflictAlert).toHaveTextContent("Associação Centro");

    const unlinkBtn = screen.getByTestId("request-unlink-btn");
    expect(unlinkBtn).toHaveTextContent("Solicitar Desvinculação de Associação Perequê");
    fireEvent.click(unlinkBtn);

    await waitFor(() => {
      expect(mocks.rpc).toHaveBeenCalledWith("request_association_unlink", {
        p_current_membership_id: "mem-1",
        p_target_associacao_id: "assoc-2",
        p_reason: expect.any(String),
      });
    });
  });

  it("6. Contrato SQL da migração 20261203120000: 7 roles, association_memberships, unique index de nicho, association_unlink_requests, Côco & Cia e RPCs", () => {
    const migrationPath = path.resolve(
      process.cwd(),
      "supabase/migrations/20261203120000_unified_roles_and_association_matrix.sql",
    );
    const sql = fs.readFileSync(migrationPath, "utf8");

    expect(sql).toMatch(
      /role IN \('usuario', 'super_admin', 'admin', 'financeiro', 'operator', 'moderador', 'marketing'\)/,
    );
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS public\.association_memberships/i);
    expect(sql).toMatch(/idx_assoc_memberships_user_categoria_active/i);
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS public\.association_unlink_requests/i);
    expect(sql).toMatch(/'coleta_seletiva'/);
    expect(sql).toMatch(/'Côco & Cia'/);
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.get_my_access_context\(\)/i);
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.admin_update_user_role\(/i);
    expect(sql).toMatch(
      /CREATE OR REPLACE FUNCTION public\.admin_upsert_association_membership\(/i,
    );
    expect(sql).toMatch(/NICHE_CONFLICT/);
    expect(sql).toMatch(
      /CREATE OR REPLACE FUNCTION public\.admin_remove_association_membership\(/i,
    );
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.request_association_unlink\(/i);
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.admin_resolve_association_unlink\(/i);
    expect(sql).toMatch(/NOTIFY pgrst, 'reload schema'/i);
  });
});
