export interface AutoScreenshotResult {
  blob: Blob | null;
  previewDataUrl: string | null;
  note: string | null;
}

/**
 * Captura automaticamente um print leve (JPEG qualidade ~0.72) da tela atual ANTES
 * da abertura do modal de feedback, omitindo inputs de senha, elementos com
 * `data-feedback-redact="true"` e o próprio gatilho/modal (`data-feedback-ui="true"`).
 *
 * Falha graciosa garantida: jamais trava a abertura do modal caso algum mapa ou
 * recurso cross-origin impeça a renderização.
 */
export async function captureAutoFeedbackScreenshot(): Promise<AutoScreenshotResult> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return { blob: null, previewDataUrl: null, note: "Ambiente sem DOM." };
  }

  try {
    const html2canvasMod = await import("html2canvas");
    const html2canvas = html2canvasMod.default || (html2canvasMod as any);
    if (typeof html2canvas !== "function") {
      return { blob: null, previewDataUrl: null, note: "Engine de captura indisponível." };
    }

    const canvas: HTMLCanvasElement = await Promise.race([
      html2canvas(document.body, {
        useCORS: true,
        allowTaint: false,
        logging: false,
        backgroundColor: "#09090B",
        scale: Math.min(window.devicePixelRatio || 1, 1.15),
        windowWidth: window.innerWidth,
        windowHeight: window.innerHeight,
        x: window.scrollX,
        y: window.scrollY,
        width: window.innerWidth,
        height: window.innerHeight,
        ignoreElements: (el: Element) => {
          if (!(el instanceof HTMLElement)) return false;
          if (el.getAttribute("data-feedback-ui") === "true") return true;
          if (el.getAttribute("data-feedback-redact") === "true") return true;
          if (el.tagName === "IFRAME") return true;
          if (el.tagName === "INPUT" && (el as HTMLInputElement).type === "password") return true;
          return false;
        },
        onclone: (clonedDoc: Document) => {
          // Redact extra em qualquer campo de senha/sensível clonado
          clonedDoc.querySelectorAll('input[type="password"], [data-feedback-redact="true"]').forEach((node) => {
            if (node instanceof HTMLInputElement) {
              node.value = "••••••••";
            } else if (node instanceof HTMLElement) {
              node.style.filter = "blur(8px)";
            }
          });
        },
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("timeout_screenshot_capture")), 4500),
      ),
    ]);

    const previewDataUrl = canvas.toDataURL("image/jpeg", 0.72);
    const blob = await new Promise<Blob | null>((resolve) => {
      if (typeof canvas.toBlob === "function") {
        canvas.toBlob((b) => resolve(b), "image/jpeg", 0.72);
      } else {
        resolve(null);
      }
    });

    if (!blob && previewDataUrl.startsWith("data:image/")) {
      const res = await fetch(previewDataUrl);
      const fallbackBlob = await res.blob();
      return { blob: fallbackBlob, previewDataUrl, note: null };
    }

    return {
      blob,
      previewDataUrl: previewDataUrl.startsWith("data:image/") ? previewDataUrl : null,
      note: blob ? null : "Canvas não gerou blob JPEG.",
    };
  } catch (err: any) {
    const reason = err instanceof Error ? err.message : String(err || "erro_captura");
    return {
      blob: null,
      previewDataUrl: null,
      note: `Print indisponível nesta tela (${reason.slice(0, 80)}). Contexto técnico preservado.`,
    };
  }
}
