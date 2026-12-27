import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const {
  mockRpc,
  mockFrom,
  mockGetUser,
  mockCurrentUserRef,
} = vi.hoisted(() => ({
  mockRpc: vi.fn(),
  mockFrom: vi.fn(),
  mockGetUser: vi.fn(),
  mockCurrentUserRef: {
    current: {
      uid: "72dfbb97-1933-4406-b6cd-755746bec68d",
      name: "Felipe Patricio Cataldo Santander",
      email: "fepasantander@gmail.com",
      phone: "11953423954",
      role: "usuario",
      status: "active",
      kycStatus: "approved",
      carroKycStatus: "none",
      ambulanteKycStatus: "approved",
      diaristaKycStatus: "none",
      isLoading: false,
    } as any,
  },
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: mockRpc,
    from: mockFrom,
    channel: vi.fn(() => ({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn(),
    })),
    removeChannel: vi.fn(),
    auth: {
      getUser: mockGetUser,
      signOut: vi.fn().mockResolvedValue({ error: null }),
    },
    storage: {
      from: vi.fn(() => ({
        upload: vi.fn().mockResolvedValue({ error: null }),
        getPublicUrl: vi.fn(() => ({ data: { publicUrl: "https://cdn.ubt/new-doc.jpg" } })),
      })),
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => mockCurrentUserRef.current,
}));

vi.mock("@/hooks/useKycVault", () => ({
  useKycVault: () => ({ vault: null, loading: false }),
}));

vi.mock("@/hooks/useGeolocation", () => ({
  useGeolocation: () => ({ coords: null, address: "", refresh: vi.fn() }),
}));

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({ context: null, loading: false, refresh: vi.fn() }),
  clearAccessContextCache: vi.fn(),
}));

vi.mock("@/hooks/useActivationStatus", () => ({
  useActivationStatus: () => ({
    status: { step2_done: true, step3_mp_done: true },
    loading: false,
    step2Done: true,
    step3MpDone: true,
    refresh: vi.fn(),
  }),
  clearActivationStatusCache: vi.fn(),
}));

vi.mock("@/components/ActivationNextStepCard", () => ({
  ActivationNextStepCard: () => <div data-testid="mock-activation-card" />,
}));
vi.mock("@/components/AreaSwitcherDropdown", () => ({
  AreaSwitcherDropdown: () => <div data-testid="mock-area-switcher" />,
}));
vi.mock("@/components/app/GuidedOnboarding", () => ({ default: () => null }));
vi.mock("@/components/prestador/MototaxiIncomingRideListener", () => ({ default: () => null }));
vi.mock("@/components/prestador/CarroIncomingRideListener", () => ({ default: () => null }));

import { ProviderKycWizardModal } from "@/components/kyc/ProviderKycWizardModal";
import PrestadorHome from "@/pages/PrestadorHome";
import { clearCanonicalPrefillCache } from "@/hooks/useCanonicalUserPrefill";

function makeQueryChain(result: { data?: any; error?: any } = { data: null, error: null }) {
  const chain: any = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    insert: vi.fn(() => chain),
    update: vi.fn(() => chain),
    upsert: vi.fn(() => chain),
    single: vi.fn(() => Promise.resolve(result)),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    then: (resolve: any, reject?: any) => Promise.resolve(result).then(resolve, reject),
  };
  return chain;
}

/**
 * Simula um PostgrestFilterBuilder real do @supabase/supabase-js v2:
 * possui `.then()`, mas NÃO possui `.catch()`!
 */
function makePostgrestThenable<T>(value: T) {
  return {
    then(onFulfilled?: (v: T) => any, onRejected?: (e: any) => any) {
      return Promise.resolve(value).then(onFulfilled, onRejected);
    },
  };
}

const CNH_ONLY_PREFILL = {
  authenticated: true,
  user_id: "72dfbb97-1933-4406-b6cd-755746bec68d",
  gender_locked_by_kyc: true,
  personal: {
    nome_completo: "Felipe Patricio Cataldo Santander",
    cpf: "30464502810",
    data_nascimento: "1982-03-19",
    email: "fepasantander@gmail.com",
    telefone: "(11) 95342-3954",
    sexo: "masculino",
    chave_pix: "",
    tipo_chave_pix: "",
  },
  documents: {
    doc_tipo: "cnh",
    doc_frente_url: "https://cdn.ubt/fepa-cnh-frente.jpg",
    doc_verso_url: "https://cdn.ubt/fepa-cnh-verso.jpg",
    selfie_doc_url: "https://cdn.ubt/fepa-cnh-selfie.jpg",
    cnh_frente_url: "https://cdn.ubt/fepa-cnh-frente.jpg",
    cnh_verso_url: "https://cdn.ubt/fepa-cnh-verso.jpg",
    cnh_selfie_url: "https://cdn.ubt/fepa-cnh-selfie.jpg",
    cnh_numero: "12345678900",
    ear_cnh: true,
    by_type: {
      cnh: {
        frente_url: "https://cdn.ubt/fepa-cnh-frente.jpg",
        verso_url: "https://cdn.ubt/fepa-cnh-verso.jpg",
        selfie_url: "https://cdn.ubt/fepa-cnh-selfie.jpg",
      },
    },
  },
  address: {
    cep: "11680-000",
    rua: "Av. Iperoig",
    numero: "420",
    complemento: "",
    bairro: "Centro",
    cidade: "Ubatuba",
    estado: "SP",
    latitude: null,
    longitude: null,
  },
  business: {
    nome_fantasia: "",
    razao_social: "",
    cnpj: "",
    cnpj_doc_url: "",
    inscricao_estadual: "",
    inscricao_estadual_doc_url: "",
    alvara_funcionamento_url: "",
    bairros_atendidos: [],
    horario_funcionamento: "",
    titular_pix_doacao: "",
    chave_pix_doacao: "",
  },
  sources_found: ["auth.users", "profiles", "prestador_mototaxi"],
};

describe("v1.34.3 — Isolamento por Tipo de Documento, Link Social Opcional em Arte & Cultura, PrestadorHome e Contrato SQL", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem("ubt_tour_completed_prestador", "true");
    clearCanonicalPrefillCache();
    mockCurrentUserRef.current = {
      uid: "72dfbb97-1933-4406-b6cd-755746bec68d",
      name: "Felipe Patricio Cataldo Santander",
      email: "fepasantander@gmail.com",
      phone: "11953423954",
      role: "usuario",
      status: "active",
      kycStatus: "approved",
      carroKycStatus: "none",
      ambulanteKycStatus: "approved",
      diaristaKycStatus: "none",
      isLoading: false,
    };
    mockGetUser.mockResolvedValue({
      data: { user: { id: "72dfbb97-1933-4406-b6cd-755746bec68d", email: "fepasantander@gmail.com" } },
      error: null,
    });
    mockFrom.mockImplementation(() => makeQueryChain({ data: null, error: null }));
    mockRpc.mockImplementation((fn: string) => {
      if (fn === "get_my_canonical_prefill_data") {
        return makePostgrestThenable({ data: CNH_ONLY_PREFILL, error: null });
      }
      if (fn === "sync_my_canonical_profile_data") {
        return makePostgrestThenable({ data: { ok: true }, error: null });
      }
      return makePostgrestThenable({ data: { found: false }, error: null });
    });
  });

  it("1. Trocar doc_tipo de CNH para Passaporte/RG limpa previews, remove badge 'Já cadastrado ✓' e banner verde; voltar para CNH restaura imediatamente", async () => {
    render(
      <MemoryRouter>
        <ProviderKycWizardModal isOpen category="adegas" initialStep={4} onClose={vi.fn()} />
      </MemoryRouter>,
    );

    // Abre com CNH selecionada e micro-check ✓ SOMENTE em CNH
    await waitFor(() => {
      expect(screen.getByTestId("kyc-reused-docs-banner")).toBeInTheDocument();
      expect(screen.getByTestId("kyc-upload-doc-frente-reused-badge")).toHaveTextContent("Já cadastrado ✓");
      expect(screen.getByTestId("kyc-doc-tipo-saved-check-cnh")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("kyc-doc-tipo-saved-check-rg")).not.toBeInTheDocument();
    expect(screen.queryByTestId("kyc-doc-tipo-saved-check-passaporte")).not.toBeInTheDocument();
    expect(screen.queryByTestId("kyc-doc-tipo-saved-check-rne")).not.toBeInTheDocument();

    // Troca para Passaporte -> slots ficam vazios, sem miniatura da CNH, sem badge e sem banner verde
    fireEvent.click(screen.getByTestId("kyc-doc-tipo-passaporte"));

    expect(screen.queryByTestId("kyc-reused-docs-banner")).not.toBeInTheDocument();
    expect(screen.queryByTestId("kyc-upload-doc-frente-reused-badge")).not.toBeInTheDocument();
    expect(screen.queryByTestId("kyc-upload-doc-verso-reused-badge")).not.toBeInTheDocument();
    expect(screen.queryByTestId("kyc-upload-selfie-doc-reused-badge")).not.toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();

    // Tentar avançar com Passaporte vazio deve exigir envio real
    fireEvent.click(screen.getByTestId("kyc-wizard-next-btn"));
    expect(screen.getByTestId("kyc-wizard-error")).toHaveTextContent(/Envie a frente, o verso/i);

    // Troca para RG -> também vazio (nunca herda CNH)
    fireEvent.click(screen.getByTestId("kyc-doc-tipo-rg"));
    expect(screen.queryByTestId("kyc-reused-docs-banner")).not.toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();

    // Volta para CNH -> fotos, banner verde e badge 'Já cadastrado ✓' reaparecem imediatamente
    fireEvent.click(screen.getByTestId("kyc-doc-tipo-cnh"));
    expect(screen.getByTestId("kyc-reused-docs-banner")).toBeInTheDocument();
    expect(screen.getByTestId("kyc-upload-doc-frente-reused-badge")).toHaveTextContent("Já cadastrado ✓");
  });

  it("2. Etapa 2 de Arte & Cultura exibe 'Link público de rede social ou portfólio (Opcional)' e permite avançar e concluir com o campo vazio", async () => {
    const upsertSpy = vi.fn().mockResolvedValue({ data: null, error: null });
    mockFrom.mockImplementation((table: string) => {
      if (table === "arte_cultura_organizacoes") {
        const chain = makeQueryChain({ data: null, error: null });
        chain.upsert = upsertSpy;
        return chain;
      }
      return makeQueryChain({ data: null, error: null });
    });

    const onComplete = vi.fn();
    render(
      <MemoryRouter>
        <ProviderKycWizardModal
          isOpen
          category="arte_cultura"
          initialStep={2}
          onClose={vi.fn()}
          onComplete={onComplete}
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("kyc-step-arte-troupe")).toBeInTheDocument();
    });

    expect(screen.getByText("Link público de rede social ou portfólio (Opcional)")).toBeInTheDocument();

    fireEvent.change(screen.getByTestId("kyc-arte-input-nome-entidade"), {
      target: { value: "Grupo Caiçara Sem Instagram" },
    });
    fireEvent.change(screen.getByTestId("kyc-arte-input-descricao"), {
      target: { value: "Apresentações gratuitas de música e teatro nas praças de Ubatuba." },
    });

    // Link social VAZIO -> deve avançar sem erro para Etapa 3
    fireEvent.click(screen.getByTestId("kyc-wizard-next-btn"));
    expect(await screen.findByTestId("kyc-step-arte-apoio")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("kyc-arte-declaracao-checkbox"));
    fireEvent.click(screen.getByTestId("kyc-wizard-finish-btn"));

    await waitFor(() => {
      expect(upsertSpy).toHaveBeenCalledTimes(1);
      expect(onComplete).toHaveBeenCalledWith("arte_cultura");
    });
    expect(upsertSpy.mock.calls[0][0].link_rede_social).toBeNull();
  });

  it("3. PrestadorHome exibe nome real (nunca 'Olá, Visitante'), tolera PostgREST thenable sem .catch() e lista Mototaxi, Ambulantes e Arte & Cultura em 'Meus Serviços Ativos' (fora de 'Mais Oportunidades')", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "prestador_mototaxi") {
        return makeQueryChain({
          data: { user_id: "72dfbb97-1933-4406-b6cd-755746bec68d", kyc_status: "approved" },
          error: null,
        });
      }
      if (table === "prestador_ambulante") {
        return makeQueryChain({
          data: { user_id: "72dfbb97-1933-4406-b6cd-755746bec68d", kyc_status: "approved" },
          error: null,
        });
      }
      if (table === "arte_cultura_organizacoes") {
        return makeQueryChain({
          data: { user_id: "72dfbb97-1933-4406-b6cd-755746bec68d", kyc_status: "pending" },
          error: null,
        });
      }
      return makeQueryChain({ data: null, error: null });
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={["/app/prestador/home"]}>
        <PrestadorHome />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("prestador-home-greeting")).toHaveTextContent("Olá, Felipe 👋");
    expect(screen.getByTestId("prestador-home-greeting").textContent).not.toContain("Visitante");

    await waitFor(() => {
      expect(screen.getByTestId("prestador-active-card-mototaxi")).toBeInTheDocument();
      expect(screen.getByTestId("prestador-active-card-ambulante")).toBeInTheDocument();
      expect(screen.getByTestId("prestador-active-card-arte_cultura")).toBeInTheDocument();
      // v1.60.0: KYC não-impeditivo não marca card ativo como pendente/bloqueado
      expect(screen.queryByTestId("prestador-active-pending-badge-arte_cultura")).not.toBeInTheDocument();
    });

    // Não duplicam em Mais Oportunidades
    const oppList = screen.getByTestId("prestador-opportunities-list");
    expect(oppList.textContent).not.toContain("Ambulantes");
    expect(oppList.textContent).not.toContain("Arte & Cultura");
    unmount();

    // Mesmo se user.name vier corrompido como "Visitante", jamais renderiza "Olá, Visitante"
    mockCurrentUserRef.current = {
      ...mockCurrentUserRef.current,
      name: "Visitante",
      email: "fepasantander@gmail.com",
    };
    render(
      <MemoryRouter initialEntries={["/app/prestador/home"]}>
        <PrestadorHome />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("prestador-home-greeting").textContent).not.toContain("Visitante");
  });

  it("4. Contrato SQL da migration 20261207020000 define can_view_provider_category_kyc(text), kyc_docs_by_type, filtro anti-'Visitante' e documents.by_type", () => {
    const sqlPath = path.resolve(
      process.cwd(),
      "supabase/migrations/20261207020000_fix_kyc_view_rpc_doc_type_map_and_visitante_name.sql",
    );
    const sql = fs.readFileSync(sqlPath, "utf8");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.can_view_provider_category_kyc(p_categoria text)");
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS kyc_docs_by_type jsonb");
    expect(sql).toContain("public._clean_non_placeholder_name");
    expect(sql).toContain("'by_type', v_by_type");
    expect(sql).toContain("NOTIFY pgrst, 'reload schema'");
  });
});
