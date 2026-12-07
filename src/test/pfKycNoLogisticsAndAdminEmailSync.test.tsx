import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

// ---- Hoisted mocks ----
const mockFunctionsInvoke = vi.fn();
const mockRpc = vi.fn();
const mockSignInWithPassword = vi.fn();
const mockNavigate = vi.fn();

const MOCK_ESTAB = {
  id: "b8d38846-43f7-4b5f-831c-b1e7e82046af",
  nome_fantasia: "Teste Pizzaria",
  razao_social: "Teste Pizzaria LTDA",
  cnpj: "12345678000195",
  inscricao_estadual: null,
  categoria_principal: "pizzas",
  descricao: "Pizzaria teste",
  telefone: "12999990000",
  whatsapp: "12999990000",
  email_comercial: "dono.pizaria@ubt.com.br",
  responsavel_legal_nome: "Dono",
  responsavel_legal_cpf: "52998224725",
  responsavel_legal_email: "dono.pizaria@ubt.com.br",
  responsavel_legal_telefone: "12999990000",
  cep: "11680000",
  rua: "Av. Iperoig",
  numero: "100",
  complemento: null,
  bairro: "Centro",
  cidade: "Ubatuba",
  estado: "SP",
  bairros_atendidos: ["Centro"],
  horario_funcionamento: "18h às 23h",
  chave_pix: "12345678000195",
  titular_pix: "Teste Pizzaria LTDA",
  mp_connected: false,
  mp_user_id: null,
  aberto_para_pedidos: false,
  status: "active" as const,
  codigo_apadrinhamento: "teste-pizzaria",
  owner_user_id: "d59df33b-5b1f-492f-9e45-dd4fedbf177d",
  created_at: "2026-12-07T15:00:00.000Z",
  updated_at: "2026-12-07T15:00:00.000Z",
};

let mockAccessCtxForLogin: any = null;

function buildSelectChain(row: any) {
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    order: () => chain,
    limit: () => chain,
    maybeSingle: () => Promise.resolve({ data: row, error: null }),
    single: () => Promise.resolve({ data: row, error: null }),
    then: (resolve: any, reject?: any) =>
      Promise.resolve({ data: row ? [row] : [], error: null }).then(resolve, reject),
  };
  return chain;
}

vi.mock("react-router-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router-dom")>();
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: (...args: any[]) => mockRpc(...args),
    functions: {
      invoke: (...args: any[]) => mockFunctionsInvoke(...args),
    },
    from: (table: string) => ({
      select: () => {
        if (table === "estabelecimentos") return buildSelectChain(MOCK_ESTAB);
        if (table === "profiles") {
          return buildSelectChain({
            id: MOCK_ESTAB.owner_user_id,
            email: "dono.pizaria@ubt.com.br",
          });
        }
        if (table === "usuarios") {
          return buildSelectChain({
            id: MOCK_ESTAB.owner_user_id,
            is_blocked: false,
            blocked_until: null,
          });
        }
        return buildSelectChain(null);
      },
    }),
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      signInWithPassword: (...args: any[]) => mockSignInWithPassword(...args),
      signOut: vi.fn(),
      updateUser: vi.fn(),
      resetPasswordForEmail: vi.fn(),
    },
  },
}));

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({
    context: mockAccessCtxForLogin,
    loading: false,
    refresh: vi.fn(),
  }),
  fetchAccessContext: () => Promise.resolve(mockAccessCtxForLogin),
  clearAccessContextCache: vi.fn(),
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "pf-user-1",
    email: "joao.pf@ubt.app",
    name: "João PF",
    role: "usuario",
    isLoading: false,
  }),
}));

vi.mock("@/hooks/useKycVault", () => ({
  useKycVault: () => ({ vault: null }),
}));

vi.mock("@/hooks/useGeolocation", () => ({
  useGeolocation: () => ({ address: "", lat: null, lng: null }),
}));

vi.mock("@/hooks/useCanonicalUserPrefill", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/hooks/useCanonicalUserPrefill")>();
  return {
    ...actual,
    useCanonicalUserPrefill: () => ({
      loading: false,
      prefill: {
        personal: {
          nome_completo: "João PF",
          cpf: "52998224725",
          data_nascimento: "1990-01-01",
          sexo: "masculino",
          telefone: "12999990000",
          email: "joao.pf@ubt.app",
          chave_pix: "",
        },
        documents: {
          doc_tipo: "cnh",
          doc_frente_url: "",
          doc_verso_url: "",
          selfie_doc_url: "",
          cnh_frente_url: "",
          cnh_verso_url: "",
          cnh_selfie_url: "",
          by_type: {},
        },
        address: {
          cep: "",
          rua: "",
          numero: "",
          complemento: "",
          bairro: "",
          cidade: "Ubatuba",
          estado: "SP",
          latitude: null,
          longitude: null,
        },
        business: {
          cnpj: "",
          razao_social: "",
          nome_fantasia: "",
          inscricao_estadual: "",
          chave_pix_doacao: "",
          titular_pix_doacao: "",
        },
        gender_locked_by_kyc: false,
        sources_found: [],
      },
      refresh: vi.fn(),
    }),
    syncCanonicalProfile: vi.fn().mockResolvedValue({ ok: true }),
  };
});

import { getKycWizardSteps, ProviderKycWizardModal } from "@/components/kyc/ProviderKycWizardModal";
import { getCategoryDossierFields } from "@/lib/kycPdfExport";
import { syncAdminUserEmail } from "@/lib/adminEmailSync";
import AdminEstabelecimentoDetailPage from "@/pages/admin/AdminEstabelecimentoDetailPage";
import Login from "@/pages/Login";

describe("v1.36.1 — PF KYC 5 etapas (sem Docs do Local nem Logística/Bairros) + Sync de E-mail Auth no Admin + Login Estabelecimento", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAccessCtxForLogin = null;
    mockFunctionsInvoke.mockResolvedValue({
      data: {
        success: true,
        email: "estabelecimento.pizzas@ubt.com.br",
        synced_tables: ["auth.users", "profiles", "usuarios", "waitlist", "estabelecimentos"],
      },
      error: null,
    });
    mockRpc.mockResolvedValue({ data: MOCK_ESTAB, error: null });
    mockSignInWithPassword.mockResolvedValue({
      data: {
        user: {
          id: MOCK_ESTAB.owner_user_id,
          email: "estabelecimento.pizzas@ubt.com.br",
        },
      },
      error: null,
    });
  });

  it("1. KYC PF em Pizzas e Adegas possui exatamente 5 etapas (sem Docs do Local e sem Bairros/Logística) e dossiê PF omite blocos vazios", () => {
    const pizzaPf = getKycWizardSteps("pizzas");
    const adegaPf = getKycWizardSteps("adegas");

    expect(pizzaPf).toHaveLength(5);
    expect(adegaPf).toHaveLength(5);
    expect(pizzaPf.map((s) => s.id)).toEqual([
      "mp_account",
      "mp_link",
      "personal_data",
      "id_docs",
      "adega_location",
    ]);
    expect(pizzaPf.some((s) => s.id === "adega_business_docs" || s.id === "adega_logistics")).toBe(false);
    expect(adegaPf.some((s) => s.id === "adega_business_docs" || s.id === "adega_logistics")).toBe(false);

    // PJ institucional mantém 7 etapas
    expect(getKycWizardSteps("pizzas", { isEstablishmentAccount: true })).toHaveLength(7);

    // Modal PF em pizzas exibe 5 etapas e não renderiza Bairros atendidos nem Logística
    render(
      <ProviderKycWizardModal
        isOpen
        category="pizzas"
        initialStep={5}
        onClose={vi.fn()}
      />,
    );
    const modal = screen.getByTestId("provider-kyc-wizard-modal");
    expect(modal).toHaveAttribute("data-total-steps", "5");
    expect(screen.getByTestId("kyc-wizard-progress-label").textContent).toBe("Etapa 5 de 5");
    expect(modal.textContent).not.toContain("Documentos do Local");
    expect(modal.textContent).not.toContain("Logística e Área de Atuação");

    // Dossiê PF sem bairros/veículo não exibe linhas vazias de bairros nem de veículo
    const pfFields = getCategoryDossierFields("pizzas", {
      doc_tipo: "cnh",
      rua: "Av. Iperoig",
      numero: "100",
      bairro: "Centro",
      cidade: "Ubatuba",
      estado: "SP",
      cnpj: null,
      bairros_atendidos: [],
      possui_veiculo_entrega: false,
    });
    expect(pfFields.some((f) => f.label === "Bairros Atendidos")).toBe(false);
    expect(pfFields.some((f) => f.label === "Veículo para Entregas")).toBe(false);
    expect(pfFields.some((f) => f.label === "Modalidade do Cadastro" && f.value === "Pessoa Física (CPF)")).toBe(true);
  });

  it("2. AdminEstabelecimentoDetailPage invoca admin-sync-user-email ao atualizar E-mail de Login e bloqueia salvamento em caso de conflito 409", async () => {
    const superAdminCtx = {
      user_id: "super-1",
      email: "fepasantander@gmail.com",
      nome: "Felipe",
      global_role: "super_admin" as const,
      is_cnpj: false,
      memberships: [],
      establishment_memberships: [],
    };

    const { unmount } = render(
      <MemoryRouter initialEntries={[`/admin/estabelecimentos/${MOCK_ESTAB.id}`]}>
        <Routes>
          <Route
            path="/admin/estabelecimentos/:id"
            element={<AdminEstabelecimentoDetailPage accessContextOverride={superAdminCtx} />}
          />
        </Routes>
      </MemoryRouter>,
    );

    const loginEmailInput = await screen.findByTestId("estab-login-email-input");
    fireEvent.change(loginEmailInput, { target: { value: "estabelecimento.pizzas@ubt.com.br" } });
    fireEvent.click(screen.getByTestId("estab-btn-sync-login-email"));

    await waitFor(() => {
      expect(mockFunctionsInvoke).toHaveBeenCalledWith("admin-sync-user-email", {
        body: {
          target_user_id: MOCK_ESTAB.owner_user_id,
          new_email: "estabelecimento.pizzas@ubt.com.br",
          estabelecimento_id: MOCK_ESTAB.id,
        },
      });
    });
    unmount();

    // Conflito 409 -> helper retorna success: false com mensagem amigável (não dessincroniza)
    mockFunctionsInvoke.mockResolvedValueOnce({
      data: {
        success: false,
        error: "email_already_in_use",
        message: "Este e-mail já está em uso por outra conta na plataforma.",
      },
      error: null,
    });

    const conflictRes = await syncAdminUserEmail({
      targetUserId: MOCK_ESTAB.owner_user_id,
      newEmail: "duplicado@ubt.com.br",
    });
    expect(conflictRes.success).toBe(false);
    expect(conflictRes.message).toContain("já está em uso");
  });

  it("3. Login de conta Estabelecimento (estabelecimento.pizzas@ubt.com.br) com PRE_LAUNCH_MODE = true navega direto para /app/estabelecimento/:id/home (nunca /sou-fundador)", async () => {
    mockAccessCtxForLogin = {
      user_id: MOCK_ESTAB.owner_user_id,
      email: "estabelecimento.pizzas@ubt.com.br",
      nome: "Teste Pizzaria",
      global_role: "usuario",
      is_cnpj: true,
      has_app_access: false,
      memberships: [],
      establishment_memberships: [
        {
          membership_id: "m-pizza-1",
          estabelecimento_id: MOCK_ESTAB.id,
          estabelecimento_nome: "Teste Pizzaria",
          role: "gestao",
          is_active: true,
        },
      ],
    };

    render(
      <MemoryRouter initialEntries={["/login"]}>
        <Login />
      </MemoryRouter>,
    );

    const emailInput = document.querySelector('input[type="email"]') as HTMLInputElement;
    const pwdInput = document.querySelector('input[type="password"]') as HTMLInputElement;
    fireEvent.change(emailInput, { target: { value: "estabelecimento.pizzas@ubt.com.br" } });
    fireEvent.change(pwdInput, { target: { value: "SenhaForte123" } });

    const submitBtn = screen.getByRole("button", { name: /entrar/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith(
        `/app/estabelecimento/${MOCK_ESTAB.id}/home`,
        { replace: true },
      );
    });
    expect(mockNavigate).not.toHaveBeenCalledWith("/sou-fundador", expect.anything());
  });

  it("4. Contrato da Edge Function admin-sync-user-email: valida JWT, RBAC 403, conflito 409, updateUserById com email_confirm: true e sync de tabelas públicas", () => {
    const fnPath = path.resolve(
      process.cwd(),
      "supabase/functions/admin-sync-user-email/index.ts",
    );
    expect(fs.existsSync(fnPath)).toBe(true);
    const src = fs.readFileSync(fnPath, "utf-8");
    expect(src).toContain("supabaseAdmin.auth.getUser(jwt)");
    expect(src).toContain("email_confirm: true");
    expect(src).toContain("updateUserById");
    expect(src).toContain("403");
    expect(src).toContain("409");
    expect(src).toContain('from("profiles")');
    expect(src).toContain('from("usuarios")');
    expect(src).toContain('from("waitlist")');
    expect(src).toContain('from("estabelecimentos")');
  });
});
