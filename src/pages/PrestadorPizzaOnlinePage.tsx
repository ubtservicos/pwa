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
  Package,
  Pizza,
  Power,
  RefreshCw,
  Store,
  Truck,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useAccessContext } from "@/hooks/useAccessContext";
import { isEntregadorOnlyAccount } from "@/lib/accessControl";
import { PIZZA_TAMANHOS, formatBrl, type PizzaTamanhoKey } from "@/lib/pizzasCatalog";
import { resolveOperationalProviderScope } from "@/lib/establishmentProviderScope";
import { EntregadorMultiStorePanel } from "@/components/entregador/EntregadorMultiStorePanel";

interface PizzaProfileState {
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
  tempo_medio_preparo_min: number;
  permite_meio_a_meio: boolean;
  tamanhos_ativos: PizzaTamanhoKey[];
}

interface PizzaOrderItemRow {
  id: string;
  tipo_item: "pizza" | "bebida";
  tamanho: string | null;
  is_meio_a_meio: boolean;
  sabor_1_nome: string;
  sabor_2_nome: string | null;
  borda_nome: string | null;
  quantidade: number;
  subtotal: number;
}

interface PizzaOrderRow {
  id: string;
  modalidade: "entrega" | "retirada";
  endereco_entrega: string | null;
  delivery_lat: number | null;
  delivery_lng: number | null;
  subtotal: number;
  taxa_entrega: number;
  total: number;
  status: string;
  payment_status: string;
  created_at: string;
  pizza_pedido_itens?: PizzaOrderItemRow[];
}

export interface PrestadorPizzaOnlinePageProps {
  forceEntregadorMode?: boolean;
}

export default function PrestadorPizzaOnlinePage({
  forceEntregadorMode,
}: PrestadorPizzaOnlinePageProps = {}) {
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
    return <EntregadorMultiStorePanel categoria="pizzas" />;
  }

  return <PrestadorPizzaStoreOnlineInner />;
}

function PrestadorPizzaStoreOnlineInner() {
  const navigate = useNavigate();
  const user = useCurrentUser();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [profile, setProfile] = useState<PizzaProfileState>({
    nome_fantasia: "Minha Pizzaria",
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
    tempo_medio_preparo_min: 40,
    permite_meio_a_meio: true,
    tamanhos_ativos: ["broto", "media", "grande", "familia"],
  });
  const [taxaInput, setTaxaInput] = useState("0,00");
  const [tempoInput, setTempoInput] = useState("40");
  const [orders, setOrders] = useState<PizzaOrderRow[]>([]);
  const [effectiveProviderUid, setEffectiveProviderUid] = useState<string | null>(null);

  const paidPizzaOrderIds = useMemo(
    () =>
      orders
        .filter((o) => String(o.payment_status || "").toLowerCase() === "paid")
        .map((o) => `pizza:${o.id}`),
    [orders],
  );
  useProviderNewOrderAlert(paidPizzaOrderIds, !loading, "Novo pedido de Pizza");

  const loadData = useCallback(async () => {
    if (!user?.uid) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const scope = await resolveOperationalProviderScope(user.uid, "pizzas");
      const targetUid = scope.providerUid || user.uid;
      setEffectiveProviderUid(targetUid);

      const [profRes, ordersRes] = await Promise.all([
        supabase
          .from("prestador_pizza")
          .select(
            "nome_fantasia, rua, numero, bairro, cidade, latitude, longitude, online, aceita_entrega, aceita_retirada, taxa_entrega, aviso_frete_ativo, tempo_medio_preparo_min, permite_meio_a_meio, tamanhos_ativos",
          )
          .eq("user_id", targetUid)
          .maybeSingle(),
        supabase
          .from("pizza_pedidos")
          .select(
            "id, modalidade, endereco_entrega, delivery_lat, delivery_lng, subtotal, taxa_entrega, total, status, payment_status, created_at, pizza_pedido_itens(id, tipo_item, tamanho, is_meio_a_meio, sabor_1_nome, sabor_2_nome, borda_nome, quantidade, subtotal)",
          )
          .eq("prestador_id", targetUid)
          .in("status", ["pending", "confirmed", "preparing", "out_for_delivery", "ready_for_pickup"])
          .order("created_at", { ascending: false }),
      ]);

      if (profRes.data) {
        const d = profRes.data as any;
        const resolved: PizzaProfileState = {
          nome_fantasia: d.nome_fantasia || user.name || "Minha Pizzaria",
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
          tempo_medio_preparo_min: Number(d.tempo_medio_preparo_min || 40),
          permite_meio_a_meio: d.permite_meio_a_meio !== false,
          tamanhos_ativos:
            Array.isArray(d.tamanhos_ativos) && d.tamanhos_ativos.length > 0
              ? (d.tamanhos_ativos as PizzaTamanhoKey[])
              : ["broto", "media", "grande", "familia"],
        };
        setProfile(resolved);
        setTaxaInput(resolved.taxa_entrega.toFixed(2).replace(".", ","));
        setTempoInput(String(resolved.tempo_medio_preparo_min));
      }

      if (Array.isArray(ordersRes.data)) {
        setOrders(ordersRes.data as PizzaOrderRow[]);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao carregar painel da Pizzaria.");
    } finally {
      setLoading(false);
    }
  }, [user?.uid, user?.name]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const persistSettings = async (patch: Partial<PizzaProfileState>) => {
    if (!user?.uid) return;
    const next: PizzaProfileState = { ...profile, ...patch };
    if (!next.aceita_entrega && !next.aceita_retirada) {
      setErrorMsg("Mantenha pelo menos uma modalidade ativa (Entrega ou Retirada no balcão).");
      return;
    }
    if (next.tamanhos_ativos.length === 0) {
      setErrorMsg("Mantenha ao menos um tamanho de pizza ativo.");
      return;
    }

    setErrorMsg(null);
    setFeedback(null);
    setSaving(true);
    setProfile(next);

    try {
      const { error } = await supabase
        .from("prestador_pizza")
        .update({
          online: next.online,
          aceita_entrega: next.aceita_entrega,
          aceita_retirada: next.aceita_retirada,
          taxa_entrega: Number(next.taxa_entrega || 0),
          aviso_frete_ativo: true,
          tempo_medio_preparo_min: Number(next.tempo_medio_preparo_min || 40),
          permite_meio_a_meio: next.permite_meio_a_meio,
          tamanhos_ativos: next.tamanhos_ativos,
          updated_at: new Date().toISOString(),
        })
        .eq("user_id", effectiveProviderUid || user.uid);
      if (error) throw error;
      setFeedback("Configurações da pizzaria salvas ✓");
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao salvar configurações da pizzaria.");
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

  const handleSaveTempo = () => {
    const parsed = Math.round(Number(tempoInput.trim()));
    if (!Number.isFinite(parsed) || parsed < 5 || parsed > 180) {
      setErrorMsg("Informe um tempo médio entre 5 e 180 minutos.");
      return;
    }
    void persistSettings({ tempo_medio_preparo_min: parsed });
  };

  const toggleTamanho = (key: PizzaTamanhoKey) => {
    const exists = profile.tamanhos_ativos.includes(key);
    const next = exists
      ? profile.tamanhos_ativos.filter((t) => t !== key)
      : [...profile.tamanhos_ativos, key];
    void persistSettings({ tamanhos_ativos: next });
  };

  const handleCallMototaxiEntrega = (order?: PizzaOrderRow) => {
    const pickupAddress = [profile.rua, profile.numero, profile.bairro, profile.cidade]
      .filter(Boolean)
      .join(", ");

    navigate("/app/mototaxi?modo=entrega", {
      state: {
        modo: "entrega",
        source: "pizzas",
        pizzaPedidoId: order?.id ?? null,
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
      data-testid="prestador-pizza-online-page"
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
                <Pizza size={15} className="text-[#00E676] shrink-0" />
                <h1 className="font-sans text-lg font-bold text-white m-0 truncate">
                  {profile.nome_fantasia}
                </h1>
              </div>
              <p className="text-xs text-zinc-400 m-0">Painel Operacional da Pizzaria</p>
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

        {/* Status Online / Offline */}
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 flex items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400 block">
              Status da Pizzaria
            </span>
            <p className="text-base font-bold m-0 text-white">
              {profile.online ? "Forno ligado e recebendo pedidos" : "Fechada (Offline)"}
            </p>
          </div>
          <button
            type="button"
            data-testid="pizza-online-toggle"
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

        {/* Entrega & Retirada */}
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4">
          <h2 className="font-sans text-sm font-bold text-white m-0">
            Operação de Entrega &amp; Retirada
          </h2>

          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#09090B] border border-zinc-800">
            <button
              type="button"
              data-testid="pizza-mode-entregas"
              disabled={saving}
              onClick={() => void persistSettings({ aceita_entrega: true })}
              className={`py-2.5 px-3 rounded-lg text-xs font-bold border-0 flex items-center justify-center gap-1.5 cursor-pointer ${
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
              data-testid="pizza-mode-somente-retirada"
              disabled={saving}
              onClick={() =>
                void persistSettings({ aceita_entrega: false, aceita_retirada: true })
              }
              className={`py-2.5 px-3 rounded-lg text-xs font-bold border-0 flex items-center justify-center gap-1.5 cursor-pointer ${
                !isDeliveryActive
                  ? "bg-amber-400 text-[#09090B]"
                  : "bg-transparent text-zinc-400 hover:text-white"
              }`}
            >
              <Store size={14} />
              <span>Somente Retirada no Local</span>
            </button>
          </div>

          <div className="space-y-3 pt-1">
            <label className="flex items-start gap-3 rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 cursor-pointer">
              <input
                data-testid="pizza-check-entrega"
                type="checkbox"
                checked={profile.aceita_entrega}
                onChange={(e) => void persistSettings({ aceita_entrega: e.target.checked })}
                className="accent-[#00E676] w-4 h-4 mt-0.5"
              />
              <div className="flex-1">
                <span className="text-xs font-bold text-white block">Entrega</span>
                <span className="text-[11px] text-zinc-400">
                  Realizar entregas nos bairros atendidos ou via mototaxista UBT.
                </span>
              </div>
            </label>

            {profile.aceita_entrega && (
              <div className="rounded-xl bg-[#09090B] border border-[#00E676]/30 p-3.5 space-y-2.5">
                <div className="flex items-end gap-2">
                  <label className="flex-1 space-y-1">
                    <span className="text-xs font-bold text-zinc-300">Valor do Frete (R$)</span>
                    <input
                      data-testid="pizza-taxa-entrega-input"
                      type="text"
                      inputMode="decimal"
                      value={taxaInput}
                      onChange={(e) => setTaxaInput(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-[#121215] border border-zinc-700 focus:border-[#00E676] text-sm font-mono text-white outline-none"
                    />
                  </label>
                  <button
                    type="button"
                    data-testid="pizza-save-taxa-btn"
                    disabled={saving}
                    onClick={handleSaveTaxa}
                    className="px-4 py-2 rounded-lg bg-[#00E676] text-[#09090B] border-0 text-xs font-extrabold cursor-pointer"
                  >
                    Salvar
                  </button>
                </div>
                <p className="text-[11px] text-amber-300 m-0 leading-relaxed">
                  Aviso ativo: o cliente será avisado sobre o acréscimo de frete (
                  {formatBrl(profile.taxa_entrega)}) antes de confirmar o pedido.
                </p>
              </div>
            )}

            <label className="flex items-start gap-3 rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 cursor-pointer">
              <input
                data-testid="pizza-check-retirada"
                type="checkbox"
                checked={profile.aceita_retirada}
                onChange={(e) => void persistSettings({ aceita_retirada: e.target.checked })}
                className="accent-[#00E676] w-4 h-4 mt-0.5"
              />
              <div className="flex-1">
                <span className="text-xs font-bold text-white block">Retirada no balcão</span>
                <span className="text-[11px] text-zinc-400">
                  O cliente retira a pizza quentinha diretamente no balcão da pizzaria.
                </span>
              </div>
            </label>
          </div>
        </div>

        {/* Regras da Pizzaria: Meio a Meio, Tamanhos e Tempo Médio */}
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4">
          <h2 className="font-sans text-sm font-bold text-white m-0">
            Regras de Pizza &amp; Preparo
          </h2>

          <label className="flex items-start gap-3 rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 cursor-pointer">
            <input
              data-testid="pizza-check-meio-a-meio"
              type="checkbox"
              checked={profile.permite_meio_a_meio}
              onChange={(e) => void persistSettings({ permite_meio_a_meio: e.target.checked })}
              className="accent-[#00E676] w-4 h-4 mt-0.5"
            />
            <div className="flex-1">
              <span className="text-xs font-bold text-white block">
                Aceitar Pizza Meio a Meio (2 sabores)
              </span>
              <span className="text-[11px] text-zinc-400">
                Regra UBT: em pedidos Meio a Meio, o maior valor entre as metades sempre predomina.
              </span>
            </div>
          </label>

          <div className="space-y-2">
            <span className="text-xs font-bold text-zinc-300 block">Tamanhos Ativos</span>
            <div className="grid grid-cols-2 gap-2">
              {PIZZA_TAMANHOS.map((tam) => {
                const active = profile.tamanhos_ativos.includes(tam.key);
                return (
                  <button
                    key={tam.key}
                    type="button"
                    data-testid={`pizza-size-toggle-${tam.key}`}
                    onClick={() => toggleTamanho(tam.key)}
                    className={`py-2.5 px-3 rounded-xl text-xs font-bold border cursor-pointer text-left flex items-center justify-between ${
                      active
                        ? "bg-[#00E676]/15 border-[#00E676] text-[#00E676]"
                        : "bg-[#09090B] border-zinc-800 text-zinc-500"
                    }`}
                  >
                    <span>{tam.label}</span>
                    <span className="text-[10px] font-mono opacity-80">{tam.fatias} fatias</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-end gap-2">
            <label className="flex-1 space-y-1">
              <span className="text-xs font-bold text-zinc-300 inline-flex items-center gap-1">
                <Clock size={12} className="text-[#00E676]" />
                Tempo médio de preparo (min)
              </span>
              <input
                data-testid="pizza-tempo-preparo-input"
                type="number"
                min={5}
                max={180}
                value={tempoInput}
                onChange={(e) => setTempoInput(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#09090B] border border-zinc-700 focus:border-[#00E676] text-sm font-mono text-white outline-none"
              />
            </label>
            <button
              type="button"
              data-testid="pizza-save-tempo-btn"
              disabled={saving}
              onClick={handleSaveTempo}
              className="px-4 py-2 rounded-lg bg-[#00E676] text-[#09090B] border-0 text-xs font-extrabold cursor-pointer"
            >
              Salvar
            </button>
          </div>
        </div>

        {/* Ações Rápidas */}
        <div className="grid grid-cols-1 gap-3">
          <button
            type="button"
            data-testid="pizza-goto-cardapio-btn"
            onClick={() => navigate("/app/prestador/pizzas/cardapio")}
            className="w-full py-3.5 px-4 rounded-2xl bg-[#121215] hover:bg-[#18181B] border border-zinc-800 hover:border-[#00E676]/45 text-white text-sm font-bold flex items-center justify-between cursor-pointer"
          >
            <span className="inline-flex items-center gap-2.5">
              <BookOpen size={18} className="text-[#00E676]" />
              <span>Meu Cardápio &amp; Preços</span>
            </span>
            <span className="text-xs font-mono text-[#00E676]">Gerenciar →</span>
          </button>

          <button
            type="button"
            data-testid="pizza-call-mototaxi-btn"
            onClick={() => handleCallMototaxiEntrega()}
            className="w-full py-4 px-4 rounded-2xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer"
          >
            <Bike size={18} />
            <span>Chamar Mototaxista UBT para Entrega</span>
          </button>
        </div>

        {/* Pedidos Ativos */}
        <section className="space-y-3">
          <h2 className="font-sans text-sm font-bold text-white m-0">
            Pedidos Ativos ({orders.length})
          </h2>

          {loading ? (
            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 flex items-center justify-center gap-2 text-xs text-zinc-400">
              <Loader2 size={15} className="animate-spin text-[#00E676]" />
              <span>Verificando pedidos...</span>
            </div>
          ) : orders.length === 0 ? (
            <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 text-center space-y-1.5">
              <Package size={24} className="mx-auto text-zinc-600" />
              <p className="text-xs text-zinc-400 m-0">
                Nenhum pedido de pizza em andamento no momento.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {orders.map((order) => (
                <div
                  key={order.id}
                  data-testid={`pizza-order-card-${order.id}`}
                  className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2.5 py-0.5 rounded-full bg-[#00E676]/15 border border-[#00E676]/30 text-[10px] font-mono font-bold uppercase text-[#00E676]">
                      {order.modalidade === "entrega" ? "Entrega" : "Retirada"}
                    </span>
                    <span className="font-mono text-sm font-extrabold text-white">
                      {formatBrl(order.total)}
                    </span>
                  </div>

                  {/* Itens do pedido destacando Meio a Meio, tamanho e borda */}
                  {Array.isArray(order.pizza_pedido_itens) && order.pizza_pedido_itens.length > 0 && (
                    <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-1.5 text-xs">
                      {order.pizza_pedido_itens.map((it) => (
                        <div key={it.id} className="space-y-0.5">
                          <div className="flex items-center justify-between gap-2 text-white font-semibold">
                            <span>
                              {it.quantidade}x{" "}
                              {it.is_meio_a_meio && it.sabor_2_nome
                                ? `½ ${it.sabor_1_nome} + ½ ${it.sabor_2_nome}`
                                : it.sabor_1_nome}
                            </span>
                            <span className="font-mono text-[#00E676]">{formatBrl(it.subtotal)}</span>
                          </div>
                          <div className="text-[11px] text-zinc-400 flex flex-wrap gap-2">
                            {it.tamanho && <span className="uppercase">Tam: {it.tamanho}</span>}
                            {it.borda_nome && <span>• Borda: {it.borda_nome}</span>}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {order.modalidade === "entrega" && order.endereco_entrega && (
                    <p className="text-xs text-zinc-300 m-0 flex items-start gap-1.5">
                      <MapPin size={14} className="text-[#00E676] shrink-0 mt-0.5" />
                      <span>{order.endereco_entrega}</span>
                    </p>
                  )}

                  {order.modalidade === "entrega" && (
                    <button
                      type="button"
                      data-testid={`pizza-order-call-mototaxi-${order.id}`}
                      onClick={() => handleCallMototaxiEntrega(order)}
                      className="w-full py-2.5 px-3 rounded-xl bg-[#00E676]/15 hover:bg-[#00E676]/25 border border-[#00E676]/40 text-[#00E676] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Bike size={14} />
                      <span>Chamar Mototaxista UBT para Entrega</span>
                    </button>
                  )}

                  <div className="flex items-center justify-between text-[11px] text-zinc-500">
                    <span>Status: {order.status}</span>
                    <span className="inline-flex items-center gap-1 text-zinc-400">
                      <CheckCircle2 size={12} className="text-[#00E676]" />
                      {order.payment_status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
