import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  currentUser: {
    uid: "user-home-1",
    name: "Cliente Ubatuba",
    email: "morador@ubatuba.com.br",
    role: "tomador",
    status: "active",
    isLoading: false,
  },
  isProductionEnvValue: true,
}));

function buildChain(rows: any[] = []) {
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    or: () => chain,
    order: () => chain,
    limit: () => chain,
    maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
    single: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
    then: (resolve: any, reject?: any) =>
      Promise.resolve({ data: rows, error: null }).then(resolve, reject),
  };
  return chain;
}

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: (...args: any[]) => mocks.rpc(...args),
    from: (...args: any[]) => mocks.from(...args),
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
      signOut: vi.fn().mockResolvedValue({}),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
    channel: () => ({
      on: function () {
        return this;
      },
      subscribe: () => ({}),
    }),
    removeChannel: vi.fn(),
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => mocks.currentUser,
  setCurrentUid: vi.fn(),
}));

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({
    context: {
      user_id: mocks.currentUser.uid,
      email: mocks.currentUser.email,
      global_role: "usuario",
      is_cnpj: false,
      memberships: [],
      establishment_memberships: [],
    },
    loading: false,
    refresh: vi.fn(),
  }),
  clearAccessContextCache: vi.fn(),
}));

vi.mock("@/hooks/useActivationStatus", () => ({
  useActivationStatus: () => ({
    status: { user_id: mocks.currentUser.uid },
    hasPixKey: true,
    welcomeModalSeenAt: "2026-12-15T08:00:00Z",
    hasGodparentCommission: false,
    godparentCommissionTotal: 0,
    refresh: vi.fn(),
  }),
  clearActivationStatusCache: vi.fn(),
}));

vi.mock("@/hooks/useVerticalFlags", () => ({
  useVerticalFlags: () => ({
    isVerticalActive: (v: string) =>
      !["pets", "beleza", "casa_reparos", "esportes_bem_estar"].includes(v),
    hasFlagOverride: () => false,
  }),
}));

vi.mock("@/components/notifications/InAppNotificationBell", () => ({
  default: () => <div data-testid="mock-bell" />,
}));

vi.mock("@/components/ActivationNextStepCard", () => ({
  ActivationNextStepCard: () => null,
}));

vi.mock("@/components/AreaSwitcherDropdown", () => ({
  AreaSwitcherDropdown: () => null,
}));

vi.mock("@/config/verticalFlags", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/config/verticalFlags")>();
  return {
    ...actual,
    isProductionEnv: () => mocks.isProductionEnvValue,
  };
});

import AppHome from "@/pages/AppHome";
import {
  getOnlineCountForVertical,
  normalizeHomeOnlineCounts,
} from "@/hooks/useHomeOnlineProviderCounts";

describe("v1.47.1 — Contador discreto de prestadores/estabelecimentos online nos cards da Home", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem("ubt_onboarded_cliente", "true");
    localStorage.setItem("ubt_tour_completed_cliente", "true");
    localStorage.setItem("tour_completed", "true");
    mocks.isProductionEnvValue = true;
    mocks.from.mockImplementation(() => buildChain([]));
    mocks.rpc.mockImplementation((fnName: string) => {
      if (fnName === "get_home_online_provider_counts") {
        // Retorna thenable sem .catch() (como PostgrestFilterBuilder real)
        return {
          then: (resolve: any) =>
            resolve({
              data: {
                pizzas: 3,
                adegas: 0,
                diaristas: 2,
                mototaxi: 5,
                carros: 0,
                ambulantes: 1,
                coco: 1,
                arte_cultura: 0,
              },
              error: null,
            }),
        };
      }
      return Promise.resolve({ data: null, error: null });
    });
  });

  it("1. Renderiza '{count} online' em verde discreto quando > 0 e '0 online' neutro quando === 0 nas categorias ativas, e omite nas categorias 'Em breve'", async () => {
    render(
      <MemoryRouter initialEntries={["/app/home"]}>
        <AppHome />
      </MemoryRouter>,
    );

    await waitFor(() => {
      const pizzasCounter = screen.getByTestId("app-service-online-count-pizzas");
      expect(pizzasCounter).toHaveTextContent("3 online");
      expect(pizzasCounter).toHaveAttribute("data-online-state", "active");
      expect(pizzasCounter.innerHTML).toContain("bg-emerald-400");
      expect(pizzasCounter.innerHTML).toContain("text-emerald-300/90");
    });

    const adegasCounter = screen.getByTestId("app-service-online-count-adegas");
    expect(adegasCounter).toHaveTextContent("0 online");
    expect(adegasCounter).toHaveAttribute("data-online-state", "zero");
    expect(adegasCounter.innerHTML).toContain("bg-zinc-600");
    expect(adegasCounter.innerHTML).toContain("text-zinc-500");

    expect(screen.getByTestId("app-service-online-count-mototaxi")).toHaveTextContent("5 online");
    expect(screen.getByTestId("app-service-online-count-diaristas")).toHaveTextContent("2 online");
    expect(screen.getByTestId("app-service-online-count-ambulantes")).toHaveTextContent("1 online");
    expect(screen.getByTestId("app-service-online-count-carros")).toHaveTextContent("0 online");

    // v1.55.1: Arte & Cultura e Côco & Cia NÃO devem exibir contador "N online"
    expect(screen.queryByTestId("app-service-online-count-coco-cia")).not.toBeInTheDocument();
    expect(screen.queryByTestId("app-service-online-count-arte-cultura")).not.toBeInTheDocument();
    expect(screen.getByTestId("app-service-card-coco-cia").textContent?.toLowerCase()).not.toContain("online");
    expect(screen.getByTestId("app-service-card-arte-cultura").textContent?.toLowerCase()).not.toContain("online");

    // Verticais "Em breve" NÃO devem renderizar contador de online
    expect(screen.queryByTestId("app-service-online-count-beleza")).not.toBeInTheDocument();
    expect(screen.queryByTestId("app-service-online-count-casa-reparos")).not.toBeInTheDocument();
    expect(screen.queryByTestId("app-service-online-count-esportes-bem-estar")).not.toBeInTheDocument();
    expect(screen.queryByTestId("app-service-online-count-pets")).not.toBeInTheDocument();

    // Em Produção para usuário comum, solicita p_include_test: false
    expect(mocks.rpc).toHaveBeenCalledWith("get_home_online_provider_counts", {
      p_include_test: false,
    });
  });

  it("2. Falha graciosa: não quebra a Home se get_home_online_provider_counts rejeitar ou falhar, e hook não utiliza .rpc(...).catch(", async () => {
    mocks.rpc.mockImplementation((fnName: string) => {
      if (fnName === "get_home_online_provider_counts") {
        return Promise.reject(new Error("rpc_network_offline"));
      }
      return Promise.resolve({ data: null, error: null });
    });

    render(
      <MemoryRouter initialEntries={["/app/home"]}>
        <AppHome />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("app-home-services-grid")).toBeInTheDocument();
    });
    // Sem dados válidos, mantém slot discreto vazio sem inventar contagem
    expect(screen.getByTestId("app-service-online-count-pizzas")).toHaveTextContent("");

    const hookSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/hooks/useHomeOnlineProviderCounts.ts"),
      "utf8",
    );
    expect(hookSrc).not.toMatch(/\.rpc\([^)]*\)\s*\.catch\s*\(/);
    expect(hookSrc).toContain('rpc("get_home_online_provider_counts"');
    expect(hookSrc).toContain("visibilitychange");
    expect(hookSrc).toContain("45_000");

    // Helpers puros
    const norm = normalizeHomeOnlineCounts({ pizzas: 2.9, adegas: -3, coco: 1 });
    expect(norm).toEqual({
      pizzas: 2,
      adegas: 0,
      diaristas: 0,
      mototaxi: 0,
      carros: 0,
      ambulantes: 0,
      coco: 1,
      arte_cultura: 0,
    });
    expect(getOnlineCountForVertical(norm, "coco_cia")).toBe(1);
    expect(getOnlineCountForVertical(norm, "pets")).toBeNull();
  });

  it("3. Contrato da migration DDL pura 20261215020000 e alinhamento do SW v74", () => {
    const migPath = path.resolve(
      process.cwd(),
      "supabase/migrations/20261215020000_home_online_providers_count_rpc.sql",
    );
    const sql = fs.readFileSync(migPath, "utf8");

    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.get_home_online_provider_counts");
    expect(sql).toContain("SECURITY DEFINER");
    expect(sql).toContain("fepasantander@gmail.com");
    expect(sql).toContain("coalesce(pp.is_teste, false) = false");
    expect(sql).toContain("coalesce(pa.is_teste, false) = false");
    expect(sql).toContain("coalesce(dp.is_teste, false) = false");
    expect(sql).toContain("coalesce(u.is_teste, false) = false");
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.get_home_online_provider_counts(boolean) TO authenticated, anon, service_role");
    expect(sql).toContain("NOTIFY pgrst, 'reload schema'");
    expect(sql).not.toMatch(/INSERT\s+INTO/i);

    const swSrc = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf8");
    const htmlSrc = fs.readFileSync(path.resolve(process.cwd(), "index.html"), "utf8");
    expect(swSrc).toContain("ubt-v102-prod-20261222");
    expect(htmlSrc).toContain("sw.js?v=20261222_v102");
  });
});
