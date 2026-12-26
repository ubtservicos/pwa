import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

import {
  clearFeedbackTrackedEvents,
  inferFailingAction,
  sanitizeFeedbackText,
  type FeedbackTrackedEvent,
} from "@/lib/feedbackContextTracker";
import {
  PROVIDER_NOTIF_PREFS_STORAGE_KEY,
  saveLocalNotificationPrefs,
} from "@/lib/notificationPreferences";
import {
  PROVIDER_VIBRATION_PATTERN,
  PROVIDER_VISUAL_ALERT_EVENT,
  TANGARA_SOUND_PATH,
  resetProviderAlertDedup,
  triggerProviderOrderAlert,
} from "@/lib/providerOrderAlert";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  storageUpload: vi.fn(),
  storageCreateSignedUrl: vi.fn(),
  toastShow: vi.fn(),
  sonnerSuccess: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (...args: any[]) => mocks.from(...args),
    storage: {
      from: () => ({
        upload: (...args: any[]) => mocks.storageUpload(...args),
        createSignedUrl: (...args: any[]) => mocks.storageCreateSignedUrl(...args),
      }),
    },
    auth: {
      getUser: vi.fn().mockResolvedValue({
        data: { user: { id: "user-123", email: "cliente@ubatuba.test" } },
        error: null,
      }),
    },
  },
}));

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({
    loading: false,
    refresh: vi.fn(),
    context: {
      user_id: "admin-1",
      email: "fepasantander@gmail.com",
      nome: "Super Admin",
      tipo_pessoa: "PF",
      is_cnpj: false,
      global_role: "super_admin",
      has_admin_access: true,
      has_app_access: true,
      memberships: [],
      establishment_memberships: [],
      pending_unlink_requests: [],
    },
  }),
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "provider-1",
    role: "prestador",
    email: "prestador@ubatuba.test",
    name: "Prestador Teste",
    isLoading: false,
  }),
}));

vi.mock("@/components/admin/AdminToast", () => ({
  useAdminToast: () => ({ show: mocks.toastShow }),
}));

vi.mock("@/services/AnalyticsService", () => ({
  trackEvent: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: {
    success: (...args: any[]) => mocks.sonnerSuccess(...args),
    error: vi.fn(),
  },
}));

import { ReportProblemModal } from "@/components/feedback/ReportProblemModal";
import AdminFeedbacksPage from "@/pages/admin/AdminFeedbacksPage";
import ConfigNotificacoesPage from "@/pages/ConfigNotificacoesPage";
import { ProviderOrderAlertOverlay } from "@/components/ProviderOrderAlertOverlay";

function buildChain(rows: any[] | any, insertSpy?: any, updateSpy?: any) {
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    order: () => chain,
    limit: () => chain,
    maybeSingle: () => Promise.resolve({ data: Array.isArray(rows) ? rows[0] ?? null : rows, error: null }),
    insert: (payload: any) => {
      if (insertSpy) insertSpy(payload);
      return Promise.resolve({ data: [payload], error: null });
    },
    update: (payload: any) => {
      if (updateSpy) updateSpy(payload);
      return {
        eq: () => Promise.resolve({ data: [payload], error: null }),
      };
    },
    then: (resolve: any) => Promise.resolve({ data: rows, error: null }).then(resolve),
  };
  return chain;
}

describe("v1.46.0 — Feedback com print/inferência automática, Admin Feedbacks e Alertas Sensoriais 3x", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearFeedbackTrackedEvents();
    resetProviderAlertDedup();
    window.localStorage.clear();
  });

  it("1. inferFailingAction infere corretamente erro HTTP + último clique + rota sem vazar senhas, JWTs ou CPF", () => {
    const now = 1_765_700_000_000;
    const events: FeedbackTrackedEvent[] = [
      {
        kind: "nav",
        at: now - 25_000,
        route: "/app/pizzas/pedido/abc-123",
        vertical: "pizzas",
      },
      {
        kind: "click",
        at: now - 10_000,
        route: "/app/pizzas/pedido/abc-123",
        vertical: "pizzas",
        label: "Gerar PIX",
      },
      {
        kind: "network_error",
        at: now - 8_000,
        route: "/app/pizzas/pedido/abc-123",
        vertical: "pizzas",
        status: 502,
        detail: "POST /functions/v1/payment-gateway",
      },
    ];

    const summary = inferFailingAction(events, "/app/pizzas/pedido/abc-123", now);
    expect(summary).toContain("Pizzas");
    expect(summary).toContain("Gerar PIX");
    expect(summary).toContain("HTTP 502");
    expect(summary).toContain("há 8s");

    // Sanitização estrita de segredos/PII
    const sanitized = sanitizeFeedbackText(
      "Bearer secretToken999 password=minhasenha cpf 123.456.789-01 eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc123456",
    );
    expect(sanitized).not.toContain("secretToken999");
    expect(sanitized).not.toContain("minhasenha");
    expect(sanitized).not.toContain("123.456.789-01");
    expect(sanitized).not.toContain("eyJhbGci");
  });

  it("2. ReportProblemModal exibe as 3 opções, badge de print automático e envia print + payload para user_feedbacks", async () => {
    const insertSpy = vi.fn();
    mocks.storageUpload.mockResolvedValue({ data: { path: "user-123/shot.jpg" }, error: null });
    mocks.from.mockImplementation((table: string) => {
      if (table === "user_feedbacks") return buildChain([], insertSpy);
      return buildChain([]);
    });

    const onClose = vi.fn();
    const fakeBlob = new Blob(["fake-jpg"], { type: "image/jpeg" });

    render(
      <ReportProblemModal
        open
        onClose={onClose}
        screenshot={{ blob: fakeBlob, previewDataUrl: "data:image/jpeg;base64,ZmFrZQ==", note: null }}
        inferredAction="Em Pizzas (/app/pizzas), a ação 'Gerar PIX' falhou com HTTP 502 há 5s."
        technicalContext={{
          app_version: "v1.46.0",
          sw_version: "v71",
          role_mode: "comprar",
          route_path: "/app/pizzas",
          vertical: "pizzas",
          viewport: "393x852",
          online: true,
          gps_permission: "granted",
          user_agent: "Mobile · Android · Chrome",
          timeline: [],
          recent_errors: [],
        }}
        routePath="/app/pizzas"
        userId="user-123"
        userName="Cliente Teste"
        userEmail="cliente@ubatuba.test"
        roleMode="comprar"
      />,
    );

    expect(screen.getByTestId("feedback-option-erro")).toHaveTextContent("Informar erro");
    expect(screen.getByTestId("feedback-option-sugestao")).toHaveTextContent("Sugestão");
    expect(screen.getByTestId("feedback-option-duvida")).toHaveTextContent("Tenho uma dúvida");
    expect(screen.getByTestId("feedback-auto-capture-badge")).toHaveTextContent(
      /Print da tela e contexto da ação capturados automaticamente/i,
    );

    fireEvent.click(screen.getByTestId("feedback-option-sugestao"));
    fireEvent.change(screen.getByTestId("feedback-message-input"), {
      target: { value: "Adicionar filtro de bebidas sem açúcar." },
    });
    fireEvent.click(screen.getByTestId("feedback-submit-btn"));

    await waitFor(() => {
      expect(mocks.storageUpload).toHaveBeenCalledTimes(1);
      expect(insertSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          user_id: "user-123",
          tipo: "sugestao",
          status: "novo",
          mensagem: "Adicionar filtro de bebidas sem açúcar.",
          route_path: "/app/pizzas",
          vertical: "pizzas",
        }),
      );
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("3. AdminFeedbacksPage filtra por tipo/status, abre modal com print (Signed URL), inferência da ação e salva triagem", async () => {
    const updateSpy = vi.fn();
    mocks.storageCreateSignedUrl.mockResolvedValue({
      data: { signedUrl: "https://storage.local/signed-shot.jpg" },
      error: null,
    });
    mocks.from.mockImplementation((table: string) => {
      if (table === "user_feedbacks") {
        return buildChain(
          [
            {
              id: "fb-1",
              user_id: "u-1",
              user_name: "Maria Silva",
              user_email: "maria@ubatuba.test",
              user_role_mode: "comprar",
              tipo: "erro",
              status: "novo",
              mensagem: "Cliquei em Gerar PIX e deu erro.",
              inferred_action: "Em Pizzas (/app/pizzas), a ação 'Gerar PIX' falhou com HTTP 502 há 8s.",
              route_path: "/app/pizzas",
              vertical: "pizzas",
              screenshot_path: "u-1/shot.jpg",
              technical_context: {
                app_version: "v1.46.0",
                sw_version: "v71",
                viewport: "393x852",
                online: true,
                gps_permission: "granted",
                user_agent: "Mobile · Android · Chrome",
                timeline: [{ kind: "click", label: "Gerar PIX", route: "/app/pizzas" }],
                recent_errors: [{ kind: "network_error", status: 502, detail: "POST /payment-gateway", route: "/app/pizzas" }],
              },
              admin_notes: null,
              resolved_at: null,
              resolved_by: null,
              created_at: "2026-12-14T15:00:00.000Z",
              updated_at: "2026-12-14T15:00:00.000Z",
            },
            {
              id: "fb-2",
              user_id: "u-2",
              user_name: "João Souza",
              user_email: "joao@ubatuba.test",
              user_role_mode: "vender",
              tipo: "sugestao",
              status: "resolvido",
              mensagem: "Mais opções de tamanho.",
              inferred_action: "Usuário estava em Adegas (/app/adegas).",
              route_path: "/app/adegas",
              vertical: "adegas",
              screenshot_path: null,
              technical_context: {},
              admin_notes: "Planejado",
              resolved_at: "2026-12-14T16:00:00.000Z",
              resolved_by: "admin-1",
              created_at: "2026-12-14T14:00:00.000Z",
              updated_at: "2026-12-14T16:00:00.000Z",
            },
          ],
          undefined,
          updateSpy,
        );
      }
      return buildChain([]);
    });

    render(
      <MemoryRouter initialEntries={["/admin/feedbacks"]}>
        <AdminFeedbacksPage />
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("feedback-row-fb-1")).toBeInTheDocument();
    expect(screen.getByTestId("kpi-feedback-total")).toHaveTextContent("2");
    expect(screen.getByTestId("kpi-feedback-erros")).toHaveTextContent("1");
    expect(screen.getByTestId("kpi-feedback-novos")).toHaveTextContent("1");

    // Filtrar apenas por "Informar erro"
    fireEvent.click(screen.getByTestId("filter-tipo-erro"));
    expect(screen.queryByTestId("feedback-row-fb-2")).toBeNull();
    expect(screen.getByTestId("feedback-row-fb-1")).toBeInTheDocument();

    // Abrir detalhes e verificar print + inferência + salvar triagem
    fireEvent.click(screen.getByTestId("feedback-row-fb-1"));
    expect(await screen.findByTestId("admin-feedback-detail-modal")).toBeInTheDocument();
    expect(screen.getByTestId("feedback-detail-inferred-action")).toHaveTextContent(/Gerar PIX.*HTTP 502/i);
    expect(screen.getByTestId("feedback-detail-message")).toHaveTextContent("Cliquei em Gerar PIX e deu erro.");

    const img = (await screen.findByTestId("feedback-detail-screenshot-img")) as HTMLImageElement;
    expect(img.src).toBe("https://storage.local/signed-shot.jpg");

    fireEvent.change(screen.getByTestId("feedback-triage-status-select"), { target: { value: "em_analise" } });
    fireEvent.change(screen.getByTestId("feedback-triage-notes-input"), { target: { value: "Em verificação." } });
    fireEvent.click(screen.getByTestId("feedback-triage-save-btn"));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          status: "em_analise",
          admin_notes: "Em verificação.",
        }),
      );
    });
  });

  it("4. providerOrderAlert toca /sounds/tangara-dancarino.mp3 quando sound=true (com fallback se play rejeitar), respeita os 3 toggles e deduplica por orderId", async () => {
    const pauseMock = vi.fn();
    const playMock = vi.fn().mockResolvedValue(undefined);
    const createdSrcs: string[] = [];
    const vibrateMock = vi.fn().mockReturnValue(true);
    const visualListener = vi.fn();

    class FakeAudio {
      src: string;
      preload = "";
      volume = 1;
      currentTime = 5;
      pause = pauseMock;
      play = playMock;
      constructor(src: string) {
        this.src = src;
        createdSrcs.push(src);
      }
    }

    const origAudio = (globalThis as any).Audio;
    (globalThis as any).Audio = FakeAudio;
    Object.defineProperty(navigator, "vibrate", {
      configurable: true,
      value: vibrateMock,
    });

    window.addEventListener(PROVIDER_VISUAL_ALERT_EVENT, visualListener);

    try {
      // Todos os 3 ligados -> dispara Tangará Dançarino (/sounds/tangara-dancarino.mp3), visual 3x e vibração 3 pulsos
      const res1 = triggerProviderOrderAlert({
        orderId: "ord-1",
        prefsOverride: { sound: true, visual: true, vibration: true },
      });
      expect(res1).toEqual({
        triggered: true,
        deduplicated: false,
        soundFired: true,
        visualFired: true,
        vibrationFired: true,
      });
      expect(createdSrcs).toEqual([TANGARA_SOUND_PATH]);
      expect(TANGARA_SOUND_PATH).toBe("/sounds/tangara-dancarino.mp3");
      expect(pauseMock).toHaveBeenCalledTimes(1);
      expect(playMock).toHaveBeenCalledTimes(1);
      expect(visualListener).toHaveBeenCalledTimes(1);
      expect(vibrateMock).toHaveBeenCalledWith([...PROVIDER_VIBRATION_PATTERN]);

      // Deduplicação estrita para o mesmo orderId
      const resDup = triggerProviderOrderAlert({
        orderId: "ord-1",
        prefsOverride: { sound: true, visual: true, vibration: true },
      });
      expect(resDup.deduplicated).toBe(true);
      expect(playMock).toHaveBeenCalledTimes(1);

      // Apenas vibração ligada (som e visual desligados) -> silêncio garantido
      vi.clearAllMocks();
      const resVibOnly = triggerProviderOrderAlert({
        orderId: "ord-2",
        prefsOverride: { sound: false, visual: false, vibration: true },
      });
      expect(resVibOnly.soundFired).toBe(false);
      expect(resVibOnly.visualFired).toBe(false);
      expect(resVibOnly.vibrationFired).toBe(true);
      expect(playMock).not.toHaveBeenCalled();
      expect(visualListener).not.toHaveBeenCalled();
      expect(vibrateMock).toHaveBeenCalledTimes(1);

      // Fallback seguro caso play() rejeite (ex.: bloqueio autoplay) sem lançar erro não tratado
      playMock.mockRejectedValueOnce(new Error("NotAllowedError"));
      const resReject = triggerProviderOrderAlert({
        orderId: "ord-3",
        prefsOverride: { sound: true, visual: false, vibration: false },
      });
      expect(resReject.soundFired).toBe(true);
      await Promise.resolve();
    } finally {
      (globalThis as any).Audio = origAudio;
      window.removeEventListener(PROVIDER_VISUAL_ALERT_EVENT, visualListener);
    }
  });

  it("5. ConfigNotificacoesPage exibe 'Sinal sonoro (Tangará Dançarino)', persiste em localStorage/DB e aciona overlay visual ao clicar em 'Testar alertas agora'", async () => {
    const updateSpy = vi.fn();
    mocks.from.mockImplementation((table: string) => {
      if (table === "usuarios") {
        return buildChain(
          { notification_prefs: { sound: true, visual: true, vibration: true } },
          undefined,
          updateSpy,
        );
      }
      return buildChain([]);
    });

    saveLocalNotificationPrefs({ sound: true, visual: true, vibration: true });

    render(
      <MemoryRouter initialEntries={["/app/config/notificacoes"]}>
        <ConfigNotificacoesPage />
        <ProviderOrderAlertOverlay />
      </MemoryRouter>,
    );

    expect(await screen.findByText(/Sinal sonoro \(Tangará Dançarino\)/i)).toBeInTheDocument();
    expect(screen.getByText(/pássaro símbolo de Ubatuba/i)).toBeInTheDocument();
    expect(screen.getByText(/Sinal visual/i)).toBeInTheDocument();
    expect(screen.getByText(/Vibração/i)).toBeInTheDocument();

    const testBtn = screen.getByTestId("notif-test-alerts-btn");
    fireEvent.click(testBtn);

    // Overlay global da borda verde-neon 3x aparece na tela
    const overlay = await screen.findByTestId("provider-order-alert-overlay");
    expect(overlay.className).toContain("ubt-neon-border-flash-3x");

    // Desligar toggle de som persiste em localStorage e usuarios.notification_prefs
    const soundSwitch = screen.getByTestId("notif-toggle-sound").querySelector("button");
    expect(soundSwitch).toBeTruthy();
    fireEvent.click(soundSwitch!);

    await waitFor(() => {
      const saved = JSON.parse(window.localStorage.getItem(PROVIDER_NOTIF_PREFS_STORAGE_KEY) || "{}");
      expect(saved.sound).toBe(false);
      expect(updateSpy).toHaveBeenCalledWith({
        notification_prefs: { sound: false, visual: true, vibration: true },
      });
    });
  });

  it("6. Auditoria estática: asset tangara-dancarino.mp3 existe, pré-cacheado no SW v72, migration DDL pura e 7 painéis integrados", () => {
    const audioPath = path.resolve(process.cwd(), "public/sounds/tangara-dancarino.mp3");
    expect(fs.existsSync(audioPath)).toBe(true);
    expect(fs.statSync(audioPath).size).toBeGreaterThan(10_000);

    const sql = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/20261214020000_user_feedbacks_and_provider_alert_prefs.sql"),
      "utf8",
    );
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.user_feedbacks");
    expect(sql).toContain("'feedback-screenshots'");
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS notification_prefs jsonb");
    expect(sql).toContain("NOTIFY pgrst, 'reload schema'");
    expect(sql).not.toMatch(/INSERT INTO\s+public\.(user_feedbacks|usuarios)/i);

    const swSrc = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf8");
    const htmlSrc = fs.readFileSync(path.resolve(process.cwd(), "index.html"), "utf8");
    expect(swSrc).toContain("ubt-v104-prod-20261222");
    expect(swSrc).toContain("/sounds/tangara-dancarino.mp3");
    expect(htmlSrc).toContain("sw.js?v=20261222_v104");

    const providerFiles = [
      "src/pages/estabelecimento/EstabelecimentoHomePage.tsx",
      "src/pages/PrestadorPizzaOnlinePage.tsx",
      "src/pages/PrestadorAdegaOnlinePage.tsx",
      "src/components/entregador/EntregadorMultiStorePanel.tsx",
      "src/pages/DiaristaAgendaPage.tsx",
      "src/pages/PrestadorMototaxiOnline.tsx",
      "src/pages/PrestadorCarroOnline.tsx",
    ];
    for (const rel of providerFiles) {
      const src = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
      expect(src, `${rel} deve importar providerOrderAlert`).toContain("@/lib/providerOrderAlert");
    }
  });
});
