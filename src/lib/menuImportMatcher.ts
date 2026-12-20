import { canonicalizeAdegaProductText } from "@/lib/adegaHomologosSanitizer";
import type {
  MenuImportVertical,
  MenuImportedItemKind,
  RawImportedMenuItem,
} from "@/lib/menuSpreadsheetParser";

export type ImportMatchStatus = "MATCH_PADRAO" | "NOVO_ITEM";

export interface DefaultCatalogCandidate {
  id: string;
  nome: string;
  tipo_item?: MenuImportedItemKind;
  categoria?: string | null;
  descricao?: string | null;
  volume?: string | null;
  preco_sugerido?: number | null;
}

export interface MatchedImportedMenuItem extends RawImportedMenuItem {
  uid: string;
  selected: boolean;
  status: ImportMatchStatus;
  matchedCatalogId: string | null;
  matchedCatalogName: string | null;
  matchScore: number;
}

const PIZZA_NOISE_WORDS = new Set([
  "pizza",
  "pizzas",
  "sabor",
  "sabores",
  "de",
  "da",
  "do",
  "das",
  "dos",
  "com",
  "e",
  "a",
  "o",
  "ao",
  "na",
  "no",
  "tradicional",
  "especial",
  "doce",
  "vegetariana",
  "borda",
  "recheada",
  "recheio",
]);

const AMBULANTE_NOISE_WORDS = new Set([
  "de",
  "da",
  "do",
  "das",
  "dos",
  "com",
  "e",
  "a",
  "o",
  "un",
  "und",
  "unidade",
  "gelada",
  "gelado",
  "natural",
  "porcao",
  "porcoes",
  "copo",
]);

function stripAccents(input: string): string {
  return String(input || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function normalizeUnitsLight(text: string): string {
  return text
    .replace(/\blongneck\b/g, "long neck")
    .replace(/\bln\b/g, "long neck")
    .replace(/\b(\d+)\s*000\s*ml\b/g, "$1l")
    .replace(/\b(\d+(?:[.,]\d+)?)\s*(?:litros?|l)\b/g, (_, n: string) => `${n.replace(",", ".")}l`)
    .replace(/\b(\d+)\s*ml\b/g, "$1ml")
    .replace(/\b(\d+)\s*(kg|g)\b/g, "$1$2");
}

export function normalizeMenuItemForMatching(
  rawName: string,
  vertical: MenuImportVertical,
  volume?: string | null,
): { key: string; tokens: string[] } {
  const combined =
    volume && !stripAccents(rawName).toLowerCase().includes(stripAccents(volume).toLowerCase())
      ? `${rawName} ${volume}`
      : rawName;

  if (vertical === "adegas") {
    const canon = canonicalizeAdegaProductText(combined);
    return {
      key: canon.key,
      tokens: canon.tokens.map((t) => t.toLowerCase()),
    };
  }

  const noise = vertical === "pizzas" ? PIZZA_NOISE_WORDS : AMBULANTE_NOISE_WORDS;
  const cleaned = normalizeUnitsLight(
    stripAccents(combined)
      .toLowerCase()
      .replace(/[.,;:/\\|()[\]{}\-_+]+/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
  );

  // Uniformização comum em cardápios de pizzaria: mussarela -> mucarela
  const uniform = cleaned
    .replace(/\bmussarela\b/g, "mucarela")
    .replace(/\bmozarela\b/g, "mucarela")
    .replace(/\bmozzarella\b/g, "mucarela")
    .replace(/\bcatupiri\b/g, "catupiry")
    .replace(/\bpeperoni\b/g, "pepperoni")
    .replace(/\bcalabreza\b/g, "calabresa")
    .replace(/\bmarguerita\b/g, "margherita")
    .replace(/\bportugueza\b/g, "portuguesa");

  const rawTokens = uniform.split(" ").filter(Boolean);
  const filtered = rawTokens.filter((t) => !noise.has(t));
  const tokens = Array.from(new Set(filtered.length > 0 ? filtered : rawTokens)).sort();
  return {
    key: tokens.join("_") || "item",
    tokens,
  };
}

function computeTokenSimilarity(aTokens: string[], bTokens: string[]): number {
  if (aTokens.length === 0 || bTokens.length === 0) return 0;
  const setA = new Set(aTokens);
  const setB = new Set(bTokens);
  let inter = 0;
  for (const t of setA) {
    if (setB.has(t)) inter++;
  }
  if (inter === 0) return 0;

  const union = setA.size + setB.size - inter;
  const jaccard = inter / union;
  const minSize = Math.min(setA.size, setB.size);
  const containment = inter / minSize;

  // Se um conjunto de tokens contém 100% do outro e tem pelo menos 1 token forte (sem conflito de volume)
  const volA = aTokens.find((t) => /^\d+(?:\.\d+)?(?:ml|l|kg|g)$/i.test(t));
  const volB = bTokens.find((t) => /^\d+(?:\.\d+)?(?:ml|l|kg|g)$/i.test(t));
  if (volA && volB && volA !== volB) {
    return jaccard * 0.4; // volumes diferentes (ex: 350ml vs 600ml) nunca dão match
  }

  return Math.max(jaccard, containment * 0.88);
}

function deduplicateImportedItems(
  items: RawImportedMenuItem[],
  vertical: MenuImportVertical,
): RawImportedMenuItem[] {
  const byKey = new Map<string, RawImportedMenuItem>();
  for (const item of items) {
    const norm = normalizeMenuItemForMatching(item.nome, vertical, item.volume);
    const dedupeKey = `${item.tipo_item}:${norm.key}`;
    const existing = byKey.get(dedupeKey);
    if (!existing) {
      byKey.set(dedupeKey, { ...item });
      continue;
    }
    // Mescla preservando preços/descrição mais completos e maior confiança
    byKey.set(dedupeKey, {
      ...existing,
      categoria: existing.categoria || item.categoria,
      descricao:
        item.descricao.length > existing.descricao.length ? item.descricao : existing.descricao,
      volume: existing.volume || item.volume,
      preco_unico: existing.preco_unico ?? item.preco_unico,
      preco_broto: existing.preco_broto ?? item.preco_broto,
      preco_media: existing.preco_media ?? item.preco_media,
      preco_grande: existing.preco_grande ?? item.preco_grande,
      preco_familia: existing.preco_familia ?? item.preco_familia,
      confianca: Math.max(existing.confianca, item.confianca),
    });
  }
  return Array.from(byKey.values());
}

/**
 * Cruza itens extraídos (Foto IA ou Planilha Excel/CSV) contra o Cardápio Padrão da vertical,
 * deduplicando repetidos e classificando cada item em MATCH_PADRAO ou NOVO_ITEM.
 */
export function matchImportedMenuItems(
  rawItems: RawImportedMenuItem[],
  defaultCatalog: DefaultCatalogCandidate[],
  vertical: MenuImportVertical,
): MatchedImportedMenuItem[] {
  const deduped = deduplicateImportedItems(rawItems, vertical);

  const indexedCatalog = defaultCatalog.map((c) => ({
    candidate: c,
    norm: normalizeMenuItemForMatching(c.nome, vertical, c.volume),
  }));

  const threshold = vertical === "adegas" ? 0.78 : 0.75;

  return deduped.map((item, idx) => {
    const itemNorm = normalizeMenuItemForMatching(item.nome, vertical, item.volume);
    let bestCandidate: DefaultCatalogCandidate | null = null;
    let bestScore = 0;

    for (const entry of indexedCatalog) {
      // Em Pizzas, respeita compatibilidade de tipo quando especificado no candidato
      if (
        vertical === "pizzas" &&
        entry.candidate.tipo_item &&
        entry.candidate.tipo_item !== item.tipo_item
      ) {
        continue;
      }

      if (entry.norm.key === itemNorm.key) {
        bestCandidate = entry.candidate;
        bestScore = 1;
        break;
      }

      const sim = computeTokenSimilarity(itemNorm.tokens, entry.norm.tokens);
      if (sim > bestScore) {
        bestScore = sim;
        bestCandidate = entry.candidate;
      }
    }

    const isMatch = Boolean(bestCandidate && bestScore >= threshold);
    const suggestedPrice =
      isMatch && bestCandidate?.preco_sugerido && Number(bestCandidate.preco_sugerido) > 0
        ? Number(bestCandidate.preco_sugerido)
        : null;

    // Se a foto/planilha não trouxe preço, herda o preço sugerido do item padrão
    const hasAnySizePrice =
      item.preco_broto !== null ||
      item.preco_media !== null ||
      item.preco_grande !== null ||
      item.preco_familia !== null;

    const resolvedPrecoGrande =
      vertical === "pizzas" && item.tipo_item === "sabor"
        ? item.preco_grande ?? (!hasAnySizePrice ? suggestedPrice : null)
        : item.preco_grande;

    const resolvedPrecoUnico =
      vertical === "pizzas" && item.tipo_item === "sabor"
        ? item.preco_unico
        : item.preco_unico ?? suggestedPrice;

    return {
      ...item,
      uid: `imp-${idx}-${itemNorm.key}`,
      selected: true,
      status: isMatch ? "MATCH_PADRAO" : "NOVO_ITEM",
      matchedCatalogId: isMatch && bestCandidate ? bestCandidate.id : null,
      matchedCatalogName: isMatch && bestCandidate ? bestCandidate.nome : null,
      matchScore: isMatch ? Math.round(bestScore * 100) / 100 : 0,
      categoria: item.categoria || (isMatch ? bestCandidate?.categoria || "" : ""),
      descricao: item.descricao || (isMatch ? bestCandidate?.descricao || "" : ""),
      volume: item.volume || (isMatch ? bestCandidate?.volume || "" : ""),
      preco_unico: resolvedPrecoUnico,
      preco_grande: resolvedPrecoGrande,
    };
  });
}
