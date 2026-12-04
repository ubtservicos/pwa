import { useEffect, useState } from "react";
import { CheckCircle2, Fingerprint, Loader2, Smartphone, Trash2 } from "lucide-react";
import {
  type BiometricCredentialRow,
  isPlatformBiometricsAvailable,
  listUserBiometricCredentials,
  registerDeviceBiometrics,
  removeUserBiometricCredential,
} from "@/lib/webauthnBiometrics";
import { toast } from "sonner";

export default function BiometricsSettingsCard() {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [credentials, setCredentials] = useState<BiometricCredentialRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [activating, setActivating] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const loadCredentials = async () => {
    setLoading(true);
    try {
      const [avail, rows] = await Promise.all([
        isPlatformBiometricsAvailable(),
        listUserBiometricCredentials(),
      ]);
      setSupported(avail);
      setCredentials(rows);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCredentials();
  }, []);

  const handleActivate = async () => {
    setActivating(true);
    setStatusMessage(null);
    try {
      const saved = await registerDeviceBiometrics();
      setCredentials((prev) => [saved, ...prev.filter((c) => c.id !== saved.id)]);
      const msg = "Biometria ativada com sucesso neste aparelho!";
      setStatusMessage(msg);
      toast.success(msg);
    } catch (err: any) {
      const msg = err?.message || "Não foi possível ativar a biometria neste aparelho.";
      setStatusMessage(msg);
      toast.error(msg);
    } finally {
      setActivating(false);
    }
  };

  const handleRemove = async (cred: BiometricCredentialRow) => {
    setRemovingId(cred.id);
    setStatusMessage(null);
    try {
      await removeUserBiometricCredential(cred.id, cred.credential_id);
      setCredentials((prev) => prev.filter((c) => c.id !== cred.id));
      const msg = "Aparelho removido da autenticação biométrica.";
      setStatusMessage(msg);
      toast.success(msg);
    } catch (err: any) {
      const msg = err?.message || "Erro ao remover aparelho.";
      setStatusMessage(msg);
      toast.error(msg);
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <div
      data-testid="config-biometrics-card"
      className="rounded-2xl border border-emerald-500/25 bg-[#121215] p-4 text-zinc-100 space-y-3"
    >
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-[#00E676]/15 border border-[#00E676]/35 flex items-center justify-center shrink-0 text-[#00E676]">
          <Fingerprint className="w-5 h-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-sm font-extrabold text-white m-0">
            Login por Biometria (Digital / Face ID)
          </h3>
          <p className="text-xs text-zinc-400 m-0 mt-1 leading-relaxed">
            Entre na sua conta com 1 toque usando a digital ou reconhecimento facial nativo do seu aparelho.
          </p>
        </div>
      </div>

      {statusMessage && (
        <div
          data-testid="config-biometrics-status"
          className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-xs text-emerald-300 flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 text-xs text-zinc-400 py-2">
          <Loader2 className="w-4 h-4 animate-spin text-[#00E676]" />
          <span>Verificando aparelhos vinculados...</span>
        </div>
      ) : (
        <>
          {credentials.length > 0 ? (
            <div className="space-y-2" data-testid="config-biometrics-list">
              {credentials.map((cred) => (
                <div
                  key={cred.id}
                  data-testid={`config-biometrics-item-${cred.id}`}
                  className="flex items-center justify-between gap-2 rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Smartphone className="w-4 h-4 text-[#00E676] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-zinc-100 m-0 truncate">
                        {cred.device_name || "Aparelho vinculado"}
                      </p>
                      <p className="text-[11px] text-zinc-500 m-0">
                        Cadastrado em{" "}
                        {new Date(cred.created_at).toLocaleDateString("pt-BR")}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid={`config-remove-biometrics-btn-${cred.id}`}
                    disabled={removingId === cred.id}
                    onClick={() => handleRemove(cred)}
                    className="px-2.5 py-1.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 hover:bg-red-500/20 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {removingId === cred.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                    <span>Remover</span>
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-zinc-500 m-0">
              Nenhum aparelho vinculado ainda.
            </p>
          )}

          {supported === false ? (
            <p className="text-xs text-amber-300/90 m-0">
              Este aparelho ou navegador não suporta login por biometria.
            </p>
          ) : (
            <button
              type="button"
              data-testid="config-activate-biometrics-btn"
              disabled={activating}
              onClick={handleActivate}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] font-display text-xs font-extrabold uppercase tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer border-0 disabled:opacity-60"
            >
              {activating ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Fingerprint className="w-4 h-4" />
              )}
              <span>
                {activating ? "Validando biometria..." : "Ativar biometria neste aparelho"}
              </span>
            </button>
          )}
        </>
      )}
    </div>
  );
}
