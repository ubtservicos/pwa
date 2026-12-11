export interface MaterialCoco {
  id: string;
  nome: string;
  emoji: string;
  cor: string;
  aliases?: string[];
}

export const MATERIAIS_COCO: MaterialCoco[] = [
  { id: "plastico", nome: "Plástico", emoji: "♻️", cor: "#2B6EE8" },
  { id: "vidro", nome: "Vidro", emoji: "🫙", cor: "#9B59B6" },
  { id: "papelao", nome: "Papel / Papelão", emoji: "📦", cor: "#F5A623", aliases: ["papel"] },
  { id: "latinhas", nome: "Metal / Latinhas", emoji: "🥫", cor: "#9399AD", aliases: ["metal", "aluminio"] },
  { id: "oleo", nome: "Óleo de Cozinha", emoji: "🛢️", cor: "#E67E22" },
  { id: "coco", nome: "Casca de Côco", emoji: "🥥", cor: "#0DB87E", aliases: ["organico"] },
  { id: "eletronico", nome: "Eletrônico", emoji: "📱", cor: "#E84040" },
  { id: "misto", nome: "Misto / Recicláveis", emoji: "🗑️", cor: "#5B6178" },
];

export const normalizeMaterialId = (id?: string | null): string => {
  const clean = String(id || "").toLowerCase().trim();
  if (!clean) return "misto";
  const direct = MATERIAIS_COCO.find((m) => m.id === clean);
  if (direct) return direct.id;
  const byAlias = MATERIAIS_COCO.find((m) => m.aliases?.includes(clean));
  return byAlias ? byAlias.id : clean;
};

export const getMaterial = (id?: string | null): MaterialCoco => {
  const first = String(id || "").split(",")[0]?.trim();
  const norm = normalizeMaterialId(first);
  return MATERIAIS_COCO.find((m) => m.id === norm) ?? MATERIAIS_COCO[MATERIAIS_COCO.length - 1];
};

export const getMaterialsList = (raw?: string | null): MaterialCoco[] => {
  const parts = String(raw || "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return [getMaterial("misto")];
  const seen = new Set<string>();
  const result: MaterialCoco[] = [];
  for (const part of parts) {
    const mat = getMaterial(part);
    if (!seen.has(mat.id)) {
      seen.add(mat.id);
      result.push(mat);
    }
  }
  return result.length > 0 ? result : [getMaterial("misto")];
};

export const formatMaterialsLabel = (raw?: string | null): string => {
  const mats = getMaterialsList(raw);
  return mats.map((m) => m.nome.split("/")[0].trim()).join(", ");
};
