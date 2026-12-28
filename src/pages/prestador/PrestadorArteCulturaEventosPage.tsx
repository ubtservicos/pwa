import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  Crosshair,
  Edit3,
  HeartHandshake,
  Loader2,
  MapPin,
  MessageCircle,
  Palette,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  ShieldCheck,
  Upload,
  X,
  XCircle,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useGeolocation } from "@/hooks/useGeolocation";
import { useCanonicalUserPrefill } from "@/hooks/useCanonicalUserPrefill";
import { GpsAddressNumberModal } from "@/components/shared/GpsAddressNumberModal";
import { ProviderKycWizardModal } from "@/components/kyc/ProviderKycWizardModal";
import { shareArteCulturaOnWhatsapp } from "@/utils/arteCulturaShare";
import { BAIRROS_UBATUBA } from "@/lib/ubatubaLocations";
import {
  ARTE_CULTURA_ENTRADA_TIPOS,
  ARTE_CULTURA_NO_INTERMEDIATION_NOTICE,
  ARTE_CULTURA_SEGMENTOS,
  formatEventoDateTime,
  getEntradaTipoLabel,
  getSegmentoLabel,
  type ArteCulturaEntradaTipo,
  type ArteCulturaEventoStatus,
  type ArteCulturaSegmento,
} from "@/lib/arteCultura";

interface ArteCulturaOrgRecord {
  id: string;
  user_id: string;
  nome_evento_ou_entidade: string;
  tipo_atuacao?: string | null;
  segmento_cultural?: string | null;
  cnpj_responsavel?: string | null;
  chave_pix_doacao?: string | null;
  titular_pix_doacao?: string | null;
  kyc_status: string;
}

interface ArteCulturaEventoRecord {
  id: string;
  organizacao_id: string;
  user_id: string;
  titulo: string;
  segmento_cultural: string;
  descricao: string;
  capa_url: string | null;
  data_inicio: string;
  data_fim: string | null;
  local_nome: string;
  endereco: string;
  bairro: string | null;
  cidade: string;
  latitude: number | null;
  longitude: number | null;
  entrada_tipo: ArteCulturaEntradaTipo;
  info_entrada: string | null;
  chave_pix_doacao: string | null;
  titular_pix_doacao: string | null;
  cnpj_ou_doc_exibicao: string | null;
  link_externo_apoio: string | null;
  status: ArteCulturaEventoStatus;
}

function toDatetimeLocalValue(iso?: string | null): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

export default function PrestadorArteCulturaEventosPage() {
  const navigate = useNavigate();
  const user = useCurrentUser();
  const { address: gpsAddress, lat: gpsLat, lng: gpsLng } = useGeolocation();
  const { prefill: canonicalPrefill } = useCanonicalUserPrefill(Boolean(user?.uid));

  const [loading, setLoading] = useState(true);
  const [org, setOrg] = useState<ArteCulturaOrgRecord | null>(null);
  const [eventos, setEventos] = useState<ArteCulturaEventoRecord[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [wizardOpen, setWizardOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingCapa, setUploadingCapa] = useState(false);
  const [showGpsModal, setShowGpsModal] = useState(false);
  const [cancelConfirmEvent, setCancelConfirmEvent] = useState<ArteCulturaEventoRecord | null>(null);

  // Campos do formulário de evento
  const [titulo, setTitulo] = useState("");
  const [segmento, setSegmento] = useState<ArteCulturaSegmento>("musica");
  const [dataInicio, setDataInicio] = useState("");
  const [dataFim, setDataFim] = useState("");
  const [localNome, setLocalNome] = useState("");
  const [endereco, setEndereco] = useState("");
  const [bairro, setBairro] = useState("Centro");
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [entradaTipo, setEntradaTipo] = useState<ArteCulturaEntradaTipo>("gratuita");
  const [infoEntrada, setInfoEntrada] = useState("");
  const [descricao, setDescricao] = useState("");
  const [capaUrl, setCapaUrl] = useState("");
  const [chavePix, setChavePix] = useState("");
  const [titularPix, setTitularPix] = useState("");
  const [linkExternoApoio, setLinkExternoApoio] = useState("");

  const loadData = useCallback(async () => {
    if (!user?.uid) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const { data: orgData, error: orgErr } = await supabase
        .from("arte_cultura_organizacoes")
        .select(
          "id, user_id, nome_evento_ou_entidade, tipo_atuacao, segmento_cultural, cnpj_responsavel, chave_pix_doacao, titular_pix_doacao, kyc_status",
        )
        .eq("user_id", user.uid)
        .maybeSingle();

      if (orgErr) throw orgErr;
      const resolvedOrg = (orgData as ArteCulturaOrgRecord | null) || null;
      setOrg(resolvedOrg);

      if (resolvedOrg) {
        const { data: evData, error: evErr } = await supabase
          .from("arte_cultura_eventos")
          .select("*")
          .eq("organizacao_id", resolvedOrg.id)
          .order("data_inicio", { ascending: true });
        if (evErr) throw evErr;
        setEventos(Array.isArray(evData) ? (evData as ArteCulturaEventoRecord[]) : []);
      } else {
        setEventos([]);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Não foi possível carregar os dados do seu cadastro cultural.");
    } finally {
      setLoading(false);
    }
  }, [user?.uid]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openCreateModal = () => {
    setEditingId(null);
    setTitulo("");
    setSegmento((org?.segmento_cultural as ArteCulturaSegmento) || "musica");
    setDataInicio("");
    setDataFim("");
    setLocalNome("");
    setEndereco("");
    setBairro(canonicalPrefill.address.bairro || "Centro");
    setLatitude(null);
    setLongitude(null);
    setEntradaTipo("gratuita");
    setInfoEntrada("");
    setDescricao("");
    setCapaUrl("");
    setChavePix(org?.chave_pix_doacao || canonicalPrefill.business.chave_pix_doacao || canonicalPrefill.personal.chave_pix || "");
    setTitularPix(org?.titular_pix_doacao || canonicalPrefill.business.titular_pix_doacao || canonicalPrefill.personal.nome_completo || "");
    setLinkExternoApoio("");
    setErrorMsg(null);
    setEditorOpen(true);
  };

  const openEditModal = (ev: ArteCulturaEventoRecord) => {
    setEditingId(ev.id);
    setTitulo(ev.titulo || "");
    setSegmento((ev.segmento_cultural as ArteCulturaSegmento) || "musica");
    setDataInicio(toDatetimeLocalValue(ev.data_inicio));
    setDataFim(toDatetimeLocalValue(ev.data_fim));
    setLocalNome(ev.local_nome || "");
    setEndereco(ev.endereco || "");
    setBairro(ev.bairro || "Centro");
    setLatitude(ev.latitude ?? null);
    setLongitude(ev.longitude ?? null);
    setEntradaTipo(ev.entrada_tipo || "gratuita");
    setInfoEntrada(ev.info_entrada || "");
    setDescricao(ev.descricao || "");
    setCapaUrl(ev.capa_url || "");
    setChavePix(ev.chave_pix_doacao || org?.chave_pix_doacao || "");
    setTitularPix(ev.titular_pix_doacao || org?.titular_pix_doacao || "");
    setLinkExternoApoio(ev.link_externo_apoio || "");
    setErrorMsg(null);
    setEditorOpen(true);
  };

  const handleUploadCapa = async (file: File) => {
    if (!user?.uid) return;
    setUploadingCapa(true);
    setErrorMsg(null);
    try {
      const ext = (file.name.split(".").pop() || "jpg").replace(/[^a-zA-Z0-9]/g, "");
      const path = `${user.uid}/arte_cultura/evento_capa_${Date.now()}.${ext}`;
      const { error } = await supabase.storage.from("kyc-documents").upload(path, file, { upsert: true });
      if (error) throw error;
      const { data } = supabase.storage.from("kyc-documents").getPublicUrl(path);
      if (data?.publicUrl) setCapaUrl(data.publicUrl);
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao enviar a imagem de capa.");
    } finally {
      setUploadingCapa(false);
    }
  };

  const handleSaveEvent = async () => {
    if (!org || !user?.uid) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    if (titulo.trim().length < 3) {
      setErrorMsg("Informe o título do evento cultural.");
      return;
    }
    if (!dataInicio) {
      setErrorMsg("Informe a data e hora de início do evento.");
      return;
    }
    if (localNome.trim().length < 2 || endereco.trim().length < 3) {
      setErrorMsg("Informe o nome do local e o endereço completo.");
      return;
    }
    if (descricao.trim().length < 10) {
      setErrorMsg("Descreva o evento cultural (mínimo de 10 caracteres).");
      return;
    }
    if (chavePix.trim().length > 0 && titularPix.trim().length < 3) {
      setErrorMsg("Informe o nome do titular da chave Pix para transparência ao público.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        organizacao_id: org.id,
        user_id: user.uid,
        titulo: titulo.trim(),
        segmento_cultural: segmento,
        descricao: descricao.trim(),
        capa_url: capaUrl.trim() || null,
        data_inicio: new Date(dataInicio).toISOString(),
        data_fim: dataFim ? new Date(dataFim).toISOString() : null,
        local_nome: localNome.trim(),
        endereco: endereco.trim(),
        bairro: bairro.trim() || null,
        cidade: "Ubatuba",
        latitude,
        longitude,
        entrada_tipo: entradaTipo,
        info_entrada: infoEntrada.trim() || null,
        chave_pix_doacao: chavePix.trim() || null,
        titular_pix_doacao: chavePix.trim() ? titularPix.trim() : null,
        cnpj_ou_doc_exibicao: org.cnpj_responsavel || null,
        link_externo_apoio: linkExternoApoio.trim() || null,
        updated_at: new Date().toISOString(),
      };

      if (editingId) {
        const { error } = await supabase
          .from("arte_cultura_eventos")
          .update(payload)
          .eq("id", editingId)
          .eq("user_id", user.uid);
        if (error) throw error;
        setSuccessMsg("Evento atualizado com sucesso.");
      } else {
        const { error } = await supabase
          .from("arte_cultura_eventos")
          .insert({ ...payload, status: "published" });
        if (error) throw error;
        setSuccessMsg("Evento cultural publicado na agenda de Ubatuba!");
      }

      setEditorOpen(false);
      await loadData();
    } catch (err: any) {
      setErrorMsg(err?.message || "Não foi possível salvar o evento cultural.");
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePause = async (ev: ArteCulturaEventoRecord) => {
    if (!user?.uid) return;
    const nextStatus: ArteCulturaEventoStatus = ev.status === "paused" ? "published" : "paused";
    try {
      const { error } = await supabase
        .from("arte_cultura_eventos")
        .update({ status: nextStatus, updated_at: new Date().toISOString() })
        .eq("id", ev.id)
        .eq("user_id", user.uid);
      if (error) throw error;
      setSuccessMsg(nextStatus === "paused" ? "Evento pausado." : "Evento reativado na agenda.");
      await loadData();
    } catch (err: any) {
      setErrorMsg(err?.message || "Não foi possível alterar o status do evento.");
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelConfirmEvent || !user?.uid) return;
    try {
      const { error } = await supabase
        .from("arte_cultura_eventos")
        .update({ status: "cancelled", updated_at: new Date().toISOString() })
        .eq("id", cancelConfirmEvent.id)
        .eq("user_id", user.uid);
      if (error) throw error;
      setCancelConfirmEvent(null);
      setSuccessMsg("Evento cancelado.");
      await loadData();
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao cancelar o evento.");
    }
  };

  // KYC não-impeditivo (v1.60.0): organização cadastrada já pode publicar eventos imediatamente (bloqueio apenas se desativada pelo Admin)
  const isApproved = Boolean(org && (org as any).ativo !== false);

  return (
    <div
      data-testid="prestador-arte-cultura-eventos-page"
      className="min-h-dvh overflow-y-auto bg-[#09090B] text-white font-sans px-5 pt-5 pb-32 pb-[calc(8rem+env(safe-area-inset-bottom))]"
    >
      <div className="max-w-3xl mx-auto space-y-5">
        {/* Header */}
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate("/app/prestador/home")}
              aria-label="Voltar"
              className="w-10 h-10 rounded-full bg-[#121215] border border-zinc-800 flex items-center justify-center text-white cursor-pointer shrink-0"
            >
              <ArrowLeft size={18} />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Palette size={16} className="text-[#00E676] shrink-0" />
                <h1 className="font-sans text-lg font-bold text-white m-0 truncate">
                  Meus Eventos — Arte &amp; Cultura
                </h1>
              </div>
              {org && (
                <p className="text-xs text-zinc-400 m-0 truncate">
                  {org.nome_evento_ou_entidade}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadData()}
            aria-label="Atualizar"
            className="p-2.5 rounded-xl bg-[#121215] border border-zinc-800 text-zinc-300 hover:text-[#00E676] cursor-pointer"
          >
            <RefreshCw size={16} className={loading ? "animate-spin text-[#00E676]" : ""} />
          </button>
        </header>

        {/* Aviso Permanente de Zero Intermediação */}
        <div
          data-testid="prestador-arte-zero-intermediation-banner"
          className="rounded-2xl bg-[#121215] border border-[#00E676]/35 p-4 flex items-start gap-3"
        >
          <div className="w-9 h-9 rounded-xl bg-[#00E676]/15 text-[#00E676] flex items-center justify-center shrink-0">
            <HeartHandshake size={18} />
          </div>
          <p className="text-xs text-zinc-200 leading-relaxed m-0">
            {ARTE_CULTURA_NO_INTERMEDIATION_NOTICE} Os dados de apoio informados nos eventos são exibidos diretamente ao público para contribuição fora da UBT.
          </p>
        </div>

        {errorMsg && (
          <div className="rounded-xl px-4 py-3 bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div
            data-testid="prestador-arte-success-msg"
            className="rounded-xl px-4 py-3 bg-[#00E676]/10 border border-[#00E676]/35 text-xs text-[#00E676] font-semibold"
          >
            {successMsg}
          </div>
        )}

        {loading ? (
          <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-10 flex items-center justify-center gap-2 text-xs text-zinc-400">
            <Loader2 size={16} className="animate-spin text-[#00E676]" />
            <span>Carregando painel cultural...</span>
          </div>
        ) : !org ? (
          <div
            data-testid="prestador-arte-not-registered"
            className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 text-center space-y-4"
          >
            <div className="w-12 h-12 rounded-2xl bg-[#00E676]/15 border border-[#00E676]/35 text-[#00E676] flex items-center justify-center mx-auto">
              <ShieldCheck size={24} />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-bold text-white m-0">
                Cadastre seu trabalho, coletivo ou evento cultural
              </h2>
              <p className="text-xs text-zinc-400 m-0">
                O cadastro leva menos de 2 minutos (3 etapas, sem Mercado Pago) e protege a agenda cultural de Ubatuba contra fraudes.
              </p>
            </div>
            <button
              type="button"
              data-testid="prestador-arte-open-kyc-btn"
              onClick={() => setWizardOpen(true)}
              className="px-5 py-3 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold cursor-pointer"
            >
              Iniciar Cadastro Leve (3 etapas)
            </button>
          </div>
        ) : !isApproved ? (
          <div
            data-testid="prestador-arte-kyc-pending"
            className="rounded-2xl bg-[#121215] border border-amber-500/35 p-6 text-center space-y-3"
          >
            <div className="w-12 h-12 rounded-2xl bg-amber-500/15 text-amber-300 flex items-center justify-center mx-auto">
              <Clock size={24} />
            </div>
            <h2 className="text-base font-bold text-white m-0">
              {org.kyc_status === "rejected"
                ? "Cadastro precisa de ajustes"
                : "Cadastro em verificação antifraude"}
            </h2>
            <p className="text-xs text-zinc-400 m-0 max-w-md mx-auto leading-relaxed">
              Assim que a verificação do seu cadastro cultural <strong className="text-white">{org.nome_evento_ou_entidade}</strong> for aprovada, o botão para publicar eventos culturais será liberado automaticamente.
            </p>
            <button
              type="button"
              onClick={() => navigate("/app/config/servicos/arte_cultura")}
              className="px-4 py-2.5 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-bold text-zinc-200 cursor-pointer"
            >
              Revisar meu cadastro
            </button>
          </div>
        ) : (
          <>
            {/* Barra de ação para cadastro cultural aprovado */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#121215] border border-zinc-800 p-4">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 size={18} className="text-[#00E676] shrink-0" />
                <div>
                  <p className="text-xs font-bold text-white m-0">
                    {org.tipo_atuacao === "artista_solo"
                      ? "Artista verificado na UBT"
                      : "Cadastro cultural verificado na UBT"}
                  </p>
                  <p className="text-[11px] text-zinc-400 m-0">
                    {eventos.filter((e) => e.status === "published").length} evento(s) publicado(s) na agenda de Ubatuba
                  </p>
                </div>
              </div>
              <button
                type="button"
                data-testid="prestador-arte-new-event-btn"
                onClick={openCreateModal}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold cursor-pointer"
              >
                <Plus size={15} />
                <span>Novo Evento Cultural</span>
              </button>
            </div>

            {/* Lista de eventos */}
            {eventos.length === 0 ? (
              <div
                data-testid="prestador-arte-empty-events"
                className="rounded-2xl bg-[#121215] border border-dashed border-zinc-800 p-8 text-center space-y-2"
              >
                <Calendar size={28} className="text-zinc-500 mx-auto" />
                <p className="text-sm font-bold text-white m-0">Nenhum evento publicado ainda</p>
                <p className="text-xs text-zinc-400 m-0">
                  Toque em &quot;Novo Evento Cultural&quot; para divulgar sua apresentação, oficina ou encontro em Ubatuba.
                </p>
              </div>
            ) : (
              <div className="space-y-3" data-testid="prestador-arte-events-list">
                {eventos.map((ev) => (
                  <div
                    key={ev.id}
                    data-testid={`prestador-arte-event-card-${ev.id}`}
                    className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded-full bg-zinc-900 border border-zinc-700 text-[10px] font-bold text-zinc-300">
                            {getSegmentoLabel(ev.segmento_cultural)}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                              ev.status === "published"
                                ? "bg-[#00E676]/15 text-[#00E676] border border-[#00E676]/30"
                                : ev.status === "paused"
                                  ? "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                                  : "bg-rose-500/15 text-rose-300 border border-rose-500/30"
                            }`}
                          >
                            {ev.status === "published"
                              ? "Publicado"
                              : ev.status === "paused"
                                ? "Pausado"
                                : ev.status === "cancelled"
                                  ? "Cancelado"
                                  : "Em revisão"}
                          </span>
                        </div>
                        <h3 className="text-base font-bold text-white m-0">{ev.titulo}</h3>
                        <p className="text-xs text-zinc-400 m-0 flex items-center gap-1.5">
                          <Calendar size={13} className="text-[#00E676] shrink-0" />
                          <span>{formatEventoDateTime(ev.data_inicio)}</span>
                        </p>
                        <p className="text-xs text-zinc-400 m-0 flex items-center gap-1.5">
                          <MapPin size={13} className="text-[#00E676] shrink-0" />
                          <span>
                            {ev.local_nome} · {ev.endereco}
                            {ev.bairro ? ` (${ev.bairro})` : ""}
                          </span>
                        </p>
                      </div>
                    </div>

                    <p className="text-xs text-zinc-300 m-0 line-clamp-2">{ev.descricao}</p>

                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-800/80">
                      <span className="text-[11px] font-semibold text-zinc-400 mr-auto">
                        {getEntradaTipoLabel(ev.entrada_tipo)}
                      </span>
                      {ev.status !== "cancelled" && (
                        <>
                          <button
                            type="button"
                            data-testid={`arte-cultura-whatsapp-share-${ev.id}`}
                            aria-label={`Compartilhar evento ${ev.titulo} no WhatsApp`}
                            onClick={(e) => {
                              e.stopPropagation();
                              shareArteCulturaOnWhatsapp({
                                ...ev,
                                org_nome: org?.nome_evento_ou_entidade ?? null,
                              });
                            }}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[32px] rounded-full bg-[#25D366] hover:bg-[#1ebe5d] text-slate-950 font-sans text-xs font-semibold tracking-normal border-0 shadow-sm cursor-pointer transition-colors"
                          >
                            <MessageCircle size={14} className="shrink-0" />
                            <span>WhatsApp</span>
                          </button>
                          <button
                            type="button"
                            data-testid={`prestador-arte-edit-btn-${ev.id}`}
                            onClick={() => openEditModal(ev)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-bold text-white cursor-pointer"
                          >
                            <Edit3 size={13} />
                            <span>Editar</span>
                          </button>
                          <button
                            type="button"
                            data-testid={`prestador-arte-toggle-btn-${ev.id}`}
                            onClick={() => void handleTogglePause(ev)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-bold text-amber-300 cursor-pointer"
                          >
                            {ev.status === "paused" ? <PlayCircle size={13} /> : <PauseCircle size={13} />}
                            <span>{ev.status === "paused" ? "Reativar" : "Pausar"}</span>
                          </button>
                          <button
                            type="button"
                            data-testid={`prestador-arte-cancel-btn-${ev.id}`}
                            onClick={() => setCancelConfirmEvent(ev)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/35 text-xs font-bold text-rose-300 cursor-pointer"
                          >
                            <XCircle size={13} />
                            <span>Cancelar</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {/* Modal Criar / Editar Evento */}
      {editorOpen && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="prestador-arte-event-editor-modal"
          className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          style={{ zIndex: 10050 }}
        >
          <div className="w-full sm:max-w-lg max-h-[92dvh] rounded-t-3xl sm:rounded-3xl bg-[#09090B] border border-zinc-800 flex flex-col overflow-hidden">
            <div className="px-5 py-4 bg-[#121215] border-b border-zinc-800 flex items-center justify-between">
              <h2 className="text-base font-bold text-white m-0">
                {editingId ? "Editar Evento Cultural" : "Novo Evento Cultural"}
              </h2>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="p-1.5 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X size={17} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3.5">
              <label className="block space-y-1">
                <span className="text-xs font-bold text-zinc-300">Título do evento *</span>
                <input
                  data-testid="event-input-titulo"
                  type="text"
                  value={titulo}
                  onChange={(e) => setTitulo(e.target.value)}
                  placeholder="Ex.: Roda de Fandango na Praça"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 text-sm text-white outline-none focus:border-[#00E676]"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Segmento Cultural *</span>
                  <select
                    data-testid="event-select-segmento"
                    value={segmento}
                    onChange={(e) => setSegmento(e.target.value as ArteCulturaSegmento)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 text-sm text-white outline-none"
                  >
                    {ARTE_CULTURA_SEGMENTOS.map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Tipo de Entrada *</span>
                  <select
                    data-testid="event-select-entrada"
                    value={entradaTipo}
                    onChange={(e) => setEntradaTipo(e.target.value as ArteCulturaEntradaTipo)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 text-sm text-white outline-none"
                  >
                    {ARTE_CULTURA_ENTRADA_TIPOS.map((e) => (
                      <option key={e.value} value={e.value}>
                        {e.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Início (Data e Hora) *</span>
                  <input
                    data-testid="event-input-data-inicio"
                    type="datetime-local"
                    value={dataInicio}
                    onChange={(e) => setDataInicio(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 text-sm text-white outline-none"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Término (opcional)</span>
                  <input
                    type="datetime-local"
                    value={dataFim}
                    onChange={(e) => setDataFim(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 text-sm text-white outline-none"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-bold text-zinc-300">Nome do Local *</span>
                <input
                  data-testid="event-input-local-nome"
                  type="text"
                  value={localNome}
                  onChange={(e) => setLocalNome(e.target.value)}
                  placeholder="Ex.: Praça da Baleia / Teatro Municipal"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 text-sm text-white outline-none"
                />
              </label>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-zinc-300">Endereço *</span>
                  <button
                    type="button"
                    data-testid="event-open-gps-btn"
                    onClick={() => setShowGpsModal(true)}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#00E676] bg-transparent border-0 cursor-pointer"
                  >
                    <Crosshair size={13} />
                    <span>Preencher via GPS</span>
                  </button>
                </div>
                <input
                  data-testid="event-input-endereco"
                  type="text"
                  value={endereco}
                  onChange={(e) => setEndereco(e.target.value)}
                  placeholder="Rua, número e referência"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 text-sm text-white outline-none"
                />
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-bold text-zinc-300">Bairro</span>
                <select
                  value={bairro}
                  onChange={(e) => setBairro(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 text-sm text-white outline-none"
                >
                  {BAIRROS_UBATUBA.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-bold text-zinc-300">
                  Informação complementar de entrada (opcional)
                </span>
                <input
                  type="text"
                  value={infoEntrada}
                  onChange={(e) => setInfoEntrada(e.target.value)}
                  placeholder="Ex.: Chapéu livre ou Ingresso na portaria"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 text-sm text-white outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-bold text-zinc-300">Descrição do evento *</span>
                <textarea
                  data-testid="event-input-descricao"
                  rows={3}
                  value={descricao}
                  onChange={(e) => setDescricao(e.target.value)}
                  placeholder="Programação, classificação indicativa, o que o público vai encontrar..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 text-sm text-white outline-none resize-none"
                />
              </label>

              {/* Capa opcional */}
              <div className="space-y-1.5">
                <span className="text-xs font-bold text-zinc-300 block">Capa do evento (opcional)</span>
                <label className="w-full rounded-xl bg-[#121215] border border-dashed border-zinc-700 p-3 flex items-center justify-center gap-2 text-xs font-bold text-zinc-300 cursor-pointer hover:border-[#00E676]">
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUploadCapa(f);
                    }}
                  />
                  {uploadingCapa ? <Loader2 size={14} className="animate-spin text-[#00E676]" /> : <Upload size={14} className="text-[#00E676]" />}
                  <span>{capaUrl ? "Capa enviada · Trocar imagem" : "Enviar imagem de capa"}</span>
                </label>
              </div>

              {/* Apoio direto fora da UBT */}
              <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-3.5 space-y-3">
                <p className="text-xs font-bold text-[#00E676] m-0">
                  Canal de Apoio Direto (Fora da UBT · Opcional)
                </p>
                <input
                  type="text"
                  value={chavePix}
                  onChange={(e) => setChavePix(e.target.value)}
                  placeholder="Chave Pix direta para exibição/cópia"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-sm text-white outline-none"
                />
                <input
                  type="text"
                  value={titularPix}
                  onChange={(e) => setTitularPix(e.target.value)}
                  placeholder="Nome exato do titular da chave Pix"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-sm text-white outline-none"
                />
                <input
                  type="text"
                  value={linkExternoApoio}
                  onChange={(e) => setLinkExternoApoio(e.target.value)}
                  placeholder="Link externo de apoio (ex.: Catarse, Apoia.se, site)"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-sm text-white outline-none"
                />
              </div>
            </div>

            <div className="px-5 py-4 bg-[#121215] border-t border-zinc-800 flex items-center gap-3">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="px-4 py-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs font-bold text-zinc-300 cursor-pointer"
              >
                Fechar
              </button>
              <button
                type="button"
                data-testid="event-save-submit-btn"
                disabled={saving}
                onClick={() => void handleSaveEvent()}
                className="flex-1 py-2.5 px-4 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {saving ? "Salvando..." : editingId ? "Salvar Alterações" : "Publicar Evento"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal customizado de confirmação de cancelamento (zero diálogo nativo do browser) */}
      {cancelConfirmEvent && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="prestador-arte-cancel-modal"
          className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          style={{ zIndex: 10060 }}
        >
          <div className="w-full max-w-sm rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4">
            <h3 className="text-base font-bold text-white m-0">Cancelar evento cultural?</h3>
            <p className="text-xs text-zinc-400 m-0 leading-relaxed">
              O evento <strong className="text-white">{cancelConfirmEvent.titulo}</strong> deixará de aparecer na agenda pública de Ubatuba.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelConfirmEvent(null)}
                className="px-4 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-bold text-zinc-300 cursor-pointer"
              >
                Voltar
              </button>
              <button
                type="button"
                data-testid="prestador-arte-confirm-cancel-btn"
                onClick={() => void handleConfirmCancel()}
                className="px-4 py-2 rounded-xl bg-rose-500 text-white border-0 text-xs font-extrabold cursor-pointer"
              >
                Confirmar cancelamento
              </button>
            </div>
          </div>
        </div>
      )}

      <GpsAddressNumberModal
        isOpen={showGpsModal}
        initialAddress={gpsAddress || `${endereco || ""}, ${bairro || "Centro"}, Ubatuba - SP`}
        onClose={() => setShowGpsModal(false)}
        onConfirm={(res) => {
          setEndereco(res.fullAddress);
          if (res.bairro) setBairro(res.bairro);
          if (typeof gpsLat === "number" && typeof gpsLng === "number") {
            setLatitude(gpsLat);
            setLongitude(gpsLng);
          }
          setShowGpsModal(false);
        }}
      />

      <ProviderKycWizardModal
        isOpen={wizardOpen}
        category="arte_cultura"
        returnPath="/app/prestador/arte-cultura/eventos"
        onClose={() => setWizardOpen(false)}
        onComplete={() => {
          setWizardOpen(false);
          void loadData();
        }}
      />
    </div>
  );
}
