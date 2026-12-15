export type CocoAgendaModalidade =
  | "porta_a_porta"
  | "pev"
  | "ponto_coleta"
  | "coleta_pontual";

export type CocoAgendaTurno = "manha" | "tarde";
export type CocoAgendaFrequencia = "semanal" | "quinzenal";

/** Versão oficial vigente da planilha Excel da Côco & Cia (`public.coco_agenda_bairros`). */
export const OFFICIAL_COCO_AGENDA_VERSION = "07.2025";

/** Lista canônica das localidades oficiais da planilha Controle 07.2025 (sem agendas legadas). */
export const OFFICIAL_COCO_BAIRROS_07_2025: string[] = [
  "Acaraú",
  "Angelim",
  "Barra da Lagoa",
  "Barra Seca",
  "Cachoeira dos Macacos",
  "Centro",
  "Coletas pontuais",
  "Enseada",
  "Estufa I",
  "Estufa II",
  "Ilha dos Pescadores",
  "Ipiranguinha",
  "Itaguá",
  "Jardim Carolina",
  "Jardim Samambaia",
  "Lázaro",
  "Marafunda",
  "Mato Dentro",
  "Morro da Moças",
  "Pão de Açúcar",
  "Parque dos Ministérios",
  "Parque Guarani",
  "Parque Vivamar",
  "Pedreira Baixa",
  "Perequê Açu",
  "Perequê Mirim",
  "PEV Almada",
  "PEV Félix",
  "PEV Praia Dura",
  "PEV PVSul",
  "PEV Quilombo Itamambuca",
  "Praia Grande",
  "Ressaca",
  "Saco da Ribeira",
  "Santa Casa e Escolas",
  "Santa Rita",
  "Silop",
  "Soares Ipiranguinha",
  "Sumaré (ao lado Samambaia)",
  "Sumaré (ao lado Silop)",
  "Sumidouro",
  "Taquaral",
  "Tenório",
  "Toninhas",
  "Toninhas (Ponto de Coleta)",
  "Ubatuba Country",
  "Umuarama",
  "Usina Velha",
  "Vermelha do Centro",
].sort((a, b) => a.localeCompare(b, "pt-BR"));

/**
 * Filtra exclusivamente registros pertencentes à agenda oficial vigente (`Controle: 07.2025`),
 * descartando qualquer registro legado/antigo de outras versões.
 */
export function filterOfficialCocoAgendaEntries<
  T extends {
    versao_controle?: string | null;
    is_active?: boolean | null;
    ativo?: boolean | null;
  },
>(entries: T[], opts?: { includeInactive?: boolean }): T[] {
  const includeInactive = Boolean(opts?.includeInactive);
  return (entries || []).filter((entry) => {
    if (!includeInactive && (entry.is_active === false || entry.ativo === false)) {
      return false;
    }
    const rawVersion = String(entry.versao_controle ?? "").trim();
    if (!rawVersion) return true;
    return rawVersion === OFFICIAL_COCO_AGENDA_VERSION;
  });
}

export interface CocoAgendaEntry {
  id: string;
  bairro_nome: string;
  dia_semana: string;
  turno?: CocoAgendaTurno | string | null;
  horario_inicio: string;
  horario_fim?: string | null;
  modalidade?: CocoAgendaModalidade | string | null;
  frequencia?: CocoAgendaFrequencia | string | null;
  apelidos?: string[] | null;
  referencia_geo?: string | null;
  lat_ref?: number | null;
  lng_ref?: number | null;
  ordem_rota?: number | null;
  is_active?: boolean | null;
  ativo?: boolean | null;
  versao_controle?: string | null;
}

export interface CocoAgendaLocationGroup {
  key: string;
  canonicalName: string;
  referenciaGeo: string | null;
  latRef: number | null;
  lngRef: number | null;
  distanceKm: number | null;
  entries: CocoAgendaEntry[];
}

export interface CocoAgendaMatchResult {
  matched: boolean;
  matchType: "exact" | "alias" | "geo_disambiguated" | "fuzzy" | "none";
  needsDisambiguation: boolean;
  disambiguationOptions: CocoAgendaLocationGroup[];
  entries: CocoAgendaEntry[];
  primaryEntry: CocoAgendaEntry | null;
  hasPortaAPorta: boolean;
  hasPev: boolean;
  hasPontoColeta: boolean;
  hasColetaPontual: boolean;
  hasQuinzenal: boolean;
}

export const WEEKDAY_ORDER: Record<string, number> = {
  "segunda-feira": 1,
  segunda: 1,
  "terca-feira": 2,
  "terça-feira": 2,
  terca: 2,
  terça: 2,
  "quarta-feira": 3,
  quarta: 3,
  "quinta-feira": 4,
  quinta: 4,
  "sexta-feira": 5,
  sexta: 5,
  sabado: 6,
  sábado: 6,
  domingo: 7,
};

const SAO_PAULO_WEEKDAY_MAP: Record<string, string> = {
  monday: "Segunda-feira",
  tuesday: "Terça-feira",
  wednesday: "Quarta-feira",
  thursday: "Quinta-feira",
  friday: "Sexta-feira",
  saturday: "Sábado",
  sunday: "Domingo",
};

export function getSaoPauloWeekdayName(date: Date = new Date()): string {
  try {
    const en = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Sao_Paulo",
      weekday: "long",
    })
      .format(date)
      .toLowerCase();
    if (SAO_PAULO_WEEKDAY_MAP[en]) {
      return SAO_PAULO_WEEKDAY_MAP[en];
    }
  } catch {
    // fallback abaixo
  }
  const fallback = [
    "Domingo",
    "Segunda-feira",
    "Terça-feira",
    "Quarta-feira",
    "Quinta-feira",
    "Sexta-feira",
    "Sábado",
  ];
  return fallback[date.getDay()] || "Segunda-feira";
}

export function formatAgendaDayShort(diaSemana?: string | null): string {
  const raw = String(diaSemana || "").trim();
  if (!raw) return "";
  return raw.replace(/-feira$/i, "");
}

export function resolveEntryTurno(entry: Pick<CocoAgendaEntry, "turno" | "horario_inicio">): CocoAgendaTurno {
  const norm = String(entry.turno || "").trim().toLowerCase();
  if (norm === "tarde") return "tarde";
  if (norm === "manha" || norm === "manhã") return "manha";
  const hour = Number(String(entry.horario_inicio || "08:00").split(":")[0]);
  return Number.isFinite(hour) && hour >= 12 ? "tarde" : "manha";
}

export function resolveEntryModalidade(
  entry: Pick<CocoAgendaEntry, "modalidade">,
): CocoAgendaModalidade {
  const norm = String(entry.modalidade || "").trim().toLowerCase();
  if (norm === "pev") return "pev";
  if (norm === "ponto_coleta") return "ponto_coleta";
  if (norm === "coleta_pontual") return "coleta_pontual";
  return "porta_a_porta";
}

export function resolveEntryFrequencia(
  entry: Pick<CocoAgendaEntry, "frequencia">,
): CocoAgendaFrequencia {
  const norm = String(entry.frequencia || "").trim().toLowerCase();
  return norm === "quinzenal" ? "quinzenal" : "semanal";
}

export function getModalidadeMeta(modalidade?: string | null): {
  key: CocoAgendaModalidade;
  label: string;
  badgeText: string;
  description: string;
  tone: "emerald" | "amber" | "sky";
} {
  const key = resolveEntryModalidade({ modalidade });
  switch (key) {
    case "pev":
      return {
        key,
        label: "PEV",
        badgeText: "🟡 PEV (Ponto de Entrega Voluntária)",
        description: "Leve seu reciclável até o PEV da região no dia e turno indicados.",
        tone: "amber",
      };
    case "ponto_coleta":
      return {
        key,
        label: "Ponto de Coleta",
        badgeText: "🟡 Ponto de Coleta",
        description: "Entrega nos pontos de coleta da região.",
        tone: "amber",
      };
    case "coleta_pontual":
      return {
        key,
        label: "Coleta Pontual",
        badgeText: "🔵 Coleta Pontual",
        description: "Atendimento sob agendamento pontual conforme rota do dia.",
        tone: "sky",
      };
    default:
      return {
        key: "porta_a_porta",
        label: "Porta a Porta",
        badgeText: "🟢 Porta a Porta",
        description: "O caminhão passa em todas as ruas possíveis do bairro.",
        tone: "emerald",
      };
  }
}

export function getTurnoDisplay(entry: Pick<CocoAgendaEntry, "turno" | "horario_inicio">): string {
  const turno = resolveEntryTurno(entry);
  const hora = entry.horario_inicio || (turno === "tarde" ? "13:00" : "08:00");
  return turno === "tarde" ? `Tarde (${hora})` : `Manhã (${hora})`;
}

/**
 * Normaliza textos de localidade/bairro removendo acentos, pontuação e padronizando abreviações reais de Ubatuba.
 */
export function normalizeLocationText(text?: string | null): string {
  if (!text) return "";
  return String(text)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[()[\]{}.,;:!?/\\—–_-]+/g, " ")
    .replace(/\bestufa\s+iii\b/g, "estufa 3")
    .replace(/\bestufa\s+ii\b/g, "estufa 2")
    .replace(/\bestufa\s+i\b/g, "estufa 1")
    .replace(/\bjd\b/g, "jardim")
    .replace(/\bpq\b/g, "parque")
    .replace(/\bpvsul\b/g, "praia vermelha do sul")
    .replace(/\bpv\s+sul\b/g, "praia vermelha do sul")
    .replace(/\bpv\s+centro\b/g, "praia vermelha do centro")
    .replace(/\bitamb\b/g, "itamambuca")
    .replace(/\bpg\b/g, "praia grande")
    .replace(/\s+/g, " ")
    .trim();
}

const FILLER_TOKENS = new Set([
  "bairro",
  "do",
  "da",
  "dos",
  "das",
  "de",
  "e",
  "em",
  "no",
  "na",
  "ubatuba",
  "sp",
  "praia",
  "pev",
  "ponto",
  "coleta",
  "condominio",
  "supermercado",
  "mercado",
]);

export function normalizeCoreLocationText(text?: string | null): string {
  const norm = normalizeLocationText(text);
  if (!norm) return "";
  const tokens = norm.split(" ").filter((t) => t && !FILLER_TOKENS.has(t));
  return tokens.length > 0 ? tokens.join(" ") : norm;
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

export function normalizedSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  return 1 - levenshteinDistance(a, b) / maxLen;
}

function haversineKmInternal(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function containsWholePhrase(haystack: string, needle: string): boolean {
  if (!haystack || !needle || needle.length < 3) return false;
  const paddedHay = ` ${haystack} `;
  const paddedNeedle = ` ${needle} `;
  return paddedHay.includes(paddedNeedle);
}

function extractQueryCandidates(query?: string | null, bairro?: string | null): string[] {
  const rawList: string[] = [];
  if (bairro && bairro.trim()) rawList.push(bairro.trim());
  if (query && query.trim()) {
    rawList.push(query.trim());
    const parts = query
      .split(/[—–,-]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2 && !/^\d+$/.test(s) && !/^s\/?n$/i.test(s));
    for (const part of parts) {
      if (!rawList.includes(part)) rawList.push(part);
    }
  }
  return rawList;
}

interface CandidateScore {
  entry: CocoAgendaEntry;
  matchType: "exact" | "alias" | "fuzzy";
  score: number;
  specificity: number;
}

function scoreEntryAgainstQuery(
  entry: CocoAgendaEntry,
  candidates: string[],
  fullQueryNorm: string,
): CandidateScore | null {
  const nameNorm = normalizeLocationText(entry.bairro_nome);
  const nameCore = normalizeCoreLocationText(entry.bairro_nome);
  const aliases = Array.isArray(entry.apelidos) ? entry.apelidos : [];
  const aliasNorms = aliases
    .map((al) => ({
      full: normalizeLocationText(al),
      core: normalizeCoreLocationText(al),
    }))
    .filter((a) => a.full.length >= 2);

  let best: CandidateScore | null = null;

  const consider = (
    matchType: "exact" | "alias" | "fuzzy",
    score: number,
    specificity: number,
  ) => {
    if (
      !best ||
      score > best.score ||
      (score === best.score && specificity > best.specificity)
    ) {
      best = { entry, matchType, score, specificity };
    }
  };

  for (const rawCand of candidates) {
    const candNorm = normalizeLocationText(rawCand);
    const candCore = normalizeCoreLocationText(rawCand);
    if (!candNorm || candNorm.length < 2) continue;

    // 1. Exact match on canonical name
    if (candNorm === nameNorm || (candCore.length >= 3 && candCore === nameCore)) {
      consider("exact", 1.0, nameNorm.length);
      continue;
    }

    // 2. Exact match on alias
    for (const al of aliasNorms) {
      if (candNorm === al.full || (candCore.length >= 3 && candCore === al.core)) {
        consider("alias", 0.98, Math.max(al.full.length, nameNorm.length));
      }
    }

    // 3. Phrase containment inside address segment or full query
    if (nameNorm.length >= 4 && containsWholePhrase(candNorm, nameNorm)) {
      consider("exact", 0.94, nameNorm.length);
    } else if (nameCore.length >= 4 && containsWholePhrase(candCore, nameCore)) {
      consider("alias", 0.92, nameCore.length);
    }

    for (const al of aliasNorms) {
      if (al.full.length >= 4 && containsWholePhrase(candNorm, al.full)) {
        consider("alias", 0.93, al.full.length);
      } else if (al.core.length >= 4 && containsWholePhrase(candCore, al.core)) {
        consider("alias", 0.9, al.core.length);
      }
    }

    // 4. Fuzzy similarity (Levenshtein >= 0.78 on full or core)
    if (candNorm.length >= 4) {
      const simName = Math.max(
        normalizedSimilarity(candNorm, nameNorm),
        candCore.length >= 4 && nameCore.length >= 4
          ? normalizedSimilarity(candCore, nameCore)
          : 0,
      );
      if (simName >= 0.78) {
        consider("fuzzy", Math.min(0.89, simName), nameNorm.length);
      }

      for (const al of aliasNorms) {
        if (al.full.length < 4) continue;
        const simAl = Math.max(
          normalizedSimilarity(candNorm, al.full),
          candCore.length >= 4 && al.core.length >= 4
            ? normalizedSimilarity(candCore, al.core)
            : 0,
        );
        if (simAl >= 0.78) {
          consider("fuzzy", Math.min(0.88, simAl), al.full.length);
        }
      }
    }
  }

  // Bonus if full query explicitly mentions entry's referencia_geo (e.g. "Sumaré Silop")
  if (best && entry.referencia_geo) {
    const refCore = normalizeCoreLocationText(entry.referencia_geo);
    const refTokens = refCore.split(" ").filter((t) => t.length >= 4);
    if (refTokens.some((tok) => containsWholePhrase(fullQueryNorm, tok))) {
      best.score = Math.min(1.05, best.score + 0.08);
      best.specificity += 20;
    }
  }

  return best;
}

export function sortAgendaEntries(entries: CocoAgendaEntry[]): CocoAgendaEntry[] {
  return [...entries].sort((a, b) => {
    const dayA = WEEKDAY_ORDER[normalizeLocationText(a.dia_semana)] ?? 99;
    const dayB = WEEKDAY_ORDER[normalizeLocationText(b.dia_semana)] ?? 99;
    if (dayA !== dayB) return dayA - dayB;
    const turnoA = resolveEntryTurno(a) === "manha" ? 0 : 1;
    const turnoB = resolveEntryTurno(b) === "manha" ? 0 : 1;
    if (turnoA !== turnoB) return turnoA - turnoB;
    const ordA = Number(a.ordem_rota ?? 100);
    const ordB = Number(b.ordem_rota ?? 100);
    if (ordA !== ordB) return ordA - ordB;
    return a.bairro_nome.localeCompare(b.bairro_nome, "pt-BR");
  });
}

function buildResult(
  entries: CocoAgendaEntry[],
  matchType: CocoAgendaMatchResult["matchType"],
  needsDisambiguation: boolean,
  disambiguationOptions: CocoAgendaLocationGroup[],
): CocoAgendaMatchResult {
  const sorted = sortAgendaEntries(entries);
  const modalidades = sorted.map((e) => resolveEntryModalidade(e));
  return {
    matched: sorted.length > 0,
    matchType: sorted.length > 0 ? matchType : "none",
    needsDisambiguation,
    disambiguationOptions,
    entries: sorted,
    primaryEntry: sorted[0] ?? null,
    hasPortaAPorta: modalidades.includes("porta_a_porta"),
    hasPev: modalidades.includes("pev"),
    hasPontoColeta: modalidades.includes("ponto_coleta"),
    hasColetaPontual: modalidades.includes("coleta_pontual"),
    hasQuinzenal: sorted.some((e) => resolveEntryFrequencia(e) === "quinzenal"),
  };
}

export function matchCocoAgendaEntries(params: {
  query?: string | null;
  bairro?: string | null;
  lat?: number | null;
  lng?: number | null;
  agenda: CocoAgendaEntry[];
}): CocoAgendaMatchResult {
  const activeAgenda = (params.agenda || []).filter(
    (item) => item.is_active !== false && item.ativo !== false,
  );
  if (activeAgenda.length === 0) {
    return buildResult([], "none", false, []);
  }

  const candidates = extractQueryCandidates(params.query, params.bairro);
  const fullQueryNorm = normalizeLocationText(
    [params.bairro, params.query].filter(Boolean).join(" "),
  );
  if (candidates.length === 0 || fullQueryNorm.length < 2) {
    return buildResult([], "none", false, []);
  }

  const scored: CandidateScore[] = [];
  for (const entry of activeAgenda) {
    const sc = scoreEntryAgainstQuery(entry, candidates, fullQueryNorm);
    if (sc) scored.push(sc);
  }

  if (scored.length === 0) {
    return buildResult([], "none", false, []);
  }

  // Keep top-tier matches (avoid "Centro" leaking when "Vermelha do Centro" matched with higher specificity)
  scored.sort((a, b) => {
    if (Math.abs(b.score - a.score) > 0.001) return b.score - a.score;
    return b.specificity - a.specificity;
  });

  const topScore = scored[0].score;
  const topSpecificity = scored[0].specificity;

  // Allow same-tier matches (same neighborhood across multiple shifts/modalities or true homonyms like the two Sumarés)
  const kept = scored.filter((item) => {
    if (topScore - item.score > 0.04) return false;
    // Prevent short generic substring ("centro" len 6) when a much more specific phrase ("vermelha do centro" len 18) matched
    if (
      item.score < 0.97 &&
      topSpecificity >= item.specificity + 6 &&
      !item.entry.referencia_geo
    ) {
      return false;
    }
    return true;
  });

  // Check for true geographic homonyms (distinct non-empty referencia_geo on different places, e.g. Sumaré Samambaia vs Sumaré Silop)
  const geoGroupsMap = new Map<string, CocoAgendaLocationGroup>();
  for (const item of kept) {
    const refGeo = (item.entry.referencia_geo || "").trim() || null;
    const isHomonymRef = Boolean(
      refGeo && !/^\d+\s*x\s*\d+/i.test(refGeo) && item.entry.lat_ref != null && item.entry.lng_ref != null,
    );
    const groupKey = isHomonymRef
      ? `${normalizeLocationText(item.entry.bairro_nome)}::${normalizeLocationText(refGeo)}`
      : normalizeCoreLocationText(item.entry.bairro_nome);

    const existing = geoGroupsMap.get(groupKey);
    if (existing) {
      existing.entries.push(item.entry);
    } else {
      geoGroupsMap.set(groupKey, {
        key: groupKey,
        canonicalName: item.entry.bairro_nome,
        referenciaGeo: isHomonymRef ? refGeo : null,
        latRef: item.entry.lat_ref ?? null,
        lngRef: item.entry.lng_ref ?? null,
        distanceKm: null,
        entries: [item.entry],
      });
    }
  }

  const allGroups = Array.from(geoGroupsMap.values());
  const homonymGroups = allGroups.filter((g) => Boolean(g.referenciaGeo));

  if (homonymGroups.length >= 2) {
    const hasValidGps =
      typeof params.lat === "number" &&
      typeof params.lng === "number" &&
      Number.isFinite(params.lat) &&
      Number.isFinite(params.lng);

    const enriched = homonymGroups.map((g) => ({
      ...g,
      entries: sortAgendaEntries(g.entries),
      distanceKm:
        hasValidGps && g.latRef != null && g.lngRef != null
          ? haversineKmInternal(params.lat!, params.lng!, g.latRef, g.lngRef)
          : null,
    }));

    if (hasValidGps) {
      enriched.sort((a, b) => (a.distanceKm ?? 9999) - (b.distanceKm ?? 9999));
      const winner = enriched[0];
      return buildResult(winner.entries, "geo_disambiguated", false, enriched);
    }

    // Sem GPS: pede desambiguação em 1 toque
    return buildResult(
      enriched.flatMap((g) => g.entries),
      kept[0].matchType,
      true,
      enriched,
    );
  }

  return buildResult(
    kept.map((k) => k.entry),
    kept[0].matchType,
    false,
    [],
  );
}
