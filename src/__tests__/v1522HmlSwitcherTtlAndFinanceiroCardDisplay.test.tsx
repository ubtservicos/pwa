import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

import {
  HML_FOUNDER_SWITCH_TOKEN_TTL_MS,
  isKnownHmlPersonaEmail,
  shouldShowHmlHeaderSwitcher,
  isHmlFounderSwitcherEnabled,
  setStoredFounderSwitchToken,
} from "@/lib/hmlOnlyGate";
import { computeEffectiveUbtFeePercent } from "@/pages/admin/AdminFinanceiroPage";
import { FEEDBACK_APP_VERSION, FEEDBACK_SW_VERSION } from "@/lib/feedbackContextTracker";

const mockRpc = vi.fn();
const mockFrom = vi.fn();

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
    from: (...args: unknown[]) => mockFrom(...args),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { email: "hml.pizzas@ubt.com.br" } } }),
      signOut: vi.fn().mockResolvedValue({ error: null }),
    },
    functions: {
      invoke: vi.fn(),
    },
  },
}));

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({
    context: {
      globalRole: "super_admin",
      permissions: ["*"],
      isSuperAdmin: true,
    },
    loading: false,
  }),
}));

vi.mock("@/components/admin/AdminToast", () => ({
  useAdminToast: () => ({
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  }),
}));

vi.mock("@/services/AnalyticsService", () => ({
  trackEvent: vi.fn(),
}));

vi.mock("@/services/LoggingService", () => ({
  logSystem: vi.fn(),
}));

function buildSelectChain(data: unknown[] = [], singleData: unknown = null) {
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    order: () => chain,
    maybeSingle: () => Promise.resolve({ data: singleData, error: null }),
    then: (resolve: (val: any) => void) => resolve({ data, error: null }),
  };
  return chain;
}

describe("v1.52.2 — HML Switcher 30-day TTL + Reauth Fallback & Financeiro Card/Freight Accounting", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setStoredFounderSwitchToken(null);
  });

  it("1. HML Switcher TTL é de 30 dias no frontend e na Edge Function hml-persona-switcher", () => {
    expect(HML_FOUNDER_SWITCH_TOKEN_TTL_MS).toBe(30 * 24 * 60 * 60 * 1000);
    const edgeSrc = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/functions/hml-persona-switcher/index.ts"),
      "utf8",
    );
    expect(edgeSrc).toContain("30 * 24 * 60 * 60");
  });

  it("2. shouldShowHmlHeaderSwitcher mantém botão visível para as 14 personas em HML sem token e bloqueia 100% em PROD", () => {
    const HML_ENV = {
      hostname: "ubt-homologacao.vercel.app",
      supabaseUrl: "https://xqujubbqcfqxkfczbidq.supabase.co",
    };
    const PROD_ENV = {
      hostname: "ubtservicos.vercel.app",
      supabaseUrl: "https://bfqidoduceusbqlnrsol.supabase.co",
    };

    expect(isKnownHmlPersonaEmail("estabelecimento.pizzas@ubt.com.br")).toBe(true);
    expect(isKnownHmlPersonaEmail("entregador.pizzas@ubt.com.br")).toBe(true);
    expect(isKnownHmlPersonaEmail("hml.cliente@ubt.com.br")).toBe(true);
    expect(isKnownHmlPersonaEmail("usuario.comum@gmail.com")).toBe(false);

    // Sem token em HML: isHmlFounderSwitcherEnabled continua estrito (false),
    // mas shouldShowHmlHeaderSwitcher retorna true para exibir o fallback de reautenticação.
    expect(isHmlFounderSwitcherEnabled("estabelecimento.pizzas@ubt.com.br", HML_ENV)).toBe(false);
    expect(shouldShowHmlHeaderSwitcher("estabelecimento.pizzas@ubt.com.br", HML_ENV)).toBe(true);
    expect(shouldShowHmlHeaderSwitcher("usuario.comum@gmail.com", HML_ENV)).toBe(false);

    // Fail-closed em Produção: sempre false, inclusive para fundador ou personas conhecidas
    expect(shouldShowHmlHeaderSwitcher("fepasantander@gmail.com", PROD_ENV)).toBe(false);
    expect(shouldShowHmlHeaderSwitcher("estabelecimento.pizzas@ubt.com.br", PROD_ENV)).toBe(false);
  });

  it("3. computeEffectiveUbtFeePercent calcula 17,5% sobre base de produtos (#FDD38711 com frete e cartão) e preserva 10% em legados", () => {
    // Pedido #FDD38711 com metadados completos
    expect(
      computeEffectiveUbtFeePercent({
        subtotalProdutos: 124.0,
        baseAmount: 136.0,
        taxaEntrega: 12.0,
        grossAmount: 143.14,
        cardFeeAmount: 7.14,
        totalUbtFee: 21.7,
        entityAmount: 0.62,
        entityPercent: 0.5,
      }),
    ).toBe(17.5);

    // Pedido #FDD38711 usando APENAS colunas da RPC (sem subtotal_produtos nem taxa_entrega)
    expect(
      computeEffectiveUbtFeePercent({
        baseAmount: 136.0,
        grossAmount: 143.14,
        cardFeeAmount: 7.14,
        totalUbtFee: 21.7,
        entityAmount: 0.62,
        entityPercent: 0.5,
      }),
    ).toBe(17.5);

    // Pedido legado 10% com frete de R$ 12,00 (produtos R$ 50,00 -> taxa total R$ 5,00, entidade R$ 0,25)
    expect(
      computeEffectiveUbtFeePercent({
        baseAmount: 62.0,
        grossAmount: 62.0,
        totalUbtFee: 5.0,
        entityAmount: 0.25,
        entityPercent: 0.5,
      }),
    ).toBe(10);
  });

  it("4. AdminFinanceiroPage exibe Total 17,5%, Taxa cartão (MP): R$ 7,14 no GMV e KPI Padrinhos (1,0%)", async () => {
    const nowIso = new Date().toISOString();
    mockRpc.mockResolvedValue({
      data: [
        {
          id: "fdd38711-0000-0000-0000-000000000001",
          service_id: "fdd38711-aaaa-bbbb-cccc-000000000001",
          service_type: "pizza",
          payment_method: "credit_card",
          status: "approved",
          total_amount: 143.14,
          base_amount: 136.0,
          provider_amount: 114.3,
          ubt_amount: 18.6,
          entity_amount: 0.62,
          prize_worker_amount: 0.62,
          prize_consumer_amount: 0.62,
          godparent_tomador_amount: 0.62,
          godparent_prestador_amount: 0.62,
          created_at: nowIso,
          updated_at: nowIso,
        },
      ],
      error: null,
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "platform_financial_settings") {
        return buildSelectChain([], {
          ubt_total_fee_percent: 17.5,
          ubt_profit_percent: 15.0,
          premio_trabalhador_percent: 0.5,
          premio_consumidor_percent: 0.5,
          associacao_percent: 0.5,
          godparent_tomador_percent: 0.5,
          godparent_prestador_percent: 0.5,
          credit_card_fee_percent: 4.99,
        });
      }
      if (table === "pagamentos_split") {
        return buildSelectChain([
          {
            id: "fdd38711-0000-0000-0000-000000000001",
            taxa_ubt_pct_aplicada: 17.5,
            subtotal_produtos: 124.0,
            taxa_entrega: 12.0,
            card_fee_amount: 7.14,
            base_amount: 136.0,
          },
        ]);
      }
      return buildSelectChain([]);
    });

    const { default: AdminFinanceiroPage } = await import(
      "@/pages/admin/AdminFinanceiroPage"
    );

    render(
      <MemoryRouter>
        <AdminFinanceiroPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(
        screen.getByTestId("financeiro-tx-total-pct-fdd38711-0000-0000-0000-000000000001"),
      ).toHaveTextContent("Total 17,5%: R$ 21,70");
    });

    expect(screen.getByTestId("financeiro-kpi-gmv-sub")).toHaveTextContent(
      "Taxa cartão (MP): R$ 7,14",
    );
    const godparentsCard = screen.getByTestId("financeiro-kpi-godparents");
    expect(godparentsCard).toHaveTextContent("Padrinhos (1,0%)");
    expect(godparentsCard).toHaveTextContent("R$ 1,24");
  });

  it("5. Contratos estáticos de SW v87 e versão v1.52.2", () => {
    const swSrc = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf8");
    const htmlSrc = fs.readFileSync(path.resolve(process.cwd(), "index.html"), "utf8");
    expect(swSrc).toContain("ubt-v100-prod-20261222");
    expect(htmlSrc).toContain("/sw.js?v=20261222_v100");
    expect(FEEDBACK_APP_VERSION).toBe("v1.57.0");
    expect(FEEDBACK_SW_VERSION).toBe("v100");
  });
});
