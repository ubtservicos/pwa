import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const mockNavigate = vi.fn();
const mockFrom = vi.fn();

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
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "tomador-v1393" } } }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "tomador-v1393",
    name: "Cliente UBT",
    email: "cliente@ubt.app",
    role: "usuario",
    isLoading: false,
  }),
}));

vi.mock("@/hooks/useCheckoutFeeConfig", () => ({
  useCheckoutFeeConfig: () => ({ creditCardFeePercent: 4.99, loading: false }),
}));

vi.mock("@/components/maps/UbtInteractiveMap", () => ({
  UbtInteractiveMap: () => <div data-testid="mock-map" />,
}));

import { computeDeliverySplit } from "@/lib/checkoutPricing";
import { clearPizzaCartForStore } from "@/lib/pizzaCart";
import PizzasDiscoveryPage from "@/pages/PizzasDiscoveryPage";
import PizzaCatalogPage from "@/pages/PizzaCatalogPage";

function makeChain(result: { data?: any; error?: any } = { data: [], error: null }) {
  const ch: any = {
    select: vi.fn(() => ch),
    eq: vi.fn(() => ch),
    in: vi.fn(() => ch),
    neq: vi.fn(() => ch),
    order: vi.fn(() => ch),
    limit: vi.fn(() => ch),
    insert: vi.fn(() => ch),
    update: vi.fn(() => ch),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    single: vi.fn(() => Promise.resolve(result)),
    then: (resolve: any) => Promise.resolve(result).then(resolve),
  };
  return ch;
}

describe("v1.39.3 — Fix PIX 502, Vitrine Preço Grande + Estrelas, e Wizard Game 5 Steps + Carrinho", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
    clearPizzaCartForStore();
  });

  it("1. payment-gateway aplica retry idempotente em 5xx/internal_error do MP e split de R$ 148,90 + R$ 12,00 fecha em R$ 160,90 (UBT R$ 14,89 / Loja R$ 146,01)", () => {
    const gatewaySrc = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/functions/payment-gateway/index.ts"),
      "utf8",
    );

    // Retry idempotente em 5xx do Mercado Pago usando a mesma X-Idempotency-Key
    expect(gatewaySrc).toContain("const maxAttempts = 2;");
    expect(gatewaySrc).toContain("X-Idempotency-Key");
    expect(gatewaySrc).toContain("gateway_transient_error");
    expect(gatewaySrc).toContain("retryable");
    // Tradução limpa de internal_error (nunca vazar texto cru "internal_error")
    expect(gatewaySrc).toContain('combined.includes("internal_error")');

    // Prova matemática exata em centavos do pedido 58ff7e20 (148,90 + 12,00 = 160,90)
    const split = computeDeliverySplit({
      subtotal: 148.9,
      taxaEntrega: 12.0,
      ubtFeePercent: 10,
      paymentMethod: "pix",
    });

    expect(split.subtotalProdutos).toBe(148.9);
    expect(split.taxaEntrega).toBe(12.0);
    expect(split.chargedAmount).toBe(160.9);
    expect(split.applicationFeeAmount).toBe(14.89); // 10% sobre produtos, 0% sobre frete
    expect(split.providerTotalAmount).toBe(146.01); // 90% produtos (134,01) + 100% frete (12,00)
    expect(split.nfseServiceBaseAmount).toBe(14.89);
    expect(split.nfseFreteInformativo).toBe(12.0);
  });

  it("2. PizzasDiscoveryPage exibe faixa dinâmica de preço Grande, badge de estrelas (★ 4,9 (24) e ★ Novo) e carrossel .no-scrollbar", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "prestador_pizza") {
        return makeChain({
          data: [
            {
              user_id: "store-teste-1",
              nome_fantasia: "Teste Pizzaria",
              rua: "Av. Iperoig",
              numero: "100",
              bairro: "Centro",
              cidade: "Ubatuba",
              latitude: -23.4336,
              longitude: -45.0838,
              online: true,
              aceita_entrega: true,
              aceita_retirada: true,
              taxa_entrega: 12,
              aviso_frete_ativo: true,
              tempo_medio_preparo_min: 35,
              permite_meio_a_meio: true,
              tamanhos_ativos: ["broto", "media", "grande", "familia"],
              multiplicador_broto: 0.65,
              multiplicador_media: 0.85,
              multiplicador_familia: 1.25,
              avaliacao_media: 4.9,
              total_avaliacoes: 24,
            },
            {
              user_id: "store-nova-2",
              nome_fantasia: "Pizzaria Caiçara Nova",
              rua: "Rua Guarani",
              numero: "42",
              bairro: "Itaguá",
              cidade: "Ubatuba",
              latitude: -23.449,
              longitude: -45.069,
              online: true,
              aceita_entrega: true,
              aceita_retirada: true,
              taxa_entrega: 10,
              aviso_frete_ativo: false,
              tempo_medio_preparo_min: 40,
              permite_meio_a_meio: true,
              tamanhos_ativos: ["grande"],
              multiplicador_broto: 0.65,
              multiplicador_media: 0.85,
              multiplicador_familia: 1.25,
              avaliacao_media: 0,
              total_avaliacoes: 0,
            },
          ],
          error: null,
        });
      }
      if (table === "prestador_pizza_cardapio_config") {
        return makeChain({
          data: [
            { prestador_id: "store-teste-1", item_id: "mussarela", preco_venda: 44.9, precos_tamanhos: { grande: 44.9 } },
            { prestador_id: "store-teste-1", item_id: "camarao", preco_venda: 84.0, precos_tamanhos: { grande: 84.0 } },
            { prestador_id: "store-teste-1", item_id: "catupiry-borda", preco_venda: 10.0, precos_tamanhos: {} },
            { prestador_id: "store-nova-2", item_id: "calabresa", preco_venda: 55.0, precos_tamanhos: { grande: 55.0 } },
          ],
          error: null,
        });
      }
      if (table === "pizza_catalogo_itens") {
        return makeChain({
          data: [
            { id: "mussarela", secao: "tradicionais" },
            { id: "camarao", secao: "especiais" },
            { id: "catupiry-borda", secao: "bordas" },
            { id: "calabresa", secao: "tradicionais" },
          ],
          error: null,
        });
      }
      return makeChain();
    });

    render(
      <MemoryRouter initialEntries={["/app/pizzas"]}>
        <Routes>
          <Route path="/app/pizzas" element={<PizzasDiscoveryPage />} />
        </Routes>
      </MemoryRouter>,
    );

    // Faixa dinâmica Grande excluindo bordas (44,90 a 84,00 — nunca 10,00!)
    const priceRange1 = await screen.findByTestId("pizza-store-price-range-store-teste-1");
    expect(priceRange1.textContent).toContain("Grandes:");
    expect(priceRange1.textContent).toContain("44,90");
    expect(priceRange1.textContent).toContain("84,00");
    expect(priceRange1.textContent).not.toContain("10,00");

    // Preço único na segunda loja
    const priceRange2 = await screen.findByTestId("pizza-store-price-range-store-nova-2");
    expect(priceRange2.textContent).toContain("Grandes:");
    expect(priceRange2.textContent).toContain("55,00");

    // Estrelas: 4,9 (24) vs Novo
    const rating1 = screen.getByTestId("pizza-store-rating-store-teste-1");
    expect(rating1.textContent).toContain("4,9");
    expect(rating1.textContent).toContain("(24)");

    const rating2 = screen.getByTestId("pizza-store-rating-store-nova-2");
    expect(rating2.textContent).toContain("Novo");

    // Carrossel de distância sem scrollbar cinza
    const discoverySrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/PizzasDiscoveryPage.tsx"),
      "utf8",
    );
    expect(discoverySrc).toContain("no-scrollbar");
  });

  it("3. Fluxo completo 5 Steps → Carrinho (Sabores → Tamanhos ½+½ → Drag & Drop/Otimizador → Bordas → Bebidas → Editar Pedido → Concluir Pedido)", async () => {
    let insertedOrderPayload: any = null;
    let insertedOrderItemsPayload: any = null;

    mockFrom.mockImplementation((table: string) => {
      if (table === "prestador_pizza") {
        return makeChain({
          data: {
            user_id: "pizzaria-v1393",
            nome_fantasia: "Teste Pizzaria",
            rua: "Av. Iperoig",
            numero: "100",
            bairro: "Centro",
            cidade: "Ubatuba",
            latitude: -23.4336,
            longitude: -45.0838,
            online: true,
            aceita_entrega: true,
            aceita_retirada: true,
            taxa_entrega: 12,
            aviso_frete_ativo: true,
            tempo_medio_preparo_min: 35,
            permite_meio_a_meio: true,
            tamanhos_ativos: ["broto", "media", "grande", "familia"],
            multiplicador_broto: 0.65,
            multiplicador_media: 0.85,
            multiplicador_familia: 1.25,
            avaliacao_media: 4.9,
            total_avaliacoes: 24,
          },
          error: null,
        });
      }
      if (table === "prestador_pizza_cardapio_config") {
        return makeChain({
          data: [
            { item_id: "camarao", preco_venda: 84, grupo_cardapio: "Frutos do Mar", em_promocao: false, foto_url: null, ativo: true, em_estoque: true },
            { item_id: "mussarela", preco_venda: 44.9, grupo_cardapio: "Promoção 1", em_promocao: true, foto_url: null, ativo: true, em_estoque: true },
            { item_id: "file", preco_venda: 72, grupo_cardapio: "Especiais", em_promocao: false, foto_url: null, ativo: true, em_estoque: true },
            { item_id: "calabresa", preco_venda: 44.9, grupo_cardapio: "Promoção 1", em_promocao: true, foto_url: null, ativo: true, em_estoque: true },
          ],
          error: null,
        });
      }
      if (table === "pizza_catalogo_itens") {
        return makeChain({
          data: [
            { id: "camarao", secao: "especiais", ingrediente_principal: "frutos_do_mar", nome: "Camarão com Catupiry", descricao: "Camarão fresco e catupiry cremoso", ingredientes_tags: ["camarao"], permite_meio_a_meio: true, ordem: 1 },
            { id: "mussarela", secao: "tradicionais", ingrediente_principal: "queijos", nome: "Mussarela", descricao: "Queijo mussarela derretido com orégano", ingredientes_tags: ["queijo"], permite_meio_a_meio: true, ordem: 2 },
            { id: "file", secao: "especiais", ingrediente_principal: "carnes_embutidos", nome: "Filé Mignon com Cheddar", descricao: "Tiras de filé mignon e cheddar", ingredientes_tags: ["carne"], permite_meio_a_meio: true, ordem: 3 },
            { id: "calabresa", secao: "tradicionais", ingrediente_principal: "carnes_embutidos", nome: "Calabresa Tradicional", descricao: "Calabresa fatiada e cebola", ingredientes_tags: ["calabresa"], permite_meio_a_meio: true, ordem: 4 },
          ],
          error: null,
        });
      }
      if (table === "prestador_pizza_bordas") {
        return makeChain({
          data: [
            { id: "borda-trad", nome: "Tradicional (Sem Borda)", descricao: "Massa tradicional", preco: 0, ativo: true, ordem_exibicao: 1 },
            { id: "borda-catupiry", nome: "Catupiry Original", descricao: "Borda recheada com Catupiry", preco: 10, ativo: true, ordem_exibicao: 2 },
          ],
          error: null,
        });
      }
      if (table === "prestador_pizza_bebidas") {
        return makeChain({
          data: [
            { id: "bebida-coca", nome: "Coca-Cola 2L", categoria: "Refrigerantes", volume: "2L", preco: 12, ativo: true, em_estoque: true, ordem_exibicao: 1 },
          ],
          error: null,
        });
      }
      if (table === "pizza_pedidos") {
        const ch = makeChain({ data: { id: "order-v1393-1" }, error: null });
        ch.insert = vi.fn((payload: any) => {
          insertedOrderPayload = payload;
          return ch;
        });
        return ch;
      }
      if (table === "pizza_pedido_itens") {
        const ch = makeChain({ data: [], error: null });
        ch.insert = vi.fn((payload: any) => {
          insertedOrderItemsPayload = payload;
          return ch;
        });
        return ch;
      }
      return makeChain();
    });

    render(
      <MemoryRouter initialEntries={["/app/pizzas/pizzaria/pizzaria-v1393"]}>
        <Routes>
          <Route path="/app/pizzas/pizzaria/:prestadorId" element={<PizzaCatalogPage />} />
        </Routes>
      </MemoryRouter>,
    );

    // ---- STEP 1: Escolher sabores + acordeão de ingredientes ----
    const expandBtn = await screen.findByTestId("pizza-expand-details-camarao");
    fireEvent.click(expandBtn);
    expect(screen.getByTestId("pizza-accordion-details-camarao").textContent).toContain("Camarão fresco");

    // Adiciona 4 sabores na ordem sub-ótima: Camarão (84) + Mussarela (44,90), Filé (72) + Calabresa (44,90)
    fireEvent.click(screen.getByTestId("wizard-flavor-add-camarao"));
    fireEvent.click(screen.getByTestId("wizard-flavor-add-mussarela"));
    fireEvent.click(screen.getByTestId("wizard-flavor-add-file"));
    fireEvent.click(screen.getByTestId("wizard-flavor-add-calabresa"));

    const step1Next = await screen.findByTestId("wizard-step1-next-btn");
    expect(step1Next.textContent).toContain("(4)");
    fireEvent.click(step1Next);

    // ---- STEP 2: Tamanhos & Montagem (Combinar em ½ + ½) ----
    expect(await screen.findByTestId("wizard-step-2")).toBeTruthy();
    fireEvent.click(screen.getByTestId("wizard-step2-pair-all-btn"));
    fireEvent.click(screen.getByTestId("wizard-step2-next-btn"));

    // ---- STEP 3: Reorganizar (Drag & Drop + Otimizador -R$ 27,10 + Desfazer) ----
    expect(await screen.findByTestId("wizard-step-3")).toBeTruthy();
    const optimizeBtn = await screen.findByTestId("wizard-step3-optimize-btn");
    expect(optimizeBtn.textContent).toContain("27,10");

    // Aplica otimizador → total cai de R$ 156,00 (84 + 72) para R$ 128,90 (84 + 44,90)
    fireEvent.click(optimizeBtn);
    const undoBtn = await screen.findByTestId("wizard-step3-undo-btn");
    // Testa Desfazer e depois testa troca manual via HTML5 Drag & Drop entre slots
    fireEvent.click(undoBtn);

    const allHalfSlots = screen.getAllByTestId(/^step3-half-slot-/);
    expect(allHalfSlots.length).toBe(4);
    // Troca 2ª metade da Pizza 1 (Mussarela 44,90) com 1ª metade da Pizza 2 (Filé 72,00) via HTML5 DnD
    const dt = {
      effectAllowed: "move",
      data: {} as Record<string, string>,
      setData(k: string, v: string) {
        this.data[k] = v;
      },
      getData(k: string) {
        return this.data[k] || "";
      },
    };
    fireEvent.dragStart(allHalfSlots[1], { dataTransfer: dt });
    fireEvent.dragOver(allHalfSlots[2], { dataTransfer: dt });
    fireEvent.drop(allHalfSlots[2], { dataTransfer: dt });

    // Após DnD: Pizza 1 = Camarão + Filé (R$ 84,00), Pizza 2 = Mussarela + Calabresa (R$ 44,90) => R$ 128,90!
    expect(screen.getByTestId("wizard-step3-next-btn").textContent).toContain("128,90");
    fireEvent.click(screen.getByTestId("wizard-step3-next-btn"));

    // ---- STEP 4: Bordas ----
    expect(await screen.findByTestId("wizard-step-4")).toBeTruthy();
    fireEvent.click(screen.getByTestId("wizard-step4-apply-all-borda-catupiry"));
    // 2 pizzas × R$ 10,00 de borda = +R$ 20,00 => R$ 148,90
    expect(screen.getByTestId("wizard-step4-next-btn").textContent).toContain("148,90");
    fireEvent.click(screen.getByTestId("wizard-step4-next-btn"));

    // ---- STEP 5: Bebidas ----
    expect(await screen.findByTestId("wizard-step-5")).toBeTruthy();
    fireEvent.click(screen.getByTestId("wizard-drink-inc-bebida-coca"));
    expect(screen.getByTestId("wizard-drink-qty-bebida-coca").textContent).toBe("1");
    // +R$ 12,00 da Coca-Cola 2L => R$ 160,90
    const gotoCartBtn = screen.getByTestId("wizard-step5-goto-cart-btn");
    expect(gotoCartBtn.textContent).toContain("160,90");
    fireEvent.click(gotoCartBtn);

    // ---- CARRINHO FINAL ----
    expect(await screen.findByTestId("wizard-step-cart")).toBeTruthy();
    expect(screen.getByTestId("wizard-step-cart").textContent).toContain("Catupiry Original");
    expect(screen.getByTestId("wizard-step-cart").textContent).toContain("1x Coca-Cola 2L");

    // Alterna Cartão (+4,99%) e volta para PIX (0%)
    fireEvent.click(screen.getByTestId("wizard-cart-pay-card"));
    expect(screen.getByTestId("wizard-step-cart").textContent).toContain("4,99%");
    fireEvent.click(screen.getByTestId("wizard-cart-pay-pix"));

    // Testa "Editar pedido" preservando 100% do estado (volta pro Step 2 e volta ao Carrinho)
    fireEvent.click(screen.getByTestId("wizard-cart-edit-order-btn"));
    expect(await screen.findByTestId("wizard-step-2")).toBeTruthy();
    fireEvent.click(screen.getByTestId("wizard-step-tab-cart"));
    expect(await screen.findByTestId("wizard-step-cart")).toBeTruthy();
    expect(screen.getByTestId("wizard-step-cart").textContent).toContain("1x Coca-Cola 2L");

    // Seleciona Retirada no Balcão (Grátis) e conclui pedido
    fireEvent.click(screen.getByTestId("wizard-cart-mode-retirada"));
    expect(screen.getByTestId("wizard-cart-total-value").textContent).toContain("160,90");

    fireEvent.click(screen.getByTestId("wizard-cart-finish-order-btn"));

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/app/pizzas/pedido/order-v1393-1?pay=pix");
    });

    // Valida payload gravado no banco (pizza_pedidos + itens_detalhados + borda_custom_id + bebida_id)
    expect(insertedOrderPayload).toBeTruthy();
    expect(insertedOrderPayload.subtotal).toBe(160.9);
    expect(insertedOrderPayload.taxa_entrega).toBe(0);
    expect(insertedOrderPayload.total).toBe(160.9);
    expect(insertedOrderPayload.itens_detalhados.pizzas).toHaveLength(2);
    expect(insertedOrderPayload.itens_detalhados.bebidas).toHaveLength(1);

    expect(Array.isArray(insertedOrderItemsPayload)).toBe(true);
    expect(insertedOrderItemsPayload).toHaveLength(3); // 2 pizzas + 1 bebida
    expect(insertedOrderItemsPayload[0].borda_custom_id).toBe("borda-catupiry");
    expect(insertedOrderItemsPayload[0].borda_id).toBeNull();
    expect(insertedOrderItemsPayload[2].tipo_item).toBe("bebida");
    expect(insertedOrderItemsPayload[2].bebida_id).toBe("bebida-coca");
    expect(insertedOrderItemsPayload[2].sabor_1_id).toBeNull();
  });
});
