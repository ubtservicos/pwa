import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const mockNavigate = vi.fn();
const mockFrom = vi.fn();

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (table: string) => mockFrom(table),
    rpc: vi.fn().mockResolvedValue({ data: [], error: null }),
    channel: () => ({ on: () => ({ subscribe: () => ({}) }) }),
    removeChannel: vi.fn(),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "user-1" } } }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      signOut: vi.fn(),
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "user-1",
    name: "Maria Ubatuba",
    email: "maria@ubt.app",
    role: "tomador",
    status: "active",
    isLoading: false,
    kycStatus: "none",
    carroKycStatus: "none",
    ambulanteKycStatus: "none",
    diaristaKycStatus: "none",
  }),
  setCurrentUid: vi.fn(),
}));

vi.mock("@/hooks/useTheme", () => ({
  useTheme: () => ({
    bg: "#09090B",
    surface: "#121215",
    border: "#27272A",
    text: "#FFFFFF",
    subtle: "#A1A1AA",
    muted: "#71717A",
  }),
}));

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({
    context: {
      user_id: "super-1",
      email: "admin@ubt.app",
      nome: "Super Admin",
      tipo_pessoa: "PF",
      is_cnpj: false,
      global_role: "super_admin",
      has_admin_access: true,
      has_app_access: true,
      memberships: [],
      pending_unlink_requests: [],
    },
    loading: false,
    error: null,
    refresh: vi.fn(),
  }),
  clearAccessContextCache: vi.fn(),
}));

vi.mock("@/components/app/GuidedOnboarding", () => ({ default: () => null }));
vi.mock("@/components/notifications/InAppNotificationBell", () => ({ default: () => null }));
vi.mock("@/components/ActivationNextStepCard", () => ({ ActivationNextStepCard: () => null }));
vi.mock("@/components/AreaSwitcherDropdown", () => ({ AreaSwitcherDropdown: () => null }));
vi.mock("@/components/prestador/MototaxiIncomingRideListener", () => ({ default: () => null }));
vi.mock("@/components/prestador/CarroIncomingRideListener", () => ({ default: () => null }));

import * as verticalFlags from "@/config/verticalFlags";
import { AdminLayout, ARTE_CULTURA_NAV_ITEMS, PETS_NAV_ITEMS } from "@/layouts/AdminLayout";
import AppHome, { getVisibleServices } from "@/pages/AppHome";
import PrestadorHome from "@/pages/PrestadorHome";
import AdminVerticalScaffoldDashboardPage from "@/pages/admin/AdminVerticalScaffoldDashboardPage";
import {
  ASSOCIATION_CATEGORIES,
  normalizeAssociationCategory,
  getAssociationCategoryRoute,
} from "@/lib/accessControl";

function makeChain(rows: any[] = []) {
  const ch: any = {
    select: vi.fn(() => ch),
    eq: vi.fn(() => ch),
    in: vi.fn(() => ch),
    order: vi.fn(() => ch),
    limit: vi.fn(() => ch),
    maybeSingle: vi.fn(() => Promise.resolve({ data: null, error: null })),
    single: vi.fn(() => Promise.resolve({ data: null, error: null })),
    then: (resolve: any) => Promise.resolve({ data: rows, error: null }).then(resolve),
  };
  return ch;
}

describe("v1.30.0 — Sidebar Admin com Divisores + 11 Categorias A→Z + Arte & Cultura (Social 0% Taxa) + Pets + Contraste Invertido na Home", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    localStorage.setItem("ubt_onboarded_cliente", "true");
    localStorage.setItem("ubt_onboarded_prestador", "true");
    mockFrom.mockImplementation(() => makeChain([]));
  });

  it("1. AdminLayout renderiza divisor superior antes das Categorias, ordena exatamente as 11 categorias em A→Z e insere divisor inferior isolando Wiki", () => {
    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <AdminLayout>
          <div>Conteúdo Admin</div>
        </AdminLayout>
      </MemoryRouter>,
    );

    expect(screen.getByTestId("admin-sidebar-divider-top")).toBeTruthy();
    expect(screen.getByTestId("admin-sidebar-divider-bottom")).toBeTruthy();

    const catSection = screen.getByTestId("admin-sidebar-categories-section");
    const renderedTitles = Array.from(
      catSection.querySelectorAll('[data-testid^="admin-nav-group-"] > button > div > span:first-of-type'),
    ).map((el) => el.textContent?.trim());

    expect(renderedTitles).toEqual([
      "Adegas",
      "Ambulantes",
      "Arte & Cultura",
      "Barcos",
      "Carros",
      "Casa & Reparos",
      "Coleta Seletiva",
      "Diaristas",
      "Esportes & Bem-estar",
      "Mototaxistas",
      "Pets",
      "Pizzas",
    ]);

    // Badge 'Em breve' presente APENAS nas 3 futuras: Casa & Reparos, Esportes & Bem-estar e Pets (Arte & Cultura v1.31.0; Barcos lançado oficialmente na v1.56.0)
    for (const id of ["casa_reparos", "esportes_bem_estar", "pets"]) {
      expect(screen.getByTestId(`admin-nav-badge-${id}`).textContent?.trim()).toBe("Em breve");
    }
    for (const id of ["adegas", "ambulantes", "arte_cultura", "barcos", "carros", "coleta_seletiva", "diaristas", "mototaxi", "pizzas"]) {
      expect(screen.queryByTestId(`admin-nav-badge-${id}`)).toBeNull();
    }

    expect(ARTE_CULTURA_NAV_ITEMS.map((i) => i.path)).toEqual([
      "/admin/arte-cultura/dashboard",
      "/admin/arte-cultura/colaboradores",
    ]);
    expect(PETS_NAV_ITEMS.map((i) => i.path)).toEqual([
      "/admin/pets/dashboard",
      "/admin/pets/estabelecimentos",
      "/admin/pets/profissionais",
      "/admin/pets/kyc",
      "/admin/pets/operacoes",
      "/admin/pets/comunidade",
      "/admin/pets/colaboradores",
    ]);
    expect(ASSOCIATION_CATEGORIES).toContain("arte_cultura");
    expect(ASSOCIATION_CATEGORIES).toContain("pets");
    expect(normalizeAssociationCategory("arte-cultura")).toBe("arte_cultura");
    expect(normalizeAssociationCategory("pet")).toBe("pets");
    expect(getAssociationCategoryRoute("arte_cultura")).toBe("/admin/arte-cultura/dashboard");
    expect(getAssociationCategoryRoute("pets")).toBe("/admin/pets/dashboard");
  });

  it("2. AppHome aplica contraste invertido (verde bets #00E676 + escuro #09090B, sem label 'Responsabilidade Social') em Côco & Cia e Arte & Cultura e preserva ordem alfabética exata em PROD e HML", () => {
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

    expect(verticalFlags.isVerticalEnabled("arte_cultura", prodCtx)).toBe(true);
    expect(verticalFlags.isVerticalEnabled("arte_cultura", hmlCtx)).toBe(true);
    expect(verticalFlags.isVerticalEnabled("pets", prodCtx)).toBe(false);
    expect(verticalFlags.isVerticalEnabled("pets", hmlCtx)).toBe(false);

    // Ordem Produção (v1.31.0: Arte & Cultura ativa)
    vi.spyOn(verticalFlags, "isVerticalEnabled").mockImplementation(
      (v) => v !== "diaristas" && v !== "pets",
    );
    const prodServices = getVisibleServices();
    expect(prodServices.filter((s) => s.available).map((s) => s.label)).toEqual([
      "Adegas",
      "Ambulantes",
      "Arte & Cultura",
      "Barcos",
      "Carros",
      "Côco & Cia",
      "Mototaxi",
      "Pizzas",
    ]);
    expect(prodServices.filter((s) => !s.available).map((s) => s.label)).toEqual([
      "Beleza",
      "Casa & Reparos",
      "Diaristas",
      "Esportes & Bem-estar",
      "Pets",
    ]);

    render(
      <MemoryRouter initialEntries={["/app/home"]}>
        <AppHome />
      </MemoryRouter>,
    );

    const cocoCard = screen.getByTestId("app-service-card-coco-cia") as HTMLButtonElement;
    const arteCard = screen.getByTestId("app-service-card-arte-cultura") as HTMLButtonElement;
    const adegasCard = screen.getByTestId("app-service-card-adegas") as HTMLButtonElement;
    const petsCard = screen.getByTestId("app-service-card-pets") as HTMLButtonElement;

    // Inversão de cores nos 2 cards sociais, SEM texto 'Responsabilidade Social' na visão App
    expect(cocoCard.getAttribute("data-social-impact")).toBe("true");
    expect(cocoCard.style.background).toBe("rgb(0, 230, 118)");
    expect(cocoCard.disabled).toBe(false);

    expect(arteCard.getAttribute("data-social-impact")).toBe("true");
    expect(arteCard.style.background).toBe("rgb(0, 230, 118)");
    expect(arteCard.disabled).toBe(false);
    expect(document.body.textContent).not.toContain("Responsabilidade Social");

    // Cards comerciais mantêm fundo escuro (não verde bets)
    expect(adegasCard.getAttribute("data-social-impact")).toBe("false");
    expect(adegasCard.style.background).not.toBe("rgb(0, 230, 118)");
    expect(petsCard.getAttribute("data-social-impact")).toBe("false");
    expect(petsCard.disabled).toBe(true);
  });

  it("3. PrestadorHome exibe Arte & Cultura ativa em Mais Oportunidades e mantém Pets bloqueada como 'Em breve'", () => {
    vi.spyOn(verticalFlags, "isVerticalEnabled").mockImplementation(
      (v) => v !== "diaristas" && v !== "pets",
    );

    render(
      <MemoryRouter>
        <PrestadorHome />
      </MemoryRouter>,
    );

    const arteBtn = screen.getByTestId("prestador-opportunity-arte_cultura") as HTMLButtonElement;
    const petsBtn = screen.getByTestId("prestador-opportunity-pets") as HTMLButtonElement;
    expect(arteBtn.disabled).toBe(false);
    expect(arteBtn.getAttribute("data-coming-soon")).toBe("false");
    expect(petsBtn.disabled).toBe(true);
    expect(petsBtn.getAttribute("data-coming-soon")).toBe("true");
  });

  it("4. AdminVerticalScaffoldDashboardPage para Arte & Cultura exibe destaque Zero intermediação financeira UBT, eventos publicados, denúncias e contrato SQL v1.30.0", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "arte_cultura_eventos") {
        return makeChain([
          { id: "e1", status: "published" },
          { id: "e2", status: "published" },
        ]);
      }
      if (table === "arte_cultura_denuncias") {
        return makeChain([{ id: "r1", status: "open" }]);
      }
      return makeChain([]);
    });

    render(
      <MemoryRouter>
        <AdminVerticalScaffoldDashboardPage
          categoria="arte_cultura"
          title="Arte & Cultura"
          subtitle="Agenda cultural aberta"
          providerTable="arte_cultura_organizacoes"
          collaboratorsPath="/admin/arte-cultura/colaboradores"
          isLiveInApp
          isSocialNonProfit
        />
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("vertical-social-badge-arte_cultura")).toBeTruthy();
    expect(screen.getByTestId("vertical-live-badge-arte_cultura").textContent).toContain("ATIVA NO APP");
    await waitFor(() => {
      expect(screen.getByTestId("kpi-published-events-arte_cultura").textContent).toContain("2");
      expect(screen.getByTestId("kpi-open-reports-arte_cultura").textContent).toContain("1");
    });

    const sqlSrc = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261205080000_scaffold_arte_cultura_and_pets_verticals.sql",
      ),
      "utf8",
    );
    expect(sqlSrc).toContain("CREATE TABLE IF NOT EXISTS public.arte_cultura_organizacoes");
    expect(sqlSrc).toContain("CREATE TABLE IF NOT EXISTS public.arte_cultura_doacoes");
    expect(sqlSrc).toContain("CHECK (taxa_plataforma_ubt = 0)");
    expect(sqlSrc).toContain("CREATE TABLE IF NOT EXISTS public.prestador_pet");
    expect(sqlSrc).toContain("sync_provider_category_membership(NEW.user_id, 'arte_cultura', NULL)");
    expect(sqlSrc).toContain("sync_provider_category_membership(NEW.user_id, 'pets', NULL)");
    expect(sqlSrc).toContain("NOTIFY pgrst, 'reload schema'");
  });
});
