import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  rpc: vi.fn(),
  from: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getUser: mocks.getUser,
      signOut: vi.fn().mockResolvedValue({}),
    },
    rpc: mocks.rpc,
    from: mocks.from,
  },
}));

vi.mock("@/components/admin/AdminToast", () => ({
  useAdminToast: () => ({ show: vi.fn() }),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

import { resolveAssociationPermissions } from "@/hooks/useAssociationPermissions";
import { AssociationCollaboratorsPanel } from "@/components/admin/AssociationCollaboratorsPanel";
import AdminMototaxiAssociacaoPage from "@/pages/admin/AdminMototaxiAssociacaoPage";
import AdminCocoPage from "@/pages/admin/AdminCocoPage";
import {
  DIARISTAS_NAV_ITEMS,
  MOTOTAXI_NAV_ITEMS,
  CARROS_NAV_ITEMS,
  AMBULANTES_NAV_ITEMS,
  COCO_NAV_ITEMS,
} from "@/layouts/AdminLayout";
import { canSeeAdminItem, type AccessContextData } from "@/lib/accessControl";
import { clearAccessContextCache } from "@/hooks/useAccessContext";

function buildChain(result: { data?: any; error?: any } = {}) {
  const promise = Promise.resolve({
    data: result.data ?? [],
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
    user_id: overrides.user_id ?? "u-current",
    email: overrides.email ?? "user@ubt.com",
    nome: overrides.nome ?? "Usuário",
    tipo_pessoa: isCnpj ? "PJ" : "PF",
    is_cnpj: isCnpj,
    global_role: globalRole,
    has_admin_access:
      overrides.has_admin_access ?? (globalRole !== "usuario" || memberships.length > 0),
    has_app_access: !isCnpj,
    memberships,
    pending_unlink_requests: [],
  };
}

const SAMPLE_COLLABS_RESPONSE = {
  associacao: {
    id: "assoc-moto-1",
    nome: "Associação Mototáxi Centro",
    categoria: "mototaxi",
    slug: "mototaxi-centro",
  },
  caller_effective_role: "gerencia",
  collaborators: [
    {
      membership_id: "mem-gestao",
      user_id: "u-gestor",
      nome: "Marcos Gestor",
      email: "gestor@moto.org",
      cpf: "111.222.333-44",
      telefone: "(12) 99111-1111",
      role: "gestao",
      created_at: "2026-10-01T10:00:00Z",
    },
    {
      membership_id: "mem-gerencia",
      user_id: "u-gerente-2",
      nome: "Paula Gerente",
      email: "gerente2@moto.org",
      cpf: "222.333.444-55",
      telefone: "(12) 99222-2222",
      role: "gerencia",
      created_at: "2026-10-02T10:00:00Z",
    },
    {
      membership_id: "mem-colab",
      user_id: "u-colab",
      nome: "Lucas Colaborador",
      email: "colab@moto.org",
      cpf: "333.***.***-66",
      telefone: "(12) 99333-3333",
      role: "colaborador",
      created_at: "2026-10-03T10:00:00Z",
    },
  ],
  unlink_requests: [
    {
      id: "req-unlink-1",
      user_id: "u-colab",
      user_nome: "Lucas Colaborador",
      user_email: "colab@moto.org",
      current_role: "colaborador",
      target_associacao_id: "assoc-moto-2",
      target_associacao_nome: "Associação Perequê",
      reason: "Mudança de região",
      status: "pendente",
      created_at: "2026-12-01T10:00:00Z",
    },
  ],
  associations_options: [
    {
      id: "assoc-moto-1",
      nome: "Associação Mototáxi Centro",
      categoria: "mototaxi",
      slug: "mototaxi-centro",
    },
  ],
};

describe("Fase 2 (v1.16.1) — Aba Colaboradores nas 5 Categorias, Travas Granulares e Isolamento Estrito", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearAccessContextCache();
    mocks.from.mockImplementation(() => buildChain({ data: [] }));
    mocks.rpc.mockImplementation(() => Promise.resolve({ data: null, error: null }));
  });

  it("1. useAssociationPermissions: matriz exata para super_admin, admin, gestao, gerencia, colaborador e operator", () => {
    const superAdmin = resolveAssociationPermissions(
      makeCtx({ global_role: "super_admin" }),
      "mototaxi",
    );
    expect(superAdmin.effectiveRole).toBe("super_admin");
    expect(superAdmin.scopedAssociationId).toBeNull();
    expect(superAdmin.canViewFinancial).toBe(true);
    expect(superAdmin.canEditFinancialOrPix).toBe(true);
    expect(superAdmin.canEditSensitiveOrLegal).toBe(true);
    expect(superAdmin.canEditSlugOrAffiliate).toBe(true);
    expect(superAdmin.canManageCollaborators).toBe(true);
    expect(superAdmin.canManageRole("gestao")).toBe(true);
    expect(superAdmin.canManageRole("gerencia")).toBe(true);
    expect(superAdmin.canManageRole("colaborador")).toBe(true);
    expect(superAdmin.isReadOnlyCollaborator).toBe(false);

    const gestao = resolveAssociationPermissions(
      makeCtx({
        global_role: "usuario",
        memberships: [
          {
            membership_id: "m1",
            associacao_id: "assoc-1",
            associacao_nome: "Associação Centro",
            categoria: "mototaxi",
            role: "gestao",
          },
        ],
      }),
      "mototaxi",
    );
    expect(gestao.effectiveRole).toBe("gestao");
    expect(gestao.scopedAssociationId).toBe("assoc-1");
    expect(gestao.canViewFinancial).toBe(true);
    expect(gestao.canEditFinancialOrPix).toBe(true);
    expect(gestao.canEditSensitiveOrLegal).toBe(true);
    expect(gestao.canEditSlugOrAffiliate).toBe(true);
    expect(gestao.canManageCollaborators).toBe(true);
    expect(gestao.canManageRole("gestao")).toBe(true);
    expect(gestao.isReadOnlyCollaborator).toBe(false);

    const gerencia = resolveAssociationPermissions(
      makeCtx({
        global_role: "usuario",
        memberships: [
          {
            membership_id: "m2",
            associacao_id: "assoc-1",
            associacao_nome: "Associação Centro",
            categoria: "mototaxi",
            role: "gerencia",
          },
        ],
      }),
      "mototaxi",
    );
    expect(gerencia.effectiveRole).toBe("gerencia");
    expect(gerencia.scopedAssociationId).toBe("assoc-1");
    expect(gerencia.canViewFinancial).toBe(false);
    expect(gerencia.canEditFinancialOrPix).toBe(false);
    expect(gerencia.canEditSensitiveOrLegal).toBe(true);
    expect(gerencia.canEditSlugOrAffiliate).toBe(false);
    expect(gerencia.canManageCollaborators).toBe(true);
    expect(gerencia.canManageRole("gestao")).toBe(false);
    expect(gerencia.canManageRole("gerencia")).toBe(false);
    expect(gerencia.canManageRole("colaborador")).toBe(true);
    expect(gerencia.canManageRole("prestador")).toBe(true);
    expect(gerencia.assignableRoles).toEqual(["colaborador", "prestador"]);
    expect(gerencia.isReadOnlyCollaborator).toBe(false);

    const colaborador = resolveAssociationPermissions(
      makeCtx({
        global_role: "usuario",
        memberships: [
          {
            membership_id: "m3",
            associacao_id: "assoc-1",
            associacao_nome: "Associação Centro",
            categoria: "mototaxi",
            role: "colaborador",
          },
        ],
      }),
      "mototaxi",
    );
    expect(colaborador.effectiveRole).toBe("colaborador");
    expect(colaborador.scopedAssociationId).toBe("assoc-1");
    expect(colaborador.canViewFinancial).toBe(false);
    expect(colaborador.canEditFinancialOrPix).toBe(false);
    expect(colaborador.canEditSensitiveOrLegal).toBe(false);
    expect(colaborador.canEditSlugOrAffiliate).toBe(false);
    expect(colaborador.canManageCollaborators).toBe(false);
    expect(colaborador.canManageRole("colaborador")).toBe(false);
    expect(colaborador.isReadOnlyCollaborator).toBe(true);

    const operator = resolveAssociationPermissions(
      makeCtx({ global_role: "operator" }),
      "mototaxi",
    );
    expect(operator.effectiveRole).toBe("operator");
    expect(operator.scopedAssociationId).toBeNull();
    expect(operator.canViewFinancial).toBe(false);
    expect(operator.canEditFinancialOrPix).toBe(false);
    expect(operator.canEditSensitiveOrLegal).toBe(false);
    expect(operator.canEditSlugOrAffiliate).toBe(false);
    expect(operator.canManageCollaborators).toBe(false);
    expect(operator.isReadOnlyCollaborator).toBe(true);
  });

  it("2. AssociationCollaboratorsPanel: modo somente leitura para colaborador e operator (zero botões de escrita/aprovação)", async () => {
    mocks.rpc.mockImplementation((fn: string) => {
      if (fn === "admin_list_association_collaborators") {
        return Promise.resolve({ data: SAMPLE_COLLABS_RESPONSE, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    });

    for (const ctx of [
      makeCtx({
        user_id: "u-colab-viewer",
        memberships: [
          {
            membership_id: "m-v",
            associacao_id: "assoc-moto-1",
            associacao_nome: "Associação Mototáxi Centro",
            categoria: "mototaxi",
            role: "colaborador",
          },
        ],
      }),
      makeCtx({ user_id: "u-op", global_role: "operator" }),
    ]) {
      const { unmount } = render(
        <MemoryRouter>
          <AssociationCollaboratorsPanel
            categoria="mototaxi"
            title="Colaboradores — Mototaxistas"
            accessContextOverride={ctx}
          />
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByText("Marcos Gestor")).toBeInTheDocument();
        expect(screen.getByTestId("collaborators-readonly-badge")).toBeInTheDocument();
      });

      expect(screen.queryByTestId("add-collaborator-toggle-btn")).not.toBeInTheDocument();
      expect(screen.queryByTestId("collab-remove-btn-u-colab")).not.toBeInTheDocument();
      expect(screen.queryByTestId("approve-unlink-btn-req-unlink-1")).not.toBeInTheDocument();
      expect(screen.queryByTestId("reject-unlink-btn-req-unlink-1")).not.toBeInTheDocument();
      unmount();
    }
  });

  it("3. AssociationCollaboratorsPanel: hierarquia da gerencia (só colaborador editável), NICHE_CONFLICT com Solicitar Desvinculação e aprovação da fila", async () => {
    mocks.rpc.mockImplementation((fn: string) => {
      if (fn === "admin_list_association_collaborators") {
        return Promise.resolve({ data: SAMPLE_COLLABS_RESPONSE, error: null });
      }
      if (fn === "admin_search_users_for_association") {
        return Promise.resolve({
          data: [
            {
              id: "u-conflito",
              nome: "Pedro Já Vinculado",
              email: "pedro@pereque.org",
              cpf_masked: "444.***.***-55",
              is_cnpj: false,
              already_in_this_association: false,
              same_niche_membership_id: "mem-outra",
              same_niche_association_id: "assoc-moto-2",
              same_niche_association_nome: "Associação Perequê",
              same_niche_role: "colaborador",
            },
          ],
          error: null,
        });
      }
      if (fn === "admin_upsert_association_membership") {
        return Promise.resolve({
          data: {
            ok: false,
            error_code: "NICHE_CONFLICT",
            current_membership_id: "mem-outra",
            current_associacao_id: "assoc-moto-2",
            current_associacao_nome: "Associação Perequê",
            target_associacao_id: "assoc-moto-1",
            target_associacao_nome: "Associação Mototáxi Centro",
            categoria: "mototaxi",
            message:
              "Este usuário não pode se vincular à associação Associação Mototáxi Centro (mototaxi) porque já está vinculado à associação Associação Perequê.",
          },
          error: null,
        });
      }
      if (fn === "request_association_unlink") {
        return Promise.resolve({ data: { ok: true, status: "pendente" }, error: null });
      }
      if (fn === "admin_resolve_association_unlink") {
        return Promise.resolve({ data: { ok: true, status: "aprovado" }, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    });

    const gerenciaCtx = makeCtx({
      user_id: "u-gerencia-logada",
      memberships: [
        {
          membership_id: "m-ger",
          associacao_id: "assoc-moto-1",
          associacao_nome: "Associação Mototáxi Centro",
          categoria: "mototaxi",
          role: "gerencia",
        },
      ],
    });

    render(
      <MemoryRouter>
        <AssociationCollaboratorsPanel
          categoria="mototaxi"
          title="Colaboradores — Mototaxistas"
          accessContextOverride={gerenciaCtx}
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Marcos Gestor")).toBeInTheDocument();
    });

    // Gerência pode remover colaborador, mas NÃO pode remover gestão nem outra gerência
    expect(screen.getByTestId("collab-remove-btn-u-colab")).toBeInTheDocument();
    expect(screen.queryByTestId("collab-remove-btn-u-gestor")).not.toBeInTheDocument();
    expect(screen.queryByTestId("collab-remove-btn-u-gerente-2")).not.toBeInTheDocument();

    // Abre formulário de adição: select de papel tem apenas "Colaborador"
    fireEvent.click(screen.getByTestId("add-collaborator-toggle-btn"));
    fireEvent.change(screen.getByLabelText("Buscar usuário para associação"), {
      target: { value: "Pedro" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Buscar$/i }));

    const candidateBtn = await screen.findByText("Pedro Já Vinculado");
    fireEvent.click(candidateBtn);

    const roleSelect = screen.getByTestId("new-collaborator-role-select");
    expect(Array.from(roleSelect.querySelectorAll("option")).map((o) => o.value)).toEqual([
      "colaborador",
      "prestador",
    ]);

    // Tenta vincular -> NICHE_CONFLICT com botão Solicitar Desvinculação
    fireEvent.click(screen.getByTestId("confirm-add-collaborator-btn"));
    const conflictAlert = await screen.findByTestId("collab-niche-conflict-alert");
    expect(conflictAlert).toHaveTextContent("Associação Perequê");
    expect(conflictAlert).toHaveTextContent("Associação Mototáxi Centro");

    fireEvent.click(screen.getByTestId("collab-request-unlink-btn"));
    await waitFor(() => {
      expect(mocks.rpc).toHaveBeenCalledWith("request_association_unlink", {
        p_current_membership_id: "mem-outra",
        p_target_associacao_id: "assoc-moto-1",
        p_reason: expect.any(String),
      });
    });

    // Aprovação de pedido de desvinculação pendente de um colaborador
    fireEvent.click(screen.getByTestId("approve-unlink-btn-req-unlink-1"));
    await waitFor(() => {
      expect(mocks.rpc).toHaveBeenCalledWith("admin_resolve_association_unlink", {
        p_request_id: "req-unlink-1",
        p_approve: true,
      });
    });
  });

  it("4. Travas de tela: AssociationPixStatusBanner visível para gestao/super_admin e OCULTO para gerencia, colaborador e operator; Coleta Seletiva oculta atalhos para gerencia/colaborador", async () => {
    const mockOverview = {
      caller_role: "associacao",
      caller_associacao_id: "assoc-moto-1",
      associacoes: [
        {
          id: "assoc-moto-1",
          cnpj: "12.345.678/0001-90",
          nome: "Associação Mototáxi Centro",
          endereco_sede: "Centro, Ubatuba",
          presidente_nome: "João Presidente",
          presidente_cpf: "111.222.333-44",
          email_oficial: "contato@moto.org",
          telefone_responsavel: "12991234567",
          categoria: "mototaxi",
          total_motoristas: 2,
        },
      ],
      motoristas: [],
      mensagens_recentes: [],
    };

    const cases: Array<{
      label: string;
      ctx: AccessContextData;
      expectPixBanner: boolean;
      expectEditBtn: boolean;
    }> = [
      {
        label: "gestao",
        ctx: makeCtx({
          memberships: [
            {
              membership_id: "m1",
              associacao_id: "assoc-moto-1",
              associacao_nome: "Associação Mototáxi Centro",
              categoria: "mototaxi",
              role: "gestao",
            },
          ],
        }),
        expectPixBanner: true,
        expectEditBtn: true,
      },
      {
        label: "gerencia",
        ctx: makeCtx({
          memberships: [
            {
              membership_id: "m2",
              associacao_id: "assoc-moto-1",
              associacao_nome: "Associação Mototáxi Centro",
              categoria: "mototaxi",
              role: "gerencia",
            },
          ],
        }),
        expectPixBanner: false,
        expectEditBtn: true,
      },
      {
        label: "colaborador",
        ctx: makeCtx({
          memberships: [
            {
              membership_id: "m3",
              associacao_id: "assoc-moto-1",
              associacao_nome: "Associação Mototáxi Centro",
              categoria: "mototaxi",
              role: "colaborador",
            },
          ],
        }),
        expectPixBanner: false,
        expectEditBtn: false,
      },
      {
        label: "operator",
        ctx: makeCtx({ global_role: "operator" }),
        expectPixBanner: false,
        expectEditBtn: false,
      },
    ];

    for (const c of cases) {
      vi.clearAllMocks();
      clearAccessContextCache();
      mocks.rpc.mockImplementation((fn: string) => {
        if (fn === "get_my_access_context") {
          return Promise.resolve({ data: c.ctx, error: null });
        }
        if (fn === "admin_get_mototaxi_associacao_overview") {
          return Promise.resolve({
            data: { ...mockOverview, caller_effective_role: c.label },
            error: null,
          });
        }
        if (fn === "get_association_pix_status") {
          return Promise.resolve({
            data: {
              association_id: "assoc-moto-1",
              has_pix_key: true,
              chave_pix: "pix@moto.org",
              tipo_chave_pix: "email",
              contingent_amount: 0,
              audit_pending_amount: 0,
              pending_amount: 0,
              paid_amount: 0,
              next_payout_date: "2026-12-15",
            },
            error: null,
          });
        }
        return Promise.resolve({ data: null, error: null });
      });

      const { unmount } = render(
        <MemoryRouter>
          <AdminMototaxiAssociacaoPage />
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByText("Associação Mototáxi Centro")).toBeInTheDocument();
      });

      if (c.expectPixBanner) {
        await waitFor(() => {
          expect(screen.getByText(/Chave Pix Configurada/i)).toBeInTheDocument();
        });
      } else {
        expect(screen.queryByText(/Chave Pix Configurada/i)).not.toBeInTheDocument();
        expect(screen.queryByText(/Chave Pix Pendente/i)).not.toBeInTheDocument();
      }

      if (c.expectEditBtn) {
        expect(screen.getByRole("button", { name: /Editar Dados/i })).toBeInTheDocument();
      } else {
        expect(screen.queryByRole("button", { name: /Editar Dados/i })).not.toBeInTheDocument();
      }
      unmount();
    }

    // Coleta Seletiva: gerencia não vê atalhos de Captação nem Configurações & Chave PIX no Dashboard
    clearAccessContextCache();
    mocks.rpc.mockImplementation((fn: string) => {
      if (fn === "get_my_access_context") {
        return Promise.resolve({
          data: makeCtx({
            memberships: [
              {
                membership_id: "mc1",
                associacao_id: "assoc-coco",
                associacao_nome: "Côco & Cia",
                categoria: "coleta_seletiva",
                role: "gerencia",
              },
            ],
          }),
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    render(
      <MemoryRouter>
        <AdminCocoPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.queryByText("Captação & Apadrinhamento")).not.toBeInTheDocument();
      expect(screen.queryByText("Configurações & Chave PIX")).not.toBeInTheDocument();
    });
  });

  it("5. Menu das 5 categorias inclui aba Colaboradores e bloqueia /preco-dinamico para gerencia, colaborador e operator", () => {
    expect(DIARISTAS_NAV_ITEMS.some((i) => i.path === "/admin/diaristas/colaboradores")).toBe(true);
    expect(MOTOTAXI_NAV_ITEMS.some((i) => i.path === "/admin/mototaxistas/colaboradores")).toBe(true);
    expect(CARROS_NAV_ITEMS.some((i) => i.path === "/admin/carros/colaboradores")).toBe(true);
    expect(AMBULANTES_NAV_ITEMS.some((i) => i.path === "/admin/ambulantes/colaboradores")).toBe(true);
    expect(COCO_NAV_ITEMS.some((i) => i.path === "/admin/coco/colaboradores")).toBe(true);

    const gerenciaMoto = makeCtx({
      memberships: [
        {
          membership_id: "m1",
          associacao_id: "a1",
          associacao_nome: "Centro",
          categoria: "mototaxi",
          role: "gerencia",
        },
      ],
    });
    expect(canSeeAdminItem(gerenciaMoto, "/admin/mototaxistas/colaboradores")).toBe(true);
    expect(canSeeAdminItem(gerenciaMoto, "/admin/mototaxistas/preco-dinamico")).toBe(false);

    const operatorCtx = makeCtx({ global_role: "operator" });
    expect(canSeeAdminItem(operatorCtx, "/admin/mototaxistas/colaboradores")).toBe(true);
    expect(canSeeAdminItem(operatorCtx, "/admin/mototaxistas/preco-dinamico")).toBe(false);
    expect(canSeeAdminItem(operatorCtx, "/admin/carros/preco-dinamico")).toBe(false);

    const gestaoMoto = makeCtx({
      memberships: [
        {
          membership_id: "m2",
          associacao_id: "a1",
          associacao_nome: "Centro",
          categoria: "mototaxi",
          role: "gestao",
        },
      ],
    });
    expect(canSeeAdminItem(gestaoMoto, "/admin/mototaxistas/preco-dinamico")).toBe(true);
    expect(canSeeAdminItem(gestaoMoto, "/admin/mototaxistas/colaboradores")).toBe(true);
  });

  it("6. Contrato SQL da migração 20261203160000: RPCs de colaboradores, busca, isolamento estrito e trava Pix", () => {
    const migrationPath = path.resolve(
      process.cwd(),
      "supabase/migrations/20261203160000_assoc_collaborators_rpcs_and_strict_isolation.sql",
    );
    const sql = fs.readFileSync(migrationPath, "utf8");

    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.is_admin_or_super_admin\(\)/i);
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.has_association_role\(/i);
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.mask_cpf_center\(/i);
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.admin_list_association_collaborators\(/i);
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.admin_search_users_for_association\(/i);
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.get_association_pix_status\(/i);
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.admin_update_association_pix_key\(/i);
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.admin_get_mototaxi_associacao_overview\(/i);
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.admin_get_carro_associacao_overview\(/i);
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.admin_get_ambulante_associacao_overview\(/i);
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.admin_get_diarista_associacao_overview\(/i);
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.admin_update_mototaxi_associacao_dados\(/i);
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.admin_update_carro_associacao_dados\(/i);
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.admin_update_ambulante_associacao_dados\(/i);
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.admin_update_diarista_associacao_dados\(/i);
    expect(sql).toMatch(/NOTIFY pgrst, 'reload schema'/i);
  });
});
