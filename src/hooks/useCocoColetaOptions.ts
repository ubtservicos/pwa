import { useCallback, useEffect, useMemo, useState } from "react";
import {
  DEFAULT_COCO_OPTIONS_LIST,
  fetchCocoOptionsCatalog,
  groupCocoOptions,
  resolveCocoOptionLabel,
  type CocoOptionGroup,
  type CocoOptionItem,
  type CocoOptionsByGroup,
} from "@/lib/cocoOptionsCatalog";

export interface UseCocoColetaOptionsResult {
  allOptions: CocoOptionItem[];
  activeOptions: CocoOptionItem[];
  optionsByGroup: CocoOptionsByGroup;
  loading: boolean;
  fromDatabase: boolean;
  refresh: () => Promise<void>;
  resolveLabel: (grupo: CocoOptionGroup, codigoOuTexto: string | null | undefined) => string;
}

export function useCocoColetaOptions(): UseCocoColetaOptionsResult {
  const [allOptions, setAllOptions] = useState<CocoOptionItem[]>(DEFAULT_COCO_OPTIONS_LIST);
  const [loading, setLoading] = useState(true);
  const [fromDatabase, setFromDatabase] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      // Carregamos todos para poder resolver rótulos históricos (inclusive de itens desativados)
      // e filtramos `ativo === true` para o Wizard de novas solicitações.
      const res = await fetchCocoOptionsCatalog({ includeInactive: true });
      if (res.fromDatabase) {
        setAllOptions(res.items);
        setFromDatabase(true);
      } else {
        setAllOptions(DEFAULT_COCO_OPTIONS_LIST);
        setFromDatabase(false);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const activeOptions = useMemo(
    () => allOptions.filter((item) => item.ativo !== false),
    [allOptions],
  );

  const optionsByGroup = useMemo(() => groupCocoOptions(activeOptions), [activeOptions]);

  const resolveLabel = useCallback(
    (grupo: CocoOptionGroup, codigoOuTexto: string | null | undefined) =>
      resolveCocoOptionLabel(grupo, codigoOuTexto, allOptions),
    [allOptions],
  );

  return {
    allOptions,
    activeOptions,
    optionsByGroup,
    loading,
    fromDatabase,
    refresh: load,
    resolveLabel,
  };
}
