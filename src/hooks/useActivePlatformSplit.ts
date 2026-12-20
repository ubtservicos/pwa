import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import {
  clampFeePercent,
  DEFAULT_PARTNER_PERCENT,
  DEFAULT_UBT_TOTAL_FEE_PERCENT,
  roundCurrency2,
} from "@/lib/splitPriceCalculator";

export interface ActivePlatformSplitConfig {
  ubtTotalFeePercent: number;
  partnerPercent: number;
  ubtProfitPercent: number;
  premioTrabalhadorPercent: number;
  premioConsumidorPercent: number;
  godparentTomadorPercent: number;
  godparentPrestadorPercent: number;
  associacaoPercent: number;
  creditCardFeePercent: number;
  loadedFromDb: boolean;
}

const FALLBACK_SPLIT: ActivePlatformSplitConfig = {
  ubtTotalFeePercent: DEFAULT_UBT_TOTAL_FEE_PERCENT,
  partnerPercent: DEFAULT_PARTNER_PERCENT,
  ubtProfitPercent: 15,
  premioTrabalhadorPercent: 0.5,
  premioConsumidorPercent: 0.5,
  godparentTomadorPercent: 0.5,
  godparentPrestadorPercent: 0.5,
  associacaoPercent: 0.5,
  creditCardFeePercent: 4.99,
  loadedFromDb: false,
};

let cachedSplit: ActivePlatformSplitConfig | null = null;
let cachedAt = 0;
let inflightPromise: Promise<ActivePlatformSplitConfig> | null = null;
const CACHE_TTL_MS = 60_000;

export function clearActivePlatformSplitCache(): void {
  cachedSplit = null;
  cachedAt = 0;
  inflightPromise = null;
}

async function fetchPlatformSplit(): Promise<ActivePlatformSplitConfig> {
  if (cachedSplit && Date.now() - cachedAt < CACHE_TTL_MS) {
    return cachedSplit;
  }
  if (inflightPromise) return inflightPromise;

  inflightPromise = (async () => {
    try {
      const res = await supabase
        .from("platform_financial_settings")
        .select(
          "ubt_total_fee_percent, ubt_profit_percent, premio_trabalhador_percent, premio_consumidor_percent, godparent_tomador_percent, godparent_prestador_percent, associacao_percent, credit_card_fee_percent",
        )
        .limit(1)
        .maybeSingle();

      const row = res?.data as Record<string, unknown> | null;
      if (!res?.error && row && row.ubt_total_fee_percent !== undefined && row.ubt_total_fee_percent !== null) {
        const fee = clampFeePercent(Number(row.ubt_total_fee_percent));
        const parsed: ActivePlatformSplitConfig = {
          ubtTotalFeePercent: fee,
          partnerPercent: roundCurrency2(100 - fee),
          ubtProfitPercent: Number(row.ubt_profit_percent ?? FALLBACK_SPLIT.ubtProfitPercent),
          premioTrabalhadorPercent: Number(
            row.premio_trabalhador_percent ?? FALLBACK_SPLIT.premioTrabalhadorPercent,
          ),
          premioConsumidorPercent: Number(
            row.premio_consumidor_percent ?? FALLBACK_SPLIT.premioConsumidorPercent,
          ),
          godparentTomadorPercent: Number(
            row.godparent_tomador_percent ?? FALLBACK_SPLIT.godparentTomadorPercent,
          ),
          godparentPrestadorPercent: Number(
            row.godparent_prestador_percent ?? FALLBACK_SPLIT.godparentPrestadorPercent,
          ),
          associacaoPercent: Number(row.associacao_percent ?? FALLBACK_SPLIT.associacaoPercent),
          creditCardFeePercent: Number(
            row.credit_card_fee_percent ?? FALLBACK_SPLIT.creditCardFeePercent,
          ),
          loadedFromDb: true,
        };
        cachedSplit = parsed;
        cachedAt = Date.now();
        return parsed;
      }
      return FALLBACK_SPLIT;
    } catch {
      return FALLBACK_SPLIT;
    } finally {
      inflightPromise = null;
    }
  })();

  return inflightPromise;
}

export function useActivePlatformSplit(overrideFeePercent?: number) {
  const [config, setConfig] = useState<ActivePlatformSplitConfig>(() => {
    if (overrideFeePercent !== undefined && Number.isFinite(overrideFeePercent)) {
      const fee = clampFeePercent(overrideFeePercent);
      return { ...FALLBACK_SPLIT, ubtTotalFeePercent: fee, partnerPercent: roundCurrency2(100 - fee) };
    }
    return cachedSplit || FALLBACK_SPLIT;
  });

  useEffect(() => {
    if (overrideFeePercent !== undefined && Number.isFinite(overrideFeePercent)) {
      const fee = clampFeePercent(overrideFeePercent);
      setConfig({
        ...FALLBACK_SPLIT,
        ubtTotalFeePercent: fee,
        partnerPercent: roundCurrency2(100 - fee),
        loadedFromDb: true,
      });
      return;
    }

    let mounted = true;
    void fetchPlatformSplit().then((next) => {
      if (mounted) setConfig(next);
    });
    return () => {
      mounted = false;
    };
  }, [overrideFeePercent]);

  return config;
}
