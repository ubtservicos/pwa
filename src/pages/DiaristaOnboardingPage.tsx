import { ChangeEvent, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Award,
  Camera,
  Check,
  CheckCircle2,
  DollarSign,
  FileText,
  KeyRound,
  MapPin,
  Phone,
  Ruler,
  ShieldCheck,
  UploadCloud,
  User,
} from "lucide-react";
import FormFieldLight from "@/components/prestador/FormFieldLight";
import PrimaryButtonLight from "@/components/prestador/PrimaryButtonLight";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { maskCPF, maskPhone } from "@/utils/masks";
import { supabase } from "@/lib/supabase";
import { toast } from "sonner";
import { useKycVault } from "@/hooks/useKycVault";
import {
  useCanonicalUserPrefill,
  syncCanonicalProfile,
} from "@/hooks/useCanonicalUserPrefill";
import { KycReusedDocBadge } from "@/components/KycReusedDocBadge";
import { ProviderKycWizardModal } from "@/components/kyc/ProviderKycWizardModal";
import {
  readKycWizardResume,
  clearKycWizardResume,
} from "@/components/financeiro/MercadoPagoConnectBox";
import { BAIRROS_UBATUBA } from "@/lib/ubatubaLocations";
import { DEFAULT_DIARISTA_PRICING } from "@/lib/diaristasSizing";
import { SplitBrutoLiquidoInputs } from "@/components/SplitBrutoLiquidoInputs";
import { useActivePlatformSplit } from "@/hooks/useActivePlatformSplit";
import { formatSplitPercentPtBr } from "@/lib/splitPriceCalculator";

const DIAS = ["seg", "ter", "qua", "qui", "sex", "sab", "dom"] as const;
const DIA_LBL: Record<(typeof DIAS)[number], string> = {
  seg: "Seg",
  ter: "Ter",
  qua: "Qua",
  qui: "Qui",
  sex: "Sex",
  sab: "Sáb",
  dom: "Dom",
};
const HORARIOS_PADRAO = [
  "07:00",
  "08:00",
  "09:00",
  "10:00",
  "11:00",
  "12:00",
  "13:00",
  "14:00",
  "15:00",
  "16:00",
  "17:00",
  "18:00",
];

type UploadKey =
  | "rg_frente"
  | "rg_verso"
  | "selfie"
  | "comprovante_residencia"
  | "antecedentes"
  | "certificado";

const TABS = ["Dados & KYC", "Selos", "Preços", "Kit Produtos", "Agenda"] as const;
type TabKey = (typeof TABS)[number];

const DiaristaOnboardingPage = () => {
  const navigate = useNavigate();
  const user = useCurrentUser();
  const activeSplit = useActivePlatformSplit();
  const { vault } = useKycVault();
  const { prefill: canonicalPrefill, loading: canonicalLoading } = useCanonicalUserPrefill(Boolean(user?.uid));
  const [activeTab, setActiveTab] = useState<TabKey>("Dados & KYC");
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardInitialStep, setWizardInitialStep] = useState(1);

  useEffect(() => {
    const resume = readKycWizardResume();
    if (resume && resume.category === "diaristas") {
      setWizardInitialStep(resume.step || 2);
      setWizardOpen(true);
      clearKycWizardResume();
    }
  }, []);

  // Mandatory KYC & profile fields
  const [nome, setNome] = useState("");
  const [cpf, setCpf] = useState("");
  const [telefone, setTelefone] = useState("");
  const [chavePix, setChavePix] = useState("");
  const [sexo, setSexo] = useState<"masculino" | "feminino" | null>(null);
  const [bairros, setBairros] = useState<string[]>([]);
  const [showBairrosModal, setShowBairrosModal] = useState(false);

  // KYC docs (envio não restritivo: falta de doc ou "Não possui" vai para análise do Admin UBT)
  const [rgFrenteUrl, setRgFrenteUrl] = useState("");
  const [rgVersoUrl, setRgVersoUrl] = useState("");
  const [selfieUrl, setSelfieUrl] = useState("");
  const [comprovanteResidenciaUrl, setComprovanteResidenciaUrl] = useState("");
  const [missingDocs, setMissingDocs] = useState<Record<string, boolean>>({});

  // Optional non-blocking trust badges
  const [anosExperiencia, setAnosExperiencia] = useState("");
  const [levaKitProprio, setLevaKitProprio] = useState(false);
  const [atendePets, setAtendePets] = useState(false);
  const [referenciasTexto, setReferenciasTexto] = useState("");
  const [antecedentesPhotoUrl, setAntecedentesPhotoUrl] = useState("");
  const [certificadoPhotoUrl, setCertificadoPhotoUrl] = useState("");
  const [meiCnpj, setMeiCnpj] = useState("");

  // Pricing & kit & schedule
  const [valorPorM2, setValorPorM2] = useState("3.50");
  const [valorMinimo, setValorMinimo] = useState("140.00");
  const [minimoM2, setMinimoM2] = useState("40");
  const [valorKitnet, setValorKitnet] = useState(String(DEFAULT_DIARISTA_PRICING.valorKitnet.toFixed(2)));
  const [valorAte1Quarto, setValorAte1Quarto] = useState(String(DEFAULT_DIARISTA_PRICING.valorAte1Quarto.toFixed(2)));
  const [valorAte2Quartos, setValorAte2Quartos] = useState(String(DEFAULT_DIARISTA_PRICING.valorAte2Quartos.toFixed(2)));
  const [valorAte3Quartos, setValorAte3Quartos] = useState(String(DEFAULT_DIARISTA_PRICING.valorAte3Quartos.toFixed(2)));
  const [valorQuartoExtra, setValorQuartoExtra] = useState(String(DEFAULT_DIARISTA_PRICING.valorQuartoExtra.toFixed(2)));
  const [adicionalPesadaPct, setAdicionalPesadaPct] = useState(String(DEFAULT_DIARISTA_PRICING.adicionalLimpezaPesadaPct));
  const [taxaLevarProdutos, setTaxaLevarProdutos] = useState(String(DEFAULT_DIARISTA_PRICING.taxaLevarProdutos.toFixed(2)));
  const [materiaisSel, setMateriaisSel] = useState<string[]>(["vassoura", "luvas", "panos", "produtos"]);
  const [materiaisDetalhes, setMateriaisDetalhes] = useState<any[]>([]);
  const [loadingMateriais, setLoadingMateriais] = useState(false);
  const [disponibilidade, setDisponibilidade] = useState<Record<string, boolean>>({
    seg: true,
    ter: true,
    qua: true,
    qui: true,
    sex: true,
    sab: false,
    dom: false,
  });
  const [horariosPorDia, setHorariosPorDia] = useState<Record<string, string[]>>({
    seg: ["08:00", "09:00", "13:00"],
    ter: ["08:00", "09:00", "13:00"],
    qua: ["08:00", "09:00", "13:00"],
    qui: ["08:00", "09:00", "13:00"],
    sex: ["08:00", "09:00", "13:00"],
  });
  const [diaEditando, setDiaEditando] = useState<string | null>("seg");
  const [calcM2, setCalcM2] = useState("");

  const [existingKycStatus, setExistingKycStatus] = useState<string>("none");
  const [reusedDocs, setReusedDocs] = useState<Record<string, boolean>>({});
  const [uploadingKey, setUploadingKey] = useState<UploadKey | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (canonicalLoading || canonicalPrefill.sources_found.length === 0) return;
    const p = canonicalPrefill.personal;
    const d = canonicalPrefill.documents;
    if (p.nome_completo) setNome((prev) => prev || p.nome_completo);
    if (p.cpf) setCpf((prev) => prev || maskCPF(p.cpf));
    if (p.telefone) setTelefone((prev) => prev || maskPhone(p.telefone));
    if (p.chave_pix) setChavePix((prev) => prev || p.chave_pix);
    if (p.sexo === "masculino" || p.sexo === "feminino") {
      setSexo((prev) => prev || (p.sexo as "masculino" | "feminino"));
    }
    if (d.doc_frente_url) setRgFrenteUrl((prev) => prev || d.doc_frente_url);
    if (d.doc_verso_url) setRgVersoUrl((prev) => prev || d.doc_verso_url);
    if (d.selfie_doc_url) setSelfieUrl((prev) => prev || d.selfie_doc_url);
    if (canonicalPrefill.business.cnpj) {
      setMeiCnpj((prev) => prev || canonicalPrefill.business.cnpj);
    }
  }, [canonicalPrefill, canonicalLoading]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
    const tabEl = document.getElementById(`tab-${activeTab}`);
    if (tabEl) {
      tabEl.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
    }
  }, [activeTab]);

  useEffect(() => {
    let active = true;
    async function loadInitial() {
      setLoadingMateriais(true);
      try {
        const [resMateriais, resMedias, profileRpcRes, cadRpcRes] = await Promise.all([
          supabase.from("diarista_materiais_padrao").select("*"),
          supabase.from("vw_diarista_materiais_media_7d").select("*"),
          user.uid
            ? Promise.resolve(supabase.rpc("get_my_diarista_profile")).catch(() => ({ data: null, error: null }))
            : Promise.resolve({ data: null, error: null }),
          user.uid
            ? Promise.resolve(supabase.rpc("get_my_cadastral_profile")).catch(() => ({ data: null, error: null }))
            : Promise.resolve({ data: null, error: null }),
        ]);

        if (!active) return;

        const medias: Record<string, number> = {};
        if (Array.isArray(resMedias.data)) {
          resMedias.data.forEach((m: any) => {
            medias[m.material_id] = Number(m.preco_medio);
          });
        }

        const cad = (cadRpcRes as any)?.data;
        const perfilRaw = (profileRpcRes as any)?.data;
        const perfil =
          perfilRaw && typeof perfilRaw === "object" ? (perfilRaw as any).record ?? perfilRaw : null;

        if (perfil && (perfil.user_id || perfil.cpf || perfil.nome)) {
          setExistingKycStatus(perfil.kyc_status || "none");
          setNome(perfil.nome || cad?.nome || user.name || "");
          if (perfil.cpf) setCpf(maskCPF(String(perfil.cpf)));
          else if (cad?.cpf) setCpf(maskCPF(String(cad.cpf)));
          if (perfil.telefone) setTelefone(maskPhone(String(perfil.telefone)));
          else if (cad?.telefone) setTelefone(maskPhone(String(cad.telefone)));
          setChavePix(perfil.chave_pix || cad?.chave_pix || "");

          const resolvedSexo = perfil.sexo || perfil.gender;
          if (resolvedSexo === "masculino" || resolvedSexo === "feminino") {
            setSexo(resolvedSexo);
          }

          if (Array.isArray(perfil.bairros_atendimento) && perfil.bairros_atendimento.length > 0) {
            setBairros(perfil.bairros_atendimento);
          } else if (typeof perfil.endereco === "string" && perfil.endereco.trim()) {
            setBairros(perfil.endereco.split(",").map((s: string) => s.trim()).filter(Boolean));
          }

          if (perfil.valor_por_m2 != null) setValorPorM2(String(perfil.valor_por_m2));
          if (perfil.valor_minimo != null) setValorMinimo(String(perfil.valor_minimo));
          if (perfil.minimo_m2 != null) setMinimoM2(String(perfil.minimo_m2));
          if (perfil.valor_kitnet != null) setValorKitnet(String(perfil.valor_kitnet));
          if (perfil.valor_ate_1_quarto != null) setValorAte1Quarto(String(perfil.valor_ate_1_quarto));
          if (perfil.valor_ate_2_quartos != null) setValorAte2Quartos(String(perfil.valor_ate_2_quartos));
          if (perfil.valor_ate_3_quartos != null) setValorAte3Quartos(String(perfil.valor_ate_3_quartos));
          if (perfil.valor_quarto_extra != null) setValorQuartoExtra(String(perfil.valor_quarto_extra));
          if (perfil.adicional_limpeza_pesada_pct != null) setAdicionalPesadaPct(String(perfil.adicional_limpeza_pesada_pct));
          if (perfil.taxa_levar_produtos != null) setTaxaLevarProdutos(String(perfil.taxa_levar_produtos));
          if (Array.isArray(perfil.materiais)) setMateriaisSel(perfil.materiais);
          if (perfil.disponibilidade && typeof perfil.disponibilidade === "object") {
            setDisponibilidade(perfil.disponibilidade);
          }
          if (perfil.horarios_por_dia && typeof perfil.horarios_por_dia === "object") {
            setHorariosPorDia(perfil.horarios_por_dia);
          }

          setRgFrenteUrl(perfil.rg_cnh_frente_url || "");
          setRgVersoUrl(perfil.rg_cnh_verso_url || "");
          setSelfieUrl(perfil.selfie_url || "");
          setComprovanteResidenciaUrl(perfil.comprovante_residencia_url || "");

          if (perfil.anos_experiencia != null) setAnosExperiencia(String(perfil.anos_experiencia));
          setLevaKitProprio(Boolean(perfil.leva_kit_proprio));
          setAtendePets(Boolean(perfil.atende_pets));
          setReferenciasTexto(perfil.referencias_texto || "");
          setAntecedentesPhotoUrl(perfil.antecedentes_photo_url || "");
          setCertificadoPhotoUrl(perfil.certificado_photo_url || "");
          setMeiCnpj(perfil.mei_cnpj || "");

          if (Array.isArray(perfil.materiais_detalhes) && Array.isArray(resMateriais.data)) {
            const savedDetails = perfil.materiais_detalhes;
            setMateriaisDetalhes(
              resMateriais.data.map((m: any) => {
                const saved = savedDetails.find((x: any) => x.id === m.id);
                return {
                  id: m.id,
                  nome: m.nome,
                  emoji: m.emoji,
                  categoria: m.categoria,
                  ativo: saved ? Boolean(saved.ativo) : true,
                  precoEditado: saved ? Number(saved.precoEditado) : Number(m.preco_medio),
                  precoMedioMercado: medias[m.id] || Number(m.preco_medio),
                };
              }),
            );
            setLoadingMateriais(false);
            return;
          }
        } else {
          setNome((prev) => prev || cad?.nome || (user.name !== "Visitante" ? user.name : ""));
          if (cad?.cpf || user.cpf) setCpf((prev) => prev || maskCPF(String(cad?.cpf || user.cpf)));
          if (cad?.telefone) setTelefone((prev) => prev || maskPhone(String(cad.telefone)));
          if (cad?.chave_pix) setChavePix((prev) => prev || cad.chave_pix);
        }

        if (Array.isArray(resMateriais.data)) {
          setMateriaisDetalhes(
            resMateriais.data.map((m: any) => ({
              id: m.id,
              nome: m.nome,
              emoji: m.emoji,
              categoria: m.categoria,
              ativo: true,
              precoEditado: Number(m.preco_medio),
              precoMedioMercado: medias[m.id] || Number(m.preco_medio),
            })),
          );
        }
      } catch (err) {
        console.error("[DiaristaOnboardingPage] Erro ao carregar dados iniciais:", err);
      } finally {
        if (active) setLoadingMateriais(false);
      }
    }
    loadInitial();
    return () => {
      active = false;
    };
  }, [user.uid, user.name, user.cpf]);

  // Reaproveitamento automático do Cofre KYC (Diaristas aceita RG ou CNH + comprovante)
  useEffect(() => {
    if (!vault || loadingMateriais) return;
    if (vault.nome) setNome((prev) => prev || vault.nome!);
    if (vault.cpf) setCpf((prev) => prev || maskCPF(vault.cpf!));
    if (vault.telefone) setTelefone((prev) => prev || maskPhone(vault.telefone!));
    if (vault.chave_pix) setChavePix((prev) => prev || vault.chave_pix!);
    if (vault.mei_cnpj) setMeiCnpj((prev) => prev || vault.mei_cnpj!);
    if (vault.gender) {
      const normalizedGender =
        vault.gender === "feminino" || vault.gender === "F"
          ? "feminino"
          : vault.gender === "masculino" || vault.gender === "M"
            ? "masculino"
            : null;
      if (normalizedGender) setSexo((prev) => prev || normalizedGender);
    }

    const vaultFrente = vault.rg_cnh_frente_url || vault.cnh_frente_url;
    const vaultVerso = vault.rg_cnh_verso_url || vault.cnh_verso_url;
    const vaultSelfie = vault.selfie_url;
    const vaultComp = vault.comprovante_residencia_url;

    setRgFrenteUrl((prev) => {
      if (!prev && vaultFrente) {
        setReusedDocs((r) => ({ ...r, rg_frente: true }));
        return vaultFrente;
      }
      return prev;
    });
    setRgVersoUrl((prev) => {
      if (!prev && vaultVerso) {
        setReusedDocs((r) => ({ ...r, rg_verso: true }));
        return vaultVerso;
      }
      return prev;
    });
    setSelfieUrl((prev) => {
      if (!prev && vaultSelfie) {
        setReusedDocs((r) => ({ ...r, selfie: true }));
        return vaultSelfie;
      }
      return prev;
    });
    setComprovanteResidenciaUrl((prev) => {
      if (!prev && vaultComp) {
        setReusedDocs((r) => ({ ...r, comprovante_residencia: true }));
        return vaultComp;
      }
      return prev;
    });
  }, [vault, loadingMateriais]);

  const handleUpload = async (key: UploadKey, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user.uid) return;

    setUploadingKey(key);
    try {
      const ext = (file.name.split(".").pop() || "jpg").toLowerCase();
      const filePath = `diarista/${user.uid}/${key}_${Date.now()}.${ext}`;

      const { error: uploadErr } = await supabase.storage
        .from("kyc-documents")
        .upload(filePath, file, { upsert: true });

      if (uploadErr) throw uploadErr;

      const { data: pubData } = supabase.storage.from("kyc-documents").getPublicUrl(filePath);
      const storedUrl = pubData?.publicUrl || filePath;

      if (key === "rg_frente") setRgFrenteUrl(storedUrl);
      if (key === "rg_verso") setRgVersoUrl(storedUrl);
      if (key === "selfie") setSelfieUrl(storedUrl);
      if (key === "comprovante_residencia") setComprovanteResidenciaUrl(storedUrl);
      if (key === "antecedentes") setAntecedentesPhotoUrl(storedUrl);
      if (key === "certificado") setCertificadoPhotoUrl(storedUrl);
      setReusedDocs((prev) => ({ ...prev, [key]: false }));

      toast.success("Documento enviado com segurança ✓");
    } catch (err: any) {
      console.error("[DiaristaOnboardingPage] Erro no upload KYC:", err);
      toast.error(err?.message || "Erro ao enviar documento. Tente novamente.");
    } finally {
      setUploadingKey(null);
      e.target.value = "";
    }
  };

  const finalize = async () => {
    if (submitting) return;
    if (!user.uid) {
      toast.error("Sessão expirada. Faça login novamente.");
      return;
    }

    const cleanCpf = cpf.replace(/\D/g, "");
    const cleanPhone = telefone.replace(/\D/g, "");
    const parsedValorM2 = Number(String(valorPorM2).replace(",", "."));
    const parsedValorMin = Number(String(valorMinimo).replace(",", "."));
    const parsedMinM2 = Math.max(10, Math.round(Number(minimoM2) || 40));

    if (!nome.trim()) {
      toast.error("Informe seu nome completo.");
      setActiveTab("Dados & KYC");
      return;
    }
    if (cleanCpf.length < 11) {
      toast.error("Informe um CPF válido com 11 dígitos.");
      setActiveTab("Dados & KYC");
      return;
    }
    if (cleanPhone.length < 10) {
      toast.error("Informe um telefone/WhatsApp válido.");
      setActiveTab("Dados & KYC");
      return;
    }
    if (!chavePix.trim()) {
      toast.error("Informe sua chave PIX para recebimentos.");
      setActiveTab("Dados & KYC");
      return;
    }
    if (!sexo) {
      toast.error("Selecione o sexo para seu perfil.");
      setActiveTab("Dados & KYC");
      return;
    }
    if (bairros.length === 0) {
      toast.error("Selecione pelo menos um bairro de atendimento.");
      setActiveTab("Dados & KYC");
      return;
    }
    if (!Number.isFinite(parsedValorM2) || parsedValorM2 <= 0) {
      toast.error("Informe um valor válido por m².");
      setActiveTab("Preços");
      return;
    }
    if (!Number.isFinite(parsedValorMin) || parsedValorMin <= 0) {
      toast.error("Informe um valor mínimo válido para a diária.");
      setActiveTab("Preços");
      return;
    }
    const hasAnyDay = Object.values(disponibilidade).some(Boolean);
    if (!hasAnyDay) {
      toast.error("Marque ao menos um dia disponível na sua agenda.");
      setActiveTab("Agenda");
      return;
    }

    const parsedAnos = anosExperiencia.trim() ? Number.parseInt(anosExperiencia.trim(), 10) : null;

    setSubmitting(true);
    try {
      const { data, error } = await supabase.rpc("submit_diarista_kyc", {
        p_nome: nome.trim(),
        p_cpf: cleanCpf,
        p_telefone: cleanPhone,
        p_chave_pix: chavePix.trim(),
        p_sexo: sexo,
        p_bairros_atendimento: bairros,
        p_valor_por_m2: Number(parsedValorM2.toFixed(2)),
        p_valor_minimo: Number(parsedValorMin.toFixed(2)),
        p_minimo_m2: parsedMinM2,
        p_disponibilidade: disponibilidade,
        p_horarios_por_dia: horariosPorDia,
        p_rg_cnh_frente_url: missingDocs.rg_frente ? null : rgFrenteUrl || null,
        p_rg_cnh_verso_url: missingDocs.rg_verso ? null : rgVersoUrl || null,
        p_selfie_url: missingDocs.selfie ? null : selfieUrl || null,
        p_comprovante_residencia_url: missingDocs.comprovante_residencia
          ? null
          : comprovanteResidenciaUrl || null,
        p_anos_experiencia: parsedAnos !== null && Number.isFinite(parsedAnos) && parsedAnos >= 0 ? parsedAnos : null,
        p_leva_kit_proprio: levaKitProprio,
        p_atende_pets: atendePets,
        p_referencias_texto: referenciasTexto.trim() || null,
        p_antecedentes_photo_url: antecedentesPhotoUrl.trim() || null,
        p_certificado_photo_url: certificadoPhotoUrl.trim() || null,
        p_mei_cnpj: meiCnpj.trim() || null,
        p_materiais: materiaisSel,
        p_materiais_detalhes: materiaisDetalhes,
      });

      if (error) {
        throw error;
      }

      void syncCanonicalProfile({
        nome_completo: nome.trim(),
        cpf: cleanCpf,
        telefone: cleanPhone,
        sexo: sexo || null,
        doc_frente_url: rgFrenteUrl,
        doc_verso_url: rgVersoUrl,
        selfie_doc_url: selfieUrl,
      });

      // Persiste tabela de preços por faixa de quartos/imóvel (v1.32.0)
      const parseNum = (raw: string, fallback: number) => {
        const n = Number(String(raw).replace(",", "."));
        return Number.isFinite(n) && n >= 0 ? Number(n.toFixed(2)) : fallback;
      };
      await supabase
        .from("diarista_perfis")
        .update({
          valor_kitnet: parseNum(valorKitnet, DEFAULT_DIARISTA_PRICING.valorKitnet),
          valor_ate_1_quarto: parseNum(valorAte1Quarto, DEFAULT_DIARISTA_PRICING.valorAte1Quarto),
          valor_ate_2_quartos: parseNum(valorAte2Quartos, DEFAULT_DIARISTA_PRICING.valorAte2Quartos),
          valor_ate_3_quartos: parseNum(valorAte3Quartos, DEFAULT_DIARISTA_PRICING.valorAte3Quartos),
          valor_quarto_extra: parseNum(valorQuartoExtra, DEFAULT_DIARISTA_PRICING.valorQuartoExtra),
          adicional_limpeza_pesada_pct: parseNum(adicionalPesadaPct, DEFAULT_DIARISTA_PRICING.adicionalLimpezaPesadaPct),
          taxa_levar_produtos: parseNum(taxaLevarProdutos, DEFAULT_DIARISTA_PRICING.taxaLevarProdutos),
        })
        .eq("user_id", user.uid);

      // Best-effort record declared material prices for 7d market average
      if (materiaisDetalhes.length > 0) {
        const precosPayload = materiaisDetalhes
          .filter((m) => m.ativo && Number(m.precoEditado) > 0)
          .map((m) => ({
            prestador_id: user.uid,
            material_id: m.id,
            preco: Number(m.precoEditado),
          }));
        if (precosPayload.length > 0) {
          await supabase.from("diarista_materiais_precos_declarados").insert(precosPayload);
        }
      }

      const returnedStatus = (data as any)?.kyc_status || existingKycStatus;
      toast.success(
        returnedStatus === "approved"
          ? "Perfil de Diarista atualizado ✓"
          : "Cadastro e documentos enviados para análise KYC ✓",
      );

      if (returnedStatus === "approved") {
        navigate("/app/prestador/diaristas/agenda", { replace: true });
      } else {
        navigate("/app/prestador/diaristas/kyc-pending", { replace: true });
      }
    } catch (err: any) {
      console.error("[DiaristaOnboardingPage] Erro ao enviar KYC:", err);
      toast.error(err?.message || "Erro ao enviar cadastro. Verifique os campos e tente novamente.");
    } finally {
      setSubmitting(false);
    }
  };

  const renderUploadCard = (
    key: UploadKey,
    label: string,
    description: string,
    currentUrl: string,
    isKycDoc: boolean,
  ) => {
    const isUploading = uploadingKey === key;
    const isMarkedMissing = Boolean(missingDocs[key]);
    const done = Boolean(currentUrl) && !isMarkedMissing;
    return (
      <div key={key} className="space-y-1.5">
        <label
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            padding: 14,
            borderRadius: 12,
            cursor: "pointer",
            background: done
              ? "rgba(0,255,102,0.08)"
              : isMarkedMissing
                ? "rgba(245,166,35,0.08)"
                : "var(--prestador-card)",
            border: `1px solid ${
              done
                ? "rgba(0,255,102,0.35)"
                : isMarkedMissing
                  ? "rgba(245,166,35,0.35)"
                  : "var(--prestador-border)"
            }`,
          }}
        >
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: 10,
              background: done ? "rgba(0,255,102,0.18)" : "rgba(255,255,255,0.06)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            {done ? <CheckCircle2 size={20} color="#00FF66" /> : key === "selfie" ? <Camera size={20} color="#A1A1AA" /> : <UploadCloud size={20} color="#A1A1AA" />}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <p style={{ fontFamily: "DM Sans", fontSize: 13, fontWeight: 600, color: "#FFFFFF", margin: 0 }}>
              {label}{" "}
              {isKycDoc ? (
                <span style={{ color: "#F5A623", fontWeight: 500, fontSize: 11 }}>
                  (análise KYC)
                </span>
              ) : (
                <span style={{ color: "#A1A1AA", fontWeight: 400 }}>(opcional)</span>
              )}
            </p>
            <p
              style={{
                fontFamily: "DM Sans",
                fontSize: 11,
                color: done ? "#00FF66" : isMarkedMissing ? "#F5A623" : "#A1A1AA",
                margin: "2px 0 0",
              }}
            >
              {isUploading
                ? "Enviando..."
                : done
                  ? "Arquivo enviado ✓ (toque para trocar)"
                  : isMarkedMissing
                    ? "Marcado como 'Não possui' — será analisado pela equipe UBT"
                    : description}
            </p>
          </div>
          <input
            id={`dia-upload-${key}`}
            type="file"
            accept="image/*,.pdf"
            aria-label={label}
            onChange={(e) => {
              setMissingDocs((prev) => ({ ...prev, [key]: false }));
              handleUpload(key, e);
            }}
            disabled={isUploading}
            style={{ display: "none" }}
          />
        </label>
        {isKycDoc && (
          <div className="flex items-center justify-between gap-2 px-1">
            <button
              type="button"
              data-testid={`diarista-doc-nao-possui-${key}`}
              onClick={() => {
                setMissingDocs((prev) => {
                  const nextVal = !prev[key];
                  if (nextVal) {
                    if (key === "rg_frente") setRgFrenteUrl("");
                    if (key === "rg_verso") setRgVersoUrl("");
                    if (key === "selfie") setSelfieUrl("");
                    if (key === "comprovante_residencia") setComprovanteResidenciaUrl("");
                  }
                  return { ...prev, [key]: nextVal };
                });
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                isMarkedMissing
                  ? "bg-amber-400/20 border-amber-400/50 text-amber-200"
                  : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {isMarkedMissing ? "✓ Não possui (enviar sem este doc)" : "Não possui / Enviar depois"}
            </button>
            {reusedDocs[key] && done && (
              <KycReusedDocBadge
                onReplace={() => document.getElementById(`dia-upload-${key}`)?.click()}
              />
            )}
          </div>
        )}
        {!isKycDoc && reusedDocs[key] && done && (
          <KycReusedDocBadge
            onReplace={() => document.getElementById(`dia-upload-${key}`)?.click()}
          />
        )}
      </div>
    );
  };

  return (
    <div style={{ background: "var(--prestador-bg)", minHeight: "100svh", padding: "24px 24px 180px", overflowY: "auto", color: "white" }}>
      <header style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20 }}>
        <button onClick={() => navigate("/app/prestador/home")} style={{ background: "none", border: "none", cursor: "pointer", padding: 0 }} aria-label="Voltar">
          <ArrowLeft size={22} color="#FFFFFF" />
        </button>
        <div>
          <h1 style={{ fontFamily: "Syne", fontSize: 18, fontWeight: 700, color: "#FFFFFF", margin: 0 }}>Cadastro Diarista</h1>
          <p style={{ fontFamily: "DM Sans", fontSize: 11, color: "#A1A1AA", margin: 0 }}>
            KYC obrigatório para ficar online · Selos extras são opcionais
          </p>
        </div>
      </header>

      <div className="mb-4 rounded-2xl bg-[#121215] border border-[#00E676]/35 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold text-[#00E676] uppercase tracking-wider m-0">
            Novo Cadastro Guiado
          </p>
          <p className="text-xs text-zinc-300 m-0 mt-0.5">
            Conclua seu KYC passo a passo em 4 etapas rápidas (Mercado Pago + Documentos).
          </p>
        </div>
        <button
          type="button"
          data-testid="open-diaristas-kyc-wizard"
          onClick={() => {
            setWizardInitialStep(1);
            setWizardOpen(true);
          }}
          className="px-4 py-2.5 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold cursor-pointer shrink-0"
        >
          Abrir Cadastro em Etapas
        </button>
      </div>

      <ProviderKycWizardModal
        isOpen={wizardOpen}
        category="diaristas"
        initialStep={wizardInitialStep}
        returnPath="/app/prestador/diaristas/onboarding"
        onClose={() => setWizardOpen(false)}
        onComplete={() => {
          setWizardOpen(false);
          navigate("/app/prestador/diaristas/kyc-pending");
        }}
      />

      <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 16, marginBottom: 12, scrollbarWidth: "none" }}>
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            id={`tab-${t}`}
            onClick={() => setActiveTab(t)}
            style={{
              padding: "9px 16px",
              borderRadius: 999,
              background: activeTab === t ? "#00FF66" : "rgba(255,255,255,0.06)",
              color: activeTab === t ? "#09090B" : "#A1A1AA",
              fontFamily: "DM Sans",
              fontWeight: 600,
              fontSize: 13,
              border: "none",
              cursor: "pointer",
              flexShrink: 0,
            }}
          >
            {t}
          </button>
        ))}
      </div>

      {activeTab === "Dados & KYC" && (
        <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 16 }}>
          <FormFieldLight label="Nome completo *" icon={User} value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Seu nome completo" />
          <FormFieldLight label="CPF *" value={cpf} onChange={(e) => setCpf(maskCPF(e.target.value))} placeholder="000.000.000-00" />
          <FormFieldLight label="Telefone / WhatsApp *" icon={Phone} value={telefone} onChange={(e) => setTelefone(maskPhone(e.target.value))} placeholder="(12) 99999-9999" />
          <FormFieldLight label="Chave PIX para recebimentos *" icon={KeyRound} value={chavePix} onChange={(e) => setChavePix(e.target.value)} placeholder="CPF, telefone, e-mail ou chave aleatória" />

          <div>
            <p style={{ fontFamily: "DM Sans", fontSize: 12, fontWeight: 600, color: "#A1A1AA", marginBottom: 8 }}>Sexo *</p>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {(["feminino", "masculino"] as const).map((s) => {
                const sel = sexo === s;
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSexo(s)}
                    style={{ background: sel ? "rgba(0,255,102,0.1)" : "var(--prestador-card)", border: `2px solid ${sel ? "#00FF66" : "var(--prestador-border)"}`, borderRadius: 12, padding: 14, cursor: "pointer", textAlign: "center" }}
                  >
                    <span style={{ fontSize: 26 }}>{s === "feminino" ? "👩" : "👨"}</span>
                    <p style={{ fontFamily: "DM Sans", fontSize: 13, fontWeight: 600, color: "#FFFFFF", marginTop: 6, marginBottom: 0, textTransform: "capitalize" }}>{s}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p style={{ fontFamily: "DM Sans", fontSize: 13, fontWeight: 600, color: "#A1A1AA", marginBottom: 8 }}>Bairros de Atendimento *</p>
            <div
              onClick={() => setShowBairrosModal(true)}
              style={{ width: "100%", background: "var(--prestador-card)", border: "1px solid var(--prestador-border)", borderRadius: 12, minHeight: 48, padding: "12px 14px", cursor: "pointer", display: "flex", alignItems: "center" }}
            >
              <MapPin size={18} color="#A1A1AA" style={{ marginRight: 10, flexShrink: 0 }} />
              <span style={{ fontFamily: "DM Sans", fontSize: 14, color: bairros.length > 0 ? "#FFFFFF" : "#A1A1AA", flex: 1 }}>
                {bairros.length > 0 ? bairros.join(", ") : "Selecione os bairros..."}
              </span>
            </div>
          </div>

          <div style={{ marginTop: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
              <ShieldCheck size={16} color="#00FF66" />
              <h2 style={{ fontFamily: "Syne", fontSize: 15, fontWeight: 700, color: "#FFFFFF", margin: 0 }}>
                Documentos Obrigatórios (KYC)
              </h2>
            </div>
            <p style={{ fontFamily: "DM Sans", fontSize: 12, color: "#A1A1AA", marginTop: 0, marginBottom: 12 }}>
              A aprovação do KYC pela UBT é obrigatória para ficar online. Caso não possua algum documento agora, você pode marcar <strong>"Não possui"</strong> e enviar para análise da equipe UBT.
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {renderUploadCard("rg_frente", "RG ou CNH (Frente)", "Foto nítida da frente do documento", rgFrenteUrl, true)}
              {renderUploadCard("rg_verso", "RG ou CNH (Verso)", "Foto nítida do verso do documento", rgVersoUrl, true)}
              {renderUploadCard("selfie", "Selfie segurando o documento", "Foto do rosto em local bem iluminado", selfieUrl, true)}
              {renderUploadCard("comprovante_residencia", "Comprovante de Residência", "Conta de luz, água ou internet recente", comprovanteResidenciaUrl, true)}
            </div>
          </div>
        </div>
      )}

      {activeTab === "Selos" && (
        <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ background: "rgba(13,184,126,0.10)", border: "1px solid rgba(13,184,126,0.28)", borderRadius: 12, padding: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
              <Award size={16} color="#00FF66" />
              <h2 style={{ fontFamily: "Syne", fontSize: 15, fontWeight: 700, color: "#FFFFFF", margin: 0 }}>
                Selos de Confiança & Experiência (opcionais — exibidos ao cliente)
              </h2>
            </div>
            <p style={{ fontFamily: "DM Sans", fontSize: 12, color: "rgba(255,255,255,0.75)", margin: 0, lineHeight: 1.4 }}>
              Todos os campos abaixo são <strong>opcionais e não impeditivos</strong>: deixar em branco não bloqueia seu cadastro nem sua aprovação no KYC.
            </p>
          </div>

          <FormFieldLight
            label="Anos de experiência (opcional)"
            type="number"
            min="0"
            value={anosExperiencia}
            onChange={(e) => setAnosExperiencia(e.target.value)}
            placeholder="Ex.: 5"
          />

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <button
              type="button"
              onClick={() => setLevaKitProprio((v) => !v)}
              style={{
                padding: 14,
                borderRadius: 12,
                background: levaKitProprio ? "rgba(0,255,102,0.12)" : "var(--prestador-card)",
                border: `1.5px solid ${levaKitProprio ? "#00FF66" : "var(--prestador-border)"}`,
                color: "#FFFFFF",
                fontFamily: "DM Sans",
                fontSize: 13,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              🧴 Leva Kit Próprio: {levaKitProprio ? "Sim" : "Não"}
            </button>
            <button
              type="button"
              onClick={() => setAtendePets((v) => !v)}
              style={{
                padding: 14,
                borderRadius: 12,
                background: atendePets ? "rgba(0,255,102,0.12)" : "var(--prestador-card)",
                border: `1.5px solid ${atendePets ? "#00FF66" : "var(--prestador-border)"}`,
                color: "#FFFFFF",
                fontFamily: "DM Sans",
                fontSize: 13,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              🐾 Atende casas com Pets: {atendePets ? "Sim" : "Não"}
            </button>
          </div>

          <div>
            <label style={{ fontFamily: "DM Sans", fontSize: 12, fontWeight: 600, color: "#A1A1AA", display: "block", marginBottom: 6 }}>
              Referências / Experiência (opcional)
            </label>
            <textarea
              value={referenciasTexto}
              onChange={(e) => setReferenciasTexto(e.target.value)}
              placeholder="Ex.: Experiência em limpeza pós-obra, casas de temporada no Itaguá e Praia Grande..."
              style={{
                width: "100%",
                minHeight: 84,
                background: "var(--prestador-card)",
                border: "1px solid var(--prestador-border)",
                borderRadius: 12,
                padding: 12,
                color: "#FFFFFF",
                fontFamily: "DM Sans",
                fontSize: 13,
                outline: "none",
                resize: "vertical",
              }}
            />
          </div>

          <FormFieldLight
            label="CNPJ MEI (opcional)"
            icon={FileText}
            value={meiCnpj}
            onChange={(e) => setMeiCnpj(e.target.value)}
            placeholder="00.000.000/0001-00"
          />

          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {renderUploadCard("antecedentes", "Certidão de Antecedentes Criminais", "Opcional — exibe selo Antecedentes Verificados após checagem", antecedentesPhotoUrl, false)}
            {renderUploadCard("certificado", "Certificado de Curso / Treinamento", "Opcional — exibe selo Certificado no seu perfil", certificadoPhotoUrl, false)}
          </div>
        </div>
      )}

      {activeTab === "Preços" && (
        <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 14 }} data-testid="diarista-onboarding-tier-pricing">
          <h2 style={{ fontFamily: "Syne", fontSize: 18, fontWeight: 700, color: "#FFFFFF", margin: 0 }}>
            Valores por Faixa de Imóvel (Bruto ↔ Líquido)
          </h2>
          <div className="rounded-xl bg-[#00E676]/10 border border-[#00E676]/30 p-3 text-xs text-zinc-200 leading-relaxed">
            Digite o <strong className="text-white">Valor Bruto</strong> (pago pelo cliente) ou o{" "}
            <strong className="text-[#00E676]">Valor Líquido</strong> que deseja receber. Repasse atual:{" "}
            <strong className="text-[#00E676]">{formatSplitPercentPtBr(activeSplit.providerNetPercent)}</strong>{" "}
            para você · Taxa UBT{" "}
            <strong className="text-zinc-100">{formatSplitPercentPtBr(activeSplit.ubtTotalFeePercent)}</strong>.
          </div>

          <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-3.5 space-y-2">
            <p className="text-xs font-extrabold text-white m-0">
              Kitnet / Studio · Aprox. 25–40 m² <span className="text-zinc-400 font-normal">(Sugerido: R$ 140)</span>
            </p>
            <SplitBrutoLiquidoInputs
              grossValue={valorKitnet}
              onGrossChange={(v) => {
                setValorKitnet(v);
                setValorMinimo(v);
              }}
              grossInputTestId="diarista-preco-kitnet-bruto"
              netInputTestId="diarista-preco-kitnet-liquido"
              grossPlaceholder="140,00"
              hideLegend
            />
          </div>

          <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-3.5 space-y-2">
            <p className="text-xs font-extrabold text-white m-0">
              Até 1 quarto · Aprox. 40–55 m² <span className="text-zinc-400 font-normal">(Sugerido: R$ 170)</span>
            </p>
            <SplitBrutoLiquidoInputs
              grossValue={valorAte1Quarto}
              onGrossChange={setValorAte1Quarto}
              grossInputTestId="diarista-preco-1q-bruto"
              netInputTestId="diarista-preco-1q-liquido"
              grossPlaceholder="170,00"
              hideLegend
            />
          </div>

          <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-3.5 space-y-2">
            <p className="text-xs font-extrabold text-white m-0">
              Até 2 quartos · Aprox. 55–80 m² <span className="text-zinc-400 font-normal">(Sugerido: R$ 220)</span>
            </p>
            <SplitBrutoLiquidoInputs
              grossValue={valorAte2Quartos}
              onGrossChange={setValorAte2Quartos}
              grossInputTestId="diarista-preco-2q-bruto"
              netInputTestId="diarista-preco-2q-liquido"
              grossPlaceholder="220,00"
              hideLegend
            />
          </div>

          <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-3.5 space-y-2">
            <p className="text-xs font-extrabold text-white m-0">
              Até 3 quartos · Aprox. 80–120 m² <span className="text-zinc-400 font-normal">(Sugerido: R$ 290)</span>
            </p>
            <SplitBrutoLiquidoInputs
              grossValue={valorAte3Quartos}
              onGrossChange={setValorAte3Quartos}
              grossInputTestId="diarista-preco-3q-bruto"
              netInputTestId="diarista-preco-3q-liquido"
              grossPlaceholder="290,00"
              hideLegend
            />
          </div>

          <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-3.5 space-y-2">
            <p className="text-xs font-extrabold text-white m-0">
              Adicional por quarto extra (4+ quartos) <span className="text-zinc-400 font-normal">(Sugerido: R$ 55)</span>
            </p>
            <SplitBrutoLiquidoInputs
              grossValue={valorQuartoExtra}
              onGrossChange={setValorQuartoExtra}
              grossInputTestId="diarista-preco-extra-bruto"
              netInputTestId="diarista-preco-extra-liquido"
              grossPlaceholder="55,00"
              hideLegend
            />
          </div>

          <FormFieldLight
            label="Adicional Limpeza Pesada (% · Sugerido: 35%)"
            icon={Ruler}
            type="number"
            step="1"
            value={adicionalPesadaPct}
            onChange={(e) => setAdicionalPesadaPct(e.target.value)}
            placeholder="35"
          />

          <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-3.5 space-y-2">
            <p className="text-xs font-extrabold text-white m-0">
              Taxa para levar seus produtos <span className="text-zinc-400 font-normal">(Sugerido: R$ 30)</span>
            </p>
            <SplitBrutoLiquidoInputs
              grossValue={taxaLevarProdutos}
              onGrossChange={setTaxaLevarProdutos}
              grossInputTestId="diarista-preco-produtos-bruto"
              netInputTestId="diarista-preco-produtos-liquido"
              grossPlaceholder="30,00"
            />
          </div>
        </div>
      )}

      {activeTab === "Kit Produtos" && (
        <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 16 }}>
          <h2 style={{ fontFamily: "Syne", fontSize: 18, fontWeight: 700, color: "#FFFFFF", margin: 0 }}>Kit de Produtos</h2>
          <div style={{ background: "rgba(245,166,35,0.10)", border: "1px solid rgba(245,166,35,0.20)", borderRadius: 12, padding: 14 }}>
            <p style={{ fontFamily: "DM Sans", fontSize: 13, color: "#A1A1AA", margin: 0, lineHeight: 1.4 }}>
              <strong>Atenção:</strong> Os preços definidos aqui formarão o valor adicional caso o cliente solicite que você leve os materiais.
            </p>
          </div>
          <div style={{ background: "var(--prestador-card)", borderRadius: 12, border: "1px solid var(--prestador-border)", padding: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
              <p style={{ fontFamily: "DM Sans", fontSize: 14, fontWeight: 600, color: "#FFFFFF", margin: 0 }}>Detalhes do Kit</p>
              <div style={{ textAlign: "right" }}>
                <p style={{ fontFamily: "DM Sans", fontSize: 10, color: "#A1A1AA", margin: 0, textTransform: "uppercase" }}>Seu Kit</p>
                <p style={{ fontFamily: "Syne", fontSize: 16, fontWeight: 700, color: "#00FF66", margin: 0 }}>
                  R$ {materiaisDetalhes.filter((m) => m.ativo).reduce((a, b) => a + (Number(b.precoEditado) || 0), 0).toFixed(2)}
                </p>
              </div>
            </div>
            <p style={{ fontFamily: "DM Sans", fontSize: 11, color: "#A1A1AA", marginBottom: 16 }}>
              Média de mercado: <strong>R$ {materiaisDetalhes.filter((m) => m.ativo).reduce((a, b) => a + (Number(b.precoMedioMercado) || 0), 0).toFixed(2)}</strong>
            </p>

            {loadingMateriais ? (
              <p style={{ fontFamily: "DM Sans", fontSize: 12, color: "#A1A1AA", textAlign: "center", padding: "20px 0" }}>Carregando tabela...</p>
            ) : (
              ["quimicos", "utensilios"].map((cat) => (
                <div key={cat} style={{ marginBottom: 16 }}>
                  <p style={{ fontFamily: "Syne", fontSize: 12, fontWeight: 700, textTransform: "uppercase", color: "#A1A1AA", marginBottom: 8 }}>
                    {cat === "quimicos" ? "Produtos Químicos" : "Utensílios"}
                  </p>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {materiaisDetalhes
                      .filter((m) => m.categoria === cat)
                      .map((m) => (
                        <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 10, background: m.ativo ? "var(--prestador-bg)" : "transparent", border: m.ativo ? "1px solid var(--prestador-border)" : "1px solid transparent", padding: 8, borderRadius: 8 }}>
                          <div
                            onClick={() => setMateriaisDetalhes((p) => p.map((x) => (x.id === m.id ? { ...x, ativo: !x.ativo } : x)))}
                            style={{ width: 22, height: 22, borderRadius: 6, border: `2px solid ${m.ativo ? "#00FF66" : "var(--prestador-border)"}`, background: m.ativo ? "#00FF66" : "transparent", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}
                          >
                            {m.ativo && <Check size={14} color="#09090B" />}
                          </div>
                          <span style={{ fontSize: 18, opacity: m.ativo ? 1 : 0.4 }}>{m.emoji}</span>
                          <div style={{ flex: 1, opacity: m.ativo ? 1 : 0.4 }}>
                            <p style={{ fontFamily: "DM Sans", fontSize: 12, fontWeight: 500, color: "#FFFFFF", margin: 0, textDecoration: m.ativo ? "none" : "line-through" }}>{m.nome}</p>
                            {m.precoMedioMercado > 0 && (
                              <p style={{ fontFamily: "DM Sans", fontSize: 10, color: "#A1A1AA", margin: 0 }}>Média: R$ {Number(m.precoMedioMercado).toFixed(2)}</p>
                            )}
                          </div>
                          {m.ativo && (
                            <div style={{ display: "flex", alignItems: "center", gap: 4, background: "var(--prestador-card)", border: "1px solid var(--prestador-border)", borderRadius: 8, padding: "4px 8px" }}>
                              <span style={{ fontFamily: "DM Sans", fontSize: 12, color: "#A1A1AA" }}>R$</span>
                              <input
                                type="number"
                                step="0.01"
                                value={m.precoEditado}
                                onChange={(e) => setMateriaisDetalhes((p) => p.map((x) => (x.id === m.id ? { ...x, precoEditado: +e.target.value } : x)))}
                                style={{ width: 48, border: "none", outline: "none", background: "transparent", fontFamily: "DM Sans", fontSize: 13, fontWeight: 600, color: "#FFFFFF", textAlign: "right" }}
                              />
                            </div>
                          )}
                        </div>
                      ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {activeTab === "Agenda" && (
        <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 16 }}>
          <h2 style={{ fontFamily: "Syne", fontSize: 18, fontWeight: 700, color: "#FFFFFF", margin: 0 }}>Sua Agenda</h2>
          <p style={{ fontFamily: "DM Sans", fontSize: 13, color: "#A1A1AA", marginTop: -8 }}>Quais dias da semana você atende?</p>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
            {DIAS.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => {
                  setDisponibilidade((p) => ({ ...p, [d]: !p[d] }));
                  if (!disponibilidade[d]) setDiaEditando(d);
                }}
                style={{
                  padding: "10px 0",
                  borderRadius: 12,
                  border: `2px solid ${disponibilidade[d] ? "#00FF66" : "var(--prestador-border)"}`,
                  background: disponibilidade[d] ? "rgba(0,255,102,0.15)" : "var(--prestador-card)",
                  color: disponibilidade[d] ? "#00FF66" : "#A1A1AA",
                  fontFamily: "DM Sans",
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {DIA_LBL[d]}
              </button>
            ))}
          </div>

          {Object.keys(disponibilidade).some((d) => disponibilidade[d]) && (
            <div style={{ background: "var(--prestador-card)", borderRadius: 16, border: "1px solid var(--prestador-border)", padding: 16, marginTop: 8 }}>
              <p style={{ fontFamily: "DM Sans", fontSize: 15, fontWeight: 600, color: "#FFFFFF", marginBottom: 12 }}>
                Ajuste os horários por dia:
              </p>

              <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 10, scrollbarWidth: "none" }}>
                {DIAS.filter((d) => disponibilidade[d]).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDiaEditando(d)}
                    style={{
                      minWidth: 56,
                      padding: "8px 12px",
                      borderRadius: 999,
                      border: `2px solid ${diaEditando === d ? "#00FF66" : "var(--prestador-border)"}`,
                      background: diaEditando === d ? "#00FF66" : "transparent",
                      color: diaEditando === d ? "#09090B" : "#A1A1AA",
                      fontFamily: "DM Sans",
                      fontSize: 13,
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    {DIA_LBL[d]}
                  </button>
                ))}
              </div>

              {diaEditando && disponibilidade[diaEditando] && (
                <div style={{ marginTop: 12 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
                    {HORARIOS_PADRAO.map((h) => {
                      const ativo = (horariosPorDia[diaEditando] || []).includes(h);
                      return (
                        <button
                          key={h}
                          type="button"
                          onClick={() => {
                            setHorariosPorDia((p) => {
                              const prev = p[diaEditando] || [];
                              return { ...p, [diaEditando]: ativo ? prev.filter((x) => x !== h) : [...prev, h].sort() };
                            });
                          }}
                          style={{
                            padding: "8px 0",
                            borderRadius: 8,
                            border: `1px solid ${ativo ? "#00FF66" : "var(--prestador-border)"}`,
                            background: ativo ? "rgba(0,255,102,0.15)" : "var(--prestador-bg)",
                            color: ativo ? "#00FF66" : "#A1A1AA",
                            fontFamily: "DM Sans",
                            fontSize: 13,
                            fontWeight: 500,
                            cursor: "pointer",
                          }}
                        >
                          {h}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      const horasAtuais = horariosPorDia[diaEditando] || [];
                      setHorariosPorDia((p) => {
                        const novo = { ...p };
                        DIAS.forEach((d) => {
                          if (disponibilidade[d]) novo[d] = [...horasAtuais];
                        });
                        return novo;
                      });
                      toast.success("Horários copiados para todos os dias marcados!");
                    }}
                    style={{
                      marginTop: 16,
                      width: "100%",
                      padding: "12px",
                      borderRadius: 10,
                      background: "rgba(255,255,255,0.08)",
                      color: "white",
                      border: "1px solid var(--prestador-border)",
                      fontFamily: "DM Sans",
                      fontSize: 13,
                      fontWeight: 600,
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 8,
                    }}
                  >
                    <Check size={16} /> Copiar para todos os dias marcados
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div style={{ position: "fixed", bottom: 64, left: 0, right: 0, padding: "16px 24px", background: "var(--prestador-card)", borderTop: "1px solid var(--prestador-border)", zIndex: 10, display: "flex", gap: 12 }}>
        {activeTab !== "Agenda" && (
          <button
            type="button"
            onClick={() => {
              const idx = TABS.indexOf(activeTab);
              if (idx < TABS.length - 1) setActiveTab(TABS[idx + 1]);
            }}
            style={{ flex: 1, padding: "14px", borderRadius: 12, border: "2px solid #00FF66", background: "transparent", color: "#00FF66", fontFamily: "DM Sans", fontSize: 14, fontWeight: 600, cursor: "pointer" }}
          >
            Continuar
          </button>
        )}
        <PrimaryButtonLight onClick={finalize} loading={submitting} style={{ flex: activeTab === "Agenda" ? 1 : 1.5 }}>
          {existingKycStatus === "approved" ? "Salvar alterações" : "Enviar Cadastro KYC"}
        </PrimaryButtonLight>
      </div>

      {showBairrosModal && (
        <div style={{ position: "fixed", inset: 0, zIndex: 100, display: "flex", flexDirection: "column" }}>
          <div onClick={() => setShowBairrosModal(false)} style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.6)" }} />
          <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, background: "var(--prestador-card)", borderTop: "2px solid var(--prestador-border)", borderRadius: "20px 20px 0 0", display: "flex", flexDirection: "column", maxHeight: "80vh" }}>
            <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--prestador-border)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ fontFamily: "Syne", fontSize: 18, fontWeight: 700, color: "#FFFFFF", margin: 0 }}>Selecione os Bairros</h3>
              <button type="button" onClick={() => setShowBairrosModal(false)} style={{ background: "none", border: "none", fontFamily: "DM Sans", fontSize: 14, fontWeight: 600, color: "#00FF66", cursor: "pointer" }}>
                Pronto
              </button>
            </div>
            <div style={{ padding: "20px 24px", overflowY: "auto", display: "flex", flexDirection: "column", gap: 12 }}>
              {BAIRROS_UBATUBA.map((b) => {
                const sel = bairros.includes(b);
                return (
                  <label key={b} style={{ display: "flex", alignItems: "center", gap: 12, cursor: "pointer" }}>
                    <div style={{ width: 22, height: 22, borderRadius: 6, border: `2px solid ${sel ? "#00FF66" : "var(--prestador-border)"}`, background: sel ? "#00FF66" : "transparent", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      {sel && <Check size={14} color="#09090B" />}
                    </div>
                    <span style={{ fontFamily: "DM Sans", fontSize: 15, color: "#FFFFFF" }}>{b}</span>
                    <input type="checkbox" checked={sel} onChange={() => setBairros((p) => (sel ? p.filter((x) => x !== b) : [...p, b]))} style={{ display: "none" }} />
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default DiaristaOnboardingPage;
