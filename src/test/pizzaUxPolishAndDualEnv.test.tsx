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
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "tomador-v1394" } } }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "tomador-v1394",
    name: "Cliente UBT",
    email: "cliente@ubt.app",
    role: "usuario",
    isLoading: false,
  }),
}));

vi.mock("@/hooks/useCheckoutFeeConfig", () => ({
  useCheckoutFeeConfig: () => ({ creditCardFeePercent: 4.99, loading: false }),
}));

vi.mock("@/components/maps/UBTMap", () => ({
  UBTMap: ({ children }: { children?: React.ReactNode }) => (
    <div data-testid="ubt-map-stub">{children}</div>
  ),
}));

vi.mock("@vis.gl/react-google-maps", () => ({
  AdvancedMarker: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
}));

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

describe("v1.39.4 — Polimento Final UX de Pizzas (Vitrine, Filtro 4 Opções, 7 Chips + 2 Promoções Liga/Desliga, Sem ½, Títulos Full-Width e Dock Ouro/Âmbar)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
    clearPizzaCartForStore();
  });

  it("1. Vitrine (PizzasDiscoveryPage) remove pílula 'Meio a Meio' e equipara peso visual de 'Retirada no balcão' ao lado de 'Entrega · Frete'", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "prestador_pizza") {
        return makeChain({
          data: [
            {
              user_id: "store-v1394",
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
              avaliacao_media: 4.9,
              total_avaliacoes: 24,
            },
          ],
          error: null,
        });
      }
      if (table === "prestador_pizza_cardapio_config") {
        return makeChain({
          data: [
            { prestador_id: "store-v1394", item_id: "mussarela", preco_venda: 44.9, precos_tamanhos: { grande: 44.9 } },
          ],
          error: null,
        });
      }
      if (table === "pizza_catalogo_itens") {
        return makeChain({
          data: [{ id: "mussarela", secao: "tradicionais" }],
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

    const card = await screen.findByTestId("pizza-store-card-store-v1394");
    // 1) Zero pílula "Meio a Meio"
    expect(card.textContent).not.toMatch(/meio a meio/i);

    // 2) "Retirada no balcão" com exatamente o mesmo peso visual de "Entrega · Frete R$ 12,00"
    const deliveryBadge = screen.getByTestId("pizza-store-delivery-badge-store-v1394");
    const pickupBadge = screen.getByTestId("pizza-store-pickup-badge-store-v1394");
    expect(deliveryBadge.textContent).toContain("Entrega");
    expect(deliveryBadge.textContent).toContain("12,00");
    expect(pickupBadge.textContent).toContain("Retirada no balcão");
    expect(pickupBadge.className).toBe(deliveryBadge.className);
    expect(pickupBadge.className).toContain("text-[#00E676]");
    expect(pickupBadge.className).toContain("font-bold");
  });

  it("2. Step 1: Botão Filtro ordena A–Z / Z–A / + Baratas / + Caras, 7 chips sem 'Todos' com toggle Liga/Desliga, 2 Promoções grid-cols-2 abaixo dos chips, zero botão ½, título full-width e Dock de Ação Ouro/Âmbar sem flutuar", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "prestador_pizza") {
        return makeChain({
          data: {
            user_id: "pizzaria-v1394",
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
            { item_id: "mussarela", preco_venda: 44.9, grupo_cardapio: "Promoção 1", em_promocao: true, foto_url: null, ativo: true, em_estoque: true },
            { item_id: "frango", preco_venda: 54.9, grupo_cardapio: "Promoção 2", em_promocao: true, foto_url: null, ativo: true, em_estoque: true },
            { item_id: "camarao", preco_venda: 84.0, grupo_cardapio: "Frutos do Mar", em_promocao: false, foto_url: null, ativo: true, em_estoque: true },
            { item_id: "brigadeiro", preco_venda: 52.0, grupo_cardapio: "Doces", em_promocao: false, foto_url: null, ativo: true, em_estoque: true },
          ],
          error: null,
        });
      }
      if (table === "pizza_catalogo_itens") {
        return makeChain({
          data: [
            { id: "mussarela", secao: "tradicionais", ingrediente_principal: "queijos", nome: "Mussarela", descricao: "Queijo mussarela", ingredientes_tags: ["queijo"], permite_meio_a_meio: true, ordem: 1 },
            { id: "frango", secao: "tradicionais", ingrediente_principal: "frango", nome: "Frango com Catupiry", descricao: "Frango desfiado e catupiry", ingredientes_tags: ["frango"], permite_meio_a_meio: true, ordem: 2 },
            { id: "camarao", secao: "especiais", ingrediente_principal: "frutos_do_mar", nome: "Camarão Especial", descricao: "Camarão rosa e catupiry", ingredientes_tags: ["camarao"], permite_meio_a_meio: true, ordem: 3 },
            { id: "brigadeiro", secao: "doces", ingrediente_principal: "doces", nome: "Brigadeiro", descricao: "Chocolate e granulado", ingredientes_tags: ["chocolate"], permite_meio_a_meio: true, ordem: 4 },
          ],
          error: null,
        });
      }
      return makeChain();
    });

    render(
      <MemoryRouter initialEntries={["/app/pizzas/pizzaria-v1394"]}>
        <Routes>
          <Route path="/app/pizzas/:prestadorId" element={<PizzaCatalogPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const listEl = await screen.findByTestId("pizza-catalog-list");
    const getTitles = () =>
      Array.from(screen.getByTestId("pizza-catalog-list").querySelectorAll("h3")).map(
        (h) => h.textContent,
      );

    // 1) Sublinha no header exibe Frete + Título Step 1 é full-width (w-full)
    expect(screen.getByTestId("pizza-store-header-subline").textContent).toContain("Frete R$ 12,00");
    expect(screen.getByTestId("wizard-step-title").className).toContain("w-full");

    // 2) Zero chip "Todos" e exatamente 7 chips de sabores
    const chipsRow = screen.getByTestId("pizza-flavor-chips-row");
    const chipButtons = Array.from(chipsRow.querySelectorAll("button"));
    expect(chipButtons.map((b) => b.textContent?.trim())).toEqual([
      "Frango",
      "Calabresa",
      "Queijos",
      "Bacon",
      "Frutos do Mar",
      "Vegetariana",
      "Doces",
    ]);
    expect(chipsRow.textContent).not.toContain("Todos");

    // 3) Somente 2 Promoções em grid-cols-2 ABAIXO dos chips de sabores
    const promoGrid = screen.getByTestId("pizza-promo-grid");
    expect(promoGrid.className).toContain("grid-cols-2");
    expect(
      chipsRow.compareDocumentPosition(promoGrid) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // 4) Zero botão ½ nos cards do Step 1
    expect(screen.queryByTestId("pizza-select-flavor-mussarela")).toBeNull();
    expect(listEl.textContent).not.toContain("½");

    // 5) Botão Filtro abre popover com 4 ordenações: A–Z, Z–A, + Baratas, + Caras
    expect(getTitles()).toEqual([
      "Brigadeiro",
      "Camarão Especial",
      "Frango com Catupiry",
      "Mussarela",
    ]);

    fireEvent.click(screen.getByTestId("pizza-filter-menu-btn"));
    expect(screen.getByTestId("pizza-filter-popover")).toBeTruthy();
    fireEvent.click(screen.getByTestId("pizza-sort-alfabetica_desc"));
    expect(getTitles()).toEqual([
      "Mussarela",
      "Frango com Catupiry",
      "Camarão Especial",
      "Brigadeiro",
    ]);

    fireEvent.click(screen.getByTestId("pizza-filter-menu-btn"));
    fireEvent.click(screen.getByTestId("pizza-sort-preco_asc"));
    expect(getTitles()).toEqual([
      "Mussarela",
      "Brigadeiro",
      "Frango com Catupiry",
      "Camarão Especial",
    ]);

    fireEvent.click(screen.getByTestId("pizza-filter-menu-btn"));
    fireEvent.click(screen.getByTestId("pizza-sort-preco_desc"));
    expect(getTitles()).toEqual([
      "Camarão Especial",
      "Frango com Catupiry",
      "Brigadeiro",
      "Mussarela",
    ]);

    // 6) Toggle Liga/Desliga nos chips de sabor
    const frangoChip = screen.getByTestId("pizza-ing-filter-frango");
    fireEvent.click(frangoChip);
    expect(getTitles()).toEqual(["Frango com Catupiry"]);
    fireEvent.click(frangoChip); // Desliga!
    expect(getTitles()).toHaveLength(4);

    // 7) Toggle Liga/Desliga nas 2 Promoções (bg-amber-400 text-zinc-950 quando ativo)
    const promo1Btn = screen.getByTestId("pizza-group-tab-Promoção 1");
    fireEvent.click(promo1Btn);
    expect(promo1Btn.className).toContain("bg-amber-400");
    expect(promo1Btn.className).toContain("text-zinc-950");
    expect(getTitles()).toEqual(["Mussarela"]);
    fireEvent.click(promo1Btn); // Desliga!
    expect(getTitles()).toHaveLength(4);

    // 8) Dock de Ação separado (shrink-0, NÃO fixed) com botão principal em Ouro/Âmbar
    fireEvent.click(screen.getByTestId("wizard-flavor-add-mussarela"));
    const dock = await screen.findByTestId("wizard-action-dock");
    expect(dock.className).toContain("shrink-0");
    expect(dock.className).not.toContain("fixed");
    expect(dock.className).toContain("border-amber-500/45");

    const nextBtn = screen.getByTestId("wizard-step1-next-btn");
    expect(nextBtn.className).toContain("bg-amber-400");
    expect(nextBtn.className).toContain("text-zinc-950");

    // Avança Step 2 -> valida título full-width e botão ouro/âmbar também no Step 2
    fireEvent.click(nextBtn);
    expect((await screen.findByTestId("wizard-step-title")).className).toContain("w-full");
    expect(screen.getByTestId("wizard-step2-next-btn").className).toContain("bg-amber-400");
  });

  it("3. Auditoria de segurança: migrations pendentes para Produção são 100% DDL/RLS puras (zero seed Teste Pizzaria)", () => {
    const m1 = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/20261209040000_pizza_menu_promo_groups_and_delivery_pin.sql"),
      "utf8",
    );
    const m2 = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/20261210010000_pizza_bordas_bebidas_and_rating_hml.sql"),
      "utf8",
    );
    for (const sql of [m1, m2]) {
      expect(sql).not.toMatch(/Teste Pizzaria/i);
      expect(sql).not.toMatch(/estabelecimento\.pizzas@ubt/i);
      expect(sql).not.toMatch(/4a0cdf65-4cd5-4aa5-a631-920ea828f886/i);
    }
  });
});
