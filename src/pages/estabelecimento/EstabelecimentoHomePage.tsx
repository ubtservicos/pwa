import { useCallback, useEffect, useMemo, useState } from "react";
import { useProviderNewOrderAlert } from "@/lib/providerOrderAlert";
import { useNavigate, useParams } from "react-router-dom";
import {
  AlertTriangle,
  Bike,
  Check,
  CheckCircle2,
  Clock,
  DollarSign,
  Loader2,
  LogOut,
  MapPin,
  Package,
  Power,
  RefreshCw,
  Store,
  Truck,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { HmlHeaderAvatarButton } from "@/components/hml/HmlHeaderAvatarButton";
import { clearAccessContextCache, useAccessContext } from "@/hooks/useAccessContext";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import {
  getActiveEstablishmentMembership,
  getEstablishmentRoleLabel,
  type AccessContextData,
  type AssociationRole,
} from "@/lib/accessControl";
import { isPreLaunchAllowedEmail } from "@/lib/preLaunchAllowlist";
import { formatCategoryLabel, type EstablishmentRow } from "@/pages/admin/AdminEstabelecimentosPage";
import { DeliveryPinConfirmModal } from "@/components/shared/DeliveryPinConfirmModal";
import {
  EstabelecimentoPrepDispatchModal,
  SHOW_MOTOTAXI_DISPATCH_CTA,
  type PrepModalOrder,
} from "@/components/estabelecimento/EstabelecimentoPrepDispatchModal";
import { formatOrderStatusPtBr } from "@/lib/orderStatusPtBr";
import { getSaoPauloDateKey } from "@/utils/dateFilter";

export function isEstablishmentOrderPaid(order: { payment_status?: string | null }): boolean {
  const pay = String(order.payment_status || "").trim().toLowerCase();
  return pay === "paid" || pay === "approved" || pay === "confirmed";
}

type OrderTabKey = "fila" | "prontas" | "entrega" | "finalizados";

interface EstablishmentOrderRow {
  id: string;
  modalidade: "entrega" | "retirada" | string;
  endereco_entrega: string | null;
  observacoes?: string | null;
  subtotal: number;
  taxa_entrega: number;
  total: number;
  status: string;
  payment_status: string;
  previsao_retirada_minutos?: number | null;
  previsao_retirada_em?: string | null;
  mototaxi_corrida_id?: string | null;
  entregador_user_id?: string | null;
  entregador_nome?: string | null;
  entregador_assignment_status?: string | null;
  entregador_assigned_at?: string | null;
  entregador_frete_valor?: number | null;
  created_at: string;
  pizza_pedido_itens?: Array<{
    id: string;
    tipo_item?: string;
    tamanho?: string | null;
    is_meio_a_meio?: boolean;
    sabor_1_nome?: string | null;
    sabor_2_nome?: string | null;
    borda_nome?: string | null;
    quantidade: number;
    subtotal?: number;
  }>;
  adega_pedido_itens?: Array<{
    id: string;
    nome_snapshot: string;
    quantidade: number;
    temperatura?: "gelada" | "natural" | null;
  }>;
}

interface DriverVinculoRow {
  vinculo_id: string;
  estabelecimento_id: string;
  entregador_user_id: string;
  categoria: "pizzas" | "adegas" | string;
  status: "pending" | "approved" | "rejected" | "revoked";
  is_online_shift: boolean;
  shift_started_at?: string | null;
  entregador_nome: string;
  entregador_telefone?: string;
}

function resolveDispatchCategory(categoria?: string | null): "pizzas" | "adegas" | null {
  const norm = String(categoria || "").trim().toLowerCase();
  if (norm === "pizzas" || norm === "pizza" || norm === "pizzaria") return "pizzas";
  if (norm === "adegas" || norm === "adega") return "adegas";
  return null;
}

function formatBRL(value: number): string {
  return Number(value || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function isSameLocalDay(isoDate: string): boolean {
  const dt = new Date(isoDate);
  if (Number.isNaN(dt.getTime())) return false;
  return getSaoPauloDateKey(dt) === getSaoPauloDateKey(new Date());
}

function resolveOrdersTable(categoria?: string | null): "pizza_pedidos" | "adega_pedidos" | null {
  const norm = String(categoria || "").trim().toLowerCase();
  if (norm === "pizzas" || norm === "pizza" || norm === "pizzaria") return "pizza_pedidos";
  if (norm === "adegas" || norm === "adega") return "adega_pedidos";
  return null;
}

export interface EstabelecimentoHomePageProps {
  accessContextOverride?: AccessContextData | null;
}

export default function EstabelecimentoHomePage({
  accessContextOverride,
}: EstabelecimentoHomePageProps = {}) {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const user = useCurrentUser();
  const accessHook = useAccessContext();
  const accessCtx =
    accessContextOverride !== undefined ? accessContextOverride : accessHook.context;

  const [establishment, setEstablishment] = useState<EstablishmentRow | null>(null);
  const [orders, setOrders] = useState<EstablishmentOrderRow[]>([]);
  const [driverVinculos, setDriverVinculos] = useState<DriverVinculoRow[]>([]);
  const [reviewingVinculoId, setReviewingVinculoId] = useState<string | null>(null);
  const [selectedDriverByOrder, setSelectedDriverByOrder] = useState<Record<string, string>>({});
  const [swappingOrderId, setSwappingOrderId] = useState<string | null>(null);
  const [cancelTargetOrder, setCancelTargetOrder] = useState<EstablishmentOrderRow | null>(null);
  const [cancellingDispatch, setCancellingDispatch] = useState(false);
  const [pinTargetOrder, setPinTargetOrder] = useState<EstablishmentOrderRow | null>(null);
  const [pinErrorMsg, setPinErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [togglingOpen, setTogglingOpen] = useState(false);
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<OrderTabKey>("fila");
  const [highlightedOrderId, setHighlightedOrderId] = useState<string | null>(null);
  const [prepModalOrder, setPrepModalOrder] = useState<EstablishmentOrderRow | null>(null);

  const paidActiveOrderIds = useMemo(
    () =>
      orders
        .filter((o) => String(o.payment_status || "").toLowerCase() === "paid")
        .map((o) => `estab:${o.id}`),
    [orders],
  );
  useProviderNewOrderAlert(paidActiveOrderIds, !loading, "Novo pedido no estabelecimento");

  const effectiveEmail = accessCtx?.email || user?.email || null;
  const isSuperAdminOrAllowed =
    accessCtx?.global_role === "super_admin" ||
    accessCtx?.global_role === "admin" ||
    isPreLaunchAllowedEmail(effectiveEmail);
  const myMembership = useMemo(
    () => getActiveEstablishmentMembership(accessCtx, id),
    [accessCtx, id],
  );
  const effectiveRole: AssociationRole = isSuperAdminOrAllowed
    ? "gestao"
    : myMembership?.role || "prestador";
  const roleLabel = getEstablishmentRoleLabel(
    effectiveRole,
    establishment?.categoria_principal,
  );
  const canToggleOpen = effectiveRole === "gestao" || effectiveRole === "gerencia";
  const canViewEarnings = effectiveRole === "gestao" || effectiveRole === "gerencia";
  const canOperateOrders =
    effectiveRole === "gestao" ||
    effectiveRole === "gerencia" ||
    effectiveRole === "colaborador";
  const showHeaderLogout =
    effectiveRole === "colaborador" || effectiveRole === "prestador";

  const handleLogout = async () => {
    clearAccessContextCache();
    await supabase.auth.signOut().catch(() => {});
    navigate("/login", { replace: true });
  };

  const loadData = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const { data: estData, error: estErr } = await (supabase as any)
        .from("estabelecimentos")
        .select("*")
        .eq("id", id)
        .maybeSingle();

      if (estErr) throw estErr;
      const est = (estData as EstablishmentRow | null) || null;
      setEstablishment(est);

      const ordersTable = resolveOrdersTable(est?.categoria_principal);
      const targetProviderId = est?.owner_user_id || user?.uid || null;

      if (ordersTable && targetProviderId) {
        const selectFields =
          ordersTable === "adega_pedidos"
            ? "id, modalidade, endereco_entrega, observacoes, subtotal, taxa_entrega, total, status, payment_status, previsao_retirada_minutos, previsao_retirada_em, mototaxi_corrida_id, entregador_user_id, entregador_nome, entregador_assignment_status, entregador_assigned_at, entregador_frete_valor, created_at, adega_pedido_itens(id, nome_snapshot, quantidade, temperatura)"
            : "id, modalidade, endereco_entrega, observacoes, subtotal, taxa_entrega, total, status, payment_status, previsao_retirada_minutos, previsao_retirada_em, mototaxi_corrida_id, entregador_user_id, entregador_nome, entregador_assignment_status, entregador_assigned_at, entregador_frete_valor, created_at, pizza_pedido_itens(id, tipo_item, tamanho, is_meio_a_meio, sabor_1_nome, sabor_2_nome, borda_nome, quantidade, subtotal)";
        const { data: orderRows, error: ordErr } = await (supabase as any)
          .from(ordersTable)
          .select(selectFields)
          .eq("prestador_id", targetProviderId)
          .order("created_at", { ascending: false })
          .limit(100);

        if (!ordErr && Array.isArray(orderRows)) {
          setOrders(orderRows as EstablishmentOrderRow[]);
        } else {
          setOrders([]);
        }
      } else {
        setOrders([]);
      }

      if (canOperateOrders && resolveDispatchCategory(est?.categoria_principal)) {
        try {
          const { data: vincRows } = await (supabase as any).rpc(
            "establishment_list_entregador_vinculos",
            { p_estabelecimento_id: id },
          );
          if (Array.isArray(vincRows)) {
            setDriverVinculos(vincRows as DriverVinculoRow[]);
          }
        } catch {
          // fallback silencioso em testes que não mockam a RPC
        }
      }
    } catch (err: any) {
      console.error("[EstabelecimentoHomePage] Erro ao carregar:", err);
      toast.error(err?.message || "Não foi possível carregar os dados do estabelecimento.");
    } finally {
      setLoading(false);
    }
  }, [id, user?.uid, canOperateOrders]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleToggleOpen = async () => {
    if (!establishment || !canToggleOpen || togglingOpen) return;
    const nextOpen = !Boolean(establishment.aberto_para_pedidos);
    setTogglingOpen(true);
    try {
      const { data, error } = await (supabase as any).rpc("establishment_set_open_status", {
        p_estabelecimento_id: establishment.id,
        p_aberto: nextOpen,
      });
      if (error) throw error;
      const confirmedOpen =
        typeof data?.aberto_para_pedidos === "boolean"
          ? data.aberto_para_pedidos
          : nextOpen;
      setEstablishment((prev) =>
        prev ? { ...prev, aberto_para_pedidos: confirmedOpen } : prev,
      );
      toast.success(
        confirmedOpen
          ? `${establishment.nome_fantasia} aberto para pedidos!`
          : `${establishment.nome_fantasia} fechado para novos pedidos.`,
      );
    } catch (err: any) {
      toast.error(err?.message || "Erro ao alterar o status de abertura do estabelecimento.");
    } finally {
      setTogglingOpen(false);
    }
  };

  const handleCompleteDeliveryWithPin = async (order: EstablishmentOrderRow, pin: string) => {
    const dispatchCat = resolveDispatchCategory(establishment?.categoria_principal);
    if (!dispatchCat) return;
    setUpdatingOrderId(order.id);
    setPinErrorMsg(null);
    try {
      const { data, error } = await (supabase as any).rpc(
        "establishment_complete_delivery_with_pin",
        {
          p_categoria: dispatchCat,
          p_pedido_id: order.id,
          p_delivery_pin: pin,
        },
      );
      if (error) throw error;
      if (data && (data.ok === false || data.error === "invalid_delivery_pin")) {
        const msg =
          data.message || "Código PIN incorreto. Confirme os 4 dígitos com o cliente.";
        setPinErrorMsg(msg);
        toast.error(msg);
        return;
      }

      setOrders((prev) =>
        prev.map((o) =>
          o.id === order.id
            ? {
                ...o,
                status: "completed",
                entregador_assignment_status: o.entregador_user_id
                  ? "delivered"
                  : o.entregador_assignment_status,
              }
            : o,
        ),
      );
      setPinTargetOrder(null);
      setPinErrorMsg(null);
      toast.success("Entrega confirmada com PIN e pedido concluído!");

      if (String(order.payment_status || "").toLowerCase() === "paid") {
        void supabase.functions
          .invoke("nfse-order-dispatch", {
            body: { categoria: dispatchCat, pedido_id: order.id },
          })
          .catch((nfseErr) => {
            console.warn("[EstabelecimentoHomePage] non-blocking nfse-order-dispatch warning:", nfseErr);
          });
      }
    } catch (err: any) {
      const msg = err?.message || "Erro ao validar PIN da entrega.";
      setPinErrorMsg(msg);
      toast.error(msg);
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const handleAdvanceOrder = async (order: EstablishmentOrderRow, nextStatus: string) => {
    const ordersTable = resolveOrdersTable(establishment?.categoria_principal);
    if (!ordersTable) return;
    const nextLower = String(nextStatus || "").toLowerCase();
    if (!isEstablishmentOrderPaid(order) && nextLower !== "cancelled" && nextLower !== "canceled") {
      toast.error("Aguardando pagamento confirmado para iniciar preparo ou despacho.");
      return;
    }
    setUpdatingOrderId(order.id);
    try {
      const { error } = await (supabase as any)
        .from(ordersTable)
        .update({ status: nextStatus, updated_at: new Date().toISOString() })
        .eq("id", order.id);
      if (error) throw error;
      setOrders((prev) =>
        prev.map((o) => (o.id === order.id ? { ...o, status: nextStatus } : o)),
      );
      const shortCode = order.id.slice(0, 8).toUpperCase();
      if (nextLower === "out_for_delivery") {
        toast.success(
          `Pedido #${shortCode} saiu para entrega — confirme o PIN de 4 dígitos na aba Entrega`,
        );
        setActiveTab("entrega");
        setHighlightedOrderId(order.id);
      } else if (nextLower === "ready_for_pickup") {
        toast.success(
          `Pedido #${shortCode} pronto para retirada — finalize na aba Entrega`,
        );
        setActiveTab("entrega");
        setHighlightedOrderId(order.id);
      } else {
        toast.success("Status do pedido atualizado!");
      }

      // Gatilho automático não-bloqueante de NFS-e ao concluir pedido pago (v1.39.0)
      const dispatchCat = resolveDispatchCategory(establishment?.categoria_principal);
      if (
        nextStatus === "completed" &&
        isEstablishmentOrderPaid(order) &&
        dispatchCat
      ) {
        void supabase.functions
          .invoke("nfse-order-dispatch", {
            body: { categoria: dispatchCat, pedido_id: order.id },
          })
          .catch((nfseErr) => {
            console.warn("[EstabelecimentoHomePage] non-blocking nfse-order-dispatch warning:", nfseErr);
          });
      }
    } catch (err: any) {
      toast.error(err?.message || "Erro ao atualizar status do pedido.");
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const handleDispatchToDriver = async (order: EstablishmentOrderRow, driverUserId: string) => {
    const ordersTable = resolveOrdersTable(establishment?.categoria_principal);
    const cat = resolveDispatchCategory(establishment?.categoria_principal);
    if (!ordersTable || !cat || !driverUserId) return;
    if (!isEstablishmentOrderPaid(order)) {
      toast.error("Aguardando pagamento confirmado para despachar entrega.");
      return;
    }
    setUpdatingOrderId(order.id);
    try {
      let assignedName =
        order.entregador_nome ||
        driverVinculos.find((v) => v.entregador_user_id === driverUserId)?.entregador_nome ||
        "Entregador";
      let assignedFrete = order.entregador_frete_valor ?? Number(order.taxa_entrega || 0);

      if (order.entregador_user_id !== driverUserId) {
        const { data: assignData, error: assignErr } = await (supabase as any).rpc(
          "establishment_assign_order_entregador",
          {
            p_categoria: cat,
            p_pedido_id: order.id,
            p_entregador_user_id: driverUserId,
          },
        );
        if (assignErr) throw assignErr;
        if ((assignData as any)?.entregador_nome) {
          assignedName = (assignData as any).entregador_nome;
        }
        if ((assignData as any)?.entregador_frete_valor != null) {
          assignedFrete = Number((assignData as any).entregador_frete_valor);
        }
      }

      const { error: statusErr } = await (supabase as any)
        .from(ordersTable)
        .update({ status: "out_for_delivery", updated_at: new Date().toISOString() })
        .eq("id", order.id);
      if (statusErr) throw statusErr;

      setOrders((prev) =>
        prev.map((o) =>
          o.id === order.id
            ? {
                ...o,
                status: "out_for_delivery",
                entregador_user_id: driverUserId,
                entregador_nome: assignedName,
                entregador_assignment_status: "assigned",
                entregador_frete_valor: assignedFrete,
              }
            : o,
        ),
      );
      setSwappingOrderId(null);
      const shortCode = order.id.slice(0, 8).toUpperCase();
      toast.success(
        `Pedido #${shortCode} saiu para entrega com ${assignedName} — confirme o PIN de 4 dígitos na aba Entrega`,
      );
      setActiveTab("entrega");
      setHighlightedOrderId(order.id);
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível despachar o pedido para o entregador.");
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const handleReviewDriverLink = async (vinculoId: string, status: "approved" | "rejected") => {
    setReviewingVinculoId(vinculoId);
    try {
      const { error } = await (supabase as any).rpc("establishment_review_entregador_link", {
        p_vinculo_id: vinculoId,
        p_status: status,
      });
      if (error) throw error;
      setDriverVinculos((prev) =>
        status === "approved"
          ? prev.map((v) => (v.vinculo_id === vinculoId ? { ...v, status: "approved" } : v))
          : prev.filter((v) => v.vinculo_id !== vinculoId),
      );
      toast.success(
        status === "approved"
          ? "Entregador aprovado para trabalhar neste estabelecimento!"
          : "Solicitação de entregador recusada.",
      );
    } catch (err: any) {
      toast.error(err?.message || "Erro ao revisar solicitação do entregador.");
    } finally {
      setReviewingVinculoId(null);
    }
  };

  const handleAssignDriver = async (order: EstablishmentOrderRow, driverUserId: string) => {
    const cat = resolveDispatchCategory(establishment?.categoria_principal);
    if (!cat || !driverUserId) return;
    if (!isEstablishmentOrderPaid(order)) {
      toast.error("Aguardando pagamento confirmado antes de designar entregador.");
      return;
    }
    setUpdatingOrderId(order.id);
    try {
      const { data, error } = await (supabase as any).rpc(
        "establishment_assign_order_entregador",
        {
          p_categoria: cat,
          p_pedido_id: order.id,
          p_entregador_user_id: driverUserId,
        },
      );
      if (error) throw error;
      const driverMeta = driverVinculos.find((v) => v.entregador_user_id === driverUserId);
      setOrders((prev) =>
        prev.map((o) =>
          o.id === order.id
            ? {
                ...o,
                entregador_user_id: driverUserId,
                entregador_nome:
                  (data as any)?.entregador_nome || driverMeta?.entregador_nome || "Entregador",
                entregador_assignment_status: "assigned",
                entregador_frete_valor:
                  (data as any)?.entregador_frete_valor ?? Number(order.taxa_entrega || 0),
              }
            : o,
        ),
      );
      setSwappingOrderId(null);
      toast.success("Entregador designado para este pedido!");
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível designar o entregador.");
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const handleConfirmCancelDispatch = async () => {
    const order = cancelTargetOrder;
    const cat = resolveDispatchCategory(establishment?.categoria_principal);
    if (!order || !cat || cancellingDispatch) return;
    setCancellingDispatch(true);
    try {
      const { error } = await (supabase as any).rpc("cancel_order_entregador_assignment", {
        p_categoria: cat,
        p_pedido_id: order.id,
        p_motivo: "Cancelado pela equipe do estabelecimento",
      });
      if (error) throw error;
      setOrders((prev) =>
        prev.map((o) =>
          o.id === order.id
            ? {
                ...o,
                entregador_user_id: null,
                entregador_nome: null,
                entregador_assignment_status: "cancelled_by_store",
              }
            : o,
        ),
      );
      setCancelTargetOrder(null);
      toast.success("Designação cancelada. O pedido está livre para novo entregador ou Mototaxista UBT.");
    } catch (err: any) {
      toast.error(err?.message || "Erro ao cancelar designação.");
    } finally {
      setCancellingDispatch(false);
    }
  };

  const pendingDrivers = useMemo(
    () => driverVinculos.filter((v) => v.status === "pending"),
    [driverVinculos],
  );
  const onlineDrivers = useMemo(
    () => driverVinculos.filter((v) => v.status === "approved" && v.is_online_shift),
    [driverVinculos],
  );

  // Classificação nas 4 abas na ORDEM EXATA: Fila -> Prontas -> Entrega -> Finalizados
  const queueOrders = useMemo(
    () =>
      orders.filter((o) => {
        const st = String(o.status || "").toLowerCase();
        const assignSt = String(o.entregador_assignment_status || "").toLowerCase();
        if (!["pending", "confirmed", "preparing"].includes(st)) return false;
        // Pedidos já designados a entregador aguardando aceite vão para Prontas
        if (o.entregador_user_id && assignSt === "assigned") return false;
        return true;
      }),
    [orders],
  );

  const readyOrders = useMemo(
    () =>
      orders.filter((o) => {
        const st = String(o.status || "").toLowerCase();
        const assignSt = String(o.entregador_assignment_status || "").toLowerCase();
        if (st === "ready_for_pickup" || st === "ready") return true;
        if (
          ["confirmed", "preparing"].includes(st) &&
          Boolean(o.entregador_user_id) &&
          assignSt === "assigned"
        ) {
          return true;
        }
        return false;
      }),
    [orders],
  );

  const deliveryOrders = useMemo(
    () =>
      orders.filter((o) => {
        const st = String(o.status || "").toLowerCase();
        const assignSt = String(o.entregador_assignment_status || "").toLowerCase();
        return st === "out_for_delivery" || assignSt === "in_route";
      }),
    [orders],
  );

  const completedOrders = useMemo(
    () =>
      orders.filter((o) =>
        ["completed", "delivered"].includes(String(o.status || "").toLowerCase()),
      ),
    [orders],
  );

  // Handlers do Modal de 2 Etapas (Comanda -> Retirada/Entrega)
  const handleModalStep1StartPrep = async (order: PrepModalOrder): Promise<boolean> => {
    if (String(order.status || "").toLowerCase() === "preparing") return true;
    const ordersTable = resolveOrdersTable(establishment?.categoria_principal);
    if (!ordersTable) return false;
    if (!isEstablishmentOrderPaid(order)) {
      toast.error("Aguardando pagamento confirmado para iniciar preparo.");
      return false;
    }
    setUpdatingOrderId(order.id);
    try {
      const { error } = await (supabase as any)
        .from(ordersTable)
        .update({ status: "preparing", updated_at: new Date().toISOString() })
        .eq("id", order.id);
      if (error) throw error;
      setOrders((prev) =>
        prev.map((o) => (o.id === order.id ? { ...o, status: "preparing" } : o)),
      );
      toast.success("Preparo iniciado!");
      return true;
    } catch (err: any) {
      toast.error(err?.message || "Erro ao iniciar preparo.");
      return false;
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const handleModalConfirmPickupEstimate = async (
    order: PrepModalOrder,
    totalMinutes: number,
  ) => {
    const ordersTable = resolveOrdersTable(establishment?.categoria_principal);
    if (!ordersTable) return;
    setUpdatingOrderId(order.id);
    try {
      const readyAt = new Date(Date.now() + totalMinutes * 60_000).toISOString();
      const { error } = await (supabase as any)
        .from(ordersTable)
        .update({
          status: "ready_for_pickup",
          previsao_retirada_minutos: totalMinutes,
          previsao_retirada_em: readyAt,
          updated_at: new Date().toISOString(),
        })
        .eq("id", order.id);
      if (error) throw error;
      setOrders((prev) =>
        prev.map((o) =>
          o.id === order.id
            ? {
                ...o,
                status: "ready_for_pickup",
                previsao_retirada_minutos: totalMinutes,
                previsao_retirada_em: readyAt,
              }
            : o,
        ),
      );
      setPrepModalOrder(null);
      setActiveTab("prontas");
      setHighlightedOrderId(order.id);
      toast.success(`Previsão de retirada (~${totalMinutes} min) enviada ao cliente! Pedido em Prontas.`);
    } catch (err: any) {
      toast.error(err?.message || "Erro ao salvar previsão de retirada.");
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const handleModalSelectDeliveryDriver = async (
    order: PrepModalOrder,
    driverUserId: string,
  ) => {
    const fullOrder = orders.find((o) => o.id === order.id) || (order as EstablishmentOrderRow);
    await handleAssignDriver(fullOrder, driverUserId);
    setPrepModalOrder(null);
    setActiveTab("prontas");
    setHighlightedOrderId(order.id);
  };

  const handleModalOwnStoreDelivery = async (order: PrepModalOrder) => {
    const fullOrder = orders.find((o) => o.id === order.id) || (order as EstablishmentOrderRow);
    await handleAdvanceOrder(fullOrder, "out_for_delivery");
    setPrepModalOrder(null);
  };

  // Ganhos do dia: soma real de pedidos confirmados/pagos de hoje (zero mocks)
  const todayEarnings = useMemo(() => {
    return orders
      .filter((o) => {
        if (!isSameLocalDay(o.created_at)) return false;
        const st = String(o.status || "").toLowerCase();
        if (st === "cancelled" || st === "canceled") return false;
        return isEstablishmentOrderPaid(o);
      })
      .reduce((acc, o) => acc + Number(o.total || 0), 0);
  }, [orders]);

  const displayName = establishment?.nome_fantasia?.trim() || "Estabelecimento";
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const isOpen = Boolean(establishment?.aberto_para_pedidos);

  const currentTabOrders =
    activeTab === "fila"
      ? queueOrders
      : activeTab === "prontas"
        ? readyOrders
        : activeTab === "entrega"
          ? deliveryOrders
          : completedOrders;

  return (
    <div
      data-testid="estabelecimento-home-page"
      className="min-h-dvh bg-[#09090B] text-white font-sans px-5 pt-12 pt-[calc(3rem+env(safe-area-inset-top))] pb-32 pb-[calc(8rem+env(safe-area-inset-bottom))]"
    >
      <div className="max-w-xl mx-auto space-y-5">
        {/* Header limpo mobile-first: logotipo (ou iniciais) + nome do estabelecimento (até 2 linhas) */}
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            {establishment?.logo_url ? (
              <img
                src={establishment.logo_url}
                alt={displayName}
                data-testid="estab-home-logo-img"
                className="w-11 h-11 rounded-2xl object-cover border border-[#00E676]/35 bg-[#121215] shrink-0"
              />
            ) : (
              <div
                data-testid="estab-home-logo-fallback"
                className="w-11 h-11 rounded-2xl bg-[#00E676]/15 border border-[#00E676]/35 text-[#00E676] font-display font-extrabold text-sm flex items-center justify-center shrink-0"
              >
                {initials || <Store size={18} />}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <h1
                data-testid="estab-home-greeting"
                className="font-display text-base sm:text-lg font-extrabold text-white m-0 leading-snug line-clamp-2"
              >
                {displayName}
              </h1>
              <div className="flex items-center gap-2 mt-1 flex-wrap">
                <span
                  data-testid="estab-home-role-badge"
                  className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#00E676]/15 border border-[#00E676]/35 text-[10px] font-bold text-[#00E676]"
                >
                  {roleLabel}
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#121215] border border-zinc-800 text-[10px] font-bold text-zinc-300">
                  <Store size={10} />
                  <span>{formatCategoryLabel(establishment?.categoria_principal || "outro")}</span>
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {showHeaderLogout && (
              <button
                type="button"
                data-testid="estab-home-logout-btn"
                onClick={() => void handleLogout()}
                aria-label="Sair da conta"
                className="w-10 h-10 rounded-xl bg-[#121215] border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <LogOut size={16} />
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadData()}
              aria-label="Atualizar pedidos"
              className="w-10 h-10 rounded-xl bg-[#121215] border border-zinc-800 text-zinc-300 hover:text-[#00E676] flex items-center justify-center cursor-pointer shrink-0"
            >
              <RefreshCw size={16} className={loading ? "animate-spin text-[#00E676]" : ""} />
            </button>
            <HmlHeaderAvatarButton />
          </div>
        </header>

        {/* Banner informativo discreto quando estabelecimento ainda aguarda ativação pela UBT */}
        {!loading && establishment && establishment.status && establishment.status !== "active" && (
          <div
            data-testid="estab-pending-status-banner"
            className="rounded-2xl bg-amber-500/10 border border-amber-500/35 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-200"
          >
            <Clock size={16} className="text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0 leading-relaxed">
              <strong className="text-amber-100 font-bold">
                Estabelecimento aguardando ativação pela UBT.
              </strong>{" "}
              Você já pode configurar seu cardápio, equipe, dados e marketing normalmente.
            </div>
          </div>
        )}

        {/* Toggle destacado "Aberto para pedidos" */}
        <section
          data-testid="estab-open-status-card"
          className={`rounded-2xl p-4 border transition-colors flex items-center justify-between gap-3 ${
            isOpen
              ? "bg-[#00E676]/[0.08] border-[#00E676]/45"
              : "bg-[#121215] border-zinc-800"
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                isOpen
                  ? "bg-[#00E676]/20 border-[#00E676]/40 text-[#00E676]"
                  : "bg-zinc-900 border-zinc-800 text-zinc-400"
              }`}
            >
              <Power size={18} />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-display font-extrabold text-white m-0">
                Aberto para pedidos
              </p>
              <p className="text-xs text-zinc-400 m-0 mt-0.5">
                {isOpen
                  ? "Sua loja está visível e recebendo pedidos no App UBT."
                  : "Loja fechada no momento. Ative para receber novos pedidos."}
              </p>
            </div>
          </div>

          {canToggleOpen ? (
            <button
              type="button"
              role="switch"
              aria-checked={isOpen}
              aria-label="Aberto para pedidos"
              data-testid="estab-open-toggle-switch"
              disabled={togglingOpen || !establishment}
              onClick={() => void handleToggleOpen()}
              className={`relative inline-flex h-8 w-14 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-50 shrink-0 ${
                isOpen
                  ? "bg-[#00E676] border-[#00E676]"
                  : "bg-zinc-800 border-zinc-700"
              }`}
            >
              <span
                className={`inline-block h-6 w-6 transform rounded-full transition-transform shadow-sm ${
                  isOpen
                    ? "translate-x-7 bg-[#09090B]"
                    : "translate-x-1 bg-zinc-300"
                }`}
              />
            </button>
          ) : (
            <span
              data-testid="estab-open-readonly-pill"
              className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase border shrink-0 ${
                isOpen
                  ? "bg-[#00E676]/15 text-[#00E676] border-[#00E676]/35"
                  : "bg-zinc-900 text-zinc-400 border-zinc-700"
              }`}
            >
              {isOpen ? "Aberto" : "Fechado"}
            </span>
          )}
        </section>

        {/* Card "Ganhos do dia" (real do banco, zero mocks — EXCLUSIVO de gestao e gerencia) */}
        {canViewEarnings && (
          <section
            data-testid="estab-daily-earnings-card"
            className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 flex items-center justify-between gap-4"
          >
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 m-0">
                Ganhos do dia
              </p>
              <p
                data-testid="estab-daily-earnings-value"
                className="font-display text-2xl sm:text-3xl font-extrabold text-white m-0 mt-1"
              >
                {formatBRL(todayEarnings)}
              </p>
              <p className="text-[11px] text-zinc-500 m-0 mt-1">
                Soma real de pedidos confirmados e pagos hoje
              </p>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-[#00E676]/15 border border-[#00E676]/30 text-[#00E676] flex items-center justify-center shrink-0">
              <DollarSign size={22} />
            </div>
          </section>
        )}

        {/* Card "Solicitações de Entregadores" + status de entregadores Online agora (gestao, gerencia, colaborador) */}
        {canOperateOrders && resolveDispatchCategory(establishment?.categoria_principal) && (
          <section className="space-y-2.5">
            <div
              data-testid="estab-online-drivers-pill"
              className="rounded-xl bg-[#121215] border border-zinc-800 px-3.5 py-2.5 flex items-center justify-between text-xs"
            >
              <div className="flex items-center gap-2 text-zinc-300">
                <Users size={14} className="text-[#00E676]" />
                <span>Entregadores próprios online agora</span>
              </div>
              <span className="font-mono font-extrabold text-[#00E676]">
                {onlineDrivers.length} online
              </span>
            </div>

            {pendingDrivers.length > 0 && (
              <div
                data-testid="estab-driver-requests-card"
                className="rounded-2xl bg-[#121215] border border-amber-500/40 p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <UserCheck size={16} className="text-amber-300" />
                    <h2 className="font-display text-xs font-extrabold uppercase tracking-wider text-amber-200 m-0">
                      Solicitações de Entregadores ({pendingDrivers.length})
                    </h2>
                  </div>
                </div>
                <div className="space-y-2">
                  {pendingDrivers.map((req) => {
                    const isBusy = reviewingVinculoId === req.vinculo_id;
                    return (
                      <div
                        key={req.vinculo_id}
                        data-testid={`estab-driver-request-${req.vinculo_id}`}
                        className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white m-0 truncate">
                            {req.entregador_nome}
                          </p>
                          {req.entregador_telefone && (
                            <p className="text-[11px] text-zinc-400 m-0">{req.entregador_telefone}</p>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            data-testid={`estab-approve-driver-${req.vinculo_id}`}
                            disabled={isBusy}
                            onClick={() => void handleReviewDriverLink(req.vinculo_id, "approved")}
                            className="h-8 px-2.5 rounded-lg bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <Check size={12} />
                            <span>Aprovar</span>
                          </button>
                          <button
                            type="button"
                            data-testid={`estab-reject-driver-${req.vinculo_id}`}
                            disabled={isBusy}
                            onClick={() => void handleReviewDriverLink(req.vinculo_id, "rejected")}
                            className="h-8 px-2.5 rounded-lg bg-zinc-900 hover:bg-rose-500/15 border border-zinc-700 hover:border-rose-500/40 text-zinc-300 hover:text-rose-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <X size={12} />
                            <span>Recusar</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        )}

        {/* 4 Abas de Pedidos na ORDEM EXATA: Fila -> Prontas -> Entrega -> Finalizados */}
        <section className="space-y-3">
          <div
            role="tablist"
            data-testid="estab-orders-tablist"
            className="grid grid-cols-4 gap-1 rounded-2xl bg-[#121215] border border-zinc-800 p-1.5"
          >
            {(
              [
                { key: "fila", label: "Fila", count: queueOrders.length },
                { key: "prontas", label: "Prontas", count: readyOrders.length },
                { key: "entrega", label: "Entrega", count: deliveryOrders.length },
                { key: "finalizados", label: "Finalizados", count: completedOrders.length },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`estab-orders-tab-${tab.key}`}
                  onClick={() => setActiveTab(tab.key)}
                  className={`rounded-xl px-1.5 py-2.5 flex flex-col items-center justify-between gap-1 text-[11px] font-bold leading-tight text-center transition-colors cursor-pointer border ${
                    active
                      ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                      : "bg-transparent text-zinc-400 border-transparent hover:text-zinc-200"
                  }`}
                >
                  <span className="block text-[11px] leading-tight text-center whitespace-normal break-words">
                    {tab.label}
                  </span>
                  <span
                    className={`inline-block px-1.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                      active
                        ? "bg-[#09090B]/15 text-[#09090B]"
                        : "bg-zinc-900 text-zinc-300"
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {loading ? (
            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-8 flex items-center justify-center gap-2 text-xs text-zinc-400">
              <Loader2 size={16} className="animate-spin text-[#00E676]" />
              <span>Carregando pedidos do estabelecimento...</span>
            </div>
          ) : currentTabOrders.length === 0 ? (
            <div
              data-testid={`estab-orders-empty-${activeTab}`}
              className="rounded-2xl bg-[#121215] border border-dashed border-zinc-800 p-8 text-center space-y-2"
            >
              {activeTab === "fila" && <Clock size={26} className="text-zinc-500 mx-auto" />}
              {activeTab === "prontas" && <Package size={26} className="text-zinc-500 mx-auto" />}
              {activeTab === "entrega" && <Truck size={26} className="text-zinc-500 mx-auto" />}
              {activeTab === "finalizados" && (
                <CheckCircle2 size={26} className="text-zinc-500 mx-auto" />
              )}
              <p className="text-sm font-bold text-white m-0">
                {activeTab === "fila"
                  ? "Nenhum pedido na fila"
                  : activeTab === "prontas"
                    ? "Nenhum pedido pronto aguardando"
                    : activeTab === "entrega"
                      ? "Nenhum pedido em entrega"
                      : "Nenhum pedido finalizado ainda"}
              </p>
              <p className="text-xs text-zinc-400 m-0">
                {activeTab === "fila"
                  ? "Quando novos pedidos chegarem para sua loja, eles aparecerão aqui."
                  : activeTab === "prontas"
                    ? "Pedidos prontos para retirada ou aguardando aceite do entregador aparecerão aqui."
                    : activeTab === "entrega"
                      ? "Pedidos que já saíram para entrega aparecerão nesta aba."
                      : "O histórico de pedidos entregues e concluídos aparecerá aqui."}
              </p>
            </div>
          ) : (
            <div className="space-y-3" data-testid={`estab-orders-list-${activeTab}`}>
              {currentTabOrders.map((order) => {
                const isDelivery = order.modalidade === "entrega" || order.modalidade === "delivery";
                const isPaid = isEstablishmentOrderPaid(order);
                const busy = updatingOrderId === order.id;
                const isHighlighted = highlightedOrderId === order.id;
                const selectedDriverId =
                  order.entregador_user_id ||
                  selectedDriverByOrder[order.id] ||
                  onlineDrivers[0]?.entregador_user_id ||
                  "";
                const selectedDriverName =
                  (order.entregador_user_id && order.entregador_nome) ||
                  onlineDrivers.find((d) => d.entregador_user_id === selectedDriverId)
                    ?.entregador_nome ||
                  onlineDrivers[0]?.entregador_nome ||
                  "Entregador";

                return (
                  <article
                    key={order.id}
                    data-testid={`estab-order-card-${order.id}`}
                    data-highlighted={isHighlighted ? "true" : "false"}
                    className={`rounded-2xl bg-[#121215] border p-4 space-y-3 transition-all ${
                      isHighlighted
                        ? "border-[#00E676] ring-2 ring-[#00E676]/35 shadow-[0_0_24px_rgba(0,230,118,0.18)]"
                        : !isPaid && activeTab === "fila"
                          ? "border-amber-500/40"
                          : "border-zinc-800"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Package size={15} className="text-[#00E676] shrink-0" />
                          <span className="text-xs font-mono font-bold text-white">
                            Pedido #{order.id.slice(0, 8).toUpperCase()}
                          </span>
                          {isPaid ? (
                            <span
                              data-testid={`estab-order-paid-badge-${order.id}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#00E676]/15 border border-[#00E676]/40 text-[10px] font-extrabold text-[#00E676]"
                            >
                              ✓ PAGO
                            </span>
                          ) : (
                            <span
                              data-testid={`estab-order-unpaid-badge-${order.id}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/45 text-[10px] font-extrabold text-amber-300"
                            >
                              ⏳ AGUARDANDO PAGAMENTO
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-zinc-400 m-0 mt-1">
                          {isDelivery ? "Entrega" : "Retirada no balcão"} •{" "}
                          {formatOrderStatusPtBr(order.status)} •{" "}
                          {new Date(order.created_at).toLocaleTimeString("pt-BR", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                          {order.previsao_retirada_minutos ? (
                            <span className="ml-1.5 text-[#00E676] font-bold">
                              · Retirada ~{order.previsao_retirada_minutos} min
                            </span>
                          ) : null}
                        </p>
                      </div>
                      <span className="font-display text-sm font-extrabold text-[#00E676] shrink-0">
                        {formatBRL(order.total)}
                      </span>
                    </div>

                    {!isPaid && activeTab === "fila" && (
                      <div
                        data-testid={`estab-order-unpaid-guard-${order.id}`}
                        className="rounded-xl bg-amber-500/10 border border-amber-500/35 px-3 py-2 flex items-center gap-2 text-[11px] font-semibold text-amber-200"
                      >
                        <Clock size={13} className="text-amber-400 shrink-0" />
                        <span>
                          Aguardando pagamento confirmado para iniciar preparo ou despacho.
                        </span>
                      </div>
                    )}

                    {Array.isArray(order.adega_pedido_itens) && order.adega_pedido_itens.length > 0 && (
                      <div className="space-y-1 rounded-xl bg-[#09090B] border border-zinc-800/80 px-3 py-2">
                        {order.adega_pedido_itens.map((it) => (
                          <div
                            key={it.id}
                            className="flex items-center justify-between gap-2 text-xs text-zinc-200"
                          >
                            <span className="truncate">
                              {it.quantidade}x {it.nome_snapshot}
                            </span>
                            {it.temperatura === "gelada" && (
                              <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-400/40 text-[10px] font-extrabold text-sky-300 shrink-0">
                                ❄️ Gelada
                              </span>
                            )}
                            {it.temperatura === "natural" && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/40 text-[10px] font-extrabold text-amber-300 shrink-0">
                                🌡️ Natural
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {order.observacoes && (
                      <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-xs text-amber-200">
                        <strong className="text-amber-300">Obs.:</strong> {order.observacoes}
                      </div>
                    )}

                    {isDelivery && order.endereco_entrega && (
                      <div className="rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2 flex items-start gap-2 text-xs text-zinc-300">
                        <MapPin size={14} className="text-[#00E676] shrink-0 mt-0.5" />
                        <span>{order.endereco_entrega}</span>
                      </div>
                    )}

                    {/* Bloco de Designação de Entregador Próprio (somente em Prontas e Entrega; Fila fica enxuta com Iniciar Preparo) */}
                    {isDelivery &&
                      (activeTab === "prontas" || activeTab === "entrega") &&
                      canOperateOrders &&
                      resolveDispatchCategory(establishment?.categoria_principal) && (
                        <div
                          data-testid={`estab-order-dispatch-${order.id}`}
                          className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-bold uppercase tracking-wider text-zinc-400">
                              Despacho de Entrega
                            </span>
                            <span className="font-mono font-bold text-[#00E676]">
                              Frete: {formatBRL(order.entregador_frete_valor ?? order.taxa_entrega)}
                            </span>
                          </div>

                          {order.entregador_user_id && swappingOrderId !== order.id ? (
                            <div className="space-y-2">
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span
                                  data-testid={`estab-assigned-driver-badge-${order.id}`}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#00E676]/15 border border-[#00E676]/35 text-[11px] font-bold text-[#00E676]"
                                >
                                  <UserCheck size={12} />
                                  <span>
                                    {order.entregador_nome || "Entregador"} ·{" "}
                                    {order.entregador_assignment_status === "in_route"
                                      ? "Em rota"
                                      : "Designado"}
                                  </span>
                                </span>
                              </div>
                              <div className="flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  data-testid={`estab-swap-driver-btn-${order.id}`}
                                  disabled={busy}
                                  onClick={() => setSwappingOrderId(order.id)}
                                  className="flex-1 h-8 px-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[11px] font-bold cursor-pointer"
                                >
                                  Trocar Entregador
                                </button>
                                <button
                                  type="button"
                                  data-testid={`estab-cancel-driver-btn-${order.id}`}
                                  disabled={busy}
                                  onClick={() => setCancelTargetOrder(order)}
                                  className="flex-1 h-8 px-2.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/35 text-rose-300 text-[11px] font-bold cursor-pointer"
                                >
                                  Cancelar Designação
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-2">
                              {onlineDrivers.length > 0 ? (
                                <div
                                  data-testid={`estab-dispatch-controls-${order.id}`}
                                  className="flex flex-col sm:flex-row sm:items-center gap-2"
                                >
                                  <select
                                    aria-label={`Selecionar entregador para pedido ${order.id}`}
                                    data-testid={`estab-assign-driver-select-${order.id}`}
                                    disabled={!isPaid || busy}
                                    value={
                                      selectedDriverByOrder[order.id] ??
                                      onlineDrivers[0]?.entregador_user_id ??
                                      ""
                                    }
                                    onChange={(e) =>
                                      setSelectedDriverByOrder((prev) => ({
                                        ...prev,
                                        [order.id]: e.target.value,
                                      }))
                                    }
                                    className="w-full sm:flex-1 min-w-0 h-9 px-2.5 rounded-lg bg-[#121215] border border-zinc-700 text-xs text-white outline-none disabled:opacity-50"
                                  >
                                    {onlineDrivers.map((d) => (
                                      <option key={d.entregador_user_id} value={d.entregador_user_id}>
                                        {d.entregador_nome} (Online)
                                      </option>
                                    ))}
                                  </select>
                                  <button
                                    type="button"
                                    data-testid={`estab-assign-driver-btn-${order.id}`}
                                    disabled={!isPaid || busy}
                                    onClick={() => {
                                      const chosen =
                                        selectedDriverByOrder[order.id] ??
                                        onlineDrivers[0]?.entregador_user_id;
                                      if (chosen) void handleAssignDriver(order, chosen);
                                    }}
                                    className="w-full sm:w-auto shrink-0 h-9 px-3 rounded-lg bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-[11px] font-extrabold whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                  >
                                    Designar Entregador
                                  </button>
                                </div>
                              ) : (
                                <p className="text-[11px] text-zinc-500 m-0">
                                  Nenhum entregador próprio online no momento.
                                </p>
                              )}

                              {swappingOrderId === order.id && (
                                <button
                                  type="button"
                                  onClick={() => setSwappingOrderId(null)}
                                  className="text-[11px] text-zinc-400 hover:text-white underline bg-transparent border-0 cursor-pointer p-0"
                                >
                                  Manter entregador atual
                                </button>
                              )}
                            </div>
                          )}

                          {SHOW_MOTOTAXI_DISPATCH_CTA && (
                            <button
                              type="button"
                              data-testid={`estab-call-mototaxi-${order.id}`}
                              disabled={!isPaid || busy}
                              onClick={() =>
                                navigate(
                                  `/app/mototaxi?mode=entrega&destino=${encodeURIComponent(
                                    order.endereco_entrega || "",
                                  )}`,
                                )
                              }
                              className="w-full h-9 px-3 rounded-xl bg-[#121215] hover:bg-zinc-900 border border-[#00E676]/45 text-[#00E676] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              <Bike size={14} />
                              <span>Chamar Mototaxista UBT</span>
                            </button>
                          )}
                        </div>
                      )}

                    {activeTab === "fila" && canOperateOrders && (
                      <div className="space-y-2">
                        <button
                          type="button"
                          data-testid={`estab-start-prep-btn-${order.id}`}
                          disabled={!isPaid || busy}
                          onClick={() => setPrepModalOrder(order)}
                          className="w-full h-10 px-3 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          {order.status === "preparing"
                            ? "Ver Comanda & Despachar"
                            : "Iniciar Preparo"}
                        </button>
                      </div>
                    )}

                    {activeTab === "prontas" && canOperateOrders && (
                      <div className="flex flex-wrap gap-2">
                        {!isDelivery ? (
                          <button
                            type="button"
                            data-testid={`estab-complete-pickup-btn-${order.id}`}
                            disabled={busy}
                            onClick={() => void handleAdvanceOrder(order, "completed")}
                            className="flex-1 h-9 px-3 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold cursor-pointer disabled:opacity-50"
                          >
                            Finalizar Retirada
                          </button>
                        ) : (
                          <button
                            type="button"
                            data-testid={`estab-dispatch-from-prontas-btn-${order.id}`}
                            disabled={busy}
                            onClick={() =>
                              selectedDriverId
                                ? void handleDispatchToDriver(order, selectedDriverId)
                                : void handleAdvanceOrder(order, "out_for_delivery")
                            }
                            className="flex-1 h-9 px-3 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold cursor-pointer disabled:opacity-50"
                          >
                            Confirmar Saída p/ Entrega
                          </button>
                        )}
                      </div>
                    )}

                    {activeTab === "entrega" && canOperateOrders && (
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          data-testid={`estab-complete-order-btn-${order.id}`}
                          disabled={busy}
                          onClick={() => {
                            const dispatchCat = resolveDispatchCategory(
                              establishment?.categoria_principal,
                            );
                            if (isDelivery && dispatchCat) {
                              setPinErrorMsg(null);
                              setPinTargetOrder(order);
                            } else {
                              void handleAdvanceOrder(order, "completed");
                            }
                          }}
                          className="flex-1 h-9 px-3 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold cursor-pointer disabled:opacity-50"
                        >
                          {isDelivery ? "Confirmar Entrega (PIN)" : "Finalizar Retirada"}
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Modal de 2 etapas: Comanda Completa -> Retirada/Entrega */}
      <EstabelecimentoPrepDispatchModal
        open={Boolean(prepModalOrder)}
        order={prepModalOrder}
        storeName={displayName}
        onlineDrivers={onlineDrivers}
        submitting={Boolean(prepModalOrder && updatingOrderId === prepModalOrder.id)}
        onClose={() => setPrepModalOrder(null)}
        onConfirmStep1StartPrep={handleModalStep1StartPrep}
        onConfirmPickupEstimate={handleModalConfirmPickupEstimate}
        onSelectDeliveryDriver={handleModalSelectDeliveryDriver}
        onOwnStoreDelivery={handleModalOwnStoreDelivery}
      />

      {/* Modal de confirmação de PIN de 4 dígitos para entrega própria */}
      <DeliveryPinConfirmModal
        isOpen={Boolean(pinTargetOrder)}
        orderLabel={
          pinTargetOrder
            ? `Pedido #${pinTargetOrder.id.slice(0, 8).toUpperCase()}`
            : undefined
        }
        addressLabel={pinTargetOrder?.endereco_entrega || null}
        submitting={Boolean(pinTargetOrder && updatingOrderId === pinTargetOrder.id)}
        errorMessage={pinErrorMsg}
        onClose={() => {
          setPinTargetOrder(null);
          setPinErrorMsg(null);
        }}
        onConfirmPin={(pin) => {
          if (pinTargetOrder) {
            void handleCompleteDeliveryWithPin(pinTargetOrder, pin);
          }
        }}
      />

      {/* Modal de confirmação Dark Gamer/Bet: Cancelar Designação (zero window.confirm) */}
      {cancelTargetOrder && (
        <div
          data-testid="estab-cancel-dispatch-modal"
          className="fixed inset-0 z-[2000] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-[#121215] border border-rose-500/40 p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-400 flex items-center justify-center shrink-0">
                <AlertTriangle size={18} />
              </div>
              <div>
                <h3 className="font-display text-base font-extrabold text-white m-0">
                  Cancelar designação?
                </h3>
                <p className="text-xs text-zinc-400 m-0 mt-1">
                  O pedido #{cancelTargetOrder.id.slice(0, 8).toUpperCase()} não será cancelado para o cliente — ficará disponível para outro entregador ou Mototaxista UBT.
                </p>
              </div>
            </div>
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                disabled={cancellingDispatch}
                onClick={() => setCancelTargetOrder(null)}
                className="h-9 px-4 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-bold text-zinc-300 cursor-pointer"
              >
                Voltar
              </button>
              <button
                type="button"
                data-testid="estab-confirm-cancel-dispatch-btn"
                disabled={cancellingDispatch}
                onClick={() => void handleConfirmCancelDispatch()}
                className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 border-0 text-xs font-extrabold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {cancellingDispatch && <Loader2 size={13} className="animate-spin" />}
                <span>Confirmar Cancelamento</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
