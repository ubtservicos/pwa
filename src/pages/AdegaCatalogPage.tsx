import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Loader2,
  MapPin,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  Store,
  Truck,
  Wine,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import {
  ADEGA_SECOES,
  ADEGA_SECAO_LABELS,
  formatBrl,
  type AdegaSecaoKey,
} from "@/lib/adegasCatalog";
import {
  formatAdegaAddress,
  readAdegaCart,
  writeAdegaCart,
  type AdegaCartItem,
  type AdegaStoreSummary,
} from "@/lib/adegaCart";

interface ProviderVitrineItem {
  item_id: string;
  secao: AdegaSecaoKey;
  tipo_produto: string;
  marca: string;
  nome: string;
  descricao: string;
  preco_venda: number;
  proibido_menores: boolean;
  ordem: number;
}

export default function AdegaCatalogPage() {
  const { prestadorId } = useParams<{ prestadorId: string }>();
  const navigate = useNavigate();

  const [store, setStore] = useState<AdegaStoreSummary | null>(null);
  const [items, setItems] = useState<ProviderVitrineItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [activeSecao, setActiveSecao] = useState<"all" | AdegaSecaoKey>("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [quantities, setQuantities] = useState<Record<string, number>>({});

  const loadVitrine = useCallback(async () => {
    if (!prestadorId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [storeRes, cfgRes] = await Promise.all([
        supabase
          .from("prestador_adega")
          .select(
            "user_id, nome_fantasia, rua, numero, bairro, cidade, latitude, longitude, online, aceita_entrega, aceita_retirada, taxa_entrega, aviso_frete_ativo, horario_funcionamento",
          )
          .eq("user_id", prestadorId)
          .maybeSingle(),
        supabase
          .from("prestador_adega_cardapio_config")
          .select("item_id, nome_custom, marca_custom, descricao_custom, preco_venda, ativo, em_estoque")
          .eq("prestador_id", prestadorId)
          .eq("ativo", true)
          .eq("em_estoque", true),
      ]);

      if (storeRes.error) throw storeRes.error;
      if (!storeRes.data) {
        setErrorMsg("Adega não encontrada ou indisponível.");
        setStore(null);
        setItems([]);
        return;
      }

      const d = storeRes.data as any;
      const loadedStore: AdegaStoreSummary = {
        user_id: String(d.user_id),
        nome_fantasia: String(d.nome_fantasia || "Adega Parceira UBT"),
        rua: d.rua ?? null,
        numero: d.numero ?? null,
        bairro: d.bairro ?? null,
        cidade: d.cidade ?? "Ubatuba",
        latitude: typeof d.latitude === "number" ? d.latitude : d.latitude ? Number(d.latitude) : null,
        longitude: typeof d.longitude === "number" ? d.longitude : d.longitude ? Number(d.longitude) : null,
        online: Boolean(d.online),
        aceita_entrega: d.aceita_entrega !== false,
        aceita_retirada: d.aceita_retirada !== false,
        taxa_entrega: Number(d.taxa_entrega || 0),
        aviso_frete_ativo: d.aviso_frete_ativo !== false,
        horario_funcionamento: d.horario_funcionamento ?? null,
      };
      setStore(loadedStore);

      const activeConfigs = (Array.isArray(cfgRes.data) ? cfgRes.data : []).filter(
        (c: any) => Boolean(c.ativo) && Boolean(c.em_estoque) && Number(c.preco_venda) > 0,
      );

      if (activeConfigs.length === 0) {
        setItems([]);
        return;
      }

      const itemIds = activeConfigs.map((c: any) => String(c.item_id));
      const { data: catalogRows, error: catErr } = await supabase
        .from("adega_catalogo_itens")
        .select("id, secao, tipo_produto, marca, nome, descricao, proibido_menores, ordem")
        .in("id", itemIds);

      if (catErr) throw catErr;

      const metaById = new Map<string, any>();
      for (const row of Array.isArray(catalogRows) ? catalogRows : []) {
        metaById.set(String(row.id), row);
      }

      const vitrine: ProviderVitrineItem[] = [];
      for (const cfg of activeConfigs) {
        const meta = metaById.get(String(cfg.item_id));
        if (!meta) continue;
        vitrine.push({
          item_id: String(cfg.item_id),
          secao: meta.secao as AdegaSecaoKey,
          tipo_produto: String(meta.tipo_produto || ""),
          marca: String((cfg.marca_custom && String(cfg.marca_custom).trim()) || meta.marca || ""),
          nome: String((cfg.nome_custom && String(cfg.nome_custom).trim()) || meta.nome || ""),
          descricao:
            cfg.descricao_custom !== undefined && cfg.descricao_custom !== null
              ? String(cfg.descricao_custom)
              : String(meta.descricao || ""),
          preco_venda: Number(cfg.preco_venda),
          proibido_menores: Boolean(meta.proibido_menores),
          ordem: Number(meta.ordem || 0),
        });
      }

      vitrine.sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome, "pt-BR"));
      setItems(vitrine);

      // Restaura carrinho existente desta mesma adega
      const existingCart = readAdegaCart();
      if (existingCart && existingCart.prestador_id === loadedStore.user_id) {
        const restored: Record<string, number> = {};
        for (const it of existingCart.items) {
          if (vitrine.some((v) => v.item_id === it.item_id) && it.quantidade > 0) {
            restored[it.item_id] = it.quantidade;
          }
        }
        setQuantities(restored);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao carregar cardápio desta adega.");
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [prestadorId]);

  useEffect(() => {
    void loadVitrine();
  }, [loadVitrine]);

  const availableSections = useMemo(() => {
    const present = new Set(items.map((i) => i.secao));
    return ADEGA_SECOES.filter((s) => present.has(s.key));
  }, [items]);

  const visibleItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return items.filter((item) => {
      if (activeSecao !== "all" && item.secao !== activeSecao) return false;
      if (q) {
        const hay = `${item.nome} ${item.marca} ${item.tipo_produto} ${item.descricao}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, activeSecao, searchTerm]);

  const syncCartToStorage = useCallback(
    (nextQuantities: Record<string, number>) => {
      if (!store) return;
      const cartItems: AdegaCartItem[] = [];
      for (const item of items) {
        const qty = nextQuantities[item.item_id] || 0;
        if (qty > 0) {
          cartItems.push({
            item_id: item.item_id,
            nome: item.nome,
            marca: item.marca,
            secao: item.secao,
            preco_unitario: item.preco_venda,
            quantidade: qty,
            proibido_menores: item.proibido_menores,
          });
        }
      }
      writeAdegaCart(
        cartItems.length > 0
          ? { prestador_id: store.user_id, store, items: cartItems }
          : null,
      );
    },
    [store, items],
  );

  const changeQty = (itemId: string, delta: number) => {
    setQuantities((prev) => {
      const nextVal = Math.max(0, (prev[itemId] || 0) + delta);
      const next = { ...prev };
      if (nextVal === 0) {
        delete next[itemId];
      } else {
        next[itemId] = nextVal;
      }
      syncCartToStorage(next);
      return next;
    });
  };

  const cartSummary = useMemo(() => {
    let count = 0;
    let subtotal = 0;
    for (const item of items) {
      const qty = quantities[item.item_id] || 0;
      if (qty > 0) {
        count += qty;
        subtotal += qty * item.preco_venda;
      }
    }
    return { count, subtotal: Number(subtotal.toFixed(2)) };
  }, [items, quantities]);

  return (
    <div
      data-testid="adega-catalog-page"
      className="min-h-dvh overflow-y-auto bg-[#09090B] text-white font-sans px-5 pt-5 pb-40 pb-[calc(10rem+env(safe-area-inset-bottom))]"
    >
      <div className="max-w-xl mx-auto space-y-5">
        {/* Header */}
        <header className="flex items-start gap-3">
          <button
            type="button"
            aria-label="Voltar"
            onClick={() => navigate("/app/adegas")}
            className="w-10 h-10 rounded-full bg-[#121215] border border-zinc-800 flex items-center justify-center text-white cursor-pointer shrink-0 mt-0.5"
          >
            <ArrowLeft size={18} />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <Wine size={16} className="text-[#00E676] shrink-0" />
              <h1 className="font-sans text-lg font-bold text-white m-0 truncate">
                {store?.nome_fantasia || "Cardápio da Adega"}
              </h1>
            </div>
            {store && (
              <>
                <p className="text-xs text-zinc-400 m-0 mt-0.5 flex items-center gap-1">
                  <MapPin size={12} className="text-zinc-500 shrink-0" />
                  <span className="truncate">{formatAdegaAddress(store)}</span>
                </p>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {store.aceita_entrega && (
                    <span className="px-2.5 py-0.5 rounded-full bg-[#00E676]/15 border border-[#00E676]/30 text-[11px] font-semibold text-[#00E676] inline-flex items-center gap-1">
                      <Truck size={11} />
                      Entrega • {store.taxa_entrega > 0 ? formatBrl(store.taxa_entrega) : "Grátis"}
                    </span>
                  )}
                  {store.aceita_retirada && (
                    <span className="px-2.5 py-0.5 rounded-full bg-zinc-900 border border-zinc-800 text-[11px] font-semibold text-zinc-300 inline-flex items-center gap-1">
                      <Store size={11} />
                      Retirada no balcão
                    </span>
                  )}
                </div>
              </>
            )}
          </div>
        </header>

        {/* Busca + Abas de Seção */}
        {!loading && items.length > 0 && (
          <div className="space-y-3">
            <div className="relative">
              <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar produto ou marca..."
                className="w-full pl-10 pr-4 py-3 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm text-white placeholder:text-zinc-500 outline-none"
              />
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setActiveSecao("all")}
                className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap cursor-pointer border ${
                  activeSecao === "all"
                    ? "bg-[#00E676] border-[#00E676] text-[#09090B]"
                    : "bg-[#121215] border-zinc-800 text-zinc-400 hover:text-white"
                }`}
              >
                Todos ({items.length})
              </button>
              {availableSections.map((sec) => (
                <button
                  key={sec.key}
                  type="button"
                  onClick={() => setActiveSecao(sec.key)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap cursor-pointer border ${
                    activeSecao === sec.key
                      ? "bg-[#00E676] border-[#00E676] text-[#09090B]"
                      : "bg-[#121215] border-zinc-800 text-zinc-400 hover:text-white"
                  }`}
                >
                  {sec.shortLabel}
                </button>
              ))}
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl px-4 py-3 bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}

        {loading ? (
          <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-8 flex items-center justify-center gap-2 text-sm text-zinc-400">
            <Loader2 size={18} className="animate-spin text-[#00E676]" />
            <span>Carregando cardápio...</span>
          </div>
        ) : items.length === 0 ? (
          <div
            data-testid="adega-catalog-empty"
            className="rounded-2xl bg-[#121215] border border-zinc-800 p-8 text-center space-y-2"
          >
            <Wine size={24} className="mx-auto text-zinc-600" />
            <h2 className="text-base font-bold text-white m-0">
              Cardápio sem itens disponíveis no momento
            </h2>
            <p className="text-xs text-zinc-400 m-0">
              Esta adega ainda não possui itens ativos em estoque para venda online.
            </p>
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 text-center text-xs text-zinc-400">
            Nenhum item encontrado para a busca informada.
          </div>
        ) : (
          <div data-testid="adega-catalog-list" className="space-y-3">
            {visibleItems.map((item) => {
              const qty = quantities[item.item_id] || 0;
              return (
                <div
                  key={item.item_id}
                  data-testid={`adega-vitrine-item-${item.item_id}`}
                  className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                        {ADEGA_SECAO_LABELS[item.secao]}
                      </span>
                      {item.proibido_menores && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/35 text-[10px] font-extrabold text-rose-300">
                          +18
                        </span>
                      )}
                    </div>
                    <h3 className="text-sm font-bold text-white m-0 leading-snug">
                      {item.nome}
                    </h3>
                    {item.marca && (
                      <p className="text-xs text-zinc-400 m-0">{item.marca}</p>
                    )}
                    {item.descricao && (
                      <p className="text-[11px] text-zinc-500 m-0 line-clamp-2">
                        {item.descricao}
                      </p>
                    )}
                    <p
                      data-testid={`adega-vitrine-price-${item.item_id}`}
                      className="text-base font-mono font-extrabold text-[#00E676] m-0 pt-1"
                    >
                      {formatBrl(item.preco_venda)}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {qty > 0 ? (
                      <div className="flex items-center gap-2 rounded-xl bg-[#09090B] border border-[#00E676]/40 p-1">
                        <button
                          type="button"
                          aria-label={`Remover ${item.nome}`}
                          data-testid={`adega-dec-${item.item_id}`}
                          onClick={() => changeQty(item.item_id, -1)}
                          className="w-8 h-8 rounded-lg bg-zinc-800 text-white border-0 flex items-center justify-center cursor-pointer"
                        >
                          <Minus size={14} />
                        </button>
                        <span
                          data-testid={`adega-qty-${item.item_id}`}
                          className="w-6 text-center font-mono text-sm font-bold text-white"
                        >
                          {qty}
                        </span>
                        <button
                          type="button"
                          aria-label={`Adicionar ${item.nome}`}
                          data-testid={`adega-inc-${item.item_id}`}
                          onClick={() => changeQty(item.item_id, 1)}
                          className="w-8 h-8 rounded-lg bg-[#00E676] text-[#09090B] border-0 flex items-center justify-center cursor-pointer"
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        data-testid={`adega-add-${item.item_id}`}
                        onClick={() => changeQty(item.item_id, 1)}
                        className="px-3.5 py-2 rounded-xl bg-[#00E676] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus size={14} />
                        <span>Adicionar</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Barra flutuante Ver Carrinho acima da BottomNav (1500) */}
      {cartSummary.count > 0 && (
        <div
          data-testid="adega-floating-cart-bar"
          className="fixed left-0 right-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-[1600] px-5 pointer-events-none"
        >
          <div className="max-w-xl mx-auto pointer-events-auto">
            <button
              type="button"
              data-testid="adega-goto-cart-btn"
              onClick={() => navigate("/app/adegas/carrinho")}
              className="w-full py-3.5 px-4 rounded-2xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 shadow-2xl shadow-black/60 flex items-center justify-between cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 font-extrabold text-sm">
                <ShoppingBag size={18} />
                <span>Ver carrinho ({cartSummary.count})</span>
              </span>
              <span className="font-mono font-extrabold text-sm">
                {formatBrl(cartSummary.subtotal)}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
