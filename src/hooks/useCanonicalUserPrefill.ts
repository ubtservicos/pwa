import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";

export interface CanonicalPersonalData {
  nome_completo: string;
  cpf: string;
  data_nascimento: string;
  email: string;
  telefone: string;
  sexo: string;
  chave_pix: string;
  tipo_chave_pix: string;
}

export interface CanonicalDocumentsData {
  doc_tipo: string;
  doc_frente_url: string;
  doc_verso_url: string;
  selfie_doc_url: string;
  cnh_frente_url: string;
  cnh_verso_url: string;
  cnh_selfie_url: string;
  cnh_numero: string;
  ear_cnh: boolean;
}

export interface CanonicalAddressData {
  cep: string;
  rua: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  estado: string;
  latitude: number | null;
  longitude: number | null;
}

export interface CanonicalBusinessData {
  nome_fantasia: string;
  razao_social: string;
  cnpj: string;
  cnpj_doc_url: string;
  inscricao_estadual: string;
  inscricao_estadual_doc_url: string;
  alvara_funcionamento_url: string;
  bairros_atendidos: string[];
  horario_funcionamento: string;
  titular_pix_doacao: string;
  chave_pix_doacao: string;
}

export interface CanonicalPrefillData {
  authenticated: boolean;
  user_id: string | null;
  gender_locked_by_kyc: boolean;
  personal: CanonicalPersonalData;
  documents: CanonicalDocumentsData;
  address: CanonicalAddressData;
  business: CanonicalBusinessData;
  sources_found: string[];
}

export interface CanonicalProfileSyncPayload {
  nome_completo?: string | null;
  cpf?: string | null;
  data_nascimento?: string | null;
  email?: string | null;
  telefone?: string | null;
  sexo?: string | null;
  cep?: string | null;
  rua?: string | null;
  numero?: string | null;
  complemento?: string | null;
  bairro?: string | null;
  cidade?: string | null;
  estado?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  doc_tipo?: string | null;
  doc_frente_url?: string | null;
  doc_verso_url?: string | null;
  selfie_doc_url?: string | null;
  cnh_frente_url?: string | null;
  cnh_verso_url?: string | null;
  cnh_selfie_url?: string | null;
}

function cleanStr(val: unknown): string {
  return typeof val === "string" ? val.trim() : "";
}

function cleanIsoDate(val: unknown): string {
  const s = cleanStr(val);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  return "";
}

function normalizeGender(val: unknown): string {
  const s = cleanStr(val).toLowerCase();
  if (!s) return "";
  if (["f", "fem", "feminino", "mulher", "female"].includes(s)) return "feminino";
  if (["m", "masc", "masculino", "homem", "male"].includes(s)) return "masculino";
  if (["outro", "other", "nao_binario", "não-binário"].includes(s)) return "outro";
  if (["nao_informado", "não informado", "prefiro_nao_informar"].includes(s)) return "nao_informado";
  return "";
}

export function createEmptyCanonicalPrefill(fallback?: {
  uid?: string | null;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
}): CanonicalPrefillData {
  return {
    authenticated: Boolean(fallback?.uid || fallback?.email),
    user_id: fallback?.uid || null,
    gender_locked_by_kyc: false,
    personal: {
      nome_completo: cleanStr(fallback?.name),
      cpf: "",
      data_nascimento: "",
      email: cleanStr(fallback?.email),
      telefone: cleanStr(fallback?.phone),
      sexo: "",
      chave_pix: "",
      tipo_chave_pix: "",
    },
    documents: {
      doc_tipo: "",
      doc_frente_url: "",
      doc_verso_url: "",
      selfie_doc_url: "",
      cnh_frente_url: "",
      cnh_verso_url: "",
      cnh_selfie_url: "",
      cnh_numero: "",
      ear_cnh: false,
    },
    address: {
      cep: "",
      rua: "",
      numero: "",
      complemento: "",
      bairro: "",
      cidade: "",
      estado: "",
      latitude: null,
      longitude: null,
    },
    business: {
      nome_fantasia: "",
      razao_social: "",
      cnpj: "",
      cnpj_doc_url: "",
      inscricao_estadual: "",
      inscricao_estadual_doc_url: "",
      alvara_funcionamento_url: "",
      bairros_atendidos: [],
      horario_funcionamento: "",
      titular_pix_doacao: "",
      chave_pix_doacao: "",
    },
    sources_found: [],
  };
}

export function formatCanonicalAddressLine(addr?: Partial<CanonicalAddressData> | null): string {
  if (!addr) return "";
  const parts: string[] = [];
  const rua = cleanStr(addr.rua);
  const numero = cleanStr(addr.numero);
  const bairro = cleanStr(addr.bairro);
  const cidade = cleanStr(addr.cidade);
  const estado = cleanStr(addr.estado);

  if (rua && numero) {
    parts.push(`${rua}, ${numero}`);
  } else if (rua) {
    parts.push(rua);
  }
  if (bairro) parts.push(bairro);
  if (cidade) {
    parts.push(estado ? `${cidade} - ${estado}` : cidade);
  }
  return parts.join(", ");
}

function normalizeRpcPayload(
  raw: Record<string, any>,
  fallback?: { uid?: string | null; name?: string | null; email?: string | null; phone?: string | null },
): CanonicalPrefillData {
  const base = createEmptyCanonicalPrefill(fallback);
  const personal = (raw.personal && typeof raw.personal === "object" ? raw.personal : {}) as Record<string, any>;
  const documents = (raw.documents && typeof raw.documents === "object" ? raw.documents : {}) as Record<string, any>;
  const address = (raw.address && typeof raw.address === "object" ? raw.address : {}) as Record<string, any>;
  const business = (raw.business && typeof raw.business === "object" ? raw.business : {}) as Record<string, any>;

  const cnhFrente = cleanStr(documents.cnh_frente_url);
  const cnhVerso = cleanStr(documents.cnh_verso_url);
  const cnhSelfie = cleanStr(documents.cnh_selfie_url);

  return {
    authenticated: raw.authenticated !== false && Boolean(raw.user_id || fallback?.uid || fallback?.email),
    user_id: cleanStr(raw.user_id) || fallback?.uid || null,
    gender_locked_by_kyc: Boolean(raw.gender_locked_by_kyc),
    personal: {
      nome_completo: cleanStr(personal.nome_completo) || base.personal.nome_completo,
      cpf: cleanStr(personal.cpf),
      data_nascimento: cleanIsoDate(personal.data_nascimento),
      email: cleanStr(personal.email) || base.personal.email,
      telefone: cleanStr(personal.telefone) || base.personal.telefone,
      sexo: normalizeGender(personal.sexo),
      chave_pix: cleanStr(personal.chave_pix),
      tipo_chave_pix: cleanStr(personal.tipo_chave_pix),
    },
    documents: {
      doc_tipo: cleanStr(documents.doc_tipo) || (cnhFrente ? "cnh" : ""),
      doc_frente_url: cleanStr(documents.doc_frente_url) || cnhFrente,
      doc_verso_url: cleanStr(documents.doc_verso_url) || cnhVerso,
      selfie_doc_url: cleanStr(documents.selfie_doc_url) || cnhSelfie,
      cnh_frente_url: cnhFrente,
      cnh_verso_url: cnhVerso,
      cnh_selfie_url: cnhSelfie,
      cnh_numero: cleanStr(documents.cnh_numero),
      ear_cnh: Boolean(documents.ear_cnh),
    },
    address: {
      cep: cleanStr(address.cep),
      rua: cleanStr(address.rua),
      numero: cleanStr(address.numero),
      complemento: cleanStr(address.complemento),
      bairro: cleanStr(address.bairro),
      cidade: cleanStr(address.cidade),
      estado: cleanStr(address.estado),
      latitude: typeof address.latitude === "number" ? address.latitude : null,
      longitude: typeof address.longitude === "number" ? address.longitude : null,
    },
    business: {
      nome_fantasia: cleanStr(business.nome_fantasia),
      razao_social: cleanStr(business.razao_social),
      cnpj: cleanStr(business.cnpj),
      cnpj_doc_url: cleanStr(business.cnpj_doc_url),
      inscricao_estadual: cleanStr(business.inscricao_estadual),
      inscricao_estadual_doc_url: cleanStr(business.inscricao_estadual_doc_url),
      alvara_funcionamento_url: cleanStr(business.alvara_funcionamento_url),
      bairros_atendidos: Array.isArray(business.bairros_atendidos)
        ? business.bairros_atendidos.map((b: unknown) => String(b).trim()).filter(Boolean)
        : [],
      horario_funcionamento: cleanStr(business.horario_funcionamento),
      titular_pix_doacao: cleanStr(business.titular_pix_doacao),
      chave_pix_doacao: cleanStr(business.chave_pix_doacao),
    },
    sources_found: Array.isArray(raw.sources_found) ? raw.sources_found.map(String) : [],
  };
}

let cachedPrefill: { userId: string; data: CanonicalPrefillData; ts: number } | null = null;
const PREFILL_CACHE_TTL_MS = 10_000;

function isTestMode(): boolean {
  try {
    return Boolean((import.meta as any)?.env?.MODE === "test");
  } catch {
    return false;
  }
}

export function clearCanonicalPrefillCache() {
  cachedPrefill = null;
}

/**
 * Busca os dados canônicos consolidados do usuário autenticado via RPC
 * `public.get_my_canonical_prefill_data()`, com fallback defensivo para
 * `auth.getUser()`, `profiles` e `get_my_saved_kyc_personal_docs()`.
 */
export async function fetchCanonicalUserPrefill(
  fallback?: { uid?: string | null; name?: string | null; email?: string | null; phone?: string | null },
  force = false,
): Promise<CanonicalPrefillData> {
  let uid = fallback?.uid || null;
  let authEmail = fallback?.email || "";
  let authName = fallback?.name || "";
  let authPhone = fallback?.phone || "";

  try {
    if (supabase?.auth && typeof supabase.auth.getUser === "function") {
      const { data: authRes } = await supabase.auth.getUser();
      const authUser = authRes?.user;
      if (authUser) {
        uid = uid || authUser.id;
        authEmail = authEmail || cleanStr(authUser.email);
        const meta = (authUser.user_metadata || {}) as Record<string, any>;
        authName = authName || cleanStr(meta.nome || meta.full_name || meta.name);
        authPhone = authPhone || cleanStr(meta.telefone || meta.phone);
      }
    }
  } catch {
    // segue com fallback
  }

  const effectiveFallback = { uid, name: authName, email: authEmail, phone: authPhone };

  if (
    !force &&
    !isTestMode() &&
    uid &&
    cachedPrefill &&
    cachedPrefill.userId === uid &&
    Date.now() - cachedPrefill.ts < PREFILL_CACHE_TTL_MS
  ) {
    return cachedPrefill.data;
  }

  // 1. Tenta RPC canônica principal (nunca chama .catch() no builder PostgREST!)
  try {
    if (typeof (supabase as any).rpc === "function") {
      const { data, error } = await (supabase as any).rpc("get_my_canonical_prefill_data");
      if (!error && data && typeof data === "object" && "personal" in data) {
        const normalized = normalizeRpcPayload(data as Record<string, any>, effectiveFallback);
        if (uid) {
          cachedPrefill = { userId: uid, data: normalized, ts: Date.now() };
        }
        return normalized;
      }
    }
  } catch {
    // fallback abaixo
  }

  // 2. Fallback defensivo (compatível com ambientes/testes que ainda não mockam a nova RPC)
  const result = createEmptyCanonicalPrefill(effectiveFallback);
  if (!uid) return result;

  try {
    if (typeof (supabase as any).from === "function") {
      const [profRes, motoRes, carroRes] = await Promise.all([
        (supabase as any)
          .from("profiles")
          .select(
            "name, cpf, email, phone, data_nascimento, genero, cep, rua, numero, complemento, bairro, bairro_moradia, cidade, estado, doc_tipo, doc_frente_url, doc_verso_url, selfie_doc_url, cnh_frente_url, cnh_verso_url, cnh_selfie_url",
          )
          .eq("id", uid)
          .maybeSingle(),
        (supabase as any)
          .from("prestador_mototaxi")
          .select("kyc_status")
          .eq("user_id", uid)
          .maybeSingle(),
        (supabase as any)
          .from("prestador_carro")
          .select("kyc_status")
          .eq("user_id", uid)
          .maybeSingle(),
      ]);

      const p = (profRes?.data || {}) as Record<string, any>;
      result.personal.nome_completo = cleanStr(p.name) || result.personal.nome_completo;
      result.personal.cpf = cleanStr(p.cpf) || result.personal.cpf;
      result.personal.email = cleanStr(p.email) || result.personal.email;
      result.personal.telefone = cleanStr(p.phone) || result.personal.telefone;
      result.personal.data_nascimento = cleanIsoDate(p.data_nascimento) || result.personal.data_nascimento;
      result.personal.sexo = normalizeGender(p.genero) || result.personal.sexo;
      result.address.cep = cleanStr(p.cep);
      result.address.rua = cleanStr(p.rua);
      result.address.numero = cleanStr(p.numero);
      result.address.complemento = cleanStr(p.complemento);
      result.address.bairro = cleanStr(p.bairro || p.bairro_moradia);
      result.address.cidade = cleanStr(p.cidade);
      result.address.estado = cleanStr(p.estado);

      result.documents.cnh_frente_url = cleanStr(p.cnh_frente_url);
      result.documents.cnh_verso_url = cleanStr(p.cnh_verso_url);
      result.documents.cnh_selfie_url = cleanStr(p.cnh_selfie_url);
      result.documents.doc_frente_url = cleanStr(p.doc_frente_url) || result.documents.cnh_frente_url;
      result.documents.doc_verso_url = cleanStr(p.doc_verso_url) || result.documents.cnh_verso_url;
      result.documents.selfie_doc_url = cleanStr(p.selfie_doc_url) || result.documents.cnh_selfie_url;
      result.documents.doc_tipo = cleanStr(p.doc_tipo) || (result.documents.cnh_frente_url ? "cnh" : "");

      result.gender_locked_by_kyc =
        String((motoRes?.data as any)?.kyc_status || "") === "approved" ||
        String((carroRes?.data as any)?.kyc_status || "") === "approved";
    }
  } catch {
    // ignora erro de fallback parcial
  }

  // Fallback legado de documentos KYC
  try {
    if (typeof (supabase as any).rpc === "function") {
      const { data: savedDocs } = await (supabase as any).rpc("get_my_saved_kyc_personal_docs");
      if (savedDocs && typeof savedDocs === "object") {
        const d = savedDocs as Record<string, any>;
        result.documents.cnh_frente_url = result.documents.cnh_frente_url || cleanStr(d.cnh_frente_url);
        result.documents.cnh_verso_url = result.documents.cnh_verso_url || cleanStr(d.cnh_verso_url);
        result.documents.cnh_selfie_url = result.documents.cnh_selfie_url || cleanStr(d.cnh_selfie_url);
        result.documents.doc_frente_url =
          result.documents.doc_frente_url || cleanStr(d.doc_frente_url) || result.documents.cnh_frente_url;
        result.documents.doc_verso_url =
          result.documents.doc_verso_url || cleanStr(d.doc_verso_url) || result.documents.cnh_verso_url;
        result.documents.selfie_doc_url =
          result.documents.selfie_doc_url || cleanStr(d.selfie_doc_url) || result.documents.cnh_selfie_url;
        result.documents.doc_tipo =
          result.documents.doc_tipo || cleanStr(d.doc_tipo) || (result.documents.cnh_frente_url ? "cnh" : "");
      }
    }
  } catch {
    // ignore
  }

  return result;
}

/**
 * Persiste dados canônicos parciais no perfil do usuário autenticado via RPC
 * `public.sync_my_canonical_profile_data(p_data)` sem nunca sobrescrever campos preenchidos por vazio.
 */
export async function syncCanonicalProfile(
  partialData: CanonicalProfileSyncPayload,
): Promise<boolean> {
  const cleaned: Record<string, any> = {};
  for (const [key, value] of Object.entries(partialData)) {
    if (value === null || value === undefined) continue;
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (!trimmed) continue;
      cleaned[key] = trimmed;
    } else {
      cleaned[key] = value;
    }
  }

  if (Object.keys(cleaned).length === 0) return false;
  clearCanonicalPrefillCache();

  try {
    if (typeof (supabase as any).rpc === "function") {
      const { error } = await (supabase as any).rpc("sync_my_canonical_profile_data", {
        p_data: cleaned,
      });
      if (!error) return true;
    }
  } catch {
    // fallback silencioso
  }

  return false;
}

export function useCanonicalUserPrefill(enabled = true) {
  const user = useCurrentUser();
  const [data, setData] = useState<CanonicalPrefillData>(() =>
    createEmptyCanonicalPrefill({
      uid: user?.uid,
      name: user?.name,
      email: user?.email,
      phone: user?.phone,
    }),
  );
  const [loading, setLoading] = useState<boolean>(enabled);

  const refresh = useCallback(
    async (force = false) => {
      if (!enabled) return;
      setLoading(true);
      try {
        const res = await fetchCanonicalUserPrefill(
          {
            uid: user?.uid,
            name: user?.name,
            email: user?.email,
            phone: user?.phone,
          },
          force,
        );
        setData(res);
      } finally {
        setLoading(false);
      }
    },
    [enabled, user?.uid, user?.name, user?.email, user?.phone],
  );

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setLoading(true);
    void fetchCanonicalUserPrefill({
      uid: user?.uid,
      name: user?.name,
      email: user?.email,
      phone: user?.phone,
    })
      .then((res) => {
        if (active) setData(res);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [enabled, user?.uid, user?.name, user?.email, user?.phone]);

  return {
    prefill: data,
    loading,
    refresh,
    syncCanonicalProfile,
  };
}
