import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";
import {
  normalizeTaxonomyKey,
  resolveCanonicalTaxonomyValue,
  extractAdegaSubgroups,
  extractAdegaBrands,
  groupAdegaItemsBySubgroup,
  inferPizzaTaxonomyFromGrupo,
} from "@/lib/catalogTaxonomy";
import { PIZZA_GRUPOS_CARDAPIO, isPromoGrupoCardapio } from "@/lib/pizzasCatalog";

const mockFrom = vi.fn();
const mockRpc = vi.fn();

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (...args: any[]) => mockFrom(...args),
    rpc: (...args: any[]) => mockRpc(...args),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "user-1" } } }),
      getSession: vi.fn().mockResolvedValue({ data: { session: { user: { id: "user-1" } } } }),
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ uid: "pizzaria-owner-1", email: "estabelecimento.pizzas@ubt.com.br", role: "usuario" }),
}));

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({
    context: {
      global_role: "super_admin",
      is_super_admin: true,
      has_admin_access: true,
      establishments: [],
      memberships: [],
    },
    loading: false,
  }),
}));

vi.mock("@/hooks/useEstablishmentContext", () => ({
  useEstablishmentContext: () => ({
    establishment: null,
    myRole: null,
    loading: false,
  }),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

vi.mock("@/components/BottomNav", () => ({
  default: () => <div data-testid="bottom-nav-stub" />,
}));

vi.mock("@/components/pizza/PizzaInstructionsModal", () => ({
  PizzaInstructionsModal: () => null,
}));

vi.mock("@/hooks/usePizzaInstructionsModal", () => ({
  usePizzaInstructionsModal: () => ({
    isOpen: false,
    openModal: vi.fn(),
    closeModal: vi.fn(),
  }),
}));

vi.mock("@/lib/auditLogger", () => ({
  logAdminAction: vi.fn().mockResolvedValue(undefined),
}));

import AdminAdegasProdutosPage from "@/pages/admin/AdminAdegasProdutosPage";
import PrestadorPizzaCardapioPage from "@/pages/PrestadorPizzaCardapioPage";
import PizzaCatalogPage from "@/pages/PizzaCatalogPage";

function makeChain(result: any = { data: [], error: null }) {
  const chain: any = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    neq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    or: vi.fn(() => chain),
    is: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    insert: vi.fn(() => chain),
    update: vi.fn(() => chain),
    upsert: vi.fn(() => chain),
    delete: vi.fn(() => chain),
    single: vi.fn(() => Promise.resolve(result)),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    then: (resolve: any, reject?: any) => Promise.resolve(result).then(resolve, reject),
  };
  return chain;
}

describe("v1.43.0 — Guided Menu Wizard, Anti-Duplication Taxonomy, Live Preview & Pizza Borders Sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it("1. Normalizador anti-duplicidade unifica caixa/acentos/espacos e remove Promocao 3 de Pizzas", () => {
    expect(normalizeTaxonomyKey("  Cerveja  ")).toBe("cerveja");
    expect(normalizeTaxonomyKey("HÉINEKEN")).toBe("heineken");

    const resolvedTipo = resolveCanonicalTaxonomyValue("  cerveja ", ["Cerveja", "Vinho"]);
    expect(resolvedTipo.value).toBe("Cerveja");
    expect(resolvedTipo.matchedExisting).toBe(true);

    const resolvedMarca = resolveCanonicalTaxonomyValue("  HÉINEKEN  ", ["Heineken", "Skol"]);
    expect(resolvedMarca.value).toBe("Heineken");
    expect(resolvedMarca.matchedExisting).toBe(true);

    const fresh = resolveCanonicalTaxonomyValue("  Agua   Tônica ", ["Cerveja"]);
    expect(fresh.value).toBe("Agua Tônica");
    expect(fresh.matchedExisting).toBe(false);

    const items = [
      { id: "1", secao: "bebidas_alcoolicas", tipo_produto: "Cerveja", marca: "Heineken" },
      { id: "2", secao: "bebidas_alcoolicas", tipo_produto: "cerveja ", marca: "heineken" },
      { id: "3", secao: "bebidas_alcoolicas", tipo_produto: "Vinho", marca: "Concha y Toro" },
    ];
    expect(extractAdegaSubgroups(items, "bebidas_alcoolicas")).toEqual([
      { value: "Cerveja", count: 2 },
      { value: "Vinho", count: 1 },
    ]);
    expect(extractAdegaBrands(items, "bebidas_alcoolicas", "Cerveja")).toEqual([
      { value: "Heineken", count: 2 },
    ]);
    const grouped = groupAdegaItemsBySubgroup(items, (i) => i.tipo_produto);
    expect(grouped).toHaveLength(2);
    expect(grouped[0].label).toBe("Cerveja");
    expect(grouped[0].items).toHaveLength(2);

    // Pizza: Promoção 3 removida, apenas Promoção 1 e Promoção 2
    expect(PIZZA_GRUPOS_CARDAPIO).not.toContain("Promoção 3");
    expect(PIZZA_GRUPOS_CARDAPIO).toContain("Promoção 1");
    expect(PIZZA_GRUPOS_CARDAPIO).toContain("Promoção 2");
    expect(isPromoGrupoCardapio("Promoção 1")).toBe(true);
    expect(isPromoGrupoCardapio("Promoção 2")).toBe(true);
    expect(isPromoGrupoCardapio("Promoção 3")).toBe(false);
    expect(inferPizzaTaxonomyFromGrupo("Frutos do Mar")).toEqual({
      secao: "especiais",
      ingrediente_principal: "frutos_do_mar",
      em_promocao: false,
    });
  });

  it("2. AdminAdegasProdutosPage exibe filtros em cascata, visualizacao em Grupos, Duplicar item e salva suporta_temperatura/is_combo/ordem via Wizard 3-steps", async () => {
    const insertedPayloads: any[] = [];
    const baseItems = [
      {
        id: "adega-item-1",
        secao: "bebidas_alcoolicas",
        tipo_produto: "Cerveja",
        marca: "Heineken",
        nome: "Heineken Long Neck 330ml",
        descricao: "Cerveja puro malte",
        preco_sugerido: 9.5,
        preco_medio_prestadores: 10.5,
        total_prestadores_ativos: 2,
        proibido_menores: true,
        suporta_temperatura: true,
        is_combo: false,
        ordem: 15,
        ativo_padrao: true,
        prestador_id: null,
      },
    ];

    mockRpc.mockImplementation((fnName: string) => {
      if (fnName === "admin_list_adega_catalog_with_avg") {
        return Promise.resolve({ data: baseItems, error: null });
      }
      return Promise.resolve({ data: [], error: null });
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "adega_catalogo_itens") {
        const chain = makeChain({ data: baseItems, error: null });
        chain.insert = vi.fn((payload: any) => {
          insertedPayloads.push(payload);
          return makeChain({ data: { id: "adega-item-2", ...payload }, error: null });
        });
        return chain;
      }
      return makeChain({ data: [], error: null });
    });

    render(
      <MemoryRouter>
        <AdminAdegasProdutosPage />
      </MemoryRouter>,
    );

    await screen.findByTestId("admin-adega-row-adega-item-1");

    // Alterna para visualização em Grupos colapsáveis
    fireEvent.click(screen.getByTestId("admin-adegas-view-grouped"));
    expect(await screen.findByTestId("admin-adega-subgroup-cerveja")).toBeTruthy();
    fireEvent.click(screen.getByTestId("admin-adegas-view-table"));

    // Abre Wizard de novo produto oficial (na v1.53.1 a tabela possui exatamente Editar, ON/OFF, Ver Adegas e Excluir)
    fireEvent.click(screen.getByTestId("admin-adegas-add-btn"));
    expect(await screen.findByTestId("admin-adegas-form-modal")).toBeTruthy();

    // Preenche variante com caixa/espaço diferente para testar normalização anti-duplicidade
    fireEvent.change(screen.getByTestId("admin-adega-input-tipo"), { target: { value: "  cerveja " } });
    expect(screen.getByTestId("adega-wizard-tipo-canonical-hint").textContent).toContain("Cerveja");
    fireEvent.change(screen.getByTestId("admin-adega-input-marca"), { target: { value: "Heineken" } });

    // Passo 2: marca combo e ordem 42
    fireEvent.click(screen.getByTestId("adega-wizard-step-tab-2"));
    fireEvent.change(screen.getByTestId("admin-adega-input-nome"), {
      target: { value: "Heineken Long Neck 330ml (Cópia)" },
    });
    fireEvent.click(screen.getByTestId("adega-wizard-check-combo"));
    fireEvent.change(screen.getByTestId("admin-adega-input-ordem"), { target: { value: "42" } });

    // Passo 3: live preview + salvar
    fireEvent.click(screen.getByTestId("adega-wizard-step-tab-3"));
    expect(screen.getByTestId("adega-live-preview-card").textContent).toContain("Heineken Long Neck 330ml (Cópia)");
    fireEvent.click(screen.getByTestId("admin-adega-save-btn"));

    await waitFor(() => {
      expect(insertedPayloads.length).toBe(1);
    });
    expect(insertedPayloads[0]).toMatchObject({
      secao: "bebidas_alcoolicas",
      tipo_produto: "Cerveja",
      marca: "Heineken",
      suporta_temperatura: true,
      is_combo: true,
      ordem: 42,
      proibido_menores: true,
    });
  });

  it("3. PrestadorPizzaCardapioPage persiste grupo_cardapio/promocao/precos_tamanhos no sabor proprio e gerencia prestador_pizza_bordas/bebidas com Importar padrao UBT", async () => {
    const configUpserts: any[] = [];
    const bordaInserts: any[] = [];
    const bebidaInserts: any[] = [];

    mockFrom.mockImplementation((table: string) => {
      if (table === "pizza_catalogo_itens") {
        const chain = makeChain({
          data: [
            {
              id: "cat-borda-1",
              secao: "bordas",
              ingrediente_principal: "bordas_adicionais",
              nome: "Borda Catupiry",
              descricao: "Requeijão cremoso",
              ingredientes_tags: ["catupiry"],
              preco_sugerido: 12,
              permite_meio_a_meio: false,
              ordem: 1,
              ativo_padrao: true,
              prestador_id: null,
            },
            {
              id: "cat-bebida-1",
              secao: "bebidas",
              ingrediente_principal: "bebidas_adicionais",
              nome: "Coca-Cola 2L",
              descricao: "Gelada 2 litros",
              ingredientes_tags: [],
              preco_sugerido: 14,
              permite_meio_a_meio: false,
              ordem: 1,
              ativo_padrao: true,
              prestador_id: null,
            },
          ],
          error: null,
        });
        chain.insert = vi.fn((payload: any) =>
          makeChain({ data: { id: "custom-flavor-1", ...payload }, error: null }),
        );
        return chain;
      }
      if (table === "prestador_pizza_cardapio_config") {
        const chain = makeChain({ data: [], error: null });
        chain.upsert = vi.fn((payload: any) => {
          configUpserts.push(payload);
          return makeChain({ data: payload, error: null });
        });
        return chain;
      }
      if (table === "prestador_pizza_bordas") {
        const chain = makeChain({ data: [], error: null });
        chain.insert = vi.fn((payload: any) => {
          bordaInserts.push(payload);
          return makeChain({ data: payload, error: null });
        });
        return chain;
      }
      if (table === "prestador_pizza_bebidas") {
        const chain = makeChain({ data: [], error: null });
        chain.insert = vi.fn((payload: any) => {
          bebidaInserts.push(payload);
          return makeChain({ data: payload, error: null });
        });
        return chain;
      }
      return makeChain({ data: [], error: null });
    });

    render(
      <MemoryRouter>
        <PrestadorPizzaCardapioPage />
      </MemoryRouter>,
    );

    // 1) Criar sabor próprio em Promoção 2 via Editor Estruturado v1.51.0
    fireEvent.click(await screen.findByTestId("pizza-add-sabor-btn"));
    expect(await screen.findByTestId("pizza-structured-modal")).toBeTruthy();
    fireEvent.click(screen.getByTestId("pizza-editor-promo-Promoção 2"));
    fireEvent.change(screen.getByTestId("pizza-editor-nome-input"), { target: { value: "Promoção da Casa" } });
    fireEvent.click(screen.getByTestId("pizza-editor-ing-chip-Catupiry"));
    fireEvent.change(screen.getByTestId("pizza-editor-preco-grande"), { target: { value: "59,90" } });
    expect(screen.getByTestId("pizza-live-preview-card").textContent).toContain("Promoção da Casa");
    fireEvent.click(screen.getByTestId("pizza-editor-save-btn"));

    await waitFor(() => {
      expect(configUpserts.length).toBeGreaterThanOrEqual(1);
    });
    expect(configUpserts[0]).toMatchObject({
      prestador_id: "pizzaria-owner-1",
      item_id: "custom-flavor-1",
      grupo_cardapio: "Promoção 2",
      em_promocao: true,
      promo_badge: "Promoção 2",
      preco_venda: 59.9,
    });
    expect(configUpserts[0].precos_tamanhos?.grande).toBe(59.9);

    // 2) Chip Bordas vazio -> botão Importar padrão UBT grava em prestador_pizza_bordas
    fireEvent.click(screen.getByTestId("pizza-type-chip-bordas"));
    const importBordasBtn = await screen.findByTestId("pizza-import-default-bordas-btn");
    fireEvent.click(importBordasBtn);
    await waitFor(() => {
      expect(bordaInserts.length).toBe(1);
    });
    expect(bordaInserts[0][0]).toMatchObject({
      prestador_id: "pizzaria-owner-1",
      nome: "Borda Catupiry",
      preco: 12,
      ativo: true,
    });

    // 3) Chip Bebidas vazio -> botão Importar padrão UBT grava em prestador_pizza_bebidas
    fireEvent.click(screen.getByTestId("pizza-type-chip-bebidas"));
    const importBebidasBtn = await screen.findByTestId("pizza-import-default-bebidas-btn");
    fireEvent.click(importBebidasBtn);
    await waitFor(() => {
      expect(bebidaInserts.length).toBe(1);
    });
    expect(bebidaInserts[0][0]).toMatchObject({
      prestador_id: "pizzaria-owner-1",
      nome: "Coca-Cola 2L",
      preco: 14,
      ativo: true,
    });
  });

  it("4. PizzaCatalogPage Step 4 trava 'Sem borda recheada' sem fallback generico quando prestador_pizza_bordas estiver vazio", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "prestador_pizza") {
        return makeChain({
          data: {
            user_id: "pizzaria-sem-borda",
            nome_fantasia: "Pizzaria Massa Fina",
            rua: "Rua Guarani",
            numero: "100",
            bairro: "Itaguá",
            cidade: "Ubatuba",
            latitude: -23.45,
            longitude: -45.07,
            online: true,
            aceita_entrega: true,
            aceita_retirada: true,
            taxa_entrega: 8,
            aviso_frete_ativo: true,
            tempo_medio_preparo_min: 30,
            permite_meio_a_meio: true,
            regra_preco_meio_a_meio: "maior_valor",
            kyc_status: "approved",
          },
          error: null,
        });
      }
      if (table === "prestador_pizza_cardapio_config") {
        return makeChain({
          data: [
            { item_id: "calabresa", preco_venda: 55, ativo: true, em_estoque: true },
            { item_id: "borda-generica", preco_venda: 12, ativo: true, em_estoque: true },
          ],
          error: null,
        });
      }
      if (table === "pizza_catalogo_itens") {
        return makeChain({
          data: [
            {
              id: "calabresa",
              secao: "tradicionais",
              ingrediente_principal: "carnes_embutidos",
              nome: "Calabresa",
              descricao: "Calabresa e cebola",
              ingredientes_tags: ["calabresa"],
              permite_meio_a_meio: true,
              ordem: 1,
            },
            {
              id: "borda-generica",
              secao: "bordas",
              ingrediente_principal: "bordas_adicionais",
              nome: "Borda Generica Fallback",
              descricao: "Não deve aparecer",
              ingredientes_tags: [],
              permite_meio_a_meio: false,
              ordem: 1,
            },
          ],
          error: null,
        });
      }
      if (table === "prestador_pizza_bordas") {
        // 0 bordas ativas cadastradas para a loja
        return makeChain({ data: [], error: null });
      }
      if (table === "prestador_pizza_bebidas") {
        return makeChain({ data: [], error: null });
      }
      return makeChain({ data: [], error: null });
    });

    render(
      <MemoryRouter initialEntries={["/app/pizzas/pizzaria-sem-borda"]}>
        <Routes>
          <Route path="/app/pizzas/:prestadorId" element={<PizzaCatalogPage />} />
        </Routes>
      </MemoryRouter>,
    );

    // Step 1 -> seleciona 1 pizza inteira e avança até Step 4
    fireEvent.click(await screen.findByTestId("wizard-flavor-add-calabresa"));
    fireEvent.click(screen.getByTestId("wizard-step1-next-btn"));
    fireEvent.click(await screen.findByTestId("wizard-step2-next-btn"));
    fireEvent.click(await screen.findByTestId("wizard-step3-next-btn"));

    // Step 4: aviso + opção travada "Sem borda recheada" + ZERO fallback genérico
    const notice = await screen.findByTestId("step4-no-borders-notice");
    expect(notice.textContent).toContain("sem borda recheada");

    const lockedBtn = screen.getByTestId("wizard-borda-locked-0") as HTMLButtonElement;
    expect(lockedBtn.disabled).toBe(true);
    expect(lockedBtn.getAttribute("aria-disabled")).toBe("true");
    expect(lockedBtn.textContent).toContain("Sem borda recheada");
    expect(screen.queryByTestId("wizard-borda-opt-0-borda-generica")).toBeNull();
    expect(document.body.textContent).not.toContain("Borda Generica Fallback");

    // Botão Avançar para Bebidas segue liberado normalmente
    const nextBtn = screen.getByTestId("wizard-step4-next-btn") as HTMLButtonElement;
    expect(nextBtn.disabled).toBe(false);
    fireEvent.click(nextBtn);
    expect(await screen.findByTestId("wizard-step-5")).toBeTruthy();
  });

  it("5. Higiene estatica: zero window.alert/confirm, modais mobile-first max-h-[90dvh] e migration 20261213040000 100% DDL pura", () => {
    const filesToCheck = [
      "src/components/menu/AdegaMenuWizardModal.tsx",
      "src/components/menu/PizzaMenuWizardModal.tsx",
      "src/pages/admin/AdminAdegasProdutosPage.tsx",
      "src/pages/admin/AdminPizzasProdutosPage.tsx",
      "src/pages/PrestadorAdegaCardapioPage.tsx",
      "src/pages/PrestadorPizzaCardapioPage.tsx",
      "src/pages/PizzaCatalogPage.tsx",
      "src/components/pizza/PizzaStep4And5BordasBebidas.tsx",
    ];
    for (const rel of filesToCheck) {
      const src = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
      expect(src, `${rel} não deve usar window.alert`).not.toContain("window.alert(");
      expect(src, `${rel} não deve usar window.confirm`).not.toContain("window.confirm(");
    }

    const adegaWizardSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/menu/AdegaMenuWizardModal.tsx"),
      "utf8",
    );
    const pizzaWizardSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/menu/PizzaMenuWizardModal.tsx"),
      "utf8",
    );
    expect(adegaWizardSrc).toContain("max-h-[90dvh]");
    expect(adegaWizardSrc).toContain("no-scrollbar");
    expect(pizzaWizardSrc).toContain("max-h-[90dvh]");
    expect(pizzaWizardSrc).toContain("no-scrollbar");

    const migrationSrc = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261213040000_estab_members_catalog_items_rls_and_bordas_bebidas_sync.sql",
      ),
      "utf8",
    );
    expect(migrationSrc).not.toMatch(/\bINSERT\s+INTO\b/i);
    expect(migrationSrc).toContain("NOTIFY pgrst, 'reload schema'");
  });
});
