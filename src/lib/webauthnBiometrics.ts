import { supabase } from "@/lib/supabase";

export const BIOMETRIC_CREDENTIAL_ID_KEY = "ubt_biometric_credential_id";
export const BIOMETRIC_EMAIL_HINT_KEY = "ubt_biometric_email_hint";
export const BIOMETRIC_PROMPT_DISMISSED_KEY = "ubt_biometric_prompt_dismissed";

export interface BiometricCredentialRow {
  id: string;
  credential_id: string;
  device_name: string | null;
  created_at: string;
  last_used_at: string | null;
}

export function base64UrlToBuffer(base64url: string): ArrayBuffer {
  const padded =
    base64url.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - (base64url.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export function bufferToBase64Url(buffer: ArrayBuffer | ArrayBufferView): string {
  const bytes =
    buffer instanceof ArrayBuffer
      ? new Uint8Array(buffer)
      : new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function detectDefaultDeviceName(): string {
  if (typeof navigator === "undefined") return "Este aparelho";
  const ua = navigator.userAgent || "";
  let os = "Dispositivo";
  if (/iPhone/i.test(ua)) os = "iPhone";
  else if (/iPad/i.test(ua)) os = "iPad";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/Windows/i.test(ua)) os = "Windows";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "Mac";
  else if (/Linux/i.test(ua)) os = "Linux";

  let browser = "Navegador";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = "Chrome";
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = "Safari";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";

  return `${os} · ${browser}`;
}

export function getStoredBiometricHints(): { credentialId: string | null; emailHint: string | null } {
  try {
    return {
      credentialId: localStorage.getItem(BIOMETRIC_CREDENTIAL_ID_KEY),
      emailHint: localStorage.getItem(BIOMETRIC_EMAIL_HINT_KEY),
    };
  } catch {
    return { credentialId: null, emailHint: null };
  }
}

export function saveStoredBiometricHints(credentialId: string, emailHint?: string | null): void {
  try {
    if (credentialId) localStorage.setItem(BIOMETRIC_CREDENTIAL_ID_KEY, credentialId);
    if (emailHint) localStorage.setItem(BIOMETRIC_EMAIL_HINT_KEY, emailHint);
  } catch {
    // ignore storage errors
  }
}

export function clearStoredBiometricHints(): void {
  try {
    localStorage.removeItem(BIOMETRIC_CREDENTIAL_ID_KEY);
    localStorage.removeItem(BIOMETRIC_EMAIL_HINT_KEY);
  } catch {
    // ignore storage errors
  }
}

export async function isPlatformBiometricsAvailable(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (!window.PublicKeyCredential || !navigator.credentials) return false;
  try {
    if (typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== "function") {
      return false;
    }
    return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

function getEdgeFunctionUrl(): { url: string; anonKey: string } {
  const supabaseUrl =
    (import.meta.env.VITE_SUPABASE_URL as string | undefined) ||
    (supabase as any)?.supabaseUrl ||
    "";
  const anonKey =
    (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ||
    (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ||
    (supabase as any)?.supabaseKey ||
    "";

  return {
    url: `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/webauthn-biometrics`,
    anonKey,
  };
}

async function invokeWebAuthnFunction(
  payload: Record<string, unknown>,
  accessToken?: string,
): Promise<any> {
  const { url, anonKey } = getEdgeFunctionUrl();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (anonKey) headers["apikey"] = anonKey;
  if (accessToken) headers["Authorization"] = `Bearer ${accessToken}`;

  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err: any = new Error(data?.error || "Falha na autenticação biométrica.");
    err.code = data?.code;
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function listUserBiometricCredentials(): Promise<BiometricCredentialRow[]> {
  const { data, error } = await supabase
    .from("user_webauthn_credentials")
    .select("id, credential_id, device_name, created_at, last_used_at")
    .order("created_at", { ascending: false });

  if (error) {
    console.warn("[webauthn] listUserBiometricCredentials error:", error.message);
    return [];
  }
  return (data || []) as BiometricCredentialRow[];
}

export async function removeUserBiometricCredential(
  id: string,
  credentialId?: string,
): Promise<void> {
  const { error } = await supabase
    .from("user_webauthn_credentials")
    .delete()
    .eq("id", id);

  if (error) {
    throw new Error(error.message || "Não foi possível remover este aparelho.");
  }

  const hints = getStoredBiometricHints();
  if (credentialId && hints.credentialId === credentialId) {
    clearStoredBiometricHints();
  }
}

export async function registerDeviceBiometrics(deviceName?: string): Promise<BiometricCredentialRow> {
  const available = await isPlatformBiometricsAvailable();
  if (!available) {
    throw new Error("Este aparelho ou navegador não suporta login por biometria.");
  }

  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData?.session?.access_token;
  const userEmail = sessionData?.session?.user?.email || null;
  if (!accessToken) {
    throw new Error("Sessão expirada. Faça login novamente para ativar a biometria.");
  }

  const optRes = await invokeWebAuthnFunction({ action: "register-options" }, accessToken);
  const options = optRes?.options;
  if (!options?.challenge) {
    throw new Error("Não foi possível iniciar o cadastro biométrico.");
  }

  const publicKey: PublicKeyCredentialCreationOptions = {
    ...options,
    challenge: base64UrlToBuffer(options.challenge),
    user: {
      ...options.user,
      id: base64UrlToBuffer(options.user.id),
    },
    excludeCredentials: Array.isArray(options.excludeCredentials)
      ? options.excludeCredentials.map((c: any) => ({
          ...c,
          type: c.type || "public-key",
          id: base64UrlToBuffer(c.id),
        }))
      : [],
  };

  let created: PublicKeyCredential | null = null;
  try {
    created = (await navigator.credentials.create({ publicKey })) as PublicKeyCredential | null;
  } catch (err: any) {
    if (err?.name === "InvalidStateError") {
      throw new Error("A biometria deste aparelho já está cadastrada para sua conta.");
    }
    if (err?.name === "NotAllowedError" || err?.name === "AbortError") {
      throw new Error("Cadastro biométrico cancelado no aparelho.");
    }
    throw new Error(err?.message || "Não foi possível ler sua biometria.");
  }

  if (!created) {
    throw new Error("Cadastro biométrico cancelado no aparelho.");
  }

  const attResp = created.response as AuthenticatorAttestationResponse;
  const transports =
    typeof attResp.getTransports === "function" ? attResp.getTransports() : ["internal"];

  const attestationJSON = {
    id: created.id,
    rawId: bufferToBase64Url(created.rawId),
    type: created.type,
    authenticatorAttachment: (created as any).authenticatorAttachment || "platform",
    clientExtensionResults:
      typeof created.getClientExtensionResults === "function"
        ? created.getClientExtensionResults()
        : {},
    response: {
      clientDataJSON: bufferToBase64Url(attResp.clientDataJSON),
      attestationObject: bufferToBase64Url(attResp.attestationObject),
      transports,
    },
  };

  const finalDeviceName = deviceName?.trim() || detectDefaultDeviceName();
  const verifyRes = await invokeWebAuthnFunction(
    {
      action: "register-verify",
      deviceName: finalDeviceName,
      response: attestationJSON,
    },
    accessToken,
  );

  const savedCredential = verifyRes?.credential as BiometricCredentialRow;
  saveStoredBiometricHints(savedCredential?.credential_id || created.id, userEmail);
  return savedCredential;
}

export async function loginWithDeviceBiometrics(emailHintInput?: string): Promise<{
  email: string;
  userId?: string;
}> {
  const available = await isPlatformBiometricsAvailable();
  if (!available) {
    throw new Error("Este aparelho ou navegador não suporta login por biometria.");
  }

  const hints = getStoredBiometricHints();
  const email = (emailHintInput || hints.emailHint || "").trim().toLowerCase() || undefined;
  const credentialId = hints.credentialId || undefined;

  const optRes = await invokeWebAuthnFunction({
    action: "login-options",
    ...(email ? { email } : {}),
    ...(credentialId ? { credentialId } : {}),
  });

  const options = optRes?.options;
  if (!options?.challenge) {
    throw new Error("Falha ao iniciar autenticação biométrica.");
  }

  const publicKey: PublicKeyCredentialRequestOptions = {
    ...options,
    challenge: base64UrlToBuffer(options.challenge),
    ...(Array.isArray(options.allowCredentials) && options.allowCredentials.length > 0
      ? {
          allowCredentials: options.allowCredentials.map((c: any) => ({
            ...c,
            type: c.type || "public-key",
            id: base64UrlToBuffer(c.id),
          })),
        }
      : {}),
  };

  let assertion: PublicKeyCredential | null = null;
  try {
    assertion = (await navigator.credentials.get({ publicKey })) as PublicKeyCredential | null;
  } catch (err: any) {
    if (err?.name === "NotAllowedError" || err?.name === "AbortError") {
      throw new Error(
        "Nenhuma biometria vinculada a este aparelho ainda. Entre com e-mail e senha uma primeira vez e ative em Configurações.",
      );
    }
    throw new Error(err?.message || "Não foi possível validar sua biometria.");
  }

  if (!assertion) {
    throw new Error(
      "Nenhuma biometria vinculada a este aparelho ainda. Entre com e-mail e senha uma primeira vez e ative em Configurações.",
    );
  }

  const authResp = assertion.response as AuthenticatorAssertionResponse;
  const assertionJSON = {
    id: assertion.id,
    rawId: bufferToBase64Url(assertion.rawId),
    type: assertion.type,
    authenticatorAttachment: (assertion as any).authenticatorAttachment || "platform",
    clientExtensionResults:
      typeof assertion.getClientExtensionResults === "function"
        ? assertion.getClientExtensionResults()
        : {},
    response: {
      clientDataJSON: bufferToBase64Url(authResp.clientDataJSON),
      authenticatorData: bufferToBase64Url(authResp.authenticatorData),
      signature: bufferToBase64Url(authResp.signature),
      userHandle: authResp.userHandle ? bufferToBase64Url(authResp.userHandle) : undefined,
    },
  };

  let verifyRes: any;
  try {
    verifyRes = await invokeWebAuthnFunction({
      action: "login-verify",
      response: assertionJSON,
    });
  } catch (err: any) {
    if (err?.code === "NO_CREDENTIAL" || err?.status === 404) {
      clearStoredBiometricHints();
      throw new Error(
        "Nenhuma biometria vinculada a este aparelho ainda. Entre com e-mail e senha uma primeira vez e ative em Configurações.",
      );
    }
    throw err;
  }

  const tokenHash = verifyRes?.token_hash;
  const verifiedEmail = verifyRes?.email;
  if (!tokenHash || !verifiedEmail) {
    throw new Error("Não foi possível concluir o login biométrico.");
  }

  const { data: otpData, error: otpError } = await supabase.auth.verifyOtp({
    token_hash: tokenHash,
    type: "magiclink",
  });

  if (otpError) {
    throw new Error(otpError.message || "Falha ao abrir sessão após validação biométrica.");
  }

  saveStoredBiometricHints(assertion.id, verifiedEmail);
  return {
    email: verifiedEmail,
    userId: otpData?.user?.id,
  };
}
