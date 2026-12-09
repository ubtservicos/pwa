import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Edit3,
  Loader2,
  Pizza,
  Plus,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { resolveOperationalProviderScope } from "@/lib/establishmentProviderScope";
import {
  PIZZA_GRUPOS_CARDAPIO,
  PIZZA_INGREDIENTES_PRINCIPAIS,
  PIZZA_INGREDIENTE_LABELS,
  PIZZA_SECOES,
  PIZZA_TAMANHOS,
  buildAllSizePrices,
  filterAndSortPizzas,
  formatBrl,
  isPizzaFlavorSecao,
  isPromoGrupoCardapio,
  mergePizzaProviderMenu,
  type PizzaCardapioConfigRow,
  type PizzaCatalogItem,
  type PizzaIngredientePrincipalKey,
  type PizzaSecaoKey,
  type PizzaSizePricesMap,
  type PizzaTamanhoKey,
  type ResolvedPizzaProviderItem,
} from "@/lib/pizzasCatalog";

export interface PrestadorPizzaCardapioPageProps {
  overrideProviderUid?: string;
  backPath?: string;
  menuAccessMode?: "full" | "stock_only" | "read_only";
}

export default function PrestadorPizzaCardapioPage({
  overrideProviderUid,
  backPath = "/app/prestador/pizzas/online",
  menuAccessMode = "full",
}: PrestadorPizzaCardapioPageProps = {}) {
  const canEditPricesAndItems = menuAccessMode === "full";
  const canToggleStock = menuAccessMode === "full" || menuAccessMode === "stock_only";
  const navigate = useNavigate();
  const user = useCurrentUser();

  const [catalogItems, setCatalogItems] = useState<PizzaCatalogItem[]>([]);
  const [configs, setConfigs] = useState<PizzaCardapioConfigRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [activeGroup, setActiveGroup] = useState<"all" | "sabores" | "bordas" | "bebidas">("all");
  const [activeSecao, setActiveSecao] = useState<"all" | PizzaSecaoKey>("all");
  const [activeIngrediente, setActiveIngrediente] = useState<"all" | PizzaIngredientePrincipalKey>("all");
  const [search, setSearch] = useState("");
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [sizePriceDrafts, setSizePriceDrafts] = useState<
    Record<string, Partial<Record<PizzaTamanhoKey, string>>>
  >({});
  const [activeSizes, setActiveSizes] = useState<PizzaTamanhoKey[]>([
    "broto",
    "media",
    "grande",
    "familia",
  ]);
  const [sizeMultipliers, setSizeMultipliers] = useState<{
    broto: number;
    media: number;
    familia: number;
  }>({ broto: 0.65, media: 0.85, familia: 1.25 });
  const [busyItemId, setBusyItemId] = useState<string | null>(null);

  // Modal Adicionar Sabor / Editar
  const [showItemModal, setShowItemModal] = useState(false);
  const [editingResolved, setEditingResolved] = useState<ResolvedPizzaProviderItem | null>(null);
  const [itemSecao, setItemSecao] = useState<PizzaSecaoKey>("especiais");
  const [itemIngrediente, setItemIngrediente] = useState<PizzaIngredientePrincipalKey>("queijos");
  const [itemNome, setItemNome] = useState("");
  const [itemDesc, setItemDesc] = useState("");
  const [itemPreco, setItemPreco] = useState("65,00");
  const [itemGrupoCardapio, setItemGrupoCardapio] = useState<string>("Tradicionais");
  const [itemEmPromocao, setItemEmPromocao] = useState(false);
  const [savingItem, setSavingItem] = useState(false);

  // Modal Resetar Cardápio Padrão (modal customizado)
  const [showResetModal, setShowResetModal] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [effectiveProviderUid, setEffectiveProviderUid] = useState<string | null>(null);

  const loadMenu = useCallback(async () => {
    const baseUid = overrideProviderUid || user?.uid;
    if (!baseUid) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const targetUid = overrideProviderUid
        ? overrideProviderUid
        : (await resolveOperationalProviderScope(baseUid, "pizzas")).providerUid || baseUid;
      setEffectiveProviderUid(targetUid);

      const [itemsRes, cfgRes, storeCfgRes] = await Promise.all([
        supabase
          .from("pizza_catalogo_itens")
          .select("*")
          .or(`prestador_id.is.null,prestador_id.eq.${targetUid}`)
          .order("ordem", { ascending: true })
          .order("nome", { ascending: true }),
        supabase
          .from("prestador_pizza_cardapio_config")
          .select("*")
          .eq("prestador_id", targetUid),
        supabase
          .from("prestador_pizza")
          .select("tamanhos_ativos, multiplicador_broto, multiplicador_media, multiplicador_familia")
          .eq("user_id", targetUid)
          .maybeSingle(),
      ]);

      if (itemsRes.error) throw itemsRes.error;
      const loadedItems = (itemsRes.data || []) as PizzaCatalogItem[];
      const loadedCfgs = (cfgRes.data || []) as PizzaCardapioConfigRow[];
      setCatalogItems(loadedItems);
      setConfigs(loadedCfgs);

      const storeRow = storeCfgRes?.data as any;
      const resolvedSizes: PizzaTamanhoKey[] =
        Array.isArray(storeRow?.tamanhos_ativos) && storeRow.tamanhos_ativos.length > 0
          ? (storeRow.tamanhos_ativos as PizzaTamanhoKey[]).filter((s) =>
              (["broto", "media", "grande", "familia"] as PizzaTamanhoKey[]).includes(s),
            )
          : ["broto", "media", "grande", "familia"];
      const orderedSizes = PIZZA_TAMANHOS.map((t) => t.key).filter((k) =>
        resolvedSizes.includes(k),
      );
      setActiveSizes(orderedSizes.length > 0 ? orderedSizes : ["grande"]);

      const mults = {
        broto: Number(storeRow?.multiplicador_broto || 0.65),
        media: Number(storeRow?.multiplicador_media || 0.85),
        familia: Number(storeRow?.multiplicador_familia || 1.25),
      };
      setSizeMultipliers(mults);

      const merged = mergePizzaProviderMenu(loadedItems, loadedCfgs);
      const nextDrafts: Record<string, string> = {};
      const nextSizeDrafts: Record<string, Partial<Record<PizzaTamanhoKey, string>>> = {};
      const cfgByItem = new Map<string, PizzaCardapioConfigRow>();
      for (const c of loadedCfgs) cfgByItem.set(c.item_id, c);

      for (const row of merged) {
        nextDrafts[row.item.id] = row.effectivePreco.toFixed(2).replace(".", ",");
        const rawSizes = cfgByItem.get(row.item.id)?.precos_tamanhos ?? null;
        const computed = buildAllSizePrices(row.effectivePreco, rawSizes, mults);
        nextSizeDrafts[row.item.id] = {
          broto: computed.broto.toFixed(2).replace(".", ","),
          media: computed.media.toFixed(2).replace(".", ","),
          grande: computed.grande.toFixed(2).replace(".", ","),
          familia: computed.familia.toFixed(2).replace(".", ","),
        };
      }
      setPriceDrafts(nextDrafts);
      setSizePriceDrafts(nextSizeDrafts);
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao carregar cardápio da sua pizzaria.");
    } finally {
      setLoading(false);
    }
  }, [overrideProviderUid, user?.uid]);

  useEffect(() => {
    void loadMenu();
  }, [loadMenu]);

  const mergedItems = useMemo(
    () => mergePizzaProviderMenu(catalogItems, configs),
    [catalogItems, configs],
  );

  const filteredItems = useMemo(() => {
    const base = filterAndSortPizzas(mergedItems, {
      secao: activeSecao,
      ingredientePrincipal: activeIngrediente,
      search,
      sortMode: "alfabetica",
    });
    if (activeGroup === "sabores") {
      return base.filter((r) => isPizzaFlavorSecao(r.item.secao));
    }
    if (activeGroup === "bordas") {
      return base.filter((r) => r.item.secao === "bordas");
    }
    if (activeGroup === "bebidas") {
      return base.filter((r) => r.item.secao === "bebidas");
    }
    return base;
  }, [mergedItems, activeGroup, activeSecao, activeIngrediente, search]);

  const defaultSizeKey: PizzaTamanhoKey = activeSizes.includes("grande")
    ? "grande"
    : activeSizes[0] || "grande";

  const upsertConfig = async (
    row: ResolvedPizzaProviderItem,
    patch: Partial<{
      preco_venda: number;
      precos_tamanhos: PizzaSizePricesMap;
      ativo: boolean;
      nome_custom: string | null;
      descricao_custom: string | null;
      grupo_cardapio: string;
      em_promocao: boolean;
      promo_badge: string | null;
    }>,
  ) => {
    if (!effectiveProviderUid && !user?.uid) return;
    setBusyItemId(row.item.id);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const existingCfg = configs.find((c) => c.item_id === row.item.id);
      const nextPrecosTamanhos =
        patch.precos_tamanhos !== undefined
          ? patch.precos_tamanhos
          : existingCfg?.precos_tamanhos || {};
      const nextGrupo =
        patch.grupo_cardapio !== undefined
          ? patch.grupo_cardapio
          : row.effectiveGrupoCardapio || "Tradicionais";
      const nextEmPromocao =
        patch.em_promocao !== undefined
          ? patch.em_promocao
          : Boolean(existingCfg?.em_promocao || isPromoGrupoCardapio(nextGrupo));
      const nextPromoBadge =
        patch.promo_badge !== undefined
          ? patch.promo_badge
          : nextEmPromocao
            ? nextGrupo
            : null;

      const payload: PizzaCardapioConfigRow & { updated_at: string } = {
        prestador_id: effectiveProviderUid || user!.uid!,
        item_id: row.item.id,
        nome_custom:
          patch.nome_custom !== undefined ? patch.nome_custom : row.effectiveNome !== row.item.nome ? row.effectiveNome : null,
        descricao_custom:
          patch.descricao_custom !== undefined
            ? patch.descricao_custom
            : row.effectiveDescricao !== (row.item.descricao || "")
            ? row.effectiveDescricao
            : null,
        preco_venda: patch.preco_venda !== undefined ? patch.preco_venda : row.effectivePreco,
        precos_tamanhos: nextPrecosTamanhos,
        grupo_cardapio: nextGrupo,
        em_promocao: nextEmPromocao,
        promo_badge: nextPromoBadge,
        ativo: patch.ativo !== undefined ? patch.ativo : row.effectiveAtivo,
        em_estoque: true,
        updated_at: new Date().toISOString(),
      };

      const { error } = await supabase
        .from("prestador_pizza_cardapio_config")
        .upsert(payload, { onConflict: "prestador_id,item_id" });
      if (error) throw error;

      setConfigs((prev) => {
        const filtered = prev.filter((c) => c.item_id !== row.item.id);
        return [...filtered, payload];
      });
      setFeedback("Cardápio atualizado ✓");
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao atualizar item do cardápio.");
    } finally {
      setBusyItemId(null);
    }
  };

  const handleSaveInlinePrice = (row: ResolvedPizzaProviderItem) => {
    const isMultiSizeFlavor = isPizzaFlavorSecao(row.item.secao) && activeSizes.length > 1;
    if (isMultiSizeFlavor) {
      const drafts = sizePriceDrafts[row.item.id] || {};
      const nextMap: PizzaSizePricesMap = {};
      for (const sz of activeSizes) {
        const raw = drafts[sz] ?? String(row.effectivePrecosTamanhos[sz] ?? row.effectivePreco);
        const parsed = Number(raw.replace(",", ".").trim());
        if (!Number.isFinite(parsed) || parsed < 0) {
          setErrorMsg(`Informe um preço válido para o tamanho ${sz}.`);
          return;
        }
        nextMap[sz] = Number(parsed.toFixed(2));
      }
      const syncedBasePrice = nextMap[defaultSizeKey] ?? nextMap[activeSizes[0]] ?? row.effectivePreco;
      setPriceDrafts((prev) => ({
        ...prev,
        [row.item.id]: syncedBasePrice.toFixed(2).replace(".", ","),
      }));
      void upsertConfig(row, {
        preco_venda: Number(syncedBasePrice.toFixed(2)),
        precos_tamanhos: nextMap,
      });
      return;
    }

    const raw = priceDrafts[row.item.id] ?? String(row.effectivePreco);
    const parsed = Number(raw.replace(",", ".").trim());
    if (!Number.isFinite(parsed) || parsed < 0) {
      setErrorMsg("Informe um preço de venda válido.");
      return;
    }
    void upsertConfig(row, { preco_venda: Number(parsed.toFixed(2)) });
  };

  const openCreateOwnModal = () => {
    setEditingResolved(null);
    const sec: PizzaSecaoKey = activeSecao === "all" ? "especiais" : activeSecao;
    setItemSecao(sec);
    setItemIngrediente(
      sec === "bordas" ? "bordas_adicionais" : sec === "bebidas" ? "bebidas" : "queijos",
    );
    setItemNome("");
    setItemDesc("");
    setItemPreco("65,00");
    setItemGrupoCardapio(sec === "doces" ? "Doces" : sec === "especiais" ? "Especiais" : "Tradicionais");
    setItemEmPromocao(false);
    setShowItemModal(true);
  };

  const openEditRowModal = (row: ResolvedPizzaProviderItem) => {
    setEditingResolved(row);
    setItemSecao(row.item.secao);
    setItemIngrediente(row.item.ingrediente_principal);
    setItemNome(row.effectiveNome);
    setItemDesc(row.effectiveDescricao);
    setItemPreco(row.effectivePreco.toFixed(2).replace(".", ","));
    setItemGrupoCardapio(row.effectiveGrupoCardapio || "Tradicionais");
    setItemEmPromocao(Boolean(row.effectiveEmPromocao));
    setShowItemModal(true);
  };

  const handleSaveItemModal = async () => {
    if (!user?.uid) return;
    if (!itemNome.trim()) {
      setErrorMsg("Informe o nome do sabor ou item.");
      return;
    }
    const parsedPrice = Number(itemPreco.replace(",", ".").trim());
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      setErrorMsg("Informe um preço válido.");
      return;
    }

    setSavingItem(true);
    setErrorMsg(null);
    try {
      const effectivePromo = itemEmPromocao || isPromoGrupoCardapio(itemGrupoCardapio);
      if (editingResolved) {
        await upsertConfig(editingResolved, {
          nome_custom: itemNome.trim(),
          descricao_custom: itemDesc.trim(),
          preco_venda: Number(parsedPrice.toFixed(2)),
          grupo_cardapio: itemGrupoCardapio,
          em_promocao: effectivePromo,
          promo_badge: effectivePromo ? itemGrupoCardapio : null,
        });
        setPriceDrafts((prev) => ({
          ...prev,
          [editingResolved.item.id]: parsedPrice.toFixed(2).replace(".", ","),
        }));
      } else {
        const permiteMeioAMeio = itemSecao !== "bordas" && itemSecao !== "bebidas";
        const { data: created, error } = await supabase
          .from("pizza_catalogo_itens")
          .insert({
            prestador_id: effectiveProviderUid || user.uid,
            secao: itemSecao,
            ingrediente_principal: itemIngrediente,
            nome: itemNome.trim(),
            descricao: itemDesc.trim() || null,
            ingredientes_tags: itemDesc
              .toLowerCase()
              .split(/[,\s]+/)
              .filter((w) => w.length > 2)
              .slice(0, 8),
            preco_sugerido: Number(parsedPrice.toFixed(2)),
            permite_meio_a_meio: permiteMeioAMeio,
            ativo_padrao: true,
          })
          .select("*")
          .single();
        if (error) throw error;

        if (created?.id) {
          await supabase.from("prestador_pizza_cardapio_config").upsert(
            {
              prestador_id: effectiveProviderUid || user.uid,
              item_id: created.id,
              preco_venda: Number(parsedPrice.toFixed(2)),
              ativo: true,
              em_estoque: true,
              updated_at: new Date().toISOString(),
            },
            { onConflict: "prestador_id,item_id" },
          );
        }
        await loadMenu();
      }
      setShowItemModal(false);
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao salvar item no cardápio.");
    } finally {
      setSavingItem(false);
    }
  };

  const handleConfirmResetDefault = async () => {
    if (!user?.uid) return;
    setResetting(true);
    setErrorMsg(null);
    try {
      const { error: delCfgErr } = await supabase
        .from("prestador_pizza_cardapio_config")
        .delete()
        .eq("prestador_id", effectiveProviderUid || user.uid);
      if (delCfgErr) throw delCfgErr;

      const { error: delOwnErr } = await supabase
        .from("pizza_catalogo_itens")
        .delete()
        .eq("prestador_id", effectiveProviderUid || user.uid);
      if (delOwnErr) throw delOwnErr;

      setShowResetModal(false);
      setFeedback("Cardápio restaurado para a configuração padrão ✓");
      await loadMenu();
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao resetar cardápio padrão.");
    } finally {
      setResetting(false);
    }
  };

  return (
    <div
      data-testid="prestador-pizza-cardapio-page"
      className="min-h-dvh overflow-y-auto bg-[#09090B] text-white font-sans px-5 pt-5 pb-40 pb-[calc(10rem+env(safe-area-inset-bottom))]"
    >
      <div className="max-w-xl mx-auto space-y-5">
        {/* Header */}
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Voltar"
              onClick={() => navigate(backPath)}
              className="w-10 h-10 rounded-full bg-[#121215] border border-zinc-800 flex items-center justify-center text-white cursor-pointer shrink-0"
            >
              <ArrowLeft size={18} />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Pizza size={15} className="text-[#00E676] shrink-0" />
                <h1 className="font-sans text-lg font-bold text-white m-0 truncate">
                  Cardápio da Pizzaria
                </h1>
              </div>
              <p className="text-xs text-zinc-400 m-0">
                Preços base (Grande 8 fatias), bordas e bebidas
              </p>
            </div>
          </div>

          {canEditPricesAndItems ? (
            <button
              type="button"
              data-testid="pizza-reset-menu-btn"
              onClick={() => setShowResetModal(true)}
              className="px-3 py-2 rounded-xl bg-[#121215] hover:bg-zinc-900 border border-zinc-800 text-[11px] font-bold text-zinc-300 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <RotateCcw size={13} className="text-amber-300" />
              <span>Resetar Padrão</span>
            </button>
          ) : (
            <span
              data-testid="pizza-menu-mode-badge"
              className="px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-700 text-[10px] font-bold text-zinc-300 shrink-0"
            >
              {menuAccessMode === "stock_only" ? "Estoque / Disponibilidade" : "Somente consulta"}
            </span>
          )}
        </header>

        {errorMsg && (
          <div className="rounded-xl px-4 py-3 bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}
        {feedback && (
          <div className="rounded-xl px-4 py-2.5 bg-[#00E676]/10 border border-[#00E676]/35 text-xs text-[#00E676] font-semibold">
            {feedback}
          </div>
        )}

        {/* Ação Adicionar Sabor Próprio + Busca + Filtros */}
        <div className="space-y-3">
          {canEditPricesAndItems && (
            <button
              type="button"
              data-testid="pizza-add-own-item-btn"
              onClick={openCreateOwnModal}
              className="w-full py-3 px-4 rounded-xl bg-[#00E676]/15 hover:bg-[#00E676]/25 border border-[#00E676]/40 text-[#00E676] text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Plus size={15} />
              <span>Adicionar Sabor / Item Próprio</span>
            </button>
          )}

          <div className="relative">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar sabor ou ingrediente..."
              className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-xs text-white placeholder:text-zinc-500 outline-none"
            />
          </div>

          {/* Abas principais touch-friendly: Sabores / Bordas / Bebidas */}
          <div
            data-testid="pizza-group-tabs"
            className="grid grid-cols-4 gap-1.5 rounded-2xl bg-[#121215] border border-zinc-800 p-1"
          >
            {(
              [
                { key: "all", label: "Todos" },
                { key: "sabores", label: "Sabores" },
                { key: "bordas", label: "Bordas" },
                { key: "bebidas", label: "Bebidas" },
              ] as const
            ).map((grp) => {
              const active = activeGroup === grp.key;
              return (
                <button
                  key={grp.key}
                  type="button"
                  data-testid={`pizza-group-tab-${grp.key}`}
                  onClick={() => {
                    setActiveGroup(grp.key);
                    if (grp.key === "bordas") setActiveSecao("bordas");
                    else if (grp.key === "bebidas") setActiveSecao("bebidas");
                    else setActiveSecao("all");
                  }}
                  className={`py-2 px-2 rounded-xl text-xs font-bold cursor-pointer border transition-colors ${
                    active
                      ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                      : "bg-transparent text-zinc-400 border-transparent hover:text-zinc-200"
                  }`}
                >
                  {grp.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => {
                setActiveGroup("all");
                setActiveSecao("all");
              }}
              className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap cursor-pointer border ${
                activeSecao === "all" && activeGroup === "all"
                  ? "bg-[#00E676] border-[#00E676] text-[#09090B]"
                  : "bg-[#121215] border-zinc-800 text-zinc-400"
              }`}
            >
              Todas
            </button>
            {PIZZA_SECOES.map((sec) => (
              <button
                key={sec.key}
                type="button"
                onClick={() => {
                  setActiveSecao(sec.key);
                  setActiveGroup(
                    sec.key === "bordas"
                      ? "bordas"
                      : sec.key === "bebidas"
                        ? "bebidas"
                        : "sabores",
                  );
                }}
                className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap cursor-pointer border ${
                  activeSecao === sec.key
                    ? "bg-[#00E676] border-[#00E676] text-[#09090B]"
                    : "bg-[#121215] border-zinc-800 text-zinc-400"
                }`}
              >
                {sec.shortLabel}
              </button>
            ))}
          </div>

          <select
            value={activeIngrediente}
            onChange={(e) => setActiveIngrediente(e.target.value as any)}
            className="w-full px-3 py-2 rounded-xl bg-[#121215] border border-zinc-800 text-xs text-zinc-300 outline-none"
          >
            <option value="all">Ingrediente principal: Todos</option>
            {PIZZA_INGREDIENTES_PRINCIPAIS.map((ing) => (
              <option key={ing.key} value={ing.key}>
                {ing.label}
              </option>
            ))}
          </select>
        </div>

        {/* Lista de Itens */}
        {loading ? (
          <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-8 flex items-center justify-center gap-2 text-xs text-zinc-400">
            <Loader2 size={16} className="animate-spin text-[#00E676]" />
            <span>Carregando sabores e itens...</span>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredItems.map((row) => {
              const busy = busyItemId === row.item.id;
              return (
                <div
                  key={row.item.id}
                  data-testid={`pizza-menu-item-${row.item.id}`}
                  className={`rounded-2xl bg-[#121215] border p-4 space-y-3 transition-opacity ${
                    row.effectiveAtivo
                      ? "border-zinc-800 opacity-100"
                      : "border-zinc-900 opacity-55"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] font-mono uppercase text-zinc-500">
                          {PIZZA_INGREDIENTE_LABELS[row.item.ingrediente_principal]}
                        </span>
                        {row.isCustomOwn && (
                          <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/35 text-[10px] font-bold text-sky-300">
                            Próprio
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-bold text-white m-0">{row.effectiveNome}</h3>
                      {row.effectiveDescricao && (
                        <p className="text-[11px] text-zinc-400 m-0">{row.effectiveDescricao}</p>
                      )}
                      {/* Preço sugerido discreto exclusivo do Prestador */}
                      <p
                        data-testid={`pizza-suggested-price-${row.item.id}`}
                        className="text-xs text-zinc-500 m-0 font-mono"
                      >
                        Sugerido: {formatBrl(row.item.preco_sugerido)}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {canEditPricesAndItems && (
                        <button
                          type="button"
                          aria-label={`Editar ${row.effectiveNome}`}
                          onClick={() => openEditRowModal(row)}
                          className="w-8 h-8 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-300 flex items-center justify-center cursor-pointer"
                        >
                          <Edit3 size={13} />
                        </button>
                      )}

                      {canToggleStock ? (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={row.effectiveAtivo}
                          data-testid={`pizza-toggle-${row.item.id}`}
                          disabled={busy}
                          onClick={() => void upsertConfig(row, { ativo: !row.effectiveAtivo })}
                          className={`w-11 h-6 rounded-full relative border-0 cursor-pointer transition-colors ${
                            row.effectiveAtivo ? "bg-[#00E676]" : "bg-zinc-700"
                          }`}
                        >
                          <span
                            className={`block w-5 h-5 rounded-full bg-white absolute top-0.5 transition-transform ${
                              row.effectiveAtivo ? "translate-x-5" : "translate-x-0.5"
                            }`}
                          />
                        </button>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-zinc-900 border border-zinc-800 text-[10px] font-bold text-zinc-300">
                          {row.effectiveAtivo ? "Ativo" : "Pausado"}
                        </span>
                      )}
                    </div>
                  </div>

                  {isPizzaFlavorSecao(row.item.secao) && activeSizes.length > 1 ? (
                    <div
                      data-testid={`pizza-size-prices-${row.item.id}`}
                      className="space-y-2.5 pt-2 border-t border-zinc-800/70"
                    >
                      <div className="grid grid-cols-2 gap-2">
                        {activeSizes.map((sz) => {
                          const meta = PIZZA_TAMANHOS.find((t) => t.key === sz);
                          const isDefaultSize = sz === defaultSizeKey;
                          const valStr =
                            sizePriceDrafts[row.item.id]?.[sz] ??
                            buildAllSizePrices(
                              row.effectivePreco,
                              configs.find((c) => c.item_id === row.item.id)?.precos_tamanhos,
                              sizeMultipliers,
                            )[sz]
                              .toFixed(2)
                              .replace(".", ",");

                          return (
                            <div
                              key={sz}
                              className="rounded-xl bg-[#09090B] border border-zinc-800/90 px-2.5 py-2 space-y-1"
                            >
                              <div className="flex items-center justify-between text-[10px] font-bold">
                                <span className="text-zinc-300">{meta?.label || sz}</span>
                                <span className="text-zinc-500 font-mono">
                                  {meta ? `${meta.fatias}f` : ""}
                                </span>
                              </div>
                              {canEditPricesAndItems ? (
                                <div className="relative">
                                  <span className="absolute left-2 top-1/2 -translate-y-1/2 text-[11px] font-mono text-zinc-500">
                                    R$
                                  </span>
                                  <input
                                    data-testid={
                                      isDefaultSize
                                        ? `pizza-price-input-${row.item.id}`
                                        : `pizza-size-price-input-${row.item.id}-${sz}`
                                    }
                                    aria-label={`Preço ${meta?.label || sz} ${row.effectiveNome}`}
                                    type="text"
                                    inputMode="decimal"
                                    value={valStr}
                                    onChange={(e) => {
                                      const nextVal = e.target.value;
                                      setSizePriceDrafts((prev) => ({
                                        ...prev,
                                        [row.item.id]: {
                                          ...(prev[row.item.id] || {}),
                                          [sz]: nextVal,
                                        },
                                      }));
                                      if (isDefaultSize) {
                                        setPriceDrafts((prev) => ({
                                          ...prev,
                                          [row.item.id]: nextVal,
                                        }));
                                      }
                                    }}
                                    className="w-full pl-7 pr-2 py-1.5 rounded-lg bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-xs font-mono text-white outline-none"
                                  />
                                </div>
                              ) : (
                                <p className="text-xs font-mono font-bold text-[#00E676] m-0">
                                  R$ {valStr}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {canEditPricesAndItems && (
                        <button
                          type="button"
                          data-testid={`pizza-price-save-${row.item.id}`}
                          disabled={busy}
                          onClick={() => handleSaveInlinePrice(row)}
                          className="w-full py-2 px-3.5 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Check size={13} />
                          <span>Salvar preços</span>
                        </button>
                      )}
                    </div>
                  ) : canEditPricesAndItems ? (
                    <div className="flex items-center gap-2">
                      <div className="flex-1 relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono text-zinc-500">
                          R$
                        </span>
                        <input
                          data-testid={`pizza-price-input-${row.item.id}`}
                          type="text"
                          inputMode="decimal"
                          value={priceDrafts[row.item.id] ?? ""}
                          onChange={(e) =>
                            setPriceDrafts((prev) => ({ ...prev, [row.item.id]: e.target.value }))
                          }
                          className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs font-mono text-white outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        data-testid={`pizza-price-save-${row.item.id}`}
                        disabled={busy}
                        onClick={() => handleSaveInlinePrice(row)}
                        className="px-3.5 py-2 rounded-lg bg-[#00E676] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Check size={13} />
                        <span>Salvar</span>
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between pt-1 border-t border-zinc-800/70 text-xs">
                      <span className="text-zinc-400">Preço atual</span>
                      <span className="font-mono font-bold text-[#00E676]">
                        {formatBrl(row.effectivePreco)}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* CTA Fixo CONCLUIR em z-[1600] acima da BottomNav (1500) */}
      <div className="fixed left-0 right-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-[1600] px-5 pointer-events-none">
        <div className="max-w-xl mx-auto pointer-events-auto">
          <button
            type="button"
            data-testid="pizza-cardapio-concluir-btn"
            onClick={() => navigate(backPath)}
            className="w-full py-3.5 rounded-2xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 shadow-2xl shadow-black/60 font-extrabold text-sm tracking-wide cursor-pointer"
          >
            CONCLUIR
          </button>
        </div>
      </div>

      {/* Modal Adicionar Sabor Próprio / Editar */}
      {showItemModal && (
        <div className="fixed inset-0 z-[10050] bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white m-0">
                {editingResolved ? "Editar Sabor / Item" : "Adicionar Sabor / Item Próprio"}
              </h2>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setShowItemModal(false)}
                className="w-8 h-8 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-400 flex items-center justify-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            {!editingResolved && (
              <div className="grid grid-cols-2 gap-2.5">
                <label className="space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Seção</span>
                  <select
                    value={itemSecao}
                    onChange={(e) => setItemSecao(e.target.value as PizzaSecaoKey)}
                    className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-white outline-none"
                  >
                    {PIZZA_SECOES.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Ingrediente Principal</span>
                  <select
                    value={itemIngrediente}
                    onChange={(e) =>
                      setItemIngrediente(e.target.value as PizzaIngredientePrincipalKey)
                    }
                    className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-white outline-none"
                  >
                    {PIZZA_INGREDIENTES_PRINCIPAIS.map((ing) => (
                      <option key={ing.key} value={ing.key}>
                        {ing.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}

            <label className="block space-y-1">
              <span className="text-xs font-bold text-zinc-300">Nome</span>
              <input
                data-testid="pizza-own-nome-input"
                type="text"
                value={itemNome}
                onChange={(e) => setItemNome(e.target.value)}
                placeholder="Ex.: Moda da Casa Caiçara"
                className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-white outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-bold text-zinc-300">Ingredientes / Descrição</span>
              <textarea
                rows={2}
                value={itemDesc}
                onChange={(e) => setItemDesc(e.target.value)}
                placeholder="Camarão, muçarela, catupiry..."
                className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-white outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-bold text-zinc-300">Seu Preço de Venda (R$)</span>
              <input
                data-testid="pizza-own-preco-input"
                type="text"
                inputMode="decimal"
                value={itemPreco}
                onChange={(e) => setItemPreco(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 font-mono text-xs text-white outline-none"
              />
            </label>

            {isPizzaFlavorSecao(itemSecao) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                <label className="space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Grupo do Cardápio</span>
                  <select
                    data-testid="pizza-own-grupo-select"
                    value={itemGrupoCardapio}
                    onChange={(e) => {
                      const val = e.target.value;
                      setItemGrupoCardapio(val);
                      if (isPromoGrupoCardapio(val)) setItemEmPromocao(true);
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-white outline-none"
                  >
                    {PIZZA_GRUPOS_CARDAPIO.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex items-center gap-2 rounded-xl bg-[#09090B] border border-zinc-800 px-3 py-2 cursor-pointer self-end h-[36px]">
                  <input
                    type="checkbox"
                    data-testid="pizza-own-promocao-checkbox"
                    checked={itemEmPromocao}
                    onChange={(e) => setItemEmPromocao(e.target.checked)}
                    className="accent-[#00E676] w-4 h-4 cursor-pointer"
                  />
                  <span className="text-xs font-bold text-amber-300">Em Promoção 🔥</span>
                </label>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={savingItem}
                onClick={() => setShowItemModal(false)}
                className="px-4 py-2 rounded-xl bg-zinc-800 text-white border-0 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="pizza-own-save-btn"
                disabled={savingItem}
                onClick={() => void handleSaveItemModal()}
                className="px-5 py-2 rounded-xl bg-[#00E676] text-[#09090B] border-0 text-xs font-extrabold cursor-pointer"
              >
                {savingItem ? "Salvando..." : "Salvar"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Resetar Cardápio Padrão (z-[10050], modal customizado) */}
      {showResetModal && (
        <div
          data-testid="pizza-reset-modal"
          className="fixed inset-0 z-[10050] bg-black/80 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4">
            <div className="flex items-center gap-2 text-amber-300 font-bold text-sm">
              <AlertTriangle size={18} />
              <span>Resetar Cardápio Padrão?</span>
            </div>
            <p className="text-xs text-zinc-400 m-0 leading-relaxed">
              Isso removerá suas personalizações individuais de preço/nome e itens próprios da sua
              pizzaria, restaurando o catálogo oficial UBT. O catálogo global e outras pizzarias não
              serão afetados.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={resetting}
                onClick={() => setShowResetModal(false)}
                className="px-4 py-2 rounded-xl bg-zinc-800 text-white border-0 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="pizza-confirm-reset-btn"
                disabled={resetting}
                onClick={() => void handleConfirmResetDefault()}
                className="px-4 py-2 rounded-xl bg-amber-400 text-[#09090B] border-0 text-xs font-extrabold cursor-pointer"
              >
                {resetting ? "Resetando..." : "Confirmar Reset"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
