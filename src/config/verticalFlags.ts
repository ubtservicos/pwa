/**
 * Feature Flags de Verticais por Ambiente (UBT Serviços)
 *
 * Em Produção (`ubtservicos.vercel.app` / `bfqidoduceusbqlnrsol`), as verticais
 * `diaristas` e `ambulantes` ficam ocultas por padrão, mantendo 100% do código
 * intacto e compartilhado em fast-forward entre `main` (Homologação) e `prod`.
 *
 * Para reativar no futuro sem alterar código, basta definir na Vercel (Production):
 *   VITE_ENABLE_DIARISTAS=true
 *   VITE_ENABLE_AMBULANTES=true
 */

export type VerticalKey =
  | "mototaxi"
  | "carros"
  | "diaristas"
  | "ambulantes"
  | "coco_cia"
  | "adegas"
  | "pizzas"
  | "arte_cultura"
  | "barcos"
  | "pets"
  | "beleza"
  | "casa_reparos"
  | "esportes_bem_estar";

export const ALL_VERTICAL_KEYS: VerticalKey[] = [
  "adegas",
  "ambulantes",
  "arte_cultura",
  "barcos",
  "beleza",
  "carros",
  "casa_reparos",
  "coco_cia",
  "diaristas",
  "esportes_bem_estar",
  "mototaxi",
  "pets",
  "pizzas",
];

export const VERTICAL_DEFAULT_LABELS: Record<VerticalKey, string> = {
  adegas: "Adegas",
  ambulantes: "Ambulantes",
  arte_cultura: "Arte & Cultura",
  barcos: "Barcos",
  beleza: "Beleza",
  carros: "Carros",
  casa_reparos: "Casa & Reparos",
  coco_cia: "Côco & Cia",
  diaristas: "Diaristas",
  esportes_bem_estar: "Esportes & Bem-estar",
  mototaxi: "Mototaxi",
  pets: "Pets",
  pizzas: "Pizzas",
};

export function normalizeVerticalKey(raw: string): VerticalKey {
  const clean = String(raw || "").trim().toLowerCase();
  switch (clean) {
    case "coleta_seletiva":
    case "coleta-seletiva":
    case "coco":
    case "cocoecia":
    case "coco_cia":
      return "coco_cia";
    case "mototaxistas":
    case "mototaxi":
      return "mototaxi";
    case "carro":
    case "carros":
      return "carros";
    case "ambulante":
    case "ambulantes":
      return "ambulantes";
    case "diarista":
    case "diaristas":
      return "diaristas";
    case "adega":
    case "adegas":
      return "adegas";
    case "pizza":
    case "pizzas":
      return "pizzas";
    case "arte_cultura":
    case "arte-cultura":
      return "arte_cultura";
    case "barco":
    case "barcos":
      return "barcos";
    case "pet":
    case "pets":
      return "pets";
    case "beleza":
      return "beleza";
    case "casa_reparos":
    case "casa-reparos":
      return "casa_reparos";
    case "esportes_bem_estar":
    case "esportes-bem-estar":
      return "esportes_bem_estar";
    default:
      return clean as VerticalKey;
  }
}

/**
 * Exibição do botão público de login ("FAZER LOGIN" / "Entrar") nas páginas públicas
 * (`/`, `/saiba-mais`, navbar pública).
 * - `true` (v1.47.0 — Go-Live Oficial Ubatuba): login público liberado por padrão.
 * - Pode ser desativado via `VITE_ENABLE_PUBLIC_LOGIN_BUTTON=false` se necessário.
 */
export const SHOW_PUBLIC_LOGIN_BUTTON =
  import.meta.env.VITE_ENABLE_PUBLIC_LOGIN_BUTTON !== "false";

/**
 * Modo Pré-Lançamento da Plataforma UBT Serviços.
 * - `false` (v1.40.0 — Abertura Geral Ubatuba): qualquer usuário PF cadastrado com CPF
 *   entra imediatamente ativo em `/app/home` (sem bloqueio em `/sou-fundador` ou Wishlist).
 * - Contas PJ (CNPJ) continuam indo direto para sua Área Administrativa / Estabelecimento.
 */
export const PRE_LAUNCH_MODE = false;

export const PROD_SUPABASE_PROJECT_REF = "bfqidoduceusbqlnrsol";
export const HOMOLOG_SUPABASE_PROJECT_REF = "xqujubbqcfqxkfczbidq";

const PROD_EXACT_HOSTNAMES = new Set([
  "ubtservicos.vercel.app",
  "ubtservicos.com.br",
  "www.ubtservicos.com.br",
  "app.ubtservicos.com.br",
]);

export interface VerticalEnvContext {
  appEnv?: string;
  hostname?: string;
  supabaseUrl?: string;
  envOverrides?: Partial<Record<string, string | undefined>>;
}

function readRuntimeEnv(ctx?: VerticalEnvContext) {
  const metaEnv = (import.meta.env || {}) as Record<string, string | undefined>;
  const appEnv = String(ctx?.appEnv ?? metaEnv.VITE_APP_ENV ?? "")
    .trim()
    .toLowerCase();
  const hostname = String(
    ctx?.hostname ??
      (typeof window !== "undefined" ? window.location.hostname : ""),
  )
    .trim()
    .toLowerCase();
  const supabaseUrl = String(ctx?.supabaseUrl ?? metaEnv.VITE_SUPABASE_URL ?? "")
    .trim()
    .toLowerCase();
  const envOverrides = ctx?.envOverrides ?? metaEnv;

  return { appEnv, hostname, supabaseUrl, envOverrides };
}

function isNonProdHostname(hostname: string): boolean {
  if (!hostname) return false;
  if (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "0.0.0.0" ||
    hostname === "ubt-homologacao.vercel.app" ||
    hostname.includes("-git-") ||
    hostname.includes("homolog") ||
    hostname.includes("staging")
  ) {
    return true;
  }
  return false;
}

/**
 * Retorna `true` exclusivamente no ambiente oficial de Produção.
 * Em Homologação (`ubt-homologacao.vercel.app` / `xqujubbqcfqxkfczbidq`),
 * previews (`-git-`) e desenvolvimento local (`localhost`), retorna `false`.
 */
export function isProductionEnv(ctx?: VerticalEnvContext): boolean {
  const { appEnv, hostname, supabaseUrl } = readRuntimeEnv(ctx);

  if (appEnv === "production") return true;
  if (supabaseUrl.includes(PROD_SUPABASE_PROJECT_REF)) return true;
  if (isNonProdHostname(hostname)) return false;
  if (PROD_EXACT_HOSTNAMES.has(hostname)) return true;
  if (hostname.endsWith(".ubtservicos.com.br")) return true;

  return false;
}

const OVERRIDE_ENV_MAP: Record<VerticalKey, string> = {
  mototaxi: "VITE_ENABLE_MOTOTAXI",
  carros: "VITE_ENABLE_CARROS",
  diaristas: "VITE_ENABLE_DIARISTAS",
  ambulantes: "VITE_ENABLE_AMBULANTES",
  coco_cia: "VITE_ENABLE_COCO_CIA",
  adegas: "VITE_ENABLE_ADEGAS",
  pizzas: "VITE_ENABLE_PIZZAS",
  arte_cultura: "VITE_ENABLE_ARTE_CULTURA",
  barcos: "VITE_ENABLE_BARCOS",
  pets: "VITE_ENABLE_PETS",
  beleza: "VITE_ENABLE_BELEZA",
  casa_reparos: "VITE_ENABLE_CASA_REPAROS",
  esportes_bem_estar: "VITE_ENABLE_ESPORTES_BEM_ESTAR",
};

/**
 * Indica se uma vertical está habilitada no ambiente atual (fallback síncrono).
 * - Produção e Homologação: `adegas`, `ambulantes`, `arte_cultura`, `carros`, `coco_cia`, `diaristas`, `mototaxi` e `pizzas` => `true`;
 *   `beleza`, `casa_reparos`, `esportes_bem_estar` e `pets` => `false` ("Em breve").
 * - Override opcional via `VITE_ENABLE_*`.
 */
export function isVerticalEnabled(
  vertical: VerticalKey,
  ctx?: VerticalEnvContext,
): boolean {
  const canonical = normalizeVerticalKey(vertical);
  const { envOverrides } = readRuntimeEnv(ctx);
  const overrideKey = OVERRIDE_ENV_MAP[canonical];
  const rawOverride = String(envOverrides?.[overrideKey] ?? "")
    .trim()
    .toLowerCase();

  if (rawOverride === "true" || rawOverride === "1") return true;
  if (rawOverride === "false" || rawOverride === "0") return false;

  if (
    canonical === "barcos" ||
    canonical === "pets" ||
    canonical === "beleza" ||
    canonical === "casa_reparos" ||
    canonical === "esportes_bem_estar"
  ) {
    return false;
  }

  return true;
}

/**
 * Ordenação determinística em dois blocos para grids/listas de categorias profissionais:
 * 1º bloco: categorias ativas em ordem alfabética (A → Z, pt-BR)
 * 2º bloco: categorias "Em breve" em ordem alfabética (A → Z, pt-BR)
 */
export function sortVerticalItems<T extends { label: string; available: boolean }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    if (a.available !== b.available) {
      return a.available ? -1 : 1;
    }
    return a.label.localeCompare(b.label, "pt-BR", { sensitivity: "base" });
  });
}

/**
 * Indica se uma vertical deve ficar acessível no Painel Administrativo (BackOffice).
 * No Admin, todas as verticais permanecem sempre acessíveis para gestão, configuração
 * e ativação/desativação pelo Super Admin (desativar uma vertical no App nunca remove o acesso no Admin).
 */
export function isAdminVerticalEnabled(
  _vertical: VerticalKey,
  _ctx?: VerticalEnvContext,
): boolean {
  return true;
}

export function getVerticalFlags(ctx?: VerticalEnvContext): Record<VerticalKey, boolean> {
  return {
    mototaxi: isVerticalEnabled("mototaxi", ctx),
    carros: isVerticalEnabled("carros", ctx),
    diaristas: isVerticalEnabled("diaristas", ctx),
    ambulantes: isVerticalEnabled("ambulantes", ctx),
    coco_cia: isVerticalEnabled("coco_cia", ctx),
    adegas: isVerticalEnabled("adegas", ctx),
    pizzas: isVerticalEnabled("pizzas", ctx),
    arte_cultura: isVerticalEnabled("arte_cultura", ctx),
    barcos: isVerticalEnabled("barcos", ctx),
    pets: isVerticalEnabled("pets", ctx),
    beleza: isVerticalEnabled("beleza", ctx),
    casa_reparos: isVerticalEnabled("casa_reparos", ctx),
    esportes_bem_estar: isVerticalEnabled("esportes_bem_estar", ctx),
  };
}
