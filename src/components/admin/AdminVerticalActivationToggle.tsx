import { useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Power, X } from "lucide-react";
import { toast as sonnerToast } from "sonner";
import { useVerticalFlags } from "@/hooks/useVerticalFlags";
import { useAccessContext } from "@/hooks/useAccessContext";
import { isPreLaunchAllowedEmail } from "@/lib/preLaunchAllowlist";
import { normalizeVerticalKey } from "@/config/verticalFlags";

interface AdminVerticalActivationToggleProps {
  verticalKey: string;
  verticalLabel: string;
  className?: string;
}

export function AdminVerticalActivationToggle({
  verticalKey,
  verticalLabel,
  className = "",
}: AdminVerticalActivationToggleProps) {
  const canonicalKey = normalizeVerticalKey(verticalKey);
  const { isVerticalActive, setVerticalActive } = useVerticalFlags();
  const { context } = useAccessContext();

  const [pendingTargetActive, setPendingTargetActive] = useState<boolean | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isActive = isVerticalActive(canonicalKey);
  const effectiveEmail = context?.email || null;
  const canManageGlobalStatus = Boolean(
    context?.global_role === "super_admin" ||
      isPreLaunchAllowedEmail(effectiveEmail),
  );

  const handleOpenConfirmModal = () => {
    if (!canManageGlobalStatus || submitting) return;
    setErrorMsg(null);
    setPendingTargetActive(!isActive);
  };

  const handleCloseModal = () => {
    if (submitting) return;
    setErrorMsg(null);
    setPendingTargetActive(null);
  };

  const handleConfirm = async () => {
    if (pendingTargetActive === null || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await setVerticalActive(canonicalKey, pendingTargetActive);
      sonnerToast.success(
        pendingTargetActive
          ? `Categoria ${verticalLabel} ativada no App com sucesso.`
          : `Categoria ${verticalLabel} marcada como "Em breve" no App.`,
      );
      setPendingTargetActive(null);
    } catch (err: any) {
      const msg =
        err?.message ||
        "Não foi possível alterar o status desta categoria. Tente novamente.";
      setErrorMsg(msg);
      sonnerToast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div
        data-testid={`admin-vertical-toggle-bar-${canonicalKey}`}
        className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#121215] border border-zinc-800 px-4 py-3 shadow-md ${className}`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
              isActive
                ? "bg-[#00E676]/15 border-[#00E676]/35 text-[#00E676]"
                : "bg-amber-500/15 border-amber-500/35 text-amber-300"
            }`}
          >
            <Power size={17} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs sm:text-sm font-display font-extrabold text-white truncate">
                Disponibilidade no App — {verticalLabel}
              </span>
              <span
                data-testid={`admin-vertical-status-pill-${canonicalKey}`}
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider border ${
                  isActive
                    ? "bg-[#00E676]/15 text-[#00E676] border-[#00E676]/35"
                    : "bg-amber-500/15 text-amber-300 border-amber-500/35"
                }`}
              >
                {isActive ? "Ativa no App" : "Desativada · Em breve"}
              </span>
            </div>
            <p className="text-[11px] text-zinc-400 m-0 mt-0.5">
              {isActive
                ? "Visível e clicável para clientes e prestadores no aplicativo."
                : "Exibida como \"Em breve\" na Home do App. Nenhum dado ou prestador foi removido."}
            </p>
          </div>
        </div>

        {canManageGlobalStatus && (
          <div className="flex items-center gap-2.5 shrink-0">
            <span className="text-[11px] font-semibold text-zinc-400">
              {isActive ? "Ativada" : "Em breve"}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={isActive}
              aria-label={`Alternar disponibilidade da categoria ${verticalLabel}`}
              data-testid={`admin-vertical-switch-${canonicalKey}`}
              disabled={submitting}
              onClick={handleOpenConfirmModal}
              className={`relative inline-flex h-7 w-12 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-50 ${
                isActive
                  ? "bg-[#00E676] border-[#00E676]"
                  : "bg-zinc-800 border-zinc-700"
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full transition-transform shadow-sm ${
                  isActive
                    ? "translate-x-6 bg-[#09090B]"
                    : "translate-x-1 bg-zinc-300"
                }`}
              />
            </button>
          </div>
        )}
      </div>

      {/* Modal de Confirmação Dark Gamer/Bet (zero window.confirm) */}
      {pendingTargetActive !== null && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid={`admin-vertical-confirm-modal-${canonicalKey}`}
          className="fixed inset-0 z-[10050] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          onClick={handleCloseModal}
        >
          <div
            className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden rounded-2xl bg-[#121215] border border-zinc-800 p-6 shadow-2xl space-y-4 overflow-y-auto no-scrollbar"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div
                  className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 border ${
                    pendingTargetActive
                      ? "bg-[#00E676]/15 border-[#00E676]/35 text-[#00E676]"
                      : "bg-amber-500/15 border-amber-500/35 text-amber-300"
                  }`}
                >
                  {pendingTargetActive ? (
                    <CheckCircle2 size={22} />
                  ) : (
                    <AlertTriangle size={22} />
                  )}
                </div>
                <h2 className="font-display text-base sm:text-lg font-extrabold text-white m-0">
                  {pendingTargetActive
                    ? `Ativar categoria ${verticalLabel}?`
                    : `Desativar categoria ${verticalLabel}?`}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Fechar modal"
                disabled={submitting}
                onClick={handleCloseModal}
                className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer disabled:opacity-50"
              >
                <X size={16} />
              </button>
            </div>

            {pendingTargetActive ? (
              <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed m-0">
                Ao ativar, <strong className="text-white">{verticalLabel}</strong> ficará
                disponível imediatamente na lista de categorias ativas do App para clientes e
                prestadores.
              </p>
            ) : (
              <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed m-0">
                Ao desativar, <strong className="text-white">{verticalLabel}</strong> passará
                imediatamente para <strong className="text-amber-300">Em breve</strong> na Home
                do App e ficará indisponível para novos acessos dos clientes. Nenhum prestador,
                cardápio ou histórico será apagado — você poderá reativar quando quiser.
              </p>
            )}

            {errorMsg && (
              <div
                data-testid={`admin-vertical-confirm-error-${canonicalKey}`}
                className="rounded-xl px-3.5 py-2.5 bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200"
              >
                {errorMsg}
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2">
              <button
                type="button"
                data-testid={`admin-vertical-cancel-btn-${canonicalKey}`}
                disabled={submitting}
                onClick={handleCloseModal}
                className="px-4 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-bold text-zinc-200 cursor-pointer disabled:opacity-50 transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid={`admin-vertical-confirm-btn-${canonicalKey}`}
                disabled={submitting}
                onClick={() => void handleConfirm()}
                className={`px-4 py-2.5 rounded-xl border-0 text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 transition-colors ${
                  pendingTargetActive
                    ? "bg-[#00E676] hover:bg-[#00d36b] text-[#09090B]"
                    : "bg-amber-400 hover:bg-amber-300 text-[#09090B]"
                }`}
              >
                {submitting && <Loader2 size={14} className="animate-spin" />}
                <span>
                  {pendingTargetActive ? "Confirmar Ativação" : "Confirmar Desativação"}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
