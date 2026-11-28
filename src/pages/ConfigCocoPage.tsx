import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Recycle } from "lucide-react";
import { useTheme } from "@/hooks/useTheme";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { supabase } from "@/lib/supabase";
import PageHeader from "@/components/settings/PageHeader";
import SettingsGroup from "@/components/settings/SettingsGroup";
import SectionHeader from "@/components/settings/SectionHeader";
import Toast from "@/components/auth/Toast";
import { useSimpleToast } from "@/hooks/useToast2";
import { BAIRROS_UBATUBA_COCO } from "@/utils/cocoStorage";

const ConfigCocoPage = () => {
  const t = useTheme();
  const navigate = useNavigate();
  const user = useCurrentUser();
  const { toast, showToast } = useSimpleToast();

  const [caminhoes, setCaminhoes] = useState<any[]>([]);
  const [caminhaoId, setCaminhaoId] = useState<string>("");
  const [caminhao, setCaminhao] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedAreas, setSelectedAreas] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const loadLinkedTrucks = async () => {
      if (!user.uid) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const [{ data: colab }, { data: allTrucks, error }] = await Promise.all([
          supabase
            .from("coco_colaboradores")
            .select("id, perfil, status_aprovacao, is_ativo")
            .eq("user_id", user.uid)
            .eq("status_aprovacao", "aprovado")
            .eq("is_ativo", true)
            .maybeSingle(),
          supabase
            .from("coco_caminhoes")
            .select("*")
            .in("status_aprovacao", ["approved", "aprovado"])
            .order("created_at", { ascending: true }),
        ]);

        if (error) throw error;

        const isGestor =
          ["admin", "super_admin", "superadmin", "cocoecia", "cocoecia-dirigentes", "cocoecia-colaborador"].includes(
            String(user.role || "").toLowerCase(),
          ) ||
          colab?.perfil === "alta_gestao" ||
          colab?.perfil === "colaborador_administrativo";

        const linked = (allTrucks || []).filter((truck: any) => {
          if (isGestor) return true;
          if (truck.prestador_id === user.uid) return true;
          const colabIds: string[] = Array.isArray(truck.colaboradores_ids)
            ? truck.colaboradores_ids.map(String)
            : [];
          return Boolean(colab?.id && colabIds.includes(String(colab.id)));
        });

        setCaminhoes(linked);

        const preferredId = (() => {
          try {
            return localStorage.getItem("caminhaoId") || "";
          } catch {
            return "";
          }
        })();

        const chosen = linked.find((tr: any) => tr.id === preferredId) || linked[0] || null;
        if (chosen) {
          setCaminhaoId(chosen.id);
          setCaminhao(chosen);
          setSelectedAreas(Array.isArray(chosen.areas_atendidas) ? chosen.areas_atendidas : []);
        } else {
          setCaminhaoId("");
          setCaminhao(null);
          setSelectedAreas([]);
        }
      } catch (err) {
        console.error("Erro ao buscar caminhões vinculados:", err);
      } finally {
        setLoading(false);
      }
    };

    loadLinkedTrucks();
  }, [user.uid, user.role]);

  const handleSelectTruck = (id: string) => {
    const found = caminhoes.find((tr) => tr.id === id) || null;
    setCaminhaoId(id);
    setCaminhao(found);
    setSelectedAreas(Array.isArray(found?.areas_atendidas) ? found.areas_atendidas : []);
    try {
      if (id) localStorage.setItem("caminhaoId", id);
    } catch {
      // ignore storage errors
    }
  };

  const toggleArea = (area: string) => {
    setSelectedAreas((prev) =>
      prev.includes(area) ? prev.filter((a) => a !== area) : [...prev, area],
    );
  };

  const salvarConfiguracoes = async () => {
    if (!caminhaoId) return;
    setSaving(true);
    try {
      const { error } = await supabase
        .from("coco_caminhoes")
        .update({ areas_atendidas: selectedAreas })
        .eq("id", caminhaoId);

      if (error) throw error;
      setCaminhao((prev: any) => (prev ? { ...prev, areas_atendidas: selectedAreas } : prev));
      setCaminhoes((prev) =>
        prev.map((tr) => (tr.id === caminhaoId ? { ...tr, areas_atendidas: selectedAreas } : tr)),
      );
      showToast("Regiões de atendimento salvas com sucesso!");
    } catch (err: any) {
      showToast(`Erro ao salvar: ${err?.message || "verifique suas permissões."}`);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div style={{ background: t.bg, minHeight: "100svh", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <p style={{ fontFamily: "DM Sans", color: t.subtle }}>Carregando configurações...</p>
      </div>
    );
  }

  return (
    <div style={{ background: t.bg, minHeight: "100svh" }}>
      <div style={{ padding: "8px 24px 96px" }}>
        <PageHeader title="Côco & Cia" onBack={() => navigate("/app/config")} />

        {!caminhaoId ? (
          <div
            style={{
              background: t.surface,
              borderRadius: 20,
              padding: 32,
              textAlign: "center",
              marginTop: 24,
              border: `1px solid ${t.border}`,
              boxShadow: t.isDark ? "none" : "0 4px 12px rgba(11,27,62,0.05)",
            }}
          >
            <div
              style={{
                width: 64,
                height: 64,
                borderRadius: 999,
                background: "rgba(13,184,126,0.12)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                margin: "0 auto 20px",
              }}
            >
              <Recycle size={32} color="#0DB87E" />
            </div>
            <h3 style={{ fontFamily: "Syne", fontSize: 18, fontWeight: 700, color: t.text, margin: "0 0 8px" }}>
              Nenhum Veículo Vinculado
            </h3>
            <p style={{ fontFamily: "DM Sans", fontSize: 14, color: t.subtle, lineHeight: "20px", margin: "0 0 24px" }}>
              Seu perfil ainda não está vinculado a nenhum caminhão aprovado da Côco & Cia.
            </p>
            <button
              type="button"
              onClick={() => navigate("/app/prestador/coco/online")}
              style={{
                width: "100%",
                padding: "14px",
                borderRadius: 12,
                background: "#0DB87E",
                color: "#FFF",
                border: "none",
                fontFamily: "Syne",
                fontSize: 15,
                fontWeight: 700,
                cursor: "pointer",
                boxShadow: "0 4px 12px rgba(13,184,126,0.2)",
              }}
            >
              Ir para Central do Coletor
            </button>
          </div>
        ) : (
          <>
            {caminhoes.length > 1 && (
              <div style={{ marginTop: 16 }}>
                <SectionHeader>Selecionar Caminhão</SectionHeader>
                <select
                  value={caminhaoId}
                  onChange={(e) => handleSelectTruck(e.target.value)}
                  style={{
                    width: "100%",
                    height: 44,
                    borderRadius: 12,
                    padding: "0 12px",
                    background: t.surface,
                    color: t.text,
                    border: `1px solid ${t.border}`,
                    fontFamily: "DM Sans",
                    fontSize: 14,
                  }}
                >
                  {caminhoes.map((tr) => (
                    <option key={tr.id} value={tr.id}>
                      {tr.apelido || "Caminhão"} ({tr.plate || "Sem placa"})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div
              style={{
                background: t.surface,
                borderRadius: 16,
                padding: 16,
                border: `1px solid ${t.border}`,
                marginTop: 16,
                display: "flex",
                alignItems: "center",
                gap: 14,
              }}
            >
              <div
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: 10,
                  background: "rgba(13,184,126,0.12)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Recycle size={24} color="#0DB87E" />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <h4 style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 700, color: t.text, margin: 0 }}>
                  {caminhao?.apelido || "Caminhão Selecionado"}
                </h4>
                <p style={{ fontFamily: "DM Sans", fontSize: 13, color: t.subtle, margin: "2px 0 0" }}>
                  Placa: {caminhao?.plate || "Sem placa"} • {caminhao?.is_online ? "Online" : "Offline"}
                </p>
              </div>
            </div>

            <SectionHeader>Regiões de Atendimento ({selectedAreas.length})</SectionHeader>
            <SettingsGroup style={{ padding: 20 }}>
              <p style={{ fontFamily: "DM Sans", fontSize: 13, color: t.subtle, margin: "0 0 16px", lineHeight: "18px" }}>
                Selecione os bairros de Ubatuba que este caminhão atende atualmente.
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {BAIRROS_UBATUBA_COCO.map((n) => {
                  const sel = selectedAreas.includes(n);
                  return (
                    <button
                      key={n}
                      type="button"
                      onClick={() => toggleArea(n)}
                      style={{
                        borderRadius: 10,
                        padding: "8px 14px",
                        fontSize: 13,
                        fontWeight: 600,
                        cursor: "pointer",
                        border: "1px solid",
                        borderColor: sel ? "#0DB87E" : t.border,
                        background: sel ? "rgba(13,184,126,0.08)" : t.inputBg,
                        color: sel ? "#0DB87E" : t.subtle,
                        transition: "all 200ms",
                      }}
                    >
                      {n}
                    </button>
                  );
                })}
              </div>
            </SettingsGroup>

            <button
              type="button"
              onClick={salvarConfiguracoes}
              disabled={saving}
              style={{
                width: "100%",
                minHeight: 48,
                borderRadius: 12,
                background: "#0DB87E",
                color: "white",
                border: "none",
                fontFamily: "Syne",
                fontWeight: 700,
                fontSize: 15,
                cursor: "pointer",
                boxShadow: "0 4px 12px rgba(13,184,126,0.2)",
                marginTop: 8,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
              }}
            >
              {saving ? "Salvando..." : "Salvar Regiões de Atendimento"}
            </button>
          </>
        )}
      </div>
      <Toast message={toast.msg} visible={toast.visible} />
    </div>
  );
};

export default ConfigCocoPage;
