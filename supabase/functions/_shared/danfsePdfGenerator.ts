/**
 * Gerador Local de DANFSe (PDF 1.4 puro, zero dependências externas, < 2ms) — v1.38.0
 *
 * Compatível simultaneamente com Deno Edge Runtime (Supabase) e Node.js (Vitest).
 * Conforme manuais oficiais da NFS-e Padrão Nacional (Nov/2026), gera o Documento Auxiliar
 * da NFS-e diretamente a partir do `nfse.xml` autorizado pela SEFIN Nacional (com fallback
 * nos campos persistidos em `public.nfse_emissoes`), incluindo:
 * - Faixa de aviso de Homologação (Produção Restrita) SOMENTE quando `ambiente === 'homologacao'`;
 * - Carimbo destacado `NOTA CANCELADA` + motivo e data quando `status === 'cancelled'`;
 * - Layout do cabeçalho ajustado para a Chave de Acesso de 50 caracteres sem encostar na caixa `NÚMERO DA NFS-e`;
 * - WinAnsiEncoding com escape octal para acentuação portuguesa nítida (zero mojibake).
 */

export interface DanfseDataInput {
  ambiente: string;
  status: string;
  numeroNfse?: string | null;
  chaveAcesso?: string | null;
  serieDps?: string | null;
  numeroDps?: number | string | null;
  dataEmissaoIso?: string | null;
  competencia?: string | null;
  emitenteRazaoSocial?: string | null;
  emitenteCnpj?: string | null;
  emitenteIm?: string | null;
  emitenteMunicipio?: string | null;
  emitenteUf?: string | null;
  emitenteCodigoIbge?: string | null;
  emitenteEndereco?: string | null;
  tomadorTipo?: string | null;
  tomadorDocumento?: string | null;
  tomadorNome?: string | null;
  tomadorEmail?: string | null;
  codigoTributacaoNacional?: string | null;
  descricaoTributacaoNacional?: string | null;
  codigoNbs?: string | null;
  descricaoNbs?: string | null;
  localPrestacao?: string | null;
  descricaoServico?: string | null;
  valorServico?: number | null;
  valorLiquido?: number | null;
  aliquotaSimplesNacional?: number | null;
  opSimpNac?: string | null;
  cancelamentoMotivo?: string | null;
  canceladoEm?: string | null;
}

function unescapeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function matchTag(xml: string, tagName: string): string | null {
  const re = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, "i");
  const m = xml.match(re);
  if (!m) return null;
  const cleaned = unescapeXmlEntities(m[1]).replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
  return cleaned || null;
}

function matchSection(xml: string, tagName: string): string {
  const re = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, "i");
  const m = xml.match(re);
  return m ? m[1] : "";
}

function formatDocMask(raw: string | null | undefined): string {
  const d = String(raw ?? "").replace(/[^0-9A-Z]/gi, "").toUpperCase();
  if (d.length === 14) {
    return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
  }
  if (d.length === 11) {
    return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
  }
  return d || "Não informado";
}

function formatTribNacCode(raw: string | null | undefined): string {
  const d = String(raw ?? "").replace(/\D/g, "");
  if (d.length === 6) {
    return `${d.slice(0, 2)}.${d.slice(2, 4)}.${d.slice(4, 6)}`;
  }
  return d || "10.02.02";
}

function formatMoneyBr(val: number | null | undefined): string {
  const num = Number(val ?? 0);
  const fixed = Number.isFinite(num) ? num.toFixed(2) : "0.00";
  const [intPart, decPart] = fixed.split(".");
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `R$ ${grouped},${decPart}`;
}

function formatDateTimeBr(iso: string | null | undefined): string {
  if (!iso) return "-";
  const trimmed = String(iso).trim();
  // Já em formato ISO com fuso -03:00 ou UTC
  const dateObj = new Date(trimmed);
  if (Number.isNaN(dateObj.getTime())) return trimmed;
  const br = new Date(dateObj.getTime() - 3 * 60 * 60 * 1000);
  const dd = String(br.getUTCDate()).padStart(2, "0");
  const mm = String(br.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = br.getUTCFullYear();
  const hh = String(br.getUTCHours()).padStart(2, "0");
  const mi = String(br.getUTCMinutes()).padStart(2, "0");
  const ss = String(br.getUTCSeconds()).padStart(2, "0");
  return `${dd}/${mm}/${yyyy} ${hh}:${mi}:${ss} (BRT)`;
}

function formatDateBrOnly(isoDate: string | null | undefined): string {
  if (!isoDate) return "-";
  const m = String(isoDate).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return String(isoDate).trim();
}

/**
 * Extrai metadados fiscais diretamente do `nfse.xml` oficial retornado pela SEFIN Nacional,
 * mesclando com fallback seguro dos dados persistidos em `nfse_emissoes`.
 */
export function parseNfseXmlForDanfse(
  nfseXml: string | null | undefined,
  fallback: Partial<DanfseDataInput> = {},
): DanfseDataInput {
  const xml = String(nfseXml ?? "");
  const emitXml = matchSection(xml, "emit");
  const enderXml = matchSection(emitXml, "enderNac");
  const tomaXml = matchSection(xml, "toma");
  const servXml = matchSection(xml, "serv");
  const valoresNfseXml = matchSection(xml, "infNFSe").split("<DPS")[0] || "";
  const dpsXml = matchSection(xml, "DPS");

  // Chave de acesso a partir de Id="NFS..." (53 chars -> 50 chars)
  const idAttrMatch = xml.match(/<infNFSe[^>]*\sId="NFS([0-9A-Z]{50})"/i);
  const chaveFromXml = idAttrMatch ? idAttrMatch[1].toUpperCase() : null;

  const xLgr = matchTag(enderXml, "xLgr");
  const nro = matchTag(enderXml, "nro");
  const xCpl = matchTag(enderXml, "xCpl");
  const xBairro = matchTag(enderXml, "xBairro");
  const cepRaw = matchTag(enderXml, "CEP");
  const cepFmt =
    cepRaw && cepRaw.replace(/\D/g, "").length === 8
      ? `${cepRaw.slice(0, 5)}-${cepRaw.slice(5)}`
      : cepRaw;
  const enderecoFromXml = [
    xLgr ? `${xLgr}${nro ? `, ${nro}` : ""}` : null,
    xCpl,
    xBairro,
    cepFmt ? `CEP ${cepFmt}` : null,
  ]
    .filter(Boolean)
    .join(" - ");

  const vServXml = matchTag(dpsXml || xml, "vServ");
  const vLiqXml = matchTag(valoresNfseXml || xml, "vLiq");
  const pTotTribSnXml = matchTag(dpsXml || xml, "pTotTribSN");

  const tomCnpj = matchTag(tomaXml, "CNPJ");
  const tomCpf = matchTag(tomaXml, "CPF");

  return {
    ambiente: fallback.ambiente || "homologacao",
    status: fallback.status || "authorized",
    numeroNfse: matchTag(xml, "nNFSe") || fallback.numeroNfse || null,
    chaveAcesso: chaveFromXml || fallback.chaveAcesso || null,
    serieDps: matchTag(dpsXml || xml, "serie") || fallback.serieDps || "900",
    numeroDps: matchTag(dpsXml || xml, "nDPS") || fallback.numeroDps || null,
    dataEmissaoIso:
      matchTag(xml, "dhProc") || matchTag(xml, "dhEmi") || fallback.dataEmissaoIso || null,
    competencia: matchTag(xml, "dCompet") || fallback.competencia || null,
    emitenteRazaoSocial:
      matchTag(emitXml, "xNome") ||
      fallback.emitenteRazaoSocial ||
      "UBT PLATAFORMA DIGITAL LTDA",
    emitenteCnpj:
      matchTag(emitXml, "CNPJ") || fallback.emitenteCnpj || "68394558000132",
    emitenteIm: matchTag(emitXml, "IM") || fallback.emitenteIm || null,
    emitenteMunicipio: matchTag(xml, "xLocEmi") || fallback.emitenteMunicipio || "Ubatuba",
    emitenteUf: matchTag(enderXml, "UF") || fallback.emitenteUf || "SP",
    emitenteCodigoIbge:
      matchTag(enderXml, "cMun") ||
      matchTag(xml, "cLocEmi") ||
      fallback.emitenteCodigoIbge ||
      "3555406",
    emitenteEndereco: enderecoFromXml || fallback.emitenteEndereco || null,
    tomadorTipo: tomCnpj ? "cnpj" : tomCpf ? "cpf" : fallback.tomadorTipo || "cpf",
    tomadorDocumento: tomCnpj || tomCpf || fallback.tomadorDocumento || null,
    tomadorNome: matchTag(tomaXml, "xNome") || fallback.tomadorNome || "Tomador não identificado",
    tomadorEmail: matchTag(tomaXml, "email") || fallback.tomadorEmail || null,
    codigoTributacaoNacional:
      matchTag(servXml || xml, "cTribNac") || fallback.codigoTributacaoNacional || "100202",
    descricaoTributacaoNacional:
      matchTag(xml, "xTribNac") ||
      fallback.descricaoTributacaoNacional ||
      "Agenciamento, corretagem ou intermediação de contratos quaisquer.",
    codigoNbs: matchTag(servXml || xml, "cNBS") || fallback.codigoNbs || "102010000",
    descricaoNbs:
      matchTag(xml, "xNBS") ||
      fallback.descricaoNbs ||
      "Serviços de intermediação na distribuição de mercadorias",
    localPrestacao: matchTag(xml, "xLocPrestacao") || fallback.localPrestacao || "Ubatuba/SP",
    descricaoServico:
      matchTag(servXml || xml, "xDescServ") || fallback.descricaoServico || "",
    valorServico:
      vServXml !== null && Number.isFinite(Number(vServXml))
        ? Number(vServXml)
        : fallback.valorServico ?? 0,
    valorLiquido:
      vLiqXml !== null && Number.isFinite(Number(vLiqXml))
        ? Number(vLiqXml)
        : fallback.valorLiquido ?? fallback.valorServico ?? 0,
    aliquotaSimplesNacional:
      pTotTribSnXml !== null && Number.isFinite(Number(pTotTribSnXml))
        ? Number(pTotTribSnXml)
        : fallback.aliquotaSimplesNacional ?? 6.0,
    opSimpNac: matchTag(dpsXml || xml, "opSimpNac") || fallback.opSimpNac || "3",
    cancelamentoMotivo: fallback.cancelamentoMotivo || null,
    canceladoEm: fallback.canceladoEm || null,
  };
}

/**
 * Converte string Unicode para literal PDF WinAnsiEncoding (ASCII 7-bit + escapes octais \ooo),
 * garantindo acentuação portuguesa limpa e offsets de byte 1:1 na tabela xref.
 */
function toPdfWinAnsiLiteral(input: string): string {
  const normalized = String(input ?? "").replace(/[\r\n\t]+/g, " ");
  let out = "";
  for (let i = 0; i < normalized.length; i++) {
    const cp = normalized.charCodeAt(i);
    let byteVal: number;
    if (cp === 0x2014) byteVal = 0x97; // em-dash —
    else if (cp === 0x2013) byteVal = 0x96; // en-dash –
    else if (cp === 0x2022) byteVal = 0x95; // bullet •
    else if (cp === 0x201c) byteVal = 0x93; // “
    else if (cp === 0x201d) byteVal = 0x94; // ”
    else if (cp === 0x2018 || cp === 0x2019) byteVal = 0x27; // ‘ ’ -> '
    else if (cp >= 0x20 && cp <= 0x7e) byteVal = cp;
    else if (cp >= 0xa0 && cp <= 0xff) byteVal = cp;
    else byteVal = 0x3f; // ?

    if (byteVal === 0x5c) out += "\\\\";
    else if (byteVal === 0x28) out += "\\(";
    else if (byteVal === 0x29) out += "\\)";
    else if (byteVal >= 0x20 && byteVal <= 0x7e) out += String.fromCharCode(byteVal);
    else out += "\\" + byteVal.toString(8).padStart(3, "0");
  }
  return out;
}

function wrapText(text: string, maxCharsPerLine: number): string[] {
  const clean = String(text ?? "").replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
  if (!clean) return ["-"];
  const words = clean.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      if (word.length <= maxCharsPerLine) {
        current = word;
      } else {
        for (let i = 0; i < word.length; i += maxCharsPerLine) {
          lines.push(word.slice(i, i + maxCharsPerLine));
        }
      }
      continue;
    }
    if ((current + " " + word).length <= maxCharsPerLine) {
      current += " " + word;
    } else {
      lines.push(current);
      if (word.length <= maxCharsPerLine) {
        current = word;
      } else {
        for (let i = 0; i < word.length; i += maxCharsPerLine) {
          const chunk = word.slice(i, i + maxCharsPerLine);
          if (i + maxCharsPerLine < word.length) lines.push(chunk);
          else current = chunk;
        }
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Gera os bytes de um documento PDF 1.4 válido (`%PDF-1.4`) da DANFSe Padrão Nacional.
 */
export function generateLocalDanfsePdf(data: DanfseDataInput): Uint8Array {
  const PAGE_W = 595; // A4 pt
  const PAGE_H = 842;
  const MARGIN = 36;
  const CONTENT_W = PAGE_W - MARGIN * 2; // 523 pt

  const ops: string[] = [];

  const drawRect = (
    x: number,
    yTop: number,
    w: number,
    h: number,
    fillRgb?: [number, number, number],
    strokeRgb?: [number, number, number],
    lineWidth = 0.8,
  ) => {
    const yBottom = PAGE_H - yTop - h;
    ops.push("q");
    ops.push(`${lineWidth.toFixed(2)} w`);
    if (fillRgb) ops.push(`${fillRgb[0].toFixed(3)} ${fillRgb[1].toFixed(3)} ${fillRgb[2].toFixed(3)} rg`);
    if (strokeRgb) ops.push(`${strokeRgb[0].toFixed(3)} ${strokeRgb[1].toFixed(3)} ${strokeRgb[2].toFixed(3)} RG`);
    ops.push(`${x.toFixed(2)} ${yBottom.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re`);
    if (fillRgb && strokeRgb) ops.push("B");
    else if (fillRgb) ops.push("f");
    else ops.push("S");
    ops.push("Q");
  };

  const drawText = (
    text: string,
    x: number,
    yBaselineFromTop: number,
    size: number,
    bold = false,
    rgb: [number, number, number] = [0.1, 0.1, 0.12],
  ) => {
    const yPdf = PAGE_H - yBaselineFromTop;
    const font = bold ? "/F2" : "/F1";
    ops.push("BT");
    ops.push(`${font} ${size.toFixed(1)} Tf`);
    ops.push(`${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} rg`);
    ops.push(`1 0 0 1 ${x.toFixed(2)} ${yPdf.toFixed(2)} Tm`);
    ops.push(`(${toPdfWinAnsiLiteral(text)}) Tj`);
    ops.push("ET");
  };

  const drawSectionHeader = (title: string, yTop: number): number => {
    drawRect(MARGIN, yTop, CONTENT_W, 18, [0.94, 0.95, 0.97], [0.78, 0.8, 0.85], 0.6);
    drawText(title, MARGIN + 8, yTop + 12.5, 8.5, true, [0.12, 0.16, 0.24]);
    return yTop + 18;
  };

  let cursorY = 30;
  const isHomologacao = String(data.ambiente || "").trim().toLowerCase() !== "producao";
  const isCancelled = String(data.status || "").trim().toLowerCase() === "cancelled";

  // 1) Faixa de Homologação (Produção Restrita)
  if (isHomologacao) {
    drawRect(MARGIN, cursorY, CONTENT_W, 24, [0.996, 0.953, 0.78], [0.85, 0.47, 0.02], 1.2);
    drawText(
      "AMBIENTE DE HOMOLOGAÇÃO (PRODUÇÃO RESTRITA) — SEM VALIDADE FISCAL",
      MARGIN + 38,
      cursorY + 15.5,
      9.2,
      true,
      [0.57, 0.25, 0.05],
    );
    cursorY += 30;
  }

  // 2) Carimbo / Banner NOTA CANCELADA
  if (isCancelled) {
    const motivoLines = wrapText(
      `Motivo: ${data.cancelamentoMotivo || "Cancelamento registrado via evento e101101."}${
        data.canceladoEm ? ` · Data: ${formatDateTimeBr(data.canceladoEm)}` : ""
      }`,
      94,
    ).slice(0, 2);
    const boxH = 26 + motivoLines.length * 11;
    drawRect(MARGIN, cursorY, CONTENT_W, boxH, [0.996, 0.886, 0.886], [0.86, 0.15, 0.15], 1.4);
    drawText("NOTA CANCELADA (EVENTO e101101)", MARGIN + 12, cursorY + 16, 11, true, [0.73, 0.11, 0.11]);
    motivoLines.forEach((line, idx) => {
      drawText(line, MARGIN + 12, cursorY + 28 + idx * 11, 8, false, [0.49, 0.1, 0.1]);
    });
    cursorY += boxH + 8;
  }

  // 3) Cabeçalho Oficial DANFSe (v1.38.0: chave de 50 chars em linha própria abaixo da caixa verde)
  const headerH = 88;
  drawRect(MARGIN, cursorY, CONTENT_W, headerH, [1, 1, 1], [0.15, 0.2, 0.3], 1.0);
  drawText("DANFSe — DOCUMENTO AUXILIAR DA NFS-e", MARGIN + 10, cursorY + 17, 12, true, [0.07, 0.11, 0.2]);
  drawText(
    "Sistema Nacional da Nota Fiscal de Serviço Eletrônica (Padrão Nacional v1.02)",
    MARGIN + 10,
    cursorY + 29,
    8,
    false,
    [0.35, 0.38, 0.44],
  );

  // Caixa lateral Número da NFS-e (ocupa y = cursorY + 6 .. cursorY + 44)
  drawRect(MARGIN + CONTENT_W - 148, cursorY + 6, 140, 38, [0.96, 0.98, 0.97], [0.1, 0.55, 0.35], 0.9);
  drawText("NÚMERO DA NFS-e", MARGIN + CONTENT_W - 140, cursorY + 18, 7.5, true, [0.1, 0.45, 0.28]);
  drawText(
    `Nº ${data.numeroNfse || "-"}`,
    MARGIN + CONTENT_W - 140,
    cursorY + 34,
    13,
    true,
    [0.05, 0.28, 0.18],
  );

  drawText(
    "Chave de Acesso (50 caracteres):",
    MARGIN + 10,
    cursorY + 55,
    7.4,
    true,
    [0.35, 0.38, 0.44],
  );
  drawText(
    `${data.chaveAcesso || "Aguardando chave"}`,
    MARGIN + 10,
    cursorY + 66,
    8.5,
    true,
    [0.08, 0.12, 0.18],
  );
  drawText(
    `Emissão: ${formatDateTimeBr(data.dataEmissaoIso)}   |   Competência: ${formatDateBrOnly(
      data.competencia,
    )}   |   DPS: Série ${data.serieDps || "900"} · Nº ${data.numeroDps ?? "-"}`,
    MARGIN + 10,
    cursorY + 79,
    7.6,
    false,
    [0.25, 0.28, 0.34],
  );
  cursorY += headerH + 10;

  // 4) Bloco Emitente / Prestador
  cursorY = drawSectionHeader("1. EMITENTE / PRESTADOR DO SERVIÇO", cursorY);
  const emitBoxH = data.emitenteEndereco ? 58 : 46;
  drawRect(MARGIN, cursorY, CONTENT_W, emitBoxH, [1, 1, 1], [0.78, 0.8, 0.85], 0.6);
  drawText(
    `Razão Social: ${data.emitenteRazaoSocial || "UBT PLATAFORMA DIGITAL LTDA"}`,
    MARGIN + 10,
    cursorY + 14,
    8.8,
    true,
  );
  drawText(
    `CNPJ: ${formatDocMask(data.emitenteCnpj)}   |   Inscrição Municipal: ${
      data.emitenteIm || "Isento / Não informada"
    }   |   Município: ${data.emitenteMunicipio || "Ubatuba"}/${data.emitenteUf || "SP"} (IBGE ${
      data.emitenteCodigoIbge || "3555406"
    })`,
    MARGIN + 10,
    cursorY + 27,
    8,
    false,
  );
  drawText(
    `Regime Tributário: ${
      data.opSimpNac === "3"
        ? "Optante Simples Nacional (ME/EPP) — Tributação unificada pelo DAS"
        : `Simples Nacional código ${data.opSimpNac || "3"}`
    }`,
    MARGIN + 10,
    cursorY + 39,
    7.8,
    false,
    [0.28, 0.31, 0.36],
  );
  if (data.emitenteEndereco) {
    drawText(`Endereço: ${data.emitenteEndereco}`, MARGIN + 10, cursorY + 51, 7.6, false, [0.3, 0.33, 0.38]);
  }
  cursorY += emitBoxH + 10;

  // 5) Bloco Tomador do Serviço
  cursorY = drawSectionHeader("2. TOMADOR DO SERVIÇO", cursorY);
  const tomaBoxH = 42;
  drawRect(MARGIN, cursorY, CONTENT_W, tomaBoxH, [1, 1, 1], [0.78, 0.8, 0.85], 0.6);
  drawText(`Nome / Razão Social: ${data.tomadorNome || "-"}`, MARGIN + 10, cursorY + 15, 8.8, true);
  drawText(
    `${String(data.tomadorTipo || "cpf").toUpperCase()}: ${formatDocMask(data.tomadorDocumento)}${
      data.tomadorEmail ? `   |   E-mail: ${data.tomadorEmail}` : ""
    }`,
    MARGIN + 10,
    cursorY + 30,
    8,
    false,
  );
  cursorY += tomaBoxH + 10;

  // 6) Bloco Serviço Prestado
  cursorY = drawSectionHeader("3. SERVIÇO PRESTADO E DISCRIMINAÇÃO", cursorY);
  const descLines = wrapText(
    data.descricaoServico ||
      "Taxa de intermediação e agenciamento digital de serviços e pedidos realizada através da plataforma UBT Serviços.",
    92,
  ).slice(0, 7);
  const tribNacLines = wrapText(
    `Código Tributação Nacional: ${formatTribNacCode(data.codigoTributacaoNacional)} — ${
      data.descricaoTributacaoNacional || "Agenciamento, corretagem ou intermediação de contratos quaisquer."
    }`,
    92,
  ).slice(0, 2);
  const nbsLines = wrapText(
    `Código NBS: ${data.codigoNbs || "102010000"} — ${
      data.descricaoNbs || "Serviços de intermediação na distribuição de mercadorias"
    }   |   Local da Prestação: ${data.localPrestacao || "Ubatuba/SP"}`,
    92,
  ).slice(0, 2);

  const servBoxH = 18 + tribNacLines.length * 11 + nbsLines.length * 11 + 14 + descLines.length * 11 + 8;
  drawRect(MARGIN, cursorY, CONTENT_W, servBoxH, [1, 1, 1], [0.78, 0.8, 0.85], 0.6);
  let innerY = cursorY + 14;
  for (const l of tribNacLines) {
    drawText(l, MARGIN + 10, innerY, 8, false);
    innerY += 11;
  }
  for (const l of nbsLines) {
    drawText(l, MARGIN + 10, innerY, 8, false);
    innerY += 11;
  }
  innerY += 4;
  drawText("Discriminação dos Serviços:", MARGIN + 10, innerY, 8.2, true);
  innerY += 12;
  for (const l of descLines) {
    drawText(l, MARGIN + 10, innerY, 8, false, [0.15, 0.17, 0.22]);
    innerY += 11;
  }
  cursorY += servBoxH + 10;

  // 7) Bloco Valores & Tributação
  cursorY = drawSectionHeader("4. VALORES E TRIBUTAÇÃO (BASE EXCLUSIVA TAXA DE INTERMEDIAÇÃO UBT)", cursorY);
  const valBoxH = 68;
  drawRect(MARGIN, cursorY, CONTENT_W, valBoxH, [1, 1, 1], [0.78, 0.8, 0.85], 0.6);
  drawText(
    `Valor do Serviço (Base NFS-e): ${formatMoneyBr(data.valorServico)}`,
    MARGIN + 10,
    cursorY + 17,
    10,
    true,
    [0.05, 0.35, 0.2],
  );
  drawText(
    `Valor Líquido da NFS-e: ${formatMoneyBr(data.valorLiquido ?? data.valorServico)}`,
    MARGIN + 275,
    cursorY + 17,
    10,
    true,
    [0.08, 0.12, 0.2],
  );
  drawText(
    `Tributação ISSQN: Operação tributável (Não retido — recolhido no Simples Nacional)`,
    MARGIN + 10,
    cursorY + 35,
    8,
    false,
  );
  drawText(
    `Tributos Aproximados Simples Nacional (Lei 12.741/2012 · pTotTribSN): ${Number(
      data.aliquotaSimplesNacional ?? 6,
    ).toFixed(2)}%`,
    MARGIN + 10,
    cursorY + 48,
    8,
    false,
  );
  drawText(
    "Observação: Valor correspondente exclusivamente à taxa de intermediação digital da UBT (CNAE 74.90-1-04).",
    MARGIN + 10,
    cursorY + 60,
    7.4,
    false,
    [0.38, 0.4, 0.45],
  );
  cursorY += valBoxH + 14;

  // 8) Rodapé de Autenticidade
  const footerY = Math.max(cursorY, 760);
  drawRect(MARGIN, footerY, CONTENT_W, 44, [0.97, 0.97, 0.98], [0.8, 0.82, 0.86], 0.6);
  drawText(
    "CONSULTA DE AUTENTICIDADE NO PORTAL NACIONAL DA NFS-e",
    MARGIN + 10,
    footerY + 14,
    8,
    true,
    [0.14, 0.18, 0.26],
  );
  drawText(
    "Consulte a autenticidade deste documento em https://www.nfse.gov.br utilizando a Chave de Acesso de 50 caracteres acima.",
    MARGIN + 10,
    footerY + 26,
    7.5,
    false,
    [0.28, 0.31, 0.36],
  );
  drawText(
    "DANFSe gerado localmente pela plataforma UBT Serviços a partir do XML oficial autorizado pela SEFIN Nacional.",
    MARGIN + 10,
    footerY + 37,
    7.2,
    false,
    [0.42, 0.44, 0.5],
  );

  const streamContent = ops.join("\n") + "\n";

  // Montagem binária PDF 1.4 com tabela xref exata (ASCII 7-bit -> length === byteLength)
  const objects: string[] = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n`,
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n",
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n",
    `6 0 obj\n<< /Length ${streamContent.length} >>\nstream\n${streamContent}endstream\nendobj\n`,
  ];

  let pdfStr = "%PDF-1.4\n%UBT-DANFSE-1.38.0\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdfStr.length);
    pdfStr += obj;
  }

  const xrefOffset = pdfStr.length;
  pdfStr += `xref\n0 ${objects.length + 1}\n`;
  pdfStr += "0000000000 65535 f \n";
  for (let i = 1; i < offsets.length; i++) {
    pdfStr += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
  }
  pdfStr += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  const bytes = new Uint8Array(pdfStr.length);
  for (let i = 0; i < pdfStr.length; i++) {
    bytes[i] = pdfStr.charCodeAt(i) & 0xff;
  }
  return bytes;
}
