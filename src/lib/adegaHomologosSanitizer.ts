import type { AdegaSecaoKey } from "@/lib/adegasCatalog";
import { roundCurrency2 } from "@/lib/splitPriceCalculator";

const NOISE_WORDS = new Set([
  "cerveja",
  "cervejas",
  "bebida",
  "bebidas",
  "refrigerante",
  "refrigerantes",
  "energetico",
  "energeticos",
  "gelada",
  "gelado",
  "natural",
  "un",
  "und",
  "unid",
  "unidade",
  "unidades",
  "de",
  "da",
  "do",
  "das",
  "dos",
  "com",
  "c",
  "para",
]);

const UPPERCASE_WORDS = new Set(["ipa", "pilsen", "zero", "ubt", "ml", "l", "kg", "g"]);

export interface CanonicalAdegaText {
  key: string;
  tokens: string[];
  volume: string | null;
  suggestedName: string;
}

function stripAccents(input: string): string {
  return input.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function normalizeUnits(rawLowerNoAccents: string): { text: string; volume: string | null } {
  let text = rawLowerNoAccents
    .replace(/[.,;:/\\|()[\]{}\-_+]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // Abreviações comuns de embalagem
  text = text
    .replace(/\blongneck\b/g, "long neck")
    .replace(/\bln\b/g, "long neck")
    .replace(/\blt\b/g, "lata")
    .replace(/\bgf\b/g, "garrafa");

  // 1000 ml -> 1L, 2000 ml -> 2L
  text = text.replace(/\b(\d+)\s*000\s*ml\b/g, "$1L");

  // 1 l / 1 litro / 1 litros -> 1L ; 1,5 l -> 1.5L
  text = text.replace(/\b(\d+(?:\.\d+)?)\s*(?:litros?|l)\b/g, "$1L");

  // 600 ml / 350 ml / 269 ml / 330 ml -> 600ml
  text = text.replace(/\b(\d+)\s*ml\b/g, "$1ml");

  // 5 kg / 500 g -> 5kg / 500g
  text = text.replace(/\b(\d+(?:\.\d+)?)\s*(kg|g)\b/g, "$1$2");

  const volMatch = text.match(/\b(\d+(?:\.\d+)?(?:ml|L|kg|g))\b/i);
  const volume = volMatch
    ? volMatch[1].replace(/l$/i, "L").replace(/ml$/i, "ml").replace(/kg$/i, "kg").replace(/g$/i, "g")
    : null;

  return { text, volume };
}

function toCleanTitleCase(tokens: string[]): string {
  return tokens
    .map((tok) => {
      if (/^\d+(?:\.\d+)?ml$/i.test(tok)) return tok.toLowerCase();
      if (/^\d+(?:\.\d+)?l$/i.test(tok)) return tok.toUpperCase();
      if (/^\d+(?:\.\d+)?(kg|g)$/i.test(tok)) return tok.toLowerCase();
      if (UPPERCASE_WORDS.has(tok.toLowerCase()) && tok.length <= 3 && tok !== "ml" && tok !== "l") {
        return tok.toUpperCase();
      }
      return tok.charAt(0).toUpperCase() + tok.slice(1).toLowerCase();
    })
    .join(" ");
}

/**
 * Normaliza e canoniza o nome de um produto de Adega para detecção determinística de homólogos.
 * Ex.: "Heineken 600 ml", "Cerveja Heineken 600ml" e "HEINEKEN 600ML" -> key idêntica e suggestedName "Heineken 600ml".
 */
export function canonicalizeAdegaProductText(raw: string): CanonicalAdegaText {
  const clean = stripAccents(String(raw || "").trim()).toLowerCase();
  const { text, volume } = normalizeUnits(clean);

  const rawTokens = text
    .split(" ")
    .map((t) => t.trim())
    .filter(Boolean);

  const filteredTokens = rawTokens.filter((t) => !NOISE_WORDS.has(t));
  const meaningfulTokens = filteredTokens.length > 0 ? filteredTokens : rawTokens;

  // Deduplica mantendo ordem para sugerir nome limpo
  const uniqueOrdered: string[] = [];
  for (const tok of meaningfulTokens) {
    const normTok = /^\d+(?:\.\d+)?l$/i.test(tok)
      ? tok.toUpperCase()
      : tok.toLowerCase();
    if (!uniqueOrdered.includes(normTok)) {
      uniqueOrdered.push(normTok);
    }
  }

  const sortedKeyTokens = [...uniqueOrdered].map((t) => t.toLowerCase()).sort();
  const key = sortedKeyTokens.join("_") || "produto";

  return {
    key,
    tokens: sortedKeyTokens,
    volume,
    suggestedName: toCleanTitleCase(uniqueOrdered) || String(raw || "").trim(),
  };
}

/**
 * Similaridade Dice/Jaccard sobre conjunto de tokens canônicos (0 a 1).
 */
export function computeTokenSimilarity(tokensA: string[], tokensB: string[]): number {
  if (tokensA.length === 0 || tokensB.length === 0) return 0;
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  let intersection = 0;
  for (const t of setA) {
    if (setB.has(t)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  if (union === 0) return 0;
  return intersection / union;
}

export interface RawAdegaNewProductRecord {
  configId: string;
  itemId: string;
  prestadorId: string;
  storeName: string;
  originalName: string;
  secao: AdegaSecaoKey;
  tipoProduto: string;
  marca: string;
  descricao?: string | null;
  precoVenda: number;
  unitsSold: number;
  isCombo?: boolean;
  proibidoMenores?: boolean;
  suportaTemperatura?: boolean;
}

export interface AdegaHomologoGroup {
  groupKey: string;
  suggestedName: string;
  suggestedSecao: AdegaSecaoKey;
  suggestedTipo: string;
  suggestedMarca: string;
  suggestedVolume: string;
  variants: string[];
  items: RawAdegaNewProductRecord[];
  storesCount: number;
  totalUnitsSold: number;
  averagePrice: number;
  minPrice: number;
  maxPrice: number;
}

export function groupAdegaHomologos(
  records: RawAdegaNewProductRecord[],
  similarityThreshold = 0.78,
): AdegaHomologoGroup[] {
  interface InternalCluster {
    canonical: CanonicalAdegaText;
    items: RawAdegaNewProductRecord[];
  }

  const clusters: InternalCluster[] = [];

  for (const rec of records) {
    const canon = canonicalizeAdegaProductText(rec.originalName);
    let matched: InternalCluster | null = null;

    for (const cluster of clusters) {
      if (cluster.canonical.key === canon.key) {
        matched = cluster;
        break;
      }
      // Só agrupa por similaridade se ambos tiverem o mesmo volume (ou ambos sem volume)
      const sameVolume =
        (cluster.canonical.volume || "").toLowerCase() === (canon.volume || "").toLowerCase();
      if (!sameVolume) continue;

      const sim = computeTokenSimilarity(cluster.canonical.tokens, canon.tokens);
      if (sim >= similarityThreshold) {
        matched = cluster;
        break;
      }
    }

    if (matched) {
      matched.items.push(rec);
    } else {
      clusters.push({ canonical: canon, items: [rec] });
    }
  }

  return clusters
    .map((cluster) => {
      const variants = Array.from(
        new Set(cluster.items.map((i) => i.originalName.trim()).filter(Boolean)),
      );
      const uniqueStores = new Set(cluster.items.map((i) => i.prestadorId));
      const validPrices = cluster.items
        .map((i) => Number(i.precoVenda || 0))
        .filter((p) => Number.isFinite(p) && p > 0);
      const avg =
        validPrices.length > 0
          ? roundCurrency2(validPrices.reduce((a, b) => a + b, 0) / validPrices.length)
          : 0;
      const totalUnitsSold = cluster.items.reduce((acc, i) => acc + Number(i.unitsSold || 0), 0);
      const first = cluster.items[0];

      return {
        groupKey: cluster.canonical.key,
        suggestedName: cluster.canonical.suggestedName,
        suggestedSecao: first?.secao || "bebidas_alcoolicas",
        suggestedTipo: first?.tipoProduto || "Cerveja",
        suggestedMarca: first?.marca || "Diversos",
        suggestedVolume: cluster.canonical.volume || first?.descricao || "",
        variants,
        items: cluster.items,
        storesCount: uniqueStores.size,
        totalUnitsSold,
        averagePrice: avg,
        minPrice: validPrices.length > 0 ? roundCurrency2(Math.min(...validPrices)) : 0,
        maxPrice: validPrices.length > 0 ? roundCurrency2(Math.max(...validPrices)) : 0,
      };
    })
    .sort(
      (a, b) =>
        b.storesCount - a.storesCount ||
        b.totalUnitsSold - a.totalUnitsSold ||
        a.suggestedName.localeCompare(b.suggestedName, "pt-BR"),
    );
}
