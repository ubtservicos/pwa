import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useFounderTestMode } from "@/lib/testModeAccess";
import type { VerticalKey } from "@/config/verticalFlags";

export interface HomeOnlineProviderCounts {
  pizzas: number;
  adegas: number;
  diaristas: number;
  mototaxi: number;
  carros: number;
  ambulantes: number;
  coco: number;
  arte_cultura: number;
}

const POLL_INTERVAL_MS = 45_000;

function toNonNegativeInt(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.floor(n);
}

export function normalizeHomeOnlineCounts(raw: unknown): HomeOnlineProviderCounts | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const hasAnyKey =
    "pizzas" in obj ||
    "adegas" in obj ||
    "diaristas" in obj ||
    "mototaxi" in obj ||
    "carros" in obj ||
    "ambulantes" in obj ||
    "coco" in obj ||
    "coco_cia" in obj ||
    "arte_cultura" in obj;
  if (!hasAnyKey) return null;

  return {
    pizzas: toNonNegativeInt(obj.pizzas),
    adegas: toNonNegativeInt(obj.adegas),
    diaristas: toNonNegativeInt(obj.diaristas),
    mototaxi: toNonNegativeInt(obj.mototaxi),
    carros: toNonNegativeInt(obj.carros),
    ambulantes: toNonNegativeInt(obj.ambulantes),
    coco: toNonNegativeInt(obj.coco ?? obj.coco_cia),
    arte_cultura: toNonNegativeInt(obj.arte_cultura),
  };
}

export function getOnlineCountForVertical(
  counts: HomeOnlineProviderCounts | null,
  vertical?: VerticalKey,
): number | null {
  if (!counts || !vertical) return null;
  switch (vertical) {
    case "pizzas":
      return counts.pizzas;
    case "adegas":
      return counts.adegas;
    case "diaristas":
      return counts.diaristas;
    case "mototaxi":
      return counts.mototaxi;
    case "carros":
      return counts.carros;
    case "ambulantes":
      return counts.ambulantes;
    case "coco_cia":
      return counts.coco;
    case "arte_cultura":
      return counts.arte_cultura;
    default:
      return null;
  }
}

export function useHomeOnlineProviderCounts(userEmail?: string | null) {
  const { showTestRecords } = useFounderTestMode(userEmail);
  const [counts, setCounts] = useState<HomeOnlineProviderCounts | null>(null);
  const [loaded, setLoaded] = useState(false);
  const mountedRef = useRef(true);

  const fetchCounts = useCallback(async () => {
    try {
      if (typeof (supabase as any)?.rpc !== "function") {
        if (mountedRef.current) setLoaded(true);
        return;
      }
      const { data, error } = await (supabase as any).rpc("get_home_online_provider_counts", {
        p_include_test: Boolean(showTestRecords),
      });
      if (!mountedRef.current) return;
      if (!error) {
        const normalized = normalizeHomeOnlineCounts(data);
        if (normalized) {
          setCounts(normalized);
        }
      }
    } catch {
      // Falha graciosa: não quebra a Home nem exibe contagem inventada
    } finally {
      if (mountedRef.current) {
        setLoaded(true);
      }
    }
  }, [showTestRecords]);

  useEffect(() => {
    mountedRef.current = true;
    void fetchCounts();

    const intervalId = window.setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        void fetchCounts();
      }
    }, POLL_INTERVAL_MS);

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void fetchCounts();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      mountedRef.current = false;
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [fetchCounts]);

  return {
    counts,
    loaded,
    refresh: fetchCounts,
  };
}
