import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";
import {
  GpsAddressNumberModal,
  parseGpsReverseAddress,
  buildFullGpsAddress,
} from "@/components/shared/GpsAddressNumberModal";
import { CocoCollectionWizardModal } from "@/components/coco/CocoCollectionWizardModal";

const mockReverseGeocode = vi.fn();

vi.mock("@/lib/geoService", () => ({
  reverseGeocode: (...args: any[]) => mockReverseGeocode(...args),
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ uid: "user-coco-1", email: "user@ubt.com", role: "usuario" }),
}));

vi.mock("@/hooks/useGeolocation", () => ({
  useGeolocation: () => ({
    coords: { lat: -23.4332, lng: -45.0834 },
    address: "Rua Otávio da Silva Frade, Estufa II, Ubatuba",
    refresh: vi.fn(),
  }),
}));

vi.mock("@/components/UBTMap", () => ({
  default: ({ children }: any) => <div data-testid="ubt-map-stub">{children}</div>,
  MapFlyTo: () => null,
  isValidLatLng: () => true,
}));

vi.mock("@vis.gl/react-google-maps", () => ({
  AdvancedMarker: ({ children }: any) => <div>{children}</div>,
}));

vi.mock("@/components/notifications/InAppNotificationBell", () => ({
  default: () => <div data-testid="notif-bell-stub" />,
  sendInAppNotification: vi.fn(),
}));

vi.mock("@/components/notifications/CocoSmartBanner", () => ({
  default: ({ onCtaClick }: any) => (
    <button type="button" data-testid="smart-banner-marcar-ponto" onClick={onCtaClick}>
      Marcar Ponto →
    </button>
  ),
}));

function buildChain(rows: any = []) {
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    order: () => chain,
    limit: () => chain,
    insert: () => chain,
    maybeSingle: () => Promise.resolve({ data: Array.isArray(rows) ? rows[0] || null : rows, error: null }),
    single: () => Promise.resolve({ data: { id: "ponto-new-1" }, error: null }),
    then: (resolve: any) => Promise.resolve({ data: Array.isArray(rows) ? rows : [], error: null }).then(resolve),
  };
  return chain;
}

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: () => buildChain([]),
    channel: () => ({
      on: () => ({ subscribe: () => ({}) }),
    }),
    removeChannel: vi.fn(),
  },
}));

import CocoPage from "@/pages/CocoPage";

describe("v1.19.1 — Coco 5-step clickable modal, multiselect, standardized tabs & GpsAddressNumberModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockReverseGeocode.mockResolvedValue("Rua Otávio da Silva Frade, Estufa II, Ubatuba - SP");
  });

  it("1. Menu superior da Coleta Seletiva renderiza Informar, Acompanhar e Contribuir com ícone acima do texto (flex-col) e fonte reduzida", () => {
    render(
      <MemoryRouter initialEntries={["/app/coco"]}>
        <CocoPage />
      </MemoryRouter>,
    );

    const tabInformar = screen.getByTestId("coco-tab-informar");
    const tabAcompanhar = screen.getByTestId("coco-tab-acompanhar");
    const tabContribuir = screen.getByTestId("coco-tab-contribuir");

    for (const tab of [tabInformar, tabAcompanhar, tabContribuir]) {
      expect(tab.className).toContain("flex-col");
      expect(tab.innerHTML).toContain("text-[10px]");
    }
  });

  it("2. Botão Marcar Ponto abre modal de 5 etapas clicáveis na ordem exata e permite multi-seleção em Materiais, Quantidades e Embalagens", async () => {
    render(
      <MemoryRouter initialEntries={["/app/coco"]}>
        <CocoPage />
      </MemoryRouter>,
    );

    // Abre via botão "Marcar Ponto →" do banner
    fireEvent.click(screen.getByTestId("smart-banner-marcar-ponto"));
    expect(screen.getByTestId("coco-wizard-modal")).toBeTruthy();

    // Passo 1: Tipo de material (MULTI-SELEÇÃO)
    expect(screen.getByTestId("coco-wizard-panel-1")).toBeTruthy();
    fireEvent.click(screen.getByTestId("coco-material-opt-plastico"));
    fireEvent.click(screen.getByTestId("coco-material-opt-vidro"));
    expect(screen.getByTestId("coco-materiais-count").textContent).toContain("2 selecionados");

    // Passo 2: Quantidade (MULTI-SELEÇÃO) — navegação clicando no step 2
    fireEvent.click(screen.getByTestId("coco-wizard-step-2"));
    expect(screen.getByTestId("coco-wizard-panel-2")).toBeTruthy();
    fireEvent.click(screen.getByTestId("coco-qty-opt-1 a 2 sacolas (pequeno)"));
    fireEvent.click(screen.getByTestId("coco-qty-opt-Caixas / Fardos fechados"));
    expect(screen.getByTestId("coco-quantidades-count").textContent).toContain("2 selecionadas");

    // Passo 3: Local da coleta — navegação via botão Próximo
    fireEvent.click(screen.getByTestId("coco-wizard-next-btn"));
    expect(screen.getByTestId("coco-wizard-panel-3")).toBeTruthy();
    fireEvent.click(screen.getByTestId("coco-local-opt-Na calçada / frente de casa"));

    // Passo 4: Foto ou Embalagem (MULTI-SELEÇÃO) — navegação clicando no step 4
    fireEvent.click(screen.getByTestId("coco-wizard-step-4"));
    expect(screen.getByTestId("coco-wizard-panel-4")).toBeTruthy();
    fireEvent.click(screen.getByTestId("coco-embalagem-opt-preset_saco_verde"));
    fireEvent.click(screen.getByTestId("coco-embalagem-opt-preset_caixa_papelao"));
    expect(screen.getByTestId("coco-embalagem-chip-preset_saco_verde")).toBeTruthy();
    expect(screen.getByTestId("coco-embalagem-chip-preset_caixa_papelao")).toBeTruthy();

    // Passo 5: Endereço — navegação clicando no step 5 e confirmação GPS via modal compartilhado
    fireEvent.click(screen.getByTestId("coco-wizard-step-5"));
    expect(screen.getByTestId("coco-wizard-panel-5")).toBeTruthy();

    // Pode voltar clicando diretamente no step 1
    fireEvent.click(screen.getByTestId("coco-wizard-step-1"));
    expect(screen.getByTestId("coco-wizard-panel-1")).toBeTruthy();
    expect(screen.getByTestId("coco-materiais-count").textContent).toContain("2 selecionados");

    // Volta ao step 5 e aciona GPS -> abre GpsAddressNumberModal
    fireEvent.click(screen.getByTestId("coco-wizard-step-5"));
    fireEvent.click(screen.getByTestId("coco-wizard-gps-btn"));
    const gpsModal = await screen.findByTestId("gps-address-number-modal");
    expect(gpsModal).toBeTruthy();
    expect(screen.getByText("A rua identificada está correta?")).toBeTruthy();

    fireEvent.change(screen.getByTestId("gps-modal-numero-input"), { target: { value: "420" } });
    fireEvent.click(screen.getByTestId("gps-modal-confirm-btn"));

    const addrInput = screen.getByTestId("coco-wizard-address-input") as HTMLInputElement;
    expect(addrInput.value).toContain("Rua Otávio da Silva Frade, 420");
    expect(addrInput.value).toContain("Estufa II");
  });

  it("3. GpsAddressNumberModal parseia rua/bairro/cidade, permite editar rua e marcar Sem número (S/N), e está integrado em Mototaxistas e Carros", () => {
    const parsed = parseGpsReverseAddress("Rua Otávio da Silva Frade, Estufa II, Ubatuba - SP");
    expect(parsed.rua).toBe("Rua Otávio da Silva Frade");
    expect(parsed.bairro).toBe("Estufa II");
    expect(parsed.cidade).toBe("Ubatuba");

    expect(
      buildFullGpsAddress({
        rua: "Rua das Palmeiras",
        numero: "S/N",
        semNumero: true,
        bairro: "Itaguá",
        cidade: "Ubatuba",
      }),
    ).toBe("Rua das Palmeiras, S/N — Itaguá, Ubatuba");

    const onConfirm = vi.fn();
    render(
      <GpsAddressNumberModal
        isOpen
        initialAddress="Rua Vizinha, Itaguá, Ubatuba - SP"
        onClose={vi.fn()}
        onConfirm={onConfirm}
      />,
    );

    fireEvent.change(screen.getByTestId("gps-modal-rua-input"), {
      target: { value: "Rua Correta" },
    });
    fireEvent.click(screen.getByTestId("gps-modal-sn-checkbox"));
    fireEvent.click(screen.getByTestId("gps-modal-confirm-btn"));

    expect(onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({
        rua: "Rua Correta",
        numero: "S/N",
        bairro: "Itaguá",
        cidade: "Ubatuba",
        fullAddress: "Rua Correta, S/N — Itaguá, Ubatuba",
      }),
    );

    // Garante integração em MototaxiTomador.tsx e CarroTomador.tsx
    const motoSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/MototaxiTomador.tsx"),
      "utf8",
    );
    const carroSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/CarroTomador.tsx"),
      "utf8",
    );
    expect(motoSrc).toContain("GpsAddressNumberModal");
    expect(carroSrc).toContain("GpsAddressNumberModal");
  });

  it("4. (v1.19.2) Rodapé fixo navega por Próximo (1->5) e Voltar, exibe Concluir na Etapa 5 acionando onSubmit, e mostra 'Foto anexada' sem expor nome numérico longo", () => {
    const onSubmit = vi.fn();
    const fakePhoto = new File(["img"], "17964059049388111359256216027838.jpg", {
      type: "image/jpeg",
    });

    render(
      <CocoCollectionWizardModal
        isOpen
        onClose={vi.fn()}
        materiaisSel={["plastico", "vidro"]}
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
        fotoFile={fakePhoto}
        fotoPreviewUrl="blob:preview-1"
        uploadingPhoto={false}
        onSelectPhotoFile={vi.fn()}
        endereco="Rua Otávio da Silva Frade, 420 — Estufa II, Ubatuba"
        onChangeEndereco={vi.fn()}
        locatingGps={false}
        onRequestGps={vi.fn()}
        matchedBairroAgenda={null}
        isBairroHoje={false}
        submitting={false}
        onSubmit={onSubmit}
      />,
    );

    // Pílulas dos 5 steps sem truncamento com rótulos curtos exatos
    expect(screen.getByTestId("coco-wizard-step-1").textContent).toContain("Material");
    expect(screen.getByTestId("coco-wizard-step-2").textContent).toContain("Qtd.");
    expect(screen.getByTestId("coco-wizard-step-3").textContent).toContain("Local");
    expect(screen.getByTestId("coco-wizard-step-4").textContent).toContain("Embalagem");
    expect(screen.getByTestId("coco-wizard-step-5").textContent).toContain("Endereço");

    // Etapa 1: Voltar desabilitado, Próximo avança para Etapa 2
    const prevBtn = () => screen.getByTestId("coco-wizard-prev-btn") as HTMLButtonElement;
    expect(prevBtn().disabled).toBe(true);
    expect(screen.getByTestId("coco-wizard-panel-1")).toBeTruthy();

    fireEvent.click(screen.getByTestId("coco-wizard-next-btn"));
    expect(screen.getByTestId("coco-wizard-panel-2")).toBeTruthy();
    expect(prevBtn().disabled).toBe(false);

    fireEvent.click(screen.getByTestId("coco-wizard-next-btn"));
    expect(screen.getByTestId("coco-wizard-panel-3")).toBeTruthy();

    fireEvent.click(screen.getByTestId("coco-wizard-next-btn"));
    expect(screen.getByTestId("coco-wizard-panel-4")).toBeTruthy();

    // Testa retorno via Voltar (4 -> 3) e avanço novamente até 5
    fireEvent.click(prevBtn());
    expect(screen.getByTestId("coco-wizard-panel-3")).toBeTruthy();
    fireEvent.click(screen.getByTestId("coco-wizard-next-btn"));
    expect(screen.getByTestId("coco-wizard-panel-4")).toBeTruthy();
    fireEvent.click(screen.getByTestId("coco-wizard-next-btn"));
    expect(screen.getByTestId("coco-wizard-panel-5")).toBeTruthy();

    // Resumo do descarte exibe "Foto anexada" sem expor nome numérico longo da câmera
    const summaryEmbalagem = screen.getByTestId("coco-summary-embalagem");
    expect(summaryEmbalagem.textContent).toContain("Foto anexada");
    expect(summaryEmbalagem.textContent).not.toContain("17964059049388111359256216027838.jpg");

    // Etapa 5: botão "Concluir" visível e aciona onSubmit
    const submitBtn = screen.getByTestId("coco-wizard-submit-btn");
    expect(submitBtn.textContent).toContain("Concluir");
    fireEvent.click(submitBtn);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("5. (v1.20.0) Hierarquia estrita de z-index: CocoPage Sheet (1010) < BottomNav (1500) < CocoCollectionWizardModal (10050) < GpsAddressNumberModal (10100) < Manual de Descarte (10200), zero Leaflet, + auto-update PWA SW v7", () => {
    const bottomNavSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/app/BottomNav.tsx"),
      "utf8",
    );
    const bottomNavLightSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/prestador/BottomNavLight.tsx"),
      "utf8",
    );
    const cocoPageSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/CocoPage.tsx"),
      "utf8",
    );

    const extractZ = (src: string, pattern: RegExp) => {
      const m = src.match(pattern);
      return m ? Number(m[1]) : NaN;
    };

    const bottomNavZ = extractZ(bottomNavSrc, /zIndex:\s*(\d+)/);
    const bottomNavLightZ = extractZ(bottomNavLightSrc, /zIndex:\s*(\d+)/);
    const manualDicaZ = extractZ(cocoPageSrc, /data-testid="coco-material-dica-modal"[\s\S]{0,200}?zIndex:\s*(\d+)/);
    const cocoSheetZ = extractZ(cocoPageSrc, /data-testid="coco-bottom-sheet"[\s\S]{0,120}?z-\[(\d+)\]/);

    // Zero resíduo de Leaflet em CocoPage e respiro pb-28 no bottom sheet
    expect(cocoPageSrc.toLowerCase()).not.toContain("leaflet");
    expect(cocoPageSrc).toContain("pb-28");

    render(
      <>
        <CocoCollectionWizardModal
          isOpen
          onClose={vi.fn()}
          materiaisSel={["plastico"]}
          onToggleMaterial={vi.fn()}
          dicasMateriais={{}}
          onOpenMaterialDica={vi.fn()}
          quantidadesSel={[]}
          onToggleQuantidade={vi.fn()}
          quantidadeExtra=""
          onChangeQuantidadeExtra={vi.fn()}
          localColeta=""
          onChangeLocalColeta={vi.fn()}
          localObservacao=""
          onChangeLocalObservacao={vi.fn()}
          embalagensSel={[]}
          onToggleEmbalagem={vi.fn()}
          fotoFile={null}
          fotoPreviewUrl={null}
          uploadingPhoto={false}
          onSelectPhotoFile={vi.fn()}
          endereco="Rua A, 10"
          onChangeEndereco={vi.fn()}
          locatingGps={false}
          onRequestGps={vi.fn()}
          matchedBairroAgenda={null}
          isBairroHoje={false}
          submitting={false}
          onSubmit={vi.fn()}
        />
        <GpsAddressNumberModal
          isOpen
          initialAddress="Rua A, Itaguá, Ubatuba - SP"
          onClose={vi.fn()}
          onConfirm={vi.fn()}
        />
      </>,
    );

    const wizardZ = Number(screen.getByTestId("coco-wizard-modal").style.zIndex);
    const gpsZ = Number(screen.getByTestId("gps-address-number-modal").style.zIndex);

    expect(cocoSheetZ).toBe(1010);
    expect(bottomNavZ).toBe(1500);
    expect(bottomNavLightZ).toBe(1500);
    expect(wizardZ).toBe(10050);
    expect(gpsZ).toBe(10100);
    expect(manualDicaZ).toBe(10200);

    expect(bottomNavZ).toBeGreaterThan(cocoSheetZ);
    expect(wizardZ).toBeGreaterThan(bottomNavZ);
    expect(wizardZ).toBeGreaterThan(bottomNavLightZ);
    expect(gpsZ).toBeGreaterThan(wizardZ);
    expect(manualDicaZ).toBeGreaterThan(gpsZ);

    // Verifica auto-update PWA no sw.js e index.html
    const swSrc = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf8");
    const indexHtmlSrc = fs.readFileSync(path.resolve(process.cwd(), "index.html"), "utf8");
    expect(swSrc).toContain("ubt-v102-prod-20261222");
    expect(swSrc).toContain("skipWaiting");
    expect(swSrc).toContain("clients.claim");
    expect(swSrc).toContain("caches.delete");
    expect(indexHtmlSrc).toContain("controllerchange");
    expect(indexHtmlSrc).toContain("updateViaCache: 'none'");
    expect(indexHtmlSrc).toContain("sw.js?v=20261222_v102");
  });
});
