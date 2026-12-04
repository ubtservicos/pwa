/**
 * Fonte única compartilhada de Categorias Macro e normalização de slugs
 * da vertical Ambulantes (usada em App Tomador, App Prestador e Admin).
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
