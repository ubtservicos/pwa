import { Navigate, useParams } from "react-router-dom";
import { useAccessContext } from "@/hooks/useAccessContext";
import {
  getActiveEstablishmentMembership,
  type AccessContextData,
} from "@/lib/accessControl";
import { isPreLaunchAllowedEmail } from "@/lib/preLaunchAllowlist";
import AdminEstabelecimentoDetailPage from "@/pages/admin/AdminEstabelecimentoDetailPage";

export interface EstabelecimentoAdminMobilePageProps {
  accessContextOverride?: AccessContextData | null;
}

/**
 * Rota mobile-first `/app/estabelecimento/:id/admin`:
 * - Acessível apenas para `gestao`, `gerencia` do estabelecimento e Super Admin / allowlist;
 * - `colaborador` e `prestador` são redirecionados automaticamente para `/app/estabelecimento/:id/home`;
 * - Mantém a `EstabelecimentoBottomNav` fixa na base, sem sidebar desktop nem botão "Voltar para Estabelecimentos".
 */
export default function EstabelecimentoAdminMobilePage({
  accessContextOverride,
}: EstabelecimentoAdminMobilePageProps = {}) {
  const { id } = useParams<{ id: string }>();
  const accessHook = useAccessContext();
  const accessCtx =
    accessContextOverride !== undefined ? accessContextOverride : accessHook.context;
  const isLoadingCtx = accessContextOverride === undefined && accessHook.loading;

  if (isLoadingCtx) {
    return (
      <div className="min-h-dvh bg-[#09090B] text-zinc-400 flex items-center justify-center text-xs">
        Carregando área administrativa...
      </div>
    );
  }

  const isSuperOrAllowed =
    accessCtx?.global_role === "super_admin" ||
    accessCtx?.global_role === "admin" ||
    isPreLaunchAllowedEmail(accessCtx?.email);
  const myMembership = getActiveEstablishmentMembership(accessCtx, id);
  const canOpenMobileAdmin =
    isSuperOrAllowed ||
    myMembership?.role === "gestao" ||
    myMembership?.role === "gerencia";

  if (!canOpenMobileAdmin && id) {
    return <Navigate to={`/app/estabelecimento/${id}/home`} replace />;
  }

  return (
    <AdminEstabelecimentoDetailPage
      mobileMode
      accessContextOverride={accessContextOverride}
    />
  );
}
