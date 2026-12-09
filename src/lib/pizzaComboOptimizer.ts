import type { PizzaCartItem } from "@/lib/pizzaCart";
import type { PizzaTamanhoKey } from "@/lib/pizzasCatalog";

export interface HalfPairSummary {
  tamanho: PizzaTamanhoKey;
  sabor1Nome: string;
  sabor1Preco: number;
  sabor2Nome: string;
  sabor2Preco: number;
  bordaNome: string | null;
  bordaPreco: number;
  price: number;
}

export interface PizzaComboOptimizationResult {
  hasSavings: boolean;
  savingsAmount: number;
  originalHalfTotal: number;
  optimizedHalfTotal: number;
  originalPairs: HalfPairSummary[];
  optimizedPairs: HalfPairSummary[];
  optimizedCartItems: PizzaCartItem[];
}

interface HalfUnit {
  sabor_id: string;
  sabor_nome: string;
  sabor_preco: number;
}

interface BordaSlot {
  borda_id: string | null;
  borda_nome: string | null;
  borda_preco: number;
}

function round2(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

/**
 * Otimizador matemático de pizzas meia-a-meia sob a regra do maior valor:
 * Agrupa exclusivamente pizzas meia-a-meia de MESMO tamanho (quando >= 2 unidades),
 * ordena todas as metades por preço decrescente e forma pares adjacentes
 * (1ª+2ª), (3ª+4ª), ..., alcançando o custo mínimo global garantido.
 */
export function optimizeHalfAndHalfPizzas(
  cartItems: PizzaCartItem[],
): PizzaComboOptimizationResult {
  const untouchedItems: PizzaCartItem[] = [];
  const halfGroups = new Map<PizzaTamanhoKey, PizzaCartItem[]>();

  for (const item of cartItems) {
    const isEligibleHalf =
      item.tipo_item === "pizza" &&
      item.is_meio_a_meio &&
      Boolean(item.tamanho) &&
      Boolean(item.sabor_2_id) &&
      Boolean(item.sabor_2_nome) &&
      item.sabor_2_preco !== null &&
      item.sabor_2_preco !== undefined &&
      item.quantidade > 0;

    if (!isEligibleHalf || !item.tamanho) {
      untouchedItems.push(item);
      continue;
    }

    const list = halfGroups.get(item.tamanho) || [];
    list.push(item);
    halfGroups.set(item.tamanho, list);
  }

  let originalHalfTotal = 0;
  let optimizedHalfTotal = 0;
  const originalPairs: HalfPairSummary[] = [];
  const optimizedPairs: HalfPairSummary[] = [];
  const rebuiltHalfItems: PizzaCartItem[] = [];

  for (const [tamanho, groupItems] of halfGroups.entries()) {
    const expandedUnits: Array<{
      h1: HalfUnit;
      h2: HalfUnit;
      borda: BordaSlot;
      originalPrice: number;
    }> = [];

    for (const item of groupItems) {
      const qty = Math.max(1, Math.floor(item.quantidade));
      const p1 = round2(Math.max(0, Number(item.sabor_1_preco) || 0));
      const p2 = round2(Math.max(0, Number(item.sabor_2_preco) || 0));
      const bordaPreco = round2(Math.max(0, Number(item.borda_preco) || 0));
      const unitPrice = round2(Math.max(p1, p2) + bordaPreco);

      for (let i = 0; i < qty; i++) {
        expandedUnits.push({
          h1: {
            sabor_id: item.sabor_1_id,
            sabor_nome: item.sabor_1_nome,
            sabor_preco: p1,
          },
          h2: {
            sabor_id: item.sabor_2_id!,
            sabor_nome: item.sabor_2_nome!,
            sabor_preco: p2,
          },
          borda: {
            borda_id: item.borda_id,
            borda_nome: item.borda_nome,
            borda_preco: bordaPreco,
          },
          originalPrice: unitPrice,
        });
      }
    }

    const groupOrigSum = round2(expandedUnits.reduce((acc, u) => acc + u.originalPrice, 0));

    if (expandedUnits.length < 2) {
      // Menos de 2 pizzas meia-a-meia neste tamanho: impossível reagrupar
      rebuiltHalfItems.push(...groupItems);
      continue;
    }

    const allHalves: HalfUnit[] = [];
    const bordas: BordaSlot[] = [];
    for (const u of expandedUnits) {
      allHalves.push(u.h1, u.h2);
      bordas.push(u.borda);
    }

    // Ordenação decrescente de preço -> pareamento adjacente (mínimo global da regra do maior valor)
    allHalves.sort((a, b) => {
      if (b.sabor_preco !== a.sabor_preco) return b.sabor_preco - a.sabor_preco;
      return a.sabor_nome.localeCompare(b.sabor_nome, "pt-BR");
    });

    const groupOptPairs: HalfPairSummary[] = [];
    const groupOptItems: PizzaCartItem[] = [];
    let groupOptSum = 0;

    for (let i = 0; i < allHalves.length; i += 2) {
      const h1 = allHalves[i];
      const h2 = allHalves[i + 1];
      const borda = bordas[i / 2] || { borda_id: null, borda_nome: null, borda_preco: 0 };
      const pairPrice = round2(Math.max(h1.sabor_preco, h2.sabor_preco) + borda.borda_preco);
      groupOptSum = round2(groupOptSum + pairPrice);

      const winningHalf: 1 | 2 | "equal" =
        h1.sabor_preco > h2.sabor_preco
          ? 1
          : h2.sabor_preco > h1.sabor_preco
            ? 2
            : "equal";

      groupOptPairs.push({
        tamanho,
        sabor1Nome: h1.sabor_nome,
        sabor1Preco: h1.sabor_preco,
        sabor2Nome: h2.sabor_nome,
        sabor2Preco: h2.sabor_preco,
        bordaNome: borda.borda_nome,
        bordaPreco: borda.borda_preco,
        price: pairPrice,
      });

      const cartKey = `pizza:half:${tamanho}:${h1.sabor_id}+${h2.sabor_id}:${borda.borda_id || "noborda"}`;
      const existingSame = groupOptItems.find((x) => x.cart_key === cartKey);
      if (existingSame) {
        existingSame.quantidade += 1;
      } else {
        groupOptItems.push({
          cart_key: cartKey,
          tipo_item: "pizza",
          tamanho,
          is_meio_a_meio: true,
          sabor_1_id: h1.sabor_id,
          sabor_1_nome: h1.sabor_nome,
          sabor_1_preco: h1.sabor_preco,
          sabor_2_id: h2.sabor_id,
          sabor_2_nome: h2.sabor_nome,
          sabor_2_preco: h2.sabor_preco,
          winning_half: winningHalf,
          borda_id: borda.borda_id,
          borda_nome: borda.borda_nome,
          borda_preco: borda.borda_preco,
          quantidade: 1,
          preco_unitario: pairPrice,
        });
      }
    }

    const groupSavings = round2(groupOrigSum - groupOptSum);
    if (groupSavings > 0.005) {
      originalHalfTotal = round2(originalHalfTotal + groupOrigSum);
      optimizedHalfTotal = round2(optimizedHalfTotal + groupOptSum);
      for (const u of expandedUnits) {
        originalPairs.push({
          tamanho,
          sabor1Nome: u.h1.sabor_nome,
          sabor1Preco: u.h1.sabor_preco,
          sabor2Nome: u.h2.sabor_nome,
          sabor2Preco: u.h2.sabor_preco,
          bordaNome: u.borda.borda_nome,
          bordaPreco: u.borda.borda_preco,
          price: u.originalPrice,
        });
      }
      optimizedPairs.push(...groupOptPairs);
      rebuiltHalfItems.push(...groupOptItems);
    } else {
      rebuiltHalfItems.push(...groupItems);
    }
  }

  const savingsAmount = round2(Math.max(0, originalHalfTotal - optimizedHalfTotal));
  const hasSavings = savingsAmount > 0.005;

  return {
    hasSavings,
    savingsAmount,
    originalHalfTotal,
    optimizedHalfTotal,
    originalPairs,
    optimizedPairs,
    optimizedCartItems: hasSavings ? [...untouchedItems, ...rebuiltHalfItems] : cartItems,
  };
}
