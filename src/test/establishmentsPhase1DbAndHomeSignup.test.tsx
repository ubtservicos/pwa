import fs from "node:fs";
import path from "node:path";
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

describe("v1.33.0 — Classe Estabelecimentos (PJ) Fase 1: DB + Formulário Home em 3 Abas + Apadrinhamento", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    localStorage.clear();
    window.scrollTo = vi.fn();
  });

  it("1. Renderiza exatamente 3 abas (Pessoa Física, Estabelecimentos, Associações) e elimina 'Associação / ONG'", () => {
    mockRpc.mockResolvedValue({ data: null, error: null });

    render(
      <MemoryRouter initialEntries={["/"]}>
        <CadastroForm variant="embedded" />
      </MemoryRouter>,
    );

    const tabPf = screen.getByTestId("cadastro-tab-pessoa-fisica");
    const tabEstab = screen.getByTestId("cadastro-tab-estabelecimento");
    const tabAssoc = screen.getByTestId("cadastro-tab-associacao");

    expect(tabPf).toHaveTextContent("Pessoa Física");
    expect(tabPf).toHaveTextContent("Comprador ou vendedor (PF)");
    expect(tabEstab).toHaveTextContent("Estabelecimentos");
    expect(tabEstab).toHaveTextContent("Empresas (PJ)");
    expect(tabAssoc).toHaveTextContent("Associações");
    expect(tabAssoc).toHaveTextContent("ONGs e Entidades Profissionais");
    expect(screen.queryByText("Associação / ONG")).not.toBeInTheDocument();

    // Ao clicar em Estabelecimentos, exibe campos PJ adaptados
    fireEvent.click(tabEstab);
    expect(screen.getByPlaceholderText("Nome oficial do Estabelecimento ou Empresa")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("00.000.000/0000-00")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Nome do representante legal")).toBeInTheDocument();

    // Ao clicar em Associações, mantém campos PJ de Entidade
    fireEvent.click(tabAssoc);
    expect(screen.getByPlaceholderText("Nome oficial da Associação ou ONG")).toBeInTheDocument();
  });

  it("2. Submeter aba Estabelecimentos grava tipo_cadastro='estabelecimento', role='estabelecimento' e chama register_pending_estabelecimento_from_signup", async () => {
    const waitlistInsertSpy = vi.fn(() =>
      makeQueryChain({
        data: [{ id: "wl-estab-1", nome: "Bar do Cais Ubatuba", email: "contato@bardocais.com.br" }],
        error: null,
      }),
    );
    const usuariosUpsertSpy = vi.fn(() => makeQueryChain({ data: null, error: null }));

    mockRpc.mockImplementation(async (fnName: string) => {
      if (fnName === "register_pending_estabelecimento_from_signup") {
        return {
          data: {
            created: true,
            id: "estab-uuid-1",
            codigo_apadrinhamento: "bar-do-cais-ubatuba",
          },
          error: null,
        };
      }
      return { data: null, error: null };
    });

    mockSignUp.mockResolvedValue({
      data: { user: { id: "auth-estab-owner-1" } },
      error: null,
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "waitlist") {
        const ch = makeQueryChain({ data: [{ id: "wl-estab-1" }], error: null });
        ch.insert = waitlistInsertSpy;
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
      <MemoryRouter initialEntries={["/"]}>
        <CadastroForm variant="embedded" />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId("cadastro-tab-estabelecimento"));

    fireEvent.change(screen.getByPlaceholderText("Nome oficial do Estabelecimento ou Empresa"), {
      target: { value: "Bar do Cais Ubatuba" },
    });
    // CNPJ matematicamente válido (11.222.333/0001-81)
    fireEvent.change(screen.getByPlaceholderText("00.000.000/0000-00"), {
      target: { value: "11222333000181" },
    });
    fireEvent.change(screen.getByPlaceholderText("Nome do representante legal"), {
      target: { value: "Carlos Eduardo Caiçara" },
    });
    fireEvent.change(screen.getByPlaceholderText("000.000.000-00"), {
      target: { value: "52998224725" },
    });
    fireEvent.change(screen.getByPlaceholderText("(12) 99999-9999"), {
      target: { value: "(12) 99111-2233" },
    });
    fireEvent.change(screen.getByPlaceholderText("seu.email@exemplo.com"), {
      target: { value: "contato@bardocais.com.br" },
    });
    fireEvent.change(screen.getByPlaceholderText("Mínimo 6 caracteres"), {
      target: { value: "Senha123!" },
    });
    fireEvent.change(screen.getByPlaceholderText("Repita sua senha"), {
      target: { value: "Senha123!" },
    });

    const submitBtn = container.querySelector('button[type="submit"]') as HTMLButtonElement;
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(waitlistInsertSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          tipo_pessoa: "PJ",
          tipo_cadastro: "estabelecimento",
          role: "estabelecimento",
          cnpj: "11222333000181",
          nome: "Bar do Cais Ubatuba",
        }),
      );
      expect(usuariosUpsertSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          id: "auth-estab-owner-1",
          role: "estabelecimento",
          cnpj: "11222333000181",
        }),
        { onConflict: "id" },
      );
      expect(mockRpc).toHaveBeenCalledWith(
        "register_pending_estabelecimento_from_signup",
        expect.objectContaining({
          p_nome_fantasia: "Bar do Cais Ubatuba",
          p_cnpj: "11222333000181",
          p_owner_user_id: "auth-estab-owner-1",
        }),
      );
    });
  });

  it("3. Captura ?ref=<codigo_apadrinhamento> de Estabelecimento, exibe selo 'Indicado por <Nome>' e grava indicado_por_estabelecimento_id + estabelecimento_apadrinhamentos", async () => {
    const estabId = "99999999-8888-4777-8666-555555555555";
    const waitlistInsertSpy = vi.fn(() =>
      makeQueryChain({
        data: [{ id: "wl-ind-1", nome: "Marina Sol", email: "marina@ubatuba.app" }],
        error: null,
      }),
    );
    const apadrinhamentosInsertSpy = vi.fn(() => makeQueryChain({ data: null, error: null }));
    const profilesUpsertSpy = vi.fn(() => makeQueryChain({ data: null, error: null }));

    mockRpc.mockImplementation(async (fnName: string) => {
      if (fnName === "resolve_referral_slug_details") {
        return { data: { found: false, allowed: false }, error: null };
      }
      if (fnName === "resolve_establishment_referral_code") {
        return {
          data: {
            found: true,
            id: estabId,
            nome_fantasia: "Quiosque Praia Grande",
            codigo_apadrinhamento: "quiosque-pg",
          },
          error: null,
        };
      }
      return { data: null, error: null };
    });

    mockSignUp.mockResolvedValue({
      data: { user: { id: "auth-marina-1" } },
      error: null,
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "waitlist") {
        const ch = makeQueryChain({ data: [{ id: "wl-ind-1" }], error: null });
        ch.insert = waitlistInsertSpy;
        return ch;
      }
      if (table === "estabelecimento_apadrinhamentos") {
        const ch = makeQueryChain({ data: null, error: null });
        ch.insert = apadrinhamentosInsertSpy;
        return ch;
      }
      if (table === "profiles") {
        const ch = makeQueryChain({ data: null, error: null });
        ch.upsert = profilesUpsertSpy;
        return ch;
      }
      return makeQueryChain();
    });

    const { container } = render(
      <MemoryRouter initialEntries={["/cadastro?ref=quiosque-pg"]}>
        <Routes>
          <Route path="/cadastro" element={<CadastroForm variant="standalone" />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      const badge = screen.getByTestId("cadastro-establishment-referral-badge");
      expect(badge).toHaveTextContent(/Indicado por/i);
      expect(badge).toHaveTextContent(/Quiosque Praia Grande/i);
    });

    fireEvent.change(screen.getByPlaceholderText("Seu nome completo"), { target: { value: "Marina Sol" } });
    fireEvent.change(screen.getByPlaceholderText("000.000.000-00"), { target: { value: "52998224725" } });
    fireEvent.change(screen.getByPlaceholderText("(12) 99999-9999"), { target: { value: "(12) 99888-7766" } });
    fireEvent.change(screen.getByPlaceholderText("seu.email@exemplo.com"), { target: { value: "marina@ubatuba.app" } });
    fireEvent.change(screen.getByPlaceholderText("Mínimo 6 caracteres"), { target: { value: "Senha123!" } });
    fireEvent.change(screen.getByPlaceholderText("Repita sua senha"), { target: { value: "Senha123!" } });

    const submitBtn = container.querySelector('button[type="submit"]') as HTMLButtonElement;
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(waitlistInsertSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          indicado_por_estabelecimento_id: estabId,
          origem: "indicacao",
        }),
      );
      expect(apadrinhamentosInsertSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          estabelecimento_id: estabId,
          waitlist_id: "wl-ind-1",
          user_id: "auth-marina-1",
          codigo_usado: "quiosque-pg",
        }),
      );
      expect(profilesUpsertSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          id: "auth-marina-1",
          indicado_por_estabelecimento_id: estabId,
        }),
        { onConflict: "id" },
      );
    });
  });

  it("4. Contrato SQL da migration 20261206020000 garante tabelas, RLS, travas de Gestor, hierarquia e integridade", () => {
    const sqlPath = path.resolve(
      process.cwd(),
      "supabase/migrations/20261206020000_establishments_class_and_memberships.sql",
    );
    const sql = fs.readFileSync(sqlPath, "utf8");

    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.estabelecimentos");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.estabelecimento_memberships");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.estabelecimento_apadrinhamentos");
    expect(sql).toContain("codigo_apadrinhamento");
    expect(sql).toContain("indicado_por_estabelecimento_id");
    expect(sql).toContain("is_establishment_gestor");
    expect(sql).toContain("admin_upsert_establishment_membership");
    expect(sql).toContain("admin_remove_establishment_membership");
    expect(sql).toContain("admin_list_establishment_collaborators");
    expect(sql).toContain("admin_update_establishment");
    expect(sql).toContain("admin_delete_establishment");
    expect(sql).toContain("resolve_establishment_referral_code");
    expect(sql).toContain("admin_get_establishment_marketing_stats");
    expect(sql).toContain("register_pending_estabelecimento_from_signup");
    expect(sql).toContain("gestor_only_forbidden");
    expect(sql).toContain("establishment_memberships");
    expect(sql).toContain("ENABLE ROW LEVEL SECURITY");
  });
});
