import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SUPERADMIN_EMAILS = new Set([
  "fepasantander@gmail.com",
  "admin@ubt.com.br",
]);

const ALLOWED_ORIGIN_HOSTS = new Set([
  "ubtservicos.vercel.app",
  "ubtservicos.com.br",
  "www.ubtservicos.com.br",
  "app.ubtservicos.com.br",
  "ubt-homologacao.vercel.app",
  "localhost",
  "127.0.0.1",
]);

const MAX_FAILED_ATTEMPTS = 5;
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 horas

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

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function generateSecureRawToken(): string {
  const randomBytes = new Uint8Array(32);
  crypto.getRandomValues(randomBytes);
  return Array.from(randomBytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function resolveSafeOrigin(rawOrigin: unknown, supabaseUrl: string): string {
  const defaultOrigin = supabaseUrl.includes("xqujubbqcfqxkfczbidq")
    ? "https://ubt-homologacao.vercel.app"
    : "https://ubtservicos.vercel.app";

  if (typeof rawOrigin !== "string" || !rawOrigin.trim()) {
    return defaultOrigin;
  }

  try {
    const parsed = new URL(rawOrigin.trim());
    const host = parsed.hostname.toLowerCase();
    const isLocal = host === "localhost" || host === "127.0.0.1";
    const allowedProtocol = isLocal
      ? parsed.protocol === "http:" || parsed.protocol === "https:"
      : parsed.protocol === "https:";

    if (allowedProtocol && ALLOWED_ORIGIN_HOSTS.has(host)) {
      return `${parsed.protocol}//${parsed.host}`;
    }
  } catch {
    // Fallback seguro abaixo
  }

  return defaultOrigin;
}

function isValidUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.trim())
  );
}

async function isCallerAdmin(
  supabaseAdmin: ReturnType<typeof createClient>,
  supabaseUrl: string,
  anonKey: string,
  jwt: string,
  callerId: string,
  callerEmail: string | undefined,
): Promise<boolean> {
  const normalizedEmail = (callerEmail || "").trim().toLowerCase();
  if (SUPERADMIN_EMAILS.has(normalizedEmail)) {
    return true;
  }

  const [{ data: usuarioRow }, { data: profileRow }] = await Promise.all([
    supabaseAdmin
      .from("usuarios")
      .select("role, tipo_conta")
      .eq("id", callerId)
      .maybeSingle(),
    supabaseAdmin
      .from("profiles")
      .select("role")
      .eq("id", callerId)
      .maybeSingle(),
  ]);

  const allowedRoles = new Set(["super_admin", "superadmin", "admin"]);
  if (
    allowedRoles.has(String(usuarioRow?.role || "").toLowerCase()) ||
    String(usuarioRow?.tipo_conta || "").toLowerCase() === "admin" ||
    allowedRoles.has(String(profileRow?.role || "").toLowerCase())
  ) {
    return true;
  }

  if (anonKey) {
    try {
      const userClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: `Bearer ${jwt}` } },
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const { data: rpcIsAdmin } = await userClient.rpc("is_admin");
      if (rpcIsAdmin === true) return true;
    } catch {
      // ignore fallback error
    }
  }

  return false;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Método não permitido." }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ ok: false, error: "Configuração do servidor ausente." }, 500);
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return jsonResponse({ ok: false, error: "Payload inválido." }, 400);
    }

    const action = String((body as Record<string, unknown>).action || "").trim().toLowerCase();

    // =========================================================================
    // ACTION: CREATE (restrito exclusivamente a Admin autenticado)
    // =========================================================================
    if (action === "create") {
      const authHeader = req.headers.get("Authorization") || "";
      if (!authHeader.toLowerCase().startsWith("bearer ")) {
        return jsonResponse({ ok: false, error: "Autenticação obrigatória." }, 401);
      }

      const jwt = authHeader.slice(7).trim();
      const { data: callerData, error: callerErr } = await supabaseAdmin.auth.getUser(jwt);
      if (callerErr || !callerData?.user) {
        return jsonResponse({ ok: false, error: "Sessão inválida ou expirada." }, 401);
      }

      const caller = callerData.user;
      const authorized = await isCallerAdmin(
        supabaseAdmin,
        supabaseUrl,
        anonKey,
        jwt,
        caller.id,
        caller.email,
      );
      if (!authorized) {
        return jsonResponse({ ok: false, error: "Acesso restrito à administração." }, 403);
      }

      const targetUserId = (body as Record<string, unknown>).user_id;
      if (!isValidUuid(targetUserId)) {
        return jsonResponse({ ok: false, error: "Identificador do usuário inválido." }, 400);
      }

      const cleanTargetId = targetUserId.trim();
      const { data: targetUser, error: targetErr } =
        await supabaseAdmin.auth.admin.getUserById(cleanTargetId);
      if (targetErr || !targetUser?.user) {
        return jsonResponse({ ok: false, error: "Usuário não encontrado no sistema de autenticação." }, 404);
      }

      const nowIso = new Date().toISOString();
      const expiresAt = new Date(Date.now() + TOKEN_TTL_MS).toISOString();
      const rawToken = generateSecureRawToken();
      const tokenHash = await sha256Hex(rawToken);

      // Invalida tokens anteriores ainda nao usados do mesmo usuario
      await supabaseAdmin
        .from("password_reset_tokens")
        .update({ used_at: nowIso })
        .eq("user_id", cleanTargetId)
        .is("used_at", null);

      const { error: insertErr } = await supabaseAdmin
        .from("password_reset_tokens")
        .insert({
          user_id: cleanTargetId,
          token_hash: tokenHash,
          created_by: caller.id,
          expires_at: expiresAt,
          failed_attempts: 0,
        });

      if (insertErr) {
        return jsonResponse(
          { ok: false, error: "Não foi possível gerar o token de redefinição." },
          500,
        );
      }

      const safeOrigin = resolveSafeOrigin((body as Record<string, unknown>).origin, supabaseUrl);
      const resetUrl = `${safeOrigin}/redefinir-senha?token=${rawToken}`;

      return jsonResponse({
        ok: true,
        reset_url: resetUrl,
        expires_at: expiresAt,
      });
    }

    // =========================================================================
    // ACTION: VALIDATE (publica — ZERO PII no retorno)
    // =========================================================================
    if (action === "validate") {
      const rawToken = String((body as Record<string, unknown>).token || "").trim();
      if (rawToken.length < 32 || rawToken.length > 256) {
        return jsonResponse({ valid: false, reason: "invalid" }, 200);
      }

      const tokenHash = await sha256Hex(rawToken);
      const { data: tokenRow, error: tokenErr } = await supabaseAdmin
        .from("password_reset_tokens")
        .select("expires_at, used_at, failed_attempts")
        .eq("token_hash", tokenHash)
        .maybeSingle();

      if (tokenErr || !tokenRow) {
        return jsonResponse({ valid: false, reason: "invalid" }, 200);
      }
      if (tokenRow.used_at) {
        return jsonResponse({ valid: false, reason: "used" }, 200);
      }
      if (Number(tokenRow.failed_attempts || 0) >= MAX_FAILED_ATTEMPTS) {
        return jsonResponse({ valid: false, reason: "locked" }, 200);
      }
      if (new Date(tokenRow.expires_at).getTime() <= Date.now()) {
        return jsonResponse({ valid: false, reason: "expired" }, 200);
      }

      return jsonResponse({
        valid: true,
        expires_at: tokenRow.expires_at,
      });
    }

    // =========================================================================
    // ACTION: CONFIRM (publica — validacao estrita de e-mail cadastrado)
    // =========================================================================
    if (action === "confirm") {
      const rawToken = String((body as Record<string, unknown>).token || "").trim();
      const submittedEmail = String((body as Record<string, unknown>).email || "").trim().toLowerCase();
      const password = String((body as Record<string, unknown>).password || "");
      const confirmPassword = String((body as Record<string, unknown>).confirm_password || "");

      if (rawToken.length < 32 || rawToken.length > 256) {
        return jsonResponse(
          { ok: false, reason: "invalid", error: "Link de redefinição inválido." },
          400,
        );
      }
      if (!submittedEmail || !submittedEmail.includes("@")) {
        return jsonResponse(
          { ok: false, reason: "invalid_email", error: "Informe o e-mail cadastrado na conta." },
          400,
        );
      }
      if (password.length < 6) {
        return jsonResponse(
          { ok: false, reason: "weak_password", error: "A nova senha deve ter pelo menos 6 caracteres." },
          400,
        );
      }
      if (password !== confirmPassword) {
        return jsonResponse(
          { ok: false, reason: "password_mismatch", error: "As senhas informadas não coincidem." },
          400,
        );
      }

      const tokenHash = await sha256Hex(rawToken);
      const { data: tokenRow, error: tokenErr } = await supabaseAdmin
        .from("password_reset_tokens")
        .select("id, user_id, expires_at, used_at, failed_attempts")
        .eq("token_hash", tokenHash)
        .maybeSingle();

      if (tokenErr || !tokenRow) {
        return jsonResponse(
          { ok: false, reason: "invalid", error: "Link de redefinição inválido." },
          400,
        );
      }
      if (tokenRow.used_at) {
        return jsonResponse(
          { ok: false, reason: "used", error: "Este link já foi utilizado." },
          400,
        );
      }
      if (Number(tokenRow.failed_attempts || 0) >= MAX_FAILED_ATTEMPTS) {
        return jsonResponse(
          {
            ok: false,
            reason: "locked",
            error: "Este link foi bloqueado por excesso de tentativas incorretas. Solicite um novo link ao suporte UBT.",
          },
          429,
        );
      }
      if (new Date(tokenRow.expires_at).getTime() <= Date.now()) {
        return jsonResponse(
          { ok: false, reason: "expired", error: "Este link expirou. Solicite um novo link ao suporte UBT." },
          400,
        );
      }

      // Obter e-mail cadastrado oficial do dono do token
      const { data: authUserData } = await supabaseAdmin.auth.admin.getUserById(tokenRow.user_id);
      let registeredEmail = String(authUserData?.user?.email || "").trim().toLowerCase();

      if (!registeredEmail) {
        const { data: usuarioRow } = await supabaseAdmin
          .from("usuarios")
          .select("email")
          .eq("id", tokenRow.user_id)
          .maybeSingle();
        registeredEmail = String(usuarioRow?.email || "").trim().toLowerCase();
      }

      if (!registeredEmail || submittedEmail !== registeredEmail) {
        const nextAttempts = Number(tokenRow.failed_attempts || 0) + 1;
        await supabaseAdmin
          .from("password_reset_tokens")
          .update({ failed_attempts: nextAttempts })
          .eq("id", tokenRow.id);

        return jsonResponse(
          {
            ok: false,
            reason: nextAttempts >= MAX_FAILED_ATTEMPTS ? "locked" : "email_mismatch",
            locked: nextAttempts >= MAX_FAILED_ATTEMPTS,
            remaining_attempts: Math.max(0, MAX_FAILED_ATTEMPTS - nextAttempts),
            error: "O e-mail informado não confere com o e-mail cadastrado nesta conta.",
          },
          400,
        );
      }

      // E-mail validado -> atualizar senha e invalidar token (uso unico)
      const { error: updateAuthErr } = await supabaseAdmin.auth.admin.updateUserById(
        tokenRow.user_id,
        { password },
      );

      if (updateAuthErr) {
        return jsonResponse(
          {
            ok: false,
            reason: "update_failed",
            error: updateAuthErr.message || "Não foi possível atualizar a senha. Tente novamente.",
          },
          400,
        );
      }

      await supabaseAdmin
        .from("password_reset_tokens")
        .update({ used_at: new Date().toISOString() })
        .eq("id", tokenRow.id);

      return jsonResponse({ ok: true });
    }

    return jsonResponse({ ok: false, error: "Ação inválida." }, 400);
  } catch (err) {
    console.error("[password-reset-link] erro inesperado:", err);
    return jsonResponse({ ok: false, error: "Erro interno ao processar redefinição de senha." }, 500);
  }
});
