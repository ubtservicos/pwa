import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const { mockFrom, mockRpc, mockUpdateCalls, mockInsertCalls } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
  mockUpdateCalls: [] as Array<{ table: string; payload: any }>,
  mockInsertCalls: [] as Array<{ table: string; payload: any }>,
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (table: string) => mockFrom(table),
    rpc: (...args: any[]) => mockRpc(...args),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "sa-1" } } }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
    },
  },
}));

vi.mock("@/hooks/useAssociationPermissions", () => ({
  useAssociationPermissions: () => ({
    isReadOnlyCollaborator: false,
    loading: false,
    canManage: true,
  }),
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "sa-1",
    name: "Fundador UBT",
    email: "fepasantander@gmail.com",
    role: "super_admin",
    isLoading: false,
  }),
}));

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({
    context: {
      user_id: "sa-1",
      email: "fepasantander@gmail.com",
      nome: "Fundador UBT",
      tipo_pessoa: "PF",
      is_cnpj: false,
      global_role: "super_admin",
      has_admin_access: true,
      has_app_access: true,
      memberships: [],
      establishment_memberships: [],
      pending_unlink_requests: [],
    },
    loading: false,
    refresh: vi.fn(),
  }),
}));

vi.mock("@/components/admin/AdminVerticalActivationToggle", () => ({
  AdminVerticalActivationToggle: () => <div data-testid="vertical-toggle-stub" />,
}));

import {
  grossToNetPrice,
  netToGrossPrice,
} from "@/lib/splitPriceCalculator";
import { clearActivePlatformSplitCache } from "@/hooks/useActivePlatformSplit";
import { SplitBrutoLiquidoInputs } from "@/components/SplitBrutoLiquidoInputs";
import {
  canonicalizeAdegaProductText,
  groupAdegaHomologos,
} from "@/lib/adegaHomologosSanitizer";
import { AdegaMenuWizardModal } from "@/components/menu/AdegaMenuWizardModal";
import { AdegaComboBuilderModal } from "@/components/menu/AdegaComboBuilderModal";
import { PizzaStructuredItemModal } from "@/components/menu/PizzaStructuredItemModal";
import AdminAdegasProdutosPage from "@/pages/admin/AdminAdegasProdutosPage";
import AdminAdegasEquipePage from "@/pages/admin/AdminAdegasEquipePage";
import AdminAdegasDashboardPage from "@/pages/admin/AdminAdegasDashboardPage";

function makeChain(table: string, result: { data?: any; error?: any } = { data: [], error: null }) {
  const ch: any = {
    select: vi.fn(() => ch),
    eq: vi.fn(() => ch),
    in: vi.fn(() => ch),
    is: vi.fn(() => ch),
    not: vi.fn(() => ch),
    order: vi.fn(() => ch),
    limit: vi.fn(() => ch),
    insert: vi.fn((payload: any) => {
      mockInsertCalls.push({ table, payload });
      return ch;
    }),
    update: vi.fn((payload: any) => {
      mockUpdateCalls.push({ table, payload });
      return ch;
    }),
    delete: vi.fn(() => ch),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    single: vi.fn(() => Promise.resolve(result)),
    then: (resolve: any, reject?: any) => Promise.resolve(result).then(resolve, reject),
  };
  return ch;
}

describe("v1.53.1 — Fase 2 Adegas (Admin Padrão + Novos/Homólogos, Equipe, Dashboard RBAC) & Precificação Bruto ↔ Líquido", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearActivePlatformSplitCache();
    mockUpdateCalls.length = 0;
    mockInsertCalls.length = 0;
    mockFrom.mockImplementation((table: string) => {
      if (table === "platform_financial_settings") {
        return makeChain(table, {
          data: {
            ubt_total_fee_percent: 17.5,
            ubt_profit_percent: 15,
            premio_trabalhador_percent: 0.5,
            premio_consumidor_percent: 0.5,
            godparent_tomador_percent: 0.5,
            godparent_prestador_percent: 0.5,
            associacao_percent: 0.5,
            credit_card_fee_percent: 4.99,
          },
          error: null,
        });
      }
      return makeChain(table, { data: [], error: null });
    });
  });

  it("1. SplitBrutoLiquidoInputs calcula bidirecionalmente com taxa dinâmica (17,50% e 10,00%)", async () => {
    expect(grossToNetPrice(100, 17.5)).toBe(82.5);
    expect(netToGrossPrice(82.5, 17.5)).toBe(100);
    expect(netToGrossPrice(50, 17.5)).toBe(60.61);
    expect(grossToNetPrice(100, 10)).toBe(90);
    expect(netToGrossPrice(90, 10)).toBe(100);

    let grossVal = "100,00";
    const onGrossChange = vi.fn((next: string) => {
      grossVal = next;
    });

    const { rerender } = render(
      <SplitBrutoLiquidoInputs
        grossValue={grossVal}
        onGrossChange={onGrossChange}
        ubtFeePercentOverride={17.5}
        grossInputTestId="gross-input"
        netInputTestId="net-input"
      />,
    );

    expect((screen.getByTestId("net-input") as HTMLInputElement).value).toBe("82,50");
    expect(screen.getByTestId("split-bruto-liquido-legend")).toHaveTextContent(
      "Split vigente: 17,50% UBT · 82,50% Estabelecimento",
    );

    // Edita Líquido -> 50,00 => Bruto 60,61
    fireEvent.focus(screen.getByTestId("net-input"));
    fireEvent.change(screen.getByTestId("net-input"), { target: { value: "50,00" } });
    expect(onGrossChange).toHaveBeenLastCalledWith("60,61");

    // Re-renderiza com taxa alternativa (10,00%)
    rerender(
      <SplitBrutoLiquidoInputs
        grossValue="100,00"
        onGrossChange={onGrossChange}
        ubtFeePercentOverride={10}
        grossInputTestId="gross-input"
        netInputTestId="net-input"
      />,
    );
    fireEvent.blur(screen.getByTestId("net-input"));
    await waitFor(() => {
      expect((screen.getByTestId("net-input") as HTMLInputElement).value).toBe("90,00");
    });
  });

  it("2. Campos Bruto ↔ Líquido estão integrados nos modais de Adega (Wizard + Combo) e Pizzaria (StructuredItem)", async () => {
    const { unmount } = render(
      <AdegaMenuWizardModal
        isOpen={true}
        mode="store"
        title="Novo Produto"
        isEditing={false}
        initialDraft={{
          secao: "bebidas_alcoolicas",
          tipo_produto: "Cerveja",
          marca: "Heineken",
          nome: "Heineken 600ml",
          descricao: "600ml",
          preco: "100,00",
          preco_promocional: "",
          proibido_menores: true,
          suporta_temperatura: true,
          is_combo: false,
          em_promocao: false,
          ativo_padrao: true,
          ordem: "1",
        }}
        catalogItems={[]}
        saving={false}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );
    expect(screen.getByTestId("admin-adega-input-preco")).toBeInTheDocument();
    expect(screen.getByTestId("adega-wizard-input-preco-liquido")).toBeInTheDocument();
    unmount();

    const { unmount: unmountCombo } = render(
      <AdegaComboBuilderModal
        isOpen={true}
        availableItems={[]}
        saving={false}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );
    expect(screen.getByTestId("adega-combo-price-input")).toBeInTheDocument();
    expect(screen.getByTestId("adega-combo-price-liquido-input")).toBeInTheDocument();
    unmountCombo();

    render(
      <PizzaStructuredItemModal
        open={true}
        mode="create"
        saving={false}
        initialDraft={{
          kind: "sabor",
          nome: "Calabresa",
          promocao: "Vazio",
          categoria_sabor: "Salgada",
          categorias_sabor: ["Salgada"],
          ingredientes: ["Calabresa"],
          descricao: "Calabresa",
          permite_meio_a_meio: true,
          tamanhos_disponiveis: { broto: true, media: false, grande: true, familia: false },
          precos_tamanhos: { broto: "40,00", media: "50,00", grande: "60,00", familia: "75,00" },
          volume: "",
          bebida_categoria: "Refrigerantes",
          nacionalidade: "",
          preco: "60,00",
        }}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />,
    );
    expect(screen.getByTestId("pizza-editor-preco-grande")).toBeInTheDocument();
    expect(screen.getByTestId("pizza-editor-preco-liquido-grande")).toBeInTheDocument();
  });

  it("3. Motor adegaHomologosSanitizer agrupa variantes escritas diferentes ('Heineken 600 ml', 'Cerveja Heineken 600ml', 'HEINEKEN 600ML')", () => {
    const c1 = canonicalizeAdegaProductText("Heineken 600 ml");
    const c2 = canonicalizeAdegaProductText("Cerveja Heineken 600ml");
    const c3 = canonicalizeAdegaProductText("HEINEKEN 600ML");
    expect(c1.key).toBe(c2.key);
    expect(c2.key).toBe(c3.key);
    expect(c1.suggestedName).toBe("Heineken 600ml");

    const groups = groupAdegaHomologos([
      {
        configId: "cfg-1",
        itemId: "own-1",
        prestadorId: "store-a",
        storeName: "Adega Centro",
        originalName: "Heineken 600 ml",
        secao: "bebidas_alcoolicas",
        tipoProduto: "Cerveja",
        marca: "Heineken",
        precoVenda: 15,
        unitsSold: 10,
      },
      {
        configId: "cfg-2",
        itemId: "own-2",
        prestadorId: "store-b",
        storeName: "Adega Itaguá",
        originalName: "Cerveja Heineken 600ml",
        secao: "bebidas_alcoolicas",
        tipoProduto: "Cerveja",
        marca: "Heineken",
        precoVenda: 17,
        unitsSold: 6,
      },
      {
        configId: "cfg-3",
        itemId: "own-3",
        prestadorId: "store-c",
        storeName: "Adega Praia",
        originalName: "HEINEKEN 600ML",
        secao: "bebidas_alcoolicas",
        tipoProduto: "Cerveja",
        marca: "Heineken",
        precoVenda: 16,
        unitsSold: 4,
      },
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0].suggestedName).toBe("Heineken 600ml");
    expect(groups[0].storesCount).toBe(3);
    expect(groups[0].totalUnitsSold).toBe(20);
    expect(groups[0].averagePrice).toBe(16);
    expect(groups[0].variants).toHaveLength(3);
  });

  it("4. AdminAdegasProdutosPage: 2 abas (Padrão com 4 ações + Novos com mesclagem preservando preço das Adegas)", async () => {
    mockRpc.mockResolvedValue({
      data: [
        {
          id: "std-1",
          secao: "bebidas_alcoolicas",
          tipo_produto: "Cerveja",
          marca: "Brahma",
          nome: "Brahma Lata 350ml",
          descricao: "350ml",
          preco_sugerido: 5.5,
          proibido_menores: true,
          ativo_padrao: true,
          ordem: 1,
          media_preco_prestadores: 6.0,
          total_prestadores_ativos: 1,
        },
      ],
      error: null,
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "platform_financial_settings") {
        return makeChain(table, { data: { ubt_total_fee_percent: 17.5 }, error: null });
      }
      if (table === "prestador_adega_cardapio_config") {
        return makeChain(table, {
          data: [
            {
              id: "cfg-std-1",
              prestador_id: "store-a",
              item_id: "std-1",
              produto_padrao_id: "std-1",
              preco_venda: 6.0,
              ativo: true,
              em_estoque: true,
            },
            {
              id: "cfg-new-1",
              prestador_id: "store-a",
              item_id: "own-1",
              produto_padrao_id: null,
              nome_custom: "Heineken 600 ml",
              preco_venda: 15.0,
              ativo: true,
              em_estoque: true,
            },
            {
              id: "cfg-new-2",
              prestador_id: "store-b",
              item_id: "own-2",
              produto_padrao_id: null,
              nome_custom: "Cerveja Heineken 600ml",
              preco_venda: 17.0,
              ativo: true,
              em_estoque: true,
            },
          ],
          error: null,
        });
      }
      if (table === "adega_catalogo_itens") {
        return makeChain(table, {
          data: { id: "new-canonical-id" },
          error: null,
        });
      }
      if (table === "prestador_adega") {
        return makeChain(table, {
          data: [
            { user_id: "store-a", nome_fantasia: "Adega Centro" },
            { user_id: "store-b", nome_fantasia: "Adega Itaguá" },
          ],
          error: null,
        });
      }
      if (table === "adega_pedidos") {
        return makeChain(table, {
          data: [{ id: "ord-1", status: "completed", payment_status: "paid" }],
          error: null,
        });
      }
      if (table === "adega_pedido_itens") {
        return makeChain(table, {
          data: [
            { pedido_id: "ord-1", item_id: "std-1", quantidade: 12 },
            { pedido_id: "ord-1", item_id: "own-1", quantidade: 5 },
          ],
          error: null,
        });
      }
      return makeChain(table);
    });

    render(
      <MemoryRouter>
        <AdminAdegasProdutosPage />
      </MemoryRouter>,
    );

    // Aba Padrão: exibe unidades vendidas e exatamente as 4 ações (Editar, ON/OFF, Ver Adegas, Excluir)
    expect(await screen.findByTestId("admin-adega-sold-std-1")).toHaveTextContent("12");
    expect(screen.getByTestId("admin-adega-edit-std-1")).toBeInTheDocument();
    expect(screen.getByTestId("admin-adega-toggle-std-1")).toBeInTheDocument();
    expect(screen.getByTestId("admin-adega-view-stores-std-1")).toBeInTheDocument();
    expect(screen.getByTestId("admin-adega-delete-std-1")).toBeInTheDocument();

    // Troca para aba Novos
    fireEvent.click(screen.getByTestId("admin-adegas-tab-novos"));
    expect(await screen.findByTestId("admin-adega-novo-row-600ml_heineken")).toBeInTheDocument();
    expect(screen.getByTestId("admin-adega-novo-stores-600ml_heineken")).toHaveTextContent("2");
    expect(screen.getByTestId("admin-adega-novo-sold-600ml_heineken")).toHaveTextContent("5");
    expect(screen.getByTestId("admin-adega-novo-avg-600ml_heineken")).toHaveTextContent("R$ 16,00");

    // Abre Modal de Padronização e confirma mesclagem preservando preco_venda das Adegas
    fireEvent.click(screen.getByTestId("admin-adega-promote-group-600ml_heineken"));
    expect(screen.getByTestId("admin-adega-homologos-modal")).toBeInTheDocument();
    expect(screen.getByTestId("admin-homologo-preco-bruto")).toBeInTheDocument();
    expect(screen.getByTestId("admin-homologo-preco-liquido")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("admin-homologo-confirm-btn"));
    await waitFor(() => {
      const cfgUpd = mockUpdateCalls.find((c) => c.table === "prestador_adega_cardapio_config");
      expect(cfgUpd).toBeTruthy();
      expect(cfgUpd?.payload).toMatchObject({
        produto_padrao_id: "new-canonical-id",
        nome_normalizado: "heineken 600ml",
      });
      // Garante que NÃO sobrescreve o preço individual de cada Adega
      expect(cfgUpd?.payload.preco_venda).toBeUndefined();
    });
  });

  it("5. AdminAdegasEquipePage filtra corretamente por Estabelecimento e exibe nomes reais", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "estabelecimentos") {
        return makeChain(table, {
          data: [
            { id: "est-1", nome_fantasia: "Teste Adega", categoria_principal: "adegas" },
            { id: "est-2", nome_fantasia: "Adega Orla", categoria_principal: "adegas" },
          ],
          error: null,
        });
      }
      if (table === "estabelecimento_memberships") {
        return makeChain(table, {
          data: [
            { id: "m-1", estabelecimento_id: "est-1", user_id: "u-1", role: "gestao", ativo: true },
            { id: "m-2", estabelecimento_id: "est-2", user_id: "u-2", role: "prestador", ativo: true },
          ],
          error: null,
        });
      }
      if (table === "usuarios") {
        return makeChain(table, {
          data: [
            { id: "u-1", nome: "Carlos Gestor", email: "carlos@adega.com", telefone: "(12) 99999-1111" },
            { id: "u-2", nome: "Pedro Entregador", email: "pedro@adega.com", telefone: "(12) 99999-2222" },
          ],
          error: null,
        });
      }
      return makeChain(table);
    });

    render(
      <MemoryRouter>
        <AdminAdegasEquipePage />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Carlos Gestor")).toBeInTheDocument();
    expect(screen.getByText("Pedro Entregador")).toBeInTheDocument();

    // Filtra por est-1 (Teste Adega)
    fireEvent.change(screen.getByTestId("admin-adegas-equipe-estab-filter"), {
      target: { value: "est-1" },
    });
    expect(screen.getByText("Carlos Gestor")).toBeInTheDocument();
    expect(screen.queryByText("Pedro Entregador")).not.toBeInTheDocument();
  });

  it("6. AdminAdegasDashboardPage exibe campeões, piores vendas, horários e OCULTA fail-closed fatia UBT para não-super_admin", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "platform_financial_settings") {
        return makeChain(table, {
          data: {
            ubt_total_fee_percent: 17.5,
            ubt_profit_percent: 15,
            premio_trabalhador_percent: 0.5,
            premio_consumidor_percent: 0.5,
            godparent_tomador_percent: 0.5,
            godparent_prestador_percent: 0.5,
            associacao_percent: 0.5,
          },
          error: null,
        });
      }
      if (table === "adega_pedidos") {
        return makeChain(table, {
          data: [
            {
              id: "ord-1",
              subtotal: 100,
              taxa_entrega: 10,
              total: 110,
              status: "completed",
              payment_status: "paid",
              payment_method: "pix",
              modalidade: "entrega",
              taxa_ubt_pct_aplicada: 17.5,
              taxa_ubt_valor: 17.5,
              created_at: new Date().toISOString(),
            },
          ],
          error: null,
        });
      }
      if (table === "adega_pedido_itens") {
        return makeChain(table, {
          data: [
            {
              pedido_id: "ord-1",
              item_id: "prod-top",
              nome_snapshot: "Heineken Long Neck",
              quantidade: 10,
              preco_unitario: 10,
              subtotal: 100,
            },
          ],
          error: null,
        });
      }
      if (table === "adega_catalogo_itens") {
        return makeChain(table, {
          data: [
            { id: "prod-top", nome: "Heineken Long Neck", is_combo: false, ativo_padrao: true },
            { id: "prod-zero", nome: "Água Tônica Zero", is_combo: false, ativo_padrao: true },
          ],
          error: null,
        });
      }
      return makeChain(table);
    });

    // A) Perfil NÃO super_admin (ex.: associacao_lider) -> NÃO vê fatia financeira da UBT
    const rNonSuper = render(
      <MemoryRouter>
        <AdminAdegasDashboardPage
          accessContextOverride={{
            user_id: "assoc-1",
            email: "lider@associacao.org",
            nome: "Líder Associação",
            tipo_pessoa: "PF",
            is_cnpj: false,
            global_role: "associacao_lider",
            has_admin_access: true,
            has_app_access: true,
            memberships: [],
            establishment_memberships: [],
            pending_unlink_requests: [],
          }}
        />
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("admin-adegas-kpi-gmv")).toHaveTextContent("R$ 110,00");
    expect(screen.getByTestId("admin-adegas-top-products")).toHaveTextContent("Heineken Long Neck");
    expect(screen.getByTestId("admin-adegas-worst-products")).toHaveTextContent("Água Tônica Zero");
    expect(screen.getByTestId("admin-adegas-best-days-hours")).toBeInTheDocument();
    expect(screen.queryByTestId("admin-adegas-ubt-finance-section")).not.toBeInTheDocument();
    rNonSuper.unmount();

    // B) Perfil super_admin -> vê fatia financeira da UBT
    render(
      <MemoryRouter>
        <AdminAdegasDashboardPage
          accessContextOverride={{
            user_id: "sa-1",
            email: "fepasantander@gmail.com",
            nome: "Fundador",
            tipo_pessoa: "PF",
            is_cnpj: false,
            global_role: "super_admin",
            has_admin_access: true,
            has_app_access: true,
            memberships: [],
            establishment_memberships: [],
            pending_unlink_requests: [],
          }}
        />
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("admin-adegas-ubt-finance-section")).toBeInTheDocument();
    expect(screen.getByTestId("admin-adegas-ubt-fee-total")).toHaveTextContent("R$ 17,50");
  });

  it("7. Contrato estático: zero window.alert/confirm, zero .rpc/.from().catch() e SW v91", () => {
    const files = [
      "src/lib/splitPriceCalculator.ts",
      "src/hooks/useActivePlatformSplit.ts",
      "src/components/SplitBrutoLiquidoInputs.tsx",
      "src/lib/adegaHomologosSanitizer.ts",
      "src/pages/admin/AdminAdegasProdutosPage.tsx",
      "src/pages/admin/AdminAdegasEquipePage.tsx",
      "src/pages/admin/AdminAdegasDashboardPage.tsx",
    ];
    for (const rel of files) {
      const src = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
      expect(src, `${rel} sem window.alert`).not.toContain("window.alert(");
      expect(src, `${rel} sem window.confirm`).not.toContain("window.confirm(");
      expect(src, `${rel} sem .rpc().catch`).not.toMatch(/\.rpc\([^)]*\)\.catch\(/);
      expect(src, `${rel} sem .from().catch`).not.toMatch(/\.from\([^)]*\)\.catch\(/);
    }

    const swSrc = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf8");
    const htmlSrc = fs.readFileSync(path.resolve(process.cwd(), "index.html"), "utf8");
    expect(swSrc).toContain("ubt-v100-prod-20261222");
    expect(htmlSrc).toContain("/sw.js?v=20261222_v100");
  });
});
