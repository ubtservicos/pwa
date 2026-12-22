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

export interface FeedbackDeviceInfo {
  device_type: "Mobile" | "Tablet" | "Desktop";
  os_name: string;
  os_version: string;
  device_model: string;
  browser_name: string;
  browser_version: string;
  is_pwa_standalone: boolean;
  touch_points: number;
  user_agent_full: string;
}

export interface FeedbackScreenInfo {
  width: number;
  height: number;
  resolution: string;
  pixel_ratio: number;
  orientation: "portrait" | "landscape";
}

export interface FeedbackNetworkInfo {
  online: boolean;
  effective_type: string | null;
  downlink_mbps: number | null;
  rtt_ms: number | null;
}

export interface FeedbackLocaleInfo {
  language: string;
  timezone: string;
}

export interface FeedbackNavigationInfo {
  current_url_path: string;
  previous_route: string | null;
  referrer_path: string | null;
  is_404_page: boolean;
}

export interface FeedbackSessionSummary {
  authenticated: boolean;
  user_role: string;
  is_cnpj: boolean;
  mode: "comprar" | "vender" | "admin" | "anon";
  environment: "producao" | "homologacao";
  app_version: string;
  sw_version: string;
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
  device?: FeedbackDeviceInfo;
  screen?: FeedbackScreenInfo;
  network?: FeedbackNetworkInfo;
  locale?: FeedbackLocaleInfo;
  navigation?: FeedbackNavigationInfo;
  session_summary?: FeedbackSessionSummary;
}

export interface HighEntropyDeviceHints {
  platform?: string;
  platformVersion?: string;
  model?: string;
  architecture?: string;
  mobile?: boolean;
  fullVersionList?: Array<{ brand: string; version: string }>;
  isPwaStandalone?: boolean;
  touchPoints?: number;
}

export const FEEDBACK_APP_VERSION = "v1.57.1";
export const FEEDBACK_SW_VERSION = "v101";
const MAX_EVENTS = 25;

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

export function inferRoleModeFromPath(
  pathname: string,
  isAuthenticated: boolean,
): "comprar" | "vender" | "admin" | "anon" {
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

export function pushFeedbackEvent(
  ev: Omit<FeedbackTrackedEvent, "at" | "vertical"> & { at?: number; vertical?: string },
) {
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

    if (latestError.status === 404 || (latestError.detail || "").includes("[404]")) {
      return `Erro 404 (Página não encontrada) ao acessar ${latestError.route || safeRoute} ${whenText}.`;
    }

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

function cleanVersionNumber(raw?: string | null): string {
  const clean = String(raw || "").trim().replace(/_/g, ".");
  if (!clean) return "";
  const parts = clean.split(".").filter(Boolean);
  if (parts.length >= 2) return `${parts[0]}.${parts[1]}`;
  return parts[0] || "";
}

/**
 * Parser estruturado de SO, versão, modelo do aparelho, navegador e PWA.
 * Combina Client Hints (`navigator.userAgentData.getHighEntropyValues`) com parser robusto de UA.
 */
export function parseUserAgentDeviceInfo(
  uaRaw: string,
  hints?: HighEntropyDeviceHints,
): FeedbackDeviceInfo {
  const ua = String(uaRaw || "").trim();
  const touchPoints =
    typeof hints?.touchPoints === "number"
      ? hints.touchPoints
      : typeof navigator !== "undefined"
        ? Number(navigator.maxTouchPoints || 0)
        : 0;
  const isPwaStandalone =
    typeof hints?.isPwaStandalone === "boolean"
      ? hints.isPwaStandalone
      : detectPwaStandalone();

  // 1) Tipo de dispositivo
  const isIPad =
    /iPad/i.test(ua) || (/Macintosh/i.test(ua) && touchPoints > 1);
  const isTablet = isIPad || (/Android/i.test(ua) && !/Mobile/i.test(ua)) || /Tablet/i.test(ua);
  const isMobile =
    !isTablet &&
    (hints?.mobile === true || /iPhone|iPod|Android.*Mobile|Windows Phone|Mobile/i.test(ua));
  const deviceType: "Mobile" | "Tablet" | "Desktop" = isTablet
    ? "Tablet"
    : isMobile
      ? "Mobile"
      : "Desktop";

  // 2) Sistema Operacional + versão
  let osName = "Desconhecido";
  let osVersion = "";

  const hintPlatform = String(hints?.platform || "").trim();
  const hintPlatformVer = String(hints?.platformVersion || "").trim();

  if (/iPhone|iPad|iPod/i.test(ua) || isIPad) {
    osName = isIPad ? "iPadOS" : "iOS";
    const m = ua.match(/OS\s+(\d+[_\.]\d+(?:[_\.]\d+)?)/i);
    osVersion = m ? cleanVersionNumber(m[1]) : "";
  } else if (/Android/i.test(ua) || /^Android$/i.test(hintPlatform)) {
    osName = "Android";
    const m = ua.match(/Android\s+(\d+(?:\.\d+)?)/i);
    osVersion = cleanVersionNumber(hintPlatformVer || (m ? m[1] : ""));
  } else if (/Windows/i.test(ua) || /^Windows$/i.test(hintPlatform)) {
    osName = "Windows";
    if (hintPlatformVer) {
      const major = parseInt(hintPlatformVer.split(".")[0] || "0", 10);
      if (major >= 13) osVersion = "11";
      else if (major >= 1) osVersion = "10";
    }
    if (!osVersion) {
      const nt = ua.match(/Windows NT\s+(\d+\.\d+)/i);
      if (nt?.[1] === "10.0") osVersion = "10/11";
      else if (nt?.[1] === "6.3") osVersion = "8.1";
      else if (nt?.[1] === "6.2") osVersion = "8";
      else if (nt?.[1] === "6.1") osVersion = "7";
    }
  } else if (/Mac OS X|Macintosh/i.test(ua) || /^macOS$/i.test(hintPlatform)) {
    osName = "macOS";
    const m = ua.match(/Mac OS X\s+(\d+[_\.]\d+(?:[_\.]\d+)?)/i);
    osVersion = cleanVersionNumber(hintPlatformVer || (m ? m[1] : ""));
  } else if (/CrOS/i.test(ua) || /^Chrome OS$/i.test(hintPlatform)) {
    osName = "ChromeOS";
  } else if (/Linux/i.test(ua) || /^Linux$/i.test(hintPlatform)) {
    osName = "Linux";
  } else if (hintPlatform) {
    osName = hintPlatform;
    osVersion = cleanVersionNumber(hintPlatformVer);
  }

  // 3) Modelo do aparelho
  let deviceModel = String(hints?.model || "").trim();
  if (!deviceModel) {
    if (/iPhone/i.test(ua)) {
      deviceModel = "iPhone";
    } else if (isIPad) {
      deviceModel = "iPad";
    } else if (/iPod/i.test(ua)) {
      deviceModel = "iPod";
    } else if (/Android/i.test(ua)) {
      const m = ua.match(/Android\s+[\d.]+;\s*([^;)]+?)(?:\s+Build\/|\))/i);
      const extracted = m?.[1]?.trim();
      deviceModel =
        extracted && !/^K$/i.test(extracted) && !/^Linux$/i.test(extracted)
          ? extracted
          : "Android Mobile";
    } else {
      const arch = hints?.architecture
        ? hints.architecture
        : /Win64|x64|WOW64|x86_64/i.test(ua)
          ? "x64"
          : /arm64|aarch64/i.test(ua)
            ? "ARM64"
            : "";
      deviceModel = [deviceType, osName !== "Desconhecido" ? osName : "", arch]
        .filter(Boolean)
        .join(" ");
    }
  }

  // 4) Navegador + versão
  let browserName = "Navegador";
  let browserVersion = "";

  const fullList = Array.isArray(hints?.fullVersionList) ? hints.fullVersionList : [];
  const preferredBrand =
    fullList.find((b) => /Microsoft Edge/i.test(b.brand)) ||
    fullList.find((b) => /Opera/i.test(b.brand)) ||
    fullList.find((b) => /Brave/i.test(b.brand)) ||
    fullList.find((b) => /Google Chrome/i.test(b.brand)) ||
    fullList.find((b) => /Chromium/i.test(b.brand));

  if (preferredBrand) {
    if (/Microsoft Edge/i.test(preferredBrand.brand)) browserName = "Edge";
    else if (/Google Chrome/i.test(preferredBrand.brand)) browserName = "Chrome";
    else browserName = preferredBrand.brand;
    browserVersion = cleanVersionNumber(preferredBrand.version);
  } else {
    const edge = ua.match(/EdgA?i?OS?\/([\d.]+)/i);
    const opr = ua.match(/(?:OPR|Opera)\/([\d.]+)/i);
    const crios = ua.match(/CriOS\/([\d.]+)/i);
    const fxios = ua.match(/FxiOS\/([\d.]+)/i);
    const firefox = ua.match(/Firefox\/([\d.]+)/i);
    const samsung = ua.match(/SamsungBrowser\/([\d.]+)/i);
    const chrome = ua.match(/Chrome\/([\d.]+)/i);
    const safariVer = ua.match(/Version\/([\d.]+).*Safari/i);

    if (edge) {
      browserName = "Edge";
      browserVersion = cleanVersionNumber(edge[1]);
    } else if (samsung) {
      browserName = "Samsung Internet";
      browserVersion = cleanVersionNumber(samsung[1]);
    } else if (opr) {
      browserName = "Opera";
      browserVersion = cleanVersionNumber(opr[1]);
    } else if (crios) {
      browserName = "Chrome (iOS)";
      browserVersion = cleanVersionNumber(crios[1]);
    } else if (fxios) {
      browserName = "Firefox (iOS)";
      browserVersion = cleanVersionNumber(fxios[1]);
    } else if (firefox) {
      browserName = "Firefox";
      browserVersion = cleanVersionNumber(firefox[1]);
    } else if (chrome) {
      browserName = "Chrome";
      browserVersion = cleanVersionNumber(chrome[1]);
    } else if (safariVer) {
      browserName = "Safari";
      browserVersion = cleanVersionNumber(safariVer[1]);
    } else if (/Safari\//i.test(ua)) {
      browserName = "Safari";
    }
  }

  return {
    device_type: deviceType,
    os_name: osName,
    os_version: osVersion,
    device_model: sanitizeFeedbackText(deviceModel, 80) || deviceType,
    browser_name: browserName,
    browser_version: browserVersion,
    is_pwa_standalone: isPwaStandalone,
    touch_points: touchPoints,
    user_agent_full: sanitizeFeedbackText(ua, 400) || "desconhecido",
  };
}

function detectPwaStandalone(): boolean {
  try {
    if (typeof window === "undefined") return false;
    if ((window.navigator as any)?.standalone === true) return true;
    if (typeof window.matchMedia === "function") {
      return window.matchMedia("(display-mode: standalone)").matches;
    }
  } catch {
    // ignore
  }
  return false;
}

function detectAppEnvironment(): "producao" | "homologacao" {
  try {
    if (typeof window !== "undefined" && window.location?.hostname) {
      const host = window.location.hostname.toLowerCase();
      if (
        host.includes("homolog") ||
        host.includes("localhost") ||
        host.includes("127.0.0.1") ||
        host.includes("preview")
      ) {
        return "homologacao";
      }
      return "producao";
    }
  } catch {
    // fallback
  }
  return "producao";
}

function summarizeDeviceInfo(device: FeedbackDeviceInfo): string {
  const osLabel = [device.os_name, device.os_version].filter(Boolean).join(" ");
  const browserLabel = [device.browser_name, device.browser_version].filter(Boolean).join(" ");
  const modeSuffix = device.is_pwa_standalone ? " · PWA" : "";
  return `${device.device_type} · ${osLabel || "SO"} · ${browserLabel || "Navegador"}${modeSuffix}`;
}

export async function collectFeedbackTechnicalContext(params: {
  routePath: string;
  roleMode: "comprar" | "vender" | "admin" | "anon";
  screenshotNote?: string | null;
  authenticated?: boolean;
  userRole?: string | null;
  isCnpj?: boolean;
}): Promise<FeedbackTechnicalContext> {
  const timeline = getFeedbackTrackedEvents();
  const recentErrors = timeline
    .filter((e) => e.kind === "error" || e.kind === "network_error")
    .slice(-10);

  let gpsPermission = "indisponível";
  try {
    if (typeof navigator !== "undefined" && (navigator as any).permissions?.query) {
      const perm = await (navigator as any).permissions.query({ name: "geolocation" });
      if (perm?.state) gpsPermission = String(perm.state);
    }
  } catch {
    gpsPermission = "desconhecido";
  }

  let highEntropy: HighEntropyDeviceHints = {};
  try {
    const uaData = (navigator as any)?.userAgentData;
    if (uaData && typeof uaData.getHighEntropyValues === "function") {
      const vals = await uaData.getHighEntropyValues([
        "platform",
        "platformVersion",
        "model",
        "architecture",
        "mobile",
        "fullVersionList",
      ]);
      if (vals && typeof vals === "object") {
        highEntropy = {
          platform: vals.platform,
          platformVersion: vals.platformVersion,
          model: vals.model,
          architecture: vals.architecture,
          mobile: vals.mobile,
          fullVersionList: vals.fullVersionList,
        };
      }
    }
  } catch {
    // Fallback automático para parser de navigator.userAgent
  }

  const uaRaw = typeof navigator !== "undefined" ? navigator.userAgent || "" : "";
  const device = parseUserAgentDeviceInfo(uaRaw, highEntropy);

  const innerW = typeof window !== "undefined" ? window.innerWidth : 0;
  const innerH = typeof window !== "undefined" ? window.innerHeight : 0;
  const screenW = typeof window !== "undefined" && window.screen ? window.screen.width : innerW;
  const screenH = typeof window !== "undefined" && window.screen ? window.screen.height : innerH;
  const pixelRatio =
    typeof window !== "undefined" && typeof window.devicePixelRatio === "number"
      ? Number(window.devicePixelRatio.toFixed(2))
      : 1;
  const orientation: "portrait" | "landscape" = innerH >= innerW ? "portrait" : "landscape";

  const conn = typeof navigator !== "undefined" ? (navigator as any).connection : null;
  const network: FeedbackNetworkInfo = {
    online: typeof navigator !== "undefined" ? Boolean(navigator.onLine) : true,
    effective_type: conn?.effectiveType ? String(conn.effectiveType) : null,
    downlink_mbps: typeof conn?.downlink === "number" ? Number(conn.downlink) : null,
    rtt_ms: typeof conn?.rtt === "number" ? Number(conn.rtt) : null,
  };

  let timezone = "America/Sao_Paulo";
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || timezone;
  } catch {
    // default
  }
  const locale: FeedbackLocaleInfo = {
    language: typeof navigator !== "undefined" && navigator.language ? navigator.language : "pt-BR",
    timezone,
  };

  const currentUrlPath =
    typeof window !== "undefined"
      ? sanitizeFeedbackText(
          `${window.location.pathname}${window.location.search}${window.location.hash}`,
          180,
        )
      : sanitizeFeedbackText(params.routePath, 180);

  const navEvents = timeline.filter((e) => e.kind === "nav");
  const currentPathnameOnly = params.routePath.split("?")[0].split("#")[0];
  let previousRoute: string | null = null;
  for (let i = navEvents.length - 1; i >= 0; i--) {
    const candidate = navEvents[i].route;
    if (candidate && candidate.split("?")[0] !== currentPathnameOnly) {
      previousRoute = candidate;
      break;
    }
  }

  let referrerPath: string | null = null;
  try {
    if (typeof document !== "undefined" && document.referrer) {
      const refUrl = new URL(document.referrer);
      referrerPath = sanitizeFeedbackText(`${refUrl.hostname}${refUrl.pathname}`, 140);
    }
  } catch {
    referrerPath = null;
  }

  const is404Page =
    (typeof document !== "undefined" && Boolean(document.querySelector('[data-testid="not-found-page"]'))) ||
    recentErrors.some(
      (e) =>
        (e.status === 404 || (e.detail || "").includes("[404]")) &&
        e.route.split("?")[0] === currentPathnameOnly,
    );

  const environment = detectAppEnvironment();
  const safeRoutePath = sanitizeFeedbackText(params.routePath, 160);

  return {
    app_version: FEEDBACK_APP_VERSION,
    sw_version: FEEDBACK_SW_VERSION,
    role_mode: params.roleMode,
    route_path: safeRoutePath,
    vertical: inferVerticalFromPath(safeRoutePath),
    viewport: `${innerW}x${innerH}`,
    online: network.online,
    gps_permission: gpsPermission,
    user_agent: summarizeDeviceInfo(device),
    screenshot_note: params.screenshotNote ?? null,
    timeline,
    recent_errors: recentErrors,
    device,
    screen: {
      width: screenW,
      height: screenH,
      resolution: `${screenW}x${screenH}`,
      pixel_ratio: pixelRatio,
      orientation,
    },
    network,
    locale,
    navigation: {
      current_url_path: currentUrlPath || safeRoutePath,
      previous_route: previousRoute,
      referrer_path: referrerPath,
      is_404_page: is404Page,
    },
    session_summary: {
      authenticated: params.authenticated ?? params.roleMode !== "anon",
      user_role: params.userRole || "usuario",
      is_cnpj: Boolean(params.isCnpj),
      mode: params.roleMode,
      environment,
      app_version: FEEDBACK_APP_VERSION,
      sw_version: FEEDBACK_SW_VERSION,
    },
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
        const interactive = target.closest(
          "button, a, [role='button'], [data-testid]",
        ) as HTMLElement | null;
        if (!interactive) return;
        if (interactive.matches('input[type="password"]')) return;

        const testId = interactive.getAttribute("data-testid") || "";
        const aria = interactive.getAttribute("aria-label") || "";
        const text = (interactive.innerText || interactive.textContent || "")
          .replace(/\s+/g, " ")
          .trim();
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
      const reason =
        ev.reason instanceof Error ? ev.reason.message : String(ev.reason || "Promise rejeitada");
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
      const urlStr =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input?.url || "";
      let safePath = "";
      try {
        const parsed = new URL(urlStr, window.location.origin);
        safePath = parsed.pathname;
      } catch {
        safePath = sanitizeFeedbackText(urlStr, 90);
      }

      try {
        const res = await origFetch(input as any, init);
        if (
          res.status >= 400 &&
          !safePath.includes("user_feedbacks") &&
          !safePath.includes("feedback-screenshots")
        ) {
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
