import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

import {
  sortCocoPointsByTruckProximity,
  extractNormalizedStreetName,
} from "@/lib/cocoGpsInference";
import { getSaoPauloWeekdayName } from "@/lib/cocoAgendaMatcher";
import { FEEDBACK_APP_VERSION, FEEDBACK_SW_VERSION } from "@/lib/feedbackContextTracker";

const mocks = vi.hoisted(() => ({
  geoCoords: { lat: -23.433, lng: -45.083 } as { lat: number; lng: number } | null,
  pontos: [] as any[],
  caminhoes: [] as any[],
  agenda: [] as any[],
  updatePayloads: [] as Array<{ table: string; payload: any; id?: string }>,
  realtimeHandlers: {} as Record<string, Array<() => void>>,
}));

function makeChain(table: string) {
  const resolveRows = () => {
    if (table === "coco_pontos") return mocks.pontos;
    if (table === "coco_caminhoes") return mocks.caminhoes;
    if (table === "coco_agenda_bairros") return mocks.agenda;
    if (table === "coco_colaboradores") {
      return [
        {
          id: "colab-1",
          user_id: "user-jose",
          nome: "Jose Coleta",
          perfil: "prestador",
          is_ativo: true,
          status_aprovacao: "aprovado",
        },
      ];
    }
    return [];
  };
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    order: () => chain,
    update: (payload: any) => ({
      eq: (_col: string, idVal: string) => {
        mocks.updatePayloads.push({ table, payload, id: idVal });
        return Promise.resolve({ error: null });
      },
    }),
    maybeSingle: () =>
      Promise.resolve({
        data:
          table === "coco_colaboradores"
            ? {
                id: "colab-1",
                user_id: "user-jose",
                nome: "Jose Coleta",
                perfil: "prestador",
                is_ativo: true,
                status_aprovacao: "aprovado",
              }
            : table === "coco_config"
              ? { vanity_slug: "cocoecia" }
              : null,
        error: null,
      }),
    then: (resolve: (v: any) => void) => resolve({ data: resolveRows(), error: null }),
  };
  return chain;
}

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (table: string) => makeChain(table),
    rpc: vi.fn().mockResolvedValue({ data: { inferred_count: 0 }, error: null }),
    channel: (name: string) => {
      const ch: any = {
        on: (_ev: string, filter: any, cb: () => void) => {
          const tbl = String(filter?.table || name);
          if (!mocks.realtimeHandlers[tbl]) mocks.realtimeHandlers[tbl] = [];
          mocks.realtimeHandlers[tbl].push(cb);
          return ch;
        },
        subscribe: () => ch,
      };
      return ch;
    },
    removeChannel: vi.fn(),
  },
}));

vi.mock("@/hooks/useGeolocation", () => ({
  useGeolocation: () => ({
    coords: mocks.geoCoords,
    accuracy: 10,
    timestamp: Date.now(),
    address: "",
    loading: false,
    error: null,
    refresh: vi.fn(),
  }),
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "user-jose",
    email: "coco.coleta@ubt.com.br",
    name: "Jose Coleta",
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

vi.mock("@/components/UBTMap", () => ({
  default: ({ children }: any) => <div data-testid="mock-ubt-map">{children}</div>,
  MapFlyTo: () => null,
  UBATUBA_CENTER: { lat: -23.4332, lng: -45.0834 },
  isValidLatLng: (lat: number, lng: number) =>
    Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0),
}));

vi.mock("@vis.gl/react-google-maps", () => ({
  AdvancedMarker: ({ children, onClick }: any) => (
    <div onClick={onClick}>{children}</div>
  ),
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

import CocoOnlinePage from "@/pages/CocoOnlinePage";
import AdminCocoPage from "@/pages/admin/AdminCocoPage";
import AdminCocoMapa from "@/pages/admin/AdminCocoMapa";

describe("v1.52.4 — Côco & Cia 3 Abas Operacionais, Reordenação GPS c/ Histerese & Baixa Manual vs GPS", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mocks.updatePayloads = [];
    for (const k of Object.keys(mocks.realtimeHandlers)) {
      delete mocks.realtimeHandlers[k];
    }
    mocks.geoCoords = { lat: -23.433, lng: -45.083 };

    const todayIso = new Date().toISOString();
    const todayWeekday = getSaoPauloWeekdayName();

    mocks.caminhoes = [
      {
        id: "truck-1",
        plate: "COCO-001",
        apelido: "Caminhão 01",
        prestador_id: "user-jose",
        colaboradores_ids: ["colab-1"],
        areas_atendidas: ["Centro", "Itaguá"],
        status_aprovacao: "approved",
        is_online: true,
        lat: -23.433,
        lng: -45.083,
        collections_today: 1,
        total_collections: 10,
        updated_at: todayIso,
      },
    ];
    mocks.pontos = [
      {
        id: "pt-near",
        lat: -23.4332,
        lng: -45.0831,
        address: "Rua Guarani, 120 - Centro",
        material: "plastico",
        status: "aguardando",
        created_at: todayIso,
        coleta_inferida: false,
        nao_houve_coleta: false,
      },
      {
        id: "pt-far",
        lat: -23.452,
        lng: -45.065,
        address: "Av. Leovigildo Dias Vieira, 800 - Itaguá",
        material: "vidro",
        status: "nao_coletado",
        created_at: todayIso,
        coleta_inferida: false,
        nao_houve_coleta: true,
      },
      {
        id: "pt-gps-done",
        lat: -23.434,
        lng: -45.0835,
        address: "Rua Conceição, 40 - Centro",
        material: "papel",
        status: "coletado",
        created_at: todayIso,
        coletado_at: todayIso,
        coleta_inferida: true,
        coleta_inferida_at: todayIso,
        coleta_inferida_distancia_m: 32,
        nao_houve_coleta: false,
      },
    ];
    mocks.agenda = [
      {
        id: "ag-centro",
        bairro_nome: "Centro",
        dia_semana: todayWeekday,
        horario_inicio: "08:00",
        horario_fim: "12:00",
        turno: "manha",
        modalidade: "porta_a_porta",
        frequencia: "semanal",
        is_active: true,
        ativo: true,
        versao_controle: "07.2025",
        ordem_rota: 1,
      },
      {
        id: "ag-itagua",
        bairro_nome: "Itaguá",
        dia_semana: todayWeekday,
        horario_inicio: "13:00",
        horario_fim: "17:00",
        turno: "tarde",
        modalidade: "porta_a_porta",
        frequencia: "semanal",
        is_active: true,
        ativo: true,
        versao_controle: "07.2025",
        ordem_rota: 2,
      },
    ];
  });

  it("1. sortCocoPointsByTruckProximity prioriza mesma rua (<=300m) e aplica histerese anti-pulo (>=25m)", () => {
    expect(extractNormalizedStreetName("Rua Guarani, 120 - Centro")).toBe("rua guarani");

    const pts = [
      { id: "p-outra-rua-perto", lat: -23.4335, lng: -45.083, address: "Av. Iperoig, 50 - Centro" },
      { id: "p-guarani-1", lat: -23.4332, lng: -45.083, address: "Rua Guarani, 100 - Centro" },
      { id: "p-guarani-2", lat: -23.4345, lng: -45.083, address: "Rua Guarani, 280 - Centro" },
    ];

    // Caminhão está na Rua Guarani (~22m de p-guarani-1): ambos da Rua Guarani sobem antes da Av. Iperoig!
    const initial = sortCocoPointsByTruckProximity({
      points: pts,
      truckLocation: { lat: -23.433, lng: -45.083 },
    });
    expect(initial.map((e) => e.point.id)).toEqual([
      "p-guarani-1",
      "p-guarani-2",
      "p-outra-rua-perto",
    ]);
    expect(initial[0].sameStreetPriority).toBe(true);
    expect(initial[1].sameStreetPriority).toBe(true);
    expect(initial[2].sameStreetPriority).toBe(false);

    // Teste de histerese anti-pulo: 2 pontos na mesma rua com diferença < 25m (ruído GPS) NÃO trocam de lugar!
    const pair = [
      { id: "a", lat: -23.4335, lng: -45.083, address: "Rua A, 10" }, // ~55m
      { id: "b", lat: -23.4334, lng: -45.083, address: "Rua A, 20" }, // ~44m (apenas 11m mais perto -> < 25m)
    ];
    const stable = sortCocoPointsByTruckProximity({
      points: pair,
      truckLocation: { lat: -23.433, lng: -45.083 },
      previousOrderIds: ["a", "b"],
      hysteresisM: 25,
    });
    expect(stable.map((e) => e.point.id)).toEqual(["a", "b"]);

    // Quando b fica >= 25m mais próximo (ex.: caminhão avançou), aí SIM reordena!
    const reordered = sortCocoPointsByTruckProximity({
      points: [
        { id: "a", lat: -23.4342, lng: -45.083, address: "Rua A, 10" }, // ~133m
        { id: "b", lat: -23.4332, lng: -45.083, address: "Rua A, 20" }, // ~22m (111m mais perto)
      ],
      truckLocation: { lat: -23.433, lng: -45.083 },
      previousOrderIds: ["a", "b"],
      hysteresisM: 25,
    });
    expect(reordered.map((e) => e.point.id)).toEqual(["b", "a"]);
  });

  it("2. CocoOnlinePage renderiza 3 abas com contadores, confirma coleta manual (coleta_inferida=false) e diferencia Manual vs GPS na aba Coletados", async () => {
    render(
      <MemoryRouter>
        <CocoOnlinePage />
      </MemoryRouter>,
    );

    // Contadores iniciais: 2 em Coletar, 1 em Coletados, 2 em Rota do dia
    await waitFor(() => {
      expect(screen.getByTestId("coco-tab-count-coletar")).toHaveTextContent("2");
      expect(screen.getByTestId("coco-tab-count-coletados")).toHaveTextContent("1");
      expect(screen.getByTestId("coco-tab-count-rota")).toHaveTextContent("2");
    });

    // Badge Próximo no ponto perto e Não recolhido no ponto nao_coletado
    expect(screen.getByTestId("coco-nearby-badge-pt-near")).toHaveTextContent("Próximo");
    expect(screen.getByTestId("coco-not-collected-alert-pt-far")).toHaveTextContent("Não recolhido");

    // Clica em "Confirmar coleta" no ponto não recolhido (pt-far)
    const confirmBtn = screen.getByTestId("coco-manual-confirm-btn-pt-far");
    expect(confirmBtn).toHaveTextContent("Confirmar coleta");
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      const upd = mocks.updatePayloads.find(
        (u) => u.table === "coco_pontos" && u.id === "pt-far",
      );
      expect(upd).toBeTruthy();
      expect(upd?.payload.status).toBe("coletado");
      expect(upd?.payload.coleta_inferida).toBe(false);
      expect(upd?.payload.caminhao_id).toBe("truck-1");
      expect(upd?.payload.coletado_at).toBeTruthy();
    });

    // Sai imediatamente da aba Coletar e atualiza contadores (1 para coletar, 2 coletados)
    await waitFor(() => {
      expect(screen.getByTestId("coco-tab-count-coletar")).toHaveTextContent("1");
      expect(screen.getByTestId("coco-tab-count-coletados")).toHaveTextContent("2");
    });

    // Abre aba Coletados -> vê resumo "1 por GPS · 1 manuais" e distinção visual nítida
    fireEvent.click(screen.getByTestId("coco-tab-coletados"));
    await waitFor(() => {
      expect(screen.getByTestId("coco-coletados-audit-summary")).toHaveTextContent(
        "1 por GPS · 1 manuais",
      );
      expect(screen.getByTestId("coco-manual-badge-pt-far")).toHaveTextContent("Coleta Manual");
      expect(screen.getByTestId("coco-inferred-badge-pt-gps-done")).toHaveTextContent(
        "Automático (GPS)",
      );
    });
  });

  it("3. Transição automática via Realtime GPS (Coletar -> Coletados) mantém badge Automático (GPS)", async () => {
    render(
      <MemoryRouter>
        <CocoOnlinePage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("coco-tab-count-coletar")).toHaveTextContent("2");
    });

    // Simula backend marcando pt-near como coletado via inferência GPS e disparando Realtime
    const nowIso = new Date().toISOString();
    mocks.pontos = mocks.pontos.map((p) =>
      p.id === "pt-near"
        ? {
            ...p,
            status: "coletado",
            coleta_inferida: true,
            coleta_inferida_at: nowIso,
            coleta_inferida_distancia_m: 19,
            coletado_at: nowIso,
          }
        : p,
    );

    await act(async () => {
      for (const cb of mocks.realtimeHandlers["coco_pontos"] || []) {
        cb();
      }
    });

    await waitFor(() => {
      expect(screen.getByTestId("coco-tab-count-coletar")).toHaveTextContent("1");
      expect(screen.getByTestId("coco-tab-count-coletados")).toHaveTextContent("2");
    });

    fireEvent.click(screen.getByTestId("coco-tab-coletados"));
    await waitFor(() => {
      expect(screen.getByTestId("coco-inferred-badge-pt-near")).toHaveTextContent(
        "Automático (GPS)",
      );
      expect(screen.getByTestId("coco-inferred-badge-pt-near")).toHaveTextContent("19m");
    });
  });

  it("4. Aba Rota do dia exibe bairros oficiais 07.2025 com progresso ao vivo e filtra a aba Coletar ao tocar", async () => {
    render(
      <MemoryRouter>
        <CocoOnlinePage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("coco-tab-count-rota")).toHaveTextContent("2");
    });

    // v1.55.1: Tipografia limpa font-sans nas 3 abas + CTA Confirmar coleta (sem Syne esticada)
    for (const tabId of ["coco-tab-coletar", "coco-tab-coletados", "coco-tab-rota"]) {
      const tabEl = screen.getByTestId(tabId);
      expect(tabEl.className).toContain("font-sans");
      expect(tabEl.className).toContain("font-semibold");
      expect(tabEl.className).toContain("text-[11px]");
      expect(tabEl.style.fontFamily).not.toContain("Syne");
    }
    const confirmCta = screen.getByTestId("coco-manual-confirm-btn-pt-near");
    expect(confirmCta.className).toContain("font-sans");
    expect(confirmCta.className).toContain("font-semibold");
    expect(confirmCta.className).toContain("text-sm");
    expect(confirmCta.style.fontFamily).not.toContain("Syne");

    fireEvent.click(screen.getByTestId("coco-tab-rota"));

    await waitFor(() => {
      expect(screen.getByTestId("coco-rota-progress-ag-centro")).toHaveTextContent("1 para coletar");
      expect(screen.getByTestId("coco-rota-progress-ag-centro")).toHaveTextContent("1 coletados");
      expect(screen.getByTestId("coco-rota-progress-ag-itagua")).toHaveTextContent("1 para coletar");
    });

    // Toca em Itaguá -> volta para aba Coletar filtrando apenas Itaguá
    fireEvent.click(screen.getByTestId("coco-rota-bairro-btn-ag-itagua"));

    await waitFor(() => {
      expect(screen.getByTestId("coco-active-bairro-filter")).toHaveTextContent("Itaguá");
      expect(screen.getByTestId("coco-ponto-card-pt-far")).toBeInTheDocument();
      expect(screen.queryByTestId("coco-ponto-card-pt-near")).toBeNull();
    });

    // Limpar filtro mostra todos novamente
    fireEvent.click(screen.getByTestId("coco-clear-bairro-filter-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("coco-ponto-card-pt-near")).toBeInTheDocument();
      expect(screen.getByTestId("coco-ponto-card-pt-far")).toBeInTheDocument();
    });
  });

  it("5. AdminCocoPage e AdminCocoMapa diferenciam nitidamente Manual (âmbar) vs Coletado (GPS) (esmeralda) + SW v89", async () => {
    const nowIso = new Date().toISOString();
    mocks.pontos = [
      {
        id: "pt-manual-adm",
        lat: -23.433,
        lng: -45.083,
        address: "Rua Manual, 10 - Centro",
        material: "plastico",
        status: "coletado",
        coleta_inferida: false,
        coletado_at: nowIso,
        created_at: nowIso,
      },
      {
        id: "pt-gps-adm",
        lat: -23.434,
        lng: -45.084,
        address: "Rua GPS, 20 - Centro",
        material: "papel",
        status: "coletado",
        coleta_inferida: true,
        coleta_inferida_at: nowIso,
        coleta_inferida_distancia_m: 25,
        coletado_at: nowIso,
        created_at: nowIso,
      },
    ];

    const { unmount } = render(
      <MemoryRouter>
        <AdminCocoPage />
      </MemoryRouter>,
    );

    const manualBadge = await screen.findByTestId("admin-coco-ponto-badge-pt-manual-adm");
    expect(manualBadge).toHaveTextContent("Manual");
    expect(manualBadge.className).toContain("amber-");

    const gpsBadge = screen.getByTestId("admin-coco-ponto-badge-pt-gps-adm");
    expect(gpsBadge).toHaveTextContent("Coletado (GPS) · 25m");
    unmount();

    render(<AdminCocoMapa />);
    await waitFor(() => {
      expect(screen.getByTestId("mapa-pin-manual-pt-manual-adm")).toBeInTheDocument();
      expect(screen.getByTestId("mapa-ponto-row-pt-manual-adm")).toHaveTextContent("Manual");
      expect(screen.getByTestId("mapa-pin-inferido-pt-gps-adm")).toBeInTheDocument();
      expect(screen.getByTestId("mapa-ponto-row-pt-gps-adm")).toHaveTextContent("Coletado (GPS · 25m)");
    });

    const swSrc = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf8");
    const htmlSrc = fs.readFileSync(path.resolve(process.cwd(), "index.html"), "utf8");
    expect(swSrc).toContain("ubt-v101-prod-20261222");
    expect(htmlSrc).toContain("/sw.js?v=20261222_v101");
    expect(FEEDBACK_APP_VERSION).toBe("v1.57.1");
    expect(FEEDBACK_SW_VERSION).toBe("v101");
  });
});
