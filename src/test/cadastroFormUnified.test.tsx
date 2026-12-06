import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";

const { mockRpc, mockFrom, mockSignUp, mockSonnerToast } = vi.hoisted(() => ({
  mockRpc: vi.fn(),
  mockFrom: vi.fn(),
  mockSignUp: vi.fn(),
  mockSonnerToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: mockRpc,
    from: mockFrom,
    auth: {
      signUp: mockSignUp,
      signInWithPassword: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      getUser: vi.fn().mockResolvedValue({ data: { user: null } }),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
    },
  },
}));

vi.mock("sonner", () => ({
  toast: mockSonnerToast,
}));

vi.mock("react-confetti", () => ({
  default: () => null,
}));

vi.mock("canvas-confetti", () => ({
  default: vi.fn(),
}));

vi.mock("@/services/AnalyticsService", () => ({
  trackEvent: vi.fn(),
}));

vi.mock("@/services/LoggingService", () => ({
  logSystem: vi.fn(),
}));

import { CadastroForm } from "@/components/CadastroForm";
import Index from "@/pages/Index";
import Cadastro from "@/pages/Cadastro";
import SaibaMaisPage from "@/pages/SaibaMaisPage";
import { PENDING_REF_STORAGE_KEY } from "@/lib/referralLink";

function makeQueryChain(result: { data?: any; error?: any } = { data: null, error: null }) {
  const chain: any = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    insert: vi.fn(() => chain),
    upsert: vi.fn(() => chain),
    update: vi.fn(() => chain),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    then: (resolve: any, reject?: any) => Promise.resolve(result).then(resolve, reject),
  };
  return chain;
}

describe("Componente Canônico Unificado <CadastroForm /> (v1.13.1)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    localStorage.clear();
    window.scrollTo = vi.fn();
  });

  it("1. Index.tsx, Cadastro.tsx e SaibaMaisPage.tsx renderizam o mesmo <CadastroForm /> sem formulário legado", () => {
    mockRpc.mockResolvedValue({ data: null, error: null });

    // Home (Index.tsx)
    const { unmount: unmountHome } = render(
      <MemoryRouter initialEntries={["/"]}>
        <Index />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("cadastro-form-root")).toBeInTheDocument();
    expect(screen.getByTestId("cadastro-tab-pessoa-fisica")).toBeInTheDocument();
    expect(screen.getByTestId("cadastro-tab-estabelecimento")).toBeInTheDocument();
    expect(screen.getByTestId("cadastro-tab-associacao")).toBeInTheDocument();
    expect(screen.queryByText("Associação / ONG")).not.toBeInTheDocument();
    expect(screen.queryByText(/Morador \/ Turista/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Associação B2B/i)).not.toBeInTheDocument();
    unmountHome();

    // Página /cadastro (Cadastro.tsx)
    const { unmount: unmountCadastro } = render(
      <MemoryRouter initialEntries={["/cadastro"]}>
        <Cadastro />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("cadastro-form-root")).toBeInTheDocument();
    expect(screen.getByTestId("cadastro-tab-estabelecimento")).toBeInTheDocument();
    expect(screen.getByTestId("cadastro-tab-associacao")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Seu nome completo")).toBeInTheDocument();
    expect(screen.queryByText("Associação / ONG")).not.toBeInTheDocument();
    expect(screen.queryByText(/Morador \/ Turista/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Associação B2B/i)).not.toBeInTheDocument();
    unmountCadastro();

    // Página /saiba-mais (SaibaMaisPage.tsx)
    render(
      <MemoryRouter initialEntries={["/saiba-mais"]}>
        <SaibaMaisPage />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("cadastro-form-root")).toBeInTheDocument();
    expect(screen.getByTestId("cadastro-tab-estabelecimento")).toBeInTheDocument();
    expect(screen.getByTestId("cadastro-tab-associacao")).toBeInTheDocument();
    expect(screen.queryByText("Associação / ONG")).not.toBeInTheDocument();
    expect(screen.queryByText(/Associação B2B/i)).not.toBeInTheDocument();
  });

  it("2. <CadastroForm initialRefSlug='pedro-maroso' /> resolve convite, exibe selo e persiste padrinho_id ao submeter", async () => {
    const padrinhoUuid = "15289852-4b7c-48ab-b3b6-aed672e5c68f";
    const waitlistUpsertSpy = vi.fn(() =>
      makeQueryChain({
        data: [{ id: "wl-pedro-1", nome: "João Caiçara", email: "joao@ubatuba.app" }],
        error: null,
      }),
    );
    const usuariosUpsertSpy = vi.fn(() => makeQueryChain({ data: null, error: null }));
    const onSuccessSpy = vi.fn();

    sessionStorage.setItem(PENDING_REF_STORAGE_KEY, "pedro-maroso");

    mockRpc.mockResolvedValue({
      data: {
        found: true,
        allowed: true,
        padrinho_id: padrinhoUuid,
        canonical_slug: "pedro-maroso",
        display_name: "Pedro Maroso",
      },
      error: null,
    });
    mockSignUp.mockResolvedValue({
      data: { user: { id: "auth-user-999" } },
      error: null,
    });
    mockFrom.mockImplementation((table: string) => {
      if (table === "waitlist") {
        const ch = makeQueryChain({ data: [{ id: "wl-pedro-1" }], error: null });
        ch.insert = waitlistUpsertSpy;
        return ch;
      }
      if (table === "usuarios") {
        const ch = makeQueryChain({ data: null, error: null });
        ch.upsert = usuariosUpsertSpy;
        return ch;
      }
      return makeQueryChain();
    });

    const { container } = render(
      <MemoryRouter initialEntries={["/qualquer-landing"]}>
        <Routes>
          <Route
            path="/qualquer-landing"
            element={<CadastroForm initialRefSlug="pedro-maroso" variant="standalone" onSuccess={onSuccessSpy} />}
          />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      const badge = screen.getByTestId("cadastro-referral-badge");
      expect(badge).toHaveTextContent(/Convite de/i);
      expect(badge).toHaveTextContent(/Pedro Maroso/i);
      expect(badge).toHaveTextContent(/@pedro-maroso/i);
    });

    fireEvent.change(screen.getByPlaceholderText("Seu nome completo"), { target: { value: "João Caiçara" } });
    fireEvent.change(screen.getByPlaceholderText("000.000.000-00"), { target: { value: "52998224725" } });
    fireEvent.change(screen.getByPlaceholderText("(12) 99999-9999"), { target: { value: "(12) 99777-8899" } });
    fireEvent.change(screen.getByPlaceholderText("seu.email@exemplo.com"), { target: { value: "joao@ubatuba.app" } });
    fireEvent.change(screen.getByPlaceholderText("Mínimo 6 caracteres"), { target: { value: "Senha123!" } });
    fireEvent.change(screen.getByPlaceholderText("Repita sua senha"), { target: { value: "Senha123!" } });

    const submitBtn = container.querySelector('button[type="submit"]') as HTMLButtonElement;
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(waitlistUpsertSpy).toHaveBeenCalledWith(
        expect.objectContaining({ padrinho_id: padrinhoUuid, origem: "indicacao" }),
      );
      expect(usuariosUpsertSpy).toHaveBeenCalledWith(
        expect.objectContaining({ id: "auth-user-999", padrinho_id: padrinhoUuid }),
        { onConflict: "id" },
      );
      expect(onSuccessSpy).toHaveBeenCalledWith({
        userId: "auth-user-999",
        padrinhoId: padrinhoUuid,
        canonicalSlug: "pedro-maroso",
      });
    });

    expect(sessionStorage.getItem(PENDING_REF_STORAGE_KEY)).toBeNull();
  });

  it("3. Quando allowed === false, <CadastroForm /> oculta o selo, permite cadastro e grava padrinho_id = null", async () => {
    const waitlistUpsertSpy = vi.fn(() =>
      makeQueryChain({
        data: [{ id: "wl-disabled-1", nome: "Ana Praia", email: "ana@ubatuba.app" }],
        error: null,
      }),
    );
    const usuariosUpsertSpy = vi.fn(() => makeQueryChain({ data: null, error: null }));

    mockRpc.mockResolvedValue({
      data: {
        found: true,
        allowed: false,
        padrinho_id: null,
        canonical_slug: "cocoecia",
        display_name: "Côco & Cia",
      },
      error: null,
    });
    mockSignUp.mockResolvedValue({
      data: { user: { id: "auth-user-disabled" } },
      error: null,
    });
    mockFrom.mockImplementation((table: string) => {
      if (table === "waitlist") {
        const ch = makeQueryChain({ data: [{ id: "wl-disabled-1" }], error: null });
        ch.insert = waitlistUpsertSpy;
        return ch;
      }
      if (table === "usuarios") {
        const ch = makeQueryChain({ data: null, error: null });
        ch.upsert = usuariosUpsertSpy;
        return ch;
      }
      return makeQueryChain();
    });

    const { container } = render(
      <MemoryRouter initialEntries={["/cadastro?ref=cocoecia"]}>
        <Routes>
          <Route path="/cadastro" element={<Cadastro />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("resolve_referral_slug_details", { p_slug: "cocoecia" });
    });
    expect(screen.queryByTestId("cadastro-referral-badge")).not.toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText("Seu nome completo"), { target: { value: "Ana Praia" } });
    fireEvent.change(screen.getByPlaceholderText("000.000.000-00"), { target: { value: "52998224725" } });
    fireEvent.change(screen.getByPlaceholderText("(12) 99999-9999"), { target: { value: "(12) 99666-5544" } });
    fireEvent.change(screen.getByPlaceholderText("seu.email@exemplo.com"), { target: { value: "ana@ubatuba.app" } });
    fireEvent.change(screen.getByPlaceholderText("Mínimo 6 caracteres"), { target: { value: "Senha123!" } });
    fireEvent.change(screen.getByPlaceholderText("Repita sua senha"), { target: { value: "Senha123!" } });

    const submitBtn = container.querySelector('button[type="submit"]') as HTMLButtonElement;
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(waitlistUpsertSpy).toHaveBeenCalledWith(
        expect.objectContaining({ padrinho_id: null, origem: "direto" }),
      );
      expect(usuariosUpsertSpy).toHaveBeenCalledWith(
        expect.objectContaining({ id: "auth-user-disabled", padrinho_id: null }),
        { onConflict: "id" },
      );
    });
  });
});
