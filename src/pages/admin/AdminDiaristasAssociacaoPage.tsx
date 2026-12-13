import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Building2,
  Check,
  ClipboardCheck,
  Copy,
  Edit3,
  FileCheck,
  Loader2,
  Mail,
  MapPin,
  Megaphone,
  MessageCircle,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  User,
  Users,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAdminToast } from "@/components/admin/AdminToast";
import { AssociationPixStatusBanner } from "@/components/admin/AssociationPixStatusBanner";
import { SortableTableHeader } from "@/components/admin/SortableTableHeader";
import { useAssociationPermissions } from "@/hooks/useAssociationPermissions";
import { useTableSort } from "@/hooks/useTableSort";
import {
  buildWhatsAppLink,
  formatDataFiliacao,
  formatPhoneBR,
} from "@/lib/associationFormatters";

export interface DiaristaAssociacaoDados {
  id: string;
  cnpj: string;
  nome: string;
  endereco_sede: string;
  presidente_nome: string;
  presidente_cpf: string;
  email_oficial: string;
  telefone_responsavel: string;
  bairros_atuacao: string[];
  categoria: string;
  total_diaristas: number;
}

export interface DiaristaFiliada {
  id: string;
  nome: string;
  email: string;
  telefone: string;
  status: string;
  associacao_id: string | null;
  associacao_nome: string;
  data_filiacao: string | null;
  bairros_atendimento: string[];
  valor_por_m2: number;
  antecedentes_verificado: boolean;
  possui_antecedentes: boolean;
  kyc_status: string;
  is_online: boolean;
  total_agendamentos: number;
}

export interface DiaristaMensagemRecente {
  id: string;
  associacao_id: string;
  associacao_nome?: string;
  titulo: string;
  conteudo: string;
  total_destinatarios: number;
  created_at: string;
}

interface OverviewPayload {
  caller_role: "super_admin" | "associacao";
  caller_associacao_id: string | null;
  caller_associacao_categoria?: string | null;
  associacoes: DiaristaAssociacaoDados[];
  diaristas: DiaristaFiliada[];
  mensagens_recentes: DiaristaMensagemRecente[];
}

export const DIARISTA_QUICK_TEMPLATES = [
  {
    key: "materiais",
    label: "Tabela de Materiais / Referência",
    titulo: "Atualização: Tabela de Materiais e Valores de Referência",
    conteudo:
      "Olá diaristas! Consultem os valores atualizados de referência dos materiais de limpeza no aplicativo para manter seu kit e precificação competitivos e transparentes para os clientes.",
  },
  {
    key: "assembleia",
    label: "Assembleia da Associação",
    titulo: "Convocação: Assembleia da Associação de Diaristas",
    conteudo:
      "Convidamos todas as diaristas filiadas para a Assembleia Geral da Associação. Sua presença é essencial para alinharmos agenda, bairros atendidos e benefícios da categoria.",
  },
  {
    key: "boas_praticas",
    label: "Boas Práticas & Segurança no Atendimento",
    titulo: "Boas Práticas e Segurança no Atendimento Residencial",
    conteudo:
      "Lembrete importante: realize sempre o check-in e o check-out pelo aplicativo UBT, confirme os itens do kit com o cliente no início da diária e utilize exclusivamente o checkout oficial ao final.",
  },
] as const;

export function getAntecedentesBadge(diarista: DiaristaFiliada): {
  label: "Antecedentes Verificados" | "Informado" | "Não informado";
  className: string;
} {
  if (diarista.antecedentes_verificado) {
    return {
      label: "Antecedentes Verificados",
      className: "bg-emerald-500/15 text-[#00E676] border border-emerald-500/35",
    };
  }
  if (diarista.possui_antecedentes) {
    return {
      label: "Informado",
      className: "bg-sky-500/15 text-sky-300 border border-sky-500/35",
    };
  }
  return {
    label: "Não informado",
    className: "bg-zinc-900 text-zinc-400 border border-zinc-800",
  };
}

export default function AdminDiaristasAssociacaoPage() {
  const toast = useAdminToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const perms = useAssociationPermissions("diaristas");
  const [callerEffectiveRole, setCallerEffectiveRole] = useState<string | null>(null);
  const [callerRole, setCallerRole] = useState<"super_admin" | "associacao">("super_admin");
  const [selectedAssocId, setSelectedAssocId] = useState<string>(
    perms.scopedAssociationId || "all",
  );
  const [associacoes, setAssociacoes] = useState<DiaristaAssociacaoDados[]>([]);
  const [diaristas, setDiaristas] = useState<DiaristaFiliada[]>([]);
  const [mensagensRecentes, setMensagensRecentes] = useState<DiaristaMensagemRecente[]>([]);

  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [copiedPhone, setCopiedPhone] = useState(false);

  // Modal Editar Dados da Associação (7 campos + bairros_atuacao)
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [bairroInput, setBairroInput] = useState("");
  const [editForm, setEditForm] = useState({
    cnpj: "",
    nome: "",
    endereco_sede: "",
    presidente_nome: "",
    presidente_cpf: "",
    email_oficial: "",
    telefone_responsavel: "",
    bairros_atuacao: [] as string[],
  });

  // Modal Comunicado In-App em Massa
  const [massModalOpen, setMassModalOpen] = useState(false);
  const [massTitle, setMassTitle] = useState("");
  const [massContent, setMassContent] = useState("");
  const [sendingMass, setSendingMass] = useState(false);

  const fetchOverview = useCallback(async (assocFilter: string, isManualRefresh = false) => {
    if (isManualRefresh) setRefreshing(true);
    else setLoading(true);

    try {
      const rpcArg = assocFilter === "all" ? null : assocFilter;
      const { data, error } = await (supabase as any).rpc(
        "admin_get_diarista_associacao_overview",
        { p_associacao_id: rpcArg },
      );

      if (error) throw error;
      const payload = data as OverviewPayload;
      const role = payload?.caller_role === "associacao" ? "associacao" : "super_admin";
      setCallerRole(role);
      if (typeof payload.caller_effective_role === "string") {
        setCallerEffectiveRole(payload.caller_effective_role);
      }
      setAssociacoes(Array.isArray(payload?.associacoes) ? payload.associacoes : []);
      setDiaristas(Array.isArray(payload?.diaristas) ? payload.diaristas : []);
      setMensagensRecentes(
        Array.isArray(payload?.mensagens_recentes) ? payload.mensagens_recentes : [],
      );

      if (role === "associacao" && payload?.caller_associacao_id) {
        setSelectedAssocId(payload.caller_associacao_id);
      }
      setSelectedIds(new Set());
    } catch (err: any) {
      console.error("Erro ao carregar associação de diaristas:", err);
      toastRef.current.show(err?.message || "Erro ao carregar dados da associação de diaristas.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchOverview(selectedAssocId);
  }, [fetchOverview, selectedAssocId]);

  const effectiveRole = perms.effectiveRole || callerEffectiveRole;
  const canViewFinancial =
    perms.effectiveRole !== null
      ? perms.canViewFinancial
      : effectiveRole
        ? ["super_admin", "admin", "gestao"].includes(effectiveRole)
        : true;
  const canEditSensitiveOrLegal =
    perms.effectiveRole !== null
      ? perms.canEditSensitiveOrLegal
      : effectiveRole
        ? ["super_admin", "admin", "gestao", "gerencia"].includes(effectiveRole)
        : true;

  const isSuperAdmin = callerRole === "super_admin" && !perms.scopedAssociationId;
  const isConsolidatedView = isSuperAdmin && selectedAssocId === "all";

  const currentAssoc = useMemo(() => {
    if (isConsolidatedView) return null;
    if (selectedAssocId !== "all") {
      return associacoes.find((a) => a.id === selectedAssocId) || associacoes[0] || null;
    }
    return associacoes[0] || null;
  }, [associacoes, selectedAssocId, isConsolidatedView]);

  const filteredDiaristas = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return diaristas;
    return diaristas.filter(
      (d) =>
        d.nome.toLowerCase().includes(q) ||
        d.telefone.toLowerCase().includes(q) ||
        d.email.toLowerCase().includes(q) ||
        d.associacao_nome.toLowerCase().includes(q) ||
        (Array.isArray(d.bairros_atendimento) &&
          d.bairros_atendimento.some((b) => b.toLowerCase().includes(q))),
    );
  }, [diaristas, search]);

  const {
    sortedRows: sortedDiaristas,
    sortConfig: assocSort,
    toggleSort: toggleAssocSort,
  } = useTableSort(
    filteredDiaristas,
    {
      nome: (d) => d.nome,
      associacao_nome: (d) => d.associacao_nome,
      bairros: (d) => (Array.isArray(d.bairros_atendimento) ? d.bairros_atendimento.join(", ") : ""),
      valor_por_m2: (d) => Number(d.valor_por_m2 || 0),
      kyc_status: (d) => d.kyc_status || "pending",
      total_servicos: (d) => Number(d.total_servicos || 0),
      telefone: (d) => d.telefone || "",
    },
    { key: "nome", direction: "asc" },
  );

  const allVisibleSelected =
    sortedDiaristas.length > 0 && sortedDiaristas.every((d) => selectedIds.has(d.id));

  const toggleSelectAll = () => {
    if (allVisibleSelected) setSelectedIds(new Set());
    else setSelectedIds(new Set(sortedDiaristas.map((d) => d.id)));
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openEditModal = () => {
    if (!currentAssoc) return;
    setEditForm({
      cnpj: currentAssoc.cnpj || "",
      nome: currentAssoc.nome || "",
      endereco_sede: currentAssoc.endereco_sede || "",
      presidente_nome: currentAssoc.presidente_nome || "",
      presidente_cpf: currentAssoc.presidente_cpf || "",
      email_oficial: currentAssoc.email_oficial || "",
      telefone_responsavel: currentAssoc.telefone_responsavel || "",
      bairros_atuacao: Array.isArray(currentAssoc.bairros_atuacao)
        ? [...currentAssoc.bairros_atuacao]
        : [],
    });
    setBairroInput("");
    setEditModalOpen(true);
  };

  const addBairroChip = () => {
    const clean = bairroInput.trim();
    if (!clean) return;
    if (!editForm.bairros_atuacao.includes(clean)) {
      setEditForm((prev) => ({
        ...prev,
        bairros_atuacao: [...prev.bairros_atuacao, clean],
      }));
    }
    setBairroInput("");
  };

  const removeBairroChip = (bairro: string) => {
    setEditForm((prev) => ({
      ...prev,
      bairros_atuacao: prev.bairros_atuacao.filter((b) => b !== bairro),
    }));
  };

  const handleSaveAssoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentAssoc) return;
    setSavingEdit(true);
    try {
      const { error } = await (supabase as any).rpc("admin_update_diarista_associacao_dados", {
        p_associacao_id: currentAssoc.id,
        p_cnpj: editForm.cnpj,
        p_nome: editForm.nome,
        p_endereco_sede: editForm.endereco_sede,
        p_presidente_nome: editForm.presidente_nome,
        p_presidente_cpf: editForm.presidente_cpf,
        p_email_oficial: editForm.email_oficial,
        p_telefone_responsavel: editForm.telefone_responsavel,
        p_bairros_atuacao: editForm.bairros_atuacao,
      });
      if (error) throw error;
      toast.show("Dados da associação de diaristas atualizados com sucesso! ✓");
      setEditModalOpen(false);
      await fetchOverview(selectedAssocId, true);
    } catch (err: any) {
      console.error("Erro ao atualizar associação de diaristas:", err);
      toast.show(err?.message || "Erro ao salvar dados da associação.");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleCopyPhone = async (phone: string) => {
    try {
      await navigator.clipboard.writeText(phone);
      setCopiedPhone(true);
      toast.show("Telefone copiado para a área de transferência! ✓");
      setTimeout(() => setCopiedPhone(false), 2000);
    } catch {
      toast.show("Não foi possível copiar o telefone.");
    }
  };

  const handleSendMassMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!massTitle.trim() || !massContent.trim()) {
      toast.show("Preencha o título e o conteúdo do comunicado.");
      return;
    }

    const targetIds = Array.from(selectedIds);
    const targetAssocId =
      selectedAssocId !== "all"
        ? selectedAssocId
        : currentAssoc?.id ||
          (targetIds.length > 0
            ? diaristas.find((d) => d.id === targetIds[0])?.associacao_id || null
            : null);

    setSendingMass(true);
    try {
      const { data, error } = await (supabase as any).rpc(
        "admin_send_diarista_associacao_mass_message",
        {
          p_associacao_id: targetAssocId,
          p_titulo: massTitle.trim(),
          p_conteudo: massContent.trim(),
          p_destinatario_ids: targetIds.length > 0 ? targetIds : null,
        },
      );
      if (error) throw error;
      const totalEnviados = Number(
        data?.total_destinatarios ?? (targetIds.length || diaristas.length),
      );
      toast.show(`Comunicado disparado no App para ${totalEnviados} diarista(s)! ✓`);
      setMassTitle("");
      setMassContent("");
      setMassModalOpen(false);
      setSelectedIds(new Set());
      await fetchOverview(selectedAssocId, true);
    } catch (err: any) {
      console.error("Erro ao disparar comunicado em massa (Diaristas):", err);
      toast.show(err?.message || "Erro ao enviar comunicado em massa.");
    } finally {
      setSendingMass(false);
    }
  };

  const massTargetLabel =
    selectedIds.size > 0
      ? `${selectedIds.size} diarista(s) selecionada(s)`
      : isConsolidatedView
        ? `todas as ${diaristas.length} diaristas filtradas`
        : `todas as ${diaristas.length} diaristas de ${currentAssoc?.nome || "sua associação"}`;

  if (loading) {
    return (
      <div className="p-8 min-h-screen bg-[#09090B] text-zinc-100 flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-7 h-7 text-[#00E676] animate-spin" />
        <p className="text-sm text-zinc-400">
          Carregando gestão de associação de Diaristas...
        </p>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 md:p-8 min-h-screen bg-[#09090B] text-zinc-100 space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
              <Sparkles className="w-5 h-5 text-[#00E676]" />
            </div>
            <h1 className="font-display text-2xl font-bold text-zinc-50 m-0">
              Diaristas · Associação
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono uppercase bg-zinc-900 border border-zinc-800 text-zinc-400">
              {isSuperAdmin ? "Visão Superadmin" : "Perfil Associação"}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-zinc-400 mt-1.5 mb-0">
            Cadastro oficial da entidade, bairros de atuação, quadro de diaristas filiadas e comunicados in-app em massa.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isSuperAdmin && (
            <div className="flex items-center gap-2">
              <label
                htmlFor="diarista-assoc-select"
                className="text-xs font-mono uppercase text-zinc-400"
              >
                Filtrar Associação
              </label>
              <select
                id="diarista-assoc-select"
                aria-label="Filtrar Associação"
                value={selectedAssocId}
                onChange={(e) => setSelectedAssocId(e.target.value)}
                className="h-10 px-3 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-xs font-semibold text-zinc-100 outline-none cursor-pointer"
              >
                <option value="all">Todas as Associações</option>
                {associacoes.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.nome} ({a.total_diaristas})
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="button"
            onClick={() => void fetchOverview(selectedAssocId, true)}
            disabled={refreshing}
            className="h-10 px-3.5 rounded-xl bg-[#121215] border border-zinc-800 hover:border-zinc-700 text-zinc-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${refreshing ? "animate-spin text-[#00E676]" : ""}`}
            />
            Atualizar
          </button>
        </div>
      </div>

      {/* Card 1: Resumo Consolidado OU Dados da Associação (7 campos + bairros_atuacao) */}
      {isConsolidatedView ? (
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#00E676]" />
              <h2 className="font-display text-base font-bold text-zinc-100 m-0">
                Resumo Consolidado · Associações de Diaristas
              </h2>
            </div>
            <span className="text-xs text-zinc-400">
              Selecione uma associação no filtro acima para visualizar/editar seus 7 campos cadastrais e bairros de atuação.
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-4">
              <div className="text-[11px] font-mono uppercase text-zinc-400">
                Associações de Diaristas
              </div>
              <div className="font-display text-3xl font-extrabold text-zinc-50 mt-1">
                {associacoes.length}
              </div>
            </div>
            <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-4">
              <div className="text-[11px] font-mono uppercase text-zinc-400">
                Diaristas Filiadas
              </div>
              <div className="font-display text-3xl font-extrabold text-[#00E676] mt-1">
                {diaristas.length}
              </div>
            </div>
            <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-4">
              <div className="text-[11px] font-mono uppercase text-zinc-400">
                Comunicados Recentes
              </div>
              <div className="font-display text-3xl font-extrabold text-sky-400 mt-1">
                {mensagensRecentes.length}
              </div>
            </div>
          </div>
        </div>
      ) : currentAssoc ? (
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-zinc-800">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
                <Building2 className="w-5 h-5 text-[#00E676]" />
              </div>
              <div>
                <h2 className="font-display text-lg font-bold text-zinc-50 m-0">
                  Dados da Associação · {currentAssoc.nome}
                </h2>
                <p className="text-xs text-zinc-400 m-0">
                  CNPJ: {currentAssoc.cnpj || "Não informado"} · {currentAssoc.total_diaristas}{" "}
                  diarista(s) filiada(s)
                </p>
              </div>
            </div>

            {canEditSensitiveOrLegal && (
              <button
                type="button"
                onClick={openEditModal}
                className="h-9 px-3.5 rounded-xl bg-zinc-900 border border-zinc-700 hover:border-[#00E676] text-xs font-semibold text-zinc-100 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5 text-[#00E676]" />
                Editar Dados da Associação
              </button>
            )}
          </div>

          {canViewFinancial && (
            <AssociationPixStatusBanner
              associationId={currentAssoc.id}
              associationName={currentAssoc.nome}
            />
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="rounded-xl bg-[#09090B] border border-zinc-800/90 p-3.5">
              <div className="text-[11px] font-mono uppercase text-zinc-500 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#00E676]" /> CNPJ
              </div>
              <div className="text-sm font-semibold text-zinc-100 mt-1">
                {currentAssoc.cnpj || "Não informado"}
              </div>
            </div>

            <div className="rounded-xl bg-[#09090B] border border-zinc-800/90 p-3.5">
              <div className="text-[11px] font-mono uppercase text-zinc-500 flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-[#00E676]" /> Nome Oficial
              </div>
              <div className="text-sm font-semibold text-zinc-100 mt-1">
                {currentAssoc.nome || "Não informado"}
              </div>
            </div>

            <div className="rounded-xl bg-[#09090B] border border-zinc-800/90 p-3.5">
              <div className="text-[11px] font-mono uppercase text-zinc-500 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#00E676]" /> Endereço da Sede
              </div>
              <div className="text-sm font-semibold text-zinc-100 mt-1">
                {currentAssoc.endereco_sede || "Não informado"}
              </div>
            </div>

            <div className="rounded-xl bg-[#09090B] border border-zinc-800/90 p-3.5">
              <div className="text-[11px] font-mono uppercase text-zinc-500 flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-[#00E676]" /> Presidente
              </div>
              <div className="text-sm font-semibold text-zinc-100 mt-1">
                {currentAssoc.presidente_nome || "Não informado"}
              </div>
              <div className="text-xs text-zinc-500 mt-0.5">
                CPF: {currentAssoc.presidente_cpf || "Não informado"}
              </div>
            </div>

            <div className="rounded-xl bg-[#09090B] border border-zinc-800/90 p-3.5">
              <div className="text-[11px] font-mono uppercase text-zinc-500 flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-[#00E676]" /> E-mail Oficial
              </div>
              <div className="text-sm font-semibold text-zinc-100 mt-1 break-all">
                {currentAssoc.email_oficial || "Não informado"}
              </div>
            </div>

            <div className="rounded-xl bg-[#09090B] border border-zinc-800/90 p-3.5">
              <div className="text-[11px] font-mono uppercase text-zinc-500 flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 text-[#00E676]" /> Telefone / WhatsApp
              </div>
              <div className="flex items-center justify-between gap-2 mt-1">
                <span className="text-sm font-semibold text-zinc-100">
                  {formatPhoneBR(currentAssoc.telefone_responsavel)}
                </span>
                {currentAssoc.telefone_responsavel && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleCopyPhone(currentAssoc.telefone_responsavel)}
                      aria-label="Copiar telefone da associação"
                      className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white cursor-pointer"
                    >
                      {copiedPhone ? (
                        <Check className="w-3.5 h-3.5 text-[#00E676]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                    {buildWhatsAppLink(currentAssoc.telefone_responsavel) && (
                      <a
                        href={buildWhatsAppLink(currentAssoc.telefone_responsavel)!}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-[#00E676]"
                        aria-label="WhatsApp da associação"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Bairros de Atuação Chips */}
          <div className="rounded-xl bg-[#09090B] border border-zinc-800/90 p-3.5">
            <div className="text-[11px] font-mono uppercase text-zinc-500 flex items-center gap-1.5 mb-2">
              <MapPin className="w-3.5 h-3.5 text-[#00E676]" /> Bairros de Atuação
            </div>
            {Array.isArray(currentAssoc.bairros_atuacao) && currentAssoc.bairros_atuacao.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {currentAssoc.bairros_atuacao.map((bairro) => (
                  <span
                    key={bairro}
                    className="px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/15 border border-emerald-500/30 text-[#00E676]"
                  >
                    {bairro}
                  </span>
                ))}
              </div>
            ) : (
              <span className="text-xs text-zinc-500">Nenhum bairro cadastrado ainda.</span>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 text-center text-sm text-zinc-400">
          Nenhuma associação de Diaristas cadastrada ainda.
        </div>
      )}

      {/* Card 2: Tabela "Diaristas da Associação" + Ações em Massa */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#00E676]" />
            <h2 className="font-display text-base font-bold text-zinc-100 m-0">
              Diaristas da Associação ({filteredDiaristas.length})
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar diarista, bairro, telefone..."
                className="h-9 pl-9 pr-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-zinc-100 placeholder:text-zinc-500 outline-none w-64"
              />
            </div>

            <button
              type="button"
              onClick={() => setMassModalOpen(true)}
              className="h-9 px-3.5 rounded-xl bg-[#00E676] hover:bg-[#00d16b] text-black text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer border-none"
            >
              <Megaphone className="w-3.5 h-3.5" />
              Enviar Mensagem em Massa (App)
            </button>
          </div>
        </div>

        <div className="overflow-x-auto no-scrollbar">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-zinc-800 text-[11px] font-mono uppercase text-zinc-500">
                <th className="py-2.5 px-3 w-10">
                  <input
                    type="checkbox"
                    aria-label="Selecionar todas"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAll}
                    className="accent-[#00E676]"
                  />
                </th>
                <SortableTableHeader
                  label="Diarista"
                  sortKey="nome"
                  activeKey={assocSort.key}
                  direction={assocSort.direction}
                  onSort={toggleAssocSort}
                  className="py-2.5 px-3"
                />
                {isConsolidatedView && (
                  <SortableTableHeader
                    label="Associação"
                    sortKey="associacao_nome"
                    activeKey={assocSort.key}
                    direction={assocSort.direction}
                    onSort={toggleAssocSort}
                    className="py-2.5 px-3"
                  />
                )}
                <SortableTableHeader
                  label="Bairros de Atendimento"
                  sortKey="bairros"
                  activeKey={assocSort.key}
                  direction={assocSort.direction}
                  onSort={toggleAssocSort}
                  className="py-2.5 px-3"
                />
                <SortableTableHeader
                  label="Valor/m²"
                  sortKey="valor_por_m2"
                  activeKey={assocSort.key}
                  direction={assocSort.direction}
                  onSort={toggleAssocSort}
                  className="py-2.5 px-3"
                />
                <SortableTableHeader
                  label="Antecedentes / KYC"
                  sortKey="kyc_status"
                  activeKey={assocSort.key}
                  direction={assocSort.direction}
                  onSort={toggleAssocSort}
                  className="py-2.5 px-3"
                />
                <SortableTableHeader
                  label="Status / Serviços"
                  sortKey="total_servicos"
                  activeKey={assocSort.key}
                  direction={assocSort.direction}
                  onSort={toggleAssocSort}
                  className="py-2.5 px-3"
                />
                <SortableTableHeader
                  label="Contato"
                  sortKey="telefone"
                  activeKey={assocSort.key}
                  direction={assocSort.direction}
                  onSort={toggleAssocSort}
                  className="py-2.5 px-3"
                />
                <th className="py-2.5 px-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70 text-xs">
              {sortedDiaristas.length === 0 ? (
                <tr>
                  <td
                    colSpan={isConsolidatedView ? 9 : 8}
                    className="py-10 text-center text-zinc-500"
                  >
                    Nenhuma diarista filiada encontrada para este filtro.
                  </td>
                </tr>
              ) : (
                sortedDiaristas.map((d) => {
                  const antBadge = getAntecedentesBadge(d);
                  const waHref = buildWhatsAppLink(
                    d.telefone,
                    `Olá ${d.nome}, contato da Associação de Diaristas UBT.`,
                  );
                  return (
                    <tr key={d.id} className="hover:bg-white/[0.02]">
                      <td className="py-3 px-3">
                        <input
                          type="checkbox"
                          aria-label={`Selecionar ${d.nome}`}
                          checked={selectedIds.has(d.id)}
                          onChange={() => toggleSelectOne(d.id)}
                          className="accent-[#00E676]"
                        />
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-zinc-100">{d.nome}</div>
                        <div className="text-[11px] text-zinc-500">
                          {formatDataFiliacao(d.data_filiacao)}
                        </div>
                      </td>
                      {isConsolidatedView && (
                        <td className="py-3 px-3 text-zinc-300 font-medium">
                          {d.associacao_nome}
                        </td>
                      )}
                      <td className="py-3 px-3 text-zinc-300 max-w-[180px] truncate">
                        {Array.isArray(d.bairros_atendimento) && d.bairros_atendimento.length > 0
                          ? d.bairros_atendimento.join(", ")
                          : "Não informado"}
                      </td>
                      <td className="py-3 px-3 font-mono text-zinc-200">
                        R$ {Number(d.valor_por_m2 || 0).toFixed(2).replace(".", ",")}
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex flex-col gap-1">
                          <span
                            className={`inline-flex w-fit items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${antBadge.className}`}
                          >
                            <FileCheck className="w-3 h-3" />
                            {antBadge.label}
                          </span>
                          <span className="text-[10px] text-zinc-500 uppercase font-mono">
                            KYC: {d.kyc_status || "pending"}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex flex-col gap-1">
                          <span
                            className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
                              d.is_online ? "text-[#00E676]" : "text-zinc-500"
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                d.is_online ? "bg-[#00E676]" : "bg-zinc-600"
                              }`}
                            />
                            {d.is_online ? "Online" : "Offline"}
                          </span>
                          <span className="inline-flex items-center gap-1 text-[11px] text-zinc-400">
                            <ClipboardCheck className="w-3 h-3 text-zinc-500" />
                            {d.total_agendamentos} serviço(s)
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-zinc-300">
                        <div>{formatPhoneBR(d.telefone)}</div>
                        <div className="text-[11px] text-zinc-500">{d.email}</div>
                      </td>
                      <td className="py-3 px-3 text-right">
                        {waHref ? (
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-[#00E676] font-semibold hover:bg-emerald-500/25 no-underline"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            WhatsApp
                          </a>
                        ) : (
                          <span className="text-zinc-600">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Histórico Recente de Comunicados */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Megaphone className="w-4 h-4 text-[#00E676]" />
          <h2 className="font-display text-base font-bold text-zinc-100 m-0">
            Histórico Recente de Comunicados ({mensagensRecentes.length})
          </h2>
        </div>

        {mensagensRecentes.length === 0 ? (
          <p className="text-xs text-zinc-500 m-0">Nenhum comunicado disparado recentemente.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {mensagensRecentes.map((msg) => (
              <div
                key={msg.id}
                className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-zinc-100">{msg.titulo}</span>
                  <span className="text-[11px] font-mono text-[#00E676]">
                    {msg.total_destinatarios} env.
                  </span>
                </div>
                <p className="text-xs text-zinc-400 m-0 leading-relaxed">{msg.conteudo}</p>
                <p className="text-[10px] text-zinc-500 m-0 pt-1">
                  {new Date(msg.created_at).toLocaleString("pt-BR")}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Modal Editar Dados da Associação */}
      {editModalOpen && currentAssoc && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-xl rounded-2xl bg-[#121215] border border-zinc-800 p-6 max-h-[90vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
              <h3 className="font-display text-lg font-bold text-zinc-50 m-0">
                Editar Dados da Associação
              </h3>
              <button
                type="button"
                onClick={() => setEditModalOpen(false)}
                className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveAssoc} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Nome da Associação *</label>
                  <input
                    type="text"
                    required
                    value={editForm.nome}
                    onChange={(e) => setEditForm((p) => ({ ...p, nome: e.target.value }))}
                    className="w-full rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">CNPJ</label>
                  <input
                    type="text"
                    value={editForm.cnpj}
                    onChange={(e) => setEditForm((p) => ({ ...p, cnpj: e.target.value }))}
                    className="w-full rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1">Endereço da Sede</label>
                <input
                  type="text"
                  value={editForm.endereco_sede}
                  onChange={(e) => setEditForm((p) => ({ ...p, endereco_sede: e.target.value }))}
                  className="w-full rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2 text-xs text-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Nome do Presidente</label>
                  <input
                    type="text"
                    value={editForm.presidente_nome}
                    onChange={(e) =>
                      setEditForm((p) => ({ ...p, presidente_nome: e.target.value }))
                    }
                    className="w-full rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">CPF do Presidente</label>
                  <input
                    type="text"
                    value={editForm.presidente_cpf}
                    onChange={(e) =>
                      setEditForm((p) => ({ ...p, presidente_cpf: e.target.value }))
                    }
                    className="w-full rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">E-mail Oficial</label>
                  <input
                    type="email"
                    value={editForm.email_oficial}
                    onChange={(e) => setEditForm((p) => ({ ...p, email_oficial: e.target.value }))}
                    className="w-full rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Telefone / WhatsApp</label>
                  <input
                    type="text"
                    value={editForm.telefone_responsavel}
                    onChange={(e) =>
                      setEditForm((p) => ({ ...p, telefone_responsavel: e.target.value }))
                    }
                    className="w-full rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>

              {/* Bairros de Atuação */}
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Bairros de Atuação</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={bairroInput}
                    onChange={(e) => setBairroInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addBairroChip();
                      }
                    }}
                    placeholder="Ex: Itaguá, Centro, Perequê-Açu..."
                    className="flex-1 rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={addBairroChip}
                    className="px-3 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-semibold text-[#00E676] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Adicionar
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {editForm.bairros_atuacao.map((bairro) => (
                    <span
                      key={bairro}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs bg-emerald-500/15 border border-emerald-500/30 text-[#00E676]"
                    >
                      {bairro}
                      <button
                        type="button"
                        onClick={() => removeBairroChip(bairro)}
                        aria-label={`Remover ${bairro}`}
                        className="bg-transparent border-none text-emerald-300 cursor-pointer p-0"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-zinc-800">
                <button
                  type="button"
                  onClick={() => setEditModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-xs font-semibold text-zinc-300 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-4 py-2 rounded-xl bg-[#00E676] text-black text-xs font-bold border-none cursor-pointer disabled:opacity-50"
                >
                  {savingEdit ? "Salvando..." : "Salvar Alterações"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Comunicado In-App em Massa + 3 Modelos Rápidos */}
      {massModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-[#121215] border border-zinc-800 p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
              <div>
                <h3 className="font-display text-lg font-bold text-zinc-50 m-0">
                  Comunicado In-App em Massa
                </h3>
                <p className="text-xs text-zinc-400 m-0 mt-0.5">
                  Destinatários: <strong className="text-[#00E676]">{massTargetLabel}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMassModalOpen(false)}
                className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 3 Modelos Rápidos */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-mono uppercase text-zinc-500 m-0 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#00E676]" />
                Modelos Rápidos (1 clique)
              </p>
              <div className="flex flex-wrap gap-2">
                {DIARISTA_QUICK_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.key}
                    type="button"
                    onClick={() => {
                      setMassTitle(tpl.titulo);
                      setMassContent(tpl.conteudo);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-[#09090B] border border-zinc-800 hover:border-[#00E676] text-[11px] font-semibold text-zinc-200 cursor-pointer transition-colors"
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={handleSendMassMessage} className="space-y-3">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Título do Comunicado *</label>
                <input
                  type="text"
                  required
                  value={massTitle}
                  onChange={(e) => setMassTitle(e.target.value)}
                  placeholder="Ex: Tabela de Materiais / Referência"
                  className="w-full rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2.5 text-xs text-white outline-none focus:border-[#00E676]"
                />
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1">Mensagem *</label>
                <textarea
                  required
                  rows={4}
                  value={massContent}
                  onChange={(e) => setMassContent(e.target.value)}
                  placeholder="Escreva o comunicado que chegará no sino de notificações do App..."
                  className="w-full rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2.5 text-xs text-white outline-none focus:border-[#00E676] resize-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-zinc-800">
                <button
                  type="button"
                  onClick={() => setMassModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-xs font-semibold text-zinc-300 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={sendingMass}
                  className="px-4 py-2 rounded-xl bg-[#00E676] text-black text-xs font-bold border-none inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  {sendingMass ? "Enviando..." : "Disparar Comunicado"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
