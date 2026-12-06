export type DiaristaFaixaImovel =
  | "kitnet"
  | "ate_1_quarto"
  | "ate_2_quartos"
  | "ate_3_quartos"
  | "mais_de_3_quartos";

export type DiaristaTipoLimpeza = "padrao" | "pesada";

export interface DiaristaFaixaMeta {
  key: DiaristaFaixaImovel;
  titulo: string;
  legendaArea: string;
  duracaoRef: string;
  defaultQuartos: number;
  estimatedM2: number;
  suggestedBasePrice: number;
}

export const DIARISTA_FAIXAS_IMOVEL: DiaristaFaixaMeta[] = [
  {
    key: "kitnet",
    titulo: "Kitnet / Studio",
    legendaArea: "Aprox. 25 m² a 40 m²",
    duracaoRef: "~3h a 4h",
    defaultQuartos: 0,
    estimatedM2: 35,
    suggestedBasePrice: 140,
  },
  {
    key: "ate_1_quarto",
    titulo: "Até 1 quarto",
    legendaArea: "Aprox. 40 m² a 55 m²",
    duracaoRef: "~4h",
    defaultQuartos: 1,
    estimatedM2: 50,
    suggestedBasePrice: 170,
  },
  {
    key: "ate_2_quartos",
    titulo: "Até 2 quartos",
    legendaArea: "Aprox. 55 m² a 80 m²",
    duracaoRef: "~6h",
    defaultQuartos: 2,
    estimatedM2: 70,
    suggestedBasePrice: 220,
  },
  {
    key: "ate_3_quartos",
    titulo: "Até 3 quartos",
    legendaArea: "Aprox. 80 m² a 120 m²",
    duracaoRef: "~8h",
    defaultQuartos: 3,
    estimatedM2: 100,
    suggestedBasePrice: 290,
  },
  {
    key: "mais_de_3_quartos",
    titulo: "Mais de 3 quartos",
    legendaArea: "Acima de 120 m² (~155 m² estimados)",
    duracaoRef: "~8h+",
    defaultQuartos: 4,
    estimatedM2: 155,
    suggestedBasePrice: 290,
  },
];

export const DEFAULT_DIARISTA_PRICING: Required<DiaristaPricingConfig> = {
  valorKitnet: 140,
  valorAte1Quarto: 170,
  valorAte2Quartos: 220,
  valorAte3Quartos: 290,
  valorQuartoExtra: 55,
  valorBanheiroExtra: 20,
  adicionalLimpezaPesadaPct: 35,
  taxaLevarProdutos: 30,
};

export const DIARISTA_HONESTY_ALERT_TEXT =
  "Seja honesto: informe a área e o número de quartos do imóvel de forma responsável. Isso garante um valor justo, o tempo adequado de trabalho e respeito à profissional. Caso o imóvel seja maior do que o declarado, o serviço poderá ser reajustado ou recusado no local.";

export const DIARISTA_HONESTY_CHECKBOX_LABEL =
  "Declaro que informei o tamanho real do imóvel de forma responsável";

export interface DiaristaPricingConfig {
  valorKitnet?: number | null;
  valorAte1Quarto?: number | null;
  valorAte2Quartos?: number | null;
  valorAte3Quartos?: number | null;
  valorQuartoExtra?: number | null;
  valorBanheiroExtra?: number | null;
  adicionalLimpezaPesadaPct?: number | null;
  taxaLevarProdutos?: number | null;
}

export interface DiaristaEstimateInput {
  faixaImovel: DiaristaFaixaImovel;
  qtdQuartos?: number;
  qtdBanheiros: number;
  tipoLimpeza: DiaristaTipoLimpeza;
  forneceProdutos: boolean;
  pricing?: DiaristaPricingConfig;
}

export interface DiaristaEstimateResult {
  faixaImovel: DiaristaFaixaImovel;
  faixaTitulo: string;
  qtdQuartos: number;
  qtdBanheiros: number;
  tipoLimpeza: DiaristaTipoLimpeza;
  forneceProdutos: boolean;
  valorBaseFaixa: number;
  adicionalQuartosExtras: number;
  adicionalBanheiros: number;
  adicionalLimpezaPesada: number;
  taxaProdutos: number;
  valorBaseSemProdutos: number;
  areaEstimadaLabel: string;
  areaEstimadaM2: number;
  horasEstimadas: string;
  subtotal: number;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function posOrDefault(val: number | null | undefined, fallback: number): number {
  const num = Number(val);
  return Number.isFinite(num) && num > 0 ? num : fallback;
}

function nonNegOrDefault(val: number | null | undefined, fallback: number): number {
  const num = Number(val);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
}

export function resolveDiaristaPricingFromProfile(profile?: Record<string, any> | null): Required<DiaristaPricingConfig> {
  if (!profile) return { ...DEFAULT_DIARISTA_PRICING };
  const legacyM2 = Number(profile.valor_por_m2 || 0);
  const legacyMin = Number(profile.valor_minimo || 0);

  const fallbackKitnet =
    legacyMin > 0
      ? legacyMin
      : legacyM2 > 0
        ? Math.max(120, round2(legacyM2 * 35))
        : DEFAULT_DIARISTA_PRICING.valorKitnet;

  return {
    valorKitnet: posOrDefault(profile.valor_kitnet ?? profile.valorKitnet, fallbackKitnet),
    valorAte1Quarto: posOrDefault(
      profile.valor_ate_1_quarto ?? profile.valorAte1Quarto,
      legacyM2 > 0 ? Math.max(fallbackKitnet, round2(legacyM2 * 50)) : DEFAULT_DIARISTA_PRICING.valorAte1Quarto,
    ),
    valorAte2Quartos: posOrDefault(
      profile.valor_ate_2_quartos ?? profile.valorAte2Quartos,
      legacyM2 > 0 ? Math.max(fallbackKitnet, round2(legacyM2 * 70)) : DEFAULT_DIARISTA_PRICING.valorAte2Quartos,
    ),
    valorAte3Quartos: posOrDefault(
      profile.valor_ate_3_quartos ?? profile.valorAte3Quartos,
      legacyM2 > 0 ? Math.max(fallbackKitnet, round2(legacyM2 * 100)) : DEFAULT_DIARISTA_PRICING.valorAte3Quartos,
    ),
    valorQuartoExtra: nonNegOrDefault(
      profile.valor_quarto_extra ?? profile.valorQuartoExtra,
      DEFAULT_DIARISTA_PRICING.valorQuartoExtra,
    ),
    valorBanheiroExtra: nonNegOrDefault(
      profile.valor_banheiro_extra ?? profile.valorBanheiroExtra,
      DEFAULT_DIARISTA_PRICING.valorBanheiroExtra,
    ),
    adicionalLimpezaPesadaPct: nonNegOrDefault(
      profile.adicional_limpeza_pesada_pct ?? profile.adicionalLimpezaPesadaPct,
      DEFAULT_DIARISTA_PRICING.adicionalLimpezaPesadaPct,
    ),
    taxaLevarProdutos: nonNegOrDefault(
      profile.taxa_levar_produtos ?? profile.taxaLevarProdutos,
      DEFAULT_DIARISTA_PRICING.taxaLevarProdutos,
    ),
  };
}

export function getAreaEstimadaLabel(faixa: DiaristaFaixaImovel, qtdQuartos?: number): string {
  if (faixa === "mais_de_3_quartos") {
    const rooms = Math.max(4, Math.min(20, Math.round(Number(qtdQuartos) || 4)));
    const estM2 = 120 + (rooms - 3) * 35;
    return `Acima de 120 m² (~${estM2} m² estimados)`;
  }
  const meta = DIARISTA_FAIXAS_IMOVEL.find((f) => f.key === faixa);
  return meta ? meta.legendaArea : "Aprox. 55 m² a 80 m²";
}

export function getFaixaTitulo(faixa?: string | null): string {
  const meta = DIARISTA_FAIXAS_IMOVEL.find((f) => f.key === faixa);
  return meta ? meta.titulo : "Imóvel padrão";
}

export function getTipoLimpezaLabel(tipo?: string | null): string {
  return tipo === "pesada"
    ? "Pesada (Pós-temporada / Detalhada)"
    : "Padrão (Manutenção)";
}

export function calculateDiaristaEstimate(input: DiaristaEstimateInput): DiaristaEstimateResult {
  const pricing = {
    valorKitnet: posOrDefault(input.pricing?.valorKitnet, DEFAULT_DIARISTA_PRICING.valorKitnet),
    valorAte1Quarto: posOrDefault(input.pricing?.valorAte1Quarto, DEFAULT_DIARISTA_PRICING.valorAte1Quarto),
    valorAte2Quartos: posOrDefault(input.pricing?.valorAte2Quartos, DEFAULT_DIARISTA_PRICING.valorAte2Quartos),
    valorAte3Quartos: posOrDefault(input.pricing?.valorAte3Quartos, DEFAULT_DIARISTA_PRICING.valorAte3Quartos),
    valorQuartoExtra: nonNegOrDefault(input.pricing?.valorQuartoExtra, DEFAULT_DIARISTA_PRICING.valorQuartoExtra),
    valorBanheiroExtra: nonNegOrDefault(input.pricing?.valorBanheiroExtra, DEFAULT_DIARISTA_PRICING.valorBanheiroExtra),
    adicionalLimpezaPesadaPct: nonNegOrDefault(
      input.pricing?.adicionalLimpezaPesadaPct,
      DEFAULT_DIARISTA_PRICING.adicionalLimpezaPesadaPct,
    ),
    taxaLevarProdutos: nonNegOrDefault(input.pricing?.taxaLevarProdutos, DEFAULT_DIARISTA_PRICING.taxaLevarProdutos),
  };

  const meta =
    DIARISTA_FAIXAS_IMOVEL.find((f) => f.key === input.faixaImovel) || DIARISTA_FAIXAS_IMOVEL[2];

  const qtdQuartos =
    input.faixaImovel === "mais_de_3_quartos"
      ? Math.max(4, Math.min(20, Math.round(Number(input.qtdQuartos) || 4)))
      : meta.defaultQuartos;

  const qtdBanheiros = Math.max(1, Math.min(15, Math.round(Number(input.qtdBanheiros) || 1)));

  let valorBaseFaixa = pricing.valorAte2Quartos;
  if (input.faixaImovel === "kitnet") valorBaseFaixa = pricing.valorKitnet;
  else if (input.faixaImovel === "ate_1_quarto") valorBaseFaixa = pricing.valorAte1Quarto;
  else if (input.faixaImovel === "ate_2_quartos") valorBaseFaixa = pricing.valorAte2Quartos;
  else if (input.faixaImovel === "ate_3_quartos" || input.faixaImovel === "mais_de_3_quartos") {
    valorBaseFaixa = pricing.valorAte3Quartos;
  }

  const quartosExtras = input.faixaImovel === "mais_de_3_quartos" ? Math.max(1, qtdQuartos - 3) : 0;
  const adicionalQuartosExtras = round2(quartosExtras * pricing.valorQuartoExtra);

  const banheirosExtras = Math.max(0, qtdBanheiros - 1);
  const adicionalBanheiros = round2(banheirosExtras * pricing.valorBanheiroExtra);

  const baseComComodos = round2(valorBaseFaixa + adicionalQuartosExtras + adicionalBanheiros);
  const adicionalLimpezaPesada =
    input.tipoLimpeza === "pesada"
      ? round2(baseComComodos * (pricing.adicionalLimpezaPesadaPct / 100))
      : 0;

  const valorBaseSemProdutos = round2(baseComComodos + adicionalLimpezaPesada);
  const taxaProdutos = input.forneceProdutos ? 0 : round2(pricing.taxaLevarProdutos);
  const subtotal = round2(valorBaseSemProdutos + taxaProdutos);

  const areaEstimadaLabel = getAreaEstimadaLabel(input.faixaImovel, qtdQuartos);
  const areaEstimadaM2 =
    input.faixaImovel === "mais_de_3_quartos"
      ? 120 + (qtdQuartos - 3) * 35
      : meta.estimatedM2;

  const horasEstimadas =
    input.faixaImovel === "mais_de_3_quartos"
      ? `~${8 + quartosExtras}h${input.tipoLimpeza === "pesada" ? " (pesada)" : ""}`
      : input.tipoLimpeza === "pesada"
        ? `${meta.duracaoRef} (+pesada)`
        : meta.duracaoRef;

  return {
    faixaImovel: input.faixaImovel,
    faixaTitulo: meta.titulo,
    qtdQuartos,
    qtdBanheiros,
    tipoLimpeza: input.tipoLimpeza,
    forneceProdutos: input.forneceProdutos,
    valorBaseFaixa: round2(valorBaseFaixa),
    adicionalQuartosExtras,
    adicionalBanheiros,
    adicionalLimpezaPesada,
    taxaProdutos,
    valorBaseSemProdutos,
    areaEstimadaLabel,
    areaEstimadaM2,
    horasEstimadas,
    subtotal,
  };
}

export function formatBrlDiarista(value: number): string {
  return `R$ ${Number(value || 0).toFixed(2).replace(".", ",")}`;
}
