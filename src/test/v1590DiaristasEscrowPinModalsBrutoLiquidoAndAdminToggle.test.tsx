import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { FEEDBACK_APP_VERSION, FEEDBACK_SW_VERSION } from "@/lib/feedbackContextTracker";
import { grossToNetPrice, netToGrossPrice } from "@/lib/splitPriceCalculator";

const ROOT = path.resolve(__dirname, "../..");
const readRel = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

describe("v1.59.0 — Diaristas Escrow + PIN Check-in, Modais Compra, Bruto/Líquido, KYC & Admin Toggle", () => {
  it("1. Migration 20261226010000 é 100% DDL pura com escrow, anti-bypass trigger e liberação via PIN no check-in", () => {
    const sql = readRel("supabase/migrations/20261226010000_diaristas_escrow_pin_checkin_release.sql");

    // 100% DDL pura — sem seeds ou inserts de dados de teste
    expect(sql).not.toMatch(/INSERT\s+INTO\s+public\.diarista_perfis/i);
    expect(sql).not.toMatch(/INSERT\s+INTO\s+public\.usuarios/i);
    expect(sql).not.toMatch(/INSERT\s+INTO\s+auth\.users/i);

    // Colunas, índice e anti-bypass trigger
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS repasse_liberado boolean NOT NULL DEFAULT false");
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS repasse_liberado_em timestamptz");
    expect(sql).toContain("idx_diarista_agendamentos_escrow_state");
    expect(sql).toContain("guard_diarista_escrow_pin_direct_update");
    expect(sql).toContain("trg_guard_diarista_escrow_pin");

    // RPCs de check-in com PIN (5 tentativas + liberação escrow + pagamentos_split) e check-out sem PIN
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.checkin_diarista_agendamento");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.confirm_diarista_pin_and_release_escrow");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.checkout_diarista_agendamento");
    expect(sql).toContain("provider_payout_status = 'paid'");
    expect(sql).toContain("pin_locked");
    expect(sql).toContain("NOTIFY pgrst, 'reload schema'");
  });

  it("2. Edge Functions (payment-gateway, payment-webhook, nfse-order-dispatch) operam escrow paid_held + liberação no check-in com HML fail-closed", () => {
    const gateway = readRel("supabase/functions/payment-gateway/index.ts");
    const webhook = readRel("supabase/functions/payment-webhook/index.ts");
    const nfse = readRel("supabase/functions/nfse-order-dispatch/index.ts");

    // payment-gateway inclui diarista no escrow + paid_held + simulador HML fail-closed
    expect(gateway).toMatch(/isEscrowPinVertical[\s\S]{0,160}"diarista"/);
    expect(gateway).toContain('payment_status: "paid_held"');
    expect(gateway).toContain("repasse_liberado: false");
    expect(gateway).toContain("simulate_hml_diarista_pix_approval");
    expect(gateway).toContain("xqujubbqcfqxkfczbidq");
    expect(gateway).toContain("bfqidoduceusbqlnrsol");

    // payment-webhook inclui diarista/diaristas em isEscrowVertical e grava paid_held
    expect(webhook).toMatch(/isEscrowVertical[\s\S]{0,160}"diarista"/);
    expect(webhook).toContain('payment_status: "paid_held"');
    expect(webhook).toContain("repasse_liberado: false");

    // nfse-order-dispatch exige repasse_liberado=true (não mais hardcoded true)
    expect(nfse).toContain("repasse_liberado");
    expect(nfse).toContain("Boolean(rawOrder.repasse_liberado)");
  });

  it("3. Vitrine DiaristasBuscaPage possui abas Diaristas | Meus Agendamentos, ordenações + Caros / Online agora e fluxo modular em modais", () => {
    const buscaSrc = readRel("src/pages/DiaristasBuscaPage.tsx");
    const modalSrc = readRel("src/components/diaristas/DiaristaContratacaoModal.tsx");
    const postModalSrc = readRel("src/components/diaristas/DiaristaPostPaymentModal.tsx");
    const agPageSrc = readRel("src/pages/DiaristaAgendamentoPage.tsx");

    // Abas, ordenações e botão Contratar
    expect(buscaSrc).toContain('data-testid="diaristas-tab-buscar"');
    expect(buscaSrc).toContain('data-testid="diaristas-tab-agendamentos"');
    expect(buscaSrc).toContain('{ key: "maior_preco", label: "+ Caros" }');
    expect(buscaSrc).toContain('{ key: "online", label: "Online agora" }');
    expect(buscaSrc).toContain('data-testid="diarista-card-contratar-btn"');
    expect(buscaSrc).toContain("<DiaristaContratacaoModal");
    expect(buscaSrc).toContain("<DiaristaPostPaymentModal");

    // Modal 4 etapas + CheckoutUniversal + GPS + Pós-Pagamento com PIN
    expect(modalSrc).toContain("CheckoutUniversal");
    expect(modalSrc).toContain("GpsAddressNumberModal");
    expect(modalSrc).toContain("simulate_hml_diarista_pix_approval");
    expect(postModalSrc).toContain('data-testid="diarista-post-payment-pin-value"');
    expect(postModalSrc).toContain("Pagamento retido até confirmação do PIN no check-in");

    // Página de acompanhamento com escrow retido + PIN + liberação
    expect(agPageSrc).toContain('data-testid="diarista-escrow-held-badge"');
    expect(agPageSrc).toContain('data-testid="diarista-escrow-released-badge"');
    expect(agPageSrc).toContain("useActivePlatformSplit");
  });

  it("4. Painel da Diarista possui precificação bidirecional Bruto ↔ Líquido, KYC com opção 'Não possui' (aprovado obrigatório p/ online) e Extrato Financeiro", () => {
    const onboardingSrc = readRel("src/pages/DiaristaOnboardingPage.tsx");
    const agendaSrc = readRel("src/pages/DiaristaAgendaPage.tsx");
    const gerenciarSrc = readRel("src/pages/DiaristaGerenciarPage.tsx");

    // Precificação bidirecional Bruto <-> Líquido (82,50% / 17,50%)
    expect(onboardingSrc).toContain("SplitBrutoLiquidoInputs");
    expect(onboardingSrc).toContain("diarista-preco-kitnet-bruto");
    expect(onboardingSrc).toContain("diarista-preco-kitnet-liquido");
    expect(onboardingSrc).toContain("diarista-preco-produtos-bruto");
    expect(grossToNetPrice(200, 17.5)).toBeCloseTo(165, 2);
    expect(netToGrossPrice(165, 17.5)).toBeCloseTo(200, 2);

    // v1.60.0: Envio de documentos não-restritivo ("Não possui") e KYC não-impeditivo (mantendo bloqueio disciplinar do Admin)
    expect(onboardingSrc).toContain("diarista-doc-nao-possui-");
    expect(onboardingSrc).not.toContain("Envie os 4 documentos obrigatórios");
    expect(agendaSrc).not.toContain('kycStatus !== "approved"');
    expect(agendaSrc).toContain('"suspended"');

    // Extrato Financeiro + Recibo + NFS-e + WhatsApp na Agenda (sem selecionar checkin_pin)
    expect(agendaSrc).toContain('data-testid="diarista-agenda-tab"');
    expect(agendaSrc).toContain('data-testid="diarista-extrato-tab"');
    expect(agendaSrc).toContain('data-testid="diarista-extrato-panel"');
    expect(agendaSrc).toContain("🔒 Retido (PIN)");
    expect(agendaSrc).toContain("✅ Liberado");
    expect(agendaSrc).toContain("https://wa.me/?text=");
    expect(agendaSrc).toContain("nfse_emissoes");
    expect(agendaSrc).not.toMatch(/\.select\([^)]*checkin_pin/);

    // Gerenciar Serviço: check-in valida PIN, dispara nfse-order-dispatch ao liberar escrow e check-out sem PIN
    expect(gerenciarSrc).toContain("escrow_released");
    expect(gerenciarSrc).toContain("nfse-order-dispatch");
    expect(gerenciarSrc).toContain('data-testid="diarista-provider-escrow-held-banner"');
    expect(gerenciarSrc).toContain('data-testid="diarista-provider-escrow-released-banner"');
    expect(gerenciarSrc).not.toMatch(/\.select\([^)]*checkin_pin/);
  });

  it("5. AdminDiaristasDashboardPage monta AdminVerticalActivationToggle ('diaristas') com split dinâmico e AdminFinanceiroPage inclui Diaristas no escrow", () => {
    const adminDashSrc = readRel("src/pages/admin/AdminDiaristasDashboardPage.tsx");
    const adminFinSrc = readRel("src/pages/admin/AdminFinanceiroPage.tsx");

    expect(adminDashSrc).toContain(
      '<AdminVerticalActivationToggle verticalKey="diaristas" verticalLabel="Diaristas" />',
    );
    expect(adminDashSrc).toContain("useActivePlatformSplit");
    expect(adminDashSrc).not.toContain("repasse 90/10");

    expect(adminFinSrc).toMatch(/isEscrowCategory\s*=\s*\[[\s\S]{0,200}"diarista"[\s\S]{0,40}"diaristas"/);
  });

  it("6. Service Worker v105, index.html e FEEDBACK_APP_VERSION/SW_VERSION estão sincronizados em v1.59.0 / v105", () => {
    const swSrc = readRel("public/sw.js");
    const htmlSrc = readRel("index.html");

    expect(swSrc).toContain("ubt-v107-prod-20261228");
    expect(htmlSrc).toContain("/sw.js?v=20261228_v107");
    expect(FEEDBACK_APP_VERSION).toBe("v1.60.0");
    expect(FEEDBACK_SW_VERSION).toBe("v107");
  });
});
