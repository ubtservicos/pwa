import { useEffect, useRef, useState } from "react";
import { PROVIDER_VISUAL_ALERT_EVENT } from "@/lib/providerOrderAlert";

/**
 * Overlay global não-bloqueante que faz uma borda verde-neon (#00E676)
 * piscar exatamente 3 vezes em toda a volta da tela quando chega um novo pedido
 * para o Prestador / Vendedor.
 */
export function ProviderOrderAlertOverlay() {
  const [flashKey, setFlashKey] = useState<number>(0);
  const [visible, setVisible] = useState(false);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const handleFlash = () => {
      setFlashKey((k) => k + 1);
      setVisible(true);
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      hideTimerRef.current = setTimeout(() => {
        setVisible(false);
      }, 2150);
    };

    window.addEventListener(PROVIDER_VISUAL_ALERT_EVENT, handleFlash);
    return () => {
      window.removeEventListener(PROVIDER_VISUAL_ALERT_EVENT, handleFlash);
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, []);

  if (!visible) return null;

  return (
    <div
      key={flashKey}
      aria-hidden="true"
      data-testid="provider-order-alert-overlay"
      data-feedback-ui="true"
      className="fixed inset-0 pointer-events-none z-[9999] ubt-neon-border-flash-3x"
    />
  );
}

export default ProviderOrderAlertOverlay;
