import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useAccessContext } from "@/hooks/useAccessContext";
import {
  HML_TOKEN_CHANGED_EVENT,
  isHomologacaoEnv,
  openHmlPersonaSwitcherModal,
  shouldShowHmlHeaderSwitcher,
  type HmlEnvCheckOverrides,
} from "@/lib/hmlOnlyGate";

export interface HmlHeaderAvatarButtonProps {
  /** Override exclusivo para testes automatizados */
  envOverride?: HmlEnvCheckOverrides;
  className?: string;
}

/**
 * Bolinha de perfil com anel âmbar para abrir o Seletor de Personas HML
 * em 1 toque a partir do header de painéis de Estabelecimento e Prestadores.
 * Em Produção (ou para usuários comuns em HML), retorna estritamente `null`.
 */
export function HmlHeaderAvatarButton({
  envOverride,
  className = "",
}: HmlHeaderAvatarButtonProps) {
  const user = useCurrentUser();
  const { context: accessCtx } = useAccessContext();
  const [sessionEmail, setSessionEmail] = useState<string | null>(null);
  const [, setTokenTick] = useState(0);
  const isHml = isHomologacaoEnv(envOverride);

  useEffect(() => {
    if (!isHml) return;
    let active = true;
    const onTokenChanged = () => {
      if (active) setTokenTick((t) => t + 1);
    };
    if (typeof window !== "undefined") {
      window.addEventListener(HML_TOKEN_CHANGED_EVENT, onTokenChanged);
      window.addEventListener("storage", onTokenChanged);
    }
    if (typeof supabase?.auth?.getSession === "function") {
      void Promise.resolve(supabase.auth.getSession())
        .then((res) => {
          if (active) setSessionEmail(res?.data?.session?.user?.email ?? null);
        })
        .catch(() => undefined);
    }
    const sub =
      typeof supabase?.auth?.onAuthStateChange === "function"
        ? supabase.auth.onAuthStateChange((_evt, session) => {
            if (active) {
              setSessionEmail(session?.user?.email ?? null);
              setTokenTick((t) => t + 1);
            }
          })
        : null;
    return () => {
      active = false;
      if (typeof window !== "undefined") {
        window.removeEventListener(HML_TOKEN_CHANGED_EVENT, onTokenChanged);
        window.removeEventListener("storage", onTokenChanged);
      }
      sub?.data?.subscription?.unsubscribe?.();
    };
  }, [isHml]);

  const effectiveEmail = accessCtx?.email || user?.email || sessionEmail || null;
  if (!shouldShowHmlHeaderSwitcher(effectiveEmail, envOverride)) {
    return null;
  }

  const displayName = accessCtx?.nome || user?.name || "HML";
  const initials =
    displayName
      .split(" ")
      .filter(Boolean)
      .map((p) => p[0])
      .slice(0, 2)
      .join("")
      .toUpperCase() || "HM";

  return (
    <button
      type="button"
      data-testid="hml-header-persona-avatar-btn"
      aria-label="Trocar Usuário de Teste (HML)"
      title="Trocar Usuário de Teste (HML)"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        openHmlPersonaSwitcherModal();
      }}
      className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer border-0 ring-2 ring-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.4)] transition-all ${className}`.trim()}
      style={{ background: "rgba(13,184,126,0.18)" }}
    >
      <span className="font-display text-[12px] font-extrabold text-[#00E676]">
        {initials}
      </span>
    </button>
  );
}

export default HmlHeaderAvatarButton;
