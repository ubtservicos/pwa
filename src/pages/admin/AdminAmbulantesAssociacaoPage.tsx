import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTableSort } from "@/hooks/useTableSort";
import { SortableTableHeader } from "@/components/admin/SortableTableHeader";
import {
  Building2,
  Check,
  CloudRain,
  Copy,
  Edit3,
  FileCheck,
  Loader2,
  Mail,
  MapPin,
  Megaphone,
  MessageCircle,
  Package,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  ShoppingBag,
  User,
  Users,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAdminToast } from "@/components/admin/AdminToast";
import { AssociationPixStatusBanner } from "@/components/admin/AssociationPixStatusBanner";
import { useAssociationPermissions } from "@/hooks/useAssociationPermissions";
import {
  buildWhatsAppLink,
  formatDataFiliacao,
  formatPhoneBR,
} from "@/lib/associationFormatters";

export interface AmbulanteAssociacaoDados {
  id: string;
  cnpj: string;
  nome: string;
  endereco_sede: string;
  presidente_nome: string;
  presidente_cpf: string;
  email_oficial: string;
  telefone_responsavel: string;
  praias_atuacao: string[];
  categoria: string;
  total_ambulantes: number;
}

export interface AmbulanteFiliado {
  id: string;
  nome: string;
  email: string;
  telefone: string;
  status: string;
  associacao_id: string | null;
  associacao_nome: string;
  data_filiacao: string | null;
  praia_referencia: string;
  possui_alvara: boolean;
  alvara_verificado: boolean;
  alvara_validade?: string | null;
  kyc_status: string;
  is_online: boolean;
  total_itens_estoque: number;
}

export interface AmbulanteMensagemRecente {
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
  associacoes: AmbulanteAssociacaoDados[];
  ambulantes: AmbulanteFiliado[];
  mensagens_recentes: AmbulanteMensagemRecente[];
}

export const BEACHFRONT_QUICK_TEMPLATES = [
  {
    key: "clima",
    label: "Aviso de Clima / Ressaca",
    titulo: "Aviso de Clima / Ressaca na Orla",
    conteudo:
      "Atenção ambulantes: há previsão de ressaca e ventos fortes na orla nas próximas horas. Recolham estruturas móveis e protejam seus equipamentos com segurança.",
  },
  {
    key: "assembleia",
    label: "Assembleia da Praia",
    titulo: "Convocação: Assembleia da Praia",
    conteudo:
      "Convidamos todos os ambulantes filiados para a Assembleia Geral da Associação. Sua presença é fundamental para alinharmos escala, pontos e melhorias da temporada.",
  },
  {
    key: "fiscalizacao",
    label: "Aviso de Fiscalização / Alvará",
    titulo: "Aviso de Fiscalização e Regularidade de Alvará",
    conteudo:
      "Lembrete importante: mantenha seu Alvará Municipal e documentos sanitários atualizados e visíveis na barraca/carrinho durante o expediente na praia.",
  },
] as const;

export function getAlvaraBadge(vendor: AmbulanteFiliado): {
  label: "Verificado" | "Informado" | "Vencendo" | "Sem alvará";
  className: string;
} {
  if (vendor.alvara_validade) {
    const exp = new Date(vendor.alvara_validade);
    const diffDays = (exp.getTime() - Date.now()) / (1000 * 60 * 60 * 24);
    if (Number.isFinite(diffDays) && diffDays <= 30) {
      return {
        label: "Vencendo",
        className: "bg-amber-500/15 text-amber-300 border border-amber-500/35",
      };
    }
  }
  if (vendor.alvara_verificado) {
    return {
      label: "Verificado",
      className: "bg-emerald-500/15 text-[#00E676] border border-emerald-500/35",
    };
  }
  if (vendor.possui_alvara) {
    return {
      label: "Informado",
      className: "bg-sky-500/15 text-sky-300 border border-sky-500/35",
    };
  }
  return {
    label: "Sem alvará",
    className: "bg-zinc-900 text-zinc-400 border border-zinc-800",
  };
}

export default function AdminAmbulantesAssociacaoPage() {
  const toast = useAdminToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const perms = useAssociationPermissions("ambulantes");
  const [callerEffectiveRole, setCallerEffectiveRole] = useState<string | null>(null);
  const [callerRole, setCallerRole] = useState<"super_admin" | "associacao">("super_admin");
  const [selectedAssocId, setSelectedAssocId] = useState<string>(
    perms.scopedAssociationId || "all",
  );
  const [associacoes, setAssociacoes] = useState<AmbulanteAssociacaoDados[]>([]);
  const [ambulantes, setAmbulantes] = useState<AmbulanteFiliado[]>([]);
  const [mensagensRecentes, setMensagensRecentes] = useState<AmbulanteMensagemRecente[]>([]);

  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [copiedPhone, setCopiedPhone] = useState(false);

  // Modal Editar Dados da Associação (7 campos + praias_atuacao)
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [praiaInput, setPraiaInput] = useState("");
  const [editForm, setEditForm] = useState({
    cnpj: "",
    nome: "",
    endereco_sede: "",
    presidente_nome: "",
    presidente_cpf: "",
    email_oficial: "",
    telefone_responsavel: "",
    praias_atuacao: [] as string[],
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
        "admin_get_ambulante_associacao_overview",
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

      // Enrich alvara_validade when available
      const rawVendors = Array.isArray(payload?.ambulantes) ? payload.ambulantes : [];
      if (rawVendors.length > 0) {
        try {
          const { data: validadeRows } = await supabase
            .from("prestador_ambulante")
            .select("user_id, alvara_validade")
            .in(
              "user_id",
              rawVendors.map((v) => v.id),
            );
          const valMap = new Map<string, string | null>();
          (validadeRows || []).forEach((r: any) =>
            valMap.set(String(r.user_id), r.alvara_validade || null),
          );
          setAmbulantes(
            rawVendors.map((v) => ({
              ...v,
              alvara_validade: v.alvara_validade ?? valMap.get(v.id) ?? null,
            })),
          );
        } catch {
          setAmbulantes(rawVendors);
        }
      } else {
        setAmbulantes([]);
      }

      setMensagensRecentes(
        Array.isArray(payload?.mensagens_recentes) ? payload.mensagens_recentes : [],
      );

      if (role === "associacao" && payload?.caller_associacao_id) {
        setSelectedAssocId(payload.caller_associacao_id);
      }
      setSelectedIds(new Set());
    } catch (err: any) {
      console.error("Erro ao carregar associação de ambulantes:", err);
      toastRef.current.show(err?.message || "Erro ao carregar dados da associação de ambulantes.");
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

  const filteredAmbulantes = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return ambulantes;
    return ambulantes.filter(
      (a) =>
        a.nome.toLowerCase().includes(q) ||
        a.telefone.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        a.praia_referencia.toLowerCase().includes(q) ||
        a.associacao_nome.toLowerCase().includes(q),
    );
  }, [ambulantes, search]);

  const ambSortExtractors = useMemo(
    () => ({
      nome: (v: any) => v.nome || "",
      associacao: (v: any) => v.associacao_nome || "",
      praia: (v: any) => v.praia_referencia || "",
      alvara: (v: any) => v.alvara_validade || v.alvara_status || "",
      status: (v: any) => (v.is_online ? 1 : 0),
    }),
    [],
  );

  const {
    sortedRows: sortedAmbulantes,
    sortConfig: ambSort,
    toggleSort: toggleAmbSort,
  } = useTableSort(filteredAmbulantes, ambSortExtractors, { key: "nome", direction: "asc" });

  const allVisibleSelected =
    filteredAmbulantes.length > 0 && filteredAmbulantes.every((a) => selectedIds.has(a.id));

  const toggleSelectAll = () => {
    if (allVisibleSelected) setSelectedIds(new Set());
    else setSelectedIds(new Set(filteredAmbulantes.map((a) => a.id)));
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
      praias_atuacao: Array.isArray(currentAssoc.praias_atuacao)
        ? [...currentAssoc.praias_atuacao]
        : [],
    });
    setPraiaInput("");
    setEditModalOpen(true);
  };

  const addPraiaChip = () => {
    const clean = praiaInput.trim();
    if (!clean) return;
    if (!editForm.praias_atuacao.includes(clean)) {
      setEditForm((prev) => ({
        ...prev,
        praias_atuacao: [...prev.praias_atuacao, clean],
      }));
    }
    setPraiaInput("");
  };

  const removePraiaChip = (praia: string) => {
    setEditForm((prev) => ({
      ...prev,
      praias_atuacao: prev.praias_atuacao.filter((p) => p !== praia),
    }));
  };

  const handleSaveAssoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentAssoc) return;
    setSavingEdit(true);
    try {
      const { error } = await (supabase as any).rpc("admin_update_ambulante_associacao_dados", {
        p_associacao_id: currentAssoc.id,
        p_cnpj: editForm.cnpj,
        p_nome: editForm.nome,
        p_endereco_sede: editForm.endereco_sede,
        p_presidente_nome: editForm.presidente_nome,
        p_presidente_cpf: editForm.presidente_cpf,
        p_email_oficial: editForm.email_oficial,
        p_telefone_responsavel: editForm.telefone_responsavel,
        p_praias_atuacao: editForm.praias_atuacao,
      });
      if (error) throw error;
      toast.show("Dados da associação da orla atualizados com sucesso! ✓");
      setEditModalOpen(false);
      await fetchOverview(selectedAssocId, true);
    } catch (err: any) {
      console.error("Erro ao atualizar associação de ambulantes:", err);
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
            ? ambulantes.find((a) => a.id === targetIds[0])?.associacao_id || null
            : null);

    setSendingMass(true);
    try {
      const { data, error } = await (supabase as any).rpc(
        "admin_send_ambulante_associacao_mass_message",
        {
          p_associacao_id: targetAssocId,
          p_titulo: massTitle.trim(),
          p_conteudo: massContent.trim(),
          p_destinatario_ids: targetIds.length > 0 ? targetIds : null,
        },
      );
      if (error) throw error;
      const totalEnviados = Number(
        data?.total_destinatarios ?? (targetIds.length || ambulantes.length),
      );
      toast.show(`Comunicado disparado no App para ${totalEnviados} ambulante(s)! ✓`);
      setMassTitle("");
      setMassContent("");
      setMassModalOpen(false);
      setSelectedIds(new Set());
      await fetchOverview(selectedAssocId, true);
    } catch (err: any) {
      console.error("Erro ao disparar comunicado em massa (Ambulantes):", err);
      toast.show(err?.message || "Erro ao enviar comunicado em massa.");
    } finally {
      setSendingMass(false);
    }
  };

  const massTargetLabel =
    selectedIds.size > 0
      ? `${selectedIds.size} ambulante(s) selecionado(s)`
      : isConsolidatedView
        ? `todos os ${ambulantes.length} ambulantes filtrados`
        : `todos os ${ambulantes.length} ambulantes de ${currentAssoc?.nome || "sua associação"}`;

  if (loading) {
    return (
      <div className="p-8 min-h-screen bg-[#09090B] text-zinc-100 flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-7 h-7 text-[#00E676] animate-spin" />
        <p className="text-sm text-zinc-400">
          Carregando gestão de associação de Ambulantes...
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
              <ShoppingBag className="w-5 h-5 text-[#00E676]" />
            </div>
            <h1 className="font-display text-2xl font-bold text-zinc-50 m-0">
              Ambulantes · Associação da Orla
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono uppercase bg-zinc-900 border border-zinc-800 text-zinc-400">
              {isSuperAdmin ? "Visão Superadmin" : "Perfil Associação"}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-zinc-400 mt-1.5 mb-0">
            Cadastro oficial da entidade da orla, praias de atuação, quadro de ambulantes filiados e comunicados in-app em massa.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isSuperAdmin && (
            <div className="flex items-center gap-2">
              <label
                htmlFor="ambulante-assoc-select"
                className="text-xs font-mono uppercase text-zinc-400"
              >
                Filtrar Associação
              </label>
              <select
                id="ambulante-assoc-select"
                aria-label="Filtrar Associação"
                value={selectedAssocId}
                onChange={(e) => setSelectedAssocId(e.target.value)}
                className="h-10 px-3 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-xs font-semibold text-zinc-100 outline-none cursor-pointer"
              >
                <option value="all">Todas as Associações</option>
                {associacoes.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.nome} ({a.total_ambulantes})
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

      {/* Card 1: Resumo Consolidado OU Dados da Associação (7 campos + praias_atuacao) */}
      {isConsolidatedView ? (
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#00E676]" />
              <h2 className="font-display text-base font-bold text-zinc-100 m-0">
                Resumo Consolidado · Associações da Orla
              </h2>
            </div>
            <span className="text-xs text-zinc-400">
              Selecione uma associação no filtro acima para visualizar/editar seus 7 campos cadastrais e praias de atuação.
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-4">
              <div className="text-[11px] font-mono uppercase text-zinc-400">
                Associações de Ambulantes
              </div>
              <div className="font-display text-3xl font-extrabold text-zinc-50 mt-1">
                {associacoes.length}
              </div>
            </div>
            <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-4">
              <div className="text-[11px] font-mono uppercase text-zinc-400">
                Ambulantes Filiados
              </div>
              <div className="font-display text-3xl font-extrabold text-[#00E676] mt-1">
                {ambulantes.length}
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
                  CNPJ: {currentAssoc.cnpj || "Não informado"} · {currentAssoc.total_ambulantes}{" "}
                  ambulante(s) filiado(s)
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

          {/* Praias de Atuação Chips */}
          <div className="rounded-xl bg-[#09090B] border border-zinc-800/90 p-3.5">
            <div className="text-[11px] font-mono uppercase text-zinc-500 flex items-center gap-1.5 mb-2">
              <MapPin className="w-3.5 h-3.5 text-[#00E676]" /> Praias de Atuação
            </div>
            {Array.isArray(currentAssoc.praias_atuacao) && currentAssoc.praias_atuacao.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {currentAssoc.praias_atuacao.map((praia) => (
                  <span
                    key={praia}
                    className="px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/15 border border-emerald-500/30 text-[#00E676]"
                  >
                    {praia}
                  </span>
                ))}
              </div>
            ) : (
              <span className="text-xs text-zinc-500">Nenhuma praia cadastrada ainda.</span>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 text-center text-sm text-zinc-400">
          Nenhuma associação de Ambulantes cadastrada ainda.
        </div>
      )}

      {/* Card 2: Tabela "Ambulantes da Associação" + Ações em Massa */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#00E676]" />
            <h2 className="font-display text-base font-bold text-zinc-100 m-0">
              Ambulantes da Associação ({filteredAmbulantes.length})
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar ambulante, praia, telefone..."
                className="h-9 pl-9 pr-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-zinc-100 placeholder:text-zinc-500 outline-none w-64"
              />
            </div>

            {!perms.isReadOnlyCollaborator && (
              <button
                type="button"
                data-testid="ambulantes-assoc-mass-msg-btn"
                onClick={() => setMassModalOpen(true)}
                className="h-9 px-3.5 rounded-xl bg-[#00E676] hover:bg-[#00d16b] text-black text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer border-none"
              >
                <Megaphone className="w-3.5 h-3.5" />
                Enviar Mensagem em Massa (App)
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto no-scrollbar">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-zinc-800 text-[11px] font-mono uppercase text-zinc-500">
                <th className="py-2.5 px-3 w-10">
                  <input
                    type="checkbox"
                    aria-label="Selecionar todos"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAll}
                    className="accent-[#00E676]"
                  />
                </th>
                <SortableTableHeader label="Ambulante" sortKey="nome" sortConfig={ambSort} onSort={toggleAmbSort} className="py-2.5 px-3" />
                {isConsolidatedView && <SortableTableHeader label="Associação" sortKey="associacao" sortConfig={ambSort} onSort={toggleAmbSort} className="py-2.5 px-3" />}
                <SortableTableHeader label="Praia de Referência" sortKey="praia" sortConfig={ambSort} onSort={toggleAmbSort} className="py-2.5 px-3" />
                <SortableTableHeader label="Status do Alvará" sortKey="alvara" sortConfig={ambSort} onSort={toggleAmbSort} className="py-2.5 px-3" />
                <SortableTableHeader label="Operação / Estoque" sortKey="status" sortConfig={ambSort} onSort={toggleAmbSort} className="py-2.5 px-3" />
                <th className="py-2.5 px-3">Contato</th>
                <th className="py-2.5 px-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70 text-xs">
              {sortedAmbulantes.length === 0 ? (
                <tr>
                  <td
                    colSpan={isConsolidatedView ? 8 : 7}
                    className="py-10 text-center text-zinc-500"
                  >
                    Nenhum ambulante filiado encontrado para este filtro.
                  </td>
                </tr>
              ) : (
                sortedAmbulantes.map((v) => {
                  const alvara = getAlvaraBadge(v);
                  const waHref = buildWhatsAppLink(
                    v.telefone,
                    `Olá ${v.nome}, contato da Associação de Ambulantes UBT.`,
                  );
                  return (
                    <tr key={v.id} className="hover:bg-white/[0.02]">
                      <td className="py-3 px-3">
                        <input
                          type="checkbox"
                          aria-label={`Selecionar ${v.nome}`}
                          checked={selectedIds.has(v.id)}
                          onChange={() => toggleSelectOne(v.id)}
                          className="accent-[#00E676]"
                        />
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-zinc-100">{v.nome}</div>
                        <div className="text-[11px] text-zinc-500">
                          {formatDataFiliacao(v.data_filiacao)}
                        </div>
                      </td>
                      {isConsolidatedView && (
                        <td className="py-3 px-3 text-zinc-300 font-medium">
                          {v.associacao_nome}
                        </td>
                      )}
                      <td className="py-3 px-3 text-zinc-300">
                        {v.praia_referencia || "Não informada"}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${alvara.className}`}
                        >
                          <FileCheck className="w-3 h-3" />
                          {alvara.label}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex flex-col gap-1">
                          <span
                            className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
                              v.is_online ? "text-[#00E676]" : "text-zinc-500"
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                v.is_online ? "bg-[#00E676]" : "bg-zinc-600"
                              }`}
                            />
                            {v.is_online ? "Online" : "Offline"}
                          </span>
                          <span className="inline-flex items-center gap-1 text-[11px] text-zinc-400">
                            <Package className="w-3 h-3 text-zinc-500" />
                            {v.total_itens_estoque} item(ns) em estoque
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-zinc-300">
                        <div>{formatPhoneBR(v.telefone)}</div>
                        <div className="text-[11px] text-zinc-500">{v.email}</div>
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

              {/* Praias de Atuação */}
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Praias de Atuação</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={praiaInput}
                    onChange={(e) => setPraiaInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addPraiaChip();
                      }
                    }}
                    placeholder="Ex: Praia Grande, Tenório..."
                    className="flex-1 rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={addPraiaChip}
                    className="px-3 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-semibold text-[#00E676] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Adicionar
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {editForm.praias_atuacao.map((praia) => (
                    <span
                      key={praia}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs bg-emerald-500/15 border border-emerald-500/30 text-[#00E676]"
                    >
                      {praia}
                      <button
                        type="button"
                        onClick={() => removePraiaChip(praia)}
                        aria-label={`Remover ${praia}`}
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

      {/* Modal Comunicado In-App em Massa + 3 Modelos Rápidos da Orla */}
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

            {/* 3 Modelos Rápidos da Orla */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-mono uppercase text-zinc-500 m-0 flex items-center gap-1.5">
                <CloudRain className="w-3.5 h-3.5 text-[#00E676]" />
                Modelos Rápidos da Orla (1 clique)
              </p>
              <div className="flex flex-wrap gap-2">
                {BEACHFRONT_QUICK_TEMPLATES.map((tpl) => (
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
                  placeholder="Ex: Aviso de Clima / Ressaca"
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
