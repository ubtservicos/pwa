import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const HML_PROJECT_REF = "xqujubbqcfqxkfczbidq";
const PROD_PROJECT_REF = "bfqidoduceusbqlnrsol";
const FOUNDER_EMAIL = "fepasantander@gmail.com";
const SWITCH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 dias (renovado automaticamente a cada troca)

// Allowlist estrita e fechada das 15 personas oficiais de Homologação
const ALLOWED_HML_PERSONA_EMAILS = new Set<string>([
  "fepasantander@gmail.com",
  "hml.admin@ubt.com.br",
  "hml.cliente@ubt.com.br",
  "estabelecimento.pizzas@ubt.com.br",
  "estabelecimento.adegas@ubt.com.br",
  "entregador.pizzas@ubt.com.br",
  "diarista.teste@ubt.com.br",
  "hml.mototaxi@ubt.com.br",
  "hml.carro@ubt.com.br",
  "hml.ambulante@ubt.com.br",
  "hml.gestor.coco@ubt.com.br",
  "coco.coleta@ubt.com.br",
  "hml.arte.cultura@ubt.com.br",
  "hml.pj.sem.vinculo@ubt.com.br",
  "hml.marinheiro@ubt.com.br",
]);

function jsonResponse(payload: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToString(b64url: string): string {
  const padded = b64url.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (b64url.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

async function signHmacSha256(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return bytesToBase64Url(new Uint8Array(sig));
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function issueFounderSwitchToken(secret: string): Promise<string> {
  const payload = {
    founder_email: FOUNDER_EMAIL,
    env: HML_PROJECT_REF,
    exp: Math.floor(Date.now() / 1000) + SWITCH_TOKEN_TTL_SECONDS,
  };
  const payloadB64 = bytesToBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = await signHmacSha256(secret, payloadB64);
  return `${payloadB64}.${signature}`;
}

async function verifyFounderSwitchToken(secret: string, token: string): Promise<boolean> {
  try {
    const parts = String(token || "").trim().split(".");
    if (parts.length !== 2) return false;
    const [payloadB64, providedSig] = parts;
    const expectedSig = await signHmacSha256(secret, payloadB64);
    if (!timingSafeEqual(providedSig, expectedSig)) return false;

    const parsed = JSON.parse(base64UrlToString(payloadB64));
    if (
      parsed?.founder_email !== FOUNDER_EMAIL ||
      parsed?.env !== HML_PROJECT_REF ||
      typeof parsed?.exp !== "number" ||
      parsed.exp <= Math.floor(Date.now() / 1000)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  // =========================================================================
  // 1ª VERIFICAÇÃO OBRIGATÓRIA (FAIL-CLOSED): AMBIENTE EXCLUSIVO HOMOLOGAÇÃO
  // =========================================================================
  const supabaseUrl = (Deno.env.get("SUPABASE_URL") || "").trim();
  if (
    !supabaseUrl.includes(HML_PROJECT_REF) ||
    supabaseUrl.includes(PROD_PROJECT_REF)
  ) {
    return jsonResponse({ ok: false, error: "forbidden_environment" }, 403);
  }

  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
  }

  try {
    const serviceRoleKey = (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim();
    if (!serviceRoleKey) {
      return jsonResponse({ ok: false, error: "server_misconfigured" }, 500);
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return jsonResponse({ ok: false, error: "invalid_payload" }, 400);
    }

    const targetEmail = String((body as Record<string, unknown>).target_email || "")
      .trim()
      .toLowerCase();
    const founderSwitchTokenInput = String(
      (body as Record<string, unknown>).founder_switch_token || "",
    ).trim();

    // =========================================================================
    // 2ª VERIFICAÇÃO: AUTENTICAÇÃO ESTRITA DO FUNDADOR (MODO A JWT OU MODO B HMAC)
    // =========================================================================
    let authorizedFounder = false;

    // Modo A: JWT ativo pertence a fepasantander@gmail.com
    const authHeader = req.headers.get("Authorization") || "";
    if (authHeader.toLowerCase().startsWith("bearer ")) {
      const jwt = authHeader.slice(7).trim();
      const { data: callerData } = await supabaseAdmin.auth.getUser(jwt);
      if (callerData?.user?.email?.trim().toLowerCase() === FOUNDER_EMAIL) {
        authorizedFounder = true;
      }
    }

    // Modo B: Founder já está trocado para uma das personas em HML e envia founder_switch_token HMAC válido
    if (!authorizedFounder && founderSwitchTokenInput) {
      authorizedFounder = await verifyFounderSwitchToken(serviceRoleKey, founderSwitchTokenInput);
    }

    if (!authorizedFounder) {
      return jsonResponse({ ok: false, error: "founder_only" }, 403);
    }

    // =========================================================================
    // 3ª VERIFICAÇÃO: ALLOWLIST FECHADA DAS 14 PERSONAS DE HOMOLOGAÇÃO
    // =========================================================================
    if (!targetEmail || !ALLOWED_HML_PERSONA_EMAILS.has(targetEmail)) {
      return jsonResponse({ ok: false, error: "target_not_allowed" }, 403);
    }

    // =========================================================================
    // 4ª ETAPA: GERAR MAGICLINK REAL (ZERO SENHA EXPOSTA NO FRONTEND)
    // =========================================================================
    const { data: linkData, error: linkErr } = await supabaseAdmin.auth.admin.generateLink({
      type: "magiclink",
      email: targetEmail,
    });

    const tokenHash = linkData?.properties?.hashed_token || "";
    if (linkErr || !tokenHash) {
      return jsonResponse(
        {
          ok: false,
          error: linkErr?.message || "magiclink_generation_failed",
        },
        400,
      );
    }

    const freshSwitchToken = await issueFounderSwitchToken(serviceRoleKey);

    return jsonResponse({
      ok: true,
      token_hash: tokenHash,
      target_email: targetEmail,
      founder_switch_token: freshSwitchToken,
    });
  } catch (err) {
    console.error("[hml-persona-switcher] erro inesperado:", err);
    return jsonResponse({ ok: false, error: "internal_error" }, 500);
  }
});
