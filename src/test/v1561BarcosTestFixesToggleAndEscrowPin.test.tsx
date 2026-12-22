import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const {
  mockFrom,
  mockRpc,
  mockInvoke,
  mockUpload,
  mockCurrentUserRef,
  mockUseGeolocation,
} = vi.hoisted(() => ({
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
    } as any,
  },
  mockUseGeolocation: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (...args: any[]) => mockFrom(...args),
    rpc: (...args: any[]) => mockRpc(...args),
    functions: { invoke: (...args: any[]) => mockInvoke(...args) },
    channel: vi.fn(() => {
      const ch: any = { on: vi.fn(() => ch), subscribe: vi.fn(() => ch) };
      return ch;
    }),
    removeChannel: vi.fn(),
    storage: {
      from: vi.fn(() => ({
        upload: (...args: any[]) => mockUpload(...args),
        getPublicUrl: vi.fn((p: string) => ({
          data: { publicUrl: `https://storage.example/${p}` },
        })),
        createSignedUrl: vi.fn(() =>
          Promise.resolve({ data: { signedUrl: "https://storage.example/nfse.pdf" }, error: null }),
        ),
      })),
    },
    auth: {
      getUser: vi.fn(() =>
        Promise.resolve({ data: { user: { id: mockCurrentUserRef.current.uid } }, error: null }),
      ),
      getSession: vi.fn(() =>
        Promise.resolve({
          data: {
            session: {
              user: {
                id: mockCurrentUserRef.current.uid,
                email: mockCurrentUserRef.current.email,
              },
            },
          },
          error: null,
        }),
      ),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => mockCurrentUserRef.current,
}));

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({
    context: {
      user_id: "u-sa",
      email: "fepasantander@gmail.com",
      global_role: "super_admin",
      has_admin_access: true,
      has_app_access: true,
      memberships: [],
      establishment_memberships: [],
      pending_unlink_requests: [],
    },
    loading: false,
    refresh: vi.fn(),
  }),
}));

vi.mock("@/hooks/useGeolocation", () => ({
  useGeolocation: (...args: any[]) => mockUseGeolocation(...args),
}));

vi.mock("@/hooks/useActivePlatformSplit", () => ({
  useActivePlatformSplit: () => ({
    ubtPct: 17.5,
    providerPct: 82.5,
    ubtTotalFeePercent: 17.5,
    ubtProfitPercent: 15,
    source: "db",
    loading: false,
  }),
}));

vi.mock("@/lib/hmlOnlyGate", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/hmlOnlyGate")>();
  return {
    ...actual,
    isHomologacaoEnv: () => true,
    shouldShowHmlHeaderSwitcher: () => false,
  };
});

vi.mock("@/components/UBTMap", () => ({
  UBATUBA_CENTER: { lat: -23.4339, lng: -45.0839 },
  isValidLatLng: (lat: any, lng: any) => typeof lat === "number" && typeof lng === "number",
  default: ({ children }: any) => <div data-testid="mock-ubt-map">{children}</div>,
}));

vi.mock("@vis.gl/react-google-maps", () => ({
  AdvancedMarker: ({ children }: any) => <div>{children}</div>,
}));

vi.mock("@/components/Payment/CheckoutUniversal", () => ({
  default: () => <div data-testid="mock-checkout-universal" />,
}));

import {
  UBATUBA_BOARDING_POINTS,
  estimateTaxiBoatSchedule,
  isBarcoPaymentConfirmed,
  isBarcoPaymentHeld,
  resolveBoardingPointAddress,
  type BarcoEmbarcacaoRow,
  type BarcoReservaRow,
  type BarcoRotaTarifaRow,
  type BarcoRoteiroRow,
} from "@/lib/barcosCatalog";
import { HML_PERSONAS_REGISTRY } from "@/lib/hmlPersonasRegistry";
import { VerticalFlagsProvider } from "@/hooks/useVerticalFlags";
import AdminBarcosDashboardPage from "@/pages/admin/AdminBarcosDashboardPage";
import BarcosDiscoveryPage from "@/pages/BarcosDiscoveryPage";
import PrestadorBarcosPage from "@/pages/prestador/PrestadorBarcosPage";
import { FEEDBACK_APP_VERSION, FEEDBACK_SW_VERSION } from "@/lib/feedbackContextTracker";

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

const TODAY_ISO = (() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
})();

const BOATS: BarcoEmbarcacaoRow[] = [
  {
    id: "boat-alpha",
    prestador_id: "u-mar-15",
    nome_embarcacao: "Alpha Lancha 28",
    tipo_embarcacao: "lancha",
    capacidade_min_passageiros: 2,
    capacidade_max_passageiros: 10,
    ponto_embarque_principal: "Enseada",
    endereco_embarque: "Av. Atlântica, Trapiche 1 — Praia da Enseada, Ubatuba - SP",
    contato_confirmacao: "(12) 99100-0015",
    kyc_status: "approved",
    aceita_passeio: true,
    aceita_taxi_boat: true,
    aceita_encomenda: true,
    tarifa_base_taxi_boat: 160,
    tarifa_base_encomenda: 60,
    is_online: true,
    modalidade_ativa: "disponivel",
  },
  {
    id: "boat-zeta",
    prestador_id: "u-mar-15",
    nome_embarcacao: "Zeta Voadeira",
    tipo_embarcacao: "voadeira",
    capacidade_min_passageiros: 1,
    capacidade_max_passageiros: 6,
    ponto_embarque_principal: "Toninhas",
    kyc_status: "approved",
    aceita_passeio: true,
    aceita_taxi_boat: true,
    aceita_encomenda: true,
    tarifa_base_taxi_boat: 95,
    tarifa_base_encomenda: 45,
    is_online: false,
    modalidade_ativa: null,
  },
];

const ROUTES: BarcoRoteiroRow[] = [
  {
    id: "r-caro",
    embarcacao_id: "boat-alpha",
    prestador_id: "u-mar-15",
    titulo: "Alpha Ilha Anchieta VIP",
    ponto_embarque: "Enseada",
    paradas: [{ nome: "Ilha Anchieta" }],
    duracao_minutos: 240,
    horarios_saida: ["09:00"],
    dias_semana: ["sab", "dom"],
    min_passageiros: 2,
    max_passageiros: 10,
    aceita_individual: true,
    preco_individual: 250,
    aceita_grupo_fechado: false,
    combos: [],
    ativo: true,
  },
  {
    id: "r-barato",
    embarcacao_id: "boat-zeta",
    prestador_id: "u-mar-15",
    titulo: "Zeta Travessia Couves",
    ponto_embarque: "Toninhas",
    paradas: [{ nome: "Ilha das Couves" }],
    duracao_minutos: 180,
    horarios_saida: ["09:00"],
    dias_semana: ["sab", "dom"],
    min_passageiros: 1,
    max_passageiros: 6,
    aceita_individual: true,
    preco_individual: 90,
    aceita_grupo_fechado: false,
    combos: [],
    ativo: true,
  },
];

const ROTAS_TARIFAS: BarcoRotaTarifaRow[] = [
  {
    id: "rt-enseada",
    embarcacao_id: "boat-alpha",
    prestador_id: "u-mar-15",
    origem_local: "Enseada",
    destino_local: "Ilha Anchieta",
    tempo_estimado_min: 20,
    aceita_taxi_boat: true,
    preco_taxi_boat: 160,
    aceita_encomenda: true,
    preco_encomenda: 60,
    ativo: true,
  },
  {
    id: "rt-toninhas",
    embarcacao_id: "boat-zeta",
    prestador_id: "u-mar-15",
    origem_local: "Toninhas",
    destino_local: "Ilha das Couves",
    tempo_estimado_min: 35,
    aceita_taxi_boat: true,
    preco_taxi_boat: 95,
    aceita_encomenda: true,
    preco_encomenda: 45,
    ativo: true,
  },
];

const BOOKING_HELD: BarcoReservaRow = {
  id: "res-held-1",
  codigo_curto: "BRC-HLD1",
  tipo_servico: "taxi_boat",
  embarcacao_id: "boat-alpha",
  prestador_id: "u-mar-15",
  tomador_id: "u-cli-3",
  data_agendada: TODAY_ISO,
  horario_agendado: "10:00",
  modalidade_preco: "taxi_boat",
  qtd_passageiros: 2,
  origem_local: "Enseada",
  destino_local: "Ilha Anchieta",
  valor_bruto: 160,
  taxa_ubt_valor: 28,
  valor_liquido_prestador: 132,
  status: "confirmed",
  payment_status: "paid_held",
  repasse_liberado: false,
  delivery_pin: "7742",
  created_at: new Date().toISOString(),
};

describe("v1.56.1 — Barcos Toggle Admin, Filtros Completos, Primeira Tela Táxi Boat, Origens Enseada/Toninhas/Barra Seca, Fix Enviar Encomenda & Escrow PIN", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpload.mockResolvedValue({ data: { path: "barcos-encomendas/u-cli-3/f1.jpg" }, error: null });
    mockUseGeolocation.mockReturnValue({
      coords: { lat: -23.4952, lng: -45.0844 },
      accuracy: 10,
      timestamp: Date.now(),
      address: "",
      loading: false,
      error: null,
    });
  });

  it("1. AdminBarcosDashboardPage renderiza <AdminVerticalActivationToggle verticalKey='barcos' />", async () => {
    mockFrom.mockImplementation(() => makeChain([]));
    render(
      <MemoryRouter initialEntries={["/admin/barcos"]}>
        <VerticalFlagsProvider initialFlags={{ barcos: true }}>
          <AdminBarcosDashboardPage />
        </VerticalFlagsProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("admin-vertical-toggle-bar-barcos")).toBeInTheDocument();
    expect(screen.getByTestId("admin-vertical-switch-barcos")).toBeInTheDocument();
    expect(screen.getByTestId("admin-vertical-status-pill-barcos")).toHaveTextContent(/Ativa no App/i);
  });

  it("2. Filtros (+ Baratos, + Caros, A–Z, Z–A) funcionam em Passeios, Táxi Boat e Encomendas + Primeira Tela detalhada ao reservar Táxi Boat", async () => {
    mockCurrentUserRef.current = {
      uid: "u-cli-3",
      name: "Cliente HML",
      email: "hml.cliente@ubt.com.br",
      role: "usuario",
      isLoading: false,
    };

    const insertSpy = vi.fn();
    mockFrom.mockImplementation((table: string) => {
      if (table === "barco_embarcacoes") return makeChain(BOATS);
      if (table === "barco_roteiros") return makeChain(ROUTES);
      if (table === "barco_rotas_tarifas") return makeChain(ROTAS_TARIFAS);
      if (table === "barco_reservas") return makeChain([BOOKING_HELD], { insertSpy });
      if (table === "usuarios") {
        return makeChain([
          { id: "u-mar-15", nome: "Marinheiro Caiçara HML", telefone: "(12) 99100-0015" },
        ]);
      }
      return makeChain([]);
    });

    render(
      <MemoryRouter initialEntries={["/app/barcos"]}>
        <BarcosDiscoveryPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("barcos-route-card-r-barato")).toBeInTheDocument();
    });

    // Abrir menu de ordenação em Passeios -> + Caros coloca r-caro antes de r-barato
    fireEvent.click(screen.getByTestId("barcos-comprar-sort-btn"));
    expect(screen.getByTestId("barcos-sort-options-menu")).toBeInTheDocument();
    expect(screen.getByTestId("barcos-sort-option-price_asc")).toHaveTextContent("+ Baratos");
    expect(screen.getByTestId("barcos-sort-option-price_desc")).toHaveTextContent("+ Caros");
    expect(screen.getByTestId("barcos-sort-option-name_asc")).toHaveTextContent("A–Z");
    expect(screen.getByTestId("barcos-sort-option-name_desc")).toHaveTextContent("Z–A");

    fireEvent.click(screen.getByTestId("barcos-sort-option-price_desc"));
    const cardsDesc = screen.getAllByTestId(/^barcos-route-card-/);
    expect(cardsDesc[0].getAttribute("data-testid")).toBe("barcos-route-card-r-caro");

    // Alternar para Z–A -> Zeta vem antes de Alpha
    fireEvent.click(screen.getByTestId("barcos-comprar-sort-btn"));
    fireEvent.click(screen.getByTestId("barcos-sort-option-name_desc"));
    const cardsZtoA = screen.getAllByTestId(/^barcos-route-card-/);
    expect(cardsZtoA[0].getAttribute("data-testid")).toBe("barcos-route-card-r-barato");

    // Aba Táxi Boat: clicar em Reservar Rota abre a PRIMEIRA TELA DETALHADA com os 6 dados obrigatórios
    fireEvent.click(screen.getByTestId("barcos-comprar-tab-taxi_boat"));
    fireEvent.click(screen.getByTestId("barcos-call-taxi-route-btn-rt-enseada"));

    const detailModal = await screen.findByTestId("barcos-taxi-detail-modal");
    expect(detailModal).toBeInTheDocument();
    expect(screen.getByTestId("barcos-taxi-detail-embarque")).toHaveTextContent(/Embarque estimado/i);
    expect(screen.getByTestId("barcos-taxi-detail-desembarque")).toHaveTextContent(/~20 min/i);
    expect(screen.getByTestId("barcos-taxi-detail-endereco")).toHaveTextContent(/Praia da Enseada/i);
    expect(screen.getByTestId("barcos-taxi-detail-boat")).toHaveTextContent("Alpha Lancha 28");
    expect(screen.getByTestId("barcos-taxi-detail-captain")).toHaveTextContent("Marinheiro Caiçara HML");
    expect(screen.getByTestId("barcos-taxi-detail-contact")).toHaveTextContent("(12) 99100-0015");

    // Só avança para criar reserva e abrir pagamento na Etapa 2 ao clicar Confirmar e Pagar
    expect(insertSpy).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("barcos-taxi-next-btn"));
    fireEvent.click(screen.getByTestId("barcos-taxi-detail-confirm-btn"));
    await waitFor(() => {
      expect(insertSpy).toHaveBeenCalledWith(expect.objectContaining({ tipo_servico: "taxi_boat" }));
    });
  });

  it("3. Encomendas: inclui Enseada, Toninhas e Barra Seca + mantém botão 'Enviar Encomenda e Pagar' sempre visível em rodapé fixo do modal em etapas", async () => {
    const names = UBATUBA_BOARDING_POINTS.map((p) => p.nome);
    expect(names).toContain("Enseada");
    expect(names).toContain("Toninhas");
    expect(names).toContain("Barra Seca");
    expect(resolveBoardingPointAddress("Barra Seca")).toMatch(/Barra Seca/i);

    const sched = estimateTaxiBoatSchedule({
      quando: "agendar",
      horarioAgendado: "10:00",
      tempoEstimadoMin: 25,
    });
    expect(sched.boardingTimeLabel).toBe("10:00");
    expect(sched.disembarkTimeLabel).toContain("10:25");

    const insertSpy = vi.fn();
    mockFrom.mockImplementation((table: string) => {
      if (table === "barco_embarcacoes") return makeChain(BOATS);
      if (table === "barco_roteiros") return makeChain(ROUTES);
      if (table === "barco_rotas_tarifas") return makeChain(ROTAS_TARIFAS);
      if (table === "barco_reservas") return makeChain([BOOKING_HELD], { insertSpy });
      return makeChain([]);
    });

    render(
      <MemoryRouter initialEntries={["/app/barcos"]}>
        <BarcosDiscoveryPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("barcos-comprar-tab-encomenda")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("barcos-comprar-tab-encomenda"));
    fireEvent.click(screen.getByTestId("barcos-send-encomenda-route-btn-rt-enseada"));
    fireEvent.click(await screen.findByTestId("barcos-encomenda-next-btn"));

    // Rodapé fixo sempre visível na Etapa 2 apontando pendências
    expect(screen.getByTestId("barcos-encomenda-sticky-footer")).toBeInTheDocument();
    expect(screen.getByTestId("barcos-encomenda-missing-hint")).toHaveTextContent(/Pendente:/i);

    // Preencher dados do pacote na Etapa 2 -> avançar para Etapa 3 -> destinatário -> Enviar Encomenda e Pagar
    fireEvent.change(screen.getByTestId("barcos-encomenda-desc-input"), {
      target: { value: "Caixa com peças náuticas" },
    });
    fireEvent.change(screen.getByTestId("barcos-encomenda-comp-input"), { target: { value: "35" } });
    fireEvent.change(screen.getByTestId("barcos-encomenda-larg-input"), { target: { value: "25" } });
    fireEvent.change(screen.getByTestId("barcos-encomenda-alt-input"), { target: { value: "20" } });
    fireEvent.change(screen.getByTestId("barcos-encomenda-photo-input"), {
      target: { files: [new File(["img"], "pacote.jpg", { type: "image/jpeg" })] },
    });
    await screen.findByAltText("Foto do volume 1");
    fireEvent.click(screen.getByTestId("barcos-encomenda-next-btn"));

    fireEvent.change(screen.getByTestId("barcos-encomenda-dest-nome-input"), {
      target: { value: "Marina Ilha" },
    });
    fireEvent.change(screen.getByTestId("barcos-encomenda-dest-tel-input"), {
      target: { value: "(12) 99111-2233" },
    });
    expect(screen.getByTestId("barcos-encomenda-submit-btn")).toHaveTextContent(/Enviar Encomenda e Pagar/i);
    expect(screen.getByTestId("barcos-encomenda-missing-hint")).toHaveTextContent(/Pronto para enviar/i);
    fireEvent.click(screen.getByTestId("barcos-encomenda-submit-btn"));

    await waitFor(() => {
      expect(insertSpy).toHaveBeenCalledWith(expect.objectContaining({ tipo_servico: "encomenda" }));
    });
  });

  it("4. Escrow (Pagamento Retido) + Liberação somente com PIN de 4 dígitos válido, persona #15 Marinheiro HML e SW v99", async () => {
    expect(isBarcoPaymentConfirmed("paid_held")).toBe(true);
    expect(isBarcoPaymentHeld(BOOKING_HELD)).toBe(true);
    expect(
      isBarcoPaymentHeld({ ...BOOKING_HELD, payment_status: "paid", repasse_liberado: true, status: "completed" }),
    ).toBe(false);

    mockCurrentUserRef.current = {
      uid: "u-mar-15",
      name: "Marinheiro Caiçara HML",
      email: "hml.marinheiro@ubt.com.br",
      role: "usuario",
      isLoading: false,
    };

    mockRpc.mockImplementation((fnName: string, args: any) => {
      if (fnName === "confirm_barco_pin_and_release_escrow") {
        if (args.p_pin !== "7742") {
          return Promise.resolve({ data: { ok: false, error: "invalid_pin" }, error: null });
        }
        return Promise.resolve({
          data: { ok: true, status: "completed", payment_status: "paid", repasse_liberado: true },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "barco_embarcacoes") return makeChain(BOATS);
      if (table === "barco_roteiros") return makeChain(ROUTES);
      if (table === "barco_rotas_tarifas") return makeChain(ROTAS_TARIFAS);
      if (table === "barco_reservas") return makeChain([BOOKING_HELD]);
      return makeChain([]);
    });

    render(
      <MemoryRouter initialEntries={["/app/vender/barcos"]}>
        <PrestadorBarcosPage />
      </MemoryRouter>,
    );

    // Exibe selo Pagamento retido · Liberação no embarque via PIN
    expect(await screen.findByTestId("barcos-vender-escrow-badge-res-held-1")).toHaveTextContent(
      /Pagamento retido.*Liberação no embarque via PIN/i,
    );

    // Rejeita PIN incorreto e aceita PIN correto (7742) via RPC confirm_barco_pin_and_release_escrow
    fireEvent.click(screen.getByTestId("barcos-vender-conclude-pin-btn-res-held-1"));
    fireEvent.change(screen.getByTestId("barcos-vender-pin-input"), { target: { value: "0000" } });
    fireEvent.click(screen.getByTestId("barcos-vender-pin-confirm-btn"));
    expect(screen.getByTestId("barcos-vender-pin-error")).toBeInTheDocument();
    expect(mockInvoke).not.toHaveBeenCalled();

    fireEvent.change(screen.getByTestId("barcos-vender-pin-input"), { target: { value: "7742" } });
    fireEvent.click(screen.getByTestId("barcos-vender-pin-confirm-btn"));
    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("confirm_barco_pin_and_release_escrow", {
        p_reserva_id: "res-held-1",
        p_pin: "7742",
      });
    });

    // Persona #15 Marinheiro (Barcos) presente no registry HML + SW v99
    const marinheiro = HML_PERSONAS_REGISTRY.find((p) => p.email === "hml.marinheiro@ubt.com.br");
    expect(marinheiro?.order).toBe(15);
    expect(marinheiro?.defaultRoute).toBe("/app/vender/barcos");

    const swSrc = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf8");
    expect(swSrc).toContain("ubt-v103-prod-20261222");
    expect(FEEDBACK_APP_VERSION).toBe("v1.58.1");
    expect(FEEDBACK_SW_VERSION).toBe("v103");
  });
});
