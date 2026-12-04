import { useEffect, useState, useMemo } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Star,
  Plus,
  Minus,
  ShoppingCart,
  Package,
  Check,
  X,
  SlidersHorizontal,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAmbulantePedido } from "@/contexts/AmbulantePedidoContext";
import { UBATUBA_CENTER } from "@/lib/googleMapsConfig";
import { isAmbulanteProductHidden } from "@/lib/ambulantesCatalog";
import {
  buildAmbulanteMenuTree,
  calculateConfiguredItemPrice,
  formatConfiguredItemLabel,
  formatHierarchicalOrderItemLabel,
  getItemOptionGroups,
  type MenuPriceMode,
  type RawMenuTreeNode,
  type RawProviderMenuConfig,
  type ResolvedMenuNode,
  type SelectedMenuOption,
} from "@/lib/ambulanteMenuTree";
import AmbulanteTrustBadges, {
  formatDistanceLabel,
  haversineDistanceKm,
} from "@/components/ambulantes/AmbulanteTrustBadges";

interface CatalogVendor {
  id: string;
  nome: string;
  emoji: string;
  rating: number;
  isOnline: boolean;
  kycApproved: boolean;
  deliveryFee: number;
  modalidades: string[];
  praiaReferencia: string | null;
  pontoReferencia: string | null;
  tipoEstrutura: string | null;
  estruturaPhotoUrl: string | null;
  possuiAlvara: boolean;
  possuiVigilanciaSanitaria: boolean;
  lat: number | null;
  lng: number | null;
}

interface CatalogProduct {
  prodId: string;
  nome: string;
  emoji: string;
  foto_url: string | null;
  categoriaNome: string;
  preco: number;
  estoque: number;
}

interface ConfiguratorContext {
  category: ResolvedMenuNode;
  item: ResolvedMenuNode;
  groups: ResolvedMenuNode[];
}

function formatOptionPriceHint(preco: number, modoPreco: MenuPriceMode): string {
  const formatted = preco.toFixed(2).replace(".", ",");
  if (modoPreco === "base") {
    return `R$ ${formatted}`;
  }
  if (preco <= 0) return "Incluso";
  return `+ R$ ${formatted}`;
}

function computeStartingPrice(item: ResolvedMenuNode, groups: ResolvedMenuNode[]): {
  price: number;
  isFromPrice: boolean;
} {
  const baseGroups = groups.filter(
    (g) => g.modoPreco === "base" && g.children.length > 0,
  );
  if (baseGroups.length > 0) {
    const minSum = baseGroups.reduce((acc, g) => {
      const positives = g.children
        .map((o) => Number(o.precoVenda || 0))
        .filter((v) => v > 0);
      const minVal = positives.length > 0 ? Math.min(...positives) : 0;
      return acc + minVal;
    }, 0);
    if (minSum > 0) {
      return { price: Number(minSum.toFixed(2)), isFromPrice: true };
    }
  }
  return {
    price: Math.max(0, Number(item.precoVenda || 0)),
    isFromPrice: groups.some((g) => g.children.some((o) => o.precoVenda > 0)),
  };
}

const AmbulanteCatalogPage = () => {
  const navigate = useNavigate();
  const { sessionId } = useParams<{ sessionId: string }>();
  const { state, setSession, addItem, removeItem } = useAmbulantePedido();
  const [vendor, setVendor] = useState<CatalogVendor | null>(null);
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [rawTreeNodes, setRawTreeNodes] = useState<RawMenuTreeNode[]>([]);
  const [rawMenuConfigs, setRawMenuConfigs] = useState<RawProviderMenuConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number }>(UBATUBA_CENTER);

  // Modal Configurador de Item (4 níveis: Item -> Grupos de Opções -> Opções)
  const [configurator, setConfigurator] = useState<ConfiguratorContext | null>(null);
  const [modalSingleChoices, setModalSingleChoices] = useState<Record<string, string>>({});
  const [modalMultiChoices, setModalMultiChoices] = useState<Record<string, string[]>>({});

  // Compatibilidade inline para árvores legadas de 3 níveis (Categoria -> Grupo -> Opção)
  const [singleSelectionByGroup, setSingleSelectionByGroup] = useState<Record<string, string>>({});
  const [multiSelectionByGroup, setMultiSelectionByGroup] = useState<Record<string, string[]>>({});

  useEffect(() => {
    if (typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => setUserCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        () => {},
        { enableHighAccuracy: false, timeout: 5000, maximumAge: 60000 },
      );
    }
  }, []);

  useEffect(() => {
    const fetchCatalog = async () => {
      if (!sessionId) return;
      setLoading(true);
      try {
        const { data: sess } = await supabase
          .from("ambulante_sessions")
          .select(
            "id, prestador_id, is_online, modalidade, lat, lng, delivery_fee, praia_referencia, ponto_referencia",
          )
          .eq("id", sessionId)
          .maybeSingle();

        const vendorUid = sess?.prestador_id || sessionId;

        const safeTreeNodes = async (): Promise<RawMenuTreeNode[]> => {
          try {
            const { data } = await supabase
              .from("ambulante_menu_tree")
              .select(
                "id, prestador_id, parent_id, categoria_slug, nivel, slug, nome, subtitulo, tipo_selecao, preco_sugerido, ordem, obrigatorio, modo_preco, ativo_padrao",
              )
              .order("ordem");
            return Array.isArray(data) ? (data as RawMenuTreeNode[]) : [];
          } catch {
            return [];
          }
        };

        const safeMenuConfigs = async (): Promise<RawProviderMenuConfig[]> => {
          try {
            const { data } = await supabase
              .from("prestador_ambulante_menu_config")
              .select("id, prestador_id, node_id, nome_custom, subtitulo_custom, preco_venda, ativo")
              .eq("prestador_id", vendorUid);
            return Array.isArray(data) ? (data as RawProviderMenuConfig[]) : [];
          } catch {
            return [];
          }
        };

        const [
          { data: profile },
          { data: estoqueRows },
          { data: ratingRows },
          { data: cardapiosRows },
          treeRows,
          configRows,
        ] = await Promise.all([
          supabase
            .from("prestador_ambulante")
            .select(
              "user_id, nome_comercial, delivery_fee, modalidades, praia_referencia, ponto_referencia, tipo_estrutura, estrutura_photo_url, possui_alvara, possui_vigilancia_sanitaria, kyc_status",
            )
            .eq("user_id", vendorUid)
            .maybeSingle(),
          supabase
            .from("estoque_ambulante")
            .select(
              "id_produto_padrao, preco_venda, quantidade, disponivel, produtos_padrao(id, nome_produto, imagem_url, categoria)",
            )
            .eq("id_ambulante", vendorUid)
            .eq("disponivel", true)
            .gt("quantidade", 0),
          supabase
            .from("ambulante_avaliacoes")
            .select("rating")
            .eq("reviewed_id", vendorUid),
          supabase.from("ambulante_cardapios_padrao").select("name, emoji"),
          safeTreeNodes(),
          safeMenuConfigs(),
        ]);

        if (!sess && !profile) {
          setVendor(null);
          return;
        }

        setRawTreeNodes(treeRows);
        setRawMenuConfigs(configRows);

        const emojiByCategory = new Map<string, string>();
        (cardapiosRows || []).forEach((c: any) => {
          if (c?.name && c?.emoji) {
            emojiByCategory.set(String(c.name).toLowerCase(), String(c.emoji));
          }
        });
        const resolveCatEmoji = (catName?: string | null): string => {
          if (!catName) return "🛍️";
          const lower = String(catName).toLowerCase();
          if (emojiByCategory.has(lower)) return emojiByCategory.get(lower)!;
          if (/(picol[eé]|paleta|cone|casquinha|sorvete)/i.test(lower)) return "🍦";
          if (/a[cç]a[ií]/i.test(lower)) return "🍧";
          return "🛍️";
        };

        const avgRating =
          ratingRows && ratingRows.length > 0
            ? +(
                ratingRows.reduce((acc: number, r: any) => acc + Number(r.rating || 0), 0) /
                ratingRows.length
              ).toFixed(1)
            : 5.0;

        const firstCatEmoji = resolveCatEmoji(
          (estoqueRows || []).find((r: any) => r?.produtos_padrao?.categoria)?.produtos_padrao
            ?.categoria,
        );

        const modalidades: string[] =
          Array.isArray(profile?.modalidades) && profile.modalidades.length > 0
            ? profile.modalidades
            : sess?.modalidade === "delivery"
              ? ["entrega"]
              : sess?.modalidade === "local_fixo"
                ? ["retirada"]
                : ["entrega", "retirada"];

        const deliveryFee = Math.max(
          0,
          Number(sess?.delivery_fee ?? profile?.delivery_fee ?? 0) || 0,
        );

        const vendorObj: CatalogVendor = {
          id: vendorUid,
          nome: profile?.nome_comercial || "Ambulante UBT",
          emoji: firstCatEmoji,
          rating: avgRating,
          isOnline: Boolean(sess?.is_online),
          kycApproved: profile?.kyc_status === "approved",
          deliveryFee,
          modalidades,
          praiaReferencia: sess?.praia_referencia || profile?.praia_referencia || null,
          pontoReferencia: sess?.ponto_referencia || profile?.ponto_referencia || null,
          tipoEstrutura: profile?.tipo_estrutura || null,
          estruturaPhotoUrl: profile?.estrutura_photo_url || null,
          possuiAlvara: Boolean(profile?.possui_alvara),
          possuiVigilanciaSanitaria: Boolean(profile?.possui_vigilancia_sanitaria),
          lat: sess?.lat !== null && sess?.lat !== undefined ? Number(sess.lat) : null,
          lng: sess?.lng !== null && sess?.lng !== undefined ? Number(sess.lng) : null,
        };

        setVendor(vendorObj);

        setSession(sessionId, {
          prestadorId: vendorUid,
          nome: vendorObj.nome,
          emoji: vendorObj.emoji,
          rating: vendorObj.rating,
          deliveryFee: vendorObj.deliveryFee,
          modalidades: vendorObj.modalidades,
          praiaReferencia: vendorObj.praiaReferencia,
          pontoReferencia: vendorObj.pontoReferencia,
          tipoEstrutura: vendorObj.tipoEstrutura,
          estruturaPhotoUrl: vendorObj.estruturaPhotoUrl,
          possuiAlvara: vendorObj.possuiAlvara,
          possuiVigilanciaSanitaria: vendorObj.possuiVigilanciaSanitaria,
          lat: vendorObj.lat,
          lng: vendorObj.lng,
        });

        const mappedProducts: CatalogProduct[] = (estoqueRows || [])
          .filter((r: any) => r?.produtos_padrao && !isAmbulanteProductHidden(r.produtos_padrao))
          .map((r: any) => ({
            prodId: r.id_produto_padrao || r.produtos_padrao.id,
            nome: r.produtos_padrao.nome_produto || "Produto",
            emoji: resolveCatEmoji(r.produtos_padrao.categoria),
            foto_url: r.produtos_padrao.imagem_url || null,
            categoriaNome: r.produtos_padrao.categoria || "Produtos",
            preco: Number(r.preco_venda || 0),
            estoque: Math.max(0, Number(r.quantidade || 0)),
          }));

        setProducts(mappedProducts);
      } catch (err) {
        console.error("Erro ao carregar catálogo do ambulante:", err);
      } finally {
        setLoading(false);
      }
    };

    fetchCatalog();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  // Árvore hierárquica ativa do prestador (oculta automaticamente qualquer nível inativo)
  const activeMenuTree = useMemo(() => {
    if (!vendor || rawTreeNodes.length === 0) return [];
    return buildAmbulanteMenuTree(rawTreeNodes, rawMenuConfigs, {
      providerId: vendor.id,
      onlyEffectiveActive: true,
    }).filter((cat) => cat.children.length > 0);
  }, [vendor, rawTreeNodes, rawMenuConfigs]);

  // Abre o modal configurador para um Item (Nível 2) com Grupos de Opções (Nível 3 -> Nível 4)
  const openItemConfigurator = (category: ResolvedMenuNode, item: ResolvedMenuNode) => {
    const { groups, directOptions } = getItemOptionGroups(item);
    const activeGroups = groups.filter((g) => g.children.length > 0);

    // Se houver opções diretas (ex.: personalizadas diretamente sob o item), agrupa como grupo opcional
    const effectiveGroups: ResolvedMenuNode[] = [...activeGroups];
    if (directOptions.length > 0) {
      effectiveGroups.push({
        id: `${item.id}-direct-options`,
        parentId: item.id,
        categoriaSlug: item.categoriaSlug,
        nivel: 3,
        slug: `${item.slug}-opcoes`,
        nome: "Opções extras",
        subtitulo: null,
        emoji: category.emoji,
        tipoSelecao: "grupo_multiplo",
        precoSugerido: 0,
        precoVenda: 0,
        ordem: 999,
        obrigatorio: false,
        modoPreco: "adicional",
        isCustom: false,
        ownActive: true,
        effectiveActive: true,
        children: directOptions,
      });
    }

    setModalSingleChoices({});
    setModalMultiChoices({});
    setConfigurator({ category, item, groups: effectiveGroups });
  };

  const toggleModalMultiChoice = (groupId: string, optionId: string) => {
    setModalMultiChoices((prev) => {
      const current = prev[groupId] || [];
      if (current.includes(optionId)) {
        return { ...prev, [groupId]: current.filter((id) => id !== optionId) };
      }
      return { ...prev, [groupId]: [...current, optionId] };
    });
  };

  // Opções selecionadas no modal configurador + validação de grupos obrigatórios + preço ao vivo
  const configuratorSelectedOptions: SelectedMenuOption[] = useMemo(() => {
    if (!configurator) return [];
    const chosen: SelectedMenuOption[] = [];
    for (const grp of configurator.groups) {
      if (grp.tipoSelecao === "grupo_multiplo") {
        const ids = modalMultiChoices[grp.id] || [];
        grp.children
          .filter((o) => ids.includes(o.id))
          .forEach((o) => {
            chosen.push({
              id: o.id,
              nome: o.nome,
              precoVenda: o.precoVenda,
              modoPreco: o.modoPreco,
              groupName: grp.nome,
            });
          });
      } else {
        const chosenId = modalSingleChoices[grp.id];
        const opt = grp.children.find((o) => o.id === chosenId);
        if (opt) {
          chosen.push({
            id: opt.id,
            nome: opt.nome,
            precoVenda: opt.precoVenda,
            modoPreco: opt.modoPreco,
            groupName: grp.nome,
          });
        }
      }
    }
    return chosen;
  }, [configurator, modalSingleChoices, modalMultiChoices]);

  const missingMandatoryGroups = useMemo(() => {
    if (!configurator) return [];
    return configurator.groups.filter((grp) => {
      if (!grp.obrigatorio) return false;
      if (grp.tipoSelecao === "grupo_multiplo") {
        return (modalMultiChoices[grp.id] || []).length === 0;
      }
      return !modalSingleChoices[grp.id];
    });
  }, [configurator, modalSingleChoices, modalMultiChoices]);

  const configuratorLivePrice = useMemo(() => {
    if (!configurator) return 0;
    return calculateConfiguredItemPrice(
      configurator.item.precoVenda,
      configuratorSelectedOptions,
    );
  }, [configurator, configuratorSelectedOptions]);

  const handleConfirmConfiguredItem = () => {
    if (!configurator || missingMandatoryGroups.length > 0) return;
    const { category, item } = configurator;
    const label = formatConfiguredItemLabel(item.nome, configuratorSelectedOptions);
    const optIds = configuratorSelectedOptions
      .map((o) => o.id)
      .sort()
      .join(",");
    const key = `tree:${item.id}:${optIds || "padrao"}`;
    addItem(key, configuratorLivePrice, label, category.emoji);
    setConfigurator(null);
  };

  // Helpers inline para compatibilidade com árvores legadas de 3 níveis
  const toggleMultiChoice = (groupId: string, optionId: string) => {
    setMultiSelectionByGroup((prev) => {
      const current = prev[groupId] || [];
      if (current.includes(optionId)) {
        return { ...prev, [groupId]: current.filter((id) => id !== optionId) };
      }
      return { ...prev, [groupId]: [...current, optionId] };
    });
  };

  const handleAddCompositeCategory = (
    cat: ResolvedMenuNode,
    singleGroup: ResolvedMenuNode,
    multiGroup: ResolvedMenuNode | null,
  ) => {
    const selectedSingleId =
      singleSelectionByGroup[singleGroup.id] || singleGroup.children[0]?.id;
    const singleOpt = singleGroup.children.find((o) => o.id === selectedSingleId);
    if (!singleOpt) return;

    const selectedMultiIds = multiGroup ? multiSelectionByGroup[multiGroup.id] || [] : [];
    const multiOpts = multiGroup
      ? multiGroup.children.filter((o) => selectedMultiIds.includes(o.id))
      : [];

    const unitPrice = Number(
      (
        singleOpt.precoVenda +
        multiOpts.reduce((acc, o) => acc + Number(o.precoVenda || 0), 0)
      ).toFixed(2),
    );
    const label = formatHierarchicalOrderItemLabel(
      cat.nome,
      singleOpt.nome,
      multiOpts.map((o) => o.nome),
    );
    const key = `tree:${cat.id}:${singleOpt.id}:${multiOpts
      .map((o) => o.id)
      .sort()
      .join(",")}`;
    addItem(key, unitPrice > 0 ? unitPrice : singleGroup.precoVenda, label, cat.emoji);
  };

  const handleAddSingleGroupItem = (cat: ResolvedMenuNode, group: ResolvedMenuNode) => {
    const selectedOptId = singleSelectionByGroup[group.id] || group.children[0]?.id;
    const opt = group.children.find((o) => o.id === selectedOptId);
    if (!opt) return;
    const unitPrice = opt.precoVenda > 0 ? opt.precoVenda : group.precoVenda;
    const label = formatHierarchicalOrderItemLabel(group.nome, opt.nome);
    addItem(`tree:${group.id}:${opt.id}`, unitPrice, label, cat.emoji);
  };

  const totalQty = state.itens.reduce((acc, i) => acc + i.qty, 0);
  const distKm = vendor
    ? haversineDistanceKm(userCoords.lat, userCoords.lng, vendor.lat, vendor.lng)
    : null;
  const distLabel = formatDistanceLabel(distKm);

  if (loading) {
    return (
      <div className="min-h-dvh bg-[#09090B] flex items-center justify-center text-zinc-400 font-sans text-[14px]">
        Carregando cardápio...
      </div>
    );
  }

  if (!vendor) {
    return (
      <div className="min-h-dvh bg-[#09090B] flex flex-col items-center justify-center p-6 text-center text-white">
        <p className="font-sans text-[18px] font-bold">Ambulante não encontrado</p>
        <button
          type="button"
          onClick={() => navigate("/app/ambulantes")}
          className="mt-4 px-5 py-2.5 rounded-xl bg-[#00E676] text-[#09090B] font-sans font-bold text-[14px] border-none cursor-pointer"
        >
          Voltar à busca
        </button>
      </div>
    );
  }

  const canOrder = vendor.isOnline && vendor.kycApproved;

  return (
    <div
      data-testid="ambulante-catalog-root"
      className={`min-h-dvh overflow-y-auto bg-[#09090B] text-white font-sans p-5 ${
        totalQty > 0
          ? "pb-[calc(11.5rem+env(safe-area-inset-bottom))]"
          : "pb-[calc(7rem+env(safe-area-inset-bottom))]"
      }`}
    >
      {/* Header */}
      <header className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => navigate(-1)}
          aria-label="Voltar"
          className="w-10 h-10 flex items-center justify-center rounded-full bg-[#121215] border border-zinc-800 text-white hover:border-zinc-700 cursor-pointer shrink-0 transition-colors"
        >
          <ArrowLeft size={20} />
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="font-sans text-[19px] font-bold text-white truncate">{vendor.nome}</h1>
          <div className="flex items-center gap-2 text-[12px] font-sans text-zinc-400">
            <span className="inline-flex items-center gap-1 font-bold text-amber-400">
              <Star size={12} fill="#FBBF24" color="#FBBF24" />
              {vendor.rating.toFixed(1)}
            </span>
            {distLabel && <span>• {distLabel}</span>}
            <span className={vendor.isOnline ? "text-[#00E676] font-semibold" : "text-zinc-500"}>
              • {vendor.isOnline ? "Online agora" : "Offline"}
            </span>
          </div>
        </div>
      </header>

      {/* Vendor info card with optional structure photo & trust badges */}
      <section className="mt-4 rounded-2xl overflow-hidden bg-[#121215] border border-zinc-800">
        {vendor.estruturaPhotoUrl && (
          <img
            src={vendor.estruturaPhotoUrl}
            alt={`Estrutura de ${vendor.nome}`}
            className="w-full h-36 object-cover"
          />
        )}
        <div className="p-4">
          <AmbulanteTrustBadges
            info={{
              possuiAlvara: vendor.possuiAlvara,
              possuiVigilanciaSanitaria: vendor.possuiVigilanciaSanitaria,
              tipoEstrutura: vendor.tipoEstrutura,
              praiaReferencia: vendor.praiaReferencia,
              pontoReferencia: vendor.pontoReferencia,
              deliveryFee: vendor.deliveryFee,
              modalidades: vendor.modalidades,
            }}
          />
        </div>
      </section>

      {(!vendor.isOnline || !vendor.kycApproved) && (
        <div className="mt-4 rounded-xl p-3 font-sans text-[13px] bg-amber-500/10 border border-amber-500/35 text-amber-300">
          Este ambulante não está recebendo pedidos no momento.
        </div>
      )}

      {/* Cardápio em Estoque (produtos_padrao + estoque_ambulante) */}
      {products.length > 0 && (
        <section className="mt-6">
          <h2 className="font-sans text-[16px] font-bold text-white mb-3">Cardápio disponível</h2>

          <div className="flex flex-col gap-3">
            {products.map((prod) => {
              const inCart = state.itens.find((i) => i.prodId === prod.prodId);
              const qty = inCart?.qty || 0;
              const atMaxStock = qty >= prod.estoque;

              return (
                <div
                  key={prod.prodId}
                  className={`flex items-center gap-3 rounded-2xl p-3.5 bg-[#121215] border transition-colors ${
                    qty > 0 ? "border-[#00E676]/50" : "border-zinc-800"
                  }`}
                >
                  {prod.foto_url ? (
                    <img
                      src={prod.foto_url}
                      alt={prod.nome}
                      className="w-14 h-14 rounded-xl object-cover shrink-0 border border-zinc-800"
                    />
                  ) : (
                    <div className="w-14 h-14 rounded-xl flex items-center justify-center text-[26px] shrink-0 bg-[#18181B] border border-zinc-800">
                      {prod.emoji}
                    </div>
                  )}

                  <div className="flex-1 min-w-0">
                    <p className="font-sans text-[15px] font-bold text-white truncate">
                      {prod.nome}
                    </p>
                    <p className="font-sans text-[12px] text-zinc-400">
                      Disponível: {prod.estoque} un.
                    </p>
                    <p className="font-sans text-[15px] font-bold text-[#00E676] mt-0.5">
                      R$ {prod.preco.toFixed(2).replace(".", ",")}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {qty > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => removeItem(prod.prodId)}
                          aria-label={`Remover ${prod.nome}`}
                          className="w-8 h-8 rounded-full flex items-center justify-center bg-[#18181B] border border-zinc-700 text-white cursor-pointer"
                        >
                          <Minus size={14} />
                        </button>
                        <span className="font-sans text-[15px] font-bold text-white min-w-[20px] text-center">
                          {qty}
                        </span>
                      </>
                    )}
                    <button
                      type="button"
                      disabled={!canOrder || atMaxStock}
                      onClick={() =>
                        addItem(prod.prodId, prod.preco, prod.nome, prod.emoji, prod.estoque)
                      }
                      aria-label={`Adicionar ${prod.nome}`}
                      className={`w-8 h-8 rounded-full flex items-center justify-center border-none transition-opacity ${
                        !canOrder || atMaxStock
                          ? "bg-zinc-800 text-zinc-500 cursor-not-allowed opacity-50"
                          : "bg-[#00E676] text-[#09090B] cursor-pointer"
                      }`}
                    >
                      <Plus size={15} strokeWidth={2.5} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Cardápio Hierárquico Unificado (Categoria -> Item -> Grupos de Opções -> Opções) */}
      {activeMenuTree.length > 0 && (
        <section data-testid="customer-hierarchical-menu" className="mt-6 space-y-5">
          <h2 className="font-sans text-[16px] font-bold text-white">
            {products.length > 0 ? "Opções & Personalizados" : "Cardápio disponível"}
          </h2>

          {activeMenuTree.map((cat) => {
            // Verifica compatibilidade com árvores legadas de 3 níveis (onde Level 2 já era grupo)
            const legacySingleGroups = cat.children.filter(
              (ch) => ch.tipoSelecao === "grupo_unico" && ch.children.length > 0,
            );
            const legacyMultiGroups = cat.children.filter(
              (ch) => ch.tipoSelecao === "grupo_multiplo" && ch.children.length > 0,
            );
            const items = cat.children.filter(
              (ch) =>
                ch.tipoSelecao !== "grupo_unico" && ch.tipoSelecao !== "grupo_multiplo",
            );
            const isLegacyComposite =
              legacySingleGroups.length === 1 &&
              legacyMultiGroups.length >= 1 &&
              items.length === 0;

            if (isLegacyComposite) {
              const singleGrp = legacySingleGroups[0];
              const multiGrp = legacyMultiGroups[0];
              const chosenSingleId =
                singleSelectionByGroup[singleGrp.id] || singleGrp.children[0]?.id;
              const chosenSingle = singleGrp.children.find((o) => o.id === chosenSingleId);
              const chosenMultiIds = multiSelectionByGroup[multiGrp.id] || [];
              const chosenMulti = multiGrp.children.filter((o) => chosenMultiIds.includes(o.id));
              const previewTotal =
                (chosenSingle?.precoVenda || 0) +
                chosenMulti.reduce((s, o) => s + Number(o.precoVenda || 0), 0);

              return (
                <div
                  key={cat.id}
                  data-testid={`customer-tree-cat-${cat.slug}`}
                  className="rounded-2xl p-4 bg-[#121215] border border-zinc-800 space-y-4"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="text-2xl">{cat.emoji}</span>
                    <div>
                      <h3 className="font-sans text-[15px] font-bold text-white m-0">{cat.nome}</h3>
                      {cat.subtitulo && (
                        <p className="font-sans text-xs text-zinc-400 m-0">{cat.subtitulo}</p>
                      )}
                    </div>
                  </div>

                  <div>
                    <p className="font-sans text-xs font-bold text-zinc-300 uppercase tracking-wider mb-2">
                      {singleGrp.nome}
                    </p>
                    <div className="grid grid-cols-3 gap-2">
                      {singleGrp.children.map((opt) => {
                        const selected = opt.id === chosenSingleId;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            data-testid={`customer-tree-opt-${opt.slug}`}
                            onClick={() =>
                              setSingleSelectionByGroup((p) => ({ ...p, [singleGrp.id]: opt.id }))
                            }
                            className={`rounded-xl p-2.5 text-left border cursor-pointer transition-colors ${
                              selected
                                ? "bg-[#00E676]/15 border-[#00E676] text-white"
                                : "bg-[#18181B] border-zinc-800 text-zinc-300"
                            }`}
                          >
                            <span className="block font-sans text-xs font-bold">{opt.nome}</span>
                            {opt.precoVenda > 0 && (
                              <span className="block font-sans text-[11px] text-[#00E676] font-bold mt-0.5">
                                R$ {opt.precoVenda.toFixed(2).replace(".", ",")}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <p className="font-sans text-xs font-bold text-zinc-300 uppercase tracking-wider mb-2">
                      {multiGrp.nome}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {multiGrp.children.map((opt) => {
                        const checked = chosenMultiIds.includes(opt.id);
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            data-testid={`customer-tree-opt-${opt.slug}`}
                            onClick={() => toggleMultiChoice(multiGrp.id, opt.id)}
                            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold border cursor-pointer transition-colors ${
                              checked
                                ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                                : "bg-[#18181B] text-zinc-200 border-zinc-700"
                            }`}
                          >
                            {checked && <Check size={12} strokeWidth={3} />}
                            <span>{opt.nome}</span>
                            {opt.precoVenda > 0 && (
                              <span className={checked ? "text-[#09090B]/80" : "text-[#00E676]"}>
                                +R$ {opt.precoVenda.toFixed(2).replace(".", ",")}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <button
                    type="button"
                    data-testid={`customer-tree-add-composite-${cat.slug}`}
                    disabled={!canOrder || !chosenSingle}
                    onClick={() => handleAddCompositeCategory(cat, singleGrp, multiGrp)}
                    className="w-full py-3 px-4 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] font-sans text-xs font-extrabold uppercase tracking-wider border-0 cursor-pointer disabled:opacity-45"
                  >
                    Adicionar {cat.nome} · R$ {previewTotal.toFixed(2).replace(".", ",")}
                  </button>
                </div>
              );
            }

            return (
              <div
                key={cat.id}
                data-testid={`customer-tree-cat-${cat.slug}`}
                className="space-y-2.5"
              >
                <div className="flex items-center gap-2">
                  <span className="text-xl">{cat.emoji}</span>
                  <div>
                    <h3 className="font-sans text-[15px] font-bold text-white m-0">{cat.nome}</h3>
                    {cat.subtitulo && (
                      <p className="font-sans text-[11px] text-zinc-400 m-0">{cat.subtitulo}</p>
                    )}
                  </div>
                </div>

                {/* Itens Nível 2 (Diretos ou Configuráveis com Grupos de Opções) */}
                {items.map((item) => {
                  const { groups, directOptions } = getItemOptionGroups(item);
                  const activeGroups = groups.filter((g) => g.children.length > 0);
                  const isConfigurable = activeGroups.length > 0 || directOptions.length > 0;

                  if (isConfigurable) {
                    const { price: startingPrice, isFromPrice } = computeStartingPrice(
                      item,
                      activeGroups,
                    );
                    const inCartCount = state.itens
                      .filter((i) => i.prodId.startsWith(`tree:${item.id}:`))
                      .reduce((acc, i) => acc + i.qty, 0);

                    return (
                      <div
                        key={item.id}
                        data-testid={`customer-tree-item-${item.slug}`}
                        className={`flex items-center justify-between gap-3 rounded-2xl p-3.5 bg-[#121215] border transition-colors ${
                          inCartCount > 0 ? "border-[#00E676]/50" : "border-zinc-800"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <p className="font-sans text-[14px] font-bold text-white m-0 truncate">
                              {item.nome}
                            </p>
                            {inCartCount > 0 && (
                              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-extrabold bg-[#00E676] text-[#09090B]">
                                {inCartCount}x
                              </span>
                            )}
                          </div>
                          {item.subtitulo && (
                            <p className="font-sans text-[11px] text-zinc-400 m-0 mt-0.5">
                              {item.subtitulo}
                            </p>
                          )}
                          <p className="font-sans text-[11px] text-zinc-400 m-0 mt-0.5">
                            {activeGroups.map((g) => g.nome).join(" · ") || "Personalizável"}
                          </p>
                          <p className="font-sans text-[14px] font-bold text-[#00E676] m-0 mt-1">
                            {isFromPrice ? "A partir de " : ""}
                            R$ {startingPrice.toFixed(2).replace(".", ",")}
                          </p>
                        </div>

                        <button
                          type="button"
                          data-testid={`customer-open-configurator-${item.slug}`}
                          disabled={!canOrder}
                          onClick={() => openItemConfigurator(cat, item)}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-sans text-xs font-extrabold border-0 shrink-0 transition-opacity ${
                            !canOrder
                              ? "bg-zinc-800 text-zinc-500 cursor-not-allowed opacity-50"
                              : "bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] cursor-pointer"
                          }`}
                        >
                          <SlidersHorizontal size={13} />
                          Escolher
                        </button>
                      </div>
                    );
                  }

                  // Item simples (1 toque)
                  const key = `tree:${item.id}`;
                  const inCart = state.itens.find((i) => i.prodId === key);
                  const qty = inCart?.qty || 0;
                  return (
                    <div
                      key={item.id}
                      data-testid={`customer-tree-item-${item.slug}`}
                      className={`flex items-center justify-between gap-3 rounded-2xl p-3.5 bg-[#121215] border ${
                        qty > 0 ? "border-[#00E676]/50" : "border-zinc-800"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="font-sans text-[14px] font-bold text-white m-0 truncate">
                          {item.nome}
                        </p>
                        {item.subtitulo && (
                          <p className="font-sans text-[11px] text-zinc-400 m-0 mt-0.5">
                            {item.subtitulo}
                          </p>
                        )}
                        <p className="font-sans text-[14px] font-bold text-[#00E676] m-0 mt-1">
                          R$ {item.precoVenda.toFixed(2).replace(".", ",")}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {qty > 0 && (
                          <>
                            <button
                              type="button"
                              onClick={() => removeItem(key)}
                              aria-label={`Remover ${item.nome}`}
                              className="w-8 h-8 rounded-full flex items-center justify-center bg-[#18181B] border border-zinc-700 text-white cursor-pointer"
                            >
                              <Minus size={14} />
                            </button>
                            <span className="font-sans text-[14px] font-bold text-white min-w-[18px] text-center">
                              {qty}
                            </span>
                          </>
                        )}
                        <button
                          type="button"
                          disabled={!canOrder}
                          onClick={() => addItem(key, item.precoVenda, item.nome, cat.emoji)}
                          aria-label={`Adicionar ${item.nome}`}
                          className={`w-8 h-8 rounded-full flex items-center justify-center border-none ${
                            !canOrder
                              ? "bg-zinc-800 text-zinc-500 cursor-not-allowed opacity-50"
                              : "bg-[#00E676] text-[#09090B] cursor-pointer"
                          }`}
                        >
                          <Plus size={15} strokeWidth={2.5} />
                        </button>
                      </div>
                    </div>
                  );
                })}

                {/* Compatibilidade com grupos legados diretamente sob categoria */}
                {legacySingleGroups.map((grp) => {
                  const chosenId = singleSelectionByGroup[grp.id] || grp.children[0]?.id;
                  const chosen = grp.children.find((o) => o.id === chosenId);
                  const unitPrice =
                    chosen && chosen.precoVenda > 0 ? chosen.precoVenda : grp.precoVenda;
                  return (
                    <div
                      key={grp.id}
                      data-testid={`customer-tree-group-${grp.slug}`}
                      className="rounded-2xl p-3.5 bg-[#121215] border border-zinc-800 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="font-sans text-[14px] font-bold text-white m-0">
                            {grp.nome}
                          </p>
                          {grp.subtitulo && (
                            <p className="font-sans text-[11px] text-zinc-400 m-0">
                              {grp.subtitulo}
                            </p>
                          )}
                        </div>
                        <span className="font-sans text-[14px] font-bold text-[#00E676]">
                          R$ {unitPrice.toFixed(2).replace(".", ",")}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {grp.children.map((opt) => {
                          const active = opt.id === chosenId;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              data-testid={`customer-tree-opt-${opt.slug}`}
                              onClick={() =>
                                setSingleSelectionByGroup((p) => ({ ...p, [grp.id]: opt.id }))
                              }
                              className={`rounded-full px-3 py-1.5 text-xs font-bold border cursor-pointer transition-colors ${
                                active
                                  ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                                  : "bg-[#18181B] text-zinc-200 border-zinc-700"
                              }`}
                            >
                              {opt.nome}
                            </button>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        data-testid={`customer-tree-add-group-${grp.slug}`}
                        disabled={!canOrder || !chosen}
                        onClick={() => handleAddSingleGroupItem(cat, grp)}
                        className="w-full py-2.5 px-3 rounded-xl bg-[#00E676]/15 hover:bg-[#00E676]/25 border border-[#00E676]/50 text-[#00E676] font-sans text-xs font-bold cursor-pointer disabled:opacity-45"
                      >
                        Adicionar {grp.nome} ({chosen?.nome}) · R${" "}
                        {unitPrice.toFixed(2).replace(".", ",")}
                      </button>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </section>
      )}

      {products.length === 0 && activeMenuTree.length === 0 && (
        <section className="mt-6">
          <h2 className="font-sans text-[16px] font-bold text-white mb-3">Cardápio disponível</h2>
          <div className="rounded-2xl p-6 text-center bg-[#121215] border border-zinc-800">
            <Package size={32} className="mx-auto text-zinc-600 mb-2" />
            <p className="font-sans text-[13px] text-zinc-400">
              Nenhum produto com estoque disponível no momento.
            </p>
          </div>
        </section>
      )}

      {/* ===================================================================== */}
      {/* MODAL CONFIGURADOR DE ITEM DARK GAMER/BET (z-[10050] acima BottomNav) */}
      {/* ===================================================================== */}
      {configurator && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="customer-item-configurator-modal"
          className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-4"
          style={{ zIndex: 10050 }}
          onClick={() => setConfigurator(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-[#121215] border border-zinc-800 shadow-2xl flex flex-col max-h-[88dvh] overflow-hidden"
          >
            {/* Header fixo */}
            <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between gap-3 shrink-0 bg-[#09090B]/90">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-xl bg-[#18181B] border border-zinc-800 flex items-center justify-center text-xl shrink-0">
                  {configurator.category.emoji}
                </span>
                <div className="min-w-0">
                  <h2 className="font-sans text-base font-bold text-white truncate m-0">
                    {configurator.item.nome}
                  </h2>
                  {configurator.item.subtitulo && (
                    <p className="font-sans text-xs text-zinc-400 truncate m-0">
                      {configurator.item.subtitulo}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                aria-label="Fechar configurador"
                onClick={() => setConfigurator(null)}
                className="w-8 h-8 rounded-full bg-[#18181B] border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            {/* Body rolável: Grupos de Opções na ordem */}
            <div className="flex-1 overflow-y-auto min-h-0 p-5 space-y-5">
              {configurator.groups.map((grp, idx) => {
                const isMulti = grp.tipoSelecao === "grupo_multiplo";
                const singleChosenId = modalSingleChoices[grp.id];
                const multiChosenIds = modalMultiChoices[grp.id] || [];
                const isSatisfied = isMulti
                  ? multiChosenIds.length > 0
                  : Boolean(singleChosenId);

                return (
                  <div
                    key={grp.id}
                    data-testid={`configurator-group-${grp.slug}`}
                    className="space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="font-sans text-sm font-bold text-white m-0">
                          {idx + 1}. {grp.nome}
                        </p>
                        <p className="font-sans text-[11px] text-zinc-400 m-0">
                          {isMulti ? "Escolha quantas opções quiser" : "Escolha 1 opção"}
                        </p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider shrink-0 border ${
                          grp.obrigatorio
                            ? isSatisfied
                              ? "bg-[#00E676]/15 text-[#00E676] border-[#00E676]/35"
                              : "bg-amber-500/15 text-amber-300 border-amber-500/35"
                            : "bg-zinc-800 text-zinc-400 border-zinc-700"
                        }`}
                      >
                        {grp.obrigatorio ? (isSatisfied ? "Escolhido" : "Obrigatório") : "Opcional"}
                      </span>
                    </div>

                    <div className="space-y-2">
                      {grp.children.map((opt) => {
                        const selected = isMulti
                          ? multiChosenIds.includes(opt.id)
                          : singleChosenId === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            data-testid={`configurator-opt-${opt.slug}`}
                            onClick={() => {
                              if (isMulti) {
                                toggleModalMultiChoice(grp.id, opt.id);
                              } else {
                                setModalSingleChoices((p) => ({ ...p, [grp.id]: opt.id }));
                              }
                            }}
                            className={`w-full flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 border text-left cursor-pointer transition-colors ${
                              selected
                                ? "bg-[#00E676]/15 border-[#00E676] text-white"
                                : "bg-[#18181B] border-zinc-800 hover:border-zinc-700 text-zinc-200"
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className={`w-5 h-5 flex items-center justify-center shrink-0 border ${
                                  isMulti ? "rounded-md" : "rounded-full"
                                } ${
                                  selected
                                    ? "bg-[#00E676] border-[#00E676] text-[#09090B]"
                                    : "bg-[#09090B] border-zinc-600"
                                }`}
                              >
                                {selected && <Check size={12} strokeWidth={3} />}
                              </span>
                              <div className="min-w-0">
                                <span className="block font-sans text-xs font-bold truncate">
                                  {opt.nome}
                                </span>
                                {opt.subtitulo && (
                                  <span className="block font-sans text-[11px] text-zinc-400 truncate">
                                    {opt.subtitulo}
                                  </span>
                                )}
                              </div>
                            </div>
                            <span
                              className={`font-sans text-xs font-bold shrink-0 ${
                                opt.precoVenda > 0 ? "text-[#00E676]" : "text-zinc-400"
                              }`}
                            >
                              {formatOptionPriceHint(opt.precoVenda, opt.modoPreco)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer fixo com validação de obrigatórios + preço ao vivo */}
            <div className="px-5 py-4 border-t border-zinc-800 bg-[#09090B]/95 shrink-0 space-y-2.5">
              {missingMandatoryGroups.length > 0 && (
                <p
                  data-testid="configurator-mandatory-warning"
                  className="font-sans text-[11px] font-semibold text-amber-300 m-0 text-center"
                >
                  Escolha obrigatório: {missingMandatoryGroups.map((g) => g.nome).join(", ")}
                </p>
              )}
              <button
                type="button"
                data-testid="configurator-confirm-add-btn"
                disabled={!canOrder || missingMandatoryGroups.length > 0}
                onClick={handleConfirmConfiguredItem}
                className="w-full py-3.5 px-4 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] font-sans text-xs font-extrabold uppercase tracking-wider border-0 cursor-pointer disabled:bg-zinc-800 disabled:text-zinc-500 disabled:cursor-not-allowed transition-colors"
              >
                Adicionar ao carrinho · R$ {configuratorLivePrice.toFixed(2).replace(".", ",")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating Cart Bar (posicionado acima da BottomNav z-[1500]) */}
      {totalQty > 0 && (
        <div
          data-testid="ambulante-catalog-cart-cta"
          className="fixed left-4 right-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-[1600]"
          style={{ maxWidth: 480, margin: "0 auto", zIndex: 1600 }}
        >
          <button
            type="button"
            onClick={() => navigate("/app/ambulantes/carrinho")}
            className="w-full flex items-center justify-between rounded-2xl border-none bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] py-4 px-5 cursor-pointer shadow-[0_10px_30px_rgba(0,230,118,0.35)] transition-colors"
          >
            <div className="flex items-center gap-2.5">
              <ShoppingCart size={20} />
              <span className="font-sans text-[15px] font-bold">
                Ver carrinho ({totalQty})
              </span>
            </div>
            <span className="font-sans text-[16px] font-extrabold">
              R$ {state.total.toFixed(2).replace(".", ",")}
            </span>
          </button>
        </div>
      )}
    </div>
  );
};

export default AmbulanteCatalogPage;
