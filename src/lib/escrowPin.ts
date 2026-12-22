import { supabase } from "@/lib/supabase";

export const ESCROW_MAX_PIN_ATTEMPTS = 5;

export type EscrowServiceVertical = "mototaxi" | "carro" | "ambulante";

export interface EscrowStateLike {
  status?: string | null;
  payment_status?: string | null;
  repasse_liberado?: boolean | null;
  delivery_pin?: string | null;
  pin_attempts?: number | null;
}

/**
 * Retorna true quando o pagamento foi confirmado em escrow (paid_held)
 * e ainda aguarda validação do PIN de 4 dígitos para liberar o repasse.
 */
export function isEscrowPaymentHeld(record?: EscrowStateLike | null): boolean {
  if (!record) return false;
  const status = String(record.status || "").trim().toLowerCase();
  const paymentStatus = String(record.payment_status || "").trim().toLowerCase();
  if (status === "cancelled" || status === "paid") return false;
  if (record.repasse_liberado === true) return false;
  return paymentStatus === "paid_held";
}

/**
 * Retorna true quando o pagamento/repasse já está efetivamente liberado.
 * Preserva 100% de compatibilidade retroativa com registros históricos
 * (anteriores à v1.57.0) que têm status === 'paid' e payment_status vazio.
 */
export function isEscrowPaymentReleased(record?: EscrowStateLike | null): boolean {
  if (!record) return false;
  if (record.repasse_liberado === true) return true;
  const status = String(record.status || "").trim().toLowerCase();
  const paymentStatus = String(record.payment_status || "").trim().toLowerCase();
  return status === "paid" && paymentStatus !== "paid_held";
}

export function sanitizeEscrowPinInput(raw: string): string {
  return String(raw || "").replace(/\D/g, "").slice(0, 4);
}

export function formatEscrowPinRpcError(
  errorCode?: string | null,
  remainingAttempts?: number | null,
): string {
  const code = String(errorCode || "").trim().toLowerCase();
  if (code === "invalid_pin_format") {
    return "Digite exatamente os 4 números do PIN informado pelo cliente.";
  }
  if (code === "invalid_pin") {
    if (typeof remainingAttempts === "number" && remainingAttempts > 0) {
      return `PIN incorreto. Confira os 4 dígitos com o cliente (${remainingAttempts} ${
        remainingAttempts === 1 ? "tentativa restante" : "tentativas restantes"
      }).`;
    }
    return "PIN incorreto. Confira os 4 dígitos no celular do cliente e tente novamente.";
  }
  if (code === "pin_locked") {
    return "Limite de 5 tentativas de PIN atingido. Acione o Suporte UBT para validação assistida ou liberação administrativa.";
  }
  if (code === "payment_not_confirmed") {
    return "O pagamento ainda não foi confirmado pelo Mercado Pago. Aguarde a confirmação antes de validar o PIN.";
  }
  if (code === "ride_cancelled" || code === "order_cancelled") {
    return "Este atendimento foi cancelado e não pode ser liberado via PIN.";
  }
  if (code === "ride_not_found" || code === "order_not_found") {
    return "Atendimento não encontrado. Recarregue a tela e tente novamente.";
  }
  return "Não foi possível validar o PIN agora. Tente novamente em instantes.";
}

/**
 * Disparo assíncrono e não-bloqueante da NFS-e após liberação confirmada via PIN.
 * Jamais impede a conclusão do atendimento se houver indisponibilidade fiscal.
 */
export async function dispatchNfseAfterPinRelease(
  categoria: "mototaxi" | "carros" | "ambulantes",
  pedidoId: string,
): Promise<void> {
  if (!pedidoId) return;
  try {
    await supabase.functions.invoke("nfse-order-dispatch", {
      body: {
        categoria,
        pedido_id: pedidoId,
      },
    });
  } catch (err) {
    console.warn(`[escrowPin] Non-blocking nfse-order-dispatch (${categoria}) failed:`, err);
  }
}
