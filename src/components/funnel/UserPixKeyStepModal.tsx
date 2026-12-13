import React, { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, Gift, KeyRound, Loader2, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { clearActivationStatusCache } from "@/hooks/useActivationStatus";
import { applyPixMask, getPixMaxLength, getPixPlaceholder } from "@/utils/masks";
import {
  validatePixKeyValue,
  type PixKeyType,
} from "@/components/finance/PixContingencyBanner";

export type PixStepTriggerReason = "godparent_commission" | "provider_onboarding" | "manual";

export interface UserPixKeyStepResult {
  ok: boolean;
  chave_pix: string;
  tipo_chave_pix: PixKeyType;
}

export interface UserPixKeyStepModalProps {
  isOpen: boolean;
  onClose: () => void;
  triggerReason?: PixStepTriggerReason;
  commissionAmount?: number;
  verticalName?: string;
  initialPixKey?: string | null;
  initialPixKeyType?: string | null;
  onSaved?: (result: UserPixKeyStepResult) => void;
}

const PIX_TYPE_OPTIONS: { value: PixKeyType; label: string }[] = [
  { value: "cpf", label: "CPF" },
  { value: "cnpj", label: "CNPJ" },
  { value: "email", label: "E-mail" },
  { value: "telefone", label: "Telefone" },
  { value: "aleatoria", label: "Chave Aleatória" },
];

function normalizeInitialType(raw?: string | null): PixKeyType {
  const normalized = String(raw || "").trim().toLowerCase();
  if (
    normalized === "cpf" ||
    normalized === "cnpj" ||
    normalized === "email" ||
    normalized === "telefone" ||
    normalized === "aleatoria"
  ) {
    return normalized;
  }
  return "cpf";
}

const formatBRL = (val: number) =>
  "R$ " + Number(val || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function UserPixKeyStepModal({
  isOpen,
  onClose,
  triggerReason = "manual",
  commissionAmount = 0,
  verticalName,
  initialPixKey,
  initialPixKeyType,
  onSaved,
}: UserPixKeyStepModalProps) {
  const [tipo, setTipo] = useState<PixKeyType>(() => normalizeInitialType(initialPixKeyType));
  const [chave, setChave] = useState<string>(initialPixKey || "");
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setTipo(normalizeInitialType(initialPixKeyType));
    setChave(initialPixKey || "");
    setErrorMsg(null);
  }, [isOpen, initialPixKey, initialPixKeyType]);

  if (!isOpen) return null;

  const isGodparentTrigger = triggerReason === "godparent_commission";
  const isProviderTrigger = triggerReason === "provider_onboarding";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const trimmed = chave.trim();
    const validationErr = validatePixKeyValue(tipo, trimmed);
    if (validationErr) {
      setErrorMsg(validationErr);
      return;
    }

    setSaving(true);
    try {
      const { data, error } = await (supabase as any).rpc("save_my_pix_key", {
        p_chave_pix: trimmed,
        p_tipo_chave_pix: tipo,
      });

      if (error) throw error;

      clearActivationStatusCache();
      toast.success(
        isProviderTrigger
          ? "Chave-Pix salva! Avançando para o Vínculo Mercado Pago..."
          : "Chave-Pix cadastrada com sucesso!",
      );

      onSaved?.({
        ok: true,
        chave_pix: String(data?.chave_pix || trimmed),
        tipo_chave_pix: normalizeInitialType(data?.tipo_chave_pix || tipo),
      });
    } catch (err: any) {
      const msg = err?.message || "Não foi possível salvar sua Chave-Pix. Tente novamente.";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      data-testid="user-pix-key-step-modal"
      data-trigger={triggerReason}
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-pix-step-title"
      className="fixed inset-0 z-[2000] flex items-center justify-center p-3 sm:p-4 overflow-y-auto bg-black/80 backdrop-blur-sm"
    >
      <div className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden rounded-3xl bg-[#121215] border border-zinc-800 shadow-[0_24px_80px_rgba(0,0,0,0.8)] text-zinc-100">
        {/* Header fixo */}
        <div className="shrink-0 flex items-start justify-between gap-3 px-5 py-4 border-b border-zinc-800 bg-[#09090B]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#00E676]/15 border border-[#00E676]/40 flex items-center justify-center text-[#00E676] shrink-0">
              {isGodparentTrigger ? <Gift className="w-5 h-5" /> : <KeyRound className="w-5 h-5" />}
            </div>
            <div>
              <span className="text-[10px] font-mono uppercase tracking-widest text-[#00E676] font-bold block">
                Etapa 2 de 3 · Chave-Pix
              </span>
              <h2
                id="user-pix-step-title"
                className="font-display text-base sm:text-lg font-extrabold text-white m-0 leading-tight"
              >
                Cadastre sua Chave-Pix
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Fechar modal de Chave-Pix"
            className="shrink-0 p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition cursor-pointer bg-transparent border-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Corpo rolável */}
        <form
          id="user-pix-step-form"
          onSubmit={handleSubmit}
          className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4"
        >
          <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-3.5 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-[#00E676] shrink-0 mt-0.5" />
            <p className="text-xs text-zinc-300 leading-relaxed m-0">
              {isGodparentTrigger
                ? commissionAmount > 0
                  ? `Você já recebeu ${formatBRL(commissionAmount)} em ganhos de compras e/ou vendas feitas através do Seu link UBT. Cadastre sua chave Pix para receber seus repasses.`
                  : "Você já recebeu ganhos de compras e/ou vendas feitas através do Seu link UBT. Cadastre sua chave Pix para receber seus repasses."
                : isProviderTrigger
                  ? `Para atuar na aba Vender${
                      verticalName ? ` em ${verticalName}` : ""
                    }, cadastre primeiro sua Chave-Pix. Em seguida, conectaremos sua conta Mercado Pago.`
                  : "Informe uma Chave-Pix vinculada ao seu CPF/CNPJ para liberar o selo Chave-Pix e receber ganhos do Seu link UBT."}
            </p>
          </div>

          <div className="space-y-2">
            <label className="block text-[11px] font-mono uppercase tracking-wider text-zinc-400 font-bold">
              Tipo da Chave-Pix
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {PIX_TYPE_OPTIONS.map((opt) => {
                const active = tipo === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setTipo(opt.value);
                      setChave("");
                      setErrorMsg(null);
                    }}
                    className={`px-3 py-2.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                      active
                        ? "bg-[#00E676]/15 border-[#00E676] text-[#00E676]"
                        : "bg-[#09090B] border-zinc-800 text-zinc-300 hover:border-zinc-700"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <label
              htmlFor="user-pix-step-input"
              className="block text-[11px] font-mono uppercase tracking-wider text-zinc-400 font-bold"
            >
              Sua Chave-Pix
            </label>
            <input
              id="user-pix-step-input"
              data-testid="user-pix-step-input"
              type="text"
              value={chave}
              maxLength={getPixMaxLength(tipo)}
              placeholder={getPixPlaceholder(tipo)}
              onChange={(e) => {
                setChave(applyPixMask(e.target.value, tipo));
                if (errorMsg) setErrorMsg(null);
              }}
              autoComplete="off"
              className="w-full rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] px-4 py-3 text-sm text-white placeholder-zinc-500 outline-none font-mono"
            />
            {errorMsg && (
              <p role="alert" data-testid="user-pix-step-error" className="text-xs text-rose-400 font-medium m-0">
                {errorMsg}
              </p>
            )}
          </div>
        </form>

        {/* Rodapé fixo */}
        <div className="shrink-0 px-5 py-4 border-t border-zinc-800 bg-[#09090B] flex items-center gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="px-4 py-3 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            Agora não
          </button>
          <button
            type="submit"
            form="user-pix-step-form"
            disabled={saving}
            data-testid="user-pix-step-submit"
            className="flex-1 py-3 px-4 rounded-xl bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-extrabold text-xs uppercase tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer border-0 transition disabled:opacity-60"
          >
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Salvando...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>{isProviderTrigger ? "Salvar e Avançar" : "Salvar Chave-Pix"}</span>
                {isProviderTrigger && <ArrowRight className="w-4 h-4" />}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

export default UserPixKeyStepModal;
