/**
 * Tradutor canônico 100% PT-BR para status de pedidos, entregas e serviços na UBT.
 * Garante que nenhum status técnico em inglês (ex.: `out_for_delivery`, `preparing`, `ready_for_pickup`)
 * apareça cru na interface do cliente, estabelecimento, entregador ou admin.
 */
export function formatOrderStatusPtBr(status?: string | null): string {
  const normalized = String(status || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_");

  switch (normalized) {
    case "pending":
    case "awaiting_payment":
    case "aguardando_pagamento":
    case "unpaid":
      return "Aguardando pagamento";
    case "confirmed":
    case "paid":
    case "approved":
      return "Confirmado";
    case "preparing":
    case "in_preparation":
    case "em_preparo":
      return "Em preparo";
    case "ready":
    case "ready_for_pickup":
    case "pronto":
      return "Pronto";
    case "out_for_delivery":
    case "in_delivery":
    case "dispatched":
    case "in_route":
    case "saiu_para_entrega":
      return "Saiu para entrega";
    case "delivered":
    case "completed":
    case "entregue":
      return "Entregue";
    case "cancelled":
    case "canceled":
    case "cancelado":
      return "Cancelado";
    case "searching":
      return "Buscando";
    case "accepted":
      return "Aceito";
    case "arriving":
      return "Chegando";
    case "in_progress":
      return "Em andamento";
    case "pending_confirm":
      return "Aguardando confirmação";
    case "aguardando":
      return "Aguardando";
    case "assigned":
      return "Designado";
    case "rejected":
      return "Recusado";
    case "refunded":
      return "Estornado";
    default: {
      if (!normalized) return "Aguardando";
      const clean = normalized.replace(/_/g, " ");
      return clean.charAt(0).toUpperCase() + clean.slice(1);
    }
  }
}
