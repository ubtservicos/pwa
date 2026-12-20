import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { supabase } from "@/lib/supabase";
import {
  ALL_VERTICAL_KEYS,
  isVerticalEnabled,
  normalizeVerticalKey,
  type VerticalKey,
} from "@/config/verticalFlags";

export interface VerticalFlagRecord {
  vertical_key: string;
  label: string;
  is_active: boolean;
  updated_at?: string | null;
}

export interface VerticalFlagsContextValue {
  flagsMap: Record<string, boolean>;
  isLoading: boolean;
  hasFlagOverride: (verticalKey: string) => boolean;
  isVerticalActive: (verticalKey: string) => boolean;
  setVerticalActive: (verticalKey: string, nextActive: boolean) => Promise<void>;
  refresh: () => Promise<void>;
}

const NEW_COMING_SOON_KEYS = new Set<VerticalKey>([
  "barcos",
  "beleza",
  "casa_reparos",
  "esportes_bem_estar",
]);

function readStaticDefault(canonical: VerticalKey): boolean {
  if (NEW_COMING_SOON_KEYS.has(canonical)) {
    return false;
  }
  return isVerticalEnabled(canonical);
}

const VerticalFlagsContext = createContext<VerticalFlagsContextValue | null>(null);

export function VerticalFlagsProvider({
  children,
  initialFlags,
}: {
  children: ReactNode;
  initialFlags?: Record<string, boolean>;
}) {
  const [dbOverrides, setDbOverrides] = useState<Record<string, boolean>>(() => {
    if (!initialFlags) return {};
    const normalized: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(initialFlags)) {
      normalized[normalizeVerticalKey(k)] = Boolean(v);
    }
    return normalized;
  });
  const [isLoading, setIsLoading] = useState<boolean>(!initialFlags);

  const refresh = useCallback(async () => {
    try {
      if (typeof (supabase as any)?.from !== "function") {
        setIsLoading(false);
        return;
      }
      const query = supabase
        .from("vertical_feature_flags")
        .select("vertical_key, label, is_active, updated_at");
      if (!query || typeof (query as any).then !== "function") {
        setIsLoading(false);
        return;
      }
      const { data, error } = await query;
      if (!error && Array.isArray(data) && data.length > 0) {
        const nextMap: Record<string, boolean> = {};
        for (const row of data as VerticalFlagRecord[]) {
          if (row && typeof row.vertical_key === "string" && typeof row.is_active === "boolean") {
            nextMap[normalizeVerticalKey(row.vertical_key)] = row.is_active;
          }
        }
        if (Object.keys(nextMap).length > 0) {
          setDbOverrides((prev) => ({ ...prev, ...nextMap }));
        }
      }
    } catch {
      // Fallback silencioso para os defaults síncronos de verticalFlags.ts
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const hasFlagOverride = useCallback(
    (verticalKey: string): boolean => {
      const canonical = normalizeVerticalKey(verticalKey);
      return Object.prototype.hasOwnProperty.call(dbOverrides, canonical);
    },
    [dbOverrides],
  );

  const isVerticalActive = useCallback(
    (verticalKey: string): boolean => {
      const canonical = normalizeVerticalKey(verticalKey);
      if (Object.prototype.hasOwnProperty.call(dbOverrides, canonical)) {
        return dbOverrides[canonical];
      }
      return readStaticDefault(canonical);
    },
    [dbOverrides],
  );

  const flagsMap = useMemo(() => {
    const map: Record<string, boolean> = {};
    for (const key of ALL_VERTICAL_KEYS) {
      map[key] = isVerticalActive(key);
    }
    for (const [k, v] of Object.entries(dbOverrides)) {
      map[k] = v;
    }
    return map;
  }, [dbOverrides, isVerticalActive]);

  const setVerticalActive = useCallback(
    async (verticalKey: string, nextActive: boolean) => {
      const canonical = normalizeVerticalKey(verticalKey);
      const { data, error } = await supabase.rpc("admin_set_vertical_active_status", {
        p_vertical_key: canonical,
        p_is_active: nextActive,
      });

      if (error) {
        throw error;
      }

      const resolvedKey = normalizeVerticalKey(
        (data as any)?.vertical_key || canonical,
      );
      const resolvedActive =
        typeof (data as any)?.is_active === "boolean"
          ? (data as any).is_active
          : nextActive;

      setDbOverrides((prev) => ({
        ...prev,
        [resolvedKey]: resolvedActive,
      }));

      // Best-effort refresh para sincronizar timestamps/outras verticais
      void refresh();
    },
    [refresh],
  );

  const value = useMemo<VerticalFlagsContextValue>(
    () => ({
      flagsMap,
      isLoading,
      hasFlagOverride,
      isVerticalActive,
      setVerticalActive,
      refresh,
    }),
    [flagsMap, isLoading, hasFlagOverride, isVerticalActive, setVerticalActive, refresh],
  );

  return (
    <VerticalFlagsContext.Provider value={value}>
      {children}
    </VerticalFlagsContext.Provider>
  );
}

/**
 * Hook global de leitura/escrita das feature flags de categorias.
 * Quando chamado fora de <VerticalFlagsProvider> (ex.: testes isolados),
 * faz fallback síncrono para `isVerticalEnabled()` preservando 100% de compatibilidade.
 */
export function useVerticalFlags(): VerticalFlagsContextValue {
  const ctx = useContext(VerticalFlagsContext);
  if (ctx) return ctx;

  const fallbackIsActive = (verticalKey: string) =>
    readStaticDefault(normalizeVerticalKey(verticalKey) as VerticalKey);

  const fallbackMap: Record<string, boolean> = {};
  for (const key of ALL_VERTICAL_KEYS) {
    fallbackMap[key] = fallbackIsActive(key);
  }

  return {
    flagsMap: fallbackMap,
    isLoading: false,
    hasFlagOverride: () => false,
    isVerticalActive: fallbackIsActive,
    setVerticalActive: async (verticalKey: string, nextActive: boolean) => {
      const canonical = normalizeVerticalKey(verticalKey);
      const { error } = await supabase.rpc("admin_set_vertical_active_status", {
        p_vertical_key: canonical,
        p_is_active: nextActive,
      });
      if (error) throw error;
    },
    refresh: async () => {},
  };
}
