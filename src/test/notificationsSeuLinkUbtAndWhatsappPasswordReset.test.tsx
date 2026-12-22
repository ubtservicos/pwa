import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { readFileSync } from "fs";
import { resolve } from "path";

const mockInvoke = vi.fn();
const mockUsuarioUpdate = vi.fn();
const mockUsuarioMaybeSingle = vi.fn();
const mockNotifOrder = vi.fn();
const mockNotifUpdate = vi.fn();

const mockChannel = {
  on: vi.fn().mockReturnThis(),
  subscribe: vi.fn().mockReturnThis(),
};

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "user-123" } }, error: null }),
    },
    functions: {
      invoke: (...args: unknown[]) => mockInvoke(...args),
    },
    channel: vi.fn(() => mockChannel),
    removeChannel: vi.fn(),
    from: (table: string) => {
      if (table === "in_app_notifications") {
        return {
          select: () => ({
            eq: () => ({
              order: () => ({
                limit: () => mockNotifOrder(),
              }),
            }),
          }),
          update: (payload: unknown) => {
            mockNotifUpdate(payload);
            return {
              eq: () => ({
                eq: () => Promise.resolve({ error: null }),
              }),
            };
          },
          delete: () => ({
            eq: () => Promise.resolve({ error: null }),
          }),
        };
      }
      if (table === "usuarios") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () => mockUsuarioMaybeSingle(),
            }),
          }),
          update: (payload: unknown) => {
            mockUsuarioUpdate(payload);
            return {
              eq: () => Promise.resolve({ error: null }),
            };
          },
        };
      }
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: () => Promise.resolve({ data: null, error: null }),
          }),
        }),
      };
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "user-123",
    name: "Maria Silva",
    email: "maria@ubt.com.br",
    referralCode: "maria-ubt",
  }),
}));

import InAppNotificationBell from "@/components/notifications/InAppNotificationBell";
import {
  SEU_LINK_UBT_TIP_DISMISS_LABEL,
  getSeuLinkUbtTipStorageKey,
} from "@/lib/notificationPreferences";
import {
  WhatsAppClientModal,
  WHATSAPP_TEMPLATE_OPTIONS,
  WHATSAPP_ENTIDADE_TEMPLATE_OPTIONS,
} from "@/components/admin/AdminClienteActionsModals";
import RedefinirSenhaPage from "@/pages/RedefinirSenhaPage";

function LocationEcho() {
  const loc = useLocation();
  return <div data-testid="current-route">{`${loc.pathname}${loc.hash}`}</div>;
}

describe("v1.48.0 — Notificações Mobile + Seu link UBT fixo + WhatsApp Redefinir Senha", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    mockUsuarioMaybeSingle.mockResolvedValue({
      data: {
        notification_prefs: {
          sound: true,
          visual: false,
          vibration: true,
        },
      },
      error: null,
    });
    mockNotifOrder.mockResolvedValue({
      data: [
        {
          id: "notif-1",
          user_id: "user-123",
          title: "Aviso de pedido",
          message: "Seu pedido foi confirmado.",
          read_status: false,
          link: null,
          created_at: new Date().toISOString(),
        },
      ],
      error: null,
    });
  });

  it("1. InAppNotificationBell renderiza painel responsivo mobile sem corte esquerdo e exibe notificação fixa 'Conheça o Seu link UBT'", async () => {
    render(
      <MemoryRouter initialEntries={["/app/home"]}>
        <Routes>
          <Route
            path="*"
            element={
              <>
                <InAppNotificationBell />
                <LocationEcho />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    // 1 notificação não lida do banco + 1 fixa = 2 no badge
    await waitFor(() => {
      expect(screen.getByTestId("in-app-notification-badge")).toHaveTextContent("2");
    });

    fireEvent.click(screen.getByTestId("in-app-notification-bell-btn"));

    const panel = screen.getByTestId("in-app-notifications-panel");
    expect(panel.className).toContain("fixed");
    expect(panel.className).toContain("left-3");
    expect(panel.className).toContain("right-3");
    expect(panel.className).toContain("max-w-md");
    expect(panel.className).toContain("sm:absolute");
    expect(panel.className).toContain("sm:right-0");
    expect(screen.getByTestId("in-app-notifications-backdrop")).toBeInTheDocument();

    expect(screen.getByTestId("pinned-seu-link-ubt-notification")).toBeInTheDocument();
    expect(screen.getByText("Conheça o Seu link UBT")).toBeInTheDocument();

    // Clicar em "Marcar lidas" limpa a do banco mas NÃO desliga a notificação fixa
    fireEvent.click(screen.getByTestId("in-app-mark-all-read-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("in-app-notification-badge")).toHaveTextContent("1");
    });
    expect(screen.getByTestId("pinned-seu-link-ubt-notification")).toBeInTheDocument();

    // Clicar no card leva a /app/config/perfil#seu-link-ubt e NÃO desliga a notificação
    fireEvent.click(screen.getByTestId("pinned-seu-link-ubt-notification"));
    expect(screen.getByTestId("current-route")).toHaveTextContent("/app/config/perfil#seu-link-ubt");
    expect(window.localStorage.getItem(getSeuLinkUbtTipStorageKey("user-123"))).not.toBe("true");
  });

  it("2. Clicar no botão explícito desliga permanentemente a notificação fixa preservando sound/visual/vibration em notification_prefs", async () => {
    render(
      <MemoryRouter initialEntries={["/app/home"]}>
        <InAppNotificationBell />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId("in-app-notification-bell-btn"));
    const dismissBtn = screen.getByTestId("dismiss-seu-link-ubt-tip-btn");
    expect(dismissBtn).toHaveTextContent(SEU_LINK_UBT_TIP_DISMISS_LABEL);

    fireEvent.click(dismissBtn);

    await waitFor(() => {
      expect(screen.queryByTestId("pinned-seu-link-ubt-notification")).not.toBeInTheDocument();
    });

    expect(window.localStorage.getItem(getSeuLinkUbtTipStorageKey("user-123"))).toBe("true");

    await waitFor(() => {
      expect(mockUsuarioUpdate).toHaveBeenCalledWith({
        notification_prefs: {
          sound: true,
          visual: false,
          vibration: true,
          seu_link_ubt_tip_dismissed: true,
        },
      });
    });
  });

  it("3. WhatsAppClientModal oferece opção '5. Redefinir senha' e '6. Mensagem livre', gera link seguro e preenche o texto editável", async () => {
    expect(WHATSAPP_TEMPLATE_OPTIONS.map((o) => o.label)).toContain("5. Redefinir senha");
    expect(WHATSAPP_TEMPLATE_OPTIONS.map((o) => o.label)).toContain("6. Mensagem livre");
    expect(WHATSAPP_ENTIDADE_TEMPLATE_OPTIONS.map((o) => o.label)).toContain("5. Redefinir senha");
    expect(WHATSAPP_ENTIDADE_TEMPLATE_OPTIONS.map((o) => o.label)).toContain("6. Mensagem livre");

    let resolveInvoke: ((val: unknown) => void) | null = null;
    mockInvoke.mockImplementation(
      () =>
        new Promise((resolvePromise) => {
          resolveInvoke = resolvePromise;
        }),
    );

    render(
      <WhatsAppClientModal
        client={{
          id: "00000000-0000-4000-8000-000000000001",
          name: "João Pescador",
          email: "joao@ubt.com.br",
          phone: "(12) 99700-1122",
        }}
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId("whatsapp-template-redefinir_senha"));

    // Enquanto gera o link, botão Abrir no WhatsApp deve ficar desabilitado
    expect(screen.getByTestId("whatsapp-open-btn")).toBeDisabled();
    expect(mockInvoke).toHaveBeenCalledWith("password-reset-link", {
      body: expect.objectContaining({
        action: "create",
        user_id: "00000000-0000-4000-8000-000000000001",
      }),
    });

    resolveInvoke?.({
      data: {
        ok: true,
        reset_url: "https://ubtservicos.vercel.app/redefinir-senha?token=abcdef1234567890",
        expires_at: new Date(Date.now() + 86400_000).toISOString(),
      },
      error: null,
    });

    await waitFor(() => {
      const textarea = screen.getByTestId("whatsapp-message-textarea") as HTMLTextAreaElement;
      expect(textarea.value).toContain(
        "https://ubtservicos.vercel.app/redefinir-senha?token=abcdef1234567890",
      );
      expect(textarea.value).toContain("24 horas");
      expect(textarea.value).toContain("e-mail cadastrado");
    });

    expect(screen.getByTestId("whatsapp-open-btn")).not.toBeDisabled();
  });

  it("4. /redefinir-senha mostra estado amigável para token expirado/inválido", async () => {
    mockInvoke.mockResolvedValueOnce({
      data: { valid: false, reason: "expired" },
      error: null,
    });

    render(
      <MemoryRouter initialEntries={["/redefinir-senha?token=expired-token-123456789012345678901234"]}>
        <Routes>
          <Route path="/redefinir-senha" element={<RedefinirSenhaPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("redefinir-senha-invalid")).toBeInTheDocument();
    });
    expect(screen.getByText("Este link expirou")).toBeInTheDocument();
  });

  it("5. /redefinir-senha rejeita e-mail divergente com mensagem clara e conclui com sucesso quando e-mail confere", async () => {
    mockInvoke
      .mockResolvedValueOnce({
        data: { valid: true, expires_at: new Date(Date.now() + 3600_000).toISOString() },
        error: null,
      })
      .mockResolvedValueOnce({
        data: null,
        error: {
          message: "Edge Function returned a non-2xx status code",
          context: {
            json: async () => ({
              ok: false,
              reason: "email_mismatch",
              error: "O e-mail informado não confere com o e-mail cadastrado nesta conta.",
            }),
          },
        },
      })
      .mockResolvedValueOnce({
        data: { ok: true },
        error: null,
      });

    render(
      <MemoryRouter initialEntries={["/redefinir-senha?token=valid-token-12345678901234567890123456"]}>
        <Routes>
          <Route path="/redefinir-senha" element={<RedefinirSenhaPage />} />
          <Route path="/login" element={<div data-testid="login-screen">Login</div>} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("redefinir-senha-email-input")).toBeInTheDocument();
    });

    // Tentativa com e-mail errado
    fireEvent.change(screen.getByTestId("redefinir-senha-email-input"), {
      target: { value: "errado@ubt.com.br" },
    });
    fireEvent.change(screen.getByTestId("redefinir-senha-password-input"), {
      target: { value: "novaSenha123" },
    });
    fireEvent.change(screen.getByTestId("redefinir-senha-confirm-input"), {
      target: { value: "novaSenha123" },
    });
    fireEvent.click(screen.getByTestId("redefinir-senha-submit-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("redefinir-senha-error")).toHaveTextContent(
        "O e-mail informado não confere com o e-mail cadastrado nesta conta.",
      );
    });

    // Tentativa com e-mail correto
    fireEvent.change(screen.getByTestId("redefinir-senha-email-input"), {
      target: { value: "maria@ubt.com.br" },
    });
    fireEvent.click(screen.getByTestId("redefinir-senha-submit-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("redefinir-senha-success")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("redefinir-senha-go-login-btn"));
    expect(screen.getByTestId("login-screen")).toBeInTheDocument();
  });

  it("6. Contrato estático: migration DDL pura com RLS fechado, Edge Function segura (SHA-256 + zero PII), âncora #seu-link-ubt, rota /redefinir-senha e SW v76", () => {
    const migSrc = readFileSync(
      resolve(process.cwd(), "supabase/migrations/20261215030000_admin_whatsapp_password_reset_tokens.sql"),
      "utf-8",
    );
    expect(migSrc).toContain("CREATE TABLE IF NOT EXISTS public.password_reset_tokens");
    expect(migSrc).toContain("ENABLE ROW LEVEL SECURITY");
    expect(migSrc).toContain("REVOKE ALL ON TABLE public.password_reset_tokens FROM anon, authenticated");
    expect(migSrc).not.toMatch(/CREATE\s+POLICY/i);
    expect(migSrc).not.toMatch(/INSERT\s+INTO/i);
    expect(migSrc).toContain("NOTIFY pgrst, 'reload schema'");

    const fnSrc = readFileSync(
      resolve(process.cwd(), "supabase/functions/password-reset-link/index.ts"),
      "utf-8",
    );
    expect(fnSrc).toContain('crypto.subtle.digest("SHA-256"');
    expect(fnSrc).toContain('action === "create"');
    expect(fnSrc).toContain('action === "validate"');
    expect(fnSrc).toContain('action === "confirm"');
    expect(fnSrc).toContain("O e-mail informado não confere com o e-mail cadastrado nesta conta.");
    expect(fnSrc).toContain("MAX_FAILED_ATTEMPTS = 5");

    const perfilSrc = readFileSync(resolve(process.cwd(), "src/pages/ConfigPerfilPage.tsx"), "utf-8");
    expect(perfilSrc).toContain('id="seu-link-ubt"');
    expect(perfilSrc).toContain("scroll-mt-20");
    expect(perfilSrc).toContain("scrollIntoView");

    const appSrc = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf-8");
    expect(appSrc).toContain('path="/redefinir-senha"');

    const bellSrc = readFileSync(
      resolve(process.cwd(), "src/components/notifications/InAppNotificationBell.tsx"),
      "utf-8",
    );
    expect(bellSrc).not.toContain("window.alert(");
    expect(bellSrc).not.toContain("window.confirm(");
    expect(bellSrc).toContain("no-scrollbar");

    const resetPageSrc = readFileSync(resolve(process.cwd(), "src/pages/RedefinirSenhaPage.tsx"), "utf-8");
    expect(resetPageSrc).not.toContain("window.alert(");
    expect(resetPageSrc).not.toContain("window.confirm(");

    const swSrc = readFileSync(resolve(process.cwd(), "public/sw.js"), "utf-8");
    const htmlSrc = readFileSync(resolve(process.cwd(), "index.html"), "utf-8");
    expect(swSrc).toContain("ubt-v100-prod-20261222");
    expect(htmlSrc).toContain("sw.js?v=20261222_v100");
  });
});
