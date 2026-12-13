import { useState } from "react";
import { ArrowRight, CheckCircle2, Loader2, ShoppingBag, Sparkles, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { clearActivationStatusCache } from "@/hooks/useActivationStatus";

export interface UserWelcomeOnboardModalProps {
  isOpen: boolean;
  userId?: string | null;
  userName?: string | null;
  onClose: () => void;
  onCompleted?: () => void;
}

export function UserWelcomeOnboardModal({
  isOpen,
  userId,
  userName,
  onClose,
  onCompleted,
}: UserWelcomeOnboardModalProps) {
  const [saving, setSaving] = useState(false);

  if (!isOpen) return null;

  const firstName = String(userName || "").trim().split(" ")[0] || "";

  const handleConfirm = async () => {
    setSaving(true);
    try {
      try {
        sessionStorage.removeItem("ubt_show_welcome_onboard_modal");
        if (userId) {
          localStorage.setItem(`ubt_welcome_seen_${userId}`, "1");
        }
        localStorage.setItem("ubt_onboarded_cliente", "true");
        localStorage.setItem("ubt_tour_completed_cliente", "true");
        localStorage.setItem("tour_completed", "true");
      } catch {
        // ignore storage errors
      }

      if (typeof (supabase as any).rpc === "function") {
        await (supabase as any).rpc("mark_my_welcome_modal_seen").catch(() => {});
      }
      clearActivationStatusCache();
      onCompleted?.();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      data-testid="user-welcome-onboard-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-welcome-onboard-title"
      className="fixed inset-0 z-[2000] flex items-center justify-center p-3 sm:p-4 overflow-y-auto bg-black/80 backdrop-blur-sm"
    >
      <div className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden rounded-3xl bg-[#121215] border border-zinc-800 shadow-[0_24px_80px_rgba(0,0,0,0.8)] text-zinc-100">
        {/* Header fixo */}
        <div className="shrink-0 flex items-start justify-between gap-3 px-5 py-4 border-b border-zinc-800 bg-[#09090B]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#00E676]/15 border border-[#00E676]/40 flex items-center justify-center text-[#00E676] shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <span className="inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-widest text-[#00E676] font-bold">
                <CheckCircle2 className="w-3 h-3" /> Etapa 1 de 3 · Onboard
              </span>
              <h2
                id="user-welcome-onboard-title"
                className="font-display text-base sm:text-lg font-extrabold text-white m-0 leading-tight"
              >
                {firstName ? `Bem-vindo, ${firstName}!` : "Bem-vindo à UBT!"}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={saving}
            aria-label="Fechar boas-vindas"
            className="shrink-0 p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition cursor-pointer bg-transparent border-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Corpo rolável */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-5 space-y-4">
          <p className="text-sm sm:text-base font-semibold text-zinc-100 leading-relaxed m-0">
            Bem-vindo à UBT! Você já pode contratar serviços e comprar produtos em toda Ubatuba.
          </p>

          <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-4 space-y-2.5 text-xs text-zinc-300">
            <div className="flex items-start gap-2.5">
              <ShoppingBag className="w-4 h-4 text-[#00E676] shrink-0 mt-0.5" />
              <span>
                Na aba <strong className="text-white">Comprar</strong>, acesse mototáxis, carros,
                pizzas, adegas, diaristas, ambulantes, Côco &amp; Cia e Arte &amp; Cultura.
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>
                Quer prestar serviços ou vender? Basta alternar para a aba{" "}
                <strong className="text-white">Vender</strong> quando quiser — sua{" "}
                <strong className="text-amber-300">Chave-Pix</strong> e o{" "}
                <strong className="text-emerald-300">Vínculo MP</strong> só serão pedidos quando
                você precisar receber.
              </span>
            </div>
          </div>
        </div>

        {/* Rodapé fixo */}
        <div className="shrink-0 px-5 py-4 border-t border-zinc-800 bg-[#09090B]">
          <button
            type="button"
            data-testid="welcome-onboard-cta"
            disabled={saving}
            onClick={() => void handleConfirm()}
            className="w-full py-3.5 px-5 rounded-xl bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-extrabold text-sm inline-flex items-center justify-center gap-2 cursor-pointer border-0 transition disabled:opacity-60"
          >
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Ativando...</span>
              </>
            ) : (
              <>
                <span>Começar a Comprar</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

export default UserWelcomeOnboardModal;
