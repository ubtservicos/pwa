import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const mockFrom = vi.fn();
const mockOrderCountRef = { current: 0 };

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (table: string) => mockFrom(table),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "user-pizza-guide-1" } } }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "user-pizza-guide-1",
    name: "Cliente Guia UBT",
    email: "guia@ubt.app",
    role: "usuario",
    isLoading: false,
  }),
}));

vi.mock("@/hooks/useCheckoutFeeConfig", () => ({
  useCheckoutFeeConfig: () => ({ creditCardFeePercent: 4.99, loading: false }),
}));

vi.mock("@/components/UBTMap", () => ({
  UBTMap: ({ children }: any) => <div data-testid="mock-ubt-map">{children}</div>,
  default: ({ children }: any) => <div data-testid="mock-ubt-map">{children}</div>,
  UBATUBA_CENTER: { lat: -23.4336, lng: -45.0838 },
  isValidLatLng: () => true,
}));

vi.mock("@vis.gl/react-google-maps", () => ({
  AdvancedMarker: ({ children }: any) => <div>{children}</div>,
}));

import {
  PIZZA_INSTRUCTION_STEPS,
  PIZZA_INSTRUCTIONS_MAX_AUTO_ORDERS,
  getPizzaInstructionsSessionKey,
  shouldAutoOpenPizzaInstructions,
} from "@/lib/pizzaInstructionsPolicy";
import PizzasDiscoveryPage from "@/pages/PizzasDiscoveryPage";
import PizzaCatalogPage from "@/pages/PizzaCatalogPage";
import { clearPizzaCartForStore } from "@/lib/pizzaCart";

function makeChain(result: { data?: any; count?: number | null; error?: any }) {
  const ch: any = {
    select: vi.fn(() => ch),
    eq: vi.fn(() => ch),
    in: vi.fn(() => ch),
    neq: vi.fn(() => ch),
    order: vi.fn(() => ch),
    limit: vi.fn(() => ch),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    single: vi.fn(() => Promise.resolve(result)),
    then: (resolve: any, reject?: any) => Promise.resolve(result).then(resolve, reject),
  };
  return ch;
}

const SAMPLE_STORE = {
  user_id: "store-guide-1",
  nome_fantasia: "Pizzaria Itaguá Guide",
  rua: "Av. Leovigildo",
  numero: "100",
  bairro: "Itaguá",
  cidade: "Ubatuba",
  latitude: -23.44,
  longitude: -45.07,
  online: true,
  aceita_entrega: true,
  aceita_retirada: true,
  taxa_entrega: 10,
  aviso_frete_ativo: false,
  horario_funcionamento: "18h às 23h",
  tempo_medio_preparo_min: 35,
  permite_meio_a_meio: true,
  tamanhos_ativos: ["broto", "media", "grande", "familia"],
  multiplicador_broto: 0.65,
  multiplicador_media: 0.85,
  multiplicador_familia: 1.25,
  avaliacao_media: 4.9,
  total_avaliacoes: 12,
};

function setupSupabaseMocks() {
  mockFrom.mockImplementation((table: string) => {
    if (table === "pizza_pedidos") {
      return makeChain({ data: null, count: mockOrderCountRef.current, error: null });
    }
    if (table === "prestador_pizza") {
      return makeChain({ data: [SAMPLE_STORE], error: null });
    }
    if (table === "prestador_pizza_cardapio_config") {
      return makeChain({ data: [], error: null });
    }
    if (table === "pizza_catalogo_itens") {
      return makeChain({ data: [], error: null });
    }
    return makeChain({ data: [], error: null });
  });
}

describe("v1.40.1 — Modal de Instruções do Pedido de Pizza (6 passos, auto-abertura < 5 pedidos e botão Instruções)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
    clearPizzaCartForStore();
    mockOrderCountRef.current = 0;
    setupSupabaseMocks();
  });

  it("1. Policy pura: abre automaticamente para 0..4 pedidos na 1ª vez da sessão e nunca para >= 5 pedidos ou já exibido na sessão", () => {
    expect(PIZZA_INSTRUCTIONS_MAX_AUTO_ORDERS).toBe(5);
    expect(PIZZA_INSTRUCTION_STEPS).toHaveLength(6);

    expect(shouldAutoOpenPizzaInstructions(0, false)).toBe(true);
    expect(shouldAutoOpenPizzaInstructions(4, false)).toBe(true);
    expect(shouldAutoOpenPizzaInstructions(5, false)).toBe(false);
    expect(shouldAutoOpenPizzaInstructions(8, false)).toBe(false);

    expect(shouldAutoOpenPizzaInstructions(0, true)).toBe(false);
    expect(shouldAutoOpenPizzaInstructions(4, true)).toBe(false);

    expect(getPizzaInstructionsSessionKey("user-123")).toBe(
      "ubt_pizza_instructions_seen_session_v1:user-123",
    );
    expect(getPizzaInstructionsSessionKey(null)).toBe(
      "ubt_pizza_instructions_seen_session_v1:anon",
    );
  });

  it("2. orderCount = 0 e orderCount = 4: abre automaticamente no onload exibindo os 6 passos exatos e a nota da regra dos 5 pedidos", async () => {
    for (const count of [0, 4]) {
      window.sessionStorage.clear();
      mockOrderCountRef.current = count;

      const { unmount } = render(
        <MemoryRouter initialEntries={["/app/pizzas"]}>
          <PizzasDiscoveryPage />
        </MemoryRouter>,
      );

      const modal = await screen.findByTestId("pizza-instructions-modal");
      expect(modal).toBeInTheDocument();
      expect(screen.getByText("Como pedir sua pizza na UBT")).toBeInTheDocument();
      expect(screen.getByText("Em 6 passos rápidos, do sabor até a entrega")).toBeInTheDocument();

      expect(screen.getByTestId("pizza-instruction-step-1")).toHaveTextContent(
        "Escolha todos os sabores que você quer.",
      );
      expect(screen.getByTestId("pizza-instruction-step-2")).toHaveTextContent(
        "Defina o tamanho de cada sabor escolhido.",
      );
      expect(screen.getByTestId("pizza-instruction-step-3")).toHaveTextContent(
        "Organize o que será meio-a-meio e quais serão inteiras do mesmo sabor.",
      );
      expect(screen.getByTestId("pizza-instruction-step-4")).toHaveTextContent(
        "Defina se você quer borda recheada ou não.",
      );
      expect(screen.getByTestId("pizza-instruction-step-5")).toHaveTextContent(
        "Escolha suas bebidas.",
      );
      expect(screen.getByTestId("pizza-instruction-step-6")).toHaveTextContent(
        "Peça para entregar ou retirar no balcão.",
      );

      expect(screen.getByTestId("pizza-instructions-auto-rule-note")).toHaveTextContent(
        /primeiros 5 pedidos/i,
      );

      // Fecha pelo CTA principal
      fireEvent.click(screen.getByTestId("pizza-instructions-confirm-btn"));
      await waitFor(() => {
        expect(screen.queryByTestId("pizza-instructions-modal")).not.toBeInTheDocument();
      });

      unmount();
    }
  });

  it("3. orderCount = 5 e orderCount = 8: NÃO abre automaticamente no onload, mas clicar no botão 'Instruções' reabre imediatamente", async () => {
    for (const count of [5, 8]) {
      window.sessionStorage.clear();
      mockOrderCountRef.current = count;

      const { unmount } = render(
        <MemoryRouter initialEntries={["/app/pizzas"]}>
          <PizzasDiscoveryPage />
        </MemoryRouter>,
      );

      // Aguarda renderização da página e garante que não abriu automaticamente
      await waitFor(() => {
        expect(screen.getByTestId("pizza-instructions-btn")).toBeInTheDocument();
      });
      // Pequeno ciclo de microtasks para garantir conclusão do efeito de contagem
      await waitFor(() => {
        expect(mockFrom).toHaveBeenCalledWith("pizza_pedidos");
      });
      expect(screen.queryByTestId("pizza-instructions-modal")).not.toBeInTheDocument();

      // Reabertura manual pelo botão Instruções
      fireEvent.click(screen.getByTestId("pizza-instructions-btn"));
      expect(await screen.findByTestId("pizza-instructions-modal")).toBeInTheDocument();
      expect(screen.getByText("Como pedir sua pizza na UBT")).toBeInTheDocument();

      // Fecha pelo botão X
      fireEvent.click(screen.getByTestId("pizza-instructions-close-btn"));
      await waitFor(() => {
        expect(screen.queryByTestId("pizza-instructions-modal")).not.toBeInTheDocument();
      });

      unmount();
    }
  });

  it("4. Sem duplicidade na mesma sessão: abrir/fechar em /app/pizzas não reabre automaticamente ao entrar em /app/pizzas/:id, mas botão 'Instruções' do Wizard reabre manualmente", async () => {
    mockOrderCountRef.current = 1;

    // 1) Entra em /app/pizzas -> abre automaticamente
    const discovery = render(
      <MemoryRouter initialEntries={["/app/pizzas"]}>
        <PizzasDiscoveryPage />
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("pizza-instructions-modal")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("pizza-instructions-confirm-btn"));
    await waitFor(() => {
      expect(screen.queryByTestId("pizza-instructions-modal")).not.toBeInTheDocument();
    });
    discovery.unmount();

    // 2) Na mesma sessão, entra em /app/pizzas/store-guide-1 -> NÃO reabre automaticamente
    mockFrom.mockImplementation((table: string) => {
      if (table === "pizza_pedidos") {
        return makeChain({ data: null, count: mockOrderCountRef.current, error: null });
      }
      if (table === "prestador_pizza") {
        return makeChain({ data: SAMPLE_STORE, error: null });
      }
      return makeChain({ data: [], error: null });
    });

    render(
      <MemoryRouter initialEntries={["/app/pizzas/store-guide-1"]}>
        <Routes>
          <Route path="/app/pizzas/:prestadorId" element={<PizzaCatalogPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const wizardBtn = await screen.findByTestId("pizza-instructions-btn");
    expect(wizardBtn).toHaveTextContent("Instruções");
    await waitFor(() => {
      expect(mockFrom).toHaveBeenCalledWith("pizza_pedidos");
    });
    expect(screen.queryByTestId("pizza-instructions-modal")).not.toBeInTheDocument();

    // Clicar em "Instruções" no Wizard reabre imediatamente
    fireEvent.click(wizardBtn);
    expect(await screen.findByTestId("pizza-instructions-modal")).toBeInTheDocument();
  });

  it("5. Layout mobile-first sem cortes (max-h-[90dvh] flex flex-col overflow-hidden) e zero window.alert/window.confirm", async () => {
    mockOrderCountRef.current = 0;

    render(
      <MemoryRouter initialEntries={["/app/pizzas"]}>
        <PizzasDiscoveryPage />
      </MemoryRouter>,
    );

    const modal = await screen.findByTestId("pizza-instructions-modal");
    expect(modal.className).toContain("max-h-[90dvh]");
    expect(modal.className).toContain("flex");
    expect(modal.className).toContain("flex-col");
    expect(modal.className).toContain("overflow-hidden");

    const modalSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/pizza/PizzaInstructionsModal.tsx"),
      "utf8",
    );
    const hookSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/hooks/usePizzaInstructionsModal.ts"),
      "utf8",
    );

    expect(modalSrc).toContain("flex-1 min-h-0 overflow-y-auto");
    expect(modalSrc).toContain("shrink-0");
    expect(modalSrc).not.toMatch(/window\.(alert|confirm)\s*\(/);
    expect(hookSrc).not.toMatch(/window\.(alert|confirm)\s*\(/);
  });
});
