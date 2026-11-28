import { useState, useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { supabase } from "@/lib/supabase";
import { ArrowLeft, MapPin } from "lucide-react";
import DiaristaTrustBadges from "@/components/diaristas/DiaristaTrustBadges";

const DIAS = ["seg", "ter", "qua", "qui", "sex", "sab", "dom"] as const;
const LETRAS = ["S", "T", "Q", "Q", "S", "S", "D"];

interface DiaristaProfileData {
  uid: string;
  nome: string;
  sexo: string | null;
  valorPorM2: number;
  valorMinimo: number;
  minimoM2: number;
  rating: number;
  totalServicos: number;
  bairro: string;
  bairrosAtendimento: string[];
  disponibilidade: Record<string, boolean>;
  anosExperiencia: number | null;
  levaKitProprio: boolean;
  atendePets: boolean;
  antecedentesVerificado: boolean;
  certificadoPhotoUrl: string | null;
  meiCnpj: string | null;
  referenciasTexto: string | null;
}

interface DiaristaReviewRow {
  id: string;
  reviewerName: string;
  rating: number;
  comment: string | null;
  createdAt: string;
}

const DiaristaPerfilPage = () => {
  const navigate = useNavigate();
  const { prestadorId } = useParams<{ prestadorId: string }>();
  const [diarista, setDiarista] = useState<DiaristaProfileData | null>(null);
  const [avaliacoes, setAvaliacoes] = useState<DiaristaReviewRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [m2Input, setM2Input] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      if (!prestadorId) {
        if (active) setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const [{ data: perfil }, { data: revs }] = await Promise.all([
          supabase
            .from("diarista_perfis")
            .select("*")
            .eq("user_id", prestadorId)
            .maybeSingle(),
          supabase
            .from("diarista_avaliacoes")
            .select("id, reviewer_id, rating, comment, created_at")
            .eq("reviewed_id", prestadorId)
            .order("created_at", { ascending: false })
            .limit(20),
        ]);

        if (!active) return;

        if (perfil) {
          const bairros =
            Array.isArray(perfil.bairros_atendimento) && perfil.bairros_atendimento.length > 0
              ? perfil.bairros_atendimento
              : typeof perfil.endereco === "string"
                ? perfil.endereco.split(",").map((s: string) => s.trim()).filter(Boolean)
                : [];

          setDiarista({
            uid: perfil.user_id,
            nome: perfil.nome || "Diarista UBT",
            sexo: perfil.sexo || perfil.gender || null,
            valorPorM2: Number(perfil.valor_por_m2) || 0,
            valorMinimo: Number(perfil.valor_minimo) || 0,
            minimoM2: Number(perfil.minimo_m2) || 40,
            rating: Number(perfil.rating) || 0,
            totalServicos: Number(perfil.total_servicos) || 0,
            bairro: bairros[0] || (typeof perfil.endereco === "string" && perfil.endereco.trim()) || "Ubatuba",
            bairrosAtendimento: bairros,
            disponibilidade:
              perfil.disponibilidade && typeof perfil.disponibilidade === "object"
                ? perfil.disponibilidade
                : {},
            anosExperiencia: perfil.anos_experiencia != null ? Number(perfil.anos_experiencia) : null,
            levaKitProprio: Boolean(perfil.leva_kit_proprio),
            atendePets: Boolean(perfil.atende_pets),
            antecedentesVerificado: Boolean(perfil.antecedentes_verificado),
            certificadoPhotoUrl: perfil.certificado_photo_url || null,
            meiCnpj: perfil.mei_cnpj || null,
            referenciasTexto: perfil.referencias_texto || null,
          });
        }

        if (Array.isArray(revs) && revs.length > 0) {
          const reviewerIds = Array.from(new Set(revs.map((r: any) => r.reviewer_id).filter(Boolean)));
          const nameMap = new Map<string, string>();
          if (reviewerIds.length > 0) {
            const { data: users } = await supabase
              .from("usuarios")
              .select("id, nome")
              .in("id", reviewerIds);
            (users || []).forEach((u: any) => {
              if (u?.id && u?.nome) nameMap.set(u.id, u.nome);
            });
          }

          if (!active) return;
          setAvaliacoes(
            revs.map((r: any) => ({
              id: r.id,
              reviewerName: nameMap.get(r.reviewer_id) || "Cliente UBT",
              rating: Number(r.rating) || 5,
              comment: r.comment || null,
              createdAt: r.created_at,
            })),
          );
        } else {
          setAvaliacoes([]);
        }
      } catch (err) {
        console.error("[DiaristaPerfilPage] Erro ao carregar perfil:", err);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [prestadorId]);

  if (loading) {
    return <div style={{ padding: 24, color: "white", background: "#09090B", minHeight: "100svh" }}>Carregando...</div>;
  }

  if (!diarista) {
    return (
      <div style={{ background: "#09090B", minHeight: "100svh", color: "white", padding: 24 }}>
        <button onClick={() => navigate("/app/diaristas")} style={{ background: "none", border: "none", color: "white", cursor: "pointer" }}>
          <ArrowLeft size={22} />
        </button>
        <p style={{ marginTop: 24, fontFamily: "DM Sans" }}>Diarista não encontrada.</p>
      </div>
    );
  }

  const initials = diarista.nome
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  const minPrice = Math.max(diarista.valorMinimo, diarista.minimoM2 * diarista.valorPorM2);
  const estimativaNum = m2Input ? Math.max(diarista.valorMinimo, Number(m2Input) * diarista.valorPorM2) : null;

  return (
    <div style={{ background: "#09090B", minHeight: "100svh", paddingBottom: 100 }}>
      <header style={{ padding: "20px 24px 0", display: "flex", alignItems: "center", gap: 12 }}>
        <button onClick={() => navigate(-1)} style={{ background: "none", border: "none", cursor: "pointer", padding: 0 }} aria-label="Voltar">
          <ArrowLeft size={22} color="white" />
        </button>
        <h1 style={{ fontFamily: "Syne", fontSize: 20, fontWeight: 700, color: "white", margin: 0 }}>Perfil</h1>
      </header>

      <div style={{ height: 150, background: "linear-gradient(135deg,#132348,#1C3261)", position: "relative", marginTop: 20 }}>
        <div style={{ position: "absolute", bottom: -34, left: 24, width: 68, height: 68, borderRadius: 999, background: "rgba(13,184,126,0.20)", border: "3px solid #0DB87E", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <span style={{ fontFamily: "Syne", fontSize: 22, fontWeight: 700, color: "#0DB87E" }}>{initials}</span>
        </div>
        <button
          type="button"
          onClick={() => navigate(`/app/diaristas/agendar/${prestadorId}`)}
          style={{ position: "absolute", bottom: -20, right: 24, background: "#0DB87E", color: "white", border: "none", borderRadius: 999, padding: "10px 24px", fontFamily: "Syne", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
        >
          Continuar
        </button>
      </div>

      <div style={{ padding: "0 24px", marginTop: 46 }}>
        <h2 style={{ fontFamily: "Syne", fontSize: 20, fontWeight: 700, color: "white", margin: 0 }}>{diarista.nome}</h2>
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 4 }}>
          <MapPin size={14} color="#0DB87E" />
          <span style={{ fontFamily: "DM Sans", fontSize: 13, color: "rgba(255,255,255,0.65)" }}>{diarista.bairro}, Ubatuba</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 4, marginTop: 6 }}>
          {diarista.rating > 0 ? (
            <>
              {Array.from({ length: Math.max(1, Math.round(diarista.rating)) }).map((_, i) => (
                <span key={i} style={{ color: "#F5A623", fontSize: 14 }}>★</span>
              ))}
              <span style={{ fontFamily: "DM Sans", fontSize: 13, color: "white", marginLeft: 2 }}>
                {diarista.rating.toFixed(1)}
              </span>
            </>
          ) : (
            <span style={{ fontFamily: "DM Sans", fontSize: 12, color: "#0DB87E", fontWeight: 600 }}>
              Cadastro Verificado
            </span>
          )}
          <span style={{ fontFamily: "DM Sans", fontSize: 12, color: "rgba(255,255,255,0.45)", marginLeft: 4 }}>
            ({diarista.totalServicos} {diarista.totalServicos === 1 ? "serviço concluído" : "serviços concluídos"})
          </span>
        </div>

        {String(diarista.sexo || "").toLowerCase() === "feminino" && (
          <span style={{ display: "inline-block", marginTop: 8, background: "rgba(155,89,182,0.15)", border: "1px solid rgba(155,89,182,0.30)", borderRadius: 999, padding: "2px 10px", fontFamily: "DM Sans", fontSize: 11, color: "#C084FC" }}>
            👩 Feminino
          </span>
        )}

        <div style={{ marginTop: 12 }}>
          <DiaristaTrustBadges
            showBairros
            showReferencias
            info={{
              anosExperiencia: diarista.anosExperiencia,
              levaKitProprio: diarista.levaKitProprio,
              atendePets: diarista.atendePets,
              antecedentesVerificado: diarista.antecedentesVerificado,
              certificadoPhotoUrl: diarista.certificadoPhotoUrl,
              meiCnpj: diarista.meiCnpj,
              bairrosAtendimento: diarista.bairrosAtendimento,
              referenciasTexto: diarista.referenciasTexto,
            }}
          />
        </div>
      </div>

      <div style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 14, padding: 16, margin: "20px 24px 0" }}>
        <p style={{ fontFamily: "DM Sans", fontSize: 12, fontWeight: 600, textTransform: "uppercase", color: "rgba(255,255,255,0.45)", letterSpacing: 1, margin: "0 0 14px 0" }}>Precificação</p>

        <div style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.05)", borderRadius: 10, padding: 16, marginBottom: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <span style={{ fontFamily: "Syne", fontSize: 15, fontWeight: 700, color: "white" }}>Valor Base</span>
            <span style={{ fontFamily: "DM Sans", fontSize: 20, fontWeight: 700, color: "#0DB87E" }}>
              R$ {diarista.valorPorM2.toFixed(2).replace(".", ",")}
              <span style={{ fontSize: 12, fontWeight: 400, color: "rgba(255,255,255,0.5)" }}>/m²</span>
            </span>
          </div>
          <p style={{ fontFamily: "DM Sans", fontSize: 12, color: "rgba(255,255,255,0.45)", margin: "4px 0 12px 0" }}>
            Área mínima de {diarista.minimoM2}m² (Diária mínima de R$ {minPrice.toFixed(2).replace(".", ",")})
          </p>
          <div style={{ borderTop: "1px solid rgba(255,255,255,0.08)", paddingTop: 10, display: "flex", gap: 8, alignItems: "center" }}>
            <span style={{ fontSize: 16 }}>📦</span>
            <p style={{ fontFamily: "DM Sans", fontSize: 12, color: "rgba(255,255,255,0.7)", margin: 0, lineHeight: 1.3 }}>
              <strong>Pagamento somente ao final:</strong> você paga via Pix ou Cartão no app somente após a conclusão da limpeza.
            </p>
          </div>
        </div>

        <div style={{ borderTop: "1px solid rgba(255,255,255,0.10)", paddingTop: 16 }}>
          <p style={{ fontFamily: "Syne", fontSize: 13, fontWeight: 700, color: "#0DB87E", margin: "0 0 4px 0" }}>⚡ Simular Orçamento</p>
          <p style={{ fontFamily: "DM Sans", fontSize: 12, color: "rgba(255,255,255,0.5)", margin: "0 0 12px 0" }}>
            Insira a metragem (m²) do seu imóvel para calcular uma estimativa base:
          </p>

          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12, background: "rgba(13,184,126,0.05)", border: "1px solid rgba(13,184,126,0.2)", borderRadius: 10, padding: "10px 14px" }}>
              <input
                type="number"
                value={m2Input}
                onChange={(e) => setM2Input(e.target.value)}
                placeholder="Ex: 60"
                style={{ width: 80, height: 38, textAlign: "center", fontFamily: "DM Sans", fontSize: 15, fontWeight: 700, color: "white", background: "rgba(255,255,255,0.08)", border: "1px solid rgba(255,255,255,0.15)", borderRadius: 8, outline: "none" }}
              />
              <span style={{ fontFamily: "DM Sans", fontSize: 13, color: "rgba(255,255,255,0.7)" }}>metros quadrados do imóvel</span>
            </div>

            {estimativaNum !== null && (
              <div style={{ display: "flex", flexDirection: "column", gap: 6, background: "rgba(0,0,0,0.2)", borderRadius: 8, padding: 12, border: "1px solid rgba(255,255,255,0.05)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontFamily: "DM Sans", fontSize: 13, color: "rgba(255,255,255,0.6)" }}>Diária Estimada (Base):</span>
                  <span style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 700, color: "#0DB87E" }}>
                    R$ {estimativaNum.toFixed(2).replace(".", ",")}
                  </span>
                </div>
                <p style={{ fontFamily: "DM Sans", fontSize: 11, color: "rgba(255,255,255,0.4)", margin: "4px 0 0 0", lineHeight: 1.3 }}>
                  *Não inclui taxas adicionais de kit de limpeza (detalhado ao agendar).
                </p>
                {+m2Input < diarista.minimoM2 && (
                  <p style={{ color: "#E74C3C", fontSize: 11, fontFamily: "DM Sans", margin: "4px 0 0 0", fontWeight: 600 }}>
                    ⚠️ Abaixo da área mínima de {diarista.minimoM2}m²
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <div style={{ padding: "0 24px", marginTop: 16 }}>
        <p style={{ fontFamily: "DM Sans", fontSize: 11, fontWeight: 600, textTransform: "uppercase", color: "rgba(255,255,255,0.45)", letterSpacing: 1, margin: 0 }}>Dias disponíveis</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 6, marginTop: 8 }}>
          {DIAS.map((dia, i) => {
            const ok = Boolean(diarista.disponibilidade[dia]);
            return (
              <div key={dia} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
                <span style={{ fontFamily: "DM Sans", fontSize: 10, color: "rgba(255,255,255,0.35)" }}>{LETRAS[i]}</span>
                <div style={{ width: 36, height: 36, borderRadius: 999, display: "flex", alignItems: "center", justifyContent: "center", background: ok ? "rgba(13,184,126,0.15)" : "rgba(255,255,255,0.04)", border: ok ? "1px solid rgba(13,184,126,0.30)" : "none" }}>
                  <span style={{ fontFamily: "DM Sans", fontSize: 12, fontWeight: ok ? 600 : 400, color: ok ? "#0DB87E" : "rgba(255,255,255,0.20)" }}>
                    {LETRAS[i]}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div style={{ padding: "0 24px", marginTop: 16 }}>
        <p style={{ fontFamily: "DM Sans", fontSize: 11, fontWeight: 600, textTransform: "uppercase", color: "rgba(255,255,255,0.45)", letterSpacing: 1, margin: 0 }}>
          Avaliações recentes
        </p>
        <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }}>
          {avaliacoes.length === 0 ? (
            <div style={{ background: "rgba(255,255,255,0.03)", border: "1px dashed rgba(255,255,255,0.08)", borderRadius: 12, padding: 16, textAlign: "center" }}>
              <p style={{ fontFamily: "DM Sans", fontSize: 13, color: "rgba(255,255,255,0.5)", margin: 0 }}>
                Sem avaliações ainda
              </p>
            </div>
          ) : (
            avaliacoes.map((a) => {
              const ini = a.reviewerName
                .split(" ")
                .map((n) => n[0])
                .slice(0, 2)
                .join("")
                .toUpperCase();
              const dateLabel = a.createdAt
                ? new Date(a.createdAt).toLocaleDateString("pt-BR")
                : "";
              return (
                <div key={a.id} style={{ background: "rgba(255,255,255,0.04)", borderRadius: 12, padding: 14 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <div style={{ width: 32, height: 32, borderRadius: 999, background: "rgba(13,184,126,0.15)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <span style={{ fontFamily: "Syne", fontSize: 12, fontWeight: 700, color: "#0DB87E" }}>{ini}</span>
                    </div>
                    <span style={{ fontFamily: "DM Sans", fontSize: 13, fontWeight: 600, color: "white", flex: 1 }}>{a.reviewerName}</span>
                    <span style={{ fontFamily: "DM Sans", fontSize: 11, color: "rgba(255,255,255,0.40)" }}>{dateLabel}</span>
                  </div>
                  <div style={{ marginTop: 4 }}>
                    {Array.from({ length: a.rating }).map((_, k) => (
                      <span key={k} style={{ color: "#F5A623", fontSize: 12 }}>★</span>
                    ))}
                  </div>
                  {a.comment && (
                    <p style={{ fontFamily: "DM Sans", fontSize: 13, color: "rgba(255,255,255,0.65)", lineHeight: 1.5, marginTop: 6, marginBottom: 0 }}>
                      {a.comment}
                    </p>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={() => navigate(`/app/diaristas/agendar/${prestadorId}`)}
        style={{ position: "fixed", bottom: 64, left: 0, right: 0, background: "#0DB87E", minHeight: 52, borderRadius: "16px 16px 0 0", padding: "0 24px", border: "none", fontFamily: "Syne", fontSize: 14, fontWeight: 600, color: "white", cursor: "pointer", zIndex: 10 }}
      >
        Continuar
      </button>
    </div>
  );
};

export default DiaristaPerfilPage;
