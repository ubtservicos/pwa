import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Ban,
  Building2,
  CheckCircle2,
  ExternalLink,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  Users,
  XCircle,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAdminToast } from "@/components/admin/AdminToast";
import { getPetCrmvStatusBadge, type PrestadorPetRow } from "@/lib/petsCatalog";

type AdminPetKycTab = "veterinarios" | "cnpj" | "cpf";

export default function AdminPetsKycPage() {
  const toast = useAdminToast();
  const [tab, setTab] = useState<AdminPetKycTab>("veterinarios");
  const [rows, setRows] = useState<PrestadorPetRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectModal, setRejectModal] = useState<{ provider: PrestadorPetRow; reason: string } | null>(null);

  const loadRows = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await supabase
        .from("prestador_pet")
        .select("*")
        .order("created_at", { ascending: false });
      setRows(Array.isArray(data) ? (data as PrestadorPetRow[]) : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  const filtered = useMemo(() => {
    if (tab === "veterinarios") {
      return rows.filter(
        (r) => r.tipo_perfil === "veterinario" || (r.subcategorias || []).includes("veterinario"),
      );
    }
    if (tab === "cnpj") return rows.filter((r) => r.tipo_pessoa === "PJ");
    return rows.filter((r) => r.tipo_pessoa !== "PJ");
  }, [rows, tab]);

  const handleReviewCrmv = async (providerId: string, decision: "approved" | "rejected", motivo?: string) => {
    setBusyId(providerId);
    try {
      const { error } = await supabase.rpc("admin_review_pet_crmv", {
        p_provider_id: providerId,
        p_decision: decision,
        p_motivo: motivo || null,
      });
      if (error) throw error;
      toast.show(
        decision === "approved"
          ? "CRMV aprovado! Veterinário liberado com selo CRMV Verificado ✓."
          : "Reenvio de CRMV solicitado ao profissional.",
      );
      setRejectModal(null);
      await loadRows();
    } catch (e: any) {
      toast.show(e?.message || "Erro ao revisar CRMV.");
    } finally {
      setBusyId(null);
    }
  };

  const handleSuspendAccount = async (provider: PrestadorPetRow) => {
    setBusyId(provider.id);
    try {
      await Promise.all([
        supabase.from("prestador_pet").update({ ativo: false, is_online: false }).eq("id", provider.id),
        supabase.from("usuarios").update({ status: "suspended" }).eq("id", provider.user_id),
      ]);
      toast.show(`Conta de ${provider.nome_fantasia || "prestador"} suspensa.`);
      await loadRows();
    } catch (e: any) {
      toast.show(e?.message || "Erro ao suspender conta.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="p-4 sm:p-6 space-y-5" data-testid="admin-pets-kyc-page">
      <div>
        <h1 className="m-0 text-xl font-extrabold text-white flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-emerald-400" />
          Pets · Validação CRMV &amp; KYC
        </h1>
        <p className="m-0 mt-1 text-xs text-zinc-400">
          Opção 2 ativa: apenas <strong>Veterinários</strong> ficam travados aguardando aprovação de CRMV.
        </p>
      </div>

      <div className="flex gap-2 overflow-x-auto no-scrollbar">
        {(
          [
            { id: "veterinarios", label: "Veterinários (CRMV)", Icon: Stethoscope },
            { id: "cnpj", label: "Estabelecimentos (CNPJ)", Icon: Building2 },
            { id: "cpf", label: "Autônomos (CPF)", Icon: Users },
          ] as const
        ).map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            data-testid={`admin-pets-kyc-tab-${id}`}
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold border shrink-0 ${
              tab === id
                ? "bg-amber-400 border-amber-300 text-zinc-950"
                : "bg-zinc-900 border-zinc-800 text-zinc-300"
            }`}
          >
            <Icon className="w-3.5 h-3.5" /> {label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="text-xs text-zinc-400 py-8 text-center">Carregando cadastros Pet...</div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 text-center text-xs text-zinc-400">
          Nenhum cadastro nesta aba.
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((row) => {
            const badge = getPetCrmvStatusBadge(row.crmv_status);
            const isVet =
              row.tipo_perfil === "veterinario" || (row.subcategorias || []).includes("veterinario");
            return (
              <div
                key={row.id}
                data-testid={`admin-pets-kyc-card-${row.id}`}
                className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="m-0 text-sm font-extrabold text-white">
                        {row.nome_fantasia || "Prestador Pet"}
                      </h3>
                      <span className="px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300 text-[10px] font-mono">
                        {row.tipo_pessoa} {row.cnpj || row.cpf || ""}
                      </span>
                      {isVet && (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                            badge.tone === "emerald"
                              ? "bg-emerald-500/15 text-emerald-300"
                              : badge.tone === "amber"
                                ? "bg-amber-500/15 text-amber-300"
                                : "bg-red-500/15 text-red-300"
                          }`}
                        >
                          {badge.label}
                        </span>
                      )}
                    </div>
                    {isVet && (
                      <p className="m-0 mt-1 text-xs font-mono text-amber-300">
                        CRMV-{row.crmv_uf || "SP"} {row.crmv_numero || "Não informado"}
                        {row.crmv_pj_numero ? ` · CRMV-PJ: ${row.crmv_pj_numero}` : ""}
                        {row.crmv_rt_numero ? ` · RT: ${row.crmv_rt_numero}` : ""}
                      </p>
                    )}
                    {row.crmv_motivo_rejeicao && (
                      <p className="m-0 mt-1 text-xs text-red-300">
                        Último motivo de reenvio: {row.crmv_motivo_rejeicao}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    {isVet && (
                      <>
                        <button
                          type="button"
                          data-testid={`admin-pets-approve-crmv-${row.id}`}
                          disabled={busyId === row.id}
                          onClick={() => handleReviewCrmv(row.id, "approved")}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-500 text-zinc-950 font-extrabold text-xs"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Aprovar CRMV
                        </button>
                        <button
                          type="button"
                          data-testid={`admin-pets-reject-crmv-${row.id}`}
                          disabled={busyId === row.id}
                          onClick={() => setRejectModal({ provider: row, reason: "" })}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-500/20 border border-amber-400/50 text-amber-300 font-extrabold text-xs"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Solicitar Reenvio
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      disabled={busyId === row.id}
                      onClick={() => handleSuspendAccount(row)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-red-500/15 border border-red-500/40 text-red-300 font-extrabold text-xs"
                    >
                      <Ban className="w-3.5 h-3.5" /> Suspender Conta
                    </button>
                  </div>
                </div>

                {/* Visualizador lado a lado de Documentos (CRMV/CNH + Selfie segurando o documento) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-zinc-800">
                  <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-2">
                    <span className="text-[11px] font-bold text-zinc-400">
                      {isVet ? "Carteira CRMV" : "Documento CNH (Opcional)"}
                    </span>
                    {row.crmv_doc_url || (row as any).doc_frente_url ? (
                      <a
                        href={row.crmv_doc_url || (row as any).doc_frente_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-400"
                      >
                        Abrir documento anexado <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    ) : (
                      <p className="m-0 text-xs text-zinc-500">Nenhum documento enviado.</p>
                    )}
                  </div>
                  <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-2">
                    <span className="text-[11px] font-bold text-zinc-400">
                      Foto segurando o documento
                    </span>
                    {row.crmv_selfie_url || (row as any).selfie_doc_url ? (
                      <a
                        href={row.crmv_selfie_url || (row as any).selfie_doc_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-400"
                      >
                        Abrir selfie com documento <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    ) : (
                      <p className="m-0 text-xs text-zinc-500">Nenhuma selfie enviada.</p>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {rejectModal && (
        <div className="fixed inset-0 z-[90] bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#121215] border border-zinc-700 p-5 space-y-3">
            <h3 className="m-0 text-sm font-extrabold text-white flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-400" />
              Solicitar Reenvio do CRMV
            </h3>
            <p className="m-0 text-xs text-zinc-400">
              Informe o motivo para {rejectModal.provider.nome_fantasia}:
            </p>
            <textarea
              rows={3}
              value={rejectModal.reason}
              onChange={(e) => setRejectModal({ ...rejectModal, reason: e.target.value })}
              placeholder="Ex.: Foto da carteira CRMV ilegível ou número divergente."
              className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectModal(null)}
                className="px-3 py-2 rounded-xl bg-zinc-800 text-zinc-300 text-xs font-bold"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() =>
                  handleReviewCrmv(rejectModal.provider.id, "rejected", rejectModal.reason)
                }
                className="px-4 py-2 rounded-xl bg-amber-400 text-zinc-950 text-xs font-extrabold"
              >
                Confirmar Reenvio
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
