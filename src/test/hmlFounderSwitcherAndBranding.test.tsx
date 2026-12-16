import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const { invokeMock, verifyOtpMock, navigateMock, fetchAccessContextMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  verifyOtpMock: vi.fn(),
  navigateMock: vi.fn(),
  fetchAccessContextMock: vi.fn(),
}));

vi.mock("react-router-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router-dom")>();
  return {
    ...actual,
    useNavigate: () => navigateMock,
  };
});

vi.mock("@/lib/supabase", () => ({
  supabase: {
    functions: {
      invoke: invokeMock,
    },
    auth: {
      verifyOtp: verifyOtpMock,
    },
  },
}));

vi.mock("@/hooks/useAccessContext", () => ({
  clearAccessContextCache: vi.fn(),
  fetchAccessContext: fetchAccessContextMock,
}));

vi.mock("@/hooks/useActivationStatus", () => ({
  clearActivationStatusCache: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

import {
  HML_FOUNDER_EMAIL,
  HML_PROJECT_REF,
  PROD_PROJECT_REF,
  isHomologacaoEnv,
  isHmlFounderSwitcherEnabled,
  getStoredFounderSwitchToken,
  setStoredFounderSwitchToken,
  setStoredActiveHmlPersonaEmail,
} from "@/lib/hmlOnlyGate";
import { HML_PERSONAS_REGISTRY, HML_ALLOWED_PERSONA_EMAILS } from "@/lib/hmlPersonasRegistry";
import { HmlPersonaSwitcherModal } from "@/components/hml/HmlPersonaSwitcherModal";
import { UbtSplashScreen } from "@/components/app/UbtSplashLogo";
import { FEEDBACK_APP_VERSION, FEEDBACK_SW_VERSION } from "@/lib/feedbackContextTracker";

const HML_ENV = {
  supabaseUrl: `https://${HML_PROJECT_REF}.supabase.co`,
  hostname: "ubt-homologacao.vercel.app",
};

const PROD_ENV = {
  supabaseUrl: `https://${PROD_PROJECT_REF}.supabase.co`,
  hostname: "ubtservicos.com.br",
};

describe("v1.50.0 — Seletor de 14 Personas do Fundador & Branding Exclusivo HML (Fail-Closed)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setStoredFounderSwitchToken(null);
    setStoredActiveHmlPersonaEmail(null);
  });

  it("1. Fail-closed gate: bloqueia estritamente em Produção (URL ou domínio) mesmo para o fundador e mesmo com token", () => {
    expect(isHomologacaoEnv(PROD_ENV)).toBe(false);
    expect(isHmlFounderSwitcherEnabled(HML_FOUNDER_EMAIL, PROD_ENV)).toBe(false);
    expect(
      isHmlFounderSwitcherEnabled(HML_FOUNDER_EMAIL, {
        supabaseUrl: `https://${HML_PROJECT_REF}.supabase.co`,
        hostname: "ubtservicos.vercel.app",
        hasFounderSwitchToken: true,
      }),
    ).toBe(false);
    expect(
      isHmlFounderSwitcherEnabled(HML_FOUNDER_EMAIL, {
        supabaseUrl: `https://${HML_PROJECT_REF}.supabase.co`,
        hostname: "app.ubtservicos.com.br",
        hasFounderSwitchToken: true,
      }),
    ).toBe(false);
    expect(
      isHmlFounderSwitcherEnabled(HML_FOUNDER_EMAIL, {
        supabaseUrl: "",
        hostname: "localhost",
        hasFounderSwitchToken: true,
      }),
    ).toBe(false);

    // Em HML: não-fundador sem token é bloqueado
    expect(isHomologacaoEnv(HML_ENV)).toBe(true);
    expect(isHmlFounderSwitcherEnabled("hml.cliente@ubt.com.br", HML_ENV)).toBe(false);

    // Em HML: fundador ou sessão originada pelo fundador com token é liberada
    expect(isHmlFounderSwitcherEnabled(HML_FOUNDER_EMAIL, HML_ENV)).toBe(true);
    expect(
      isHmlFounderSwitcherEnabled("hml.cliente@ubt.com.br", {
        ...HML_ENV,
        hasFounderSwitchToken: true,
      }),
    ).toBe(true);
  });

  it("2. Registry oficial contém exatamente as 14 personas numeradas 1..14 começando por fepasantander@gmail.com", () => {
    expect(HML_PERSONAS_REGISTRY).toHaveLength(14);
    expect(HML_ALLOWED_PERSONA_EMAILS).toHaveLength(14);
    expect(new Set(HML_ALLOWED_PERSONA_EMAILS).size).toBe(14);
    expect(HML_PERSONAS_REGISTRY[0].order).toBe(1);
    expect(HML_PERSONAS_REGISTRY[0].email).toBe(HML_FOUNDER_EMAIL);
    expect(HML_PERSONAS_REGISTRY[13].order).toBe(14);
    expect(HML_PERSONAS_REGISTRY[13].email).toBe("hml.pj.sem.vinculo@ubt.com.br");
  });

  it("3. HmlPersonaSwitcherModal NÃO renderiza em Produção, mas renderiza todas as 14 personas em HML e executa troca via magiclink OTP", async () => {
    const onClose = vi.fn();

    // Em Produção retorna null mesmo com isOpen=true e e-mail do fundador
    const { container: prodContainer } = render(
      <MemoryRouter>
        <HmlPersonaSwitcherModal
          isOpen
          onClose={onClose}
          currentEmail={HML_FOUNDER_EMAIL}
          currentName="Felipe"
          envOverride={PROD_ENV}
        />
      </MemoryRouter>,
    );
    expect(prodContainer.firstChild).toBeNull();

    // Em HML renderiza as 14 personas + botão Ir para Config > Perfil
    invokeMock.mockResolvedValue({
      data: {
        ok: true,
        token_hash: "hml_otp_hash_mock_123456",
        target_email: "hml.cliente@ubt.com.br",
        founder_switch_token: "signed_founder_token_payload_abcdef1234567890",
      },
      error: null,
    });
    verifyOtpMock.mockResolvedValue({ data: { session: {} }, error: null });
    fetchAccessContextMock.mockResolvedValue({
      userId: "u-3",
      email: "hml.cliente@ubt.com.br",
      role: "usuario",
      isSuperAdmin: false,
      isAdmin: false,
      isCnpj: false,
      estabelecimentoMemberships: [],
      associationMemberships: [],
    });

    render(
      <MemoryRouter>
        <HmlPersonaSwitcherModal
          isOpen
          onClose={onClose}
          currentEmail={HML_FOUNDER_EMAIL}
          currentName="Felipe"
          envOverride={HML_ENV}
        />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("hml-persona-switcher-modal")).toBeInTheDocument();
    expect(screen.getByTestId("hml-switcher-go-perfil-btn")).toBeInTheDocument();
    expect(screen.getByTestId("hml-persona-item-1")).toBeInTheDocument();
    expect(screen.getByTestId("hml-persona-item-14")).toBeInTheDocument();

    // Filtro de busca funciona
    fireEvent.change(screen.getByTestId("hml-switcher-search-input"), {
      target: { value: "hml.cliente" },
    });
    expect(screen.getByTestId("hml-persona-item-3")).toBeInTheDocument();
    expect(screen.queryByTestId("hml-persona-item-14")).not.toBeInTheDocument();

    // Clique na persona #3 chama Edge Function + verifyOtp + grava founder_switch_token
    fireEvent.click(screen.getByTestId("hml-persona-item-3"));

    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("hml-persona-switcher", {
        body: {
          target_email: "hml.cliente@ubt.com.br",
          founder_switch_token: undefined,
        },
      });
      expect(verifyOtpMock).toHaveBeenCalledWith({
        token_hash: "hml_otp_hash_mock_123456",
        type: "magiclink",
      });
      expect(getStoredFounderSwitchToken()).toBe(
        "signed_founder_token_payload_abcdef1234567890",
      );
      expect(onClose).toHaveBeenCalled();
      expect(navigateMock).toHaveBeenCalledWith("/app/home", { replace: true });
    });
  });

  it("4. UbtSplashScreen exibe selo HOMOLOGAÇÃO e anel âmbar SOMENTE em HML (nunca em Produção)", () => {
    const { rerender } = render(<UbtSplashScreen envOverride={PROD_ENV} />);
    expect(screen.queryByTestId("ubt-splash-hml-badge")).not.toBeInTheDocument();
    expect(screen.getByTestId("ubt-splash-circle").className).not.toContain("ring-amber-500");

    rerender(<UbtSplashScreen envOverride={HML_ENV} />);
    expect(screen.getByTestId("ubt-splash-hml-badge")).toBeInTheDocument();
    expect(screen.getByTestId("ubt-splash-hml-badge")).toHaveTextContent("HOMOLOGAÇÃO");
    expect(screen.getByTestId("ubt-splash-circle").className).toContain("ring-amber-500");
  });

  it("5. Contratos estáticos de isolamento HML-only, zero personas em migrations, branding HML e SW v80", () => {
    // 5a. Script de seed falha fechado em Produção
    const seedSrc = readFileSync(
      resolve(process.cwd(), "scripts/hml/seed-hml-personas.mjs"),
      "utf-8",
    );
    expect(seedSrc).toContain(HML_PROJECT_REF);
    expect(seedSrc).toContain(PROD_PROJECT_REF);
    expect(seedSrc).toContain("process.exit(1)");

    // 5b. Edge Function falha fechada em Produção e usa allowlist + magiclink
    const edgeSrc = readFileSync(
      resolve(process.cwd(), "supabase/functions/hml-persona-switcher/index.ts"),
      "utf-8",
    );
    expect(edgeSrc).toContain(HML_PROJECT_REF);
    expect(edgeSrc).toContain(PROD_PROJECT_REF);
    expect(edgeSrc).toContain("403");
    expect(edgeSrc).toContain("generateLink");
    expect(edgeSrc).toContain("magiclink");

    // 5c. NENHUMA migration SQL insere personas HML
    const migrationsDir = resolve(process.cwd(), "supabase/migrations");
    for (const file of readdirSync(migrationsDir)) {
      if (!file.endsWith(".sql")) continue;
      const sql = readFileSync(resolve(migrationsDir, file), "utf-8");
      expect(sql).not.toContain("hml.admin@ubt.com.br");
      expect(sql).not.toContain("hml.cliente@ubt.com.br");
      expect(sql).not.toContain("hml.mototaxi@ubt.com.br");
      expect(sql).not.toContain("hml.pj.sem.vinculo@ubt.com.br");
    }

    // 5d. Manifest e ícones HML existem
    expect(existsSync(resolve(process.cwd(), "public/manifest-hml.json"))).toBe(true);
    expect(existsSync(resolve(process.cwd(), "public/icons/icon-hml-192.png"))).toBe(true);
    expect(existsSync(resolve(process.cwd(), "public/icons/icon-hml-512.png"))).toBe(true);
    expect(existsSync(resolve(process.cwd(), "public/icons/apple-touch-icon-hml.png"))).toBe(true);

    const manifestHml = JSON.parse(
      readFileSync(resolve(process.cwd(), "public/manifest-hml.json"), "utf-8"),
    );
    expect(manifestHml.name).toBe("UBT Homologação");
    expect(manifestHml.short_name).toBe("UBT HML");
    expect(manifestHml.theme_color).toBe("#F59E0B");

    // 5e. vite.config.ts condiciona branding HML estritamente ao ref HML
    const viteSrc = readFileSync(resolve(process.cwd(), "vite.config.ts"), "utf-8");
    expect(viteSrc).toContain(HML_PROJECT_REF);
    expect(viteSrc).toContain(PROD_PROJECT_REF);
    expect(viteSrc).toContain("manifest-hml.json");

    // 5f. AppHome.tsx integra avatar com isHmlFounderSwitcherEnabled e preserva fallback /app/config/perfil
    const appHomeSrc = readFileSync(resolve(process.cwd(), "src/pages/AppHome.tsx"), "utf-8");
    expect(appHomeSrc).toContain("isHmlFounderSwitcherEnabled");
    expect(appHomeSrc).toContain("openHmlPersonaSwitcherModal");
    expect(appHomeSrc).toContain('navigate("/app/config/perfil")');

    // 5g. SW v80 e tracker sincronizados
    const swSrc = readFileSync(resolve(process.cwd(), "public/sw.js"), "utf-8");
    const htmlSrc = readFileSync(resolve(process.cwd(), "index.html"), "utf-8");
    expect(swSrc).toContain("ubt-v80-prod-20261216");
    expect(htmlSrc).toContain("sw.js?v=20261216_v80");
    expect(FEEDBACK_APP_VERSION).toBe("v1.50.0");
    expect(FEEDBACK_SW_VERSION).toBe("v80");
  });
});
