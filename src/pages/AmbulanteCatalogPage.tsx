import { useEffect, useState, useMemo } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Star, Plus, Minus, ShoppingCart, Package, Check } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAmbulantePedido } from "@/contexts/AmbulantePedidoContext";
import { UBATUBA_CENTER } from "@/lib/googleMapsConfig";
import { isAmbulanteProductHidden } from "@/lib/ambulantesCatalog";
import {
  buildAmbulanteMenuTree,
  formatHierarchicalOrderItemLabel,
  type RawMenuTreeNode,
  type RawProviderMenuConfig,
  type ResolvedMenuNode,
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

  // Seleções ativas para grupos hierárquicos (ex.: Açaí Tamanho + Complementos, Batida de frutas)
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
          .select("id, prestador_id, is_online, modalidade, lat, lng, delivery_fee, praia_referencia, ponto_referencia")
          .eq("id", sessionId)
          .maybeSingle();

        const vendorUid = sess?.prestador_id || sessionId;

        const safeTreeNodes = async (): Promise<RawMenuTreeNode[]> => {
          try {
            const { data } = await supabase
              .from("ambulante_menu_tree")
              .select(
                "id, prestador_id, parent_id, categoria_slug, nivel, slug, nome, subtitulo, tipo_selecao, preco_sugerido, ordem, ativo_padrao",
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
            .select("id_produto_padrao, preco_venda, quantidade, disponivel, produtos_padrao(id, nome_produto, imagem_url, categoria)")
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
          (estoqueRows || []).find((r: any) => r?.produtos_padrao?.categoria)?.produtos_padrao?.categoria,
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
  const distKm = vendor ? haversineDistanceKm(userCoords.lat, userCoords.lng, vendor.lat, vendor.lng) : null;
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

      {/* Cardápio Hierárquico Personalizado do Prestador (3 níveis: Categorias -> Grupos/Itens -> Opções) */}
      {activeMenuTree.length > 0 && (
        <section data-testid="customer-hierarchical-menu" className="mt-6 space-y-5">
          <h2 className="font-sans text-[16px] font-bold text-white">
            {products.length > 0 ? "Opções & Personalizados" : "Cardápio disponível"}
          </h2>

          {activeMenuTree.map((cat) => {
            // Verifica se a categoria é um montador composto (ex.: Açaí = grupo_unico + grupo_multiplo)
            const singleGroups = cat.children.filter(
              (ch) => ch.tipoSelecao === "grupo_unico" && ch.children.length > 0,
            );
            const multiGroups = cat.children.filter(
              (ch) => ch.tipoSelecao === "grupo_multiplo" && ch.children.length > 0,
            );
            const directItems = cat.children.filter(
              (ch) => ch.tipoSelecao === "item" || ch.children.length === 0,
            );
            const isCompositeBuilder =
              singleGroups.length === 1 && multiGroups.length >= 1 && directItems.length === 0;

            if (isCompositeBuilder) {
              const singleGrp = singleGroups[0];
              const multiGrp = multiGroups[0];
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

                  {/* Grupo único (ex.: Tamanho) */}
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

                  {/* Grupo múltiplo (ex.: Complementos) */}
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
                  <h3 className="font-sans text-[15px] font-bold text-white m-0">{cat.nome}</h3>
                </div>

                {/* Itens diretos (nível 2) */}
                {directItems.map((item) => {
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

                {/* Grupos de escolha única dentro da categoria (ex.: Bebidas -> Batida de frutas) */}
                {singleGroups.map((grp) => {
                  const chosenId = singleSelectionByGroup[grp.id] || grp.children[0]?.id;
                  const chosen = grp.children.find((o) => o.id === chosenId);
                  const unitPrice = chosen && chosen.precoVenda > 0 ? chosen.precoVenda : grp.precoVenda;
                  return (
                    <div
                      key={grp.id}
                      data-testid={`customer-tree-group-${grp.slug}`}
                      className="rounded-2xl p-3.5 bg-[#121215] border border-zinc-800 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="font-sans text-[14px] font-bold text-white m-0">{grp.nome}</p>
                          {grp.subtitulo && (
                            <p className="font-sans text-[11px] text-zinc-400 m-0">{grp.subtitulo}</p>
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
                        Adicionar {grp.nome} ({chosen?.nome}) · R$ {unitPrice.toFixed(2).replace(".", ",")}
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
