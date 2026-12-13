import { useMemo, useState } from "react";

export type TableSortDirection = "asc" | "desc";

export interface TableSortConfig<K extends string = string> {
  key: K;
  direction: TableSortDirection;
}

export type SortValueExtractor<T> = (row: T) => string | number | boolean | Date | null | undefined;

function compareSortValues(
  aVal: string | number | boolean | Date | null | undefined,
  bVal: string | number | boolean | Date | null | undefined,
): number {
  const aEmpty = aVal === null || aVal === undefined || aVal === "";
  const bEmpty = bVal === null || bVal === undefined || bVal === "";
  if (aEmpty && bEmpty) return 0;
  if (aEmpty) return 1;
  if (bEmpty) return -1;

  if (aVal instanceof Date || bVal instanceof Date) {
    const ta = aVal instanceof Date ? aVal.getTime() : new Date(String(aVal)).getTime();
    const tb = bVal instanceof Date ? bVal.getTime() : new Date(String(bVal)).getTime();
    const safeA = Number.isFinite(ta) ? ta : 0;
    const safeB = Number.isFinite(tb) ? tb : 0;
    return safeA - safeB;
  }

  if (typeof aVal === "boolean" && typeof bVal === "boolean") {
    return Number(aVal) - Number(bVal);
  }

  if (typeof aVal === "number" && typeof bVal === "number") {
    return aVal - bVal;
  }

  // ISO date string auto-detection
  const aStr = String(aVal).trim();
  const bStr = String(bVal).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(aStr) && /^\d{4}-\d{2}-\d{2}/.test(bStr)) {
    const ta = new Date(aStr).getTime();
    const tb = new Date(bStr).getTime();
    if (Number.isFinite(ta) && Number.isFinite(tb)) {
      return ta - tb;
    }
  }

  return aStr.localeCompare(bStr, "pt-BR", { sensitivity: "base", numeric: true });
}

export function useTableSort<T, K extends string>(
  rows: readonly T[],
  extractors: Record<K, SortValueExtractor<T>>,
  initial: TableSortConfig<K>,
  onSortChange?: () => void,
) {
  const [sortConfig, setSortConfig] = useState<TableSortConfig<K>>(initial);

  const toggleSort = (key: K, defaultDir: TableSortDirection = "asc") => {
    setSortConfig((prev) =>
      prev.key === key
        ? { key, direction: prev.direction === "asc" ? "desc" : "asc" }
        : { key, direction: defaultDir },
    );
    onSortChange?.();
  };

  const sortedRows = useMemo(() => {
    const extractor = extractors[sortConfig.key];
    if (!extractor) return [...rows];
    const mult = sortConfig.direction === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => compareSortValues(extractor(a), extractor(b)) * mult);
  }, [rows, extractors, sortConfig]);

  return {
    sortedRows,
    sortConfig,
    toggleSort,
    setSortConfig,
  };
}
