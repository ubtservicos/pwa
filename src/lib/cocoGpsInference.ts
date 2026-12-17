/**
 * Regras puras de Inferência Automática por GPS (Caminhão Côco & Cia) e
 * trava horária do botão "NÃO HOUVE COLETA" após as 18:00 (America/Sao_Paulo).
 */

export const COCO_GPS_INFERENCE_RADIUS_M = 80;
export const COCO_NOT_COLLECTED_UNLOCK_HOUR = 18;
export const COCO_GPS_STALE_THRESHOLD_MS = 120_000;

export function formatGpsRelativeAge(
  updatedAt?: string | number | Date | null,
  nowMs: number = Date.now(),
): string {
  if (updatedAt == null || updatedAt === "") return "sem sinal";
  const ts =
    updatedAt instanceof Date
      ? updatedAt.getTime()
      : typeof updatedAt === "number"
        ? updatedAt
        : new Date(updatedAt).getTime();
  if (!Number.isFinite(ts)) return "sem sinal";
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return `há ${diffSec}s`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `há ${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  const remMin = diffMin % 60;
  return remMin > 0 ? `há ${diffHours}h ${remMin}min` : `há ${diffHours}h`;
}

export function isTruckGpsStale(
  isOnline: boolean,
  updatedAt?: string | number | Date | null,
  nowMs: number = Date.now(),
): boolean {
  if (!isOnline) return false;
  if (updatedAt == null || updatedAt === "") return true;
  const ts =
    updatedAt instanceof Date
      ? updatedAt.getTime()
      : typeof updatedAt === "number"
        ? updatedAt
        : new Date(updatedAt).getTime();
  if (!Number.isFinite(ts)) return true;
  return nowMs - ts > COCO_GPS_STALE_THRESHOLD_MS;
}

interface SaoPauloDateParts {
  dateKey: string; // YYYY-MM-DD
  hour: number; // 0..23
  minute: number; // 0..59
}

export function getSaoPauloDateParts(date: Date = new Date()): SaoPauloDateParts {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || "00";
  const rawHour = parseInt(get("hour"), 10);
  const hour = Number.isFinite(rawHour) ? rawHour % 24 : 0;
  const minute = parseInt(get("minute"), 10) || 0;

  return {
    dateKey: `${get("year")}-${get("month")}-${get("day")}`,
    hour,
    minute,
  };
}

/**
 * Retorna `true` estritamente quando o horário atual em `America/Sao_Paulo` é:
 * - >= 18:00 do mesmo dia em que o ponto foi cadastrado, OU
 * - qualquer horário de um dia posterior.
 *
 * Antes das 18:00 do dia da coleta (ex.: 17:59), retorna sempre `false`.
 */
export function canReportCocoNotCollected(
  pontoCreatedAt: number | string | Date,
  now: Date = new Date(),
): boolean {
  const createdDate =
    pontoCreatedAt instanceof Date ? pontoCreatedAt : new Date(pontoCreatedAt);
  if (!Number.isFinite(createdDate.getTime()) || !Number.isFinite(now.getTime())) {
    return false;
  }

  const nowSp = getSaoPauloDateParts(now);
  const createdSp = getSaoPauloDateParts(createdDate);

  if (nowSp.dateKey > createdSp.dateKey) return true;
  if (nowSp.dateKey < createdSp.dateKey) return false;
  return nowSp.hour >= COCO_NOT_COLLECTED_UNLOCK_HOUR;
}
