import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

import AdminAdegasProdutosPage from "@/pages/admin/AdminAdegasProdutosPage";
import PrestadorAdegaOnlinePage from "@/pages/PrestadorAdegaOnlinePage";
import PrestadorAdegaCardapioPage from "@/pages/PrestadorAdegaCardapioPage";

const mockNavigate = vi.fn();
const mockFrom = vi.fn();
const mockRpc = vi.fn();
let mockAccessCtx: any = {
  user_id: "admin-1",
  global_role: "super_admin",
  has_admin_access: true,
  is_super_admin: true,
  is_admin: true,
  is_operator: false,
  memberships: [],
};

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({
    context: mockAccessCtx,
    loading: false,
    error: null,
    refresh: vi.fn(),
  }),
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "adega-prov-1",
    name: "Adega Caiçara",
    email: "adega@ubt.app",
    role: "prestador",
    isLoading: false,
  }),
}));

function makeChain(result: { data?: any; error?: any } = { data: [], error: null }) {
  const ch: any = {
    select: vi.fn(() => ch),
    eq: vi.fn(() => ch),
    in: vi.fn(() => ch),
    or: vi.fn(() => ch),
    is: vi.fn(() => ch),
    order: vi.fn(() => ch),
    limit: vi.fn(() => ch),
    insert: vi.fn(() => ch),
    update: vi.fn(() => ch),
    upsert: vi.fn(() => Promise.resolve({ data: result.data, error: null })),
    delete: vi.fn(() => ch),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    single: vi.fn(() => Promise.resolve(result)),
    then: (resolve: any) => Promise.resolve(result).then(resolve),
  };
  return ch;
}

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (...args: any[]) => mockFrom(...args),
    rpc: (...args: any[]) => mockRpc(...args),
  },
}));

describe("v1.28.0 — Release 1 Vertical Adegas: Seed Canônico, Admin /admin/adegas/produtos e App Prestador Adega", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAccessCtx = {
      user_id: "admin-1",
      global_role: "super_admin",
      has_admin_access: true,
      is_super_admin: true,
      is_admin: true,
      is_operator: false,
      memberships: [],
    };
  });

  it("1. Migration 20261205060000 cumpre contrato completo, semeia todas as 5 seções e AppHome mantém Adegas como 'Em breve' na Release 1", () => {
    const sqlSrc = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261205060000_adegas_catalog_orders_and_seed.sql",
      ),
      "utf8",
    );

    expect(sqlSrc).toContain("CREATE TABLE IF NOT EXISTS public.adega_catalogo_itens");
    expect(sqlSrc).toContain("CREATE TABLE IF NOT EXISTS public.prestador_adega_cardapio_config");
    expect(sqlSrc).toContain("CREATE OR REPLACE FUNCTION public.admin_list_adega_catalog_with_avg()");
    expect(sqlSrc).toContain("CREATE TABLE IF NOT EXISTS public.adega_pedidos");
    expect(sqlSrc).toContain("CREATE TABLE IF NOT EXISTS public.adega_pedido_itens");
    expect(sqlSrc).toContain("bebidas_alcoolicas");
    expect(sqlSrc).toContain("bebidas_nao_alcoolicas");
    expect(sqlSrc).toContain("cigarros_tabacaria");
    expect(sqlSrc).toContain("snacks_doces");
    expect(sqlSrc).toContain("gelos_churrasco");
    expect(sqlSrc).toContain("Heineken Long Neck");
    expect(sqlSrc).toContain("Marlboro Red");
    expect(sqlSrc).toContain("Gelo de Coco");
    expect(sqlSrc).toContain("NOTIFY pgrst, 'reload schema'");

    // Desde v1.28.1 (Release 2), Adegas está oficialmente ativa no App público apontando para /app/adegas
    const appHomeSrc = fs.readFileSync(path.resolve(process.cwd(), "src/pages/AppHome.tsx"), "utf8");
    expect(appHomeSrc).toContain('{ label: "Adegas", Icon: Wine, to: "/app/adegas", available: true, vertical: "adegas" }');
  });

  it("2. AdminAdegasProdutosPage exibe Preço Sugerido e Média dos Prestadores lado a lado, permite CRUD global e respeita Modo Somente Leitura", async () => {
    mockRpc.mockImplementation((fnName: string) => {
      if (fnName === "admin_list_adega_catalog_with_avg") {
        return Promise.resolve({
          data: [
            {
              id: "item-heineken",
              secao: "bebidas_alcoolicas",
              tipo_produto: "Cerveja",
              marca: "Heineken",
              nome: "Heineken Long Neck",
              descricao: "330ml",
              preco_sugerido: 11.0,
              proibido_menores: true,
              ativo_padrao: true,
              ordem: 10,
              media_preco_prestadores: 12.0,
              total_prestadores_ativos: 2,
            },
            {
              id: "item-gelo",
              secao: "gelos_churrasco",
              tipo_produto: "Gelo de Sabor",
              marca: "Coco Leve",
              nome: "Gelo de Coco",
              descricao: "200g",
              preco_sugerido: 5.5,
              proibido_menores: false,
              ativo_padrao: true,
              ordem: 10,
              media_preco_prestadores: null,
              total_prestadores_ativos: 0,
            },
          ],
          error: null,
        });
      }
      return Promise.resolve({ data: [], error: null });
    });
    mockFrom.mockImplementation(() => makeChain({ data: [], error: null }));

    const { unmount } = render(
      <MemoryRouter>
        <AdminAdegasProdutosPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("admin-adega-sugerido-item-heineken").textContent).toContain("R$ 11,00");
    });

    expect(screen.getByTestId("admin-adega-media-item-heineken").textContent).toContain("R$ 12,00");
    expect(screen.getByTestId("admin-adega-media-item-heineken").textContent).toContain("2 adegas ativas");
    expect(screen.getByTestId("admin-adega-media-item-gelo").textContent?.trim()).toBe("—");

    // Abre modal de criação e salva
    fireEvent.click(screen.getByTestId("admin-adegas-add-btn"));
    expect(screen.getByTestId("admin-adegas-form-modal")).toBeTruthy();
    fireEvent.change(screen.getByTestId("admin-adega-input-tipo"), { target: { value: "Cerveja" } });
    fireEvent.change(screen.getByTestId("admin-adega-input-marca"), { target: { value: "Corona" } });
    fireEvent.change(screen.getByTestId("admin-adega-input-nome"), { target: { value: "Corona Extra" } });
    fireEvent.change(screen.getByTestId("admin-adega-input-preco"), { target: { value: "12,50" } });
    fireEvent.click(screen.getByTestId("admin-adega-save-btn"));

    await waitFor(() => {
      expect(mockFrom).toHaveBeenCalledWith("adega_catalogo_itens");
    });
    unmount();

    // Modo somente leitura (colaborador) oculta botão Adicionar e ações destrutivas
    mockAccessCtx = {
      user_id: "colab-1",
      global_role: "user",
      has_admin_access: true,
      is_super_admin: false,
      is_admin: false,
      is_operator: false,
      memberships: [
        {
          id: "m1",
          associacao_id: "a1",
          associacao_nome: "Assoc Adegas",
          categoria: "adegas",
          role: "colaborador",
          is_active: true,
        },
      ],
    };
    render(
      <MemoryRouter>
        <AdminAdegasProdutosPage />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByTestId("admin-adegas-readonly-badge")).toBeTruthy();
    });
    expect(screen.queryByTestId("admin-adegas-add-btn")).toBeNull();
  });

  it("3. PrestadorAdegaCardapioPage exibe Preço Sugerido discreto, CTA CONCLUIR em z-[1600] e executa Resetar Cardápio Padrão via modal Dark Gamer/Bet", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "adega_catalogo_itens") {
        return makeChain({
          data: [
            {
              id: "item-1",
              prestador_id: null,
              secao: "bebidas_alcoolicas",
              tipo_produto: "Cerveja",
              marca: "Heineken",
              nome: "Heineken Long Neck",
              descricao: "330ml",
              preco_sugerido: 11.0,
              proibido_menores: true,
              ativo_padrao: true,
              ordem: 10,
            },
          ],
          error: null,
        });
      }
      return makeChain({ data: [], error: null });
    });

    render(
      <MemoryRouter>
        <PrestadorAdegaCardapioPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("adega-subgroup-toggle-cerveja")).toBeTruthy();
    });
    // Grupos iniciam fechados por padrão na v1.53.0 — expandir sob toque
    fireEvent.click(screen.getByTestId("adega-subgroup-toggle-cerveja"));
    await waitFor(() => {
      expect(screen.getByTestId("adega-cardapio-sugerido-item-1").textContent).toContain("Sugerido: R$ 11,00");
    });
    expect(screen.getByTestId("adega-cardapio-sugerido-item-1").className).toContain("text-zinc-500");
    expect(screen.getByTestId("adega-cardapio-concluir-btn").textContent).toContain("CONCLUIR");

    // Abre modal de reset e confirma (sem window.confirm)
    fireEvent.click(screen.getByTestId("adega-reset-default-btn"));
    expect(screen.getByTestId("adega-reset-confirm-modal")).toBeTruthy();
    fireEvent.click(screen.getByTestId("adega-confirm-reset-btn"));

    await waitFor(() => {
      expect(mockFrom).toHaveBeenCalledWith("prestador_adega_cardapio_config");
      expect(mockFrom).toHaveBeenCalledWith("adega_catalogo_itens");
    });
  });

  it("4. PrestadorAdegaOnlinePage exibe toggle Fazendo Entregas vs Somente Retirada, checkboxes + aviso de frete e botão Chamar Mototaxista UBT para Entrega", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "prestador_adega") {
        return makeChain({
          data: {
            nome_fantasia: "Adega do Itaguá",
            rua: "Av. Leovigildo",
            numero: "300",
            bairro: "Itaguá",
            cidade: "Ubatuba",
            latitude: -23.45,
            longitude: -45.06,
            online: true,
            aceita_entrega: true,
            aceita_retirada: true,
            taxa_entrega: 7.5,
            aviso_frete_ativo: true,
          },
          error: null,
        });
      }
      if (table === "adega_pedidos") {
        return makeChain({
          data: [
            {
              id: "ped-adega-1",
              modalidade: "entrega",
              endereco_entrega: "Rua Guarani, 50 - Itaguá",
              delivery_lat: -23.451,
              delivery_lng: -45.062,
              subtotal: 45.0,
              taxa_entrega: 7.5,
              total: 52.5,
              status: "confirmed",
              payment_status: "paid",
              created_at: "2026-12-05T15:00:00Z",
            },
          ],
          error: null,
        });
      }
      return makeChain({ data: [], error: null });
    });

    render(
      <MemoryRouter>
        <PrestadorAdegaOnlinePage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("adega-aviso-frete-note").textContent).toContain("acréscimo de frete");
    });

    expect(screen.getByTestId("adega-mode-entregas")).toBeTruthy();
    expect(screen.getByTestId("adega-mode-somente-retirada")).toBeTruthy();
    expect((screen.getByTestId("adega-check-entrega") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByTestId("adega-check-retirada") as HTMLInputElement).checked).toBe(true);

    // Chamar Mototaxista UBT a partir de um pedido de entrega
    fireEvent.click(screen.getByTestId("adega-order-call-mototaxi-ped-adega-1"));
    expect(mockNavigate).toHaveBeenCalledWith(
      "/app/mototaxi?modo=entrega",
      expect.objectContaining({
        state: expect.objectContaining({
          modo: "entrega",
          source: "adega",
          adegaPedidoId: "ped-adega-1",
          dropoffAddress: "Rua Guarani, 50 - Itaguá",
        }),
      }),
    );
  });
});
