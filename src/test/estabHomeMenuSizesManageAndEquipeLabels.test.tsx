import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const { mockRpc, mockUpsert, mockToast, mockEstabRef, mockPizzaOpsRef, mockAccessCtxRef } =
  vi.hoisted(() => ({
    mockRpc: vi.fn(),
    mockUpsert: vi.fn().mockResolvedValue({ data: null, error: null }),
    mockToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
    mockEstabRef: { current: null as any },
    mockPizzaOpsRef: { current: null as any },
    mockAccessCtxRef: { current: null as any },
  }));

const SAMPLE_ESTAB = {
  id: "estab-v1364-1",
  nome_fantasia: "Pizzaria Caiçara Artesanal de Ubatuba",
  razao_social: "Pizzaria Caiçara LTDA",
  cnpj: "32923555000100",
  inscricao_estadual: "123456789",
  categoria_principal: "pizzas",
  descricao: "Forno a lenha",
  logo_url: "https://cdn.ubt.app/logos/pizzaria-caicara.png",
  telefone: "12999990000",
  whatsapp: "12999990000",
  email_comercial: "estabelecimento.pizzas@ubt.com.br",
  responsavel_legal_nome: "Carlos Gestor",
  responsavel_legal_cpf: "52998224725",
  responsavel_legal_email: "estabelecimento.pizzas@ubt.com.br",
  responsavel_legal_telefone: "12999990000",
  cep: "11680000",
  rua: "Av. Iperoig",
  numero: "250",
  complemento: null,
  bairro: "Centro",
  cidade: "Ubatuba",
  estado: "SP",
  bairros_atendidos: ["Centro", "Itaguá"],
  horario_funcionamento: "18h às 23h",
  chave_pix: "32923555000100",
  titular_pix: "Pizzaria Caiçara LTDA",
  mp_connected: true,
  mp_user_id: "MP-123",
  aberto_para_pedidos: true,
  status: "active" as const,
  codigo_apadrinhamento: "pizzaria-caicara",
  owner_user_id: "owner-pizza-v1364",
  created_at: "2026-12-08T10:00:00.000Z",
  updated_at: "2026-12-08T10:00:00.000Z",
};

const SAMPLE_CATALOG = [
  {
    id: "item-sabor-1",
    prestador_id: null,
    secao: "tradicionais",
    ingrediente_principal: "queijos",
    nome: "Mussarela da Casa",
    descricao: "Molho de tomate e mussarela especial",
    preco_sugerido: 60,
    permite_meio_a_meio: true,
    ativo_padrao: true,
    ordem: 1,
  },
  {
    id: "item-borda-1",
    prestador_id: null,
    secao: "bordas",
    ingrediente_principal: "bordas_adicionais",
    nome: "Borda Catupiry",
    descricao: "Borda recheada",
    preco_sugerido: 12,
    permite_meio_a_meio: false,
    ativo_padrao: true,
    ordem: 50,
  },
  {
    id: "item-bebida-1",
    prestador_id: null,
    secao: "bebidas",
    ingrediente_principal: "bebidas",
    nome: "Refrigerante 2L",
    descricao: "Gelado",
    preco_sugerido: 14,
    permite_meio_a_meio: false,
    ativo_padrao: true,
    ordem: 57,
  },
];

function makeQueryChain(rows: any[] | any) {
  const arr = Array.isArray(rows) ? rows : rows ? [rows] : [];
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    or: () => chain,
    order: () => chain,
    limit: () => chain,
    maybeSingle: () => Promise.resolve({ data: arr[0] ?? null, error: null }),
    single: () => Promise.resolve({ data: arr[0] ?? null, error: null }),
    then: (resolve: any, reject?: any) =>
      Promise.resolve({ data: arr, error: null }).then(resolve, reject),
  };
  return chain;
}

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: (...args: any[]) => mockRpc(...args),
    from: (table: string) => ({
      select: () => {
        if (table === "estabelecimentos") return makeQueryChain(mockEstabRef.current);
        if (table === "prestador_pizza") return makeQueryChain(mockPizzaOpsRef.current);
        if (table === "pizza_catalogo_itens") return makeQueryChain(SAMPLE_CATALOG);
        if (table === "prestador_pizza_cardapio_config") return makeQueryChain([]);
        if (table === "pizza_pedidos") return makeQueryChain([]);
        if (table === "estabelecimento_memberships") {
          return makeQueryChain([
            { id: "m1", role: "gestao", ativo: true },
            { id: "m2", role: "colaborador", ativo: true },
            { id: "m3", role: "prestador", ativo: true },
          ]);
        }
        return makeQueryChain([]);
      },
      upsert: (...args: any[]) => mockUpsert(...args),
      update: () => ({ eq: () => Promise.resolve({ data: null, error: null }) }),
    }),
    auth: {
      signOut: vi.fn().mockResolvedValue({ error: null }),
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "owner-pizza-v1364" } }, error: null }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
  },
}));

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({
    context: mockAccessCtxRef.current,
    loading: false,
    refresh: vi.fn(),
  }),
  clearAccessContextCache: vi.fn(),
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: mockAccessCtxRef.current?.user_id || "owner-pizza-v1364",
    email: mockAccessCtxRef.current?.email || "estabelecimento.pizzas@ubt.com.br",
    name: mockAccessCtxRef.current?.nome || "Carlos Gestor",
    role: mockAccessCtxRef.current?.global_role || "usuario",
    isLoading: false,
  }),
}));

vi.mock("sonner", () => ({ toast: mockToast }));

import {
  getEstablishmentRoleLabel,
  type AccessContextData,
  type AssociationRole,
} from "@/lib/accessControl";
import {
  calculatePizzaHalfAndHalfPrice,
  resolvePizzaPriceForSize,
} from "@/lib/pizzasCatalog";
import {
  COCO_NAV_ITEMS,
  DIARISTAS_NAV_ITEMS,
  MOTOTAXI_NAV_ITEMS,
  CARROS_NAV_ITEMS,
  AMBULANTES_NAV_ITEMS,
  ADEGAS_NAV_ITEMS,
  PIZZAS_NAV_ITEMS,
  ARTE_CULTURA_NAV_ITEMS,
  PETS_NAV_ITEMS,
  CASA_REPAROS_NAV_ITEMS,
  ESPORTES_BEM_ESTAR_NAV_ITEMS,
} from "@/layouts/AdminLayout";
import EstabelecimentoHomePage from "@/pages/estabelecimento/EstabelecimentoHomePage";
import EstabelecimentoCardapioPage from "@/pages/estabelecimento/EstabelecimentoCardapioPage";
import EstabelecimentoGerenciarPage from "@/pages/estabelecimento/EstabelecimentoGerenciarPage";
import { EstablishmentCollaboratorsTab } from "@/components/admin/EstablishmentCollaboratorsTab";

function makeEstabCtx(role: AssociationRole): AccessContextData {
  return {
    user_id: `u-${role}`,
    email: role === "gestao" ? "estabelecimento.pizzas@ubt.com.br" : `${role}@pizzaria.com.br`,
    nome: `Membro ${role}`,
    tipo_pessoa: role === "gestao" ? "PJ" : "PF",
    is_cnpj: role === "gestao",
    global_role: "usuario",
    has_admin_access: role === "gestao" || role === "gerencia",
    has_app_access: role !== "gestao",
    memberships: [],
    establishment_memberships: [
      {
        membership_id: `mem-${role}`,
        estabelecimento_id: "estab-v1364-1",
        estabelecimento_nome: SAMPLE_ESTAB.nome_fantasia,
        role,
      },
    ],
    pending_unlink_requests: [],
  };
}

describe("v1.36.4 — Home Header/Tabs, Cardápio Auto-Provisionado + Preços por Tamanho, Gerenciar Editável e Nomenclatura Equipe/Entregador", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEstabRef.current = { ...SAMPLE_ESTAB };
    mockPizzaOpsRef.current = {
      aceita_entrega: true,
      aceita_retirada: true,
      taxa_entrega: 8,
      permite_meio_a_meio: true,
      tamanhos_ativos: ["broto", "media", "grande", "familia"],
      tempo_medio_preparo_min: 40,
    };
    mockRpc.mockImplementation(async (fn: string, params?: any) => {
      if (fn === "ensure_establishment_operational_profile") {
        return {
          data: {
            ok: true,
            provisioned: true,
            categoria: "pizzas",
            provider_user_id: "owner-pizza-v1364",
            seeded_items_count: 57,
            total_items_count: 57,
          },
          error: null,
        };
      }
      if (fn === "establishment_update_operational_config") {
        return {
          data: {
            ok: true,
            categoria: "pizzas",
            config: {
              aceita_entrega: params?.p_config?.faz_entrega ?? true,
              aceita_retirada: params?.p_config?.faz_retirada ?? true,
              taxa_entrega: params?.p_config?.taxa_entrega ?? 0,
              permite_meio_a_meio: params?.p_config?.aceita_meio_a_meio ?? true,
              tamanhos_ativos: params?.p_config?.tamanhos_ativos ?? ["grande"],
              tempo_medio_preparo_min: params?.p_config?.tempo_preparo_min ?? 40,
            },
          },
          error: null,
        };
      }
      if (fn === "admin_list_establishment_collaborators") {
        return {
          data: [
            {
              membership_id: "m1",
              estabelecimento_id: "estab-v1364-1",
              user_id: "u-gestor",
              role: "gestao",
              ativo: true,
              nome: "Carlos Gestor",
              email: "gestor@pizzaria.com",
              telefone: "12999990001",
              cpf: "",
              created_at: "2026-12-08T10:00:00Z",
            },
            {
              membership_id: "m2",
              estabelecimento_id: "estab-v1364-1",
              user_id: "u-colab",
              role: "colaborador",
              ativo: true,
              nome: "Ana Balcão",
              email: "colab@pizzaria.com",
              telefone: "12999990002",
              cpf: "",
              created_at: "2026-12-08T10:00:00Z",
            },
            {
              membership_id: "m3",
              estabelecimento_id: "estab-v1364-1",
              user_id: "u-entregador",
              role: "prestador",
              ativo: true,
              nome: "Bruno Moto",
              email: "entregador@pizzaria.com",
              telefone: "12999990003",
              cpf: "",
              created_at: "2026-12-08T10:00:00Z",
            },
          ],
          error: null,
        };
      }
      return { data: null, error: null };
    });
  });

  it("1. EstabelecimentoHomePage exibe nome sem 'Olá, ', suporta logo_url, aplica line-clamp-2, mostra badge Entregador em Pizzas e renderiza abas Fila / Entrega / Finalizados", async () => {
    const ctx = makeEstabCtx("prestador");
    mockAccessCtxRef.current = ctx;

    render(
      <MemoryRouter initialEntries={["/app/estabelecimento/estab-v1364-1/home"]}>
        <Routes>
          <Route
            path="/app/estabelecimento/:id/home"
            element={<EstabelecimentoHomePage accessContextOverride={ctx} />}
          />
        </Routes>
      </MemoryRouter>,
    );

    const heading = await screen.findByTestId("estab-home-greeting");
    expect(heading.textContent?.trim()).toBe("Pizzaria Caiçara Artesanal de Ubatuba");
    expect(heading.textContent).not.toMatch(/Olá,/i);
    expect(heading.className).toContain("line-clamp-2");

    const logoImg = screen.getByTestId("estab-home-logo-img") as HTMLImageElement;
    expect(logoImg.src).toContain("pizzaria-caicara.png");
    expect(screen.getByTestId("estab-home-role-badge")).toHaveTextContent("Entregador");

    const tabs = Array.from(screen.getByTestId("estab-orders-tablist").querySelectorAll("button"));
    expect(tabs.map((b) => b.querySelector("span")?.textContent?.trim())).toEqual([
      "Fila",
      "Prontas",
      "Entrega",
      "Finalizados",
    ]);
  });

  it("2. Cardápio chama ensure_establishment_operational_profile, exibe abas Sabores/Bordas/Bebidas e mostra preços de múltiplos tamanhos no card de cada sabor", async () => {
    const ctx = makeEstabCtx("gestao");
    mockAccessCtxRef.current = ctx;

    render(
      <MemoryRouter initialEntries={["/app/estabelecimento/estab-v1364-1/cardapio"]}>
        <Routes>
          <Route
            path="/app/estabelecimento/:id/cardapio"
            element={<EstabelecimentoCardapioPage accessContextOverride={ctx} />}
          />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText("Mussarela da Casa")).toBeInTheDocument();
    expect(mockRpc).toHaveBeenCalledWith("ensure_establishment_operational_profile", {
      p_estabelecimento_id: "estab-v1364-1",
    });

    // Chips Sabores / Bordas / Bebidas / Outros visíveis
    expect(screen.getByTestId("pizza-type-chip-sabores")).toHaveTextContent("Sabores");
    expect(screen.getByTestId("pizza-type-chip-bordas")).toHaveTextContent("Bordas");
    expect(screen.getByTestId("pizza-type-chip-bebidas")).toHaveTextContent("Bebidas");
    expect(screen.getByTestId("pizza-type-chip-outros")).toHaveTextContent("Outros");

    // Editar sabor no Editor Estruturado v1.51.0 com 4 tamanhos
    fireEvent.click(screen.getByTestId("pizza-item-edit-sabor:item-sabor-1"));
    const brotoInput = screen.getByTestId("pizza-editor-preco-broto") as HTMLInputElement;
    const grandeInput = screen.getByTestId("pizza-editor-preco-grande") as HTMLInputElement;
    fireEvent.change(brotoInput, { target: { value: "35,00" } });
    fireEvent.change(grandeInput, { target: { value: "62,00" } });
    fireEvent.click(screen.getByTestId("pizza-editor-save-btn"));

    await waitFor(() => {
      expect(mockUpsert).toHaveBeenCalledWith(
        expect.objectContaining({
          item_id: "item-sabor-1",
          preco_venda: 62,
          precos_tamanhos: expect.objectContaining({
            broto: 35,
            grande: 62,
          }),
        }),
        { onConflict: "prestador_id,item_id" },
      );
    });

    // Regra de precificação na vitrine: respeita precos_tamanhos[tamanho] e maior valor no Meio a Meio
    const s1Broto = resolvePizzaPriceForSize(62, "broto", { broto: 35, grande: 62 });
    const s2Broto = resolvePizzaPriceForSize(70, "broto", { broto: 44, grande: 70 });
    expect(s1Broto).toBe(35);
    expect(s2Broto).toBe(44);
    expect(calculatePizzaHalfAndHalfPrice(s1Broto, s2Broto, 1, 10).finalPrice).toBe(54);
  });

  it("3. EstabelecimentoGerenciarPage permite gestao/gerencia editar Entrega, Retirada, Frete, Meio a Meio e Tamanhos via establishment_update_operational_config", async () => {
    const ctx = makeEstabCtx("gerencia");
    mockAccessCtxRef.current = ctx;

    render(
      <MemoryRouter initialEntries={["/app/estabelecimento/estab-v1364-1/gerenciar"]}>
        <Routes>
          <Route
            path="/app/estabelecimento/:id/gerenciar"
            element={<EstabelecimentoGerenciarPage accessContextOverride={ctx} />}
          />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByTestId("estab-gerenciar-ops-form");
    fireEvent.click(screen.getByTestId("estab-gerenciar-switch-retirada"));
    fireEvent.change(screen.getByTestId("estab-gerenciar-taxa-entrega-input"), {
      target: { value: "11,50" },
    });
    fireEvent.click(screen.getByTestId("estab-gerenciar-size-broto")); // remove broto
    fireEvent.click(screen.getByTestId("estab-gerenciar-save-ops-btn"));

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("establishment_update_operational_config", {
        p_estabelecimento_id: "estab-v1364-1",
        p_config: expect.objectContaining({
          faz_entrega: true,
          faz_retirada: false,
          taxa_entrega: 11.5,
          aceita_meio_a_meio: true,
          tamanhos_ativos: ["media", "grande", "familia"],
        }),
      });
    });
  });

  it("4. Nomenclatura global: todas as 11 categorias exibem 'Equipe' mantendo /colaboradores; cargo 'Colaborador' preservado e 'prestador' vira 'Entregador' em Pizzas e Adegas", async () => {
    const allCategoryNavGroups = [
      COCO_NAV_ITEMS,
      DIARISTAS_NAV_ITEMS,
      MOTOTAXI_NAV_ITEMS,
      CARROS_NAV_ITEMS,
      AMBULANTES_NAV_ITEMS,
      ADEGAS_NAV_ITEMS,
      PIZZAS_NAV_ITEMS,
      ARTE_CULTURA_NAV_ITEMS,
      PETS_NAV_ITEMS,
      CASA_REPAROS_NAV_ITEMS,
      ESPORTES_BEM_ESTAR_NAV_ITEMS,
    ];
    for (const group of allCategoryNavGroups) {
      const teamItem = group.find((i) => i.path.endsWith("/colaboradores"));
      expect(teamItem).toBeDefined();
      expect(teamItem?.label).toBe("Equipe");
    }

    // Helper centralizado
    expect(getEstablishmentRoleLabel("gestao", "pizzas")).toBe("Gestor");
    expect(getEstablishmentRoleLabel("gerencia", "pizzas")).toBe("Gerente");
    expect(getEstablishmentRoleLabel("colaborador", "pizzas")).toBe("Colaborador");
    expect(getEstablishmentRoleLabel("prestador", "pizzas")).toBe("Entregador");
    expect(getEstablishmentRoleLabel("prestador", "adegas")).toBe("Entregador");
    expect(getEstablishmentRoleLabel("prestador", "outro")).toBe("Prestador");

    // Aba Equipe de uma Pizzaria exibe 'Colaborador' intacto e 'Entregador' para prestador
    render(
      <EstablishmentCollaboratorsTab
        estabelecimentoId="estab-v1364-1"
        estabelecimentoNome="Pizzaria Caiçara"
        categoriaPrincipal="pizzas"
        isSuperAdmin={false}
        myEstablishmentRole="gestao"
        currentUserId="u-gestor"
      />,
    );

    expect(await screen.findByText("Bruno Moto")).toBeInTheDocument();
    expect(screen.getByTestId("estab-collab-filter-colaborador")).toHaveTextContent(/Colaborador/i);
    expect(screen.getByTestId("estab-collab-filter-prestador")).toHaveTextContent(/Entregador/i);
  });
});
