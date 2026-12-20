import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clock,
  Flame,
  Loader2,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Snowflake,
  Thermometer,
  Wine,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import {
  ADEGA_SECOES,
  ADEGA_SECAO_LABELS,
  computeAdegaComboSummary,
  formatBrl,
  parseAdegaComboItems,
  resolveEffectiveAdegaPrice,
  supportsTemperatureForSection,
  type AdegaComboItemEntry,
  type AdegaSecaoKey,
  type AdegaSortMode,
  type AdegaTemperatura,
} from "@/lib/adegasCatalog";
import {
  formatAdegaAddress,
  getAdegaCartItemKey,
  readAdegaCartForStore,
  writeAdegaCartForStore,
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
  em_promocao: boolean;
  preco_promocional: number | null;
  preco_efetivo: number;
  is_combo: boolean;
  combo_itens: AdegaComboItemEntry[];
  supportsTemperature: boolean;
  proibido_menores: boolean;
  ordem: number;
}

const SORT_OPTIONS: ReadonlyArray<{ key: AdegaSortMode; label: string }> = [
  { key: "alfabetica", label: "Listar: A–Z" },
  { key: "alfabetica_desc", label: "Listar: Z–A" },
  { key: "preco_asc", label: "+ Baratos" },
  { key: "preco_desc", label: "+ Caras" },
];

export default function AdegaCatalogPage() {
  const { prestadorId } = useParams<{ prestadorId: string }>();
  const navigate = useNavigate();

  const [store, setStore] = useState<AdegaStoreSummary | null>(null);
  const [items, setItems] = useState<ProviderVitrineItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Filtros e ordenação (chips multi-select ON/OFF + Combos/Promoções + busca no rodapé do bloco)
  const [searchTerm, setSearchTerm] = useState("");
  const [activeSecoes, setActiveSecoes] = useState<AdegaSecaoKey[]>([]);
  const [onlyPromos, setOnlyPromos] = useState(false);
  const [onlyCombos, setOnlyCombos] = useState(false);
  const [sortMode, setSortMode] = useState<AdegaSortMode>("alfabetica");
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const filterMenuRef = useRef<HTMLDivElement | null>(null);

  // Temperatura ativa selecionada por item no card (padrão "gelada")
  const [selectedTempByItem, setSelectedTempByItem] = useState<Record<string, AdegaTemperatura>>(
    {},
  );
  // Quantidades no carrinho chaveadas por `${item_id}:${temperatura || 'padrao'}`
  const [quantitiesByKey, setQuantitiesByKey] = useState<Record<string, number>>({});
  const [savedObservacoes, setSavedObservacoes] = useState<string>("");

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  useEffect(() => {
    if (!filterMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (filterMenuRef.current && !filterMenuRef.current.contains(e.target as Node)) {
        setFilterMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [filterMenuOpen]);

  const loadVitrine = useCallback(async () => {
    if (!prestadorId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [storeRes, cfgRes] = await Promise.all([
        supabase
          .from("prestador_adega")
          .select(
            "user_id, nome_fantasia, rua, numero, bairro, cidade, latitude, longitude, online, aceita_entrega, aceita_retirada, taxa_entrega, aviso_frete_ativo, horario_funcionamento, tempo_medio_preparo_min, avaliacao_media, total_avaliacoes",
          )
          .eq("user_id", prestadorId)
          .maybeSingle(),
        supabase
          .from("prestador_adega_cardapio_config")
          .select(
            "item_id, nome_custom, marca_custom, descricao_custom, preco_venda, ativo, em_estoque, em_promocao, preco_promocional, is_combo, combo_itens, oferece_temperatura",
          )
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
        latitude:
          typeof d.latitude === "number" ? d.latitude : d.latitude ? Number(d.latitude) : null,
        longitude:
          typeof d.longitude === "number" ? d.longitude : d.longitude ? Number(d.longitude) : null,
        online: Boolean(d.online),
        aceita_entrega: d.aceita_entrega !== false,
        aceita_retirada: d.aceita_retirada !== false,
        taxa_entrega: Number(d.taxa_entrega || 0),
        aviso_frete_ativo: d.aviso_frete_ativo !== false,
        horario_funcionamento: d.horario_funcionamento ?? null,
        tempo_medio_preparo_min: Number(d.tempo_medio_preparo_min || 25),
        avaliacao_media:
          d.avaliacao_media !== null && d.avaliacao_media !== undefined
            ? Number(d.avaliacao_media)
            : null,
        total_avaliacoes: Number(d.total_avaliacoes || 0),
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
        .select(
          "id, secao, tipo_produto, marca, nome, descricao, proibido_menores, ordem, suporta_temperatura, is_combo, combo_itens",
        )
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
        const secao = meta.secao as AdegaSecaoKey;
        const precoVenda = Number(cfg.preco_venda);
        const emPromocao = Boolean(cfg.em_promocao);
        const precoPromo =
          cfg.preco_promocional !== undefined && cfg.preco_promocional !== null
            ? Number(cfg.preco_promocional)
            : null;
        const precoEfetivo = resolveEffectiveAdegaPrice(precoVenda, emPromocao, precoPromo);
        const supportsTemp =
          cfg.oferece_temperatura !== undefined && cfg.oferece_temperatura !== null
            ? Boolean(cfg.oferece_temperatura)
            : meta.suporta_temperatura !== undefined && meta.suporta_temperatura !== null
              ? Boolean(meta.suporta_temperatura)
              : supportsTemperatureForSection(secao);

        const cfgComboItens = parseAdegaComboItems(cfg.combo_itens);
        const metaComboItens = parseAdegaComboItems(meta.combo_itens);
        const resolvedComboItens = cfgComboItens.length > 0 ? cfgComboItens : metaComboItens;

        vitrine.push({
          item_id: String(cfg.item_id),
          secao,
          tipo_produto: String(meta.tipo_produto || ""),
          marca: String((cfg.marca_custom && String(cfg.marca_custom).trim()) || meta.marca || ""),
          nome: String((cfg.nome_custom && String(cfg.nome_custom).trim()) || meta.nome || ""),
          descricao:
            cfg.descricao_custom !== undefined && cfg.descricao_custom !== null
              ? String(cfg.descricao_custom)
              : String(meta.descricao || ""),
          preco_venda: precoVenda,
          em_promocao: emPromocao && precoEfetivo < precoVenda,
          preco_promocional: emPromocao && precoEfetivo < precoVenda ? precoEfetivo : null,
          preco_efetivo: precoEfetivo,
          is_combo: Boolean(cfg.is_combo || meta.is_combo || resolvedComboItens.length >= 2),
          combo_itens: resolvedComboItens,
          supportsTemperature: supportsTemp,
          proibido_menores: Boolean(meta.proibido_menores),
          ordem: Number(meta.ordem || 0),
        });
      }

      vitrine.sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome, "pt-BR"));
      setItems(vitrine);

      // Restaura carrinho salvo no localStorage desta mesma adega
      const existingCart = readAdegaCartForStore(loadedStore.user_id);
      if (existingCart && existingCart.prestador_id === loadedStore.user_id) {
        const restored: Record<string, number> = {};
        for (const it of existingCart.items) {
          const match = vitrine.find((v) => v.item_id === it.item_id);
          if (match && it.quantidade > 0) {
            const temp: AdegaTemperatura | null = match.supportsTemperature
              ? it.temperatura === "natural"
                ? "natural"
                : "gelada"
              : null;
            const key = getAdegaCartItemKey(it.item_id, temp);
            restored[key] = (restored[key] || 0) + it.quantidade;
          }
        }
        setQuantitiesByKey(restored);
        if (existingCart.observacoes) {
          setSavedObservacoes(existingCart.observacoes);
        }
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

  const promoCount = useMemo(() => items.filter((i) => i.em_promocao).length, [items]);
  const comboCount = useMemo(() => items.filter((i) => i.is_combo).length, [items]);

  const visibleItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const filtered = items.filter((item) => {
      if (activeSecoes.length > 0 && !activeSecoes.includes(item.secao)) return false;
      if (onlyPromos && !item.em_promocao) return false;
      if (onlyCombos && !item.is_combo) return false;
      if (q) {
        const comboNames = item.combo_itens.map((c) => c.nome).join(" ");
        const hay = `${item.nome} ${item.marca} ${item.tipo_produto} ${item.descricao} ${comboNames}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...filtered];
    if (sortMode === "alfabetica") {
      sorted.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    } else if (sortMode === "alfabetica_desc") {
      sorted.sort((a, b) => b.nome.localeCompare(a.nome, "pt-BR"));
    } else if (sortMode === "preco_asc") {
      sorted.sort((a, b) => a.preco_efetivo - b.preco_efetivo || a.nome.localeCompare(b.nome, "pt-BR"));
    } else if (sortMode === "preco_desc") {
      sorted.sort((a, b) => b.preco_efetivo - a.preco_efetivo || a.nome.localeCompare(b.nome, "pt-BR"));
    }
    return sorted;
  }, [items, activeSecoes, onlyPromos, onlyCombos, searchTerm, sortMode]);

  const syncCartToStorage = useCallback(
    (nextQuantities: Record<string, number>) => {
      if (!store) return;
      const itemById = new Map(items.map((i) => [i.item_id, i]));
      const cartItems: AdegaCartItem[] = [];

      for (const [cartKey, qty] of Object.entries(nextQuantities)) {
        if (!qty || qty <= 0) continue;
        const [itemId, tempTag] = cartKey.split(":");
        const item = itemById.get(itemId);
        if (!item) continue;
        const temperatura: AdegaTemperatura | null =
          tempTag === "gelada" || tempTag === "natural" ? tempTag : null;
        cartItems.push({
          cart_key: cartKey,
          item_id: item.item_id,
          nome: item.nome,
          marca: item.marca,
          secao: item.secao,
          preco_unitario: item.preco_efetivo,
          preco_original: item.em_promocao ? item.preco_venda : null,
          em_promocao: item.em_promocao,
          temperatura,
          quantidade: qty,
          proibido_menores: item.proibido_menores,
        });
      }

      writeAdegaCartForStore(
        cartItems.length > 0
          ? {
              prestador_id: store.user_id,
              store,
              items: cartItems,
              observacoes: savedObservacoes || undefined,
            }
          : null,
        store.user_id,
      );
    },
    [store, items, savedObservacoes],
  );

  const getActiveTempForItem = (item: ProviderVitrineItem): AdegaTemperatura | null => {
    if (!item.supportsTemperature) return null;
    return selectedTempByItem[item.item_id] || "gelada";
  };

  const changeQty = (item: ProviderVitrineItem, delta: number) => {
    const temp = getActiveTempForItem(item);
    const key = getAdegaCartItemKey(item.item_id, temp);
    setQuantitiesByKey((prev) => {
      const nextVal = Math.max(0, (prev[key] || 0) + delta);
      const next = { ...prev };
      if (nextVal === 0) {
        delete next[key];
      } else {
        next[key] = nextVal;
      }
      syncCartToStorage(next);
      return next;
    });
  };

  const cartSummary = useMemo(() => {
    const itemById = new Map(items.map((i) => [i.item_id, i]));
    let count = 0;
    let subtotal = 0;
    for (const [cartKey, qty] of Object.entries(quantitiesByKey)) {
      if (!qty || qty <= 0) continue;
      const [itemId] = cartKey.split(":");
      const item = itemById.get(itemId);
      if (!item) continue;
      count += qty;
      subtotal += qty * item.preco_efetivo;
    }
    return { count, subtotal: Number(subtotal.toFixed(2)) };
  }, [items, quantitiesByKey]);

  const hasCustomSort = sortMode !== "alfabetica";

  const handleToggleSectionChip = (secao: AdegaSecaoKey, label: string) => {
    const prevSearch = searchTerm.trim();
    if (prevSearch.length > 0) {
      setSearchTerm("");
      showToast(`Busca "${prevSearch}" limpa para mostrar ${label}`);
    }
    setActiveSecoes((prev) =>
      prev.includes(secao) ? prev.filter((s) => s !== secao) : [...prev, secao],
    );
  };

  const handleTogglePromos = () => {
    const prevSearch = searchTerm.trim();
    if (prevSearch.length > 0) {
      setSearchTerm("");
      showToast(`Busca "${prevSearch}" limpa para mostrar Promoções`);
    }
    setOnlyPromos((prev) => !prev);
  };

  const handleToggleCombos = () => {
    const prevSearch = searchTerm.trim();
    if (prevSearch.length > 0) {
      setSearchTerm("");
      showToast(`Busca "${prevSearch}" limpa para mostrar Combos`);
    }
    setOnlyCombos((prev) => !prev);
  };

  return (
    <div
      data-testid="adega-catalog-page"
      className="h-[calc(100dvh-64px)] flex flex-col overflow-hidden bg-[#09090B] text-white font-sans"
    >
      {/* ===================================================================== */}
      {/* BLOCO 1 (shrink-0): CABEÇALHO + BARRA FIXA DE 3 LINHAS                */}
      {/* ===================================================================== */}
      <div
        data-testid="adega-catalog-header"
        className="shrink-0 z-40 bg-[#09090B]/95 backdrop-blur-md border-b border-zinc-800/90"
      >
        <div className="max-w-xl mx-auto px-4 pt-3.5 pb-3 space-y-2.5">
          {/* Topo da Loja */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Voltar"
              onClick={() => navigate("/app/adegas")}
              className="w-10 h-10 rounded-full bg-[#121215] border border-zinc-800 flex items-center justify-center text-white cursor-pointer shrink-0"
            >
              <ArrowLeft size={18} />
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="font-sans text-base font-extrabold text-white m-0 truncate flex items-center gap-2">
                <Wine size={16} className="text-[#00E676] shrink-0" />
                <span className="truncate">{store?.nome_fantasia || "Cardápio da Adega"}</span>
              </h1>
              {store && (
                <p
                  data-testid="adega-store-header-subline"
                  className="text-[11px] text-zinc-400 m-0 truncate flex items-center gap-1"
                >
                  <span className="truncate">
                    {formatAdegaAddress(store)} · ~{store.tempo_medio_preparo_min || 25} min
                    {store.aceita_entrega
                      ? ` · Frete ${store.taxa_entrega > 0 ? formatBrl(store.taxa_entrega) : "Grátis"}`
                      : " · Somente Retirada"}
                  </span>
                </p>
              )}
            </div>
            {cartSummary.subtotal > 0 && (
              <div className="text-right shrink-0">
                <span className="block text-[9px] uppercase tracking-wider font-bold text-zinc-400">
                  Parcial
                </span>
                <span
                  data-testid="adega-header-subtotal"
                  className="font-mono text-sm font-black text-emerald-400"
                >
                  {formatBrl(cartSummary.subtotal)}
                </span>
              </div>
            )}
          </div>

          {/* Barra Fixa de Filtros (Padrão Pizzas: Chips multi-select ON/OFF + Combos/Promoções + Busca & OrderBy na base) */}
          {!loading && items.length > 0 && (
            <div data-testid="adega-fixed-filters" className="space-y-2 pt-0.5">
              {/* Linha 1: Chips multi-select ON/OFF de Seção (SEM "Todos", .no-scrollbar) */}
              {availableSections.length > 0 && (
                <div
                  data-testid="adega-section-chips-row"
                  className="flex items-center gap-1.5 overflow-x-auto no-scrollbar scrollbar-none pb-0.5"
                >
                  {availableSections.map((sec) => {
                    const active = activeSecoes.includes(sec.key);
                    return (
                      <button
                        key={sec.key}
                        type="button"
                        aria-pressed={active}
                        data-testid={`adega-chip-${sec.key}`}
                        onClick={() => handleToggleSectionChip(sec.key, sec.shortLabel)}
                        className={`min-h-[36px] py-1.5 px-3 whitespace-nowrap shrink-0 rounded-full text-xs border cursor-pointer transition inline-flex items-center gap-1.5 font-sans ${
                          active
                            ? "bg-emerald-400 text-zinc-950 font-extrabold border-emerald-300 shadow-[0_0_12px_rgba(52,211,153,0.3)]"
                            : "bg-zinc-900 text-zinc-200 border-zinc-700/80 hover:border-zinc-500 font-semibold"
                        }`}
                      >
                        {active && <Check size={12} className="stroke-[3]" />}
                        <span>{sec.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Linha 2: 2 Chips Liga/Desliga combináveis (Promoções & Combos) */}
              <div data-testid="adega-promo-combo-grid" className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={onlyPromos}
                  data-testid="adega-filter-promos-btn"
                  onClick={handleTogglePromos}
                  className={`min-h-[38px] py-1.5 px-3 rounded-xl text-xs border transition cursor-pointer flex items-center justify-between gap-1.5 font-sans ${
                    onlyPromos
                      ? "bg-emerald-400 text-zinc-950 font-extrabold shadow-[0_0_14px_rgba(52,211,153,0.3)] border-emerald-300"
                      : "bg-zinc-900 text-amber-200 border-amber-500/35 hover:bg-amber-500/15 font-bold"
                  }`}
                >
                  <span className="truncate">🔥 Promoções</span>
                  <span
                    className={`text-[11px] font-mono font-extrabold px-1.5 py-0.5 rounded-md shrink-0 ${
                      onlyPromos
                        ? "bg-zinc-950/15 text-zinc-950"
                        : "bg-amber-500/20 text-amber-200"
                    }`}
                  >
                    {promoCount}
                  </span>
                </button>

                <button
                  type="button"
                  aria-pressed={onlyCombos}
                  data-testid="adega-filter-combos-btn"
                  onClick={handleToggleCombos}
                  className={`min-h-[38px] py-1.5 px-3 rounded-xl text-xs border transition cursor-pointer flex items-center justify-between gap-1.5 font-sans ${
                    onlyCombos
                      ? "bg-emerald-400 text-zinc-950 font-extrabold shadow-[0_0_14px_rgba(52,211,153,0.3)] border-emerald-300"
                      : "bg-zinc-900 text-sky-200 border-sky-400/35 hover:bg-sky-500/15 font-bold"
                  }`}
                >
                  <span className="truncate">🧊 Combos</span>
                  <span
                    className={`text-[11px] font-mono font-extrabold px-1.5 py-0.5 rounded-md shrink-0 ${
                      onlyCombos
                        ? "bg-zinc-950/15 text-zinc-950"
                        : "bg-sky-500/20 text-sky-200"
                    }`}
                  >
                    {comboCount}
                  </span>
                </button>
              </div>

              {/* Linha 3 (base do bloco de filtros): Busca + OrderBy rápido A-Z / Z-A + Popover Ordenar */}
              <div className="flex items-center gap-1.5">
                <div
                  data-testid="adega-search-wrapper"
                  className={`relative flex-1 min-w-0 flex items-center rounded-xl border transition-all duration-150 bg-[#121215] focus-within:border-amber-400 focus-within:ring-2 focus-within:ring-amber-400/40 focus-within:bg-zinc-900/95 focus-within:shadow-[0_0_18px_rgba(251,191,36,0.22)] ${
                    searchTerm.trim().length > 0
                      ? "border-amber-400/80 bg-zinc-900/95 shadow-[0_0_14px_rgba(251,191,36,0.18)]"
                      : "border-zinc-700"
                  }`}
                >
                  <Search
                    size={15}
                    className={`ml-2.5 shrink-0 pointer-events-none ${
                      searchTerm.trim().length > 0 ? "text-amber-300" : "text-zinc-400"
                    }`}
                  />
                  <input
                    type="text"
                    data-testid="adega-search-input"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Buscar bebida, marca ou combo..."
                    className="w-full h-10 pl-2 pr-2 bg-transparent border-0 text-xs text-white placeholder-zinc-400 outline-none"
                  />
                  {searchTerm.trim().length > 0 && (
                    <button
                      type="button"
                      data-testid="adega-search-clear-btn"
                      aria-label="Limpar busca"
                      onClick={() => setSearchTerm("")}
                      className="mr-1.5 px-2 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 text-amber-300 text-[11px] font-bold border-0 cursor-pointer inline-flex items-center gap-1 shrink-0"
                    >
                      <span>Limpar</span>
                      <X size={12} />
                    </button>
                  )}
                </div>

                {/* Controle direto A-Z / Z-A */}
                <button
                  type="button"
                  data-testid="adega-quick-sort-az-za-btn"
                  aria-label={sortMode === "alfabetica_desc" ? "Ordenar A-Z" : "Ordenar Z-A"}
                  onClick={() =>
                    setSortMode((prev) =>
                      prev === "alfabetica" ? "alfabetica_desc" : "alfabetica",
                    )
                  }
                  className={`h-10 px-2.5 rounded-xl border text-[11px] font-mono font-extrabold cursor-pointer transition shrink-0 ${
                    sortMode === "alfabetica" || sortMode === "alfabetica_desc"
                      ? "bg-[#121215] text-emerald-300 border-emerald-400/45 hover:border-emerald-300"
                      : "bg-[#121215] text-zinc-300 border-zinc-700 hover:border-zinc-500"
                  }`}
                >
                  {sortMode === "alfabetica_desc" ? "Z–A" : "A–Z"}
                </button>

                <div ref={filterMenuRef} className="relative shrink-0">
                  <button
                    type="button"
                    data-testid="adega-filter-menu-btn"
                    aria-expanded={filterMenuOpen}
                    aria-haspopup="menu"
                    onClick={() => setFilterMenuOpen((prev) => !prev)}
                    className={`h-10 px-3 rounded-xl border text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition font-sans ${
                      hasCustomSort || filterMenuOpen
                        ? "bg-amber-400 text-zinc-950 border-amber-300 shadow-[0_0_12px_rgba(251,191,36,0.3)]"
                        : "bg-[#121215] text-zinc-100 border-zinc-700 hover:border-zinc-500"
                    }`}
                  >
                    <SlidersHorizontal size={14} />
                    <span>Ordenar</span>
                    {hasCustomSort && (
                      <span
                        data-testid="adega-filter-active-dot"
                        className="w-1.5 h-1.5 rounded-full bg-zinc-950"
                      />
                    )}
                  </button>

                  {filterMenuOpen && (
                    <div
                      role="menu"
                      data-testid="adega-filter-popover"
                      className="absolute right-0 mt-1.5 w-48 rounded-2xl bg-[#121215] border border-zinc-700 shadow-2xl p-1.5 z-50 space-y-1"
                    >
                      <p className="text-[10px] uppercase tracking-wider font-extrabold text-zinc-400 px-2.5 pt-1 pb-0.5 m-0">
                        Ordenar cardápio
                      </p>
                      {SORT_OPTIONS.map((opt) => {
                        const selected = sortMode === opt.key;
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            role="menuitemradio"
                            aria-checked={selected}
                            data-testid={`adega-sort-${opt.key}`}
                            onClick={() => {
                              setSortMode(opt.key);
                              setFilterMenuOpen(false);
                            }}
                            className={`w-full px-2.5 py-2 rounded-xl text-left text-xs font-bold flex items-center justify-between gap-2 border-0 cursor-pointer transition ${
                              selected
                                ? "bg-amber-400 text-zinc-950 font-extrabold"
                                : "bg-transparent text-zinc-200 hover:bg-zinc-800"
                            }`}
                          >
                            <span>{opt.label}</span>
                            {selected && <Check size={13} className="stroke-[3]" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ===================================================================== */}
      {/* BLOCO 2 (flex-1 min-h-0 overflow-y-auto): LISTA ROLÁVEL DE PRODUTOS   */}
      {/* ===================================================================== */}
      <div
        data-testid="adega-catalog-scroll-area"
        className="flex-1 min-h-0 overflow-y-auto"
      >
        <div className="max-w-xl mx-auto px-4 pt-4 pb-6 space-y-3">
          {toastMsg && (
            <div
              data-testid="adega-catalog-toast"
              className="rounded-xl bg-emerald-500/15 border border-emerald-400/50 px-3.5 py-2.5 text-xs font-extrabold text-emerald-300 flex items-center gap-2"
            >
              <Check size={15} className="stroke-[3]" />
              <span>{toastMsg}</span>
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
            <div
              data-testid="adega-search-empty-state"
              className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 text-center space-y-3"
            >
              <p className="text-xs text-zinc-300 m-0">
                Nenhum item encontrado para os filtros aplicados.
              </p>
              <button
                type="button"
                data-testid="adega-clear-search-empty-btn"
                onClick={() => {
                  setSearchTerm("");
                  setActiveSecoes([]);
                  setOnlyPromos(false);
                  setOnlyCombos(false);
                }}
                className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-extrabold text-xs border-0 cursor-pointer"
              >
                Limpar busca e ver todos os itens
              </button>
            </div>
          ) : (
            <div data-testid="adega-catalog-list" className="space-y-3">
              {visibleItems.map((item) => {
                const activeTemp = getActiveTempForItem(item);
                const activeKey = getAdegaCartItemKey(item.item_id, activeTemp);
                const activeQty = quantitiesByKey[activeKey] || 0;
                const geladaQty = item.supportsTemperature
                  ? quantitiesByKey[getAdegaCartItemKey(item.item_id, "gelada")] || 0
                  : 0;
                const naturalQty = item.supportsTemperature
                  ? quantitiesByKey[getAdegaCartItemKey(item.item_id, "natural")] || 0
                  : 0;

                return (
                  <div
                    key={item.item_id}
                    data-testid={`adega-vitrine-item-${item.item_id}`}
                    className={`rounded-2xl bg-[#121215] border p-4 space-y-3 transition ${
                      activeQty > 0 || geladaQty > 0 || naturalQty > 0
                        ? "border-emerald-400/50"
                        : "border-zinc-800"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                            {ADEGA_SECAO_LABELS[item.secao]}
                          </span>
                          {item.proibido_menores && (
                            <span
                              data-testid={`adega-badge-18-${item.item_id}`}
                              className="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/35 text-[10px] font-extrabold text-rose-300"
                            >
                              +18
                            </span>
                          )}
                          {item.em_promocao && (
                            <span
                              data-testid={`adega-badge-promo-${item.item_id}`}
                              className="px-1.5 py-0.5 rounded bg-amber-400/15 border border-amber-400/40 text-[10px] font-extrabold text-amber-300 inline-flex items-center gap-0.5"
                            >
                              <Flame size={10} /> Promoção
                            </span>
                          )}
                          {item.is_combo && (
                            <span
                              data-testid={`adega-badge-combo-${item.item_id}`}
                              className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-400/40 text-[10px] font-extrabold text-sky-300"
                            >
                              🧊 Combo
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

                        {item.is_combo && item.combo_itens.length > 0 && (() => {
                          const comboSummary = computeAdegaComboSummary(
                            item.combo_itens,
                            item.preco_efetivo,
                          );
                          return (
                            <div
                              data-testid={`adega-combo-breakdown-${item.item_id}`}
                              className="mt-1.5 rounded-xl bg-sky-500/8 border border-sky-400/25 px-2.5 py-2 space-y-1"
                            >
                              <p className="text-[11px] text-sky-100 m-0 leading-snug">
                                <span className="font-extrabold text-sky-300">Contém: </span>
                                {comboSummary.summaryText}
                              </p>
                              {comboSummary.savingsAmount > 0 && (
                                <p className="text-[10px] font-mono font-extrabold text-[#00E676] m-0">
                                  Economize {formatBrl(comboSummary.savingsAmount)} ·{" "}
                                  {comboSummary.savingsPercent}% OFF (avulsos:{" "}
                                  {formatBrl(comboSummary.itemsSum)})
                                </p>
                              )}
                            </div>
                          );
                        })()}

                        <div className="flex items-baseline gap-2 pt-1 flex-wrap">
                          {item.em_promocao && item.preco_promocional !== null && (
                            <span
                              data-testid={`adega-vitrine-old-price-${item.item_id}`}
                              className="text-xs font-mono text-zinc-500 line-through"
                            >
                              de {formatBrl(item.preco_venda)}
                            </span>
                          )}
                          <p
                            data-testid={`adega-vitrine-price-${item.item_id}`}
                            className={`text-base font-mono font-extrabold m-0 ${
                              item.em_promocao ? "text-amber-300" : "text-[#00E676]"
                            }`}
                          >
                            {item.em_promocao && item.preco_promocional !== null ? "por " : ""}
                            {formatBrl(item.preco_efetivo)}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-1.5 shrink-0">
                        {activeQty > 0 ? (
                          <div className="flex items-center gap-2 rounded-xl bg-[#09090B] border border-[#00E676]/45 p-1">
                            <button
                              type="button"
                              aria-label={`Remover ${item.nome}`}
                              data-testid={`adega-dec-${item.item_id}`}
                              onClick={() => changeQty(item, -1)}
                              className="w-8 h-8 rounded-lg bg-zinc-800 text-white border-0 flex items-center justify-center cursor-pointer"
                            >
                              <Minus size={14} />
                            </button>
                            <span
                              data-testid={`adega-qty-${item.item_id}`}
                              className="w-6 text-center font-mono text-sm font-bold text-white"
                            >
                              {activeQty}
                            </span>
                            <button
                              type="button"
                              aria-label={`Adicionar ${item.nome}`}
                              data-testid={`adega-inc-${item.item_id}`}
                              onClick={() => changeQty(item, 1)}
                              className="w-8 h-8 rounded-lg bg-[#00E676] text-[#09090B] border-0 flex items-center justify-center cursor-pointer"
                            >
                              <Plus size={14} />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            data-testid={`adega-add-${item.item_id}`}
                            onClick={() => changeQty(item, 1)}
                            className="px-3.5 py-2 rounded-xl bg-[#00E676] hover:bg-emerald-400 text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer transition"
                          >
                            <Plus size={14} />
                            <span>Adicionar</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Seletor de Temperatura (Gelada / Natural) para bebidas */}
                    {item.supportsTemperature && (
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-800/80">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            aria-pressed={activeTemp === "gelada"}
                            data-testid={`adega-temp-gelada-${item.item_id}`}
                            onClick={() =>
                              setSelectedTempByItem((prev) => ({
                                ...prev,
                                [item.item_id]: "gelada",
                              }))
                            }
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border inline-flex items-center gap-1 cursor-pointer transition ${
                              activeTemp === "gelada"
                                ? "bg-sky-400 text-zinc-950 border-sky-300"
                                : "bg-[#09090B] text-zinc-300 border-zinc-700 hover:border-zinc-500"
                            }`}
                          >
                            <Snowflake size={12} />
                            <span>❄️ Gelada</span>
                            {geladaQty > 0 && (
                              <span className="font-mono text-[10px]">({geladaQty})</span>
                            )}
                          </button>

                          <button
                            type="button"
                            aria-pressed={activeTemp === "natural"}
                            data-testid={`adega-temp-natural-${item.item_id}`}
                            onClick={() =>
                              setSelectedTempByItem((prev) => ({
                                ...prev,
                                [item.item_id]: "natural",
                              }))
                            }
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border inline-flex items-center gap-1 cursor-pointer transition ${
                              activeTemp === "natural"
                                ? "bg-amber-400 text-zinc-950 border-amber-300"
                                : "bg-[#09090B] text-zinc-300 border-zinc-700 hover:border-zinc-500"
                            }`}
                          >
                            <Thermometer size={12} />
                            <span>🌡️ Natural</span>
                            {naturalQty > 0 && (
                              <span className="font-mono text-[10px]">({naturalQty})</span>
                            )}
                          </button>
                        </div>

                        {geladaQty > 0 && naturalQty > 0 && (
                          <span
                            data-testid={`adega-both-temps-badge-${item.item_id}`}
                            className="text-[10px] font-mono text-emerald-300"
                          >
                            {geladaQty}x Gelada · {naturalQty}x Natural
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* ===================================================================== */}
      {/* BLOCO 3 (shrink-0): DOCK DE AÇÃO DEDICADO EM OURO/ÂMBAR (ZERO OVERLAP) */}
      {/* ===================================================================== */}
      {cartSummary.count > 0 && (
        <div
          data-testid="adega-floating-cart-bar"
          className="shrink-0 z-[1600] bg-zinc-950 border-t-2 border-amber-500/45 shadow-[0_-8px_24px_rgba(0,0,0,0.65)] px-4 py-3"
        >
          <div className="max-w-xl mx-auto">
            <button
              type="button"
              data-testid="adega-goto-cart-btn"
              onClick={() => navigate("/app/adegas/carrinho")}
              className="w-full min-h-[48px] py-3 px-4 rounded-2xl bg-amber-400 hover:bg-amber-300 text-zinc-950 border-0 shadow-[0_0_20px_rgba(251,191,36,0.28)] flex items-center justify-between gap-2 cursor-pointer transition"
            >
              <span className="inline-flex items-center gap-2 font-display font-extrabold text-sm">
                <ShoppingBag size={18} />
                <span>Ver carrinho ({cartSummary.count})</span>
              </span>
              <span className="inline-flex items-center gap-1.5 font-mono font-black text-sm">
                <span>{formatBrl(cartSummary.subtotal)}</span>
                <ArrowRight size={16} />
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
