import React, { useEffect, useState } from "react";
import { CheckCircle2, KeyRound, Loader2, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { clearActivationStatusCache } from "@/hooks/useActivationStatus";
import {
  applyPixMask,
  getPixMaxLength,
  getPixPlaceholder,
} from "@/utils/masks";
import {
  validatePixKeyValue,
  type PixKeyType,
} from "@/components/finance/PixContingencyBanner";

export interface PixKeySaveResult {
  ok: boolean;
  chave_pix: string;
  tipo_chave_pix: PixKeyType;
  released_count: number;
  released_amount: number;
}

export interface PixKeyQuickModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialPixKey?: string | null;
  initialPixKeyType?: string | null;
  onSaved?: (result: PixKeySaveResult) => void;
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

function formatBrl(value: number): string {
  return Number(value || 0).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function PixKeyQuickModal({
  isOpen,
  onClose,
  initialPixKey,
  initialPixKeyType,
  onSaved,
}: PixKeyQuickModalProps) {
  const [tipo, setTipo] = useState<PixKeyType>(() => normalizeInitialType(initialPixKeyType));
  const [chave, setChave] = useState<string>(initialPixKey || "");
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setTipo(normalizeInitialType(initialPixKeyType));
    setChave(initialPixKey || "");
    setErrorMsg(null);
    setSuccessMsg(null);
  }, [isOpen, initialPixKey, initialPixKeyType]);

  if (!isOpen) return null;

  const handleTypeChange = (nextType: PixKeyType) => {
    setTipo(nextType);
    setChave("");
    setErrorMsg(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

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

      if (error) {
        throw error;
      }

      clearActivationStatusCache();

      const releasedCount = Number(data?.released_count || 0);
      const releasedAmount = Number(data?.released_amount || 0);
      const savedKey = String(data?.chave_pix || trimmed);
      const savedType = normalizeInitialType(data?.tipo_chave_pix || tipo);

      const feedback =
        releasedAmount > 0 || releasedCount > 0
          ? `Chave Pix salva! R$ ${formatBrl(releasedAmount)} enviados para auditoria financeira para repasse no dia 15.`
          : "Chave Pix salva com sucesso! Suas comissões de apadrinhamento serão repassadas no dia 15.";

      setSuccessMsg(feedback);
      toast.success(feedback);

      onSaved?.({
        ok: true,
        chave_pix: savedKey,
        tipo_chave_pix: savedType,
        released_count: releasedCount,
        released_amount: releasedAmount,
      });
    } catch (err: any) {
      const message =
        err?.message || "Não foi possível salvar sua Chave Pix. Tente novamente.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pix-key-quick-modal-title"
      data-testid="pix-key-quick-modal"
    >
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[#121215] border border-zinc-800 p-6 shadow-2xl space-y-5 max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#00E676]/15 border border-[#00E676]/30 flex items-center justify-center text-[#00E676] shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[10px] font-mono uppercase tracking-widest text-[#00E676] font-bold m-0">
                Recebimento de Comissões
              </p>
              <h2
                id="pix-key-quick-modal-title"
                className="font-display text-lg font-extrabold text-white m-0 mt-0.5"
              >
                {initialPixKey ? "Atualizar Chave Pix" : "Cadastrar Chave Pix"}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modal de Chave Pix"
            className="w-9 h-9 rounded-full bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Aviso transparente de titularidade e calendário */}
        <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-3.5 flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 text-[#00E676] shrink-0 mt-0.5" />
          <p className="text-xs text-zinc-300 leading-relaxed m-0">
            Informe uma Chave Pix vinculada ao seu próprio CPF/CNPJ. Suas comissões de apadrinhamento são fechadas no último dia útil do mês e repassadas no dia 15 (ou dia útil subsequente).
          </p>
        </div>

        {successMsg ? (
          <div
            data-testid="pix-key-quick-modal-success"
            className="rounded-2xl bg-[#00E676]/10 border border-[#00E676]/40 p-4 space-y-3"
          >
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-[#00E676] shrink-0 mt-0.5" />
              <p className="text-sm font-semibold text-zinc-100 m-0 leading-relaxed">
                {successMsg}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-full py-3 rounded-xl bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-extrabold text-xs uppercase tracking-wider cursor-pointer border-0 transition-colors"
            >
              Concluir
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <label className="block text-[11px] font-mono uppercase tracking-wider text-zinc-400 font-bold">
                Tipo da Chave Pix
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {PIX_TYPE_OPTIONS.map((opt) => {
                  const active = tipo === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => handleTypeChange(opt.value)}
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
                htmlFor="pix-key-quick-input"
                className="block text-[11px] font-mono uppercase tracking-wider text-zinc-400 font-bold"
              >
                Chave Pix
              </label>
              <input
                id="pix-key-quick-input"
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
                <p
                  role="alert"
                  className="text-xs text-rose-400 font-medium m-0"
                >
                  {errorMsg}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="px-4 py-3.5 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Agora não
              </button>
              <button
                type="submit"
                disabled={saving}
                data-testid="pix-key-quick-submit"
                className="flex-1 py-3.5 px-4 rounded-xl bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-extrabold text-xs uppercase tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer border-0 transition-colors disabled:opacity-60"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Salvando...</span>
                  </>
                ) : (
                  <span>Salvar Chave Pix</span>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

export default PixKeyQuickModal;
