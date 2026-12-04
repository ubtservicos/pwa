import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Star, Plus, Minus, ShoppingCart, Package } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAmbulantePedido } from "@/contexts/AmbulantePedidoContext";
import { UBATUBA_CENTER } from "@/lib/googleMapsConfig";
import { isAmbulanteProductHidden } from "@/lib/ambulantesCatalog";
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
  const [loading, setLoading] = useState(true);
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number }>(UBATUBA_CENTER);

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

        const [{ data: profile }, { data: estoqueRows }, { data: ratingRows }, { data: cardapiosRows }] =
          await Promise.all([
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
            supabase
              .from("ambulante_cardapios_padrao")
              .select("name, emoji"),
          ]);

        if (!sess && !profile) {
          setVendor(null);
          return;
        }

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
        <p className="font-display text-[18px] font-bold">Ambulante não encontrado</p>
        <button
          type="button"
          onClick={() => navigate("/app/ambulantes")}
          className="mt-4 px-5 py-2.5 rounded-xl bg-[#00E676] text-[#09090B] font-display font-extrabold text-[14px] border-none cursor-pointer"
        >
          Voltar à busca
        </button>
      </div>
    );
  }

  return (
    <div
      data-testid="ambulante-catalog-root"
      className={`min-h-dvh overflow-y-auto bg-[#09090B] text-white p-5 ${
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
          <h1 className="font-display text-[19px] font-extrabold text-white truncate">{vendor.nome}</h1>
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

      {/* Products */}
      <section className="mt-6">
        <h2 className="font-display text-[16px] font-extrabold text-white mb-3">Cardápio disponível</h2>

        {products.length === 0 ? (
          <div className="rounded-2xl p-6 text-center bg-[#121215] border border-zinc-800">
            <Package size={32} className="mx-auto text-zinc-600 mb-2" />
            <p className="font-sans text-[13px] text-zinc-400">
              Nenhum produto com estoque disponível no momento.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {products.map((prod) => {
              const inCart = state.itens.find((i) => i.prodId === prod.prodId);
              const qty = inCart?.qty || 0;
              const atMaxStock = qty >= prod.estoque;
              const canOrder = vendor.isOnline && vendor.kycApproved;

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
                    <p className="font-display text-[15px] font-bold text-white truncate">
                      {prod.nome}
                    </p>
                    <p className="font-sans text-[12px] text-zinc-400">
                      Disponível: {prod.estoque} un.
                    </p>
                    <p className="font-display text-[15px] font-extrabold text-[#00E676] mt-0.5">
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
                        <span className="font-display text-[15px] font-bold text-white min-w-[20px] text-center">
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
        )}
      </section>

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
              <span className="font-display text-[15px] font-extrabold">
                Ver carrinho ({totalQty})
              </span>
            </div>
            <span className="font-display text-[16px] font-black">
              R$ {state.total.toFixed(2).replace(".", ",")}
            </span>
          </button>
        </div>
      )}
    </div>
  );
};

export default AmbulanteCatalogPage;
