import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

// ---- Hoisted mocks ----
const mockRpc = vi.fn();

const MOCK_ESTABLISHMENT = {
  id: "estab-pizza-1",
  nome_fantasia: "Pizzaria da Praia",
  razao_social: "Pizzaria da Praia LTDA",
  cnpj: "12345678000195",
  inscricao_estadual: "123456789",
  categoria_principal: "pizzas",
  descricao: "Pizzas artesanais em Ubatuba",
  telefone: "12999990000",
  whatsapp: "12999990000",
  email_comercial: "contato@pizzariadapraia.com.br",
  responsavel_legal_nome: "Carlos Gestor",
  responsavel_legal_cpf: "52998224725",
  responsavel_legal_email: "carlos@pizzariadapraia.com.br",
  responsavel_legal_telefone: "12999990000",
  cep: "11680000",
  rua: "Av. Iperoig",
  numero: "250",
  complemento: null,
  bairro: "Centro",
  cidade: "Ubatuba",
  estado: "SP",
  bairros_atendidos: ["Centro", "Itaguá"],
  horario_funcionamento: "18h às 23h",
  chave_pix: "12345678000195",
  titular_pix: "Pizzaria da Praia LTDA",
  mp_connected: true,
  mp_user_id: "MP-998877",
  aberto_para_pedidos: false,
  status: "active" as const,
  codigo_apadrinhamento: "pizzaria-da-praia",
  owner_user_id: "owner-pizza-1",
  created_at: "2026-12-07T10:00:00.000Z",
  updated_at: "2026-12-07T10:00:00.000Z",
};

const TODAY_ISO = new Date().toISOString();

const MOCK_PIZZA_ORDERS = [
  {
    id: "ord-fila-1",
    modalidade: "entrega",
    endereco_entrega: "Rua Conceição, 100 - Centro",
    subtotal: 65,
    taxa_entrega: 10,
    total: 75,
    status: "confirmed",
    payment_status: "paid",
    created_at: TODAY_ISO,
  },
  {
    id: "ord-entrega-1",
    modalidade: "entrega",
    endereco_entrega: "Av. Leovigildo, 500 - Itaguá",
    subtotal: 80,
    taxa_entrega: 10,
    total: 90,
    status: "out_for_delivery",
    payment_status: "paid",
    created_at: TODAY_ISO,
  },
  {
    id: "ord-fim-1",
    modalidade: "retirada",
    endereco_entrega: null,
    subtotal: 55,
    taxa_entrega: 0,
    total: 55,
    status: "completed",
    payment_status: "paid",
    created_at: TODAY_ISO,
  },
];

let mockAccessContext: any = {
  user_id: "pf-user-1",
  email: "joao.pf@ubt.app",
  nome: "João PF",
  global_role: "usuario",
  is_cnpj: false,
  memberships: [],
  establishment_memberships: [],
};

function buildSelectChain(rows: any[] | any) {
  const arr = Array.isArray(rows) ? rows : rows ? [rows] : [];
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    order: () => chain,
    limit: () => chain,
    maybeSingle: () => Promise.resolve({ data: arr[0] ?? null, error: null }),
    single: () => Promise.resolve({ data: arr[0] ?? null, error: null }),
    then: (resolve: any, reject?: any) =>
      Promise.resolve({ data: arr, error: null }).then(resolve, reject),
  };
  return chain;
}

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: (...args: any[]) => mockRpc(...args),
    from: (table: string) => ({
      select: () => {
        if (table === "estabelecimentos") return buildSelectChain(MOCK_ESTABLISHMENT);
        if (table === "pizza_pedidos") return buildSelectChain(MOCK_PIZZA_ORDERS);
        if (table === "prestador_pizza") {
          return buildSelectChain({
            aceita_entrega: true,
            aceita_retirada: true,
            taxa_entrega: 10,
            permite_meio_a_meio: true,
            tamanhos_ativos: ["broto", "media", "grande", "familia"],
          });
        }
        if (table === "estabelecimento_memberships") {
          return buildSelectChain([
            { id: "m1", role: "gestao", ativo: true },
            { id: "m2", role: "gerencia", ativo: true },
          ]);
        }
        return buildSelectChain([]);
      },
      update: () => ({
        eq: () => Promise.resolve({ data: null, error: null }),
      }),
    }),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "pf-user-1", email: "joao.pf@ubt.app" } }, error: null }),
      updateUser: vi.fn().mockResolvedValue({ data: null, error: null }),
      resetPasswordForEmail: vi.fn().mockResolvedValue({ data: null, error: null }),
    },
    storage: {
      from: () => ({
        upload: vi.fn().mockResolvedValue({ data: { path: "p" }, error: null }),
        getPublicUrl: vi.fn().mockReturnValue({ data: { publicUrl: "https://cdn.ubt.app/doc.jpg" } }),
      }),
    },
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
  useCurrentUser: () => ({
    uid: mockAccessContext?.user_id || "pf-user-1",
    email: mockAccessContext?.email || "joao.pf@ubt.app",
    name: mockAccessContext?.nome || "João PF",
    role: mockAccessContext?.global_role || "usuario",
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
import { getCategoryDossierAttachments } from "@/lib/kycPdfExport";
import { EstabelecimentoBottomNav } from "@/components/estabelecimento/EstabelecimentoBottomNav";
import EstabelecimentoHomePage from "@/pages/estabelecimento/EstabelecimentoHomePage";
import EstabelecimentoGerenciarPage from "@/pages/estabelecimento/EstabelecimentoGerenciarPage";
import AdminEstabelecimentoDetailPage from "@/pages/admin/AdminEstabelecimentoDetailPage";

describe("v1.36.0 — PF KYC sem Documentos do Local (Pizzas/Adegas) + App & BottomNav Exclusiva de Estabelecimento", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAccessContext = {
      user_id: "pf-user-1",
      email: "joao.pf@ubt.app",
      nome: "João PF",
      global_role: "usuario",
      is_cnpj: false,
      memberships: [],
      establishment_memberships: [],
    };
    mockRpc.mockImplementation((fnName: string, params: any) => {
      if (fnName === "establishment_set_open_status") {
        return Promise.resolve({
          data: {
            id: params.p_estabelecimento_id,
            aberto_para_pedidos: params.p_aberto,
          },
          error: null,
        });
      }
      if (fnName === "admin_update_establishment") {
        return Promise.resolve({
          data: { ...MOCK_ESTABLISHMENT, ...params.p_patch },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });
  });

  it("1. Pessoa Física em Pizzas e Adegas NÃO tem etapa 'Documentos do Local' nem 'Logística' (5 etapas, zero CNPJ/IE/Alvará) e dossiê PF não acusa falta", () => {
    const pizzaPfSteps = getKycWizardSteps("pizzas");
    const adegaPfSteps = getKycWizardSteps("adegas");

    expect(pizzaPfSteps).toHaveLength(5);
    expect(adegaPfSteps).toHaveLength(5);
    expect(pizzaPfSteps.some((s) => s.id === "adega_business_docs" || s.id === "adega_logistics")).toBe(false);
    expect(adegaPfSteps.some((s) => s.id === "adega_business_docs" || s.id === "adega_logistics")).toBe(false);
    expect(pizzaPfSteps.map((s) => s.title)).not.toContain("Documentos do Local");

    // Modal PF em pizzas exibe "Etapa 1 de 5" e não exibe texto "Documentos do Local"
    render(
      <ProviderKycWizardModal
        isOpen
        category="pizzas"
        initialStep={1}
        onClose={vi.fn()}
      />,
    );
    const modal = screen.getByTestId("provider-kyc-wizard-modal");
    expect(modal).toHaveAttribute("data-total-steps", "5");
    expect(modal.textContent).not.toContain("Documentos do Local");
    expect(modal.textContent).not.toContain("Alvará de Funcionamento");

    // Dossiê PF sem CNPJ/IE/Alvará retorna apenas os 3 documentos pessoais (sem acusar falta de CNPJ/IE/Alvará)
    const pfDossierAtts = getCategoryDossierAttachments("pizzas", {
      doc_tipo: "cnh",
      doc_frente_url: "https://cdn.ubt.app/f.jpg",
      doc_verso_url: "https://cdn.ubt.app/v.jpg",
      selfie_doc_url: "https://cdn.ubt.app/s.jpg",
      cnpj: null,
      cnpj_doc_url: null,
      inscricao_estadual: null,
      inscricao_estadual_doc_url: null,
      alvara_funcionamento_url: null,
    });
    expect(pfDossierAtts).toHaveLength(3);
    expect(pfDossierAtts.some((a) => a.key === "cnpj_doc_url" || a.key === "alvara_funcionamento_url")).toBe(false);
  });

  it("2. EstabelecimentoHomePage exibe saudação com nome fantasia, toggle Aberto para pedidos, Ganhos do dia real e 3 abas na ordem exata", async () => {
    const gestorCtx = {
      user_id: "gestor-1",
      email: "carlos@pizzariadapraia.com.br",
      nome: "Carlos Gestor",
      global_role: "usuario" as const,
      is_cnpj: true,
      memberships: [],
      establishment_memberships: [
        {
          membership_id: "m1",
          estabelecimento_id: "estab-pizza-1",
          estabelecimento_nome: "Pizzaria da Praia",
          role: "gestao" as const,
          is_active: true,
        },
      ],
    };

    render(
      <MemoryRouter initialEntries={["/app/estabelecimento/estab-pizza-1/home"]}>
        <Routes>
          <Route
            path="/app/estabelecimento/:id/home"
            element={<EstabelecimentoHomePage accessContextOverride={gestorCtx} />}
          />
        </Routes>
      </MemoryRouter>,
    );

    const greeting = await screen.findByTestId("estab-home-greeting");
    expect(greeting.textContent).toBe("Pizzaria da Praia");
    expect(greeting.textContent).not.toContain("Visitante");

    // Ganhos do dia = 75 + 90 + 55 = R$ 220,00
    expect(screen.getByTestId("estab-daily-earnings-value").textContent).toContain("220,00");

    // 4 Abas na ORDEM EXATA (v1.52.0: Fila -> Prontas -> Entrega -> Finalizados)
    const tabs = Array.from(screen.getByTestId("estab-orders-tablist").querySelectorAll('[role="tab"]'));
    expect(tabs.map((t) => t.textContent?.replace(/\d+/g, "").trim())).toEqual([
      "Fila",
      "Prontas",
      "Entrega",
      "Finalizados",
    ]);

    // Toggle "Aberto para pedidos" chama establishment_set_open_status
    const openSwitch = screen.getByTestId("estab-open-toggle-switch");
    expect(openSwitch).toHaveAttribute("aria-checked", "false");
    fireEvent.click(openSwitch);

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("establishment_set_open_status", {
        p_estabelecimento_id: "estab-pizza-1",
        p_aberto: true,
      });
    });

    // Na aba "Entrega", botão "Chamar Mototaxista UBT" permanece oculto por feature flag (v1.52.0)
    fireEvent.click(screen.getByTestId("estab-orders-tab-entrega"));
    expect(screen.queryByTestId("estab-call-mototaxi-ord-entrega-1")).toBeNull();
  });

  it("3. EstabelecimentoBottomNav renderiza Home, Gerenciar, Cardápio e exibe Admin SOMENTE para gestao/gerencia/Super Admin (oculta para colaborador/prestador)", () => {
    const gestorRender = render(
      <MemoryRouter initialEntries={["/app/estabelecimento/estab-pizza-1/home"]}>
        <EstabelecimentoBottomNav
          estabelecimentoId="estab-pizza-1"
          accessContextOverride={{
            user_id: "gestor-1",
            email: "carlos@pizzaria.com",
            nome: "Carlos",
            global_role: "usuario",
            is_cnpj: true,
            memberships: [],
            establishment_memberships: [
              {
                membership_id: "m1",
                estabelecimento_id: "estab-pizza-1",
                estabelecimento_nome: "Pizzaria da Praia",
                role: "gestao",
                is_active: true,
              },
            ],
          }}
        />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("estab-bottom-nav-home")).toHaveTextContent("Home");
    expect(screen.getByTestId("estab-bottom-nav-gerenciar")).toHaveTextContent("Gerenciar");
    expect(screen.getByTestId("estab-bottom-nav-cardapio")).toHaveTextContent("Cardápio");
    expect(screen.getByTestId("estab-bottom-nav-admin")).toHaveTextContent("Admin");
    gestorRender.unmount();

    const colabRender = render(
      <MemoryRouter initialEntries={["/app/estabelecimento/estab-pizza-1/home"]}>
        <EstabelecimentoBottomNav
          estabelecimentoId="estab-pizza-1"
          accessContextOverride={{
            user_id: "colab-1",
            email: "atendente@pizzaria.com",
            nome: "Atendente",
            global_role: "usuario",
            is_cnpj: true,
            memberships: [],
            establishment_memberships: [
              {
                membership_id: "m3",
                estabelecimento_id: "estab-pizza-1",
                estabelecimento_nome: "Pizzaria da Praia",
                role: "colaborador",
                is_active: true,
              },
            ],
          }}
        />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("estab-bottom-nav-home")).toBeInTheDocument();
    expect(screen.getByTestId("estab-bottom-nav-gerenciar")).toBeInTheDocument();
    expect(screen.getByTestId("estab-bottom-nav-cardapio")).toBeInTheDocument();
    expect(screen.queryByTestId("estab-bottom-nav-admin")).toBeNull();
    colabRender.unmount();
  });

  it("4. RBAC financeiro estrito em EstabelecimentoGerenciarPage e AdminEstabelecimentoDetailPage: gerencia somente visualização; gestao edita Chave Pix", async () => {
    const gerenteCtx = {
      user_id: "gerente-1",
      email: "gerente@pizzariadapraia.com.br",
      nome: "Maria Gerente",
      global_role: "usuario" as const,
      is_cnpj: true,
      memberships: [],
      establishment_memberships: [
        {
          membership_id: "m2",
          estabelecimento_id: "estab-pizza-1",
          estabelecimento_nome: "Pizzaria da Praia",
          role: "gerencia" as const,
          is_active: true,
        },
      ],
    };

    // A) EstabelecimentoGerenciarPage (v1.52.0: 3 abas Operação/Equipe/Extrato; pagamento movido para Config)
    const gerRender = render(
      <MemoryRouter initialEntries={["/app/estabelecimento/estab-pizza-1/gerenciar"]}>
        <Routes>
          <Route
            path="/app/estabelecimento/:id/gerenciar"
            element={<EstabelecimentoGerenciarPage accessContextOverride={gerenteCtx} />}
          />
        </Routes>
      </MemoryRouter>,
    );
    await screen.findByTestId("estab-gerenciar-tabs");
    expect(screen.queryByTestId("estab-gerenciar-payment-section")).toBeNull();
    expect(screen.queryByTestId("estab-gerenciar-save-payment-btn")).toBeNull();
    expect(screen.queryByTestId("estab-gerenciar-pix-input")).toBeNull();
    gerRender.unmount();

    // B) AdminEstabelecimentoDetailPage para gerencia -> vê Dados de Pagamento em leitura, sem inputs e sem Gestão de senha
    const adminGerRender = render(
      <MemoryRouter initialEntries={["/admin/estabelecimentos/estab-pizza-1"]}>
        <Routes>
          <Route
            path="/admin/estabelecimentos/:id"
            element={<AdminEstabelecimentoDetailPage accessContextOverride={gerenteCtx} />}
          />
        </Routes>
      </MemoryRouter>,
    );
    await screen.findByTestId("estab-payment-section");
    expect(screen.getByTestId("estab-payment-readonly-badge")).toBeInTheDocument();
    expect(screen.queryByTestId("estab-payment-chave-pix-input")).toBeNull();
    expect(screen.queryByTestId("estab-payment-save-btn")).toBeNull();
    expect(screen.queryByTestId("establishment-password-section")).toBeNull();
    expect(screen.getByTestId("estab-open-app-btn")).toBeInTheDocument();
    adminGerRender.unmount();

    // C) AdminEstabelecimentoDetailPage para gestao -> edita Chave Pix e salva via admin_update_establishment
    const gestorCtx = {
      ...gerenteCtx,
      user_id: "gestor-1",
      establishment_memberships: [
        {
          ...gerenteCtx.establishment_memberships[0],
          role: "gestao" as const,
        },
      ],
    };
    render(
      <MemoryRouter initialEntries={["/admin/estabelecimentos/estab-pizza-1"]}>
        <Routes>
          <Route
            path="/admin/estabelecimentos/:id"
            element={<AdminEstabelecimentoDetailPage accessContextOverride={gestorCtx} />}
          />
        </Routes>
      </MemoryRouter>,
    );
    const pixInput = await screen.findByTestId("estab-payment-chave-pix-input");
    fireEvent.change(pixInput, { target: { value: "pix-novo@pizzaria.com" } });
    fireEvent.click(screen.getByTestId("estab-payment-save-btn"));

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith(
        "admin_update_establishment",
        expect.objectContaining({
          p_estabelecimento_id: "estab-pizza-1",
          p_patch: expect.objectContaining({
            chave_pix: "pix-novo@pizzaria.com",
          }),
        }),
      );
    });
  });

  it("5. Contrato SQL: migration 20261207050000 libera PF sem CNPJ em Pizzas/Adegas e protege financeiro/abertura do Estabelecimento", () => {
    const sqlPath = path.resolve(
      process.cwd(),
      "supabase/migrations/20261207050000_pf_pizza_adega_optional_pj_docs_and_establishment_payment_guard.sql",
    );
    expect(fs.existsSync(sqlPath)).toBe(true);
    const sql = fs.readFileSync(sqlPath, "utf-8");
    expect(sql).toContain("DROP NOT NULL");
    expect(sql).toContain("chave_pix");
    expect(sql).toContain("aberto_para_pedidos");
    expect(sql).toContain("gestor_only_forbidden");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.establishment_set_open_status");
    expect(sql).toContain("NOTIFY pgrst, 'reload schema'");
  });
});
