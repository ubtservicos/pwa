import React, { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { fetchAccessContext } from "@/hooks/useAccessContext";
import { hasEffectiveAdminDestination, resolveAdminDestination } from "@/lib/accessControl";

/**
 * Redireciona todas as rotas legadas `/app/associacao/*` e `/admin/associacao/dashboard`
 * para o painel administrativo oficial no AdminLayout da categoria da associação.
 */
export const LegacyAssociacaoRedirect = () => {
  const [target, setTarget] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const resolveTarget = async () => {
      const ctx = await fetchAccessContext(false);
      if (!active) return;
      if (!ctx || !ctx.user_id) {
        setTarget("/login");
        return;
      }
      if (hasEffectiveAdminDestination(ctx)) {
        setTarget(resolveAdminDestination(ctx));
        return;
      }
      setTarget("/app/home");
    };
    void resolveTarget();
    return () => {
      active = false;
    };
  }, []);

  if (!target) {
    return (
      <div
        style={{
          minHeight: "100svh",
          background: "#09090B",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontFamily: "DM Sans",
          color: "rgba(255,255,255,0.70)",
        }}
      >
        <span>Redirecionando para a Área Administrativa da Associação...</span>
      </div>
    );
  }

  return <Navigate to={target} replace />;
};

export const AssociacaoRoute = ({ children: _children }: { children?: React.ReactNode }) => {
  return <LegacyAssociacaoRedirect />;
};
