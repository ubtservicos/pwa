import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const { mockFrom } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: mockFrom,
    rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "pizzaria-owner-hml",
    name: "Teste Pizzaria",
    email: "estabelecimento.pizzas@ubt.com.br",
    role: "usuario",
    status: "active",
    isLoading: false,
  }),
}));

vi.mock("@/lib/establishmentProviderScope", () => ({
  resolveOperationalProviderScope: vi.fn().mockResolvedValue({
    providerUid: "pizzaria-owner-hml",
  }),
}));

import PrestadorPizzaCardapioPage from "@/pages/PrestadorPizzaCardapioPage";
import { FEEDBACK_APP_VERSION, FEEDBACK_SW_VERSION } from "@/lib/feedbackContextTracker";

function makeChain(result: { data: any; error: any } = { data: [], error: null }) {
  const chain: any = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    or: vi.fn(() => chain),
    in: vi.fn(() => chain),
    order: vi.fn(() => chain),
    single: vi.fn(() => Promise.resolve(result)),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    insert: vi.fn(() => chain),
    update: vi.fn(() => chain),
    upsert: vi.fn(() => Promise.resolve(result)),
    delete: vi.fn(() => chain),
    then: (onFulfilled: any, onRejected?: any) =>
      Promise.resolve(result).then(onFulfilled, onRejected),
  };
  return chain;
}

function setupDefaultMocks(spies?: {
  onCatalogInsert?: (payload: any) => void;
  onConfigUpsert?: (payload: any) => void;
  onBordaInsert?: (payload: any) => void;
  onBordaDelete?: () => void;
  onBebidaInsert?: (payload: any) => void;
}) {
  mockFrom.mockImplementation((table: string) => {
    if (table === "pizza_catalogo_itens") {
      const chain = makeChain({
        data: [
          {
            id: "sabor-calabresa",
            prestador_id: null,
            secao: "tradicionais",
            ingrediente_principal: "carnes_embutidos",
            nome: "Calabresa",
            descricao: "Calabresa e cebola",
            ingredientes_tags: ["Calabresa", "Cebola", "Muçarela"],
            preco_sugerido: 58,
            permite_meio_a_meio: true,
            ativo_padrao: true,
            ordem: 10,
          },
          {
            id: "sabor-brigadeiro",
            prestador_id: "pizzaria-owner-hml",
            secao: "doces",
            ingrediente_principal: "doces",
            nome: "Brigadeiro",
            descricao: "Chocolate ao leite e granulado",
            ingredientes_tags: ["Chocolate ao leite"],
            preco_sugerido: 60,
            permite_meio_a_meio: true,
            ativo_padrao: true,
            ordem: 20,
          },
        ],
        error: null,
      });
      chain.insert = vi.fn((payload: any) => {
        spies?.onCatalogInsert?.(payload);
        return makeChain({ data: { id: "new-sabor-id", ...payload }, error: null });
      });
      return chain;
    }
    if (table === "prestador_pizza_cardapio_config") {
      const chain = makeChain({
        data: [
          {
            prestador_id: "pizzaria-owner-hml",
            item_id: "sabor-calabresa",
            preco_venda: 64,
            ativo: true,
            em_estoque: true,
            grupo_cardapio: "Promoção 1",
            categoria_sabor: "Carne & Embutidos",
            permite_meio_a_meio: true,
            em_promocao: true,
            promo_badge: "Promoção 1",
          },
        ],
        error: null,
      });
      chain.upsert = vi.fn((payload: any) => {
        spies?.onConfigUpsert?.(payload);
        return Promise.resolve({ data: payload, error: null });
      });
      return chain;
    }
    if (table === "prestador_pizza_bordas") {
      const chain = makeChain({
        data: [
          {
            id: "borda-1",
            prestador_id: "pizzaria-owner-hml",
            nome: "Borda Catupiry",
            descricao: "Catupiry original",
            ingredientes_tags: ["Catupiry"],
            preco: 12,
            ativo: true,
            ordem_exibicao: 10,
          },
        ],
        error: null,
      });
      chain.insert = vi.fn((payload: any) => {
        spies?.onBordaInsert?.(payload);
        return makeChain({ data: payload, error: null });
      });
      chain.delete = vi.fn(() => {
        spies?.onBordaDelete?.();
        return makeChain({ data: null, error: null });
      });
      return chain;
    }
    if (table === "prestador_pizza_bebidas") {
      const chain = makeChain({
        data: [
          {
            id: "bebida-1",
            prestador_id: "pizzaria-owner-hml",
            nome: "Coca-Cola",
            volume: "2L",
            categoria: "Refrigerante",
            nacionalidade: null,
            preco: 14,
            ativo: true,
            em_estoque: true,
            ordem_exibicao: 10,
          },
          {
            id: "outro-1",
            prestador_id: "pizzaria-owner-hml",
            nome: "Azeite Trufado Sachê",
            volume: "50ml",
            categoria: "Outros",
            nacionalidade: null,
            preco: 8,
            ativo: true,
            em_estoque: true,
            ordem_exibicao: 20,
          },
        ],
        error: null,
      });
      chain.insert = vi.fn((payload: any) => {
        spies?.onBebidaInsert?.(payload);
        return makeChain({ data: payload, error: null });
      });
      return chain;
    }
    return makeChain({ data: null, error: null });
  });
}

describe("v1.51.0 — Redesign UX do Cardápio da Pizzaria & Editores Estruturados", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupDefaultMocks();
  });

  it("1. Renderiza 3 botões (+ Sabor, + Borda, + Bebidas), chips multi-select ON/OFF (sem 'Todos'), chips de ingredientes com ícone, seletor Mostrar (3 densidades) e busca imediatamente antes da lista", async () => {
    render(
      <MemoryRouter>
        <PrestadorPizzaCardapioPage />
      </MemoryRouter>,
    );

    // 4 botões de criação em font-sans limpa + ausência do botão único antigo e do CONCLUIR fixo
    const saborBtn = await screen.findByTestId("pizza-add-sabor-btn");
    const bordaBtn = screen.getByTestId("pizza-add-borda-btn");
    const bebidaBtn = screen.getByTestId("pizza-add-bebida-btn");
    const outrosBtn = screen.getByTestId("pizza-add-outros-btn");
    expect(saborBtn).toHaveTextContent("Sabor");
    expect(bordaBtn).toHaveTextContent("Borda");
    expect(bebidaBtn).toHaveTextContent("Bebidas");
    expect(outrosBtn).toHaveTextContent("Outros");
    expect(saborBtn.className).toContain("font-sans");
    expect(saborBtn.className).not.toContain("font-display");
    expect(screen.getByTestId("pizza-display-mode-label").className).toContain("font-sans");
    expect(screen.queryByTestId("pizza-add-own-item-btn")).toBeNull();
    expect(screen.queryByTestId("pizza-cardapio-concluir-btn")).toBeNull();

    // Chips de tipo: Sabores, Bordas, Bebidas, Outros (sem 'Todos')
    const typeBar = screen.getByTestId("pizza-type-filter-bar");
    expect(typeBar.textContent).not.toContain("Todos");
    expect(screen.getByTestId("pizza-type-chip-sabores")).toBeInTheDocument();
    expect(screen.getByTestId("pizza-type-chip-bordas")).toBeInTheDocument();
    expect(screen.getByTestId("pizza-type-chip-bebidas")).toBeInTheDocument();
    expect(screen.getByTestId("pizza-type-chip-outros")).toBeInTheDocument();

    // Multi-select: ligar Bordas + Outros juntos mostra ambos e oculta Sabores/Bebidas
    fireEvent.click(screen.getByTestId("pizza-type-chip-bordas"));
    fireEvent.click(screen.getByTestId("pizza-type-chip-outros"));
    expect(screen.getByTestId("pizza-menu-card-borda:borda-1")).toBeInTheDocument();
    expect(screen.getByTestId("pizza-menu-card-bebida:outro-1")).toBeInTheDocument();
    expect(screen.queryByTestId("pizza-menu-card-sabor:sabor-calabresa")).toBeNull();

    // Desligar volta a mostrar todos
    fireEvent.click(screen.getByTestId("pizza-type-chip-bordas"));
    fireEvent.click(screen.getByTestId("pizza-type-chip-outros"));
    expect(screen.getByTestId("pizza-menu-card-sabor:sabor-calabresa")).toBeInTheDocument();

    // Chips de ingredientes com ícone + texto
    const calabresaChip = screen.getByTestId("pizza-ing-filter-calabresa");
    expect(calabresaChip.textContent).toContain("🌶️");
    expect(calabresaChip.textContent).toContain("Calabresa");
    fireEvent.click(calabresaChip);
    expect(screen.getByTestId("pizza-menu-card-sabor:sabor-calabresa")).toBeInTheDocument();
    expect(screen.queryByTestId("pizza-menu-card-sabor:sabor-brigadeiro")).toBeNull();
    fireEvent.click(calabresaChip);

    // Seletor Mostrar: Completo -> Resumido (accordion) -> Simples (accordion)
    expect(screen.getByTestId("pizza-card-details-sabor:sabor-calabresa")).toBeInTheDocument();
    expect(screen.getByTestId("pizza-card-badges-sabor:sabor-calabresa")).toBeInTheDocument();
    expect(screen.getByTestId("pizza-item-edit-sabor:sabor-calabresa")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("pizza-display-mode-resumido"));
    expect(screen.queryByTestId("pizza-card-details-sabor:sabor-calabresa")).toBeNull();
    expect(screen.getByTestId("pizza-card-badges-sabor:sabor-calabresa")).toBeInTheDocument();
    // Em Resumido recolhido: apenas ON/OFF + botão accordion (Editar/Duplicar/Excluir ocultos)
    expect(screen.getByTestId("pizza-item-toggle-sabor:sabor-calabresa")).toHaveTextContent("ON");
    expect(screen.getByTestId("pizza-card-expand-sabor:sabor-calabresa")).toBeInTheDocument();
    expect(screen.queryByTestId("pizza-item-edit-sabor:sabor-calabresa")).toBeNull();
    expect(screen.queryByTestId("pizza-item-duplicate-sabor:sabor-calabresa")).toBeNull();
    expect(screen.queryByTestId("pizza-item-delete-sabor:sabor-calabresa")).toBeNull();

    // Expandir accordion inline revela detalhes + Editar/Duplicar/Excluir
    fireEvent.click(screen.getByTestId("pizza-card-expand-sabor:sabor-calabresa"));
    expect(screen.getByTestId("pizza-card-details-sabor:sabor-calabresa")).toBeInTheDocument();
    expect(screen.getByTestId("pizza-item-edit-sabor:sabor-calabresa")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("pizza-display-mode-simples"));
    expect(screen.queryByTestId("pizza-card-details-sabor:sabor-calabresa")).toBeNull();
    expect(screen.queryByTestId("pizza-card-badges-sabor:sabor-calabresa")).toBeNull();
    expect(screen.getByTestId("pizza-card-title-sabor:sabor-calabresa")).toHaveTextContent(
      "Calabresa",
    );
    expect(screen.getByTestId("pizza-item-toggle-sabor:sabor-calabresa")).toHaveTextContent("ON");
    expect(screen.getByTestId("pizza-card-expand-sabor:sabor-calabresa")).toBeInTheDocument();
    expect(screen.queryByTestId("pizza-item-edit-sabor:sabor-calabresa")).toBeNull();

    // Expandir em Card simples revela tudo inline
    fireEvent.click(screen.getByTestId("pizza-card-expand-sabor:sabor-calabresa"));
    expect(screen.getByTestId("pizza-card-details-sabor:sabor-calabresa")).toBeInTheDocument();
    expect(screen.getByTestId("pizza-item-edit-sabor:sabor-calabresa")).toBeInTheDocument();
    expect(screen.getByTestId("pizza-item-duplicate-sabor:sabor-calabresa")).toBeInTheDocument();
    expect(screen.getByTestId("pizza-item-delete-sabor:sabor-calabresa")).toBeInTheDocument();

    // Ordem no DOM: Mostrar -> Busca -> Lista de Cards
    const displayEl = screen.getByTestId("pizza-display-mode-selector");
    const searchEl = screen.getByTestId("pizza-menu-search-container");
    const listEl = screen.getByTestId("pizza-menu-cards-list");
    expect(
      displayEl.compareDocumentPosition(searchEl) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      searchEl.compareDocumentPosition(listEl) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Coluna vertical de ações no card
    const actionsCol = screen.getByTestId("pizza-card-actions-sabor:sabor-calabresa");
    expect(actionsCol.className).toContain("flex-col");
  });

  it("2. Editor Sabor (7 boxes): Promoção 1/2/Vazio, 7 categorias, ingredientes A→Z + custom, descrição editável sem sobrescrever, Meio a Meio, 4 valores, preview e Salvar disabled até alterar", async () => {
    const configUpserts: any[] = [];
    setupDefaultMocks({ onConfigUpsert: (p) => configUpserts.push(p) });

    render(
      <MemoryRouter>
        <PrestadorPizzaCardapioPage />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByTestId("pizza-item-edit-sabor:sabor-calabresa"));
    expect(screen.getByTestId("pizza-structured-modal")).toBeInTheDocument();

    // Salvar inicia DISABLED antes de qualquer alteração
    const saveBtn = screen.getByTestId("pizza-editor-save-btn");
    expect(saveBtn).toBeDisabled();

    // 7 boxes presentes
    expect(screen.getByTestId("pizza-editor-box-promocao")).toBeInTheDocument();
    expect(screen.getByTestId("pizza-editor-box-categoria")).toBeInTheDocument();
    expect(screen.getByTestId("pizza-editor-box-ingredientes")).toBeInTheDocument();
    expect(screen.getByTestId("pizza-editor-box-descricao")).toBeInTheDocument();
    expect(screen.getByTestId("pizza-editor-box-meio-a-meio")).toBeInTheDocument();
    expect(screen.getByTestId("pizza-editor-box-valores")).toBeInTheDocument();
    expect(screen.getByTestId("pizza-editor-box-preview")).toBeInTheDocument();

    // 7 categorias exatas
    for (const cat of [
      "Queijo",
      "Carne & Embutidos",
      "Frango",
      "Frutos do Mar",
      "Vegetariana/Vegana",
      "Vegetais",
      "Doce",
    ]) {
      expect(screen.getByTestId(`pizza-editor-categoria-${cat}`)).toBeInTheDocument();
    }

    // Adicionar ingrediente customizado não listado
    fireEvent.change(screen.getByTestId("pizza-editor-ingrediente-search"), {
      target: { value: "Alcachofra" },
    });
    fireEvent.click(screen.getByTestId("pizza-editor-ingrediente-add-custom"));
    expect(screen.getByTestId("pizza-editor-ing-chip-Alcachofra")).toBeInTheDocument();

    // Editar descrição manualmente não é sobrescrita por outro clique de ingrediente
    fireEvent.change(screen.getByTestId("pizza-editor-descricao-input"), {
      target: { value: "Receita exclusiva da casa" },
    });
    fireEvent.click(screen.getByTestId("pizza-editor-ing-chip-Orégano"));
    expect((screen.getByTestId("pizza-editor-descricao-input") as HTMLTextAreaElement).value).toBe(
      "Receita exclusiva da casa",
    );

    // Alterar Promoção para Promoção 2 e salvar -> Salvar agora habilitado
    fireEvent.click(screen.getByTestId("pizza-editor-promo-Promoção 2"));
    expect(saveBtn).not.toBeDisabled();
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(configUpserts.length).toBeGreaterThanOrEqual(1);
    });
    expect(configUpserts[0]).toMatchObject({
      item_id: "sabor-calabresa",
      grupo_cardapio: "Promoção 2",
      em_promocao: true,
      promo_badge: "Promoção 2",
      descricao_custom: "Receita exclusiva da casa",
    });
  });

  it("3. Editor Borda (4 boxes) + Editor Bebida (3 boxes com Vinhos -> 7 Nacionalidades + Adicionar Nacionalidade)", async () => {
    const bebidaInserts: any[] = [];
    setupDefaultMocks({ onBebidaInsert: (p) => bebidaInserts.push(p) });

    render(
      <MemoryRouter>
        <PrestadorPizzaCardapioPage />
      </MemoryRouter>,
    );

    // Abrir + Borda -> 4 boxes
    fireEvent.click(await screen.findByTestId("pizza-add-borda-btn"));
    expect(screen.getByTestId("pizza-editor-box-ingredientes")).toBeInTheDocument();
    expect(screen.getByTestId("pizza-editor-box-descricao")).toBeInTheDocument();
    expect(screen.getByTestId("pizza-editor-box-valor")).toBeInTheDocument();
    expect(screen.getByTestId("pizza-editor-box-preview")).toBeInTheDocument();
    expect(screen.getByTestId("pizza-editor-save-btn")).toBeDisabled();
    fireEvent.click(screen.getByTestId("pizza-editor-cancel-btn"));

    // Abrir + Bebidas -> selecionar Vinhos -> 7 nacionalidades + Adicionar Nacionalidade
    fireEvent.click(screen.getByTestId("pizza-add-bebida-btn"));
    expect(screen.getByTestId("pizza-editor-box-dados-bebida")).toBeInTheDocument();
    expect(screen.getByTestId("pizza-editor-box-valor")).toBeInTheDocument();
    expect(screen.getByTestId("pizza-editor-box-preview")).toBeInTheDocument();
    expect(screen.queryByTestId("pizza-editor-vinho-nacionalidade-box")).toBeNull();

    fireEvent.click(screen.getByTestId("pizza-editor-bebida-cat-Vinhos"));
    expect(screen.getByTestId("pizza-editor-vinho-nacionalidade-box")).toBeInTheDocument();
    for (const nat of [
      "Brasil",
      "Chile",
      "Argentina",
      "Itália",
      "França",
      "Portugal",
      "Espanha",
    ]) {
      expect(screen.getByTestId(`pizza-editor-vinho-nat-${nat}`)).toBeInTheDocument();
    }

    // Adicionar nacionalidade customizada (Uruguai)
    fireEvent.click(screen.getByTestId("pizza-editor-vinho-add-nacionalidade-btn"));
    fireEvent.change(screen.getByTestId("pizza-editor-vinho-custom-input"), {
      target: { value: "Uruguai" },
    });
    fireEvent.click(screen.getByTestId("pizza-editor-vinho-custom-confirm"));

    fireEvent.change(screen.getByTestId("pizza-editor-nome-input"), {
      target: { value: "Tannat Reserva" },
    });
    fireEvent.change(screen.getByTestId("pizza-editor-volume-input"), {
      target: { value: "750ml" },
    });
    fireEvent.change(screen.getByTestId("pizza-editor-preco-unico"), {
      target: { value: "89,90" },
    });
    expect(screen.getByTestId("pizza-live-preview-card").textContent).toContain("Uruguai");

    fireEvent.click(screen.getByTestId("pizza-editor-save-btn"));
    await waitFor(() => {
      expect(bebidaInserts.length).toBe(1);
    });
    expect(bebidaInserts[0]).toMatchObject({
      nome: "Tannat Reserva",
      volume: "750ml",
      categoria: "Vinhos",
      nacionalidade: "Uruguai",
      preco: 89.9,
    });
  });

  it("4. Duplicar insere nova linha no banco (sem sobrescrever original) e Excluir abre modal Dark Gamer/Bet sem window.confirm", async () => {
    const bordaInserts: any[] = [];
    let bordaDeleted = false;
    setupDefaultMocks({
      onBordaInsert: (p) => bordaInserts.push(p),
      onBordaDelete: () => {
        bordaDeleted = true;
      },
    });

    render(
      <MemoryRouter>
        <PrestadorPizzaCardapioPage />
      </MemoryRouter>,
    );

    // Duplicar borda -> Salvar inicia disabled -> alterar nome -> INSERT nova linha
    fireEvent.click(await screen.findByTestId("pizza-item-duplicate-borda:borda-1"));
    expect(screen.getByTestId("pizza-editor-save-btn")).toBeDisabled();
    fireEvent.change(screen.getByTestId("pizza-editor-nome-input"), {
      target: { value: "Borda Catupiry Especial" },
    });
    expect(screen.getByTestId("pizza-editor-save-btn")).not.toBeDisabled();
    fireEvent.click(screen.getByTestId("pizza-editor-save-btn"));

    await waitFor(() => {
      expect(bordaInserts.length).toBe(1);
    });
    expect(bordaInserts[0]).toMatchObject({
      nome: "Borda Catupiry Especial",
    });

    // Excluir borda -> abre modal de confirmação (zero window.confirm)
    fireEvent.click(screen.getByTestId("pizza-item-delete-borda:borda-1"));
    expect(screen.getByTestId("pizza-delete-confirm-modal")).toBeInTheDocument();
    expect(screen.getByTestId("pizza-delete-confirm-modal").textContent).toContain(
      "Excluir Borda Catupiry?",
    );
    fireEvent.click(screen.getByTestId("pizza-delete-confirm-btn"));

    await waitFor(() => {
      expect(bordaDeleted).toBe(true);
    });

    // Contratos estáticos: zero window.confirm / window.alert + payment-gateway sem computeSplitAmounts/roundCents + SW v84
    const pageSrc = readFileSync(
      resolve(process.cwd(), "src/pages/PrestadorPizzaCardapioPage.tsx"),
      "utf-8",
    );
    expect(pageSrc).not.toContain("window.confirm");
    expect(pageSrc).not.toContain("window.alert");

    const pgSrc = readFileSync(
      resolve(process.cwd(), "supabase/functions/payment-gateway/index.ts"),
      "utf-8",
    );
    expect(pgSrc).not.toContain("computeSplitAmounts(");
    expect(pgSrc).not.toContain("roundCents(");
    expect(pgSrc).toContain("hml_sim_pix_internal_error");

    const swSrc = readFileSync(resolve(process.cwd(), "public/sw.js"), "utf-8");
    const htmlSrc = readFileSync(resolve(process.cwd(), "index.html"), "utf-8");
    expect(swSrc).toContain("ubt-v84-prod-20261216");
    expect(htmlSrc).toContain("sw.js?v=20261216_v84");
    expect(FEEDBACK_APP_VERSION).toBe("v1.51.2");
    expect(FEEDBACK_SW_VERSION).toBe("v84");
  });

  it("5. v1.51.2: Editor Sabor permite múltiplas categorias simultâneas + checkboxes individuais por tamanho (bloqueando Salvar com 0 tamanhos) e Editor + Outros salva em prestador_pizza_bebidas", async () => {
    const configUpserts: any[] = [];
    const bebidaInserts: any[] = [];
    setupDefaultMocks({
      onConfigUpsert: (p) => configUpserts.push(p),
      onBebidaInsert: (p) => bebidaInserts.push(p),
    });

    render(
      <MemoryRouter>
        <PrestadorPizzaCardapioPage />
      </MemoryRouter>,
    );

    // A) Editor Sabor: múltiplas categorias + checkboxes de tamanho
    fireEvent.click(await screen.findByTestId("pizza-item-edit-sabor:sabor-calabresa"));
    fireEvent.click(screen.getByTestId("pizza-editor-categoria-Queijo"));
    fireEvent.click(screen.getByTestId("pizza-editor-categoria-Vegetais"));
    const preview = screen.getByTestId("pizza-live-preview-card");
    expect(preview.textContent).toContain("Carne & Embutidos");
    expect(preview.textContent).toContain("Queijo");
    expect(preview.textContent).toContain("Vegetais");

    // Desmarcar todos os 4 tamanhos -> aviso + Salvar disabled
    fireEvent.click(screen.getByTestId("pizza-editor-size-check-broto"));
    expect(screen.queryByTestId("pizza-editor-preco-broto")).toBeNull();
    fireEvent.click(screen.getByTestId("pizza-editor-size-check-media"));
    fireEvent.click(screen.getByTestId("pizza-editor-size-check-grande"));
    fireEvent.click(screen.getByTestId("pizza-editor-size-check-familia"));
    expect(screen.getByTestId("pizza-editor-no-size-warning")).toBeInTheDocument();
    expect(screen.getByTestId("pizza-editor-save-btn")).toBeDisabled();

    // Remarcar apenas Grande -> Salvar habilita e persiste tamanhos_disponiveis=['grande'] + categorias_sabor múltiplas
    fireEvent.click(screen.getByTestId("pizza-editor-size-check-grande"));
    expect(screen.getByTestId("pizza-editor-save-btn")).not.toBeDisabled();
    fireEvent.click(screen.getByTestId("pizza-editor-save-btn"));

    await waitFor(() => {
      expect(configUpserts.length).toBeGreaterThanOrEqual(1);
    });
    expect(configUpserts[0].tamanhos_disponiveis).toEqual(["grande"]);
    expect(configUpserts[0].categorias_sabor).toEqual(
      expect.arrayContaining(["Carne & Embutidos", "Queijo", "Vegetais"]),
    );

    // B) Editor + Outros (3 boxes)
    fireEvent.click(screen.getByTestId("pizza-add-outros-btn"));
    expect(screen.getByTestId("pizza-editor-box-outros-dados")).toBeInTheDocument();
    expect(screen.getByTestId("pizza-editor-save-btn")).toBeDisabled();
    fireEvent.change(screen.getByTestId("pizza-editor-nome-input"), {
      target: { value: "Bombom Sonho de Valsa" },
    });
    fireEvent.change(screen.getByTestId("pizza-editor-descricao-input"), {
      target: { value: "Unidade" },
    });
    fireEvent.change(screen.getByTestId("pizza-editor-preco-unico"), {
      target: { value: "4,50" },
    });
    fireEvent.click(screen.getByTestId("pizza-editor-save-btn"));

    await waitFor(() => {
      expect(bebidaInserts.length).toBe(1);
    });
    expect(bebidaInserts[0]).toMatchObject({
      nome: "Bombom Sonho de Valsa",
      descricao: "Unidade",
      categoria: "Outros",
      preco: 4.5,
    });
  });
});
