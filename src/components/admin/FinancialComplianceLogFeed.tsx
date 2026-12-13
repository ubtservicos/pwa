import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  Clock,
  Download,
  Filter,
  Loader2,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  User,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useTableSort } from "@/hooks/useTableSort";

export interface FinancialComplianceLogItem {
  id: string;
  actor_user_id: string | null;
  actor_email: string | null;
  actor_role: string | null;
  event_type: string;
  friendly_message: string;
  entity_type: string | null;
  entity_id: string | null;
  competencia: string | null;
  amount: number | null;
  metadata: Record<string, any> | null;
  created_at: string;
}

const EVENT_META: Record<
  string,
  { label: string; badgeClass: string; Icon: any }
> = {
  payout_confirmed: {
    label: "Repasse Confirmado",
    badgeClass: "bg-[#00E676]/15 text-[#00E676] border-[#00E676]/35",
    Icon: CheckCircle2,
  },
  contingency_released: {
    label: "Contingência Liberada",
    badgeClass: "bg-sky-500/15 text-sky-300 border-sky-500/35",
    Icon: ShieldCheck,
  },
  audit_blocked: {
    label: "Bloqueio de Auditoria",
    badgeClass: "bg-rose-500/15 text-rose-300 border-rose-500/35",
    Icon: ShieldAlert,
  },
  audit_approved: {
    label: "Retenção Liberada",
    badgeClass: "bg-emerald-500/15 text-emerald-300 border-emerald-500/35",
    Icon: ShieldCheck,
  },
  settings_updated: {
    label: "Alteração de Parâmetros",
    badgeClass: "bg-amber-500/15 text-amber-300 border-amber-500/35",
    Icon: Settings,
  },
  chargeback_reversed: {
    label: "Estorno / Chargeback",
    badgeClass: "bg-orange-500/15 text-orange-300 border-orange-500/35",
    Icon: ShieldAlert,
  },
  ledger_generated: {
    label: "Ledger Gerado",
    badgeClass: "bg-zinc-800 text-zinc-300 border-zinc-700",
    Icon: Sparkles,
  },
  association_pix_updated: {
    label: "Chave Pix Associação",
    badgeClass: "bg-indigo-500/15 text-indigo-300 border-indigo-500/35",
    Icon: ShieldCheck,
  },
};

const EVENT_FILTER_OPTIONS = [
  { value: "", label: "Todos os Eventos" },
  { value: "payout_confirmed", label: "Repasse Confirmado" },
  { value: "contingency_released", label: "Contingência Liberada" },
  { value: "audit_blocked", label: "Bloqueio de Auditoria" },
  { value: "audit_approved", label: "Retenção Liberada" },
  { value: "settings_updated", label: "Alteração de Parâmetros" },
  { value: "chargeback_reversed", label: "Estorno / Chargeback" },
  { value: "ledger_generated", label: "Ledger Gerado" },
  { value: "association_pix_updated", label: "Chave Pix Associação" },
];

function formatDateTimeSp(iso: string): string {
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatBrl(value: number): string {
  return (
    "R$ " +
    Number(value || 0).toLocaleString("pt-BR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? "");
  if (s.includes(",") || s.includes('"') || s.includes("\n") || s.includes(";")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export interface FinancialComplianceLogFeedProps {
  limit?: number;
  className?: string;
}

export function FinancialComplianceLogFeed({
  limit = 100,
  className = "",
}: FinancialComplianceLogFeedProps) {
  const [loading, setLoading] = useState(true);
  const [logs, setLogs] = useState<FinancialComplianceLogItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [countsByEvent, setCountsByEvent] = useState<Record<string, number>>({});
  const [competencias, setCompetencias] = useState<string[]>([]);

  const [eventType, setEventType] = useState("");
  const [competencia, setCompetencia] = useState("");
  const [search, setSearch] = useState("");

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await (supabase as any).rpc(
        "admin_list_financial_compliance_logs",
        {
          p_event_type: eventType || null,
          p_competencia: competencia || null,
          p_search: search.trim() || null,
          p_limit: limit,
        },
      );
      if (error) throw error;
      if (data && typeof data === "object") {
        setTotalCount(Number(data.total_count || 0));
        setCountsByEvent(
          data.counts_by_event_type && typeof data.counts_by_event_type === "object"
            ? data.counts_by_event_type
            : {},
        );
        setCompetencias(Array.isArray(data.competencias) ? data.competencias : []);
        setLogs(Array.isArray(data.logs) ? data.logs : []);
      }
    } catch (err: any) {
      toast.error(err?.message || "Erro ao carregar trilha financeira de compliance.");
    } finally {
      setLoading(false);
    }
  }, [eventType, competencia, search, limit]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const complianceSortExtractors = useMemo(
    () => ({
      created_at: (l: FinancialComplianceLogItem) => new Date(l.created_at || 0).getTime(),
      event_type: (l: FinancialComplianceLogItem) => EVENT_META[l.event_type]?.label || l.event_type || "",
      actor: (l: FinancialComplianceLogItem) => l.actor_email || "",
      amount: (l: FinancialComplianceLogItem) => Number(l.amount ?? -1),
    }),
    [],
  );

  const {
    sortedRows: sortedLogs,
    sortConfig: complianceSort,
    toggleSort: toggleComplianceSort,
  } = useTableSort(logs, complianceSortExtractors, { key: "created_at", direction: "desc" });

  const handleExportCsv = () => {
    const headers = [
      "Data/Hora (SP)",
      "Tipo Evento",
      "Mensagem Amigavel",
      "Ator",
      "Competencia",
      "Valor (BRL)",
      "Entidade",
      "ID Entidade",
    ];
    const lines = logs.map((l) =>
      [
        formatDateTimeSp(l.created_at),
        EVENT_META[l.event_type]?.label || l.event_type,
        l.friendly_message,
        l.actor_email || "sistema",
        l.competencia || "",
        l.amount != null ? Number(l.amount).toFixed(2) : "",
        l.entity_type || "",
        l.entity_id || "",
      ]
        .map(escapeCsvCell)
        .join(";"),
    );

    const csv = "\uFEFF" + [headers.join(";"), ...lines].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ubt-compliance-logs-financeiros-${competencia || "todos"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("CSV de Logs Financeiros de Compliance exportado!");
  };

  return (
    <div
      data-testid="financial-compliance-log-feed"
      className={`space-y-4 ${className}`}
    >
      {/* Filtros & Exportação */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-zinc-400 font-bold">
            <Filter className="w-3.5 h-3.5 text-[#00E676]" />
            <span>Trilha Imutável de Compliance ({totalCount} registro(s))</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadLogs()}
              className="h-9 px-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Atualizar</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={logs.length === 0}
              className="h-9 px-3.5 rounded-xl bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-extrabold text-xs uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer border-0 disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exportar CSV</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <select
            aria-label="Filtrar por tipo de evento"
            value={eventType}
            onChange={(e) => setEventType(e.target.value)}
            className="h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-zinc-100 outline-none"
          >
            {EVENT_FILTER_OPTIONS.map((opt) => {
              const count = opt.value ? countsByEvent[opt.value] : undefined;
              return (
                <option key={opt.value || "all"} value={opt.value}>
                  {opt.label}
                  {count !== undefined ? ` (${count})` : ""}
                </option>
              );
            })}
          </select>

          <select
            aria-label="Filtrar por competência"
            value={competencia}
            onChange={(e) => setCompetencia(e.target.value)}
            className="h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-zinc-100 outline-none"
          >
            <option value="">Todas as competências</option>
            {competencias.map((c) => (
              <option key={c} value={c}>
                Competência {c}
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar mensagem, e-mail ou E2E..."
              aria-label="Buscar nos logs financeiros de compliance"
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-white placeholder-zinc-500 outline-none"
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-800/80">
          <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">
            Ordenar por:
          </span>
          {(
            [
              { key: "created_at", label: "Data/Hora", defaultDir: "desc" },
              { key: "event_type", label: "Evento", defaultDir: "asc" },
              { key: "actor", label: "Operador", defaultDir: "asc" },
              { key: "amount", label: "Valor", defaultDir: "desc" },
            ] as const
          ).map((col) => {
            const active = complianceSort.key === col.key;
            return (
              <button
                key={col.key}
                type="button"
                onClick={() => toggleComplianceSort(col.key, col.defaultDir)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                  active
                    ? "bg-[#00E676]/15 border-[#00E676]/50 text-[#00E676]"
                    : "bg-[#09090B] border-zinc-800 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <span>{col.label}</span>
                {!active ? (
                  <ArrowUpDown className="w-3 h-3 opacity-50" />
                ) : complianceSort.direction === "asc" ? (
                  <ArrowUp className="w-3 h-3" />
                ) : (
                  <ArrowDown className="w-3 h-3" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Feed em linguagem humana clara */}
      {loading ? (
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-10 text-center text-xs text-zinc-400">
          <Loader2 className="w-4 h-4 animate-spin inline mr-2 text-[#00E676]" />
          Carregando logs de compliance...
        </div>
      ) : sortedLogs.length === 0 ? (
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-10 text-center text-xs text-zinc-400">
          Nenhum evento financeiro de compliance encontrado para os filtros aplicados.
        </div>
      ) : (
        <div className="space-y-2.5">
          {sortedLogs.map((log) => {
            const meta = EVENT_META[log.event_type] || {
              label: log.event_type,
              badgeClass: "bg-zinc-800 text-zinc-300 border-zinc-700",
              Icon: ShieldCheck,
            };
            const EventIcon = meta.Icon;

            return (
              <article
                key={log.id}
                data-testid={`compliance-log-item-${log.id}`}
                className="rounded-2xl bg-[#121215] border border-zinc-800 hover:border-zinc-700 p-4 space-y-2 transition-colors"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${meta.badgeClass}`}
                    >
                      <EventIcon className="w-3 h-3" />
                      <span>{meta.label}</span>
                    </span>
                    {log.competencia && (
                      <span className="text-[11px] font-mono text-zinc-500">
                        Comp. {log.competencia}
                      </span>
                    )}
                    {log.amount != null && Number(log.amount) > 0 && (
                      <span className="text-xs font-mono font-bold text-[#00E676]">
                        {formatBrl(Number(log.amount))}
                      </span>
                    )}
                  </div>

                  <span className="inline-flex items-center gap-1 text-[11px] font-mono text-zinc-400">
                    <Clock className="w-3 h-3 text-zinc-500" />
                    <span>{formatDateTimeSp(log.created_at)}</span>
                  </span>
                </div>

                <p className="text-sm text-zinc-100 leading-relaxed m-0">
                  {log.friendly_message}
                </p>

                <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-500">
                  <span className="inline-flex items-center gap-1">
                    <User className="w-3 h-3" />
                    <span>{log.actor_email || "system@ubtservicos.com.br"}</span>
                  </span>
                  {log.entity_type && (
                    <span className="font-mono">
                      {log.entity_type}
                      {log.entity_id ? ` #${log.entity_id.slice(0, 8)}` : ""}
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default FinancialComplianceLogFeed;
