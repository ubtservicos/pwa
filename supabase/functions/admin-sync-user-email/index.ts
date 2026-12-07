import { serve } from "https://deno.land/std@0.208.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL")?.trim() ?? "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() ?? "";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SUPERADMIN_EMAILS = new Set([
  "ubt.servicos@gmail.com",
  "admin@ubt.app",
  "fepasantander@gmail.com",
]);
const ALLOWED_ADMIN_ROLES = new Set(["super_admin", "superadmin", "admin"]);

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") || "*";
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

function json(req: Request, status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), "Content-Type": "application/json" },
  });
}

serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(req) });
  }
  if (req.method !== "POST") {
    return json(req, 405, {
      success: false,
      error: "method_not_allowed",
      message: "Método não permitido.",
    });
  }

  if (!supabaseUrl || !serviceRoleKey) {
    return json(req, 500, {
      success: false,
      error: "server_configuration_error",
      message: "Configuração obrigatória do Supabase ausente.",
    });
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  try {
    // 1. Autenticar chamador via JWT
    const authorization = req.headers.get("authorization") || "";
    const jwt = authorization.replace(/^Bearer\s+/i, "").trim();
    if (!jwt) {
      return json(req, 401, {
        success: false,
        error: "missing_authorization",
        message: "Autenticação obrigatória.",
      });
    }

    const { data: callerAuth, error: callerErr } = await supabaseAdmin.auth.getUser(jwt);
    if (callerErr || !callerAuth?.user) {
      return json(req, 401, {
        success: false,
        error: "invalid_session",
        message: "Sessão expirada ou inválida.",
      });
    }

    const caller = callerAuth.user;
    const callerEmail = String(caller.email || "").trim().toLowerCase();

    // 2. Validar payload
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return json(req, 400, {
        success: false,
        error: "invalid_body",
        message: "Corpo da requisição inválido.",
      });
    }

    const targetUserId = String(body.target_user_id || "").trim();
    const normalizedEmail = String(body.new_email || "").trim().toLowerCase();
    const estabelecimentoId = body.estabelecimento_id
      ? String(body.estabelecimento_id).trim()
      : null;

    if (!UUID_RE.test(targetUserId)) {
      return json(req, 400, {
        success: false,
        error: "invalid_user_id",
        message: "ID da conta alvo inválido.",
      });
    }
    if (!EMAIL_RE.test(normalizedEmail)) {
      return json(req, 400, {
        success: false,
        error: "invalid_email",
        message: "Informe um endereço de e-mail válido.",
      });
    }
    if (estabelecimentoId && !UUID_RE.test(estabelecimentoId)) {
      return json(req, 400, {
        success: false,
        error: "invalid_establishment_id",
        message: "ID do estabelecimento inválido.",
      });
    }

    // 3. Verificar autorização estrita:
    //    - Super Admin / Admin / fepasantander@gmail.com -> permitido
    //    - Gestor (role = 'gestao', ativo = true) -> permitido EXCLUSIVAMENTE para o owner_user_id do seu próprio estabelecimento
    //    - Todos os demais -> 403 Forbidden
    const [{ data: callerUserRow }, { data: callerProfileRow }] = await Promise.all([
      supabaseAdmin.from("usuarios").select("role").eq("id", caller.id).maybeSingle(),
      supabaseAdmin.from("profiles").select("role").eq("id", caller.id).maybeSingle(),
    ]);

    const effectiveRole = String(
      callerUserRow?.role || callerProfileRow?.role || "",
    ).toLowerCase();
    const isSuperOrAdmin =
      SUPERADMIN_EMAILS.has(callerEmail) || ALLOWED_ADMIN_ROLES.has(effectiveRole);

    let isAuthorizedEstabGestor = false;
    if (!isSuperOrAdmin && estabelecimentoId) {
      const [{ data: membershipRow }, { data: estabRow }] = await Promise.all([
        supabaseAdmin
          .from("estabelecimento_memberships")
          .select("id, role, ativo")
          .eq("estabelecimento_id", estabelecimentoId)
          .eq("user_id", caller.id)
          .eq("ativo", true)
          .eq("role", "gestao")
          .maybeSingle(),
        supabaseAdmin
          .from("estabelecimentos")
          .select("id, owner_user_id")
          .eq("id", estabelecimentoId)
          .maybeSingle(),
      ]);

      if (membershipRow && estabRow && estabRow.owner_user_id === targetUserId) {
        isAuthorizedEstabGestor = true;
      }
    }

    if (!isSuperOrAdmin && !isAuthorizedEstabGestor) {
      return json(req, 403, {
        success: false,
        error: "forbidden",
        message:
          "Apenas Super Admin ou o Gestor do próprio estabelecimento podem alterar o e-mail de login.",
      });
    }

    // 4. Validar conta alvo e conflito de e-mail em outro user_id
    const { data: targetAuthData, error: targetLookupErr } =
      await supabaseAdmin.auth.admin.getUserById(targetUserId);
    if (targetLookupErr || !targetAuthData?.user) {
      return json(req, 404, {
        success: false,
        error: "user_not_found",
        message: "Conta de autenticação não localizada para este cadastro.",
      });
    }

    // Checa conflito rápido em profiles/usuarios pertencentes a OUTRO user_id
    const [{ data: conflictProfile }, { data: conflictUsuario }] = await Promise.all([
      supabaseAdmin
        .from("profiles")
        .select("id")
        .ilike("email", normalizedEmail)
        .neq("id", targetUserId)
        .limit(1)
        .maybeSingle(),
      supabaseAdmin
        .from("usuarios")
        .select("id")
        .ilike("email", normalizedEmail)
        .neq("id", targetUserId)
        .limit(1)
        .maybeSingle(),
    ]);

    if (conflictProfile?.id || conflictUsuario?.id) {
      return json(req, 409, {
        success: false,
        error: "email_already_in_use",
        message: "Este e-mail já está em uso por outra conta na plataforma.",
      });
    }

    // 5. Atualizar auth.users + email_confirmed_at + auth.identities via Admin API oficial
    const { data: updatedAuth, error: updateAuthErr } =
      await supabaseAdmin.auth.admin.updateUserById(targetUserId, {
        email: normalizedEmail,
        email_confirm: true,
      });

    if (updateAuthErr) {
      const msgLower = String(updateAuthErr.message || "").toLowerCase();
      const isConflict =
        msgLower.includes("already") ||
        msgLower.includes("registered") ||
        msgLower.includes("duplicate") ||
        msgLower.includes("exists") ||
        updateAuthErr.status === 422;
      return json(req, isConflict ? 409 : 400, {
        success: false,
        error: isConflict ? "email_already_in_use" : "auth_update_failed",
        message: isConflict
          ? "Este e-mail já está em uso por outra conta em auth.users."
          : updateAuthErr.message || "Falha ao atualizar o e-mail de autenticação.",
      });
    }

    // 6. Sincronizar tabelas públicas atomicamente na sequência
    const nowIso = new Date().toISOString();
    const syncedTables: string[] = ["auth.users"];

    const [profRes, usrRes, wlRes] = await Promise.all([
      supabaseAdmin
        .from("profiles")
        .update({ email: normalizedEmail, updated_at: nowIso })
        .eq("id", targetUserId),
      supabaseAdmin
        .from("usuarios")
        .update({ email: normalizedEmail, updated_at: nowIso })
        .eq("id", targetUserId),
      supabaseAdmin
        .from("waitlist")
        .update({ email: normalizedEmail })
        .eq("user_id", targetUserId),
    ]);

    if (!profRes.error) syncedTables.push("profiles");
    if (!usrRes.error) syncedTables.push("usuarios");
    if (!wlRes.error) syncedTables.push("waitlist");

    if (estabelecimentoId) {
      const { error: estErr } = await supabaseAdmin
        .from("estabelecimentos")
        .update({ email_comercial: normalizedEmail, updated_at: nowIso })
        .eq("id", estabelecimentoId);
      if (!estErr) syncedTables.push("estabelecimentos");
    }

    return json(req, 200, {
      success: true,
      user_id: targetUserId,
      email: updatedAuth?.user?.email || normalizedEmail,
      email_confirmed_at: updatedAuth?.user?.email_confirmed_at || nowIso,
      synced_tables: syncedTables,
      message: "E-mail de login atualizado com sucesso.",
    });
  } catch (err: any) {
    console.error("[admin-sync-user-email] Erro inesperado:", err);
    return json(req, 500, {
      success: false,
      error: "internal_error",
      message: err?.message || "Erro interno ao sincronizar e-mail de autenticação.",
    });
  }
});
