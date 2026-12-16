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

export function getStoredFounderSwitchToken(): string | null {
  try {
    if (typeof window === "undefined" || !window.sessionStorage) return null;
    const val = window.sessionStorage.getItem(HML_FOUNDER_SWITCH_TOKEN_KEY);
    return val && val.trim().length > 20 ? val.trim() : null;
  } catch {
    return null;
  }
}

export function hasActiveFounderSwitchToken(): boolean {
  return Boolean(getStoredFounderSwitchToken());
}

export function setStoredFounderSwitchToken(token: string | null): void {
  try {
    if (typeof window === "undefined" || !window.sessionStorage) return;
    if (token && token.trim()) {
      window.sessionStorage.setItem(HML_FOUNDER_SWITCH_TOKEN_KEY, token.trim());
    } else {
      window.sessionStorage.removeItem(HML_FOUNDER_SWITCH_TOKEN_KEY);
    }
  } catch {
    // ignore restricted storage
  }
}

export function getStoredActiveHmlPersonaEmail(): string | null {
  try {
    if (typeof window === "undefined" || !window.sessionStorage) return null;
    const val = window.sessionStorage.getItem(HML_ACTIVE_PERSONA_EMAIL_KEY);
    return val ? val.trim().toLowerCase() : null;
  } catch {
    return null;
  }
}

export function setStoredActiveHmlPersonaEmail(email: string | null): void {
  try {
    if (typeof window === "undefined" || !window.sessionStorage) return;
    if (email && email.trim()) {
      window.sessionStorage.setItem(HML_ACTIVE_PERSONA_EMAIL_KEY, email.trim().toLowerCase());
    } else {
      window.sessionStorage.removeItem(HML_ACTIVE_PERSONA_EMAIL_KEY);
    }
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

export function openHmlPersonaSwitcherModal(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(OPEN_HML_PERSONA_SWITCHER_EVENT));
}
