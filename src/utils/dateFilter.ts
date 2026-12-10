import { Transaction, TransactionType } from "@/mocks/transactions";

export type Periodo = "dia" | "semana" | "mes" | "custom";

const SAO_PAULO_TZ = "America/Sao_Paulo";

/**
 * Retorna a data calendário YYYY-MM-DD estritamente no fuso America/Sao_Paulo,
 * evitando deslocamento de dia quando o navegador/servidor roda em UTC.
 */
export function getSaoPauloDateKey(input: Date | string): string {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: SAO_PAULO_TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

export const filterByPeriod = (
  txs: Transaction[],
  periodo: Periodo,
  customStart?: Date,
  customEnd?: Date,
): Transaction[] => {
  const now = new Date();
  if (periodo === "dia") {
    const todaySp = getSaoPauloDateKey(now);
    return txs.filter((t) => getSaoPauloDateKey(t.date) === todaySp);
  }
  if (periodo === "semana") {
    const start = new Date(now);
    start.setDate(now.getDate() - 7);
    return txs.filter((t) => new Date(t.date) >= start);
  }
  if (periodo === "mes") {
    const start = new Date(now);
    start.setDate(now.getDate() - 30);
    return txs.filter((t) => new Date(t.date) >= start);
  }
  if (periodo === "custom" && customStart && customEnd) {
    return txs.filter((t) => {
      const d = new Date(t.date);
      return d >= customStart && d <= customEnd;
    });
  }
  return txs;
};

export const sumByType = (txs: Transaction[], type: TransactionType): number =>
  txs
    .filter((t) => t.type === type && t.status === "confirmed")
    .reduce((acc, t) => acc + t.amount, 0);

export const groupByDay = (
  txs: Transaction[],
): Record<string, Transaction[]> =>
  txs.reduce(
    (acc, t) => {
      const key = getSaoPauloDateKey(t.date) || new Date(t.date).toDateString();
      acc[key] = [...(acc[key] || []), t];
      return acc;
    },
    {} as Record<string, Transaction[]>,
  );

export const formatDayLabel = (dateStr: string): string => {
  const d = new Date(dateStr);
  const targetSp = getSaoPauloDateKey(d);
  const now = new Date();
  const todaySp = getSaoPauloDateKey(now);
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const yesterdaySp = getSaoPauloDateKey(yesterday);
  if (targetSp === todaySp) return "Hoje";
  if (targetSp === yesterdaySp) return "Ontem";
  return d.toLocaleDateString("pt-BR", {
    timeZone: SAO_PAULO_TZ,
    day: "numeric",
    month: "long",
  });
};

export const formatTime = (dateStr: string): string =>
  new Date(dateStr).toLocaleTimeString("pt-BR", {
    timeZone: SAO_PAULO_TZ,
    hour: "2-digit",
    minute: "2-digit",
  });

export const formatBRLNumber = (v: number): string =>
  Math.abs(v).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
