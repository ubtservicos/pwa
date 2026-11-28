import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  Info,
  Link2,
  Loader2,
  ShieldCheck,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";

export const MP_RETURN_TO_STORAGE_KEY = "ubt_mp_return_to";
export const MP_REGISTRATION_URL = "https://www.mercadopago.com.br/registration-mp";

export interface MercadoPagoConnectModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Rota interna para retornar automaticamente após o callback em /app/config/financeiro */
  returnTo?: string;
}

export function MercadoPagoConnectModal({
  isOpen,
  onClose,
  returnTo,
}: MercadoPagoConnectModalProps) {
  const [mode, setMode] = useState<"ask" | "no_account">("ask");
  const [connecting, setConnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setMode("ask");
      setConnecting(false);
      setErrorMsg(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const startOAuth = async () => {
    setConnecting(true);
    setErrorMsg(null);
    try {
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      const redirectUri = `${origin}/app/config/financeiro`;
      const effectiveReturnTo =
        returnTo ||
        (typeof window !== "undefined" ? window.location.pathname : "/app/home");

      try {
        if (effectiveReturnTo && effectiveReturnTo.startsWith("/") && effectiveReturnTo !== "/app/config/financeiro") {
          sessionStorage.setItem(MP_RETURN_TO_STORAGE_KEY, effectiveReturnTo);
        } else {
          sessionStorage.removeItem(MP_RETURN_TO_STORAGE_KEY);
        }
      } catch {
        // ignore storage errors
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
            "Não foi possível iniciar o OAuth do Mercado Pago. Tente novamente.",
        );
      }

      window.location.assign(data.oauth_url);
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao iniciar vínculo com o Mercado Pago.");
      setConnecting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="mp-connect-modal-title"
      className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
    >
      <div className="relative w-full max-w-md rounded-3xl bg-[#121215] border border-zinc-800 p-6 shadow-2xl text-zinc-100 space-y-5">
        <button
          type="button"
          onClick={onClose}
          disabled={connecting}
          aria-label="Fechar modal"
          className="absolute top-4 right-4 p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-800/80 transition-colors cursor-pointer bg-transparent border-0"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Header */}
        <div className="flex items-start gap-3 pr-8">
          <div className="w-11 h-11 rounded-2xl bg-[#00E676]/15 border border-[#00E676]/30 flex items-center justify-center text-[#00E676] shrink-0">
            <Link2 className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[10px] font-mono uppercase tracking-widest text-[#00E676] font-bold block">
              Passo 3 · Pagamentos e Repasses
            </span>
            <h2
              id="mp-connect-modal-title"
              className="font-display text-lg font-extrabold text-white m-0 mt-0.5 leading-snug"
            >
              {mode === "ask"
                ? "Você já tem conta no Mercado Pago?"
                : "Crie sua conta gratuita no Mercado Pago"}
            </h2>
          </div>
        </div>

        {mode === "ask" ? (
          <div className="space-y-3">
            <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed m-0">
              Para receber repasses automáticos de serviços, comissões de apadrinhamento ou de Associação, conecte sua conta do Mercado Pago com segurança via OAuth oficial.
            </p>

            <button
              type="button"
              disabled={connecting}
              onClick={() => void startOAuth()}
              className="w-full py-3.5 px-4 rounded-2xl bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-extrabold text-xs sm:text-sm uppercase tracking-wider flex items-center justify-center gap-2 transition-all cursor-pointer border-0 disabled:opacity-60"
            >
              {connecting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Redirecionando ao Mercado Pago...</span>
                </>
              ) : (
                <>
                  <span>Sim, já tenho conta (Vincular agora)</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            <button
              type="button"
              disabled={connecting}
              onClick={() => {
                setErrorMsg(null);
                setMode("no_account");
              }}
              className="w-full py-3.5 px-4 rounded-2xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-100 font-display font-bold text-xs sm:text-sm transition-colors cursor-pointer"
            >
              Ainda não tenho conta
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Aviso transparente obrigatório */}
            <div className="p-3.5 rounded-2xl bg-sky-500/10 border border-sky-500/30 flex items-start gap-2.5 text-left">
              <Info className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
              <p className="text-xs text-sky-100 leading-relaxed m-0">
                <strong>Transparência:</strong> A UBT Serviços não é uma empresa do Mercado Pago. Operamos a parte de pagamentos, split e repasses com segurança utilizando a infraestrutura regulada deles.
              </p>
            </div>

            {/* Passos curtos */}
            <ol className="m-0 pl-0 list-none space-y-2.5 text-xs text-zinc-300">
              <li className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-[#00E676]/15 border border-[#00E676]/40 text-[#00E676] font-mono text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                  1
                </span>
                <span>
                  Crie sua conta gratuita no Mercado Pago usando o <strong className="text-white">mesmo CPF/CNPJ</strong> do seu cadastro na UBT.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-[#00E676]/15 border border-[#00E676]/40 text-[#00E676] font-mono text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                  2
                </span>
                <span>Conclua a verificação básica de identidade no Mercado Pago.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-[#00E676]/15 border border-[#00E676]/40 text-[#00E676] font-mono text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                  3
                </span>
                <span>
                  Volte para esta tela e toque em <strong className="text-white">“Já criei minha conta, vincular agora”</strong>.
                </span>
              </li>
            </ol>

            {/* Ações */}
            <div className="space-y-2.5 pt-1">
              <a
                href={MP_REGISTRATION_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-3 px-4 rounded-2xl bg-[#009EE3]/15 hover:bg-[#009EE3]/25 border border-[#009EE3]/40 text-sky-200 font-display font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors no-underline"
              >
                <span>Criar conta no Mercado Pago</span>
                <ExternalLink className="w-4 h-4" />
              </a>

              <button
                type="button"
                disabled={connecting}
                onClick={() => void startOAuth()}
                className="w-full py-3.5 px-4 rounded-2xl bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-extrabold text-xs sm:text-sm uppercase tracking-wider flex items-center justify-center gap-2 transition-all cursor-pointer border-0 disabled:opacity-60"
              >
                {connecting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Conectando...</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-4 h-4" />
                    <span>Já criei minha conta, vincular agora</span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={connecting}
                onClick={() => {
                  setErrorMsg(null);
                  setMode("ask");
                }}
                className="w-full py-2 text-xs text-zinc-400 hover:text-white inline-flex items-center justify-center gap-1.5 bg-transparent border-0 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Voltar</span>
              </button>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200 leading-relaxed">
            {errorMsg}
          </div>
        )}
      </div>
    </div>
  );
}

export default MercadoPagoConnectModal;
