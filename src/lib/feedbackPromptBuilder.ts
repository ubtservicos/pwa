import {
  parseUserAgentDeviceInfo,
  type FeedbackTechnicalContext,
  type FeedbackTrackedEvent,
} from "@/lib/feedbackContextTracker";

export interface FeedbackPromptInput {
  id: string;
  user_id?: string | null;
  user_name?: string | null;
  user_email?: string | null;
  user_role_mode?: string | null;
  tipo: "erro" | "sugestao" | "duvida" | string;
  status?: string | null;
  mensagem: string;
  inferred_action?: string | null;
  route_path: string;
  vertical?: string | null;
  screenshot_path?: string | null;
  technical_context?: FeedbackTechnicalContext | Record<string, any> | null;
  created_at?: string | null;
}

export interface NormalizedFeedbackDiagnostics {
  environment: string;
  appVersion: string;
  swVersion: string;
  deviceType: string;
  osLabel: string;
  deviceModel: string;
  browserLabel: string;
  runModeLabel: string;
  touchPoints: number | null;
  userAgentFull: string;
  viewport: string;
  screenResolution: string;
  pixelRatio: string;
  orientation: string;
  networkLabel: string;
  gpsPermission: string;
  localeLabel: string;
  currentRoute: string;
  previousRoute: string;
  referrerPath: string | null;
  is404Page: boolean;
  accountTypeLabel: string;
  userRole: string;
  roleMode: string;
  errors: FeedbackTrackedEvent[];
  timeline: FeedbackTrackedEvent[];
}

const TIPO_LABELS: Record<string, string> = {
  erro: "Erro",
  sugestao: "Sugestão",
  duvida: "Dúvida",
};

export function formatEventTimeBR(at?: number | string | null): string {
  if (!at) return "--:--:--";
  const d = new Date(at);
  if (!Number.isFinite(d.getTime())) return "--:--:--";
  return d.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatFullDateTimeBR(iso?: string | null): string {
  if (!iso) return "Não informada";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "Não informada";
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function parseLegacySummaryUA(summary: string): {
  deviceType: string;
  osLabel: string;
  browserLabel: string;
  deviceModel: string;
  runModeLabel: string;
} {
  const clean = String(summary || "").trim();
  if (!clean) {
    return {
      deviceType: "Desconhecido",
      osLabel: "Desconhecido",
      browserLabel: "Desconhecido",
      deviceModel: "Não informado",
      runModeLabel: "Navegador",
    };
  }

  // Formato antigo: "Desktop · Windows · Chrome" ou "Mobile · iOS · Safari"
  if (clean.includes("·")) {
    const parts = clean.split("·").map((p) => p.trim()).filter(Boolean);
    const deviceType = parts[0] || "Desconhecido";
    const osLabel = parts[1] || "Desconhecido";
    const browserLabel = parts[2] || "Desconhecido";
    const isPwa = parts.some((p) => /PWA/i.test(p));
    return {
      deviceType,
      osLabel,
      browserLabel,
      deviceModel: `${deviceType} ${osLabel}`.trim(),
      runModeLabel: isPwa ? "PWA instalado" : "Navegador",
    };
  }

  // UA cru salvo em algum cliente
  const parsed = parseUserAgentDeviceInfo(clean);
  return {
    deviceType: parsed.device_type,
    osLabel: [parsed.os_name, parsed.os_version].filter(Boolean).join(" ") || "Desconhecido",
    browserLabel: [parsed.browser_name, parsed.browser_version].filter(Boolean).join(" ") || "Desconhecido",
    deviceModel: parsed.device_model || parsed.device_type,
    runModeLabel: parsed.is_pwa_standalone ? "PWA instalado" : "Navegador",
  };
}

/**
 * Normaliza `technical_context` com 100% de compatibilidade retroativa para feedbacks antigos.
 */
export function normalizeFeedbackDiagnostics(
  feedback: FeedbackPromptInput,
): NormalizedFeedbackDiagnostics {
  const ctx = (feedback.technical_context || {}) as Partial<FeedbackTechnicalContext> &
    Record<string, any>;

  const timeline: FeedbackTrackedEvent[] = Array.isArray(ctx.timeline) ? ctx.timeline : [];
  const rawErrors: FeedbackTrackedEvent[] = Array.isArray(ctx.recent_errors)
    ? ctx.recent_errors
    : [];

  // Mescla erros da timeline se recent_errors estiver vazio
  const errors: FeedbackTrackedEvent[] =
    rawErrors.length > 0
      ? rawErrors
      : timeline.filter(
          (e) =>
            e.kind === "error" ||
            e.kind === "network_error" ||
            e.status === 404 ||
            String(e.detail || "").includes("[404]"),
        );

  const dev = ctx.device;
  const legacyParsed = parseLegacySummaryUA(String(ctx.user_agent || ""));

  const deviceType = dev?.device_type || legacyParsed.deviceType;
  const osLabel = dev
    ? [dev.os_name, dev.os_version].filter(Boolean).join(" ") || "Desconhecido"
    : legacyParsed.osLabel;
  const deviceModel = dev?.device_model || legacyParsed.deviceModel;
  const browserLabel = dev
    ? [dev.browser_name, dev.browser_version].filter(Boolean).join(" ") || "Desconhecido"
    : legacyParsed.browserLabel;
  const runModeLabel =
    typeof dev?.is_pwa_standalone === "boolean"
      ? dev.is_pwa_standalone
        ? "PWA instalado"
        : "Navegador"
      : legacyParsed.runModeLabel;
  const touchPoints = typeof dev?.touch_points === "number" ? dev.touch_points : null;
  const userAgentFull = dev?.user_agent_full || String(ctx.user_agent || "Não informado");

  const screenResolution = ctx.screen?.resolution || "Não informada";
  const pixelRatio =
    typeof ctx.screen?.pixel_ratio === "number" ? `${ctx.screen.pixel_ratio}x` : "—";
  const orientation =
    ctx.screen?.orientation === "portrait"
      ? "Retrato (portrait)"
      : ctx.screen?.orientation === "landscape"
        ? "Paisagem (landscape)"
        : "—";

  const isOnline = ctx.network?.online ?? ctx.online ?? true;
  const netParts = [isOnline ? "Online" : "Offline"];
  if (ctx.network?.effective_type) netParts.push(String(ctx.network.effective_type).toUpperCase());
  if (typeof ctx.network?.downlink_mbps === "number") netParts.push(`${ctx.network.downlink_mbps} Mbps`);
  if (typeof ctx.network?.rtt_ms === "number") netParts.push(`RTT ${ctx.network.rtt_ms}ms`);

  const localeLabel = ctx.locale
    ? [ctx.locale.language, ctx.locale.timezone].filter(Boolean).join(" · ")
    : "pt-BR (legado)";

  const currentRoute = ctx.navigation?.current_url_path || feedback.route_path || "/";
  let previousRoute = ctx.navigation?.previous_route || "";
  if (!previousRoute && timeline.length > 0) {
    const currentClean = currentRoute.split("?")[0].split("#")[0];
    const navs = timeline.filter((e) => e.kind === "nav");
    for (let i = navs.length - 1; i >= 0; i--) {
      if (navs[i].route && navs[i].route.split("?")[0] !== currentClean) {
        previousRoute = navs[i].route;
        break;
      }
    }
  }

  const is404Page = Boolean(
    ctx.navigation?.is_404_page ||
      errors.some((e) => e.status === 404 || String(e.detail || "").includes("[404]")) ||
      /404/i.test(String(feedback.inferred_action || "")),
  );

  const envRaw = ctx.session_summary?.environment;
  const environment =
    envRaw === "homologacao"
      ? "Homologação"
      : envRaw === "producao"
        ? "Produção"
        : "Produção (inferido)";

  const accountTypeLabel =
    typeof ctx.session_summary?.is_cnpj === "boolean"
      ? ctx.session_summary.is_cnpj
        ? "PJ (CNPJ)"
        : "PF (CPF)"
      : "Não informado";

  return {
    environment,
    appVersion: ctx.session_summary?.app_version || ctx.app_version || "—",
    swVersion: ctx.session_summary?.sw_version || ctx.sw_version || "—",
    deviceType,
    osLabel,
    deviceModel,
    browserLabel,
    runModeLabel,
    touchPoints,
    userAgentFull,
    viewport: ctx.viewport || "—",
    screenResolution,
    pixelRatio,
    orientation,
    networkLabel: netParts.join(" · "),
    gpsPermission: ctx.gps_permission || "—",
    localeLabel,
    currentRoute,
    previousRoute: previousRoute || "Não registrada",
    referrerPath: ctx.navigation?.referrer_path || null,
    is404Page,
    accountTypeLabel,
    userRole: ctx.session_summary?.user_role || "usuario",
    roleMode: ctx.session_summary?.mode || feedback.user_role_mode || ctx.role_mode || "comprar",
    errors,
    timeline,
  };
}

/**
 * Gera um bloco Markdown estruturado pronto para colar no chat de arquitetura/IA.
 */
export function buildErrorDiagnosisPrompt(feedback: FeedbackPromptInput): string {
  const diag = normalizeFeedbackDiagnostics(feedback);
  const tipoLabel = TIPO_LABELS[feedback.tipo] || feedback.tipo || "Erro";

  const errorsSection =
    diag.errors.length > 0
      ? diag.errors
          .map((err) => {
            const tag =
              err.status === 404 || String(err.detail || "").includes("[404]")
                ? "[404]"
                : err.status
                  ? `[HTTP ${err.status}]`
                  : "[JS]";
            return `- \`${formatEventTimeBR(err.at)}\` **${tag}** ${err.detail || err.label || "Erro"} (rota: \`${err.route}\`)`;
          })
          .join("\n")
      : "- Nenhum erro JS/HTTP automático capturado na sessão.";

  const timelineSection =
    diag.timeline.length > 0
      ? diag.timeline
          .map((ev) => {
            const kindTag =
              ev.status === 404 || String(ev.detail || "").includes("[404]")
                ? "[404]"
                : ev.kind === "network_error"
                  ? `[http ${ev.status || "err"}]`
                  : ev.kind === "error"
                    ? "[err]"
                    : `[${ev.kind}]`;
            const summary = ev.label || ev.detail || ev.route;
            const detailSuffix =
              ev.detail && ev.label && ev.detail !== ev.label ? ` (${ev.detail})` : "";
            return `- \`${formatEventTimeBR(ev.at)}\` **${kindTag}** ${summary}${detailSuffix} — rota: \`${ev.route}\``;
          })
          .join("\n")
      : "- Timeline de eventos indisponível.";

  const screenshotLine = feedback.screenshot_path
    ? `Sim — print automático anexado no Storage (\`${feedback.screenshot_path}\`)`
    : "Não anexado";

  return [
    `## Diagnóstico Real de Feedback — UBT Serviços`,
    ``,
    `- **ID do Feedback:** \`${feedback.id}\``,
    `- **Tipo:** ${tipoLabel}`,
    `- **Data/Hora:** ${formatFullDateTimeBR(feedback.created_at)}`,
    `- **Ambiente / Build:** ${diag.environment} · App \`${diag.appVersion}\` · SW \`${diag.swVersion}\``,
    ``,
    `### 1. Relato do Usuário & Conta`,
    `- **Usuário:** ${feedback.user_name || "Usuário UBT"} (${feedback.user_email || "sem e-mail"})`,
    `- **Perfil da Conta:** ${diag.accountTypeLabel} · Role: \`${diag.userRole}\` · Modo: \`${diag.roleMode}\``,
    `- **Depoimento Literal:**`,
    `> ${String(feedback.mensagem || "").replace(/\r?\n/g, "\n> ")}`,
    ``,
    `### 2. Rota & Ação Inferida`,
    `- **Rota que Falhou:** \`${diag.currentRoute}\`${diag.is404Page ? " **(PÁGINA 404 DETECTADA)**" : ""}`,
    `- **Rota Anterior:** \`${diag.previousRoute}\``,
    `- **Vertical:** \`${feedback.vertical || "geral"}\``,
    `- **Ação Inferida:** ${feedback.inferred_action || "Não inferida"}`,
    ``,
    `### 3. Ficha do Dispositivo & Rede`,
    `- **Sistema Operacional:** ${diag.osLabel}`,
    `- **Aparelho / Tipo:** ${diag.deviceModel} (${diag.deviceType})`,
    `- **Navegador:** ${diag.browserLabel}`,
    `- **Modo de Execução:** ${diag.runModeLabel}`,
    `- **Viewport / Tela / DPR:** ${diag.viewport} · Tela ${diag.screenResolution} · DPR ${diag.pixelRatio} · ${diag.orientation}`,
    `- **Rede / GPS / Locale:** ${diag.networkLabel} · GPS: \`${diag.gpsPermission}\` · ${diag.localeLabel}`,
    `- **Print Automático:** ${screenshotLine}`,
    ``,
    `### 4. Erros Técnicos Capturados (${diag.errors.length})`,
    errorsSection,
    ``,
    `### 5. Timeline Completa dos Últimos Eventos (${diag.timeline.length})`,
    timelineSection,
    ``,
    `---`,
    `**Instrução:** Com base neste diagnóstico real da UBT, identifique a causa raiz e gere o prompt cirúrgico para o Antigravity corrigir em Homologação e Produção.`,
  ].join("\n");
}
