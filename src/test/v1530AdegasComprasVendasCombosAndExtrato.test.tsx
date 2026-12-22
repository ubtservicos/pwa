import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const {
  mockNavigate,
  mockFrom,
  mockCreateSignedUrl,
  mockRpc,
  mockInsertCalls,
  mockUpsertCalls,
  mockToastInfo,
  mockToastError,
  mockWindowOpen,
} = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
  mockFrom: vi.fn(),
  mockCreateSignedUrl: vi.fn(),
  mockRpc: vi.fn(),
  mockInsertCalls: [] as Array<{ table: string; payload: any }>,
  mockUpsertCalls: [] as Array<{ table: string; payload: any }>,
  mockToastInfo: vi.fn(),
  mockToastError: vi.fn(),
  mockWindowOpen: vi.fn(),
}));

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: (...args: any[]) => mockToastError(...args),
    info: (...args: any[]) => mockToastInfo(...args),
  },
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (table: string) => mockFrom(table),
    rpc: (...args: any[]) => mockRpc(...args),
    storage: {
      from: () => ({
        createSignedUrl: (...args: any[]) => mockCreateSignedUrl(...args),
      }),
    },
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "user-1" } } }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      signOut: vi.fn().mockResolvedValue({ error: null }),
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "owner-adega-1",
    name: "Gestor Teste Adega",
    email: "estabelecimento.adegas@ubt.com.br",
    role: "usuario",
    isLoading: false,
  }),
}));

vi.mock("@/hooks/useAccessContext", () => ({
  clearAccessContextCache: vi.fn(),
  useAccessContext: () => ({
    context: {
      user_id: "owner-adega-1",
      email: "estabelecimento.adegas@ubt.com.br",
      nome: "Teste Adega",
      tipo_pessoa: "PJ",
      is_cnpj: true,
      global_role: "usuario",
      has_admin_access: true,
      has_app_access: false,
      memberships: [],
      establishment_memberships: [
        {
          membership_id: "mem-1",
          estabelecimento_id: "estab-adega-1",
          estabelecimento_nome: "Teste Adega",
          role: "gestao",
        },
      ],
      pending_unlink_requests: [],
    },
    loading: false,
    refresh: vi.fn(),
  }),
}));

vi.mock("@/hooks/useCheckoutFeeConfig", () => ({
  useCheckoutFeeConfig: () => ({ creditCardFeePercent: 4.99, loading: false }),
}));

vi.mock("@/hooks/useCanonicalUserPrefill", () => ({
  formatCanonicalAddressLine: () => "",
  useCanonicalUserPrefill: () => ({
    prefill: { address: {} },
    syncCanonicalProfile: vi.fn(),
  }),
}));

vi.mock("@/lib/establishmentProviderScope", () => ({
  resolveOperationalProviderScope: vi.fn().mockResolvedValue({
    providerUid: "owner-adega-1",
    establishmentId: "estab-adega-1",
    establishmentName: "Teste Adega",
  }),
}));

vi.mock("@/components/hml/HmlHeaderAvatarButton", () => ({
  HmlHeaderAvatarButton: () => <div data-testid="hml-avatar-stub" />,
}));

import {
  computeAdegaAveragePrice,
  computeAdegaComboSummary,
  parseAdegaComboItems,
} from "@/lib/adegasCatalog";
import {
  buildOrderReceiptText,
  buildOrderReceiptWhatsAppUrl,
  normalizeBrazilWhatsAppDigits,
} from "@/lib/establishmentReceipt";
import { clearAdegaCartForStore, writeAdegaCartForStore } from "@/lib/adegaCart";
import AdegaCatalogPage from "@/pages/AdegaCatalogPage";
import AdegaCarrinhoPage from "@/pages/AdegaCarrinhoPage";
import PrestadorAdegaCardapioPage from "@/pages/PrestadorAdegaCardapioPage";
import { AdegaMenuWizardModal } from "@/components/menu/AdegaMenuWizardModal";
import EstabelecimentoGerenciarPage from "@/pages/estabelecimento/EstabelecimentoGerenciarPage";

function makeChain(table: string, result: { data?: any; error?: any } = { data: [], error: null }) {
  const ch: any = {
    select: vi.fn(() => ch),
    eq: vi.fn(() => ch),
    in: vi.fn(() => ch),
    or: vi.fn(() => ch),
    order: vi.fn(() => ch),
    limit: vi.fn(() => ch),
    insert: vi.fn((payload: any) => {
      mockInsertCalls.push({ table, payload });
      return ch;
    }),
    update: vi.fn(() => ch),
    upsert: vi.fn((payload: any) => {
      mockUpsertCalls.push({ table, payload });
      return ch;
    }),
    delete: vi.fn(() => ch),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    single: vi.fn(() => Promise.resolve(result)),
    then: (resolve: any, reject?: any) => Promise.resolve(result).then(resolve, reject),
  };
  return ch;
}

describe("v1.53.0 — Fase 1 Redesign Adegas (App-Compras, App-Vendas, Combos, Preço Médio & Extrato Recibo/NFS-e/WhatsApp)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    clearAdegaCartForStore();
    mockInsertCalls.length = 0;
    mockUpsertCalls.length = 0;
    mockRpc.mockResolvedValue({ data: { provider_user_id: "owner-adega-1" }, error: null });
    mockCreateSignedUrl.mockResolvedValue({
      data: { signedUrl: "https://signed.example.com/danfse.pdf" },
      error: null,
    });
    vi.stubGlobal("open", mockWindowOpen);
  });

  it("1. Helpers puros: combo summary, preço médio e WhatsApp/recibo funcionam com precisão", () => {
    const parsed = parseAdegaComboItems([
      { item_id: "i1", nome: "Heineken Long Neck", quantidade: 6, preco_unitario: 11 },
      { item_id: "i2", nome: "Gelo de Coco", quantidade: 2, preco_unitario: 5.5 },
    ]);
    const summary = computeAdegaComboSummary(parsed, 64.9);
    expect(summary.itemsSum).toBe(77);
    expect(summary.savingsAmount).toBe(12.1);
    expect(summary.savingsPercent).toBe(16);
    expect(summary.summaryText).toBe("6x Heineken Long Neck + 2x Gelo de Coco");

    expect(computeAdegaAveragePrice([10, 12, 14])).toEqual({
      average: 12,
      count: 3,
      min: 10,
      max: 14,
    });
    expect(computeAdegaAveragePrice([])).toEqual({
      average: null,
      count: 0,
      min: null,
      max: null,
    });

    expect(normalizeBrazilWhatsAppDigits("(12) 99123-4567")).toBe("5512991234567");
    expect(normalizeBrazilWhatsAppDigits("")).toBeNull();

    const receiptText = buildOrderReceiptText(
      {
        id: "abcdef12-0000-0000-0000-000000000000",
        total: 74.9,
        subtotal: 64.9,
        taxa_entrega: 10,
        payment_method: "pix",
        modalidade: "entrega",
        created_at: "2026-12-18T15:00:00Z",
        customer_name: "Maria Cliente",
        items: [{ nome: "Combo Praia Gelada", quantidade: 1, preco_unitario: 64.9, subtotal: 64.9 }],
        nfse: {
          id: "nf-1",
          status: "authorized",
          numero_nfse: "42",
          chave_acesso: "CHAVE12345",
        },
      },
      "Teste Adega",
      "https://signed.example.com/danfse.pdf",
    );
    expect(receiptText).toContain("RECIBO DO PEDIDO #ABCDEF12");
    expect(receiptText).toContain("1x Combo Praia Gelada");
    expect(receiptText).toContain("NFS-e Autorizada Nº 42");

    const waUrl = buildOrderReceiptWhatsAppUrl({
      phone: "(12) 99123-4567",
      storeName: "Teste Adega",
      order: {
        id: "abcdef12-0000-0000-0000-000000000000",
        total: 74.9,
        subtotal: 64.9,
        taxa_entrega: 10,
        payment_method: "pix",
        created_at: "2026-12-18T15:00:00Z",
        customer_name: "Maria Cliente",
        items: [{ nome: "Combo Praia Gelada", quantidade: 1, preco_unitario: 64.9, subtotal: 64.9 }],
      },
      nfseSignedUrl: "https://signed.example.com/danfse.pdf",
    });
    expect(waUrl).toContain("https://wa.me/5512991234567?text=");
    expect(decodeURIComponent(waUrl || "")).toContain("Teste Adega");
    expect(decodeURIComponent(waUrl || "")).toContain("#ABCDEF12");
  });

  it("2. App-Compras (AdegaCatalogPage): chips multi-select ON/OFF, OrderBy rápido A-Z/Z-A, breakdown de Combo e preço de/por", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "prestador_adega") {
        return makeChain(table, {
          data: {
            user_id: "adega-1",
            nome_fantasia: "Teste Adega",
            rua: "Av. Iperoig",
            numero: "250",
            bairro: "Centro",
            cidade: "Ubatuba",
            online: true,
            aceita_entrega: true,
            aceita_retirada: true,
            taxa_entrega: 10,
          },
          error: null,
        });
      }
      if (table === "prestador_adega_cardapio_config") {
        return makeChain(table, {
          data: [
            {
              item_id: "i-combo",
              preco_venda: 77,
              em_promocao: true,
              preco_promocional: 64.9,
              is_combo: true,
              combo_itens: [
                { item_id: "i-cerv", nome: "Heineken Long Neck", quantidade: 6, preco_unitario: 11 },
                { item_id: "i-gelo", nome: "Gelo de Coco", quantidade: 2, preco_unitario: 5.5 },
              ],
              oferece_temperatura: true,
              ativo: true,
              em_estoque: true,
            },
            {
              item_id: "i-gelo",
              preco_venda: 5.5,
              em_promocao: false,
              preco_promocional: null,
              is_combo: false,
              combo_itens: [],
              oferece_temperatura: false,
              ativo: true,
              em_estoque: true,
            },
            {
              item_id: "i-snack",
              preco_venda: 5.0,
              em_promocao: false,
              preco_promocional: null,
              is_combo: false,
              combo_itens: [],
              oferece_temperatura: false,
              ativo: true,
              em_estoque: true,
            },
          ],
          error: null,
        });
      }
      if (table === "adega_catalogo_itens") {
        return makeChain(table, {
          data: [
            {
              id: "i-combo",
              secao: "bebidas_alcoolicas",
              tipo_produto: "Combos",
              marca: "Heineken",
              nome: "Combo Praia Gelada",
              descricao: "Kit praia",
              proibido_menores: true,
              suporta_temperatura: true,
              is_combo: true,
              ordem: 1,
            },
            {
              id: "i-gelo",
              secao: "gelos_churrasco",
              tipo_produto: "Gelo",
              marca: "Gelo UBT",
              nome: "Gelo de Coco",
              descricao: "200ml",
              proibido_menores: false,
              suporta_temperatura: false,
              is_combo: false,
              ordem: 2,
            },
            {
              id: "i-snack",
              secao: "snacks_doces",
              tipo_produto: "Snacks",
              marca: "Torcida",
              nome: "Torcida Churrasco",
              descricao: "70g",
              proibido_menores: false,
              suporta_temperatura: false,
              is_combo: false,
              ordem: 3,
            },
          ],
          error: null,
        });
      }
      return makeChain(table);
    });

    render(
      <MemoryRouter initialEntries={["/app/adegas/adega-1"]}>
        <Routes>
          <Route path="/app/adegas/:prestadorId" element={<AdegaCatalogPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("adega-combo-breakdown-i-combo")).toHaveTextContent(
      "6x Heineken Long Neck + 2x Gelo de Coco",
    );
    expect(screen.getByTestId("adega-combo-breakdown-i-combo")).toHaveTextContent(
      "Economize R$ 12,10 · 16% OFF",
    );
    expect(screen.getByTestId("adega-vitrine-old-price-i-combo")).toHaveTextContent("de R$ 77,00");
    expect(screen.getByTestId("adega-vitrine-price-i-combo")).toHaveTextContent("por R$ 64,90");

    // Chips multi-select ON/OFF: liga Alcoólicas + Gelos & Churrasco simultaneamente (esconde Snacks)
    fireEvent.click(screen.getByTestId("adega-chip-bebidas_alcoolicas"));
    fireEvent.click(screen.getByTestId("adega-chip-gelos_churrasco"));
    expect(screen.getByTestId("adega-vitrine-item-i-combo")).toBeInTheDocument();
    expect(screen.getByTestId("adega-vitrine-item-i-gelo")).toBeInTheDocument();
    expect(screen.queryByTestId("adega-vitrine-item-i-snack")).not.toBeInTheDocument();

    // OrderBy rápido A-Z -> Z-A
    fireEvent.click(screen.getByTestId("adega-quick-sort-az-za-btn"));
    expect(screen.getByTestId("adega-quick-sort-az-za-btn")).toHaveTextContent("Z–A");
    const firstAfterZa = screen.getByTestId("adega-catalog-list").children[0];
    expect(firstAfterZa.getAttribute("data-testid")).toBe("adega-vitrine-item-i-gelo");
  });

  it("3. App-Compras (AdegaCarrinhoPage): exige número manual obrigatório na entrega quando a rua não tem número", async () => {
    writeAdegaCartForStore(
      {
        prestador_id: "adega-1",
        store: {
          user_id: "adega-1",
          nome_fantasia: "Teste Adega",
          online: true,
          aceita_entrega: true,
          aceita_retirada: true,
          taxa_entrega: 10,
          aviso_frete_ativo: true,
        },
        items: [
          {
            cart_key: "i-gelo:padrao",
            item_id: "i-gelo",
            nome: "Gelo de Coco",
            marca: "Gelo UBT",
            secao: "gelos_churrasco",
            preco_unitario: 5.5,
            temperatura: null,
            quantidade: 2,
            proibido_menores: false,
          },
        ],
      },
      "adega-1",
    );

    mockFrom.mockImplementation((table: string) => {
      if (table === "adega_pedidos") return makeChain(table, { data: { id: "ped-999" }, error: null });
      return makeChain(table, { data: [], error: null });
    });

    render(
      <MemoryRouter initialEntries={["/app/adegas/carrinho"]}>
        <AdegaCarrinhoPage />
      </MemoryRouter>,
    );

    // Preenche apenas rua sem número -> deve bloquear com erro explícito
    fireEvent.change(screen.getByTestId("adega-endereco-input"), {
      target: { value: "Av. Iperoig, Centro, Ubatuba" },
    });
    fireEvent.click(screen.getByTestId("adega-finalize-order-btn"));
    expect(await screen.findByTestId("adega-cart-error")).toHaveTextContent(
      /Informe o número do imóvel/i,
    );

    // Preenche número manual -> prossegue e envia endereço composto
    fireEvent.change(screen.getByTestId("adega-numero-input"), { target: { value: "412" } });
    fireEvent.click(screen.getByTestId("adega-finalize-order-btn"));

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/app/adegas/pedido/ped-999?pay=pix", {
        replace: true,
      });
    });
    const orderInsert = mockInsertCalls.find((c) => c.table === "adega_pedidos");
    expect(orderInsert?.payload.endereco_entrega).toContain("nº 412");
  });

  it("4. App-Vendas (PrestadorAdegaCardapioPage): grupos iniciam FECHADOS, expandem na busca/clique, OrderBy A-Z/Z-A e + Combo com cálculo de economia", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "adega_catalogo_itens") {
        return makeChain(table, {
          data: [
            {
              id: "i-brahma",
              prestador_id: null,
              secao: "bebidas_alcoolicas",
              tipo_produto: "Cerveja",
              marca: "Brahma",
              nome: "Brahma Lata",
              descricao: "350ml",
              preco_sugerido: 5.5,
              proibido_menores: true,
              ativo_padrao: true,
              ordem: 1,
            },
            {
              id: "i-heineken",
              prestador_id: null,
              secao: "bebidas_alcoolicas",
              tipo_produto: "Cerveja",
              marca: "Heineken",
              nome: "Heineken Long Neck",
              descricao: "330ml",
              preco_sugerido: 11.0,
              proibido_menores: true,
              ativo_padrao: true,
              ordem: 2,
            },
          ],
          error: null,
        });
      }
      if (table === "prestador_adega_cardapio_config") {
        return makeChain(table, { data: [], error: null });
      }
      return makeChain(table);
    });

    render(
      <MemoryRouter>
        <PrestadorAdegaCardapioPage />
      </MemoryRouter>,
    );

    const groupToggle = await screen.findByTestId("adega-subgroup-toggle-cerveja");
    // Inicia FECHADO por padrão
    expect(groupToggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByTestId("adega-cardapio-item-i-brahma")).not.toBeInTheDocument();
    expect(screen.getByTestId("adega-subgroup-count-cerveja")).toHaveTextContent("2/2 ativos");

    // Expansão sob toque + OrderBy Z-A
    fireEvent.click(groupToggle);
    expect(screen.getByTestId("adega-cardapio-item-i-brahma")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("adega-store-sort-za"));
    const itemsInGroup = screen
      .getByTestId("adega-subgroup-section-cerveja")
      .querySelectorAll('[data-testid^="adega-cardapio-item-"]');
    expect(itemsInGroup[0].getAttribute("data-testid")).toBe("adega-cardapio-item-i-heineken");

    // Fecha de volta e valida auto-expansão durante busca
    fireEvent.click(groupToggle);
    expect(screen.queryByTestId("adega-cardapio-item-i-heineken")).not.toBeInTheDocument();
    fireEvent.change(screen.getByTestId("adega-cardapio-search"), { target: { value: "Heineken" } });
    expect(screen.getByTestId("adega-cardapio-item-i-heineken")).toBeInTheDocument();

    // Abre Construtor de Combos (+ Combo), seleciona 2 produtos e valida cálculo de economia
    fireEvent.click(screen.getByTestId("adega-add-combo-btn"));
    expect(screen.getByTestId("adega-combo-builder-modal")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("adega-combo-name-input"), {
      target: { value: "Combo Teste HML" },
    });
    fireEvent.click(screen.getByTestId("adega-combo-add-i-brahma"));
    fireEvent.click(screen.getByTestId("adega-combo-add-i-heineken"));
    expect(screen.getByTestId("adega-combo-items-sum")).toHaveTextContent("R$ 16,50");
    fireEvent.change(screen.getByTestId("adega-combo-price-input"), { target: { value: "13,00" } });
    expect(screen.getByTestId("adega-combo-savings-banner")).toHaveTextContent(
      "Economize R$ 3,50 · 21% OFF",
    );
  });

  it("5. AdegaMenuWizardModal exibe Preço Médio vigente nas Adegas e fallback de produto inédito", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "prestador_adega_cardapio_config") {
        return makeChain(table, {
          data: [{ preco_venda: 10 }, { preco_venda: 12 }],
          error: null,
        });
      }
      return makeChain(table);
    });

    const { rerender } = render(
      <AdegaMenuWizardModal
        isOpen={true}
        mode="store"
        title="Editar Item"
        isEditing={true}
        initialDraft={{
          id: "i-heineken",
          secao: "bebidas_alcoolicas",
          tipo_produto: "Cerveja",
          marca: "Heineken",
          nome: "Heineken Long Neck",
          descricao: "330ml",
          preco: "11,00",
          preco_promocional: "",
          proibido_menores: true,
          suporta_temperatura: true,
          is_combo: false,
          em_promocao: false,
          ativo_padrao: true,
          ordem: "1",
        }}
        catalogItems={[]}
        saving={false}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("adega-wizard-avg-price-card")).toHaveTextContent("R$ 11,00");
    });

    mockFrom.mockImplementation(() => makeChain("prestador_adega_cardapio_config", { data: [], error: null }));
    rerender(
      <AdegaMenuWizardModal
        isOpen={true}
        mode="store"
        title="Novo Produto"
        isEditing={false}
        initialDraft={{
          secao: "bebidas_alcoolicas",
          tipo_produto: "Cerveja",
          marca: "Artesanal",
          nome: "Cerveja Inédita Ubatuba",
          descricao: "500ml",
          preco: "18,00",
          preco_promocional: "",
          proibido_menores: true,
          suporta_temperatura: true,
          is_combo: false,
          em_promocao: false,
          ativo_padrao: true,
          ordem: "999",
        }}
        catalogItems={[]}
        saving={false}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("adega-wizard-avg-price-card")).toHaveTextContent(
        "Produto inédito — sem média cadastrada ainda",
      );
    });
  });

  it("6. EstabelecimentoGerenciarPage > Extrato: Recibo modal, download DANFSe PDF via Storage e Enviar via WhatsApp", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "estabelecimentos") {
        return makeChain(table, {
          data: {
            id: "estab-adega-1",
            owner_user_id: "owner-adega-1",
            nome_fantasia: "Teste Adega",
            categoria_principal: "adegas",
            status: "active",
            aberto_para_pedidos: true,
          },
          error: null,
        });
      }
      if (table === "prestador_adega") {
        return makeChain(table, {
          data: { aceita_entrega: true, aceita_retirada: true, taxa_entrega: 10 },
          error: null,
        });
      }
      if (table === "estabelecimento_memberships") {
        return makeChain(table, { data: [], error: null });
      }
      if (table === "adega_pedidos") {
        return makeChain(table, {
          data: [
            {
              id: "ord-adega-1111",
              tomador_id: "cust-1",
              modalidade: "entrega",
              endereco_entrega: "Av. Iperoig, 300",
              subtotal: 64.9,
              taxa_entrega: 10,
              total: 74.9,
              payment_method: "pix",
              status: "completed",
              created_at: "2026-12-18T14:30:00Z",
              adega_pedido_itens: [
                {
                  nome_snapshot: "Combo Praia Gelada",
                  quantidade: 1,
                  preco_unitario: 64.9,
                  subtotal: 64.9,
                  temperatura: "gelada",
                },
              ],
            },
            {
              id: "ord-adega-2222",
              tomador_id: "cust-no-phone",
              modalidade: "retirada",
              subtotal: 20,
              taxa_entrega: 0,
              total: 20,
              payment_method: "credit_card",
              status: "confirmed",
              created_at: "2026-12-18T15:00:00Z",
              adega_pedido_itens: [],
            },
          ],
          error: null,
        });
      }
      if (table === "usuarios") {
        return makeChain(table, {
          data: [
            { id: "cust-1", nome: "João Comprador", telefone: "(12) 99123-4567" },
            { id: "cust-no-phone", nome: "Ana Sem Telefone", telefone: null },
          ],
          error: null,
        });
      }
      if (table === "profiles") {
        return makeChain(table, { data: [], error: null });
      }
      if (table === "nfse_emissoes") {
        return makeChain(table, {
          data: [
            {
              id: "nf-1",
              origem_id: "ord-adega-1111",
              status: "authorized",
              numero_nfse: "18",
              chave_acesso: "CHAVE-NFSE-18",
              danfse_pdf_path: "homologacao/DPS18/danfse.pdf",
            },
          ],
          error: null,
        });
      }
      return makeChain(table);
    });

    render(
      <MemoryRouter initialEntries={["/app/estabelecimento/estab-adega-1/gerenciar"]}>
        <Routes>
          <Route
            path="/app/estabelecimento/:id/gerenciar"
            element={<EstabelecimentoGerenciarPage />}
          />
        </Routes>
      </MemoryRouter>,
    );

    const extratoTab = await screen.findByTestId("estab-gerenciar-tab-extrato");
    fireEvent.click(extratoTab);

    // 1. Recibo modal abre com itens e total
    fireEvent.click(await screen.findByTestId("estab-extrato-receipt-btn-ord-adega-1111"));
    expect(screen.getByTestId("estab-extrato-receipt-modal")).toHaveTextContent(
      "Combo Praia Gelada",
    );
    expect(screen.getByTestId("estab-extrato-receipt-modal")).toHaveTextContent("CHAVE-NFSE-18");

    // 2. Baixar NFS-e (PDF) gera signed URL do bucket nfse-docs
    fireEvent.click(screen.getByTestId("estab-extrato-nfse-btn-ord-adega-1111"));
    await waitFor(() => {
      expect(mockCreateSignedUrl).toHaveBeenCalledWith("homologacao/DPS18/danfse.pdf", 180);
      expect(mockWindowOpen).toHaveBeenCalledWith(
        "https://signed.example.com/danfse.pdf",
        "_blank",
        "noopener,noreferrer",
      );
    });

    // Pedido sem NFS-e mostra badge discreto
    expect(screen.getByTestId("estab-extrato-nfse-status-ord-adega-2222")).toHaveTextContent(
      "Não emitida",
    );

    // 3. Enviar via WhatsApp abre wa.me com dados do pedido e toast amigável quando sem telefone
    fireEvent.click(screen.getByTestId("estab-extrato-whatsapp-btn-ord-adega-1111"));
    await waitFor(() => {
      const waCall = mockWindowOpen.mock.calls.find((c) =>
        String(c[0]).startsWith("https://wa.me/5512991234567"),
      );
      expect(waCall).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId("estab-extrato-whatsapp-btn-ord-adega-2222"));
    expect(mockToastInfo).toHaveBeenCalledWith(
      expect.stringMatching(/não possui telefone cadastrado/i),
    );
  });

  it("7. Contrato estático: migration 100% DDL pura, seed HML fail-closed, higiene UI e SW v90", () => {
    const migSql = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261218010000_adega_combos_itens_and_rls_unlock.sql",
      ),
      "utf8",
    );
    expect(migSql).toContain("combo_itens");
    expect(migSql).toContain("produto_padrao_id");
    expect(migSql).toContain("nome_normalizado");
    expect(migSql).toContain("prestador_adega_select_own_admin_or_public_online");
    expect(migSql).toContain("nfse_emissoes_establishment_select");
    expect(migSql).toContain("NOTIFY pgrst, 'reload schema'");
    expect(migSql).not.toMatch(/\bINSERT\s+INTO\b/i);

    const seedSrc = fs.readFileSync(
      path.resolve(process.cwd(), "scripts/hml/seed-hml-adega-ops.mjs"),
      "utf8",
    );
    expect(seedSrc).toContain("xqujubbqcfqxkfczbidq");
    expect(seedSrc).toContain("bfqidoduceusbqlnrsol");
    expect(seedSrc).toContain("process.exit(1)");

    const uiFiles = [
      "src/pages/AdegaCatalogPage.tsx",
      "src/pages/AdegaCarrinhoPage.tsx",
      "src/pages/PrestadorAdegaCardapioPage.tsx",
      "src/components/menu/AdegaComboBuilderModal.tsx",
      "src/components/menu/AdegaMenuWizardModal.tsx",
      "src/pages/estabelecimento/EstabelecimentoGerenciarPage.tsx",
    ];
    for (const rel of uiFiles) {
      const src = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
      expect(src, `${rel} sem window.alert`).not.toContain("window.alert(");
      expect(src, `${rel} sem window.confirm`).not.toContain("window.confirm(");
      expect(src, `${rel} sem .rpc().catch`).not.toMatch(/\.rpc\([^)]*\)\.catch\(/);
      expect(src, `${rel} sem .from().catch`).not.toMatch(/\.from\([^)]*\)\.catch\(/);
    }

    const comboModalSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/menu/AdegaComboBuilderModal.tsx"),
      "utf8",
    );
    expect(comboModalSrc).toContain("max-h-[90dvh]");

    const swSrc = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf8");
    const htmlSrc = fs.readFileSync(path.resolve(process.cwd(), "index.html"), "utf8");
    expect(swSrc).toContain("ubt-v102-prod-20261222");
    expect(htmlSrc).toContain("/sw.js?v=20261222_v102");
  });
});
