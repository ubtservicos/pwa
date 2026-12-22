import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  getSession: vi.fn(),
  getUser: vi.fn(),
  currentUser: {
    uid: "user-pub-1",
    name: "Visitante Ubatuba",
    email: "morador@ubatuba.com.br",
    role: "tomador",
    sexo: null as string | null,
    isLoading: false,
  },
  accessContext: {
    user_id: "user-admin-1",
    email: "fepasantander@gmail.com",
    global_role: "super_admin",
    is_cnpj: false,
    memberships: [],
    establishment_memberships: [],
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
    gte: () => chain,
    update: () => chain,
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
      getSession: () => mocks.getSession(),
      getUser: () => mocks.getUser(),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => mocks.currentUser,
}));

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({
    context: mocks.accessContext,
    loading: false,
    refresh: vi.fn(),
  }),
  clearAccessContextCache: vi.fn(),
}));

vi.mock("@/components/admin/AdminToast", () => ({
  useAdminToast: () => ({ show: vi.fn() }),
}));

vi.mock("@/hooks/usePizzaInstructionsModal", () => ({
  usePizzaInstructionsModal: () => ({
    isOpen: false,
    openedAutomatically: false,
    openModal: vi.fn(),
    closeModal: vi.fn(),
  }),
}));

vi.mock("@/components/UBTMap", () => ({
  UBTMap: ({ children }: any) => <div data-testid="mock-ubt-map">{children}</div>,
  UBATUBA_CENTER: { lat: -23.4336, lng: -45.0838 },
  isValidLatLng: () => true,
}));

vi.mock("@/config/verticalFlags", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/config/verticalFlags")>();
  return {
    ...actual,
    isProductionEnv: () => mocks.isProductionEnvValue,
  };
});

import { UserWelcomeOnboardModal } from "@/components/funnel/UserWelcomeOnboardModal";
import Index from "@/pages/Index";
import AdminFinanceiroPage from "@/pages/admin/AdminFinanceiroPage";
import PizzasDiscoveryPage from "@/pages/PizzasDiscoveryPage";
import AdminEstabelecimentosPage from "@/pages/admin/AdminEstabelecimentosPage";
import { SHOW_PUBLIC_LOGIN_BUTTON } from "@/config/verticalFlags";
import {
  FOUNDER_TEST_TOGGLE_EMAIL,
  filterAdminRecordsByTestFlag,
  filterStorefrontByTestFlag,
  isFounderTestToggleUser,
} from "@/lib/testModeAccess";
import {
  OFFICIAL_COCO_AGENDA_VERSION,
  OFFICIAL_COCO_BAIRROS_07_2025,
  filterOfficialCocoAgendaEntries,
} from "@/lib/cocoAgendaMatcher";

function walkSrcFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "test" || entry.name === "node_modules") continue;
      out.push(...walkSrcFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe("v1.47.0 — Go-Live, Fix P0 Onboard, Sem Associações Vinculadas, is_teste e Agenda Oficial Côco & Cia", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    mocks.isProductionEnvValue = true;
    mocks.currentUser = {
      uid: "user-pub-1",
      name: "Visitante Ubatuba",
      email: "morador@ubatuba.com.br",
      role: "tomador",
      sexo: null,
      isLoading: false,
    };
    mocks.getSession.mockResolvedValue({ data: { session: null } });
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    mocks.rpc.mockResolvedValue({ data: [], error: null });
    mocks.from.mockImplementation(() => buildChain([]));
  });

  it("1. Varredura global em src/: ZERO ocorrências de .rpc(...).catch( ou .from(...).catch( diretos em Postgrest builders", () => {
    const srcRoot = path.resolve(process.cwd(), "src");
    const files = walkSrcFiles(srcRoot);
    const hits: string[] = [];

    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      const lines = content.split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (/\.(rpc|from)\([^)]*\)\s*\.catch\s*\(/.test(line)) {
          hits.push(`${path.relative(process.cwd(), file)}:${idx + 1}: ${line.trim()}`);
        }
      });
    }

    expect(hits).toEqual([]);
  });

  it("2. Modal Onboard fecha normalmente (CTA e ✕) mesmo quando supabase.rpc retorna thenable SEM .catch(), exibindo copy Go-Live e prévia visual da pílula Informar problemas", async () => {
    // Simula PostgrestFilterBuilder real: thenable com .then(), mas SEM .catch()
    mocks.rpc.mockImplementation(() => ({
      then: (resolve: any) => resolve({ data: null, error: null }),
    }));

    const onCloseCta = vi.fn();
    const onCompletedCta = vi.fn();

    const { rerender } = render(
      <UserWelcomeOnboardModal
        isOpen={true}
        userId="u-onboard-1"
        userName="Felipe"
        onClose={onCloseCta}
        onCompleted={onCompletedCta}
      />,
    );

    expect(screen.getByTestId("welcome-onboard-golive-message")).toBeInTheDocument();
    expect(screen.getByText(/A UBT chegou para valer em Ubatuba!/i)).toBeInTheDocument();
    expect(screen.getByText(/construído por Ubatuba e para Ubatuba!/i)).toBeInTheDocument();

    const preview = screen.getByTestId("welcome-onboard-feedback-preview");
    expect(preview).toHaveTextContent(/Procure este botão no topo da tela:/i);
    expect(preview).toHaveTextContent(/Informar problemas/i);
    expect(preview).toHaveAttribute("aria-hidden", "true");

    // Fechar pelo botão principal Começar a Comprar
    fireEvent.click(screen.getByTestId("welcome-onboard-cta"));
    await waitFor(() => {
      expect(onCloseCta).toHaveBeenCalledTimes(1);
      expect(onCompletedCta).toHaveBeenCalledTimes(1);
    });
    expect(localStorage.getItem("ubt_welcome_seen_u-onboard-1")).toBe("1");

    // Fechar pelo botão ✕ mesmo se a RPC falhar/rejeitar
    mocks.rpc.mockImplementation(() => ({
      then: (_res: any, rej?: any) => (rej ? rej(new Error("network_down")) : undefined),
    }));
    const onCloseX = vi.fn();
    rerender(
      <UserWelcomeOnboardModal
        isOpen={true}
        userId="u-onboard-2"
        userName="Maria"
        onClose={onCloseX}
      />,
    );

    fireEvent.click(screen.getByTestId("welcome-onboard-close-btn"));
    await waitFor(() => {
      expect(onCloseX).toHaveBeenCalledTimes(1);
    });
    expect(localStorage.getItem("ubt_welcome_seen_u-onboard-2")).toBe("1");
  });

  it("3. Go-Live na entrada pública (/): Login liberado (SHOW_PUBLIC_LOGIN_BUTTON = true) e botão 'Já sou cadastrado' ausente", () => {
    expect(SHOW_PUBLIC_LOGIN_BUTTON).toBe(true);
    render(
      <MemoryRouter initialEntries={["/"]}>
        <Index />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("home-login-btn")).toHaveTextContent(/FAZER LOGIN/i);
    expect(screen.getByTestId("nav-login-btn")).toHaveTextContent(/Fazer Login/i);
    expect(screen.queryByText(/Já sou cadastrado/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Já sou fundador/i)).not.toBeInTheDocument();
  });

  it("4. AdminFinanceiroPage (Impacto Entidades) exibe 'Sem associações vinculadas' com % e R$ reais (ex.: 40% sem vínculo quando 60% vai para associação real)", async () => {
    mocks.rpc.mockResolvedValue({
      data: [
        {
          id: "tx-linked-1",
          status: "approved",
          service_type: "pizza",
          total_amount: 1000,
          charged_amount: 1000,
          provider_amount: 900,
          ubt_amount: 75,
          entity_amount: 60,
          entity_id: "assoc-real-1",
          created_at: new Date().toISOString(),
        },
        {
          id: "tx-unlinked-1",
          status: "approved",
          service_type: "adega",
          total_amount: 800,
          charged_amount: 800,
          provider_amount: 720,
          ubt_amount: 60,
          entity_amount: 40,
          entity_id: null,
          created_at: new Date().toISOString(),
        },
      ],
      error: null,
    });

    mocks.from.mockImplementation((table: string) => {
      if (table === "associations") {
        return buildChain([
          {
            id: "assoc-real-1",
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
      const assocRow = screen.getByTestId("impacto-entidade-row-assoc-real-1");
      expect(assocRow).toHaveTextContent(/Cooperativa Côco & Cia/i);
      expect(assocRow).toHaveTextContent(/60\.0%/);
      expect(assocRow).toHaveTextContent(/60,00/);

      const semVinculo = screen.getByTestId("impacto-entidades-sem-vinculo");
      expect(semVinculo).toHaveTextContent(/Sem associações vinculadas/i);
      expect(semVinculo).toHaveTextContent(/40\.0%/);
      expect(semVinculo).toHaveTextContent(/40,00/);
    });

    expect(screen.queryByText(/Lar dos Velhinhos/i)).toBeNull();
    expect(screen.queryByText(/Santa Casa/i)).toBeNull();
  });

  it("5. Flag is_teste: oculta para usuários comuns em Produção, alternável apenas para fepasantander@gmail.com com badge 🧪 TESTE, e filtrável no Admin", async () => {
    // Regras puras do helper
    expect(isFounderTestToggleUser(FOUNDER_TEST_TOGGLE_EMAIL)).toBe(true);
    expect(isFounderTestToggleUser("morador@ubatuba.com.br")).toBe(false);

    const sampleStores = [
      { id: "real-1", nome_fantasia: "Pizzaria Caiçara", is_teste: false },
      { id: "test-1", nome_fantasia: "Teste Pizzaria", is_teste: true },
    ];

    // Público em Produção nunca vê is_teste = true
    expect(
      filterStorefrontByTestFlag(sampleStores, {
        userEmail: "morador@ubatuba.com.br",
        toggleEnabled: true,
        isProd: true,
      }).map((s) => s.id),
    ).toEqual(["real-1"]);

    // Fundador em Produção com toggle desligado vê só reais; ligado vê também is_teste
    expect(
      filterStorefrontByTestFlag(sampleStores, {
        userEmail: FOUNDER_TEST_TOGGLE_EMAIL,
        toggleEnabled: false,
        isProd: true,
      }).map((s) => s.id),
    ).toEqual(["real-1"]);
    expect(
      filterStorefrontByTestFlag(sampleStores, {
        userEmail: FOUNDER_TEST_TOGGLE_EMAIL,
        toggleEnabled: true,
        isProd: true,
      }).map((s) => s.id),
    ).toEqual(["real-1", "test-1"]);

    // Filtro do Admin
    expect(filterAdminRecordsByTestFlag(sampleStores, "real_only").map((s) => s.id)).toEqual(["real-1"]);
    expect(filterAdminRecordsByTestFlag(sampleStores, "test_only").map((s) => s.id)).toEqual(["test-1"]);
    expect(filterAdminRecordsByTestFlag(sampleStores, "include_test").map((s) => s.id)).toEqual(["real-1", "test-1"]);

    // Teste de UI na vitrine PizzasDiscoveryPage em Produção:
    const dbPizzas = [
      {
        user_id: "p-real",
        nome_fantasia: "Pizzaria Caiçara",
        online: true,
        kyc_status: "approved",
        aceita_entrega: true,
        aceita_retirada: true,
        taxa_entrega: 8,
        is_teste: false,
      },
      {
        user_id: "p-teste",
        nome_fantasia: "Teste Pizzaria",
        online: true,
        kyc_status: "approved",
        aceita_entrega: true,
        aceita_retirada: true,
        taxa_entrega: 5,
        is_teste: true,
      },
    ];
    mocks.from.mockImplementation((table: string) => {
      if (table === "prestador_pizza") return buildChain(dbPizzas);
      return buildChain([]);
    });

    // 5a) Usuário comum em Produção: sem toggle e sem Teste Pizzaria
    const { unmount } = render(
      <MemoryRouter initialEntries={["/app/pizzas"]}>
        <PizzasDiscoveryPage />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByText("Pizzaria Caiçara")).toBeInTheDocument();
    });
    expect(screen.queryByText("Teste Pizzaria")).not.toBeInTheDocument();
    expect(screen.queryByTestId("founder-test-mode-toggle")).not.toBeInTheDocument();
    unmount();

    // 5b) Fundador (fepasantander@gmail.com) em Produção: toggle desligado por padrão; ao ligar revela Teste Pizzaria com badge 🧪 TESTE
    mocks.currentUser = {
      uid: "founder-1",
      name: "Felipe",
      email: FOUNDER_TEST_TOGGLE_EMAIL,
      role: "super_admin",
      sexo: null,
      isLoading: false,
    };
    const { unmount: unmountFounder } = render(
      <MemoryRouter initialEntries={["/app/pizzas"]}>
        <PizzasDiscoveryPage />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByText("Pizzaria Caiçara")).toBeInTheDocument();
      expect(screen.getByTestId("founder-test-mode-toggle")).toBeInTheDocument();
    });
    expect(screen.queryByText("Teste Pizzaria")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("founder-test-mode-toggle"));
    await waitFor(() => {
      expect(screen.getByText("Teste Pizzaria")).toBeInTheDocument();
      expect(screen.getByTestId("store-test-badge")).toHaveTextContent(/TESTE/i);
    });
    unmountFounder();

    // 5c) AdminEstabelecimentosPage: filtro Somente Reais / Somente Testes + toggle is_teste
    mocks.from.mockImplementation((table: string) => {
      if (table === "estabelecimentos") {
        return buildChain([
          {
            id: "est-real-1",
            nome_fantasia: "Pizzaria Caiçara",
            razao_social: "Pizzaria Caiçara LTDA",
            cnpj: "11222333000181",
            categoria_principal: "pizzas",
            status: "active",
            codigo_apadrinhamento: "CAICARA",
            cidade: "Ubatuba",
            estado: "SP",
            is_teste: false,
            created_at: "2026-12-10T10:00:00Z",
          },
          {
            id: "est-teste-1",
            nome_fantasia: "Teste Pizzaria",
            razao_social: "Teste Pizzaria",
            cnpj: "32923555000100",
            categoria_principal: "pizzas",
            status: "active",
            codigo_apadrinhamento: "TESTEPIZ",
            cidade: "Ubatuba",
            estado: "SP",
            is_teste: true,
            created_at: "2026-12-11T10:00:00Z",
          },
        ]);
      }
      return buildChain([]);
    });

    render(
      <MemoryRouter initialEntries={["/admin/estabelecimentos"]}>
        <AdminEstabelecimentosPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("estab-row-est-real-1")).toBeInTheDocument();
      expect(screen.getByTestId("estab-row-est-teste-1")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("admin-test-filter-real_only"));
    expect(screen.getByTestId("estab-row-est-real-1")).toBeInTheDocument();
    expect(screen.queryByTestId("estab-row-est-teste-1")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("admin-test-filter-test_only"));
    expect(screen.queryByTestId("estab-row-est-real-1")).not.toBeInTheDocument();
    expect(screen.getByTestId("estab-row-est-teste-1")).toBeInTheDocument();
  });

  it("6. Côco & Cia lê exclusivamente a agenda oficial 07.2025 (coco_agenda_bairros), descartando versões legadas, e SW/migration v1.47.0 estão alinhados", () => {
    const mixed = [
      { id: "ok-1", bairro_nome: "Centro", versao_controle: OFFICIAL_COCO_AGENDA_VERSION, is_active: true },
      { id: "old-1", bairro_nome: "Agenda Legada 2024", versao_controle: "01.2024", is_active: true },
      { id: "old-2", bairro_nome: "Custom Antigo", versao_controle: "legacy", is_active: true },
      { id: "inact-1", bairro_nome: "Inativo 07.2025", versao_controle: OFFICIAL_COCO_AGENDA_VERSION, is_active: false },
    ];

    const filtered = filterOfficialCocoAgendaEntries(mixed);
    expect(filtered.map((x) => x.id)).toEqual(["ok-1"]);

    // Lista oficial 07.2025 não inclui localidades antigas fora do Excel (ex.: Picinguaba / Horto Florestal)
    expect(OFFICIAL_COCO_BAIRROS_07_2025).toContain("Sumaré (ao lado Samambaia)");
    expect(OFFICIAL_COCO_BAIRROS_07_2025).toContain("Sumaré (ao lado Silop)");
    expect(OFFICIAL_COCO_BAIRROS_07_2025).toContain("PEV PVSul");
    expect(OFFICIAL_COCO_BAIRROS_07_2025).not.toContain("Picinguaba");
    expect(OFFICIAL_COCO_BAIRROS_07_2025).not.toContain("Horto Florestal");

    // Auditoria estática de CocoPage / CocoOnlinePage / AdminCocoAgenda / Migration DDL pura / SW v73
    const cocoPageSrc = fs.readFileSync(path.resolve(process.cwd(), "src/pages/CocoPage.tsx"), "utf8");
    const cocoOnlineSrc = fs.readFileSync(path.resolve(process.cwd(), "src/pages/CocoOnlinePage.tsx"), "utf8");
    const adminAgendaSrc = fs.readFileSync(path.resolve(process.cwd(), "src/pages/admin/AdminCocoAgenda.tsx"), "utf8");

    expect(cocoPageSrc).toContain("filterOfficialCocoAgendaEntries");
    expect(cocoOnlineSrc).toContain("filterOfficialCocoAgendaEntries");
    expect(adminAgendaSrc).toContain("filterOfficialCocoAgendaEntries");
    expect(cocoPageSrc).not.toContain('.from("coco_agenda")');
    expect(cocoOnlineSrc).not.toContain('.from("coco_agenda")');
    expect(adminAgendaSrc).not.toContain('.from("coco_agenda")');

    const migPath = path.resolve(
      process.cwd(),
      "supabase/migrations/20261215010000_test_records_flag_and_coco_official_agenda_only.sql",
    );
    const sql = fs.readFileSync(migPath, "utf8");
    expect(sql).toContain("ALTER TABLE public.estabelecimentos");
    expect(sql).toContain("ALTER TABLE public.prestador_pizza");
    expect(sql).toContain("ALTER TABLE public.prestador_adega");
    expect(sql).toContain("ALTER TABLE public.diarista_perfis");
    expect(sql).toContain("ALTER TABLE public.usuarios");
    expect(sql).toContain("admin_set_record_is_teste");
    expect(sql).toContain("NOTIFY pgrst, 'reload schema'");
    expect(sql).not.toMatch(/INSERT\s+INTO/i);

    const swSrc = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf8");
    const htmlSrc = fs.readFileSync(path.resolve(process.cwd(), "index.html"), "utf8");
    expect(swSrc).toContain("ubt-v103-prod-20261222");
    expect(htmlSrc).toContain("sw.js?v=20261222_v103");
  });
});
