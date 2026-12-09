import { useMemo } from "react";
import { ChevronRight, ShoppingBag, Sparkles } from "lucide-react";
import { PIZZA_TAMANHOS, formatBrl } from "@/lib/pizzasCatalog";
import type { PizzaCartItem } from "@/lib/pizzaCart";

export interface PizzaFloatingCartHudProps {
  cartItems: PizzaCartItem[];
  subtotal: number;
  savingsAmount: number;
  pulseKey?: number;
  onOpenCart: () => void;
}

export function PizzaFloatingCartHud({
  cartItems,
  subtotal,
  savingsAmount,
  pulseKey = 0,
  onOpenCart,
}: PizzaFloatingCartHudProps) {
  const { totalPizzas, totalItems, previewLine } = useMemo(() => {
    let pizzasCount = 0;
    let itemsCount = 0;
    const parts: string[] = [];

    for (const it of cartItems) {
      itemsCount += it.quantidade;
      if (it.tipo_item === "pizza") pizzasCount += it.quantidade;
      const sizeShort = it.tamanho
        ? PIZZA_TAMANHOS.find((t) => t.key === it.tamanho)?.label || it.tamanho
        : null;
      const flavorLabel =
        it.is_meio_a_meio && it.sabor_2_nome
          ? `½ ${it.sabor_1_nome} + ½ ${it.sabor_2_nome}`
          : it.sabor_1_nome;
      parts.push(`${it.quantidade}x ${sizeShort ? `${sizeShort} ` : ""}${flavorLabel}`);
    }

    return {
      totalPizzas: pizzasCount,
      totalItems: itemsCount,
      previewLine: parts.join(" · "),
    };
  }, [cartItems]);

  if (cartItems.length === 0 || totalItems === 0) return null;

  const badgeText =
    totalPizzas > 0
      ? `🍕 ${totalPizzas} ${totalPizzas === 1 ? "pizza" : "pizzas"}${
          totalItems > totalPizzas ? ` + ${totalItems - totalPizzas}` : ""
        }`
      : `🛒 ${totalItems} ${totalItems === 1 ? "item" : "itens"}`;

  return (
    <div
      data-testid="pizza-floating-cart-bar"
      className="fixed left-0 right-0 bottom-[76px] md:bottom-6 z-[1600] px-4 pointer-events-none"
    >
      <div className="max-w-xl mx-auto pointer-events-auto">
        <div
          key={pulseKey}
          className="animate-pizza-hud-pop rounded-2xl bg-zinc-950/95 backdrop-blur-md border border-emerald-500/55 shadow-[0_8px_32px_rgba(16,185,129,0.28)] p-3 space-y-2"
        >
          {/* Linha superior: Badge de contagem + Pílula de economia (se existir) */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span
              data-testid="pizza-hud-count"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/45 text-emerald-300 text-[11px] font-extrabold"
            >
              {badgeText}
            </span>

            {savingsAmount > 0.005 && (
              <span
                data-testid="pizza-hud-savings-badge"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-400 text-zinc-950 text-[11px] font-extrabold shadow-[0_0_12px_rgba(251,191,36,0.4)] animate-pulse"
              >
                <Sparkles size={11} />
                <span>⚡ Economize {formatBrl(savingsAmount)}</span>
              </span>
            )}
          </div>

          {/* Mini-preview do conteúdo real do carrinho */}
          <p
            data-testid="pizza-hud-preview"
            className="text-[11px] text-zinc-300 m-0 truncate leading-snug"
            title={previewLine}
          >
            {previewLine}
          </p>

          {/* CTA de altíssimo contraste */}
          <button
            type="button"
            data-testid="pizza-goto-cart-btn"
            onClick={onOpenCart}
            className="w-full h-11 px-4 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-zinc-950 border-0 font-extrabold text-sm flex items-center justify-between gap-2 shadow-[0_0_18px_rgba(52,211,153,0.3)] cursor-pointer transition"
          >
            <span className="inline-flex items-center gap-2">
              <ShoppingBag size={16} className="stroke-[2.5]" />
              <span>Ver Carrinho</span>
            </span>
            <span className="inline-flex items-center gap-1 font-mono font-black">
              <span>{formatBrl(subtotal)}</span>
              <ChevronRight size={16} className="stroke-[3]" />
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}

export default PizzaFloatingCartHud;
