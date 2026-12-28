import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { AdvancedMarker } from "@vis.gl/react-google-maps";
import {
  ArrowLeft,
  BadgeCheck,
  Calendar,
  Check,
  Copy,
  ExternalLink,
  Flag,
  HeartHandshake,
  List,
  Loader2,
  Map as MapIcon,
  MapPin,
  MessageCircle,
  Palette,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { shareArteCulturaOnWhatsapp } from "@/utils/arteCulturaShare";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { UBTMap, UBATUBA_CENTER, isValidLatLng } from "@/components/UBTMap";
import {
  ARTE_CULTURA_DENUNCIA_MOTIVOS,
  ARTE_CULTURA_DIRECT_SUPPORT_WARNING,
  ARTE_CULTURA_SEGMENTOS,
  formatEventoDateTime,
  getEntradaTipoLabel,
  getSegmentoLabel,
  getTipoAtuacaoLabel,
  matchesEventoPeriod,
  normalizeSocialLink,
  type ArteCulturaEventoPublico,
  type ArteCulturaPeriodoFiltro,
} from "@/lib/arteCultura";

const PERIODO_OPTIONS: Array<{ value: ArteCulturaPeriodoFiltro; label: string }> = [
  { value: "todos", label: "Todos" },
  { value: "hoje", label: "Hoje" },
  { value: "semana", label: "Esta semana" },
  { value: "proximos", label: "Próximos" },
];

export default function ArteCulturaDiscoveryPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const user = useCurrentUser();

  const [eventos, setEventos] = useState<ArteCulturaEventoPublico[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<"list" | "map">("list");
  const [periodo, setPeriodo] = useState<ArteCulturaPeriodoFiltro>("todos");
  const [segmento, setSegmento] = useState<string>("todos");
  const [searchTerm, setSearchTerm] = useState("");

  const [selectedEvent, setSelectedEvent] = useState<ArteCulturaEventoPublico | null>(null);
  const [supportSheetOpen, setSupportSheetOpen] = useState(false);
  const [pixCopied, setPixCopied] = useState(false);

  // Modal próprio de denúncia antifraude (zero diálogo nativo do browser)
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportMotivo, setReportMotivo] = useState(ARTE_CULTURA_DENUNCIA_MOTIVOS[0].value);
  const [reportDetalhes, setReportDetalhes] = useState("");
  const [reportSending, setReportSending] = useState(false);
  const [reportFeedback, setReportFeedback] = useState<string | null>(null);

  const loadEventos = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      // Caminho principal: RPC pública segura (não expõe documentos KYC privados)
      const rpcRes = await (supabase as any).rpc("list_published_arte_cultura_eventos");
      if (!rpcRes?.error && Array.isArray(rpcRes?.data)) {
        setEventos(rpcRes.data as ArteCulturaEventoPublico[]);
        setLoading(false);
        return;
      }

      // Fallback direto em arte_cultura_eventos (RLS já garante published + approved)
      const { data, error } = await supabase
        .from("arte_cultura_eventos")
        .select("*")
        .eq("status", "published")
        .order("data_inicio", { ascending: true });

      if (error) throw error;
      const mapped: ArteCulturaEventoPublico[] = (Array.isArray(data) ? data : []).map((row: any) => ({
        ...row,
        org_nome: row.org_nome || row.local_nome || "Coletivo Cultural UBT",
        org_tipo_atuacao: row.org_tipo_atuacao || "coletivo",
        org_link_rede_social: row.org_link_rede_social || null,
        org_cnpj_responsavel: row.org_cnpj_responsavel || row.cnpj_ou_doc_exibicao || null,
      }));
      setEventos(mapped);
    } catch (err: any) {
      setErrorMsg(err?.message || "Não foi possível carregar a agenda cultural no momento.");
      setEventos([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadEventos();
  }, [loadEventos]);

  // Deep-link opcional via ?evento=<id> compartilhado no WhatsApp
  useEffect(() => {
    const sharedEventId = searchParams.get("evento");
    if (!sharedEventId || eventos.length === 0) return;
    const match = eventos.find((ev) => ev.id === sharedEventId);
    if (match) {
      setSelectedEvent((prev) => (prev?.id === match.id ? prev : match));
    }
  }, [searchParams, eventos]);

  const filteredEventos = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return eventos.filter((ev) => {
      if (!matchesEventoPeriod(ev.data_inicio, periodo)) return false;
      if (segmento !== "todos" && ev.segmento_cultural !== segmento) return false;
      if (q) {
        const hay = `${ev.titulo} ${ev.org_nome} ${ev.local_nome} ${ev.bairro || ""} ${ev.descricao}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [eventos, periodo, segmento, searchTerm]);

  const mappableEventos = useMemo(
    () => filteredEventos.filter((ev) => isValidLatLng(ev.latitude, ev.longitude)),
    [filteredEventos],
  );

  const handleCopyPix = async (chave: string) => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(chave);
      }
      setPixCopied(true);
      window.setTimeout(() => setPixCopied(false), 2500);
    } catch {
      setPixCopied(true);
      window.setTimeout(() => setPixCopied(false), 2500);
    }
  };

  const handleSubmitReport = async () => {
    if (!selectedEvent) return;
    setReportSending(true);
    setReportFeedback(null);
    try {
      const uid = user?.uid || (await supabase.auth.getUser()).data.user?.id;
      if (!uid) {
        setReportFeedback("Faça login para registrar uma denúncia.");
        setReportSending(false);
        return;
      }
      const { error } = await supabase.from("arte_cultura_denuncias").insert({
        evento_id: selectedEvent.id,
        reporter_id: uid,
        motivo: reportMotivo,
        detalhes: reportDetalhes.trim() || null,
      });
      if (error) throw error;
      setReportFeedback("Denúncia registrada para análise da moderação UBT. Obrigado por ajudar a comunidade.");
      setReportDetalhes("");
    } catch (err: any) {
      setReportFeedback(err?.message || "Não foi possível enviar a denúncia agora.");
    } finally {
      setReportSending(false);
    }
  };

  const openEventDetails = (ev: ArteCulturaEventoPublico) => {
    setSelectedEvent(ev);
    setSupportSheetOpen(false);
    setPixCopied(false);
    setReportModalOpen(false);
    setReportFeedback(null);
  };

  return (
    <div
      data-testid="arte-cultura-discovery-page"
      className="min-h-dvh overflow-y-auto bg-[#09090B] text-white font-sans px-4 pt-5 pb-32 pb-[calc(8rem+env(safe-area-inset-bottom))]"
    >
      <div className="max-w-3xl mx-auto space-y-4">
        {/* Header */}
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => navigate("/app/home")}
              aria-label="Voltar"
              className="w-10 h-10 rounded-full bg-[#121215] border border-zinc-800 flex items-center justify-center text-white cursor-pointer"
            >
              <ArrowLeft size={18} />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <Palette size={17} className="text-[#00E676]" />
                <h1 className="font-sans text-lg font-bold text-white m-0">
                  Arte &amp; Cultura — Ubatuba
                </h1>
              </div>
              <p className="text-xs text-zinc-400 m-0">
                Agenda cultural aberta · Apoio direto fora da UBT
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadEventos()}
            aria-label="Atualizar agenda"
            className="p-2.5 rounded-xl bg-[#121215] border border-zinc-800 text-zinc-300 hover:text-[#00E676] cursor-pointer"
          >
            <RefreshCw size={16} className={loading ? "animate-spin text-[#00E676]" : ""} />
          </button>
        </header>

        {/* Busca + Toggle Lista / Mapa */}
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
            <input
              data-testid="arte-discovery-search"
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar evento, troupe, praça ou bairro..."
              className="w-full pl-9 pr-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
            />
          </div>

          <div className="inline-flex rounded-xl bg-[#121215] border border-zinc-800 p-1 shrink-0">
            <button
              type="button"
              data-testid="arte-view-list-btn"
              onClick={() => setViewMode("list")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border-0 cursor-pointer ${
                viewMode === "list"
                  ? "bg-[#00E676] text-[#09090B]"
                  : "bg-transparent text-zinc-400 hover:text-white"
              }`}
            >
              <List size={14} />
              <span>Lista</span>
            </button>
            <button
              type="button"
              data-testid="arte-view-map-btn"
              onClick={() => setViewMode("map")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border-0 cursor-pointer ${
                viewMode === "map"
                  ? "bg-[#00E676] text-[#09090B]"
                  : "bg-transparent text-zinc-400 hover:text-white"
              }`}
            >
              <MapIcon size={14} />
              <span>Mapa</span>
            </button>
          </div>
        </div>

        {/* Filtros de Período */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1" data-testid="arte-periodo-filters">
          {PERIODO_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              data-testid={`arte-periodo-${opt.value}`}
              onClick={() => setPeriodo(opt.value)}
              className={`px-3 py-1.5 rounded-full text-xs font-bold border whitespace-nowrap cursor-pointer transition-colors ${
                periodo === opt.value
                  ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                  : "bg-[#121215] text-zinc-300 border-zinc-800 hover:border-zinc-600"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {/* Filtros de Segmento Cultural */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1" data-testid="arte-segmento-filters">
          <button
            type="button"
            data-testid="arte-segmento-todos"
            onClick={() => setSegmento("todos")}
            className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border whitespace-nowrap cursor-pointer ${
              segmento === "todos"
                ? "bg-[#00E676]/15 text-[#00E676] border-[#00E676]/50"
                : "bg-[#121215] text-zinc-400 border-zinc-800"
            }`}
          >
            Todos os segmentos
          </button>
          {ARTE_CULTURA_SEGMENTOS.map((seg) => (
            <button
              key={seg.value}
              type="button"
              data-testid={`arte-segmento-${seg.value}`}
              onClick={() => setSegmento(seg.value)}
              className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border whitespace-nowrap cursor-pointer ${
                segmento === seg.value
                  ? "bg-[#00E676]/15 text-[#00E676] border-[#00E676]/50"
                  : "bg-[#121215] text-zinc-400 border-zinc-800"
              }`}
            >
              {seg.label}
            </button>
          ))}
        </div>

        {errorMsg && (
          <div className="rounded-xl px-4 py-3 bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}

        {/* Conteúdo Lista ou Mapa */}
        {loading ? (
          <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-10 flex items-center justify-center gap-2 text-xs text-zinc-400">
            <Loader2 size={16} className="animate-spin text-[#00E676]" />
            <span>Carregando eventos culturais em Ubatuba...</span>
          </div>
        ) : filteredEventos.length === 0 ? (
          <div
            data-testid="arte-discovery-empty"
            className="rounded-2xl bg-[#121215] border border-dashed border-zinc-800 p-8 text-center space-y-3"
          >
            <div className="w-12 h-12 rounded-2xl bg-[#00E676]/15 text-[#00E676] flex items-center justify-center mx-auto">
              <Palette size={24} />
            </div>
            <h2 className="text-base font-bold text-white m-0">
              Nenhum evento cultural encontrado para este filtro
            </h2>
            <p className="text-xs text-zinc-400 m-0 max-w-md mx-auto leading-relaxed">
              Você faz parte de um coletivo, banda, companhia de teatro ou movimento cultural de Ubatuba? Divulgue gratuitamente na agenda da UBT — 100% sem taxas.
            </p>
            <button
              type="button"
              onClick={() => navigate("/app/prestador/home")}
              className="px-4 py-2.5 rounded-xl bg-[#00E676] text-[#09090B] border-0 text-xs font-extrabold cursor-pointer"
            >
              Divulgar meu evento cultural
            </button>
          </div>
        ) : viewMode === "map" ? (
          <div
            data-testid="arte-discovery-map-container"
            className="rounded-2xl overflow-hidden border border-zinc-800 bg-[#121215] h-[60vh] min-h-[360px]"
          >
            <UBTMap
              defaultCenter={
                mappableEventos[0]
                  ? { lat: mappableEventos[0].latitude!, lng: mappableEventos[0].longitude! }
                  : UBATUBA_CENTER
              }
              defaultZoom={13}
            >
              {mappableEventos.map((ev) => (
                <AdvancedMarker
                  key={ev.id}
                  position={{ lat: ev.latitude!, lng: ev.longitude! }}
                  onClick={() => openEventDetails(ev)}
                >
                  <div
                    data-testid={`arte-map-marker-${ev.id}`}
                    className="px-2.5 py-1 rounded-full bg-[#00E676] text-[#09090B] font-bold text-[11px] shadow-lg border border-[#09090B] whitespace-nowrap cursor-pointer"
                  >
                    {ev.titulo}
                  </div>
                </AdvancedMarker>
              ))}
            </UBTMap>
          </div>
        ) : (
          <div className="space-y-3" data-testid="arte-discovery-list">
            {filteredEventos.map((ev) => (
              <div
                key={ev.id}
                role="button"
                tabIndex={0}
                data-testid={`arte-event-card-${ev.id}`}
                onClick={() => openEventDetails(ev)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    openEventDetails(ev);
                  }
                }}
                className="w-full text-left rounded-2xl bg-[#121215] hover:border-[#00E676]/50 border border-zinc-800 p-4 transition-colors cursor-pointer space-y-2.5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded-full bg-[#00E676]/15 text-[#00E676] border border-[#00E676]/30 text-[10px] font-extrabold">
                        {getSegmentoLabel(ev.segmento_cultural)}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-zinc-900 text-zinc-300 border border-zinc-700 text-[10px] font-bold">
                        {getEntradaTipoLabel(ev.entrada_tipo)}
                      </span>
                      {ev.org_cnpj_responsavel && (
                        <span
                          data-testid={`arte-cnpj-verified-${ev.id}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/35 text-[10px] font-bold"
                        >
                          <BadgeCheck size={11} />
                          <span>CNPJ Verificado</span>
                        </span>
                      )}
                    </div>
                    <h3 className="text-base font-bold text-white m-0">{ev.titulo}</h3>
                    <p className="text-xs font-semibold text-zinc-300 m-0">
                      {ev.org_nome} · {getTipoAtuacaoLabel(ev.org_tipo_atuacao)}
                    </p>
                  </div>
                  {ev.capa_url && (
                    <img
                      src={ev.capa_url}
                      alt={ev.titulo}
                      className="w-16 h-16 rounded-xl object-cover border border-zinc-700 shrink-0"
                    />
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-400 min-w-0">
                    <span className="inline-flex items-center gap-1">
                      <Calendar size={13} className="text-[#00E676]" />
                      {formatEventoDateTime(ev.data_inicio)}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin size={13} className="text-[#00E676]" />
                      {ev.local_nome}
                      {ev.bairro ? ` · ${ev.bairro}` : ""}
                    </span>
                  </div>
                  <button
                    type="button"
                    data-testid={`arte-cultura-whatsapp-share-${ev.id}`}
                    aria-label={`Compartilhar evento ${ev.titulo} no WhatsApp`}
                    onClick={(e) => {
                      e.stopPropagation();
                      shareArteCulturaOnWhatsapp(ev);
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[32px] rounded-full bg-[#25D366] hover:bg-[#1ebe5d] text-slate-950 font-sans text-xs font-semibold tracking-normal border-0 shadow-sm shrink-0 cursor-pointer transition-colors"
                  >
                    <MessageCircle size={14} className="shrink-0" />
                    <span>WhatsApp</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Modal de Detalhes do Evento + Apoio Direto Fora da UBT */}
      {selectedEvent && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="arte-event-detail-modal"
          className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          style={{ zIndex: 10050 }}
        >
          <div className="w-full sm:max-w-lg max-h-[92dvh] rounded-t-3xl sm:rounded-3xl bg-[#09090B] border border-zinc-800 flex flex-col overflow-hidden">
            <div className="px-5 py-4 bg-[#121215] border-b border-zinc-800 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="px-2 py-0.5 rounded-full bg-[#00E676]/15 text-[#00E676] text-[10px] font-extrabold">
                    {getSegmentoLabel(selectedEvent.segmento_cultural)}
                  </span>
                  {selectedEvent.org_cnpj_responsavel && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/35 text-[10px] font-bold">
                      <BadgeCheck size={11} />
                      <span>CNPJ Verificado</span>
                    </span>
                  )}
                </div>
                <h2 className="text-lg font-bold text-white m-0 mt-1">{selectedEvent.titulo}</h2>
              </div>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setSelectedEvent(null)}
                className="p-1.5 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {selectedEvent.capa_url && (
                <img
                  src={selectedEvent.capa_url}
                  alt={selectedEvent.titulo}
                  className="w-full h-44 object-cover rounded-2xl border border-zinc-800"
                />
              )}

              {/* Troupe + prova social + compartilhar WhatsApp */}
              <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-3.5 flex flex-wrap items-center justify-between gap-2.5">
                <div className="min-w-0">
                  <p className="text-xs text-zinc-400 m-0">Realização</p>
                  <p className="text-sm font-bold text-white m-0 truncate">{selectedEvent.org_nome}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    data-testid={`arte-cultura-whatsapp-share-modal-${selectedEvent.id}`}
                    aria-label={`Compartilhar evento ${selectedEvent.titulo} no WhatsApp`}
                    onClick={() => shareArteCulturaOnWhatsapp(selectedEvent)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[32px] rounded-full bg-[#25D366] hover:bg-[#1ebe5d] text-slate-950 font-sans text-xs font-semibold tracking-normal border-0 shadow-sm cursor-pointer transition-colors"
                  >
                    <MessageCircle size={14} className="shrink-0" />
                    <span>WhatsApp</span>
                  </button>
                  {selectedEvent.org_link_rede_social && (
                    <a
                      href={normalizeSocialLink(selectedEvent.org_link_rede_social)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-zinc-900 border border-zinc-700 text-[11px] font-bold text-[#00E676] no-underline shrink-0"
                    >
                      <span>Perfil</span>
                      <ExternalLink size={12} />
                    </a>
                  )}
                </div>
              </div>

              <div className="space-y-2 text-xs text-zinc-300">
                <p className="m-0 flex items-center gap-2">
                  <Calendar size={14} className="text-[#00E676] shrink-0" />
                  <span>
                    {formatEventoDateTime(selectedEvent.data_inicio)}
                    {selectedEvent.data_fim ? ` até ${formatEventoDateTime(selectedEvent.data_fim)}` : ""}
                  </span>
                </p>
                <p className="m-0 flex items-center gap-2">
                  <MapPin size={14} className="text-[#00E676] shrink-0" />
                  <span>
                    <strong className="text-white">{selectedEvent.local_nome}</strong> — {selectedEvent.endereco}
                    {selectedEvent.bairro ? ` (${selectedEvent.bairro})` : ""}
                  </span>
                </p>
              </div>

              <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-2">
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-zinc-900 border border-zinc-700 text-[11px] font-bold text-zinc-200">
                  {getEntradaTipoLabel(selectedEvent.entrada_tipo)}
                  {selectedEvent.info_entrada ? ` · ${selectedEvent.info_entrada}` : ""}
                </span>
                <p className="text-xs text-zinc-200 leading-relaxed m-0 whitespace-pre-line">
                  {selectedEvent.descricao}
                </p>
              </div>

              {/* Botão Apoio Direto Fora da UBT */}
              {(selectedEvent.chave_pix_doacao || selectedEvent.link_externo_apoio) && (
                <div className="space-y-3">
                  {!supportSheetOpen ? (
                    <button
                      type="button"
                      data-testid="arte-open-direct-support-btn"
                      onClick={() => setSupportSheetOpen(true)}
                      className="w-full py-3.5 px-4 rounded-2xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <HeartHandshake size={18} />
                      <span>Apoiar diretamente (Fora da UBT)</span>
                    </button>
                  ) : (
                    <div
                      data-testid="arte-direct-support-sheet"
                      className="rounded-2xl bg-[#121215] border-2 border-[#00E676]/60 p-4 space-y-3"
                    >
                      <div
                        data-testid="arte-direct-support-warning"
                        className="rounded-xl bg-[#00E676]/15 border border-[#00E676]/40 p-3 text-xs font-bold text-[#00E676] leading-relaxed"
                      >
                        {ARTE_CULTURA_DIRECT_SUPPORT_WARNING}
                      </div>

                      {selectedEvent.titular_pix_doacao && (
                        <div className="text-xs">
                          <span className="text-zinc-400 block">Titular da conta</span>
                          <strong data-testid="arte-support-titular" className="text-white text-sm">
                            {selectedEvent.titular_pix_doacao}
                          </strong>
                        </div>
                      )}

                      {(selectedEvent.cnpj_ou_doc_exibicao || selectedEvent.org_cnpj_responsavel) && (
                        <div className="text-xs">
                          <span className="text-zinc-400 block">CNPJ</span>
                          <strong className="text-white font-mono">
                            {selectedEvent.cnpj_ou_doc_exibicao || selectedEvent.org_cnpj_responsavel}
                          </strong>
                        </div>
                      )}

                      {selectedEvent.chave_pix_doacao && (
                        <div className="space-y-2">
                          <div className="rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2.5 font-mono text-xs text-white break-all">
                            {selectedEvent.chave_pix_doacao}
                          </div>
                          <button
                            type="button"
                            data-testid="arte-copy-pix-btn"
                            onClick={() => void handleCopyPix(selectedEvent.chave_pix_doacao!)}
                            className="w-full py-2.5 px-4 rounded-xl bg-[#00E676] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            {pixCopied ? <Check size={15} /> : <Copy size={15} />}
                            <span>{pixCopied ? "Chave Pix copiada!" : "Copiar Chave Pix"}</span>
                          </button>
                        </div>
                      )}

                      {selectedEvent.link_externo_apoio && (
                        <a
                          href={normalizeSocialLink(selectedEvent.link_externo_apoio)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full py-2.5 px-4 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-bold text-white inline-flex items-center justify-center gap-1.5 no-underline"
                        >
                          <span>Abrir link externo de apoio</span>
                          <ExternalLink size={14} />
                        </a>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Reportar evento suspeito */}
              <div className="pt-2 border-t border-zinc-800 flex justify-center">
                <button
                  type="button"
                  data-testid="arte-open-report-btn"
                  onClick={() => {
                    setReportModalOpen(true);
                    setReportFeedback(null);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-400 hover:text-rose-300 bg-transparent border-0 cursor-pointer"
                >
                  <Flag size={13} />
                  <span>Reportar evento suspeito</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal próprio de Denúncia Antifraude */}
      {reportModalOpen && selectedEvent && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="arte-report-modal"
          className="fixed inset-0 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          style={{ zIndex: 10060 }}
        >
          <div className="w-full max-w-md rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white m-0">Reportar evento suspeito</h3>
              <button
                type="button"
                onClick={() => setReportModalOpen(false)}
                className="p-1 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {reportFeedback ? (
              <div
                data-testid="arte-report-feedback"
                className="rounded-xl bg-[#00E676]/10 border border-[#00E676]/35 p-3.5 text-xs text-[#00E676] leading-relaxed"
              >
                {reportFeedback}
              </div>
            ) : (
              <>
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Motivo</span>
                  <select
                    data-testid="arte-report-motivo"
                    value={reportMotivo}
                    onChange={(e) => setReportMotivo(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-white outline-none"
                  >
                    {ARTE_CULTURA_DENUNCIA_MOTIVOS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Detalhes (opcional)</span>
                  <textarea
                    data-testid="arte-report-detalhes"
                    rows={3}
                    value={reportDetalhes}
                    onChange={(e) => setReportDetalhes(e.target.value)}
                    placeholder="Conte o que chamou atenção..."
                    className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-white outline-none resize-none"
                  />
                </label>

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setReportModalOpen(false)}
                    className="px-4 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-bold text-zinc-300 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    data-testid="arte-report-submit-btn"
                    disabled={reportSending}
                    onClick={() => void handleSubmitReport()}
                    className="px-4 py-2 rounded-xl bg-rose-500 text-white border-0 text-xs font-extrabold cursor-pointer disabled:opacity-50"
                  >
                    {reportSending ? "Enviando..." : "Enviar denúncia"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
