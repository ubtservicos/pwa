/**
 * Gate fail-closed exclusivo de Homologação (xqujubbqcfqxkfczbidq) para o
 * Seletor de Personas do Fundador e identidade visual de Homologação.
 *
 * REGRA DE SEGURANÇA INEGOCIÁVEL:
 * Em Produção (bfqidoduceusbqlnrsol ou domínios oficiais ubtservicos.*),
 * todas as verificações abaixo retornam estritamente `false`.
 */

export const HML_PROJECT_REF = "xqujubbqcfqxkfczbidq";
export const PROD_PROJECT_REF = "bfqidoduceusbqlnrsol";
export const HML_FOUNDER_EMAIL = "fepasantander@gmail.com";

export const HML_FOUNDER_SWITCH_TOKEN_KEY = "ubt_hml_founder_switch_token_v1";
export const HML_ACTIVE_PERSONA_EMAIL_KEY = "ubt_hml_active_persona_email_v1";
export const OPEN_HML_PERSONA_SWITCHER_EVENT = "ubt:open-hml-persona-switcher";
export const HML_TOKEN_CHANGED_EVENT = "ubt:hml-token-changed";
export const HML_FOUNDER_SWITCH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 dias

const KNOWN_HML_PERSONA_EMAILS = new Set([
  "fepasantander@gmail.com",
  "hml.admin@ubt.com.br",
  "hml.cliente@ubt.com.br",
  "estabelecimento.pizzas@ubt.com.br",
  "estabelecimento.adegas@ubt.com.br",
  "entregador.pizzas@ubt.com.br",
  "diarista.teste@ubt.com.br",
  "hml.mototaxi@ubt.com.br",
  "hml.carro@ubt.com.br",
  "hml.ambulante@ubt.com.br",
  "hml.gestor.coco@ubt.com.br",
  "coco.coleta@ubt.com.br",
  "hml.arte.cultura@ubt.com.br",
  "hml.pj.sem.vinculo@ubt.com.br",
  "hml.marinheiro@ubt.com.br",
]);

export function isKnownHmlPersonaEmail(email?: string | null): boolean {
  const norm = String(email || "").trim().toLowerCase();
  return Boolean(norm && KNOWN_HML_PERSONA_EMAILS.has(norm));
}

const PROD_HOSTNAMES = new Set([
  "ubtservicos.vercel.app",
  "ubtservicos.com.br",
  "www.ubtservicos.com.br",
  "app.ubtservicos.com.br",
]);

export interface HmlEnvCheckOverrides {
  supabaseUrl?: string | null;
  hostname?: string | null;
  hasFounderSwitchToken?: boolean;
}

function getRuntimeSupabaseUrl(overrideUrl?: string | null): string {
  if (typeof overrideUrl === "string") return overrideUrl.trim();
  // Acesso estático direto (SEM optional chaining `?.` e SEM cast `as any`) para
  // garantir substituição literal pelo Vite no build de produção da Vercel.
  const fromVite = import.meta.env.VITE_SUPABASE_URL;
  return typeof fromVite === "string" ? fromVite.trim() : "";
}

function getRuntimeHostname(overrideHostname?: string | null): string {
  if (typeof overrideHostname === "string") return overrideHostname.trim().toLowerCase();
  try {
    if (typeof window !== "undefined" && window.location?.hostname) {
      return window.location.hostname.trim().toLowerCase();
    }
  } catch {
    // ignore
  }
  return "";
}

/**
 * Retorna `true` SOMENTE quando o app está apontando para o projeto Supabase
 * de Homologação (`xqujubbqcfqxkfczbidq`) e NÃO está em nenhum host de Produção.
 */
export function isHomologacaoEnv(overrides?: HmlEnvCheckOverrides): boolean {
  const supabaseUrl = getRuntimeSupabaseUrl(overrides?.supabaseUrl).toLowerCase();
  const hostname = getRuntimeHostname(overrides?.hostname);

  // Bloqueio explícito contra Produção (fail-closed)
  if (!supabaseUrl || supabaseUrl.includes(PROD_PROJECT_REF)) {
    return false;
  }
  if (
    hostname &&
    (PROD_HOSTNAMES.has(hostname) || hostname.endsWith(".ubtservicos.com.br"))
  ) {
    return false;
  }

  return supabaseUrl.includes(HML_PROJECT_REF);
}

function parseStoredTokenPayload(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as { token?: unknown; expiresAt?: unknown };
      const token = typeof parsed?.token === "string" ? parsed.token.trim() : "";
      const expiresAt = Number(parsed?.expiresAt ?? 0);
      if (expiresAt > 0 && Date.now() > expiresAt) {
        return null;
      }
      return token.length > 20 ? token : null;
    } catch {
      return null;
    }
  }
  return trimmed.length > 20 ? trimmed : null;
}

export function getStoredFounderSwitchToken(): string | null {
  try {
    if (typeof window === "undefined") return null;

    if (window.localStorage) {
      const fromLocal = parseStoredTokenPayload(
        window.localStorage.getItem(HML_FOUNDER_SWITCH_TOKEN_KEY),
      );
      if (fromLocal) return fromLocal;
      // Limpa chave expirada se houver
      const rawLocal = window.localStorage.getItem(HML_FOUNDER_SWITCH_TOKEN_KEY);
      if (rawLocal) {
        window.localStorage.removeItem(HML_FOUNDER_SWITCH_TOKEN_KEY);
      }
    }

    // Fallback/migração transparente de sessionStorage legado
    if (window.sessionStorage) {
      const fromSession = parseStoredTokenPayload(
        window.sessionStorage.getItem(HML_FOUNDER_SWITCH_TOKEN_KEY),
      );
      if (fromSession) {
        try {
          window.localStorage?.setItem(
            HML_FOUNDER_SWITCH_TOKEN_KEY,
            JSON.stringify({
              token: fromSession,
              expiresAt: Date.now() + HML_FOUNDER_SWITCH_TOKEN_TTL_MS,
            }),
          );
        } catch {
          // ignore
        }
        return fromSession;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function hasActiveFounderSwitchToken(): boolean {
  return Boolean(getStoredFounderSwitchToken());
}

export function setStoredFounderSwitchToken(token: string | null): void {
  try {
    if (typeof window === "undefined") return;
    const clean = token && token.trim() ? token.trim() : null;
    if (clean) {
      const payload = JSON.stringify({
        token: clean,
        expiresAt: Date.now() + HML_FOUNDER_SWITCH_TOKEN_TTL_MS,
      });
      try {
        window.localStorage?.setItem(HML_FOUNDER_SWITCH_TOKEN_KEY, payload);
      } catch {
        // ignore restricted localStorage
      }
      try {
        window.sessionStorage?.setItem(HML_FOUNDER_SWITCH_TOKEN_KEY, clean);
      } catch {
        // ignore restricted sessionStorage
      }
    } else {
      try {
        window.localStorage?.removeItem(HML_FOUNDER_SWITCH_TOKEN_KEY);
      } catch {
        // ignore
      }
      try {
        window.sessionStorage?.removeItem(HML_FOUNDER_SWITCH_TOKEN_KEY);
      } catch {
        // ignore
      }
    }
    window.dispatchEvent(new CustomEvent(HML_TOKEN_CHANGED_EVENT));
  } catch {
    // ignore restricted storage
  }
}

export function getStoredActiveHmlPersonaEmail(): string | null {
  try {
    if (typeof window === "undefined") return null;
    const fromLocal = window.localStorage?.getItem(HML_ACTIVE_PERSONA_EMAIL_KEY);
    if (fromLocal && fromLocal.trim()) return fromLocal.trim().toLowerCase();
    const fromSession = window.sessionStorage?.getItem(HML_ACTIVE_PERSONA_EMAIL_KEY);
    return fromSession ? fromSession.trim().toLowerCase() : null;
  } catch {
    return null;
  }
}

export function setStoredActiveHmlPersonaEmail(email: string | null): void {
  try {
    if (typeof window === "undefined") return;
    if (email && email.trim()) {
      const clean = email.trim().toLowerCase();
      try {
        window.localStorage?.setItem(HML_ACTIVE_PERSONA_EMAIL_KEY, clean);
      } catch {
        // ignore
      }
      try {
        window.sessionStorage?.setItem(HML_ACTIVE_PERSONA_EMAIL_KEY, clean);
      } catch {
        // ignore
      }
    } else {
      try {
        window.localStorage?.removeItem(HML_ACTIVE_PERSONA_EMAIL_KEY);
      } catch {
        // ignore
      }
      try {
        window.sessionStorage?.removeItem(HML_ACTIVE_PERSONA_EMAIL_KEY);
      } catch {
        // ignore
      }
    }
    window.dispatchEvent(new CustomEvent(HML_TOKEN_CHANGED_EVENT));
  } catch {
    // ignore restricted storage
  }
}

/**
 * Tripla validação fail-closed para habilitar o Seletor de Personas do Fundador:
 * 1) `VITE_SUPABASE_URL` contém `xqujubbqcfqxkfczbidq` e NÃO contém `bfqidoduceusbqlnrsol`;
 * 2) Hostname NÃO é domínio de Produção;
 * 3) Conta autenticada é `fepasantander@gmail.com` OU há `founder_switch_token` ativo
 *    na sessão originado pelo fundador em HML.
 */
export function isHmlFounderSwitcherEnabled(
  currentEmail?: string | null,
  overrides?: HmlEnvCheckOverrides,
): boolean {
  if (!isHomologacaoEnv(overrides)) {
    return false;
  }

  const normalizedEmail = String(currentEmail || "").trim().toLowerCase();
  if (normalizedEmail === HML_FOUNDER_EMAIL) {
    return true;
  }

  const hasToken =
    typeof overrides?.hasFounderSwitchToken === "boolean"
      ? overrides.hasFounderSwitchToken
      : Boolean(getStoredFounderSwitchToken());

  return hasToken;
}

/**
 * Indica se o botão âmbar de switcher/recuperação deve ficar visível no header em HML:
 * - Sempre `false` em Produção (fail-closed);
 * - `true` quando `isHmlFounderSwitcherEnabled` é `true` OU quando o usuário autenticado
 *   em Homologação é uma das 14 personas oficiais da allowlist (evitando ficar preso na
 *   persona caso o token expire ou o storage seja limpo).
 */
export function shouldShowHmlHeaderSwitcher(
  currentEmail?: string | null,
  overrides?: HmlEnvCheckOverrides,
): boolean {
  if (!isHomologacaoEnv(overrides)) {
    return false;
  }
  if (isHmlFounderSwitcherEnabled(currentEmail, overrides)) {
    return true;
  }
  return isKnownHmlPersonaEmail(currentEmail);
}

export function openHmlPersonaSwitcherModal(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(OPEN_HML_PERSONA_SWITCHER_EVENT));
}
