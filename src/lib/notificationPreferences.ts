import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";

export interface ProviderNotificationPrefs {
  sound: boolean;
  visual: boolean;
  vibration: boolean;
}

export const PROVIDER_NOTIF_PREFS_STORAGE_KEY = "ubt_provider_notification_prefs_v1";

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

    const { error } = await (supabase as any)
      .from("usuarios")
      .update({ notification_prefs: prefs })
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
