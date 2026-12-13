import { useState } from "react";
import { ArrowRight, CheckCircle2, Link2, Loader2, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";

export interface UserMpLinkStepModalProps {
  isOpen: boolean;
  onClose: () => void;
  verticalName?: string;
  returnTo?: string;
}

export function UserMpLinkStepModal({
  isOpen,
  onClose,
  verticalName,
  returnTo = "/app/prestador/home",
}: UserMpLinkStepModalProps) {
  const [connecting, setConnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleStartOAuth = async () => {
    setConnecting(true);
    setErrorMsg(null);
    try {
      const { data, error } = await supabase.functions.invoke("mp-oauth", {
        body: {
          action: "start",
          return_to: returnTo,
        },
      });

      if (error || !data?.auth_url) {
        const msg =
          data?.message ||
          data?.error ||
          error?.message ||
          "Não foi possível iniciar a conexão com o Mercado Pago.";
        setErrorMsg(msg);
        toast.error(msg);
        return;
      }

      window.location.href = String(data.auth_url);
    } catch (err: any) {
      const msg = err?.message || "Erro ao iniciar vínculo com o Mercado Pago.";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setConnecting(false);
    }
  };

  return (
    <div
      data-testid="user-mp-link-step-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-mp-step-title"
      className="fixed inset-0 z-[2000] flex items-center justify-center p-3 sm:p-4 overflow-y-auto bg-black/80 backdrop-blur-sm"
    >
      <div className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden rounded-3xl bg-[#121215] border border-zinc-800 shadow-[0_24px_80px_rgba(0,0,0,0.8)] text-zinc-100">
        {/* Header fixo */}
        <div className="shrink-0 flex items-start justify-between gap-3 px-5 py-4 border-b border-zinc-800 bg-[#09090B]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#009EE3]/15 border border-[#009EE3]/40 flex items-center justify-center text-[#009EE3] shrink-0">
              <Link2 className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[10px] font-mono uppercase tracking-widest text-[#00E676] font-bold block">
                Etapa 3 de 3 · Vínculo MP
              </span>
              <h2
                id="user-mp-step-title"
                className="font-display text-base sm:text-lg font-extrabold text-white m-0 leading-tight"
              >
                Vincule sua Conta Mercado Pago
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={connecting}
            aria-label="Fechar modal de Vínculo MP"
            className="shrink-0 p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition cursor-pointer bg-transparent border-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Corpo rolável */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-5 space-y-4">
          <p className="text-sm text-zinc-200 leading-relaxed m-0">
            Para vender ou prestar serviços
            {verticalName ? (
              <>
                {" "}
                em <strong className="text-white">{verticalName}</strong>
              </>
            ) : null}
            , conecte sua conta <strong className="text-white">Mercado Pago</strong> via OAuth
            oficial.
          </p>

          <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-4 space-y-2.5 text-xs text-zinc-300">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#00E676] shrink-0 mt-0.5" />
              <span>
                <strong className="text-white">Split automático (90% direto na sua conta):</strong>{" "}
                você recebe diretamente no seu Mercado Pago sem intermediários.
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-[#009EE3] shrink-0 mt-0.5" />
              <span>
                <strong className="text-white">100% seguro e gratuito:</strong> a UBT nunca tem
                acesso à sua senha do Mercado Pago. Ao concluir, você ganha o selo{" "}
                <strong className="text-[#00E676]">Vínculo MP</strong>.
              </span>
            </div>
          </div>

          {errorMsg && (
            <div
              role="alert"
              data-testid="user-mp-step-error"
              className="rounded-xl bg-rose-500/15 border border-rose-500/40 p-3 text-xs text-rose-200"
            >
              {errorMsg}
            </div>
          )}
        </div>

        {/* Rodapé fixo */}
        <div className="shrink-0 px-5 py-4 border-t border-zinc-800 bg-[#09090B] flex items-center gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={connecting}
            className="px-4 py-3 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            Agora não
          </button>
          <button
            type="button"
            data-testid="user-mp-step-connect-btn"
            disabled={connecting}
            onClick={() => void handleStartOAuth()}
            className="flex-1 py-3 px-4 rounded-xl bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-extrabold text-xs uppercase tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer border-0 transition disabled:opacity-60"
          >
            {connecting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Conectando...</span>
              </>
            ) : (
              <>
                <span>Conectar Mercado Pago</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

export default UserMpLinkStepModal;
