import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  deleteCalls: [] as Array<{ table: string; args: any[] }>,
  updateCalls: [] as Array<{ table: string; payload: any }>,
  currentUser: {
    uid: "user-1",
    name: "Usuária Teste",
    email: "usuaria@ubt.app",
    role: "prestador" as any,
    genero: "feminino" as any,
    sexo: "feminino",
    kycStatus: "approved",
    carroKycStatus: "approved",
    isLoading: false,
  },
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (table: string) => mocks.from(table),
    rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
    storage: { from: () => ({ getPublicUrl: (u: string) => ({ data: { publicUrl: u } }) }) },
    channel: () => ({
      on: () => ({
        subscribe: () => ({ send: vi.fn() }),
      }),
      subscribe: () => ({ send: vi.fn() }),
    }),
    removeChannel: vi.fn(),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "user-1", email: "usuaria@ubt.app", user_metadata: {} } } }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      updateUser: vi.fn().mockResolvedValue({ data: {}, error: null }),
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => mocks.currentUser,
  setCurrentUid: vi.fn(),
}));

vi.mock("@/hooks/useRealtimeChannel", () => ({
  useRealtimeChannel: vi.fn(),
}));

vi.mock("@/hooks/useActivationStatus", () => ({
  useActivationStatus: () => ({ status: null, refresh: vi.fn() }),
}));

vi.mock("@/hooks/useMototaxiQuickMessages", () => ({
  useMototaxiQuickMessages: () => ({ messages: [], status: "idle", isSending: false, error: null, sendMessage: vi.fn() }),
}));

vi.mock("@/hooks/useCarroQuickMessages", () => ({
  useCarroQuickMessages: () => ({ messages: [], status: "idle", isSending: false, error: null, sendMessage: vi.fn() }),
}));

vi.mock("@/components/mototaxi/MototaxiMap", () => ({
  default: () => <div data-testid="moto-map-stub" />,
}));

vi.mock("@/components/carros/CarroMap", () => ({
  default: () => <div data-testid="carro-map-stub" />,
}));

vi.mock("@/components/prestador/PrestadorMapLight", () => ({
  default: () => <div data-testid="prestador-map-stub" />,
}));

vi.mock("@/lib/geoService", () => ({
  searchAddressesWithSessionToken: vi.fn().mockResolvedValue([]),
  getPlaceDetails: vi.fn().mockResolvedValue(null),
  createAutocompleteSessionToken: vi.fn().mockReturnValue("tok"),
  reverseGeocode: vi.fn().mockResolvedValue("Itaguá, Ubatuba - SP"),
  geocodeAddress: vi.fn().mockResolvedValue(null),
  getRouteInfo: vi.fn().mockResolvedValue(null),
}));

import AmbulantesCatalogoPage from "@/pages/AmbulantesCatalogoPage";
import MototaxiTomadorPage from "@/pages/MototaxiTomador";
import CarroTomadorPage from "@/pages/CarroTomador";
import PrestadorMototaxiOnline from "@/pages/PrestadorMototaxiOnline";
import PrestadorCarroOnline from "@/pages/PrestadorCarroOnline";
import ConfigPerfilPage from "@/pages/ConfigPerfilPage";
import { RideProvider } from "@/contexts/RideContext";
import { getVisibleServices } from "@/pages/AppHome";
import * as verticalFlags from "@/config/verticalFlags";
import { shouldProviderSeeRide } from "@/lib/genderRules";

function buildChain(table: string, result: { data?: any; error?: any; count?: number } = {}) {
  const promise = Promise.resolve({
    data: result.data ?? null,
    error: result.error ?? null,
    count: result.count ?? 0,
  });
  let isDelete = false;
  const chain: any = {
    select: () => chain,
    eq: (...args: any[]) => {
      if (isDelete) {
        mocks.deleteCalls.push({ table, args });
      }
      return chain;
    },
    in: () => chain,
    is: () => chain,
    gte: () => chain,
    or: () => chain,
    order: () => chain,
    limit: () => chain,
    insert: () => chain,
    upsert: () => promise,
    update: (payload: any) => {
      mocks.updateCalls.push({ table, payload });
      return chain;
    },
    delete: () => {
      isDelete = true;
      return chain;
    },
    single: () =>
      Promise.resolve({
        data: Array.isArray(result.data) ? result.data[0] ?? null : (result.data ?? null),
        error: result.error ?? null,
      }),
    maybeSingle: () =>
      Promise.resolve({
        data: Array.isArray(result.data) ? result.data[0] ?? null : (result.data ?? null),
        error: result.error ?? null,
      }),
    then: (resolve: any, reject: any) => promise.then(resolve, reject),
  };
  return chain;
}

describe("v1.25.0 — Reset de Cardápio Padrão + Micro-UX Grupo/Opção + De Mulher para Mulher (Moto/Carro) + Novas Categorias Profissionais", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    mocks.deleteCalls = [];
    mocks.updateCalls = [];
    mocks.currentUser.uid = "user-1";
    mocks.currentUser.genero = "feminino";
    mocks.currentUser.sexo = "feminino";
    mocks.currentUser.kycStatus = "approved";
    mocks.currentUser.carroKycStatus = "approved";
    mocks.from.mockImplementation((table: string) => buildChain(table, { data: [] }));
  });

  it("1. AmbulantesCatalogoPage: botão 'Voltar para configuração padrão' abre modal Dark Gamer/Bet (zero window.confirm), deleta apenas prestador_id do usuário e exibe micro-ajuda Grupo vs. Opção", async () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/AmbulantesCatalogoPage.tsx"),
      "utf8",
    );
    expect(src).not.toMatch(/\bconfirm\s*\(/);
    expect(src.toLowerCase()).not.toContain("sub-categoria");
    expect(src.toLowerCase()).not.toContain("sub-sub-categoria");

    const sampleTree = [
      {
        id: "cat-bebidas",
        prestador_id: null,
        parent_id: null,
        categoria_slug: "bebidas",
        nivel: 1,
        slug: "bebidas",
        nome: "Bebidas",
        subtitulo: "Água e drinks",
        tipo_selecao: "categoria",
        preco_sugerido: 0,
        ordem: 10,
        obrigatorio: false,
        modo_preco: "base",
        ativo_padrao: true,
      },
      {
        id: "item-agua",
        prestador_id: null,
        parent_id: "cat-bebidas",
        categoria_slug: "bebidas",
        nivel: 2,
        slug: "agua-de-coco",
        nome: "Água de Coco",
        subtitulo: "Gelada",
        tipo_selecao: "item",
        preco_sugerido: 12,
        ordem: 10,
        obrigatorio: false,
        modo_preco: "base",
        ativo_padrao: true,
      },
    ];

    mocks.from.mockImplementation((table: string) => {
      if (table === "ambulante_menu_tree") return buildChain(table, { data: sampleTree });
      return buildChain(table, { data: [] });
    });

    // Tela raiz: Voltar para configuração padrão (todo o cardápio)
    const { unmount } = render(
      <MemoryRouter initialEntries={["/app/prestador/ambulantes/cardapio"]}>
        <AmbulantesCatalogoPage />
      </MemoryRouter>,
    );

    const resetBtn = await screen.findByTestId("menu-reset-default-all-btn");
    expect(resetBtn).toHaveTextContent("Voltar para configuração padrão");
    fireEvent.click(resetBtn);

    const modal = await screen.findByTestId("menu-reset-confirm-modal");
    expect(modal).toBeInTheDocument();
    expect(Number(modal.style.zIndex)).toBe(10050);

    fireEvent.click(screen.getByTestId("menu-reset-confirm-btn"));

    await waitFor(() => {
      expect(mocks.deleteCalls).toContainEqual({
        table: "prestador_ambulante_menu_config",
        args: ["prestador_id", "user-1"],
      });
      expect(mocks.deleteCalls).toContainEqual({
        table: "ambulante_menu_tree",
        args: ["prestador_id", "user-1"],
      });
    });
    unmount();

    // Tela da categoria: micro-ajuda Grupo de Opções vs Opção + modal microhelp
    render(
      <MemoryRouter initialEntries={["/app/prestador/ambulantes/cardapio/bebidas"]}>
        <Routes>
          <Route
            path="/app/prestador/ambulantes/cardapio/:categoriaSlug"
            element={<AmbulantesCatalogoPage />}
          />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("menu-reset-default-category-btn")).toBeInTheDocument();
    const microhelp = screen.getByTestId("menu-item-options-microhelp-item-agua");
    expect(microhelp.textContent).toContain("Grupo de Opções:");
    expect(microhelp.textContent).toContain("Opção:");

    fireEvent.click(screen.getByTestId("menu-add-group-item-agua"));
    expect(await screen.findByTestId("menu-modal-microhelp")).toHaveTextContent(
      /Agrupa escolhas com regra/i,
    );
  });

  it("2. Tomadora (Moto e Carro): exibe toggle 'De Mulher para Mulher' EXCLUSIVAMENTE para genero='feminino' e oculta completamente para 'masculino'", async () => {
    // Mulher em MototaxiTomador
    mocks.currentUser.genero = "feminino";
    mocks.currentUser.sexo = "feminino";
    const { unmount: u1 } = render(
      <MemoryRouter initialEntries={["/app/mototaxi"]}>
        <RideProvider>
          <MototaxiTomadorPage />
        </RideProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByTestId("mototaxi-women-only-toggle")).toBeInTheDocument();
    u1();

    // Mulher em CarroTomador
    const { unmount: u2 } = render(
      <MemoryRouter initialEntries={["/app/carros"]}>
        <CarroTomadorPage />
      </MemoryRouter>,
    );
    expect(await screen.findByTestId("carro-women-only-toggle")).toBeInTheDocument();
    u2();

    // Homem em MototaxiTomador -> oculto (inexistente no DOM)
    mocks.currentUser.genero = "masculino";
    mocks.currentUser.sexo = "masculino";
    const { unmount: u3 } = render(
      <MemoryRouter initialEntries={["/app/mototaxi"]}>
        <RideProvider>
          <MototaxiTomadorPage />
        </RideProvider>
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.queryByTestId("mototaxi-women-only-toggle")).toBeNull();
      expect(screen.queryByTestId("mototaxi-women-only-card")).toBeNull();
    });
    u3();

    // Homem em CarroTomador -> oculto (inexistente no DOM)
    render(
      <MemoryRouter initialEntries={["/app/carros"]}>
        <CarroTomadorPage />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.queryByTestId("carro-women-only-toggle")).toBeNull();
      expect(screen.queryByTestId("carro-women-only-card")).toBeNull();
    });
  });

  it("3. Prestadora (Moto e Carro) + ConfigPerfil KYC lock + regra shouldProviderSeeRide: toggle visível apenas para mulheres, persiste atender_somente_mulheres e filtra corretamente", async () => {
    // Regras puras de despacho espelhando o Postgres
    expect(
      shouldProviderSeeRide(
        { somente_mulheres: true, tomador_genero: "feminino" },
        { isFemaleDriver: false, atenderSomenteMulheres: false },
      ),
    ).toBe(false);
    expect(
      shouldProviderSeeRide(
        { somente_mulheres: true, tomador_genero: "feminino" },
        { isFemaleDriver: true, atenderSomenteMulheres: false },
      ),
    ).toBe(true);
    expect(
      shouldProviderSeeRide(
        { somente_mulheres: false, tomador_genero: "masculino" },
        { isFemaleDriver: true, atenderSomenteMulheres: true },
      ),
    ).toBe(false);
    expect(
      shouldProviderSeeRide(
        { somente_mulheres: false, tomador_genero: "feminino" },
        { isFemaleDriver: true, atenderSomenteMulheres: true },
      ),
    ).toBe(true);

    // Prestadora mulher em Moto: vê toggle e grava atender_somente_mulheres = true
    mocks.currentUser.genero = "feminino";
    mocks.currentUser.sexo = "feminino";
    mocks.from.mockImplementation((table: string) => {
      if (table === "prestador_mototaxi") {
        return buildChain(table, {
          data: { modalidade: "carona_entrega", is_online: false, gender: "feminino", atender_somente_mulheres: false },
        });
      }
      if (table === "prestador_carro") {
        return buildChain(table, {
          data: { modalidade: "carona_entrega", is_online: false, gender: "feminino", atender_somente_mulheres: false },
        });
      }
      return buildChain(table, { data: null });
    });

    const { unmount: u1 } = render(
      <MemoryRouter initialEntries={["/app/prestador/mototaxi/online"]}>
        <PrestadorMototaxiOnline />
      </MemoryRouter>,
    );
    const motoToggle = await screen.findByTestId("prestador-mototaxi-women-only-toggle");
    fireEvent.click(motoToggle);
    await waitFor(() => {
      expect(mocks.updateCalls).toContainEqual(
        expect.objectContaining({
          table: "prestador_mototaxi",
          payload: expect.objectContaining({ atender_somente_mulheres: true }),
        }),
      );
    });
    u1();

    // Prestadora mulher em Carro: vê toggle e grava atender_somente_mulheres = true
    mocks.updateCalls = [];
    const { unmount: u2 } = render(
      <MemoryRouter initialEntries={["/app/prestador/carros/online"]}>
        <PrestadorCarroOnline />
      </MemoryRouter>,
    );
    const carroToggle = await screen.findByTestId("prestador-carro-women-only-toggle");
    fireEvent.click(carroToggle);
    await waitFor(() => {
      expect(mocks.updateCalls).toContainEqual(
        expect.objectContaining({
          table: "prestador_carro",
          payload: expect.objectContaining({ atender_somente_mulheres: true }),
        }),
      );
    });
    u2();

    // Prestador homem em Moto e Carro: toggles não existem no DOM
    mocks.currentUser.genero = "masculino";
    mocks.currentUser.sexo = "masculino";
    mocks.from.mockImplementation((table: string) =>
      buildChain(table, { data: { modalidade: "carona_entrega", gender: "masculino", atender_somente_mulheres: false } }),
    );
    const { unmount: u3 } = render(
      <MemoryRouter initialEntries={["/app/prestador/mototaxi/online"]}>
        <PrestadorMototaxiOnline />
      </MemoryRouter>,
    );
    expect(screen.queryByTestId("prestador-mototaxi-women-only-toggle")).toBeNull();
    u3();

    const { unmount: u4 } = render(
      <MemoryRouter initialEntries={["/app/prestador/carros/online"]}>
        <PrestadorCarroOnline />
      </MemoryRouter>,
    );
    expect(screen.queryByTestId("prestador-carro-women-only-toggle")).toBeNull();
    u4();

    // ConfigPerfilPage: trava gênero com badge 'Validado no KYC' quando KYC aprovado
    render(
      <MemoryRouter initialEntries={["/app/config/perfil"]}>
        <ConfigPerfilPage />
      </MemoryRouter>,
    );
    const select = (await screen.findByTestId("config-perfil-genero-select")) as HTMLSelectElement;
    expect(select.disabled).toBe(true);
    expect(screen.getByTestId("config-perfil-genero-kyc-badge")).toHaveTextContent(
      "Validado no KYC",
    );
  });

  it("4. Categorias Profissionais: remove 'Praia', adiciona 'Adegas', 'Casa & Reparos' e 'Esportes & Bem-estar' em ordem alfabética exata (Produção e Homologação) + contrato SQL v1.25.0", () => {
    // Produção (diaristas = false, adegas/pizzas/arte_cultura = true)
    vi.spyOn(verticalFlags, "isVerticalEnabled").mockImplementation((v) => v !== "diaristas" && v !== "pets");
    const prodList = getVisibleServices();
    expect(prodList.filter((s) => s.available).map((s) => s.label)).toEqual([
      "Adegas",
      "Ambulantes",
      "Arte & Cultura",
      "Carros",
      "Côco & Cia",
      "Mototaxi",
      "Pizzas",
    ]);
    expect(prodList.filter((s) => !s.available).map((s) => s.label)).toEqual([
      "Barcos",
      "Beleza",
      "Casa & Reparos",
      "Diaristas",
      "Esportes & Bem-estar",
      "Pets",
    ]);
    expect(prodList.some((s) => s.label === "Praia")).toBe(false);

    // Homologação (todas ativas exceto futuras)
    vi.spyOn(verticalFlags, "isVerticalEnabled").mockImplementation(
      (v) => v !== "pets",
    );
    const hmlList = getVisibleServices();
    expect(hmlList.filter((s) => s.available).map((s) => s.label)).toEqual([
      "Adegas",
      "Ambulantes",
      "Arte & Cultura",
      "Carros",
      "Côco & Cia",
      "Diaristas",
      "Mototaxi",
      "Pizzas",
    ]);
    expect(hmlList.filter((s) => !s.available).map((s) => s.label)).toEqual([
      "Barcos",
      "Beleza",
      "Casa & Reparos",
      "Esportes & Bem-estar",
      "Pets",
    ]);
    expect(hmlList.some((s) => s.label === "Praia")).toBe(false);

    // Contrato da migration SQL v1.25.0
    const sql = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261205020000_women_to_women_moto_carro.sql",
      ),
      "utf8",
    );
    expect(sql).toContain("only_female_passengers_allowed");
    expect(sql).toContain("only_female_providers_allowed");
    expect(sql).toContain("only_female_driver_allowed");
    expect(sql).toContain("provider_women_only_mismatch");
    expect(sql).toContain("post_kyc_gender_change_forbidden");
    expect(sql).toContain("can_provider_view_ride");
    expect(sql).toContain("NOTIFY pgrst, 'reload schema'");
  });
});
