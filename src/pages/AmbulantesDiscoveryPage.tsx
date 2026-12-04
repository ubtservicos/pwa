import { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ChevronRight,
  List,
  Map as MapIcon,
  MapPin,
  Search,
  ShoppingBag,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { reverseGeocode } from "@/lib/geoService";
import { UBATUBA_CENTER } from "@/lib/googleMapsConfig";
import {
  CATEGORIAS_MACRO,
  isAmbulanteCategoryHidden,
  isAmbulanteProductHidden,
  matchesMacroCategory,
  normalizeAmbulanteSlug,
} from "@/lib/ambulantesCatalog";
import {
  getCategoryEmoji,
  splitCategoryTitleAndSubtitle,
} from "@/lib/ambulanteMenuTree";
import AmbulantesLiveMapView, {
  type AmbulanteMapPin,
} from "@/components/ambulantes/AmbulantesLiveMapView";
import { haversineDistanceKm } from "@/components/ambulantes/AmbulanteTrustBadges";

interface DiscoveryVendor extends AmbulanteMapPin {
  prestadorId: string;
  categorias: string[];
}

interface DiscoveryCategoryItem {
  id: string;
  nome: string;
  subtitulo: string | null;
  slug: string;
  emoji: string;
}

const AmbulantesDiscoveryPage = () => {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [locationLabel, setLocationLabel] = useState("Localizando em Ubatuba...");
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number }>(UBATUBA_CENTER);
  const [viewMode, setViewMode] = useState<"lista" | "mapa">("lista");
  const [selectedPraia, setSelectedPraia] = useState<string>("todas");
  const [rawCategorias, setRawCategorias] = useState<DiscoveryCategoryItem[]>([]);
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
        const fetchTreeCats = async () => {
          try {
            const res = await supabase
              .from("ambulante_menu_tree")
              .select("id, prestador_id, categoria_slug, slug, nome, subtitulo, ordem, ativo_padrao")
              .eq("nivel", 1)
              .order("ordem");
            return {
              data: (res?.data || []).filter((r: any) => !r.prestador_id),
              error: res?.error || null,
            };
          } catch {
            return { data: null, error: null };
          }
        };

        const [
          { data: treeCats },
          { data: legacyCats, error: legacyErr },
          { data: onlineSessions },
          { data: approvedProfiles },
        ] = await Promise.all([
          fetchTreeCats(),
          supabase.from("ambulante_cardapios_padrao").select("id, name, emoji, status").order("name"),
          supabase
            .from("ambulante_sessions")
            .select("id, prestador_id, modalidade, lat, lng, delivery_fee, praia_referencia, ponto_referencia")
            .eq("is_online", true),
          supabase
            .from("prestador_ambulante")
            .select("user_id, nome_comercial, delivery_fee, praia_referencia, ponto_referencia")
            .eq("kyc_status", "approved"),
        ]);

        if (legacyErr && (!treeCats || treeCats.length === 0)) throw legacyErr;

        const profileMap = new Map<string, any>();
        (approvedProfiles || []).forEach((p: any) => profileMap.set(p.user_id, p));

        const eligibleSessions = (onlineSessions || []).filter((s: any) =>
          profileMap.has(s.prestador_id || s.id),
        );
        const onlineApprovedIds = Array.from(
          new Set(eligibleSessions.map((s: any) => s.prestador_id || s.id)),
        );

        const stockByVendor = new Map<string, { count: number; cats: Set<string> }>();

        if (onlineApprovedIds.length > 0) {
          const { data: stockRows } = await supabase
            .from("estoque_ambulante")
            .select("id_ambulante, quantidade, disponivel, produtos_padrao(categoria, nome_produto)")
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
          });
        }

        const catMap = new Map<string, DiscoveryCategoryItem>();

        // 1. Prioriza árvore hierárquica canônica (public.ambulante_menu_tree)
        (treeCats || [])
          .filter(
            (c: any) =>
              c.ativo_padrao !== false &&
              !isAmbulanteCategoryHidden(c.nome) &&
              !isAmbulanteCategoryHidden(c.categoria_slug),
          )
          .forEach((c: any) => {
            const { title, subtitle } = splitCategoryTitleAndSubtitle(c.nome, c.subtitulo);
            const slug = normalizeAmbulanteSlug(c.categoria_slug || c.slug || title);
            catMap.set(slug, {
              id: String(c.id),
              nome: title,
              subtitulo: subtitle,
              slug,
              emoji: getCategoryEmoji(slug),
            });
          });

        // 2. Complementa com ambulante_cardapios_padrao (compatibilidade com dados existentes e mocks de teste)
        (legacyCats || [])
          .filter(
            (c: any) =>
              (!c.status || String(c.status).toLowerCase() === "ativo") &&
              !isAmbulanteCategoryHidden(c.name) &&
              !isAmbulanteCategoryHidden(c.id),
          )
          .forEach((c: any) => {
            const { title, subtitle } = splitCategoryTitleAndSubtitle(c.name, null);
            const slug = normalizeAmbulanteSlug(title) || String(c.id);
            if (!catMap.has(slug)) {
              catMap.set(slug, {
                id: String(c.id),
                nome: title,
                subtitulo: subtitle,
                slug,
                emoji: c.emoji || getCategoryEmoji(slug),
              });
            }
          });

        // 3. Fallback estático oficial caso ambas as tabelas retornem vazio
        if (catMap.size === 0) {
          CATEGORIAS_MACRO.filter((c) => !isAmbulanteCategoryHidden(c.nome)).forEach((c) => {
            const { title, subtitle } = splitCategoryTitleAndSubtitle(c.nome, c.desc);
            const slug = normalizeAmbulanteSlug(title);
            catMap.set(slug, {
              id: slug,
              nome: title,
              subtitulo: subtitle,
              slug,
              emoji: c.emoji,
            });
          });
        }

        const catList = Array.from(catMap.values()).sort((a, b) =>
          a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" }),
        );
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
        (c.subtitulo || "").toLowerCase().includes(q) ||
        c.slug.toLowerCase().includes(q),
    );
  }, [query, categorias]);

  return (
    <div
      data-testid="ambulantes-discovery-root"
      className="min-h-dvh overflow-y-auto bg-[#09090B] text-white font-sans p-5 pb-[calc(7rem+env(safe-area-inset-bottom))]"
    >
      {/* Header */}
      <header className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate("/app/home")}
          aria-label="Voltar"
          className="w-10 h-10 flex items-center justify-center rounded-full bg-[#121215] border border-zinc-800 text-white hover:border-zinc-700 cursor-pointer shrink-0 transition-colors"
        >
          <ArrowLeft size={20} />
        </button>

        <h1 className="font-sans text-[19px] font-bold text-white flex-1 text-center tracking-normal">
          Ambulantes
        </h1>

        <div className="inline-flex items-center gap-1.5 rounded-full font-sans text-[12px] shrink-0 max-w-[165px] bg-[#121215] border border-zinc-800 text-zinc-300 px-3 py-1.5">
          <MapPin size={13} className="text-[#00E676] shrink-0" />
          <span className="truncate">{locationLabel}</span>
        </div>
      </header>

      {/* Subtítulo principal da entrada de Ambulantes */}
      <div className="mt-5">
        <p
          data-testid="ambulantes-discovery-subtitle"
          className="font-sans text-[18px] font-bold text-white tracking-normal m-0"
        >
          O que você deseja?
        </p>
        <p className="font-sans text-[12px] text-zinc-400 mt-0.5 m-0">
          Escolha uma categoria para ver os ambulantes online próximos a você.
        </p>
      </div>

      {/* Search */}
      <div className="mt-4 flex items-center gap-2.5 bg-[#121215] border border-zinc-800 focus-within:border-[#00E676] rounded-xl px-3.5 h-12 transition-colors">
        <Search size={18} className="text-zinc-500 shrink-0" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar categoria ou ambulante..."
          className="flex-1 bg-transparent border-none outline-none font-sans text-[14px] text-white placeholder:text-zinc-500"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery("")}
            aria-label="Limpar busca"
            className="bg-transparent border-none cursor-pointer p-1 text-zinc-400 hover:text-white"
          >
            <X size={16} />
          </button>
        )}
      </div>

      {/* Controls: Lista / Mapa toggle + Filtro por Praia */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex rounded-xl p-1 bg-[#121215] border border-zinc-800">
          <button
            type="button"
            data-testid="ambulantes-view-list"
            onClick={() => setViewMode("lista")}
            className={`px-3 py-1.5 rounded-lg font-sans text-xs font-bold inline-flex items-center gap-1.5 border-0 cursor-pointer transition-colors ${
              viewMode === "lista"
                ? "bg-[#00E676] text-[#09090B]"
                : "bg-transparent text-zinc-400 hover:text-white"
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
                : "bg-transparent text-zinc-400 hover:text-white"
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
          className="h-9 rounded-xl px-3 font-sans text-xs font-semibold text-white bg-[#121215] border border-zinc-800 focus:border-[#00E676] outline-none cursor-pointer"
        >
          <option value="todas" className="bg-[#09090B] text-white">
            Todas as praias
          </option>
          {availablePraias.map((praia) => (
            <option key={praia} value={praia} className="bg-[#09090B] text-white">
              {praia}
            </option>
          ))}
        </select>
      </div>

      {/* Categorias em Coluna Única OR Live Google Maps View */}
      {loading ? (
        <div className="mt-16 text-center text-zinc-400 font-sans text-[14px]">
          Buscando categorias na região...
        </div>
      ) : viewMode === "mapa" ? (
        <AmbulantesLiveMapView
          center={userCoords}
          vendors={filteredVendors}
          onOpenVendor={(sid) => navigate(`/app/ambulantes/${sid}`)}
        />
      ) : (
        <section data-testid="ambulantes-categories-section" className="mt-5">
          {filtered.length === 0 ? (
            <div className="mt-10 rounded-2xl bg-[#121215] border border-zinc-800 p-8 flex flex-col items-center text-center">
              <ShoppingBag size={40} className="text-zinc-600" />
              <p className="font-sans text-[16px] font-bold text-white mt-3">
                Nenhuma categoria encontrada
              </p>
              <p className="font-sans text-[13px] text-zinc-400 mt-1">
                Tente buscar outro termo ou limpar o filtro de busca.
              </p>
            </div>
          ) : (
            <div
              data-testid="ambulantes-categories-grid"
              className="grid grid-cols-1 gap-3"
            >
              {filtered.map((cat) => {
                const hasOnline = cat.count > 0;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    data-testid={`ambulante-category-card-${cat.slug}`}
                    onClick={() => navigate(`/app/ambulantes/categoria/${cat.slug}`)}
                    className={`group w-full flex items-center gap-3.5 text-left rounded-2xl p-4 cursor-pointer transition-all active:scale-[0.99] bg-[#121215] border ${
                      hasOnline
                        ? "border-[#00E676]/45 shadow-[0_0_16px_rgba(0,230,118,0.08)] hover:border-[#00E676]"
                        : "border-zinc-800 hover:border-zinc-700"
                    }`}
                  >
                    {/* Esquerda: Caixa de ícone Dark Gamer/Bet */}
                    <span className="w-13 h-13 min-w-[52px] min-h-[52px] rounded-2xl bg-[#18181B] border border-zinc-800 flex items-center justify-center text-[26px] leading-none shrink-0">
                      {cat.emoji}
                    </span>

                    {/* Centro: Título sans-serif limpo + subtítulo + indicador online */}
                    <div className="flex-1 min-w-0">
                      <span
                        data-testid={`ambulante-category-title-${cat.slug}`}
                        className="block font-sans text-[15px] font-bold tracking-normal text-white leading-snug group-hover:text-[#00E676] transition-colors"
                      >
                        {cat.nome}
                      </span>
                      {cat.subtitulo && (
                        <span
                          data-testid={`ambulante-category-subtitle-${cat.slug}`}
                          className="block font-sans text-xs text-zinc-400 mt-0.5 leading-snug line-clamp-1"
                        >
                          {cat.subtitulo}
                        </span>
                      )}
                      <div className="mt-1.5 inline-flex items-center gap-1.5">
                        <span
                          className={`block w-2 h-2 rounded-full ${
                            hasOnline ? "bg-[#00E676]" : "bg-zinc-600"
                          }`}
                        />
                        <span
                          className={`font-sans text-[11px] font-semibold ${
                            hasOnline ? "text-[#00E676]" : "text-zinc-400"
                          }`}
                        >
                          {cat.count} online
                        </span>
                      </div>
                    </div>

                    {/* Direita: Seta ChevronRight */}
                    <span className="w-8 h-8 rounded-full bg-[#18181B] border border-zinc-800 flex items-center justify-center text-zinc-400 group-hover:text-[#09090B] group-hover:bg-[#00E676] group-hover:border-[#00E676] transition-colors shrink-0">
                      <ChevronRight size={17} />
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
};

export default AmbulantesDiscoveryPage;
