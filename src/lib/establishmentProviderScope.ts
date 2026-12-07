import { supabase } from "@/lib/supabase";

export interface OperationalProviderScope {
  providerUid: string;
  viaEstablishment: boolean;
  establishmentName: string | null;
  estabelecimentoId: string | null;
}

/**
 * Resolve o provider_user_id operacional para Adegas ou Pizzas:
 * - Se o usuário possuir cadastro próprio em prestador_<cat>, usa seu próprio uid;
 * - Caso contrário, verifica se possui vínculo ativo em estabelecimento_memberships
 *   de um estabelecimento da categoria correspondente e resolve o owner_user_id.
 */
export async function resolveOperationalProviderScope(
  currentUid: string,
  categoria: "adegas" | "pizzas",
): Promise<OperationalProviderScope> {
  const table = categoria === "adegas" ? "prestador_adega" : "prestador_pizza";

  try {
    const { data: ownRow } = await supabase
      .from(table)
      .select("user_id, nome_fantasia")
      .eq("user_id", currentUid)
      .maybeSingle();

    if (ownRow?.user_id) {
      return {
        providerUid: currentUid,
        viaEstablishment: false,
        establishmentName: (ownRow as any).nome_fantasia || null,
        estabelecimentoId: null,
      };
    }
  } catch {
    // continua para resolução via estabelecimento
  }

  try {
    if (typeof (supabase as any).rpc === "function") {
      const { data: rpcRes } = await (supabase as any).rpc(
        "get_my_operational_establishment_provider",
        { p_categoria: categoria },
      );
      if (rpcRes && typeof rpcRes === "object" && rpcRes.found && rpcRes.provider_user_id) {
        return {
          providerUid: String(rpcRes.provider_user_id),
          viaEstablishment: true,
          establishmentName: rpcRes.nome_fantasia ? String(rpcRes.nome_fantasia) : null,
          estabelecimentoId: rpcRes.estabelecimento_id ? String(rpcRes.estabelecimento_id) : null,
        };
      }
    }
  } catch {
    // fallback seguro para o próprio currentUid
  }

  return {
    providerUid: currentUid,
    viaEstablishment: false,
    establishmentName: null,
    estabelecimentoId: null,
  };
}
