import * as XLSX from "xlsx";
import { parseBrlNumberInput, roundCurrency2 } from "@/lib/splitPriceCalculator";

export type MenuImportVertical = "pizzas" | "adegas" | "ambulantes" | "pets";
export type MenuImportedItemKind = "sabor" | "borda" | "bebida" | "outro" | "produto";

export interface RawImportedMenuItem {
  nome: string;
  tipo_item: MenuImportedItemKind;
  categoria: string;
  descricao: string;
  volume: string;
  preco_unico: number | null;
  preco_broto: number | null;
  preco_media: number | null;
  preco_grande: number | null;
  preco_familia: number | null;
  confianca: number;
}

export type SpreadsheetFieldKey =
  | "nome"
  | "tipo_item"
  | "categoria"
  | "descricao"
  | "volume"
  | "preco_unico"
  | "preco_broto"
  | "preco_media"
  | "preco_grande"
  | "preco_familia";

export type SpreadsheetColumnMapping = Record<SpreadsheetFieldKey, string | null>;

export interface ParsedSpreadsheetPreview {
  headers: string[];
  rows: Record<string, unknown>[];
  mapping: SpreadsheetColumnMapping;
  items: RawImportedMenuItem[];
  fileName: string;
}

function normalizeHeaderToken(raw: string): string {
  return String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function parseBrPriceCell(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw < 0) return null;
    return roundCurrency2(raw);
  }
  const str = String(raw).trim();
  if (!str || /^[-—]+$/.test(str)) return null;
  const parsed = parseBrlNumberInput(str);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return roundCurrency2(parsed);
}

/**
 * Infere automaticamente qual coluna da planilha corresponde a cada campo canônico.
 */
export function inferSpreadsheetColumnMapping(
  headers: string[],
  vertical: MenuImportVertical,
): SpreadsheetColumnMapping {
  const mapping: SpreadsheetColumnMapping = {
    nome: null,
    tipo_item: null,
    categoria: null,
    descricao: null,
    volume: null,
    preco_unico: null,
    preco_broto: null,
    preco_media: null,
    preco_grande: null,
    preco_familia: null,
  };

  const normalized = headers.map((h) => ({ raw: h, norm: normalizeHeaderToken(h) }));
  const findFirst = (matcher: (norm: string) => boolean): string | null => {
    const found = normalized.find((h) => matcher(h.norm));
    return found ? found.raw : null;
  };

  mapping.nome = findFirst(
    (n) =>
      n === "nome" ||
      n === "produto" ||
      n === "sabor" ||
      n === "item" ||
      n.startsWith("nome ") ||
      n.includes("sabor") ||
      n.includes("produto") ||
      n.includes("item"),
  );

  mapping.tipo_item = findFirst(
    (n) => n === "tipo" || n === "tipo item" || n.startsWith("tipo "),
  );

  mapping.categoria = findFirst(
    (n) =>
      n === "categoria" ||
      n === "grupo" ||
      n === "secao" ||
      n === "subgrupo" ||
      n.includes("categoria") ||
      n.includes("secao") ||
      n.includes("grupo"),
  );

  mapping.descricao = findFirst(
    (n) =>
      n === "descricao" ||
      n === "ingredientes" ||
      n === "observacao" ||
      n === "obs" ||
      n.includes("descri") ||
      n.includes("ingrediente") ||
      n.includes("composicao"),
  );

  mapping.volume = findFirst(
    (n) =>
      n === "volume" ||
      n === "ml" ||
      n === "tamanho" ||
      n === "embalagem" ||
      n.includes("volume") ||
      n.includes("litragem"),
  );

  if (vertical === "pizzas") {
    mapping.preco_broto = findFirst(
      (n) => n === "broto" || n === "p" || n.includes("broto") || n === "preco p" || n === "valor p",
    );
    mapping.preco_media = findFirst(
      (n) => n === "media" || n === "m" || n.includes("media") || n === "preco m" || n === "valor m",
    );
    mapping.preco_grande = findFirst(
      (n) => n === "grande" || n === "g" || n.includes("grande") || n === "preco g" || n === "valor g",
    );
    mapping.preco_familia = findFirst(
      (n) =>
        n === "familia" ||
        n === "gg" ||
        n === "gigante" ||
        n.includes("familia") ||
        n.includes("gigante") ||
        n === "preco gg",
    );
  }

  const usedPriceCols = new Set(
    [mapping.preco_broto, mapping.preco_media, mapping.preco_grande, mapping.preco_familia].filter(
      Boolean,
    ),
  );

  mapping.preco_unico = findFirst(
    (n) =>
      !usedPriceCols.has(
        normalized.find((item) => item.norm === n)?.raw || "",
      ) &&
      (n === "preco" ||
        n === "valor" ||
        n === "preco venda" ||
        n === "preco unico" ||
        n === "valor venda" ||
        n === "preco r" ||
        n === "valor r" ||
        n.startsWith("preco") ||
        n.startsWith("valor")),
  );

  // Fallback para 1ª coluna como nome se nada casou
  if (!mapping.nome && headers.length > 0) {
    mapping.nome = headers[0];
  }

  return mapping;
}

function resolveKindFromRow(
  rawTipo: string,
  rawCategoria: string,
  nome: string,
  vertical: MenuImportVertical,
): MenuImportedItemKind {
  const hay = normalizeHeaderToken(`${rawTipo} ${rawCategoria} ${nome}`);
  if (vertical === "pizzas") {
    if (/\bborda\b|\bbordas\b/.test(hay)) return "borda";
    if (
      /\bbebida\b|\bbebidas\b|\brefrigerante\b|\bsuco\b|\bcerveja\b|\bvinho\b|\bagua\b|\bcoca\b|\bguarana\b|\bfanta\b|\bsprite\b/.test(
        hay,
      )
    ) {
      return "bebida";
    }
    if (/\boutro\b|\boutros\b|\bbombom\b|\bcopo\b|\bdescartav/.test(hay)) return "outro";
    return "sabor";
  }
  if (vertical === "ambulantes" && /\bbebida\b|\bbebidas\b|\bcerveja\b|\bsuco\b|\bagua\b|\brefrigerante\b/.test(hay)) {
    return "bebida";
  }
  return "produto";
}

export function buildImportedItemsFromRows(
  rows: Record<string, unknown>[],
  mapping: SpreadsheetColumnMapping,
  vertical: MenuImportVertical,
): RawImportedMenuItem[] {
  const out: RawImportedMenuItem[] = [];

  for (const row of rows) {
    const rawName = mapping.nome ? String(row[mapping.nome] ?? "").trim() : "";
    if (!rawName || rawName.length < 2) continue;

    const rawTipo = mapping.tipo_item ? String(row[mapping.tipo_item] ?? "").trim() : "";
    const rawCat = mapping.categoria ? String(row[mapping.categoria] ?? "").trim() : "";
    const rawDesc = mapping.descricao ? String(row[mapping.descricao] ?? "").trim() : "";
    const rawVol = mapping.volume ? String(row[mapping.volume] ?? "").trim() : "";

    const tipoItem = resolveKindFromRow(rawTipo, rawCat, rawName, vertical);
    const precoUnico = mapping.preco_unico ? parseBrPriceCell(row[mapping.preco_unico]) : null;
    const precoBroto = mapping.preco_broto ? parseBrPriceCell(row[mapping.preco_broto]) : null;
    const precoMedia = mapping.preco_media ? parseBrPriceCell(row[mapping.preco_media]) : null;
    const precoGrande = mapping.preco_grande ? parseBrPriceCell(row[mapping.preco_grande]) : null;
    const precoFamilia = mapping.preco_familia ? parseBrPriceCell(row[mapping.preco_familia]) : null;

    out.push({
      nome: rawName.replace(/\s+/g, " ").trim(),
      tipo_item: tipoItem,
      categoria: rawCat,
      descricao: rawDesc,
      volume: rawVol,
      preco_unico:
        vertical === "pizzas" && tipoItem === "sabor"
          ? precoGrande === null && precoBroto === null && precoMedia === null && precoFamilia === null
            ? precoUnico
            : null
          : precoUnico ?? precoGrande,
      preco_broto: vertical === "pizzas" && tipoItem === "sabor" ? precoBroto : null,
      preco_media: vertical === "pizzas" && tipoItem === "sabor" ? precoMedia : null,
      preco_grande:
        vertical === "pizzas" && tipoItem === "sabor"
          ? precoGrande ?? precoUnico
          : null,
      preco_familia: vertical === "pizzas" && tipoItem === "sabor" ? precoFamilia : null,
      confianca: 1,
    });
  }

  return out;
}

/**
 * Faz o parse de CSV brasileiro (detectando separador `;` vs `,` e aspas) em matriz de linhas.
 */
export function parseDelimitedCsvText(csvText: string): {
  headers: string[];
  rows: Record<string, unknown>[];
} {
  const cleanText = String(csvText || "").replace(/^\uFEFF/, "").trim();
  if (!cleanText) return { headers: [], rows: [] };

  const lines = cleanText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return { headers: [], rows: [] };

  const firstLine = lines[0];
  const semiCount = (firstLine.match(/;/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const delimiter = semiCount >= commaCount && semiCount > 0 ? ";" : ",";

  const splitCsvLine = (line: string): string[] => {
    const cells: string[] = [];
    let current = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        cells.push(current.trim());
        current = "";
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells;
  };

  const headers = splitCsvLine(lines[0]).map((h, idx) => h || `Coluna ${idx + 1}`);
  const rows: Record<string, unknown>[] = [];
  for (let i = 1; i < lines.length; i++) {
    const vals = splitCsvLine(lines[i]);
    if (vals.every((v) => !v)) continue;
    const obj: Record<string, unknown> = {};
    headers.forEach((h, idx) => {
      obj[h] = vals[idx] ?? "";
    });
    rows.push(obj);
  }
  return { headers, rows };
}

/**
 * Lê um ArrayBuffer de arquivo `.xlsx`, `.xls` ou `.csv` e retorna headers, linhas, mapeamento e itens.
 */
export function parseMenuSpreadsheetBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  vertical: MenuImportVertical,
): ParsedSpreadsheetPreview {
  const isCsv = /\.csv$/i.test(fileName);
  let headers: string[] = [];
  let rows: Record<string, unknown>[] = [];

  if (isCsv) {
    const text = new TextDecoder("utf-8").decode(new Uint8Array(buffer));
    const parsedCsv = parseDelimitedCsvText(text);
    headers = parsedCsv.headers;
    rows = parsedCsv.rows;
  } else {
    const workbook = XLSX.read(buffer, { type: "array" });
    const firstSheetName = workbook.SheetNames[0];
    if (firstSheetName) {
      const sheet = workbook.Sheets[firstSheetName];
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        defval: "",
        blankrows: false,
      });
      if (matrix.length > 0) {
        headers = (matrix[0] || []).map((cell, idx) => {
          const clean = String(cell ?? "").trim();
          return clean || `Coluna ${idx + 1}`;
        });
        for (let r = 1; r < matrix.length; r++) {
          const rowArr = matrix[r] || [];
          if (rowArr.every((v) => String(v ?? "").trim() === "")) continue;
          const obj: Record<string, unknown> = {};
          headers.forEach((h, idx) => {
            obj[h] = rowArr[idx] ?? "";
          });
          rows.push(obj);
        }
      }
    }
  }

  const mapping = inferSpreadsheetColumnMapping(headers, vertical);
  const items = buildImportedItemsFromRows(rows, mapping, vertical);
  return { headers, rows, mapping, items, fileName };
}

/**
 * Gera um Workbook SheetJS modelo específico para a vertical escolhida com 2 exemplos reais.
 */
export function buildMenuTemplateWorkbook(vertical: MenuImportVertical): XLSX.WorkBook {
  let sheetRows: Record<string, string | number>[];
  let sheetName: string;

  if (vertical === "pizzas") {
    sheetName = "Cardapio_Pizzas";
    sheetRows = [
      {
        Nome: "Calabresa",
        Tipo: "Sabor",
        Categoria: "Tradicionais",
        Ingredientes: "Muçarela, calabresa fatiada e cebola",
        Volume: "",
        Broto: 38.0,
        Média: 48.0,
        Grande: 58.0,
        Família: 74.0,
        Preço: "",
      },
      {
        Nome: "Coca-Cola",
        Tipo: "Bebida",
        Categoria: "Refrigerante",
        Ingredientes: "",
        Volume: "2L",
        Broto: "",
        Média: "",
        Grande: "",
        Família: "",
        Preço: 14.0,
      },
    ];
  } else if (vertical === "adegas") {
    sheetName = "Cardapio_Adegas";
    sheetRows = [
      {
        Nome: "Heineken 600ml",
        Categoria: "Cervejas",
        Volume: "600ml",
        Descrição: "Cerveja Puro Malte garrafa retornável",
        Preço: 15.9,
      },
      {
        Nome: "Red Bull Tradicional 250ml",
        Categoria: "Não Alcoólicos",
        Volume: "250ml",
        Descrição: "Energético lata gelada",
        Preço: 12.5,
      },
    ];
  } else if (vertical === "pets") {
    sheetName = "Catalogo_Pets";
    sheetRows = [
      {
        Nome: "Ração Golden Fórmula Cães Adultos Frango e Arroz 15kg",
        Categoria: "Ração Seca",
        Volume: "15kg",
        Descrição: "Ração Premium Especial para cães adultos",
        Preço: 169.9,
      },
      {
        Nome: "Areia Sanitária Higiênica Biodegradável 4kg",
        Categoria: "Higiene & Areia",
        Volume: "4kg",
        Descrição: "Granulado fino com controle de odor para gatos",
        Preço: 39.9,
      },
    ];
  } else {
    sheetName = "Cardapio_Ambulantes";
    sheetRows = [
      {
        Nome: "Água de Coco Gelada",
        Categoria: "Bebidas",
        Volume: "500ml",
        Descrição: "Coco verde natural gelado na hora",
        Preço: 12.0,
      },
      {
        Nome: "Porção de Batata Frita",
        Categoria: "Porções",
        Volume: "400g",
        Descrição: "Batata crocante com sal e orégano",
        Preço: 34.9,
      },
    ];
  }

  const ws = XLSX.utils.json_to_sheet(sheetRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  return wb;
}

export function downloadMenuTemplateXlsx(vertical: MenuImportVertical): void {
  const wb = buildMenuTemplateWorkbook(vertical);
  const fileName =
    vertical === "pizzas"
      ? "modelo-cardapio-pizzas-ubt.xlsx"
      : vertical === "adegas"
        ? "modelo-cardapio-adegas-ubt.xlsx"
        : vertical === "pets"
          ? "modelo-catalogo-pets-ubt.xlsx"
          : "modelo-cardapio-ambulantes-ubt.xlsx";
  XLSX.writeFile(wb, fileName);
}
