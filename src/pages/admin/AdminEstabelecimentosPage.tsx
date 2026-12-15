import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  CheckCircle2,
  Clock,
  Copy,
  Check,
  Eye,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Store,
  Trash2,
  Users,
  X,
  AlertTriangle,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useAccessContext } from "@/hooks/useAccessContext";
import { useTableSort } from "@/hooks/useTableSort";
import { SortableTableHeader } from "@/components/admin/SortableTableHeader";
import {
  AdminTestFilterBar,
  AdminTestStatusBadge,
  AdminToggleIsTestButton,
} from "@/components/common/TestModeControls";
import {
  filterAdminRecordsByTestFlag,
  type AdminTestRecordFilter,
} from "@/lib/testModeAccess";
import { maskCNPJ, maskCPF, maskPhone, isValidCNPJ } from "@/utils/masks";

export interface EstablishmentRow {
  id: string;
  nome_fantasia: string;
  razao_social: string | null;
  cnpj: string;
  inscricao_estadual: string | null;
  categoria_principal: string | null;
  descricao: string | null;
  logo_url?: string | null;
  telefone: string | null;
  whatsapp: string | null;
  email_comercial: string | null;
  responsavel_legal_nome: string | null;
  responsavel_legal_cpf: string | null;
  responsavel_legal_email: string | null;
  responsavel_legal_telefone: string | null;
  cep: string | null;
  rua: string | null;
  numero: string | null;
  complemento: string | null;
  bairro: string | null;
  cidade: string;
  estado: string;
  bairros_atendidos: string[];
  horario_funcionamento: string | null;
  chave_pix?: string | null;
  titular_pix?: string | null;
  mp_connected?: boolean;
  mp_user_id?: string | null;
  aberto_para_pedidos?: boolean;
  status: "pending" | "active" | "inactive" | "suspended";
  codigo_apadrinhamento: string;
  owner_user_id: string | null;
  is_teste?: boolean | null;
  created_at: string;
  updated_at: string;
}

const STATUS_META: Record<
  EstablishmentRow["status"],
  { label: string; className: string }
> = {
  active: {
    label: "Ativo",
    className: "bg-[#00E676]/15 text-[#00E676] border-[#00E676]/35",
  },
  pending: {
    label: "Pendente",
    className: "bg-amber-500/15 text-amber-300 border-amber-500/35",
  },
  inactive: {
    label: "Inativo",
    className: "bg-zinc-800 text-zinc-300 border-zinc-700",
  },
  suspended: {
    label: "Suspenso",
    className: "bg-rose-500/15 text-rose-300 border-rose-500/35",
  },
};

export const ESTABLISHMENT_CATEGORIES = [
  { value: "adegas", label: "Adegas" },
  { value: "pizzas", label: "Pizzas" },
  { value: "outro", label: "Outro" },
] as const;

export function formatCategoryLabel(raw?: string | null): string {
  const norm = String(raw || "").trim().toLowerCase();
  if (norm === "adegas" || norm === "adega") return "Adegas";
  if (norm === "pizzas" || norm === "pizza" || norm === "pizzaria") return "Pizzas";
  if (!norm || norm === "outro") return "Outro";
  return norm.charAt(0).toUpperCase() + norm.slice(1);
}

function normalizeCategoryFilter(raw?: string | null): "adegas" | "pizzas" | "outro" {
  const norm = String(raw || "").trim().toLowerCase();
  if (norm === "adegas" || norm === "adega") return "adegas";
  if (norm === "pizzas" || norm === "pizza" || norm === "pizzaria") return "pizzas";
  return "outro";
}

function formatDatePtBr(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("pt-BR");
}

export default function AdminEstabelecimentosPage() {
  const navigate = useNavigate();
  const { context: accessCtx } = useAccessContext();
  const isSuperAdmin = accessCtx?.global_role === "super_admin";
  const isGlobalAdmin =
    accessCtx?.global_role === "super_admin" || accessCtx?.global_role === "admin";

  const [rows, setRows] = useState<EstablishmentRow[]>([]);
  const [collabCounts, setCollabCounts] = useState<Map<string, number>>(new Map());
  const [totalCollaborators, setTotalCollaborators] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | EstablishmentRow["status"]>("all");
  const [categoryFilter, setCategoryFilter] = useState<"all" | "adegas" | "pizzas" | "outro">("all");
  const [testFilter, setTestFilter] = useState<AdminTestRecordFilter>("include_test");
  const [testBusyId, setTestBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Modal: Novo Estabelecimento (Super Admin)
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createForm, setCreateForm] = useState({
    nome_fantasia: "",
    razao_social: "",
    cnpj: "",
    categoria_principal: "outro",
    telefone: "",
    whatsapp: "",
    email_comercial: "",
    responsavel_legal_nome: "",
    responsavel_legal_cpf: "",
    bairro: "",
    cidade: "Ubatuba",
    estado: "SP",
    status: "active" as EstablishmentRow["status"],
  });

  // Modal: Excluir Estabelecimento
  const [deleteTarget, setDeleteTarget] = useState<EstablishmentRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Ação rápida de status
  const [statusBusyId, setStatusBusyId] = useState<string | null>(null);

  const canManageRow = useCallback(
    (estabId: string) => {
      if (isGlobalAdmin) return true;
      return Boolean(
        accessCtx?.establishment_memberships?.some(
          (m) => m.estabelecimento_id === estabId && m.role === "gestao",
        ),
      );
    },
    [accessCtx, isGlobalAdmin],
  );

  const loadData = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    else setLoading(true);
    try {
      const { data: estabData, error: estabErr } = await (supabase as any)
        .from("estabelecimentos")
        .select("*")
        .order("created_at", { ascending: false });

      if (estabErr) throw estabErr;
      const list: EstablishmentRow[] = Array.isArray(estabData) ? estabData : [];
      setRows(list);

      if (list.length > 0) {
        const ids = list.map((e) => e.id);
        const { data: memData } = await (supabase as any)
          .from("estabelecimento_memberships")
          .select("estabelecimento_id, ativo")
          .in("estabelecimento_id", ids)
          .eq("ativo", true);

        const counts = new Map<string, number>();
        let totalMem = 0;
        if (Array.isArray(memData)) {
          for (const m of memData) {
            const k = String(m.estabelecimento_id);
            counts.set(k, (counts.get(k) || 0) + 1);
            totalMem += 1;
          }
        }
        setCollabCounts(counts);
        setTotalCollaborators(totalMem);
      } else {
        setCollabCounts(new Map());
        setTotalCollaborators(0);
      }
    } catch (err: any) {
      console.error("[AdminEstabelecimentosPage] Erro ao carregar estabelecimentos:", err);
      toast.error(err?.message || "Não foi possível carregar os estabelecimentos.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const kpis = useMemo(() => {
    const total = rows.length;
    const ativos = rows.filter((r) => r.status === "active").length;
    const pendentes = rows.filter((r) => r.status === "pending").length;
    return { total, ativos, pendentes, colaboradores: totalCollaborators };
  }, [rows, totalCollaborators]);

  const testCounts = useMemo(() => {
    const testCount = rows.filter((r) => Boolean(r.is_teste)).length;
    return { testCount, realCount: rows.length - testCount };
  }, [rows]);

  const handleToggleIsTeste = useCallback(
    async (row: EstablishmentRow) => {
      if (!isSuperAdmin || testBusyId) return;
      const nextVal = !Boolean(row.is_teste);
      setTestBusyId(row.id);
      try {
        let updated = false;
        if (typeof (supabase as any).rpc === "function") {
          const { error: rpcErr } = await (supabase as any).rpc("admin_set_record_is_teste", {
            p_target: "estabelecimentos",
            p_record_id: row.id,
            p_is_teste: nextVal,
          });
          if (!rpcErr) updated = true;
        }
        if (!updated) {
          const { error: updErr } = await (supabase as any)
            .from("estabelecimentos")
            .update({ is_teste: nextVal })
            .eq("id", row.id);
          if (updErr) throw updErr;
        }
        setRows((prev) =>
          prev.map((item) => (item.id === row.id ? { ...item, is_teste: nextVal } : item)),
        );
        toast.success(
          nextVal
            ? `"${row.nome_fantasia}" marcado como TESTE (oculto para o público em Produção).`
            : `"${row.nome_fantasia}" marcado como REAL.`,
        );
      } catch (err: any) {
        toast.error(err?.message || "Não foi possível alterar o modo Teste/Real.");
      } finally {
        setTestBusyId(null);
      }
    },
    [isSuperAdmin, testBusyId],
  );

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    const digits = term.replace(/\D/g, "");
    const byTestMode = filterAdminRecordsByTestFlag(rows, testFilter);
    return byTestMode.filter((r) => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (categoryFilter !== "all" && normalizeCategoryFilter(r.categoria_principal) !== categoryFilter) {
        return false;
      }
      if (!term) return true;
      const cnpjDigits = String(r.cnpj || "").replace(/\D/g, "");
      return (
        String(r.nome_fantasia || "").toLowerCase().includes(term) ||
        String(r.razao_social || "").toLowerCase().includes(term) ||
        String(r.cidade || "").toLowerCase().includes(term) ||
        String(r.bairro || "").toLowerCase().includes(term) ||
        String(r.responsavel_legal_nome || "").toLowerCase().includes(term) ||
        String(r.codigo_apadrinhamento || "").toLowerCase().includes(term) ||
        (digits.length >= 2 && cnpjDigits.includes(digits))
      );
    });
  }, [rows, testFilter, search, statusFilter, categoryFilter]);

  const estabSortExtractors = useMemo(
    () => ({
      nome: (r: EstablishmentRow) => r.nome_fantasia || r.razao_social || "",
      categoria: (r: EstablishmentRow) => formatCategoryLabel(r.categoria_principal),
      responsavel: (r: EstablishmentRow) => r.responsavel_legal_nome || r.cidade || "",
      codigo: (r: EstablishmentRow) => r.codigo_apadrinhamento || "",
      equipe: (r: EstablishmentRow) => collabCounts.get(r.id) || 0,
      status: (r: EstablishmentRow) => STATUS_META[r.status]?.label || r.status,
      created_at: (r: EstablishmentRow) => new Date(r.created_at || 0).getTime(),
    }),
    [collabCounts],
  );

  const {
    sortedRows: sortedFiltered,
    sortConfig: estabSort,
    toggleSort: toggleEstabSort,
  } = useTableSort(filtered, estabSortExtractors, { key: "created_at", direction: "desc" });

  const handleCopyCode = async (row: EstablishmentRow) => {
    try {
      await navigator.clipboard.writeText(row.codigo_apadrinhamento);
      setCopiedId(row.id);
      toast.success(`Código "${row.codigo_apadrinhamento}" copiado!`);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      toast.error("Não foi possível copiar o código.");
    }
  };

  const handleQuickStatusChange = async (
    row: EstablishmentRow,
    nextStatus: EstablishmentRow["status"],
  ) => {
    if (!isGlobalAdmin) return;
    setStatusBusyId(row.id);
    try {
      const { error } = await (supabase as any).rpc("admin_update_establishment", {
        p_estabelecimento_id: row.id,
        p_patch: { status: nextStatus },
      });
      if (error) throw error;
      setRows((prev) =>
        prev.map((item) => (item.id === row.id ? { ...item, status: nextStatus } : item)),
      );
      toast.success(`Status de ${row.nome_fantasia} atualizado para ${STATUS_META[nextStatus].label}.`);
    } catch (err: any) {
      toast.error(err?.message || "Erro ao atualizar status do estabelecimento.");
    } finally {
      setStatusBusyId(null);
    }
  };

  const handleCreateEstablishment = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    const nomeFantasia = createForm.nome_fantasia.trim();
    const cleanCnpj = createForm.cnpj.replace(/\D/g, "");

    if (nomeFantasia.length < 2) {
      setCreateError("Informe o Nome Fantasia do estabelecimento.");
      return;
    }
    if (!isValidCNPJ(cleanCnpj)) {
      setCreateError("Informe um CNPJ válido (14 dígitos).");
      return;
    }

    setCreating(true);
    try {
      const { data: inserted, error } = await (supabase as any)
        .from("estabelecimentos")
        .insert({
          nome_fantasia: nomeFantasia,
          razao_social: createForm.razao_social.trim() || nomeFantasia,
          cnpj: cleanCnpj,
          categoria_principal: createForm.categoria_principal || "outro",
          telefone: createForm.telefone.trim() || null,
          whatsapp: createForm.whatsapp.trim() || createForm.telefone.trim() || null,
          email_comercial: createForm.email_comercial.trim().toLowerCase() || null,
          responsavel_legal_nome: createForm.responsavel_legal_nome.trim() || null,
          responsavel_legal_cpf: createForm.responsavel_legal_cpf.replace(/\D/g, "") || null,
          bairro: createForm.bairro.trim() || null,
          cidade: createForm.cidade.trim() || "Ubatuba",
          estado: createForm.estado.trim().toUpperCase() || "SP",
          status: createForm.status,
        })
        .select("*")
        .single();

      if (error) {
        if (String(error.code) === "23505" || String(error.message || "").toLowerCase().includes("duplicate")) {
          setCreateError("Já existe um estabelecimento cadastrado com este CNPJ.");
          return;
        }
        throw error;
      }

      toast.success(`Estabelecimento "${nomeFantasia}" criado com sucesso!`);
      setShowCreateModal(false);
      setCreateForm({
        nome_fantasia: "",
        razao_social: "",
        cnpj: "",
        categoria_principal: "outro",
        telefone: "",
        whatsapp: "",
        email_comercial: "",
        responsavel_legal_nome: "",
        responsavel_legal_cpf: "",
        bairro: "",
        cidade: "Ubatuba",
        estado: "SP",
        status: "active",
      });
      if (inserted?.id) {
        setRows((prev) => [inserted, ...prev]);
      } else {
        await loadData(true);
      }
    } catch (err: any) {
      setCreateError(err?.message || "Erro ao criar estabelecimento.");
    } finally {
      setCreating(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const { error } = await (supabase as any).rpc("admin_delete_establishment", {
        p_estabelecimento_id: deleteTarget.id,
      });
      if (error) throw error;
      toast.success(`Estabelecimento "${deleteTarget.nome_fantasia}" excluído.`);
      setRows((prev) => prev.filter((r) => r.id !== deleteTarget.id));
      setDeleteTarget(null);
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível excluir o estabelecimento.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="p-5 sm:p-8 max-w-[1360px] mx-auto space-y-6 text-zinc-100">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#00E676]/15 border border-[#00E676]/30 flex items-center justify-center text-[#00E676] shrink-0">
            <Store className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-extrabold text-white tracking-tight">
              Estabelecimentos (PJ)
            </h1>
            <p className="text-xs sm:text-sm text-zinc-400 mt-0.5">
              Gestão de empresas parceiras, hierarquia de equipe e Link UBT dos estabelecimentos.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={() => void loadData(true)}
            disabled={refreshing}
            className="h-10 px-3.5 rounded-xl bg-[#121215] hover:bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white inline-flex items-center gap-2 text-xs font-semibold cursor-pointer transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin text-[#00E676]" : ""}`} />
            <span>Atualizar</span>
          </button>

          {isSuperAdmin && (
            <button
              type="button"
              data-testid="btn-novo-estabelecimento"
              onClick={() => {
                setCreateError(null);
                setShowCreateModal(true);
              }}
              className="h-10 px-4 rounded-xl bg-[#00E676] hover:bg-[#00d46c] text-[#09090B] font-bold text-xs inline-flex items-center gap-2 cursor-pointer transition-colors shadow-[0_0_20px_rgba(0,230,118,0.22)]"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>+ Novo Estabelecimento</span>
            </button>
          )}
        </div>
      </div>

      {/* KPIs Reais */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div
          data-testid="kpi-estab-total"
          className="rounded-2xl bg-[#121215] border border-zinc-800/90 p-4 flex items-center justify-between"
        >
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Total de Estabelecimentos
            </p>
            <p className="font-display text-2xl font-extrabold text-white mt-1">{kpis.total}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-300">
            <Store className="w-5 h-5" />
          </div>
        </div>

        <div
          data-testid="kpi-estab-ativos"
          className="rounded-2xl bg-[#121215] border border-zinc-800/90 p-4 flex items-center justify-between"
        >
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Ativos
            </p>
            <p className="font-display text-2xl font-extrabold text-[#00E676] mt-1">{kpis.ativos}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[#00E676]/12 border border-[#00E676]/25 flex items-center justify-center text-[#00E676]">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        <div
          data-testid="kpi-estab-pendentes"
          className="rounded-2xl bg-[#121215] border border-zinc-800/90 p-4 flex items-center justify-between"
        >
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Pendentes
            </p>
            <p className="font-display text-2xl font-extrabold text-amber-300 mt-1">{kpis.pendentes}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-500/12 border border-amber-500/25 flex items-center justify-center text-amber-300">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        <div
          data-testid="kpi-estab-colaboradores"
          className="rounded-2xl bg-[#121215] border border-zinc-800/90 p-4 flex items-center justify-between"
        >
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Equipe Vinculada
            </p>
            <p className="font-display text-2xl font-extrabold text-sky-300 mt-1">
              {kpis.colaboradores}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-sky-500/12 border border-sky-500/25 flex items-center justify-center text-sky-300">
            <Users className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Barra de Busca e Filtros */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800/90 p-4 flex flex-col gap-3">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              data-testid="estab-search-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por Nome Fantasia, Razão Social, CNPJ, Cidade/Bairro ou Responsável Legal..."
              className="w-full h-10 pl-10 pr-4 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-zinc-100 placeholder-zinc-500 outline-none"
            />
          </div>

          <select
            aria-label="Filtrar por status"
            data-testid="estab-status-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="h-10 px-3.5 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs font-semibold text-zinc-200 outline-none"
          >
            <option value="all">Status: Todos</option>
            <option value="active">Ativo</option>
            <option value="pending">Pendente</option>
            <option value="inactive">Inativo</option>
            <option value="suspended">Suspenso</option>
          </select>

          <select
            aria-label="Filtrar por categoria principal"
            data-testid="estab-category-filter"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as any)}
            className="h-10 px-3.5 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs font-semibold text-zinc-200 outline-none"
          >
            <option value="all">Categoria: Todas</option>
            <option value="adegas">Adegas</option>
            <option value="pizzas">Pizzas</option>
            <option value="outro">Outro</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-zinc-800/70">
          <span className="text-[11px] font-semibold text-zinc-400">
            Filtro de registros Teste vs Real:
          </span>
          <AdminTestFilterBar
            value={testFilter}
            onChange={setTestFilter}
            realCount={testCounts.realCount}
            testCount={testCounts.testCount}
          />
        </div>
      </div>

      {/* Tabela */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800/90 overflow-hidden">
        {loading ? (
          <div className="p-12 flex items-center justify-center gap-2.5 text-sm text-zinc-400">
            <Loader2 className="w-5 h-5 animate-spin text-[#00E676]" />
            <span>Carregando estabelecimentos...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Store className="w-8 h-8 text-zinc-600 mx-auto" />
            <p className="text-sm font-semibold text-zinc-200">
              Nenhum estabelecimento encontrado.
            </p>
            <p className="text-xs text-zinc-500">
              Ajuste os filtros de busca ou cadastre um novo estabelecimento PJ.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto no-scrollbar">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-800/90 bg-[#09090B]/70 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                  <SortableTableHeader
                    label="Estabelecimento / CNPJ"
                    sortKey="nome"
                    activeKey={estabSort.key}
                    direction={estabSort.direction}
                    onSort={(k) => toggleEstabSort(k, "asc")}
                    testId="estab-sort-nome"
                    className="py-3.5 px-4"
                  />
                  <SortableTableHeader
                    label="Categoria"
                    sortKey="categoria"
                    activeKey={estabSort.key}
                    direction={estabSort.direction}
                    onSort={(k) => toggleEstabSort(k, "asc")}
                    testId="estab-sort-categoria"
                    className="py-3.5 px-4"
                  />
                  <SortableTableHeader
                    label="Responsável / Cidade"
                    sortKey="responsavel"
                    activeKey={estabSort.key}
                    direction={estabSort.direction}
                    onSort={(k) => toggleEstabSort(k, "asc")}
                    testId="estab-sort-responsavel"
                    className="py-3.5 px-4"
                  />
                  <SortableTableHeader
                    label="Código Ref"
                    sortKey="codigo"
                    activeKey={estabSort.key}
                    direction={estabSort.direction}
                    onSort={(k) => toggleEstabSort(k, "asc")}
                    testId="estab-sort-codigo"
                    className="py-3.5 px-4"
                  />
                  <SortableTableHeader
                    label="Equipe"
                    sortKey="equipe"
                    activeKey={estabSort.key}
                    direction={estabSort.direction}
                    onSort={(k) => toggleEstabSort(k, "desc")}
                    testId="estab-sort-equipe"
                    align="center"
                    className="py-3.5 px-4"
                  />
                  <SortableTableHeader
                    label="Status"
                    sortKey="status"
                    activeKey={estabSort.key}
                    direction={estabSort.direction}
                    onSort={(k) => toggleEstabSort(k, "asc")}
                    testId="estab-sort-status"
                    className="py-3.5 px-4"
                  />
                  <SortableTableHeader
                    label="Cadastro"
                    sortKey="created_at"
                    activeKey={estabSort.key}
                    direction={estabSort.direction}
                    onSort={(k) => toggleEstabSort(k, "desc")}
                    testId="estab-sort-created_at"
                    className="py-3.5 px-4"
                  />
                  <th className="py-3.5 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70 text-sm">
                {sortedFiltered.map((row) => {
                  const st = STATUS_META[row.status] || STATUS_META.pending;
                  const teamCount = collabCounts.get(row.id) || 0;
                  const allowManage = canManageRow(row.id);

                  return (
                    <tr
                      key={row.id}
                      data-testid={`estab-row-${row.id}`}
                      className="hover:bg-zinc-900/50 transition-colors"
                    >
                      <td className="py-3.5 px-4">
                        <button
                          type="button"
                          onClick={() => navigate(`/admin/estabelecimentos/${row.id}`)}
                          className="text-left group cursor-pointer bg-transparent border-0 p-0"
                        >
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-white group-hover:text-[#00E676] transition-colors">
                              {row.nome_fantasia}
                            </span>
                            <AdminTestStatusBadge isTest={Boolean(row.is_teste)} />
                          </div>
                          {row.razao_social && row.razao_social !== row.nome_fantasia && (
                            <div className="text-[11px] text-zinc-400 truncate max-w-[240px]">
                              {row.razao_social}
                            </div>
                          )}
                          <div className="text-[11px] font-mono text-zinc-500 mt-0.5">
                            {row.cnpj ? maskCNPJ(row.cnpj) : "CNPJ não informado"}
                          </div>
                        </button>
                      </td>

                      <td className="py-3.5 px-4">
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-zinc-900 border border-zinc-700 text-zinc-200">
                          {formatCategoryLabel(row.categoria_principal)}
                        </span>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="text-xs font-medium text-zinc-200">
                          {row.responsavel_legal_nome || "Não informado"}
                        </div>
                        <div className="text-[11px] text-zinc-500 mt-0.5">
                          {[row.bairro, row.cidade].filter(Boolean).join(" • ") || "Ubatuba"}
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <button
                          type="button"
                          onClick={() => void handleCopyCode(row)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#09090B] border border-zinc-800 hover:border-[#00E676]/50 text-[11px] font-mono text-[#00E676] cursor-pointer transition-colors"
                          title="Copiar código do Link UBT"
                        >
                          <span>{row.codigo_apadrinhamento}</span>
                          {copiedId === row.id ? (
                            <Check className="w-3 h-3" />
                          ) : (
                            <Copy className="w-3 h-3 opacity-70" />
                          )}
                        </button>
                      </td>

                      <td className="py-3.5 px-4 text-center">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-zinc-900 border border-zinc-800 text-xs font-semibold text-zinc-200">
                          <Users className="w-3 h-3 text-sky-400" />
                          {teamCount}
                        </span>
                      </td>

                      <td className="py-3.5 px-4">
                        {isGlobalAdmin ? (
                          <select
                            aria-label={`Alterar status de ${row.nome_fantasia}`}
                            value={row.status}
                            disabled={statusBusyId === row.id}
                            onChange={(e) =>
                              void handleQuickStatusChange(
                                row,
                                e.target.value as EstablishmentRow["status"],
                              )
                            }
                            className={`text-[11px] font-bold px-2.5 py-1 rounded-full border outline-none cursor-pointer bg-[#09090B] ${st.className}`}
                          >
                            <option value="active">Ativo</option>
                            <option value="pending">Pendente</option>
                            <option value="inactive">Inativo</option>
                            <option value="suspended">Suspenso</option>
                          </select>
                        ) : (
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${st.className}`}
                          >
                            {st.label}
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-xs text-zinc-400">
                        {formatDatePtBr(row.created_at)}
                      </td>

                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {isSuperAdmin && (
                            <AdminToggleIsTestButton
                              recordId={row.id}
                              isTest={Boolean(row.is_teste)}
                              busy={testBusyId === row.id}
                              onToggle={() => void handleToggleIsTeste(row)}
                            />
                          )}
                          <button
                            type="button"
                            data-testid={`estab-open-${row.id}`}
                            onClick={() => navigate(`/admin/estabelecimentos/${row.id}`)}
                            aria-label={`Abrir ${row.nome_fantasia}`}
                            title="Abrir ficha do estabelecimento"
                            className="w-8 h-8 rounded-full bg-[#09090B] hover:bg-[#00E676]/15 border border-zinc-800 hover:border-[#00E676]/50 text-zinc-300 hover:text-[#00E676] inline-flex items-center justify-center cursor-pointer transition-colors"
                          >
                            <Eye className="w-4 h-4" />
                          </button>

                          {allowManage && (
                            <button
                              type="button"
                              data-testid={`estab-delete-${row.id}`}
                              onClick={() => setDeleteTarget(row)}
                              aria-label={`Excluir ${row.nome_fantasia}`}
                              title="Excluir estabelecimento"
                              className="w-8 h-8 rounded-full bg-[#09090B] hover:bg-rose-500/15 border border-zinc-800 hover:border-rose-500/50 text-zinc-400 hover:text-rose-400 inline-flex items-center justify-center cursor-pointer transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal: + Novo Estabelecimento */}
      {showCreateModal && (
        <div
          data-testid="modal-novo-estabelecimento"
          className="fixed inset-0 z-[2000] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-xl rounded-2xl bg-[#121215] border border-zinc-800 shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col">
            <div className="px-6 py-4 border-b border-zinc-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#00E676]/15 border border-[#00E676]/30 flex items-center justify-center text-[#00E676]">
                  <Store className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="font-display font-bold text-base text-white">
                    Novo Estabelecimento (PJ)
                  </h2>
                  <p className="text-[11px] text-zinc-400">
                    O código único do Link UBT é gerado automaticamente.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                aria-label="Fechar modal"
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer bg-transparent border-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateEstablishment} className="p-6 space-y-4 overflow-y-auto">
              {createError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/35 text-xs text-rose-300 font-medium">
                  {createError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase text-zinc-400">
                    Nome Fantasia *
                  </label>
                  <input
                    type="text"
                    required
                    data-testid="create-estab-nome"
                    value={createForm.nome_fantasia}
                    onChange={(e) =>
                      setCreateForm((p) => ({ ...p, nome_fantasia: e.target.value }))
                    }
                    placeholder="Ex: Adega Praia Grande"
                    className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase text-zinc-400">
                    Razão Social
                  </label>
                  <input
                    type="text"
                    value={createForm.razao_social}
                    onChange={(e) =>
                      setCreateForm((p) => ({ ...p, razao_social: e.target.value }))
                    }
                    placeholder="Razão Social Ltda"
                    className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase text-zinc-400">
                    CNPJ *
                  </label>
                  <input
                    type="text"
                    required
                    data-testid="create-estab-cnpj"
                    maxLength={18}
                    value={createForm.cnpj}
                    onChange={(e) =>
                      setCreateForm((p) => ({ ...p, cnpj: maskCNPJ(e.target.value) }))
                    }
                    placeholder="00.000.000/0000-00"
                    className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm font-mono text-white outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase text-zinc-400">
                    Categoria Principal
                  </label>
                  <select
                    value={createForm.categoria_principal}
                    onChange={(e) =>
                      setCreateForm((p) => ({ ...p, categoria_principal: e.target.value }))
                    }
                    className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                  >
                    {ESTABLISHMENT_CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase text-zinc-400">
                    WhatsApp / Telefone
                  </label>
                  <input
                    type="text"
                    maxLength={15}
                    value={createForm.telefone}
                    onChange={(e) =>
                      setCreateForm((p) => ({ ...p, telefone: maskPhone(e.target.value) }))
                    }
                    placeholder="(12) 99999-9999"
                    className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase text-zinc-400">
                    E-mail Comercial
                  </label>
                  <input
                    type="email"
                    value={createForm.email_comercial}
                    onChange={(e) =>
                      setCreateForm((p) => ({ ...p, email_comercial: e.target.value }))
                    }
                    placeholder="contato@empresa.com.br"
                    className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase text-zinc-400">
                    Responsável Legal
                  </label>
                  <input
                    type="text"
                    value={createForm.responsavel_legal_nome}
                    onChange={(e) =>
                      setCreateForm((p) => ({
                        ...p,
                        responsavel_legal_nome: e.target.value,
                      }))
                    }
                    placeholder="Nome do responsável"
                    className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase text-zinc-400">
                    CPF do Responsável
                  </label>
                  <input
                    type="text"
                    maxLength={14}
                    value={createForm.responsavel_legal_cpf}
                    onChange={(e) =>
                      setCreateForm((p) => ({
                        ...p,
                        responsavel_legal_cpf: maskCPF(e.target.value),
                      }))
                    }
                    placeholder="000.000.000-00"
                    className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm font-mono text-white outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase text-zinc-400">
                    Bairro
                  </label>
                  <input
                    type="text"
                    value={createForm.bairro}
                    onChange={(e) =>
                      setCreateForm((p) => ({ ...p, bairro: e.target.value }))
                    }
                    placeholder="Ex: Itaguá"
                    className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase text-zinc-400">
                    Status Inicial
                  </label>
                  <select
                    value={createForm.status}
                    onChange={(e) =>
                      setCreateForm((p) => ({
                        ...p,
                        status: e.target.value as EstablishmentRow["status"],
                      }))
                    }
                    className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                  >
                    <option value="active">Ativo</option>
                    <option value="pending">Pendente</option>
                    <option value="inactive">Inativo</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-zinc-800">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="h-10 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-semibold text-zinc-300 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  data-testid="create-estab-submit"
                  disabled={creating}
                  className="h-10 px-5 rounded-xl bg-[#00E676] hover:bg-[#00d46c] text-[#09090B] font-bold text-xs inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Cadastrar Estabelecimento</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Confirmar Exclusão (zero window.confirm) */}
      {deleteTarget && (
        <div
          data-testid="modal-delete-estabelecimento"
          className="fixed inset-0 z-[2000] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden rounded-2xl bg-[#121215] border border-rose-500/40 p-6 space-y-4 shadow-2xl overflow-y-auto no-scrollbar">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/35 flex items-center justify-center text-rose-400 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display font-bold text-base text-white">
                  Excluir Estabelecimento
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Esta ação remove o cadastro e os vínculos da equipe.
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-zinc-300">
              Tem certeza que deseja excluir{" "}
              <strong className="text-white">{deleteTarget.nome_fantasia}</strong> (
              {maskCNPJ(deleteTarget.cnpj)})?
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                className="h-10 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-semibold text-zinc-300 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="confirm-delete-estabelecimento"
                onClick={() => void handleConfirmDelete()}
                disabled={deleting}
                className="h-10 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Excluir Permanentemente</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
