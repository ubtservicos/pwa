import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, KeyRound, Loader2, Pencil, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import {
  applyPixMask,
  getPixMaxLength,
  getPixPlaceholder,
} from "@/utils/masks";
import {
  validatePixKeyValue,
  type PixKeyType,
} from "@/components/finance/PixContingencyBanner";

export interface AssociationPixStatus {
  association_id: string | null;
  has_pix_key: boolean;
  chave_pix: string | null;
  tipo_chave_pix: string | null;
  contingent_amount: number;
  audit_pending_amount: number;
  pending_amount: number;
  paid_amount: number;
  next_payout_date: string | null;
}

export interface AssociationPixStatusBannerProps {
  associationId?: string | null;
  associationName?: string | null;
  className?: string;
}

const PIX_TYPE_OPTIONS: { value: PixKeyType; label: string }[] = [
  { value: "cnpj", label: "CNPJ" },
  { value: "cpf", label: "CPF" },
  { value: "email", label: "E-mail" },
  { value: "telefone", label: "Telefone" },
  { value: "aleatoria", label: "Chave Aleatória" },
];

function normalizePixType(raw?: string | null): PixKeyType {
  const value = String(raw || "").trim().toLowerCase();
  if (
    value === "cnpj" ||
    value === "cpf" ||
    value === "email" ||
    value === "telefone" ||
    value === "aleatoria"
  ) {
    return value;
  }
  return "cnpj";
}

function formatBrl(value: number): string {
  return Number(value || 0).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatDateBr(iso?: string | null): string | null {
  if (!iso || typeof iso !== "string") return null;
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return iso;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function AssociationPixStatusBanner({
  associationId,
  associationName,
  className = "",
}: AssociationPixStatusBannerProps) {
  const [status, setStatus] = useState<AssociationPixStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [tipo, setTipo] = useState<PixKeyType>("cnpj");
  const [chave, setChave] = useState("");
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    if (!associationId) {
      setStatus(null);
      return;
    }

    setLoading(true);
    try {
      if (typeof (supabase as any).rpc !== "function") {
        setStatus(null);
        return;
      }
      const { data, error } = await (supabase as any).rpc("get_association_pix_status", {
        p_associacao_id: associationId,
      });
      if (error || !data || typeof data !== "object" || !("has_pix_key" in data)) {
        setStatus(null);
        return;
      }
      const next: AssociationPixStatus = {
        association_id: (data as any).association_id ?? associationId,
        has_pix_key: Boolean((data as any).has_pix_key),
        chave_pix: (data as any).chave_pix ?? null,
        tipo_chave_pix: (data as any).tipo_chave_pix ?? null,
        contingent_amount: Number((data as any).contingent_amount || 0),
        audit_pending_amount: Number((data as any).audit_pending_amount || 0),
        pending_amount: Number((data as any).pending_amount || 0),
        paid_amount: Number((data as any).paid_amount || 0),
        next_payout_date: (data as any).next_payout_date ?? null,
      };
      setStatus(next);
      setTipo(normalizePixType(next.tipo_chave_pix));
      setChave(next.chave_pix || "");
    } catch {
      setStatus(null);
    } finally {
      setLoading(false);
    }
  }, [associationId]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!associationId) return;

    setErrorMsg(null);
    const trimmed = chave.trim();
    const validationErr = validatePixKeyValue(tipo, trimmed);
    if (validationErr) {
      setErrorMsg(validationErr);
      return;
    }

    setSaving(true);
    try {
      const { data, error } = await (supabase as any).rpc(
        "admin_update_association_pix_key",
        {
          p_associacao_id: associationId,
          p_chave_pix: trimmed,
          p_tipo_chave_pix: tipo,
        },
      );
      if (error) throw error;

      const releasedAmount = Number(data?.released_amount || 0);
      const releasedCount = Number(data?.released_count || 0);
      toast.success(
        releasedCount > 0 || releasedAmount > 0
          ? `Chave Pix da Associação salva! R$ ${formatBrl(releasedAmount)} enviados para auditoria financeira (repasse dia 15).`
          : "Chave Pix oficial da Associação atualizada com sucesso!",
      );
      setEditing(false);
      await loadStatus();
    } catch (err: any) {
      const msg =
        err?.message || "Não foi possível salvar a Chave Pix da Associação.";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  if (!associationId || loading || !status) {
    return null;
  }

  const nextPayoutBr = formatDateBr(status.next_payout_date);

  const inlineForm = editing ? (
    <form
      onSubmit={handleSave}
      data-testid="association-pix-inline-form"
      className="mt-3 pt-3 border-t border-zinc-800 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-300 font-bold">
          Chave Pix Oficial da Associação
        </span>
        <button
          type="button"
          onClick={() => {
            setEditing(false);
            setErrorMsg(null);
          }}
          className="text-xs text-zinc-400 hover:text-white inline-flex items-center gap-1 bg-transparent border-0 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
          <span>Cancelar</span>
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {PIX_TYPE_OPTIONS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            onClick={() => {
              setTipo(opt.value);
              setChave("");
              setErrorMsg(null);
            }}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
              tipo === opt.value
                ? "bg-[#00E676]/15 border-[#00E676] text-[#00E676]"
                : "bg-[#09090B] border-zinc-800 text-zinc-300 hover:border-zinc-700"
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <input
          type="text"
          value={chave}
          maxLength={getPixMaxLength(tipo)}
          placeholder={getPixPlaceholder(tipo)}
          onChange={(e) => {
            setChave(applyPixMask(e.target.value, tipo));
            if (errorMsg) setErrorMsg(null);
          }}
          className="flex-1 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] px-3.5 py-2.5 text-xs text-white placeholder-zinc-500 outline-none font-mono"
        />
        <button
          type="submit"
          disabled={saving}
          className="px-4 py-2.5 rounded-xl bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-extrabold text-xs uppercase tracking-wider inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer border-0 disabled:opacity-60"
        >
          {saving ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Salvando...</span>
            </>
          ) : (
            <span>Salvar Chave Pix</span>
          )}
        </button>
      </div>

      {errorMsg && (
        <p role="alert" className="text-xs text-rose-400 font-medium m-0">
          {errorMsg}
        </p>
      )}
    </form>
  ) : null;

  if (status.has_pix_key) {
    return (
      <div
        data-testid="association-pix-configured-badge"
        className={`rounded-2xl bg-emerald-500/10 border border-[#00E676]/35 p-3.5 ${className}`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-[#00E676] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-[#00E676]">
                  Chave Pix Configurada · Repasse Dia 15
                </span>
                {status.chave_pix && (
                  <span className="font-mono text-[11px] text-emerald-200/90 bg-emerald-950/60 border border-emerald-500/25 px-2 py-0.5 rounded-md">
                    {status.tipo_chave_pix ? `${status.tipo_chave_pix.toUpperCase()}: ` : ""}
                    {status.chave_pix}
                  </span>
                )}
              </div>

              {(status.pending_amount > 0 || status.audit_pending_amount > 0) && (
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-300">
                  {status.pending_amount > 0 && (
                    <span>
                      Previsto dia 15{nextPayoutBr ? ` (${nextPayoutBr})` : ""}:{" "}
                      <strong className="text-[#00E676]">R$ {formatBrl(status.pending_amount)}</strong>
                    </span>
                  )}
                  {status.audit_pending_amount > 0 && (
                    <span>
                      Em auditoria financeira:{" "}
                      <strong className="text-sky-300">R$ {formatBrl(status.audit_pending_amount)}</strong>
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {!editing && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="self-start sm:self-center px-3 py-1.5 rounded-lg bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Pencil className="w-3 h-3" />
              <span>Atualizar Chave</span>
            </button>
          )}
        </div>

        {inlineForm}
      </div>
    );
  }

  return (
    <div
      data-testid="association-pix-missing-alert"
      className={`rounded-2xl bg-amber-500/10 border border-amber-500/35 p-4 ${className}`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
            <AlertTriangle className="w-4 h-4" />
          </div>
          <div className="space-y-1">
            <p className="text-xs sm:text-sm font-bold text-amber-200 m-0 leading-snug">
              Chave Pix da Associação não cadastrada
              {associationName ? ` (${associationName})` : ""}
            </p>
            <p className="text-xs text-amber-100/80 m-0 leading-relaxed">
              Chave Pix da Associação não cadastrada — os repasses de 0,5% ficarão contingenciados até o cadastro da Chave Pix oficial da entidade.
            </p>
            {status.contingent_amount > 0 && (
              <p className="text-[11px] font-mono text-amber-300 font-bold m-0">
                Saldo contingenciado atual: R$ {formatBrl(status.contingent_amount)}
              </p>
            )}
          </div>
        </div>

        {!editing && (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="px-4 py-2.5 rounded-xl bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-extrabold text-xs uppercase tracking-wider inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer border-0 transition-colors"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Cadastrar Chave Pix</span>
          </button>
        )}
      </div>

      {inlineForm}
    </div>
  );
}

export default AssociationPixStatusBanner;
