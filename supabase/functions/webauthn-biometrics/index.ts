import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from "npm:@simplewebauthn/server@13";

const RP_NAME = "UBT Serviços";
const CHALLENGE_TTL_MS = 5 * 60 * 1000;

const ALLOWED_EXACT_HOSTS = new Set([
  "ubtservicos.vercel.app",
  "ubt-homologacao.vercel.app",
  "ubtservicos.com.br",
  "www.ubtservicos.com.br",
  "localhost",
  "127.0.0.1",
]);

function isAllowedOrigin(origin: string | null): { valid: boolean; origin: string; rpID: string } {
  if (!origin) return { valid: false, origin: "", rpID: "" };
  try {
    const parsed = new URL(origin);
    const hostname = parsed.hostname.toLowerCase();
    const isHttps = parsed.protocol === "https:";
    const isLocalHttp = parsed.protocol === "http:" && (hostname === "localhost" || hostname === "127.0.0.1");

    if (!isHttps && !isLocalHttp) {
      return { valid: false, origin: "", rpID: "" };
    }

    const isExact = ALLOWED_EXACT_HOSTS.has(hostname);
    const isVercelPreview =
      isHttps &&
      hostname.endsWith(".vercel.app") &&
      (hostname.includes("ubt") || hostname.includes("pwa"));

    if (!isExact && !isVercelPreview) {
      return { valid: false, origin: "", rpID: "" };
    }

    return { valid: true, origin: parsed.origin, rpID: hostname };
  } catch {
    return { valid: false, origin: "", rpID: "" };
  }
}

function buildCorsHeaders(origin: string | null) {
  return {
    "Access-Control-Allow-Origin": origin || "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function uint8ArrayToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToUint8Array(base64url: string): Uint8Array {
  const padded = base64url.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (base64url.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function extractChallengeFromClientData(clientDataJSON: string): string | null {
  try {
    const decoded = new TextDecoder().decode(base64UrlToUint8Array(clientDataJSON));
    const parsed = JSON.parse(decoded);
    return typeof parsed?.challenge === "string" ? parsed.challenge : null;
  } catch {
    return null;
  }
}

function jsonResponse(body: Record<string, unknown>, status: number, corsHeaders: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

serve(async (req: Request) => {
  const rawOrigin = req.headers.get("origin");
  const corsHeaders = buildCorsHeaders(rawOrigin);

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Método não permitido." }, 405, corsHeaders);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";

    if (!supabaseUrl || !serviceRoleKey || !anonKey) {
      return jsonResponse({ error: "Configuração do servidor incompleta." }, 500, corsHeaders);
    }

    const body = await req.json().catch(() => ({}));
    const action = typeof body?.action === "string" ? body.action : "";

    // Permite origin via header padrão ou body.origin (para smoke tests controlados)
    const originCheck = isAllowedOrigin(rawOrigin || (typeof body?.origin === "string" ? body.origin : null));
    if (!originCheck.valid) {
      return jsonResponse({ error: "Origem não autorizada para autenticação biométrica." }, 403, corsHeaders);
    }

    const { origin, rpID } = originCheck;
    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const getAuthenticatedUser = async () => {
      const authHeader = req.headers.get("authorization") || "";
      if (!authHeader.startsWith("Bearer ")) return null;
      const supabaseUserClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: authHeader } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data, error } = await supabaseUserClient.auth.getUser();
      if (error || !data?.user) return null;
      return data.user;
    };

    // 1. REGISTER-OPTIONS (requer JWT válido)
    if (action === "register-options") {
      const user = await getAuthenticatedUser();
      if (!user) {
        return jsonResponse({ error: "Sessão expirada. Faça login novamente para ativar a biometria." }, 401, corsHeaders);
      }

      const { data: existingCreds } = await supabaseAdmin
        .from("user_webauthn_credentials")
        .select("credential_id, transports")
        .eq("user_id", user.id);

      const excludeCredentials = (existingCreds || []).map((c: any) => ({
        id: c.credential_id,
        transports: Array.isArray(c.transports) ? c.transports : undefined,
      }));

      const displayName =
        (user.user_metadata?.nome as string) ||
        (user.user_metadata?.full_name as string) ||
        user.email ||
        "Usuário UBT";

      const options = await generateRegistrationOptions({
        rpName: RP_NAME,
        rpID,
        userID: new TextEncoder().encode(user.id),
        userName: user.email || user.id,
        userDisplayName: displayName,
        attestationType: "none",
        excludeCredentials,
        authenticatorSelection: {
          authenticatorAttachment: "platform",
          residentKey: "required",
          userVerification: "required",
        },
      });

      const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS).toISOString();
      const { error: challengeErr } = await supabaseAdmin.from("user_webauthn_challenges").insert({
        challenge: options.challenge,
        user_id: user.id,
        type: "register",
        expires_at: expiresAt,
      });

      if (challengeErr) {
        console.error("[webauthn] register-options challenge insert error:", challengeErr);
        return jsonResponse({ error: "Falha ao iniciar cadastro biométrico." }, 500, corsHeaders);
      }

      return jsonResponse({ ok: true, options }, 200, corsHeaders);
    }

    // 2. REGISTER-VERIFY (requer JWT válido)
    if (action === "register-verify") {
      const user = await getAuthenticatedUser();
      if (!user) {
        return jsonResponse({ error: "Sessão expirada. Faça login novamente para ativar a biometria." }, 401, corsHeaders);
      }

      const attestationResponse = body?.response;
      const deviceName =
        typeof body?.deviceName === "string" && body.deviceName.trim()
          ? body.deviceName.trim().slice(0, 80)
          : "Este aparelho";

      const clientChallenge = extractChallengeFromClientData(attestationResponse?.response?.clientDataJSON || "");
      if (!clientChallenge) {
        return jsonResponse({ error: "Desafio biométrico inválido." }, 400, corsHeaders);
      }

      const { data: challengeRow } = await supabaseAdmin
        .from("user_webauthn_challenges")
        .select("id, challenge, expires_at, used_at")
        .eq("challenge", clientChallenge)
        .eq("user_id", user.id)
        .eq("type", "register")
        .maybeSingle();

      if (!challengeRow || challengeRow.used_at || new Date(challengeRow.expires_at).getTime() <= Date.now()) {
        return jsonResponse({ error: "Desafio biométrico expirado. Tente novamente." }, 400, corsHeaders);
      }

      const verification = await verifyRegistrationResponse({
        response: attestationResponse,
        expectedChallenge: challengeRow.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        requireUserVerification: true,
      });

      if (!verification.verified || !verification.registrationInfo) {
        return jsonResponse({ error: "Não foi possível validar a biometria deste aparelho." }, 400, corsHeaders);
      }

      await supabaseAdmin
        .from("user_webauthn_challenges")
        .update({ used_at: new Date().toISOString() })
        .eq("id", challengeRow.id);

      const { credential } = verification.registrationInfo;
      const publicKeyB64 = uint8ArrayToBase64Url(credential.publicKey);
      const transports = Array.isArray(credential.transports)
        ? credential.transports
        : Array.isArray(attestationResponse?.response?.transports)
          ? attestationResponse.response.transports
          : ["internal"];

      const { data: saved, error: saveErr } = await supabaseAdmin
        .from("user_webauthn_credentials")
        .upsert(
          {
            user_id: user.id,
            credential_id: credential.id,
            public_key: publicKeyB64,
            counter: credential.counter || 0,
            transports,
            device_name: deviceName,
            last_used_at: new Date().toISOString(),
          },
          { onConflict: "credential_id" },
        )
        .select("id, credential_id, device_name, created_at, last_used_at")
        .single();

      if (saveErr) {
        console.error("[webauthn] register-verify save error:", saveErr);
        return jsonResponse({ error: "Erro ao salvar credencial biométrica." }, 500, corsHeaders);
      }

      return jsonResponse({ ok: true, credential: saved }, 200, corsHeaders);
    }

    // 3. LOGIN-OPTIONS (pública)
    if (action === "login-options") {
      const emailHint = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
      const credentialIdHint = typeof body?.credentialId === "string" ? body.credentialId.trim() : "";

      let allowCredentials: Array<{ id: string; transports?: any }> | undefined;

      if (credentialIdHint) {
        const { data: credRows } = await supabaseAdmin
          .from("user_webauthn_credentials")
          .select("credential_id, transports")
          .eq("credential_id", credentialIdHint);
        if (credRows && credRows.length > 0) {
          allowCredentials = credRows.map((c: any) => ({
            id: c.credential_id,
            transports: Array.isArray(c.transports) ? c.transports : undefined,
          }));
        }
      } else if (emailHint) {
        const { data: userRow } = await supabaseAdmin
          .from("usuarios")
          .select("id")
          .ilike("email", emailHint)
          .maybeSingle();

        if (userRow?.id) {
          const { data: credRows } = await supabaseAdmin
            .from("user_webauthn_credentials")
            .select("credential_id, transports")
            .eq("user_id", userRow.id);
          if (credRows && credRows.length > 0) {
            allowCredentials = credRows.map((c: any) => ({
              id: c.credential_id,
              transports: Array.isArray(c.transports) ? c.transports : undefined,
            }));
          }
        }
      }

      const options = await generateAuthenticationOptions({
        rpID,
        userVerification: "required",
        ...(allowCredentials ? { allowCredentials } : {}),
      });

      const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS).toISOString();
      const { error: challengeErr } = await supabaseAdmin.from("user_webauthn_challenges").insert({
        challenge: options.challenge,
        user_id: null,
        type: "login",
        expires_at: expiresAt,
      });

      if (challengeErr) {
        console.error("[webauthn] login-options challenge insert error:", challengeErr);
        return jsonResponse({ error: "Falha ao iniciar autenticação biométrica." }, 500, corsHeaders);
      }

      return jsonResponse({ ok: true, options }, 200, corsHeaders);
    }

    // 4. LOGIN-VERIFY (pública)
    if (action === "login-verify") {
      const authResponse = body?.response;
      const credentialId = typeof authResponse?.id === "string" ? authResponse.id : "";
      const clientChallenge = extractChallengeFromClientData(authResponse?.response?.clientDataJSON || "");

      if (!credentialId || !clientChallenge) {
        return jsonResponse({ error: "Resposta biométrica inválida." }, 400, corsHeaders);
      }

      const { data: challengeRow } = await supabaseAdmin
        .from("user_webauthn_challenges")
        .select("id, challenge, expires_at, used_at")
        .eq("challenge", clientChallenge)
        .eq("type", "login")
        .maybeSingle();

      if (!challengeRow || challengeRow.used_at || new Date(challengeRow.expires_at).getTime() <= Date.now()) {
        return jsonResponse({ error: "Desafio biométrico expirado. Tente novamente." }, 400, corsHeaders);
      }

      const { data: credRow } = await supabaseAdmin
        .from("user_webauthn_credentials")
        .select("id, user_id, credential_id, public_key, counter, transports")
        .eq("credential_id", credentialId)
        .maybeSingle();

      if (!credRow) {
        return jsonResponse(
          { error: "Nenhuma biometria vinculada a este aparelho ainda.", code: "NO_CREDENTIAL" },
          404,
          corsHeaders,
        );
      }

      const verification = await verifyAuthenticationResponse({
        response: authResponse,
        expectedChallenge: challengeRow.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        requireUserVerification: true,
        credential: {
          id: credRow.credential_id,
          publicKey: base64UrlToUint8Array(credRow.public_key),
          counter: Number(credRow.counter || 0),
          transports: Array.isArray(credRow.transports) ? credRow.transports : undefined,
        },
      });

      if (!verification.verified) {
        return jsonResponse({ error: "Assinatura biométrica inválida." }, 401, corsHeaders);
      }

      await supabaseAdmin
        .from("user_webauthn_challenges")
        .update({ used_at: new Date().toISOString() })
        .eq("id", challengeRow.id);

      await supabaseAdmin
        .from("user_webauthn_credentials")
        .update({
          counter: verification.authenticationInfo.newCounter,
          last_used_at: new Date().toISOString(),
        })
        .eq("id", credRow.id);

      // Verifica bloqueio administrativo ativo
      const { data: blockCheck } = await supabaseAdmin
        .from("usuarios")
        .select("is_blocked, blocked_until, blocked_reason")
        .eq("id", credRow.user_id)
        .maybeSingle();

      const isBlockActive =
        Boolean(blockCheck?.is_blocked) &&
        (!blockCheck?.blocked_until || new Date(blockCheck.blocked_until).getTime() > Date.now());

      if (isBlockActive) {
        const reasonSuffix = blockCheck?.blocked_reason ? ` Motivo: ${blockCheck.blocked_reason}` : "";
        return jsonResponse({ error: `Conta bloqueada.${reasonSuffix}`, code: "ACCOUNT_BLOCKED" }, 403, corsHeaders);
      }

      const { data: authUserRes, error: authUserErr } = await supabaseAdmin.auth.admin.getUserById(credRow.user_id);
      const email = authUserRes?.user?.email;
      if (authUserErr || !email) {
        return jsonResponse({ error: "Usuário não encontrado para esta biometria." }, 404, corsHeaders);
      }

      const { data: linkData, error: linkErr } = await supabaseAdmin.auth.admin.generateLink({
        type: "magiclink",
        email,
      });

      const hashedToken = linkData?.properties?.hashed_token;
      if (linkErr || !hashedToken) {
        console.error("[webauthn] generateLink error:", linkErr);
        return jsonResponse({ error: "Não foi possível emitir a sessão biométrica." }, 500, corsHeaders);
      }

      return jsonResponse({ ok: true, email, token_hash: hashedToken }, 200, corsHeaders);
    }

    return jsonResponse({ error: "Ação WebAuthn não reconhecida." }, 400, corsHeaders);
  } catch (err: any) {
    console.error("[webauthn-biometrics] unexpected error:", err);
    return jsonResponse(
      { error: err?.message || "Erro interno na autenticação biométrica." },
      500,
      corsHeaders,
    );
  }
});
