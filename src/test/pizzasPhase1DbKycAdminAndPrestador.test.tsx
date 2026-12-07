import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

import {
  calculatePizzaHalfAndHalfPrice,
  filterAndSortPizzas,
  type PizzaCatalogItem,
} from "@/lib/pizzasCatalog";
import { getKycWizardSteps } from "@/components/kyc/ProviderKycWizardModal";
import {
  ASSOCIATION_CATEGORIES,
  normalizeAssociationCategory,
  getAssociationCategoryRoute,
} from "@/lib/accessControl";
import { PIZZAS_NAV_ITEMS } from "@/layouts/AdminLayout";
import AdminPizzasProdutosPage from "@/pages/admin/AdminPizzasProdutosPage";
import PrestadorPizzaCardapioPage from "@/pages/PrestadorPizzaCardapioPage";
import PrestadorPizzaOnlinePage from "@/pages/PrestadorPizzaOnlinePage";

const mockNavigate = vi.fn();
const mockFrom = vi.fn();
const mockRpc = vi.fn();
const mockDeleteCalls: Array<{ table: string; col?: string; val?: any }> = [];

let mockAccessCtx: any = {
  user_id: "admin-1",
  global_role: "super_admin",
  has_admin_access: true,
  is_super_admin: true,
  is_admin: true,
  is_operator: false,
  memberships: [],
};

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({
    context: mockAccessCtx,
    loading: false,
    error: null,
    refresh: vi.fn(),
  }),
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "pizza-prov-1",
    name: "Pizzaria Forno Ubatuba",
    email: "forno@ubt.app",
    role: "prestador",
    isLoading: false,
  }),
}));

function makeChain(table: string, result: { data?: any; error?: any } = { data: [], error: null }) {
  let isDelete = false;
  const ch: any = {
    select: vi.fn(() => ch),
    eq: vi.fn((col: string, val: any) => {
      if (isDelete) mockDeleteCalls.push({ table, col, val });
      return ch;
    }),
    in: vi.fn(() => ch),
    or: vi.fn(() => ch),
    order: vi.fn(() => ch),
    limit: vi.fn(() => ch),
    insert: vi.fn(() => ch),
    update: vi.fn(() => ch),
    upsert: vi.fn(() => Promise.resolve({ data: result.data, error: null })),
    delete: vi.fn(() => {
      isDelete = true;
      return ch;
    }),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    single: vi.fn(() => Promise.resolve(result)),
    then: (resolve: any) => Promise.resolve(result).then(resolve),
  };
  return ch;
}

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (table: string) => mockFrom(table),
    rpc: (...args: any[]) => mockRpc(...args),
  },
}));

describe("v1.29.0 — Release 1 Vertical Pizzas: Regras Meio a Meio, Filtros, Seed SQL, KYC 7 etapas, Admin Produtos e App Prestador Pizzaria", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDeleteCalls.length = 0;
    mockAccessCtx = {
      user_id: "admin-1",
      global_role: "super_admin",
      has_admin_access: true,
      is_super_admin: true,
      is_admin: true,
      is_operator: false,
      memberships: [],
    };
  });

  it("1. calculatePizzaHalfAndHalfPrice aplica estritamente o MAIOR valor + borda + multiplicador de tamanho e filterAndSortPizzas cobre Preço, Ingrediente Principal e Ordem Alfabética", () => {
    // Grande (1.0): Calabresa (56) + Camarão (84) + Borda Catupiry (12) = 96
    const res1 = calculatePizzaHalfAndHalfPrice(56, 84, 1.0, 12);
    expect(res1.finalPrice).toBe(96);
    expect(res1.winningHalf).toBe(2);
    expect(res1.sabor1Scaled).toBe(56);
    expect(res1.sabor2Scaled).toBe(84);

    // Família (1.25): Filé Mignon (80 * 1.25 = 100) + Muçarela (54 * 1.25 = 67.5) + sem borda = 100
    const res2 = calculatePizzaHalfAndHalfPrice(80, 54, 1.25, 0);
    expect(res2.finalPrice).toBe(100);
    expect(res2.winningHalf).toBe(1);

    // Metades iguais em Broto (0.65): 60 * 0.65 = 39 + borda 10 = 49
    const res3 = calculatePizzaHalfAndHalfPrice(60, 60, 0.65, 10);
    expect(res3.finalPrice).toBe(49);
    expect(res3.winningHalf).toBe("equal");

    const sample: PizzaCatalogItem[] = [
      {
        id: "1",
        secao: "especiais",
        ingrediente_principal: "frutos_do_mar",
        nome: "Camarão com Catupiry",
        descricao: "Camarões refogados no alho e catupiry",
        ingredientes_tags: ["camarao", "catupiry"],
        preco_sugerido: 84,
        permite_meio_a_meio: true,
        ativo_padrao: true,
        ordem: 1,
      },
      {
        id: "2",
        secao: "tradicionais",
        ingrediente_principal: "carnes_embutidos",
        nome: "Calabresa",
        descricao: "Linguiça calabresa e cebola roxa",
        ingredientes_tags: ["calabresa", "cebola"],
        preco_sugerido: 56,
        permite_meio_a_meio: true,
        ativo_padrao: true,
        ordem: 2,
      },
      {
        id: "3",
        secao: "tradicionais",
        ingrediente_principal: "queijos",
        nome: "Alho e Óleo",
        descricao: "Muçarela e alho dourado",
        ingredientes_tags: ["mussarela", "alho"],
        preco_sugerido: 54,
        permite_meio_a_meio: true,
        ativo_padrao: true,
        ordem: 3,
      },
    ];

    expect(filterAndSortPizzas(sample, { sortMode: "alfabetica" }).map((i) => i.nome)).toEqual([
      "Alho e Óleo",
      "Calabresa",
      "Camarão com Catupiry",
    ]);

    expect(filterAndSortPizzas(sample, { sortMode: "preco_asc" }).map((i) => i.nome)).toEqual([
      "Alho e Óleo",
      "Calabresa",
      "Camarão com Catupiry",
    ]);

    expect(filterAndSortPizzas(sample, { sortMode: "preco_desc" }).map((i) => i.nome)).toEqual([
      "Camarão com Catupiry",
      "Calabresa",
      "Alho e Óleo",
    ]);

    expect(
      filterAndSortPizzas(sample, { ingredientePrincipal: "frutos_do_mar" }).map((i) => i.nome),
    ).toEqual(["Camarão com Catupiry"]);

    expect(filterAndSortPizzas(sample, { search: "cebola" }).map((i) => i.nome)).toEqual([
      "Calabresa",
    ]);
  });

  it("2. AdminPizzasProdutosPage exibe Preço Sugerido e Média dos Prestadores lado a lado, permite CRUD global e respeita Modo Somente Leitura", async () => {
    mockRpc.mockImplementation((fnName: string) => {
      if (fnName === "admin_list_pizza_catalog_with_avg") {
        return Promise.resolve({
          data: [
            {
              id: "pizza-calabresa",
              secao: "tradicionais",
              ingrediente_principal: "carnes_embutidos",
              nome: "Calabresa",
              descricao: "Calabresa e cebola",
              ingredientes_tags: ["calabresa", "cebola"],
              preco_sugerido: 56.0,
              permite_meio_a_meio: true,
              ativo_padrao: true,
              ordem: 10,
              media_preco_prestadores: 62.0,
              total_prestadores_ativos: 2,
            },
            {
              id: "pizza-borda",
              secao: "bordas",
              ingrediente_principal: "bordas_adicionais",
              nome: "Borda de Catupiry",
              descricao: "Catupiry original",
              ingredientes_tags: ["catupiry"],
              preco_sugerido: 12.0,
              permite_meio_a_meio: false,
              ativo_padrao: true,
              ordem: 20,
              media_preco_prestadores: null,
              total_prestadores_ativos: 0,
            },
          ],
          error: null,
        });
      }
      return Promise.resolve({ data: [], error: null });
    });
    mockFrom.mockImplementation((table: string) => makeChain(table));

    const { unmount } = render(
      <MemoryRouter>
        <AdminPizzasProdutosPage />
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("admin-pizza-row-pizza-calabresa")).toBeTruthy();
    expect(screen.getByTestId("admin-pizza-suggested-pizza-calabresa").textContent).toContain("R$ 56,00");
    expect(screen.getByTestId("admin-pizza-avg-pizza-calabresa").textContent).toContain("R$ 62,00");
    expect(screen.getByTestId("admin-pizza-avg-pizza-calabresa").textContent).toContain("2 pizzarias");
    expect(screen.getByTestId("admin-pizza-avg-pizza-borda").textContent).toContain("Sem média ainda");

    // Cria novo item global via modal (zero window.confirm)
    fireEvent.click(screen.getByTestId("admin-pizzas-add-btn"));
    fireEvent.change(screen.getByTestId("admin-pizza-form-nome"), {
      target: { value: "Caiçara do Chef" },
    });
    fireEvent.click(screen.getByTestId("admin-pizza-form-submit"));
    await waitFor(() => {
      expect(mockFrom).toHaveBeenCalledWith("pizza_catalogo_itens");
    });
    unmount();

    // Modo Somente Leitura para colaborador
    mockAccessCtx = {
      user_id: "colab-1",
      global_role: "usuario",
      has_admin_access: true,
      is_super_admin: false,
      is_admin: false,
      is_operator: false,
      memberships: [
        {
          membership_id: "m1",
          associacao_id: "a1",
          associacao_nome: "Associação Pizzarias",
          categoria: "pizzas",
          role: "colaborador",
        },
      ],
    };

    render(
      <MemoryRouter>
        <AdminPizzasProdutosPage />
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("admin-pizzas-readonly-badge")).toBeTruthy();
    expect(screen.queryByTestId("admin-pizzas-add-btn")).toBeNull();
  });

  it("3. PrestadorPizzaCardapioPage exibe preço sugerido discreto, permite reset individual (modal Dark Gamer/Bet sem window.confirm) e CTA CONCLUIR em z-[1600]", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "pizza_catalogo_itens") {
        return makeChain(table, {
          data: [
            {
              id: "pizza-calabresa",
              prestador_id: null,
              secao: "tradicionais",
              ingrediente_principal: "carnes_embutidos",
              nome: "Calabresa",
              descricao: "Calabresa e cebola",
              preco_sugerido: 56.0,
              permite_meio_a_meio: true,
              ativo_padrao: true,
              ordem: 10,
            },
          ],
          error: null,
        });
      }
      if (table === "prestador_pizza_cardapio_config") {
        return makeChain(table, {
          data: [
            {
              prestador_id: "pizza-prov-1",
              item_id: "pizza-calabresa",
              preco_venda: 64.0,
              ativo: true,
              em_estoque: true,
            },
          ],
          error: null,
        });
      }
      return makeChain(table);
    });

    render(
      <MemoryRouter>
        <PrestadorPizzaCardapioPage />
      </MemoryRouter>,
    );

    const suggestedEl = await screen.findByTestId("pizza-suggested-price-pizza-calabresa");
    expect(suggestedEl.textContent).toContain("Sugerido: R$ 56,00");
    expect(suggestedEl.className).toContain("text-zinc-500");

    // Resetar Cardápio Padrão via modal (zero window.confirm)
    fireEvent.click(screen.getByTestId("pizza-reset-menu-btn"));
    expect(screen.getByTestId("pizza-reset-modal")).toBeTruthy();
    fireEvent.click(screen.getByTestId("pizza-confirm-reset-btn"));

    await waitFor(() => {
      expect(mockDeleteCalls).toContainEqual({
        table: "prestador_pizza_cardapio_config",
        col: "prestador_id",
        val: "pizza-prov-1",
      });
      expect(mockDeleteCalls).toContainEqual({
        table: "pizza_catalogo_itens",
        col: "prestador_id",
        val: "pizza-prov-1",
      });
    });

    const cardapioSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/PrestadorPizzaCardapioPage.tsx"),
      "utf8",
    );
    expect(cardapioSrc).not.toContain("window.confirm");
    expect(cardapioSrc).toContain("z-[1600]");
    expect(screen.getByTestId("pizza-cardapio-concluir-btn")).toBeTruthy();
  });

  it("4. PrestadorPizzaOnlinePage exibe Entrega/Retirada, regras Meio a Meio, pedido ativo Meio a Meio e botão Chamar Mototaxista UBT para Entrega", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "prestador_pizza") {
        return makeChain(table, {
          data: {
            nome_fantasia: "Pizzaria Forno Ubatuba",
            rua: "Av. Leovigildo",
            numero: "200",
            bairro: "Itaguá",
            cidade: "Ubatuba",
            latitude: -23.45,
            longitude: -45.06,
            online: true,
            aceita_entrega: true,
            aceita_retirada: true,
            taxa_entrega: 9.0,
            aviso_frete_ativo: true,
            tempo_medio_preparo_min: 45,
            permite_meio_a_meio: true,
            tamanhos_ativos: ["broto", "media", "grande", "familia"],
          },
          error: null,
        });
      }
      if (table === "pizza_pedidos") {
        return makeChain(table, {
          data: [
            {
              id: "ped-pizza-1",
              modalidade: "entrega",
              endereco_entrega: "Rua Guarani, 50 — Itaguá",
              delivery_lat: -23.451,
              delivery_lng: -45.061,
              subtotal: 96,
              taxa_entrega: 9,
              total: 105,
              status: "confirmed",
              payment_status: "paid",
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
                  subtotal: 96,
                },
              ],
            },
          ],
          error: null,
        });
      }
      return makeChain(table);
    });

    render(
      <MemoryRouter>
        <PrestadorPizzaOnlinePage />
      </MemoryRouter>,
    );

    const orderCard = await screen.findByTestId("pizza-order-card-ped-pizza-1");
    expect(orderCard.textContent).toContain("½ Calabresa + ½ Camarão com Catupiry");
    expect(orderCard.textContent).toContain("Borda de Catupiry");

    fireEvent.click(screen.getByTestId("pizza-order-call-mototaxi-ped-pizza-1"));
    expect(mockNavigate).toHaveBeenCalledWith(
      "/app/mototaxi?modo=entrega",
      expect.objectContaining({
        state: expect.objectContaining({
          modo: "entrega",
          source: "pizzas",
          pizzaPedidoId: "ped-pizza-1",
        }),
      }),
    );
  });

  it("5. Contrato SQL v1.29.0, KYC 7 etapas, RBAC/Admin Pizzas e invariante Release 1 (pizzas ainda não ativa no AppHome público)", () => {
    const sqlSrc = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261205070000_pizzas_vertical_catalog_orders_and_seed.sql",
      ),
      "utf8",
    );

    expect(sqlSrc).toContain("CREATE TABLE IF NOT EXISTS public.prestador_pizza");
    expect(sqlSrc).toContain("CREATE TABLE IF NOT EXISTS public.pizza_catalogo_itens");
    expect(sqlSrc).toContain("CREATE TABLE IF NOT EXISTS public.prestador_pizza_cardapio_config");
    expect(sqlSrc).toContain("CREATE OR REPLACE FUNCTION public.admin_list_pizza_catalog_with_avg()");
    expect(sqlSrc).toContain("CREATE TABLE IF NOT EXISTS public.pizza_pedidos");
    expect(sqlSrc).toContain("CREATE TABLE IF NOT EXISTS public.pizza_pedido_itens");
    expect(sqlSrc).toContain("chk_pizza_meio_a_meio_maior_valor");
    expect(sqlSrc).toContain("GREATEST(sabor_1_preco, COALESCE(sabor_2_preco, 0)) + borda_preco");
    expect(sqlSrc).toContain("sync_provider_category_membership(NEW.user_id, 'pizzas', NULL)");
    expect(sqlSrc).toContain("NOTIFY pgrst, 'reload schema'");

    // KYC PF em 5 etapas (sem Documentos do Local e sem Logística/Bairros) e PJ institucional em 7 etapas
    expect(getKycWizardSteps("pizzas")).toHaveLength(5);
    expect(getKycWizardSteps("pizzas", { isEstablishmentAccount: true })).toHaveLength(7);

    // RBAC & Admin
    expect(ASSOCIATION_CATEGORIES).toContain("pizzas");
    expect(normalizeAssociationCategory("pizzaria")).toBe("pizzas");
    expect(getAssociationCategoryRoute("pizzas")).toBe("/admin/pizzas/dashboard");
    expect(PIZZAS_NAV_ITEMS.map((i) => i.path)).toEqual([
      "/admin/pizzas/dashboard",
      "/admin/pizzas/produtos",
      "/admin/pizzas/colaboradores",
    ]);

    // Desde v1.29.1 (Release 2), Pizzas está oficialmente ativa no App público do Tomador
    const appHomeSrc = fs.readFileSync(path.resolve(process.cwd(), "src/pages/AppHome.tsx"), "utf8");
    expect(appHomeSrc).toContain('to: "/app/pizzas"');
  });
});
