import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Bike,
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
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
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

type OrderTabKey = "fila" | "entrega" | "finalizados";

interface EstablishmentOrderRow {
  id: string;
  modalidade: "entrega" | "retirada" | string;
  endereco_entrega: string | null;
  subtotal: number;
  taxa_entrega: number;
  total: number;
  status: string;
  payment_status: string;
  mototaxi_corrida_id?: string | null;
  created_at: string;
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
  const now = new Date();
  return (
    dt.getFullYear() === now.getFullYear() &&
    dt.getMonth() === now.getMonth() &&
    dt.getDate() === now.getDate()
  );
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
  const [loading, setLoading] = useState(true);
  const [togglingOpen, setTogglingOpen] = useState(false);
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<OrderTabKey>("fila");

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
        const { data: orderRows, error: ordErr } = await (supabase as any)
          .from(ordersTable)
          .select(
            "id, modalidade, endereco_entrega, subtotal, taxa_entrega, total, status, payment_status, mototaxi_corrida_id, created_at",
          )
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
    } catch (err: any) {
      console.error("[EstabelecimentoHomePage] Erro ao carregar:", err);
      toast.error(err?.message || "Não foi possível carregar os dados do estabelecimento.");
    } finally {
      setLoading(false);
    }
  }, [id, user?.uid]);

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

  const handleAdvanceOrder = async (order: EstablishmentOrderRow, nextStatus: string) => {
    const ordersTable = resolveOrdersTable(establishment?.categoria_principal);
    if (!ordersTable) return;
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
      toast.success("Status do pedido atualizado!");
    } catch (err: any) {
      toast.error(err?.message || "Erro ao atualizar status do pedido.");
    } finally {
      setUpdatingOrderId(null);
    }
  };

  // Classificação nas 3 abas na ORDEM EXATA: Fila -> Em entrega -> Finalizados
  const queueOrders = useMemo(
    () =>
      orders.filter((o) =>
        ["pending", "confirmed", "preparing"].includes(String(o.status || "").toLowerCase()),
      ),
    [orders],
  );

  const deliveryOrders = useMemo(
    () =>
      orders.filter((o) =>
        ["out_for_delivery", "ready_for_pickup"].includes(String(o.status || "").toLowerCase()),
      ),
    [orders],
  );

  const completedOrders = useMemo(
    () =>
      orders.filter((o) =>
        ["completed", "delivered"].includes(String(o.status || "").toLowerCase()),
      ),
    [orders],
  );

  // Ganhos do dia: soma real de pedidos confirmados/pagos de hoje (zero mocks)
  const todayEarnings = useMemo(() => {
    return orders
      .filter((o) => {
        if (!isSameLocalDay(o.created_at)) return false;
        const st = String(o.status || "").toLowerCase();
        if (st === "cancelled" || st === "canceled") return false;
        const pay = String(o.payment_status || "").toLowerCase();
        return pay === "paid" || ["confirmed", "preparing", "out_for_delivery", "ready_for_pickup", "completed", "delivered"].includes(st);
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
      : activeTab === "entrega"
        ? deliveryOrders
        : completedOrders;

  return (
    <div
      data-testid="estabelecimento-home-page"
      className="min-h-dvh bg-[#09090B] text-white font-sans px-5 pt-5 pb-32 pb-[calc(8rem+env(safe-area-inset-bottom))]"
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

        {/* 3 Abas de Pedidos na ORDEM EXATA: Fila -> Entrega -> Finalizados */}
        <section className="space-y-3">
          <div
            role="tablist"
            data-testid="estab-orders-tablist"
            className="grid grid-cols-3 gap-1.5 rounded-2xl bg-[#121215] border border-zinc-800 p-1.5"
          >
            {(
              [
                { key: "fila", label: "Fila", count: queueOrders.length },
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
              {activeTab === "entrega" && <Truck size={26} className="text-zinc-500 mx-auto" />}
              {activeTab === "finalizados" && (
                <CheckCircle2 size={26} className="text-zinc-500 mx-auto" />
              )}
              <p className="text-sm font-bold text-white m-0">
                {activeTab === "fila"
                  ? "Nenhum pedido na fila"
                  : activeTab === "entrega"
                    ? "Nenhum pedido em entrega"
                    : "Nenhum pedido finalizado ainda"}
              </p>
              <p className="text-xs text-zinc-400 m-0">
                {activeTab === "fila"
                  ? "Quando novos pedidos chegarem para sua loja, eles aparecerão aqui."
                  : activeTab === "entrega"
                    ? "Pedidos despachados ou aguardando retirada aparecerão nesta aba."
                    : "O histórico de pedidos entregues e concluídos aparecerá aqui."}
              </p>
            </div>
          ) : (
            <div className="space-y-3" data-testid={`estab-orders-list-${activeTab}`}>
              {currentTabOrders.map((order) => {
                const isDelivery = order.modalidade === "entrega" || order.modalidade === "delivery";
                const busy = updatingOrderId === order.id;
                return (
                  <article
                    key={order.id}
                    data-testid={`estab-order-card-${order.id}`}
                    className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <Package size={15} className="text-[#00E676]" />
                          <span className="text-xs font-mono font-bold text-white">
                            Pedido #{order.id.slice(0, 8).toUpperCase()}
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-400 m-0 mt-1">
                          {isDelivery ? "Entrega" : "Retirada no balcão"} •{" "}
                          {new Date(order.created_at).toLocaleTimeString("pt-BR", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </p>
                      </div>
                      <span className="font-display text-sm font-extrabold text-[#00E676]">
                        {formatBRL(order.total)}
                      </span>
                    </div>

                    {isDelivery && order.endereco_entrega && (
                      <div className="rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2 flex items-start gap-2 text-xs text-zinc-300">
                        <MapPin size={14} className="text-[#00E676] shrink-0 mt-0.5" />
                        <span>{order.endereco_entrega}</span>
                      </div>
                    )}

                    {activeTab === "fila" && canOperateOrders && (
                      <div className="flex flex-wrap gap-2">
                        {order.status !== "preparing" && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleAdvanceOrder(order, "preparing")}
                            className="flex-1 h-9 px-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
                          >
                            Iniciar Preparo
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void handleAdvanceOrder(
                              order,
                              isDelivery ? "out_for_delivery" : "ready_for_pickup",
                            )
                          }
                          className="flex-1 h-9 px-3 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold cursor-pointer disabled:opacity-50"
                        >
                          {isDelivery ? "Despachar Entrega" : "Pronto p/ Retirada"}
                        </button>
                      </div>
                    )}

                    {activeTab === "entrega" && canOperateOrders && (
                      <div className="flex flex-wrap gap-2">
                        {isDelivery && (
                          <button
                            type="button"
                            data-testid={`estab-call-mototaxi-${order.id}`}
                            onClick={() =>
                              navigate(
                                `/app/mototaxi?mode=entrega&destino=${encodeURIComponent(
                                  order.endereco_entrega || "",
                                )}`,
                              )
                            }
                            className="flex-1 h-9 px-3 rounded-xl bg-[#09090B] hover:bg-zinc-900 border border-[#00E676]/45 text-[#00E676] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Bike size={14} />
                            <span>Chamar Mototaxista UBT</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleAdvanceOrder(order, "completed")}
                          className="flex-1 h-9 px-3 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold cursor-pointer disabled:opacity-50"
                        >
                          Finalizar Pedido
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
    </div>
  );
}
