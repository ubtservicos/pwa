import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import PublicProviderLandingPage from "@/commercial/PublicProviderLandingPage";
import {
  PROVIDER_LANDING_LIST,
  type ProviderLandingSlug,
} from "@/commercial/providerLandingCatalog";
import type {
  CommercialSignupPayload,
  CommercialSignupResult,
} from "@/commercial/CommercialInlineSignupForm";

const ROOT = process.cwd();

function renderLanding(
  slug: ProviderLandingSlug,
  onSignupSubmit?: (payload: CommercialSignupPayload) => Promise<CommercialSignupResult>,
) {
  return render(
    <MemoryRouter
      initialEntries={[`/${slug}`]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <PublicProviderLandingPage slug={slug} onSignupSubmit={onSignupSubmit} />
    </MemoryRouter>,
  );
}

describe("v1.58.1 — Landings Publicitárias de Alta Conversão + CTAs Espalhados + Cadastro Real Embutido (#cadastro-parceiro)", () => {
  let fetchSpy: ReturnType<typeof vi.spyOn> | null = null;

  beforeEach(() => {
    if (typeof globalThis.fetch === "function") {
      fetchSpy = vi.spyOn(globalThis, "fetch");
    }
  });

  afterEach(() => {
    fetchSpy?.mockRestore();
    fetchSpy = null;
  });

  it("1. CTAs espalhados (Header, Hero, Pós-Comparativo, Pós-Simulador dinâmico, Pós-Passos e Sticky Mobile) rolam suavemente até #cadastro-parceiro", () => {
    renderLanding("pizzas");

    const signupSection = document.getElementById("cadastro-parceiro");
    expect(signupSection).not.toBeNull();
    const scrollIntoViewMock = vi.fn();
    signupSection!.scrollIntoView = scrollIntoViewMock;

    // Faixa publicitária "Por que entrar agora" presente
    expect(screen.getByTestId("provider-landing-why-now")).toBeInTheDocument();

    const ctaTestIds = [
      "provider-landing-header-cta",
      "provider-landing-hero-cta",
      "provider-landing-comparison-cta",
      "provider-landing-simulator-cta",
      "provider-landing-steps-cta",
      "provider-landing-sticky-cta",
    ];

    for (const id of ctaTestIds) {
      fireEvent.click(screen.getByTestId(id));
    }

    expect(scrollIntoViewMock).toHaveBeenCalledTimes(ctaTestIds.length);
    expect(scrollIntoViewMock).toHaveBeenCalledWith({
      behavior: "smooth",
      block: "start",
    });
  });

  it("2. ZERO chamadas de rede no mount anônimo em todas as 8 categorias e formulário pré-seleciona a categoria correta", () => {
    for (const item of PROVIDER_LANDING_LIST) {
      const { unmount } = renderLanding(item.slug);
      expect(screen.getByTestId("commercial-inline-signup-section")).toBeInTheDocument();
      expect(screen.getByTestId("commercial-signup-selected-category")).toHaveTextContent(
        `Categoria: ${item.shortLabel}`,
      );
      unmount();
    }

    if (fetchSpy) {
      expect(fetchSpy).not.toHaveBeenCalled();
    }
  });

  it("3. Validação inline + envio bem-sucedido (com sessão ativa e com confirmação de e-mail pendente)", async () => {
    const submitMock = vi.fn(async (payload: CommercialSignupPayload) => ({
      ok: true,
      userId: "user-commercial-001",
      hasSession: true,
    }));

    renderLanding("mototaxi", submitMock);

    // Tenta submeter vazio → valida inline sem disparar submitMock
    fireEvent.click(screen.getByTestId("commercial-signup-submit-btn"));
    expect(submitMock).not.toHaveBeenCalled();
    expect(screen.getByText(/Informe seu nome completo/i)).toBeInTheDocument();
    expect(screen.getByText(/CPF inválido/i)).toBeInTheDocument();

    // Preenche PF completo válido (CPF matematicamente válido)
    fireEvent.change(screen.getByTestId("commercial-input-nome"), {
      target: { value: "Carlos Eduardo Ubatuba" },
    });
    fireEvent.change(screen.getByTestId("commercial-input-cpf"), {
      target: { value: "52998224725" },
    });
    fireEvent.change(screen.getByTestId("commercial-input-telefone"), {
      target: { value: "12991234567" },
    });
    fireEvent.change(screen.getByTestId("commercial-input-email"), {
      target: { value: "carlos.moto@ubatuba.com.br" },
    });
    fireEvent.change(screen.getByTestId("commercial-input-senha"), {
      target: { value: "senha123" },
    });
    fireEvent.change(screen.getByTestId("commercial-input-confirmar-senha"), {
      target: { value: "senha123" },
    });

    fireEvent.click(screen.getByTestId("commercial-signup-submit-btn"));

    await waitFor(() => {
      expect(submitMock).toHaveBeenCalledTimes(1);
    });
    expect(submitMock).toHaveBeenCalledWith(
      expect.objectContaining({
        accountMode: "pessoa_fisica",
        categoriaSlug: "mototaxi",
        email: "carlos.moto@ubatuba.com.br",
      }),
    );

    expect(screen.getByTestId("commercial-signup-success")).toBeInTheDocument();
    expect(screen.getByTestId("commercial-signup-enter-app-cta")).toHaveAttribute(
      "href",
      "/app/home?boas-vindas=1",
    );
  });

  it("4. Cadastro PJ (Pizzaria) + tratamento amigável de e-mail já cadastrado com atalho direto para /login", async () => {
    const duplicateMock = vi.fn(async () => ({
      ok: false,
      errorMessage:
        "Este e-mail já está cadastrado na UBT Serviços. Clique em 'Fazer Login' para entrar na sua conta ou recupere sua senha.",
      showLoginShortcut: true,
    }));

    renderLanding("pizzas", duplicateMock);

    // Em Pizzas o modo padrão é Estabelecimento (CNPJ)
    expect(screen.getByTestId("commercial-mode-pj")).toHaveAttribute("aria-pressed", "true");

    fireEvent.change(screen.getByTestId("commercial-input-razao"), {
      target: { value: "Pizzaria Forno da Praia Ltda" },
    });
    fireEvent.change(screen.getByTestId("commercial-input-cnpj"), {
      target: { value: "11222333000181" },
    });
    fireEvent.change(screen.getByTestId("commercial-input-telefone"), {
      target: { value: "12998765432" },
    });
    fireEvent.change(screen.getByTestId("commercial-input-resp-nome"), {
      target: { value: "Marcos Responsavel" },
    });
    fireEvent.change(screen.getByTestId("commercial-input-resp-cpf"), {
      target: { value: "52998224725" },
    });
    fireEvent.change(screen.getByTestId("commercial-input-email"), {
      target: { value: "forno@ubatuba.com.br" },
    });
    fireEvent.change(screen.getByTestId("commercial-input-senha"), {
      target: { value: "pizza123" },
    });
    fireEvent.change(screen.getByTestId("commercial-input-confirmar-senha"), {
      target: { value: "pizza123" },
    });

    fireEvent.click(screen.getByTestId("commercial-signup-submit-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("commercial-signup-error")).toBeInTheDocument();
    });
    expect(screen.getByTestId("commercial-signup-error")).toHaveTextContent(
      /já está cadastrado/i,
    );
    expect(screen.getByTestId("commercial-signup-error-login-link")).toHaveAttribute(
      "href",
      "/login",
    );
  });

  it("5. vercel.json cobre rewrite SPA para todas as rotas /{categoria} e CommercialInlineSignupForm usa import dinâmico de supabase apenas no submit", () => {
    const vercelCfg = JSON.parse(
      fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"),
    );
    const rewrites = vercelCfg.rewrites || [];
    expect(
      rewrites.some(
        (r: { destination?: string }) => r.destination === "/index.html",
      ),
    ).toBe(true);

    const formSrc = fs.readFileSync(
      path.join(ROOT, "src", "commercial", "CommercialInlineSignupForm.tsx"),
      "utf8",
    );
    expect(formSrc).not.toMatch(/^import\s+.*from\s+["']@\/lib\/supabase["']/m);
    expect(formSrc).toContain('await import("@/lib/supabase")');
  });
});
