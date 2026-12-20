import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const { mockFrom, mockRpc, mockToastError, mockToastSuccess } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
  mockToastError: vi.fn(),
  mockToastSuccess: vi.fn(),
}));

function makeChain(rows: any[] = [], singleRow: any = null) {
  const result = { data: rows, error: null };
  const singleResult = { data: singleRow, error: null };
  const chain: any = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    maybeSingle: vi.fn(() => Promise.resolve(singleResult)),
    insert: vi.fn(() => Promise.resolve({ data: null, error: null })),
    update: vi.fn(() => chain),
    then: (resolve: any, reject?: any) => Promise.resolve(result).then(resolve, reject),
  };
  return chain;
}

vi.mock("sonner", () => ({
  toast: {
    error: mockToastError,
    success: mockToastSuccess,
    info: vi.fn(),
  },
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (...args: any[]) => mockFrom(...args),
    rpc: (...args: any[]) => mockRpc(...args),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "11111111-1111-1111-1111-111111111111" } } }),
      signOut: vi.fn().mockResolvedValue({ error: null }),
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  setCurrentUid: vi.fn(),
  useCurrentUser: () => ({
    uid: "11111111-1111-1111-1111-111111111111",
    name: "Cliente Ubatuba",
    email: "cliente@ubatuba.org",
    phone: "12999990000",
    status: "active",
    role: "cliente",
    isLoading: false,
  }),
}));

vi.mock("@/hooks/useAccessContext", () => ({
  clearAccessContextCache: vi.fn(),
  useAccessContext: () => ({
    loading: false,
    context: { is_cnpj: false, is_admin: false, global_role: "cliente", memberships: [] },
  }),
}));

vi.mock("@/contexts/RideContext", () => ({
  useRide: () => ({ state: { origin: { address: "Rua Guarani, 250 - Itaguá, Ubatuba" } } }),
}));

vi.mock("@/hooks/useGeolocation", () => ({
  useGeolocation: () => ({ address: "Rua Guarani, 250 - Itaguá, Ubatuba" }),
}));

vi.mock("@/hooks/useCheckoutFeeConfig", () => ({
  useCheckoutFeeConfig: () => ({ creditCardFeePercent: 4.99 }),
}));

vi.mock("@/services/GeofenceService", () => ({
  validateGeofence: () => ({ inside: true }),
}));

vi.mock("@/services/AnalyticsService", () => ({
  trackEvent: vi.fn(),
}));

vi.mock("@/services/LoggingService", () => ({
  logSystem: vi.fn(),
}));

vi.mock("@/components/notifications/InAppNotificationBell", () => ({
  default: () => <div data-testid="mock-bell" />,
}));

vi.mock("@/components/ActivationNextStepCard", () => ({
  ActivationNextStepCard: () => <div data-testid="mock-activation" />,
}));

vi.mock("@/components/AreaSwitcherDropdown", () => ({
  AreaSwitcherDropdown: () => <div data-testid="mock-switcher" />,
}));

vi.mock("@/components/app/GuidedOnboarding", () => ({
  default: () => null,
}));

vi.mock("@/components/prestador/MototaxiIncomingRideListener", () => ({
  default: () => null,
}));

vi.mock("@/components/prestador/CarroIncomingRideListener", () => ({
  default: () => null,
}));

vi.mock("@/hooks/useTheme", () => ({
  useTheme: () => ({
    bg: "#09090B",
    surface: "#121215",
    border: "#27272A",
    text: "#FFFFFF",
    muted: "#A1A1AA",
    subtle: "#71717A",
  }),
}));

import * as verticalFlags from "@/config/verticalFlags";
import {
  DIARISTA_FAIXAS_IMOVEL,
  DIARISTA_HONESTY_ALERT_TEXT,
  calculateDiaristaEstimate,
  getAreaEstimadaLabel,
} from "@/lib/diaristasSizing";
import { getTodaySaoPauloIso } from "@/components/diaristas/DiaristaTrustBadges";
import DiaristaAgendarPage from "@/pages/DiaristaAgendarPage";
import AppHome, { getVisibleServices } from "@/pages/AppHome";
import PrestadorHome from "@/pages/PrestadorHome";

describe("v1.32.0 — Reformulação Diaristas (5 Faixas por Quartos + Legenda m², Honestidade Obrigatória e Ativação em Produção)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem("tour_completed", "true");
    mockFrom.mockImplementation(() => makeChain([]));
    mockRpc.mockResolvedValue({ data: null, error: null });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("1. calculateDiaristaEstimate calcula corretamente todas as 5 faixas (incluindo 4+ quartos com legenda dinâmica m², limpeza pesada e produtos)", () => {
    expect(DIARISTA_FAIXAS_IMOVEL.map((f) => f.key)).toEqual([
      "kitnet",
      "ate_1_quarto",
      "ate_2_quartos",
      "ate_3_quartos",
      "mais_de_3_quartos",
    ]);

    const kitnet = calculateDiaristaEstimate({
      faixaImovel: "kitnet",
      qtdBanheiros: 1,
      tipoLimpeza: "padrao",
      forneceProdutos: true,
    });
    expect(kitnet.areaEstimadaLabel).toBe("Aprox. 25 m² a 40 m²");
    expect(kitnet.valorBaseFaixa).toBe(140);
    expect(kitnet.subtotal).toBe(140);

    const q1 = calculateDiaristaEstimate({
      faixaImovel: "ate_1_quarto",
      qtdBanheiros: 1,
      tipoLimpeza: "padrao",
      forneceProdutos: true,
    });
    expect(q1.areaEstimadaLabel).toBe("Aprox. 40 m² a 55 m²");
    expect(q1.subtotal).toBe(170);

    const q2 = calculateDiaristaEstimate({
      faixaImovel: "ate_2_quartos",
      qtdBanheiros: 2,
      tipoLimpeza: "padrao",
      forneceProdutos: false,
    });
    expect(q2.areaEstimadaLabel).toBe("Aprox. 55 m² a 80 m²");
    expect(q2.valorBaseFaixa).toBe(220);
    expect(q2.adicionalBanheiros).toBe(20);
    expect(q2.taxaProdutos).toBe(30);
    expect(q2.subtotal).toBe(270);

    const q3 = calculateDiaristaEstimate({
      faixaImovel: "ate_3_quartos",
      qtdBanheiros: 2,
      tipoLimpeza: "padrao",
      forneceProdutos: true,
    });
    expect(q3.areaEstimadaLabel).toBe("Aprox. 80 m² a 120 m²");
    expect(q3.subtotal).toBe(310);

    // Mais de 3 quartos (5 quartos, 3 banheiros, pesada 35%, profissional leva produtos R$ 30)
    // Base 290 + 2 quartos extras (110) + 2 banheiros extras (40) = 440 -> +35% pesada (154) = 594 + 30 produtos = 624
    const q5 = calculateDiaristaEstimate({
      faixaImovel: "mais_de_3_quartos",
      qtdQuartos: 5,
      qtdBanheiros: 3,
      tipoLimpeza: "pesada",
      forneceProdutos: false,
    });
    expect(getAreaEstimadaLabel("mais_de_3_quartos", 5)).toBe("Acima de 120 m² (~190 m² estimados)");
    expect(q5.areaEstimadaLabel).toBe("Acima de 120 m² (~190 m² estimados)");
    expect(q5.adicionalQuartosExtras).toBe(110);
    expect(q5.adicionalBanheiros).toBe(40);
    expect(q5.adicionalLimpezaPesada).toBe(154);
    expect(q5.taxaProdutos).toBe(30);
    expect(q5.subtotal).toBe(624);
  });

  it("2. DiaristaAgendarPage exibe 5 faixas + legendas m², seletor numérico em 'Mais de 3 quartos', recado de honestidade e bloqueia envio sem marcar declaração", async () => {
    const diaristaId = "22222222-2222-2222-2222-222222222222";
    const todayIso = getTodaySaoPauloIso();
    const dayNum = Number(todayIso.slice(8, 10));

    mockFrom.mockImplementation((table: string) => {
      if (table === "diarista_perfis") {
        return makeChain([], {
          user_id: diaristaId,
          nome: "Maria Diarista",
          sexo: "feminino",
          valor_por_m2: 3.5,
          valor_minimo: 140,
          valor_kitnet: 140,
          valor_ate_1_quarto: 170,
          valor_ate_2_quartos: 220,
          valor_ate_3_quartos: 290,
          valor_quarto_extra: 55,
          adicional_limpeza_pesada_pct: 35,
          taxa_levar_produtos: 30,
          disponibilidade: { dom: true, seg: true, ter: true, qua: true, qui: true, sex: true, sab: true },
          horarios_por_dia: {
            dom: ["08:00"],
            seg: ["08:00"],
            ter: ["08:00"],
            qua: ["08:00"],
            qui: ["08:00"],
            sex: ["08:00"],
            sab: ["08:00"],
          },
        });
      }
      return makeChain([]);
    });

    mockRpc.mockResolvedValueOnce({ data: { id: "ag-new-1" }, error: null });

    render(
      <MemoryRouter initialEntries={[`/app/diaristas/agendar/${diaristaId}`]}>
        <Routes>
          <Route path="/app/diaristas/agendar/:prestadorId" element={<DiaristaAgendarPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("diarista-faixas-grid")).toBeTruthy();

    // Todas as 5 faixas e legendas de m² visíveis (zero campo seco de m²)
    expect(screen.getByTestId("diarista-faixa-legenda-kitnet").textContent).toContain("Aprox. 25 m² a 40 m²");
    expect(screen.getByTestId("diarista-faixa-legenda-ate_1_quarto").textContent).toContain("Aprox. 40 m² a 55 m²");
    expect(screen.getByTestId("diarista-faixa-legenda-ate_2_quartos").textContent).toContain("Aprox. 55 m² a 80 m²");
    expect(screen.getByTestId("diarista-faixa-legenda-ate_3_quartos").textContent).toContain("Aprox. 80 m² a 120 m²");

    // Seleciona Mais de 3 quartos -> exibe seletor numérico e atualiza legenda dinâmica
    fireEvent.click(screen.getByTestId("diarista-faixa-mais_de_3_quartos"));
    expect(screen.getByTestId("diarista-extra-rooms-selector")).toBeTruthy();
    fireEvent.click(screen.getByTestId("diarista-rooms-chip-5"));
    expect(screen.getByTestId("diarista-extra-rooms-area-label").textContent).toContain(
      "Acima de 120 m² (~190 m² estimados)",
    );

    // Seleciona 3 banheiros, limpeza pesada e profissional leva produtos
    fireEvent.click(screen.getByTestId("diarista-banheiros-3"));
    fireEvent.click(screen.getByTestId("diarista-limpeza-pesada"));
    fireEvent.click(screen.getByTestId("diarista-produtos-levar"));

    expect(screen.getByTestId("diarista-live-subtotal").textContent).toContain("624,00");

    // Avança para Data e seleciona hoje + 08:00
    fireEvent.click(screen.getByTestId("diarista-next-to-date-btn"));
    fireEvent.click(screen.getByRole("button", { name: String(dayNum) }));
    fireEvent.click(screen.getByRole("button", { name: "08:00" }));
    fireEvent.click(screen.getByTestId("diarista-next-to-summary-btn"));

    // Etapa 3: recado de honestidade visível e botão BLOQUEADO antes do checkbox
    const honestyBox = await screen.findByTestId("diarista-honesty-alert-box");
    expect(honestyBox.textContent).toContain(DIARISTA_HONESTY_ALERT_TEXT);

    const confirmBtn = screen.getByTestId("diarista-confirm-booking-btn") as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(true);

    // Marca checkbox de honestidade -> desbloqueia e envia payload estruturado completo
    fireEvent.click(screen.getByTestId("diarista-honesty-checkbox"));
    expect(confirmBtn.disabled).toBe(false);
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith(
        "create_diarista_agendamento",
        expect.objectContaining({
          p_diarista_id: diaristaId,
          p_faixa_imovel: "mais_de_3_quartos",
          p_qtd_quartos: 5,
          p_qtd_banheiros: 3,
          p_area_estimada_label: "Acima de 120 m² (~190 m² estimados)",
          p_tipo_limpeza: "pesada",
          p_fornece_produtos: false,
          p_taxa_produtos: 30,
          p_declaracao_honestidade_aceita: true,
        }),
      );
    });
  });

  it("3. Diaristas ativada em Produção e Homologação + ordem final exata unificada (8 Ativos / 4 Em breve) em AppHome e PrestadorHome + contrato SQL v1.32.0", () => {
    const prodCtx = {
      hostname: "ubtservicos.vercel.app",
      supabaseUrl: "https://bfqidoduceusbqlnrsol.supabase.co",
      envOverrides: {},
    };
    const hmlCtx = {
      hostname: "ubt-homologacao.vercel.app",
      supabaseUrl: "https://xqujubbqcfqxkfczbidq.supabase.co",
      envOverrides: {},
    };

    expect(verticalFlags.isVerticalEnabled("diaristas", prodCtx)).toBe(true);
    expect(verticalFlags.isVerticalEnabled("diaristas", hmlCtx)).toBe(true);
    expect(verticalFlags.isVerticalEnabled("pets", prodCtx)).toBe(false);

    vi.spyOn(verticalFlags, "isVerticalEnabled").mockImplementation((v) => v !== "pets");
    const visible = getVisibleServices();

    expect(visible.filter((s) => s.available).map((s) => s.label)).toEqual([
      "Adegas",
      "Ambulantes",
      "Arte & Cultura",
      "Carros",
      "Côco & Cia",
      "Diaristas",
      "Mototaxi",
      "Pizzas",
    ]);
    expect(visible.filter((s) => !s.available).map((s) => s.label)).toEqual([
      "Barcos",
      "Beleza",
      "Casa & Reparos",
      "Esportes & Bem-estar",
      "Pets",
    ]);

    const { unmount } = render(
      <MemoryRouter initialEntries={["/app/home"]}>
        <AppHome />
      </MemoryRouter>,
    );
    const diaristasCard = screen.getByTestId("app-service-card-diaristas") as HTMLButtonElement;
    expect(diaristasCard.disabled).toBe(false);
    expect(document.body.textContent).not.toContain("Responsabilidade Social");
    unmount();

    render(
      <MemoryRouter>
        <PrestadorHome />
      </MemoryRouter>,
    );
    const prestadorDiaBtn = screen.getByTestId("prestador-opportunity-diaristas") as HTMLButtonElement;
    expect(prestadorDiaBtn.disabled).toBe(false);
    expect(prestadorDiaBtn.getAttribute("data-coming-soon")).toBe("false");

    const sqlSrc = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261206010000_diaristas_room_tiers_and_honesty_rule.sql",
      ),
      "utf8",
    );
    expect(sqlSrc).toContain("diarista_agendamentos_honestidade_required_check");
    expect(sqlSrc).toContain("CHECK (faixa_imovel IS NULL OR declaracao_honestidade_aceita = true)");
    expect(sqlSrc).toContain("valor_kitnet");
    expect(sqlSrc).toContain("valor_quarto_extra");
    expect(sqlSrc).toContain("NOTIFY pgrst, 'reload schema'");
  });
});
