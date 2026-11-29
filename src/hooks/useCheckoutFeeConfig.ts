import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import {
  DEFAULT_CREDIT_CARD_FEE_PERCENT,
  DEFAULT_UBT_TOTAL_FEE_PERCENT,
} from "@/lib/checkoutPricing";

export interface PublicCheckoutFeeConfig {
  creditCardFeePercent: number;
  ubtTotalFeePercent: number;
  source: "database" | "fallback";
}

const FALLBACK_CONFIG: PublicCheckoutFeeConfig = {
  creditCardFeePercent: DEFAULT_CREDIT_CARD_FEE_PERCENT,
  ubtTotalFeePercent: DEFAULT_UBT_TOTAL_FEE_PERCENT,
  source: "fallback",
};

const CACHE_TTL_MS = 60_000;
let cachedConfig: PublicCheckoutFeeConfig | null = null;
let cachedAt = 0;

export function clearCheckoutFeeConfigCache(): void {
  cachedConfig = null;
  cachedAt = 0;
}

export async function fetchPublicCheckoutFeeConfig(): Promise<PublicCheckoutFeeConfig> {
  const now = Date.now();
  if (cachedConfig && now - cachedAt < CACHE_TTL_MS) {
    return cachedConfig;
  }

  try {
    const { data, error } = await supabase.rpc("get_public_checkout_fee_config");
    if (error || !data) {
      return FALLBACK_CONFIG;
    }

    const row = Array.isArray(data) ? data[0] : data;
    const rawCard = Number(row?.credit_card_fee_percent);
    const rawUbt = Number(row?.ubt_total_fee_percent);

    const creditCardFeePercent =
      Number.isFinite(rawCard) && rawCard >= 0 && rawCard < 50
        ? rawCard
        : DEFAULT_CREDIT_CARD_FEE_PERCENT;
    const ubtTotalFeePercent =
      Number.isFinite(rawUbt) && rawUbt >= 0 && rawUbt <= 50
        ? rawUbt
        : DEFAULT_UBT_TOTAL_FEE_PERCENT;

    cachedConfig = {
      creditCardFeePercent,
      ubtTotalFeePercent,
      source: "database",
    };
    cachedAt = now;
    return cachedConfig;
  } catch (err) {
    console.warn("[useCheckoutFeeConfig] Fallback para taxa padrão de cartão (4,99%):", err);
    return FALLBACK_CONFIG;
  }
}

export function useCheckoutFeeConfig(): PublicCheckoutFeeConfig & { loading: boolean } {
  const [config, setConfig] = useState<PublicCheckoutFeeConfig>(() => cachedConfig ?? FALLBACK_CONFIG);
  const [loading, setLoading] = useState<boolean>(() => !cachedConfig);

  useEffect(() => {
    let active = true;
    void fetchPublicCheckoutFeeConfig()
      .then((resolved) => {
        if (active) {
          setConfig(resolved);
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) {
          setConfig(FALLBACK_CONFIG);
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  return {
    ...config,
    loading,
  };
}
