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
      uid: "u-cap-10",
      name: "Comandante HML #10",
      email: "hml.ambulante@ubt.com.br",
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
  BARCO_KYC_DOC_DEFINITIONS,
  evaluateBarcoAdvanceWindow,
  evaluateBarcoCancellationRefund,
  formatBarcoCancellationPolicySummary,
  normalizeBarcoKycDocsStatus,
  validateBarcoEncomendaPayload,
  type BarcoEmbarcacaoRow,
  type BarcoReservaRow,
  type BarcoRotaTarifaRow,
  type BarcoRoteiroRow,
} from "@/lib/barcosCatalog";
import { isVerticalEnabled } from "@/config/verticalFlags";
import BarcosDiscoveryPage from "@/pages/BarcosDiscoveryPage";
import PrestadorBarcosPage from "@/pages/prestador/PrestadorBarcosPage";
import AdminBarcosEmbarcacoesPage from "@/pages/admin/AdminBarcosEmbarcacoesPage";
import AdminKycListPage from "@/pages/admin/AdminKycListPage";
import { FEEDBACK_APP_VERSION, FEEDBACK_SW_VERSION } from "@/lib/feedbackContextTracker";

function makeChain(rows: any[], extra?: { updateSpy?: any; insertSpy?: any }) {
  const ch: any = {
    select: vi.fn(() => ch),
    eq: vi.fn(() => ch),
    in: vi.fn(() => ch),
    or: vi.fn(() => ch),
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

const FUTURE_ISO = (() => {
  const d = new Date();
  d.setDate(d.getDate() + 5);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
})();

const BOAT_LANCHA: BarcoEmbarcacaoRow = {
  id: "boat-lancha",
  prestador_id: "u-cap-10",
  nome_embarcacao: "Caiçara Express 28",
  tipo_embarcacao: "lancha",
  capacidade_min_passageiros: 4,
  capacidade_max_passageiros: 12,
  ponto_embarque_principal: "Cais do Itaguá",
  kyc_status: "approved",
  kyc_aprovado_em: null,
  aceita_passeio: true,
  aceita_taxi_boat: true,
  aceita_encomenda: true,
  tarifa_base_taxi_boat: 180,
  tarifa_base_encomenda: 75,
  prazo_antecedencia_horas: 2,
  cancel_full_hours: 24,
  cancel_partial_hours: 12,
  cancel_partial_pct: 50,
  kyc_docs_status: {
    tie_tiem: { url: "https://storage.example/tie.pdf", nao_possui: false },
    habilitacao: { url: null, nao_possui: true },
    seguro_dpem_passageiros: { url: null, nao_possui: true },
    coletes_embarcacao: { url: null, nao_possui: true },
    alvara_turismo: { url: null, nao_possui: true },
  },
  is_online: true,
  modalidade_ativa: "disponivel",
  lat: -23.4526,
  lng: -45.0604,
  gps_updated_at: new Date().toISOString(),
};

const ROUTE_ANCHIETA: BarcoRoteiroRow = {
  id: "route-anchieta",
  embarcacao_id: "boat-lancha",
  prestador_id: "u-cap-10",
  titulo: "Ilha Anchieta + Praia das Sete Fontes",
  ponto_embarque: "Cais do Itaguá",
  paradas: [{ nome: "Praia do Presídio" }],
  itens_inclusos: ["Coletes inclusos", "Cooler com gelo", "Snorkel"],
  duracao_minutos: 270,
  horarios_saida: ["09:00", "13:30"],
  dias_semana: ["sab", "dom"],
  min_passageiros: 4,
  max_passageiros: 12,
  aceita_individual: true,
  preco_individual: 150,
  aceita_grupo_fechado: true,
  preco_grupo_fechado: 1450,
  combos: [],
  ativo: true,
};

const ROTA_TARIFA_ITAGUA: BarcoRotaTarifaRow = {
  id: "rt-itagua-anchieta",
  embarcacao_id: "boat-lancha",
  prestador_id: "u-cap-10",
  origem_local: "Cais do Itaguá",
  destino_local: "Ilha Anchieta",
  tempo_estimado_min: 25,
  aceita_taxi_boat: true,
  preco_taxi_boat: 180,
  aceita_encomenda: true,
  preco_encomenda: 75,
  observacoes: "Travessia direta",
  ativo: true,
};

const BOOKING_LOW_QUORUM: BarcoReservaRow = {
  id: "res-low-q",
  codigo_curto: "BRC-LOW1",
  tipo_servico: "passeio",
  embarcacao_id: "boat-lancha",
  roteiro_id: "route-anchieta",
  prestador_id: "u-cap-10",
  tomador_id: "u-cli-3",
  data_agendada: TODAY_ISO,
  horario_agendado: "09:00",
  modalidade_preco: "individual",
  qtd_passageiros: 2,
  origem_local: "Cais do Itaguá",
  destino_local: "Ilha Anchieta",
  valor_bruto: 300,
  taxa_ubt_valor: 52.5,
  valor_liquido_prestador: 247.5,
  status: "waiting_min_passengers",
  payment_status: "paid",
  delivery_pin: "1234",
  saida_autorizada_sem_quorum: false,
  created_at: new Date().toISOString(),
};

describe("v1.56.0 — Lançamento Oficial da Categoria BARCOS (Passeios + Táxi Boat + Encomendas)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpload.mockResolvedValue({ data: { path: "barcos-encomendas/u-cli-3/f1.jpg" }, error: null });
    mockUseGeolocation.mockReturnValue({
      coords: { lat: -23.4526, lng: -45.0604 },
      accuracy: 8,
      timestamp: Date.now(),
      address: "",
      loading: false,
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
  });

  it("1. Regras puras: prazo mínimo de antecedência (2h), política de cancelamento (24h/12h/50% + mau tempo/quórum = 100%) e validação obrigatória de Encomendas", () => {
    expect(isVerticalEnabled("barcos", { hostname: "ubtservicos.vercel.app", envOverrides: {} })).toBe(true);
    expect(isVerticalEnabled("pets", { hostname: "ubtservicos.vercel.app", envOverrides: {} })).toBe(false);

    // Antecedência mínima de 2h
    const nowMs = new Date("2026-12-21T08:00:00-03:00").getTime();
    const blocked = evaluateBarcoAdvanceWindow("2026-12-21", "09:00", 2, nowMs);
    expect(blocked.allowed).toBe(false);
    expect(blocked.minHours).toBe(2);

    const allowed = evaluateBarcoAdvanceWindow("2026-12-21", "11:00", 2, nowMs);
    expect(allowed.allowed).toBe(true);

    // Política de cancelamento: >=24h = 100%, 12-24h = 50%, <12h = 0%, Mau Tempo = 100%, Quórum = 100%
    const refMs = new Date("2026-12-20T09:00:00-03:00").getTime();
    expect(
      evaluateBarcoCancellationRefund("2026-12-22", "09:00", BOAT_LANCHA, "cliente", refMs)
        .refundPercent,
    ).toBe(100);

    expect(
      evaluateBarcoCancellationRefund("2026-12-21", "00:00", BOAT_LANCHA, "cliente", refMs)
        .refundPercent,
    ).toBe(50);

    expect(
      evaluateBarcoCancellationRefund("2026-12-20", "14:00", BOAT_LANCHA, "cliente", refMs)
        .refundPercent,
    ).toBe(0);

    expect(
      evaluateBarcoCancellationRefund("2026-12-20", "10:00", BOAT_LANCHA, "mau_tempo", refMs)
        .refundPercent,
    ).toBe(100);

    expect(
      evaluateBarcoCancellationRefund(
        "2026-12-20",
        "10:00",
        BOAT_LANCHA,
        "quorum_insuficiente",
        refMs,
      ).refundPercent,
    ).toBe(100);

    expect(formatBarcoCancellationPolicySummary(BOAT_LANCHA)).toMatch(/100%.*24h.*50%.*12h/i);

    // Validação obrigatória de Encomendas (foto + C×L×A cm + peso kg + WhatsApp)
    const missing = validateBarcoEncomendaPayload({
      descricao: "Caixa térmica",
      destinatarioNome: "Seu Zé",
      destinatarioTelefone: "(12) 99999-0000",
      pesoKg: 5,
      fotos: [],
      comprimentoCm: 0,
      larguraCm: 30,
      alturaCm: 20,
    });
    expect(missing.valid).toBe(false);
    expect(missing.errors.join(" ")).toMatch(/foto/i);
    expect(missing.errors.join(" ")).toMatch(/comprimento/i);

    const ok = validateBarcoEncomendaPayload({
      descricao: "Caixa térmica",
      destinatarioNome: "Seu Zé",
      destinatarioTelefone: "(12) 99999-0000",
      pesoKg: 5,
      fotos: ["https://storage.example/f1.jpg"],
      comprimentoCm: 40,
      larguraCm: 30,
      alturaCm: 25,
    });
    expect(ok.valid).toBe(true);

    // 5 documentos náuticos normalizados
    expect(BARCO_KYC_DOC_DEFINITIONS).toHaveLength(5);
    const norm = normalizeBarcoKycDocsStatus(BOAT_LANCHA);
    expect(norm.tie_tiem.url).toBe("https://storage.example/tie.pdf");
    expect(norm.habilitacao.nao_possui).toBe(true);
  });

  it("2. App-Vendas (/app/vender/barcos): 5 abas sem Equipe, decisão de Quórum, Mau Tempo, Rotas Bruto↔Líquido e 5 Docs não restritivos com 'Não possui'", async () => {
    mockCurrentUserRef.current = {
      uid: "u-cap-10",
      name: "Comandante HML #10",
      email: "hml.ambulante@ubt.com.br",
      role: "usuario",
      isLoading: false,
    };

    const updateSpy = vi.fn();
    const insertSpy = vi.fn();
    mockFrom.mockImplementation((table: string) => {
      if (table === "barco_embarcacoes") return makeChain([BOAT_LANCHA], { updateSpy });
      if (table === "barco_roteiros") return makeChain([ROUTE_ANCHIETA]);
      if (table === "barco_rotas_tarifas") return makeChain([ROTA_TARIFA_ITAGUA], { insertSpy });
      if (table === "barco_reservas") return makeChain([BOOKING_LOW_QUORUM], { updateSpy });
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

    // 5 abas e ZERO Equipe
    expect(screen.getByTestId("barcos-vender-tab-rotas")).toBeInTheDocument();
    expect(screen.getByTestId("barcos-vender-tabs").textContent).not.toMatch(/Equipe/i);

    // Decisão de Quórum abaixo do mínimo -> Confirmar saída mesmo assim
    fireEvent.click(screen.getByTestId("barcos-quorum-proceed-btn-res-low-q"));
    expect(screen.getByTestId("barcos-quorum-decision-modal")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("barcos-quorum-confirm-btn"));
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        expect.objectContaining({ saida_autorizada_sem_quorum: true, status: "confirmed" }),
      );
    });

    // Cancelar por Mau Tempo (100% sem penalidade)
    fireEvent.click(screen.getByTestId("barcos-weather-cancel-btn-res-low-q"));
    expect(screen.getByTestId("barcos-weather-modal")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("barcos-weather-refund-btn"));
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          status: "cancelled",
          cancelamento_tipo: "mau_tempo",
          reembolso_pct_aplicado: 100,
        }),
      );
    });

    // Aba Rotas (Táxi Boat / Encomendas) com SplitBrutoLiquidoInputs
    fireEvent.click(screen.getByTestId("barcos-vender-tab-rotas"));
    expect(screen.getByTestId("barcos-vender-rota-card-rt-itagua-anchieta")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("barcos-vender-new-rota-tarifa-btn"));
    expect(screen.getByTestId("barcos-rt-taxi-bruto")).toBeInTheDocument();
    expect(screen.getByTestId("barcos-rt-taxi-liquido")).toBeInTheDocument();
    expect(screen.getByTestId("barcos-rt-enc-bruto")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("barcos-rt-save-btn"));
    await waitFor(() => {
      expect(insertSpy).toHaveBeenCalledWith(
        expect.objectContaining({ origem_local: "Cais do Itaguá", destino_local: "Ilha Anchieta" }),
      );
    });

    // Aba Gestão & Docs: Regras de reserva/cancelamento + 5 docs não restritivos com "Não possui"
    fireEvent.click(screen.getByTestId("barcos-vender-tab-kyc"));
    expect(screen.getByTestId("barcos-kyc-nonrestrictive-banner")).toBeInTheDocument();
    expect(screen.getByTestId("barcos-policy-advance-hours")).toBeInTheDocument();
    expect(screen.getByTestId("barcos-policy-full-hours")).toBeInTheDocument();
    expect(screen.getByTestId("barcos-policy-partial-hours")).toBeInTheDocument();
    expect(screen.getByTestId("barcos-policy-partial-pct")).toBeInTheDocument();
    for (const doc of BARCO_KYC_DOC_DEFINITIONS) {
      expect(screen.getByTestId(`barcos-kyc-doc-naopossui-${doc.key}`)).toBeInTheDocument();
    }
    fireEvent.click(screen.getByTestId("barcos-kyc-doc-naopossui-tie_tiem"));
    fireEvent.click(screen.getByTestId("barcos-kyc-save-btn"));
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          prazo_antecedencia_horas: 2,
          cancel_full_hours: 24,
          cancel_partial_hours: 12,
          cancel_partial_pct: 50,
        }),
      );
    });
  });

  it("3. App-Compras (/app/barcos): exibe itens_inclusos, política de cancelamento, rotas publicadas de Táxi Boat, validação obrigatória de Encomendas (foto + dimensões) e cancelamento transparente", async () => {
    mockCurrentUserRef.current = {
      uid: "u-cli-3",
      name: "Cliente HML",
      email: "hml.cliente@ubt.com.br",
      role: "usuario",
      isLoading: false,
    };

    const insertSpy = vi.fn();
    const updateSpy = vi.fn();
    mockFrom.mockImplementation((table: string) => {
      if (table === "barco_embarcacoes") return makeChain([BOAT_LANCHA]);
      if (table === "barco_roteiros") return makeChain([ROUTE_ANCHIETA]);
      if (table === "barco_rotas_tarifas") return makeChain([ROTA_TARIFA_ITAGUA]);
      if (table === "barco_reservas") {
        return makeChain(
          [{ ...BOOKING_LOW_QUORUM, data_agendada: FUTURE_ISO, status: "confirmed" }],
          { insertSpy, updateSpy },
        );
      }
      return makeChain([]);
    });

    render(
      <MemoryRouter initialEntries={["/app/barcos"]}>
        <BarcosDiscoveryPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("barcos-route-itens-route-anchieta")).toBeInTheDocument();
    });
    expect(screen.getByTestId("barcos-route-itens-route-anchieta")).toHaveTextContent("Snorkel");

    // Modal Passeio exibe Política de Cancelamento transparente na Etapa 3
    fireEvent.click(screen.getByTestId("barcos-open-route-btn-route-anchieta"));
    fireEvent.click(await screen.findByTestId("barcos-passeio-next-btn"));
    fireEvent.click(screen.getByTestId("barcos-passeio-next-btn"));
    expect(await screen.findByTestId("barcos-booking-cancel-policy")).toHaveTextContent(/24h/);
    fireEvent.click(screen.getByLabelText("Fechar"));

    // Aba Táxi Boat mostra rota publicada com preço fechado
    fireEvent.click(screen.getByTestId("barcos-comprar-tab-taxi_boat"));
    expect(screen.getByTestId("barcos-taxi-route-card-rt-itagua-anchieta")).toBeInTheDocument();

    // Aba Encomendas: abre modal 3 etapas, bloqueia Etapa 2 sem foto/dimensões e permite após preencher
    fireEvent.click(screen.getByTestId("barcos-comprar-tab-encomenda"));
    fireEvent.click(screen.getByTestId("barcos-send-encomenda-route-btn-rt-itagua-anchieta"));
    fireEvent.click(await screen.findByTestId("barcos-encomenda-next-btn"));
    fireEvent.change(screen.getByTestId("barcos-encomenda-desc-input"), {
      target: { value: "Caixa de ferramentas" },
    });
    fireEvent.click(screen.getByTestId("barcos-encomenda-next-btn"));
    expect(screen.getByTestId("barcos-encomenda-validation-error")).toBeInTheDocument();
    expect(insertSpy).not.toHaveBeenCalled();

    // Preencher dimensões + anexar 1 foto -> avança para Etapa 3 -> preenche destinatário -> cria encomenda
    fireEvent.change(screen.getByTestId("barcos-encomenda-comp-input"), { target: { value: "40" } });
    fireEvent.change(screen.getByTestId("barcos-encomenda-larg-input"), { target: { value: "30" } });
    fireEvent.change(screen.getByTestId("barcos-encomenda-alt-input"), { target: { value: "25" } });
    const fakePhoto = new File(["img"], "caixa.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByTestId("barcos-encomenda-photo-input"), {
      target: { files: [fakePhoto] },
    });
    await screen.findByAltText("Foto do volume 1");
    fireEvent.click(screen.getByTestId("barcos-encomenda-next-btn"));
    fireEvent.change(screen.getByTestId("barcos-encomenda-dest-nome-input"), {
      target: { value: "João Quiosque" },
    });
    fireEvent.change(screen.getByTestId("barcos-encomenda-dest-tel-input"), {
      target: { value: "(12) 99123-4567" },
    });
    fireEvent.click(screen.getByTestId("barcos-encomenda-submit-btn"));
    await waitFor(() => {
      expect(insertSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          tipo_servico: "encomenda",
          rota_tarifa_id: "rt-itagua-anchieta",
          encomenda_dimensoes_cm: { comprimento: 40, largura: 30, altura: 25 },
        }),
      );
    });

    // Cancelamento pelo cliente em Minhas Reservas (reserva futura = 100%)
    fireEvent.click(screen.getByLabelText("Fechar"));
    fireEvent.click(screen.getByTestId("barcos-comprar-my-bookings-btn"));
    fireEvent.click(screen.getByTestId("barcos-cancel-booking-btn-res-low-q"));
    expect(screen.getByTestId("barcos-buyer-cancel-refund-box")).toHaveTextContent("100%");
    fireEvent.click(screen.getByTestId("barcos-buyer-cancel-confirm-btn"));
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          status: "cancelled",
          cancelamento_tipo: "cliente",
          reembolso_pct_aplicado: 100,
        }),
      );
    });
  });

  it("4. Admin KYC Centralizado: AdminBarcosEmbarcacoes linka para Operações & Cadastro > KYC e AdminKycListPage exibe categoria Barcos com 5 docs não restritivos + DDL pura + SW v98", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "barco_embarcacoes") return makeChain([BOAT_LANCHA]);
      if (table === "usuarios") {
        return makeChain([
          { id: "u-cap-10", nome: "Comandante HML #10", email: "hml.ambulante@ubt.com.br", telefone: "12999990000" },
        ]);
      }
      return makeChain([]);
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={["/admin/barcos/embarcacoes"]}>
        <AdminBarcosEmbarcacoesPage />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByTestId("admin-barcos-open-kyc-link")).toBeInTheDocument();
    });
    unmount();

    render(
      <MemoryRouter initialEntries={["/admin/kyc-pendentes?vertical=barcos"]}>
        <AdminKycListPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("admin-kyc-chip-barcos")).toBeInTheDocument();
      expect(screen.getByTestId("admin-kyc-barcos-nonrestrictive-note")).toBeInTheDocument();
      expect(screen.getByTestId("admin-kyc-barcos-docs-boat-lancha")).toBeInTheDocument();
    });

    // Migration 100% DDL pura (ZERO seeds) + SW v98
    const migSql = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261221010000_barcos_launch_routes_policies_kyc_encomendas.sql",
      ),
      "utf8",
    );
    expect(migSql).toContain("CREATE TABLE IF NOT EXISTS public.barco_rotas_tarifas");
    expect(migSql).toContain("prazo_antecedencia_horas");
    expect(migSql).toContain("itens_inclusos");
    expect(migSql).toContain("encomenda_fotos");
    expect(migSql).toContain("encomenda_dimensoes_cm");
    expect(migSql).toContain("NOTIFY pgrst, 'reload schema'");
    expect(migSql).not.toMatch(/INSERT\s+INTO\s+public\.barco_/i);

    const swSrc = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf8");
    expect(swSrc).toContain("ubt-v104-prod-20261222");
    expect(FEEDBACK_APP_VERSION).toBe("v1.58.2");
    expect(FEEDBACK_SW_VERSION).toBe("v104");
  });
});
