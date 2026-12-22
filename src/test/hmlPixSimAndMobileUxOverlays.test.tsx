import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const { invokeMock, toastSuccessMock, toastErrorMock, mockFrom, mockUserState } = vi.hoisted(
  () => ({
    invokeMock: vi.fn(),
    toastSuccessMock: vi.fn(),
    toastErrorMock: vi.fn(),
    mockFrom: vi.fn(),
    mockUserState: {
      current: {
        uid: "cliente-hml-3",
        name: "Cliente Morador HML",
        email: "hml.cliente@ubt.com.br",
        role: "usuario",
        status: "active",
        isLoading: false,
      } as any,
    },
  }),
);

vi.mock("sonner", () => ({
  toast: {
    success: toastSuccessMock,
    error: toastErrorMock,
    info: vi.fn(),
  },
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: mockFrom,
    functions: { invoke: invokeMock },
    channel: () => ({
      on: () => ({ subscribe: () => ({}) }),
    }),
    removeChannel: vi.fn(),
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: { session: { user: { email: "hml.cliente@ubt.com.br" } } },
      }),
      onAuthStateChange: vi.fn().mockReturnValue({
        data: { subscription: { unsubscribe: vi.fn() } },
      }),
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => mockUserState.current,
}));

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({
    context: {
      user_id: mockUserState.current.uid,
      email: mockUserState.current.email,
      nome: mockUserState.current.name,
      global_role: "usuario",
      is_super_admin: false,
      is_cnpj: false,
      estabelecimento_memberships: [],
      association_memberships: [],
    },
    loading: false,
  }),
}));

vi.mock("@/hooks/useCheckoutFeeConfig", () => ({
  useCheckoutFeeConfig: () => ({ creditCardFeePercent: 4.99 }),
}));

import PizzaPedidoPage from "@/pages/PizzaPedidoPage";
import { HmlHeaderAvatarButton } from "@/components/hml/HmlHeaderAvatarButton";
import {
  HML_FOUNDER_EMAIL,
  HML_PROJECT_REF,
  PROD_PROJECT_REF,
} from "@/lib/hmlOnlyGate";
import { FEEDBACK_APP_VERSION, FEEDBACK_SW_VERSION } from "@/lib/feedbackContextTracker";

function makeChain(result: { data: any; error: any }) {
  const chain: any = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    single: vi.fn(() => Promise.resolve(result)),
    then: (res: any) => Promise.resolve(result).then(res),
  };
  return chain;
}

describe("v1.51.1 — Simular PIX HML (Cliente Autenticado) + 4 Ajustes Mobile/UX + SW v83", () => {
  const originalLocation = window.location;

  beforeEach(() => {
    vi.clearAllMocks();
    mockUserState.current = {
      uid: "cliente-hml-3",
      name: "Cliente Morador HML",
      email: "hml.cliente@ubt.com.br",
      role: "usuario",
      status: "active",
      isLoading: false,
    };
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: originalLocation,
    });
  });

  it("1. Cliente autenticado em HML (hml.cliente@ubt.com.br) consegue simular PIX no próprio pedido, recebe confirmação + PIN, exibe toast de erro em falha e fica oculto em PROD", async () => {
    let pedidoPaid = false;
    mockFrom.mockImplementation((table: string) => {
      if (table === "pizza_pedidos") {
        return makeChain({
          data: {
            id: "pedido-pizza-hml-1",
            prestador_id: "store-1",
            modalidade: "entrega",
            endereco_entrega: "Rua Ubatuba, 100",
            observacoes: null,
            subtotal: 64,
            taxa_entrega: 6,
            total: 70,
            status: pedidoPaid ? "confirmed" : "pending",
            payment_status: pedidoPaid ? "paid" : "pending",
            payment_method: pedidoPaid ? "pix" : null,
            pix_copy_paste: null,
            mp_payment_id: null,
            delivery_pin: "4829",
            created_at: "2026-12-16T12:00:00Z",
            pizza_pedido_itens: [],
          },
          error: null,
        });
      }
      if (table === "prestador_pizza") {
        return makeChain({
          data: { nome_fantasia: "Teste Pizzaria", cidade: "Ubatuba" },
          error: null,
        });
      }
      return makeChain({ data: null, error: null });
    });

    // A) Ambiente HML -> botão visível mesmo para cliente comum (persona #3)
    vi.stubEnv("VITE_SUPABASE_URL", `https://${HML_PROJECT_REF}.supabase.co`);
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...originalLocation, hostname: "ubt-homologacao.vercel.app" },
    });

    // Primeiro testa erro -> toast.error explícito (zero falha silenciosa)
    invokeMock.mockResolvedValueOnce({
      data: { success: false, error: "erro_simulado_teste", message: "Erro simulado de teste" },
      error: null,
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={["/app/pizzas/pedido/pedido-pizza-hml-1"]}>
        <Routes>
          <Route path="/app/pizzas/pedido/:id" element={<PizzaPedidoPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const simBtn = await screen.findByTestId("pizza-hml-simulate-pix-btn");
    fireEvent.click(simBtn);

    await waitFor(() => {
      expect(toastErrorMock).toHaveBeenCalledWith("Erro simulado de teste");
    });

    // Agora testa sucesso -> pagamento confirmado + PIN + toast.success
    invokeMock.mockImplementationOnce(async () => {
      pedidoPaid = true;
      return {
        data: {
          ok: true,
          success: true,
          payment_status: "paid",
          status: "confirmed",
          delivery_pin: "4829",
        },
        error: null,
      };
    });

    fireEvent.click(simBtn);

    await waitFor(() => {
      expect(toastSuccessMock).toHaveBeenCalledWith(
        expect.stringContaining("Pagamento PIX simulado"),
      );
      expect(screen.queryByTestId("pizza-hml-simulate-pix-btn")).toBeNull();
    });
    unmount();

    // B) Ambiente PROD -> botão NÃO renderiza (fail-closed)
    pedidoPaid = false;
    vi.stubEnv("VITE_SUPABASE_URL", `https://${PROD_PROJECT_REF}.supabase.co`);
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...originalLocation, hostname: "ubtservicos.vercel.app" },
    });

    render(
      <MemoryRouter initialEntries={["/app/pizzas/pedido/pedido-pizza-hml-1"]}>
        <Routes>
          <Route path="/app/pizzas/pedido/:id" element={<PizzaPedidoPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText("Teste Pizzaria");
    expect(screen.queryByTestId("pizza-hml-simulate-pix-btn")).toBeNull();
  });

  it("2. HmlHeaderAvatarButton renderiza anel âmbar em HML para fundador/token e retorna null em Produção", () => {
    mockUserState.current = {
      uid: "founder-1",
      name: "Felipe Santander",
      email: HML_FOUNDER_EMAIL,
      role: "admin",
      status: "active",
      isLoading: false,
    };

    const { rerender } = render(
      <HmlHeaderAvatarButton
        envOverride={{
          supabaseUrl: `https://${HML_PROJECT_REF}.supabase.co`,
          hostname: "ubt-homologacao.vercel.app",
        }}
      />,
    );
    const btn = screen.getByTestId("hml-header-persona-avatar-btn");
    expect(btn.className).toContain("ring-amber-400");

    rerender(
      <HmlHeaderAvatarButton
        envOverride={{
          supabaseUrl: `https://${PROD_PROJECT_REF}.supabase.co`,
          hostname: "ubtservicos.vercel.app",
        }}
      />,
    );
    expect(screen.queryByTestId("hml-header-persona-avatar-btn")).toBeNull();
  });

  it("3. Contratos estáticos: BottomNav safe-area, EstabelecimentoHome respiro + DESPACHO responsivo, payment-gateway fail-closed e SW v83", () => {
    const bottomNavSrc = readFileSync(
      resolve(process.cwd(), "src/components/app/BottomNav.tsx"),
      "utf-8",
    );
    const bottomNavLightSrc = readFileSync(
      resolve(process.cwd(), "src/components/prestador/BottomNavLight.tsx"),
      "utf-8",
    );
    const estabBottomNavSrc = readFileSync(
      resolve(process.cwd(), "src/components/estabelecimento/EstabelecimentoBottomNav.tsx"),
      "utf-8",
    );
    expect(bottomNavSrc).toContain("env(safe-area-inset-bottom)");
    expect(bottomNavLightSrc).toContain("env(safe-area-inset-bottom)");
    expect(estabBottomNavSrc).toContain("env(safe-area-inset-bottom)");

    const estabHomeSrc = readFileSync(
      resolve(process.cwd(), "src/pages/estabelecimento/EstabelecimentoHomePage.tsx"),
      "utf-8",
    );
    expect(estabHomeSrc).toContain("pt-12");
    expect(estabHomeSrc).toContain("HmlHeaderAvatarButton");
    expect(estabHomeSrc).toContain("flex-col sm:flex-row");

    const pgSrc = readFileSync(
      resolve(process.cwd(), "supabase/functions/payment-gateway/index.ts"),
      "utf-8",
    );
    expect(pgSrc).toContain("bfqidoduceusbqlnrsol");
    expect(pgSrc).toContain("xqujubbqcfqxkfczbidq");
    expect(pgSrc).toContain("isOrderOwner");
    expect(pgSrc).toContain("delivery_pin");

    const swSrc = readFileSync(resolve(process.cwd(), "public/sw.js"), "utf-8");
    const htmlSrc = readFileSync(resolve(process.cwd(), "index.html"), "utf-8");
    expect(swSrc).toContain("ubt-v100-prod-20261222");
    expect(htmlSrc).toContain("sw.js?v=20261222_v100");
    expect(FEEDBACK_APP_VERSION).toBe("v1.57.0");
    expect(FEEDBACK_SW_VERSION).toBe("v100");
  });
});
