import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  upsert: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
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
    storage: { from: () => ({ getPublicUrl: (u: string) => ({ data: { publicUrl: u } }) }) },
    channel: () => ({ on: () => ({ subscribe: () => ({}) }) }),
    removeChannel: vi.fn(),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "prov-1" } } }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "prov-1",
    name: "Ambulante Teste",
    email: "amb@ubt.app",
    role: "prestador",
    isLoading: false,
  }),
}));

vi.mock("@/lib/geoService", () => ({
  reverseGeocode: vi.fn().mockResolvedValue("Praia Grande, Ubatuba - SP"),
}));

vi.mock("@/components/UBTMap", () => ({
  default: ({ children }: any) => <div data-testid="ubt-map-stub">{children}</div>,
  isValidLatLng: () => true,
}));

vi.mock("@vis.gl/react-google-maps", () => ({
  AdvancedMarker: ({ children }: any) => <div>{children}</div>,
}));

import AmbulantesDiscoveryPage from "@/pages/AmbulantesDiscoveryPage";
import AmbulantesCatalogoPage from "@/pages/AmbulantesCatalogoPage";
import AmbulanteCatalogPage from "@/pages/AmbulanteCatalogPage";
import { AmbulantePedidoProvider } from "@/contexts/AmbulantePedidoContext";
import {
  buildAmbulanteMenuTree,
  formatHierarchicalOrderItemLabel,
  splitCategoryTitleAndSubtitle,
  type RawMenuTreeNode,
  type RawProviderMenuConfig,
} from "@/lib/ambulanteMenuTree";

function buildChain(result: { data?: any; error?: any } = {}) {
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
    update: (...args: any[]) => {
      mocks.update(...args);
      return chain;
    },
    upsert: (...args: any[]) => {
      mocks.upsert(...args);
      return promise;
    },
    single: () => promise,
    maybeSingle: () => promise,
    then: (resolve: any, reject: any) => promise.then(resolve, reject),
  };
  return chain;
}

const SAMPLE_TREE_NODES: RawMenuTreeNode[] = [
  {
    id: "n-acai",
    prestador_id: null,
    parent_id: null,
    categoria_slug: "acai",
    nivel: 1,
    slug: "acai",
    nome: "Açaí",
    subtitulo: "Tamanhos e complementos montados na hora",
    tipo_selecao: "categoria",
    preco_sugerido: 0,
    ordem: 10,
    ativo_padrao: true,
  },
  {
    id: "n-acai-tam",
    prestador_id: null,
    parent_id: "n-acai",
    categoria_slug: "acai",
    nivel: 2,
    slug: "tamanho",
    nome: "Tamanho",
    subtitulo: "Escolha 1 tamanho",
    tipo_selecao: "grupo_unico",
    preco_sugerido: 0,
    ordem: 10,
    ativo_padrao: true,
  },
  {
    id: "n-acai-tam-p",
    prestador_id: null,
    parent_id: "n-acai-tam",
    categoria_slug: "acai",
    nivel: 3,
    slug: "pequeno",
    nome: "Pequeno",
    subtitulo: "300 ml",
    tipo_selecao: "opcao",
    preco_sugerido: 16,
    ordem: 10,
    ativo_padrao: true,
  },
  {
    id: "n-acai-tam-m",
    prestador_id: null,
    parent_id: "n-acai-tam",
    categoria_slug: "acai",
    nivel: 3,
    slug: "medio",
    nome: "Médio",
    subtitulo: "500 ml",
    tipo_selecao: "opcao",
    preco_sugerido: 22,
    ordem: 20,
    ativo_padrao: true,
  },
  {
    id: "n-acai-comp",
    prestador_id: null,
    parent_id: "n-acai",
    categoria_slug: "acai",
    nivel: 2,
    slug: "complementos",
    nome: "Complementos",
    subtitulo: "Selecione quantos desejar",
    tipo_selecao: "grupo_multiplo",
    preco_sugerido: 0,
    ordem: 20,
    ativo_padrao: true,
  },
  {
    id: "n-acai-comp-ban",
    prestador_id: null,
    parent_id: "n-acai-comp",
    categoria_slug: "acai",
    nivel: 3,
    slug: "banana",
    nome: "Banana",
    subtitulo: null,
    tipo_selecao: "opcao",
    preco_sugerido: 2,
    ordem: 10,
    ativo_padrao: true,
  },
  {
    id: "n-acai-comp-mor",
    prestador_id: null,
    parent_id: "n-acai-comp",
    categoria_slug: "acai",
    nivel: 3,
    slug: "morango",
    nome: "Morango",
    subtitulo: null,
    tipo_selecao: "opcao",
    preco_sugerido: 3,
    ordem: 20,
    ativo_padrao: true,
  },
  {
    id: "n-itens-praia",
    prestador_id: null,
    parent_id: null,
    categoria_slug: "itens-de-praia",
    nivel: 1,
    slug: "itens-de-praia",
    nome: "Itens de Praia (Cadeiras, Mesas, Guarda-sóis)",
    subtitulo: null,
    tipo_selecao: "categoria",
    preco_sugerido: 0,
    ordem: 40,
    ativo_padrao: true,
  },
];

describe("v1.23.0 — Ambulantes Coluna Única + Tipografia Sans-Serif + Itens de Praia Limpo + Árvore Hierárquica 3 Níveis", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("1. AmbulantesDiscoveryPage usa coluna única (grid-cols-1), tipografia sans-serif (sem font-display) e 'Itens de Praia' com subtítulo 'Cadeiras, Mesas, Guarda-sóis' sem parênteses", async () => {
    expect(splitCategoryTitleAndSubtitle("Itens de Praia (Cadeiras, Mesas, Guarda-sóis)")).toEqual({
      title: "Itens de Praia",
      subtitle: "Cadeiras, Mesas, Guarda-sóis",
    });

    mocks.from.mockImplementation((table: string) => {
      if (table === "ambulante_menu_tree") {
        return buildChain({
          data: [
            {
              id: "cat-ip",
              prestador_id: null,
              categoria_slug: "itens-de-praia",
              slug: "itens-de-praia",
              nome: "Itens de Praia (Cadeiras, Mesas, Guarda-sóis)",
              subtitulo: null,
              ordem: 40,
              ativo_padrao: true,
            },
            {
              id: "cat-acai",
              prestador_id: null,
              categoria_slug: "acai",
              slug: "acai",
              nome: "Açaí",
              subtitulo: "Tamanhos e complementos montados na hora",
              ordem: 10,
              ativo_padrao: true,
            },
          ],
        });
      }
      return buildChain({ data: [] });
    });

    render(
      <MemoryRouter initialEntries={["/app/ambulantes"]}>
        <AmbulantesDiscoveryPage />
      </MemoryRouter>,
    );

    const grid = await screen.findByTestId("ambulantes-categories-grid");
    expect(grid.className).toContain("grid-cols-1");
    expect(grid.className).not.toContain("grid-cols-2");

    const titleEl = screen.getByTestId("ambulante-category-title-itens-de-praia");
    const subtitleEl = screen.getByTestId("ambulante-category-subtitle-itens-de-praia");

    expect(titleEl).toHaveTextContent("Itens de Praia");
    expect(titleEl.textContent).not.toContain("(");
    expect(titleEl.className).toContain("font-sans");
    expect(titleEl.className).not.toContain("font-display");

    expect(subtitleEl).toHaveTextContent("Cadeiras, Mesas, Guarda-sóis");
    expect(subtitleEl.textContent).not.toContain("(");
  });

  it("2. AmbulantesCatalogoPage (Prestador) expõe Toggle Ativo/Inativo, Editar e Adicionar em todos os 3 níveis (Categoria, Sub-categoria e Sub-sub-categoria)", async () => {
    mocks.from.mockImplementation((table: string) => {
      if (table === "ambulante_menu_tree") {
        return buildChain({ data: SAMPLE_TREE_NODES });
      }
      if (table === "prestador_ambulante_menu_config") {
        return buildChain({ data: [] });
      }
      return buildChain({ data: [] });
    });

    // Nível 1: raiz com + Nova Categoria, Editar e Toggle na categoria
    const { unmount } = render(
      <MemoryRouter initialEntries={["/app/prestador/ambulantes/cardapio"]}>
        <AmbulantesCatalogoPage />
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("menu-add-category-btn")).toBeInTheDocument();
    expect(screen.getByTestId("menu-edit-n-acai")).toBeInTheDocument();
    expect(screen.getByTestId("menu-toggle-n-acai")).toBeInTheDocument();

    // Toggle Nível 1 persiste em prestador_ambulante_menu_config
    fireEvent.click(screen.getByTestId("menu-toggle-n-acai"));
    await waitFor(() => {
      expect(mocks.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          prestador_id: "prov-1",
          node_id: "n-acai",
          ativo: false,
        }),
        { onConflict: "prestador_id,node_id" },
      );
    });
    unmount();

    // Níveis 2 & 3: dentro da categoria Açaí
    mocks.upsert.mockClear();
    mocks.insert.mockClear();
    render(
      <MemoryRouter initialEntries={["/app/prestador/ambulantes/cardapio/acai"]}>
        <Routes>
          <Route
            path="/app/prestador/ambulantes/cardapio/:categoriaSlug"
            element={<AmbulantesCatalogoPage />}
          />
        </Routes>
      </MemoryRouter>,
    );

    // Controles Nível 2 (Sub-categoria Tamanho) e Nível 3 (Opção Pequeno)
    expect(await screen.findByTestId("menu-add-subcategory-btn")).toBeInTheDocument();
    expect(screen.getByTestId("menu-edit-n-acai-tam")).toBeInTheDocument();
    expect(screen.getByTestId("menu-toggle-n-acai-tam")).toBeInTheDocument();
    expect(screen.getByTestId("menu-add-option-n-acai-tam")).toBeInTheDocument();

    expect(screen.getByTestId("menu-edit-n-acai-tam-p")).toBeInTheDocument();
    expect(screen.getByTestId("menu-toggle-n-acai-tam-p")).toBeInTheDocument();

    // Editar Nível 3 via modal (grava em prestador_ambulante_menu_config)
    fireEvent.click(screen.getByTestId("menu-edit-n-acai-tam-p"));
    expect(await screen.findByTestId("menu-node-modal")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("menu-modal-nome-input"), {
      target: { value: "Copo 300ml Especial" },
    });
    fireEvent.change(screen.getByTestId("menu-modal-preco-input"), {
      target: { value: "18,50" },
    });
    fireEvent.click(screen.getByTestId("menu-modal-save-btn"));

    await waitFor(() => {
      expect(mocks.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          prestador_id: "prov-1",
          node_id: "n-acai-tam-p",
          nome_custom: "Copo 300ml Especial",
          preco_venda: 18.5,
        }),
        { onConflict: "prestador_id,node_id" },
      );
    });

    // Adicionar nova Opção Nível 3 em Complementos (insere em ambulante_menu_tree)
    fireEvent.click(screen.getByTestId("menu-add-option-n-acai-comp"));
    expect(await screen.findByTestId("menu-node-modal")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("menu-modal-nome-input"), {
      target: { value: "Paçoca" },
    });
    fireEvent.change(screen.getByTestId("menu-modal-preco-input"), {
      target: { value: "2,00" },
    });
    fireEvent.click(screen.getByTestId("menu-modal-save-btn"));

    await waitFor(() => {
      expect(mocks.insert).toHaveBeenCalledWith(
        expect.objectContaining({
          prestador_id: "prov-1",
          parent_id: "n-acai-comp",
          categoria_slug: "acai",
          nivel: 3,
          nome: "Paçoca",
          preco_sugerido: 2,
        }),
      );
    });
  });

  it("3. Árvore hierárquica propaga ocultação em cascata para filhos quando pai está inativo e reflete na vitrine do Tomador + contrato SQL com 53 nós canônicos", async () => {
    // Quando 'Complementos' está inativo e 'Morango' não aparece no Tomador
    const configs: RawProviderMenuConfig[] = [
      { prestador_id: "prov-1", node_id: "n-acai-comp-mor", ativo: false },
      { prestador_id: "prov-1", node_id: "n-itens-praia", ativo: false },
    ];
    const activeOnly = buildAmbulanteMenuTree(SAMPLE_TREE_NODES, configs, {
      providerId: "prov-1",
      onlyEffectiveActive: true,
    });
    expect(activeOnly.map((c) => c.slug)).toEqual(["acai"]);
    const compGroup = activeOnly[0].children.find((c) => c.slug === "complementos")!;
    expect(compGroup.children.map((o) => o.slug)).toEqual(["banana"]);

    // Cascata: desativar Açaí (nível 1) marca effectiveActive=false nos filhos nível 2 e 3
    const cascadeTree = buildAmbulanteMenuTree(
      SAMPLE_TREE_NODES,
      [{ prestador_id: "prov-1", node_id: "n-acai", ativo: false }],
      { providerId: "prov-1", onlyEffectiveActive: false },
    );
    const acaiNode = cascadeTree.find((c) => c.slug === "acai")!;
    expect(acaiNode.effectiveActive).toBe(false);
    expect(acaiNode.children[0].effectiveActive).toBe(false);
    expect(acaiNode.children[0].children[0].effectiveActive).toBe(false);

    // Rótulo completo para item do pedido
    expect(formatHierarchicalOrderItemLabel("Açaí", "Médio", ["Banana", "Sucrilhos"])).toBe(
      "Açaí · Médio (+ Banana, Sucrilhos)",
    );

    // Vitrine do Tomador (AmbulanteCatalogPage) mostra apenas opções ativas e oculta Morango
    mocks.from.mockImplementation((table: string) => {
      if (table === "ambulante_sessions") {
        return buildChain({
          data: { id: "prov-1", prestador_id: "prov-1", is_online: true, modalidade: "both", delivery_fee: 0 },
        });
      }
      if (table === "prestador_ambulante") {
        return buildChain({
          data: { user_id: "prov-1", nome_comercial: "Açaí Praia Grande", kyc_status: "approved", delivery_fee: 0 },
        });
      }
      if (table === "ambulante_menu_tree") {
        return buildChain({ data: SAMPLE_TREE_NODES });
      }
      if (table === "prestador_ambulante_menu_config") {
        return buildChain({ data: configs });
      }
      return buildChain({ data: [] });
    });

    render(
      <MemoryRouter initialEntries={["/app/ambulantes/prov-1"]}>
        <AmbulantePedidoProvider>
          <Routes>
            <Route path="/app/ambulantes/:sessionId" element={<AmbulanteCatalogPage />} />
          </Routes>
        </AmbulantePedidoProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("customer-tree-cat-acai")).toBeInTheDocument();
    expect(screen.getByTestId("customer-tree-opt-banana")).toBeInTheDocument();
    expect(screen.queryByTestId("customer-tree-opt-morango")).not.toBeInTheDocument();
    expect(screen.queryByTestId("customer-tree-cat-itens-de-praia")).not.toBeInTheDocument();

    // Contrato SQL: 53 nós canônicos exatos (8 L1 + 35 L2 + 10 L3) na migration
    const sql = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261205000000_ambulantes_hierarchical_menu_tree.sql",
      ),
      "utf8",
    );
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.ambulante_menu_tree");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.prestador_ambulante_menu_config");
    expect(sql).toContain("Cadeiras, Mesas, Guarda-sóis");
    expect(sql).toContain("NOTIFY pgrst, 'reload schema'");

    const upsertCalls = sql.match(/_upsert_canonical_ambulante_menu_node\(/g) || [];
    // 1 definição + 1 drop + 53 chamadas = 55 ocorrências
    expect(upsertCalls.length).toBe(55);
  });
});
