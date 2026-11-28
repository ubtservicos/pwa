import { Award, Briefcase, CheckCircle2, MapPin, PawPrint, ShieldCheck, Sparkles } from "lucide-react";

export interface DiaristaTrustInfo {
  anosExperiencia?: number | null;
  levaKitProprio?: boolean | null;
  atendePets?: boolean | null;
  antecedentesVerificado?: boolean | null;
  certificadoPhotoUrl?: string | null;
  meiCnpj?: string | null;
  bairrosAtendimento?: string[] | null;
  referenciasTexto?: string | null;
}

export const SAO_PAULO_TIMEZONE = "America/Sao_Paulo";

/**
 * Returns YYYY-MM-DD for the given Date in America/Sao_Paulo timezone,
 * avoiding UTC-3 date drift around midnight (21:00–23:59 BRT).
 */
export function getTodaySaoPauloIso(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: SAO_PAULO_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const year = parts.find((p) => p.type === "year")?.value || "1970";
  const month = parts.find((p) => p.type === "month")?.value || "01";
  const day = parts.find((p) => p.type === "day")?.value || "01";
  return `${year}-${month}-${day}`;
}

/**
 * Compares a YYYY-MM-DD service date against today's date in America/Sao_Paulo.
 */
export function isTodayInSaoPaulo(dateIso?: string | null, now: Date = new Date()): boolean {
  if (!dateIso) return false;
  const normalized = String(dateIso).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) return false;
  return normalized === getTodaySaoPauloIso(now);
}

/**
 * Extracts valid numeric { lat, lng } coordinates from diarista_perfis.location jsonb.
 */
export function parseDiaristaLocation(raw: unknown): { lat: number; lng: number } | null {
  if (!raw) return null;
  let obj: any = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== "object") return null;
  const lat = Number(obj.lat ?? obj.latitude);
  const lng = Number(obj.lng ?? obj.lon ?? obj.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001) return null;
  return { lat, lng };
}

interface Props {
  info: DiaristaTrustInfo;
  showBairros?: boolean;
  showReferencias?: boolean;
  compact?: boolean;
}

export default function DiaristaTrustBadges({
  info,
  showBairros = true,
  showReferencias = false,
  compact = false,
}: Props) {
  const badges: Array<{
    key: string;
    label: string;
    bg: string;
    border: string;
    color: string;
    icon: React.ReactNode;
  }> = [];

  const anos = Number(info.anosExperiencia ?? 0);
  if (Number.isFinite(anos) && anos > 0) {
    badges.push({
      key: "experiencia",
      label: anos === 1 ? "1 ano de exp." : `${anos} anos de exp.`,
      bg: "rgba(13,184,126,0.12)",
      border: "rgba(13,184,126,0.30)",
      color: "#0DB87E",
      icon: <Award size={compact ? 11 : 12} />,
    });
  }

  if (info.levaKitProprio) {
    badges.push({
      key: "kit",
      label: "Kit Próprio",
      bg: "rgba(43,110,232,0.12)",
      border: "rgba(43,110,232,0.30)",
      color: "#60A5FA",
      icon: <Sparkles size={compact ? 11 : 12} />,
    });
  }

  if (info.atendePets) {
    badges.push({
      key: "pets",
      label: "Atende Pets",
      bg: "rgba(245,166,35,0.12)",
      border: "rgba(245,166,35,0.30)",
      color: "#F5A623",
      icon: <PawPrint size={compact ? 11 : 12} />,
    });
  }

  if (info.antecedentesVerificado) {
    badges.push({
      key: "antecedentes",
      label: "Antecedentes Verificados",
      bg: "rgba(13,184,126,0.16)",
      border: "rgba(13,184,126,0.36)",
      color: "#34D399",
      icon: <ShieldCheck size={compact ? 11 : 12} />,
    });
  }

  if (info.certificadoPhotoUrl && info.certificadoPhotoUrl.trim().length > 0) {
    badges.push({
      key: "certificado",
      label: "Certificado",
      bg: "rgba(155,89,182,0.14)",
      border: "rgba(155,89,182,0.32)",
      color: "#C084FC",
      icon: <CheckCircle2 size={compact ? 11 : 12} />,
    });
  }

  if (info.meiCnpj && info.meiCnpj.replace(/\D/g, "").length >= 14) {
    badges.push({
      key: "mei",
      label: "MEI",
      bg: "rgba(255,255,255,0.07)",
      border: "rgba(255,255,255,0.16)",
      color: "rgba(255,255,255,0.88)",
      icon: <Briefcase size={compact ? 11 : 12} />,
    });
  }

  const bairros = Array.isArray(info.bairrosAtendimento)
    ? info.bairrosAtendimento.map((b) => String(b || "").trim()).filter(Boolean)
    : [];

  const refs = typeof info.referenciasTexto === "string" ? info.referenciasTexto.trim() : "";

  if (badges.length === 0 && (!showBairros || bairros.length === 0) && (!showReferencias || !refs)) {
    return null;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {badges.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {badges.map((b) => (
            <span
              key={b.key}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                borderRadius: 999,
                fontFamily: "DM Sans",
                fontWeight: 600,
                background: b.bg,
                border: `1px solid ${b.border}`,
                color: b.color,
                padding: compact ? "2px 8px" : "3px 9px",
                fontSize: compact ? 10 : 11,
                lineHeight: 1.3,
              }}
            >
              {b.icon}
              {b.label}
            </span>
          ))}
        </div>
      )}

      {showBairros && bairros.length > 0 && (
        <div style={{ display: "flex", alignItems: "center", gap: 5, fontFamily: "DM Sans", fontSize: 11, color: "rgba(255,255,255,0.62)" }}>
          <MapPin size={12} color="#0DB87E" style={{ flexShrink: 0 }} />
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: compact ? "nowrap" : "normal" }}>
            Atende: {compact ? bairros.slice(0, 3).join(", ") + (bairros.length > 3 ? ` +${bairros.length - 3}` : "") : bairros.join(", ")}
          </span>
        </div>
      )}

      {showReferencias && refs && (
        <p style={{ fontFamily: "DM Sans", fontSize: 12, color: "rgba(255,255,255,0.68)", margin: 0, lineHeight: 1.45 }}>
          <strong style={{ color: "rgba(255,255,255,0.88)" }}>Referências:</strong> {refs}
        </p>
      )}
    </div>
  );
}
