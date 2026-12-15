import type { AdegaSecaoKey, AdegaTemperatura } from "@/lib/adegasCatalog";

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
  tempo_medio_preparo_min?: number;
  avaliacao_media?: number | null;
  total_avaliacoes?: number;
  priceMin?: number | null;
  priceMax?: number | null;
  is_teste?: boolean;
}

export interface AdegaCartItem {
  cart_key?: string;
  item_id: string;
  nome: string;
  marca: string;
  secao: AdegaSecaoKey;
  preco_unitario: number;
  preco_original?: number | null;
  em_promocao?: boolean;
  temperatura?: AdegaTemperatura | null;
  quantidade: number;
  proibido_menores: boolean;
}

export interface AdegaCartState {
  prestador_id: string;
  store: AdegaStoreSummary;
  items: AdegaCartItem[];
  observacoes?: string;
}

export const ADEGA_CART_STORAGE_KEY = "ubt_adega_cart";
export const ADEGA_CART_STORE_PREFIX = "ubt_adega_cart_v2:";
export const ADEGA_CART_LAST_STORE_KEY = "ubt_adega_cart_last_store_v2";

export function getAdegaCartItemKey(
  itemId: string,
  temperatura?: AdegaTemperatura | null,
): string {
  const temp = temperatura === "gelada" || temperatura === "natural" ? temperatura : "padrao";
  return `${itemId}:${temp}`;
}

export function getAdegaCartStorageKeyForStore(prestadorId: string): string {
  return `${ADEGA_CART_STORE_PREFIX}${prestadorId}`;
}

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
  if (km === null || km === undefined || !Number.isFinite(km)) return "";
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

function normalizeCartItems(items: AdegaCartItem[]): AdegaCartItem[] {
  return items
    .filter((it) => it && it.item_id && Number(it.quantidade) > 0)
    .map((it) => {
      const temp: AdegaTemperatura | null =
        it.temperatura === "gelada" || it.temperatura === "natural" ? it.temperatura : null;
      return {
        ...it,
        temperatura: temp,
        cart_key: it.cart_key || getAdegaCartItemKey(it.item_id, temp),
      };
    });
}

export function readAdegaCartForStore(prestadorId?: string | null): AdegaCartState | null {
  if (typeof window === "undefined") return null;
  try {
    const targetId =
      (prestadorId && prestadorId.trim()) ||
      window.localStorage.getItem(ADEGA_CART_LAST_STORE_KEY) ||
      "";

    if (targetId) {
      const raw = window.localStorage.getItem(getAdegaCartStorageKeyForStore(targetId));
      if (raw) {
        const parsed = JSON.parse(raw) as AdegaCartState;
        if (parsed && parsed.prestador_id && Array.isArray(parsed.items)) {
          const items = normalizeCartItems(parsed.items);
          if (items.length > 0) {
            return { ...parsed, items };
          }
        }
      }
    }

    // Fallback legado sessionStorage (migração transparente)
    const legacyRaw = window.sessionStorage.getItem(ADEGA_CART_STORAGE_KEY);
    if (legacyRaw) {
      const parsed = JSON.parse(legacyRaw) as AdegaCartState;
      if (
        parsed &&
        parsed.prestador_id &&
        Array.isArray(parsed.items) &&
        (!prestadorId || parsed.prestador_id === prestadorId)
      ) {
        const items = normalizeCartItems(parsed.items);
        if (items.length > 0) {
          return { ...parsed, items };
        }
      }
    }

    return null;
  } catch {
    return null;
  }
}

export function writeAdegaCartForStore(
  cart: AdegaCartState | null,
  prestadorId?: string | null,
): void {
  if (typeof window === "undefined") return;
  try {
    const targetId =
      (cart?.prestador_id && cart.prestador_id.trim()) ||
      (prestadorId && prestadorId.trim()) ||
      window.localStorage.getItem(ADEGA_CART_LAST_STORE_KEY) ||
      "";

    if (!cart || cart.items.length === 0) {
      if (targetId) {
        window.localStorage.removeItem(getAdegaCartStorageKeyForStore(targetId));
        if (window.localStorage.getItem(ADEGA_CART_LAST_STORE_KEY) === targetId) {
          window.localStorage.removeItem(ADEGA_CART_LAST_STORE_KEY);
        }
      }
      window.sessionStorage.removeItem(ADEGA_CART_STORAGE_KEY);
      return;
    }

    const normalized: AdegaCartState = {
      ...cart,
      items: normalizeCartItems(cart.items),
    };

    if (normalized.items.length === 0) {
      if (targetId) {
        window.localStorage.removeItem(getAdegaCartStorageKeyForStore(targetId));
      }
      return;
    }

    window.localStorage.setItem(
      getAdegaCartStorageKeyForStore(normalized.prestador_id),
      JSON.stringify(normalized),
    );
    window.localStorage.setItem(ADEGA_CART_LAST_STORE_KEY, normalized.prestador_id);
    window.sessionStorage.removeItem(ADEGA_CART_STORAGE_KEY);
  } catch {
    // Silent fallback when storage quota is unavailable
  }
}

export function clearAdegaCartForStore(prestadorId?: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (prestadorId && prestadorId.trim()) {
      const pid = prestadorId.trim();
      window.localStorage.removeItem(getAdegaCartStorageKeyForStore(pid));
      if (window.localStorage.getItem(ADEGA_CART_LAST_STORE_KEY) === pid) {
        window.localStorage.removeItem(ADEGA_CART_LAST_STORE_KEY);
      }
    } else {
      const lastId = window.localStorage.getItem(ADEGA_CART_LAST_STORE_KEY);
      if (lastId) {
        window.localStorage.removeItem(getAdegaCartStorageKeyForStore(lastId));
      }
      window.localStorage.removeItem(ADEGA_CART_LAST_STORE_KEY);
      const toRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith(ADEGA_CART_STORE_PREFIX)) {
          toRemove.push(k);
        }
      }
      toRemove.forEach((k) => window.localStorage.removeItem(k));
    }
    window.sessionStorage.removeItem(ADEGA_CART_STORAGE_KEY);
  } catch {
    // Silent fallback
  }
}

export function readAdegaCart(): AdegaCartState | null {
  return readAdegaCartForStore();
}

export function writeAdegaCart(cart: AdegaCartState | null): void {
  writeAdegaCartForStore(cart, cart?.prestador_id);
}

export function clearAdegaCart(): void {
  clearAdegaCartForStore();
}
