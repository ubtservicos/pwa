import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Clock,
  Compass,
  Edit3,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { SplitBrutoLiquidoInputs } from "@/components/SplitBrutoLiquidoInputs";
import {
  BOAT_TYPES,
  DIAS_SEMANA_BARCOS,
  UBATUBA_BOARDING_POINTS,
  calculateBarcoBookingPrice,
  formatBarcoBrl,
  getBoatTypeLabel,
  type BarcoEmbarcacaoRow,
  type BarcoRoteiroCombo,
  type BarcoRoteiroRow,
  type BarcoTipoKey,
} from "@/lib/barcosCatalog";
import { parseBrlNumberInput } from "@/lib/splitPriceCalculator";

interface ComboFormRow {
  id: string;
  nome: string;
  qtd_passageiros: string;
  preco_bruto: string;
  descricao: string;
  ativo: boolean;
}

export default function AdminBarcosRoteirosPage() {
  const [routes, setRoutes] = useState<BarcoRoteiroRow[]>([]);
  const [boats, setBoats] = useState<BarcoEmbarcacaoRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Filtros
  const [filterBoatId, setFilterBoatId] = useState("todos");
  const [filterType, setFilterType] = useState<"todos" | BarcoTipoKey>("todos");
  const [filterPonto, setFilterPonto] = useState("todos");
  const [filterStatus, setFilterStatus] = useState<"all" | "active" | "inactive">("all");
  const [search, setSearch] = useState("");

  // Modal Criar/Editar Roteiro
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRouteId, setEditingRouteId] = useState<string | null>(null);
  const [titulo, setTitulo] = useState("");
  const [descricao, setDescricao] = useState("");
  const [embarcacaoId, setEmbarcacaoId] = useState("");
  const [pontoEmbarque, setPontoEmbarque] = useState(UBATUBA_BOARDING_POINTS[0].nome);
  const [paradasText, setParadasText] = useState("");
  const [duracaoMin, setDuracaoMin] = useState("240");
  const [horariosText, setHorariosText] = useState("09:00, 13:30");
  const [diasSemana, setDiasSemana] = useState<string[]>(["seg", "ter", "qua", "qui", "sex", "sab", "dom"]);
  const [minPax, setMinPax] = useState("2");
  const [maxPax, setMaxPax] = useState("12");
  const [aceitaIndividual, setAceitaIndividual] = useState(true);
  const [precoIndividual, setPrecoIndividual] = useState("150,00");
  const [aceitaGrupo, setAceitaGrupo] = useState(true);
  const [precoGrupo, setPrecoGrupo] = useState("1450,00");
  const [combos, setCombos] = useState<ComboFormRow[]>([]);
  const [ativo, setAtivo] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [routesRes, boatsRes] = await Promise.all([
        supabase.from("barco_roteiros").select("*").order("created_at", { ascending: false }),
        supabase.from("barco_embarcacoes").select("*").order("nome_embarcacao", { ascending: true }),
      ]);
      if (routesRes.error) throw routesRes.error;
      setRoutes(Array.isArray(routesRes.data) ? (routesRes.data as unknown as BarcoRoteiroRow[]) : []);
      setBoats(Array.isArray(boatsRes.data) ? (boatsRes.data as unknown as BarcoEmbarcacaoRow[]) : []);
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao carregar roteiros de passeios.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const boatById = useMemo(() => new Map(boats.map((b) => [b.id, b])), [boats]);

  const filteredRoutes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return routes.filter((r) => {
      if (filterBoatId !== "todos" && r.embarcacao_id !== filterBoatId) return false;
      const boat = boatById.get(r.embarcacao_id);
      if (filterType !== "todos" && boat?.tipo_embarcacao !== filterType) return false;
      if (filterPonto !== "todos" && r.ponto_embarque !== filterPonto) return false;
      if (filterStatus === "active" && !r.ativo) return false;
      if (filterStatus === "inactive" && r.ativo) return false;
      if (!q) return true;
      return (
        r.titulo.toLowerCase().includes(q) ||
        r.ponto_embarque.toLowerCase().includes(q) ||
        String(boat?.nome_embarcacao || "").toLowerCase().includes(q)
      );
    });
  }, [routes, filterBoatId, filterType, filterPonto, filterStatus, search, boatById]);

  const selectedBoatForForm = boatById.get(embarcacaoId);

  const openCreateModal = () => {
    const firstBoat = boats[0];
    setEditingRouteId(null);
    setTitulo("");
    setDescricao("");
    setEmbarcacaoId(firstBoat?.id || "");
    setPontoEmbarque(firstBoat?.ponto_embarque_principal || UBATUBA_BOARDING_POINTS[0].nome);
    setParadasText("Praia do Presídio (Ilha Anchieta), Praia das Sete Fontes");
    setDuracaoMin("240");
    setHorariosText("09:00, 13:30");
    setDiasSemana(["seg", "ter", "qua", "qui", "sex", "sab", "dom"]);
    setMinPax(String(firstBoat?.capacidade_min_passageiros || 2));
    setMaxPax(String(firstBoat?.capacidade_max_passageiros || 12));
    setAceitaIndividual(true);
    setPrecoIndividual("150,00");
    setAceitaGrupo(true);
    setPrecoGrupo("1450,00");
    setCombos([
      {
        id: `combo-${Date.now()}`,
        nome: "Valor-Família (4 passageiros)",
        qtd_passageiros: "4",
        preco_bruto: "480,00",
        descricao: "Pacote promocional para 4 pessoas",
        ativo: true,
      },
    ]);
    setAtivo(true);
    setModalOpen(true);
  };

  const openEditModal = (route: BarcoRoteiroRow) => {
    setEditingRouteId(route.id);
    setTitulo(route.titulo);
    setDescricao(route.descricao || "");
    setEmbarcacaoId(route.embarcacao_id);
    setPontoEmbarque(route.ponto_embarque);
    setParadasText((route.paradas || []).map((p) => p.nome).join(", "));
    setDuracaoMin(String(route.duracao_minutos || 240));
    setHorariosText((route.horarios_saida || []).join(", "));
    setDiasSemana(
      Array.isArray(route.dias_semana) && route.dias_semana.length > 0
        ? route.dias_semana
        : ["seg", "ter", "qua", "qui", "sex", "sab", "dom"],
    );
    setMinPax(String(route.min_passageiros || 2));
    setMaxPax(String(route.max_passageiros || 12));
    setAceitaIndividual(Boolean(route.aceita_individual));
    setPrecoIndividual(
      route.preco_individual ? Number(route.preco_individual).toFixed(2).replace(".", ",") : "",
    );
    setAceitaGrupo(Boolean(route.aceita_grupo_fechado));
    setPrecoGrupo(
      route.preco_grupo_fechado ? Number(route.preco_grupo_fechado).toFixed(2).replace(".", ",") : "",
    );
    setCombos(
      (route.combos || []).map((c, idx) => ({
        id: c.id || `combo-${idx}`,
        nome: c.nome,
        qtd_passageiros: String(c.qtd_passageiros || 4),
        preco_bruto: Number(c.preco_bruto || 0).toFixed(2).replace(".", ","),
        descricao: c.descricao || "",
        ativo: c.ativo !== false,
      })),
    );
    setAtivo(Boolean(route.ativo));
    setModalOpen(true);
  };

  const handleAddCombo = () => {
    setCombos((prev) => [
      ...prev,
      {
        id: `combo-${Date.now()}-${prev.length}`,
        nome: "Valor-Família (4 passageiros)",
        qtd_passageiros: "4",
        preco_bruto: "",
        descricao: "",
        ativo: true,
      },
    ]);
  };

  const handleSaveRoute = async () => {
    if (!titulo.trim()) {
      toast.error("Informe o título do roteiro.");
      return;
    }
    const targetBoat = boatById.get(embarcacaoId);
    if (!targetBoat) {
      toast.error("Selecione uma embarcação vinculada.");
      return;
    }
    const minP = Math.max(1, Number.parseInt(minPax || "1", 10) || 1);
    const maxP = Math.max(minP, Number.parseInt(maxPax || String(minP), 10) || minP);
    if (maxP > targetBoat.capacidade_max_passageiros) {
      toast.error(
        `O máximo de passageiros (${maxP}) excede a capacidade da embarcação (${targetBoat.capacidade_max_passageiros}).`,
      );
      return;
    }

    const parsedIndiv = parseBrlNumberInput(precoIndividual);
    const parsedGroup = parseBrlNumberInput(precoGrupo);
    const boardingMeta = UBATUBA_BOARDING_POINTS.find((p) => p.nome === pontoEmbarque);

    const parsedParadas = paradasText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((nome) => ({ nome, duracao_min: 60 }));

    const parsedHorarios = horariosText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const parsedCombos: BarcoRoteiroCombo[] = combos
      .filter((c) => c.nome.trim() && Number.isFinite(parseBrlNumberInput(c.preco_bruto)))
      .map((c) => ({
        id: c.id,
        nome: c.nome.trim(),
        qtd_passageiros: Math.max(1, Number.parseInt(c.qtd_passageiros || "2", 10) || 2),
        preco_bruto: Number(parseBrlNumberInput(c.preco_bruto).toFixed(2)),
        descricao: c.descricao.trim(),
        ativo: c.ativo,
      }));

    setSaving(true);
    try {
      const payload = {
        embarcacao_id: targetBoat.id,
        prestador_id: targetBoat.prestador_id,
        titulo: titulo.trim(),
        descricao: descricao.trim() || null,
        ponto_embarque: pontoEmbarque.trim() || "Ubatuba",
        ponto_embarque_lat: boardingMeta?.lat ?? null,
        ponto_embarque_lng: boardingMeta?.lng ?? null,
        paradas: parsedParadas,
        duracao_minutos: Math.max(30, Number.parseInt(duracaoMin || "240", 10) || 240),
        horarios_saida: parsedHorarios,
        dias_semana: diasSemana,
        min_passageiros: minP,
        max_passageiros: maxP,
        aceita_individual: aceitaIndividual,
        preco_individual:
          aceitaIndividual && Number.isFinite(parsedIndiv) && parsedIndiv > 0
            ? Number(parsedIndiv.toFixed(2))
            : null,
        aceita_grupo_fechado: aceitaGrupo,
        preco_grupo_fechado:
          aceitaGrupo && Number.isFinite(parsedGroup) && parsedGroup > 0
            ? Number(parsedGroup.toFixed(2))
            : null,
        combos: parsedCombos,
        ativo,
        updated_at: new Date().toISOString(),
      };

      if (editingRouteId) {
        const { error } = await supabase
          .from("barco_roteiros")
          .update(payload)
          .eq("id", editingRouteId);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("barco_roteiros").insert(payload);
        if (error) throw error;
      }

      toast.success("Roteiro de passeio salvo com sucesso!");
      setModalOpen(false);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Erro ao salvar roteiro.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      data-testid="admin-barcos-roteiros-page"
      className="min-h-full bg-[#09090B] text-white font-sans p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto"
    >
      {/* Header */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[#09090B] border border-[#00E676]/35 flex items-center justify-center text-[#00E676] shrink-0">
            <Compass size={24} />
          </div>
          <div>
            <h1 className="font-sans text-xl font-bold text-white m-0">
              Barcos — Roteiros de Passeios &amp; Combos
            </h1>
            <p className="text-xs text-zinc-400 mt-1 m-0">
              Precificação Individual, Grupo Fechado e Combos (ex.: Valor-Família) com Bruto ↔ Líquido.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#09090B] border border-zinc-800 text-xs font-bold text-zinc-200 cursor-pointer"
          >
            <RefreshCw
              size={14}
              className={loading ? "animate-spin text-[#00E676]" : "text-[#00E676]"}
            />
            <span>Atualizar</span>
          </button>
          <button
            type="button"
            data-testid="admin-barcos-new-route-btn"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold cursor-pointer"
          >
            <Plus size={15} />
            <span>Novo Roteiro</span>
          </button>
        </div>
      </div>

      {/* Filtros */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 grid grid-cols-1 md:grid-cols-12 gap-2.5">
        <div className="md:col-span-4 relative">
          <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar roteiro, ilha ou embarcação..."
            className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-white outline-none"
          />
        </div>
        <select
          value={filterBoatId}
          onChange={(e) => setFilterBoatId(e.target.value)}
          className="md:col-span-3 h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-white outline-none"
        >
          <option value="todos">Embarcação: Todas</option>
          {boats.map((b) => (
            <option key={b.id} value={b.id}>
              {b.nome_embarcacao}
            </option>
          ))}
        </select>
        <select
          value={filterType}
          onChange={(e) => setFilterType(e.target.value as any)}
          className="md:col-span-2 h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-white outline-none"
        >
          <option value="todos">Tipo: Todos</option>
          {BOAT_TYPES.map((bt) => (
            <option key={bt.key} value={bt.key}>
              {bt.label}
            </option>
          ))}
        </select>
        <select
          value={filterPonto}
          onChange={(e) => setFilterPonto(e.target.value)}
          className="md:col-span-2 h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-white outline-none"
        >
          <option value="todos">Embarque: Todos</option>
          {UBATUBA_BOARDING_POINTS.map((p) => (
            <option key={p.id} value={p.nome}>
              {p.nome}
            </option>
          ))}
        </select>
        <select
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value as any)}
          className="md:col-span-1 h-10 px-2 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-white outline-none"
        >
          <option value="all">Todos</option>
          <option value="active">Ativos</option>
          <option value="inactive">Inativos</option>
        </select>
      </div>

      {errorMsg && (
        <div className="rounded-xl px-4 py-3 bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-10 flex items-center justify-center gap-2 text-xs text-zinc-400">
          <Loader2 size={16} className="animate-spin text-[#00E676]" />
          <span>Carregando roteiros...</span>
        </div>
      ) : filteredRoutes.length === 0 ? (
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-10 text-center text-xs text-zinc-500">
          Nenhum roteiro encontrado. Clique em &ldquo;Novo Roteiro&rdquo; para cadastrar.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredRoutes.map((route) => {
            const boat = boatById.get(route.embarcacao_id);
            return (
              <div
                key={route.id}
                data-testid={`admin-barco-route-card-${route.id}`}
                className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-[10px] font-bold text-zinc-200">
                        {boat ? `${boat.nome_embarcacao} (${getBoatTypeLabel(boat.tipo_embarcacao)})` : "Embarcação"}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          route.ativo
                            ? "bg-[#00E676]/15 text-[#00E676]"
                            : "bg-zinc-800 text-zinc-400"
                        }`}
                      >
                        {route.ativo ? "Ativo" : "Pausado"}
                      </span>
                    </div>
                    <h2 className="font-sans text-base font-extrabold text-white m-0 mt-1.5">
                      {route.titulo}
                    </h2>
                    <p className="text-xs text-zinc-400 m-0 mt-0.5 flex items-center gap-3 flex-wrap">
                      <span className="inline-flex items-center gap-1">
                        <MapPin size={12} className="text-[#00E676]" />
                        {route.ponto_embarque}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock size={12} className="text-amber-300" />
                        {Math.round((route.duracao_minutos || 240) / 60)}h ({(route.horarios_saida || []).join(" · ") || "Sob consulta"})
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Users size={12} className="text-sky-300" />
                        {route.min_passageiros}–{route.max_passageiros} pax
                      </span>
                    </p>
                  </div>

                  <button
                    type="button"
                    data-testid={`admin-barco-route-edit-${route.id}`}
                    onClick={() => openEditModal(route)}
                    className="px-3 py-1.5 rounded-xl bg-[#09090B] hover:bg-zinc-800 border border-zinc-700 text-xs font-bold text-white inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Edit3 size={12} />
                    <span>Editar</span>
                  </button>
                </div>

                {/* Precificação resumida (Individual, Grupo Fechado, Combos) */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-2.5">
                    <span className="text-[10px] text-zinc-500 block">Individual / pax</span>
                    <strong className="font-mono text-[#00E676]">
                      {route.aceita_individual ? formatBarcoBrl(route.preco_individual) : "Indisponível"}
                    </strong>
                  </div>
                  <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-2.5">
                    <span className="text-[10px] text-zinc-500 block">Grupo Fechado</span>
                    <strong className="font-mono text-sky-300">
                      {route.aceita_grupo_fechado ? formatBarcoBrl(route.preco_grupo_fechado) : "Indisponível"}
                    </strong>
                  </div>
                  <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-2.5">
                    <span className="text-[10px] text-zinc-500 block">Combos / Pacotes</span>
                    <strong className="font-mono text-amber-300">
                      {(route.combos || []).length} ativo(s)
                    </strong>
                  </div>
                </div>

                {Array.isArray(route.combos) && route.combos.length > 0 && (
                  <div className="space-y-1">
                    {route.combos.map((combo) => {
                      const calc = calculateBarcoBookingPrice({
                        mode: "combo",
                        precoIndividual: route.preco_individual,
                        combo,
                      });
                      return (
                        <div
                          key={combo.id}
                          className="rounded-xl bg-amber-400/8 border border-amber-400/25 px-3 py-1.5 flex items-center justify-between gap-2 text-[11px]"
                        >
                          <span className="text-amber-100 font-bold truncate">
                            <Sparkles size={11} className="inline mr-1 text-amber-300" />
                            {combo.nome} ({combo.qtd_passageiros} pax)
                          </span>
                          <span className="font-mono font-extrabold text-amber-300 shrink-0">
                            {formatBarcoBrl(combo.preco_bruto)}
                            {calc.savingsAmount > 0 ? ` · -${calc.savingsPercent}%` : ""}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Criar / Editar Roteiro com 3 Blocos Bruto ↔ Líquido */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="admin-barco-route-modal"
          className="fixed inset-0 z-[2200] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden rounded-3xl bg-[#121215] border border-zinc-800 shadow-2xl">
            <div className="shrink-0 px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
              <h3 className="font-sans text-base font-extrabold text-white m-0">
                {editingRouteId ? "Editar Roteiro de Passeio" : "Novo Roteiro de Passeio"}
              </h3>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setModalOpen(false)}
                className="w-8 h-8 rounded-xl bg-[#09090B] border border-zinc-800 text-zinc-300 flex items-center justify-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-xs font-extrabold text-white">Título do Roteiro *</span>
                  <input
                    data-testid="admin-barco-route-titulo-input"
                    type="text"
                    value={titulo}
                    onChange={(e) => setTitulo(e.target.value)}
                    placeholder="Ex.: Ilha Anchieta + Praia das Sete Fontes"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-sm text-white outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Embarcação *</span>
                  <select
                    data-testid="admin-barco-route-boat-select"
                    value={embarcacaoId}
                    onChange={(e) => setEmbarcacaoId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                  >
                    {boats.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.nome_embarcacao} ({getBoatTypeLabel(b.tipo_embarcacao)} · máx{" "}
                        {b.capacidade_max_passageiros} pax)
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Ponto de Embarque</span>
                  <select
                    value={pontoEmbarque}
                    onChange={(e) => setPontoEmbarque(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                  >
                    {UBATUBA_BOARDING_POINTS.map((p) => (
                      <option key={p.id} value={p.nome}>
                        {p.nome}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-xs font-bold text-zinc-300">
                    Paradas ordenadas (separadas por vírgula)
                  </span>
                  <input
                    type="text"
                    value={paradasText}
                    onChange={(e) => setParadasText(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Horários de saída</span>
                  <input
                    type="text"
                    value={horariosText}
                    onChange={(e) => setHorariosText(e.target.value)}
                    placeholder="09:00, 13:30"
                    className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-xs font-mono text-white outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Duração (minutos)</span>
                  <input
                    type="number"
                    min={30}
                    value={duracaoMin}
                    onChange={(e) => setDuracaoMin(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-xs font-mono text-white outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Mín. Passageiros (Quórum)</span>
                  <input
                    data-testid="admin-barco-route-min-pax"
                    type="number"
                    min={1}
                    value={minPax}
                    onChange={(e) => setMinPax(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-xs font-mono text-white outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">
                    Máx. Passageiros{" "}
                    {selectedBoatForForm ? `(cap. ${selectedBoatForForm.capacidade_max_passageiros})` : ""}
                  </span>
                  <input
                    data-testid="admin-barco-route-max-pax"
                    type="number"
                    min={1}
                    value={maxPax}
                    onChange={(e) => setMaxPax(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-xs font-mono text-white outline-none"
                  />
                </label>
              </div>

              {/* Dias da semana */}
              <div className="space-y-1.5">
                <span className="text-xs font-bold text-zinc-300 block">Dias de Operação</span>
                <div className="flex flex-wrap gap-1.5">
                  {DIAS_SEMANA_BARCOS.map((d) => {
                    const active = diasSemana.includes(d.key);
                    return (
                      <button
                        key={d.key}
                        type="button"
                        onClick={() =>
                          setDiasSemana((prev) =>
                            prev.includes(d.key)
                              ? prev.filter((x) => x !== d.key)
                              : [...prev, d.key],
                          )
                        }
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold border cursor-pointer ${
                          active
                            ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                            : "bg-[#09090B] text-zinc-400 border-zinc-800"
                        }`}
                      >
                        {d.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* BLOCO 1: Preço Individual */}
              <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-2.5">
                <label className="inline-flex items-center gap-2 text-xs font-extrabold text-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={aceitaIndividual}
                    onChange={(e) => setAceitaIndividual(e.target.checked)}
                    className="accent-[#00E676]"
                  />
                  <span>1. Individual (por passageiro)</span>
                </label>
                {aceitaIndividual && (
                  <SplitBrutoLiquidoInputs
                    grossLabel="Individual Bruto (Cliente) *"
                    netLabel="Líquido (Comandante)"
                    grossValue={precoIndividual}
                    onGrossChange={setPrecoIndividual}
                    grossInputTestId="admin-barco-route-indiv-bruto"
                    netInputTestId="admin-barco-route-indiv-liquido"
                  />
                )}
              </div>

              {/* BLOCO 2: Grupo Fechado */}
              <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-2.5">
                <label className="inline-flex items-center gap-2 text-xs font-extrabold text-sky-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={aceitaGrupo}
                    onChange={(e) => setAceitaGrupo(e.target.checked)}
                    className="accent-sky-400"
                  />
                  <span>2. Grupo Fechado (Embarcação privativa até {maxPax} pax)</span>
                </label>
                {aceitaGrupo && (
                  <SplitBrutoLiquidoInputs
                    grossLabel="Grupo Fechado Bruto (Cliente)"
                    netLabel="Líquido (Comandante)"
                    grossValue={precoGrupo}
                    onGrossChange={setPrecoGrupo}
                    grossInputTestId="admin-barco-route-grupo-bruto"
                    netInputTestId="admin-barco-route-grupo-liquido"
                  />
                )}
              </div>

              {/* BLOCO 3: Combos / Pacotes (ex.: Valor-Família 4 pax) */}
              <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-amber-300">
                    3. Combos / Pacotes (ex.: Valor-Família)
                  </span>
                  <button
                    type="button"
                    data-testid="admin-barco-route-add-combo-btn"
                    onClick={handleAddCombo}
                    className="px-2.5 py-1 rounded-lg bg-amber-400/15 border border-amber-400/40 text-amber-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus size={12} />
                    <span>Adicionar Combo</span>
                  </button>
                </div>

                {combos.map((combo, idx) => {
                  const indivNum = parseBrlNumberInput(precoIndividual);
                  const comboNum = parseBrlNumberInput(combo.preco_bruto);
                  const paxNum = Math.max(1, Number.parseInt(combo.qtd_passageiros || "1", 10) || 1);
                  const preview = calculateBarcoBookingPrice({
                    mode: "combo",
                    precoIndividual: Number.isFinite(indivNum) ? indivNum : 0,
                    combo: {
                      nome: combo.nome,
                      qtd_passageiros: paxNum,
                      preco_bruto: Number.isFinite(comboNum) ? comboNum : 0,
                    },
                  });

                  return (
                    <div
                      key={combo.id}
                      data-testid={`admin-barco-route-combo-row-${idx}`}
                      className="rounded-xl bg-[#121215] border border-zinc-800 p-3 space-y-2.5"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                        <label className="sm:col-span-7 block space-y-1">
                          <span className="text-[10px] font-bold text-zinc-400">Nome do Combo</span>
                          <input
                            type="text"
                            value={combo.nome}
                            onChange={(e) =>
                              setCombos((prev) =>
                                prev.map((c, i) => (i === idx ? { ...c, nome: e.target.value } : c)),
                              )
                            }
                            className="w-full h-9 px-2.5 rounded-lg bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                          />
                        </label>
                        <label className="sm:col-span-3 block space-y-1">
                          <span className="text-[10px] font-bold text-zinc-400">Qtd. Pax</span>
                          <input
                            type="number"
                            min={1}
                            value={combo.qtd_passageiros}
                            onChange={(e) =>
                              setCombos((prev) =>
                                prev.map((c, i) =>
                                  i === idx ? { ...c, qtd_passageiros: e.target.value } : c,
                                ),
                              )
                            }
                            className="w-full h-9 px-2.5 rounded-lg bg-[#09090B] border border-zinc-700 text-xs font-mono text-white outline-none"
                          />
                        </label>
                        <div className="sm:col-span-2 flex justify-end">
                          <button
                            type="button"
                            aria-label="Remover combo"
                            onClick={() => setCombos((prev) => prev.filter((_, i) => i !== idx))}
                            className="h-9 w-9 rounded-lg bg-rose-500/15 border border-rose-500/35 text-rose-300 flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>

                      <SplitBrutoLiquidoInputs
                        compact
                        accent="amber"
                        grossLabel="Combo Bruto (Cliente)"
                        netLabel="Líquido (Comandante)"
                        grossValue={combo.preco_bruto}
                        onGrossChange={(val) =>
                          setCombos((prev) =>
                            prev.map((c, i) => (i === idx ? { ...c, preco_bruto: val } : c)),
                          )
                        }
                        grossInputTestId={`admin-barco-route-combo-bruto-${idx}`}
                        netInputTestId={`admin-barco-route-combo-liquido-${idx}`}
                      />

                      {preview.savingsAmount > 0 && (
                        <p className="text-[11px] font-mono text-[#00E676] m-0">
                          Economia automática: {formatBarcoBrl(preview.savingsAmount)} (
                          {preview.savingsPercent}% OFF vs {paxNum}x individual ={" "}
                          {formatBarcoBrl(preview.regularIndividualTotal)})
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="shrink-0 px-5 py-3.5 border-t border-zinc-800 bg-[#09090B]/90 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-[#121215] border border-zinc-700 text-xs font-bold text-zinc-300 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="admin-barco-route-save-btn"
                disabled={saving}
                onClick={() => void handleSaveRoute()}
                className="px-5 py-2 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {saving ? "Salvando..." : "Salvar Roteiro"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
