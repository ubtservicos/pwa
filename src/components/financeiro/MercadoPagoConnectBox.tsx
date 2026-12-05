import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, CreditCard, ExternalLink, RefreshCw, Unlink } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { MP_RETURN_TO_STORAGE_KEY } from "@/components/MercadoPagoConnectModal";
import { clearActivationStatusCache } from "@/hooks/useActivationStatus";

export const KYC_WIZARD_RESUME_KEY = "ubt_kyc_wizard_resume";
export const MP_REGISTRATION_LANDING_URL =
  "https://www.mercadopago.com.br/hub/registration/landing";

export interface MpAccountData {
  status: string;
  connected_at?: string;
  mercado_pago_user_id?: string;
  ambiente?: string;
}

export interface KycWizardResumePayload {
  category: string;
  step: number;
  returnPath: string;
  savedAt: number;
}

export function saveKycWizardResume(payload: Omit<KycWizardResumePayload, "savedAt">) {
  try {
    sessionStorage.setItem(
      KYC_WIZARD_RESUME_KEY,
      JSON.stringify({ ...payload, savedAt: Date.now() }),
    );
  } catch {
    // ignore storage errors
  }
}

export function readKycWizardResume(): KycWizardResumePayload | null {
  try {
    const raw = sessionStorage.getItem(KYC_WIZARD_RESUME_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as KycWizardResumePayload;
    if (!parsed || typeof parsed.category !== "string") return null;
    // Expira após 30 minutos para evitar retomada obsoleta
    if (Date.now() - Number(parsed.savedAt || 0) > 30 * 60 * 1000) {
      sessionStorage.removeItem(KYC_WIZARD_RESUME_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearKycWizardResume() {
  try {
    sessionStorage.removeItem(KYC_WIZARD_RESUME_KEY);
  } catch {
    // ignore storage errors
  }
}

export interface MercadoPagoConnectBoxProps {
  userId?: string | null;
  /** Quando fornecido, o componente exibe o estado controlado pelo pai (ex.: ConfigFinanceiroPage). */
  account?: MpAccountData | null;
  loading?: boolean;
  connecting?: boolean;
  errorMsg?: string | null;
  /** Rota interna para retornar após o callback OAuth do Mercado Pago. */
  returnTo?: string;
  /** Quando usado dentro do Wizard KYC, persiste estado de retomada automática pós-OAuth. */
  resumeWizardState?: { category: string; step: number; returnPath: string };
  /** Callback opcional ao clicar em Conectar (ex.: abrir modal explicativo em ConfigFinanceiroPage). */
  onConnectClick?: () => void;
  /** Callback opcional de desconexão controlada pelo pai. */
  onDisconnect?: () => Promise<void> | void;
  /** Exibe ação de desvincular (padrão true na tela financeira, false no wizard). */
  allowDisconnect?: boolean;
  /** Notifica o pai sempre que o status de conexão (CONNECTED) muda ou é carregado. */
  onStatusChange?: (connected: boolean, account: MpAccountData | null) => void;
}

export function MercadoPagoConnectBox({
  userId,
  account: controlledAccount,
  loading: controlledLoading,
  connecting: controlledConnecting,
  errorMsg: controlledError,
  returnTo,
  resumeWizardState,
  onConnectClick,
  onDisconnect,
  allowDisconnect = true,
  onStatusChange,
}: MercadoPagoConnectBoxProps) {
  const isControlled = controlledAccount !== undefined;

  const [internalAccount, setInternalAccount] = useState<MpAccountData | null>(null);
  const [internalLoading, setInternalLoading] = useState<boolean>(!isControlled);
  const [internalConnecting, setInternalConnecting] = useState(false);
  const [internalError, setInternalError] = useState<string | null>(null);
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);

  const account = isControlled ? controlledAccount : internalAccount;
  const loading = controlledLoading !== undefined ? controlledLoading : internalLoading;
  const connecting = controlledConnecting !== undefined ? controlledConnecting : internalConnecting;
  const errorMsg = controlledError !== undefined ? controlledError : internalError;

  const fetchAccount = useCallback(async () => {
    if (isControlled) return;
    setInternalLoading(true);
    setInternalError(null);
    try {
      const uid = userId || (await supabase.auth.getUser()).data.user?.id;
      if (!uid) {
        setInternalAccount(null);
        onStatusChange?.(false, null);
        return;
      }

      const { data } = await supabase
        .from("marketplace_accounts")
        .select("status, connected_at, mercado_pago_user_id, ambiente")
        .eq("user_id", uid)
        .eq("status", "CONNECTED")
        .order("connected_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      const resolved = (data as MpAccountData | null) || null;
      setInternalAccount(resolved);
      onStatusChange?.(resolved?.status === "CONNECTED", resolved);
    } catch (err: any) {
      setInternalError(err?.message || "Não foi possível verificar o vínculo com o Mercado Pago.");
      onStatusChange?.(false, null);
    } finally {
      setInternalLoading(false);
    }
  }, [isControlled, userId, onStatusChange]);

  useEffect(() => {
    if (!isControlled) {
      void fetchAccount();
    }
  }, [isControlled, fetchAccount]);

  useEffect(() => {
    if (isControlled) {
      onStatusChange?.(account?.status === "CONNECTED", account ?? null);
    }
  }, [isControlled, account, onStatusChange]);

  const startOAuth = async () => {
    if (onConnectClick) {
      onConnectClick();
      return;
    }

    setInternalConnecting(true);
    setInternalError(null);
    try {
      const uid = userId || (await supabase.auth.getUser()).data.user?.id;
      if (!uid) {
        throw new Error("Faça login para conectar sua conta do Mercado Pago.");
      }

      const origin = typeof window !== "undefined" ? window.location.origin : "";
      const redirectUri = `${origin}/app/config/financeiro`;
      const effectiveReturnTo =
        returnTo ||
        resumeWizardState?.returnPath ||
        (typeof window !== "undefined" ? window.location.pathname : "/app/config/financeiro");

      try {
        if (
          effectiveReturnTo &&
          effectiveReturnTo.startsWith("/") &&
          effectiveReturnTo !== "/app/config/financeiro"
        ) {
          sessionStorage.setItem(MP_RETURN_TO_STORAGE_KEY, effectiveReturnTo);
        } else {
          sessionStorage.removeItem(MP_RETURN_TO_STORAGE_KEY);
        }
      } catch {
        // ignore storage errors
      }

      if (resumeWizardState) {
        saveKycWizardResume(resumeWizardState);
      }

      const { data, error } = await supabase.functions.invoke("payment-gateway", {
        body: {
          action: "get_oauth_url",
          redirect_uri: redirectUri,
        },
      });

      if (error || !data?.oauth_url) {
        throw new Error(
          data?.message ||
            error?.message ||
            "Não foi possível iniciar o OAuth do Mercado Pago.",
        );
      }

      window.location.assign(data.oauth_url);
    } catch (err: any) {
      setInternalError(err?.message || "Erro ao iniciar vínculo com o Mercado Pago.");
      setInternalConnecting(false);
    }
  };

  const handleConfirmDisconnect = async () => {
    setConfirmingDisconnect(false);
    if (onDisconnect) {
      await onDisconnect();
      return;
    }

    setInternalConnecting(true);
    try {
      const uid = userId || (await supabase.auth.getUser()).data.user?.id;
      if (!uid) return;
      const { error } = await supabase
        .from("marketplace_accounts")
        .update({
          status: "REVOKED",
          disconnected_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("user_id", uid)
        .eq("status", "CONNECTED");
      if (error) throw error;
      clearActivationStatusCache();
      setInternalAccount(null);
      onStatusChange?.(false, null);
    } catch (err: any) {
      setInternalError(err?.message || "Erro ao desvincular conta do Mercado Pago.");
    } finally {
      setInternalConnecting(false);
    }
  };

  if (loading) {
    return (
      <div
        data-testid="mp-connect-box-loading"
        className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 text-center text-xs font-sans text-zinc-400"
      >
        Verificando vinculação da conta...
      </div>
    );
  }

  if (account?.status === "CONNECTED") {
    return (
      <div
        data-testid="mp-connect-box-connected"
        className="rounded-2xl bg-[#121215] border border-[#00E676]/35 p-5 space-y-4"
      >
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-[#00E676]/15 border border-[#00E676]/30 flex items-center justify-center shrink-0">
            <CheckCircle2 size={22} color="#00E676" />
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap mb-1">
              <span className="font-sans text-[15px] font-bold text-white">
                Conta Mercado Pago vinculada
              </span>
              <span className="font-sans text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-[#00E676]/15 text-[#00E676]">
                {account.ambiente === "production" ? "Ativo (Produção)" : "Ativo (Homologação)"}
              </span>
            </div>
            <p className="font-sans text-xs text-zinc-400 m-0">
              {account.mercado_pago_user_id
                ? `ID Vendedor: ${account.mercado_pago_user_id}`
                : "Sua conta está pronta para receber seus repasses automaticamente."}
            </p>
          </div>
        </div>

        <div className="pt-3.5 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-2">
          <span className="font-sans text-xs text-zinc-500">
            Conectado em:{" "}
            {account.connected_at
              ? new Date(account.connected_at).toLocaleDateString("pt-BR")
              : "Recente"}
          </span>

          {allowDisconnect && !confirmingDisconnect && (
            <button
              type="button"
              data-testid="mp-disconnect-trigger"
              onClick={() => setConfirmingDisconnect(true)}
              disabled={connecting}
              className="bg-transparent border-0 text-rose-400 hover:text-rose-300 font-sans text-xs font-semibold cursor-pointer inline-flex items-center gap-1 px-2 py-1"
            >
              <Unlink size={13} />
              <span>Desvincular</span>
            </button>
          )}
        </div>

        {allowDisconnect && confirmingDisconnect && (
          <div
            data-testid="mp-disconnect-confirm-box"
            className="rounded-xl bg-rose-500/10 border border-rose-500/35 p-3 space-y-2.5"
          >
            <p className="text-xs text-rose-200 m-0 leading-relaxed">
              Deseja desvincular sua conta do Mercado Pago? Os repasses automáticos serão pausados até nova conexão.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmingDisconnect(false)}
                className="px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-xs font-semibold text-zinc-300 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDisconnect()}
                disabled={connecting}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 border-0 text-xs font-bold text-white cursor-pointer"
              >
                Confirmar desvinculação
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      data-testid="mp-connect-box-disconnected"
      className="rounded-2xl bg-[#00E676]/[0.05] border border-[#00E676]/25 p-5 flex flex-col gap-3.5"
    >
      <div className="flex gap-3 items-start">
        <div className="w-10 h-10 rounded-xl bg-[#00E676]/15 flex items-center justify-center shrink-0">
          <CreditCard size={20} color="#00E676" />
        </div>
        <div>
          <h3 className="font-sans text-[15px] font-bold text-white m-0 mb-1">
            Receba seus pagamentos na hora
          </h3>
          <p className="font-sans text-[13px] text-zinc-300 m-0 leading-relaxed">
            Vincule sua conta do Mercado Pago para receber automaticamente seus repasses de corridas e serviços direto no seu saldo.
          </p>
          <p className="font-sans text-[11.5px] text-amber-300 mt-2 mb-0 leading-relaxed">
            ⚠️ Conecte sua conta pessoal ou comercial do Mercado Pago (não pode ser a mesma conta administradora da UBT).
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="px-3 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/35 text-rose-200 font-sans text-xs leading-relaxed">
          {errorMsg}
        </div>
      )}

      <button
        type="button"
        data-testid="mp-connect-box-cta"
        onClick={() => void startOAuth()}
        disabled={connecting}
        className="w-full py-3.5 px-4 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 font-sans text-sm font-extrabold cursor-pointer flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
      >
        {connecting ? (
          <>
            <RefreshCw size={17} className="animate-spin" />
            <span>Iniciando conexão...</span>
          </>
        ) : (
          <>
            <ExternalLink size={17} />
            <span>Conectar Mercado Pago</span>
          </>
        )}
      </button>
    </div>
  );
}

export default MercadoPagoConnectBox;
