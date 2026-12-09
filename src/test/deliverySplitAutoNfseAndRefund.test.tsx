import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const { mockFrom, mockRpc, mockFunctionsInvoke, mockStorageCreateSignedUrl } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
  mockFunctionsInvoke: vi.fn(),
  mockStorageCreateSignedUrl: vi.fn(),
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
        createSignedUrl: mockStorageCreateSignedUrl,
      })),
    },
  },
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

import { computeDeliverySplit } from "@/lib/checkoutPricing";
import { computeDeliverySplit as splitEngineComputeDeliverySplit } from "@/lib/finance/splitEngine";
import { NFSE_DEFAULT_CONFIG } from "@/lib/nfseNacional";
import AdminNfseNacionalPage from "@/pages/admin/AdminNfseNacionalPage";

function makeQueryChain(result: { data?: any; error?: any }) {
  const chain: any = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    single: vi.fn(() => Promise.resolve(result)),
    then: (resolve: any, reject?: any) => Promise.resolve(result).then(resolve, reject),
  };
  return chain;
}

describe("v1.39.0 — Motor Mercado Pago Delivery (Frete 100% Estabelecimento, Split Dinâmico, Auto NFS-e, Refund e Labels)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("1. computeDeliverySplit: Frete 100% Estabelecimento, comissão UBT dinâmica exclusiva sobre subtotal_produtos (10%, 12%, 8%), Pix 0% e Cartão gross-up 4,99%", () => {
    expect(splitEngineComputeDeliverySplit).toBe(computeDeliverySplit);

    // 1A. PIX: subtotal R$ 100 + frete R$ 12 @ 10% UBT -> UBT = R$ 10,00 | Estabelecimento = R$ 90,00 + R$ 12,00 = R$ 102,00
    const pix10 = computeDeliverySplit({
      subtotal: 100,
      taxaEntrega: 12,
      ubtFeePercent: 10,
      cardFeePercent: 4.99,
      paymentMethod: "pix",
    });
    expect(pix10.baseAmount).toBe(112);
    expect(pix10.cardFeeAmount).toBe(0);
    expect(pix10.chargedAmount).toBe(112);
    expect(pix10.applicationFeeAmount).toBe(10);
    expect(pix10.providerProductsAmount).toBe(90);
    expect(pix10.providerTotalAmount).toBe(102);
    expect(pix10.nfseServiceBaseAmount).toBe(10);
    expect(pix10.nfseFreteInformativo).toBe(12);
    const sumUbtPix10 = Number(
      (
        pix10.ubtProfitAmount +
        pix10.padrinhoPrestadorAmount +
        pix10.padrinhoTomadorAmount +
        pix10.comunidadeAmount +
        pix10.premioTrabalhadorAmount +
        pix10.premioConsumidorAmount
      ).toFixed(2),
    );
    expect(sumUbtPix10).toBe(10);
    expect(Number((pix10.providerTotalAmount + pix10.applicationFeeAmount).toFixed(2))).toBe(112);

    // 1B. Cartão (4,99% gross-up): cliente paga gross-up sobre R$ 112,00; UBT continua R$ 10,00 e Loja continua R$ 102,00
    const card10 = computeDeliverySplit({
      subtotal: 100,
      taxaEntrega: 12,
      ubtFeePercent: 10,
      cardFeePercent: 4.99,
      paymentMethod: "card",
    });
    expect(card10.baseAmount).toBe(112);
    expect(card10.chargedAmount).toBe(117.88);
    expect(card10.cardFeeAmount).toBe(5.88);
    expect(card10.applicationFeeAmount).toBe(10);
    expect(card10.providerTotalAmount).toBe(102);
    expect(card10.nfseServiceBaseAmount).toBe(10);

    // 1C. Taxa UBT dinâmica 12% sobre subtotal R$ 100 + frete R$ 12 -> UBT = R$ 12,00 | Loja = R$ 88,00 + R$ 12,00 = R$ 100,00
    const pix12 = computeDeliverySplit({
      subtotal: 100,
      taxaEntrega: 12,
      ubtFeePercent: 12,
      paymentMethod: "pix",
    });
    expect(pix12.applicationFeeAmount).toBe(12);
    expect(pix12.providerProductsAmount).toBe(88);
    expect(pix12.providerTotalAmount).toBe(100);
    expect(pix12.ubtProfitAmount).toBe(9.5);

    // 1D. Taxa UBT dinâmica 8% com valor fracionado (subtotal 33,33 + frete 7,50): soma exata em centavos sem erro de arredondamento
    const frac8 = computeDeliverySplit({
      subtotal: 33.33,
      taxaEntrega: 7.5,
      ubtFeePercent: 8,
      paymentMethod: "pix",
    });
    expect(frac8.baseAmount).toBe(40.83);
    expect(frac8.applicationFeeAmount).toBe(2.67);
    expect(frac8.providerProductsAmount).toBe(30.66);
    expect(frac8.providerTotalAmount).toBe(38.16);
    expect(Number((frac8.providerTotalAmount + frac8.applicationFeeAmount).toFixed(2))).toBe(40.83);
    const sumUbtFrac8 = Number(
      (
        frac8.ubtProfitAmount +
        frac8.padrinhoPrestadorAmount +
        frac8.padrinhoTomadorAmount +
        frac8.comunidadeAmount +
        frac8.premioTrabalhadorAmount +
        frac8.premioConsumidorAmount
      ).toFixed(2),
    );
    expect(sumUbtFrac8).toBe(frac8.applicationFeeAmount);
  });

  it("2. payment-gateway/index.ts: corrige Bug A & Bug B em Pizza/Adega, lê taxa dinâmica de nfse_config_fiscal e isenta frete da comissão UBT", () => {
    const gatewaySrc = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/functions/payment-gateway/index.ts"),
      "utf8",
    );
    // Lê taxa_intermediacao_padrao_pct dinamicamente de nfse_config_fiscal
    expect(gatewaySrc).toContain('.from("nfse_config_fiscal")');
    expect(gatewaySrc).toContain("taxa_intermediacao_padrao_pct");
    // Frete isento de comissão UBT: subtotalProdutosCents = safeBaseCents - safeFreightCents
    expect(gatewaySrc).toContain("const subtotalProdutosCents = safeBaseCents - safeFreightCents;");
    expect(gatewaySrc).toContain("const applicationFeeCents = Math.round(subtotalProdutosCents * (safeUbtFeePct / 100));");
    expect(gatewaySrc).toContain("const prestadorCents = providerProductsCents + safeFreightCents;");
    // Bug A & Bug B: aceita create_pizza_pix_charge / create_adega_pix_charge sem amount e sem payment_attempt_id obrigatório
    expect(gatewaySrc).toContain("isDeliveryOrderService && !hasExplicitAmount");
    expect(gatewaySrc).toContain("delivery_pix_auto");
    // Persiste subtotal_produtos, taxa_entrega e taxa_ubt_pct_aplicada em pagamentos_split
    expect(gatewaySrc).toContain("subtotal_produtos: input.split.subtotal_produtos");
    expect(gatewaySrc).toContain("taxa_entrega: input.split.taxa_entrega");
    expect(gatewaySrc).toContain("taxa_ubt_pct_aplicada: input.split.taxa_ubt_pct_aplicada");
    // Atualiza taxa_ubt_valor em pizza_pedidos e adega_pedidos
    expect(gatewaySrc).toContain("taxa_ubt_valor: split.application_fee");
  });

  it("3. nfse-order-dispatch + UIs de conclusão: gatilho estrito paid+completed, Tomador=Cliente (CPF), pending_tomador_cpf não-bloqueante e fire-and-forget", () => {
    const dispatchSrc = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/functions/nfse-order-dispatch/index.ts"),
      "utf8",
    );
    expect(dispatchSrc).toContain('String(order.payment_status || "").toLowerCase() === "paid"');
    expect(dispatchSrc).toContain('String(order.status || "").toLowerCase() === "completed"');
    expect(dispatchSrc).toContain('reason: "not_eligible"');
    expect(dispatchSrc).toContain("`${serviceType}_pedido:${order.id}`");
    expect(dispatchSrc).toContain('reason: "pending_tomador_cpf"');
    expect(dispatchSrc).toContain('tomador_tipo: "cpf"');
    expect(dispatchSrc).toContain("valor_frete_retido: valorFreteInformativo");
    expect(dispatchSrc).toContain("valor_servico_nfse: valorServicoNfse");
    expect(dispatchSrc).toContain('categoriasIsentas.add("arte_cultura")');

    // Fire-and-forget nos 2 pontos de conclusão de delivery
    const estabHomeSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/estabelecimento/EstabelecimentoHomePage.tsx"),
      "utf8",
    );
    expect(estabHomeSrc).toContain('supabase.functions');
    expect(estabHomeSrc).toContain('"nfse-order-dispatch"');

    const driverPanelSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/entregador/EntregadorMultiStorePanel.tsx"),
      "utf8",
    );
    expect(driverPanelSrc).toContain('"nfse-order-dispatch"');
  });

  it("4. refund/index.ts + payment-webhook/index.ts + AdminDisputesPage.tsx: estorno real MP, reversão do ledger, atualização do pedido e cancelamento e101101", () => {
    const refundSrc = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/functions/refund/index.ts"),
      "utf8",
    );
    expect(refundSrc).toContain("requireSuperAdminOrServiceRole");
    expect(refundSrc).toContain("/refunds");
    expect(refundSrc).toContain("reverse_split_ledger_for_payment");
    expect(refundSrc).toContain("nfse-cancelar");
    expect(refundSrc).toContain('payment_status: "refunded"');

    const webhookSrc = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/functions/payment-webhook/index.ts"),
      "utf8",
    );
    expect(webhookSrc).toContain("nfse-cancelar");
    expect(webhookSrc).toContain("nfse_dispatch_status");
    expect(webhookSrc).toContain('ordersTable =');

    const disputesSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/admin/AdminDisputesPage.tsx"),
      "utf8",
    );
    expect(disputesSrc).toContain("supabase.auth.getSession()");
    expect(disputesSrc).toContain("/functions/v1/refund");

    // Migration SQL idempotente
    const migSrc = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/20261209030000_mp_delivery_split_and_auto_nfse.sql"),
      "utf8",
    );
    expect(migSrc).toContain("ADD COLUMN IF NOT EXISTS subtotal_produtos");
    expect(migSrc).toContain("ADD COLUMN IF NOT EXISTS taxa_entrega");
    expect(migSrc).toContain("ADD COLUMN IF NOT EXISTS taxa_ubt_pct_aplicada");
    expect(migSrc).toContain("ADD COLUMN IF NOT EXISTS nfse_emissao_id");
    expect(migSrc).toContain("ADD COLUMN IF NOT EXISTS nfse_dispatch_status");
    expect(migSrc).toContain("pending_tomador_cpf");
    expect(migSrc).toContain("populate_split_ledger_for_payment");
  });

  it("5. Fix dos 3 labels hardcoded (Homologação)/(HML) + seção de recuperação 'Emitir NFS-e Pendente' no Admin", async () => {
    const layoutSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/layouts/AdminLayout.tsx"),
      "utf8",
    );
    expect(layoutSrc).not.toContain("NFS-e Nacional (HML)");
    expect(layoutSrc).not.toContain("Financeiro › NFS-e Nacional (Homologação)");
    expect(layoutSrc).toContain('label: "NFS-e Nacional"');
    expect(layoutSrc).toContain('return "Financeiro › NFS-e Nacional"');

    const finSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/admin/AdminFinanceiroPage.tsx"),
      "utf8",
    );
    expect(finSrc).not.toContain("NFS-e Nacional (HML)");
    expect(finSrc).toContain("NFS-e Nacional");

    // UI AdminNfseNacionalPage exibe pedidos concluídos com pending_tomador_cpf e dispara nfse-order-dispatch
    mockFrom.mockImplementation((table: string) => {
      if (table === "nfse_config_fiscal") {
        return makeQueryChain({
          data: { id: 1, ...NFSE_DEFAULT_CONFIG, ambiente: "producao", aliquota_simples_nacional: 6 },
          error: null,
        });
      }
      if (table === "pizza_pedidos") {
        return makeQueryChain({
          data: [
            {
              id: "11111111-2222-4333-8444-555555555555",
              subtotal: 100,
              taxa_entrega: 12,
              taxa_ubt_valor: 10,
              nfse_dispatch_status: "pending_tomador_cpf",
              created_at: "2026-12-09T18:00:00Z",
            },
          ],
          error: null,
        });
      }
      return makeQueryChain({ data: [], error: null });
    });

    mockFunctionsInvoke.mockImplementation(async (fnName: string) => {
      if (fnName === "nfse-order-dispatch") {
        return { data: { success: true, dispatched: true, status: "authorized" }, error: null };
      }
      return { data: { success: true, ambiente: "producao", configured: true, relay_configured: true }, error: null };
    });

    render(
      <MemoryRouter initialEntries={["/admin/financeiro/nfse"]}>
        <AdminNfseNacionalPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("nfse-pending-orders-card")).toBeInTheDocument();
      expect(screen.getByTestId("nfse-retry-order-11111111-2222-4333-8444-555555555555")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("nfse-retry-order-11111111-2222-4333-8444-555555555555"));
    await waitFor(() => {
      expect(mockFunctionsInvoke).toHaveBeenCalledWith("nfse-order-dispatch", {
        body: {
          categoria: "pizzas",
          pedido_id: "11111111-2222-4333-8444-555555555555",
        },
      });
    });
  });
});
