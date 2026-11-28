import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

export interface KycVaultSources {
  rg_cnh_frente_url?: string[];
  rg_cnh_verso_url?: string[];
  cnh_frente_url?: string[];
  cnh_verso_url?: string[];
  selfie_url?: string[];
  comprovante_residencia_url?: string[];
}

export interface KycVaultData {
  user_id: string | null;
  nome: string | null;
  cpf: string | null;
  telefone: string | null;
  chave_pix: string | null;
  gender: string | null;
  rg_cnh_frente_url: string | null;
  rg_cnh_verso_url: string | null;
  cnh_numero: string | null;
  cnh_categoria: string | null;
  cnh_frente_url: string | null;
  cnh_verso_url: string | null;
  selfie_url: string | null;
  comprovante_residencia_url: string | null;
  mei_cnpj: string | null;
  sources: KycVaultSources;
}

function cleanStr(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeVault(raw: any): KycVaultData | null {
  if (!raw || typeof raw !== "object" || !("user_id" in raw)) return null;
  if (!raw.user_id) return null;
  return {
    user_id: String(raw.user_id),
    nome: cleanStr(raw.nome),
    cpf: cleanStr(raw.cpf),
    telefone: cleanStr(raw.telefone),
    chave_pix: cleanStr(raw.chave_pix),
    gender: cleanStr(raw.gender),
    rg_cnh_frente_url: cleanStr(raw.rg_cnh_frente_url),
    rg_cnh_verso_url: cleanStr(raw.rg_cnh_verso_url),
    cnh_numero: cleanStr(raw.cnh_numero),
    cnh_categoria: cleanStr(raw.cnh_categoria),
    cnh_frente_url: cleanStr(raw.cnh_frente_url),
    cnh_verso_url: cleanStr(raw.cnh_verso_url),
    selfie_url: cleanStr(raw.selfie_url),
    comprovante_residencia_url: cleanStr(raw.comprovante_residencia_url),
    mei_cnpj: cleanStr(raw.mei_cnpj),
    sources: raw.sources && typeof raw.sources === "object" ? raw.sources : {},
  };
}

export function useKycVault() {
  const [vault, setVault] = useState<KycVaultData | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchVault = useCallback(async () => {
    setLoading(true);
    try {
      if (typeof (supabase as any).rpc !== "function") {
        setVault(null);
        return;
      }
      const { data, error } = await (supabase as any).rpc("get_my_kyc_vault");
      if (error || !data) {
        setVault(null);
        return;
      }
      setVault(normalizeVault(data));
    } catch {
      setVault(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchVault();
  }, [fetchVault]);

  return {
    vault,
    loading,
    refresh: fetchVault,
  };
}
