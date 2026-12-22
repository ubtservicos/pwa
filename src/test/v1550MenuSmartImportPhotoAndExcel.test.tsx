import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import * as XLSX from "xlsx";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const { mockFrom, mockRpc, mockFunctionsInvoke, mockUseActivePlatformSplit } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
  mockFunctionsInvoke: vi.fn(),
  mockUseActivePlatformSplit: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: mockFrom,
    rpc: mockRpc,
    functions: {
      invoke: mockFunctionsInvoke,
    },
    storage: {
      from: vi.fn(() => ({
        getPublicUrl: vi.fn(() => ({ data: { publicUrl: "" } })),
      })),
    },
  },
}));

vi.mock("@/hooks/useActivePlatformSplit", () => ({
  useActivePlatformSplit: mockUseActivePlatformSplit,
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "provider-uid-hml",
    name: "Parceiro UBT",
    email: "estabelecimento.pizzas@ubt.com.br",
    role: "usuario",
    status: "active",
    isLoading: false,
  }),
}));

vi.mock("@/lib/establishmentProviderScope", () => ({
  resolveOperationalProviderScope: vi.fn().mockResolvedValue({
    providerUid: "provider-uid-hml",
  }),
}));

import {
  buildMenuTemplateWorkbook,
  parseMenuSpreadsheetBuffer,
} from "@/lib/menuSpreadsheetParser";
import { matchImportedMenuItems } from "@/lib/menuImportMatcher";
import { MenuSmartImportModal } from "@/components/MenuSmartImportModal";
import PrestadorPizzaCardapioPage from "@/pages/PrestadorPizzaCardapioPage";
import PrestadorAdegaCardapioPage from "@/pages/PrestadorAdegaCardapioPage";
import AmbulantesCatalogoPage from "@/pages/AmbulantesCatalogoPage";
import { FEEDBACK_APP_VERSION, FEEDBACK_SW_VERSION } from "@/lib/feedbackContextTracker";

function makeChain(result: { data: any; error: any } = { data: [], error: null }) {
  const chain: any = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    or: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    single: vi.fn(() => Promise.resolve(result)),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    upsert: vi.fn(() => Promise.resolve(result)),
    insert: vi.fn(() => chain),
    update: vi.fn(() => chain),
    delete: vi.fn(() => chain),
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

describe("v1.55.0 — Importação Inteligente de Cardápio (Foto IA + Planilha Excel/CSV)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseActivePlatformSplit.mockReturnValue(DEFAULT_SPLIT);
    mockFrom.mockImplementation(() => makeChain({ data: [], error: null }));
    mockRpc.mockResolvedValue({ data: null, error: null });
  });

  it("1. menuSpreadsheetParser: lê workbook .xlsx real em memória (Pizzas multi-tamanho), lê .csv brasileiro (;) com R$ e gera modelos .xlsx das 3 verticais", () => {
    // 1A: Workbook .xlsx real gerado via SheetJS (Pizzas)
    const wb = buildMenuTemplateWorkbook("pizzas");
    expect(wb.SheetNames).toContain("Cardapio_Pizzas");
    const arr = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
    const parsedXlsx = parseMenuSpreadsheetBuffer(arr, "cardapio-pizzaria.xlsx", "pizzas");

    expect(parsedXlsx.items.length).toBe(2);
    expect(parsedXlsx.items[0]).toMatchObject({
      nome: "Calabresa",
      tipo_item: "sabor",
      preco_broto: 38,
      preco_media: 48,
      preco_grande: 58,
      preco_familia: 74,
    });
    expect(parsedXlsx.items[1]).toMatchObject({
      nome: "Coca-Cola",
      tipo_item: "bebida",
      volume: "2L",
      preco_unico: 14,
    });

    // 1B: CSV brasileiro com separador ';' e preço 'R$ 54,90' (Adegas)
    const csvContent = [
      "Produto;Grupo;Volume;Preço Venda",
      "Heineken 600 ml;Cervejas;600ml;R$ 16,90",
      "Combo Esquenta Caiçara;Combos;1L;R$ 54,90",
    ].join("\n");
    const csvBuf = new TextEncoder().encode(csvContent).buffer;
    const parsedCsv = parseMenuSpreadsheetBuffer(csvBuf, "adega.csv", "adegas");

    expect(parsedCsv.items.length).toBe(2);
    expect(parsedCsv.items[0]).toMatchObject({
      nome: "Heineken 600 ml",
      preco_unico: 16.9,
      volume: "600ml",
    });
    expect(parsedCsv.items[1]).toMatchObject({
      nome: "Combo Esquenta Caiçara",
      preco_unico: 54.9,
    });

    // 1C: Modelos .xlsx de Adegas e Ambulantes válidos
    const wbAdega = buildMenuTemplateWorkbook("adegas");
    const wbAmb = buildMenuTemplateWorkbook("ambulantes");
    expect(wbAdega.SheetNames).toContain("Cardapio_Adegas");
    expect(wbAmb.SheetNames).toContain("Cardapio_Ambulantes");
  });

  it("2. menuImportMatcher: cruza 'Pizza de Calabresa' -> 'Calabresa' e 'Heineken 600 ml' -> 'Heineken 600ml', classifica NOVO_ITEM e deduplica fotos sobrepostas", () => {
    // 2A: Pizzas (com duplicata de fotos sobrepostas + item novo)
    const pizzaMatches = matchImportedMenuItems(
      [
        {
          nome: "Pizza de Calabresa",
          tipo_item: "sabor",
          categoria: "Tradicionais",
          descricao: "",
          volume: "",
          preco_unico: null,
          preco_broto: 36,
          preco_media: null,
          preco_grande: 58,
          preco_familia: null,
          confianca: 0.92,
        },
        {
          nome: "Calabresa",
          tipo_item: "sabor",
          categoria: "Tradicionais",
          descricao: "Muçarela e calabresa",
          volume: "",
          preco_unico: null,
          preco_broto: null,
          preco_media: null,
          preco_grande: 58,
          preco_familia: 74,
          confianca: 0.96,
        },
        {
          nome: "Camarão Caiçara Especial",
          tipo_item: "sabor",
          categoria: "Especiais",
          descricao: "Camarão rosa e catupiry",
          volume: "",
          preco_unico: null,
          preco_broto: null,
          preco_media: null,
          preco_grande: 88,
          preco_familia: null,
          confianca: 0.91,
        },
      ],
      [
        { id: "cat-calabresa", nome: "Calabresa", tipo_item: "sabor", preco_sugerido: 55 },
        { id: "cat-mucarela", nome: "Muçarela", tipo_item: "sabor", preco_sugerido: 50 },
      ],
      "pizzas",
    );

    expect(pizzaMatches.length).toBe(2); // Deduplicou as duas Calabresas!
    const cal = pizzaMatches.find((m) => m.matchedCatalogId === "cat-calabresa");
    expect(cal?.status).toBe("MATCH_PADRAO");
    expect(cal?.preco_broto).toBe(36);
    expect(cal?.preco_familia).toBe(74);
    expect(cal?.descricao).toBe("Muçarela e calabresa");

    const novo = pizzaMatches.find((m) => m.nome.includes("Camarão"));
    expect(novo?.status).toBe("NOVO_ITEM");
    expect(novo?.matchedCatalogId).toBeNull();

    // 2B: Adegas ('Heineken 600 ml' -> 'Heineken 600ml', volume diferente 350ml NÃO casa com 600ml)
    const adegaMatches = matchImportedMenuItems(
      [
        {
          nome: "Cerveja Heineken 600 ml",
          tipo_item: "produto",
          categoria: "Cervejas",
          descricao: "",
          volume: "600ml",
          preco_unico: 15.5,
          preco_broto: null,
          preco_media: null,
          preco_grande: null,
          preco_familia: null,
          confianca: 0.95,
        },
        {
          nome: "Gin Artesanal Ubatuba 750ml",
          tipo_item: "produto",
          categoria: "Destilados",
          descricao: "",
          volume: "750ml",
          preco_unico: 119.9,
          preco_broto: null,
          preco_media: null,
          preco_grande: null,
          preco_familia: null,
          confianca: 0.9,
        },
      ],
      [{ id: "adega-heineken-600", nome: "Heineken 600ml", preco_sugerido: 16 }],
      "adegas",
    );

    expect(adegaMatches[0].status).toBe("MATCH_PADRAO");
    expect(adegaMatches[0].matchedCatalogId).toBe("adega-heineken-600");
    expect(adegaMatches[1].status).toBe("NOVO_ITEM");
  });

  it("3. MenuSmartImportModal: renderiza 2 abas (Foto / Excel), chama menu-ocr-import, exibe Revisão (Do Padrão vs Novos + Bruto/Líquido) e persiste no callback", async () => {
    mockFunctionsInvoke.mockResolvedValue({
      data: {
        items: [
          {
            nome: "Heineken 600 ml",
            tipo_item: "produto",
            categoria: "Cervejas",
            descricao: "",
            volume: "600ml",
            preco_unico: 100,
            preco_broto: null,
            preco_media: null,
            preco_grande: null,
            preco_familia: null,
            confianca: 0.95,
          },
          {
            nome: "Cachaça Artesanal da Praia 700ml",
            tipo_item: "produto",
            categoria: "Destilados",
            descricao: "Envelhecida em carvalho",
            volume: "700ml",
            preco_unico: 60,
            preco_broto: null,
            preco_media: null,
            preco_grande: null,
            preco_familia: null,
            confianca: 0.89,
          },
        ],
      },
      error: null,
    });

    const onApply = vi.fn().mockResolvedValue({ matchedSaved: 1, newSaved: 1 });
    const onClose = vi.fn();

    render(
      <MenuSmartImportModal
        open
        vertical="adegas"
        defaultCatalog={[{ id: "std-heineken", nome: "Heineken 600ml", preco_sugerido: 16 }]}
        onClose={onClose}
        onApplyImport={onApply}
      />,
    );

    expect(screen.getByTestId("smart-import-tab-photo")).toBeInTheDocument();
    expect(screen.getByTestId("smart-import-tab-excel")).toBeInTheDocument();

    // Simula upload de 1 foto do cardápio
    const fakeImg = new File(["fake-jpeg-bytes"], "cardapio.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByTestId("smart-import-gallery-input"), {
      target: { files: [fakeImg] },
    });

    expect(screen.getByTestId("smart-import-photo-thumb-0")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("smart-import-read-photos-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("smart-import-review-step")).toBeInTheDocument();
    });

    expect(mockFunctionsInvoke).toHaveBeenCalledWith(
      "menu-ocr-import",
      expect.objectContaining({
        body: expect.objectContaining({ vertical: "adegas" }),
      }),
    );

    // Placar e valores Bruto -> Líquido dinâmicos (100 * 0.825 = 82,50; 60 * 0.825 = 49,50)
    expect(screen.getByTestId("smart-import-review-summary")).toHaveTextContent(
      "1 do Cardápio Padrão",
    );
    expect(screen.getByTestId("smart-import-review-summary")).toHaveTextContent("1 Itens Novos");
    expect(screen.getByTestId("smart-import-review-step")).toHaveTextContent("Líq. R$ 82,50");
    expect(screen.getByTestId("smart-import-review-step")).toHaveTextContent("Líq. R$ 49,50");

    // Confirma gravação
    fireEvent.click(screen.getByTestId("smart-import-confirm-btn"));
    await waitFor(() => {
      expect(onApply).toHaveBeenCalledTimes(1);
    });
    expect(onApply.mock.calls[0][0]).toHaveLength(2);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("4. Botão 'Importar Cardápio (Foto ou Excel)' presente nas 3 verticais (Pizzas, Adegas e Ambulantes) + SW v96 e higiene estática", async () => {
    // 4A: Pizzas
    const r1 = render(
      <MemoryRouter>
        <PrestadorPizzaCardapioPage overrideProviderUid="provider-uid-hml" />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByTestId("pizza-smart-import-btn")).toHaveTextContent(
        "Importar Cardápio (Foto ou Excel)",
      );
    });
    r1.unmount();

    // 4B: Adegas
    const r2 = render(
      <MemoryRouter>
        <PrestadorAdegaCardapioPage overrideProviderUid="provider-uid-hml" />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByTestId("adega-smart-import-btn")).toHaveTextContent(
        "Importar Cardápio (Foto ou Excel)",
      );
    });
    r2.unmount();

    // 4C: Ambulantes
    const r3 = render(
      <MemoryRouter>
        <AmbulantesCatalogoPage />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByTestId("ambulante-smart-import-btn")).toHaveTextContent(
        "Importar Cardápio (Foto ou Excel)",
      );
    });
    r3.unmount();

    // 4D: SW v96 / v1.55.0 + higiene estática + Edge Function auth guard
    expect(FEEDBACK_APP_VERSION).toBe("v1.57.1");
    expect(FEEDBACK_SW_VERSION).toBe("v101");

    const root = resolve(process.cwd());
    const swSrc = readFileSync(resolve(root, "public/sw.js"), "utf8");
    expect(swSrc).toContain("ubt-v101-prod-20261222");

    const edgeSrc = readFileSync(
      resolve(root, "supabase/functions/menu-ocr-import/index.ts"),
      "utf8",
    );
    expect(edgeSrc).toContain("auth.getUser");
    expect(edgeSrc).toContain("AI_VISION_KEY_MISSING");
    expect(edgeSrc).toContain("GEMINI_API_KEY");
    expect(edgeSrc).toContain("OPENAI_API_KEY");

    for (const relPath of [
      "src/components/MenuSmartImportModal.tsx",
      "src/lib/menuSpreadsheetParser.ts",
      "src/lib/menuImportMatcher.ts",
    ]) {
      const src = readFileSync(resolve(root, relPath), "utf8");
      expect(src).not.toMatch(/window\.alert\s*\(/);
      expect(src).not.toMatch(/window\.confirm\s*\(/);
      expect(src).not.toMatch(/VITE_GEMINI|VITE_OPENAI/);
    }
  });
});
