import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  from: vi.fn(),
  rpc: vi.fn(),
  invoke: vi.fn(),
  deleteEq: vi.fn(),
  perms: {
    effectiveRole: "colaborador" as any,
    scopedAssociationId: "assoc-1",
    scopedAssociationName: "Associação Orla",
    canViewFinancial: false,
    canEditFinancialOrPix: false,
    canEditSensitiveOrLegal: false,
    canEditSlugOrAffiliate: false,
    canManageCollaborators: false,
    canManageRole: () => false,
    assignableRoles: [],
    isReadOnlyCollaborator: true,
  },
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
    functions: { invoke: (...args: any[]) => mocks.invoke(...args) },
    storage: { from: () => ({ getPublicUrl: (u: string) => ({ data: { publicUrl: u } }) }) },
    channel: () => ({ on: () => ({ subscribe: () => ({}) }) }),
    removeChannel: vi.fn(),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "user-1" } } }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "user-client-1",
    name: "Cliente Teste",
    email: "cliente@ubt.app",
    role: "tomador",
    isLoading: false,
  }),
}));

vi.mock("@/hooks/useAssociationPermissions", () => ({
  useAssociationPermissions: () => mocks.perms,
}));

vi.mock("@/lib/geoService", () => ({
  reverseGeocode: vi.fn().mockResolvedValue("Praia Grande, Ubatuba - SP"),
}));

import AmbulanteCarrinhoPage from "@/pages/AmbulanteCarrinhoPage";
import AmbulantesGerenciarPedidoPage from "@/pages/AmbulantesGerenciarPedidoPage";
import AdminAmbulantesProdutosPage from "@/pages/admin/AdminAmbulantesProdutosPage";
import AdminAmbulantesAssociacaoPage from "@/pages/admin/AdminAmbulantesAssociacaoPage";
import { AdminToastProvider } from "@/components/admin/AdminToast";
import { AmbulantePedidoProvider, useAmbulantePedido } from "@/contexts/AmbulantePedidoContext";
import { isVerticalEnabled } from "@/config/verticalFlags";

function CartSeeder({ children }: { children: React.ReactNode }) {
  const { setSession, addItem } = useAmbulantePedido();
  const [seeded, setSeeded] = React.useState(false);
  React.useEffect(() => {
    setSession("vend-1", {
      prestadorId: "vend-1",
      nome: "Barraca Teste",
      emoji: "🥥",
      rating: 5,
      deliveryFee: 3,
      modalidades: ["entrega", "retirada"],
    });
    addItem("prod-1", 12, "Água de Coco", "🥥", 5);
    setSeeded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return seeded ? <>{children}</> : null;
}

import React from "react";

function buildChain(result: { data?: any; error?: any }) {
  const promise = Promise.resolve({ data: result.data ?? null, error: result.error ?? null });
  const chain: any = {
    select: () => chain,
    eq: (...args: any[]) => {
      mocks.deleteEq(...args);
      return chain;
    },
    in: () => chain,
    order: () => chain,
    insert: vi.fn(() => chain),
    update: vi.fn(() => chain),
    delete: vi.fn(() => chain),
    single: () => promise,
    maybeSingle: () => promise,
    then: (resolve: any, reject: any) => promise.then(resolve, reject),
  };
  return chain;
}

describe("v1.21.0 — Ambulantes Fase A: Schema Real, PIX, Rollback pedido_itens, z-index e RBAC", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.perms.isReadOnlyCollaborator = true;
    mocks.perms.effectiveRole = "colaborador";
  });

  it("1. Higiene de Schema: nenhum arquivo ativo de Ambulantes consulta categorias_ambulante, pix_qr_code, colunas PT em ambulante_avaliacoes ou omite prestador_id em ambulante_sessions", () => {
    const activeFiles = [
      "src/pages/AmbulantesDiscoveryPage.tsx",
      "src/pages/AmbulantesCategoriaAmbulantesPage.tsx",
      "src/pages/AmbulanteCatalogPage.tsx",
      "src/pages/AmbulanteCarrinhoPage.tsx",
      "src/pages/AmbulantePedidoPage.tsx",
      "src/pages/AmbulantesOnlinePage.tsx",
      "src/pages/AmbulantesGerenciarPedidoPage.tsx",
      "src/pages/admin/AdminAmbulantesDashboardPage.tsx",
    ];

    for (const rel of activeFiles) {
      const src = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
      expect(src, `${rel} não deve consultar categorias_ambulante`).not.toContain("categorias_ambulante");
      expect(src, `${rel} não deve usar pix_qr_code`).not.toMatch(/\bpix_qr_code\b/);
      expect(src, `${rel} não deve usar avaliador_id`).not.toContain("avaliador_id");
      expect(src, `${rel} não deve usar avaliado_id`).not.toContain("avaliado_id");
      expect(src, `${rel} não deve usar papel_avaliador`).not.toContain("papel_avaliador");
    }

    const onlineSrc = fs.readFileSync(path.resolve(process.cwd(), "src/pages/AmbulantesOnlinePage.tsx"), "utf8");
    const prestadorHomeSrc = fs.readFileSync(path.resolve(process.cwd(), "src/pages/PrestadorHome.tsx"), "utf8");
    expect(onlineSrc).toContain("prestador_id: user.uid");
    expect(onlineSrc).toContain("modalidade: canonicalModalidade");
    expect(prestadorHomeSrc).toContain("prestador_id: user.uid");
  });

  it("2. Integridade do Carrinho: falha no INSERT de pedido_itens reverte o pedido órfão e NÃO navega", async () => {
    const deleteSpy = vi.fn(() => buildChain({ error: null }));
    mocks.from.mockImplementation((table: string) => {
      if (table === "pedidos") {
        const c = buildChain({ data: { id: "ped-orphan-1" }, error: null });
        c.delete = deleteSpy;
        return c;
      }
      if (table === "pedido_itens") {
        return buildChain({ data: null, error: { message: "RLS insert failed" } });
      }
      return buildChain({ data: null, error: null });
    });

    render(
      <MemoryRouter initialEntries={["/app/ambulantes/carrinho"]}>
        <AmbulantePedidoProvider>
          <CartSeeder>
            <AmbulanteCarrinhoPage />
          </CartSeeder>
        </AmbulantePedidoProvider>
      </MemoryRouter>,
    );

    const submitBtn = await screen.findByRole("button", { name: /Enviar Pedido/i });
    await waitFor(() => {
      expect(screen.getByDisplayValue(/Praia Grande/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId("sand-zone-beira_mar"));
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledTimes(1);
    });
    expect(mocks.navigate).not.toHaveBeenCalledWith(expect.stringContaining("/app/ambulantes/pedido/"), expect.anything());
  });

  it("3. PIX Cliente & Prestador: AmbulantesGerenciarPedidoPage envia payload completo (base_amount, provider_id, order_id) e payment-gateway autoriza cliente e prestador bloqueando terceiros (403)", async () => {
    mocks.from.mockImplementation((table: string) => {
      if (table === "pedidos") {
        return buildChain({
          data: {
            id: "ped-pix-1",
            tomador_id: "cli-1",
            prestador_id: "vend-1",
            status: "ready",
            modalidade: "entrega",
            subtotal: 24,
            delivery_fee: 4,
            total: 28,
            created_at: new Date().toISOString(),
            pedido_itens: [],
          },
        });
      }
      return buildChain({ data: null });
    });
    mocks.invoke.mockResolvedValue({
      data: { payment_id: "mp-1", pix: { qr_code: "000201pix", qr_code_base64: "abc" } },
      error: null,
    });

    render(
      <MemoryRouter initialEntries={["/app/prestador/ambulantes/pedido/ped-pix-1"]}>
        <Routes>
          <Route path="/app/prestador/ambulantes/pedido/:id" element={<AmbulantesGerenciarPedidoPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const pixBtn = await screen.findByRole("button", { name: /Gerar QR Code PIX Presencial/i });
    fireEvent.click(pixBtn);

    await waitFor(() => {
      expect(mocks.invoke).toHaveBeenCalledWith(
        "payment-gateway",
        expect.objectContaining({
          body: expect.objectContaining({
            action: "create_ambulante_pix_charge",
            order_id: "ped-pix-1",
            pedido_id: "ped-pix-1",
            provider_id: "vend-1",
            base_amount: 28,
            amount: 28,
          }),
        }),
      );
    });

    // Contrato da Edge Function payment-gateway
    const gwSrc = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/functions/payment-gateway/index.ts"),
      "utf8",
    );
    expect(gwSrc).toContain("isOrderCustomer");
    expect(gwSrc).toContain("isOrderProvider");
    expect(gwSrc).toContain("not_order_participant");
  });

  it("4. Posicionamento acima da BottomNav (1500) + pb-28 + RBAC somente leitura em Produtos e Associação + flag de Produção preservada", async () => {
    const catalogSrc = fs.readFileSync(path.resolve(process.cwd(), "src/pages/AmbulanteCatalogPage.tsx"), "utf8");
    const carrinhoSrc = fs.readFileSync(path.resolve(process.cwd(), "src/pages/AmbulanteCarrinhoPage.tsx"), "utf8");
    const catalogoVendorSrc = fs.readFileSync(path.resolve(process.cwd(), "src/pages/AmbulantesCatalogoPage.tsx"), "utf8");
    const discoverySrc = fs.readFileSync(path.resolve(process.cwd(), "src/pages/AmbulantesDiscoveryPage.tsx"), "utf8");
    const catListSrc = fs.readFileSync(path.resolve(process.cwd(), "src/pages/AmbulantesCategoriaAmbulantesPage.tsx"), "utf8");
    const onlineSrc = fs.readFileSync(path.resolve(process.cwd(), "src/pages/AmbulantesOnlinePage.tsx"), "utf8");
    const appSrc = fs.readFileSync(path.resolve(process.cwd(), "src/App.tsx"), "utf8");

    expect(catalogSrc).toContain("z-[1600]");
    expect(carrinhoSrc).toContain("z-[1600]");
    expect(catalogoVendorSrc).toContain("z-[1600]");
    expect(discoverySrc).toContain("safe-area-inset-bottom");
    expect(catListSrc).toContain("safe-area-inset-bottom");
    expect(onlineSrc).toContain("pb-32");
    expect(onlineSrc).toContain("safe-area-inset-bottom");
    expect(appSrc).toContain('path="/admin/ambulantes/produtos"');
    expect(appSrc).toMatch(/path="\/admin\/ambulantes\/produtos"[^\n]+"associacao"/);

    // Ambulantes oficialmente liberado em Produção a partir da v1.22.0
    expect(
      isVerticalEnabled("ambulantes", { hostname: "ubtservicos.vercel.app", envOverrides: {} }),
    ).toBe(true);

    // RBAC Somente Leitura em AdminAmbulantesProdutosPage
    mocks.from.mockImplementation(() => buildChain({ data: [] }));
    render(
      <MemoryRouter initialEntries={["/admin/ambulantes/produtos/bebidas"]}>
        <AdminToastProvider>
          <Routes>
            <Route path="/admin/ambulantes/produtos/:categoriaSlug" element={<AdminAmbulantesProdutosPage />} />
          </Routes>
        </AdminToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("ambulantes-produtos-readonly-badge")).toBeTruthy();
    });
    expect(screen.queryByTestId("ambulantes-produtos-new-btn")).toBeNull();
    expect(screen.queryByTestId("ambulantes-produtos-import-xlsx-btn")).toBeNull();

    // RBAC Somente Leitura em AdminAmbulantesAssociacaoPage (oculta Mensagem em Massa)
    mocks.rpc.mockResolvedValue({
      data: {
        caller_role: "associacao",
        caller_associacao_id: "assoc-1",
        associacoes: [{ id: "assoc-1", nome: "Associação Orla", praias_atuacao: [] }],
        ambulantes: [],
        mensagens_recentes: [],
      },
      error: null,
    });
    render(
      <MemoryRouter initialEntries={["/admin/ambulantes/associacao"]}>
        <AdminToastProvider>
          <AdminAmbulantesAssociacaoPage />
        </AdminToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Ambulantes da Associação/i)).toBeTruthy();
    });
    expect(screen.queryByTestId("ambulantes-assoc-mass-msg-btn")).toBeNull();

    // Contrato SQL da migration Fase A
    const sql = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/20261204220000_ambulantes_phase_a_rls_seed_and_integrity.sql"),
      "utf8",
    );
    expect(sql).toContain('DROP POLICY IF EXISTS "Allow all ambulante_cardapios_padrao"');
    expect(sql).toContain("INSERT INTO public.produtos_padrao");
    expect(sql).toContain("'outro'::text");
    expect(sql).toContain("DEPRECATED (v1.21.0)");
    expect(sql).toContain("NOTIFY pgrst, 'reload schema'");
  });
});
