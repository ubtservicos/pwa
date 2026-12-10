import { useState } from "react";
import { Plus, Split, Trash2 } from "lucide-react";
import {
  PIZZA_TAMANHOS,
  formatBrl,
  type PizzaTamanhoKey,
} from "@/lib/pizzasCatalog";
import {
  getPizzaDietaryBadge,
  getPizzaItemKey,
  type PizzaCartItem,
} from "@/lib/pizzaCart";
import type { ForgeVitrineItem } from "@/components/pizza/PizzaForgeWizardModal";

export interface PizzaStep2AssemblyBoardProps {
  pizzas: PizzaCartItem[];
  availableSizes: ReadonlyArray<(typeof PIZZA_TAMANHOS)[number]>;
  allFlavors: ForgeVitrineItem[];
  allowsHalfAndHalf: boolean;
  getItemPriceForSize: (item: ForgeVitrineItem, size: PizzaTamanhoKey) => number;
  onChangeSize: (pizzaKey: string, nextSize: PizzaTamanhoKey) => void;
  onPairTwoWholePizzas: (key1: string, key2: string) => void;
  onPairAllWholePizzas: () => void;
  onConvertWholeToHalfWithFlavor: (pizzaKey: string, flavor2: ForgeVitrineItem) => void;
  onSplitHalfIntoTwoWholes: (pizzaKey: string) => void;
  onRemovePizza: (pizzaKey: string) => void;
  onAddMoreFlavors: () => void;
}

function MiniPizzaDiscSvg({ isHalf }: { isHalf: boolean }) {
  return (
    <svg viewBox="0 0 48 48" className="w-10 h-10 shrink-0" aria-hidden="true">
      <circle cx="24" cy="24" r="21" fill="#09090B" stroke="#34d399" strokeWidth="2.5" />
      <path
        d="M 24 5 A 19 19 0 0 0 24 43 Z"
        fill="rgba(52,211,153,0.32)"
        stroke="#34d399"
        strokeWidth="1.5"
      />
      <path
        d="M 24 5 A 19 19 0 0 1 24 43 Z"
        fill={isHalf ? "rgba(251,191,36,0.28)" : "rgba(52,211,153,0.32)"}
        stroke={isHalf ? "#fbbf24" : "#34d399"}
        strokeWidth="1.5"
      />
      {isHalf && <line x1="24" y1="5" x2="24" y2="43" stroke="#ffffff" strokeWidth="1.5" />}
    </svg>
  );
}

export function PizzaStep2AssemblyBoard({
  pizzas,
  availableSizes,
  allFlavors,
  allowsHalfAndHalf,
  getItemPriceForSize,
  onChangeSize,
  onPairTwoWholePizzas,
  onPairAllWholePizzas,
  onConvertWholeToHalfWithFlavor,
  onSplitHalfIntoTwoWholes,
  onRemovePizza,
  onAddMoreFlavors,
}: PizzaStep2AssemblyBoardProps) {
  const [pickingHalfForKey, setPickingHalfForKey] = useState<string | null>(null);

  const wholePizzas = pizzas.filter((p) => !p.is_meio_a_meio);
  const canPairAnyWholes = allowsHalfAndHalf && wholePizzas.length >= 2;

  return (
    <div data-testid="wizard-step-2" className="space-y-4">
      <div className="w-full space-y-1">
        <h2 data-testid="wizard-step-title" className="w-full text-base font-extrabold text-white m-0">
          Tamanhos e Montagem
        </h2>
        <p className="w-full text-xs text-zinc-400 m-0">
          Defina o tamanho de cada pizza e decida quais sabores serão inteiros e quais serão meia-a-meia.
        </p>
      </div>

      {/* Atalho 1-toque para combinar sabores inteiros em pizzas ½ + ½ */}
      {canPairAnyWholes && (
        <div className="rounded-2xl bg-amber-500/12 border border-amber-400/45 p-3.5 flex items-center justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <p className="text-xs font-extrabold text-amber-200 m-0">
              Você tem {wholePizzas.length} sabores inteiros selecionados
            </p>
            <p className="text-[11px] text-zinc-300 m-0 mt-0.5">
              Quer combinar os pares em pizzas Meia-a-Meia (½ + ½) automaticamente?
            </p>
          </div>
          <button
            type="button"
            data-testid="wizard-step2-pair-all-btn"
            onClick={onPairAllWholePizzas}
            className="h-10 px-3.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 border-0 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shrink-0 shadow-[0_0_14px_rgba(251,191,36,0.3)]"
          >
            <Split size={14} />
            <span>Combinar em ½ + ½</span>
          </button>
        </div>
      )}

      {/* Botão + Adicionar mais sabores */}
      <button
        type="button"
        data-testid="wizard-step2-add-more-btn"
        onClick={onAddMoreFlavors}
        className="w-full min-h-[42px] py-2.5 px-3 rounded-xl bg-emerald-500/10 border border-emerald-400/45 hover:bg-emerald-500/20 text-xs font-extrabold text-emerald-300 flex items-center justify-center gap-1.5 cursor-pointer"
      >
        <Plus size={15} className="stroke-[2.5]" />
        <span>+ Escolher mais sabores no cardápio</span>
      </button>

      {pizzas.length === 0 ? (
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-8 text-center space-y-2">
          <p className="text-sm font-bold text-zinc-200 m-0">
            Nenhuma pizza montada ainda.
          </p>
          <button
            type="button"
            onClick={onAddMoreFlavors}
            className="px-4 py-2 rounded-xl bg-emerald-400 text-zinc-950 text-xs font-extrabold border-0 cursor-pointer"
          >
            Voltar aos Sabores
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {pizzas.map((pizza, idx) => {
            const pKey = getPizzaItemKey(pizza);
            const otherWholes = wholePizzas.filter((w) => getPizzaItemKey(w) !== pKey);
            const isPicking = pickingHalfForKey === pKey;
            const d1 = getPizzaDietaryBadge(pizza.sabor_1_nome);
            const d2 = pizza.sabor_2_nome ? getPizzaDietaryBadge(pizza.sabor_2_nome) : null;

            return (
              <div
                key={pKey}
                data-testid={`step2-pizza-card-${idx}`}
                className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3"
              >
                {/* Topo: Disco SVG + Sabores + Preço + Remover */}
                <div className="flex items-start gap-3">
                  <MiniPizzaDiscSvg isHalf={pizza.is_meio_a_meio} />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-400">
                        Pizza {idx + 1} · {pizza.is_meio_a_meio ? "Meia a Meia" : "Inteira"}
                      </span>
                      <span className="font-mono text-sm font-black text-emerald-400">
                        {formatBrl(pizza.preco_unitario)}
                      </span>
                    </div>
                    <p className="text-sm font-extrabold text-white m-0 leading-snug">
                      {pizza.is_meio_a_meio && pizza.sabor_2_nome
                        ? `½ ${pizza.sabor_1_nome} + ½ ${pizza.sabor_2_nome}`
                        : pizza.sabor_1_nome}
                    </p>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {d1 && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-zinc-900 text-zinc-300">
                          {d1.emoji} {d1.label}
                        </span>
                      )}
                      {d2 && d2.key !== d1?.key && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-zinc-900 text-zinc-300">
                          {d2.emoji} {d2.label}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Seletor de Tamanho (Broto / Média / Grande / Família) */}
                <div className="grid grid-cols-4 gap-1.5">
                  {availableSizes.map((sz) => {
                    const active = pizza.tamanho === sz.key;
                    const f1Meta = allFlavors.find((f) => f.item_id === pizza.sabor_1_id);
                    const f2Meta = pizza.sabor_2_id
                      ? allFlavors.find((f) => f.item_id === pizza.sabor_2_id)
                      : null;
                    const p1 = f1Meta ? getItemPriceForSize(f1Meta, sz.key) : pizza.sabor_1_preco;
                    const p2 =
                      pizza.is_meio_a_meio && f2Meta
                        ? getItemPriceForSize(f2Meta, sz.key)
                        : p1;
                    const previewPrice = Math.max(p1, p2) + (pizza.borda_preco || 0);

                    return (
                      <button
                        key={sz.key}
                        type="button"
                        data-testid={`wizard-pizza-size-${idx}-${sz.key}`}
                        onClick={() => onChangeSize(pKey, sz.key)}
                        className={`py-2 px-1.5 rounded-xl border text-center cursor-pointer transition ${
                          active
                            ? "bg-emerald-400 text-zinc-950 border-emerald-300 font-extrabold shadow-[0_0_12px_rgba(52,211,153,0.28)]"
                            : "bg-[#09090B] text-zinc-200 border-zinc-800 hover:border-zinc-600 font-bold"
                        }`}
                      >
                        <span className="block text-[11px] leading-tight">{sz.label}</span>
                        <span
                          className={`block text-[10px] font-mono mt-0.5 ${
                            active ? "text-zinc-900 font-black" : "text-emerald-400"
                          }`}
                        >
                          {formatBrl(previewPrice)}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Controles Inteira vs Meia a Meia + Remover */}
                <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-zinc-800/80">
                  {allowsHalfAndHalf && (
                    <div className="flex items-center gap-2 flex-wrap">
                      {pizza.is_meio_a_meio ? (
                        <button
                          type="button"
                          data-testid={`wizard-pizza-split-${idx}`}
                          onClick={() => onSplitHalfIntoTwoWholes(pKey)}
                          className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-bold text-amber-300 cursor-pointer"
                        >
                          Separar em 2 Inteiras
                        </button>
                      ) : (
                        <button
                          type="button"
                          data-testid={`wizard-pizza-make-half-${idx}`}
                          onClick={() => setPickingHalfForKey(isPicking ? null : pKey)}
                          className={`px-3 py-1.5 rounded-xl border text-xs font-extrabold cursor-pointer transition ${
                            isPicking
                              ? "bg-amber-400 text-zinc-950 border-amber-300"
                              : "bg-amber-500/15 text-amber-200 border-amber-400/40 hover:bg-amber-500/25"
                          }`}
                        >
                          {isPicking ? "Fechar seleção ½ + ½" : "Transformar em ½ + ½"}
                        </button>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    data-testid={`wizard-pizza-remove-${idx}`}
                    onClick={() => onRemovePizza(pKey)}
                    className="inline-flex items-center gap-1 text-xs font-bold text-rose-400 hover:text-rose-300 bg-transparent border-0 p-1 cursor-pointer ml-auto"
                  >
                    <Trash2 size={13} />
                    <span>Remover</span>
                  </button>
                </div>

                {/* Painel inline para combinar com outro sabor selecionado OU escolher 2ª metade */}
                {isPicking && !pizza.is_meio_a_meio && (
                  <div className="rounded-xl bg-[#09090B] border border-amber-400/40 p-3 space-y-2.5">
                    {otherWholes.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="text-[11px] font-extrabold text-amber-200 m-0">
                          Juntar com outro sabor que você já escolheu:
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {otherWholes.map((w) => {
                            const wKey = getPizzaItemKey(w);
                            return (
                              <button
                                key={wKey}
                                type="button"
                                data-testid={`wizard-pair-with-${w.sabor_1_id}`}
                                onClick={() => {
                                  onPairTwoWholePizzas(pKey, wKey);
                                  setPickingHalfForKey(null);
                                }}
                                className="px-3 py-1.5 rounded-xl bg-amber-400 text-zinc-950 border-0 text-xs font-extrabold cursor-pointer"
                              >
                                + ½ {w.sabor_1_nome}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-bold text-zinc-400 m-0">
                          Ou escolha qualquer 2ª metade do cardápio:
                        </p>
                        <button
                          type="button"
                          onClick={onAddMoreFlavors}
                          className="text-[11px] font-extrabold text-emerald-300 bg-transparent border-0 p-0 cursor-pointer"
                        >
                          + Ir aos sabores
                        </button>
                      </div>
                      <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                        {allFlavors
                          .filter((f) => f.permite_meio_a_meio && f.item_id !== pizza.sabor_1_id)
                          .map((f) => (
                            <button
                              key={f.item_id}
                              type="button"
                              data-testid={`wizard-step2-pick-half2-${f.item_id}`}
                              onClick={() => {
                                onConvertWholeToHalfWithFlavor(pKey, f);
                                setPickingHalfForKey(null);
                              }}
                              className="w-full px-3 py-2 rounded-lg bg-[#121215] border border-zinc-800 hover:border-emerald-400 text-left flex items-center justify-between text-xs text-zinc-200 cursor-pointer"
                            >
                              <span className="font-bold truncate">{f.nome}</span>
                              <span className="font-mono font-bold text-emerald-400 shrink-0">
                                {formatBrl(getItemPriceForSize(f, pizza.tamanho || "grande"))}
                              </span>
                            </button>
                          ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default PizzaStep2AssemblyBoard;
