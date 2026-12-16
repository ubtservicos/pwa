import React, { useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  CheckCircle2,
  GripVertical,
  Hand,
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

interface ActivePointerGhost {
  source: PizzaHalfRef;
  sourceSlotKey: string;
  name: string;
  price: number;
  size: string;
  x: number;
  y: number;
  width: number;
}

interface PendingPointerStart {
  pointerId: number;
  source: PizzaHalfRef;
  sourceSlotKey: string;
  name: string;
  price: number;
  size: string;
  startX: number;
  startY: number;
  width: number;
}

const DRAG_THRESHOLD_PX = 6;

function findSlotUnderPoint(
  clientX: number,
  clientY: number,
  expectedSize: string,
  sourceSlotKey: string,
): string | null {
  if (typeof document === "undefined") return null;

  const inspectList = (els: Element[]): string | null => {
    for (const el of els) {
      const slotEl = el.closest?.("[data-pizza-half-slot]") as HTMLElement | null;
      if (!slotEl) continue;
      const key = slotEl.getAttribute("data-swap-slot-key");
      const sz = slotEl.getAttribute("data-pizza-size");
      if (key && key !== sourceSlotKey && sz === expectedSize) {
        return key;
      }
    }
    return null;
  };

  if (typeof document.elementsFromPoint === "function") {
    const found = inspectList(document.elementsFromPoint(clientX, clientY));
    if (found) return found;
  }
  if (typeof document.elementFromPoint === "function") {
    const el = document.elementFromPoint(clientX, clientY);
    if (el) return inspectList([el]);
  }
  return null;
}

export function PizzaStep3ReorderBoard({
  pizzas,
  onReplacePizzas,
  onGoToStep2,
}: PizzaStep3ReorderBoardProps) {
  const [selectedSource, setSelectedSource] = useState<PizzaHalfRef | null>(null);
  const [html5DragSource, setHtml5DragSource] = useState<PizzaHalfRef | null>(null);
  const [pointerGhost, setPointerGhost] = useState<ActivePointerGhost | null>(null);
  const [dragOverSlotKey, setDragOverSlotKey] = useState<string | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<PizzaCartItem[] | null>(null);
  const [justSwappedSlotKey, setJustSwappedSlotKey] = useState<string | null>(null);

  const pendingPointerRef = useRef<PendingPointerStart | null>(null);
  const pointerGhostRef = useRef<ActivePointerGhost | null>(null);
  const dragOverSlotKeyRef = useRef<string | null>(null);
  const suppressNextClickRef = useRef(false);

  const updatePointerGhost = (next: ActivePointerGhost | null) => {
    pointerGhostRef.current = next;
    setPointerGhost(next);
  };

  const updateDragOverSlotKey = (next: string | null) => {
    dragOverSlotKeyRef.current = next;
    setDragOverSlotKey(next);
  };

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

  const activeSourceRef = pointerGhost?.source || html5DragSource || selectedSource;
  const activeSourceItem = useMemo(() => {
    if (!activeSourceRef) return null;
    return pizzas.find((p) => getPizzaItemKey(p) === activeSourceRef.cartItemId) || null;
  }, [pizzas, activeSourceRef]);

  const executeSwap = (source: PizzaHalfRef, target: PizzaHalfRef) => {
    const res = swapPizzaHalves(pizzas, source, target);
    if (!res.swapped) return;
    setUndoSnapshot(pizzas);
    setSelectedSource(null);
    setHtml5DragSource(null);
    updatePointerGhost(null);
    updateDragOverSlotKey(null);
    const targetKey = `${target.cartItemId}:${target.halfIndex}`;
    setJustSwappedSlotKey(targetKey);
    window.setTimeout(() => setJustSwappedSlotKey(null), 900);
    const deltaMsg =
      res.priceDelta < 0
        ? `Você economizou ${formatBrl(Math.abs(res.priceDelta))}!`
        : res.priceDelta > 0
          ? `Subtotal atualizado: ${formatBrl(res.nextTotal)}.`
          : "Metades reorganizadas sem alterar o valor.";
    onReplacePizzas(res.items, `Metades trocadas! ${deltaMsg}`);
  };

  const handleTapSlot = (pizza: PizzaCartItem, halfIndex: 0 | 1) => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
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

  // Pointer Events Unificados (iOS, Android, Chrome DevTools Emulador e Mouse Desktop)
  const handleSlotPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    pizza: PizzaCartItem,
    halfIndex: 0 | 1,
  ) => {
    if (!pizza.tamanho || !swappableSizes.has(pizza.tamanho)) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;

    const itemKey = getPizzaItemKey(pizza);
    const slotKey = `${itemKey}:${halfIndex}`;
    const name = halfIndex === 0 ? pizza.sabor_1_nome : pizza.sabor_2_nome || "";
    const price = halfIndex === 0 ? pizza.sabor_1_preco : Number(pizza.sabor_2_preco ?? 0);
    const rect = e.currentTarget.getBoundingClientRect();

    pendingPointerRef.current = {
      pointerId: e.pointerId,
      source: { cartItemId: itemKey, halfIndex },
      sourceSlotKey: slotKey,
      name,
      price,
      size: pizza.tamanho,
      startX: e.clientX,
      startY: e.clientY,
      width: Math.max(140, Math.min(rect.width || 168, 220)),
    };

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // jsdom / Safari fallback
    }
  };

  const handleSlotPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pending = pendingPointerRef.current;
    if (!pending || pending.pointerId !== e.pointerId) return;

    const dist = Math.hypot(e.clientX - pending.startX, e.clientY - pending.startY);
    if (!pointerGhostRef.current && dist < DRAG_THRESHOLD_PX) return;

    if (e.cancelable) {
      e.preventDefault();
    }

    if (!pointerGhostRef.current) {
      setSelectedSource(null);
      suppressNextClickRef.current = true;
    }

    updatePointerGhost({
      source: pending.source,
      sourceSlotKey: pending.sourceSlotKey,
      name: pending.name,
      price: pending.price,
      size: pending.size,
      x: e.clientX,
      y: e.clientY,
      width: pending.width,
    });

    const hoveredKey = findSlotUnderPoint(
      e.clientX,
      e.clientY,
      pending.size,
      pending.sourceSlotKey,
    );
    updateDragOverSlotKey(hoveredKey);
  };

  const handleSlotPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const pending = pendingPointerRef.current;
    if (!pending || pending.pointerId !== e.pointerId) return;
    pendingPointerRef.current = null;

    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }

    const wasDragging = Boolean(pointerGhostRef.current);
    if (!wasDragging) return;

    const targetKey =
      findSlotUnderPoint(e.clientX, e.clientY, pending.size, pending.sourceSlotKey) ||
      dragOverSlotKeyRef.current;

    updatePointerGhost(null);
    updateDragOverSlotKey(null);

    window.setTimeout(() => {
      suppressNextClickRef.current = false;
    }, 50);

    if (!targetKey) return;
    const lastColon = targetKey.lastIndexOf(":");
    if (lastColon <= 0) return;
    const targetItemId = targetKey.slice(0, lastColon);
    const targetHalfIdx = Number(targetKey.slice(lastColon + 1)) as 0 | 1;
    if (targetHalfIdx === 0 || targetHalfIdx === 1) {
      executeSwap(pending.source, { cartItemId: targetItemId, halfIndex: targetHalfIdx });
    }
  };

  const handleSlotPointerCancel = () => {
    pendingPointerRef.current = null;
    updatePointerGhost(null);
    updateDragOverSlotKey(null);
    suppressNextClickRef.current = false;
  };

  // Fallback HTML5 Drag & Drop (compatibilidade com testes automatizados)
  const handleDragStart = (
    e: React.DragEvent,
    pizza: PizzaCartItem,
    halfIndex: 0 | 1,
  ) => {
    if (!pizza.tamanho || !swappableSizes.has(pizza.tamanho)) return;
    const ref: PizzaHalfRef = { cartItemId: getPizzaItemKey(pizza), halfIndex };
    setHtml5DragSource(ref);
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
    let src = html5DragSource;
    if (!src) {
      try {
        const raw = e.dataTransfer.getData("application/json");
        if (raw) src = JSON.parse(raw) as PizzaHalfRef;
      } catch {
        // ignore
      }
    }
    setHtml5DragSource(null);
    if (!src) return;
    executeSwap(src, { cartItemId: getPizzaItemKey(pizza), halfIndex });
  };

  const handleOptimizeAll = () => {
    if (!optimization.hasSavings) return;
    setUndoSnapshot(pizzas);
    setSelectedSource(null);
    setHtml5DragSource(null);
    setPointerGhost(null);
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
            ? "Combine os sabores mais caros na mesma pizza para pagar menos — ou organize do seu jeito."
            : "Confira como suas pizzas ficaram montadas. Se quiser combinar metades, você pode voltar ao passo anterior."}
        </p>
      </div>

      {/* HERO CARD DE ECONOMIA IMPOSSÍVEL DE PASSAR BATIDO */}
      {optimization.hasSavings && (
        <div
          data-testid="wizard-step3-optimizer-card"
          className="rounded-2xl bg-gradient-to-br from-amber-500/25 via-emerald-500/15 to-[#121215] border-2 border-amber-400/75 shadow-[0_0_26px_rgba(251,191,36,0.22)] p-4 space-y-3"
        >
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-400 text-zinc-950 flex items-center justify-center shrink-0 shadow-[0_0_16px_rgba(251,191,36,0.45)]">
              <Sparkles size={20} />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <p
                data-testid="wizard-step3-economy-hero-title"
                className="text-sm font-black text-amber-200 m-0 leading-snug"
              >
                💰 Economize {formatBrl(optimization.savingsAmount)} mantendo os mesmos sabores!
              </p>
              <div
                data-testid="wizard-step3-economy-comparison"
                className="inline-flex items-center gap-2 flex-wrap text-xs font-mono bg-[#09090B]/80 border border-amber-400/35 rounded-lg px-2.5 py-1"
              >
                <span className="text-zinc-400 line-through">
                  Atual: {formatBrl(optimization.originalHalfTotal)}
                </span>
                <span className="text-amber-300 font-black">→</span>
                <span className="text-emerald-300 font-black">
                  Reorganizado: {formatBrl(optimization.optimizedHalfTotal)}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            data-testid="wizard-step3-optimize-btn"
            onClick={handleOptimizeAll}
            className="w-full h-12 rounded-xl bg-amber-400 hover:bg-amber-300 active:bg-amber-500 text-zinc-950 border-0 font-extrabold text-sm cursor-pointer shadow-[0_0_20px_rgba(251,191,36,0.4)] transition"
          >
            Aplicar combinação mais barata (-{formatBrl(optimization.savingsAmount)})
          </button>
        </div>
      )}

      {/* Dica visual curta com ícone de mão/alça ⠿ */}
      {hasSwappableHalfPizzas && (
        <div
          data-testid="wizard-step3-drag-tip"
          className="rounded-xl bg-[#121215] border border-zinc-800 px-3 py-2.5 flex items-start gap-2.5 text-xs text-zinc-300"
        >
          <span className="inline-flex items-center gap-0.5 text-amber-300 shrink-0 mt-0.5">
            <Hand size={14} />
            <GripVertical size={13} />
          </span>
          <span>
            <strong className="text-white">Dica:</strong> você também pode{" "}
            <strong className="text-amber-200">arrastar qualquer metade</strong> para outra pizza do
            mesmo tamanho (ou tocar em duas metades para trocar).
          </span>
        </div>
      )}

      {/* Barra de status / Desfazer */}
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

      {/* Aviso de instrução quando há metade selecionada no modo 1 toque para trocar */}
      {selectedSource && !pointerGhost && activeSourceItem && (
        <div
          data-testid="wizard-step3-swap-hint"
          className="rounded-xl bg-emerald-500/15 border border-emerald-400/60 px-3 py-2 text-xs font-bold text-emerald-200 flex items-center justify-between gap-2"
        >
          <span>
            Toque em outra metade ou pizza (
            {PIZZA_TAMANHOS.find((t) => t.key === activeSourceItem.tamanho)?.label}) para trocar com{" "}
            <strong className="text-white">
              {selectedSource.halfIndex === 0
                ? activeSourceItem.sabor_1_nome
                : activeSourceItem.sabor_2_nome}
            </strong>
          </span>
          <button
            type="button"
            onClick={() => setSelectedSource(null)}
            className="text-[11px] font-extrabold text-emerald-300 bg-transparent border-0 cursor-pointer shrink-0"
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
                    const isPointerDraggingOrigin = pointerGhost?.sourceSlotKey === slotKey;
                    const isSelectedOrigin =
                      !pointerGhost &&
                      activeSourceRef?.cartItemId === itemKey &&
                      activeSourceRef?.halfIndex === halfIdx;
                    const isOver = dragOverSlotKey === slotKey && !isPointerDraggingOrigin;
                    const isEligibleTarget =
                      Boolean(activeSourceRef) &&
                      !isPointerDraggingOrigin &&
                      !isSelectedOrigin &&
                      Boolean(activeSourceItem) &&
                      activeSourceItem?.tamanho === pizza.tamanho;
                    const isJustSwapped = justSwappedSlotKey === slotKey;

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
                        data-pizza-half-slot="true"
                        data-pizza-size={pizza.tamanho || ""}
                        data-swap-slot-key={slotKey}
                        data-testid={`step3-half-slot-${itemKey}-${halfIdx}`}
                        onPointerDown={(e) => handleSlotPointerDown(e, pizza, halfIdx)}
                        onPointerMove={handleSlotPointerMove}
                        onPointerUp={handleSlotPointerUp}
                        onPointerCancel={handleSlotPointerCancel}
                        onDragStart={(e) => handleDragStart(e, pizza, halfIdx)}
                        onDragOver={(e) => handleDragOver(e, pizza, halfIdx)}
                        onDragLeave={() => {
                          if (dragOverSlotKey === slotKey) setDragOverSlotKey(null);
                        }}
                        onDrop={(e) => handleDrop(e, pizza, halfIdx)}
                        onDragEnd={() => {
                          setHtml5DragSource(null);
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
                        style={canSwapThis ? { touchAction: "none" } : undefined}
                        className={`relative p-2.5 rounded-xl border transition-all duration-150 select-none space-y-1 ${
                          canSwapThis ? "touch-none" : ""
                        } ${
                          isPointerDraggingOrigin
                            ? "opacity-35 border-dashed border-amber-400/70 bg-amber-500/10"
                            : isSelectedOrigin
                              ? "bg-emerald-400 text-zinc-950 border-emerald-300 ring-2 ring-emerald-300/80 cursor-grabbing"
                              : isOver
                                ? "bg-emerald-500/20 border-emerald-400 ring-2 ring-emerald-400 scale-[1.03] text-white shadow-[0_0_20px_rgba(52,211,153,0.35)]"
                                : isJustSwapped
                                  ? "bg-emerald-500/25 border-emerald-400 ring-2 ring-emerald-400/60 text-white"
                                  : isEligibleTarget
                                    ? "bg-emerald-500/10 border-emerald-400/60 text-white hover:bg-emerald-500/20 cursor-pointer"
                                    : canSwapThis
                                      ? "bg-[#09090B] border-zinc-700 text-zinc-100 hover:border-amber-400/60 cursor-grab"
                                      : "bg-[#09090B] border-zinc-800 text-zinc-200 cursor-default"
                        }`}
                      >
                        {isOver && (
                          <span
                            data-testid="step3-drop-target-badge"
                            className="inline-block px-1.5 py-0.5 rounded-md bg-emerald-400 text-zinc-950 text-[9px] font-black uppercase tracking-wider mb-0.5"
                          >
                            Solte para trocar
                          </span>
                        )}

                        <div className="flex items-center justify-between gap-1">
                          <span className="inline-flex items-center gap-1">
                            {canSwapThis && (
                              <span
                                className={`p-0.5 -ml-0.5 rounded ${
                                  isSelectedOrigin ? "text-zinc-900" : "text-amber-300"
                                }`}
                                aria-label="Arrastar metade"
                              >
                                <GripVertical size={13} />
                              </span>
                            )}
                            <span
                              className={`text-[10px] font-extrabold uppercase ${
                                isSelectedOrigin ? "text-zinc-900" : "text-zinc-400"
                              }`}
                            >
                              ½ {halfIdx === 0 ? "1" : "2"}
                            </span>
                          </span>
                          <span
                            className={`text-[10px] font-mono font-bold ${
                              isSelectedOrigin ? "text-zinc-950" : "text-emerald-400"
                            }`}
                          >
                            {formatBrl(hPrice)}
                          </span>
                        </div>

                        <p
                          className={`text-xs font-extrabold m-0 leading-tight truncate ${
                            isSelectedOrigin ? "text-zinc-950" : "text-white"
                          }`}
                        >
                          {hName}
                        </p>

                        <div className="flex items-center justify-between gap-1 flex-wrap">
                          {diet && (
                            <span
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                isSelectedOrigin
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

      {/* CARD GHOST FLUTUANTE ANIMADO DURANTE ARRASTE POINTER (iOS / Android / Emulador / Mouse) */}
      {pointerGhost && (
        <div
          data-testid="step3-drag-ghost"
          className="fixed z-[9999] pointer-events-none rounded-xl bg-zinc-950/95 border-2 border-amber-400 shadow-[0_14px_36px_rgba(251,191,36,0.45)] p-2.5 text-white select-none"
          style={{
            left: `${pointerGhost.x}px`,
            top: `${pointerGhost.y}px`,
            width: `${pointerGhost.width}px`,
            transform: "translate(-50%, -50%) scale(1.05) rotate(1deg)",
          }}
        >
          <div className="flex items-center justify-between gap-1 mb-0.5">
            <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase text-amber-300">
              <GripVertical size={12} />
              Arrastando
            </span>
            <span className="text-[10px] font-mono font-extrabold text-emerald-400">
              {formatBrl(pointerGhost.price)}
            </span>
          </div>
          <p className="text-xs font-extrabold text-white m-0 truncate">{pointerGhost.name}</p>
        </div>
      )}
    </div>
  );
}

export default PizzaStep3ReorderBoard;
