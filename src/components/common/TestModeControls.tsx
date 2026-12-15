import { FlaskConical, CheckCircle2, Loader2 } from "lucide-react";
import type { AdminTestRecordFilter } from "@/lib/testModeAccess";

interface FounderStorefrontTestToggleProps {
  visible: boolean;
  enabled: boolean;
  onToggle: () => void;
  label?: string;
  testCount?: number;
}

/**
 * Toggle compacto e nítido exibido exclusivamente para `fepasantander@gmail.com`
 * no cabeçalho das vitrines (`/app/pizzas`, `/app/adegas`, `/app/diaristas`).
 */
export function FounderStorefrontTestToggle({
  visible,
  enabled,
  onToggle,
  label = "Modo Teste: Mostrar lojas de teste",
  testCount,
}: FounderStorefrontTestToggleProps) {
  if (!visible) return null;

  return (
    <div
      data-testid="founder-test-mode-bar"
      className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl bg-[#121215] border border-amber-500/35 shadow-[0_0_20px_rgba(245,158,11,0.08)]"
    >
      <div className="flex items-center gap-2 min-w-0">
        <span className="w-7 h-7 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-amber-300 shrink-0">
          <FlaskConical className="w-3.5 h-3.5" />
        </span>
        <div className="min-w-0">
          <div className="text-xs font-bold text-amber-200 truncate">
            🧪 {label}
          </div>
          <div className="text-[10px] text-zinc-400">
            {enabled
              ? `Visível apenas para você (fundador)${typeof testCount === "number" ? ` · ${testCount} de teste` : ""}`
              : "Desligado — você está vendo exatamente o que o público vê"}
          </div>
        </div>
      </div>

      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        data-testid="founder-test-mode-toggle"
        onClick={onToggle}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
          enabled
            ? "bg-amber-400 border-amber-300"
            : "bg-zinc-800 border-zinc-700"
        }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
            enabled
              ? "translate-x-5 bg-zinc-950"
              : "translate-x-1 bg-zinc-400"
          }`}
        />
      </button>
    </div>
  );
}

/**
 * Badge evidente exibido em cards de vitrine e tabelas do Admin quando `is_teste = true`.
 */
export function StoreTestBadge({ className = "" }: { className?: string }) {
  return (
    <span
      data-testid="store-test-badge"
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-amber-400/20 text-amber-300 border border-amber-400/50 ${className}`}
    >
      🧪 TESTE
    </span>
  );
}

/**
 * Badge compacto para tabelas do Admin (`🧪 TESTE` vs `✓ REAL`).
 */
export function AdminTestStatusBadge({ isTest }: { isTest: boolean }) {
  if (isTest) {
    return (
      <span
        data-testid="admin-badge-teste"
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-amber-500/15 text-amber-300 border border-amber-500/40 whitespace-nowrap"
      >
        🧪 TESTE
      </span>
    );
  }
  return (
    <span
      data-testid="admin-badge-real"
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 whitespace-nowrap"
    >
      ✓ REAL
    </span>
  );
}

interface AdminTestFilterBarProps {
  value: AdminTestRecordFilter;
  onChange: (next: AdminTestRecordFilter) => void;
  realCount?: number;
  testCount?: number;
}

/**
 * Filtro toggle rápido no topo das listagens do Admin:
 * `Somente Reais` / `Incluir Testes` / `Somente Testes`.
 */
export function AdminTestFilterBar({
  value,
  onChange,
  realCount,
  testCount,
}: AdminTestFilterBarProps) {
  const options: Array<{ key: AdminTestRecordFilter; label: string; count?: number }> = [
    { key: "real_only", label: "✓ Somente Reais", count: realCount },
    { key: "include_test", label: "Incluir Testes" },
    { key: "test_only", label: "🧪 Somente Testes", count: testCount },
  ];

  return (
    <div
      data-testid="admin-test-filter-bar"
      className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#09090B] border border-zinc-800"
    >
      {options.map((opt) => {
        const active = value === opt.key;
        return (
          <button
            key={opt.key}
            type="button"
            data-testid={`admin-test-filter-${opt.key}`}
            onClick={() => onChange(opt.key)}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap ${
              active
                ? opt.key === "test_only"
                  ? "bg-amber-400/20 text-amber-200 border-amber-400/50"
                  : "bg-[#00E676]/15 text-[#00E676] border-[#00E676]/45"
                : "bg-transparent text-zinc-400 border-transparent hover:text-zinc-200"
            }`}
          >
            {opt.label}
            {typeof opt.count === "number" ? ` (${opt.count})` : ""}
          </button>
        );
      })}
    </div>
  );
}

interface AdminToggleIsTestButtonProps {
  recordId: string;
  isTest: boolean;
  busy?: boolean;
  onToggle: () => void;
  title?: string;
}

/**
 * Toggle por registro no Admin permitindo ao Super Admin alternar `Real <-> Teste`
 * sem deletar cadastros.
 */
export function AdminToggleIsTestButton({
  recordId,
  isTest,
  busy = false,
  onToggle,
  title,
}: AdminToggleIsTestButtonProps) {
  return (
    <button
      type="button"
      data-testid={`toggle-is-teste-${recordId}`}
      disabled={busy}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      title={title || (isTest ? "Marcar como REAL" : "Marcar como TESTE")}
      className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold border transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap ${
        isTest
          ? "bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/45"
          : "bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border-emerald-500/35"
      }`}
    >
      {busy ? (
        <Loader2 className="w-3 h-3 animate-spin" />
      ) : isTest ? (
        <FlaskConical className="w-3 h-3" />
      ) : (
        <CheckCircle2 className="w-3 h-3" />
      )}
      <span>{isTest ? "TESTE" : "REAL"}</span>
    </button>
  );
}
