import type { AdegaSecaoKey } from "@/lib/adegasCatalog";

export interface AdegaStoreSummary {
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
}

export interface AdegaCartItem {
  item_id: string;
  nome: string;
  marca: string;
  secao: AdegaSecaoKey;
  preco_unitario: number;
  quantidade: number;
  proibido_menores: boolean;
}

export interface AdegaCartState {
  prestador_id: string;
  store: AdegaStoreSummary;
  items: AdegaCartItem[];
}

export const ADEGA_CART_STORAGE_KEY = "ubt_adega_cart";

export function calculateDistanceKm(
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

export function formatDistanceKm(km: number | null | undefined): string {
  if (km === null || km === undefined || !Number.isFinite(km)) return "Distância indisponível";
  if (km < 1) {
    return `${Math.max(50, Math.round(km * 1000))} m`;
  }
  return `${km.toFixed(1).replace(".", ",")} km`;
}

export function formatAdegaAddress(store: Partial<AdegaStoreSummary> | null | undefined): string {
  if (!store) return "Ubatuba, SP";
  const street = [store.rua, store.numero].filter(Boolean).join(", ");
  const loc = [store.bairro, store.cidade || "Ubatuba"].filter(Boolean).join(" — ");
  return [street, loc].filter(Boolean).join(" • ") || "Ubatuba, SP";
}

export function readAdegaCart(): AdegaCartState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(ADEGA_CART_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AdegaCartState;
    if (!parsed || !parsed.prestador_id || !Array.isArray(parsed.items)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeAdegaCart(cart: AdegaCartState | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!cart || cart.items.length === 0) {
      window.sessionStorage.removeItem(ADEGA_CART_STORAGE_KEY);
      return;
    }
    window.sessionStorage.setItem(ADEGA_CART_STORAGE_KEY, JSON.stringify(cart));
  } catch {
    // Silent fallback when storage quota is unavailable
  }
}

export function clearAdegaCart(): void {
  writeAdegaCart(null);
}
