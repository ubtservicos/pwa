import { supabase } from "@/lib/supabase";
import { OFFICIAL_COCO_BAIRROS_07_2025 } from "@/lib/cocoAgendaMatcher";

export const COCO_PONTOS_BUCKET = "coco-pontos";

export async function uploadCocoPontoPhoto(userId: string, file: File): Promise<string> {
  const extMatch = (file.name || "").match(/\.([a-zA-Z0-9]+)$/);
  const rawExt = (extMatch?.[1] || "jpg").toLowerCase();
  const safeExt = ["jpg", "jpeg", "png", "webp", "heic"].includes(rawExt) ? rawExt : "jpg";
  const uniqueId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const storagePath = `${userId}/${uniqueId}.${safeExt}`;

  const { error } = await supabase.storage
    .from(COCO_PONTOS_BUCKET)
    .upload(storagePath, file, {
      cacheControl: "3600",
      upsert: false,
      contentType: file.type || "image/jpeg",
    });

  if (error) {
    throw error;
  }

  return storagePath;
}

export async function resolveCocoPontoPhotoUrl(fotoUrl?: string | null): Promise<string | null> {
  if (!fotoUrl) return null;
  const trimmed = String(fotoUrl).trim();
  if (!trimmed || trimmed.startsWith("preset:")) return null;
  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("data:")
  ) {
    return trimmed;
  }

  try {
    const { data, error } = await supabase.storage
      .from(COCO_PONTOS_BUCKET)
      .createSignedUrl(trimmed, 3600);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  } catch {
    return null;
  }
}

export function stripHtmlToParagraphs(raw?: string | null): string[] {
  if (!raw) return [];
  const normalized = String(raw)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|li|div|h[1-6])>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]*>?/gm, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"');

  return normalized
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
}

/** Lista oficial de localidades da Côco & Cia (Controle 07.2025 — fonte única). */
export const BAIRROS_UBATUBA_COCO: string[] = [...OFFICIAL_COCO_BAIRROS_07_2025];
