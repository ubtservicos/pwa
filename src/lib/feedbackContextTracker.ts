export type FeedbackTrackedEventKind = "nav" | "click" | "error" | "network_error";

export interface FeedbackTrackedEvent {
  kind: FeedbackTrackedEventKind;
  at: number;
  route: string;
  vertical: string;
  label?: string;
  status?: number;
  detail?: string;
}

export interface FeedbackTechnicalContext {
  app_version: string;
  sw_version: string;
  role_mode: "comprar" | "vender" | "admin" | "anon";
  route_path: string;
  vertical: string;
  viewport: string;
  online: boolean;
  gps_permission: string;
  user_agent: string;
  screenshot_note?: string | null;
  timeline: FeedbackTrackedEvent[];
  recent_errors: FeedbackTrackedEvent[];
}

export const FEEDBACK_APP_VERSION = "v1.47.0";
export const FEEDBACK_SW_VERSION = "v73";
const MAX_EVENTS = 20;

const eventBuffer: FeedbackTrackedEvent[] = [];
let installed = false;

/**
 * Mascara dados sensíveis (JWT, Bearer, senhas, CPF, cartão) antes de armazenar qualquer evento.
 */
export function sanitizeFeedbackText(raw: unknown, maxLen = 180): string {
  const str = String(raw ?? "").trim();
  if (!str) return "";
  const cleaned = str
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]")
    .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, "[JWT_REDACTED]")
    .replace(/(password|senha|secret|token|apikey|authorization)\s*[:=]\s*[^\s&"',;]+/gi, "$1=[REDACTED]")
    .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, "[CPF_REDACTED]")
    .replace(/\b(?:\d[ -]*?){13,19}\b/g, "[CARD_REDACTED]")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1)}…` : cleaned;
}

export function inferVerticalFromPath(pathname: string): string {
  const p = String(pathname || "").toLowerCase();
  if (p.startsWith("/admin")) return "admin";
  if (p.includes("pizza")) return "pizzas";
  if (p.includes("adega")) return "adegas";
  if (p.includes("diarista")) return "diaristas";
  if (p.includes("coco")) return "coco";
  if (p.includes("mototaxi")) return "mototaxi";
  if (p.includes("carro")) return "carros";
  if (p.includes("ambulante")) return "ambulantes";
  if (p.includes("arte-cultura") || p.includes("arte_cultura")) return "arte_cultura";
  if (p.includes("/config/perfil") || p.includes("/config")) return "perfil";
  return "geral";
}

export function inferRoleModeFromPath(pathname: string, isAuthenticated: boolean): "comprar" | "vender" | "admin" | "anon" {
  if (!isAuthenticated) return "anon";
  const p = String(pathname || "").toLowerCase();
  if (p.startsWith("/admin") || p.startsWith("/app/admin")) return "admin";
  if (
    p.includes("/prestador") ||
    p.includes("/estabelecimento/") ||
    p.includes("/coco/online") ||
    p.includes("/diaristas/agenda") ||
    p.includes("/diaristas/gerenciar") ||
    p.includes("/ambulantes/online") ||
    p.includes("/ambulantes/catalogo")
  ) {
    return "vender";
  }
  return "comprar";
}

const VERTICAL_LABELS: Record<string, string> = {
  pizzas: "Pizzas",
  adegas: "Adegas",
  diaristas: "Diaristas",
  coco: "Côco & Cia",
  mototaxi: "Mototaxi",
  carros: "Carros",
  ambulantes: "Ambulantes",
  arte_cultura: "Arte & Cultura",
  perfil: "Configurações/Perfil",
  admin: "Painel Admin",
  geral: "App UBT",
};

export function pushFeedbackEvent(ev: Omit<FeedbackTrackedEvent, "at" | "vertical"> & { at?: number; vertical?: string }) {
  const route = sanitizeFeedbackText(ev.route || "/", 160) || "/";
  const entry: FeedbackTrackedEvent = {
    kind: ev.kind,
    at: ev.at ?? Date.now(),
    route,
    vertical: ev.vertical || inferVerticalFromPath(route),
    label: ev.label ? sanitizeFeedbackText(ev.label, 80) : undefined,
    status: ev.status,
    detail: ev.detail ? sanitizeFeedbackText(ev.detail, 180) : undefined,
  };
  eventBuffer.push(entry);
  if (eventBuffer.length > MAX_EVENTS) {
    eventBuffer.splice(0, eventBuffer.length - MAX_EVENTS);
  }
}

export function getFeedbackTrackedEvents(): FeedbackTrackedEvent[] {
  return [...eventBuffer];
}

export function clearFeedbackTrackedEvents() {
  eventBuffer.length = 0;
}

/**
 * Infere de forma objetiva em PT-BR qual ação o usuário tentava executar ou falhou.
 */
export function inferFailingAction(
  events: FeedbackTrackedEvent[],
  currentRoute: string,
  nowMs: number = Date.now(),
): string {
  const safeRoute = sanitizeFeedbackText(currentRoute || "/", 120) || "/";
  const verticalKey = inferVerticalFromPath(safeRoute);
  const verticalName = VERTICAL_LABELS[verticalKey] || "App UBT";

  const recentErrors = [...events]
    .reverse()
    .filter((e) => (e.kind === "network_error" || e.kind === "error") && nowMs - e.at <= 120_000);
  const latestError = recentErrors[0];

  const latestClick = [...events].reverse().find((e) => e.kind === "click" && e.label);

  if (latestError) {
    const secsAgo = Math.max(0, Math.round((nowMs - latestError.at) / 1000));
    const whenText = secsAgo <= 2 ? "agora" : `há ${secsAgo}s`;
    const errVertical = VERTICAL_LABELS[latestError.vertical] || verticalName;
    const actionName = latestClick?.label ? `a ação '${latestClick.label}'` : "uma operação";

    if (latestError.kind === "network_error" && latestError.status) {
      const detailHint = latestError.detail ? ` (${latestError.detail})` : "";
      return `Em ${errVertical} (${safeRoute}), ${actionName} falhou com HTTP ${latestError.status} ${whenText}${detailHint}.`;
    }

    const msgHint = latestError.detail || "erro inesperado de execução";
    return `Em ${errVertical} (${safeRoute}), ${actionName} apresentou erro ${whenText}: ${msgHint}.`;
  }

  if (latestClick?.label) {
    return `Usuário estava em ${verticalName} (${safeRoute}) após clicar em '${latestClick.label}'.`;
  }

  return `Usuário estava na tela ${verticalName} (${safeRoute}).`;
}

function summarizeUserAgent(ua: string): string {
  const clean = String(ua || "").trim();
  if (!clean) return "desconhecido";
  const isMobile = /Android|iPhone|iPad|Mobile/i.test(clean);
  const os = /Android/i.test(clean)
    ? "Android"
    : /iPhone|iPad|iOS/i.test(clean)
      ? "iOS"
      : /Windows/i.test(clean)
        ? "Windows"
        : /Mac OS/i.test(clean)
          ? "macOS"
          : /Linux/i.test(clean)
            ? "Linux"
            : "Outro SO";
  const browser = /Edg\//i.test(clean)
    ? "Edge"
    : /Chrome\//i.test(clean)
      ? "Chrome"
      : /Safari\//i.test(clean)
        ? "Safari"
        : /Firefox\//i.test(clean)
          ? "Firefox"
          : "Navegador";
  return `${isMobile ? "Mobile" : "Desktop"} · ${os} · ${browser}`;
}

export async function collectFeedbackTechnicalContext(params: {
  routePath: string;
  roleMode: "comprar" | "vender" | "admin" | "anon";
  screenshotNote?: string | null;
}): Promise<FeedbackTechnicalContext> {
  const timeline = getFeedbackTrackedEvents();
  const recentErrors = timeline.filter((e) => e.kind === "error" || e.kind === "network_error").slice(-6);

  let gpsPermission = "indisponível";
  try {
    if (typeof navigator !== "undefined" && (navigator as any).permissions?.query) {
      const perm = await (navigator as any).permissions.query({ name: "geolocation" });
      if (perm?.state) gpsPermission = String(perm.state);
    }
  } catch {
    gpsPermission = "desconhecido";
  }

  const viewport =
    typeof window !== "undefined" ? `${window.innerWidth}x${window.innerHeight}` : "0x0";

  return {
    app_version: FEEDBACK_APP_VERSION,
    sw_version: FEEDBACK_SW_VERSION,
    role_mode: params.roleMode,
    route_path: sanitizeFeedbackText(params.routePath, 160),
    vertical: inferVerticalFromPath(params.routePath),
    viewport,
    online: typeof navigator !== "undefined" ? Boolean(navigator.onLine) : true,
    gps_permission: gpsPermission,
    user_agent:
      typeof navigator !== "undefined" ? summarizeUserAgent(navigator.userAgent) : "desconhecido",
    screenshot_note: params.screenshotNote ?? null,
    timeline,
    recent_errors: recentErrors,
  };
}

export function trackRouteVisit(pathname: string, search = "") {
  const full = `${pathname || "/"}${search ? sanitizeFeedbackText(search, 80) : ""}`;
  pushFeedbackEvent({
    kind: "nav",
    route: full,
    label: `Navegou para ${pathname || "/"}`,
  });
}

export function installFeedbackContextTracker() {
  if (installed || typeof window === "undefined") return;
  installed = true;

  // 1) Clicks relevantes (ignorando campos de senha, áreas redact e UI do próprio modal)
  document.addEventListener(
    "click",
    (ev) => {
      try {
        const target = ev.target as HTMLElement | null;
        if (!target) return;
        if (target.closest('[data-feedback-ui="true"], [data-feedback-redact="true"]')) return;
        const interactive = target.closest("button, a, [role='button'], [data-testid]") as HTMLElement | null;
        if (!interactive) return;
        if (interactive.matches('input[type="password"]')) return;

        const testId = interactive.getAttribute("data-testid") || "";
        const aria = interactive.getAttribute("aria-label") || "";
        const text = (interactive.innerText || interactive.textContent || "").replace(/\s+/g, " ").trim();
        const label = text || aria || testId;
        if (!label) return;

        pushFeedbackEvent({
          kind: "click",
          route: `${window.location.pathname}${window.location.search}`,
          label: label.slice(0, 60),
          detail: testId ? `testid:${testId}` : undefined,
        });
      } catch {
        // non-blocking
      }
    },
    { capture: true, passive: true },
  );

  // 2) Erros JS globais
  window.addEventListener("error", (ev) => {
    try {
      pushFeedbackEvent({
        kind: "error",
        route: `${window.location.pathname}${window.location.search}`,
        detail: sanitizeFeedbackText(ev.message || "Erro de execução JS", 160),
      });
    } catch {
      // ignore
    }
  });

  window.addEventListener("unhandledrejection", (ev) => {
    try {
      const reason = ev.reason instanceof Error ? ev.reason.message : String(ev.reason || "Promise rejeitada");
      pushFeedbackEvent({
        kind: "error",
        route: `${window.location.pathname}${window.location.search}`,
        detail: sanitizeFeedbackText(reason, 160),
      });
    } catch {
      // ignore
    }
  });

  // 3) Interceptação leve de fetch para status >= 400 (sem ler headers/tokens/senhas)
  if (typeof window.fetch === "function" && !(window.fetch as any).__ubtFeedbackWrapped) {
    const origFetch = window.fetch.bind(window);
    const wrappedFetch: typeof window.fetch = async (input, init) => {
      const urlStr = typeof input === "string" ? input : input instanceof URL ? input.toString() : input?.url || "";
      let safePath = "";
      try {
        const parsed = new URL(urlStr, window.location.origin);
        safePath = parsed.pathname;
      } catch {
        safePath = sanitizeFeedbackText(urlStr, 90);
      }

      try {
        const res = await origFetch(input as any, init);
        if (res.status >= 400 && !safePath.includes("user_feedbacks") && !safePath.includes("feedback-screenshots")) {
          pushFeedbackEvent({
            kind: "network_error",
            route: `${window.location.pathname}${window.location.search}`,
            status: res.status,
            detail: `${(init?.method || "GET").toUpperCase()} ${safePath}`,
          });
        }
        return res;
      } catch (err: any) {
        if (!safePath.includes("user_feedbacks")) {
          pushFeedbackEvent({
            kind: "network_error",
            route: `${window.location.pathname}${window.location.search}`,
            detail: `Falha de rede em ${safePath}: ${sanitizeFeedbackText(err?.message || "network_error", 80)}`,
          });
        }
        throw err;
      }
    };
    (wrappedFetch as any).__ubtFeedbackWrapped = true;
    window.fetch = wrappedFetch;
  }
}
