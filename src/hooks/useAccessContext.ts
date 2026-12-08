import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import {
  normalizeAssociationCategory,
  normalizeAssociationRole,
  normalizeGlobalRole,
  type AccessContextData,
  type AssociationMembership,
  type EstablishmentMembership,
} from "@/lib/accessControl";

interface CacheEntry {
  data: AccessContextData;
  ts: number;
}

const CACHE_TTL_MS = 15_000;
let cachedAccessContext: CacheEntry | null = null;
const accessContextListeners = new Set<(ctx: AccessContextData | null) => void>();

function notifyAccessContextListeners(ctx: AccessContextData | null) {
  accessContextListeners.forEach((listener) => {
    try {
      listener(ctx);
    } catch {
      // ignore subscriber errors
    }
  });
}

function isTestMode(): boolean {
  try {
    return Boolean((import.meta as any)?.env?.MODE === "test");
  } catch {
    return false;
  }
}

export function clearAccessContextCache() {
  cachedAccessContext = null;
  notifyAccessContextListeners(null);
}

export function normalizeAccessContextPayload(raw: any): AccessContextData | null {
  if (!raw || typeof raw !== "object" || !raw.user_id) return null;

  const isCnpj = Boolean(raw.is_cnpj || String(raw.tipo_pessoa || "").toUpperCase() === "PJ");
  const globalRole = normalizeGlobalRole(raw.global_role);
  const memberships: AssociationMembership[] = Array.isArray(raw.memberships)
    ? raw.memberships
        .filter((m: any) => m && m.associacao_id)
        .map((m: any) => ({
          membership_id: String(m.membership_id || m.id || `${m.associacao_id}-${m.categoria}`),
          associacao_id: String(m.associacao_id),
          associacao_nome: String(m.associacao_nome || "Associação"),
          categoria: normalizeAssociationCategory(m.categoria),
          role: normalizeAssociationRole(m.role),
        }))
    : [];

  const establishmentMemberships: EstablishmentMembership[] = Array.isArray(raw.establishment_memberships)
    ? raw.establishment_memberships
        .filter((m: any) => m && m.estabelecimento_id)
        .map((m: any) => ({
          membership_id: String(m.membership_id || m.id || `${m.estabelecimento_id}-${m.role}`),
          estabelecimento_id: String(m.estabelecimento_id),
          estabelecimento_nome: String(m.estabelecimento_nome || "Estabelecimento"),
          codigo_apadrinhamento: m.codigo_apadrinhamento ?? null,
          status: m.status ?? null,
          role: normalizeAssociationRole(m.role),
        }))
    : [];

  const hasAdminAccess =
    typeof raw.has_admin_access === "boolean"
      ? raw.has_admin_access
      : globalRole !== "usuario" ||
        memberships.some((m) => m.role !== "prestador") ||
        establishmentMemberships.some((m) => m.role !== "prestador");

  return {
    user_id: String(raw.user_id),
    email: raw.email ?? null,
    nome: raw.nome ?? null,
    tipo_pessoa: isCnpj ? "PJ" : "PF",
    is_cnpj: isCnpj,
    global_role: globalRole,
    has_admin_access: hasAdminAccess,
    has_app_access: !isCnpj,
    memberships,
    establishment_memberships: establishmentMemberships,
    pending_unlink_requests: Array.isArray(raw.pending_unlink_requests)
      ? raw.pending_unlink_requests
      : [],
  };
}

/**
 * Carrega o contexto unificado de acesso via `get_my_access_context()`.
 * Possui fallback defensivo para mocks legados em testes unitários.
 */
export async function fetchAccessContext(force = false): Promise<AccessContextData | null> {
  if (
    !force &&
    !isTestMode() &&
    cachedAccessContext &&
    Date.now() - cachedAccessContext.ts < CACHE_TTL_MS
  ) {
    return cachedAccessContext.data;
  }

  try {
    if (typeof (supabase as any).rpc === "function") {
      const { data, error } = await (supabase as any).rpc("get_my_access_context");
      if (!error && data && typeof data === "object" && "user_id" in data) {
        const normalized = normalizeAccessContextPayload(data);
        if (normalized) {
          cachedAccessContext = { data: normalized, ts: Date.now() };
          notifyAccessContextListeners(normalized);
          return normalized;
        }
        return null;
      }
    }
  } catch {
    // fallback abaixo
  }

  // Fallback seguro (útil para ambientes/testes que ainda não mockam get_my_access_context)
  try {
    if (!supabase?.auth || typeof supabase.auth.getUser !== "function") return null;
    const { data: authRes } = await supabase.auth.getUser();
    const user = authRes?.user;
    if (!user) return null;

    let rawRole: string | null =
      user.email === "ubt.servicos@gmail.com" ? "super_admin" : null;
    let nome = user.email || "Usuário";
    let isCnpj = false;

    if (typeof (supabase as any).from === "function") {
      try {
        const qUsuarios = (supabase as any).from("usuarios");
        if (qUsuarios && typeof qUsuarios.select === "function") {
          const { data: uRow } = await qUsuarios
            .select("role, nome, tipo_pessoa, cnpj, metadata")
            .eq("id", user.id)
            .maybeSingle();

          if (uRow) {
            if (!rawRole && uRow.role) rawRole = String(uRow.role);
            if (uRow.nome) nome = String(uRow.nome);
            isCnpj = Boolean(
              String(uRow.tipo_pessoa || "").toUpperCase() === "PJ" ||
                (typeof uRow.cnpj === "string" && uRow.cnpj.trim().length > 0) ||
                String(uRow.metadata?.tipo_cadastro || "").toLowerCase() === "pj",
            );
          }
        }
      } catch {
        // segue para fallback profiles / email
      }

      if (!rawRole) {
        try {
          const qProfiles = (supabase as any).from("profiles");
          if (qProfiles && typeof qProfiles.select === "function") {
            const { data: pRow } = await qProfiles
              .select("role, name")
              .eq("id", user.id)
              .maybeSingle();
            if (pRow?.role) rawRole = String(pRow.role);
            if (pRow?.name && nome === (user.email || "Usuário")) nome = String(pRow.name);
          }
        } catch {
          // mantém fallback por email
        }
      }
    }

    const memberships: AssociationMembership[] = [];
    const lowerRaw = String(rawRole || "").toLowerCase();

    if (lowerRaw === "cocoecia" || lowerRaw === "cocoecia-dirigentes") {
      memberships.push({
        membership_id: `legacy-coco-gestao-${user.id}`,
        associacao_id: "cocoecia",
        associacao_nome: "Côco & Cia",
        categoria: "coleta_seletiva",
        role: "gestao",
      });
    } else if (lowerRaw === "cocoecia-colaborador") {
      memberships.push({
        membership_id: `legacy-coco-colab-${user.id}`,
        associacao_id: "cocoecia",
        associacao_nome: "Côco & Cia",
        categoria: "coleta_seletiva",
        role: "colaborador",
      });
    } else if (lowerRaw === "associacao" || lowerRaw === "associacao_lider") {
      let assocCat = "mototaxi";
      let assocNome = "Associação";
      let assocId = "assoc-legacy";
      if (typeof (supabase as any).rpc === "function") {
        try {
          const { data: scope } = await (supabase as any).rpc("get_my_association_scope");
          if (scope && typeof scope === "object") {
            if (scope.associacao_categoria) assocCat = String(scope.associacao_categoria);
            if (scope.associacao_nome) assocNome = String(scope.associacao_nome);
            if (scope.associacao_id) assocId = String(scope.associacao_id);
          }
        } catch {
          // keep defaults
        }
      }
      memberships.push({
        membership_id: `legacy-assoc-${user.id}`,
        associacao_id: assocId,
        associacao_nome: assocNome,
        categoria: normalizeAssociationCategory(assocCat),
        role: "gestao",
      });
    }

    const globalRole = normalizeGlobalRole(rawRole);
    const derived: AccessContextData = {
      user_id: user.id,
      email: user.email ?? null,
      nome,
      tipo_pessoa: isCnpj ? "PJ" : "PF",
      is_cnpj: isCnpj,
      global_role: globalRole,
      has_admin_access: globalRole !== "usuario" || memberships.length > 0,
      has_app_access: !isCnpj,
      memberships,
      pending_unlink_requests: [],
    };
    cachedAccessContext = { data: derived, ts: Date.now() };
    notifyAccessContextListeners(derived);
    return derived;
  } catch {
    return null;
  }
}

export function useAccessContext() {
  const [context, setContext] = useState<AccessContextData | null>(() => {
    if (
      !isTestMode() &&
      cachedAccessContext &&
      Date.now() - cachedAccessContext.ts < CACHE_TTL_MS
    ) {
      return cachedAccessContext.data;
    }
    return null;
  });
  const [loading, setLoading] = useState<boolean>(() => !context);

  const load = useCallback(async (force = false) => {
    setLoading(true);
    try {
      const data = await fetchAccessContext(force);
      setContext(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  useEffect(() => {
    const onContextChange = (nextCtx: AccessContextData | null) => {
      setContext(nextCtx);
      if (nextCtx) setLoading(false);
    };
    accessContextListeners.add(onContextChange);

    let authSubscription: { unsubscribe: () => void } | null = null;
    if (supabase?.auth && typeof supabase.auth.onAuthStateChange === "function") {
      try {
        const { data } = supabase.auth.onAuthStateChange((event) => {
          if (event === "SIGNED_OUT") {
            clearAccessContextCache();
            setContext(null);
            setLoading(false);
          } else if (
            event === "SIGNED_IN" ||
            event === "TOKEN_REFRESHED" ||
            event === "USER_UPDATED"
          ) {
            cachedAccessContext = null;
            void load(true);
          }
        });
        authSubscription = data?.subscription ?? null;
      } catch {
        // ignore in partial mocks
      }
    }

    return () => {
      accessContextListeners.delete(onContextChange);
      try {
        authSubscription?.unsubscribe();
      } catch {
        // ignore
      }
    };
  }, [load]);

  const refresh = useCallback(async () => {
    clearAccessContextCache();
    await load(true);
  }, [load]);

  return {
    context,
    loading,
    refresh,
  };
}
