import { useState } from "react";
import { useLocation } from "react-router-dom";
import { ArrowRight, CheckCircle2, KeyRound, Link2 } from "lucide-react";
import { useActivationStatus } from "@/hooks/useActivationStatus";
import { UserPixKeyStepModal } from "@/components/funnel/UserPixKeyStepModal";
import { UserMpLinkStepModal } from "@/components/funnel/UserMpLinkStepModal";

export interface ActivationNextStepCardProps {
  /**
   * "general" (aba Comprar — AppHome): Funil 3 Steps -> Step 1 Onboard -> Step 2 Chave-Pix
   * "provider" (aba Vender — PrestadorHome): Funil 3 Steps -> Step 1 Onboard -> Step 2 Chave-Pix -> Step 3 Vínculo MP
   */
  mode?: "general" | "provider";
  /** Rota para retornar após concluir o Vínculo MP (padrão: pathname atual) */
  returnTo?: string;
  className?: string;
}

export function ActivationNextStepCard({
  mode = "general",
  returnTo,
  className = "",
}: ActivationNextStepCardProps) {
  const location = useLocation();
  const { status, loading, hasPixKey, step3MpDone, refresh } = useActivationStatus();
  const [pixModalOpen, setPixModalOpen] = useState(false);
  const [mpModalOpen, setMpModalOpen] = useState(false);

  const isProviderMode = mode === "provider";

  if (loading || !status) {
    return null;
  }

  // Na aba Comprar, só sugere Chave-Pix se ainda não cadastrou (Step 2); na aba Vender, guia Step 2 (Chave-Pix) -> Step 3 (Vínculo MP)
  const activeStep: "pix" | "mercadopago" | "completed" = !hasPixKey
    ? "pix"
    : isProviderMode && !step3MpDone
      ? "mercadopago"
      : "completed";

  if (activeStep === "completed") {
    return null;
  }

  const effectiveReturnTo =
    returnTo || location.pathname || (isProviderMode ? "/app/prestador/home" : "/app/home");

  const completedSteps = status.completed_steps;
  const progressPct = Math.min(100, Math.round((completedSteps / 3) * 100));
  const isStep2Pix = activeStep === "pix";

  return (
    <>
      <section
        data-testid="activation-next-step-card"
        data-mode={mode}
        data-next-step={activeStep}
        className={`rounded-2xl bg-[#121215] border border-zinc-800 p-4 sm:p-5 shadow-lg space-y-3.5 ${className}`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#00E676] font-bold">
            <CheckCircle2 className="w-3.5 h-3.5 text-[#00E676]" />
            <span>{completedSteps} de 3 concluídos</span>
          </div>
          <span className="text-[11px] font-mono text-zinc-400">
            {isStep2Pix ? "Etapa 2 de 3 · Chave-Pix" : "Etapa 3 de 3 · Vínculo MP"}
          </span>
        </div>

        <div className="h-1.5 w-full rounded-full bg-zinc-900 overflow-hidden">
          <div
            className="h-full rounded-full bg-[#00E676] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 pt-0.5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#00E676]/15 border border-[#00E676]/30 flex items-center justify-center text-[#00E676] shrink-0">
              {isStep2Pix ? <KeyRound className="w-5 h-5" /> : <Link2 className="w-5 h-5" />}
            </div>
            <div className="space-y-1">
              <h2 className="font-display text-sm sm:text-base font-extrabold text-zinc-50 m-0 leading-snug">
                {isStep2Pix
                  ? "Etapa 2 de 3 · Cadastre sua Chave-Pix"
                  : "Etapa 3 de 3 · Vincule sua conta Mercado Pago"}
              </h2>
              <p className="text-xs text-zinc-400 font-sans m-0 leading-relaxed">
                {isStep2Pix
                  ? "Receba comissões de apadrinhamento e libere a próxima etapa para atuar na aba Vender."
                  : "Obrigatório para vender ou prestar serviços e receber os 90% na hora via split automático."}
              </p>
            </div>
          </div>

          {isStep2Pix ? (
            <button
              type="button"
              onClick={() => setPixModalOpen(true)}
              className="w-full sm:w-auto px-4 py-3 rounded-xl bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-extrabold text-xs uppercase tracking-wider inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer border-0 transition-colors"
            >
              <span>Cadastrar Chave-Pix</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setMpModalOpen(true)}
              className="w-full sm:w-auto px-4 py-3 rounded-xl bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-extrabold text-xs uppercase tracking-wider inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer border-0 transition-colors"
            >
              <span>Vincular Mercado Pago</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </section>

      <UserPixKeyStepModal
        isOpen={pixModalOpen}
        onClose={() => setPixModalOpen(false)}
        triggerReason={isProviderMode ? "provider_onboarding" : "manual"}
        initialPixKey={status.chave_pix}
        initialPixKeyType={status.tipo_chave_pix}
        onSaved={() => {
          setPixModalOpen(false);
          void refresh();
          if (isProviderMode && !step3MpDone) {
            setMpModalOpen(true);
          }
        }}
      />

      <UserMpLinkStepModal
        isOpen={mpModalOpen}
        onClose={() => setMpModalOpen(false)}
        returnTo={effectiveReturnTo}
      />
    </>
  );
}

export default ActivationNextStepCard;
