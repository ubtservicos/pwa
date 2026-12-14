import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  signUp: vi.fn(),
  rpc: vi.fn(),
  from: vi.fn(),
  channel: vi.fn(),
  removeChannel: vi.fn(),
  storageFrom: vi.fn(),
  currentUser: {
    uid: "user-1",
    role: "tomador",
    email: "cidadao@ubt.app",
    name: "Cidadão Ubatuba",
    isLoading: false,
  },
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getUser: mocks.getUser,
      signUp: mocks.signUp,
      updateUser: vi.fn().mockResolvedValue({ error: null }),
    },
    rpc: mocks.rpc,
    from: mocks.from,
    channel: mocks.channel,
    removeChannel: mocks.removeChannel,
    storage: {
      from: mocks.storageFrom,
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => mocks.currentUser,
}));

const MOCK_GEO_COORDS = { lat: -23.4332, lng: -45.0834 };
const MOCK_GEO_REFRESH = vi.fn();
const MOCK_GEO_RESULT = {
  coords: MOCK_GEO_COORDS,
  address: "Centro, Ubatuba - SP",
  refresh: MOCK_GEO_REFRESH,
};

vi.mock("@/hooks/useGeolocation", () => ({
  useGeolocation: () => MOCK_GEO_RESULT,
}));

vi.mock("@/components/UBTMap", () => ({
  default: ({ children }: any) => <div data-testid="ubt-map-real">{children}</div>,
  MapFlyTo: () => null,
  UBATUBA_CENTER: { lat: -23.4332, lng: -45.0834 },
  isValidLatLng: (lat: any, lng: any) => Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)),
}));

vi.mock("@vis.gl/react-google-maps", () => ({
  AdvancedMarker: ({ children, onClick }: any) => (
    <div data-testid="map-marker" onClick={onClick}>
      {children}
    </div>
  ),
}));

vi.mock("@/components/notifications/InAppNotificationBell", () => ({
  default: () => <div data-testid="notif-bell" />,
  sendInAppNotification: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/components/notifications/CocoSmartBanner", () => ({
  default: () => null,
}));

vi.mock("@/services/AnalyticsService", () => ({ trackEvent: vi.fn() }));
vi.mock("@/services/LoggingService", () => ({ logSystem: vi.fn() }));
vi.mock("react-confetti", () => ({ default: () => null }));
vi.mock("canvas-confetti", () => ({ default: vi.fn() }));

import CocoPage from "@/pages/CocoPage";
import CocoOnlinePage from "@/pages/CocoOnlinePage";
import AdminCocoSettings from "@/pages/admin/AdminCocoSettings";
import AdminCocoAgenda from "@/pages/admin/AdminCocoAgenda";
import AdminCocoPage from "@/pages/admin/AdminCocoPage";
import AdminCocoMapa from "@/pages/admin/AdminCocoMapa";
import Cadastro from "@/pages/Cadastro";
import { AdminToastProvider } from "@/components/admin/AdminToast";

function buildChain(result: { data?: any; error?: any; count?: number | null }) {
  const promise = Promise.resolve({
    data: result.data ?? null,
    error: result.error ?? null,
    count: result.count ?? null,
  });
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    order: () => chain,
    limit: () => chain,
    insert: vi.fn(() => chain),
    update: vi.fn(() => chain),
    upsert: vi.fn(() => chain),
    delete: vi.fn(() => chain),
    single: () => promise,
    maybeSingle: () => promise,
    then: (resolve: any, reject: any) => promise.then(resolve, reject),
  };
  return chain;
}

describe("Reforma Completa Côco & Cia — App + Admin + Cadastro (Fase 2 — v1.12.1)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mocks.currentUser = {
      uid: "user-1",
      role: "tomador",
      email: "cidadao@ubt.app",
      name: "Cidadão Ubatuba",
      isLoading: false,
    };
    const fakeChannel: any = {
      on: vi.fn(() => fakeChannel),
      subscribe: vi.fn(() => fakeChannel),
    };
    mocks.channel.mockReturnValue(fakeChannel);
    mocks.storageFrom.mockReturnValue({
      createSignedUrl: vi.fn().mockResolvedValue({ data: { signedUrl: "https://signed/photo.jpg" }, error: null }),
      upload: vi.fn().mockResolvedValue({ data: { path: "u/p.jpg" }, error: null }),
      getPublicUrl: vi.fn().mockReturnValue({ data: { publicUrl: "https://cdn/logo.png" } }),
    });
  });

  it("1. CocoPage: aba Contribuir exibe pix_key e missao reais de coco_config (sem MOCK_COCO_CONFIG e sem '312 toneladas')", async () => {
    mocks.from.mockImplementation((table: string) => {
      if (table === "coco_config") {
        return buildChain({
          data: {
            pix_key: "pix-oficial-coco@ubatuba.org",
            missao: "Missão real vinda do banco coco_config!",
            descricao: "Descrição oficial da logística reversa.",
            logo_url: null,
          },
        });
      }
      if (table === "coco_caminhoes") {
        return buildChain({
          data: [
            {
              id: "tr-1",
              apelido: "Caminhão Verde",
              plate: "ABC-1234",
              is_online: true,
              lat: -23.43,
              lng: -45.08,
              collections_today: 2,
              total_collections: 19,
              areas_atendidas: ["Centro", "Itaguá"],
            },
          ],
        });
      }
      return buildChain({ data: [] });
    });

    render(
      <MemoryRouter>
        <CocoPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Contribuir/i }));

    await waitFor(() => {
      expect(screen.getByText("pix-oficial-coco@ubatuba.org")).toBeInTheDocument();
      expect(screen.getByText("Missão real vinda do banco coco_config!")).toBeInTheDocument();
    });
    expect(screen.queryByText(/312/)).not.toBeInTheDocument();
    expect(screen.queryByText("coco@pix.com.br")).not.toBeInTheDocument();
    expect(screen.getByText("19")).toBeInTheDocument();
  });

  it("2. CocoOnlinePage (v1.45.0): remove botão manual OK e infere coletas automaticamente via GPS (coco_infer_collections_from_truck_gps)", async () => {
    mocks.currentUser = {
      uid: "colab-campo-1",
      role: "prestador",
      email: "coletor@cocoecia.ubt",
      name: "Coletor Campo",
      isLoading: false,
    };
    mocks.rpc.mockResolvedValue({ data: { ok: true, inferred_count: 1, inferred_ids: ["pt-101"] }, error: null });
    mocks.from.mockImplementation((table: string) => {
      if (table === "coco_colaboradores") {
        return buildChain({
          data: { id: "cc-1", nome: "Coletor Campo", perfil: "prestador", is_ativo: true, status_aprovacao: "aprovado" },
        });
      }
      if (table === "coco_caminhoes") {
        return buildChain({
          data: [
            {
              id: "cam-1",
              plate: "ECO-2026",
              apelido: "Caminhão Orla",
              prestador_id: "colab-campo-1",
              colaboradores_ids: ["cc-1"],
              areas_atendidas: ["Centro"],
              status_aprovacao: "approved",
              is_online: true,
              lat: -23.433,
              lng: -45.083,
              collections_today: 1,
              total_collections: 5,
            },
          ],
        });
      }
      if (table === "coco_pontos") {
        return buildChain({
          data: [
            {
              id: "pt-101",
              tomador_id: "tom-1",
              lat: -23.434,
              lng: -45.084,
              address: "Rua Guarani, 50 - Centro",
              material: "plastico",
              status: "aguardando",
              created_at: new Date().toISOString(),
            },
          ],
        });
      }
      return buildChain({ data: [] });
    });

    render(
      <MemoryRouter>
        <CocoOnlinePage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Rua Guarani, 50 - Centro")).toBeInTheDocument();
    });

    // Zero botão manual de confirmar coleta
    expect(screen.queryByRole("button", { name: /^OK$/i })).toBeNull();
    expect(screen.queryByTestId("coco-confirm-btn-pt-101")).toBeNull();

    // Inferência automática acionada via GPS
    await waitFor(() => {
      expect(mocks.rpc).toHaveBeenCalledWith("coco_infer_collections_from_truck_gps", {
        p_lat: -23.4332,
        p_lng: -45.0834,
        p_radius_m: 80,
        p_caminhao_id: "cam-1",
      });
      expect(screen.getByText(/Coleta inferida automaticamente por GPS/i)).toBeInTheDocument();
    });
  });

  it("3. AdminCocoSettings: salva exclusivamente em coco_config SEM sobrescrever usuarios/profiles do admin e libera canManagePix para super_admin", async () => {
    mocks.currentUser = {
      uid: "super-admin-1",
      role: "super_admin",
      email: "ubt.servicos@gmail.com",
      name: "Superadmin UBT",
      isLoading: false,
    };
    mocks.getUser.mockResolvedValue({ data: { user: { id: "super-admin-1", email: "ubt.servicos@gmail.com" } } });

    const usuariosUpdateSpy = vi.fn(() => buildChain({ data: null }));
    const profilesUpdateSpy = vi.fn(() => buildChain({ data: null }));
    const cocoConfigUpdateSpy = vi.fn(() => buildChain({ data: { id: 1 } }));

    mocks.from.mockImplementation((table: string) => {
      if (table === "coco_config") {
        const ch = buildChain({
          data: {
            id: 1,
            pix_key: "antiga@pix.org",
            missao: "Missão Antiga",
            descricao: "Desc Antiga",
            logo_url: null,
          },
        });
        ch.update = cocoConfigUpdateSpy;
        return ch;
      }
      if (table === "usuarios") {
        const ch = buildChain({ data: null });
        ch.update = usuariosUpdateSpy;
        return ch;
      }
      if (table === "profiles") {
        const ch = buildChain({ data: null });
        ch.update = profilesUpdateSpy;
        return ch;
      }
      return buildChain({ data: null });
    });

    render(
      <AdminToastProvider>
        <MemoryRouter>
          <AdminCocoSettings />
        </MemoryRouter>
      </AdminToastProvider>,
    );

    await waitFor(() => {
      expect(screen.getByDisplayValue("antiga@pix.org")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByDisplayValue("antiga@pix.org"), {
      target: { value: "nova-oficial@cocoecia.org" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Salvar Dados Operacionais/i }));

    await waitFor(() => {
      expect(cocoConfigUpdateSpy).toHaveBeenCalledWith(
        expect.objectContaining({ pix_key: "nova-oficial@cocoecia.org" }),
      );
    });
    expect(usuariosUpdateSpy).not.toHaveBeenCalled();
    expect(profilesUpdateSpy).not.toHaveBeenCalled();
  });

  it("4. AdminCocoAgenda: persiste diretamente em coco_agenda_bairros e NÃO usa fallback 'local-' quando o banco retorna erro", async () => {
    const insertSpy = vi.fn(() =>
      buildChain({ data: null, error: { message: "Erro simulado de rede" } }),
    );
    mocks.from.mockImplementation((table: string) => {
      if (table === "coco_agenda_bairros") {
        const ch = buildChain({ data: [] });
        ch.insert = insertSpy;
        return ch;
      }
      return buildChain({ data: [] });
    });

    render(
      <AdminToastProvider>
        <AdminCocoAgenda />
      </AdminToastProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Adicionar Rota de Bairro/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Adicionar Rota$/i }));

    await waitFor(() => {
      expect(insertSpy).toHaveBeenCalled();
      expect(screen.getByText(/Erro ao salvar escala no banco/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/salva localmente/i)).not.toBeInTheDocument();
  });

  it("5. AdminCocoPage: exibe KPIs reais (Pontos Coletados, Cidadãos Únicos, Apadrinhados) sem total_doacoes_reais nem heurística de kg", async () => {
    mocks.rpc.mockImplementation((fn: string) => {
      if (fn === "resolve_padrinho_by_vanity_slug") {
        return Promise.resolve({ data: "coco-owner-uuid", error: null });
      }
      return Promise.resolve({ data: null, error: null });
    });
    mocks.from.mockImplementation((table: string) => {
      if (table === "coco_pontos") {
        return buildChain({
          data: [
            { id: "p1", tomador_id: "u-a", status: "coletado", address: "Rua 1", material: "plastico" },
            { id: "p2", tomador_id: "u-a", status: "coletado", address: "Rua 2", material: "vidro" },
            { id: "p3", tomador_id: "u-b", status: "aguardando", address: "Rua 3", material: "oleo" },
          ],
        });
      }
      if (table === "coco_caminhoes") {
        return buildChain({
          data: [{ id: "c1", apelido: "Caminhão 1", plate: "UBT-0001", status_aprovacao: "approved", is_online: true, total_collections: 2 }],
        });
      }
      if (table === "coco_colaboradores") {
        return buildChain({ data: [{ id: "col-1" }, { id: "col-2" }] });
      }
      if (table === "coco_config") {
        return buildChain({ data: { vanity_slug: "cocoecia" } });
      }
      if (table === "usuarios") {
        return buildChain({ data: null, count: 7 });
      }
      return buildChain({ data: [] });
    });

    render(
      <MemoryRouter>
        <AdminCocoPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Pontos Coletados")).toBeInTheDocument();
      expect(screen.getByText("Cidadãos Únicos Atendidos")).toBeInTheDocument();
      expect(screen.getByText("Usuários Apadrinhados")).toBeInTheDocument();
      expect(screen.getByText("7")).toBeInTheDocument();
    });
    expect(screen.queryByText(/Kgs Previstos/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/PIX Solidário/i)).not.toBeInTheDocument();
  });

  it("6. AdminCocoMapa: renderiza <UBTMap> real com pins e sem placeholder 'Mapa de Operações Temporariamente Desativado'", async () => {
    mocks.from.mockImplementation((table: string) => {
      if (table === "coco_caminhoes") {
        return buildChain({
          data: [{ id: "cam-map-1", apelido: "Eco Truck", plate: "ECO-1", is_online: true, lat: -23.43, lng: -45.08, areas_atendidas: ["Centro"] }],
        });
      }
      if (table === "coco_pontos") {
        return buildChain({
          data: [{ id: "pt-map-1", address: "Av. Iperoig, 100", material: "vidro", status: "aguardando", lat: -23.435, lng: -45.085 }],
        });
      }
      return buildChain({ data: [] });
    });

    render(<AdminCocoMapa />);

    await waitFor(() => {
      expect(screen.getByTestId("ubt-map-real")).toBeInTheDocument();
      expect(screen.getByText("Av. Iperoig, 100")).toBeInTheDocument();
    });
    expect(screen.queryByText(/Temporariamente Desativado/i)).not.toBeInTheDocument();
    expect(screen.getAllByTestId("map-marker").length).toBe(2);
  });

  it("7. Cadastro: resolve ?ref=cocoecia via RPC resolve_referral_slug_details gravando UUID válido em waitlist e usuarios.padrinho_id", async () => {
    const resolvedUuid = "6fdb50f0-0ca1-45cf-8bdd-5bd2a0e86c5f";
    const usuariosUpsertSpy = vi.fn(() => buildChain({ data: null, error: null }));
    const waitlistUpsertSpy = vi.fn(() => buildChain({ data: [{ id: "wl-1", nome: "Maria Ubatuba", email: "maria@ubatuba.app" }], error: null }));

    mocks.rpc.mockImplementation((fn: string, params: any) => {
      if (fn === "resolve_referral_slug_details" && params?.p_slug === "cocoecia") {
        return Promise.resolve({
          data: {
            found: true,
            allowed: true,
            padrinho_id: resolvedUuid,
            canonical_slug: "cocoecia",
            display_name: "Côco & Cia",
          },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });
    mocks.signUp.mockResolvedValue({
      data: { user: { id: "new-user-123" } },
      error: null,
    });
    mocks.from.mockImplementation((table: string) => {
      if (table === "usuarios") {
        const ch = buildChain({ data: null });
        ch.upsert = usuariosUpsertSpy;
        return ch;
      }
      if (table === "waitlist") {
        const ch = buildChain({ data: [{ id: "wl-1" }] });
        ch.insert = waitlistUpsertSpy;
        return ch;
      }
      return buildChain({ data: null });
    });

    const { container } = render(
      <MemoryRouter initialEntries={["/cadastro?ref=cocoecia"]}>
        <Cadastro />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("cadastro-referral-badge")).toHaveTextContent(/Côco & Cia/i);
    });

    fireEvent.change(screen.getByPlaceholderText("Seu nome completo"), { target: { value: "Maria Ubatuba" } });
    fireEvent.change(screen.getByPlaceholderText("000.000.000-00"), { target: { value: "52998224725" } });
    fireEvent.change(screen.getByPlaceholderText("(12) 99999-9999"), { target: { value: "(12) 99888-7766" } });
    fireEvent.change(screen.getByPlaceholderText("seu.email@exemplo.com"), { target: { value: "maria@ubatuba.app" } });
    fireEvent.change(screen.getByPlaceholderText("Mínimo 6 caracteres"), { target: { value: "SenhaForte123!" } });
    fireEvent.change(screen.getByPlaceholderText("Repita sua senha"), { target: { value: "SenhaForte123!" } });

    const submitBtn = container.querySelector('button[type="submit"]') as HTMLButtonElement;
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(mocks.rpc).toHaveBeenCalledWith("resolve_referral_slug_details", { p_slug: "cocoecia" });
      expect(waitlistUpsertSpy).not.toHaveBeenCalled();
      expect(usuariosUpsertSpy).toHaveBeenCalledWith(
        expect.objectContaining({ padrinho_id: resolvedUuid }),
        { onConflict: "id" },
      );
    });
  });
});
