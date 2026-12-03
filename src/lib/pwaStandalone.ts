/**
 * Detecta se a aplicação foi aberta como App instalado (PWA / ícone na tela inicial)
 * em Android (Chrome/Edge TWA/WebAPK), iOS (Safari Add to Home Screen) ou desktop PWA.
 *
 * Também reconhece `?source=pwa` (definido no `start_url` do manifesto PWA),
 * funcionando tanto para instalações novas quanto para dispositivos que já
 * haviam instalado o atalho antes desta atualização.
 */
export function isStandalonePwa(win: Window | undefined = typeof window !== "undefined" ? window : undefined): boolean {
  if (!win) return false;

  try {
    // 1. Android / Desktop Chromium: display-mode: standalone ou fullscreen/minimal-ui
    if (typeof win.matchMedia === "function") {
      if (
        win.matchMedia("(display-mode: standalone)").matches ||
        win.matchMedia("(display-mode: fullscreen)").matches
      ) {
        return true;
      }
    }

    // 2. iOS Safari Add to Home Screen
    const nav = win.navigator as (Navigator & { standalone?: boolean }) | undefined;
    if (nav && nav.standalone === true) {
      return true;
    }

    // 3. Trusted Web Activity / Android App Referrer
    if (typeof win.document?.referrer === "string" && win.document.referrer.startsWith("android-app://")) {
      return true;
    }

    // 4. Query parameter do start_url do manifesto (`/?source=pwa`)
    const search = win.location?.search || "";
    if (search) {
      const params = new URLSearchParams(search);
      if (params.get("source") === "pwa") {
        return true;
      }
    }
  } catch {
    return false;
  }

  return false;
}
