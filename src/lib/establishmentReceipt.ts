export interface ExtratoOrderItem {
  nome: string;
  quantidade: number;
  preco_unitario: number;
  subtotal: number;
  temperatura?: string | null;
}

export interface ExtratoNfseInfo {
  id: string;
  status: string;
  numero_nfse?: string | null;
  chave_acesso?: string | null;
  danfse_pdf_path?: string | null;
}

export interface ExtratoReceiptOrder {
  id: string;
  total: number;
  subtotal?: number | null;
  taxa_entrega?: number | null;
  payment_method?: string | null;
  status?: string | null;
  modalidade?: string | null;
  endereco_entrega?: string | null;
  created_at: string;
  customer_name?: string | null;
  customer_phone?: string | null;
  items?: ExtratoOrderItem[];
  nfse?: ExtratoNfseInfo | null;
}

function fmtMoney(val?: number | null): string {
  const num = Number(val || 0);
  return `R$ ${(Number.isFinite(num) ? num : 0).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function normalizeBrazilWhatsAppDigits(raw?: string | null): string | null {
  const digits = String(raw || "").replace(/\D+/g, "");
  if (!digits) return null;
  if (digits.length === 10 || digits.length === 11) {
    return `55${digits}`;
  }
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) {
    return digits;
  }
  if (digits.length >= 10 && digits.length <= 15) {
    return digits;
  }
  return null;
}

export function formatPaymentMethodLabel(raw?: string | null): string {
  const norm = String(raw || "").toLowerCase();
  if (!norm) return "Pago via UBT";
  if (norm.includes("pix")) return "PIX";
  if (norm.includes("card") || norm.includes("credit") || norm.includes("cartao")) {
    return "Cartão de Crédito";
  }
  return raw || "Pago via UBT";
}

export function buildOrderReceiptText(
  order: ExtratoReceiptOrder,
  storeName: string,
  nfseSignedUrl?: string | null,
): string {
  const shortId = order.id.slice(0, 8).toUpperCase();
  const dateBr = new Date(order.created_at).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "short",
    timeStyle: "short",
  });
  const subtotalVal =
    order.subtotal !== null && order.subtotal !== undefined
      ? Number(order.subtotal)
      : Math.max(0, Number(order.total || 0) - Number(order.taxa_entrega || 0));
  const freteVal = Number(order.taxa_entrega || 0);
  const totalVal = Number(order.total || 0);

  const lines: string[] = [
    `========================================`,
    `RECIBO DO PEDIDO #${shortId}`,
    `${storeName || "Estabelecimento UBT"}`,
    `========================================`,
    `Data/Hora: ${dateBr}`,
    `Cliente: ${order.customer_name || "Cliente UBT"}`,
    `Modalidade: ${order.modalidade === "retirada" ? "Retirada no balcão" : "Entrega"}`,
    `Pagamento: ${formatPaymentMethodLabel(order.payment_method)}`,
  ];

  if (order.modalidade !== "retirada" && order.endereco_entrega) {
    lines.push(`Endereço: ${order.endereco_entrega}`);
  }

  lines.push(`----------------------------------------`);
  lines.push(`ITENS DO PEDIDO:`);

  const items = order.items || [];
  if (items.length === 0) {
    lines.push(`- Pedido completo #${shortId}`);
  } else {
    for (const it of items) {
      const tempLabel =
        it.temperatura === "gelada"
          ? " (Gelada)"
          : it.temperatura === "natural"
            ? " (Natural)"
            : "";
      lines.push(
        `- ${it.quantidade}x ${it.nome}${tempLabel} — ${fmtMoney(
          it.subtotal || it.preco_unitario * it.quantidade,
        )}`,
      );
    }
  }

  lines.push(`----------------------------------------`);
  lines.push(`Subtotal produtos: ${fmtMoney(subtotalVal)}`);
  lines.push(`Taxa de entrega: ${fmtMoney(freteVal)}`);
  lines.push(`TOTAL PAGO: ${fmtMoney(totalVal)}`);

  if (order.nfse?.status === "authorized") {
    lines.push(`----------------------------------------`);
    lines.push(
      `NFS-e Autorizada${order.nfse.numero_nfse ? ` Nº ${order.nfse.numero_nfse}` : ""}`,
    );
    if (order.nfse.chave_acesso) {
      lines.push(`Chave: ${order.nfse.chave_acesso}`);
    }
    if (nfseSignedUrl) {
      lines.push(`PDF DANFSe: ${nfseSignedUrl}`);
    }
  }

  lines.push(`========================================`);
  lines.push(`Obrigado pela preferência! — UBT Serviços`);
  return lines.join("\n");
}

export function buildOrderReceiptWhatsAppUrl(opts: {
  phone?: string | null;
  storeName: string;
  order: ExtratoReceiptOrder;
  nfseSignedUrl?: string | null;
}): string | null {
  const digits = normalizeBrazilWhatsAppDigits(opts.phone);
  if (!digits) return null;

  const { order, storeName, nfseSignedUrl } = opts;
  const shortId = order.id.slice(0, 8).toUpperCase();
  const dateBr = new Date(order.created_at).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "short",
    timeStyle: "short",
  });
  const subtotalVal =
    order.subtotal !== null && order.subtotal !== undefined
      ? Number(order.subtotal)
      : Math.max(0, Number(order.total || 0) - Number(order.taxa_entrega || 0));
  const freteVal = Number(order.taxa_entrega || 0);
  const totalVal = Number(order.total || 0);

  const itemsText =
    order.items && order.items.length > 0
      ? order.items
          .map((it) => {
            const temp =
              it.temperatura === "gelada"
                ? " (Gelada)"
                : it.temperatura === "natural"
                  ? " (Natural)"
                  : "";
            return `• ${it.quantidade}x ${it.nome}${temp} — ${fmtMoney(
              it.subtotal || it.preco_unitario * it.quantidade,
            )}`;
          })
          .join("\n")
      : `• Pedido #${shortId}`;

  const msgLines = [
    `Olá${order.customer_name ? `, ${order.customer_name}` : ""}! Aqui é da *${storeName || "Adega UBT"}* 👋`,
    `Segue o recibo do seu pedido *#${shortId}* (${dateBr}):`,
    "",
    itemsText,
    "",
    `Subtotal: ${fmtMoney(subtotalVal)}`,
    `Frete: ${fmtMoney(freteVal)}`,
    `*Total pago:* ${fmtMoney(totalVal)} (${formatPaymentMethodLabel(order.payment_method)})`,
  ];

  if (order.nfse?.status === "authorized") {
    msgLines.push("");
    msgLines.push(
      `🧾 *NFS-e Autorizada*${order.nfse.numero_nfse ? ` Nº ${order.nfse.numero_nfse}` : ""}`,
    );
    if (order.nfse.chave_acesso) {
      msgLines.push(`Chave: ${order.nfse.chave_acesso}`);
    }
    if (nfseSignedUrl) {
      msgLines.push(`Link da NFS-e (PDF): ${nfseSignedUrl}`);
    }
  }

  msgLines.push("", "Obrigado por comprar pela UBT Serviços!");
  return `https://wa.me/${digits}?text=${encodeURIComponent(msgLines.join("\n"))}`;
}

export function downloadOrderReceiptTextFile(
  order: ExtratoReceiptOrder,
  storeName: string,
  nfseSignedUrl?: string | null,
): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const content = buildOrderReceiptText(order, storeName, nfseSignedUrl);
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `recibo-pedido-${order.id.slice(0, 8).toLowerCase()}.txt`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
