import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  CreditCard,
  Crosshair,
  Edit3,
  Loader2,
  MapPin,
  MessageSquare,
  Minus,
  Plus,
  QrCode,
  ShieldAlert,
  ShoppingBag,
  Snowflake,
  Store,
  Thermometer,
  Trash2,
  Truck,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { formatBrl } from "@/lib/adegasCatalog";
import {
  clearAdegaCartForStore,
  formatAdegaAddress,
  getAdegaCartItemKey,
  readAdegaCartForStore,
  writeAdegaCartForStore,
  type AdegaCartState,
} from "@/lib/adegaCart";
import { reverseGeocode } from "@/lib/geoService";
import { GpsAddressNumberModal } from "@/components/shared/GpsAddressNumberModal";
import { CheckoutPriceTransparencyCard } from "@/components/Payment/CheckoutPriceTransparencyCard";
import { useCheckoutFeeConfig } from "@/hooks/useCheckoutFeeConfig";
import { formatFeePercentBR } from "@/lib/checkoutPricing";
import {
  formatCanonicalAddressLine,
  useCanonicalUserPrefill,
} from "@/hooks/useCanonicalUserPrefill";

export default function AdegaCarrinhoPage() {
  const navigate = useNavigate();
  const user = useCurrentUser();
  const { creditCardFeePercent } = useCheckoutFeeConfig();
  const { prefill, syncCanonicalProfile } = useCanonicalUserPrefill(Boolean(user?.uid));

  const [cart, setCart] = useState<AdegaCartState | null>(() => readAdegaCartForStore());
  const store = cart?.store ?? null;

  const defaultModalidade: "entrega" | "retirada" = useMemo(() => {
    if (!store) return "retirada";
    if (store.aceita_entrega) return "entrega";
    return "retirada";
  }, [store]);

  const [modalidade, setModalidade] = useState<"entrega" | "retirada">(defaultModalidade);
  const [enderecoEntrega, setEnderecoEntrega] = useState("");
  const [numeroEntrega, setNumeroEntrega] = useState("");
  const [referenciaEntrega, setReferenciaEntrega] = useState("");
  const [observacoes, setObservacoes] = useState(() => cart?.observacoes || "");
  const [selectedPayMethod, setSelectedPayMethod] = useState<"pix" | "card">("pix");
  const [deliveryLat, setDeliveryLat] = useState<number | null>(null);
  const [deliveryLng, setDeliveryLng] = useState<number | null>(null);
  const [gpsModalOpen, setGpsModalOpen] = useState(false);
  const [gpsInitialAddress, setGpsInitialAddress] = useState("");
  const [locatingGps, setLocatingGps] = useState(false);
  const [gpsNotice, setGpsNotice] = useState<string | null>(null);

  const [confirmed18, setConfirmed18] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const savedLine = formatCanonicalAddressLine(prefill.address);
    if (savedLine) {
      setEnderecoEntrega((prev) => prev || savedLine);
    }
    if (prefill.address.numero) {
      setNumeroEntrega((prev) => prev || String(prefill.address.numero));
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

  const updateItemQty = (cartKey: string, delta: number) => {
    if (!cart) return;
    const nextItems = cart.items
      .map((it) => {
        const key = it.cart_key || getAdegaCartItemKey(it.item_id, it.temperatura);
        return key === cartKey
          ? { ...it, cart_key: key, quantidade: Math.max(0, it.quantidade + delta) }
          : it;
      })
      .filter((it) => it.quantidade > 0);

    const nextCart = nextItems.length > 0 ? { ...cart, items: nextItems, observacoes } : null;
    setCart(nextCart);
    writeAdegaCartForStore(nextCart, cart.prestador_id);
  };

  const handleChangeObservacoes = (val: string) => {
    setObservacoes(val);
    if (cart) {
      const nextCart = { ...cart, observacoes: val };
      setCart(nextCart);
      writeAdegaCartForStore(nextCart, cart.prestador_id);
    }
  };

  const handleOpenGpsConfirm = () => {
    setGpsNotice(null);
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGpsNotice("GPS indisponível neste dispositivo. Digite sua rua ou CEP no modal.");
      setGpsInitialAddress(enderecoEntrega || "");
      setGpsModalOpen(true);
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setDeliveryLat(lat);
        setDeliveryLng(lng);
        try {
          const resolved = await reverseGeocode(lat, lng);
          const cleanResolved = (resolved || "").trim();
          const isFallbackText =
            !cleanResolved || /^ubatuba\s*[,-]\s*sp$/i.test(cleanResolved);
          setGpsInitialAddress(isFallbackText ? enderecoEntrega || "" : cleanResolved);
        } catch {
          setGpsInitialAddress(enderecoEntrega || "");
        } finally {
          setLocatingGps(false);
          setGpsModalOpen(true);
        }
      },
      (geoErr) => {
        const denied = geoErr?.code === 1;
        setGpsNotice(
          denied
            ? "Permissão de localização negada. Digite sua rua ou CEP no formulário abaixo."
            : "Não foi possível obter o sinal GPS agora. Informe sua rua ou CEP manualmente.",
        );
        setGpsInitialAddress(enderecoEntrega || "");
        setLocatingGps(false);
        setGpsModalOpen(true);
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 15000 },
    );
  };

  const handleFinalizeOrder = async () => {
    if (!cart || !store || cart.items.length === 0) return;
    setErrorMsg(null);

    if (!user?.uid) {
      setErrorMsg("Faça login para finalizar o pedido.");
      return;
    }

    if (effectiveModalidade === "entrega") {
      if (!enderecoEntrega.trim()) {
        setErrorMsg("Informe o endereço de entrega (rua e bairro) antes de finalizar o pedido.");
        return;
      }
      const hasExplicitNumberInStreet =
        /(?:,\s*(?:n[º°o.]?\s*)?\d+|\bn[º°o.]\s*\d+|\bs\/n\b)/i.test(enderecoEntrega);
      if (!numeroEntrega.trim() && !hasExplicitNumberInStreet) {
        setErrorMsg("Informe o número do imóvel para entrega (ou digite S/N).");
        return;
      }
    }

    if (hasAdultItems && !confirmed18) {
      setErrorMsg("Confirme ser maior de 18 anos para concluir pedidos com itens restritos (+18).");
      return;
    }

    setSubmitting(true);
    try {
      const cleanNumber = numeroEntrega.trim();
      const streetWithNumber =
        cleanNumber &&
        !enderecoEntrega.toLowerCase().includes(cleanNumber.toLowerCase())
          ? `${enderecoEntrega.trim()}, nº ${cleanNumber}`
          : enderecoEntrega.trim();

      const fullDeliveryAddress =
        effectiveModalidade === "entrega"
          ? [
              streetWithNumber,
              referenciaEntrega.trim() ? `Ref: ${referenciaEntrega.trim()}` : "",
            ]
              .filter(Boolean)
              .join(" — ")
          : null;

      const cleanObs = observacoes.trim() || null;

      const { data: createdOrder, error: orderErr } = await supabase
        .from("adega_pedidos")
        .insert({
          tomador_id: user.uid,
          prestador_id: store.user_id,
          modalidade: effectiveModalidade,
          endereco_entrega: fullDeliveryAddress,
          delivery_lat: effectiveModalidade === "entrega" ? deliveryLat : null,
          delivery_lng: effectiveModalidade === "entrega" ? deliveryLng : null,
          observacoes: cleanObs,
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
        temperatura:
          it.temperatura === "gelada" || it.temperatura === "natural" ? it.temperatura : null,
        quantidade: it.quantidade,
        preco_unitario: Number(it.preco_unitario),
        subtotal: Number((Number(it.preco_unitario) * Number(it.quantidade)).toFixed(2)),
      }));

      const { error: itemsErr } = await supabase
        .from("adega_pedido_itens")
        .insert(itemsPayload);

      if (itemsErr) {
        await supabase
          .from("adega_pedidos")
          .update({ status: "cancelled", updated_at: new Date().toISOString() })
          .eq("id", createdOrder.id);
        throw new Error(itemsErr.message || "Falha ao registrar os itens do pedido.");
      }

      clearAdegaCartForStore(store.user_id);
      navigate(`/app/adegas/pedido/${createdOrder.id}?pay=${selectedPayMethod}`, {
        replace: true,
      });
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
          className="px-5 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 border-0 font-extrabold text-sm cursor-pointer"
        >
          Explorar Adegas
        </button>
      </div>
    );
  }

  return (
    <div
      data-testid="adega-carrinho-page"
      className="h-[calc(100dvh-64px)] flex flex-col overflow-hidden bg-[#09090B] text-white font-sans"
    >
      {/* Bloco 1: Header fixo */}
      <header className="shrink-0 z-40 bg-[#09090B]/95 backdrop-blur-md border-b border-zinc-800 px-5 py-3.5">
        <div className="max-w-xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Voltar ao cardápio"
              onClick={() => navigate(`/app/adegas/${store.user_id}`)}
              className="w-10 h-10 rounded-full bg-[#121215] border border-zinc-800 flex items-center justify-center text-white cursor-pointer shrink-0"
            >
              <ArrowLeft size={18} />
            </button>
            <div className="min-w-0">
              <h1 className="font-sans text-base font-extrabold text-white m-0 truncate">
                Fechar Pedido
              </h1>
              <p className="text-xs text-zinc-400 m-0 truncate">{store.nome_fantasia}</p>
            </div>
          </div>

          <button
            type="button"
            data-testid="adega-edit-order-btn"
            onClick={() => navigate(`/app/adegas/${store.user_id}`)}
            className="px-3 py-2 rounded-xl bg-[#121215] border border-zinc-700 hover:border-amber-400/60 text-xs font-bold text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Edit3 size={13} />
            <span>Editar pedido</span>
          </button>
        </div>
      </header>

      {/* Bloco 2: Corpo rolável */}
      <div className="flex-1 min-h-0 overflow-y-auto px-5 pt-4 pb-6">
        <div className="max-w-xl mx-auto space-y-5">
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
              {cart.items.map((it) => {
                const rowKey = it.cart_key || getAdegaCartItemKey(it.item_id, it.temperatura);
                return (
                  <div
                    key={rowKey}
                    data-testid={`adega-cart-row-${rowKey}`}
                    className="flex items-center justify-between gap-3 pb-3 border-b border-zinc-800/80 last:border-0 last:pb-0"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-sm font-bold text-white truncate">{it.nome}</span>
                        {it.proibido_menores && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/35 text-[10px] font-extrabold text-rose-300 shrink-0">
                            +18
                          </span>
                        )}
                        {it.temperatura === "gelada" && (
                          <span
                            data-testid={`adega-cart-temp-${rowKey}`}
                            className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-400/40 text-[10px] font-extrabold text-sky-300 inline-flex items-center gap-0.5 shrink-0"
                          >
                            <Snowflake size={10} /> ❄️ Gelada
                          </span>
                        )}
                        {it.temperatura === "natural" && (
                          <span
                            data-testid={`adega-cart-temp-${rowKey}`}
                            className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/40 text-[10px] font-extrabold text-amber-300 inline-flex items-center gap-0.5 shrink-0"
                          >
                            <Thermometer size={10} /> 🌡️ Natural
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
                        onClick={() => updateItemQty(rowKey, -1)}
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
                        onClick={() => updateItemQty(rowKey, 1)}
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

                <div className="space-y-2.5">
                  <label className="text-xs font-bold text-zinc-300 block">
                    Endereço de entrega
                  </label>

                  <button
                    type="button"
                    data-testid="adega-gps-btn"
                    disabled={locatingGps}
                    onClick={handleOpenGpsConfirm}
                    className="w-full py-3 px-4 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border-2 border-emerald-400/60 text-emerald-200 text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer transition disabled:opacity-60"
                  >
                    {locatingGps ? (
                      <Loader2 size={15} className="animate-spin text-[#00E676]" />
                    ) : (
                      <Crosshair size={15} className="text-[#00E676]" />
                    )}
                    <span>
                      {locatingGps
                        ? "Buscando sua rua exata pelo GPS..."
                        : "📍 Usar meu GPS para preencher a rua exata"}
                    </span>
                  </button>

                  {gpsNotice && (
                    <p
                      data-testid="adega-gps-notice"
                      className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2 m-0"
                    >
                      {gpsNotice}
                    </p>
                  )}

                  <input
                    data-testid="adega-endereco-input"
                    type="text"
                    value={enderecoEntrega}
                    onChange={(e) => setEnderecoEntrega(e.target.value)}
                    placeholder="Rua, bairro e cidade (ex.: Av. Iperoig, Centro, Ubatuba)"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white placeholder:text-zinc-500 outline-none"
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="space-y-1">
                      <label
                        htmlFor="adega-numero-field"
                        className="text-[11px] font-bold text-amber-300 block"
                      >
                        Número * (manual)
                      </label>
                      <input
                        id="adega-numero-field"
                        data-testid="adega-numero-input"
                        type="text"
                        value={numeroEntrega}
                        onChange={(e) => setNumeroEntrega(e.target.value)}
                        placeholder="Nº ou S/N"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-amber-400/45 focus:border-[#00E676] text-sm font-mono text-white placeholder:text-zinc-500 outline-none"
                      />
                    </div>
                    <div className="sm:col-span-2 space-y-1">
                      <label
                        htmlFor="adega-referencia-field"
                        className="text-[11px] font-semibold text-zinc-400 block"
                      >
                        Complemento / Referência (opcional)
                      </label>
                      <input
                        id="adega-referencia-field"
                        data-testid="adega-referencia-input"
                        type="text"
                        value={referenciaEntrega}
                        onChange={(e) => setReferenciaEntrega(e.target.value)}
                        placeholder="Apto, bloco, portão ou referência"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white placeholder:text-zinc-500 outline-none"
                      />
                    </div>
                  </div>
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

          {/* Observações do Pedido */}
          <section className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-2.5">
            <label
              htmlFor="adega-observacoes-field"
              className="text-xs font-bold text-zinc-200 flex items-center gap-1.5"
            >
              <MessageSquare size={14} className="text-amber-300" />
              <span>Observações do pedido (opcional)</span>
            </label>
            <textarea
              id="adega-observacoes-field"
              data-testid="adega-observacoes-input"
              rows={2}
              value={observacoes}
              onChange={(e) => handleChangeObservacoes(e.target.value)}
              placeholder="Ex.: Caprichar no gelo, interfone 12, troco ou aviso na portaria..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-amber-400 text-xs sm:text-sm text-white placeholder:text-zinc-500 outline-none resize-none"
            />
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

          {/* Forma de Pagamento + Resumo Transparente */}
          <section className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3.5">
            <h2 className="text-sm font-bold text-white m-0">Forma de Pagamento &amp; Resumo</h2>

            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#09090B] border border-zinc-800">
              <button
                type="button"
                data-testid="adega-cart-pay-pix"
                onClick={() => setSelectedPayMethod("pix")}
                className={`py-2.5 rounded-lg text-xs font-extrabold border-0 inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                  selectedPayMethod === "pix"
                    ? "bg-[#00E676] text-[#09090B]"
                    : "bg-transparent text-zinc-400 hover:text-white"
                }`}
              >
                <QrCode size={14} />
                <span>PIX (0% taxa)</span>
              </button>
              <button
                type="button"
                data-testid="adega-cart-pay-card"
                onClick={() => setSelectedPayMethod("card")}
                className={`py-2.5 rounded-lg text-xs font-extrabold border-0 inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                  selectedPayMethod === "card"
                    ? "bg-[#00E676] text-[#09090B]"
                    : "bg-transparent text-zinc-400 hover:text-white"
                }`}
              >
                <CreditCard size={14} />
                <span>Cartão (+{formatFeePercentBR(creditCardFeePercent)})</span>
              </button>
            </div>

            <div className="space-y-1.5 text-sm">
              <div className="flex items-center justify-between text-zinc-300">
                <span>Subtotal dos itens</span>
                <span className="font-mono font-semibold text-white">{formatBrl(subtotal)}</span>
              </div>
              <div
                data-testid="adega-summary-frete"
                className="flex items-center justify-between text-zinc-300"
              >
                <span>
                  Preço do frete ({effectiveModalidade === "entrega" ? "Entrega" : "Retirada"})
                </span>
                <span className="font-mono font-semibold text-amber-300">
                  {formatBrl(freteValue)}
                </span>
              </div>
            </div>

            <CheckoutPriceTransparencyCard
              baseAmount={totalBase}
              selectedMethod={selectedPayMethod}
              creditCardFeePercent={creditCardFeePercent}
            />
          </section>
        </div>
      </div>

      {/* Bloco 3: Dock de Ação dedicado em Ouro/Âmbar */}
      <div className="shrink-0 z-[1600] bg-zinc-950 border-t-2 border-amber-500/45 shadow-[0_-8px_24px_rgba(0,0,0,0.65)] px-5 py-3">
        <div className="max-w-xl mx-auto">
          <button
            type="button"
            data-testid="adega-finalize-order-btn"
            disabled={submitting || (hasAdultItems && !confirmed18)}
            onClick={() => void handleFinalizeOrder()}
            className="w-full min-h-[48px] py-3.5 px-5 rounded-2xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-zinc-950 border-0 shadow-[0_0_20px_rgba(251,191,36,0.3)] font-display font-extrabold text-sm flex items-center justify-between cursor-pointer transition"
          >
            <span className="inline-flex items-center gap-2">
              {submitting && <Loader2 size={16} className="animate-spin" />}
              <span>{submitting ? "Criando pedido..." : "Concluir Pedido"}</span>
            </span>
            <span className="font-mono font-black text-sm">{formatBrl(totalBase)}</span>
          </button>
        </div>
      </div>

      <GpsAddressNumberModal
        isOpen={gpsModalOpen}
        initialAddress={gpsInitialAddress}
        onClose={() => setGpsModalOpen(false)}
        onRequestGps={handleOpenGpsConfirm}
        gpsLoading={locatingGps}
        onConfirm={(confirmed) => {
          setEnderecoEntrega(confirmed.fullAddress);
          if (confirmed.numero) {
            setNumeroEntrega(confirmed.numero);
          }
          if (confirmed.complemento) {
            setReferenciaEntrega((prev) => prev || confirmed.complemento);
          }
          setGpsNotice(null);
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
