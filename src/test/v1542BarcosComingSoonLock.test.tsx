import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const { mockFrom, mockAccessCtxRef, mockCurrentUserRef } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockAccessCtxRef: {
    current: {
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
    } as any,
  },
  mockCurrentUserRef: {
    current: {
      uid: "u-cap-10",
      name: "Comandante HML #10",
      email: "hml.ambulante@ubt.com.br",
      role: "usuario",
      status: "active",
      isLoading: false,
    } as any,
  },
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (...args: any[]) => mockFrom(...args),
    rpc: vi.fn(() => Promise.resolve({ data: null, error: null })),
    channel: vi.fn(() => {
      const ch: any = { on: vi.fn(() => ch), subscribe: vi.fn(() => ch) };
      return ch;
    }),
    removeChannel: vi.fn(),
    auth: {
      getUser: vi.fn(() => Promise.resolve({ data: { user: { id: "u-cap-10" } }, error: null })),
      getSession: vi.fn(() => Promise.resolve({ data: { session: { user: { id: "u-cap-10", email: "hml.ambulante@ubt.com.br" } } }, error: null })),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      signOut: vi.fn(() => Promise.resolve({ error: null })),
    },
  },
}));

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({ context: mockAccessCtxRef.current, loading: false, refresh: vi.fn() }),
  clearAccessContextCache: vi.fn(),
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => mockCurrentUserRef.current,
  setCurrentUid: vi.fn(),
}));

vi.mock("@/hooks/useActivationStatus", () => ({
  useActivationStatus: () => ({
    status: { user_id: "u-cap-10" },
    hasPixKey: true,
    step3MpDone: true,
    welcomeModalSeenAt: "2026-12-01T00:00:00Z",
    hasGodparentCommission: false,
    godparentCommissionTotal: 0,
    refresh: vi.fn(),
  }),
}));

vi.mock("@/hooks/useHomeOnlineProviderCounts", () => ({
  useHomeOnlineProviderCounts: () => ({ counts: {}, loaded: true }),
  getOnlineCountForVertical: () => 0,
}));

vi.mock("@/components/notifications/InAppNotificationBell", () => ({
  default: () => null,
}));

import { isVerticalEnabled } from "@/config/verticalFlags";
import { VerticalFlagsProvider } from "@/hooks/useVerticalFlags";
import VerticalRouteGuard from "@/components/VerticalRouteGuard";
import AppHome, { getVisibleServices } from "@/pages/AppHome";
import PrestadorHome from "@/pages/PrestadorHome";
import { AdminLayout } from "@/layouts/AdminLayout";
import { FEEDBACK_APP_VERSION, FEEDBACK_SW_VERSION } from "@/lib/feedbackContextTracker";

function makeChain(rows: any[] = []) {
  const ch: any = {
    select: vi.fn(() => ch),
    eq: vi.fn(() => ch),
    in: vi.fn(() => ch),
    order: vi.fn(() => ch),
    limit: vi.fn(() => ch),
    maybeSingle: vi.fn(() => Promise.resolve({ data: rows[0] ?? null, error: null })),
    single: vi.fn(() => Promise.resolve({ data: rows[0] ?? null, error: null })),
    then: (resolve: any) => Promise.resolve({ data: rows, error: null }).then(resolve),
  };
  return ch;
}

describe("v1.54.2 — Trava 'Em breve' na categoria Barcos (App Comprar, App Vender, Rotas Diretas e Admin Sidebar)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem("ubt_onboarded_cliente", "true");
    localStorage.setItem("ubt_onboarded_prestador", "true");
    mockFrom.mockImplementation(() => makeChain([]));
  });

  it("1. verticalFlags marca barcos como desabilitada ('Em breve') em HML e PROD e AppHome desabilita o card sem navegar", () => {
    expect(
      isVerticalEnabled("barcos", {
        hostname: "ubt-homologacao.vercel.app",
        supabaseUrl: "https://xqujubbqcfqxkfczbidq.supabase.co",
        envOverrides: {},
      }),
    ).toBe(false);
    expect(
      isVerticalEnabled("barcos", {
        hostname: "ubtservicos.vercel.app",
        supabaseUrl: "https://bfqidoduceusbqlnrsol.supabase.co",
        envOverrides: {},
      }),
    ).toBe(false);

    const services = getVisibleServices();
    const barcosItem = services.find((s) => s.label === "Barcos");
    expect(barcosItem).toBeDefined();
    expect(barcosItem?.available).toBe(false);
    expect(barcosItem?.to).toBeUndefined();

    render(
      <MemoryRouter initialEntries={["/app/home"]}>
        <VerticalFlagsProvider>
          <Routes>
            <Route path="/app/home" element={<AppHome />} />
            <Route path="/app/barcos" element={<div>NAO_DEVIA_ABRIR</div>} />
          </Routes>
        </VerticalFlagsProvider>
      </MemoryRouter>,
    );

    const barcosCard = screen.getByTestId("app-service-card-barcos") as HTMLButtonElement;
    expect(barcosCard.disabled).toBe(true);
    fireEvent.click(barcosCard);
    expect(screen.queryByText("NAO_DEVIA_ABRIR")).toBeNull();
  });

  it("2. PrestadorHome exibe Barcos bloqueado como 'Em breve' mesmo quando o usuário possui embarcações no banco", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "barco_embarcacoes") {
        return makeChain([{ id: "boat-1", kyc_status: "approved", is_online: true }]);
      }
      return makeChain([]);
    });

    render(
      <MemoryRouter initialEntries={["/app/prestador/home"]}>
        <VerticalFlagsProvider>
          <PrestadorHome />
        </VerticalFlagsProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      const oppBtn = screen.getByTestId("prestador-opportunity-barcos") as HTMLButtonElement;
      expect(oppBtn.disabled).toBe(true);
      expect(oppBtn.getAttribute("data-coming-soon")).toBe("true");
    });
    expect(screen.queryByTestId("prestador-active-card-barco")).toBeNull();
  });

  it("3. VerticalRouteGuard redireciona acessos diretos a /app/barcos, /app/vender/barcos e /admin/barcos enquanto Barcos está em 'Em breve'", () => {
    const { unmount } = render(
      <MemoryRouter initialEntries={["/app/barcos"]}>
        <VerticalFlagsProvider>
          <Routes>
            <Route
              path="/app/barcos"
              element={
                <VerticalRouteGuard vertical="barcos" redirectTo="/app/home">
                  <div>BARCOS_COMPRAR_BLOQUEADO</div>
                </VerticalRouteGuard>
              }
            />
            <Route path="/app/home" element={<div>REDIRECIONADO_COMPRAR</div>} />
          </Routes>
        </VerticalFlagsProvider>
      </MemoryRouter>,
    );
    expect(screen.getByText("REDIRECIONADO_COMPRAR")).toBeInTheDocument();
    expect(screen.queryByText("BARCOS_COMPRAR_BLOQUEADO")).toBeNull();
    unmount();

    const { unmount: unmount2 } = render(
      <MemoryRouter initialEntries={["/app/vender/barcos"]}>
        <VerticalFlagsProvider>
          <Routes>
            <Route
              path="/app/vender/barcos"
              element={
                <VerticalRouteGuard vertical="barcos" redirectTo="/app/prestador/home">
                  <div>BARCOS_VENDER_BLOQUEADO</div>
                </VerticalRouteGuard>
              }
            />
            <Route path="/app/prestador/home" element={<div>REDIRECIONADO_VENDER</div>} />
          </Routes>
        </VerticalFlagsProvider>
      </MemoryRouter>,
    );
    expect(screen.getByText("REDIRECIONADO_VENDER")).toBeInTheDocument();
    expect(screen.queryByText("BARCOS_VENDER_BLOQUEADO")).toBeNull();
    unmount2();

    render(
      <MemoryRouter initialEntries={["/admin/barcos"]}>
        <VerticalFlagsProvider>
          <Routes>
            <Route
              path="/admin/barcos"
              element={
                <VerticalRouteGuard vertical="barcos" redirectTo="/admin">
                  <div>BARCOS_ADMIN_BLOQUEADO</div>
                </VerticalRouteGuard>
              }
            />
            <Route path="/admin" element={<div>REDIRECIONADO_ADMIN</div>} />
          </Routes>
        </VerticalFlagsProvider>
      </MemoryRouter>,
    );
    expect(screen.getByText("REDIRECIONADO_ADMIN")).toBeInTheDocument();
    expect(screen.queryByText("BARCOS_ADMIN_BLOQUEADO")).toBeNull();
  });

  it("4. AdminLayout exibe selo amarelo 'Em breve' em Barcos, impede expansão do submenu e preserva todos os arquivos do módulo + SW v94", () => {
    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <VerticalFlagsProvider>
          <AdminLayout>
            <div>Admin</div>
          </AdminLayout>
        </VerticalFlagsProvider>
      </MemoryRouter>,
    );

    const badge = screen.getByTestId("admin-nav-badge-barcos");
    expect(badge.textContent?.trim()).toBe("Em breve");

    // Clicar em Barcos NÃO expande o submenu enquanto flag estiver em 'Em breve'
    const barcosGroupBtn = screen
      .getByTestId("admin-nav-group-barcos")
      .querySelector("button") as HTMLButtonElement;
    fireEvent.click(barcosGroupBtn);
    expect(screen.queryByText("Embarcações & KYC")).toBeNull();
    expect(screen.queryByText("Mapa Operacional")).toBeNull();

    // Código de Barcos 100% preservado para futura ativação
    for (const rel of [
      "src/lib/barcosCatalog.ts",
      "src/pages/BarcosDiscoveryPage.tsx",
      "src/pages/prestador/PrestadorBarcosPage.tsx",
      "src/pages/admin/AdminBarcosDashboardPage.tsx",
      "src/pages/admin/AdminBarcosEmbarcacoesPage.tsx",
      "src/pages/admin/AdminBarcosRoteirosPage.tsx",
      "src/pages/admin/AdminBarcosReservasPage.tsx",
      "src/pages/admin/AdminBarcosMapaPage.tsx",
    ]) {
      expect(fs.existsSync(path.resolve(process.cwd(), rel))).toBe(true);
    }

    // SW v94
    const swSrc = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf8");
    expect(swSrc).toContain("ubt-v97-prod-20261221");
    expect(FEEDBACK_APP_VERSION).toBe("v1.55.1");
    expect(FEEDBACK_SW_VERSION).toBe("v97");
  });
});
