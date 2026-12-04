import { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, List, Map as MapIcon, MapPin, Search, X, ShoppingBag } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { reverseGeocode } from "@/lib/geoService";
import { UBATUBA_CENTER } from "@/lib/googleMapsConfig";
import {
  isAmbulanteCategoryHidden,
  isAmbulanteProductHidden,
  matchesMacroCategory,
  normalizeAmbulanteSlug,
} from "@/lib/ambulantesCatalog";
import AmbulantesLiveMapView, {
  type AmbulanteMapPin,
} from "@/components/ambulantes/AmbulantesLiveMapView";
import { haversineDistanceKm } from "@/components/ambulantes/AmbulanteTrustBadges";

interface DiscoveryVendor extends AmbulanteMapPin {
  prestadorId: string;
  categorias: string[];
}

interface DiscoveryProductItem {
  id: string;
  nome: string;
  categoria: string;
  categoriaSlug: string;
  emoji: string;
  imagemUrl: string | null;
  precoMin: number;
  onlineVendorsCount: number;
  firstSessionId: string | null;
}

const AmbulantesDiscoveryPage = () => {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [locationLabel, setLocationLabel] = useState("Localizando em Ubatuba...");
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number }>(UBATUBA_CENTER);
  const [viewMode, setViewMode] = useState<"lista" | "mapa">("lista");
  const [selectedPraia, setSelectedPraia] = useState<string>("todas");
  const [rawCategorias, setRawCategorias] = useState<
    Array<{ id: string; nome: string; slug: string; emoji: string }>
  >([]);
  const [rawCatalogProducts, setRawCatalogProducts] = useState<
    Array<{ id: string; nome_produto: string; categoria: string; preco_sugerido: number; imagem_url: string | null }>
  >([]);
  const [rawStockRows, setRawStockRows] = useState<
    Array<{ id_ambulante: string; id_produto_padrao: string; preco_venda: number; quantidade: number; categoria: string; nome_produto: string; imagem_url: string | null }>
  >([]);
  const [onlineVendors, setOnlineVendors] = useState<DiscoveryVendor[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const resolveUserLocation = async (lat: number, lng: number) => {
      if (active) setUserCoords({ lat, lng });
      try {
        const label = await reverseGeocode(lat, lng);
        if (active) {
          setLocationLabel(label || "Ubatuba, SP");
        }
      } catch {
        if (active) setLocationLabel("Ubatuba, SP");
      }
    };

    if (typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          resolveUserLocation(pos.coords.latitude, pos.coords.longitude);
        },
        () => {
          resolveUserLocation(UBATUBA_CENTER.lat, UBATUBA_CENTER.lng);
        },
        { enableHighAccuracy: false, timeout: 5000, maximumAge: 60000 },
      );
    } else {
      resolveUserLocation(UBATUBA_CENTER.lat, UBATUBA_CENTER.lng);
    }

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const fetchCategorias = async () => {
      setLoading(true);
      try {
        const [
          { data: cats, error },
          { data: onlineSessions },
          { data: approvedProfiles },
          { data: standardProducts },
        ] = await Promise.all([
          supabase.from("ambulante_cardapios_padrao").select("id, name, emoji, status").order("name"),
          supabase
            .from("ambulante_sessions")
            .select("id, prestador_id, modalidade, lat, lng, delivery_fee, praia_referencia, ponto_referencia")
            .eq("is_online", true),
          supabase
            .from("prestador_ambulante")
            .select("user_id, nome_comercial, delivery_fee, praia_referencia, ponto_referencia")
            .eq("kyc_status", "approved"),
          supabase
            .from("produtos_padrao")
            .select("id, nome_produto, categoria, preco_sugerido, imagem_url, ativo")
            .eq("ativo", true)
            .order("nome_produto"),
        ]);

        if (error) throw error;

        const visibleStandardProducts = (standardProducts || []).filter(
          (p: any) => !isAmbulanteProductHidden(p),
        );
        setRawCatalogProducts(visibleStandardProducts);

        const profileMap = new Map<string, any>();
        (approvedProfiles || []).forEach((p: any) => profileMap.set(p.user_id, p));

        const eligibleSessions = (onlineSessions || []).filter((s: any) =>
          profileMap.has(s.prestador_id || s.id),
        );
        const onlineApprovedIds = Array.from(
          new Set(eligibleSessions.map((s: any) => s.prestador_id || s.id)),
        );

        const stockByVendor = new Map<string, { count: number; cats: Set<string> }>();
        const flatStockRows: Array<{
          id_ambulante: string;
          id_produto_padrao: string;
          preco_venda: number;
          quantidade: number;
          categoria: string;
          nome_produto: string;
          imagem_url: string | null;
        }> = [];

        if (onlineApprovedIds.length > 0) {
          const { data: stockRows } = await supabase
            .from("estoque_ambulante")
            .select("id_ambulante, id_produto_padrao, preco_venda, quantidade, disponivel, produtos_padrao(id, nome_produto, imagem_url, categoria)")
            .in("id_ambulante", onlineApprovedIds)
            .eq("disponivel", true)
            .gt("quantidade", 0);

          (stockRows || []).forEach((row: any) => {
            if (!row?.id_ambulante) return;
            if (isAmbulanteProductHidden(row?.produtos_padrao)) return;
            const cur = stockByVendor.get(row.id_ambulante) || { count: 0, cats: new Set<string>() };
            cur.count += 1;
            const prodCat = String(row?.produtos_padrao?.categoria || "");
            if (prodCat) {
              cur.cats.add(prodCat);
            }
            stockByVendor.set(row.id_ambulante, cur);
            flatStockRows.push({
              id_ambulante: row.id_ambulante,
              id_produto_padrao: String(row.id_produto_padrao || row?.produtos_padrao?.id || ""),
              preco_venda: Number(row.preco_venda || 0),
              quantidade: Number(row.quantidade || 0),
              categoria: prodCat,
              nome_produto: String(row?.produtos_padrao?.nome_produto || "Produto"),
              imagem_url: row?.produtos_padrao?.imagem_url || null,
            });
          });
        }
        setRawStockRows(flatStockRows);

        const catList = (cats || [])
          .filter(
            (c: any) =>
              (!c.status || String(c.status).toLowerCase() === "ativo") &&
              !isAmbulanteCategoryHidden(c.name) &&
              !isAmbulanteCategoryHidden(c.id),
          )
          .map((c: any) => {
            const nome = String(c.name || "Categoria");
            const slug = normalizeAmbulanteSlug(nome) || String(c.id);
            return {
              id: String(c.id),
              nome,
              slug,
              emoji: c.emoji || "🛍️",
            };
          });
        setRawCategorias(catList);

        const vendors: DiscoveryVendor[] = [];
        for (const sess of eligibleSessions as any[]) {
          const uid = sess.prestador_id || sess.id;
          const stockInfo = stockByVendor.get(uid);
          if (!stockInfo || stockInfo.count === 0) continue;
          const prof = profileMap.get(uid);
          const lat = sess.lat !== null && sess.lat !== undefined ? Number(sess.lat) : null;
          const lng = sess.lng !== null && sess.lng !== undefined ? Number(sess.lng) : null;
          const firstCatName = Array.from(stockInfo.cats)[0] || "";
          const matchedMacro = catList.find((c) => matchesMacroCategory(firstCatName, c.nome, c.slug));
          vendors.push({
            sessionId: sess.id,
            prestadorId: uid,
            nome: prof?.nome_comercial || "Ambulante UBT",
            emoji: matchedMacro?.emoji || "🛍️",
            lat,
            lng,
            praiaReferencia: sess.praia_referencia || prof?.praia_referencia || null,
            pontoReferencia: sess.ponto_referencia || prof?.ponto_referencia || null,
            deliveryFee: Math.max(0, Number(sess.delivery_fee ?? prof?.delivery_fee ?? 0) || 0),
            distanceKm: haversineDistanceKm(userCoords.lat, userCoords.lng, lat, lng),
            itensDisponiveis: stockInfo.count,
            categorias: Array.from(stockInfo.cats),
          });
        }
        setOnlineVendors(vendors);
      } catch (err) {
        console.error("Erro ao carregar categorias de ambulantes:", err);
      } finally {
        setLoading(false);
      }
    };

    fetchCategorias();
  }, [userCoords.lat, userCoords.lng]);

  const availablePraias = useMemo(() => {
    const set = new Set<string>();
    onlineVendors.forEach((v) => {
      if (v.praiaReferencia && v.praiaReferencia.trim()) {
        set.add(v.praiaReferencia.trim());
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [onlineVendors]);

  const filteredVendors = useMemo(() => {
    const q = query.trim().toLowerCase();
    return onlineVendors.filter((v) => {
      const matchesPraia =
        selectedPraia === "todas" ||
        (v.praiaReferencia || "").trim().toLowerCase() === selectedPraia.toLowerCase();
      if (!matchesPraia) return false;
      if (!q) return true;
      return (
        v.nome.toLowerCase().includes(q) ||
        (v.praiaReferencia || "").toLowerCase().includes(q) ||
        v.categorias.some((c) => c.toLowerCase().includes(q))
      );
    });
  }, [onlineVendors, selectedPraia, query]);

  const categorias = useMemo(() => {
    return rawCategorias.map((cat) => {
      const count = filteredVendors.filter((v) =>
        v.categorias.some((pc) => matchesMacroCategory(pc, cat.nome, cat.slug)),
      ).length;
      return { ...cat, count };
    });
  }, [rawCategorias, filteredVendors]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return categorias;
    return categorias.filter(
      (c) =>
        c.nome.toLowerCase().includes(q) ||
        c.slug.toLowerCase().includes(q),
    );
  }, [query, categorias]);

  // Lista real de produtos disponíveis (priorizando os que têm ambulantes online agora)
  const availableProducts = useMemo<DiscoveryProductItem[]>(() => {
    const filteredVendorMap = new Map<string, DiscoveryVendor>();
    filteredVendors.forEach((v) => filteredVendorMap.set(v.prestadorId, v));

    const byProdId = new Map<string, DiscoveryProductItem>();

    // 1. Produtos em estoque ativo de ambulantes online na praia selecionada
    rawStockRows.forEach((row) => {
      const vendor = filteredVendorMap.get(row.id_ambulante);
      if (!vendor) return;
      const matchedCat = rawCategorias.find((c) =>
        matchesMacroCategory(row.categoria, c.nome, c.slug),
      );
      const existing = byProdId.get(row.id_produto_padrao);
      if (existing) {
        existing.onlineVendorsCount += 1;
        if (row.preco_venda > 0 && row.preco_venda < existing.precoMin) {
          existing.precoMin = row.preco_venda;
        }
      } else {
        byProdId.set(row.id_produto_padrao, {
          id: row.id_produto_padrao,
          nome: row.nome_produto,
          categoria: matchedCat?.nome || row.categoria || "Produtos",
          categoriaSlug: matchedCat?.slug || normalizeAmbulanteSlug(row.categoria || "produtos"),
          emoji: matchedCat?.emoji || "🛍️",
          imagemUrl: row.imagem_url,
          precoMin: row.preco_venda,
          onlineVendorsCount: 1,
          firstSessionId: vendor.sessionId,
        });
      }
    });

    // 2. Complementa com produtos padrão ativos (não ocultos) do banco
    rawCatalogProducts.forEach((p) => {
      if (byProdId.has(p.id)) return;
      const matchedCat = rawCategorias.find((c) =>
        matchesMacroCategory(p.categoria, c.nome, c.slug),
      );
      byProdId.set(p.id, {
        id: p.id,
        nome: p.nome_produto,
        categoria: matchedCat?.nome || p.categoria || "Produtos",
        categoriaSlug: matchedCat?.slug || normalizeAmbulanteSlug(p.categoria || "produtos"),
        emoji: matchedCat?.emoji || "🛍️",
        imagemUrl: p.imagem_url,
        precoMin: Number(p.preco_sugerido || 0),
        onlineVendorsCount: 0,
        firstSessionId: null,
      });
    });

    const q = query.trim().toLowerCase();
    return Array.from(byProdId.values())
      .filter((item) => {
        if (!q) return true;
        return (
          item.nome.toLowerCase().includes(q) ||
          item.categoria.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (b.onlineVendorsCount !== a.onlineVendorsCount) {
          return b.onlineVendorsCount - a.onlineVendorsCount;
        }
        return a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" });
      });
  }, [rawStockRows, rawCatalogProducts, rawCategorias, filteredVendors, query]);

  return (
    <div
      className="min-h-[100svh] overflow-y-auto p-6 pb-28"
      style={{ background: "#0B1B3E" }}
    >
      {/* Header */}
      <header className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate("/app/home")}
          aria-label="Voltar"
          className="flex items-center justify-center rounded-full border-none cursor-pointer shrink-0"
          style={{ width: 40, height: 40, background: "rgba(255,255,255,0.08)", color: "#fff" }}
        >
          <ArrowLeft size={20} />
        </button>

        <h1 className="font-display text-[20px] font-bold text-white flex-1 text-center">
          Ambulantes
        </h1>

        <div
          className="inline-flex items-center gap-1.5 rounded-full font-sans text-[12px] shrink-0 max-w-[165px]"
          style={{
            background: "rgba(255,255,255,0.06)",
            color: "rgba(255,255,255,0.75)",
            padding: "6px 12px",
          }}
        >
          <MapPin size={13} color="#0DB87E" className="shrink-0" />
          <span className="truncate">{locationLabel}</span>
        </div>
      </header>

      {/* Subtítulo principal da entrada de Ambulantes */}
      <div className="mt-4">
        <p
          data-testid="ambulantes-discovery-subtitle"
          className="font-display text-[17px] font-extrabold text-white m-0"
        >
          O que você deseja?
        </p>
        <p className="font-sans text-[12px] text-white/60 mt-0.5 m-0">
          Escolha um produto ou categoria para ver os ambulantes online próximos a você.
        </p>
      </div>

      {/* Search */}
      <div
        className="mt-5 flex items-center gap-2.5"
        style={{
          background: "rgba(255,255,255,0.06)",
          border: "1px solid rgba(255,255,255,0.10)",
          borderRadius: 12,
          padding: "0 14px",
          height: 48,
        }}
      >
        <Search size={18} color="rgba(255,255,255,0.45)" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar produto ou ambulante..."
          className="flex-1 bg-transparent border-none outline-none font-sans text-[14px] text-white placeholder:text-white/40"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery("")}
            aria-label="Limpar busca"
            className="bg-transparent border-none cursor-pointer p-1"
            style={{ color: "rgba(255,255,255,0.55)" }}
          >
            <X size={16} />
          </button>
        )}
      </div>

      {/* Controls: Lista / Mapa toggle + Filtro por Praia */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5">
        <div
          className="inline-flex rounded-xl p-1 border border-white/10"
          style={{ background: "rgba(255,255,255,0.05)" }}
        >
          <button
            type="button"
            data-testid="ambulantes-view-list"
            onClick={() => setViewMode("lista")}
            className={`px-3 py-1.5 rounded-lg font-sans text-xs font-bold inline-flex items-center gap-1.5 border-0 cursor-pointer transition-colors ${
              viewMode === "lista"
                ? "bg-[#00E676] text-[#09090B]"
                : "bg-transparent text-white/70 hover:text-white"
            }`}
          >
            <List size={14} />
            <span>Lista</span>
          </button>
          <button
            type="button"
            data-testid="ambulantes-view-map"
            onClick={() => setViewMode("mapa")}
            className={`px-3 py-1.5 rounded-lg font-sans text-xs font-bold inline-flex items-center gap-1.5 border-0 cursor-pointer transition-colors ${
              viewMode === "mapa"
                ? "bg-[#00E676] text-[#09090B]"
                : "bg-transparent text-white/70 hover:text-white"
            }`}
          >
            <MapIcon size={14} />
            <span>Mapa</span>
          </button>
        </div>

        <select
          aria-label="Filtrar por praia"
          data-testid="ambulantes-beach-filter"
          value={selectedPraia}
          onChange={(e) => setSelectedPraia(e.target.value)}
          className="h-9 rounded-xl px-3 font-sans text-xs font-semibold text-white outline-none cursor-pointer"
          style={{
            background: "rgba(255,255,255,0.08)",
            border: "1px solid rgba(255,255,255,0.14)",
          }}
        >
          <option value="todas" className="bg-[#0B1B3E] text-white">
            Todas as praias
          </option>
          {availablePraias.map((praia) => (
            <option key={praia} value={praia} className="bg-[#0B1B3E] text-white">
              {praia}
            </option>
          ))}
        </select>
      </div>

      {/* Category grid OR Live Google Maps View */}
      {loading ? (
        <div className="mt-16 text-center text-white/50 font-sans text-[14px]">
          Buscando categorias na região...
        </div>
      ) : viewMode === "mapa" ? (
        <AmbulantesLiveMapView
          center={userCoords}
          vendors={filteredVendors}
          onOpenVendor={(sid) => navigate(`/app/ambulantes/${sid}`)}
        />
      ) : (
        <div className="mt-5 space-y-6">
          {/* Bloco principal: Lista de Produtos Disponíveis */}
          <section data-testid="ambulantes-products-section">
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="font-display text-[14px] font-bold uppercase tracking-wider text-[#00E676] m-0">
                Produtos disponíveis
              </h2>
              <span className="font-sans text-[11px] text-white/55">
                {availableProducts.length}{" "}
                {availableProducts.length === 1 ? "item" : "itens"}
              </span>
            </div>

            {availableProducts.length === 0 ? (
              <div
                data-testid="ambulantes-products-empty"
                className="rounded-2xl border border-white/10 bg-white/[0.04] p-5 text-center"
              >
                <p className="font-sans text-[13px] text-white/65 m-0">
                  Nenhum produto disponível para este filtro no momento.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                {availableProducts.map((prod) => {
                  const hasOnline = prod.onlineVendorsCount > 0;
                  return (
                    <button
                      key={prod.id}
                      type="button"
                      data-testid={`ambulante-discovery-prod-${prod.id}`}
                      onClick={() =>
                        navigate(
                          prod.firstSessionId
                            ? `/app/ambulantes/${prod.firstSessionId}`
                            : `/app/ambulantes/categoria/${prod.categoriaSlug}`,
                        )
                      }
                      className="flex flex-col items-start text-left cursor-pointer transition-transform active:scale-[0.98] overflow-hidden"
                      style={{
                        background: "rgba(255,255,255,0.06)",
                        border: hasOnline
                          ? "1px solid rgba(0,230,118,0.35)"
                          : "1px solid rgba(255,255,255,0.08)",
                        borderRadius: 16,
                        padding: 12,
                      }}
                    >
                      <div className="flex items-center gap-2.5 w-full">
                        {prod.imagemUrl ? (
                          <img
                            src={prod.imagemUrl}
                            alt={prod.nome}
                            className="w-11 h-11 rounded-xl object-cover shrink-0 border border-white/10"
                          />
                        ) : (
                          <span className="w-11 h-11 rounded-xl bg-white/10 flex items-center justify-center text-2xl shrink-0">
                            {prod.emoji}
                          </span>
                        )}
                        <div className="min-w-0 flex-1">
                          <span className="font-display text-[13px] font-bold text-white leading-tight line-clamp-2 block">
                            {prod.nome}
                          </span>
                          <span className="font-sans text-[10px] text-white/50 truncate block mt-0.5">
                            {prod.categoria}
                          </span>
                        </div>
                      </div>

                      <div className="mt-2.5 w-full flex items-center justify-between gap-1.5">
                        {prod.precoMin > 0 ? (
                          <span className="font-display text-[12px] font-extrabold text-[#00E676]">
                            R$ {prod.precoMin.toFixed(2).replace(".", ",")}
                          </span>
                        ) : (
                          <span className="font-sans text-[11px] text-white/45">Ver opções</span>
                        )}
                        <span
                          className="font-sans text-[10px] font-semibold"
                          style={{ color: hasOnline ? "#0DB87E" : "rgba(255,255,255,0.45)" }}
                        >
                          {hasOnline
                            ? `${prod.onlineVendorsCount} online`
                            : "Sem online agora"}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Categorias */}
          <section data-testid="ambulantes-categories-section">
            <h2 className="font-display text-[14px] font-bold uppercase tracking-wider text-white/70 mb-2.5 m-0">
              Explorar por categoria
            </h2>
            {filtered.length === 0 ? (
              <div className="mt-8 flex flex-col items-center text-center">
                <ShoppingBag size={40} color="rgba(255,255,255,0.28)" />
                <p className="font-display text-[17px] font-bold text-white mt-3">
                  Nenhum ambulante encontrado
                </p>
                <p className="font-sans text-[13px] mt-1" style={{ color: "rgba(255,255,255,0.55)" }}>
                  Tente buscar outro termo ou categoria
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                {filtered.map((cat) => {
                  const hasOnline = cat.count > 0;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => navigate(`/app/ambulantes/categoria/${cat.slug}`)}
                      className="flex flex-col items-start text-left cursor-pointer transition-transform active:scale-[0.98]"
                      style={{
                        background: "rgba(255,255,255,0.06)",
                        border: "1px solid rgba(255,255,255,0.08)",
                        borderRadius: 16,
                        padding: 16,
                      }}
                    >
                      <span style={{ fontSize: 32, lineHeight: 1 }}>{cat.emoji}</span>
                      <span className="font-display text-[14px] font-bold text-white mt-2.5 leading-snug">
                        {cat.nome}
                      </span>
                      <div className="mt-1.5 flex items-center gap-1.5">
                        <span
                          className="block rounded-full"
                          style={{
                            width: 6,
                            height: 6,
                            background: hasOnline ? "#0DB87E" : "rgba(255,255,255,0.25)",
                          }}
                        />
                        <span
                          className="font-sans text-[12px]"
                          style={{ color: hasOnline ? "#0DB87E" : "rgba(255,255,255,0.45)" }}
                        >
                          {cat.count} online
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};

export default AmbulantesDiscoveryPage;
