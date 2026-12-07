import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

// ---- Hoisted mocks ----
const mockRpc = vi.fn();
const mockUpdate = vi.fn();
const mockInsert = vi.fn();
const mockUpload = vi.fn();
const mockGetPublicUrl = vi.fn();
const mockSyncCanonicalProfile = vi.fn();
const mockToastShow = vi.fn();

let mockCanonicalPrefillDocsByType: Record<string, any> = {
  cnh: {
    frente_url: "https://cdn.ubt.app/kyc/cnh-frente.jpg",
    verso_url: "https://cdn.ubt.app/kyc/cnh-verso.jpg",
    selfie_url: "https://cdn.ubt.app/kyc/cnh-selfie.jpg",
  },
};

let mockArteOrgRow: any = null;
let mockPendingArteRows: any[] = [];

function buildSelectChain(rows: any[] | any) {
  const arr = Array.isArray(rows) ? rows : rows ? [rows] : [];
  const chain: any = {
    select: () => chain,
    eq: () => chain,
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
        if (table === "arte_cultura_organizacoes") {
          return buildSelectChain(mockPendingArteRows.length ? mockPendingArteRows : mockArteOrgRow);
        }
        if (table === "usuarios") {
          return buildSelectChain([
            {
              id: "user-arte-solo-1",
              nome: "Felipe Artista",
              email: "felipe.arte@ubt.app",
              role: "usuario",
              status: "active",
              created_at: "2026-12-07T10:00:00.000Z",
            },
          ]);
        }
        if (table === "profiles") {
          return buildSelectChain([
            {
              id: "user-arte-solo-1",
              name: "Felipe Artista",
              phone: "12999990000",
              role: "usuario",
              is_active: true,
              created_at: "2026-12-07T10:00:00.000Z",
            },
          ]);
        }
        return buildSelectChain([]);
      },
      update: (payload: any) => ({
        eq: (col: string, val: any) => {
          mockUpdate(table, payload, col, val);
          return Promise.resolve({ data: null, error: null });
        },
      }),
      insert: (payload: any) => {
        mockInsert(table, payload);
        return Promise.resolve({ data: null, error: null });
      },
    }),
    storage: {
      from: () => ({
        upload: (...args: any[]) => mockUpload(...args),
        getPublicUrl: (...args: any[]) => mockGetPublicUrl(...args),
      }),
    },
    channel: () => ({
      on: () => ({ subscribe: () => ({}) }),
    }),
    removeChannel: vi.fn(),
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "user-123",
    email: "fepasantander@gmail.com",
    name: "Felipe",
    role: "super_admin",
    loading: false,
  }),
}));

vi.mock("@/hooks/useCanonicalUserPrefill", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/hooks/useCanonicalUserPrefill")>();
  return {
    ...actual,
    useCanonicalUserPrefill: () => ({
      loading: false,
      prefill: {
        personal: {
          nome_completo: "Felipe",
          cpf: "12345678901",
          data_nascimento: "1990-01-01",
          sexo: "masculino",
          telefone: "12999990000",
          email: "fepasantander@gmail.com",
          chave_pix: "",
        },
        documents: {
          doc_tipo: "cnh",
          doc_frente_url: "",
          doc_verso_url: "",
          selfie_doc_url: "",
          cnh_frente_url: "https://cdn.ubt.app/kyc/cnh-frente.jpg",
          cnh_verso_url: "https://cdn.ubt.app/kyc/cnh-verso.jpg",
          cnh_selfie_url: "https://cdn.ubt.app/kyc/cnh-selfie.jpg",
          by_type: mockCanonicalPrefillDocsByType,
        },
        address: {
          cep: "",
          rua: "",
          numero: "",
          complemento: "",
          bairro: "Centro",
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
        sources_found: ["profiles"],
      },
      refresh: vi.fn(),
    }),
    syncCanonicalProfile: (...args: any[]) => mockSyncCanonicalProfile(...args),
  };
});

vi.mock("@/components/admin/AdminToast", () => ({
  useAdminToast: () => ({
    show: (...args: any[]) => mockToastShow(...args),
  }),
}));

vi.mock("@/components/prestador/PrestadorMapLight", () => ({
  default: () => <div data-testid="mock-prestador-map" />,
}));

vi.mock("@/hooks/useRealtimeChannel", () => ({
  useRealtimeChannel: vi.fn(),
}));

import { getCategoryDossierAttachments } from "@/lib/kycPdfExport";
import { ProviderKycDossierView } from "@/components/kyc/ProviderKycDossierView";
import PrestadorMototaxiOnline from "@/pages/PrestadorMototaxiOnline";
import PrestadorCarroOnline from "@/pages/PrestadorCarroOnline";
import PrestadorArteCulturaEventosPage from "@/pages/prestador/PrestadorArteCulturaEventosPage";
import AdminKycListPage from "@/pages/admin/AdminKycListPage";

describe("v1.34.4 — OOP Canonical KYC Docs, Remove Legacy Gear, Arte & Cultura Solo + Admin Pending KYC", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCanonicalPrefillDocsByType = {
      cnh: {
        frente_url: "https://cdn.ubt.app/kyc/cnh-frente.jpg",
        verso_url: "https://cdn.ubt.app/kyc/cnh-verso.jpg",
        selfie_url: "https://cdn.ubt.app/kyc/cnh-selfie.jpg",
      },
    };
    mockArteOrgRow = null;
    mockPendingArteRows = [];
    mockUpload.mockResolvedValue({ data: { path: "user-123/cnh_new.jpg" }, error: null });
    mockGetPublicUrl.mockReturnValue({
      data: { publicUrl: "https://cdn.ubt.app/kyc/cnh-frente-v2.jpg" },
    });
    mockSyncCanonicalProfile.mockResolvedValue({ ok: true });
  });

  it("1. OOP Inheritance: getCategoryDossierAttachments herda CNH de kyc_docs_by_type quando colunas de mototaxi são nulas (sem misturar RG)", () => {
    const motoAttachments = getCategoryDossierAttachments(
      "mototaxi",
      {
        cnh_frente_url: null,
        cnh_verso_url: null,
        selfie_cnh_url: null,
        crlv_url: "https://cdn.ubt.app/kyc/crlv.jpg",
      },
      {
        cnh: {
          frente_url: "https://cdn.ubt.app/kyc/cnh-frente.jpg",
          verso_url: "https://cdn.ubt.app/kyc/cnh-verso.jpg",
          selfie_url: "https://cdn.ubt.app/kyc/cnh-selfie.jpg",
        },
      },
    );

    expect(motoAttachments.find((a) => a.key === "cnh_frente_url")?.url).toBe(
      "https://cdn.ubt.app/kyc/cnh-frente.jpg",
    );
    expect(motoAttachments.find((a) => a.key === "cnh_verso_url")?.url).toBe(
      "https://cdn.ubt.app/kyc/cnh-verso.jpg",
    );
    expect(motoAttachments.find((a) => a.key === "selfie_cnh_url")?.url).toBe(
      "https://cdn.ubt.app/kyc/cnh-selfie.jpg",
    );

    // Isolamento de tipo: se categoria escolheu RG e usuário só tem CNH no mapa, não vaza CNH para RG
    const arteRgAttachments = getCategoryDossierAttachments(
      "arte_cultura",
      {
        doc_tipo: "rg",
        doc_frente_url: null,
        doc_verso_url: null,
        selfie_doc_url: null,
      },
      {
        cnh: {
          frente_url: "https://cdn.ubt.app/kyc/cnh-frente.jpg",
          verso_url: "https://cdn.ubt.app/kyc/cnh-verso.jpg",
          selfie_url: "https://cdn.ubt.app/kyc/cnh-selfie.jpg",
        },
      },
    );
    expect(arteRgAttachments.find((a) => a.key === "doc_frente_url")?.url ?? "").toBe("");
  });

  it("2. ProviderKycDossierView exibe os 3 documentos CNH herdados em mototaxi (zero 'Não enviado') e sincroniza profiles ao salvar", async () => {
    render(
      <ProviderKycDossierView
        userId="user-123"
        categoria="mototaxi"
        mode="self_edit"
        initialDossier={{
          categoria: "mototaxi",
          dados_pessoais: {
            nome: "Felipe",
            cpf: "52998224725",
            email: "fepasantander@gmail.com",
            data_nascimento: "1990-01-01",
            genero: "masculino",
            gender_locked_by_kyc: false,
          },
          kyc_docs_by_type: {
            cnh: {
              frente_url: "https://cdn.ubt.app/kyc/cnh-frente.jpg",
              verso_url: "https://cdn.ubt.app/kyc/cnh-verso.jpg",
              selfie_url: "https://cdn.ubt.app/kyc/cnh-selfie.jpg",
            },
          },
          categoria_dados: {
            kyc_status: "approved",
            brand: "Honda",
            model: "CG 160",
            year: 2023,
            plate: "ABC1D23",
            color: "Preta",
            cnh_frente_url: null,
            cnh_verso_url: null,
            selfie_cnh_url: null,
            crlv_url: "https://cdn.ubt.app/kyc/crlv.jpg",
          },
          mercado_pago: { connected: true, ambiente: "production" },
        }}
      />,
    );

    const frenteCard = screen.getByTestId("kyc-attachment-card-cnh_frente_url");
    const versoCard = screen.getByTestId("kyc-attachment-card-cnh_verso_url");
    const selfieCard = screen.getByTestId("kyc-attachment-card-selfie_cnh_url");

    expect(frenteCard.textContent).not.toContain("Não enviado");
    expect(versoCard.textContent).not.toContain("Não enviado");
    expect(selfieCard.textContent).not.toContain("Não enviado");
    expect(frenteCard.querySelector("img")?.getAttribute("src")).toBe(
      "https://cdn.ubt.app/kyc/cnh-frente.jpg",
    );

    fireEvent.click(screen.getByTestId("kyc-dossier-save-btn"));
    await waitFor(() => {
      expect(mockSyncCanonicalProfile).toHaveBeenCalledWith(
        expect.objectContaining({
          doc_tipo: "cnh",
          cnh_frente_url: "https://cdn.ubt.app/kyc/cnh-frente.jpg",
          cnh_verso_url: "https://cdn.ubt.app/kyc/cnh-verso.jpg",
          cnh_selfie_url: "https://cdn.ubt.app/kyc/cnh-selfie.jpg",
        }),
      );
    });
  });

  it("3. Telas operacionais de Mototáxi e Carros NÃO renderizam a engrenagem legada no topo", () => {
    const motoRender = render(
      <MemoryRouter initialEntries={["/app/prestador/mototaxi"]}>
        <PrestadorMototaxiOnline />
      </MemoryRouter>,
    );
    expect(motoRender.queryByLabelText("Configurações e Documentos")).toBeNull();
    expect(motoRender.queryByTitle("Meus Documentos e Regras")).toBeNull();
    motoRender.unmount();

    const carroRender = render(
      <MemoryRouter initialEntries={["/app/prestador/carros"]}>
        <PrestadorCarroOnline />
      </MemoryRouter>,
    );
    expect(carroRender.queryByLabelText("Configurações e Documentos")).toBeNull();
    expect(carroRender.queryByTitle("Meus Documentos e Regras")).toBeNull();
    carroRender.unmount();
  });

  it("4. Arte & Cultura (artista_solo): copy neutra sem chamar artista solo de 'troupe'", async () => {
    mockArteOrgRow = {
      id: "org-solo-1",
      user_id: "user-123",
      nome_evento_ou_entidade: "Felipe Violão & Voz",
      tipo_atuacao: "artista_solo",
      segmento_cultural: "musica",
      descricao: "Apresentações musicais acústicas na orla de Ubatuba.",
      kyc_status: "pending",
      ativo: false,
      created_at: "2026-12-07T10:00:00.000Z",
    };

    render(
      <MemoryRouter initialEntries={["/app/prestador/arte-cultura/eventos"]}>
        <PrestadorArteCulturaEventosPage />
      </MemoryRouter>,
    );

    const pendingBox = await screen.findByTestId("prestador-arte-kyc-pending");
    expect(pendingBox.textContent).toContain("verificação do seu cadastro cultural");
    expect(pendingBox.textContent).toContain("Felipe Violão & Voz");
    expect(pendingBox.textContent?.toLowerCase()).not.toContain("troupe");
  });

  it("5. /admin/kyc-pendentes lista cadastros pendentes de Arte & Cultura e aprova em 1 clique sem exigir associação", async () => {
    mockPendingArteRows = [
      {
        id: "org-solo-1",
        user_id: "user-arte-solo-1",
        nome_evento_ou_entidade: "Felipe Violão & Voz",
        tipo_atuacao: "artista_solo",
        kyc_status: "pending",
        ativo: false,
        created_at: "2026-12-07T12:00:00.000Z",
      },
    ];

    render(
      <MemoryRouter initialEntries={["/admin/kyc-pendentes"]}>
        <AdminKycListPage />
      </MemoryRouter>,
    );

    const row = await screen.findByTestId("admin-kyc-row-arte_cultura-user-arte-solo-1");
    expect(row.textContent).toContain("Felipe Violão & Voz");
    expect(row.textContent).toContain("Arte & Cultura");
    expect(row.textContent).toContain("Artista Solo");

    fireEvent.click(screen.getByTestId("admin-kyc-approve-arte_cultura-user-arte-solo-1"));

    await waitFor(() => {
      expect(mockUpdate).toHaveBeenCalledWith(
        "arte_cultura_organizacoes",
        expect.objectContaining({
          kyc_status: "approved",
          ativo: true,
        }),
        "user_id",
        "user-arte-solo-1",
      );
    });

    // Não deve tentar reescrever usuarios.role com 'prestador' para arte_cultura
    expect(mockUpdate).not.toHaveBeenCalledWith("usuarios", expect.anything(), expect.anything(), expect.anything());
    expect(mockToastShow).toHaveBeenCalledWith(
      expect.stringContaining("Arte & Cultura"),
    );
  });

  it("6. Contrato SQL: migration 20261207030000 existe com backfill reverso OOP e resolução unificada no RPC de dossiê", () => {
    const sqlPath = path.resolve(
      process.cwd(),
      "supabase/migrations/20261207030000_oop_unified_kyc_docs_resolution.sql",
    );
    expect(fs.existsSync(sqlPath)).toBe(true);
    const sql = fs.readFileSync(sqlPath, "utf-8");
    expect(sql).toContain("UPDATE public.prestador_mototaxi");
    expect(sql).toContain("UPDATE public.prestador_carro");
    expect(sql).toContain("public.admin_get_provider_category_kyc_dossier");
    expect(sql).toContain("kyc_docs_by_type");
    expect(sql).toContain("NOTIFY pgrst, 'reload schema'");
  });
});
