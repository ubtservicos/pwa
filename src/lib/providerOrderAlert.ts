import { useEffect, useRef } from "react";
import {
  loadLocalNotificationPrefs,
  type ProviderNotificationPrefs,
} from "@/lib/notificationPreferences";

export const PROVIDER_VISUAL_ALERT_EVENT = "ubt:provider-order-visual-alert";
export const PROVIDER_VIBRATION_PATTERN = [280, 180, 280, 180, 280] as const;
export const TANGARA_SOUND_PATH = "/sounds/tangara-dancarino.mp3";

const alertedOrderIds = new Set<string>();
const MAX_TRACKED_ORDER_IDS = 500;
let tangaraAudioInstance: HTMLAudioElement | null = null;

export function resetProviderAlertDedup() {
  alertedOrderIds.clear();
  tangaraAudioInstance = null;
}

export function markOrderIdsAsSeen(ids: Iterable<string>) {
  for (const id of ids) {
    if (id) alertedOrderIds.add(String(id));
  }
  if (alertedOrderIds.size > MAX_TRACKED_ORDER_IDS) {
    const excess = alertedOrderIds.size - MAX_TRACKED_ORDER_IDS;
    let i = 0;
    for (const key of alertedOrderIds) {
      alertedOrderIds.delete(key);
      i += 1;
      if (i >= excess) break;
    }
  }
}

function playFallbackWebAudioBeeps3x() {
  try {
    const AudioCtx =
      typeof window !== "undefined"
        ? (window.AudioContext || (window as any).webkitAudioContext)
        : null;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const pulseStarts = [0, 0.45, 0.9];

    for (const offset of pulseStarts) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(880, now + offset);
      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.22, now + offset + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.26);
    }

    setTimeout(() => {
      try {
        void ctx.close();
      } catch {
        // ignore
      }
    }, 1600);
  } catch {
    // non-blocking
  }
}

function getOrCreateTangaraAudio(): HTMLAudioElement | null {
  try {
    if (typeof window === "undefined" || typeof Audio === "undefined") {
      return null;
    }
    if (!tangaraAudioInstance) {
      const audio = new Audio(TANGARA_SOUND_PATH);
      audio.preload = "auto";
      audio.volume = 1.0;
      tangaraAudioInstance = audio;
    }
    return tangaraAudioInstance;
  } catch {
    return null;
  }
}

/**
 * Reproduz o canto oficial do Tangará Dançarino (`/sounds/tangara-dancarino.mp3`)
 * reiniciando `currentTime = 0` sem sobrepor execuções simultâneas.
 * Fallback Web Audio (3 bipes curtos) somente se o navegador bloquear ou falhar.
 */
function playTangaraSound(): boolean {
  const audio = getOrCreateTangaraAudio();
  if (!audio) {
    playFallbackWebAudioBeeps3x();
    return false;
  }

  try {
    if (typeof audio.pause === "function") {
      audio.pause();
    }
    try {
      audio.currentTime = 0;
    } catch {
      // alguns browsers antes de metadata pronta podem lançar ao setar currentTime
    }
    const playPromise = typeof audio.play === "function" ? audio.play() : null;
    if (playPromise && typeof (playPromise as Promise<void>).catch === "function") {
      (playPromise as Promise<void>).catch(() => {
        playFallbackWebAudioBeeps3x();
      });
    }
    return true;
  } catch {
    playFallbackWebAudioBeeps3x();
    return false;
  }
}

export interface TriggerProviderOrderAlertOptions {
  orderId?: string | null;
  prefsOverride?: ProviderNotificationPrefs;
  forceTest?: boolean;
  label?: string;
}

export interface TriggerProviderOrderAlertResult {
  triggered: boolean;
  deduplicated: boolean;
  soundFired: boolean;
  visualFired: boolean;
  vibrationFired: boolean;
}

/**
 * Motor sensorial exclusivo para Prestador / Vendedor na chegada de novo pedido:
 * 1) Som: canto do Tangará Dançarino (`/sounds/tangara-dancarino.mp3`), com fallback Web Audio 3 bipes;
 * 2) Visual: dispara evento global para piscar borda verde-neon 3x ao redor da tela;
 * 3) Vibração: 3 pulsos [280, 180, 280, 180, 280].
 */
export function triggerProviderOrderAlert(
  options: TriggerProviderOrderAlertOptions = {},
): TriggerProviderOrderAlertResult {
  const { orderId, prefsOverride, forceTest = false, label } = options;

  if (!forceTest && orderId) {
    const key = String(orderId).trim();
    if (key) {
      if (alertedOrderIds.has(key)) {
        return {
          triggered: false,
          deduplicated: true,
          soundFired: false,
          visualFired: false,
          vibrationFired: false,
        };
      }
      markOrderIdsAsSeen([key]);
    }
  }

  const prefs = prefsOverride || loadLocalNotificationPrefs();
  let soundFired = false;
  let visualFired = false;
  let vibrationFired = false;

  if (prefs.sound) {
    playTangaraSound();
    soundFired = true;
  }

  if (prefs.visual && typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(PROVIDER_VISUAL_ALERT_EVENT, {
        detail: { orderId: orderId || null, label: label || "Novo pedido UBT", at: Date.now() },
      }),
    );
    visualFired = true;
  }

  if (
    prefs.vibration &&
    typeof navigator !== "undefined" &&
    typeof navigator.vibrate === "function"
  ) {
    try {
      navigator.vibrate([...PROVIDER_VIBRATION_PATTERN]);
      vibrationFired = true;
    } catch {
      vibrationFired = false;
    }
  }

  return {
    triggered: soundFired || visualFired || vibrationFired,
    deduplicated: false,
    soundFired,
    visualFired,
    vibrationFired,
  };
}

/**
 * Hook de uso nos painéis em tempo real do Prestador/Vendedor:
 * - No primeiro carregamento (`ready === true`), marca todos os pedidos já existentes
 *   como vistos sem disparar alarme (jamais toca em pedidos antigos!).
 * - Em atualizações subsequentes (realtime/poll), dispara o alerta sensorial 3x
 *   para cada novo `orderId` que ainda não havia sido visto.
 */
export function useProviderNewOrderAlert(
  orderIds: string[],
  ready: boolean,
  label = "Novo pedido UBT",
) {
  const initializedRef = useRef(false);
  const seenLocalRef = useRef<Set<string>>(new Set());
  const serializedIds = orderIds.join("|");

  useEffect(() => {
    if (!ready) return;

    const cleanIds = orderIds.map((id) => String(id || "").trim()).filter(Boolean);

    if (!initializedRef.current) {
      initializedRef.current = true;
      for (const id of cleanIds) seenLocalRef.current.add(id);
      markOrderIdsAsSeen(cleanIds);
      return;
    }

    const newlyArrived = cleanIds.filter((id) => !seenLocalRef.current.has(id));
    if (newlyArrived.length === 0) return;

    for (const id of newlyArrived) seenLocalRef.current.add(id);
    // Dispara alerta deduplicado para o primeiro novo pedido do lote e marca os demais
    const [firstId, ...restIds] = newlyArrived;
    if (restIds.length > 0) {
      markOrderIdsAsSeen(restIds);
    }
    triggerProviderOrderAlert({ orderId: firstId, label });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, serializedIds, label]);
}
