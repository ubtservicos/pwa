import { useState, useEffect, useMemo } from "react";
import {
  AlertTriangle,
  ArrowUpDown,
  Calendar,
  Clock,
  Edit3,
  MapPin,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { Card, PrimaryButton, GhostButton } from "@/components/admin/ui";
import { useAdminToast } from "@/components/admin/AdminToast";
import { supabase } from "@/lib/supabase";
import {
  getModalidadeMeta,
  resolveEntryFrequencia,
  resolveEntryModalidade,
  resolveEntryTurno,
  WEEKDAY_ORDER,
  normalizeLocationText,
  type CocoAgendaFrequencia,
  type CocoAgendaModalidade,
  type CocoAgendaTurno,
} from "@/lib/cocoAgendaMatcher";

export interface AgendaBairro {
  id: string;
  bairro_nome: string;
  dia_semana: string;
  turno?: CocoAgendaTurno | string | null;
  horario_inicio: string;
  horario_fim: string;
  modalidade?: CocoAgendaModalidade | string | null;
  frequencia?: CocoAgendaFrequencia | string | null;
  apelidos?: string[] | null;
  referencia_geo?: string | null;
  lat_ref?: number | null;
  lng_ref?: number | null;
  ordem_rota?: number | null;
  is_active: boolean;
  ativo?: boolean | null;
  versao_controle?: string | null;
}

export const DIAS_SEMANA = [
  "Segunda-feira",
  "Terça-feira",
  "Quarta-feira",
  "Quinta-feira",
  "Sexta-feira",
  "Sábado",
  "Domingo",
];

export const BAIRROS_OFICIAIS_UBATUBA = [
  "Acaraú",
  "Angelim",
  "Barra da Lagoa",
  "Barra Seca",
  "Cachoeira dos Macacos",
  "Centro",
  "Coletas pontuais",
  "Enseada",
  "Estufa I",
  "Estufa II",
  "Ilha dos Pescadores",
  "Ipiranguinha",
  "Itaguá",
  "Jardim Carolina",
  "Jardim Samambaia",
  "Lázaro",
  "Marafunda",
  "Mato Dentro",
  "Morro da Moças",
  "Pão de Açúcar",
  "Parque dos Ministérios",
  "Parque Guarani",
  "Parque Vivamar",
  "Pedreira Baixa",
  "Perequê Açu",
  "Perequê Mirim",
  "PEV Almada",
  "PEV Félix",
  "PEV Praia Dura",
  "PEV PVSul",
  "PEV Quilombo Itamambuca",
  "Praia Grande",
  "Ressaca",
  "Saco da Ribeira",
  "Santa Casa e Escolas",
  "Santa Rita",
  "Silop",
  "Soares Ipiranguinha",
  "Sumaré (ao lado Samambaia)",
  "Sumaré (ao lado Silop)",
  "Sumidouro",
  "Taquaral",
  "Tenório",
  "Toninhas",
  "Toninhas (Ponto de Coleta)",
  "Ubatuba Country",
  "Umuarama",
  "Usina Velha",
  "Vermelha do Centro",
].sort((a, b) => a.localeCompare(b, "pt-BR"));

type SortColumn = "bairro" | "dia" | "modalidade" | "frequencia" | "status";

export default function AdminCocoAgenda() {
  const toast = useAdminToast();
  const [agendas, setAgendas] = useState<AgendaBairro[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingAgenda, setEditingAgenda] = useState<AgendaBairro | null>(null);

  // Filtros e ordenação
  const [filterDia, setFilterDia] = useState<string>("all");
  const [filterModalidade, setFilterModalidade] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [sortCol, setSortCol] = useState<SortColumn>("dia");
  const [sortAsc, setSortAsc] = useState<boolean>(true);

  // Form modal
  const [agendaBairroNome, setAgendaBairroNome] = useState(BAIRROS_OFICIAIS_UBATUBA[0]);
  const [agendaDiaSemana, setAgendaDiaSemana] = useState("Segunda-feira");
  const [agendaTurno, setAgendaTurno] = useState<CocoAgendaTurno>("manha");
  const [agendaHoraInicio, setAgendaHoraInicio] = useState("08:00");
  const [agendaHoraFim, setAgendaHoraFim] = useState("12:00");
  const [agendaModalidade, setAgendaModalidade] = useState<CocoAgendaModalidade>("porta_a_porta");
  const [agendaFrequencia, setAgendaFrequencia] = useState<CocoAgendaFrequencia>("semanal");
  const [agendaApelidosStr, setAgendaApelidosStr] = useState("");
  const [agendaReferenciaGeo, setAgendaReferenciaGeo] = useState("");
  const [agendaOrdemRota, setAgendaOrdemRota] = useState<number>(100);
  const [isAgendaModalOpen, setIsAgendaModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  // Modal de exclusão (zero window.confirm)
  const [deleteTarget, setDeleteTarget] = useState<AgendaBairro | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchAgendas = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("coco_agenda_bairros")
        .select("*")
        .order("ordem_rota", { ascending: true });

      if (!error && Array.isArray(data)) {
        setAgendas(data as AgendaBairro[]);
      } else if (error) {
        toast.show(`Erro ao carregar escalas: ${error.message}`);
      }
    } catch (e: any) {
      toast.show(`Erro de conexão ao carregar escalas: ${e?.message || "tente novamente."}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAgendas();
  }, []);

  const handleSort = (col: SortColumn) => {
    if (sortCol === col) {
      setSortAsc((prev) => !prev);
    } else {
      setSortCol(col);
      setSortAsc(true);
    }
  };

  const visibleAgendas = useMemo(() => {
    const q = normalizeLocationText(searchQuery);
    const filtered = agendas.filter((ag) => {
      if (filterDia !== "all" && ag.dia_semana !== filterDia) return false;
      const mod = resolveEntryModalidade(ag);
      if (filterModalidade !== "all" && mod !== filterModalidade) return false;
      if (q) {
        const hay = [
          ag.bairro_nome,
          ag.referencia_geo || "",
          ...(Array.isArray(ag.apelidos) ? ag.apelidos : []),
        ]
          .map((s) => normalizeLocationText(s))
          .join(" ");
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return filtered.sort((a, b) => {
      let cmp = 0;
      if (sortCol === "bairro") {
        cmp = a.bairro_nome.localeCompare(b.bairro_nome, "pt-BR");
      } else if (sortCol === "dia") {
        const da = WEEKDAY_ORDER[normalizeLocationText(a.dia_semana)] ?? 99;
        const db = WEEKDAY_ORDER[normalizeLocationText(b.dia_semana)] ?? 99;
        if (da !== db) cmp = da - db;
        else {
          const ta = resolveEntryTurno(a) === "manha" ? 0 : 1;
          const tb = resolveEntryTurno(b) === "manha" ? 0 : 1;
          cmp = ta !== tb ? ta - tb : Number(a.ordem_rota ?? 100) - Number(b.ordem_rota ?? 100);
        }
      } else if (sortCol === "modalidade") {
        cmp = resolveEntryModalidade(a).localeCompare(resolveEntryModalidade(b));
      } else if (sortCol === "frequencia") {
        cmp = resolveEntryFrequencia(a).localeCompare(resolveEntryFrequencia(b));
      } else if (sortCol === "status") {
        cmp = Number(b.is_active) - Number(a.is_active);
      }
      return sortAsc ? cmp : -cmp;
    });
  }, [agendas, filterDia, filterModalidade, searchQuery, sortCol, sortAsc]);

  const countsByModalidade = useMemo(() => {
    const active = agendas.filter((a) => a.is_active !== false);
    return {
      total: active.length,
      porta_a_porta: active.filter((a) => resolveEntryModalidade(a) === "porta_a_porta").length,
      pev: active.filter((a) => resolveEntryModalidade(a) === "pev").length,
      ponto_coleta: active.filter((a) => resolveEntryModalidade(a) === "ponto_coleta").length,
      coleta_pontual: active.filter((a) => resolveEntryModalidade(a) === "coleta_pontual").length,
    };
  }, [agendas]);

  const handleOpenAgendaModal = (agenda?: AgendaBairro) => {
    if (agenda) {
      const t = resolveEntryTurno(agenda);
      setEditingAgenda(agenda);
      setAgendaBairroNome(agenda.bairro_nome);
      setAgendaDiaSemana(agenda.dia_semana);
      setAgendaTurno(t);
      setAgendaHoraInicio(agenda.horario_inicio || (t === "tarde" ? "13:00" : "08:00"));
      setAgendaHoraFim(agenda.horario_fim || (t === "tarde" ? "17:30" : "12:00"));
      setAgendaModalidade(resolveEntryModalidade(agenda));
      setAgendaFrequencia(resolveEntryFrequencia(agenda));
      setAgendaApelidosStr(Array.isArray(agenda.apelidos) ? agenda.apelidos.join(", ") : "");
      setAgendaReferenciaGeo(agenda.referencia_geo || "");
      setAgendaOrdemRota(Number(agenda.ordem_rota ?? 100));
    } else {
      setEditingAgenda(null);
      setAgendaBairroNome(BAIRROS_OFICIAIS_UBATUBA[0]);
      setAgendaDiaSemana("Segunda-feira");
      setAgendaTurno("manha");
      setAgendaHoraInicio("08:00");
      setAgendaHoraFim("12:00");
      setAgendaModalidade("porta_a_porta");
      setAgendaFrequencia("semanal");
      setAgendaApelidosStr("");
      setAgendaReferenciaGeo("");
      setAgendaOrdemRota(100);
    }
    setIsAgendaModalOpen(true);
  };

  const handleTurnoChange = (nextTurno: CocoAgendaTurno) => {
    setAgendaTurno(nextTurno);
    if (nextTurno === "manha") {
      setAgendaHoraInicio("08:00");
      setAgendaHoraFim("12:00");
    } else {
      setAgendaHoraInicio("13:00");
      setAgendaHoraFim("17:30");
    }
  };

  const handleSaveAgenda = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanBairro = agendaBairroNome.normalize("NFC").trim();
    const cleanDia = agendaDiaSemana.normalize("NFC").trim();
    const parsedApelidos = agendaApelidosStr
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const cleanRefGeo = agendaReferenciaGeo.trim() || null;

    if (!cleanBairro) {
      toast.show("Informe o bairro, PEV ou ponto de coleta.");
      return;
    }

    if (agendaHoraInicio >= agendaHoraFim) {
      toast.show("O horário de início deve ser anterior ao horário de término.");
      return;
    }

    const hasDuplicate = agendas.some(
      (a) =>
        a.id !== editingAgenda?.id &&
        a.bairro_nome.normalize("NFC").trim().toLowerCase() === cleanBairro.toLowerCase() &&
        a.dia_semana.normalize("NFC").trim().toLowerCase() === cleanDia.toLowerCase() &&
        resolveEntryTurno(a) === agendaTurno &&
        resolveEntryModalidade(a) === agendaModalidade,
    );
    if (hasDuplicate) {
      toast.show(
        `Já existe uma rota cadastrada para ${cleanBairro} em ${cleanDia} (${agendaTurno === "manha" ? "Manhã" : "Tarde"}) nesta modalidade.`,
      );
      return;
    }

    setSaving(true);
    try {
      const payload = {
        bairro_nome: cleanBairro,
        dia_semana: cleanDia,
        turno: agendaTurno,
        horario_inicio: agendaHoraInicio,
        horario_fim: agendaHoraFim,
        modalidade: agendaModalidade,
        frequencia: agendaFrequencia,
        apelidos: parsedApelidos,
        referencia_geo: cleanRefGeo,
        ordem_rota: Number.isFinite(agendaOrdemRota) ? agendaOrdemRota : 100,
      };

      if (editingAgenda) {
        const { data, error } = await supabase
          .from("coco_agenda_bairros")
          .update(payload as any)
          .eq("id", editingAgenda.id)
          .select("id")
          .maybeSingle();

        if (error) throw error;
        if (!data) throw new Error("Nenhuma escala atualizada. Verifique suas permissões.");
        toast.show(`Escala de ${cleanBairro} atualizada com sucesso!`);
      } else {
        const { data, error } = await supabase
          .from("coco_agenda_bairros")
          .insert([
            {
              ...payload,
              is_active: true,
              ativo: true,
              versao_controle: "custom",
            } as any,
          ])
          .select("id")
          .single();

        if (error) throw error;
        if (!data) throw new Error("Falha ao confirmar inserção no banco de dados.");
        toast.show(`${cleanBairro} adicionado à escala de coleta!`);
      }

      setIsAgendaModalOpen(false);
      await fetchAgendas();
    } catch (err: any) {
      console.error("[AdminCocoAgenda] Erro ao salvar escala:", err);
      const isDup =
        err?.code === "23505" ||
        String(err?.message || "").toLowerCase().includes("duplicate") ||
        String(err?.message || "").toLowerCase().includes("unique");
      toast.show(
        isDup
          ? `Já existe uma escala cadastrada para ${cleanBairro} neste dia/turno/modalidade.`
          : `Erro ao salvar escala no banco: ${err?.message || "verifique sua conexão."}`,
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleAgendaActive = async (id: string, currentStatus: boolean) => {
    const nextStatus = !currentStatus;
    setAgendas((prev) =>
      prev.map((a) => (a.id === id ? { ...a, is_active: nextStatus, ativo: nextStatus } : a)),
    );

    try {
      const { data, error } = await supabase
        .from("coco_agenda_bairros")
        .update({ is_active: nextStatus, ativo: nextStatus } as any)
        .eq("id", id)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Alteração não aplicada no banco.");
      toast.show(`Status da rota ${nextStatus ? "ativado" : "pausado"} com sucesso!`);
      await fetchAgendas();
    } catch (err: any) {
      setAgendas((prev) =>
        prev.map((a) => (a.id === id ? { ...a, is_active: currentStatus, ativo: currentStatus } : a)),
      );
      toast.show(`Erro ao atualizar status da rota: ${err?.message || "tente novamente."}`);
    }
  };

  const handleConfirmDeleteAgenda = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const { data, error } = await supabase
        .from("coco_agenda_bairros")
        .delete()
        .eq("id", deleteTarget.id)
        .select("id");
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("Exclusão não aplicada no banco.");
      toast.show(`Rota "${deleteTarget.bairro_nome}" removida da escala.`);
      setDeleteTarget(null);
      await fetchAgendas();
    } catch (err: any) {
      toast.show(`Erro ao remover rota: ${err?.message || "verifique sua conexão."}`);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div style={{ maxWidth: 1240, margin: "0 auto", padding: "24px 20px" }}>
      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 20, flexWrap: "wrap", gap: 16 }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
            <div style={{ width: 36, height: 36, borderRadius: 10, background: "rgba(13,184,126,0.15)", display: "flex", alignItems: "center", justifyContent: "center", color: "#0DB87E" }}>
              <Calendar size={20} />
            </div>
            <h1 style={{ fontFamily: "Syne", fontSize: 24, fontWeight: 700, margin: 0, color: "var(--admin-text)" }}>
              Agenda Inteligente Côco &amp; Cia (Controle 07.2025)
            </h1>
          </div>
          <p style={{ fontFamily: "DM Sans", fontSize: 14, color: "var(--admin-subtle)", margin: 0 }}>
            Rotas Porta a Porta, PEVs, Pontos de Coleta e Coletas Pontuais com apelidos e desambiguação geográfica.
          </p>
        </div>

        <button
          type="button"
          data-testid="admin-coco-agenda-add-btn"
          onClick={() => handleOpenAgendaModal()}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            background: "#0DB87E",
            color: "#09090B",
            border: "none",
            borderRadius: 10,
            padding: "10px 18px",
            fontFamily: "Syne",
            fontWeight: 800,
            fontSize: 13,
            cursor: "pointer",
            boxShadow: "0 4px 12px rgba(13,184,126,0.3)",
          }}
        >
          <Plus size={16} /> Adicionar Rota de Bairro / PEV
        </button>
      </div>

      {/* KPIs rápidos */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12, marginBottom: 18 }}>
        {[
          { label: "Total Ativos", value: countsByModalidade.total, color: "#0DB87E" },
          { label: "🟢 Porta a Porta", value: countsByModalidade.porta_a_porta, color: "#10B981" },
          { label: "🟡 PEVs", value: countsByModalidade.pev, color: "#F59E0B" },
          { label: "🟡 Pontos de Coleta", value: countsByModalidade.ponto_coleta, color: "#FBBF24" },
          { label: "🔵 Coletas Pontuais", value: countsByModalidade.coleta_pontual, color: "#38BDF8" },
        ].map((kpi) => (
          <Card key={kpi.label} style={{ padding: "12px 16px" }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: "var(--admin-subtle)", textTransform: "uppercase" }}>
              {kpi.label}
            </div>
            <div style={{ fontFamily: "Syne", fontSize: 22, fontWeight: 800, color: kpi.color, marginTop: 4 }}>
              {kpi.value}
            </div>
          </Card>
        ))}
      </div>

      {/* Barra de Filtros: Busca + Dia + Modalidade */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", marginBottom: 16 }}>
        <div style={{ position: "relative", flex: "1 1 240px", minWidth: 200 }}>
          <Search size={14} style={{ position: "absolute", left: 12, top: 12, color: "var(--admin-muted)" }} />
          <input
            type="text"
            data-testid="admin-coco-agenda-search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar bairro, PEV ou apelido (ex.: PVSul, Itamambuca, Sumaré)..."
            style={{
              width: "100%",
              height: 38,
              background: "var(--admin-surface)",
              border: "1px solid var(--admin-border)",
              borderRadius: 10,
              padding: "0 12px 0 34px",
              color: "var(--admin-text)",
              fontSize: 13,
              outline: "none",
            }}
          />
        </div>

        <select
          data-testid="admin-coco-agenda-filter-dia"
          value={filterDia}
          onChange={(e) => setFilterDia(e.target.value)}
          style={{
            height: 38,
            background: "var(--admin-surface)",
            border: "1px solid var(--admin-border)",
            borderRadius: 10,
            padding: "0 12px",
            color: "var(--admin-text)",
            fontSize: 13,
            cursor: "pointer",
          }}
        >
          <option value="all">Todos os Dias</option>
          {DIAS_SEMANA.map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>

        <select
          data-testid="admin-coco-agenda-filter-modalidade"
          value={filterModalidade}
          onChange={(e) => setFilterModalidade(e.target.value)}
          style={{
            height: 38,
            background: "var(--admin-surface)",
            border: "1px solid var(--admin-border)",
            borderRadius: 10,
            padding: "0 12px",
            color: "var(--admin-text)",
            fontSize: 13,
            cursor: "pointer",
          }}
        >
          <option value="all">Todas as Modalidades</option>
          <option value="porta_a_porta">🟢 Porta a Porta</option>
          <option value="pev">🟡 PEV</option>
          <option value="ponto_coleta">🟡 Ponto de Coleta</option>
          <option value="coleta_pontual">🔵 Coleta Pontual</option>
        </select>
      </div>

      <Card style={{ padding: 0, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left", fontFamily: "DM Sans", fontSize: 13 }}>
          <thead>
            <tr style={{ background: "var(--admin-bg)", borderBottom: "1px solid var(--admin-border)", color: "var(--admin-subtle)", fontSize: 11, textTransform: "uppercase" }}>
              <th style={{ padding: "14px 16px", cursor: "pointer" }} onClick={() => handleSort("bairro")}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  Localidade / Apelidos <ArrowUpDown size={12} />
                </span>
              </th>
              <th style={{ padding: "14px 16px", cursor: "pointer" }} onClick={() => handleSort("dia")}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  Dia &amp; Turno <ArrowUpDown size={12} />
                </span>
              </th>
              <th style={{ padding: "14px 16px", cursor: "pointer" }} onClick={() => handleSort("modalidade")}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  Modalidade <ArrowUpDown size={12} />
                </span>
              </th>
              <th style={{ padding: "14px 16px", cursor: "pointer" }} onClick={() => handleSort("frequencia")}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  Frequência <ArrowUpDown size={12} />
                </span>
              </th>
              <th style={{ padding: "14px 16px", cursor: "pointer" }} onClick={() => handleSort("status")}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  Status <ArrowUpDown size={12} />
                </span>
              </th>
              <th style={{ padding: "14px 16px", textAlign: "right" }}>Ações</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} style={{ padding: "40px 20px", textAlign: "center", color: "var(--admin-muted)" }}>
                  Carregando rotas da agenda oficial...
                </td>
              </tr>
            ) : visibleAgendas.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ padding: "40px 20px", textAlign: "center", color: "var(--admin-muted)" }}>
                  Nenhuma rota encontrada para os filtros selecionados.
                </td>
              </tr>
            ) : (
              visibleAgendas.map((ag) => {
                const modMeta = getModalidadeMeta(ag.modalidade);
                const turno = resolveEntryTurno(ag);
                const freq = resolveEntryFrequencia(ag);
                const apelidosList = Array.isArray(ag.apelidos) ? ag.apelidos : [];

                return (
                  <tr key={ag.id} data-testid={`admin-coco-agenda-row-${ag.id}`} style={{ borderBottom: "1px solid var(--admin-border)" }}>
                    <td style={{ padding: "14px 16px", color: "var(--admin-text)" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 700 }}>
                        <MapPin size={14} color="#0DB87E" />
                        <span>{ag.bairro_nome}</span>
                      </div>
                      {ag.referencia_geo && (
                        <div style={{ fontSize: 11, color: "#F59E0B", marginTop: 2 }}>
                          Ref.: {ag.referencia_geo}
                        </div>
                      )}
                      {apelidosList.length > 0 && (
                        <div style={{ fontSize: 11, color: "var(--admin-muted)", marginTop: 2 }}>
                          Apelidos: {apelidosList.join(", ")}
                        </div>
                      )}
                    </td>

                    <td style={{ padding: "14px 16px" }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 5, background: "rgba(13,184,126,0.1)", color: "#0DB87E", padding: "3px 9px", borderRadius: 8, fontWeight: 700, fontSize: 12 }}>
                        <Calendar size={12} /> {ag.dia_semana}
                      </span>
                      <div style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 12, color: "var(--admin-subtle)", marginTop: 4 }}>
                        <Clock size={12} color="#0DB87E" />
                        <span>
                          {turno === "tarde" ? "Tarde" : "Manhã"} · {ag.horario_inicio}–{ag.horario_fim}
                        </span>
                      </div>
                    </td>

                    <td style={{ padding: "14px 16px" }}>
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          padding: "4px 10px",
                          borderRadius: 999,
                          fontSize: 11,
                          fontWeight: 700,
                          background:
                            modMeta.tone === "emerald"
                              ? "rgba(16,185,129,0.14)"
                              : modMeta.tone === "amber"
                                ? "rgba(245,158,11,0.16)"
                                : "rgba(56,189,248,0.16)",
                          color:
                            modMeta.tone === "emerald"
                              ? "#10B981"
                              : modMeta.tone === "amber"
                                ? "#F59E0B"
                                : "#38BDF8",
                        }}
                      >
                        {modMeta.badgeText}
                      </span>
                    </td>

                    <td style={{ padding: "14px 16px" }}>
                      {freq === "quinzenal" ? (
                        <span style={{ display: "inline-flex", alignItems: "center", padding: "3px 9px", borderRadius: 999, fontSize: 11, fontWeight: 800, background: "rgba(245,158,11,0.18)", color: "#F59E0B" }}>
                          ⏱ Quinzenal (15x15)
                        </span>
                      ) : (
                        <span style={{ fontSize: 12, color: "var(--admin-subtle)" }}>Semanal</span>
                      )}
                    </td>

                    <td style={{ padding: "14px 16px" }}>
                      <button
                        type="button"
                        onClick={() => handleToggleAgendaActive(ag.id, ag.is_active)}
                        style={{
                          border: "none",
                          background: ag.is_active ? "rgba(13,184,126,0.15)" : "var(--admin-border)",
                          color: ag.is_active ? "#0DB87E" : "var(--admin-muted)",
                          padding: "4px 10px",
                          borderRadius: 999,
                          fontSize: 11,
                          fontWeight: 700,
                          cursor: "pointer",
                        }}
                      >
                        {ag.is_active ? "🟢 Ativo" : "⚪ Pausado"}
                      </button>
                    </td>

                    <td style={{ padding: "14px 16px", textAlign: "right" }}>
                      <div style={{ display: "inline-flex", gap: 6 }}>
                        <button
                          type="button"
                          onClick={() => handleOpenAgendaModal(ag)}
                          style={{ background: "transparent", border: "none", color: "var(--admin-subtle)", cursor: "pointer", padding: 6 }}
                          title="Editar Rota"
                        >
                          <Edit3 size={16} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(ag)}
                          style={{ background: "transparent", border: "none", color: "#E84040", cursor: "pointer", padding: 6 }}
                          title="Remover Rota"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </Card>

      {/* Modal de Criar / Editar Rota */}
      {isAgendaModalOpen && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", backdropFilter: "blur(4px)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1100, padding: 16 }}>
          <div style={{ background: "var(--admin-surface)", border: "1px solid var(--admin-border)", borderRadius: 16, width: "100%", maxWidth: 520, maxHeight: "92vh", overflowY: "auto", padding: 24 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
              <h3 style={{ fontFamily: "Syne", fontSize: 18, fontWeight: 700, margin: 0, color: "var(--admin-text)" }}>
                {editingAgenda ? "Editar Rota da Agenda" : "Adicionar Rota / PEV / Ponto"}
              </h3>
              <button type="button" onClick={() => setIsAgendaModalOpen(false)} style={{ background: "transparent", border: "none", color: "var(--admin-subtle)", cursor: "pointer" }}>
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveAgenda} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div>
                <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "var(--admin-subtle)", marginBottom: 6 }}>
                  Bairro, PEV ou Ponto de Coleta *
                </label>
                <input
                  type="text"
                  list="ubt-bairros-oficiais-list"
                  required
                  value={agendaBairroNome}
                  onChange={(e) => setAgendaBairroNome(e.target.value)}
                  placeholder="Ex.: PEV PVSul, Estufa II, Sumaré (ao lado Silop)..."
                  style={{ width: "100%", background: "var(--admin-bg)", border: "1px solid var(--admin-border)", borderRadius: 8, padding: "10px 12px", color: "var(--admin-text)", fontSize: 14 }}
                />
                <datalist id="ubt-bairros-oficiais-list">
                  {BAIRROS_OFICIAIS_UBATUBA.map((b) => (
                    <option key={b} value={b} />
                  ))}
                </datalist>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <div>
                  <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "var(--admin-subtle)", marginBottom: 6 }}>
                    Modalidade *
                  </label>
                  <select
                    value={agendaModalidade}
                    onChange={(e) => setAgendaModalidade(e.target.value as CocoAgendaModalidade)}
                    style={{ width: "100%", background: "var(--admin-bg)", border: "1px solid var(--admin-border)", borderRadius: 8, padding: "10px 12px", color: "var(--admin-text)", fontSize: 13 }}
                  >
                    <option value="porta_a_porta">🟢 Porta a Porta</option>
                    <option value="pev">🟡 PEV</option>
                    <option value="ponto_coleta">🟡 Ponto de Coleta</option>
                    <option value="coleta_pontual">🔵 Coleta Pontual</option>
                  </select>
                </div>

                <div>
                  <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "var(--admin-subtle)", marginBottom: 6 }}>
                    Frequência *
                  </label>
                  <select
                    value={agendaFrequencia}
                    onChange={(e) => setAgendaFrequencia(e.target.value as CocoAgendaFrequencia)}
                    style={{ width: "100%", background: "var(--admin-bg)", border: "1px solid var(--admin-border)", borderRadius: 8, padding: "10px 12px", color: "var(--admin-text)", fontSize: 13 }}
                  >
                    <option value="semanal">Semanal</option>
                    <option value="quinzenal">Quinzenal (15x15 dias)</option>
                  </select>
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <div>
                  <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "var(--admin-subtle)", marginBottom: 6 }}>
                    Dia da Semana *
                  </label>
                  <select
                    value={agendaDiaSemana}
                    onChange={(e) => setAgendaDiaSemana(e.target.value)}
                    style={{ width: "100%", background: "var(--admin-bg)", border: "1px solid var(--admin-border)", borderRadius: 8, padding: "10px 12px", color: "var(--admin-text)", fontSize: 13 }}
                  >
                    {DIAS_SEMANA.map((dia) => (
                      <option key={dia} value={dia}>{dia}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "var(--admin-subtle)", marginBottom: 6 }}>
                    Turno *
                  </label>
                  <select
                    value={agendaTurno}
                    onChange={(e) => handleTurnoChange(e.target.value as CocoAgendaTurno)}
                    style={{ width: "100%", background: "var(--admin-bg)", border: "1px solid var(--admin-border)", borderRadius: 8, padding: "10px 12px", color: "var(--admin-text)", fontSize: 13 }}
                  >
                    <option value="manha">Manhã (08:00)</option>
                    <option value="tarde">Tarde (13:00)</option>
                  </select>
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 90px", gap: 12 }}>
                <div>
                  <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "var(--admin-subtle)", marginBottom: 6 }}>
                    Início
                  </label>
                  <input
                    type="time"
                    required
                    value={agendaHoraInicio}
                    onChange={(e) => setAgendaHoraInicio(e.target.value)}
                    style={{ width: "100%", background: "var(--admin-bg)", border: "1px solid var(--admin-border)", borderRadius: 8, padding: "10px 12px", color: "var(--admin-text)", fontSize: 13 }}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "var(--admin-subtle)", marginBottom: 6 }}>
                    Término
                  </label>
                  <input
                    type="time"
                    required
                    value={agendaHoraFim}
                    onChange={(e) => setAgendaHoraFim(e.target.value)}
                    style={{ width: "100%", background: "var(--admin-bg)", border: "1px solid var(--admin-border)", borderRadius: 8, padding: "10px 12px", color: "var(--admin-text)", fontSize: 13 }}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "var(--admin-subtle)", marginBottom: 6 }}>
                    Ordem
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={999}
                    value={agendaOrdemRota}
                    onChange={(e) => setAgendaOrdemRota(Number(e.target.value) || 100)}
                    style={{ width: "100%", background: "var(--admin-bg)", border: "1px solid var(--admin-border)", borderRadius: 8, padding: "10px 10px", color: "var(--admin-text)", fontSize: 13 }}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "var(--admin-subtle)", marginBottom: 6 }}>
                  Apelidos / Sinônimos (separados por vírgula)
                </label>
                <input
                  type="text"
                  value={agendaApelidosStr}
                  onChange={(e) => setAgendaApelidosStr(e.target.value)}
                  placeholder="Ex.: PVSul, PV Sul, Praia Vermelha do Sul"
                  style={{ width: "100%", background: "var(--admin-bg)", border: "1px solid var(--admin-border)", borderRadius: 8, padding: "10px 12px", color: "var(--admin-text)", fontSize: 13 }}
                />
              </div>

              <div>
                <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "var(--admin-subtle)", marginBottom: 6 }}>
                  Referência Geográfica (opcional — útil para homônimos ou observação 15x15)
                </label>
                <input
                  type="text"
                  value={agendaReferenciaGeo}
                  onChange={(e) => setAgendaReferenciaGeo(e.target.value)}
                  placeholder="Ex.: ao lado Samambaia, ao lado Silop, 15x15 dias"
                  style={{ width: "100%", background: "var(--admin-bg)", border: "1px solid var(--admin-border)", borderRadius: 8, padding: "10px 12px", color: "var(--admin-text)", fontSize: 13 }}
                />
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 12, marginTop: 8 }}>
                <GhostButton type="button" onClick={() => setIsAgendaModalOpen(false)}>
                  Cancelar
                </GhostButton>
                <PrimaryButton type="submit" disabled={saving}>
                  {saving ? "Salvando..." : editingAgenda ? "Salvar Alterações" : "Adicionar Rota"}
                </PrimaryButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Confirmação de Remoção (zero window.confirm) */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="admin-coco-agenda-delete-modal"
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.75)", backdropFilter: "blur(4px)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1200, padding: 16 }}
        >
          <div style={{ background: "var(--admin-surface)", border: "1px solid rgba(232,64,64,0.45)", borderRadius: 16, width: "100%", maxWidth: 400, padding: 22 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
              <AlertTriangle size={20} color="#E84040" />
              <h3 style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 800, margin: 0, color: "var(--admin-text)" }}>
                Remover rota da agenda?
              </h3>
            </div>
            <p style={{ fontSize: 13, color: "var(--admin-subtle)", margin: "0 0 18px" }}>
              Tem certeza que deseja remover <strong>{deleteTarget.bairro_nome}</strong> ({deleteTarget.dia_semana}) da escala de coleta?
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <GhostButton type="button" onClick={() => setDeleteTarget(null)} disabled={deleting}>
                Cancelar
              </GhostButton>
              <button
                type="button"
                data-testid="admin-coco-agenda-confirm-delete"
                disabled={deleting}
                onClick={() => void handleConfirmDeleteAgenda()}
                style={{
                  padding: "9px 16px",
                  borderRadius: 10,
                  background: "#E84040",
                  color: "#FFFFFF",
                  border: "none",
                  fontFamily: "Syne",
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: deleting ? "wait" : "pointer",
                }}
              >
                {deleting ? "Removendo..." : "Confirmar Remoção"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
