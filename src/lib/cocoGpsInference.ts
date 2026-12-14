/**
 * Regras puras de Inferência Automática por GPS (Caminhão Côco & Cia) e
 * trava horária do botão "NÃO HOUVE COLETA" após as 18:00 (America/Sao_Paulo).
 */

export const COCO_GPS_INFERENCE_RADIUS_M = 80;
export const COCO_NOT_COLLECTED_UNLOCK_HOUR = 18;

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
