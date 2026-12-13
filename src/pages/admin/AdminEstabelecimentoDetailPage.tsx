import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Building2,
  Camera,
  CreditCard,
  Eye,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Megaphone,
  Save,
  Search,
  ShieldCheck,
  Store,
  Trash2,
  User,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { syncAdminUserEmail } from "@/lib/adminEmailSync";
import { getAppOrigin } from "@/lib/appUrl";
import { BAIRROS_UBATUBA } from "@/lib/ubatubaLocations";
import { clearAccessContextCache, useAccessContext } from "@/hooks/useAccessContext";
import {
  getActiveEstablishmentMembership,
  type AccessContextData,
  type AssociationRole,
} from "@/lib/accessControl";
import { canBypassPreLaunchAppLock } from "@/lib/preLaunchAccess";
import { maskCEP, maskCNPJ, maskCPF, maskPhone } from "@/utils/masks";
import {
  ESTABLISHMENT_CATEGORIES,
  formatCategoryLabel,
  type EstablishmentRow,
} from "./AdminEstabelecimentosPage";
import { EstablishmentCollaboratorsTab } from "@/components/admin/EstablishmentCollaboratorsTab";
import { EstablishmentMarketingTab } from "@/components/admin/EstablishmentMarketingTab";

type DetailTabKey = "dados" | "colaboradores" | "dashboard" | "marketing";

const STATUS_BADGE: Record<
  EstablishmentRow["status"],
  { label: string; className: string }
> = {
  active: {
    label: "Ativo",
    className: "bg-[#00E676]/15 text-[#00E676] border-[#00E676]/35",
  },
  pending: {
    label: "Pendente",
    className: "bg-amber-500/15 text-amber-300 border-amber-500/35",
  },
  inactive: {
    label: "Inativo",
    className: "bg-zinc-800 text-zinc-300 border-zinc-700",
  },
  suspended: {
    label: "Suspenso",
    className: "bg-rose-500/15 text-rose-300 border-rose-500/35",
  },
};

export interface AdminEstabelecimentoDetailPageProps {
  accessContextOverride?: AccessContextData | null;
  mobileMode?: boolean;
}

export default function AdminEstabelecimentoDetailPage({
  accessContextOverride,
  mobileMode = false,
}: AdminEstabelecimentoDetailPageProps = {}) {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const accessHook = useAccessContext();
  const accessCtx =
    accessContextOverride !== undefined ? accessContextOverride : accessHook.context;

  const isSuperAdmin = accessCtx?.global_role === "super_admin";
  const isGlobalAdmin =
    accessCtx?.global_role === "super_admin" || accessCtx?.global_role === "admin";
  const myMembership = useMemo(
    () => getActiveEstablishmentMembership(accessCtx, id),
    [accessCtx, id],
  );
  const myEstablishmentRole: AssociationRole | null = myMembership?.role ?? null;
  const canManageEstablishment = isSuperAdmin || myEstablishmentRole === "gestao";

  const [activeTab, setActiveTab] = useState<DetailTabKey>("dados");
  const [establishment, setEstablishment] = useState<EstablishmentRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Formulário editável (usado apenas quando canManageEstablishment === true)
  const [form, setForm] = useState({
    nome_fantasia: "",
    razao_social: "",
    inscricao_estadual: "",
    categoria_principal: "outro",
    descricao: "",
    status: "pending" as EstablishmentRow["status"],
    telefone: "",
    whatsapp: "",
    email_comercial: "",
    horario_funcionamento: "",
    cep: "",
    rua: "",
    numero: "",
    complemento: "",
    bairro: "",
    cidade: "Ubatuba",
    estado: "SP",
    responsavel_legal_nome: "",
    responsavel_legal_cpf: "",
    responsavel_legal_email: "",
    responsavel_legal_telefone: "",
    bairros_atendidos: [] as string[],
    chave_pix: "",
    titular_pix: "",
  });

  // Autocomplete de Bairros Atendidos (BAIRROS_UBATUBA)
  const [bairroQuery, setBairroQuery] = useState("");
  const [loadingCep, setLoadingCep] = useState(false);

  // Modal de Exclusão (zero window.confirm)
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Seção "Gestão de senha" e "E-mail de Acesso / Login" (EXCLUSIVAS DO GESTOR / SUPER ADMIN)
  const [loginEmail, setLoginEmail] = useState("");
  const [currentLoginEmail, setCurrentLoginEmail] = useState("");
  const [syncingLoginEmail, setSyncingLoginEmail] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [updatingPassword, setUpdatingPassword] = useState(false);
  const [resetEmailTarget, setResetEmailTarget] = useState("");
  const [sendingResetEmail, setSendingResetEmail] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  const hydrateForm = useCallback((row: EstablishmentRow) => {
    setForm({
      nome_fantasia: row.nome_fantasia || "",
      razao_social: row.razao_social || "",
      inscricao_estadual: row.inscricao_estadual || "",
      categoria_principal: row.categoria_principal || "outro",
      descricao: row.descricao || "",
      status: row.status || "pending",
      telefone: row.telefone ? maskPhone(row.telefone) : "",
      whatsapp: row.whatsapp ? maskPhone(row.whatsapp) : "",
      email_comercial: row.email_comercial || "",
      horario_funcionamento: row.horario_funcionamento || "",
      cep: row.cep ? maskCEP(row.cep) : "",
      rua: row.rua || "",
      numero: row.numero || "",
      complemento: row.complemento || "",
      bairro: row.bairro || "",
      cidade: row.cidade || "Ubatuba",
      estado: row.estado || "SP",
      responsavel_legal_nome: row.responsavel_legal_nome || "",
      responsavel_legal_cpf: row.responsavel_legal_cpf ? maskCPF(row.responsavel_legal_cpf) : "",
      responsavel_legal_email: row.responsavel_legal_email || "",
      responsavel_legal_telefone: row.responsavel_legal_telefone
        ? maskPhone(row.responsavel_legal_telefone)
        : "",
      bairros_atendidos: Array.isArray(row.bairros_atendidos) ? row.bairros_atendidos : [],
      chave_pix: row.chave_pix || "",
      titular_pix: row.titular_pix || "",
    });
    setResetEmailTarget(row.email_comercial || row.responsavel_legal_email || "");
  }, []);

  const loadEstablishment = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const { data, error } = await (supabase as any)
        .from("estabelecimentos")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (error) throw error;
      if (data) {
        const row = data as EstablishmentRow;
        setEstablishment(row);
        hydrateForm(row);
        let resolvedOwnerEmail = row.email_comercial || "";
        if (row.owner_user_id) {
          try {
            const { data: ownerProf } = await (supabase as any)
              .from("profiles")
              .select("email")
              .eq("id", row.owner_user_id)
              .maybeSingle();
            if (ownerProf?.email) {
              resolvedOwnerEmail = String(ownerProf.email).trim().toLowerCase();
            }
          } catch {
            // fallback para email_comercial
          }
        }
        setCurrentLoginEmail(resolvedOwnerEmail);
        setLoginEmail(resolvedOwnerEmail);
      } else {
        setEstablishment(null);
      }
    } catch (err: any) {
      console.error("[AdminEstabelecimentoDetailPage] Erro ao carregar:", err);
      toast.error(err?.message || "Erro ao carregar dados do estabelecimento.");
      setEstablishment(null);
    } finally {
      setLoading(false);
    }
  }, [id, hydrateForm]);

  useEffect(() => {
    void loadEstablishment();
  }, [loadEstablishment]);

  const filteredBairrosSuggestions = useMemo(() => {
    const q = bairroQuery.trim().toLowerCase();
    return BAIRROS_UBATUBA.filter(
      (b) =>
        !form.bairros_atendidos.includes(b) &&
        (!q || b.toLowerCase().includes(q)),
    ).slice(0, 8);
  }, [bairroQuery, form.bairros_atendidos]);

  const handleLookupCep = async () => {
    const digits = form.cep.replace(/\D/g, "");
    if (digits.length !== 8) {
      toast.error("Informe um CEP válido com 8 dígitos.");
      return;
    }
    setLoadingCep(true);
    try {
      const res = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
      const json = await res.json();
      if (json?.erro) {
        toast.error("CEP não encontrado no ViaCEP.");
        return;
      }
      setForm((prev) => ({
        ...prev,
        rua: json.logradouro || prev.rua,
        bairro: json.bairro || prev.bairro,
        cidade: json.localidade || prev.cidade,
        estado: json.uf || prev.estado,
      }));
      toast.success("Endereço preenchido via ViaCEP!");
    } catch {
      toast.error("Não foi possível consultar o ViaCEP agora.");
    } finally {
      setLoadingCep(false);
    }
  };

  const handleAddBairro = (bairro: string) => {
    const clean = bairro.trim();
    if (!clean) return;
    setForm((prev) =>
      prev.bairros_atendidos.includes(clean)
        ? prev
        : { ...prev, bairros_atendidos: [...prev.bairros_atendidos, clean] },
    );
    setBairroQuery("");
  };

  const handleRemoveBairro = (bairro: string) => {
    setForm((prev) => ({
      ...prev,
      bairros_atendidos: prev.bairros_atendidos.filter((b) => b !== bairro),
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!establishment || !canManageEstablishment) return;
    if (form.nome_fantasia.trim().length < 2) {
      toast.error("Informe o Nome Fantasia.");
      return;
    }

    setSaving(true);
    try {
      const prevEmailComercial = String(establishment.email_comercial || "").trim().toLowerCase();
      const nextEmailComercial = form.email_comercial.trim().toLowerCase();

      // Se o e-mail comercial foi alterado e existe owner_user_id vinculado, sincroniza auth.users imediatamente
      if (
        establishment.owner_user_id &&
        nextEmailComercial &&
        nextEmailComercial.includes("@") &&
        nextEmailComercial !== prevEmailComercial
      ) {
        const syncRes = await syncAdminUserEmail({
          targetUserId: establishment.owner_user_id,
          newEmail: nextEmailComercial,
          estabelecimentoId: establishment.id,
        });
        if (!syncRes.success) {
          toast.error(syncRes.message || "Não foi possível sincronizar o e-mail de login.");
          setSaving(false);
          return;
        }
        setCurrentLoginEmail(nextEmailComercial);
        setLoginEmail(nextEmailComercial);
      }

      const patch: Record<string, unknown> = {
        nome_fantasia: form.nome_fantasia.trim(),
        razao_social: form.razao_social.trim() || null,
        inscricao_estadual: form.inscricao_estadual.trim() || null,
        categoria_principal: form.categoria_principal || "outro",
        descricao: form.descricao.trim() || null,
        telefone: form.telefone.trim() || null,
        whatsapp: form.whatsapp.trim() || null,
        email_comercial: form.email_comercial.trim().toLowerCase() || null,
        horario_funcionamento: form.horario_funcionamento.trim() || null,
        cep: form.cep.replace(/\D/g, "") || null,
        rua: form.rua.trim() || null,
        numero: form.numero.trim() || null,
        complemento: form.complemento.trim() || null,
        bairro: form.bairro.trim() || null,
        cidade: form.cidade.trim() || "Ubatuba",
        estado: form.estado.trim().toUpperCase() || "SP",
        responsavel_legal_nome: form.responsavel_legal_nome.trim() || null,
        responsavel_legal_cpf: form.responsavel_legal_cpf.replace(/\D/g, "") || null,
        responsavel_legal_email: form.responsavel_legal_email.trim().toLowerCase() || null,
        responsavel_legal_telefone: form.responsavel_legal_telefone.trim() || null,
        bairros_atendidos: form.bairros_atendidos,
        chave_pix: form.chave_pix.trim() || null,
        titular_pix: form.titular_pix.trim() || null,
      };
      if (isGlobalAdmin) {
        patch.status = form.status;
      }

      const { data: updated, error } = await (supabase as any).rpc("admin_update_establishment", {
        p_estabelecimento_id: establishment.id,
        p_patch: patch,
      });
      if (error) throw error;

      if (updated && typeof updated === "object" && updated.id) {
        setEstablishment(updated as EstablishmentRow);
        hydrateForm(updated as EstablishmentRow);
      } else {
        await loadEstablishment();
      }
      toast.success("Dados do estabelecimento salvos com sucesso!");
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível salvar as alterações.");
    } finally {
      setSaving(false);
    }
  };

  const handleSyncLoginEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!establishment || !canManageEstablishment || !establishment.owner_user_id) return;
    const cleanEmail = loginEmail.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      toast.error("Informe um e-mail de login válido.");
      return;
    }
    setSyncingLoginEmail(true);
    try {
      const res = await syncAdminUserEmail({
        targetUserId: establishment.owner_user_id,
        newEmail: cleanEmail,
        estabelecimentoId: establishment.id,
      });
      if (!res.success) {
        toast.error(res.message || "Não foi possível atualizar o e-mail de login.");
        return;
      }
      setCurrentLoginEmail(cleanEmail);
      setLoginEmail(cleanEmail);
      setForm((prev) => ({ ...prev, email_comercial: cleanEmail }));
      setResetEmailTarget(cleanEmail);
      setEstablishment((prev) => (prev ? { ...prev, email_comercial: cleanEmail } : prev));
      toast.success("E-mail de login atualizado com sucesso");
    } finally {
      setSyncingLoginEmail(false);
    }
  };

  const handleUploadLogo = async (file: File | null) => {
    if (!file || !establishment || !canManageEstablishment || uploadingLogo) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Envie um arquivo de imagem válido (PNG, JPG ou WEBP).");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("A imagem do logotipo deve ter no máximo 5 MB.");
      return;
    }
    setUploadingLogo(true);
    try {
      const ext = (file.name.split(".").pop() || "png").toLowerCase().replace(/[^a-z0-9]/g, "") || "png";
      const storagePath = `estabelecimentos/${establishment.id}/logo-${Date.now()}.${ext}`;
      const { error: uploadErr } = await supabase.storage
        .from("entidades")
        .upload(storagePath, file, { upsert: true, contentType: file.type });
      if (uploadErr) throw uploadErr;

      const { data: pub } = supabase.storage.from("entidades").getPublicUrl(storagePath);
      const publicUrl = pub?.publicUrl;
      if (!publicUrl) throw new Error("Não foi possível obter a URL pública do logotipo.");

      const { data: updated, error: rpcErr } = await (supabase as any).rpc(
        "admin_update_establishment",
        {
          p_estabelecimento_id: establishment.id,
          p_patch: { logo_url: publicUrl },
        },
      );
      if (rpcErr) throw rpcErr;

      if (updated && typeof updated === "object" && updated.id) {
        setEstablishment(updated as EstablishmentRow);
      } else {
        setEstablishment((prev) => (prev ? { ...prev, logo_url: publicUrl } : prev));
      }
      toast.success("Logotipo do estabelecimento atualizado!");
    } catch (err: any) {
      toast.error(err?.message || "Erro ao enviar logotipo do estabelecimento.");
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!establishment || !canManageEstablishment) return;
    setDeleting(true);
    try {
      const { error } = await (supabase as any).rpc("admin_delete_establishment", {
        p_estabelecimento_id: establishment.id,
      });
      if (error) throw error;
      toast.success(`Estabelecimento "${establishment.nome_fantasia}" excluído.`);
      navigate("/admin/estabelecimentos", { replace: true });
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível excluir o estabelecimento.");
    } finally {
      setDeleting(false);
    }
  };

  const handleUpdateOwnPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageEstablishment) return;
    if (newPassword.length < 6) {
      toast.error("A nova senha deve conter no mínimo 6 caracteres.");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("As senhas informadas não coincidem.");
      return;
    }
    setUpdatingPassword(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      setNewPassword("");
      setConfirmPassword("");
      toast.success("Senha de acesso atualizada com sucesso!");
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível atualizar a senha.");
    } finally {
      setUpdatingPassword(false);
    }
  };

  const handleSendPasswordReset = async () => {
    if (!canManageEstablishment) return;
    const email = resetEmailTarget.trim().toLowerCase();
    if (!email || !email.includes("@")) {
      toast.error("Informe um e-mail válido para envio do link de redefinição.");
      return;
    }
    setSendingResetEmail(true);
    try {
      const origin = getAppOrigin() || (typeof window !== "undefined" ? window.location.origin : "");
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${origin}/redefinir-senha`,
      });
      if (error) throw error;
      toast.success(`E-mail de redefinição de senha enviado para ${email}!`);
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível enviar o e-mail de redefinição.");
    } finally {
      setSendingResetEmail(false);
    }
  };

  if (loading) {
    return (
      <div className="p-12 flex items-center justify-center min-h-[60vh] gap-2.5 text-zinc-400 text-sm">
        <Loader2 className="w-5 h-5 animate-spin text-[#00E676]" />
        <span>Carregando ficha do estabelecimento...</span>
      </div>
    );
  }

  if (!establishment) {
    return (
      <div className="p-8 max-w-2xl mx-auto space-y-4">
        <button
          type="button"
          onClick={() => navigate("/admin/estabelecimentos")}
          className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-400 hover:text-white bg-transparent border-0 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Voltar para Estabelecimentos</span>
        </button>
        <div className="rounded-2xl bg-[#121215] border border-rose-500/40 p-8 text-center space-y-2">
          <div className="font-display font-bold text-lg text-rose-400">
            Estabelecimento não encontrado
          </div>
          <p className="text-xs text-zinc-400">
            O estabelecimento solicitado não existe, foi excluído ou você não possui permissão de acesso.
          </p>
        </div>
      </div>
    );
  }

  const handleMobileLogout = async () => {
    clearAccessContextCache();
    await supabase.auth.signOut().catch(() => {});
    navigate("/login", { replace: true });
  };

  const st = STATUS_BADGE[establishment.status] || STATUS_BADGE.pending;

  return (
    <div
      data-testid={mobileMode ? "estabelecimento-admin-mobile-page" : "admin-estabelecimento-detail-page"}
      className={
        mobileMode
          ? "min-h-dvh bg-[#09090B] px-4 pt-5 pb-32 pb-[calc(8rem+env(safe-area-inset-bottom))] max-w-lg mx-auto space-y-5 text-zinc-100"
          : "p-5 sm:p-8 max-w-[1280px] mx-auto space-y-6 text-zinc-100"
      }
    >
      {/* Cabeçalho */}
      <div className="space-y-4">
        {mobileMode ? (
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#00E676]">
              <ShieldCheck className="w-4 h-4" />
              <span>Admin do Estabelecimento</span>
            </span>
            <button
              type="button"
              data-testid="estab-mobile-logout-btn"
              onClick={() => void handleMobileLogout()}
              className="h-8 px-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[11px] font-bold text-zinc-300 hover:text-white inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sair da conta</span>
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <button
              type="button"
              data-testid="estab-detail-back-btn"
              onClick={() => navigate("/admin/estabelecimentos")}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-400 hover:text-[#00E676] bg-transparent border-0 p-0 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Voltar para Estabelecimentos</span>
            </button>

            <div className="flex items-center gap-2 flex-wrap">
              {(Boolean(myMembership) ||
                canBypassPreLaunchAppLock({
                  email: accessCtx?.email,
                  isSuperAdmin,
                })) && (
                <button
                  type="button"
                  data-testid="estab-open-app-btn"
                  onClick={() => navigate(`/app/estabelecimento/${establishment.id}/home`)}
                  className="h-9 px-3.5 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Store className="w-3.5 h-3.5" />
                  <span>Abrir App do Estabelecimento</span>
                </button>
              )}

              {!accessCtx?.is_cnpj &&
                canBypassPreLaunchAppLock({
                  email: accessCtx?.email,
                  isSuperAdmin,
                }) && (
                  <button
                    type="button"
                    data-testid="estab-go-app-btn"
                    onClick={() => navigate("/app/prestador/home")}
                    className="h-9 px-3.5 rounded-xl bg-[#00E676]/12 hover:bg-[#00E676]/20 border border-[#00E676]/40 text-[#00E676] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Store className="w-3.5 h-3.5" />
                    <span>Ir para o App (Gerenciar)</span>
                  </button>
                )}
            </div>
          </div>
        )}

        <div className="rounded-2xl bg-[#121215] border border-zinc-800/90 p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3.5">
            {establishment.logo_url ? (
              <img
                src={establishment.logo_url}
                alt={establishment.nome_fantasia}
                data-testid="estab-detail-logo-img"
                className="w-12 h-12 rounded-2xl object-cover border border-[#00E676]/30 bg-[#09090B] shrink-0"
              />
            ) : (
              <div className="w-12 h-12 rounded-2xl bg-[#00E676]/15 border border-[#00E676]/30 flex items-center justify-center text-[#00E676] shrink-0">
                <Store className="w-6 h-6" />
              </div>
            )}
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="font-display text-xl sm:text-2xl font-extrabold text-white tracking-tight">
                  {establishment.nome_fantasia}
                </h1>
                <span
                  data-testid="estab-detail-status-badge"
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${st.className}`}
                >
                  {st.label}
                </span>
              </div>
              <div className="flex items-center gap-3 flex-wrap text-xs text-zinc-400 mt-1">
                <span className="font-mono">{maskCNPJ(establishment.cnpj)}</span>
                <span>•</span>
                <span>{formatCategoryLabel(establishment.categoria_principal)}</span>
                <span>•</span>
                <span className="font-mono text-[#00E676]">
                  ?ref={establishment.codigo_apadrinhamento}
                </span>
              </div>
            </div>
          </div>

          {!canManageEstablishment && (
            <div
              data-testid="estab-readonly-badge"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-900 border border-zinc-700 text-[11px] font-semibold text-zinc-300 self-start sm:self-center"
            >
              <Eye className="w-3.5 h-3.5 text-zinc-400" />
              <span>Visualização · Apenas o Gestor pode editar ou excluir</span>
            </div>
          )}
        </div>

        {/* Barra com exatamente 4 Abas */}
        <div
          role="tablist"
          data-testid="estab-detail-tabs"
          className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 border-b border-zinc-800/90"
        >
          {(
            [
              { key: "dados", label: "Dados do Estabelecimento", icon: Building2 },
              { key: "colaboradores", label: "Equipe", icon: Users },
              { key: "dashboard", label: "Dashboard", badge: "Em breve", icon: BarChart3 },
              { key: "marketing", label: "Marketing", icon: Megaphone },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`estab-tab-${tab.key}`}
                onClick={() => setActiveTab(tab.key)}
                className={`h-10 px-4 rounded-t-xl border-b-2 text-xs font-bold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer transition-colors bg-transparent ${
                  active
                    ? "border-[#00E676] text-[#00E676] bg-[#00E676]/5"
                    : "border-transparent text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
                {"badge" in tab && tab.badge && (
                  <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider bg-zinc-800 text-zinc-300 border border-zinc-700">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* ABA A — DADOS DO ESTABELECIMENTO */}
      {activeTab === "dados" && (
        <div data-testid="estab-tab-dados-panel" className="space-y-6">
          {canManageEstablishment ? (
            <form onSubmit={handleSave} className="space-y-5">
              {/* Bloco 1: Identificação PJ */}
              <div className="rounded-2xl bg-[#121215] border border-zinc-800/90 p-5 space-y-4">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#00E676]">
                    <Building2 className="w-4 h-4" />
                    <span>Identificação PJ</span>
                  </div>

                  {/* Upload da Foto / Logotipo do Estabelecimento (aparece na Home mobile-first) */}
                  <label
                    data-testid="estab-logo-upload-label"
                    className="h-9 px-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-[#00E676]/40 text-[#00E676] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    {uploadingLogo ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Camera className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {uploadingLogo
                        ? "Enviando logotipo..."
                        : establishment.logo_url
                          ? "Alterar Logotipo"
                          : "Enviar Logotipo"}
                    </span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      data-testid="estab-logo-file-input"
                      disabled={uploadingLogo}
                      className="sr-only"
                      onChange={(e) => {
                        const f = e.target.files?.[0] || null;
                        e.target.value = "";
                        void handleUploadLogo(f);
                      }}
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold uppercase text-zinc-400">
                      Nome Fantasia *
                    </label>
                    <input
                      type="text"
                      required
                      data-testid="estab-input-nome-fantasia"
                      value={form.nome_fantasia}
                      onChange={(e) => setForm((p) => ({ ...p, nome_fantasia: e.target.value }))}
                      className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold uppercase text-zinc-400">
                      Razão Social
                    </label>
                    <input
                      type="text"
                      value={form.razao_social}
                      onChange={(e) => setForm((p) => ({ ...p, razao_social: e.target.value }))}
                      className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold uppercase text-zinc-400">
                      CNPJ (Somente leitura)
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={maskCNPJ(establishment.cnpj)}
                      className="w-full h-10 px-3 rounded-xl bg-zinc-900/70 border border-zinc-800 text-sm font-mono text-zinc-400 outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold uppercase text-zinc-400">
                      Inscrição Estadual
                    </label>
                    <input
                      type="text"
                      value={form.inscricao_estadual}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, inscricao_estadual: e.target.value }))
                      }
                      placeholder="Isento ou número IE"
                      className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold uppercase text-zinc-400">
                      Categoria Principal
                    </label>
                    <select
                      value={form.categoria_principal}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, categoria_principal: e.target.value }))
                      }
                      className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                    >
                      {ESTABLISHMENT_CATEGORIES.map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {isGlobalAdmin && (
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold uppercase text-zinc-400">
                        Status Operacional
                      </label>
                      <select
                        value={form.status}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            status: e.target.value as EstablishmentRow["status"],
                          }))
                        }
                        className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                      >
                        <option value="active">Ativo</option>
                        <option value="pending">Pendente</option>
                        <option value="inactive">Inativo</option>
                        <option value="suspended">Suspenso</option>
                      </select>
                    </div>
                  )}

                  <div className="sm:col-span-2 lg:col-span-3 space-y-1">
                    <label className="text-[11px] font-bold uppercase text-zinc-400">
                      Descrição do Estabelecimento
                    </label>
                    <textarea
                      rows={2}
                      value={form.descricao}
                      onChange={(e) => setForm((p) => ({ ...p, descricao: e.target.value }))}
                      placeholder="Breve descrição dos produtos/serviços oferecidos..."
                      className="w-full p-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Bloco 2: Contato Comercial */}
              <div className="rounded-2xl bg-[#121215] border border-zinc-800/90 p-5 space-y-4">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#00E676]">
                  <Mail className="w-4 h-4" />
                  <span>Contato Comercial</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold uppercase text-zinc-400">Telefone</label>
                    <input
                      type="text"
                      maxLength={15}
                      value={form.telefone}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, telefone: maskPhone(e.target.value) }))
                      }
                      className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold uppercase text-zinc-400">WhatsApp</label>
                    <input
                      type="text"
                      maxLength={15}
                      value={form.whatsapp}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, whatsapp: maskPhone(e.target.value) }))
                      }
                      className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold uppercase text-zinc-400">
                      E-mail Comercial
                    </label>
                    <input
                      type="email"
                      value={form.email_comercial}
                      onChange={(e) => setForm((p) => ({ ...p, email_comercial: e.target.value }))}
                      className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold uppercase text-zinc-400">
                      Horário de Funcionamento
                    </label>
                    <input
                      type="text"
                      value={form.horario_funcionamento}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, horario_funcionamento: e.target.value }))
                      }
                      placeholder="Ex: Ter a Dom • 18h às 23h30"
                      className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Bloco 3: Endereço Comercial (ViaCEP) */}
              <div className="rounded-2xl bg-[#121215] border border-zinc-800/90 p-5 space-y-4">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#00E676]">
                  <MapPin className="w-4 h-4" />
                  <span>Endereço Comercial</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold uppercase text-zinc-400">CEP</label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        maxLength={9}
                        value={form.cep}
                        onChange={(e) => setForm((p) => ({ ...p, cep: maskCEP(e.target.value) }))}
                        placeholder="11680-000"
                        className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm font-mono text-white outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void handleLookupCep()}
                        disabled={loadingCep}
                        title="Buscar CEP no ViaCEP"
                        className="h-10 px-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-semibold text-[#00E676] cursor-pointer shrink-0"
                      >
                        {loadingCep ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Search className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="sm:col-span-2 space-y-1">
                    <label className="text-[11px] font-bold uppercase text-zinc-400">Rua</label>
                    <input
                      type="text"
                      value={form.rua}
                      onChange={(e) => setForm((p) => ({ ...p, rua: e.target.value }))}
                      className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold uppercase text-zinc-400">Número</label>
                    <input
                      type="text"
                      value={form.numero}
                      onChange={(e) => setForm((p) => ({ ...p, numero: e.target.value }))}
                      className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold uppercase text-zinc-400">
                      Complemento
                    </label>
                    <input
                      type="text"
                      value={form.complemento}
                      onChange={(e) => setForm((p) => ({ ...p, complemento: e.target.value }))}
                      className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold uppercase text-zinc-400">Bairro</label>
                    <input
                      type="text"
                      value={form.bairro}
                      onChange={(e) => setForm((p) => ({ ...p, bairro: e.target.value }))}
                      className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold uppercase text-zinc-400">Cidade</label>
                    <input
                      type="text"
                      value={form.cidade}
                      onChange={(e) => setForm((p) => ({ ...p, cidade: e.target.value }))}
                      className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold uppercase text-zinc-400">Estado</label>
                    <input
                      type="text"
                      maxLength={2}
                      value={form.estado}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, estado: e.target.value.toUpperCase() }))
                      }
                      className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm uppercase text-white outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Bloco 4: Responsável Legal */}
              <div className="rounded-2xl bg-[#121215] border border-zinc-800/90 p-5 space-y-4">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#00E676]">
                  <User className="w-4 h-4" />
                  <span>Responsável Legal</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold uppercase text-zinc-400">Nome</label>
                    <input
                      type="text"
                      value={form.responsavel_legal_nome}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, responsavel_legal_nome: e.target.value }))
                      }
                      className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold uppercase text-zinc-400">CPF</label>
                    <input
                      type="text"
                      maxLength={14}
                      value={form.responsavel_legal_cpf}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, responsavel_legal_cpf: maskCPF(e.target.value) }))
                      }
                      className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm font-mono text-white outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold uppercase text-zinc-400">E-mail</label>
                    <input
                      type="email"
                      value={form.responsavel_legal_email}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, responsavel_legal_email: e.target.value }))
                      }
                      className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold uppercase text-zinc-400">Telefone</label>
                    <input
                      type="text"
                      maxLength={15}
                      value={form.responsavel_legal_telefone}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          responsavel_legal_telefone: maskPhone(e.target.value),
                        }))
                      }
                      className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Bloco 5: Área de Atuação — Bairros atendidos (BAIRROS_UBATUBA) */}
              <div className="rounded-2xl bg-[#121215] border border-zinc-800/90 p-5 space-y-3.5">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#00E676]">
                  <MapPin className="w-4 h-4" />
                  <span>Área de Atuação · Bairros Atendidos</span>
                </div>

                <div className="relative max-w-md">
                  <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    data-testid="estab-bairros-search"
                    value={bairroQuery}
                    onChange={(e) => setBairroQuery(e.target.value)}
                    placeholder="Buscar bairro de Ubatuba para adicionar..."
                    className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none"
                  />
                </div>

                {bairroQuery.trim().length > 0 && filteredBairrosSuggestions.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {filteredBairrosSuggestions.map((b) => (
                      <button
                        key={b}
                        type="button"
                        onClick={() => handleAddBairro(b)}
                        className="px-2.5 py-1 rounded-full bg-zinc-900 hover:bg-[#00E676]/15 border border-zinc-700 hover:border-[#00E676]/50 text-xs text-zinc-200 hover:text-[#00E676] cursor-pointer transition-colors"
                      >
                        + {b}
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  {form.bairros_atendidos.length === 0 ? (
                    <span className="text-xs text-zinc-500">
                      Nenhum bairro selecionado ainda. Busque acima para incluir bairros de Ubatuba.
                    </span>
                  ) : (
                    form.bairros_atendidos.map((b) => (
                      <span
                        key={b}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#00E676]/12 border border-[#00E676]/35 text-xs font-semibold text-[#00E676]"
                      >
                        <span>{b}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveBairro(b)}
                          aria-label={`Remover bairro ${b}`}
                          className="bg-transparent border-0 p-0 text-[#00E676] hover:text-white cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))
                  )}
                </div>
              </div>

              {/* Ações de Salvar e Excluir (EXCLUSIVO GESTOR / SUPER ADMIN) */}
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-1">
                <button
                  type="button"
                  data-testid="estab-btn-delete"
                  onClick={() => setShowDeleteModal(true)}
                  className="h-10 px-4 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/40 text-rose-300 font-bold text-xs inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Excluir Estabelecimento</span>
                </button>

                <button
                  type="submit"
                  data-testid="estab-btn-save"
                  disabled={saving}
                  className="h-10 px-6 rounded-xl bg-[#00E676] hover:bg-[#00d46c] text-[#09090B] font-extrabold text-xs inline-flex items-center justify-center gap-2 cursor-pointer shadow-[0_0_20px_rgba(0,230,118,0.22)] disabled:opacity-60"
                >
                  {saving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  <span>Salvar Alterações</span>
                </button>
              </div>
            </form>
          ) : (
            /* MODO SOMENTE LEITURA ESTRITO (gerencia, colaborador, prestador) */
            <div data-testid="estab-readonly-view" className="space-y-5">
              <div className="rounded-2xl bg-[#121215] border border-zinc-800/90 p-5 space-y-4">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#00E676]">
                  <Building2 className="w-4 h-4" />
                  <span>Identificação PJ</span>
                </div>
                <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
                  <div>
                    <dt className="text-[11px] uppercase text-zinc-500 font-bold">Nome Fantasia</dt>
                    <dd className="text-white font-semibold mt-0.5">{establishment.nome_fantasia}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] uppercase text-zinc-500 font-bold">Razão Social</dt>
                    <dd className="text-zinc-200 mt-0.5">{establishment.razao_social || "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] uppercase text-zinc-500 font-bold">CNPJ</dt>
                    <dd className="font-mono text-zinc-200 mt-0.5">{maskCNPJ(establishment.cnpj)}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] uppercase text-zinc-500 font-bold">Inscrição Estadual</dt>
                    <dd className="text-zinc-200 mt-0.5">{establishment.inscricao_estadual || "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] uppercase text-zinc-500 font-bold">Categoria</dt>
                    <dd className="text-zinc-200 mt-0.5">
                      {formatCategoryLabel(establishment.categoria_principal)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] uppercase text-zinc-500 font-bold">Descrição</dt>
                    <dd className="text-zinc-300 mt-0.5">{establishment.descricao || "—"}</dd>
                  </div>
                </dl>
              </div>

              <div className="rounded-2xl bg-[#121215] border border-zinc-800/90 p-5 space-y-4">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#00E676]">
                  <Mail className="w-4 h-4" />
                  <span>Contato & Endereço Comercial</span>
                </div>
                <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
                  <div>
                    <dt className="text-[11px] uppercase text-zinc-500 font-bold">Telefone</dt>
                    <dd className="text-zinc-200 mt-0.5">
                      {establishment.telefone ? maskPhone(establishment.telefone) : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] uppercase text-zinc-500 font-bold">WhatsApp</dt>
                    <dd className="text-zinc-200 mt-0.5">
                      {establishment.whatsapp ? maskPhone(establishment.whatsapp) : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] uppercase text-zinc-500 font-bold">E-mail Comercial</dt>
                    <dd className="text-zinc-200 mt-0.5">{establishment.email_comercial || "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] uppercase text-zinc-500 font-bold">Horário</dt>
                    <dd className="text-zinc-200 mt-0.5">
                      {establishment.horario_funcionamento || "—"}
                    </dd>
                  </div>
                  <div className="sm:col-span-2 lg:col-span-4">
                    <dt className="text-[11px] uppercase text-zinc-500 font-bold">Endereço</dt>
                    <dd className="text-zinc-200 mt-0.5">
                      {[
                        establishment.rua,
                        establishment.numero,
                        establishment.complemento,
                        establishment.bairro,
                        `${establishment.cidade || "Ubatuba"} - ${establishment.estado || "SP"}`,
                        establishment.cep ? `CEP ${maskCEP(establishment.cep)}` : null,
                      ]
                        .filter(Boolean)
                        .join(", ")}
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="rounded-2xl bg-[#121215] border border-zinc-800/90 p-5 space-y-4">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#00E676]">
                  <User className="w-4 h-4" />
                  <span>Responsável Legal & Bairros Atendidos</span>
                </div>
                <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
                  <div>
                    <dt className="text-[11px] uppercase text-zinc-500 font-bold">Responsável</dt>
                    <dd className="text-zinc-200 mt-0.5">
                      {establishment.responsavel_legal_nome || "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] uppercase text-zinc-500 font-bold">CPF</dt>
                    <dd className="font-mono text-zinc-200 mt-0.5">
                      {establishment.responsavel_legal_cpf
                        ? maskCPF(establishment.responsavel_legal_cpf)
                        : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] uppercase text-zinc-500 font-bold">E-mail</dt>
                    <dd className="text-zinc-200 mt-0.5">
                      {establishment.responsavel_legal_email || "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] uppercase text-zinc-500 font-bold">Telefone</dt>
                    <dd className="text-zinc-200 mt-0.5">
                      {establishment.responsavel_legal_telefone
                        ? maskPhone(establishment.responsavel_legal_telefone)
                        : "—"}
                    </dd>
                  </div>
                </dl>

                <div className="pt-2 border-t border-zinc-800/80">
                  <div className="text-[11px] uppercase text-zinc-500 font-bold mb-2">
                    Bairros Atendidos
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {Array.isArray(establishment.bairros_atendidos) &&
                    establishment.bairros_atendidos.length > 0 ? (
                      establishment.bairros_atendidos.map((b) => (
                        <span
                          key={b}
                          className="px-2.5 py-0.5 rounded-full bg-zinc-900 border border-zinc-700 text-xs text-zinc-200"
                        >
                          {b}
                        </span>
                      ))
                    ) : (
                      <span className="text-xs text-zinc-500">Não informado</span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* SEÇÃO "DADOS DE PAGAMENTO & RECEBIMENTO" — GESTOR EDITA; GERENTE APENAS VISUALIZA */}
          <section
            data-testid="estab-payment-section"
            className="rounded-2xl bg-[#121215] border border-zinc-800/90 p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#00E676]/15 border border-[#00E676]/30 flex items-center justify-center text-[#00E676]">
                  <CreditCard className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="font-display font-bold text-base text-white">
                    Dados de Pagamento &amp; Recebimento
                  </h2>
                  <p className="text-xs text-zinc-400">
                    Chave Pix e vínculo Mercado Pago do estabelecimento.
                  </p>
                </div>
              </div>
              {!canManageEstablishment && (
                <span
                  data-testid="estab-payment-readonly-badge"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/35 text-[11px] font-bold text-amber-300"
                >
                  <Lock className="w-3 h-3" />
                  <span>Somente visualização · Exclusivo do Gestor</span>
                </span>
              )}
            </div>

            {canManageEstablishment ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase text-zinc-400">
                    Chave Pix do Estabelecimento
                  </label>
                  <input
                    type="text"
                    data-testid="estab-payment-chave-pix-input"
                    value={form.chave_pix}
                    onChange={(e) => setForm((p) => ({ ...p, chave_pix: e.target.value }))}
                    placeholder="CNPJ, e-mail, telefone ou chave aleatória"
                    className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase text-zinc-400">
                    Titular da Chave Pix
                  </label>
                  <input
                    type="text"
                    data-testid="estab-payment-titular-pix-input"
                    value={form.titular_pix}
                    onChange={(e) => setForm((p) => ({ ...p, titular_pix: e.target.value }))}
                    placeholder="Razão Social ou Nome Fantasia"
                    className="w-full h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase text-zinc-400">
                    Conta Mercado Pago
                  </label>
                  <div className="h-10 px-3 rounded-xl bg-[#09090B] border border-zinc-800 flex items-center justify-between text-xs">
                    <span className={establishment.mp_connected ? "text-[#00E676] font-bold" : "text-zinc-400"}>
                      {establishment.mp_connected
                        ? `Vinculada${establishment.mp_user_id ? ` · ${establishment.mp_user_id}` : ""}`
                        : "Não vinculada"}
                    </span>
                  </div>
                </div>
                <div className="md:col-span-3 flex justify-end">
                  <button
                    type="button"
                    data-testid="estab-payment-save-btn"
                    disabled={saving}
                    onClick={(e) => void handleSave(e as unknown as React.FormEvent)}
                    className="h-9 px-4 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] font-extrabold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                    <span>Salvar Dados de Pagamento</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <dl className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                  <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3">
                    <dt className="text-[10px] uppercase text-zinc-500 font-bold">Chave Pix</dt>
                    <dd className="text-zinc-100 font-mono mt-1">
                      {establishment.chave_pix || "Não informada"}
                    </dd>
                  </div>
                  <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3">
                    <dt className="text-[10px] uppercase text-zinc-500 font-bold">Titular Pix</dt>
                    <dd className="text-zinc-100 mt-1">
                      {establishment.titular_pix || "—"}
                    </dd>
                  </div>
                  <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3">
                    <dt className="text-[10px] uppercase text-zinc-500 font-bold">Mercado Pago</dt>
                    <dd className="text-zinc-100 mt-1">
                      {establishment.mp_connected
                        ? `Vinculada${establishment.mp_user_id ? ` · ${establishment.mp_user_id}` : ""}`
                        : "Não vinculada"}
                    </dd>
                  </div>
                </dl>
                <p
                  data-testid="estab-payment-gestor-lock-notice"
                  className="text-[11px] text-amber-300/90 m-0 flex items-center gap-1.5"
                >
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Alterações de Chave Pix, conta Mercado Pago e senha de acesso são exclusivas do Gestor do estabelecimento.
                  </span>
                </p>
              </div>
            )}
          </section>

          {/* SEÇÃO "GESTÃO DE SENHA" — EXCLUSIVA DO GESTOR E SUPER ADMIN (NUNCA RENDERIZADA NO DOM PARA OUTROS CARGOS) */}
          {canManageEstablishment && (
            <section
              data-testid="establishment-password-section"
              className="rounded-2xl bg-[#121215] border border-[#00E676]/30 p-5 space-y-5"
            >
              {/* E-mail de Acesso / Login da Conta (sincroniza auth.users + identidades) */}
              {establishment.owner_user_id && (
                <form
                  onSubmit={handleSyncLoginEmail}
                  data-testid="estab-login-email-section"
                  className="rounded-xl bg-[#09090B] border border-[#00E676]/25 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="text-xs font-bold text-white flex items-center gap-1.5">
                      <Mail className="w-4 h-4 text-[#00E676]" />
                      <span>E-mail de Acesso / Login da Conta</span>
                    </div>
                    {currentLoginEmail && (
                      <span className="text-[11px] font-mono text-zinc-400">
                        Atual: <strong className="text-zinc-200">{currentLoginEmail}</strong>
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-zinc-400 leading-relaxed m-0">
                    Atualiza imediatamente o e-mail de autenticação (<code className="text-zinc-300">auth.users</code>) e espelha em <code className="text-zinc-300">profiles</code>, <code className="text-zinc-300">usuarios</code> e <code className="text-zinc-300">estabelecimentos</code> sem exigir reconfirmação pendente.
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="email"
                      data-testid="estab-login-email-input"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="novo.login@estabelecimento.com.br"
                      className="flex-1 h-10 px-3 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none"
                    />
                    <button
                      type="submit"
                      data-testid="estab-btn-sync-login-email"
                      disabled={syncingLoginEmail}
                      className="h-10 px-4 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] font-extrabold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 shrink-0"
                    >
                      {syncingLoginEmail && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Atualizar E-mail de Login</span>
                    </button>
                  </div>
                </form>
              )}

              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#00E676]/15 border border-[#00E676]/30 flex items-center justify-center text-[#00E676]">
                  <KeyRound className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="font-display font-bold text-base text-white">
                    Gestão de senha
                  </h2>
                  <p className="text-xs text-zinc-400">
                    Área exclusiva do Gestor — altere sua senha atual ou envie um link seguro de redefinição para a conta do estabelecimento.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* 1. Alterar própria senha via Supabase Auth */}
                <form
                  onSubmit={handleUpdateOwnPassword}
                  className="rounded-xl bg-[#09090B] border border-zinc-800 p-4 space-y-3"
                >
                  <div className="text-xs font-bold text-white flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-[#00E676]" />
                    <span>Alterar minha senha de acesso</span>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold uppercase text-zinc-400">
                      Nova Senha
                    </label>
                    <input
                      type="password"
                      data-testid="estab-new-password-input"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Mínimo 6 caracteres"
                      className="w-full h-10 px-3 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold uppercase text-zinc-400">
                      Confirmar Nova Senha
                    </label>
                    <input
                      type="password"
                      data-testid="estab-confirm-password-input"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repita a nova senha"
                      className="w-full h-10 px-3 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    data-testid="estab-btn-update-password"
                    disabled={updatingPassword}
                    className="h-9 px-4 rounded-xl bg-[#00E676] hover:bg-[#00d46c] text-[#09090B] font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {updatingPassword && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Atualizar Senha</span>
                  </button>
                </form>

                {/* 2. Enviar e-mail de redefinição de senha */}
                <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-4 space-y-3 flex flex-col justify-between">
                  <div className="space-y-3">
                    <div className="text-xs font-bold text-white flex items-center gap-1.5">
                      <Mail className="w-4 h-4 text-[#00E676]" />
                      <span>Enviar e-mail de redefinição de senha</span>
                    </div>
                    <p className="text-[11px] text-zinc-400 leading-relaxed">
                      Dispara o link oficial de recuperação de senha pelo Supabase Auth para o e-mail comercial ou do responsável legal vinculado.
                    </p>
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold uppercase text-zinc-400">
                        E-mail de Destino
                      </label>
                      <input
                        type="email"
                        data-testid="estab-reset-email-input"
                        value={resetEmailTarget}
                        onChange={(e) => setResetEmailTarget(e.target.value)}
                        placeholder="contato@estabelecimento.com.br"
                        className="w-full h-10 px-3 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <button
                      type="button"
                      data-testid="estab-btn-send-reset-email"
                      disabled={sendingResetEmail}
                      onClick={() => void handleSendPasswordReset()}
                      className="h-9 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-[#00E676]/40 text-[#00E676] font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      {sendingResetEmail && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Enviar Link de Redefinição</span>
                    </button>
                  </div>
                </div>
              </div>
            </section>
          )}
        </div>
      )}

      {/* ABA B — EQUIPE */}
      {activeTab === "colaboradores" && (
        <EstablishmentCollaboratorsTab
          estabelecimentoId={establishment.id}
          estabelecimentoNome={establishment.nome_fantasia}
          categoriaPrincipal={establishment.categoria_principal}
          isSuperAdmin={isSuperAdmin}
          myEstablishmentRole={myEstablishmentRole}
          currentUserId={accessCtx?.user_id ?? null}
        />
      )}

      {/* ABA C — DASHBOARD (EM BREVE) — ZERO NÚMEROS MOCKADOS */}
      {activeTab === "dashboard" && (
        <div
          data-testid="estab-tab-dashboard-panel"
          className="rounded-2xl bg-[#121215] border border-zinc-800/90 p-8 sm:p-12 text-center space-y-4"
        >
          <div className="w-14 h-14 rounded-2xl bg-[#00E676]/12 border border-[#00E676]/30 flex items-center justify-center text-[#00E676] mx-auto">
            <BarChart3 className="w-7 h-7" />
          </div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-zinc-900 border border-zinc-700 text-[11px] font-bold uppercase tracking-wider text-zinc-300">
            Em breve
          </div>
          <h2 className="font-display font-extrabold text-xl text-white">
            Painel Analítico do Estabelecimento
          </h2>
          <p className="text-sm text-zinc-400 max-w-lg mx-auto leading-relaxed">
            Em breve você poderá acompanhar aqui os indicadores reais de desempenho de{" "}
            <strong className="text-zinc-200">{establishment.nome_fantasia}</strong>: pedidos por período, ticket médio, horários de pico e evolução operacional em tempo real.
          </p>
        </div>
      )}

      {/* ABA D — MARKETING (100% OPERACIONAL) */}
      {activeTab === "marketing" && (
        <EstablishmentMarketingTab
          estabelecimentoId={establishment.id}
          nomeFantasia={establishment.nome_fantasia}
          codigoApadrinhamento={establishment.codigo_apadrinhamento}
        />
      )}

      {/* Modal: Excluir Estabelecimento (zero window.confirm) */}
      {showDeleteModal && canManageEstablishment && (
        <div
          data-testid="estab-detail-delete-modal"
          className="fixed inset-0 z-[2000] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden rounded-2xl bg-[#121215] border border-rose-500/40 p-6 space-y-4 shadow-2xl overflow-y-auto no-scrollbar">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/35 flex items-center justify-center text-rose-400">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display font-bold text-base text-white">
                  Confirmar Exclusão
                </h3>
                <p className="text-xs text-zinc-400">Esta ação não pode ser desfeita.</p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-zinc-300">
              Deseja excluir permanentemente o estabelecimento{" "}
              <strong className="text-white">{establishment.nome_fantasia}</strong> (
              {maskCNPJ(establishment.cnpj)}) e todos os seus vínculos?
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowDeleteModal(false)}
                disabled={deleting}
                className="h-9 px-4 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-semibold text-zinc-300 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="estab-detail-confirm-delete"
                onClick={() => void handleConfirmDelete()}
                disabled={deleting}
                className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Excluir Permanentemente</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
