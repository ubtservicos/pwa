import React, { useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  CheckCircle2,
  GripVertical,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { PIZZA_TAMANHOS, formatBrl } from "@/lib/pizzasCatalog";
import {
  getPizzaDietaryBadge,
  getPizzaItemKey,
  type PizzaCartItem,
} from "@/lib/pizzaCart";
import {
  optimizeHalfAndHalfPizzas,
  swapPizzaHalves,
  type PizzaHalfRef,
} from "@/lib/pizzaComboOptimizer";

export interface PizzaStep3ReorderBoardProps {
  pizzas: PizzaCartItem[];
  onReplacePizzas: (nextPizzas: PizzaCartItem[], feedbackMsg?: string) => void;
  onGoToStep2: () => void;
}

export function PizzaStep3ReorderBoard({
  pizzas,
  onReplacePizzas,
  onGoToStep2,
}: PizzaStep3ReorderBoardProps) {
  const [selectedSource, setSelectedSource] = useState<PizzaHalfRef | null>(null);
  const [draggingSource, setDraggingSource] = useState<PizzaHalfRef | null>(null);
  const [dragOverSlotKey, setDragOverSlotKey] = useState<string | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<PizzaCartItem[] | null>(null);
  const pointerDragActiveRef = useRef(false);

  const optimization = useMemo(() => optimizeHalfAndHalfPizzas(pizzas), [pizzas]);

  const swappableSizes = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of pizzas) {
      if (p.tipo_item === "pizza" && p.is_meio_a_meio && p.tamanho) {
        counts.set(p.tamanho, (counts.get(p.tamanho) || 0) + p.quantidade);
      }
    }
    const set = new Set<string>();
    for (const [sz, c] of counts.entries()) {
      if (c >= 2) set.add(sz);
    }
    return set;
  }, [pizzas]);

  const hasSwappableHalfPizzas = swappableSizes.size > 0;

  const activeSourceRef = draggingSource || selectedSource;
  const activeSourceItem = useMemo(() => {
    if (!activeSourceRef) return null;
    return pizzas.find((p) => getPizzaItemKey(p) === activeSourceRef.cartItemId) || null;
  }, [pizzas, activeSourceRef]);

  const executeSwap = (source: PizzaHalfRef, target: PizzaHalfRef) => {
    const res = swapPizzaHalves(pizzas, source, target);
    if (!res.swapped) return;
    setUndoSnapshot(pizzas);
    setSelectedSource(null);
    setDraggingSource(null);
    setDragOverSlotKey(null);
    const deltaMsg =
      res.priceDelta < 0
        ? `Você economizou ${formatBrl(Math.abs(res.priceDelta))}!`
        : res.priceDelta > 0
          ? `Subtotal atualizado: ${formatBrl(res.nextTotal)}.`
          : "Metades reorganizadas sem alterar o valor.";
    onReplacePizzas(res.items, `Metades trocadas! ${deltaMsg}`);
  };

  const handleTapSlot = (pizza: PizzaCartItem, halfIndex: 0 | 1) => {
    if (!pizza.tamanho || !swappableSizes.has(pizza.tamanho)) return;
    const itemKey = getPizzaItemKey(pizza);
    if (!selectedSource) {
      setSelectedSource({ cartItemId: itemKey, halfIndex });
      return;
    }
    if (selectedSource.cartItemId === itemKey && selectedSource.halfIndex === halfIndex) {
      setSelectedSource(null);
      return;
    }
    const srcPizza = pizzas.find((p) => getPizzaItemKey(p) === selectedSource.cartItemId);
    if (srcPizza && srcPizza.tamanho !== pizza.tamanho) {
      setSelectedSource({ cartItemId: itemKey, halfIndex });
      return;
    }
    executeSwap(selectedSource, { cartItemId: itemKey, halfIndex });
  };

  // HTML5 Drag & Drop (desktop mouse + testes)
  const handleDragStart = (
    e: React.DragEvent,
    pizza: PizzaCartItem,
    halfIndex: 0 | 1,
  ) => {
    if (!pizza.tamanho || !swappableSizes.has(pizza.tamanho)) return;
    const ref: PizzaHalfRef = { cartItemId: getPizzaItemKey(pizza), halfIndex };
    setDraggingSource(ref);
    setSelectedSource(null);
    try {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("application/json", JSON.stringify(ref));
    } catch {
      // jsdom fallback
    }
  };

  const handleDragOver = (
    e: React.DragEvent,
    pizza: PizzaCartItem,
    halfIndex: 0 | 1,
  ) => {
    if (!pizza.tamanho || !swappableSizes.has(pizza.tamanho)) return;
    e.preventDefault();
    const key = `${getPizzaItemKey(pizza)}:${halfIndex}`;
    if (dragOverSlotKey !== key) setDragOverSlotKey(key);
  };

  const handleDrop = (
    e: React.DragEvent,
    pizza: PizzaCartItem,
    halfIndex: 0 | 1,
  ) => {
    e.preventDefault();
    setDragOverSlotKey(null);
    let src = draggingSource;
    if (!src) {
      try {
        const raw = e.dataTransfer.getData("application/json");
        if (raw) src = JSON.parse(raw) as PizzaHalfRef;
      } catch {
        // ignore
      }
    }
    setDraggingSource(null);
    if (!src) return;
    executeSwap(src, { cartItemId: getPizzaItemKey(pizza), halfIndex });
  };

  // Touch Pointer Drag (somente na alça ⠿ para não interferir com scroll da tela)
  const handleGripPointerDown = (
    e: React.PointerEvent,
    pizza: PizzaCartItem,
    halfIndex: 0 | 1,
  ) => {
    if (e.pointerType === "mouse") return; // Mouse usa HTML5 DnD + clique
    if (!pizza.tamanho || !swappableSizes.has(pizza.tamanho)) return;
    e.stopPropagation();
    pointerDragActiveRef.current = true;
    const ref: PizzaHalfRef = { cartItemId: getPizzaItemKey(pizza), halfIndex };
    setDraggingSource(ref);
    setSelectedSource(null);
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // fallback
    }
  };

  const handleGripPointerMove = (e: React.PointerEvent) => {
    if (!pointerDragActiveRef.current || !draggingSource) return;
    if (typeof document.elementFromPoint !== "function") return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const slotEl = el?.closest?.("[data-swap-slot-key]") as HTMLElement | null;
    const slotKey = slotEl?.getAttribute("data-swap-slot-key") || null;
    setDragOverSlotKey(slotKey);
  };

  const handleGripPointerUp = (e: React.PointerEvent) => {
    if (!pointerDragActiveRef.current || !draggingSource) return;
    pointerDragActiveRef.current = false;
    let targetKey = dragOverSlotKey;
    if (!targetKey && typeof document.elementFromPoint === "function") {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const slotEl = el?.closest?.("[data-swap-slot-key]") as HTMLElement | null;
      targetKey = slotEl?.getAttribute("data-swap-slot-key") || null;
    }
    const src = draggingSource;
    setDraggingSource(null);
    setDragOverSlotKey(null);
    if (!targetKey) return;
    const lastColon = targetKey.lastIndexOf(":");
    if (lastColon <= 0) return;
    const targetItemId = targetKey.slice(0, lastColon);
    const targetHalfIdx = Number(targetKey.slice(lastColon + 1)) as 0 | 1;
    if (targetHalfIdx === 0 || targetHalfIdx === 1) {
      executeSwap(src, { cartItemId: targetItemId, halfIndex: targetHalfIdx });
    }
  };

  const handleOptimizeAll = () => {
    if (!optimization.hasSavings) return;
    setUndoSnapshot(pizzas);
    setSelectedSource(null);
    setDraggingSource(null);
    onReplacePizzas(
      optimization.optimizedCartItems,
      `Otimização aplicada! Você economizou ${formatBrl(optimization.savingsAmount)}.`,
    );
  };

  const handleUndo = () => {
    if (!undoSnapshot) return;
    onReplacePizzas(undoSnapshot, "Combinação anterior restaurada.");
    setUndoSnapshot(null);
    setSelectedSource(null);
  };

  return (
    <div data-testid="wizard-step-3" className="space-y-4">
      <div className="w-full space-y-1">
        <h2 data-testid="wizard-step-title" className="w-full text-base font-extrabold text-white m-0">
          Reorganize os sabores
        </h2>
        <p className="w-full text-xs text-zinc-400 m-0">
          {hasSwappableHalfPizzas
            ? "Arraste qualquer metade (⠿) para outra pizza do mesmo tamanho ou toque em 2 metades para trocar de lugar."
            : "Confira como suas pizzas ficaram montadas. Se quiser combinar metades, você pode voltar ao passo anterior."}
        </p>
      </div>

      {/* Card Otimizador Automático de Economia */}
      {optimization.hasSavings && (
        <div
          data-testid="wizard-step3-optimizer-card"
          className="rounded-2xl bg-amber-500/15 border border-amber-400/50 p-3.5 space-y-2.5"
        >
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-400 text-zinc-950 flex items-center justify-center shrink-0">
              <Sparkles size={18} />
            </div>
            <div>
              <p className="text-xs font-extrabold text-amber-200 m-0">
                ⚡ Combinação mais barata disponível!
              </p>
              <p className="text-[11px] text-zinc-200 mt-0.5 mb-0">
                Reagrupando seus sabores do mesmo tamanho você economiza{" "}
                <strong className="font-mono text-amber-300">
                  {formatBrl(optimization.savingsAmount)}
                </strong>
                . Depois ainda pode trocar manualmente (ex.: separar vegetariana ou doce).
              </p>
            </div>
          </div>
          <button
            type="button"
            data-testid="wizard-step3-optimize-btn"
            onClick={handleOptimizeAll}
            className="w-full h-11 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 border-0 font-extrabold text-xs cursor-pointer shadow-[0_0_16px_rgba(251,191,36,0.35)]"
          >
            ⚡ Otimizar e Economizar {formatBrl(optimization.savingsAmount)}
          </button>
        </div>
      )}

      {/* Barra de status da troca + Desfazer */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        {hasSwappableHalfPizzas ? (
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-zinc-900 border border-zinc-700 text-[11px] font-bold text-zinc-200">
            <ArrowLeftRight size={12} className="text-emerald-400" />
            <span>Arraste (⠿) ou toque em 2 metades</span>
          </span>
        ) : (
          <button
            type="button"
            onClick={onGoToStep2}
            className="px-3 py-1.5 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-bold text-emerald-300 cursor-pointer"
          >
            ← Ajustar tamanhos ou ½ + ½
          </button>
        )}

        {undoSnapshot && (
          <button
            type="button"
            data-testid="wizard-step3-undo-btn"
            onClick={handleUndo}
            className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-emerald-400/50 text-xs font-extrabold text-emerald-300 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw size={13} />
            <span>Desfazer</span>
          </button>
        )}
      </div>

      {/* Aviso de instrução quando há metade selecionada/arrastada */}
      {activeSourceRef && activeSourceItem && (
        <div
          data-testid="wizard-step3-swap-hint"
          className="rounded-xl bg-amber-400/15 border border-amber-400/50 px-3 py-2 text-xs font-bold text-amber-200 flex items-center justify-between gap-2"
        >
          <span>
            Solte ou toque em outra metade (
            {PIZZA_TAMANHOS.find((t) => t.key === activeSourceItem.tamanho)?.label}) para trocar com{" "}
            <strong className="text-white">
              {activeSourceRef.halfIndex === 0
                ? activeSourceItem.sabor_1_nome
                : activeSourceItem.sabor_2_nome}
            </strong>
          </span>
          <button
            type="button"
            onClick={() => {
              setSelectedSource(null);
              setDraggingSource(null);
            }}
            className="text-[11px] font-extrabold text-amber-300 bg-transparent border-0 cursor-pointer shrink-0"
          >
            Cancelar
          </button>
        </div>
      )}

      {/* Aviso quando não há pizzas meia-a-meia trocáveis */}
      {!hasSwappableHalfPizzas && pizzas.length > 0 && (
        <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/35 p-3.5 flex items-center gap-2.5 text-xs text-emerald-200">
          <CheckCircle2 size={18} className="text-emerald-400 shrink-0" />
          <span>
            Sua montagem já está pronta! Você pode avançar direto para escolher as bordas.
          </span>
        </div>
      )}

      {/* Mesa de Inventário das Pizzas */}
      <div className="space-y-3">
        {pizzas.map((pizza, idx) => {
          const itemKey = getPizzaItemKey(pizza);
          const sizeLabel =
            PIZZA_TAMANHOS.find((t) => t.key === pizza.tamanho)?.label || pizza.tamanho || "Grande";
          const canSwapThis =
            pizza.is_meio_a_meio && Boolean(pizza.tamanho) && swappableSizes.has(pizza.tamanho!);

          return (
            <div
              key={itemKey}
              data-testid={`step3-pizza-card-${idx}`}
              className="rounded-2xl bg-[#121215] border border-zinc-800 p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-lg bg-zinc-900 border border-zinc-700 text-[11px] font-extrabold text-white">
                    Pizza {idx + 1} · {sizeLabel}
                  </span>
                  <span className="text-[10px] font-bold uppercase text-amber-300">
                    {pizza.is_meio_a_meio ? "½ + ½" : "Inteira"}
                  </span>
                </div>
                <span className="font-mono text-sm font-black text-emerald-400">
                  {formatBrl(pizza.preco_unitario * pizza.quantidade)}
                </span>
              </div>

              {pizza.is_meio_a_meio && pizza.sabor_2_nome ? (
                <div className="grid grid-cols-2 gap-2">
                  {([0, 1] as const).map((halfIdx) => {
                    const hName = halfIdx === 0 ? pizza.sabor_1_nome : pizza.sabor_2_nome!;
                    const hPrice =
                      halfIdx === 0 ? pizza.sabor_1_preco : Number(pizza.sabor_2_preco ?? 0);
                    const diet = getPizzaDietaryBadge(hName);
                    const slotKey = `${itemKey}:${halfIdx}`;
                    const isSource =
                      activeSourceRef?.cartItemId === itemKey &&
                      activeSourceRef?.halfIndex === halfIdx;
                    const isOver = dragOverSlotKey === slotKey && !isSource;
                    const isEligibleTarget =
                      Boolean(activeSourceRef) &&
                      !isSource &&
                      Boolean(activeSourceItem) &&
                      activeSourceItem?.tamanho === pizza.tamanho;

                    let previewDelta: number | null = null;
                    if (isEligibleTarget && activeSourceRef) {
                      const sim = swapPizzaHalves(pizzas, activeSourceRef, {
                        cartItemId: itemKey,
                        halfIndex: halfIdx,
                      });
                      if (sim.swapped) previewDelta = sim.priceDelta;
                    }

                    return (
                      <div
                        key={slotKey}
                        data-swap-slot-key={slotKey}
                        data-testid={`step3-half-slot-${itemKey}-${halfIdx}`}
                        draggable={canSwapThis}
                        onDragStart={(e) => handleDragStart(e, pizza, halfIdx)}
                        onDragOver={(e) => handleDragOver(e, pizza, halfIdx)}
                        onDragLeave={() => {
                          if (dragOverSlotKey === slotKey) setDragOverSlotKey(null);
                        }}
                        onDrop={(e) => handleDrop(e, pizza, halfIdx)}
                        onDragEnd={() => {
                          setDraggingSource(null);
                          setDragOverSlotKey(null);
                        }}
                        onClick={() => handleTapSlot(pizza, halfIdx)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            handleTapSlot(pizza, halfIdx);
                          }
                        }}
                        className={`p-2.5 rounded-xl border transition select-none space-y-1 ${
                          isSource
                            ? "bg-amber-400 text-zinc-950 border-amber-300 ring-2 ring-amber-300/70 cursor-grabbing"
                            : isOver
                              ? "bg-emerald-400/25 border-emerald-300 ring-2 ring-emerald-400 text-white"
                              : isEligibleTarget
                                ? "bg-emerald-500/15 border-emerald-400/70 text-white hover:bg-emerald-500/25 cursor-pointer"
                                : canSwapThis
                                  ? "bg-[#09090B] border-zinc-700 text-zinc-100 hover:border-amber-400/60 cursor-grab"
                                  : "bg-[#09090B] border-zinc-800 text-zinc-200 cursor-default"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="inline-flex items-center gap-1">
                            {canSwapThis && (
                              <span
                                onPointerDown={(e) => handleGripPointerDown(e, pizza, halfIdx)}
                                onPointerMove={handleGripPointerMove}
                                onPointerUp={handleGripPointerUp}
                                onPointerCancel={() => {
                                  pointerDragActiveRef.current = false;
                                  setDraggingSource(null);
                                  setDragOverSlotKey(null);
                                }}
                                className={`touch-none p-0.5 -ml-0.5 rounded ${
                                  isSource ? "text-zinc-900" : "text-zinc-400"
                                }`}
                                aria-label="Arrastar metade"
                              >
                                <GripVertical size={13} />
                              </span>
                            )}
                            <span
                              className={`text-[10px] font-extrabold uppercase ${
                                isSource ? "text-zinc-900" : "text-zinc-400"
                              }`}
                            >
                              ½ {halfIdx === 0 ? "1" : "2"}
                            </span>
                          </span>
                          <span
                            className={`text-[10px] font-mono font-bold ${
                              isSource ? "text-zinc-950" : "text-emerald-400"
                            }`}
                          >
                            {formatBrl(hPrice)}
                          </span>
                        </div>

                        <p
                          className={`text-xs font-extrabold m-0 leading-tight truncate ${
                            isSource ? "text-zinc-950" : "text-white"
                          }`}
                        >
                          {hName}
                        </p>

                        <div className="flex items-center justify-between gap-1 flex-wrap">
                          {diet && (
                            <span
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                isSource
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
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2 flex items-center justify-between">
                  <span className="text-xs font-bold text-zinc-200">{pizza.sabor_1_nome}</span>
                  <span className="text-[11px] text-zinc-400">Pizza inteira</span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default PizzaStep3ReorderBoard;
