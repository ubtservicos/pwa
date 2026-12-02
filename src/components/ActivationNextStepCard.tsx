import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowRight, CheckCircle2, FileCheck2, KeyRound, Link2 } from "lucide-react";
import { useActivationStatus } from "@/hooks/useActivationStatus";
import { MercadoPagoConnectModal } from "@/components/MercadoPagoConnectModal";
import { PixKeyQuickModal } from "@/components/PixKeyQuickModal";

export interface ActivationNextStepCardProps {
  /**
   * "general" (padrão — AppHome): Passo 2 Cadastro Complementar -> Passo 3 Chave Pix (Zero Atrito, sem Mercado Pago)
   * "provider" (PrestadorHome): Passo 2 Cadastro Complementar -> Passo 3 Mercado Pago OAuth (90% nativo)
   */
  mode?: "general" | "provider";
  /** Rota para retornar após concluir o Passo 2 ou Passo 3 (padrão: pathname atual) */
  returnTo?: string;
  className?: string;
}

export function ActivationNextStepCard({
  mode = "general",
  returnTo,
  className = "",
}: ActivationNextStepCardProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { status, loading, nextStep, providerNextStep, refresh } = useActivationStatus();
  const [mpModalOpen, setMpModalOpen] = useState(false);
  const [pixModalOpen, setPixModalOpen] = useState(false);

  const isProviderMode = mode === "provider";
  const activeStep = isProviderMode ? providerNextStep : nextStep;

  if (loading || !status || !activeStep || activeStep === "completed") {
    return null;
  }

  const effectiveReturnTo =
    returnTo || location.pathname || (isProviderMode ? "/app/prestador/home" : "/app/home");

  const completedSteps = isProviderMode
    ? status.provider_completed_steps
    : status.completed_steps;

  const progressPct = Math.min(
    100,
    Math.round((completedSteps / Math.max(1, status.total_steps)) * 100),
  );

  const isStep2 = activeStep === "complementary";

  return (
    <>
      <section
        data-testid="activation-next-step-card"
        data-mode={mode}
        data-next-step={activeStep}
        className={`rounded-2xl bg-[#121215] border border-zinc-800 p-4 sm:p-5 shadow-lg space-y-3.5 ${className}`}
      >
        {/* Progresso compacto (Passo 1 já concluído) */}
        <div className="flex items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#00E676] font-bold">
            <CheckCircle2 className="w-3.5 h-3.5 text-[#00E676]" />
            <span>
              {completedSteps} de {status.total_steps} concluídos
            </span>
          </div>
          <span className="text-[11px] font-mono text-zinc-400">
            {isStep2 ? "Passo 2 de 3" : "Passo 3 de 3"}
          </span>
        </div>

        <div className="h-1.5 w-full rounded-full bg-zinc-900 overflow-hidden">
          <div
            className="h-full rounded-full bg-[#00E676] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Próxima missão única */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 pt-0.5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#00E676]/15 border border-[#00E676]/30 flex items-center justify-center text-[#00E676] shrink-0">
              {isStep2 ? (
                <FileCheck2 className="w-5 h-5" />
              ) : isProviderMode ? (
                <Link2 className="w-5 h-5" />
              ) : (
                <KeyRound className="w-5 h-5" />
              )}
            </div>
            <div className="space-y-1">
              <h2 className="font-display text-sm sm:text-base font-extrabold text-zinc-50 m-0 leading-snug">
                {isStep2
                  ? "Passo 2 de 3 · Complete seu cadastro em Ubatuba"
                  : isProviderMode
                    ? "Passo 3 de 3 · Vincule sua conta Mercado Pago"
                    : "Passo 3 de 3 · Informe sua Chave Pix"}
              </h2>
              <p className="text-xs text-zinc-400 font-sans m-0 leading-relaxed">
                {isStep2
                  ? "Informe seus bairros e praias para personalizar sua experiência e liberar o próximo passo."
                  : isProviderMode
                    ? "Obrigatório para prestar serviços e receber os 90% na hora via split automático."
                    : "Cadastre sua Chave Pix para receber suas comissões de apadrinhamento todo dia 15 — sem precisar criar conta bancária nova."}
              </p>
            </div>
          </div>

          {isStep2 ? (
            <button
              type="button"
              onClick={() =>
                navigate(
                  `/atualizacao-cadastral?returnTo=${encodeURIComponent(effectiveReturnTo)}`,
                )
              }
              className="w-full sm:w-auto px-4 py-3 rounded-xl bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-extrabold text-xs uppercase tracking-wider inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer border-0 transition-colors"
            >
              <span>Completar cadastro</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : isProviderMode ? (
            <button
              type="button"
              onClick={() => setMpModalOpen(true)}
              className="w-full sm:w-auto px-4 py-3 rounded-xl bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-extrabold text-xs uppercase tracking-wider inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer border-0 transition-colors"
            >
              <span>Configurar Mercado Pago</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setPixModalOpen(true)}
              className="w-full sm:w-auto px-4 py-3 rounded-xl bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-extrabold text-xs uppercase tracking-wider inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer border-0 transition-colors"
            >
              <span>Cadastrar Chave Pix</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </section>

      {isProviderMode ? (
        <MercadoPagoConnectModal
          isOpen={mpModalOpen}
          onClose={() => setMpModalOpen(false)}
          returnTo={effectiveReturnTo}
        />
      ) : (
        <PixKeyQuickModal
          isOpen={pixModalOpen}
          onClose={() => setPixModalOpen(false)}
          initialPixKey={status.chave_pix}
          initialPixKeyType={status.tipo_chave_pix}
          onSaved={() => {
            void refresh();
          }}
        />
      )}
    </>
  );
}

export default ActivationNextStepCard;
