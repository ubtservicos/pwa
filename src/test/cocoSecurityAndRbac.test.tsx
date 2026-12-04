import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
  rpc: vi.fn(),
  from: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getUser: mocks.getUser,
      signInWithPassword: mocks.signInWithPassword,
      signOut: mocks.signOut,
    },
    rpc: mocks.rpc,
    from: mocks.from,
  },
}));

import { AdminLayout } from "@/layouts/AdminLayout";
import { AdminRoute } from "@/components/admin/AdminRoute";
import Login from "@/pages/Login";
import { clearAccessContextCache } from "@/hooks/useAccessContext";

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

describe("Blindagem de Segurança, RLS e RBAC — Vertical Côco & Cia (Fase 1 — v1.12.0)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearAccessContextCache();
    mocks.signOut.mockResolvedValue({});
  });

  it("1. Contrato SQL/RLS da migração 20261128160000: zero policies abertas, zero user_metadata, Realtime, bucket coco-pontos e bloqueio anti-escalação", () => {
    const migrationPath = path.resolve(
      process.cwd(),
      "supabase/migrations/20261128160000_coco_security_db_hardening.sql",
    );
    const sql = fs.readFileSync(migrationPath, "utf8");

    // Schema versioning + Realtime
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS public\.coco_pontos/i);
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS public\.coco_colaboradores/i);
    expect(sql).toMatch(/ALTER PUBLICATION supabase_realtime ADD TABLE public\.coco_pontos/i);
    expect(sql).toMatch(/ALTER PUBLICATION supabase_realtime ADD TABLE public\.coco_caminhoes/i);

    // Removes vulnerable is_coco_admin() & never relies on user_metadata for RBAC
    expect(sql).toMatch(/DROP FUNCTION IF EXISTS public\.is_coco_admin\(\)/i);
    expect(sql).not.toMatch(/auth\.jwt\(\)\s*->\s*'user_metadata'\s*->>\s*'role'/i);

    // Canonical functions + vanity slug RPC
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.is_coco_alta_gestao\(\)/i);
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.is_coco_operacional\(\)/i);
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.resolve_padrinho_by_vanity_slug\(/i);

    // Must NOT recreate open write policies
    expect(sql).not.toMatch(/CREATE POLICY\s+"?Auth_Write_Coco_Config"?/i);
    expect(sql).not.toMatch(/CREATE POLICY\s+"?Auth_Write_Coco_Caminhoes"?/i);
    expect(sql).not.toMatch(/CREATE POLICY\s+"?Admin_Full_Access_coco_agenda"?/i);
    expect(sql).not.toMatch(/CREATE POLICY\s+"?Admin_Full_Access_coco_manuais"?/i);

    // Unblocks coco_agenda_bairros writes + secures entidades bucket + creates private coco-pontos bucket
    expect(sql).toMatch(/CREATE POLICY coco_agenda_bairros_manage_operacional/i);
    expect(sql).toMatch(/DROP POLICY IF EXISTS "Auth_Insert_Entidades_Bucket"/i);
    expect(sql).toMatch(/DROP POLICY IF EXISTS "Auth_Update_Entidades_Bucket"/i);
    expect(sql).toMatch(/'coco-pontos'/);

    // Privilege escalation block in gerenciar_vinculo_colaborador_coco
    expect(sql).toMatch(/IF NOT v_caller_alta_gestao THEN/);
    expect(sql).toMatch(/v_colab\.perfil = 'alta_gestao' OR v_perfil = 'alta_gestao'/);
    expect(sql).toMatch(/USING ERRCODE = '42501'/);
    expect(sql).toMatch(/INSERT INTO public\.admin_audit_logs/);
  });

  it("2. Isolamento RBAC: gestor de Associação de qualquer categoria é bloqueado em /admin/coco/* e redirecionado ao próprio dashboard", async () => {
    const categories: Array<{ cat: string; expectedHome: string }> = [
      { cat: "mototaxi", expectedHome: "Home Mototaxi" },
      { cat: "carro", expectedHome: "Home Carros" },
      { cat: "ambulante", expectedHome: "Home Ambulantes" },
      { cat: "diarista", expectedHome: "Home Diaristas" },
    ];

    for (const { cat, expectedHome } of categories) {
      vi.clearAllMocks();
      mocks.getUser.mockResolvedValue({
        data: { user: { id: `assoc-${cat}`, email: `${cat}@assoc.ubt` } },
      });
      mocks.from.mockImplementation((table: string) => {
        if (table === "profiles") {
          return buildChain({ data: { role: "associacao", name: `Gestor ${cat}` } });
        }
        return buildChain({ data: null });
      });
      mocks.rpc.mockImplementation((fn: string) => {
        if (fn === "get_my_association_scope") {
          return Promise.resolve({
            data: { associacao_categoria: cat },
            error: null,
          });
        }
        return Promise.resolve({ data: null, error: null });
      });

      const { unmount } = render(
        <MemoryRouter initialEntries={["/admin/coco/mapa-operacional"]}>
          <Routes>
            <Route
              path="/admin/coco/mapa-operacional"
              element={
                <AdminRoute
                  allowedRoles={[
                    "cocoecia-colaborador",
                    "cocoecia",
                    "cocoecia-dirigentes",
                    "operator",
                    "admin",
                    "super_admin",
                    "superadmin",
                  ]}
                >
                  <div>Mapa Coco Protegido</div>
                </AdminRoute>
              }
            />
            <Route path="/admin/mototaxistas/dashboard" element={<div>Home Mototaxi</div>} />
            <Route path="/admin/carros" element={<div>Home Carros</div>} />
            <Route path="/admin/ambulantes/dashboard" element={<div>Home Ambulantes</div>} />
            <Route path="/admin/diaristas/dashboard" element={<div>Home Diaristas</div>} />
          </Routes>
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByText(expectedHome)).toBeInTheDocument();
      });
      expect(screen.queryByText("Mapa Coco Protegido")).not.toBeInTheDocument();
      unmount();
    }
  });

  it("3. RBAC cocoecia-colaborador: vê apenas os 5 itens operacionais no AdminLayout e é redirecionado de /admin/coco para /admin/coco/mapa-operacional sem lockout", async () => {
    mocks.getUser.mockResolvedValue({
      data: { user: { id: "colab-1", email: "colab@cocoecia.ubt" } },
    });
    mocks.from.mockImplementation((table: string) => {
      if (table === "profiles") {
        return buildChain({ data: { role: "cocoecia-colaborador", name: "João Operacional" } });
      }
      return buildChain({ data: null });
    });

    // 3A: AdminLayout shows ONLY the 5 operational items
    const { unmount } = render(
      <MemoryRouter initialEntries={["/admin/coco/mapa-operacional"]}>
        <AdminLayout>
          <div>Conteúdo Operacional</div>
        </AdminLayout>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Coleta Seletiva")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText("Coleta Seletiva"));
    await waitFor(() => {
      expect(screen.getByText("Mapa Operacional")).toBeInTheDocument();
      expect(screen.getByText("Escala de Bairros")).toBeInTheDocument();
      expect(screen.getByText("Dicas & Manuais")).toBeInTheDocument();
      expect(screen.getByText("Gestão de Frota")).toBeInTheDocument();
      expect(screen.getByText("Colaboradores")).toBeInTheDocument();
    });

    // Must NOT see Alta Gestão items
    expect(screen.queryByText("Indicadores (Dashboard)")).not.toBeInTheDocument();
    expect(screen.queryByText("Captação & Afiliados")).not.toBeInTheDocument();
    expect(screen.queryByText("Configurações")).not.toBeInTheDocument();
    unmount();

    // 3B: AdminRoute blocks /admin/coco and redirects cleanly to /admin/coco/mapa-operacional (not /login!)
    render(
      <MemoryRouter initialEntries={["/admin/coco"]}>
        <Routes>
          <Route
            path="/admin/coco"
            element={
              <AdminRoute allowedRoles={["cocoecia", "cocoecia-dirigentes", "admin", "super_admin", "superadmin"]}>
                <div>Dashboard Alta Gestão</div>
              </AdminRoute>
            }
          />
          <Route path="/admin/coco/mapa-operacional" element={<div>Destino Mapa Operacional</div>} />
          <Route path="/login" element={<div>Tela de Login</div>} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Destino Mapa Operacional")).toBeInTheDocument();
    });
    expect(screen.queryByText("Dashboard Alta Gestão")).not.toBeInTheDocument();
    expect(screen.queryByText("Tela de Login")).not.toBeInTheDocument();
  });

  it("4. RBAC cocoecia-dirigentes e super_admin: visualizam todos os 8 itens de Côco & Cia no AdminLayout", async () => {
    for (const userMock of [
      { id: "dir-1", email: "dirigente@cocoecia.ubt", profileRole: "cocoecia-dirigentes", name: "Diretoria Côco" },
      { id: "super-1", email: "ubt.servicos@gmail.com", profileRole: "super_admin", name: "Superadmin UBT" },
    ]) {
      vi.clearAllMocks();
      mocks.getUser.mockResolvedValue({
        data: { user: { id: userMock.id, email: userMock.email } },
      });
      mocks.from.mockImplementation((table: string) => {
        if (table === "profiles") {
          return buildChain({ data: { role: userMock.profileRole, name: userMock.name } });
        }
        return buildChain({ data: null });
      });

      const { unmount } = render(
        <MemoryRouter initialEntries={["/admin/coco"]}>
          <AdminLayout>
            <div>Painel Côco</div>
          </AdminLayout>
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByText("Coleta Seletiva")).toBeInTheDocument();
      });
      fireEvent.click(screen.getByText("Coleta Seletiva"));
      await waitFor(() => {
        expect(screen.getByText("Indicadores (Dashboard)")).toBeInTheDocument();
        expect(screen.getByText("Mapa Operacional")).toBeInTheDocument();
        expect(screen.getByText("Escala de Bairros")).toBeInTheDocument();
        expect(screen.getByText("Dicas & Manuais")).toBeInTheDocument();
        expect(screen.getByText("Captação & Afiliados")).toBeInTheDocument();
        expect(screen.getByText("Gestão de Frota")).toBeInTheDocument();
        expect(screen.getByText("Colaboradores")).toBeInTheDocument();
      });
      expect(screen.getAllByText("Configurações").length).toBeGreaterThanOrEqual(1);
      unmount();
    }
  });

  it("5. Login Único (/login): colaborador PJ da Coleta Seletiva redireciona direto para /admin/coco/mapa-operacional sem lockout", async () => {
    mocks.signInWithPassword.mockResolvedValue({
      data: { user: { id: "colab-via-vinculo", email: "operacional@cocoecia.ubt" } },
      error: null,
    });
    mocks.from.mockImplementation(() => buildChain({ data: null }));
    mocks.rpc.mockImplementation((fn: string) => {
      if (fn === "get_my_access_context") {
        return Promise.resolve({
          data: {
            user_id: "colab-via-vinculo",
            email: "operacional@cocoecia.ubt",
            nome: "Operacional Côco PJ",
            tipo_pessoa: "PJ",
            is_cnpj: true,
            global_role: "usuario",
            has_admin_access: true,
            has_app_access: false,
            memberships: [
              {
                membership_id: "mem-1",
                associacao_id: "assoc-coco",
                associacao_nome: "Côco & Cia",
                categoria: "coleta_seletiva",
                role: "colaborador",
              },
            ],
            pending_unlink_requests: [],
          },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    render(
      <MemoryRouter initialEntries={["/login"]}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/admin/coco/mapa-operacional" element={<div>Mapa Operacional Carregado</div>} />
          <Route path="/admin/coco" element={<div>Dashboard Alta Gestão</div>} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByPlaceholderText("seu@email.com"), {
      target: { value: "operacional@cocoecia.ubt" },
    });
    fireEvent.change(screen.getByPlaceholderText("••••••••"), {
      target: { value: "senha123" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Entrar$/i }));

    await waitFor(() => {
      expect(screen.getByText("Mapa Operacional Carregado")).toBeInTheDocument();
    });
    expect(mocks.signOut).not.toHaveBeenCalled();
  });
});
