/**
 * Fonte única compartilhada de Categorias Macro, ocultação temporária de Sorvetes,
 * faixas de areia (Beira-mar / Orla) e normalização de slugs da vertical Ambulantes.
 */

export const CATEGORIAS_MACRO = [
  { nome: "Açaí", emoji: "🍧", desc: "Tigelas, copos montados, açaí no quilo e barcas de praia." },
  { nome: "Bebidas", emoji: "🥤", desc: "Água de coco na fruta, refrigerantes, cervejas, sucos e energéticos." },
  { nome: "Churrasco", emoji: "🍢", desc: "Espetinhos grelhados (carne, frango, queijo coalho e molhos)." },
  { nome: "Itens de Praia (Cadeiras, Mesas, Guarda-sóis)", emoji: "⛱️", desc: "Aluguel diário e venda de cadeiras, guarda-sóis, mesas e esteiras." },
  { nome: "Milho", emoji: "🌽", desc: "Milho verde cozido no prato/palha, pamonha fresca, curau e bolos." },
  { nome: "Porções", emoji: "🍤", desc: "Frutos do mar, camarão frito, iscas de peixe, lula à doré e batata." },
  { nome: "Sobremesas", emoji: "🍰", desc: "Churros recheados, salada de frutas, tortas caseiras e doces artesanais." },
  { nome: "Sorvete", emoji: "🍦", desc: "Picolés artesanais, paletas mexicanas, sorvetes de massa e potes." },
  { nome: "Vestuário", emoji: "🩳", desc: "Moda praia, cangas estampadas de Ubatuba, biquínis, chapéus e óculos." },
] as const;

/**
 * Ocultação temporária no App (Tomador + Prestador) até negociação comercial.
 * ZERO deleção de registros no banco — basta remover os slugs abaixo para reativar.
 */
export const HIDDEN_AMBULANTE_SLUGS = [
  "sorvetes",
  "sorvete",
  "cat-sorvete",
  "picoles",
  "picole",
  "picoles-de-fruta",
  "picoles-cremosos",
  "picoles-especiais",
  "picoles-premium",
  "paletas",
  "paleta",
  "cones-casquinhas",
] as const;

export function slugify(text: string): string {
  return text
    .toString()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^\w-]+/g, "")
    .replace(/--+/g, "-");
}

export function normalizeAmbulanteSlug(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function isAmbulanteCategoryHidden(categoryNameOrSlug?: string | null): boolean {
  if (!categoryNameOrSlug) return false;
  const norm = normalizeAmbulanteSlug(categoryNameOrSlug);
  if ((HIDDEN_AMBULANTE_SLUGS as readonly string[]).includes(norm)) return true;
  if (/(^|-)(sorvetes?|picoles?|paletas?|cones-casquinhas)($|-)/i.test(norm)) return true;
  return false;
}

export function isAmbulanteProductHidden(
  product?: {
    categoria?: string | null;
    nome_produto?: string | null;
    nome?: string | null;
    subcategoria?: string | null;
  } | null,
): boolean {
  if (!product) return false;
  if (isAmbulanteCategoryHidden(product.categoria)) return true;
  if (isAmbulanteCategoryHidden(product.subcategoria)) return true;
  const prodName = normalizeAmbulanteSlug(product.nome_produto || product.nome || "");
  if (/(^|-)(sorvetes?|picoles?|paleta|cornetto|chicabon|fruttare|la-frutta|magnum|tablito)($|-)/i.test(prodName)) {
    return true;
  }
  return false;
}

export function matchesMacroCategory(
  productCategoria: string | null | undefined,
  macroName: string,
  macroSlug: string,
): boolean {
  if (!productCategoria) return false;
  const prodNorm = normalizeAmbulanteSlug(productCategoria);
  const macroNorm = normalizeAmbulanteSlug(macroName);
  if (prodNorm === macroNorm || prodNorm === macroSlug) return true;
  if (macroNorm === "sorvete" && /(picole|paleta|cone|casquinha|sorvete)/i.test(prodNorm)) {
    return true;
  }
  if (macroNorm === "acai" && /acai/i.test(prodNorm)) return true;
  return false;
}

/**
 * Posição do Tomador na faixa de areia (alta criticidade operacional em praias lotadas).
 * Persistido de forma estruturada no campo `delivery_referencia` (sem migration destrutiva).
 */
export type BeachSandZone = "beira_mar" | "orla_entrada";

export const BEACH_SAND_ZONE_OPTIONS: Array<{
  value: BeachSandZone;
  label: string;
  shortDesc: string;
  tag: string;
}> = [
  {
    value: "beira_mar",
    label: "Beira-mar",
    shortDesc: "Perto da água / areia dura",
    tag: "[FAIXA:BEIRA_MAR]",
  },
  {
    value: "orla_entrada",
    label: "Orla / Entrada da praia",
    shortDesc: "Perto do calçadão, quiosques ou vegetação",
    tag: "[FAIXA:ORLA_ENTRADA]",
  },
];

export function encodeDeliveryReferenceWithZone(
  zone: BeachSandZone,
  visualRef?: string | null,
): string {
  const opt = BEACH_SAND_ZONE_OPTIONS.find((o) => o.value === zone);
  const tag = opt?.tag || "[FAIXA:BEIRA_MAR]";
  const cleanRef = (visualRef || "").trim();
  return cleanRef ? `${tag} ${cleanRef}` : tag;
}

export function parseDeliveryReferenceZone(raw?: string | null): {
  zone: BeachSandZone | null;
  label: string | null;
  shortDesc: string | null;
  visualRef: string;
} {
  const text = (raw || "").trim();
  if (!text) {
    return { zone: null, label: null, shortDesc: null, visualRef: "" };
  }
  for (const opt of BEACH_SAND_ZONE_OPTIONS) {
    if (text.startsWith(opt.tag)) {
      return {
        zone: opt.value,
        label: opt.label,
        shortDesc: opt.shortDesc,
        visualRef: text.slice(opt.tag.length).trim(),
      };
    }
  }
  if (/beira[-\s]?mar/i.test(text)) {
    return {
      zone: "beira_mar",
      label: "Beira-mar",
      shortDesc: "Perto da água / areia dura",
      visualRef: text,
    };
  }
  if (/orla|entrada da praia/i.test(text)) {
    return {
      zone: "orla_entrada",
      label: "Orla / Entrada da praia",
      shortDesc: "Perto do calçadão, quiosques ou vegetação",
      visualRef: text,
    };
  }
  return { zone: null, label: null, shortDesc: null, visualRef: text };
}
