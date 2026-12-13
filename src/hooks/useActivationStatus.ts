import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

export type ActivationNextStep = "pix" | "mercadopago" | "completed";
export type ProviderActivationNextStep = "pix" | "mercadopago" | "completed";

export interface ProviderKycSummary {
  mototaxi: string;
  carro: string;
  ambulante: string;
  diarista: string;
}

export interface ActivationStatusData {
  user_id: string | null;
  step1_initial_done: boolean;
  /** Mantido como `true` por retrocompatibilidade após remoção do step Bairros/Praias (v1.40.0) */
  step2_complementary_done: boolean;
  step3_mp_connected: boolean;
  step3_pix_done: boolean;
  has_pix_key: boolean;
  chave_pix: string | null;
  tipo_chave_pix: string | null;
  onboard_completed_at: string | null;
  welcome_modal_seen_at: string | null;
  pix_key_completed_at: string | null;
  mp_linked_at: string | null;
  has_godparent_commission: boolean;
  godparent_commission_total: number;
  next_step: ActivationNextStep;
  completed_steps: number;
  provider_next_step: ProviderActivationNextStep;
  provider_completed_steps: number;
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
  if (!raw || typeof raw !== "object" || !("next_step" in raw || "user_id" in raw)) return null;
  const step3Mp = Boolean(raw.step3_mp_connected || raw.mp_linked_at || raw.mp_connected_at);
  const rawPixKey =
    typeof raw.chave_pix === "string" && raw.chave_pix.trim().length > 0
      ? raw.chave_pix.trim()
      : null;
  const hasPixKey = Boolean(
    raw.has_pix_key ?? raw.step3_pix_done ?? raw.pix_key_completed_at ?? Boolean(rawPixKey),
  );

  const completedSteps = 1 + (hasPixKey ? 1 : 0) + (step3Mp ? 1 : 0);
  const computedNextStep: ActivationNextStep = !hasPixKey
    ? "pix"
    : !step3Mp
      ? "mercadopago"
      : "completed";

  const godparentTotal = Number(raw.godparent_commission_total || 0);
  const hasGodparentCommission = Boolean(raw.has_godparent_commission) || godparentTotal > 0;

  const summary = raw.provider_kyc_summary || {};
  return {
    user_id: raw.user_id ?? null,
    step1_initial_done: raw.step1_initial_done !== false,
    step2_complementary_done: true,
    step3_mp_connected: step3Mp,
    step3_pix_done: hasPixKey,
    has_pix_key: hasPixKey,
    chave_pix: rawPixKey,
    tipo_chave_pix:
      typeof raw.tipo_chave_pix === "string" && raw.tipo_chave_pix.trim().length > 0
        ? raw.tipo_chave_pix.trim()
        : null,
    onboard_completed_at: raw.onboard_completed_at ?? null,
    welcome_modal_seen_at: raw.welcome_modal_seen_at ?? null,
    pix_key_completed_at: raw.pix_key_completed_at ?? null,
    mp_linked_at: raw.mp_linked_at ?? raw.mp_connected_at ?? null,
    has_godparent_commission: hasGodparentCommission,
    godparent_commission_total: Number.isFinite(godparentTotal) ? godparentTotal : 0,
    next_step: computedNextStep,
    completed_steps: completedSteps,
    provider_next_step: computedNextStep,
    provider_completed_steps: completedSteps,
    total_steps: 3,
    mp_connected_at: raw.mp_connected_at ?? raw.mp_linked_at ?? null,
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
    providerNextStep: status?.provider_next_step ?? null,
    step1OnboardDone: Boolean(status?.step1_initial_done),
    step2Done: true,
    step3Done: Boolean(status?.step3_mp_connected),
    step3MpDone: Boolean(status?.step3_mp_connected),
    step3PixDone: Boolean(status?.step3_pix_done),
    hasPixKey: Boolean(status?.has_pix_key),
    chavePix: status?.chave_pix ?? null,
    tipoChavePix: status?.tipo_chave_pix ?? null,
    welcomeModalSeenAt: status?.welcome_modal_seen_at ?? null,
    hasGodparentCommission: Boolean(status?.has_godparent_commission),
    godparentCommissionTotal: status?.godparent_commission_total ?? 0,
    refresh,
  };
}
