import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const { mockFrom, mockRpc, mockInvoke, mockUpload, mockCurrentUserRef } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
  mockInvoke: vi.fn(),
  mockUpload: vi.fn(),
  mockCurrentUserRef: {
    current: {
      uid: "u-cli-3",
      name: "Cliente HML",
      email: "hml.cliente@ubt.com.br",
      role: "usuario",
      isLoading: false,
    },
  },
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (...args: any[]) => mockFrom(...args),
    rpc: (...args: any[]) => mockRpc(...args),
    functions: { invoke: (...args: any[]) => mockInvoke(...args) },
    storage: {
      from: () => ({
        upload: (...args: any[]) => mockUpload(...args),
        getPublicUrl: (p: string) => ({ data: { publicUrl: `https://storage.example/${p}` } }),
      }),
    },
    auth: {
      getUser: vi.fn(() =>
        Promise.resolve({ data: { user: { id: mockCurrentUserRef.current.uid } } }),
      ),
    },
    channel: vi.fn(() => {
      const ch: any = { on: vi.fn(() => ch), subscribe: vi.fn(() => ch) };
      return ch;
    }),
    removeChannel: vi.fn(),
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => mockCurrentUserRef.current,
}));

vi.mock("@/lib/hmlOnlyGate", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/hmlOnlyGate")>();
  return {
    ...actual,
    isHomologacaoEnv: () => true,
    isHmlFounderSwitcherEnabled: () => false,
    shouldShowHmlHeaderSwitcher: () => false,
  };
});

vi.mock("@/components/UBTMap", () => ({
  default: ({ children }: any) => <div data-testid="mock-ubt-map">{children}</div>,
  isValidLatLng: () => true,
}));

vi.mock("@vis.gl/react-google-maps", () => ({
  AdvancedMarker: ({ children }: any) => <div>{children}</div>,
}));

vi.mock("@/components/Payment/CheckoutUniversal", () => ({
  default: ({ onSuccess, serviceType }: any) => (
    <div data-testid="mock-checkout-universal">
      <span>serviceType={serviceType}</span>
      <button
        type="button"
        data-testid="mock-card-pay-success-btn"
        onClick={() =>
          onSuccess?.({
            status: "approved",
            payment_status: "paid_held",
            delivery_pin: "9351",
          })
        }
      >
        Simular Cartão Aprovado
      </button>
    </div>
  ),
}));

import BarcosDiscoveryPage from "@/pages/BarcosDiscoveryPage";
import { FEEDBACK_APP_VERSION, FEEDBACK_SW_VERSION } from "@/lib/feedbackContextTracker";
import type {
  BarcoEmbarcacaoRow,
  BarcoRotaTarifaRow,
  BarcoRoteiroRow,
} from "@/lib/barcosCatalog";

function makeChain(data: any, spies?: { insertSpy?: any }) {
  const chain: any = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    insert: vi.fn((payload: any) => {
      spies?.insertSpy?.(payload);
      const inserted = {
        id: "res-created-1",
        codigo_curto: payload.codigo_curto || "BRC-9999",
        ...payload,
        created_at: new Date().toISOString(),
      };
      return {
        select: () => ({
          single: () => Promise.resolve({ data: inserted, error: null }),
        }),
      };
    }),
    update: vi.fn(() => chain),
    maybeSingle: vi.fn(() =>
      Promise.resolve({ data: Array.isArray(data) ? data[0] ?? null : data, error: null }),
    ),
    single: vi.fn(() =>
      Promise.resolve({ data: Array.isArray(data) ? data[0] ?? null : data, error: null }),
    ),
    then: (resolve: any) => Promise.resolve({ data, error: null }).then(resolve),
  };
  return chain;
}

const BOATS: BarcoEmbarcacaoRow[] = [
  {
    id: "boat-alpha",
    prestador_id: "u-mar-15",
    nome_embarcacao: "Alpha Lancha 28",
    tipo_embarcacao: "lancha",
    capacidade_min_passageiros: 2,
    capacidade_max_passageiros: 10,
    inscricao_capitania: "381M2026000015",
    categoria_habilitacao: "MAC / Aquaviário",
    ponto_embarque_principal: "Enseada",
    endereco_embarque: "Canto da Praia da Enseada, Box 3 — Ubatuba/SP",
    contato_confirmacao: "(12) 99100-0015",
    fotos_urls: ["https://storage.example/boat-1.jpg"],
    prazo_antecedencia_horas: 0,
    cancel_full_hours: 24,
    cancel_partial_hours: 12,
    cancel_partial_pct: 50,
    kyc_status: "approved",
    aceita_passeio: true,
    aceita_taxi_boat: true,
    aceita_encomenda: true,
    tarifa_base_taxi_boat: 160,
    tarifa_base_encomenda: 65,
    is_online: true,
    modalidade_ativa: "disponivel",
    lat: -23.4952,
    lng: -45.0844,
    gps_updated_at: new Date().toISOString(),
  },
];

const ROUTES: BarcoRoteiroRow[] = [
  {
    id: "r-anchieta",
    embarcacao_id: "boat-alpha",
    prestador_id: "u-mar-15",
    titulo: "Ilha Anchieta + Sete Fontes",
    ponto_embarque: "Enseada",
    paradas: [{ nome: "Praia do Presídio" }, { nome: "Praia das Sete Fontes" }],
    duracao_minutos: 240,
    horarios_saida: ["09:00", "14:00"],
    dias_semana: ["sab", "dom"],
    min_passageiros: 2,
    max_passageiros: 10,
    aceita_individual: true,
    preco_individual: 150,
    aceita_grupo_fechado: true,
    preco_grupo_fechado: 1200,
    combos: [
      {
        id: "combo-fam",
        nome: "Valor-Família (4 pax)",
        qtd_passageiros: 4,
        preco_bruto: 480,
        ativo: true,
      },
    ],
    itens_inclusos: ["Snorkel", "Água mineral", "Cooler com gelo"],
    ativo: true,
  },
];

const ROTAS_TARIFAS: BarcoRotaTarifaRow[] = [
  {
    id: "rt-enseada-anchieta",
    embarcacao_id: "boat-alpha",
    prestador_id: "u-mar-15",
    origem_local: "Enseada",
    destino_local: "Ilha Anchieta",
    aceita_taxi_boat: true,
    preco_taxi_boat: 180,
    aceita_encomenda: true,
    preco_encomenda: 75,
    tempo_estimado_min: 20,
    observacoes: "Embarque no canto esquerdo da praia",
    ativo: true,
  },
];

describe("v1.57.1 — Barcos: Vitrine Limpa & Fluxo de Modais em Etapas para Passeios, Táxi Boat, Encomendas + Modal Pós-Pagamento Unificado", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpload.mockResolvedValue({
      data: { path: "barcos-encomendas/u-cli-3/pacote.jpg" },
      error: null,
    });
    mockRpc.mockResolvedValue({
      data: {
        booked_passengers: 0,
        has_private_group: false,
        has_partial_bookings: false,
        active_bookings: 0,
      },
      error: null,
    });
    mockInvoke.mockResolvedValue({
      data: {
        success: true,
        payment_status: "paid_held",
        delivery_pin: "4821",
      },
      error: null,
    });
  });

  function setupDefaultDb(insertSpy?: any) {
    mockFrom.mockImplementation((table: string) => {
      if (table === "barco_embarcacoes") return makeChain(BOATS);
      if (table === "barco_roteiros") return makeChain(ROUTES);
      if (table === "barco_rotas_tarifas") return makeChain(ROTAS_TARIFAS);
      if (table === "barco_reservas") return makeChain([], { insertSpy });
      if (table === "usuarios") {
        return makeChain([
          { id: "u-mar-15", nome: "Marinheiro Caiçara HML", telefone: "(12) 99100-0015" },
          { id: "u-cli-3", nome: "Cliente HML", telefone: "(12) 99888-7766" },
        ]);
      }
      return makeChain([]);
    });
  }

  it("1. Passeios: navega Etapa 1 → Etapa 2 → Etapa 3, preserva estado ao clicar Voltar e exibe política + escrow na Etapa 3", async () => {
    const insertSpy = vi.fn();
    setupDefaultDb(insertSpy);

    render(
      <MemoryRouter initialEntries={["/app/barcos"]}>
        <BarcosDiscoveryPage />
      </MemoryRouter>,
    );

    const openBtn = await screen.findByTestId("barcos-open-route-btn-r-anchieta");
    fireEvent.click(openBtn);

    const modal = await screen.findByTestId("barcos-passeio-modal");
    expect(screen.getByTestId("barcos-passeio-modal-step-indicator")).toHaveTextContent(
      "Etapa 1 de 3",
    );
    expect(screen.getByTestId("barcos-passeio-step-1")).toHaveTextContent("Marinheiro Caiçara HML");
    expect(screen.getByTestId("barcos-passeio-step-1")).toHaveTextContent("Snorkel");

    // Avança para Etapa 2 e escolhe Combo Valor-Família
    fireEvent.click(screen.getByTestId("barcos-passeio-next-btn"));
    expect(screen.getByTestId("barcos-passeio-modal-step-indicator")).toHaveTextContent(
      "Etapa 2 de 3",
    );
    fireEvent.click(screen.getByTestId("barcos-mode-combo"));
    expect(within(modal).getByTestId("barcos-booking-total-price")).toHaveTextContent("R$ 480,00");

    // Avança para Etapa 3 (Revisão, Política de Cancelamento & Escrow)
    fireEvent.click(screen.getByTestId("barcos-passeio-next-btn"));
    expect(screen.getByTestId("barcos-passeio-modal-step-indicator")).toHaveTextContent(
      "Etapa 3 de 3",
    );
    expect(screen.getByTestId("barcos-booking-cancel-policy")).toHaveTextContent(/24h/);
    expect(screen.getByTestId("barcos-booking-cancel-policy")).toHaveTextContent(/Mau tempo/i);
    expect(screen.getByTestId("barcos-passeio-escrow-badge")).toHaveTextContent(
      /Pagamento retido · Liberação no embarque via PIN/i,
    );

    // Clicar Voltar preserva modalidade Combo (R$ 480,00)
    fireEvent.click(screen.getByTestId("barcos-modal-back-btn"));
    expect(screen.getByTestId("barcos-passeio-modal-step-indicator")).toHaveTextContent(
      "Etapa 2 de 3",
    );
    expect(screen.getByTestId("barcos-booking-total-price")).toHaveTextContent("R$ 480,00");

    // Avança novamente para Etapa 3 e clica Ir para Pagamento
    fireEvent.click(screen.getByTestId("barcos-passeio-next-btn"));
    fireEvent.click(screen.getByTestId("barcos-booking-confirm-pay-btn"));
    await waitFor(() => {
      expect(insertSpy).toHaveBeenCalledWith(
        expect.objectContaining({ tipo_servico: "passeio", modalidade_preco: "combo" }),
      );
    });
    expect(await screen.findByTestId("barcos-payment-modal")).toBeInTheDocument();
  });

  it("2. Táxi Boat: Etapa 1 (ficha completa) → Etapa 2 (Agora/Agendar, passageiros, escrow) → Confirmar e Pagar", async () => {
    const insertSpy = vi.fn();
    setupDefaultDb(insertSpy);

    render(
      <MemoryRouter initialEntries={["/app/barcos"]}>
        <BarcosDiscoveryPage />
      </MemoryRouter>,
    );

    await screen.findByTestId("barcos-comprar-tab-taxi_boat");
    fireEvent.click(screen.getByTestId("barcos-comprar-tab-taxi_boat"));
    fireEvent.click(screen.getByTestId("barcos-call-taxi-route-btn-rt-enseada-anchieta"));

    expect(await screen.findByTestId("barcos-taxi-detail-modal")).toBeInTheDocument();
    expect(screen.getByTestId("barcos-taxi-detail-modal-step-indicator")).toHaveTextContent(
      "Etapa 1 de 2",
    );
    expect(screen.getByTestId("barcos-taxi-detail-embarque")).toHaveTextContent(/Embarque estimado/i);
    expect(screen.getByTestId("barcos-taxi-detail-desembarque")).toHaveTextContent(/~20 min/i);
    expect(screen.getByTestId("barcos-taxi-detail-endereco")).toHaveTextContent(/Praia da Enseada/i);
    expect(screen.getByTestId("barcos-taxi-detail-boat")).toHaveTextContent("Alpha Lancha 28");
    expect(screen.getByTestId("barcos-taxi-detail-captain")).toHaveTextContent("Marinheiro Caiçara HML");
    expect(screen.getByTestId("barcos-taxi-detail-contact")).toHaveTextContent("(12) 99100-0015");

    // Etapa 2
    fireEvent.click(screen.getByTestId("barcos-taxi-next-btn"));
    expect(screen.getByTestId("barcos-taxi-detail-modal-step-indicator")).toHaveTextContent(
      "Etapa 2 de 2",
    );
    fireEvent.click(screen.getByTestId("barcos-taxi-when-agendar"));
    fireEvent.change(screen.getByTestId("barcos-taxi-time-input"), { target: { value: "11:00" } });
    expect(screen.getByTestId("barcos-taxi-live-schedule")).toHaveTextContent("11:20");

    fireEvent.click(screen.getByTestId("barcos-taxi-pax-plus"));
    expect(screen.getByTestId("barcos-taxi-pax-value")).toHaveTextContent("3");
    expect(screen.getByTestId("barcos-taxi-escrow-badge")).toHaveTextContent(
      /Pagamento retido · Liberação no embarque via PIN/i,
    );

    fireEvent.click(screen.getByTestId("barcos-taxi-detail-confirm-btn"));
    await waitFor(() => {
      expect(insertSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          tipo_servico: "taxi_boat",
          qtd_passageiros: 3,
          horario_agendado: "11:00",
        }),
      );
    });
  });

  it("3. Encomendas: vitrine sem form longo inline → modal 3 etapas (Rota/Contato → Pacote + checklist → Destinatário + 'Eu mesmo vou retirar') + Pós-Pagamento Unificado", async () => {
    const insertSpy = vi.fn();
    setupDefaultDb(insertSpy);

    render(
      <MemoryRouter initialEntries={["/app/barcos"]}>
        <BarcosDiscoveryPage />
      </MemoryRouter>,
    );

    await screen.findByTestId("barcos-comprar-tab-encomenda");
    fireEvent.click(screen.getByTestId("barcos-comprar-tab-encomenda"));

    // Vitrine limpa: nenhum input do formulário inline aparece fora do modal!
    expect(screen.queryByTestId("barcos-encomenda-desc-input")).not.toBeInTheDocument();
    expect(screen.queryByTestId("barcos-encomenda-comp-input")).not.toBeInTheDocument();

    // Clica no card da rota para abrir o modal de Encomendas (Etapa 1)
    fireEvent.click(screen.getByTestId("barcos-send-encomenda-route-btn-rt-enseada-anchieta"));
    expect(await screen.findByTestId("barcos-encomenda-modal")).toBeInTheDocument();
    expect(screen.getByTestId("barcos-encomenda-modal-step-indicator")).toHaveTextContent(
      "Etapa 1 de 3",
    );
    expect(screen.getByTestId("barcos-encomenda-pier-address")).toHaveTextContent(/Praia da Enseada/i);

    // Avança para Etapa 2 (Pacote)
    fireEvent.click(screen.getByTestId("barcos-encomenda-next-btn"));
    expect(screen.getByTestId("barcos-encomenda-modal-step-indicator")).toHaveTextContent(
      "Etapa 2 de 3",
    );
    expect(screen.getByTestId("barcos-encomenda-missing-hint")).toHaveTextContent(/Pendente:/i);

    // Tenta avançar sem preencher -> bloqueia com erro inline
    fireEvent.click(screen.getByTestId("barcos-encomenda-next-btn"));
    expect(screen.getByTestId("barcos-encomenda-validation-error")).toBeInTheDocument();

    // Preenche foto + C×L×A + peso + descrição -> avança para Etapa 3
    fireEvent.change(screen.getByTestId("barcos-encomenda-photo-input"), {
      target: { files: [new File(["img"], "caixa.jpg", { type: "image/jpeg" })] },
    });
    await screen.findByAltText("Foto do volume 1");
    fireEvent.change(screen.getByTestId("barcos-encomenda-comp-input"), { target: { value: "40" } });
    fireEvent.change(screen.getByTestId("barcos-encomenda-larg-input"), { target: { value: "30" } });
    fireEvent.change(screen.getByTestId("barcos-encomenda-alt-input"), { target: { value: "25" } });
    fireEvent.change(screen.getByTestId("barcos-encomenda-desc-input"), {
      target: { value: "Caixa térmica com insumos" },
    });
    expect(screen.getByTestId("barcos-encomenda-missing-hint")).toHaveTextContent(
      /Pacote conferido/i,
    );

    fireEvent.click(screen.getByTestId("barcos-encomenda-next-btn"));
    expect(screen.getByTestId("barcos-encomenda-modal-step-indicator")).toHaveTextContent(
      "Etapa 3 de 3",
    );

    // Marca "Eu mesmo vou retirar" -> preenche nome e telefone automaticamente
    fireEvent.click(screen.getByTestId("barcos-encomenda-self-pickup-toggle"));
    expect((screen.getByTestId("barcos-encomenda-dest-nome-input") as HTMLInputElement).value).toBe(
      "Cliente HML",
    );
    expect((screen.getByTestId("barcos-encomenda-dest-tel-input") as HTMLInputElement).value).toBe(
      "(12) 99888-7766",
    );
    expect(screen.getByTestId("barcos-encomenda-escrow-badge")).toHaveTextContent(
      /Pagamento retido · Liberação somente com o PIN na entrega/i,
    );

    // Envia encomenda -> abre checkout -> simula pagamento PIX -> abre Modal Pós-Pagamento Unificado
    fireEvent.click(screen.getByTestId("barcos-encomenda-submit-btn"));
    await waitFor(() => {
      expect(insertSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          tipo_servico: "encomenda",
          encomenda_destinatario_nome: "Cliente HML",
          encomenda_destinatario_telefone: "(12) 99888-7766",
        }),
      );
    });

    expect(await screen.findByTestId("barcos-payment-modal")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("barcos-simulate-hml-pix-btn"));

    // Modal Pós-Pagamento Unificado com PIN de 4 dígitos, Escrow, Endereço, WhatsApp e botão Minhas Reservas
    expect(await screen.findByTestId("barcos-post-payment-modal")).toBeInTheDocument();
    expect(screen.getByTestId("barcos-post-payment-pin")).toHaveTextContent("4821");
    expect(screen.getByTestId("barcos-post-payment-escrow-badge")).toHaveTextContent(
      /Pagamento retido até confirmação do PIN/i,
    );
    expect(screen.getByTestId("barcos-post-payment-address")).toHaveTextContent(/Praia da Enseada/i);
    expect(screen.getByTestId("barcos-post-payment-whatsapp")).toHaveAttribute(
      "href",
      expect.stringContaining("wa.me/5512991000015"),
    );

    fireEvent.click(screen.getByTestId("barcos-post-payment-go-bookings-btn"));
    expect(await screen.findByTestId("barcos-comprar-minhas-reservas-panel")).toBeInTheDocument();
  });

  it("4. SW v101 e versão v1.57.1 sincronizados em public/sw.js, index.html e feedbackContextTracker.ts", () => {
    const swSrc = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf8");
    const htmlSrc = fs.readFileSync(path.resolve(process.cwd(), "index.html"), "utf8");
    expect(swSrc).toContain("ubt-v103-prod-20261222");
    expect(htmlSrc).toContain("/sw.js?v=20261222_v103");
    expect(FEEDBACK_APP_VERSION).toBe("v1.58.1");
    expect(FEEDBACK_SW_VERSION).toBe("v103");
  });
});
