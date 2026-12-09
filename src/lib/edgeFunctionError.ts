/**
 * Extrai a mensagem estruturada real do corpo JSON devolvido por uma Supabase Edge Function
 * quando `supabase.functions.invoke(...)` retorna erro non-2xx (evitando o genérico
 * "Edge Function returned a non-2xx status code").
 */
export async function extractEdgeFunctionErrorMessage(
  error: any,
  data?: any,
  fallback = "Não foi possível concluir a operação.",
): Promise<string> {
  // 1. Corpo já parseado em `data`
  if (data && typeof data === "object") {
    const msg =
      (typeof data.message === "string" && data.message.trim()) ||
      (typeof data.error_description === "string" && data.error_description.trim()) ||
      (typeof data.error === "string" && data.error.trim());
    if (msg) return msg;
  }

  // 2. Response em `error.context` (FunctionsHttpError do @supabase/supabase-js)
  const ctx = error?.context;
  if (ctx) {
    try {
      if (typeof ctx.clone === "function") {
        const cloned = ctx.clone();
        const parsed = await cloned.json();
        const msg =
          (typeof parsed?.message === "string" && parsed.message.trim()) ||
          (typeof parsed?.error_description === "string" && parsed.error_description.trim()) ||
          (typeof parsed?.error === "string" && parsed.error.trim());
        if (msg) return msg;
      } else if (typeof ctx.json === "function") {
        const parsed = await ctx.json();
        const msg =
          (typeof parsed?.message === "string" && parsed.message.trim()) ||
          (typeof parsed?.error_description === "string" && parsed.error_description.trim()) ||
          (typeof parsed?.error === "string" && parsed.error.trim());
        if (msg) return msg;
      }
    } catch {
      try {
        if (typeof ctx.text === "function") {
          const text = (await ctx.text())?.trim();
          if (text) {
            try {
              const parsed = JSON.parse(text);
              const msg =
                (typeof parsed?.message === "string" && parsed.message.trim()) ||
                (typeof parsed?.error === "string" && parsed.error.trim());
              if (msg) return msg;
            } catch {
              if (text.length < 300) return text;
            }
          }
        }
      } catch {
        // Ignora erro ao ler stream já consumido
      }
    }
  }

  // 3. Fallback na própria propriedade error.message (evitando texto genérico se houver alternativa)
  const rawMsg = typeof error?.message === "string" ? error.message.trim() : "";
  if (rawMsg && !/^Edge Function returned a non-2xx status code$/i.test(rawMsg)) {
    return rawMsg;
  }

  return fallback;
}
