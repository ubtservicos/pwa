import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, MapPin, Search, Sparkles } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { MATERIAIS_PADRAO } from "@/mocks/diaristasMateriais";
import { haversineKm, formatDist } from "@/utils/geo";
import { reverseGeocode } from "@/lib/geoService";
import DiaristaTrustBadges, { parseDiaristaLocation } from "@/components/diaristas/DiaristaTrustBadges";
import { formatBrlDiarista, resolveDiaristaPricingFromProfile } from "@/lib/diaristasSizing";

type Filtro = "todas" | "top" | "preco";

const FILTROS: { key: Filtro; label: string }[] = [
  { key: "todas", label: "Todas" },
  { key: "top", label: "⭐ Mais bem avaliadas" },
  { key: "preco", label: "💰 Menor preço" },
];

const DIAS = ["seg", "ter", "qua", "qui", "sex", "sab", "dom"] as const;
const LETRAS = ["S", "T", "Q", "Q", "S", "S", "D"];

const UBATUBA_CENTER = { lat: -23.4336, lng: -45.0838 };

interface DiaristaListing {
  uid: string;
  nome: string;
  sexo: string | null;
  valorPorM2: number;
  valorMinimo: number;
  valorKitnet: number;
  minimoM2: number;
  rating: number;
  totalServicos: number;
  bairro: string;
  bairrosAtendimento: string[];
  location: { lat: number; lng: number } | null;
  materiais: string[];
  disponibilidade: Record<string, boolean>;
  anosExperiencia: number | null;
  levaKitProprio: boolean;
  atendePets: boolean;
  antecedentesVerificado: boolean;
  certificadoPhotoUrl: string | null;
  meiCnpj: string | null;
}

const DiaristasBuscaPage = () => {
  const navigate = useNavigate();
  const user = useCurrentUser();
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const [busca, setBusca] = useState("");
  const [diaristas, setDiaristas] = useState<DiaristaListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [soMulheres, setSoMulheres] = useState(false);
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number }>(UBATUBA_CENTER);
  const [userLocationLabel, setUserLocationLabel] = useState<string>("Ubatuba, SP");

  useEffect(() => {
    let active = true;
    if (typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          if (!active) return;
          const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
          setUserCoords(coords);
          try {
            const addr = await reverseGeocode(coords.lat, coords.lng);
            if (active && addr) setUserLocationLabel(addr);
          } catch {
            // Keep clean fallback label
          }
        },
        () => {
          // Fallback cleanly to Ubatuba center
        },
        { enableHighAccuracy: false, timeout: 6000, maximumAge: 120_000 },
      );
    }
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const { data, error } = await supabase
          .from("diarista_perfis")
          .select("*")
          .eq("is_online", true)
          .eq("kyc_status", "approved");

        if (!active) return;
        if (error) {
          console.error("[DiaristasBuscaPage] Erro ao buscar diaristas:", error);
          setDiaristas([]);
          return;
        }

        const formatted: DiaristaListing[] = (data || [])
          .filter((d: any) => d.is_online === true && d.kyc_status === "approved")
          .map((d: any) => {
            const bairros = Array.isArray(d.bairros_atendimento) && d.bairros_atendimento.length > 0
              ? d.bairros_atendimento
              : typeof d.endereco === "string"
                ? d.endereco.split(",").map((s: string) => s.trim()).filter(Boolean)
                : [];
            const bairroPrincipal = bairros[0] || (typeof d.endereco === "string" && d.endereco.trim()) || "Ubatuba";
            const pricing = resolveDiaristaPricingFromProfile(d);
            return {
              uid: d.user_id,
              nome: d.nome || "Diarista UBT",
              sexo: d.sexo || d.gender || null,
              valorPorM2: Number(d.valor_por_m2) || 0,
              valorMinimo: Number(d.valor_minimo) || 0,
              valorKitnet: pricing.valorKitnet,
              minimoM2: Number(d.minimo_m2) || 40,
              rating: Number(d.rating) || 0,
              totalServicos: Number(d.total_servicos) || 0,
              bairro: bairroPrincipal,
              bairrosAtendimento: bairros,
              location: parseDiaristaLocation(d.location),
              materiais: Array.isArray(d.materiais) ? d.materiais : [],
              disponibilidade: (d.disponibilidade && typeof d.disponibilidade === "object") ? d.disponibilidade : {},
              anosExperiencia: d.anos_experiencia != null ? Number(d.anos_experiencia) : null,
              levaKitProprio: Boolean(d.leva_kit_proprio),
              atendePets: Boolean(d.atende_pets),
              antecedentesVerificado: Boolean(d.antecedentes_verificado),
              certificadoPhotoUrl: d.certificado_photo_url || null,
              meiCnpj: d.mei_cnpj || null,
            };
          });
        setDiaristas(formatted);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  const isTomadoraMulher = String(user?.sexo || "").toLowerCase() === "feminino";

  const filtered = useMemo(() => {
    return diaristas
      .filter((d) => {
        if (soMulheres && String(d.sexo || "").toLowerCase() !== "feminino") return false;
        if (busca.trim()) {
          const q = busca.trim().toLowerCase();
          const matchNome = d.nome.toLowerCase().includes(q);
          const matchBairro =
            d.bairro.toLowerCase().includes(q) ||
            d.bairrosAtendimento.some((b) => b.toLowerCase().includes(q));
          return matchNome || matchBairro;
        }
        return true;
      })
      .sort((a, b) => {
        if (filtro === "top") return b.rating - a.rating || b.totalServicos - a.totalServicos;
        if (filtro === "preco") return a.valorKitnet - b.valorKitnet;
        if (a.location && b.location) {
          const distA = haversineKm(userCoords.lat, userCoords.lng, a.location.lat, a.location.lng);
          const distB = haversineKm(userCoords.lat, userCoords.lng, b.location.lat, b.location.lng);
          return distA - distB;
        }
        return b.rating - a.rating;
      });
  }, [filtro, busca, diaristas, soMulheres, userCoords]);

  return (
    <div style={{ background: "#09090B", minHeight: "100svh", paddingBottom: 96 }}>
      <header style={{ padding: "20px 24px 0", display: "flex", alignItems: "center", gap: 12 }}>
        <button onClick={() => navigate("/app/home")} style={{ background: "none", border: "none", cursor: "pointer", padding: 0 }} aria-label="Voltar">
          <ArrowLeft size={22} color="white" />
        </button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1 style={{ fontFamily: "Syne", fontSize: 20, fontWeight: 700, color: "white", margin: 0 }}>Diaristas</h1>
          <div style={{ display: "flex", alignItems: "center", gap: 4, marginTop: 2 }}>
            <MapPin size={12} color="#0DB87E" />
            <span style={{ fontFamily: "DM Sans", fontSize: 11, color: "rgba(255,255,255,0.55)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {userLocationLabel}
            </span>
          </div>
        </div>
      </header>

      <div style={{ padding: "14px 24px 0", display: "flex", gap: 8, overflowX: "auto", scrollbarWidth: "none" }}>
        {FILTROS.map((f) => {
          const active = filtro === f.key;
          return (
            <button
              key={f.key}
              type="button"
              onClick={() => setFiltro(f.key)}
              style={{
                background: active ? "#00FF66" : "rgba(255,255,255,0.06)",
                border: active ? "none" : "1px solid rgba(255,255,255,0.08)",
                color: active ? "#09090B" : "rgba(255,255,255,0.55)",
                fontFamily: "DM Sans",
                fontSize: 13,
                fontWeight: active ? 600 : 400,
                borderRadius: 999,
                padding: "7px 16px",
                flexShrink: 0,
                cursor: "pointer",
                whiteSpace: "nowrap",
              }}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      {isTomadoraMulher && (
        <div style={{ padding: "14px 24px 0", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 18 }}>👩</span>
            <span style={{ fontFamily: "DM Sans", fontSize: 14, fontWeight: 600, color: "white" }}>Mostrar só mulheres</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={soMulheres}
            onClick={() => setSoMulheres((v) => !v)}
            style={{
              width: 44,
              height: 24,
              borderRadius: 12,
              border: "none",
              background: soMulheres ? "#00FF66" : "rgba(255,255,255,0.2)",
              position: "relative",
              cursor: "pointer",
              transition: "0.2s",
              padding: 0,
            }}
          >
            <span
              style={{
                display: "block",
                width: 20,
                height: 20,
                borderRadius: 10,
                background: "white",
                position: "absolute",
                top: 2,
                left: soMulheres ? 22 : 2,
                transition: "0.2s",
              }}
            />
          </button>
        </div>
      )}

      <div style={{ margin: "12px 24px 0", display: "flex", alignItems: "center", gap: 10, background: "#18181B", border: "1px solid #27272A", borderRadius: 12, height: 48, padding: "0 14px" }}>
        <Search size={16} color="rgba(255,255,255,0.40)" />
        <input
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar por nome ou bairro..."
          style={{ flex: 1, background: "transparent", border: "none", outline: "none", color: "white", fontFamily: "DM Sans", fontSize: 14 }}
        />
      </div>

      <div style={{ padding: "14px 24px 0", display: "flex", flexDirection: "column", gap: 12 }}>
        {loading && (
          <div style={{ textAlign: "center", marginTop: 48 }}>
            <p style={{ fontFamily: "DM Sans", fontSize: 14, color: "rgba(255,255,255,0.55)" }}>Buscando diaristas disponíveis...</p>
          </div>
        )}

        {!loading && filtered.length === 0 && (
          <div style={{ textAlign: "center", marginTop: 60 }}>
            <Sparkles size={40} color="rgba(255,255,255,0.20)" style={{ margin: "0 auto" }} />
            <p style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 700, color: "white", marginTop: 12 }}>Nenhuma diarista encontrada.</p>
            <p style={{ fontFamily: "DM Sans", fontSize: 13, color: "rgba(255,255,255,0.55)" }}>
              Tente outro filtro ou aguarde profissionais ficarem online.
            </p>
          </div>
        )}

        {!loading &&
          filtered.map((d) => {
            const distKm = d.location
              ? haversineKm(userCoords.lat, userCoords.lng, d.location.lat, d.location.lng)
              : null;
            const distText = distKm !== null && Number.isFinite(distKm) ? formatDist(distKm) : null;

            return (
              <div
                key={d.uid}
                onClick={() => navigate(`/app/diaristas/${d.uid}`)}
                style={{ background: "#18181B", border: "1px solid #27272A", borderRadius: 16, padding: 16, cursor: "pointer" }}
              >
                <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
                  <div style={{ width: 52, height: 52, borderRadius: 999, background: "rgba(0,255,102,0.15)", border: "2px solid rgba(0,255,102,0.30)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                    <span style={{ fontFamily: "Syne", fontSize: 18, fontWeight: 700, color: "#00FF66" }}>
                      {d.nome.split(" ").map((n) => n[0]).slice(0, 2).join("").toUpperCase()}
                    </span>
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                      <span style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 700, color: "white", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {d.nome}
                      </span>
                      {String(d.sexo || "").toLowerCase() === "feminino" && (
                        <span style={{ background: "rgba(155,89,182,0.15)", border: "1px solid rgba(155,89,182,0.30)", borderRadius: 999, padding: "2px 8px", fontFamily: "DM Sans", fontSize: 10, color: "#C084FC", whiteSpace: "nowrap" }}>
                          👩 Feminino
                        </span>
                      )}
                    </div>
                    <p style={{ fontFamily: "DM Sans", fontSize: 12, color: "rgba(255,255,255,0.55)", marginTop: 2, marginBottom: 0 }}>
                      {d.bairro}
                      {distText ? ` · ${distText}` : ""}
                    </p>
                    <div style={{ display: "flex", alignItems: "center", gap: 4, marginTop: 4 }}>
                      {d.totalServicos > 0 || d.rating > 0 ? (
                        <>
                          <span style={{ color: "#F5A623", fontSize: 12 }}>★</span>
                          <span style={{ fontFamily: "DM Sans", fontSize: 12, fontWeight: 600, color: "white" }}>
                            {d.rating > 0 ? d.rating.toFixed(1) : "Novo"}
                          </span>
                          <span style={{ fontFamily: "DM Sans", fontSize: 11, color: "rgba(255,255,255,0.45)" }}>
                            ({d.totalServicos} {d.totalServicos === 1 ? "serviço" : "serviços"})
                          </span>
                        </>
                      ) : (
                        <span style={{ fontFamily: "DM Sans", fontSize: 11, color: "rgba(255,255,255,0.45)" }}>
                          Nova profissional verificada
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div style={{ marginTop: 10 }}>
                  <DiaristaTrustBadges
                    compact
                    info={{
                      anosExperiencia: d.anosExperiencia,
                      levaKitProprio: d.levaKitProprio,
                      atendePets: d.atendePets,
                      antecedentesVerificado: d.antecedentesVerificado,
                      certificadoPhotoUrl: d.certificadoPhotoUrl,
                      meiCnpj: d.meiCnpj,
                      bairrosAtendimento: d.bairrosAtendimento,
                    }}
                  />
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 12, gap: 8 }}>
                  <div>
                    <span style={{ fontFamily: "Syne", fontSize: 15, fontWeight: 700, color: "#00E676" }}>
                      A partir de {formatBrlDiarista(d.valorKitnet)}
                    </span>
                    <span style={{ fontFamily: "DM Sans", fontSize: 11, color: "rgba(255,255,255,0.45)", marginLeft: 6 }}>
                      (Kitnet · aprox. 25–40 m²)
                    </span>
                  </div>
                  <div style={{ display: "flex", gap: 4 }}>
                    {DIAS.map((dia, i) => {
                      const ok = Boolean(d.disponibilidade[dia]);
                      return (
                        <div
                          key={dia}
                          style={{
                            width: 22,
                            height: 22,
                            borderRadius: 999,
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            background: ok ? "rgba(13,184,126,0.20)" : "rgba(255,255,255,0.04)",
                          }}
                        >
                          <span style={{ fontFamily: "DM Sans", fontSize: 10, fontWeight: 600, color: ok ? "#0DB87E" : "rgba(255,255,255,0.25)" }}>
                            {LETRAS[i]}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {d.materiais.length > 0 && (
                  <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 10 }}>
                    {d.materiais.map((mId) => {
                      const m = MATERIAIS_PADRAO.find((x) => x.id === mId);
                      return m ? <span key={mId} style={{ fontSize: 14 }}>{m.emoji}</span> : null;
                    })}
                    <span style={{ fontFamily: "DM Sans", fontSize: 11, color: "rgba(255,255,255,0.40)", marginLeft: 2 }}>
                      Kit disponível
                    </span>
                  </div>
                )}
              </div>
            );
          })}
      </div>
    </div>
  );
};

export default DiaristasBuscaPage;
