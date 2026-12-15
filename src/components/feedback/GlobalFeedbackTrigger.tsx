import { useCallback, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { MessageSquareWarning } from "lucide-react";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useAccessContext } from "@/hooks/useAccessContext";
import { isAppNavEligiblePath } from "@/lib/preLaunchAccess";
import {
  collectFeedbackTechnicalContext,
  getFeedbackTrackedEvents,
  inferFailingAction,
  inferRoleModeFromPath,
  installFeedbackContextTracker,
  trackRouteVisit,
  type FeedbackTechnicalContext,
} from "@/lib/feedbackContextTracker";
import {
  captureAutoFeedbackScreenshot,
  type AutoScreenshotResult,
} from "@/lib/autoScreenshotCapture";
import { ReportProblemModal } from "@/components/feedback/ReportProblemModal";

export const OPEN_REPORT_PROBLEM_EVENT = "ubt:open-report-problem-modal";

export function openReportProblemModal() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(OPEN_REPORT_PROBLEM_EVENT));
  }
}

export function GlobalFeedbackTrigger() {
  const location = useLocation();
  const user = useCurrentUser();
  const { context: accessCtx } = useAccessContext();

  const [capturing, setCapturing] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [screenshot, setScreenshot] = useState<AutoScreenshotResult | null>(null);
  const [inferredAction, setInferredAction] = useState("");
  const [technicalContext, setTechnicalContext] = useState<FeedbackTechnicalContext | null>(null);

  const fullRoute = `${location.pathname}${location.search || ""}`;
  const isAuthenticated = Boolean(accessCtx?.user_id || user?.uid);
  const isAppScreen = isAppNavEligiblePath(location.pathname);

  useEffect(() => {
    installFeedbackContextTracker();
  }, []);

  useEffect(() => {
    trackRouteVisit(location.pathname, location.search || "");
  }, [location.pathname, location.search]);

  const handleOpenWithAutoCapture = useCallback(async () => {
    if (capturing || modalOpen) return;
    setCapturing(true);
    try {
      // 1) Captura print ANTES de montar o modal (nunca fotografa o próprio modal)
      const shot = await captureAutoFeedbackScreenshot();
      const roleMode = inferRoleModeFromPath(location.pathname, isAuthenticated);
      const events = getFeedbackTrackedEvents();
      const inferred = inferFailingAction(events, fullRoute);
      const techCtx = await collectFeedbackTechnicalContext({
        routePath: fullRoute,
        roleMode,
        screenshotNote: shot.note,
        authenticated: isAuthenticated,
        userRole: accessCtx?.global_role || "usuario",
        isCnpj: Boolean(accessCtx?.is_cnpj),
      });

      setScreenshot(shot);
      setInferredAction(inferred);
      setTechnicalContext(techCtx);
      setModalOpen(true);
    } finally {
      setCapturing(false);
    }
  }, [capturing, modalOpen, location.pathname, isAuthenticated, fullRoute]);

  useEffect(() => {
    const onOpenEvent = () => {
      void handleOpenWithAutoCapture();
    };
    window.addEventListener(OPEN_REPORT_PROBLEM_EVENT, onOpenEvent);
    return () => {
      window.removeEventListener(OPEN_REPORT_PROBLEM_EVENT, onOpenEvent);
    };
  }, [handleOpenWithAutoCapture]);

  return (
    <>
      {/* Botão discreto e acessível no topo central do App autenticado (sem colidir com voltar, sino ou docks) */}
      {isAppScreen && isAuthenticated && !modalOpen && (
        <button
          type="button"
          data-testid="global-report-problem-btn"
          data-feedback-ui="true"
          disabled={capturing}
          onClick={() => void handleOpenWithAutoCapture()}
          title="Informar problemas, enviar sugestão ou tirar dúvida"
          className="fixed top-2 left-1/2 -translate-x-1/2 z-[1450] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#121215]/90 hover:bg-[#18181B] backdrop-blur-md border border-zinc-700/80 hover:border-[#00E676]/60 text-[10px] font-bold text-zinc-200 hover:text-white shadow-[0_4px_16px_rgba(0,0,0,0.45)] cursor-pointer transition-all select-none"
        >
          <MessageSquareWarning size={12} className="text-[#00E676] shrink-0" />
          <span className="whitespace-nowrap">
            {capturing ? "Capturando..." : "Informar problemas"}
          </span>
        </button>
      )}

      <ReportProblemModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        screenshot={screenshot}
        inferredAction={inferredAction}
        technicalContext={technicalContext}
        routePath={fullRoute}
        userId={accessCtx?.user_id || user?.uid || null}
        userName={accessCtx?.nome || user?.name || null}
        userEmail={accessCtx?.email || user?.email || null}
        roleMode={inferRoleModeFromPath(location.pathname, isAuthenticated)}
      />
    </>
  );
}

export default GlobalFeedbackTrigger;
