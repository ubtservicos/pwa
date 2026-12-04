/**
 * Formatadores e helpers neutros compartilhados pelas telas de Associação
 * (Carros, Ambulantes, Diaristas, Mototaxistas e Coleta Seletiva).
 */

export function formatPhoneBR(raw?: string | null): string {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "Não informado";
  const local =
    digits.startsWith("55") && digits.length >= 12 ? digits.slice(2) : digits;
  if (local.length === 11) {
    return `(${local.slice(0, 2)}) ${local.slice(2, 7)}-${local.slice(7)}`;
  }
  if (local.length === 10) {
    return `(${local.slice(0, 2)}) ${local.slice(2, 6)}-${local.slice(6)}`;
  }
  return raw || "Não informado";
}

export function buildWhatsAppLink(phone?: string | null, text?: string): string | null {
  const digits = String(phone || "").replace(/\D/g, "");
  if (!digits) return null;
  const normalized =
    digits.startsWith("55") && digits.length >= 12 ? digits : `55${digits}`;
  const base = `https://wa.me/${normalized}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}

export function formatDataFiliacao(iso?: string | null): string {
  if (!iso) return "desde —";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "desde —";
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `desde ${dd}/${mm}/${yyyy}`;
}
