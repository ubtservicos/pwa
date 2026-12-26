import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { readFileSync } from "fs";
import { resolve } from "path";

const mockFeedbackRows = vi.fn();
const mockUsuarioPhoneLookup = vi.fn();
const mockGetSession = vi.fn();
const mockToastShow = vi.fn();

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: (...args: unknown[]) => mockGetSession(...args),
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "u-1", email: "user@ubt.com" } }, error: null }),
    },
    storage: {
      from: () => ({
        createSignedUrl: vi.fn().mockResolvedValue({ data: { signedUrl: null }, error: null }),
      }),
    },
    from: (table: string) => {
      if (table === "user_feedbacks") {
        return {
          select: () => ({
            order: () => ({
              limit: () => mockFeedbackRows(),
            }),
          }),
          update: () => ({
            eq: () => Promise.resolve({ error: null }),
          }),
        };
      }
      if (table === "usuarios") {
        return {
          select: () => ({
            eq: (_col: string, val: string) => ({
              maybeSingle: () => mockUsuarioPhoneLookup(val),
            }),
          }),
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

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({
    context: {
      user_id: "u-1",
      email: "user@ubt.com",
      nome: "Usuário Teste",
      tipo_pessoa: "PF",
      is_cnpj: false,
      global_role: "usuario",
      has_admin_access: false,
      has_app_access: true,
      memberships: [],
      establishment_memberships: [],
      pending_unlink_requests: [],
    },
    loading: false,
  }),
  fetchAccessContext: vi.fn(),
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "u-1",
    name: "Usuário Teste",
    email: "user@ubt.com",
  }),
}));

vi.mock("@/components/admin/AdminToast", () => ({
  useAdminToast: () => ({
    show: (...args: unknown[]) => mockToastShow(...args),
  }),
}));

import {
  hasEffectiveAdminDestination,
  resolveAdminDestination,
  resolvePostLoginDestination,
  sanitizePostAuthRoute,
  type AccessContextData,
} from "@/lib/accessControl";
import BottomNav from "@/components/app/BottomNav";
import NotFound from "@/pages/NotFound";
import AdminFeedbacksPage, {
  buildFeedbackWhatsAppReplyMessage,
  buildFeedbackWhatsAppUrl,
  normalizeBrazilWhatsAppPhone,
} from "@/pages/admin/AdminFeedbacksPage";
import {
  clearFeedbackTrackedEvents,
  getFeedbackTrackedEvents,
  parseUserAgentDeviceInfo,
} from "@/lib/feedbackContextTracker";
import {
  buildErrorDiagnosisPrompt,
  normalizeFeedbackDiagnostics,
} from "@/lib/feedbackPromptBuilder";

function RouteEcho() {
  const loc = useLocation();
  return <div data-testid="route-echo">{`${loc.pathname}${loc.hash}`}</div>;
}

function makeCtx(overrides: Partial<AccessContextData> = {}): AccessContextData {
  return {
    user_id: "u-test",
    email: "teste@ubt.com",
    nome: "Teste",
    tipo_pessoa: "PF",
    is_cnpj: false,
    global_role: "usuario",
    has_admin_access: false,
    has_app_access: true,
    memberships: [],
    establishment_memberships: [],
    pending_unlink_requests: [],
    ...overrides,
  };
}

describe("v1.48.1 — Fix 404 & Loop /login↔/admin, Avatar Header, Seu link no BottomNav e Diagnóstico/Prompt em /admin/feedbacks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearFeedbackTrackedEvents();
    mockGetSession.mockResolvedValue({ data: { session: { user: { id: "u-1" } } } });
    mockUsuarioPhoneLookup.mockResolvedValue({ data: null, error: null });
  });

  it("1. Elimina loop /login↔/admin para conta PJ sem membership (caso real tropicalgroovesongs@gmail.com) e sanitiza rotas", () => {
    const tropicalPjWithoutMembership = makeCtx({
      user_id: "747af48a-2956-444c-a8ea-b8e053badeb4",
      email: "tropicalgroovesongs@gmail.com",
      nome: "Tropical Groove Songs",
      tipo_pessoa: "PJ",
      is_cnpj: true,
      global_role: "usuario",
      has_admin_access: false,
      has_app_access: false,
      memberships: [],
      establishment_memberships: [],
    });

    expect(hasEffectiveAdminDestination(tropicalPjWithoutMembership)).toBe(false);
    expect(resolveAdminDestination(tropicalPjWithoutMembership)).toBe("/app/home");
    expect(resolvePostLoginDestination(tropicalPjWithoutMembership, { preLaunchMode: false })).toBe(
      "/app/home",
    );
    expect(sanitizePostAuthRoute("/admin", tropicalPjWithoutMembership)).toBe("/app/home");
    expect(sanitizePostAuthRoute("/admin/clientes", tropicalPjWithoutMembership)).toBe("/app/home");
    expect(sanitizePostAuthRoute("/app/perfil", tropicalPjWithoutMembership)).toBe("/app/config/perfil");
    expect(sanitizePostAuthRoute("/login", tropicalPjWithoutMembership)).toBe("/app/home");

    // PJ com membership ativa continua indo para sua área Admin normalmente
    const pjWithAssoc = makeCtx({
      is_cnpj: true,
      global_role: "usuario",
      has_admin_access: true,
      memberships: [
        {
          membership_id: "m-1",
          associacao_id: "a-1",
          associacao_nome: "Côco & Cia",
          categoria: "coleta_seletiva",
          role: "gestao",
        },
      ],
    });
    expect(hasEffectiveAdminDestination(pjWithAssoc)).toBe(true);
    expect(resolvePostLoginDestination(pjWithAssoc)).toBe("/admin/coco");
  });

  it("2. BottomNav exibe atalho 'Seu link' (aria-label='Seu link UBT') em 4 itens (comum) e 5 itens (Admin), navega para /app/config/perfil#seu-link-ubt com estado ativo exclusivo", () => {
    const regularCtx = makeCtx({ user_id: "u-common", email: "cliente@ubt.com", global_role: "usuario" });

    const { unmount } = render(
      <MemoryRouter initialEntries={["/app/home"]}>
        <Routes>
          <Route
            path="*"
            element={
              <>
                <BottomNav accessContextOverride={regularCtx} />
                <RouteEcho />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    const nav = screen.getByTestId("bottom-nav");
    expect(nav.querySelectorAll("a, button")).toHaveLength(4);
    const seuLinkBtn = screen.getByTestId("bottom-nav-seu-link-tab");
    expect(seuLinkBtn).toHaveAttribute("aria-label", "Seu link UBT");
    expect(seuLinkBtn).toHaveTextContent("Seu link");

    fireEvent.click(seuLinkBtn);
    expect(screen.getByTestId("route-echo")).toHaveTextContent("/app/config/perfil#seu-link-ubt");
    expect(seuLinkBtn).toHaveAttribute("aria-current", "page");

    unmount();

    const adminCtx = makeCtx({
      user_id: "u-admin",
      email: "fepasantander@gmail.com",
      global_role: "super_admin",
      has_admin_access: true,
    });
    render(
      <MemoryRouter initialEntries={["/app/home"]}>
        <BottomNav accessContextOverride={adminCtx} />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("bottom-nav").querySelectorAll("a, button")).toHaveLength(5);
    expect(screen.getByTestId("bottom-nav-seu-link-tab")).toBeInTheDocument();
    expect(screen.getByTestId("bottom-nav-admin-tab")).toBeInTheDocument();
  });

  it("3. NotFound.tsx exibe tela PT-BR Dark Gamer/Bet, registra evento [404] no tracker e redireciona para /app/home quando autenticado", async () => {
    render(
      <MemoryRouter initialEntries={["/rota-inexistente-teste?origem=email"]}>
        <Routes>
          <Route path="/app/home" element={<div data-testid="home-screen">Home UBT</div>} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText("Página não encontrada")).toBeInTheDocument();
    expect(screen.getByTestId("not-found-attempted-path")).toHaveTextContent(
      "/rota-inexistente-teste?origem=email",
    );

    const events = getFeedbackTrackedEvents();
    expect(events.some((e) => e.status === 404 && String(e.detail || "").includes("[404]"))).toBe(true);

    await waitFor(() => {
      expect(mockGetSession).toHaveBeenCalled();
    });

    fireEvent.click(screen.getByTestId("not-found-go-home-btn"));
    expect(screen.getByTestId("home-screen")).toBeInTheDocument();
  });

  it("4. parseUserAgentDeviceInfo identifica corretamente Windows 11 Desktop, iPhone iOS Safari e Android PWA", () => {
    const winDesktop = parseUserAgentDeviceInfo(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      {
        platform: "Windows",
        platformVersion: "15.0.0",
        architecture: "x86",
        mobile: false,
        fullVersionList: [{ brand: "Google Chrome", version: "131.0.6778.86" }],
        isPwaStandalone: false,
      },
    );
    expect(winDesktop.device_type).toBe("Desktop");
    expect(winDesktop.os_name).toBe("Windows");
    expect(winDesktop.os_version).toBe("11");
    expect(winDesktop.browser_name).toBe("Chrome");
    expect(winDesktop.browser_version).toBe("131.0");
    expect(winDesktop.is_pwa_standalone).toBe(false);

    const iphoneSafari = parseUserAgentDeviceInfo(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1",
      { isPwaStandalone: false, touchPoints: 5 },
    );
    expect(iphoneSafari.device_type).toBe("Mobile");
    expect(iphoneSafari.os_name).toBe("iOS");
    expect(iphoneSafari.os_version).toBe("18.2");
    expect(iphoneSafari.device_model).toBe("iPhone");
    expect(iphoneSafari.browser_name).toBe("Safari");
    expect(iphoneSafari.browser_version).toBe("18.2");

    const androidPwa = parseUserAgentDeviceInfo(
      "Mozilla/5.0 (Linux; Android 15; SM-S918B Build/AP3A) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
      { isPwaStandalone: true, touchPoints: 5 },
    );
    expect(androidPwa.device_type).toBe("Mobile");
    expect(androidPwa.os_name).toBe("Android");
    expect(androidPwa.os_version).toBe("15");
    expect(androidPwa.device_model).toBe("SM-S918B");
    expect(androidPwa.is_pwa_standalone).toBe(true);
  });

  it("5. buildErrorDiagnosisPrompt e AdminFeedbacksPage exibem ficha completa sem truncamento, timeline integral, fallback legado e botão 'Copiar Prompt do Erro'", async () => {
    const legacyRow = {
      id: "811b0c02-147c-4ff2-aab6-292935a47378",
      user_id: "747af48a-2956-444c-a8ea-b8e053badeb4",
      user_name: "Tropical Groove Songs",
      user_email: "tropicalgroovesongs@gmail.com",
      user_role_mode: "comprar",
      tipo: "erro" as const,
      status: "novo" as const,
      mensagem: "a tela cai qdo tento finalizar o cadastro ou entrar novamente",
      inferred_action: "Usuário estava na tela App UBT (/app/perfil).",
      route_path: "/app/perfil",
      vertical: "geral",
      screenshot_path: "prints/shot-1.png",
      admin_notes: null,
      resolved_at: null,
      resolved_by: null,
      created_at: "2026-12-15T15:06:16.245Z",
      updated_at: "2026-12-15T15:06:16.245Z",
      technical_context: {
        app_version: "v1.47.2",
        sw_version: "v75",
        viewport: "1536x791",
        online: true,
        gps_permission: "granted",
        user_agent: "Desktop · Windows · Chrome",
        recent_errors: [],
        timeline: Array.from({ length: 12 }, (_, idx) => ({
          kind: "nav",
          at: 1797347114877 + idx * 50,
          route: idx === 11 ? "/app/perfil" : idx % 2 === 0 ? "/login" : "/admin",
          label: idx === 11 ? "Navegou para /app/perfil" : idx % 2 === 0 ? "Navegou para /login" : "Navegou para /admin",
          vertical: "geral",
        })),
      },
    };

    const diag = normalizeFeedbackDiagnostics(legacyRow);
    expect(diag.osLabel).toBe("Windows");
    expect(diag.browserLabel).toBe("Chrome");
    expect(diag.timeline).toHaveLength(12);

    const prompt = buildErrorDiagnosisPrompt(legacyRow);
    expect(prompt).toContain("811b0c02-147c-4ff2-aab6-292935a47378");
    expect(prompt).toContain("tropicalgroovesongs@gmail.com");
    expect(prompt).toContain("/app/perfil");
    expect(prompt).toContain("Timeline Completa dos Últimos Eventos (12)");
    expect(prompt).toContain("identifique a causa raiz e gere o prompt cirúrgico para o Antigravity");

    mockFeedbackRows.mockResolvedValueOnce({ data: [legacyRow], error: null });
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    render(
      <MemoryRouter initialEntries={["/admin/feedbacks"]}>
        <AdminFeedbacksPage />
      </MemoryRouter>,
    );

    const rowEl = await screen.findByTestId("feedback-row-811b0c02-147c-4ff2-aab6-292935a47378");
    fireEvent.click(rowEl);

    await waitFor(() => {
      expect(screen.getByTestId("feedback-detail-diagnostics")).toBeInTheDocument();
    });
    expect(screen.getByTestId("diag-os")).toHaveTextContent("Windows");
    expect(screen.getByTestId("diag-browser")).toHaveTextContent("Chrome");
    expect(screen.getByTestId("diag-timeline-section")).toHaveTextContent(
      "Timeline Completa de Eventos (12)",
    );

    const copyBtn = screen.getByTestId("copy-error-prompt-btn");
    fireEvent.click(copyBtn);

    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(expect.stringContaining("Tropical Groove Songs"));
      expect(copyBtn).toHaveTextContent("✓ Prompt copiado!");
    });
  });

  it("6. Contrato estático: Avatar em AppHome aponta para /app/config/perfil, App.tsx redireciona /app/perfil, e SW está em v79", () => {
    const appHomeSrc = readFileSync(resolve(process.cwd(), "src/pages/AppHome.tsx"), "utf-8");
    expect(appHomeSrc).not.toContain('navigate("/app/perfil")');
    expect(appHomeSrc).toContain('navigate("/app/config/perfil")');

    const appSrc = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf-8");
    expect(appSrc).toContain('path="/app/perfil"');
    expect(appSrc).toContain('to="/app/config/perfil"');

    const swSrc = readFileSync(resolve(process.cwd(), "public/sw.js"), "utf-8");
    const htmlSrc = readFileSync(resolve(process.cwd(), "index.html"), "utf-8");
    expect(swSrc).toContain("ubt-v105-prod-20261222");
    expect(htmlSrc).toContain("sw.js?v=20261222_v105");
  });

  it("7. v1.48.2 — AdminFeedbacksPage: headers compactos whitespace-nowrap, filtro multi-select ON/OFF (2 tipos simultâneos) e botão 'Responder via WhatsApp'", async () => {
    expect(normalizeBrazilWhatsAppPhone("(12) 99165-3478")).toBe("5512991653478");
    expect(normalizeBrazilWhatsAppPhone("5512991653478")).toBe("5512991653478");
    expect(normalizeBrazilWhatsAppPhone("123")).toBe("");

    expect(buildFeedbackWhatsAppReplyMessage("erro", "Maria Silva")).toContain("Olá, Maria!");
    expect(buildFeedbackWhatsAppReplyMessage("erro", "Maria Silva")).toContain("problema que você informou");
    expect(buildFeedbackWhatsAppReplyMessage("sugestao", "João Souza")).toContain("sugestão que você enviou");
    expect(buildFeedbackWhatsAppReplyMessage("duvida", "Ana Costa")).toContain("sua dúvida pelo app");

    const waUrl = buildFeedbackWhatsAppUrl("(12) 99165-3478", "erro", "Maria Silva");
    expect(waUrl).toMatch(/^https:\/\/wa\.me\/5512991653478\?text=/);
    expect(buildFeedbackWhatsAppUrl(null, "erro", "Maria Silva")).toBeNull();

    const makeRow = (id: string, tipo: "erro" | "sugestao" | "duvida", userId: string | null, name: string) => ({
      id,
      user_id: userId,
      user_name: name,
      user_email: `${id}@ubt.com.br`,
      user_role_mode: "comprar",
      tipo,
      status: "novo" as const,
      mensagem: `Mensagem ${tipo}`,
      inferred_action: `Ação ${tipo}`,
      route_path: "/app/home",
      vertical: "geral",
      screenshot_path: null,
      admin_notes: null,
      resolved_at: null,
      resolved_by: null,
      created_at: "2026-12-15T15:00:00.000Z",
      updated_at: "2026-12-15T15:00:00.000Z",
      technical_context: { app_version: "v1.48.2", sw_version: "v78", timeline: [] },
    });

    mockFeedbackRows.mockResolvedValueOnce({
      data: [
        makeRow("fb-erro", "erro", "u-com-fone", "Maria Silva"),
        makeRow("fb-sug", "sugestao", "u-sem-fone", "Carlos SemFone"),
        makeRow("fb-duv", "duvida", "u-com-fone", "Ana Costa"),
      ],
      error: null,
    });

    mockUsuarioPhoneLookup.mockImplementation((val: string) => {
      if (val === "u-com-fone") {
        return Promise.resolve({ data: { telefone: "(12) 99165-3478" }, error: null });
      }
      return Promise.resolve({ data: { telefone: null }, error: null });
    });

    render(
      <MemoryRouter initialEntries={["/admin/feedbacks"]}>
        <AdminFeedbacksPage />
      </MemoryRouter>,
    );

    await screen.findByTestId("feedback-row-fb-erro");

    // 1) Cabeçalhos compactos e sem quebra de linha
    const rotaHeaderBtn = screen.getByTestId("sort-header-rota");
    const rotaTh = rotaHeaderBtn.closest("th");
    expect(rotaTh?.className).toContain("text-[11px]");
    expect(rotaTh?.className).toContain("whitespace-nowrap");
    expect(rotaHeaderBtn.className).toContain("whitespace-nowrap");

    // 2) Filtro multi-select ON/OFF (sem botão "Todos os tipos")
    expect(screen.queryByTestId("filter-tipo-todos")).not.toBeInTheDocument();
    expect(screen.getByTestId("feedback-row-fb-erro")).toBeInTheDocument();
    expect(screen.getByTestId("feedback-row-fb-sug")).toBeInTheDocument();
    expect(screen.getByTestId("feedback-row-fb-duv")).toBeInTheDocument();

    // Liga "Informar erro" + "Tenho uma dúvida" simultaneamente -> oculta "Sugestão"
    fireEvent.click(screen.getByTestId("filter-tipo-erro"));
    fireEvent.click(screen.getByTestId("filter-tipo-duvida"));
    expect(screen.getByTestId("filter-tipo-erro")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("filter-tipo-duvida")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("feedback-row-fb-erro")).toBeInTheDocument();
    expect(screen.getByTestId("feedback-row-fb-duv")).toBeInTheDocument();
    expect(screen.queryByTestId("feedback-row-fb-sug")).not.toBeInTheDocument();

    // Limpar volta a exibir todos
    fireEvent.click(screen.getByTestId("filter-tipo-clear"));
    expect(screen.getByTestId("feedback-row-fb-sug")).toBeInTheDocument();

    // 3) Modal de usuário COM telefone -> botão "Responder via WhatsApp" habilitado com URL wa.me/55...
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    fireEvent.click(screen.getByTestId("feedback-row-fb-erro"));

    await waitFor(() => {
      const waBtn = screen.getByTestId("feedback-reply-whatsapp-btn");
      expect(waBtn).not.toBeDisabled();
      expect(waBtn).toHaveTextContent("Responder via WhatsApp");
      expect(waBtn.getAttribute("data-whatsapp-url")).toContain("https://wa.me/5512991653478?text=");
    });

    fireEvent.click(screen.getByTestId("feedback-reply-whatsapp-btn"));
    expect(openSpy).toHaveBeenCalledWith(
      expect.stringContaining("https://wa.me/5512991653478?text="),
      "_blank",
      "noopener,noreferrer",
    );
    openSpy.mockRestore();

    // Fecha e abre modal de usuário SEM telefone -> botão desabilitado "Sem WhatsApp cadastrado"
    fireEvent.click(screen.getByLabelText("Fechar detalhes do feedback"));
    fireEvent.click(screen.getByTestId("feedback-row-fb-sug"));

    await waitFor(() => {
      const waBtn = screen.getByTestId("feedback-reply-whatsapp-btn");
      expect(waBtn).toBeDisabled();
      expect(waBtn).toHaveTextContent("Sem WhatsApp cadastrado");
    });
  });
});
