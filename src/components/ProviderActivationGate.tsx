import React, { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, FileCheck2, Link2, ShieldAlert } from "lucide-react";
import { useActivationStatus } from "@/hooks/useActivationStatus";
import { MercadoPagoConnectModal } from "@/components/MercadoPagoConnectModal";
import {
  ProviderKycWizardModal,
  type KycCategoryKey,
} from "@/components/kyc/ProviderKycWizardModal";
import {
  readKycWizardResume,
  clearKycWizardResume,
} from "@/components/financeiro/MercadoPagoConnectBox";

export interface ProviderActivationGateProps {
  children: React.ReactNode;
  returnTo?: string;
  verticalName?: string;
  kycCategory?: KycCategoryKey;
}

export function ProviderActivationGate({
  children,
  returnTo,
  verticalName = "esta categoria",
  kycCategory,
}: ProviderActivationGateProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { status, loading, step2Done, step3MpDone } = useActivationStatus();
  const [mpModalOpen, setMpModalOpen] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardInitialStep, setWizardInitialStep] = useState(1);

  useEffect(() => {
    if (!kycCategory) return;
    const resume = readKycWizardResume();
    if (resume && resume.category === kycCategory) {
      setWizardInitialStep(resume.step || 2);
      setWizardOpen(true);
      clearKycWizardResume();
    }
  }, [kycCategory]);

  // Enquanto carrega ou quando não há status retornado (ex.: sessão ausente/fallback), não bloqueia indevidamente
  if (loading) {
    return (
      <div className="min-h-[100svh] bg-[#09090B] text-zinc-300 flex items-center justify-center p-6">
        <div className="text-xs font-mono text-zinc-400">Verificando etapas da sua conta...</div>
      </div>
    );
  }

  if (!status || (step2Done && step3MpDone)) {
    return <>{children}</>;
  }

  const effectiveReturnTo = returnTo || location.pathname || "/app/prestador/home";
  const missingStep2 = !step2Done;

  return (
    <div
      data-testid="provider-activation-gate"
      data-missing-step={missingStep2 ? "complementary" : "mercadopago"}
      className="min-h-[100svh] bg-[#09090B] text-zinc-100 flex flex-col items-center justify-center p-6"
    >
      <div className="w-full max-w-md rounded-3xl bg-[#121215] border border-zinc-800 p-6 sm:p-7 shadow-2xl space-y-5">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => navigate("/app/prestador/home")}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-400 hover:text-white bg-transparent border-0 p-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Voltar</span>
          </button>
          <span className="text-[10px] font-mono uppercase tracking-widest text-[#00E676] font-bold">
            {missingStep2 ? "Passo 2 de 3" : "Passo 3 de 3"}
          </span>
        </div>

        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[#00E676]/15 border border-[#00E676]/30 flex items-center justify-center text-[#00E676] shrink-0">
            {missingStep2 ? <FileCheck2 className="w-6 h-6" /> : <Link2 className="w-6 h-6" />}
          </div>
          <div className="space-y-1">
            <h1 className="font-display text-lg sm:text-xl font-extrabold text-white m-0 leading-snug">
              {missingStep2
                ? "Complete seu cadastro em Ubatuba"
                : "Vincule sua conta Mercado Pago"}
            </h1>
            <p className="text-xs sm:text-sm text-zinc-400 font-sans m-0 leading-relaxed">
              {missingStep2
                ? `Antes de atuar como prestador em ${verticalName}, finalize seus bairros e dados complementares.`
                : `Para atuar e receber repasses automáticos em ${verticalName}, vincule sua conta Mercado Pago.`}
            </p>
          </div>
        </div>

        <div className="p-3.5 rounded-2xl bg-[#09090B] border border-zinc-800 flex items-start gap-2.5">
          <ShieldAlert className="w-4 h-4 text-[#00E676] shrink-0 mt-0.5" />
          <p className="text-xs text-zinc-400 m-0 leading-relaxed">
            Você continua podendo usar o app normalmente como cliente (Tomador). Esta etapa libera exclusivamente o modo Prestador e recebimentos.
          </p>
        </div>

        {missingStep2 ? (
          <button
            type="button"
            onClick={() =>
              navigate(
                `/atualizacao-cadastral?returnTo=${encodeURIComponent(effectiveReturnTo)}`,
              )
            }
            className="w-full py-3.5 px-5 rounded-2xl bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-extrabold text-xs sm:text-sm uppercase tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer border-0 transition-colors"
          >
            <span>Completar Cadastro em Ubatuba</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setMpModalOpen(true)}
            className="w-full py-3.5 px-5 rounded-2xl bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-extrabold text-xs sm:text-sm uppercase tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer border-0 transition-colors"
          >
            <span>Configurar Conta Mercado Pago</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        )}
      </div>

      <MercadoPagoConnectModal
        isOpen={mpModalOpen}
        onClose={() => setMpModalOpen(false)}
        returnTo={effectiveReturnTo}
      />

      {kycCategory && (
        <ProviderKycWizardModal
          isOpen={wizardOpen}
          category={kycCategory}
          initialStep={wizardInitialStep}
          returnPath={effectiveReturnTo}
          onClose={() => setWizardOpen(false)}
          onComplete={() => {
            setWizardOpen(false);
            navigate(effectiveReturnTo, { replace: true });
          }}
        />
      )}
    </div>
  );
}

export default ProviderActivationGate;
