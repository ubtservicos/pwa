import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const mockFrom = vi.fn();
const mockRpc = vi.fn();
const mockChannel = vi.fn();
const mockRemoveChannel = vi.fn();

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (...args: any[]) => mockFrom(...args),
    rpc: (...args: any[]) => mockRpc(...args),
    channel: (...args: any[]) => mockChannel(...args),
    removeChannel: (...args: any[]) => mockRemoveChannel(...args),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }),
      getSession: vi.fn().mockResolvedValue({ data: { session: { user: { id: "admin-1" } } } }),
    },
  },
}));

const stableToast = { show: vi.fn() };
vi.mock("@/components/admin/AdminToast", () => ({
  useAdminToast: () => stableToast,
}));

vi.mock("@/components/admin/HelpTooltip", () => ({
  HelpTooltip: () => null,
}));

import AdminDashboardPage from "@/pages/admin/AdminDashboardPage";
import AdminSplitPage from "@/pages/admin/AdminSplitPage";
import AdminOperacoesPage from "@/pages/admin/AdminOperacoesPage";

function makeChain(result: any = { data: [], count: 0, error: null }) {
  const chain: any = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    neq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    gte: vi.fn(() => chain),
    is: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    update: vi.fn(() => chain),
    insert: vi.fn(() => chain),
    upsert: vi.fn(() => chain),
    single: vi.fn(() => Promise.resolve(result)),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    then: (resolve: any, reject?: any) => Promise.resolve(result).then(resolve, reject),
  };
  return chain;
}

describe("v1.44.0 — Admin Cleanup, Executive Dashboard 5s, Split Official Sync & UI Parity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    const ch: any = {
      on: vi.fn(() => ch),
      subscribe: vi.fn(() => ch),
    };
    mockChannel.mockReturnValue(ch);
  });

  it("1. Arquivos mortos removidos e rotas legadas redirecionam com seguranca sem itens obsoletos na sidebar", () => {
    const deletedFiles = [
      "src/pages/admin/AdminWaitlistPage.tsx",
      "src/pages/admin/AdminAprovacoesPage.tsx",
      "src/pages/admin/AdminSorteioTrabPage.tsx",
      "src/pages/admin/AdminSorteioConsPage.tsx",
      "src/components/admin/AssociationMpStatusBanner.tsx",
      "src/components/admin/PermissionGate.tsx",
    ];
    for (const rel of deletedFiles) {
      expect(fs.existsSync(path.resolve(process.cwd(), rel)), `${rel} deve ter sido removido`).toBe(
        false,
      );
    }

    const appSrc = fs.readFileSync(path.resolve(process.cwd(), "src/App.tsx"), "utf8");
    expect(appSrc).not.toContain("AdminWaitlistPage");
    expect(appSrc).not.toContain("AdminAprovacoesPage");
    expect(appSrc).not.toContain("AdminSorteioTrabPage");
    expect(appSrc).not.toContain("AdminSorteioConsPage");
    expect(appSrc).toContain('path="/admin/arbitragem" element={<Navigate to="/admin/disputes" replace />}');
    expect(appSrc).toContain('path="/admin/payouts" element={<Navigate to="/admin/financeiro/fechamento" replace />}');
    expect(appSrc).toContain('path="/app/admin/aprovacoes" element={<Navigate to="/admin/kyc-pendentes" replace />}');
    expect(appSrc).toContain('path="/admin/sorteio/1-5" element={<Navigate to="/admin/financeiro/fechamento" replace />}');
    expect(appSrc).toContain('path="/admin/sorteio/1-11" element={<Navigate to="/admin/financeiro/fechamento" replace />}');
    expect(appSrc).toContain('path="/admin/conteudo" element={<Navigate to="/admin/mensageria" replace />}');

    const layoutSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/layouts/AdminLayout.tsx"),
      "utf8",
    );
    expect(layoutSrc).not.toContain('path: "/admin/arbitragem"');
    expect(layoutSrc).not.toContain('path: "/admin/conteudo"');
    expect(layoutSrc).not.toContain('path: "/admin/payouts"');
  });

  it("2. AdminSplitPage usa exclusivamente platform_financial_settings e admin_update_financial_settings (zero split_config/localStorage)", async () => {
    const splitSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/admin/AdminSplitPage.tsx"),
      "utf8",
    );
    expect(splitSrc).toContain("platform_financial_settings");
    expect(splitSrc).toContain("admin_update_financial_settings");
    expect(splitSrc).not.toContain("split_config");
    expect(splitSrc).not.toContain("ubt_split_config");
    expect(splitSrc).not.toContain("localStorage");

    const updatedPayloads: any[] = [];
    mockFrom.mockImplementation((table: string) => {
      if (table === "platform_financial_settings") {
        const chain = makeChain({
          data: {
            id: 1,
            ubt_total_fee_percent: 10.0,
            ubt_profit_percent: 7.5,
            premio_trabalhador_percent: 0.5,
            premio_consumidor_percent: 0.5,
            godparent_tomador_percent: 0.5,
            godparent_prestador_percent: 0.5,
            associacao_percent: 0.5,
            credit_card_fee_percent: 4.99,
            min_payout_amount: 10.0,
            caixinhas_payout_day: 10,
            third_party_payout_day: 15,
            updated_at: "2026-12-13T12:00:00Z",
          },
          error: null,
        });
        chain.update = vi.fn((payload: any) => {
          updatedPayloads.push(payload);
          return makeChain({ data: payload, error: null });
        });
        return chain;
      }
      return makeChain();
    });
    mockRpc.mockResolvedValue({ data: { ok: true }, error: null });

    render(
      <MemoryRouter>
        <AdminSplitPage />
      </MemoryRouter>,
    );

    expect((await screen.findByTestId("admin-split-seller-pct")).textContent).toBe("90.00%");
    expect(screen.getByTestId("admin-split-ubt-total-pct").textContent).toBe("10.00%");
    expect(screen.getByTestId("admin-split-card-fee-pct").textContent).toBe("4.99%");

    fireEvent.click(screen.getByTestId("admin-split-save-btn"));
    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("admin_update_financial_settings", {
        p_min_payout_amount: 10,
        p_credit_card_fee_percent: 4.99,
        p_caixinhas_payout_day: 10,
        p_third_party_payout_day: 15,
      });
    });
    expect(updatedPayloads.length).toBe(1);
    expect(updatedPayloads[0].ubt_total_fee_percent).toBe(10);
  });

  it("3. AdminDashboardPage exibe Ambiente/NFS-e, Funil 3-Steps, 8 verticais ativas e taxa dinamica sem 4% hardcoded", async () => {
    mockRpc.mockResolvedValue({
      data: {
        saude: {
          sistema_online: true,
          edge_functions: true,
          realtime: true,
          banco_acessivel: true,
          fila_notificacoes: 0,
          fila_pagamentos: 0,
          ultima_sincronizacao: "2026-12-13T12:00:00Z",
          tempo_medio_resposta_ms: 42,
        },
        kpis_dia: {
          gmv: 1500,
          receita_ubt: 150,
          pedidos: 12,
          pagamentos_aprovados: 11,
          pagamentos_recusados: 1,
          payouts_realizados: 0,
          reembolsos: 0,
          cancelamentos: 1,
        },
        operacao: {
          mototaxi: { requested: 5, completed: 4, avg_duration_min: 12, cancelled: 1 },
          diaristas: { agendamentos: 2, concluidos: 1, pendentes: 1 },
          ambulantes: { pedidos: 3, entregues: 2, pendentes: 1 },
          coco: { solicitacoes: 4, coletas_concluidas: 3, veiculos_ativos: 1 },
        },
        usuarios: {
          novos_usuarios: 8,
          prestadores: 4,
          tomadores: 20,
          kyc_pendentes: 2,
          kyc_aprovados_hoje: 1,
          usuarios_bloqueados: 0,
        },
        financeiro: {
          gmv_total: 12000,
          ticket_medio: 85,
          split_total: 1200,
          saldo_aguardando_payout: 300,
          chargebacks: 0,
          disputas: 0,
        },
        alertas: [],
        tendencias: [],
      },
      error: null,
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "platform_financial_settings") {
        return makeChain({ data: { ubt_total_fee_percent: 10, credit_card_fee_percent: 4.99 }, error: null });
      }
      if (table === "nfse_config_fiscal") {
        return makeChain({
          data: {
            ambiente: "producao",
            aliquota_simples_nacional: 6.0,
            ultimo_numero_dps: 0,
            schema_watch_status: "ok",
            schema_watch_message: null,
          },
          error: null,
        });
      }
      if (table === "usuarios") {
        return makeChain({
          data: [
            { id: "u1", cnpj: null, onboard_completed_at: "2026-12-13", pix_key_completed_at: "2026-12-13", mp_linked_at: "2026-12-13" },
            { id: "u2", cnpj: null, onboard_completed_at: "2026-12-13", pix_key_completed_at: null, mp_linked_at: null },
          ],
          error: null,
        });
      }
      if (table === "pizza_pedidos") {
        return makeChain({ data: [{ status: "preparing", created_at: new Date().toISOString() }], error: null });
      }
      if (table === "adega_pedidos") {
        return makeChain({ data: [{ status: "paid", created_at: new Date().toISOString() }], error: null });
      }
      return makeChain({ data: [], count: 1, error: null });
    });

    render(
      <MemoryRouter>
        <AdminDashboardPage />
      </MemoryRouter>,
    );

    expect((await screen.findByTestId("dashboard-env-badge")).textContent).toBe("PRODUÇÃO");
    expect(screen.getByTestId("dashboard-nfse-readiness-card").textContent).toContain("6.00%");
    expect(screen.getByTestId("dashboard-3step-funnel-card").textContent).toContain("Onboard");
    expect(screen.getByTestId("dashboard-quick-shortcuts")).toBeTruthy();

    // Todas as 8 verticais ativas presentes
    for (const v of ["mototaxi", "carros", "pizzas", "adegas", "diaristas", "ambulantes", "coco", "arte"]) {
      expect(screen.getByTestId(`dashboard-vertical-${v}`)).toBeTruthy();
    }

    // Zero 4% hardcoded, exibe 10% dinâmico
    expect(document.body.textContent).toContain("Receita UBT (10%)");
    expect(document.body.textContent).toContain("Split Retido (10%)");
    expect(document.body.textContent).not.toContain("(4%)");
  });

  it("4. AdminOperacoesPage monitora pizza_pedidos e adega_pedidos em tempo real", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "pizza_pedidos") return makeChain({ count: 3, data: [], error: null });
      if (table === "adega_pedidos") return makeChain({ count: 2, data: [], error: null });
      return makeChain({ count: 0, data: [], error: null });
    });

    render(
      <MemoryRouter>
        <AdminOperacoesPage />
      </MemoryRouter>,
    );

    expect((await screen.findByTestId("operacoes-pizzas-card")).textContent).toContain("3");
    expect(screen.getByTestId("operacoes-adegas-card").textContent).toContain("2");

    const opSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/admin/AdminOperacoesPage.tsx"),
      "utf8",
    );
    expect(opSrc).toContain('table: "pizza_pedidos"');
    expect(opSrc).toContain('table: "adega_pedidos"');
  });

  it("5. Higiene total no Admin: zero window.confirm/window.alert, preservacao fiscal de Tomador na NFS-e e SW v67", () => {
    const adminDirs = ["src/pages/admin", "src/components/admin"];
    for (const dir of adminDirs) {
      const absDir = path.resolve(process.cwd(), dir);
      for (const file of fs.readdirSync(absDir)) {
        if (!file.endsWith(".tsx") && !file.endsWith(".ts")) continue;
        const src = fs.readFileSync(path.join(absDir, file), "utf8");
        expect(src, `${dir}/${file} não deve conter window.confirm(`).not.toContain("window.confirm(");
        expect(src, `${dir}/${file} não deve conter window.alert(`).not.toContain("window.alert(");
        expect(src, `${dir}/${file} não deve conter window.prompt(`).not.toContain("window.prompt(");
      }
    }

    // Preserva termo jurídico "Tomador" em AdminNfseNacionalPage
    const nfseSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/admin/AdminNfseNacionalPage.tsx"),
      "utf8",
    );
    expect(nfseSrc).toContain("Tomador");

    // SW v73
    const swSrc = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf8");
    const htmlSrc = fs.readFileSync(path.resolve(process.cwd(), "index.html"), "utf8");
    expect(swSrc).toContain("ubt-v100-prod-20261222");
    expect(htmlSrc).toContain("sw.js?v=20261222_v100");
  });
});
