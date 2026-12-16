import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bike,
  CheckCircle2,
  ExternalLink,
  Loader2,
  MapPin,
  Navigation,
  Package,
  Store,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useProviderNewOrderAlert } from "@/lib/providerOrderAlert";
import { DeliveryPinConfirmModal } from "@/components/shared/DeliveryPinConfirmModal";
import {
  buildGoogleMapsDirectionsUrl,
  type AssignedDeliveryOrderRow,
} from "@/components/entregador/EntregadorMultiStorePanel";

export interface EntregadorHomeIncomingSectionProps {
  userId: string;
  pizzaActive: boolean;
  adegaActive: boolean;
}

function formatBRL(value: number): string {
  return Number(value || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

export function EntregadorHomeIncomingSection({
  userId,
  pizzaActive,
  adegaActive,
}: EntregadorHomeIncomingSectionProps) {
  const [orders, setOrders] = useState<AssignedDeliveryOrderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pinTarget, setPinTarget] = useState<AssignedDeliveryOrderRow | null>(null);
  const [pinError, setPinError] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    if (!userId || (!pizzaActive && !adegaActive)) {
      setOrders([]);
      setLoading(false);
      return;
    }
    try {
      const calls: Array<Promise<{ data: any[] | null }>> = [];
      if (pizzaActive && typeof (supabase as any).rpc === "function") {
        calls.push(
          Promise.resolve(
            (supabase as any).rpc("entregador_list_my_assigned_orders", {
              p_categoria: "pizzas",
            }),
          ).catch(() => ({ data: [] })),
        );
      }
      if (adegaActive && typeof (supabase as any).rpc === "function") {
        calls.push(
          Promise.resolve(
            (supabase as any).rpc("entregador_list_my_assigned_orders", {
              p_categoria: "adegas",
            }),
          ).catch(() => ({ data: [] })),
        );
      }
      const results = await Promise.all(calls);
      const merged: AssignedDeliveryOrderRow[] = [];
      for (const res of results) {
        if (Array.isArray(res?.data)) {
          for (const row of res.data as AssignedDeliveryOrderRow[]) {
            if (!merged.some((m) => m.id === row.id)) {
              merged.push(row);
            }
          }
        }
      }
      setOrders(merged);
    } catch {
      // keep previous list on transient error
    } finally {
      setLoading(false);
    }
  }, [userId, pizzaActive, adegaActive]);

  useEffect(() => {
    void loadOrders();
    if (!userId || (!pizzaActive && !adegaActive)) return;

    const channel = supabase
      .channel(`entregador-home-incoming-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "pizza_pedidos",
          filter: `entregador_user_id=eq.${userId}`,
        },
        () => void loadOrders(),
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "adega_pedidos",
          filter: `entregador_user_id=eq.${userId}`,
        },
        () => void loadOrders(),
      )
      .subscribe();

    const pollId = window.setInterval(() => void loadOrders(), 6000);
    return () => {
      window.clearInterval(pollId);
      supabase.removeChannel(channel);
    };
  }, [userId, pizzaActive, adegaActive, loadOrders]);

  const incomingIds = useMemo(
    () =>
      orders
        .filter((o) => String(o.entregador_assignment_status || "").toLowerCase() === "assigned")
        .map((o) => `home-entregador:${o.id}`),
    [orders],
  );
  useProviderNewOrderAlert(incomingIds, !loading, "Nova entrega disponível");

  const incomingPending = useMemo(
    () =>
      orders.filter(
        (o) => String(o.entregador_assignment_status || "").toLowerCase() === "assigned",
      ),
    [orders],
  );
  const activeInRoute = useMemo(
    () =>
      orders.filter(
        (o) => String(o.entregador_assignment_status || "").toLowerCase() === "in_route",
      ),
    [orders],
  );

  const handleAcceptDelivery = async (order: AssignedDeliveryOrderRow) => {
    setBusyId(order.id);
    try {
      const { error } = await (supabase as any).rpc(
        "entregador_update_assigned_order_status",
        {
          p_categoria: order.categoria || "pizzas",
          p_pedido_id: order.id,
          p_next_status: "in_route",
        },
      );
      if (error) throw error;
      setOrders((prev) =>
        prev.map((o) =>
          o.id === order.id ? { ...o, entregador_assignment_status: "in_route" } : o,
        ),
      );
      toast.success("Entrega aceita! Você está em rota de entrega.");
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível aceitar a entrega.");
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectDelivery = async (order: AssignedDeliveryOrderRow) => {
    setBusyId(order.id);
    try {
      const { error } = await (supabase as any).rpc("cancel_order_entregador_assignment", {
        p_categoria: order.categoria || "pizzas",
        p_pedido_id: order.id,
        p_motivo: "Recusado pelo entregador na Home",
      });
      if (error) throw error;
      setOrders((prev) => prev.filter((o) => o.id !== order.id));
      toast.success("Entrega recusada e devolvida para a loja.");
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível recusar a entrega.");
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmPin = async (order: AssignedDeliveryOrderRow, pin: string) => {
    setBusyId(order.id);
    setPinError(null);
    try {
      const { data, error } = await (supabase as any).rpc(
        "entregador_update_assigned_order_status",
        {
          p_categoria: order.categoria || "pizzas",
          p_pedido_id: order.id,
          p_next_status: "delivered",
          p_delivery_pin: pin,
        },
      );
      if (error) throw error;
      if (data && (data.ok === false || data.error === "invalid_delivery_pin")) {
        const msg = data.message || "PIN incorreto. Confirme os 4 dígitos com o cliente.";
        setPinError(msg);
        toast.error(msg);
        return;
      }
      setPinTarget(null);
      setPinError(null);
      setOrders((prev) => prev.filter((o) => o.id !== order.id));
      toast.success("Entrega confirmada com PIN e concluída!");

      try {
        await supabase.functions.invoke("nfse-order-dispatch", {
          body: { categoria: order.categoria || "pizzas", pedido_id: order.id },
        });
      } catch {
        // non-blocking
      }
    } catch (err: any) {
      const msg = err?.message || "Erro ao validar PIN da entrega.";
      setPinError(msg);
      toast.error(msg);
    } finally {
      setBusyId(null);
    }
  };

  if (!pizzaActive && !adegaActive) return null;

  return (
    <div data-testid="entregador-home-incoming-section" className="space-y-3">
      {/* Alertas de novas entregas pendentes de aceite */}
      {incomingPending.map((order) => {
        const busy = busyId === order.id;
        const itemCount = Array.isArray(order.itens)
          ? order.itens.reduce((acc, it) => acc + Number(it.quantidade || 1), 0)
          : 0;
        return (
          <div
            key={order.id}
            data-testid={`entregador-home-incoming-card-${order.id}`}
            className="rounded-2xl bg-[#121215] border-2 border-[#00E676] shadow-[0_0_24px_rgba(0,230,118,0.22)] p-4 space-y-3 animate-pulse-once"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#00E676]/20 border border-[#00E676]/50 text-[10px] font-extrabold uppercase text-[#00E676]">
                  <Bike size={11} />
                  Nova Entrega Disponível
                </span>
                <p className="font-display text-sm font-extrabold text-white m-0 mt-1.5 flex items-center gap-1.5">
                  <Store size={14} className="text-[#00E676] shrink-0" />
                  <span className="truncate">{order.estabelecimento_nome || "Estabelecimento"}</span>
                </p>
                <p className="text-[11px] text-zinc-400 m-0 mt-0.5">
                  Pedido #{order.id.slice(0, 8).toUpperCase()} · {itemCount || 1} item(ns)
                </p>
              </div>
              <div className="text-right shrink-0">
                <span className="text-[10px] uppercase text-zinc-400 block">Frete</span>
                <span className="font-display text-base font-extrabold text-[#00E676]">
                  {formatBRL(order.entregador_frete_valor ?? order.taxa_entrega)}
                </span>
              </div>
            </div>

            {order.endereco_entrega && (
              <div className="rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2 flex items-start gap-2 text-xs text-zinc-200">
                <MapPin size={14} className="text-[#00E676] shrink-0 mt-0.5" />
                <span>{order.endereco_entrega}</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy}
                data-testid={`entregador-home-reject-${order.id}`}
                onClick={() => void handleRejectDelivery(order)}
                className="h-10 px-3 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/40 text-rose-300 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <X size={14} />
                <span>Recusar</span>
              </button>
              <button
                type="button"
                disabled={busy}
                data-testid={`entregador-home-accept-${order.id}`}
                onClick={() => void handleAcceptDelivery(order)}
                className="h-10 px-3 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {busy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                <span>Aceitar Entrega</span>
              </button>
            </div>
          </div>
        );
      })}

      {/* Entregas já aceitas em rota — exibidas diretamente na Home */}
      {activeInRoute.map((order) => {
        const busy = busyId === order.id;
        return (
          <div
            key={order.id}
            data-testid={`entregador-home-active-card-${order.id}`}
            className="rounded-2xl bg-[#121215] border border-zinc-700 p-4 space-y-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-[10px] font-extrabold uppercase text-amber-300">
                  <Package size={11} />
                  Saiu para entrega
                </span>
                <p className="font-display text-sm font-extrabold text-white m-0 mt-1 truncate">
                  {order.estabelecimento_nome || "Estabelecimento"} · #{order.id.slice(0, 8).toUpperCase()}
                </p>
              </div>
              <span className="font-mono text-sm font-extrabold text-[#00E676] shrink-0">
                {formatBRL(order.entregador_frete_valor ?? order.taxa_entrega)}
              </span>
            </div>

            {order.endereco_entrega && (
              <div className="rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2 flex items-start gap-2 text-xs text-zinc-200">
                <MapPin size={14} className="text-[#00E676] shrink-0 mt-0.5" />
                <span>{order.endereco_entrega}</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <a
                href={buildGoogleMapsDirectionsUrl(order)}
                target="_blank"
                rel="noopener noreferrer"
                data-testid={`entregador-home-route-${order.id}`}
                className="h-10 px-3 rounded-xl bg-[#09090B] hover:bg-zinc-900 border border-zinc-700 text-zinc-100 text-xs font-bold inline-flex items-center justify-center gap-1.5 no-underline"
              >
                <Navigation size={14} className="text-[#00E676]" />
                <span>Abrir rota</span>
                <ExternalLink size={11} className="opacity-70" />
              </a>
              <button
                type="button"
                disabled={busy}
                data-testid={`entregador-home-pin-btn-${order.id}`}
                onClick={() => {
                  setPinError(null);
                  setPinTarget(order);
                }}
                className="h-10 px-3 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 size={14} />
                <span>Confirmar PIN</span>
              </button>
            </div>
          </div>
        );
      })}

      <DeliveryPinConfirmModal
        isOpen={Boolean(pinTarget)}
        orderLabel={pinTarget ? `Pedido #${pinTarget.id.slice(0, 8).toUpperCase()}` : undefined}
        addressLabel={pinTarget?.endereco_entrega || null}
        submitting={Boolean(pinTarget && busyId === pinTarget.id)}
        errorMessage={pinError}
        onClose={() => {
          setPinTarget(null);
          setPinError(null);
        }}
        onConfirmPin={(pin) => {
          if (pinTarget) void handleConfirmPin(pinTarget, pin);
        }}
      />
    </div>
  );
}

export default EntregadorHomeIncomingSection;
