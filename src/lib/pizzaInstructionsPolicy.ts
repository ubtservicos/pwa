export const PIZZA_INSTRUCTIONS_MAX_AUTO_ORDERS = 5;

export interface PizzaInstructionStep {
  number: number;
  text: string;
}

export const PIZZA_INSTRUCTION_STEPS: ReadonlyArray<PizzaInstructionStep> = [
  {
    number: 1,
    text: "Escolha todos os sabores que você quer.",
  },
  {
    number: 2,
    text: "Defina o tamanho de cada sabor escolhido.",
  },
  {
    number: 3,
    text: "Organize o que será meio-a-meio e quais serão inteiras do mesmo sabor.",
  },
  {
    number: 4,
    text: "Defina se você quer borda recheada ou não.",
  },
  {
    number: 5,
    text: "Escolha suas bebidas.",
  },
  {
    number: 6,
    text: "Peça para entregar ou retirar no balcão.",
  },
];

export function getPizzaInstructionsSessionKey(userId?: string | null): string {
  const normalized = typeof userId === "string" ? userId.trim() : "";
  return `ubt_pizza_instructions_seen_session_v1:${normalized || "anon"}`;
}

export function shouldAutoOpenPizzaInstructions(
  orderCount: number,
  alreadyShownInSession: boolean,
): boolean {
  if (alreadyShownInSession) return false;
  const safeCount =
    typeof orderCount === "number" && Number.isFinite(orderCount)
      ? Math.max(0, Math.floor(orderCount))
      : 0;
  return safeCount < PIZZA_INSTRUCTIONS_MAX_AUTO_ORDERS;
}

export function readPizzaInstructionsSeenInSession(userId?: string | null): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(getPizzaInstructionsSessionKey(userId)) === "1";
  } catch {
    return false;
  }
}

export function markPizzaInstructionsSeenInSession(userId?: string | null): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(getPizzaInstructionsSessionKey(userId), "1");
  } catch {
    // Fallback silencioso caso sessionStorage esteja indisponível
  }
}
