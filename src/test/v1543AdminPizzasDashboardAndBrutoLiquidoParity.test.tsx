import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const { mockFrom, mockRpc, mockUseActivePlatformSplit } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
  mockUseActivePlatformSplit: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: mockFrom,
    rpc: mockRpc,
    storage: {
      from: vi.fn(() => ({
        createSignedUrl: vi.fn().mockResolvedValue({ data: { signedUrl: "https://example.test/danfse.pdf" }, error: null }),
      })),
    },
  },
}));

vi.mock("@/hooks/useActivePlatformSplit", () => ({
  useActivePlatformSplit: mockUseActivePlatformSplit,
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "founder-uid",
    name: "Fundador UBT",
    email: "fepasantander@gmail.com",
    role: "super_admin",
    status: "active",
    isLoading: false,
  }),
}));

vi.mock("@/hooks/useAccessContext", () => ({
  clearAccessContextCache: vi.fn(),
  useAccessContext: () => ({
    context: {
      user_id: "founder-uid",
      email: "fepasantander@gmail.com",
      global_role: "super_admin",
      estabelecimento_memberships: [],
      association_memberships: [],
    },
    loading: false,
    refetch: vi.fn(),
  }),
}));

vi.mock("@/hooks/useAssociationPermissions", () => ({
  useAssociationPermissions: () => ({
    isReadOnlyCollaborator: false,
    canManage: true,
    loading: false,
  }),
}));

vi.mock("@/components/admin/AdminVerticalActivationToggle", () => ({
  AdminVerticalActivationToggle: ({ verticalKey }: { verticalKey: string }) => (
    <div data-testid={`mock-vertical-toggle-${verticalKey}`}>Toggle {verticalKey}</div>
  ),
}));

vi.mock("@/lib/establishmentProviderScope", () => ({
  resolveOperationalProviderScope: vi.fn().mockResolvedValue({
    providerUid: "pizzaria-owner-uid",
  }),
}));

import AdminPizzasDashboardPage from "@/pages/admin/AdminPizzasDashboardPage";
import AdminPizzasEquipePage from "@/pages/admin/AdminPizzasEquipePage";
import AdminPizzasProdutosPage from "@/pages/admin/AdminPizzasProdutosPage";
import PrestadorPizzaCardapioPage from "@/pages/PrestadorPizzaCardapioPage";
import EstabelecimentoGerenciarPage from "@/pages/estabelecimento/EstabelecimentoGerenciarPage";
import { FEEDBACK_APP_VERSION, FEEDBACK_SW_VERSION } from "@/lib/feedbackContextTracker";

function makeChain(result: { data: any; error: any } = { data: [], error: null }) {
  const chain: any = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    or: vi.fn(() => chain),
    is: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    single: vi.fn(() => Promise.resolve(result)),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    then: (onFulfilled: any, onRejected?: any) =>
      Promise.resolve(result).then(onFulfilled, onRejected),
  };
  return chain;
}

const DEFAULT_SPLIT = {
  ubtTotalFeePercent: 17.5,
  partnerPercent: 82.5,
  ubtProfitPercent: 14.88,
  premioTrabalhadorPercent: 0.75,
  premioConsumidorPercent: 0.75,
  godparentTomadorPercent: 0.37,
  godparentPrestadorPercent: 0.37,
  associacaoPercent: 0.38,
  loading: false,
};

describe("v1.54.3 — Admin Pizzas Dashboard, Equipe & Valor Bruto/Líquido Parity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseActivePlatformSplit.mockReturnValue(DEFAULT_SPLIT);
  });

  it("1. AdminPizzasDashboardPage: KPIs, Top 10, Bottom 10 (com 0 vendas), Dias/Horários e blindagem RBAC super_admin fail-closed", async () => {
    const nowIso = new Date().toISOString();
    mockFrom.mockImplementation((table: string) => {
      if (table === "pizza_pedidos") {
        return makeChain({
          data: [
            {
              id: "ord-1",
              prestador_id: "pizzaria-1",
              subtotal: 100,
              taxa_entrega: 10,
              total: 110,
              status: "completed",
              payment_status: "paid",
              payment_method: "pix",
              modalidade: "entrega",
              taxa_ubt_pct_aplicada: 17.5,
              taxa_ubt_valor: 17.5,
              created_at: nowIso,
            },
            {
              id: "ord-2",
              prestador_id: "pizzaria-1",
              subtotal: 80,
              taxa_entrega: 0,
              total: 80,
              status: "preparing",
              payment_status: "paid",
              payment_method: "credit_card",
              modalidade: "retirada",
              taxa_ubt_pct_aplicada: 17.5,
              taxa_ubt_valor: 14,
              created_at: nowIso,
            },
          ],
          error: null,
        });
      }
      if (table === "pizza_pedido_itens") {
        return makeChain({
          data: [
            {
              id: "oi-1",
              pedido_id: "ord-1",
              tipo_item: "pizza",
              tamanho: "grande",
              is_meio_a_meio: false,
              sabor_1_id: "cat-calabresa",
              sabor_1_nome: "Calabresa",
              sabor_1_preco: 88,
              sabor_2_id: null,
              sabor_2_nome: null,
              sabor_2_preco: null,
              borda_id: "borda-1",
              borda_nome: "Catupiry",
              borda_preco: 12,
              quantidade: 1,
              preco_unitario: 100,
              subtotal: 100,
            },
            {
              id: "oi-2",
              pedido_id: "ord-2",
              tipo_item: "pizza",
              tamanho: "broto",
              is_meio_a_meio: true,
              sabor_1_id: "cat-calabresa",
              sabor_1_nome: "Calabresa",
              sabor_1_preco: 40,
              sabor_2_id: "cat-margherita",
              sabor_2_nome: "Margherita",
              sabor_2_preco: 40,
              borda_id: null,
              borda_nome: null,
              borda_preco: 0,
              quantidade: 2,
              preco_unitario: 40,
              subtotal: 80,
            },
          ],
          error: null,
        });
      }
      if (table === "prestador_pizza") {
        return makeChain({
          data: [
            { id: "pp-1", nome_fantasia: "Teste Pizzaria", ativo: true, online: true },
            { id: "pp-2", nome_fantasia: "Forno Caiçara", ativo: true, online: false },
          ],
          error: null,
        });
      }
      if (table === "pizza_catalogo_itens") {
        return makeChain({
          data: [
            { id: "cat-calabresa", nome: "Calabresa", secao: "tradicionais", ativo_padrao: true },
            { id: "cat-margherita", nome: "Margherita", secao: "tradicionais", ativo_padrao: true },
            { id: "cat-escarola", nome: "Escarola Especial", secao: "vegetarianas", ativo_padrao: true },
          ],
          error: null,
        });
      }
      if (table === "prestador_pizza_bordas") {
        return makeChain({ data: [{ id: "borda-1", nome: "Catupiry", ativo: true }], error: null });
      }
      if (table === "prestador_pizza_bebidas") {
        return makeChain({
          data: [{ id: "beb-1", nome: "Guaraná 2L", categoria: "Refrigerante", ativo: true }],
          error: null,
        });
      }
      return makeChain({ data: [], error: null });
    });

    // 1A: Non-super_admin (ex.: associacao_lider) NÃO pode ver Fatia Financeira UBT
    const { unmount } = render(
      <MemoryRouter>
        <AdminPizzasDashboardPage
          accessContextOverride={{
            user_id: "assoc-1",
            email: "lider@pizzarias.org",
            global_role: "associacao_lider",
            estabelecimento_memberships: [],
            association_memberships: [],
          } as any}
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("admin-pizzas-kpi-gmv")).toHaveTextContent("R$ 190,00");
    });

    expect(screen.getByTestId("admin-pizzas-kpi-orders")).toHaveTextContent("2");
    // Repasse líquido: (100 - 17.5 + 10) + (80 - 14 + 0) = 92.5 + 66 = 158,50
    expect(screen.getByTestId("admin-pizzas-kpi-partner-payout")).toHaveTextContent("R$ 158,50");
    expect(screen.getByTestId("admin-pizzas-kpi-freight")).toHaveTextContent("R$ 10,00");
    expect(screen.getByTestId("admin-pizzas-kpi-stores")).toHaveTextContent("1 / 2");
    expect(screen.queryByTestId("admin-pizzas-ubt-finance-section")).not.toBeInTheDocument();

    // Top 10 & Bottom 10 (Escarola Especial com 0 un. e oportunidade de promoção)
    expect(screen.getByTestId("admin-pizzas-top-products")).toHaveTextContent("Calabresa");
    expect(screen.getByTestId("admin-pizzas-top-products")).toHaveTextContent("Líq.");
    expect(screen.getByTestId("admin-pizzas-worst-products")).toHaveTextContent("Escarola Especial");
    expect(screen.getByTestId("admin-pizzas-worst-products")).toHaveTextContent(
      "Oportunidade de promoção / ajuste de preço",
    );
    expect(screen.getByTestId("admin-pizzas-best-days-hours")).toHaveTextContent("Ranking por Dia da Semana");
    expect(screen.getByTestId("admin-pizzas-complementary-metrics")).toHaveTextContent("Retirada no Balcão");
    expect(screen.getByTestId("mock-vertical-toggle-pizzas")).toBeInTheDocument();

    unmount();

    // 1B: super_admin vê a Fatia Financeira UBT
    render(
      <MemoryRouter>
        <AdminPizzasDashboardPage
          accessContextOverride={{
            user_id: "founder-uid",
            email: "fepasantander@gmail.com",
            global_role: "super_admin",
            estabelecimento_memberships: [],
            association_memberships: [],
          } as any}
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("admin-pizzas-ubt-finance-section")).toBeInTheDocument();
    });
    expect(screen.getByTestId("admin-pizzas-ubt-fee-total")).toHaveTextContent("R$ 31,50");
  });

  it("2. AdminPizzasProdutosPage: exibe Valor Bruto e Valor Líquido dinâmicos (17,50% / 82,50%), tamanhos e coluna Vendidos", async () => {
    mockRpc.mockResolvedValue({
      data: [
        {
          id: "cat-1",
          secao: "tradicionais",
          ingrediente_principal: "carnes_embutidos",
          nome: "Calabresa",
          descricao: "Calabresa acebolada",
          preco_sugerido: 100,
          media_preco_prestadores: 80,
          total_prestadores_ativos: 2,
          permite_meio_a_meio: true,
          ativo_padrao: true,
          ordem: 1,
        },
      ],
      error: null,
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "pizza_pedidos") {
        return makeChain({
          data: [{ id: "p-1", status: "completed", payment_status: "paid" }],
          error: null,
        });
      }
      if (table === "pizza_pedido_itens") {
        return makeChain({
          data: [{ pedido_id: "p-1", sabor_1_id: "cat-1", sabor_1_nome: "Calabresa", quantidade: 4 }],
          error: null,
        });
      }
      return makeChain({ data: [], error: null });
    });

    render(
      <MemoryRouter>
        <AdminPizzasProdutosPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("admin-pizza-row-cat-1")).toBeInTheDocument();
    });

    expect(screen.getByTestId("admin-pizzas-split-badge")).toHaveTextContent("17,50% UBT");
    expect(screen.getByTestId("admin-pizzas-split-badge")).toHaveTextContent("82,50% Pizzaria");
    expect(screen.getByTestId("admin-pizza-suggested-cat-1")).toHaveTextContent("R$ 100,00");
    expect(screen.getByTestId("admin-pizza-suggested-net-cat-1")).toHaveTextContent("Líq. R$ 82,50");
    expect(screen.getByTestId("admin-pizza-suggested-sizes-cat-1")).toHaveTextContent("B R$ 65,00");
    expect(screen.getByTestId("admin-pizza-avg-cat-1")).toHaveTextContent("R$ 80,00");
    expect(screen.getByTestId("admin-pizza-avg-net-cat-1")).toHaveTextContent("Líq. R$ 66,00");
    expect(screen.getByTestId("admin-pizza-sold-cat-1")).toHaveTextContent("4 un.");
  });

  it("3. PrestadorPizzaCardapioPage: exibe Valor Líquido em Card completo e Card resumido para sabores, bordas e bebidas", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "pizza_catalogo_itens") {
        return makeChain({
          data: [
            {
              id: "sabor-1",
              prestador_id: null,
              secao: "tradicionais",
              ingrediente_principal: "queijos",
              nome: "Mussarela",
              descricao: "Muçarela especial",
              ingredientes_tags: ["Muçarela"],
              preco_sugerido: 60,
              permite_meio_a_meio: true,
              ativo_padrao: true,
              ordem: 1,
            },
          ],
          error: null,
        });
      }
      if (table === "prestador_pizza_cardapio_config") {
        return makeChain({
          data: [
            {
              prestador_id: "pizzaria-owner-uid",
              item_id: "sabor-1",
              preco_venda: 100,
              precos_tamanhos: { broto: 60, grande: 100 },
              tamanhos_disponiveis: ["broto", "grande"],
              ativo: true,
              em_estoque: true,
            },
          ],
          error: null,
        });
      }
      if (table === "prestador_pizza_bordas") {
        return makeChain({
          data: [
            {
              id: "borda-cat",
              prestador_id: "pizzaria-owner-uid",
              nome: "Borda Catupiry",
              descricao: "Catupiry original",
              preco: 20,
              ativo: true,
              ordem_exibicao: 1,
            },
          ],
          error: null,
        });
      }
      if (table === "prestador_pizza_bebidas") {
        return makeChain({
          data: [
            {
              id: "beb-coca",
              prestador_id: "pizzaria-owner-uid",
              nome: "Coca-Cola",
              volume: "2L",
              categoria: "Refrigerante",
              preco: 16,
              ativo: true,
              em_estoque: true,
              ordem_exibicao: 1,
            },
          ],
          error: null,
        });
      }
      if (table === "prestador_pizza") {
        return makeChain({
          data: { tamanhos_ativos: ["broto", "grande"] },
          error: null,
        });
      }
      return makeChain({ data: [], error: null });
    });

    render(
      <MemoryRouter>
        <PrestadorPizzaCardapioPage overrideProviderUid="pizzaria-owner-uid" />
      </MemoryRouter>,
    );

    // Card completo: valor líquido em cada tamanho + borda + bebida
    await waitFor(() => {
      expect(screen.getByTestId("pizza-card-size-net-sabor-1-grande")).toHaveTextContent(
        "Líq. R$ 82,50",
      );
    });
    expect(screen.getByTestId("pizza-card-size-net-sabor-1-broto")).toHaveTextContent(
      "Líq. R$ 49,50",
    );
    expect(screen.getByTestId("pizza-card-net-borda:borda-cat")).toHaveTextContent("Líq. R$ 16,50");
    expect(screen.getByTestId("pizza-card-net-bebida:beb-coca")).toHaveTextContent("Líq. R$ 13,20");

    // Alternar para Card resumido: mantém linha compacta Bruto + Líq.
    fireEvent.click(screen.getByTestId("pizza-display-mode-resumido"));
    await waitFor(() => {
      expect(screen.getByTestId("pizza-card-compact-net-sabor:sabor-1")).toHaveTextContent(
        "Líq. R$ 82,50",
      );
    });
    expect(screen.getByTestId("pizza-card-compact-net-borda:borda-cat")).toHaveTextContent(
      "Líq. R$ 16,50",
    );
  });

  it("4. AdminPizzasEquipePage (filtro por Estabelecimento) & EstabelecimentoGerenciarPage Extrato (sem nome_snapshot + Bruto/Taxa UBT/Líquido)", async () => {
    const selectedPizzaCols: string[] = [];

    mockFrom.mockImplementation((table: string) => {
      if (table === "estabelecimentos") {
        return makeChain({
          data: [
            { id: "est-pizza-1", nome_fantasia: "Teste Pizzaria", categoria_principal: "pizzas", status: "active" },
            { id: "est-pizza-2", nome_fantasia: "Forno da Praia", categoria_principal: "pizzas", status: "active" },
          ],
          error: null,
        });
      }
      if (table === "estabelecimento_memberships") {
        return makeChain({
          data: [
            { id: "m-1", estabelecimento_id: "est-pizza-1", user_id: "u-1", role: "gestao", ativo: true },
            { id: "m-2", estabelecimento_id: "est-pizza-2", user_id: "u-2", role: "prestador", ativo: true },
          ],
          error: null,
        });
      }
      if (table === "usuarios") {
        return makeChain({
          data: [
            { id: "u-1", nome: "Carlos Pizzaiolo", email: "carlos@pizza.com", telefone: "12999990001" },
            { id: "u-2", nome: "Lucas Entregador", email: "lucas@pizza.com", telefone: "12999990002" },
          ],
          error: null,
        });
      }
      if (table === "profiles") {
        return makeChain({ data: [], error: null });
      }
      return makeChain({ data: [], error: null });
    });

    const { unmount } = render(
      <MemoryRouter>
        <AdminPizzasEquipePage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("admin-pizzas-equipe-row-m-1")).toHaveTextContent("Carlos Pizzaiolo");
      expect(screen.getByTestId("admin-pizzas-equipe-row-m-2")).toHaveTextContent("Lucas Entregador");
    });

    fireEvent.change(screen.getByTestId("admin-pizzas-equipe-estab-filter"), {
      target: { value: "est-pizza-1" },
    });
    expect(screen.getByTestId("admin-pizzas-equipe-row-m-1")).toBeInTheDocument();
    expect(screen.queryByTestId("admin-pizzas-equipe-row-m-2")).not.toBeInTheDocument();

    unmount();

    // EstabelecimentoGerenciarPage Extrato para Pizzaria
    mockRpc.mockResolvedValue({ data: { provider_user_id: "owner-pizza-1" }, error: null });
    mockFrom.mockImplementation((table: string) => {
      if (table === "estabelecimentos") {
        return makeChain({
          data: {
            id: "est-pizza-1",
            owner_user_id: "owner-pizza-1",
            nome_fantasia: "Teste Pizzaria",
            categoria_principal: "pizzas",
            status: "active",
          },
          error: null,
        });
      }
      if (table === "pizza_pedidos") {
        const chain = makeChain({
          data: [
            {
              id: "ped-pizza-001",
              tomador_id: "cli-1",
              modalidade: "entrega",
              endereco_entrega: "Rua A, 100",
              subtotal: 100,
              taxa_entrega: 10,
              total: 110,
              taxa_ubt_pct_aplicada: 17.5,
              taxa_ubt_valor: 17.5,
              payment_method: "pix",
              status: "completed",
              created_at: new Date().toISOString(),
              pizza_pedido_itens: [
                {
                  tipo_item: "pizza",
                  tamanho: "grande",
                  is_meio_a_meio: true,
                  sabor_1_nome: "Calabresa",
                  sabor_2_nome: "Mussarela",
                  borda_nome: "Catupiry",
                  quantidade: 1,
                  preco_unitario: 100,
                  subtotal: 100,
                },
              ],
            },
          ],
          error: null,
        });
        chain.select = vi.fn((cols: string) => {
          selectedPizzaCols.push(cols);
          return chain;
        });
        return chain;
      }
      if (table === "prestador_pizza") {
        return makeChain({
          data: { aceita_entrega: true, aceita_retirada: true, taxa_entrega: 10, tamanhos_ativos: ["broto", "grande"] },
          error: null,
        });
      }
      return makeChain({ data: [], error: null });
    });

    render(
      <MemoryRouter initialEntries={["/app/estabelecimento/est-pizza-1/gerenciar"]}>
        <Routes>
          <Route
            path="/app/estabelecimento/:id/gerenciar"
            element={
              <EstabelecimentoGerenciarPage
                accessContextOverride={{
                  user_id: "owner-pizza-1",
                  email: "estabelecimento.pizzas@ubt.com.br",
                  global_role: "usuario",
                  establishment_memberships: [
                    {
                      membership_id: "mem-pizza-1",
                      estabelecimento_id: "est-pizza-1",
                      estabelecimento_nome: "Teste Pizzaria",
                      role: "gestao",
                    },
                  ],
                  memberships: [],
                } as any}
              />
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("estab-gerenciar-tab-extrato")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("estab-gerenciar-tab-extrato"));

    await waitFor(() => {
      expect(screen.getByTestId("estab-extrato-split-ped-pizza-001")).toBeInTheDocument();
    });

    // Garante que NÃO pede nome_snapshot em pizza_pedido_itens (previne HTTP 400)
    expect(selectedPizzaCols.join(" ")).not.toContain("nome_snapshot");
    expect(selectedPizzaCols.join(" ")).toContain("sabor_1_nome");

    const splitBox = screen.getByTestId("estab-extrato-split-ped-pizza-001");
    expect(splitBox).toHaveTextContent("Bruto:");
    expect(splitBox).toHaveTextContent("R$ 110,00");
    expect(splitBox).toHaveTextContent("Taxa UBT (17,50%): -R$ 17,50");
    expect(splitBox).toHaveTextContent("Líquido recebido: R$ 92,50");
    expect(screen.getByTestId("estab-extrato-receipt-btn-ped-pizza-001")).toBeInTheDocument();
    expect(screen.getByTestId("estab-extrato-whatsapp-btn-ped-pizza-001")).toBeInTheDocument();
  });

  it("5. Higiene estática, SW v95 / v1.54.3 e rotas /admin/pizzas/dashboard + /admin/pizzas/colaboradores", () => {
    expect(FEEDBACK_APP_VERSION).toBe("v1.57.0");
    expect(FEEDBACK_SW_VERSION).toBe("v100");

    const root = resolve(process.cwd());
    const swSrc = readFileSync(resolve(root, "public/sw.js"), "utf8");
    expect(swSrc).toContain("ubt-v100-prod-20261222");

    const appSrc = readFileSync(resolve(root, "src/App.tsx"), "utf8");
    expect(appSrc).toContain("<AdminPizzasDashboardPage />");
    expect(appSrc).toContain("<AdminPizzasEquipePage />");

    for (const relPath of [
      "src/pages/admin/AdminPizzasDashboardPage.tsx",
      "src/pages/admin/AdminPizzasEquipePage.tsx",
      "src/pages/admin/AdminPizzasProdutosPage.tsx",
      "src/pages/PrestadorPizzaCardapioPage.tsx",
      "src/pages/estabelecimento/EstabelecimentoGerenciarPage.tsx",
    ]) {
      const src = readFileSync(resolve(root, relPath), "utf8");
      expect(src).not.toMatch(/window\.alert\s*\(/);
      expect(src).not.toMatch(/window\.confirm\s*\(/);
      expect(src).not.toMatch(/\.from\([^)]*\)\s*\.\s*catch\s*\(/);
      expect(src).not.toMatch(/\.rpc\([^)]*\)\s*\.\s*catch\s*\(/);
    }
  });
});
