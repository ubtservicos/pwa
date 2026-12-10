import { useMemo, useState } from "react";
import {
  ArrowLeftRight,
  Check,
  CreditCard,
  Crosshair,
  Edit3,
  Loader2,
  MapPin,
  Minus,
  Plus,
  QrCode,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  Store,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import { calculateCheckoutBreakdown, formatFeePercentBR } from "@/lib/checkoutPricing";
import { PIZZA_TAMANHOS, formatBrl } from "@/lib/pizzasCatalog";
import {
  getPizzaDietaryBadge,
  getPizzaItemKey,
  type PizzaCartItem,
  type PizzaStoreSummary,
} from "@/lib/pizzaCart";
import {
  optimizeHalfAndHalfPizzas,
  swapPizzaHalves,
  type PizzaHalfRef,
} from "@/lib/pizzaComboOptimizer";

export interface PizzaCartCheckoutModalProps {
  isOpen: boolean;
  store: PizzaStoreSummary;
  cartItems: PizzaCartItem[];
  creditCardFeePercent: number;
  modalidade: "entrega" | "retirada";
  enderecoEntrega: string;
  observacoes: string;
  selectedPayMethod: "pix" | "card";
  gpsLoading: boolean;
  submittingOrder: boolean;
  cartErrorMsg: string | null;
  onClose: () => void;
  onSetModalidade: (mode: "entrega" | "retirada") => void;
  onSetObservacoes: (value: string) => void;
  onSetSelectedPayMethod: (method: "pix" | "card") => void;
  onUseGps: () => void;
  onOpenManualAddress: () => void;
  onUpdateQty: (itemKey: string, delta: number) => void;
  onRemoveItem: (itemKey: string) => void;
  onEditItem: (item: PizzaCartItem) => void;
  onReplaceCartItems: (nextItems: PizzaCartItem[], toastMessage?: string) => void;
  onClearCart: () => void;
  onConfirmOrder: () => void;
}

export function PizzaCartCheckoutModal({
  isOpen,
  store,
  cartItems,
  creditCardFeePercent,
  modalidade,
  enderecoEntrega,
  observacoes,
  selectedPayMethod,
  gpsLoading,
  submittingOrder,
  cartErrorMsg,
  onClose,
  onSetModalidade,
  onSetObservacoes,
  onSetSelectedPayMethod,
  onUseGps,
  onOpenManualAddress,
  onUpdateQty,
  onRemoveItem,
  onEditItem,
  onReplaceCartItems,
  onClearCart,
  onConfirmOrder,
}: PizzaCartCheckoutModalProps) {
  const [swapModeActive, setSwapModeActive] = useState(false);
  const [selectedHalfSource, setSelectedHalfSource] = useState<PizzaHalfRef | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<PizzaCartItem[] | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const subtotalCart = useMemo(
    () => cartItems.reduce((acc, i) => acc + i.preco_unitario * i.quantidade, 0),
    [cartItems],
  );

  const optimization = useMemo(
    () => optimizeHalfAndHalfPizzas(cartItems),
    [cartItems],
  );

  // Verifica se existem >= 2 pizzas meia-a-meia do MESMO tamanho para habilitar a Mesa de Trocas
  const swappableSizes = useMemo(() => {
    const countBySize = new Map<string, number>();
    for (const it of cartItems) {
      if (it.tipo_item === "pizza" && it.is_meio_a_meio && it.tamanho) {
        countBySize.set(it.tamanho, (countBySize.get(it.tamanho) || 0) + it.quantidade);
      }
    }
    const allowed = new Set<string>();
    for (const [sz, count] of countBySize.entries()) {
      if (count >= 2) allowed.add(sz);
    }
    return allowed;
  }, [cartItems]);

  const canSwapHalves = swappableSizes.size > 0;

  const selectedSourceItem = useMemo(() => {
    if (!selectedHalfSource) return null;
    return cartItems.find((it) => getPizzaItemKey(it) === selectedHalfSource.cartItemId) || null;
  }, [cartItems, selectedHalfSource]);

  const deliveryFee = modalidade === "entrega" ? Number(store.taxa_entrega || 0) : 0;
  const orderBaseTotal = Number((subtotalCart + deliveryFee).toFixed(2));
  const cardCheckoutBreakdown = useMemo(
    () => calculateCheckoutBreakdown(orderBaseTotal, "card", creditCardFeePercent),
    [orderBaseTotal, creditCardFeePercent],
  );

  if (!isOpen) return null;

  const handleApplyOptimization = () => {
    if (!optimization.hasSavings) return;
    setUndoSnapshot(cartItems);
    setSelectedHalfSource(null);
    onReplaceCartItems(
      optimization.optimizedCartItems,
      `Combinação mais barata aplicada! Economia de ${formatBrl(optimization.savingsAmount)}.`,
    );
  };

  const handleUndo = () => {
    if (!undoSnapshot) return;
    onReplaceCartItems(undoSnapshot, "Montagem anterior restaurada.");
    setUndoSnapshot(null);
    setSelectedHalfSource(null);
  };

  const handleTapHalfSlot = (item: PizzaCartItem, halfIndex: 0 | 1) => {
    if (!item.tamanho || !swappableSizes.has(item.tamanho)) return;
    const itemKey = getPizzaItemKey(item);

    if (!selectedHalfSource) {
      setSwapModeActive(true);
      setSelectedHalfSource({ cartItemId: itemKey, halfIndex });
      return;
    }

    // Tocar na mesma metade desmarca
    if (
      selectedHalfSource.cartItemId === itemKey &&
      selectedHalfSource.halfIndex === halfIndex
    ) {
      setSelectedHalfSource(null);
      return;
    }

    // Tocar em tamanho diferente apenas muda a seleção para o novo tamanho
    if (selectedSourceItem && selectedSourceItem.tamanho !== item.tamanho) {
      setSelectedHalfSource({ cartItemId: itemKey, halfIndex });
      return;
    }

    // Executa a troca manual de metades!
    const res = swapPizzaHalves(cartItems, selectedHalfSource, {
      cartItemId: itemKey,
      halfIndex,
    });
    if (res.swapped) {
      setUndoSnapshot(cartItems);
      setSelectedHalfSource(null);
      const deltaLabel =
        res.priceDelta < 0
          ? `Você economizou ${formatBrl(Math.abs(res.priceDelta))}!`
          : res.priceDelta > 0
            ? `Novo subtotal: ${formatBrl(res.nextTotal)}.`
            : "Metades trocadas sem alterar o valor.";
      onReplaceCartItems(res.items, `Metades trocadas! ${deltaLabel}`);
    }
  };

  return (
    <div
      data-testid="pizza-cart-modal"
      className="fixed inset-0 z-[9960] bg-black/85 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Seu Pedido"
    >
      <div className="w-full max-w-lg max-h-[94dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#121215] border border-zinc-800 shadow-2xl overflow-hidden text-white">
        {/* Header Fixo */}
        <div className="px-5 py-4 border-b border-zinc-800 bg-[#09090B]/95 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-center text-emerald-400 shrink-0">
              <ShoppingBag size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-extrabold text-white m-0 truncate">Seu Pedido</h2>
              <p className="text-[11px] text-zinc-400 m-0 truncate">{store.nome_fantasia}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {cartItems.length > 0 && !confirmClearOpen && (
              <button
                type="button"
                data-testid="cart-modal-clear-trigger"
                onClick={() => setConfirmClearOpen(true)}
                className="px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-[11px] font-bold text-zinc-400 hover:text-rose-300 cursor-pointer"
              >
                Esvaziar
              </button>
            )}
            <button
              type="button"
              aria-label="Fechar carrinho"
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-zinc-900 border border-zinc-700 text-zinc-300 hover:text-white flex items-center justify-center cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Corpo Rolável */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Confirmação inline de esvaziar (zero window.confirm) */}
          {confirmClearOpen && (
            <div className="rounded-2xl bg-rose-500/10 border border-rose-500/40 p-3 flex items-center justify-between gap-2 text-xs">
              <span className="text-rose-200 font-semibold">Limpar todas as pizzas do pedido?</span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmClearOpen(false)}
                  className="px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-200 text-[11px] font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  data-testid="cart-modal-clear-confirm"
                  onClick={() => {
                    onClearCart();
                    setConfirmClearOpen(false);
                    setUndoSnapshot(null);
                    setSelectedHalfSource(null);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-rose-500 text-white border-0 text-[11px] font-extrabold cursor-pointer"
                >
                  Sim, limpar
                </button>
              </div>
            </div>
          )}

          {/* Botão explícito + Adicionar outra pizza (preserva 100% do carrinho) */}
          <button
            type="button"
            data-testid="cart-modal-back-to-menu-btn"
            onClick={onClose}
            className="w-full min-h-[42px] py-2.5 px-3 rounded-xl bg-emerald-500/10 border border-emerald-400/45 hover:bg-emerald-500/20 text-xs font-extrabold text-emerald-300 flex items-center justify-center gap-2 cursor-pointer transition"
          >
            <Plus size={15} className="stroke-[2.5]" />
            <span>+ Adicionar outra pizza</span>
          </button>

          {cartItems.length === 0 ? (
            <div className="py-10 text-center text-xs text-zinc-400">
              Seu carrinho está vazio. Volte ao cardápio para montar suas pizzas.
            </div>
          ) : (
            <>
              {/* Card de Otimizador Automático de Economia (1-clique) */}
              {optimization.hasSavings && (
                <div
                  data-testid="cart-optimizer-banner"
                  className="rounded-2xl bg-amber-500/12 border border-amber-400/50 p-3.5 space-y-2.5"
                >
                  <div className="flex items-start gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-amber-400 text-zinc-950 flex items-center justify-center shrink-0">
                      <Sparkles size={16} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-amber-200 m-0">
                        ⚡ Combinação mais barata disponível: economize{" "}
                        <span className="text-amber-300 font-mono">
                          {formatBrl(optimization.savingsAmount)}
                        </span>
                      </p>
                      <p className="text-[11px] text-zinc-300 mt-0.5 mb-0">
                        Mesmos sabores e mesmo tamanho reagrupados. Depois você ainda pode trocar metades manualmente se preferir separar vegetariana/doce.
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    data-testid="cart-optimizer-apply-btn"
                    onClick={handleApplyOptimization}
                    className="w-full h-10 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 border-0 text-xs font-extrabold cursor-pointer shadow-[0_0_14px_rgba(251,191,36,0.3)]"
                  >
                    Aplicar combinação mais barata (-{formatBrl(optimization.savingsAmount)})
                  </button>
                </div>
              )}

              {/* Controles da Mesa de Trocas Manuais (Swap Workbench) + Desfazer */}
              {(canSwapHalves || undoSnapshot) && (
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  {canSwapHalves && (
                    <button
                      type="button"
                      data-testid="cart-toggle-swap-mode-btn"
                      onClick={() => {
                        setSwapModeActive((prev) => {
                          if (prev) setSelectedHalfSource(null);
                          return !prev;
                        });
                      }}
                      className={`px-3 py-2 rounded-xl text-xs font-extrabold border inline-flex items-center gap-1.5 cursor-pointer transition ${
                        swapModeActive
                          ? "bg-amber-400 text-zinc-950 border-amber-300 shadow-[0_0_12px_rgba(251,191,36,0.3)]"
                          : "bg-zinc-900 text-zinc-200 border-zinc-700 hover:border-amber-400/60"
                      }`}
                    >
                      <ArrowLeftRight size={13} />
                      <span>
                        {swapModeActive ? "Modo Troca Ativo" : "⇄ Trocar metades manualmente"}
                      </span>
                    </button>
                  )}

                  {undoSnapshot && (
                    <button
                      type="button"
                      data-testid="cart-undo-swap-btn"
                      onClick={handleUndo}
                      className="px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-bold text-emerald-300 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw size={13} />
                      <span>Desfazer troca</span>
                    </button>
                  )}
                </div>
              )}

              {/* Instrução viva quando uma metade está selecionada para troca */}
              {selectedHalfSource && selectedSourceItem && (
                <div
                  data-testid="swap-workbench-hint"
                  className="rounded-xl bg-amber-400/15 border border-amber-400/50 px-3 py-2 text-xs font-bold text-amber-200 flex items-center justify-between gap-2"
                >
                  <span>
                    Toque em outra metade ({PIZZA_TAMANHOS.find((t) => t.key === selectedSourceItem.tamanho)?.label}) para trocar com{" "}
                    <strong className="text-white">
                      {selectedHalfSource.halfIndex === 0
                        ? selectedSourceItem.sabor_1_nome
                        : selectedSourceItem.sabor_2_nome}
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedHalfSource(null)}
                    className="text-[11px] font-extrabold text-amber-300 bg-transparent border-0 cursor-pointer shrink-0"
                  >
                    Cancelar
                  </button>
                </div>
              )}

              {/* Lista de Pizzas e Itens no Carrinho */}
              <div data-testid="cart-modal-items-list" className="space-y-2.5">
                {cartItems.map((it, idx) => {
                  const itemKey = getPizzaItemKey(it);
                  const sizeLabel = it.tamanho
                    ? PIZZA_TAMANHOS.find((t) => t.key === it.tamanho)?.label || it.tamanho
                    : null;
                  const isSwappable =
                    it.tipo_item === "pizza" &&
                    it.is_meio_a_meio &&
                    Boolean(it.tamanho) &&
                    swappableSizes.has(it.tamanho!);

                  return (
                    <div
                      key={itemKey}
                      data-testid={`cart-modal-item-${idx}`}
                      className="rounded-2xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-extrabold text-white">
                              {it.tipo_item === "pizza"
                                ? `Pizza ${sizeLabel || ""}`
                                : it.sabor_1_nome}
                            </span>
                            {it.is_meio_a_meio && (
                              <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-[10px] font-bold text-amber-300">
                                ½ + ½
                              </span>
                            )}
                            {it.borda_nome && (
                              <span className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-[10px] font-semibold text-zinc-300">
                                {it.borda_nome}
                              </span>
                            )}
                          </div>

                          {!it.is_meio_a_meio && it.tipo_item === "pizza" && (
                            <p className="text-xs font-bold text-zinc-200 mt-1 mb-0">
                              {it.sabor_1_nome}
                            </p>
                          )}
                        </div>

                        <span className="font-mono text-sm font-black text-emerald-400 shrink-0">
                          {formatBrl(it.preco_unitario * it.quantidade)}
                        </span>
                      </div>

                      {/* Slots Clicáveis de Metades (Mesa de Troca Manual com Etiqueta Dietética + Delta ao vivo) */}
                      {it.is_meio_a_meio && it.sabor_2_nome && (
                        <div className="grid grid-cols-2 gap-2">
                          {([0, 1] as const).map((halfIdx) => {
                            const hName = halfIdx === 0 ? it.sabor_1_nome : it.sabor_2_nome!;
                            const hPrice =
                              halfIdx === 0 ? it.sabor_1_preco : Number(it.sabor_2_preco ?? 0);
                            const diet = getPizzaDietaryBadge(hName);
                            const isSelectedSource =
                              selectedHalfSource?.cartItemId === itemKey &&
                              selectedHalfSource?.halfIndex === halfIdx;
                            const isEligibleTarget =
                              Boolean(selectedHalfSource) &&
                              !isSelectedSource &&
                              Boolean(selectedSourceItem) &&
                              selectedSourceItem?.tamanho === it.tamanho;

                            let previewDelta: number | null = null;
                            if (isEligibleTarget && selectedHalfSource) {
                              const sim = swapPizzaHalves(cartItems, selectedHalfSource, {
                                cartItemId: itemKey,
                                halfIndex: halfIdx,
                              });
                              if (sim.swapped) previewDelta = sim.priceDelta;
                            }

                            return (
                              <button
                                key={`${itemKey}-h-${halfIdx}`}
                                type="button"
                                disabled={!isSwappable}
                                data-testid={`swap-half-slot-${itemKey}-${halfIdx}`}
                                onClick={() => handleTapHalfSlot(it, halfIdx)}
                                className={`p-2.5 rounded-xl border text-left transition space-y-1 ${
                                  isSelectedSource
                                    ? "bg-amber-400 text-zinc-950 border-amber-300 ring-2 ring-amber-300/60 cursor-pointer"
                                    : isEligibleTarget
                                      ? "bg-emerald-500/15 border-emerald-400 text-white hover:bg-emerald-500/25 cursor-pointer"
                                      : swapModeActive && isSwappable
                                        ? "bg-[#121215] border-amber-500/40 text-zinc-100 hover:border-amber-400 cursor-pointer"
                                        : isSwappable
                                          ? "bg-[#121215] border-zinc-800 text-zinc-200 hover:border-zinc-600 cursor-pointer"
                                          : "bg-[#121215] border-zinc-800/70 text-zinc-200 cursor-default"
                                }`}
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <span
                                    className={`text-[10px] font-extrabold uppercase ${
                                      isSelectedSource ? "text-zinc-900" : "text-zinc-400"
                                    }`}
                                  >
                                    ½ {halfIdx === 0 ? "1" : "2"}
                                  </span>
                                  <span
                                    className={`text-[10px] font-mono font-bold ${
                                      isSelectedSource ? "text-zinc-950" : "text-emerald-400"
                                    }`}
                                  >
                                    {formatBrl(hPrice)}
                                  </span>
                                </div>

                                <p
                                  className={`text-xs font-extrabold m-0 leading-tight truncate ${
                                    isSelectedSource ? "text-zinc-950" : "text-white"
                                  }`}
                                >
                                  {hName}
                                </p>

                                <div className="flex items-center justify-between gap-1 flex-wrap">
                                  {diet && (
                                    <span
                                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                        isSelectedSource
                                          ? "bg-black/15 text-zinc-950"
                                          : "bg-zinc-900 text-zinc-300"
                                      }`}
                                    >
                                      {diet.emoji} {diet.label}
                                    </span>
                                  )}
                                  {previewDelta !== null && (
                                    <span
                                      className={`text-[10px] font-mono font-extrabold ml-auto ${
                                        previewDelta < 0
                                          ? "text-emerald-300"
                                          : previewDelta > 0
                                            ? "text-amber-300"
                                            : "text-zinc-300"
                                      }`}
                                    >
                                      {previewDelta < 0
                                        ? `-${formatBrl(Math.abs(previewDelta))}`
                                        : previewDelta > 0
                                          ? `+${formatBrl(previewDelta)}`
                                          : "Mesmo R$"}
                                    </span>
                                  )}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* Ações do Item: Editar, Duplicar (+1) / Diminuir (-1), Remover */}
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-zinc-800/80">
                        <div className="flex items-center gap-3">
                          {it.tipo_item === "pizza" && (
                            <button
                              type="button"
                              data-testid={`cart-modal-edit-${idx}`}
                              onClick={() => onEditItem(it)}
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-400 hover:text-emerald-300 bg-transparent border-0 p-0 cursor-pointer"
                            >
                              <Edit3 size={12} />
                              <span>Editar</span>
                            </button>
                          )}
                          <button
                            type="button"
                            data-testid={`cart-modal-remove-${idx}`}
                            onClick={() => onRemoveItem(itemKey)}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-400 hover:text-rose-300 bg-transparent border-0 p-0 cursor-pointer"
                          >
                            <Trash2 size={12} />
                            <span>Remover</span>
                          </button>
                        </div>

                        <div className="inline-flex items-center gap-1.5 rounded-xl bg-[#121215] border border-zinc-800 px-1.5 py-1">
                          <button
                            type="button"
                            aria-label="Diminuir quantidade"
                            onClick={() => onUpdateQty(itemKey, -1)}
                            className="w-6 h-6 rounded-lg bg-zinc-900 text-zinc-200 border-0 flex items-center justify-center cursor-pointer"
                          >
                            <Minus size={12} />
                          </button>
                          <span className="text-xs font-mono font-bold w-5 text-center">
                            {it.quantidade}
                          </span>
                          <button
                            type="button"
                            aria-label="Duplicar pizza"
                            onClick={() => onUpdateQty(itemKey, 1)}
                            className="w-6 h-6 rounded-lg bg-zinc-900 text-zinc-200 border-0 flex items-center justify-center cursor-pointer"
                          >
                            <Plus size={12} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Recebimento: Entrega vs Retirada no balcão */}
              <div className="space-y-2.5 pt-1">
                <p className="text-[11px] uppercase tracking-wider font-extrabold text-zinc-400 m-0">
                  Recebimento
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-testid="cart-modal-mode-entrega"
                    disabled={!store.aceita_entrega}
                    onClick={() => onSetModalidade("entrega")}
                    className={`p-3 rounded-2xl border text-left cursor-pointer disabled:opacity-40 transition ${
                      modalidade === "entrega"
                        ? "bg-emerald-400 text-zinc-950 border-emerald-300"
                        : "bg-[#09090B] border-zinc-800 text-zinc-200"
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-extrabold">
                      <Truck size={14} />
                      <span>Entrega</span>
                    </div>
                    <div
                      className={`text-[11px] font-mono font-bold mt-0.5 ${
                        modalidade === "entrega" ? "text-zinc-900" : "text-emerald-400"
                      }`}
                    >
                      {store.taxa_entrega > 0 ? `+ ${formatBrl(store.taxa_entrega)}` : "Grátis"}
                    </div>
                  </button>

                  <button
                    type="button"
                    data-testid="cart-modal-mode-retirada"
                    disabled={!store.aceita_retirada}
                    onClick={() => onSetModalidade("retirada")}
                    className={`p-3 rounded-2xl border text-left cursor-pointer disabled:opacity-40 transition ${
                      modalidade === "retirada"
                        ? "bg-emerald-400 text-zinc-950 border-emerald-300"
                        : "bg-[#09090B] border-zinc-800 text-zinc-200"
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-extrabold">
                      <Store size={14} />
                      <span>Retirada no balcão</span>
                    </div>
                    <div
                      className={`text-[11px] font-mono font-bold mt-0.5 ${
                        modalidade === "retirada" ? "text-zinc-900" : "text-emerald-400"
                      }`}
                    >
                      Grátis
                    </div>
                  </button>
                </div>

                {modalidade === "entrega" && (
                  <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-3 space-y-2.5">
                    <span className="text-[11px] font-bold text-zinc-300 flex items-center gap-1.5">
                      <MapPin size={13} className="text-emerald-400" />
                      Endereço de Entrega
                    </span>

                    <button
                      type="button"
                      data-testid="cart-modal-gps-btn"
                      disabled={gpsLoading}
                      onClick={onUseGps}
                      className="w-full p-3 rounded-2xl border border-emerald-400/60 bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-50 text-left flex items-center gap-3 cursor-pointer transition"
                    >
                      <div className="w-9 h-9 rounded-xl bg-emerald-400 text-zinc-950 flex items-center justify-center shrink-0">
                        {gpsLoading ? (
                          <Loader2 size={16} className="animate-spin" />
                        ) : (
                          <Crosshair size={16} />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-extrabold text-emerald-300 m-0">
                          📍 Usar meu GPS para preencher a rua exata
                        </p>
                        <p className="text-[11px] text-zinc-300 m-0 mt-0.5">
                          Identificamos sua rua automaticamente — você só digita o número
                        </p>
                      </div>
                    </button>

                    {enderecoEntrega ? (
                      <div className="flex items-center justify-between gap-2 rounded-xl bg-[#121215] border border-zinc-800 px-3 py-2">
                        <span
                          data-testid="cart-modal-confirmed-address"
                          className="text-xs text-white font-medium"
                        >
                          {enderecoEntrega}
                        </span>
                        <button
                          type="button"
                          onClick={onOpenManualAddress}
                          className="text-[11px] font-bold text-emerald-400 bg-transparent border-0 cursor-pointer shrink-0"
                        >
                          Alterar
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        data-testid="cart-modal-open-address-btn"
                        onClick={onOpenManualAddress}
                        className="w-full py-2.5 px-3 rounded-xl bg-[#121215] border border-dashed border-amber-400/55 text-xs font-bold text-amber-200 text-left cursor-pointer"
                      >
                        Ou digite pelo CEP / nome da rua manualmente →
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Observações */}
              <div>
                <label className="block text-[11px] uppercase tracking-wider font-extrabold text-zinc-400 mb-1.5">
                  Observações (opcional)
                </label>
                <input
                  type="text"
                  value={observacoes}
                  onChange={(e) => onSetObservacoes(e.target.value)}
                  placeholder="Ex.: Sem cebola, cortar em 8 pedaços..."
                  className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-white placeholder-zinc-500 outline-none focus:border-emerald-400"
                />
              </div>

              {/* Comparativo Transparente PIX vs Cartão */}
              <div className="space-y-2">
                <p className="text-[11px] uppercase tracking-wider font-extrabold text-zinc-400 m-0">
                  Forma de Pagamento
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-testid="cart-modal-pay-pix"
                    onClick={() => onSetSelectedPayMethod("pix")}
                    className={`p-3 rounded-2xl border text-left cursor-pointer transition ${
                      selectedPayMethod === "pix"
                        ? "bg-emerald-400 text-zinc-950 border-emerald-300 shadow-[0_0_16px_rgba(52,211,153,0.3)]"
                        : "bg-[#09090B] border-zinc-800 text-zinc-200"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="inline-flex items-center gap-1.5 text-xs font-extrabold">
                        <QrCode size={14} />
                        PIX
                      </span>
                      <span
                        className={`text-[10px] font-extrabold ${
                          selectedPayMethod === "pix" ? "text-zinc-900" : "text-emerald-400"
                        }`}
                      >
                        Sem acréscimo · 0%
                      </span>
                    </div>
                    <div className="text-base font-mono font-black mt-1">
                      {formatBrl(orderBaseTotal)}
                    </div>
                  </button>

                  <button
                    type="button"
                    data-testid="cart-modal-pay-card"
                    onClick={() => onSetSelectedPayMethod("card")}
                    className={`p-3 rounded-2xl border text-left cursor-pointer transition ${
                      selectedPayMethod === "card"
                        ? "bg-emerald-400 text-zinc-950 border-emerald-300 shadow-[0_0_16px_rgba(52,211,153,0.3)]"
                        : "bg-[#09090B] border-zinc-800 text-zinc-200"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="inline-flex items-center gap-1.5 text-xs font-extrabold">
                        <CreditCard size={14} />
                        Cartão
                      </span>
                      <span
                        className={`text-[10px] font-extrabold ${
                          selectedPayMethod === "card" ? "text-zinc-900" : "text-amber-300"
                        }`}
                      >
                        +{formatFeePercentBR(cardCheckoutBreakdown.cardFeePercent)}
                      </span>
                    </div>
                    <div className="text-base font-mono font-black mt-1">
                      {formatBrl(cardCheckoutBreakdown.chargedAmount)}
                    </div>
                  </button>
                </div>

                <div className="rounded-xl bg-[#09090B] border border-zinc-800/80 px-3 py-2 text-[11px] text-zinc-400 space-y-1">
                  <div className="flex justify-between">
                    <span>Subtotal das pizzas/itens</span>
                    <span className="font-mono text-zinc-200">{formatBrl(subtotalCart)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Taxa de entrega</span>
                    <span className="font-mono text-zinc-200">
                      {deliveryFee > 0 ? formatBrl(deliveryFee) : "Grátis"}
                    </span>
                  </div>
                  {selectedPayMethod === "card" && (
                    <div className="flex justify-between text-amber-300">
                      <span>
                        Taxa do cartão (+{formatFeePercentBR(cardCheckoutBreakdown.cardFeePercent)})
                      </span>
                      <span className="font-mono">
                        +{formatBrl(cardCheckoutBreakdown.cardFeeAmount)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between pt-1 border-t border-zinc-800 text-xs font-extrabold text-white">
                    <span>Total ({selectedPayMethod === "pix" ? "PIX" : "Cartão"})</span>
                    <span className="font-mono text-emerald-400">
                      {formatBrl(
                        selectedPayMethod === "pix"
                          ? orderBaseTotal
                          : cardCheckoutBreakdown.chargedAmount,
                      )}
                    </span>
                  </div>
                </div>
              </div>

              {cartErrorMsg && (
                <div
                  data-testid="cart-modal-error"
                  className="rounded-xl bg-rose-500/15 border border-rose-500/40 px-3 py-2 text-xs font-semibold text-rose-200"
                >
                  {cartErrorMsg}
                </div>
              )}
            </>
          )}
        </div>

        {/* Rodapé Fixo com CTA Finalizar Pedido */}
        {cartItems.length > 0 && (
          <div className="px-5 py-3.5 border-t border-zinc-800 bg-[#09090B]/95 shrink-0">
            <button
              type="button"
              data-testid="cart-modal-confirm-order-btn"
              disabled={submittingOrder}
              onClick={onConfirmOrder}
              className="w-full h-12 rounded-2xl bg-emerald-400 hover:bg-emerald-300 disabled:opacity-50 text-zinc-950 border-0 font-extrabold text-sm inline-flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(52,211,153,0.3)] cursor-pointer"
            >
              {submittingOrder ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  <span>Registrando pedido...</span>
                </>
              ) : (
                <>
                  <Check size={16} className="stroke-[3]" />
                  <span>
                    Finalizar Pedido ·{" "}
                    {formatBrl(
                      selectedPayMethod === "pix"
                        ? orderBaseTotal
                        : cardCheckoutBreakdown.chargedAmount,
                    )}
                  </span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default PizzaCartCheckoutModal;
