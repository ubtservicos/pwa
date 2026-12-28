import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  ClipboardList,
  DollarSign,
  FileSpreadsheet,
  KeyRound,
  Lock,
  MessageCircle,
  Package,
  PawPrint,
  Power,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  UploadCloud,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useActivePlatformSplit } from "@/hooks/useActivePlatformSplit";
import { grossToNetPrice, parseBrlNumberInput } from "@/lib/splitPriceCalculator";
import { SplitBrutoLiquidoInputs } from "@/components/SplitBrutoLiquidoInputs";
import { MenuSmartImportModal } from "@/components/MenuSmartImportModal";
import { ProviderKycDocumentsCard } from "@/components/provider/ProviderKycDocumentsCard";
import {
  PET_PRODUTO_CATEGORIAS,
  PET_SUBCATEGORIAS,
  PET_UFS,
  calculatePetPedidoSplit,
  formatPetBrl,
  getPetCrmvStatusBadge,
  type PetCatalogoItemRow,
  type PetServicoCatalogoRow,
  type PetSubcategoriaKey,
  type PetTipoPerfil,
  type PetTipoPessoa,
  type PrestadorPetRow,
} from "@/lib/petsCatalog";
import type { MatchedImportedMenuItem } from "@/lib/menuImportMatcher";

type ProviderPetsTab = "operacao" | "catalogo" | "perfil_crmv" | "extrato";
type ExtratoPeriod = "hoje" | "7d" | "30d" | "tudo";

async function compressDocImage(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/") || file.size <= 180 * 1024) return file;
  if (typeof document === "undefined" || typeof createImageBitmap === "undefined") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/jpeg", 0.82),
    );
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file;
  }
}

export default function PrestadorPetsPage() {
  const navigate = useNavigate();
  const { user } = useCurrentUser();
  const userId = user?.uid || "";
  const splitConfig = useActivePlatformSplit();

  const [tab, setTab] = useState<ProviderPetsTab>("operacao");
  const [loading, setLoading] = useState(true);
  const [provider, setProvider] = useState<PrestadorPetRow | null>(null);
  const [produtos, setProdutos] = useState<PetCatalogoItemRow[]>([]);
  const [servicos, setServicos] = useState<PetServicoCatalogoRow[]>([]);
  const [pedidos, setPedidos] = useState<any[]>([]);
  const [agendamentos, setAgendamentos] = useState<any[]>([]);
  const [nfseMap, setNfseMap] = useState<Record<string, { status: string; numero?: string | null }>>({});

  // Form Perfil & CRMV (CPF / CNPJ + Opção 2)
  const [tipoPessoa, setTipoPessoa] = useState<PetTipoPessoa>("PF");
  const [nomeFantasia, setNomeFantasia] = useState("");
  const [razaoSocial, setRazaoSocial] = useState("");
  const [cpf, setCpf] = useState("");
  const [cnpj, setCnpj] = useState("");
  const [bairro, setBairro] = useState("Centro");
  const [whatsapp, setWhatsapp] = useState("");
  const [descricao, setDescricao] = useState("");
  const [subcategorias, setSubcategorias] = useState<PetSubcategoriaKey[]>(["banho_tosa"]);
  const [taxaEntrega, setTaxaEntrega] = useState("10,00");
  const [ofereceTaxiDog, setOfereceTaxiDog] = useState(false);
  const [taxaTaxiDog, setTaxaTaxiDog] = useState("25,00");
  const [atendeDomicilio, setAtendeDomicilio] = useState(true);
  const [aceitaEmergencia, setAceitaEmergencia] = useState(false);
  const [crmvNumero, setCrmvNumero] = useState("");
  const [crmvUf, setCrmvUf] = useState("SP");
  const [crmvPjNumero, setCrmvPjNumero] = useState("");
  const [crmvRtNumero, setCrmvRtNumero] = useState("");
  const [crmvDocUrl, setCrmvDocUrl] = useState("");
  const [crmvSelfieUrl, setCrmvSelfieUrl] = useState("");
  const [uploadingCrmv, setUploadingCrmv] = useState<"doc" | "selfie" | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  // Novo Produto (Casa de Ração) + Importação Foto IA / Excel
  const [prodNome, setProdNome] = useState("");
  const [prodCategoria, setProdCategoria] = useState<string>(PET_PRODUTO_CATEGORIAS[0]);
  const [prodEspecie, setProdEspecie] = useState("Cães");
  const [prodPeso, setProdPeso] = useState("15kg");
  const [prodPrecoBruto, setProdPrecoBruto] = useState("149,90");
  const [prodEstoque, setProdEstoque] = useState("20");
  const [importModalOpen, setImportModalOpen] = useState(false);

  // Novo Serviço (Banho & Tosa / Dog Walker / Vet / etc.)
  const [svcSubcat, setSvcSubcat] = useState<PetSubcategoriaKey>("banho_tosa");
  const [svcNome, setSvcNome] = useState("");
  const [svcPrecoP, setSvcPrecoP] = useState("70,00");
  const [svcPrecoM, setSvcPrecoM] = useState("90,00");
  const [svcPrecoG, setSvcPrecoG] = useState("120,00");
  const [svcPrecoGG, setSvcPrecoGG] = useState("150,00");

  // PIN Validation
  const [pinDrafts, setPinDrafts] = useState<Record<string, string>>({});
  const [validatingPinId, setValidatingPinId] = useState<string | null>(null);

  // Extrato
  const [extratoPeriod, setExtratoPeriod] = useState<ExtratoPeriod>("tudo");

  const offersVet = subcategorias.includes("veterinario");

  const loadData = useCallback(async () => {
    if (!userId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const { data: prov } = await supabase
        .from("prestador_pet")
        .select("*")
        .eq("user_id", userId)
        .maybeSingle();

      const row = prov as PrestadorPetRow | null;
      setProvider(row);
      if (row) {
        setTipoPessoa((row.tipo_pessoa || "PF") as PetTipoPessoa);
        setNomeFantasia(row.nome_fantasia || "");
        setRazaoSocial(row.razao_social || "");
        setCpf(row.cpf || "");
        setCnpj(row.cnpj || "");
        setBairro(row.bairro || "Centro");
        setWhatsapp(row.whatsapp || row.telefone || "");
        setDescricao(row.descricao || "");
        setSubcategorias((row.subcategorias || []) as PetSubcategoriaKey[]);
        setTaxaEntrega(Number(row.taxa_entrega || 0).toFixed(2).replace(".", ","));
        setOfereceTaxiDog(Boolean(row.oferece_taxi_dog));
        setTaxaTaxiDog(Number(row.taxa_taxi_dog || 0).toFixed(2).replace(".", ","));
        setAtendeDomicilio(Boolean(row.atende_domicilio));
        setAceitaEmergencia(Boolean(row.aceita_emergencia));
        setCrmvNumero(row.crmv_numero || "");
        setCrmvUf(row.crmv_uf || "SP");
        setCrmvPjNumero(row.crmv_pj_numero || "");
        setCrmvRtNumero(row.crmv_rt_numero || "");
        setCrmvDocUrl(row.crmv_doc_url || "");
        setCrmvSelfieUrl(row.crmv_selfie_url || "");

        // Seleção explícita SEM checkin_pin (sigilo estrito do PIN do cliente)
        const [prodRes, svcRes, pedRes, agRes] = await Promise.all([
          supabase.from("pet_catalogo_itens").select("*").eq("prestador_pet_id", row.id).order("created_at", { ascending: false }),
          supabase.from("pet_servicos_catalogo").select("*").eq("prestador_pet_id", row.id).order("created_at", { ascending: false }),
          supabase
            .from("pet_pedidos")
            .select("id, tomador_id, prestador_id, itens, subtotal_produtos, taxa_entrega, valor_total, taxa_ubt_pct_aplicada, taxa_ubt_valor, modalidade_entrega, endereco_entrega, status, payment_status, paid_at, repasse_liberado, repasse_liberado_em, pin_attempts, pin_locked, nfse_emissao_id, fotos_acompanhamento_urls, created_at")
            .eq("prestador_id", userId)
            .order("created_at", { ascending: false }),
          supabase
            .from("pet_agendamentos")
            .select("id, tomador_id, prestador_id, subcategoria, servico_nome, pets_resumo, data_agendamento, hora_agendamento, modalidade_atendimento, endereco_atendimento, valor_total, taxa_ubt_pct_aplicada, taxa_ubt_valor, status, payment_status, paid_at, repasse_liberado, repasse_liberado_em, pin_attempts, pin_locked, nfse_emissao_id, fotos_acompanhamento_urls, created_at")
            .eq("prestador_id", userId)
            .order("created_at", { ascending: false }),
        ]);

        const pedList = Array.isArray(pedRes.data) ? pedRes.data : [];
        const agList = Array.isArray(agRes.data) ? agRes.data : [];
        setProdutos(Array.isArray(prodRes.data) ? (prodRes.data as PetCatalogoItemRow[]) : []);
        setServicos(Array.isArray(svcRes.data) ? (svcRes.data as PetServicoCatalogoRow[]) : []);
        setPedidos(pedList);
        setAgendamentos(agList);

        const allOrderIds = [...pedList.map((p: any) => p.id), ...agList.map((a: any) => a.id)].filter(Boolean);
        if (allOrderIds.length > 0) {
          const { data: nfseRows } = await supabase
            .from("nfse_emissoes")
            .select("pedido_id, status, numero_nfse")
            .in("pedido_id", allOrderIds);
          if (Array.isArray(nfseRows)) {
            const m: Record<string, { status: string; numero?: string | null }> = {};
            nfseRows.forEach((n: any) => {
              if (n?.pedido_id) m[n.pedido_id] = { status: n.status || "authorized", numero: n.numero_nfse };
            });
            setNfseMap(m);
          }
        }
      } else {
        setTab("perfil_crmv");
      }
    } catch (e) {
      console.error("[PrestadorPetsPage] Erro:", e);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const toggleSubcategoria = (key: PetSubcategoriaKey) => {
    setSubcategorias((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const handleUploadCrmvFile = async (slot: "doc" | "selfie", file: File) => {
    if (!userId) return;
    setUploadingCrmv(slot);
    try {
      const compressed = await compressDocImage(file);
      const path = `${userId}/pet_crmv_${slot}_${Date.now()}.jpg`;
      const { error } = await supabase.storage.from("kyc-documents").upload(path, compressed, { upsert: true });
      if (error) throw error;
      const { data: pub } = supabase.storage.from("kyc-documents").getPublicUrl(path);
      if (slot === "doc") setCrmvDocUrl(pub.publicUrl);
      else setCrmvSelfieUrl(pub.publicUrl);
      toast.success(slot === "doc" ? "Carteira CRMV anexada!" : "Foto segurando CRMV anexada!");
    } catch (e: any) {
      toast.error(e?.message || "Erro ao enviar documento CRMV.");
    } finally {
      setUploadingCrmv(null);
    }
  };

  const handleSaveProfile = async () => {
    if (!userId) return;
    if (!nomeFantasia.trim()) {
      toast.error("Informe o nome comercial ou seu nome profissional.");
      return;
    }
    if (subcategorias.length === 0) {
      toast.error("Selecione ao menos uma subcategoria Pet.");
      return;
    }
    if (tipoPessoa === "PJ" && !cnpj.replace(/\D/g, "")) {
      toast.error("Informe o CNPJ do estabelecimento.");
      return;
    }
    if (offersVet) {
      if (!crmvNumero.trim() || !crmvUf.trim()) {
        toast.error("Para atuar como Veterinário, informe o número e UF do CRMV.");
        return;
      }
      if (!crmvDocUrl || !crmvSelfieUrl) {
        toast.error("Envie a Carteira do CRMV e a Foto segurando o documento para validação da UBT.");
        return;
      }
    }

    setSavingProfile(true);
    try {
      const resolvedTipoPerfil: PetTipoPerfil =
        subcategorias.length === 1 && subcategorias[0] === "veterinario"
          ? "veterinario"
          : subcategorias.includes("casa_racao") && tipoPessoa === "PJ"
            ? "casa_racao_pj"
            : tipoPessoa === "PJ"
              ? "petshop_pj"
              : "servico_pf";

      const nextCrmvStatus = offersVet
        ? provider?.crmv_status === "approved" &&
          provider.crmv_numero === crmvNumero.trim() &&
          provider.crmv_uf === crmvUf.trim() &&
          provider.crmv_doc_url === crmvDocUrl
          ? "approved"
          : "pending"
        : "not_applicable";

      const payload: Record<string, any> = {
        user_id: userId,
        nome_fantasia: nomeFantasia.trim(),
        razao_social: tipoPessoa === "PJ" ? razaoSocial.trim() || nomeFantasia.trim() : null,
        tipo_pessoa: tipoPessoa,
        tipo_perfil: resolvedTipoPerfil,
        subcategorias,
        cpf: cpf.trim() || null,
        cnpj: tipoPessoa === "PJ" ? cnpj.trim() : null,
        bairro: bairro.trim() || "Centro",
        whatsapp: whatsapp.trim() || null,
        telefone: whatsapp.trim() || null,
        descricao: descricao.trim() || null,
        taxa_entrega: Math.max(0, parseBrlNumberInput(taxaEntrega) || 0),
        oferece_taxi_dog: ofereceTaxiDog,
        taxa_taxi_dog: Math.max(0, parseBrlNumberInput(taxaTaxiDog) || 0),
        atende_domicilio: atendeDomicilio,
        aceita_emergencia: aceitaEmergencia,
        ativo: true,
        crmv_numero: offersVet ? crmvNumero.trim() : null,
        crmv_uf: offersVet ? crmvUf.trim().toUpperCase() : null,
        crmv_pj_numero: offersVet && tipoPessoa === "PJ" ? crmvPjNumero.trim() || null : null,
        crmv_rt_numero: offersVet && tipoPessoa === "PJ" ? crmvRtNumero.trim() || null : null,
        crmv_doc_url: offersVet ? crmvDocUrl : null,
        crmv_selfie_url: offersVet ? crmvSelfieUrl : null,
        crmv_status: nextCrmvStatus,
      };

      if (provider?.id) {
        const { error } = await supabase.from("prestador_pet").update(payload).eq("id", provider.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("prestador_pet").insert({ ...payload, is_online: true });
        if (error) throw error;
      }

      if (offersVet) {
        await supabase.from("kyc_profiles").upsert(
          {
            user_id: userId,
            crmv_numero: crmvNumero.trim(),
            crmv_uf: crmvUf.trim().toUpperCase(),
            crmv_doc_url: crmvDocUrl,
            crmv_status: nextCrmvStatus,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id" },
        );
      }

      toast.success(
        offersVet && nextCrmvStatus !== "approved"
          ? "Perfil salvo! Subcategorias comuns já estão liberadas; o módulo Veterinário aguarda aprovação do CRMV pela UBT."
          : "Perfil Pet salvo e liberado para atendimento imediato!",
      );
      await loadData();
      setTab("operacao");
    } catch (e: any) {
      toast.error(e?.message || "Erro ao salvar perfil Pet.");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleToggleOnline = async () => {
    if (!provider) return;
    if (["blocked", "banned", "suspended", "inactive"].includes(String(user?.status || "").toLowerCase())) {
      toast.error("Sua conta está temporariamente suspensa pela administração da UBT.");
      return;
    }
    const next = !provider.is_online;
    const { error } = await supabase.from("prestador_pet").update({ is_online: next }).eq("id", provider.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    setProvider({ ...provider, is_online: next });
    toast.success(next ? "Você está ONLINE na vitrine UBT Pets!" : "Você ficou offline.");
  };

  const handleAddProduto = async () => {
    if (!provider || !prodNome.trim()) {
      toast.error("Informe o nome do produto.");
      return;
    }
    const price = parseBrlNumberInput(prodPrecoBruto);
    if (!Number.isFinite(price) || price <= 0) {
      toast.error("Informe um preço bruto válido.");
      return;
    }
    const { error } = await supabase.from("pet_catalogo_itens").insert({
      prestador_pet_id: provider.id,
      user_id: userId,
      nome: prodNome.trim(),
      categoria: prodCategoria,
      especie_alvo: prodEspecie,
      peso_volume: prodPeso.trim() || null,
      preco_bruto: price,
      estoque: Math.max(0, Number.parseInt(prodEstoque, 10) || 10),
      ativo: true,
    });
    if (error) {
      toast.error(error.message);
      return;
    }
    setProdNome("");
    toast.success("Produto adicionado ao catálogo Pet!");
    void loadData();
  };

  const handleSmartImportApply = async (items: MatchedImportedMenuItem[]) => {
    if (!provider) return { matchedSaved: 0, newSaved: 0 };
    const rows = items.map((it) => ({
      prestador_pet_id: provider.id,
      user_id: userId,
      nome: it.nome,
      categoria: it.categoria || "Ração Seca",
      especie_alvo: "Cães",
      peso_volume: it.volume || null,
      descricao: it.descricao || null,
      preco_bruto: Number(it.preco_unico ?? 0),
      estoque: 15,
      ativo: true,
    }));
    const { error } = await supabase.from("pet_catalogo_itens").insert(rows);
    if (error) throw error;
    void loadData();
    return { matchedSaved: 0, newSaved: rows.length };
  };

  const handleAddServico = async () => {
    if (!provider || !svcNome.trim()) {
      toast.error("Informe o nome do serviço.");
      return;
    }
    const { error } = await supabase.from("pet_servicos_catalogo").insert({
      prestador_pet_id: provider.id,
      user_id: userId,
      subcategoria: svcSubcat,
      nome: svcNome.trim(),
      preco_porte_p: Math.max(0, parseBrlNumberInput(svcPrecoP) || 0),
      preco_porte_m: Math.max(0, parseBrlNumberInput(svcPrecoM) || 0),
      preco_porte_g: Math.max(0, parseBrlNumberInput(svcPrecoG) || 0),
      preco_porte_gg: Math.max(0, parseBrlNumberInput(svcPrecoGG) || 0),
      atende_domicilio: atendeDomicilio,
      atende_unidade: true,
      ativo: true,
    });
    if (error) {
      toast.error(error.message);
      return;
    }
    setSvcNome("");
    toast.success("Serviço cadastrado com precificação por porte!");
    void loadData();
  };

  const handleConfirmPin = async (kind: "pet_pedido" | "pet_servico", id: string) => {
    const pin = String(pinDrafts[id] || "").replace(/\D/g, "");
    if (pin.length !== 4) {
      toast.error("Digite os 4 dígitos do PIN fornecido pelo cliente.");
      return;
    }
    setValidatingPinId(id);
    try {
      const rpcName =
        kind === "pet_pedido"
          ? "confirm_pet_pedido_pin_and_release_escrow"
          : "confirm_pet_agendamento_pin_and_release_escrow";
      const params =
        kind === "pet_pedido"
          ? { p_pedido_id: id, p_pin: pin }
          : { p_agendamento_id: id, p_pin: pin };
      const { data, error } = await supabase.rpc(rpcName, params);
      if (error) throw error;
      if (!data?.ok) {
        toast.error(data?.message || "PIN incorreto.");
        return;
      }
      toast.success("✅ PIN validado! Repasse liberado e NFS-e despachada.");
      // Despacho automático não-bloqueante da NFS-e após liberação do escrow
      Promise.resolve(
        supabase.functions.invoke("nfse-order-dispatch", {
          body: { categoria: kind, pedido_id: id },
        }),
      ).catch(() => {});
      setPinDrafts((prev) => ({ ...prev, [id]: "" }));
      void loadData();
    } catch (e: any) {
      toast.error(e?.message || "Falha ao validar PIN.");
    } finally {
      setValidatingPinId(null);
    }
  };

  const handleUploadFollowupPhoto = async (kind: "pet_pedido" | "pet_servico", id: string, currentUrls: string[], file: File) => {
    if (!userId) return;
    try {
      const compressed = await compressDocImage(file);
      const path = `${userId}/acompanhamento_${id}_${Date.now()}.jpg`;
      const { error } = await supabase.storage.from("pets-media").upload(path, compressed, { upsert: true });
      if (error) throw error;
      const { data: pub } = supabase.storage.from("pets-media").getPublicUrl(path);
      const table = kind === "pet_pedido" ? "pet_pedidos" : "pet_agendamentos";
      const nextUrls = [...(Array.isArray(currentUrls) ? currentUrls : []), pub.publicUrl];
      await supabase.from(table).update({ fotos_acompanhamento_urls: nextUrls }).eq("id", id);
      toast.success("Foto de acompanhamento enviada ao tutor!");
      void loadData();
    } catch (e: any) {
      toast.error(e?.message || "Não foi possível enviar a foto.");
    }
  };

  // Extrato Financeiro unificado (Pedidos + Agendamentos)
  const extratoRows = useMemo(() => {
    const nowMs = Date.now();
    const list = [
      ...pedidos.map((p) => {
        const calc = calculatePetPedidoSplit(
          Number(p.subtotal_produtos || p.valor_total || 0),
          Number(p.taxa_entrega || 0),
          Number(p.taxa_ubt_pct_aplicada ?? splitConfig.ubtTotalFeePercent),
        );
        return {
          id: p.id,
          kind: "pet_pedido" as const,
          label: `Pedido Rações #${String(p.id).slice(0, 6).toUpperCase()}`,
          dateIso: p.paid_at || p.created_at,
          bruto: Number(p.valor_total || 0),
          liquido: calc.providerNetAmount,
          paymentStatus: p.payment_status,
          repasseLiberado: Boolean(p.repasse_liberado),
        };
      }),
      ...agendamentos.map((a) => ({
        id: a.id,
        kind: "pet_servico" as const,
        label: a.servico_nome || "Serviço Pet",
        dateIso: a.paid_at || a.created_at,
        bruto: Number(a.valor_total || 0),
        liquido: grossToNetPrice(
          Number(a.valor_total || 0),
          Number(a.taxa_ubt_pct_aplicada ?? splitConfig.ubtTotalFeePercent),
        ),
        paymentStatus: a.payment_status,
        repasseLiberado: Boolean(a.repasse_liberado),
      })),
    ].filter((r) => ["paid", "paid_held"].includes(String(r.paymentStatus || "").toLowerCase()));

    return list
      .filter((r) => {
        if (extratoPeriod === "tudo") return true;
        const diffDays = (nowMs - new Date(r.dateIso).getTime()) / 86_400_000;
        if (extratoPeriod === "hoje") return diffDays <= 1;
        if (extratoPeriod === "7d") return diffDays <= 7;
        return diffDays <= 30;
      })
      .sort((a, b) => new Date(b.dateIso).getTime() - new Date(a.dateIso).getTime());
  }, [pedidos, agendamentos, extratoPeriod, splitConfig.ubtTotalFeePercent]);

  const extratoKpis = useMemo(() => {
    return extratoRows.reduce(
      (acc, r) => {
        acc.bruto += r.bruto;
        if (r.repasseLiberado) acc.liberado += r.liquido;
        else acc.retido += r.liquido;
        return acc;
      },
      { bruto: 0, liberado: 0, retido: 0 },
    );
  }, [extratoRows]);

  const crmvBadge = provider ? getPetCrmvStatusBadge(provider.crmv_status) : null;

  return (
    <div className="min-h-screen bg-[#09090B] text-white pb-28">
      <header className="sticky top-0 z-30 bg-[#09090B]/95 backdrop-blur border-b border-zinc-800 px-4 py-3">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => navigate("/app/prestador/home")}
              aria-label="Voltar"
              className="w-9 h-9 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-300"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="m-0 text-base font-extrabold text-white flex items-center gap-1.5">
                <PawPrint className="w-4 h-4 text-emerald-400" /> Painel Prestador Pets
              </h1>
              <p className="m-0 text-[11px] text-zinc-400 truncate">
                {provider?.nome_fantasia || "Configure seu perfil CPF ou CNPJ"}
              </p>
            </div>
          </div>

          {provider && (
            <button
              type="button"
              data-testid="prestador-pets-online-toggle"
              onClick={handleToggleOnline}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-extrabold border ${
                provider.is_online
                  ? "bg-emerald-500/20 border-emerald-400 text-emerald-300"
                  : "bg-zinc-900 border-zinc-700 text-zinc-400"
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              {provider.is_online ? "Online" : "Offline"}
            </button>
          )}
        </div>

        <div className="max-w-3xl mx-auto mt-3 flex gap-2 overflow-x-auto no-scrollbar">
          {(
            [
              { id: "operacao", label: "Operação & PIN", Icon: KeyRound },
              { id: "catalogo", label: "Catálogo & Serviços", Icon: Package },
              { id: "perfil_crmv", label: "Perfil, Docs & CRMV", Icon: Stethoscope },
              { id: "extrato", label: "Extrato Financeiro", Icon: DollarSign },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              data-testid={`prestador-pets-tab-${id}`}
              onClick={() => setTab(id)}
              className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-extrabold border ${
                tab === id
                  ? "bg-amber-400 border-amber-300 text-zinc-950"
                  : "bg-zinc-900 border-zinc-800 text-zinc-300"
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {label}
            </button>
          ))}
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 pt-4 space-y-4">
        {/* Banner Opção 2 CRMV quando Veterinário ainda aguarda validação */}
        {provider && offersVet && provider.crmv_status !== "approved" && (
          <div
            data-testid="prestador-pets-crmv-pending-banner"
            className="rounded-2xl bg-amber-500/15 border border-amber-400/50 p-3.5 flex items-start gap-2.5 text-xs text-amber-200"
          >
            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <strong className="text-white">
                {crmvBadge?.label || "CRMV em análise pela UBT"}
              </strong>
              <p className="m-0 mt-0.5 text-zinc-300">
                O módulo <strong>Veterinário &amp; Vacinação</strong> fica travado até aprovação do
                CRMV pelo Admin da UBT. Suas demais subcategorias (Ração, Banho &amp; Tosa, Dog
                Walker, Hotel) já operam normalmente.
              </p>
              {provider.crmv_motivo_rejeicao && (
                <p className="m-0 mt-1 text-red-300 font-bold">
                  Motivo: {provider.crmv_motivo_rejeicao}
                </p>
              )}
            </div>
          </div>
        )}

        {loading && <div className="text-center py-10 text-xs text-zinc-400">Carregando painel Pet...</div>}

        {/* ABA 1: OPERAÇÃO & VALIDAÇÃO PIN */}
        {!loading && tab === "operacao" && (
          <div className="space-y-4" data-testid="prestador-pets-operacao-panel">
            <h2 className="m-0 text-sm font-extrabold text-white flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-emerald-400" />
              Agendamentos & Pedidos (Validação PIN 4 Dígitos)
            </h2>

            {agendamentos.length === 0 && pedidos.length === 0 ? (
              <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 text-center text-xs text-zinc-400">
                Nenhum pedido ou agendamento recebido ainda.
              </div>
            ) : (
              <div className="space-y-3">
                {agendamentos.map((ag) => (
                  <div key={ag.id} className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="m-0 text-sm font-extrabold text-white">{ag.servico_nome}</p>
                        <p className="m-0 text-xs text-zinc-400">
                          {ag.data_agendamento} às {ag.hora_agendamento} · {ag.modalidade_atendimento}
                        </p>
                      </div>
                      <span className="font-mono text-sm font-black text-emerald-400">
                        {formatPetBrl(ag.valor_total)}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap text-[11px]">
                      {ag.repasse_liberado ? (
                        <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 font-bold">
                          ✅ Liberado
                        </span>
                      ) : ag.payment_status === "paid_held" ? (
                        <span className="px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300 font-bold">
                          🔒 Retido (PIN Check-in)
                        </span>
                      ) : (
                        <span className="px-2.5 py-1 rounded-full bg-zinc-800 text-zinc-300 font-bold">
                          Aguardando pagamento
                        </span>
                      )}

                      <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-700 text-zinc-200 cursor-pointer">
                        <Camera className="w-3 h-3 text-emerald-400" /> Enviar foto ao tutor
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void handleUploadFollowupPhoto("pet_servico", ag.id, ag.fotos_acompanhamento_urls, f);
                          }}
                        />
                      </label>
                    </div>

                    {ag.payment_status === "paid_held" && !ag.repasse_liberado && (
                      <div className="flex gap-2">
                        <input
                          type="text"
                          maxLength={4}
                          inputMode="numeric"
                          data-testid={`prestador-pet-pin-input-${ag.id}`}
                          placeholder="PIN 4 dígitos"
                          value={pinDrafts[ag.id] || ""}
                          onChange={(e) =>
                            setPinDrafts((prev) => ({
                              ...prev,
                              [ag.id]: e.target.value.replace(/\D/g, "").slice(0, 4),
                            }))
                          }
                          className="w-32 px-3 py-2 rounded-xl bg-[#09090B] border border-amber-400/50 text-center font-mono font-bold text-white"
                        />
                        <button
                          type="button"
                          data-testid={`prestador-pet-pin-confirm-${ag.id}`}
                          disabled={validatingPinId === ag.id}
                          onClick={() => handleConfirmPin("pet_servico", ag.id)}
                          className="flex-1 py-2 rounded-xl bg-emerald-500 text-zinc-950 font-extrabold text-xs"
                        >
                          {validatingPinId === ag.id ? "Validando..." : "Validar PIN & Liberar Repasse"}
                        </button>
                      </div>
                    )}
                  </div>
                ))}

                {pedidos.map((ped) => (
                  <div key={ped.id} className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="m-0 text-sm font-extrabold text-white">
                          Pedido Rações #{String(ped.id).slice(0, 6).toUpperCase()}
                        </p>
                        <p className="m-0 text-xs text-zinc-400">
                          {ped.modalidade_entrega} · Frete 100% loja: {formatPetBrl(ped.taxa_entrega)}
                        </p>
                      </div>
                      <span className="font-mono text-sm font-black text-emerald-400">
                        {formatPetBrl(ped.valor_total)}
                      </span>
                    </div>

                    {ped.payment_status === "paid_held" && !ped.repasse_liberado && (
                      <div className="flex gap-2">
                        <input
                          type="text"
                          maxLength={4}
                          inputMode="numeric"
                          placeholder="PIN entrega"
                          value={pinDrafts[ped.id] || ""}
                          onChange={(e) =>
                            setPinDrafts((prev) => ({
                              ...prev,
                              [ped.id]: e.target.value.replace(/\D/g, "").slice(0, 4),
                            }))
                          }
                          className="w-32 px-3 py-2 rounded-xl bg-[#09090B] border border-amber-400/50 text-center font-mono font-bold text-white"
                        />
                        <button
                          type="button"
                          disabled={validatingPinId === ped.id}
                          onClick={() => handleConfirmPin("pet_pedido", ped.id)}
                          className="flex-1 py-2 rounded-xl bg-emerald-500 text-zinc-950 font-extrabold text-xs"
                        >
                          {validatingPinId === ped.id ? "Validando..." : "Confirmar Entrega (PIN)"}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ABA 2: CATÁLOGO DE RAÇÕES (BRUTO↔LÍQUIDO + FOTO IA/EXCEL) & SERVIÇOS */}
        {!loading && tab === "catalogo" && (
          <div className="space-y-5" data-testid="prestador-pets-catalogo-panel">
            {/* Casas de Ração / Produtos */}
            <section className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h2 className="m-0 text-sm font-extrabold text-white flex items-center gap-2">
                  <Package className="w-4 h-4 text-amber-400" /> Catálogo de Rações & Produtos
                </h2>
                <button
                  type="button"
                  data-testid="prestador-pets-smart-import-btn"
                  onClick={() => setImportModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-400/50 text-emerald-300 text-xs font-extrabold"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" /> Importar Foto IA / Excel
                </button>
              </div>

              <input
                type="text"
                placeholder="Nome do produto (ex.: Ração Golden 15kg)"
                value={prodNome}
                onChange={(e) => setProdNome(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white"
              />
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={prodCategoria}
                  onChange={(e) => setProdCategoria(e.target.value)}
                  className="px-2.5 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white"
                >
                  {PET_PRODUTO_CATEGORIAS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  placeholder="Espécie"
                  value={prodEspecie}
                  onChange={(e) => setProdEspecie(e.target.value)}
                  className="px-2.5 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white"
                />
                <input
                  type="text"
                  placeholder="Peso (15kg)"
                  value={prodPeso}
                  onChange={(e) => setProdPeso(e.target.value)}
                  className="px-2.5 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white"
                />
              </div>

              <SplitBrutoLiquidoInputs
                grossValue={prodPrecoBruto}
                onGrossChange={setProdPrecoBruto}
                grossInputTestId="pet-prod-preco-bruto"
                netInputTestId="pet-prod-preco-liquido"
              />

              <button
                type="button"
                onClick={handleAddProduto}
                className="w-full py-2.5 rounded-xl bg-amber-400 text-zinc-950 font-extrabold text-xs"
              >
                + Adicionar Produto (Frete 100% da loja)
              </button>

              {produtos.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-zinc-800">
                  {produtos.map((p) => (
                    <div key={p.id} className="flex items-center justify-between text-xs bg-[#09090B] p-2.5 rounded-xl border border-zinc-800">
                      <span className="font-bold text-white truncate">{p.nome}</span>
                      <span className="font-mono text-emerald-400 font-bold shrink-0">
                        {formatPetBrl(p.preco_bruto)} (Líq. {formatPetBrl(grossToNetPrice(p.preco_bruto, splitConfig.ubtTotalFeePercent))})
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Serviços & Consultas por Porte */}
            <section className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3">
              <h2 className="m-0 text-sm font-extrabold text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-400" /> Serviços & Consultas (Bruto ↔ Líquido 82,50%)
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  value={svcSubcat}
                  onChange={(e) => setSvcSubcat(e.target.value as PetSubcategoriaKey)}
                  className="px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white"
                >
                  {PET_SUBCATEGORIAS.filter((s) => s.key !== "casa_racao").map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.emoji} {s.label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  placeholder="Nome do serviço (ex.: Banho & Tosa Higiênica)"
                  value={svcNome}
                  onChange={(e) => setSvcNome(e.target.value)}
                  className="px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white"
                />
              </div>

              <SplitBrutoLiquidoInputs
                grossValue={svcPrecoP}
                onGrossChange={setSvcPrecoP}
                grossLabel="Porte P — Bruto (Cliente)"
                netLabel="Porte P — Líquido (82,50%)"
                grossInputTestId="pet-svc-porte-p-bruto"
                netInputTestId="pet-svc-porte-p-liquido"
                compact
              />
              <div className="grid grid-cols-3 gap-2">
                <label className="text-[11px] text-zinc-400 space-y-1">
                  <span>Porte M (R$)</span>
                  <input
                    type="text"
                    value={svcPrecoM}
                    onChange={(e) => setSvcPrecoM(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white"
                  />
                </label>
                <label className="text-[11px] text-zinc-400 space-y-1">
                  <span>Porte G (R$)</span>
                  <input
                    type="text"
                    value={svcPrecoG}
                    onChange={(e) => setSvcPrecoG(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white"
                  />
                </label>
                <label className="text-[11px] text-zinc-400 space-y-1">
                  <span>Porte GG (R$)</span>
                  <input
                    type="text"
                    value={svcPrecoGG}
                    onChange={(e) => setSvcPrecoGG(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white"
                  />
                </label>
              </div>

              <button
                type="button"
                onClick={handleAddServico}
                className="w-full py-2.5 rounded-xl bg-emerald-500 text-zinc-950 font-extrabold text-xs"
              >
                + Salvar Serviço no Catálogo
              </button>

              {servicos.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-zinc-800">
                  {servicos.map((s) => (
                    <div key={s.id} className="flex items-center justify-between text-xs bg-[#09090B] p-2.5 rounded-xl border border-zinc-800">
                      <span className="font-bold text-white">{s.nome}</span>
                      <span className="font-mono text-zinc-300">
                        P {formatPetBrl(s.preco_porte_p)} · M {formatPetBrl(s.preco_porte_m)} · G {formatPetBrl(s.preco_porte_g)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* ABA 3: PERFIL CPF/CNPJ + CRMV (OPÇÃO 2) + DOCS OPCIONAIS */}
        {!loading && tab === "perfil_crmv" && (
          <div className="space-y-4" data-testid="prestador-pets-perfil-panel">
            <section className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-3">
              <h2 className="m-0 text-sm font-extrabold text-white">Cadastro & Subcategorias (PF ou PJ)</h2>

              <div className="grid grid-cols-2 gap-2">
                {(["PF", "PJ"] as const).map((tp) => (
                  <button
                    key={tp}
                    type="button"
                    data-testid={`prestador-pets-tipo-${tp}`}
                    onClick={() => setTipoPessoa(tp)}
                    className={`py-2.5 rounded-xl border text-xs font-extrabold ${
                      tipoPessoa === tp
                        ? "bg-amber-400 border-amber-300 text-zinc-950"
                        : "bg-zinc-900 border-zinc-800 text-zinc-300"
                    }`}
                  >
                    {tp === "PF" ? "Autônomo (CPF)" : "Estabelecimento / Clínica (CNPJ)"}
                  </button>
                ))}
              </div>

              <input
                type="text"
                data-testid="prestador-pets-nome-input"
                placeholder={tipoPessoa === "PJ" ? "Nome Fantasia da Loja / Clínica *" : "Seu nome profissional *"}
                value={nomeFantasia}
                onChange={(e) => setNomeFantasia(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {tipoPessoa === "PJ" ? (
                  <>
                    <input
                      type="text"
                      placeholder="Razão Social"
                      value={razaoSocial}
                      onChange={(e) => setRazaoSocial(e.target.value)}
                      className="px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white"
                    />
                    <input
                      type="text"
                      placeholder="CNPJ *"
                      value={cnpj}
                      onChange={(e) => setCnpj(e.target.value)}
                      className="px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white"
                    />
                  </>
                ) : (
                  <input
                    type="text"
                    placeholder="CPF"
                    value={cpf}
                    onChange={(e) => setCpf(e.target.value)}
                    className="px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white"
                  />
                )}
                <input
                  type="text"
                  placeholder="Bairro em Ubatuba"
                  value={bairro}
                  onChange={(e) => setBairro(e.target.value)}
                  className="px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white"
                />
                <input
                  type="text"
                  placeholder="WhatsApp (12) 9..."
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  className="px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white"
                />
              </div>

              <div className="space-y-1.5">
                <p className="m-0 text-xs font-bold text-zinc-300">Subcategorias que você atende:</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {PET_SUBCATEGORIAS.map((sub) => {
                    const checked = subcategorias.includes(sub.key);
                    return (
                      <button
                        key={sub.key}
                        type="button"
                        data-testid={`prestador-pets-subcat-${sub.key}`}
                        onClick={() => toggleSubcategoria(sub.key)}
                        className={`px-3 py-2 rounded-xl border text-left text-xs font-bold flex items-center justify-between ${
                          checked
                            ? "bg-emerald-500/15 border-emerald-400 text-white"
                            : "bg-[#09090B] border-zinc-800 text-zinc-400"
                        }`}
                      >
                        <span>
                          {sub.emoji} {sub.label}
                        </span>
                        {sub.requiresCrmv && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                            CRMV
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* BLOCO EXCLUSIVO CRMV (OPÇÃO 2) */}
              {offersVet && (
                <div
                  data-testid="prestador-pets-crmv-section"
                  className="rounded-2xl bg-amber-500/10 border border-amber-400/50 p-3.5 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="m-0 text-xs font-extrabold text-amber-300 flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4" /> Validação Obrigatória de CRMV (Veterinário)
                    </h3>
                    {crmvBadge && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-zinc-900 text-amber-200">
                        {crmvBadge.label}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      data-testid="prestador-pets-crmv-numero"
                      placeholder="Número CRMV *"
                      value={crmvNumero}
                      onChange={(e) => setCrmvNumero(e.target.value)}
                      className="px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white"
                    />
                    <select
                      data-testid="prestador-pets-crmv-uf"
                      value={crmvUf}
                      onChange={(e) => setCrmvUf(e.target.value)}
                      className="px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white"
                    >
                      {PET_UFS.map((uf) => (
                        <option key={uf} value={uf}>
                          CRMV-{uf}
                        </option>
                      ))}
                    </select>
                  </div>
                  {tipoPessoa === "PJ" && (
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        placeholder="CRMV-PJ da Clínica"
                        value={crmvPjNumero}
                        onChange={(e) => setCrmvPjNumero(e.target.value)}
                        className="px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white"
                      />
                      <input
                        type="text"
                        placeholder="CRMV do Responsável Técnico (RT)"
                        value={crmvRtNumero}
                        onChange={(e) => setCrmvRtNumero(e.target.value)}
                        className="px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white"
                      />
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <label className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-[#09090B] border border-dashed border-amber-400/50 text-xs text-amber-200 cursor-pointer">
                      <UploadCloud className="w-4 h-4" />
                      {uploadingCrmv === "doc"
                        ? "Enviando..."
                        : crmvDocUrl
                          ? "Carteira CRMV anexada ✓"
                          : "Enviar Carteira CRMV *"}
                      <input
                        type="file"
                        accept="image/*,application/pdf"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleUploadCrmvFile("doc", f);
                        }}
                      />
                    </label>
                    <label className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-[#09090B] border border-dashed border-amber-400/50 text-xs text-amber-200 cursor-pointer">
                      <Camera className="w-4 h-4" />
                      {uploadingCrmv === "selfie"
                        ? "Enviando..."
                        : crmvSelfieUrl
                          ? "Selfie com CRMV anexada ✓"
                          : "Foto segurando CRMV *"}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleUploadCrmvFile("selfie", f);
                        }}
                      />
                    </label>
                  </div>
                </div>
              )}

              <button
                type="button"
                data-testid="prestador-pets-save-profile-btn"
                disabled={savingProfile}
                onClick={handleSaveProfile}
                className="w-full py-3 rounded-xl bg-emerald-500 text-zinc-950 font-extrabold text-xs"
              >
                {savingProfile ? "Salvando..." : "Salvar Perfil Pet"}
              </button>
            </section>

            {/* Docs Opcionais Simplificados (CNH + Selfie segurando CNH) */}
            {userId && <ProviderKycDocumentsCard userId={userId} category="pets" />}
          </div>
        )}

        {/* ABA 4: EXTRATO FINANCEIRO (SEM SELECIONAR checkin_pin) */}
        {!loading && tab === "extrato" && (
          <div className="space-y-4" data-testid="prestador-pets-extrato-panel">
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
              {(
                [
                  { k: "hoje", l: "Hoje" },
                  { k: "7d", l: "7 dias" },
                  { k: "30d", l: "30 dias" },
                  { k: "tudo", l: "Tudo" },
                ] as const
              ).map((p) => (
                <button
                  key={p.k}
                  type="button"
                  onClick={() => setExtratoPeriod(p.k)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border ${
                    extratoPeriod === p.k
                      ? "bg-amber-400 border-amber-300 text-zinc-950"
                      : "bg-zinc-900 border-zinc-800 text-zinc-300"
                  }`}
                >
                  {p.l}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-3">
                <p className="m-0 text-[10px] text-zinc-400 uppercase font-bold">Bruto</p>
                <p className="m-0 mt-1 text-sm font-mono font-black text-white">{formatPetBrl(extratoKpis.bruto)}</p>
              </div>
              <div className="rounded-2xl bg-[#121215] border border-emerald-500/30 p-3">
                <p className="m-0 text-[10px] text-emerald-300 uppercase font-bold">✅ Liberado</p>
                <p className="m-0 mt-1 text-sm font-mono font-black text-emerald-400">{formatPetBrl(extratoKpis.liberado)}</p>
              </div>
              <div className="rounded-2xl bg-[#121215] border border-amber-400/30 p-3">
                <p className="m-0 text-[10px] text-amber-300 uppercase font-bold">🔒 Retido (PIN)</p>
                <p className="m-0 mt-1 text-sm font-mono font-black text-amber-300">{formatPetBrl(extratoKpis.retido)}</p>
              </div>
            </div>

            <div className="space-y-2">
              {extratoRows.length === 0 ? (
                <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 text-center text-xs text-zinc-400">
                  Nenhuma movimentação financeira no período selecionado.
                </div>
              ) : (
                extratoRows.map((row) => {
                  const nfse = nfseMap[row.id];
                  const waHref = `https://wa.me/?text=${encodeURIComponent(
                    `Recibo UBT Pets · ${row.label} · Bruto ${formatPetBrl(row.bruto)} · Líquido ${formatPetBrl(row.liquido)}`,
                  )}`;
                  return (
                    <div key={row.id} className="rounded-2xl bg-[#121215] border border-zinc-800 p-3.5 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="m-0 font-extrabold text-white truncate">{row.label}</p>
                        <p className="m-0 text-[11px] text-zinc-400">
                          {row.repasseLiberado ? "✅ Liberado" : "🔒 Retido (PIN)"}
                          {nfse ? ` · NFS-e ${nfse.numero || nfse.status}` : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right">
                          <p className="m-0 font-mono font-black text-emerald-400">{formatPetBrl(row.liquido)}</p>
                          <p className="m-0 text-[10px] text-zinc-400">Bruto {formatPetBrl(row.bruto)}</p>
                        </div>
                        <a
                          href={waHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label="Compartilhar recibo no WhatsApp"
                          className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-300"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </main>

      <MenuSmartImportModal
        open={importModalOpen}
        vertical="pets"
        defaultCatalog={[]}
        onClose={() => setImportModalOpen(false)}
        onApplyImport={handleSmartImportApply}
      />
    </div>
  );
}
