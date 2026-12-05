export type AdegaSecaoKey =
  | "bebidas_alcoolicas"
  | "bebidas_nao_alcoolicas"
  | "cigarros_tabacaria"
  | "snacks_doces"
  | "gelos_churrasco";

export interface AdegaSecaoMeta {
  key: AdegaSecaoKey;
  label: string;
  shortLabel: string;
  proibidoMenoresDefault: boolean;
}

export const ADEGA_SECOES: readonly AdegaSecaoMeta[] = [
  {
    key: "bebidas_alcoolicas",
    label: "Bebidas Alcoólicas",
    shortLabel: "Alcoólicas",
    proibidoMenoresDefault: true,
  },
  {
    key: "bebidas_nao_alcoolicas",
    label: "Bebidas Não Alcoólicas",
    shortLabel: "Não Alcoólicas",
    proibidoMenoresDefault: false,
  },
  {
    key: "cigarros_tabacaria",
    label: "Cigarros & Tabacaria",
    shortLabel: "Tabacaria",
    proibidoMenoresDefault: true,
  },
  {
    key: "snacks_doces",
    label: "Snacks & Doces",
    shortLabel: "Snacks & Doces",
    proibidoMenoresDefault: false,
  },
  {
    key: "gelos_churrasco",
    label: "Gelos & Churrasco",
    shortLabel: "Gelos & Churrasco",
    proibidoMenoresDefault: false,
  },
];

export const ADEGA_SECAO_LABELS: Record<AdegaSecaoKey, string> = {
  bebidas_alcoolicas: "Bebidas Alcoólicas",
  bebidas_nao_alcoolicas: "Bebidas Não Alcoólicas",
  cigarros_tabacaria: "Cigarros & Tabacaria",
  snacks_doces: "Snacks & Doces",
  gelos_churrasco: "Gelos & Churrasco",
};

export interface AdegaCatalogItem {
  id: string;
  prestador_id?: string | null;
  secao: AdegaSecaoKey;
  tipo_produto: string;
  marca: string;
  nome: string;
  descricao?: string | null;
  preco_sugerido: number;
  proibido_menores: boolean;
  ativo_padrao: boolean;
  ordem: number;
  media_preco_prestadores?: number | null;
  total_prestadores_ativos?: number;
}

export interface AdegaCardapioConfigRow {
  id?: string;
  prestador_id: string;
  item_id: string;
  nome_custom?: string | null;
  marca_custom?: string | null;
  descricao_custom?: string | null;
  preco_venda: number;
  ativo: boolean;
  em_estoque: boolean;
}

export interface ResolvedAdegaProviderItem {
  item: AdegaCatalogItem;
  isCustomOwn: boolean;
  effectiveNome: string;
  effectiveMarca: string;
  effectiveDescricao: string;
  effectivePreco: number;
  effectiveAtivo: boolean;
  effectiveEmEstoque: boolean;
  hasOverride: boolean;
}

export function formatBrl(val?: number | null): string {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return "—";
  return `R$ ${Number(val).toFixed(2).replace(".", ",")}`;
}

export function mergeAdegaProviderMenu(
  catalogItems: AdegaCatalogItem[],
  configs: AdegaCardapioConfigRow[],
): ResolvedAdegaProviderItem[] {
  const cfgByItem = new Map<string, AdegaCardapioConfigRow>();
  for (const cfg of configs) {
    cfgByItem.set(cfg.item_id, cfg);
  }

  return catalogItems.map((item) => {
    const cfg = cfgByItem.get(item.id);
    return {
      item,
      isCustomOwn: Boolean(item.prestador_id),
      effectiveNome: (cfg?.nome_custom && cfg.nome_custom.trim()) || item.nome,
      effectiveMarca: (cfg?.marca_custom && cfg.marca_custom.trim()) || item.marca,
      effectiveDescricao:
        cfg?.descricao_custom !== undefined && cfg?.descricao_custom !== null
          ? cfg.descricao_custom
          : item.descricao || "",
      effectivePreco: cfg ? Number(cfg.preco_venda) : Number(item.preco_sugerido || 0),
      effectiveAtivo: cfg ? Boolean(cfg.ativo) : Boolean(item.ativo_padrao),
      effectiveEmEstoque: cfg ? Boolean(cfg.em_estoque) : true,
      hasOverride: Boolean(cfg),
    };
  });
}
