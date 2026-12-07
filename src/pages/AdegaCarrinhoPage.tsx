import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  Crosshair,
  Loader2,
  MapPin,
  Minus,
  Plus,
  ShieldAlert,
  ShoppingBag,
  Store,
  Trash2,
  Truck,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { formatBrl } from "@/lib/adegasCatalog";
import {
  clearAdegaCart,
  formatAdegaAddress,
  readAdegaCart,
  writeAdegaCart,
  type AdegaCartState,
} from "@/lib/adegaCart";
import { GpsAddressNumberModal } from "@/components/shared/GpsAddressNumberModal";
import { CheckoutPriceTransparencyCard } from "@/components/Payment/CheckoutPriceTransparencyCard";
import { useCheckoutFeeConfig } from "@/hooks/useCheckoutFeeConfig";
import {
  formatCanonicalAddressLine,
  useCanonicalUserPrefill,
} from "@/hooks/useCanonicalUserPrefill";

export default function AdegaCarrinhoPage() {
  const navigate = useNavigate();
  const user = useCurrentUser();
  const { creditCardFeePercent } = useCheckoutFeeConfig();
  const { prefill, syncCanonicalProfile } = useCanonicalUserPrefill(Boolean(user?.uid));

  const [cart, setCart] = useState<AdegaCartState | null>(() => readAdegaCart());
  const store = cart?.store ?? null;

  const defaultModalidade: "entrega" | "retirada" = useMemo(() => {
    if (!store) return "retirada";
    if (store.aceita_entrega) return "entrega";
    return "retirada";
  }, [store]);

  const [modalidade, setModalidade] = useState<"entrega" | "retirada">(defaultModalidade);
  const [enderecoEntrega, setEnderecoEntrega] = useState("");
  const [referenciaEntrega, setReferenciaEntrega] = useState("");
  const [deliveryLat, setDeliveryLat] = useState<number | null>(null);
  const [deliveryLng, setDeliveryLng] = useState<number | null>(null);
  const [gpsModalOpen, setGpsModalOpen] = useState(false);
  const [gpsInitialAddress, setGpsInitialAddress] = useState("");
  const [locatingGps, setLocatingGps] = useState(false);

  const [confirmed18, setConfirmed18] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const savedLine = formatCanonicalAddressLine(prefill.address);
    if (savedLine) {
      setEnderecoEntrega((prev) => prev || savedLine);
    }
    if (prefill.address.complemento) {
      setReferenciaEntrega((prev) => prev || prefill.address.complemento);
    }
    if (prefill.address.latitude != null && prefill.address.longitude != null) {
      setDeliveryLat((prev) => prev ?? prefill.address.latitude);
      setDeliveryLng((prev) => prev ?? prefill.address.longitude);
    }
  }, [prefill.address]);

  const hasAdultItems = useMemo(
    () => Boolean(cart?.items.some((it) => it.proibido_menores)),
    [cart],
  );

  const subtotal = useMemo(() => {
    if (!cart) return 0;
    return Number(
      cart.items
        .reduce((acc, it) => acc + Number(it.preco_unitario) * Number(it.quantidade), 0)
        .toFixed(2),
    );
  }, [cart]);

  const effectiveModalidade: "entrega" | "retirada" = useMemo(() => {
    if (!store) return modalidade;
    if (modalidade === "entrega" && !store.aceita_entrega) return "retirada";
    if (modalidade === "retirada" && !store.aceita_retirada) return "entrega";
    return modalidade;
  }, [store, modalidade]);

  const freteValue = useMemo(() => {
    if (!store || effectiveModalidade !== "entrega") return 0;
    return Number(store.taxa_entrega || 0);
  }, [store, effectiveModalidade]);

  const totalBase = useMemo(
    () => Number((subtotal + freteValue).toFixed(2)),
    [subtotal, freteValue],
  );

  const updateItemQty = (itemId: string, delta: number) => {
    if (!cart) return;
    const nextItems = cart.items
      .map((it) =>
        it.item_id === itemId
          ? { ...it, quantidade: Math.max(0, it.quantidade + delta) }
          : it,
      )
      .filter((it) => it.quantidade > 0);

    const nextCart = nextItems.length > 0 ? { ...cart, items: nextItems } : null;
    setCart(nextCart);
    writeAdegaCart(nextCart);
  };

  const handleOpenGpsConfirm = () => {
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

    if (hasAdultItems && !confirmed18) {
      setErrorMsg("Confirme ser maior de 18 anos para concluir pedidos com itens restritos (+18).");
      return;
    }

    setSubmitting(true);
    try {
      const fullDeliveryAddress =
        effectiveModalidade === "entrega"
          ? [enderecoEntrega.trim(), referenciaEntrega.trim() ? `Ref: ${referenciaEntrega.trim()}` : ""]
              .filter(Boolean)
              .join(" — ")
          : null;

      const { data: createdOrder, error: orderErr } = await supabase
        .from("adega_pedidos")
        .insert({
          tomador_id: user.uid,
          prestador_id: store.user_id,
          modalidade: effectiveModalidade,
          endereco_entrega: fullDeliveryAddress,
          delivery_lat: effectiveModalidade === "entrega" ? deliveryLat : null,
          delivery_lng: effectiveModalidade === "entrega" ? deliveryLng : null,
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
        item_id: it.item_id,
        nome_snapshot: it.nome,
        marca_snapshot: it.marca || null,
        quantidade: it.quantidade,
        preco_unitario: Number(it.preco_unitario),
        subtotal: Number((Number(it.preco_unitario) * Number(it.quantidade)).toFixed(2)),
      }));

      const { error: itemsErr } = await supabase
        .from("adega_pedido_itens")
        .insert(itemsPayload);

      if (itemsErr) {
        // Reverte pedido órfão em caso de falha nos itens
        await supabase
          .from("adega_pedidos")
          .update({ status: "cancelled", updated_at: new Date().toISOString() })
          .eq("id", createdOrder.id);
        throw new Error(itemsErr.message || "Falha ao registrar os itens do pedido.");
      }

      clearAdegaCart();
      navigate(`/app/adegas/pedido/${createdOrder.id}`, { replace: true });
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao finalizar o pedido da adega.");
    } finally {
      setSubmitting(false);
    }
  };

  if (!cart || !store || cart.items.length === 0) {
    return (
      <div
        data-testid="adega-cart-empty"
        className="min-h-dvh bg-[#09090B] text-white font-sans px-5 pt-6 pb-32 flex flex-col items-center justify-center text-center gap-4"
      >
        <div className="w-14 h-14 rounded-2xl bg-[#121215] border border-zinc-800 flex items-center justify-center text-zinc-500">
          <ShoppingBag size={26} />
        </div>
        <div className="space-y-1">
          <h1 className="text-lg font-bold text-white m-0">Seu carrinho está vazio</h1>
          <p className="text-xs text-zinc-400 m-0 max-w-xs">
            Escolha uma adega aberta em Ubatuba e adicione itens ao seu pedido.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate("/app/adegas")}
          className="px-5 py-3 rounded-xl bg-[#00E676] text-[#09090B] border-0 font-extrabold text-sm cursor-pointer"
        >
          Explorar Adegas
        </button>
      </div>
    );
  }

  return (
    <div
      data-testid="adega-carrinho-page"
      className="min-h-dvh overflow-y-auto bg-[#09090B] text-white font-sans px-5 pt-5 pb-44 pb-[calc(11rem+env(safe-area-inset-bottom))]"
    >
      <div className="max-w-xl mx-auto space-y-5">
        {/* Header */}
        <header className="flex items-center gap-3">
          <button
            type="button"
            aria-label="Voltar ao cardápio"
            onClick={() => navigate(`/app/adegas/${store.user_id}`)}
            className="w-10 h-10 rounded-full bg-[#121215] border border-zinc-800 flex items-center justify-center text-white cursor-pointer shrink-0"
          >
            <ArrowLeft size={18} />
          </button>
          <div className="min-w-0">
            <h1 className="font-sans text-lg font-bold text-white m-0 truncate">
              Fechar Pedido
            </h1>
            <p className="text-xs text-zinc-400 m-0 truncate">{store.nome_fantasia}</p>
          </div>
        </header>

        {errorMsg && (
          <div
            data-testid="adega-cart-error"
            className="rounded-xl px-4 py-3 bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200"
          >
            {errorMsg}
          </div>
        )}

        {/* Itens no Carrinho */}
        <section className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3">
          <h2 className="text-sm font-bold text-white m-0">Itens selecionados</h2>
          <div className="space-y-3">
            {cart.items.map((it) => (
              <div
                key={it.item_id}
                className="flex items-center justify-between gap-3 pb-3 border-b border-zinc-800/80 last:border-0 last:pb-0"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-bold text-white truncate">{it.nome}</span>
                    {it.proibido_menores && (
                      <span className="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/35 text-[10px] font-extrabold text-rose-300 shrink-0">
                        +18
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-mono text-[#00E676] m-0 mt-0.5">
                    {formatBrl(it.preco_unitario)} un.
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    aria-label={`Diminuir ${it.nome}`}
                    onClick={() => updateItemQty(it.item_id, -1)}
                    className="w-7 h-7 rounded-lg bg-zinc-800 text-white border-0 flex items-center justify-center cursor-pointer"
                  >
                    {it.quantidade === 1 ? <Trash2 size={13} /> : <Minus size={13} />}
                  </button>
                  <span className="w-5 text-center font-mono text-xs font-bold">
                    {it.quantidade}
                  </span>
                  <button
                    type="button"
                    aria-label={`Aumentar ${it.nome}`}
                    onClick={() => updateItemQty(it.item_id, 1)}
                    className="w-7 h-7 rounded-lg bg-[#00E676] text-[#09090B] border-0 flex items-center justify-center cursor-pointer"
                  >
                    <Plus size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Modalidade: Entrega vs Retirada no balcão */}
        <section className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3.5">
          <h2 className="text-sm font-bold text-white m-0">Como deseja receber?</h2>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              data-testid="adega-modalidade-entrega"
              disabled={!store.aceita_entrega}
              onClick={() => store.aceita_entrega && setModalidade("entrega")}
              className={`py-3 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-colors ${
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
              data-testid="adega-modalidade-retirada"
              disabled={!store.aceita_retirada}
              onClick={() => store.aceita_retirada && setModalidade("retirada")}
              className={`py-3 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-colors ${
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

          {!store.aceita_entrega && (
            <p className="text-[11px] text-amber-300 m-0">
              Esta adega está operando somente com retirada no balcão no momento.
            </p>
          )}

          {effectiveModalidade === "entrega" ? (
            <div className="space-y-3 pt-1">
              {/* Aviso explícito de frete */}
              <div
                data-testid="adega-frete-notice"
                className="rounded-xl p-3 bg-amber-500/10 border border-amber-400/35 flex items-start gap-2.5"
              >
                <AlertTriangle size={16} className="text-amber-300 shrink-0 mt-0.5" />
                <p className="text-xs text-amber-200 m-0 leading-relaxed">
                  {freteValue > 0 ? (
                    <>
                      <strong>Aviso de frete:</strong> pedidos para entrega nesta adega possuem
                      acréscimo de frete de <strong>{formatBrl(freteValue)}</strong> incluído no
                      total abaixo.
                    </>
                  ) : (
                    <>
                      <strong>Entrega confirmada:</strong> esta adega oferece frete grátis (
                      <strong>R$ 0,00</strong>) para entrega.
                    </>
                  )}
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-zinc-300">Endereço de entrega</label>
                  <button
                    type="button"
                    data-testid="adega-gps-btn"
                    disabled={locatingGps}
                    onClick={handleOpenGpsConfirm}
                    className="px-2.5 py-1 rounded-lg bg-[#00E676]/15 border border-[#00E676]/40 text-[#00E676] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Crosshair size={12} />
                    <span>{locatingGps ? "Localizando..." : "Usar GPS / Confirmar número"}</span>
                  </button>
                </div>

                <input
                  data-testid="adega-endereco-input"
                  type="text"
                  value={enderecoEntrega}
                  onChange={(e) => setEnderecoEntrega(e.target.value)}
                  placeholder="Rua, número e bairro em Ubatuba"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white placeholder:text-zinc-500 outline-none"
                />

                <input
                  data-testid="adega-referencia-input"
                  type="text"
                  value={referenciaEntrega}
                  onChange={(e) => setReferenciaEntrega(e.target.value)}
                  placeholder="Complemento ou ponto de referência (opcional)"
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
              <p className="text-xs text-zinc-400 m-0">{formatAdegaAddress(store)}</p>
              <p className="text-[11px] text-[#00E676] font-semibold m-0 pt-1">
                Frete: R$ 0,00 (Retirada no balcão)
              </p>
            </div>
          )}
        </section>

        {/* Compliance +18 obrigatório quando houver itens restritos */}
        {hasAdultItems && (
          <label
            data-testid="adega-18-box"
            className="flex items-start gap-3 rounded-2xl bg-rose-500/10 border border-rose-500/35 p-4 cursor-pointer"
          >
            <input
              data-testid="adega-confirm-18-checkbox"
              type="checkbox"
              checked={confirmed18}
              onChange={(e) => setConfirmed18(e.target.checked)}
              className="accent-[#00E676] w-4 h-4 mt-0.5 shrink-0"
            />
            <div className="space-y-1">
              <span className="text-xs font-extrabold text-rose-200 flex items-center gap-1.5">
                <ShieldAlert size={14} />
                <span>Confirmação obrigatória (+18)</span>
              </span>
              <span className="text-[11px] text-rose-200/80 block leading-relaxed">
                Declaro ser maior de 18 anos. A venda de bebidas alcoólicas e tabacaria é proibida
                para menores de 18 anos (Lei nº 13.106/2015). Documento poderá ser conferido na
                entrega/retirada.
              </span>
            </div>
          </label>
        )}

        {/* Resumo Transparente (Subtotal + Preço do Frete + PIX vs Cartão) */}
        <section className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3">
          <h2 className="text-sm font-bold text-white m-0">Resumo de Valores</h2>

          <div className="space-y-1.5 text-sm">
            <div className="flex items-center justify-between text-zinc-300">
              <span>Subtotal dos itens</span>
              <span className="font-mono font-semibold text-white">{formatBrl(subtotal)}</span>
            </div>
            <div
              data-testid="adega-summary-frete"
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

      {/* CTA Fixo Finalizar Pedido em z-[1600] acima da BottomNav (1500) */}
      <div className="fixed left-0 right-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-[1600] px-5 pointer-events-none">
        <div className="max-w-xl mx-auto pointer-events-auto">
          <button
            type="button"
            data-testid="adega-finalize-order-btn"
            disabled={submitting || (hasAdultItems && !confirmed18)}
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
