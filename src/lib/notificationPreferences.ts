import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";

export interface ProviderNotificationPrefs {
  sound: boolean;
  visual: boolean;
  vibration: boolean;
}

export const PROVIDER_NOTIF_PREFS_STORAGE_KEY = "ubt_provider_notification_prefs_v1";
export const SEU_LINK_UBT_TIP_STORAGE_PREFIX = "ubt_seu_link_ubt_tip_dismissed_";
export const SEU_LINK_UBT_TIP_DISMISS_LABEL =
  "Já aprendi o caminho - config>perfil -, desligar essa notificação";

export const DEFAULT_PROVIDER_NOTIFICATION_PREFS: ProviderNotificationPrefs = {
  sound: true,
  visual: true,
  vibration: true,
};

export function normalizeNotificationPrefs(raw: unknown): ProviderNotificationPrefs {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_PROVIDER_NOTIFICATION_PREFS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    sound: typeof obj.sound === "boolean" ? obj.sound : true,
    visual: typeof obj.visual === "boolean" ? obj.visual : true,
    vibration: typeof obj.vibration === "boolean" ? obj.vibration : true,
  };
}

export function loadLocalNotificationPrefs(): ProviderNotificationPrefs {
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      return { ...DEFAULT_PROVIDER_NOTIFICATION_PREFS };
    }
    const raw = window.localStorage.getItem(PROVIDER_NOTIF_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PROVIDER_NOTIFICATION_PREFS };
    return normalizeNotificationPrefs(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_PROVIDER_NOTIFICATION_PREFS };
  }
}

export function saveLocalNotificationPrefs(prefs: ProviderNotificationPrefs): void {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(PROVIDER_NOTIF_PREFS_STORAGE_KEY, JSON.stringify(prefs));
    }
  } catch {
    // ignore restricted storage
  }
}

export function getSeuLinkUbtTipStorageKey(userId: string): string {
  return `${SEU_LINK_UBT_TIP_STORAGE_PREFIX}${userId}`;
}

export function loadLocalSeuLinkUbtTipDismissed(userId?: string | null): boolean {
  if (!userId) return false;
  try {
    if (typeof window === "undefined" || !window.localStorage) return false;
    return window.localStorage.getItem(getSeuLinkUbtTipStorageKey(userId)) === "true";
  } catch {
    return false;
  }
}

export function saveLocalSeuLinkUbtTipDismissed(
  userId: string | null | undefined,
  dismissed: boolean,
): void {
  if (!userId) return;
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(getSeuLinkUbtTipStorageKey(userId), dismissed ? "true" : "false");
    }
  } catch {
    // ignore restricted storage
  }
}

export async function fetchSeuLinkUbtTipDismissed(userId?: string | null): Promise<boolean> {
  if (!userId) return false;
  const localDismissed = loadLocalSeuLinkUbtTipDismissed(userId);
  try {
    if (typeof (supabase as any)?.from !== "function") return localDismissed;
    const { data, error } = await (supabase as any)
      .from("usuarios")
      .select("notification_prefs")
      .eq("id", userId)
      .maybeSingle();

    if (!error && data?.notification_prefs && typeof data.notification_prefs === "object") {
      const remoteDismissed = (data.notification_prefs as Record<string, unknown>)
        .seu_link_ubt_tip_dismissed === true;
      if (remoteDismissed) {
        saveLocalSeuLinkUbtTipDismissed(userId, true);
        return true;
      }
      return localDismissed;
    }
  } catch {
    // fallback seguro para localStorage
  }
  return localDismissed;
}

export async function persistSeuLinkUbtTipDismissed(userId?: string | null): Promise<boolean> {
  let uid = userId || null;
  if (uid) {
    saveLocalSeuLinkUbtTipDismissed(uid, true);
  }
  try {
    if (!uid && supabase?.auth?.getUser) {
      const { data } = await supabase.auth.getUser();
      uid = data?.user?.id || null;
    }
    if (!uid) return false;
    saveLocalSeuLinkUbtTipDismissed(uid, true);

    if (typeof (supabase as any)?.from !== "function") return false;

    let existingPrefs: Record<string, unknown> = {
      ...DEFAULT_PROVIDER_NOTIFICATION_PREFS,
      ...loadLocalNotificationPrefs(),
    };

    try {
      const { data: currentRow, error: readErr } = await (supabase as any)
        .from("usuarios")
        .select("notification_prefs")
        .eq("id", uid)
        .maybeSingle();
      if (!readErr && currentRow?.notification_prefs && typeof currentRow.notification_prefs === "object") {
        existingPrefs = {
          ...existingPrefs,
          ...(currentRow.notification_prefs as Record<string, unknown>),
        };
      }
    } catch {
      // usa defaults + local prefs
    }

    const mergedPrefs = {
      ...existingPrefs,
      seu_link_ubt_tip_dismissed: true,
    };

    const { error } = await (supabase as any)
      .from("usuarios")
      .update({ notification_prefs: mergedPrefs })
      .eq("id", uid);
    return !error;
  } catch {
    return false;
  }
}

export async function persistNotificationPrefsToDb(
  prefs: ProviderNotificationPrefs,
  userId?: string | null,
): Promise<boolean> {
  saveLocalNotificationPrefs(prefs);
  try {
    let uid = userId || null;
    if (!uid && supabase?.auth?.getUser) {
      const { data } = await supabase.auth.getUser();
      uid = data?.user?.id || null;
    }
    if (!uid || typeof (supabase as any)?.from !== "function") return false;

    let existingExtra: Record<string, unknown> = {};
    try {
      const { data: currentRow, error: readErr } = await (supabase as any)
        .from("usuarios")
        .select("notification_prefs")
        .eq("id", uid)
        .maybeSingle();
      if (!readErr && currentRow?.notification_prefs && typeof currentRow.notification_prefs === "object") {
        existingExtra = { ...(currentRow.notification_prefs as Record<string, unknown>) };
      }
    } catch {
      // segue com merge seguro usando localStorage
    }

    const mergedPayload: Record<string, unknown> = {
      ...existingExtra,
      ...prefs,
    };
    if (loadLocalSeuLinkUbtTipDismissed(uid) && mergedPayload.seu_link_ubt_tip_dismissed !== true) {
      mergedPayload.seu_link_ubt_tip_dismissed = true;
    }

    const { error } = await (supabase as any)
      .from("usuarios")
      .update({ notification_prefs: mergedPayload })
      .eq("id", uid);
    return !error;
  } catch {
    return false;
  }
}

export function useNotificationPreferences() {
  const user = useCurrentUser();
  const [prefs, setPrefs] = useState<ProviderNotificationPrefs>(() => loadLocalNotificationPrefs());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    const hydrate = async () => {
      try {
        let uid = user?.uid || null;
        if (!uid && supabase?.auth?.getUser) {
          const { data } = await supabase.auth.getUser();
          uid = data?.user?.id || null;
        }
        if (!uid || typeof (supabase as any)?.from !== "function") {
          if (active) setLoading(false);
          return;
        }

        const { data, error } = await (supabase as any)
          .from("usuarios")
          .select("notification_prefs")
          .eq("id", uid)
          .maybeSingle();

        if (active && !error && data?.notification_prefs) {
          const normalized = normalizeNotificationPrefs(data.notification_prefs);
          setPrefs(normalized);
          saveLocalNotificationPrefs(normalized);
          if ((data.notification_prefs as Record<string, unknown>).seu_link_ubt_tip_dismissed === true) {
            saveLocalSeuLinkUbtTipDismissed(uid, true);
          }
        }
      } catch {
        // fallback localStorage já carregado
      } finally {
        if (active) setLoading(false);
      }
    };

    void hydrate();
    return () => {
      active = false;
    };
  }, [user?.uid]);

  const updatePrefs = useCallback(
    async (next: ProviderNotificationPrefs) => {
      const normalized = normalizeNotificationPrefs(next);
      setPrefs(normalized);
      saveLocalNotificationPrefs(normalized);
      setSaving(true);
      try {
        await persistNotificationPrefsToDb(normalized, user?.uid);
      } finally {
        setSaving(false);
      }
    },
    [user?.uid],
  );

  const togglePref = useCallback(
    async (key: keyof ProviderNotificationPrefs) => {
      const next = { ...prefs, [key]: !prefs[key] };
      await updatePrefs(next);
    },
    [prefs, updatePrefs],
  );

  return {
    prefs,
    loading,
    saving,
    updatePrefs,
    togglePref,
  };
}
