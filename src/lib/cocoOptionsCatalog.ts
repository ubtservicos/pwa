import { supabase } from "@/lib/supabase";
import { MATERIAIS_COCO } from "@/mocks/cocoMateriais";

export type CocoOptionGroup = "material" | "quantidade" | "local_coleta" | "embalagem";

export interface CocoOptionItem {
  id: string;
  grupo: CocoOptionGroup;
  codigo: string;
  label: string;
  descricao: string | null;
  icone: string | null;
  ordem: number;
  ativo: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface CocoOptionsByGroup {
  material: CocoOptionItem[];
  quantidade: CocoOptionItem[];
  local_coleta: CocoOptionItem[];
  embalagem: CocoOptionItem[];
}

export const COCO_OPTION_GROUPS: Array<{
  key: CocoOptionGroup;
  label: string;
  shortLabel: string;
  description: string;
  defaultIconPlaceholder: string;
}> = [
  {
    key: "material",
    label: "Tipos de materiais",
    shortLabel: "Materiais",
    description: "Materiais recicláveis disponíveis no passo 1 do agendamento.",
    defaultIconPlaceholder: "Ex.: ♻️, 🔋, 🪵",
  },
  {
    key: "quantidade",
    label: "Tipos de Quantidade",
    shortLabel: "Quantidades",
    description: "Faixas de volume/quantidade exibidas no passo 2.",
    defaultIconPlaceholder: "Ex.: 📦, 🧺 (opcional)",
  },
  {
    key: "local_coleta",
    label: "Local de coleta",
    shortLabel: "Locais",
    description: "Onde o morador ou comércio posiciona o resíduo (passo 3).",
    defaultIconPlaceholder: "Ex.: 🏠, 🏪 (opcional)",
  },
  {
    key: "embalagem",
    label: "Tipos de embalagem",
    shortLabel: "Embalagens",
    description: "Opções rápidas de embalagem/acondicionamento no passo 4.",
    defaultIconPlaceholder: "Ex.: 🟢, 📦, 🛍️",
  },
];

export const DEFAULT_COCO_OPTIONS_LIST: CocoOptionItem[] = [
  // 1. Tipos de materiais
  { id: "default-material-plastico", grupo: "material", codigo: "plastico", label: "Plástico", descricao: "Garrafas PET, potes e embalagens limpas", icone: "♻️", ordem: 10, ativo: true },
  { id: "default-material-vidro", grupo: "material", codigo: "vidro", label: "Vidro", descricao: "Garrafas e potes de vidro embalados com cuidado", icone: "🫙", ordem: 20, ativo: true },
  { id: "default-material-papelao", grupo: "material", codigo: "papelao", label: "Papel / Papelão", descricao: "Caixas desmontadas, jornais e papéis secos", icone: "📦", ordem: 30, ativo: true },
  { id: "default-material-latinhas", grupo: "material", codigo: "latinhas", label: "Metal / Latinhas", descricao: "Latas de alumínio, aço e metais limpos", icone: "🥫", ordem: 40, ativo: true },
  { id: "default-material-oleo", grupo: "material", codigo: "oleo", label: "Óleo de Cozinha", descricao: "Óleo usado em garrafa PET bem fechada", icone: "🛢️", ordem: 50, ativo: true },
  { id: "default-material-coco", grupo: "material", codigo: "coco", label: "Casca de Côco", descricao: "Cascas de côco verde separadas", icone: "🥥", ordem: 60, ativo: true },
  { id: "default-material-eletronico", grupo: "material", codigo: "eletronico", label: "Eletrônico", descricao: "Cabos, celulares, pilhas e pequenos eletrônicos", icone: "📱", ordem: 70, ativo: true },
  { id: "default-material-misto", grupo: "material", codigo: "misto", label: "Misto / Recicláveis", descricao: "Recicláveis variados separados e secos", icone: "🗑️", ordem: 80, ativo: true },

  // 2. Tipos de Quantidade
  { id: "default-qtd-1", grupo: "quantidade", codigo: "1 a 2 sacolas (pequeno)", label: "1 a 2 sacolas", descricao: "Pequeno", icone: null, ordem: 10, ativo: true },
  { id: "default-qtd-2", grupo: "quantidade", codigo: "3 a 5 sacolas (médio)", label: "3 a 5 sacolas", descricao: "Médio", icone: null, ordem: 20, ativo: true },
  { id: "default-qtd-3", grupo: "quantidade", codigo: "Volume grande (+5 sacolas)", label: "Grande volume", descricao: "+5 sacolas", icone: null, ordem: 30, ativo: true },
  { id: "default-qtd-4", grupo: "quantidade", codigo: "Caixas / Fardos fechados", label: "Caixas / Fardos", descricao: "Comércio", icone: null, ordem: 40, ativo: true },

  // 3. Local de coleta
  { id: "default-local-1", grupo: "local_coleta", codigo: "Na calçada / frente de casa", label: "Na calçada / frente de casa", descricao: "Acesso livre", icone: null, ordem: 10, ativo: true },
  { id: "default-local-2", grupo: "local_coleta", codigo: "No portão / garagem", label: "No portão / garagem", descricao: "Chamar no portão", icone: null, ordem: 20, ativo: true },
  { id: "default-local-3", grupo: "local_coleta", codigo: "Portaria / condomínio", label: "Portaria / condomínio", descricao: "Identificado", icone: null, ordem: 30, ativo: true },
  { id: "default-local-4", grupo: "local_coleta", codigo: "Comércio / estabelecimento", label: "Comércio / estabelecimento", descricao: "Ponto comercial", icone: null, ordem: 40, ativo: true },
  { id: "default-local-5", grupo: "local_coleta", codigo: "Quiosque / ponto de praia", label: "Quiosque / ponto de praia", descricao: "Orla marítima", icone: null, ordem: 50, ativo: true },
  { id: "default-local-6", grupo: "local_coleta", codigo: "Outro local", label: "Outro local", descricao: "Informe abaixo", icone: null, ordem: 60, ativo: true },

  // 4. Tipos de embalagem
  { id: "default-emb-1", grupo: "embalagem", codigo: "preset_saco_verde", label: "Saco Verde", descricao: "Saco reciclável verde", icone: "🟢", ordem: 10, ativo: true },
  { id: "default-emb-2", grupo: "embalagem", codigo: "preset_caixa_papelao", label: "Caixa Papelão", descricao: "Caixa de papelão fechada ou aberta", icone: "📦", ordem: 20, ativo: true },
  { id: "default-emb-3", grupo: "embalagem", codigo: "preset_caixote_plastico", label: "Caixote Plástico", descricao: "Caixa ou caixote plástico", icone: "🗑️", ordem: 30, ativo: true },
  { id: "default-emb-4", grupo: "embalagem", codigo: "preset_sacola_comum", label: "Sacola Comum", descricao: "Sacola de supermercado ou saco comum", icone: "🛍️", ordem: 40, ativo: true },
];

export function groupCocoOptions(items: CocoOptionItem[]): CocoOptionsByGroup {
  const sorted = [...items].sort((a, b) => {
    if (a.ordem !== b.ordem) return a.ordem - b.ordem;
    return a.label.localeCompare(b.label, "pt-BR");
  });

  const grouped: CocoOptionsByGroup = {
    material: [],
    quantidade: [],
    local_coleta: [],
    embalagem: [],
  };

  for (const item of sorted) {
    if (grouped[item.grupo]) {
      grouped[item.grupo].push(item);
    }
  }
  return grouped;
}

export const DEFAULT_COCO_OPTIONS_BY_GROUP: CocoOptionsByGroup = groupCocoOptions(
  DEFAULT_COCO_OPTIONS_LIST,
);

/**
 * Gera um `codigo` slugificado limpo e único dentro do grupo.
 */
export function slugifyCocoOptionCode(
  grupo: CocoOptionGroup,
  label: string,
  existingCodes: string[] = [],
): string {
  const baseSlug = String(label || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);

  const rawCode =
    grupo === "embalagem" && baseSlug && !baseSlug.startsWith("preset_")
      ? `preset_${baseSlug}`
      : baseSlug || `${grupo}_item`;

  const normalizedExisting = new Set(existingCodes.map((c) => c.trim().toLowerCase()));
  if (!normalizedExisting.has(rawCode.toLowerCase())) {
    return rawCode;
  }

  let idx = 2;
  while (normalizedExisting.has(`${rawCode}_${idx}`.toLowerCase())) {
    idx += 1;
  }
  return `${rawCode}_${idx}`;
}

/**
 * Resolve o rótulo legível de um código ou texto salvo em `coco_pontos`,
 * consultando primeiro o catálogo dinâmico e depois os defaults locais.
 */
export function resolveCocoOptionLabel(
  grupo: CocoOptionGroup,
  codigoOuTexto: string | null | undefined,
  catalog?: CocoOptionItem[],
): string {
  const raw = String(codigoOuTexto || "").trim();
  if (!raw) return "";

  const lower = raw.toLowerCase();
  const pool = catalog && catalog.length > 0 ? catalog : DEFAULT_COCO_OPTIONS_LIST;
  const fromCatalog = pool.find(
    (item) =>
      item.grupo === grupo &&
      (item.codigo.toLowerCase() === lower || item.label.toLowerCase() === lower),
  );
  if (fromCatalog) return fromCatalog.label;

  const fromDefaults = DEFAULT_COCO_OPTIONS_LIST.find(
    (item) =>
      item.grupo === grupo &&
      (item.codigo.toLowerCase() === lower || item.label.toLowerCase() === lower),
  );
  if (fromDefaults) return fromDefaults.label;

  if (grupo === "material") {
    const legacy = MATERIAIS_COCO.find(
      (m) => m.id.toLowerCase() === lower || m.aliases?.includes(lower),
    );
    if (legacy) return legacy.nome;
  }

  return raw;
}

export function resolveCocoMaterialVisual(
  codigo: string | null | undefined,
  catalog?: CocoOptionItem[],
): { codigo: string; label: string; emoji: string; cor: string } {
  const raw = String(codigo || "").trim();
  const lower = raw.toLowerCase();
  const pool = catalog && catalog.length > 0 ? catalog : DEFAULT_COCO_OPTIONS_LIST;
  const found = pool.find(
    (item) =>
      item.grupo === "material" &&
      (item.codigo.toLowerCase() === lower || item.label.toLowerCase() === lower),
  );
  const legacy = MATERIAIS_COCO.find(
    (m) =>
      m.id.toLowerCase() === lower ||
      m.aliases?.includes(lower) ||
      (found && m.id.toLowerCase() === found.codigo.toLowerCase()),
  );

  return {
    codigo: found?.codigo || legacy?.id || raw || "misto",
    label: found?.label || legacy?.nome || raw || "Misto / Recicláveis",
    emoji: found?.icone || legacy?.emoji || "♻️",
    cor: legacy?.cor || "#0DB87E",
  };
}

export function formatCocoMaterialsWithCatalog(
  raw: string | null | undefined,
  catalog?: CocoOptionItem[],
): string {
  const parts = String(raw || "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return "Misto";
  return parts
    .map((part) => {
      const label = resolveCocoOptionLabel("material", part, catalog);
      return label.split("/")[0].trim() || label;
    })
    .join(", ");
}

export function formatCocoEmbalagensWithCatalog(
  raw: string | null | undefined,
  catalog?: CocoOptionItem[],
): string {
  const parts = String(raw || "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return "";
  return parts
    .map((part) => {
      const pool = catalog && catalog.length > 0 ? catalog : DEFAULT_COCO_OPTIONS_LIST;
      const found = pool.find(
        (item) => item.grupo === "embalagem" && item.codigo.toLowerCase() === part.toLowerCase(),
      );
      if (found) {
        return found.icone ? `${found.icone} ${found.label}` : found.label;
      }
      return resolveCocoOptionLabel("embalagem", part, catalog);
    })
    .join(", ");
}

export async function fetchCocoOptionsCatalog(options?: {
  includeInactive?: boolean;
}): Promise<{ items: CocoOptionItem[]; fromDatabase: boolean }> {
  try {
    if (typeof (supabase as any)?.from !== "function") {
      return { items: DEFAULT_COCO_OPTIONS_LIST, fromDatabase: false };
    }

    let query = (supabase as any)
      .from("coco_opcoes_coleta")
      .select("id, grupo, codigo, label, descricao, icone, ordem, ativo, created_at, updated_at")
      .order("ordem", { ascending: true })
      .order("label", { ascending: true });

    if (!options?.includeInactive) {
      query = query.eq("ativo", true);
    }

    const { data, error } = await query;
    if (error || !Array.isArray(data)) {
      return { items: DEFAULT_COCO_OPTIONS_LIST, fromDatabase: false };
    }

    return { items: data as CocoOptionItem[], fromDatabase: true };
  } catch {
    return { items: DEFAULT_COCO_OPTIONS_LIST, fromDatabase: false };
  }
}
