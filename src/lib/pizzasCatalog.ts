export type PizzaSecaoKey =
  | "tradicionais"
  | "especiais"
  | "vegetarianas"
  | "doces"
  | "bordas"
  | "bebidas";

export type PizzaIngredientePrincipalKey =
  | "queijos"
  | "carnes_embutidos"
  | "frango"
  | "frutos_do_mar"
  | "vegetais"
  | "doces"
  | "bordas_adicionais"
  | "bebidas";

export type PizzaTamanhoKey = "broto" | "media" | "grande" | "familia";

export type PizzaSortMode = "alfabetica" | "alfabetica_desc" | "preco_asc" | "preco_desc";

export const PIZZA_GRUPOS_CARDAPIO = [
  "Promoção 1",
  "Promoção 2",
  "Tradicionais",
  "Especiais",
  "Frutos do Mar",
  "Doces",
] as const;

export type PizzaGrupoCardapio = (typeof PIZZA_GRUPOS_CARDAPIO)[number];

export function isPromoGrupoCardapio(grupo?: string | null): boolean {
  return /^promo[çc][ãa]o\s*[12]/i.test(String(grupo || "").trim());
}

export interface PizzaSecaoMeta {
  key: PizzaSecaoKey;
  label: string;
  shortLabel: string;
  permiteMeioAMeioDefault: boolean;
}

export const PIZZA_SECOES: readonly PizzaSecaoMeta[] = [
  { key: "tradicionais", label: "Tradicionais", shortLabel: "Tradicionais", permiteMeioAMeioDefault: true },
  { key: "especiais", label: "Especiais", shortLabel: "Especiais", permiteMeioAMeioDefault: true },
  { key: "vegetarianas", label: "Vegetarianas", shortLabel: "Vegetarianas", permiteMeioAMeioDefault: true },
  { key: "doces", label: "Doces", shortLabel: "Doces", permiteMeioAMeioDefault: true },
  { key: "bordas", label: "Bordas Recheadas", shortLabel: "Bordas", permiteMeioAMeioDefault: false },
  { key: "bebidas", label: "Bebidas", shortLabel: "Bebidas", permiteMeioAMeioDefault: false },
];

export const PIZZA_SECAO_LABELS: Record<PizzaSecaoKey, string> = {
  tradicionais: "Tradicionais",
  especiais: "Especiais",
  vegetarianas: "Vegetarianas",
  doces: "Doces",
  bordas: "Bordas Recheadas",
  bebidas: "Bebidas",
};

export interface PizzaIngredienteMeta {
  key: PizzaIngredientePrincipalKey;
  label: string;
}

export const PIZZA_INGREDIENTES_PRINCIPAIS: readonly PizzaIngredienteMeta[] = [
  { key: "queijos", label: "Queijos" },
  { key: "carnes_embutidos", label: "Carnes & Embutidos" },
  { key: "frango", label: "Frango" },
  { key: "frutos_do_mar", label: "Frutos do Mar" },
  { key: "vegetais", label: "Vegetais" },
  { key: "doces", label: "Doces" },
  { key: "bordas_adicionais", label: "Bordas & Adicionais" },
  { key: "bebidas", label: "Bebidas" },
];

export const PIZZA_INGREDIENTE_LABELS: Record<PizzaIngredientePrincipalKey, string> = {
  queijos: "Queijos",
  carnes_embutidos: "Carnes & Embutidos",
  frango: "Frango",
  frutos_do_mar: "Frutos do Mar",
  vegetais: "Vegetais",
  doces: "Doces",
  bordas_adicionais: "Bordas & Adicionais",
  bebidas: "Bebidas",
};

export interface PizzaTamanhoMeta {
  key: PizzaTamanhoKey;
  label: string;
  fatias: number;
  defaultMultiplier: number;
}

export const PIZZA_TAMANHOS: readonly PizzaTamanhoMeta[] = [
  { key: "broto", label: "Broto", fatias: 4, defaultMultiplier: 0.65 },
  { key: "media", label: "Média", fatias: 6, defaultMultiplier: 0.85 },
  { key: "grande", label: "Grande", fatias: 8, defaultMultiplier: 1.0 },
  { key: "familia", label: "Família", fatias: 12, defaultMultiplier: 1.25 },
];

export interface PizzaCatalogItem {
  id: string;
  prestador_id?: string | null;
  secao: PizzaSecaoKey;
  ingrediente_principal: PizzaIngredientePrincipalKey;
  nome: string;
  descricao?: string | null;
  ingredientes_tags?: string[];
  preco_sugerido: number;
  permite_meio_a_meio: boolean;
  ativo_padrao: boolean;
  ordem: number;
  media_preco_prestadores?: number | null;
  total_prestadores_ativos?: number;
}

export type PizzaSizePricesMap = Partial<Record<PizzaTamanhoKey, number>>;

export const PIZZA_SABOR_CATEGORIAS = [
  "Queijo",
  "Carne & Embutidos",
  "Frango",
  "Frutos do Mar",
  "Vegetariana/Vegana",
  "Vegetais",
  "Doce",
] as const;

export type PizzaSaborCategoria = (typeof PIZZA_SABOR_CATEGORIAS)[number];

export const PIZZA_PROMO_OPTIONS = ["Promoção 1", "Promoção 2", "Vazio"] as const;
export type PizzaPromoOption = (typeof PIZZA_PROMO_OPTIONS)[number];

export const PIZZA_BEBIDA_CATEGORIAS = [
  "Refrigerante",
  "Suco",
  "Água",
  "Cerveja",
  "Vinhos",
  "Outros",
] as const;
export type PizzaBebidaCategoria = (typeof PIZZA_BEBIDA_CATEGORIAS)[number];

export const PIZZA_VINHO_NACIONALIDADES = [
  "Brasil",
  "Chile",
  "Argentina",
  "Itália",
  "França",
  "Portugal",
  "Espanha",
] as const;

export function mapIngredientePrincipalToSaborCategoria(
  ing?: PizzaIngredientePrincipalKey | null,
  secao?: PizzaSecaoKey | null,
): PizzaSaborCategoria {
  if (secao === "doces" || ing === "doces") return "Doce";
  if (secao === "vegetarianas") return "Vegetariana/Vegana";
  switch (ing) {
    case "queijos":
      return "Queijo";
    case "carnes_embutidos":
      return "Carne & Embutidos";
    case "frango":
      return "Frango";
    case "frutos_do_mar":
      return "Frutos do Mar";
    case "vegetais":
      return "Vegetais";
    default:
      return "Queijo";
  }
}

export function mapSaborCategoriaToLegacyFields(cat: PizzaSaborCategoria): {
  secao: PizzaSecaoKey;
  ingrediente_principal: PizzaIngredientePrincipalKey;
  grupo_padrao: string;
} {
  switch (cat) {
    case "Doce":
      return { secao: "doces", ingrediente_principal: "doces", grupo_padrao: "Doces" };
    case "Frutos do Mar":
      return {
        secao: "especiais",
        ingrediente_principal: "frutos_do_mar",
        grupo_padrao: "Frutos do Mar",
      };
    case "Vegetariana/Vegana":
      return {
        secao: "vegetarianas",
        ingrediente_principal: "vegetais",
        grupo_padrao: "Tradicionais",
      };
    case "Vegetais":
      return {
        secao: "vegetarianas",
        ingrediente_principal: "vegetais",
        grupo_padrao: "Tradicionais",
      };
    case "Frango":
      return {
        secao: "tradicionais",
        ingrediente_principal: "frango",
        grupo_padrao: "Tradicionais",
      };
    case "Carne & Embutidos":
      return {
        secao: "tradicionais",
        ingrediente_principal: "carnes_embutidos",
        grupo_padrao: "Tradicionais",
      };
    case "Queijo":
    default:
      return {
        secao: "tradicionais",
        ingrediente_principal: "queijos",
        grupo_padrao: "Tradicionais",
      };
  }
}

export interface PizzaCardapioConfigRow {
  id?: string;
  prestador_id: string;
  item_id: string;
  nome_custom?: string | null;
  descricao_custom?: string | null;
  preco_venda: number;
  precos_tamanhos?: PizzaSizePricesMap | null;
  tamanhos_disponiveis?: PizzaTamanhoKey[] | null;
  ativo: boolean;
  em_estoque: boolean;
  grupo_cardapio?: string | null;
  categoria_sabor?: string | null;
  categorias_sabor?: string[] | null;
  permite_meio_a_meio?: boolean | null;
  em_promocao?: boolean;
  promo_badge?: string | null;
  ingredientes_tags?: string[] | null;
  ordem_exibicao?: number | null;
  foto_url?: string | null;
}

export interface ResolvedPizzaProviderItem {
  item: PizzaCatalogItem;
  isCustomOwn: boolean;
  effectiveNome: string;
  effectiveDescricao: string;
  effectivePreco: number;
  effectivePrecosTamanhos: Record<PizzaTamanhoKey, number>;
  effectiveTamanhosDisponiveis: PizzaTamanhoKey[];
  effectiveAtivo: boolean;
  effectiveEmEstoque: boolean;
  effectiveGrupoCardapio: string;
  effectiveCategoriaSabor: PizzaSaborCategoria;
  effectiveCategoriasSabor: PizzaSaborCategoria[];
  effectivePermiteMeioAMeio: boolean;
  effectiveIngredientesTags: string[];
  effectiveEmPromocao: boolean;
  effectivePromoBadge: string | null;
  effectiveFotoUrl: string | null;
  effectiveOrdemExibicao: number;
  hasOverride: boolean;
}

export function isPizzaFlavorSecao(secao: PizzaSecaoKey): boolean {
  return secao !== "bordas" && secao !== "bebidas";
}

export function resolvePizzaPriceForSize(
  basePrice: number,
  size: PizzaTamanhoKey,
  precosTamanhos?: PizzaSizePricesMap | null,
  multipliers?: { broto?: number; media?: number; familia?: number },
): number {
  const custom = precosTamanhos?.[size];
  if (custom !== undefined && custom !== null && Number.isFinite(Number(custom)) && Number(custom) > 0) {
    return round2(Number(custom));
  }
  const safeBase = Number.isFinite(Number(basePrice)) && Number(basePrice) > 0 ? Number(basePrice) : 0;
  const mult =
    size === "broto"
      ? multipliers?.broto || 0.65
      : size === "media"
        ? multipliers?.media || 0.85
        : size === "familia"
          ? multipliers?.familia || 1.25
          : 1.0;
  return round2(safeBase * mult);
}

export function buildAllSizePrices(
  basePrice: number,
  precosTamanhos?: PizzaSizePricesMap | null,
  multipliers?: { broto?: number; media?: number; familia?: number },
): Record<PizzaTamanhoKey, number> {
  return {
    broto: resolvePizzaPriceForSize(basePrice, "broto", precosTamanhos, multipliers),
    media: resolvePizzaPriceForSize(basePrice, "media", precosTamanhos, multipliers),
    grande: resolvePizzaPriceForSize(basePrice, "grande", precosTamanhos, multipliers),
    familia: resolvePizzaPriceForSize(basePrice, "familia", precosTamanhos, multipliers),
  };
}

function round2(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export function formatBrl(val?: number | null): string {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return "—";
  return `R$ ${Number(val).toFixed(2).replace(".", ",")}`;
}

export interface PizzaHalfAndHalfPricingResult {
  finalPrice: number;
  winningHalf: 1 | 2 | "equal";
  sabor1Scaled: number;
  sabor2Scaled: number;
  bordaPrice: number;
}

/**
 * Calcula o preço de uma pizza Meio a Meio aplicando estritamente a regra
 * de que o MAIOR valor sempre predomina: Math.max(sabor1, sabor2) + borda.
 */
export function calculatePizzaHalfAndHalfPrice(
  sabor1BasePrice: number,
  sabor2BasePrice: number,
  sizeMultiplier = 1,
  bordaPrice = 0,
): PizzaHalfAndHalfPricingResult {
  const safeMult = Number.isFinite(sizeMultiplier) && sizeMultiplier > 0 ? sizeMultiplier : 1;
  const safeBorda = Number.isFinite(bordaPrice) && bordaPrice > 0 ? round2(bordaPrice) : 0;

  const sabor1Scaled = round2(Math.max(0, Number(sabor1BasePrice) || 0) * safeMult);
  const sabor2Scaled = round2(Math.max(0, Number(sabor2BasePrice) || 0) * safeMult);

  let winningHalf: 1 | 2 | "equal" = "equal";
  if (sabor1Scaled > sabor2Scaled) winningHalf = 1;
  else if (sabor2Scaled > sabor1Scaled) winningHalf = 2;

  const finalPrice = round2(Math.max(sabor1Scaled, sabor2Scaled) + safeBorda);

  return {
    finalPrice,
    winningHalf,
    sabor1Scaled,
    sabor2Scaled,
    bordaPrice: safeBorda,
  };
}

export interface FilterSortPizzaOptions {
  sortMode?: PizzaSortMode;
  secao?: PizzaSecaoKey | "all";
  ingredientePrincipal?: PizzaIngredientePrincipalKey | "all";
  search?: string;
}

export interface FilterablePizzaLike {
  nome?: string;
  effectiveNome?: string;
  descricao?: string | null;
  effectiveDescricao?: string | null;
  secao?: PizzaSecaoKey;
  ingrediente_principal?: PizzaIngredientePrincipalKey;
  ingredientes_tags?: string[];
  preco_sugerido?: number;
  effectivePreco?: number;
  preco_venda?: number;
  item?: Partial<PizzaCatalogItem>;
}

function getPizzaName(p: FilterablePizzaLike): string {
  return String(p.effectiveNome ?? p.nome ?? p.item?.nome ?? "").trim();
}

function getPizzaDesc(p: FilterablePizzaLike): string {
  return String(p.effectiveDescricao ?? p.descricao ?? p.item?.descricao ?? "").trim();
}

function getPizzaSecao(p: FilterablePizzaLike): PizzaSecaoKey | undefined {
  return p.secao ?? p.item?.secao;
}

function getPizzaIngrediente(p: FilterablePizzaLike): PizzaIngredientePrincipalKey | undefined {
  return p.ingrediente_principal ?? p.item?.ingrediente_principal;
}

function getPizzaTags(p: FilterablePizzaLike): string[] {
  return p.ingredientes_tags ?? p.item?.ingredientes_tags ?? [];
}

function getPizzaPrice(p: FilterablePizzaLike): number {
  const raw = p.effectivePreco ?? p.preco_venda ?? p.preco_sugerido ?? p.item?.preco_sugerido ?? 0;
  return Number(raw) || 0;
}

/**
 * Filtra e ordena itens de pizzaria nos 3 modos canônicos:
 * - 'alfabetica' (A -> Z, pt-BR)
 * - 'preco_asc' / 'preco_desc' (Por Preço)
 * - filtro por 'ingredientePrincipal' (Por Ingrediente Principal) + busca textual.
 */
export function filterAndSortPizzas<T extends FilterablePizzaLike>(
  items: T[],
  options: FilterSortPizzaOptions = {},
): T[] {
  const {
    sortMode = "alfabetica",
    secao = "all",
    ingredientePrincipal = "all",
    search = "",
  } = options;

  const q = search.trim().toLowerCase();

  const filtered = items.filter((entry) => {
    if (secao !== "all" && getPizzaSecao(entry) !== secao) return false;
    if (ingredientePrincipal !== "all" && getPizzaIngrediente(entry) !== ingredientePrincipal) {
      return false;
    }
    if (q) {
      const hay = [
        getPizzaName(entry),
        getPizzaDesc(entry),
        ...getPizzaTags(entry),
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return [...filtered].sort((a, b) => {
    if (sortMode === "preco_asc") {
      const diff = getPizzaPrice(a) - getPizzaPrice(b);
      if (diff !== 0) return diff;
    } else if (sortMode === "preco_desc") {
      const diff = getPizzaPrice(b) - getPizzaPrice(a);
      if (diff !== 0) return diff;
    }
    return getPizzaName(a).localeCompare(getPizzaName(b), "pt-BR", { sensitivity: "base" });
  });
}

export function mergePizzaProviderMenu(
  catalogItems: PizzaCatalogItem[],
  configs: PizzaCardapioConfigRow[],
): ResolvedPizzaProviderItem[] {
  const cfgByItem = new Map<string, PizzaCardapioConfigRow>();
  for (const cfg of configs) {
    cfgByItem.set(cfg.item_id, cfg);
  }

  return catalogItems.map((item) => {
    const cfg = cfgByItem.get(item.id);
    const effectivePreco = cfg ? Number(cfg.preco_venda) : Number(item.preco_sugerido || 0);
    const rawSizes =
      cfg?.precos_tamanhos && typeof cfg.precos_tamanhos === "object"
        ? cfg.precos_tamanhos
        : null;
    const defaultGrupo =
      item.secao === "doces"
        ? "Doces"
        : item.ingrediente_principal === "frutos_do_mar"
          ? "Frutos do Mar"
          : item.secao === "especiais"
            ? "Especiais"
            : "Tradicionais";
    const effectiveGrupoCardapio =
      (cfg?.grupo_cardapio && cfg.grupo_cardapio.trim()) || defaultGrupo;
    const effectiveEmPromocao = Boolean(
      cfg?.em_promocao || isPromoGrupoCardapio(effectiveGrupoCardapio),
    );
    const effectiveCategoriaSabor: PizzaSaborCategoria =
      cfg?.categoria_sabor &&
      (PIZZA_SABOR_CATEGORIAS as readonly string[]).includes(cfg.categoria_sabor)
        ? (cfg.categoria_sabor as PizzaSaborCategoria)
        : mapIngredientePrincipalToSaborCategoria(item.ingrediente_principal, item.secao);
    const rawCats = Array.isArray(cfg?.categorias_sabor)
      ? cfg.categorias_sabor.filter((c): c is PizzaSaborCategoria =>
          (PIZZA_SABOR_CATEGORIAS as readonly string[]).includes(String(c)),
        )
      : [];
    const effectiveCategoriasSabor: PizzaSaborCategoria[] =
      rawCats.length > 0 ? Array.from(new Set(rawCats)) : [effectiveCategoriaSabor];
    const allSizeKeys: PizzaTamanhoKey[] = ["broto", "media", "grande", "familia"];
    const rawAvailableSizes = Array.isArray(cfg?.tamanhos_disponiveis)
      ? cfg.tamanhos_disponiveis.filter((k): k is PizzaTamanhoKey =>
          allSizeKeys.includes(k as PizzaTamanhoKey),
        )
      : [];
    const effectiveTamanhosDisponiveis: PizzaTamanhoKey[] =
      rawAvailableSizes.length > 0 ? rawAvailableSizes : allSizeKeys;
    const effectivePermiteMeioAMeio =
      typeof cfg?.permite_meio_a_meio === "boolean"
        ? cfg.permite_meio_a_meio
        : Boolean(item.permite_meio_a_meio);
    const effectiveIngredientesTags =
      Array.isArray(cfg?.ingredientes_tags) && cfg.ingredientes_tags.length > 0
        ? cfg.ingredientes_tags
        : Array.isArray(item.ingredientes_tags)
          ? item.ingredientes_tags
          : [];
    return {
      item,
      isCustomOwn: Boolean(item.prestador_id),
      effectiveNome: (cfg?.nome_custom && cfg.nome_custom.trim()) || item.nome,
      effectiveDescricao:
        cfg?.descricao_custom !== undefined && cfg?.descricao_custom !== null
          ? cfg.descricao_custom
          : item.descricao || "",
      effectivePreco,
      effectivePrecosTamanhos: buildAllSizePrices(effectivePreco, rawSizes),
      effectiveTamanhosDisponiveis,
      effectiveAtivo: cfg ? Boolean(cfg.ativo) : Boolean(item.ativo_padrao),
      effectiveEmEstoque: cfg ? Boolean(cfg.em_estoque) : true,
      effectiveGrupoCardapio,
      effectiveCategoriaSabor: effectiveCategoriasSabor[0] || effectiveCategoriaSabor,
      effectiveCategoriasSabor,
      effectivePermiteMeioAMeio,
      effectiveIngredientesTags,
      effectiveEmPromocao,
      effectivePromoBadge: cfg?.promo_badge || (effectiveEmPromocao ? effectiveGrupoCardapio : null),
      effectiveFotoUrl: cfg?.foto_url || null,
      effectiveOrdemExibicao: Number(cfg?.ordem_exibicao ?? item.ordem ?? 100),
      hasOverride: Boolean(cfg),
    };
  });
}
