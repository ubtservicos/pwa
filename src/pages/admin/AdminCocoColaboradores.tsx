import { AssociationCollaboratorsPanel } from "@/components/admin/AssociationCollaboratorsPanel";

// Re-exports mantidos exclusivamente para compatibilidade retroativa com fluxos legados (ex.: CocoOnboardingPage)
export type ColaboradorPerfil = "prestador" | "colaborador_administrativo" | "alta_gestao";
export type ColaboradorStatusAprovacao = "pendente" | "aprovado" | "rejeitado";

export interface ColaboradorCoco {
  id: string;
  nome: string;
  telefone?: string | null;
  status?: string | null;
  is_ativo: boolean;
  user_id?: string | null;
  ubt_slug?: string | null;
  perfil: ColaboradorPerfil;
  status_aprovacao: ColaboradorStatusAprovacao;
  aprovado_em?: string | null;
  created_at?: string;
}

export const PHONE_REGEX = /^\(\d{2}\)\s\d{4,5}-\d{4}$/;

export function formatPhoneRegexMask(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 11);
  if (digits.length <= 2) {
    return digits.length > 0 ? `(${digits}` : "";
  }
  if (digits.length <= 6) {
    return digits.replace(/^(\d{2})(\d{0,4})$/, "($1) $2");
  }
  if (digits.length <= 10) {
    return digits.replace(/^(\d{2})(\d{4})(\d{0,4})$/, "($1) $2-$3");
  }
  return digits.replace(/^(\d{2})(\d{5})(\d{0,4})$/, "($1) $2-$3");
}

export default function AdminCocoColaboradores() {
  return (
    <AssociationCollaboratorsPanel
      categoria="coleta_seletiva"
      title="Colaboradores — Associação de Coleta Seletiva"
    />
  );
}
