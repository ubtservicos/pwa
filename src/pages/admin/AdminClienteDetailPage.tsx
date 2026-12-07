import { useState, useEffect, useMemo } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Mail,
  Phone,
  Calendar,
  Shield,
  CreditCard,
  Copy,
  Check,
  MapPin,
  Building2,
  Waves,
  Home,
  Loader2,
  Users,
  Handshake,
  Ban,
  ShieldCheck,
  Trash2,
  MessageCircle,
  KeyRound,
  Link2,
  AtSign,
  History,
  CheckCircle2,
  AlertCircle,
  Car,
  Bike,
  ShoppingBag,
  Sparkles,
  Edit3,
  Save,
  X,
} from "lucide-react";
import { Card, Avatar, Pill, KYC_PILL } from "@/components/admin/ui";
import { useAdminToast } from "@/components/admin/AdminToast";
import { useAccessContext } from "@/hooks/useAccessContext";
import AdminPixQuickEditor from "@/components/admin/AdminPixQuickEditor";
import {
  DeleteClientAlertModal,
  BlockClientModal,
  WhatsAppClientModal,
  ClientHistoryModal,
  isUserBlockedActive,
  formatBlockedSummary,
  type AdminActionClientTarget,
} from "@/components/admin/AdminClienteActionsModals";
import { supabase } from "@/lib/supabase";
import { syncAdminUserEmail } from "@/lib/adminEmailSync";
import { getAppOrigin } from "@/lib/appUrl";
import { buildReferralLink, normalizeReferralSlug } from "@/lib/referralLink";
import { maskCPF, generateReferralSlug } from "@/utils/masks";
import {
  KYC_CATEGORY_LABELS,
  type KycCategoryKey,
} from "@/components/kyc/ProviderKycWizardModal";
import { ProviderKycDossierView } from "@/components/kyc/ProviderKycDossierView";

const MONTHS = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

interface ApadrinhadoItem {
  id: string;
  nome: string;
  tipo_cadastro: string;
  status: string;
  cadastro_completo: boolean;
  criado_em: string;
}

const getBirthMonth = (id: string, dataNascimento?: string | null) => {
  if (dataNascimento) {
    const parsed = new Date(dataNascimento);
    if (Number.isFinite(parsed.getTime())) {
      return parsed.getUTCMonth() + 1;
    }
  }
  let sum = 0;
  for (let i = 0; i < id.length; i++) sum += id.charCodeAt(i);
  return (sum % 12) + 1;
};

interface MpAccountInfo {
  id: string;
  mercado_pago_user_id: string | null;
  connected_at: string | null;
  ambiente: string | null;
  token_expiration: string | null;
}

export function formatPixTypeLabel(rawType?: string | null): string {
  const norm = String(rawType || "").toLowerCase().trim();
  if (norm === "aleatoria" || norm === "aleatória" || norm === "evp" || norm === "random") {
    return "ALEATÓRIA (EVP)";
  }
  if (norm === "cpf") return "CPF";
  if (norm === "cnpj") return "CNPJ";
  if (norm === "email" || norm === "e-mail") return "E-MAIL";
  if (norm === "telefone" || norm === "phone" || norm === "celular") return "TELEFONE";
  return norm ? norm.toUpperCase() : "NÃO INFORMADO";
}

export default function AdminClienteDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const toast = useAdminToast();
  const { context: accessCtx } = useAccessContext();
  const isSuperAdmin = accessCtx?.global_role === "super_admin";

  const [dbUser, setDbUser] = useState<any | null>(null);
  const [dbProfile, setDbProfile] = useState<any | null>(null);
  const [dbWaitlist, setDbWaitlist] = useState<any | null>(null);
  const [mototaxi, setMototaxi] = useState<any | null>(null);
  const [carro, setCarro] = useState<any | null>(null);
  const [ambulante, setAmbulante] = useState<any | null>(null);
  const [diarista, setDiarista] = useState<any | null>(null);
  const [caminhao, setCaminhao] = useState<any | null>(null);
  const [cocoColab, setCocoColab] = useState<any | null>(null);
  const [associacaoNome, setAssociacaoNome] = useState<string | null>(null);
  const [padrinhoNome, setPadrinhoNome] = useState<string | null>(null);
  const [mpAccountInfo, setMpAccountInfo] = useState<MpAccountInfo | null>(null);
  const [apadrinhados, setApadrinhados] = useState<ApadrinhadoItem[]>([]);
  const [loadingApadrinhados, setLoadingApadrinhados] = useState(false);

  // Modo de edição exclusivo para super_admin
  const [isEditing, setIsEditing] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState("");
  const [editForm, setEditForm] = useState({
    nome: "",
    email: "",
    cpf: "",
    data_nascimento: "",
    telefone: "",
    cidade: "",
    bairro_moradia: "",
    bairro_trabalho: "",
    endereco: "",
    praias_frequenta: "",
  });
  const [loading, setLoading] = useState(true);
  const [togglingReferralLink, setTogglingReferralLink] = useState(false);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [customRefCode, setCustomRefCode] = useState<string>("");
  const [isSavingRefCode, setIsSavingRefCode] = useState(false);
  const [refCodeError, setRefCodeError] = useState("");

  // Action modals
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showBlockModal, setShowBlockModal] = useState(false);
  const [showWhatsAppModal, setShowWhatsAppModal] = useState(false);

  // Abas dinâmicas por categoria KYC (Release 2 v1.27.1)
  const [kycCategoryTabs, setKycCategoryTabs] = useState<
    Array<{ categoria: KycCategoryKey; kyc_status: string | null }>
  >([]);
  const [activeDossierTab, setActiveDossierTab] = useState<"geral" | KycCategoryKey>("geral");

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await (supabase as any).rpc("admin_list_client_kyc_categories", {
          p_user_id: id,
        });
        if (!cancelled && !error && Array.isArray(data)) {
          setKycCategoryTabs(
            data
              .filter((r: any) => r?.categoria && KYC_CATEGORY_LABELS[r.categoria as KycCategoryKey])
              .map((r: any) => ({
                categoria: r.categoria as KycCategoryKey,
                kyc_status: r.kyc_status ?? null,
              })),
          );
        }
      } catch {
        // Fallback silencioso caso RPC não esteja mockada em testes legados
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);
  const [showHistoryModal, setShowHistoryModal] = useState(false);

  const handleCopy = async (text: string, key: string, label = "Copiado!") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      toast.show(`${label} ✓`);
      setTimeout(() => setCopiedKey(null), 2200);
    } catch {
      toast.show("Não foi possível copiar.");
    }
  };

  useEffect(() => {
    const fetchUserDetail = async () => {
      if (!id) return;
      setLoading(true);
      try {
        const { data: userData, error: errUser } = await supabase
          .from("usuarios")
          .select("*")
          .eq("id", id)
          .maybeSingle();

        if (errUser) throw errUser;
        if (!userData) {
          setDbUser(null);
          setLoading(false);
          return;
        }

        const [
          profileRes,
          motoRes,
          carroRes,
          ambRes,
          diaristaRes,
          caminhaoRes,
          cocoColabRes,
          provAssocRes,
          membAssocRes,
          mpAccountRes,
        ] = await Promise.allSettled([
          supabase.from("profiles").select("*").eq("id", id).maybeSingle(),
          supabase.from("prestador_mototaxi").select("kyc_status, modalidade, plate, model, is_online").eq("user_id", id).maybeSingle(),
          supabase.from("prestador_carro").select("kyc_status, modalidade, plate, model, is_online, cor, ano, portas, ar_condicionado, cnh_categoria, possui_ear, alvara_municipal, vehicle_subtype").eq("user_id", id).maybeSingle(),
          supabase.from("prestador_ambulante").select("nome_comercial, kyc_status, praia_referencia, ponto_referencia, delivery_fee, modalidades, possui_alvara, alvara_verificado, alvara_numero, possui_vigilancia_sanitaria, tipo_estrutura, is_online").eq("user_id", id).maybeSingle(),
          supabase.from("diarista_perfis").select("nome, kyc_status, valor_por_m2, valor_minimo, bairros_atendimento, endereco, rating, total_servicos, is_online, anos_experiencia, leva_kit_proprio, atende_pets, antecedentes_verificado, mei_cnpj").eq("user_id", id).maybeSingle(),
          supabase.from("coco_caminhoes").select("plate, status_aprovacao").eq("prestador_id", id).maybeSingle(),
          supabase.from("coco_colaboradores").select("id, nome, perfil, status_aprovacao, is_ativo, ubt_slug").eq("user_id", id).maybeSingle(),
          supabase.from("provider_associations").select("association_id").eq("provider_id", id).maybeSingle(),
          supabase.from("associacao_membros").select("association_id").eq("prestador_id", id).maybeSingle(),
          supabase
            .from("marketplace_accounts")
            .select("id, status, mercado_pago_user_id, connected_at, ambiente, token_expiration")
            .eq("user_id", id)
            .in("status", ["CONNECTED", "connected", "ACTIVE", "active"])
            .order("connected_at", { ascending: false })
            .limit(1),
        ]);

        const profileData = profileRes.status === "fulfilled" ? profileRes.value.data : null;
        const motoData = motoRes.status === "fulfilled" ? motoRes.value.data : null;
        const carroData = carroRes.status === "fulfilled" ? carroRes.value.data : null;
        const ambData = ambRes.status === "fulfilled" ? ambRes.value.data : null;
        const diaristaData = diaristaRes.status === "fulfilled" ? diaristaRes.value.data : null;
        const caminhaoData = caminhaoRes.status === "fulfilled" ? caminhaoRes.value.data : null;
        const cocoColabData = cocoColabRes.status === "fulfilled" ? cocoColabRes.value.data : null;
        const provAssoc = provAssocRes.status === "fulfilled" ? provAssocRes.value.data : null;
        const membAssoc = membAssocRes.status === "fulfilled" ? membAssocRes.value.data : null;
        const mpAccounts = mpAccountRes.status === "fulfilled" ? mpAccountRes.value.data || [] : [];

        let waitlistRow: any = null;
        try {
          const emailFilter = userData?.email || profileData?.email;
          const phoneFilter = userData?.telefone || userData?.phone || profileData?.phone;
          const orClauses: string[] = [];
          if (emailFilter) orClauses.push(`email.eq.${emailFilter}`);
          if (phoneFilter) orClauses.push(`telefone.eq.${phoneFilter}`);
          if (orClauses.length > 0) {
            const { data: wlData } = await supabase
              .from("waitlist")
              .select("*")
              .or(orClauses.join(","))
              .maybeSingle();
            waitlistRow = wlData;
          }
        } catch {
          // noop
        }

        let assocName: string | null = null;
        const assocId = provAssoc?.association_id || membAssoc?.association_id;
        if (assocId) {
          const { data: assocData } = await supabase
            .from("associations")
            .select("name")
            .eq("id", assocId)
            .maybeSingle();
          if (assocData?.name) assocName = assocData.name;
        }

        const padrinhoId = userData.padrinho_id || waitlistRow?.padrinho_id || null;
        let padrinhoLabel: string | null = null;
        if (padrinhoId) {
          const { data: padRow } = await supabase
            .from("usuarios")
            .select("nome, razao_social, referral_code")
            .eq("id", padrinhoId)
            .maybeSingle();
          if (padRow) {
            padrinhoLabel = padRow.nome || padRow.razao_social || padRow.referral_code || "Padrinho UBT";
          }
        }

        setDbUser(userData);
        setDbProfile(profileData);
        setDbWaitlist(waitlistRow);
        setMototaxi(motoData);
        setCarro(carroData);
        setAmbulante(ambData);
        setCaminhao(caminhaoData);
        setCocoColab(cocoColabData);
        setDiarista(diaristaData);
        setAssociacaoNome(assocName);
        setPadrinhoNome(padrinhoLabel);
        const activeMpRow = mpAccounts.find(
          (row: any) =>
            ["connected", "active"].includes(String(row?.status || "").toLowerCase()) &&
            Boolean(String(row?.mercado_pago_user_id || "").trim()),
        );
        setMpAccountInfo(
          activeMpRow
            ? {
                id: activeMpRow.id,
                mercado_pago_user_id: activeMpRow.mercado_pago_user_id || null,
                connected_at: activeMpRow.connected_at || null,
                ambiente: activeMpRow.ambiente || null,
                token_expiration: activeMpRow.token_expiration || null,
              }
            : null,
        );

        const initialRef =
          userData?.referral_code ||
          waitlistRow?.referral_code ||
          waitlistRow?.slug ||
          profileData?.referral_code ||
          "";
        setCustomRefCode(initialRef);

        setLoadingApadrinhados(true);
        try {
          const { data: apadData, error: apadErr } = await supabase.rpc("obter_meus_apadrinhados", {
            p_padrinho_id: id,
          });
          if (!apadErr && Array.isArray(apadData)) {
            setApadrinhados(apadData as ApadrinhadoItem[]);
          } else {
            setApadrinhados([]);
          }
        } catch {
          setApadrinhados([]);
        } finally {
          setLoadingApadrinhados(false);
        }
      } catch (err) {
        console.error("Erro ao carregar ficha cadastral do cliente:", err);
        toast.show("Erro ao carregar informações do cliente.");
      } finally {
        setLoading(false);
      }
    };

    void fetchUserDetail();
  }, [id]);

  const client = useMemo(() => {
    if (!dbUser) return null;

    const isColab =
      dbUser.role === "cocoecia-colaborador" ||
      dbUser.role === "cocoecia-dirigentes" ||
      dbUser.role === "cocoecia" ||
      (cocoColab && cocoColab.status_aprovacao === "aprovado" && cocoColab.is_ativo !== false);

    const services: string[] = [];
    if (mototaxi && mototaxi.kyc_status === "approved") {
      services.push(mototaxi.modalidade === "entrega" ? "Entrega" : "Mototáxi");
    }
    if (carro && carro.kyc_status === "approved") {
      services.push("Carros");
    }
    if (ambulante && ambulante.kyc_status === "approved") {
      services.push("Ambulantes");
    }
    if (diarista && diarista.kyc_status === "approved") {
      services.push("Diaristas");
    }
    if (isColab || (caminhao && caminhao.status_aprovacao === "approved")) {
      services.push("Reciclagem");
    }

    let kycStatus: "approved" | "pending" | "rejected" | undefined;
    if (
      mototaxi?.kyc_status === "approved" ||
      carro?.kyc_status === "approved" ||
      ambulante?.kyc_status === "approved" ||
      diarista?.kyc_status === "approved"
    ) {
      kycStatus = "approved";
    } else if (mototaxi) {
      kycStatus = mototaxi.kyc_status;
    } else if (carro) {
      kycStatus = carro.kyc_status;
    } else if (ambulante) {
      kycStatus = ambulante.kyc_status;
    } else if (diarista) {
      kycStatus = diarista.kyc_status || "pending";
    } else if (caminhao) {
      kycStatus = caminhao.status_aprovacao === "approved" ? "approved" : "pending";
    } else if (dbUser.role === "prestador" || isColab) {
      kycStatus = "pending";
    }

    const name = dbUser.nome || dbUser.razao_social || dbProfile?.name || "Sem nome";
    const email = dbUser.email || dbProfile?.email || "Não informado";
    const phone = dbUser.telefone || dbProfile?.phone || dbUser.phone || "Não cadastrado";
    const rawCpf = dbProfile?.cpf || dbUser?.cpf || dbWaitlist?.cpf || null;
    const cpf = rawCpf ? maskCPF(rawCpf) : "Não informado";
    const dataNascimento =
      dbUser.metadata?.data_nascimento ||
      dbWaitlist?.data_nascimento ||
      dbProfile?.data_nascimento ||
      null;
    const birthMonth = getBirthMonth(dbUser.id, dataNascimento);

    const isCadastroCompleto =
      dbUser.cadastro_completo === true ||
      dbUser.metadata?.cadastro_completo === true ||
      dbWaitlist?.cadastro_completo === true;
    const isPendente =
      dbUser.status === "pendente_aprovacao" ||
      dbUser.status === "pending" ||
      dbWaitlist?.status === "pendente_aprovacao" ||
      dbWaitlist?.status === "pending";

    const slug =
      dbUser.referral_code ||
      dbWaitlist?.referral_code ||
      dbWaitlist?.slug ||
      dbUser.metadata?.referral_code ||
      generateReferralSlug(name, dbUser.cpf || dbUser.id);

    const bairroMoradia =
      dbProfile?.bairro_moradia || dbUser?.bairro_moradia || dbUser?.bairro_residencia || dbUser?.bairro || dbWaitlist?.bairro_moradia || null;
    const bairroTrabalho =
      dbProfile?.bairro_trabalho || dbUser?.bairro_trabalho || dbWaitlist?.bairro_trabalho || null;
    const cidade = dbUser.metadata?.cidade || dbProfile?.cidade || "Ubatuba - SP";
    const endereco = dbUser.metadata?.endereco || dbProfile?.endereco || null;
    const praiasFrequenta =
      dbProfile?.praias_frequenta ||
      dbUser?.praias_frequenta ||
      (Array.isArray(dbUser?.praias) && dbUser.praias.length > 0 ? dbUser.praias.join(", ") : null);

    const chavePix = String(
      dbUser.chave_pix || dbProfile?.pix_key || dbWaitlist?.chave_pix || dbWaitlist?.pix_chave || "",
    ).trim();
    const tipoChavePix = String(dbUser.tipo_chave_pix || dbWaitlist?.tipo_chave_pix || "").trim();

    const isBlocked = Boolean(dbUser.is_blocked);
    const blockedUntil = dbUser.blocked_until || null;
    const blockDurationLabel = dbUser.block_duration_label || null;
    const blockedReason = dbUser.blocked_reason || null;

    return {
      id: dbUser.id,
      name,
      email,
      phone,
      cpf,
      dataNascimento,
      birthMonth,
      role:
        (dbUser.role && (dbUser.role.startsWith("cocoecia") || dbUser.role === "prestador")) ||
        services.length > 0
          ? "prestador"
          : "tomador",
      rawRole: dbUser.role || "tomador",
      slug,
      referralLinkEnabled: dbUser.referral_link_enabled !== false,
      createdAt: dbUser.created_at || dbProfile?.created_at || new Date().toISOString(),
      updatedAt: dbUser.updated_at || null,
      isCadastroCompleto,
      isPendente,
      kycStatus,
      services,
      associacao: associacaoNome,
      coletivoParticipa: Boolean(associacaoNome) || services.length > 0,
      padrinhoNome,
      cidade,
      bairroMoradia,
      bairroTrabalho,
      endereco,
      praiasFrequenta,
      chavePix,
      tipoChavePix,
      hasPix: Boolean(chavePix),
      mpConnected: Boolean(mpAccountInfo?.mercado_pago_user_id),
      mpAccountInfo,
      isBlocked,
      blockedUntil,
      blockDurationLabel,
      blockedReason,
      isBlockedActive: isUserBlockedActive({ isBlocked, blockedUntil }),
    };
  }, [dbUser, dbProfile, dbWaitlist, mototaxi, carro, ambulante, diarista, caminhao, cocoColab, associacaoNome, padrinhoNome, mpAccountInfo]);

  const handleSaveReferralCode = async () => {
    if (!id) return;
    const cleanCode = normalizeReferralSlug(customRefCode);
    if (!cleanCode || cleanCode.length < 3 || cleanCode.length > 40) {
      setRefCodeError("O slug deve ter entre 3 e 40 caracteres (letras minúsculas, números e hífens).");
      return;
    }
    setIsSavingRefCode(true);
    setRefCodeError("");
    try {
      const { data: rpcRes, error: rpcErr } = await (supabase as any).rpc(
        "admin_update_user_referral_settings",
        {
          p_user_id: id,
          p_referral_code: cleanCode,
        },
      );
      if (!rpcErr && rpcRes && rpcRes.success === false) {
        setRefCodeError(rpcRes.error || "Slug indisponível.");
        return;
      }
      if (rpcErr) {
        const { error: updErr } = await supabase
          .from("usuarios")
          .update({ referral_code: cleanCode })
          .eq("id", id);
        if (updErr) throw updErr;
      }
      setDbUser((prev: any) => (prev ? { ...prev, referral_code: cleanCode } : prev));
      setCustomRefCode(cleanCode);
      toast.show("Slug UBT atualizado com sucesso! ✓");
    } catch (err: any) {
      setRefCodeError(err?.message || "Erro ao salvar slug.");
    } finally {
      setIsSavingRefCode(false);
    }
  };

  const handleToggleReferralLink = async () => {
    if (!id || !client || togglingReferralLink) return;
    const nextEnabled = !client.referralLinkEnabled;
    setTogglingReferralLink(true);
    try {
      const { data: rpcRes, error: rpcErr } = await (supabase as any).rpc(
        "admin_update_user_referral_settings",
        {
          p_user_id: id,
          p_referral_link_enabled: nextEnabled,
        },
      );
      if (!rpcErr && rpcRes && rpcRes.success === false) {
        throw new Error(rpcRes.error || "Falha ao atualizar permissão do link.");
      }
      if (rpcErr) throw rpcErr;
      setDbUser((prev: any) => (prev ? { ...prev, referral_link_enabled: nextEnabled } : prev));
      toast.show(
        nextEnabled
          ? "Link de apadrinhamento ativado! ✓"
          : "Link de apadrinhamento desativado.",
      );
    } catch (err: any) {
      toast.show(`Erro ao atualizar permissão: ${err?.message || "tente novamente."}`);
    } finally {
      setTogglingReferralLink(false);
    }
  };

  if (loading) {
    return (
      <div className="p-12 flex justify-center items-center min-h-[60vh] gap-2.5 text-zinc-400">
        <Loader2 size={18} className="animate-spin text-emerald-400" />
        <span>Carregando ficha cadastral do cliente...</span>
      </div>
    );
  }

  if (!client) {
    return (
      <div style={{ padding: 32 }}>
        <button
          type="button"
          onClick={() => navigate("/admin/clientes")}
          className="inline-flex items-center gap-2 text-sm font-semibold text-zinc-400 hover:text-zinc-100 mb-6"
        >
          <ArrowLeft size={16} /> Voltar para Cadastro de Clientes
        </button>
        <Card style={{ padding: 40, textAlign: "center", background: "#121215", border: "1px solid rgba(239,68,68,0.4)" }}>
          <div className="font-display text-lg font-bold text-red-400">Cliente não encontrado</div>
          <div className="text-sm text-zinc-400 mt-2">O registro solicitado não existe ou foi removido.</div>
        </Card>
      </div>
    );
  }

  const actionTarget: AdminActionClientTarget = {
    id: client.id,
    name: client.name,
    email: client.email,
    phone: client.phone,
    slug: client.slug,
    createdAt: client.createdAt,
    updatedAt: client.updatedAt,
    cadastroCompleto: client.isCadastroCompleto,
    isBlocked: client.isBlocked,
    blockedUntil: client.blockedUntil,
    blockDurationLabel: client.blockDurationLabel,
    blockedReason: client.blockedReason,
  };

  const referralInviteUrl = buildReferralLink(client.slug);
  const cadastralUpdateUrl = client.id
    ? `${getAppOrigin()}/atualizacao-cadastral?id=${encodeURIComponent(client.id)}`
    : `${getAppOrigin()}/atualizacao-cadastral`;

  const sectionCardStyle = {
    padding: 22,
    background: "#121215",
    border: "1px solid #27272A",
    borderRadius: 16,
  } as const;

  const fieldRow = (icon: React.ReactNode, label: string, value: React.ReactNode) => (
    <div className="flex items-start gap-3 py-2 border-b border-zinc-800/80 last:border-none">
      <div className="mt-0.5 text-zinc-400 shrink-0">{icon}</div>
      <div className="min-w-0 flex-1">
        <div className="text-[11px] uppercase tracking-wider font-semibold text-zinc-500">{label}</div>
        <div className="text-[14px] text-zinc-100 font-medium mt-0.5 break-words">{value}</div>
      </div>
    </div>
  );

  const cleanPlaceholder = (v?: string | null) => {
    const s = String(v || "").trim();
    if (!s || s === "Não informado" || s === "Não cadastrado" || s === "Sem nome") {
      return "";
    }
    return s;
  };

  const handleStartEdit = () => {
    if (!isSuperAdmin || !client) return;
    setEditError("");
    setEditForm({
      nome: cleanPlaceholder(client.name),
      email: cleanPlaceholder(client.email),
      cpf: cleanPlaceholder(client.cpf),
      data_nascimento: client.dataNascimento ? String(client.dataNascimento).slice(0, 10) : "",
      telefone: cleanPlaceholder(client.phone),
      cidade: cleanPlaceholder(client.cidade),
      bairro_moradia: cleanPlaceholder(client.bairroMoradia),
      bairro_trabalho: cleanPlaceholder(client.bairroTrabalho),
      endereco: cleanPlaceholder(client.endereco),
      praias_frequenta: cleanPlaceholder(client.praiasFrequenta),
    });
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    setEditError("");
    setIsEditing(false);
  };

  const handleSaveEdit = async () => {
    if (!isSuperAdmin || !client) return;
    setSavingEdit(true);
    setEditError("");
    try {
      const prevEmailClean = String(cleanPlaceholder(client.email) || "").trim().toLowerCase();
      const nextEmailClean = editForm.email.trim().toLowerCase();

      // Se o e-mail foi alterado, sincroniza auth.users + identidades ANTES de persistir demais campos
      if (nextEmailClean && nextEmailClean !== prevEmailClean) {
        const emailSync = await syncAdminUserEmail({
          targetUserId: client.id,
          newEmail: nextEmailClean,
        });
        if (!emailSync.success) {
          setEditError(emailSync.message || "Não foi possível sincronizar o novo e-mail de login.");
          toast.show(emailSync.message || "Erro ao sincronizar e-mail de login.");
          return;
        }
      }

      const { data, error } = await (supabase as any).rpc("superadmin_update_cliente_details", {
        p_user_id: client.id,
        p_payload: {
          nome: editForm.nome.trim(),
          email: nextEmailClean,
          cpf: editForm.cpf.trim(),
          data_nascimento: editForm.data_nascimento.trim(),
          telefone: editForm.telefone.trim(),
          cidade: editForm.cidade.trim(),
          bairro_moradia: editForm.bairro_moradia.trim(),
          bairro_trabalho: editForm.bairro_trabalho.trim(),
          endereco: editForm.endereco.trim(),
          praias_frequenta: editForm.praias_frequenta.trim(),
        },
      });
      if (error) {
        setEditError(error.message || "Não foi possível salvar as alterações.");
        toast.show("Erro ao salvar dados do cliente.");
        return;
      }
      if (data?.usuario) {
        setDbUser(data.usuario);
      } else {
        setDbUser((prev: any) =>
          prev
            ? {
                ...prev,
                nome: editForm.nome.trim() || prev.nome,
                email: editForm.email.trim().toLowerCase() || prev.email,
                cpf: editForm.cpf.trim() || prev.cpf,
                telefone: editForm.telefone.trim() || prev.telefone,
                bairro_moradia: editForm.bairro_moradia.trim() || prev.bairro_moradia,
                bairro_trabalho: editForm.bairro_trabalho.trim() || prev.bairro_trabalho,
                praias_frequenta: editForm.praias_frequenta.trim() || prev.praias_frequenta,
                metadata: {
                  ...(prev.metadata || {}),
                  data_nascimento: editForm.data_nascimento.trim(),
                  cidade: editForm.cidade.trim(),
                  endereco: editForm.endereco.trim(),
                },
              }
            : prev,
        );
      }
      setDbProfile((prev: any) =>
        prev
          ? {
              ...prev,
              name: editForm.nome.trim() || prev.name,
              email: editForm.email.trim().toLowerCase() || prev.email,
              cpf: editForm.cpf.trim() || prev.cpf,
              phone: editForm.telefone.trim() || prev.phone,
              cidade: editForm.cidade.trim() || prev.cidade,
              bairro_moradia: editForm.bairro_moradia.trim() || prev.bairro_moradia,
              bairro_trabalho: editForm.bairro_trabalho.trim() || prev.bairro_trabalho,
              endereco: editForm.endereco.trim() || prev.endereco,
              praias_frequenta: editForm.praias_frequenta.trim() || prev.praias_frequenta,
              data_nascimento: editForm.data_nascimento.trim() || prev.data_nascimento,
            }
          : prev,
      );
      setIsEditing(false);
      toast.show("Dados do cliente atualizados com sucesso! ✓");
    } catch (err: any) {
      setEditError(err?.message || "Erro inesperado ao salvar.");
      toast.show("Erro ao salvar dados do cliente.");
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <div style={{ padding: "28px 24px", maxWidth: 1220, margin: "0 auto" }}>
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <button
          type="button"
          onClick={() => navigate("/admin/clientes")}
          className="inline-flex items-center gap-2 text-sm font-semibold text-zinc-400 hover:text-zinc-100 transition-colors"
        >
          <ArrowLeft size={16} /> Voltar para Cadastro de Clientes
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {isSuperAdmin && !isEditing && (
            <button
              type="button"
              data-testid="superadmin-edit-cliente-btn"
              onClick={handleStartEdit}
              className="h-9 px-3.5 rounded-xl bg-[#00E676]/15 border border-[#00E676]/50 text-[#00E676] hover:bg-[#00E676]/25 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
            >
              <Edit3 size={14} /> Editar Dados
            </button>
          )}
          {isSuperAdmin && isEditing && (
            <>
              <button
                type="button"
                data-testid="superadmin-save-cliente-btn"
                disabled={savingEdit}
                onClick={handleSaveEdit}
                className="h-9 px-3.5 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
              >
                {savingEdit ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                Salvar Alterações
              </button>
              <button
                type="button"
                data-testid="superadmin-cancel-cliente-btn"
                disabled={savingEdit}
                onClick={handleCancelEdit}
                className="h-9 px-3.5 rounded-xl bg-[#09090B] border border-zinc-700 text-zinc-300 hover:bg-zinc-800 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
              >
                <X size={14} /> Cancelar
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setShowHistoryModal(true)}
            className="h-9 px-3.5 rounded-xl bg-[#09090B] border border-zinc-700 text-zinc-200 hover:bg-zinc-800 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
          >
            <History size={14} /> Histórico
          </button>
          <button
            type="button"
            onClick={() => setShowWhatsAppModal(true)}
            className="h-9 px-3.5 rounded-xl bg-[#09090B] border border-emerald-500/45 text-emerald-400 hover:bg-emerald-950/40 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
          >
            <MessageCircle size={14} /> WhatsApp
          </button>
          <button
            type="button"
            onClick={() => setShowBlockModal(true)}
            className={`h-9 px-3.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
              client.isBlockedActive
                ? "bg-[#09090B] border-emerald-500 text-emerald-400 hover:bg-emerald-950/40"
                : "bg-[#09090B] border-red-500 text-red-400 hover:bg-red-950/50"
            }`}
          >
            {client.isBlockedActive ? <ShieldCheck size={14} /> : <Ban size={14} />}
            {client.isBlockedActive ? "Desbloquear Usuário" : "Bloquear Usuário"}
          </button>
          <button
            type="button"
            onClick={() => setShowDeleteModal(true)}
            className="h-9 px-3.5 rounded-xl bg-red-950/35 border border-red-500/60 text-red-400 hover:bg-red-950/70 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
          >
            <Trash2 size={14} /> Deletar
          </button>
        </div>
      </div>

      {/* Header Cadastral (Preto & Cinza — ZERO valores financeiros) */}
      <Card
        style={{
          padding: 24,
          marginBottom: 24,
          background: "linear-gradient(135deg, #09090B 0%, #121215 100%)",
          border: client.isBlockedActive ? "1px solid rgba(239,68,68,0.5)" : "1px solid #27272A",
          borderRadius: 18,
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Avatar name={client.name} size={64} />
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="font-display text-2xl font-bold text-zinc-100 m-0">{client.name}</h1>
                {client.isBlockedActive ? (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-red-950/60 text-red-400 border border-red-500/50">
                    Bloqueado · {formatBlockedSummary(client)}
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                    Acesso Ativo
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 mt-2">
                <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-zinc-900 text-zinc-300 border border-zinc-700">
                  tomador
                </span>
                {client.role === "prestador" && (
                  <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                    prestador
                  </span>
                )}
                {client.kycStatus && (
                  <Pill {...KYC_PILL[client.kycStatus]} size="sm">
                    {KYC_PILL[client.kycStatus].label}
                  </Pill>
                )}
                {client.isPendente ? (
                  <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-zinc-900 text-zinc-300 border border-zinc-700">
                    Cadastro Pendente
                  </span>
                ) : client.isCadastroCompleto ? (
                  <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                    Cadastro Completo
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-500/10 text-amber-400 border border-amber-500/30">
                    Cadastro Incompleto
                  </span>
                )}
                <span className="font-mono text-xs px-2 py-0.5 rounded bg-[#09090B] text-zinc-200 border border-zinc-800">
                  @{client.slug}
                </span>
              </div>
            </div>
          </div>

          <div className="text-xs text-zinc-400 font-mono">
            <div>ID: {client.id}</div>
            <div className="mt-1">
              Cliente desde {new Date(client.createdAt).toLocaleDateString("pt-BR")}
            </div>
          </div>
        </div>
      </Card>

      {/* Painel de Edição Exclusivo super_admin */}
      {isSuperAdmin && isEditing && (
        <Card
          style={{
            padding: 24,
            marginBottom: 24,
            background: "#121215",
            border: "1px solid rgba(0, 230, 118, 0.45)",
            borderRadius: 16,
          }}
        >
          <div data-testid="superadmin-edit-cliente-panel" className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-3">
              <div>
                <h2 className="font-display text-sm font-bold text-[#00E676] uppercase tracking-wider m-0">
                  Edição Cadastral do Cliente (Super Admin)
                </h2>
                <p className="text-xs text-zinc-400 mt-1 mb-0">
                  Alterações são auditadas em <code className="text-zinc-300">admin_audit_logs</code> e sincronizadas imediatamente na ficha.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={handleSaveEdit}
                  className="h-9 px-4 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
                >
                  {savingEdit ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                  Salvar Alterações
                </button>
                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={handleCancelEdit}
                  className="h-9 px-3.5 rounded-xl bg-[#09090B] border border-zinc-700 text-zinc-300 hover:bg-zinc-800 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                >
                  <X size={14} /> Cancelar
                </button>
              </div>
            </div>

            {editError && (
              <div className="rounded-xl bg-red-950/50 border border-red-500/40 px-4 py-2.5 text-xs text-red-300 font-medium">
                {editError}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-[11px] uppercase tracking-wider font-bold text-zinc-400 mb-1.5">
                  Nome Completo
                </label>
                <input
                  type="text"
                  name="nome"
                  value={editForm.nome}
                  onChange={(e) => setEditForm((f) => ({ ...f, nome: e.target.value }))}
                  className="w-full h-10 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] px-3 text-sm text-zinc-100 outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] uppercase tracking-wider font-bold text-zinc-400 mb-1.5">
                  E-mail
                </label>
                <input
                  type="email"
                  name="email"
                  value={editForm.email}
                  onChange={(e) => setEditForm((f) => ({ ...f, email: e.target.value }))}
                  className="w-full h-10 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] px-3 text-sm text-zinc-100 outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] uppercase tracking-wider font-bold text-zinc-400 mb-1.5">
                  CPF
                </label>
                <input
                  type="text"
                  name="cpf"
                  value={editForm.cpf}
                  onChange={(e) => setEditForm((f) => ({ ...f, cpf: e.target.value }))}
                  className="w-full h-10 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] px-3 text-sm text-zinc-100 outline-none font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] uppercase tracking-wider font-bold text-zinc-400 mb-1.5">
                  Data de Nascimento
                </label>
                <input
                  type="date"
                  name="data_nascimento"
                  value={editForm.data_nascimento}
                  onChange={(e) => setEditForm((f) => ({ ...f, data_nascimento: e.target.value }))}
                  className="w-full h-10 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] px-3 text-sm text-zinc-100 outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] uppercase tracking-wider font-bold text-zinc-400 mb-1.5">
                  Telefone / WhatsApp
                </label>
                <input
                  type="text"
                  name="telefone"
                  value={editForm.telefone}
                  onChange={(e) => setEditForm((f) => ({ ...f, telefone: e.target.value }))}
                  className="w-full h-10 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] px-3 text-sm text-zinc-100 outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] uppercase tracking-wider font-bold text-zinc-400 mb-1.5">
                  Cidade
                </label>
                <input
                  type="text"
                  name="cidade"
                  value={editForm.cidade}
                  onChange={(e) => setEditForm((f) => ({ ...f, cidade: e.target.value }))}
                  className="w-full h-10 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] px-3 text-sm text-zinc-100 outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] uppercase tracking-wider font-bold text-zinc-400 mb-1.5">
                  Bairro de Moradia
                </label>
                <input
                  type="text"
                  name="bairro_moradia"
                  value={editForm.bairro_moradia}
                  onChange={(e) => setEditForm((f) => ({ ...f, bairro_moradia: e.target.value }))}
                  className="w-full h-10 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] px-3 text-sm text-zinc-100 outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] uppercase tracking-wider font-bold text-zinc-400 mb-1.5">
                  Bairro de Trabalho
                </label>
                <input
                  type="text"
                  name="bairro_trabalho"
                  value={editForm.bairro_trabalho}
                  onChange={(e) => setEditForm((f) => ({ ...f, bairro_trabalho: e.target.value }))}
                  className="w-full h-10 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] px-3 text-sm text-zinc-100 outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] uppercase tracking-wider font-bold text-zinc-400 mb-1.5">
                  Endereço
                </label>
                <input
                  type="text"
                  name="endereco"
                  value={editForm.endereco}
                  onChange={(e) => setEditForm((f) => ({ ...f, endereco: e.target.value }))}
                  className="w-full h-10 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] px-3 text-sm text-zinc-100 outline-none"
                />
              </div>
              <div className="md:col-span-2 lg:col-span-3">
                <label className="block text-[11px] uppercase tracking-wider font-bold text-zinc-400 mb-1.5">
                  Praias que Frequenta
                </label>
                <input
                  type="text"
                  name="praias_frequenta"
                  value={editForm.praias_frequenta}
                  onChange={(e) => setEditForm((f) => ({ ...f, praias_frequenta: e.target.value }))}
                  placeholder="Ex.: Itaguá, Praia Grande, Tenório"
                  className="w-full h-10 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] px-3 text-sm text-zinc-100 outline-none"
                />
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* Barra de Abas Dinâmicas: Dados Gerais + Categorias KYC do Cliente */}
      <div
        data-testid="admin-cliente-kyc-tabs"
        className="flex flex-wrap items-center gap-2 mb-6 pb-3 border-b border-zinc-800"
      >
        <button
          type="button"
          data-testid="admin-cliente-tab-geral"
          onClick={() => setActiveDossierTab("geral")}
          className={`px-4 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
            activeDossierTab === "geral"
              ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
              : "bg-[#121215] text-zinc-300 border-zinc-800 hover:border-zinc-600"
          }`}
        >
          Dados Gerais
        </button>

        {kycCategoryTabs.map((tab) => {
          const isActive = activeDossierTab === tab.categoria;
          return (
            <button
              key={tab.categoria}
              type="button"
              data-testid={`admin-cliente-tab-${tab.categoria}`}
              onClick={() => setActiveDossierTab(tab.categoria)}
              className={`px-4 py-2 rounded-xl text-xs font-bold border inline-flex items-center gap-2 transition-colors cursor-pointer ${
                isActive
                  ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                  : "bg-[#121215] text-zinc-300 border-zinc-800 hover:border-zinc-600"
              }`}
            >
              <span>{KYC_CATEGORY_LABELS[tab.categoria]}</span>
              <span
                className={`w-2 h-2 rounded-full ${
                  tab.kyc_status === "approved"
                    ? isActive
                      ? "bg-[#09090B]"
                      : "bg-[#00E676]"
                    : tab.kyc_status === "rejected"
                      ? "bg-rose-400"
                      : "bg-amber-400"
                }`}
              />
            </button>
          );
        })}
      </div>

      {activeDossierTab !== "geral" && id ? (
        <div className="mb-8">
          <ProviderKycDossierView
            userId={id}
            categoria={activeDossierTab}
            mode="admin_full_tab"
          />
        </div>
      ) : (
      /* Grid das 5 Seções Cadastrais */
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 1. IDENTIFICAÇÃO & PERFIL */}
        <Card style={sectionCardStyle}>
          <h2 className="font-display text-sm font-bold text-zinc-200 uppercase tracking-wider mb-3">
            1. Identificação & Perfil
          </h2>
          <div>
            {fieldRow(<Users size={15} />, "Nome Completo", client.name)}
            {fieldRow(<Mail size={15} />, "E-mail", client.email)}
            {fieldRow(<CreditCard size={15} />, "CPF / Documento", client.cpf)}
            {fieldRow(
              <Calendar size={15} />,
              "Data de Nascimento / Mês de Aniversário",
              client.dataNascimento
                ? `${new Date(client.dataNascimento).toLocaleDateString("pt-BR")} (${MONTHS[client.birthMonth - 1]})`
                : `Mês de referência: ${MONTHS[client.birthMonth - 1]}`,
            )}
            {fieldRow(<Shield size={15} />, "Papel / Role na Plataforma", client.rawRole)}
            {fieldRow(
              <Calendar size={15} />,
              "Cliente desde",
              new Date(client.createdAt).toLocaleString("pt-BR", { dateStyle: "long", timeStyle: "short" }),
            )}
          </div>

          {/* BLOCO SEPARADO A: SLUG UBT (IDENTIFICADOR DO USUÁRIO) */}
          <div className="mt-4 pt-4 border-t border-zinc-800 space-y-2.5">
            <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider font-bold text-zinc-300">
              <AtSign size={13} className="text-emerald-400" />
              Slug UBT (Identificador do Usuário)
            </div>
            <div className="flex gap-2">
              <div className="flex-1 flex items-center rounded-lg bg-[#09090B] border border-zinc-800 px-3">
                <span className="font-mono text-xs text-zinc-500 mr-0.5">@</span>
                <input
                  type="text"
                  value={customRefCode}
                  onChange={(e) => {
                    setCustomRefCode(e.target.value);
                    setRefCodeError("");
                  }}
                  placeholder="slug-do-cliente"
                  className="flex-1 h-9 bg-transparent font-mono text-xs text-zinc-100 outline-none"
                />
              </div>
              <button
                type="button"
                disabled={isSavingRefCode}
                onClick={handleSaveReferralCode}
                className="h-9 px-3.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-bold disabled:opacity-50"
              >
                {isSavingRefCode ? "Salvando..." : "Salvar Slug"}
              </button>
              <button
                type="button"
                onClick={() => void handleCopy(client.slug, "slug", "Slug UBT copiado")}
                className="h-9 px-3 rounded-lg bg-[#09090B] border border-zinc-700 text-zinc-200 hover:bg-zinc-800 text-xs font-semibold inline-flex items-center gap-1.5"
                title="Copiar apenas o slug"
              >
                {copiedKey === "slug" ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                Copiar
              </button>
            </div>
            {refCodeError && <p className="text-xs text-red-400 m-0">{refCodeError}</p>}
          </div>

          {/* BLOCO SEPARADO B: LINK DE APADRINHAMENTO (CONVITE) */}
          <div className="mt-4 pt-4 border-t border-zinc-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider font-bold text-zinc-300">
                <Link2 size={13} className="text-emerald-400" />
                Link de Apadrinhamento (Convite)
                {!client.referralLinkEnabled && (
                  <span className="ml-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-400 border border-rose-500/30">
                    Desativado
                  </span>
                )}
              </div>
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <span className="text-[11px] text-zinc-400 font-medium">
                  Permitido link de apadrinhamento
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  aria-label="Permitido link de apadrinhamento"
                  checked={client.referralLinkEnabled}
                  disabled={togglingReferralLink}
                  onChange={handleToggleReferralLink}
                  className="sr-only"
                />
                <span
                  aria-hidden="true"
                  className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                    client.referralLinkEnabled ? "bg-emerald-500" : "bg-zinc-700"
                  } ${togglingReferralLink ? "opacity-50" : ""}`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                      client.referralLinkEnabled ? "translate-x-4.5" : "translate-x-1"
                    }`}
                  />
                </span>
              </label>
            </div>
            <div className={`flex items-center gap-2 rounded-lg bg-[#09090B] border p-2 pl-3 ${client.referralLinkEnabled ? "border-zinc-800" : "border-rose-500/30 opacity-70"}`}>
              <span className="font-mono text-xs text-zinc-300 truncate flex-1 select-all">
                {referralInviteUrl}
              </span>
              <button
                type="button"
                onClick={() =>
                  void handleCopy(referralInviteUrl, "reflink", "Link de apadrinhamento copiado")
                }
                className="h-8 px-3 rounded-lg bg-zinc-900 border border-zinc-700 hover:bg-zinc-800 text-emerald-400 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
              >
                {copiedKey === "reflink" ? <Check size={13} /> : <Copy size={13} />}
                {copiedKey === "reflink" ? "Copiado!" : "Copiar Link"}
              </button>
            </div>
          </div>

          {/* BLOCO SEPARADO C: LINK DE ATUALIZAÇÃO CADASTRAL */}
          <div className="mt-4 pt-4 border-t border-zinc-800 space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider font-bold text-zinc-300">
              <Link2 size={13} className="text-emerald-400" />
              Link de Atualização Cadastral
            </div>
            <div className="flex items-center gap-2 rounded-lg bg-[#09090B] border border-zinc-800 p-2 pl-3">
              <span className="font-mono text-xs text-zinc-300 truncate flex-1 select-all">
                {cadastralUpdateUrl}
              </span>
              <button
                type="button"
                onClick={() =>
                  void handleCopy(
                    cadastralUpdateUrl,
                    "updatelink",
                    "Link de atualização cadastral copiado",
                  )
                }
                className="h-8 px-3 rounded-lg bg-zinc-900 border border-zinc-700 hover:bg-zinc-800 text-emerald-400 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
              >
                {copiedKey === "updatelink" ? <Check size={13} /> : <Copy size={13} />}
                {copiedKey === "updatelink" ? "Copiado!" : "Copiar Link"}
              </button>
            </div>
          </div>
        </Card>

        {/* 2. CONTATO & ENDEREÇO */}
        <Card style={sectionCardStyle}>
          <h2 className="font-display text-sm font-bold text-zinc-200 uppercase tracking-wider mb-3">
            2. Contato & Endereço
          </h2>
          <div>
            {fieldRow(<Phone size={15} />, "Telefone / WhatsApp", client.phone)}
            {fieldRow(<MapPin size={15} />, "Cidade", client.cidade)}
            {fieldRow(<Home size={15} />, "Bairro de Moradia", client.bairroMoradia || "Não informado")}
            {fieldRow(<Building2 size={15} />, "Bairro de Trabalho", client.bairroTrabalho || "Não informado")}
            {fieldRow(<MapPin size={15} />, "Endereço Cadastrado", client.endereco || "Não informado")}
            {fieldRow(<Waves size={15} />, "Praias que Frequenta", client.praiasFrequenta || "Não informado")}
          </div>
        </Card>

        {/* 3. VÍNCULOS NA PLATAFORMA (SEM PRÊMIOS FINANCEIROS OU VALORES) */}
        <Card style={sectionCardStyle}>
          <h2 className="font-display text-sm font-bold text-zinc-200 uppercase tracking-wider mb-3">
            3. Vínculos na Plataforma
          </h2>
          <div>
            {fieldRow(<Building2 size={15} />, "Associação", client.associacao || "Sem vínculo")}
            {fieldRow(
              <Users size={15} />,
              "Coletivo / Comunidade",
              client.coletivoParticipa ? "Participante ativo na rede comunitária" : "Sem vínculo registrado",
            )}
            {fieldRow(<Handshake size={15} />, "Padrinho / Indicação", client.padrinhoNome || "Cadastro orgânico (sem padrinho)")}
            {fieldRow(
              <Shield size={15} />,
              "Serviços Utilizados / Habilitados",
              client.services.length > 0 ? (
                <div className="flex flex-wrap gap-1.5 mt-1">
                  {client.services.map((s) => (
                    <span
                      key={s}
                      className="px-2 py-0.5 rounded text-xs font-semibold bg-[#09090B] text-emerald-400 border border-zinc-800"
                    >
                      {s}
                    </span>
                  ))}
                </div>
              ) : (
                "Nenhum serviço de prestador habilitado"
              ),
            )}
          </div>

          {/* Perfis de Prestação Cadastrados (Mototáxi / Carros / Ambulantes / Diaristas — convivência limpa) */}
          {(mototaxi || carro || ambulante || diarista) && (
            <div className="mt-4 pt-4 border-t border-zinc-800 space-y-2.5">
              <div className="text-[11px] uppercase tracking-wider font-bold text-zinc-400">
                Perfis de Prestador Cadastrados
              </div>
              <div className="grid grid-cols-1 gap-2.5">
                {mototaxi && (
                  <div className="p-3 rounded-xl bg-[#09090B] border border-zinc-800 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-400">
                        <Bike size={14} /> Mototáxi
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-200">
                          KYC: {mototaxi.kyc_status || "pending"}
                        </span>
                        <span className={`text-[10px] font-semibold px-2 py-0.5 rounded ${mototaxi.is_online ? "bg-emerald-500/15 text-emerald-400" : "bg-zinc-900 text-zinc-400"}`}>
                          {mototaxi.is_online ? "Online" : "Offline"}
                        </span>
                      </div>
                    </div>
                    <div className="text-xs text-zinc-300 flex flex-wrap gap-x-3 gap-y-1">
                      <span>Placa: <strong className="font-mono text-zinc-100">{mototaxi.plate || "—"}</strong></span>
                      {mototaxi.model && <span>Modelo: <strong>{mototaxi.model}</strong></span>}
                      <span>Modalidade: <strong className="capitalize">{mototaxi.modalidade || "ambos"}</strong></span>
                    </div>
                  </div>
                )}

                {carro && (
                  <div className="p-3 rounded-xl bg-[#09090B] border border-cyan-500/30 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-cyan-400">
                        <Car size={14} /> Carros
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-200">
                          KYC: {carro.kyc_status || "pending"}
                        </span>
                        <span className={`text-[10px] font-semibold px-2 py-0.5 rounded ${carro.is_online ? "bg-emerald-500/15 text-emerald-400" : "bg-zinc-900 text-zinc-400"}`}>
                          {carro.is_online ? "Online" : "Offline"}
                        </span>
                      </div>
                    </div>
                    <div className="text-xs text-zinc-300 flex flex-wrap gap-x-3 gap-y-1">
                      <span>Placa: <strong className="font-mono text-zinc-100">{carro.plate || "—"}</strong></span>
                      <span>Modelo: <strong>{carro.model || "—"}</strong></span>
                      <span>Modalidade: <strong className="capitalize">{carro.modalidade || "ambos"}</strong></span>
                      {carro.cor && <span>Cor: <strong>{carro.cor}</strong></span>}
                      {carro.ano && <span>Ano: <strong>{carro.ano}</strong></span>}
                      {carro.portas && <span>Portas: <strong>{carro.portas}</strong></span>}
                      {carro.ar_condicionado !== null && carro.ar_condicionado !== undefined && (
                        <span>Ar: <strong>{carro.ar_condicionado ? "Sim" : "Não"}</strong></span>
                      )}
                      {carro.cnh_categoria && <span>CNH: <strong>{carro.cnh_categoria}</strong></span>}
                      {carro.possui_ear !== null && carro.possui_ear !== undefined && (
                        <span>EAR: <strong>{carro.possui_ear ? "Sim" : "Não"}</strong></span>
                      )}
                      {carro.alvara_municipal && <span>Alvará: <strong>{carro.alvara_municipal}</strong></span>}
                    </div>
                  </div>
                )}

                {ambulante && (
                  <div className="p-3 rounded-xl bg-[#09090B] border border-amber-500/30 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-400">
                        <ShoppingBag size={14} /> Ambulantes
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-200">
                          KYC: {ambulante.kyc_status || "pending"}
                        </span>
                        <span className={`text-[10px] font-semibold px-2 py-0.5 rounded ${ambulante.is_online ? "bg-emerald-500/15 text-emerald-400" : "bg-zinc-900 text-zinc-400"}`}>
                          {ambulante.is_online ? "Online" : "Offline"}
                        </span>
                      </div>
                    </div>
                    <div className="text-xs text-zinc-300 flex flex-wrap gap-x-3 gap-y-1">
                      <span>Nome Comercial: <strong className="text-zinc-100">{ambulante.nome_comercial || "—"}</strong></span>
                      {ambulante.praia_referencia && <span>Praia: <strong>{ambulante.praia_referencia}</strong></span>}
                      <span>
                        Taxa Entrega:{" "}
                        <strong>
                          {Number(ambulante.delivery_fee || 0) <= 0
                            ? "Grátis"
                            : `R$ ${Number(ambulante.delivery_fee).toFixed(2).replace(".", ",")}`}
                        </strong>
                      </span>
                      {ambulante.alvara_verificado && (
                        <span className="text-emerald-400 font-semibold">✓ Alvará Verificado</span>
                      )}
                      {ambulante.possui_vigilancia_sanitaria && (
                        <span className="text-sky-400 font-semibold">✓ Vigilância Sanitária</span>
                      )}
                      {ambulante.tipo_estrutura && <span>Estrutura: <strong>{ambulante.tipo_estrutura}</strong></span>}
                    </div>
                  </div>
                )}

                {diarista && (
                  <div className="p-3 rounded-xl bg-[#09090B] border border-purple-500/30 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-purple-400">
                        <Sparkles size={14} /> Diaristas
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-200">
                          KYC: {diarista.kyc_status || "pending"}
                        </span>
                        <span className={`text-[10px] font-semibold px-2 py-0.5 rounded ${diarista.is_online ? "bg-emerald-500/15 text-emerald-400" : "bg-zinc-900 text-zinc-400"}`}>
                          {diarista.is_online ? "Online" : "Offline"}
                        </span>
                      </div>
                    </div>
                    <div className="text-xs text-zinc-300 flex flex-wrap gap-x-3 gap-y-1">
                      <span>
                        Valor/m²:{" "}
                        <strong className="text-zinc-100">
                          R$ {Number(diarista.valor_por_m2 || 0).toFixed(2).replace(".", ",")}
                        </strong>
                      </span>
                      {Array.isArray(diarista.bairros_atendimento) && diarista.bairros_atendimento.length > 0 && (
                        <span>Bairros: <strong>{diarista.bairros_atendimento.join(", ")}</strong></span>
                      )}
                      {diarista.anos_experiencia != null && (
                        <span>Exp.: <strong>{diarista.anos_experiencia} ano(s)</strong></span>
                      )}
                      {diarista.antecedentes_verificado && (
                        <span className="text-emerald-400 font-semibold">✓ Antecedentes Verificados</span>
                      )}
                      {diarista.leva_kit_proprio && (
                        <span className="text-sky-400 font-semibold">✓ Kit Próprio</span>
                      )}
                      {diarista.atende_pets && (
                        <span className="text-amber-400 font-semibold">✓ Atende Pets</span>
                      )}
                      {diarista.mei_cnpj && <span>MEI: <strong>{diarista.mei_cnpj}</strong></span>}
                    </div>
                  </div>
                )}

                {cocoColab && (
                  <div className="p-3 rounded-xl bg-[#09090B] border border-emerald-500/30 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-400">
                        ♻️ Côco &amp; Cia
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-200">
                          Vínculo: {cocoColab.status_aprovacao || "aprovado"}
                        </span>
                        <span className={`text-[10px] font-semibold px-2 py-0.5 rounded ${cocoColab.is_ativo !== false ? "bg-emerald-500/15 text-emerald-400" : "bg-zinc-900 text-zinc-400"}`}>
                          {cocoColab.is_ativo !== false ? "Ativo" : "Inativo"}
                        </span>
                      </div>
                    </div>
                    <div className="text-xs text-zinc-300 flex flex-wrap gap-x-3 gap-y-1">
                      <span>
                        Papel:{" "}
                        <strong className="text-zinc-100">
                          {cocoColab.perfil === "alta_gestao"
                            ? "Alta Gestão (Admin Côco & Cia)"
                            : cocoColab.perfil === "colaborador_administrativo"
                              ? "Colaborador Administrativo"
                              : "Prestador de Campo"}
                        </strong>
                      </span>
                      {cocoColab.ubt_slug && <span>Slug: <strong className="font-mono">{cocoColab.ubt_slug}</strong></span>}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Lista de Apadrinhados (somente dados cadastrais) */}
          <div className="mt-4 pt-4 border-t border-zinc-800">
            <div className="text-[11px] uppercase tracking-wider font-bold text-zinc-400 mb-2">
              Apadrinhados Diretos ({apadrinhados.length})
            </div>
            {loadingApadrinhados ? (
              <p className="text-xs text-zinc-500">Carregando apadrinhados...</p>
            ) : apadrinhados.length === 0 ? (
              <p className="text-xs text-zinc-500">Nenhum apadrinhado registrado.</p>
            ) : (
              <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                {apadrinhados.map((ap) => (
                  <div
                    key={ap.id}
                    className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#09090B] border border-zinc-800 text-xs"
                  >
                    <span className="text-zinc-200 font-medium truncate">{ap.nome}</span>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/25 shrink-0">
                      {ap.cadastro_completo ? "Completo" : "Incompleto"}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>

        {/* 4 & 5. SITUAÇÃO CADASTRAL PIX & MERCADO PAGO + STATUS DE ACESSO / BLOQUEIO */}
        <div className="flex flex-col gap-6">
          {/* 4. SITUAÇÃO CADASTRAL PIX & MERCADO PAGO */}
          <Card style={sectionCardStyle}>
            <h2 className="font-display text-sm font-bold text-zinc-200 uppercase tracking-wider mb-3">
              4. Situação Cadastral PIX & Mercado Pago
            </h2>
            <p className="text-xs text-zinc-400 mb-3">
              Exibição exclusivamente cadastral (sem saldos, extratos ou valores financeiros).
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
              <div
                className="p-3.5 rounded-xl border bg-[#09090B] flex flex-col justify-between gap-2"
                style={{
                  borderColor: client.hasPix ? "rgba(16,185,129,0.40)" : "rgba(245,158,11,0.40)",
                }}
              >
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold">
                    Chave PIX Cadastrada
                  </div>
                  <div className="mt-1.5 flex items-center gap-2">
                    {client.hasPix ? (
                      <CheckCircle2 size={18} className="text-emerald-400 shrink-0" />
                    ) : (
                      <AlertCircle size={18} className="text-amber-400 shrink-0" />
                    )}
                    <span className={`text-sm font-bold ${client.hasPix ? "text-emerald-400" : "text-amber-400"}`}>
                      {client.hasPix ? "Cadastrada" : "Não cadastrada"}
                    </span>
                  </div>
                  {client.hasPix && (
                    <div className="mt-2 space-y-1.5">
                      <div className="text-[11px] text-zinc-400">
                        Tipo:{" "}
                        <strong className="text-zinc-200">{formatPixTypeLabel(client.tipoChavePix)}</strong>
                      </div>
                      <div className="flex items-center gap-2 rounded-lg bg-[#121215] border border-zinc-800 px-2.5 py-1.5">
                        <span className="font-mono text-xs text-zinc-100 break-all flex-1 select-all">
                          {client.chavePix}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopy(client.chavePix, "pix-key", "Chave PIX copiada")}
                          className="h-7 px-2.5 rounded-md bg-zinc-900 border border-zinc-700 hover:bg-zinc-800 text-emerald-400 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                          title="Copiar Chave PIX"
                        >
                          {copiedKey === "pix-key" ? <Check size={12} /> : <Copy size={12} />}
                          <span>{copiedKey === "pix-key" ? "Copiado" : "Copiar"}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div
                className="p-3.5 rounded-xl border bg-[#09090B]"
                style={{
                  borderColor: client.mpConnected ? "rgba(16,185,129,0.40)" : "rgba(245,158,11,0.35)",
                }}
              >
                <div className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold">
                  Conta Mercado Pago (OAuth)
                </div>
                <div className="mt-1.5 flex items-center gap-2">
                  {client.mpConnected ? (
                    <CheckCircle2 size={18} className="text-emerald-400 shrink-0" />
                  ) : (
                    <AlertCircle size={18} className="text-amber-400 shrink-0" />
                  )}
                  <span className={`text-sm font-bold ${client.mpConnected ? "text-emerald-400" : "text-amber-300"}`}>
                    {client.mpConnected ? "Vinculada ao Mercado Pago" : "Não vinculada ao Mercado Pago"}
                  </span>
                </div>
                {client.mpConnected && client.mpAccountInfo ? (
                  <div className="mt-2 space-y-1 text-[11px] text-zinc-400">
                    <div>
                      MP User ID:{" "}
                      <strong className="font-mono text-zinc-200">{client.mpAccountInfo.mercado_pago_user_id}</strong>
                    </div>
                    {client.mpAccountInfo.connected_at && (
                      <div>
                        Conectada em:{" "}
                        <strong className="text-zinc-300">
                          {new Date(client.mpAccountInfo.connected_at).toLocaleDateString("pt-BR")}
                        </strong>
                      </div>
                    )}
                    <div>
                      Status do token:{" "}
                      <strong
                        className={
                          client.mpAccountInfo.token_expiration &&
                          new Date(client.mpAccountInfo.token_expiration).getTime() <= Date.now()
                            ? "text-amber-400"
                            : "text-emerald-400"
                        }
                      >
                        {client.mpAccountInfo.token_expiration &&
                        new Date(client.mpAccountInfo.token_expiration).getTime() <= Date.now()
                          ? "Expirado (reconectar)"
                          : "Ativo"}
                      </strong>
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] text-zinc-400 mt-2 leading-relaxed m-0">
                    Repasses via PIX da plataforma UBT até o usuário conectar a conta MP.
                  </p>
                )}
              </div>
            </div>

            <div className="pt-3 border-t border-zinc-800">
              <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider font-semibold text-zinc-400 mb-2">
                <KeyRound size={13} className="text-emerald-400" /> Atualização Cadastral da Chave PIX
              </div>
              <AdminPixQuickEditor
                userId={client.id}
                chavePix={client.chavePix}
                tipoChavePix={client.tipoChavePix}
                onToast={(msg) => toast.show(msg)}
                onSaved={(newPix, newTipo) => {
                  setDbUser((prev: any) =>
                    prev ? { ...prev, chave_pix: newPix, tipo_chave_pix: newTipo } : prev,
                  );
                }}
              />
            </div>
          </Card>

          {/* 5. STATUS DE ACESSO / BLOQUEIO */}
          <Card
            style={{
              ...sectionCardStyle,
              border: client.isBlockedActive ? "1px solid rgba(239,68,68,0.5)" : "1px solid #27272A",
            }}
          >
            <h2 className="font-display text-sm font-bold text-zinc-200 uppercase tracking-wider mb-3">
              5. Status de Acesso / Bloqueio
            </h2>

            {client.isBlockedActive ? (
              <div className="rounded-xl p-4 bg-red-950/30 border border-red-500/40 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-red-400 flex items-center gap-2">
                    <Ban size={16} /> Conta Bloqueada
                  </span>
                  <span className="text-xs font-semibold text-red-200 bg-red-500/20 px-2.5 py-0.5 rounded-full">
                    {formatBlockedSummary(client)}
                  </span>
                </div>
                {client.blockDurationLabel && (
                  <div className="text-xs text-zinc-300">
                    Modalidade: <strong>{client.blockDurationLabel}</strong>
                  </div>
                )}
                {client.blockedReason && (
                  <div className="text-xs text-zinc-300">
                    Motivo: <strong>{client.blockedReason}</strong>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-xl p-4 bg-[#09090B] border border-zinc-800 flex items-center gap-3">
                <ShieldCheck size={20} className="text-emerald-400 shrink-0" />
                <div>
                  <div className="text-sm font-bold text-emerald-400">Acesso Liberado</div>
                  <div className="text-xs text-zinc-400">
                    Este cliente pode acessar normalmente a plataforma UBT.
                  </div>
                </div>
              </div>
            )}

            <div className="mt-4 flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => setShowBlockModal(true)}
                className={`h-10 px-4 rounded-xl text-xs font-bold inline-flex items-center gap-2 border transition-colors ${
                  client.isBlockedActive
                    ? "bg-emerald-500 hover:bg-emerald-400 border-emerald-500 text-zinc-950"
                    : "bg-[#09090B] border-red-500 text-red-400 hover:bg-red-950/50"
                }`}
              >
                {client.isBlockedActive ? <ShieldCheck size={15} /> : <Ban size={15} />}
                {client.isBlockedActive ? "Desbloquear / Alterar Prazo" : "Bloquear Usuário"}
              </button>
            </div>
          </Card>
        </div>
      </div>
      )}

      {/* Modais de Ação */}
      <DeleteClientAlertModal
        client={showDeleteModal ? actionTarget : null}
        onClose={() => setShowDeleteModal(false)}
        onDeleted={() => {
          toast.show("Cliente excluído definitivamente com sucesso! ✓");
          navigate("/admin/clientes", { replace: true });
        }}
      />

      <BlockClientModal
        client={showBlockModal ? actionTarget : null}
        onClose={() => setShowBlockModal(false)}
        onUpdated={(_userId, patch) => {
          setDbUser((prev: any) =>
            prev
              ? {
                  ...prev,
                  is_blocked: patch.isBlocked,
                  blocked_until: patch.blockedUntil,
                  block_duration_label: patch.blockDurationLabel,
                  blocked_reason: patch.blockedReason,
                  status: patch.status,
                }
              : prev,
          );
          toast.show(
            patch.isBlocked
              ? `Cliente bloqueado (${patch.blockDurationLabel || "ativo"}).`
              : "Cliente desbloqueado com sucesso! ✓",
          );
        }}
      />

      <WhatsAppClientModal
        client={showWhatsAppModal ? actionTarget : null}
        onClose={() => setShowWhatsAppModal(false)}
      />

      <ClientHistoryModal
        client={showHistoryModal ? actionTarget : null}
        onClose={() => setShowHistoryModal(false)}
      />
    </div>
  );
}
