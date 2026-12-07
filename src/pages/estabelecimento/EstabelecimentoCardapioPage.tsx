import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Loader2, UtensilsCrossed } from "lucide-react";
import { supabase } from "@/lib/supabase";
import PrestadorPizzaCardapioPage from "@/pages/PrestadorPizzaCardapioPage";
import PrestadorAdegaCardapioPage from "@/pages/PrestadorAdegaCardapioPage";
import type { EstablishmentRow } from "@/pages/admin/AdminEstabelecimentosPage";

export default function EstabelecimentoCardapioPage() {
  const { id } = useParams<{ id: string }>();
  const [establishment, setEstablishment] = useState<EstablishmentRow | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!id) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const { data } = await (supabase as any)
          .from("estabelecimentos")
          .select("id, nome_fantasia, categoria_principal, owner_user_id")
          .eq("id", id)
          .maybeSingle();
        if (active) {
          setEstablishment((data as EstablishmentRow | null) || null);
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [id]);

  if (loading) {
    return (
      <div className="min-h-dvh bg-[#09090B] text-white flex items-center justify-center gap-2 text-xs text-zinc-400">
        <Loader2 size={16} className="animate-spin text-[#00E676]" />
        <span>Carregando cardápio do estabelecimento...</span>
      </div>
    );
  }

  const normCat = String(establishment?.categoria_principal || "").trim().toLowerCase();
  const backPath = id ? `/app/estabelecimento/${id}/home` : "/app/home";

  if (normCat === "pizzas" || normCat === "pizza" || normCat === "pizzaria") {
    return (
      <PrestadorPizzaCardapioPage
        overrideProviderUid={establishment?.owner_user_id || undefined}
        backPath={backPath}
      />
    );
  }

  if (normCat === "adegas" || normCat === "adega") {
    return (
      <PrestadorAdegaCardapioPage
        overrideProviderUid={establishment?.owner_user_id || undefined}
        backPath={backPath}
      />
    );
  }

  return (
    <div
      data-testid="estabelecimento-cardapio-empty"
      className="min-h-dvh bg-[#09090B] text-white font-sans px-5 pt-10 pb-32 pb-[calc(8rem+env(safe-area-inset-bottom))]"
    >
      <div className="max-w-md mx-auto rounded-2xl bg-[#121215] border border-zinc-800 p-8 text-center space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-[#00E676]/15 border border-[#00E676]/35 text-[#00E676] flex items-center justify-center mx-auto">
          <UtensilsCrossed size={22} />
        </div>
        <h1 className="font-display text-lg font-extrabold text-white m-0">
          Cardápio — {establishment?.nome_fantasia || "Estabelecimento"}
        </h1>
        <p className="text-xs text-zinc-400 m-0 leading-relaxed">
          O catálogo digital de cardápio está disponível para estabelecimentos das verticais{" "}
          <strong className="text-white">Pizzas</strong> e{" "}
          <strong className="text-white">Adegas</strong>.
        </p>
      </div>
    </div>
  );
}
