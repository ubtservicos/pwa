import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Download,
  FileSearch,
  Filter,
  Landmark,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Unlock,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";

export type PayoutCategory =
  | "premio-trabalhador"
  | "premio-consumidor"
  | "apadrinhados"
  | "desapadrinhados"
  | "associacao"
  | "sem-associacao";

export type PayoutSortBy =
  | "beneficiary_label"
  | "consolidated_amount"
  | "services_count"
  | "expected_payout_date"
  | "categoria"
  | "tipo_repasse"
  | "is_paid";

export interface FinancialSettingsSnapshot {
  min_payout_amount: number;
  credit_card_fee_percent: number;
  caixinhas_payout_day: number;
  third_party_payout_day: number;
  ubt_profit_percent: number;
  ubt_total_fee_percent: number;
}

export interface PayoutClosingKpis {
  total_caixinhas_dia10: number;
  total_pix_e_restos_dia15: number;
  total_aguardando_auditoria: number;
  total_contingenciado: number;
  total_pago: number;
  total_pendente_geral: number;
  rows_count: number;
}

export interface PayoutClosingRow {
  group_key: string;
  competencia: string;
  beneficiary_label: string;
  beneficiary_type: "ubt_caixinha" | "usuario" | "associacao";
  beneficiary_user_id: string | null;
  beneficiary_association_id: string | null;
  beneficiary_doc: string | null;
  consolidated_amount: number;
  services_count: number;
  expected_payout_date: string;
  categoria: PayoutCategory;
  tipo_repasse: "pix" | "caixinhas";
  chave_pix: string | null;
  tipo_chave_pix: string | null;
  status_consolidado:
    | "pendente"
    | "aguardando_auditoria"
    | "pago"
    | "contingenciado"
    | "retido_compliance";
  is_paid: boolean;
  below_min_payout: boolean;
  paid_at: string | null;
  e2e_comprovante: string | null;
  entry_ids: string[];
}

export interface PayoutDetailItem {
  id: string;
  pagamento_id: string;
  created_at: string;
  vertical: string;
  service_type: string;
  service_id: string | null;
  transaction_id: string | null;
  base_amount: number;
  charged_amount: number;
  card_fee_amount: number;
  payment_method: string;
  status: string;
  percent_applied: number;
  amount: number;
  role_origem: string;
  categoria: string;
  tipo_repasse: string;
  beneficiary_label: string;
  status_entry: string;
  e2e_comprovante: string | null;
  paid_at: string | null;
  expected_payout_date: string;
  competencia: string;
}

const CATEGORY_LABELS: Record<PayoutCategory, string> = {
  "premio-trabalhador": "Prêmio-Trabalhador",
  "premio-consumidor": "Prêmio-Consumidor",
  apadrinhados: "Apadrinhados",
  desapadrinhados: "Desapadrinhados",
  associacao: "Associação",
  "sem-associacao": "Sem Associação",
};

const CATEGORY_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "Todas as Categorias" },
  { value: "premio-trabalhador", label: "premio-trabalhador (Prêmio-Trabalhador)" },
  { value: "premio-consumidor", label: "premio-consumidor (Prêmio-Consumidor)" },
  { value: "apadrinhados", label: "apadrinhados (Apadrinhados)" },
  { value: "desapadrinhados", label: "desapadrinhados (Desapadrinhados)" },
  { value: "associacao", label: "associacao (Associação)" },
  { value: "sem-associacao", label: "sem-associacao (Sem Associação)" },
];

const STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "Todos os Status" },
  { value: "pendente", label: "Pendente" },
  { value: "aguardando_auditoria", label: "Aguardando Auditoria" },
  { value: "pago", label: "Pago" },
  { value: "contingenciado", label: "Contingenciado" },
  { value: "retido_compliance", label: "Retido Compliance" },
];

const DEFAULT_SETTINGS: FinancialSettingsSnapshot = {
  min_payout_amount: 0,
  credit_card_fee_percent: 4.99,
  caixinhas_payout_day: 10,
  third_party_payout_day: 15,
  ubt_profit_percent: 7.5,
  ubt_total_fee_percent: 10,
};

const DEFAULT_KPIS: PayoutClosingKpis = {
  total_caixinhas_dia10: 0,
  total_pix_e_restos_dia15: 0,
  total_aguardando_auditoria: 0,
  total_contingenciado: 0,
  total_pago: 0,
  total_pendente_geral: 0,
  rows_count: 0,
};

function formatBrl(value: number): string {
  return (
    "R$ " +
    Number(value || 0).toLocaleString("pt-BR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

function formatDateBr(iso?: string | null): string {
  if (!iso) return "—";
  const match = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return String(iso);
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function formatDateTimeBr(iso?: string | null): string {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return String(iso);
  }
}

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? "");
  if (s.includes(",") || s.includes('"') || s.includes("\n") || s.includes(";")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export default function AdminFechamentoRepassesPage() {
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<FinancialSettingsSnapshot>(DEFAULT_SETTINGS);
  const [competencias, setCompetencias] = useState<string[]>([]);
  const [kpis, setKpis] = useState<PayoutClosingKpis>(DEFAULT_KPIS);
  const [rows, setRows] = useState<PayoutClosingRow[]>([]);

  // Filtros e ORDER BY
  const [competencia, setCompetencia] = useState("");
  const [categoria, setCategoria] = useState("");
  const [tipoRepasse, setTipoRepasse] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<PayoutSortBy>("expected_payout_date");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  // Modal Confirmação Assistida
  const [confirmRow, setConfirmRow] = useState<PayoutClosingRow | null>(null);
  const [e2eInput, setE2eInput] = useState("");
  const [notesInput, setNotesInput] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [showHoldBoxInConfirm, setShowHoldBoxInConfirm] = useState(false);
  const [holdReason, setHoldReason] = useState("");
  const [holding, setHolding] = useState(false);

  // Modal Dossiê de Auditoria
  const [dossierRow, setDossierRow] = useState<PayoutClosingRow | null>(null);
  const [dossierItems, setDossierItems] = useState<PayoutDetailItem[]>([]);
  const [dossierLoading, setDossierLoading] = useState(false);
  const [dossierHoldReason, setDossierHoldReason] = useState("");
  const [dossierActionBusy, setDossierActionBusy] = useState(false);

  // Modal Configurações Financeiras
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [draftMinPayout, setDraftMinPayout] = useState("0");
  const [draftCardFee, setDraftCardFee] = useState("4.99");
  const [draftCaixinhasDay, setDraftCaixinhasDay] = useState("10");
  const [draftThirdPartyDay, setDraftThirdPartyDay] = useState("15");
  const [savingSettings, setSavingSettings] = useState(false);

  const loadClosing = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await (supabase as any).rpc("admin_list_payout_closing", {
        p_competencia: competencia || null,
        p_categoria: categoria || null,
        p_tipo_repasse: tipoRepasse || null,
        p_status: statusFilter || null,
        p_search: search.trim() || null,
        p_sort_by: sortBy,
        p_sort_dir: sortDir,
      });

      if (error) throw error;
      if (data && typeof data === "object") {
        if (data.settings) setSettings({ ...DEFAULT_SETTINGS, ...data.settings });
        if (Array.isArray(data.competencias)) setCompetencias(data.competencias);
        if (data.kpis) setKpis({ ...DEFAULT_KPIS, ...data.kpis });
        if (Array.isArray(data.rows)) setRows(data.rows);
      }
    } catch (err: any) {
      toast.error(err?.message || "Erro ao carregar Fechamento & Repasses.");
    } finally {
      setLoading(false);
    }
  }, [competencia, categoria, tipoRepasse, statusFilter, search, sortBy, sortDir]);

  useEffect(() => {
    void loadClosing();
  }, [loadClosing]);

  const handleSort = (column: PayoutSortBy) => {
    if (sortBy === column) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(column);
      setSortDir(column === "consolidated_amount" || column === "services_count" ? "desc" : "asc");
    }
  };

  const renderSortIcon = (column: PayoutSortBy) => {
    if (sortBy !== column) {
      return <ArrowUpDown className="w-3.5 h-3.5 text-zinc-500" />;
    }
    return sortDir === "asc" ? (
      <ArrowUp className="w-3.5 h-3.5 text-[#00E676]" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-[#00E676]" />
    );
  };

  const handleCopyText = async (value: string, label: string) => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(value);
      }
      toast.success(`${label} copiado: ${value}`);
    } catch {
      toast.error(`Não foi possível copiar ${label}.`);
    }
  };

  const openConfirmModal = (row: PayoutClosingRow) => {
    setConfirmRow(row);
    setE2eInput(row.e2e_comprovante || "");
    setNotesInput("");
    setShowHoldBoxInConfirm(false);
    setHoldReason("");
  };

  const handleConfirmPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmRow) return;

    setConfirming(true);
    try {
      const { error } = await (supabase as any).rpc("admin_confirm_payout_group", {
        p_entry_ids: confirmRow.entry_ids,
        p_e2e_comprovante: e2eInput.trim() || null,
        p_notes: notesInput.trim() || null,
      });
      if (error) throw error;

      toast.success(
        `Repasse de ${formatBrl(confirmRow.consolidated_amount)} confirmado para ${confirmRow.beneficiary_label}!`,
      );
      setConfirmRow(null);
      await loadClosing();
    } catch (err: any) {
      toast.error(err?.message || "Erro ao confirmar repasse.");
    } finally {
      setConfirming(false);
    }
  };

  const handleComplianceHold = async (
    targetRow: PayoutClosingRow,
    hold: boolean,
    reason: string,
    closeAfter: "confirm" | "dossier",
  ) => {
    if (hold && reason.trim().length < 5) {
      toast.error("Informe o motivo da retenção (mínimo 5 caracteres).");
      return;
    }

    if (closeAfter === "confirm") setHolding(true);
    else setDossierActionBusy(true);

    try {
      const { error } = await (supabase as any).rpc("admin_set_payout_group_compliance_hold", {
        p_entry_ids: targetRow.entry_ids,
        p_hold: hold,
        p_reason: reason.trim() || (hold ? "" : "Liberado após revisão financeira"),
      });
      if (error) throw error;

      toast.success(
        hold
          ? `Repasse de ${targetRow.beneficiary_label} retido para Compliance.`
          : `Retenção de Compliance liberada para ${targetRow.beneficiary_label}.`,
      );
      if (closeAfter === "confirm") setConfirmRow(null);
      else setDossierRow(null);
      await loadClosing();
    } catch (err: any) {
      toast.error(err?.message || "Erro ao atualizar retenção de compliance.");
    } finally {
      if (closeAfter === "confirm") setHolding(false);
      else setDossierActionBusy(false);
    }
  };

  const openDossierModal = async (row: PayoutClosingRow) => {
    setDossierRow(row);
    setDossierItems([]);
    setDossierHoldReason("");
    setDossierLoading(true);
    try {
      const { data, error } = await (supabase as any).rpc("admin_get_payout_group_details", {
        p_entry_ids: row.entry_ids,
      });
      if (error) throw error;
      setDossierItems(Array.isArray(data) ? data : []);
    } catch (err: any) {
      toast.error(err?.message || "Erro ao carregar dossiê dos serviços.");
    } finally {
      setDossierLoading(false);
    }
  };

  const openSettingsModal = () => {
    setDraftMinPayout(String(settings.min_payout_amount ?? 0));
    setDraftCardFee(String(settings.credit_card_fee_percent ?? 4.99));
    setDraftCaixinhasDay(String(settings.caixinhas_payout_day ?? 10));
    setDraftThirdPartyDay(String(settings.third_party_payout_day ?? 15));
    setSettingsOpen(true);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const minVal = Number(draftMinPayout.replace(",", "."));
    const feeVal = Number(draftCardFee.replace(",", "."));
    const day10 = parseInt(draftCaixinhasDay, 10);
    const day15 = parseInt(draftThirdPartyDay, 10);

    if (!Number.isFinite(minVal) || minVal < 0) {
      toast.error("Informe um piso mínimo válido (0 ou maior).");
      return;
    }
    if (!Number.isFinite(feeVal) || feeVal < 0 || feeVal > 20) {
      toast.error("Taxa de cartão deve estar entre 0% e 20%.");
      return;
    }
    if (!Number.isInteger(day10) || day10 < 1 || day10 > 28 || !Number.isInteger(day15) || day15 < 1 || day15 > 28) {
      toast.error("Os dias úteis de repasse devem estar entre 1 e 28.");
      return;
    }

    setSavingSettings(true);
    try {
      const { error } = await (supabase as any).rpc("admin_update_financial_settings", {
        p_min_payout_amount: minVal,
        p_credit_card_fee_percent: feeVal,
        p_caixinhas_payout_day: day10,
        p_third_party_payout_day: day15,
      });
      if (error) throw error;

      toast.success("Parâmetros financeiros atualizados e registrados em Compliance!");
      setSettingsOpen(false);
      await loadClosing();
    } catch (err: any) {
      toast.error(err?.message || "Erro ao salvar parâmetros financeiros.");
    } finally {
      setSavingSettings(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      "Competencia",
      "Nome Usuario",
      "Documento",
      "Valor Consolidado (BRL)",
      "Qtd Servicos",
      "Data Prevista",
      "Categoria",
      "Tipo de Repasse",
      "Chave Pix / Caixinha",
      "Status",
      "Repasse Feito",
      "Pago Em",
      "Comprovante E2E",
    ];
    const lines = rows.map((r) =>
      [
        r.competencia,
        r.beneficiary_label,
        r.beneficiary_doc || "",
        Number(r.consolidated_amount || 0).toFixed(2),
        r.services_count,
        formatDateBr(r.expected_payout_date),
        r.categoria,
        r.tipo_repasse,
        r.chave_pix || "",
        r.status_consolidado,
        r.is_paid ? "SIM" : "NAO",
        r.paid_at ? formatDateTimeBr(r.paid_at) : "",
        r.e2e_comprovante || "",
      ]
        .map(escapeCsvCell)
        .join(";"),
    );

    const csv = "\uFEFF" + [headers.join(";"), ...lines].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ubt-fechamento-repasses-${competencia || "todos"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("CSV de Fechamento & Repasses exportado!");
  };

  return (
    <div
      data-testid="admin-fechamento-repasses-page"
      className="min-h-screen bg-[#09090B] text-zinc-100 p-4 sm:p-6 lg:p-8 space-y-6"
    >
      {/* Cabeçalho */}
      <header className="rounded-3xl bg-[#121215] border border-zinc-800 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-xl">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#00E676]/10 border border-[#00E676]/30 text-[#00E676] text-[11px] font-mono uppercase tracking-wider font-bold">
            <Landmark className="w-3.5 h-3.5" />
            <span>Financeiro UBT · Modelo Assistido</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white tracking-tight m-0">
            Fechamento &amp; Repasses Mensais
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400 m-0">
            Consolidação do livro-razão (7,5% UBT + 5×0,5%): Caixinhas no dia{" "}
            <strong className="text-zinc-200">{settings.caixinhas_payout_day} útil</strong> · Pix, Associações e restos no dia{" "}
            <strong className="text-zinc-200">{settings.third_party_payout_day} útil</strong> · Piso atual:{" "}
            <strong className="text-[#00E676]">{formatBrl(settings.min_payout_amount)}</strong> · Taxa cartão:{" "}
            <strong className="text-zinc-200">{Number(settings.credit_card_fee_percent).toFixed(2)}%</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Competência"
            value={competencia}
            onChange={(e) => setCompetencia(e.target.value)}
            className="h-10 px-3.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs font-mono text-zinc-100 outline-none focus:border-[#00E676]"
          >
            <option value="">Todas as competências</option>
            {competencias.map((c) => (
              <option key={c} value={c}>
                Competência {c}
              </option>
            ))}
          </select>

          <Link
            to="/admin/compliance/logs-financeiros"
            className="h-10 px-3.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-semibold inline-flex items-center gap-1.5 no-underline transition-colors"
          >
            <ShieldCheck className="w-4 h-4 text-[#00E676]" />
            <span>Logs de Compliance</span>
          </Link>

          <button
            type="button"
            onClick={openSettingsModal}
            className="h-10 px-3.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-100 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Settings className="w-4 h-4 text-[#00E676]" />
            <span>Configurar Piso &amp; Taxas</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={rows.length === 0}
            className="h-10 px-4 rounded-xl bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-extrabold text-xs uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer border-0 transition-colors disabled:opacity-40"
          >
            <Download className="w-4 h-4" />
            <span>Exportar CSV</span>
          </button>
        </div>
      </header>

      {/* 4 Cards KPI */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Dia {settings.caixinhas_payout_day} · Caixinhas Prêmios</span>
            <Calendar className="w-4 h-4 text-[#00E676]" />
          </div>
          <p className="font-display text-2xl font-extrabold text-[#00E676] m-0">
            {formatBrl(kpis.total_caixinhas_dia10)}
          </p>
          <p className="text-[11px] text-zinc-500 m-0">Prêmio-Trabalhador + Prêmio-Consumidor</p>
        </div>

        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Dia {settings.third_party_payout_day} · Pix &amp; Caixinhas Restos</span>
            <Landmark className="w-4 h-4 text-sky-400" />
          </div>
          <p className="font-display text-2xl font-extrabold text-sky-300 m-0">
            {formatBrl(kpis.total_pix_e_restos_dia15)}
          </p>
          <p className="text-[11px] text-zinc-500 m-0">Padrinhos, Associações, Desapadrinhados e Sem Assoc.</p>
        </div>

        <div className="rounded-2xl bg-[#121215] border border-amber-500/30 p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-amber-300">
            <span>Aguardando Auditoria / Contingenciado</span>
            <ShieldAlert className="w-4 h-4 text-amber-400" />
          </div>
          <p className="font-display text-2xl font-extrabold text-amber-300 m-0">
            {formatBrl(Number(kpis.total_aguardando_auditoria || 0) + Number(kpis.total_contingenciado || 0))}
          </p>
          <p className="text-[11px] text-zinc-400 m-0">
            Auditoria: {formatBrl(kpis.total_aguardando_auditoria)} · Conting.: {formatBrl(kpis.total_contingenciado)}
          </p>
        </div>

        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Já Repassado</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          </div>
          <p className="font-display text-2xl font-extrabold text-white m-0">
            {formatBrl(kpis.total_pago)}
          </p>
          <p className="text-[11px] text-zinc-500 m-0">
            {kpis.rows_count} linha(s) exibida(s) na tabela atual
          </p>
        </div>
      </section>

      {/* Barra de Filtros e Ordenação */}
      <section className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-zinc-400 font-bold">
            <Filter className="w-3.5 h-3.5 text-[#00E676]" />
            <span>Filtros &amp; Ordenação (ORDER BY)</span>
          </div>
          <button
            type="button"
            onClick={() => void loadClosing()}
            className="text-xs text-zinc-400 hover:text-white inline-flex items-center gap-1.5 bg-transparent border-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Atualizar</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar nome, associação ou Pix..."
              aria-label="Buscar beneficiário ou chave Pix"
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-white placeholder-zinc-500 outline-none"
            />
          </div>

          <select
            aria-label="Filtrar por Categoria"
            value={categoria}
            onChange={(e) => setCategoria(e.target.value)}
            className="h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-zinc-100 outline-none"
          >
            {CATEGORY_OPTIONS.map((opt) => (
              <option key={opt.value || "all"} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por Tipo de Repasse"
            value={tipoRepasse}
            onChange={(e) => setTipoRepasse(e.target.value)}
            className="h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-zinc-100 outline-none"
          >
            <option value="">Todos os Tipos (PIX / Caixinhas)</option>
            <option value="pix">pix (Transferência Pix)</option>
            <option value="caixinhas">caixinhas (Caixinhas MP)</option>
          </select>

          <select
            aria-label="Filtrar por Status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-zinc-100 outline-none"
          >
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt.value || "all"} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <div className="flex gap-1.5">
            <select
              aria-label="Ordenar por"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as PayoutSortBy)}
              className="flex-1 h-10 px-2.5 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-zinc-100 outline-none"
            >
              <option value="expected_payout_date">Ordenar: Data Prevista</option>
              <option value="consolidated_amount">Ordenar: Valor Consolidado</option>
              <option value="beneficiary_label">Ordenar: Nome Usuário</option>
              <option value="services_count">Ordenar: Qtd. Serviços</option>
              <option value="categoria">Ordenar: Categoria</option>
              <option value="tipo_repasse">Ordenar: Tipo de Repasse</option>
              <option value="is_paid">Ordenar: Repasse Feito</option>
            </select>
            <button
              type="button"
              onClick={() => setSortDir((prev) => (prev === "asc" ? "desc" : "asc"))}
              title={sortDir === "asc" ? "Ordem crescente" : "Ordem decrescente"}
              className="h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 hover:border-[#00E676] text-zinc-200 text-xs font-mono cursor-pointer"
            >
              {sortDir.toUpperCase()}
            </button>
          </div>
        </div>
      </section>

      {/* Tabela com as 8 colunas obrigatórias */}
      <section className="rounded-3xl bg-[#121215] border border-zinc-800 overflow-hidden shadow-xl">
        <div className="overflow-x-auto no-scrollbar">
          <table className="w-full text-left border-collapse min-w-[1060px]">
            <thead>
              <tr className="border-b border-zinc-800 bg-[#09090B]/90 text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                <th className="py-3.5 px-4">
                  <button
                    type="button"
                    onClick={() => handleSort("beneficiary_label")}
                    className="inline-flex items-center gap-1.5 bg-transparent border-0 text-inherit font-mono uppercase cursor-pointer p-0 hover:text-white"
                  >
                    <span>Nome Usuário</span>
                    {renderSortIcon("beneficiary_label")}
                  </button>
                </th>
                <th className="py-3.5 px-4">
                  <button
                    type="button"
                    onClick={() => handleSort("consolidated_amount")}
                    className="inline-flex items-center gap-1.5 bg-transparent border-0 text-inherit font-mono uppercase cursor-pointer p-0 hover:text-white"
                  >
                    <span>Valor Consolidado</span>
                    {renderSortIcon("consolidated_amount")}
                  </button>
                </th>
                <th className="py-3.5 px-4">
                  <button
                    type="button"
                    onClick={() => handleSort("services_count")}
                    className="inline-flex items-center gap-1.5 bg-transparent border-0 text-inherit font-mono uppercase cursor-pointer p-0 hover:text-white"
                  >
                    <span>Qtd. Serviços</span>
                    {renderSortIcon("services_count")}
                  </button>
                </th>
                <th className="py-3.5 px-4">
                  <button
                    type="button"
                    onClick={() => handleSort("expected_payout_date")}
                    className="inline-flex items-center gap-1.5 bg-transparent border-0 text-inherit font-mono uppercase cursor-pointer p-0 hover:text-white"
                  >
                    <span>Data Prevista</span>
                    {renderSortIcon("expected_payout_date")}
                  </button>
                </th>
                <th className="py-3.5 px-4">
                  <button
                    type="button"
                    onClick={() => handleSort("categoria")}
                    className="inline-flex items-center gap-1.5 bg-transparent border-0 text-inherit font-mono uppercase cursor-pointer p-0 hover:text-white"
                  >
                    <span>Categoria</span>
                    {renderSortIcon("categoria")}
                  </button>
                </th>
                <th className="py-3.5 px-4">
                  <button
                    type="button"
                    onClick={() => handleSort("tipo_repasse")}
                    className="inline-flex items-center gap-1.5 bg-transparent border-0 text-inherit font-mono uppercase cursor-pointer p-0 hover:text-white"
                  >
                    <span>Tipo de Repasse</span>
                    {renderSortIcon("tipo_repasse")}
                  </button>
                </th>
                <th className="py-3.5 px-4">Chave-Pix</th>
                <th className="py-3.5 px-4 text-center">
                  <button
                    type="button"
                    onClick={() => handleSort("is_paid")}
                    className="inline-flex items-center gap-1.5 bg-transparent border-0 text-inherit font-mono uppercase cursor-pointer p-0 hover:text-white"
                  >
                    <span>Repasse Feito</span>
                    {renderSortIcon("is_paid")}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/80 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-zinc-400">
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-[#00E676]" />
                      Carregando fechamento financeiro...
                    </span>
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-zinc-400">
                    Nenhum lançamento encontrado para os filtros selecionados.
                  </td>
                </tr>
              ) : (
                rows.map((row) => {
                  const isDia10 =
                    row.categoria === "premio-trabalhador" || row.categoria === "premio-consumidor";
                  const canConfirm =
                    !row.is_paid &&
                    (row.status_consolidado === "pendente" ||
                      row.status_consolidado === "aguardando_auditoria");

                  return (
                    <tr
                      key={row.group_key}
                      data-testid={`payout-row-${row.group_key}`}
                      className="hover:bg-zinc-900/50 transition-colors"
                    >
                      {/* 1. Nome Usuário */}
                      <td className="py-3.5 px-4 align-top">
                        <div className="space-y-1">
                          <div className="font-semibold text-zinc-100 leading-snug">
                            {row.beneficiary_label}
                          </div>
                          {row.beneficiary_doc && (
                            <div className="text-[10px] font-mono text-zinc-500">
                              Doc: {row.beneficiary_doc}
                            </div>
                          )}
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {row.status_consolidado === "aguardando_auditoria" && (
                              <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[10px] font-bold">
                                Auditoria Obrigatória
                              </span>
                            )}
                            {row.status_consolidado === "contingenciado" && (
                              <span className="px-2 py-0.5 rounded-full bg-orange-500/15 border border-orange-500/35 text-orange-300 text-[10px] font-bold">
                                Contingenciado
                              </span>
                            )}
                            {row.status_consolidado === "retido_compliance" && (
                              <span className="px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/35 text-rose-300 text-[10px] font-bold">
                                Retido Compliance
                              </span>
                            )}
                            {row.below_min_payout && !row.is_paid && (
                              <span className="px-2 py-0.5 rounded-full bg-zinc-800 border border-zinc-700 text-zinc-300 text-[10px] font-bold">
                                Abaixo do piso
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* 2. Valor Consolidado */}
                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-bold text-sm text-[#00E676]">
                            {formatBrl(row.consolidated_amount)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              void handleCopyText(
                                Number(row.consolidated_amount).toFixed(2).replace(".", ","),
                                "Valor",
                              )
                            }
                            title="Copiar valor exato"
                            aria-label={`Copiar valor de ${row.beneficiary_label}`}
                            className="p-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                        </div>
                      </td>

                      {/* 3. Qtd. Serviços */}
                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => void openDossierModal(row)}
                          className="px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <FileSearch className="w-3.5 h-3.5 text-[#00E676]" />
                          <span>
                            {row.services_count} {row.services_count === 1 ? "serviço" : "serviços"}
                          </span>
                        </button>
                      </td>

                      {/* 4. Data Prevista */}
                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <div className="flex flex-col gap-1">
                          <span className="font-mono text-zinc-200 font-semibold">
                            {formatDateBr(row.expected_payout_date)}
                          </span>
                          <span
                            className={`w-fit px-2 py-0.5 rounded-md text-[10px] font-mono font-bold ${
                              isDia10
                                ? "bg-emerald-500/15 text-[#00E676] border border-emerald-500/30"
                                : "bg-sky-500/15 text-sky-300 border border-sky-500/30"
                            }`}
                          >
                            {isDia10 ? `Dia ${settings.caixinhas_payout_day}` : `Dia ${settings.third_party_payout_day}`}
                          </span>
                        </div>
                      </td>

                      {/* 5. Categoria */}
                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <div className="flex flex-col gap-0.5">
                          <span className="font-semibold text-zinc-200">
                            {CATEGORY_LABELS[row.categoria] || row.categoria}
                          </span>
                          <span className="text-[10px] font-mono text-zinc-500">
                            {row.categoria}
                          </span>
                        </div>
                      </td>

                      {/* 6. Tipo de Repasse */}
                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-mono font-bold uppercase ${
                            row.tipo_repasse === "pix"
                              ? "bg-[#00E676]/15 text-[#00E676] border border-[#00E676]/30"
                              : "bg-violet-500/15 text-violet-300 border border-violet-500/30"
                          }`}
                        >
                          {row.tipo_repasse === "pix" ? "PIX" : "Caixinhas"}
                        </span>
                      </td>

                      {/* 7. Chave-Pix */}
                      <td className="py-3.5 px-4 align-top">
                        {row.tipo_repasse === "caixinhas" ? (
                          <div className="text-xs text-violet-200 font-medium">
                            {row.chave_pix || row.beneficiary_label}
                            <div className="text-[10px] font-mono text-zinc-500">
                              Caixinha interna Mercado Pago
                            </div>
                          </div>
                        ) : row.chave_pix ? (
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs text-zinc-200 break-all max-w-[190px]">
                              {row.chave_pix}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleCopyText(row.chave_pix!, "Chave Pix")}
                              aria-label={`Copiar Chave Pix de ${row.beneficiary_label}`}
                              className="px-2.5 py-1 rounded-lg bg-[#00E676]/15 hover:bg-[#00E676]/25 border border-[#00E676]/35 text-[#00E676] text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                            >
                              <Copy className="w-3 h-3" />
                              <span>Copiar</span>
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-amber-400 font-medium">
                            Sem chave cadastrada
                          </span>
                        )}
                      </td>

                      {/* 8. Checkbox de Repasse Feito */}
                      <td className="py-3.5 px-4 align-top text-center">
                        <div className="inline-flex flex-col items-center gap-1">
                          <input
                            type="checkbox"
                            checked={row.is_paid}
                            disabled={!canConfirm}
                            aria-label={`Confirmar repasse feito para ${row.beneficiary_label}`}
                            title={
                              row.is_paid
                                ? `Pago em ${formatDateTimeBr(row.paid_at)}${row.e2e_comprovante ? ` · E2E: ${row.e2e_comprovante}` : ""}`
                                : !canConfirm
                                  ? `Indisponível enquanto status = ${row.status_consolidado}`
                                  : "Marcar repasse feito (abre conferência assistida)"
                            }
                            onChange={() => {
                              if (canConfirm) openConfirmModal(row);
                            }}
                            className="w-5 h-5 accent-[#00E676] cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                          />
                          {row.is_paid ? (
                            <span className="text-[10px] font-mono text-[#00E676]">
                              {formatDateBr(row.paid_at)}
                            </span>
                          ) : !canConfirm ? (
                            <span className="text-[10px] text-zinc-500">Bloqueado</span>
                          ) : (
                            <span className="text-[10px] text-zinc-400">Confirmar</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Modal de Confirmação Assistida */}
      {confirmRow && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="assisted-payout-confirm-modal"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden rounded-3xl bg-[#121215] border border-zinc-800 p-6 shadow-2xl space-y-5 overflow-y-auto no-scrollbar">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-mono uppercase tracking-widest text-[#00E676] font-bold m-0">
                  Confirmação Assistida de Repasse
                </p>
                <h2 className="font-display text-lg font-extrabold text-white m-0 mt-1">
                  {confirmRow.beneficiary_label}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setConfirmRow(null)}
                aria-label="Fechar modal de confirmação"
                className="w-9 h-9 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {confirmRow.status_consolidado === "aguardando_auditoria" && (
              <div className="rounded-2xl bg-amber-500/10 border border-amber-500/35 p-3.5 flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <p className="text-xs text-amber-100 m-0 leading-relaxed">
                    <strong>Auditoria Obrigatória:</strong> este saldo estava contingenciado e foi liberado após cadastro recente de Chave Pix. Confira a titularidade e os serviços de origem antes de pagar.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const target = confirmRow;
                    setConfirmRow(null);
                    void openDossierModal(target);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-200 text-[11px] font-bold shrink-0 cursor-pointer"
                >
                  Ver Dossiê
                </button>
              </div>
            )}

            <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Valor consolidado ({confirmRow.services_count} serviço(s))</span>
                <div className="flex items-center gap-2">
                  <strong className="font-mono text-base text-[#00E676]">
                    {formatBrl(confirmRow.consolidated_amount)}
                  </strong>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyText(
                        Number(confirmRow.consolidated_amount).toFixed(2).replace(".", ","),
                        "Valor",
                      )
                    }
                    className="px-2 py-1 rounded-md bg-zinc-900 border border-zinc-700 text-zinc-200 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                    Copiar Valor
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Categoria / Tipo</span>
                <span className="font-mono text-zinc-200">
                  {confirmRow.categoria} · {confirmRow.tipo_repasse.toUpperCase()}
                </span>
              </div>

              {confirmRow.beneficiary_doc && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-400">CPF / CNPJ Titular</span>
                  <span className="font-mono text-zinc-200">{confirmRow.beneficiary_doc}</span>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-1 border-t border-zinc-800">
                <span className="text-zinc-400">
                  {confirmRow.tipo_repasse === "caixinhas" ? "Destino Caixinha MP" : "Chave Pix"}
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-zinc-100 break-all">
                    {confirmRow.chave_pix || "Não informada"}
                  </span>
                  {confirmRow.chave_pix && (
                    <button
                      type="button"
                      onClick={() => void handleCopyText(confirmRow.chave_pix!, "Chave Pix")}
                      className="px-2 py-1 rounded-md bg-[#00E676]/15 border border-[#00E676]/35 text-[#00E676] text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <Copy className="w-3 h-3" />
                      Copiar Chave Pix
                    </button>
                  )}
                </div>
              </div>
            </div>

            <form onSubmit={handleConfirmPayout} className="space-y-3.5">
              <div className="space-y-1.5">
                <label
                  htmlFor="payout-e2e-input"
                  className="block text-[11px] font-mono uppercase tracking-wider text-zinc-400 font-bold"
                >
                  ID da Transação / Comprovante E2E do Pix
                </label>
                <input
                  id="payout-e2e-input"
                  type="text"
                  value={e2eInput}
                  onChange={(e) => setE2eInput(e.target.value)}
                  placeholder="Ex.: E10573521202612151234ABC00001"
                  className="w-full rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] px-3.5 py-2.5 text-xs font-mono text-white placeholder-zinc-500 outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="payout-notes-input"
                  className="block text-[11px] font-mono uppercase tracking-wider text-zinc-400 font-bold"
                >
                  Observação (opcional)
                </label>
                <input
                  id="payout-notes-input"
                  type="text"
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  placeholder="Ex.: Conferido CPF titular no app do banco"
                  className="w-full rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] px-3.5 py-2.5 text-xs text-white placeholder-zinc-500 outline-none"
                />
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                <button
                  type="submit"
                  disabled={confirming || holding}
                  className="flex-1 py-3 px-4 rounded-xl bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-extrabold text-xs uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer border-0 disabled:opacity-50"
                >
                  {confirming ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ClipboardCheck className="w-4 h-4" />
                  )}
                  <span>Confirmar Repasse Feito</span>
                </button>
                <button
                  type="button"
                  disabled={confirming || holding}
                  onClick={() => setShowHoldBoxInConfirm((prev) => !prev)}
                  className="py-3 px-4 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-300 font-display font-bold text-xs uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Reter para Compliance</span>
                </button>
              </div>
            </form>

            {showHoldBoxInConfirm && (
              <div className="rounded-2xl bg-rose-950/20 border border-rose-500/30 p-3.5 space-y-2.5">
                <label className="block text-[11px] font-mono uppercase text-rose-300 font-bold">
                  Motivo da Retenção (mínimo 5 caracteres)
                </label>
                <input
                  type="text"
                  value={holdReason}
                  onChange={(e) => setHoldReason(e.target.value)}
                  placeholder="Ex.: Divergência de titularidade da Chave Pix"
                  className="w-full rounded-xl bg-[#09090B] border border-rose-500/40 px-3 py-2 text-xs text-white outline-none"
                />
                <button
                  type="button"
                  disabled={holding}
                  onClick={() => void handleComplianceHold(confirmRow, true, holdReason, "confirm")}
                  className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs uppercase tracking-wider cursor-pointer border-0 disabled:opacity-50"
                >
                  {holding ? "Aplicando retenção..." : "Confirmar Retenção de Compliance"}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal Dossiê de Auditoria */}
      {dossierRow && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="payout-dossier-modal"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-3xl max-h-[90dvh] flex flex-col overflow-hidden rounded-3xl bg-[#121215] border border-zinc-800 p-6 shadow-2xl space-y-4 overflow-y-auto no-scrollbar">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-mono uppercase tracking-widest text-[#00E676] font-bold m-0">
                  Dossiê de Auditoria · Composição do Repasse
                </p>
                <h2 className="font-display text-lg font-extrabold text-white m-0 mt-1">
                  {dossierRow.beneficiary_label} · {formatBrl(dossierRow.consolidated_amount)}
                </h2>
                <p className="text-xs text-zinc-400 m-0 mt-0.5">
                  Competência {dossierRow.competencia} · {dossierRow.services_count} lançamento(s) · Status:{" "}
                  <strong className="text-zinc-200">{dossierRow.status_consolidado}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDossierRow(null)}
                aria-label="Fechar dossiê"
                className="w-9 h-9 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {dossierLoading ? (
              <div className="py-10 text-center text-xs text-zinc-400">
                <Loader2 className="w-4 h-4 animate-spin inline mr-2 text-[#00E676]" />
                Carregando serviços de origem...
              </div>
            ) : dossierItems.length === 0 ? (
              <div className="py-8 text-center text-xs text-zinc-400">
                Nenhum detalhe de serviço retornado.
              </div>
            ) : (
              <div className="overflow-x-auto no-scrollbar rounded-2xl border border-zinc-800">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#09090B] border-b border-zinc-800 text-[10px] font-mono uppercase text-zinc-400">
                      <th className="py-2.5 px-3">Data</th>
                      <th className="py-2.5 px-3">Vertical</th>
                      <th className="py-2.5 px-3">Método</th>
                      <th className="py-2.5 px-3">Valor Base</th>
                      <th className="py-2.5 px-3">%</th>
                      <th className="py-2.5 px-3">Fatia</th>
                      <th className="py-2.5 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800">
                    {dossierItems.map((item) => (
                      <tr key={item.id} className="hover:bg-zinc-900/40">
                        <td className="py-2.5 px-3 font-mono text-zinc-300">
                          {formatDateTimeBr(item.created_at)}
                        </td>
                        <td className="py-2.5 px-3 text-zinc-200 capitalize">{item.vertical}</td>
                        <td className="py-2.5 px-3 font-mono text-zinc-300 uppercase">
                          {item.payment_method}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-zinc-200">
                          {formatBrl(item.base_amount)}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-zinc-400">
                          {Number(item.percent_applied).toFixed(2)}%
                        </td>
                        <td className="py-2.5 px-3 font-mono font-bold text-[#00E676]">
                          {formatBrl(item.amount)}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-zinc-300">
                          {item.status_entry}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {!dossierRow.is_paid && (
              <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-4 flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center">
                <input
                  type="text"
                  value={dossierHoldReason}
                  onChange={(e) => setDossierHoldReason(e.target.value)}
                  placeholder={
                    dossierRow.status_consolidado === "retido_compliance"
                      ? "Observação para desbloqueio (opcional)"
                      : "Motivo para reter em Compliance (mín. 5 caracteres)"
                  }
                  className="flex-1 rounded-xl bg-[#121215] border border-zinc-800 px-3 py-2 text-xs text-white outline-none"
                />
                {dossierRow.status_consolidado === "retido_compliance" ? (
                  <button
                    type="button"
                    disabled={dossierActionBusy}
                    onClick={() =>
                      void handleComplianceHold(dossierRow, false, dossierHoldReason, "dossier")
                    }
                    className="px-4 py-2.5 rounded-xl bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-extrabold text-xs uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer border-0"
                  >
                    <Unlock className="w-3.5 h-3.5" />
                    <span>Desbloquear Retenção</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={dossierActionBusy}
                    onClick={() =>
                      void handleComplianceHold(dossierRow, true, dossierHoldReason, "dossier")
                    }
                    className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-display font-bold text-xs uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer border-0"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>Reter para Compliance</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal Configurar Piso & Taxas */}
      {settingsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="financial-settings-modal"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden rounded-3xl bg-[#121215] border border-zinc-800 p-6 shadow-2xl space-y-5 overflow-y-auto no-scrollbar">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-mono uppercase tracking-widest text-[#00E676] font-bold m-0">
                  Parâmetros Financeiros UBT
                </p>
                <h2 className="font-display text-lg font-extrabold text-white m-0 mt-1">
                  Configurar Piso &amp; Taxas
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label="Fechar configurações financeiras"
                className="w-9 h-9 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveSettings} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="setting-min-payout"
                  className="block text-[11px] font-mono uppercase tracking-wider text-zinc-400 font-bold"
                >
                  Piso Mínimo de Repasse (R$) — 0 = sem piso
                </label>
                <input
                  id="setting-min-payout"
                  type="number"
                  step="0.01"
                  min="0"
                  value={draftMinPayout}
                  onChange={(e) => setDraftMinPayout(e.target.value)}
                  className="w-full rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] px-3.5 py-2.5 text-sm font-mono text-white outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="setting-card-fee"
                  className="block text-[11px] font-mono uppercase tracking-wider text-zinc-400 font-bold"
                >
                  Taxa de Cartão de Crédito (%) — Gross-up Lei 13.455/2017
                </label>
                <input
                  id="setting-card-fee"
                  type="number"
                  step="0.01"
                  min="0"
                  max="20"
                  value={draftCardFee}
                  onChange={(e) => setDraftCardFee(e.target.value)}
                  className="w-full rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] px-3.5 py-2.5 text-sm font-mono text-white outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="setting-caixinhas-day"
                    className="block text-[11px] font-mono uppercase tracking-wider text-zinc-400 font-bold"
                  >
                    Dia Útil Caixinhas
                  </label>
                  <input
                    id="setting-caixinhas-day"
                    type="number"
                    min="1"
                    max="28"
                    value={draftCaixinhasDay}
                    onChange={(e) => setDraftCaixinhasDay(e.target.value)}
                    className="w-full rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] px-3.5 py-2.5 text-sm font-mono text-white outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor="setting-third-party-day"
                    className="block text-[11px] font-mono uppercase tracking-wider text-zinc-400 font-bold"
                  >
                    Dia Útil Terceiros
                  </label>
                  <input
                    id="setting-third-party-day"
                    type="number"
                    min="1"
                    max="28"
                    value={draftThirdPartyDay}
                    onChange={(e) => setDraftThirdPartyDay(e.target.value)}
                    className="w-full rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] px-3.5 py-2.5 text-sm font-mono text-white outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  className="px-4 py-3 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-300 text-xs font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="flex-1 py-3 px-4 rounded-xl bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-extrabold text-xs uppercase tracking-wider cursor-pointer border-0 disabled:opacity-50"
                >
                  {savingSettings ? "Salvando..." : "Salvar Parâmetros"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
