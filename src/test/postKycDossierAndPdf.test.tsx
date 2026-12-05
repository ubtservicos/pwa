import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

import { ProviderKycDossierView } from "@/components/kyc/ProviderKycDossierView";
import ConfigCategoriaKycPage from "@/pages/ConfigCategoriaKycPage";
import AdminClienteDetailPage from "@/pages/admin/AdminClienteDetailPage";
import AssociationCollaboratorsPanel from "@/components/admin/AssociationCollaboratorsPanel";
import {
  exportKycDossierToSinglePdf,
  buildKycPdfFileName,
  type KycDossierPayload,
} from "@/lib/kycPdfExport";

const mockFrom = vi.fn();
const mockRpc = vi.fn();
let mockAccessCtx: any = {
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
    context: mockAccessCtx,
    loading: false,
    error: null,
    refresh: vi.fn(),
  }),
}));

vi.mock("@/components/admin/AdminToast", () => ({
  useAdminToast: () => ({ show: vi.fn() }),
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "user-duplo-1",
    name: "Carlos Caiçara",
    email: "carlos@ubt.app",
    role: "prestador",
    isLoading: false,
  }),
}));

function makeChain(result: { data?: any; error?: any } = { data: null, error: null }) {
  const ch: any = {
    select: vi.fn(() => ch),
    eq: vi.fn(() => ch),
    in: vi.fn(() => ch),
    or: vi.fn(() => ch),
    order: vi.fn(() => ch),
    limit: vi.fn(() => ch),
    update: vi.fn(() => ch),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    single: vi.fn(() => Promise.resolve(result)),
    then: (resolve: any) => Promise.resolve(result).then(resolve),
  };
  return ch;
}

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (...args: any[]) => mockFrom(...args),
    rpc: (...args: any[]) => mockRpc(...args),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }),
    },
    storage: {
      from: () => ({
        upload: vi.fn().mockResolvedValue({ error: null }),
        getPublicUrl: vi.fn(() => ({ data: { publicUrl: "https://cdn.ubt/doc.jpg" } })),
      }),
    },
  },
}));

const SAMPLE_AMBULANTE_DOSSIER: KycDossierPayload = {
  user_id: "user-duplo-1",
  categoria: "ambulantes",
  dados_pessoais: {
    nome: "Carlos Caiçara",
    cpf: "52998224725",
    email: "carlos@ubt.app",
    telefone: "12999990001",
    data_nascimento: "1990-06-15",
    genero: "masculino",
  },
  mercado_pago: {
    connected: true,
    status: "CONNECTED",
    ambiente: "production",
    connected_at: "2026-12-05T10:00:00Z",
    mercado_pago_user_id: "MP-778899",
  },
  categoria_dados: {
    kyc_status: "approved",
    nome_comercial: "Barraca do Carlos",
    doc_tipo: "rg",
    doc_frente_url: "https://cdn.ubt/rg-frente.jpg",
    doc_verso_url: "https://cdn.ubt/rg-verso.jpg",
    selfie_doc_url: "https://cdn.ubt/selfie-doc.jpg",
    aceita_entrega: true,
    aceita_retirada: true,
    taxa_entrega: 6.0,
    praia_atuacao: "Praia Grande",
    praia_outra: null,
    tipo_estrutura: "quiosque",
    tipo_estrutura_outro: null,
  },
};

describe("v1.27.1 — Release 2 Pós-KYC: Dossiê Config Editável + Abas Admin Cliente + Consulta Isolada Colaboradores + PDF Único", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAccessCtx = {
      user_id: "admin-1",
      global_role: "super_admin",
      has_admin_access: true,
      is_super_admin: true,
      is_admin: true,
      is_operator: false,
      memberships: [],
    };
    mockFrom.mockImplementation((table: string) => {
      if (table === "usuarios") {
        return makeChain({
          data: {
            id: "user-duplo-1",
            nome: "Carlos Caiçara",
            email: "carlos@ubt.app",
            cpf: "52998224725",
            role: "prestador",
            status: "active",
            created_at: "2026-11-01T10:00:00Z",
          },
          error: null,
        });
      }
      if (table === "marketplace_accounts") {
        return makeChain({ data: [], error: null });
      }
      return makeChain({ data: null, error: null });
    });
    mockRpc.mockImplementation((fnName: string, params: any) => {
      if (fnName === "admin_list_client_kyc_categories") {
        return Promise.resolve({
          data: [
            { categoria: "ambulantes", kyc_status: "approved", created_at: "2026-12-01", updated_at: "2026-12-05" },
            { categoria: "mototaxi", kyc_status: "pending", created_at: "2026-12-02", updated_at: "2026-12-05" },
          ],
          error: null,
        });
      }
      if (fnName === "admin_get_provider_category_kyc_dossier") {
        return Promise.resolve({ data: SAMPLE_AMBULANTE_DOSSIER, error: null });
      }
      if (fnName === "admin_list_association_collaborators") {
        return Promise.resolve({
          data: {
            associacao: { id: "assoc-1", nome: "Assoc Praia Grande", categoria: "ambulantes" },
            caller_effective_role: "colaborador",
            collaborators: [
              {
                membership_id: "mem-1",
                user_id: "user-duplo-1",
                nome: "Carlos Caiçara",
                email: "carlos@ubt.app",
                cpf: "529.***.***-25",
                telefone: "12999990001",
                role: "prestador",
                associacao_id: "assoc-1",
                associacao_nome: "Assoc Praia Grande",
                kyc_status: "approved",
                created_at: "2026-12-01T10:00:00Z",
              },
            ],
            unlink_requests: [],
            associations_options: [],
          },
          error: null,
        });
      }
      if (fnName === "submit_ambulante_kyc") {
        return Promise.resolve({ data: { id: "amb-1" }, error: null });
      }
      return Promise.resolve({ data: [], error: null });
    });
  });

  it("1. ProviderKycDossierView em mode='self_edit' (App Config) exibe campos editáveis, persiste alterações e mantém Exportar PDF ativo", async () => {
    const onSaved = vi.fn();
    render(
      <MemoryRouter>
        <ProviderKycDossierView
          userId="user-duplo-1"
          categoria="ambulantes"
          mode="self_edit"
          onSaved={onSaved}
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect((screen.getByTestId("dossier-edit-nome") as HTMLInputElement).value).toBe("Carlos Caiçara");
    });

    expect(screen.getByTestId("kyc-dossier-export-pdf-btn")).toBeTruthy();
    expect(screen.queryByTestId("kyc-dossier-readonly-badge")).toBeNull();

    fireEvent.change(screen.getByTestId("dossier-edit-nome"), {
      target: { value: "Carlos Caiçara Jr" },
    });
    fireEvent.click(screen.getByTestId("kyc-dossier-save-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("kyc-dossier-save-success")).toBeTruthy();
    });
    expect(mockFrom).toHaveBeenCalledWith("profiles");
    expect(mockRpc).toHaveBeenCalledWith("submit_ambulante_kyc", expect.any(Object));
    expect(onSaved).toHaveBeenCalled();

    const cfgPageSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/ConfigCategoriaKycPage.tsx"),
      "utf8",
    );
    expect(cfgPageSrc).toContain("pb-32");
    expect(cfgPageSrc).toContain("safe-area-inset-bottom");

    // Valida ConfigCategoriaKycPage em página única limpa (sem menu superior Status KYC / Pessoal / Docs Condutor e sem banner Abrir Cadastro em Etapas)
    const { container } = render(
      <MemoryRouter initialEntries={["/app/config/servicos/ambulantes"]}>
        <Routes>
          <Route path="/app/config/servicos/:categoria" element={<ConfigCategoriaKycPage />} />
        </Routes>
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByTestId("config-categoria-kyc-title").textContent).toBe("Ambulantes");
    });
    expect(container.textContent).not.toContain("Status KYC");
    expect(container.textContent).not.toContain("Docs Condutor");
    expect(container.textContent).not.toContain("Abrir Cadastro em Etapas");
  });

  it("2. /admin/clientes/:id renderiza abas dinâmicas por categoria cadastrada e exibe dossiê completo + Exportar PDF em mode='admin_full_tab'", async () => {
    render(
      <MemoryRouter initialEntries={["/admin/clientes/user-duplo-1"]}>
        <Routes>
          <Route path="/admin/clientes/:id" element={<AdminClienteDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("admin-cliente-tab-geral")).toBeTruthy();
      expect(screen.getByTestId("admin-cliente-tab-ambulantes")).toBeTruthy();
      expect(screen.getByTestId("admin-cliente-tab-mototaxi")).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId("admin-cliente-tab-ambulantes"));

    await waitFor(() => {
      expect(screen.getByTestId("kyc-dossier-view-admin_full_tab-ambulantes")).toBeTruthy();
    });
    expect(screen.getByTestId("kyc-dossier-export-pdf-btn")).toBeTruthy();
    expect(screen.getByText("Praia Grande")).toBeTruthy();
  });

  it("3. /admin/:categoria/colaboradores abre Ficha KYC estritamente somente consulta (mode='category_readonly'): SEM inputs editáveis, SEM Salvar, SEM Exportar PDF e SEM links download", async () => {
    // Simula colaborador read-only da associação de ambulantes
    mockAccessCtx = {
      user_id: "colab-amb-1",
      global_role: "user",
      has_admin_access: true,
      is_super_admin: false,
      is_admin: false,
      is_operator: false,
      memberships: [
        {
          id: "m-col",
          associacao_id: "assoc-1",
          associacao_nome: "Assoc Praia Grande",
          categoria: "ambulantes",
          role: "colaborador",
          is_active: true,
        },
      ],
    };

    render(
      <MemoryRouter>
        <AssociationCollaboratorsPanel
          categoria="ambulantes"
          title="Colaboradores — Ambulantes"
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("collab-view-dossier-btn-user-duplo-1")).toBeTruthy();
    });

    const eyeBtn = screen.getByTestId("collab-view-dossier-btn-user-duplo-1");
    expect(eyeBtn.getAttribute("aria-label")).toBe("Ver Ficha");
    expect(eyeBtn.getAttribute("title")).toBe("Ver Ficha");
    expect(eyeBtn.className).toContain("rounded-full");
    expect(eyeBtn.textContent?.trim()).toBe("");

    fireEvent.click(eyeBtn);

    await waitFor(() => {
      expect(screen.getByTestId("kyc-dossier-view-category_readonly-ambulantes")).toBeTruthy();
    });

    const dossierEl = screen.getByTestId("kyc-dossier-view-category_readonly-ambulantes");
    expect(screen.getByTestId("kyc-dossier-readonly-badge").textContent).toContain(
      "Apenas leitura (sem edição e sem exportação)",
    );
    expect(screen.queryByTestId("kyc-dossier-export-pdf-btn")).toBeNull();
    expect(screen.queryByTestId("kyc-dossier-save-btn")).toBeNull();
    expect(dossierEl.querySelectorAll("input, select, textarea").length).toBe(0);
    expect(dossierEl.querySelectorAll("a[download]").length).toBe(0);
    expect(dossierEl.textContent).toContain("Praia Grande");
  });

  it("4. exportKycDossierToSinglePdf gera 1 único arquivo PDF sem erro (incluindo anexos PDF/offline) e migration SQL 20261205050000 cumpre contrato de isolamento", async () => {
    const adegaDossier: KycDossierPayload = {
      user_id: "user-adega-1",
      categoria: "adegas",
      dados_pessoais: {
        nome: "João da Adega",
        cpf: "52998224725",
        email: "joao@adega.com",
        data_nascimento: "1985-03-10",
        genero: "masculino",
      },
      mercado_pago: {
        connected: true,
        status: "CONNECTED",
        ambiente: "production",
        mercado_pago_user_id: "MP-1234",
      },
      categoria_dados: {
        kyc_status: "approved",
        doc_tipo: "cnh",
        doc_frente_url: "https://cdn.ubt/doc-frente.pdf",
        cep: "11680-000",
        rua: "Av. Leovigildo",
        numero: "100",
        bairro: "Itaguá",
        cidade: "Ubatuba",
        estado: "SP",
        cnpj: "12.345.678/0001-90",
        inscricao_estadual: "123.456.789",
        bairros_atendidos: ["Centro", "Itaguá"],
        possui_veiculo_entrega: true,
        veiculos_entrega: ["moto", "carro"],
      },
    };

    expect(buildKycPdfFileName("adegas", "João da Adega")).toBe("ubt-kyc-adegas-joao-da-adega.pdf");

    const pdfResult = await exportKycDossierToSinglePdf(adegaDossier, { skipSave: true });
    expect(pdfResult.fileName).toBe("ubt-kyc-adegas-joao-da-adega.pdf");
    expect(pdfResult.pageCount).toBeGreaterThanOrEqual(1);

    const sqlSrc = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261205050000_post_kyc_dossier_rpcs_and_storage.sql",
      ),
      "utf8",
    );
    expect(sqlSrc).toContain("CREATE OR REPLACE FUNCTION public.admin_list_client_kyc_categories");
    expect(sqlSrc).toContain("CREATE OR REPLACE FUNCTION public.admin_get_provider_category_kyc_dossier");
    expect(sqlSrc).toContain("category_scope_forbidden");
    expect(sqlSrc).toContain("Authorized KYC dossier viewers can read kyc documents");
    expect(sqlSrc).toContain("NOTIFY pgrst, 'reload schema'");
  });
});
