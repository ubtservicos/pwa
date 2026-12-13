import type { AdegaCatalogItem, AdegaSecaoKey } from "@/lib/adegasCatalog";
import type {
  PizzaGrupoCardapio,
  PizzaIngredientePrincipalKey,
  PizzaSecaoKey,
} from "@/lib/pizzasCatalog";

/**
 * Normaliza um termo taxonômico (Subgrupo / Marca) removendo acentos,
 * espaços excedentes e diferenças de caixa para comparação anti-duplicidade.
 * Ex.: "  Cerveja  ", "cerveja", "CÉRVÊJA" -> "cerveja"
 */
export function normalizeTaxonomyKey(raw: string): string {
  return String(raw || "")
    .trim()
    .replace(/\s+/g, " ")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export interface CanonicalTaxonomyResolution {
  value: string;
  matchedExisting: boolean;
  canonicalMatch: string | null;
}

/**
 * Resolve o valor canônico anti-duplicidade para um Subgrupo (`tipo_produto`) ou Marca (`marca`).
 * Se existir um valor equivalente na lista (ignorando maiúsculas, acentos e espaços extras),
 * devolve automaticamente o valor canônico já cadastrado.
 */
export function resolveCanonicalTaxonomyValue(
  rawInput: string,
  existingValues: readonly string[],
): CanonicalTaxonomyResolution {
  const cleaned = String(rawInput || "")
    .trim()
    .replace(/\s+/g, " ");
  if (!cleaned) {
    return { value: "", matchedExisting: false, canonicalMatch: null };
  }

  const targetKey = normalizeTaxonomyKey(cleaned);
  for (const existing of existingValues) {
    const existingClean = String(existing || "")
      .trim()
      .replace(/\s+/g, " ");
    if (!existingClean) continue;
    if (normalizeTaxonomyKey(existingClean) === targetKey) {
      return {
        value: existingClean,
        matchedExisting: true,
        canonicalMatch: existingClean,
      };
    }
  }

  return {
    value: cleaned,
    matchedExisting: false,
    canonicalMatch: null,
  };
}

export interface TaxonomyOptionCount {
  value: string;
  count: number;
}

/**
 * Extrai lista ordenada de Subgrupos (`tipo_produto`) únicos e suas contagens para uma seção (ou todas).
 */
export function extractAdegaSubgroups(
  items: readonly Pick<AdegaCatalogItem, "secao" | "tipo_produto">[],
  secao?: AdegaSecaoKey | "todas",
): TaxonomyOptionCount[] {
  const byKey = new Map<string, TaxonomyOptionCount>();
  for (const item of items) {
    if (secao && secao !== "todas" && item.secao !== secao) continue;
    const raw = String(item.tipo_produto || "")
      .trim()
      .replace(/\s+/g, " ");
    if (!raw) continue;
    const key = normalizeTaxonomyKey(raw);
    const cur = byKey.get(key);
    if (cur) {
      cur.count += 1;
    } else {
      byKey.set(key, { value: raw, count: 1 });
    }
  }
  return Array.from(byKey.values()).sort((a, b) =>
    a.value.localeCompare(b.value, "pt-BR", { sensitivity: "base" }),
  );
}

/**
 * Extrai lista ordenada de Marcas (`marca`) únicas filtráveis por Seção e Subgrupo.
 */
export function extractAdegaBrands(
  items: readonly Pick<AdegaCatalogItem, "secao" | "tipo_produto" | "marca">[],
  secao?: AdegaSecaoKey | "todas",
  tipoProduto?: string | "todos",
): TaxonomyOptionCount[] {
  const tipoKey =
    tipoProduto && tipoProduto !== "todos" ? normalizeTaxonomyKey(tipoProduto) : null;
  const byKey = new Map<string, TaxonomyOptionCount>();
  for (const item of items) {
    if (secao && secao !== "todas" && item.secao !== secao) continue;
    if (tipoKey && normalizeTaxonomyKey(item.tipo_produto || "") !== tipoKey) continue;
    const raw = String(item.marca || "")
      .trim()
      .replace(/\s+/g, " ");
    if (!raw) continue;
    const key = normalizeTaxonomyKey(raw);
    const cur = byKey.get(key);
    if (cur) {
      cur.count += 1;
    } else {
      byKey.set(key, { value: raw, count: 1 });
    }
  }
  return Array.from(byKey.values()).sort((a, b) =>
    a.value.localeCompare(b.value, "pt-BR", { sensitivity: "base" }),
  );
}

export interface AdegaSubgroupBucket<T> {
  key: string;
  label: string;
  items: T[];
}

/**
 * Agrupa itens de Adegas por Subgrupo (`tipo_produto`) ordenado alfabeticamente,
 * eliminando listas planas gigantes tanto no Admin quanto no Estabelecimento.
 */
export function groupAdegaItemsBySubgroup<T>(
  rows: readonly T[],
  getTipo: (row: T) => string,
): AdegaSubgroupBucket<T>[] {
  const buckets = new Map<string, AdegaSubgroupBucket<T>>();
  for (const row of rows) {
    const raw = String(getTipo(row) || "Outros")
      .trim()
      .replace(/\s+/g, " ");
    const label = raw || "Outros";
    const key = normalizeTaxonomyKey(label) || "outros";
    const existing = buckets.get(key);
    if (existing) {
      existing.items.push(row);
    } else {
      buckets.set(key, { key, label, items: [row] });
    }
  }
  return Array.from(buckets.values()).sort((a, b) =>
    a.label.localeCompare(b.label, "pt-BR", { sensitivity: "base" }),
  );
}

/**
 * Infere automaticamente `secao`, `ingrediente_principal` e `em_promocao`
 * a partir da Aba da Vitrine escolhida no Passo 1 do Wizard de Pizzas.
 */
export function inferPizzaTaxonomyFromGrupo(
  grupo: PizzaGrupoCardapio | string,
): {
  secao: PizzaSecaoKey;
  ingrediente_principal: PizzaIngredientePrincipalKey;
  em_promocao: boolean;
} {
  const clean = String(grupo || "").trim().toLowerCase();
  if (clean.startsWith("promo")) {
    return { secao: "tradicionais", ingrediente_principal: "queijos", em_promocao: true };
  }
  if (clean.includes("doce")) {
    return { secao: "doces", ingrediente_principal: "doces", em_promocao: false };
  }
  if (clean.includes("frutos")) {
    return { secao: "especiais", ingrediente_principal: "frutos_do_mar", em_promocao: false };
  }
  if (clean.includes("especial") || clean.includes("especiais")) {
    return { secao: "especiais", ingrediente_principal: "carnes_embutidos", em_promocao: false };
  }
  if (clean.includes("vegetar")) {
    return { secao: "vegetarianas", ingrediente_principal: "vegetais", em_promocao: false };
  }
  return { secao: "tradicionais", ingrediente_principal: "queijos", em_promocao: false };
}

export const PIZZA_INGREDIENTE_QUICK_TAGS: readonly string[] = [
  "muçarela",
  "calabresa",
  "catupiry",
  "frango",
  "bacon",
  "cebola",
  "tomate",
  "orégano",
  "camarão",
  "presunto",
  "ovo",
  "milho",
  "palmito",
  "rúcula",
  "alho",
  "cheddar",
  "parmesão",
  "chocolate",
  "morango",
  "banana",
];

/**
 * Sugere tags de ingredientes automaticamente a partir do texto de descrição,
 * mantendo as tags já selecionadas sem duplicatas.
 */
export function extractIngredientTagsFromDescription(
  descricao: string,
  currentTags: readonly string[] = [],
): string[] {
  const seen = new Set(currentTags.map((t) => normalizeTaxonomyKey(t)));
  const result = [...currentTags];
  const normDesc = normalizeTaxonomyKey(descricao);
  if (!normDesc) return result;

  for (const tag of PIZZA_INGREDIENTE_QUICK_TAGS) {
    const key = normalizeTaxonomyKey(tag);
    if (!seen.has(key) && normDesc.includes(key)) {
      seen.add(key);
      result.push(tag);
    }
  }
  return result;
}
