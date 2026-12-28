import {
  formatEventoDateTime,
  getEntradaTipoLabel,
  type ArteCulturaEntradaTipo,
} from "@/lib/arteCultura";

export interface ArteCulturaShareableEvent {
  id: string;
  titulo: string;
  data_inicio?: string | null;
  local_nome?: string | null;
  bairro?: string | null;
  entrada_tipo?: ArteCulturaEntradaTipo | string | null;
  info_entrada?: string | null;
  org_nome?: string | null;
}

function resolveShareOrigin(explicitOrigin?: string): string {
  const cleanExplicit = String(explicitOrigin || "").trim().replace(/\/+$/, "");
  if (cleanExplicit) return cleanExplicit;
  if (typeof window !== "undefined" && window.location?.origin && window.location.origin !== "null") {
    return window.location.origin.replace(/\/+$/, "");
  }
  return "https://ubtservicos.vercel.app";
}

export function buildArteCulturaEventUrl(eventId?: string | null, explicitOrigin?: string): string {
  const origin = resolveShareOrigin(explicitOrigin);
  const cleanId = String(eventId || "").trim();
  if (!cleanId) return `${origin}/app/arte-cultura`;
  return `${origin}/app/arte-cultura?evento=${encodeURIComponent(cleanId)}`;
}

export function buildArteCulturaShareMessage(
  event: ArteCulturaShareableEvent,
  explicitOrigin?: string,
): string {
  const titulo = String(event.titulo || "").trim() || "Evento Cultural em Ubatuba";
  const lines: string[] = [`🎭 *${titulo}* — Arte & Cultura em Ubatuba`];

  const orgNome = String(event.org_nome || "").trim();
  if (orgNome) {
    lines.push(`✨ Realização: ${orgNome}`);
  }

  const formattedDate = event.data_inicio ? formatEventoDateTime(event.data_inicio) : "";
  if (formattedDate && formattedDate !== "Data a definir") {
    lines.push(`📅 ${formattedDate}`);
  }

  const localNome = String(event.local_nome || "").trim();
  const bairro = String(event.bairro || "").trim();
  const locationParts = [localNome, bairro].filter(Boolean);
  if (locationParts.length > 0) {
    lines.push(`📍 ${locationParts.join(" · ")} — Ubatuba/SP`);
  }

  if (event.entrada_tipo) {
    const entradaBase = getEntradaTipoLabel(event.entrada_tipo);
    const infoExtra = String(event.info_entrada || "").trim();
    lines.push(`🎟️ ${infoExtra ? `${entradaBase} (${infoExtra})` : entradaBase}`);
  }

  lines.push(`🔗 Veja detalhes na agenda UBT: ${buildArteCulturaEventUrl(event.id, explicitOrigin)}`);
  return lines.join("\n");
}

export function buildArteCulturaWhatsappUrl(
  event: ArteCulturaShareableEvent,
  explicitOrigin?: string,
): string {
  const msg = buildArteCulturaShareMessage(event, explicitOrigin);
  return `https://wa.me/?text=${encodeURIComponent(msg)}`;
}

export function shareArteCulturaOnWhatsapp(
  event: ArteCulturaShareableEvent,
  explicitOrigin?: string,
): string {
  const url = buildArteCulturaWhatsappUrl(event, explicitOrigin);
  if (typeof window !== "undefined" && typeof window.open === "function") {
    window.open(url, "_blank", "noopener,noreferrer");
  }
  return url;
}
