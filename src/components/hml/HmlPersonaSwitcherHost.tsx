import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { FlaskConical } from "lucide-react";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useAccessContext } from "@/hooks/useAccessContext";
import {
  HML_FOUNDER_EMAIL,
  OPEN_HML_PERSONA_SWITCHER_EVENT,
  isHmlFounderSwitcherEnabled,
} from "@/lib/hmlOnlyGate";
import { findHmlPersonaByEmail } from "@/lib/hmlPersonasRegistry";
import { HmlPersonaSwitcherModal } from "@/components/hml/HmlPersonaSwitcherModal";

/**
 * Host global do Seletor de Personas exclusivo de Homologação (xqujubbqcfqxkfczbidq).
 * Em Produção (`isHmlFounderSwitcherEnabled === false`), retorna estritamente `null`.
 */
export function HmlPersonaSwitcherHost() {
  const location = useLocation();
  const user = useCurrentUser();
  const { context: accessCtx } = useAccessContext();
  const [modalOpen, setModalOpen] = useState(false);

  const effectiveEmail = accessCtx?.email || user?.email || null;
  const effectiveName = accessCtx?.nome || user?.name || null;
  const enabled = isHmlFounderSwitcherEnabled(effectiveEmail);

  useEffect(() => {
    if (!enabled) {
      setModalOpen(false);
      return;
    }
    const handleOpen = () => setModalOpen(true);
    window.addEventListener(OPEN_HML_PERSONA_SWITCHER_EVENT, handleOpen);
    return () => {
      window.removeEventListener(OPEN_HML_PERSONA_SWITCHER_EVENT, handleOpen);
    };
  }, [enabled]);

  if (!enabled) return null;

  const isImpersonatingOtherPersona =
    Boolean(effectiveEmail) && effectiveEmail!.trim().toLowerCase() !== HML_FOUNDER_EMAIL;
  const activePersona = findHmlPersonaByEmail(effectiveEmail);
  const showFloatingChip =
    isImpersonatingOtherPersona && !modalOpen && location.pathname !== "/app/home";

  return (
    <>
      {/* Pílula discreta quando o fundador está em outra persona fora da Home (ex.: Loja, Caminhão ou Admin) */}
      {showFloatingChip && (
        <button
          type="button"
          data-testid="hml-active-persona-floating-btn"
          data-feedback-ui="true"
          onClick={() => setModalOpen(true)}
          title="Trocar persona HML ou voltar para Felipe (Super Admin)"
          className="fixed bottom-20 right-3 z-[1440] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-[#18100A]/95 hover:bg-amber-950/90 border border-amber-400/75 text-[10px] font-bold text-amber-300 shadow-[0_6px_20px_rgba(0,0,0,0.65)] cursor-pointer transition-all"
        >
          <FlaskConical size={12} className="text-amber-400 shrink-0" />
          <span className="max-w-[130px] truncate">
            HML · {activePersona ? `#${activePersona.order} ${activePersona.vertical}` : "Persona"}
          </span>
        </button>
      )}

      <HmlPersonaSwitcherModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        currentEmail={effectiveEmail}
        currentName={effectiveName}
      />
    </>
  );
}

export default HmlPersonaSwitcherHost;
