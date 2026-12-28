import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import {
  buildArteCulturaShareMessage,
  buildArteCulturaWhatsappUrl,
  shareArteCulturaOnWhatsapp,
} from "@/utils/arteCulturaShare";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: mocks.rpc,
    from: mocks.from,
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "u-art-1" } }, error: null }),
    },
    storage: {
      from: vi.fn(),
    },
  },
}));

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    uid: "u-art-1",
    name: "Artista Caiçara",
    email: "artista@ubt.com.br",
  }),
}));

vi.mock("@/hooks/useGeolocation", () => ({
  useGeolocation: () => ({ address: "", lat: null, lng: null }),
}));

vi.mock("@/hooks/useCanonicalUserPrefill", () => ({
  cleanNonPlaceholderName: (v?: string | null) => String(v || "").trim(),
  useCanonicalUserPrefill: () => ({
    prefill: {
      address: { bairro: "Centro" },
      personal: { nome_completo: "Artista Caiçara", chave_pix: "" },
      business: { chave_pix_doacao: "", titular_pix_doacao: "" },
    },
  }),
}));

vi.mock("@/components/UBTMap", () => ({
  UBTMap: ({ children }: any) => <div>{children}</div>,
  UBATUBA_CENTER: { lat: -23.4339, lng: -45.0839 },
  isValidLatLng: () => false,
}));

import ArteCulturaDiscoveryPage from "@/pages/ArteCulturaDiscoveryPage";
import PrestadorArteCulturaEventosPage from "@/pages/prestador/PrestadorArteCulturaEventosPage";

function buildQueryChain(result: { data: any; error: any }) {
  const chain: any = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    order: vi.fn(() => Promise.resolve(result)),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
  };
  return chain;
}

describe("v1.61.1 — Arte & Cultura: Botão Compacto e Legível de Compartilhar no WhatsApp", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("1. Helper gera mensagem limpa (sem undefined/null) e abre https://wa.me/?text=... com _blank + noopener,noreferrer", () => {
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);

    const msg = buildArteCulturaShareMessage(
      {
        id: "ev-fandango-1",
        titulo: "Roda de Fandango Caiçara",
        data_inicio: "2026-12-30T20:00:00-03:00",
        local_nome: "Praça da Baleia",
        bairro: "Itaguá",
        entrada_tipo: "gratuita",
        info_entrada: null,
        org_nome: "Coletivo Maré Viva",
      },
      "https://ubtservicos.vercel.app",
    );

    expect(msg).toContain("Roda de Fandango Caiçara");
    expect(msg).toContain("Praça da Baleia · Itaguá — Ubatuba/SP");
    expect(msg).toContain("Entrada Gratuita");
    expect(msg).toContain("https://ubtservicos.vercel.app/app/arte-cultura?evento=ev-fandango-1");
    expect(msg).not.toContain("undefined");
    expect(msg).not.toContain("null");

    const url = shareArteCulturaOnWhatsapp(
      {
        id: "ev-fandango-1",
        titulo: "Roda de Fandango Caiçara",
        data_inicio: "2026-12-30T20:00:00-03:00",
        local_nome: "Praça da Baleia",
        bairro: "Itaguá",
        entrada_tipo: "gratuita",
      },
      "https://ubtservicos.vercel.app",
    );

    expect(url).toBe(
      buildArteCulturaWhatsappUrl(
        {
          id: "ev-fandango-1",
          titulo: "Roda de Fandango Caiçara",
          data_inicio: "2026-12-30T20:00:00-03:00",
          local_nome: "Praça da Baleia",
          bairro: "Itaguá",
          entrada_tipo: "gratuita",
        },
        "https://ubtservicos.vercel.app",
      ),
    );
    expect(url.startsWith("https://wa.me/?text=")).toBe(true);
    expect(openSpy).toHaveBeenCalledWith(url, "_blank", "noopener,noreferrer");
    openSpy.mockRestore();
  });

  it("2. Vitrine (/app/arte-cultura): renderiza botão compacto WhatsApp com font-sans e stopPropagation sem abrir o modal de detalhes", async () => {
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    mocks.rpc.mockResolvedValue({
      data: [
        {
          id: "ev-disc-1",
          organizacao_id: "org-1",
          titulo: "Sarau na Praia Vermelha",
          segmento_cultural: "musica",
          descricao: "Música autoral e poesia à beira-mar.",
          capa_url: null,
          data_inicio: "2026-12-31T18:30:00-03:00",
          data_fim: null,
          local_nome: "Quiosque Central",
          endereco: "Av. da Praia, 100",
          bairro: "Praia Vermelha",
          cidade: "Ubatuba",
          latitude: null,
          longitude: null,
          entrada_tipo: "gratuita",
          info_entrada: null,
          chave_pix_doacao: null,
          titular_pix_doacao: null,
          cnpj_ou_doc_exibicao: null,
          link_externo_apoio: null,
          org_nome: "Troupe Caiçara",
          org_tipo_atuacao: "coletivo",
          org_link_rede_social: null,
          org_cnpj_responsavel: null,
        },
      ],
      error: null,
    });

    render(
      <MemoryRouter initialEntries={["/app/arte-cultura"]}>
        <ArteCulturaDiscoveryPage />
      </MemoryRouter>,
    );

    const shareBtn = await screen.findByTestId("arte-cultura-whatsapp-share-ev-disc-1");
    expect(shareBtn).toHaveClass("font-sans");
    expect(shareBtn).toHaveTextContent("WhatsApp");
    expect(shareBtn).toHaveAttribute(
      "aria-label",
      "Compartilhar evento Sarau na Praia Vermelha no WhatsApp",
    );

    fireEvent.click(shareBtn);
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(String(openSpy.mock.calls[0][0])).toContain("https://wa.me/?text=");
    expect(openSpy.mock.calls[0][1]).toBe("_blank");
    expect(openSpy.mock.calls[0][2]).toBe("noopener,noreferrer");
    // stopPropagation: o modal de detalhes NÃO deve abrir ao clicar no botão WhatsApp
    expect(screen.queryByTestId("arte-event-detail-modal")).not.toBeInTheDocument();

    // Ao clicar no card, o modal abre e também oferece o botão WhatsApp
    fireEvent.click(screen.getByTestId("arte-event-card-ev-disc-1"));
    expect(await screen.findByTestId("arte-cultura-whatsapp-share-modal-ev-disc-1")).toBeInTheDocument();
    openSpy.mockRestore();
  });

  it("3. Painel do Prestador (/app/prestador/arte-cultura/eventos): exibe botão compacto WhatsApp em cada evento criado", async () => {
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    mocks.from.mockImplementation((table: string) => {
      if (table === "arte_cultura_organizacoes") {
        return buildQueryChain({
          data: {
            id: "org-1",
            user_id: "u-art-1",
            nome_evento_ou_entidade: "Coletivo Maré Viva",
            tipo_atuacao: "coletivo",
            segmento_cultural: "musica",
            kyc_status: "approved",
          },
          error: null,
        });
      }
      if (table === "arte_cultura_eventos") {
        return buildQueryChain({
          data: [
            {
              id: "ev-prest-1",
              organizacao_id: "org-1",
              user_id: "u-art-1",
              titulo: "Oficina de Violão Caiçara",
              segmento_cultural: "oficina",
              descricao: "Oficina aberta para moradores e visitantes.",
              capa_url: null,
              data_inicio: "2026-12-30T15:00:00-03:00",
              data_fim: null,
              local_nome: "Casa da Cultura",
              endereco: "Rua Guarani, 45",
              bairro: "Centro",
              cidade: "Ubatuba",
              latitude: null,
              longitude: null,
              entrada_tipo: "contribuicao_voluntaria",
              info_entrada: "Chapéu livre",
              chave_pix_doacao: null,
              titular_pix_doacao: null,
              cnpj_ou_doc_exibicao: null,
              link_externo_apoio: null,
              status: "published",
            },
          ],
          error: null,
        });
      }
      return buildQueryChain({ data: [], error: null });
    });

    render(
      <MemoryRouter initialEntries={["/app/prestador/arte-cultura/eventos"]}>
        <PrestadorArteCulturaEventosPage />
      </MemoryRouter>,
    );

    const shareBtn = await screen.findByTestId("arte-cultura-whatsapp-share-ev-prest-1");
    expect(shareBtn).toHaveClass("font-sans");
    expect(shareBtn).toHaveTextContent("WhatsApp");

    fireEvent.click(shareBtn);
    await waitFor(() => expect(openSpy).toHaveBeenCalledTimes(1));
    const decoded = decodeURIComponent(String(openSpy.mock.calls[0][0]));
    expect(decoded).toContain("Oficina de Violão Caiçara");
    expect(decoded).toContain("Coletivo Maré Viva");
    expect(decoded).not.toContain("undefined");
    openSpy.mockRestore();
  });

  it("4. Service Worker v108 e versão v1.61.1 sincronizados", () => {
    const sw = fs.readFileSync(path.join(process.cwd(), "public/sw.js"), "utf-8");
    const html = fs.readFileSync(path.join(process.cwd(), "index.html"), "utf-8");
    expect(sw).toContain("ubt-v108-prod-20261228");
    expect(html).toContain("/sw.js?v=20261228_v108");
  });
});
