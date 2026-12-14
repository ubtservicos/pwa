import { useCallback, useEffect, useMemo, useState } from "react";
import { useProviderNewOrderAlert } from "@/lib/providerOrderAlert";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Bike,
  BookOpen,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  MessageSquare,
  Package,
  Power,
  RefreshCw,
  Snowflake,
  Store,
  Thermometer,
  Truck,
  Wine,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useAccessContext } from "@/hooks/useAccessContext";
import { isEntregadorOnlyAccount } from "@/lib/accessControl";
import { formatBrl } from "@/lib/adegasCatalog";
import { resolveOperationalProviderScope } from "@/lib/establishmentProviderScope";
import { EntregadorMultiStorePanel } from "@/components/entregador/EntregadorMultiStorePanel";

interface AdegaProfileState {
  nome_fantasia: string;
  rua: string;
  numero: string;
  bairro: string;
  cidade: string;
  latitude: number | null;
  longitude: number | null;
  online: boolean;
  aceita_entrega: boolean;
  aceita_retirada: boolean;
  taxa_entrega: number;
  aviso_frete_ativo: boolean;
}

interface AdegaOrderItemSnapshot {
  id: string;
  nome_snapshot: string;
  quantidade: number;
  temperatura?: "gelada" | "natural" | null;
}

interface AdegaOrderRow {
  id: string;
  modalidade: "entrega" | "retirada";
  endereco_entrega: string | null;
  observacoes?: string | null;
  delivery_lat: number | null;
  delivery_lng: number | null;
  subtotal: number;
  taxa_entrega: number;
  total: number;
  status: string;
  payment_status: string;
  created_at: string;
  adega_pedido_itens?: AdegaOrderItemSnapshot[];
}

export interface PrestadorAdegaOnlinePageProps {
  forceEntregadorMode?: boolean;
}

export default function PrestadorAdegaOnlinePage({
  forceEntregadorMode,
}: PrestadorAdegaOnlinePageProps = {}) {
  const { context: accessCtx } = useAccessContext();
  const isPfEntregador =
    Boolean(forceEntregadorMode) ||
    isEntregadorOnlyAccount(accessCtx) ||
    Boolean(
      accessCtx?.user_id &&
        !accessCtx.is_cnpj &&
        accessCtx.global_role === "usuario" &&
        !(accessCtx.establishment_memberships || []).some((m) => m.role !== "prestador"),
    );

  if (isPfEntregador) {
    return <EntregadorMultiStorePanel categoria="adegas" />;
  }

  return <PrestadorAdegaStoreOnlineInner />;
}

function PrestadorAdegaStoreOnlineInner() {
  const navigate = useNavigate();
  const user = useCurrentUser();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [profile, setProfile] = useState<AdegaProfileState>({
    nome_fantasia: "Minha Adega",
    rua: "",
    numero: "",
    bairro: "",
    cidade: "Ubatuba",
    latitude: null,
    longitude: null,
    online: false,
    aceita_entrega: true,
    aceita_retirada: true,
    taxa_entrega: 0,
    aviso_frete_ativo: true,
  });
  const [taxaInput, setTaxaInput] = useState("0,00");
  const [orders, setOrders] = useState<AdegaOrderRow[]>([]);
  const [effectiveProviderUid, setEffectiveProviderUid] = useState<string | null>(null);

  const paidAdegaOrderIds = useMemo(
    () =>
      orders
        .filter((o) => String(o.payment_status || "").toLowerCase() === "paid")
        .map((o) => `adega:${o.id}`),
    [orders],
  );
  useProviderNewOrderAlert(paidAdegaOrderIds, !loading, "Novo pedido de Adega");

  const loadData = useCallback(async () => {
    if (!user?.uid) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const scope = await resolveOperationalProviderScope(user.uid, "adegas");
      const targetUid = scope.providerUid || user.uid;
      setEffectiveProviderUid(targetUid);

      const [profRes, ordersRes] = await Promise.all([
        supabase
          .from("prestador_adega")
          .select(
            "nome_fantasia, rua, numero, bairro, cidade, latitude, longitude, online, aceita_entrega, aceita_retirada, taxa_entrega, aviso_frete_ativo",
          )
          .eq("user_id", targetUid)
          .maybeSingle(),
        supabase
          .from("adega_pedidos")
          .select(
            "id, modalidade, endereco_entrega, observacoes, delivery_lat, delivery_lng, subtotal, taxa_entrega, total, status, payment_status, created_at, adega_pedido_itens(id, nome_snapshot, quantidade, temperatura)",
          )
          .eq("prestador_id", targetUid)
          .in("status", ["pending", "confirmed", "preparing", "out_for_delivery", "ready_for_pickup"])
          .order("created_at", { ascending: false }),
      ]);

      if (profRes.data) {
        const d = profRes.data as any;
        const resolved: AdegaProfileState = {
          nome_fantasia: d.nome_fantasia || scope.establishmentName || user.name || "Minha Adega",
          rua: d.rua || "",
          numero: d.numero || "",
          bairro: d.bairro || "",
          cidade: d.cidade || "Ubatuba",
          latitude: d.latitude ?? null,
          longitude: d.longitude ?? null,
          online: Boolean(d.online),
          aceita_entrega: d.aceita_entrega !== false,
          aceita_retirada: d.aceita_retirada !== false,
          taxa_entrega: Number(d.taxa_entrega || 0),
          aviso_frete_ativo: d.aviso_frete_ativo !== false,
        };
        setProfile(resolved);
        setTaxaInput(resolved.taxa_entrega.toFixed(2).replace(".", ","));
      }

      if (Array.isArray(ordersRes.data)) {
        setOrders(ordersRes.data as AdegaOrderRow[]);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao carregar painel da Adega.");
    } finally {
      setLoading(false);
    }
  }, [user?.uid, user?.name]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const persistSettings = async (patch: Partial<AdegaProfileState>) => {
    if (!user?.uid) return;
    const next: AdegaProfileState = { ...profile, ...patch };
    if (!next.aceita_entrega && !next.aceita_retirada) {
      setErrorMsg("Mantenha pelo menos uma modalidade ativa (Entrega ou Retirada no balcão).");
      return;
    }

    setErrorMsg(null);
    setFeedback(null);
    setSaving(true);
    setProfile(next);

    try {
      const { error } = await supabase
        .from("prestador_adega")
        .update({
          online: next.online,
          aceita_entrega: next.aceita_entrega,
          aceita_retirada: next.aceita_retirada,
          taxa_entrega: Number(next.taxa_entrega || 0),
          aviso_frete_ativo: true,
          updated_at: new Date().toISOString(),
        })
        .eq("user_id", effectiveProviderUid || user.uid);
      if (error) throw error;
      setFeedback("Configurações salvas ✓");
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao salvar configurações da Adega.");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTaxa = () => {
    const parsed = Number(taxaInput.replace(",", ".").trim());
    if (!Number.isFinite(parsed) || parsed < 0) {
      setErrorMsg("Informe um valor de frete válido (R$ 0,00 ou maior).");
      return;
    }
    void persistSettings({ taxa_entrega: Number(parsed.toFixed(2)) });
  };

  const handleCallMototaxiEntrega = (order?: AdegaOrderRow) => {
    const pickupAddress = [profile.rua, profile.numero, profile.bairro, profile.cidade]
      .filter(Boolean)
      .join(", ");

    navigate("/app/mototaxi?modo=entrega", {
      state: {
        modo: "entrega",
        source: "adega",
        adegaPedidoId: order?.id ?? null,
        pickupAddress: pickupAddress || profile.nome_fantasia,
        pickupLat: profile.latitude,
        pickupLng: profile.longitude,
        dropoffAddress: order?.endereco_entrega || "",
        dropoffLat: order?.delivery_lat ?? null,
        dropoffLng: order?.delivery_lng ?? null,
      },
    });
  };

  const isDeliveryActive = profile.aceita_entrega;

  return (
    <div
      data-testid="prestador-adega-online-page"
      className="min-h-dvh overflow-y-auto bg-[#09090B] text-white font-sans px-5 pt-5 pb-32 pb-[calc(8rem+env(safe-area-inset-bottom))]"
    >
      <div className="max-w-xl mx-auto space-y-5">
        {/* Header */}
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Voltar"
              onClick={() => navigate("/app/prestador/home")}
              className="w-10 h-10 rounded-full bg-[#121215] border border-zinc-800 flex items-center justify-center text-white cursor-pointer shrink-0"
            >
              <ArrowLeft size={18} />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Wine size={15} className="text-[#00E676] shrink-0" />
                <h1 className="font-sans text-lg font-bold text-white m-0 truncate">
                  {profile.nome_fantasia}
                </h1>
              </div>
              <p className="text-xs text-zinc-400 m-0">Painel Operacional da Adega</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadData()}
            aria-label="Atualizar"
            className="w-10 h-10 rounded-full bg-[#121215] border border-zinc-800 flex items-center justify-center text-zinc-300 cursor-pointer shrink-0"
          >
            <RefreshCw size={16} className={loading ? "animate-spin text-[#00E676]" : ""} />
          </button>
        </header>

        {errorMsg && (
          <div className="rounded-xl px-4 py-3 bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}
        {feedback && (
          <div className="rounded-xl px-4 py-2.5 bg-[#00E676]/10 border border-[#00E676]/35 text-xs text-[#00E676] font-semibold">
            {feedback}
          </div>
        )}

        {/* Card Status Online / Offline */}
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 flex items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400 block">
              Status da Adega
            </span>
            <p className="text-base font-bold m-0 text-white">
              {profile.online ? "Aberta e recebendo pedidos" : "Fechada (Offline)"}
            </p>
          </div>
          <button
            type="button"
            data-testid="adega-online-toggle"
            disabled={saving}
            onClick={() => void persistSettings({ online: !profile.online })}
            className={`px-4 py-2.5 rounded-xl font-extrabold text-xs inline-flex items-center gap-2 border-0 cursor-pointer transition-colors ${
              profile.online
                ? "bg-[#00E676] text-[#09090B]"
                : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
            }`}
          >
            <Power size={15} />
            <span>{profile.online ? "ONLINE" : "OFFLINE"}</span>
          </button>
        </div>

        {/* Toggle Rápido de Operação: Fazendo Entregas vs Somente Retirada no Local */}
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4">
          <h2 className="font-sans text-sm font-bold text-white m-0">
            Operação de Entrega &amp; Retirada
          </h2>

          <div
            data-testid="adega-quick-mode-switch"
            className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#09090B] border border-zinc-800"
          >
            <button
              type="button"
              data-testid="adega-mode-entregas"
              disabled={saving}
              onClick={() => void persistSettings({ aceita_entrega: true })}
              className={`py-2.5 px-3 rounded-lg text-xs font-bold border-0 flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                isDeliveryActive
                  ? "bg-[#00E676] text-[#09090B]"
                  : "bg-transparent text-zinc-400 hover:text-white"
              }`}
            >
              <Truck size={14} />
              <span>Fazendo Entregas</span>
            </button>
            <button
              type="button"
              data-testid="adega-mode-somente-retirada"
              disabled={saving}
              onClick={() =>
                void persistSettings({ aceita_entrega: false, aceita_retirada: true })
              }
              className={`py-2.5 px-3 rounded-lg text-xs font-bold border-0 flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                !isDeliveryActive
                  ? "bg-amber-400 text-[#09090B]"
                  : "bg-transparent text-zinc-400 hover:text-white"
              }`}
            >
              <Store size={14} />
              <span>Somente Retirada no Local</span>
            </button>
          </div>

          {/* Checkboxes fáceis de modalidade */}
          <div className="space-y-3 pt-1">
            <label className="flex items-start gap-3 rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 cursor-pointer">
              <input
                data-testid="adega-check-entrega"
                type="checkbox"
                checked={profile.aceita_entrega}
                onChange={(e) => void persistSettings({ aceita_entrega: e.target.checked })}
                className="accent-[#00E676] w-4 h-4 mt-0.5"
              />
              <div className="flex-1">
                <span className="text-xs font-bold text-white block">Entrega</span>
                <span className="text-[11px] text-zinc-400">
                  Realizar entregas nos bairros configurados ou via mototaxista UBT.
                </span>
              </div>
            </label>

            {profile.aceita_entrega && (
              <div
                data-testid="adega-frete-box"
                className="rounded-xl bg-[#09090B] border border-[#00E676]/30 p-3.5 space-y-2.5"
              >
                <div className="flex items-end gap-2">
                  <label className="flex-1 space-y-1">
                    <span className="text-xs font-bold text-zinc-300">Valor do Frete (R$)</span>
                    <input
                      data-testid="adega-taxa-entrega-input"
                      type="text"
                      inputMode="decimal"
                      value={taxaInput}
                      onChange={(e) => setTaxaInput(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-[#121215] border border-zinc-700 focus:border-[#00E676] text-sm font-mono text-white outline-none"
                    />
                  </label>
                  <button
                    type="button"
                    data-testid="adega-save-taxa-btn"
                    disabled={saving}
                    onClick={handleSaveTaxa}
                    className="px-4 py-2 rounded-lg bg-[#00E676] text-[#09090B] border-0 text-xs font-extrabold cursor-pointer"
                  >
                    Salvar
                  </button>
                </div>
                <p
                  data-testid="adega-aviso-frete-note"
                  className="text-[11px] text-amber-300 m-0 leading-relaxed"
                >
                  Aviso ativo: o cliente será avisado sobre o acréscimo de frete ({formatBrl(profile.taxa_entrega)}) antes de confirmar o pedido.
                </p>
              </div>
            )}

            <label className="flex items-start gap-3 rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 cursor-pointer">
              <input
                data-testid="adega-check-retirada"
                type="checkbox"
                checked={profile.aceita_retirada}
                onChange={(e) => void persistSettings({ aceita_retirada: e.target.checked })}
                className="accent-[#00E676] w-4 h-4 mt-0.5"
              />
              <div className="flex-1">
                <span className="text-xs font-bold text-white block">Retirada no balcão</span>
                <span className="text-[11px] text-zinc-400">
                  O cliente retira o pedido diretamente no endereço da sua adega.
                </span>
              </div>
            </label>
          </div>
        </div>

        {/* Ações Rápidas: Meu Cardápio + Chamar Mototaxista UBT para Entrega */}
        <div className="grid grid-cols-1 gap-3">
          <button
            type="button"
            data-testid="adega-goto-cardapio-btn"
            onClick={() => navigate("/app/prestador/adegas/cardapio")}
            className="w-full py-3.5 px-4 rounded-2xl bg-[#121215] hover:bg-[#18181B] border border-zinc-800 hover:border-[#00E676]/45 text-white text-sm font-bold flex items-center justify-between cursor-pointer transition-colors"
          >
            <span className="inline-flex items-center gap-2.5">
              <BookOpen size={18} className="text-[#00E676]" />
              <span>Meu Cardápio &amp; Preços</span>
            </span>
            <span className="text-xs font-mono text-[#00E676]">Gerenciar →</span>
          </button>

          <button
            type="button"
            data-testid="adega-call-mototaxi-btn"
            onClick={() => handleCallMototaxiEntrega()}
            className="w-full py-4 px-4 rounded-2xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <Bike size={18} />
            <span>Chamar Mototaxista UBT para Entrega</span>
          </button>
        </div>

        {/* Pedidos Ativos */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-sans text-sm font-bold text-white m-0">
              Pedidos Ativos ({orders.length})
            </h2>
          </div>

          {loading ? (
            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 flex items-center justify-center gap-2 text-xs text-zinc-400">
              <Loader2 size={15} className="animate-spin text-[#00E676]" />
              <span>Verificando pedidos...</span>
            </div>
          ) : orders.length === 0 ? (
            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 text-center space-y-1.5">
              <Package size={24} className="mx-auto text-zinc-600" />
              <p className="text-xs text-zinc-400 m-0">
                Nenhum pedido em andamento no momento.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {orders.map((order) => {
                const isOrderPaid = String(order.payment_status || "").trim().toLowerCase() === "paid";
                return (
                  <div
                    key={order.id}
                    data-testid={`adega-order-card-${order.id}`}
                    className={`rounded-2xl bg-[#121215] border p-4 space-y-3 ${
                      isOrderPaid ? "border-zinc-800" : "border-amber-500/45"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="px-2.5 py-0.5 rounded-full bg-[#00E676]/15 border border-[#00E676]/30 text-[10px] font-mono font-bold uppercase text-[#00E676]">
                          {order.modalidade === "entrega" ? "Entrega" : "Retirada"}
                        </span>
                        {isOrderPaid ? (
                          <span
                            data-testid={`adega-order-paid-badge-${order.id}`}
                            className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/45 text-[10px] font-extrabold text-emerald-300 inline-flex items-center gap-1"
                          >
                            <CheckCircle2 size={11} /> ✓ PAGO
                          </span>
                        ) : (
                          <span
                            data-testid={`adega-order-unpaid-badge-${order.id}`}
                            className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/45 text-[10px] font-extrabold text-amber-300 inline-flex items-center gap-1"
                          >
                            <Clock size={11} /> ⏳ AGUARDANDO PAGAMENTO
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-sm font-extrabold text-white">
                        {formatBrl(order.total)}
                      </span>
                    </div>

                    {Array.isArray(order.adega_pedido_itens) && order.adega_pedido_itens.length > 0 && (
                      <div className="space-y-1.5 rounded-xl bg-[#09090B] border border-zinc-800/80 p-2.5">
                        {order.adega_pedido_itens.map((it) => (
                          <div
                            key={it.id}
                            className="flex items-center justify-between gap-2 text-xs text-zinc-200"
                          >
                            <span className="truncate">
                              {it.quantidade}x {it.nome_snapshot}
                            </span>
                            {it.temperatura === "gelada" && (
                              <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-400/40 text-[10px] font-extrabold text-sky-300 inline-flex items-center gap-0.5 shrink-0">
                                <Snowflake size={10} /> ❄️ Gelada
                              </span>
                            )}
                            {it.temperatura === "natural" && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/40 text-[10px] font-extrabold text-amber-300 inline-flex items-center gap-0.5 shrink-0">
                                <Thermometer size={10} /> 🌡️ Natural
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {order.observacoes && (
                      <p
                        data-testid={`adega-order-obs-${order.id}`}
                        className="text-xs text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2 m-0 flex items-start gap-1.5"
                      >
                        <MessageSquare size={13} className="shrink-0 mt-0.5 text-amber-300" />
                        <span>{order.observacoes}</span>
                      </p>
                    )}

                    {order.modalidade === "entrega" && order.endereco_entrega && (
                      <p className="text-xs text-zinc-300 m-0 flex items-start gap-1.5">
                        <MapPin size={14} className="text-[#00E676] shrink-0 mt-0.5" />
                        <span>{order.endereco_entrega}</span>
                      </p>
                    )}

                    {!isOrderPaid ? (
                      <div
                        data-testid={`adega-order-unpaid-guard-${order.id}`}
                        className="rounded-xl bg-amber-500/10 border border-amber-500/35 px-3 py-2 text-[11px] font-semibold text-amber-200"
                      >
                        Aguardando confirmação de pagamento antes de separar ou despachar este pedido.
                      </div>
                    ) : (
                      order.modalidade === "entrega" && (
                        <button
                          type="button"
                          data-testid={`adega-order-call-mototaxi-${order.id}`}
                          onClick={() => handleCallMototaxiEntrega(order)}
                          className="w-full py-2.5 px-3 rounded-xl bg-[#00E676]/15 hover:bg-[#00E676]/25 border border-[#00E676]/40 text-[#00E676] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Bike size={14} />
                          <span>Chamar Mototaxista UBT para Entrega</span>
                        </button>
                      )
                    )}

                    <div className="flex items-center justify-between text-[11px] text-zinc-500">
                      <span>Status: {order.status}</span>
                      <span className="inline-flex items-center gap-1 text-zinc-400">
                        <CheckCircle2
                          size={12}
                          className={isOrderPaid ? "text-[#00E676]" : "text-amber-400"}
                        />
                        {order.payment_status}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
