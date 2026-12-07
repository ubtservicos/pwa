import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  Crosshair,
  Loader2,
  MapPin,
  Minus,
  Pizza,
  Plus,
  ShoppingBag,
  Store,
  Trash2,
  Truck,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { PIZZA_TAMANHOS, formatBrl } from "@/lib/pizzasCatalog";
import {
  clearPizzaCart,
  formatPizzaStoreAddress,
  readPizzaCart,
  writePizzaCart,
  type PizzaCartState,
} from "@/lib/pizzaCart";
import { GpsAddressNumberModal } from "@/components/shared/GpsAddressNumberModal";
import { CheckoutPriceTransparencyCard } from "@/components/Payment/CheckoutPriceTransparencyCard";
import { useCheckoutFeeConfig } from "@/hooks/useCheckoutFeeConfig";
import {
  formatCanonicalAddressLine,
  useCanonicalUserPrefill,
} from "@/hooks/useCanonicalUserPrefill";

export default function PizzaCarrinhoPage() {
  const navigate = useNavigate();
  const user = useCurrentUser();
  const { creditCardFeePercent } = useCheckoutFeeConfig();
  const { prefill, syncCanonicalProfile } = useCanonicalUserPrefill(Boolean(user?.uid));

  const [cart, setCart] = useState<PizzaCartState | null>(() => readPizzaCart());
  const store = cart?.store ?? null;

  const defaultModalidade: "entrega" | "retirada" = useMemo(() => {
    if (!store) return "retirada";
    return store.aceita_entrega ? "entrega" : "retirada";
  }, [store]);

  const [modalidade, setModalidade] = useState<"entrega" | "retirada">(defaultModalidade);
  const [enderecoEntrega, setEnderecoEntrega] = useState("");
  const [observacoes, setObservacoes] = useState("");
  const [deliveryLat, setDeliveryLat] = useState<number | null>(null);
  const [deliveryLng, setDeliveryLng] = useState<number | null>(null);
  const [gpsModalOpen, setGpsModalOpen] = useState(false);
  const [gpsInitialAddress, setGpsInitialAddress] = useState("");
  const [locatingGps, setLocatingGps] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const savedLine = formatCanonicalAddressLine(prefill.address);
    if (savedLine) {
      setEnderecoEntrega((prev) => prev || savedLine);
    }
    if (prefill.address.latitude != null && prefill.address.longitude != null) {
      setDeliveryLat((prev) => prev ?? prefill.address.latitude);
      setDeliveryLng((prev) => prev ?? prefill.address.longitude);
    }
  }, [prefill.address]);

  const effectiveModalidade: "entrega" | "retirada" = useMemo(() => {
    if (!store) return modalidade;
    if (modalidade === "entrega" && !store.aceita_entrega) return "retirada";
    if (modalidade === "retirada" && !store.aceita_retirada) return "entrega";
    return modalidade;
  }, [store, modalidade]);

  const subtotal = useMemo(() => {
    if (!cart) return 0;
    return Number(
      cart.items
        .reduce((acc, it) => acc + Number(it.preco_unitario) * Number(it.quantidade), 0)
        .toFixed(2),
    );
  }, [cart]);

  const freteValue = useMemo(() => {
    if (!store || effectiveModalidade !== "entrega") return 0;
    return Number(store.taxa_entrega || 0);
  }, [store, effectiveModalidade]);

  const totalBase = useMemo(
    () => Number((subtotal + freteValue).toFixed(2)),
    [subtotal, freteValue],
  );

  const updateQty = (cartKey: string, delta: number) => {
    if (!cart) return;
    const nextItems = cart.items
      .map((it) =>
        it.cart_key === cartKey ? { ...it, quantidade: Math.max(0, it.quantidade + delta) } : it,
      )
      .filter((it) => it.quantidade > 0);
    const nextCart = nextItems.length > 0 ? { ...cart, items: nextItems } : null;
    setCart(nextCart);
    writePizzaCart(nextCart);
  };

  const handleOpenGps = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGpsInitialAddress(enderecoEntrega || "Ubatuba, SP");
      setGpsModalOpen(true);
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setDeliveryLat(pos.coords.latitude);
        setDeliveryLng(pos.coords.longitude);
        setGpsInitialAddress(enderecoEntrega || "Ubatuba, SP");
        setLocatingGps(false);
        setGpsModalOpen(true);
      },
      () => {
        setGpsInitialAddress(enderecoEntrega || "Ubatuba, SP");
        setLocatingGps(false);
        setGpsModalOpen(true);
      },
      { enableHighAccuracy: true, timeout: 6000 },
    );
  };

  const handleFinalizeOrder = async () => {
    if (!cart || !store || cart.items.length === 0) return;
    setErrorMsg(null);

    if (!user?.uid) {
      setErrorMsg("Faça login para finalizar o pedido.");
      return;
    }

    if (effectiveModalidade === "entrega" && !enderecoEntrega.trim()) {
      setErrorMsg("Informe o endereço de entrega com número antes de finalizar o pedido.");
      return;
    }

    setSubmitting(true);
    try {
      const { data: createdOrder, error: orderErr } = await supabase
        .from("pizza_pedidos")
        .insert({
          tomador_id: user.uid,
          prestador_id: store.user_id,
          modalidade: effectiveModalidade,
          endereco_entrega: effectiveModalidade === "entrega" ? enderecoEntrega.trim() : null,
          delivery_lat: effectiveModalidade === "entrega" ? deliveryLat : null,
          delivery_lng: effectiveModalidade === "entrega" ? deliveryLng : null,
          observacoes: observacoes.trim() || null,
          subtotal,
          taxa_entrega: freteValue,
          total: totalBase,
          status: "pending",
          payment_status: "pending",
        })
        .select("id")
        .single();

      if (orderErr || !createdOrder?.id) {
        throw new Error(orderErr?.message || "Não foi possível criar o pedido.");
      }

      const itemsPayload = cart.items.map((it) => ({
        pedido_id: createdOrder.id,
        tipo_item: it.tipo_item,
        tamanho: it.tamanho,
        is_meio_a_meio: it.is_meio_a_meio,
        sabor_1_id: it.sabor_1_id,
        sabor_1_nome: it.sabor_1_nome,
        sabor_1_preco: Number(it.sabor_1_preco),
        sabor_2_id: it.is_meio_a_meio ? it.sabor_2_id : null,
        sabor_2_nome: it.is_meio_a_meio ? it.sabor_2_nome : null,
        sabor_2_preco: it.is_meio_a_meio && it.sabor_2_preco !== null ? Number(it.sabor_2_preco) : null,
        borda_id: it.borda_id,
        borda_nome: it.borda_nome,
        borda_preco: Number(it.borda_preco || 0),
        quantidade: it.quantidade,
        preco_unitario: Number(it.preco_unitario),
        subtotal: Number((Number(it.preco_unitario) * Number(it.quantidade)).toFixed(2)),
      }));

      const { error: itemsErr } = await supabase
        .from("pizza_pedido_itens")
        .insert(itemsPayload);

      if (itemsErr) {
        await supabase
          .from("pizza_pedidos")
          .update({ status: "cancelled", updated_at: new Date().toISOString() })
          .eq("id", createdOrder.id);
        throw new Error(itemsErr.message || "Falha ao salvar os itens da pizza.");
      }

      clearPizzaCart();
      navigate(`/app/pizzas/pedido/${createdOrder.id}`, { replace: true });
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao finalizar o pedido da pizzaria.");
    } finally {
      setSubmitting(false);
    }
  };

  if (!cart || !store || cart.items.length === 0) {
    return (
      <div
        data-testid="pizza-cart-empty"
        className="min-h-dvh bg-[#09090B] text-white font-sans px-5 pt-6 pb-32 flex flex-col items-center justify-center text-center gap-4"
      >
        <div className="w-14 h-14 rounded-2xl bg-[#121215] border border-zinc-800 flex items-center justify-center text-zinc-500">
          <ShoppingBag size={26} />
        </div>
        <div className="space-y-1">
          <h1 className="text-lg font-bold text-white m-0">Seu carrinho de pizzas está vazio</h1>
          <p className="text-xs text-zinc-400 m-0 max-w-xs">
            Escolha uma pizzaria aberta em Ubatuba e monte sua pizza inteira ou meio a meio.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate("/app/pizzas")}
          className="px-5 py-3 rounded-xl bg-[#00E676] text-[#09090B] border-0 font-extrabold text-sm cursor-pointer"
        >
          Explorar Pizzarias
        </button>
      </div>
    );
  }

  return (
    <div
      data-testid="pizza-carrinho-page"
      className="min-h-dvh overflow-y-auto bg-[#09090B] text-white font-sans px-5 pt-5 pb-44 pb-[calc(11rem+env(safe-area-inset-bottom))]"
    >
      <div className="max-w-xl mx-auto space-y-5">
        <header className="flex items-center gap-3">
          <button
            type="button"
            aria-label="Voltar ao cardápio"
            onClick={() => navigate(`/app/pizzas/${store.user_id}`)}
            className="w-10 h-10 rounded-full bg-[#121215] border border-zinc-800 flex items-center justify-center text-white cursor-pointer shrink-0"
          >
            <ArrowLeft size={18} />
          </button>
          <div className="min-w-0">
            <h1 className="font-sans text-lg font-bold text-white m-0 truncate">
              Fechar Pedido de Pizza
            </h1>
            <p className="text-xs text-zinc-400 m-0 truncate">{store.nome_fantasia}</p>
          </div>
        </header>

        {errorMsg && (
          <div
            data-testid="pizza-cart-error"
            className="rounded-xl px-4 py-3 bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200"
          >
            {errorMsg}
          </div>
        )}

        {/* Itens Detalhados */}
        <section className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3">
          <h2 className="text-sm font-bold text-white m-0 flex items-center gap-1.5">
            <Pizza size={15} className="text-[#00E676]" />
            <span>Itens selecionados</span>
          </h2>
          <div className="space-y-3">
            {cart.items.map((it) => {
              const sizeLabel =
                PIZZA_TAMANHOS.find((t) => t.key === it.tamanho)?.label || it.tamanho || "";
              const title =
                it.tipo_item === "pizza"
                  ? it.is_meio_a_meio && it.sabor_2_nome
                    ? `Pizza ${sizeLabel} · ½ ${it.sabor_1_nome} + ½ ${it.sabor_2_nome}`
                    : `Pizza ${sizeLabel} · ${it.sabor_1_nome}`
                  : it.sabor_1_nome;
              const winningName =
                it.winning_half === 2
                  ? it.sabor_2_nome
                  : it.winning_half === 1
                  ? it.sabor_1_nome
                  : null;

              return (
                <div
                  key={it.cart_key}
                  data-testid={`pizza-cart-item-${it.cart_key}`}
                  className="flex items-start justify-between gap-3 pb-3 border-b border-zinc-800/80 last:border-0 last:pb-0"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="text-xs font-bold text-white m-0 leading-snug">{title}</p>
                    {it.borda_nome && (
                      <p className="text-[11px] text-zinc-400 m-0">
                        Borda: {it.borda_nome}
                        {it.borda_preco > 0 ? ` (+${formatBrl(it.borda_preco)})` : ""}
                      </p>
                    )}
                    {it.is_meio_a_meio && winningName && (
                      <p className="text-[10px] text-amber-300 m-0">
                        Maior valor predominante: {winningName}
                      </p>
                    )}
                    <p className="text-xs font-mono text-[#00E676] font-bold m-0 pt-0.5">
                      {formatBrl(it.preco_unitario)} un.
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      aria-label={`Diminuir ${title}`}
                      onClick={() => updateQty(it.cart_key, -1)}
                      className="w-7 h-7 rounded-lg bg-zinc-800 text-white border-0 flex items-center justify-center cursor-pointer"
                    >
                      {it.quantidade === 1 ? <Trash2 size={13} /> : <Minus size={13} />}
                    </button>
                    <span className="w-5 text-center font-mono text-xs font-bold">
                      {it.quantidade}
                    </span>
                    <button
                      type="button"
                      aria-label={`Aumentar ${title}`}
                      onClick={() => updateQty(it.cart_key, 1)}
                      className="w-7 h-7 rounded-lg bg-[#00E676] text-[#09090B] border-0 flex items-center justify-center cursor-pointer"
                    >
                      <Plus size={13} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Modalidade Entrega vs Retirada */}
        <section className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3.5">
          <h2 className="text-sm font-bold text-white m-0">Como deseja receber?</h2>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              data-testid="pizza-modalidade-entrega"
              disabled={!store.aceita_entrega}
              onClick={() => store.aceita_entrega && setModalidade("entrega")}
              className={`py-3 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border ${
                effectiveModalidade === "entrega"
                  ? "bg-[#00E676] text-[#09090B] border-[#00E676] cursor-pointer"
                  : store.aceita_entrega
                  ? "bg-[#09090B] text-zinc-300 border-zinc-800 cursor-pointer"
                  : "bg-[#09090B] text-zinc-600 border-zinc-900 opacity-50 cursor-not-allowed"
              }`}
            >
              <Truck size={15} />
              <span>Entrega</span>
            </button>

            <button
              type="button"
              data-testid="pizza-modalidade-retirada"
              disabled={!store.aceita_retirada}
              onClick={() => store.aceita_retirada && setModalidade("retirada")}
              className={`py-3 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border ${
                effectiveModalidade === "retirada"
                  ? "bg-[#00E676] text-[#09090B] border-[#00E676] cursor-pointer"
                  : store.aceita_retirada
                  ? "bg-[#09090B] text-zinc-300 border-zinc-800 cursor-pointer"
                  : "bg-[#09090B] text-zinc-600 border-zinc-900 opacity-50 cursor-not-allowed"
              }`}
            >
              <Store size={15} />
              <span>Retirada no balcão</span>
            </button>
          </div>

          {effectiveModalidade === "entrega" ? (
            <div className="space-y-3 pt-1">
              <div
                data-testid="pizza-frete-notice"
                className="rounded-xl p-3 bg-amber-500/10 border border-amber-400/35 flex items-start gap-2.5"
              >
                <AlertTriangle size={16} className="text-amber-300 shrink-0 mt-0.5" />
                <p className="text-xs text-amber-200 m-0 leading-relaxed">
                  {freteValue > 0 ? (
                    <>
                      <strong>Aviso de frete:</strong> pedidos para entrega nesta pizzaria possuem
                      acréscimo de frete de <strong>{formatBrl(freteValue)}</strong> incluído no
                      total abaixo.
                    </>
                  ) : (
                    <>
                      <strong>Entrega confirmada:</strong> esta pizzaria oferece frete grátis (
                      <strong>R$ 0,00</strong>).
                    </>
                  )}
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-zinc-300">Endereço de entrega</label>
                  <button
                    type="button"
                    data-testid="pizza-gps-btn"
                    disabled={locatingGps}
                    onClick={handleOpenGps}
                    className="px-2.5 py-1 rounded-lg bg-[#00E676]/15 border border-[#00E676]/40 text-[#00E676] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Crosshair size={12} />
                    <span>{locatingGps ? "Localizando..." : "Usar GPS / Confirmar número"}</span>
                  </button>
                </div>

                <input
                  data-testid="pizza-endereco-input"
                  type="text"
                  value={enderecoEntrega}
                  onChange={(e) => setEnderecoEntrega(e.target.value)}
                  placeholder="Rua, número e bairro em Ubatuba"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white placeholder:text-zinc-500 outline-none"
                />
              </div>
            </div>
          ) : (
            <div className="rounded-xl p-3 bg-[#09090B] border border-zinc-800 space-y-1">
              <p className="text-xs font-bold text-white m-0 flex items-center gap-1.5">
                <MapPin size={14} className="text-[#00E676]" />
                <span>Retirar em: {store.nome_fantasia}</span>
              </p>
              <p className="text-xs text-zinc-400 m-0">{formatPizzaStoreAddress(store)}</p>
              <p className="text-[11px] text-[#00E676] font-semibold m-0 pt-1">
                Frete: R$ 0,00 (Retirada no balcão)
              </p>
            </div>
          )}

          <input
            data-testid="pizza-observacoes-input"
            type="text"
            value={observacoes}
            onChange={(e) => setObservacoes(e.target.value)}
            placeholder="Observações / ponto de referência (ex.: sem cebola, portão azul)"
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white placeholder:text-zinc-500 outline-none"
          />
        </section>

        {/* Resumo Transparente */}
        <section className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3">
          <h2 className="text-sm font-bold text-white m-0">Resumo de Valores</h2>
          <div className="space-y-1.5 text-sm">
            <div className="flex items-center justify-between text-zinc-300">
              <span>Subtotal dos itens</span>
              <span className="font-mono font-semibold text-white">{formatBrl(subtotal)}</span>
            </div>
            <div
              data-testid="pizza-summary-frete"
              className="flex items-center justify-between text-zinc-300"
            >
              <span>Preço do frete ({effectiveModalidade === "entrega" ? "Entrega" : "Retirada"})</span>
              <span className="font-mono font-semibold text-amber-300">
                {formatBrl(freteValue)}
              </span>
            </div>
          </div>

          <CheckoutPriceTransparencyCard
            baseAmount={totalBase}
            selectedMethod={null}
            creditCardFeePercent={creditCardFeePercent}
          />
        </section>
      </div>

      {/* CTA Fixo Finalizar Pedido em z-[1600] */}
      <div className="fixed left-0 right-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-[1600] px-5 pointer-events-none">
        <div className="max-w-xl mx-auto pointer-events-auto">
          <button
            type="button"
            data-testid="pizza-finalize-order-btn"
            disabled={submitting}
            onClick={() => void handleFinalizeOrder()}
            className="w-full py-4 px-5 rounded-2xl bg-[#00E676] hover:bg-[#00d36b] disabled:opacity-50 text-[#09090B] border-0 shadow-2xl shadow-black/60 font-extrabold text-sm flex items-center justify-between cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              {submitting && <Loader2 size={16} className="animate-spin" />}
              <span>{submitting ? "Criando pedido..." : "Finalizar Pedido"}</span>
            </span>
            <span className="font-mono text-sm">{formatBrl(totalBase)}</span>
          </button>
        </div>
      </div>

      <GpsAddressNumberModal
        isOpen={gpsModalOpen}
        initialAddress={gpsInitialAddress}
        onClose={() => setGpsModalOpen(false)}
        onConfirm={(confirmed) => {
          setEnderecoEntrega(confirmed.fullAddress);
          setGpsModalOpen(false);
          void syncCanonicalProfile({
            rua: confirmed.rua || null,
            numero: confirmed.numero || null,
            complemento: confirmed.complemento || null,
            bairro: confirmed.bairro || null,
            cidade: confirmed.cidade || null,
            latitude: deliveryLat,
            longitude: deliveryLng,
          });
        }}
      />
    </div>
  );
}
