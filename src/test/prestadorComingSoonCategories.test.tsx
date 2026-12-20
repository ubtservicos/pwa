import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const mockNavigate = vi.fn();
let mockIsProd = true;

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

vi.mock("@/config/verticalFlags", async () => {
  const actual = await vi.importActual<typeof import("@/config/verticalFlags")>("@/config/verticalFlags");
  return {
    ...actual,
    isVerticalEnabled: (vertical: string) => {
      if (vertical === "diaristas") return !mockIsProd;
      if (vertical === "pets") return false;
      return true;
    },
  };
});

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "provider-user-1",
    name: "João Prestador",
    email: "joao@ubt.com",
    role: "prestador",
    status: "active",
    isLoading: false,
    kycStatus: "none",
    carroKycStatus: "none",
    ambulanteKycStatus: "none",
    diaristaKycStatus: "none",
    mototaxiActive: false,
    carroActive: false,
    ambulanteDeliveryFee: 0,
  }),
}));

vi.mock("@/hooks/useTheme", () => ({
  useTheme: () => ({
    bg: "#09090B",
    surface: "#121215",
    border: "#27272A",
    text: "#FFFFFF",
    subtle: "#A1A1AA",
    muted: "#71717A",
  }),
}));

vi.mock("@/components/app/GuidedOnboarding", () => ({
  default: () => null,
}));
vi.mock("@/components/prestador/MototaxiIncomingRideListener", () => ({
  default: () => null,
}));
vi.mock("@/components/prestador/CarroIncomingRideListener", () => ({
  default: () => null,
}));
vi.mock("@/components/ActivationNextStepCard", () => ({
  ActivationNextStepCard: () => null,
}));
vi.mock("@/components/AreaSwitcherDropdown", () => ({
  AreaSwitcherDropdown: () => null,
}));
vi.mock("@/components/settings/BiometricsSettingsCard", () => ({
  default: () => null,
}));

function buildEmptyChain() {
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    order: () => chain,
    limit: () => chain,
    maybeSingle: () => Promise.resolve({ data: null, error: null }),
    single: () => Promise.resolve({ data: null, error: null }),
    then: (resolve: any) => Promise.resolve({ data: [], error: null }).then(resolve),
  };
  return chain;
}

let mockRegisteredCategories: Array<{ categoria: string; kyc_status: string }> = [
  { categoria: "mototaxi", kyc_status: "approved" },
  { categoria: "ambulantes", kyc_status: "pending" },
];

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: () => buildEmptyChain(),
    rpc: vi.fn((fnName: string) => {
      if (fnName === "admin_list_client_kyc_categories") {
        return Promise.resolve({ data: mockRegisteredCategories, error: null });
      }
      return Promise.resolve({ data: [], error: null });
    }),
    channel: () => ({
      on: () => ({ subscribe: () => ({}) }),
    }),
    removeChannel: vi.fn(),
    auth: {
      signOut: vi.fn(),
      updateUser: vi.fn(),
    },
  },
}));

import PrestadorHome from "@/pages/PrestadorHome";
import ConfigServicosPage from "@/pages/ConfigServicosPage";
import ConfigIndexPage from "@/pages/ConfigIndexPage";

describe("v1.26.1 — Área do Prestador: espelhamento de Adegas, Casa & Reparos e Esportes & Bem-estar em 'Em breve' + ordenação alfabética", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsProd = true;
    localStorage.setItem("ubt_onboarded_prestador", "true");
    localStorage.setItem("ubt_active_area", "prestador");
  });

  it("1. PrestadorHome em Produção exibe Ativos A→Z (incluindo Adegas) seguidos de Em breve A→Z (Beleza, Casa & Reparos, Diaristas, Esportes & Bem-estar) bloqueados sem navegação e sem Praia", () => {
    mockIsProd = true;
    render(
      <MemoryRouter>
        <PrestadorHome />
      </MemoryRouter>,
    );

    const list = screen.getByTestId("prestador-opportunities-list");
    const titles = Array.from(list.querySelectorAll("h3")).map((el) => el.textContent?.trim());

    expect(titles).toEqual([
      "Adegas",
      "Ambulantes",
      "Arte & Cultura",
      "Barcos",
      "Carros",
      "Mototaxi",
      "Pizzas",
      "Beleza",
      "Casa & Reparos",
      "Diaristas",
      "Esportes & Bem-estar",
      "Pets",
    ]);
    expect(titles).not.toContain("Praia");

    const adegasBtn = screen.getByTestId("prestador-opportunity-adegas") as HTMLButtonElement;
    expect(adegasBtn.disabled).toBe(false);
    expect(adegasBtn.getAttribute("data-coming-soon")).toBe("false");

    for (const key of ["beleza", "casa_reparos", "diaristas", "esportes_bem_estar"]) {
      const btn = screen.getByTestId(`prestador-opportunity-${key}`) as HTMLButtonElement;
      expect(btn.disabled).toBe(true);
      expect(btn.getAttribute("aria-disabled")).toBe("true");
      expect(btn.getAttribute("data-coming-soon")).toBe("true");
      expect(screen.getByTestId(`prestador-opportunity-badge-${key}`).textContent?.trim()).toBe("Em breve");
      fireEvent.click(btn);
    }

    expect(mockNavigate).not.toHaveBeenCalled();

    // Verifica respiro inferior seguro acima da BottomNav (1500)
    const src = fs.readFileSync(path.resolve(process.cwd(), "src/pages/PrestadorHome.tsx"), "utf8");
    expect(src).toContain("pb-32");
    expect(src).toContain("safe-area-inset-bottom");
  });

  it("2. PrestadorHome em Homologação exibe Adegas e Diaristas no bloco Ativos A→Z e mantém Beleza, Casa & Reparos e Esportes & Bem-estar em Em breve A→Z", () => {
    mockIsProd = false;
    render(
      <MemoryRouter>
        <PrestadorHome />
      </MemoryRouter>,
    );

    const list = screen.getByTestId("prestador-opportunities-list");
    const titles = Array.from(list.querySelectorAll("h3")).map((el) => el.textContent?.trim());

    expect(titles).toEqual([
      "Adegas",
      "Ambulantes",
      "Arte & Cultura",
      "Barcos",
      "Carros",
      "Diaristas",
      "Mototaxi",
      "Pizzas",
      "Beleza",
      "Casa & Reparos",
      "Esportes & Bem-estar",
      "Pets",
    ]);

    const diaristasBtn = screen.getByTestId("prestador-opportunity-diaristas") as HTMLButtonElement;
    expect(diaristasBtn.disabled).toBe(false);
    const adegasBtn = screen.getByTestId("prestador-opportunity-adegas") as HTMLButtonElement;
    expect(adegasBtn.disabled).toBe(false);

    for (const key of ["beleza", "casa_reparos", "esportes_bem_estar"]) {
      const btn = screen.getByTestId(`prestador-opportunity-${key}`) as HTMLButtonElement;
      expect(btn.disabled).toBe(true);
      expect(btn.getAttribute("data-coming-soon")).toBe("true");
    }
  });

  it("3. ConfigServicosPage exibe EXCLUSIVAMENTE as categorias cadastradas do usuário em ordem alfabética sem sub-opções e navega direto para /app/config/servicos/:categoria", async () => {
    mockRegisteredCategories = [
      { categoria: "mototaxi", kyc_status: "approved" },
      { categoria: "ambulantes", kyc_status: "pending" },
    ];
    const { unmount } = render(
      <MemoryRouter>
        <ConfigServicosPage />
      </MemoryRouter>,
    );

    const list = await screen.findByTestId("config-servicos-list");
    const ids = Array.from(list.children).map((el) => el.getAttribute("data-testid"));
    expect(ids).toEqual([
      "config-servico-item-ambulantes",
      "config-servico-item-mototaxi",
    ]);

    expect(list.textContent).not.toContain("Taxa de Entrega Individual");
    expect(list.textContent).not.toContain("Cardápio & Estoque Diário");
    expect(list.textContent).not.toContain("Carros");
    expect(list.textContent).not.toContain("Côco & Cia");
    expect(list.textContent).not.toContain("Em breve");

    fireEvent.click(screen.getByTestId("config-servico-item-ambulantes"));
    expect(mockNavigate).toHaveBeenCalledWith("/app/config/servicos/ambulantes");
    unmount();

    // Empty state quando usuário não tem nenhuma categoria cadastrada
    mockRegisteredCategories = [];
    render(
      <MemoryRouter>
        <ConfigServicosPage />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByTestId("config-servicos-empty")).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("config-servicos-empty-cta"));
    expect(mockNavigate).toHaveBeenCalledWith("/app/prestador/home");
  });

  it("4. ConfigIndexPage na seção Categorias exibe EXCLUSIVAMENTE categorias cadastradas do usuário e navega direto para /app/config/servicos/:categoria", async () => {
    mockRegisteredCategories = [
      { categoria: "mototaxi", kyc_status: "approved" },
      { categoria: "ambulantes", kyc_status: "approved" },
    ];
    render(
      <MemoryRouter>
        <ConfigIndexPage />
      </MemoryRouter>,
    );

    const list = await screen.findByTestId("config-index-categories-list");
    const ids = Array.from(list.children).map((el) => el.getAttribute("data-testid"));
    expect(ids).toEqual([
      "config-index-cat-ambulantes",
      "config-index-cat-mototaxi",
    ]);
    expect(list.textContent).not.toContain("Carros");
    expect(list.textContent).not.toContain("Côco & Cia");
    expect(list.textContent).not.toContain("Em breve");

    fireEvent.click(screen.getByTestId("config-index-cat-mototaxi"));
    expect(mockNavigate).toHaveBeenCalledWith("/app/config/servicos/mototaxi");
  });
});
