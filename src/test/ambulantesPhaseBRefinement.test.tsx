import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import React from "react";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  upsert: vi.fn(),
  deleteEq: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (...args: any[]) => mocks.from(...args),
    storage: { from: () => ({ getPublicUrl: (u: string) => ({ data: { publicUrl: u } }) }) },
    channel: () => ({ on: () => ({ subscribe: () => ({}) }) }),
    removeChannel: vi.fn(),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "vend-1" } } }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "vend-1",
    name: "Ambulante Teste",
    email: "amb@ubt.app",
    role: "prestador",
    isLoading: false,
  }),
}));

vi.mock("@/hooks/useAssociationPermissions", () => ({
  useAssociationPermissions: () => ({
    effectiveRole: "super_admin",
    scopedAssociationId: null,
    scopedAssociationName: null,
    canViewFinancial: true,
    canEditFinancialOrPix: true,
    canEditSensitiveOrLegal: true,
    canEditSlugOrAffiliate: true,
    canManageCollaborators: true,
    canManageRole: () => true,
    assignableRoles: ["gestao", "gerencia", "colaborador", "prestador"],
    isReadOnlyCollaborator: false,
  }),
}));

vi.mock("@/lib/geoService", () => ({
  reverseGeocode: vi.fn().mockResolvedValue("Av. Leovigildo Dias Vieira, Itaguá, Ubatuba - SP"),
}));

vi.mock("@/components/UBTMap", () => ({
  default: ({ children }: any) => <div data-testid="ubt-map-stub">{children}</div>,
  isValidLatLng: () => true,
}));

vi.mock("@vis.gl/react-google-maps", () => ({
  AdvancedMarker: ({ children }: any) => <div data-testid="adv-marker-stub">{children}</div>,
}));

import AmbulantesCatalogoPage from "@/pages/AmbulantesCatalogoPage";
import AmbulanteCarrinhoPage from "@/pages/AmbulanteCarrinhoPage";
import AmbulantesDiscoveryPage from "@/pages/AmbulantesDiscoveryPage";
import AdminAmbulantesProdutosPage from "@/pages/admin/AdminAmbulantesProdutosPage";
import { AdminToastProvider } from "@/components/admin/AdminToast";
import { AmbulantePedidoProvider, useAmbulantePedido } from "@/contexts/AmbulantePedidoContext";
import { AMBULANTE_PRESET_MESSAGES } from "@/hooks/useAmbulanteQuickMessages";
import { isVerticalEnabled } from "@/config/verticalFlags";

function buildChain(result: { data?: any; error?: any }) {
  const promise = Promise.resolve({ data: result.data ?? null, error: result.error ?? null });
  const chain: any = {
    select: () => chain,
    eq: (...args: any[]) => {
      mocks.deleteEq(...args);
      return chain;
    },
    in: () => chain,
    gt: () => chain,
    order: () => chain,
    insert: vi.fn(() => chain),
    update: vi.fn(() => chain),
    upsert: (...args: any[]) => {
      mocks.upsert(...args);
      return promise;
    },
    delete: vi.fn(() => chain),
    single: () => promise,
    maybeSingle: () => promise,
    then: (resolve: any, reject: any) => promise.then(resolve, reject),
  };
  return chain;
}

function SeedCart({ children }: { children: React.ReactNode }) {
  const { setSession, addItem } = useAmbulantePedido();
  const [ready, setReady] = React.useState(false);
  React.useEffect(() => {
    setSession("vend-1", {
      prestadorId: "vend-1",
      nome: "Barraca Itaguá",
      emoji: "🥥",
      rating: 5,
      deliveryFee: 2,
      modalidades: ["entrega", "retirada"],
    });
    addItem("prod-1", 15, "Água de Coco", "🥥", 5);
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return ready ? <>{children}</> : null;
}

describe("v1.21.1 — Ambulantes Fase B: Remoção de Mocks/Código Morto, Mapa UBTMap, Preço Próprio, GPS Modal e Admin Modal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("1. Todos os mocks e arquivos mortos foram removidos, contexto não usa fallback mockado, sem acoplamento com Carros e chat sem troco/maquininha", () => {
    const deletedPaths = [
      "src/mocks/ambulantesSessions.ts",
      "src/mocks/ambulantesProdutos.ts",
      "src/pages/admin/AdminAmbulantesCardapiosPage.tsx",
      "src/components/ambulantes/AmbulantesMap.tsx",
      "src/pages/AmbulantesOnboardingPage.tsx.bak",
      "refactor_ambulantes.cjs",
      "refactor_ambulantes.py",
    ];
    for (const rel of deletedPaths) {
      expect(fs.existsSync(path.resolve(process.cwd(), rel)), `${rel} deveria estar deletado`).toBe(false);
    }

    const ctxSrc = fs.readFileSync(path.resolve(process.cwd(), "src/contexts/AmbulantePedidoContext.tsx"), "utf8");
    expect(ctxSrc).not.toContain("ambulantesProdutos");
    expect(ctxSrc).not.toContain("findProduto");

    const assocSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/admin/AdminAmbulantesAssociacaoPage.tsx"),
      "utf8",
    );
    expect(assocSrc).not.toContain("AdminCarrosAssociacaoPage");
    expect(assocSrc).toContain("@/lib/associationFormatters");

    const allPresets = [...AMBULANTE_PRESET_MESSAGES.tomador, ...AMBULANTE_PRESET_MESSAGES.prestador].join(" ");
    expect(allPresets.toLowerCase()).not.toContain("troco");
    expect(allPresets.toLowerCase()).not.toContain("maquininha");

    // Ambulantes oficialmente liberado em Produção a partir da v1.22.0
    expect(isVerticalEnabled("ambulantes", { hostname: "ubtservicos.vercel.app", envOverrides: {} })).toBe(true);
  });

  it("2. AmbulantesCatalogoPage permite editar e persistir preco_venda próprio sem sobrescrever com preco_sugerido", async () => {
    mocks.from.mockImplementation((table: string) => {
      if (table === "produtos_padrao") {
        return buildChain({
          data: [
            {
              id: "prod-coco-1",
              nome_produto: "Água de Coco Natural",
              descricao: "Gelada",
              preco_sugerido: 10,
              categoria: "Bebidas",
              subcategoria: "Naturais",
              ativo: true,
              fornecedores_padrao: null,
            },
          ],
        });
      }
      if (table === "estoque_ambulante") {
        return buildChain({
          data: [
            {
              id: "est-1",
              id_produto_padrao: "prod-coco-1",
              preco_venda: 12,
              quantidade: 4,
              disponivel: true,
            },
          ],
        });
      }
      return buildChain({ data: [] });
    });

    render(
      <MemoryRouter initialEntries={["/app/prestador/ambulantes/cardapio/bebidas"]}>
        <Routes>
          <Route path="/app/prestador/ambulantes/cardapio/:categoriaSlug" element={<AmbulantesCatalogoPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const priceInput = (await screen.findByTestId("ambulante-price-input-prod-coco-1")) as HTMLInputElement;
    expect(priceInput.value).toBe("12,00");

    fireEvent.change(priceInput, { target: { value: "14,50" } });
    fireEvent.click(screen.getByTestId("ambulante-price-save-prod-coco-1"));

    await waitFor(() => {
      expect(mocks.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          id_ambulante: "vend-1",
          id_produto_padrao: "prod-coco-1",
          preco_venda: 14.5,
          quantidade: 4,
        }),
        { onConflict: "id_ambulante,id_produto_padrao" },
      );
    });
  });

  it("3. AmbulanteCarrinhoPage integra GpsAddressNumberModal via botão alvo GPS e preenche rua + número confirmados", async () => {
    mocks.from.mockImplementation(() => buildChain({ data: null }));

    render(
      <MemoryRouter initialEntries={["/app/ambulantes/carrinho"]}>
        <AmbulantePedidoProvider>
          <SeedCart>
            <AmbulanteCarrinhoPage />
          </SeedCart>
        </AmbulantePedidoProvider>
      </MemoryRouter>,
    );

    const gpsBtn = await screen.findByTestId("ambulante-carrinho-gps-btn");
    fireEvent.click(gpsBtn);

    const gpsModal = await screen.findByTestId("gps-address-number-modal");
    expect(gpsModal).toBeTruthy();

    fireEvent.change(screen.getByTestId("gps-modal-numero-input"), { target: { value: "850" } });
    fireEvent.click(screen.getByTestId("gps-modal-confirm-btn"));

    const addrInput = screen.getByTestId("ambulante-carrinho-address-input") as HTMLInputElement;
    expect(addrInput.value).toContain("Av. Leovigildo Dias Vieira, 850");
  });

  it("4. AmbulantesDiscoveryPage alterna Lista/Mapa (UBTMap) + filtro por praia e AdminAmbulantesProdutosPage usa modal Dark Gamer/Bets (zero window.confirm)", async () => {
    mocks.from.mockImplementation((table: string) => {
      if (table === "ambulante_cardapios_padrao") {
        return buildChain({
          data: [{ id: "cat-bebidas", name: "Bebidas", emoji: "🥤", status: "Ativo" }],
        });
      }
      if (table === "ambulante_sessions") {
        return buildChain({
          data: [
            {
              id: "sess-1",
              prestador_id: "vend-1",
              modalidade: "both",
              lat: -23.4526,
              lng: -45.0631,
              delivery_fee: 3,
              praia_referencia: "Praia do Tenório",
              ponto_referencia: "Posto 2",
            },
          ],
        });
      }
      if (table === "prestador_ambulante") {
        return buildChain({
          data: [
            {
              user_id: "vend-1",
              nome_comercial: "Barraca do Tenório",
              delivery_fee: 3,
              praia_referencia: "Praia do Tenório",
              ponto_referencia: "Posto 2",
            },
          ],
        });
      }
      if (table === "estoque_ambulante") {
        return buildChain({
          data: [
            {
              id_ambulante: "vend-1",
              quantidade: 8,
              disponivel: true,
              produtos_padrao: { categoria: "Bebidas" },
            },
          ],
        });
      }
      return buildChain({ data: [] });
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={["/app/ambulantes"]}>
        <AmbulantesDiscoveryPage />
      </MemoryRouter>,
    );

    const beachFilter = (await screen.findByTestId("ambulantes-beach-filter")) as HTMLSelectElement;
    await waitFor(() => {
      expect(screen.getByText("Praia do Tenório")).toBeTruthy();
    });

    fireEvent.change(beachFilter, { target: { value: "Praia do Tenório" } });
    fireEvent.click(screen.getByTestId("ambulantes-view-map"));

    await waitFor(() => {
      expect(screen.getByTestId("ambulantes-live-map")).toBeTruthy();
      expect(screen.getByTestId("ubt-map-stub")).toBeTruthy();
      expect(screen.getByText("Barraca do Tenório")).toBeTruthy();
    });
    unmount();

    // AdminAmbulantesProdutosPage: zero confirm() nativo + abre modal Dark Gamer/Bets ao excluir
    const adminProdSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/admin/AdminAmbulantesProdutosPage.tsx"),
      "utf8",
    );
    expect(adminProdSrc).not.toMatch(/\bconfirm\s*\(/);

    mocks.from.mockImplementation((table: string) => {
      if (table === "produtos_padrao") {
        return buildChain({
          data: [
            {
              id: "p-del-1",
              nome_produto: "Água Mineral",
              categoria: "Bebidas",
              subcategoria: "Geral",
              preco_sugerido: 5,
              ativo: true,
            },
          ],
        });
      }
      return buildChain({ data: [] });
    });

    render(
      <MemoryRouter initialEntries={["/admin/ambulantes/produtos/bebidas"]}>
        <AdminToastProvider>
          <Routes>
            <Route path="/admin/ambulantes/produtos/:categoriaSlug" element={<AdminAmbulantesProdutosPage />} />
          </Routes>
        </AdminToastProvider>
      </MemoryRouter>,
    );

    const delBtn = await screen.findByTitle("Excluir");
    fireEvent.click(delBtn);

    expect(screen.getByTestId("admin-produtos-confirm-modal")).toBeTruthy();
    fireEvent.click(screen.getByTestId("admin-produtos-confirm-delete-btn"));

    await waitFor(() => {
      expect(mocks.deleteEq).toHaveBeenCalledWith("id", "p-del-1");
    });
  });
});
