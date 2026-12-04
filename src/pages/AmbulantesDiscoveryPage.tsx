import { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, List, Map as MapIcon, MapPin, Search, X, ShoppingBag } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { reverseGeocode } from "@/lib/geoService";
import { UBATUBA_CENTER } from "@/lib/googleMapsConfig";
import { matchesMacroCategory, normalizeAmbulanteSlug } from "@/lib/ambulantesCatalog";
import AmbulantesLiveMapView, {
  type AmbulanteMapPin,
} from "@/components/ambulantes/AmbulantesLiveMapView";
import { haversineDistanceKm } from "@/components/ambulantes/AmbulanteTrustBadges";

interface DiscoveryVendor extends AmbulanteMapPin {
  prestadorId: string;
  categorias: string[];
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
        const [{ data: cats, error }, { data: onlineSessions }, { data: approvedProfiles }] =
          await Promise.all([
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

        if (error) throw error;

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
            .select("id_ambulante, quantidade, disponivel, produtos_padrao(categoria)")
            .in("id_ambulante", onlineApprovedIds)
            .eq("disponivel", true)
            .gt("quantidade", 0);

          (stockRows || []).forEach((row: any) => {
            if (!row?.id_ambulante) return;
            const cur = stockByVendor.get(row.id_ambulante) || { count: 0, cats: new Set<string>() };
            cur.count += 1;
            if (row?.produtos_padrao?.categoria) {
              cur.cats.add(String(row.produtos_padrao.categoria));
            }
            stockByVendor.set(row.id_ambulante, cur);
          });
        }

        const catList = (cats || [])
          .filter((c: any) => !c.status || String(c.status).toLowerCase() === "ativo")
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
      ) : filtered.length === 0 ? (
        <div className="mt-16 flex flex-col items-center text-center">
          <ShoppingBag size={40} color="rgba(255,255,255,0.28)" />
          <p className="font-display text-[17px] font-bold text-white mt-3">
            Nenhum ambulante encontrado
          </p>
          <p className="font-sans text-[13px] mt-1" style={{ color: "rgba(255,255,255,0.55)" }}>
            Tente buscar outro termo ou categoria
          </p>
        </div>
      ) : (
        <div className="mt-5 grid grid-cols-2 gap-3">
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
                    {cat.count} {cat.count === 1 ? "online" : "online"}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default AmbulantesDiscoveryPage;
