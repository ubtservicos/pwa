import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const mockNavigate = vi.fn();
const mockFrom = vi.fn();
const mockInvoke = vi.fn();
const mockInsertCalls: Array<{ table: string; payload: any }> = [];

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
    <div data-testid="checkout-universal-adega-stub">
      CheckoutUniversal ({props.serviceType} · {props.serviceId} · R$ {props.amount})
    </div>
  ),
}));

import * as verticalFlags from "@/config/verticalFlags";
import { getVisibleServices } from "@/pages/AppHome";
import AdegasDiscoveryPage from "@/pages/AdegasDiscoveryPage";
import AdegaCatalogPage from "@/pages/AdegaCatalogPage";
import AdegaCarrinhoPage from "@/pages/AdegaCarrinhoPage";
import AdegaPedidoPage from "@/pages/AdegaPedidoPage";
import AdminVerticalScaffoldDashboardPage from "@/pages/admin/AdminVerticalScaffoldDashboardPage";
import { writeAdegaCart, clearAdegaCart } from "@/lib/adegaCart";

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
    update: vi.fn(() => ch),
    delete: vi.fn(() => ch),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    single: vi.fn(() => Promise.resolve(result)),
    then: (resolve: any) => Promise.resolve(result).then(resolve),
  };
  return ch;
}

describe("v1.28.1 — Release 2 & Lançamento Oficial de Adegas (Tomador + Google Maps + Checkout MP + Ativação PROD/HML)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    mockInsertCalls.length = 0;
    clearAdegaCart();
  });

  it("1. AdegasDiscoveryPage filtra por distância Haversine, toggle 'Somente entrega', alterna para Google Maps (UBTMap, zero Leaflet) e exibe empty state honesto", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "prestador_adega") {
        return makeChain(table, {
          data: [
            {
              user_id: "adega-perto",
              nome_fantasia: "Adega Centro Delivery",
              rua: "Av. Iperoig",
              numero: "100",
              bairro: "Centro",
              cidade: "Ubatuba",
              latitude: -23.434,
              longitude: -45.084,
              online: true,
              aceita_entrega: true,
              aceita_retirada: true,
              taxa_entrega: 7.5,
              aviso_frete_ativo: true,
            },
            {
              user_id: "adega-longe-retirada",
              nome_fantasia: "Adega Maranduba Balcão",
              rua: "Rod. Rio-Santos",
              numero: "500",
              bairro: "Maranduba",
              cidade: "Ubatuba",
              latitude: -23.541,
              longitude: -45.231,
              online: true,
              aceita_entrega: false,
              aceita_retirada: true,
              taxa_entrega: 0,
              aviso_frete_ativo: true,
            },
          ],
          error: null,
        });
      }
      return makeChain(table);
    });

    render(
      <MemoryRouter initialEntries={["/app/adegas"]}>
        <AdegasDiscoveryPage />
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("adega-store-card-adega-perto")).toBeTruthy();
    expect(screen.getByTestId("adega-store-card-adega-longe-retirada")).toBeTruthy();

    // Toggle "Somente entrega" oculta a adega que só faz retirada
    fireEvent.click(screen.getByTestId("adegas-only-delivery-toggle"));
    expect(screen.getByTestId("adega-store-card-adega-perto")).toBeTruthy();
    expect(screen.queryByTestId("adega-store-card-adega-longe-retirada")).toBeNull();

    // Desativa Somente entrega e filtra "Até 2 km" -> oculta Maranduba (~19km)
    fireEvent.click(screen.getByTestId("adegas-only-delivery-toggle"));
    expect(screen.getByTestId("adega-store-card-adega-longe-retirada")).toBeTruthy();
    fireEvent.click(screen.getByTestId("adegas-distance-2"));
    expect(screen.getByTestId("adega-store-card-adega-perto")).toBeTruthy();
    expect(screen.queryByTestId("adega-store-card-adega-longe-retirada")).toBeNull();

    // Alterna para Mapa (Google Maps UBTMap, zero Leaflet)
    fireEvent.click(screen.getByTestId("adegas-view-map-btn"));
    expect(screen.getByTestId("adegas-map-view")).toBeTruthy();
    expect(screen.getByTestId("ubt-google-map-stub")).toBeTruthy();
    expect(screen.getAllByTestId("google-map-marker").length).toBe(1);

    const discoverySrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/AdegasDiscoveryPage.tsx"),
      "utf8",
    );
    expect(discoverySrc.toLowerCase()).not.toContain("leaflet");
  });

  it("2. AdegaCatalogPage exibe EXCLUSIVAMENTE itens ativos/em estoque do prestador, NUNCA exibe preco_sugerido/'Sugerido' e exibe barra flutuante Ver carrinho em z-[1600]", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "prestador_adega") {
        return makeChain(table, {
          data: {
            user_id: "adega-perto",
            nome_fantasia: "Adega Centro Delivery",
            rua: "Av. Iperoig",
            numero: "100",
            bairro: "Centro",
            cidade: "Ubatuba",
            latitude: -23.434,
            longitude: -45.084,
            online: true,
            aceita_entrega: true,
            aceita_retirada: true,
            taxa_entrega: 8.0,
            aviso_frete_ativo: true,
          },
          error: null,
        });
      }
      if (table === "prestador_adega_cardapio_config") {
        return makeChain(table, {
          data: [
            {
              item_id: "item-heineken",
              nome_custom: null,
              marca_custom: null,
              descricao_custom: null,
              preco_venda: 13.5,
              ativo: true,
              em_estoque: true,
            },
          ],
          error: null,
        });
      }
      if (table === "adega_catalogo_itens") {
        return makeChain(table, {
          data: [
            {
              id: "item-heineken",
              secao: "bebidas_alcoolicas",
              tipo_produto: "Cerveja",
              marca: "Heineken",
              nome: "Heineken Long Neck",
              descricao: "330ml gelada",
              proibido_menores: true,
              ordem: 1,
            },
          ],
          error: null,
        });
      }
      return makeChain(table);
    });

    render(
      <MemoryRouter initialEntries={["/app/adegas/adega-perto"]}>
        <Routes>
          <Route path="/app/adegas/:prestadorId" element={<AdegaCatalogPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("adega-vitrine-item-item-heineken")).toBeTruthy();
    expect(screen.getByTestId("adega-vitrine-price-item-heineken").textContent).toContain("R$ 13,50");

    // Regra rígida: NUNCA renderiza "Sugerido" / preco_sugerido na tela do Tomador
    expect(document.body.textContent).not.toMatch(/sugerido/i);
    const catalogSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/AdegaCatalogPage.tsx"),
      "utf8",
    );
    expect(catalogSrc).not.toContain("preco_sugerido");
    expect(catalogSrc).toContain("z-[1600]");

    // Adiciona item ao carrinho -> barra flutuante aparece
    fireEvent.click(screen.getByTestId("adega-add-item-heineken"));
    expect(screen.getByTestId("adega-floating-cart-bar")).toBeTruthy();
    expect(screen.getByTestId("adega-goto-cart-btn").textContent).toContain("Ver carrinho (1)");
  });

  it("3. AdegaCarrinhoPage explicita aviso de frete, exige checkbox +18 para itens restritos, persiste em adega_pedidos + adega_pedido_itens e navega para checkout", async () => {
    writeAdegaCart({
      prestador_id: "adega-perto",
      store: {
        user_id: "adega-perto",
        nome_fantasia: "Adega Centro Delivery",
        rua: "Av. Iperoig",
        numero: "100",
        bairro: "Centro",
        cidade: "Ubatuba",
        latitude: -23.434,
        longitude: -45.084,
        online: true,
        aceita_entrega: true,
        aceita_retirada: true,
        taxa_entrega: 8.0,
        aviso_frete_ativo: true,
      },
      items: [
        {
          item_id: "item-heineken",
          nome: "Heineken Long Neck",
          marca: "Heineken",
          secao: "bebidas_alcoolicas",
          preco_unitario: 13.5,
          quantidade: 2,
          proibido_menores: true,
        },
      ],
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "adega_pedidos") {
        return makeChain(table, { data: { id: "pedido-adega-99" }, error: null });
      }
      if (table === "adega_pedido_itens") {
        return makeChain(table, { data: [], error: null });
      }
      return makeChain(table);
    });

    render(
      <MemoryRouter initialEntries={["/app/adegas/carrinho"]}>
        <AdegaCarrinhoPage />
      </MemoryRouter>,
    );

    // Aviso de frete explícito + linha "Preço do frete"
    expect(screen.getByTestId("adega-frete-notice").textContent).toContain("R$ 8,00");
    expect(screen.getByTestId("adega-summary-frete").textContent).toContain("R$ 8,00");

    // Botão Finalizar bloqueado até confirmar +18
    const finalizeBtn = screen.getByTestId("adega-finalize-order-btn") as HTMLButtonElement;
    expect(finalizeBtn.disabled).toBe(true);

    // Preenche endereço e confirma +18
    fireEvent.change(screen.getByTestId("adega-endereco-input"), {
      target: { value: "Av. Iperoig, 250 — Centro, Ubatuba" },
    });
    fireEvent.click(screen.getByTestId("adega-confirm-18-checkbox"));
    expect(finalizeBtn.disabled).toBe(false);

    fireEvent.click(finalizeBtn);

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/app/adegas/pedido/pedido-adega-99?pay=pix", {
        replace: true,
      });
    });

    const orderInsert = mockInsertCalls.find((c) => c.table === "adega_pedidos");
    expect(orderInsert?.payload).toMatchObject({
      tomador_id: "tomador-1",
      prestador_id: "adega-perto",
      modalidade: "entrega",
      subtotal: 27,
      taxa_entrega: 8,
      total: 35,
    });

    const itemsInsert = mockInsertCalls.find((c) => c.table === "adega_pedido_itens");
    expect(itemsInsert?.payload).toHaveLength(1);
    expect(itemsInsert?.payload[0]).toMatchObject({
      pedido_id: "pedido-adega-99",
      item_id: "item-heineken",
      quantidade: 2,
      preco_unitario: 13.5,
      subtotal: 27,
    });
  });

  it("4. AdegaPedidoPage integra checkout unificado Mercado Pago (PIX via create_adega_pix_charge + Cartão via CheckoutUniversal serviceType='adega') e contratos Edge Functions", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "adega_pedidos") {
        return makeChain(table, {
          data: {
            id: "pedido-adega-99",
            tomador_id: "tomador-1",
            prestador_id: "adega-perto",
            modalidade: "entrega",
            endereco_entrega: "Av. Iperoig, 250 — Centro, Ubatuba",
            subtotal: 27,
            taxa_entrega: 8,
            total: 35,
            status: "pending",
            payment_status: "pending",
            payment_method: null,
            pix_copy_paste: null,
            mp_payment_id: null,
            created_at: new Date().toISOString(),
            adega_pedido_itens: [
              {
                id: "pi-1",
                item_id: "item-heineken",
                nome_snapshot: "Heineken Long Neck",
                marca_snapshot: "Heineken",
                quantidade: 2,
                preco_unitario: 13.5,
                subtotal: 27,
              },
            ],
          },
          error: null,
        });
      }
      if (table === "prestador_adega") {
        return makeChain(table, {
          data: { nome_fantasia: "Adega Centro Delivery", rua: "Av. Iperoig", numero: "100", bairro: "Centro", cidade: "Ubatuba" },
          error: null,
        });
      }
      return makeChain(table);
    });

    mockInvoke.mockResolvedValue({
      data: {
        payment_id: "mp-adega-123",
        qr_code: "000201010212ADEGAPIX",
        qr_code_base64: "iVBORw0KGgo=",
      },
      error: null,
    });

    render(
      <MemoryRouter initialEntries={["/app/adegas/pedido/pedido-adega-99"]}>
        <Routes>
          <Route path="/app/adegas/pedido/:id" element={<AdegaPedidoPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("adega-payment-checkout")).toBeTruthy();

    // Gera PIX via payment-gateway
    fireEvent.click(screen.getByTestId("adega-generate-pix-btn"));
    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith("payment-gateway", {
        body: { action: "create_adega_pix_charge", pedido_id: "pedido-adega-99" },
      });
    });
    expect(await screen.findByTestId("adega-copy-pix-btn")).toBeTruthy();

    // Alterna para Cartão -> CheckoutUniversal com serviceType="adega"
    fireEvent.click(screen.getByTestId("adega-pay-tab-card"));
    expect(screen.getByTestId("checkout-universal-adega-stub").textContent).toContain("adega");
    expect(screen.getByTestId("checkout-universal-adega-stub").textContent).toContain("pedido-adega-99");

    // Contrato estático das Edge Functions
    const gwSrc = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/functions/payment-gateway/index.ts"),
      "utf8",
    );
    expect(gwSrc).toContain("create_adega_pix_charge");
    expect(gwSrc).toContain("check_adega_pix_status");
    expect(gwSrc).toContain("adega_pedidos");
    expect(gwSrc).toContain("customer_not_assigned");

    const whSrc = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/functions/payment-webhook/index.ts"),
      "utf8",
    );
    expect(whSrc).toContain("adega_pedidos");
    expect(whSrc).toContain('=== "adega"');
  });

  it("5. Ativação oficial de Adegas em Produção e Homologação (verticalFlags, AppHome, AdminLayout sem 'Em breve' e Dashboard com badge ATIVA NO APP + adega_pedidos)", async () => {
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

    expect(verticalFlags.isVerticalEnabled("adegas", prodCtx)).toBe(true);
    expect(verticalFlags.isVerticalEnabled("adegas", hmlCtx)).toBe(true);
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

    // AdminLayout removeu 'Em breve' de Adegas, mantendo em Casa & Reparos e Esportes & Bem-estar
    const adminLayoutSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/layouts/AdminLayout.tsx"),
      "utf8",
    );
    expect(adminLayoutSrc).toContain('{ id: "adegas", title: "Adegas", Icon: Wine, items: adegasItems }');
    expect(adminLayoutSrc).toContain('{ id: "casa_reparos", title: "Casa & Reparos", Icon: Wrench, items: casaReparosItems, badge: "Em breve" }');
    expect(adminLayoutSrc).toContain('{ id: "esportes_bem_estar", title: "Esportes & Bem-estar", Icon: Dumbbell, items: esportesItems, badge: "Em breve" }');

    // Admin Dashboard de Adegas com isLiveInApp mostra badge ATIVA NO APP e contagem real de adega_pedidos
    mockFrom.mockImplementation((table: string) => {
      if (table === "adega_pedidos") {
        return makeChain(table, { data: [{ id: "o1" }, { id: "o2" }], error: null });
      }
      return makeChain(table, { data: [], error: null });
    });

    render(
      <MemoryRouter>
        <AdminVerticalScaffoldDashboardPage
          categoria="adegas"
          title="Adegas"
          subtitle="Operação oficial"
          providerTable="prestador_adega"
          collaboratorsPath="/admin/adegas/colaboradores"
          isLiveInApp
          ordersTable="adega_pedidos"
        />
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("vertical-live-badge-adegas")).toBeTruthy();
    expect(screen.getByTestId("vertical-live-badge-adegas").textContent).toContain("ATIVA NO APP");
    await waitFor(() => {
      expect(document.body.textContent).toContain("2 pedidos registrados");
    });
  });
});
