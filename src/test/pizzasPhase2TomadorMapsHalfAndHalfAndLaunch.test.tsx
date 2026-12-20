import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const mockNavigate = vi.fn();
const mockFrom = vi.fn();
const mockInvoke = vi.fn();
const mockInsertCalls: Array<{ table: string; payload: any }> = [];
const mockUpdateCalls: Array<{ table: string; payload: any }> = [];

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (table: string) => mockFrom(table),
    functions: {
      invoke: (...args: any[]) => mockInvoke(...args),
    },
    channel: () => ({
      on: () => ({ subscribe: () => ({}) }),
    }),
    removeChannel: vi.fn(),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "tomador-1" } } }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "tomador-1",
    name: "Cliente Ubatuba",
    email: "cliente@ubt.app",
    role: "tomador",
    isLoading: false,
  }),
}));

vi.mock("@/hooks/useCheckoutFeeConfig", () => ({
  useCheckoutFeeConfig: () => ({ creditCardFeePercent: 4.99, loading: false }),
}));

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({
    context: {
      user_id: "admin-1",
      global_role: "super_admin",
      has_admin_access: true,
      is_super_admin: true,
      is_admin: true,
      is_operator: false,
      memberships: [],
    },
    loading: false,
    error: null,
    refresh: vi.fn(),
  }),
}));

vi.mock("@/components/UBTMap", () => ({
  UBTMap: ({ children }: any) => <div data-testid="ubt-google-map-stub">{children}</div>,
  default: ({ children }: any) => <div data-testid="ubt-google-map-stub">{children}</div>,
  UBATUBA_CENTER: { lat: -23.4336, lng: -45.0838 },
  isValidLatLng: (lat: any, lng: any) =>
    typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng),
}));

vi.mock("@vis.gl/react-google-maps", () => ({
  AdvancedMarker: ({ children, onClick }: any) => (
    <div data-testid="google-map-marker" onClick={onClick}>
      {children}
    </div>
  ),
}));

vi.mock("@/components/Payment/CheckoutUniversal", () => ({
  default: (props: any) => (
    <div data-testid="checkout-universal-pizza-stub">
      CheckoutUniversal ({props.serviceType} · {props.serviceId} · R$ {props.amount})
    </div>
  ),
}));

import * as verticalFlags from "@/config/verticalFlags";
import { getVisibleServices } from "@/pages/AppHome";
import PizzasDiscoveryPage from "@/pages/PizzasDiscoveryPage";
import PizzaCatalogPage from "@/pages/PizzaCatalogPage";
import PizzaCarrinhoPage from "@/pages/PizzaCarrinhoPage";
import PizzaPedidoPage from "@/pages/PizzaPedidoPage";
import AdminVerticalScaffoldDashboardPage from "@/pages/admin/AdminVerticalScaffoldDashboardPage";
import { writePizzaCart, clearPizzaCart } from "@/lib/pizzaCart";

function makeChain(table: string, result: { data?: any; error?: any } = { data: [], error: null }) {
  const ch: any = {
    select: vi.fn(() => ch),
    eq: vi.fn(() => ch),
    in: vi.fn(() => ch),
    order: vi.fn(() => ch),
    limit: vi.fn(() => ch),
    insert: vi.fn((payload: any) => {
      mockInsertCalls.push({ table, payload });
      return ch;
    }),
    update: vi.fn((payload: any) => {
      mockUpdateCalls.push({ table, payload });
      return ch;
    }),
    delete: vi.fn(() => ch),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    single: vi.fn(() => Promise.resolve(result)),
    then: (resolve: any) => Promise.resolve(result).then(resolve),
  };
  return ch;
}

describe("v1.29.1 — Release 2 & Lançamento Oficial de Pizzas (Tomador Maps + 3 Filtros + Meio a Meio + Checkout MP + Ativação PROD/HML)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    mockInsertCalls.length = 0;
    mockUpdateCalls.length = 0;
    clearPizzaCart();
  });

  it("1. Ativação oficial de Pizzas em Produção e Homologação + ordem alfabética exata no AppHome e Admin sem 'Em breve'", async () => {
    const prodCtx = {
      hostname: "ubtservicos.vercel.app",
      supabaseUrl: "https://bfqidoduceusbqlnrsol.supabase.co",
      envOverrides: {},
    };
    const hmlCtx = {
      hostname: "ubt-homologacao.vercel.app",
      supabaseUrl: "https://xqujubbqcfqxkfczbidq.supabase.co",
      envOverrides: {},
    };

    expect(verticalFlags.isVerticalEnabled("pizzas", prodCtx)).toBe(true);
    expect(verticalFlags.isVerticalEnabled("pizzas", hmlCtx)).toBe(true);
    expect(verticalFlags.isVerticalEnabled("adegas", prodCtx)).toBe(true);
    expect(verticalFlags.isVerticalEnabled("ambulantes", prodCtx)).toBe(true);
    expect(verticalFlags.isVerticalEnabled("diaristas", prodCtx)).toBe(true);

    vi.spyOn(verticalFlags, "isVerticalEnabled").mockImplementation((v) => v !== "pets");
    const prodServices = getVisibleServices();
    expect(prodServices.filter((s) => s.available).map((s) => s.label)).toEqual([
      "Adegas",
      "Ambulantes",
      "Arte & Cultura",
      "Carros",
      "Côco & Cia",
      "Diaristas",
      "Mototaxi",
      "Pizzas",
    ]);
    expect(prodServices.filter((s) => !s.available).map((s) => s.label)).toEqual([
      "Barcos",
      "Beleza",
      "Casa & Reparos",
      "Esportes & Bem-estar",
      "Pets",
    ]);

    vi.spyOn(verticalFlags, "isVerticalEnabled").mockImplementation(
      (v) => v !== "pets",
    );
    const hmlServices = getVisibleServices();
    expect(hmlServices.filter((s) => s.available).map((s) => s.label)).toEqual([
      "Adegas",
      "Ambulantes",
      "Arte & Cultura",
      "Carros",
      "Côco & Cia",
      "Diaristas",
      "Mototaxi",
      "Pizzas",
    ]);
    expect(hmlServices.filter((s) => !s.available).map((s) => s.label)).toEqual([
      "Barcos",
      "Beleza",
      "Casa & Reparos",
      "Esportes & Bem-estar",
      "Pets",
    ]);

    const adminLayoutSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/layouts/AdminLayout.tsx"),
      "utf8",
    );
    expect(adminLayoutSrc).toContain('{ id: "pizzas", title: "Pizzas", Icon: Pizza, items: pizzasItems }');
    expect(adminLayoutSrc).toContain('{ id: "casa_reparos", title: "Casa & Reparos", Icon: Wrench, items: casaReparosItems, badge: "Em breve" }');

    mockFrom.mockImplementation((table: string) => {
      if (table === "pizza_pedidos") {
        return makeChain(table, { data: [{ id: "p1" }, { id: "p2" }, { id: "p3" }], error: null });
      }
      return makeChain(table, { data: [], error: null });
    });

    render(
      <MemoryRouter>
        <AdminVerticalScaffoldDashboardPage
          categoria="pizzas"
          title="Pizzas"
          subtitle="Operação oficial"
          providerTable="prestador_pizza"
          collaboratorsPath="/admin/pizzas/colaboradores"
          isLiveInApp
          ordersTable="pizza_pedidos"
        />
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("vertical-live-badge-pizzas")).toBeTruthy();
    await waitFor(() => {
      expect(document.body.textContent).toContain("3 pedidos registrados");
    });
  });

  it("2. PizzasDiscoveryPage alterna Lista/Mapa (UBTMap, zero Leaflet), filtra por distância Haversine e toggle 'Somente entrega'", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "prestador_pizza") {
        return makeChain(table, {
          data: [
            {
              user_id: "pizzaria-perto",
              nome_fantasia: "Forno Itaguá Delivery",
              rua: "Av. Iperoig",
              numero: "200",
              bairro: "Centro",
              cidade: "Ubatuba",
              latitude: -23.434,
              longitude: -45.084,
              online: true,
              aceita_entrega: true,
              aceita_retirada: true,
              taxa_entrega: 9.0,
              aviso_frete_ativo: true,
              tempo_medio_preparo_min: 35,
              permite_meio_a_meio: true,
              tamanhos_ativos: ["broto", "media", "grande", "familia"],
              multiplicador_broto: 0.65,
              multiplicador_media: 0.85,
              multiplicador_familia: 1.25,
            },
            {
              user_id: "pizzaria-longe-balcao",
              nome_fantasia: "Pizzaria Maranduba Balcão",
              rua: "Rod. Rio-Santos",
              numero: "900",
              bairro: "Maranduba",
              cidade: "Ubatuba",
              latitude: -23.541,
              longitude: -45.231,
              online: true,
              aceita_entrega: false,
              aceita_retirada: true,
              taxa_entrega: 0,
              aviso_frete_ativo: true,
              tempo_medio_preparo_min: 45,
              permite_meio_a_meio: true,
              tamanhos_ativos: ["grande"],
              multiplicador_broto: 0.65,
              multiplicador_media: 0.85,
              multiplicador_familia: 1.25,
            },
          ],
          error: null,
        });
      }
      return makeChain(table);
    });

    render(
      <MemoryRouter initialEntries={["/app/pizzas"]}>
        <PizzasDiscoveryPage />
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("pizza-store-card-pizzaria-perto")).toBeTruthy();
    expect(screen.getByTestId("pizza-store-card-pizzaria-longe-balcao")).toBeTruthy();

    // Toggle "Somente entrega"
    fireEvent.click(screen.getByTestId("pizzas-only-delivery-toggle"));
    expect(screen.getByTestId("pizza-store-card-pizzaria-perto")).toBeTruthy();
    expect(screen.queryByTestId("pizza-store-card-pizzaria-longe-balcao")).toBeNull();

    // Restaura e filtra "Até 2 km"
    fireEvent.click(screen.getByTestId("pizzas-only-delivery-toggle"));
    fireEvent.click(screen.getByTestId("pizzas-distance-2"));
    expect(screen.getByTestId("pizza-store-card-pizzaria-perto")).toBeTruthy();
    expect(screen.queryByTestId("pizza-store-card-pizzaria-longe-balcao")).toBeNull();

    // Alterna para Mapa (Google Maps UBTMap, zero Leaflet)
    fireEvent.click(screen.getByTestId("pizzas-view-map-btn"));
    expect(screen.getByTestId("pizzas-map-view")).toBeTruthy();
    expect(screen.getByTestId("ubt-google-map-stub")).toBeTruthy();
    expect(screen.getAllByTestId("google-map-marker").length).toBe(1);

    const src = fs.readFileSync(path.resolve(process.cwd(), "src/pages/PizzasDiscoveryPage.tsx"), "utf8");
    expect(src.toLowerCase()).not.toContain("leaflet");
  });

  it("3. PizzaCatalogPage aplica os 3 filtros (A->Z, Preço, Ingrediente Principal), monta Meio a Meio prevalecendo o MAIOR valor + borda e NUNCA exibe 'Sugerido'/preco_sugerido", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "prestador_pizza") {
        return makeChain(table, {
          data: {
            user_id: "pizzaria-perto",
            nome_fantasia: "Forno Itaguá Delivery",
            rua: "Av. Iperoig",
            numero: "200",
            bairro: "Centro",
            cidade: "Ubatuba",
            latitude: -23.434,
            longitude: -45.084,
            online: true,
            aceita_entrega: true,
            aceita_retirada: true,
            taxa_entrega: 9.0,
            aviso_frete_ativo: true,
            tempo_medio_preparo_min: 35,
            permite_meio_a_meio: true,
            tamanhos_ativos: ["broto", "media", "grande", "familia"],
            multiplicador_broto: 0.65,
            multiplicador_media: 0.85,
            multiplicador_familia: 1.25,
          },
          error: null,
        });
      }
      if (table === "prestador_pizza_cardapio_config") {
        return makeChain(table, {
          data: [
            { item_id: "calabresa", preco_venda: 58, ativo: true, em_estoque: true },
            { item_id: "camarao", preco_venda: 86, ativo: true, em_estoque: true },
            { item_id: "alho", preco_venda: 54, ativo: true, em_estoque: true },
            { item_id: "borda-catupiry", preco_venda: 12, ativo: true, em_estoque: true },
          ],
          error: null,
        });
      }
      if (table === "prestador_pizza_bordas") {
        return makeChain(table, {
          data: [
            {
              id: "borda-catupiry",
              nome: "Borda de Catupiry",
              descricao: "Catupiry original",
              preco: 12,
              ativo: true,
              ordem_exibicao: 10,
            },
          ],
          error: null,
        });
      }
      if (table === "pizza_catalogo_itens") {
        return makeChain(table, {
          data: [
            {
              id: "calabresa",
              secao: "tradicionais",
              ingrediente_principal: "carnes_embutidos",
              nome: "Calabresa",
              descricao: "Calabresa e cebola",
              ingredientes_tags: ["calabresa", "cebola"],
              permite_meio_a_meio: true,
              ordem: 2,
            },
            {
              id: "camarao",
              secao: "especiais",
              ingrediente_principal: "frutos_do_mar",
              nome: "Camarão com Catupiry",
              descricao: "Camarões e catupiry",
              ingredientes_tags: ["camarao", "catupiry"],
              permite_meio_a_meio: true,
              ordem: 1,
            },
            {
              id: "alho",
              secao: "tradicionais",
              ingrediente_principal: "queijos",
              nome: "Alho e Óleo",
              descricao: "Muçarela e alho",
              ingredientes_tags: ["alho", "mussarela"],
              permite_meio_a_meio: true,
              ordem: 3,
            },
            {
              id: "borda-catupiry",
              secao: "bordas",
              ingrediente_principal: "bordas_adicionais",
              nome: "Borda de Catupiry",
              descricao: "Catupiry original",
              ingredientes_tags: ["catupiry"],
              permite_meio_a_meio: false,
              ordem: 10,
            },
          ],
          error: null,
        });
      }
      return makeChain(table);
    });

    render(
      <MemoryRouter initialEntries={["/app/pizzas/pizzaria-perto"]}>
        <Routes>
          <Route path="/app/pizzas/:prestadorId" element={<PizzaCatalogPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const listEl = await screen.findByTestId("pizza-catalog-list");
    // 1) Ordem Alfabética A->Z padrão
    expect(Array.from(listEl.querySelectorAll("h3")).map((h) => h.textContent)).toEqual([
      "Alho e Óleo",
      "Calabresa",
      "Camarão com Catupiry",
    ]);

    // 2) Ordenar por Maior Preço via botão dedicado Filtro (v1.39.4)
    fireEvent.click(screen.getByTestId("pizza-filter-menu-btn"));
    fireEvent.click(screen.getByTestId("pizza-sort-preco_desc"));
    expect(Array.from(screen.getByTestId("pizza-catalog-list").querySelectorAll("h3")).map((h) => h.textContent)).toEqual([
      "Camarão com Catupiry",
      "Calabresa",
      "Alho e Óleo",
    ]);

    // 3) Filtro por Ingrediente Principal: Frutos do Mar (toggle Liga/Desliga sem "Todos")
    fireEvent.click(screen.getByTestId("pizza-ing-filter-frutos_do_mar"));
    expect(Array.from(screen.getByTestId("pizza-catalog-list").querySelectorAll("h3")).map((h) => h.textContent)).toEqual([
      "Camarão com Catupiry",
    ]);
    // Clica novamente no mesmo chip para desligar o filtro
    fireEvent.click(screen.getByTestId("pizza-ing-filter-frutos_do_mar"));

    // Regra rígida: ZERO "Sugerido" / preco_sugerido no DOM e no código do Tomador
    expect(document.body.textContent).not.toMatch(/sugerido/i);
    const catalogSrc = fs.readFileSync(path.resolve(process.cwd(), "src/pages/PizzaCatalogPage.tsx"), "utf8");
    expect(catalogSrc).not.toContain("preco_sugerido");
    expect(catalogSrc).toContain("z-[1600]");

    // Seleciona Calabresa (58) + Camarão (86) no Step 1 -> combina em ½+½ no Step 2 (prevalece 86,00) + Borda Catupiry (12) no Step 4 -> R$ 98,00
    fireEvent.click(screen.getByTestId("wizard-flavor-add-calabresa"));
    fireEvent.click(screen.getByTestId("wizard-flavor-add-camarao"));
    fireEvent.click(screen.getByTestId("wizard-step1-next-btn"));

    fireEvent.click(await screen.findByTestId("wizard-step2-pair-all-btn"));
    expect(screen.getByTestId("wizard-step2-next-btn").textContent).toContain("86,00");
    fireEvent.click(screen.getByTestId("wizard-step2-next-btn"));
    fireEvent.click(await screen.findByTestId("wizard-step3-next-btn"));

    fireEvent.click(await screen.findByTestId("wizard-borda-opt-0-borda-catupiry"));
    expect(screen.getByTestId("wizard-step4-next-btn").textContent).toContain("98,00");
  });

  it("4. PizzaCarrinhoPage exibe ½ Sabor 1 + ½ Sabor 2, frete explícito, faz rollback se pizza_pedido_itens falhar e grava corretamente no sucesso", async () => {
    const seedCart = {
      prestador_id: "pizzaria-perto",
      store: {
        user_id: "pizzaria-perto",
        nome_fantasia: "Forno Itaguá Delivery",
        rua: "Av. Iperoig",
        numero: "200",
        bairro: "Centro",
        cidade: "Ubatuba",
        latitude: -23.434,
        longitude: -45.084,
        online: true,
        aceita_entrega: true,
        aceita_retirada: true,
        taxa_entrega: 9.0,
        aviso_frete_ativo: true,
        tempo_medio_preparo_min: 35,
        permite_meio_a_meio: true,
        tamanhos_ativos: ["broto", "media", "grande", "familia"] as any,
        multiplicador_broto: 0.65,
        multiplicador_media: 0.85,
        multiplicador_familia: 1.25,
      },
      items: [
        {
          cart_key: "pizza:grande:half:calabresa:camarao:borda-catupiry",
          tipo_item: "pizza" as const,
          tamanho: "grande" as const,
          is_meio_a_meio: true,
          sabor_1_id: "calabresa",
          sabor_1_nome: "Calabresa",
          sabor_1_preco: 58,
          sabor_2_id: "camarao",
          sabor_2_nome: "Camarão com Catupiry",
          sabor_2_preco: 86,
          winning_half: 2 as const,
          borda_id: "borda-catupiry",
          borda_nome: "Borda de Catupiry",
          borda_preco: 12,
          quantidade: 1,
          preco_unitario: 98,
        },
      ],
    };

    // Cenário A: erro em pizza_pedido_itens -> cancela pedido órfão em pizza_pedidos
    writePizzaCart(seedCart);
    mockFrom.mockImplementation((table: string) => {
      if (table === "pizza_pedidos") {
        return makeChain(table, { data: { id: "ped-rollback-1" }, error: null });
      }
      if (table === "pizza_pedido_itens") {
        return makeChain(table, { data: null, error: { message: "check_violation_simulated" } });
      }
      return makeChain(table);
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={["/app/pizzas/carrinho"]}>
        <PizzaCarrinhoPage />
      </MemoryRouter>,
    );

    expect(document.body.textContent).toContain("½ Calabresa + ½ Camarão com Catupiry");
    expect(screen.getByTestId("pizza-frete-notice").textContent).toContain("R$ 9,00");
    expect(screen.getByTestId("pizza-summary-frete").textContent).toContain("R$ 9,00");

    fireEvent.change(screen.getByTestId("pizza-endereco-input"), {
      target: { value: "Av. Iperoig, 300 — Centro, Ubatuba" },
    });
    fireEvent.click(screen.getByTestId("pizza-finalize-order-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("pizza-cart-error").textContent).toContain("check_violation_simulated");
    });
    expect(mockUpdateCalls).toContainEqual(
      expect.objectContaining({
        table: "pizza_pedidos",
        payload: expect.objectContaining({ status: "cancelled" }),
      }),
    );
    unmount();

    // Cenário B: sucesso grava pizza_pedidos + pizza_pedido_itens e navega para /app/pizzas/pedido/:id
    mockInsertCalls.length = 0;
    mockFrom.mockImplementation((table: string) => {
      if (table === "pizza_pedidos") {
        return makeChain(table, { data: { id: "ped-pizza-77" }, error: null });
      }
      return makeChain(table, { data: [], error: null });
    });

    render(
      <MemoryRouter initialEntries={["/app/pizzas/carrinho"]}>
        <PizzaCarrinhoPage />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByTestId("pizza-endereco-input"), {
      target: { value: "Av. Iperoig, 300 — Centro, Ubatuba" },
    });
    fireEvent.click(screen.getByTestId("pizza-finalize-order-btn"));

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/app/pizzas/pedido/ped-pizza-77", {
        replace: true,
      });
    });

    const itemsInsert = mockInsertCalls.find((c) => c.table === "pizza_pedido_itens");
    expect(itemsInsert?.payload[0]).toMatchObject({
      pedido_id: "ped-pizza-77",
      is_meio_a_meio: true,
      sabor_1_nome: "Calabresa",
      sabor_2_nome: "Camarão com Catupiry",
      borda_nome: "Borda de Catupiry",
      preco_unitario: 98,
    });
  });

  it("5. PizzaPedidoPage integra Checkout Mercado Pago (PIX create_pizza_pix_charge + Cartão serviceType='pizza') e contratos das Edge Functions", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "pizza_pedidos") {
        return makeChain(table, {
          data: {
            id: "ped-pizza-77",
            tomador_id: "tomador-1",
            prestador_id: "pizzaria-perto",
            modalidade: "entrega",
            endereco_entrega: "Av. Iperoig, 300 — Centro, Ubatuba",
            observacoes: null,
            subtotal: 98,
            taxa_entrega: 9,
            total: 107,
            status: "pending",
            payment_status: "pending",
            payment_method: null,
            pix_copy_paste: null,
            mp_payment_id: null,
            created_at: new Date().toISOString(),
            pizza_pedido_itens: [
              {
                id: "it-1",
                tipo_item: "pizza",
                tamanho: "grande",
                is_meio_a_meio: true,
                sabor_1_nome: "Calabresa",
                sabor_2_nome: "Camarão com Catupiry",
                borda_nome: "Borda de Catupiry",
                quantidade: 1,
                preco_unitario: 98,
                subtotal: 98,
              },
            ],
          },
          error: null,
        });
      }
      if (table === "prestador_pizza") {
        return makeChain(table, {
          data: { nome_fantasia: "Forno Itaguá Delivery", rua: "Av. Iperoig", numero: "200", bairro: "Centro", cidade: "Ubatuba" },
          error: null,
        });
      }
      return makeChain(table);
    });

    mockInvoke.mockResolvedValue({
      data: {
        payment_id: "mp-pizza-555",
        qr_code: "000201010212PIZZAPIX",
        qr_code_base64: "iVBORw0KGgo=",
      },
      error: null,
    });

    render(
      <MemoryRouter initialEntries={["/app/pizzas/pedido/ped-pizza-77"]}>
        <Routes>
          <Route path="/app/pizzas/pedido/:id" element={<PizzaPedidoPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("pizza-payment-checkout")).toBeTruthy();
    expect(document.body.textContent).toContain("½ Calabresa + ½ Camarão com Catupiry");

    fireEvent.click(screen.getByTestId("pizza-generate-pix-btn"));
    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith("payment-gateway", {
        body: { action: "create_pizza_pix_charge", pedido_id: "ped-pizza-77" },
      });
    });
    expect(await screen.findByTestId("pizza-copy-pix-btn")).toBeTruthy();

    fireEvent.click(screen.getByTestId("pizza-pay-tab-card"));
    expect(screen.getByTestId("checkout-universal-pizza-stub").textContent).toContain("pizza");
    expect(screen.getByTestId("checkout-universal-pizza-stub").textContent).toContain("ped-pizza-77");

    const gwSrc = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/functions/payment-gateway/index.ts"),
      "utf8",
    );
    expect(gwSrc).toContain("create_pizza_pix_charge");
    expect(gwSrc).toContain("check_pizza_pix_status");
    expect(gwSrc).toContain("pizza_pedidos");

    const whSrc = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/functions/payment-webhook/index.ts"),
      "utf8",
    );
    expect(whSrc).toContain("pizza_pedidos");
    expect(whSrc).toContain('=== "pizza"');
  });
});
