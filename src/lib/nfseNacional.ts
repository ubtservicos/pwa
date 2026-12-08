/**
 * NFS-e Padrão Nacional (v1.00) — Regras Fiscais Puras (v1.37.0 · Homologação / Produção Restrita)
 *
 * INVARIANTES:
 * - Travado estritamente em ambiente 'homologacao' (tpAmb = 2 · sefin.producaorestrita.nfse.gov.br).
 * - Base de cálculo EXCLUSIVAMENTE a taxa de intermediação UBT (frete retido NUNCA soma na base).
 * - Categorias isentas (ex.: arte_cultura / 0%) retornam skipped_exempt sem disparar emissão.
 * - Zero manipulação ou armazenamento de chave privada / .pfx no frontend.
 */

export const NFSE_LOCKED_AMBIENTE = "homologacao" as const;
export const NFSE_TP_AMB_HOMOLOGACAO = 2 as const;
export const NFSE_SEFIN_HOMOLOGACAO_URL =
  "https://sefin.producaorestrita.nfse.gov.br/SefinNacional";
export const NFSE_ADN_HOMOLOGACAO_URL =
  "https://adn.producaorestrita.nfse.gov.br";

export const NFSE_DEFAULT_CONFIG = {
  ambiente: "homologacao" as const,
  emitente_cnpj: "68394558000132",
  emitente_razao_social: "UBT PLATAFORMA DIGITAL LTDA",
  emitente_inscricao_municipal: null as string | null,
  emitente_codigo_municipio_ibge: "3555406",
  emitente_uf: "SP",
  cnae_intermediacao: "7490104",
  codigo_tributacao_nacional: "100202",
  codigo_nbs: "102010000",
  descricao_padrao:
    "Taxa de intermediação e agenciamento digital de serviços e pedidos realizada através da plataforma UBT Serviços, nos termos do CNAE 74.90-1-04.",
  aliquota_simples_nacional: 15.5,
  taxa_intermediacao_padrao_pct: 10.0,
  categorias_isentas: ["arte_cultura"] as string[],
  serie_dps: "900",
  ultimo_numero_dps: 0,
};

export type CertAlertLevel =
  | "ok"
  | "warning_30d"
  | "warning_15d"
  | "critical_7d"
  | "expired";

export interface CertExpiryStatus {
  daysRemaining: number;
  alertLevel: CertAlertLevel;
  label: string;
}

export interface CalculateNfseBaseInput {
  categoria: string;
  categoriasIsentas?: string[];
  valorTransacaoBruta?: number;
  valorFreteRetido?: number;
  taxaIntermediacaoPct: number;
  valorServicoNfseOverride?: number | null;
}

export interface CalculateNfseBaseResult {
  exempt: boolean;
  reason?: "skipped_exempt";
  categoriaNormalizada: string;
  valorTransacaoBruta: number;
  valorFreteRetido: number;
  taxaIntermediacaoPct: number;
  valorServicoNfse: number;
}

export interface BuildDpsIdInput {
  codigoMunicipioIbge: string;
  cnpjEmitente: string;
  serieDps: string | number;
  numeroDps: number | string;
  tipoInscricao?: "1" | "2";
}

export interface BuildDpsXmlInput {
  ambiente: string;
  dpsId?: string;
  emitenteCnpj: string;
  emitenteInscricaoMunicipal?: string | null;
  codigoMunicipioIbge: string;
  serieDps: string | number;
  numeroDps: number | string;
  tomadorTipo: "cpf" | "cnpj";
  tomadorDocumento: string;
  tomadorNome: string;
  tomadorEmail?: string | null;
  codigoTributacaoNacional: string;
  codigoNbs: string;
  descricaoServico: string;
  valorServicoNfse: number;
  aliquotaSimplesNacional: number;
  dataEmissao?: Date;
}

export function onlyDigits(value: string | number | null | undefined): string {
  return String(value ?? "").replace(/\D/g, "");
}

export function round2(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export function escapeXml(raw: string): string {
  return String(raw)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Trava dura de ambiente na v1.37.0: recusa qualquer valor diferente de 'homologacao'.
 */
export function assertHomologacaoAmbiente(
  configAmbiente?: string | null,
  envAmbiente?: string | null,
): void {
  const cfg = String(configAmbiente ?? "homologacao").trim().toLowerCase();
  const env = String(envAmbiente ?? "homologacao").trim().toLowerCase();
  if (cfg !== NFSE_LOCKED_AMBIENTE || env !== NFSE_LOCKED_AMBIENTE) {
    throw new Error(
      `production_locked_in_v1370: Ambiente travado em '${NFSE_LOCKED_AMBIENTE}' (tpAmb=2). Recebido config='${cfg}', env='${env}'.`,
    );
  }
}

/**
 * Regra de base de cálculo blindada:
 * - arte_cultura (ou qualquer categoria em categoriasIsentas) -> skipped_exempt
 * - taxa <= 0 ou valorServicoNfse <= 0 -> skipped_exempt
 * - valorFreteRetido é apenas informativo e NUNCA entra na base de cálculo da NFS-e.
 */
export function calculateNfseBase(
  input: CalculateNfseBaseInput,
): CalculateNfseBaseResult {
  const categoriaNormalizada = String(input.categoria || "")
    .trim()
    .toLowerCase()
    .replace(/-/g, "_");

  const isentas = new Set(
    (input.categoriasIsentas && input.categoriasIsentas.length > 0
      ? input.categoriasIsentas
      : ["arte_cultura"]
    ).map((c) => String(c).trim().toLowerCase().replace(/-/g, "_")),
  );
  isentas.add("arte_cultura");

  const valorTransacaoBruta = Math.max(0, round2(Number(input.valorTransacaoBruta ?? 0)));
  const valorFreteRetido = Math.max(0, round2(Number(input.valorFreteRetido ?? 0)));
  const taxaIntermediacaoPct = Math.max(0, round2(Number(input.taxaIntermediacaoPct ?? 0)));

  if (isentas.has(categoriaNormalizada) || taxaIntermediacaoPct <= 0) {
    return {
      exempt: true,
      reason: "skipped_exempt",
      categoriaNormalizada,
      valorTransacaoBruta,
      valorFreteRetido,
      taxaIntermediacaoPct: 0,
      valorServicoNfse: 0,
    };
  }

  // Valor da taxa UBT exclusivamente (frete retido NUNCA é somado à base!)
  const hasExplicitOverride =
    input.valorServicoNfseOverride !== undefined &&
    input.valorServicoNfseOverride !== null &&
    Number.isFinite(Number(input.valorServicoNfseOverride));

  const valorServicoNfse = hasExplicitOverride
    ? round2(Number(input.valorServicoNfseOverride))
    : round2((valorTransacaoBruta * taxaIntermediacaoPct) / 100);

  if (!Number.isFinite(valorServicoNfse) || valorServicoNfse <= 0) {
    return {
      exempt: true,
      reason: "skipped_exempt",
      categoriaNormalizada,
      valorTransacaoBruta,
      valorFreteRetido,
      taxaIntermediacaoPct,
      valorServicoNfse: 0,
    };
  }

  return {
    exempt: false,
    categoriaNormalizada,
    valorTransacaoBruta,
    valorFreteRetido,
    taxaIntermediacaoPct,
    valorServicoNfse,
  };
}

/**
 * Monta o ID oficial de 45 caracteres da DPS no Padrão Nacional NFS-e:
 * "DPS" (3) + cLocEmi (7) + tpInsc (1: 2=CNPJ) + nInsc (14) + serie (5) + nDPS (15) = 45 chars.
 */
export function buildDpsId(input: BuildDpsIdInput): string {
  const cLocEmi = onlyDigits(input.codigoMunicipioIbge).padStart(7, "0").slice(-7);
  const tpInsc = input.tipoInscricao === "1" ? "1" : "2";
  const cnpj = onlyDigits(input.cnpjEmitente).padStart(14, "0").slice(-14);
  const serie = onlyDigits(input.serieDps).padStart(5, "0").slice(-5);
  const nDps = onlyDigits(input.numeroDps).padStart(15, "0").slice(-15);

  const dpsId = `DPS${cLocEmi}${tpInsc}${cnpj}${serie}${nDps}`;
  if (dpsId.length !== 45 || !/^DPS\d{42}$/.test(dpsId)) {
    throw new Error(`invalid_dps_id: DPS ID inválido (${dpsId.length} chars): ${dpsId}`);
  }
  return dpsId;
}

/**
 * Formata Date para ISO com fuso de Brasília (-03:00) exigido pela SEFIN Nacional (sem milissegundos).
 */
export function formatSefinDateTimeBr(date: Date = new Date()): {
  dhEmi: string;
  dCompet: string;
} {
  const brMs = date.getTime() - 3 * 60 * 60 * 1000;
  const br = new Date(brMs);
  const yyyy = br.getUTCFullYear();
  const mm = String(br.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(br.getUTCDate()).padStart(2, "0");
  const hh = String(br.getUTCHours()).padStart(2, "0");
  const mi = String(br.getUTCMinutes()).padStart(2, "0");
  const ss = String(br.getUTCSeconds()).padStart(2, "0");
  return {
    dhEmi: `${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}-03:00`,
    dCompet: `${yyyy}-${mm}-${dd}`,
  };
}

/**
 * Monta XML oficial da DPS (Padrão Nacional NFS-e v1.00) travado em Produção Restrita (tpAmb = 2).
 */
export function buildDpsXml(input: BuildDpsXmlInput): {
  dpsId: string;
  xml: string;
  infDpsXml: string;
} {
  assertHomologacaoAmbiente(input.ambiente, "homologacao");

  const cnpjEmit = onlyDigits(input.emitenteCnpj);
  if (cnpjEmit.length !== 14) {
    throw new Error("invalid_emitente_cnpj: CNPJ emitente deve conter 14 dígitos.");
  }

  const cLocEmi = onlyDigits(input.codigoMunicipioIbge).padStart(7, "0").slice(-7);
  const serieClean = String(parseInt(onlyDigits(input.serieDps) || "900", 10));
  const numeroClean = String(parseInt(onlyDigits(input.numeroDps) || "1", 10));
  const dpsId =
    input.dpsId ||
    buildDpsId({
      codigoMunicipioIbge: cLocEmi,
      cnpjEmitente: cnpjEmit,
      serieDps: serieClean,
      numeroDps: numeroClean,
    });

  const tomDoc = onlyDigits(input.tomadorDocumento);
  if (input.tomadorTipo === "cpf" && tomDoc.length !== 11) {
    throw new Error("invalid_tomador_cpf: CPF do tomador deve conter 11 dígitos.");
  }
  if (input.tomadorTipo === "cnpj" && tomDoc.length !== 14) {
    throw new Error("invalid_tomador_cnpj: CNPJ do tomador deve conter 14 dígitos.");
  }

  const vServ = round2(input.valorServicoNfse);
  if (!Number.isFinite(vServ) || vServ <= 0) {
    throw new Error("invalid_valor_servico: Valor do serviço da NFS-e deve ser maior que zero.");
  }

  const cTribNac = onlyDigits(input.codigoTributacaoNacional).padStart(6, "0").slice(-6);
  const cNBS = onlyDigits(input.codigoNbs).padStart(9, "0").slice(-9);
  const aliquotaSn = Math.max(0, round2(Number(input.aliquotaSimplesNacional ?? 15.5)));

  const { dhEmi, dCompet } = formatSefinDateTimeBr(input.dataEmissao ?? new Date());
  const imTag = input.emitenteInscricaoMunicipal
    ? `<IM>${escapeXml(String(input.emitenteInscricaoMunicipal).trim())}</IM>`
    : "";
  const tomDocTag =
    input.tomadorTipo === "cnpj"
      ? `<CNPJ>${tomDoc}</CNPJ>`
      : `<CPF>${tomDoc}</CPF>`;
  const tomEmailTag = input.tomadorEmail
    ? `<email>${escapeXml(String(input.tomadorEmail).trim())}</email>`
    : "";
  const xNome = escapeXml(String(input.tomadorNome || "Tomador UBT").trim().slice(0, 150));
  const xDescServ = escapeXml(String(input.descricaoServico || "").trim().slice(0, 2000));

  const infDpsInner =
    `<tpAmb>${NFSE_TP_AMB_HOMOLOGACAO}</tpAmb>` +
    `<dhEmi>${dhEmi}</dhEmi>` +
    `<verAplic>UBT_NFSE_1.37.0</verAplic>` +
    `<serie>${serieClean}</serie>` +
    `<nDPS>${numeroClean}</nDPS>` +
    `<dCompet>${dCompet}</dCompet>` +
    `<tpEmit>1</tpEmit>` +
    `<cLocEmi>${cLocEmi}</cLocEmi>` +
    `<prest>` +
    `<CNPJ>${cnpjEmit}</CNPJ>` +
    imTag +
    `<regTrib><opSimpNac>3</opSimpNac><regEspTrib>0</regEspTrib></regTrib>` +
    `</prest>` +
    `<toma>` +
    tomDocTag +
    `<xNome>${xNome}</xNome>` +
    tomEmailTag +
    `</toma>` +
    `<serv>` +
    `<locPrest><cLocPrestacao>${cLocEmi}</cLocPrestacao></locPrest>` +
    `<cServ>` +
    `<cTribNac>${cTribNac}</cTribNac>` +
    `<xDescServ>${xDescServ}</xDescServ>` +
    `<cNBS>${cNBS}</cNBS>` +
    `</cServ>` +
    `</serv>` +
    `<valores>` +
    `<vServPrest><vServ>${vServ.toFixed(2)}</vServ></vServPrest>` +
    `<trib>` +
    `<tribMun><tribISSQN>1</tribISSQN><tpRetISSQN>1</tpRetISSQN></tribMun>` +
    `<totTrib><pTotTribSN>${aliquotaSn.toFixed(2)}</pTotTribSN></totTrib>` +
    `</trib>` +
    `</valores>`;

  const infDpsXml = `<infDPS Id="${dpsId}">${infDpsInner}</infDPS>`;
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.00">${infDpsXml}</DPS>`;

  return { dpsId, xml, infDpsXml };
}

/**
 * Classifica o vencimento do Certificado Digital A1 para alertas automáticos de 30 / 15 / 7 dias.
 */
export function classifyCertExpiry(
  notAfter: Date | string,
  now: Date = new Date(),
): CertExpiryStatus {
  const expiryDate = notAfter instanceof Date ? notAfter : new Date(notAfter);
  const diffMs = expiryDate.getTime() - now.getTime();
  const daysRemaining = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffMs <= 0 || daysRemaining <= 0) {
    return {
      daysRemaining: Math.min(0, daysRemaining),
      alertLevel: "expired",
      label: "Certificado A1 vencido",
    };
  }
  if (daysRemaining <= 7) {
    return {
      daysRemaining,
      alertLevel: "critical_7d",
      label: `Crítico: vence em ${daysRemaining} dia(s)`,
    };
  }
  if (daysRemaining <= 15) {
    return {
      daysRemaining,
      alertLevel: "warning_15d",
      label: `Atenção: vence em ${daysRemaining} dias`,
    };
  }
  if (daysRemaining <= 30) {
    return {
      daysRemaining,
      alertLevel: "warning_30d",
      label: `Renovar em breve: ${daysRemaining} dias restantes`,
    };
  }
  return {
    daysRemaining,
    alertLevel: "ok",
    label: `Válido (${daysRemaining} dias restantes)`,
  };
}

export function formatCnpj(cnpj: string): string {
  const d = onlyDigits(cnpj);
  if (d.length !== 14) return cnpj;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

export function formatCpfCnpj(doc: string): string {
  const d = onlyDigits(doc);
  if (d.length === 11) {
    return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
  }
  if (d.length === 14) return formatCnpj(d);
  return doc;
}
