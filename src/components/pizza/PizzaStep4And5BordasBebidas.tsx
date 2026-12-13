import { Check, CupSoda, Lock, Minus, Plus, Sparkles } from "lucide-react";
import { PIZZA_TAMANHOS, formatBrl } from "@/lib/pizzasCatalog";
import { getPizzaItemKey, type PizzaCartItem } from "@/lib/pizzaCart";
import type { PizzaBebidaOption, PizzaBordaOption } from "@/components/pizza/PizzaWizardTypes";

export interface PizzaStep4BordasProps {
  pizzas: PizzaCartItem[];
  bordas: PizzaBordaOption[];
  onSelectBorda: (pizzaKey: string, borda: PizzaBordaOption | null) => void;
  onApplyBordaToAll: (borda: PizzaBordaOption | null) => void;
}

export function PizzaStep4Bordas({
  pizzas,
  bordas,
  onSelectBorda,
  onApplyBordaToAll,
}: PizzaStep4BordasProps) {
  const normalizedBordas: PizzaBordaOption[] =
    bordas.length > 0
      ? bordas
      : [
          {
            id: "sem-borda",
            nome: "Sem borda recheada",
            descricao: "Massa tradicional sem recheio extra",
            preco: 0,
            source: "custom_table",
            ordem_exibicao: 0,
          },
        ];

  const hasNoStuffedBorders = normalizedBordas.every((b) => b.preco <= 0);

  return (
    <div data-testid="wizard-step-4" className="space-y-4">
      <div className="w-full space-y-1">
        <h2 data-testid="wizard-step-title" className="w-full text-base font-extrabold text-white m-0">
          Escolha a borda de cada pizza
        </h2>
        <p className="w-full text-xs text-zinc-400 m-0">
          {hasNoStuffedBorders
            ? "Esta pizzaria trabalha sem borda recheada no momento."
            : "Deixe tradicional (grátis) ou adicione uma borda recheada em cada pizza."}
        </p>
      </div>

      {hasNoStuffedBorders && (
        <div
          data-testid="step4-no-borders-notice"
          className="rounded-2xl bg-amber-500/10 border border-amber-400/35 px-4 py-3 flex items-center gap-2.5 text-xs text-amber-200"
        >
          <Lock size={15} className="text-amber-300 shrink-0" />
          <span>
            Esta pizzaria trabalha sem borda recheada no momento — <strong>Sem borda recheada</strong> já está selecionada. Você pode avançar direto para Bebidas.
          </span>
        </div>
      )}

      {/* Atalho: Aplicar mesma borda em todas quando >= 2 pizzas */}
      {!hasNoStuffedBorders && pizzas.length >= 2 && normalizedBordas.length > 1 && (
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-3.5 space-y-2">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-amber-300 m-0 flex items-center gap-1.5">
            <Sparkles size={12} />
            <span>Aplicar mesma borda em todas as {pizzas.length} pizzas</span>
          </p>
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar scrollbar-none pb-0.5">
            {normalizedBordas.map((b) => (
              <button
                key={`all-${b.id}`}
                type="button"
                data-testid={`wizard-step4-apply-all-${b.id}`}
                onClick={() => onApplyBordaToAll(b.preco <= 0 ? null : b)}
                className="shrink-0 whitespace-nowrap px-3 py-2 rounded-xl bg-zinc-900 hover:bg-amber-400 hover:text-zinc-950 border border-zinc-700 text-xs font-bold text-zinc-200 cursor-pointer transition"
              >
                {b.nome} {b.preco > 0 ? `(+${formatBrl(b.preco)})` : "(Grátis)"}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Lista de Pizzas com Seletor de Borda Individual */}
      <div className="space-y-3">
        {pizzas.map((pizza, idx) => {
          const pKey = getPizzaItemKey(pizza);
          const sizeLabel =
            PIZZA_TAMANHOS.find((t) => t.key === pizza.tamanho)?.label || pizza.tamanho || "Grande";
          const title =
            pizza.is_meio_a_meio && pizza.sabor_2_nome
              ? `½ ${pizza.sabor_1_nome} + ½ ${pizza.sabor_2_nome}`
              : pizza.sabor_1_nome;

          return (
            <div
              key={pKey}
              data-testid={`step4-pizza-card-${idx}`}
              className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[11px] font-bold uppercase text-zinc-400">
                    Pizza {idx + 1} · {sizeLabel}
                  </span>
                  <p className="text-sm font-extrabold text-white m-0 leading-snug">{title}</p>
                </div>
                <span className="font-mono text-sm font-black text-emerald-400 shrink-0">
                  {formatBrl(pizza.preco_unitario * pizza.quantidade)}
                </span>
              </div>

              {hasNoStuffedBorders ? (
                <button
                  type="button"
                  disabled
                  aria-disabled="true"
                  data-testid={`wizard-borda-locked-${idx}`}
                  className="w-full p-3 rounded-xl border bg-emerald-400/20 text-emerald-200 border-emerald-400/50 font-extrabold text-left flex items-center justify-between gap-2 cursor-not-allowed opacity-90"
                >
                  <span className="inline-flex items-center gap-2 text-xs min-w-0">
                    <Check size={14} className="stroke-[3] text-[#00E676] shrink-0" />
                    <span className="truncate">Sem borda recheada</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-emerald-300 shrink-0">
                    <Lock size={12} />
                    <span>Padrão · Grátis</span>
                  </span>
                </button>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {normalizedBordas.map((b) => {
                    const isFree = b.preco <= 0;
                    const active = isFree ? !pizza.borda_id : pizza.borda_id === b.id;
                    return (
                      <button
                        key={`${pKey}-${b.id}`}
                        type="button"
                        data-testid={`wizard-borda-opt-${idx}-${b.id}`}
                        onClick={() => onSelectBorda(pKey, isFree ? null : b)}
                        className={`p-3 rounded-xl border text-left flex items-center justify-between gap-2 cursor-pointer transition ${
                          active
                            ? "bg-emerald-400 text-zinc-950 border-emerald-300 font-extrabold shadow-[0_0_12px_rgba(52,211,153,0.25)]"
                            : "bg-[#09090B] text-zinc-200 border-zinc-800 hover:border-zinc-600 font-bold"
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5 text-xs min-w-0">
                          {active && <Check size={14} className="stroke-[3] shrink-0" />}
                          <span className="truncate">{b.nome}</span>
                        </span>
                        <span
                          className={`text-xs font-mono shrink-0 ${
                            active ? "text-zinc-950 font-black" : "text-emerald-400"
                          }`}
                        >
                          {b.preco > 0 ? `+${formatBrl(b.preco)}` : "Grátis"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export interface PizzaStep5BebidasProps {
  bebidas: PizzaBebidaOption[];
  drinkQuantities: Record<string, number>;
  onChangeDrinkQty: (drinkId: string, delta: number) => void;
}

export function PizzaStep5Bebidas({
  bebidas,
  drinkQuantities,
  onChangeDrinkQty,
}: PizzaStep5BebidasProps) {
  return (
    <div data-testid="wizard-step-5" className="space-y-4">
      <div className="w-full space-y-1">
        <h2 data-testid="wizard-step-title" className="w-full text-base font-extrabold text-white m-0">
          Escolha sua bebida
        </h2>
        <p className="w-full text-xs text-zinc-400 m-0">
          Opcional — escolha suas bebidas abaixo ou siga direto para o carrinho.
        </p>
      </div>

      {bebidas.length === 0 ? (
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-8 text-center space-y-2">
          <CupSoda size={28} className="mx-auto text-zinc-500" />
          <p className="text-xs text-zinc-400 m-0">
            Esta pizzaria não cadastrou bebidas no momento. Clique em "Ir para carrinho" abaixo.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {bebidas.map((drink) => {
            const qty = Math.max(0, Number(drinkQuantities[drink.id] || 0));
            return (
              <div
                key={drink.id}
                data-testid={`wizard-drink-card-${drink.id}`}
                className={`rounded-2xl border p-3.5 flex items-center justify-between gap-3 transition ${
                  qty > 0
                    ? "bg-emerald-500/10 border-emerald-400/50"
                    : "bg-[#121215] border-zinc-800"
                }`}
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-extrabold text-white m-0">{drink.nome}</h3>
                    {drink.categoria && (
                      <span className="px-2 py-0.5 rounded-full bg-zinc-900 border border-zinc-700 text-[10px] font-bold text-zinc-300">
                        {drink.categoria}
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-mono font-extrabold text-emerald-400 m-0">
                    {formatBrl(drink.preco)}
                    {drink.volume ? (
                      <span className="text-zinc-400 font-sans font-normal"> · {drink.volume}</span>
                    ) : null}
                  </p>
                </div>

                <div className="inline-flex items-center gap-2 rounded-xl bg-[#09090B] border border-zinc-700 p-1 shrink-0">
                  <button
                    type="button"
                    data-testid={`wizard-drink-dec-${drink.id}`}
                    aria-label={`Remover ${drink.nome}`}
                    disabled={qty <= 0}
                    onClick={() => onChangeDrinkQty(drink.id, -1)}
                    className="w-8 h-8 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:opacity-35 text-white border-0 flex items-center justify-center cursor-pointer"
                  >
                    <Minus size={14} />
                  </button>
                  <span
                    data-testid={`wizard-drink-qty-${drink.id}`}
                    className="w-6 text-center font-mono text-sm font-black text-white"
                  >
                    {qty}
                  </span>
                  <button
                    type="button"
                    data-testid={`wizard-drink-inc-${drink.id}`}
                    aria-label={`Adicionar ${drink.nome}`}
                    onClick={() => onChangeDrinkQty(drink.id, 1)}
                    className="w-8 h-8 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-zinc-950 border-0 flex items-center justify-center cursor-pointer"
                  >
                    <Plus size={14} className="stroke-[3]" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
