import { getAppOrigin } from "@/lib/appUrl";

export const PENDING_REF_STORAGE_KEY = "ubt_pending_ref";

export const RESERVED_VANITY_SLUGS = new Set([
  "admin",
  "app",
  "login",
  "cadastro",
  "saiba-mais",
  "termos",
  "privacidade",
  "auth",
  "api",
  "assets",
  "onboarding",
  "recuperar-senha",
  "redefinir-senha",
  "waitlist",
  "convite",
  "sobre",
  "sou-fundador",
  "atualizacao-cadastral",
  "indicacao",
]);

export interface ReferralSlugDetails {
  found: boolean;
  allowed: boolean;
  padrinho_id: string | null;
  canonical_slug: string | null;
  display_name: string | null;
}

export function normalizeReferralSlug(raw?: string | null): string {
  return String(raw || "")
    .trim()
    .replace(/^@+/, "")
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function isValidVanitySlugFormat(raw?: string | null): boolean {
  const clean = String(raw || "")
    .trim()
    .replace(/^@+/, "")
    .toLowerCase();
  if (!clean) return false;
  if (!/^[a-z0-9][a-z0-9-]{2,39}$/.test(clean)) return false;
  if (RESERVED_VANITY_SLUGS.has(clean)) return false;
  return true;
}

export function buildReferralLink(slug?: string | null, origin?: string): string {
  const baseOrigin = (
    origin ||
    getAppOrigin() ||
    (typeof window !== "undefined" ? window.location.origin : "https://ubtservicos.vercel.app")
  ).replace(/\/+$/, "");

  const cleanSlug = normalizeReferralSlug(slug);
  if (!cleanSlug) {
    return `${baseOrigin}/#cadastro`;
  }
  return `${baseOrigin}/?ref=${encodeURIComponent(cleanSlug)}`;
}
