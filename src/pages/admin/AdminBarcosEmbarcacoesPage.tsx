import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Anchor,
  Check,
  CheckCircle2,
  Edit3,
  FileCheck2,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
  Ship,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { SplitBrutoLiquidoInputs } from "@/components/SplitBrutoLiquidoInputs";
import {
  BOAT_TYPES,
  HABILITACAO_OPTIONS,
  UBATUBA_BOARDING_POINTS,
  formatBarcoBrl,
  getBarcoKycStatusLabel,
  getBoatTypeEmoji,
  getBoatTypeLabel,
  type BarcoEmbarcacaoRow,
  type BarcoKycStatus,
  type BarcoTipoKey,
} from "@/lib/barcosCatalog";
import { parseBrlNumberInput } from "@/lib/splitPriceCalculator";

interface BoatWithCaptain extends BarcoEmbarcacaoRow {
  captain_name?: string | null;
  captain_email?: string | null;
  captain_phone?: string | null;
}

export default function AdminBarcosEmbarcacoesPage() {
  const navigate = useNavigate();
  const currentUser = useCurrentUser();
  const [boats, setBoats] = useState<BoatWithCaptain[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Filtros multi-select ON/OFF
  const [kycFilters, setKycFilters] = useState<BarcoKycStatus[]>([]);
  const [typeFilters, setTypeFilters] = useState<BarcoTipoKey[]>([]);
  const [modFilters, setModFilters] = useState<Array<"passeio" | "taxi_boat" | "encomenda">>([]);
  const [search, setSearch] = useState("");

  // Modal KYC / Aprovação & Reprovação
  const [kycModalBoat, setKycModalBoat] = useState<BoatWithCaptain | null>(null);
  const [kycReason, setKycReason] = useState("");
  const [savingKyc, setSavingKyc] = useState(false);

  // Modal Editar Embarcação (com SplitBrutoLiquidoInputs)
  const [editBoat, setEditBoat] = useState<BoatWithCaptain | null>(null);
  const [editNome, setEditNome] = useState("");
  const [editTipo, setEditTipo] = useState<BarcoTipoKey>("lancha");
  const [editMinPax, setEditMinPax] = useState("2");
  const [editMaxPax, setEditMaxPax] = useState("12");
  const [editTie, setEditTie] = useState("");
  const [editHab, setEditHab] = useState("Arrais Amador");
  const [editPonto, setEditPonto] = useState("");
  const [editAceitaPasseio, setEditAceitaPasseio] = useState(true);
  const [editAceitaTaxi, setEditAceitaTaxi] = useState(false);
  const [editAceitaEncomenda, setEditAceitaEncomenda] = useState(false);
  const [editTarifaTaxi, setEditTarifaTaxi] = useState("");
  const [editTarifaEncomenda, setEditTarifaEncomenda] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const loadBoats = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const { data, error } = await supabase
        .from("barco_embarcacoes")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;

      const raw = Array.isArray(data) ? (data as unknown as BarcoEmbarcacaoRow[]) : [];
      const captainIds = Array.from(new Set(raw.map((b) => b.prestador_id).filter(Boolean)));
      const capMap = new Map<string, { nome?: string | null; email?: string | null; tel?: string | null }>();

      if (captainIds.length > 0) {
        try {
          const [uRes, pRes] = await Promise.all([
            supabase.from("usuarios").select("id, nome, email, telefone").in("id", captainIds),
            supabase.from("profiles").select("id, name, email, phone").in("id", captainIds),
          ]);
          if (Array.isArray(pRes.data)) {
            for (const p of pRes.data as any[]) {
              capMap.set(String(p.id), { nome: p.name, email: p.email, tel: p.phone });
            }
          }
          if (Array.isArray(uRes.data)) {
            for (const u of uRes.data as any[]) {
              const prev = capMap.get(String(u.id)) || {};
              capMap.set(String(u.id), {
                nome: u.nome || prev.nome,
                email: u.email || prev.email,
                tel: u.telefone || prev.tel,
              });
            }
          }
        } catch {
          // fallback silencioso
        }
      }

      setBoats(
        raw.map((b) => {
          const cap = capMap.get(b.prestador_id);
          return {
            ...b,
            captain_name: cap?.nome || cap?.email?.split("@")[0] || "Comandante UBT",
            captain_email: cap?.email || null,
            captain_phone: cap?.tel || null,
          };
        }),
      );
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao carregar embarcações.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBoats();
  }, [loadBoats]);

  const filteredBoats = useMemo(() => {
    const q = search.trim().toLowerCase();
    return boats.filter((b) => {
      if (kycFilters.length > 0 && !kycFilters.includes(b.kyc_status)) return false;
      if (typeFilters.length > 0 && !typeFilters.includes(b.tipo_embarcacao)) return false;
      if (modFilters.length > 0) {
        const matchesMod = modFilters.some(
          (m) =>
            (m === "passeio" && b.aceita_passeio) ||
            (m === "taxi_boat" && b.aceita_taxi_boat) ||
            (m === "encomenda" && b.aceita_encomenda),
        );
        if (!matchesMod) return false;
      }
      if (!q) return true;
      return (
        b.nome_embarcacao.toLowerCase().includes(q) ||
        String(b.captain_name || "").toLowerCase().includes(q) ||
        String(b.inscricao_capitania || "").toLowerCase().includes(q) ||
        String(b.ponto_embarque_principal || "").toLowerCase().includes(q) ||
        getBoatTypeLabel(b.tipo_embarcacao).toLowerCase().includes(q)
      );
    });
  }, [boats, kycFilters, typeFilters, modFilters, search]);

  const handleKycDecision = async (decision: "approved" | "rejected") => {
    if (!kycModalBoat) return;
    if (decision === "rejected" && !kycReason.trim()) {
      toast.error("Informe o motivo da reprovação do KYC náutico.");
      return;
    }
    setSavingKyc(true);
    try {
      const payload: Record<string, any> = {
        kyc_status: decision,
        kyc_observacoes: kycReason.trim() || null,
        updated_at: new Date().toISOString(),
      };
      if (decision === "approved") {
        payload.kyc_aprovado_em = new Date().toISOString();
        payload.kyc_aprovado_por = currentUser?.uid || null;
      }
      const { error } = await supabase
        .from("barco_embarcacoes")
        .update(payload)
        .eq("id", kycModalBoat.id);
      if (error) throw error;

      toast.success(
        decision === "approved"
          ? `Embarcação "${kycModalBoat.nome_embarcacao}" aprovada!`
          : `KYC da embarcação "${kycModalBoat.nome_embarcacao}" reprovado.`,
      );
      setKycModalBoat(null);
      setKycReason("");
      await loadBoats();
    } catch (err: any) {
      toast.error(err?.message || "Erro ao atualizar status KYC da embarcação.");
    } finally {
      setSavingKyc(false);
    }
  };

  const openEditModal = (boat: BoatWithCaptain) => {
    setEditBoat(boat);
    setEditNome(boat.nome_embarcacao);
    setEditTipo(boat.tipo_embarcacao);
    setEditMinPax(String(boat.capacidade_min_passageiros || 1));
    setEditMaxPax(String(boat.capacidade_max_passageiros || 12));
    setEditTie(boat.inscricao_capitania || "");
    setEditHab(boat.categoria_habilitacao || "Arrais Amador");
    setEditPonto(boat.ponto_embarque_principal || UBATUBA_BOARDING_POINTS[0].nome);
    setEditAceitaPasseio(Boolean(boat.aceita_passeio));
    setEditAceitaTaxi(Boolean(boat.aceita_taxi_boat));
    setEditAceitaEncomenda(Boolean(boat.aceita_encomenda));
    setEditTarifaTaxi(
      boat.tarifa_base_taxi_boat ? Number(boat.tarifa_base_taxi_boat).toFixed(2).replace(".", ",") : "",
    );
    setEditTarifaEncomenda(
      boat.tarifa_base_encomenda ? Number(boat.tarifa_base_encomenda).toFixed(2).replace(".", ",") : "",
    );
  };

  const handleSaveEdit = async () => {
    if (!editBoat) return;
    const minP = Math.max(1, Number.parseInt(editMinPax || "1", 10) || 1);
    const maxP = Math.max(minP, Number.parseInt(editMaxPax || String(minP), 10) || minP);
    const taxiVal = parseBrlNumberInput(editTarifaTaxi);
    const encVal = parseBrlNumberInput(editTarifaEncomenda);

    setSavingEdit(true);
    try {
      const { error } = await supabase
        .from("barco_embarcacoes")
        .update({
          nome_embarcacao: editNome.trim(),
          tipo_embarcacao: editTipo,
          capacidade_min_passageiros: minP,
          capacidade_max_passageiros: maxP,
          inscricao_capitania: editTie.trim() || null,
          categoria_habilitacao: editHab.trim() || null,
          ponto_embarque_principal: editPonto.trim() || null,
          aceita_passeio: editAceitaPasseio,
          aceita_taxi_boat: editAceitaTaxi,
          aceita_encomenda: editAceitaEncomenda,
          tarifa_base_taxi_boat:
            editAceitaTaxi && Number.isFinite(taxiVal) && taxiVal > 0 ? Number(taxiVal.toFixed(2)) : null,
          tarifa_base_encomenda:
            editAceitaEncomenda && Number.isFinite(encVal) && encVal > 0 ? Number(encVal.toFixed(2)) : null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", editBoat.id);
      if (error) throw error;
      toast.success("Embarcação atualizada com sucesso.");
      setEditBoat(null);
      await loadBoats();
    } catch (err: any) {
      toast.error(err?.message || "Erro ao salvar alterações da embarcação.");
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <div
      data-testid="admin-barcos-embarcacoes-page"
      className="min-h-full bg-[#09090B] text-white font-sans p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto"
    >
      {/* Header */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[#09090B] border border-[#00E676]/35 flex items-center justify-center text-[#00E676] shrink-0">
            <Ship size={24} />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-sans text-xl font-bold text-white m-0">
                Barcos — Embarcações / Frota
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#00E676]/15 text-[#00E676] border border-[#00E676]/35">
                {boats.length} embarcação(ões)
              </span>
            </div>
            <p className="text-xs text-zinc-400 mt-1 m-0">
              Gestão operacional de frota, lotação (mín–máx passageiros), modalidades ativas e tarifas.
            </p>
            <button
              type="button"
              data-testid="admin-barcos-open-kyc-link"
              onClick={() => navigate("/admin/kyc-pendentes?vertical=barcos")}
              className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-sans font-semibold text-emerald-300 hover:text-[#00E676] underline bg-transparent border-0 p-0 cursor-pointer"
            >
              <FileCheck2 size={13} />
              <span>Conferir documentos em Operações &amp; Cadastro &gt; KYC</span>
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadBoats()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#09090B] hover:bg-zinc-900 border border-zinc-800 text-xs font-bold text-zinc-200 cursor-pointer self-start md:self-auto"
        >
          <RefreshCw
            size={14}
            className={loading ? "animate-spin text-[#00E676]" : "text-[#00E676]"}
          />
          <span>Atualizar</span>
        </button>
      </div>

      {/* Filtros ON/OFF */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: "pending", label: "KYC Pendentes" },
              { key: "approved", label: "Aprovadas" },
              { key: "rejected", label: "Reprovadas" },
            ] as const
          ).map((st) => {
            const active = kycFilters.includes(st.key);
            return (
              <button
                key={st.key}
                type="button"
                aria-pressed={active}
                data-testid={`admin-barcos-kyc-chip-${st.key}`}
                onClick={() =>
                  setKycFilters((prev) =>
                    prev.includes(st.key) ? prev.filter((k) => k !== st.key) : [...prev, st.key],
                  )
                }
                className={`px-3 py-1.5 rounded-full text-xs border cursor-pointer transition inline-flex items-center gap-1 ${
                  active
                    ? "bg-amber-400 text-zinc-950 font-extrabold border-amber-300"
                    : "bg-zinc-900 text-zinc-300 border-zinc-800 font-semibold"
                }`}
              >
                {active && <Check size={11} className="stroke-[3]" />}
                <span>{st.label}</span>
              </button>
            );
          })}

          <span className="text-zinc-700 px-1">|</span>

          {(
            [
              { key: "passeio", label: "Passeio" },
              { key: "taxi_boat", label: "Táxi Boat" },
              { key: "encomenda", label: "Encomenda" },
            ] as const
          ).map((m) => {
            const active = modFilters.includes(m.key);
            return (
              <button
                key={m.key}
                type="button"
                aria-pressed={active}
                data-testid={`admin-barcos-mod-chip-${m.key}`}
                onClick={() =>
                  setModFilters((prev) =>
                    prev.includes(m.key) ? prev.filter((k) => k !== m.key) : [...prev, m.key],
                  )
                }
                className={`px-3 py-1.5 rounded-full text-xs border cursor-pointer transition ${
                  active
                    ? "bg-sky-400 text-zinc-950 font-extrabold border-sky-300"
                    : "bg-zinc-900 text-sky-200 border-sky-500/30 font-semibold"
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>

        {/* Chips de Tipo de Embarcação */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {BOAT_TYPES.map((bt) => {
            const active = typeFilters.includes(bt.key);
            return (
              <button
                key={bt.key}
                type="button"
                aria-pressed={active}
                data-testid={`admin-barcos-type-chip-${bt.key}`}
                onClick={() =>
                  setTypeFilters((prev) =>
                    prev.includes(bt.key) ? prev.filter((k) => k !== bt.key) : [...prev, bt.key],
                  )
                }
                className={`px-3 py-1.5 rounded-full text-xs whitespace-nowrap shrink-0 border cursor-pointer transition inline-flex items-center gap-1 ${
                  active
                    ? "bg-emerald-400 text-zinc-950 font-extrabold border-emerald-300"
                    : "bg-zinc-900 text-zinc-300 border-zinc-800 hover:border-zinc-600 font-semibold"
                }`}
              >
                <span>{bt.emoji}</span>
                <span>{bt.label}</span>
              </button>
            );
          })}
        </div>

        <div className="relative">
          <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
          <input
            data-testid="admin-barcos-search-input"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar embarcação, comandante, TIE/TIEM ou ponto de embarque..."
            className="w-full h-10 pl-10 pr-4 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none"
          />
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl px-4 py-3 bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-10 flex items-center justify-center gap-2 text-xs text-zinc-400">
          <Loader2 size={16} className="animate-spin text-[#00E676]" />
          <span>Carregando embarcações...</span>
        </div>
      ) : filteredBoats.length === 0 ? (
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-10 text-center text-xs text-zinc-500">
          Nenhuma embarcação encontrada para os filtros selecionados.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredBoats.map((boat) => (
            <div
              key={boat.id}
              data-testid={`admin-barco-card-${boat.id}`}
              className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="px-2 py-0.5 rounded-md bg-zinc-900 border border-zinc-700 text-[10px] font-bold text-zinc-200">
                      {getBoatTypeEmoji(boat.tipo_embarcacao)}{" "}
                      {getBoatTypeLabel(boat.tipo_embarcacao)}
                    </span>
                    <span
                      data-testid={`admin-barco-kyc-badge-${boat.id}`}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold border ${
                        boat.kyc_status === "approved"
                          ? "bg-[#00E676]/15 border-[#00E676]/35 text-[#00E676]"
                          : boat.kyc_status === "rejected"
                            ? "bg-rose-500/15 border-rose-500/35 text-rose-300"
                            : "bg-amber-400/15 border-amber-400/40 text-amber-300"
                      }`}
                    >
                      {getBarcoKycStatusLabel(boat.kyc_status)}
                    </span>
                    {boat.is_online && (
                      <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-400/40 text-[10px] font-bold text-emerald-300">
                        ● Online
                      </span>
                    )}
                  </div>
                  <h2 className="font-sans text-base font-extrabold text-white m-0 mt-1.5 truncate">
                    {boat.nome_embarcacao}
                  </h2>
                  <p className="text-xs text-zinc-400 m-0">
                    Comandante: <strong className="text-zinc-200">{boat.captain_name}</strong>
                  </p>
                </div>

                <div className="text-right text-[11px] font-mono text-zinc-300 shrink-0">
                  <div className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#09090B] border border-zinc-800">
                    <Users size={11} className="text-[#00E676]" />
                    <span>
                      {boat.capacidade_min_passageiros}–{boat.capacidade_max_passageiros} pax
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px] rounded-xl bg-[#09090B] border border-zinc-800 p-3">
                <div>
                  <span className="text-zinc-500 block">Inscrição Capitania (TIE/TIEM)</span>
                  <strong className="font-mono text-white">
                    {boat.inscricao_capitania || "Não informada"}
                  </strong>
                </div>
                <div>
                  <span className="text-zinc-500 block">Habilitação</span>
                  <strong className="text-white">
                    {boat.categoria_habilitacao || "Não informada"}
                  </strong>
                </div>
                <div className="col-span-2 flex items-center gap-1.5 text-zinc-300 pt-1 border-t border-zinc-800/80">
                  <MapPin size={12} className="text-[#00E676] shrink-0" />
                  <span>Base: {boat.ponto_embarque_principal || "Ubatuba"}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                {boat.aceita_passeio && (
                  <span className="px-2 py-0.5 rounded bg-[#00E676]/15 text-[#00E676] font-bold">
                    Passeios
                  </span>
                )}
                {boat.aceita_taxi_boat && (
                  <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 font-bold">
                    Táxi Boat {boat.tarifa_base_taxi_boat ? `(${formatBarcoBrl(boat.tarifa_base_taxi_boat)})` : ""}
                  </span>
                )}
                {boat.aceita_encomenda && (
                  <span className="px-2 py-0.5 rounded bg-amber-400/15 text-amber-300 font-bold">
                    Encomendas {boat.tarifa_base_encomenda ? `(${formatBarcoBrl(boat.tarifa_base_encomenda)})` : ""}
                  </span>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-800">
                <button
                  type="button"
                  data-testid={`admin-barco-kyc-btn-${boat.id}`}
                  onClick={() => {
                    setKycModalBoat(boat);
                    setKycReason(boat.kyc_observacoes || "");
                  }}
                  className="px-3 py-1.5 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/45 text-amber-200 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <FileCheck2 size={13} />
                  <span>Conferir KYC</span>
                </button>

                <button
                  type="button"
                  data-testid={`admin-barco-edit-btn-${boat.id}`}
                  onClick={() => openEditModal(boat)}
                  className="px-3 py-1.5 rounded-xl bg-[#09090B] hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Edit3 size={13} />
                  <span>Editar</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal Conferência KYC Náutico */}
      {kycModalBoat && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="admin-barco-kyc-modal"
          className="fixed inset-0 z-[2200] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden rounded-3xl bg-[#121215] border border-zinc-800 shadow-2xl">
            <div className="shrink-0 px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Anchor size={18} className="text-amber-300" />
                <h3 className="font-sans text-base font-extrabold text-white m-0">
                  KYC Náutico — {kycModalBoat.nome_embarcacao}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setKycModalBoat(null)}
                className="w-8 h-8 rounded-xl bg-[#09090B] border border-zinc-800 text-zinc-300 flex items-center justify-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3 text-xs">
              <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-1.5">
                <p className="m-0 text-zinc-300">
                  <strong className="text-white">Tipo:</strong>{" "}
                  {getBoatTypeLabel(kycModalBoat.tipo_embarcacao)}
                </p>
                <p className="m-0 text-zinc-300">
                  <strong className="text-white">Lotação:</strong>{" "}
                  {kycModalBoat.capacidade_min_passageiros} a {kycModalBoat.capacidade_max_passageiros}{" "}
                  passageiros
                </p>
                <p className="m-0 text-zinc-300">
                  <strong className="text-white">Inscrição Capitania (TIE/TIEM):</strong>{" "}
                  <span className="font-mono">{kycModalBoat.inscricao_capitania || "—"}</span>
                </p>
                <p className="m-0 text-zinc-300">
                  <strong className="text-white">Habilitação:</strong>{" "}
                  {kycModalBoat.categoria_habilitacao || "—"}
                </p>
                <p className="m-0 text-zinc-300">
                  <strong className="text-white">Documento Embarcação:</strong>{" "}
                  {kycModalBoat.documento_embarcacao_url ? (
                    <a
                      href={kycModalBoat.documento_embarcacao_url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[#00E676] underline"
                    >
                      Abrir anexo
                    </a>
                  ) : (
                    "Pendente de envio"
                  )}
                </p>
                <p className="m-0 text-zinc-300">
                  <strong className="text-white">Documento Habilitação:</strong>{" "}
                  {kycModalBoat.documento_habilitacao_url ? (
                    <a
                      href={kycModalBoat.documento_habilitacao_url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[#00E676] underline"
                    >
                      Abrir anexo
                    </a>
                  ) : (
                    "Pendente de envio"
                  )}
                </p>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-bold text-zinc-300">
                  Observações / Motivo (obrigatório ao reprovar)
                </span>
                <textarea
                  data-testid="admin-barco-kyc-reason-input"
                  rows={3}
                  value={kycReason}
                  onChange={(e) => setKycReason(e.target.value)}
                  placeholder="Ex.: TIE vencida, enviar foto legível da habilitação..."
                  className="w-full p-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none resize-none"
                />
              </label>
            </div>

            <div className="shrink-0 px-5 py-3.5 border-t border-zinc-800 bg-[#09090B]/90 flex items-center justify-end gap-2">
              <button
                type="button"
                data-testid="admin-barco-kyc-reject-btn"
                disabled={savingKyc}
                onClick={() => void handleKycDecision("rejected")}
                className="px-4 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <XCircle size={14} />
                <span>Reprovar</span>
              </button>
              <button
                type="button"
                data-testid="admin-barco-kyc-approve-btn"
                disabled={savingKyc}
                onClick={() => void handleKycDecision("approved")}
                className="px-4 py-2 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 size={14} />
                <span>Aprovar Embarcação</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Editar Embarcação + Tarifas Bruto ↔ Líquido */}
      {editBoat && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="admin-barco-edit-modal"
          className="fixed inset-0 z-[2200] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-xl max-h-[90dvh] flex flex-col overflow-hidden rounded-3xl bg-[#121215] border border-zinc-800 shadow-2xl">
            <div className="shrink-0 px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
              <h3 className="font-sans text-base font-extrabold text-white m-0">
                Editar Embarcação
              </h3>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setEditBoat(null)}
                className="w-8 h-8 rounded-xl bg-[#09090B] border border-zinc-800 text-zinc-300 flex items-center justify-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-xs font-bold text-white">Nome da Embarcação *</span>
                  <input
                    type="text"
                    value={editNome}
                    onChange={(e) => setEditNome(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-sm text-white outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Tipo de Embarcação</span>
                  <select
                    value={editTipo}
                    onChange={(e) => setEditTipo(e.target.value as BarcoTipoKey)}
                    className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                  >
                    {BOAT_TYPES.map((bt) => (
                      <option key={bt.key} value={bt.key}>
                        {bt.emoji} {bt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Ponto de Embarque</span>
                  <select
                    value={editPonto}
                    onChange={(e) => setEditPonto(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                  >
                    {UBATUBA_BOARDING_POINTS.map((p) => (
                      <option key={p.id} value={p.nome}>
                        {p.nome} ({p.regiao})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Mín. Passageiros</span>
                  <input
                    type="number"
                    min={1}
                    value={editMinPax}
                    onChange={(e) => setEditMinPax(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-xs font-mono text-white outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Máx. Passageiros</span>
                  <input
                    type="number"
                    min={1}
                    value={editMaxPax}
                    onChange={(e) => setEditMaxPax(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-xs font-mono text-white outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Inscrição Capitania (TIE)</span>
                  <input
                    type="text"
                    value={editTie}
                    onChange={(e) => setEditTie(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-xs font-mono text-white outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Habilitação</span>
                  <select
                    value={editHab}
                    onChange={(e) => setEditHab(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                  >
                    {HABILITACAO_OPTIONS.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-3">
                <p className="text-xs font-extrabold text-white m-0">Modalidades &amp; Tarifas Base</p>
                <div className="flex flex-wrap gap-3 text-xs">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editAceitaPasseio}
                      onChange={(e) => setEditAceitaPasseio(e.target.checked)}
                      className="accent-[#00E676]"
                    />
                    <span>Passeios</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editAceitaTaxi}
                      onChange={(e) => setEditAceitaTaxi(e.target.checked)}
                      className="accent-sky-400"
                    />
                    <span>Táxi Boat</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editAceitaEncomenda}
                      onChange={(e) => setEditAceitaEncomenda(e.target.checked)}
                      className="accent-amber-400"
                    />
                    <span>Encomendas</span>
                  </label>
                </div>

                {editAceitaTaxi && (
                  <SplitBrutoLiquidoInputs
                    grossLabel="Tarifa Base Táxi Boat Bruto (Cliente)"
                    netLabel="Líquido (Comandante)"
                    grossValue={editTarifaTaxi}
                    onGrossChange={setEditTarifaTaxi}
                    grossInputTestId="admin-barco-tarifa-taxi-bruto"
                    netInputTestId="admin-barco-tarifa-taxi-liquido"
                  />
                )}

                {editAceitaEncomenda && (
                  <SplitBrutoLiquidoInputs
                    accent="amber"
                    grossLabel="Tarifa Base Encomenda Bruto (Cliente)"
                    netLabel="Líquido (Comandante)"
                    grossValue={editTarifaEncomenda}
                    onGrossChange={setEditTarifaEncomenda}
                    grossInputTestId="admin-barco-tarifa-encomenda-bruto"
                    netInputTestId="admin-barco-tarifa-encomenda-liquido"
                    hideLegend={editAceitaTaxi}
                  />
                )}
              </div>
            </div>

            <div className="shrink-0 px-5 py-3.5 border-t border-zinc-800 bg-[#09090B]/90 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditBoat(null)}
                className="px-4 py-2 rounded-xl bg-[#121215] border border-zinc-700 text-xs font-bold text-zinc-300 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="admin-barco-edit-save-btn"
                disabled={savingEdit}
                onClick={() => void handleSaveEdit()}
                className="px-5 py-2 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {savingEdit ? "Salvando..." : "Salvar Alterações"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
