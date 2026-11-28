import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";

// Stable hoisted mocks (never recreate object on each render)
const { mockRpc, mockFrom, mockSignUp, mockAdminToast, mockSonnerToast } = vi.hoisted(() => ({
  mockRpc: vi.fn(),
  mockFrom: vi.fn(),
  mockSignUp: vi.fn(),
  mockAdminToast: { show: vi.fn(), dismiss: vi.fn() },
  mockSonnerToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: mockRpc,
    from: mockFrom,
    auth: {
      signUp: mockSignUp,
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      getUser: vi.fn().mockResolvedValue({ data: { user: null } }),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
    },
  },
}));

vi.mock("@/components/admin/AdminToast", () => ({
  useAdminToast: () => mockAdminToast,
}));

vi.mock("sonner", () => ({
  toast: mockSonnerToast,
}));

vi.mock("react-confetti", () => ({
  default: () => null,
}));

vi.mock("qrcode.react", () => ({
  QRCodeCanvas: () => null,
  QRCodeSVG: () => null,
}));

vi.mock("@/lib/appUrl", () => ({
  getAppOrigin: () => "https://ubtservicos.vercel.app",
}));

vi.mock("@/services/AnalyticsService", () => ({
  trackEvent: vi.fn(),
}));

import {
  buildReferralLink,
  normalizeReferralSlug,
  isValidVanitySlugFormat,
  PENDING_REF_STORAGE_KEY,
} from "@/lib/referralLink";
import VanitySlugRedirectPage from "@/pages/VanitySlugRedirectPage";
import AdminClienteDetailPage from "@/pages/admin/AdminClienteDetailPage";
import AdminEntidadeDetailPage from "@/pages/admin/AdminEntidadeDetailPage";
import AdminCocoCaptacao from "@/pages/admin/AdminCocoCaptacao";
import Cadastro from "@/pages/Cadastro";

// Helper to create fluent Supabase query chain
function makeQueryChain(result: { data?: any; count?: number | null; error?: any } = { data: null, error: null }) {
  const chain: any = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    neq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    is: vi.fn(() => chain),
    contains: vi.fn(() => chain),
    or: vi.fn(() => chain),
    ilike: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    update: vi.fn(() => chain),
    insert: vi.fn(() => chain),
    upsert: vi.fn(() => chain),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    single: vi.fn(() => Promise.resolve(result)),
    then: (resolve: any, reject?: any) => Promise.resolve(result).then(resolve, reject),
  };
  return chain;
}

function LocationProbe() {
  const loc = useLocation();
  return <div data-testid="location-probe">{`${loc.pathname}${loc.search}`}</div>;
}

describe("Sistema Unificado de Link de Apadrinhamento (/:slug + Fonte Única + Toggle)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    localStorage.clear();
  });

  it("1. buildReferralLink normaliza slugs e gera URL curta canônica sem /cadastro?ref=", () => {
    expect(buildReferralLink("@pedro-maroso", "https://ubtservicos.vercel.app")).toBe(
      "https://ubtservicos.vercel.app/pedro-maroso",
    );
    expect(buildReferralLink("  CocoEcia  ", "https://ubtservicos.vercel.app/")).toBe(
      "https://ubtservicos.vercel.app/cocoecia",
    );
    expect(normalizeReferralSlug("@Cooperativa_014")).toBe("cooperativa-014");
    expect(isValidVanitySlugFormat("pedro-maroso")).toBe(true);
    expect(isValidVanitySlugFormat("admin")).toBe(false);
    expect(isValidVanitySlugFormat("ab")).toBe(false);
  });

  it("2. /:slug válido e ativo redireciona para /cadastro?ref=<canonical_slug> e grava sessionStorage", async () => {
    mockRpc.mockResolvedValueOnce({
      data: {
        found: true,
        allowed: true,
        padrinho_id: "15289852-4b7c-48ab-b3b6-aed672e5c68f",
        canonical_slug: "pedro-maroso",
        display_name: "Pedro Maroso",
      },
      error: null,
    });

    render(
      <MemoryRouter initialEntries={["/pedro-maroso"]}>
        <Routes>
          <Route path="/cadastro" element={<LocationProbe />} />
          <Route path="/:slug" element={<VanitySlugRedirectPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("location-probe")).toHaveTextContent("/cadastro?ref=pedro-maroso");
    });
    expect(sessionStorage.getItem(PENDING_REF_STORAGE_KEY)).toBe("pedro-maroso");
  });

  it("3. /:slug inexistente renderiza 404 real (<NotFound />) sem redirecionar", async () => {
    mockRpc.mockResolvedValueOnce({
      data: {
        found: false,
        allowed: false,
        padrinho_id: null,
        canonical_slug: null,
        display_name: null,
      },
      error: null,
    });

    render(
      <MemoryRouter initialEntries={["/rota-inexistente-xyz"]}>
        <Routes>
          <Route path="/cadastro" element={<LocationProbe />} />
          <Route path="/:slug" element={<VanitySlugRedirectPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("404")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("location-probe")).not.toBeInTheDocument();
  });

  it("4. /:slug com referral_link_enabled = false exibe aviso de desativado e não redireciona com ?ref=", async () => {
    mockRpc.mockResolvedValueOnce({
      data: {
        found: true,
        allowed: false,
        padrinho_id: null,
        canonical_slug: "pedro-maroso",
        display_name: "Pedro Maroso",
      },
      error: null,
    });

    render(
      <MemoryRouter initialEntries={["/pedro-maroso"]}>
        <Routes>
          <Route path="/cadastro" element={<LocationProbe />} />
          <Route path="/:slug" element={<VanitySlugRedirectPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Link de indicação temporariamente desativado/i)).toBeInTheDocument();
    });
    expect(sessionStorage.getItem(PENDING_REF_STORAGE_KEY)).toBeNull();
    expect(screen.queryByTestId("location-probe")).not.toBeInTheDocument();
  });

  it("5. AdminClienteDetailPage (CPF) e AdminEntidadeDetailPage (CNPJ) exibem link curto e toggle ON → OFF via RPC", async () => {
    const cpfUser = {
      id: "user-cpf-1",
      nome: "Pedro Maroso",
      email: "pedro@example.com",
      cpf: "12345678901",
      role: "tomador",
      referral_code: "pedro-maroso",
      referral_link_enabled: true,
      created_at: "2026-01-01T00:00:00Z",
    };

    const cnpjUser = {
      id: "user-cnpj-1",
      nome: "Côco & Cia Cooperativa",
      razao_social: "Cooperativa Côco & Cia",
      email: "coco@example.com",
      cnpj: "48986033000189",
      tipo_pessoa: "PJ",
      role: "cocoecia",
      referral_code: "cocoecia",
      referral_link_enabled: true,
      created_at: "2026-01-01T00:00:00Z",
    };

    mockRpc.mockResolvedValue({
      data: { success: true, slug: "pedro-maroso", referral_link_enabled: false },
      error: null,
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "usuarios") {
        return {
          select: vi.fn((cols: string) => {
            if (cols === "*") {
              return {
                eq: vi.fn((_col: string, val: string) => ({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: val === "user-cnpj-1" ? cnpjUser : cpfUser,
                    error: null,
                  }),
                })),
              };
            }
            return makeQueryChain({ data: [], error: null });
          }),
        };
      }
      return makeQueryChain({ data: null, error: null });
    });

    // 5a. CPF (AdminClienteDetailPage)
    const { unmount } = render(
      <MemoryRouter initialEntries={["/admin/clientes/user-cpf-1"]}>
        <Routes>
          <Route path="/admin/clientes/:id" element={<AdminClienteDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("https://ubtservicos.vercel.app/pedro-maroso")).toBeInTheDocument();
    });
    const cpfToggle = screen.getByRole("switch", { name: /Permitido link de apadrinhamento/i });
    expect(cpfToggle).toBeChecked();

    fireEvent.click(cpfToggle);
    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("admin_update_user_referral_settings", {
        p_user_id: "user-cpf-1",
        p_referral_link_enabled: false,
      });
    });

    unmount();

    // 5b. CNPJ (AdminEntidadeDetailPage)
    mockRpc.mockClear();
    mockRpc.mockResolvedValue({
      data: { success: true, slug: "cocoecia", referral_link_enabled: false },
      error: null,
    });

    render(
      <MemoryRouter initialEntries={["/admin/entidades/user-cnpj-1"]}>
        <Routes>
          <Route path="/admin/entidades/:id" element={<AdminEntidadeDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("https://ubtservicos.vercel.app/cocoecia")).toBeInTheDocument();
    });
    const cnpjToggle = screen.getByRole("switch", { name: /Permitido link de apadrinhamento/i });
    expect(cnpjToggle).toBeChecked();

    fireEvent.click(cnpjToggle);
    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("admin_update_user_referral_settings", {
        p_user_id: "user-cnpj-1",
        p_referral_link_enabled: false,
      });
    });
  });

  it("6. AdminCocoCaptacao lê slug canônico de usuarios via entidade_user_id e gera URL curta /cocoecia", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "coco_config") {
        return makeQueryChain({
          data: {
            vanity_slug: "cocoecia",
            pix_key: "48.986.033/0001-89",
            entidade_user_id: "f815934e-f889-483c-80c8-61e8c61aded3",
          },
          error: null,
        });
      }
      if (table === "usuarios") {
        return {
          select: vi.fn((cols: string, opts?: any) => {
            if (opts?.head) {
              return {
                eq: vi.fn().mockResolvedValue({ count: 7, error: null }),
              };
            }
            return makeQueryChain({
              data: { referral_code: "cocoecia", referral_link_enabled: true },
              error: null,
            });
          }),
        };
      }
      return makeQueryChain({ data: null, error: null });
    });

    render(
      <MemoryRouter initialEntries={["/admin/coco/captacao"]}>
        <AdminCocoCaptacao />
      </MemoryRouter>,
    );

    await waitFor(() => {
      const linkInput = screen.getByDisplayValue("https://ubtservicos.vercel.app/cocoecia");
      expect(linkInput).toBeInTheDocument();
    });
  });

  it("7. Cadastro.tsx valida ?ref= via resolve_referral_slug_details e só vincula padrinho se allowed === true", async () => {
    mockRpc.mockResolvedValueOnce({
      data: {
        found: true,
        allowed: true,
        padrinho_id: "15289852-4b7c-48ab-b3b6-aed672e5c68f",
        canonical_slug: "pedro-maroso",
        display_name: "Pedro Maroso",
      },
      error: null,
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={["/cadastro?ref=pedro-maroso"]}>
        <Routes>
          <Route path="/cadastro" element={<Cadastro />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("resolve_referral_slug_details", {
        p_slug: "pedro-maroso",
      });
    });

    await waitFor(() => {
      expect(screen.getByText(/Convite de/i)).toBeInTheDocument();
      expect(screen.getByText(/Pedro Maroso/i)).toBeInTheDocument();
    });

    unmount();

    // When allowed === false, badge should NOT be displayed
    mockRpc.mockReset();
    mockRpc.mockResolvedValueOnce({
      data: {
        found: true,
        allowed: false,
        padrinho_id: null,
        canonical_slug: "pedro-maroso",
        display_name: "Pedro Maroso",
      },
      error: null,
    });

    render(
      <MemoryRouter initialEntries={["/cadastro?ref=pedro-maroso"]}>
        <Routes>
          <Route path="/cadastro" element={<Cadastro />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("resolve_referral_slug_details", {
        p_slug: "pedro-maroso",
      });
    });

    expect(screen.queryByText(/Convite de/i)).not.toBeInTheDocument();
  });
});
