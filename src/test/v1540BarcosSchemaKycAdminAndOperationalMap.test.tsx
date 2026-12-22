import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const { mockFrom, mockChannel, mockRemoveChannel, mockAccessCtxRef, mockCurrentUserRef } =
  vi.hoisted(() => ({
    mockFrom: vi.fn(),
    mockChannel: vi.fn(),
    mockRemoveChannel: vi.fn(),
    mockAccessCtxRef: { current: null as any },
    mockCurrentUserRef: { current: { id: "u-admin", role: "super_admin", nome: "Founder" } as any },
  }));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (...args: any[]) => mockFrom(...args),
    channel: (...args: any[]) => mockChannel(...args),
    removeChannel: (...args: any[]) => mockRemoveChannel(...args),
    auth: {
      getUser: vi.fn(() => Promise.resolve({ data: { user: { id: "u-admin" } }, error: null })),
      signOut: vi.fn(() => Promise.resolve({ error: null })),
    },
  },
}));

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({
    context: mockAccessCtxRef.current,
    loading: false,
    refresh: vi.fn(),
  }),
  clearAccessContextCache: vi.fn(),
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => mockCurrentUserRef.current,
}));

vi.mock("@/hooks/useActivePlatformSplit", () => ({
  useActivePlatformSplit: () => ({
    ubtPct: 17.5,
    providerPct: 82.5,
    source: "db",
    loading: false,
  }),
}));

vi.mock("@/hooks/useVerticalFlags", () => ({
  useVerticalFlags: () => ({
    flagsMap: {},
    isLoading: false,
    hasFlagOverride: () => false,
    isVerticalActive: (k: string) =>
      !["pets", "beleza", "casa_reparos", "esportes_bem_estar"].includes(k),
    setVerticalActive: vi.fn(),
    refresh: vi.fn(),
  }),
}));

vi.mock("@/components/UBTMap", () => ({
  UBATUBA_CENTER: { lat: -23.4339, lng: -45.0839 },
  isValidLatLng: (lat: any, lng: any) =>
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng),
  default: ({ children }: any) => <div data-testid="mock-ubt-map">{children}</div>,
}));

vi.mock("@vis.gl/react-google-maps", () => ({
  AdvancedMarker: ({ children, onClick }: any) => (
    <div data-testid="mock-map-marker" onClick={onClick}>
      {children}
    </div>
  ),
}));

import {
  BOAT_TYPES,
  UBATUBA_BOARDING_POINTS,
  calculateBarcoBookingPrice,
  evaluatePasseioQuorum,
  formatBoatGpsStatus,
  type BarcoEmbarcacaoRow,
  type BarcoReservaRow,
  type BarcoRoteiroRow,
} from "@/lib/barcosCatalog";
import { canSeeAdminGroup, canSeeAdminItem } from "@/lib/accessControl";
import { AdminLayout, BARCOS_NAV_ITEMS } from "@/layouts/AdminLayout";
import AdminBarcosDashboardPage from "@/pages/admin/AdminBarcosDashboardPage";
import AdminBarcosEmbarcacoesPage from "@/pages/admin/AdminBarcosEmbarcacoesPage";
import AdminBarcosRoteirosPage from "@/pages/admin/AdminBarcosRoteirosPage";
import AdminBarcosMapaPage from "@/pages/admin/AdminBarcosMapaPage";

function makeTableChain(rows: any[], extra?: { updateSpy?: any; insertSpy?: any }) {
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

const SAMPLE_BOATS: BarcoEmbarcacaoRow[] = [
  {
    id: "boat-lancha-1",
    prestador_id: "u-cap-1",
    nome_embarcacao: "Caiçara Express 28",
    tipo_embarcacao: "lancha",
    capacidade_min_passageiros: 4,
    capacidade_max_passageiros: 12,
    inscricao_capitania: "TIE-SP-UBT-2026-001",
    categoria_habilitacao: "Mestre Amador",
    ponto_embarque_principal: "Saco da Ribeira",
    kyc_status: "approved",
    aceita_passeio: true,
    aceita_taxi_boat: true,
    aceita_encomenda: true,
    tarifa_base_taxi_boat: 140,
    tarifa_base_encomenda: 65,
    is_online: true,
    modalidade_ativa: "passeio",
    lat: -23.5042,
    lng: -45.1258,
    heading: 118,
    speed_knots: 14.5,
    gps_updated_at: new Date().toISOString(),
  },
  {
    id: "boat-voadeira-2",
    prestador_id: "u-cap-2",
    nome_embarcacao: "Flecha das Couves",
    tipo_embarcacao: "voadeira",
    capacidade_min_passageiros: 2,
    capacidade_max_passageiros: 6,
    inscricao_capitania: "TIE-SP-UBT-2026-002",
    categoria_habilitacao: "Arrais Amador",
    ponto_embarque_principal: "Picinguaba",
    kyc_status: "approved",
    aceita_passeio: true,
    aceita_taxi_boat: true,
    aceita_encomenda: true,
    tarifa_base_taxi_boat: 85,
    tarifa_base_encomenda: 45,
    is_online: true,
    modalidade_ativa: "taxi_boat",
    lat: -23.3774,
    lng: -44.8388,
    heading: 42,
    speed_knots: 11,
    gps_updated_at: new Date(Date.now() - 240_000).toISOString(), // 4 min atras -> stale
  },
  {
    id: "boat-chatinha-3",
    prestador_id: "u-cap-3",
    nome_embarcacao: "Maré Mansa",
    tipo_embarcacao: "chatinha",
    capacidade_min_passageiros: 6,
    capacidade_max_passageiros: 18,
    inscricao_capitania: "TIEM-SP-UBT-2026-003",
    categoria_habilitacao: "MAC / Aquaviário",
    ponto_embarque_principal: "Cais do Itaguá",
    kyc_status: "pending",
    aceita_passeio: true,
    aceita_taxi_boat: false,
    aceita_encomenda: false,
    tarifa_base_taxi_boat: null,
    tarifa_base_encomenda: null,
    is_online: false,
    modalidade_ativa: "disponivel",
    lat: -23.4526,
    lng: -45.0604,
    gps_updated_at: null,
  },
];

const SAMPLE_ROUTES: BarcoRoteiroRow[] = [
  {
    id: "route-anchieta",
    embarcacao_id: "boat-lancha-1",
    prestador_id: "u-cap-1",
    titulo: "Ilha Anchieta + Praia das Sete Fontes",
    descricao: "Saída pelo Saco da Ribeira com paradas para snorkeling.",
    ponto_embarque: "Saco da Ribeira",
    paradas: [{ nome: "Ilha Anchieta", duracao_min: 120 }],
    duracao_minutos: 300,
    horarios_saida: ["09:00", "13:30"],
    dias_semana: ["qui", "sex", "sab", "dom"],
    min_passageiros: 4,
    max_passageiros: 12,
    aceita_individual: true,
    preco_individual: 150,
    aceita_grupo_fechado: true,
    preco_grupo_fechado: 1400,
    combos: [
      {
        id: "combo-fam",
        nome: "Combo Família (4 pessoas)",
        qtd_passageiros: 4,
        preco_bruto: 520,
        ativo: true,
      },
    ],
    ativo: true,
  },
];

const SAMPLE_BOOKINGS: BarcoReservaRow[] = [
  {
    id: "res-1",
    codigo_curto: "BRC-101",
    tipo_servico: "passeio",
    embarcacao_id: "boat-lancha-1",
    roteiro_id: "route-anchieta",
    prestador_id: "u-cap-1",
    tomador_id: "u-cli-1",
    data_agendada: new Date().toISOString().slice(0, 10),
    horario_agendado: "09:00",
    modalidade_preco: "combo",
    combo_nome: "Combo Família (4 pessoas)",
    qtd_passageiros: 4,
    origem_local: "Saco da Ribeira",
    destino_local: "Ilha Anchieta",
    valor_bruto: 520,
    taxa_ubt_valor: 91,
    valor_liquido_prestador: 429,
    status: "confirmed",
    payment_status: "paid",
    created_at: new Date().toISOString(),
  },
  {
    id: "res-2",
    codigo_curto: "BRC-102",
    tipo_servico: "taxi_boat",
    embarcacao_id: "boat-voadeira-2",
    roteiro_id: null,
    prestador_id: "u-cap-2",
    tomador_id: "u-cli-2",
    data_agendada: new Date().toISOString().slice(0, 10),
    horario_agendado: "11:00",
    modalidade_preco: "taxi_boat",
    qtd_passageiros: 2,
    origem_local: "Picinguaba",
    destino_local: "Ilha das Couves",
    valor_bruto: 120,
    taxa_ubt_valor: 21,
    valor_liquido_prestador: 99,
    status: "in_progress",
    payment_status: "paid",
    created_at: new Date().toISOString(),
  },
];

describe("v1.54.0 — Categoria Barcos (Schema Pure-DDL, Regras Náuticas, Admin 5 Rotas sem Equipe, RBAC & Mapa Realtime)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAccessCtxRef.current = {
      user_id: "u-sa",
      email: "fepasantander@gmail.com",
      nome: "Super Admin UBT",
      tipo_pessoa: "PF",
      is_cnpj: false,
      global_role: "super_admin",
      has_admin_access: true,
      has_app_access: true,
      memberships: [],
      establishment_memberships: [],
      pending_unlink_requests: [],
    };
    mockCurrentUserRef.current = { id: "u-sa", role: "super_admin", nome: "Super Admin UBT" };

    mockChannel.mockImplementation(() => {
      const ch: any = {
        on: vi.fn(() => ch),
        subscribe: vi.fn(() => ch),
      };
      return ch;
    });
  });

  it("1. Regras náuticas puras: calculateBarcoBookingPrice (Individual/Grupo/Combo), evaluatePasseioQuorum e formatBoatGpsStatus (>2 min)", () => {
    expect(BOAT_TYPES.map((b) => b.key)).toEqual([
      "lancha",
      "escuna",
      "voadeira",
      "chatinha",
      "flexboat",
      "veleiro_catamara",
      "trainera_bote",
      "outro",
    ]);
    expect(UBATUBA_BOARDING_POINTS.length).toBeGreaterThanOrEqual(8);

    const individual = calculateBarcoBookingPrice({
      mode: "individual",
      passengers: 3,
      precoIndividual: 150,
    });
    expect(individual.totalBruto).toBe(450);
    expect(individual.savingsAmount).toBe(0);

    const combo = calculateBarcoBookingPrice({
      mode: "combo",
      precoIndividual: 150,
      combo: { nome: "Combo Família (4 pessoas)", qtd_passageiros: 4, preco_bruto: 520 },
    });
    expect(combo.totalBruto).toBe(520);
    expect(combo.passengersCount).toBe(4);
    expect(combo.regularIndividualTotal).toBe(600);
    expect(combo.savingsAmount).toBe(80);
    expect(combo.unitAverage).toBe(130);

    const grupo = calculateBarcoBookingPrice({
      mode: "grupo_fechado",
      passengers: 10,
      precoIndividual: 150,
      precoGrupoFechado: 1200,
    });
    expect(grupo.totalBruto).toBe(1200);
    expect(grupo.savingsAmount).toBe(300);

    const quorumWaiting = evaluatePasseioQuorum(2, 4, 12);
    expect(quorumWaiting.quorumMet).toBe(false);
    expect(quorumWaiting.missingForMin).toBe(2);
    expect(quorumWaiting.remainingSeats).toBe(10);
    expect(quorumWaiting.isFull).toBe(false);

    const quorumFull = evaluatePasseioQuorum(12, 4, 12);
    expect(quorumFull.quorumMet).toBe(true);
    expect(quorumFull.remainingSeats).toBe(0);
    expect(quorumFull.isFull).toBe(true);

    const now = Date.now();
    const fresh = formatBoatGpsStatus(new Date(now - 15_000).toISOString(), true, now);
    expect(fresh.isStale).toBe(false);
    expect(fresh.relativeLabel).toContain("há 15s");
    expect(fresh.statusLabel).toBe("GPS ativo");

    const stale = formatBoatGpsStatus(new Date(now - 185_000).toISOString(), true, now);
    expect(stale.isStale).toBe(true);
    expect(stale.relativeLabel).toContain("há 3m");
    expect(stale.statusLabel).toContain("Sinal GPS parado");
  });

  it("2. AdminBarcosDashboardPage: exibe KPIs/modalidades e oculta fatia financeira UBT em modo fail-closed para não-super_admin", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "barco_embarcacoes") return makeTableChain(SAMPLE_BOATS);
      if (table === "barco_roteiros") return makeTableChain(SAMPLE_ROUTES);
      if (table === "barco_reservas") return makeTableChain(SAMPLE_BOOKINGS);
      return makeTableChain([]);
    });

    const operatorCtx = {
      ...mockAccessCtxRef.current,
      email: "operador@ubt.com.br",
      global_role: "operator" as const,
    };

    const { rerender } = render(
      <MemoryRouter>
        <AdminBarcosDashboardPage accessContextOverride={operatorCtx} />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("admin-barcos-kpi-gmv")).toHaveTextContent("R$ 640,00");
    });
    expect(screen.getByTestId("admin-barcos-kpi-kyc-pending")).toHaveTextContent("1");
    expect(screen.getByTestId("admin-barcos-modality-breakdown")).toBeInTheDocument();
    expect(screen.getByTestId("admin-barcos-type-breakdown")).toBeInTheDocument();
    // RBAC FAIL-CLOSED: Operador NÃO vê fatia UBT
    expect(screen.queryByTestId("admin-barcos-ubt-finance-section")).toBeNull();

    // Super Admin VÊ a fatia financeira exclusiva da UBT
    rerender(
      <MemoryRouter>
        <AdminBarcosDashboardPage accessContextOverride={mockAccessCtxRef.current} />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("admin-barcos-ubt-finance-section")).toBeInTheDocument();
    });
    expect(screen.getByTestId("admin-barcos-ubt-fee-total")).toHaveTextContent("R$ 112,00");
  });

  it("3. AdminBarcosEmbarcacoesPage: filtra por tipo, abre dossiê KYC Náutico, aprova e abre modal de edição com SplitBrutoLiquidoInputs", async () => {
    const updateSpy = vi.fn();
    mockFrom.mockImplementation((table: string) => {
      if (table === "barco_embarcacoes") return makeTableChain(SAMPLE_BOATS, { updateSpy });
      if (table === "usuarios") {
        return makeTableChain([
          { id: "u-cap-1", nome: "Cap. João", email: "cap1@ubt.com", telefone: "12999990001" },
          { id: "u-cap-3", nome: "Cap. Pedro", email: "cap3@ubt.com", telefone: "12999990003" },
        ]);
      }
      return makeTableChain([]);
    });

    render(
      <MemoryRouter>
        <AdminBarcosEmbarcacoesPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Caiçara Express 28")).toBeInTheDocument();
      expect(screen.getByText("Maré Mansa")).toBeInTheDocument();
    });

    // Filtro por Chatinha (chip liga/desliga)
    fireEvent.click(screen.getByTestId("admin-barcos-type-chip-chatinha"));
    expect(screen.getByText("Maré Mansa")).toBeInTheDocument();
    expect(screen.queryByText("Caiçara Express 28")).toBeNull();

    // Abre modal KYC Náutico da Maré Mansa e aprova
    fireEvent.click(screen.getByTestId("admin-barco-kyc-btn-boat-chatinha-3"));
    const kycModal = screen.getByTestId("admin-barco-kyc-modal");
    expect(kycModal).toBeInTheDocument();
    expect(within(kycModal).getByText("TIEM-SP-UBT-2026-003")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("admin-barco-kyc-approve-btn"));
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        expect.objectContaining({ kyc_status: "approved" }),
      );
    });

    // Desmarca chip Chatinha (volta a exibir todas) e abre modal de Edição da Caiçara Express (com SplitBrutoLiquidoInputs)
    fireEvent.click(screen.getByTestId("admin-barcos-type-chip-chatinha"));
    fireEvent.click(screen.getByTestId("admin-barco-edit-btn-boat-lancha-1"));
    expect(screen.getByTestId("admin-barco-edit-modal")).toBeInTheDocument();
    expect(screen.getByTestId("admin-barco-tarifa-taxi-bruto")).toBeInTheDocument();
    expect(screen.getByTestId("admin-barco-tarifa-taxi-liquido")).toBeInTheDocument();
    expect(screen.getByTestId("admin-barco-tarifa-encomenda-bruto")).toBeInTheDocument();
    expect(screen.getByTestId("admin-barco-tarifa-encomenda-liquido")).toBeInTheDocument();
  });

  it("4. AdminBarcosRoteirosPage: abre modal de roteiro com SplitBrutoLiquidoInputs (Individual/Grupo/Combo) e adiciona novo combo", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "barco_roteiros") return makeTableChain(SAMPLE_ROUTES);
      if (table === "barco_embarcacoes") return makeTableChain(SAMPLE_BOATS);
      return makeTableChain([]);
    });

    render(
      <MemoryRouter>
        <AdminBarcosRoteirosPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Ilha Anchieta + Praia das Sete Fontes")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("admin-barcos-new-route-btn"));
    expect(screen.getByTestId("admin-barco-route-modal")).toBeInTheDocument();
    expect(screen.getByTestId("admin-barco-route-min-pax")).toBeInTheDocument();
    expect(screen.getByTestId("admin-barco-route-max-pax")).toBeInTheDocument();
    expect(screen.getByTestId("admin-barco-route-indiv-bruto")).toBeInTheDocument();
    expect(screen.getByTestId("admin-barco-route-indiv-liquido")).toBeInTheDocument();
    expect(screen.getByTestId("admin-barco-route-grupo-bruto")).toBeInTheDocument();
    expect(screen.getByTestId("admin-barco-route-grupo-liquido")).toBeInTheDocument();

    expect(screen.getByTestId("admin-barco-route-combo-row-0")).toBeInTheDocument();
    expect(screen.queryByTestId("admin-barco-route-combo-row-1")).toBeNull();
    fireEvent.click(screen.getByTestId("admin-barco-route-add-combo-btn"));
    expect(screen.getByTestId("admin-barco-route-combo-row-1")).toBeInTheDocument();
  });

  it("5. AdminBarcosMapaPage: assina Realtime em barco_embarcacoes e barco_reservas e destaca sinal GPS parado (>2 min)", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "barco_embarcacoes") return makeTableChain(SAMPLE_BOATS);
      if (table === "barco_reservas") return makeTableChain(SAMPLE_BOOKINGS);
      if (table === "usuarios") {
        return makeTableChain([
          { id: "u-cap-1", nome: "Cap. João", email: "cap1@ubt.com" },
          { id: "u-cap-2", nome: "Cap. Marcos", email: "cap2@ubt.com" },
        ]);
      }
      return makeTableChain([]);
    });

    render(
      <MemoryRouter>
        <AdminBarcosMapaPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("admin-barcos-mapa-live-badge")).toBeInTheDocument();
    });

    expect(mockChannel).toHaveBeenCalledWith("admin-barcos-mapa-embarcacoes");
    expect(mockChannel).toHaveBeenCalledWith("admin-barcos-mapa-reservas");

    // Seleciona pin da Flecha das Couves (GPS há 4 minutos -> >2 min stale)
    fireEvent.click(screen.getByTestId("admin-barco-map-pin-boat-voadeira-2"));
    await waitFor(() => {
      expect(screen.getByTestId("admin-barco-selected-drawer")).toBeInTheDocument();
    });
    expect(screen.getByTestId("admin-barco-drawer-gps-age")).toBeInTheDocument();
    expect(screen.getByTestId("admin-barco-gps-stale-badge")).toHaveTextContent(
      /Sinal GPS parado/i,
    );
  });

  it("6. Arquitetura & Higiene v1.54.0: Barcos tem 5 rotas exatas SEM Equipe, migration 100% DDL pura, seed HML fail-closed e SW v92", () => {
    // 5 sub-rotas exatas e ZERO Equipe / colaboradores
    expect(BARCOS_NAV_ITEMS.map((i) => i.path)).toEqual([
      "/admin/barcos",
      "/admin/barcos/embarcacoes",
      "/admin/barcos/roteiros",
      "/admin/barcos/reservas",
      "/admin/barcos/mapa-operacional",
    ]);
    expect(BARCOS_NAV_ITEMS.some((i) => /equipe|colaborador/i.test(i.label + i.path))).toBe(false);

    // RBAC fail-closed para rota inexistente de equipe
    const adminCtx = {
      ...mockAccessCtxRef.current,
      email: "admin@ubt.com.br",
      global_role: "admin" as const,
    };
    expect(canSeeAdminGroup(adminCtx, "barcos")).toBe(true);
    expect(canSeeAdminItem(adminCtx, "/admin/barcos")).toBe(true);
    expect(canSeeAdminItem(adminCtx, "/admin/barcos/mapa-operacional")).toBe(true);
    expect(canSeeAdminItem(adminCtx, "/admin/barcos/colaboradores")).toBe(false);

    // Sidebar renderiza Barcos entre Arte & Cultura e Carros e sem Equipe ao expandir
    mockFrom.mockImplementation(() => makeTableChain([]));
    render(
      <MemoryRouter initialEntries={["/admin/barcos"]}>
        <AdminLayout>
          <div>Barcos</div>
        </AdminLayout>
      </MemoryRouter>,
    );
    const barcosGroupBtn = screen
      .getByTestId("admin-nav-group-barcos")
      .querySelector("button") as HTMLButtonElement;
    fireEvent.click(barcosGroupBtn);
    expect(screen.getByText("Embarcações / Frota")).toBeInTheDocument();
    expect(screen.getByText("Mapa Operacional")).toBeInTheDocument();
    expect(screen.getByTestId("admin-nav-group-barcos").textContent).not.toMatch(/Equipe/i);

    // Migration 100% DDL pura (zero INSERT INTO / seeds)
    const migrationPath = path.resolve(
      process.cwd(),
      "supabase/migrations/20261220010000_barcos_category_schema_rls_realtime.sql",
    );
    const migrationSql = fs.readFileSync(migrationPath, "utf8");
    expect(migrationSql).not.toMatch(/\bINSERT\s+INTO\b/i);
    expect(migrationSql).toContain("CREATE TABLE IF NOT EXISTS public.barco_embarcacoes");
    expect(migrationSql).toContain("CREATE TABLE IF NOT EXISTS public.barco_roteiros");
    expect(migrationSql).toContain("CREATE TABLE IF NOT EXISTS public.barco_reservas");
    expect(migrationSql).toContain("supabase_realtime");

    // Seed HML possui trava fail-closed contra Produção
    const seedPath = path.resolve(process.cwd(), "scripts/hml/seed-hml-barcos.mjs");
    const seedSrc = fs.readFileSync(seedPath, "utf8");
    expect(seedSrc).toContain("bfqidoduceusbqlnrsol");
    expect(seedSrc).toContain("xqujubbqcfqxkfczbidq");
    expect(seedSrc).toContain("process.exit(1)");

    // Zero window.alert / window.confirm / .from(...).catch( nas 5 páginas novas
    for (const rel of [
      "src/pages/admin/AdminBarcosDashboardPage.tsx",
      "src/pages/admin/AdminBarcosEmbarcacoesPage.tsx",
      "src/pages/admin/AdminBarcosRoteirosPage.tsx",
      "src/pages/admin/AdminBarcosReservasPage.tsx",
      "src/pages/admin/AdminBarcosMapaPage.tsx",
    ]) {
      const src = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
      expect(src).not.toMatch(/\bwindow\.(alert|confirm)\s*\(/);
      expect(src).not.toMatch(/\.from\([^)]*\)\s*\.catch\s*\(/);
      expect(src).not.toMatch(/\.rpc\([^)]*\)\s*\.catch\s*\(/);
    }

    // Service Worker v92
    const swSrc = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf8");
    expect(swSrc).toContain("ubt-v100-prod-20261222");
  });
});
