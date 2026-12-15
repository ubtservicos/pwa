import { useCallback, useEffect, useState } from "react";
import { isProductionEnv } from "@/config/verticalFlags";

/**
 * E-mail exclusivo do fundador autorizado a visualizar/alternar registros de teste
 * (`is_teste = true`) nas vitrines públicas de Produção.
 */
export const FOUNDER_TEST_TOGGLE_EMAIL = "fepasantander@gmail.com";

export type AdminTestRecordFilter = "real_only" | "include_test" | "test_only";

const STORAGE_KEY_PROD = "ubt_founder_show_test_records_prod";
const STORAGE_KEY_HML = "ubt_founder_show_test_records_hml";

export function isFounderTestToggleUser(email?: string | null): boolean {
  return String(email || "").trim().toLowerCase() === FOUNDER_TEST_TOGGLE_EMAIL;
}

export function isRecordTestFlagged(record?: { is_teste?: boolean | null } | null): boolean {
  return Boolean(record?.is_teste);
}

/**
 * Regra definitiva de visibilidade de registros `is_teste = true` nas vitrines:
 * - Em Produção (`isProd = true`):
 *   - Qualquer usuário diferente de `fepasantander@gmail.com`: SEMPRE `false` (100% oculto).
 *   - `fepasantander@gmail.com`: controlado pelo toggle (`false` por padrão em Produção).
 * - Em Homologação / dev (`isProd = false`):
 *   - `fepasantander@gmail.com`: controlado pelo toggle (`true` por padrão em HML).
 *   - Outros usuários de teste em HML: `true` para permitir QA com lojas de homologação.
 */
export function shouldIncludeTestRecords(opts: {
  userEmail?: string | null;
  toggleEnabled: boolean;
  isProd?: boolean;
}): boolean {
  const prod = opts.isProd ?? isProductionEnv();
  if (isFounderTestToggleUser(opts.userEmail)) {
    return Boolean(opts.toggleEnabled);
  }
  return !prod;
}

export function filterStorefrontByTestFlag<T extends { is_teste?: boolean | null }>(
  items: T[],
  opts: {
    userEmail?: string | null;
    toggleEnabled: boolean;
    isProd?: boolean;
  },
): T[] {
  const allowTests = shouldIncludeTestRecords(opts);
  if (allowTests) return items;
  return items.filter((item) => !isRecordTestFlagged(item));
}

export function filterAdminRecordsByTestFlag<T extends { is_teste?: boolean | null }>(
  items: T[],
  filter: AdminTestRecordFilter,
): T[] {
  if (filter === "real_only") {
    return items.filter((item) => !isRecordTestFlagged(item));
  }
  if (filter === "test_only") {
    return items.filter((item) => isRecordTestFlagged(item));
  }
  return items;
}

function readPersistedToggle(isProd: boolean): boolean {
  const key = isProd ? STORAGE_KEY_PROD : STORAGE_KEY_HML;
  const fallback = !isProd; // Desligado por padrão em Produção; ligado em HML
  try {
    if (typeof sessionStorage === "undefined") return fallback;
    const raw = sessionStorage.getItem(key);
    if (raw === "true" || raw === "1") return true;
    if (raw === "false" || raw === "0") return false;
    return fallback;
  } catch {
    return fallback;
  }
}

export function useFounderTestMode(userEmail?: string | null, isProdOverride?: boolean) {
  const isProd = isProdOverride ?? isProductionEnv();
  const canToggleTestMode = isFounderTestToggleUser(userEmail);
  const [toggleEnabled, setToggleEnabled] = useState<boolean>(() => readPersistedToggle(isProd));

  useEffect(() => {
    setToggleEnabled(readPersistedToggle(isProd));
  }, [isProd]);

  const setShowTestRecords = useCallback(
    (next: boolean) => {
      setToggleEnabled(next);
      try {
        if (typeof sessionStorage !== "undefined") {
          sessionStorage.setItem(isProd ? STORAGE_KEY_PROD : STORAGE_KEY_HML, next ? "true" : "false");
        }
      } catch {
        // ignore storage errors
      }
    },
    [isProd],
  );

  const toggleShowTestRecords = useCallback(() => {
    setShowTestRecords(!toggleEnabled);
  }, [setShowTestRecords, toggleEnabled]);

  const showTestRecords = shouldIncludeTestRecords({
    userEmail,
    toggleEnabled,
    isProd,
  });

  return {
    isProd,
    canToggleTestMode,
    toggleEnabled,
    showTestRecords,
    setShowTestRecords,
    toggleShowTestRecords,
  };
}
