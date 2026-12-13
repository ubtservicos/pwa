import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";

const { mockAgendaRowsRef } = vi.hoisted(() => ({
  mockAgendaRowsRef: { current: [] as any[] },
}));

function makeQueryChain(rows: any[]) {
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    order: () => chain,
    maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
    single: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
    then: (resolve: any, reject?: any) =>
      Promise.resolve({ data: rows, error: null }).then(resolve, reject),
  };
  return chain;
}

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (table: string) => ({
      select: () => {
        if (table === "coco_agenda_bairros") return makeQueryChain(mockAgendaRowsRef.current);
        return makeQueryChain([]);
      },
      insert: () => ({ select: () => ({ single: () => Promise.resolve({ data: { id: "new-1" }, error: null }) }) }),
      update: () => ({ eq: () => ({ select: () => ({ maybeSingle: () => Promise.resolve({ data: { id: "upd-1" }, error: null }) }) }) }),
      delete: () => ({ eq: () => ({ select: () => Promise.resolve({ data: [{ id: "del-1" }], error: null }) }) }),
    }),
  },
}));

vi.mock("@/components/admin/AdminToast", () => ({
  useAdminToast: () => ({ show: vi.fn() }),
}));

import {
  matchCocoAgendaEntries,
  normalizeLocationText,
  type CocoAgendaEntry,
} from "@/lib/cocoAgendaMatcher";
import { CocoCollectionWizardModal } from "@/components/coco/CocoCollectionWizardModal";
import AdminCocoAgenda from "@/pages/admin/AdminCocoAgenda";

const OFFICIAL_SAMPLE_AGENDA: CocoAgendaEntry[] = [
  {
    id: "ag-sumare-samambaia",
    bairro_nome: "Sumaré (ao lado Samambaia)",
    dia_semana: "Terça-feira",
    turno: "manha",
    horario_inicio: "08:00",
    horario_fim: "12:00",
    modalidade: "porta_a_porta",
    frequencia: "semanal",
    apelidos: ["Sumare", "Sumaré", "Sumare Samambaia", "Sumaré ao lado Samambaia"],
    referencia_geo: "ao lado Samambaia",
    lat_ref: -23.4285,
    lng_ref: -45.0935,
    ordem_rota: 50,
    is_active: true,
    ativo: true,
  },
  {
    id: "ag-sumare-silop",
    bairro_nome: "Sumaré (ao lado Silop)",
    dia_semana: "Sexta-feira",
    turno: "tarde",
    horario_inicio: "13:00",
    horario_fim: "17:30",
    modalidade: "porta_a_porta",
    frequencia: "semanal",
    apelidos: ["Sumare", "Sumaré", "Sumare Silop", "Sumaré ao lado Silop"],
    referencia_geo: "ao lado Silop",
    lat_ref: -23.4388,
    lng_ref: -45.076,
    ordem_rota: 110,
    is_active: true,
    ativo: true,
  },
  {
    id: "ag-morro-mocas",
    bairro_nome: "Morro da Moças",
    dia_semana: "Terça-feira",
    turno: "tarde",
    horario_inicio: "13:00",
    horario_fim: "17:30",
    modalidade: "porta_a_porta",
    frequencia: "semanal",
    apelidos: ["Morro das Moças", "Morro das Mocas", "Morro da Mocas"],
    referencia_geo: null,
    lat_ref: -23.448,
    lng_ref: -45.084,
    ordem_rota: 100,
    is_active: true,
    ativo: true,
  },
  {
    id: "ag-estufa2-manha",
    bairro_nome: "Estufa II",
    dia_semana: "Quinta-feira",
    turno: "manha",
    horario_inicio: "08:00",
    horario_fim: "12:00",
    modalidade: "porta_a_porta",
    frequencia: "semanal",
    apelidos: ["Estufa 2"],
    referencia_geo: null,
    lat_ref: -23.452,
    lng_ref: -45.0785,
    ordem_rota: 20,
    is_active: true,
    ativo: true,
  },
  {
    id: "ag-estufa2-tarde",
    bairro_nome: "Estufa II",
    dia_semana: "Quinta-feira",
    turno: "tarde",
    horario_inicio: "13:00",
    horario_fim: "17:30",
    modalidade: "porta_a_porta",
    frequencia: "semanal",
    apelidos: ["Estufa 2"],
    referencia_geo: null,
    lat_ref: -23.452,
    lng_ref: -45.0785,
    ordem_rota: 110,
    is_active: true,
    ativo: true,
  },
  {
    id: "ag-pev-pvsul",
    bairro_nome: "PEV PVSul",
    dia_semana: "Quinta-feira",
    turno: "manha",
    horario_inicio: "08:00",
    horario_fim: "12:00",
    modalidade: "pev",
    frequencia: "semanal",
    apelidos: ["PVSul", "PV Sul", "Praia Vermelha do Sul", "Vermelha do Sul"],
    referencia_geo: null,
    lat_ref: -23.5085,
    lng_ref: -45.1745,
    ordem_rota: 40,
    is_active: true,
    ativo: true,
  },
  {
    id: "ag-pev-itamambuca",
    bairro_nome: "PEV Quilombo Itamambuca",
    dia_semana: "Sexta-feira",
    turno: "manha",
    horario_inicio: "08:00",
    horario_fim: "12:00",
    modalidade: "pev",
    frequencia: "semanal",
    apelidos: ["PEV Quilombo Itamb.", "Quilombo Itamb.", "Quilombo Itamambuca", "Itamambuca", "Praia de Itamambuca"],
    referencia_geo: null,
    lat_ref: -23.397,
    lng_ref: -45.0085,
    ordem_rota: 60,
    is_active: true,
    ativo: true,
  },
  {
    id: "ag-pev-almada",
    bairro_nome: "PEV Almada",
    dia_semana: "Sexta-feira",
    turno: "manha",
    horario_inicio: "08:00",
    horario_fim: "12:00",
    modalidade: "pev",
    frequencia: "quinzenal",
    apelidos: ["Almada", "Praia da Almada", "PEV Almada 15x15"],
    referencia_geo: "15x15 dias",
    lat_ref: -23.3535,
    lng_ref: -44.8925,
    ordem_rota: 70,
    is_active: true,
    ativo: true,
  },
  {
    id: "ag-toninhas-pap",
    bairro_nome: "Toninhas",
    dia_semana: "Terça-feira",
    turno: "tarde",
    horario_inicio: "13:00",
    horario_fim: "17:30",
    modalidade: "porta_a_porta",
    frequencia: "semanal",
    apelidos: ["Praia das Toninhas"],
    referencia_geo: null,
    lat_ref: -23.4895,
    lng_ref: -45.076,
    ordem_rota: 90,
    is_active: true,
    ativo: true,
  },
  {
    id: "ag-toninhas-pc",
    bairro_nome: "Toninhas (Ponto de Coleta)",
    dia_semana: "Quinta-feira",
    turno: "manha",
    horario_inicio: "08:00",
    horario_fim: "12:00",
    modalidade: "ponto_coleta",
    frequencia: "semanal",
    apelidos: ["Ponto de Coleta Toninhas", "Praia das Toninhas", "Toninhas"],
    referencia_geo: null,
    lat_ref: -23.4895,
    lng_ref: -45.076,
    ordem_rota: 100,
    is_active: true,
    ativo: true,
  },
  {
    id: "ag-vivamar-ter",
    bairro_nome: "Parque Vivamar",
    dia_semana: "Terça-feira",
    turno: "manha",
    horario_inicio: "08:00",
    horario_fim: "12:00",
    modalidade: "porta_a_porta",
    frequencia: "semanal",
    apelidos: ["Vivamar", "Pq Vivamar", "Pq. Vivamar"],
    referencia_geo: null,
    lat_ref: -23.4288,
    lng_ref: -45.0805,
    ordem_rota: 10,
    is_active: true,
    ativo: true,
  },
];

describe("v1.39.8 — Agenda Inteligente Côco & Cia (Controle 07.2025, Apelidos, Fuzzy, Desambiguação Sumaré e Modalidades)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAgendaRowsRef.current = OFFICIAL_SAMPLE_AGENDA;
  });

  it("1. Motor de apelidos/fuzzy resolve PVSul, Quilombo Itamambuca, Almada (15x15), Morro das Moças, Pq Vivamar, Estufa 2 e Toninhas", () => {
    expect(normalizeLocationText("Pq. Vivamar")).toBe("parque vivamar");

    // Praia Vermelha do Sul -> PEV PVSul (Quinta · Manhã 08:00 · pev)
    const pvsul = matchCocoAgendaEntries({ query: "Praia Vermelha do Sul", agenda: OFFICIAL_SAMPLE_AGENDA });
    expect(pvsul.matched).toBe(true);
    expect(pvsul.primaryEntry?.bairro_nome).toBe("PEV PVSul");
    expect(pvsul.primaryEntry?.dia_semana).toBe("Quinta-feira");
    expect(pvsul.primaryEntry?.horario_inicio).toBe("08:00");
    expect(pvsul.hasPev).toBe(true);

    // Itamambuca e Quilombo Itamb. -> PEV Quilombo Itamambuca (Sexta · Manhã 08:00 · pev)
    for (const q of ["Itamambuca", "Quilombo Itamb."]) {
      const itam = matchCocoAgendaEntries({ query: q, agenda: OFFICIAL_SAMPLE_AGENDA });
      expect(itam.matched).toBe(true);
      expect(itam.primaryEntry?.bairro_nome).toBe("PEV Quilombo Itamambuca");
      expect(itam.primaryEntry?.dia_semana).toBe("Sexta-feira");
      expect(itam.hasPev).toBe(true);
    }

    // Almada -> PEV Almada com frequencia 'quinzenal' (Sexta · Manhã 08:00 · 15x15 dias)
    const almada = matchCocoAgendaEntries({ query: "Almada", agenda: OFFICIAL_SAMPLE_AGENDA });
    expect(almada.matched).toBe(true);
    expect(almada.primaryEntry?.bairro_nome).toBe("PEV Almada");
    expect(almada.primaryEntry?.frequencia).toBe("quinzenal");
    expect(almada.primaryEntry?.referencia_geo).toBe("15x15 dias");
    expect(almada.hasQuinzenal).toBe(true);

    // Morro das Moças (com 's') -> Morro da Moças (Terça · Tarde 13:00 · porta_a_porta)
    const morro = matchCocoAgendaEntries({ query: "Morro das Moças", agenda: OFFICIAL_SAMPLE_AGENDA });
    expect(morro.matched).toBe(true);
    expect(morro.primaryEntry?.bairro_nome).toBe("Morro da Moças");
    expect(morro.primaryEntry?.dia_semana).toBe("Terça-feira");
    expect(morro.primaryEntry?.horario_inicio).toBe("13:00");
    expect(morro.hasPortaAPorta).toBe(true);

    // Estufa 2 -> retorna ambos os turnos de Quinta (08:00 e 13:00, porta_a_porta)
    const estufa2 = matchCocoAgendaEntries({ query: "Rua X, 420 — Estufa 2, Ubatuba", agenda: OFFICIAL_SAMPLE_AGENDA });
    expect(estufa2.matched).toBe(true);
    expect(estufa2.entries.length).toBe(2);
    expect(estufa2.entries.map((e) => e.horario_inicio)).toEqual(["08:00", "13:00"]);
    expect(estufa2.hasPortaAPorta).toBe(true);

    // Toninhas -> retorna Porta a Porta (Terça 13:00) + Ponto de Coleta (Quinta 08:00)
    const toninhas = matchCocoAgendaEntries({ query: "Toninhas", agenda: OFFICIAL_SAMPLE_AGENDA });
    expect(toninhas.matched).toBe(true);
    expect(toninhas.hasPortaAPorta).toBe(true);
    expect(toninhas.hasPontoColeta).toBe(true);
    expect(toninhas.entries.length).toBe(2);
  });

  it("2. Desambiguação geográfica automática dos dois 'Sumarés' (Samambaia vs Silop) com GPS e 1-toque sem GPS", () => {
    // Sumaré com GPS próximo ao Samambaia -> Terça · Manhã (08:00)
    const sumareSam = matchCocoAgendaEntries({
      query: "Sumaré",
      lat: -23.4284,
      lng: -45.0936,
      agenda: OFFICIAL_SAMPLE_AGENDA,
    });
    expect(sumareSam.matched).toBe(true);
    expect(sumareSam.matchType).toBe("geo_disambiguated");
    expect(sumareSam.needsDisambiguation).toBe(false);
    expect(sumareSam.primaryEntry?.bairro_nome).toBe("Sumaré (ao lado Samambaia)");
    expect(sumareSam.primaryEntry?.dia_semana).toBe("Terça-feira");
    expect(sumareSam.primaryEntry?.horario_inicio).toBe("08:00");

    // Sumaré com GPS próximo ao Silop -> Sexta · Tarde (13:00)
    const sumareSilop = matchCocoAgendaEntries({
      query: "Sumaré",
      lat: -23.4389,
      lng: -45.0758,
      agenda: OFFICIAL_SAMPLE_AGENDA,
    });
    expect(sumareSilop.matched).toBe(true);
    expect(sumareSilop.matchType).toBe("geo_disambiguated");
    expect(sumareSilop.needsDisambiguation).toBe(false);
    expect(sumareSilop.primaryEntry?.bairro_nome).toBe("Sumaré (ao lado Silop)");
    expect(sumareSilop.primaryEntry?.dia_semana).toBe("Sexta-feira");
    expect(sumareSilop.primaryEntry?.horario_inicio).toBe("13:00");

    // Sumaré SEM GPS -> needsDisambiguation = true retornando ambos
    const sumareNoGps = matchCocoAgendaEntries({
      query: "Sumaré",
      agenda: OFFICIAL_SAMPLE_AGENDA,
    });
    expect(sumareNoGps.matched).toBe(true);
    expect(sumareNoGps.needsDisambiguation).toBe(true);
    expect(sumareNoGps.disambiguationOptions.length).toBe(2);
  });

  it("3. UI do Wizard renderiza badges de modalidade (Porta a Porta, PEV, 15x15 dias) e desambiguação de 1 toque para Sumaré", () => {
    const almadaMatch = matchCocoAgendaEntries({ query: "Almada", agenda: OFFICIAL_SAMPLE_AGENDA });

    const { rerender } = render(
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
        endereco="Almada, Ubatuba"
        onChangeEndereco={vi.fn()}
        locatingGps={false}
        onRequestGps={vi.fn()}
        matchedBairroAgenda={almadaMatch.primaryEntry}
        agendaMatch={almadaMatch}
        isBairroHoje={false}
        submitting={false}
        onSubmit={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId("coco-wizard-step-5"));
    expect(screen.getByTestId("coco-agenda-modality-badge-pev")).toHaveTextContent(/PEV/i);
    expect(screen.getByTestId("coco-agenda-quinzenal-badge")).toHaveTextContent(/15 dias/i);

    // Rerender com Sumaré sem GPS -> exibe 2 botões de desambiguação
    const sumareNoGps = matchCocoAgendaEntries({ query: "Sumaré", agenda: OFFICIAL_SAMPLE_AGENDA });
    const onSelectOpt = vi.fn();

    rerender(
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
        endereco="Sumaré"
        onChangeEndereco={vi.fn()}
        locatingGps={false}
        onRequestGps={vi.fn()}
        matchedBairroAgenda={sumareNoGps.primaryEntry}
        agendaMatch={sumareNoGps}
        onSelectDisambiguatedOption={onSelectOpt}
        isBairroHoje={false}
        submitting={false}
        onSubmit={vi.fn()}
      />,
    );

    expect(screen.getByTestId("coco-agenda-disambiguation-box")).toBeInTheDocument();
    const firstOptBtn = screen.getByTestId(`coco-disambiguate-opt-${sumareNoGps.disambiguationOptions[0].key}`);
    fireEvent.click(firstOptBtn);
    expect(onSelectOpt).toHaveBeenCalledTimes(1);
  });

  it("4. AdminCocoAgenda exibe filtros por Dia e Modalidade, badge 15x15 e zero window.confirm()", async () => {
    const adminAgendaSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/admin/AdminCocoAgenda.tsx"),
      "utf8",
    );
    expect(adminAgendaSrc).not.toMatch(/window\.confirm\s*\(/);

    render(<AdminCocoAgenda />);
    expect(await screen.findByText("PEV Almada")).toBeInTheDocument();
    expect(screen.getByText(/Quinzenal \(15x15\)/i)).toBeInTheDocument();

    fireEvent.change(screen.getByTestId("admin-coco-agenda-filter-modalidade"), {
      target: { value: "pev" },
    });
    expect(screen.getByText("PEV PVSul")).toBeInTheDocument();
    expect(screen.queryByText("Estufa II")).toBeNull();
  });
});
