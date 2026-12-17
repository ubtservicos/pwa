import { haversineKm } from "@/utils/geo";

/**
 * Regras puras de Inferência Automática por GPS (Caminhão Côco & Cia),
 * ordenação viva com histerese anti-pulo e trava horária pós-18h (America/Sao_Paulo).
 */

export const COCO_GPS_INFERENCE_RADIUS_M = 80;
export const COCO_NOT_COLLECTED_UNLOCK_HOUR = 18;
export const COCO_GPS_STALE_THRESHOLD_MS = 120_000;
export const COCO_SAME_STREET_PRIORITY_RADIUS_M = 300;
export const COCO_GPS_REORDER_HYSTERESIS_M = 25;
export const COCO_NEARBY_BADGE_RADIUS_M = 250;

export function extractNormalizedStreetName(address?: string | null): string {
  const raw = String(address || "").trim();
  if (!raw) return "";
  const firstSegment = raw.split(/[,–—]| - /)[0] || raw;
  return firstSegment
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\b(?:n[º°]?|num(?:ero)?)\.?\s*\d+.*$/i, "")
    .replace(/\s+\d+[a-z]?$/i, "")
    .replace(/[^a-z0-9\s]/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export interface CocoSortablePointLike {
  id: string;
  lat: number;
  lng: number;
  address: string;
}

export interface SortedCocoPointEntry<T extends CocoSortablePointLike> {
  point: T;
  distanceM: number;
  distanceKm: number;
  sameStreetPriority: boolean;
  isNearby: boolean;
  streetKey: string;
}

export function sortCocoPointsByTruckProximity<T extends CocoSortablePointLike>(params: {
  points: T[];
  truckLocation: { lat: number; lng: number } | null;
  previousOrderIds?: string[];
  sameStreetRadiusM?: number;
  hysteresisM?: number;
}): SortedCocoPointEntry<T>[] {
  const {
    points,
    truckLocation,
    previousOrderIds = [],
    sameStreetRadiusM = COCO_SAME_STREET_PRIORITY_RADIUS_M,
    hysteresisM = COCO_GPS_REORDER_HYSTERESIS_M,
  } = params;

  if (points.length === 0) return [];

  const entries: SortedCocoPointEntry<T>[] = points.map((point) => {
    const validTruck =
      truckLocation != null &&
      Number.isFinite(truckLocation.lat) &&
      Number.isFinite(truckLocation.lng);
    const validPoint = Number.isFinite(point.lat) && Number.isFinite(point.lng);
    const distanceKm =
      validTruck && validPoint
        ? haversineKm(truckLocation.lat, truckLocation.lng, point.lat, point.lng)
        : Number.POSITIVE_INFINITY;
    const distanceM = Number.isFinite(distanceKm) ? distanceKm * 1000 : Number.POSITIVE_INFINITY;
    return {
      point,
      distanceM,
      distanceKm,
      sameStreetPriority: false,
      isNearby: distanceM <= COCO_NEARBY_BADGE_RADIUS_M,
      streetKey: extractNormalizedStreetName(point.address),
    };
  });

  // Identifica rua ativa quando o caminhão está no trecho (<= 300m do ponto mais próximo da rua)
  let nearest: SortedCocoPointEntry<T> | null = null;
  for (const e of entries) {
    if (!nearest || e.distanceM < nearest.distanceM) {
      nearest = e;
    }
  }
  const activeStreetKey =
    nearest && nearest.distanceM <= sameStreetRadiusM && nearest.streetKey
      ? nearest.streetKey
      : "";

  if (activeStreetKey) {
    for (const e of entries) {
      if (e.streetKey === activeStreetKey) {
        e.sameStreetPriority = true;
      }
    }
  }

  const compareIdeal = (a: SortedCocoPointEntry<T>, b: SortedCocoPointEntry<T>) => {
    if (a.sameStreetPriority !== b.sameStreetPriority) {
      return a.sameStreetPriority ? -1 : 1;
    }
    if (a.distanceM !== b.distanceM) {
      return a.distanceM - b.distanceM;
    }
    return a.point.id.localeCompare(b.point.id);
  };

  if (previousOrderIds.length === 0) {
    return [...entries].sort(compareIdeal);
  }

  const prevRank = new Map<string, number>();
  previousOrderIds.forEach((id, idx) => prevRank.set(id, idx));

  // Parte da ordem anterior para itens conhecidos; novos itens entram na sua posição ideal
  const known = entries
    .filter((e) => prevRank.has(e.point.id))
    .sort((a, b) => (prevRank.get(a.point.id) ?? 0) - (prevRank.get(b.point.id) ?? 0));
  const brandNew = entries.filter((e) => !prevRank.has(e.point.id)).sort(compareIdeal);

  const combined = [...known];
  for (const item of brandNew) {
    const idx = combined.findIndex((existing) => compareIdeal(item, existing) < 0);
    if (idx === -1) combined.push(item);
    else combined.splice(idx, 0, item);
  }

  // Histerese anti-pulo: um item só ultrapassa o anterior se ganhou prioridade da mesma rua
  // ou se estiver >= hysteresisM (25m) mais próximo que o item acima.
  const shouldPromote = (
    curr: SortedCocoPointEntry<T>,
    prev: SortedCocoPointEntry<T>,
  ): boolean => {
    if (curr.sameStreetPriority && !prev.sameStreetPriority) return true;
    if (!curr.sameStreetPriority && prev.sameStreetPriority) return false;
    return prev.distanceM - curr.distanceM >= hysteresisM;
  };

  let swapped = true;
  let guard = 0;
  const maxPasses = combined.length + 2;
  while (swapped && guard < maxPasses) {
    swapped = false;
    guard++;
    for (let i = 1; i < combined.length; i++) {
      if (shouldPromote(combined[i], combined[i - 1])) {
        const tmp = combined[i - 1];
        combined[i - 1] = combined[i];
        combined[i] = tmp;
        swapped = true;
      }
    }
  }

  return combined;
}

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
