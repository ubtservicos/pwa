import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { Loader2, Pizza, UtensilsCrossed, Wine } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useAccessContext } from "@/hooks/useAccessContext";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import {
  getActiveEstablishmentMembership,
  type AccessContextData,
  type AssociationRole,
} from "@/lib/accessControl";
import { isPreLaunchAllowedEmail } from "@/lib/preLaunchAllowlist";
import PrestadorPizzaCardapioPage from "@/pages/PrestadorPizzaCardapioPage";
import PrestadorAdegaCardapioPage from "@/pages/PrestadorAdegaCardapioPage";
import type { EstablishmentRow } from "@/pages/admin/AdminEstabelecimentosPage";

export type EstablishmentMenuAccessMode = "full" | "stock_only" | "read_only";

export interface EstabelecimentoCardapioPageProps {
  accessContextOverride?: AccessContextData | null;
}

export default function EstabelecimentoCardapioPage({
  accessContextOverride,
}: EstabelecimentoCardapioPageProps = {}) {
  const { id } = useParams<{ id: string }>();
  const user = useCurrentUser();
  const accessHook = useAccessContext();
  const accessCtx =
    accessContextOverride !== undefined ? accessContextOverride : accessHook.context;

  const [establishment, setEstablishment] = useState<EstablishmentRow | null>(null);
  const [provisionedProviderUid, setProvisionedProviderUid] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingSegment, setSavingSegment] = useState<"pizzas" | "adegas" | null>(null);

  const effectiveEmail = accessCtx?.email || user?.email || null;
  const isSuperAdmin =
    accessCtx?.global_role === "super_admin" ||
    accessCtx?.global_role === "admin" ||
    isPreLaunchAllowedEmail(effectiveEmail);
  const myMembership = useMemo(
    () => getActiveEstablishmentMembership(accessCtx, id),
    [accessCtx, id],
  );
  const effectiveRole: AssociationRole = isSuperAdmin
    ? "gestao"
    : myMembership?.role || "prestador";

  const menuAccessMode: EstablishmentMenuAccessMode =
    effectiveRole === "gestao" || effectiveRole === "gerencia"
      ? "full"
      : effectiveRole === "colaborador"
        ? "stock_only"
        : "read_only";

  const canSelectSegment = effectiveRole === "gestao";

  const ensureProvisioned = async (estabId: string, fallbackOwner?: string | null) => {
    try {
      const { data: prov } = await (supabase as any).rpc(
        "ensure_establishment_operational_profile",
        { p_estabelecimento_id: estabId },
      );
      if (prov && typeof prov === "object" && prov.provider_user_id) {
        return String(prov.provider_user_id);
      }
    } catch {
      // Fallback silencioso para ambientes/testes que não mockam a RPC
    }
    return fallbackOwner || null;
  };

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
        const est = (data as EstablishmentRow | null) || null;
        if (!active) return;
        setEstablishment(est);

        const normCat = String(est?.categoria_principal || "").trim().toLowerCase();
        if (
          est?.id &&
          ["pizzas", "pizza", "pizzaria", "adegas", "adega"].includes(normCat)
        ) {
          const resolvedUid = await ensureProvisioned(est.id, est.owner_user_id);
          if (active) setProvisionedProviderUid(resolvedUid);
        } else if (active) {
          setProvisionedProviderUid(est?.owner_user_id || null);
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

  const handleSelectSegment = async (segment: "pizzas" | "adegas") => {
    if (!establishment || !canSelectSegment || savingSegment) return;
    setSavingSegment(segment);
    try {
      const { data, error } = await (supabase as any).rpc("admin_update_establishment", {
        p_estabelecimento_id: establishment.id,
        p_patch: { categoria_principal: segment },
      });
      if (error) throw error;
      const resolvedUid = await ensureProvisioned(establishment.id, establishment.owner_user_id);
      setProvisionedProviderUid(resolvedUid);
      setEstablishment((prev) =>
        prev
          ? {
              ...prev,
              categoria_principal: (data as any)?.categoria_principal || segment,
            }
          : prev,
      );
      toast.success(
        segment === "pizzas"
          ? "Segmento Pizzas configurado! Cardápio padrão (57 itens) carregado."
          : "Segmento Adegas configurado! Cardápio padrão (122 itens) carregado.",
      );
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível salvar o segmento do cardápio.");
    } finally {
      setSavingSegment(null);
    }
  };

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

  const effectiveOwnerUid = provisionedProviderUid || establishment?.owner_user_id || undefined;

  if (normCat === "pizzas" || normCat === "pizza" || normCat === "pizzaria") {
    return (
      <PrestadorPizzaCardapioPage
        overrideProviderUid={effectiveOwnerUid}
        backPath={backPath}
        menuAccessMode={menuAccessMode}
      />
    );
  }

  if (normCat === "adegas" || normCat === "adega") {
    return (
      <PrestadorAdegaCardapioPage
        overrideProviderUid={effectiveOwnerUid}
        backPath={backPath}
        menuAccessMode={menuAccessMode}
      />
    );
  }

  // Categoria ainda 'outro' ou indefinida -> seletor de segmento para Gestor/Super Admin
  return (
    <div
      data-testid="estab-cardapio-segment-picker"
      className="min-h-dvh bg-[#09090B] text-white font-sans px-5 pt-8 pb-32 pb-[calc(8rem+env(safe-area-inset-bottom))]"
    >
      <div className="max-w-md mx-auto space-y-5">
        <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-[#00E676]/15 border border-[#00E676]/35 text-[#00E676] flex items-center justify-center mx-auto">
            <UtensilsCrossed size={22} />
          </div>
          <h1 className="font-display text-lg font-extrabold text-white m-0">
            Qual o segmento do cardápio deste estabelecimento?
          </h1>
          <p className="text-xs text-zinc-400 m-0 leading-relaxed">
            Selecione abaixo o catálogo base para{" "}
            <strong className="text-white">{establishment?.nome_fantasia || "sua loja"}</strong>.
            Você poderá personalizar preços, itens e estoque imediatamente.
          </p>
        </div>

        {canSelectSegment ? (
          <div className="grid grid-cols-1 gap-3">
            <button
              type="button"
              data-testid="estab-select-segment-pizzas"
              disabled={savingSegment !== null}
              onClick={() => void handleSelectSegment("pizzas")}
              className="w-full rounded-2xl bg-[#121215] hover:bg-zinc-900 border border-zinc-800 hover:border-[#00E676]/60 p-5 flex items-center gap-4 text-left cursor-pointer disabled:opacity-50 transition-colors"
            >
              <div className="w-12 h-12 rounded-2xl bg-[#00E676]/15 border border-[#00E676]/35 text-[#00E676] flex items-center justify-center shrink-0">
                {savingSegment === "pizzas" ? (
                  <Loader2 size={22} className="animate-spin" />
                ) : (
                  <Pizza size={24} />
                )}
              </div>
              <div className="min-w-0">
                <p className="font-display text-base font-extrabold text-white m-0">
                  Pizzas (57 itens padrão)
                </p>
                <p className="text-xs text-zinc-400 m-0 mt-0.5">
                  Sabores salgados, doces, bordas, bebidas e suporte a Meio a Meio
                </p>
              </div>
            </button>

            <button
              type="button"
              data-testid="estab-select-segment-adegas"
              disabled={savingSegment !== null}
              onClick={() => void handleSelectSegment("adegas")}
              className="w-full rounded-2xl bg-[#121215] hover:bg-zinc-900 border border-zinc-800 hover:border-[#00E676]/60 p-5 flex items-center gap-4 text-left cursor-pointer disabled:opacity-50 transition-colors"
            >
              <div className="w-12 h-12 rounded-2xl bg-[#00E676]/15 border border-[#00E676]/35 text-[#00E676] flex items-center justify-center shrink-0">
                {savingSegment === "adegas" ? (
                  <Loader2 size={22} className="animate-spin" />
                ) : (
                  <Wine size={24} />
                )}
              </div>
              <div className="min-w-0">
                <p className="font-display text-base font-extrabold text-white m-0">
                  Adegas (122 itens padrão)
                </p>
                <p className="text-xs text-zinc-400 m-0 mt-0.5">
                  Cervejas, destilados, vinhos, gelo, snacks e conveniência
                </p>
              </div>
            </button>
          </div>
        ) : (
          <div className="rounded-2xl bg-[#121215] border border-amber-500/35 p-5 text-center text-xs text-amber-200">
            Solicite ao Gestor do estabelecimento que defina o segmento do cardápio (Pizzas ou Adegas).
          </div>
        )}
      </div>
    </div>
  );
}
