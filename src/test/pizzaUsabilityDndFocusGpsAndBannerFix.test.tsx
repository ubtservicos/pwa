import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const mockNavigate = vi.fn();
const mockFrom = vi.fn();
const mockInvoke = vi.fn();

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
      invoke: (fn: string, opts?: any) => mockInvoke(fn, opts),
    },
    channel: () => ({
      on: function () {
        return this;
      },
      subscribe: () => ({}),
    }),
    removeChannel: vi.fn(),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "super-admin-1" } } }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "super-admin-1",
    name: "Fundador UBT",
    email: "fepasantander@gmail.com",
    role: "super_admin",
    isLoading: false,
  }),
}));

vi.mock("@/hooks/useCheckoutFeeConfig", () => ({
  useCheckoutFeeConfig: () => ({ creditCardFeePercent: 4.99, loading: false }),
}));

vi.mock("@/components/maps/UBTMap", () => ({
  UBTMap: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("@vis.gl/react-google-maps", () => ({
  AdvancedMarker: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
}));

import { clearPizzaCartForStore, type PizzaCartItem } from "@/lib/pizzaCart";
import { PizzaStep3ReorderBoard } from "@/components/pizza/PizzaStep3ReorderBoard";
import PizzaCatalogPage from "@/pages/PizzaCatalogPage";
import PizzasDiscoveryPage from "@/pages/PizzasDiscoveryPage";
import PizzaPedidoPage from "@/pages/PizzaPedidoPage";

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

describe("v1.39.5 — Pointer DnD com Ghost Animado, Ordenar, Busca Caprese com Resgate, Economia Step 2/3, GPS Destacado, Banner Pós-Pago e Simulador PIX HML", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
    clearPizzaCartForStore();
  });

  it("1. PizzaStep3ReorderBoard: Pointer DnD renderiza Ghost animado, acende alvo ('Solte para trocar'), executa troca real e exibe Hero de economia", () => {
    const p1: PizzaCartItem = {
      cartItemId: "p1",
      cart_key: "p1",
      tipo_item: "pizza",
      tamanho: "grande",
      is_meio_a_meio: true,
      sabor_1_id: "camarao",
      sabor_1_nome: "Camarão",
      sabor_1_preco: 84,
      sabor_2_id: "mussarela",
      sabor_2_nome: "Mussarela",
      sabor_2_preco: 44.9,
      winning_half: 1,
      borda_id: null,
      borda_nome: null,
      borda_preco: 0,
      quantidade: 1,
      preco_unitario: 84,
    };
    const p2: PizzaCartItem = {
      cartItemId: "p2",
      cart_key: "p2",
      tipo_item: "pizza",
      tamanho: "grande",
      is_meio_a_meio: true,
      sabor_1_id: "file",
      sabor_1_nome: "Filé Mignon",
      sabor_1_preco: 72,
      sabor_2_id: "calabresa",
      sabor_2_nome: "Calabresa",
      sabor_2_preco: 44.9,
      winning_half: 1,
      borda_id: null,
      borda_nome: null,
      borda_preco: 0,
      quantidade: 1,
      preco_unitario: 72,
    };

    const onReplace = vi.fn();
    render(
      <PizzaStep3ReorderBoard
        pizzas={[p1, p2]}
        onReplacePizzas={onReplace}
        onGoToStep2={vi.fn()}
      />,
    );

    // Hero de economia impossível de ignorar
    expect(screen.getByTestId("wizard-step3-economy-hero-title").textContent).toContain("Economize R$ 27,10");
    expect(screen.getByTestId("wizard-step3-economy-comparison").textContent).toContain("156,00");
    expect(screen.getByTestId("wizard-step3-economy-comparison").textContent).toContain("128,90");
    expect(screen.getByTestId("wizard-step3-drag-tip").textContent).toContain("arrastar qualquer metade");

    // Pointer Events DnD: arrasta p1 metade 1 (Mussarela) até p2 metade 0 (Filé Mignon)
    const sourceSlot = screen.getByTestId("step3-half-slot-p1-1");
    const targetSlot = screen.getByTestId("step3-half-slot-p2-0");

    const origElementsFromPoint = (document as any).elementsFromPoint;
    (document as any).elementsFromPoint = vi.fn(() => [targetSlot]);

    try {
      fireEvent.pointerDown(sourceSlot, { pointerId: 1, pointerType: "touch", clientX: 50, clientY: 100 });
      fireEvent.pointerMove(sourceSlot, { pointerId: 1, pointerType: "touch", clientX: 120, clientY: 220 });

      // Ghost flutuante animado renderizado + alvo aceso com "Solte para trocar"
      const ghost = screen.getByTestId("step3-drag-ghost");
      expect(ghost.textContent).toContain("Mussarela");
      expect(ghost.className).toContain("border-amber-400");
      expect(screen.getByTestId("step3-drop-target-badge").textContent).toContain("Solte para trocar");

      fireEvent.pointerUp(sourceSlot, { pointerId: 1, pointerType: "touch", clientX: 120, clientY: 220 });

      // Troca executada com economia de R$ 27,10!
      expect(onReplace).toHaveBeenCalledTimes(1);
      const [nextItems] = onReplace.mock.calls[0];
      expect(nextItems[0].sabor_2_nome).toBe("Filé Mignon");
      expect(nextItems[1].sabor_1_nome).toBe("Mussarela");
      expect(screen.queryByTestId("step3-drag-ghost")).toBeNull();
    } finally {
      (document as any).elementsFromPoint = origElementsFromPoint;
    }
  });

  it("2. PizzaCatalogPage: rótulo 'Ordenar', busca 'Caprese' com empty state e auto-resgate ao clicar chip, scroll-to-top, economia no Step 2 e botão GPS chamativo no Carrinho", async () => {
    const scrollSpy = vi.spyOn(window, "scrollTo").mockImplementation(() => {});

    mockFrom.mockImplementation((table: string) => {
      if (table === "prestador_pizza") {
        return makeChain({
          data: {
            user_id: "pizzaria-v1395",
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
            tamanhos_ativos: ["grande"],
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
            { id: "camarao", secao: "especiais", ingrediente_principal: "frutos_do_mar", nome: "Camarão Especial", descricao: "Camarão", ingredientes_tags: ["camarao"], permite_meio_a_meio: true, ordem: 1 },
            { id: "mussarela", secao: "tradicionais", ingrediente_principal: "queijos", nome: "Mussarela", descricao: "Queijo mussarela", ingredientes_tags: ["queijo"], permite_meio_a_meio: true, ordem: 2 },
            { id: "file", secao: "especiais", ingrediente_principal: "carnes_embutidos", nome: "Filé Mignon", descricao: "Filé mignon", ingredientes_tags: ["carne"], permite_meio_a_meio: true, ordem: 3 },
            { id: "calabresa", secao: "tradicionais", ingrediente_principal: "carnes_embutidos", nome: "Calabresa", descricao: "Calabresa", ingredientes_tags: ["calabresa"], permite_meio_a_meio: true, ordem: 4 },
          ],
          error: null,
        });
      }
      return makeChain();
    });

    render(
      <MemoryRouter initialEntries={["/app/pizzas/pizzaria-v1395"]}>
        <Routes>
          <Route path="/app/pizzas/:prestadorId" element={<PizzaCatalogPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByTestId("pizza-catalog-list");

    // 1) Botão renomeado para "Ordenar"
    expect(screen.getByTestId("pizza-filter-menu-btn").textContent).toContain("Ordenar");

    // 2) Busca "Caprese" (inexistente) -> borda âmbar ativa, pill "Limpar" e Empty State amigável
    const searchInput = screen.getByTestId("pizza-search-input") as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: "Caprese" } });
    expect(screen.getByTestId("pizza-search-clear-btn")).toBeTruthy();
    expect(screen.getByTestId("pizza-empty-search-state").textContent).toContain('Não encontramos "Caprese" neste cardápio');
    expect(screen.getByTestId("pizza-empty-clear-search-btn").textContent).toContain("Limpar busca");

    // 3) Auto-resgate ao clicar no chip "Queijos": limpa "Caprese", mostra Mussarela e exibe toast informativo
    fireEvent.click(screen.getByTestId("pizza-ing-filter-queijos"));
    expect(searchInput.value).toBe("");
    expect(screen.getByTestId("pizza-catalog-toast").textContent).toContain('Busca "Caprese" limpa para mostrar Queijos');
    expect(screen.getByTestId("pizza-catalog-list").textContent).toContain("Mussarela");

    // Desliga filtro Queijos para selecionar 4 sabores
    fireEvent.click(screen.getByTestId("pizza-ing-filter-queijos"));
    fireEvent.click(screen.getByTestId("wizard-flavor-add-camarao"));
    fireEvent.click(screen.getByTestId("wizard-flavor-add-mussarela"));
    fireEvent.click(screen.getByTestId("wizard-flavor-add-file"));
    fireEvent.click(screen.getByTestId("wizard-flavor-add-calabresa"));

    scrollSpy.mockClear();
    fireEvent.click(screen.getByTestId("wizard-step1-next-btn"));

    // 4) Scroll-to-top disparado na troca de step + antecipação de economia no Dock do Step 2
    expect(scrollSpy).toHaveBeenCalledWith(0, 0);
    fireEvent.click(await screen.findByTestId("wizard-step2-pair-all-btn"));
    expect(screen.getByTestId("wizard-dock-status").textContent).toContain("ECONOMIA DISPONÍVEL DE R$ 27,10");
    expect(screen.getByTestId("wizard-step2-next-btn").textContent).toContain("Reorganizar e economizar R$ 27,10");

    // 5) Avança direto ao Carrinho e valida botão GPS chamativo
    fireEvent.click(screen.getByTestId("wizard-step-tab-cart"));
    const gpsBtn = await screen.findByTestId("wizard-cart-gps-btn");
    expect(gpsBtn.textContent).toContain("Usar meu GPS para preencher a rua exata");
    expect(gpsBtn.textContent).toContain("Identificamos sua rua automaticamente");

    scrollSpy.mockRestore();
  });

  it("3. PizzasDiscoveryPage nunca exibe 'Localização indisponível' ou 'Distância indisponível' quando a loja tem endereço cadastrado", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "prestador_pizza") {
        return makeChain({
          data: [
            {
              user_id: "store-sem-coords",
              nome_fantasia: "Teste Pizzaria",
              rua: "Av. Iperoig",
              numero: "100",
              bairro: "Centro",
              cidade: "Ubatuba",
              latitude: null,
              longitude: null,
              online: true,
              aceita_entrega: true,
              aceita_retirada: true,
              taxa_entrega: 12,
              aviso_frete_ativo: true,
              tempo_medio_preparo_min: 35,
              permite_meio_a_meio: true,
              tamanhos_ativos: ["grande"],
              multiplicador_broto: 0.65,
              multiplicador_media: 0.85,
              multiplicador_familia: 1.25,
              avaliacao_media: 4.9,
              total_avaliacoes: 24,
            },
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

    const card = await screen.findByTestId("pizza-store-card-store-sem-coords");
    expect(card.textContent).toContain("Av. Iperoig, 100");
    expect(card.textContent).not.toMatch(/localiza[çc][aã]o indispon[ií]vel/i);
    expect(card.textContent).not.toMatch(/dist[aâ]ncia indispon[ií]vel/i);
    expect(screen.getByTestId("pizzas-activate-gps-btn").textContent).toContain("Ative o GPS para ver a distância");
  });

  it("4. PizzaPedidoPage limpa e NUNCA exibe banner vermelho de erro quando payment_status === 'paid' (e simulador PIX HML funciona apenas para Super Admin em HML)", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "pizza_pedidos") {
        return makeChain({
          data: {
            id: "ped-v1395-1",
            tomador_id: "super-admin-1",
            prestador_id: "pizzaria-1",
            modalidade: "entrega",
            endereco_entrega: "Av. Iperoig, 100 — Centro, Ubatuba",
            observacoes: null,
            subtotal: 100,
            taxa_entrega: 12,
            total: 112,
            status: "pending",
            payment_status: "pending",
            payment_method: "pix",
            pix_copy_paste: null,
            mp_payment_id: null,
            delivery_pin: "4829",
            delivery_pin_verified_at: null,
            created_at: new Date().toISOString(),
            pizza_pedido_itens: [],
          },
          error: null,
        });
      }
      if (table === "prestador_pizza") {
        return makeChain({ data: { nome_fantasia: "Teste Pizzaria" }, error: null });
      }
      return makeChain();
    });

    vi.stubEnv("VITE_SUPABASE_URL", "https://xqujubbqcfqxkfczbidq.supabase.co");
    // 1ª chamada: gerar PIX falha -> mostra banner vermelho
    mockInvoke.mockResolvedValueOnce({
      data: { success: false, error: "mp_rejected", message: "Pagamento recusado temporariamente." },
      error: null,
    });
    // 2ª chamada: simular aprovação PIX em HML -> sucesso -> limpa banner imediatamente!
    mockInvoke.mockResolvedValueOnce({
      data: { success: true, simulated: true, payment_status: "paid", status: "confirmed" },
      error: null,
    });

    render(
      <MemoryRouter initialEntries={["/app/pizzas/pedido/ped-v1395-1?pay=pix"]}>
        <Routes>
          <Route path="/app/pizzas/pedido/:id" element={<PizzaPedidoPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const genBtn = await screen.findByTestId("pizza-generate-pix-btn");
    fireEvent.click(genBtn);

    const errBanner = await screen.findByTestId("pedido-error-banner");
    expect(errBanner.textContent).toContain("Pagamento recusado temporariamente.");

    // Agora aprova via simulador HML -> pedido vira pago e o banner vermelho some para sempre
    const simBtn = screen.getByTestId("pizza-hml-simulate-pix-btn");
    fireEvent.click(simBtn);

    await waitFor(() => {
      expect(screen.getByTestId("pizza-payment-status-badge").textContent).toContain("Pago");
    });
    expect(screen.queryByTestId("pedido-error-banner")).toBeNull();
    vi.unstubAllEnvs();
  });

  it("5. Contrato Fail-Closed no payment-gateway: simulate_hml_pizza_pix_approval exige Homologação (xqujubbqcfqxkfczbidq), sandbox e dono do pedido ou Super Admin (403 em Produção)", () => {
    const gatewaySrc = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/functions/payment-gateway/index.ts"),
      "utf8",
    );
    expect(gatewaySrc).toContain('action === "simulate_hml_pizza_pix_approval"');
    expect(gatewaySrc).toContain('action === "simulate_hml_adega_pix_approval"');
    expect(gatewaySrc).toContain('nfseAmbiente !== "homologacao"');
    expect(gatewaySrc).toContain('mpEnv !== "sandbox"');
    expect(gatewaySrc).toContain('"forbidden_in_production"');
    expect(gatewaySrc).toContain('"forbidden_order_owner"');
  });
});
