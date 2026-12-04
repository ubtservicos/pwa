import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import React from "react";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  insert: vi.fn(),
  invoke: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return {
    ...actual,
    useNavigate: () => mocks.navigate,
  };
});

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (...args: any[]) => mocks.from(...args),
    functions: { invoke: (...args: any[]) => mocks.invoke(...args) },
    storage: { from: () => ({ getPublicUrl: (u: string) => ({ data: { publicUrl: u } }) }) },
    channel: () => ({ on: () => ({ subscribe: () => ({}) }) }),
    removeChannel: vi.fn(),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "user-1" } } }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "user-1",
    name: "Cliente Praia",
    email: "cli@ubt.app",
    role: "tomador",
    isLoading: false,
  }),
}));

vi.mock("@/lib/geoService", () => ({
  reverseGeocode: vi.fn().mockResolvedValue("Praia Grande, Ubatuba - SP"),
}));

vi.mock("@/hooks/useCheckoutFeeConfig", () => ({
  useCheckoutFeeConfig: () => ({ creditCardFeePercent: 4.99, loading: false }),
}));

vi.mock("@/components/UBTMap", () => ({
  default: ({ children }: any) => <div data-testid="ubt-map-stub">{children}</div>,
  isValidLatLng: () => true,
}));

vi.mock("@vis.gl/react-google-maps", () => ({
  AdvancedMarker: ({ children }: any) => <div>{children}</div>,
}));

vi.mock("@/components/Payment/CheckoutUniversal", () => ({
  default: (props: any) => (
    <div data-testid="checkout-universal-stub">
      Cartão ({props.serviceType} · R$ {props.amount})
    </div>
  ),
}));

import * as verticalFlags from "@/config/verticalFlags";
import { getVisibleServices } from "@/pages/AppHome";
import AmbulantesDiscoveryPage from "@/pages/AmbulantesDiscoveryPage";
import AmbulantesCatalogoPage from "@/pages/AmbulantesCatalogoPage";
import AmbulanteCarrinhoPage from "@/pages/AmbulanteCarrinhoPage";
import AmbulantePedidoPage from "@/pages/AmbulantePedidoPage";
import AmbulantesGerenciarPedidoPage from "@/pages/AmbulantesGerenciarPedidoPage";
import { AmbulantePedidoProvider, useAmbulantePedido } from "@/contexts/AmbulantePedidoContext";
import { AMBULANTE_PRESET_MESSAGES } from "@/hooks/useAmbulanteQuickMessages";
import {
  encodeDeliveryReferenceWithZone,
  isAmbulanteCategoryHidden,
  isAmbulanteProductHidden,
  parseDeliveryReferenceZone,
} from "@/lib/ambulantesCatalog";
import { calculateCheckoutBreakdown } from "@/lib/checkoutPricing";

function buildChain(result: { data?: any; error?: any }) {
  const promise = Promise.resolve({ data: result.data ?? null, error: result.error ?? null });
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    gt: () => chain,
    order: () => chain,
    insert: (...args: any[]) => {
      mocks.insert(...args);
      return chain;
    },
    update: vi.fn(() => chain),
    delete: vi.fn(() => chain),
    single: () => promise,
    maybeSingle: () => promise,
    then: (resolve: any, reject: any) => promise.then(resolve, reject),
  };
  return chain;
}

function SeedCart({ children }: { children: React.ReactNode }) {
  const { setSession, addItem } = useAmbulantePedido();
  const [ready, setReady] = React.useState(false);
  React.useEffect(() => {
    setSession("vend-1", {
      prestadorId: "vend-1",
      nome: "Barraca Praia Grande",
      emoji: "🥥",
      rating: 5,
      deliveryFee: 5,
      modalidades: ["entrega", "retirada"],
    });
    addItem("prod-1", 20, "Água de Coco", "🥥", 5);
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return ready ? <>{children}</> : null;
}

describe("v1.22.0 — Ambulantes em Produção, Ordenação Alfabética, 'O que você deseja?', Ocultação de Sorvetes, Faixa de Areia e Pagamentos", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("1. Ambulantes está ativo em Produção (diaristas segue 'Em breve') e AppHome ordena Ativos A->Z e depois Em breve A->Z", () => {
    const prodCtx = {
      hostname: "ubtservicos.vercel.app",
      supabaseUrl: "https://bfqidoduceusbqlnrsol.supabase.co",
      envOverrides: {},
    };
    expect(verticalFlags.isVerticalEnabled("ambulantes", prodCtx)).toBe(true);
    expect(verticalFlags.isVerticalEnabled("diaristas", prodCtx)).toBe(false);

    vi.spyOn(verticalFlags, "isVerticalEnabled").mockImplementation((v) => v !== "diaristas");
    const visible = getVisibleServices();

    const activeLabels = visible.filter((s) => s.available).map((s) => s.label);
    const soonLabels = visible.filter((s) => !s.available).map((s) => s.label);

    expect(activeLabels).toEqual(["Ambulantes", "Carros", "Côco & Cia", "Mototaxi"]);
    expect(soonLabels).toEqual(["Beleza", "Diaristas", "Praia"]);
    expect(visible.map((s) => s.label)).toEqual([...activeLabels, ...soonLabels]);
  });

  it("2. Entrada de Ambulantes exibe subtítulo 'O que você deseja?', lista produtos disponíveis e oculta completamente Sorvetes no Tomador e no Prestador", async () => {
    expect(isAmbulanteCategoryHidden("Sorvete")).toBe(true);
    expect(isAmbulanteCategoryHidden("sorvetes")).toBe(true);
    expect(isAmbulanteCategoryHidden("Picolés de Fruta")).toBe(true);
    expect(isAmbulanteCategoryHidden("Bebidas")).toBe(false);
    expect(isAmbulanteProductHidden({ categoria: "Picolés Premium", nome_produto: "Magnum" })).toBe(true);
    expect(isAmbulanteProductHidden({ categoria: "Bebidas", nome_produto: "Água de Coco" })).toBe(false);

    mocks.from.mockImplementation((table: string) => {
      if (table === "ambulante_cardapios_padrao") {
        return buildChain({
          data: [
            { id: "cat-bebidas", name: "Bebidas", emoji: "🥤", status: "Ativo" },
            { id: "cat-sorvete", name: "Sorvete", emoji: "🍦", status: "Ativo" },
          ],
        });
      }
      if (table === "produtos_padrao") {
        return buildChain({
          data: [
            { id: "p-coco", nome_produto: "Água de Coco Gelada", categoria: "Bebidas", preco_sugerido: 12, imagem_url: null, ativo: true },
            { id: "p-magnum", nome_produto: "Magnum Branco", categoria: "Picolés Premium", preco_sugerido: 16, imagem_url: null, ativo: true },
          ],
        });
      }
      return buildChain({ data: [] });
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={["/app/ambulantes"]}>
        <AmbulantesDiscoveryPage />
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("ambulantes-discovery-subtitle")).toHaveTextContent(
      "O que você deseja?",
    );
    expect(await screen.findByText("Água de Coco Gelada")).toBeInTheDocument();
    expect(screen.queryByText("Magnum Branco")).not.toBeInTheDocument();
    expect(screen.queryByText(/^Sorvete$/i)).not.toBeInTheDocument();
    unmount();

    // Visão do Prestador (AmbulantesCatalogoPage) também oculta Sorvete
    render(
      <MemoryRouter initialEntries={["/app/prestador/ambulantes/cardapio"]}>
        <AmbulantesCatalogoPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Bebidas")).toBeInTheDocument();
    });
    expect(screen.queryByText(/^Sorvete$/i)).not.toBeInTheDocument();
  });

  it("3. Seletor obrigatório Beira-mar vs Orla / Entrada da praia bloqueia envio se não selecionado, persiste no pedido e aparece como badge no Tomador, no Ambulante e no Chat", async () => {
    const encoded = encodeDeliveryReferenceWithZone("beira_mar", "Guarda-sol azul");
    expect(encoded).toBe("[FAIXA:BEIRA_MAR] Guarda-sol azul");
    expect(parseDeliveryReferenceZone(encoded)).toEqual({
      zone: "beira_mar",
      label: "Beira-mar",
      shortDesc: "Perto da água / areia dura",
      visualRef: "Guarda-sol azul",
    });

    // Presets do chat coerentes com Beira-mar e Orla
    expect(AMBULANTE_PRESET_MESSAGES.tomador.join(" ")).toContain(
      "Estou na beira-mar, pode vir ao meu encontro próximo à água.",
    );
    expect(AMBULANTE_PRESET_MESSAGES.tomador.join(" ")).toContain(
      "Estou na entrada/orla da praia, pode vir ao meu encontro atrás dos guarda-sóis.",
    );

    mocks.from.mockImplementation((table: string) => {
      if (table === "pedidos") {
        return buildChain({ data: { id: "ped-zone-1" }, error: null });
      }
      return buildChain({ data: null, error: null });
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={["/app/ambulantes/carrinho"]}>
        <AmbulantePedidoProvider>
          <SeedCart>
            <AmbulanteCarrinhoPage />
          </SeedCart>
        </AmbulantePedidoProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("sand-zone-selector")).toBeTruthy();
      expect(screen.getByTestId("ambulante-carrinho-address-input")).toBeTruthy();
    });

    fireEvent.change(screen.getByTestId("ambulante-carrinho-address-input"), {
      target: { value: "Praia Grande, Ubatuba - SP" },
    });

    // Tenta enviar sem escolher faixa de areia -> bloqueado!
    fireEvent.click(screen.getByRole("button", { name: /Enviar Pedido/i }));
    expect(mocks.insert).not.toHaveBeenCalled();

    // Seleciona "Orla / Entrada da praia" + referência visual e envia
    fireEvent.click(screen.getByTestId("sand-zone-orla_entrada"));
    fireEvent.change(screen.getByTestId("ambulante-carrinho-ref-input"), {
      target: { value: "Quiosque 4" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Enviar Pedido/i }));

    await waitFor(() => {
      expect(mocks.insert).toHaveBeenCalledWith(
        expect.objectContaining({
          delivery_referencia: "[FAIXA:ORLA_ENTRADA] Quiosque 4",
        }),
      );
    });
    unmount();

    // Badge visível no Pedido do Tomador e no Gerenciamento do Ambulante + Pagamento transparente PIX/Cartão
    mocks.from.mockImplementation((table: string) => {
      if (table === "pedidos") {
        return buildChain({
          data: {
            id: "ped-zone-1",
            tomador_id: "user-1",
            prestador_id: "vend-1",
            status: "ready",
            modalidade: "entrega",
            subtotal: 20,
            delivery_fee: 5,
            total: 25,
            delivery_address: "Praia Grande, Ubatuba",
            delivery_referencia: "[FAIXA:ORLA_ENTRADA] Quiosque 4",
            created_at: new Date().toISOString(),
            pedido_itens: [],
          },
        });
      }
      return buildChain({ data: null });
    });

    const { unmount: unmountTomador } = render(
      <MemoryRouter initialEntries={["/app/ambulantes/pedido/ped-zone-1"]}>
        <AmbulantePedidoProvider>
          <Routes>
            <Route path="/app/ambulantes/pedido/:id" element={<AmbulantePedidoPage />} />
          </Routes>
        </AmbulantePedidoProvider>
      </MemoryRouter>,
    );

    const tomadorBadge = await screen.findByTestId("pedido-sand-zone-badge");
    expect(tomadorBadge).toHaveTextContent("Orla / Entrada da praia");
    expect(tomadorBadge).toHaveTextContent("Quiosque 4");

    // Transparência de taxas PIX vs. Cartão de Crédito (paridade Mototaxistas/Carros)
    const pixBtn = screen.getByTestId("ambulante-pay-tab-pix");
    const cardBtn = screen.getByTestId("ambulante-pay-tab-card");
    const cardExpected = calculateCheckoutBreakdown(25, "card", 4.99);
    expect(pixBtn).toHaveTextContent("Sem acréscimo");
    expect(pixBtn).toHaveTextContent("25,00");
    expect(cardBtn).toHaveTextContent("4,99%");
    expect(cardBtn).toHaveTextContent(cardExpected.chargedAmount.toFixed(2).replace(".", ","));

    // Alterna para Cartão -> exibe CheckoutPriceTransparencyCard (card) e CheckoutUniversal
    fireEvent.click(cardBtn);
    expect(screen.getByTestId("checkout-price-transparency")).toHaveAttribute("data-method", "card");
    expect(screen.getByTestId("checkout-universal-stub")).toBeTruthy();
    unmountTomador();

    // Badge visível no card do Ambulante (AmbulantesGerenciarPedidoPage)
    render(
      <MemoryRouter initialEntries={["/app/prestador/ambulantes/pedido/ped-zone-1"]}>
        <Routes>
          <Route path="/app/prestador/ambulantes/pedido/:id" element={<AmbulantesGerenciarPedidoPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const providerBadge = await screen.findByTestId("provider-pedido-sand-zone-badge");
    expect(providerBadge).toHaveTextContent("Orla / Entrada da praia");
    expect(providerBadge).toHaveTextContent("Quiosque 4");
  });
});
