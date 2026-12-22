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
  endereco: string;
  lat: number;
  lng: number;
}

export const UBATUBA_BOARDING_POINTS: readonly UbatubaBoardingPoint[] = [
  {
    id: "cais-itagua",
    nome: "Cais do Itaguá",
    regiao: "Centro / Itaguá",
    endereco: "Av. Leovigildo Dias Vieira, s/n — Cais do Porto, Itaguá, Ubatuba - SP",
    lat: -23.4526,
    lng: -45.0604,
  },
  {
    id: "saco-ribeira",
    nome: "Saco da Ribeira",
    regiao: "Sul",
    endereco: "Av. Eng. Manoel Alves dos Santos, Píer Público — Saco da Ribeira, Ubatuba - SP",
    lat: -23.5042,
    lng: -45.1258,
  },
  {
    id: "praia-lazaro",
    nome: "Praia do Lázaro",
    regiao: "Sul",
    endereco: "Rua das Palmas, acesso canto esquerdo — Praia do Lázaro, Ubatuba - SP",
    lat: -23.5061,
    lng: -45.1376,
  },
  {
    id: "enseada",
    nome: "Enseada",
    regiao: "Centro-Sul",
    endereco: "Av. Atlântica, canto direito (trapiche/embarque) — Praia da Enseada, Ubatuba - SP",
    lat: -23.4952,
    lng: -45.0844,
  },
  {
    id: "toninhas",
    nome: "Toninhas",
    regiao: "Centro-Sul",
    endereco: "Rod. Dr. Manoel Hipólito do Rego, canto esquerdo — Praia das Toninhas, Ubatuba - SP",
    lat: -23.4892,
    lng: -45.0721,
  },
  {
    id: "barra-seca",
    nome: "Barra Seca",
    regiao: "Centro-Norte",
    endereco: "Estrada da Barra Seca, embarque ao lado da foz — Barra Seca, Ubatuba - SP",
    lat: -23.4374,
    lng: -45.0522,
  },
  {
    id: "prumirim",
    nome: "Prumirim",
    regiao: "Norte",
    endereco: "Canto direito da Praia do Prumirim (travessia Ilha do Prumirim) — Ubatuba - SP",
    lat: -23.3869,
    lng: -44.9592,
  },
  {
    id: "picinguaba",
    nome: "Picinguaba",
    regiao: "Extremo Norte",
    endereco: "Rua dos Pescadores, píer da Vila de Picinguaba — Ubatuba - SP",
    lat: -23.3774,
    lng: -44.8388,
  },
  {
    id: "praia-grande",
    nome: "Praia Grande",
    regiao: "Centro-Sul",
    endereco: "Av. Atlântica, canto esquerdo — Praia Grande, Ubatuba - SP",
    lat: -23.4697,
    lng: -45.0631,
  },
  {
    id: "pereque-acu",
    nome: "Perequê-Açu",
    regiao: "Centro-Norte",
    endereco: "Av. Gov. Abreu Sodré, píer próximo à ponte — Perequê-Açu, Ubatuba - SP",
    lat: -23.4215,
    lng: -45.0598,
  },
  {
    id: "maranduba",
    nome: "Maranduba",
    regiao: "Extremo Sul",
    endereco: "Av. Marginal, canto esquerdo (embarque escunas/lanchas) — Maranduba, Ubatuba - SP",
    lat: -23.5413,
    lng: -45.2298,
  },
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

export const BARCO_ITENS_INCLUSOS_OPTIONS = [
  "Máscara & Snorkel",
  "Cooler com gelo",
  "Som a bordo",
  "Churrasqueira",
  "Banheiro",
  "Guia local",
  "Coletes inclusos",
  "Água mineral",
  "Ducha de água doce",
] as const;

export type BarcoKycDocKey =
  | "tie_tiem"
  | "habilitacao"
  | "seguro_dpem_passageiros"
  | "coletes_embarcacao"
  | "alvara_turismo";

export interface BarcoKycDocDefinition {
  key: BarcoKycDocKey;
  label: string;
  shortLabel: string;
  description: string;
}

export const BARCO_KYC_DOC_DEFINITIONS: readonly BarcoKycDocDefinition[] = [
  {
    key: "tie_tiem",
    label: "TIE / TIEM (Título de Inscrição de Embarcação)",
    shortLabel: "TIE / TIEM",
    description: "Documento da Capitania dos Portos da embarcação.",
  },
  {
    key: "habilitacao",
    label: "Habilitação do Comandante (CIR / Aquaviário / Arrais / Mestre)",
    shortLabel: "Habilitação",
    description: "Carteira náutica do condutor responsável.",
  },
  {
    key: "seguro_dpem_passageiros",
    label: "Seguro DPEM / Seguro de Passageiros",
    shortLabel: "Seguro DPEM",
    description: "Apólice de cobertura náutica ou passageiros.",
  },
  {
    key: "coletes_embarcacao",
    label: "Fotos dos Coletes Salva-Vidas e da Embarcação",
    shortLabel: "Coletes & Barco",
    description: "Registro visual dos itens de salvatagem e embarcação.",
  },
  {
    key: "alvara_turismo",
    label: "Alvará Municipal / Cadastro de Turismo (Ubatuba)",
    shortLabel: "Alvará Turismo",
    description: "Cadastro turístico ou licença municipal de embarque.",
  },
];

export const BARCO_KYC_NON_RESTRICTIVE_NOTICE =
  'Estes documentos são opcionais e NÃO bloqueiam seu cadastro nem sua operação na plataforma. Você pode anexar o que possuir ou marcar "Não possui" — a regularidade náutica permanece sob responsabilidade do comandante.';

export interface BarcoKycDocEntry {
  url?: string | null;
  nao_possui?: boolean;
}

export type BarcoKycDocsStatusMap = Partial<Record<BarcoKycDocKey, BarcoKycDocEntry>>;

export type BarcoCancelamentoTipo =
  | "mau_tempo"
  | "quorum_insuficiente"
  | "cliente"
  | "comandante";

export interface BarcoEncomendaDimensoesCm {
  comprimento: number;
  largura: number;
  altura: number;
}

export interface BarcoRotaTarifaRow {
  id: string;
  embarcacao_id: string;
  prestador_id: string;
  origem_local: string;
  destino_local: string;
  tempo_estimado_min?: number | null;
  aceita_taxi_boat: boolean;
  preco_taxi_boat?: number | null;
  aceita_encomenda: boolean;
  preco_encomenda?: number | null;
  observacoes?: string | null;
  ativo: boolean;
  created_at?: string;
  updated_at?: string;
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
  endereco_embarque?: string | null;
  contato_confirmacao?: string | null;
  kyc_status: BarcoKycStatus;
  kyc_observacoes?: string | null;
  kyc_aprovado_em?: string | null;
  kyc_aprovado_por?: string | null;
  kyc_docs_status?: BarcoKycDocsStatusMap | null;
  prazo_antecedencia_horas?: number | null;
  cancel_full_hours?: number | null;
  cancel_partial_hours?: number | null;
  cancel_partial_pct?: number | null;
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
  itens_inclusos?: string[];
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
  rota_tarifa_id?: string | null;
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
  encomenda_fotos?: string[] | null;
  encomenda_dimensoes_cm?: BarcoEncomendaDimensoesCm | null;
  cancelamento_tipo?: BarcoCancelamentoTipo | null;
  cancelamento_motivo?: string | null;
  reembolso_pct_aplicado?: number | null;
  reagendamento_solicitado?: boolean | null;
  saida_autorizada_sem_quorum?: boolean | null;
  valor_bruto: number;
  taxa_ubt_valor?: number | null;
  valor_liquido_prestador?: number | null;
  status: BarcoReservaStatus;
  payment_status: string;
  repasse_liberado?: boolean | null;
  repasse_liberado_em?: string | null;
  pin_validado_em?: string | null;
  pin_attempts?: number | null;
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

export interface BarcoCancellationPolicy {
  cancelFullHours: number;
  cancelPartialHours: number;
  cancelPartialPct: number;
}

export const DEFAULT_BARCO_ADVANCE_HOURS = 2;
export const DEFAULT_BARCO_CANCELLATION_POLICY: BarcoCancellationPolicy = {
  cancelFullHours: 24,
  cancelPartialHours: 12,
  cancelPartialPct: 50,
};

export function resolveBarcoCancellationPolicy(
  boat?: Pick<
    BarcoEmbarcacaoRow,
    "cancel_full_hours" | "cancel_partial_hours" | "cancel_partial_pct"
  > | null,
): BarcoCancellationPolicy {
  const full = Math.max(
    0,
    Number.isFinite(Number(boat?.cancel_full_hours))
      ? Number(boat?.cancel_full_hours)
      : DEFAULT_BARCO_CANCELLATION_POLICY.cancelFullHours,
  );
  const partialRaw = Math.max(
    0,
    Number.isFinite(Number(boat?.cancel_partial_hours))
      ? Number(boat?.cancel_partial_hours)
      : DEFAULT_BARCO_CANCELLATION_POLICY.cancelPartialHours,
  );
  const partial = Math.min(full, partialRaw);
  const pct = Math.max(
    0,
    Math.min(
      100,
      Number.isFinite(Number(boat?.cancel_partial_pct))
        ? Number(boat?.cancel_partial_pct)
        : DEFAULT_BARCO_CANCELLATION_POLICY.cancelPartialPct,
    ),
  );
  return {
    cancelFullHours: full,
    cancelPartialHours: partial,
    cancelPartialPct: pct,
  };
}

function parseScheduledDepartureMs(dataAgendada: string, horarioAgendado?: string | null): number | null {
  if (!dataAgendada) return null;
  const timeClean = String(horarioAgendado || "09:00").trim();
  const match = timeClean.match(/^(\d{1,2}):(\d{2})/);
  const hh = match ? match[1].padStart(2, "0") : "09";
  const mm = match ? match[2] : "00";
  // Fuso horário de Ubatuba (America/Sao_Paulo = -03:00)
  const iso = `${dataAgendada}T${hh}:${mm}:00-03:00`;
  const ts = new Date(iso).getTime();
  return Number.isFinite(ts) ? ts : null;
}

export interface BarcoAdvanceWindowResult {
  allowed: boolean;
  hoursRemaining: number;
  minHours: number;
  reason: string | null;
}

/**
 * Avalia se uma saída de passeio ainda está dentro da antecedência mínima exigida pela embarcação.
 */
export function evaluateBarcoAdvanceWindow(
  dataAgendada: string,
  horarioAgendado?: string | null,
  prazoAntecedenciaHoras?: number | null,
  nowMs: number = Date.now(),
): BarcoAdvanceWindowResult {
  const minHours = Math.max(
    0,
    Number.isFinite(Number(prazoAntecedenciaHoras))
      ? Number(prazoAntecedenciaHoras)
      : DEFAULT_BARCO_ADVANCE_HOURS,
  );
  const departureMs = parseScheduledDepartureMs(dataAgendada, horarioAgendado);
  if (departureMs === null) {
    return { allowed: true, hoursRemaining: minHours, minHours, reason: null };
  }
  const hoursRemaining = (departureMs - nowMs) / 3_600_000;
  if (hoursRemaining < minHours) {
    return {
      allowed: false,
      hoursRemaining: Math.round(hoursRemaining * 10) / 10,
      minHours,
      reason: `Reserva encerrada: exige antecedência mínima de ${minHours}h antes da saída.`,
    };
  }
  return {
    allowed: true,
    hoursRemaining: Math.round(hoursRemaining * 10) / 10,
    minHours,
    reason: null,
  };
}

export interface BarcoCancellationRefundResult {
  refundPercent: number;
  hoursBeforeDeparture: number | null;
  ruleLabel: string;
}

/**
 * Calcula o percentual de estorno conforme tipo de cancelamento e regras da embarcação.
 * - Mau tempo ou quórum insuficiente => 100% de reembolso garantido (sem penalidade ao comandante).
 * - Cliente => aplica janela cancelFullHours (100%) / cancelPartialHours (cancelPartialPct) / 0%.
 */
export function evaluateBarcoCancellationRefund(
  dataAgendada: string,
  horarioAgendado: string | null | undefined,
  policyInput?: Pick<
    BarcoEmbarcacaoRow,
    "cancel_full_hours" | "cancel_partial_hours" | "cancel_partial_pct"
  > | BarcoCancellationPolicy | null,
  cancelTipo: BarcoCancelamentoTipo = "cliente",
  nowMs: number = Date.now(),
): BarcoCancellationRefundResult {
  if (cancelTipo === "mau_tempo") {
    return {
      refundPercent: 100,
      hoursBeforeDeparture: null,
      ruleLabel: "Mau tempo / Marinha — Reembolso 100% garantido ou reagendamento sem penalidade",
    };
  }
  if (cancelTipo === "quorum_insuficiente" || cancelTipo === "comandante") {
    return {
      refundPercent: 100,
      hoursBeforeDeparture: null,
      ruleLabel: "Cancelamento pelo comandante / quórum insuficiente — Reembolso 100%",
    };
  }

  const policy: BarcoCancellationPolicy =
    policyInput && "cancelFullHours" in policyInput
      ? policyInput
      : resolveBarcoCancellationPolicy(policyInput as any);

  const departureMs = parseScheduledDepartureMs(dataAgendada, horarioAgendado);
  const hoursBefore = departureMs !== null ? (departureMs - nowMs) / 3_600_000 : 999;

  if (hoursBefore >= policy.cancelFullHours) {
    return {
      refundPercent: 100,
      hoursBeforeDeparture: Math.round(hoursBefore * 10) / 10,
      ruleLabel: `Cancelamento com ≥ ${policy.cancelFullHours}h de antecedência — Reembolso 100%`,
    };
  }
  if (hoursBefore >= policy.cancelPartialHours) {
    return {
      refundPercent: policy.cancelPartialPct,
      hoursBeforeDeparture: Math.round(hoursBefore * 10) / 10,
      ruleLabel: `Cancelamento entre ${policy.cancelPartialHours}h e ${policy.cancelFullHours}h — Reembolso ${policy.cancelPartialPct}%`,
    };
  }
  return {
    refundPercent: 0,
    hoursBeforeDeparture: Math.round(hoursBefore * 10) / 10,
    ruleLabel: `Cancelamento com menos de ${policy.cancelPartialHours}h — Sem estorno (0%)`,
  };
}

export function formatBarcoCancellationPolicySummary(
  boat?: Pick<
    BarcoEmbarcacaoRow,
    "cancel_full_hours" | "cancel_partial_hours" | "cancel_partial_pct"
  > | null,
): string {
  const p = resolveBarcoCancellationPolicy(boat);
  return `Reembolso de 100% até ${p.cancelFullHours}h antes · ${p.cancelPartialPct}% entre ${p.cancelPartialHours}h e ${p.cancelFullHours}h · sem estorno com menos de ${p.cancelPartialHours}h · cancelamento por mau tempo garante reagendamento ou estorno 100%.`;
}

export function normalizeBarcoKycDocsStatus(
  boat?: Pick<
    BarcoEmbarcacaoRow,
    "kyc_docs_status" | "documento_embarcacao_url" | "documento_habilitacao_url" | "fotos_embarcacao"
  > | null,
): Record<BarcoKycDocKey, { url: string | null; nao_possui: boolean }> {
  const raw = (boat?.kyc_docs_status && typeof boat.kyc_docs_status === "object"
    ? boat.kyc_docs_status
    : {}) as BarcoKycDocsStatusMap;

  const firstFoto =
    Array.isArray(boat?.fotos_embarcacao) && boat!.fotos_embarcacao.length > 0
      ? boat!.fotos_embarcacao[0]
      : null;

  return {
    tie_tiem: {
      url: raw.tie_tiem?.url || boat?.documento_embarcacao_url || null,
      nao_possui: Boolean(raw.tie_tiem?.nao_possui),
    },
    habilitacao: {
      url: raw.habilitacao?.url || boat?.documento_habilitacao_url || null,
      nao_possui: Boolean(raw.habilitacao?.nao_possui),
    },
    seguro_dpem_passageiros: {
      url: raw.seguro_dpem_passageiros?.url || null,
      nao_possui: Boolean(raw.seguro_dpem_passageiros?.nao_possui),
    },
    coletes_embarcacao: {
      url: raw.coletes_embarcacao?.url || firstFoto || null,
      nao_possui: Boolean(raw.coletes_embarcacao?.nao_possui),
    },
    alvara_turismo: {
      url: raw.alvara_turismo?.url || null,
      nao_possui: Boolean(raw.alvara_turismo?.nao_possui),
    },
  };
}

export interface BarcoEncomendaValidationInput {
  fotos: string[];
  comprimentoCm: number;
  larguraCm: number;
  alturaCm: number;
  pesoKg: number;
  descricao: string;
  destinatarioNome: string;
  destinatarioTelefone: string;
}

/**
 * Valida obrigatoriedade de fotos + dimensões (C×L×A cm) + peso (kg) + destinatário em Encomendas Marítimas.
 */
export function validateBarcoEncomendaPayload(
  input: BarcoEncomendaValidationInput,
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!Array.isArray(input.fotos) || input.fotos.filter(Boolean).length === 0) {
    errors.push("Anexe pelo menos 1 foto da encomenda.");
  }
  if (!Number.isFinite(input.comprimentoCm) || input.comprimentoCm <= 0) {
    errors.push("Informe o comprimento (cm) maior que zero.");
  }
  if (!Number.isFinite(input.larguraCm) || input.larguraCm <= 0) {
    errors.push("Informe a largura (cm) maior que zero.");
  }
  if (!Number.isFinite(input.alturaCm) || input.alturaCm <= 0) {
    errors.push("Informe a altura (cm) maior que zero.");
  }
  if (!Number.isFinite(input.pesoKg) || input.pesoKg <= 0) {
    errors.push("Informe o peso estimado (kg) maior que zero.");
  }
  if (!String(input.descricao || "").trim()) {
    errors.push("Descreva o conteúdo da encomenda.");
  }
  if (!String(input.destinatarioNome || "").trim()) {
    errors.push("Informe o nome do destinatário.");
  }
  if (!String(input.destinatarioTelefone || "").trim()) {
    errors.push("Informe o WhatsApp do destinatário.");
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Retorna true quando o pagamento de uma reserva de Barcos foi aprovado (seja retido em escrow ou já liberado).
 */
export function isBarcoPaymentConfirmed(paymentStatus?: string | null): boolean {
  const norm = String(paymentStatus || "").trim().toLowerCase();
  return norm === "paid" || norm === "paid_held";
}

/**
 * Retorna true quando o pagamento foi confirmado mas ainda está retido aguardando PIN no embarque/entrega.
 */
export function isBarcoPaymentHeld(
  booking?: Pick<BarcoReservaRow, "payment_status" | "repasse_liberado" | "status"> | null,
): boolean {
  if (!booking) return false;
  const norm = String(booking.payment_status || "").trim().toLowerCase();
  if (norm === "paid_held") return true;
  if (norm === "paid" && booking.repasse_liberado === false && booking.status !== "completed") {
    return true;
  }
  return false;
}

/**
 * Resolve o endereço completo de embarque combinando endereço customizado do barco + ponto oficial de Ubatuba.
 */
export function resolveBoardingPointAddress(
  origemLocal?: string | null,
  boat?: Pick<BarcoEmbarcacaoRow, "endereco_embarque" | "ponto_embarque_principal"> | null,
): string {
  const targetName = String(origemLocal || boat?.ponto_embarque_principal || "").trim();
  const official = UBATUBA_BOARDING_POINTS.find(
    (p) => p.nome.toLowerCase() === targetName.toLowerCase(),
  );
  if (boat?.endereco_embarque && boat.endereco_embarque.trim()) {
    const custom = boat.endereco_embarque.trim();
    return targetName && !custom.toLowerCase().includes(targetName.toLowerCase())
      ? `${targetName} — ${custom}`
      : custom;
  }
  if (official) {
    return `${official.nome} — ${official.endereco}`;
  }
  return targetName ? `${targetName}, Ubatuba - SP` : "Ubatuba - SP (confirmar píer com o marinheiro)";
}

/**
 * Calcula horários estimados de embarque e desembarque para Táxi Boat.
 */
export function estimateTaxiBoatSchedule(params: {
  quando: "agora" | "agendar";
  horarioAgendado?: string | null;
  tempoEstimadoMin?: number | null;
  now?: Date;
}): {
  boardingTimeLabel: string;
  disembarkTimeLabel: string;
  durationMin: number;
} {
  const durationMin = Math.max(5, Number(params.tempoEstimadoMin) || 20);
  const baseDate = params.now ? new Date(params.now.getTime()) : new Date();
  let startDate: Date;
  if (params.quando === "agendar" && params.horarioAgendado && /^\d{1,2}:\d{2}/.test(params.horarioAgendado)) {
    const [hh, mm] = params.horarioAgendado.split(":").map((v) => Number.parseInt(v, 10) || 0);
    startDate = new Date(baseDate.getTime());
    startDate.setHours(hh, mm, 0, 0);
  } else {
    // Estimativa imediata "Agora": +15 min para chegada ao píer/embarque
    startDate = new Date(baseDate.getTime() + 15 * 60_000);
  }
  const endDate = new Date(startDate.getTime() + durationMin * 60_000);
  const fmt = (d: Date) =>
    `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

  return {
    boardingTimeLabel: params.quando === "agora" ? `~${fmt(startDate)} (embarque imediato)` : fmt(startDate),
    disembarkTimeLabel: `~${fmt(endDate)} (~${durationMin} min de travessia)`,
    durationMin,
  };
}
