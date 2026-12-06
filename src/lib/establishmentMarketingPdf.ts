import { jsPDF } from "jspdf";

export interface EstablishmentDisplayPdfOptions {
  nomeFantasia: string;
  codigoApadrinhamento: string;
  referralUrl: string;
  qrDataUrl?: string | null;
}

export function buildEstablishmentDisplayPdfFilename(nomeFantasia: string): string {
  const slug =
    String(nomeFantasia || "estabelecimento")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "estabelecimento";
  return `ubt-display-balcao-${slug}.pdf`;
}

/**
 * Gera um Display de Balcão / Cartaz A4 pronto para impressão em identidade Dark Gamer/Bet
 * (#09090B + #00E676) com o Nome Fantasia e o QR Code real embutido.
 */
export function exportEstablishmentDisplayPdf(opts: EstablishmentDisplayPdfOptions): string {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();

  // Fundo escuro integral (#09090B)
  doc.setFillColor(9, 9, 11);
  doc.rect(0, 0, pageW, pageH, "F");

  // Moldura neon externa (#00E676)
  doc.setDrawColor(0, 230, 118);
  doc.setLineWidth(1.4);
  doc.roundedRect(12, 12, pageW - 24, pageH - 24, 8, 8, "S");

  // Faixa superior
  doc.setFillColor(18, 18, 21);
  doc.roundedRect(22, 22, pageW - 44, 24, 5, 5, "F");
  doc.setTextColor(0, 230, 118);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text("UBT SERVICOS • ESTABELECIMENTO PARCEIRO OFICIAL", pageW / 2, 37, {
    align: "center",
  });

  // Nome Fantasia
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(26);
  const titleLines = doc.splitTextToSize(opts.nomeFantasia || "Estabelecimento Parceiro", pageW - 44);
  doc.text(titleLines, pageW / 2, 66, { align: "center" });

  // Chamada principal
  const afterTitleY = 66 + titleLines.length * 11 + 4;
  doc.setTextColor(0, 230, 118);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  const ctaLines = doc.splitTextToSize(
    "Peca ou cadastre-se na UBT Servicos pelo nosso QR Code",
    pageW - 50,
  );
  doc.text(ctaLines, pageW / 2, afterTitleY, { align: "center" });

  // Caixa branca central para leitura perfeita do QR Code em qualquer câmera
  const qrBoxSize = 104;
  const qrBoxX = (pageW - qrBoxSize) / 2;
  const qrBoxY = afterTitleY + ctaLines.length * 8 + 10;

  doc.setFillColor(255, 255, 255);
  doc.roundedRect(qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 6, 6, "F");

  if (opts.qrDataUrl && opts.qrDataUrl.startsWith("data:image/")) {
    doc.addImage(opts.qrDataUrl, "PNG", qrBoxX + 7, qrBoxY + 7, qrBoxSize - 14, qrBoxSize - 14);
  } else {
    doc.setTextColor(9, 9, 11);
    doc.setFontSize(11);
    doc.text("QR CODE OFICIAL UBT", pageW / 2, qrBoxY + qrBoxSize / 2, { align: "center" });
  }

  // Rodapé com link oficial e código
  const footerY = qrBoxY + qrBoxSize + 18;
  doc.setFillColor(18, 18, 21);
  doc.roundedRect(24, footerY, pageW - 48, 30, 5, 5, "F");

  doc.setTextColor(161, 161, 170);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text("Aponte a camera do celular ou acesse diretamente:", pageW / 2, footerY + 10, {
    align: "center",
  });

  doc.setTextColor(0, 230, 118);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text(opts.referralUrl, pageW / 2, footerY + 20, { align: "center" });

  doc.setTextColor(113, 113, 122);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(
    `Codigo de apadrinhamento: ${opts.codigoApadrinhamento}  •  Ubatuba / SP`,
    pageW / 2,
    pageH - 20,
    { align: "center" },
  );

  const fileName = buildEstablishmentDisplayPdfFilename(opts.nomeFantasia);
  doc.save(fileName);
  return fileName;
}
