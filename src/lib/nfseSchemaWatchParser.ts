export const GOVBR_ORIGIN = "https://www.gov.br";
export const GOVBR_PROD_RESTRITA_URL =
  "https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/producao-restrita";
export const GOVBR_DOC_ATUAL_URL =
  "https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual";

export interface ParsedGovBrSchemaInfo {
  govHmlVersion: string | null;
  govHmlDate: string | null;
  govHmlUrl: string | null;
  govProdVersion: string | null;
  govProdDate: string | null;
  govProdUrl: string | null;
}

interface ExtractedAnchor {
  href: string;
  absUrl: string;
  text: string;
}

export function compareSemverPair(a: string, b: string): number {
  const pa = a.split(".").map((n) => parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function toAbsoluteGovBrUrl(rawHref: string, fallbackBase: string): string {
  const clean = String(rawHref || "").trim();
  if (!clean) return fallbackBase;
  if (/^https?:\/\//i.test(clean)) return clean;
  if (clean.startsWith("//")) return `https:${clean}`;
  if (clean.startsWith("/")) return `${GOVBR_ORIGIN}${clean}`;
  try {
    return new URL(clean, fallbackBase).toString();
  } catch {
    return fallbackBase;
  }
}

function extractAnchors(html: string, fallbackBase: string): ExtractedAnchor[] {
  const anchors: ExtractedAnchor[] = [];
  const regex = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const m of html.matchAll(regex)) {
    const href = m[1] || "";
    const text = (m[2] || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    anchors.push({
      href,
      absUrl: toAbsoluteGovBrUrl(href, fallbackBase),
      text,
    });
  }
  return anchors;
}

function normalizeVersion(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const normalized = raw.trim().replace(/[-_]/g, ".");
  return /^\d+\.\d{2}$/.test(normalized) ? normalized : null;
}

function extractVersionAndDate(input: string): { version: string | null; date: string | null } {
  const verMatch =
    input.match(/(?:^|[^a-z0-9])v(?:ers[aã]o[\s._-]*)?(\d+[._-]\d{2})(?!\d)/i) ||
    input.match(/vers[aã]o\s+(\d+\.\d{2})(?!\d)/i);
  const dateMatch = input.match(/(20\d{2}[01]\d[0-3]\d)/);
  return {
    version: normalizeVersion(verMatch?.[1]),
    date: dateMatch?.[1] ?? null,
  };
}

/**
 * Parser resiliente para o portal oficial gov.br/nfse (Produção Restrita e Produção Oficial).
 * Aceita URLs relativas (`/nfse/...`) ou absolutas (`https://www.gov.br/...`),
 * separadores `.` ou `-` (`v1.02` / `v1-02`), sufixo opcional `/@@download/file`
 * e fallback no texto âncora (`NFSe-ESQUEMAS_XSD-v1.02`, `Anexo I ... versão 1.02`).
 */
export function parseGovBrSchemaInfo(
  hmlHtml: string,
  prodHtml: string,
): ParsedGovBrSchemaInfo {
  // 1) Produção Oficial (Documentação Atual)
  const prodAnchors = extractAnchors(prodHtml, GOVBR_DOC_ATUAL_URL);
  const prodCandidates: Array<{ version: string; date: string | null; url: string; priority: number }> = [];

  for (const a of prodAnchors) {
    const combined = `${a.href} ${a.text}`;
    const isXsdZip =
      /esquemas[-_]?xsd/i.test(combined) &&
      (/\.zip(?:\b|\/|$)/i.test(a.href) || /ESQUEMAS[_-]?XSD/i.test(a.text));
    const isAnexoDps =
      /anexo[_-]?i\b/i.test(combined) && /dps[_-]?nfse/i.test(combined);

    if (!isXsdZip && !isAnexoDps) continue;

    const fromHref = extractVersionAndDate(a.href);
    const fromText = extractVersionAndDate(a.text);
    const version = fromHref.version || fromText.version;
    const date = fromHref.date || fromText.date;
    if (version) {
      prodCandidates.push({
        version,
        date,
        url: a.absUrl,
        priority: isXsdZip ? 2 : 1,
      });
    }
  }

  // Fallback regex direto no HTML bruto (caso o portal renderize URL fora de <a>)
  for (const m of prodHtml.matchAll(
    /((?:https?:\/\/www\.gov\.br)?\/[^\s"'<>]*esquemas[-_]?xsd[-_]?v?(\d+[._-]\d{2})(?:[-_](20\d{6}))?\.zip(?:\/@@download\/file)?)/gi,
  )) {
    const version = normalizeVersion(m[2]);
    if (version) {
      prodCandidates.push({
        version,
        date: m[3] ?? null,
        url: toAbsoluteGovBrUrl(m[1], GOVBR_DOC_ATUAL_URL),
        priority: 2,
      });
    }
  }

  prodCandidates.sort((a, b) => {
    const vDiff = compareSemverPair(a.version, b.version);
    if (vDiff !== 0) return vDiff;
    const pDiff = a.priority - b.priority;
    if (pDiff !== 0) return pDiff;
    return (a.date || "").localeCompare(b.date || "");
  });

  const latestProd = prodCandidates[prodCandidates.length - 1] ?? null;

  // 2) Produção Restrita (Homologação)
  const hmlAnchors = extractAnchors(hmlHtml, GOVBR_PROD_RESTRITA_URL);
  let hmlZipUrl: string | null = null;
  let hmlZipDate: string | null = null;
  let hmlZipVersion: string | null = null;
  const hmlVersionCandidates: Array<{ version: string; date: string | null; priority: number }> = [];

  for (const a of hmlAnchors) {
    const combined = `${a.href} ${a.text}`;
    const isHmlXsdZip =
      /esquemas[-_]?xsd/i.test(combined) &&
      (/\.zip(?:\b|\/|$)/i.test(a.href) || /esquemas\s+xsd/i.test(a.text));
    const isAnexoDps =
      /anexo[_-]?i\b/i.test(combined) && /dps[_-]?nfse/i.test(combined);

    const fromHref = extractVersionAndDate(a.href);
    const fromText = extractVersionAndDate(a.text);
    const version = fromHref.version || fromText.version;
    const date = fromHref.date || fromText.date;

    if (isHmlXsdZip) {
      if (!hmlZipDate || (date && date >= hmlZipDate)) {
        hmlZipUrl = a.absUrl;
        hmlZipDate = date || hmlZipDate;
        if (version) hmlZipVersion = version;
      }
      if (version) {
        hmlVersionCandidates.push({ version, date, priority: 2 });
      }
    } else if (isAnexoDps && version) {
      hmlVersionCandidates.push({ version, date, priority: 1 });
    }
  }

  // Fallback regex direto no HTML bruto para Produção Restrita
  for (const m of hmlHtml.matchAll(
    /((?:https?:\/\/www\.gov\.br)?\/[^\s"'<>]*esquemas[-_]?xsd[-_]?producao[-_]?restrita(?:[-_]?v?(\d+[._-]\d{2}))?(?:[-_](20\d{6}))?\.zip(?:\/@@download\/file)?)/gi,
  )) {
    const version = normalizeVersion(m[2]);
    const date = m[3] ?? null;
    if (!hmlZipUrl) hmlZipUrl = toAbsoluteGovBrUrl(m[1], GOVBR_PROD_RESTRITA_URL);
    if (date && (!hmlZipDate || date >= hmlZipDate)) hmlZipDate = date;
    if (version) {
      hmlZipVersion = version;
      hmlVersionCandidates.push({ version, date, priority: 2 });
    }
  }

  hmlVersionCandidates.sort((a, b) => {
    const vDiff = compareSemverPair(a.version, b.version);
    if (vDiff !== 0) return vDiff;
    const pDiff = a.priority - b.priority;
    if (pDiff !== 0) return pDiff;
    return (a.date || "").localeCompare(b.date || "");
  });

  const bestHml = hmlVersionCandidates[hmlVersionCandidates.length - 1] ?? null;
  const govHmlVersion = hmlZipVersion || bestHml?.version || latestProd?.version || null;
  const govHmlDate = hmlZipDate || bestHml?.date || null;

  return {
    govHmlVersion,
    govHmlDate,
    govHmlUrl: hmlZipUrl || GOVBR_PROD_RESTRITA_URL,
    govProdVersion: latestProd?.version ?? null,
    govProdDate: latestProd?.date ?? null,
    govProdUrl: latestProd?.url ?? GOVBR_DOC_ATUAL_URL,
  };
}
