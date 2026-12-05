import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const { mockFrom, mockRpc, mockAuthGetUser, mockStorageFrom } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
  mockAuthGetUser: vi.fn().mockResolvedValue({
    data: { user: { id: "user-arte-1", email: "coletivo@ubatuba.org" } },
  }),
  mockStorageFrom: vi.fn(() => ({
    upload: vi.fn().mockResolvedValue({ error: null }),
    getPublicUrl: vi.fn((p: string) => ({ data: { publicUrl: `https://storage.ubt.local/${p}` } })),
  })),
}));

function makeChain(rows: any[] = [], singleRow: any = null) {
  const result = { data: rows, error: null };
  const singleResult = { data: singleRow, error: null };
  const chain: any = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    maybeSingle: vi.fn(() => Promise.resolve(singleResult)),
    insert: vi.fn(() => Promise.resolve({ data: null, error: null })),
    update: vi.fn(() => chain),
    upsert: vi.fn(() => Promise.resolve({ data: null, error: null })),
    delete: vi.fn(() => chain),
    then: (resolve: any, reject?: any) => Promise.resolve(result).then(resolve, reject),
  };
  return chain;
}

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (...args: any[]) => mockFrom(...args),
    rpc: (...args: any[]) => mockRpc(...args),
    auth: {
      getUser: (...args: any[]) => mockAuthGetUser(...args),
      signOut: vi.fn().mockResolvedValue({ error: null }),
    },
    storage: {
      from: (...args: any[]) => mockStorageFrom(...args),
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  setCurrentUid: vi.fn(),
  useCurrentUser: () => ({
    uid: "user-arte-1",
    name: "Maria Caiçara",
    email: "coletivo@ubatuba.org",
    phone: "12999990000",
    status: "active",
    role: "cliente",
    isLoading: false,
  }),
}));

vi.mock("@/hooks/useAccessContext", () => ({
  clearAccessContextCache: vi.fn(),
  useAccessContext: () => ({
    loading: false,
    context: { is_cnpj: false, is_admin: false, global_role: "cliente", memberships: [] },
  }),
}));

vi.mock("@/hooks/useKycVault", () => ({
  useKycVault: () => ({
    vault: {
      rgCnhFrenteUrl: "https://storage.ubt.local/rg-frente.jpg",
      rgCnhVersoUrl: "https://storage.ubt.local/rg-verso.jpg",
      selfieUrl: "https://storage.ubt.local/selfie.jpg",
    },
  }),
}));

vi.mock("@/hooks/useGeolocation", () => ({
  useGeolocation: () => ({
    address: "Av. Iperoig, 100, Centro, Ubatuba",
    lat: -23.4339,
    lng: -45.0711,
  }),
}));

vi.mock("@/components/notifications/InAppNotificationBell", () => ({
  default: () => <div data-testid="mock-bell" />,
}));

vi.mock("@/components/ActivationNextStepCard", () => ({
  ActivationNextStepCard: () => <div data-testid="mock-activation" />,
}));

vi.mock("@/components/AreaSwitcherDropdown", () => ({
  AreaSwitcherDropdown: () => <div data-testid="mock-switcher" />,
}));

vi.mock("@/components/app/GuidedOnboarding", () => ({
  default: () => null,
}));

vi.mock("@/components/UBTMap", () => ({
  UBATUBA_CENTER: { lat: -23.4339, lng: -45.0711 },
  isValidLatLng: (lat: any, lng: any) => typeof lat === "number" && typeof lng === "number",
  UBTMap: ({ children }: any) => <div data-testid="mock-ubt-map">{children}</div>,
}));

vi.mock("@vis.gl/react-google-maps", () => ({
  AdvancedMarker: ({ children, onClick }: any) => (
    <div data-testid="mock-advanced-marker" onClick={onClick}>
      {children}
    </div>
  ),
}));

import * as verticalFlags from "@/config/verticalFlags";
import AppHome, { getVisibleServices } from "@/pages/AppHome";
import {
  ProviderKycWizardModal,
  getKycWizardSteps,
} from "@/components/kyc/ProviderKycWizardModal";
import { ProviderKycDossierView } from "@/components/kyc/ProviderKycDossierView";
import ArteCulturaDiscoveryPage from "@/pages/ArteCulturaDiscoveryPage";
import PrestadorArteCulturaEventosPage from "@/pages/prestador/PrestadorArteCulturaEventosPage";

describe("v1.31.0 — Lançamento Arte & Cultura (KYC Leve 3 Etapas sem MP, Eventos, Agenda Pública e Cards Sociais Limpos)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem("tour_completed", "true");
    mockFrom.mockImplementation(() => makeChain([]));
    mockRpc.mockResolvedValue({ data: [], error: null });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("1. AppHome remove completamente o texto 'Responsabilidade Social', mantém inversão #00E676/#09090B em Côco & Cia e Arte & Cultura e ativa Arte & Cultura em PROD e HML", () => {
    const prodCtx = {
      hostname: "ubtservicos.vercel.app",
      supabaseUrl: "https://bfqidoduceusbqlnrsol.supabase.co",
      envOverrides: {},
    };
    const hmlCtx = {
      hostname: "ubt-homologacao.vercel.app",
      supabaseUrl: "https://xqujubbqcfqxkfczbidq.supabase.co",
      envOverrides: {},
    };

    expect(verticalFlags.isVerticalEnabled("arte_cultura", prodCtx)).toBe(true);
    expect(verticalFlags.isVerticalEnabled("arte_cultura", hmlCtx)).toBe(true);
    expect(verticalFlags.isVerticalEnabled("pets", prodCtx)).toBe(false);
    expect(verticalFlags.isVerticalEnabled("pets", hmlCtx)).toBe(false);

    vi.spyOn(verticalFlags, "isVerticalEnabled").mockImplementation(
      (v) => v !== "diaristas" && v !== "pets",
    );
    const prodVisible = getVisibleServices();
    expect(prodVisible.filter((s) => s.available).map((s) => s.label)).toEqual([
      "Adegas",
      "Ambulantes",
      "Arte & Cultura",
      "Carros",
      "Côco & Cia",
      "Mototaxi",
      "Pizzas",
    ]);
    expect(prodVisible.filter((s) => !s.available).map((s) => s.label)).toEqual([
      "Beleza",
      "Casa & Reparos",
      "Diaristas",
      "Esportes & Bem-estar",
      "Pets",
    ]);

    vi.spyOn(verticalFlags, "isVerticalEnabled").mockImplementation((v) => v !== "pets");
    const hmlVisible = getVisibleServices();
    expect(hmlVisible.filter((s) => s.available).map((s) => s.label)).toEqual([
      "Adegas",
      "Ambulantes",
      "Arte & Cultura",
      "Carros",
      "Côco & Cia",
      "Diaristas",
      "Mototaxi",
      "Pizzas",
    ]);
    expect(hmlVisible.filter((s) => !s.available).map((s) => s.label)).toEqual([
      "Beleza",
      "Casa & Reparos",
      "Esportes & Bem-estar",
      "Pets",
    ]);

    render(
      <MemoryRouter initialEntries={["/app/home"]}>
        <AppHome />
      </MemoryRouter>,
    );

    const cocoCard = screen.getByTestId("app-service-card-coco-cia") as HTMLButtonElement;
    const arteCard = screen.getByTestId("app-service-card-arte-cultura") as HTMLButtonElement;

    expect(cocoCard.getAttribute("data-social-impact")).toBe("true");
    expect(cocoCard.style.background).toBe("rgb(0, 230, 118)");
    expect(cocoCard.disabled).toBe(false);

    expect(arteCard.getAttribute("data-social-impact")).toBe("true");
    expect(arteCard.style.background).toBe("rgb(0, 230, 118)");
    expect(arteCard.disabled).toBe(false);

    // Zero texto 'Responsabilidade Social' na visão App
    expect(document.body.textContent).not.toContain("Responsabilidade Social");
    expect(screen.queryByTestId("social-impact-badge-coco-cia")).toBeNull();
    expect(screen.queryByTestId("social-impact-badge-arte-cultura")).toBeNull();
  });

  it("2. ProviderKycWizardModal para arte_cultura possui exatamente 3 etapas, ZERO Mercado Pago, exige link social e declaração de veracidade e grava em arte_cultura_organizacoes", async () => {
    const steps = getKycWizardSteps("arte_cultura");
    expect(steps.map((s) => s.id)).toEqual(["arte_responsavel", "arte_troupe", "arte_apoio"]);
    expect(steps.some((s) => s.id.includes("mp"))).toBe(false);

    const upsertSpy = vi.fn().mockResolvedValue({ data: null, error: null });
    mockFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return makeChain([], {
          name: "Maria Caiçara",
          cpf: "52998224725",
          data_nascimento: "1990-05-10",
          genero: "feminino",
        });
      }
      if (table === "arte_cultura_organizacoes") {
        const c = makeChain([]);
        c.upsert = upsertSpy;
        return c;
      }
      return makeChain([]);
    });

    const onComplete = vi.fn();
    render(
      <ProviderKycWizardModal
        isOpen
        category="arte_cultura"
        onClose={vi.fn()}
        onComplete={onComplete}
      />,
    );

    const modal = screen.getByTestId("provider-kyc-wizard-modal");
    expect(modal.getAttribute("data-total-steps")).toBe("3");
    expect(screen.getByTestId("kyc-arte-no-mp-notice").textContent).toContain(
      "Nenhum valor passa pela plataforma",
    );
    expect(modal.textContent).not.toContain("Mercado Pago");

    // Aguarda pré-carregamento de profiles e avança Etapa 1 -> Etapa 2
    await waitFor(() => {
      expect((screen.getByTestId("kyc-arte-input-cpf") as HTMLInputElement).value).toContain("529");
    });

    fireEvent.click(screen.getByTestId("kyc-wizard-next-btn"));

    // Etapa 2: valida obrigatoriedade de prova social antifraude (link de rede social)
    expect(await screen.findByTestId("kyc-step-arte-troupe")).toBeTruthy();
    fireEvent.change(screen.getByTestId("kyc-arte-input-nome-entidade"), {
      target: { value: "Coletivo Fandango Caiçara" },
    });
    fireEvent.change(screen.getByTestId("kyc-arte-input-descricao"), {
      target: { value: "Rodas de música e cultura tradicional caiçara em praças de Ubatuba." },
    });
    // Sem link social -> deve bloquear
    fireEvent.click(screen.getByTestId("kyc-wizard-next-btn"));
    expect(screen.getByTestId("kyc-wizard-error").textContent).toContain("rede social");

    // Com link social -> avança para Etapa 3
    fireEvent.change(screen.getByTestId("kyc-arte-input-social-link"), {
      target: { value: "@fandangocaicara" },
    });
    fireEvent.click(screen.getByTestId("kyc-wizard-next-btn"));

    // Etapa 3: Declaração de Veracidade obrigatória + titular obrigatório se preencher Pix
    expect(await screen.findByTestId("kyc-step-arte-apoio")).toBeTruthy();
    fireEvent.change(screen.getByTestId("kyc-arte-input-pix"), {
      target: { value: "pix@fandango.org" },
    });
    fireEvent.click(screen.getByTestId("kyc-wizard-finish-btn"));
    expect(screen.getByTestId("kyc-wizard-error").textContent).toContain("titular");

    fireEvent.change(screen.getByTestId("kyc-arte-input-titular-pix"), {
      target: { value: "Maria Caiçara" },
    });
    // Sem declaração aceita -> deve bloquear
    fireEvent.click(screen.getByTestId("kyc-wizard-finish-btn"));
    expect(screen.getByTestId("kyc-wizard-error").textContent).toContain("Declaração de Veracidade");

    fireEvent.click(screen.getByTestId("kyc-arte-declaracao-checkbox"));
    fireEvent.click(screen.getByTestId("kyc-wizard-finish-btn"));

    await waitFor(() => {
      expect(upsertSpy).toHaveBeenCalledTimes(1);
      expect(onComplete).toHaveBeenCalledWith("arte_cultura");
    });

    const payload = upsertSpy.mock.calls[0][0];
    expect(payload.nome_evento_ou_entidade).toBe("Coletivo Fandango Caiçara");
    expect(payload.cnpj_responsavel).toBeNull();
    expect(payload.link_rede_social).toBe("@fandangocaicara");
    expect(payload.titular_pix_doacao).toBe("Maria Caiçara");
    expect(payload.declaracao_veracidade_aceita).toBe(true);
    expect(payload.kyc_status).toBe("pending");
  });

  it("3. ArteCulturaDiscoveryPage exibe Lista/Mapa UBTMap, filtros, sheet de Apoio Direto fora da UBT com cópia de Pix, denúncia comunitária e ZERO checkout Mercado Pago", async () => {
    const todayIso = new Date().toISOString();
    const insertReportSpy = vi.fn().mockResolvedValue({ data: null, error: null });

    mockRpc.mockResolvedValue({
      data: [
        {
          id: "ev-1",
          organizacao_id: "org-1",
          user_id: "u-org-1",
          titulo: "Roda de Fandango na Praça",
          segmento_cultural: "musica",
          descricao: "Apresentação aberta com violeiros de Ubatuba.",
          capa_url: null,
          data_inicio: todayIso,
          data_fim: null,
          local_nome: "Praça da Baleia",
          endereco: "Av. Iperoig, S/N",
          bairro: "Centro",
          cidade: "Ubatuba",
          latitude: -23.434,
          longitude: -45.071,
          entrada_tipo: "chapeu_colaborativo",
          info_entrada: "Chapéu livre",
          chave_pix_doacao: "pix@fandango.org",
          titular_pix_doacao: "Associação Cultural Caiçara",
          cnpj_ou_doc_exibicao: "12.345.678/0001-99",
          link_externo_apoio: "https://fandango.org.br",
          status: "published",
          org_nome: "Coletivo Fandango Caiçara",
          org_tipo_atuacao: "entidade_cnpj",
          org_link_rede_social: "@fandangocaicara",
          org_cnpj_responsavel: "12.345.678/0001-99",
        },
        {
          id: "ev-2",
          organizacao_id: "org-2",
          user_id: "u-org-2",
          titulo: "Oficina de Teatro Caiçara",
          segmento_cultural: "teatro",
          descricao: "Oficina gratuita para jovens.",
          capa_url: null,
          data_inicio: new Date(Date.now() + 10 * 86400_000).toISOString(),
          data_fim: null,
          local_nome: "Teatro Municipal",
          endereco: "Praça Exaltação, 22",
          bairro: "Centro",
          cidade: "Ubatuba",
          latitude: -23.435,
          longitude: -45.072,
          entrada_tipo: "gratuita",
          info_entrada: null,
          chave_pix_doacao: null,
          titular_pix_doacao: null,
          cnpj_ou_doc_exibicao: null,
          link_externo_apoio: null,
          status: "published",
          org_nome: "Troupe Teatral",
          org_tipo_atuacao: "coletivo",
          org_link_rede_social: "@troupeteatral",
          org_cnpj_responsavel: null,
        },
      ],
      error: null,
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "arte_cultura_denuncias") {
        const c = makeChain([]);
        c.insert = insertReportSpy;
        return c;
      }
      return makeChain([]);
    });

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(
      <MemoryRouter>
        <ArteCulturaDiscoveryPage />
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("arte-event-card-ev-1")).toBeTruthy();
    expect(screen.getByTestId("arte-event-card-ev-2")).toBeTruthy();
    expect(screen.getByTestId("arte-cnpj-verified-ev-1").textContent).toContain("CNPJ Verificado");

    // Filtro de segmento: Música oculta Teatro
    fireEvent.click(screen.getByTestId("arte-segmento-musica"));
    expect(screen.queryByTestId("arte-event-card-ev-2")).toBeNull();
    expect(screen.getByTestId("arte-event-card-ev-1")).toBeTruthy();

    // Alternância para Mapa UBTMap
    fireEvent.click(screen.getByTestId("arte-view-map-btn"));
    expect(screen.getByTestId("mock-ubt-map")).toBeTruthy();
    expect(screen.getByTestId("arte-map-marker-ev-1")).toBeTruthy();

    // Volta para Lista e abre detalhes
    fireEvent.click(screen.getByTestId("arte-view-list-btn"));
    fireEvent.click(screen.getByTestId("arte-event-card-ev-1"));

    const detailModal = await screen.findByTestId("arte-event-detail-modal");
    expect(detailModal.textContent).not.toContain("Mercado Pago");

    // Apoio direto fora da UBT
    fireEvent.click(screen.getByTestId("arte-open-direct-support-btn"));
    expect(screen.getByTestId("arte-direct-support-warning").textContent).toContain(
      "Nenhum valor passa pela UBT",
    );
    expect(screen.getByTestId("arte-support-titular").textContent).toContain(
      "Associação Cultural Caiçara",
    );
    fireEvent.click(screen.getByTestId("arte-copy-pix-btn"));
    expect(writeText).toHaveBeenCalledWith("pix@fandango.org");

    // Reportar evento suspeito
    fireEvent.click(screen.getByTestId("arte-open-report-btn"));
    fireEvent.change(screen.getByTestId("arte-report-detalhes"), {
      target: { value: "Teste de denúncia" },
    });
    fireEvent.click(screen.getByTestId("arte-report-submit-btn"));

    await waitFor(() => {
      expect(insertReportSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          evento_id: "ev-1",
          reporter_id: "user-arte-1",
        }),
      );
      expect(screen.getByTestId("arte-report-feedback")).toBeTruthy();
    });
  });

  it("4. PrestadorArteCulturaEventosPage + Dossiê sem Mercado Pago + Contrato SQL v1.31.0 (zero window.confirm e zero Mercado Pago)", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "arte_cultura_organizacoes") {
        return makeChain([], {
          id: "org-1",
          user_id: "user-arte-1",
          nome_evento_ou_entidade: "Coletivo Caiçara",
          segmento_cultural: "musica",
          kyc_status: "approved",
          chave_pix_doacao: "pix@coletivo.org",
          titular_pix_doacao: "Maria Caiçara",
        });
      }
      if (table === "arte_cultura_eventos") {
        return makeChain([
          {
            id: "ev-1",
            organizacao_id: "org-1",
            user_id: "user-arte-1",
            titulo: "Sarau na Praia",
            segmento_cultural: "literatura",
            descricao: "Poesia e música ao vivo.",
            capa_url: null,
            data_inicio: new Date(Date.now() + 86400_000).toISOString(),
            data_fim: null,
            local_nome: "Praia do Cruzeiro",
            endereco: "Av. Iperoig, 500",
            bairro: "Centro",
            cidade: "Ubatuba",
            latitude: null,
            longitude: null,
            entrada_tipo: "gratuita",
            info_entrada: null,
            chave_pix_doacao: null,
            titular_pix_doacao: null,
            cnpj_ou_doc_exibicao: null,
            link_externo_apoio: null,
            status: "published",
          },
        ]);
      }
      return makeChain([]);
    });

    const { unmount } = render(
      <MemoryRouter>
        <PrestadorArteCulturaEventosPage />
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("prestador-arte-event-card-ev-1")).toBeTruthy();
    expect(screen.getByTestId("prestador-arte-zero-intermediation-banner").textContent).toContain(
      "Nenhum valor passa pela plataforma",
    );
    fireEvent.click(screen.getByTestId("prestador-arte-new-event-btn"));
    expect(screen.getByTestId("prestador-arte-event-editor-modal")).toBeTruthy();
    unmount();

    // Dossiê de Arte & Cultura não exibe Mercado Pago
    render(
      <ProviderKycDossierView
        userId="user-arte-1"
        categoria="arte_cultura"
        mode="self_edit"
        initialDossier={{
          user_id: "user-arte-1",
          categoria: "arte_cultura",
          dados_pessoais: { nome: "Maria Caiçara", cpf: "52998224725" },
          mercado_pago: { connected: false },
          categoria_dados: {
            kyc_status: "approved",
            nome_evento_ou_entidade: "Coletivo Caiçara",
            tipo_atuacao: "coletivo",
            segmento_cultural: "musica",
            link_rede_social: "@coletivo",
          },
        }}
      />,
    );
    expect(screen.getByTestId("dossier-arte-zero-mp-notice")).toBeTruthy();
    expect(document.body.textContent).not.toContain("Vincular Mercado Pago");

    // Contrato de código fonte e migration SQL v1.31.0
    const prestadorSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/prestador/PrestadorArteCulturaEventosPage.tsx"),
      "utf8",
    );
    const discoverySrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/ArteCulturaDiscoveryPage.tsx"),
      "utf8",
    );
    expect(prestadorSrc).not.toContain("window.confirm");
    expect(discoverySrc).not.toContain("window.confirm");
    expect(discoverySrc).not.toContain("MercadoPago");
    expect(prestadorSrc).toContain("pb-[calc(8rem+env(safe-area-inset-bottom))]");

    const sqlSrc = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261205090000_arte_cultura_light_kyc_and_events.sql",
      ),
      "utf8",
    );
    expect(sqlSrc).toContain("ALTER COLUMN cnpj_responsavel DROP NOT NULL");
    expect(sqlSrc).toContain("CREATE TABLE IF NOT EXISTS public.arte_cultura_eventos");
    expect(sqlSrc).toContain("CREATE TABLE IF NOT EXISTS public.arte_cultura_denuncias");
    expect(sqlSrc).toContain("is_own_approved_arte_cultura_org(organizacao_id, auth.uid())");
    expect(sqlSrc).toContain("NOTIFY pgrst, 'reload schema'");
  });
});
