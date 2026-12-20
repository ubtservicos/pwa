import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Compass,
  Loader2,
  Package,
  Play,
  Plus,
  RefreshCw,
  Ship,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useActivePlatformSplit } from "@/hooks/useActivePlatformSplit";
import { grossToNetPrice, parseBrlNumberInput, roundCurrency2 } from "@/lib/splitPriceCalculator";
import {
  BARCO_RESERVA_STATUS_LABELS,
  BARCO_TIPO_SERVICO_LABELS,
  UBATUBA_BOARDING_POINTS,
  evaluatePasseioQuorum,
  formatBarcoBrl,
  getBarcoReservaStatusLabel,
  type BarcoEmbarcacaoRow,
  type BarcoModalidadePreco,
  type BarcoReservaRow,
  type BarcoReservaStatus,
  type BarcoRoteiroRow,
  type BarcoTipoServico,
} from "@/lib/barcosCatalog";

export default function AdminBarcosReservasPage() {
  const currentUser = useCurrentUser();
  const split = useActivePlatformSplit();

  const [bookings, setBookings] = useState<BarcoReservaRow[]>([]);
  const [boats, setBoats] = useState<BarcoEmbarcacaoRow[]>([]);
  const [routes, setRoutes] = useState<BarcoRoteiroRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Filtros
  const [typeFilter, setTypeFilter] = useState<"todos" | BarcoTipoServico>("todos");
  const [statusFilter, setStatusFilter] = useState<"todos" | BarcoReservaStatus>("todos");
  const [dateFilter, setDateFilter] = useState("");

  // Modal Cancelamento (zero window.confirm)
  const [cancelTarget, setCancelTarget] = useState<BarcoReservaRow | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  // Modal Nova Reserva Manual
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualTipo, setManualTipo] = useState<BarcoTipoServico>("passeio");
  const [manualBoatId, setManualBoatId] = useState("");
  const [manualRouteId, setManualRouteId] = useState("");
  const [manualData, setManualData] = useState(() => new Date().toISOString().slice(0, 10));
  const [manualHorario, setManualHorario] = useState("09:00");
  const [manualModPreco, setManualModPreco] = useState<BarcoModalidadePreco>("individual");
  const [manualPax, setManualPax] = useState("2");
  const [manualOrigem, setManualOrigem] = useState(UBATUBA_BOARDING_POINTS[0].nome);
  const [manualDestino, setManualDestino] = useState("Ilha Anchieta");
  const [manualValorBruto, setManualValorBruto] = useState("300,00");
  const [manualObs, setManualObs] = useState("");
  const [savingManual, setSavingManual] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [bookRes, boatsRes, routesRes] = await Promise.all([
        supabase
          .from("barco_reservas")
          .select("*")
          .order("data_agendada", { ascending: false })
          .order("created_at", { ascending: false }),
        supabase.from("barco_embarcacoes").select("*").order("nome_embarcacao", { ascending: true }),
        supabase.from("barco_roteiros").select("*").order("titulo", { ascending: true }),
      ]);
      if (bookRes.error) throw bookRes.error;
      setBookings(Array.isArray(bookRes.data) ? (bookRes.data as unknown as BarcoReservaRow[]) : []);
      setBoats(Array.isArray(boatsRes.data) ? (boatsRes.data as unknown as BarcoEmbarcacaoRow[]) : []);
      setRoutes(Array.isArray(routesRes.data) ? (routesRes.data as unknown as BarcoRoteiroRow[]) : []);
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao carregar reservas e serviços náuticos.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const boatById = useMemo(() => new Map(boats.map((b) => [b.id, b])), [boats]);
  const routeById = useMemo(() => new Map(routes.map((r) => [r.id, r])), [routes]);

  // Agrupamento de quórum para passeios por (roteiro_id + data_agendada + horario_agendado)
  const quorumByDepartureKey = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        roteiroId: string;
        titulo: string;
        data: string;
        horario: string;
        booked: number;
        min: number;
        max: number;
      }
    >();

    for (const b of bookings) {
      if (b.tipo_servico !== "passeio" || b.status === "cancelled" || !b.roteiro_id) continue;
      const route = routeById.get(b.roteiro_id);
      const horario = b.horario_agendado || "09:00";
      const key = `${b.roteiro_id}::${b.data_agendada}::${horario}`;
      const existing = map.get(key) || {
        key,
        roteiroId: b.roteiro_id,
        titulo: route?.titulo || b.destino_local || "Passeio",
        data: b.data_agendada,
        horario,
        booked: 0,
        min: route?.min_passageiros || 2,
        max: route?.max_passageiros || 12,
      };
      existing.booked += Math.max(1, Number(b.qtd_passageiros || 1));
      map.set(key, existing);
    }

    return map;
  }, [bookings, routeById]);

  const filteredBookings = useMemo(() => {
    return bookings.filter((b) => {
      if (typeFilter !== "todos" && b.tipo_servico !== typeFilter) return false;
      if (statusFilter !== "todos" && b.status !== statusFilter) return false;
      if (dateFilter && b.data_agendada !== dateFilter) return false;
      return true;
    });
  }, [bookings, typeFilter, statusFilter, dateFilter]);

  const handleUpdateStatus = async (booking: BarcoReservaRow, nextStatus: BarcoReservaStatus) => {
    setUpdatingId(booking.id);
    try {
      const payload: Record<string, any> = {
        status: nextStatus,
        updated_at: new Date().toISOString(),
      };
      if (nextStatus === "confirmed" && booking.payment_status !== "paid") {
        payload.payment_status = "paid";
      }
      const { error } = await supabase
        .from("barco_reservas")
        .update(payload)
        .eq("id", booking.id);
      if (error) throw error;
      toast.success(`Reserva atualizada para "${getBarcoReservaStatusLabel(nextStatus)}".`);
      setCancelTarget(null);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Erro ao atualizar status da reserva.");
    } finally {
      setUpdatingId(null);
    }
  };

  const openManualCreate = () => {
    const firstBoat = boats[0];
    const firstRoute = routes[0];
    setManualTipo("passeio");
    setManualBoatId(firstBoat?.id || "");
    setManualRouteId(firstRoute?.id || "");
    setManualData(new Date().toISOString().slice(0, 10));
    setManualHorario("09:00");
    setManualModPreco("individual");
    setManualPax("2");
    setManualOrigem(firstBoat?.ponto_embarque_principal || UBATUBA_BOARDING_POINTS[0].nome);
    setManualDestino(firstRoute?.titulo || "Ilha Anchieta");
    setManualValorBruto("300,00");
    setManualObs("");
    setShowManualModal(true);
  };

  const handleCreateManualBooking = async () => {
    const boat = boatById.get(manualBoatId);
    if (!boat) {
      toast.error("Selecione uma embarcação.");
      return;
    }
    const gross = parseBrlNumberInput(manualValorBruto);
    if (!Number.isFinite(gross) || gross <= 0) {
      toast.error("Informe um valor bruto válido.");
      return;
    }
    const net = grossToNetPrice(gross, split.ubtTotalFeePercent);
    const fee = roundCurrency2(gross - net);
    const shortCode = `BRC-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
    const pin = String(Math.floor(1000 + Math.random() * 9000));

    setSavingManual(true);
    try {
      const { error } = await supabase.from("barco_reservas").insert({
        codigo_curto: shortCode,
        tipo_servico: manualTipo,
        embarcacao_id: boat.id,
        roteiro_id: manualTipo === "passeio" && manualRouteId ? manualRouteId : null,
        prestador_id: boat.prestador_id,
        tomador_id: currentUser?.uid || boat.prestador_id,
        data_agendada: manualData,
        horario_agendado: manualHorario || null,
        modalidade_preco:
          manualTipo === "taxi_boat"
            ? "taxi_boat"
            : manualTipo === "encomenda"
              ? "encomenda"
              : manualModPreco,
        qtd_passageiros: Math.max(1, Number.parseInt(manualPax || "1", 10) || 1),
        origem_local: manualOrigem.trim() || null,
        destino_local: manualDestino.trim() || null,
        valor_bruto: roundCurrency2(gross),
        taxa_ubt_valor: fee,
        valor_liquido_prestador: net,
        status: "confirmed",
        payment_status: "paid",
        delivery_pin: pin,
        observacoes: manualObs.trim() || null,
      });
      if (error) throw error;
      toast.success(`Reserva manual ${shortCode} registrada!`);
      setShowManualModal(false);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Erro ao criar reserva manual.");
    } finally {
      setSavingManual(false);
    }
  };

  return (
    <div
      data-testid="admin-barcos-reservas-page"
      className="min-h-full bg-[#09090B] text-white font-sans p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto"
    >
      {/* Header */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[#09090B] border border-[#00E676]/35 flex items-center justify-center text-[#00E676] shrink-0">
            <Calendar size={24} />
          </div>
          <div>
            <h1 className="font-sans text-xl font-bold text-white m-0">
              Barcos — Reservas, Táxi Boat &amp; Encomendas
            </h1>
            <p className="text-xs text-zinc-400 mt-1 m-0">
              Controle de quórum mínimo/máximo de saídas, status de embarque e criação manual.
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
            data-testid="admin-barcos-manual-booking-btn"
            onClick={openManualCreate}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold cursor-pointer"
          >
            <Plus size={15} />
            <span>Nova Reserva Manual</span>
          </button>
        </div>
      </div>

      {/* Filtros */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 flex flex-wrap items-center gap-2.5">
        {(
          [
            { key: "todos", label: "Todos" },
            { key: "passeio", label: "Passeios" },
            { key: "taxi_boat", label: "Táxi Boat" },
            { key: "encomenda", label: "Encomendas" },
          ] as const
        ).map((t) => (
          <button
            key={t.key}
            type="button"
            data-testid={`admin-barcos-res-type-${t.key}`}
            onClick={() => setTypeFilter(t.key)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold border cursor-pointer ${
              typeFilter === t.key
                ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                : "bg-[#09090B] text-zinc-300 border-zinc-800"
            }`}
          >
            {t.label}
          </button>
        ))}

        <input
          type="date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          className="h-9 px-3 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-white outline-none"
        />

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as any)}
          className="h-9 px-3 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-white outline-none"
        >
          <option value="todos">Status: Todos</option>
          {(Object.keys(BARCO_RESERVA_STATUS_LABELS) as BarcoReservaStatus[]).map((st) => (
            <option key={st} value={st}>
              {BARCO_RESERVA_STATUS_LABELS[st]}
            </option>
          ))}
        </select>
      </div>

      {/* Painel de Quórum de Passeios */}
      {quorumByDepartureKey.size > 0 && (
        <section
          data-testid="admin-barcos-quorum-section"
          className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3"
        >
          <div className="flex items-center gap-2">
            <Users size={15} className="text-[#00E676]" />
            <h2 className="font-sans text-sm font-extrabold text-white m-0">
              Quórum das Saídas de Passeio
            </h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {Array.from(quorumByDepartureKey.values()).map((dep) => {
              const q = evaluatePasseioQuorum(dep.booked, dep.min, dep.max);
              return (
                <div
                  key={dep.key}
                  data-testid={`admin-barcos-quorum-card-${dep.roteiroId}`}
                  className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-1.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <strong className="text-white truncate">{dep.titulo}</strong>
                    <span className="font-mono text-[11px] text-zinc-400 shrink-0">
                      {dep.data} · {dep.horario}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-white">
                      {q.bookedPassengers} / {q.maxPassengers} passageiros
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                        q.quorumMet
                          ? "bg-[#00E676]/15 text-[#00E676]"
                          : "bg-amber-400/15 text-amber-300"
                      }`}
                    >
                      {q.quorumMet
                        ? "Mínimo atingido ✅"
                        : `Faltam ${q.missingForMin} para saída`}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {errorMsg && (
        <div className="rounded-xl px-4 py-3 bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {/* Lista de Reservas */}
      {loading ? (
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-10 flex items-center justify-center gap-2 text-xs text-zinc-400">
          <Loader2 size={16} className="animate-spin text-[#00E676]" />
          <span>Carregando reservas...</span>
        </div>
      ) : filteredBookings.length === 0 ? (
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-10 text-center text-xs text-zinc-500">
          Nenhuma reserva ou solicitação encontrada para os filtros aplicados.
        </div>
      ) : (
        <div className="space-y-3">
          {filteredBookings.map((b) => {
            const boat = b.embarcacao_id ? boatById.get(b.embarcacao_id) : undefined;
            const route = b.roteiro_id ? routeById.get(b.roteiro_id) : undefined;
            const isBusy = updatingId === b.id;

            return (
              <div
                key={b.id}
                data-testid={`admin-barco-reserva-${b.id}`}
                className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono text-xs font-extrabold text-white">
                        {b.codigo_curto || `#${b.id.slice(0, 8).toUpperCase()}`}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[10px] font-bold inline-flex items-center gap-1">
                        {b.tipo_servico === "passeio" ? (
                          <Compass size={10} />
                        ) : b.tipo_servico === "taxi_boat" ? (
                          <Ship size={10} />
                        ) : (
                          <Package size={10} />
                        )}
                        {BARCO_TIPO_SERVICO_LABELS[b.tipo_servico]}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-[10px] font-bold text-zinc-200">
                        {getBarcoReservaStatusLabel(b.status)}
                      </span>
                      {b.delivery_pin && (
                        <span className="px-2 py-0.5 rounded bg-amber-400/15 text-amber-300 text-[10px] font-mono font-bold">
                          PIN {b.delivery_pin}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-zinc-200 m-0 font-bold">
                      {route?.titulo || `${b.origem_local || "Origem"} → ${b.destino_local || "Destino"}`}
                    </p>
                    <p className="text-[11px] text-zinc-400 m-0">
                      {boat?.nome_embarcacao || "Embarcação"} · {b.data_agendada}
                      {b.horario_agendado ? ` às ${b.horario_agendado}` : ""} ·{" "}
                      {b.qtd_passageiros} pax{b.combo_nome ? ` (${b.combo_nome})` : ""}
                    </p>
                    {b.encomenda_descricao && (
                      <p className="text-[11px] text-amber-200 m-0">
                        Encomenda: {b.encomenda_descricao}
                        {b.encomenda_peso_kg ? ` (${b.encomenda_peso_kg} kg)` : ""}
                      </p>
                    )}
                  </div>

                  <div className="text-right font-mono shrink-0">
                    <div className="text-sm font-black text-[#00E676]">
                      {formatBarcoBrl(b.valor_bruto)}
                    </div>
                    <div className="text-[10px] text-zinc-400">
                      {b.payment_status === "paid" ? "Pago" : "Pendente"}
                    </div>
                  </div>
                </div>

                {/* Ações de fluxo operacional */}
                {b.status !== "completed" && b.status !== "cancelled" && (
                  <div className="flex flex-wrap items-center justify-end gap-1.5 pt-2 border-t border-zinc-800">
                    {b.status === "pending_payment" && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleUpdateStatus(b, "confirmed")}
                        className="px-2.5 py-1.5 rounded-lg bg-[#00E676]/15 border border-[#00E676]/40 text-[#00E676] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle2 size={12} />
                        <span>Confirmar</span>
                      </button>
                    )}
                    {(b.status === "confirmed" || b.status === "waiting_min_passengers") && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleUpdateStatus(b, "boarding")}
                        className="px-2.5 py-1.5 rounded-lg bg-sky-500/15 border border-sky-400/40 text-sky-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Play size={12} />
                        <span>Iniciar Embarque</span>
                      </button>
                    )}
                    {b.status === "boarding" && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleUpdateStatus(b, "in_progress")}
                        className="px-2.5 py-1.5 rounded-lg bg-amber-400/15 border border-amber-400/40 text-amber-200 text-[11px] font-bold cursor-pointer"
                      >
                        Em Navegação
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleUpdateStatus(b, "completed")}
                      className="px-2.5 py-1.5 rounded-lg bg-[#00E676] text-[#09090B] border-0 text-[11px] font-extrabold cursor-pointer"
                    >
                      Concluir
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setCancelTarget(b)}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/35 text-rose-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <XCircle size={12} />
                      <span>Cancelar</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Cancelar Reserva (zero window.confirm) */}
      {cancelTarget && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="admin-barcos-cancel-modal"
          className="fixed inset-0 z-[2200] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-3xl bg-[#121215] border border-rose-500/40 p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/15 flex items-center justify-center text-rose-400 shrink-0">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h3 className="font-sans text-base font-bold text-white m-0">
                  Cancelar reserva {cancelTarget.codigo_curto || cancelTarget.id.slice(0, 8)}?
                </h3>
                <p className="text-xs text-zinc-400 mt-1 m-0">
                  A vaga será liberada no quórum da embarcação.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="px-4 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-xs font-bold text-zinc-300 cursor-pointer"
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={updatingId === cancelTarget.id}
                onClick={() => void handleUpdateStatus(cancelTarget, "cancelled")}
                className="px-4 py-2 rounded-xl bg-rose-500 text-white border-0 text-xs font-extrabold cursor-pointer"
              >
                Confirmar Cancelamento
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Nova Reserva Manual */}
      {showManualModal && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="admin-barcos-manual-modal"
          className="fixed inset-0 z-[2200] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden rounded-3xl bg-[#121215] border border-zinc-800 shadow-2xl">
            <div className="shrink-0 px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
              <h3 className="font-sans text-base font-extrabold text-white m-0">
                Nova Reserva / Serviço Manual
              </h3>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setShowManualModal(false)}
                className="w-8 h-8 rounded-xl bg-[#09090B] border border-zinc-800 text-zinc-300 flex items-center justify-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-bold text-zinc-300">Tipo de Serviço</span>
                  <select
                    value={manualTipo}
                    onChange={(e) => setManualTipo(e.target.value as BarcoTipoServico)}
                    className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-white outline-none"
                  >
                    <option value="passeio">Passeio</option>
                    <option value="taxi_boat">Táxi Boat</option>
                    <option value="encomenda">Encomenda Marítima</option>
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="font-bold text-zinc-300">Embarcação *</span>
                  <select
                    value={manualBoatId}
                    onChange={(e) => setManualBoatId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-white outline-none"
                  >
                    {boats.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.nome_embarcacao}
                      </option>
                    ))}
                  </select>
                </label>

                {manualTipo === "passeio" && (
                  <label className="block space-y-1 sm:col-span-2">
                    <span className="font-bold text-zinc-300">Roteiro</span>
                    <select
                      value={manualRouteId}
                      onChange={(e) => setManualRouteId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-white outline-none"
                    >
                      <option value="">Selecionar roteiro...</option>
                      {routes.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.titulo}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <label className="block space-y-1">
                  <span className="font-bold text-zinc-300">Data</span>
                  <input
                    type="date"
                    value={manualData}
                    onChange={(e) => setManualData(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-white outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="font-bold text-zinc-300">Horário</span>
                  <input
                    type="text"
                    value={manualHorario}
                    onChange={(e) => setManualHorario(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-white font-mono outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="font-bold text-zinc-300">Passageiros</span>
                  <input
                    type="number"
                    min={1}
                    value={manualPax}
                    onChange={(e) => setManualPax(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-white font-mono outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="font-bold text-zinc-300">Valor Bruto (R$) *</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={manualValorBruto}
                    onChange={(e) => setManualValorBruto(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-[#00E676] font-mono font-bold outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="font-bold text-zinc-300">Origem</span>
                  <input
                    type="text"
                    value={manualOrigem}
                    onChange={(e) => setManualOrigem(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-white outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="font-bold text-zinc-300">Destino</span>
                  <input
                    type="text"
                    value={manualDestino}
                    onChange={(e) => setManualDestino(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-white outline-none"
                  />
                </label>

                <label className="block space-y-1 sm:col-span-2">
                  <span className="font-bold text-zinc-300">Observações</span>
                  <textarea
                    rows={2}
                    value={manualObs}
                    onChange={(e) => setManualObs(e.target.value)}
                    className="w-full p-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-white outline-none resize-none"
                  />
                </label>
              </div>
            </div>

            <div className="shrink-0 px-5 py-3.5 border-t border-zinc-800 bg-[#09090B]/90 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowManualModal(false)}
                className="px-4 py-2 rounded-xl bg-[#121215] border border-zinc-700 text-xs font-bold text-zinc-300 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={savingManual}
                onClick={() => void handleCreateManualBooking()}
                className="px-5 py-2 rounded-xl bg-[#00E676] text-[#09090B] border-0 text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {savingManual ? "Salvando..." : "Registrar Reserva"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
