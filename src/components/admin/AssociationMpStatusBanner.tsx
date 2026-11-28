import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Link2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { MercadoPagoConnectModal } from "@/components/MercadoPagoConnectModal";

export interface AssociationMpStatus {
  connected: boolean;
  source: "association" | "gestor" | null;
  mercado_pago_user_id: string | null;
  connected_at: string | null;
  ambiente: string | null;
}

export interface AssociationMpStatusBannerProps {
  associationId?: string | null;
  associationName?: string | null;
  className?: string;
}

export function AssociationMpStatusBanner({
  associationId,
  associationName,
  className = "",
}: AssociationMpStatusBannerProps) {
  const [status, setStatus] = useState<AssociationMpStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);

  useEffect(() => {
    if (!associationId) {
      setStatus(null);
      return;
    }

    let active = true;
    const loadStatus = async () => {
      setLoading(true);
      try {
        if (typeof (supabase as any).rpc !== "function") {
          if (active) setStatus(null);
          return;
        }
        const { data, error } = await (supabase as any).rpc("get_association_mp_status", {
          p_associacao_id: associationId,
        });
        if (!active) return;
        if (error || !data || typeof data !== "object" || !("connected" in data)) {
          setStatus(null);
          return;
        }
        setStatus({
          connected: Boolean((data as any).connected),
          source: (data as any).source ?? null,
          mercado_pago_user_id: (data as any).mercado_pago_user_id ?? null,
          connected_at: (data as any).connected_at ?? null,
          ambiente: (data as any).ambiente ?? null,
        });
      } catch {
        if (active) setStatus(null);
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadStatus();
    return () => {
      active = false;
    };
  }, [associationId]);

  if (!associationId || loading || !status) {
    return null;
  }

  if (status.connected) {
    return (
      <div
        data-testid="association-mp-connected-badge"
        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-500/10 border border-[#00E676]/35 text-[#00E676] text-xs font-semibold ${className}`}
      >
        <CheckCircle2 className="w-4 h-4 shrink-0" />
        <span>Mercado Pago Conectado</span>
        {status.mercado_pago_user_id && (
          <span className="font-mono text-[11px] text-emerald-300/80">
            · ID {status.mercado_pago_user_id}
          </span>
        )}
      </div>
    );
  }

  return (
    <>
      <div
        data-testid="association-mp-unlinked-alert"
        className={`rounded-2xl bg-amber-500/10 border border-amber-500/35 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${className}`}
      >
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
            <AlertTriangle className="w-4 h-4" />
          </div>
          <div className="space-y-0.5">
            <p className="text-xs sm:text-sm font-bold text-amber-200 m-0 leading-snug">
              Conta Mercado Pago da Associação não vinculada
              {associationName ? ` (${associationName})` : ""}
            </p>
            <p className="text-xs text-amber-100/75 m-0 leading-relaxed">
              Necessária para receber repasses automáticos de taxa da associação.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="px-4 py-2.5 rounded-xl bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-extrabold text-xs uppercase tracking-wider inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer border-0 transition-colors"
        >
          <Link2 className="w-3.5 h-3.5" />
          <span>Vincular / Configurar Mercado Pago</span>
        </button>
      </div>

      <MercadoPagoConnectModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        returnTo={typeof window !== "undefined" ? window.location.pathname : "/admin"}
      />
    </>
  );
}

export default AssociationMpStatusBanner;
