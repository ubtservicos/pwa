import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

import {
  ProviderKycWizardModal,
  getKycWizardSteps,
  type KycCategoryKey,
} from "@/components/kyc/ProviderKycWizardModal";
import {
  MP_REGISTRATION_LANDING_URL,
  saveKycWizardResume,
  readKycWizardResume,
  clearKycWizardResume,
} from "@/components/financeiro/MercadoPagoConnectBox";
import {
  PRAIAS_UBATUBA,
  PRAIA_OUTRA_OPTION,
  BAIRROS_UBATUBA,
} from "@/lib/ubatubaLocations";

const mockFrom = vi.fn();
const mockRpc = vi.fn();
const mockInvoke = vi.fn();
const mockUpload = vi.fn();
const mockGetPublicUrl = vi.fn();
let mockMpConnected = true;
let mockProfileData: Record<string, any> = {
  name: "Ana Caiçara",
  cpf: "52998224725",
  data_nascimento: "1993-04-12",
  genero: "feminino",
};

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "user-kyc-1",
    name: "Ana Caiçara",
    email: "ana@ubt.app",
    phone: "12999990001",
    role: "prestador",
    isLoading: false,
  }),
}));

vi.mock("@/hooks/useKycVault", () => ({
  useKycVault: () => ({
    vault: {
      cnhFrenteUrl: "https://cdn.ubt/cnh-frente.jpg",
      cnhVersoUrl: "https://cdn.ubt/cnh-verso.jpg",
      rgCnhFrenteUrl: "https://cdn.ubt/rg-frente.jpg",
      rgCnhVersoUrl: "https://cdn.ubt/rg-verso.jpg",
      selfieUrl: "https://cdn.ubt/selfie.jpg",
    },
    loading: false,
  }),
}));

vi.mock("@/hooks/useGeolocation", () => ({
  useGeolocation: () => ({
    coords: { lat: -23.43, lng: -45.08 },
    address: "Rua Guarani, Itaguá, Ubatuba - SP",
    refresh: vi.fn(),
  }),
}));

function makeChain(result: { data?: any; error?: any } = { data: null, error: null }) {
  const ch: any = {
    select: vi.fn(() => ch),
    eq: vi.fn(() => ch),
    order: vi.fn(() => ch),
    limit: vi.fn(() => ch),
    update: vi.fn(() => ch),
    upsert: vi.fn(() => Promise.resolve({ data: result.data, error: null })),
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
    functions: {
      invoke: (...args: any[]) => mockInvoke(...args),
    },
    auth: {
      getUser: vi.fn().mockResolvedValue({
        data: { user: { id: "user-kyc-1", email: "ana@ubt.app" } },
      }),
    },
    storage: {
      from: () => ({
        upload: (...args: any[]) => mockUpload(...args),
        getPublicUrl: (...args: any[]) => mockGetPublicUrl(...args),
      }),
    },
  },
}));

describe("v1.27.0 — Motor Unificado de KYC em Modais (todas as categorias + MercadoPagoConnectBox + Catálogos Ubatuba)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    mockMpConnected = true;
    mockProfileData = {
      name: "Ana Caiçara",
      cpf: "52998224725",
      data_nascimento: "1993-04-12",
      genero: "feminino",
    };
    mockUpload.mockResolvedValue({ error: null });
    mockGetPublicUrl.mockReturnValue({ data: { publicUrl: "https://cdn.ubt/uploaded.jpg" } });
    mockRpc.mockResolvedValue({ data: { id: "amb-1" }, error: null });

    mockFrom.mockImplementation((table: string) => {
      if (table === "marketplace_accounts") {
        return makeChain({
          data: mockMpConnected
            ? {
                status: "CONNECTED",
                connected_at: "2026-12-05T10:00:00Z",
                mercado_pago_user_id: "MP-998877",
                ambiente: "production",
              }
            : null,
          error: null,
        });
      }
      if (table === "profiles") {
        return makeChain({ data: mockProfileData, error: null });
      }
      return makeChain({ data: null, error: null });
    });
  });

  it("1. Contagem exata de etapas por família de categoria, catálogos completos de Ubatuba e z-index 10050 acima da BottomNav (1500)", () => {
    expect(getKycWizardSteps("mototaxi").length).toBe(6);
    expect(getKycWizardSteps("carros").length).toBe(6);
    expect(getKycWizardSteps("ambulantes").length).toBe(6);
    expect(getKycWizardSteps("diaristas").length).toBe(4);
    expect(getKycWizardSteps("beleza").length).toBe(4);
    expect(getKycWizardSteps("esportes_bem_estar").length).toBe(4);
    expect(getKycWizardSteps("casa_reparos").length).toBe(4);
    expect(getKycWizardSteps("adegas").length).toBe(5);
    expect(getKycWizardSteps("adegas", { isEstablishmentAccount: true }).length).toBe(7);

    expect(PRAIAS_UBATUBA.length).toBeGreaterThanOrEqual(50);
    expect(PRAIAS_UBATUBA[PRAIAS_UBATUBA.length - 1]).toBe(PRAIA_OUTRA_OPTION);
    expect(BAIRROS_UBATUBA.length).toBeGreaterThanOrEqual(45);
    expect(BAIRROS_UBATUBA).toContain("Itaguá");
    expect(BAIRROS_UBATUBA).toContain("Maranduba");

    render(
      <MemoryRouter>
        <ProviderKycWizardModal isOpen category="mototaxi" onClose={vi.fn()} />
      </MemoryRouter>,
    );

    const dialog = screen.getByTestId("provider-kyc-wizard-modal");
    expect(Number(dialog.style.zIndex)).toBe(10050);
    expect(Number(dialog.style.zIndex)).toBeGreaterThan(1500);
  });

  it("2. Passo 1 (Sim/Não Mercado Pago), Passo 2 (MercadoPagoConnectBox bloqueia desconectado, libera conectado + retomada OAuth) e Passo 3 (pré-preenchimento + edição + persistência)", async () => {
    // 2a) Persistência de retomada OAuth
    saveKycWizardResume({ category: "ambulantes", step: 2, returnPath: "/app/prestador/home" });
    const resumed = readKycWizardResume();
    expect(resumed?.category).toBe("ambulantes");
    expect(resumed?.step).toBe(2);
    clearKycWizardResume();
    expect(readKycWizardResume()).toBeNull();

    // 2b) Passo 1 -> Não tenho conta abre link oficial do Mercado Pago
    mockMpConnected = false;
    const { unmount } = render(
      <MemoryRouter>
        <ProviderKycWizardModal isOpen category="diaristas" onClose={vi.fn()} />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId("kyc-mp-no-btn"));
    const link = screen.getByTestId("kyc-mp-open-registration-link") as HTMLAnchorElement;
    expect(link.href).toBe(MP_REGISTRATION_LANDING_URL);
    expect(link.target).toBe("_blank");

    // Avança para Passo 2 -> desconectado mantém Próximo bloqueado
    fireEvent.click(screen.getByTestId("kyc-wizard-next-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("mp-connect-box-disconnected")).toBeTruthy();
    });
    expect((screen.getByTestId("kyc-wizard-next-btn") as HTMLButtonElement).disabled).toBe(true);
    unmount();

    // 2c) Agora com Mercado Pago já conectado -> Sim avança para Passo 2, libera Próximo, e Passo 3 pré-preenche e salva
    mockMpConnected = true;
    render(
      <MemoryRouter>
        <ProviderKycWizardModal isOpen category="diaristas" onClose={vi.fn()} />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId("kyc-mp-yes-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("mp-connect-box-connected")).toBeTruthy();
    });
    expect((screen.getByTestId("kyc-wizard-next-btn") as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(screen.getByTestId("kyc-wizard-next-btn"));
    await waitFor(() => {
      expect((screen.getByTestId("kyc-input-fullname") as HTMLInputElement).value).toBe("Ana Caiçara");
    });
    expect((screen.getByTestId("kyc-input-cpf") as HTMLInputElement).value).toBe("529.982.247-25");

    // Edita nome e avança para Passo 4 (persistindo em profiles)
    fireEvent.change(screen.getByTestId("kyc-input-fullname"), {
      target: { value: "Ana Caiçara Silva" },
    });
    fireEvent.click(screen.getByTestId("kyc-wizard-next-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("kyc-step-id-docs")).toBeTruthy();
    });
    expect(mockFrom).toHaveBeenCalledWith("profiles");
  });

  it("3. Mototaxi oculta portas/ar-condicionado, Carros exige ambos no Passo 6; Ambulantes (6 passos) suporta Entrega+Taxa e praia 'Outra' digitada manualmente", async () => {
    // 3a) Mototaxi Passo 6 vs Carros Passo 6
    const { unmount: unmountMoto } = render(
      <MemoryRouter>
        <ProviderKycWizardModal isOpen category="mototaxi" initialStep={6} onClose={vi.fn()} />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("kyc-step-vehicle-data")).toBeTruthy();
    expect(screen.queryByTestId("kyc-select-portas")).toBeNull();
    expect(screen.queryByTestId("kyc-checkbox-ar")).toBeNull();
    expect(screen.getByTestId("kyc-checkbox-ear")).toBeTruthy();
    unmountMoto();

    const { unmount: unmountCarro } = render(
      <MemoryRouter>
        <ProviderKycWizardModal isOpen category="carros" initialStep={6} onClose={vi.fn()} />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("kyc-select-portas")).toBeTruthy();
    expect(screen.getByTestId("kyc-checkbox-ar")).toBeTruthy();
    unmountCarro();

    // 3b) Ambulantes Passos 5 e 6 (Entrega + Taxa + Praia Outra + Quiosque + submit_ambulante_kyc)
    const onComplete = vi.fn();
    render(
      <MemoryRouter>
        <ProviderKycWizardModal
          isOpen
          category="ambulantes"
          initialStep={5}
          onClose={vi.fn()}
          onComplete={onComplete}
        />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("kyc-step-amb-modality")).toBeTruthy();
    fireEvent.change(screen.getByTestId("kyc-amb-taxa-entrega"), { target: { value: "5,50" } });
    fireEvent.click(screen.getByTestId("kyc-wizard-next-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("kyc-step-amb-structure")).toBeTruthy();
    });

    fireEvent.change(screen.getByTestId("kyc-amb-praia-select"), {
      target: { value: PRAIA_OUTRA_OPTION },
    });
    fireEvent.change(screen.getByTestId("kyc-amb-praia-outra-input"), {
      target: { value: "Praia das Conchas Norte" },
    });
    fireEvent.click(screen.getByTestId("kyc-amb-estrutura-quiosque"));
    fireEvent.click(screen.getByTestId("kyc-wizard-finish-btn"));

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith(
        "submit_ambulante_kyc",
        expect.objectContaining({
          p_delivery_fee: 5.5,
          p_praia_atuacao: PRAIA_OUTRA_OPTION,
          p_praia_outra: "Praia das Conchas Norte",
          p_tipo_estrutura: "quiosque",
        }),
      );
    });
    expect(onComplete).toHaveBeenCalledWith("ambulantes");
  });

  it("4. Adegas (Passo 7) filtra BAIRROS_UBATUBA com autocomplete/checkboxes e registra veículos de entrega; migration SQL 20261205040000 cumpre contrato integral", async () => {
    const onComplete = vi.fn();
    render(
      <MemoryRouter>
        <ProviderKycWizardModal
          isOpen
          category="adegas"
          initialStep={7}
          isEstablishmentAccount
          onClose={vi.fn()}
          onComplete={onComplete}
        />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("kyc-wizard-progress-label").textContent).toBe("Etapa 7 de 7");
    fireEvent.change(screen.getByTestId("kyc-adega-bairro-search"), { target: { value: "Itaguá" } });
    const checkbox = screen.getByTestId("kyc-adega-bairros-list").querySelector("input[type='checkbox']") as HTMLInputElement;
    fireEvent.click(checkbox);
    expect(screen.getByTestId("kyc-adega-selected-bairros").textContent).toContain("Itaguá");

    fireEvent.click(screen.getByTestId("kyc-adega-veiculo-moto"));
    fireEvent.click(screen.getByTestId("kyc-adega-veiculo-carro"));
    fireEvent.click(screen.getByTestId("kyc-wizard-finish-btn"));

    await waitFor(() => {
      expect(onComplete).toHaveBeenCalledWith("adegas");
    });

    // Verifica que ConfigFinanceiroPage reutiliza MercadoPagoConnectBox (zero duplicação)
    const finSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/ConfigFinanceiroPage.tsx"),
      "utf8",
    );
    expect(finSrc).toContain("MercadoPagoConnectBox");
    expect(finSrc).not.toContain("window.confirm");

    // Contrato SQL da migration 20261205040000
    const sqlSrc = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261205040000_unified_kyc_wizard_schema.sql",
      ),
      "utf8",
    );
    expect(sqlSrc).toContain("CREATE TABLE IF NOT EXISTS public.prestador_beleza");
    expect(sqlSrc).toContain("trg_sync_provider_beleza_membership");
    expect(sqlSrc).toContain("ADD COLUMN IF NOT EXISTS data_nascimento date");
    expect(sqlSrc).toContain("ADD COLUMN IF NOT EXISTS bairros_atendidos text[]");
    expect(sqlSrc).toContain("ADD COLUMN IF NOT EXISTS veiculos_entrega text[]");
    expect(sqlSrc).toContain("ADD COLUMN IF NOT EXISTS praia_outra text");
    expect(sqlSrc).toContain("NOTIFY pgrst, 'reload schema'");
  });
});
