import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type MenuVertical = "pizzas" | "adegas" | "ambulantes";
type ExtractedItemKind = "sabor" | "borda" | "bebida" | "outro" | "produto";

interface IncomingImage {
  mimeType: string;
  data: string;
}

interface SanitizedOcrItem {
  nome: string;
  tipo_item: ExtractedItemKind;
  categoria: string;
  descricao: string;
  volume: string;
  preco_unico: number | null;
  preco_broto: number | null;
  preco_media: number | null;
  preco_grande: number | null;
  preco_familia: number | null;
  confianca: number;
}

const ALLOWED_VERTICALS = new Set<MenuVertical>(["pizzas", "adegas", "ambulantes"]);
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);
const MAX_IMAGES = 5;
const MAX_BASE64_CHARS_PER_IMAGE = 6_000_000; // ~4.5 MB binary

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function parseOptionalPrice(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  if (typeof val === "number") {
    if (!Number.isFinite(val) || val < 0 || val > 50_000) return null;
    return Math.round((val + Number.EPSILON) * 100) / 100;
  }
  const str = String(val)
    .replace(/R\$/gi, "")
    .replace(/\s+/g, "")
    .trim();
  if (!str) return null;
  const normalized =
    str.includes(",") && str.includes(".")
      ? str.replace(/\./g, "").replace(",", ".")
      : str.includes(",")
        ? str.replace(",", ".")
        : str;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 50_000) return null;
  return Math.round((parsed + Number.EPSILON) * 100) / 100;
}

function sanitizeKind(raw: unknown, vertical: MenuVertical): ExtractedItemKind {
  const clean = String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  if (vertical === "pizzas") {
    if (clean.includes("borda")) return "borda";
    if (clean.includes("bebida") || clean.includes("vinho") || clean.includes("cerveja") || clean.includes("refri")) {
      return "bebida";
    }
    if (clean.includes("outro") || clean.includes("sobremesa") || clean.includes("adicional")) {
      return "outro";
    }
    return "sabor";
  }
  if (clean.includes("bebida")) return "bebida";
  if (clean.includes("outro")) return "outro";
  return "produto";
}

function sanitizeExtractedItems(rawItems: unknown, vertical: MenuVertical): SanitizedOcrItem[] {
  if (!Array.isArray(rawItems)) return [];
  const out: SanitizedOcrItem[] = [];
  for (const entry of rawItems) {
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    const nome = String(obj.nome || obj.name || "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (nome.length < 2) continue;

    const rawConf = Number(obj.confianca ?? obj.confidence ?? 0.85);
    const confianca = Number.isFinite(rawConf)
      ? Math.max(0.1, Math.min(1, Math.round(rawConf * 100) / 100))
      : 0.85;

    out.push({
      nome,
      tipo_item: sanitizeKind(obj.tipo_item ?? obj.tipo, vertical),
      categoria: String(obj.categoria || obj.category || "").replace(/\s+/g, " ").trim().slice(0, 60),
      descricao: String(obj.descricao || obj.description || "").replace(/\s+/g, " ").trim().slice(0, 280),
      volume: String(obj.volume || "").replace(/\s+/g, " ").trim().slice(0, 30),
      preco_unico: parseOptionalPrice(obj.preco_unico ?? obj.preco ?? obj.price),
      preco_broto: parseOptionalPrice(obj.preco_broto),
      preco_media: parseOptionalPrice(obj.preco_media),
      preco_grande: parseOptionalPrice(obj.preco_grande),
      preco_familia: parseOptionalPrice(obj.preco_familia),
      confianca,
    });

    if (out.length >= 250) break;
  }
  return out;
}

function extractJsonObjectFromText(rawText: string): Record<string, unknown> {
  const trimmed = String(rawText || "").trim();
  const withoutFences = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    return JSON.parse(withoutFences);
  } catch {
    const start = withoutFences.indexOf("{");
    const end = withoutFences.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(withoutFences.slice(start, end + 1));
    }
    throw new Error("A resposta da IA não continha um JSON estruturado válido.");
  }
}

function buildBrazilianMenuPrompt(vertical: MenuVertical): string {
  const verticalGuidance =
    vertical === "pizzas"
      ? `Vertical: PIZZARIA brasileira.
- Identifique sabores de pizza (tipo_item: "sabor"), bordas recheadas (tipo_item: "borda"), bebidas/cervejas/refrigerantes/sucos/vinhos (tipo_item: "bebida") e outros itens/doces/sobremesas/descartáveis (tipo_item: "outro").
- Para sabores com múltiplos tamanhos na mesma linha (ex.: Broto/P, Média/M, Grande/G, Família/GG/Gigante), preencha preco_broto, preco_media, preco_grande e preco_familia numericamente em reais (use null quando não aparecer).
- Se a pizza tiver apenas 1 preço na linha, coloque em preco_grande (e preco_unico = null).
- Para bordas, bebidas e outros, coloque o preço em preco_unico (e volumes como "350ml", "600ml", "2L" em volume).
- Categorias sugeridas: "Tradicionais", "Especiais", "Vegetarianas", "Doces", "Bordas", "Bebidas", "Outros".`
      : vertical === "adegas"
        ? `Vertical: ADEGA / DISTRIBUIDORA DE BEBIDAS brasileira.
- Extraia todos os produtos visíveis: cervejas, destilados, vinhos, refrigerantes, energéticos, águas, gelos, carvão, petiscos, tabacaria e combos.
- Coloque tipo_item: "produto", volume exato quando visível (ex.: "350ml", "600ml", "1L", "2L", "Long Neck 330ml") e preço em preco_unico.
- Mantenha marca e volume no nome quando fizer parte do produto (ex.: "Heineken 600ml", "Red Bull 250ml").
- Categorias sugeridas: "Cervejas", "Destilados", "Vinhos", "Não Alcoólicos", "Combos", "Conveniência", "Tabacaria".`
        : `Vertical: AMBULANTE / BARRACA DE PRAIA brasileira (Ubatuba).
- Extraia todos os itens legíveis: porções, lanches, pastéis, milho, açaí, água de coco, bebidas, caipirinhas, sorvetes, aluguel de cadeira/guarda-sol, etc.
- Coloque tipo_item: "produto" (ou "bebida" para bebidas), descrição curta em descricao, volume em volume quando existir e preço em preco_unico.
- Categorias sugeridas: "Bebidas", "Porções", "Lanches", "Açaí", "Água de Coco", "Drinks", "Aluguel & Praia", "Outros".`;

  return `Você é um especialista em OCR e estruturação de cardápios brasileiros.
Analise todas as fotos enviadas e extraia TODOS os itens legíveis em português brasileiro (corrigindo pequenos erros óbvios de OCR sem inventar itens inexistentes).

${verticalGuidance}

Responda EXCLUSIVAMENTE com um JSON válido no formato exato abaixo (sem markdown, sem comentários):
{
  "items": [
    {
      "nome": "Nome limpo do item",
      "tipo_item": "sabor | borda | bebida | outro | produto",
      "categoria": "Categoria do item",
      "descricao": "Ingredientes ou observação curta (ou string vazia)",
      "volume": "Ex: 600ml, 2L, 350ml (ou string vazia)",
      "preco_unico": 0.00,
      "preco_broto": null,
      "preco_media": null,
      "preco_grande": null,
      "preco_familia": null,
      "confianca": 0.94
    }
  ]
}

Regras estritas:
- Nunca invente preços: use null se o preço não estiver legível na foto.
- Todos os preços devem ser números decimais (ex.: 54.9, nunca string com "R$").
- Evite duplicar o mesmo item se aparecer repetido em fotos sobrepostas.
- Se nada for legível, retorne {"items": []}.`;
}

async function callGeminiVision(
  apiKey: string,
  prompt: string,
  images: IncomingImage[],
): Promise<{ items: SanitizedOcrItem[]; provider: string; model: string }> {
  const models = ["gemini-2.5-flash", "gemini-2.0-flash"];
  let lastError = "Falha desconhecida ao consultar Gemini Vision.";

  for (const model of models) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const parts: Array<Record<string, unknown>> = [{ text: prompt }];
    for (const img of images) {
      parts.push({
        inline_data: {
          mime_type: img.mimeType === "image/jpg" ? "image/jpeg" : img.mimeType,
          data: img.data,
        },
      });
    }

    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: "application/json",
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      lastError = `Gemini (${model}) HTTP ${res.status}: ${errText.slice(0, 220)}`;
      if (res.status === 404 || res.status === 400) continue;
      throw new Error(lastError);
    }

    const data = await res.json();
    const rawText =
      data?.candidates?.[0]?.content?.parts
        ?.map((p: { text?: string }) => p?.text || "")
        .join("\n") || "";
    const parsed = extractJsonObjectFromText(rawText);
    return {
      items: Array.isArray(parsed?.items) ? (parsed.items as SanitizedOcrItem[]) : [],
      provider: "gemini",
      model,
    };
  }

  throw new Error(lastError);
}

async function callOpenAiVision(
  apiKey: string,
  prompt: string,
  images: IncomingImage[],
): Promise<{ items: SanitizedOcrItem[]; provider: string; model: string }> {
  const content: Array<Record<string, unknown>> = [{ type: "text", text: prompt }];
  for (const img of images) {
    const mime = img.mimeType === "image/jpg" ? "image/jpeg" : img.mimeType;
    content.push({
      type: "image_url",
      image_url: {
        url: `data:${mime};base64,${img.data}`,
        detail: "high",
      },
    });
  }

  const model = "gpt-4o-mini";
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      response_format: { type: "json_object" },
      messages: [{ role: "user", content }],
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`OpenAI (${model}) HTTP ${res.status}: ${errText.slice(0, 220)}`);
  }

  const data = await res.json();
  const rawText = data?.choices?.[0]?.message?.content || "";
  const parsed = extractJsonObjectFromText(rawText);
  return {
    items: Array.isArray(parsed?.items) ? (parsed.items as SanitizedOcrItem[]) : [],
    provider: "openai",
    model,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error_code: "METHOD_NOT_ALLOWED", error: "Método não suportado." }, 405);
  }

  // 1. Autenticação obrigatória via JWT (fail-closed contra chamadas anônimas)
  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) {
    return jsonResponse(
      { error_code: "UNAUTHORIZED", error: "Autenticação obrigatória para importar cardápio." },
      401,
    );
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
  if (!supabaseUrl || !supabaseAnonKey) {
    return jsonResponse(
      { error_code: "SERVER_MISCONFIGURED", error: "Configuração Supabase incompleta." },
      500,
    );
  }

  const authClient = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userErr } = await authClient.auth.getUser(token);
  if (userErr || !userData?.user?.id) {
    return jsonResponse(
      { error_code: "UNAUTHORIZED", error: "Sessão inválida ou expirada. Faça login novamente." },
      401,
    );
  }

  // 2. Validação do payload
  let body: { vertical?: string; images?: IncomingImage[] };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error_code: "INVALID_JSON", error: "Corpo JSON inválido." }, 400);
  }

  const vertical = String(body?.vertical || "").toLowerCase().trim() as MenuVertical;
  if (!ALLOWED_VERTICALS.has(vertical)) {
    return jsonResponse(
      { error_code: "INVALID_VERTICAL", error: "Vertical inválida. Use pizzas, adegas ou ambulantes." },
      400,
    );
  }

  const rawImages = Array.isArray(body?.images) ? body.images : [];
  if (rawImages.length === 0 || rawImages.length > MAX_IMAGES) {
    return jsonResponse(
      { error_code: "INVALID_IMAGES", error: `Envie entre 1 e ${MAX_IMAGES} fotos do cardápio.` },
      400,
    );
  }

  const validatedImages: IncomingImage[] = [];
  for (const img of rawImages) {
    const mimeType = String(img?.mimeType || "image/jpeg").toLowerCase().trim();
    const rawData = String(img?.data || "").replace(/^data:[^;]+;base64,/i, "").trim();
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      return jsonResponse(
        { error_code: "UNSUPPORTED_MIME", error: "Formato de imagem não suportado. Use JPG, PNG ou WebP." },
        400,
      );
    }
    if (!rawData || rawData.length > MAX_BASE64_CHARS_PER_IMAGE) {
      return jsonResponse(
        { error_code: "IMAGE_TOO_LARGE", error: "Imagem inválida ou acima do limite seguro de tamanho." },
        400,
      );
    }
    validatedImages.push({ mimeType, data: rawData });
  }

  // 3. Verificação das chaves de Visão IA (GEMINI_API_KEY preferencial; fallback OPENAI_API_KEY)
  const geminiKey = (Deno.env.get("GEMINI_API_KEY") || "").trim();
  const openaiKey = (Deno.env.get("OPENAI_API_KEY") || "").trim();

  if (!geminiKey && !openaiKey) {
    return jsonResponse(
      {
        error_code: "AI_VISION_KEY_MISSING",
        error:
          "Leitura automática por foto ainda não ativada neste ambiente. Cadastre o secret GEMINI_API_KEY (preferencial) ou OPENAI_API_KEY no Supabase, ou utilize a aba Planilha Excel / CSV.",
        missing_secrets: ["GEMINI_API_KEY", "OPENAI_API_KEY"],
      },
      503,
    );
  }

  // 4. Chamada Visão IA + sanitização estrita
  const prompt = buildBrazilianMenuPrompt(vertical);
  try {
    let rawResult: { items: SanitizedOcrItem[]; provider: string; model: string };
    if (geminiKey) {
      try {
        rawResult = await callGeminiVision(geminiKey, prompt, validatedImages);
      } catch (gemErr) {
        if (openaiKey) {
          rawResult = await callOpenAiVision(openaiKey, prompt, validatedImages);
        } else {
          throw gemErr;
        }
      }
    } else {
      rawResult = await callOpenAiVision(openaiKey, prompt, validatedImages);
    }

    const sanitized = sanitizeExtractedItems(rawResult.items, vertical);
    return jsonResponse({
      items: sanitized,
      provider: rawResult.provider,
      model: rawResult.model,
      count: sanitized.length,
    });
  } catch (err: any) {
    console.error("[menu-ocr-import] Vision OCR failed:", err?.message || err);
    return jsonResponse(
      {
        error_code: "OCR_PROCESSING_ERROR",
        error: "Não foi possível ler o cardápio nesta foto. Tente uma foto mais nítida ou use a importação por Excel/CSV.",
      },
      502,
    );
  }
});
