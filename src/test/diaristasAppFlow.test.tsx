import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import React from "react";

const mocks = vi.hoisted(() => {
  const rpc = vi.fn();
  const invoke = vi.fn();
  const upload = vi.fn();
  const getPublicUrl = vi.fn();
  const from = vi.fn();
  const channelOn = vi.fn();
  const channelSubscribe = vi.fn();
  const removeChannel = vi.fn();
  const storageFrom = vi.fn();
  const toastError = vi.fn();
  const toastSuccess = vi.fn();
  const toastInfo = vi.fn();

  return {
    rpc,
    invoke,
    upload,
    getPublicUrl,
    from,
    channelOn,
    channelSubscribe,
    removeChannel,
    storageFrom,
    toastError,
    toastSuccess,
    toastInfo,
  };
});

vi.mock("sonner", () => ({
  toast: {
    error: mocks.toastError,
    success: mocks.toastSuccess,
    info: mocks.toastInfo,
  },
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: mocks.rpc,
    from: mocks.from,
    functions: { invoke: mocks.invoke },
    storage: { from: mocks.storageFrom },
    channel: vi.fn(() => {
      const ch: any = {
        on: (...args: any[]) => {
          mocks.channelOn(...args);
          return ch;
        },
        subscribe: () => {
          mocks.channelSubscribe();
          return ch;
        },
      };
      return ch;
    }),
    removeChannel: mocks.removeChannel,
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "11111111-1111-1111-1111-111111111111",
    name: "Cliente Teste",
    email: "cliente@ubt.app",
    role: "tomador",
    sexo: "feminino",
    kycStatus: "none",
    carroKycStatus: "none",
    ambulanteKycStatus: "none",
    diaristaKycStatus: "none",
    isLoading: false,
  }),
}));

vi.mock("@/contexts/RideContext", () => ({
  useRide: () => ({ state: { origin: null } }),
}));

vi.mock("@/hooks/useGeolocation", () => ({
  useGeolocation: () => ({ address: "Rua Guarani, 100 - Itaguá, Ubatuba - SP" }),
}));

vi.mock("@/lib/geoService", () => ({
  reverseGeocode: vi.fn().mockResolvedValue("Itaguá, Ubatuba - SP"),
}));

vi.mock("@/services/GeofenceService", () => ({
  validateGeofence: () => ({ inside: true }),
}));

vi.mock("@/services/AnalyticsService", () => ({
  trackEvent: vi.fn(),
}));

vi.mock("@/services/LoggingService", () => ({
  logSystem: vi.fn(),
}));

vi.mock("@/components/Payment/CheckoutUniversal", () => ({
  default: (props: any) => (
    <div
      data-testid="mock-checkout-universal"
      data-service-type={props.serviceType}
      data-service-id={props.serviceId}
      data-provider-id={props.providerId}
      data-amount={String(props.amount)}
    >
      CheckoutUniversal Mock ({props.serviceType})
    </div>
  ),
}));

import DiaristasBuscaPage from "@/pages/DiaristasBuscaPage";
import DiaristaAgendarPage from "@/pages/DiaristaAgendarPage";
import DiaristaAgendamentoPage from "@/pages/DiaristaAgendamentoPage";
import DiaristaOnboardingPage from "@/pages/DiaristaOnboardingPage";
import DiaristaGerenciarPage from "@/pages/DiaristaGerenciarPage";
import {
  getTodaySaoPauloIso,
  isTodayInSaoPaulo,
} from "@/components/diaristas/DiaristaTrustBadges";
import {
  paymentToTransaction,
  type PaymentHistoryRow,
} from "@/services/PaymentHistoryService";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function buildChain(result: { data?: any; error?: any }, eqTracker?: Array<[string, any]>) {
  const promise = Promise.resolve({ data: result.data ?? null, error: result.error ?? null });
  const chain: any = {
    select: () => chain,
    eq: (col: string, val: any) => {
      if (eqTracker) eqTracker.push([col, val]);
      return chain;
    },
    in: () => chain,
    gt: () => chain,
    gte: () => chain,
    or: () => chain,
    order: () => chain,
    limit: () => chain,
    insert: vi.fn(() => chain),
    update: vi.fn(() => chain),
    upsert: vi.fn(() => chain),
    single: () => promise,
    maybeSingle: () => promise,
    then: (res: any, rej: any) => promise.then(res, rej),
  };
  return chain;
}

describe("Diaristas Phase 2 — App Tomador, Prestador, KYC, Checkout e Extrato", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.scrollTo = vi.fn();
    Element.prototype.scrollIntoView = vi.fn();
    localStorage.clear();
    mocks.upload.mockResolvedValue({ data: { path: "diarista/u/doc.jpg" }, error: null });
    mocks.getPublicUrl.mockImplementation((p: string) => ({
      data: { publicUrl: `https://storage.ubt.test/kyc-documents/${p}` },
    }));
    mocks.storageFrom.mockReturnValue({
      upload: mocks.upload,
      getPublicUrl: mocks.getPublicUrl,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("1. DiaristasBuscaPage remove botão [DEBUG], filtra is_online=true (KYC não-impeditivo v1.60.0) e exibe selos não impeditivos", async () => {
    const eqCalls: Array<[string, any]> = [];
    mocks.from.mockImplementation((table: string) => {
      if (table === "diarista_perfis") {
        return buildChain(
          {
            data: [
              {
                user_id: "22222222-2222-2222-2222-222222222222",
                nome: "Maria Aprovada",
                sexo: "feminino",
                is_online: true,
                kyc_status: "approved",
                valor_por_m2: 3.5,
                valor_minimo: 140,
                minimo_m2: 40,
                rating: 4.9,
                total_servicos: 12,
                bairros_atendimento: ["Itaguá", "Centro"],
                location: { lat: -23.45, lng: -45.07 },
                disponibilidade: { seg: true, qua: true },
                materiais: ["produtos"],
                anos_experiencia: 6,
                leva_kit_proprio: true,
                atende_pets: true,
                antecedentes_verificado: true,
                mei_cnpj: "12345678000199",
              },
              {
                user_id: "33333333-3333-3333-3333-333333333333",
                nome: "Joana Pendente",
                sexo: "feminino",
                is_online: true,
                kyc_status: "pending",
                valor_por_m2: 3.0,
                minimo_m2: 40,
              },
            ],
          },
          eqCalls,
        );
      }
      return buildChain({ data: [] });
    });

    render(
      <MemoryRouter>
        <DiaristasBuscaPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Maria Aprovada")).toBeInTheDocument();
    });

    expect(screen.queryByText(/\[DEBUG\]/i)).not.toBeInTheDocument();
    // v1.60.0: KYC pendente não impede visibilidade de diaristas online; filtro de vitrine é is_online=true
    expect(screen.getByText("Joana Pendente")).toBeInTheDocument();
    expect(eqCalls).toContainEqual(["is_online", true]);
    expect(eqCalls).not.toContainEqual(["kyc_status", "approved"]);

    expect(screen.getByText("6 anos de exp.")).toBeInTheDocument();
    expect(screen.getByText("Kit Próprio")).toBeInTheDocument();
    expect(screen.getByText("Atende Pets")).toBeInTheDocument();
    expect(screen.getByText("Antecedentes Verificados")).toBeInTheDocument();
    expect(screen.getByText("MEI")).toBeInTheDocument();
  });

  it("2. DiaristaAgendarPage chama RPC create_diarista_agendamento e exibe erro limpo em conflito (sem fallback localStorage)", async () => {
    const diaristaId = "22222222-2222-2222-2222-222222222222";
    const todayIso = getTodaySaoPauloIso();
    const dayNum = Number(todayIso.slice(8, 10));

    mocks.from.mockImplementation((table: string) => {
      if (table === "diarista_perfis") {
        return buildChain({
          data: {
            user_id: diaristaId,
            nome: "Maria Aprovada",
            sexo: "feminino",
            valor_por_m2: 4,
            valor_minimo: 150,
            minimo_m2: 40,
            disponibilidade: { dom: true, seg: true, ter: true, qua: true, qui: true, sex: true, sab: true },
            horarios_por_dia: {
              dom: ["09:00"],
              seg: ["09:00"],
              ter: ["09:00"],
              qua: ["09:00"],
              qui: ["09:00"],
              sex: ["09:00"],
              sab: ["09:00"],
            },
            materiais_detalhes: [],
          },
        });
      }
      return buildChain({ data: [] });
    });

    mocks.rpc.mockImplementation((fnName: string) => {
      if (fnName === "create_diarista_agendamento") {
        return Promise.resolve({
          data: null,
          error: {
            code: "23505",
            message: "Horário indisponível: esta diarista já possui um agendamento neste dia e horário.",
          },
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    render(
      <MemoryRouter initialEntries={[`/app/diaristas/agendar/${diaristaId}`]}>
        <Routes>
          <Route path="/app/diaristas/agendar/:prestadorId" element={<DiaristaAgendarPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("diarista-next-to-date-btn")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("diarista-faixa-ate_2_quartos"));
    fireEvent.click(screen.getByTestId("diarista-next-to-date-btn"));

    fireEvent.click(screen.getByRole("button", { name: String(dayNum) }));
    fireEvent.click(screen.getByRole("button", { name: "09:00" }));
    fireEvent.click(screen.getByTestId("diarista-next-to-summary-btn"));

    fireEvent.click(screen.getByTestId("diarista-honesty-checkbox"));
    fireEvent.click(screen.getByTestId("diarista-confirm-booking-btn"));

    await waitFor(() => {
      expect(mocks.rpc).toHaveBeenCalledWith(
        "create_diarista_agendamento",
        expect.objectContaining({
          p_diarista_id: diaristaId,
          p_data: todayIso,
          p_hora: "09:00",
          p_faixa_imovel: "ate_2_quartos",
          p_declaracao_honestidade_aceita: true,
        }),
      );
    });

    expect(mocks.toastError).toHaveBeenCalledWith(
      expect.stringMatching(/já está ocupado|outro horário/i),
    );
    expect(screen.queryByText("Agendamento Solicitado!")).not.toBeInTheDocument();
    expect(localStorage.length).toBe(0);
  });

  it("3. DiaristaAgendamentoPage exibe CheckoutUniversal (serviceType='diarista') somente em completed, nunca chama checkout legado, e cancela via RPC", async () => {
    const agId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
    const diaristaId = "22222222-2222-2222-2222-222222222222";

    // Case A: completed -> shows real payment + CheckoutUniversal on Cartão tab
    mocks.from.mockImplementation((table: string) => {
      if (table === "diarista_agendamentos") {
        return buildChain({
          data: {
            id: agId,
            status: "completed",
            diarista_id: diaristaId,
            tomador_id: "11111111-1111-1111-1111-111111111111",
            data: "2026-11-28",
            hora: "09:00:00",
            local: { endereco: "Rua Guarani, 100", m2: 60 },
            materiais_solicitados: [],
            valor_base: 210,
            valor_materiais: 0,
            valor_total: 210,
            diarista_snapshot: { nome: "Maria Aprovada" },
          },
        });
      }
      if (table === "diarista_perfis") {
        return buildChain({ data: { nome: "Maria Aprovada", rating: 5, total_servicos: 10 } });
      }
      if (table === "diarista_avaliacoes") {
        return buildChain({ data: null });
      }
      return buildChain({ data: [] });
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={[`/app/diaristas/agendamento/${agId}`]}>
        <Routes>
          <Route path="/app/diaristas/agendamento/:id" element={<DiaristaAgendamentoPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Pagamento da Diária")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Cartão/i }));
    const checkoutEl = screen.getByTestId("mock-checkout-universal");
    expect(checkoutEl).toHaveAttribute("data-service-type", "diarista");
    expect(checkoutEl).toHaveAttribute("data-service-id", agId);
    expect(checkoutEl).toHaveAttribute("data-provider-id", diaristaId);
    expect(checkoutEl).toHaveAttribute("data-amount", "210");
    expect(mocks.invoke).not.toHaveBeenCalledWith("checkout", expect.anything());
    unmount();

    // Case B: confirmed -> hides CheckoutUniversal and cancels via cancel_diarista_agendamento RPC
    mocks.from.mockImplementation((table: string) => {
      if (table === "diarista_agendamentos") {
        return buildChain({
          data: {
            id: agId,
            status: "confirmed",
            diarista_id: diaristaId,
            tomador_id: "11111111-1111-1111-1111-111111111111",
            data: "2026-11-28",
            hora: "09:00:00",
            local: { endereco: "Rua Guarani, 100", m2: 60 },
            materiais_solicitados: [],
            valor_base: 210,
            valor_materiais: 0,
            valor_total: 210,
            diarista_snapshot: { nome: "Maria Aprovada" },
          },
        });
      }
      if (table === "diarista_perfis") {
        return buildChain({ data: { nome: "Maria Aprovada", rating: 5, total_servicos: 10 } });
      }
      return buildChain({ data: [] });
    });
    mocks.rpc.mockResolvedValueOnce({ data: { id: agId, status: "cancelled_tomador" }, error: null });

    render(
      <MemoryRouter initialEntries={[`/app/diaristas/agendamento/${agId}`]}>
        <Routes>
          <Route path="/app/diaristas/agendamento/:id" element={<DiaristaAgendamentoPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Cancelar agendamento")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("mock-checkout-universal")).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("Cancelar agendamento"));
    fireEvent.change(screen.getByPlaceholderText(/Precisei reagendar/i), {
      target: { value: "Imprevisto familiar" },
    });
    fireEvent.click(screen.getByText("Confirmar cancelamento"));

    await waitFor(() => {
      expect(mocks.rpc).toHaveBeenCalledWith("cancel_diarista_agendamento", {
        p_agendamento_id: agId,
        p_reason: "Imprevisto familiar",
      });
    });
  });

  it("4. DiaristaOnboardingPage submete submit_diarista_kyc com selos opcionais vazios (não impeditivos) e upload em kyc-documents", async () => {
    mocks.from.mockImplementation(() => buildChain({ data: [] }));
    mocks.rpc.mockImplementation((fn: string) => {
      if (fn === "get_my_diarista_profile") return Promise.resolve({ data: null, error: null });
      if (fn === "get_my_cadastral_profile") {
        return Promise.resolve({
          data: {
            nome: "Ana Diarista",
            cpf: "12345678909",
            telefone: "12999998888",
            chave_pix: "12345678909",
          },
          error: null,
        });
      }
      if (fn === "submit_diarista_kyc") {
        return Promise.resolve({ data: { kyc_status: "pending" }, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    });

    render(
      <MemoryRouter initialEntries={["/app/prestador/diaristas/onboarding"]}>
        <Routes>
          <Route path="/app/prestador/diaristas/onboarding" element={<DiaristaOnboardingPage />} />
          <Route path="/app/prestador/diaristas/kyc-pending" element={<div>KYC Pendente Diarista</div>} />
          <Route path="/app/prestador/diaristas/agenda" element={<div>Agenda Diarista</div>} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Cadastro Diarista")).toBeInTheDocument();
    });

    // Select sexo & bairro
    fireEvent.click(screen.getByText("feminino"));
    fireEvent.click(screen.getByText("Selecione os bairros..."));
    fireEvent.click(screen.getByText("Itaguá"));
    fireEvent.click(screen.getByText("Pronto"));

    // Upload the 4 mandatory KYC docs to kyc-documents
    const dummyFile = new File(["doc"], "doc.jpg", { type: "image/jpeg" });
    for (const label of [
      "RG ou CNH (Frente)",
      "RG ou CNH (Verso)",
      "Selfie segurando o documento",
      "Comprovante de Residência",
    ]) {
      fireEvent.change(screen.getByLabelText(label), { target: { files: [dummyFile] } });
    }

    await waitFor(() => {
      expect(mocks.storageFrom).toHaveBeenCalledWith("kyc-documents");
      expect(mocks.upload).toHaveBeenCalledTimes(4);
    });

    // Submit WITHOUT filling optional trust badges (proving non-blocking!)
    fireEvent.click(screen.getByText("Enviar Cadastro KYC"));

    await waitFor(() => {
      expect(mocks.rpc).toHaveBeenCalledWith(
        "submit_diarista_kyc",
        expect.objectContaining({
          p_nome: "Ana Diarista",
          p_cpf: "12345678909",
          p_sexo: "feminino",
          p_bairros_atendimento: ["Itaguá"],
          p_anos_experiencia: null,
          p_antecedentes_photo_url: null,
          p_certificado_photo_url: null,
          p_mei_cnpj: null,
        }),
      );
    });

    // v1.60.0: KYC não-impeditivo redireciona diretamente para a agenda operacional
    await waitFor(() => {
      expect(screen.getByText("Agenda Diarista")).toBeInTheDocument();
    });
  });

  it("5. DiaristaGerenciarPage usa America/Sao_Paulo para isToday e nunca exibe 'Você recebeu' antes de paid", async () => {
    // 2026-11-29T02:30:00Z is 2026-11-28 23:30 in America/Sao_Paulo (UTC-3)!
    const lateNightBrtInUtc = new Date("2026-11-29T02:30:00.000Z");
    expect(getTodaySaoPauloIso(lateNightBrtInUtc)).toBe("2026-11-28");
    expect(isTodayInSaoPaulo("2026-11-28", lateNightBrtInUtc)).toBe(true);
    expect(isTodayInSaoPaulo("2026-11-29", lateNightBrtInUtc)).toBe(false);

    const agId = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";

    // status === completed -> MUST NOT show "Você recebeu", MUST show "Aguardando pagamento do cliente"
    mocks.from.mockImplementation((table: string) => {
      if (table === "diarista_agendamentos") {
        return buildChain({
          data: {
            id: agId,
            status: "completed",
            diarista_id: "11111111-1111-1111-1111-111111111111",
            tomador_id: "99999999-9999-9999-9999-999999999999",
            data: getTodaySaoPauloIso(),
            hora: "09:00:00",
            local: { endereco: "Rua Guarani, 100", m2: 50 },
            materiais_solicitados: [],
            valor_total: 200,
            checkin_at: "2026-11-28T12:00:00.000Z",
            checkout_at: "2026-11-28T16:00:00.000Z",
          },
        });
      }
      if (table === "usuarios") {
        return buildChain({ data: { nome: "João Cliente" } });
      }
      return buildChain({ data: [] });
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={[`/app/prestador/diaristas/servico/${agId}`]}>
        <Routes>
          <Route path="/app/prestador/diaristas/servico/:id" element={<DiaristaGerenciarPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Aguardando pagamento do cliente")).toBeInTheDocument();
    });
    expect(screen.queryByText(/Você recebeu/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Cobrar PIX Presencial/i })).toBeInTheDocument();
    unmount();

    // status === paid -> NOW shows "Você recebeu"
    mocks.from.mockImplementation((table: string) => {
      if (table === "diarista_agendamentos") {
        return buildChain({
          data: {
            id: agId,
            status: "paid",
            diarista_id: "11111111-1111-1111-1111-111111111111",
            tomador_id: "99999999-9999-9999-9999-999999999999",
            data: getTodaySaoPauloIso(),
            hora: "09:00:00",
            local: { endereco: "Rua Guarani, 100", m2: 50 },
            materiais_solicitados: [],
            valor_total: 200,
          },
        });
      }
      if (table === "usuarios") {
        return buildChain({ data: { nome: "João Cliente" } });
      }
      return buildChain({ data: [] });
    });

    render(
      <MemoryRouter initialEntries={[`/app/prestador/diaristas/servico/${agId}`]}>
        <Routes>
          <Route path="/app/prestador/diaristas/servico/:id" element={<DiaristaGerenciarPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Você recebeu")).toBeInTheDocument();
    });
  });

  it("6. PaymentHistoryService e GerenciarPage exibem 'Diária Diaristas UBT' com split real 90/10 (zero percentuais legados 2%/1,5%)", () => {
    const baseRow: PaymentHistoryRow = {
      payment_id: "pay-dia-1",
      transaction_id: "tx-dia-12345678",
      payment_status: "approved",
      service_id: "abcdef12-3456-7890-abcd-ef1234567890",
      service_type: "diarista",
      total_amount: 200,
      provider_amount: 180,
      ubt_amount: 15,
      entity_amount: 1,
      prize_worker_amount: 1,
      prize_consumer_amount: 1,
      godparent_amount: 2,
      payment_route: "platform",
      paid_at: "2026-11-28T16:30:00.000Z",
      participant_role: "prestador",
      origin: { address: "Diarista: Maria" },
      destination: { address: "Rua Guarani, 100 · 60m²" },
      distance_km: null,
      duration_min: 240,
      ride_type: "diarista",
      ride_status: "paid",
      payment_method: "pix",
    };

    const providerTx = paymentToTransaction(baseRow);
    expect(providerTx.description).toBe("Diária Diaristas UBT · #ABCDEF12");
    expect(providerTx.type).toBe("entrada");
    expect(providerTx.amount).toBe(180);
    expect(providerTx.splitAmounts).toEqual({
      provider: 180,
      ubt: 15,
      entity: 1,
      prizeWorker: 1,
      prizeConsumer: 1,
      godparent: 2,
    });

    const tomadorTx = paymentToTransaction({ ...baseRow, participant_role: "tomador" });
    expect(tomadorTx.description).toBe("Diária Diaristas UBT · #ABCDEF12");
    expect(tomadorTx.type).toBe("saida");
    expect(tomadorTx.amount).toBe(200);

    // Static guard: GerenciarPage no longer contains fabricated legacy 2% / 1.5% Diaristas splits or "Faxina Residencial UBT"
    const gerenciarSource = readFileSync(
      resolve(process.cwd(), "src/pages/GerenciarPage.tsx"),
      "utf8",
    );
    expect(gerenciarSource).not.toContain("Faxina Residencial UBT");
    expect(gerenciarSource).not.toContain("splitPercent: 1.5");
    expect(gerenciarSource).not.toContain("splitPercent: 2");
  });
});
