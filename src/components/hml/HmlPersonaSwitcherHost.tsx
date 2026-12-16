import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { FlaskConical } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useAccessContext } from "@/hooks/useAccessContext";
import {
  HML_FOUNDER_EMAIL,
  OPEN_HML_PERSONA_SWITCHER_EVENT,
  isHomologacaoEnv,
  isHmlFounderSwitcherEnabled,
  type HmlEnvCheckOverrides,
} from "@/lib/hmlOnlyGate";
import { findHmlPersonaByEmail } from "@/lib/hmlPersonasRegistry";
import { HmlPersonaSwitcherModal } from "@/components/hml/HmlPersonaSwitcherModal";

export interface HmlPersonaSwitcherHostProps {
  /** Override exclusivo para testes automatizados */
  envOverride?: HmlEnvCheckOverrides;
}

/**
 * Host global do Seletor de Personas exclusivo de Homologação (xqujubbqcfqxkfczbidq).
 * Em Produção (`isHomologacaoEnv === false`), retorna estritamente `null` e não registra listeners.
 */
export function HmlPersonaSwitcherHost({ envOverride }: HmlPersonaSwitcherHostProps = {}) {
  const location = useLocation();
  const user = useCurrentUser();
  const { context: accessCtx } = useAccessContext();
  const [sessionEmail, setSessionEmail] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const isHml = isHomologacaoEnv(envOverride);

  // Fallback rápido direto do Supabase Auth para garantir que o e-mail exista
  // mesmo antes dos hooks de perfil/acesso terminarem as RPCs.
  useEffect(() => {
    if (!isHml) return;
    let active = true;

    const readSession = async () => {
      try {
        if (typeof supabase?.auth?.getSession !== "function") return;
        const { data } = await supabase.auth.getSession();
        if (active) {
          setSessionEmail(data?.session?.user?.email ?? null);
        }
      } catch {
        // ignore
      }
    };

    void readSession();

    const sub =
      typeof supabase?.auth?.onAuthStateChange === "function"
        ? supabase.auth.onAuthStateChange((_evt, session) => {
            if (active) {
              setSessionEmail(session?.user?.email ?? null);
            }
          })
        : null;

    return () => {
      active = false;
      sub?.data?.subscription?.unsubscribe();
    };
  }, [isHml]);

  const effectiveEmail = accessCtx?.email || user?.email || sessionEmail || null;
  const effectiveName = accessCtx?.nome || user?.name || null;
  const enabled = isHmlFounderSwitcherEnabled(effectiveEmail, envOverride);

  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  // Listener sempre ativo em HML para nunca perder o disparo do avatar durante
  // transições de sessão; valida fail-closed antes de abrir.
  useEffect(() => {
    if (!isHml) {
      setModalOpen(false);
      return;
    }
    const handleOpen = () => {
      if (enabledRef.current) {
        setModalOpen(true);
        return;
      }
      // Última checagem síncrona contra sessão atual caso auth ainda esteja sincronizando
      if (typeof supabase?.auth?.getSession === "function") {
        void Promise.resolve(supabase.auth.getSession())
          .then((res) => {
            const mail = res?.data?.session?.user?.email ?? null;
            if (mail) setSessionEmail(mail);
            if (isHmlFounderSwitcherEnabled(mail, envOverride)) {
              setModalOpen(true);
            }
          })
          .catch(() => undefined);
      }
    };
    window.addEventListener(OPEN_HML_PERSONA_SWITCHER_EVENT, handleOpen);
    return () => {
      window.removeEventListener(OPEN_HML_PERSONA_SWITCHER_EVENT, handleOpen);
    };
  }, [isHml, envOverride]);

  useEffect(() => {
    if (!enabled && modalOpen) {
      setModalOpen(false);
    }
  }, [enabled, modalOpen]);

  if (!isHml || !enabled) return null;

  const isImpersonatingOtherPersona =
    Boolean(effectiveEmail) && effectiveEmail!.trim().toLowerCase() !== HML_FOUNDER_EMAIL;
  const activePersona = findHmlPersonaByEmail(effectiveEmail);
  const hasHeaderSwitcherAlready =
    location.pathname === "/app/home" ||
    location.pathname === "/app/prestador/home" ||
    location.pathname.startsWith("/app/estabelecimento/");
  const showFloatingChip =
    isImpersonatingOtherPersona && !modalOpen && !hasHeaderSwitcherAlready;

  return (
    <>
      {/* Pílula discreta no topo esquerdo (jamais sobrepõe CTAs de rodapé nem "Informar problemas" à direita) */}
      {showFloatingChip && (
        <button
          type="button"
          data-testid="hml-active-persona-floating-btn"
          data-feedback-ui="true"
          onClick={() => setModalOpen(true)}
          title="Trocar persona HML ou voltar para Felipe (Super Admin)"
          className="fixed top-2.5 left-3 z-[1440] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#18100A]/95 hover:bg-amber-950/90 border border-amber-400/75 text-[10px] font-bold text-amber-300 shadow-[0_6px_20px_rgba(0,0,0,0.65)] cursor-pointer transition-all"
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
        envOverride={envOverride}
      />
    </>
  );
}

export default HmlPersonaSwitcherHost;
