import { useEffect, useState, useMemo } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, List, Map as MapIcon, MapPin, ShoppingBag, Star } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { reverseGeocode } from "@/lib/geoService";
import { UBATUBA_CENTER } from "@/lib/googleMapsConfig";
import {
  isAmbulanteCategoryHidden,
  isAmbulanteProductHidden,
  matchesMacroCategory,
  normalizeAmbulanteSlug,
} from "@/lib/ambulantesCatalog";
import { splitCategoryTitleAndSubtitle } from "@/lib/ambulanteMenuTree";
import AmbulantesLiveMapView from "@/components/ambulantes/AmbulantesLiveMapView";
import AmbulanteTrustBadges, {
  formatDistanceLabel,
  haversineDistanceKm,
  isDeliveryModalidade,
} from "@/components/ambulantes/AmbulanteTrustBadges";

interface AmbulanteCardData {
  sessionId: string;
  prestadorId: string;
  nome: string;
  emoji: string;
  rating: number;
  lat: number | null;
  lng: number | null;
  distanceKm: number | null;
  deliveryFee: number;
  modalidades: string[];
  praiaReferencia: string | null;
  pontoReferencia: string | null;
  tipoEstrutura: string | null;
  estruturaPhotoUrl: string | null;
  possuiAlvara: boolean;
  possuiVigilanciaSanitaria: boolean;
  itensDisponiveis: number;
  previewItens: Array<{ nome: string; preco: number }>;
}

const AmbulantesCategoriaAmbulantesPage = () => {
  const navigate = useNavigate();
  const { slug } = useParams<{ slug: string }>();
  const [cat, setCat] = useState<{ id: string; nome: string; emoji: string; slug: string } | null>(null);
  const [ambulantes, setAmbulantes] = useState<AmbulanteCardData[]>([]);
  const [loading, setLoading] = useState(true);
  const [locationLabel, setLocationLabel] = useState("Ubatuba, SP");
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number }>(UBATUBA_CENTER);
  const [modalFilter, setModalFilter] = useState<"todos" | "entrega" | "retirada">("todos");
  const [selectedPraia, setSelectedPraia] = useState<string>("todas");
  const [viewMode, setViewMode] = useState<"lista" | "mapa">("lista");

  useEffect(() => {
    let active = true;
    const resolveCoords = async (lat: number, lng: number) => {
      if (active) setUserCoords({ lat, lng });
      try {
        const label = await reverseGeocode(lat, lng);
        if (active && label) setLocationLabel(label);
      } catch {
        // Keep Ubatuba fallback
      }
    };

    if (typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => resolveCoords(pos.coords.latitude, pos.coords.longitude),
        () => resolveCoords(UBATUBA_CENTER.lat, UBATUBA_CENTER.lng),
        { enableHighAccuracy: false, timeout: 5000, maximumAge: 60000 },
      );
    } else {
      resolveCoords(UBATUBA_CENTER.lat, UBATUBA_CENTER.lng);
    }

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const fetchAmbulantes = async () => {
      if (!slug) return;
      if (isAmbulanteCategoryHidden(slug)) {
        setCat(null);
        setAmbulantes([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const { data: allCats } = await supabase
          .from("ambulante_cardapios_padrao")
          .select("id, name, emoji, status");

        const slugNorm = normalizeAmbulanteSlug(slug);
        const rawCat = (allCats || []).find((c: any) => {
          const { title } = splitCategoryTitleAndSubtitle(String(c.name || ""));
          return (
            c.id === slug ||
            normalizeAmbulanteSlug(title) === slugNorm ||
            normalizeAmbulanteSlug(String(c.name || "")) === slugNorm ||
            normalizeAmbulanteSlug(String(c.id || "")) === slugNorm
          );
        });

        if (!rawCat) {
          setCat(null);
          setAmbulantes([]);
          return;
        }
        const { title: cleanCatTitle } = splitCategoryTitleAndSubtitle(String(rawCat.name || slug));
        const catData = {
          id: String(rawCat.id),
          nome: cleanCatTitle,
          emoji: rawCat.emoji || "🛍️",
          slug: normalizeAmbulanteSlug(cleanCatTitle) || String(rawCat.id),
        };
        setCat(catData);

        const [{ data: sessions }, { data: approvedProfiles }] = await Promise.all([
          supabase
            .from("ambulante_sessions")
            .select(
              "id, prestador_id, is_online, modalidade, lat, lng, delivery_fee, praia_referencia, ponto_referencia",
            )
            .eq("is_online", true),
          supabase
            .from("prestador_ambulante")
            .select(
              "user_id, nome_comercial, delivery_fee, modalidades, praia_referencia, ponto_referencia, tipo_estrutura, estrutura_photo_url, possui_alvara, possui_vigilancia_sanitaria, kyc_status",
            )
            .eq("kyc_status", "approved"),
        ]);

        const profileMap = new Map<string, any>();
        (approvedProfiles || []).forEach((p: any) => profileMap.set(p.user_id, p));

        const eligibleSessions = (sessions || []).filter((s: any) =>
          profileMap.has(s.prestador_id || s.id),
        );
        if (eligibleSessions.length === 0) {
          setAmbulantes([]);
          return;
        }

        const eligibleIds = Array.from(
          new Set(eligibleSessions.map((s: any) => s.prestador_id || s.id)),
        );

        const [{ data: stockRows }, { data: ratingRows }] = await Promise.all([
          supabase
            .from("estoque_ambulante")
            .select(
              "id_ambulante, preco_venda, quantidade, disponivel, produtos_padrao(nome_produto, categoria)",
            )
            .in("id_ambulante", eligibleIds)
            .eq("disponivel", true)
            .gt("quantidade", 0),
          supabase
            .from("ambulante_avaliacoes")
            .select("reviewed_id, rating")
            .in("reviewed_id", eligibleIds),
        ]);

        const ratingMap = new Map<string, { sum: number; count: number }>();
        (ratingRows || []).forEach((r: any) => {
          const cur = ratingMap.get(r.reviewed_id) || { sum: 0, count: 0 };
          cur.sum += Number(r.rating || 0);
          cur.count += 1;
          ratingMap.set(r.reviewed_id, cur);
        });

        const stockByVendor = new Map<string, Array<{ nome: string; preco: number; matchesCat: boolean }>>();
        (stockRows || []).forEach((row: any) => {
          const pid = row.id_ambulante;
          if (!pid) return;
          if (isAmbulanteProductHidden(row?.produtos_padrao)) return;
          const matchesCat = matchesMacroCategory(
            row?.produtos_padrao?.categoria,
            catData.nome,
            catData.slug,
          );
          if (!stockByVendor.has(pid)) stockByVendor.set(pid, []);
          stockByVendor.get(pid)!.push({
            nome: row?.produtos_padrao?.nome_produto || "Produto",
            preco: Number(row.preco_venda || 0),
            matchesCat,
          });
        });

        const list: AmbulanteCardData[] = [];
        for (const sess of eligibleSessions as any[]) {
          const vendorUid = sess.prestador_id || sess.id;
          const prof = profileMap.get(vendorUid);
          const allVendorStock = stockByVendor.get(vendorUid) || [];
          const catStock = allVendorStock.filter((i) => i.matchesCat);
          const effectiveStock = catStock.length > 0 ? catStock : [];

          if (effectiveStock.length === 0) continue;

          const lat = sess.lat !== null && sess.lat !== undefined ? Number(sess.lat) : null;
          const lng = sess.lng !== null && sess.lng !== undefined ? Number(sess.lng) : null;
          const dist = haversineDistanceKm(userCoords.lat, userCoords.lng, lat, lng);
          const rInfo = ratingMap.get(vendorUid);
          const avgRating = rInfo && rInfo.count > 0 ? +(rInfo.sum / rInfo.count).toFixed(1) : 5.0;

          const modalidadesRaw: string[] =
            Array.isArray(prof?.modalidades) && prof.modalidades.length > 0
              ? prof.modalidades
              : sess.modalidade === "delivery"
                ? ["entrega"]
                : sess.modalidade === "local_fixo"
                  ? ["retirada"]
                  : ["entrega", "retirada"];

          const deliveryFee = Math.max(
            0,
            Number(sess.delivery_fee ?? prof?.delivery_fee ?? 0) || 0,
          );

          list.push({
            sessionId: sess.id,
            prestadorId: vendorUid,
            nome: prof?.nome_comercial || "Ambulante UBT",
            emoji: catData.emoji || "🛍️",
            rating: avgRating,
            lat,
            lng,
            distanceKm: dist,
            deliveryFee,
            modalidades: modalidadesRaw,
            praiaReferencia: sess.praia_referencia || prof?.praia_referencia || null,
            pontoReferencia: sess.ponto_referencia || prof?.ponto_referencia || null,
            tipoEstrutura: prof?.tipo_estrutura || null,
            estruturaPhotoUrl: prof?.estrutura_photo_url || null,
            possuiAlvara: Boolean(prof?.possui_alvara),
            possuiVigilanciaSanitaria: Boolean(prof?.possui_vigilancia_sanitaria),
            itensDisponiveis: effectiveStock.length,
            previewItens: effectiveStock.slice(0, 3).map((i) => ({ nome: i.nome, preco: i.preco })),
          });
        }

        list.sort((a, b) => {
          if (a.distanceKm === null && b.distanceKm === null) return 0;
          if (a.distanceKm === null) return 1;
          if (b.distanceKm === null) return -1;
          return a.distanceKm - b.distanceKm;
        });

        setAmbulantes(list);
      } catch (err) {
        console.error("Erro ao buscar ambulantes da categoria:", err);
      } finally {
        setLoading(false);
      }
    };

    fetchAmbulantes();
  }, [slug, userCoords.lat, userCoords.lng]);

  const availablePraias = useMemo(() => {
    const set = new Set<string>();
    ambulantes.forEach((a) => {
      if (a.praiaReferencia && a.praiaReferencia.trim()) {
        set.add(a.praiaReferencia.trim());
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [ambulantes]);

  const filteredAmbulantes = useMemo(() => {
    return ambulantes.filter((amb) => {
      if (selectedPraia !== "todas") {
        if ((amb.praiaReferencia || "").trim().toLowerCase() !== selectedPraia.toLowerCase()) {
          return false;
        }
      }
      if (modalFilter === "todos") return true;
      return modalFilter === "entrega"
        ? amb.modalidades.some((m) => isDeliveryModalidade(m))
        : amb.modalidades.some((m) => !isDeliveryModalidade(m));
    });
  }, [ambulantes, modalFilter, selectedPraia]);

  return (
    <div
      data-testid="ambulantes-categoria-root"
      className="min-h-dvh overflow-y-auto bg-[#09090B] text-white p-5 pb-[calc(7rem+env(safe-area-inset-bottom))]"
    >
      {/* Header */}
      <header className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => navigate("/app/ambulantes")}
          aria-label="Voltar"
          className="w-10 h-10 flex items-center justify-center rounded-full bg-[#121215] border border-zinc-800 text-white hover:border-zinc-700 cursor-pointer shrink-0 transition-colors"
        >
          <ArrowLeft size={20} />
        </button>

        <div className="flex-1 min-w-0">
          <h1 className="font-display text-[18px] font-extrabold text-white truncate">
            {cat ? `${cat.emoji} ${cat.nome}` : "Ambulantes"}
          </h1>
          <p className="font-sans text-[12px] text-zinc-400 flex items-center gap-1 truncate">
            <MapPin size={11} className="text-[#00E676] shrink-0" />
            <span className="truncate">{locationLabel}</span>
          </p>
        </div>
      </header>

      {/* Filter pills */}
      <div className="mt-4 flex flex-wrap gap-2">
        {(
          [
            { key: "todos", label: "Todos" },
            { key: "entrega", label: "Com Entrega" },
            { key: "retirada", label: "Retirada no Ponto" },
          ] as const
        ).map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setModalFilter(f.key)}
            className={`font-sans text-[12px] font-bold rounded-full px-3.5 py-1.5 border cursor-pointer transition-colors ${
              modalFilter === f.key
                ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                : "bg-[#121215] text-zinc-400 border-zinc-800 hover:text-white"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Beach filter + Lista / Mapa toggle */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-xl p-1 bg-[#121215] border border-zinc-800">
          <button
            type="button"
            data-testid="ambulantes-cat-view-list"
            onClick={() => setViewMode("lista")}
            className={`px-3 py-1.5 rounded-lg font-sans text-xs font-bold inline-flex items-center gap-1.5 border-0 cursor-pointer transition-colors ${
              viewMode === "lista"
                ? "bg-[#00E676] text-[#09090B]"
                : "bg-transparent text-zinc-400 hover:text-white"
            }`}
          >
            <List size={13} />
            <span>Lista</span>
          </button>
          <button
            type="button"
            data-testid="ambulantes-cat-view-map"
            onClick={() => setViewMode("mapa")}
            className={`px-3 py-1.5 rounded-lg font-sans text-xs font-bold inline-flex items-center gap-1.5 border-0 cursor-pointer transition-colors ${
              viewMode === "mapa"
                ? "bg-[#00E676] text-[#09090B]"
                : "bg-transparent text-zinc-400 hover:text-white"
            }`}
          >
            <MapIcon size={13} />
            <span>Mapa</span>
          </button>
        </div>

        <select
          aria-label="Filtrar por praia"
          data-testid="ambulantes-cat-beach-filter"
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

      {/* Vendor list OR Map */}
      {loading ? (
        <div className="mt-16 text-center text-zinc-400 font-sans text-[14px]">
          Procurando ambulantes online verificados...
        </div>
      ) : viewMode === "mapa" ? (
        <AmbulantesLiveMapView
          center={userCoords}
          vendors={filteredAmbulantes}
          onOpenVendor={(sid) => navigate(`/app/ambulantes/${sid}`)}
        />
      ) : filteredAmbulantes.length === 0 ? (
        <div className="mt-10 rounded-2xl bg-[#121215] border border-zinc-800 p-8 flex flex-col items-center text-center">
          <ShoppingBag size={44} className="text-zinc-600" />
          <p className="font-display text-[17px] font-bold text-white mt-3">
            Nenhum ambulante online agora
          </p>
          <p className="font-sans text-[13px] text-zinc-400 mt-1.5">
            Apenas ambulantes aprovados, online e com estoque disponível aparecem nesta lista.
          </p>
        </div>
      ) : (
        <div className="mt-5 flex flex-col gap-3">
          {filteredAmbulantes.map((amb) => {
            const distText = formatDistanceLabel(amb.distanceKm);
            return (
              <button
                key={amb.sessionId}
                type="button"
                onClick={() => navigate(`/app/ambulantes/${amb.sessionId}`)}
                className="w-full text-left rounded-2xl p-4 bg-[#121215] border border-zinc-800 hover:border-[#00E676]/50 cursor-pointer transition-all active:scale-[0.99]"
              >
                <div className="flex items-start gap-3">
                  {amb.estruturaPhotoUrl ? (
                    <img
                      src={amb.estruturaPhotoUrl}
                      alt={amb.nome}
                      className="w-12 h-12 rounded-2xl object-cover shrink-0 border border-zinc-700"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-2xl flex items-center justify-center text-[24px] shrink-0 bg-[#00E676]/15 border border-[#00E676]/30">
                      {amb.emoji}
                    </div>
                  )}

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="font-display text-[16px] font-bold text-white truncate">
                        {amb.nome}
                      </h2>
                      <span className="inline-flex items-center gap-1 font-sans text-[12px] font-bold shrink-0 text-amber-400">
                        <Star size={12} fill="#FBBF24" color="#FBBF24" />
                        {amb.rating.toFixed(1)}
                      </span>
                    </div>

                    <div className="mt-1 flex items-center gap-2 text-[12px] font-sans text-zinc-400">
                      <span className="inline-flex items-center gap-1 text-[#00E676] font-semibold">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#00E676]" />
                        Online
                      </span>
                      {distText && <span>• {distText}</span>}
                      <span>
                        • {amb.itensDisponiveis} {amb.itensDisponiveis === 1 ? "item" : "itens"}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Trust badges + location + delivery fee */}
                <div className="mt-3">
                  <AmbulanteTrustBadges
                    compact
                    info={{
                      possuiAlvara: amb.possuiAlvara,
                      possuiVigilanciaSanitaria: amb.possuiVigilanciaSanitaria,
                      tipoEstrutura: amb.tipoEstrutura,
                      praiaReferencia: amb.praiaReferencia,
                      pontoReferencia: amb.pontoReferencia,
                      deliveryFee: amb.deliveryFee,
                      modalidades: amb.modalidades,
                    }}
                  />
                </div>

                {/* Preview of available items */}
                {amb.previewItens.length > 0 && (
                  <div className="mt-3 pt-2.5 border-t border-zinc-800 flex flex-wrap gap-1.5">
                    {amb.previewItens.map((item, idx) => (
                      <span
                        key={idx}
                        className="font-sans text-[11px] rounded-lg px-2 py-1 bg-[#18181B] border border-zinc-800 text-zinc-200"
                      >
                        {item.nome} · <span className="text-[#00E676] font-bold">R$ {item.preco.toFixed(2).replace(".", ",")}</span>
                      </span>
                    ))}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default AmbulantesCategoriaAmbulantesPage;
