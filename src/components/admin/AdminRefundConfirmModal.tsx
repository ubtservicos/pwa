import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  FlaskConical,
  Loader2,
  RotateCcw,
  ShieldAlert,
  X,
} from "lucide-react";
import { useAccessContext } from "@/hooks/useAccessContext";
import { supabase } from "@/lib/supabase";

export type AdminFinancialCategory =
  | "Pizzas"
  | "Adegas"
  | "Mototáxi"
  | "Carros"
  | "Diarista"
  | "Ambulante"
  | "Coco & Cia / Reciclagem"
  | "Arte & Cultura"
  | "Geral";

export const ADMIN_CANONICAL_CATEGORIES: ReadonlyArray<{
  name: Exclude<AdminFinancialCategory, "Geral">;
  color: string;
  bg: string;
  exemptNote?: string;
}> = [
  { name: "Pizzas", color: "#F97316", bg: "rgba(249,115,22,0.14)" },
  { name: "Adegas", color: "#EC4899", bg: "rgba(236,72,153,0.14)" },
  { name: "Mototáxi", color: "#2B6EE8", bg: "rgba(43,110,232,0.14)" },
  { name: "Carros", color: "#06B6D4", bg: "rgba(6,182,212,0.14)" },
  { name: "Diarista", color: "#0DB87E", bg: "rgba(13,184,126,0.14)" },
  { name: "Ambulante", color: "#F5A623", bg: "rgba(245,166,35,0.14)" },
  { name: "Coco & Cia / Reciclagem", color: "#9B59B6", bg: "rgba(155,89,182,0.14)" },
  { name: "Arte & Cultura", color: "#A855F7", bg: "rgba(168,85,247,0.14)", exemptNote: "Isento 0%" },
];

export const ADMIN_CATEGORY_STYLE_MAP: Record<AdminFinancialCategory, { color: string; bg: string }> = {
  Pizzas: { color: "#F97316", bg: "rgba(249,115,22,0.14)" },
  Adegas: { color: "#EC4899", bg: "rgba(236,72,153,0.14)" },
  Mototáxi: { color: "#2B6EE8", bg: "rgba(43,110,232,0.14)" },
  Carros: { color: "#06B6D4", bg: "rgba(6,182,212,0.14)" },
  Diarista: { color: "#0DB87E", bg: "rgba(13,184,126,0.14)" },
  Ambulante: { color: "#F5A623", bg: "rgba(245,166,35,0.14)" },
  "Coco & Cia / Reciclagem": { color: "#9B59B6", bg: "rgba(155,89,182,0.14)" },
  "Arte & Cultura": { color: "#A855F7", bg: "rgba(168,85,247,0.14)" },
  Geral: { color: "#94A3B8", bg: "rgba(148,163,184,0.14)" },
};

export function mapServiceTypeToAdminCategory(serviceType?: string | null): AdminFinancialCategory {
  const s = String(serviceType || "").trim().toLowerCase();
  if (s === "pizza" || s === "pizzas" || s === "pizzaria") return "Pizzas";
  if (s === "adega" || s === "adegas") return "Adegas";
  if (s === "mototaxi" || s === "mototaxista" || s === "mototaxistas") return "Mototáxi";
  if (s === "carro" || s === "carros") return "Carros";
  if (s === "diarista" || s === "diaristas") return "Diarista";
  if (s === "ambulante" || s === "ambulantes") return "Ambulante";
  if (s === "coco" || s === "reciclagem" || s === "coleta_seletiva" || s === "coco_cia") {
    return "Coco & Cia / Reciclagem";
  }
  if (s === "arte_cultura" || s === "arte" || s === "cultura") return "Arte & Cultura";
  return "Geral";
}

export function formatAdminPaymentMethod(method?: string | null): string {
  const m = String(method || "").trim().toLowerCase();
  if (m.includes("pix")) return "PIX";
  if (["card", "cartao", "cartão", "credit", "debit", "visa", "master"].some((tok) => m.includes(tok))) {
    return "Cartão";
  }
  if (["cash", "dinheiro", "por_fora"].some((tok) => m.includes(tok))) return "Dinheiro";
  return "Outro";
}

/**
 * Detecção estrita fail-closed de Homologação no frontend:
 * - Produção (`bfqidoduceusbqlnrsol`) retorna sempre `false`;
 * - Apenas Homologação (`xqujubbqcfqxkfczbidq`, hostname contendo `homologacao` ou `localhost`) retorna `true`.
 */
export function isStrictHmlRefundRuntime(overrides?: {
  supabaseUrl?: string;
  hostname?: string;
}): boolean {
  const supaUrl = String(
    overrides?.supabaseUrl ?? import.meta.env.VITE_SUPABASE_URL ?? "",
  ).toLowerCase();
  if (supaUrl.includes("bfqidoduceusbqlnrsol")) return false;
  if (supaUrl.includes("xqujubbqcfqxkfczbidq")) return true;
  const host = String(
    overrides?.hostname ?? (typeof window !== "undefined" ? window.location.hostname : ""),
  ).toLowerCase();
  if (host.includes("homologacao") || host === "localhost" || host === "127.0.0.1") {
    return true;
  }
  return false;
}

export interface LinkedNfseSummary {
  id: string;
  numero_dps: number | null;
  status: string;
  chave_acesso?: string | null;
}

export interface RefundModalTarget {
  paymentId: string;
  serviceId?: string | null;
  serviceType?: string | null;
  categoryLabel: AdminFinancialCategory;
  paymentMethodLabel: string;
  amount: number;
  createdAt: string;
  gatewayPaymentId?: string | null;
  description?: string | null;
  linkedNfse?: LinkedNfseSummary | null;
}

export interface RefundExecutionResponse {
  success: boolean;
  already_refunded?: boolean;
  split_id?: string;
  gateway_payment_id?: string | null;
  mp_refund_id?: string | number | null;
  mp_refund_status?: "approved" | "sandbox_simulated_after_mp_5xx" | string;
  mp_http_status?: number;
  retryable?: boolean;
  token_route?: string;
  can_hml_sandbox_bypass?: boolean;
  refunded_amount?: number;
  route?: string;
  nfse_cancel?: {
    attempted: boolean;
    emissao_id: string;
    ok: boolean;
    status?: number;
    error?: string | null;
  } | null;
  error?: string;
  message?: string;
}

interface AdminRefundConfirmModalProps {
  open: boolean;
  target: RefundModalTarget | null;
  onClose: () => void;
  onSuccess?: (
    result: RefundExecutionResponse,
    target: RefundModalTarget,
    reason: string,
  ) => void | Promise<void>;
}

const REASON_SUGGESTIONS = [
  "Desistência / acordo com cliente",
  "Pedido não entregue",
  "Erro operacional / teste em homologação",
  "Outro motivo",
] as const;

const formatBRL = (value: number) =>
  "R$ " +
  Number(value || 0).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const formatDateTimeBR = (iso?: string | null) => {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("pt-BR", {
      timeZone: "America/Sao_Paulo",
      dateStyle: "short",
      timeStyle: "short",
    });
  } catch {
    return iso;
  }
};

interface RefundApiErrorState {
  code: string;
  message: string;
  mpHttpStatus?: number;
  retryable?: boolean;
  canHmlSandboxBypass?: boolean;
}

export function AdminRefundConfirmModal({
  open,
  target,
  onClose,
  onSuccess,
}: AdminRefundConfirmModalProps) {
  const { context: accessCtx } = useAccessContext();
  const [reason, setReason] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submittingBypass, setSubmittingBypass] = useState(false);
  const [apiError, setApiError] = useState<RefundApiErrorState | null>(null);
  const [result, setResult] = useState<RefundExecutionResponse | null>(null);
  const [resolvedNfse, setResolvedNfse] = useState<LinkedNfseSummary | null>(null);
  const [loadingNfse, setLoadingNfse] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const errorBannerRef = useRef<HTMLDivElement | null>(null);

  // Auto-scroll suave até o banner de erro/botão de contorno HML quando falhar no mobile
  useEffect(() => {
    if (!apiError) return;
    if (errorBannerRef.current && typeof errorBannerRef.current.scrollIntoView === "function") {
      errorBannerRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [apiError]);

  const isSuperAdmin =
    accessCtx?.global_role === "super_admin" ||
    String(accessCtx?.email || "").trim().toLowerCase() === "fepasantander@gmail.com";

  useEffect(() => {
    if (!open || !target) return;
    setReason("");
    setValidationError(null);
    setApiError(null);
    setResult(null);
    setSubmittingBypass(false);

    if (target.linkedNfse !== undefined) {
      setResolvedNfse(target.linkedNfse);
      setLoadingNfse(false);
      return;
    }

    if (!target.serviceId) {
      setResolvedNfse(null);
      setLoadingNfse(false);
      return;
    }

    let cancelled = false;
    setLoadingNfse(true);
    setResolvedNfse(null);

    (async () => {
      try {
        const { data } = await supabase
          .from("nfse_emissoes")
          .select("id, numero_dps, status, chave_acesso")
          .eq("origem_id", target.serviceId as string)
          .eq("status", "authorized")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (!cancelled) {
          setResolvedNfse(data ? (data as LinkedNfseSummary) : null);
        }
      } catch {
        if (!cancelled) {
          setResolvedNfse(null);
        }
      } finally {
        if (!cancelled) setLoadingNfse(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, target]);

  if (!open || !target) return null;

  const catStyle = ADMIN_CATEGORY_STYLE_MAP[target.categoryLabel] || ADMIN_CATEGORY_STYLE_MAP.Geral;
  const orderCode = target.serviceId
    ? `#${String(target.serviceId).slice(0, 8).toUpperCase()}`
    : `#${String(target.paymentId).slice(0, 8).toUpperCase()}`;

  const handleSelectSuggestion = (suggestion: (typeof REASON_SUGGESTIONS)[number]) => {
    setValidationError(null);
    if (suggestion === "Outro motivo") {
      setReason("");
      setTimeout(() => textareaRef.current?.focus(), 0);
      return;
    }
    setReason(suggestion);
  };

  const executeRefund = async (opts?: { allowHmlSandboxMpBypass?: boolean }) => {
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 3) {
      setValidationError("Informe o motivo do estorno (mínimo 3 caracteres).");
      textareaRef.current?.focus();
      return;
    }

    const useBypass = Boolean(opts?.allowHmlSandboxMpBypass && isStrictHmlRefundRuntime() && isSuperAdmin);

    setValidationError(null);
    setApiError(null);
    setSubmitting(true);
    setSubmittingBypass(useBypass);

    try {
      const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (sessionErr || !accessToken) {
        setApiError({
          code: "UNAUTHORIZED",
          message: "Sessão expirada ou sem token de acesso. Faça login novamente como Super Admin.",
        });
        return;
      }

      const supabaseUrl = (
        import.meta.env.VITE_SUPABASE_URL || "https://placeholder.supabase.co"
      ).replace(/\/+$/, "");
      const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || "placeholder-anon-key";

      const requestPayload: Record<string, unknown> = {
        payment_id: target.paymentId,
        split_id: target.paymentId,
        gateway_payment_id: target.gatewayPaymentId || undefined,
        service_type: target.serviceType || undefined,
        service_id: target.serviceId || undefined,
        reason: trimmedReason,
      };
      if (useBypass) {
        requestPayload.allow_hml_sandbox_mp_bypass = true;
      }

      const response = await fetch(`${supabaseUrl}/functions/v1/refund`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          apikey: supabaseAnonKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(requestPayload),
      });

      const payload: RefundExecutionResponse = await response.json().catch(() => ({
        success: false,
        error: `HTTP_${response.status}`,
        message: `Falha ao interpretar resposta do servidor (HTTP ${response.status}).`,
      }));

      if (!response.ok || !payload?.success) {
        const rawMsg = String(
          payload?.message ||
            payload?.error ||
            `Erro ao processar estorno (HTTP ${response.status}).`,
        );
        const mpStatus =
          typeof payload?.mp_http_status === "number" ? payload.mp_http_status : response.status;
        const isRetryable5xx =
          Boolean(payload?.retryable) ||
          mpStatus >= 500 ||
          rawMsg.toLowerCase().includes("internal_error");

        setApiError({
          code: String(payload?.error || `HTTP_${response.status}`),
          message:
            rawMsg.toLowerCase() === "internal_error"
              ? "Instabilidade interna (HTTP 500) no Mercado Pago ao processar o estorno. Tente novamente em instantes."
              : rawMsg,
          mpHttpStatus: mpStatus,
          retryable: isRetryable5xx,
          canHmlSandboxBypass:
            typeof payload?.can_hml_sandbox_bypass === "boolean"
              ? payload.can_hml_sandbox_bypass
              : isRetryable5xx,
        });
        return;
      }

      setResult(payload);
      await onSuccess?.(payload, target, trimmedReason);
    } catch (err) {
      setApiError({
        code: "NETWORK_ERROR",
        message:
          err instanceof Error
            ? err.message
            : "Erro de comunicação ao chamar a Edge Function refund.",
        retryable: true,
      });
    } finally {
      setSubmitting(false);
      setSubmittingBypass(false);
    }
  };

  const canShowHmlBypassButton =
    !result &&
    Boolean(apiError) &&
    Boolean(apiError?.retryable) &&
    Boolean(apiError?.canHmlSandboxBypass) &&
    isStrictHmlRefundRuntime() &&
    isSuperAdmin;

  return (
    <div
      data-testid="admin-refund-confirm-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-refund-modal-title"
      className="fixed inset-0 z-[2000] flex items-center justify-center p-3 sm:p-4 overflow-y-auto bg-black/80 backdrop-blur-sm"
    >
      <div
        data-testid="admin-refund-modal-card"
        className="w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden rounded-2xl bg-[#121215] border border-zinc-800 shadow-[0_24px_80px_rgba(0,0,0,0.75)] text-zinc-100"
      >
        {/* Fixed Header (shrink-0) */}
        <div
          data-testid="admin-refund-modal-header"
          className="shrink-0 flex items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b border-zinc-800 bg-[#09090B]"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-red-500/15 border border-red-500/40 flex items-center justify-center text-red-400 shrink-0">
              <RotateCcw className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="admin-refund-modal-title"
                className="font-['Syne'] text-base sm:text-lg font-extrabold text-zinc-50 leading-tight truncate"
              >
                {result ? "Resultado do Estorno" : "Estorno Integral"}
              </h2>
              <p className="text-[11px] sm:text-xs text-zinc-400 mt-0.5 leading-snug">
                Reembolso Mercado Pago + reversão de split + cancelamento fiscal NFS-e
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Fechar modal de estorno"
            className="shrink-0 p-2 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/80 transition disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body (flex-1 min-h-0 overflow-y-auto) */}
        <div
          data-testid="admin-refund-modal-body"
          className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4 space-y-4"
        >
          {/* Payment summary grid */}
          <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 sm:p-4 space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs uppercase tracking-wider text-zinc-400 font-semibold">
                  Pedido
                </span>
                <span
                  data-testid="refund-modal-order-id"
                  className="font-mono text-sm font-bold text-zinc-100"
                >
                  {orderCode}
                </span>
              </div>
              <span
                className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold"
                style={{ background: catStyle.bg, color: catStyle.color }}
              >
                {target.categoryLabel}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2 border-t border-zinc-800/80 text-xs">
              <div>
                <div className="text-zinc-500 uppercase tracking-wider text-[10px] font-semibold">
                  Valor Total
                </div>
                <div
                  data-testid="refund-modal-amount"
                  className="font-['Syne'] text-base font-extrabold text-[#00E676] mt-0.5"
                >
                  {formatBRL(target.amount)}
                </div>
              </div>
              <div>
                <div className="text-zinc-500 uppercase tracking-wider text-[10px] font-semibold">
                  Meio de Pagamento
                </div>
                <div className="text-sm font-semibold text-zinc-200 mt-1">
                  {target.paymentMethodLabel}
                </div>
              </div>
              <div className="col-span-2 sm:col-span-1">
                <div className="text-zinc-500 uppercase tracking-wider text-[10px] font-semibold">
                  Data / Hora
                </div>
                <div className="text-sm font-medium text-zinc-300 mt-1">
                  {formatDateTimeBR(target.createdAt)}
                </div>
              </div>
            </div>

            {/* Linked NFS-e badge */}
            <div className="pt-2 border-t border-zinc-800/80 flex items-center justify-between flex-wrap gap-2 text-xs">
              <span className="text-zinc-400 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-amber-400" />
                NFS-e Vinculada:
              </span>
              {loadingNfse ? (
                <span className="text-zinc-400 inline-flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Verificando SEFIN...
                </span>
              ) : resolvedNfse && resolvedNfse.status === "authorized" ? (
                <span
                  data-testid="refund-modal-linked-nfse"
                  className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 border border-amber-500/40 px-2.5 py-0.5 text-xs font-bold text-amber-300"
                >
                  Autorizada · DPS #{resolvedNfse.numero_dps ?? "—"} (será cancelada e101101)
                </span>
              ) : (
                <span
                  data-testid="refund-modal-no-nfse"
                  className="text-zinc-500 font-medium"
                >
                  Nenhuma NFS-e autorizada vinculada
                </span>
              )}
            </div>

            {target.gatewayPaymentId && (
              <div className="text-[11px] text-zinc-500 font-mono break-all">
                Gateway MP ID: {target.gatewayPaymentId}
              </div>
            )}
          </div>

          {result ? (
            /* Detailed Success Feedback */
            <div
              data-testid="refund-success-feedback"
              className="rounded-xl bg-emerald-500/10 border border-emerald-500/40 p-4 space-y-3"
            >
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-[#00E676] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="text-sm font-bold text-emerald-200">
                    {result.already_refunded
                      ? "Pagamento já constava como estornado"
                      : result.mp_refund_status === "sandbox_simulated_after_mp_5xx"
                        ? "Estorno concluído via contorno HML Sandbox (ledger + NFS-e reais)"
                        : "Estorno integral processado com sucesso"}
                  </div>
                  <p className="text-xs text-zinc-300">
                    Mercado Pago:{" "}
                    <strong>
                      {result.mp_refund_status === "sandbox_simulated_after_mp_5xx"
                        ? "Contorno HML Sandbox após 5xx do MP"
                        : result.mp_refund_id
                          ? `Reembolso #${result.mp_refund_id}`
                          : "Confirmado"}
                    </strong>{" "}
                    · Valor estornado:{" "}
                    <strong>{formatBRL(Number(result.refunded_amount ?? target.amount))}</strong>
                  </p>
                </div>
              </div>

              <div className="rounded-lg bg-[#09090B]/90 border border-zinc-800 p-3 text-xs space-y-1">
                <div className="font-semibold text-zinc-200">
                  Status do Cancelamento Fiscal (NFS-e · e101101):
                </div>
                {result.nfse_cancel?.attempted ? (
                  result.nfse_cancel.ok ? (
                    <div
                      data-testid="refund-success-nfse-cancelled"
                      className="text-[#00E676] font-semibold"
                    >
                      NFS-e cancelada automaticamente na SEFIN Nacional (evento e101101).
                    </div>
                  ) : (
                    <div
                      data-testid="refund-success-nfse-warning"
                      className="text-amber-300 font-semibold"
                    >
                      Reembolso concluído, porém o cancelamento automático da NFS-e falhou (
                      {result.nfse_cancel.error || `HTTP ${result.nfse_cancel.status ?? 500}`}).
                      Verifique em /admin/financeiro/nfse.
                    </div>
                  )
                ) : (
                  <div className="text-zinc-400">
                    Nenhuma NFS-e autorizada vinculada precisou ser cancelada.
                  </div>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* 3 Automatic Effects Warning Box */}
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 p-3.5 sm:p-4 space-y-2">
                <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-amber-300">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  Ação irreversível — 3 efeitos automáticos
                </div>
                <ol className="list-decimal list-inside text-xs text-zinc-200 space-y-1.5 leading-relaxed">
                  <li>
                    <strong>Reembolso integral no Mercado Pago</strong> na conta original da cobrança;
                  </li>
                  <li>
                    <strong>Reversão do split ledger</strong> e marcação do pedido como{" "}
                    <span className="text-amber-200 font-semibold">estornado / cancelado</span>;
                  </li>
                  <li>
                    <strong>Cancelamento automático da NFS-e na SEFIN (evento e101101)</strong> caso
                    exista nota autorizada vinculada.
                  </li>
                </ol>
              </div>

              {/* Reason suggestions + required input */}
              <div className="space-y-2.5">
                <label
                  htmlFor="admin-refund-reason-input"
                  className="block text-xs font-bold uppercase tracking-wider text-zinc-300"
                >
                  Motivo do estorno <span className="text-red-400">*</span>
                </label>

                <div className="flex flex-wrap gap-2">
                  {REASON_SUGGESTIONS.map((suggestion) => {
                    const isSelected =
                      suggestion !== "Outro motivo" && reason.trim() === suggestion;
                    return (
                      <button
                        key={suggestion}
                        type="button"
                        onClick={() => handleSelectSuggestion(suggestion)}
                        disabled={submitting}
                        className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                          isSelected
                            ? "bg-amber-400 text-zinc-950 border-amber-300 font-extrabold"
                            : "bg-zinc-900 text-zinc-200 border-zinc-700 hover:border-zinc-500 hover:bg-zinc-800"
                        }`}
                      >
                        {suggestion}
                      </button>
                    );
                  })}
                </div>

                <textarea
                  ref={textareaRef}
                  id="admin-refund-reason-input"
                  data-testid="refund-reason-input"
                  rows={3}
                  maxLength={255}
                  disabled={submitting}
                  value={reason}
                  onChange={(e) => {
                    setReason(e.target.value);
                    if (validationError) setValidationError(null);
                  }}
                  placeholder="Descreva o motivo administrativo do estorno (obrigatório para auditoria)..."
                  className="w-full rounded-xl bg-[#09090B] border border-zinc-700 focus:border-red-400 focus:outline-none px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 resize-none"
                />

                {validationError && (
                  <p
                    data-testid="refund-validation-error"
                    className="text-xs font-semibold text-red-400"
                  >
                    {validationError}
                  </p>
                )}
              </div>

              {/* API Error Banner + Optional HML-Only Sandbox Bypass */}
              {apiError && (
                <div
                  ref={errorBannerRef}
                  role="alert"
                  data-testid="refund-error-banner"
                  className="rounded-xl bg-red-500/15 border border-red-500/50 p-3.5 space-y-3 text-xs text-red-200"
                >
                  <div className="flex items-start gap-2.5">
                    <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="font-bold text-red-300">
                        Falha ao processar estorno ({apiError.code}
                        {apiError.mpHttpStatus ? ` · MP HTTP ${apiError.mpHttpStatus}` : ""})
                      </div>
                      <div className="mt-1 text-red-100 leading-relaxed break-words">
                        {apiError.message}
                      </div>
                    </div>
                  </div>

                  {canShowHmlBypassButton && (
                    <button
                      type="button"
                      data-testid="refund-hml-sandbox-bypass-btn"
                      disabled={submitting}
                      onClick={() => void executeRefund({ allowHmlSandboxMpBypass: true })}
                      className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/50 text-amber-200 text-xs font-extrabold transition disabled:opacity-50"
                    >
                      {submittingBypass ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                          Executando contorno HML (ledger + NFS-e e101101)...
                        </>
                      ) : (
                        <>
                          <FlaskConical className="w-3.5 h-3.5 shrink-0" />
                          Forçar estorno HML (contornar 5xx do MP Sandbox e testar ledger + NFS-e e101101)
                        </>
                      )}
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Fixed Footer (shrink-0 border-t) */}
        <div
          data-testid="admin-refund-modal-footer"
          className="shrink-0 flex items-center justify-end gap-2.5 flex-wrap px-4 sm:px-6 py-3.5 border-t border-zinc-800 bg-[#09090B]"
        >
          {result ? (
            <button
              type="button"
              data-testid="refund-success-close-btn"
              onClick={onClose}
              className="px-5 py-2.5 rounded-xl bg-[#00E676] text-zinc-950 font-['Syne'] text-sm font-extrabold hover:brightness-110 transition"
            >
              Fechar
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="px-4 py-2.5 rounded-xl border border-zinc-700 bg-zinc-900 text-zinc-200 text-sm font-semibold hover:bg-zinc-800 transition disabled:opacity-40"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="confirm-refund-submit-btn"
                onClick={() => void executeRefund()}
                disabled={submitting}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white font-['Syne'] text-sm font-extrabold shadow-[0_0_20px_rgba(220,38,38,0.35)] transition disabled:opacity-50"
              >
                {submitting && !submittingBypass ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" /> Processando...
                  </>
                ) : (
                  <>
                    <RotateCcw className="w-4 h-4" /> Confirmar Estorno
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
