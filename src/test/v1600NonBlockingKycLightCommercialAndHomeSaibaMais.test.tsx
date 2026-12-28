import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import PublicProviderLandingPage, {
  COMMERCIAL_THEME_STORAGE_KEY,
} from "@/commercial/PublicProviderLandingPage";
import { PROVIDER_LANDING_LIST } from "@/commercial/providerLandingCatalog";
import { ProviderKycDocumentsCard } from "@/components/provider/ProviderKycDocumentsCard";
import Index from "@/pages/Index";
import { FEEDBACK_APP_VERSION, FEEDBACK_SW_VERSION } from "@/lib/feedbackContextTracker";

const ROOT = path.resolve(__dirname, "../..");
const readRel = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

describe("v1.60.0 — KYC Não-Impeditivo, Documentos Simplificados, Páginas Comerciais Light Default e Saiba Mais na Home /", () => {
  beforeEach(() => {
    try {
      window.localStorage.removeItem(COMMERCIAL_THEME_STORAGE_KEY);
    } catch {
      // ignore
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("1. Migration 20261227010000 é 100% DDL pura, remove travas kyc_status='approved' e preserva bloqueio disciplinar do Admin", () => {
    const sql = readRel("supabase/migrations/20261227010000_non_blocking_kyc_all_categories.sql");

    // 100% DDL pura — zero seeds
    expect(sql).not.toMatch(/INSERT\s+INTO\s+public\.(usuarios|diarista_perfis|prestador_|barco_)/i);

    // Helper de bloqueio disciplinar do Admin preservado
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.is_provider_account_allowed");
    expect(sql).toContain("'blocked', 'banned', 'suspended', 'inactive'");

    // Desbloqueio de RLS/RPCs em todas as verticais
    expect(sql).toContain("ambulante_sessions_insert_approved_or_admin");
    expect(sql).toContain("diarista_perfis_update_owner_or_admin");
    expect(sql).toContain("guard_diarista_kyc_self_escalation");
    expect(sql).toContain("create_diarista_agendamento");
    expect(sql).toContain("barco_embarcacoes_select_public_or_owner_admin");
    expect(sql).toContain("prestador_pizza_select_own_admin_or_public_online");
    expect(sql).toContain("prestador_adega_select_own_admin_or_public_online");
    expect(sql).toContain("get_home_online_provider_counts");
    expect(sql).toContain("NOTIFY pgrst, 'reload schema'");
  });

  it("2. Vitrines e painéis operacionais não bloqueiam prestadores com kyc_status='pending' (preservando bloqueio disciplinar Admin)", () => {
    for (const file of [
      "src/pages/PizzasDiscoveryPage.tsx",
      "src/pages/AdegasDiscoveryPage.tsx",
      "src/pages/BarcosDiscoveryPage.tsx",
      "src/pages/AmbulantesDiscoveryPage.tsx",
      "src/pages/AmbulantesCategoriaAmbulantesPage.tsx",
      "src/pages/DiaristasBuscaPage.tsx",
    ]) {
      const src = readRel(file);
      expect(src, `${file} não deve filtrar .eq("kyc_status", "approved")`).not.toContain(
        '.eq("kyc_status", "approved")',
      );
    }

    const motoOnline = readRel("src/pages/PrestadorMototaxiOnline.tsx");
    const carroOnline = readRel("src/pages/PrestadorCarroOnline.tsx");
    const ambOnline = readRel("src/pages/AmbulantesOnlinePage.tsx");
    const diaAgenda = readRel("src/pages/DiaristaAgendaPage.tsx");

    expect(motoOnline).not.toContain('if (user.kycStatus === "pending"');
    expect(motoOnline).toContain("isAdminBlocked");
    expect(carroOnline).not.toContain('if (user.carroKycStatus === "pending")');
    expect(carroOnline).toContain("isAdminBlocked");
    expect(ambOnline).not.toContain("Seu cadastro KYC de Ambulante precisa estar aprovado");
    expect(diaAgenda).not.toContain("Seu cadastro KYC de Diarista precisa estar aprovado");
  });

  it("3. ProviderKycDocumentsCard solicita estritamente CNH (ou Arrais Amador / CFAQ-MAC em Barcos) + Foto segurando a habilitação, ambos opcionais", () => {
    // Modo geral (CNH + Selfie segurando a habilitação)
    const { unmount } = render(<ProviderKycDocumentsCard category="mototaxi" />);
    expect(screen.getByTestId("provider-kyc-documents-card")).toHaveAttribute("data-nautical", "false");
    expect(screen.getByTestId("provider-kyc-optional-notice").textContent).toContain(
      "O envio de documentos é opcional neste momento",
    );
    expect(screen.getByText(/CNH \(Carteira Nacional de Habilitação\)/i)).toBeTruthy();
    expect(screen.getByText(/Foto segurando a habilitação/i)).toBeTruthy();
    expect(screen.queryByTestId("provider-kyc-nautical-type-arrais")).toBeNull();
    expect(screen.getByTestId("provider-kyc-doc-habilitacao-input")).toBeTruthy();
    expect(screen.getByTestId("provider-kyc-doc-selfie-input")).toBeTruthy();
    unmount();

    // Modo Barcos (Arrais Amador | CFAQ-MAC + Selfie segurando a habilitação)
    render(<ProviderKycDocumentsCard category="barcos" />);
    expect(screen.getByTestId("provider-kyc-documents-card")).toHaveAttribute("data-nautical", "true");
    const arraisBtn = screen.getByTestId("provider-kyc-nautical-type-arrais");
    const cfaqBtn = screen.getByTestId("provider-kyc-nautical-type-cfaq");
    expect(arraisBtn.textContent).toContain("Arrais Amador");
    expect(cfaqBtn.textContent).toContain("CFAQ-MAC");
    fireEvent.click(cfaqBtn);
    expect(screen.getByText(/Habilitação Náutica \(CFAQ-MAC\)/i)).toBeTruthy();
    expect(screen.getByText(/Foto segurando a habilitação/i)).toBeTruthy();
  });

  it("4. Todas as 8 páginas publicitárias (/{categoria}) abrem em modo Light por padrão, alternam para Dark no toggle e fazem zero fetch no load anônimo", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    for (const item of PROVIDER_LANDING_LIST) {
      window.localStorage.removeItem(COMMERCIAL_THEME_STORAGE_KEY);
      const { unmount } = render(
        <MemoryRouter initialEntries={[`/${item.slug}`]}>
          <PublicProviderLandingPage slug={item.slug} />
        </MemoryRouter>,
      );

      const root = screen.getByTestId(`public-provider-landing-${item.slug}`);
      expect(root).toHaveAttribute("data-commercial-theme", "light");
      expect(screen.getByTestId("commercial-hero-illustration")).toHaveAttribute("data-theme", "light");
      expect(screen.getByTestId("provider-landing-comparison-table")).toBeTruthy();
      expect(screen.getByTestId("provider-landing-profit-simulator")).toBeTruthy();
      expect(screen.getByTestId("commercial-inline-signup-form")).toBeTruthy();

      // Alterna para Dark e volta para Light via botão discreto no header
      const toggleBtn = screen.getByTestId("commercial-theme-toggle");
      fireEvent.click(toggleBtn);
      expect(root).toHaveAttribute("data-commercial-theme", "dark");
      expect(window.localStorage.getItem(COMMERCIAL_THEME_STORAGE_KEY)).toBe("dark");

      fireEvent.click(toggleBtn);
      expect(root).toHaveAttribute("data-commercial-theme", "light");
      expect(window.localStorage.getItem(COMMERCIAL_THEME_STORAGE_KEY)).toBe("light");

      unmount();
    }

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("5. Home principal (/) renderiza link discreto Saiba mais em todas as 8 categorias apontando para /{slug}", () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <Index />
      </MemoryRouter>,
    );

    const expectedSlugs = [
      "pizzas",
      "adegas",
      "barcos",
      "ambulantes",
      "mototaxi",
      "carros",
      "diaristas",
      "entregadores",
    ];

    for (const slug of expectedSlugs) {
      const link = screen.getByTestId(`home-category-saiba-mais-${slug}`);
      expect(link.tagName).toBe("A");
      expect(link.getAttribute("href")).toBe(`/${slug}`);
      expect(link.textContent).toContain("Saiba mais");
    }

    const indexSrc = readRel("src/pages/Index.tsx");
    expect(indexSrc).toContain("e.stopPropagation()");
  });

  it("6. Service Worker v107, index.html e FEEDBACK_APP_VERSION/SW_VERSION estão sincronizados em v1.60.0 / v107", () => {
    const swSrc = readRel("public/sw.js");
    const htmlSrc = readRel("index.html");

    expect(swSrc).toContain("ubt-v107-prod-20261228");
    expect(htmlSrc).toContain("/sw.js?v=20261228_v107");
    expect(FEEDBACK_APP_VERSION).toBe("v1.60.0");
    expect(FEEDBACK_SW_VERSION).toBe("v107");
  });
});
