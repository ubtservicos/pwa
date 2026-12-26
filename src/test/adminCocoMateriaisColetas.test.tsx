import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "fs";
import { resolve } from "path";

const mockSelectOptions = vi.fn();
const mockUpdateOption = vi.fn();
const mockInsertOption = vi.fn();
const mockToastShow = vi.fn();

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (table: string) => {
      if (table === "coco_opcoes_coleta") {
        return {
          select: () => ({
            order: () => ({
              order: () => {
                const chain: any = {
                  eq: () => mockSelectOptions(),
                  then: (resolveFn: any, rejectFn: any) =>
                    Promise.resolve(mockSelectOptions()).then(resolveFn, rejectFn),
                };
                return chain;
              },
            }),
          }),
          update: (payload: unknown) => {
            mockUpdateOption(payload);
            return {
              eq: () => Promise.resolve({ error: null }),
            };
          },
          insert: (payload: any) => ({
            select: () => ({
              single: () => mockInsertOption(payload),
            }),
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

vi.mock("@/components/admin/AdminToast", () => ({
  useAdminToast: () => ({
    show: (...args: unknown[]) => mockToastShow(...args),
  }),
}));

import { COCO_NAV_ITEMS } from "@/layouts/AdminLayout";
import AdminCocoMateriaisColetasPage from "@/pages/admin/AdminCocoMateriaisColetasPage";
import { CocoCollectionWizardModal } from "@/components/coco/CocoCollectionWizardModal";
import {
  DEFAULT_COCO_OPTIONS_LIST,
  groupCocoOptions,
  resolveCocoOptionLabel,
  slugifyCocoOptionCode,
  type CocoOptionItem,
} from "@/lib/cocoOptionsCatalog";

describe("v1.49.0 — Coleta Seletiva: Página Admin 'Materiais e Coletas' e Catálogo Dinâmico no App", () => {
  const sampleCatalog: CocoOptionItem[] = [
    {
      id: "opt-1",
      grupo: "material",
      codigo: "plastico",
      label: "Plástico",
      descricao: "Garrafas PET",
      icone: "♻️",
      ordem: 10,
      ativo: true,
    },
    {
      id: "opt-2",
      grupo: "material",
      codigo: "vidro",
      label: "Vidro",
      descricao: "Embalado",
      icone: "🫙",
      ordem: 20,
      ativo: false,
    },
    {
      id: "opt-3",
      grupo: "quantidade",
      codigo: "1 a 2 sacolas (pequeno)",
      label: "1 a 2 sacolas",
      descricao: "Pequeno",
      icone: null,
      ordem: 10,
      ativo: true,
    },
    {
      id: "opt-4",
      grupo: "local_coleta",
      codigo: "Na calçada / frente de casa",
      label: "Na calçada / frente de casa",
      descricao: "Acesso livre",
      icone: null,
      ordem: 10,
      ativo: true,
    },
    {
      id: "opt-5",
      grupo: "embalagem",
      codigo: "preset_saco_verde",
      label: "Saco Verde",
      descricao: "Saco reciclável verde",
      icone: "🟢",
      ordem: 10,
      ativo: true,
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    mockSelectOptions.mockResolvedValue({ data: sampleCatalog, error: null });
    mockInsertOption.mockImplementation((payload: any) =>
      Promise.resolve({
        data: { id: "opt-new-1", ...payload },
        error: null,
      }),
    );
  });

  it("1. Sidebar de Coleta Seletiva inclui 'Materiais e Coletas' apontando para /admin/coco/materiais-coletas", () => {
    const item = COCO_NAV_ITEMS.find((i) => i.path === "/admin/coco/materiais-coletas");
    expect(item).toBeDefined();
    expect(item?.label).toBe("Materiais e Coletas");
  });

  it("2. AdminCocoMateriaisColetasPage renderiza as 4 abas com contadores, alterna toggle ON/OFF e cria novo item com slug único", async () => {
    render(
      <MemoryRouter initialEntries={["/admin/coco/materiais-coletas"]}>
        <AdminCocoMateriaisColetasPage />
      </MemoryRouter>,
    );

    await screen.findByTestId("coco-option-row-plastico");

    // 4 abas presentes com contadores ativos/total
    expect(screen.getByTestId("coco-options-tab-material")).toHaveTextContent("Tipos de materiais");
    expect(screen.getByTestId("coco-options-count-material")).toHaveTextContent("1 / 2");
    expect(screen.getByTestId("coco-options-tab-quantidade")).toHaveTextContent("Tipos de Quantidade");
    expect(screen.getByTestId("coco-options-tab-local_coleta")).toHaveTextContent("Local de coleta");
    expect(screen.getByTestId("coco-options-tab-embalagem")).toHaveTextContent("Tipos de embalagem");

    // Toggle ON/OFF imediato em 'plastico' (true -> false)
    const toggleBtn = screen.getByTestId("coco-option-toggle-plastico");
    expect(toggleBtn).toHaveAttribute("aria-checked", "true");
    fireEvent.click(toggleBtn);

    await waitFor(() => {
      expect(mockUpdateOption).toHaveBeenCalledWith({ ativo: false });
      expect(screen.getByTestId("coco-option-toggle-plastico")).toHaveAttribute("aria-checked", "false");
    });

    // Adicionar novo material
    fireEvent.click(screen.getByTestId("coco-options-add-btn"));
    expect(screen.getByTestId("coco-option-modal")).toBeInTheDocument();

    fireEvent.change(screen.getByTestId("coco-option-label-input"), {
      target: { value: "Pilhas e Baterias" },
    });
    fireEvent.change(screen.getByTestId("coco-option-descricao-input"), {
      target: { value: "Embaladas separadamente" },
    });
    fireEvent.change(screen.getByTestId("coco-option-icone-input"), {
      target: { value: "🔋" },
    });
    fireEvent.click(screen.getByTestId("coco-option-save-btn"));

    await waitFor(() => {
      expect(mockInsertOption).toHaveBeenCalledWith(
        expect.objectContaining({
          grupo: "material",
          codigo: "pilhas_e_baterias",
          label: "Pilhas e Baterias",
          icone: "🔋",
          ativo: true,
        }),
      );
      expect(screen.getByTestId("coco-option-row-pilhas_e_baterias")).toBeInTheDocument();
    });
  });

  it("3. CocoCollectionWizardModal exibe apenas itens ativo=true e renderiza novos itens cadastrados no Admin", () => {
    const customActiveCatalog: CocoOptionItem[] = [
      ...sampleCatalog.filter((i) => i.ativo),
      {
        id: "opt-pilhas",
        grupo: "material",
        codigo: "pilhas_e_baterias",
        label: "Pilhas e Baterias",
        descricao: "Separadas",
        icone: "🔋",
        ordem: 90,
        ativo: true,
      },
    ];
    const grouped = groupCocoOptions(customActiveCatalog);

    render(
      <CocoCollectionWizardModal
        isOpen={true}
        onClose={vi.fn()}
        materiaisSel={[]}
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
        endereco=""
        onChangeEndereco={vi.fn()}
        locatingGps={false}
        onRequestGps={vi.fn()}
        matchedBairroAgenda={null}
        isBairroHoje={true}
        submitting={false}
        onSubmit={vi.fn()}
        optionsByGroup={grouped}
        allCatalogOptions={customActiveCatalog}
      />,
    );

    // Ativo aparece; inativo (vidro) NÃO aparece; novo (pilhas_e_baterias) aparece!
    expect(screen.getByTestId("coco-material-opt-plastico")).toBeInTheDocument();
    expect(screen.getByTestId("coco-material-opt-pilhas_e_baterias")).toBeInTheDocument();
    expect(screen.queryByTestId("coco-material-opt-vidro")).not.toBeInTheDocument();

    // Helpers de slug e resolução de rótulo
    expect(slugifyCocoOptionCode("embalagem", "Big Bag", ["preset_saco_verde"])).toBe("preset_big_bag");
    expect(slugifyCocoOptionCode("material", "Plástico", ["plastico"])).toBe("plastico_2");
    expect(resolveCocoOptionLabel("material", "pilhas_e_baterias", customActiveCatalog)).toBe(
      "Pilhas e Baterias",
    );
    expect(DEFAULT_COCO_OPTIONS_LIST.length).toBe(22);
  });

  it("4. Contrato da migration 20261215040000_coco_materiais_e_coletas_catalog.sql, rota em App.tsx e SW v79", () => {
    const migSrc = readFileSync(
      resolve(process.cwd(), "supabase/migrations/20261215040000_coco_materiais_e_coletas_catalog.sql"),
      "utf-8",
    );
    expect(migSrc).toContain("CREATE TABLE IF NOT EXISTS public.coco_opcoes_coleta");
    expect(migSrc).toContain("('material', 'quantidade', 'local_coleta', 'embalagem')");
    expect(migSrc).toContain("ENABLE ROW LEVEL SECURITY");
    expect(migSrc).toContain("public.is_admin() OR public.is_coco_operacional()");
    expect(migSrc).toContain("ON CONFLICT (grupo, codigo) DO NOTHING");
    expect(migSrc).toContain("ADD COLUMN IF NOT EXISTS embalagem text");
    expect(migSrc).toContain("NOTIFY pgrst, 'reload schema'");

    const appSrc = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf-8");
    expect(appSrc).toContain('path="/admin/coco/materiais-coletas"');

    const swSrc = readFileSync(resolve(process.cwd(), "public/sw.js"), "utf-8");
    const htmlSrc = readFileSync(resolve(process.cwd(), "index.html"), "utf-8");
    expect(swSrc).toContain("ubt-v104-prod-20261222");
    expect(htmlSrc).toContain("sw.js?v=20261222_v104");
  });
});
