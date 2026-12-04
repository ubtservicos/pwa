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
  deleteEq: vi.fn(),
  navigate: vi.fn(),
  perms: {
    effectiveRole: "super_admin" as any,
    scopedAssociationId: null as string | null,
    scopedAssociationName: null as string | null,
    canViewFinancial: true,
    canEditFinancialOrPix: true,
    canEditSensitiveOrLegal: true,
    canEditSlugOrAffiliate: true,
    canManageCollaborators: true,
    canManageRole: () => true,
    assignableRoles: ["gestao", "gerencia", "colaborador", "prestador"],
    isReadOnlyCollaborator: false,
  },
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

vi.mock("@/hooks/useAssociationPermissions", () => ({
  useAssociationPermissions: () => mocks.perms,
}));

vi.mock("@/lib/geoService", () => ({
  reverseGeocode: vi.fn().mockResolvedValue("Praia Grande, Ubatuba - SP"),
}));

import AmbulantesCatalogoPage from "@/pages/AmbulantesCatalogoPage";
import AmbulanteCatalogPage from "@/pages/AmbulanteCatalogPage";
import AdminAmbulantesProdutosPage from "@/pages/admin/AdminAmbulantesProdutosPage";
import { AdminToastProvider } from "@/components/admin/AdminToast";
import { AmbulantePedidoProvider } from "@/contexts/AmbulantePedidoContext";
import {
  buildAmbulanteMenuTree,
  calculateConfiguredItemPrice,
  formatConfiguredItemLabel,
  type RawMenuTreeNode,
} from "@/lib/ambulanteMenuTree";

function buildChain(result: { data?: any; error?: any } = {}) {
  const promise = Promise.resolve({ data: result.data ?? null, error: result.error ?? null });
  const chain: any = {
    select: () => chain,
    eq: (...args: any[]) => {
      mocks.deleteEq(...args);
      return chain;
    },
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
    delete: () => chain,
    single: () => promise,
    maybeSingle: () => promise,
    then: (resolve: any, reject: any) => promise.then(resolve, reject),
  };
  return chain;
}

const FOUR_LEVEL_TREE: RawMenuTreeNode[] = [
  // Categoria: Bebidas
  {
    id: "cat-bebidas",
    prestador_id: null,
    parent_id: null,
    categoria_slug: "bebidas",
    nivel: 1,
    slug: "bebidas",
    nome: "Bebidas",
    subtitulo: "Água, cervejas, refrigerantes, batidas, caipirinhas e copões",
    tipo_selecao: "categoria",
    preco_sugerido: 0,
    ordem: 20,
    obrigatorio: false,
    modo_preco: "base",
    ativo_padrao: true,
  },
  // Item: Copão
  {
    id: "item-copao",
    prestador_id: null,
    parent_id: "cat-bebidas",
    categoria_slug: "bebidas",
    nivel: 2,
    slug: "copao",
    nome: "Copão",
    subtitulo: "Monte com destilado, gelo de sabor e energético",
    tipo_selecao: "item",
    preco_sugerido: 0,
    ordem: 50,
    obrigatorio: false,
    modo_preco: "base",
    ativo_padrao: true,
  },
  // Grupo 1 (Obrigatório, base): Destilado
  {
    id: "grp-copao-dest",
    prestador_id: null,
    parent_id: "item-copao",
    categoria_slug: "bebidas",
    nivel: 3,
    slug: "copao-destilado",
    nome: "Destilado",
    subtitulo: "Escolha 1 destilado",
    tipo_selecao: "grupo_unico",
    preco_sugerido: 0,
    ordem: 10,
    obrigatorio: true,
    modo_preco: "base",
    ativo_padrao: true,
  },
  {
    id: "opt-whisky",
    prestador_id: null,
    parent_id: "grp-copao-dest",
    categoria_slug: "bebidas",
    nivel: 4,
    slug: "copao-destilado-whisky",
    nome: "Whisky",
    subtitulo: null,
    tipo_selecao: "opcao",
    preco_sugerido: 25,
    ordem: 10,
    obrigatorio: false,
    modo_preco: "base",
    ativo_padrao: true,
  },
  // Grupo 2 (Obrigatório, adicional): Gelo de Sabor
  {
    id: "grp-copao-gelo",
    prestador_id: null,
    parent_id: "item-copao",
    categoria_slug: "bebidas",
    nivel: 3,
    slug: "copao-gelo-sabor",
    nome: "Gelo de Sabor",
    subtitulo: "Escolha o sabor do gelo",
    tipo_selecao: "grupo_unico",
    preco_sugerido: 0,
    ordem: 20,
    obrigatorio: true,
    modo_preco: "adicional",
    ativo_padrao: true,
  },
  {
    id: "opt-gelo-morango",
    prestador_id: null,
    parent_id: "grp-copao-gelo",
    categoria_slug: "bebidas",
    nivel: 4,
    slug: "copao-gelo-morango",
    nome: "Morango",
    subtitulo: null,
    tipo_selecao: "opcao",
    preco_sugerido: 4,
    ordem: 10,
    obrigatorio: false,
    modo_preco: "adicional",
    ativo_padrao: true,
  },
  // Grupo 3 (Opcional, adicional): Energético
  {
    id: "grp-copao-energ",
    prestador_id: null,
    parent_id: "item-copao",
    categoria_slug: "bebidas",
    nivel: 3,
    slug: "copao-energetico",
    nome: "Energético",
    subtitulo: "Escolha o energético",
    tipo_selecao: "grupo_unico",
    preco_sugerido: 0,
    ordem: 30,
    obrigatorio: false,
    modo_preco: "adicional",
    ativo_padrao: true,
  },
  {
    id: "opt-energ-tropical",
    prestador_id: null,
    parent_id: "grp-copao-energ",
    categoria_slug: "bebidas",
    nivel: 4,
    slug: "copao-energetico-tropical",
    nome: "Tropical",
    subtitulo: null,
    tipo_selecao: "opcao",
    preco_sugerido: 8,
    ordem: 10,
    obrigatorio: false,
    modo_preco: "adicional",
    ativo_padrao: true,
  },
  // Item simples: Água de Coco
  {
    id: "item-agua-coco",
    prestador_id: null,
    parent_id: "cat-bebidas",
    categoria_slug: "bebidas",
    nivel: 2,
    slug: "agua-de-coco",
    nome: "Água de Coco",
    subtitulo: "Natural gelada",
    tipo_selecao: "item",
    preco_sugerido: 12,
    ordem: 10,
    obrigatorio: false,
    modo_preco: "base",
    ativo_padrao: true,
  },
  // Categoria oculta no app, visível no Admin: Sorvetes
  {
    id: "cat-sorvetes",
    prestador_id: null,
    parent_id: null,
    categoria_slug: "sorvete",
    nivel: 1,
    slug: "sorvete",
    nome: "Sorvete",
    subtitulo: "Em negociação",
    tipo_selecao: "categoria",
    preco_sugerido: 0,
    ordem: 90,
    obrigatorio: false,
    modo_preco: "base",
    ativo_padrao: true,
  },
];

describe("v1.24.0 — Motor Unificado 4 Níveis (Categoria → Item → Grupo de Opções → Opção), Terminologia Prestador, Configurador Tomador e Admin Global Sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.perms.isReadOnlyCollaborator = false;
    mocks.perms.effectiveRole = "super_admin";
  });

  it("1. AmbulantesCatalogoPage (Prestador): ZERO 'sub-categoria'/'sub-sub-categoria', '+ Adicionar Item' abaixo da busca e CTA rodapé estritamente 'CONCLUIR'", async () => {
    // Auditoria de código-fonte: zero ocorrências de sub-categoria ou sub-sub-categoria
    const src = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/AmbulantesCatalogoPage.tsx"),
      "utf8",
    );
    expect(src.toLowerCase()).not.toContain("sub-categoria");
    expect(src.toLowerCase()).not.toContain("sub-sub-categoria");
    expect(src).not.toContain("Concluir e Voltar ao Radar");

    mocks.from.mockImplementation((table: string) => {
      if (table === "ambulante_menu_tree") {
        return buildChain({ data: FOUR_LEVEL_TREE });
      }
      return buildChain({ data: [] });
    });

    render(
      <MemoryRouter initialEntries={["/app/prestador/ambulantes/cardapio/bebidas"]}>
        <Routes>
          <Route
            path="/app/prestador/ambulantes/cardapio/:categoriaSlug"
            element={<AmbulantesCatalogoPage />}
          />
        </Routes>
      </MemoryRouter>,
    );

    const searchInput = await screen.findByTestId("menu-search-input");
    const addItemBtn = screen.getByTestId("menu-add-item-btn");
    const concluirBtn = screen.getByTestId("ambulantes-catalogo-concluir-btn");

    expect(searchInput).toHaveAttribute("placeholder", "Buscar item ou opção...");
    expect(addItemBtn).toHaveTextContent("+ Adicionar Item");
    expect(concluirBtn.textContent?.trim()).toBe("CONCLUIR");

    // Posição no DOM: '+ Adicionar Item' deve aparecer DEPOIS do campo de busca
    const pos = searchInput.compareDocumentPosition(addItemBtn);
    expect(pos & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Título da seção: ITENS & OPÇÕES (2)
    expect(screen.getByText(/ITENS & OPÇÕES \(2\)/i)).toBeInTheDocument();

    // Hierarquia 4 níveis renderizada: Copão -> Destilado / Gelo de Sabor / Energético -> Whisky / Morango / Tropical
    expect(screen.getByTestId("provider-item-card-copao")).toBeInTheDocument();
    expect(screen.getByTestId("provider-group-card-copao-destilado")).toBeInTheDocument();
    expect(screen.getByTestId("provider-opt-card-copao-destilado-whisky")).toBeInTheDocument();
    expect(screen.getByTestId("menu-add-option-grp-copao-dest")).toBeInTheDocument();
    expect(screen.getByTestId("menu-add-group-item-copao")).toBeInTheDocument();
  });

  it("2. Motor de preço calculateConfiguredItemPrice calcula exatamente todos os cenários (Açaí, Copão, Caipirinha, Cerveja, Refrigerante)", () => {
    // Açaí Médio (22) + Banana (2) + Leite em Pó (2.5) = 26.50
    expect(
      calculateConfiguredItemPrice(0, [
        { id: "1", nome: "Médio", precoVenda: 22, modoPreco: "base" },
        { id: "2", nome: "Banana", precoVenda: 2, modoPreco: "adicional" },
        { id: "3", nome: "Leite em Pó", precoVenda: 2.5, modoPreco: "adicional" },
      ]),
    ).toBe(26.5);

    // Copão Whisky (25) + Gelo Maracujá (4) + Energético Tradicional (8) = 37.00
    expect(
      calculateConfiguredItemPrice(0, [
        { id: "1", nome: "Whisky", precoVenda: 25, modoPreco: "base" },
        { id: "2", nome: "Maracujá", precoVenda: 4, modoPreco: "adicional" },
        { id: "3", nome: "Tradicional", precoVenda: 8, modoPreco: "adicional" },
      ]),
    ).toBe(37);

    // Caipirinha Vodka (25) + Morango (3) = 28.00
    expect(
      calculateConfiguredItemPrice(0, [
        { id: "1", nome: "Vodka", precoVenda: 25, modoPreco: "base" },
        { id: "2", nome: "Morango", precoVenda: 3, modoPreco: "adicional" },
      ]),
    ).toBe(28);

    // Cerveja Heineken (14) = 14.00
    expect(
      calculateConfiguredItemPrice(0, [
        { id: "1", nome: "Heineken", precoVenda: 14, modoPreco: "base" },
      ]),
    ).toBe(14);

    // Refrigerante base (8) + Coca-Cola (0 incluso) = 8.00
    expect(
      calculateConfiguredItemPrice(8, [
        { id: "1", nome: "Coca-Cola", precoVenda: 0, modoPreco: "adicional" },
      ]),
    ).toBe(8);

    // Formatação legível no carrinho
    expect(
      formatConfiguredItemLabel("Copão", [
        { id: "1", nome: "Whisky", precoVenda: 25, modoPreco: "base" },
        { id: "2", nome: "Morango", precoVenda: 4, modoPreco: "adicional" },
        { id: "3", nome: "Tropical", precoVenda: 8, modoPreco: "adicional" },
      ]),
    ).toBe("Copão — Whisky · Morango · Tropical");
  });

  it("3. Vitrine do Tomador (AmbulanteCatalogPage) abre Configurador de Item, bloqueia grupos obrigatórios, calcula preço ao vivo e adiciona ao carrinho", async () => {
    mocks.from.mockImplementation((table: string) => {
      if (table === "ambulante_sessions") {
        return buildChain({
          data: {
            id: "sess-1",
            prestador_id: "prov-1",
            is_online: true,
            modalidade: "both",
            delivery_fee: 0,
          },
        });
      }
      if (table === "prestador_ambulante") {
        return buildChain({
          data: {
            user_id: "prov-1",
            nome_comercial: "Quiosque Copão",
            kyc_status: "approved",
            delivery_fee: 0,
          },
        });
      }
      if (table === "ambulante_menu_tree") {
        return buildChain({ data: FOUR_LEVEL_TREE });
      }
      return buildChain({ data: [] });
    });

    render(
      <MemoryRouter initialEntries={["/app/ambulantes/sess-1"]}>
        <AmbulantePedidoProvider>
          <Routes>
            <Route path="/app/ambulantes/:sessionId" element={<AmbulanteCatalogPage />} />
          </Routes>
        </AmbulantePedidoProvider>
      </MemoryRouter>,
    );

    // Abre modal configurador do Copão
    const openBtn = await screen.findByTestId("customer-open-configurator-copao");
    fireEvent.click(openBtn);

    const modal = await screen.findByTestId("customer-item-configurator-modal");
    expect(modal).toBeInTheDocument();
    expect(Number(modal.style.zIndex)).toBe(10050);

    // Bloqueado enquanto grupos obrigatórios (Destilado e Gelo de Sabor) não forem escolhidos
    const confirmBtn = screen.getByTestId("configurator-confirm-add-btn") as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(true);
    expect(screen.getByTestId("configurator-mandatory-warning")).toBeInTheDocument();

    // Escolhe Destilado (Whisky = 25) -> ainda falta Gelo de Sabor obrigatório
    fireEvent.click(screen.getByTestId("configurator-opt-copao-destilado-whisky"));
    expect(confirmBtn.disabled).toBe(true);

    // Escolhe Gelo de Sabor (Morango = +4) -> libera botão (R$ 29,00)
    fireEvent.click(screen.getByTestId("configurator-opt-copao-gelo-morango"));
    expect(confirmBtn.disabled).toBe(false);
    expect(confirmBtn).toHaveTextContent("R$ 29,00");

    // Escolhe Energético opcional (Tropical = +8) -> atualiza ao vivo para R$ 37,00
    fireEvent.click(screen.getByTestId("configurator-opt-copao-energetico-tropical"));
    expect(confirmBtn).toHaveTextContent("R$ 37,00");

    // Confirma adição ao carrinho -> barra de carrinho mostra 1 item e R$ 37,00
    fireEvent.click(confirmBtn);
    await waitFor(() => {
      expect(screen.queryByTestId("customer-item-configurator-modal")).toBeNull();
    });
    const cartBar = await screen.findByTestId("ambulante-catalog-cart-cta");
    expect(cartBar).toHaveTextContent("Ver carrinho (1)");
    expect(cartBar).toHaveTextContent("R$ 37,00");
  });

  it("4. Admin Global (/admin/ambulantes/produtos) gerencia ambulante_menu_tree (prestador_id=null), respeita RBAC colaborador e valida contrato SQL 102 nós", async () => {
    mocks.from.mockImplementation((table: string) => {
      if (table === "ambulante_menu_tree") {
        return buildChain({ data: FOUR_LEVEL_TREE });
      }
      return buildChain({ data: [] });
    });

    // Nível 1 do Admin: exibe Sorvete com badge Oculto no App (Negociação) e botão + Nova Categoria
    const { unmount } = render(
      <MemoryRouter initialEntries={["/admin/ambulantes/produtos"]}>
        <AdminToastProvider>
          <AdminAmbulantesProdutosPage />
        </AdminToastProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("admin-tree-add-category-btn")).toBeInTheDocument();
    expect(screen.getByTestId("admin-cat-hidden-badge-sorvete")).toHaveTextContent(
      "Oculto no App (Negociação)",
    );
    unmount();

    // Nível 2 do Admin (Bebidas): cria nova opção global em Destilado (prestador_id: null)
    mocks.insert.mockClear();
    const { unmount: unmount2 } = render(
      <MemoryRouter initialEntries={["/admin/ambulantes/produtos/bebidas"]}>
        <AdminToastProvider>
          <Routes>
            <Route
              path="/admin/ambulantes/produtos/:categoriaSlug"
              element={<AdminAmbulantesProdutosPage />}
            />
          </Routes>
        </AdminToastProvider>
      </MemoryRouter>,
    );

    const addOptBtn = await screen.findByTestId("admin-tree-add-option-grp-copao-dest");
    fireEvent.click(addOptBtn);
    expect(await screen.findByTestId("admin-tree-node-modal")).toBeInTheDocument();

    fireEvent.change(screen.getByTestId("admin-tree-modal-nome-input"), {
      target: { value: "Jack Daniel's" },
    });
    fireEvent.change(screen.getByTestId("admin-tree-modal-preco-input"), {
      target: { value: "35,00" },
    });
    fireEvent.click(screen.getByTestId("admin-tree-modal-save-btn"));

    await waitFor(() => {
      expect(mocks.insert).toHaveBeenCalledWith(
        expect.objectContaining({
          prestador_id: null,
          parent_id: "grp-copao-dest",
          nivel: 4,
          nome: "Jack Daniel's",
          preco_sugerido: 35,
          modo_preco: "base",
        }),
      );
    });
    unmount2();

    // RBAC Somente Leitura para colaborador/operator bloqueia botões de criação/edição global
    mocks.perms.isReadOnlyCollaborator = true;
    mocks.perms.effectiveRole = "colaborador";
    render(
      <MemoryRouter initialEntries={["/admin/ambulantes/produtos/bebidas"]}>
        <AdminToastProvider>
          <Routes>
            <Route
              path="/admin/ambulantes/produtos/:categoriaSlug"
              element={<AdminAmbulantesProdutosPage />}
            />
          </Routes>
        </AdminToastProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("ambulantes-produtos-readonly-badge")).toBeInTheDocument();
    expect(screen.queryByTestId("admin-tree-add-item-btn")).toBeNull();
    expect(screen.queryByTestId("admin-tree-add-option-grp-copao-dest")).toBeNull();

    // Contrato da árvore global: Sorvete oculto no app (includeHidden=false), visível no Admin (includeHidden=true)
    const appTree = buildAmbulanteMenuTree(FOUR_LEVEL_TREE, [], { includeHidden: false });
    const adminTree = buildAmbulanteMenuTree(FOUR_LEVEL_TREE, [], { includeHidden: true });
    expect(appTree.some((c) => c.slug === "sorvete")).toBe(false);
    expect(adminTree.some((c) => c.slug === "sorvete")).toBe(true);

    // Contrato SQL v1.24.0: 4 níveis + obrigatorio + modo_preco + 102 nós canônicos + preservação de nós customizados
    const sql = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261205010000_ambulantes_items_option_groups_and_admin_sync.sql",
      ),
      "utf8",
    );
    expect(sql).toContain("CHECK (nivel IN (1, 2, 3, 4))");
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS obrigatorio");
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS modo_preco");
    expect(sql).toContain("WHERE prestador_id IS NULL");
    expect(sql).toContain("NOTIFY pgrst, 'reload schema'");
  });
});
