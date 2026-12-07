import React, { useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  User,
  Store,
  Building2,
  Eye,
  EyeOff,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  Sparkles,
  Smartphone,
  Mail,
  Lock,
  FileText,
  ShieldCheck,
  Handshake,
  Share2,
  Users,
  HelpCircle,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { translateFriendlySignupError } from "@/lib/friendlyAuthErrors";
import {
  maskCPF,
  maskCNPJ,
  maskPhone,
  isValidCPF,
  isValidCNPJ,
  generateReferralSlug,
} from "@/utils/masks";
import { trackEvent } from "@/services/AnalyticsService";
import { logSystem } from "@/services/LoggingService";
import confetti from "canvas-confetti";
import { toast } from "sonner";
import LegalDocumentModal from "@/components/legal/LegalDocumentModal";
import type { LegalDocumentKey } from "@/content/legalDocuments";
import WelcomeFundadorModal from "@/components/WelcomeFundadorModal";
import IosInstallModal from "@/components/IosInstallModal";
import { usePwaInstall } from "@/hooks/usePwaInstall";
import {
  buildReferralLink,
  normalizeReferralSlug,
  PENDING_REF_STORAGE_KEY,
  type ReferralSlugDetails,
} from "@/lib/referralLink";
import {
  RECENT_FOUNDER_SIGNUP_KEY,
  type RecentFounderSignupState,
} from "@/lib/preLaunchAccess";
import { syncCanonicalProfile } from "@/hooks/useCanonicalUserPrefill";

/* ==============================================================================
   CONSTANTES GEOGRÁFICAS E PERFIS DE ATUAÇÃO (PRESERVADAS PARA FLUXOS COMPLEMENTARES)
   ============================================================================== */
export const BAIRROS_LIST = [
  "Acaraú",
  "Águas do Ingá",
  "Aracaú",
  "Arariba",
  "Bairro das Palmeiras",
  "Bairro do Tenório",
  "Bairro Silop",
  "Barra da Lagoa",
  "Barra Seca",
  "Bela Vista",
  "Camburi",
  "Caçandoca",
  "Casanga",
  "Centro",
  "Centro (Picinguaba)",
  "Corcovado",
  "Estufa I",
  "Estufa II",
  "Figueira",
  "Folha Seca",
  "Galhetas",
  "Horto Florestal",
  "Iperoig",
  "Ipiranguinha",
  "Itaguá",
  "Itamambuca",
  "Jardim Carolina",
  "Jardim Enseada",
  "Jardim Marisol",
  "Jardim Samambaia",
  "Jardim Santa Luzia",
  "Jardim Ubatuba",
  "Lagoinha",
  "Marafunda",
  "Maranduba",
  "Mato Dentro",
  "Monte Valério",
  "Park Hills",
  "Pedreira",
  "Perequê-Açu",
  "Perequê-Mirim",
  "Picinguaba",
  "Ponta Aguda",
  "Ponta Grossa",
  "Praia Grande",
  "Praia Vermelha",
  "Promirim",
  "Prumirim",
  "Puruba",
  "Ressaca",
  "Rio da Prata",
  "Rio Escuro",
  "Saco da Ribeira",
  "Sapê",
  "Sertão da Quina",
  "Sertão do Ingá",
  "Sertão do Meio",
  "Sertão do Ubatumirim",
  "Sesmaria",
  "Sumaré",
  "Taquaral",
  "Tenório",
  "Toninhas",
  "Ubatumirim",
  "Umuarama",
  "Vale do Sol",
  "Vila Nova",
  "Área Rural de Ubatuba",
].sort((a, b) => a.localeCompare(b, "pt-BR"));

export const PRAIAS_LIST = [
  "Almada",
  "Alto",
  "Barra",
  "Barra Seca",
  "Bonete",
  "Brava da Almada",
  "Brava da Fortaleza",
  "Brava de Itamambuca",
  "Brava do Camburi",
  "Brava do Sul",
  "Caçandoca",
  "Caçandoquinha",
  "Camburi",
  "Cedrinho",
  "Cedro do Sul",
  "Cruzeiro (Iperoig)",
  "Deserto",
  "Domingas Dias",
  "Dura",
  "Engenho",
  "Enseada",
  "Fazenda",
  "Félix",
  "Figueira",
  "Flamengo",
  "Fortaleza",
  "Grande do Bonete",
  "Itaguá",
  "Itamambuca",
  "Justa",
  "Lagoinha",
  "Lamberto",
  "Lázaro",
  "Maranduba",
  "Meio",
  "Perequê-Açu",
  "Perequê-Mirim",
  "Picinguaba",
  "Ponta Aguda",
  "Praia Grande",
  "Prumirim",
  "Pulso",
  "Puruba",
  "Ribeira",
  "Santa Rita",
  "Sapê",
  "Sete Fontes",
  "Sununga",
  "Tenório",
  "Toninhas",
  "Ubatumirim",
  "Vermelha do Centro",
  "Vermelha do Norte",
  "Vermelha do Sul",
].sort((a, b) => a.localeCompare(b, "pt-BR"));

export const BAIRROS_COM_OUTRA_CIDADE_LIST = ["Em outra cidade", ...BAIRROS_LIST];
export const BAIRROS_RESIDENCIA_LIST = BAIRROS_COM_OUTRA_CIDADE_LIST;
export const BAIRROS_ATUACAO_LIST = BAIRROS_COM_OUTRA_CIDADE_LIST;
export const BAIRROS_HOSPEDAGEM_LIST = BAIRROS_COM_OUTRA_CIDADE_LIST;
export const REGIOES_UBATUBA = ["Sul", "Centro", "Norte", "Oeste", "Em outra cidade"];

export const PERFIS_PF_LIST = [
  { id: "morador", label: "Morador / Consumidor", icon: "🏡" },
  { id: "turista", label: "Turista / Visitante", icon: "🧳" },
  { id: "ambulante", label: "Ambulante", icon: "🏖️" },
  { id: "mototaxista", label: "Mototaxista", icon: "🏍️" },
  { id: "diarista", label: "Diarista / Faxina", icon: "🧹" },
];

export function normalizePerfilItem(raw: string): string | null {
  if (!raw || typeof raw !== "string") return null;
  const clean = raw.trim().toLowerCase();

  if (clean.includes("morador") || clean.includes("consumidor")) return "morador";
  if (clean.includes("turista") || clean.includes("visitante") || clean.includes("hospede")) return "turista";
  if (clean.includes("ambulante") || clean.includes("praia")) return "ambulante";
  if (clean.includes("mototaxi") || clean.includes("moto")) return "mototaxista";
  if (clean.includes("diarista") || clean.includes("faxina") || clean.includes("limpeza")) return "diarista";
  if (clean.includes("associacao") || clean.includes("empresa") || clean.includes("pj")) return "associacao";

  return clean || null;
}

export function normalizePerfilList(rawInput: any): string[] {
  if (!rawInput) return [];

  let items: string[] = [];

  if (Array.isArray(rawInput)) {
    items = rawInput.map(String);
  } else if (typeof rawInput === "string") {
    let str = rawInput.trim();
    if (str.startsWith("{") && str.endsWith("}")) {
      str = str.slice(1, -1);
    }
    if (str.startsWith("[") && str.endsWith("]")) {
      try {
        const parsed = JSON.parse(str);
        if (Array.isArray(parsed)) {
          items = parsed.map(String);
        }
      } catch {
        // continue
      }
    }
    if (items.length === 0) {
      items = str
        .split(/[,;|]/)
        .map((s) => s.trim().replace(/^["']|["']$/g, ""))
        .filter(Boolean);
    }
  }

  const normalized = items
    .map(normalizePerfilItem)
    .filter((id): id is string => Boolean(id));

  return Array.from(new Set(normalized));
}

export async function sha256(message: string): Promise<string> {
  try {
    if (typeof crypto !== "undefined" && crypto.subtle?.digest) {
      const msgBuffer = new TextEncoder().encode(message);
      const hashBuffer = await crypto.subtle.digest("SHA-256", msgBuffer);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
    }
  } catch {
    // Fallback for test environments without subtle crypto
  }
  return "";
}

export function parseUserAgent(userAgent: string) {
  let device_type = "Desktop";
  if (/mobile/i.test(userAgent)) device_type = "Mobile";
  if (/tablet/i.test(userAgent)) device_type = "Tablet";

  let browser = "Outro";
  if (/chrome|crios/i.test(userAgent)) browser = "Chrome";
  else if (/firefox|fxios/i.test(userAgent)) browser = "Firefox";
  else if (/safari/i.test(userAgent) && !/chrome/i.test(userAgent)) browser = "Safari";
  else if (/edge|edg/i.test(userAgent)) browser = "Edge";

  let os = "Outro";
  if (/iphone|ipad|ipod/i.test(userAgent)) os = "iOS";
  else if (/windows/i.test(userAgent)) os = "Windows";
  else if (/macintosh|mac os x/i.test(userAgent)) os = "MacOS";
  else if (/android/i.test(userAgent)) os = "Android";

  return { device_type, browser, os };
}

/* ==============================================================================
   SCHEMA ZOD CANÔNICO DO CADASTRO OFICIAL DA UBT
   ============================================================================== */
export type CadastroTabKey = "pessoa_fisica" | "estabelecimento" | "associacao";

export const cadastroFormSchema = z
  .object({
    tipoPessoa: z.enum(["PF", "PJ"]).default("PF"),
    tipoCadastroTab: z.enum(["pessoa_fisica", "estabelecimento", "associacao"]).default("pessoa_fisica"),

    // Campos específicos PF
    nome: z.string().optional(),
    cpf: z.string().optional(),
    genero: z.enum(["feminino", "masculino", "outro", "nao_informado", ""]).optional(),

    // Campos específicos PJ
    razao_social: z.string().optional(),
    cnpj: z.string().optional(),
    responsavel_nome: z.string().optional(),
    responsavel_cpf: z.string().optional(),

    // Campos Comuns de Contato & Autenticação
    telefone: z.string().min(10, "Informe um WhatsApp válido com DDD"),
    email: z.string().email("E-mail principal inválido").min(5, "E-mail inválido"),
    senha: z.string().min(6, "A senha deve conter no mínimo 6 caracteres"),
    confirmarSenha: z.string().min(1, "Confirme sua senha"),

    // Termos LGPD
    consentimento_lgpd: z.boolean().refine((val) => val === true, {
      message: "Você deve aceitar os Termos de Uso e a Política de Privacidade (LGPD).",
    }),

    // Campos legados mantidos para interoperabilidade completa com outros fluxos
    nome_empresa: z.string().optional(),
    responsavel_legal: z.string().optional(),
    cpf_responsavel: z.string().optional(),
    perfil: z.array(z.string()).optional(),
    perfis: z.array(z.string()).optional(),
    regiao_atuacao: z.string().optional(),
    regioes: z.array(z.string()).optional(),
    bairro: z.string().optional(),
    bairro_residencia: z.string().optional(),
    bairro_moradia: z.string().optional(),
    bairros_atuacao: z.array(z.string()).optional(),
    bairro_trabalho: z.string().optional(),
    bairros_hospedagem: z.array(z.string()).optional(),
    praias: z.array(z.string()).optional(),
    possuiContaMercadoPago: z.boolean().nullable().optional(),
    chave_pix: z.string().optional(),
    tipo_chave_pix: z.string().optional(),
    observacoes: z.string().optional(),
    acceptTerms: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    // 1. Validação de Senha (Confirmação idêntica)
    if (data.senha !== data.confirmarSenha) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "As senhas não conferem.",
        path: ["confirmarSenha"],
      });
    }

    // 2. Validação se Usuário (PF)
    if (data.tipoPessoa === "PF") {
      if (!data.nome || data.nome.trim().length < 3) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "O nome completo deve ter no mínimo 3 caracteres.",
          path: ["nome"],
        });
      }

      const cleanCpf = (data.cpf || "").replace(/\D/g, "");
      if (!data.cpf || cleanCpf.length !== 11 || !isValidCPF(data.cpf)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "CPF inválido. Verifique os dígitos informados.",
          path: ["cpf"],
        });
      }
    }

    // 3. Validação se Associação, ONG ou Entidade (PJ)
    if (data.tipoPessoa === "PJ") {
      const razao = data.razao_social || data.nome_empresa;
      if (!razao || razao.trim().length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Informe a Razão Social ou nome da Entidade.",
          path: ["razao_social"],
        });
      }

      const cleanCnpj = (data.cnpj || "").replace(/\D/g, "");
      if (!data.cnpj || cleanCnpj.length !== 14 || !isValidCNPJ(data.cnpj)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "CNPJ inválido. Verifique os dígitos informados.",
          path: ["cnpj"],
        });
      }

      const respNome = data.responsavel_nome || data.responsavel_legal;
      if (!respNome || respNome.trim().length < 3) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Nome do responsável legal é obrigatório.",
          path: ["responsavel_nome"],
        });
      }

      const cleanCpfResp = (data.responsavel_cpf || data.cpf_responsavel || "").replace(/\D/g, "");
      if (!cleanCpfResp || cleanCpfResp.length !== 11 || !isValidCPF(cleanCpfResp)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "CPF do responsável legal inválido.",
          path: ["responsavel_cpf"],
        });
      }
    }
  });

export const founderFormSchema = cadastroFormSchema;
export type CadastroFormData = z.infer<typeof cadastroFormSchema>;
export type FounderFormData = CadastroFormData;

export interface CadastroFormResult {
  userId?: string | null;
  padrinhoId?: string | null;
  canonicalSlug?: string | null;
  user?: any;
  waitlistData?: any;
}

export interface CadastroFormProps {
  /** Opcional: força um slug de convite (caso omitido, lê automaticamente ?ref= da URL ou sessionStorage "ubt_pending_ref") */
  initialRefSlug?: string | null;
  /** Opcional: ajusta espaçamento/moldura ("embedded" na Home/seções vs "standalone" na página /cadastro) sem alterar comportamento */
  variant?: "embedded" | "standalone";
  /** Opcional: callback disparado após cadastro bem-sucedido */
  onSuccess?: (result: { userId?: string | null; padrinhoId?: string | null; canonicalSlug?: string | null }) => void;
  /** Opcional: classe extra para composição em qualquer layout */
  className?: string;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* ==============================================================================
   COMPONENTE CANÔNICO ÚNICO: <CadastroForm />
   ============================================================================== */
export function CadastroForm({
  initialRefSlug,
  variant = "embedded",
  onSuccess,
  className = "",
}: CadastroFormProps) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { showInstallBtn, isStandalone, isIOS, install } = usePwaInstall();

  // Estados de interface
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitErrorShowLogin, setSubmitErrorShowLogin] = useState(false);
  const [showApprovalModal, setShowApprovalModal] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState(false);
  const [showWelcomeModal, setShowWelcomeModal] = useState(false);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [showGenericGuide, setShowGenericGuide] = useState(false);
  const [copiedReferral, setCopiedReferral] = useState(false);
  const [registeredUser, setRegisteredUser] = useState<{
    id?: string;
    nome?: string;
    email?: string;
    referral_code?: string;
  } | null>(null);
  const [activeLegalDoc, setActiveLegalDoc] = useState<LegalDocumentKey | null>(null);

  // Estado de Apadrinhamento (Referral) — fonte única: resolve_referral_slug_details + resolve_establishment_referral_code
  const [resolvedReferral, setResolvedReferral] = useState<{
    padrinhoId: string;
    displayName: string;
    canonicalSlug: string;
  } | null>(null);
  const [resolvedEstablishmentReferral, setResolvedEstablishmentReferral] = useState<{
    id: string;
    nomeFantasia: string;
    codigoApadrinhamento: string;
  } | null>(null);

  // Resolução do slug na ordem: initialRefSlug → ?ref= da URL → sessionStorage("ubt_pending_ref")
  const rawRefCandidate = (() => {
    if (initialRefSlug && initialRefSlug.trim()) return initialRefSlug.trim();
    const fromUrl = (searchParams.get("ref") || "").trim();
    if (fromUrl) return fromUrl;
    try {
      if (typeof window !== "undefined") {
        return (sessionStorage.getItem(PENDING_REF_STORAGE_KEY) || "").trim();
      }
    } catch {
      // ignore storage errors
    }
    return "";
  })();

  useEffect(() => {
    let isMounted = true;
    const resolveReferral = async () => {
      if (!rawRefCandidate) {
        if (isMounted) {
          setResolvedReferral(null);
          setResolvedEstablishmentReferral(null);
        }
        return;
      }

      const normalized = UUID_PATTERN.test(rawRefCandidate)
        ? rawRefCandidate
        : normalizeReferralSlug(rawRefCandidate);
      if (!normalized) {
        if (isMounted) {
          setResolvedReferral(null);
          setResolvedEstablishmentReferral(null);
        }
        return;
      }

      try {
        if (typeof (supabase as any).rpc !== "function") return;
        const { data, error } = await (supabase as any).rpc(
          "resolve_referral_slug_details",
          { p_slug: normalized },
        );

        if (!isMounted) return;

        if (!error && data && typeof data === "object" && "found" in data && data.found) {
          const details = data as ReferralSlugDetails;
          setResolvedEstablishmentReferral(null);
          if (details.allowed && details.padrinho_id) {
            setResolvedReferral({
              padrinhoId: details.padrinho_id,
              displayName: details.display_name || details.canonical_slug || normalized,
              canonicalSlug: details.canonical_slug || normalized,
            });
          } else {
            setResolvedReferral(null);
          }
          return;
        }

        setResolvedReferral(null);

        // Fallback para código de apadrinhamento de Estabelecimento (PJ)
        const { data: estabData, error: estabErr } = await (supabase as any).rpc(
          "resolve_establishment_referral_code",
          { p_code: normalized },
        );
        if (!isMounted) return;

        if (!estabErr && estabData && typeof estabData === "object" && estabData.found && estabData.id && estabData.nome_fantasia) {
          setResolvedEstablishmentReferral({
            id: String(estabData.id),
            nomeFantasia: String(estabData.nome_fantasia),
            codigoApadrinhamento: String(estabData.codigo_apadrinhamento || normalized),
          });
        } else {
          setResolvedEstablishmentReferral(null);
        }
      } catch (err) {
        console.warn("[CadastroForm] Falha ao resolver convite:", err);
        if (isMounted) {
          setResolvedReferral(null);
          setResolvedEstablishmentReferral(null);
        }
      }
    };

    void resolveReferral();
    return () => {
      isMounted = false;
    };
  }, [rawRefCandidate]);

  const form = useForm<CadastroFormData>({
    resolver: zodResolver(cadastroFormSchema),
    defaultValues: {
      tipoPessoa: "PF",
      tipoCadastroTab: "pessoa_fisica",
      nome: "",
      cpf: "",
      razao_social: "",
      cnpj: "",
      responsavel_nome: "",
      responsavel_cpf: "",
      telefone: "",
      email: "",
      senha: "",
      confirmarSenha: "",
      consentimento_lgpd: true,
    },
    mode: "onBlur",
  });

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = form;

  const currentTipo = watch("tipoPessoa");
  const currentTab: CadastroTabKey = watch("tipoCadastroTab") || (currentTipo === "PF" ? "pessoa_fisica" : "associacao");
  const isPF = currentTab === "pessoa_fisica";
  const isEstabelecimento = currentTab === "estabelecimento";
  const isAssociacao = currentTab === "associacao";
  const consentLgpd = watch("consentimento_lgpd");

  const selectCadastroTab = (tab: CadastroTabKey) => {
    setValue("tipoCadastroTab", tab, { shouldValidate: true });
    setValue("tipoPessoa", tab === "pessoa_fisica" ? "PF" : "PJ", { shouldValidate: true });
  };

  const triggerExaggeratedConfetti = () => {
    try {
      const count = 380;
      const defaults = {
        origin: { y: 0.6 },
        zIndex: 999999,
        colors: ["#00FF66", "#00E5FF", "#FFFFFF", "#FFD700", "#10B981"],
      };

      const fire = (particleRatio: number, opts: confetti.Options) => {
        confetti({
          ...defaults,
          ...opts,
          particleCount: Math.floor(count * particleRatio),
        });
      };

      fire(0.25, { spread: 26, startVelocity: 55 });
      fire(0.2, { spread: 60 });
      fire(0.35, { spread: 100, decay: 0.91, scalar: 0.8 });
      fire(0.1, { spread: 120, startVelocity: 25, decay: 0.92, scalar: 1.2 });
      fire(0.1, { spread: 120, startVelocity: 45 });
    } catch {
      // ignore canvas errors in headless/test environments
    }
  };

  const handlePwaInstallClick = async () => {
    if (isIOS) {
      setShowIosGuide(true);
      return;
    }
    if (showInstallBtn) {
      const result = await install();
      if (result.outcome !== "accepted") {
        setShowGenericGuide(true);
      }
    } else {
      setShowGenericGuide(true);
    }
  };

  const onInvalid = (formErrors: any) => {
    console.warn("[CadastroForm] Erros de validação Zod:", formErrors);
    const errorKeys = Object.keys(formErrors);

    if (errorKeys.length > 0) {
      const firstKey = errorKeys[0];
      const errorMsg = formErrors[firstKey]?.message || "Verifique os campos obrigatórios.";
      toast.error(errorMsg);

      const targetElement = document.getElementById(`field-${firstKey}`);
      if (targetElement) {
        targetElement.scrollIntoView({ behavior: "smooth", block: "center" });
        targetElement.focus();
      }
    }
  };

  const onSubmit = async (values: CadastroFormData) => {
    setIsSubmitting(true);
    setSubmitError(null);
    setSubmitErrorShowLogin(false);

    try {
      const cleanCpf = (values.cpf || "").replace(/\D/g, "");
      const cleanCnpj = (values.cnpj || "").replace(/\D/g, "");
      const cleanCpfResp = (values.responsavel_cpf || values.cpf_responsavel || "").replace(/\D/g, "");
      const nomeFinal = isPF
        ? (values.nome || "").trim()
        : (values.razao_social || values.nome_empresa || "").trim();
      const userRole = isPF ? "morador" : isEstabelecimento ? "estabelecimento" : "associacao";
      const perfilArray = [userRole];

      // Metadados do dispositivo
      const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
      const lang = typeof navigator !== "undefined" ? navigator.language : "pt-BR";
      const screenRes =
        typeof window !== "undefined" && window.screen
          ? `${window.screen.width}x${window.screen.height}`
          : "0x0";
      const now = new Date();
      const createdLocal = now.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
      const ipHashVal = await sha256(`${ua}-${lang}-${screenRes}`);
      const parsedUA = parseUserAgent(ua);

      // Resolução autoritativa do padrinho (usuário ou estabelecimento) no momento do submit
      let finalPadrinhoId: string | null = resolvedReferral?.padrinhoId || null;
      let finalCanonicalSlug: string | null = resolvedReferral?.canonicalSlug || null;
      let finalEstabReferral = resolvedEstablishmentReferral;

      if (!finalPadrinhoId && !finalEstabReferral && rawRefCandidate && typeof (supabase as any).rpc === "function") {
        const normalized = UUID_PATTERN.test(rawRefCandidate)
          ? rawRefCandidate
          : normalizeReferralSlug(rawRefCandidate);
        if (normalized) {
          try {
            const { data: detailsData } = await (supabase as any).rpc(
              "resolve_referral_slug_details",
              { p_slug: normalized },
            );
            const details = detailsData as ReferralSlugDetails | null;
            if (details && typeof details === "object" && "found" in details && details.found) {
              if (details.allowed && details.padrinho_id && UUID_PATTERN.test(details.padrinho_id)) {
                finalPadrinhoId = details.padrinho_id;
                finalCanonicalSlug = details.canonical_slug || normalized;
              } else {
                finalPadrinhoId = null;
                finalCanonicalSlug = null;
              }
            } else {
              // Fallback: código de apadrinhamento de Estabelecimento (PJ)
              const { data: estabData } = await (supabase as any).rpc(
                "resolve_establishment_referral_code",
                { p_code: normalized },
              );
              if (estabData && typeof estabData === "object" && estabData.found && estabData.id && estabData.nome_fantasia) {
                finalEstabReferral = {
                  id: String(estabData.id),
                  nomeFantasia: String(estabData.nome_fantasia),
                  codigoApadrinhamento: String(estabData.codigo_apadrinhamento || normalized),
                };
              }
            }
          } catch (refErr) {
            console.warn("[CadastroForm] Erro ao validar slug no submit:", refErr);
          }
        }
      }

      const generatedRefSlug = generateReferralSlug(nomeFinal, cleanCpf || cleanCnpj || values.email);

      // Payload estrito para public.waitlist
      const waitlistPayload: any = {
        tipo_pessoa: values.tipoPessoa,
        nome: nomeFinal,
        cpf: isPF ? cleanCpf : cleanCpfResp,
        cnpj: isPF ? null : cleanCnpj,
        razao_social: isPF ? null : (values.razao_social || values.nome_empresa)?.trim(),
        responsavel_legal: isPF ? null : (values.responsavel_nome || values.responsavel_legal)?.trim(),
        responsavel_nome: isPF ? null : (values.responsavel_nome || values.responsavel_legal)?.trim(),
        cpf_responsavel: isPF ? null : cleanCpfResp,
        email: values.email.trim().toLowerCase(),
        telefone: values.telefone.trim(),
        cidade: "Ubatuba",
        role: userRole,
        perfil: perfilArray,
        perfis: perfilArray,
        referral_code: generatedRefSlug || null,
        padrinho_id: finalPadrinhoId || null,
        indicado_por_estabelecimento_id: finalEstabReferral?.id || null,
        origem: finalPadrinhoId || finalEstabReferral?.id ? "indicacao" : "direto",
        consentimento_lgpd: true,
        aceita_termos: true,
        status: "pendente_aprovacao",
        cadastro_completo: false,
        created_at_local: createdLocal,
        referer: typeof document !== "undefined" ? document.referrer || null : null,
        ip_hash: ipHashVal,
        device_type: parsedUA.device_type,
        browser: parsedUA.browser,
        os: parsedUA.os,
        updated_at: new Date().toISOString(),
      };

      // 1º Passo: Insert seguro na tabela public.waitlist (sem conflito por telefone para não colidir PF x PJ)
      waitlistPayload.tipo_cadastro = isPF ? "pf" : isEstabelecimento ? "estabelecimento" : "associacao";
      const { data: upsertData, error: upsertError } = await supabase
        .from("waitlist")
        .insert(waitlistPayload)
        .select();

      if (upsertError) {
        console.error("[CadastroForm] Erro no upsert da waitlist:", upsertError);
        throw upsertError;
      }

      const savedRecord = upsertData?.[0] || null;
      const targetLeadId = savedRecord?.id || null;

      let authenticatedUser: any = null;

      // 2º Passo: Auth signUp não-bloqueante (protegido contra HTTP 429 e rate limit de e-mail)
      try {
        const { data: authData, error: authError } = await supabase.auth.signUp({
          email: values.email.trim().toLowerCase(),
          password: values.senha,
          options: {
            data: {
              nome: nomeFinal,
              full_name: nomeFinal,
              tipo_pessoa: values.tipoPessoa,
              tipo_cadastro: waitlistPayload.tipo_cadastro,
              cpf: isPF ? cleanCpf : cleanCpfResp,
              cnpj: isPF ? null : cleanCnpj,
              telefone: values.telefone.trim(),
              genero: isPF && values.genero ? values.genero : undefined,
              role: userRole,
              perfil: perfilArray,
              padrinho_id: finalPadrinhoId || null,
              indicado_por_estabelecimento_id: finalEstabReferral?.id || null,
              referral_slug: finalCanonicalSlug || finalEstabReferral?.codigoApadrinhamento || null,
            },
          },
        });

        if (!authError && authData?.user) {
          authenticatedUser = authData.user;
          if (targetLeadId && authenticatedUser.id) {
            await supabase
              .from("waitlist")
              .update({ user_id: authenticatedUser.id })
              .eq("id", targetLeadId);
          }
        } else if (authError) {
          console.warn("[CadastroForm] Auth SignUp capturado de forma não-bloqueante:", authError);
          const authMsg = authError.message?.toLowerCase() || "";
          if (authMsg.includes("already registered") || authMsg.includes("already exists")) {
            const { data: signInData } = await supabase.auth.signInWithPassword({
              email: values.email.trim().toLowerCase(),
              password: values.senha,
            });
            if (signInData?.user?.id && targetLeadId) {
              authenticatedUser = signInData.user;
              await supabase
                .from("waitlist")
                .update({ user_id: authenticatedUser.id })
                .eq("id", targetLeadId);
            }
          }
        }

        // Sincroniza padrinho_id e perfil base em public.usuarios quando o usuário autenticado existir
        if (authenticatedUser?.id) {
          try {
            await supabase.from("usuarios").upsert(
              {
                id: authenticatedUser.id,
                nome: nomeFinal,
                role: isPF ? "tomador" : isEstabelecimento ? "estabelecimento" : "associacao",
                cpf: isPF ? cleanCpf : cleanCpfResp,
                cnpj: isPF ? null : cleanCnpj,
                telefone: values.telefone.trim(),
                status: "pending",
                padrinho_id: finalPadrinhoId || null,
              },
              { onConflict: "id" },
            );
          } catch (userSyncErr) {
            console.warn("[CadastroForm] Sincronização não-bloqueante de usuarios:", userSyncErr);
          }

          try {
            const profilePatch: Record<string, unknown> = {
              id: authenticatedUser.id,
              name: nomeFinal,
              cpf: isPF ? cleanCpf : cleanCpfResp,
              phone: values.telefone.trim(),
              updated_at: new Date().toISOString(),
            };
            if (isPF && values.genero) {
              profilePatch.genero = values.genero;
            }
            if (finalEstabReferral?.id) {
              profilePatch.indicado_por_estabelecimento_id = finalEstabReferral.id;
            }
            await supabase
              .from("profiles")
              .upsert(profilePatch, { onConflict: "id" });
            await syncCanonicalProfile({
              nome_completo: nomeFinal,
              cpf: isPF ? cleanCpf : cleanCpfResp,
              email: values.email.trim().toLowerCase(),
              telefone: values.telefone.trim(),
              sexo: isPF && values.genero ? values.genero : null,
            });
          } catch (profErr) {
            console.warn("[CadastroForm] Sincronização não-bloqueante de profiles:", profErr);
          }
        }
      } catch (authCatchErr) {
        console.warn("[CadastroForm] Exceção Auth não-bloqueante absorvida:", authCatchErr);
      }

      // 2.1º Passo: Se cadastro for Estabelecimento (PJ), registra registro pendente em public.estabelecimentos (idempotente)
      if (isEstabelecimento && typeof (supabase as any).rpc === "function") {
        try {
          await (supabase as any).rpc("register_pending_estabelecimento_from_signup", {
            p_nome_fantasia: nomeFinal,
            p_razao_social: (values.razao_social || values.nome_empresa || nomeFinal).trim(),
            p_cnpj: cleanCnpj,
            p_responsavel_nome: (values.responsavel_nome || values.responsavel_legal || "").trim(),
            p_responsavel_cpf: cleanCpfResp,
            p_email: values.email.trim().toLowerCase(),
            p_telefone: values.telefone.trim(),
            p_owner_user_id: authenticatedUser?.id || null,
          });
        } catch (estabRegErr) {
          console.warn("[CadastroForm] Registro não-bloqueante de estabelecimento pendente:", estabRegErr);
        }
      }

      // 2.2º Passo: Registra vínculo real de apadrinhamento de Estabelecimento (quando aplicável)
      if (finalEstabReferral?.id) {
        try {
          await (supabase as any).from("estabelecimento_apadrinhamentos").insert({
            estabelecimento_id: finalEstabReferral.id,
            waitlist_id: targetLeadId,
            user_id: authenticatedUser?.id || null,
            codigo_usado: finalEstabReferral.codigoApadrinhamento,
          });
        } catch (apadrinhamentoErr) {
          console.warn("[CadastroForm] Registro não-bloqueante de apadrinhamento de estabelecimento:", apadrinhamentoErr);
        }
      }

      // Limpa convite pendente da sessão após concluir o cadastro
      try {
        sessionStorage.removeItem(PENDING_REF_STORAGE_KEY);
      } catch {
        // ignore storage errors
      }

      // 3º Passo: Celebração, Feedback Visual, Registro Local e Modal de Aprovação
      triggerExaggeratedConfetti();

      toast.success("Cadastro realizado com sucesso! 🎉", {
        description: "Seus dados foram enviados para aprovação da Alta Gestão da UBT.",
        duration: 6000,
        style: {
          background: "#052e16",
          color: "#00FF66",
          border: "1px solid #00FF66",
        },
      });

      trackEvent("founder_lean_signup_success", "marketing", {
        tipo_pessoa: values.tipoPessoa,
        role: userRole,
        has_padrinho: Boolean(finalPadrinhoId),
      });
      logSystem("INFO", "WAITLIST", "founder_lean_signup_success", "success");

      const wData = savedRecord || waitlistPayload;
      const resolvedUserId = authenticatedUser?.id || wData?.id || null;
      const refCode =
        wData?.referral_code ||
        generateReferralSlug(wData?.nome || nomeFinal, resolvedUserId || undefined);

      const recentFounderPayload: RecentFounderSignupState = {
        id: resolvedUserId || targetLeadId || "recent-founder",
        waitlistId: targetLeadId || null,
        nome: wData?.nome || nomeFinal,
        email: wData?.email || values.email.trim().toLowerCase(),
        referral_code: refCode,
        tipoCadastro: waitlistPayload.tipo_cadastro as "pf" | "estabelecimento" | "associacao",
        createdAt: Date.now(),
      };

      try {
        sessionStorage.setItem(
          RECENT_FOUNDER_SIGNUP_KEY,
          JSON.stringify(recentFounderPayload),
        );
      } catch {
        // ignore storage errors
      }

      setRegisteredUser({
        id: resolvedUserId || undefined,
        nome: recentFounderPayload.nome,
        email: recentFounderPayload.email,
        referral_code: refCode,
      });

      onSuccess?.({
        userId: resolvedUserId,
        padrinhoId: finalPadrinhoId || null,
        canonicalSlug: finalCanonicalSlug || null,
      });

      // Fluxo determinístico v1.34.2: redireciona imediatamente para /sou-fundador?boas-vindas=1
      navigate("/sou-fundador?boas-vindas=1", {
        replace: true,
        state: {
          recentFounder: recentFounderPayload,
          showWelcome: true,
        },
      });
    } catch (err: any) {
      console.error("[CadastroForm] Falha na submissão:", err);
      const friendly = translateFriendlySignupError(err);
      setSubmitError(friendly.message);
      setSubmitErrorShowLogin(friendly.showLoginShortcut);
      toast.error(friendly.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const ownReferralLink =
    registeredUser?.referral_code
      ? buildReferralLink(
          registeredUser.referral_code,
          typeof window !== "undefined" ? window.location.origin : "",
        )
      : `${typeof window !== "undefined" ? window.location.origin : ""}/#cadastro`;

  const containerSurface =
    variant === "standalone"
      ? "bg-[#121215] border-zinc-800"
      : "bg-black border-zinc-800";

  return (
    <div data-testid="cadastro-form-root" className={className}>
      {submitSuccess ? (
        <div className="max-w-lg mx-auto rounded-3xl bg-[#121215] border border-zinc-800 p-8 text-center shadow-2xl">
          <div className="w-20 h-20 rounded-full bg-[#00E676]/10 border border-[#00E676]/30 flex items-center justify-center text-[#00E676] mx-auto mb-6">
            <CheckCircle2 size={40} />
          </div>
          <span className="text-[10px] tracking-[0.2em] font-mono text-[#00E676] uppercase block mb-2">
            Sucesso no Cadastro
          </span>
          <h3 className="font-display font-extrabold text-3xl text-white mb-3">
            Cadastro realizado com sucesso! 🎉
          </h3>
          <p className="text-sm text-zinc-300 leading-relaxed font-sans mb-6">
            Seu cadastro foi registrado com sucesso na UBT Serviços. Juntos
            vamos construir uma Ubatuba mais próspera e conectada.
          </p>

          <div className="w-full p-5 rounded-2xl bg-zinc-950 border border-zinc-800 text-left mb-6 flex flex-col gap-3">
            <div className="flex items-center gap-2 text-xs font-bold text-white">
              <Users className="w-4 h-4 text-[#00E676]" />
              <span>Seu Link Exclusivo de Indicação:</span>
            </div>
            <p className="text-[11px] text-zinc-400 font-sans leading-relaxed m-0">
              Ganhe <strong className="text-white">0,5% de comissão</strong>{" "}
              nas corridas e serviços concluídos pelas pessoas que você indicar!
            </p>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={ownReferralLink}
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/60 border border-zinc-800 text-zinc-200 text-xs font-mono select-all outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(ownReferralLink).catch(() => {});
                  setCopiedReferral(true);
                  setTimeout(() => setCopiedReferral(false), 3000);
                }}
                className="px-3.5 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white font-display font-bold text-xs flex items-center gap-1.5 shrink-0 border border-zinc-700 cursor-pointer"
              >
                {copiedReferral ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#00E676]" />
                    <span className="text-[#00E676]">Copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copiar</span>
                  </>
                )}
              </button>
            </div>
            <a
              href={`https://api.whatsapp.com/send?text=${encodeURIComponent(
                `Olá! Conheça a UBT, a plataforma oficial da economia local de Ubatuba.\n\nCadastre-se pelo meu link de indicação:\n${ownReferralLink}`,
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full py-3 rounded-xl font-display font-bold text-xs tracking-wider uppercase bg-[#25D366] hover:bg-[#20bd5a] text-black flex items-center justify-center gap-2"
            >
              <Share2 className="w-4 h-4" />
              <span>Compartilhar no WhatsApp</span>
            </a>
          </div>

          {!isStandalone && (
            <div className="mb-6 p-5 rounded-2xl bg-zinc-950 border border-zinc-800 text-center">
              <h4 className="font-display font-bold text-sm text-white mb-2">
                Deixe a UBT sempre à mão
              </h4>
              <button
                type="button"
                onClick={() => void handlePwaInstallClick()}
                className="px-6 py-2.5 rounded-full bg-[#005BFF] hover:bg-[#005BFF]/90 text-white font-display font-bold text-xs uppercase tracking-wider cursor-pointer"
              >
                Instalar UBT
              </button>
            </div>
          )}

          <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-800 text-[11px] text-zinc-400 leading-relaxed font-sans flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#00E676] shrink-0" />
            Seus dados estão protegidos nos termos estritos da Lei Geral de
            Proteção de Dados (LGPD).
          </div>
        </div>
      ) : (
        <div
          className={`w-full max-w-xl mx-auto rounded-3xl border p-6 sm:p-8 shadow-2xl relative overflow-hidden backdrop-blur-xl ${containerSurface}`}
        >
          {/* Glow Superior Neon */}
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-3/4 h-1 bg-gradient-to-r from-transparent via-[#00FF66] to-transparent opacity-80 blur-sm pointer-events-none" />

          <form onSubmit={handleSubmit(onSubmit, onInvalid)} className="space-y-6" noValidate>
            {/* SELO DE CONVITE CONFIRMADO (integrado via resolve_referral_slug_details) */}
            {resolvedReferral && (
              <div
                data-testid="cadastro-referral-badge"
                className="p-3.5 sm:p-4 rounded-2xl bg-gradient-to-r from-emerald-950/80 via-zinc-900 to-black border border-[#00FF66]/40 shadow-[0_0_20px_rgba(0,255,102,0.15)] flex items-center gap-3"
              >
                <div className="w-10 h-10 rounded-xl bg-[#00FF66]/15 border border-[#00FF66]/30 flex items-center justify-center text-[#00FF66] shrink-0">
                  <Handshake className="w-5 h-5 text-[#00FF66]" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-xs sm:text-sm font-bold text-white flex items-center gap-1.5 flex-wrap">
                    <span>Convite de</span>
                    <span className="text-[#00FF66]">{resolvedReferral.displayName}</span>
                    <span className="font-mono text-xs text-zinc-300">
                      (@{resolvedReferral.canonicalSlug})
                    </span>
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-0.5 truncate">
                    Vínculo de apadrinhamento UBT ativo para este cadastro
                  </div>
                </div>
              </div>
            )}

            {/* SELO DE CONVITE CONFIRMADO POR ESTABELECIMENTO (integrado via resolve_establishment_referral_code) */}
            {!resolvedReferral && resolvedEstablishmentReferral && (
              <div
                data-testid="cadastro-establishment-referral-badge"
                className="p-3.5 sm:p-4 rounded-2xl bg-gradient-to-r from-emerald-950/70 via-zinc-900 to-black border border-[#00E676]/40 shadow-[0_0_20px_rgba(0,230,118,0.12)] flex items-center gap-3"
              >
                <div className="w-10 h-10 rounded-xl bg-[#00E676]/15 border border-[#00E676]/30 flex items-center justify-center text-[#00E676] shrink-0">
                  <Store className="w-5 h-5 text-[#00E676]" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-xs sm:text-sm font-bold text-white flex items-center gap-1.5 flex-wrap">
                    <span>Indicado por</span>
                    <span className="text-[#00E676]">{resolvedEstablishmentReferral.nomeFantasia}</span>
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-0.5 truncate">
                    Cadastro apadrinhado por estabelecimento parceiro UBT
                  </div>
                </div>
              </div>
            )}

            {/* SELETOR: TIPO DE CADASTRO (3 ABAS: PF, ESTABELECIMENTOS, ASSOCIAÇÕES) */}
            <div className="space-y-2">
              <label className="text-[11px] font-mono font-bold text-zinc-400 tracking-wider uppercase block">
                TIPO DE CADASTRO <span className="text-[#00FF66]">*</span>
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {/* Aba 1: Pessoa Física */}
                <button
                  type="button"
                  data-testid="cadastro-tab-pessoa-fisica"
                  aria-pressed={isPF}
                  onClick={() => selectCadastroTab("pessoa_fisica")}
                  className={`p-3.5 rounded-2xl border text-left transition-all relative flex items-center gap-2.5 cursor-pointer ${
                    isPF
                      ? "bg-zinc-900 border-[#00FF66] shadow-[0_0_20px_rgba(0,255,102,0.25)] ring-1 ring-[#00FF66]"
                      : "bg-zinc-950/60 border-zinc-800/80 hover:border-zinc-700 text-zinc-400"
                  }`}
                >
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      isPF ? "bg-[#00FF66]/15 text-[#00FF66]" : "bg-zinc-900 text-zinc-500"
                    }`}
                  >
                    <User className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className={`text-xs font-bold leading-tight ${isPF ? "text-white" : "text-zinc-300"}`}>
                      Pessoa Física
                    </div>
                    <div className="text-[10px] text-zinc-400 leading-snug mt-0.5">
                      Comprador ou vendedor (PF)
                    </div>
                  </div>
                  {isPF && (
                    <div className="w-4 h-4 rounded-full bg-[#00FF66] text-black flex items-center justify-center shrink-0">
                      <Check className="w-3 h-3 stroke-[3]" />
                    </div>
                  )}
                </button>

                {/* Aba 2: Estabelecimentos (Empresas PJ) */}
                <button
                  type="button"
                  data-testid="cadastro-tab-estabelecimento"
                  aria-pressed={isEstabelecimento}
                  onClick={() => selectCadastroTab("estabelecimento")}
                  className={`p-3.5 rounded-2xl border text-left transition-all relative flex items-center gap-2.5 cursor-pointer ${
                    isEstabelecimento
                      ? "bg-zinc-900 border-[#00FF66] shadow-[0_0_20px_rgba(0,255,102,0.25)] ring-1 ring-[#00FF66]"
                      : "bg-zinc-950/60 border-zinc-800/80 hover:border-zinc-700 text-zinc-400"
                  }`}
                >
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      isEstabelecimento ? "bg-[#00FF66]/15 text-[#00FF66]" : "bg-zinc-900 text-zinc-500"
                    }`}
                  >
                    <Store className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className={`text-xs font-bold leading-tight ${isEstabelecimento ? "text-white" : "text-zinc-300"}`}>
                      Estabelecimentos
                    </div>
                    <div className="text-[10px] text-zinc-400 leading-snug mt-0.5">
                      Empresas (PJ)
                    </div>
                  </div>
                  {isEstabelecimento && (
                    <div className="w-4 h-4 rounded-full bg-[#00FF66] text-black flex items-center justify-center shrink-0">
                      <Check className="w-3 h-3 stroke-[3]" />
                    </div>
                  )}
                </button>

                {/* Aba 3: Associações (ONGs e Entidades Profissionais) */}
                <button
                  type="button"
                  data-testid="cadastro-tab-associacao"
                  aria-pressed={isAssociacao}
                  onClick={() => selectCadastroTab("associacao")}
                  className={`p-3.5 rounded-2xl border text-left transition-all relative flex items-center gap-2.5 cursor-pointer ${
                    isAssociacao
                      ? "bg-zinc-900 border-[#00FF66] shadow-[0_0_20px_rgba(0,255,102,0.25)] ring-1 ring-[#00FF66]"
                      : "bg-zinc-950/60 border-zinc-800/80 hover:border-zinc-700 text-zinc-400"
                  }`}
                >
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      isAssociacao ? "bg-[#00FF66]/15 text-[#00FF66]" : "bg-zinc-900 text-zinc-500"
                    }`}
                  >
                    <Building2 className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className={`text-xs font-bold leading-tight ${isAssociacao ? "text-white" : "text-zinc-300"}`}>
                      Associações
                    </div>
                    <div className="text-[10px] text-zinc-400 leading-snug mt-0.5">
                      ONGs e Entidades Profissionais
                    </div>
                  </div>
                  {isAssociacao && (
                    <div className="w-4 h-4 rounded-full bg-[#00FF66] text-black flex items-center justify-center shrink-0">
                      <Check className="w-3 h-3 stroke-[3]" />
                    </div>
                  )}
                </button>
              </div>
            </div>

            {/* CAMPOS CONDICIONAIS: SE USUÁRIO (PF) */}
            {isPF && (
              <div className="space-y-4 pt-2">
                {/* Nome Completo */}
                <div id="field-nome" className="space-y-1.5">
                  <label className="text-[11px] font-mono font-bold text-zinc-400 uppercase tracking-wider block">
                    NOME COMPLETO <span className="text-[#00FF66]">*</span>
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-zinc-500">
                      <User className="w-4 h-4" />
                    </div>
                    <input
                      type="text"
                      placeholder="Seu nome completo"
                      {...register("nome")}
                      className={`w-full pl-10 pr-4 h-12 rounded-xl bg-zinc-950 border ${
                        errors.nome ? "border-red-500 ring-1 ring-red-500/50" : "border-zinc-800 focus:border-[#00FF66]"
                      } text-white placeholder-zinc-600 text-sm focus:outline-none transition-colors font-sans`}
                    />
                  </div>
                  {errors.nome && (
                    <p className="text-[11px] text-red-400 font-sans mt-1">{errors.nome.message}</p>
                  )}
                </div>

                {/* CPF */}
                <div id="field-cpf" className="space-y-1.5">
                  <label className="text-[11px] font-mono font-bold text-zinc-400 uppercase tracking-wider block">
                    CPF <span className="text-[#00FF66]">*</span>
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-zinc-500">
                      <FileText className="w-4 h-4" />
                    </div>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="000.000.000-00"
                      maxLength={14}
                      {...register("cpf", {
                        onChange: (e) => {
                          e.target.value = maskCPF(e.target.value);
                        },
                      })}
                      className={`w-full pl-10 pr-4 h-12 rounded-xl bg-zinc-950 border ${
                        errors.cpf ? "border-red-500 ring-1 ring-red-500/50" : "border-zinc-800 focus:border-[#00FF66]"
                      } text-white placeholder-zinc-600 text-sm font-mono focus:outline-none transition-colors`}
                    />
                  </div>
                  {errors.cpf && (
                    <p className="text-[11px] text-red-400 font-sans mt-1">{errors.cpf.message}</p>
                  )}
                </div>

                {/* Gênero (opcional no cadastro PF) */}
                <div id="field-genero" className="space-y-1.5">
                  <label className="text-[11px] font-mono font-bold text-zinc-400 uppercase tracking-wider block">
                    GÊNERO <span className="text-zinc-500 font-normal">(OPCIONAL)</span>
                  </label>
                  <select
                    data-testid="cadastro-genero-select"
                    aria-label="Gênero"
                    {...register("genero")}
                    className="w-full px-3.5 h-12 rounded-xl bg-zinc-950 border border-zinc-800 focus:border-[#00FF66] text-white text-sm focus:outline-none transition-colors font-sans"
                  >
                    <option value="">Prefiro não informar</option>
                    <option value="feminino">Feminino</option>
                    <option value="masculino">Masculino</option>
                    <option value="outro">Outro</option>
                  </select>
                </div>
              </div>
            )}

            {/* CAMPOS CONDICIONAIS: SE ESTABELECIMENTO OU ASSOCIAÇÃO (PJ) */}
            {!isPF && (
              <div className="space-y-4 pt-2">
                {/* Razão Social / Nome do Estabelecimento ou Entidade */}
                <div id="field-razao_social" className="space-y-1.5">
                  <label className="text-[11px] font-mono font-bold text-zinc-400 uppercase tracking-wider block">
                    {isEstabelecimento
                      ? "RAZÃO SOCIAL / NOME DO ESTABELECIMENTO"
                      : "RAZÃO SOCIAL / NOME DA ENTIDADE"}{" "}
                    <span className="text-[#00FF66]">*</span>
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-zinc-500">
                      {isEstabelecimento ? <Store className="w-4 h-4" /> : <Building2 className="w-4 h-4" />}
                    </div>
                    <input
                      type="text"
                      placeholder={
                        isEstabelecimento
                          ? "Nome oficial do Estabelecimento ou Empresa"
                          : "Nome oficial da Associação ou ONG"
                      }
                      {...register("razao_social")}
                      className={`w-full pl-10 pr-4 h-12 rounded-xl bg-zinc-950 border ${
                        errors.razao_social
                          ? "border-red-500 ring-1 ring-red-500/50"
                          : "border-zinc-800 focus:border-[#00FF66]"
                      } text-white placeholder-zinc-600 text-sm focus:outline-none transition-colors font-sans`}
                    />
                  </div>
                  {errors.razao_social && (
                    <p className="text-[11px] text-red-400 font-sans mt-1">{errors.razao_social.message}</p>
                  )}
                </div>

                {/* CNPJ */}
                <div id="field-cnpj" className="space-y-1.5">
                  <label className="text-[11px] font-mono font-bold text-zinc-400 uppercase tracking-wider block">
                    CNPJ <span className="text-[#00FF66]">*</span>
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-zinc-500">
                      <FileText className="w-4 h-4" />
                    </div>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="00.000.000/0000-00"
                      maxLength={18}
                      {...register("cnpj", {
                        onChange: (e) => {
                          e.target.value = maskCNPJ(e.target.value);
                        },
                      })}
                      className={`w-full pl-10 pr-4 h-12 rounded-xl bg-zinc-950 border ${
                        errors.cnpj ? "border-red-500 ring-1 ring-red-500/50" : "border-zinc-800 focus:border-[#00FF66]"
                      } text-white placeholder-zinc-600 text-sm font-mono focus:outline-none transition-colors`}
                    />
                  </div>
                  {errors.cnpj && (
                    <p className="text-[11px] text-red-400 font-sans mt-1">{errors.cnpj.message}</p>
                  )}
                </div>

                {/* Responsável Legal: Nome */}
                <div id="field-responsavel_nome" className="space-y-1.5">
                  <label className="text-[11px] font-mono font-bold text-zinc-400 uppercase tracking-wider block">
                    NOME DO RESPONSÁVEL LEGAL <span className="text-[#00FF66]">*</span>
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-zinc-500">
                      <User className="w-4 h-4" />
                    </div>
                    <input
                      type="text"
                      placeholder="Nome do representante legal"
                      {...register("responsavel_nome")}
                      className={`w-full pl-10 pr-4 h-12 rounded-xl bg-zinc-950 border ${
                        errors.responsavel_nome
                          ? "border-red-500 ring-1 ring-red-500/50"
                          : "border-zinc-800 focus:border-[#00FF66]"
                      } text-white placeholder-zinc-600 text-sm focus:outline-none transition-colors font-sans`}
                    />
                  </div>
                  {errors.responsavel_nome && (
                    <p className="text-[11px] text-red-400 font-sans mt-1">{errors.responsavel_nome.message}</p>
                  )}
                </div>

                {/* Responsável Legal: CPF */}
                <div id="field-responsavel_cpf" className="space-y-1.5">
                  <label className="text-[11px] font-mono font-bold text-zinc-400 uppercase tracking-wider block">
                    CPF DO RESPONSÁVEL LEGAL <span className="text-[#00FF66]">*</span>
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-zinc-500">
                      <FileText className="w-4 h-4" />
                    </div>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="000.000.000-00"
                      maxLength={14}
                      {...register("responsavel_cpf", {
                        onChange: (e) => {
                          e.target.value = maskCPF(e.target.value);
                        },
                      })}
                      className={`w-full pl-10 pr-4 h-12 rounded-xl bg-zinc-950 border ${
                        errors.responsavel_cpf
                          ? "border-red-500 ring-1 ring-red-500/50"
                          : "border-zinc-800 focus:border-[#00FF66]"
                      } text-white placeholder-zinc-600 text-sm font-mono focus:outline-none transition-colors`}
                    />
                  </div>
                  {errors.responsavel_cpf && (
                    <p className="text-[11px] text-red-400 font-sans mt-1">{errors.responsavel_cpf.message}</p>
                  )}
                </div>
              </div>
            )}

            {/* CAMPOS COMUNS: WHATSAPP E E-MAIL */}
            <div className="space-y-4 pt-2">
              {/* WhatsApp */}
              <div id="field-telefone" className="space-y-1.5">
                <label className="text-[11px] font-mono font-bold text-zinc-400 uppercase tracking-wider block">
                  WHATSAPP <span className="text-[#00FF66]">*</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-zinc-500">
                    <Smartphone className="w-4 h-4" />
                  </div>
                  <input
                    type="tel"
                    inputMode="numeric"
                    placeholder="(12) 99999-9999"
                    maxLength={15}
                    {...register("telefone", {
                      onChange: (e) => {
                        e.target.value = maskPhone(e.target.value);
                      },
                    })}
                    className={`w-full pl-10 pr-4 h-12 rounded-xl bg-zinc-950 border ${
                      errors.telefone ? "border-red-500 ring-1 ring-red-500/50" : "border-zinc-800 focus:border-[#00FF66]"
                    } text-white placeholder-zinc-600 text-sm font-mono focus:outline-none transition-colors`}
                  />
                </div>
                {errors.telefone && (
                  <p className="text-[11px] text-red-400 font-sans mt-1">{errors.telefone.message}</p>
                )}
              </div>

              {/* E-mail Principal */}
              <div id="field-email" className="space-y-1.5">
                <label className="text-[11px] font-mono font-bold text-zinc-400 uppercase tracking-wider block">
                  E-MAIL PRINCIPAL <span className="text-[#00FF66]">*</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-zinc-500">
                    <Mail className="w-4 h-4" />
                  </div>
                  <input
                    type="email"
                    placeholder="seu.email@exemplo.com"
                    {...register("email")}
                    className={`w-full pl-10 pr-4 h-12 rounded-xl bg-zinc-950 border ${
                      errors.email ? "border-red-500 ring-1 ring-red-500/50" : "border-zinc-800 focus:border-[#00FF66]"
                    } text-white placeholder-zinc-600 text-sm focus:outline-none transition-colors font-sans`}
                  />
                </div>
                {errors.email && (
                  <p className="text-[11px] text-red-400 font-sans mt-1">{errors.email.message}</p>
                )}
              </div>
            </div>

            {/* CAMPOS COMUNS: SENHA E CONFIRMAÇÃO */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              {/* Senha */}
              <div id="field-senha" className="space-y-1.5">
                <label className="text-[11px] font-mono font-bold text-zinc-400 uppercase tracking-wider block">
                  SENHA DE ACESSO <span className="text-[#00FF66]">*</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-zinc-500">
                    <Lock className="w-4 h-4" />
                  </div>
                  <input
                    type={showPassword ? "text" : "password"}
                    placeholder="Mínimo 6 caracteres"
                    {...register("senha")}
                    className={`w-full pl-10 pr-10 h-12 rounded-xl bg-zinc-950 border ${
                      errors.senha ? "border-red-500 ring-1 ring-red-500/50" : "border-zinc-800 focus:border-[#00FF66]"
                    } text-white placeholder-zinc-600 text-sm focus:outline-none transition-colors font-sans`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-zinc-500 hover:text-zinc-300 transition-colors cursor-pointer"
                    tabIndex={-1}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {errors.senha && (
                  <p className="text-[11px] text-red-400 font-sans mt-1">{errors.senha.message}</p>
                )}
              </div>

              {/* Confirmar Senha */}
              <div id="field-confirmarSenha" className="space-y-1.5">
                <label className="text-[11px] font-mono font-bold text-zinc-400 uppercase tracking-wider block">
                  CONFIRMAR SENHA <span className="text-[#00FF66]">*</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-zinc-500">
                    <Lock className="w-4 h-4" />
                  </div>
                  <input
                    type={showConfirmPassword ? "text" : "password"}
                    placeholder="Repita sua senha"
                    {...register("confirmarSenha")}
                    className={`w-full pl-10 pr-10 h-12 rounded-xl bg-zinc-950 border ${
                      errors.confirmarSenha
                        ? "border-red-500 ring-1 ring-red-500/50"
                        : "border-zinc-800 focus:border-[#00FF66]"
                    } text-white placeholder-zinc-600 text-sm focus:outline-none transition-colors font-sans`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-zinc-500 hover:text-zinc-300 transition-colors cursor-pointer"
                    tabIndex={-1}
                  >
                    {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {errors.confirmarSenha && (
                  <p className="text-[11px] text-red-400 font-sans mt-1">{errors.confirmarSenha.message}</p>
                )}
              </div>
            </div>

            {/* CHECKBOX LGPD */}
            <div id="field-consentimento_lgpd" className="pt-2">
              <label className="flex items-start gap-3 p-3.5 rounded-2xl bg-zinc-950 border border-zinc-800/80 hover:border-zinc-700 cursor-pointer transition-all select-none">
                <div className="relative flex items-center justify-center mt-0.5">
                  <input
                    type="checkbox"
                    checked={consentLgpd}
                    {...register("consentimento_lgpd")}
                    className="sr-only"
                  />
                  <div
                    className={`w-5 h-5 rounded-lg border flex items-center justify-center transition-all ${
                      consentLgpd
                        ? "bg-[#00FF66] border-[#00FF66] text-black shadow-[0_0_10px_rgba(0,255,102,0.4)]"
                        : "bg-zinc-900 border-zinc-700 text-transparent"
                    }`}
                  >
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  </div>
                </div>
                <div className="text-xs text-zinc-300 font-sans leading-relaxed flex-1">
                  Aceito os{" "}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setActiveLegalDoc("terms");
                    }}
                    className="text-[#00E676] underline hover:text-[#00FF66] bg-transparent border-0 p-0 cursor-pointer font-semibold"
                  >
                    Termos de Uso
                  </button>{" "}
                  e a{" "}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setActiveLegalDoc("privacy");
                    }}
                    className="text-[#00E676] underline hover:text-[#00FF66] bg-transparent border-0 p-0 cursor-pointer font-semibold"
                  >
                    Política de Privacidade
                  </button>{" "}
                  e autorizo o tratamento dos meus dados na plataforma UBT, conforme a LGPD.
                </div>
              </label>
              {errors.consentimento_lgpd && (
                <p className="text-[11px] text-red-400 font-sans mt-1.5 pl-1">{errors.consentimento_lgpd.message}</p>
              )}
            </div>

            {/* AVISO DE ERRO DE SUBMISSÃO SE HOUVER */}
            {submitError && (
              <div
                data-testid="cadastro-submit-error"
                className="p-4 rounded-xl bg-red-950/60 border border-red-800/80 text-red-100 text-xs font-sans space-y-2.5"
              >
                <p className="m-0 leading-relaxed">{submitError}</p>
                {submitErrorShowLogin && (
                  <button
                    type="button"
                    data-testid="cadastro-error-login-link"
                    onClick={() => navigate("/login")}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] font-display font-extrabold text-[11px] uppercase tracking-wider cursor-pointer border-0"
                  >
                    <span>Já sou cadastrado · Ir para Login →</span>
                  </button>
                )}
              </div>
            )}

            {/* BOTÃO DE AÇÃO PRINCIPAL */}
            <div className="pt-2">
              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-14 rounded-xl bg-[#00FF66] text-black font-black uppercase tracking-wider text-base shadow-[0_0_20px_rgba(0,255,102,0.4)] hover:bg-[#00E55C] hover:shadow-[0_0_30px_rgba(0,255,102,0.7)] active:scale-[0.99] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:shadow-none"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>Processando...</span>
                  </>
                ) : (
                  <>
                    <span>Cadastrar</span>
                    <Sparkles className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>

            {/* LINK PARA JÁ CADASTRADO */}
            <div className="text-center pt-2">
              <button
                type="button"
                onClick={() => navigate("/atualizacao-cadastral")}
                className="text-xs font-mono text-zinc-400 hover:text-[#00FF66] transition-colors underline decoration-dotted underline-offset-4 cursor-pointer"
              >
                Já fez sua pré-inscrição? Acesse a validação cadastral
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL DE APROVAÇÃO DA ALTA GESTÃO DA UBT */}
      {showApprovalModal && (
        <div className="fixed inset-0 z-[999999] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md animate-in fade-in duration-200">
          <div className="relative w-full max-w-md bg-zinc-950 border border-[#00FF66]/40 rounded-3xl p-6 sm:p-8 text-center shadow-[0_0_50px_rgba(0,255,102,0.3)] flex flex-col items-center">
            <div className="absolute top-0 left-1/2 -translate-x-1/2 w-48 h-1 bg-gradient-to-r from-transparent via-[#00FF66] to-transparent" />

            <div className="w-16 h-16 rounded-2xl bg-[#00FF66]/10 border border-[#00FF66]/30 flex items-center justify-center text-[#00FF66] mb-4 shadow-[0_0_20px_rgba(0,255,102,0.2)]">
              <ShieldCheck className="w-8 h-8" />
            </div>

            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-950/80 border border-emerald-500/30 text-[10px] font-mono text-[#00FF66] uppercase tracking-wider mb-2">
              <span className="w-2 h-2 rounded-full bg-[#00FF66] animate-ping" />
              <span>Plataforma UBT • Validação Cadastral</span>
            </div>

            <h3 className="font-display font-extrabold text-2xl text-white tracking-tight mb-2">
              Cadastro em Aprovação!
            </h3>

            <p className="text-xs sm:text-sm text-zinc-300 font-sans leading-relaxed mb-4">
              Sua solicitação de cadastro foi registrada com sucesso e enviada para a fila de validação da{" "}
              <strong className="text-white">UBT Serviços</strong>. Em breve você receberá a confirmação de ativação da sua conta e o seu link oficial de apadrinhamento via WhatsApp.
            </p>

            {resolvedReferral && (
              <div className="w-full p-3.5 rounded-2xl bg-emerald-950/60 border border-[#00FF66]/30 mb-6 flex items-center justify-center gap-2 text-xs font-semibold text-[#00FF66] shadow-[0_0_20px_rgba(0,255,102,0.15)]">
                <Handshake className="w-4 h-4 text-[#00FF66] shrink-0" />
                <span>
                  Apadrinhado com sucesso por:{" "}
                  <strong className="text-white">{resolvedReferral.displayName}</strong>
                </span>
              </div>
            )}

            {!resolvedReferral && resolvedEstablishmentReferral && (
              <div className="w-full p-3.5 rounded-2xl bg-emerald-950/60 border border-[#00E676]/30 mb-6 flex items-center justify-center gap-2 text-xs font-semibold text-[#00E676] shadow-[0_0_20px_rgba(0,230,118,0.15)]">
                <Store className="w-4 h-4 text-[#00E676] shrink-0" />
                <span>
                  Indicado por:{" "}
                  <strong className="text-white">{resolvedEstablishmentReferral.nomeFantasia}</strong>
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setShowApprovalModal(false);
                setSubmitSuccess(true);
                setShowWelcomeModal(true);
              }}
              className="w-full h-12 rounded-xl bg-[#00FF66] text-black font-black uppercase tracking-wider text-sm shadow-[0_0_20px_rgba(0,255,102,0.4)] hover:bg-[#00E55C] hover:shadow-[0_0_30px_rgba(0,255,102,0.6)] active:scale-[0.99] transition-all cursor-pointer flex items-center justify-center gap-2"
            >
              <span>Entendido</span>
              <Check className="w-4 h-4 stroke-[3]" />
            </button>
          </div>
        </div>
      )}

      {/* Modais auxiliares pós-cadastro */}
      <WelcomeFundadorModal
        isOpen={showWelcomeModal}
        onClose={() => {
          setShowWelcomeModal(false);
          navigate("/sou-fundador");
        }}
        userName={registeredUser?.nome}
        userEmail={registeredUser?.email}
        userId={registeredUser?.id}
        referralCode={registeredUser?.referral_code}
        ctaText="Concluir"
        onCtaClick={() => {
          setShowWelcomeModal(false);
          navigate("/sou-fundador");
        }}
      />

      <IosInstallModal
        isOpen={showIosGuide}
        onClose={() => setShowIosGuide(false)}
      />

      {showGenericGuide && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-6 bg-black/85 backdrop-blur-sm">
          <div className="relative max-w-sm w-full bg-[#121215] border border-zinc-800 rounded-3xl p-8 shadow-2xl text-center">
            <button
              type="button"
              onClick={() => setShowGenericGuide(false)}
              className="absolute top-4 right-4 p-2 text-zinc-400 hover:text-white bg-transparent border-0 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="w-14 h-14 rounded-full bg-[#005BFF]/10 border border-[#005BFF]/30 flex items-center justify-center text-[#005BFF] mx-auto mb-5">
              <HelpCircle className="w-7 h-7" />
            </div>
            <h3 className="font-display font-extrabold text-xl text-white mb-2">
              Como colocar a UBT no celular
            </h3>
            <p className="text-xs text-zinc-400 leading-relaxed mb-6">
              Toque no menu do navegador e escolha{" "}
              <strong className="text-white">“Adicionar à tela inicial”</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowGenericGuide(false)}
              className="w-full py-3 rounded-xl bg-[#00E676] text-zinc-950 font-display font-bold text-xs uppercase tracking-widest cursor-pointer"
            >
              Entendido
            </button>
          </div>
        </div>
      )}

      <LegalDocumentModal
        documentKey={activeLegalDoc}
        onClose={() => setActiveLegalDoc(null)}
      />
    </div>
  );
}

export default CadastroForm;
