import { useNavigate, useParams } from "react-router-dom";
import { Bell, Volume2, Sparkles, Smartphone, Play } from "lucide-react";
import PageHeader from "@/components/settings/PageHeader";
import SettingsGroup from "@/components/settings/SettingsGroup";
import SectionHeader from "@/components/settings/SectionHeader";
import SettingsToggle from "@/components/settings/SettingsToggle";
import Toast from "@/components/auth/Toast";
import { useSimpleToast } from "@/hooks/useToast2";
import { useNotificationPreferences } from "@/lib/notificationPreferences";
import { triggerProviderOrderAlert } from "@/lib/providerOrderAlert";
import { trackEvent } from "@/services/AnalyticsService";

const ConfigNotificacoesPage = () => {
  const navigate = useNavigate();
  const { id: estabId } = useParams<{ id?: string }>();
  const backTarget = estabId ? `/app/estabelecimento/${estabId}/config` : "/app/config";
  const { toast, showToast } = useSimpleToast();
  const { prefs, loading, saving, togglePref } = useNotificationPreferences();

  const handleToggle = async (key: "sound" | "visual" | "vibration") => {
    await togglePref(key);
    trackEvent("notification_pref_toggled", "ux", { key, next: !prefs[key] });
    showToast("Preferência atualizada! ✓");
  };

  const handleTestAlerts = () => {
    const anyEnabled = prefs.sound || prefs.visual || prefs.vibration;
    if (!anyEnabled) {
      showToast("Ative ao menos um alerta acima para testar.");
      return;
    }
    triggerProviderOrderAlert({
      forceTest: true,
      prefsOverride: prefs,
      label: "Teste de alerta UBT",
    });
    const activeLabels = [
      prefs.sound ? "Tangará Dançarino" : null,
      prefs.visual ? "Borda neon 3x" : null,
      prefs.vibration ? "Vibração 3x" : null,
    ]
      .filter(Boolean)
      .join(" · ");
    showToast(`Testando: ${activeLabels}`);
  };

  return (
    <div className="min-h-[100svh] bg-[#09090B] text-white">
      <div className="max-w-lg mx-auto px-6 pt-12 pt-[calc(3rem+env(safe-area-inset-top))] pb-32">
        <PageHeader title="Notificações" onBack={() => navigate(backTarget)} />

        {/* Aviso explicativo */}
        <div className="mt-2 mb-5 rounded-2xl bg-[#121215] border border-[#00E676]/30 p-4 flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#00E676]/15 border border-[#00E676]/35 flex items-center justify-center shrink-0">
            <Bell size={18} className="text-[#00E676]" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-sm font-extrabold text-white m-0">
              Alertas de Novo Pedido (Quem Vende / Presta Serviços)
            </h2>
            <p className="text-xs text-zinc-400 mt-1 mb-0 leading-relaxed">
              Escolha como seu celular avisa assim que um novo pedido, corrida ou agendamento chegar em tempo real.
            </p>
          </div>
        </div>

        <SectionHeader>Sinais de Alerta</SectionHeader>
        <SettingsGroup>
          <div data-testid="notif-toggle-sound">
            <SettingsToggle
              icon={Volume2}
              label="Sinal sonoro (Tangará Dançarino)"
              subtitle="Toca o canto do Tangará Dançarino, pássaro símbolo de Ubatuba, ao receber um novo pedido."
              value={prefs.sound}
              onChange={() => void handleToggle("sound")}
            />
          </div>
          <div data-testid="notif-toggle-visual">
            <SettingsToggle
              icon={Sparkles}
              label="Sinal visual (borda verde-neon piscando 3x)"
              subtitle="Contorno verde-neon intenso em toda a tela por 3 ciclos"
              value={prefs.visual}
              onChange={() => void handleToggle("visual")}
            />
          </div>
          <div data-testid="notif-toggle-vibration">
            <SettingsToggle
              icon={Smartphone}
              label="Vibração (3 pulsos no telefone)"
              subtitle="Sequência tátil de 3 pulsos nítidos em dispositivos compatíveis"
              value={prefs.vibration}
              onChange={() => void handleToggle("vibration")}
              isLast
            />
          </div>
        </SettingsGroup>

        {/* Botão de Teste ao Vivo */}
        <div className="mt-6 rounded-2xl bg-[#121215] border border-zinc-800 p-4">
          <p className="text-xs text-zinc-400 mt-0 mb-3 leading-relaxed">
            Toque abaixo para validar agora todos os alertas ligados acima e liberar o áudio do navegador no seu celular.
          </p>
          <button
            type="button"
            data-testid="notif-test-alerts-btn"
            disabled={loading || saving}
            onClick={handleTestAlerts}
            className="w-full h-12 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 font-display text-sm font-extrabold uppercase tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer shadow-[0_0_24px_rgba(0,230,118,0.28)] disabled:opacity-60"
          >
            <Play size={16} fill="currentColor" />
            <span>Testar alertas agora</span>
          </button>
        </div>
      </div>

      <Toast message={toast.msg} visible={toast.visible} />
    </div>
  );
};

export default ConfigNotificacoesPage;
