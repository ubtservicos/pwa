import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const mockNavigate = vi.fn();
const mockFrom = vi.fn();
const mockRpc = vi.fn();
const mockInvoke = vi.fn();

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (table: string) => mockFrom(table),
    rpc: (...args: any[]) => mockRpc(...args),
    functions: {
      invoke: (...args: any[]) => mockInvoke(...args),
    },
    channel: () => ({
      on: () => ({ subscribe: () => ({}) }),
    }),
    removeChannel: vi.fn(),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "tomador-1" } } }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "tomador-1",
    name: "Cliente UBT",
    email: "cliente@ubt.app",
    role: "usuario",
    isLoading: false,
  }),
}));

vi.mock("@/hooks/useCheckoutFeeConfig", () => ({
  useCheckoutFeeConfig: () => ({ creditCardFeePercent: 4.99, loading: false }),
}));

vi.mock("@/components/Payment/CheckoutUniversal", () => ({
  default: () => <div data-testid="checkout-universal-stub" />,
}));

import { extractEdgeFunctionErrorMessage } from "@/lib/edgeFunctionError";
import { mapStrictNominatimAddress } from "@/lib/addressParser";
import {
  GpsAddressNumberModal,
  parseGpsReverseAddress,
  validateConfirmedStreet,
} from "@/components/shared/GpsAddressNumberModal";
import { optimizeHalfAndHalfPizzas } from "@/lib/pizzaComboOptimizer";
import { clearPizzaCart, type PizzaCartItem } from "@/lib/pizzaCart";
import PizzaCatalogPage from "@/pages/PizzaCatalogPage";
import PizzaPedidoPage from "@/pages/PizzaPedidoPage";
import { DeliveryPinConfirmModal } from "@/components/shared/DeliveryPinConfirmModal";
import { EntregadorMultiStorePanel } from "@/components/entregador/EntregadorMultiStorePanel";

function makeChain(result: { data?: any; error?: any } = { data: [], error: null }) {
  const ch: any = {
    select: vi.fn(() => ch),
    eq: vi.fn(() => ch),
    in: vi.fn(() => ch),
    order: vi.fn(() => ch),
    limit: vi.fn(() => ch),
    insert: vi.fn(() => ch),
    update: vi.fn(() => ch),
    delete: vi.fn(() => ch),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    single: vi.fn(() => Promise.resolve(result)),
    then: (resolve: any) => Promise.resolve(result).then(resolve),
  };
  return ch;
}

describe("v1.39.1 — Fix 503 PIX, GPS Estrito + ViaCEP, Modais Cardápio/Otimizador e PIN 4 Dígitos", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    clearPizzaCart();
  });

  it("1. Migration 20261209040000 libera 'pizza'/'adega' em pagamentos_split e extractEdgeFunctionErrorMessage extrai erro real JSON", async () => {
    const migSql = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261209040000_pizza_menu_promo_groups_and_delivery_pin.sql",
      ),
      "utf8",
    );
    expect(migSql).toContain("pagamentos_split_service_type_check");
    expect(migSql).toContain("'pizza'::text");
    expect(migSql).toContain("'adega'::text");
    expect(migSql).toContain("entregador_update_assigned_order_status");
    expect(migSql).toContain("establishment_complete_delivery_with_pin");
    expect(migSql).toContain("invalid_delivery_pin");
    // Segurança: entregador_list_my_assigned_orders retorna requires_delivery_pin e NÃO expõe delivery_pin
    expect(migSql).toContain("requires_delivery_pin");
    const listRpcSection = migSql.slice(
      migSql.indexOf("CREATE OR REPLACE FUNCTION public.entregador_list_my_assigned_orders"),
      migSql.indexOf("-- 5. Update entregador_update_assigned_order_status"),
    );
    expect(listRpcSection).not.toContain("p.delivery_pin,");

    // extractEdgeFunctionErrorMessage lê o corpo JSON real de error.context
    const fakeResponse = new Response(
      JSON.stringify({
        success: false,
        error: "split_reservation_failed",
        message: "Não foi possível reservar o lançamento contábil.",
      }),
      { status: 503, headers: { "Content-Type": "application/json" } },
    );
    const extracted = await extractEdgeFunctionErrorMessage(
      { message: "Edge Function returned a non-2xx status code", context: fakeResponse },
      null,
      "Fallback",
    );
    expect(extracted).toBe("Não foi possível reservar o lançamento contábil.");
  });

  it("2. Parser estrito de endereço NUNCA promove 'Estufa II' para Rua nem 'Ubatuba' para Bairro + busca ViaCEP preenche Rua/Bairro e foca Número", async () => {
    // Caso exato relatado pelo fundador
    const parsedBairroOnly = parseGpsReverseAddress("Estufa II, Ubatuba - SP (-23.45556, -45.07732)");
    expect(parsedBairroOnly.rua).toBe("");
    expect(parsedBairroOnly.bairro).toBe("Estufa II");
    expect(parsedBairroOnly.cidade).toBe("Ubatuba");

    // Nominatim sem road -> rua vazia, bairro = Estufa II, cidade = Ubatuba
    const mappedNom = mapStrictNominatimAddress({
      suburb: "Estufa II",
      city: "Ubatuba",
    });
    expect(mappedNom.rua).toBe("");
    expect(mappedNom.bairro).toBe("Estufa II");
    expect(mappedNom.cidade).toBe("Ubatuba");

    // Validação impede confirmar bairro ou cidade no campo Rua
    expect(validateConfirmedStreet("Estufa II", "Estufa II", "Ubatuba")).toBeTruthy();
    expect(validateConfirmedStreet("Ubatuba", "", "Ubatuba")).toBeTruthy();
    expect(validateConfirmedStreet("Rua das Orquídeas", "Estufa II", "Ubatuba")).toBeNull();

    // Mock ViaCEP 8 dígitos preenchendo Rua + Bairro + Cidade no Modal
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          cep: "11680-000",
          logradouro: "Rua das Orquídeas",
          bairro: "Estufa II",
          localidade: "Ubatuba",
          uf: "SP",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const onConfirm = vi.fn();
    render(
      <GpsAddressNumberModal
        isOpen
        initialAddress="Estufa II, Ubatuba - SP (-23.45556, -45.07732)"
        onClose={vi.fn()}
        onConfirm={onConfirm}
      />,
    );

    // Rua inicia vazia com aviso claro, Bairro = Estufa II, botão confirmar desabilitado
    expect((screen.getByTestId("gps-modal-rua-input") as HTMLInputElement).value).toBe("");
    expect((screen.getByTestId("gps-modal-bairro-input") as HTMLInputElement).value).toBe("Estufa II");
    expect(screen.getByTestId("gps-modal-missing-street-hint")).toBeTruthy();
    expect((screen.getByTestId("gps-modal-confirm-btn") as HTMLButtonElement).disabled).toBe(true);

    // Digita CEP 11680000 -> dispara ViaCEP -> preenche Rua exata
    fireEvent.change(screen.getByTestId("gps-modal-cep-input"), {
      target: { value: "11680000" },
    });

    await waitFor(() => {
      expect((screen.getByTestId("gps-modal-rua-input") as HTMLInputElement).value).toBe(
        "Rua das Orquídeas",
      );
    });
    expect(fetchSpy).toHaveBeenCalled();

    fireEvent.change(screen.getByTestId("gps-modal-numero-input"), { target: { value: "289" } });
    fireEvent.click(screen.getByTestId("gps-modal-confirm-btn"));

    expect(onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({
        rua: "Rua das Orquídeas",
        numero: "289",
        bairro: "Estufa II",
        cidade: "Ubatuba",
        fullAddress: "Rua das Orquídeas, 289 — Estufa II, Ubatuba",
      }),
    );
  });

  it("3. optimizeHalfAndHalfPizzas economiza exatamente R$ 27,10 em (84+44,90) + (72+44,90), não mistura tamanhos e fica neutro se já ótimo", () => {
    const makeHalf = (
      key: string,
      tamanho: "grande" | "media",
      s1Id: string,
      s1Nome: string,
      s1Preco: number,
      s2Id: string,
      s2Nome: string,
      s2Preco: number,
    ): PizzaCartItem => ({
      cart_key: key,
      tipo_item: "pizza",
      tamanho,
      is_meio_a_meio: true,
      sabor_1_id: s1Id,
      sabor_1_nome: s1Nome,
      sabor_1_preco: s1Preco,
      sabor_2_id: s2Id,
      sabor_2_nome: s2Nome,
      sabor_2_preco: s2Preco,
      winning_half: s1Preco >= s2Preco ? 1 : 2,
      borda_id: null,
      borda_nome: null,
      borda_preco: 0,
      quantidade: 1,
      preco_unitario: Math.max(s1Preco, s2Preco),
    });

    // Sub-ótimo: (84 + 44,90 = 84) + (72 + 44,90 = 72) = 156,00
    // Ótimo: (84 + 72 = 84) + (44,90 + 44,90 = 44,90) = 128,90 -> Economia = R$ 27,10
    const res = optimizeHalfAndHalfPizzas([
      makeHalf("p1", "grande", "camarao", "Camarão", 84, "mussarela", "Mussarela", 44.9),
      makeHalf("p2", "grande", "file", "Filé Mignon", 72, "calabresa", "Calabresa", 44.9),
    ]);
    expect(res.hasSavings).toBe(true);
    expect(res.originalHalfTotal).toBe(156);
    expect(res.optimizedHalfTotal).toBe(128.9);
    expect(res.savingsAmount).toBe(27.1);
    expect(res.optimizedPairs).toHaveLength(2);
    expect(res.optimizedPairs[0].price).toBe(84);
    expect(res.optimizedPairs[1].price).toBe(44.9);

    // Tamanhos diferentes NUNCA se misturam
    const diffSizes = optimizeHalfAndHalfPizzas([
      makeHalf("m1", "media", "camarao", "Camarão", 71.4, "mussarela", "Mussarela", 38.17),
      makeHalf("g1", "grande", "file", "Filé Mignon", 72, "calabresa", "Calabresa", 44.9),
    ]);
    expect(diffSizes.hasSavings).toBe(false);
    expect(diffSizes.savingsAmount).toBe(0);

    // Já na configuração ótima -> neutro
    const alreadyOptimal = optimizeHalfAndHalfPizzas([
      makeHalf("o1", "grande", "camarao", "Camarão", 84, "file", "Filé Mignon", 72),
      makeHalf("o2", "grande", "mussarela", "Mussarela", 44.9, "calabresa", "Calabresa", 44.9),
    ]);
    expect(alreadyOptimal.hasSavings).toBe(false);
    expect(alreadyOptimal.savingsAmount).toBe(0);
  });

  it("4. PizzaCatalogPage absorve espaço quando foto_url=null, abre Modal Otimizador de R$ 27,10 e abre Modal Carrinho com PIX 0% vs Cartão +4,99%", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "prestador_pizza") {
        return makeChain({
          data: {
            user_id: "pizzaria-1",
            nome_fantasia: "Teste Pizzaria",
            rua: "Av. Iperoig",
            numero: "100",
            bairro: "Centro",
            cidade: "Ubatuba",
            latitude: -23.4336,
            longitude: -45.0838,
            online: true,
            aceita_entrega: true,
            aceita_retirada: true,
            taxa_entrega: 12,
            aviso_frete_ativo: true,
            tempo_medio_preparo_min: 35,
            permite_meio_a_meio: true,
            tamanhos_ativos: ["broto", "media", "grande", "familia"],
            multiplicador_broto: 0.65,
            multiplicador_media: 0.85,
            multiplicador_familia: 1.25,
          },
          error: null,
        });
      }
      if (table === "prestador_pizza_cardapio_config") {
        return makeChain({
          data: [
            { item_id: "camarao", preco_venda: 84, grupo_cardapio: "Frutos do Mar", em_promocao: false, foto_url: null, ativo: true, em_estoque: true },
            { item_id: "file", preco_venda: 72, grupo_cardapio: "Especiais", em_promocao: false, foto_url: null, ativo: true, em_estoque: true },
            { item_id: "mussarela", preco_venda: 44.9, grupo_cardapio: "Promoção 1", em_promocao: true, foto_url: null, ativo: true, em_estoque: true },
            { item_id: "calabresa", preco_venda: 44.9, grupo_cardapio: "Promoção 1", em_promocao: true, foto_url: null, ativo: true, em_estoque: true },
          ],
          error: null,
        });
      }
      if (table === "pizza_catalogo_itens") {
        return makeChain({
          data: [
            { id: "camarao", secao: "especiais", ingrediente_principal: "frutos_do_mar", nome: "Camarão com Catupiry", descricao: "Camarão fresco e catupiry", ingredientes_tags: ["camarao"], permite_meio_a_meio: true, ordem: 1 },
            { id: "file", secao: "especiais", ingrediente_principal: "carnes_embutidos", nome: "Filé Mignon com Cheddar", descricao: "Iscas de filé e cheddar", ingredientes_tags: ["carne"], permite_meio_a_meio: true, ordem: 2 },
            { id: "mussarela", secao: "tradicionais", ingrediente_principal: "queijos", nome: "Mussarela", descricao: "Queijo mussarela", ingredientes_tags: ["queijo"], permite_meio_a_meio: true, ordem: 3 },
            { id: "calabresa", secao: "tradicionais", ingrediente_principal: "carnes_embutidos", nome: "Calabresa Tradicional", descricao: "Calabresa e cebola", ingredientes_tags: ["calabresa"], permite_meio_a_meio: true, ordem: 4 },
          ],
          error: null,
        });
      }
      return makeChain();
    });

    render(
      <MemoryRouter initialEntries={["/app/pizzas/pizzaria-1"]}>
        <Routes>
          <Route path="/app/pizzas/:prestadorId" element={<PizzaCatalogPage />} />
        </Routes>
      </MemoryRouter>,
    );

    // 1ª Pizza meia-a-meia: Camarão (84) + Mussarela (44,90)
    fireEvent.click(await screen.findByTestId("pizza-select-flavor-camarao"));
    expect(screen.getByTestId("pizza-builder-modal")).toBeTruthy();
    // foto_url = null -> zero <img> placeholder
    expect(screen.queryByTestId("pizza-detail-photo")).toBeNull();
    fireEvent.click(screen.getByTestId("builder-mode-half"));
    fireEvent.click(screen.getByTestId("builder-half2-opt-mussarela"));
    fireEvent.click(screen.getByTestId("builder-add-to-cart-btn"));

    // 2ª Pizza meia-a-meia: Filé (72) + Calabresa (44,90)
    fireEvent.click(screen.getByTestId("pizza-select-flavor-file"));
    fireEvent.click(screen.getByTestId("builder-mode-half"));
    fireEvent.click(screen.getByTestId("builder-half2-opt-calabresa"));
    fireEvent.click(screen.getByTestId("builder-add-to-cart-btn"));

    // Clica Finalizar -> abre Modal 2 (Otimizador) economizando R$ 27,10
    fireEvent.click(screen.getByTestId("pizza-goto-cart-btn"));
    expect(screen.getByTestId("pizza-optimizer-modal")).toBeTruthy();
    expect(screen.getByTestId("pizza-optimizer-savings").textContent).toContain("R$ 27,10");

    // Aceita economia -> abre Modal 3 (Carrinho) com PIX 0% vs Cartão +4,99% e retorno ao cardápio
    fireEvent.click(screen.getByTestId("pizza-optimizer-accept-btn"));
    expect(screen.getByTestId("pizza-cart-modal")).toBeTruthy();
    expect(screen.getByTestId("cart-modal-pay-pix").textContent).toContain("Sem acréscimo");
    expect(screen.getByTestId("cart-modal-pay-card").textContent).toContain("+4,99%");
    expect(screen.getByTestId("cart-modal-back-to-menu-btn")).toBeTruthy();

    // Pode voltar ao cardápio mantendo carrinho
    fireEvent.click(screen.getByTestId("cart-modal-back-to-menu-btn"));
    expect(screen.queryByTestId("pizza-cart-modal")).toBeNull();
    expect(screen.getByTestId("pizza-floating-cart-bar")).toBeTruthy();
  });

  it("5. PIN de 4 dígitos: cliente visualiza PIN em pedido pago, entregador abre modal 4 dígitos e RPC bloqueia PIN inválido", async () => {
    // A) Tela do Cliente (PizzaPedidoPage) exibe cartão destacado de PIN 4829
    mockFrom.mockImplementation((table: string) => {
      if (table === "pizza_pedidos") {
        return makeChain({
          data: {
            id: "ped-pin-1",
            tomador_id: "tomador-1",
            prestador_id: "pizzaria-1",
            modalidade: "entrega",
            endereco_entrega: "Rua das Orquídeas, 289 — Estufa II, Ubatuba",
            observacoes: null,
            subtotal: 50,
            taxa_entrega: 12,
            total: 62,
            status: "out_for_delivery",
            payment_status: "paid",
            payment_method: "pix",
            pix_copy_paste: null,
            mp_payment_id: "1329058162",
            delivery_pin: "4829",
            delivery_pin_verified_at: null,
            created_at: new Date().toISOString(),
            pizza_pedido_itens: [],
          },
          error: null,
        });
      }
      if (table === "prestador_pizza") {
        return makeChain({ data: { nome_fantasia: "Teste Pizzaria" }, error: null });
      }
      return makeChain();
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={["/app/pizzas/pedido/ped-pin-1"]}>
        <Routes>
          <Route path="/app/pizzas/pedido/:id" element={<PizzaPedidoPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const pinCard = await screen.findByTestId("delivery-pin-customer-card");
    expect(pinCard.textContent).toContain("4829");
    expect(pinCard.textContent).toContain(
      "Informe este código de 4 dígitos ao entregador SOMENTE ao receber seu pedido.",
    );
    unmount();

    // B) EntregadorMultiStorePanel: clicar Confirmar Entrega abre Modal PIN, rejeita 1111 e aceita 4829
    mockRpc.mockImplementation(async (fnName: string, params: any) => {
      if (fnName === "entregador_list_available_establishments") {
        return { data: [], error: null };
      }
      if (fnName === "entregador_list_my_assigned_orders") {
        return {
          data: [
            {
              id: "ped-pin-1",
              categoria: "pizzas",
              modalidade: "entrega",
              requires_delivery_pin: true,
              status: "out_for_delivery",
              entregador_assignment_status: "in_route",
              entregador_frete_valor: 12,
              endereco_entrega: "Rua das Orquídeas, 289 — Estufa II, Ubatuba",
              subtotal: 50,
              taxa_entrega: 12,
              total: 62,
              created_at: new Date().toISOString(),
              estabelecimento_nome: "Teste Pizzaria",
              itens: [],
            },
          ],
          error: null,
        };
      }
      if (fnName === "entregador_update_assigned_order_status") {
        if (params.p_delivery_pin !== "4829") {
          return {
            data: {
              ok: false,
              error: "invalid_delivery_pin",
              message: "Código PIN incorreto. Confirme os 4 dígitos com o cliente.",
            },
            error: null,
          };
        }
        return { data: { ok: true, id: "ped-pin-1", status: "completed" }, error: null };
      }
      return { data: null, error: null };
    });
    mockInvoke.mockResolvedValue({ data: { ok: true }, error: null });

    render(
      <MemoryRouter>
        <EntregadorMultiStorePanel categoria="pizzas" />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByTestId("entregador-finish-delivery-btn-ped-pin-1"));
    expect(screen.getByTestId("delivery-pin-confirm-modal")).toBeTruthy();

    // Digita PIN errado 1111
    for (let i = 0; i < 4; i++) {
      fireEvent.change(screen.getByTestId(`delivery-pin-digit-${i}`), { target: { value: "1" } });
    }
    fireEvent.click(screen.getByTestId("delivery-pin-submit-btn"));
    expect((await screen.findByTestId("delivery-pin-error")).textContent).toContain(
      "Código PIN incorreto",
    );

    // Digita PIN correto 4829
    fireEvent.change(screen.getByTestId("delivery-pin-digit-0"), { target: { value: "4829" } });
    fireEvent.click(screen.getByTestId("delivery-pin-submit-btn"));

    await waitFor(() => {
      expect(screen.queryByTestId("delivery-pin-confirm-modal")).toBeNull();
    });
    expect(mockRpc).toHaveBeenCalledWith(
      "entregador_update_assigned_order_status",
      expect.objectContaining({
        p_categoria: "pizzas",
        p_pedido_id: "ped-pin-1",
        p_next_status: "delivered",
        p_delivery_pin: "4829",
      }),
    );

    // C) Smoke test direto do DeliveryPinConfirmModal
    const onPin = vi.fn();
    render(<DeliveryPinConfirmModal isOpen onClose={vi.fn()} onConfirmPin={onPin} />);
    fireEvent.change(screen.getByTestId("delivery-pin-digit-0"), { target: { value: "9042" } });
    fireEvent.click(screen.getByTestId("delivery-pin-submit-btn"));
    expect(onPin).toHaveBeenCalledWith("9042");
  });
});
