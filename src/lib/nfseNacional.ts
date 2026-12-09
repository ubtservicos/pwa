/**
 * NFS-e Padrão Nacional (v1.02) — Regras Fiscais Puras Dual-Ambiente (v1.38.0 · Homologação & Produção)
 *
 * INVARIANTES:
 * - Suporte dual-ambiente fail-closed ('homologacao' tpAmb=2 | 'producao' tpAmb=1).
 * - Schema XSD oficial v1.02 (`esquemas-xsd-producao-restrita-20261208.zip`):
 *   `versao="1.02"`, `<finNFSe>0</finNFSe>`, `<indDest>0</indDest>`, `<regApTribSN>1</regApTribSN>`,
 *   `<cServ>` (`cTribNac` -> `cNBS` -> `xDescServ`), `pedRegEvento` 59 chars sem nPedRegEvento.
 * - Base de cálculo EXCLUSIVAMENTE a taxa de intermediação UBT (frete retido NUNCA soma na base).
 * - Categorias isentas (ex.: arte_cultura / 0%) retornam skipped_exempt sem disparar emissão.
 * - Zero manipulação ou armazenamento de chave privada / .pfx no frontend.
 */

export type NfseAmbiente = "homologacao" | "producao";

export const NFSE_SCHEMA_VERSION = "1.02" as const;
export const NFSE_VER_APLIC = "UBT_NFSE_1.38.0" as const;
export const NFSE_XML_CONTENT_TYPE = "application/xml; charset=utf-8" as const;
export const NFSE_CHAVE_ACESSO_RE = /^[0-9A-Z]{50}$/;
export const NFSE_LOCKED_AMBIENTE = "homologacao" as const;
export const NFSE_TP_AMB_PRODUCAO = 1 as const;
export const NFSE_TP_AMB_HOMOLOGACAO = 2 as const;
export const NFSE_SEFIN_HOMOLOGACAO_URL =
  "https://sefin.producaorestrita.nfse.gov.br/SefinNacional";
export const NFSE_ADN_HOMOLOGACAO_URL =
  "https://adn.producaorestrita.nfse.gov.br";
export const NFSE_SEFIN_PRODUCAO_URL =
  "https://sefin.nfse.gov.br/SefinNacional";
export const NFSE_ADN_PRODUCAO_URL =
  "https://adn.nfse.gov.br";

export interface ResolvedNfseAmbienteConfig {
  ambiente: NfseAmbiente;
  tpAmb: 1 | 2;
  sefinBaseUrl: string;
  adnBaseUrl: string;
  storagePrefix: NfseAmbiente;
}

export function parseNfseAmbiente(raw?: string | null): NfseAmbiente | null {
  const normalized = String(raw ?? "").trim().toLowerCase();
  if (normalized === "homologacao" || normalized === "producao") {
    return normalized;
  }
  return null;
}

/**
 * Resolve e valida o ambiente ativo de forma fail-closed:
 * - Ambos (`configAmbiente` do banco e `envAmbiente` do servidor) devem ser 'homologacao' ou 'producao';
 * - Se divergirem entre si -> lança `nfse_environment_mismatch` (HTTP 409 no backend).
 */
export function resolveNfseAmbienteConfig(
  configAmbiente?: string | null,
  envAmbiente?: string | null,
): ResolvedNfseAmbienteConfig {
  const env = parseNfseAmbiente(envAmbiente);
  if (!env) {
    throw new Error(
      `invalid_nfse_environment: NFSE_AMBIENTE inválido ou ausente ('${String(envAmbiente ?? "")}'). Esperado 'homologacao' ou 'producao'.`,
    );
  }
  const cfg = parseNfseAmbiente(configAmbiente);
  if (!cfg) {
    throw new Error(
      `invalid_nfse_environment: config.ambiente inválido ou ausente ('${String(configAmbiente ?? "")}').`,
    );
  }
  if (cfg !== env) {
    throw new Error(
      `nfse_environment_mismatch: Divergência de ambiente fiscal (NFSE_AMBIENTE='${env}' vs config.ambiente='${cfg}'). Operação bloqueada.`,
    );
  }
  return env === "producao"
    ? {
        ambiente: "producao",
        tpAmb: NFSE_TP_AMB_PRODUCAO,
        sefinBaseUrl: NFSE_SEFIN_PRODUCAO_URL,
        adnBaseUrl: NFSE_ADN_PRODUCAO_URL,
        storagePrefix: "producao",
      }
    : {
        ambiente: "homologacao",
        tpAmb: NFSE_TP_AMB_HOMOLOGACAO,
        sefinBaseUrl: NFSE_SEFIN_HOMOLOGACAO_URL,
        adnBaseUrl: NFSE_ADN_HOMOLOGACAO_URL,
        storagePrefix: "homologacao",
      };
}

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

/**
 * Normaliza chave de acesso NFS-e Padrão Nacional v1.02 (50 caracteres alfanuméricos [0-9A-Z]).
 * Remove opcionalmente o prefixo "NFS" (TSIdNFSe 53 chars -> TSChaveNFSe 50 chars).
 */
export function normalizeChaveAcesso(value: string | null | undefined): string {
  return String(value ?? "")
    .trim()
    .toUpperCase()
    .replace(/^NFS/, "")
    .replace(/[^0-9A-Z]/g, "");
}

export function isValidChaveAcesso(value: string | null | undefined): boolean {
  return NFSE_CHAVE_ACESSO_RE.test(normalizeChaveAcesso(value));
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
 * Sanitiza texto para tags XSD single-line (remove quebras de linha, tabs e espaços múltiplos).
 */
export function sanitizeXmlText(raw: string | null | undefined, maxLen: number): string {
  return String(raw ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, maxLen);
}

const VALID_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
 * Monta XML oficial da DPS (Padrão Nacional NFS-e v1.02) dual-ambiente:
 * tpAmb = 1 ('producao') ou tpAmb = 2 ('homologacao').
 */
export function buildDpsXml(input: BuildDpsXmlInput): {
  dpsId: string;
  xml: string;
  infDpsXml: string;
} {
  const ambiente = parseNfseAmbiente(input.ambiente);
  if (!ambiente) {
    throw new Error(
      `invalid_nfse_environment: Ambiente inválido ('${String(input.ambiente ?? "")}'). Esperado 'homologacao' ou 'producao'.`,
    );
  }
  const tpAmb = ambiente === "producao" ? NFSE_TP_AMB_PRODUCAO : NFSE_TP_AMB_HOMOLOGACAO;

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
  const imClean = sanitizeXmlText(input.emitenteInscricaoMunicipal, 15);
  const imTag = imClean ? `<IM>${escapeXml(imClean)}</IM>` : "";
  const tomDocTag =
    input.tomadorTipo === "cnpj"
      ? `<CNPJ>${tomDoc}</CNPJ>`
      : `<CPF>${tomDoc}</CPF>`;
  const tomEmailClean = sanitizeXmlText(input.tomadorEmail, 80);
  const tomEmailTag =
    tomEmailClean && VALID_EMAIL_RE.test(tomEmailClean)
      ? `<email>${escapeXml(tomEmailClean)}</email>`
      : "";
  const xNome = escapeXml(sanitizeXmlText(input.tomadorNome, 150) || "Tomador UBT");
  const xDescServ = escapeXml(sanitizeXmlText(input.descricaoServico, 2000));

  const infDpsInner =
    `<tpAmb>${tpAmb}</tpAmb>` +
    `<dhEmi>${dhEmi}</dhEmi>` +
    `<verAplic>${NFSE_VER_APLIC}</verAplic>` +
    `<serie>${serieClean}</serie>` +
    `<nDPS>${numeroClean}</nDPS>` +
    `<dCompet>${dCompet}</dCompet>` +
    `<tpEmit>1</tpEmit>` +
    `<finNFSe>0</finNFSe>` +
    `<cLocEmi>${cLocEmi}</cLocEmi>` +
    `<prest>` +
    `<CNPJ>${cnpjEmit}</CNPJ>` +
    imTag +
    `<regTrib><opSimpNac>3</opSimpNac><regApTribSN>1</regApTribSN><regEspTrib>0</regEspTrib></regTrib>` +
    `</prest>` +
    `<toma>` +
    tomDocTag +
    `<xNome>${xNome}</xNome>` +
    tomEmailTag +
    `</toma>` +
    `<indDest>0</indDest>` +
    `<serv>` +
    `<locPrest><cLocPrestacao>${cLocEmi}</cLocPrestacao></locPrest>` +
    `<cServ>` +
    `<cTribNac>${cTribNac}</cTribNac>` +
    `<cNBS>${cNBS}</cNBS>` +
    `<xDescServ>${xDescServ}</xDescServ>` +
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
    `<DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="${NFSE_SCHEMA_VERSION}">${infDpsXml}</DPS>`;

  return { dpsId, xml, infDpsXml };
}

/**
 * Monta XML do Pedido de Registro de Evento de Cancelamento (e101101 · Padrão Nacional v1.02).
 * Id = "PRE" + chNFSe(50) + "101101" (59 chars; sem <nPedRegEvento>).
 * Dual-ambiente: tpAmb = 1 ('producao') ou tpAmb = 2 ('homologacao').
 */
export function buildCancelEventXml(input: {
  ambiente: string;
  chaveAcesso: string;
  cnpjAutor: string;
  motivo: string;
  codigoMotivo?: "1" | "2" | "9";
  dataEvento?: Date;
}): {
  eventId: string;
  xml: string;
  infPedRegXml: string;
} {
  const ambiente = parseNfseAmbiente(input.ambiente);
  if (!ambiente) {
    throw new Error(
      `invalid_nfse_environment: Ambiente inválido ('${String(input.ambiente ?? "")}'). Esperado 'homologacao' ou 'producao'.`,
    );
  }
  const tpAmb = ambiente === "producao" ? NFSE_TP_AMB_PRODUCAO : NFSE_TP_AMB_HOMOLOGACAO;
  const chNFSe = normalizeChaveAcesso(input.chaveAcesso);
  if (!NFSE_CHAVE_ACESSO_RE.test(chNFSe)) {
    throw new Error(
      `invalid_chave_acesso: Chave de acesso NFS-e inválida (${chNFSe.length} caracteres; esperado 50 alfanuméricos [0-9A-Z]).`,
    );
  }
  const cnpjAutor = onlyDigits(input.cnpjAutor).padStart(14, "0").slice(-14);
  const eventId = `PRE${chNFSe}101101`;
  const { dhEmi } = formatSefinDateTimeBr(input.dataEvento ?? new Date());
  const cMotivo = input.codigoMotivo || "2";
  const xMotivo = escapeXml(sanitizeXmlText(input.motivo, 255));

  const infPedRegInner =
    `<tpAmb>${tpAmb}</tpAmb>` +
    `<verAplic>${NFSE_VER_APLIC}</verAplic>` +
    `<dhEvento>${dhEmi}</dhEvento>` +
    `<CNPJAutor>${cnpjAutor}</CNPJAutor>` +
    `<chNFSe>${chNFSe}</chNFSe>` +
    `<e101101>` +
    `<xDesc>Cancelamento de NFS-e</xDesc>` +
    `<cMotivo>${cMotivo}</cMotivo>` +
    `<xMotivo>${xMotivo}</xMotivo>` +
    `</e101101>`;

  const infPedRegXml = `<infPedReg Id="${eventId}">${infPedRegInner}</infPedReg>`;
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<pedRegEvento xmlns="http://www.sped.fazenda.gov.br/nfse" versao="${NFSE_SCHEMA_VERSION}">${infPedRegXml}</pedRegEvento>`;

  return { eventId, xml, infPedRegXml };
}

function formatSefinErrorItem(
  item: Record<string, unknown>,
  fallbackStatus: number,
): { code: string; text: string } {
  const code = String(item?.Codigo || item?.codigo || `HTTP_${fallbackStatus}`).trim();
  const desc = String(
    item?.Descricao || item?.descricao || item?.Mensagem || item?.mensagem || "",
  ).trim();
  const comp = String(item?.Complemento || item?.complemento || "").trim();

  let text = "";
  if (desc && comp && !desc.includes(comp)) {
    text = `${desc} — ${comp}`;
  } else {
    text = desc || comp || JSON.stringify(item);
  }
  return { code, text };
}

/**
 * Extrai e formata erro estruturado retornado pela SEFIN Nacional preservando Codigo + Descricao + Complemento.
 */
export function extractSefinError(
  payload: unknown,
  fallbackStatus: number,
): { code: string; message: string } {
  if (payload && typeof payload === "object") {
    const obj = payload as Record<string, unknown>;
    const erros = Array.isArray(obj.erros)
      ? obj.erros
      : Array.isArray(obj.erro)
        ? obj.erro
        : null;
    if (erros && erros.length > 0) {
      const formatted = erros
        .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === "object"))
        .map((e) => formatSefinErrorItem(e, fallbackStatus));
      if (formatted.length > 0) {
        const primary = formatted[0];
        const rest = formatted.slice(1).map((item) => `[${item.code}] ${item.text}`);
        return {
          code: primary.code,
          message: rest.length > 0 ? `${primary.text} | ${rest.join(" | ")}` : primary.text,
        };
      }
    }
    if (obj.erro && typeof obj.erro === "object") {
      const formatted = formatSefinErrorItem(
        obj.erro as Record<string, unknown>,
        fallbackStatus,
      );
      return { code: formatted.code, message: formatted.text };
    }
    if (typeof obj.message === "string" || typeof obj.mensagem === "string") {
      const base = String(obj.message || obj.mensagem).trim();
      const comp = String(obj.Complemento || obj.complemento || "").trim();
      return {
        code: String(obj.code || obj.codigo || `HTTP_${fallbackStatus}`),
        message: comp && !base.includes(comp) ? `${base} — ${comp}` : base,
      };
    }
  }
  return {
    code: `HTTP_${fallbackStatus}`,
    message: `SEFIN Nacional retornou status HTTP ${fallbackStatus}.`,
  };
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

export type SchemaWatchStatus = "unknown" | "ok" | "drift_detected" | "check_error";

/**
 * Detecta erro reativo de drift de versão de schema XSD (ex.: E1235 + TVerNFSe / versao).
 */
export function isSchemaVersionDriftError(
  code: string | null | undefined,
  message: string | null | undefined,
): boolean {
  const cleanCode = String(code || "").trim().toUpperCase();
  const cleanMsg = String(message || "");
  return cleanCode === "E1235" && /TVerNFSe|versao|versão/i.test(cleanMsg);
}

/**
 * Analisa HTML das páginas oficiais do portal gov.br/nfse para identificar a versão XSD publicada
 * em Produção Restrita e Produção e comparar com a versão ativa no motor UBT conforme o ambiente.
 */
export function evaluateGovBrSchemaWatch(
  hmlHtml: string,
  prodHtml: string,
  backendVersion: string = NFSE_SCHEMA_VERSION,
  ambiente: NfseAmbiente = "homologacao",
): {
  status: SchemaWatchStatus;
  govHmlVersion: string | null;
  govHmlDate: string | null;
  govProdVersion: string | null;
  govProdDate: string | null;
  message: string;
} {
  const cmp = (a: string, b: string) => {
    const pa = a.split(".").map((n) => parseInt(n, 10) || 0);
    const pb = b.split(".").map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
      if (diff !== 0) return diff;
    }
    return 0;
  };

  const hmlZipMatch = hmlHtml.match(
    /https?:\/\/[^\s"'<>]+esquemas-xsd-producao-restrita(?:-v?(\d+[.-]\d{2}))?-(\d{8})\.zip/i,
  );
  const hmlVerMatches = Array.from(
    hmlHtml.matchAll(
      /(?:esquemas-xsd[^\s"'<>]*v(\d+[.-]\d{2})|anexo_i[^\s"'<>]*dps_nfse[^\s"'<>]*v(\d+[.-]\d{2}))/gi,
    ),
  )
    .map((m) => (m[1] || m[2] || "").replace("-", "."))
    .filter((v) => /^\d+\.\d{2}$/.test(v));

  let govHmlVersion: string | null = hmlZipMatch?.[1]
    ? hmlZipMatch[1].replace("-", ".")
    : null;
  if (!govHmlVersion && hmlVerMatches.length > 0) {
    hmlVerMatches.sort(cmp);
    govHmlVersion = hmlVerMatches[hmlVerMatches.length - 1];
  }
  const govHmlDate = hmlZipMatch?.[2] ?? null;

  const prodZipMatches = Array.from(
    prodHtml.matchAll(/(https?:\/\/[^\s"'<>]+esquemas-xsd-v(\d+\.\d+)-(\d{8})\.zip)/gi),
  ).map((m) => ({ version: m[2], date: m[3] }));
  prodZipMatches.sort((a, b) => cmp(a.version, b.version) || a.date.localeCompare(b.date));
  const latestProd = prodZipMatches[prodZipMatches.length - 1] ?? null;

  const resolvedHml = govHmlVersion || latestProd?.version || null;
  const resolvedProd = latestProd?.version || null;
  const targetGovVersion = ambiente === "producao" ? resolvedProd : resolvedHml;
  const envLabel = ambiente === "producao" ? "Produção" : "Produção Restrita";

  if (!targetGovVersion) {
    return {
      status: "check_error",
      govHmlVersion: resolvedHml,
      govHmlDate,
      govProdVersion: resolvedProd,
      govProdDate: latestProd?.date ?? null,
      message: `Não foi possível extrair a versão XSD de ${envLabel} do HTML do portal gov.br/nfse.`,
    };
  }

  if (cmp(targetGovVersion, backendVersion) !== 0) {
    return {
      status: "drift_detected",
      govHmlVersion: resolvedHml,
      govHmlDate,
      govProdVersion: resolvedProd,
      govProdDate: latestProd?.date ?? null,
      message: `Divergência detectada (${envLabel}): portal gov.br/nfse publicou XSD v${targetGovVersion}, enquanto o motor ativo está em v${backendVersion}.`,
    };
  }

  return {
    status: "ok",
    govHmlVersion: resolvedHml,
    govHmlDate,
    govProdVersion: resolvedProd,
    govProdDate: latestProd?.date ?? null,
    message: `Motor UBT (v${backendVersion}) sincronizado com o pacote XSD vigente de ${envLabel} (v${targetGovVersion}).`,
  };
}
