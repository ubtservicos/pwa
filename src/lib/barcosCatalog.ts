import { roundCurrency2 } from "@/lib/splitPriceCalculator";

export type BarcoTipoKey =
  | "lancha"
  | "escuna"
  | "voadeira"
  | "chatinha"
  | "flexboat"
  | "veleiro_catamara"
  | "trainera_bote"
  | "outro";

export type BarcoKycStatus = "pending" | "approved" | "rejected";

export type BarcoModalidadeAtiva = "passeio" | "taxi_boat" | "encomenda" | "disponivel";

export type BarcoTipoServico = "passeio" | "taxi_boat" | "encomenda";

export type BarcoModalidadePreco =
  | "individual"
  | "grupo_fechado"
  | "combo"
  | "taxi_boat"
  | "encomenda";

export type BarcoReservaStatus =
  | "pending_payment"
  | "confirmed"
  | "waiting_min_passengers"
  | "boarding"
  | "in_progress"
  | "completed"
  | "cancelled";

export interface BarcoTipoMeta {
  key: BarcoTipoKey;
  label: string;
  shortLabel: string;
  emoji: string;
  defaultMin: number;
  defaultMax: number;
}

export const BOAT_TYPES: readonly BarcoTipoMeta[] = [
  { key: "lancha", label: "Lancha", shortLabel: "Lancha", emoji: "🚤", defaultMin: 4, defaultMax: 12 },
  { key: "escuna", label: "Escuna", shortLabel: "Escuna", emoji: "⛵", defaultMin: 10, defaultMax: 45 },
  { key: "voadeira", label: "Voadeira", shortLabel: "Voadeira", emoji: "🛥️", defaultMin: 2, defaultMax: 6 },
  { key: "chatinha", label: "Chatinha", shortLabel: "Chatinha", emoji: "⛴️", defaultMin: 6, defaultMax: 20 },
  { key: "flexboat", label: "Flexboat", shortLabel: "Flexboat", emoji: "🚤", defaultMin: 4, defaultMax: 10 },
  {
    key: "veleiro_catamara",
    label: "Veleiro / Catamarã",
    shortLabel: "Veleiro/Catamarã",
    emoji: "⛵",
    defaultMin: 4,
    defaultMax: 16,
  },
  {
    key: "trainera_bote",
    label: "Trainera / Bote",
    shortLabel: "Trainera/Bote",
    emoji: "🛶",
    defaultMin: 2,
    defaultMax: 10,
  },
  { key: "outro", label: "Outro", shortLabel: "Outro", emoji: "⚓", defaultMin: 1, defaultMax: 12 },
];

export const BOAT_TYPE_LABELS: Record<BarcoTipoKey, string> = BOAT_TYPES.reduce(
  (acc, item) => {
    acc[item.key] = item.label;
    return acc;
  },
  {} as Record<BarcoTipoKey, string>,
);

export const HABILITACAO_OPTIONS = [
  "Arrais Amador",
  "Mestre Amador",
  "Capitão Amador",
  "MAC / Aquaviário",
  "Patrão",
  "Marinheiro Auxiliar de Convés",
] as const;

export interface UbatubaBoardingPoint {
  id: string;
  nome: string;
  regiao: string;
  lat: number;
  lng: number;
}

export const UBATUBA_BOARDING_POINTS: readonly UbatubaBoardingPoint[] = [
  { id: "cais-itagua", nome: "Cais do Itaguá", regiao: "Centro / Itaguá", lat: -23.4526, lng: -45.0604 },
  { id: "saco-ribeira", nome: "Saco da Ribeira", regiao: "Sul", lat: -23.5042, lng: -45.1258 },
  { id: "praia-lazaro", nome: "Praia do Lázaro", regiao: "Sul", lat: -23.5061, lng: -45.1376 },
  { id: "prumirim", nome: "Prumirim", regiao: "Norte", lat: -23.3869, lng: -44.9592 },
  { id: "picinguaba", nome: "Picinguaba", regiao: "Extremo Norte", lat: -23.3774, lng: -44.8388 },
  { id: "praia-grande", nome: "Praia Grande", regiao: "Centro-Sul", lat: -23.4697, lng: -45.0631 },
  { id: "pereque-acu", nome: "Perequê-Açu", regiao: "Centro-Norte", lat: -23.4215, lng: -45.0598 },
  { id: "maranduba", nome: "Maranduba", regiao: "Extremo Sul", lat: -23.5413, lng: -45.2298 },
];

export const DIAS_SEMANA_BARCOS = [
  { key: "seg", label: "Seg" },
  { key: "ter", label: "Ter" },
  { key: "qua", label: "Qua" },
  { key: "qui", label: "Qui" },
  { key: "sex", label: "Sex" },
  { key: "sab", label: "Sáb" },
  { key: "dom", label: "Dom" },
] as const;

export const BARCO_KYC_STATUS_LABELS: Record<BarcoKycStatus, string> = {
  pending: "KYC Pendente",
  approved: "Aprovado",
  rejected: "Reprovado",
};

export const BARCO_RESERVA_STATUS_LABELS: Record<BarcoReservaStatus, string> = {
  pending_payment: "Aguardando pagamento",
  confirmed: "Confirmada",
  waiting_min_passengers: "Aguardando quórum mínimo",
  boarding: "Em embarque",
  in_progress: "Em navegação",
  completed: "Concluída",
  cancelled: "Cancelada",
};

export const BARCO_TIPO_SERVICO_LABELS: Record<BarcoTipoServico, string> = {
  passeio: "Passeio",
  taxi_boat: "Táxi Boat",
  encomenda: "Encomenda Marítima",
};

export const BARCO_MODALIDADE_ATIVA_LABELS: Record<BarcoModalidadeAtiva, string> = {
  passeio: "Passeio",
  taxi_boat: "Táxi Boat",
  encomenda: "Encomenda",
  disponivel: "Disponível",
};

export interface BarcoRoteiroParada {
  nome: string;
  duracao_min?: number;
  lat?: number | null;
  lng?: number | null;
}

export interface BarcoRoteiroCombo {
  id: string;
  nome: string;
  qtd_passageiros: number;
  preco_bruto: number;
  descricao?: string;
  ativo: boolean;
}

export interface BarcoEmbarcacaoRow {
  id: string;
  prestador_id: string;
  nome_embarcacao: string;
  tipo_embarcacao: BarcoTipoKey;
  capacidade_min_passageiros: number;
  capacidade_max_passageiros: number;
  inscricao_capitania?: string | null;
  categoria_habilitacao?: string | null;
  documento_embarcacao_url?: string | null;
  documento_habilitacao_url?: string | null;
  fotos_embarcacao?: string[];
  ponto_embarque_principal?: string | null;
  kyc_status: BarcoKycStatus;
  kyc_observacoes?: string | null;
  kyc_aprovado_em?: string | null;
  kyc_aprovado_por?: string | null;
  aceita_passeio: boolean;
  aceita_taxi_boat: boolean;
  aceita_encomenda: boolean;
  tarifa_base_taxi_boat?: number | null;
  tarifa_base_encomenda?: number | null;
  is_online: boolean;
  modalidade_ativa?: BarcoModalidadeAtiva | null;
  lat?: number | null;
  lng?: number | null;
  heading?: number | null;
  speed_knots?: number | null;
  gps_updated_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface BarcoRoteiroRow {
  id: string;
  embarcacao_id: string;
  prestador_id: string;
  titulo: string;
  descricao?: string | null;
  ponto_embarque: string;
  ponto_embarque_lat?: number | null;
  ponto_embarque_lng?: number | null;
  paradas: BarcoRoteiroParada[];
  duracao_minutos: number;
  horarios_saida: string[];
  dias_semana: string[];
  min_passageiros: number;
  max_passageiros: number;
  aceita_individual: boolean;
  preco_individual?: number | null;
  aceita_grupo_fechado: boolean;
  preco_grupo_fechado?: number | null;
  combos: BarcoRoteiroCombo[];
  ativo: boolean;
  destaque?: boolean;
  created_at?: string;
}

export interface BarcoReservaRow {
  id: string;
  codigo_curto?: string | null;
  tipo_servico: BarcoTipoServico;
  embarcacao_id?: string | null;
  roteiro_id?: string | null;
  prestador_id: string;
  tomador_id: string;
  data_agendada: string;
  horario_agendado?: string | null;
  modalidade_preco: BarcoModalidadePreco;
  combo_nome?: string | null;
  qtd_passageiros: number;
  origem_local?: string | null;
  origem_lat?: number | null;
  origem_lng?: number | null;
  destino_local?: string | null;
  destino_lat?: number | null;
  destino_lng?: number | null;
  encomenda_descricao?: string | null;
  encomenda_peso_kg?: number | null;
  encomenda_destinatario_nome?: string | null;
  encomenda_destinatario_telefone?: string | null;
  valor_bruto: number;
  taxa_ubt_valor?: number | null;
  valor_liquido_prestador?: number | null;
  status: BarcoReservaStatus;
  payment_status: string;
  delivery_pin?: string | null;
  observacoes?: string | null;
  created_at: string;
}

export const BOAT_GPS_STALE_THRESHOLD_MS = 120_000;

export function getBoatTypeLabel(tipo?: string | null): string {
  const key = String(tipo || "outro") as BarcoTipoKey;
  return BOAT_TYPE_LABELS[key] || "Outro";
}

export function getBoatTypeEmoji(tipo?: string | null): string {
  const found = BOAT_TYPES.find((t) => t.key === tipo);
  return found?.emoji || "⚓";
}

export function getBarcoReservaStatusLabel(status?: string | null): string {
  const key = String(status || "") as BarcoReservaStatus;
  return BARCO_RESERVA_STATUS_LABELS[key] || String(status || "—");
}

export function getBarcoKycStatusLabel(status?: string | null): string {
  const key = String(status || "pending") as BarcoKycStatus;
  return BARCO_KYC_STATUS_LABELS[key] || "KYC Pendente";
}

export function formatBarcoBrl(val?: number | null): string {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return "—";
  return `R$ ${Number(val).toFixed(2).replace(".", ",")}`;
}

export interface BarcoBookingPriceInput {
  mode: "individual" | "grupo_fechado" | "combo";
  passengers?: number;
  precoIndividual?: number | null;
  precoGrupoFechado?: number | null;
  combo?: Pick<BarcoRoteiroCombo, "nome" | "qtd_passageiros" | "preco_bruto"> | null;
}

export interface BarcoBookingPriceResult {
  totalBruto: number;
  passengersCount: number;
  regularIndividualTotal: number;
  savingsAmount: number;
  savingsPercent: number;
  unitAverage: number;
}

/**
 * Calcula o preço bruto total de uma reserva de passeio (Individual, Grupo Fechado ou Combo)
 * e a economia automática comparada ao valor avulso individual.
 */
export function calculateBarcoBookingPrice(
  input: BarcoBookingPriceInput,
): BarcoBookingPriceResult {
  const indivPrice = Math.max(0, Number(input.precoIndividual || 0));

  if (input.mode === "grupo_fechado") {
    const groupPrice = roundCurrency2(Math.max(0, Number(input.precoGrupoFechado || 0)));
    const pax = Math.max(1, Math.round(Number(input.passengers || 1)));
    const regular = roundCurrency2(indivPrice * pax);
    const diff = regular > groupPrice && groupPrice > 0 ? roundCurrency2(regular - groupPrice) : 0;
    const pct = diff > 0 && regular > 0 ? Math.round((diff / regular) * 100) : 0;
    return {
      totalBruto: groupPrice,
      passengersCount: pax,
      regularIndividualTotal: regular,
      savingsAmount: diff,
      savingsPercent: pct,
      unitAverage: pax > 0 ? roundCurrency2(groupPrice / pax) : groupPrice,
    };
  }

  if (input.mode === "combo" && input.combo) {
    const comboPax = Math.max(1, Math.round(Number(input.combo.qtd_passageiros || 1)));
    const comboPrice = roundCurrency2(Math.max(0, Number(input.combo.preco_bruto || 0)));
    const regular = roundCurrency2(indivPrice * comboPax);
    const diff = regular > comboPrice && comboPrice > 0 ? roundCurrency2(regular - comboPrice) : 0;
    const pct = diff > 0 && regular > 0 ? Math.round((diff / regular) * 100) : 0;
    return {
      totalBruto: comboPrice,
      passengersCount: comboPax,
      regularIndividualTotal: regular,
      savingsAmount: diff,
      savingsPercent: pct,
      unitAverage: roundCurrency2(comboPrice / comboPax),
    };
  }

  // Modo individual
  const pax = Math.max(1, Math.round(Number(input.passengers || 1)));
  const total = roundCurrency2(indivPrice * pax);
  return {
    totalBruto: total,
    passengersCount: pax,
    regularIndividualTotal: total,
    savingsAmount: 0,
    savingsPercent: 0,
    unitAverage: roundCurrency2(indivPrice),
  };
}

export interface PasseioQuorumEvaluation {
  bookedPassengers: number;
  minPassengers: number;
  maxPassengers: number;
  remainingSeats: number;
  quorumMet: boolean;
  missingForMin: number;
  isFull: boolean;
  fillPercent: number;
}

/**
 * Avalia o quórum (mínimo / máximo de passageiros) de uma saída de passeio.
 */
export function evaluatePasseioQuorum(
  bookedPassengers: number,
  minPassengers: number,
  maxPassengers: number,
): PasseioQuorumEvaluation {
  const booked = Math.max(0, Math.round(Number(bookedPassengers || 0)));
  const minPax = Math.max(1, Math.round(Number(minPassengers || 1)));
  const maxPax = Math.max(minPax, Math.round(Number(maxPassengers || minPax)));
  const remainingSeats = Math.max(0, maxPax - booked);
  const missingForMin = Math.max(0, minPax - booked);
  const quorumMet = booked >= minPax;
  const isFull = booked >= maxPax;
  const fillPercent = maxPax > 0 ? Math.min(100, Math.round((booked / maxPax) * 100)) : 0;

  return {
    bookedPassengers: booked,
    minPassengers: minPax,
    maxPassengers: maxPax,
    remainingSeats,
    quorumMet,
    missingForMin,
    isFull,
    fillPercent,
  };
}

export interface BoatGpsStatus {
  ageMs: number | null;
  relativeLabel: string;
  isStale: boolean;
  statusLabel: string;
}

/**
 * Formata a idade do último ping GPS da embarcação e detecta sinal parado (> 2 min / 120_000 ms).
 */
export function formatBoatGpsStatus(
  gpsUpdatedAt?: string | null,
  isOnline = false,
  nowMs: number = Date.now(),
): BoatGpsStatus {
  if (!gpsUpdatedAt) {
    return {
      ageMs: null,
      relativeLabel: "sem sinal",
      isStale: Boolean(isOnline),
      statusLabel: isOnline ? "Sinal GPS parado (>2 min)" : "Offline",
    };
  }
  const ts = new Date(gpsUpdatedAt).getTime();
  if (!Number.isFinite(ts)) {
    return {
      ageMs: null,
      relativeLabel: "sem sinal",
      isStale: Boolean(isOnline),
      statusLabel: isOnline ? "Sinal GPS parado (>2 min)" : "Offline",
    };
  }
  const ageMs = Math.max(0, nowMs - ts);
  const sec = Math.floor(ageMs / 1000);
  let relativeLabel: string;
  if (sec < 60) {
    relativeLabel = `há ${sec}s`;
  } else if (sec < 3600) {
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    relativeLabel = rem > 0 ? `há ${mins}m ${rem}s` : `há ${mins}m`;
  } else {
    const hrs = Math.floor(sec / 3600);
    relativeLabel = `há ${hrs}h`;
  }

  const isStale = Boolean(isOnline) && ageMs > BOAT_GPS_STALE_THRESHOLD_MS;
  return {
    ageMs,
    relativeLabel,
    isStale,
    statusLabel: !isOnline
      ? "Offline"
      : isStale
        ? "Sinal GPS parado (>2 min)"
        : "GPS ativo",
  };
}
