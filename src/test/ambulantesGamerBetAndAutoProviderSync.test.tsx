import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return {
    ...actual,
    useNavigate: () => mocks.navigate,
  };
});

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (...args: any[]) => mocks.from(...args),
    rpc: (...args: any[]) => mocks.rpc(...args),
    channel: () => ({ on: () => ({ subscribe: () => ({}) }) }),
    removeChannel: vi.fn(),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "u-admin" } } }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "amb-user-1",
    name: "João Ambulante",
    email: "joao@ubt.app",
    role: "prestador",
    isLoading: false,
  }),
}));

vi.mock("@/lib/geoService", () => ({
  reverseGeocode: vi.fn().mockResolvedValue("Praia Grande, Ubatuba - SP"),
}));

vi.mock("@/components/UBTMap", () => ({
  default: ({ children }: any) => <div data-testid="ubt-map-stub">{children}</div>,
  isValidLatLng: () => true,
}));

vi.mock("@vis.gl/react-google-maps", () => ({
  AdvancedMarker: ({ children }: any) => <div>{children}</div>,
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

import AmbulantesDiscoveryPage from "@/pages/AmbulantesDiscoveryPage";
import AmbulantesOnlinePage from "@/pages/AmbulantesOnlinePage";
import { AssociationCollaboratorsPanel } from "@/components/admin/AssociationCollaboratorsPanel";
import type { AccessContextData } from "@/lib/accessControl";

function buildChain(result: { data?: any; error?: any } = {}) {
  const promise = Promise.resolve({ data: result.data ?? null, error: result.error ?? null });
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    gt: () => chain,
    gte: () => chain,
    order: () => chain,
    upsert: () => promise,
    maybeSingle: () => promise,
    single: () => promise,
    then: (resolve: any, reject: any) => promise.then(resolve, reject),
  };
  return chain;
}

describe("v1.22.1 — Ambulantes Categorias + Dark Gamer/Bet + Clearance nav-bottom + Auto Provider Sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("1. AmbulantesDiscoveryPage exibe 'O que você deseja?' exclusivamente com categorias, oculta Sorvetes, usa Dark Gamer/Bet e navega para /app/ambulantes/categoria/:slug", async () => {
    mocks.from.mockImplementation((table: string) => {
      if (table === "ambulante_cardapios_padrao") {
        return buildChain({
          data: [
            { id: "cat-bebidas", name: "Bebidas", emoji: "🥤", status: "Ativo" },
            { id: "cat-acai", name: "Açaí", emoji: "🍧", status: "Ativo" },
            { id: "cat-sorvete", name: "Sorvetes", emoji: "🍦", status: "Ativo" },
          ],
        });
      }
      return buildChain({ data: [] });
    });

    render(
      <MemoryRouter initialEntries={["/app/ambulantes"]}>
        <AmbulantesDiscoveryPage />
      </MemoryRouter>,
    );

    const subtitle = await screen.findByTestId("ambulantes-discovery-subtitle");
    expect(subtitle).toHaveTextContent("O que você deseja?");

    // Apenas categorias (sem grade de produtos individuais)
    expect(screen.queryByTestId("ambulantes-products-section")).not.toBeInTheDocument();
    expect(await screen.findByTestId("ambulante-category-card-bebidas")).toBeInTheDocument();
    expect(screen.getByTestId("ambulante-category-card-acai")).toBeInTheDocument();
    expect(screen.queryByText(/Sorvetes/i)).not.toBeInTheDocument();

    // Identidade visual 100% Dark Gamer/Bet (zero azul-marinho legado)
    const root = screen.getByTestId("ambulantes-discovery-root");
    expect(root.className).toContain("bg-[#09090B]");
    expect(root.className).not.toContain("#0B1B3E");
    expect(root.className).not.toContain("bg-slate-900");
    expect(root.className).not.toContain("bg-blue-950");

    // Clique na categoria navega para /app/ambulantes/categoria/:slug
    fireEvent.click(screen.getByTestId("ambulante-category-card-bebidas"));
    expect(mocks.navigate).toHaveBeenCalledWith("/app/ambulantes/categoria/bebidas");
  });

  it("2. AmbulantesOnlinePage usa identidade Dark Gamer/Bet e respiro inferior seguro (pb-32 + safe-area-inset-bottom) acima da BottomNav", async () => {
    mocks.rpc.mockResolvedValue({
      data: {
        user_id: "amb-user-1",
        nome_comercial: "Barraca Neon Praia Grande",
        kyc_status: "approved",
        delivery_fee: 4,
        modalidades: ["entrega", "retirada"],
        praia_referencia: "Praia Grande",
        ponto_referencia: "Posto 2",
      },
      error: null,
    });
    mocks.from.mockImplementation((table: string) => {
      if (table === "ambulante_sessions") {
        return buildChain({ data: { id: "amb-user-1", is_online: true, delivery_fee: 4 } });
      }
      return buildChain({ data: [] });
    });

    render(
      <MemoryRouter initialEntries={["/app/prestador/ambulantes/online"]}>
        <AmbulantesOnlinePage />
      </MemoryRouter>,
    );

    const root = await screen.findByTestId("ambulantes-online-root");
    expect(root.className).toContain("bg-[#09090B]");
    expect(root.className).toContain("min-h-dvh");
    expect(root.className).toContain("overflow-y-auto");
    expect(root.className).toContain("pb-32");
    expect(root.className).toContain("safe-area-inset-bottom");
    expect(root.className).not.toContain("h-screen");
    expect(root.className).not.toContain("overflow-hidden");

    // Auditoria estática: zero azul-marinho legado nas 9 telas de Ambulantes
    const ambulantePages = [
      "src/pages/AmbulantesDiscoveryPage.tsx",
      "src/pages/AmbulantesCategoriaAmbulantesPage.tsx",
      "src/pages/AmbulanteCatalogPage.tsx",
      "src/pages/AmbulanteCarrinhoPage.tsx",
      "src/pages/AmbulantePedidoPage.tsx",
      "src/pages/AmbulantesOnlinePage.tsx",
      "src/pages/AmbulantesCatalogoPage.tsx",
      "src/pages/AmbulantesOnboardingPage.tsx",
      "src/pages/AmbulantesGerenciarPedidoPage.tsx",
    ];
    for (const rel of ambulantePages) {
      const src = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
      expect(src).not.toMatch(/#0B1B3E|#0A1628|#0B132B|#0F172A|bg-slate-900|bg-blue-950/i);
    }
  });

  it("3. AssociationCollaboratorsPanel exibe prestadores sem associação vinculada com badge 'Sem associação vinculada' nos filtros Todos e Prestador", async () => {
    const superAdminCtx: AccessContextData = {
      user_id: "u-super",
      email: "ubt.servicos@gmail.com",
      nome: "Super Admin",
      tipo_pessoa: "PF",
      is_cnpj: false,
      global_role: "super_admin",
      has_admin_access: true,
      has_app_access: true,
      memberships: [],
      pending_unlink_requests: [],
    };

    mocks.rpc.mockImplementation((fn: string) => {
      if (fn === "admin_list_association_collaborators") {
        return Promise.resolve({
          data: {
            associacao: null,
            caller_effective_role: "super_admin",
            collaborators: [
              {
                membership_id: "mem-amb-unlinked",
                user_id: "u-amb-1",
                nome: "Carlos Ambulante Autônomo",
                email: "carlos.amb@ubt.app",
                cpf: "111.222.333-44",
                telefone: "(12) 99888-7777",
                role: "prestador",
                associacao_id: null,
                associacao_nome: null,
                kyc_status: "approved",
                created_at: "2026-12-04T12:00:00Z",
              },
              {
                membership_id: "mem-amb-gestao",
                user_id: "u-amb-gest",
                nome: "Ana Gestora",
                email: "ana@assoc.org",
                cpf: "222.333.444-55",
                telefone: "(12) 99777-6666",
                role: "gestao",
                associacao_id: "assoc-amb-1",
                associacao_nome: "Associação Praia Grande",
                kyc_status: null,
                created_at: "2026-12-01T12:00:00Z",
              },
            ],
            unlink_requests: [],
            associations_options: [
              { id: "assoc-amb-1", nome: "Associação Praia Grande", categoria: "ambulantes" },
            ],
          },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    render(
      <MemoryRouter>
        <AssociationCollaboratorsPanel
          categoria="ambulantes"
          title="Colaboradores — Ambulantes"
          accessContextOverride={superAdminCtx}
        />
      </MemoryRouter>,
    );

    // Visível no filtro padrão "Todos"
    expect(await screen.findByText("Carlos Ambulante Autônomo")).toBeInTheDocument();
    expect(screen.getByTestId("collab-unlinked-badge-u-amb-1")).toHaveTextContent(
      "Sem associação vinculada",
    );
    expect(screen.getByTestId("collab-kyc-badge-u-amb-1")).toHaveTextContent("KYC Aprovado");
    expect(screen.getByText("Ana Gestora")).toBeInTheDocument();

    // Filtro "Prestador": mantém o autônomo sem associação e oculta Gestão
    fireEvent.click(screen.getByRole("button", { name: "Prestador" }));
    expect(screen.getByText("Carlos Ambulante Autônomo")).toBeInTheDocument();
    expect(screen.getByTestId("collab-unlinked-badge-u-amb-1")).toBeInTheDocument();
    expect(screen.queryByText("Ana Gestora")).not.toBeInTheDocument();

    // Filtro "Gestão": oculta Prestador autônomo
    fireEvent.click(screen.getByRole("button", { name: "Gestão" }));
    expect(screen.queryByText("Carlos Ambulante Autônomo")).not.toBeInTheDocument();
    expect(screen.getByText("Ana Gestora")).toBeInTheDocument();
  });

  it("4. Contrato SQL da migration 20261204233000 cobre associacao_id nullable para prestador, 5 triggers, proteção contra rebaixamento, backfill e RPC global", () => {
    const sql = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261204233000_auto_persist_providers_in_category_memberships.sql",
      ),
      "utf8",
    );

    expect(sql).toContain("ALTER COLUMN associacao_id DROP NOT NULL");
    expect(sql).toContain("association_memberships_assoc_or_prestador_check");
    expect(sql).toContain("CHECK (associacao_id IS NOT NULL OR role = 'prestador')");
    expect(sql).toContain("sync_provider_category_membership");
    expect(sql).toContain("trg_sync_provider_ambulante_membership");
    expect(sql).toContain("trg_sync_provider_mototaxi_membership");
    expect(sql).toContain("trg_sync_provider_carro_membership");
    expect(sql).toContain("trg_sync_provider_diarista_membership");
    expect(sql).toContain("trg_sync_provider_coco_membership");
    expect(sql).toContain("IF v_existing.role IN ('gestao', 'gerencia', 'colaborador') THEN");
    expect(sql).toContain("m.role IN ('gestao', 'gerencia', 'colaborador')");
    expect(sql).toContain("'associacao_nome'");
    expect(sql).toContain("'kyc_status'");
    expect(sql).toContain("NOTIFY pgrst, 'reload schema'");
  });
});
