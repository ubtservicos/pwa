import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { formatOrderStatusPtBr } from "@/lib/orderStatusPtBr";
import {
  HML_FOUNDER_SWITCH_TOKEN_KEY,
  getStoredFounderSwitchToken,
  setStoredFounderSwitchToken,
  isHmlFounderSwitcherEnabled,
} from "@/lib/hmlOnlyGate";
import { EstabelecimentoBottomNav } from "@/components/estabelecimento/EstabelecimentoBottomNav";
import {
  EstabelecimentoPrepDispatchModal,
  SHOW_MOTOTAXI_DISPATCH_CTA,
} from "@/components/estabelecimento/EstabelecimentoPrepDispatchModal";

describe("v1.52.0 — Delivery Ops, PT-BR Status, Estab Config, HML Switcher Persistence", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it("traduz 100% dos status técnicos de pedido para PT-BR", () => {
    expect(formatOrderStatusPtBr("pending")).toBe("Aguardando pagamento");
    expect(formatOrderStatusPtBr("awaiting_payment")).toBe("Aguardando pagamento");
    expect(formatOrderStatusPtBr("confirmed")).toBe("Confirmado");
    expect(formatOrderStatusPtBr("paid")).toBe("Confirmado");
    expect(formatOrderStatusPtBr("preparing")).toBe("Em preparo");
    expect(formatOrderStatusPtBr("ready")).toBe("Pronto");
    expect(formatOrderStatusPtBr("ready_for_pickup")).toBe("Pronto");
    expect(formatOrderStatusPtBr("out_for_delivery")).toBe("Saiu para entrega");
    expect(formatOrderStatusPtBr("in_route")).toBe("Saiu para entrega");
    expect(formatOrderStatusPtBr("delivered")).toBe("Entregue");
    expect(formatOrderStatusPtBr("completed")).toBe("Entregue");
    expect(formatOrderStatusPtBr("cancelled")).toBe("Cancelado");
  });

  it("persiste founder_switch_token em localStorage com TTL de 8h e mantém fail-closed em Produção", () => {
    const fakeToken = "hml_founder_token_1234567890_valid_signature";
    setStoredFounderSwitchToken(fakeToken);
    const rawLocal = window.localStorage.getItem(HML_FOUNDER_SWITCH_TOKEN_KEY);
    expect(rawLocal).toBeTruthy();
    expect(rawLocal).toContain("expiresAt");

    // Em Produção, SEMPRE false mesmo com token
    expect(
      isHmlFounderSwitcherEnabled("fepasantander@gmail.com", {
        supabaseUrl: "https://bfqidoduceusbqlnrsol.supabase.co",
        hostname: "ubtservicos.vercel.app",
        hasFounderSwitchToken: true,
      }),
    ).toBe(false);

    // Em Homologação, true com token mesmo logado em persona de loja
    expect(
      isHmlFounderSwitcherEnabled("estabelecimento.pizzas@ubt.com.br", {
        supabaseUrl: "https://xqujubbqcfqxkfczbidq.supabase.co",
        hostname: "ubt-homologacao.vercel.app",
        hasFounderSwitchToken: true,
      }),
    ).toBe(true);

    // Limpeza remove de ambos storages
    setStoredFounderSwitchToken(null);
    expect(window.localStorage.getItem(HML_FOUNDER_SWITCH_TOKEN_KEY)).toBeNull();
    expect(getStoredFounderSwitchToken()).toBeNull();
  });

  it("exibe item Config na EstabelecimentoBottomNav", () => {
    render(
      <MemoryRouter initialEntries={["/app/estabelecimento/est-1/home"]}>
        <EstabelecimentoBottomNav
          estabelecimentoId="est-1"
          accessContextOverride={{
            user_id: "u1",
            email: "estabelecimento.pizzas@ubt.com.br",
            nome: "Teste Pizzaria",
            global_role: "user",
            is_cnpj: true,
            associations: [],
            establishments: [
              {
                estabelecimento_id: "est-1",
                nome_fantasia: "Teste Pizzaria",
                categoria_principal: "pizzas",
                role: "gestao",
                status: "active",
                ativo: true,
              },
            ],
          }}
        />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("estab-bottom-nav-home")).toBeInTheDocument();
    expect(screen.getByTestId("estab-bottom-nav-gerenciar")).toBeInTheDocument();
    expect(screen.getByTestId("estab-bottom-nav-cardapio")).toBeInTheDocument();
    expect(screen.getByTestId("estab-bottom-nav-config")).toBeInTheDocument();
  });

  it("renderiza Modal de 2 Etapas com Comanda + WhatsApp + Impressão e mantém Mototaxista oculto por feature flag", async () => {
    expect(SHOW_MOTOTAXI_DISPATCH_CTA).toBe(false);

    render(
      <EstabelecimentoPrepDispatchModal
        open={true}
        storeName="Teste Pizzaria"
        submitting={false}
        onlineDrivers={[
          {
            vinculo_id: "v1",
            entregador_user_id: "drv-1",
            entregador_nome: "Entregador Teste UBT",
            is_online_shift: true,
          },
        ]}
        order={{
          id: "d79b6d33-e09a-4d13-bd81-04bc4f473f8f",
          modalidade: "entrega",
          endereco_entrega: "Rua Estufa II, 289 - Ubatuba",
          subtotal: 50,
          taxa_entrega: 12,
          total: 62,
          status: "confirmed",
          payment_status: "paid",
          created_at: new Date().toISOString(),
          pizza_pedido_itens: [
            {
              id: "it-1",
              sabor_1_nome: "Calabresa",
              tamanho: "grande",
              quantidade: 1,
            },
          ],
        }}
        onClose={() => {}}
        onConfirmStep1StartPrep={async () => true}
        onConfirmPickupEstimate={async () => {}}
        onSelectDeliveryDriver={async () => {}}
        onOwnStoreDelivery={async () => {}}
      />,
    );

    expect(screen.getByTestId("estab-prep-dispatch-modal")).toBeInTheDocument();
    expect(screen.getByTestId("estab-comanda-whatsapp-btn")).toBeInTheDocument();
    expect(screen.getByTestId("estab-comanda-print-btn")).toBeInTheDocument();
    expect(screen.queryByTestId("estab-modal-mototaxi-btn")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("estab-prep-step1-next-btn"));
    expect(await screen.findByTestId("estab-prep-step2-entrega")).toBeInTheDocument();
    expect(screen.getByTestId("estab-modal-driver-pick-drv-1")).toBeInTheDocument();
    expect(screen.queryByTestId("estab-modal-mototaxi-btn")).not.toBeInTheDocument();
  });
});
