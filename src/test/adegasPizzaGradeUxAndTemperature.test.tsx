import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const {
  mockNavigate,
  mockFrom,
  mockInvoke,
  mockReverseGeocode,
  mockCurrentUserRef,
  mockAccessCtxRef,
  mockInsertCalls,
} = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
  mockFrom: vi.fn(),
  mockInvoke: vi.fn(),
  mockReverseGeocode: vi.fn(),
  mockCurrentUserRef: {
    current: {
      uid: "tomador-adega-1",
      name: "Cliente Ubatuba",
      email: "cliente@ubt.app",
      role: "usuario",
      isLoading: false,
    },
  },
  mockAccessCtxRef: {
    current: {
      user_id: "owner-adega-1",
      email: "estabelecimento.adegas@ubt.com.br",
      nome: "Teste Adega",
      tipo_pessoa: "PJ",
      is_cnpj: true,
      global_role: "usuario",
      has_admin_access: true,
      has_app_access: false,
      memberships: [],
      establishment_memberships: [
        {
          membership_id: "m1",
          estabelecimento_id: "estab-adega-1",
          estabelecimento_nome: "Teste Adega",
          role: "gestao",
        },
      ],
      pending_unlink_requests: [],
    },
  },
  mockInsertCalls: [] as Array<{ table: string; payload: any }>,
}));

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
    rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
    functions: {
      invoke: (...args: any[]) => mockInvoke(...args),
    },
    channel: () => ({
      on: () => ({ subscribe: () => ({}) }),
    }),
    removeChannel: vi.fn(),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "tomador-adega-1" } } }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => mockCurrentUserRef.current,
}));

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({
    context: mockAccessCtxRef.current,
    loading: false,
    refresh: vi.fn(),
  }),
}));

vi.mock("@/hooks/useCheckoutFeeConfig", () => ({
  useCheckoutFeeConfig: () => ({ creditCardFeePercent: 4.99, loading: false }),
}));

vi.mock("@/lib/geoService", () => ({
  reverseGeocode: (...args: any[]) => mockReverseGeocode(...args),
}));

vi.mock("@/lib/establishmentProviderScope", () => ({
  resolveOperationalProviderScope: vi.fn().mockResolvedValue({
    providerUid: "owner-adega-1",
    establishmentId: "estab-adega-1",
    establishmentName: "Teste Adega",
  }),
}));

vi.mock("@/components/UBTMap", () => ({
  UBTMap: ({ children }: any) => <div data-testid="mock-ubt-map">{children}</div>,
  default: ({ children }: any) => <div data-testid="mock-ubt-map">{children}</div>,
  UBATUBA_CENTER: { lat: -23.4336, lng: -45.0838 },
  isValidLatLng: (lat: any, lng: any) =>
    typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng),
}));

vi.mock("@vis.gl/react-google-maps", () => ({
  AdvancedMarker: ({ children }: any) => <div>{children}</div>,
}));

vi.mock("@/components/Payment/CheckoutUniversal", () => ({
  default: (props: any) => (
    <div data-testid="checkout-universal-adega-mock">
      CheckoutUniversal ({props.serviceType} · {props.serviceId})
    </div>
  ),
}));

import {
  clearAdegaCartForStore,
  getAdegaCartStorageKeyForStore,
  readAdegaCartForStore,
  writeAdegaCartForStore,
} from "@/lib/adegaCart";
import AdegasDiscoveryPage from "@/pages/AdegasDiscoveryPage";
import AdegaCatalogPage from "@/pages/AdegaCatalogPage";
import AdegaCarrinhoPage from "@/pages/AdegaCarrinhoPage";
import AdegaPedidoPage from "@/pages/AdegaPedidoPage";
import PrestadorAdegaOnlinePage from "@/pages/PrestadorAdegaOnlinePage";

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
    upsert: vi.fn(() => ch),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    single: vi.fn(() => Promise.resolve(result)),
    then: (resolve: any, reject?: any) => Promise.resolve(result).then(resolve, reject),
  };
  return ch;
}

describe("v1.41.0 — Upgrade Completo Adegas no Padrão UX Pizzas (Vitrine, Catálogo 3-Blocos, Temperatura, LocalStorage, ReverseGeocode, Simulador HML & Blindagem Loja)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
    mockInsertCalls.length = 0;
    clearAdegaCartForStore();
    mockReverseGeocode.mockResolvedValue("Av. Iperoig, Centro, Ubatuba - SP, 11680-000");
    mockCurrentUserRef.current = {
      uid: "tomador-adega-1",
      name: "Cliente Ubatuba",
      email: "cliente@ubt.app",
      role: "usuario",
      isLoading: false,
    };
  });

  it("1. AdegasDiscoveryPage exibe faixa de preços dinâmica, estrelas (4,9 / Novo), tempo médio, badges Entrega e Retirada equiparados, .no-scrollbar e botão clicável de GPS", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "prestador_adega") {
        return makeChain(table, {
          data: [
            {
              user_id: "adega-1",
              nome_fantasia: "Teste Adega",
              rua: "Av. Iperoig",
              numero: "250",
              bairro: "Centro",
              cidade: "Ubatuba",
              latitude: -23.4335,
              longitude: -45.0835,
              online: true,
              aceita_entrega: true,
              aceita_retirada: true,
              taxa_entrega: 10,
              aviso_frete_ativo: true,
              tempo_medio_preparo_min: 25,
              avaliacao_media: 4.9,
              total_avaliacoes: 18,
            },
            {
              user_id: "adega-2",
              nome_fantasia: "Adega Nova Orla",
              rua: "Rua Guarani",
              numero: "50",
              bairro: "Itaguá",
              cidade: "Ubatuba",
              latitude: -23.445,
              longitude: -45.072,
              online: true,
              aceita_entrega: true,
              aceita_retirada: true,
              taxa_entrega: 0,
              aviso_frete_ativo: false,
              tempo_medio_preparo_min: 30,
              avaliacao_media: 0,
              total_avaliacoes: 0,
            },
          ],
          error: null,
        });
      }
      if (table === "prestador_adega_cardapio_config") {
        return makeChain(table, {
          data: [
            { prestador_id: "adega-1", preco_venda: 12.0, em_promocao: true, preco_promocional: 8.5 },
            { prestador_id: "adega-1", preco_venda: 149.0, em_promocao: false, preco_promocional: null },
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

    expect(await screen.findByTestId("adega-store-card-adega-1")).toBeInTheDocument();
    expect(screen.getByTestId("adega-store-price-range-adega-1")).toHaveTextContent(
      "Itens: de R$ 8,50 a R$ 149,00",
    );
    expect(screen.getByTestId("adega-store-rating-adega-1")).toHaveTextContent("4,9 (18)");
    expect(screen.getByTestId("adega-store-rating-adega-2")).toHaveTextContent("Novo");

    // Equiparação visual Entrega & Retirada no balcão (ambos esmeralda)
    const deliveryBadge = screen.getByTestId("adega-store-delivery-badge-adega-1");
    const pickupBadge = screen.getByTestId("adega-store-pickup-badge-adega-1");
    expect(deliveryBadge.className).toContain("bg-[#00E676]/15");
    expect(pickupBadge.className).toContain("bg-[#00E676]/15");
    expect(pickupBadge).toHaveTextContent("Retirada no balcão");

    // Scrollbar oculta e botão GPS clicável
    expect(screen.getByTestId("adegas-distance-row").className).toContain("no-scrollbar");
    expect(screen.getByTestId("adegas-activate-gps-btn")).toHaveTextContent(
      "Ative o GPS para ver a distância",
    );
  });

  it("2. AdegaCatalogPage: 3-blocos + Dock ouro/âmbar, busca com auto-resgate, Ordenar, chips liga/desliga sem 'Todos', Promoções/Combos e Gelada vs Natural em linhas separadas no carrinho", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "prestador_adega") {
        return makeChain(table, {
          data: {
            user_id: "adega-1",
            nome_fantasia: "Teste Adega",
            rua: "Av. Iperoig",
            numero: "250",
            bairro: "Centro",
            cidade: "Ubatuba",
            latitude: -23.4335,
            longitude: -45.0835,
            online: true,
            aceita_entrega: true,
            aceita_retirada: true,
            taxa_entrega: 10,
            aviso_frete_ativo: true,
            tempo_medio_preparo_min: 25,
          },
          error: null,
        });
      }
      if (table === "prestador_adega_cardapio_config") {
        return makeChain(table, {
          data: [
            {
              item_id: "item-heineken",
              preco_venda: 12.0,
              em_promocao: true,
              preco_promocional: 9.5,
              is_combo: false,
              oferece_temperatura: true,
              ativo: true,
              em_estoque: true,
            },
            {
              item_id: "item-combo-gin",
              preco_venda: 120.0,
              em_promocao: false,
              preco_promocional: null,
              is_combo: true,
              oferece_temperatura: true,
              ativo: true,
              em_estoque: true,
            },
            {
              item_id: "item-gelo",
              preco_venda: 14.0,
              em_promocao: false,
              preco_promocional: null,
              is_combo: false,
              oferece_temperatura: false,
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
              descricao: "330ml",
              proibido_menores: true,
              suporta_temperatura: true,
              is_combo: false,
              ordem: 1,
            },
            {
              id: "item-combo-gin",
              secao: "bebidas_alcoolicas",
              tipo_produto: "Combo",
              marca: "Tanqueray",
              nome: "Combo Gin + 4 Tônicas",
              descricao: "Kit completo",
              proibido_menores: true,
              suporta_temperatura: true,
              is_combo: true,
              ordem: 2,
            },
            {
              id: "item-gelo",
              secao: "gelos_churrasco",
              tipo_produto: "Gelo",
              marca: "Gelo Caiçara",
              nome: "Saco de Gelo 5kg",
              descricao: "Cubos filtrados",
              proibido_menores: false,
              suporta_temperatura: false,
              is_combo: false,
              ordem: 3,
            },
          ],
          error: null,
        });
      }
      return makeChain(table);
    });

    render(
      <MemoryRouter initialEntries={["/app/adegas/adega-1"]}>
        <Routes>
          <Route path="/app/adegas/:prestadorId" element={<AdegaCatalogPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("adega-vitrine-item-item-heineken")).toBeInTheDocument();

    // Layout 3-blocos + zero chip "Todos"
    expect(screen.getByTestId("adega-catalog-page").className).toContain("flex-col");
    expect(screen.getByTestId("adega-catalog-scroll-area").className).toContain("overflow-y-auto");
    expect(screen.queryByRole("button", { name: /^Todos/i })).not.toBeInTheDocument();

    // Preço promocional riscado + preço efetivo destacado
    expect(screen.getByTestId("adega-vitrine-old-price-item-heineken")).toHaveTextContent("R$ 12,00");
    expect(screen.getByTestId("adega-vitrine-price-item-heineken")).toHaveTextContent("R$ 9,50");

    // Popover Ordenar (+ Caras)
    fireEvent.click(screen.getByTestId("adega-filter-menu-btn"));
    expect(screen.getByTestId("adega-filter-popover")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("adega-sort-preco_desc"));
    const cardsDesc = screen.getByTestId("adega-catalog-list").children;
    expect(cardsDesc[0].getAttribute("data-testid")).toBe("adega-vitrine-item-item-combo-gin");

    // Busca com auto-resgate ao clicar no chip Gelos & Churrasco
    const searchInput = screen.getByTestId("adega-search-input");
    fireEvent.change(searchInput, { target: { value: "Heineken" } });
    expect(screen.queryByTestId("adega-vitrine-item-item-gelo")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("adega-chip-gelos_churrasco"));
    expect(searchInput).toHaveValue("");
    expect(screen.getByTestId("adega-vitrine-item-item-gelo")).toBeInTheDocument();
    // Toggle off do chip
    fireEvent.click(screen.getByTestId("adega-chip-gelos_churrasco"));

    // 2 botões abaixo dos chips: Promoções e Combos
    fireEvent.click(screen.getByTestId("adega-filter-promos-btn"));
    expect(screen.getByTestId("adega-vitrine-item-item-heineken")).toBeInTheDocument();
    expect(screen.queryByTestId("adega-vitrine-item-item-combo-gin")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("adega-filter-promos-btn"));

    fireEvent.click(screen.getByTestId("adega-filter-combos-btn"));
    expect(screen.getByTestId("adega-vitrine-item-item-combo-gin")).toBeInTheDocument();
    expect(screen.queryByTestId("adega-vitrine-item-item-heineken")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("adega-filter-combos-btn"));

    // Adiciona 1x Heineken Gelada + troca para Natural e adiciona 1x Heineken Natural -> 2 linhas no localStorage
    fireEvent.click(screen.getByTestId("adega-add-item-heineken"));
    fireEvent.click(screen.getByTestId("adega-temp-natural-item-heineken"));
    fireEvent.click(screen.getByTestId("adega-add-item-heineken"));

    expect(screen.getByTestId("adega-both-temps-badge-item-heineken")).toHaveTextContent(
      "1x Gelada · 1x Natural",
    );

    // Dock dedicado em ouro/âmbar
    const gotoCartBtn = screen.getByTestId("adega-goto-cart-btn");
    expect(gotoCartBtn.className).toContain("bg-amber-400");
    expect(gotoCartBtn).toHaveTextContent("Ver carrinho (2)");

    // Persistência isolada em localStorage por adega
    const stored = readAdegaCartForStore("adega-1");
    expect(stored?.items).toHaveLength(2);
    expect(stored?.items.map((i) => i.temperatura).sort()).toEqual(["gelada", "natural"]);
    expect(window.localStorage.getItem(getAdegaCartStorageKeyForStore("adega-1"))).toBeTruthy();
  });

  it("3. AdegaCarrinhoPage chama reverseGeocode real no GPS, grava observacoes e temperatura e exige +18", async () => {
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition: vi.fn((success: any) =>
          success({ coords: { latitude: -23.4335, longitude: -45.0835 } }),
        ),
      },
    });

    writeAdegaCartForStore(
      {
        prestador_id: "adega-1",
        store: {
          user_id: "adega-1",
          nome_fantasia: "Teste Adega",
          rua: "Av. Iperoig",
          numero: "250",
          bairro: "Centro",
          cidade: "Ubatuba",
          latitude: -23.4335,
          longitude: -45.0835,
          online: true,
          aceita_entrega: true,
          aceita_retirada: true,
          taxa_entrega: 10,
          aviso_frete_ativo: true,
        },
        items: [
          {
            cart_key: "item-heineken:gelada",
            item_id: "item-heineken",
            nome: "Heineken Long Neck",
            marca: "Heineken",
            secao: "bebidas_alcoolicas",
            preco_unitario: 9.5,
            temperatura: "gelada",
            quantidade: 2,
            proibido_menores: true,
          },
        ],
      },
      "adega-1",
    );

    mockFrom.mockImplementation((table: string) => {
      if (table === "adega_pedidos") {
        return makeChain(table, { data: { id: "pedido-adega-410" }, error: null });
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

    expect(screen.getByTestId("adega-cart-temp-item-heineken:gelada")).toHaveTextContent("Gelada");

    // GPS chama reverseGeocode real
    fireEvent.click(screen.getByTestId("adega-gps-btn"));
    await waitFor(() => {
      expect(mockReverseGeocode).toHaveBeenCalledWith(-23.4335, -45.0835);
    });

    fireEvent.change(screen.getByTestId("adega-endereco-input"), {
      target: { value: "Av. Iperoig, 300 — Centro, Ubatuba" },
    });
    fireEvent.change(screen.getByTestId("adega-observacoes-input"), {
      target: { value: "Caprichar no gelo, interfone 12" },
    });

    // Trava +18 ativa até marcar checkbox
    const finalizeBtn = screen.getByTestId("adega-finalize-order-btn") as HTMLButtonElement;
    expect(finalizeBtn.disabled).toBe(true);
    fireEvent.click(screen.getByTestId("adega-confirm-18-checkbox"));
    expect(finalizeBtn.disabled).toBe(false);

    fireEvent.click(finalizeBtn);

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/app/adegas/pedido/pedido-adega-410?pay=pix", {
        replace: true,
      });
    });

    const orderInsert = mockInsertCalls.find((c) => c.table === "adega_pedidos");
    expect(orderInsert?.payload).toMatchObject({
      observacoes: "Caprichar no gelo, interfone 12",
      subtotal: 19,
      taxa_entrega: 10,
      total: 29,
    });
    const itemsInsert = mockInsertCalls.find((c) => c.table === "adega_pedido_itens");
    expect(itemsInsert?.payload[0]).toMatchObject({
      item_id: "item-heineken",
      temperatura: "gelada",
      quantidade: 2,
    });
  });

  it("4. AdegaPedidoPage lê ?pay=card, exibe Gelada/observacoes e libera botão Simulador PIX HML somente para Super Admin em HML", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "adega_pedidos") {
        return makeChain(table, {
          data: {
            id: "pedido-adega-410",
            tomador_id: "tomador-adega-1",
            prestador_id: "adega-1",
            modalidade: "entrega",
            endereco_entrega: "Av. Iperoig, 300 — Centro",
            observacoes: "Caprichar no gelo",
            subtotal: 19,
            taxa_entrega: 10,
            total: 29,
            status: "pending",
            payment_status: "pending",
            payment_method: null,
            pix_copy_paste: null,
            mp_payment_id: null,
            created_at: new Date().toISOString(),
            adega_pedido_itens: [
              {
                id: "item-row-1",
                item_id: "item-heineken",
                nome_snapshot: "Heineken Long Neck",
                marca_snapshot: "Heineken",
                temperatura: "gelada",
                quantidade: 2,
                preco_unitario: 9.5,
                subtotal: 19,
              },
            ],
          },
          error: null,
        });
      }
      if (table === "prestador_adega") {
        return makeChain(table, { data: { nome_fantasia: "Teste Adega" }, error: null });
      }
      return makeChain(table);
    });

    // A) Em Produção (bfqidoduceusbqlnrsol) com ?pay=card -> abre aba cartão e NÃO vê simulador PIX HML
    vi.stubEnv("VITE_SUPABASE_URL", "https://bfqidoduceusbqlnrsol.supabase.co");
    const rCommon = render(
      <MemoryRouter initialEntries={["/app/adegas/pedido/pedido-adega-410?pay=card"]}>
        <Routes>
          <Route path="/app/adegas/pedido/:id" element={<AdegaPedidoPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("adega-card-panel")).toBeInTheDocument();
    expect(screen.getByTestId("adega-pedido-item-temp-item-row-1")).toHaveTextContent("Gelada");
    expect(screen.getByTestId("adega-pedido-observacoes")).toHaveTextContent("Caprichar no gelo");
    fireEvent.click(screen.getByTestId("adega-pay-tab-pix"));
    expect(screen.queryByTestId("adega-simulate-hml-pix-btn")).not.toBeInTheDocument();
    rCommon.unmount();

    // B) Em Homologação (xqujubbqcfqxkfczbidq) com ?pay=pix -> vê botão simulador e aciona simulate_hml_adega_pix_approval
    vi.stubEnv("VITE_SUPABASE_URL", "https://xqujubbqcfqxkfczbidq.supabase.co");
    mockCurrentUserRef.current = {
      uid: "sa-1",
      name: "Super Admin",
      email: "fepasantander@gmail.com",
      role: "super_admin",
      isLoading: false,
    };
    mockInvoke.mockResolvedValue({ data: { success: true, payment_status: "paid" }, error: null });

    render(
      <MemoryRouter initialEntries={["/app/adegas/pedido/pedido-adega-410?pay=pix"]}>
        <Routes>
          <Route path="/app/adegas/pedido/:id" element={<AdegaPedidoPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const simBtn = await screen.findByTestId("adega-simulate-hml-pix-btn");
    fireEvent.click(simBtn);
    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith("payment-gateway", {
        body: { action: "simulate_hml_adega_pix_approval", pedido_id: "pedido-adega-410" },
      });
    });
    vi.unstubAllEnvs();
  });

  it("5. PrestadorAdegaOnlinePage blinda pedidos não pagos (AGUARDANDO PAGAMENTO sem botão de despacho) e exibe Gelada/observacoes nos pagos", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "prestador_adega") {
        return makeChain(table, {
          data: {
            nome_fantasia: "Teste Adega",
            online: true,
            aceita_entrega: true,
            aceita_retirada: true,
            taxa_entrega: 10,
            aviso_frete_ativo: true,
          },
          error: null,
        });
      }
      if (table === "adega_pedidos") {
        return makeChain(table, {
          data: [
            {
              id: "ord-unpaid",
              modalidade: "entrega",
              endereco_entrega: "Rua A, 10",
              observacoes: "Sem gelo extra",
              subtotal: 20,
              taxa_entrega: 10,
              total: 30,
              status: "pending",
              payment_status: "pending",
              created_at: new Date().toISOString(),
              adega_pedido_itens: [
                { id: "i1", nome_snapshot: "Heineken", quantidade: 1, temperatura: "natural" },
              ],
            },
            {
              id: "ord-paid",
              modalidade: "entrega",
              endereco_entrega: "Av. Iperoig, 250",
              observacoes: "Interfone 12",
              subtotal: 30,
              taxa_entrega: 10,
              total: 40,
              status: "confirmed",
              payment_status: "paid",
              created_at: new Date().toISOString(),
              adega_pedido_itens: [
                { id: "i2", nome_snapshot: "Heineken", quantidade: 2, temperatura: "gelada" },
              ],
            },
          ],
          error: null,
        });
      }
      return makeChain(table);
    });

    render(
      <MemoryRouter initialEntries={["/app/prestador/adegas/online"]}>
        <PrestadorAdegaOnlinePage />
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("adega-order-unpaid-badge-ord-unpaid")).toHaveTextContent(
      /AGUARDANDO PAGAMENTO/i,
    );
    expect(screen.getByTestId("adega-order-unpaid-guard-ord-unpaid")).toBeInTheDocument();
    expect(screen.queryByTestId("adega-order-call-mototaxi-ord-unpaid")).not.toBeInTheDocument();

    expect(screen.getByTestId("adega-order-paid-badge-ord-paid")).toHaveTextContent(/PAGO/i);
    expect(screen.getByTestId("adega-order-call-mototaxi-ord-paid")).toBeInTheDocument();
    expect(screen.getByTestId("adega-order-obs-ord-paid")).toHaveTextContent("Interfone 12");
  });

  it("6. Contrato da migration 20261213020000 é 100% DDL pura (zero seed de loja ou usuário de teste)", () => {
    const migSql = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261213020000_adegas_ratings_promos_temperature_and_notes.sql",
      ),
      "utf8",
    );

    expect(migSql).toContain("tempo_medio_preparo_min");
    expect(migSql).toContain("avaliacao_media");
    expect(migSql).toContain("total_avaliacoes");
    expect(migSql).toContain("suporta_temperatura");
    expect(migSql).toContain("em_promocao");
    expect(migSql).toContain("preco_promocional");
    expect(migSql).toContain("oferece_temperatura");
    expect(migSql).toContain("observacoes");
    expect(migSql).toContain("adega_pedido_itens_temperatura_check");
    expect(migSql).not.toMatch(/estabelecimento\.adegas@ubt\.com\.br/i);
    expect(migSql).not.toMatch(/Teste Adega/i);
    expect(migSql).not.toMatch(/INSERT\s+INTO\s+(?:auth\.users|public\.usuarios|public\.estabelecimentos|public\.prestador_adega)/i);
  });
});
