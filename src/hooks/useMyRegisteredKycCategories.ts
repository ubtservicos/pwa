import { useEffect, useState } from "react";
import {
  Bike,
  Car,
  Dumbbell,
  Palette,
  Pizza,
  Scissors,
  ShoppingBag,
  Sparkles,
  Wine,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { KycCategoryKey } from "@/components/kyc/ProviderKycWizardModal";

export interface RegisteredKycCategoryItem {
  categoria: KycCategoryKey;
  label: string;
  kyc_status: string | null;
  statusLabel: string;
  Icon: LucideIcon;
}

export const CONFIG_CATEGORY_META: Record<
  KycCategoryKey,
  { label: string; Icon: LucideIcon; table: string }
> = {
  adegas: { label: "Adegas", Icon: Wine, table: "prestador_adega" },
  ambulantes: { label: "Ambulantes", Icon: ShoppingBag, table: "prestador_ambulante" },
  arte_cultura: { label: "Arte & Cultura", Icon: Palette, table: "arte_cultura_organizacoes" },
  beleza: { label: "Beleza", Icon: Scissors, table: "prestador_beleza" },
  carros: { label: "Carros", Icon: Car, table: "prestador_carro" },
  casa_reparos: { label: "Casa & Reparos", Icon: Wrench, table: "prestador_casa_reparos" },
  diaristas: { label: "Diaristas", Icon: Sparkles, table: "diarista_perfis" },
  esportes_bem_estar: {
    label: "Esportes & Bem-estar",
    Icon: Dumbbell,
    table: "prestador_esportes_bem_estar",
  },
  mototaxi: { label: "Mototaxi", Icon: Bike, table: "prestador_mototaxi" },
  pizzas: { label: "Pizzas", Icon: Pizza, table: "prestador_pizza" },
};

export function formatConfigKycStatus(status?: string | null): string {
  const s = String(status || "").toLowerCase();
  if (s === "approved" || s === "aprovado") return "KYC aprovado ✓";
  if (s === "rejected" || s === "rejeitado") return "Documentação rejeitada";
  if (s === "pending" || s === "pendente") return "KYC em análise ⏳";
  return "Cadastro registrado";
}

function normalizeItems(
  rawList: Array<{ categoria?: string | null; kyc_status?: string | null }>,
): RegisteredKycCategoryItem[] {
  const seen = new Set<KycCategoryKey>();
  const items: RegisteredKycCategoryItem[] = [];

  for (const row of rawList) {
    const key = String(row?.categoria || "").toLowerCase().trim() as KycCategoryKey;
    const meta = CONFIG_CATEGORY_META[key];
    if (!meta || seen.has(key)) continue;
    seen.add(key);
    items.push({
      categoria: key,
      label: meta.label,
      kyc_status: row?.kyc_status ?? null,
      statusLabel: formatConfigKycStatus(row?.kyc_status),
      Icon: meta.Icon,
    });
  }

  return items.sort((a, b) => a.label.localeCompare(b.label, "pt-BR", { sensitivity: "base" }));
}

export function useMyRegisteredKycCategories(userId?: string | null) {
  const [categories, setCategories] = useState<RegisteredKycCategoryItem[]>([]);
  const [loading, setLoading] = useState<boolean>(Boolean(userId));

  useEffect(() => {
    if (!userId) {
      setCategories([]);
      setLoading(false);
      return;
    }

    let cancelled = false;

    const load = async () => {
      setLoading(true);
      try {
        // 1. Caminho principal: RPC oficial admin_list_client_kyc_categories(auth.uid())
        const { data, error } = await (supabase as any).rpc("admin_list_client_kyc_categories", {
          p_user_id: userId,
        });

        if (!cancelled && !error && Array.isArray(data)) {
          setCategories(normalizeItems(data));
          setLoading(false);
          return;
        }
      } catch {
        // Fallback seguro abaixo
      }

      // 2. Fallback seguro: consulta direta nas tabelas de prestador do próprio auth.uid()
      try {
        const entries = Object.entries(CONFIG_CATEGORY_META) as Array<
          [KycCategoryKey, { label: string; Icon: LucideIcon; table: string }]
        >;

        const results = await Promise.all(
          entries.map(async ([categoria, meta]) => {
            try {
              const { data } = await supabase
                .from(meta.table)
                .select("kyc_status")
                .eq("user_id", userId)
                .maybeSingle();
              if (data) {
                return { categoria, kyc_status: (data as any).kyc_status ?? null };
              }
            } catch {
              // ignora tabela inacessível em ambientes parciais
            }
            return null;
          }),
        );

        if (!cancelled) {
          setCategories(
            normalizeItems(
              results.filter(Boolean) as Array<{ categoria: string; kyc_status: string | null }>,
            ),
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  return { categories, loading };
}
