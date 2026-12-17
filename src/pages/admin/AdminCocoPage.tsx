import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {
  Recycle,
  Users,
  HeartHandshake,
  Truck,
  MapPin,
  CheckCircle2,
  Clock,
  UserCheck,
  RefreshCw,
  QrCode,
  Settings,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { getMaterial } from "@/mocks/cocoMateriais";
import { useAssociationPermissions } from "@/hooks/useAssociationPermissions";

export default function AdminCocoPage() {
  const navigate = useNavigate();
  const perms = useAssociationPermissions("coleta_seletiva");
  const canAccessManagementShortcuts =
    perms.effectiveRole !== null ? perms.canEditFinancialOrPix : true;

  const [pontos, setPontos] = useState<any[]>([]);
  const [caminhoes, setCaminhoes] = useState<any[]>([]);
  const [colaboradoresAtivos, setColaboradoresAtivos] = useState<number>(0);
  const [apadrinhadosCount, setApadrinhadosCount] = useState<number>(0);
  const [vanitySlug, setVanitySlug] = useState<string>("cocoecia");
  const [loading, setLoading] = useState(true);

  const fetchDashboardData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [pontosRes, caminhoesRes, colabRes, configRes] = await Promise.all([
        supabase.from("coco_pontos").select("*").order("created_at", { ascending: false }),
        supabase.from("coco_caminhoes").select("*").order("created_at", { ascending: false }),
        supabase
          .from("coco_colaboradores")
          .select("id, status_aprovacao, is_ativo")
          .eq("status_aprovacao", "aprovado")
          .eq("is_ativo", true),
        supabase.from("coco_config").select("vanity_slug").eq("id", 1).maybeSingle(),
      ]);

      setPontos(Array.isArray(pontosRes.data) ? pontosRes.data : []);
      setCaminhoes(Array.isArray(caminhoesRes.data) ? caminhoesRes.data : []);
      setColaboradoresAtivos(Array.isArray(colabRes.data) ? colabRes.data.length : 0);

      const slug = String(configRes.data?.vanity_slug || "cocoecia").trim() || "cocoecia";
      setVanitySlug(slug);

      let countApadrinhados = 0;
      if (typeof (supabase as any).rpc === "function") {
        try {
          const { data: cocoOwnerUuid } = await (supabase as any).rpc(
            "resolve_padrinho_by_vanity_slug",
            { p_slug: slug },
          );
          if (typeof cocoOwnerUuid === "string" && cocoOwnerUuid) {
            const { count } = await supabase
              .from("usuarios")
              .select("id", { count: "exact", head: true })
              .eq("padrinho_id", cocoOwnerUuid);
            countApadrinhados = Number(count || 0);
          }
        } catch (err) {
          console.warn("[AdminCocoPage] Erro ao contar apadrinhados:", err);
        }
      }
      setApadrinhadosCount(countApadrinhados);
    } catch (err) {
      console.warn("Erro ao carregar métricas reais de Côco & Cia:", err);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchDashboardData(false);

    if (typeof (supabase as any).channel !== "function") {
      return;
    }

    const chTrucks = supabase
      .channel("admin-coco-dashboard-caminhoes")
      .on("postgres_changes", { event: "*", schema: "public", table: "coco_caminhoes" }, () => {
        void fetchDashboardData(true);
      })
      .subscribe();

    const chPontos = supabase
      .channel("admin-coco-dashboard-pontos")
      .on("postgres_changes", { event: "*", schema: "public", table: "coco_pontos" }, () => {
        void fetchDashboardData(true);
      })
      .subscribe();

    return () => {
      if (typeof (supabase as any).removeChannel === "function") {
        supabase.removeChannel(chTrucks);
        supabase.removeChannel(chPontos);
      }
    };
  }, [fetchDashboardData]);

  const pontosColetados = pontos.filter((p) => p.status === "coletado");
  const pontosAguardando = pontos.filter((p) => p.status === "aguardando" || p.status === "confirmado");
  const cidadaosUnicosAtendidos = new Set(
    pontosColetados.map((p) => p.tomador_id).filter(Boolean),
  ).size;
  const caminhoesAprovados = caminhoes.filter(
    (c) => c.status_aprovacao === "approved" || c.status_aprovacao === "aprovado",
  );
  const caminhoesOnline = caminhoesAprovados.filter((c) => Boolean(c.is_online));

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100 p-4 sm:p-6 md:p-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-[#00E676]">
            <Recycle className="w-6 h-6" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold text-zinc-50 m-0">
              Côco &amp; Cia · Indicadores
            </h1>
            <p className="text-xs sm:text-sm text-zinc-400 mt-0.5 mb-0">
              Monitoramento real de pontos de descarte, coletas confirmadas, frota e apadrinhamentos.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span
            data-testid="admin-coco-realtime-badge"
            className="h-10 px-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-[#00E676] text-xs font-mono font-bold inline-flex items-center gap-1.5"
          >
            <span className="w-2 h-2 rounded-full bg-[#00E676] animate-pulse" />
            Ao vivo
          </span>
          <button
            type="button"
            onClick={() => void fetchDashboardData(false)}
            className="h-10 px-3.5 rounded-xl bg-[#121215] border border-zinc-800 hover:border-zinc-700 text-zinc-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Atualizar
          </button>
          <button
            type="button"
            onClick={() => navigate("/admin/coco/mapa-operacional")}
            className="h-10 px-4 rounded-xl bg-[#00E676] hover:bg-emerald-400 text-zinc-950 font-display font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer border-none"
          >
            <MapPin className="w-4 h-4" />
            Mapa Operacional
          </button>
        </div>
      </div>

      {/* 5 KPIs 100% Reais (Zero Pesagem / Zero Coluna Inexistente) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-zinc-400">Pontos Coletados</span>
            <CheckCircle2 className="w-4 h-4 text-[#00E676]" />
          </div>
          <div className="font-display text-3xl font-extrabold text-zinc-50">
            {pontosColetados.length.toLocaleString("pt-BR")}
          </div>
          <div className="mt-2 flex items-center gap-1.5 text-xs text-amber-400">
            <Clock className="w-3.5 h-3.5" />
            <span>{pontosAguardando.length} aguardando coleta</span>
          </div>
        </div>

        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-zinc-400">Cidadãos Únicos Atendidos</span>
            <Users className="w-4 h-4 text-sky-400" />
          </div>
          <div className="font-display text-3xl font-extrabold text-zinc-50">
            {cidadaosUnicosAtendidos.toLocaleString("pt-BR")}
          </div>
          <p className="mt-2 text-xs text-zinc-400 mb-0">
            Moradores/comércios distintos com coleta OK
          </p>
        </div>

        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-zinc-400">Caminhões Online / Aprovados</span>
            <Truck className="w-4 h-4 text-[#00E676]" />
          </div>
          <div className="font-display text-3xl font-extrabold text-zinc-50">
            {caminhoesOnline.length} <span className="text-lg text-zinc-500">/ {caminhoesAprovados.length}</span>
          </div>
          <p className="mt-2 text-xs text-zinc-400 mb-0">
            {caminhoesOnline.length > 0 ? "Em operação nas rotas" : "Nenhum veículo online agora"}
          </p>
        </div>

        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-zinc-400">Equipe Ativa</span>
            <UserCheck className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="font-display text-3xl font-extrabold text-zinc-50">
            {colaboradoresAtivos.toLocaleString("pt-BR")}
          </div>
          <p className="mt-2 text-xs text-zinc-400 mb-0">
            Vínculos aprovados e ativos na equipe
          </p>
        </div>

        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-zinc-400">Usuários Apadrinhados</span>
            <HeartHandshake className="w-4 h-4 text-fuchsia-400" />
          </div>
          <div className="font-display text-3xl font-extrabold text-zinc-50">
            {apadrinhadosCount.toLocaleString("pt-BR")}
          </div>
          <p className="mt-2 text-xs text-zinc-400 mb-0 font-mono truncate">
            ref={vanitySlug}
          </p>
        </div>
      </div>

      {/* Frota & Pontos Recentes */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-zinc-50 m-0">
              Frota Cadastrada
            </h2>
            <span className="px-2.5 py-1 rounded-full text-[11px] font-mono bg-emerald-500/10 border border-emerald-500/30 text-[#00E676]">
              {caminhoesOnline.length} Online
            </span>
          </div>

          {caminhoes.length === 0 ? (
            <p className="text-sm text-zinc-500 py-6 text-center m-0">
              Nenhum caminhão cadastrado ainda.
            </p>
          ) : (
            <div className="space-y-2.5">
              {caminhoes.slice(0, 6).map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between gap-3 p-3 rounded-xl bg-zinc-950 border border-zinc-800"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-zinc-100 truncate">
                      {c.apelido || "Caminhão"}
                    </div>
                    <div className="text-xs text-zinc-400">
                      Placa {c.plate || "—"} · {(c.areas_atendidas || []).length} bairro(s)
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span
                      className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                        c.is_online
                          ? "bg-emerald-500/15 text-[#00E676] border border-emerald-500/30"
                          : "bg-zinc-800 text-zinc-400"
                      }`}
                    >
                      {c.is_online ? "Online" : "Offline"}
                    </span>
                    <div className="text-[11px] text-zinc-500 mt-1">
                      {c.total_collections || 0} coletas totais
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-zinc-50 m-0">
              Pontos de Coleta Recentes
            </h2>
            <span className="px-2.5 py-1 rounded-full text-[11px] font-mono bg-zinc-900 border border-zinc-800 text-zinc-400">
              {pontos.length} registros
            </span>
          </div>

          {pontos.length === 0 ? (
            <p className="text-sm text-zinc-500 py-6 text-center m-0">
              Nenhum ponto de descarte registrado ainda.
            </p>
          ) : (
            <div className="space-y-2.5">
              {pontos.slice(0, 6).map((p) => {
                const mat = getMaterial(p.material);
                return (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-zinc-950 border border-zinc-800"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-lg">{mat.emoji}</span>
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-zinc-100 truncate">
                          {p.address || "Endereço não informado"}
                        </div>
                        <div className="text-xs text-zinc-400">
                          {mat.nome}
                          {p.coletado_por_nome ? ` · Coletado por ${p.coletado_por_nome}` : ""}
                        </div>
                      </div>
                    </div>
                    {(() => {
                      const isNotCollected =
                        p.status === "nao_coletado" || Boolean(p.nao_houve_coleta);
                      const isInferredGps =
                        p.status === "coletado" && Boolean(p.coleta_inferida);
                      const distLabel =
                        p.coleta_inferida_distancia_m != null &&
                        Number.isFinite(Number(p.coleta_inferida_distancia_m))
                          ? ` · ${Math.round(Number(p.coleta_inferida_distancia_m))}m`
                          : "";

                      if (isNotCollected) {
                        return (
                          <span
                            data-testid={`admin-coco-ponto-badge-${p.id}`}
                            className="px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 bg-red-500/15 text-red-400 border border-red-500/40"
                          >
                            Não coletado (pós-18h)
                          </span>
                        );
                      }
                      if (isInferredGps) {
                        return (
                          <span
                            data-testid={`admin-coco-ponto-badge-${p.id}`}
                            className="px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 bg-emerald-500/15 text-[#00E676] border border-emerald-500/30"
                          >
                            Coletado (GPS){distLabel}
                          </span>
                        );
                      }
                      if (p.status === "coletado") {
                        return (
                          <span
                            data-testid={`admin-coco-ponto-badge-${p.id}`}
                            className="px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 bg-emerald-500/15 text-[#00E676] border border-emerald-500/30"
                          >
                            Coletado
                          </span>
                        );
                      }
                      if (p.status === "recusado") {
                        return (
                          <span
                            data-testid={`admin-coco-ponto-badge-${p.id}`}
                            className="px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 bg-zinc-800 text-zinc-300 border border-zinc-700"
                          >
                            Ocorrência
                          </span>
                        );
                      }
                      return (
                        <span
                          data-testid={`admin-coco-ponto-badge-${p.id}`}
                          className="px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 bg-amber-500/15 text-amber-300 border border-amber-500/30"
                        >
                          Aguardando
                        </span>
                      );
                    })()}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Atalhos Alta Gestão (somente super_admin, admin e gestao) */}
      {canAccessManagementShortcuts && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <button
            type="button"
            onClick={() => navigate("/admin/coco/captacao")}
            className="rounded-2xl bg-[#121215] border border-zinc-800 hover:border-[#00E676]/50 p-4 text-left flex items-center justify-between cursor-pointer transition-colors"
          >
            <div className="flex items-center gap-3">
              <QrCode className="w-5 h-5 text-[#00E676]" />
              <div>
                <div className="text-sm font-bold text-zinc-100">Captação &amp; Apadrinhamento</div>
                <div className="text-xs text-zinc-400">QR Code oficial e link /{vanitySlug}</div>
              </div>
            </div>
            <span className="text-xs font-semibold text-[#00E676]">Abrir →</span>
          </button>

          <button
            type="button"
            onClick={() => navigate("/admin/coco/config")}
            className="rounded-2xl bg-[#121215] border border-zinc-800 hover:border-[#00E676]/50 p-4 text-left flex items-center justify-between cursor-pointer transition-colors"
          >
            <div className="flex items-center gap-3">
              <Settings className="w-5 h-5 text-[#00E676]" />
              <div>
                <div className="text-sm font-bold text-zinc-100">Configurações &amp; Chave PIX</div>
                <div className="text-xs text-zinc-400">Chave PIX oficial, missão, descrição e logo</div>
              </div>
            </div>
            <span className="text-xs font-semibold text-[#00E676]">Abrir →</span>
          </button>
        </div>
      )}
    </div>
  );
}
