import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";

const { mockRpc, mockInvoke, mockGetSession } = vi.hoisted(() => ({
  mockRpc: vi.fn(),
  mockInvoke: vi.fn(),
  mockGetSession: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: mockRpc,
    functions: {
      invoke: mockInvoke,
    },
    auth: {
      getSession: mockGetSession,
    },
  },
}));

import {
  calculateCheckoutBreakdown,
  DEFAULT_CREDIT_CARD_FEE_PERCENT,
  formatFeePercentBR,
} from "@/lib/checkoutPricing";
import {
  clearCheckoutFeeConfigCache,
  fetchPublicCheckoutFeeConfig,
} from "@/hooks/useCheckoutFeeConfig";
import { CheckoutPriceTransparencyCard } from "@/components/Payment/CheckoutPriceTransparencyCard";
import CheckoutUniversal from "@/components/Payment/CheckoutUniversal";

describe("Fase 1 Nova Arquitetura Financeira — Ledger Split 7,5% + 5×0,5% e Gross-Up Cartão (v1.15.0)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearCheckoutFeeConfigCache();
  });

  describe("1. Motor puro calculateCheckoutBreakdown (Lei 13.455/2017)", () => {
    it("PIX cobra exatamente o valor base do serviço, sem acréscimo", () => {
      const pix100 = calculateCheckoutBreakdown(100, "pix", 4.99);
      expect(pix100).toEqual({
        baseAmount: 100,
        cardFeeAmount: 0,
        chargedAmount: 100,
        cardFeePercent: 0,
      });

      const pix2450 = calculateCheckoutBreakdown(24.5, "pix", 4.99);
      expect(pix2450.baseAmount).toBe(24.5);
      expect(pix2450.cardFeeAmount).toBe(0);
      expect(pix2450.chargedAmount).toBe(24.5);
    });

    it("Cartão de Crédito aplica gross-up exato: R$ 100,00 @ 4,99% -> R$ 105,25 (taxa R$ 5,25)", () => {
      const card100 = calculateCheckoutBreakdown(100, "card", 4.99);
      expect(card100).toEqual({
        baseAmount: 100,
        cardFeeAmount: 5.25,
        chargedAmount: 105.25,
        cardFeePercent: 4.99,
      });
      expect(Number((card100.baseAmount + card100.cardFeeAmount).toFixed(2))).toBe(
        card100.chargedAmount,
      );
    });

    it("suporta taxa parametrizável pelo Admin e taxa 0% sem distorção de centavos", () => {
      const zeroFee = calculateCheckoutBreakdown(80, "card", 0);
      expect(zeroFee).toEqual({
        baseAmount: 80,
        cardFeeAmount: 0,
        chargedAmount: 80,
        cardFeePercent: 0,
      });

      const customFee = calculateCheckoutBreakdown(50, "card", 3.5);
      // 50 / (1 - 0.035) = 51.81347... -> 51.81, taxa 1.81
      expect(customFee).toEqual({
        baseAmount: 50,
        cardFeeAmount: 1.81,
        chargedAmount: 51.81,
        cardFeePercent: 3.5,
      });
      expect(formatFeePercentBR(4.99)).toBe("4,99%");
    });

    it("fetchPublicCheckoutFeeConfig consome get_public_checkout_fee_config e faz fallback seguro 4,99%", async () => {
      mockRpc.mockResolvedValueOnce({
        data: { credit_card_fee_percent: 5.25, ubt_total_fee_percent: 10.0 },
        error: null,
      });

      const liveCfg = await fetchPublicCheckoutFeeConfig();
      expect(mockRpc).toHaveBeenCalledWith("get_public_checkout_fee_config");
      expect(liveCfg.creditCardFeePercent).toBe(5.25);
      expect(liveCfg.ubtTotalFeePercent).toBe(10);
      expect(liveCfg.source).toBe("database");

      clearCheckoutFeeConfigCache();
      mockRpc.mockResolvedValueOnce({ data: null, error: { message: "offline" } });
      const fallbackCfg = await fetchPublicCheckoutFeeConfig();
      expect(fallbackCfg.creditCardFeePercent).toBe(DEFAULT_CREDIT_CARD_FEE_PERCENT);
      expect(fallbackCfg.source).toBe("fallback");
    });
  });

  describe("2. Contrato SQL da Migração e Edge Functions (payment-gateway & payment-webhook)", () => {
    const sqlPath = path.resolve(
      process.cwd(),
      "supabase/migrations/20261129150000_financial_ledger_split_and_card_fee.sql",
    );
    const sql = fs.readFileSync(sqlPath, "utf8");
    const gateway = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/functions/payment-gateway/index.ts"),
      "utf8",
    );
    const webhook = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/functions/payment-webhook/index.ts"),
      "utf8",
    );

    it("define platform_financial_settings singleton (7,5% + 5×0,5% + 4,99% + dias 10 e 15) com RLS admin", () => {
      expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.platform_financial_settings");
      expect(sql).toContain("id int PRIMARY KEY DEFAULT 1 CHECK (id = 1)");
      expect(sql).toContain("ubt_total_fee_percent numeric(5,2) NOT NULL DEFAULT 10.00");
      expect(sql).toContain("ubt_profit_percent numeric(5,2) NOT NULL DEFAULT 7.50");
      expect(sql).toContain("premio_trabalhador_percent numeric(5,2) NOT NULL DEFAULT 0.50");
      expect(sql).toContain("premio_consumidor_percent numeric(5,2) NOT NULL DEFAULT 0.50");
      expect(sql).toContain("godparent_tomador_percent numeric(5,2) NOT NULL DEFAULT 0.50");
      expect(sql).toContain("godparent_prestador_percent numeric(5,2) NOT NULL DEFAULT 0.50");
      expect(sql).toContain("associacao_percent numeric(5,2) NOT NULL DEFAULT 0.50");
      expect(sql).toContain("credit_card_fee_percent numeric(5,2) NOT NULL DEFAULT 4.99");
      expect(sql).toContain("min_payout_amount numeric(10,2) NOT NULL DEFAULT 0.00");
      expect(sql).toContain("caixinhas_payout_day int NOT NULL DEFAULT 10");
      expect(sql).toContain("third_party_payout_day int NOT NULL DEFAULT 15");
      expect(sql).toContain("USING (public.is_admin())");
    });

    it("padroniza chave_pix em associations, transparência em pagamentos_split e cria split_ledger_entries com todas as categorias e UNIQUE idempotente", () => {
      expect(sql).toContain("ALTER TABLE public.associations");
      expect(sql).toContain("ADD COLUMN IF NOT EXISTS chave_pix text");
      expect(sql).toContain("ADD COLUMN IF NOT EXISTS tipo_chave_pix text");
      expect(sql).toContain("ADD COLUMN IF NOT EXISTS card_fee_amount numeric(10,2)");
      expect(sql).toContain("ADD COLUMN IF NOT EXISTS charged_amount numeric(10,2)");
      expect(sql).toContain("ADD COLUMN IF NOT EXISTS card_fee_percent_applied numeric(5,2)");
      expect(sql).toContain("ADD COLUMN IF NOT EXISTS status_repasse_entity text");

      expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.split_ledger_entries");
      for (const categoria of [
        "'ubt-lucro'",
        "'premio-trabalhador'",
        "'premio-consumidor'",
        "'apadrinhados'",
        "'desapadrinhados'",
        "'associacao'",
        "'sem-associacao'",
      ]) {
        expect(sql).toContain(categoria);
      }
      expect(sql).toContain("UNIQUE (pagamento_id, role_origem)");
    });

    it("define calc_next_business_day, populate_split_ledger_for_payment, get_public_checkout_fee_config e financial_compliance_logs append-only", () => {
      expect(sql).toContain("CREATE OR REPLACE FUNCTION public.calc_next_business_day(");
      expect(sql).toContain("CREATE OR REPLACE FUNCTION public.populate_split_ledger_for_payment(");
      expect(sql).toContain("CREATE OR REPLACE FUNCTION public.reverse_split_ledger_for_payment(");
      expect(sql).toContain("CREATE OR REPLACE FUNCTION public.get_public_checkout_fee_config()");
      expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.financial_compliance_logs");
      expect(sql).toContain("trg_financial_compliance_logs_append_only");
      expect(sql).toContain("BEFORE UPDATE OR DELETE ON public.financial_compliance_logs");
      expect(sql).toContain("Caixinha Desapadrinhados");
      expect(sql).toContain("Caixinha Sem Associação de Trabalhadores");
      expect(sql).toContain("NOTIFY pgrst, 'reload schema'");
    });

    it("payment-gateway usa platform_financial_settings, gross-up no cartão, application_fee=10% base_amount, resolução de associação e popula ledger", () => {
      expect(gateway).toContain('.from("platform_financial_settings")');
      expect(gateway).toContain("calculateGrossUpCardCharge");
      expect(gateway).toContain("resolveProviderAssociationContext");
      expect(gateway).toContain("populate_split_ledger_for_payment");
      expect(gateway).toContain("card_fee_amount:");
      expect(gateway).toContain("charged_amount:");
      expect(gateway).toContain("card_fee_percent_applied:");
      expect(gateway).toContain("status_repasse_entity:");
      expect(gateway).toContain("Math.round(subtotalProdutosCents * (safeUbtFeePct / 100))");
    });

    it("payment-webhook popula o ledger ao aprovar e estorna para cancelado_estorno em refunded/cancelled/charged_back", () => {
      expect(webhook).toContain('rpc("populate_split_ledger_for_payment"');
      expect(webhook).toContain('rpc("reverse_split_ledger_for_payment"');
      expect(webhook).toContain('["refunded", "cancelled", "charged_back"]');
    });
  });

  describe("3. UI Transparente do Checkout (PIX sem acréscimo vs. Cartão de Crédito com gross-up)", () => {
    it("exibe valor base com selo verde 'Sem acréscimo' no PIX e discrimina taxa + total maior no Cartão", () => {
      const { rerender } = render(
        <CheckoutPriceTransparencyCard
          baseAmount={100}
          selectedMethod="pix"
          creditCardFeePercent={4.99}
        />,
      );

      expect(screen.getByText("Valor do serviço:")).toBeInTheDocument();
      expect(screen.getByText("Sem acréscimo")).toBeInTheDocument();
      expect(screen.getByText("Total no PIX:")).toBeInTheDocument();
      expect(screen.getAllByText(/R\$\s*100,00/).length).toBeGreaterThanOrEqual(2);
      expect(screen.queryByText(/Taxa do cartão de crédito/i)).not.toBeInTheDocument();

      rerender(
        <CheckoutPriceTransparencyCard
          baseAmount={100}
          selectedMethod="card"
          creditCardFeePercent={4.99}
        />,
      );

      expect(screen.getByText("Valor do serviço:")).toBeInTheDocument();
      expect(screen.getByText("Taxa do cartão de crédito (4,99%):")).toBeInTheDocument();
      expect(screen.getByText(/\+\s*R\$\s*5,25/)).toBeInTheDocument();
      expect(screen.getByText("Total no cartão:")).toBeInTheDocument();
      expect(screen.getByText(/R\$\s*105,25/)).toBeInTheDocument();
    });

    it("CheckoutUniversal exibe breakdown ostensivo do cartão antes do botão Pagar com total gross-up", async () => {
      mockRpc.mockResolvedValue({
        data: { credit_card_fee_percent: 4.99, ubt_total_fee_percent: 10.0 },
        error: null,
      });
      mockInvoke.mockResolvedValue({
        data: {
          success: true,
          environment: "sandbox",
          public_key: "TEST-pub-key",
          fee_settings: { credit_card_fee_percent: 4.99 },
          cards: [],
        },
        error: null,
      });

      render(
        <CheckoutUniversal
          amount={100}
          creditCardFeePercent={4.99}
          providerId="11111111-1111-1111-1111-111111111111"
          serviceType="mototaxi"
          serviceId="22222222-2222-2222-2222-222222222222"
          onSuccess={vi.fn()}
          onError={vi.fn()}
        />,
      );

      const breakdownBox = await waitFor(() =>
        screen.getByTestId("checkout-card-fee-breakdown"),
      );
      expect(breakdownBox).toHaveTextContent("Valor do serviço:");
      expect(breakdownBox).toHaveTextContent(/R\$\s*100,00/);
      expect(breakdownBox).toHaveTextContent("Taxa do cartão de crédito (4,99%):");
      expect(breakdownBox).toHaveTextContent(/\+\s*R\$\s*5,25/);
      expect(breakdownBox).toHaveTextContent("Total no cartão:");
      expect(breakdownBox).toHaveTextContent(/R\$\s*105,25/);
    });
  });
});
