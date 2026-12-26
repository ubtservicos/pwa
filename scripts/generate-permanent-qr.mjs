import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import React from "react";
import ReactDOMServer from "react-dom/server";
import { QRCodeSVG } from "qrcode.react";

const TARGET_URL = "https://ubtservicos.vercel.app";
const ERROR_CORRECTION_LEVEL = "H"; // 30% tolerância a danos/impressão
const QUIET_ZONE_MODULES = 4;
const PNG_SIZE = 1200;

const OUT_DIR = path.resolve(process.cwd(), "docs", "materiais-impressos");
const SVG_PATH = path.join(OUT_DIR, "ubt-qr-permanente-producao.svg");
const PNG_PATH = path.join(OUT_DIR, "ubt-qr-permanente-producao-1200px.png");

// CRC32 table for standard PNG chunk checksums
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodeRgbPng(width, height, rgbBuffer) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth 8
  ihdr[9] = 2; // color type 2 (Truecolor RGB)
  ihdr[10] = 0; // compression deflate
  ihdr[11] = 0; // filter adaptive
  ihdr[12] = 0; // non-interlaced

  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type None
    rgbBuffer.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function generate() {
  if (TARGET_URL !== "https://ubtservicos.vercel.app") {
    throw new Error(`Payload inválido: esperado https://ubtservicos.vercel.app, recebido ${TARGET_URL}`);
  }

  const rawSvg = ReactDOMServer.renderToStaticMarkup(
    React.createElement(QRCodeSVG, {
      value: TARGET_URL,
      size: PNG_SIZE,
      level: ERROR_CORRECTION_LEVEL,
      marginSize: QUIET_ZONE_MODULES,
      bgColor: "#FFFFFF",
      fgColor: "#000000",
      title: `UBT Serviços — QR Code Estático Permanente (${TARGET_URL})`,
    }),
  );

  // Garantir xmlns padrão para abertura direta em softwares gráficos (Illustrator, Corel, Figma, browsers)
  const standaloneSvg =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    rawSvg.replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" ');

  const vbMatch = standaloneSvg.match(/viewBox="0 0 (\d+) (\d+)"/);
  if (!vbMatch || vbMatch[1] !== vbMatch[2]) {
    throw new Error("Não foi possível extrair viewBox quadrada do QR SVG.");
  }
  const totalModules = Number(vbMatch[1]);
  const qrPathMatch = standaloneSvg.match(/fill="#000000"\s+d="([^"]+)"/);
  if (!qrPathMatch) {
    throw new Error("Não foi possível extrair o path de módulos pretos (#000000).");
  }

  // Constrói matriz booleana exata totalModules x totalModules (aceita "M4 4h7v1" e "M30,4 h7v1")
  const matrix = Array.from({ length: totalModules }, () => new Uint8Array(totalModules));
  const pathData = qrPathMatch[1];
  const expectedRuns = (pathData.match(/M/g) || []).length;
  const runRegex = /M(\d+)[\s,]+(\d+)\s*h(\d+)\s*v(\d+)/g;
  let match;
  let matchedRuns = 0;
  let darkCount = 0;
  while ((match = runRegex.exec(pathData)) !== null) {
    matchedRuns++;
    const x0 = Number(match[1]);
    const y0 = Number(match[2]);
    const w = Number(match[3]);
    const h = Number(match[4]);
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        matrix[y0 + dy][x0 + dx] = 1;
        darkCount++;
      }
    }
  }
  if (matchedRuns !== expectedRuns || matchedRuns === 0) {
    throw new Error(`Falha ao parsear runs do QR SVG: esperados ${expectedRuns}, parseados ${matchedRuns}.`);
  }

  // Validação estrutural: quiet zone de 4 módulos 100% branca + 3 finder patterns 7x7 nas quinas
  for (let i = 0; i < totalModules; i++) {
    for (let q = 0; q < QUIET_ZONE_MODULES; q++) {
      if (
        matrix[q][i] !== 0 ||
        matrix[totalModules - 1 - q][i] !== 0 ||
        matrix[i][q] !== 0 ||
        matrix[i][totalModules - 1 - q] !== 0
      ) {
        throw new Error("Quiet zone violada na matriz QR.");
      }
    }
  }
  const q = QUIET_ZONE_MODULES;
  const n = totalModules - QUIET_ZONE_MODULES * 2;
  if (
    matrix[q][q] !== 1 ||
    matrix[q][q + n - 1] !== 1 ||
    matrix[q + n - 1][q] !== 1
  ) {
    throw new Error("Finder patterns ausentes na matriz QR.");
  }

  // Rasterização nítida sem anti-aliasing em 1200x1200 (escala inteira centralizada)
  const scale = Math.floor(PNG_SIZE / totalModules);
  const drawnSize = scale * totalModules;
  const offset = Math.floor((PNG_SIZE - drawnSize) / 2);

  const rgb = Buffer.alloc(PNG_SIZE * PNG_SIZE * 3, 0xff); // Fundo branco puro #FFFFFF
  for (let my = 0; my < totalModules; my++) {
    for (let mx = 0; mx < totalModules; mx++) {
      if (matrix[my][mx] === 1) {
        const pxStart = offset + mx * scale;
        const pyStart = offset + my * scale;
        for (let dy = 0; dy < scale; dy++) {
          const rowBase = (pyStart + dy) * PNG_SIZE * 3;
          for (let dx = 0; dx < scale; dx++) {
            const idx = rowBase + (pxStart + dx) * 3;
            rgb[idx] = 0x00;
            rgb[idx + 1] = 0x00;
            rgb[idx + 2] = 0x00;
          }
        }
      }
    }
  }

  const pngBuffer = encodeRgbPng(PNG_SIZE, PNG_SIZE, rgb);

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(SVG_PATH, standaloneSvg, "utf8");
  fs.writeFileSync(PNG_PATH, pngBuffer);

  const svgStat = fs.statSync(SVG_PATH);
  const pngStat = fs.statSync(PNG_PATH);
  if (svgStat.size <= 0 || pngStat.size <= 0) {
    throw new Error("Arquivos QR gerados com tamanho zero.");
  }

  console.log("QR_PAYLOAD=" + TARGET_URL);
  console.log("QR_LEVEL=" + ERROR_CORRECTION_LEVEL + " (30%)");
  console.log("QR_MATRIX=" + n + "x" + n + " (+ quiet zone " + QUIET_ZONE_MODULES + " => " + totalModules + "x" + totalModules + ")");
  console.log("QR_DARK_MODULES=" + darkCount);
  console.log("QR_SVG=" + SVG_PATH + " (" + svgStat.size + " bytes)");
  console.log("QR_PNG=" + PNG_PATH + " (" + pngStat.size + " bytes, " + PNG_SIZE + "x" + PNG_SIZE + "px)");
}

generate();
