import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const {
  mockFrom,
  mockRpc,
  mockInvoke,
  mockChannel,
  mockRemoveChannel,
  mockUseGeolocation,
  mockWakeLockRequest,
  mockCurrentUserRef,
  mockIsHmlRef,
} = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
  mockInvoke: vi.fn(),
  mockChannel: vi.fn(),
  mockRemoveChannel: vi.fn(),
  mockUseGeolocation: vi.fn(),
  mockWakeLockRequest: vi.fn(),
  mockCurrentUserRef: {
    current: {
      uid: "u-cap-10",
      name: "Comandante HML #10",
      email: "hml.ambulante@ubt.com.br",
      role: "usuario",
      isLoading: false,
    } as any,
  },
  mockIsHmlRef: { current: true },
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (...args: any[]) => mockFrom(...args),
    rpc: (...args: any[]) => mockRpc(...args),
    functions: {
      invoke: (...args: any[]) => mockInvoke(...args),
    },
    channel: (...args: any[]) => mockChannel(...args),
    removeChannel: (...args: any[]) => mockRemoveChannel(...args),
    storage: {
      from: vi.fn(() => ({
        upload: vi.fn(() => Promise.resolve({ data: { path: "barcos/u-cap-10/doc.jpg" }, error: null })),
        getPublicUrl: vi.fn(() => ({ data: { publicUrl: "https://storage.example/doc.jpg" } })),
        createSignedUrl: vi.fn(() => Promise.resolve({ data: { signedUrl: "https://storage.example/nfse.pdf" }, error: null })),
      })),
    },
    auth: {
      getUser: vi.fn(() => Promise.resolve({ data: { user: { id: mockCurrentUserRef.current.uid } }, error: null })),
      getSession: vi.fn(() => Promise.resolve({ data: { session: { user: { id: mockCurrentUserRef.current.uid, email: mockCurrentUserRef.current.email } } }, error: null })),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => mockCurrentUserRef.current,
}));

vi.mock("@/hooks/useGeolocation", () => ({
  useGeolocation: (...args: any[]) => mockUseGeolocation(...args),
}));

vi.mock("@/hooks/useActivePlatformSplit", () => ({
  useActivePlatformSplit: () => ({
    ubtPct: 17.5,
    providerPct: 82.5,
    source: "db",
    loading: false,
  }),
}));

vi.mock("@/lib/hmlOnlyGate", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/hmlOnlyGate")>();
  return {
    ...actual,
    isHomologacaoEnv: () => mockIsHmlRef.current,
    shouldShowHmlHeaderSwitcher: () => false,
  };
});

vi.mock("@/components/Payment/CheckoutUniversal", () => ({
  default: ({ serviceType, amount, onSuccess }: any) => (
    <div data-testid="mock-checkout-universal">
      <span>serviceType={serviceType}</span>
      <span>amount={amount}</span>
      <button type="button" onClick={() => onSuccess({ status: "approved" })}>
        Mock Pagar Cartão
      </button>
    </div>
  ),
}));

vi.mock("@/components/UBTMap", () => ({
  UBATUBA_CENTER: { lat: -23.4339, lng: -45.0839 },
  isValidLatLng: (lat: any, lng: any) => typeof lat === "number" && typeof lng === "number",
  default: ({ children }: any) => <div data-testid="mock-ubt-map">{children}</div>,
}));

vi.mock("@vis.gl/react-google-maps", () => ({
  AdvancedMarker: ({ children }: any) => <div>{children}</div>,
}));

import BarcosDiscoveryPage from "@/pages/BarcosDiscoveryPage";
import PrestadorBarcosPage from "@/pages/prestador/PrestadorBarcosPage";
import { mapServiceTypeToCategory } from "@/pages/admin/AdminFinanceiroPage";
import type { BarcoEmbarcacaoRow, BarcoReservaRow, BarcoRoteiroRow } from "@/lib/barcosCatalog";

function makeChain(rows: any[], extra?: { updateSpy?: any; insertSpy?: any }) {
  const ch: any = {
    select: vi.fn(() => ch),
    eq: vi.fn(() => ch),
    in: vi.fn(() => ch),
    order: vi.fn(() => ch),
    limit: vi.fn(() => ch),
    maybeSingle: vi.fn(() => Promise.resolve({ data: rows[0] ?? null, error: null })),
    single: vi.fn(() => Promise.resolve({ data: rows[0] ?? null, error: null })),
    update: vi.fn((payload: any) => {
      extra?.updateSpy?.(payload);
      return ch;
    }),
    insert: vi.fn((payload: any) => {
      extra?.insertSpy?.(payload);
      return ch;
    }),
    delete: vi.fn(() => ch),
    then: (resolve: any) => Promise.resolve({ data: rows, error: null }).then(resolve),
  };
  return ch;
}

const BOATS: BarcoEmbarcacaoRow[] = [
  {
    id: "boat-lancha",
    prestador_id: "u-cap-10",
    nome_embarcacao: "Caiçara Express 28",
    tipo_embarcacao: "lancha",
    capacidade_min_passageiros: 4,
    capacidade_max_passageiros: 12,
    inscricao_capitania: "381M2026001245",
    categoria_habilitacao: "Mestre Amador",
    ponto_embarque_principal: "Saco da Ribeira",
    kyc_status: "approved",
    aceita_passeio: true,
    aceita_taxi_boat: true,
    aceita_encomenda: false,
    tarifa_base_taxi_boat: 180,
    tarifa_base_encomenda: null,
    is_online: false,
    modalidade_ativa: "disponivel",
    lat: -23.5042,
    lng: -45.1258,
    gps_updated_at: new Date().toISOString(),
  },
  {
    id: "boat-voadeira",
    prestador_id: "u-cap-10",
    nome_embarcacao: "Flecha das Couves",
    tipo_embarcacao: "voadeira",
    capacidade_min_passageiros: 2,
    capacidade_max_passageiros: 6,
    inscricao_capitania: "381M2026008812",
    categoria_habilitacao: "MAC / Aquaviário",
    ponto_embarque_principal: "Picinguaba",
    kyc_status: "approved",
    aceita_passeio: true,
    aceita_taxi_boat: true,
    aceita_encomenda: true,
    tarifa_base_taxi_boat: 120,
    tarifa_base_encomenda: 65,
    is_online: true,
    modalidade_ativa: "taxi_boat",
    lat: -23.3774,
    lng: -44.8388,
    gps_updated_at: new Date().toISOString(),
  },
];

const ROUTES: BarcoRoteiroRow[] = [
  {
    id: "route-anchieta",
    embarcacao_id: "boat-lancha",
    prestador_id: "u-cap-10",
    titulo: "Ilha Anchieta + Praia das Sete Fontes",
    ponto_embarque: "Saco da Ribeira",
    paradas: [{ nome: "Praia do Presídio" }],
    duracao_minutos: 270,
    horarios_saida: ["09:00", "13:30"],
    dias_semana: ["sab", "dom"],
    min_passageiros: 4,
    max_passageiros: 12,
    aceita_individual: true,
    preco_individual: 150,
    aceita_grupo_fechado: true,
    preco_grupo_fechado: 1450,
    combos: [
      {
        id: "combo-fam-4",
        nome: "Valor-Família (4 passageiros)",
        qtd_passageiros: 4,
        preco_bruto: 480,
        ativo: true,
      },
    ],
    ativo: true,
  },
  {
    id: "route-couves",
    embarcacao_id: "boat-voadeira",
    prestador_id: "u-cap-10",
    titulo: "Ilha das Couves Expresso",
    ponto_embarque: "Picinguaba",
    paradas: [{ nome: "Ilha das Couves" }],
    duracao_minutos: 210,
    horarios_saida: ["08:30"],
    dias_semana: ["sab", "dom"],
    min_passageiros: 2,
    max_passageiros: 6,
    aceita_individual: true,
    preco_individual: 110,
    aceita_grupo_fechado: true,
    preco_grupo_fechado: 560,
    combos: [],
    ativo: true,
  },
];

const TODAY_ISO = (() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
})();

const BOOKINGS: BarcoReservaRow[] = [
  {
    id: "res-active-1",
    codigo_curto: "BRC-PAS01",
    tipo_servico: "passeio",
    embarcacao_id: "boat-lancha",
    roteiro_id: "route-anchieta",
    prestador_id: "u-cap-10",
    tomador_id: "u-cli-3",
    data_agendada: TODAY_ISO,
    horario_agendado: "09:00",
    modalidade_preco: "combo",
    combo_nome: "Valor-Família (4 passageiros)",
    qtd_passageiros: 4,
    origem_local: "Saco da Ribeira",
    destino_local: "Ilha Anchieta",
    valor_bruto: 480,
    taxa_ubt_valor: 84,
    valor_liquido_prestador: 396,
    status: "in_progress",
    payment_status: "paid",
    delivery_pin: "4821",
    created_at: new Date().toISOString(),
  },
];

describe("v1.54.1 — Categoria Barcos Fase 2 (App-Compras, App-Vendas sem Equipe, KYC, Wake Lock, PIN, Extrato & Checkout)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsHmlRef.current = true;
    mockCurrentUserRef.current = {
      uid: "u-cli-3",
      name: "Cliente HML",
      email: "hml.cliente@ubt.com.br",
      role: "usuario",
      isLoading: false,
    };
    mockUseGeolocation.mockReturnValue({
      coords: { lat: -23.5042, lng: -45.1258 },
      accuracy: 8,
      timestamp: Date.now(),
      address: "",
      loading: false,
      error: null,
    });
    mockChannel.mockImplementation(() => {
      const ch: any = { on: vi.fn(() => ch), subscribe: vi.fn(() => ch) };
      return ch;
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
    mockWakeLockRequest.mockResolvedValue({
      release: vi.fn(() => Promise.resolve()),
      addEventListener: vi.fn(),
    });
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: { request: mockWakeLockRequest },
    });
  });

  it("1. App-Compras (/app/barcos): renderiza 3 abas (Passeios, Táxi Boat, Encomendas), filtra por tipo de embarcação e alterna Individual / Combo Valor-Família / Grupo Fechado", async () => {
    const insertSpy = vi.fn();
    mockFrom.mockImplementation((table: string) => {
      if (table === "barco_embarcacoes") return makeChain(BOATS);
      if (table === "barco_roteiros") return makeChain(ROUTES);
      if (table === "barco_reservas") return makeChain(BOOKINGS, { insertSpy });
      return makeChain([]);
    });

    render(
      <MemoryRouter initialEntries={["/app/barcos"]}>
        <BarcosDiscoveryPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Ilha Anchieta + Praia das Sete Fontes")).toBeInTheDocument();
      expect(screen.getByText("Ilha das Couves Expresso")).toBeInTheDocument();
    });

    // 3 abas principais presentes
    expect(screen.getByTestId("barcos-comprar-tab-passeios")).toBeInTheDocument();
    expect(screen.getByTestId("barcos-comprar-tab-taxi_boat")).toBeInTheDocument();
    expect(screen.getByTestId("barcos-comprar-tab-encomenda")).toBeInTheDocument();

    // Filtro ON/OFF por Lancha
    fireEvent.click(screen.getByTestId("barcos-filter-type-lancha"));
    expect(screen.getByText("Ilha Anchieta + Praia das Sete Fontes")).toBeInTheDocument();
    expect(screen.queryByText("Ilha das Couves Expresso")).toBeNull();

    // Abre modal de reserva do passeio (Etapa 1 -> Etapa 2 -> Etapa 3)
    fireEvent.click(screen.getByTestId("barcos-open-route-btn-route-anchieta"));
    const modal = await screen.findByTestId("barcos-passeio-modal");
    expect(modal).toBeInTheDocument();

    // Avança para Etapa 2 (Data, Horário & Modalidade)
    fireEvent.click(screen.getByTestId("barcos-passeio-next-btn"));

    // Individual (2 pax * 150 = R$ 300,00)
    expect(screen.getByTestId("barcos-booking-total-price")).toHaveTextContent("R$ 300,00");

    // Combo Valor-Família (4 pax por R$ 480,00 — economiza R$ 120,00 / 20% OFF)
    fireEvent.click(screen.getByTestId("barcos-mode-combo"));
    expect(screen.getByTestId("barcos-booking-total-price")).toHaveTextContent("R$ 480,00");
    expect(within(modal).getByText(/Economize R\$ 120,00 · 20% OFF/i)).toBeInTheDocument();

    // Grupo Fechado (R$ 1450,00)
    fireEvent.click(screen.getByTestId("barcos-mode-grupo_fechado"));
    expect(screen.getByTestId("barcos-booking-total-price")).toHaveTextContent("R$ 1450,00");

    // Avança para Etapa 3 (Revisão, Cancelamento & Escrow) e abre pagamento
    fireEvent.click(screen.getByTestId("barcos-passeio-next-btn"));
    fireEvent.click(screen.getByTestId("barcos-booking-confirm-pay-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("barcos-payment-modal")).toBeInTheDocument();
    });
    expect(screen.getByTestId("barcos-simulate-hml-pix-btn")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("barcos-pay-tab-card"));
    expect(screen.getByTestId("mock-checkout-universal")).toHaveTextContent("serviceType=barcos");

    // Aba Táxi Boat e Aba Encomendas acessíveis
    fireEvent.click(screen.getByLabelText("Fechar"));
    fireEvent.click(screen.getByTestId("barcos-comprar-tab-taxi_boat"));
    expect(screen.getByTestId("barcos-comprar-taxi-panel")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("barcos-comprar-tab-encomenda"));
    expect(screen.getByTestId("barcos-comprar-encomenda-panel")).toBeInTheDocument();
  });

  it("2. App-Vendas (/app/vender/barcos): 4 abas SEM Equipe, modo Online ativa Wake Lock + useGeolocation({ skipReverseGeocode: true }), conclusão com PIN, KYC Náutico, Roteiros Bruto↔Líquido e Extrato", async () => {
    mockCurrentUserRef.current = {
      uid: "u-cap-10",
      name: "Comandante HML #10",
      email: "hml.ambulante@ubt.com.br",
      role: "usuario",
      isLoading: false,
    };

    const updateSpy = vi.fn();
    mockFrom.mockImplementation((table: string) => {
      if (table === "barco_embarcacoes") return makeChain(BOATS, { updateSpy });
      if (table === "barco_roteiros") return makeChain(ROUTES);
      if (table === "barco_reservas") return makeChain(BOOKINGS, { updateSpy });
      if (table === "usuarios") {
        return makeChain([{ id: "u-cli-3", nome: "Maria Passageira", telefone: "12999998888" }]);
      }
      if (table === "nfse_emissoes") {
        return makeChain([
          {
            id: "nfse-1",
            origem_id: "res-active-1",
            status: "authorized",
            numero_nfse: "42",
            danfse_pdf_path: "homologacao/nfse-42.pdf",
          },
        ]);
      }
      return makeChain([]);
    });

    render(
      <MemoryRouter initialEntries={["/app/vender/barcos"]}>
        <PrestadorBarcosPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("barcos-vender-operacao-panel")).toBeInTheDocument();
    });

    // ZERO aba de Equipe
    const tabsContainer = screen.getByTestId("barcos-vender-tabs");
    expect(tabsContainer.textContent).not.toMatch(/Equipe/i);
    expect(screen.getByTestId("barcos-vender-tab-operacao")).toBeInTheDocument();
    expect(screen.getByTestId("barcos-vender-tab-roteiros")).toBeInTheDocument();
    expect(screen.getByTestId("barcos-vender-tab-kyc")).toBeInTheDocument();
    expect(screen.getByTestId("barcos-vender-tab-extrato")).toBeInTheDocument();

    // Ativa Online -> chama useGeolocation(true, { skipReverseGeocode: true }) e navigator.wakeLock.request("screen")
    fireEvent.click(screen.getByTestId("barcos-vender-online-toggle"));
    await waitFor(() => {
      expect(mockWakeLockRequest).toHaveBeenCalledWith("screen");
      expect(mockUseGeolocation).toHaveBeenCalledWith(true, { skipReverseGeocode: true });
    });
    expect(screen.getByTestId("barcos-vender-gps-status")).toBeInTheDocument();

    // Concluir com PIN (valida erro em PIN errado e conclui com 4821)
    fireEvent.click(screen.getByTestId("barcos-vender-conclude-pin-btn-res-active-1"));
    expect(screen.getByTestId("barcos-vender-pin-modal")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("barcos-vender-pin-input"), { target: { value: "1111" } });
    fireEvent.click(screen.getByTestId("barcos-vender-pin-confirm-btn"));
    expect(screen.getByTestId("barcos-vender-pin-error")).toBeInTheDocument();

    fireEvent.change(screen.getByTestId("barcos-vender-pin-input"), { target: { value: "4821" } });
    fireEvent.click(screen.getByTestId("barcos-vender-pin-confirm-btn"));
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(expect.objectContaining({ status: "completed" }));
    });

    // Aba Roteiros com SplitBrutoLiquidoInputs
    fireEvent.click(screen.getByTestId("barcos-vender-tab-roteiros"));
    fireEvent.click(screen.getByTestId("barcos-vender-new-route-btn"));
    expect(screen.getByTestId("barcos-vender-route-indiv-bruto")).toBeInTheDocument();
    expect(screen.getByTestId("barcos-vender-route-indiv-liquido")).toBeInTheDocument();
    expect(screen.getByTestId("barcos-vender-route-grupo-bruto")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Fechar"));

    // Aba Embarcação & KYC com SplitBrutoLiquidoInputs nas tarifas base
    fireEvent.click(screen.getByTestId("barcos-vender-tab-kyc"));
    expect(screen.getByTestId("barcos-vender-kyc-banner")).toHaveTextContent(/Aprovado/i);
    expect(screen.getByTestId("barcos-kyc-taxi-bruto")).toBeInTheDocument();
    expect(screen.getByTestId("barcos-kyc-taxi-liquido")).toBeInTheDocument();

    // Aba Extrato com Recibo, Baixar NFS-e (PDF) e Enviar via WhatsApp
    fireEvent.click(screen.getByTestId("barcos-vender-tab-extrato"));
    expect(screen.getByTestId("barcos-extrato-receipt-btn-res-active-1")).toBeInTheDocument();
    expect(screen.getByTestId("barcos-extrato-nfse-btn-res-active-1")).toBeInTheDocument();
    expect(screen.getByTestId("barcos-extrato-wa-btn-res-active-1")).toBeInTheDocument();
  });

  it("3. Contrato Backend/Financeiro & Higiene v1.54.1: split dinâmico 17,50%/82,50%, bloqueio fail-closed HML em Produção, AdminFinanceiro 'Barcos' e SW v93", () => {
    expect(mapServiceTypeToCategory("barcos")).toBe("Barcos");
    expect(mapServiceTypeToCategory("barco")).toBe("Barcos");

    const pgSrc = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/functions/payment-gateway/index.ts"),
      "utf8",
    );
    expect(pgSrc).toContain("simulate_hml_barco_pix_approval");
    expect(pgSrc).toContain("create_barco_pix_charge");
    expect(pgSrc).toContain("check_barco_pix_status");
    // Bloqueio fail-closed em Produção na simulação PIX de Barcos
    const simIdx = pgSrc.indexOf("async function handleSimulateHmlBarcoPixApproval");
    const simSlice = pgSrc.slice(simIdx, simIdx + 1200);
    expect(simSlice).toContain("bfqidoduceusbqlnrsol");
    expect(simSlice).toContain("403");
    expect(simSlice).toContain("forbidden_in_production");

    const nfseDispatchSrc = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/functions/nfse-order-dispatch/index.ts"),
      "utf8",
    );
    expect(nfseDispatchSrc).toContain("barco_reservas");
    expect(nfseDispatchSrc).toContain("barco_reserva");

    // Zero window.alert / window.confirm / .from().catch( nas 2 páginas novas
    for (const rel of [
      "src/pages/BarcosDiscoveryPage.tsx",
      "src/pages/prestador/PrestadorBarcosPage.tsx",
    ]) {
      const src = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
      expect(src).not.toMatch(/\bwindow\.(alert|confirm)\s*\(/);
      expect(src).not.toMatch(/\.from\([^)]*\)\s*\.catch\s*\(/);
      expect(src).not.toMatch(/\.rpc\([^)]*\)\s*\.catch\s*\(/);
    }

    // Service Worker v93
    const swSrc = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf8");
    expect(swSrc).toContain("ubt-v104-prod-20261222");
  });
});
