import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Loader2, ShieldCheck } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { CONFIG_CATEGORY_META } from "@/hooks/useMyRegisteredKycCategories";
import {
  ProviderKycWizardModal,
  type KycCategoryKey,
} from "@/components/kyc/ProviderKycWizardModal";
import { ProviderKycDossierView } from "@/components/kyc/ProviderKycDossierView";
import { ProviderKycDocumentsCard } from "@/components/provider/ProviderKycDocumentsCard";
import type { KycDossierPayload } from "@/lib/kycPdfExport";
import {
  readKycWizardResume,
  clearKycWizardResume,
} from "@/components/financeiro/MercadoPagoConnectBox";

function normalizeRouteCategory(raw?: string): KycCategoryKey {
  const c = String(raw || "").toLowerCase().trim().replace(/-/g, "_");
  if (c === "carros" || c === "carro") return "carros";
  if (c === "ambulantes" || c === "ambulante") return "ambulantes";
  if (c === "diaristas" || c === "diarista") return "diaristas";
  if (c === "beleza") return "beleza";
  if (c === "esportes_bem_estar") return "esportes_bem_estar";
  if (c === "casa_reparos") return "casa_reparos";
  if (c === "adegas" || c === "adega") return "adegas";
  if (c === "pizzas" || c === "pizza" || c === "pizzarias" || c === "pizzaria") return "pizzas";
  if (c === "arte_cultura" || c === "arte_e_cultura") return "arte_cultura";
  return "mototaxi";
}

export default function ConfigCategoriaKycPage() {
  const { categoria: rawCategoria } = useParams<{ categoria: string }>();
  const navigate = useNavigate();
  const user = useCurrentUser();
  const categoria = normalizeRouteCategory(rawCategoria);

  const [loading, setLoading] = useState(true);
  const [dossier, setDossier] = useState<KycDossierPayload | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardInitialStep, setWizardInitialStep] = useState(1);

  const loadDossier = useCallback(async () => {
    if (!user?.uid) return;
    setLoading(true);
    try {
      const { data, error } = await supabase.rpc("admin_get_provider_category_kyc_dossier", {
        p_user_id: user.uid,
        p_categoria: categoria,
      });
      if (error) throw error;
      const payload = data as KycDossierPayload;
      setDossier(payload);
      if (!payload?.categoria_dados) {
        setWizardOpen(true);
      }
    } catch (err) {
      console.warn("[ConfigCategoriaKycPage] Erro ao carregar dossiê:", err);
      setDossier(null);
    } finally {
      setLoading(false);
    }
  }, [user?.uid, categoria]);

  useEffect(() => {
    const resume = readKycWizardResume();
    if (resume && resume.category === categoria) {
      setWizardInitialStep(resume.step || 2);
      setWizardOpen(true);
      clearKycWizardResume();
    }
  }, [categoria]);

  useEffect(() => {
    void loadDossier();
  }, [loadDossier]);

  return (
    <div
      data-testid={`config-categoria-kyc-page-${categoria}`}
      className="min-h-dvh overflow-y-auto bg-[#09090B] text-white font-sans px-5 pt-5 pb-32 pb-[calc(8rem+env(safe-area-inset-bottom))]"
    >
      <div className="max-w-2xl mx-auto space-y-5">
        <header className="flex items-center gap-3">
          <button
            type="button"
            data-testid="config-categoria-kyc-back-btn"
            aria-label="Voltar"
            onClick={() => navigate("/app/config")}
            className="w-10 h-10 rounded-full bg-[#121215] border border-zinc-800 flex items-center justify-center text-white cursor-pointer shrink-0"
          >
            <ArrowLeft size={18} />
          </button>
          <h1
            data-testid="config-categoria-kyc-title"
            className="font-sans text-lg font-bold text-white m-0"
          >
            {CONFIG_CATEGORY_META[categoria].label}
          </h1>
        </header>

        {user?.uid && (
          <ProviderKycDocumentsCard
            userId={user.uid}
            category={String(rawCategoria || "").toLowerCase().includes("barco") ? "barcos" : categoria}
          />
        )}

        {loading ? (
          <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-8 flex items-center justify-center gap-2 text-xs text-zinc-400">
            <Loader2 size={16} className="animate-spin text-[#00E676]" />
            <span>Carregando seus dados...</span>
          </div>
        ) : dossier?.categoria_dados && user?.uid ? (
          <ProviderKycDossierView
            userId={user.uid}
            categoria={categoria}
            mode="self_edit"
            initialDossier={dossier}
            onSaved={() => void loadDossier()}
          />
        ) : (
          <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-[#00E676]/15 border border-[#00E676]/30 flex items-center justify-center text-[#00E676] mx-auto">
              <ShieldCheck size={24} />
            </div>
            <div className="space-y-1">
              <h2 className="font-sans text-base font-bold text-white m-0">
                Cadastro KYC ainda não concluído
              </h2>
              <p className="text-xs text-zinc-400 m-0">
                Finalize o cadastro guiado de {CONFIG_CATEGORY_META[categoria].label} para liberar a edição completa e exportação em PDF.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setWizardInitialStep(1);
                setWizardOpen(true);
              }}
              className="px-5 py-3 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold cursor-pointer"
            >
              Iniciar Cadastro Guiado
            </button>
          </div>
        )}
      </div>

      <ProviderKycWizardModal
        isOpen={wizardOpen}
        category={categoria}
        initialStep={wizardInitialStep}
        returnPath={`/app/config/servicos/${categoria}`}
        onClose={() => setWizardOpen(false)}
        onComplete={() => {
          setWizardOpen(false);
          void loadDossier();
        }}
      />
    </div>
  );
}
