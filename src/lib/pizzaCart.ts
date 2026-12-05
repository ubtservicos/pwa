import type { PizzaTamanhoKey } from "@/lib/pizzasCatalog";

export interface PizzaStoreSummary {
  user_id: string;
  nome_fantasia: string;
  rua?: string | null;
  numero?: string | null;
  bairro?: string | null;
  cidade?: string | null;
  latitude: number | null;
  longitude: number | null;
  online: boolean;
  aceita_entrega: boolean;
  aceita_retirada: boolean;
  taxa_entrega: number;
  aviso_frete_ativo: boolean;
  horario_funcionamento?: string | null;
  tempo_medio_preparo_min: number;
  permite_meio_a_meio: boolean;
  tamanhos_ativos: PizzaTamanhoKey[];
  multiplicador_broto: number;
  multiplicador_media: number;
  multiplicador_familia: number;
}

export interface PizzaCartItem {
  cart_key: string;
  tipo_item: "pizza" | "bebida";
  tamanho: PizzaTamanhoKey | null;
  is_meio_a_meio: boolean;
  sabor_1_id: string;
  sabor_1_nome: string;
  sabor_1_preco: number;
  sabor_2_id: string | null;
  sabor_2_nome: string | null;
  sabor_2_preco: number | null;
  winning_half: 1 | 2 | "equal" | null;
  borda_id: string | null;
  borda_nome: string | null;
  borda_preco: number;
  quantidade: number;
  preco_unitario: number;
}

export interface PizzaCartState {
  prestador_id: string;
  store: PizzaStoreSummary;
  items: PizzaCartItem[];
}

export const PIZZA_CART_STORAGE_KEY = "ubt_pizza_cart";

export function calculatePizzaDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(2));
}

export function formatPizzaDistanceKm(km: number | null | undefined): string {
  if (km === null || km === undefined || !Number.isFinite(km)) return "Distância indisponível";
  if (km < 1) return `${Math.max(50, Math.round(km * 1000))} m`;
  return `${km.toFixed(1).replace(".", ",")} km`;
}

export function formatPizzaStoreAddress(store: Partial<PizzaStoreSummary> | null | undefined): string {
  if (!store) return "Ubatuba, SP";
  const street = [store.rua, store.numero].filter(Boolean).join(", ");
  const loc = [store.bairro, store.cidade || "Ubatuba"].filter(Boolean).join(" — ");
  return [street, loc].filter(Boolean).join(" • ") || "Ubatuba, SP";
}

export function getStoreSizeMultiplier(
  store: Pick<PizzaStoreSummary, "multiplicador_broto" | "multiplicador_media" | "multiplicador_familia">,
  tamanho: PizzaTamanhoKey,
): number {
  if (tamanho === "broto") return Number(store.multiplicador_broto || 0.65);
  if (tamanho === "media") return Number(store.multiplicador_media || 0.85);
  if (tamanho === "familia") return Number(store.multiplicador_familia || 1.25);
  return 1.0;
}

export function readPizzaCart(): PizzaCartState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(PIZZA_CART_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PizzaCartState;
    if (!parsed || !parsed.prestador_id || !Array.isArray(parsed.items)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writePizzaCart(cart: PizzaCartState | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!cart || cart.items.length === 0) {
      window.sessionStorage.removeItem(PIZZA_CART_STORAGE_KEY);
      return;
    }
    window.sessionStorage.setItem(PIZZA_CART_STORAGE_KEY, JSON.stringify(cart));
  } catch {
    // Fallback silencioso
  }
}

export function clearPizzaCart(): void {
  writePizzaCart(null);
}
