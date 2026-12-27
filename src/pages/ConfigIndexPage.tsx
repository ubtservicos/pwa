import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import {
  User,
  Wallet,
  Accessibility,
  Bell,
  HelpCircle,
  LogOut,
  Smartphone,
  Download,
  ChevronRight,
  ArrowRight,
  MessageSquareWarning,
} from "lucide-react";
import { useTheme } from "@/hooks/useTheme";
import { openReportProblemModal } from "@/components/feedback/GlobalFeedbackTrigger";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useMyRegisteredKycCategories } from "@/hooks/useMyRegisteredKycCategories";
import SettingsGroup from "@/components/settings/SettingsGroup";
import SettingsRow from "@/components/settings/SettingsRow";
import SectionHeader from "@/components/settings/SectionHeader";
import BottomSheet from "@/components/settings/BottomSheet";
import BiometricsSettingsCard from "@/components/settings/BiometricsSettingsCard";
import { supabase } from "@/lib/supabase";


const ConfigIndexPage = () => {
  const t = useTheme();
  const user = useCurrentUser();
  const navigate = useNavigate();
  const [showLogout, setShowLogout] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [showInstallBtn, setShowInstallBtn] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const { categories: registeredCategories, loading: loadingCategories } =
    useMyRegisteredKycCategories(user?.uid);

  useEffect(() => {
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) && !(window as any).MSStream;
    setIsIOS(ios);

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e);
      setShowInstallBtn(true);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);

    if (window.matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone) {
      setShowInstallBtn(false);
    } else {
      // Display install option if not already standalone
      setShowInstallBtn(true);
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
    };
  }, []);

  const handleInstallClick = async () => {
    if (isIOS) {
      alert("Para instalar a UBT no seu iPhone/iPad:\n1. Toque no botão de Compartilhar (ícone com quadrado e seta para cima) no rodapé do Safari.\n2. Role as opções e toque em 'Adicionar à Tela de Início'. 📲");
      return;
    }
    if (!deferredPrompt) {
      alert("Para instalar a UBT:\n1. Clique no ícone de instalar na barra de endereços do navegador (ou no menu de 3 pontinhos).\n2. Selecione 'Instalar aplicativo' ou 'Adicionar à tela inicial'. 📲");
      return;
    }
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === "accepted") {
      setDeferredPrompt(null);
      setShowInstallBtn(false);
    }
  };

  const initials = user.name
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const isPrestadorUser =
    ["prestador", "cocoecia", "cocoecia-colaborador", "cocoecia-dirigentes", "admin"].includes(user.role) ||
    user.kycStatus === "approved" ||
    user.kycStatus === "pending" ||
    registeredCategories.length > 0 ||
    (() => {
      try {
        return (
          localStorage.getItem(`diarista_perfil_${user.uid}`) === "1" ||
          localStorage.getItem(`amb_session_${user.uid}`) === "1" ||
          !!localStorage.getItem("caminhaoId")
        );
      } catch {
        return false;
      }
    })();

  return (
    <div style={{ background: t.bg, minHeight: "100svh" }}>
      <div className="px-6 pt-5 pb-32 pb-[calc(8rem+env(safe-area-inset-bottom))]">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 20,
          }}
        >
          <h1 style={{ fontFamily: "Syne", fontSize: 22, fontWeight: 700, color: t.text, margin: 0 }}>
            Configurações
          </h1>
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: 999,
              background: "rgba(13,184,126,0.15)",
              border: "2px solid #0DB87E",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontFamily: "DM Sans",
              fontSize: 14,
              fontWeight: 700,
              color: "#0DB87E",
            }}
          >
            {initials}
          </div>
        </div>

        <SectionHeader>Geral</SectionHeader>
        <SettingsGroup>
          <SettingsRow
            icon={User}
            label="Perfil"
            subtitle={user.name}
            onClick={() => navigate("/app/config/perfil")}
          />
          <SettingsRow
            icon={Wallet}
            label="Financeiro"
            subtitle="Pix · Cartões · Split"
            onClick={() => navigate("/app/config/financeiro")}
          />
          <SettingsRow
            icon={Download}
            label="Privacidade & LGPD"
            subtitle="Portabilidade · Baixar meus dados"
            onClick={() => navigate("/app/config/privacidade")}
            isLast
          />
        </SettingsGroup>

        <SectionHeader>Segurança &amp; Biometria</SectionHeader>
        <div style={{ marginBottom: 20 }}>
          <BiometricsSettingsCard />
        </div>

        {isPrestadorUser && (
          <>
            <SectionHeader>Categorias</SectionHeader>
            {loadingCategories ? (
              <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 text-xs text-zinc-400 mb-5">
                Carregando suas categorias...
              </div>
            ) : registeredCategories.length === 0 ? (
              <div
                data-testid="config-index-categories-empty"
                className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 mb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <p className="text-xs text-zinc-400 m-0 leading-relaxed">
                  Nenhuma categoria profissional cadastrada ainda.
                </p>
                <button
                  type="button"
                  onClick={() => navigate("/app/prestador/home")}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold cursor-pointer shrink-0"
                >
                  <span>Mais Oportunidades</span>
                  <ArrowRight size={13} />
                </button>
              </div>
            ) : (
              <div
                data-testid="config-index-categories-list"
                className="flex flex-col gap-2.5 mb-5"
              >
                {registeredCategories.map(({ categoria, label, statusLabel, kyc_status, Icon }) => (
                  <button
                    key={categoria}
                    type="button"
                    data-testid={`config-index-cat-${categoria}`}
                    onClick={() => navigate(`/app/config/servicos/${categoria}`)}
                    className="w-full rounded-2xl bg-[#121215] hover:bg-[#18181B] border border-zinc-800 hover:border-[#00E676]/45 px-4 py-3.5 flex items-center gap-3 text-left cursor-pointer transition-colors"
                  >
                    <div className="w-10 h-10 rounded-xl bg-[#09090B] border border-[#00E676]/30 flex items-center justify-center text-[#00E676] shrink-0">
                      <Icon size={18} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <span className="font-sans text-sm font-bold text-white block truncate">
                        {label}
                      </span>
                      <span
                        className={`text-[11px] block mt-0.5 ${
                          kyc_status === "approved"
                            ? "text-[#00E676]"
                            : kyc_status === "rejected"
                              ? "text-rose-400"
                              : "text-amber-300"
                        }`}
                      >
                        {statusLabel}
                      </span>
                    </div>
                    <ChevronRight size={16} className="text-zinc-500 shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        <SectionHeader>Sistema</SectionHeader>
        <SettingsGroup>
          {showInstallBtn && (
            <SettingsRow
              icon={Smartphone}
              label="Instalar Aplicativo UBT"
              subtitle="Salve o atalho no seu celular com o logo oficial"
              onClick={handleInstallClick}
            />
          )}
          <SettingsRow
            icon={Accessibility}
            label="Acessibilidade"
            subtitle="Fonte · Tema"
            onClick={() => navigate("/app/config/acessibilidade")}
          />
          <SettingsRow
            icon={Bell}
            label="Notificações"
            subtitle="Alertas sonoro, visual e vibração"
            onClick={() => navigate("/app/config/notificacoes")}
          />
          <SettingsRow
            icon={MessageSquareWarning}
            label="Informar problemas"
            subtitle="Reportar erro, enviar sugestão ou tirar dúvida"
            onClick={() => openReportProblemModal()}
          />
          <SettingsRow
            icon={HelpCircle}
            label="Ajuda & Sobre"
            onClick={() => navigate("/app/config/ajuda")}
            isLast
          />
        </SettingsGroup>

        <button
          type="button"
          onClick={() => setShowLogout(true)}
          style={{
            width: "100%",
            padding: "16px 20px",
            borderRadius: 14,
            background: "rgba(232,64,64,0.08)",
            border: "1px solid rgba(232,64,64,0.20)",
            display: "flex",
            gap: 12,
            alignItems: "center",
            cursor: "pointer",
            marginTop: 16,
          }}
        >
          <LogOut size={18} color="#E84040" />
          <span style={{ fontFamily: "DM Sans", fontSize: 15, fontWeight: 500, color: "#E84040" }}>
            Sair da conta
          </span>
        </button>
      </div>

      <BottomSheet open={showLogout} onClose={() => setShowLogout(false)}>
        <h2
          style={{
            fontFamily: "Syne",
            fontSize: 18,
            fontWeight: 700,
            color: t.text,
            textAlign: "center",
            margin: 0,
          }}
        >
          Sair da conta?
        </h2>
        <p
          style={{
            fontFamily: "DM Sans",
            fontSize: 14,
            color: t.subtle,
            textAlign: "center",
            marginTop: 6,
          }}
        >
          Você precisará fazer login novamente.
        </p>
        <button
          type="button"
          onClick={async () => {
            await supabase.auth.signOut();
            localStorage.clear();
            navigate("/login");
          }}
          style={{
            marginTop: 28,
            width: "100%",
            padding: "14px",
            borderRadius: 12,
            background: "#E84040",
            color: "#FFF",
            border: "none",
            fontFamily: "DM Sans",
            fontSize: 15,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          Sair
        </button>
        <button
          type="button"
          onClick={() => setShowLogout(false)}
          style={{
            marginTop: 12,
            width: "100%",
            padding: "14px",
            borderRadius: 12,
            background: "transparent",
            color: t.text,
            border: `1px solid ${t.border}`,
            fontFamily: "DM Sans",
            fontSize: 15,
            fontWeight: 500,
            cursor: "pointer",
          }}
        >
          Cancelar
        </button>
      </BottomSheet>
    </div>
  );
};

export default ConfigIndexPage;

