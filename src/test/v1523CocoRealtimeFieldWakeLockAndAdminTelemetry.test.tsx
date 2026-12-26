import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const mockReverseGeocode = vi.fn().mockResolvedValue("Av. Iperoig, 100 - Centro, Ubatuba - SP");

vi.mock("@/lib/geoService", () => ({
  reverseGeocode: (...args: unknown[]) => mockReverseGeocode(...args),
}));

const realtimeHandlers: Record<string, Array<() => void>> = {};
let mockCaminhoesData: any[] = [];
let mockPontosData: any[] = [];
let mockColaboradoresData: any[] = [];
const mockTruckUpdate = vi.fn().mockReturnValue({
  eq: () => Promise.resolve({ error: null }),
});

function buildTableChain(table: string) {
  const resolveData = () => {
    if (table === "coco_caminhoes") return mockCaminhoesData;
    if (table === "coco_pontos") return mockPontosData;
    if (table === "coco_colaboradores") return mockColaboradoresData;
    if (table === "coco_agenda_bairros") return [];
    if (table === "coco_opcoes_coleta") return [];
    return [];
  };
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    order: () => chain,
    update: (...args: unknown[]) => mockTruckUpdate(...args),
    maybeSingle: () =>
      Promise.resolve({
        data:
          table === "coco_colaboradores"
            ? mockColaboradoresData[0] ?? null
            : table === "coco_config"
              ? { vanity_slug: "cocoecia" }
              : null,
        error: null,
      }),
    then: (resolve: (val: any) => void) => resolve({ data: resolveData(), error: null }),
  };
  return chain;
}

const mockChannel = vi.fn((name: string) => {
  const ch: any = {
    name,
    on: (_event: string, filter: any, cb: () => void) => {
      const tbl = String(filter?.table || name);
      if (!realtimeHandlers[tbl]) realtimeHandlers[tbl] = [];
      realtimeHandlers[tbl].push(cb);
      return ch;
    },
    subscribe: () => ch,
  };
  return ch;
});

const mockRemoveChannel = vi.fn();

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (table: string) => buildTableChain(table),
    rpc: vi.fn().mockResolvedValue({ data: { inferred_count: 0 }, error: null }),
    channel: (name: string) => mockChannel(name),
    removeChannel: (ch: unknown) => mockRemoveChannel(ch),
  },
}));

vi.mock("@/components/UBTMap", () => ({
  default: ({ children }: any) => <div data-testid="mock-ubt-map">{children}</div>,
  MapFlyTo: () => null,
  UBATUBA_CENTER: { lat: -23.4332, lng: -45.0834 },
  isValidLatLng: (lat: number, lng: number) =>
    Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0),
}));

vi.mock("@vis.gl/react-google-maps", () => ({
  AdvancedMarker: ({ children, onClick }: any) => (
    <div data-testid="mock-advanced-marker" onClick={onClick}>
      {children}
    </div>
  ),
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "user-jose-coleta",
    email: "coco.coleta@ubt.com.br",
    nome: "Jose Coleta",
    role: "usuario",
    isLoading: false,
  }),
}));

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({
    context: {
      global_role: "usuario",
      association_memberships: [
        { categoria: "coleta_seletiva", role: "prestador", is_active: true },
      ],
    },
    loading: false,
  }),
}));

vi.mock("@/hooks/useAssociationPermissions", () => ({
  useAssociationPermissions: () => ({
    effectiveRole: "super_admin",
    canEditFinancialOrPix: true,
  }),
}));

vi.mock("@/components/hml/HmlHeaderAvatarButton", () => ({
  HmlHeaderAvatarButton: () => null,
}));

vi.mock("@/services/AnalyticsService", () => ({
  trackEvent: vi.fn(),
}));

vi.mock("@/services/LoggingService", () => ({
  logSystem: vi.fn(),
}));

import { useGeolocation } from "@/hooks/useGeolocation";
import CocoOnlinePage from "@/pages/CocoOnlinePage";
import AdminCocoMapa from "@/pages/admin/AdminCocoMapa";
import AdminCocoPage from "@/pages/admin/AdminCocoPage";
import { FEEDBACK_APP_VERSION, FEEDBACK_SW_VERSION } from "@/lib/feedbackContextTracker";

function GeoHarness({ watch, skipReverseGeocode }: { watch: boolean; skipReverseGeocode: boolean }) {
  const geo = useGeolocation({ watch, skipReverseGeocode });
  return (
    <div>
      <span data-testid="geo-coords">
        {geo.coords ? `${geo.coords.lat.toFixed(4)},${geo.coords.lng.toFixed(4)}` : "none"}
      </span>
      <span data-testid="geo-accuracy">{geo.accuracy ?? "none"}</span>
      <span data-testid="geo-ts">{geo.timestamp ?? "none"}</span>
    </div>
  );
}

describe("v1.52.3 — Côco & Cia Real-Time Field WakeLock, No-Flood GPS & Admin Telemetry", () => {
  let watchCallback: ((pos: any) => void) | null = null;
  let mockRelease: ReturnType<typeof vi.fn>;
  let mockWakeLockRequest: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    mockReverseGeocode.mockResolvedValue("Av. Iperoig, 100 - Centro, Ubatuba - SP");
    mockTruckUpdate.mockReturnValue({
      eq: () => Promise.resolve({ error: null }),
    });
    for (const k of Object.keys(realtimeHandlers)) {
      delete realtimeHandlers[k];
    }
    localStorage.clear();
    watchCallback = null;

    const fakeGeo = {
      getCurrentPosition: vi.fn((success: any) => {
        success({
          coords: { latitude: -23.431, longitude: -45.081, accuracy: 12 },
          timestamp: 1734440000000,
        });
      }),
      watchPosition: vi.fn((success: any) => {
        watchCallback = success;
        return 42;
      }),
      clearWatch: vi.fn(),
    };
    Object.defineProperty(navigator, "geolocation", {
      value: fakeGeo,
      configurable: true,
    });

    mockRelease = vi.fn().mockResolvedValue(undefined);
    mockWakeLockRequest = vi.fn().mockResolvedValue({
      released: false,
      release: mockRelease,
      addEventListener: vi.fn(),
    });
    Object.defineProperty(navigator, "wakeLock", {
      value: { request: mockWakeLockRequest },
      configurable: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("1. useGeolocation({ watch: true, skipReverseGeocode: true }) atualiza coords/accuracy/timestamp sem chamar reverseGeocode", async () => {
    render(<GeoHarness watch={true} skipReverseGeocode={true} />);

    await waitFor(() => {
      expect(screen.getByTestId("geo-coords")).toHaveTextContent("-23.4310,-45.0810");
    });
    expect(screen.getByTestId("geo-accuracy")).toHaveTextContent("12");
    expect(screen.getByTestId("geo-ts")).toHaveTextContent("1734440000000");

    // Simula 3 pings de deslocamento em rota
    act(() => {
      watchCallback?.({
        coords: { latitude: -23.4325, longitude: -45.0822, accuracy: 9 },
        timestamp: 1734440010000,
      });
      watchCallback?.({
        coords: { latitude: -23.434, longitude: -45.0835, accuracy: 8 },
        timestamp: 1734440020000,
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId("geo-coords")).toHaveTextContent("-23.4340,-45.0835");
    });
    expect(screen.getByTestId("geo-accuracy")).toHaveTextContent("8");
    expect(mockReverseGeocode).not.toHaveBeenCalled();
  });

  it("2. CocoOnlinePage ativa/libera Screen Wake Lock ao ligar/desligar e exibe telemetria + aviso de tela aberta", async () => {
    mockColaboradoresData = [
      {
        id: "colab-1",
        user_id: "user-jose-coleta",
        nome: "Jose Coleta",
        perfil: "prestador",
        is_ativo: true,
        status_aprovacao: "aprovado",
      },
    ];
    mockCaminhoesData = [
      {
        id: "truck-1",
        plate: "COCO-001",
        apelido: "Caminhão Côco & Cia 01",
        prestador_id: "user-jose-coleta",
        colaboradores_ids: ["colab-1"],
        areas_atendidas: ["Centro", "Itaguá"],
        status_aprovacao: "approved",
        is_online: false,
        lat: -23.433,
        lng: -45.083,
        collections_today: 0,
        total_collections: 0,
      },
    ];
    mockPontosData = [];

    render(
      <MemoryRouter>
        <CocoOnlinePage />
      </MemoryRouter>,
    );

    const toggleBtn = await screen.findByRole("button", { name: /OFFLINE/i });
    expect(mockWakeLockRequest).not.toHaveBeenCalled();

    // Liga o caminhão -> solicita wakeLock("screen") e exibe aviso operacional
    fireEvent.click(toggleBtn);

    await waitFor(() => {
      expect(mockWakeLockRequest).toHaveBeenCalledWith("screen");
      expect(screen.getByTestId("coco-wakelock-badge")).toHaveTextContent("Tela mantida acesa");
      expect(screen.getByTestId("coco-keep-screen-open-notice")).toHaveTextContent(
        "Mantenha esta tela aberta no painel do caminhão para o mapa atualizar o trajeto em tempo real.",
      );
      expect(screen.getByTestId("coco-gps-last-send-status")).toHaveTextContent("GPS ativo");
    });
    expect(mockReverseGeocode).not.toHaveBeenCalled();

    // Desliga o caminhão -> libera Wake Lock
    const onlineBtn = screen.getByRole("button", { name: /ONLINE/i });
    fireEvent.click(onlineBtn);

    await waitFor(() => {
      expect(mockRelease).toHaveBeenCalled();
    });
  });

  it("3. AdminCocoMapa exibe Último sinal GPS, alerta de sinal parado (>2 min), sincroniza selectedCaminhao no Realtime e diferencia inferidos/nao_coletado", async () => {
    const now = Date.now();
    const staleIso = new Date(now - 180_000).toISOString(); // 3 min atrás (> 2 min)
    const freshIso = new Date(now - 5_000).toISOString(); // 5s atrás
    const todayIso = new Date(now).toISOString();

    mockCaminhoesData = [
      {
        id: "truck-1",
        plate: "COCO-001",
        apelido: "Caminhão 01",
        is_online: true,
        lat: -23.4332,
        lng: -45.0834,
        areas_atendidas: ["Centro"],
        updated_at: staleIso,
      },
    ];
    mockPontosData = [
      {
        id: "p-aguardando",
        address: "Rua Guarani, 100",
        material: "plastico",
        status: "aguardando",
        lat: -23.4342,
        lng: -45.0834,
        created_at: todayIso,
      },
      {
        id: "p-inferido",
        address: "Av. Iperoig, 250",
        material: "papel",
        status: "coletado",
        coleta_inferida: true,
        coleta_inferida_at: todayIso,
        coleta_inferida_distancia_m: 34,
        lat: -23.435,
        lng: -45.084,
        created_at: todayIso,
      },
      {
        id: "p-nao-coletado",
        address: "Rua Conceição, 50",
        material: "vidro",
        status: "nao_coletado",
        nao_houve_coleta: true,
        lat: -23.436,
        lng: -45.085,
        created_at: todayIso,
      },
    ];

    render(<AdminCocoMapa />);

    // Abre detalhe do caminhão pela lista da frota
    const fleetBtn = await screen.findByTestId("mapa-fleet-row-truck-1");
    fireEvent.click(fleetBtn);

    await waitFor(() => {
      expect(screen.getByTestId("mapa-truck-last-gps")).toHaveTextContent("Último sinal GPS:");
      expect(screen.getByTestId("mapa-truck-gps-stale-badge")).toHaveTextContent(
        "Sinal GPS parado (>2 min)",
      );
      expect(screen.getByTestId("mapa-truck-nearest-point")).toHaveTextContent(
        "Próximo ponto aguardando:",
      );
    });

    // Verifica distinção visual de pins & badges (inferido e não coletado)
    expect(screen.getByTestId("mapa-pin-nao-coletado-p-nao-coletado")).toBeInTheDocument();
    expect(screen.getByTestId("mapa-pin-inferido-p-inferido")).toBeInTheDocument();
    expect(screen.getByTestId("mapa-ponto-row-p-nao-coletado")).toHaveTextContent("NÃO HOUVE COLETA");
    expect(screen.getByTestId("mapa-ponto-row-p-inferido")).toHaveTextContent("Coletado (GPS · 34m)");

    // Filtro toggle rápido: desliga 'Não coletado' e confirma ocultação
    fireEvent.click(screen.getByTestId("mapa-filter-nao-coletado"));
    expect(screen.queryByTestId("mapa-ponto-row-p-nao-coletado")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("mapa-filter-nao-coletado"));
    expect(screen.getByTestId("mapa-ponto-row-p-nao-coletado")).toBeInTheDocument();

    // Dispara evento Realtime de coco_caminhoes com sinal novo -> selectedCaminhao sincroniza e alerta some!
    mockCaminhoesData = [
      {
        ...mockCaminhoesData[0],
        lat: -23.434,
        lng: -45.0834,
        updated_at: freshIso,
      },
    ];
    await act(async () => {
      for (const cb of realtimeHandlers["coco_caminhoes"] || []) {
        cb();
      }
    });

    await waitFor(() => {
      expect(screen.queryByTestId("mapa-truck-gps-stale-badge")).not.toBeInTheDocument();
      expect(screen.getByTestId("mapa-selected-detail-card")).toHaveTextContent("-23.43400");
    });
  });

  it("4. AdminCocoPage assina Realtime em coco_caminhoes/coco_pontos e rotula nao_coletado em vermelho (nunca Aguardando)", async () => {
    const todayIso = new Date().toISOString();
    mockCaminhoesData = [
      {
        id: "truck-1",
        plate: "COCO-001",
        apelido: "Caminhão 01",
        status_aprovacao: "approved",
        is_online: true,
        areas_atendidas: ["Centro"],
        total_collections: 5,
      },
    ];
    mockPontosData = [
      {
        id: "p-nc",
        address: "Rua das Flores, 99",
        material: "plastico",
        status: "nao_coletado",
        nao_houve_coleta: true,
        created_at: todayIso,
      },
      {
        id: "p-gps",
        address: "Av. Guarani, 20",
        material: "papel",
        status: "coletado",
        coleta_inferida: true,
        coleta_inferida_distancia_m: 28,
        created_at: todayIso,
      },
    ];

    render(
      <MemoryRouter>
        <AdminCocoPage />
      </MemoryRouter>,
    );

    const ncBadge = await screen.findByTestId("admin-coco-ponto-badge-p-nc");
    expect(ncBadge).toHaveTextContent("Não coletado (pós-18h)");
    expect(ncBadge).not.toHaveTextContent("Aguardando");
    expect(ncBadge.className).toContain("red-");

    const gpsBadge = screen.getByTestId("admin-coco-ponto-badge-p-gps");
    expect(gpsBadge).toHaveTextContent("Coletado (GPS) · 28m");

    expect(screen.getByTestId("admin-coco-realtime-badge")).toHaveTextContent("Ao vivo");
    expect(realtimeHandlers["coco_caminhoes"]?.length).toBeGreaterThanOrEqual(1);
    expect(realtimeHandlers["coco_pontos"]?.length).toBeGreaterThanOrEqual(1);
  });

  it("5. Contratos estáticos: SW v88, v1.52.3, zero window.alert/confirm e zero .from/.rpc().catch()", () => {
    const swSrc = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf8");
    const htmlSrc = fs.readFileSync(path.resolve(process.cwd(), "index.html"), "utf8");
    expect(swSrc).toContain("ubt-v105-prod-20261222");
    expect(htmlSrc).toContain("/sw.js?v=20261222_v105");
    expect(FEEDBACK_APP_VERSION).toBe("v1.59.0");
    expect(FEEDBACK_SW_VERSION).toBe("v105");

    for (const rel of [
      "src/hooks/useGeolocation.ts",
      "src/pages/CocoOnlinePage.tsx",
      "src/pages/admin/AdminCocoMapa.tsx",
      "src/pages/admin/AdminCocoPage.tsx",
    ]) {
      const src = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
      expect(src).not.toMatch(/window\.(alert|confirm)\(/);
      expect(src).not.toMatch(/\.(rpc|from)\([^)]*\)\.catch\(/);
    }
  });
});
