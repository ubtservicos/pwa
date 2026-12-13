import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const { mockRpc, mockAccessCtxRef, mockPontosRef, mockTrucksRef, mockColabRef } = vi.hoisted(
  () => ({
    mockRpc: vi.fn(),
    mockAccessCtxRef: { current: null as any },
    mockPontosRef: { current: [] as any[] },
    mockTrucksRef: { current: [] as any[] },
    mockColabRef: { current: null as any },
  }),
);

function makeQueryChain(rows: any[] | any) {
  const arr = Array.isArray(rows) ? rows : rows ? [rows] : [];
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    order: () => chain,
    limit: () => chain,
    maybeSingle: () => Promise.resolve({ data: arr[0] ?? null, error: null }),
    single: () => Promise.resolve({ data: arr[0] ?? null, error: null }),
    then: (resolve: any, reject?: any) =>
      Promise.resolve({ data: arr, error: null }).then(resolve, reject),
  };
  return chain;
}

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: (...args: any[]) => mockRpc(...args),
    from: (table: string) => ({
      select: () => {
        if (table === "coco_colaboradores") return makeQueryChain(mockColabRef.current);
        if (table === "coco_caminhoes") return makeQueryChain(mockTrucksRef.current);
        if (table === "coco_pontos") return makeQueryChain(mockPontosRef.current);
        return makeQueryChain([]);
      },
      update: () => ({ eq: () => Promise.resolve({ data: null, error: null }) }),
    }),
    channel: () => ({
      on: () => ({ subscribe: () => ({}) }),
      subscribe: () => ({}),
    }),
    removeChannel: vi.fn(),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "u-jose-coleta" } }, error: null }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
  },
}));

vi.mock("@/hooks/useAccessContext", () => ({
  useAccessContext: () => ({
    context: mockAccessCtxRef.current,
    loading: false,
    refresh: vi.fn(),
  }),
  clearAccessContextCache: vi.fn(),
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: mockAccessCtxRef.current?.user_id || "u-jose-coleta",
    email: mockAccessCtxRef.current?.email || "coco.coleta@ubt.com.br",
    name: mockAccessCtxRef.current?.nome || "Jose Coleta",
    role: mockAccessCtxRef.current?.global_role || "usuario",
    isLoading: false,
  }),
}));

vi.mock("@/hooks/useGeolocation", () => ({
  useGeolocation: () => ({
    coords: { lat: -23.4332, lng: -45.0834 },
    address: "Centro, Ubatuba - SP",
    refresh: vi.fn(),
  }),
}));

vi.mock("@/components/UBTMap", () => ({
  default: ({ children }: any) => <div data-testid="mock-ubt-map">{children}</div>,
  isValidLatLng: () => true,
}));

vi.mock("@vis.gl/react-google-maps", () => ({
  AdvancedMarker: ({ children }: any) => <div>{children}</div>,
}));

import {
  isCocoCollectorAccount,
  isCocoCollectorOnlyAccount,
  resolvePostLoginDestination,
  type AccessContextData,
} from "@/lib/accessControl";
import { getMaterialsList } from "@/mocks/cocoMateriais";
import GlobalBottomNav from "@/components/app/GlobalBottomNav";
import CocoOnlinePage, { COCO_OCCURRENCE_REASONS } from "@/pages/CocoOnlinePage";
import { CocoCollectionWizardModal } from "@/components/coco/CocoCollectionWizardModal";

function makeCocoCollectorCtx(): AccessContextData {
  return {
    user_id: "u-jose-coleta",
    email: "coco.coleta@ubt.com.br",
    nome: "Jose Coleta",
    tipo_pessoa: "PF",
    is_cnpj: false,
    global_role: "usuario",
    has_admin_access: false,
    has_app_access: true,
    memberships: [
      {
        membership_id: "mem-coco-1",
        associacao_id: "assoc-coco-1",
        associacao_nome: "Côco & Cia",
        categoria: "coleta_seletiva",
        role: "prestador",
      },
    ],
    establishment_memberships: [],
    pending_unlink_requests: [],
  };
}

function makeRegularPfCtx(): AccessContextData {
  return {
    user_id: "u-regular-pf",
    email: "morador@gmail.com",
    nome: "Morador Comum",
    tipo_pessoa: "PF",
    is_cnpj: false,
    global_role: "usuario",
    has_admin_access: false,
    has_app_access: true,
    memberships: [],
    establishment_memberships: [],
    pending_unlink_requests: [],
  };
}

describe("v1.39.7 — Bypass PRE_LAUNCH_MODE para Coletor PF, Polimento da Tela do Caminhão e Zero alert()", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockAccessCtxRef.current = makeCocoCollectorCtx();
    mockColabRef.current = {
      id: "colab-jose-1",
      nome: "Jose Coleta",
      perfil: "prestador",
      is_ativo: true,
      status_aprovacao: "aprovado",
    };
    mockTrucksRef.current = [
      {
        id: "truck-ubt-1",
        plate: "UBT1234",
        apelido: "Caminhao teste 1",
        prestador_id: "owner-1",
        colaboradores_ids: ["colab-jose-1"],
        areas_atendidas: ["Centro", "Itaguá"],
        status_aprovacao: "approved",
        is_online: true,
        lat: -23.4332,
        lng: -45.0834,
        collections_today: 3,
        total_collections: 15,
      },
    ];
    mockPontosRef.current = [
      {
        id: "ponto-multi-1",
        tomador_id: "tomador-1",
        lat: -23.434,
        lng: -45.072,
        address: "Rua Conceição, 120 — Centro, Ubatuba",
        material: "plastico, vidro",
        status: "aguardando",
        created_at: new Date().toISOString(),
        coletado_at: null,
        foto_url: null,
        horario_previsto: "Hoje",
        quantidade_estimada: "3 a 5 sacolas (médio)",
        local_armazenamento: "Na calçada / frente de casa",
        caminhao_id: null,
      },
    ];
    mockRpc.mockResolvedValue({ data: { ok: true, status: "recusado" }, error: null });
  });

  it("1. Coletor PF (coleta_seletiva:prestador) faz bypass em PRE_LAUNCH_MODE -> /app/prestador/coco/online e vê BottomNavLight, enquanto PF comum segue em /sou-fundador", () => {
    const cocoCtx = makeCocoCollectorCtx();
    const regularCtx = makeRegularPfCtx();

    expect(isCocoCollectorAccount(cocoCtx)).toBe(true);
    expect(isCocoCollectorOnlyAccount(cocoCtx)).toBe(true);
    expect(resolvePostLoginDestination(cocoCtx, { preLaunchMode: true })).toBe(
      "/app/prestador/coco/online",
    );

    expect(isCocoCollectorAccount(regularCtx)).toBe(false);
    expect(resolvePostLoginDestination(regularCtx, { preLaunchMode: true })).toBe("/sou-fundador");

    const cocoNav = render(
      <MemoryRouter initialEntries={["/app/prestador/coco/online"]}>
        <GlobalBottomNav accessContextOverride={cocoCtx} />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("bottom-nav-light")).toBeInTheDocument();
    cocoNav.unmount();

    const regularNav = render(
      <MemoryRouter initialEntries={["/app/home"]}>
        <GlobalBottomNav accessContextOverride={regularCtx} />
      </MemoryRouter>,
    );
    // v1.40.0 (PRE_LAUNCH_MODE = false): PF comum em /app/home recebe BottomNav padrão (e nunca BottomNavLight de coletor)
    expect(screen.getByTestId("bottom-nav")).toBeInTheDocument();
    expect(screen.queryByTestId("bottom-nav-light")).toBeNull();
    regularNav.unmount();
  });

  it("2. Auditoria estática: zero window.alert()/alert()/window.confirm() em CocoPage.tsx e CocoOnlinePage.tsx e migration 20261211010000 100% DDL pura", () => {
    const cocoPageSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/CocoPage.tsx"),
      "utf8",
    );
    const cocoOnlineSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/CocoOnlinePage.tsx"),
      "utf8",
    );
    const migrationSrc = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261211010000_coco_field_collaborator_and_occurrence_rpc.sql",
      ),
      "utf8",
    );

    expect(cocoPageSrc).not.toMatch(/(?:window\.)?alert\s*\(/);
    expect(cocoPageSrc).not.toMatch(/window\.confirm\s*\(/);
    expect(cocoOnlineSrc).not.toMatch(/(?:window\.)?alert\s*\(/);
    expect(cocoOnlineSrc).not.toMatch(/window\.confirm\s*\(/);

    expect(migrationSrc).toContain("is_coco_field_collaborator");
    expect(migrationSrc).toContain("registrar_ocorrencia_ponto_coco");
    expect(migrationSrc).not.toMatch(/INSERT\s+INTO\s+(?:auth\.users|public\.usuarios|public\.coco_colaboradores|public\.coco_caminhoes)/i);
  });

  it("3. CocoOnlinePage exibe badges individuais para múltiplos materiais ('plastico, vidro') e registra Ocorrência / Não encontrado via modal Dark Gamer/Bet", async () => {
    const mats = getMaterialsList("plastico, vidro");
    expect(mats.map((m) => m.id)).toEqual(["plastico", "vidro"]);

    render(
      <MemoryRouter initialEntries={["/app/prestador/coco/online"]}>
        <CocoOnlinePage />
      </MemoryRouter>,
    );

    // Exibe badges individuais Plástico e Vidro (sem cair no fallback Misto)
    const plasticBadge = await screen.findByTestId("coco-ponto-material-badge-ponto-multi-1-plastico");
    const glassBadge = screen.getByTestId("coco-ponto-material-badge-ponto-multi-1-vidro");
    expect(plasticBadge).toHaveTextContent(/Plástico/i);
    expect(glassBadge).toHaveTextContent(/Vidro/i);
    expect(screen.queryByTestId("coco-ponto-material-badge-ponto-multi-1-misto")).toBeNull();

    // Abre modal de ocorrência, escolhe motivo e confirma
    fireEvent.click(screen.getByTestId("coco-occurrence-btn-ponto-multi-1"));
    expect(screen.getByTestId("coco-occurrence-modal")).toBeInTheDocument();

    const reasonBtn = screen.getByTestId(
      `coco-occurrence-reason-${COCO_OCCURRENCE_REASONS[1]}`,
    );
    fireEvent.click(reasonBtn);
    fireEvent.click(screen.getByTestId("coco-occurrence-confirm-btn"));

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("registrar_ocorrencia_ponto_coco", {
        p_ponto_id: "ponto-multi-1",
        p_motivo: "Local fechado / sem acesso",
        p_caminhao_id: "truck-ubt-1",
      });
    });

    await waitFor(() => {
      expect(screen.queryByTestId("coco-ponto-card-ponto-multi-1")).toBeNull();
    });
  });

  it("4. CocoCollectionWizardModal Step 5 exibe botão GPS destacado '📍 Usar meu GPS para preencher a rua exata' e banner inline de erro", () => {
    render(
      <CocoCollectionWizardModal
        isOpen
        onClose={vi.fn()}
        materiaisSel={["plastico"]}
        onToggleMaterial={vi.fn()}
        dicasMateriais={{}}
        onOpenMaterialDica={vi.fn()}
        quantidadesSel={["1 a 2 sacolas (pequeno)"]}
        onToggleQuantidade={vi.fn()}
        quantidadeExtra=""
        onChangeQuantidadeExtra={vi.fn()}
        localColeta="Na calçada / frente de casa"
        onChangeLocalColeta={vi.fn()}
        localObservacao=""
        onChangeLocalObservacao={vi.fn()}
        embalagensSel={["preset_saco_verde"]}
        onToggleEmbalagem={vi.fn()}
        fotoFile={null}
        fotoPreviewUrl={null}
        uploadingPhoto={false}
        onSelectPhotoFile={vi.fn()}
        endereco=""
        onChangeEndereco={vi.fn()}
        locatingGps={false}
        onRequestGps={vi.fn()}
        matchedBairroAgenda={null}
        isBairroHoje={false}
        submitting={false}
        errorMessage="Atendimento disponível apenas em Ubatuba-SP."
        onSubmit={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId("coco-wizard-step-5"));
    expect(screen.getByTestId("coco-wizard-gps-btn")).toHaveTextContent(
      /Usar meu GPS para preencher a rua exata/i,
    );
    expect(screen.getByTestId("coco-wizard-error-banner")).toHaveTextContent(
      /Atendimento disponível apenas em Ubatuba-SP/i,
    );
  });
});
