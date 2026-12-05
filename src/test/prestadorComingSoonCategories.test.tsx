import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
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

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: () => buildEmptyChain(),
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

  it("1. PrestadorHome em Produção exibe Ativos A→Z seguidos de Em breve A→Z (Adegas, Beleza, Casa & Reparos, Diaristas, Esportes & Bem-estar) bloqueados sem navegação e sem Praia", () => {
    mockIsProd = true;
    render(
      <MemoryRouter>
        <PrestadorHome />
      </MemoryRouter>,
    );

    const list = screen.getByTestId("prestador-opportunities-list");
    const titles = Array.from(list.querySelectorAll("h3")).map((el) => el.textContent?.trim());

    expect(titles).toEqual([
      "Ambulantes",
      "Carros",
      "Mototaxi",
      "Adegas",
      "Beleza",
      "Casa & Reparos",
      "Diaristas",
      "Esportes & Bem-estar",
    ]);
    expect(titles).not.toContain("Praia");

    for (const key of ["adegas", "beleza", "casa_reparos", "diaristas", "esportes_bem_estar"]) {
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

  it("2. PrestadorHome em Homologação exibe Diaristas no bloco Ativos A→Z e mantém Adegas, Beleza, Casa & Reparos e Esportes & Bem-estar em Em breve A→Z", () => {
    mockIsProd = false;
    render(
      <MemoryRouter>
        <PrestadorHome />
      </MemoryRouter>,
    );

    const list = screen.getByTestId("prestador-opportunities-list");
    const titles = Array.from(list.querySelectorAll("h3")).map((el) => el.textContent?.trim());

    expect(titles).toEqual([
      "Ambulantes",
      "Carros",
      "Diaristas",
      "Mototaxi",
      "Adegas",
      "Beleza",
      "Casa & Reparos",
      "Esportes & Bem-estar",
    ]);

    const diaristasBtn = screen.getByTestId("prestador-opportunity-diaristas") as HTMLButtonElement;
    expect(diaristasBtn.disabled).toBe(false);

    for (const key of ["adegas", "beleza", "casa_reparos", "esportes_bem_estar"]) {
      const btn = screen.getByTestId(`prestador-opportunity-${key}`) as HTMLButtonElement;
      expect(btn.disabled).toBe(true);
      expect(btn.getAttribute("data-coming-soon")).toBe("true");
    }
  });

  it("3. ConfigServicosPage mantém ordem exata Ativos A→Z → Em breve A→Z em Produção e Homologação, sem Praia e com respiro seguro", () => {
    mockIsProd = true;
    const { unmount } = render(
      <MemoryRouter>
        <ConfigServicosPage />
      </MemoryRouter>,
    );

    const prodList = screen.getByTestId("config-servicos-list");
    const prodOrder = Array.from(prodList.children).map((el) => el.getAttribute("data-testid"));
    expect(prodOrder).toEqual([
      "config-servico-item-ambulantes",
      "config-servico-item-carros",
      "config-servico-item-mototaxi",
      "config-servico-item-adegas",
      "config-servico-item-beleza",
      "config-servico-item-casa_reparos",
      "config-servico-item-diaristas",
      "config-servico-item-esportes_bem_estar",
    ]);
    expect(screen.getByTestId("config-servico-item-diaristas").getAttribute("data-coming-soon")).toBe("true");
    expect(prodList.textContent).not.toContain("Praia");
    unmount();

    mockIsProd = false;
    render(
      <MemoryRouter>
        <ConfigServicosPage />
      </MemoryRouter>,
    );

    const hmlList = screen.getByTestId("config-servicos-list");
    const hmlOrder = Array.from(hmlList.children).map((el) => el.getAttribute("data-testid"));
    expect(hmlOrder).toEqual([
      "config-servico-item-ambulantes",
      "config-servico-item-carros",
      "config-servico-item-diaristas",
      "config-servico-item-mototaxi",
      "config-servico-item-adegas",
      "config-servico-item-beleza",
      "config-servico-item-casa_reparos",
      "config-servico-item-esportes_bem_estar",
    ]);
    expect(screen.getByTestId("config-servico-item-diaristas").getAttribute("data-coming-soon")).toBe("false");
  });

  it("4. ConfigIndexPage na seção Categorias do Prestador espelha Ativos A→Z → Em breve A→Z e bloqueia clique das categorias Em breve", () => {
    mockIsProd = true;
    render(
      <MemoryRouter>
        <ConfigIndexPage />
      </MemoryRouter>,
    );

    const expectedProdKeys = [
      "ambulantes",
      "carros",
      "coco_cia",
      "mototaxi",
      "adegas",
      "beleza",
      "casa_reparos",
      "diaristas",
      "esportes_bem_estar",
    ];
    const nodes = expectedProdKeys.map((k) => screen.getByTestId(`config-index-cat-${k}`));
    for (let i = 0; i < nodes.length - 1; i++) {
      expect(
        nodes[i].compareDocumentPosition(nodes[i + 1]) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }

    for (const k of ["adegas", "beleza", "casa_reparos", "diaristas", "esportes_bem_estar"]) {
      const node = screen.getByTestId(`config-index-cat-${k}`);
      expect(node.getAttribute("data-coming-soon")).toBe("true");
      expect(node.getAttribute("aria-disabled")).toBe("true");
      expect(node.textContent).toContain("Em breve");
    }
  });
});
