import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

export type ActivationNextStep = "complementary" | "mercadopago" | "completed";

export interface ProviderKycSummary {
  mototaxi: string;
  carro: string;
  ambulante: string;
  diarista: string;
}

export interface ActivationStatusData {
  user_id: string | null;
  step1_initial_done: boolean;
  step2_complementary_done: boolean;
  step3_mp_connected: boolean;
  next_step: ActivationNextStep;
  completed_steps: number;
  total_steps: number;
  mp_connected_at: string | null;
  has_any_provider_profile: boolean;
  provider_kyc_summary: ProviderKycSummary;
}

interface CacheEntry {
  data: ActivationStatusData;
  ts: number;
}

const CACHE_TTL_MS = 15_000;
let cachedStatus: CacheEntry | null = null;

export function clearActivationStatusCache() {
  cachedStatus = null;
}

function normalizeActivationData(raw: any): ActivationStatusData | null {
  if (!raw || typeof raw !== "object" || !("next_step" in raw)) return null;
  const step2 = Boolean(raw.step2_complementary_done);
  const step3 = Boolean(raw.step3_mp_connected);
  const nextStep: ActivationNextStep =
    raw.next_step === "complementary" || raw.next_step === "mercadopago" || raw.next_step === "completed"
      ? raw.next_step
      : !step2
        ? "complementary"
        : !step3
          ? "mercadopago"
          : "completed";

  const summary = raw.provider_kyc_summary || {};
  return {
    user_id: raw.user_id ?? null,
    step1_initial_done: raw.step1_initial_done !== false,
    step2_complementary_done: step2,
    step3_mp_connected: step3,
    next_step: nextStep,
    completed_steps: Number.isFinite(Number(raw.completed_steps))
      ? Number(raw.completed_steps)
      : nextStep === "completed"
        ? 3
        : nextStep === "mercadopago"
          ? 2
          : 1,
    total_steps: Number.isFinite(Number(raw.total_steps)) ? Number(raw.total_steps) : 3,
    mp_connected_at: raw.mp_connected_at ?? null,
    has_any_provider_profile: Boolean(raw.has_any_provider_profile),
    provider_kyc_summary: {
      mototaxi: String(summary.mototaxi || "none"),
      carro: String(summary.carro || "none"),
      ambulante: String(summary.ambulante || "none"),
      diarista: String(summary.diarista || "none"),
    },
  };
}

export function useActivationStatus() {
  const [status, setStatus] = useState<ActivationStatusData | null>(() => {
    if (cachedStatus && Date.now() - cachedStatus.ts < CACHE_TTL_MS) {
      return cachedStatus.data;
    }
    return null;
  });
  const [loading, setLoading] = useState<boolean>(() => !status);

  const fetchStatus = useCallback(async (force = false) => {
    if (!force && cachedStatus && Date.now() - cachedStatus.ts < CACHE_TTL_MS) {
      setStatus(cachedStatus.data);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      if (typeof (supabase as any).rpc !== "function") {
        setStatus(null);
        return;
      }
      const { data, error } = await (supabase as any).rpc("get_my_activation_status");
      if (error || !data) {
        setStatus(null);
        return;
      }
      const normalized = normalizeActivationData(data);
      if (normalized && normalized.user_id) {
        cachedStatus = { data: normalized, ts: Date.now() };
        setStatus(normalized);
      } else {
        setStatus(null);
      }
    } catch {
      setStatus(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchStatus(false);
  }, [fetchStatus]);

  const refresh = useCallback(async () => {
    clearActivationStatusCache();
    await fetchStatus(true);
  }, [fetchStatus]);

  return {
    status,
    loading,
    nextStep: status?.next_step ?? null,
    step2Done: Boolean(status?.step2_complementary_done),
    step3Done: Boolean(status?.step3_mp_connected),
    refresh,
  };
}
