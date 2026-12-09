import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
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
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "tomador-1" } } }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "tomador-1",
    name: "Cliente UBT",
    email: "cliente@ubt.app",
    role: "usuario",
    isLoading: false,
  }),
}));

vi.mock("@/hooks/useCheckoutFeeConfig", () => ({
  useCheckoutFeeConfig: () => ({ creditCardFeePercent: 4.99, loading: false }),
}));

import {
  clearPizzaCartForStore,
  getPizzaCartStorageKey,
  getPizzaDietaryBadge,
  type PizzaCartItem,
} from "@/lib/pizzaCart";
import { swapPizzaHalves } from "@/lib/pizzaComboOptimizer";
import PizzaCatalogPage from "@/pages/PizzaCatalogPage";

function makeChain(result: { data?: any; error?: any } = { data: [], error: null }) {
  const ch: any = {
    select: vi.fn(() => ch),
    eq: vi.fn(() => ch),
    in: vi.fn(() => ch),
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

function setupMockStore() {
  mockFrom.mockImplementation((table: string) => {
    if (table === "prestador_pizza") {
      return makeChain({
        data: {
          user_id: "pizzaria-forge-1",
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
        },
        error: null,
      });
    }
    if (table === "prestador_pizza_cardapio_config") {
      return makeChain({
        data: [
          { item_id: "camarao", preco_venda: 84, grupo_cardapio: "Frutos do Mar", em_promocao: false, foto_url: null, ativo: true, em_estoque: true },
          { item_id: "file", preco_venda: 72, grupo_cardapio: "Especiais", em_promocao: false, foto_url: null, ativo: true, em_estoque: true },
          { item_id: "mussarela", preco_venda: 44.9, grupo_cardapio: "Promoção 1", em_promocao: true, foto_url: null, ativo: true, em_estoque: true },
          { item_id: "calabresa", preco_venda: 44.9, grupo_cardapio: "Promoção 1", em_promocao: true, foto_url: null, ativo: true, em_estoque: true },
          { item_id: "marguerita", preco_venda: 44.9, grupo_cardapio: "Promoção 1", em_promocao: true, foto_url: null, ativo: true, em_estoque: true },
        ],
        error: null,
      });
    }
    if (table === "pizza_catalogo_itens") {
      return makeChain({
        data: [
          { id: "camarao", secao: "especiais", ingrediente_principal: "frutos_do_mar", nome: "Camarão com Catupiry", descricao: "Camarão fresco e catupiry", ingredientes_tags: ["camarao"], permite_meio_a_meio: true, ordem: 1 },
          { id: "file", secao: "especiais", ingrediente_principal: "carnes_embutidos", nome: "Filé Mignon com Cheddar", descricao: "Filé mignon e cheddar", ingredientes_tags: ["carne"], permite_meio_a_meio: true, ordem: 2 },
          { id: "mussarela", secao: "tradicionais", ingrediente_principal: "queijos", nome: "Mussarela", descricao: "Queijo mussarela e tomate", ingredientes_tags: ["queijo"], permite_meio_a_meio: true, ordem: 3 },
          { id: "calabresa", secao: "tradicionais", ingrediente_principal: "carnes_embutidos", nome: "Calabresa Tradicional", descricao: "Calabresa e cebola", ingredientes_tags: ["calabresa"], permite_meio_a_meio: true, ordem: 4 },
          { id: "marguerita", secao: "tradicionais", ingrediente_principal: "queijos", nome: "Marguerita", descricao: "Mussarela, tomate e manjericão", ingredientes_tags: ["queijo"], permite_meio_a_meio: true, ordem: 5 },
        ],
        error: null,
      });
    }
    return makeChain();
  });
}

describe("v1.39.2 — Pizza Forge Game Wizard, Multi-Pizza LocalStorage, Floating Cart HUD, Swap Workbench & Contraste AAA", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    window.localStorage.clear();
    clearPizzaCartForStore();
    setupMockStore();
  });

  it("1. Contraste WCAG AAA na aba Promoção 1 selecionada (bg-amber-400 + text-zinc-950), escala amber no Tailwind e .no-scrollbar no CSS", async () => {
    const tailwindSrc = fs.readFileSync(path.resolve(process.cwd(), "tailwind.config.ts"), "utf8");
    expect(tailwindSrc).toContain('400: "#fbbf24"');
    const cssSrc = fs.readFileSync(path.resolve(process.cwd(), "src/index.css"), "utf8");
    expect(cssSrc).toContain(".no-scrollbar");
    expect(cssSrc).toContain("scrollbar-width: none");

    render(
      <MemoryRouter initialEntries={["/app/pizzas/pizzaria-forge-1"]}>
        <Routes>
          <Route path="/app/pizzas/:prestadorId" element={<PizzaCatalogPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const promo1Tab = await screen.findByTestId("pizza-group-tab-Promoção 1");
    fireEvent.click(promo1Tab);

    expect(promo1Tab.className).toContain("bg-amber-400");
    expect(promo1Tab.className).toContain("text-zinc-950");
    expect(promo1Tab.className).toContain("font-extrabold");
  });

  it("2. Regressão Multi-Pizza + localStorage + Floating Cart HUD + Pizza Forge SVG Disc", async () => {
    render(
      <MemoryRouter initialEntries={["/app/pizzas/pizzaria-forge-1"]}>
        <Routes>
          <Route path="/app/pizzas/:prestadorId" element={<PizzaCatalogPage />} />
        </Routes>
      </MemoryRouter>,
    );

    // 1ª Pizza meia-a-meia: Camarão (84) + Mussarela (44,90)
    fireEvent.click(await screen.findByTestId("pizza-select-flavor-camarao"));
    expect(screen.getByTestId("pizza-forge-svg-disc")).toBeTruthy();
    expect(screen.getByTestId("pizza-forge-stepper")).toBeTruthy();
    fireEvent.click(screen.getByTestId("builder-mode-half"));
    fireEvent.click(screen.getByTestId("builder-half2-opt-mussarela"));
    fireEvent.click(screen.getByTestId("builder-add-to-cart-btn"));

    expect(screen.getByTestId("pizza-hud-count").textContent).toContain("1 pizza");

    // 2ª Pizza meia-a-meia: Filé Mignon (72) + Calabresa (44,90) — NÃO pode apagar a 1ª!
    fireEvent.click(screen.getByTestId("pizza-select-flavor-file"));
    fireEvent.click(screen.getByTestId("builder-mode-half"));
    fireEvent.click(screen.getByTestId("builder-half2-opt-calabresa"));
    fireEvent.click(screen.getByTestId("builder-add-to-cart-btn"));

    // Ambas permanecem no HUD com badge de economia R$ 27,10 e mini-preview completo
    expect(screen.getByTestId("pizza-hud-count").textContent).toContain("2 pizzas");
    expect(screen.getByTestId("pizza-hud-preview").textContent).toContain("Camarão com Catupiry");
    expect(screen.getByTestId("pizza-hud-preview").textContent).toContain("Filé Mignon com Cheddar");
    expect(screen.getByTestId("pizza-hud-savings-badge").textContent).toContain("R$ 27,10");

    // Persistência em localStorage por loja
    const rawSaved = window.localStorage.getItem(getPizzaCartStorageKey("pizzaria-forge-1"));
    expect(rawSaved).toBeTruthy();
    const parsed = JSON.parse(rawSaved!);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[0].cartItemId).not.toBe(parsed.items[1].cartItemId);
  });

  it("3. swapPizzaHalves (unitário + Mesa de Trocas 2 toques na UI + Desfazer) separa vegetariana de carne e recalcula preços", async () => {
    // A) Teste unitário puro de swapPizzaHalves
    const pizza1: PizzaCartItem = {
      cartItemId: "item-1",
      cart_key: "item-1",
      tipo_item: "pizza",
      tamanho: "grande",
      is_meio_a_meio: true,
      sabor_1_id: "mussarela",
      sabor_1_nome: "Mussarela",
      sabor_1_preco: 44.9,
      sabor_2_id: "calabresa",
      sabor_2_nome: "Calabresa Tradicional",
      sabor_2_preco: 44.9,
      winning_half: "equal",
      borda_id: null,
      borda_nome: null,
      borda_preco: 0,
      quantidade: 1,
      preco_unitario: 44.9,
    };
    const pizza2: PizzaCartItem = {
      cartItemId: "item-2",
      cart_key: "item-2",
      tipo_item: "pizza",
      tamanho: "grande",
      is_meio_a_meio: true,
      sabor_1_id: "marguerita",
      sabor_1_nome: "Marguerita",
      sabor_1_preco: 44.9,
      sabor_2_id: "file",
      sabor_2_nome: "Filé Mignon com Cheddar",
      sabor_2_preco: 72,
      winning_half: 2,
      borda_id: null,
      borda_nome: null,
      borda_preco: 0,
      quantidade: 1,
      preco_unitario: 72,
    };
    const drink: PizzaCartItem = {
      cartItemId: "drink-1",
      cart_key: "drink-1",
      tipo_item: "bebida",
      tamanho: null,
      is_meio_a_meio: false,
      sabor_1_id: "coca",
      sabor_1_nome: "Coca-Cola 2L",
      sabor_1_preco: 14,
      sabor_2_id: null,
      sabor_2_nome: null,
      sabor_2_preco: null,
      winning_half: null,
      borda_id: null,
      borda_nome: null,
      borda_preco: 0,
      quantidade: 1,
      preco_unitario: 14,
    };

    // Troca ½ Calabresa (item-1, slot 1) com ½ Marguerita (item-2, slot 0)
    // Resultado: pizza1 = ½ Mussarela + ½ Marguerita (100% vegetariana, R$ 44,90)
    //            pizza2 = ½ Calabresa + ½ Filé Mignon (carnes, R$ 72,00)
    //            drink-1 preservada intacta!
    const swapRes = swapPizzaHalves(
      [pizza1, pizza2, drink],
      { cartItemId: "item-1", halfIndex: 1 },
      { cartItemId: "item-2", halfIndex: 0 },
    );

    expect(swapRes.swapped).toBe(true);
    expect(swapRes.items).toHaveLength(3);
    expect(swapRes.items[0].sabor_1_nome).toBe("Mussarela");
    expect(swapRes.items[0].sabor_2_nome).toBe("Marguerita");
    expect(swapRes.items[0].preco_unitario).toBe(44.9);
    expect(swapRes.items[1].sabor_1_nome).toBe("Calabresa Tradicional");
    expect(swapRes.items[1].sabor_2_nome).toBe("Filé Mignon com Cheddar");
    expect(swapRes.items[1].preco_unitario).toBe(72);
    expect(swapRes.items[2].cartItemId).toBe("drink-1");

    // Etiquetas dietéticas automáticas
    expect(getPizzaDietaryBadge("Mussarela")?.label).toBe("Sem carne");
    expect(getPizzaDietaryBadge("Camarão com Catupiry")?.label).toBe("Frutos do Mar");
    expect(getPizzaDietaryBadge("Brigadeiro com Granulado")?.label).toBe("Doce");
    expect(getPizzaDietaryBadge("Calabresa Tradicional")).toBeNull();

    // B) Fluxo na UI da Mesa de Trocas (2 toques + Desfazer troca)
    window.localStorage.setItem(
      getPizzaCartStorageKey("pizzaria-forge-1"),
      JSON.stringify({ prestador_id: "pizzaria-forge-1", items: [pizza1, pizza2] }),
    );

    render(
      <MemoryRouter initialEntries={["/app/pizzas/pizzaria-forge-1"]}>
        <Routes>
          <Route path="/app/pizzas/:prestadorId" element={<PizzaCatalogPage />} />
        </Routes>
      </MemoryRouter>,
    );

    // Abre carrinho direto (configuração atual sem economia automática)
    fireEvent.click(await screen.findByTestId("pizza-goto-cart-btn"));
    expect(screen.getByTestId("pizza-cart-modal")).toBeTruthy();

    // Ativa Mesa de Trocas e toca em ½ Calabresa (item-1, 1) -> ½ Marguerita (item-2, 0)
    fireEvent.click(screen.getByTestId("cart-toggle-swap-mode-btn"));
    fireEvent.click(screen.getByTestId("swap-half-slot-item-1-1"));
    expect(screen.getByTestId("swap-workbench-hint")).toBeTruthy();
    fireEvent.click(screen.getByTestId("swap-half-slot-item-2-0"));

    // Agora item-1 tem Marguerita na metade 2, e o botão Desfazer troca aparece!
    expect(screen.getByTestId("swap-half-slot-item-1-1").textContent).toContain("Marguerita");
    expect(screen.getByTestId("cart-undo-swap-btn")).toBeTruthy();

    // Desfaz a troca -> Calabresa volta para item-1
    fireEvent.click(screen.getByTestId("cart-undo-swap-btn"));
    expect(screen.getByTestId("swap-half-slot-item-1-1").textContent).toContain("Calabresa");
  });
});
