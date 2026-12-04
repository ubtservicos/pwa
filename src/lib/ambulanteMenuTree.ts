import {
  CATEGORIAS_MACRO,
  isAmbulanteCategoryHidden,
  normalizeAmbulanteSlug,
} from "@/lib/ambulantesCatalog";

export type MenuSelectionType =
  | "categoria"
  | "grupo_unico"
  | "grupo_multiplo"
  | "item"
  | "opcao";

export type MenuPriceMode = "base" | "adicional";

export interface RawMenuTreeNode {
  id: string;
  prestador_id: string | null;
  parent_id: string | null;
  categoria_slug: string;
  nivel: 1 | 2 | 3 | 4 | number;
  slug: string;
  nome: string;
  subtitulo?: string | null;
  tipo_selecao: MenuSelectionType | string;
  preco_sugerido: number | string;
  ordem: number;
  obrigatorio?: boolean;
  modo_preco?: MenuPriceMode | string;
  ativo_padrao?: boolean;
}

export interface RawProviderMenuConfig {
  id?: string;
  prestador_id: string;
  node_id: string;
  nome_custom?: string | null;
  subtitulo_custom?: string | null;
  preco_venda?: number | string | null;
  ativo: boolean;
}

export interface ResolvedMenuNode {
  id: string;
  parentId: string | null;
  categoriaSlug: string;
  nivel: 1 | 2 | 3 | 4;
  slug: string;
  nome: string;
  subtitulo: string | null;
  emoji: string;
  tipoSelecao: MenuSelectionType;
  precoSugerido: number;
  precoVenda: number;
  ordem: number;
  obrigatorio: boolean;
  modoPreco: MenuPriceMode;
  isCustom: boolean;
  ownActive: boolean;
  effectiveActive: boolean;
  children: ResolvedMenuNode[];
}

export interface SelectedMenuOption {
  id: string;
  nome: string;
  precoVenda: number;
  modoPreco: MenuPriceMode;
  groupName?: string;
}

const DEFAULT_EMOJI_BY_SLUG: Record<string, string> = {
  acai: "🍧",
  bebidas: "🥤",
  churrasco: "🍢",
  "itens-de-praia": "⛱️",
  milho: "🌽",
  porcoes: "🍤",
  sobremesas: "🍰",
  sorvete: "🍦",
  sorvetes: "🍦",
  vestuario: "🩳",
};

const DEFAULT_SUBTITLE_BY_SLUG: Record<string, string> = Object.fromEntries(
  CATEGORIAS_MACRO.map((c) => [normalizeAmbulanteSlug(c.nome), c.desc]),
);

/**
 * Separa títulos que ainda tragam complemento entre parênteses — ex.:
 * "Itens de Praia (Cadeiras, Mesas, Guarda-sóis)" ->
 * { title: "Itens de Praia", subtitle: "Cadeiras, Mesas, Guarda-sóis" }.
 */
export function splitCategoryTitleAndSubtitle(
  rawTitle: string,
  explicitSubtitle?: string | null,
): { title: string; subtitle: string | null } {
  const trimmed = String(rawTitle || "").trim();
  const parenMatch = trimmed.match(/^(.+?)\s*\(([^)]+)\)\s*$/);

  let cleanTitle = trimmed;
  let extractedSubtitle: string | null = null;

  if (parenMatch) {
    cleanTitle = parenMatch[1].trim();
    extractedSubtitle = parenMatch[2].trim();
  }

  const slug = normalizeAmbulanteSlug(cleanTitle);
  const cleanExplicit = explicitSubtitle ? String(explicitSubtitle).trim() : "";

  if (slug === "itens-de-praia") {
    return {
      title: "Itens de Praia",
      subtitle: cleanExplicit || extractedSubtitle || "Cadeiras, Mesas, Guarda-sóis",
    };
  }

  return {
    title: cleanTitle || "Categoria",
    subtitle: cleanExplicit || extractedSubtitle || DEFAULT_SUBTITLE_BY_SLUG[slug] || null,
  };
}

export function getCategoryEmoji(slugOrName?: string | null): string {
  if (!slugOrName) return "🛍️";
  const norm = normalizeAmbulanteSlug(slugOrName);
  if (DEFAULT_EMOJI_BY_SLUG[norm]) return DEFAULT_EMOJI_BY_SLUG[norm];
  if (/itens-de-praia/.test(norm)) return "⛱️";
  if (/acai/.test(norm)) return "🍧";
  if (/bebida/.test(norm)) return "🥤";
  if (/churrasco/.test(norm)) return "🍢";
  if (/milho/.test(norm)) return "🌽";
  if (/porc/.test(norm)) return "🍤";
  if (/sobremesa/.test(norm)) return "🍰";
  if (/vestuario/.test(norm)) return "🩳";
  return "🛍️";
}

export function buildAmbulanteMenuTree(
  nodes: RawMenuTreeNode[],
  configs: RawProviderMenuConfig[],
  options?: {
    providerId?: string | null;
    onlyEffectiveActive?: boolean;
    includeHidden?: boolean;
  },
): ResolvedMenuNode[] {
  const providerId = options?.providerId ?? null;
  const onlyEffectiveActive = Boolean(options?.onlyEffectiveActive);
  const includeHidden = Boolean(options?.includeHidden);

  const visibleNodes = (nodes || []).filter((n) => {
    if (!includeHidden && (isAmbulanteCategoryHidden(n.categoria_slug) || isAmbulanteCategoryHidden(n.nome))) {
      return false;
    }
    if (n.prestador_id === null || n.prestador_id === undefined) return true;
    if (providerId) return n.prestador_id === providerId;
    return false;
  });

  const configByNodeId = new Map<string, RawProviderMenuConfig>();
  (configs || []).forEach((cfg) => {
    if (providerId && cfg.prestador_id !== providerId) return;
    configByNodeId.set(cfg.node_id, cfg);
  });

  const childrenByParent = new Map<string | null, RawMenuTreeNode[]>();
  visibleNodes.forEach((n) => {
    const key = n.parent_id || null;
    const list = childrenByParent.get(key) || [];
    list.push(n);
    childrenByParent.set(key, list);
  });

  const buildBranch = (
    parentId: string | null,
    parentEffectiveActive: boolean,
    parentModoPreco: MenuPriceMode = "adicional",
  ): ResolvedMenuNode[] => {
    const rawChildren = childrenByParent.get(parentId) || [];
    const resolved: ResolvedMenuNode[] = [];

    for (const raw of rawChildren) {
      const cfg = configByNodeId.get(raw.id);
      const nivel = (
        raw.nivel === 1 || raw.nivel === 2 || raw.nivel === 3 || raw.nivel === 4 ? raw.nivel : 2
      ) as 1 | 2 | 3 | 4;
      const mergedName = String((cfg?.nome_custom && cfg.nome_custom.trim()) || raw.nome || "").trim();
      const mergedSubtitleRaw =
        cfg?.subtitulo_custom !== undefined && cfg.subtitulo_custom !== null
          ? String(cfg.subtitulo_custom).trim() || null
          : raw.subtitulo
            ? String(raw.subtitulo).trim() || null
            : null;

      const { title, subtitle } =
        nivel === 1
          ? splitCategoryTitleAndSubtitle(mergedName, mergedSubtitleRaw)
          : { title: mergedName || "Item", subtitle: mergedSubtitleRaw };

      const ownActive = cfg ? Boolean(cfg.ativo) : raw.ativo_padrao !== false;
      const effectiveActive = parentEffectiveActive && ownActive;

      if (onlyEffectiveActive && !effectiveActive) {
        continue;
      }

      const precoSugerido = Math.max(0, Number(raw.preco_sugerido || 0) || 0);
      const precoVenda =
        cfg?.preco_venda !== undefined && cfg.preco_venda !== null
          ? Math.max(0, Number(cfg.preco_venda) || 0)
          : precoSugerido;

      const rawModo = String(raw.modo_preco || "").trim().toLowerCase();
      const modoPreco: MenuPriceMode =
        rawModo === "base" || rawModo === "adicional"
          ? (rawModo as MenuPriceMode)
          : nivel === 4
            ? parentModoPreco
            : nivel === 2
              ? "base"
              : "adicional";

      const children = buildBranch(raw.id, effectiveActive, modoPreco);

      resolved.push({
        id: raw.id,
        parentId: raw.parent_id || null,
        categoriaSlug: normalizeAmbulanteSlug(raw.categoria_slug || title),
        nivel,
        slug: raw.slug || normalizeAmbulanteSlug(title),
        nome: title,
        subtitulo: subtitle,
        emoji: nivel === 1 ? getCategoryEmoji(raw.categoria_slug || title) : "🛍️",
        tipoSelecao: (raw.tipo_selecao || "item") as MenuSelectionType,
        precoSugerido,
        precoVenda,
        ordem: Number(raw.ordem || 0),
        obrigatorio: Boolean(raw.obrigatorio),
        modoPreco,
        isCustom: Boolean(raw.prestador_id),
        ownActive,
        effectiveActive,
        children,
      });
    }

    resolved.sort((a, b) => {
      if (a.nivel === 1 && b.nivel === 1) {
        return a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" });
      }
      if (a.ordem !== b.ordem) return a.ordem - b.ordem;
      return a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" });
    });

    return resolved;
  };

  return buildBranch(null, true);
}

/**
 * Separa os filhos de um Item (nível 2) em Grupos de Opções (nível 3 com filhos nível 4)
 * e Opções diretas (compatibilidade com opções vinculadas diretamente ao Item).
 */
export function getItemOptionGroups(item: ResolvedMenuNode): {
  groups: ResolvedMenuNode[];
  directOptions: ResolvedMenuNode[];
} {
  const groups = item.children.filter(
    (ch) => ch.tipoSelecao === "grupo_unico" || ch.tipoSelecao === "grupo_multiplo",
  );
  const directOptions = item.children.filter(
    (ch) => ch.tipoSelecao !== "grupo_unico" && ch.tipoSelecao !== "grupo_multiplo",
  );
  return { groups, directOptions };
}

/**
 * Motor puro de cálculo de preço para itens configurados:
 * - Opções com `modoPreco === 'base'` definem o preço base (ex.: Tamanho do Açaí, Marca da Cerveja, Destilado do Copão);
 * - Opções com `modoPreco === 'adicional'` somam `+ R$` ao preço base (ex.: Adicionais, Gelo de Sabor, Energético);
 * - Se não houver opção base com preço > 0, usa `itemBasePrice`.
 */
export function calculateConfiguredItemPrice(
  itemBasePrice: number,
  selectedOptions: SelectedMenuOption[],
): number {
  const safeBase = Math.max(0, Number(itemBasePrice || 0) || 0);
  const baseOptions = (selectedOptions || []).filter((o) => o.modoPreco === "base");
  const additionalOptions = (selectedOptions || []).filter((o) => o.modoPreco !== "base");

  const baseSum = baseOptions.reduce(
    (acc, o) => acc + Math.max(0, Number(o.precoVenda || 0) || 0),
    0,
  );
  const resolvedBase = baseOptions.length > 0 && baseSum > 0 ? baseSum : safeBase;

  const additionalSum = additionalOptions.reduce(
    (acc, o) => acc + Math.max(0, Number(o.precoVenda || 0) || 0),
    0,
  );

  return Number((resolvedBase + additionalSum).toFixed(2));
}

export function formatConfiguredItemLabel(
  itemName: string,
  selectedOptions: SelectedMenuOption[],
): string {
  const cleanName = String(itemName || "Item").trim();
  const names = (selectedOptions || [])
    .map((o) => String(o.nome || "").trim())
    .filter(Boolean);
  if (names.length === 0) return cleanName;
  return `${cleanName} — ${names.join(" · ")}`;
}

export function formatHierarchicalOrderItemLabel(
  baseName: string,
  singleChoice?: string | null,
  multiChoices?: string[],
): string {
  const parts: string[] = [baseName.trim()];
  if (singleChoice && singleChoice.trim()) {
    parts.push(singleChoice.trim());
  }
  const cleanMulti = (multiChoices || []).map((s) => s.trim()).filter(Boolean);
  const head = parts.join(" · ");
  if (cleanMulti.length > 0) {
    return `${head} (+ ${cleanMulti.join(", ")})`;
  }
  return head;
}
