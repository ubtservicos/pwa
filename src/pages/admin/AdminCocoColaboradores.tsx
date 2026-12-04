import { Truck } from "lucide-react";
import { useNavigate } from "react-router-dom";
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
  const navigate = useNavigate();

  return (
    <AssociationCollaboratorsPanel
      categoria="coleta_seletiva"
      title="Colaboradores — Associação de Coleta Seletiva"
      headerActions={
        <button
          type="button"
          data-testid="btn-shortcut-gestao-frota"
          onClick={() => navigate("/admin/coco/frota")}
          className="h-10 px-3.5 rounded-xl bg-[#09090B] hover:bg-zinc-900 border border-zinc-800 hover:border-[#00E676]/50 text-zinc-200 inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer transition-colors"
        >
          <Truck className="w-3.5 h-3.5 text-[#00E676]" />
          <span>Gestão de Frota</span>
        </button>
      }
    />
  );
}
