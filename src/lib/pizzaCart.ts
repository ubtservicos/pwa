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
  avaliacao_media?: number | null;
  total_avaliacoes?: number;
  grandePriceMin?: number | null;
  grandePriceMax?: number | null;
}

export interface PizzaCartItem {
  cartItemId?: string;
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
export const PIZZA_CART_V2_PREFIX = "ubt_pizza_cart_v2:";

export function getPizzaCartStorageKey(prestadorId: string): string {
  return `${PIZZA_CART_V2_PREFIX}${prestadorId}`;
}

export function generatePizzaCartItemId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `pizza-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function getPizzaItemKey(item: Pick<PizzaCartItem, "cartItemId" | "cart_key">): string {
  return item.cartItemId || item.cart_key;
}

export interface PizzaDietaryTag {
  key: "veg" | "seafood" | "sweet";
  label: string;
  emoji: string;
}

const SWEET_RE =
  /brigadeiro|prest[íi]gio|romeu\s*e\s*julieta|goiabada|chocolate|nutella|banana|doce|morango|leite\s*condensado|beijinho|pa[çc]oca|sensa[çc][ãa]o/i;
const SEAFOOD_RE = /camar[ãa]o|siri|atum|bacalhau|lula|polvo|salm[ãa]o|marisco|frutos\s*do\s*mar/i;
const MEAT_RE =
  /calabresa|pepperoni|peperoni|frango|bacon|presunto|lombo|carne|fil[ée]|mignon|parma|toscana|baiana|portuguesa|caipira|peito|lingui[çc]a|picanha|costela|salame|chester|peru|mortadela/i;

export function getPizzaDietaryBadge(
  nome: string,
  descricao?: string | null,
  tags?: string[] | null,
): PizzaDietaryTag | null {
  const hay = [nome, descricao || "", ...(Array.isArray(tags) ? tags : [])].join(" ");
  if (SWEET_RE.test(hay)) {
    return { key: "sweet", emoji: "🍫", label: "Doce" };
  }
  if (SEAFOOD_RE.test(hay)) {
    return { key: "seafood", emoji: "🦐", label: "Frutos do Mar" };
  }
  if (!MEAT_RE.test(hay)) {
    return { key: "veg", emoji: "🌿", label: "Sem carne" };
  }
  return null;
}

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

export function readPizzaCartForStore(prestadorId: string): PizzaCartItem[] {
  if (typeof window === "undefined" || !prestadorId) return [];
  try {
    const rawV2 = window.localStorage.getItem(getPizzaCartStorageKey(prestadorId));
    if (rawV2) {
      const parsed = JSON.parse(rawV2);
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.items) ? parsed.items : [];
      return list.map((it: PizzaCartItem) => ({
        ...it,
        cartItemId: it.cartItemId || it.cart_key || generatePizzaCartItemId(),
      }));
    }
  } catch {
    // fallback para sessionStorage legado
  }
  const legacy = readPizzaCart();
  if (legacy && legacy.prestador_id === prestadorId && Array.isArray(legacy.items)) {
    return legacy.items.map((it) => ({
      ...it,
      cartItemId: it.cartItemId || it.cart_key || generatePizzaCartItemId(),
    }));
  }
  return [];
}

export function writePizzaCartForStore(
  prestadorId: string,
  store: PizzaStoreSummary | null,
  items: PizzaCartItem[],
): void {
  if (typeof window === "undefined" || !prestadorId) return;
  try {
    const key = getPizzaCartStorageKey(prestadorId);
    if (!items || items.length === 0) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify({ prestador_id: prestadorId, items }));
    }
  } catch {
    // Fallback silencioso
  }
  if (store) {
    writePizzaCart(items.length > 0 ? { prestador_id: prestadorId, store, items } : null);
  }
}

const PIZZA_WIZARD_V3_PREFIX = "ubt_pizza_wizard_v3:";

export function clearPizzaCartForStore(prestadorId?: string): void {
  if (typeof window === "undefined") return;
  try {
    if (prestadorId) {
      window.localStorage.removeItem(getPizzaCartStorageKey(prestadorId));
      window.localStorage.removeItem(`${PIZZA_WIZARD_V3_PREFIX}${prestadorId}`);
    } else {
      for (let i = window.localStorage.length - 1; i >= 0; i--) {
        const k = window.localStorage.key(i);
        if (k && (k.startsWith(PIZZA_CART_V2_PREFIX) || k.startsWith(PIZZA_WIZARD_V3_PREFIX))) {
          window.localStorage.removeItem(k);
        }
      }
    }
  } catch {
    // Fallback silencioso
  }
  writePizzaCart(null);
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
  clearPizzaCartForStore();
}
