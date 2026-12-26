import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";
import { CheckoutPriceTransparencyCard } from "@/components/Payment/CheckoutPriceTransparencyCard";
import { PizzaStep3ReorderBoard } from "@/components/pizza/PizzaStep3ReorderBoard";
import type { PizzaCartItem } from "@/lib/pizzaCart";
// @ts-expect-error ESM script module without .d.ts
import { SEED_SPECS, isValidCpf, isValidCnpj } from "../../scripts/hml/seed-hml-personas.mjs";

vi.mock("@/hooks/useCheckoutFeeConfig", () => ({
  useCheckoutFeeConfig: () => ({
    creditCardFeePercent: 4.99,
    ubtTotalFeePercent: 17.5,
    source: "database",
    loading: false,
  }),
}));

describe("v1.52.1 — Hotfix HML Ops, Touch DnD/Swap, Driver Ledger, Card Legal Copy, Modulo-11 CPFs & Financeiro %", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("1. CheckoutPriceTransparencyCard exibe percentual líquido dinâmico (82,5%) sem '90% líquidos' hardcoded", () => {
    render(
      <CheckoutPriceTransparencyCard
        baseAmount={100}
        selectedMethod="card"
        creditCardFeePercent={4.99}
      />,
    );

    const legal = screen.getByTestId("checkout-card-legal-copy");
    expect(legal.textContent).toContain("preservando 82,5% líquidos ao prestador");
    expect(legal.textContent).not.toContain("90% líquidos");
  });

  it("2. PizzaStep3ReorderBoard permite troca de metades por 1 toque (emerald highlight) e usa touch-action: none", () => {
    const onReplace = vi.fn();
    const pizzas: PizzaCartItem[] = [
      {
        tipo_item: "pizza",
        tamanho: "grande",
        is_meio_a_meio: true,
        sabor_1_id: "s1",
        sabor_1_nome: "Calabresa",
        sabor_1_preco: 50,
        sabor_2_id: "s2",
        sabor_2_nome: "Camarão",
        sabor_2_preco: 90,
        preco_unitario: 90,
        quantidade: 1,
      },
      {
        tipo_item: "pizza",
        tamanho: "grande",
        is_meio_a_meio: true,
        sabor_1_id: "s3",
        sabor_1_nome: "Mussarela",
        sabor_1_preco: 48,
        sabor_2_id: "s4",
        sabor_2_nome: "Filé Mignon",
        sabor_2_preco: 88,
        preco_unitario: 88,
        quantidade: 1,
      },
    ];

    render(
      <MemoryRouter>
        <PizzaStep3ReorderBoard
          pizzas={pizzas}
          onReplacePizzas={onReplace}
          onGoToStep2={() => {}}
        />
      </MemoryRouter>,
    );

    const slots = document.querySelectorAll("[data-pizza-half-slot='true']");
    expect(slots.length).toBe(4);
    expect((slots[0] as HTMLElement).style.touchAction).toBe("none");

    // 1º toque seleciona metade e exibe instrução
    fireEvent.click(slots[0]);
    expect(screen.getByTestId("wizard-step3-swap-hint")).toHaveTextContent(
      /Toque em outra metade ou pizza/i,
    );

    // 2º toque na outra pizza executa swap imediato
    fireEvent.click(slots[3]);
    expect(onReplace).toHaveBeenCalledTimes(1);
  });

  it("3. 100% dos CPFs e CNPJs em scripts/hml/seed-hml-personas.mjs passam no Módulo 11 (fix SEFIN [E0206])", () => {
    expect(Array.isArray(SEED_SPECS)).toBe(true);
    expect(SEED_SPECS.length).toBeGreaterThanOrEqual(13);

    const cliente = SEED_SPECS.find((s: any) => s.email === "hml.cliente@ubt.com.br");
    expect(cliente).toBeDefined();
    expect(cliente.cpf).toBe("11122233396");
    expect(isValidCpf(cliente.cpf)).toBe(true);

    for (const spec of SEED_SPECS as any[]) {
      if (spec.cpf) {
        expect(isValidCpf(spec.cpf), `CPF inválido em ${spec.email}: ${spec.cpf}`).toBe(true);
      }
      if (spec.cnpj) {
        expect(isValidCnpj(spec.cnpj), `CNPJ inválido em ${spec.email}: ${spec.cnpj}`).toBe(true);
      }
    }
  });

  it("4. Contratos estáticos: LgpdGuard libera alertas, Equipe lê usuarios/profiles, Gerenciar inclui entregador_user_id, Financeiro sem 'Total 10%:' fixo e SW v86", () => {
    const lgpdSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/app/LgpdGuard.tsx"),
      "utf-8",
    );
    const gerenciarEstabSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/estabelecimento/EstabelecimentoGerenciarPage.tsx"),
      "utf-8",
    );
    const gerenciarUserSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/GerenciarPage.tsx"),
      "utf-8",
    );
    const adminFinSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/admin/AdminFinanceiroPage.tsx"),
      "utf-8",
    );
    const swSrc = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf-8");
    const htmlSrc = fs.readFileSync(path.resolve(process.cwd(), "index.html"), "utf-8");

    expect(lgpdSrc).toContain('/app/config/notificacoes');
    expect(gerenciarEstabSrc).toContain('.from("usuarios")');
    expect(gerenciarEstabSrc).not.toContain("#{m.id.slice(0, 8)}");
    expect(gerenciarUserSrc).toContain("entregador_user_id.eq.");
    expect(gerenciarUserSrc).toContain("delivery-pizza-");
    expect(adminFinSrc).not.toContain("Total 10%:");
    expect(adminFinSrc).toContain("taxaUbtPctApplied");
    expect(swSrc).toContain("ubt-v104-prod-20261222");
    expect(htmlSrc).toContain("/sw.js?v=20261222_v104");
  });
});
