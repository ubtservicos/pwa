import type { PizzaCartItem } from "@/lib/pizzaCart";

export type PizzaWizardStep = 1 | 2 | 3 | 4 | 5 | "cart";

export interface PizzaBordaOption {
  id: string;
  nome: string;
  descricao?: string | null;
  preco: number;
  source: "custom_table" | "catalog";
  ordem_exibicao: number;
}

export interface PizzaBebidaOption {
  id: string;
  nome: string;
  volume?: string | null;
  categoria?: string | null;
  preco: number;
  foto_url?: string | null;
  source: "custom_table" | "catalog";
  ordem_exibicao: number;
}

export interface SelectedFlavorEntry {
  entryId: string;
  item_id: string;
  nome: string;
}

export interface PizzaWizardDraftState {
  step: PizzaWizardStep;
  selectedFlavors: SelectedFlavorEntry[];
  drinkQuantities: Record<string, number>;
  cartItems: PizzaCartItem[];
}

export const PIZZA_WIZARD_DRAFT_PREFIX = "ubt_pizza_wizard_v3:";

export function getPizzaWizardDraftKey(prestadorId: string): string {
  return `${PIZZA_WIZARD_DRAFT_PREFIX}${prestadorId}`;
}

export function readPizzaWizardDraft(prestadorId: string): PizzaWizardDraftState | null {
  if (typeof window === "undefined" || !prestadorId) return null;
  try {
    const raw = window.localStorage.getItem(getPizzaWizardDraftKey(prestadorId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PizzaWizardDraftState>;
    if (!parsed || typeof parsed !== "object") return null;
    return {
      step:
        parsed.step === 1 ||
        parsed.step === 2 ||
        parsed.step === 3 ||
        parsed.step === 4 ||
        parsed.step === 5 ||
        parsed.step === "cart"
          ? parsed.step
          : 1,
      selectedFlavors: Array.isArray(parsed.selectedFlavors) ? parsed.selectedFlavors : [],
      drinkQuantities:
        parsed.drinkQuantities && typeof parsed.drinkQuantities === "object"
          ? parsed.drinkQuantities
          : {},
      cartItems: Array.isArray(parsed.cartItems) ? parsed.cartItems : [],
    };
  } catch {
    return null;
  }
}

export function writePizzaWizardDraft(
  prestadorId: string,
  state: PizzaWizardDraftState | null,
): void {
  if (typeof window === "undefined" || !prestadorId) return;
  try {
    const key = getPizzaWizardDraftKey(prestadorId);
    if (
      !state ||
      (state.selectedFlavors.length === 0 &&
        state.cartItems.length === 0 &&
        Object.values(state.drinkQuantities).every((q) => !q || q <= 0))
    ) {
      window.localStorage.removeItem(key);
      return;
    }
    window.localStorage.setItem(key, JSON.stringify(state));
  } catch {
    // Fallback silencioso
  }
}

export function clearPizzaWizardDraft(prestadorId?: string): void {
  if (typeof window === "undefined") return;
  try {
    if (prestadorId) {
      window.localStorage.removeItem(getPizzaWizardDraftKey(prestadorId));
    } else {
      for (let i = window.localStorage.length - 1; i >= 0; i--) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith(PIZZA_WIZARD_DRAFT_PREFIX)) {
          window.localStorage.removeItem(k);
        }
      }
    }
  } catch {
    // Fallback silencioso
  }
}
