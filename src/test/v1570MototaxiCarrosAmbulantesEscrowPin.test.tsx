import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import React from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  invoke: vi.fn(),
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
    rpc: (...args: any[]) => mocks.rpc(...args),
    functions: { invoke: (...args: any[]) => mocks.invoke(...args) },
    channel: () => ({ on: () => ({ subscribe: () => ({}) }) }),
    removeChannel: vi.fn(),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "user-test-1" } } }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "user-test-1",
    name: "Usuário Teste HML",
    email: "hml.ambulante@ubt.com.br",
    role: "prestador",
    isLoading: false,
  }),
}));

vi.mock("@/hooks/useCheckoutFeeConfig", () => ({
  useCheckoutFeeConfig: () => ({ creditCardFeePercent: 4.99, loading: false }),
}));

vi.mock("@/components/Payment/CheckoutUniversal", () => ({
  default: () => <div data-testid="checkout-universal-mock">Cartão</div>,
}));

import {
  ESCROW_MAX_PIN_ATTEMPTS,
  formatEscrowPinRpcError,
  isEscrowPaymentHeld,
  isEscrowPaymentReleased,
  sanitizeEscrowPinInput,
} from "@/lib/escrowPin";
import ServiceEscrowPinModal from "@/components/escrow/ServiceEscrowPinModal";
import {
  EscrowCheckoutNotice,
  PrestadorEscrowHeldCard,
  TomadorEscrowPinCard,
} from "@/components/escrow/EscrowPinCards";
import AmbulantePedidoPage from "@/pages/AmbulantePedidoPage";
import AmbulantesGerenciarPedidoPage from "@/pages/AmbulantesGerenciarPedidoPage";
import { AmbulantePedidoProvider } from "@/contexts/AmbulantePedidoContext";

const readRepo = (relPath: string) => readFileSync(resolve(process.cwd(), relPath), "utf8");

function makeChain(result: { data?: any; error?: any }) {
  const promise = Promise.resolve({ data: result.data ?? null, error: result.error ?? null });
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    order: () => chain,
    limit: () => chain,
    update: () => chain,
    insert: () => chain,
    single: () => promise,
    maybeSingle: () => promise,
    then: (onFulfilled: any, onRejected: any) => promise.then(onFulfilled, onRejected),
  };
  return chain;
}

describe("v1.57.0 — Fase 2 Escrow + PIN de 4 dígitos (Mototaxistas, Carros e Ambulantes)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("1. Helpers de escrow distinguem paid_held, liberado via PIN e preservam compatibilidade retroativa com status=paid histórico", () => {
    expect(
      isEscrowPaymentHeld({ status: "completed", payment_status: "paid_held", repasse_liberado: false }),
    ).toBe(true);
    expect(
      isEscrowPaymentReleased({ status: "completed", payment_status: "paid_held", repasse_liberado: false }),
    ).toBe(false);

    // Registro liberado via PIN
    expect(
      isEscrowPaymentHeld({ status: "paid", payment_status: "paid", repasse_liberado: true }),
    ).toBe(false);
    expect(
      isEscrowPaymentReleased({ status: "paid", payment_status: "paid", repasse_liberado: true }),
    ).toBe(true);

    // Registro histórico pré-v1.57.0 (status = paid, payment_status = null, repasse_liberado = false)
    expect(
      isEscrowPaymentHeld({ status: "paid", payment_status: null, repasse_liberado: false }),
    ).toBe(false);
    expect(
      isEscrowPaymentReleased({ status: "paid", payment_status: null, repasse_liberado: false }),
    ).toBe(true);

    // Cancelado nunca é tratado como held ou released
    expect(
      isEscrowPaymentHeld({ status: "cancelled", payment_status: "paid_held", repasse_liberado: false }),
    ).toBe(false);

    expect(sanitizeEscrowPinInput("12a-34b56")).toBe("1234");
    expect(formatEscrowPinRpcError("invalid_pin", 3)).toContain("3 tentativas restantes");
    expect(formatEscrowPinRpcError("pin_locked", 0)).toContain("Limite de 5 tentativas");
    expect(ESCROW_MAX_PIN_ATTEMPTS).toBe(5);
  });

  it("2. ServiceEscrowPinModal valida formato 4 dígitos, bloqueia após 5 tentativas e envia PIN limpo", async () => {
    const onConfirm = vi.fn();
    const { rerender } = render(
      <ServiceEscrowPinModal
        open={true}
        onClose={vi.fn()}
        vertical="mototaxi"
        serviceLabel="Corrida Mototáxi"
        serviceCode="#MTX12345"
        amountLabel="R$ 18,00"
        pinAttempts={1}
        onConfirmPin={onConfirm}
      />,
    );

    const input = screen.getByTestId("service-escrow-pin-input") as HTMLInputElement;
    const submitBtn = screen.getByTestId("service-escrow-pin-submit") as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);

    fireEvent.change(input, { target: { value: "48ab2999" } });
    expect(input.value).toBe("4829");
    expect(submitBtn.disabled).toBe(false);

    fireEvent.click(submitBtn);
    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalledWith("4829");
    });

    rerender(
      <ServiceEscrowPinModal
        open={true}
        onClose={vi.fn()}
        vertical="carro"
        serviceLabel="Corrida Carro"
        pinAttempts={5}
        errorMessage="Limite de 5 tentativas atingido."
        onConfirmPin={onConfirm}
      />,
    );

    expect((screen.getByTestId("service-escrow-pin-input") as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByTestId("service-escrow-pin-error")).toHaveTextContent("Limite de 5 tentativas");
  });

  it("3. Cards compartilhados exibem aviso de pagamento retido, PIN de 4 dígitos por vertical e botão de validação do prestador", () => {
    const onOpenModal = vi.fn();
    render(
      <div>
        <EscrowCheckoutNotice />
        <TomadorEscrowPinCard pin="7391" vertical="mototaxi" amountLabel="R$ 22,00" />
        <TomadorEscrowPinCard pin="5510" vertical="ambulante" amountLabel="R$ 35,00" />
        <PrestadorEscrowHeldCard vertical="carro" amountLabel="R$ 40,00" onOpenPinModal={onOpenModal} />
      </div>,
    );

    expect(screen.getByTestId("escrow-checkout-notice")).toHaveTextContent(
      "Pagamento retido · Liberação somente após informar o PIN ao prestador",
    );
    expect(screen.getAllByTestId("tomador-escrow-pin-value").map((el) => el.textContent)).toEqual([
      "7391",
      "5510",
    ]);
    expect(
      screen.getByText(/para concluir a corrida e liberar o pagamento/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/ao ambulante somente ao receber seu pedido/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("escrow-open-pin-modal-btn"));
    expect(onOpenModal).toHaveBeenCalledTimes(1);
  });

  it("4. Ambulantes Tomador exibe PIN quando paid_held e Prestador libera exclusivamente via RPC confirm_ambulante_pin_and_release_escrow", async () => {
    const heldOrder = {
      id: "11111111-1111-4111-8111-111111111111",
      tomador_id: "user-test-1",
      prestador_id: "user-test-1",
      status: "ready",
      payment_status: "paid_held",
      repasse_liberado: false,
      delivery_pin: "8421",
      pin_attempts: 0,
      modalidade: "entrega",
      subtotal: 25,
      delivery_fee: 5,
      total: 30,
      delivery_address: "Praia Grande, Ubatuba",
      delivery_referencia: "[FAIXA:BEIRA_MAR] Guarda-sol verde",
      created_at: new Date().toISOString(),
      pedido_itens: [],
    };

    mocks.from.mockImplementation((table: string) => {
      if (table === "pedidos") return makeChain({ data: heldOrder });
      if (table === "usuarios") return makeChain({ data: { nome: "Cliente HML" } });
      return makeChain({ data: null });
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={[`/app/ambulantes/pedido/${heldOrder.id}`]}>
        <AmbulantePedidoProvider>
          <Routes>
            <Route path="/app/ambulantes/pedido/:id" element={<AmbulantePedidoPage />} />
          </Routes>
        </AmbulantePedidoProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("tomador-escrow-pin-value")).toHaveTextContent("8421");
    expect(screen.getByTestId("tomador-escrow-held-badge")).toHaveTextContent("Pagamento retido");
    expect(screen.queryByTestId("ambulante-payment-section")).not.toBeInTheDocument();
    unmount();

    // Agora visão do Ambulante (Prestador): deve exibir botão de PIN e rejeitar PIN errado, depois liberar no PIN certo
    let currentOrder = { ...heldOrder };
    mocks.from.mockImplementation((table: string) => {
      if (table === "pedidos") return makeChain({ data: currentOrder });
      if (table === "usuarios") return makeChain({ data: { nome: "Cliente HML" } });
      return makeChain({ data: null });
    });

    mocks.rpc
      .mockResolvedValueOnce({
        data: { ok: false, error: "invalid_pin", pin_attempts: 1, remaining_attempts: 4 },
        error: null,
      })
      .mockImplementationOnce(async () => {
        currentOrder = {
          ...currentOrder,
          status: "paid",
          payment_status: "paid",
          repasse_liberado: true,
        };
        return {
          data: { ok: true, status: "paid", payment_status: "paid", repasse_liberado: true },
          error: null,
        };
      });
    mocks.invoke.mockResolvedValue({ data: { success: true, dispatched: true }, error: null });

    render(
      <MemoryRouter initialEntries={[`/app/prestador/ambulantes/pedido/${heldOrder.id}`]}>
        <Routes>
          <Route
            path="/app/prestador/ambulantes/pedido/:id"
            element={<AmbulantesGerenciarPedidoPage />}
          />
        </Routes>
      </MemoryRouter>,
    );

    const openBtn = await screen.findByTestId("escrow-open-pin-modal-btn");
    expect(screen.queryByText(/Confirmar Entrega \/ Retirada/i)).not.toBeInTheDocument();

    fireEvent.click(openBtn);
    const pinInput = screen.getByTestId("service-escrow-pin-input");
    fireEvent.change(pinInput, { target: { value: "0000" } });
    fireEvent.click(screen.getByTestId("service-escrow-pin-submit"));

    expect(await screen.findByTestId("service-escrow-pin-error")).toHaveTextContent(
      "4 tentativas restantes",
    );

    fireEvent.change(pinInput, { target: { value: "8421" } });
    fireEvent.click(screen.getByTestId("service-escrow-pin-submit"));

    await waitFor(() => {
      expect(mocks.rpc).toHaveBeenCalledWith("confirm_ambulante_pin_and_release_escrow", {
        p_pedido_id: heldOrder.id,
        p_pin: "8421",
      });
    });

    await waitFor(() => {
      expect(mocks.invoke).toHaveBeenCalledWith("nfse-order-dispatch", {
        body: { categoria: "ambulantes", pedido_id: heldOrder.id },
      });
    });

    expect(await screen.findByTestId("prestador-escrow-released-badge")).toHaveTextContent(
      "Repasse liberado via PIN",
    );
  });

  it("5. Contrato DDL puro, Edge Functions (escrow + fail-closed HML), Admin Financeiro e SW v100", () => {
    const migrationSql = readRepo(
      "supabase/migrations/20261222020000_mototaxi_carros_ambulantes_escrow_pin.sql",
    );
    const gatewaySrc = readRepo("supabase/functions/payment-gateway/index.ts");
    const webhookSrc = readRepo("supabase/functions/payment-webhook/index.ts");
    const nfseDispatchSrc = readRepo("supabase/functions/nfse-order-dispatch/index.ts");
    const adminFinanceiroSrc = readRepo("src/pages/admin/AdminFinanceiroPage.tsx");
    const swSrc = readRepo("public/sw.js");
    const indexHtml = readRepo("index.html");

    // Migration 100% DDL pura (zero INSERT de dados/seeds)
    expect(migrationSql).not.toMatch(/\bINSERT\s+INTO\b/i);
    expect(migrationSql).toContain("ALTER TABLE public.mototaxi_corridas");
    expect(migrationSql).toContain("ALTER TABLE public.carro_corridas");
    expect(migrationSql).toContain("ALTER TABLE public.pedidos");
    expect(migrationSql).toContain("public.guard_escrow_pin_direct_update()");
    expect(migrationSql).toContain("public.confirm_mototaxi_pin_and_release_escrow");
    expect(migrationSql).toContain("public.confirm_carro_pin_and_release_escrow");
    expect(migrationSql).toContain("public.confirm_ambulante_pin_and_release_escrow");
    expect(migrationSql).toContain("NOTIFY pgrst, 'reload schema'");

    // payment-gateway & payment-webhook mantêm escrow paid_held + PIN + fail-closed HML
    expect(gatewaySrc).toContain('["mototaxi", "carro", "ambulante", "barcos"]');
    expect(gatewaySrc).toContain("simulate_hml_mototaxi_pix_approval");
    expect(gatewaySrc).toContain("simulate_hml_carro_pix_approval");
    expect(gatewaySrc).toContain("simulate_hml_ambulante_pix_approval");
    expect(gatewaySrc).toContain('supabaseUrl.includes("bfqidoduceusbqlnrsol")');
    expect(webhookSrc).toContain('payment_status: alreadyReleased ? "paid" : "paid_held"');

    // nfse-order-dispatch suporta mototaxi, carro e ambulante com trava repasse_liberado
    expect(nfseDispatchSrc).toContain('ordersTable: "mototaxi_corridas"');
    expect(nfseDispatchSrc).toContain('ordersTable: "carro_corridas"');
    expect(nfseDispatchSrc).toContain('ordersTable: "pedidos"');
    expect(nfseDispatchSrc).toContain("isPaid && isStatusPaid && isReleased");

    // Admin Financeiro exibe badge de Escrow sem quebrar KPIs
    expect(adminFinanceiroSrc).toContain("🔒 Retido (PIN)");
    expect(adminFinanceiroSrc).toContain("✅ Liberado");

    // SW v100
    expect(swSrc).toContain("ubt-v101-prod-20261222");
    expect(indexHtml).toContain("/sw.js?v=20261222_v101");
  });
});
