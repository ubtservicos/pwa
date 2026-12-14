import { useCallback, useEffect, useMemo, useState } from "react";
import { useProviderNewOrderAlert } from "@/lib/providerOrderAlert";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  Bike,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  MapPin,
  Navigation,
  Package,
  Pizza,
  Plus,
  Power,
  RefreshCw,
  Search,
  Store,
  Wine,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { DeliveryPinConfirmModal } from "@/components/shared/DeliveryPinConfirmModal";

export interface AvailableEstablishmentRow {
  estabelecimento_id: string;
  nome_fantasia: string;
  logo_url?: string | null;
  bairro?: string | null;
  cidade?: string | null;
  estabelecimento_status?: string | null;
  aberto_para_pedidos?: boolean;
  vinculo_id?: string | null;
  vinculo_status?: "pending" | "approved" | "rejected" | "revoked" | null;
  is_online_shift: boolean;
  shift_started_at?: string | null;
}

export interface AssignedOrderItem {
  id: string;
  tipo_item?: string;
  tamanho?: string | null;
  is_meio_a_meio?: boolean;
  sabor_1_nome?: string | null;
  sabor_2_nome?: string | null;
  borda_nome?: string | null;
  nome_snapshot?: string | null;
  marca_snapshot?: string | null;
  quantidade: number;
  subtotal?: number;
}

export interface AssignedDeliveryOrderRow {
  id: string;
  categoria: "pizzas" | "adegas";
  modalidade?: string;
  requires_delivery_pin?: boolean;
  delivery_pin_attempts?: number;
  status: string;
  entregador_assignment_status: "assigned" | "in_route" | string;
  entregador_assigned_at?: string | null;
  entregador_frete_valor: number;
  endereco_entrega: string | null;
  delivery_lat?: number | null;
  delivery_lng?: number | null;
  observacoes?: string | null;
  subtotal: number;
  taxa_entrega: number;
  total: number;
  created_at: string;
  estabelecimento_nome: string;
  loja_lat?: number | null;
  loja_lng?: number | null;
  loja_endereco?: string | null;
  itens: AssignedOrderItem[];
}

export function calculateHaversineKm(
  lat1?: number | null,
  lng1?: number | null,
  lat2?: number | null,
  lng2?: number | null,
): number | null {
  if (
    typeof lat1 !== "number" ||
    typeof lng1 !== "number" ||
    typeof lat2 !== "number" ||
    typeof lng2 !== "number" ||
    !Number.isFinite(lat1) ||
    !Number.isFinite(lng1) ||
    !Number.isFinite(lat2) ||
    !Number.isFinite(lng2)
  ) {
    return null;
  }
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

export function estimateDeliveryMinutes(distanceKm: number | null): number | null {
  if (distanceKm === null || !Number.isFinite(distanceKm)) return null;
  // Velocidade urbana média ~25 km/h (~2.4 min/km) + 4 min de saída/estacionamento
  return Math.max(5, Math.round(distanceKm * 2.4 + 4));
}

export function buildGoogleMapsDirectionsUrl(order: {
  endereco_entrega?: string | null;
  delivery_lat?: number | null;
  delivery_lng?: number | null;
}): string {
  const dest =
    typeof order.delivery_lat === "number" &&
    typeof order.delivery_lng === "number" &&
    Number.isFinite(order.delivery_lat) &&
    Number.isFinite(order.delivery_lng)
      ? `${order.delivery_lat},${order.delivery_lng}`
      : order.endereco_entrega || "Ubatuba, SP";
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}`;
}

function formatBRL(value: number): string {
  return Number(value || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

export interface EntregadorMultiStorePanelProps {
  categoria: "pizzas" | "adegas";
}

export function EntregadorMultiStorePanel({ categoria }: EntregadorMultiStorePanelProps) {
  const navigate = useNavigate();
  const isPizza = categoria === "pizzas";
  const singularLabel = isPizza ? "Pizzaria" : "Adega";
  const pluralLabel = isPizza ? "Pizzarias" : "Adegas";

  const [loading, setLoading] = useState(true);
  const [stores, setStores] = useState<AvailableEstablishmentRow[]>([]);
  const [assignedOrders, setAssignedOrders] = useState<AssignedDeliveryOrderRow[]>([]);

  const assignedDeliveryIds = useMemo(
    () => assignedOrders.map((o) => `entregador:${o.pedido_id}`),
    [assignedOrders],
  );
  useProviderNewOrderAlert(assignedDeliveryIds, !loading, "Nova entrega atribuída");
  const [togglingShiftId, setTogglingShiftId] = useState<string | null>(null);
  const [requestingStoreId, setRequestingStoreId] = useState<string | null>(null);
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);

  const [showLinkModal, setShowLinkModal] = useState(false);
  const [storeSearch, setStoreSearch] = useState("");
  const [cancelOrderTarget, setCancelOrderTarget] = useState<AssignedDeliveryOrderRow | null>(null);
  const [cancellingOrder, setCancellingOrder] = useState(false);
  const [pinOrderTarget, setPinOrderTarget] = useState<AssignedDeliveryOrderRow | null>(null);
  const [pinErrorMsg, setPinErrorMsg] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [storesRes, ordersRes] = await Promise.all([
        (supabase as any).rpc("entregador_list_available_establishments", {
          p_categoria: categoria,
        }),
        (supabase as any).rpc("entregador_list_my_assigned_orders", {
          p_categoria: categoria,
        }),
      ]);
      if (Array.isArray(storesRes?.data)) {
        setStores(storesRes.data as AvailableEstablishmentRow[]);
      } else {
        setStores([]);
      }
      if (Array.isArray(ordersRes?.data)) {
        setAssignedOrders(ordersRes.data as AssignedDeliveryOrderRow[]);
      } else {
        setAssignedOrders([]);
      }
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível carregar seu painel de entregador.");
    } finally {
      setLoading(false);
    }
  }, [categoria]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const approvedStores = useMemo(
    () => stores.filter((s) => s.vinculo_status === "approved"),
    [stores],
  );
  const pendingStores = useMemo(
    () => stores.filter((s) => s.vinculo_status === "pending"),
    [stores],
  );
  const linkableStores = useMemo(() => {
    const q = storeSearch.trim().toLowerCase();
    return stores.filter((s) => {
      if (s.vinculo_status === "approved") return false;
      if (!q) return true;
      return `${s.nome_fantasia} ${s.bairro || ""} ${s.cidade || ""}`.toLowerCase().includes(q);
    });
  }, [stores, storeSearch]);

  const activeOnlineStore = useMemo(
    () => approvedStores.find((s) => s.is_online_shift) || null,
    [approvedStores],
  );

  const handleToggleShift = async (store: AvailableEstablishmentRow, nextOnline: boolean) => {
    setTogglingShiftId(store.estabelecimento_id);
    try {
      const { error } = await (supabase as any).rpc("entregador_set_active_shift", {
        p_estabelecimento_id: store.estabelecimento_id,
        p_online: nextOnline,
      });
      if (error) throw error;
      setStores((prev) =>
        prev.map((s) => {
          if (s.estabelecimento_id === store.estabelecimento_id) {
            return { ...s, is_online_shift: nextOnline };
          }
          return nextOnline ? { ...s, is_online_shift: false } : s;
        }),
      );
      toast.success(
        nextOnline
          ? `Você está ONLINE agora em ${store.nome_fantasia}!`
          : `Turno encerrado em ${store.nome_fantasia}.`,
      );
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível alterar seu turno.");
    } finally {
      setTogglingShiftId(null);
    }
  };

  const handleRequestLink = async (store: AvailableEstablishmentRow) => {
    setRequestingStoreId(store.estabelecimento_id);
    try {
      const { error } = await (supabase as any).rpc("entregador_request_establishment_link", {
        p_estabelecimento_id: store.estabelecimento_id,
      });
      if (error) throw error;
      setStores((prev) =>
        prev.map((s) =>
          s.estabelecimento_id === store.estabelecimento_id
            ? { ...s, vinculo_status: "pending" }
            : s,
        ),
      );
      toast.success(`Solicitação enviada para ${store.nome_fantasia}! Aguarde aprovação da equipe.`);
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível solicitar vínculo.");
    } finally {
      setRequestingStoreId(null);
    }
  };

  const handleUpdateOrderStatus = async (
    order: AssignedDeliveryOrderRow,
    nextStatus: "in_route" | "delivered",
    deliveryPin?: string,
  ) => {
    setUpdatingOrderId(order.id);
    setPinErrorMsg(null);
    try {
      const rpcParams: Record<string, unknown> = {
        p_categoria: categoria,
        p_pedido_id: order.id,
        p_next_status: nextStatus,
      };
      if (deliveryPin !== undefined) {
        rpcParams.p_delivery_pin = deliveryPin;
      }
      const { data, error } = await (supabase as any).rpc(
        "entregador_update_assigned_order_status",
        rpcParams,
      );
      if (error) throw error;
      if (data && (data.ok === false || data.error === "invalid_delivery_pin")) {
        const msg =
          data.message || "Código PIN incorreto. Confirme os 4 dígitos com o cliente.";
        setPinErrorMsg(msg);
        toast.error(msg);
        return;
      }
      if (nextStatus === "delivered") {
        setPinOrderTarget(null);
        setPinErrorMsg(null);
        setAssignedOrders((prev) => prev.filter((o) => o.id !== order.id));
        toast.success("Entrega finalizada com sucesso!");
        // Gatilho automático não-bloqueante de NFS-e após entrega concluída (v1.39.0)
        void supabase.functions
          .invoke("nfse-order-dispatch", {
            body: { categoria, pedido_id: order.id },
          })
          .catch((nfseErr) => {
            console.warn("[EntregadorMultiStorePanel] non-blocking nfse-order-dispatch warning:", nfseErr);
          });
      } else {
        setAssignedOrders((prev) =>
          prev.map((o) =>
            o.id === order.id ? { ...o, entregador_assignment_status: "in_route" } : o,
          ),
        );
        toast.success("Status atualizado: Em rota de entrega!");
      }
    } catch (err: any) {
      const msg = err?.message || "Erro ao atualizar entrega.";
      if (pinOrderTarget) setPinErrorMsg(msg);
      toast.error(msg);
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const handleConfirmCancelOrder = async () => {
    const order = cancelOrderTarget;
    if (!order || cancellingOrder) return;
    setCancellingOrder(true);
    try {
      const { error } = await (supabase as any).rpc("cancel_order_entregador_assignment", {
        p_categoria: categoria,
        p_pedido_id: order.id,
        p_motivo: "Cancelado pelo entregador",
      });
      if (error) throw error;
      setAssignedOrders((prev) => prev.filter((o) => o.id !== order.id));
      setCancelOrderTarget(null);
      toast.success("Designação cancelada. O pedido retornou para a loja.");
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível cancelar a designação.");
    } finally {
      setCancellingOrder(false);
    }
  };

  return (
    <div
      data-testid={`entregador-multistore-panel-${categoria}`}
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
                {isPizza ? (
                  <Pizza size={15} className="text-[#00E676] shrink-0" />
                ) : (
                  <Wine size={15} className="text-[#00E676] shrink-0" />
                )}
                <h1 className="font-display text-base sm:text-lg font-extrabold text-white m-0 truncate">
                  Entregador · {pluralLabel}
                </h1>
              </div>
              <p className="text-xs text-zinc-400 m-0">
                Escolha a loja do seu turno e acompanhe suas entregas designadas
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadAll()}
            aria-label="Atualizar entregas"
            className="w-10 h-10 rounded-full bg-[#121215] border border-zinc-800 flex items-center justify-center text-zinc-300 cursor-pointer shrink-0"
          >
            <RefreshCw size={16} className={loading ? "animate-spin text-[#00E676]" : ""} />
          </button>
        </header>

        {/* Seção 1: Trabalhando agora em (Multi-Estabelecimento + Aprovação) */}
        <section
          data-testid="entregador-working-at-section"
          className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3.5"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <Store size={16} className="text-[#00E676]" />
              <h2 className="font-display text-sm font-extrabold text-white m-0">
                Trabalhando agora em
              </h2>
            </div>
            <button
              type="button"
              data-testid="entregador-link-store-btn"
              onClick={() => setShowLinkModal(true)}
              className="h-8 px-3 rounded-xl bg-[#00E676]/15 hover:bg-[#00E676]/25 border border-[#00E676]/40 text-[#00E676] text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus size={13} />
              <span>Vincular a outra {singularLabel}</span>
            </button>
          </div>

          {loading ? (
            <div className="py-6 flex items-center justify-center gap-2 text-xs text-zinc-400">
              <Loader2 size={15} className="animate-spin text-[#00E676]" />
              <span>Carregando vínculos...</span>
            </div>
          ) : approvedStores.length === 0 ? (
            <div className="rounded-xl bg-[#09090B] border border-dashed border-zinc-800 p-4 text-center space-y-2">
              <p className="text-xs text-zinc-300 m-0 font-semibold">
                Você ainda não tem vínculo aprovado com nenhuma {singularLabel.toLowerCase()}.
              </p>
              <p className="text-[11px] text-zinc-500 m-0">
                Solicite vínculo abaixo e aguarde a aprovação da equipe para ficar Online.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {approvedStores.map((st) => {
                const busy = togglingShiftId === st.estabelecimento_id;
                return (
                  <div
                    key={st.estabelecimento_id}
                    data-testid={`entregador-approved-store-${st.estabelecimento_id}`}
                    className={`rounded-xl p-3 border flex items-center justify-between gap-3 transition-colors ${
                      st.is_online_shift
                        ? "bg-[#00E676]/[0.08] border-[#00E676]/45"
                        : "bg-[#09090B] border-zinc-800"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-white m-0 truncate">
                        {st.nome_fantasia}
                      </p>
                      <p className="text-[11px] text-zinc-400 m-0">
                        {st.is_online_shift
                          ? "Online agora · pronto para receber entregas"
                          : [st.bairro, st.cidade].filter(Boolean).join(", ") || "Offline"}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={st.is_online_shift}
                      aria-label={`Ficar online em ${st.nome_fantasia}`}
                      data-testid={`entregador-shift-toggle-${st.estabelecimento_id}`}
                      disabled={busy}
                      onClick={() => void handleToggleShift(st, !st.is_online_shift)}
                      className={`h-9 px-3 rounded-xl border text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50 ${
                        st.is_online_shift
                          ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                          : "bg-zinc-900 text-zinc-300 border-zinc-700 hover:border-[#00E676]/50"
                      }`}
                    >
                      {busy ? <Loader2 size={13} className="animate-spin" /> : <Power size={13} />}
                      <span>{st.is_online_shift ? "Online" : "Ficar Online"}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {pendingStores.length > 0 && (
            <div className="space-y-1.5 pt-1 border-t border-zinc-800/80">
              <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300 m-0">
                Aguardando aprovação da equipe
              </p>
              {pendingStores.map((st) => (
                <div
                  key={st.estabelecimento_id}
                  data-testid={`entregador-pending-store-${st.estabelecimento_id}`}
                  className="rounded-xl bg-[#09090B] border border-amber-500/30 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <span className="font-semibold text-zinc-200 truncate">{st.nome_fantasia}</span>
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 text-[10px] font-bold shrink-0">
                    Aguardando aprovação da equipe
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Seção 2: Entregas Designadas para Você */}
        <section data-testid="entregador-assigned-orders-section" className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bike size={16} className="text-[#00E676]" />
              <h2 className="font-display text-sm font-extrabold text-white m-0">
                Entregas Designadas para Você
              </h2>
            </div>
            <span className="text-xs font-mono font-bold text-[#00E676]">
              {assignedOrders.length} ativa(s)
            </span>
          </div>

          {loading ? (
            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-8 flex items-center justify-center gap-2 text-xs text-zinc-400">
              <Loader2 size={16} className="animate-spin text-[#00E676]" />
              <span>Buscando entregas designadas...</span>
            </div>
          ) : assignedOrders.length === 0 ? (
            <div
              data-testid="entregador-no-assigned-orders"
              className="rounded-2xl bg-[#121215] border border-dashed border-zinc-800 p-6 text-center space-y-2"
            >
              <Package size={24} className="text-zinc-500 mx-auto" />
              <p className="text-xs text-zinc-200 m-0 leading-relaxed">
                {activeOnlineStore
                  ? `Você está online em ${activeOnlineStore.nome_fantasia}. Assim que a equipe designar uma entrega para você, ela aparecerá aqui.`
                  : `Fique online em uma ${singularLabel.toLowerCase()} aprovada acima para receber entregas designadas.`}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {assignedOrders.map((order) => {
                const busy = updatingOrderId === order.id;
                const distKm = calculateHaversineKm(
                  order.loja_lat,
                  order.loja_lng,
                  order.delivery_lat,
                  order.delivery_lng,
                );
                const etaMin = estimateDeliveryMinutes(distKm);
                const mapsUrl = buildGoogleMapsDirectionsUrl(order);

                return (
                  <article
                    key={order.id}
                    data-testid={`entregador-assigned-order-${order.id}`}
                    className="rounded-2xl bg-[#121215] border border-[#00E676]/35 p-4 space-y-3.5"
                  >
                    {/* Topo: Loja + Frete destacado em #00E676 */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-white m-0">
                          {order.estabelecimento_nome} · Pedido #{order.id.slice(0, 8).toUpperCase()}
                        </p>
                        {order.loja_endereco && (
                          <p className="text-[11px] text-zinc-400 m-0 mt-0.5 truncate">
                            Retirada: {order.loja_endereco}
                          </p>
                        )}
                      </div>
                      <div
                        data-testid={`entregador-order-frete-${order.id}`}
                        className="px-2.5 py-1 rounded-xl bg-[#00E676]/15 border border-[#00E676]/40 text-right shrink-0"
                      >
                        <span className="block text-[9px] font-bold uppercase text-[#00E676]/90">
                          Frete
                        </span>
                        <span className="font-display text-sm font-extrabold text-[#00E676]">
                          {formatBRL(order.entregador_frete_valor)}
                        </span>
                      </div>
                    </div>

                    {/* Itens completos do pedido */}
                    <div
                      data-testid={`entregador-order-items-${order.id}`}
                      className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-1.5"
                    >
                      <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                        Itens do Pedido
                      </span>
                      {Array.isArray(order.itens) && order.itens.length > 0 ? (
                        <ul className="space-y-1 m-0 p-0 list-none text-xs text-zinc-200">
                          {order.itens.map((it) => (
                            <li key={it.id} className="leading-snug">
                              <strong className="text-white">{it.quantidade}x</strong>{" "}
                              {it.tipo_item === "pizza" ? (
                                <>
                                  Pizza {it.tamanho ? `(${it.tamanho})` : ""}{" "}
                                  {it.is_meio_a_meio && it.sabor_2_nome
                                    ? `Meio ${it.sabor_1_nome} / Meio ${it.sabor_2_nome}`
                                    : it.sabor_1_nome}
                                  {it.borda_nome ? ` · Borda: ${it.borda_nome}` : ""}
                                </>
                              ) : (
                                <>
                                  {it.nome_snapshot || it.sabor_1_nome || "Item"}
                                  {it.marca_snapshot ? ` (${it.marca_snapshot})` : ""}
                                </>
                              )}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-zinc-400 m-0">Conferir comanda no balcão</p>
                      )}
                      {order.observacoes && (
                        <p className="text-[11px] text-amber-300 m-0 pt-1 border-t border-zinc-800/80">
                          Obs.: {order.observacoes}
                        </p>
                      )}
                    </div>

                    {/* Endereço + Distância/Tempo + Google Maps */}
                    <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-2">
                      <div className="flex items-start gap-2 text-xs text-zinc-200">
                        <MapPin size={14} className="text-[#00E676] shrink-0 mt-0.5" />
                        <span>{order.endereco_entrega || "Endereço não informado"}</span>
                      </div>

                      <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                        <div
                          data-testid={`entregador-order-distance-${order.id}`}
                          className="inline-flex items-center gap-2 text-[11px] font-mono text-zinc-300"
                        >
                          <Navigation size={12} className="text-[#00E676]" />
                          {distKm !== null && etaMin !== null ? (
                            <span>
                              {distKm.toFixed(1).replace(".", ",")} km · ~{etaMin} min
                            </span>
                          ) : (
                            <span>Rota disponível no Google Maps</span>
                          )}
                        </div>

                        <a
                          href={mapsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid={`entregador-order-maps-${order.id}`}
                          className="h-8 px-3 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-[#00E676]/45 text-[#00E676] text-[11px] font-bold inline-flex items-center gap-1.5 no-underline"
                        >
                          <ExternalLink size={12} />
                          <span>Abrir no Google Maps</span>
                        </a>
                      </div>
                    </div>

                    {/* Ações: Sair para Entrega -> Finalizar Entrega + Cancelar Designação */}
                    <div className="flex flex-wrap gap-2">
                      {order.entregador_assignment_status === "assigned" ? (
                        <button
                          type="button"
                          data-testid={`entregador-start-route-btn-${order.id}`}
                          disabled={busy}
                          onClick={() => void handleUpdateOrderStatus(order, "in_route")}
                          className="flex-1 h-10 px-3 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Clock size={14} />
                          <span>Sair para Entrega</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          data-testid={`entregador-finish-delivery-btn-${order.id}`}
                          disabled={busy}
                          onClick={() => {
                            const needsPin =
                              order.requires_delivery_pin !== false &&
                              String(order.modalidade || "entrega").toLowerCase() === "entrega";
                            if (needsPin) {
                              setPinErrorMsg(null);
                              setPinOrderTarget(order);
                            } else {
                              void handleUpdateOrderStatus(order, "delivered");
                            }
                          }}
                          className="flex-1 h-10 px-3 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <CheckCircle2 size={14} />
                          <span>Confirmar Entrega</span>
                        </button>
                      )}

                      <button
                        type="button"
                        data-testid={`entregador-cancel-order-btn-${order.id}`}
                        disabled={busy}
                        onClick={() => setCancelOrderTarget(order)}
                        className="h-10 px-3 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/35 text-rose-300 text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        Cancelar Designação
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Modal de confirmação de PIN de 4 dígitos na entrega */}
      <DeliveryPinConfirmModal
        isOpen={Boolean(pinOrderTarget)}
        orderLabel={
          pinOrderTarget
            ? `${pinOrderTarget.estabelecimento_nome} · Pedido #${pinOrderTarget.id.slice(0, 8).toUpperCase()}`
            : undefined
        }
        addressLabel={pinOrderTarget?.endereco_entrega || null}
        submitting={Boolean(pinOrderTarget && updatingOrderId === pinOrderTarget.id)}
        errorMessage={pinErrorMsg}
        onClose={() => {
          setPinOrderTarget(null);
          setPinErrorMsg(null);
        }}
        onConfirmPin={(pin) => {
          if (pinOrderTarget) {
            void handleUpdateOrderStatus(pinOrderTarget, "delivered", pin);
          }
        }}
      />

      {/* Modal: Vincular a outra Pizzaria / Adega */}
      {showLinkModal && (
        <div
          data-testid="entregador-link-store-modal"
          className="fixed inset-0 z-[2000] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-[#121215] border border-zinc-800 overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
              <h3 className="font-display text-sm font-extrabold text-white m-0">
                Vincular a outra {singularLabel}
              </h3>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setShowLinkModal(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white bg-transparent border-0 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
                <input
                  type="text"
                  value={storeSearch}
                  onChange={(e) => setStoreSearch(e.target.value)}
                  placeholder={`Buscar ${singularLabel.toLowerCase()} por nome ou bairro...`}
                  className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none"
                />
              </div>

              <div className="max-h-72 overflow-y-auto space-y-2">
                {linkableStores.length === 0 ? (
                  <p className="text-xs text-zinc-400 text-center py-6 m-0">
                    Nenhuma outra {singularLabel.toLowerCase()} disponível para vínculo no momento.
                  </p>
                ) : (
                  linkableStores.map((st) => {
                    const isPending = st.vinculo_status === "pending";
                    const busy = requestingStoreId === st.estabelecimento_id;
                    return (
                      <div
                        key={st.estabelecimento_id}
                        className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white m-0 truncate">
                            {st.nome_fantasia}
                          </p>
                          <p className="text-[11px] text-zinc-500 m-0 truncate">
                            {[st.bairro, st.cidade].filter(Boolean).join(", ") || "Ubatuba"}
                          </p>
                        </div>
                        {isPending ? (
                          <span className="px-2 py-1 rounded-lg bg-amber-500/15 text-amber-300 text-[10px] font-bold shrink-0">
                            Aguardando aprovação
                          </span>
                        ) : (
                          <button
                            type="button"
                            data-testid={`entregador-request-link-${st.estabelecimento_id}`}
                            disabled={busy}
                            onClick={() => void handleRequestLink(st)}
                            className="h-8 px-3 rounded-lg bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-[11px] font-extrabold cursor-pointer shrink-0 disabled:opacity-50"
                          >
                            {busy ? "Enviando..." : "Solicitar Vínculo"}
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal de confirmação Dark Gamer/Bet: Cancelar Designação pelo Entregador (zero window.confirm) */}
      {cancelOrderTarget && (
        <div
          data-testid="entregador-cancel-order-modal"
          className="fixed inset-0 z-[2000] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-[#121215] border border-rose-500/40 p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-400 flex items-center justify-center shrink-0">
                <AlertTriangle size={18} />
              </div>
              <div>
                <h3 className="font-display text-base font-extrabold text-white m-0">
                  Cancelar esta entrega?
                </h3>
                <p className="text-xs text-zinc-400 m-0 mt-1">
                  O pedido #{cancelOrderTarget.id.slice(0, 8).toUpperCase()} será devolvido imediatamente para a equipe de {cancelOrderTarget.estabelecimento_nome} designar outro entregador.
                </p>
              </div>
            </div>
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                disabled={cancellingOrder}
                onClick={() => setCancelOrderTarget(null)}
                className="h-9 px-4 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-bold text-zinc-300 cursor-pointer"
              >
                Voltar
              </button>
              <button
                type="button"
                data-testid="entregador-confirm-cancel-order-btn"
                disabled={cancellingOrder}
                onClick={() => void handleConfirmCancelOrder()}
                className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 border-0 text-xs font-extrabold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {cancellingOrder && <Loader2 size={13} className="animate-spin" />}
                <span>Confirmar Cancelamento</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default EntregadorMultiStorePanel;
