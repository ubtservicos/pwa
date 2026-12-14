import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

import { parseGovBrSchemaInfo } from "@/lib/nfseSchemaWatchParser";
import { isCommercialEstablishmentUser, isEntidadePJ } from "@/lib/entityClassification";
import { canReportCocoNotCollected, COCO_GPS_INFERENCE_RADIUS_M } from "@/lib/cocoGpsInference";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  channel: vi.fn(),
  removeChannel: vi.fn(),
  toastShow: vi.fn(),
  geoCoords: { lat: -23.433, lng: -45.083 } as { lat: number; lng: number } | null,
  currentUser: {
    uid: "morador-1",
    role: "tomador",
    email: "morador@ubatuba.test",
    name: "Morador Teste",
    isLoading: false,
  },
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (...args: any[]) => mocks.from(...args),
    rpc: (...args: any[]) => mocks.rpc(...args),
    channel: (...args: any[]) => mocks.channel(...args),
    removeChannel: (...args: any[]) => mocks.removeChannel(...args),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "sa-1", email: "fepasantander@gmail.com" } }, error: null }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
    },
  },
}));

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({
    loading: false,
    refresh: vi.fn(),
    context: {
      user_id: "sa-1",
      email: "fepasantander@gmail.com",
      nome: "Super Admin",
      tipo_pessoa: "PF",
      is_cnpj: false,
      global_role: "super_admin",
      has_admin_access: true,
      has_app_access: true,
      memberships: [],
      establishment_memberships: [],
      pending_unlink_requests: [],
    },
  }),
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => mocks.currentUser,
}));

vi.mock("@/hooks/useGeolocation", () => ({
  useGeolocation: () => ({
    coords: mocks.geoCoords,
    address: "Centro, Ubatuba - SP",
    refresh: vi.fn(),
  }),
}));

vi.mock("@/hooks/useCanonicalUserPrefill", () => ({
  useCanonicalUserPrefill: () => ({
    prefill: { address: null },
    loading: false,
  }),
  formatCanonicalAddressLine: () => "",
}));

vi.mock("@/components/admin/AdminToast", () => ({
  useAdminToast: () => ({ show: mocks.toastShow }),
}));

vi.mock("@/components/admin/AdminClienteActionsModals", () => ({
  DeleteClientAlertModal: () => null,
  BlockClientModal: () => null,
  WhatsAppClientModal: () => null,
  ClientHistoryModal: () => null,
  isUserBlockedActive: () => false,
  formatBlockedSummary: () => "",
}));

vi.mock("@/components/admin/UserRoleSelect", () => ({
  UserRoleSelect: () => <span data-testid="user-role-select-stub" />,
}));

vi.mock("@/components/admin/UserAssociationMembershipModal", () => ({
  UserAssociationMembershipModal: () => null,
}));

vi.mock("@/components/admin/AdminRefundConfirmModal", () => ({
  AdminRefundConfirmModal: () => null,
}));

vi.mock("@/components/UBTMap", () => ({
  default: ({ children }: any) => <div data-testid="ubt-map-mock">{children}</div>,
  MapFlyTo: () => null,
  UBATUBA_CENTER: { lat: -23.4332, lng: -45.0834 },
  isValidLatLng: () => true,
}));

vi.mock("@vis.gl/react-google-maps", () => ({
  AdvancedMarker: ({ children }: any) => <div>{children}</div>,
}));

vi.mock("@/components/notifications/InAppNotificationBell", () => ({
  default: () => null,
  sendInAppNotification: vi.fn(),
}));

vi.mock("@/components/notifications/CocoSmartBanner", () => ({
  default: () => null,
}));

vi.mock("@/services/LoggingService", () => ({
  logSystem: vi.fn(),
}));

vi.mock("@/services/AnalyticsService", () => ({
  trackEvent: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

import AdminFinanceiroPage from "@/pages/admin/AdminFinanceiroPage";
import AdminEntidadesPage from "@/pages/admin/AdminEntidadesPage";
import CocoPage from "@/pages/CocoPage";

function buildChain(rows: any[] | any) {
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    or: () => chain,
    order: () => chain,
    limit: () => chain,
    maybeSingle: () => Promise.resolve({ data: Array.isArray(rows) ? rows[0] ?? null : rows, error: null }),
    update: () => chain,
    then: (resolve: any) => Promise.resolve({ data: rows, error: null }).then(resolve),
  };
  return chain;
}

describe("v1.45.0 — Perfil limpo, Sentinela XSD gov.br, Impacto Entidades real, Entidades sem Estabelecimentos e Côco GPS/18h", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.channel.mockReturnValue({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn().mockReturnThis(),
    });
    mocks.rpc.mockResolvedValue({ data: [], error: null });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("1. Sentinela XSD (parseGovBrSchemaInfo) extrai corretamente links relativos e absolutos de Produção Oficial e Produção Restrita do gov.br/nfse", () => {
    const liveProdHtml = `
      <ul>
        <li><a href="/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual/esquemas-xsd-v1.01-20260209.zip/@@download/file">NFSe-ESQUEMAS_XSD-v1.01</a></li>
        <li><a href="/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual/esquemas-xsd-v1.02-20261208.zip">NFSe-ESQUEMAS_XSD-v1.02</a></li>
        <li><a href="/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual/anexo_i-sefin_adn-dps_nfse-snnfse-v1-02-20261210.xlsx">ANEXO_I-SEFIN_ADN-DPS_NFSe-SNNFSe-v1.02</a></li>
      </ul>
    `;
    const liveHmlHtml = `
      <ul>
        <li><a href="/nfse/pt-br/biblioteca/documentacao-tecnica/producao-restrita/anexo_i-sefin_adn-dps_nfse-snnfse_prodrest-v1-02-20261210.xlsx/@@download/file">Anexo I SEFIN ADN DPS NFSe SNNFSe Produção Restrita versão 1.02 20261210</a></li>
        <li><a href="/nfse/pt-br/biblioteca/documentacao-tecnica/producao-restrita/esquemas-xsd-producao-restrita-20261208.zip/@@download/file">Esquemas XSD Produção Restrita 20261208</a></li>
      </ul>
    `;

    const parsed = parseGovBrSchemaInfo(liveHmlHtml, liveProdHtml);
    expect(parsed.govProdVersion).toBe("1.02");
    expect(parsed.govProdDate).toBe("20261208");
    expect(parsed.govProdUrl).toBe(
      "https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual/esquemas-xsd-v1.02-20261208.zip",
    );
    expect(parsed.govHmlVersion).toBe("1.02");
    expect(parsed.govHmlDate).toBe("20261208");
    expect(parsed.govHmlUrl).toBe(
      "https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/producao-restrita/esquemas-xsd-producao-restrita-20261208.zip/@@download/file",
    );
  });

  it("2. AdminFinanceiroPage (aba Impacto Entidades): zero mocks ('Lar dos Velhinhos', 'Santa Casa') e empty state honesto sem repasses no período", async () => {
    const finSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/admin/AdminFinanceiroPage.tsx"),
      "utf8",
    );
    expect(finSrc).not.toContain("Lar dos Velhinhos");
    expect(finSrc).not.toContain("Santa Casa de Ubatuba");
    expect(finSrc).not.toContain("BASELINE_VOLUME");

    mocks.rpc.mockResolvedValue({ data: [], error: null });
    mocks.from.mockImplementation((table: string) => {
      if (table === "associations") {
        return buildChain([
          {
            id: "assoc-coco",
            nome: "Cooperativa Côco & Cia",
            cnpj: "48986033000189",
            categoria: "coleta_seletiva",
            is_active: true,
          },
        ]);
      }
      return buildChain([]);
    });

    render(
      <MemoryRouter initialEntries={["/admin/financeiro"]}>
        <AdminFinanceiroPage />
      </MemoryRouter>,
    );

    const impactTab = await screen.findByRole("button", { name: /Impacto Entidades/i });
    fireEvent.click(impactTab);

    await waitFor(() => {
      expect(screen.getByTestId("impacto-entidades-empty-state")).toBeInTheDocument();
      expect(
        screen.getByText(/Nenhuma associação\/entidade habilitada com repasses registrados neste período/i),
      ).toBeInTheDocument();
    });

    expect(screen.queryByText(/Lar dos Velhinhos/i)).toBeNull();
    expect(screen.queryByText(/Santa Casa/i)).toBeNull();
  });

  it("3. AdminEntidadesPage exclui estritamente estabelecimentos comerciais ('Teste Pizzaria', 'TESTE Adega') mantendo apenas associações/cooperativas", async () => {
    const cocoUser = {
      id: "u-coco",
      nome: "Cooperativa Côco & Cia",
      razao_social: "Cooperativa de Trabalho Côco & Cia",
      nome_fantasia: "Côco & Cia",
      cnpj: "48986033000189",
      tipo_pessoa: "PJ",
      email: "cocoecia@ubatuba.test",
      role: "associacao",
      status: "ativo",
      created_at: "2026-12-01T10:00:00Z",
    };
    const pizzaUser = {
      id: "u-pizza",
      nome: "Teste Pizzaria",
      razao_social: "Teste Pizzaria LTDA",
      nome_fantasia: "Teste Pizzaria",
      cnpj: "32923555000100",
      tipo_pessoa: "PJ",
      email: "estabelecimento.pizzas@ubt.com.br",
      role: "usuario",
      status: "ativo",
      created_at: "2026-12-02T10:00:00Z",
    };
    const adegaUser = {
      id: "u-adega",
      nome: "TESTE Adega",
      razao_social: "TESTE Adega LTDA",
      nome_fantasia: "TESTE Adega",
      cnpj: "11222333000181",
      tipo_pessoa: "PJ",
      email: "adega.teste@ubt.com.br",
      role: "usuario",
      status: "ativo",
      created_at: "2026-12-03T10:00:00Z",
    };
    const estabRows = [
      { id: "e-1", owner_user_id: "u-pizza", cnpj: "32923555000100", email_comercial: "estabelecimento.pizzas@ubt.com.br", categoria_principal: "pizzas" },
      { id: "e-2", owner_user_id: "u-adega", cnpj: "11222333000181", email_comercial: "adega.teste@ubt.com.br", categoria_principal: "adegas" },
    ];

    expect(isEntidadePJ(cocoUser)).toBe(true);
    expect(isCommercialEstablishmentUser(cocoUser, estabRows)).toBe(false);
    expect(isCommercialEstablishmentUser(pizzaUser, estabRows)).toBe(true);
    expect(isCommercialEstablishmentUser(adegaUser, estabRows)).toBe(true);

    mocks.rpc.mockResolvedValue({ data: { associations: [], memberships: [] }, error: null });
    mocks.from.mockImplementation((table: string) => {
      if (table === "usuarios") return buildChain([cocoUser, pizzaUser, adegaUser]);
      if (table === "estabelecimentos") return buildChain(estabRows);
      return buildChain([]);
    });

    render(
      <MemoryRouter initialEntries={["/admin/entidades"]}>
        <AdminEntidadesPage />
      </MemoryRouter>,
    );

    const cocoMatches = await screen.findAllByText(/Cooperativa de Trabalho Côco & Cia/i);
    expect(cocoMatches.length).toBeGreaterThan(0);
    expect(screen.queryByText(/Teste Pizzaria/i)).toBeNull();
    expect(screen.queryByText(/TESTE Adega/i)).toBeNull();
  });

  it("4. Côco & Cia regra horária: botão 'NÃO HOUVE COLETA' bloqueado às 17:59 e liberado às 18:00 (America/Sao_Paulo), com modal chamando coco_report_not_collected", async () => {
    // 14/12/2026 09:00 BRT = 12:00 UTC
    const pontoCreatedIso = "2026-12-14T12:00:00.000Z";
    const at1759Brt = new Date("2026-12-14T20:59:00.000Z"); // 17:59 BRT (-03:00)
    const at1800Brt = new Date("2026-12-14T21:00:00.000Z"); // 18:00 BRT (-03:00)
    const nextDay0900Brt = new Date("2026-12-15T12:00:00.000Z");

    expect(COCO_GPS_INFERENCE_RADIUS_M).toBe(80);
    expect(canReportCocoNotCollected(pontoCreatedIso, at1759Brt)).toBe(false);
    expect(canReportCocoNotCollected(pontoCreatedIso, at1800Brt)).toBe(true);
    expect(canReportCocoNotCollected(pontoCreatedIso, nextDay0900Brt)).toBe(true);

    // Renderizar CocoPage às 17:59 BRT -> botão NÃO deve aparecer
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(at1759Brt);

    mocks.from.mockImplementation((table: string) => {
      if (table === "coco_pontos") {
        return buildChain([
          {
            id: "pt-18h",
            tomador_id: "morador-1",
            lat: -23.433,
            lng: -45.083,
            address: "Av. Iperoig, 200 - Centro",
            material: "plastico",
            status: "coletado",
            coleta_inferida: true,
            coletado_at: "2026-12-14T14:00:00.000Z",
            nao_houve_coleta: false,
            created_at: pontoCreatedIso,
          },
        ]);
      }
      if (table === "coco_config") {
        return buildChain({ pix_key: "", missao: "", descricao: "", logo_url: null });
      }
      return buildChain([]);
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={["/app/coco"]}>
        <CocoPage />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole("button", { name: /Acompanhar/i }));
    await waitFor(() => {
      expect(screen.getByText("Av. Iperoig, 200 - Centro")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("coco-report-not-collected-btn-pt-18h")).toBeNull();
    unmount();

    // Renderizar CocoPage às 18:00 BRT -> botão DEVE aparecer e chamar coco_report_not_collected via modal
    vi.setSystemTime(at1800Brt);
    mocks.rpc.mockResolvedValue({ data: { ok: true, status: "nao_coletado" }, error: null });

    render(
      <MemoryRouter initialEntries={["/app/coco"]}>
        <CocoPage />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole("button", { name: /Acompanhar/i }));
    const reportBtn = await screen.findByTestId("coco-report-not-collected-btn-pt-18h");
    expect(reportBtn).toHaveTextContent("NÃO HOUVE COLETA");

    fireEvent.click(reportBtn);
    const modal = await screen.findByTestId("coco-not-collected-modal");
    expect(modal).toBeInTheDocument();

    fireEvent.change(screen.getByTestId("coco-not-collected-obs-input"), {
      target: { value: "Sacola continuou na calçada." },
    });
    fireEvent.click(screen.getByTestId("coco-not-collected-confirm-btn"));

    await waitFor(() => {
      expect(mocks.rpc).toHaveBeenCalledWith("coco_report_not_collected", {
        p_ponto_id: "pt-18h",
        p_observacao: "Sacola continuou na calçada.",
      });
    });
  });

  it("5. Migration 20261214010000 é 100% DDL pura (sem seeds) e define ambas as RPCs oficiais + trava before_18h_not_allowed", () => {
    const sql = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261214010000_coco_gps_inference_and_after_18h_report.sql",
      ),
      "utf8",
    );
    expect(sql).toContain("coco_infer_collections_from_truck_gps");
    expect(sql).toContain("coco_report_not_collected");
    expect(sql).toContain("before_18h_not_allowed");
    expect(sql).toContain("coleta_inferida");
    expect(sql).toContain("nao_houve_coleta");
    expect(sql).toContain("NOTIFY pgrst, 'reload schema'");
    expect(sql).not.toMatch(/INSERT INTO\s+public\.(usuarios|estabelecimentos|coco_pontos|coco_caminhoes)/i);
  });
});
