export type ArteCulturaTipoAtuacao = "artista_solo" | "coletivo" | "entidade_cnpj";

export type ArteCulturaSegmento =
  | "musica"
  | "teatro"
  | "danca"
  | "circo"
  | "artes_visuais"
  | "literatura"
  | "capoeira_cultura_popular"
  | "audiovisual"
  | "artesanato"
  | "outro";

export type ArteCulturaEntradaTipo = "gratuita" | "chapeu_colaborativo" | "ingresso_local";

export type ArteCulturaEventoStatus = "published" | "paused" | "cancelled" | "flagged";

export type ArteCulturaPeriodoFiltro = "todos" | "hoje" | "semana" | "proximos";

export const ARTE_CULTURA_TIPOS_ATUACAO: Array<{
  value: ArteCulturaTipoAtuacao;
  label: string;
  desc: string;
}> = [
  {
    value: "artista_solo",
    label: "Artista Solo",
    desc: "Músico, ator, artista visual, poeta ou performer independente.",
  },
  {
    value: "coletivo",
    label: "Coletivo / Troupe",
    desc: "Grupo cultural, banda, companhia, roda ou coletivo sem CNPJ.",
  },
  {
    value: "entidade_cnpj",
    label: "Entidade / MEI com CNPJ",
    desc: "Associação, instituto, ponto de cultura ou MEI formalizado.",
  },
];

export const ARTE_CULTURA_SEGMENTOS: Array<{
  value: ArteCulturaSegmento;
  label: string;
}> = [
  { value: "musica", label: "Música" },
  { value: "teatro", label: "Teatro" },
  { value: "danca", label: "Dança" },
  { value: "circo", label: "Circo" },
  { value: "artes_visuais", label: "Artes Visuais" },
  { value: "literatura", label: "Literatura" },
  { value: "capoeira_cultura_popular", label: "Cultura Popular & Capoeira" },
  { value: "audiovisual", label: "Audiovisual" },
  { value: "artesanato", label: "Artesanato" },
  { value: "outro", label: "Outro" },
];

export const ARTE_CULTURA_ENTRADA_TIPOS: Array<{
  value: ArteCulturaEntradaTipo;
  label: string;
  hint: string;
}> = [
  { value: "gratuita", label: "Entrada Gratuita", hint: "Acesso livre ao público." },
  {
    value: "chapeu_colaborativo",
    label: "Chapéu Colaborativo",
    hint: "Contribuição espontânea direta à troupe no local ou via Pix direto.",
  },
  {
    value: "ingresso_local",
    label: "Ingresso no Local",
    hint: "Informativo — venda/controle exclusivo na portaria, fora da UBT.",
  },
];

export const ARTE_CULTURA_DENUNCIA_MOTIVOS: Array<{ value: string; label: string }> = [
  { value: "evento_falso", label: "Evento falso ou inexistente" },
  { value: "pix_suspeito", label: "Chave Pix ou pedido de doação suspeito" },
  { value: "falsa_identidade", label: "Falsa representação de troupe/artista" },
  { value: "conteudo_improprio", label: "Conteúdo impróprio ou fora de contexto cultural" },
  { value: "outro", label: "Outro motivo" },
];

export const ARTE_CULTURA_NO_INTERMEDIATION_NOTICE =
  "Na UBT, Arte & Cultura é 100% gratuito e sem intermediação financeira. Nenhum valor passa pela plataforma.";

export const ARTE_CULTURA_DIRECT_SUPPORT_WARNING =
  "Nenhum valor passa pela UBT. A contribuição vai 100% direto para o titular abaixo pelo aplicativo do seu banco.";

export const ARTE_CULTURA_DECLARACAO_VERACIDADE =
  "Declaro que as informações são verdadeiras, que os eventos divulgados são reais e que a UBT não intermedia nem se responsabiliza por doações diretas.";

export function getTipoAtuacaoLabel(value?: string | null): string {
  const found = ARTE_CULTURA_TIPOS_ATUACAO.find((t) => t.value === value);
  return found ? found.label : value || "Coletivo / Troupe";
}

export function getSegmentoLabel(value?: string | null): string {
  const found = ARTE_CULTURA_SEGMENTOS.find((s) => s.value === value);
  return found ? found.label : value || "Cultura Popular & Capoeira";
}

export function getEntradaTipoLabel(value?: string | null): string {
  const found = ARTE_CULTURA_ENTRADA_TIPOS.find((e) => e.value === value);
  return found ? found.label : "Entrada Gratuita";
}

export function normalizeSocialLink(raw?: string | null): string {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith("@")) {
    return `https://instagram.com/${trimmed.slice(1)}`;
  }
  return `https://${trimmed}`;
}

export interface ArteCulturaEventoPublico {
  id: string;
  organizacao_id: string;
  user_id: string;
  titulo: string;
  segmento_cultural: string;
  descricao: string;
  capa_url: string | null;
  data_inicio: string;
  data_fim: string | null;
  local_nome: string;
  endereco: string;
  bairro: string | null;
  cidade: string;
  latitude: number | null;
  longitude: number | null;
  entrada_tipo: ArteCulturaEntradaTipo;
  info_entrada: string | null;
  chave_pix_doacao: string | null;
  titular_pix_doacao: string | null;
  cnpj_ou_doc_exibicao: string | null;
  link_externo_apoio: string | null;
  status: ArteCulturaEventoStatus;
  created_at?: string;
  org_nome: string;
  org_tipo_atuacao: ArteCulturaTipoAtuacao | string;
  org_segmento_cultural?: string | null;
  org_link_rede_social: string | null;
  org_cnpj_responsavel: string | null;
}

export function matchesEventoPeriod(
  dataInicioIso: string,
  periodo: ArteCulturaPeriodoFiltro,
  now = new Date(),
): boolean {
  if (periodo === "todos") return true;
  const dt = new Date(dataInicioIso);
  if (Number.isNaN(dt.getTime())) return false;

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

  if (periodo === "hoje") {
    return dt >= startOfToday && dt <= endOfToday;
  }
  if (periodo === "semana") {
    const endOfWeek = new Date(startOfToday);
    endOfWeek.setDate(endOfWeek.getDate() + 7);
    endOfWeek.setHours(23, 59, 59, 999);
    return dt >= startOfToday && dt <= endOfWeek;
  }
  // proximos
  return dt >= startOfToday;
}

export function formatEventoDateTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "Data a confirmar";
  return dt.toLocaleString("pt-BR", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
