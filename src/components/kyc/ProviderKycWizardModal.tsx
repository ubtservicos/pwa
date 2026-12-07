import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bike,
  Building2,
  Car,
  Check,
  CheckCircle2,
  ExternalLink,
  FileText,
  Loader2,
  Lock,
  MapPin,
  Search,
  ShieldCheck,
  Upload,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useAccessContext } from "@/hooks/useAccessContext";
import { useKycVault } from "@/hooks/useKycVault";
import {
  cleanNonPlaceholderName,
  fetchCanonicalUserPrefill,
  syncCanonicalProfile,
  type CanonicalDocsByTypeMap,
} from "@/hooks/useCanonicalUserPrefill";
import { isValidCPF, maskCNPJ, maskCPF } from "@/utils/masks";
import {
  BAIRROS_UBATUBA,
  PRAIAS_UBATUBA,
  PRAIA_OUTRA_OPTION,
} from "@/lib/ubatubaLocations";
import {
  MercadoPagoConnectBox,
  MP_REGISTRATION_LANDING_URL,
  clearKycWizardResume,
} from "@/components/financeiro/MercadoPagoConnectBox";
import { GpsAddressNumberModal } from "@/components/shared/GpsAddressNumberModal";
import { useGeolocation } from "@/hooks/useGeolocation";
import {
  ARTE_CULTURA_DECLARACAO_VERACIDADE,
  ARTE_CULTURA_NO_INTERMEDIATION_NOTICE,
  ARTE_CULTURA_SEGMENTOS,
  ARTE_CULTURA_TIPOS_ATUACAO,
  type ArteCulturaSegmento,
  type ArteCulturaTipoAtuacao,
} from "@/lib/arteCultura";

export type KycCategoryKey =
  | "mototaxi"
  | "carros"
  | "ambulantes"
  | "diaristas"
  | "beleza"
  | "esportes_bem_estar"
  | "casa_reparos"
  | "adegas"
  | "pizzas"
  | "arte_cultura";

export type DocTipoKey = "rg" | "cnh" | "passaporte" | "rne";

export interface KycWizardStepMeta {
  id: string;
  title: string;
  shortTitle: string;
}

export const KYC_CATEGORY_LABELS: Record<KycCategoryKey, string> = {
  mototaxi: "Mototaxistas",
  carros: "Carros",
  ambulantes: "Ambulantes",
  diaristas: "Diaristas",
  beleza: "Beleza",
  esportes_bem_estar: "Esportes & Bem-estar",
  casa_reparos: "Casa & Reparos",
  adegas: "Adegas",
  pizzas: "Pizzas",
  arte_cultura: "Arte & Cultura",
};

const COMMON_STEPS: KycWizardStepMeta[] = [
  { id: "mp_account", title: "Cadastro no Mercado Pago", shortTitle: "Mercado Pago" },
  { id: "mp_link", title: "Vincular UBT > Mercado Pago", shortTitle: "Vincular MP" },
  { id: "personal_data", title: "Dados Pessoais", shortTitle: "Dados Pessoais" },
];

export function getKycWizardSteps(
  category: KycCategoryKey,
  options?: { isEstablishmentAccount?: boolean },
): KycWizardStepMeta[] {
  if (category === "arte_cultura") {
    return [
      { id: "arte_responsavel", title: "Identificação do Responsável", shortTitle: "Responsável" },
      { id: "arte_troupe", title: "Dados da Troupe / Coletivo", shortTitle: "Troupe" },
      { id: "arte_apoio", title: "Apoio Direto & Declaração", shortTitle: "Declaração" },
    ];
  }
  if (category === "mototaxi" || category === "carros") {
    return [
      ...COMMON_STEPS,
      { id: "driver_docs", title: "Docs do Condutor", shortTitle: "CNH" },
      { id: "vehicle_docs", title: "Docs do Veículo", shortTitle: "CRLV & Foto" },
      { id: "vehicle_data", title: "Dados do Veículo", shortTitle: "Veículo" },
    ];
  }
  if (category === "ambulantes") {
    return [
      ...COMMON_STEPS,
      { id: "id_docs", title: "Documentos", shortTitle: "Documentos" },
      { id: "amb_modality", title: "Modalidade", shortTitle: "Modalidade" },
      { id: "amb_structure", title: "Estrutura", shortTitle: "Estrutura" },
    ];
  }
  if (category === "adegas" || category === "pizzas") {
    // Para Pessoa Física (CPF), removemos tanto "Documentos do Local" (CNPJ/IE/Alvará)
    // quanto "Logística e Área de Atuação" (Bairros atendidos / Motos próprias) — 5 etapas limpas.
    // Documentos PJ, bairros atendidos e frota pertencem exclusivamente à classe Estabelecimento.
    const includeLocalPjDocs = Boolean(options?.isEstablishmentAccount);
    return [
      ...COMMON_STEPS,
      { id: "id_docs", title: "Documentos Pessoais", shortTitle: "Docs Pessoais" },
      { id: "adega_location", title: "Localização", shortTitle: "Localização" },
      ...(includeLocalPjDocs
        ? [
            { id: "adega_business_docs", title: "Documentos do Local", shortTitle: "Docs do Local" },
            { id: "adega_logistics", title: "Logística e Área de Atuação", shortTitle: "Logística" },
          ]
        : []),
    ];
  }
  // diaristas, beleza, esportes_bem_estar, casa_reparos
  return [
    ...COMMON_STEPS,
    { id: "id_docs", title: "Documentos", shortTitle: "Documentos" },
  ];
}

const DOC_TIPO_OPTIONS: Array<{ value: DocTipoKey; label: string }> = [
  { value: "rg", label: "RG" },
  { value: "cnh", label: "CNH" },
  { value: "passaporte", label: "Passaporte" },
  { value: "rne", label: "RNE" },
];

const AMBULANTE_ESTRUTURAS = [
  { value: "carrinho", label: "Carrinho" },
  { value: "quiosque", label: "Quiosque" },
  { value: "isopor", label: "Isopor" },
  { value: "barraca", label: "Barraca" },
  { value: "bicicleta", label: "Bicicleta" },
  { value: "outro", label: "Outro" },
] as const;

const MOTO_SUBTIPOS = ["Street / Urbana", "Trail / Enduro", "Scooter", "Custom / Outro"];
const CARRO_SUBTIPOS = ["Hatch", "Sedan", "SUV", "Minivan / 7 lugares", "Picape / Utilitário"];

function maskPlate(raw: string): string {
  const clean = raw.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 7);
  if (clean.length > 3) {
    return `${clean.slice(0, 3)}-${clean.slice(3)}`;
  }
  return clean;
}

function maskCep(raw: string): string {
  const digits = raw.replace(/\D/g, "").slice(0, 8);
  if (digits.length > 5) return `${digits.slice(0, 5)}-${digits.slice(5)}`;
  return digits;
}

interface KycUploadSlotProps {
  testId: string;
  label: string;
  hint?: string;
  valueUrl: string;
  uploading: boolean;
  reusedFromProfile?: boolean;
  onSelectFile: (file: File) => void;
}

function KycUploadSlot({
  testId,
  label,
  hint,
  valueUrl,
  uploading,
  reusedFromProfile = false,
  onSelectFile,
}: KycUploadSlotProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const hasFile = Boolean(valueUrl);

  return (
    <div className="space-y-1.5">
      <input
        ref={inputRef}
        data-testid={`${testId}-input`}
        type="file"
        accept="image/*,application/pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onSelectFile(f);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        data-testid={testId}
        disabled={uploading}
        onClick={() => inputRef.current?.click()}
        className={`w-full rounded-2xl p-4 border-2 border-dashed flex items-center gap-3 text-left transition-colors cursor-pointer ${
          hasFile
            ? "bg-[#00E676]/[0.07] border-[#00E676]/60"
            : "bg-[#121215] border-zinc-700 hover:border-zinc-500"
        }`}
      >
        <div
          className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
            hasFile ? "bg-[#00E676]/20 text-[#00E676]" : "bg-zinc-900 text-zinc-400"
          }`}
        >
          {uploading ? (
            <Loader2 size={20} className="animate-spin text-[#00E676]" />
          ) : hasFile ? (
            <CheckCircle2 size={20} />
          ) : (
            <Upload size={20} />
          )}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="text-sm font-bold text-white m-0 truncate">{label}</p>
            {hasFile && reusedFromProfile && (
              <span
                data-testid={`${testId}-reused-badge`}
                className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#00E676]/15 border border-[#00E676]/40 text-[10px] font-bold text-[#00E676] shrink-0"
              >
                Já cadastrado ✓
              </span>
            )}
          </div>
          <p className="text-xs text-zinc-400 m-0 mt-0.5">
            {uploading
              ? "Enviando documento..."
              : hasFile
                ? reusedFromProfile
                  ? "Já cadastrado no seu perfil · Toque para substituir se desejar"
                  : "Arquivo enviado · Toque para substituir"
                : hint || "Toque para enviar foto ou PDF (câmera/galeria)"}
          </p>
        </div>
        {hasFile && !valueUrl.toLowerCase().endsWith(".pdf") && (
          <img
            src={valueUrl}
            alt={label}
            className="w-11 h-11 rounded-lg object-cover border border-zinc-700 shrink-0"
          />
        )}
      </button>
    </div>
  );
}

export interface ProviderKycWizardModalProps {
  isOpen: boolean;
  category: KycCategoryKey;
  /** Etapa inicial (1-based). Usado na retomada pós-OAuth do Mercado Pago. */
  initialStep?: number;
  /** Rota atual para retornar após o callback OAuth do Mercado Pago. */
  returnPath?: string;
  /** Override opcional indicando cadastro PJ institucional (mantém Docs do Local). PF = false. */
  isEstablishmentAccount?: boolean;
  onClose: () => void;
  /** Disparado ao concluir com sucesso a gravação do KYC. */
  onComplete?: (category: KycCategoryKey) => void;
}

export function ProviderKycWizardModal({
  isOpen,
  category,
  initialStep = 1,
  returnPath = "/app/prestador/home",
  isEstablishmentAccount,
  onClose,
  onComplete,
}: ProviderKycWizardModalProps) {
  const user = useCurrentUser();
  const { context: accessCtx } = useAccessContext();
  const { vault } = useKycVault();
  const { address: gpsAddress } = useGeolocation();

  const resolvedIsEstablishmentAccount =
    isEstablishmentAccount !== undefined
      ? Boolean(isEstablishmentAccount)
      : Boolean(accessCtx?.is_cnpj);

  const steps = useMemo(
    () =>
      getKycWizardSteps(category, {
        isEstablishmentAccount: resolvedIsEstablishmentAccount,
      }),
    [category, resolvedIsEstablishmentAccount],
  );
  const totalSteps = steps.length;

  const [step, setStep] = useState<number>(Math.min(Math.max(initialStep, 1), totalSteps));
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savingStep, setSavingStep] = useState(false);
  const [uploadingField, setUploadingField] = useState<string | null>(null);

  // Passo 1 & 2 — Mercado Pago
  const [hasMpAccount, setHasMpAccount] = useState<"yes" | "no" | null>(
    initialStep >= 2 ? "yes" : null,
  );
  const [mpConnected, setMpConnected] = useState(false);

  // Passo 3 — Dados Pessoais (public.profiles + prefill canônico imediato; nunca usa 'Visitante')
  const [fullName, setFullName] = useState(() => cleanNonPlaceholderName(user?.name));
  const [cpf, setCpf] = useState("");
  const [email, setEmail] = useState(() => user?.email || "");
  const [dataNascimento, setDataNascimento] = useState("");
  const [genero, setGenero] = useState<string>("");
  const [genderLockedByKyc, setGenderLockedByKyc] = useState(false);

  // Moto & Carro (Passos 4, 5 e 6)
  const [cnhFrenteUrl, setCnhFrenteUrl] = useState("");
  const [cnhVersoUrl, setCnhVersoUrl] = useState("");
  const [selfieCnhUrl, setSelfieCnhUrl] = useState("");
  const [crlvUrl, setCrlvUrl] = useState("");
  const [fotoVeiculoPlacaUrl, setFotoVeiculoPlacaUrl] = useState("");
  const [placa, setPlaca] = useState("");
  const [marcaModelo, setMarcaModelo] = useState("");
  const [cor, setCor] = useState("");
  const [subtipoVeiculo, setSubtipoVeiculo] = useState("");
  const [qtdPortas, setQtdPortas] = useState<number>(4);
  const [arCondicionado, setArCondicionado] = useState(false);
  const [earCnh, setEarCnh] = useState(false);

  // Documentos genéricos (Ambulantes, Diaristas, Beleza, Esportes, Casa, Adegas)
  const [docTipo, setDocTipo] = useState<DocTipoKey>("rg");
  const [docFrenteUrl, setDocFrenteUrl] = useState("");
  const [docVersoUrl, setDocVersoUrl] = useState("");
  const [selfieDocUrl, setSelfieDocUrl] = useState("");

  // Ambulantes (Passos 5 e 6)
  const [aceitaEntrega, setAceitaEntrega] = useState(true);
  const [aceitaRetirada, setAceitaRetirada] = useState(true);
  const [taxaEntrega, setTaxaEntrega] = useState("0,00");
  const [praiaSearch, setPraiaSearch] = useState("");
  const [praiaAtuacao, setPraiaAtuacao] = useState("Praia Grande");
  const [praiaOutra, setPraiaOutra] = useState("");
  const [tipoEstrutura, setTipoEstrutura] = useState<string>("carrinho");
  const [tipoEstruturaOutro, setTipoEstruturaOutro] = useState("");

  // Adegas (Passos 5, 6 e 7)
  const [cep, setCep] = useState("");
  const [loadingCep, setLoadingCep] = useState(false);
  const [rua, setRua] = useState("");
  const [numero, setNumero] = useState("");
  const [bairro, setBairro] = useState("");
  const [cidade, setCidade] = useState("Ubatuba");
  const [estado, setEstado] = useState("SP");
  const [showGpsModal, setShowGpsModal] = useState(false);
  const [cnpj, setCnpj] = useState("");
  const [cnpjDocUrl, setCnpjDocUrl] = useState("");
  const [inscricaoEstadual, setInscricaoEstadual] = useState("");
  const [inscricaoEstadualDocUrl, setInscricaoEstadualDocUrl] = useState("");
  const [alvaraFuncionamentoUrl, setAlvaraFuncionamentoUrl] = useState("");
  const [bairroSearch, setBairroSearch] = useState("");
  const [bairrosAtendidos, setBairrosAtendidos] = useState<string[]>([]);
  const [deliveryVehicleChoice, setDeliveryVehicleChoice] = useState<"sim" | "nao" | null>(null);
  const [veiculosEntrega, setVeiculosEntrega] = useState<string[]>([]);

  // Arte & Cultura — Cadastro Leve Antifraude (3 etapas, zero Mercado Pago)
  const [arteNomeEntidade, setArteNomeEntidade] = useState("");
  const [arteTipoAtuacao, setArteTipoAtuacao] = useState<ArteCulturaTipoAtuacao>("coletivo");
  const [arteSegmento, setArteSegmento] = useState<ArteCulturaSegmento>("musica");
  const [arteDescricao, setArteDescricao] = useState("");
  const [arteLinkRedeSocial, setArteLinkRedeSocial] = useState("");
  const [arteCnpj, setArteCnpj] = useState("");
  const [arteCnpjDocUrl, setArteCnpjDocUrl] = useState("");
  const [arteChavePix, setArteChavePix] = useState("");
  const [arteTitularPix, setArteTitularPix] = useState("");
  const [arteDeclaracaoAceita, setArteDeclaracaoAceita] = useState(false);

  // Rastreia documentos pessoais estritamente isolados por tipo (CNH ≠ RG ≠ Passaporte ≠ RNE)
  const [savedDocsByType, setSavedDocsByType] = useState<CanonicalDocsByTypeMap>({});
  const [draftDocsByType, setDraftDocsByType] = useState<CanonicalDocsByTypeMap>({});
  const [reusedPersonalDocs, setReusedPersonalDocs] = useState({
    docFrente: false,
    docVerso: false,
    selfieDoc: false,
    cnhFrente: false,
    cnhVerso: false,
    cnhSelfie: false,
  });

  const hasSavedDocsForType = useCallback(
    (tipo: DocTipoKey): boolean => {
      const b = savedDocsByType[tipo];
      return Boolean(b?.frente_url && b?.verso_url && b?.selfie_url);
    },
    [savedDocsByType],
  );

  const handleSelectDocTipo = useCallback(
    (nextType: DocTipoKey) => {
      if (nextType === docTipo) return;

      // Salva rascunho atual do tipo anterior (caso usuário tenha enviado arquivos nesta sessão)
      const nextDrafts: CanonicalDocsByTypeMap = { ...draftDocsByType };
      if (docFrenteUrl || docVersoUrl || selfieDocUrl) {
        nextDrafts[docTipo] = {
          frente_url: docFrenteUrl,
          verso_url: docVersoUrl,
          selfie_url: selfieDocUrl,
        };
      }
      setDraftDocsByType(nextDrafts);
      setDocTipo(nextType);

      // Carrega EXCLUSIVAMENTE os arquivos do tipo selecionado (rascunho da sessão ou salvo no perfil)
      const savedBucket = savedDocsByType[nextType];
      const draftBucket = nextDrafts[nextType];
      const targetFrente = draftBucket?.frente_url || savedBucket?.frente_url || "";
      const targetVerso = draftBucket?.verso_url || savedBucket?.verso_url || "";
      const targetSelfie = draftBucket?.selfie_url || savedBucket?.selfie_url || "";

      setDocFrenteUrl(targetFrente);
      setDocVersoUrl(targetVerso);
      setSelfieDocUrl(targetSelfie);

      setReusedPersonalDocs((prev) => ({
        ...prev,
        docFrente: Boolean(savedBucket?.frente_url && targetFrente === savedBucket.frente_url),
        docVerso: Boolean(savedBucket?.verso_url && targetVerso === savedBucket.verso_url),
        selfieDoc: Boolean(savedBucket?.selfie_url && targetSelfie === savedBucket.selfie_url),
      }));
    },
    [docTipo, docFrenteUrl, docVersoUrl, selfieDocUrl, draftDocsByType, savedDocsByType],
  );

  useEffect(() => {
    if (!isOpen) return;
    setStep(Math.min(Math.max(initialStep, 1), totalSteps));
    setErrorMsg(null);
    if (initialStep >= 2) {
      setHasMpAccount("yes");
    }
  }, [isOpen, initialStep, totalSteps, category]);

  // Pré-carrega TODOS os dados canônicos consolidados (pessoais, docs KYC, endereço e PJ/estabelecimento)
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    // Garante e-mail e nome real já no primeiro tick antes mesmo da RPC concluir (nunca 'Visitante')
    if (user?.email) setEmail((prev) => prev || user.email);
    const cleanUserName = cleanNonPlaceholderName(user?.name);
    if (cleanUserName) setFullName((prev) => cleanNonPlaceholderName(prev) || cleanUserName);

    const loadCanonicalPrefill = async () => {
      try {
        const prefill = await fetchCanonicalUserPrefill({
          uid: user?.uid,
          name: cleanUserName,
          email: user?.email,
          phone: user?.phone,
        });

        if (cancelled) return;

        // 1. Dados Pessoais
        const cleanCanonicalName = cleanNonPlaceholderName(prefill.personal.nome_completo);
        if (cleanCanonicalName) {
          setFullName((prev) => cleanNonPlaceholderName(prev) || cleanCanonicalName);
        }
        if (prefill.personal.cpf) {
          setCpf((prev) => prev || maskCPF(prefill.personal.cpf));
        }
        if (prefill.personal.email) {
          setEmail((prev) => prev || prefill.personal.email);
        }
        if (prefill.personal.data_nascimento) {
          setDataNascimento((prev) => prev || prefill.personal.data_nascimento);
        }
        if (prefill.personal.sexo) {
          setGenero((prev) => prev || prefill.personal.sexo);
        }
        setGenderLockedByKyc(Boolean(prefill.gender_locked_by_kyc));

        // 2. Documentos Pessoais estritamente segregados por tipo (CNH ≠ RG ≠ Passaporte ≠ RNE)
        const docs = prefill.documents;
        const byTypeMap: CanonicalDocsByTypeMap = { ...(docs.by_type || {}) };
        if ((docs.cnh_frente_url || docs.cnh_verso_url || docs.cnh_selfie_url) && !byTypeMap.cnh) {
          byTypeMap.cnh = {
            frente_url: docs.cnh_frente_url,
            verso_url: docs.cnh_verso_url,
            selfie_url: docs.cnh_selfie_url,
          };
        }
        setSavedDocsByType(byTypeMap);

        const initialDocTipo: DocTipoKey =
          (["rg", "cnh", "passaporte", "rne"].includes(docs.doc_tipo) &&
          byTypeMap[docs.doc_tipo as DocTipoKey]
            ? (docs.doc_tipo as DocTipoKey)
            : byTypeMap.cnh
              ? "cnh"
              : byTypeMap.rg
                ? "rg"
                : byTypeMap.passaporte
                  ? "passaporte"
                  : byTypeMap.rne
                    ? "rne"
                    : "rg");

        setDocTipo(initialDocTipo);
        if (docs.ear_cnh) {
          setEarCnh(true);
        }

        const primaryBucket = byTypeMap[initialDocTipo];
        if (docs.cnh_frente_url) setCnhFrenteUrl((prev) => prev || docs.cnh_frente_url);
        if (docs.cnh_verso_url) setCnhVersoUrl((prev) => prev || docs.cnh_verso_url);
        if (docs.cnh_selfie_url) setSelfieCnhUrl((prev) => prev || docs.cnh_selfie_url);

        setDocFrenteUrl(primaryBucket?.frente_url || "");
        setDocVersoUrl(primaryBucket?.verso_url || "");
        setSelfieDocUrl(primaryBucket?.selfie_url || "");

        setReusedPersonalDocs({
          docFrente: Boolean(primaryBucket?.frente_url),
          docVerso: Boolean(primaryBucket?.verso_url),
          selfieDoc: Boolean(primaryBucket?.selfie_url),
          cnhFrente: Boolean(docs.cnh_frente_url),
          cnhVerso: Boolean(docs.cnh_verso_url),
          cnhSelfie: Boolean(docs.cnh_selfie_url),
        });

        // 3. Localização / Endereço (Adegas & Pizzas)
        const addr = prefill.address;
        if (addr.cep) setCep((prev) => prev || maskCep(addr.cep));
        if (addr.rua) setRua((prev) => prev || addr.rua);
        if (addr.numero) setNumero((prev) => prev || addr.numero);
        if (addr.bairro) setBairro((prev) => prev || addr.bairro);
        if (addr.cidade) setCidade((prev) => (prev && prev !== "Ubatuba" ? prev : addr.cidade));
        if (addr.estado) setEstado((prev) => (prev && prev !== "SP" ? prev : addr.estado));

        // 4. Dados PJ / Estabelecimento & Arte & Cultura
        const biz = prefill.business;
        if (biz.cnpj) {
          const maskedCnpj = maskCNPJ(biz.cnpj);
          setCnpj((prev) => prev || maskedCnpj);
          setArteCnpj((prev) => prev || maskedCnpj);
        }
        if (biz.cnpj_doc_url) {
          setCnpjDocUrl((prev) => prev || biz.cnpj_doc_url);
          setArteCnpjDocUrl((prev) => prev || biz.cnpj_doc_url);
        }
        if (biz.inscricao_estadual) {
          setInscricaoEstadual((prev) => prev || biz.inscricao_estadual);
        }
        if (biz.inscricao_estadual_doc_url) {
          setInscricaoEstadualDocUrl((prev) => prev || biz.inscricao_estadual_doc_url);
        }
        if (biz.alvara_funcionamento_url) {
          setAlvaraFuncionamentoUrl((prev) => prev || biz.alvara_funcionamento_url);
        }
        if (biz.bairros_atendidos.length > 0) {
          setBairrosAtendidos((prev) => (prev.length > 0 ? prev : biz.bairros_atendidos));
        }
        if (biz.nome_fantasia) {
          setArteNomeEntidade((prev) => prev || biz.nome_fantasia);
        }
        if (biz.chave_pix_doacao) {
          setArteChavePix((prev) => prev || biz.chave_pix_doacao);
        }
        if (biz.titular_pix_doacao) {
          setArteTitularPix((prev) => prev || biz.titular_pix_doacao);
        }
      } catch (err) {
        console.warn("[ProviderKycWizard] Erro ao carregar pré-preenchimento canônico:", err);
      }
    };

    void loadCanonicalPrefill();
    return () => {
      cancelled = true;
    };
  }, [isOpen, user?.uid, user?.name, user?.email, user?.phone]);

  // Aproveita documentos do cofre KYC respeitando estritamente o tipo selecionado (nunca mistura CNH em RG/Passaporte/RNE)
  useEffect(() => {
    if (!isOpen || !vault) return;
    if (!cnhFrenteUrl && vault.cnhFrenteUrl) setCnhFrenteUrl(vault.cnhFrenteUrl);
    if (!cnhVersoUrl && vault.cnhVersoUrl) setCnhVersoUrl(vault.cnhVersoUrl);
    if (!selfieCnhUrl && vault.selfieUrl) setSelfieCnhUrl(vault.selfieUrl);

    if (docTipo === "cnh") {
      if (!docFrenteUrl && vault.cnhFrenteUrl) setDocFrenteUrl(vault.cnhFrenteUrl);
      if (!docVersoUrl && vault.cnhVersoUrl) setDocVersoUrl(vault.cnhVersoUrl);
      if (!selfieDocUrl && vault.cnhFrenteUrl && vault.selfieUrl) setSelfieDocUrl(vault.selfieUrl);
    } else if (docTipo === "rg" && !vault.cnhFrenteUrl && Object.keys(savedDocsByType).length === 0) {
      if (!docFrenteUrl && vault.rgCnhFrenteUrl) setDocFrenteUrl(vault.rgCnhFrenteUrl);
      if (!docVersoUrl && vault.rgCnhVersoUrl) setDocVersoUrl(vault.rgCnhVersoUrl);
      if (!selfieDocUrl && vault.rgCnhFrenteUrl && vault.selfieUrl) setSelfieDocUrl(vault.selfieUrl);
    }
  }, [isOpen, vault, docTipo, savedDocsByType, cnhFrenteUrl, cnhVersoUrl, selfieCnhUrl, docFrenteUrl, docVersoUrl, selfieDocUrl]);

  const handleUploadFile = useCallback(
    async (fieldKey: string, file: File, onUrl: (url: string) => void) => {
      setUploadingField(fieldKey);
      setErrorMsg(null);
      try {
        const uid = user?.uid || (await supabase.auth.getUser()).data.user?.id || "anon";
        const ext = (file.name.split(".").pop() || "jpg").replace(/[^a-zA-Z0-9]/g, "");
        const storagePath = `${uid}/${category}/${fieldKey}_${Date.now()}.${ext}`;

        const { error: uploadErr } = await supabase.storage
          .from("kyc-documents")
          .upload(storagePath, file, { upsert: true });

        if (uploadErr) throw uploadErr;

        const { data: pubData } = supabase.storage
          .from("kyc-documents")
          .getPublicUrl(storagePath);

        if (!pubData?.publicUrl) {
          throw new Error("Não foi possível obter a URL pública do documento enviado.");
        }
        onUrl(pubData.publicUrl);
      } catch (err: any) {
        setErrorMsg(err?.message || "Falha ao enviar o documento. Tente novamente.");
      } finally {
        setUploadingField(null);
      }
    },
    [user?.uid, category],
  );

  const handleLookupCep = async (rawCep: string) => {
    const clean = rawCep.replace(/\D/g, "");
    if (clean.length !== 8) return;
    setLoadingCep(true);
    try {
      const resp = await fetch(`https://viacep.com.br/ws/${clean}/json/`);
      const data = await resp.json();
      if (data && !data.erro) {
        if (data.logradouro) setRua(data.logradouro);
        if (data.bairro) setBairro(data.bairro);
        if (data.localidade) setCidade(data.localidade);
        if (data.uf) setEstado(data.uf);
      }
    } catch {
      // preenchimento manual segue livre
    } finally {
      setLoadingCep(false);
    }
  };

  const filteredPraias = useMemo(() => {
    const q = praiaSearch.trim().toLowerCase();
    if (!q) return PRAIAS_UBATUBA;
    const matches = PRAIAS_UBATUBA.filter(
      (p) => p === PRAIA_OUTRA_OPTION || p.toLowerCase().includes(q),
    );
    return matches;
  }, [praiaSearch]);

  const filteredBairros = useMemo(() => {
    const q = bairroSearch.trim().toLowerCase();
    if (!q) return BAIRROS_UBATUBA;
    return BAIRROS_UBATUBA.filter((b) => b.toLowerCase().includes(q));
  }, [bairroSearch]);

  const toggleBairro = (name: string) => {
    setBairrosAtendidos((prev) =>
      prev.includes(name) ? prev.filter((b) => b !== name) : [...prev, name],
    );
  };

  const toggleVeiculoEntrega = (tipo: "moto" | "carro") => {
    setDeliveryVehicleChoice("sim");
    setVeiculosEntrega((prev) =>
      prev.includes(tipo) ? prev.filter((v) => v !== tipo) : [...prev, tipo],
    );
  };

  const currentStepMeta = steps[step - 1] || steps[0];

  const validateCurrentStep = (): string | null => {
    switch (currentStepMeta.id) {
      case "mp_account":
        if (!hasMpAccount) return "Informe se você já possui conta no Mercado Pago.";
        return null;
      case "mp_link":
        if (!mpConnected) {
          return "Vincule sua conta do Mercado Pago antes de avançar para a próxima etapa.";
        }
        return null;
      case "personal_data": {
        if (fullName.trim().length < 3) return "Informe seu nome completo.";
        const cpfDigits = cpf.replace(/\D/g, "");
        if (!isValidCPF(cpfDigits)) return "Informe um CPF válido com 11 dígitos.";
        if (!email.trim() || !email.includes("@")) return "Informe um e-mail válido.";
        if (!dataNascimento) return "Informe sua data de nascimento.";
        if (!genero) return "Selecione seu sexo/gênero.";
        return null;
      }
      case "driver_docs":
        if (!cnhFrenteUrl || !cnhVersoUrl || !selfieCnhUrl) {
          return "Envie CNH Frente, CNH Verso e a foto segurando a CNH.";
        }
        return null;
      case "vehicle_docs":
        if (!crlvUrl || !fotoVeiculoPlacaUrl) {
          return "Envie o CRLV e a foto do veículo mostrando a placa.";
        }
        return null;
      case "vehicle_data":
        if (placa.replace(/[^A-Za-z0-9]/g, "").length < 7) return "Informe a placa completa do veículo.";
        if (marcaModelo.trim().length < 2) return "Informe a marca e modelo do veículo.";
        if (cor.trim().length < 2) return "Informe a cor do veículo.";
        if (!subtipoVeiculo.trim()) return "Selecione o subtipo do veículo.";
        if (category === "carros" && (!qtdPortas || qtdPortas < 2)) {
          return "Informe a quantidade de portas do carro.";
        }
        return null;
      case "id_docs":
        if (!docFrenteUrl || !docVersoUrl || !selfieDocUrl) {
          return "Envie a frente, o verso e a foto segurando o documento selecionado.";
        }
        return null;
      case "amb_modality":
        if (!aceitaEntrega && !aceitaRetirada) {
          return "Selecione ao menos uma modalidade (Entrega ou Retirada no balcão).";
        }
        if (aceitaEntrega) {
          const parsedFee = Number(taxaEntrega.replace(",", ".").trim());
          if (!Number.isFinite(parsedFee) || parsedFee < 0) {
            return "Informe uma taxa de entrega válida (R$ 0,00 ou maior).";
          }
        }
        return null;
      case "amb_structure":
        if (!praiaAtuacao) return "Selecione a praia de atuação.";
        if (praiaAtuacao === PRAIA_OUTRA_OPTION && praiaOutra.trim().length < 2) {
          return "Informe o nome da praia no campo livre.";
        }
        if (!tipoEstrutura) return "Selecione o tipo de estrutura.";
        if (tipoEstrutura === "outro" && tipoEstruturaOutro.trim().length < 2) {
          return "Descreva o tipo de estrutura no campo livre.";
        }
        return null;
      case "adega_location":
        if (cep.replace(/\D/g, "").length < 8) return "Informe um CEP válido com 8 dígitos.";
        if (rua.trim().length < 2) return "Informe a rua do estabelecimento.";
        if (numero.trim().length < 1) return "Informe o número do endereço.";
        if (bairro.trim().length < 2) return "Informe o bairro.";
        if (cidade.trim().length < 2 || estado.trim().length < 2) {
          return "Informe a cidade e o estado.";
        }
        return null;
      case "adega_business_docs":
        if (cnpj.replace(/\D/g, "").length !== 14) return "Informe um CNPJ válido com 14 dígitos.";
        if (!cnpjDocUrl) return "Envie o comprovante/cartão CNPJ.";
        if (!inscricaoEstadual.trim() || !inscricaoEstadualDocUrl) {
          return "Informe a Inscrição Estadual e envie o documento comprobatório.";
        }
        if (!alvaraFuncionamentoUrl) return "Envie o Alvará de Funcionamento.";
        return null;
      case "adega_logistics":
        if (bairrosAtendidos.length === 0) {
          return "Selecione ao menos 1 bairro atendido.";
        }
        if (!deliveryVehicleChoice) {
          return "Informe se possui moto ou carro para entregas.";
        }
        if (deliveryVehicleChoice === "sim" && veiculosEntrega.length === 0) {
          return "Selecione Moto e/ou Carro para entregas.";
        }
        return null;
      case "arte_responsavel": {
        if (fullName.trim().length < 3) return "Informe o nome completo do responsável.";
        const cpfDigits = cpf.replace(/\D/g, "");
        if (!isValidCPF(cpfDigits)) return "Informe um CPF válido com 11 dígitos.";
        if (!email.trim() || !email.includes("@")) return "Informe um e-mail válido.";
        if (!dataNascimento) return "Informe sua data de nascimento.";
        if (!docFrenteUrl || !docVersoUrl || !selfieDocUrl) {
          return "Envie a frente, o verso e a selfie segurando o documento oficial.";
        }
        return null;
      }
      case "arte_troupe": {
        if (arteNomeEntidade.trim().length < 2) {
          return "Informe o nome da troupe, coletivo, artista ou entidade.";
        }
        if (arteDescricao.trim().length < 10) {
          return "Descreva brevemente a atuação cultural (mínimo de 10 caracteres).";
        }
        const cnpjDigits = arteCnpj.replace(/\D/g, "");
        if (arteTipoAtuacao === "entidade_cnpj" && cnpjDigits.length !== 14) {
          return "Para Entidade / MEI com CNPJ, informe um CNPJ válido com 14 dígitos.";
        }
        if (cnpjDigits.length > 0 && cnpjDigits.length !== 14) {
          return "Se preencher o CNPJ opcional, informe os 14 dígitos completos.";
        }
        return null;
      }
      case "arte_apoio": {
        if (arteChavePix.trim().length > 0 && arteTitularPix.trim().length < 3) {
          return "Informe o nome do titular da chave Pix para transparência ao doador.";
        }
        if (!arteDeclaracaoAceita) {
          return "É obrigatório aceitar a Declaração de Veracidade para concluir o cadastro.";
        }
        return null;
      }
      default:
        return null;
    }
  };

  const persistPersonalData = async () => {
    const uid = user?.uid || (await supabase.auth.getUser()).data.user?.id;
    if (!uid) throw new Error("Sessão expirada. Faça login novamente.");

    const cpfDigits = cpf.replace(/\D/g, "");
    const profilePayload: Record<string, any> = {
      name: fullName.trim(),
      cpf: cpfDigits,
      email: email.trim().toLowerCase() || undefined,
      data_nascimento: dataNascimento || null,
      updated_at: new Date().toISOString(),
    };
    if (!genderLockedByKyc && genero) {
      profilePayload.genero = genero;
    }

    const { error: profErr } = await supabase
      .from("profiles")
      .update(profilePayload)
      .eq("id", uid);
    if (profErr) throw profErr;

    // Espelha em public.usuarios de forma segura (sem quebrar se registro ainda estiver sendo criado)
    await supabase
      .from("usuarios")
      .update({
        nome: fullName.trim(),
        cpf: cpfDigits,
        updated_at: new Date().toISOString(),
      })
      .eq("id", uid);

    // Sincronização canônica global (persiste para todas as verticais e telas do App)
    await syncCanonicalProfile({
      nome_completo: fullName.trim(),
      cpf: cpfDigits,
      data_nascimento: dataNascimento || null,
      email: email.trim().toLowerCase() || null,
      sexo: !genderLockedByKyc && genero ? genero : null,
    });
  };

  const handleNext = async () => {
    const err = validateCurrentStep();
    if (err) {
      setErrorMsg(err);
      return;
    }
    setErrorMsg(null);

    if (currentStepMeta.id === "personal_data" || currentStepMeta.id === "arte_responsavel") {
      setSavingStep(true);
      try {
        await persistPersonalData();
      } catch (e: any) {
        setErrorMsg(e?.message || "Erro ao salvar seus dados pessoais.");
        setSavingStep(false);
        return;
      } finally {
        setSavingStep(false);
      }
    } else if (currentStepMeta.id === "adega_location") {
      void syncCanonicalProfile({
        cep: cep.trim(),
        rua: rua.trim(),
        numero: numero.trim(),
        bairro: bairro.trim(),
        cidade: cidade.trim(),
        estado: estado.trim().toUpperCase(),
      });
    } else if (currentStepMeta.id === "id_docs" || currentStepMeta.id === "driver_docs") {
      const isDriverStep = currentStepMeta.id === "driver_docs";
      void syncCanonicalProfile({
        doc_tipo: isDriverStep ? "cnh" : docTipo,
        doc_frente_url: isDriverStep ? cnhFrenteUrl : docFrenteUrl,
        doc_verso_url: isDriverStep ? cnhVersoUrl : docVersoUrl,
        selfie_doc_url: isDriverStep ? selfieCnhUrl : selfieDocUrl,
        cnh_frente_url: isDriverStep || docTipo === "cnh" ? (isDriverStep ? cnhFrenteUrl : docFrenteUrl) : null,
        cnh_verso_url: isDriverStep || docTipo === "cnh" ? (isDriverStep ? cnhVersoUrl : docVersoUrl) : null,
        cnh_selfie_url: isDriverStep || docTipo === "cnh" ? (isDriverStep ? selfieCnhUrl : selfieDocUrl) : null,
      });
    }

    if (step < totalSteps) {
      setStep((s) => s + 1);
    }
  };

  const handleFinish = async () => {
    const err = validateCurrentStep();
    if (err) {
      setErrorMsg(err);
      return;
    }
    setErrorMsg(null);
    setSavingStep(true);

    try {
      const uid = user?.uid || (await supabase.auth.getUser()).data.user?.id;
      if (!uid) throw new Error("Sessão expirada. Faça login novamente.");

      const cpfDigits = cpf.replace(/\D/g, "");
      const cleanPlate = placa.trim().toUpperCase();

      if (category === "mototaxi") {
        const { error } = await supabase.from("prestador_mototaxi").upsert(
          {
            user_id: uid,
            cpf: cpfDigits,
            cnh_frente_url: cnhFrenteUrl,
            cnh_verso_url: cnhVersoUrl,
            selfie_url: selfieCnhUrl,
            selfie_cnh_url: selfieCnhUrl,
            crlv_url: crlvUrl,
            moto_photo_url: fotoVeiculoPlacaUrl,
            foto_veiculo_placa_url: fotoVeiculoPlacaUrl,
            plate: cleanPlate,
            placa: cleanPlate,
            brand_model: marcaModelo.trim(),
            marca_modelo: marcaModelo.trim(),
            cor: cor.trim(),
            modalidade: "carona_entrega",
            subtipo_veiculo: subtipoVeiculo.trim(),
            ear_cnh: earCnh,
            qtd_portas: null,
            ar_condicionado: false,
            kyc_status: "pending",
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id" },
        );
        if (error) throw error;
      } else if (category === "carros") {
        const { error } = await supabase.from("prestador_carro").upsert(
          {
            user_id: uid,
            cpf: cpfDigits,
            cnh_frente_url: cnhFrenteUrl,
            cnh_verso_url: cnhVersoUrl,
            selfie_url: selfieCnhUrl,
            selfie_cnh_url: selfieCnhUrl,
            crlv_url: crlvUrl,
            carro_photo_url: fotoVeiculoPlacaUrl,
            foto_veiculo_placa_url: fotoVeiculoPlacaUrl,
            plate: cleanPlate,
            placa: cleanPlate,
            brand_model: marcaModelo.trim(),
            marca_modelo: marcaModelo.trim(),
            cor: cor.trim(),
            modalidade: "carona_entrega",
            portas: qtdPortas,
            qtd_portas: qtdPortas,
            vehicle_subtype: subtipoVeiculo.trim(),
            subtipo_veiculo: subtipoVeiculo.trim(),
            ar_condicionado: arCondicionado,
            possui_ear: earCnh,
            ear_cnh: earCnh,
            kyc_status: "pending",
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id" },
        );
        if (error) throw error;
      } else if (category === "ambulantes") {
        const parsedFee = aceitaEntrega
          ? Math.max(0, Number(taxaEntrega.replace(",", ".").trim()) || 0)
          : 0;
        const modalidades: string[] = [];
        if (aceitaEntrega) modalidades.push("entrega");
        if (aceitaRetirada) modalidades.push("retirada");

        const effectivePraia =
          praiaAtuacao === PRAIA_OUTRA_OPTION ? praiaOutra.trim() : praiaAtuacao;

        const { error } = await supabase.rpc("submit_ambulante_kyc", {
          p_nome_comercial: fullName.trim() || user?.name || "Ambulante UBT",
          p_cpf: cpfDigits,
          p_telefone: user?.phone || "",
          p_modalidades: modalidades,
          p_praia_referencia: effectivePraia,
          p_delivery_fee: parsedFee,
          p_rg_cnh_frente_url: docFrenteUrl,
          p_rg_cnh_verso_url: docVersoUrl,
          p_selfie_url: selfieDocUrl,
          p_tipo_estrutura: tipoEstrutura,
          p_doc_tipo: docTipo,
          p_aceita_entrega: aceitaEntrega,
          p_aceita_retirada: aceitaRetirada,
          p_praia_atuacao: praiaAtuacao,
          p_praia_outra: praiaAtuacao === PRAIA_OUTRA_OPTION ? praiaOutra.trim() : null,
          p_tipo_estrutura_outro: tipoEstrutura === "outro" ? tipoEstruturaOutro.trim() : null,
        });
        if (error) throw error;
      } else if (category === "diaristas") {
        const { error } = await supabase.from("diarista_perfis").upsert(
          {
            user_id: uid,
            prestador_id: uid,
            nome: fullName.trim(),
            cpf: cpfDigits,
            doc_tipo: docTipo,
            rg_cnh_frente_url: docFrenteUrl,
            rg_cnh_verso_url: docVersoUrl,
            selfie_url: selfieDocUrl,
            doc_frente_url: docFrenteUrl,
            doc_verso_url: docVersoUrl,
            selfie_doc_url: selfieDocUrl,
            kyc_status: "pending",
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id" },
        );
        if (error) throw error;
      } else if (category === "adegas" || category === "pizzas") {
        const physicalTable = category === "pizzas" ? "prestador_pizza" : "prestador_adega";
        const { error } = await supabase.from(physicalTable).upsert(
          {
            user_id: uid,
            nome_fantasia: fullName.trim(),
            doc_tipo: docTipo,
            doc_frente_url: docFrenteUrl,
            doc_verso_url: docVersoUrl,
            selfie_doc_url: selfieDocUrl,
            cep: cep.trim(),
            rua: rua.trim(),
            numero: numero.trim(),
            bairro: bairro.trim(),
            cidade: cidade.trim(),
            estado: estado.trim().toUpperCase(),
            cnpj: resolvedIsEstablishmentAccount ? cnpj.trim() || null : null,
            cnpj_doc_url: resolvedIsEstablishmentAccount ? cnpjDocUrl || null : null,
            inscricao_estadual: resolvedIsEstablishmentAccount ? inscricaoEstadual.trim() || null : null,
            inscricao_estadual_doc_url: resolvedIsEstablishmentAccount ? inscricaoEstadualDocUrl || null : null,
            alvara_funcionamento_url: resolvedIsEstablishmentAccount ? alvaraFuncionamentoUrl || null : null,
            bairros_atendidos: resolvedIsEstablishmentAccount ? bairrosAtendidos : [],
            possui_veiculo_entrega: resolvedIsEstablishmentAccount ? deliveryVehicleChoice === "sim" : false,
            veiculos_entrega:
              resolvedIsEstablishmentAccount && deliveryVehicleChoice === "sim"
                ? veiculosEntrega
                : [],
            kyc_status: "pending",
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id" },
        );
        if (error) throw error;
      } else if (category === "arte_cultura") {
        const cleanCnpj = arteCnpj.replace(/\D/g, "");
        const { error } = await supabase.from("arte_cultura_organizacoes").upsert(
          {
            user_id: uid,
            nome_evento_ou_entidade: arteNomeEntidade.trim(),
            tipo_atuacao: arteTipoAtuacao,
            segmento_cultural: arteSegmento,
            descricao: arteDescricao.trim(),
            link_rede_social: arteLinkRedeSocial.trim() || null,
            cnpj_responsavel: cleanCnpj ? arteCnpj.trim() : null,
            cnpj_doc_url: arteCnpjDocUrl || null,
            chave_pix_doacao: arteChavePix.trim() || null,
            titular_pix_doacao: arteChavePix.trim() ? arteTitularPix.trim() : null,
            declaracao_veracidade_aceita: true,
            declaracao_veracidade_em: new Date().toISOString(),
            doc_tipo: docTipo,
            doc_frente_url: docFrenteUrl,
            doc_verso_url: docVersoUrl,
            selfie_doc_url: selfieDocUrl,
            kyc_status: "pending",
            ativo: false,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id" },
        );
        if (error) throw error;
      } else {
        // beleza, esportes_bem_estar, casa_reparos
        const tableMap: Record<"beleza" | "esportes_bem_estar" | "casa_reparos", string> = {
          beleza: "prestador_beleza",
          esportes_bem_estar: "prestador_esportes_bem_estar",
          casa_reparos: "prestador_casa_reparos",
        };
        const { error } = await supabase.from(tableMap[category]).upsert(
          {
            user_id: uid,
            nome_fantasia: fullName.trim(),
            doc_tipo: docTipo,
            doc_frente_url: docFrenteUrl,
            doc_verso_url: docVersoUrl,
            selfie_doc_url: selfieDocUrl,
            kyc_status: "pending",
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id" },
        );
        if (error) throw error;
      }

      // Sincroniza documentos pessoais canônicos em public.profiles para reuso automático futuro em todas as verticais
      try {
        const isDriverCat = category === "mototaxi" || category === "carros";
        const effectiveDocTipo: DocTipoKey = isDriverCat ? "cnh" : docTipo;
        const effectiveFrente = isDriverCat ? cnhFrenteUrl : docFrenteUrl;
        const effectiveVerso = isDriverCat ? cnhVersoUrl : docVersoUrl;
        const effectiveSelfie = isDriverCat ? selfieCnhUrl : selfieDocUrl;

        const docsProfilePatch: Record<string, any> = {
          doc_tipo: effectiveDocTipo,
          kyc_docs_updated_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        if (effectiveFrente) docsProfilePatch.doc_frente_url = effectiveFrente;
        if (effectiveVerso) docsProfilePatch.doc_verso_url = effectiveVerso;
        if (effectiveSelfie) docsProfilePatch.selfie_doc_url = effectiveSelfie;

        if (isDriverCat || effectiveDocTipo === "cnh") {
          if (effectiveFrente) docsProfilePatch.cnh_frente_url = effectiveFrente;
          if (effectiveVerso) docsProfilePatch.cnh_verso_url = effectiveVerso;
          if (effectiveSelfie) docsProfilePatch.cnh_selfie_url = effectiveSelfie;
        }

        await supabase.from("profiles").update(docsProfilePatch).eq("id", uid);

        await syncCanonicalProfile({
          nome_completo: fullName.trim() || null,
          cpf: cpfDigits || null,
          data_nascimento: dataNascimento || null,
          email: email.trim().toLowerCase() || null,
          sexo: !genderLockedByKyc && genero ? genero : null,
          cep: cep.trim() || null,
          rua: rua.trim() || null,
          numero: numero.trim() || null,
          bairro: bairro.trim() || null,
          cidade: cidade.trim() || null,
          estado: estado.trim().toUpperCase() || null,
          doc_tipo: effectiveDocTipo,
          doc_frente_url: effectiveFrente || null,
          doc_verso_url: effectiveVerso || null,
          selfie_doc_url: effectiveSelfie || null,
          cnh_frente_url: isDriverCat || effectiveDocTipo === "cnh" ? effectiveFrente || null : null,
          cnh_verso_url: isDriverCat || effectiveDocTipo === "cnh" ? effectiveVerso || null : null,
          cnh_selfie_url: isDriverCat || effectiveDocTipo === "cnh" ? effectiveSelfie || null : null,
        });
      } catch (syncDocsErr) {
        console.warn("[ProviderKycWizard] Sincronização não-bloqueante de profiles KYC docs:", syncDocsErr);
      }

      clearKycWizardResume();
      onComplete?.(category);
    } catch (e: any) {
      setErrorMsg(e?.message || "Erro ao concluir seu cadastro KYC. Tente novamente.");
    } finally {
      setSavingStep(false);
    }
  };

  if (!isOpen) return null;

  const isLastStep = step === totalSteps;
  const nextDisabled =
    savingStep ||
    uploadingField !== null ||
    (currentStepMeta.id === "mp_account" && !hasMpAccount) ||
    (currentStepMeta.id === "mp_link" && !mpConnected);

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        data-testid="provider-kyc-wizard-modal"
        data-category={category}
        data-step={step}
        data-total-steps={totalSteps}
        className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        style={{ zIndex: 10050 }}
      >
        <div className="w-full sm:max-w-lg max-h-[92dvh] rounded-t-3xl sm:rounded-3xl bg-[#09090B] border border-zinc-800 shadow-2xl flex flex-col overflow-hidden text-white font-sans">
          {/* Header com progresso */}
          <div className="px-5 pt-5 pb-4 bg-[#121215] border-b border-zinc-800 shrink-0 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#00E676]/15 border border-[#00E676]/30 text-[10px] font-mono uppercase tracking-wider text-[#00E676] font-bold">
                    <ShieldCheck size={12} />
                    <span>{KYC_CATEGORY_LABELS[category]}</span>
                  </span>
                  <span
                    data-testid="kyc-wizard-progress-label"
                    className="text-[11px] font-mono text-zinc-400 font-bold"
                  >
                    Etapa {step} de {totalSteps}
                  </span>
                </div>
                <h2
                  data-testid="kyc-wizard-step-title"
                  className="font-sans text-lg font-bold text-white m-0 mt-1.5"
                >
                  {currentStepMeta.title}
                </h2>
              </div>

              <button
                type="button"
                data-testid="kyc-wizard-close-btn"
                aria-label="Fechar cadastro"
                onClick={onClose}
                className="p-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer shrink-0"
              >
                <X size={18} />
              </button>
            </div>

            {/* Barra de progresso segmentada */}
            <div className="flex items-center gap-1.5" aria-hidden="true">
              {steps.map((s, idx) => {
                const idxStep = idx + 1;
                const active = idxStep <= step;
                return (
                  <div
                    key={s.id}
                    className={`h-1.5 flex-1 rounded-full transition-colors ${
                      active ? "bg-[#00E676]" : "bg-zinc-800"
                    }`}
                  />
                );
              })}
            </div>
          </div>

          {/* Corpo rolável */}
          <div className="flex-1 overflow-y-auto px-5 py-5 space-y-4">
            {errorMsg && (
              <div
                data-testid="kyc-wizard-error"
                className="rounded-xl px-3.5 py-2.5 bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200 leading-relaxed"
              >
                {errorMsg}
              </div>
            )}

            {/* ARTE & CULTURA — ETAPA 1: IDENTIFICAÇÃO DO RESPONSÁVEL (ANTIFRAUDE, ZERO MERCADO PAGO) */}
            {currentStepMeta.id === "arte_responsavel" && (
              <div data-testid="kyc-step-arte-responsavel" className="space-y-4">
                <div
                  data-testid="kyc-arte-no-mp-notice"
                  className="rounded-2xl bg-[#00E676]/10 border border-[#00E676]/40 p-4 space-y-1.5"
                >
                  <p className="text-xs font-extrabold uppercase tracking-wider text-[#00E676] m-0">
                    Cadastro Leve · 100% Gratuito
                  </p>
                  <p className="text-xs text-zinc-100 leading-relaxed m-0">
                    {ARTE_CULTURA_NO_INTERMEDIATION_NOTICE}
                  </p>
                </div>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Nome completo do responsável *</span>
                  <input
                    data-testid="kyc-arte-input-fullname"
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Seu nome completo"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-zinc-300">CPF *</span>
                    <input
                      data-testid="kyc-arte-input-cpf"
                      type="text"
                      inputMode="numeric"
                      value={cpf}
                      onChange={(e) => setCpf(maskCPF(e.target.value))}
                      placeholder="000.000.000-00"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-zinc-300">Data de Nascimento *</span>
                    <input
                      data-testid="kyc-arte-input-birthdate"
                      type="date"
                      value={dataNascimento}
                      onChange={(e) => setDataNascimento(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">E-mail *</span>
                  <input
                    data-testid="kyc-arte-input-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="voce@email.com"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                  />
                </label>

                <div className="space-y-2 pt-1">
                  <span className="text-xs font-bold text-zinc-300 block">
                    Documento oficial de identificação *
                  </span>
                  <div className="grid grid-cols-4 gap-2">
                    {DOC_TIPO_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        data-testid={`kyc-arte-doc-tipo-${opt.value}`}
                        onClick={() => handleSelectDocTipo(opt.value)}
                        className={`py-2 px-2 rounded-xl text-xs font-bold border cursor-pointer transition-colors inline-flex items-center justify-center gap-1 ${
                          docTipo === opt.value
                            ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                            : "bg-[#121215] text-zinc-300 border-zinc-800 hover:border-zinc-600"
                        }`}
                      >
                        <span>{opt.label}</span>
                        {hasSavedDocsForType(opt.value) && (
                          <span
                            data-testid={`kyc-arte-doc-tipo-saved-check-${opt.value}`}
                            aria-label={`${opt.label} salvo`}
                            className="text-[11px] font-black"
                          >
                            ✓
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2.5">
                  {reusedPersonalDocs.docFrente && reusedPersonalDocs.docVerso && reusedPersonalDocs.selfieDoc && (
                    <div
                      data-testid="kyc-reused-docs-banner"
                      className="rounded-2xl bg-[#00E676]/12 border border-[#00E676]/45 p-3.5 flex items-start gap-2.5 text-xs text-zinc-100"
                    >
                      <CheckCircle2 size={16} className="text-[#00E676] shrink-0 mt-0.5" />
                      <p className="m-0 leading-relaxed">
                        <strong className="text-[#00E676]">Documento já cadastrado no seu perfil</strong> · Confira abaixo e toque em <strong className="text-white">Próximo</strong> para reutilizar (ou substitua se desejar).
                      </p>
                    </div>
                  )}
                  <KycUploadSlot
                    testId="kyc-upload-arte-doc-frente"
                    label={`${docTipo.toUpperCase()} — Frente *`}
                    valueUrl={docFrenteUrl}
                    reusedFromProfile={reusedPersonalDocs.docFrente}
                    uploading={uploadingField === "doc_frente"}
                    onSelectFile={(f) =>
                      void handleUploadFile("doc_frente", f, (url) => {
                        setDocFrenteUrl(url);
                        setReusedPersonalDocs((prev) => ({ ...prev, docFrente: false }));
                      })
                    }
                  />
                  <KycUploadSlot
                    testId="kyc-upload-arte-doc-verso"
                    label={`${docTipo.toUpperCase()} — Verso *`}
                    valueUrl={docVersoUrl}
                    reusedFromProfile={reusedPersonalDocs.docVerso}
                    uploading={uploadingField === "doc_verso"}
                    onSelectFile={(f) =>
                      void handleUploadFile("doc_verso", f, (url) => {
                        setDocVersoUrl(url);
                        setReusedPersonalDocs((prev) => ({ ...prev, docVerso: false }));
                      })
                    }
                  />
                  <KycUploadSlot
                    testId="kyc-upload-arte-selfie-doc"
                    label={`Selfie segurando o ${docTipo.toUpperCase()} *`}
                    hint="Garante segurança antifraude para o público de Ubatuba"
                    valueUrl={selfieDocUrl}
                    reusedFromProfile={reusedPersonalDocs.selfieDoc}
                    uploading={uploadingField === "selfie_doc"}
                    onSelectFile={(f) =>
                      void handleUploadFile("selfie_doc", f, (url) => {
                        setSelfieDocUrl(url);
                        setReusedPersonalDocs((prev) => ({ ...prev, selfieDoc: false }));
                      })
                    }
                  />
                </div>
              </div>
            )}

            {/* ARTE & CULTURA — ETAPA 2: DADOS DA TROUPE / COLETIVO / ENTIDADE */}
            {currentStepMeta.id === "arte_troupe" && (
              <div data-testid="kyc-step-arte-troupe" className="space-y-3.5">
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">
                    Nome da Troupe / Coletivo / Artista / Entidade *
                  </span>
                  <input
                    data-testid="kyc-arte-input-nome-entidade"
                    type="text"
                    value={arteNomeEntidade}
                    onChange={(e) => setArteNomeEntidade(e.target.value)}
                    placeholder="Ex.: Coletivo Fandango Caiçara"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                  />
                </label>

                <div className="space-y-1.5">
                  <span className="text-xs font-bold text-zinc-300 block">Tipo de atuação *</span>
                  <div className="grid grid-cols-1 gap-2">
                    {ARTE_CULTURA_TIPOS_ATUACAO.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        data-testid={`kyc-arte-tipo-${opt.value}`}
                        onClick={() => setArteTipoAtuacao(opt.value)}
                        className={`w-full rounded-xl p-3 border text-left cursor-pointer transition-colors ${
                          arteTipoAtuacao === opt.value
                            ? "bg-[#00E676]/15 border-[#00E676] text-white"
                            : "bg-[#121215] border-zinc-800 text-zinc-300 hover:border-zinc-600"
                        }`}
                      >
                        <p className="text-xs font-bold m-0 text-white">{opt.label}</p>
                        <p className="text-[11px] text-zinc-400 m-0 mt-0.5">{opt.desc}</p>
                      </button>
                    ))}
                  </div>
                </div>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Segmento Cultural *</span>
                  <select
                    data-testid="kyc-arte-select-segmento"
                    value={arteSegmento}
                    onChange={(e) => setArteSegmento(e.target.value as ArteCulturaSegmento)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                  >
                    {ARTE_CULTURA_SEGMENTOS.map((seg) => (
                      <option key={seg.value} value={seg.value}>
                        {seg.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Descrição curta *</span>
                  <textarea
                    data-testid="kyc-arte-input-descricao"
                    rows={3}
                    value={arteDescricao}
                    onChange={(e) => setArteDescricao(e.target.value)}
                    placeholder="Conte rapidamente o trabalho artístico ou cultural realizado em Ubatuba..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none resize-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">
                    Link público de rede social ou portfólio (Opcional)
                  </span>
                  <input
                    data-testid="kyc-arte-input-social-link"
                    type="text"
                    value={arteLinkRedeSocial}
                    onChange={(e) => setArteLinkRedeSocial(e.target.value)}
                    placeholder="Ex.: @coletivocaicara ou https://instagram.com/..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                  />
                </label>

                <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-3.5 space-y-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-zinc-300">
                      CNPJ {arteTipoAtuacao === "entidade_cnpj" ? "*" : "(Opcional — libera selo CNPJ Verificado)"}
                    </span>
                    <input
                      data-testid="kyc-arte-input-cnpj"
                      type="text"
                      inputMode="numeric"
                      value={arteCnpj}
                      onChange={(e) => setArteCnpj(maskCNPJ(e.target.value))}
                      placeholder="00.000.000/0000-00"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                    />
                  </label>

                  {arteCnpj.replace(/\D/g, "").length > 0 && (
                    <KycUploadSlot
                      testId="kyc-upload-arte-cnpj-doc"
                      label="Cartão CNPJ (opcional)"
                      hint="Envie para exibir o selo CNPJ Verificado nos seus eventos"
                      valueUrl={arteCnpjDocUrl}
                      uploading={uploadingField === "cnpj_doc"}
                      onSelectFile={(f) => void handleUploadFile("cnpj_doc", f, setArteCnpjDocUrl)}
                    />
                  )}
                </div>
              </div>
            )}

            {/* ARTE & CULTURA — ETAPA 3: APOIO DIRETO (OPCIONAL) & DECLARAÇÃO DE VERACIDADE */}
            {currentStepMeta.id === "arte_apoio" && (
              <div data-testid="kyc-step-arte-apoio" className="space-y-4">
                <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-1.5">
                  <p className="text-xs font-bold text-[#00E676] m-0">
                    Apoio Direto Fora da UBT (Opcional)
                  </p>
                  <p className="text-xs text-zinc-300 leading-relaxed m-0">
                    Se desejar receber contribuições espontâneas do público diretamente no app do banco do doador, informe sua chave Pix e o nome exato do titular. <strong className="text-white">Nenhum valor passa pela UBT.</strong>
                  </p>
                </div>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Chave Pix direta (opcional)</span>
                  <input
                    data-testid="kyc-arte-input-pix"
                    type="text"
                    value={arteChavePix}
                    onChange={(e) => setArteChavePix(e.target.value)}
                    placeholder="CPF, CNPJ, e-mail, telefone ou chave aleatória"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">
                    Nome do Titular da Chave Pix {arteChavePix.trim() ? "*" : "(obrigatório se preencher Pix)"}
                  </span>
                  <input
                    data-testid="kyc-arte-input-titular-pix"
                    type="text"
                    value={arteTitularPix}
                    onChange={(e) => setArteTitularPix(e.target.value)}
                    placeholder="Nome exato que aparece no banco do doador"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                  />
                </label>

                <label
                  data-testid="kyc-arte-declaracao-label"
                  className="flex items-start gap-3 rounded-2xl bg-[#121215] border border-zinc-700 p-4 cursor-pointer"
                >
                  <input
                    data-testid="kyc-arte-declaracao-checkbox"
                    type="checkbox"
                    checked={arteDeclaracaoAceita}
                    onChange={(e) => setArteDeclaracaoAceita(e.target.checked)}
                    className="mt-0.5 accent-[#00E676] w-4 h-4 shrink-0"
                  />
                  <span className="text-xs text-zinc-200 leading-relaxed">
                    {ARTE_CULTURA_DECLARACAO_VERACIDADE}
                  </span>
                </label>
              </div>
            )}

            {/* PASSO 1: CADASTRO NO MERCADO PAGO */}
            {currentStepMeta.id === "mp_account" && (
              <div data-testid="kyc-step-mp-account" className="space-y-4">
                <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-4 space-y-2">
                  <p className="text-sm text-zinc-200 leading-relaxed m-0">
                    A segurança dos pagamentos na <strong className="text-white">UBT Serviços</strong> é processada pelo{" "}
                    <strong className="text-[#00E676]">Mercado Pago</strong>.
                  </p>
                  <p className="text-xs text-zinc-400 leading-relaxed m-0">
                    Para receber pelos serviços prestados com repasse automático direto na sua conta, é necessário possuir uma conta ativa no Mercado Pago.
                  </p>
                </div>

                <p className="text-sm font-bold text-white m-0">
                  Você já possui conta no Mercado Pago?
                </p>

                <div className="grid grid-cols-1 gap-2.5">
                  <button
                    type="button"
                    data-testid="kyc-mp-yes-btn"
                    onClick={() => {
                      setHasMpAccount("yes");
                      setErrorMsg(null);
                      setStep(2);
                    }}
                    className={`w-full py-3.5 px-4 rounded-2xl border text-sm font-bold flex items-center justify-between cursor-pointer transition-colors ${
                      hasMpAccount === "yes"
                        ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                        : "bg-[#121215] text-white border-zinc-700 hover:border-[#00E676]/60"
                    }`}
                  >
                    <span>Sim, já tenho conta</span>
                    <ArrowRight size={17} />
                  </button>

                  <button
                    type="button"
                    data-testid="kyc-mp-no-btn"
                    onClick={() => {
                      setHasMpAccount("no");
                      setErrorMsg(null);
                    }}
                    className={`w-full py-3.5 px-4 rounded-2xl border text-sm font-bold flex items-center justify-between cursor-pointer transition-colors ${
                      hasMpAccount === "no"
                        ? "bg-amber-500/15 text-amber-200 border-amber-500/50"
                        : "bg-[#121215] text-zinc-200 border-zinc-800 hover:border-zinc-600"
                    }`}
                  >
                    <span>Não tenho conta ainda</span>
                    <ExternalLink size={16} />
                  </button>
                </div>

                {hasMpAccount === "no" && (
                  <div
                    data-testid="kyc-mp-create-account-box"
                    className="rounded-2xl bg-[#121215] border border-sky-500/35 p-4 space-y-3"
                  >
                    <a
                      data-testid="kyc-mp-open-registration-link"
                      href={MP_REGISTRATION_LANDING_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full py-3 px-4 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] font-extrabold text-sm flex items-center justify-center gap-2 no-underline transition-colors"
                    >
                      <span>Abrir conta no Mercado Pago</span>
                      <ExternalLink size={16} />
                    </a>
                    <p className="text-xs text-zinc-300 m-0 leading-relaxed">
                      Assim que finalizar a abertura da sua conta no Mercado Pago, volte aqui e toque em{" "}
                      <strong className="text-white">Próximo</strong>.
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* PASSO 2: VINCULAR UBT > MERCADO PAGO */}
            {currentStepMeta.id === "mp_link" && (
              <div data-testid="kyc-step-mp-link" className="space-y-3">
                <p className="text-xs text-zinc-400 m-0 leading-relaxed">
                  Vincule sua conta abaixo. Ao concluir a autorização no Mercado Pago, você retornará automaticamente para continuar de onde parou.
                </p>
                <MercadoPagoConnectBox
                  userId={user?.uid}
                  returnTo={returnPath}
                  resumeWizardState={{ category, step: 2, returnPath }}
                  allowDisconnect={false}
                  onStatusChange={(connected) => setMpConnected(connected)}
                />
              </div>
            )}

            {/* PASSO 3: DADOS PESSOAIS */}
            {currentStepMeta.id === "personal_data" && (
              <div data-testid="kyc-step-personal-data" className="space-y-3.5">
                <p className="text-xs text-zinc-400 m-0">
                  Confira e complete seus dados pessoais. Campos já salvos no seu perfil vêm pré-carregados e podem ser ajustados.
                </p>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Nome completo *</span>
                  <input
                    data-testid="kyc-input-fullname"
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Seu nome completo"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-zinc-300">CPF *</span>
                    <input
                      data-testid="kyc-input-cpf"
                      type="text"
                      inputMode="numeric"
                      value={cpf}
                      onChange={(e) => setCpf(maskCPF(e.target.value))}
                      placeholder="000.000.000-00"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-zinc-300">Data de Nascimento *</span>
                    <input
                      data-testid="kyc-input-birthdate"
                      type="date"
                      value={dataNascimento}
                      onChange={(e) => setDataNascimento(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">E-mail *</span>
                  <input
                    data-testid="kyc-input-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="voce@email.com"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                  />
                </label>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-zinc-300">Sexo *</span>
                    {genderLockedByKyc && (
                      <span
                        data-testid="kyc-gender-locked-badge"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#00E676]/15 border border-[#00E676]/35 text-[10px] font-bold text-[#00E676]"
                      >
                        <Lock size={10} />
                        Validado no KYC
                      </span>
                    )}
                  </div>
                  <select
                    data-testid="kyc-select-genero"
                    value={genero}
                    disabled={genderLockedByKyc}
                    onChange={(e) => setGenero(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none disabled:opacity-60"
                  >
                    <option value="">Selecione...</option>
                    <option value="feminino">Feminino</option>
                    <option value="masculino">Masculino</option>
                    <option value="outro">Outro</option>
                    <option value="nao_informado">Prefiro não informar</option>
                  </select>
                </div>
              </div>
            )}

            {/* MOTO & CARRO — PASSO 4: DOCS DO CONDUTOR */}
            {currentStepMeta.id === "driver_docs" && (
              <div data-testid="kyc-step-driver-docs" className="space-y-3">
                {reusedPersonalDocs.cnhFrente && reusedPersonalDocs.cnhVerso && reusedPersonalDocs.cnhSelfie && (
                  <div
                    data-testid="kyc-reused-docs-banner"
                    className="rounded-2xl bg-[#00E676]/12 border border-[#00E676]/45 p-3.5 flex items-start gap-2.5 text-xs text-zinc-100"
                  >
                    <CheckCircle2 size={16} className="text-[#00E676] shrink-0 mt-0.5" />
                    <p className="m-0 leading-relaxed">
                      <strong className="text-[#00E676]">Documento já cadastrado no seu perfil</strong> · Confira abaixo e toque em <strong className="text-white">Próximo</strong> para reutilizar (ou substitua se desejar).
                    </p>
                  </div>
                )}
                <KycUploadSlot
                  testId="kyc-upload-cnh-frente"
                  label="CNH — Frente"
                  valueUrl={cnhFrenteUrl}
                  reusedFromProfile={reusedPersonalDocs.cnhFrente}
                  uploading={uploadingField === "cnh_frente"}
                  onSelectFile={(f) =>
                    void handleUploadFile("cnh_frente", f, (url) => {
                      setCnhFrenteUrl(url);
                      setReusedPersonalDocs((prev) => ({ ...prev, cnhFrente: false }));
                    })
                  }
                />
                <KycUploadSlot
                  testId="kyc-upload-cnh-verso"
                  label="CNH — Verso"
                  valueUrl={cnhVersoUrl}
                  reusedFromProfile={reusedPersonalDocs.cnhVerso}
                  uploading={uploadingField === "cnh_verso"}
                  onSelectFile={(f) =>
                    void handleUploadFile("cnh_verso", f, (url) => {
                      setCnhVersoUrl(url);
                      setReusedPersonalDocs((prev) => ({ ...prev, cnhVerso: false }));
                    })
                  }
                />
                <KycUploadSlot
                  testId="kyc-upload-selfie-cnh"
                  label="Foto segurando a CNH"
                  hint="Tire uma selfie nítida segurando sua CNH aberta ao lado do rosto"
                  valueUrl={selfieCnhUrl}
                  reusedFromProfile={reusedPersonalDocs.cnhSelfie}
                  uploading={uploadingField === "selfie_cnh"}
                  onSelectFile={(f) =>
                    void handleUploadFile("selfie_cnh", f, (url) => {
                      setSelfieCnhUrl(url);
                      setReusedPersonalDocs((prev) => ({ ...prev, cnhSelfie: false }));
                    })
                  }
                />
              </div>
            )}

            {/* MOTO & CARRO — PASSO 5: DOCS DO VEÍCULO */}
            {currentStepMeta.id === "vehicle_docs" && (
              <div data-testid="kyc-step-vehicle-docs" className="space-y-3">
                <KycUploadSlot
                  testId="kyc-upload-crlv"
                  label="CRLV do Veículo"
                  hint="Documento digital ou foto legível do licenciamento atual"
                  valueUrl={crlvUrl}
                  uploading={uploadingField === "crlv"}
                  onSelectFile={(f) => void handleUploadFile("crlv", f, setCrlvUrl)}
                />
                <KycUploadSlot
                  testId="kyc-upload-foto-veiculo"
                  label={
                    category === "mototaxi"
                      ? "Foto da Moto mostrando a placa"
                      : "Foto do Carro mostrando a placa"
                  }
                  valueUrl={fotoVeiculoPlacaUrl}
                  uploading={uploadingField === "foto_veiculo_placa"}
                  onSelectFile={(f) =>
                    void handleUploadFile("foto_veiculo_placa", f, setFotoVeiculoPlacaUrl)
                  }
                />
              </div>
            )}

            {/* MOTO & CARRO — PASSO 6: DADOS DO VEÍCULO */}
            {currentStepMeta.id === "vehicle_data" && (
              <div data-testid="kyc-step-vehicle-data" className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-zinc-300">Placa (Antiga ou Mercosul) *</span>
                    <input
                      data-testid="kyc-input-placa"
                      type="text"
                      value={placa}
                      onChange={(e) => setPlaca(maskPlate(e.target.value))}
                      placeholder="ABC-1D23"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm font-mono uppercase text-white outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-zinc-300">Cor *</span>
                    <input
                      data-testid="kyc-input-cor"
                      type="text"
                      value={cor}
                      onChange={(e) => setCor(e.target.value)}
                      placeholder="Ex.: Preta, Prata"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Marca / Modelo *</span>
                  <input
                    data-testid="kyc-input-marca-modelo"
                    type="text"
                    value={marcaModelo}
                    onChange={(e) => setMarcaModelo(e.target.value)}
                    placeholder={
                      category === "mototaxi" ? "Ex.: Honda CG 160 Titan" : "Ex.: Chevrolet Onix Plus"
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Subtipo do Veículo *</span>
                  <select
                    data-testid="kyc-select-subtipo-veiculo"
                    value={subtipoVeiculo}
                    onChange={(e) => setSubtipoVeiculo(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                  >
                    <option value="">Selecione...</option>
                    {(category === "mototaxi" ? MOTO_SUBTIPOS : CARRO_SUBTIPOS).map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </label>

                {category === "carros" && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <label className="block space-y-1">
                      <span className="text-xs font-bold text-zinc-300">Quantidade de portas *</span>
                      <select
                        data-testid="kyc-select-portas"
                        value={qtdPortas}
                        onChange={(e) => setQtdPortas(Number(e.target.value))}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                      >
                        <option value={2}>2 portas</option>
                        <option value={4}>4 portas</option>
                        <option value={5}>5 portas</option>
                      </select>
                    </label>

                    <label className="flex items-center gap-2.5 rounded-xl bg-[#121215] border border-zinc-800 px-3.5 py-2.5 cursor-pointer self-end">
                      <input
                        data-testid="kyc-checkbox-ar"
                        type="checkbox"
                        checked={arCondicionado}
                        onChange={(e) => setArCondicionado(e.target.checked)}
                        className="accent-[#00E676] w-4 h-4"
                      />
                      <span className="text-xs font-bold text-white">Possui ar-condicionado</span>
                    </label>
                  </div>
                )}

                <label className="flex items-center gap-2.5 rounded-xl bg-[#121215] border border-zinc-800 px-3.5 py-3 cursor-pointer">
                  <input
                    data-testid="kyc-checkbox-ear"
                    type="checkbox"
                    checked={earCnh}
                    onChange={(e) => setEarCnh(e.target.checked)}
                    className="accent-[#00E676] w-4 h-4"
                  />
                  <span className="text-xs font-bold text-white">
                    Possui observação EAR (Exerce Atividade Remunerada) na CNH
                  </span>
                </label>
              </div>
            )}

            {/* DOCUMENTO PESSOAL GENÉRICO (AMBULANTES, DIARISTAS, BELEZA, ESPORTES, CASA, ADEGAS, PIZZAS) */}
            {currentStepMeta.id === "id_docs" && (
              <div data-testid="kyc-step-id-docs" className="space-y-3.5">
                {reusedPersonalDocs.docFrente && reusedPersonalDocs.docVerso && reusedPersonalDocs.selfieDoc && (
                  <div
                    data-testid="kyc-reused-docs-banner"
                    className="rounded-2xl bg-[#00E676]/12 border border-[#00E676]/45 p-3.5 flex items-start gap-2.5 text-xs text-zinc-100"
                  >
                    <CheckCircle2 size={16} className="text-[#00E676] shrink-0 mt-0.5" />
                    <p className="m-0 leading-relaxed">
                      <strong className="text-[#00E676]">Documento já cadastrado no seu perfil</strong> · Confira abaixo e toque em <strong className="text-white">Próximo</strong> para reutilizar (ou substitua se desejar).
                    </p>
                  </div>
                )}

                <div className="space-y-1.5">
                  <span className="text-xs font-bold text-zinc-300">Tipo de Documento *</span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {DOC_TIPO_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        data-testid={`kyc-doc-tipo-${opt.value}`}
                        onClick={() => handleSelectDocTipo(opt.value)}
                        className={`py-2 px-3 rounded-xl text-xs font-bold border cursor-pointer transition-colors inline-flex items-center justify-center gap-1 ${
                          docTipo === opt.value
                            ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                            : "bg-[#121215] text-zinc-300 border-zinc-800 hover:border-zinc-600"
                        }`}
                      >
                        <span>{opt.label}</span>
                        {hasSavedDocsForType(opt.value) && (
                          <span
                            data-testid={`kyc-doc-tipo-saved-check-${opt.value}`}
                            aria-label={`${opt.label} salvo`}
                            className="text-[11px] font-black"
                          >
                            ✓
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>

                <KycUploadSlot
                  testId="kyc-upload-doc-frente"
                  label={`${docTipo.toUpperCase()} — Frente`}
                  valueUrl={docFrenteUrl}
                  reusedFromProfile={reusedPersonalDocs.docFrente}
                  uploading={uploadingField === "doc_frente"}
                  onSelectFile={(f) =>
                    void handleUploadFile("doc_frente", f, (url) => {
                      setDocFrenteUrl(url);
                      setReusedPersonalDocs((prev) => ({ ...prev, docFrente: false }));
                    })
                  }
                />
                <KycUploadSlot
                  testId="kyc-upload-doc-verso"
                  label={`${docTipo.toUpperCase()} — Verso`}
                  valueUrl={docVersoUrl}
                  reusedFromProfile={reusedPersonalDocs.docVerso}
                  uploading={uploadingField === "doc_verso"}
                  onSelectFile={(f) =>
                    void handleUploadFile("doc_verso", f, (url) => {
                      setDocVersoUrl(url);
                      setReusedPersonalDocs((prev) => ({ ...prev, docVerso: false }));
                    })
                  }
                />
                <KycUploadSlot
                  testId="kyc-upload-selfie-doc"
                  label="Foto segurando o documento apresentado"
                  hint="Tire uma selfie nítida segurando o mesmo documento ao lado do rosto"
                  valueUrl={selfieDocUrl}
                  reusedFromProfile={reusedPersonalDocs.selfieDoc}
                  uploading={uploadingField === "selfie_doc"}
                  onSelectFile={(f) =>
                    void handleUploadFile("selfie_doc", f, (url) => {
                      setSelfieDocUrl(url);
                      setReusedPersonalDocs((prev) => ({ ...prev, selfieDoc: false }));
                    })
                  }
                />
              </div>
            )}

            {/* AMBULANTES — PASSO 5: MODALIDADE */}
            {currentStepMeta.id === "amb_modality" && (
              <div data-testid="kyc-step-amb-modality" className="space-y-3.5">
                <p className="text-xs text-zinc-400 m-0">
                  Escolha como você atende seus clientes na praia (selecione pelo menos uma opção):
                </p>

                <label className="flex items-start gap-3 rounded-2xl bg-[#121215] border border-zinc-800 p-4 cursor-pointer">
                  <input
                    data-testid="kyc-amb-entrega"
                    type="checkbox"
                    checked={aceitaEntrega}
                    onChange={(e) => setAceitaEntrega(e.target.checked)}
                    className="accent-[#00E676] w-4 h-4 mt-0.5"
                  />
                  <div className="flex-1">
                    <span className="text-sm font-bold text-white block">Entrega</span>
                    <span className="text-xs text-zinc-400">
                      Você leva o pedido até o guarda-sol ou ponto de encontro na praia.
                    </span>
                  </div>
                </label>

                {aceitaEntrega && (
                  <label className="block space-y-1 pl-1">
                    <span className="text-xs font-bold text-zinc-300">Taxa de Entrega (R$)</span>
                    <input
                      data-testid="kyc-amb-taxa-entrega"
                      type="text"
                      inputMode="decimal"
                      value={taxaEntrega}
                      onChange={(e) => setTaxaEntrega(e.target.value)}
                      placeholder="0,00"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm font-mono text-white outline-none"
                    />
                  </label>
                )}

                <label className="flex items-start gap-3 rounded-2xl bg-[#121215] border border-zinc-800 p-4 cursor-pointer">
                  <input
                    data-testid="kyc-amb-retirada"
                    type="checkbox"
                    checked={aceitaRetirada}
                    onChange={(e) => setAceitaRetirada(e.target.checked)}
                    className="accent-[#00E676] w-4 h-4 mt-0.5"
                  />
                  <div className="flex-1">
                    <span className="text-sm font-bold text-white block">Retirada no balcão</span>
                    <span className="text-xs text-zinc-400">
                      O cliente retira diretamente no seu carrinho, barraca ou quiosque.
                    </span>
                  </div>
                </label>
              </div>
            )}

            {/* AMBULANTES — PASSO 6: ESTRUTURA */}
            {currentStepMeta.id === "amb_structure" && (
              <div data-testid="kyc-step-amb-structure" className="space-y-4">
                <div className="space-y-2">
                  <span className="text-xs font-bold text-zinc-300 block">Praia de Atuação *</span>
                  <div className="relative">
                    <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
                    <input
                      data-testid="kyc-amb-praia-search"
                      type="text"
                      value={praiaSearch}
                      onChange={(e) => setPraiaSearch(e.target.value)}
                      placeholder="Buscar praia de Ubatuba..."
                      className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none"
                    />
                  </div>
                  <select
                    data-testid="kyc-amb-praia-select"
                    value={praiaAtuacao}
                    onChange={(e) => setPraiaAtuacao(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                  >
                    {filteredPraias.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>

                  {praiaAtuacao === PRAIA_OUTRA_OPTION && (
                    <input
                      data-testid="kyc-amb-praia-outra-input"
                      type="text"
                      value={praiaOutra}
                      onChange={(e) => setPraiaOutra(e.target.value)}
                      placeholder="Digite o nome da praia ou local..."
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-[#00E676]/50 text-sm text-white outline-none"
                    />
                  )}
                </div>

                <div className="space-y-2">
                  <span className="text-xs font-bold text-zinc-300 block">Tipo de Estrutura *</span>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {AMBULANTE_ESTRUTURAS.map((item) => (
                      <button
                        key={item.value}
                        type="button"
                        data-testid={`kyc-amb-estrutura-${item.value}`}
                        onClick={() => setTipoEstrutura(item.value)}
                        className={`py-2.5 px-3 rounded-xl text-xs font-bold border cursor-pointer transition-colors ${
                          tipoEstrutura === item.value
                            ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                            : "bg-[#121215] text-zinc-300 border-zinc-800 hover:border-zinc-600"
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                  {tipoEstrutura === "outro" && (
                    <input
                      data-testid="kyc-amb-estrutura-outro-input"
                      type="text"
                      value={tipoEstruturaOutro}
                      onChange={(e) => setTipoEstruturaOutro(e.target.value)}
                      placeholder="Qual estrutura você utiliza?"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-[#00E676]/50 text-sm text-white outline-none"
                    />
                  )}
                </div>
              </div>
            )}

            {/* ADEGAS — PASSO 5: LOCALIZAÇÃO */}
            {currentStepMeta.id === "adega_location" && (
              <div data-testid="kyc-step-adega-location" className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-zinc-400">Informe o endereço físico da adega:</span>
                  <button
                    type="button"
                    data-testid="kyc-adega-gps-btn"
                    onClick={() => setShowGpsModal(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#121215] border border-[#00E676]/40 text-xs font-bold text-[#00E676] cursor-pointer"
                  >
                    <MapPin size={13} />
                    <span>Usar GPS</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-zinc-300">CEP *</span>
                    <input
                      data-testid="kyc-adega-cep"
                      type="text"
                      inputMode="numeric"
                      value={cep}
                      onChange={(e) => {
                        const masked = maskCep(e.target.value);
                        setCep(masked);
                        if (masked.replace(/\D/g, "").length === 8) {
                          void handleLookupCep(masked);
                        }
                      }}
                      placeholder="11680-000"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm font-mono text-white outline-none"
                    />
                  </label>
                  <div className="flex items-end pb-2.5 text-xs text-zinc-500">
                    {loadingCep ? "Consultando CEP..." : "Auto-preenche via ViaCEP"}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="block space-y-1 sm:col-span-2">
                    <span className="text-xs font-bold text-zinc-300">Rua *</span>
                    <input
                      data-testid="kyc-adega-rua"
                      type="text"
                      value={rua}
                      onChange={(e) => setRua(e.target.value)}
                      placeholder="Av. / Rua"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-zinc-300">Número *</span>
                    <input
                      data-testid="kyc-adega-numero"
                      type="text"
                      value={numero}
                      onChange={(e) => setNumero(e.target.value)}
                      placeholder="Nº"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-zinc-300">Bairro *</span>
                    <input
                      data-testid="kyc-adega-bairro"
                      type="text"
                      value={bairro}
                      onChange={(e) => setBairro(e.target.value)}
                      placeholder="Ex.: Itaguá"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-zinc-300">Cidade *</span>
                    <input
                      data-testid="kyc-adega-cidade"
                      type="text"
                      value={cidade}
                      onChange={(e) => setCidade(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-zinc-300">Estado *</span>
                    <input
                      data-testid="kyc-adega-estado"
                      type="text"
                      maxLength={2}
                      value={estado}
                      onChange={(e) => setEstado(e.target.value.toUpperCase())}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm uppercase text-white outline-none"
                    />
                  </label>
                </div>
              </div>
            )}

            {/* ADEGAS — PASSO 6: DOCUMENTOS DO LOCAL */}
            {currentStepMeta.id === "adega_business_docs" && (
              <div data-testid="kyc-step-adega-business-docs" className="space-y-3.5">
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">CNPJ *</span>
                  <input
                    data-testid="kyc-adega-cnpj"
                    type="text"
                    inputMode="numeric"
                    value={cnpj}
                    onChange={(e) => setCnpj(maskCNPJ(e.target.value))}
                    placeholder="00.000.000/0000-00"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm font-mono text-white outline-none"
                  />
                </label>

                <KycUploadSlot
                  testId="kyc-upload-cnpj-doc"
                  label="Comprovante / Cartão CNPJ"
                  valueUrl={cnpjDocUrl}
                  uploading={uploadingField === "cnpj_doc"}
                  onSelectFile={(f) => void handleUploadFile("cnpj_doc", f, setCnpjDocUrl)}
                />

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Inscrição Estadual *</span>
                  <input
                    data-testid="kyc-adega-ie"
                    type="text"
                    value={inscricaoEstadual}
                    onChange={(e) => setInscricaoEstadual(e.target.value)}
                    placeholder="Número da Inscrição Estadual"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-sm font-mono text-white outline-none"
                  />
                </label>

                <KycUploadSlot
                  testId="kyc-upload-ie-doc"
                  label="Comprovante de Inscrição Estadual"
                  valueUrl={inscricaoEstadualDocUrl}
                  uploading={uploadingField === "ie_doc"}
                  onSelectFile={(f) => void handleUploadFile("ie_doc", f, setInscricaoEstadualDocUrl)}
                />

                <KycUploadSlot
                  testId="kyc-upload-alvara-doc"
                  label="Alvará de Funcionamento"
                  valueUrl={alvaraFuncionamentoUrl}
                  uploading={uploadingField === "alvara_doc"}
                  onSelectFile={(f) => void handleUploadFile("alvara_doc", f, setAlvaraFuncionamentoUrl)}
                />
              </div>
            )}

            {/* ADEGAS — PASSO 7: LOGÍSTICA E ÁREA DE ATUAÇÃO */}
            {currentStepMeta.id === "adega_logistics" && (
              <div data-testid="kyc-step-adega-logistics" className="space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-zinc-300">
                      Bairros atendidos em Ubatuba *
                    </span>
                    <span className="text-[11px] font-mono text-[#00E676]">
                      {bairrosAtendidos.length} selecionado(s)
                    </span>
                  </div>

                  {bairrosAtendidos.length > 0 && (
                    <div
                      data-testid="kyc-adega-selected-bairros"
                      className="flex flex-wrap gap-1.5"
                    >
                      {bairrosAtendidos.map((b) => (
                        <button
                          key={b}
                          type="button"
                          onClick={() => toggleBairro(b)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#00E676]/15 border border-[#00E676]/40 text-[11px] font-bold text-[#00E676] cursor-pointer"
                        >
                          <span>{b}</span>
                          <X size={11} />
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="relative">
                    <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
                    <input
                      data-testid="kyc-adega-bairro-search"
                      type="text"
                      value={bairroSearch}
                      onChange={(e) => setBairroSearch(e.target.value)}
                      placeholder="Buscar bairro de Ubatuba..."
                      className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#121215] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none"
                    />
                  </div>

                  <div
                    data-testid="kyc-adega-bairros-list"
                    className="max-h-44 overflow-y-auto rounded-2xl bg-[#121215] border border-zinc-800 p-2 grid grid-cols-1 sm:grid-cols-2 gap-1"
                  >
                    {filteredBairros.map((b) => {
                      const checked = bairrosAtendidos.includes(b);
                      return (
                        <label
                          key={b}
                          className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-xs cursor-pointer transition-colors ${
                            checked
                              ? "bg-[#00E676]/15 text-white font-bold"
                              : "text-zinc-300 hover:bg-zinc-900"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleBairro(b)}
                            className="accent-[#00E676]"
                          />
                          <span className="truncate">{b}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="text-xs font-bold text-zinc-300 block">
                    Tem moto ou carro para entregas? *
                  </span>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button
                      type="button"
                      data-testid="kyc-adega-veiculo-moto"
                      onClick={() => toggleVeiculoEntrega("moto")}
                      className={`py-2.5 px-3 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        deliveryVehicleChoice === "sim" && veiculosEntrega.includes("moto")
                          ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                          : "bg-[#121215] text-zinc-300 border-zinc-800 hover:border-zinc-600"
                      }`}
                    >
                      <Bike size={14} />
                      <span>Sim — Moto</span>
                    </button>

                    <button
                      type="button"
                      data-testid="kyc-adega-veiculo-carro"
                      onClick={() => toggleVeiculoEntrega("carro")}
                      className={`py-2.5 px-3 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        deliveryVehicleChoice === "sim" && veiculosEntrega.includes("carro")
                          ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                          : "bg-[#121215] text-zinc-300 border-zinc-800 hover:border-zinc-600"
                      }`}
                    >
                      <Car size={14} />
                      <span>Sim — Carro</span>
                    </button>

                    <button
                      type="button"
                      data-testid="kyc-adega-veiculo-nao"
                      onClick={() => {
                        setDeliveryVehicleChoice("nao");
                        setVeiculosEntrega([]);
                      }}
                      className={`py-2.5 px-3 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        deliveryVehicleChoice === "nao"
                          ? "bg-amber-500/20 text-amber-200 border-amber-500/50"
                          : "bg-[#121215] text-zinc-300 border-zinc-800 hover:border-zinc-600"
                      }`}
                    >
                      <Building2 size={14} />
                      <span>Não</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Rodapé fixo */}
          <div className="px-5 py-4 bg-[#121215] border-t border-zinc-800 flex items-center justify-between gap-3 shrink-0">
            <button
              type="button"
              data-testid="kyc-wizard-back-btn"
              disabled={savingStep}
              onClick={() => {
                setErrorMsg(null);
                if (step > 1) setStep((s) => s - 1);
                else onClose();
              }}
              className="px-4 py-3 rounded-xl bg-[#09090B] hover:bg-zinc-900 border border-zinc-700 text-xs font-bold text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft size={15} />
              <span>Voltar</span>
            </button>

            {!isLastStep ? (
              <button
                type="button"
                data-testid="kyc-wizard-next-btn"
                disabled={nextDisabled}
                onClick={() => void handleNext()}
                className="flex-1 py-3 px-5 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
              >
                {savingStep ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    <span>Salvando...</span>
                  </>
                ) : (
                  <>
                    <span>Próximo</span>
                    <ArrowRight size={15} />
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                data-testid="kyc-wizard-finish-btn"
                disabled={savingStep || uploadingField !== null}
                onClick={() => void handleFinish()}
                className="flex-1 py-3 px-5 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
              >
                {savingStep ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    <span>Enviando cadastro...</span>
                  </>
                ) : (
                  <>
                    <Check size={16} />
                    <span>Concluir Cadastro</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>

      {showGpsModal && (
        <GpsAddressNumberModal
          isOpen={showGpsModal}
          initialAddress={gpsAddress || `${rua || ""}, ${bairro || ""}, Ubatuba - SP`}
          onClose={() => setShowGpsModal(false)}
          onConfirm={(fullAddr) => {
            const parts = fullAddr.split(",").map((s) => s.trim());
            if (parts[0]) setRua(parts[0]);
            if (parts[1]) setNumero(parts[1]);
            if (parts[2]) setBairro(parts[2]);
            setShowGpsModal(false);
          }}
        />
      )}
    </>
  );
}

export default ProviderKycWizardModal;
