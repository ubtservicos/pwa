import { Link } from "react-router-dom";
import { ArrowLeft, Landmark, ShieldCheck } from "lucide-react";
import { FinancialComplianceLogFeed } from "@/components/admin/FinancialComplianceLogFeed";

export default function AdminComplianceLogsFinanceirosPage() {
  return (
    <div
      data-testid="admin-compliance-logs-financeiros-page"
      className="min-h-screen bg-[#09090B] text-zinc-100 p-4 sm:p-6 lg:p-8 space-y-6"
    >
      <header className="rounded-3xl bg-[#121215] border border-zinc-800 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#00E676]/10 border border-[#00E676]/30 text-[#00E676] text-[11px] font-mono uppercase tracking-wider font-bold">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Compliance &amp; Risco · Append-Only</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white tracking-tight m-0">
            Logs Financeiros de Compliance
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400 m-0">
            Registro imutável em linguagem humana de todas as confirmações de repasse, liberações de contingência, retenções de auditoria, estornos e alterações de parâmetros financeiros.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            to="/admin/financeiro/fechamento"
            className="h-10 px-4 rounded-xl bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-extrabold text-xs uppercase tracking-wider inline-flex items-center gap-1.5 no-underline transition-colors"
          >
            <Landmark className="w-4 h-4" />
            <span>Ir para Fechamento &amp; Repasses</span>
          </Link>
          <Link
            to="/admin/auditoria"
            className="h-10 px-3.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-semibold inline-flex items-center gap-1.5 no-underline transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Auditoria Geral</span>
          </Link>
        </div>
      </header>

      <FinancialComplianceLogFeed />
    </div>
  );
}
