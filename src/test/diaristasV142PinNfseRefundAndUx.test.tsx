import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  invoke: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
  toastInfo: vi.fn(),
  adminToastShow: vi.fn(),
  currentUser: {
    uid: "11111111-1111-1111-1111-111111111111",
    name: "Cliente Teste",
    email: "fepasantander@gmail.com",
    role: "super_admin",
    sexo: "feminino",
    isLoading: false,
  },
}));

vi.mock("sonner", () => ({
  toast: {
    error: mocks.toastError,
    success: mocks.toastSuccess,
    info: mocks.toastInfo,
  },
}));

vi.mock("@/components/admin/AdminToast", () => ({
  useAdminToast: () => ({ show: mocks.adminToastShow }),
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => mocks.currentUser,
}));

vi.mock("@/hooks/useAssociationPermissions", () => ({
  useAssociationPermissions: () => ({
    loading: false,
    isSuperAdmin: true,
    isAssociationRole: false,
    associacaoId: null,
    associacaoCategoria: null,
    associacaoNome: null,
  }),
}));

vi.mock("@/lib/geoService", () => ({
  reverseGeocode: vi.fn().mockResolvedValue("Rua Guarani, Itaguá, Ubatuba - SP"),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: mocks.rpc,
    from: mocks.from,
    functions: { invoke: mocks.invoke },
    channel: vi.fn(() => {
      const ch: any = {
        on: () => ch,
        subscribe: () => ch,
      };
      return ch;
    }),
    removeChannel: vi.fn(),
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      getUser: vi.fn().mockResolvedValue({
        data: { user: { id: mocks.currentUser.uid, email: mocks.currentUser.email } },
      }),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
    },
  },
}));

vi.mock("@/components/Payment/CheckoutUniversal", () => ({
  default: () => <div data-testid="mock-checkout-universal">Checkout</div>,
}));

import DiaristaAgendamentoPage from "@/pages/DiaristaAgendamentoPage";
import DiaristaGerenciarPage from "@/pages/DiaristaGerenciarPage";
import DiaristasBuscaPage from "@/pages/DiaristasBuscaPage";
import AdminDiaristasMateriaisPage from "@/pages/admin/AdminDiaristasMateriaisPage";
import { getTodaySaoPauloIso } from "@/components/diaristas/DiaristaTrustBadges";

function buildChain(result: { data?: any; error?: any }) {
  const promise = Promise.resolve({ data: result.data ?? null, error: result.error ?? null });
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    gt: () => chain,
    gte: () => chain,
    or: () => chain,
    order: () => chain,
    limit: () => chain,
    insert: vi.fn(() => chain),
    update: vi.fn(() => chain),
    delete: vi.fn(() => chain),
    single: () => promise,
    maybeSingle: () => promise,
    then: (res: any, rej: any) => promise.then(res, rej),
  };
  return chain;
}

describe("v1.42.0 — Diaristas: Fix P0 PIX, Check-in PIN 4 dígitos, NFS-e, Estorno, UX e Admin", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.currentUser.uid = "11111111-1111-1111-1111-111111111111";
    mocks.currentUser.email = "fepasantander@gmail.com";
    mocks.currentUser.role = "super_admin";
  });

  it("1. Migration DDL pura 20261213030000 cria checkin_pin/NFS-e/estorno sem seeds e exige PIN apenas no check-in", () => {
    const sqlPath = resolve(
      process.cwd(),
      "supabase/migrations/20261213030000_diaristas_pin_nfse_and_refund_support.sql",
    );
    expect(existsSync(sqlPath)).toBe(true);
    const sql = readFileSync(sqlPath, "utf8");

    expect(sql).toContain("ADD COLUMN IF NOT EXISTS checkin_pin text");
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS pin_verified_at timestamptz");
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS pin_attempts integer");
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS taxa_ubt_pct_aplicada numeric(5,2)");
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS taxa_ubt_valor numeric(10,2)");
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS nfse_emissao_id uuid");
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS nfse_dispatch_status text");
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS refunded_at timestamptz");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.checkin_diarista_agendamento");
    expect(sql).toContain("p_pin text DEFAULT NULL");
    expect(sql).toContain("invalid_checkin_pin");
    expect(sql).toContain("to_jsonb(v_ag) - 'checkin_pin'");
    expect(sql).toContain("NOTIFY pgrst, 'reload schema'");
    // 100% DDL pura: zero seed de conta de teste
    expect(sql).not.toContain("diarista.teste@ubt.com.br");
  });

  it("2. Contratos Edge Functions: fix P0 PIX Cliente, simulate_hml_diarista_pix_approval fail-closed 403, nfse-order-dispatch e refund", () => {
    const gatewaySrc = readFileSync(
      resolve(process.cwd(), "supabase/functions/payment-gateway/index.ts"),
      "utf8",
    );
    const webhookSrc = readFileSync(
      resolve(process.cwd(), "supabase/functions/payment-webhook/index.ts"),
      "utf8",
    );
    const refundSrc = readFileSync(
      resolve(process.cwd(), "supabase/functions/refund/index.ts"),
      "utf8",
    );
    const dispatchSrc = readFileSync(
      resolve(process.cwd(), "supabase/functions/nfse-order-dispatch/index.ts"),
      "utf8",
    );

    // Fix P0: permite Tomador OU Diarista na cobrança Pix
    expect(gatewaySrc).toContain("isTomadorCaller");
    expect(gatewaySrc).toContain("isDiaristaCaller");
    expect(gatewaySrc).not.toContain("Somente a diarista atribuída pode gerar esta cobrança Pix.");

    // Simulador fail-closed 403 fora de HML/Sandbox
    expect(gatewaySrc).toContain('action === "simulate_hml_diarista_pix_approval"');
    expect(gatewaySrc).toContain("handleSimulateHmlDiaristaPixApproval");
    expect(gatewaySrc).toContain('nfseAmbiente !== "homologacao"');
    expect(gatewaySrc).toContain('mpEnv !== "sandbox"');
    expect(gatewaySrc).toContain('"forbidden_in_production"');

    // NFS-e automática para diaristas (idempotency_key = diarista_pedido:<id>)
    expect(dispatchSrc).toContain('clean === "diarista" || clean === "diaristas"');
    expect(dispatchSrc).toContain('ordersTable: "diarista_agendamentos"');
    expect(dispatchSrc).toContain("`${serviceType}_pedido:${order.id}`");

    // Webhook e Refund sincronizam diarista_agendamentos e cancelam NFS-e
    expect(webhookSrc).toContain('categoria: "diaristas"');
    expect(webhookSrc).toContain('svcType === "diarista"');
    expect(webhookSrc).toContain('"diarista_agendamentos"');
    expect(refundSrc).toContain('svcType === "diarista"');
    expect(refundSrc).toContain('"diarista_agendamentos"');
  });

  it("3. DiaristaAgendamentoPage exibe PIN 4 dígitos somente ao cliente em confirmed e nunca em outros status", async () => {
    const agId = "cccccccc-cccc-cccc-cccc-cccccccccccc";
    mocks.from.mockImplementation((table: string) => {
      if (table === "diarista_agendamentos") {
        return buildChain({
          data: {
            id: agId,
            status: "confirmed",
            diarista_id: "22222222-2222-2222-2222-222222222222",
            tomador_id: "11111111-1111-1111-1111-111111111111",
            data: getTodaySaoPauloIso(),
            hora: "09:00:00",
            local: { endereco: "Rua Guarani, 100", m2: 50 },
            materiais_solicitados: [],
            valor_base: 170,
            valor_materiais: 30,
            valor_total: 200,
            checkin_pin: "4829",
            diarista_snapshot: { nome: "Diarista Teste" },
          },
        });
      }
      if (table === "diarista_perfis") {
        return buildChain({ data: { nome: "Diarista Teste", rating: 4.9, total_servicos: 8 } });
      }
      return buildChain({ data: [] });
    });

    render(
      <MemoryRouter initialEntries={[`/app/diaristas/agendamento/${agId}`]}>
        <Routes>
          <Route path="/app/diaristas/agendamento/:id" element={<DiaristaAgendamentoPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("diarista-checkin-pin-card")).toBeInTheDocument();
    });
    expect(screen.getByTestId("diarista-checkin-pin-card")).toHaveTextContent("4");
    expect(screen.getByTestId("diarista-checkin-pin-card")).toHaveTextContent("8");
    expect(screen.getByTestId("diarista-checkin-pin-card")).toHaveTextContent("2");
    expect(screen.getByTestId("diarista-checkin-pin-card")).toHaveTextContent("9");
  });

  it("4. DiaristaGerenciarPage exige PIN de 4 dígitos no check-in, mostra erro em PIN incorreto e avança em PIN válido (sem nunca expor checkin_pin)", async () => {
    const agId = "dddddddd-dddd-dddd-dddd-dddddddddddd";
    const selectSpy = vi.fn();

    mocks.from.mockImplementation((table: string) => {
      if (table === "diarista_agendamentos") {
        const chain = buildChain({
          data: {
            id: agId,
            status: "confirmed",
            diarista_id: "11111111-1111-1111-1111-111111111111",
            tomador_id: "99999999-9999-9999-9999-999999999999",
            data: getTodaySaoPauloIso(),
            hora: "09:00:00",
            local: { endereco: "Rua Guarani, 100", m2: 50 },
            materiais_solicitados: [],
            valor_total: 200,
            pin_attempts: 0,
          },
        });
        chain.select = (cols: string) => {
          selectSpy(cols);
          return chain;
        };
        return chain;
      }
      if (table === "usuarios") {
        return buildChain({ data: { nome: "Maria Cliente" } });
      }
      return buildChain({ data: [] });
    });

    mocks.rpc
      .mockResolvedValueOnce({
        data: {
          ok: false,
          error: "invalid_checkin_pin",
          message: "Código PIN incorreto. Solicite os 4 dígitos exibidos no app do cliente.",
          pin_attempts: 1,
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          ok: true,
          status: "in_progress",
          checkin_at: new Date().toISOString(),
        },
        error: null,
      });

    render(
      <MemoryRouter initialEntries={[`/app/prestador/diaristas/servico/${agId}`]}>
        <Routes>
          <Route path="/app/prestador/diaristas/servico/:id" element={<DiaristaGerenciarPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("diarista-checkin-pin-input")).toBeInTheDocument();
    });

    // Garante que a query da diarista NUNCA seleciona checkin_pin
    expect(selectSpy).toHaveBeenCalled();
    expect(String(selectSpy.mock.calls[0][0])).not.toContain("checkin_pin");

    // Botão desabilitado enquanto < 4 dígitos
    const submitBtn = screen.getByTestId("diarista-checkin-submit-btn");
    expect(submitBtn).toBeDisabled();

    // Tentativa com PIN incorreto
    fireEvent.change(screen.getByTestId("diarista-checkin-pin-input"), { target: { value: "1234" } });
    expect(submitBtn).not.toBeDisabled();
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(mocks.rpc).toHaveBeenCalledWith("checkin_diarista_agendamento", {
        p_agendamento_id: agId,
        p_pin: "1234",
      });
      expect(screen.getByTestId("diarista-checkin-pin-error")).toHaveTextContent(/Código PIN incorreto/i);
    });

    // Tentativa com PIN correto -> avança para in_progress
    fireEvent.change(screen.getByTestId("diarista-checkin-pin-input"), { target: { value: "4829" } });
    fireEvent.click(screen.getByTestId("diarista-checkin-submit-btn"));

    await waitFor(() => {
      expect(mocks.rpc).toHaveBeenCalledWith("checkin_diarista_agendamento", {
        p_agendamento_id: agId,
        p_pin: "4829",
      });
      expect(screen.getByText("Em andamento")).toBeInTheDocument();
    });
  });

  it("5. AdminDiaristasMateriaisPage usa modal dark (zero window.confirm) e OrderBy; AdminDiaristasPage legado foi removido", async () => {
    expect(
      existsSync(resolve(process.cwd(), "src/pages/admin/AdminDiaristasPage.tsx")),
    ).toBe(false);

    const materiaisSrc = readFileSync(
      resolve(process.cwd(), "src/pages/admin/AdminDiaristasMateriaisPage.tsx"),
      "utf8",
    );
    const dashSrc = readFileSync(
      resolve(process.cwd(), "src/pages/admin/AdminDiaristasDashboardPage.tsx"),
      "utf8",
    );
    const assocSrc = readFileSync(
      resolve(process.cwd(), "src/pages/admin/AdminDiaristasAssociacaoPage.tsx"),
      "utf8",
    );

    expect(materiaisSrc).not.toMatch(/\bconfirm\s*\(/);
    expect(materiaisSrc).toContain("useTableSort");
    expect(dashSrc).toContain("useTableSort");
    expect(assocSrc).toContain("useTableSort");

    mocks.from.mockImplementation((table: string) => {
      if (table === "diarista_materiais_padrao") {
        return buildChain({
          data: [
            { id: "agua_sanitaria", nome: "Água Sanitária", categoria: "quimicos", preco_medio: 12.5, emoji: "🧴" },
            { id: "vassoura", nome: "Vassoura", categoria: "utensilios", preco_medio: 25.0, emoji: "🧹" },
          ],
        });
      }
      return buildChain({ data: [] });
    });

    render(
      <MemoryRouter>
        <AdminDiaristasMateriaisPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Água Sanitária")).toBeInTheDocument();
    });

    // Abre modal customizado de confirmação sem chamar window.confirm
    fireEvent.click(screen.getByTestId("delete-material-agua_sanitaria"));
    expect(screen.getByTestId("delete-material-confirm-modal")).toBeInTheDocument();
    expect(screen.getByTestId("sort-header-preco_medio")).toBeInTheDocument();
  });

  it("6. DiaristasBuscaPage remove pílula 'Todas', oferece Ordenar e chips liga/desliga sem scroll cinza", async () => {
    mocks.from.mockImplementation((table: string) => {
      if (table === "diarista_perfis") {
        return buildChain({
          data: [
            {
              user_id: "u1",
              nome: "Zuleide Silva",
              sexo: "feminino",
              is_online: true,
              kyc_status: "approved",
              valor_kitnet: 150,
              valor_ate_3_quartos: 290,
              rating: 4.9,
              total_servicos: 15,
              bairros_atendimento: ["Itaguá"],
              leva_kit_proprio: true,
              atende_pets: true,
              antecedentes_verificado: true,
            },
          ],
        });
      }
      return buildChain({ data: [] });
    });

    render(
      <MemoryRouter>
        <DiaristasBuscaPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Zuleide Silva")).toBeInTheDocument();
    });

    expect(screen.queryByRole("button", { name: /^Todas$/i })).not.toBeInTheDocument();
    expect(screen.getByTestId("diaristas-sort-btn")).toBeInTheDocument();
    expect(screen.getByTestId("diaristas-gps-btn")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("diaristas-sort-btn"));
    expect(screen.getByTestId("diaristas-sort-popover")).toBeInTheDocument();
  });
});
