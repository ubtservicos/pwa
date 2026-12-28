import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Calendar,
  Camera,
  CheckCircle2,
  Heart,
  Lock,
  MapPin,
  MessageCircle,
  PawPrint,
  Plus,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Stethoscope,
  Syringe,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { isHomologacaoEnv } from "@/lib/hmlOnlyGate";
import CheckoutUniversal from "@/components/Payment/CheckoutUniversal";
import { PetServicoContratacaoModal } from "@/components/pets/PetServicoContratacaoModal";
import { PetPostPaymentModal } from "@/components/pets/PetPostPaymentModal";
import {
  PET_ESPECIES,
  PET_PORTES,
  PET_SUBCATEGORIAS,
  calculatePetPedidoSplit,
  formatPetBrl,
  hasNonVetPetOffering,
  isPetVetApproved,
  type PetCatalogoItemRow,
  type PetComunidadePostRow,
  type PetComunidadeTipo,
  type PetEspecieKey,
  type PetPerfilRow,
  type PetPorteKey,
  type PetServicoCatalogoRow,
  type PetVacinaRow,
  type PrestadorPetRow,
} from "@/lib/petsCatalog";

type PetsHubTab = "lojas" | "servicos" | "veterinarios" | "comunidade" | "meus_pets";
type PetsSortKey = "online" | "cheapest" | "expensive" | "rating" | "az";

interface PetCartItem {
  item: PetCatalogoItemRow;
  qty: number;
}

const PET_CART_KEY = "ubt_pet_cart_v1";

export default function PetsDiscoveryPage() {
  const navigate = useNavigate();
  const { user } = useCurrentUser();
  const userId = user?.uid || "";

  const [tab, setTab] = useState<PetsHubTab>("lojas");
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<PetsSortKey>("online");
  const [subcatFilter, setSubcatFilter] = useState<string>("all");
  const [plantaoOnly, setPlantaoOnly] = useState<boolean>(false);
  const [communityFilter, setCommunityFilter] = useState<"all" | PetComunidadeTipo>("all");

  const [loading, setLoading] = useState(true);
  const [providers, setProviders] = useState<PrestadorPetRow[]>([]);
  const [products, setProducts] = useState<PetCatalogoItemRow[]>([]);
  const [services, setServices] = useState<PetServicoCatalogoRow[]>([]);
  const [communityPosts, setCommunityPosts] = useState<PetComunidadePostRow[]>([]);
  const [myPets, setMyPets] = useState<PetPerfilRow[]>([]);
  const [myVacinas, setMyVacinas] = useState<PetVacinaRow[]>([]);
  const [myPedidos, setMyPedidos] = useState<any[]>([]);
  const [myAgendamentos, setMyAgendamentos] = useState<any[]>([]);

  // Loja selecionada & Carrinho localStorage (Casas de Ração)
  const [activeStore, setActiveStore] = useState<PrestadorPetRow | null>(null);
  const [cart, setCart] = useState<PetCartItem[]>(() => {
    try {
      const raw = localStorage.getItem(PET_CART_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [deliveryMode, setDeliveryMode] = useState<"entrega" | "retirada">("entrega");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [orderCheckoutId, setOrderCheckoutId] = useState<string | null>(null);
  const [orderCheckoutPin, setOrderCheckoutPin] = useState<string>("");
  const [creatingOrder, setCreatingOrder] = useState(false);
  const [simulatingOrderPix, setSimulatingOrderPix] = useState(false);

  // Modal 4 etapas de Serviços / Veterinários
  const [modalProvider, setModalProvider] = useState<PrestadorPetRow | null>(null);
  const [modalServices, setModalServices] = useState<PetServicoCatalogoRow[]>([]);

  // Modal pós-pagamento com PIN
  const [postPayState, setPostPayState] = useState<{
    open: boolean;
    kind: "pet_pedido" | "pet_servico";
    pin: string;
    providerName: string;
    providerWhatsapp?: string | null;
    totalAmount: number;
    summaryText: string;
  } | null>(null);

  // Modal Carteirinha Digital (Novo Pet + Nova Vacina)
  const [newPetOpen, setNewPetOpen] = useState(false);
  const [petNome, setPetNome] = useState("");
  const [petEspecie, setPetEspecie] = useState<PetEspecieKey>("cachorro");
  const [petRaca, setPetRaca] = useState("");
  const [petPorte, setPetPorte] = useState<PetPorteKey>("M");
  const [petPeso, setPetPeso] = useState("");
  const [petAlergias, setPetAlergias] = useState("");
  const [vacPetId, setVacPetId] = useState<string>("");
  const [vacNome, setVacNome] = useState("");
  const [vacData, setVacData] = useState(() => new Date().toISOString().slice(0, 10));
  const [vacProxima, setVacProxima] = useState("");

  // Modal Publicar Comunidade (Adoção / Pet Perdido)
  const [postModalOpen, setPostModalOpen] = useState(false);
  const [postTipo, setPostTipo] = useState<PetComunidadeTipo>("adocao");
  const [postTitulo, setPostTitulo] = useState("");
  const [postDesc, setPostDesc] = useState("");
  const [postBairro, setPostBairro] = useState("Centro");
  const [postWhatsapp, setPostWhatsapp] = useState("");
  const [postPhotoUrl, setPostPhotoUrl] = useState("");
  const [uploadingPostPhoto, setUploadingPostPhoto] = useState(false);
  const [savingPost, setSavingPost] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(PET_CART_KEY, JSON.stringify(cart));
    } catch {
      // ignore storage quota
    }
  }, [cart]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [provRes, prodRes, svcRes, commRes] = await Promise.all([
        supabase.from("prestador_pet").select("*").eq("ativo", true),
        supabase.from("pet_catalogo_itens").select("*").eq("ativo", true),
        supabase.from("pet_servicos_catalogo").select("*").eq("ativo", true),
        supabase
          .from("pet_comunidade_posts")
          .select("*")
          .in("status", ["ativo", "resolvido"])
          .order("created_at", { ascending: false }),
      ]);

      setProviders(Array.isArray(provRes.data) ? (provRes.data as PrestadorPetRow[]) : []);
      setProducts(Array.isArray(prodRes.data) ? (prodRes.data as PetCatalogoItemRow[]) : []);
      setServices(Array.isArray(svcRes.data) ? (svcRes.data as PetServicoCatalogoRow[]) : []);
      setCommunityPosts(Array.isArray(commRes.data) ? (commRes.data as PetComunidadePostRow[]) : []);

      if (userId) {
        const [petsRes, vacRes, pedRes, agRes] = await Promise.all([
          supabase.from("pet_perfis").select("*").eq("user_id", userId).order("created_at", { ascending: false }),
          supabase.from("pet_vacinas_historico").select("*").eq("user_id", userId).order("data_aplicacao", { ascending: false }),
          supabase.from("pet_pedidos").select("*").eq("tomador_id", userId).order("created_at", { ascending: false }),
          supabase.from("pet_agendamentos").select("*").eq("tomador_id", userId).order("created_at", { ascending: false }),
        ]);
        setMyPets(Array.isArray(petsRes.data) ? (petsRes.data as PetPerfilRow[]) : []);
        setMyVacinas(Array.isArray(vacRes.data) ? (vacRes.data as PetVacinaRow[]) : []);
        setMyPedidos(Array.isArray(pedRes.data) ? pedRes.data : []);
        setMyAgendamentos(Array.isArray(agRes.data) ? agRes.data : []);
      }
    } catch (e) {
      console.error("[PetsDiscoveryPage] Erro ao carregar:", e);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const minPriceByProvider = useMemo(() => {
    const map = new Map<string, number>();
    products.forEach((p) => {
      const price = p.em_promocao && p.preco_promocional ? Number(p.preco_promocional) : Number(p.preco_bruto || 0);
      const prev = map.get(p.prestador_pet_id);
      if (prev === undefined || price < prev) map.set(p.prestador_pet_id, price);
    });
    services.forEach((s) => {
      const price = Number(s.preco_porte_p || s.preco_porte_m || 0);
      const prev = map.get(s.prestador_pet_id);
      if (prev === undefined || price < prev) map.set(s.prestador_pet_id, price);
    });
    return map;
  }, [products, services]);

  const sortProviders = useCallback(
    (list: PrestadorPetRow[]) => {
      const q = search.trim().toLowerCase();
      const filtered = q
        ? list.filter(
            (p) =>
              String(p.nome_fantasia || "").toLowerCase().includes(q) ||
              String(p.bairro || "").toLowerCase().includes(q) ||
              String(p.descricao || "").toLowerCase().includes(q),
          )
        : list;
      return [...filtered].sort((a, b) => {
        if (sortBy === "online") {
          if (a.is_online !== b.is_online) return a.is_online ? -1 : 1;
          return Number(b.rating || 0) - Number(a.rating || 0);
        }
        if (sortBy === "rating") return Number(b.rating || 0) - Number(a.rating || 0);
        if (sortBy === "cheapest") {
          return (minPriceByProvider.get(a.id) ?? 99999) - (minPriceByProvider.get(b.id) ?? 99999);
        }
        if (sortBy === "expensive") {
          return (minPriceByProvider.get(b.id) ?? 0) - (minPriceByProvider.get(a.id) ?? 0);
        }
        return String(a.nome_fantasia || "").localeCompare(String(b.nome_fantasia || ""), "pt-BR");
      });
    },
    [search, sortBy, minPriceByProvider],
  );

  // 1. Lojas & Casas de Ração (CNPJ, sem bloqueio KYC)
  const storeProviders = useMemo(() => {
    const base = providers.filter(
      (p) =>
        hasNonVetPetOffering(p) &&
        (p.tipo_perfil === "casa_racao_pj" ||
          p.tipo_perfil === "petshop_pj" ||
          (p.subcategorias || []).includes("casa_racao")),
    );
    return sortProviders(base);
  }, [providers, sortProviders]);

  // 2. Serviços (Banho & Tosa, Dog Walker, Pet Sitter, Creche & Hotel — PF/PJ sem bloqueio KYC)
  const serviceProviders = useMemo(() => {
    const base = providers.filter((p) => {
      if (!hasNonVetPetOffering(p)) return false;
      const nonVetSubs = (p.subcategorias || []).filter((s) => s !== "veterinario" && s !== "casa_racao");
      if (nonVetSubs.length === 0 && p.tipo_perfil !== "servico_pf" && p.tipo_perfil !== "petshop_pj") {
        return false;
      }
      if (subcatFilter !== "all" && !nonVetSubs.includes(subcatFilter)) return false;
      return true;
    });
    return sortProviders(base);
  }, [providers, subcatFilter, sortProviders]);

  // 3. Veterinários (OPÇÃO 2 FAIL-CLOSED: SOMENTE crmv_status === 'approved'!)
  const vetProviders = useMemo(() => {
    const base = providers.filter((p) => {
      const offersVet = p.tipo_perfil === "veterinario" || (p.subcategorias || []).includes("veterinario");
      if (!offersVet) return false;
      if (!isPetVetApproved(p)) return false;
      if (plantaoOnly && !p.aceita_emergencia) return false;
      return true;
    });
    return sortProviders(base);
  }, [providers, plantaoOnly, sortProviders]);

  const filteredCommunity = useMemo(() => {
    const q = search.trim().toLowerCase();
    return communityPosts.filter((p) => {
      if (communityFilter !== "all" && p.tipo !== communityFilter) return false;
      if (!q) return true;
      return (
        p.titulo.toLowerCase().includes(q) ||
        p.descricao.toLowerCase().includes(q) ||
        p.bairro_ou_praia.toLowerCase().includes(q)
      );
    });
  }, [communityPosts, communityFilter, search]);

  const activeStoreProducts = useMemo(() => {
    if (!activeStore) return [];
    return products.filter((p) => p.prestador_pet_id === activeStore.id);
  }, [activeStore, products]);

  const activeStoreCart = useMemo(() => {
    if (!activeStore) return [];
    return cart.filter((c) => c.item.prestador_pet_id === activeStore.id);
  }, [cart, activeStore]);

  const cartSubtotal = useMemo(
    () =>
      activeStoreCart.reduce((sum, c) => {
        const unit = c.item.em_promocao && c.item.preco_promocional ? Number(c.item.preco_promocional) : Number(c.item.preco_bruto);
        return sum + unit * c.qty;
      }, 0),
    [activeStoreCart],
  );

  const cartFreight = deliveryMode === "entrega" ? Number(activeStore?.taxa_entrega || 0) : 0;
  const cartSplit = useMemo(() => calculatePetPedidoSplit(cartSubtotal, cartFreight, 17.5), [cartSubtotal, cartFreight]);

  const addToCart = (item: PetCatalogoItemRow) => {
    setCart((prev) => {
      const existing = prev.find((c) => c.item.id === item.id);
      if (existing) {
        return prev.map((c) => (c.item.id === item.id ? { ...c, qty: Math.min(item.estoque || 99, c.qty + 1) } : c));
      }
      return [...prev, { item, qty: 1 }];
    });
    toast.success(`${item.nome} adicionado ao carrinho!`);
  };

  const updateCartQty = (itemId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => (c.item.id === itemId ? { ...c, qty: c.qty + delta } : c))
        .filter((c) => c.qty > 0),
    );
  };

  const handleCreateStoreOrder = async () => {
    if (!userId || !activeStore || activeStoreCart.length === 0) return;
    if (deliveryMode === "entrega" && !deliveryAddress.trim()) {
      toast.error("Informe o endereço de entrega em Ubatuba.");
      return;
    }
    setCreatingOrder(true);
    try {
      const { data, error } = await supabase
        .from("pet_pedidos")
        .insert({
          tomador_id: userId,
          prestador_id: activeStore.user_id,
          prestador_pet_id: activeStore.id,
          estabelecimento_id: activeStore.estabelecimento_id || null,
          itens: activeStoreCart.map((c) => ({
            id: c.item.id,
            nome: c.item.nome,
            qty: c.qty,
            preco_unitario: c.item.em_promocao && c.item.preco_promocional ? Number(c.item.preco_promocional) : Number(c.item.preco_bruto),
          })),
          subtotal_produtos: cartSplit.subtotalProdutos,
          taxa_entrega: cartSplit.taxaEntrega,
          valor_total: cartSplit.valorTotal,
          modalidade_entrega: deliveryMode,
          endereco_entrega: deliveryMode === "entrega" ? deliveryAddress.trim() : "Retirada na loja",
          status: "aguardando_pagamento",
          payment_status: "pending",
        })
        .select("id, checkin_pin")
        .single();
      if (error) throw error;
      setOrderCheckoutId(data.id);
      setOrderCheckoutPin(String(data.checkin_pin || ""));
    } catch (e: any) {
      toast.error(e?.message || "Erro ao criar pedido.");
    } finally {
      setCreatingOrder(false);
    }
  };

  const handleSimulateOrderPix = async () => {
    if (!orderCheckoutId || !activeStore || !isHomologacaoEnv()) return;
    setSimulatingOrderPix(true);
    try {
      const { data, error } = await supabase.functions.invoke("payment-gateway", {
        body: {
          action: "simulate_hml_pet_pix_approval",
          service_type: "pet_pedido",
          service_id: orderCheckoutId,
        },
      });
      if (error || !data?.success) throw new Error(data?.message || error?.message || "Erro na simulação PIX HML");
      const pinFinal = String(data.delivery_pin || orderCheckoutPin || "0000");
      setCart((prev) => prev.filter((c) => c.item.prestador_pet_id !== activeStore.id));
      setOrderCheckoutId(null);
      setPostPayState({
        open: true,
        kind: "pet_pedido",
        pin: pinFinal,
        providerName: activeStore.nome_fantasia || "Casa de Ração",
        providerWhatsapp: activeStore.whatsapp || activeStore.telefone,
        totalAmount: cartSplit.valorTotal,
        summaryText: `Pedido de Rações & Produtos`,
      });
      setActiveStore(null);
      void loadAll();
    } catch (e: any) {
      toast.error(e?.message || "Erro ao simular pagamento HML.");
    } finally {
      setSimulatingOrderPix(false);
    }
  };

  const handleCreatePet = async () => {
    if (!userId || !petNome.trim()) {
      toast.error("Informe o nome do pet.");
      return;
    }
    try {
      const { data, error } = await supabase
        .from("pet_perfis")
        .insert({
          user_id: userId,
          nome: petNome.trim(),
          especie: petEspecie,
          raca: petRaca.trim() || null,
          porte: petPorte,
          peso_kg: petPeso ? Number(petPeso.replace(",", ".")) : null,
          alergias_medicacoes: petAlergias.trim() || null,
        })
        .select("*")
        .single();
      if (error) throw error;
      setMyPets((prev) => [data as PetPerfilRow, ...prev]);
      setPetNome("");
      setPetRaca("");
      setPetPeso("");
      setPetAlergias("");
      setNewPetOpen(false);
      toast.success("Pet adicionado à Carteirinha Digital!");
    } catch (e: any) {
      toast.error(e?.message || "Não foi possível salvar o pet.");
    }
  };

  const handleAddVacina = async () => {
    if (!userId || !vacPetId || !vacNome.trim()) {
      toast.error("Selecione o pet e informe o nome da vacina.");
      return;
    }
    try {
      const { data, error } = await supabase
        .from("pet_vacinas_historico")
        .insert({
          pet_id: vacPetId,
          user_id: userId,
          nome_vacina: vacNome.trim(),
          data_aplicacao: vacData,
          proxima_dose: vacProxima || null,
        })
        .select("*")
        .single();
      if (error) throw error;
      setMyVacinas((prev) => [data as PetVacinaRow, ...prev]);
      setVacNome("");
      setVacProxima("");
      toast.success("Vacina registrada na carteirinha!");
    } catch (e: any) {
      toast.error(e?.message || "Erro ao registrar vacina.");
    }
  };

  const handleUploadPostPhoto = async (file: File) => {
    if (!userId) return;
    setUploadingPostPhoto(true);
    try {
      const ext = file.name.split(".").pop() || "jpg";
      const filePath = `${userId}/comunidade_${Date.now()}.${ext}`;
      const { error } = await supabase.storage.from("pets-media").upload(filePath, file, { upsert: true });
      if (error) throw error;
      const { data: pub } = supabase.storage.from("pets-media").getPublicUrl(filePath);
      setPostPhotoUrl(pub.publicUrl);
      toast.success("Foto enviada!");
    } catch (e: any) {
      toast.error(e?.message || "Não foi possível enviar a foto.");
    } finally {
      setUploadingPostPhoto(false);
    }
  };

  const handlePublishCommunity = async () => {
    if (!userId || !postTitulo.trim() || !postDesc.trim() || !postWhatsapp.trim()) {
      toast.error("Preencha título, descrição e WhatsApp de contato.");
      return;
    }
    setSavingPost(true);
    try {
      const { data, error } = await supabase
        .from("pet_comunidade_posts")
        .insert({
          user_id: userId,
          tipo: postTipo,
          titulo: postTitulo.trim(),
          descricao: postDesc.trim(),
          bairro_ou_praia: postBairro.trim() || "Ubatuba",
          whatsapp_contato: postWhatsapp.trim(),
          foto_url: postPhotoUrl || null,
          nome_contato: user?.name || "Tutor UBT",
          status: "ativo",
        })
        .select("*")
        .single();
      if (error) throw error;
      setCommunityPosts((prev) => [data as PetComunidadePostRow, ...prev]);
      setPostModalOpen(false);
      setPostTitulo("");
      setPostDesc("");
      setPostPhotoUrl("");
      toast.success("Publicação comunitária no ar (100% gratuita)!");
    } catch (e: any) {
      toast.error(e?.message || "Erro ao publicar.");
    } finally {
      setSavingPost(false);
    }
  };

  const openBookingModal = (provider: PrestadorPetRow, vetOnly: boolean) => {
    if (vetOnly && !isPetVetApproved(provider)) {
      toast.error("Este profissional veterinário ainda aguarda validação do CRMV pela UBT.");
      return;
    }
    const provServices = services.filter(
      (s) =>
        s.prestador_pet_id === provider.id &&
        (vetOnly ? s.subcategoria === "veterinario" : s.subcategoria !== "veterinario"),
    );
    const fallbackService: PetServicoCatalogoRow = {
      id: `fallback-${provider.id}`,
      prestador_pet_id: provider.id,
      user_id: provider.user_id,
      subcategoria: vetOnly ? "veterinario" : "banho_tosa",
      nome: vetOnly ? "Consulta Veterinária" : "Atendimento Pet Padrão",
      descricao: provider.descricao || "Atendimento profissional em Ubatuba",
      duracao_minutos: 60,
      preco_porte_p: 80,
      preco_porte_m: 100,
      preco_porte_g: 130,
      preco_porte_gg: 160,
      adicionais: [],
      atende_domicilio: provider.atende_domicilio,
      atende_unidade: true,
      exige_vacinas_em_dia: true,
      ativo: true,
    };
    setModalProvider(provider);
    setModalServices(provServices.length > 0 ? provServices : [fallbackService]);
  };

  return (
    <div className="min-h-screen bg-[#09090B] text-white pb-28">
      {/* Header fixo */}
      <header className="sticky top-0 z-30 bg-[#09090B]/95 backdrop-blur border-b border-zinc-800 px-4 py-3">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => navigate("/app/home")}
              aria-label="Voltar"
              className="w-9 h-9 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-300 hover:text-white shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="m-0 text-base sm:text-lg font-extrabold text-white flex items-center gap-2">
                <PawPrint className="w-5 h-5 text-emerald-400 shrink-0" />
                UBT Pets
              </h1>
              <p className="m-0 text-[11px] text-zinc-400 truncate">
                Rações, Serviços, Veterinários CRMV & Comunidade Ubatuba
              </p>
            </div>
          </div>
          <button
            type="button"
            data-testid="pets-tab-shortcut-carteirinha"
            onClick={() => setTab("meus_pets")}
            className="px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-extrabold shrink-0"
          >
            🐾 {myPets.length} Pet{myPets.length === 1 ? "" : "s"}
          </button>
        </div>

        {/* 5 Abas sem scrollbar cinza */}
        <div className="max-w-3xl mx-auto mt-3 flex gap-2 overflow-x-auto no-scrollbar pb-0.5">
          {(
            [
              { id: "lojas", label: "Lojas & Rações", Icon: ShoppingBag },
              { id: "servicos", label: "Serviços", Icon: Sparkles },
              { id: "veterinarios", label: "Veterinários", Icon: Stethoscope },
              { id: "comunidade", label: "Adoção & Perdidos", Icon: Heart },
              { id: "meus_pets", label: "Meus Pets & Pedidos", Icon: PawPrint },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              data-testid={`pets-hub-tab-${id}`}
              onClick={() => {
                setTab(id);
                setActiveStore(null);
              }}
              className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold border transition-all ${
                tab === id
                  ? "bg-amber-400 border-amber-300 text-zinc-950 shadow"
                  : "bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 pt-4 space-y-4">
        {/* Busca e Ordenação para abas de vitrine */}
        {tab !== "meus_pets" && (
          <div className="space-y-2.5">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  data-testid="pets-search-input"
                  placeholder="Buscar loja, serviço, bairro ou pet..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-amber-400 outline-none text-xs text-white"
                />
              </div>
              {tab !== "comunidade" && (
                <select
                  data-testid="pets-sort-select"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as PetsSortKey)}
                  className="px-3 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 text-xs font-bold text-zinc-200"
                >
                  <option value="online">Online agora</option>
                  <option value="cheapest">+ Baratos</option>
                  <option value="expensive">+ Caros</option>
                  <option value="rating">Melhor avaliados</option>
                  <option value="az">A–Z</option>
                </select>
              )}
            </div>

            {tab === "servicos" && (
              <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
                {[
                  { key: "all", label: "Todos" },
                  ...PET_SUBCATEGORIAS.filter((s) => !s.requiresCrmv && s.key !== "casa_racao").map((s) => ({
                    key: s.key,
                    label: `${s.emoji} ${s.shortLabel}`,
                  })),
                ].map((chip) => (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={() => setSubcatFilter(chip.key)}
                    className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-bold border ${
                      subcatFilter === chip.key
                        ? "bg-emerald-500 border-emerald-400 text-zinc-950"
                        : "bg-zinc-900 border-zinc-800 text-zinc-300"
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            )}

            {tab === "veterinarios" && (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-xs">
                <span className="text-emerald-200 flex items-center gap-1.5 font-semibold">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                  Apenas profissionais com CRMV validado pela UBT
                </span>
                <button
                  type="button"
                  data-testid="pets-vet-plantao-filter"
                  onClick={() => setPlantaoOnly((v) => !v)}
                  className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-extrabold border ${
                    plantaoOnly
                      ? "bg-red-500 border-red-400 text-white"
                      : "bg-zinc-900 border-zinc-700 text-zinc-300"
                  }`}
                >
                  🚨 Plantão Agora
                </button>
              </div>
            )}
          </div>
        )}

        {loading && (
          <div className="text-center py-12 text-xs text-zinc-400">Carregando vitrine UBT Pets...</div>
        )}

        {/* ABA 1: LOJAS & RAÇÕES */}
        {!loading && tab === "lojas" && !activeStore && (
          <div className="space-y-3" data-testid="pets-lojas-list">
            {storeProviders.length === 0 ? (
              <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 text-center text-xs text-zinc-400">
                Nenhuma Casa de Ração ou Pet Shop encontrada no momento.
              </div>
            ) : (
              storeProviders.map((store) => (
                <div
                  key={store.id}
                  data-testid={`pets-store-card-${store.id}`}
                  className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="m-0 text-sm font-extrabold text-white">{store.nome_fantasia}</h3>
                      {store.is_online && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 text-[10px] font-bold">
                          ● Aberta
                        </span>
                      )}
                      {store.cnpj && (
                        <span className="px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300 text-[10px] font-mono">
                          CNPJ
                        </span>
                      )}
                    </div>
                    <p className="m-0 text-xs text-zinc-400 line-clamp-2">{store.descricao || "Rações, petiscos e acessórios em Ubatuba"}</p>
                    <div className="flex items-center gap-3 text-[11px] text-zinc-400">
                      <span className="inline-flex items-center gap-1 text-amber-400 font-bold">
                        <Star className="w-3 h-3 fill-amber-400" />
                        {Number(store.rating || 5).toFixed(1)}
                      </span>
                      <span>Frete: {formatPetBrl(store.taxa_entrega)} (100% loja)</span>
                      {store.bairro && <span>{store.bairro}</span>}
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid={`pets-open-store-${store.id}`}
                    onClick={() => setActiveStore(store)}
                    className="px-3.5 py-2.5 rounded-xl bg-amber-400 text-zinc-950 font-extrabold text-xs shrink-0 hover:bg-amber-300"
                  >
                    Ver Loja
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {/* VITRINE DA LOJA SELECIONADA + CARRINHO */}
        {!loading && tab === "lojas" && activeStore && (
          <div className="space-y-4" data-testid="pets-store-detail">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setActiveStore(null);
                  setOrderCheckoutId(null);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-400"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Voltar às Lojas
              </button>
              <span className="text-xs font-extrabold text-white">{activeStore.nome_fantasia}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {activeStoreProducts.map((prod) => {
                const unitPrice = prod.em_promocao && prod.preco_promocional ? Number(prod.preco_promocional) : Number(prod.preco_bruto);
                return (
                  <div key={prod.id} className="rounded-2xl bg-[#121215] border border-zinc-800 p-3.5 flex flex-col justify-between gap-2.5">
                    <div>
                      <span className="text-[10px] font-bold uppercase text-amber-400">
                        {prod.categoria} · {prod.especie_alvo}
                      </span>
                      <h4 className="m-0 mt-0.5 text-sm font-extrabold text-white">{prod.nome}</h4>
                      {prod.peso_volume && <p className="m-0 text-[11px] text-zinc-400">{prod.peso_volume}</p>}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-mono font-black text-emerald-400">
                        {formatPetBrl(unitPrice)}
                      </span>
                      <button
                        type="button"
                        data-testid={`pets-add-cart-${prod.id}`}
                        onClick={() => addToCart(prod)}
                        className="px-3 py-1.5 rounded-xl bg-emerald-500 text-zinc-950 font-extrabold text-xs hover:bg-emerald-400"
                      >
                        + Adicionar
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {activeStoreCart.length > 0 && (
              <div className="rounded-2xl bg-[#121215] border border-emerald-500/40 p-4 space-y-3" data-testid="pets-store-cart">
                <h3 className="m-0 text-sm font-extrabold text-white">🛒 Seu Carrinho</h3>
                <div className="space-y-2">
                  {activeStoreCart.map((c) => (
                    <div key={c.item.id} className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-zinc-200 truncate">{c.item.nome}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => updateCartQty(c.item.id, -1)}
                          className="w-6 h-6 rounded-lg bg-zinc-800 text-white font-bold"
                        >
                          -
                        </button>
                        <span className="font-mono font-bold">{c.qty}</span>
                        <button
                          type="button"
                          onClick={() => updateCartQty(c.item.id, 1)}
                          className="w-6 h-6 rounded-lg bg-zinc-800 text-white font-bold"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDeliveryMode("entrega")}
                    className={`py-2 rounded-xl border text-xs font-extrabold ${
                      deliveryMode === "entrega"
                        ? "bg-amber-400 border-amber-300 text-zinc-950"
                        : "bg-zinc-900 border-zinc-800 text-zinc-300"
                    }`}
                  >
                    Entrega ({formatPetBrl(activeStore.taxa_entrega)})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeliveryMode("retirada")}
                    className={`py-2 rounded-xl border text-xs font-extrabold ${
                      deliveryMode === "retirada"
                        ? "bg-amber-400 border-amber-300 text-zinc-950"
                        : "bg-zinc-900 border-zinc-800 text-zinc-300"
                    }`}
                  >
                    Retirada na Loja (Grátis)
                  </button>
                </div>

                {deliveryMode === "entrega" && (
                  <input
                    type="text"
                    data-testid="pets-cart-address-input"
                    placeholder="Endereço de entrega em Ubatuba (rua, nº e bairro)"
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white"
                  />
                )}

                <div className="text-xs space-y-1 pt-2 border-t border-zinc-800">
                  <div className="flex justify-between text-zinc-400">
                    <span>Produtos</span>
                    <span>{formatPetBrl(cartSplit.subtotalProdutos)}</span>
                  </div>
                  <div className="flex justify-between text-zinc-400">
                    <span>Frete (100% da loja)</span>
                    <span>{formatPetBrl(cartSplit.taxaEntrega)}</span>
                  </div>
                  <div className="flex justify-between text-sm font-black text-emerald-400">
                    <span>Total</span>
                    <span>{formatPetBrl(cartSplit.valorTotal)}</span>
                  </div>
                </div>

                {!orderCheckoutId ? (
                  <button
                    type="button"
                    data-testid="pets-cart-checkout-btn"
                    disabled={creatingOrder}
                    onClick={handleCreateStoreOrder}
                    className="w-full py-3 rounded-xl bg-emerald-500 text-zinc-950 font-extrabold text-xs hover:bg-emerald-400"
                  >
                    {creatingOrder ? "Preparando pedido..." : `Pagar Pedido (${formatPetBrl(cartSplit.valorTotal)})`}
                  </button>
                ) : (
                  <div className="space-y-2.5">
                    <CheckoutUniversal
                      amount={cartSplit.valorTotal}
                      providerId={activeStore.user_id}
                      providerName={activeStore.nome_fantasia || "Casa de Ração"}
                      serviceType="pet_pedido"
                      serviceId={orderCheckoutId}
                      onSuccess={(res) => {
                        const pinFinal = String((res as any)?.delivery_pin || orderCheckoutPin || "0000");
                        setCart((prev) => prev.filter((c) => c.item.prestador_pet_id !== activeStore.id));
                        setOrderCheckoutId(null);
                        setPostPayState({
                          open: true,
                          kind: "pet_pedido",
                          pin: pinFinal,
                          providerName: activeStore.nome_fantasia || "Casa de Ração",
                          providerWhatsapp: activeStore.whatsapp || activeStore.telefone,
                          totalAmount: cartSplit.valorTotal,
                          summaryText: "Pedido de Rações & Produtos",
                        });
                        setActiveStore(null);
                        void loadAll();
                      }}
                      onError={(msg) => toast.error(msg)}
                    />
                    {isHomologacaoEnv() && (
                      <button
                        type="button"
                        data-testid="pets-order-hml-sim-pix-btn"
                        disabled={simulatingOrderPix}
                        onClick={handleSimulateOrderPix}
                        className="w-full py-2.5 rounded-xl bg-amber-500/20 border border-amber-400/60 text-amber-300 text-xs font-extrabold"
                      >
                        {simulatingOrderPix ? "Simulando PIX HML..." : "🧪 Simular Pagamento PIX Pedido (Somente HML)"}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ABA 2: SERVIÇOS (Banho & Tosa, Dog Walker, Pet Sitter, Creche & Hotel) */}
        {!loading && tab === "servicos" && (
          <div className="space-y-3" data-testid="pets-servicos-list">
            {serviceProviders.length === 0 ? (
              <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 text-center text-xs text-zinc-400">
                Nenhum prestador de serviços Pet disponível para o filtro escolhido.
              </div>
            ) : (
              serviceProviders.map((prov) => (
                <div
                  key={prov.id}
                  data-testid={`pets-service-provider-${prov.id}`}
                  className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="m-0 text-sm font-extrabold text-white">{prov.nome_fantasia}</h3>
                      {prov.is_online && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 text-[10px] font-bold">
                          ● Online
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300 text-[10px] font-mono">
                        {prov.tipo_pessoa}
                      </span>
                    </div>
                    <p className="m-0 text-xs text-zinc-400 line-clamp-2">{prov.descricao}</p>
                    <div className="flex items-center gap-3 text-[11px] text-zinc-400">
                      <span className="inline-flex items-center gap-1 text-amber-400 font-bold">
                        <Star className="w-3 h-3 fill-amber-400" /> {Number(prov.rating || 5).toFixed(1)}
                      </span>
                      {prov.oferece_taxi_dog && <span className="text-emerald-300">🚐 Táxi Dog</span>}
                      {prov.atende_domicilio && <span>🏡 Domicílio</span>}
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid={`pets-hire-service-${prov.id}`}
                    onClick={() => openBookingModal(prov, false)}
                    className="px-3.5 py-2.5 rounded-xl bg-amber-400 text-zinc-950 font-extrabold text-xs shrink-0 hover:bg-amber-300"
                  >
                    Agendar
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {/* ABA 3: VETERINÁRIOS (SOMENTE CRMV APROVADO — OPÇÃO 2) */}
        {!loading && tab === "veterinarios" && (
          <div className="space-y-3" data-testid="pets-vets-list">
            {vetProviders.length === 0 ? (
              <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 text-center text-xs text-zinc-400">
                Nenhum veterinário com CRMV validado encontrado para o filtro atual.
              </div>
            ) : (
              vetProviders.map((vet) => (
                <div
                  key={vet.id}
                  data-testid={`pets-vet-card-${vet.id}`}
                  className="rounded-2xl bg-[#121215] border border-emerald-500/30 p-4 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="m-0 text-sm font-extrabold text-white">{vet.nome_fantasia}</h3>
                      <span
                        data-testid={`pets-vet-crmv-badge-${vet.id}`}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[10px] font-extrabold"
                      >
                        <CheckCircle2 className="w-3 h-3" /> CRMV Verificado ✓
                      </span>
                      {vet.aceita_emergencia && (
                        <span className="px-2 py-0.5 rounded-full bg-red-500/20 text-red-300 text-[10px] font-bold">
                          🚨 Plantão
                        </span>
                      )}
                    </div>
                    <p className="m-0 text-[11px] font-mono text-zinc-300">
                      CRMV-{vet.crmv_uf || "SP"} {vet.crmv_numero}
                      {vet.crmv_pj_numero ? ` · PJ ${vet.crmv_pj_numero}` : ""}
                    </p>
                    <p className="m-0 text-xs text-zinc-400 line-clamp-2">{vet.descricao}</p>
                  </div>
                  <button
                    type="button"
                    data-testid={`pets-hire-vet-${vet.id}`}
                    onClick={() => openBookingModal(vet, true)}
                    className="px-3.5 py-2.5 rounded-xl bg-emerald-500 text-zinc-950 font-extrabold text-xs shrink-0 hover:bg-emerald-400"
                  >
                    Agendar Consulta
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {/* ABA 4: ADOÇÃO & PET PERDIDO (100% GRATUITO — R$ 0) */}
        {!loading && tab === "comunidade" && (
          <div className="space-y-3" data-testid="pets-comunidade-section">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
                {(
                  [
                    { key: "all", label: "Todos" },
                    { key: "adocao", label: "💚 Adoção" },
                    { key: "perdido", label: "🚨 Perdido" },
                    { key: "encontrado", label: "✅ Encontrado" },
                    { key: "campanha", label: "📢 Campanhas" },
                  ] as const
                ).map((c) => (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => setCommunityFilter(c.key)}
                    className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-bold border ${
                      communityFilter === c.key
                        ? "bg-emerald-500 border-emerald-400 text-zinc-950"
                        : "bg-zinc-900 border-zinc-800 text-zinc-300"
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                data-testid="pets-open-community-publish-btn"
                onClick={() => setPostModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500 text-zinc-950 text-xs font-extrabold"
              >
                <Plus className="w-3.5 h-3.5" /> Publicar Grátis (R$ 0)
              </button>
            </div>

            {filteredCommunity.map((post) => {
              const waPhone = String(post.whatsapp_contato || "").replace(/\D/g, "");
              const waHref = `https://wa.me/${waPhone.startsWith("55") ? waPhone : `55${waPhone}`}?text=${encodeURIComponent(
                `Olá! Vi seu anúncio "${post.titulo}" na comunidade UBT Pets Ubatuba.`,
              )}`;
              return (
                <div
                  key={post.id}
                  data-testid={`pets-community-post-${post.id}`}
                  className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 text-[10px] font-extrabold uppercase">
                      {post.tipo} · R$ 0 (Comunitário)
                    </span>
                    <span className="text-[11px] text-zinc-400 inline-flex items-center gap-1">
                      <MapPin className="w-3 h-3" /> {post.bairro_ou_praia}
                    </span>
                  </div>
                  {post.foto_url && (
                    <img
                      src={post.foto_url}
                      alt={post.titulo}
                      className="w-full h-44 object-cover rounded-xl border border-zinc-800"
                    />
                  )}
                  <h3 className="m-0 text-sm font-extrabold text-white">{post.titulo}</h3>
                  <p className="m-0 text-xs text-zinc-300 leading-relaxed">{post.descricao}</p>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-zinc-400">
                      {post.is_ong_ou_protetor && post.nome_ong ? `🏛️ ${post.nome_ong}` : post.nome_contato || "Protetor Ubatuba"}
                    </span>
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-extrabold no-underline"
                    >
                      <MessageCircle className="w-3.5 h-3.5" /> WhatsApp Direto
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* ABA 5: CARTEIRINHA DO PET + MEUS PEDIDOS E AGENDAMENTOS (COM PIN) */}
        {!loading && tab === "meus_pets" && (
          <div className="space-y-5" data-testid="pets-carteirinha-section">
            {/* Carteirinha Digital */}
            <section className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="m-0 text-sm font-extrabold text-white flex items-center gap-2">
                  <PawPrint className="w-4 h-4 text-emerald-400" /> Carteirinha Digital dos Meus Pets
                </h2>
                <button
                  type="button"
                  data-testid="pets-new-pet-btn"
                  onClick={() => setNewPetOpen((v) => !v)}
                  className="px-3 py-1.5 rounded-xl bg-amber-400 text-zinc-950 text-xs font-extrabold"
                >
                  + Cadastrar Pet
                </button>
              </div>

              {newPetOpen && (
                <div className="rounded-xl bg-[#09090B] border border-zinc-700 p-3.5 space-y-2.5">
                  <input
                    type="text"
                    data-testid="pets-carteirinha-nome-input"
                    placeholder="Nome do pet *"
                    value={petNome}
                    onChange={(e) => setPetNome(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-xs text-white"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={petEspecie}
                      onChange={(e) => setPetEspecie(e.target.value as PetEspecieKey)}
                      className="px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-xs text-white"
                    >
                      {PET_ESPECIES.map((e) => (
                        <option key={e.key} value={e.key}>
                          {e.emoji} {e.label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={petPorte}
                      onChange={(e) => setPetPorte(e.target.value as PetPorteKey)}
                      className="px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-xs text-white"
                    >
                      {PET_PORTES.map((p) => (
                        <option key={p.key} value={p.key}>
                          {p.label} ({p.hint})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      placeholder="Raça (opcional)"
                      value={petRaca}
                      onChange={(e) => setPetRaca(e.target.value)}
                      className="px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-xs text-white"
                    />
                    <input
                      type="text"
                      placeholder="Peso em kg (ex.: 14)"
                      value={petPeso}
                      onChange={(e) => setPetPeso(e.target.value)}
                      className="px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-xs text-white"
                    />
                  </div>
                  <input
                    type="text"
                    placeholder="Alergias ou medicações contínuas (opcional)"
                    value={petAlergias}
                    onChange={(e) => setPetAlergias(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-xs text-white"
                  />
                  <button
                    type="button"
                    data-testid="pets-carteirinha-save-btn"
                    onClick={handleCreatePet}
                    className="w-full py-2.5 rounded-xl bg-emerald-500 text-zinc-950 font-extrabold text-xs"
                  >
                    Salvar na Carteirinha
                  </button>
                </div>
              )}

              {myPets.length === 0 ? (
                <p className="m-0 text-xs text-zinc-400">
                  Cadastre seu pet para preencher automaticamente porte, alergias e vacinas ao agendar.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {myPets.map((pet) => {
                    const petVacs = myVacinas.filter((v) => v.pet_id === pet.id);
                    return (
                      <div key={pet.id} className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <h3 className="m-0 text-sm font-extrabold text-white">{pet.nome}</h3>
                            <p className="m-0 text-[11px] text-zinc-400">
                              {pet.especie} · Porte {pet.porte}
                              {pet.raca ? ` · ${pet.raca}` : ""}
                              {pet.peso_kg ? ` · ${pet.peso_kg} kg` : ""}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setVacPetId(vacPetId === pet.id ? "" : pet.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-700 text-[11px] font-bold text-emerald-300"
                          >
                            <Syringe className="w-3 h-3" /> + Vacina
                          </button>
                        </div>

                        {petVacs.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {petVacs.map((v) => (
                              <span
                                key={v.id}
                                className="px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-[10px] text-emerald-300 font-semibold"
                              >
                                💉 {v.nome_vacina} ({v.data_aplicacao}
                                {v.proxima_dose ? ` · reforço ${v.proxima_dose}` : ""})
                              </span>
                            ))}
                          </div>
                        )}

                        {vacPetId === pet.id && (
                          <div className="pt-2 border-t border-zinc-800 grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <input
                              type="text"
                              placeholder="Vacina (ex.: V10, Antirrábica)"
                              value={vacNome}
                              onChange={(e) => setVacNome(e.target.value)}
                              className="px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-xs text-white"
                            />
                            <input
                              type="date"
                              value={vacData}
                              onChange={(e) => setVacData(e.target.value)}
                              className="px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-xs text-white"
                            />
                            <div className="flex gap-1.5">
                              <input
                                type="date"
                                value={vacProxima}
                                onChange={(e) => setVacProxima(e.target.value)}
                                className="flex-1 px-2 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-xs text-white"
                              />
                              <button
                                type="button"
                                onClick={handleAddVacina}
                                className="px-3 py-1.5 rounded-lg bg-emerald-500 text-zinc-950 font-extrabold text-xs"
                              >
                                Salvar
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Meus Agendamentos & Pedidos com PIN */}
            <section className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3">
              <h2 className="m-0 text-sm font-extrabold text-white flex items-center gap-2">
                <Calendar className="w-4 h-4 text-amber-400" /> Meus Agendamentos & Pedidos
              </h2>
              {myAgendamentos.length === 0 && myPedidos.length === 0 ? (
                <p className="m-0 text-xs text-zinc-400">Você ainda não realizou pedidos ou agendamentos Pet.</p>
              ) : (
                <div className="space-y-2.5">
                  {myAgendamentos.map((ag) => (
                    <div key={ag.id} className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-white">{ag.servico_nome}</strong>
                        <span className="font-mono font-bold text-emerald-400">{formatPetBrl(ag.valor_total)}</span>
                      </div>
                      <p className="m-0 text-zinc-400">
                        {ag.data_agendamento} às {ag.hora_agendamento} · Status: {ag.status}
                      </p>
                      {ag.checkin_pin && ag.payment_status === "paid_held" && (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-400/50 text-amber-300 font-mono font-extrabold">
                          <Lock className="w-3.5 h-3.5" /> PIN Check-in: {ag.checkin_pin}
                        </div>
                      )}
                      {Array.isArray(ag.fotos_acompanhamento_urls) && ag.fotos_acompanhamento_urls.length > 0 && (
                        <div className="flex gap-2 overflow-x-auto no-scrollbar pt-1">
                          {ag.fotos_acompanhamento_urls.map((url: string, idx: number) => (
                            <img
                              key={idx}
                              src={url}
                              alt={`Acompanhamento ${idx + 1}`}
                              className="w-20 h-20 object-cover rounded-lg border border-zinc-700 shrink-0"
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                  {myPedidos.map((ped) => (
                    <div key={ped.id} className="rounded-xl bg-[#09090B] border border-zinc-800 p-3 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-white">Pedido Casa de Ração #{String(ped.id).slice(0, 6).toUpperCase()}</strong>
                        <span className="font-mono font-bold text-emerald-400">{formatPetBrl(ped.valor_total)}</span>
                      </div>
                      <p className="m-0 text-zinc-400">
                        {ped.modalidade_entrega} · Status: {ped.status}
                      </p>
                      {ped.checkin_pin && ped.payment_status === "paid_held" && (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-400/50 text-amber-300 font-mono font-extrabold">
                          <Lock className="w-3.5 h-3.5" /> PIN Entrega: {ped.checkin_pin}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      {/* Modal 4 Etapas de Serviços & Veterinários */}
      {modalProvider && (
        <PetServicoContratacaoModal
          open={Boolean(modalProvider)}
          userId={userId}
          provider={modalProvider}
          servicos={modalServices}
          myPets={myPets}
          onPetCreated={(newPet) => setMyPets((prev) => [newPet, ...prev])}
          onClose={() => setModalProvider(null)}
          onPaymentConfirmed={(payload) => {
            setModalProvider(null);
            setPostPayState({
              open: true,
              kind: "pet_servico",
              pin: payload.pin,
              providerName: payload.providerName,
              providerWhatsapp: payload.providerWhatsapp,
              totalAmount: payload.totalAmount,
              summaryText: payload.summaryText,
            });
            void loadAll();
          }}
        />
      )}

      {/* Modal Pós-Pagamento com PIN */}
      {postPayState && (
        <PetPostPaymentModal
          open={postPayState.open}
          kind={postPayState.kind}
          pin={postPayState.pin}
          providerName={postPayState.providerName}
          providerWhatsapp={postPayState.providerWhatsapp}
          totalAmount={postPayState.totalAmount}
          summaryText={postPayState.summaryText}
          onClose={() => setPostPayState(null)}
          onGoToOrders={() => {
            setPostPayState(null);
            setTab("meus_pets");
          }}
        />
      )}

      {/* Modal Publicar Comunidade (Adoção / Pet Perdido — R$ 0) */}
      {postModalOpen && (
        <div className="fixed inset-0 z-[85] bg-black/80 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#0D0D10] border border-zinc-800 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="m-0 text-sm font-extrabold text-white">Publicar na Comunidade Pet (Grátis)</h3>
              <button type="button" onClick={() => setPostModalOpen(false)} className="text-xs text-zinc-400">
                Fechar
              </button>
            </div>
            <select
              value={postTipo}
              onChange={(e) => setPostTipo(e.target.value as PetComunidadeTipo)}
              className="w-full px-3 py-2.5 rounded-xl bg-zinc-900 border border-zinc-700 text-xs text-white"
            >
              <option value="adocao">💚 Adoção Responsável (Proibida venda)</option>
              <option value="perdido">🚨 Pet Perdido</option>
              <option value="encontrado">✅ Pet Encontrado</option>
              <option value="campanha">📢 Campanha Local / Castração</option>
            </select>
            <input
              type="text"
              placeholder="Título *"
              value={postTitulo}
              onChange={(e) => setPostTitulo(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-zinc-900 border border-zinc-700 text-xs text-white"
            />
            <textarea
              rows={3}
              placeholder="Descreva características, local e informações importantes *"
              value={postDesc}
              onChange={(e) => setPostDesc(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-zinc-900 border border-zinc-700 text-xs text-white"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="Bairro / Praia *"
                value={postBairro}
                onChange={(e) => setPostBairro(e.target.value)}
                className="px-3 py-2.5 rounded-xl bg-zinc-900 border border-zinc-700 text-xs text-white"
              />
              <input
                type="text"
                placeholder="WhatsApp (12) 9..."
                value={postWhatsapp}
                onChange={(e) => setPostWhatsapp(e.target.value)}
                className="px-3 py-2.5 rounded-xl bg-zinc-900 border border-zinc-700 text-xs text-white"
              />
            </div>
            <label className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-zinc-900 border border-dashed border-zinc-700 text-xs text-zinc-300 cursor-pointer">
              <Camera className="w-4 h-4 text-emerald-400" />
              {uploadingPostPhoto ? "Enviando foto..." : postPhotoUrl ? "Foto anexada ✓ (trocar)" : "Anexar foto do pet (opcional)"}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleUploadPostPhoto(f);
                }}
              />
            </label>
            <button
              type="button"
              disabled={savingPost}
              onClick={handlePublishCommunity}
              className="w-full py-3 rounded-xl bg-emerald-500 text-zinc-950 font-extrabold text-xs"
            >
              {savingPost ? "Publicando..." : "Publicar Gratuitamente"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
