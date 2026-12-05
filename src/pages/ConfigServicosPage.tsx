import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Bike, Car, Info, ShoppingBag, Sparkles, Scissors, Wine, Wrench, Dumbbell, Settings, Truck } from "lucide-react";
import { useTheme } from "@/hooks/useTheme";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import PageHeader from "@/components/settings/PageHeader";
import SettingsGroup from "@/components/settings/SettingsGroup";
import SettingsToggle from "@/components/settings/SettingsToggle";
import SettingsRow from "@/components/settings/SettingsRow";
import BottomSheet from "@/components/settings/BottomSheet";
import Toast from "@/components/auth/Toast";
import { useSimpleToast } from "@/hooks/useToast2";
import { supabase } from "@/lib/supabase";
import { isVerticalEnabled, sortVerticalItems } from "@/config/verticalFlags";

const FUTURE = [
  { key: "adegas", label: "Adegas", icon: Wine },
  { key: "beleza", label: "Beleza", icon: Scissors },
  { key: "casa_reparos", label: "Casa & Reparos", icon: Wrench },
  { key: "esportes_bem_estar", label: "Esportes & Bem-estar", icon: Dumbbell },
];

const ConfigServicosPage = () => {
  const t = useTheme();
  const user = useCurrentUser();
  const navigate = useNavigate();
  const { toast, showToast } = useSimpleToast();
  const [motoActive, setMotoActive] = useState(false);
  const [carroActive, setCarroActive] = useState(false);
  const [showDesativar, setShowDesativar] = useState(false);
  const [showDesativarCarro, setShowDesativarCarro] = useState(false);
  const [showFeeModal, setShowFeeModal] = useState(false);
  const [deliveryFeeDraft, setDeliveryFeeDraft] = useState("0,00");
  const [savingFee, setSavingFee] = useState(false);

  useEffect(() => {
    if (user.ambulanteDeliveryFee !== undefined) {
      setDeliveryFeeDraft(Number(user.ambulanteDeliveryFee || 0).toFixed(2).replace(".", ","));
    }
  }, [user.ambulanteDeliveryFee]);

  const handleSaveDeliveryFee = async () => {
    const parsed = Number(deliveryFeeDraft.replace(",", ".").trim());
    if (!Number.isFinite(parsed) || parsed < 0) {
      showToast("Informe uma taxa de entrega válida (0 ou maior).");
      return;
    }
    setSavingFee(true);
    try {
      const { error } = await supabase.rpc("update_my_ambulante_delivery_fee", {
        p_delivery_fee: Number(parsed.toFixed(2)),
      });
      if (error) throw error;
      showToast("Taxa de entrega atualizada ✓");
      setShowFeeModal(false);
    } catch (e: any) {
      showToast(e?.message || "Erro ao atualizar taxa de entrega.");
    } finally {
      setSavingFee(false);
    }
  };

  useEffect(() => {
    if (user.uid) {
      const isApproved = user.kycStatus === "approved";
      const isActive = user.mototaxiActive !== false;
      setMotoActive(isApproved && isActive);

      const isCarroApproved = user.carroKycStatus === "approved";
      const isCarroActive = user.carroActive !== false;
      setCarroActive(isCarroApproved && isCarroActive);
    }
  }, [user.uid, user.kycStatus, user.mototaxiActive, user.carroKycStatus, user.carroActive]);

  const handleCarroToggle = async (v: boolean) => {
    if (v && user.carroKycStatus !== "approved") {
      navigate("/app/prestador/carros/onboarding");
    } else if (!v) {
      setShowDesativarCarro(true);
    } else {
      setCarroActive(true);
      try {
        await supabase.auth.updateUser({ data: { carro_active: true } });
        showToast("Carros ativado ✓");
      } catch (e) {
        console.error(e);
        showToast("Erro ao ativar Carros");
      }
    }
  };

  const handleDesativarCarro = async () => {
    setCarroActive(false);
    setShowDesativarCarro(false);
    try {
      await supabase.auth.updateUser({ data: { carro_active: false } });
      showToast("Carros desativado ✓");
    } catch (e) {
      console.error(e);
      showToast("Erro ao desativar Carros");
    }
  };

  const handleMotoToggle = async (v: boolean) => {
    if (v && user.kycStatus !== "approved") {
      navigate("/app/prestador/mototaxi/onboarding");
    } else if (!v) {
      setShowDesativar(true);
    } else {
      setMotoActive(true);
      try {
        await supabase.auth.updateUser({
          data: { mototaxi_active: true }
        });
        showToast("Mototaxi ativado ✓");
      } catch (e) {
        console.error(e);
        showToast("Erro ao ativar");
      }
    }
  };

  const handleDesativar = async () => {
    setMotoActive(false);
    setShowDesativar(false);
    try {
      await supabase.auth.updateUser({
        data: { mototaxi_active: false }
      });
      showToast("Mototaxi desativado ✓");
    } catch (e) {
      console.error(e);
      showToast("Erro ao desativar");
    }
  };

  const ambulantesEnabled = isVerticalEnabled("ambulantes");
  const carrosEnabled = isVerticalEnabled("carros");
  const diaristasEnabled = isVerticalEnabled("diaristas");

  const comingSoonItems = sortVerticalItems([
    ...(!ambulantesEnabled ? [{ key: "ambulantes", label: "Ambulantes", icon: ShoppingBag, available: false }] : []),
    ...(!carrosEnabled ? [{ key: "carros", label: "Carros", icon: Car, available: false }] : []),
    ...(!diaristasEnabled ? [{ key: "diaristas", label: "Diaristas", icon: Sparkles, available: false }] : []),
    ...FUTURE.map((item) => ({ ...item, available: false })),
  ]);

  return (
    <div style={{ background: t.bg, minHeight: "100svh" }}>
      <div className="px-6 pt-2 pb-32 pb-[calc(8rem+env(safe-area-inset-bottom))]">
        <PageHeader title="Serviços que Presto" onBack={() => navigate("/app/config")} />

        <div
          style={{
            background: "rgba(245,166,35,0.08)",
            border: "1px solid rgba(245,166,35,0.25)",
            borderRadius: 12,
            padding: 14,
            display: "flex",
            gap: 10,
            marginBottom: 20,
            marginTop: 8,
          }}
        >
          <Info size={16} color="#F5A623" style={{ flexShrink: 0, marginTop: 2 }} />
          <p style={{ fontFamily: "DM Sans", fontSize: 13, color: t.subtle, margin: 0 }}>
            Ative os serviços que deseja oferecer. Cada categoria pode exigir documentos adicionais.
          </p>
        </div>

        {/* 1º bloco: Serviços Ativos em ordem alfabética (A → Z): Ambulantes, Carros, Diaristas (HML), Mototaxi */}
        <div data-testid="config-servicos-list">
          {ambulantesEnabled && (
            <div data-testid="config-servico-item-ambulantes" data-coming-soon="false">
              <SettingsGroup>
                <SettingsRow
                  icon={ShoppingBag}
                  label="Ambulantes"
                  subtitle={
                    user.ambulanteKycStatus === "approved"
                      ? "KYC aprovado · Documentação e selos"
                      : user.ambulanteKycStatus === "pending"
                        ? "Documentação em análise ⏳"
                        : "Enviar KYC, alvará e selos de praia"
                  }
                  onClick={() =>
                    navigate(
                      user.ambulanteKycStatus === "approved" || user.ambulanteKycStatus === "pending"
                        ? "/app/config/servicos/ambulantes"
                        : "/app/prestador/ambulantes/onboarding",
                    )
                  }
                />
                {user.ambulanteKycStatus === "approved" && (
                  <SettingsRow
                    icon={Truck}
                    label="Taxa de Entrega Individual"
                    subtitle={
                      Number(user.ambulanteDeliveryFee || 0) <= 0
                        ? "Entrega grátis (R$ 0,00) · Toque para editar"
                        : `R$ ${Number(user.ambulanteDeliveryFee || 0).toFixed(2).replace(".", ",")} por entrega · Toque para editar`
                    }
                    onClick={() => setShowFeeModal(true)}
                  />
                )}
                <SettingsRow
                  icon={ShoppingBag}
                  label="Cardápio & Estoque Diário"
                  subtitle="Definir quantidades do carrinho na praia"
                  onClick={() => navigate("/app/prestador/ambulantes/cardapio")}
                  isLast
                />
              </SettingsGroup>
            </div>
          )}

          {carrosEnabled && (
            <div data-testid="config-servico-item-carros" data-coming-soon="false">
              <SettingsGroup>
                <SettingsToggle
                  icon={Car}
                  label="Carros"
                  subtitle={
                    carroActive
                      ? "Ativo · KYC aprovado ✓"
                      : user.carroKycStatus === "pending"
                        ? "Documentação em análise"
                        : "Toque para configurar"
                  }
                  value={carroActive}
                  onChange={handleCarroToggle}
                  isLast={!carroActive && user.carroKycStatus !== "pending"}
                />
                {(carroActive || user.carroKycStatus === "pending") && (
                  <SettingsRow
                    icon={Settings}
                    label="Configurar Carro, KYC e PDF"
                    subtitle="Editar placa, modelo, documentos e exportar PDF único"
                    onClick={() => navigate("/app/config/servicos/carros")}
                    isLast={true}
                  />
                )}
              </SettingsGroup>
            </div>
          )}

          {diaristasEnabled && (
            <div data-testid="config-servico-item-diaristas" data-coming-soon="false">
              <SettingsGroup>
                <SettingsRow
                  icon={Sparkles}
                  label="Diaristas"
                  subtitle={
                    user.diaristaKycStatus === "approved"
                      ? "KYC aprovado · Agenda de serviços de limpeza"
                      : user.diaristaKycStatus === "pending"
                        ? "Documentação em análise ⏳"
                        : "Enviar KYC, valores e agenda"
                  }
                  onClick={() =>
                    navigate(
                      user.diaristaKycStatus === "approved"
                        ? "/app/prestador/diaristas/agenda"
                        : user.diaristaKycStatus === "pending"
                          ? "/app/prestador/diaristas/kyc-pending"
                          : "/app/prestador/diaristas/onboarding",
                    )
                  }
                  isLast={false}
                />
                <SettingsRow
                  icon={Settings}
                  label="Configurar KYC, Valores e Kit"
                  subtitle="Ajuste seus documentos, selos, preços por m² e disponibilidade"
                  onClick={() => navigate("/app/prestador/diaristas/onboarding")}
                  isLast={true}
                />
              </SettingsGroup>
            </div>
          )}

          <div data-testid="config-servico-item-mototaxi" data-coming-soon="false">
            <SettingsGroup>
              <SettingsToggle
                icon={Bike}
                label="Mototaxi"
                subtitle={motoActive ? "Ativo · KYC aprovado ✓" : "Toque para configurar"}
                value={motoActive}
                onChange={handleMotoToggle}
                isLast={!motoActive}
              />
              {motoActive && (
                <SettingsRow
                  icon={Settings}
                  label="Configurar Veículo, KYC e PDF"
                  subtitle="Editar placa, documentos e exportar PDF único"
                  onClick={() => navigate("/app/config/servicos/mototaxi")}
                  isLast={true}
                />
              )}
            </SettingsGroup>
          </div>

          {/* 2º bloco: Categorias "Em breve" em ordem alfabética (A → Z) */}
          {comingSoonItems.map(({ key, label, icon: Icon }) => (
            <div
              key={key}
              data-testid={`config-servico-item-${key}`}
              data-coming-soon="true"
              aria-disabled="true"
              style={{ opacity: 0.45, pointerEvents: "none", cursor: "not-allowed" }}
            >
              <SettingsGroup>
                <SettingsRow
                  icon={Icon}
                  label={label}
                  subtitle="Disponível em breve"
                  onClick={() => {}}
                  rightElement={
                    <span
                      style={{
                        fontFamily: "DM Sans",
                        fontSize: 10,
                        fontWeight: 600,
                        color: "rgba(255,255,255,0.65)",
                        background: "rgba(255,255,255,0.10)",
                        padding: "3px 10px",
                        borderRadius: 999,
                      }}
                    >
                      Em breve
                    </span>
                  }
                  isLast
                />
              </SettingsGroup>
            </div>
          ))}
        </div>
      </div>

      <BottomSheet open={showDesativar} onClose={() => setShowDesativar(false)}>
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
          Desativar Mototaxi?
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
          Você não receberá mais novos chamados.
        </p>
        <button
          type="button"
          onClick={handleDesativar}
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
          Desativar
        </button>
        <button
          type="button"
          onClick={() => setShowDesativar(false)}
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

      <BottomSheet open={showFeeModal} onClose={() => setShowFeeModal(false)}>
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
          Taxa de Entrega (Ambulante)
        </h2>
        <p
          style={{
            fontFamily: "DM Sans",
            fontSize: 13,
            color: t.subtle,
            textAlign: "center",
            marginTop: 6,
          }}
        >
          Defina quanto cobrar nas entregas. Retiradas no ponto são sempre R$ 0,00.
        </p>
        <input
          type="text"
          inputMode="decimal"
          value={deliveryFeeDraft}
          onChange={(e) => setDeliveryFeeDraft(e.target.value)}
          placeholder="0,00"
          style={{
            marginTop: 16,
            width: "100%",
            padding: "12px 14px",
            borderRadius: 12,
            background: t.bg,
            border: `1px solid ${t.border}`,
            color: t.text,
            fontSize: 16,
            fontWeight: 700,
            textAlign: "center",
          }}
        />
        <button
          type="button"
          disabled={savingFee}
          onClick={handleSaveDeliveryFee}
          style={{
            marginTop: 18,
            width: "100%",
            padding: "14px",
            borderRadius: 12,
            background: "#0DB87E",
            color: "#FFF",
            border: "none",
            fontFamily: "DM Sans",
            fontSize: 15,
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          {savingFee ? "Salvando..." : "Salvar Taxa de Entrega"}
        </button>
      </BottomSheet>

      <BottomSheet open={showDesativarCarro} onClose={() => setShowDesativarCarro(false)}>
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
          Desativar Carros?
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
          Você não receberá mais novos chamados de Carros.
        </p>
        <button
          type="button"
          onClick={handleDesativarCarro}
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
          Desativar
        </button>
        <button
          type="button"
          onClick={() => setShowDesativarCarro(false)}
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

      <Toast message={toast.msg} visible={toast.visible} />
    </div>
  );
};

export default ConfigServicosPage;
