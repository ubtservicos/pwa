import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const mockNavigate = vi.fn();
const mockVerifyOtp = vi.fn();
const mockGetSession = vi.fn();
const mockFetchAccessContext = vi.fn();
const mockClearAccessContextCache = vi.fn();
const mockSelectCreds = vi.fn();
const mockDeleteCred = vi.fn();

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

vi.mock("@/lib/supabase", () => ({
  supabase: {
    supabaseUrl: "https://xqujubbqcfqxkfczbidq.supabase.co",
    supabaseKey: "anon-key-test",
    auth: {
      getSession: (...args: any[]) => mockGetSession(...args),
      verifyOtp: (...args: any[]) => mockVerifyOtp(...args),
      signInWithPassword: vi.fn(),
      signOut: vi.fn(),
    },
    from: (table: string) => {
      if (table === "user_webauthn_credentials") {
        return {
          select: () => ({
            order: () => mockSelectCreds(),
          }),
          delete: () => ({
            eq: (...args: any[]) => mockDeleteCred(...args),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: () => Promise.resolve({ data: null, error: null }),
          }),
        }),
      };
    },
  },
}));

vi.mock("@/hooks/useAccessContext", () => ({
  clearAccessContextCache: () => mockClearAccessContextCache(),
  fetchAccessContext: (...args: any[]) => mockFetchAccessContext(...args),
}));

vi.mock("@/services/AnalyticsService", () => ({
  trackEvent: vi.fn(),
}));

vi.mock("@/services/LoggingService", () => ({
  logSystem: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

import Login from "@/pages/Login";
import BiometricsSettingsCard from "@/components/settings/BiometricsSettingsCard";

function mockPlatformBiometrics(supported = true) {
  Object.defineProperty(window, "PublicKeyCredential", {
    configurable: true,
    writable: true,
    value: {
      isUserVerifyingPlatformAuthenticatorAvailable: vi.fn().mockResolvedValue(supported),
    },
  });
}

describe("v1.20.0 — PWA WebAuthn / Passkeys Biometrics (Login, Config & Migration Contract)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockGetSession.mockResolvedValue({ data: { session: null } });
    mockVerifyOtp.mockResolvedValue({ data: { user: { id: "user-bio-1" } }, error: null });
    mockFetchAccessContext.mockResolvedValue({
      user_id: "user-bio-1",
      global_role: "usuario",
      is_cnpj: false,
      has_admin_access: false,
      memberships: [],
    });
    mockSelectCreds.mockResolvedValue({ data: [], error: null });
    mockDeleteCred.mockResolvedValue({ error: null });
  });

  it("1. Login.tsx remove definitivamente o aviso falso 'Biometria disponível no app instalado' e 'Receber link por SMS', e aciona WebAuthn + verifyOtp com redirecionamento", async () => {
    const loginSrc = fs.readFileSync(path.resolve(process.cwd(), "src/pages/Login.tsx"), "utf8");
    expect(loginSrc).not.toContain("Biometria disponível no app instalado");
    expect(loginSrc).not.toContain("Receber link por SMS");

    mockPlatformBiometrics(true);

    const enc = new TextEncoder();
    const fakeAssertion = {
      id: "cred-abc-123",
      rawId: enc.encode("raw-cred").buffer,
      type: "public-key",
      authenticatorAttachment: "platform",
      getClientExtensionResults: () => ({}),
      response: {
        clientDataJSON: enc.encode('{"challenge":"Y2hhbGxlbmdlLTEyMw"}').buffer,
        authenticatorData: enc.encode("auth-data").buffer,
        signature: enc.encode("sig-data").buffer,
        userHandle: enc.encode("user-bio-1").buffer,
      },
    };

    Object.defineProperty(navigator, "credentials", {
      configurable: true,
      value: {
        get: vi.fn().mockResolvedValue(fakeAssertion),
        create: vi.fn(),
      },
    });

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ ok: true, options: { challenge: "Y2hhbGxlbmdlLTEyMw", rpId: "ubtservicos.vercel.app" } }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          email: "fundador@ubt.com",
          token_hash: "hashed-magiclink-token-xyz",
        }),
      } as Response);

    render(
      <MemoryRouter initialEntries={["/login"]}>
        <Login />
      </MemoryRouter>,
    );

    expect(screen.queryByText(/Receber link por SMS/i)).toBeNull();
    expect(screen.getByTestId("login-biometrics-btn")).toBeTruthy();

    fireEvent.click(screen.getByTestId("login-biometrics-btn"));

    await waitFor(() => {
      expect(mockVerifyOtp).toHaveBeenCalledWith({
        token_hash: "hashed-magiclink-token-xyz",
        type: "magiclink",
      });
    });

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/sou-fundador", { replace: true });
    });

    expect(localStorage.getItem("ubt_biometric_credential_id")).toBe("cred-abc-123");
    expect(localStorage.getItem("ubt_biometric_email_hint")).toBe("fundador@ubt.com");
    fetchSpy.mockRestore();
  });

  it("2. Login.tsx exibe feedback amigável em português quando não há biometria cadastrada neste aparelho", async () => {
    mockPlatformBiometrics(true);

    const notAllowed = new Error("User cancelled or no credentials");
    notAllowed.name = "NotAllowedError";

    Object.defineProperty(navigator, "credentials", {
      configurable: true,
      value: {
        get: vi.fn().mockRejectedValue(notAllowed),
      },
    });

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, options: { challenge: "Y2hhbGxlbmdlLTEyMw" } }),
    } as Response);

    render(
      <MemoryRouter initialEntries={["/login"]}>
        <Login />
      </MemoryRouter>,
    );

    expect(screen.queryByText(/Receber link por SMS/i)).toBeNull();
    expect(screen.getByTestId("login-biometrics-btn")).toBeTruthy();

    fireEvent.click(screen.getByTestId("login-biometrics-btn"));

    await waitFor(() => {
      expect(
        screen.getByText(/Nenhuma biometria vinculada a este aparelho ainda/i),
      ).toBeTruthy();
    });

    fetchSpy.mockRestore();
  });

  it("3. BiometricsSettingsCard em Configurações permite ativar biometria neste aparelho e remover aparelho vinculado", async () => {
    mockPlatformBiometrics(true);
    mockGetSession.mockResolvedValue({
      data: {
        session: {
          access_token: "jwt-token-valid",
          user: { id: "user-bio-1", email: "fundador@ubt.com" },
        },
      },
    });
    mockSelectCreds.mockResolvedValue({
      data: [
        {
          id: "row-1",
          credential_id: "cred-old-1",
          device_name: "Android · Chrome",
          created_at: "2026-12-04T12:00:00Z",
          last_used_at: null,
        },
      ],
      error: null,
    });

    const enc = new TextEncoder();
    Object.defineProperty(navigator, "credentials", {
      configurable: true,
      value: {
        create: vi.fn().mockResolvedValue({
          id: "cred-new-2",
          rawId: enc.encode("raw-new-2").buffer,
          type: "public-key",
          authenticatorAttachment: "platform",
          getClientExtensionResults: () => ({}),
          response: {
            clientDataJSON: enc.encode('{"challenge":"cmVnLWNoYWxsZW5nZQ"}').buffer,
            attestationObject: enc.encode("att-obj").buffer,
            getTransports: () => ["internal"],
          },
        }),
      },
    });

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          options: {
            challenge: "cmVnLWNoYWxsZW5nZQ",
            user: { id: "dXNlci1iaW8tMQ", name: "fundador@ubt.com", displayName: "Fundador" },
            excludeCredentials: [],
          },
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          credential: {
            id: "row-2",
            credential_id: "cred-new-2",
            device_name: "iPhone · Safari",
            created_at: "2026-12-04T15:00:00Z",
            last_used_at: "2026-12-04T15:00:00Z",
          },
        }),
      } as Response);

    render(<BiometricsSettingsCard />);

    await waitFor(() => {
      expect(screen.getByTestId("config-biometrics-item-row-1")).toBeTruthy();
    });

    // Ativa biometria neste aparelho
    fireEvent.click(screen.getByTestId("config-activate-biometrics-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("config-biometrics-item-row-2")).toBeTruthy();
    });

    // Remove o aparelho antigo
    fireEvent.click(screen.getByTestId("config-remove-biometrics-btn-row-1"));
    await waitFor(() => {
      expect(mockDeleteCred).toHaveBeenCalledWith("id", "row-1");
      expect(screen.queryByTestId("config-biometrics-item-row-1")).toBeNull();
    });

    fetchSpy.mockRestore();
  });

  it("4. Contrato SQL da migration 20261204210000_pwa_webauthn_biometrics.sql e Edge Function webauthn-biometrics", () => {
    const sql = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/20261204210000_pwa_webauthn_biometrics.sql"),
      "utf8",
    );
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.user_webauthn_credentials");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.user_webauthn_challenges");
    expect(sql).toContain("ENABLE ROW LEVEL SECURITY");
    expect(sql).toContain("NOTIFY pgrst, 'reload schema'");

    const fnSrc = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/functions/webauthn-biometrics/index.ts"),
      "utf8",
    );
    expect(fnSrc).toContain("@simplewebauthn/server@13");
    expect(fnSrc).toContain("register-options");
    expect(fnSrc).toContain("register-verify");
    expect(fnSrc).toContain("login-options");
    expect(fnSrc).toContain("login-verify");
    expect(fnSrc).toContain("generateLink");
  });
});
