import { supabase } from "@/lib/supabase";

export interface SyncAdminUserEmailParams {
  targetUserId: string;
  newEmail: string;
  estabelecimentoId?: string | null;
}

export interface SyncAdminUserEmailResult {
  success: boolean;
  email?: string;
  synced_tables?: string[];
  error?: string;
  message?: string;
}

/**
 * Sincroniza troca de e-mail via Edge Function `admin-sync-user-email`,
 * atualizando `auth.users` (com `email_confirm: true`), `auth.identities`
 * e tabelas públicas (`profiles`, `usuarios`, `waitlist` e opcionalmente `estabelecimentos`).
 */
export async function syncAdminUserEmail({
  targetUserId,
  newEmail,
  estabelecimentoId,
}: SyncAdminUserEmailParams): Promise<SyncAdminUserEmailResult> {
  const normalizedEmail = String(newEmail || "").trim().toLowerCase();
  if (!targetUserId || !normalizedEmail || !normalizedEmail.includes("@")) {
    return {
      success: false,
      error: "invalid_email",
      message: "Informe um endereço de e-mail válido.",
    };
  }

  try {
    const { data, error } = await supabase.functions.invoke("admin-sync-user-email", {
      body: {
        target_user_id: targetUserId,
        new_email: normalizedEmail,
        ...(estabelecimentoId ? { estabelecimento_id: estabelecimentoId } : {}),
      },
    });

    if (error) {
      let friendlyMsg = error.message || "Falha ao sincronizar o e-mail de login.";
      try {
        const ctxBody = await (error as any)?.context?.json?.();
        if (ctxBody?.message) {
          friendlyMsg = String(ctxBody.message);
        }
      } catch {
        // fallback para error.message
      }
      return {
        success: false,
        error: "invoke_error",
        message: friendlyMsg,
      };
    }

    if (data && data.success === false) {
      return {
        success: false,
        error: String(data.error || "sync_failed"),
        message: String(data.message || "Não foi possível atualizar o e-mail de login."),
      };
    }

    return {
      success: true,
      email: data?.email || normalizedEmail,
      synced_tables: Array.isArray(data?.synced_tables) ? data.synced_tables : ["auth.users"],
      message: data?.message || "E-mail de login atualizado com sucesso.",
    };
  } catch (err: any) {
    return {
      success: false,
      error: "network_error",
      message: err?.message || "Erro ao conectar com o serviço de sincronização de e-mail.",
    };
  }
}
