import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  Calendar,
  CreditCard,
  Gift,
  Heart,
  Landmark,
  Loader2,
  RefreshCw,
  Save,
  ShieldCheck,
  Star,
  User,
  Users,
} from "lucide-react";
import { Card, GhostButton, Pill, PrimaryButton } from "@/components/admin/ui";
import { useAdminToast } from "@/components/admin/AdminToast";
import { supabase } from "@/lib/supabase";

interface PlatformFinancialSettingsRow {
  id: number;
  ubt_total_fee_percent: number;
  ubt_profit_percent: number;
  premio_trabalhador_percent: number;
  premio_consumidor_percent: number;
  godparent_tomador_percent: number;
  godparent_prestador_percent: number;
  associacao_percent: number;
  credit_card_fee_percent: number;
  min_payout_amount: number;
  caixinhas_payout_day: number;
  third_party_payout_day: number;
  updated_at?: string | null;
}

const DEFAULT_SETTINGS: PlatformFinancialSettingsRow = {
  id: 1,
  ubt_total_fee_percent: 10.0,
  ubt_profit_percent: 7.5,
  premio_trabalhador_percent: 0.5,
  premio_consumidor_percent: 0.5,
  godparent_tomador_percent: 0.5,
  godparent_prestador_percent: 0.5,
  associacao_percent: 0.5,
  credit_card_fee_percent: 4.99,
  min_payout_amount: 0.0,
  caixinhas_payout_day: 10,
  third_party_payout_day: 15,
};

type SliceKey =
  | "ubt_profit_percent"
  | "associacao_percent"
  | "premio_trabalhador_percent"
  | "premio_consumidor_percent"
  | "godparent_tomador_percent"
  | "godparent_prestador_percent";

const UBT_SLICES: Array<{
  key: SliceKey;
  label: string;
  hint: string;
  Icon: any;
  color: string;
}> = [
  {
    key: "ubt_profit_percent",
    label: "UBT (Lucro Líquido)",
    hint: "Receita operacional líquida da plataforma",
    Icon: Building2,
    color: "#F5A623",
  },
  {
    key: "associacao_percent",
    label: "Associação da Categoria",
    hint: "Fundo da associação (ou Caixinha Sem Associação)",
    Icon: Users,
    color: "#2B6EE8",
  },
  {
    key: "premio_trabalhador_percent",
    label: "Prêmio Trabalhador (Dia 10)",
    hint: "Caixinha de premiação para quem vende na UBT",
    Icon: Gift,
    color: "#9B59B6",
  },
  {
    key: "premio_consumidor_percent",
    label: "Prêmio Consumidor (Dia 10)",
    hint: "Caixinha de premiação para quem compra na UBT",
    Icon: Star,
    color: "#E84040",
  },
  {
    key: "godparent_tomador_percent",
    label: "Padrinho do Cliente (Dia 15)",
    hint: "Comissão vitalícia para quem indicou o cliente",
    Icon: Heart,
    color: "#00E676",
  },
  {
    key: "godparent_prestador_percent",
    label: "Padrinho do Vendedor (Dia 15)",
    hint: "Comissão vitalícia para quem indicou o parceiro",
    Icon: Heart,
    color: "#10B981",
  },
];

const formatBRL = (value: number) =>
  "R$ " +
  (Number(value) || 0).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

export default function AdminSplitPage() {
  const toast = useAdminToast();
  const navigate = useNavigate();

  const [settings, setSettings] = useState<PlatformFinancialSettingsRow>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const { data, error } = await supabase
        .from("platform_financial_settings")
        .select(
          "id, ubt_total_fee_percent, ubt_profit_percent, premio_trabalhador_percent, premio_consumidor_percent, godparent_tomador_percent, godparent_prestador_percent, associacao_percent, credit_card_fee_percent, min_payout_amount, caixinhas_payout_day, third_party_payout_day, updated_at",
        )
        .eq("id", 1)
        .maybeSingle();

      if (error) throw error;

      if (data) {
        const row = data as any;
        setSettings({
          id: 1,
          ubt_total_fee_percent: Number(row.ubt_total_fee_percent ?? 10),
          ubt_profit_percent: Number(row.ubt_profit_percent ?? 7.5),
          premio_trabalhador_percent: Number(row.premio_trabalhador_percent ?? 0.5),
          premio_consumidor_percent: Number(row.premio_consumidor_percent ?? 0.5),
          godparent_tomador_percent: Number(row.godparent_tomador_percent ?? 0.5),
          godparent_prestador_percent: Number(row.godparent_prestador_percent ?? 0.5),
          associacao_percent: Number(row.associacao_percent ?? 0.5),
          credit_card_fee_percent: Number(row.credit_card_fee_percent ?? 4.99),
          min_payout_amount: Number(row.min_payout_amount ?? 0),
          caixinhas_payout_day: Number(row.caixinhas_payout_day ?? 10),
          third_party_payout_day: Number(row.third_party_payout_day ?? 15),
          updated_at: row.updated_at || null,
        });
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao carregar platform_financial_settings.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const ubtTotalPercent = Number(
    (
      settings.ubt_profit_percent +
      settings.associacao_percent +
      settings.premio_trabalhador_percent +
      settings.premio_consumidor_percent +
      settings.godparent_tomador_percent +
      settings.godparent_prestador_percent
    ).toFixed(2),
  );

  const sellerNetPercent = Number((100 - ubtTotalPercent).toFixed(2));
  const isSlicesValid = ubtTotalPercent >= 0 && ubtTotalPercent <= 50 && sellerNetPercent >= 50;
  const isCardFeeValid =
    settings.credit_card_fee_percent >= 0 && settings.credit_card_fee_percent <= 20;
  const isMinPayoutValid = settings.min_payout_amount >= 0;
  const isDaysValid =
    settings.caixinhas_payout_day >= 1 &&
    settings.caixinhas_payout_day <= 28 &&
    settings.third_party_payout_day >= 1 &&
    settings.third_party_payout_day <= 28;

  const canSave = isSlicesValid && isCardFeeValid && isMinPayoutValid && isDaysValid && !saving;

  const handleSliceChange = (key: SliceKey, raw: string) => {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    setSettings((prev) => ({
      ...prev,
      [key]: Number(parsed.toFixed(2)),
    }));
  };

  const handleSave = async () => {
    if (!canSave) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      // 1) Atualiza parâmetros oficiais via RPC auditada (Compliance + Admin Audit Logs)
      const { error: rpcError } = await (supabase as any).rpc("admin_update_financial_settings", {
        p_min_payout_amount: Number(settings.min_payout_amount.toFixed(2)),
        p_credit_card_fee_percent: Number(settings.credit_card_fee_percent.toFixed(2)),
        p_caixinhas_payout_day: Math.round(settings.caixinhas_payout_day),
        p_third_party_payout_day: Math.round(settings.third_party_payout_day),
      });
      if (rpcError) throw rpcError;

      // 2) Atualiza fatias da taxa de serviço na fonte única platform_financial_settings (id = 1)
      const { error: sliceError } = await supabase
        .from("platform_financial_settings")
        .update({
          ubt_total_fee_percent: ubtTotalPercent,
          ubt_profit_percent: Number(settings.ubt_profit_percent.toFixed(2)),
          associacao_percent: Number(settings.associacao_percent.toFixed(2)),
          premio_trabalhador_percent: Number(settings.premio_trabalhador_percent.toFixed(2)),
          premio_consumidor_percent: Number(settings.premio_consumidor_percent.toFixed(2)),
          godparent_tomador_percent: Number(settings.godparent_tomador_percent.toFixed(2)),
          godparent_prestador_percent: Number(settings.godparent_prestador_percent.toFixed(2)),
          updated_at: new Date().toISOString(),
        } as any)
        .eq("id", 1);
      if (sliceError) throw sliceError;

      // 3) Sincroniza taxa_intermediacao_padrao_pct em nfse_config_fiscal (não-bloqueante)
      try {
        await (supabase as any)
          .from("nfse_config_fiscal")
          .update({
            taxa_intermediacao_padrao_pct: ubtTotalPercent,
            updated_at: new Date().toISOString(),
          })
          .eq("id", 1);
      } catch {
        // non-blocking
      }

      toast.show("Parâmetros financeiros salvos em platform_financial_settings!");
      await loadSettings();
    } catch (err: any) {
      const msg = err?.message || "Erro ao atualizar parâmetros financeiros.";
      setErrorMsg(msg);
      toast.show(`Erro ao salvar: ${msg}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      data-testid="admin-split-page"
      className="p-4 sm:p-6 md:p-8 max-w-5xl mx-auto space-y-6"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-2xl font-extrabold text-white m-0">
              Taxa de Serviço & Split Oficial
            </h1>
            <Pill bg="rgba(0,230,118,0.14)" color="#00E676" size="sm">
              <span className="inline-flex items-center gap-1">
                <ShieldCheck size={12} /> Fonte Única: platform_financial_settings
              </span>
            </Pill>
          </div>
          <p className="text-xs sm:text-sm text-zinc-400 mt-1.5 m-0">
            Sincronizado em tempo real com o motor Mercado Pago (payment-gateway), Livro-Razão do
            Split e Fechamento Dia 10/Dia 15. Frete de delivery permanece 100% isento para o
            estabelecimento.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <GhostButton onClick={() => navigate("/admin/financeiro/fechamento")}>
            Fechamento & Repasses →
          </GhostButton>
          <GhostButton onClick={() => navigate("/admin/financeiro/contas-ubt")}>
            <span className="inline-flex items-center gap-1.5">
              <Landmark size={14} /> Contas UBT & PIX
            </span>
          </GhostButton>
          <GhostButton onClick={() => void loadSettings()} disabled={loading}>
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          </GhostButton>
        </div>
      </div>

      {errorMsg && (
        <div
          data-testid="admin-split-error"
          className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200 flex items-center gap-2"
        >
          <AlertCircle size={15} className="shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {loading ? (
        <Card className="p-10 flex items-center justify-center gap-2 text-zinc-400 text-sm">
          <Loader2 size={18} className="animate-spin text-[#00E676]" />
          <span>Carregando parâmetros oficiais do banco...</span>
        </Card>
      ) : (
        <>
          {/* KPIs Resumo */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Card className="p-4 border border-zinc-800 bg-[#121215]">
              <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                Repasse Líquido ao Vendedor / Loja
              </div>
              <div
                data-testid="admin-split-seller-pct"
                className="font-display text-2xl font-extrabold text-[#00E676] mt-1"
              >
                {sellerNetPercent.toFixed(2)}%
              </div>
              <div className="text-[11px] text-zinc-500 mt-1">
                Em R$ 100,00 de serviço/produtos → {formatBRL(sellerNetPercent)}
              </div>
            </Card>

            <Card className="p-4 border border-zinc-800 bg-[#121215]">
              <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                Taxa Total UBT (application_fee)
              </div>
              <div
                data-testid="admin-split-ubt-total-pct"
                className="font-display text-2xl font-extrabold text-amber-400 mt-1"
              >
                {ubtTotalPercent.toFixed(2)}%
              </div>
              <div className="text-[11px] text-zinc-500 mt-1">
                Em R$ 100,00 → {formatBRL(ubtTotalPercent)} (base oficial da NFS-e)
              </div>
            </Card>

            <Card className="p-4 border border-zinc-800 bg-[#121215]">
              <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                Gross-Up Cartão · PIX 0%
              </div>
              <div
                data-testid="admin-split-card-fee-pct"
                className="font-display text-2xl font-extrabold text-sky-400 mt-1"
              >
                {settings.credit_card_fee_percent.toFixed(2)}%
              </div>
              <div className="text-[11px] text-zinc-500 mt-1">
                PIX sem acréscimo · Fechamento dias {settings.caixinhas_payout_day} e{" "}
                {settings.third_party_payout_day}
              </div>
            </Card>
          </div>

          {/* Composição das Fatias da Taxa UBT */}
          <Card className="p-5 sm:p-6 border border-zinc-800 bg-[#121215] space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold text-white m-0">
                  Composição da Taxa de Serviço ({ubtTotalPercent.toFixed(2)}%)
                </h2>
                <p className="text-xs text-zinc-400 m-0 mt-0.5">
                  A soma das 6 fatias abaixo define automaticamente a taxa total UBT e o repasse
                  líquido ao parceiro.
                </p>
              </div>
              <div className="inline-flex items-center gap-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-3 py-1.5 text-xs font-bold text-emerald-300">
                <User size={14} />
                <span>Vendedor recebe {sellerNetPercent.toFixed(2)}%</span>
              </div>
            </div>

            <div className="divide-y divide-zinc-800/80">
              {UBT_SLICES.map((slice) => {
                const value = settings[slice.key];
                return (
                  <div
                    key={slice.key}
                    className="py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                        style={{ backgroundColor: `${slice.color}18`, color: slice.color }}
                      >
                        <slice.Icon size={16} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white">{slice.label}</div>
                        <div className="text-[11px] text-zinc-400">{slice.hint}</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 ml-auto">
                      <input
                        data-testid={`split-input-${slice.key}`}
                        type="number"
                        min={0}
                        max={50}
                        step={0.1}
                        value={value}
                        onChange={(e) => handleSliceChange(slice.key, e.target.value)}
                        className="w-24 h-9 px-3 rounded-lg bg-[#09090B] border border-zinc-700 focus:border-[#00E676] text-right text-sm font-bold text-white outline-none"
                      />
                      <span className="text-xs font-bold text-zinc-400 w-4">%</span>
                      <span className="text-xs text-zinc-400 w-24 text-right font-mono">
                        ≈ {formatBRL(value)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Barra visual 100% */}
            <div className="space-y-2">
              <div className="h-3 rounded-full overflow-hidden flex bg-[#09090B] border border-zinc-800">
                <div
                  style={{ width: `${Math.max(0, sellerNetPercent)}%`, backgroundColor: "#00E676" }}
                  title={`Vendedor: ${sellerNetPercent}%`}
                />
                {UBT_SLICES.map((s) => (
                  <div
                    key={s.key}
                    style={{
                      width: `${Math.max(0, settings[s.key])}%`,
                      backgroundColor: s.color,
                    }}
                    title={`${s.label}: ${settings[s.key]}%`}
                  />
                ))}
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-zinc-300">
                  Total Geral:{" "}
                  <span className={isSlicesValid ? "text-[#00E676]" : "text-rose-400"}>
                    {(sellerNetPercent + ubtTotalPercent).toFixed(2)}%
                  </span>{" "}
                  ({sellerNetPercent.toFixed(2)}% Parceiro + {ubtTotalPercent.toFixed(2)}% UBT)
                </span>
                {!isSlicesValid && (
                  <span className="text-rose-400 font-semibold">
                    A taxa total UBT deve ficar entre 0% e 50%.
                  </span>
                )}
              </div>
            </div>
          </Card>

          {/* Parâmetros de Cartão, Piso e Calendário (via RPC admin_update_financial_settings) */}
          <Card className="p-5 sm:p-6 border border-zinc-800 bg-[#121215] space-y-4">
            <div className="flex items-center gap-2">
              <CreditCard size={16} className="text-sky-400" />
              <h2 className="font-display text-base font-bold text-white m-0">
                Parâmetros de Checkout & Calendário de Repasses
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                  Taxa Cartão de Crédito (%)
                </label>
                <input
                  data-testid="split-input-credit-card-fee"
                  type="number"
                  min={0}
                  max={20}
                  step={0.01}
                  value={settings.credit_card_fee_percent}
                  onChange={(e) =>
                    setSettings((p) => ({
                      ...p,
                      credit_card_fee_percent: Number(e.target.value) || 0,
                    }))
                  }
                  className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 focus:border-[#00E676] text-sm font-bold text-white outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                  Piso Mínimo Repasse (R$)
                </label>
                <input
                  data-testid="split-input-min-payout"
                  type="number"
                  min={0}
                  step={0.5}
                  value={settings.min_payout_amount}
                  onChange={(e) =>
                    setSettings((p) => ({
                      ...p,
                      min_payout_amount: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 focus:border-[#00E676] text-sm font-bold text-white outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                  <span className="inline-flex items-center gap-1">
                    <Calendar size={12} /> Dia Caixinhas (1–28)
                  </span>
                </label>
                <input
                  data-testid="split-input-caixinhas-day"
                  type="number"
                  min={1}
                  max={28}
                  step={1}
                  value={settings.caixinhas_payout_day}
                  onChange={(e) =>
                    setSettings((p) => ({
                      ...p,
                      caixinhas_payout_day: Number(e.target.value) || 10,
                    }))
                  }
                  className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 focus:border-[#00E676] text-sm font-bold text-white outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                  <span className="inline-flex items-center gap-1">
                    <Calendar size={12} /> Dia Pix Terceiros (1–28)
                  </span>
                </label>
                <input
                  data-testid="split-input-third-party-day"
                  type="number"
                  min={1}
                  max={28}
                  step={1}
                  value={settings.third_party_payout_day}
                  onChange={(e) =>
                    setSettings((p) => ({
                      ...p,
                      third_party_payout_day: Number(e.target.value) || 15,
                    }))
                  }
                  className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-700 focus:border-[#00E676] text-sm font-bold text-white outline-none"
                />
              </div>
            </div>

            <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3.5 flex items-start gap-2.5 text-xs text-amber-200">
              <AlertTriangle size={16} className="shrink-0 mt-0.5 text-amber-400" />
              <span>
                Toda alteração grava auditoria automática em{" "}
                <strong>Logs Financeiros (Compliance)</strong> e passa a valer imediatamente para
                novos pedidos em todas as verticais. Transações anteriores permanecem inalteradas.
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-[11px] text-zinc-500">
                {settings.updated_at
                  ? `Última atualização: ${new Date(settings.updated_at).toLocaleString("pt-BR")}`
                  : "Configuração padrão ativa"}
              </span>
              <PrimaryButton
                data-testid="admin-split-save-btn"
                disabled={!canSave}
                onClick={() => void handleSave()}
              >
                <span className="inline-flex items-center gap-2">
                  {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                  {saving ? "Salvando..." : "Salvar Parâmetros Oficiais"}
                </span>
              </PrimaryButton>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
