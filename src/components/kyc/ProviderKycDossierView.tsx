import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Eye,
  FileDown,
  FileText,
  Image as ImageIcon,
  Loader2,
  Lock,
  Save,
  ShieldCheck,
  Upload,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { isValidCPF, maskCNPJ, maskCPF } from "@/utils/masks";
import {
  KYC_CATEGORY_LABELS,
  type DocTipoKey,
  type KycCategoryKey,
} from "@/components/kyc/ProviderKycWizardModal";
import {
  MercadoPagoConnectBox,
} from "@/components/financeiro/MercadoPagoConnectBox";
import {
  BAIRROS_UBATUBA,
  PRAIAS_UBATUBA,
  PRAIA_OUTRA_OPTION,
} from "@/lib/ubatubaLocations";
import {
  exportKycDossierToSinglePdf,
  formatGenderLabel,
  formatKycStatusLabel,
  getCategoryDossierAttachments,
  getCategoryDossierFields,
  type KycDossierPayload,
} from "@/lib/kycPdfExport";
import {
  ARTE_CULTURA_NO_INTERMEDIATION_NOTICE,
  ARTE_CULTURA_SEGMENTOS,
  ARTE_CULTURA_TIPOS_ATUACAO,
  type ArteCulturaSegmento,
  type ArteCulturaTipoAtuacao,
} from "@/lib/arteCultura";
import {
  syncCanonicalProfile,
  useCanonicalUserPrefill,
  type CanonicalDocsByTypeMap,
} from "@/hooks/useCanonicalUserPrefill";

export type ProviderKycDossierMode = "self_edit" | "admin_full_tab" | "category_readonly";

export interface ProviderKycDossierViewProps {
  userId: string;
  categoria: KycCategoryKey;
  mode: ProviderKycDossierMode;
  initialDossier?: KycDossierPayload | null;
  onSaved?: () => void;
}

export function ProviderKycDossierView({
  userId,
  categoria,
  mode,
  initialDossier = null,
  onSaved,
}: ProviderKycDossierViewProps) {
  const isSelfEdit = mode === "self_edit";
  const isReadOnlyCategory = mode === "category_readonly";
  const canExportPdf = mode === "self_edit" || mode === "admin_full_tab";
  const { prefill: canonicalPrefill } = useCanonicalUserPrefill(isSelfEdit);

  const [dossier, setDossier] = useState<KycDossierPayload | null>(initialDossier);
  const [loading, setLoading] = useState(!initialDossier);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [lightboxItem, setLightboxItem] = useState<{ label: string; url: string } | null>(null);

  // Estado editável exclusivo de mode="self_edit"
  const [nome, setNome] = useState("");
  const [cpf, setCpf] = useState("");
  const [dataNascimento, setDataNascimento] = useState("");
  const [genero, setGenero] = useState("");
  const [genderLockedByKyc, setGenderLockedByKyc] = useState(false);

  // Campos editáveis por categoria
  const [placa, setPlaca] = useState("");
  const [marcaModelo, setMarcaModelo] = useState("");
  const [cor, setCor] = useState("");
  const [subtipoVeiculo, setSubtipoVeiculo] = useState("");
  const [qtdPortas, setQtdPortas] = useState<number>(4);
  const [arCondicionado, setArCondicionado] = useState(false);
  const [earCnh, setEarCnh] = useState(false);

  const [docTipo, setDocTipo] = useState<DocTipoKey>("rg");
  const [aceitaEntrega, setAceitaEntrega] = useState(true);
  const [aceitaRetirada, setAceitaRetirada] = useState(true);
  const [taxaEntrega, setTaxaEntrega] = useState("0,00");
  const [praiaAtuacao, setPraiaAtuacao] = useState("Praia Grande");
  const [praiaOutra, setPraiaOutra] = useState("");
  const [tipoEstrutura, setTipoEstrutura] = useState("carrinho");
  const [tipoEstruturaOutro, setTipoEstruturaOutro] = useState("");

  const [cep, setCep] = useState("");
  const [rua, setRua] = useState("");
  const [numero, setNumero] = useState("");
  const [bairro, setBairro] = useState("");
  const [cidade, setCidade] = useState("Ubatuba");
  const [estado, setEstado] = useState("SP");
  const [cnpj, setCnpj] = useState("");
  const [inscricaoEstadual, setInscricaoEstadual] = useState("");
  const [bairrosAtendidos, setBairrosAtendidos] = useState<string[]>([]);
  const [possuiVeiculoEntrega, setPossuiVeiculoEntrega] = useState(false);
  const [veiculosEntrega, setVeiculosEntrega] = useState<string[]>([]);

  // Campos editáveis de Arte & Cultura (zero Mercado Pago)
  const [arteNomeEntidade, setArteNomeEntidade] = useState("");
  const [arteTipoAtuacao, setArteTipoAtuacao] = useState<ArteCulturaTipoAtuacao>("coletivo");
  const [arteSegmento, setArteSegmento] = useState<ArteCulturaSegmento>("musica");
  const [arteDescricao, setArteDescricao] = useState("");
  const [arteLinkRedeSocial, setArteLinkRedeSocial] = useState("");
  const [arteCnpj, setArteCnpj] = useState("");
  const [arteChavePix, setArteChavePix] = useState("");
  const [arteTitularPix, setArteTitularPix] = useState("");

  // URLs editáveis em self_edit
  const [docUrls, setDocUrls] = useState<Record<string, string>>({});
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const hydrateEditableForm = useCallback((d: KycDossierPayload) => {
    const dp = d.dados_pessoais || {};
    const cat = d.categoria_dados || {};
    setNome(dp.nome || "");
    setCpf(dp.cpf ? maskCPF(String(dp.cpf)) : "");
    setDataNascimento(dp.data_nascimento ? String(dp.data_nascimento).slice(0, 10) : "");
    setGenero(dp.genero || "");

    setPlaca(cat.placa || "");
    setMarcaModelo(cat.marca_modelo || "");
    setCor(cat.cor || "");
    setSubtipoVeiculo(cat.subtipo_veiculo || "");
    setQtdPortas(Number(cat.qtd_portas || 4));
    setArCondicionado(Boolean(cat.ar_condicionado));
    setEarCnh(Boolean(cat.ear_cnh));

    setDocTipo((cat.doc_tipo as DocTipoKey) || "rg");
    setAceitaEntrega(cat.aceita_entrega !== false);
    setAceitaRetirada(cat.aceita_retirada !== false);
    setTaxaEntrega(Number(cat.taxa_entrega || 0).toFixed(2).replace(".", ","));
    setPraiaAtuacao(cat.praia_atuacao || "Praia Grande");
    setPraiaOutra(cat.praia_outra || "");
    setTipoEstrutura(cat.tipo_estrutura || "carrinho");
    setTipoEstruturaOutro(cat.tipo_estrutura_outro || "");

    setCep(cat.cep || "");
    setRua(cat.rua || "");
    setNumero(cat.numero || "");
    setBairro(cat.bairro || "");
    setCidade(cat.cidade || "Ubatuba");
    setEstado(cat.estado || "SP");
    setCnpj(cat.cnpj || "");
    setInscricaoEstadual(cat.inscricao_estadual || "");
    setBairrosAtendidos(Array.isArray(cat.bairros_atendidos) ? cat.bairros_atendidos : []);
    setPossuiVeiculoEntrega(Boolean(cat.possui_veiculo_entrega));
    setVeiculosEntrega(Array.isArray(cat.veiculos_entrega) ? cat.veiculos_entrega : []);

    setArteNomeEntidade(cat.nome_evento_ou_entidade || "");
    setArteTipoAtuacao((cat.tipo_atuacao as ArteCulturaTipoAtuacao) || "coletivo");
    setArteSegmento((cat.segmento_cultural as ArteCulturaSegmento) || "musica");
    setArteDescricao(cat.descricao || "");
    setArteLinkRedeSocial(cat.link_rede_social || "");
    setArteCnpj(cat.cnpj_responsavel || "");
    setArteChavePix(cat.chave_pix_doacao || "");
    setArteTitularPix(cat.titular_pix_doacao || "");

    const nextUrls: Record<string, string> = {};
    for (const att of getCategoryDossierAttachments(d.categoria, cat, d.kyc_docs_by_type)) {
      if (att.url) nextUrls[att.key] = att.url;
    }
    setDocUrls(nextUrls);
  }, []);

  const loadDossier = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const { data, error } = await supabase.rpc("admin_get_provider_category_kyc_dossier", {
        p_user_id: userId,
        p_categoria: categoria,
      });

      if (error) {
        throw error;
      }

      const payload = data as KycDossierPayload;
      setDossier(payload);
      if (isSelfEdit) {
        hydrateEditableForm(payload);
        // Checa trava anti-fraude de gênero pós-KYC em Moto/Carro
        const [motoRes, carroRes] = await Promise.all([
          supabase.from("prestador_mototaxi").select("kyc_status").eq("user_id", userId).maybeSingle(),
          supabase.from("prestador_carro").select("kyc_status").eq("user_id", userId).maybeSingle(),
        ]);
        setGenderLockedByKyc(
          String((motoRes.data as any)?.kyc_status || "") === "approved" ||
            String((carroRes.data as any)?.kyc_status || "") === "approved",
        );
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Não foi possível carregar o dossiê KYC desta categoria.");
    } finally {
      setLoading(false);
    }
  }, [userId, categoria, isSelfEdit, hydrateEditableForm]);

  useEffect(() => {
    if (initialDossier) {
      setDossier(initialDossier);
      if (isSelfEdit) hydrateEditableForm(initialDossier);
      setLoading(false);
      return;
    }
    void loadDossier();
  }, [initialDossier, isSelfEdit, hydrateEditableForm, loadDossier]);

  const effectiveDocsByType = useMemo<CanonicalDocsByTypeMap | undefined>(() => {
    const merged: CanonicalDocsByTypeMap = {
      ...(isSelfEdit ? canonicalPrefill.documents.by_type : {}),
      ...(dossier?.kyc_docs_by_type || {}),
    };
    return Object.keys(merged).length > 0 ? merged : undefined;
  }, [dossier?.kyc_docs_by_type, isSelfEdit, canonicalPrefill.documents.by_type]);

  const attachments = useMemo(
    () =>
      dossier
        ? getCategoryDossierAttachments(
            dossier.categoria,
            isSelfEdit ? { ...(dossier.categoria_dados || {}), ...docUrls } : dossier.categoria_dados,
            effectiveDocsByType,
          )
        : [],
    [dossier, isSelfEdit, docUrls, effectiveDocsByType],
  );

  const handleUploadReplacement = async (fieldKey: string, file: File) => {
    if (!isSelfEdit) return;
    setUploadingKey(fieldKey);
    setErrorMsg(null);
    try {
      const ext = (file.name.split(".").pop() || "jpg").replace(/[^a-zA-Z0-9]/g, "");
      const storagePath = `${userId}/${categoria}/${fieldKey}_${Date.now()}.${ext}`;
      const { error } = await supabase.storage
        .from("kyc-documents")
        .upload(storagePath, file, { upsert: true });
      if (error) throw error;
      const { data: pubData } = supabase.storage.from("kyc-documents").getPublicUrl(storagePath);
      if (pubData?.publicUrl) {
        const nextUrl = pubData.publicUrl;
        setDocUrls((prev) => ({ ...prev, [fieldKey]: nextUrl }));
        // Propaga imediatamente para o objeto canônico Usuario (profiles.kyc_docs_by_type)
        if (fieldKey === "cnh_frente_url" || fieldKey === "cnh_verso_url" || fieldKey === "selfie_cnh_url") {
          void syncCanonicalProfile({
            doc_tipo: "cnh",
            ...(fieldKey === "cnh_frente_url" ? { cnh_frente_url: nextUrl } : {}),
            ...(fieldKey === "cnh_verso_url" ? { cnh_verso_url: nextUrl } : {}),
            ...(fieldKey === "selfie_cnh_url" ? { cnh_selfie_url: nextUrl } : {}),
          });
        } else if (fieldKey === "doc_frente_url" || fieldKey === "doc_verso_url" || fieldKey === "selfie_doc_url") {
          void syncCanonicalProfile({
            doc_tipo: docTipo,
            ...(fieldKey === "doc_frente_url" ? { doc_frente_url: nextUrl } : {}),
            ...(fieldKey === "doc_verso_url" ? { doc_verso_url: nextUrl } : {}),
            ...(fieldKey === "selfie_doc_url" ? { selfie_doc_url: nextUrl } : {}),
          });
        }
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao reenviar documento.");
    } finally {
      setUploadingKey(null);
    }
  };

  const handleSaveSelfEdit = async () => {
    if (!isSelfEdit) return;
    setErrorMsg(null);
    setSaveMsg(null);

    const cpfDigits = cpf.replace(/\D/g, "");
    if (nome.trim().length < 3) {
      setErrorMsg("Informe seu nome completo.");
      return;
    }
    if (!isValidCPF(cpfDigits)) {
      setErrorMsg("Informe um CPF válido com 11 dígitos.");
      return;
    }

    setSaving(true);
    try {
      const profileUpdate: Record<string, any> = {
        name: nome.trim(),
        cpf: cpfDigits,
        data_nascimento: dataNascimento || null,
        updated_at: new Date().toISOString(),
      };
      if (!genderLockedByKyc && genero) {
        profileUpdate.genero = genero;
      }

      const { error: profErr } = await supabase
        .from("profiles")
        .update(profileUpdate)
        .eq("id", userId);
      if (profErr) throw profErr;

      if (categoria === "mototaxi") {
        const { error } = await supabase
          .from("prestador_mototaxi")
          .update({
            cpf: cpfDigits,
            plate: placa.trim().toUpperCase(),
            placa: placa.trim().toUpperCase(),
            brand_model: marcaModelo.trim(),
            marca_modelo: marcaModelo.trim(),
            cor: cor.trim(),
            subtipo_veiculo: subtipoVeiculo.trim(),
            ear_cnh: earCnh,
            ...(docUrls.cnh_frente_url ? { cnh_frente_url: docUrls.cnh_frente_url } : {}),
            ...(docUrls.cnh_verso_url ? { cnh_verso_url: docUrls.cnh_verso_url } : {}),
            ...(docUrls.selfie_cnh_url
              ? { selfie_cnh_url: docUrls.selfie_cnh_url, selfie_url: docUrls.selfie_cnh_url }
              : {}),
            ...(docUrls.crlv_url ? { crlv_url: docUrls.crlv_url } : {}),
            ...(docUrls.foto_veiculo_placa_url
              ? {
                  foto_veiculo_placa_url: docUrls.foto_veiculo_placa_url,
                  moto_photo_url: docUrls.foto_veiculo_placa_url,
                }
              : {}),
            updated_at: new Date().toISOString(),
          })
          .eq("user_id", userId);
        if (error) throw error;
      } else if (categoria === "carros") {
        const { error } = await supabase
          .from("prestador_carro")
          .update({
            cpf: cpfDigits,
            plate: placa.trim().toUpperCase(),
            placa: placa.trim().toUpperCase(),
            brand_model: marcaModelo.trim(),
            marca_modelo: marcaModelo.trim(),
            cor: cor.trim(),
            portas: qtdPortas,
            qtd_portas: qtdPortas,
            vehicle_subtype: subtipoVeiculo.trim(),
            subtipo_veiculo: subtipoVeiculo.trim(),
            ar_condicionado: arCondicionado,
            possui_ear: earCnh,
            ear_cnh: earCnh,
            ...(docUrls.cnh_frente_url ? { cnh_frente_url: docUrls.cnh_frente_url } : {}),
            ...(docUrls.cnh_verso_url ? { cnh_verso_url: docUrls.cnh_verso_url } : {}),
            ...(docUrls.selfie_cnh_url
              ? { selfie_cnh_url: docUrls.selfie_cnh_url, selfie_url: docUrls.selfie_cnh_url }
              : {}),
            ...(docUrls.crlv_url ? { crlv_url: docUrls.crlv_url } : {}),
            ...(docUrls.foto_veiculo_placa_url
              ? {
                  foto_veiculo_placa_url: docUrls.foto_veiculo_placa_url,
                  carro_photo_url: docUrls.foto_veiculo_placa_url,
                }
              : {}),
            updated_at: new Date().toISOString(),
          })
          .eq("user_id", userId);
        if (error) throw error;
      } else if (categoria === "ambulantes") {
        const parsedFee = aceitaEntrega
          ? Math.max(0, Number(taxaEntrega.replace(",", ".").trim()) || 0)
          : 0;
        const modalidades: string[] = [];
        if (aceitaEntrega) modalidades.push("entrega");
        if (aceitaRetirada) modalidades.push("retirada");
        const { error } = await supabase.rpc("submit_ambulante_kyc", {
          p_nome_comercial: dossier?.categoria_dados?.nome_comercial || nome.trim(),
          p_cpf: cpfDigits,
          p_modalidades: modalidades,
          p_praia_referencia: praiaAtuacao === PRAIA_OUTRA_OPTION ? praiaOutra.trim() : praiaAtuacao,
          p_delivery_fee: parsedFee,
          p_rg_cnh_frente_url: docUrls.doc_frente_url || null,
          p_rg_cnh_verso_url: docUrls.doc_verso_url || null,
          p_selfie_url: docUrls.selfie_doc_url || null,
          p_tipo_estrutura: tipoEstrutura,
          p_doc_tipo: docTipo,
          p_aceita_entrega: aceitaEntrega,
          p_aceita_retirada: aceitaRetirada,
          p_praia_atuacao: praiaAtuacao,
          p_praia_outra: praiaAtuacao === PRAIA_OUTRA_OPTION ? praiaOutra.trim() : null,
          p_tipo_estrutura_outro: tipoEstrutura === "outro" ? tipoEstruturaOutro.trim() : null,
        });
        if (error) throw error;
      } else if (categoria === "adegas" || categoria === "pizzas") {
        const physicalTable = categoria === "pizzas" ? "prestador_pizza" : "prestador_adega";
        const { error } = await supabase
          .from(physicalTable)
          .update({
            doc_tipo: docTipo,
            cep: cep.trim(),
            rua: rua.trim(),
            numero: numero.trim(),
            bairro: bairro.trim(),
            cidade: cidade.trim(),
            estado: estado.trim().toUpperCase(),
            cnpj: cnpj.trim(),
            inscricao_estadual: inscricaoEstadual.trim(),
            bairros_atendidos: bairrosAtendidos,
            possui_veiculo_entrega: possuiVeiculoEntrega,
            veiculos_entrega: possuiVeiculoEntrega ? veiculosEntrega : [],
            ...docUrls,
            updated_at: new Date().toISOString(),
          })
          .eq("user_id", userId);
        if (error) throw error;
      } else if (categoria === "arte_cultura") {
        if (arteChavePix.trim().length > 0 && arteTitularPix.trim().length < 3) {
          setErrorMsg("Informe o nome do titular da chave Pix para transparência ao doador.");
          setSaving(false);
          return;
        }
        const cleanCnpj = arteCnpj.replace(/\D/g, "");
        const { error } = await supabase
          .from("arte_cultura_organizacoes")
          .update({
            nome_evento_ou_entidade: arteNomeEntidade.trim(),
            tipo_atuacao: arteTipoAtuacao,
            segmento_cultural: arteSegmento,
            descricao: arteDescricao.trim(),
            link_rede_social: arteLinkRedeSocial.trim() || null,
            cnpj_responsavel: cleanCnpj ? arteCnpj.trim() : null,
            chave_pix_doacao: arteChavePix.trim() || null,
            titular_pix_doacao: arteChavePix.trim() ? arteTitularPix.trim() : null,
            doc_tipo: docTipo,
            ...(docUrls.doc_frente_url ? { doc_frente_url: docUrls.doc_frente_url } : {}),
            ...(docUrls.doc_verso_url ? { doc_verso_url: docUrls.doc_verso_url } : {}),
            ...(docUrls.selfie_doc_url ? { selfie_doc_url: docUrls.selfie_doc_url } : {}),
            ...(docUrls.cnpj_doc_url ? { cnpj_doc_url: docUrls.cnpj_doc_url } : {}),
            updated_at: new Date().toISOString(),
          })
          .eq("user_id", userId);
        if (error) throw error;
      } else {
        const tblMap: Record<"diaristas" | "beleza" | "esportes_bem_estar" | "casa_reparos", string> = {
          diaristas: "diarista_perfis",
          beleza: "prestador_beleza",
          esportes_bem_estar: "prestador_esportes_bem_estar",
          casa_reparos: "prestador_casa_reparos",
        };
        const { error } = await supabase
          .from(tblMap[categoria])
          .update({
            doc_tipo: docTipo,
            ...(docUrls.doc_frente_url ? { doc_frente_url: docUrls.doc_frente_url } : {}),
            ...(docUrls.doc_verso_url ? { doc_verso_url: docUrls.doc_verso_url } : {}),
            ...(docUrls.selfie_doc_url ? { selfie_doc_url: docUrls.selfie_doc_url } : {}),
            updated_at: new Date().toISOString(),
          })
          .eq("user_id", userId);
        if (error) throw error;
      }

      const isDriverCat = categoria === "mototaxi" || categoria === "carros";
      await syncCanonicalProfile({
        nome_completo: nome.trim(),
        cpf: cpfDigits,
        data_nascimento: dataNascimento || null,
        sexo: !genderLockedByKyc && genero ? genero : null,
        doc_tipo: isDriverCat ? "cnh" : docTipo,
        ...(isDriverCat
          ? {
              cnh_frente_url: docUrls.cnh_frente_url || null,
              cnh_verso_url: docUrls.cnh_verso_url || null,
              cnh_selfie_url: docUrls.selfie_cnh_url || null,
            }
          : {
              doc_frente_url: docUrls.doc_frente_url || null,
              doc_verso_url: docUrls.doc_verso_url || null,
              selfie_doc_url: docUrls.selfie_doc_url || null,
            }),
      });

      setSaveMsg("Alterações salvas com sucesso ✓");
      onSaved?.();
      if (!initialDossier) {
        await loadDossier();
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao salvar alterações.");
    } finally {
      setSaving(false);
    }
  };

  const handleExportPdf = async () => {
    if (!canExportPdf || !dossier) return;
    setExportingPdf(true);
    setErrorMsg(null);
    try {
      await exportKycDossierToSinglePdf({
        ...dossier,
        kyc_docs_by_type: effectiveDocsByType,
      });
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao gerar o PDF do dossiê.");
    } finally {
      setExportingPdf(false);
    }
  };

  if (loading) {
    return (
      <div
        data-testid={`kyc-dossier-loading-${categoria}`}
        className="rounded-2xl bg-[#121215] border border-zinc-800 p-8 flex items-center justify-center gap-2 text-xs text-zinc-400"
      >
        <Loader2 size={16} className="animate-spin text-[#00E676]" />
        <span>Carregando dossiê KYC de {KYC_CATEGORY_LABELS[categoria]}...</span>
      </div>
    );
  }

  if (errorMsg && !dossier) {
    return (
      <div
        data-testid={`kyc-dossier-error-${categoria}`}
        className="rounded-2xl bg-rose-500/10 border border-rose-500/35 p-5 text-xs text-rose-200"
      >
        {errorMsg}
      </div>
    );
  }

  if (!dossier) return null;

  const kycStatus = dossier.categoria_dados?.kyc_status;
  const kycStatusLabel = formatKycStatusLabel(kycStatus);
  const categoryFields = getCategoryDossierFields(dossier.categoria, dossier.categoria_dados);

  return (
    <div
      data-testid={`kyc-dossier-view-${mode}-${categoria}`}
      data-mode={mode}
      data-category={categoria}
      className="space-y-5 font-sans text-white"
    >
      {/* Cabeçalho do Dossiê */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#00E676]/15 border border-[#00E676]/35 text-[10px] font-mono font-bold uppercase tracking-wider text-[#00E676]">
              <ShieldCheck size={12} />
              <span>{KYC_CATEGORY_LABELS[categoria]}</span>
            </span>
            <span
              data-testid="kyc-dossier-status-pill"
              className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                kycStatus === "approved"
                  ? "bg-[#00E676]/15 text-[#00E676] border border-[#00E676]/30"
                  : kycStatus === "rejected"
                    ? "bg-rose-500/15 text-rose-300 border border-rose-500/30"
                    : "bg-amber-500/15 text-amber-300 border border-amber-500/30"
              }`}
            >
              KYC: {kycStatusLabel}
            </span>
          </div>

          {isReadOnlyCategory && (
            <div
              data-testid="kyc-dossier-readonly-badge"
              className="inline-flex items-center gap-1.5 px-3 py-1 mt-1 rounded-xl bg-zinc-900 border border-zinc-700 text-[11px] font-semibold text-zinc-300"
            >
              <Lock size={12} className="text-amber-300" />
              <span>Modo Consulta · Apenas leitura (sem edição e sem exportação)</span>
            </div>
          )}
        </div>

        {/* Botão Exportar PDF — EXCLUSIVO para self_edit e admin_full_tab (NUNCA em category_readonly) */}
        {canExportPdf && (
          <button
            type="button"
            data-testid="kyc-dossier-export-pdf-btn"
            disabled={exportingPdf}
            onClick={() => void handleExportPdf()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold cursor-pointer transition-colors disabled:opacity-50 shrink-0"
          >
            {exportingPdf ? <Loader2 size={14} className="animate-spin" /> : <FileDown size={14} />}
            <span>{exportingPdf ? "Gerando PDF..." : "Exportar PDF"}</span>
          </button>
        )}
      </div>

      {errorMsg && (
        <div className="rounded-xl px-4 py-3 bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}
      {saveMsg && (
        <div
          data-testid="kyc-dossier-save-success"
          className="rounded-xl px-4 py-3 bg-[#00E676]/10 border border-[#00E676]/35 text-xs text-[#00E676] font-semibold"
        >
          {saveMsg}
        </div>
      )}

      {/* Bloco 1: Dados Pessoais (& Mercado Pago para verticais comerciais) */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4">
        <h3 className="font-sans text-sm font-bold text-white m-0 border-b border-zinc-800 pb-2.5">
          {categoria === "arte_cultura"
            ? "1. Dados Pessoais (Zero intermediação financeira)"
            : "1. Dados Pessoais & Mercado Pago"}
        </h3>

        {isSelfEdit ? (
          <div className="space-y-3">
            <label className="block space-y-1">
              <span className="text-xs font-bold text-zinc-300">Nome completo</span>
              <input
                data-testid="dossier-edit-nome"
                type="text"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-bold text-zinc-300">CPF</span>
                <input
                  data-testid="dossier-edit-cpf"
                  type="text"
                  value={cpf}
                  onChange={(e) => setCpf(maskCPF(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-bold text-zinc-300">Data de Nascimento</span>
                <input
                  data-testid="dossier-edit-birthdate"
                  type="date"
                  value={dataNascimento}
                  onChange={(e) => setDataNascimento(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                />
              </label>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-zinc-300">Sexo</span>
                {genderLockedByKyc && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#00E676]/15 border border-[#00E676]/35 text-[10px] font-bold text-[#00E676]">
                    <Lock size={10} />
                    Validado no KYC
                  </span>
                )}
              </div>
              <select
                data-testid="dossier-edit-genero"
                value={genero}
                disabled={genderLockedByKyc}
                onChange={(e) => setGenero(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none disabled:opacity-60"
              >
                <option value="">Selecione...</option>
                <option value="feminino">Feminino</option>
                <option value="masculino">Masculino</option>
                <option value="outro">Outro</option>
                <option value="nao_informado">Prefiro não informar</option>
              </select>
            </div>

            {categoria === "arte_cultura" ? (
              <div
                data-testid="dossier-arte-zero-mp-notice"
                className="rounded-xl bg-[#00E676]/10 border border-[#00E676]/30 p-3 text-xs text-zinc-200"
              >
                {ARTE_CULTURA_NO_INTERMEDIATION_NOTICE}
              </div>
            ) : (
              <div className="pt-2">
                <MercadoPagoConnectBox
                  userId={userId}
                  returnTo={`/app/config/servicos/${categoria}`}
                  allowDisconnect={false}
                />
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3">
              <span className="text-zinc-500 block">Nome completo</span>
              <strong className="text-white mt-0.5 block">{dossier.dados_pessoais?.nome || "—"}</strong>
            </div>
            <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3">
              <span className="text-zinc-500 block">CPF</span>
              <strong className="text-white font-mono mt-0.5 block">
                {dossier.dados_pessoais?.cpf ? maskCPF(String(dossier.dados_pessoais.cpf)) : "—"}
              </strong>
            </div>
            <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3">
              <span className="text-zinc-500 block">E-mail</span>
              <strong className="text-white mt-0.5 block truncate">
                {dossier.dados_pessoais?.email || "—"}
              </strong>
            </div>
            <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3">
              <span className="text-zinc-500 block">Data de Nascimento</span>
              <strong className="text-white mt-0.5 block">
                {dossier.dados_pessoais?.data_nascimento
                  ? String(dossier.dados_pessoais.data_nascimento).slice(0, 10)
                  : "—"}
              </strong>
            </div>
            <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3">
              <span className="text-zinc-500 block">Sexo</span>
              <strong className="text-white mt-0.5 block">
                {formatGenderLabel(dossier.dados_pessoais?.genero)}
              </strong>
            </div>
            {categoria !== "arte_cultura" ? (
              <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3">
                <span className="text-zinc-500 block">Mercado Pago</span>
                <strong
                  className={`mt-0.5 block ${
                    dossier.mercado_pago?.connected ? "text-[#00E676]" : "text-amber-300"
                  }`}
                >
                  {dossier.mercado_pago?.connected ? "Conta vinculada" : "Não vinculada"}
                </strong>
              </div>
            ) : (
              <div className="rounded-xl bg-[#09090B] border border-[#00E676]/30 p-3">
                <span className="text-zinc-500 block">Intermediação Financeira</span>
                <strong className="mt-0.5 block text-[#00E676]">
                  Isento · Nenhum valor passa pela UBT
                </strong>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bloco 2: Dados Específicos da Categoria */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4">
        <h3 className="font-sans text-sm font-bold text-white m-0 border-b border-zinc-800 pb-2.5">
          2. Dados Específicos — {KYC_CATEGORY_LABELS[categoria]}
        </h3>

        {isSelfEdit ? (
          <div className="space-y-3">
            {(categoria === "mototaxi" || categoria === "carros") && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-zinc-300">Placa</span>
                    <input
                      data-testid="dossier-edit-placa"
                      type="text"
                      value={placa}
                      onChange={(e) => setPlaca(e.target.value.toUpperCase())}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-sm font-mono uppercase text-white outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-zinc-300">Cor</span>
                    <input
                      type="text"
                      value={cor}
                      onChange={(e) => setCor(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-sm text-white outline-none"
                    />
                  </label>
                </div>
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Marca / Modelo</span>
                  <input
                    type="text"
                    value={marcaModelo}
                    onChange={(e) => setMarcaModelo(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-sm text-white outline-none"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Subtipo do Veículo</span>
                  <input
                    type="text"
                    value={subtipoVeiculo}
                    onChange={(e) => setSubtipoVeiculo(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-sm text-white outline-none"
                  />
                </label>
                {categoria === "carros" && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-xs font-bold text-zinc-300">Portas</span>
                      <select
                        value={qtdPortas}
                        onChange={(e) => setQtdPortas(Number(e.target.value))}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-sm text-white outline-none"
                      >
                        <option value={2}>2 portas</option>
                        <option value={4}>4 portas</option>
                        <option value={5}>5 portas</option>
                      </select>
                    </label>
                    <label className="flex items-center gap-2 rounded-xl bg-[#09090B] border border-zinc-800 px-3.5 py-2.5 self-end cursor-pointer">
                      <input
                        type="checkbox"
                        checked={arCondicionado}
                        onChange={(e) => setArCondicionado(e.target.checked)}
                        className="accent-[#00E676]"
                      />
                      <span className="text-xs font-bold text-white">Possui ar-condicionado</span>
                    </label>
                  </div>
                )}
                <label className="flex items-center gap-2 rounded-xl bg-[#09090B] border border-zinc-800 px-3.5 py-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={earCnh}
                    onChange={(e) => setEarCnh(e.target.checked)}
                    className="accent-[#00E676]"
                  />
                  <span className="text-xs font-bold text-white">Possui EAR na CNH</span>
                </label>
              </>
            )}

            {categoria === "ambulantes" && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="flex items-center gap-2 rounded-xl bg-[#09090B] border border-zinc-800 px-3.5 py-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={aceitaEntrega}
                      onChange={(e) => setAceitaEntrega(e.target.checked)}
                      className="accent-[#00E676]"
                    />
                    <span className="text-xs font-bold text-white">Entrega</span>
                  </label>
                  <label className="flex items-center gap-2 rounded-xl bg-[#09090B] border border-zinc-800 px-3.5 py-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={aceitaRetirada}
                      onChange={(e) => setAceitaRetirada(e.target.checked)}
                      className="accent-[#00E676]"
                    />
                    <span className="text-xs font-bold text-white">Retirada no balcão</span>
                  </label>
                </div>

                {aceitaEntrega && (
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-zinc-300">Taxa de Entrega (R$)</span>
                    <input
                      type="text"
                      value={taxaEntrega}
                      onChange={(e) => setTaxaEntrega(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-sm font-mono text-white outline-none"
                    />
                  </label>
                )}

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Praia de Atuação</span>
                  <select
                    value={praiaAtuacao}
                    onChange={(e) => setPraiaAtuacao(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-sm text-white outline-none"
                  >
                    {PRAIAS_UBATUBA.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </label>

                {praiaAtuacao === PRAIA_OUTRA_OPTION && (
                  <input
                    type="text"
                    value={praiaOutra}
                    onChange={(e) => setPraiaOutra(e.target.value)}
                    placeholder="Nome da praia..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-[#00E676]/40 text-sm text-white outline-none"
                  />
                )}

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Tipo de Estrutura</span>
                  <select
                    value={tipoEstrutura}
                    onChange={(e) => setTipoEstrutura(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-sm text-white outline-none"
                  >
                    <option value="carrinho">Carrinho</option>
                    <option value="quiosque">Quiosque</option>
                    <option value="isopor">Isopor</option>
                    <option value="barraca">Barraca</option>
                    <option value="bicicleta">Bicicleta</option>
                    <option value="outro">Outro</option>
                  </select>
                </label>
                {tipoEstrutura === "outro" && (
                  <input
                    type="text"
                    value={tipoEstruturaOutro}
                    onChange={(e) => setTipoEstruturaOutro(e.target.value)}
                    placeholder="Descreva a estrutura..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-[#00E676]/40 text-sm text-white outline-none"
                  />
                )}
              </>
            )}

            {(categoria === "adegas" || categoria === "pizzas") && (
              <>
                {Boolean(
                  dossier.categoria_dados?.cnpj ||
                    dossier.categoria_dados?.cnpj_doc_url ||
                    dossier.categoria_dados?.inscricao_estadual ||
                    dossier.categoria_dados?.inscricao_estadual_doc_url ||
                    dossier.categoria_dados?.alvara_funcionamento_url,
                ) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-xs font-bold text-zinc-300">CNPJ</span>
                      <input
                        type="text"
                        value={cnpj}
                        onChange={(e) => setCnpj(maskCNPJ(e.target.value))}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-sm font-mono text-white outline-none"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-bold text-zinc-300">Inscrição Estadual</span>
                      <input
                        type="text"
                        value={inscricaoEstadual}
                        onChange={(e) => setInscricaoEstadual(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-sm font-mono text-white outline-none"
                      />
                    </label>
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    value={rua}
                    onChange={(e) => setRua(e.target.value)}
                    placeholder="Rua"
                    className="sm:col-span-2 px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-sm text-white outline-none"
                  />
                  <input
                    type="text"
                    value={numero}
                    onChange={(e) => setNumero(e.target.value)}
                    placeholder="Número"
                    className="px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-sm text-white outline-none"
                  />
                </div>
                {(Boolean(
                  dossier.categoria_dados?.cnpj ||
                    dossier.categoria_dados?.cnpj_doc_url ||
                    dossier.categoria_dados?.inscricao_estadual ||
                    dossier.categoria_dados?.inscricao_estadual_doc_url ||
                    dossier.categoria_dados?.alvara_funcionamento_url,
                ) ||
                  bairrosAtendidos.length > 0) && (
                  <>
                    <div className="text-xs text-zinc-400">
                      Bairros atendidos ({bairrosAtendidos.length}):{" "}
                      <span className="text-white">{bairrosAtendidos.join(", ") || "Nenhum"}</span>
                    </div>
                    <div className="max-h-32 overflow-y-auto rounded-xl bg-[#09090B] border border-zinc-800 p-2 grid grid-cols-2 gap-1">
                      {BAIRROS_UBATUBA.map((b) => (
                        <label key={b} className="flex items-center gap-1.5 text-xs text-zinc-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={bairrosAtendidos.includes(b)}
                            onChange={() =>
                              setBairrosAtendidos((prev) =>
                                prev.includes(b) ? prev.filter((x) => x !== b) : [...prev, b],
                              )
                            }
                            className="accent-[#00E676]"
                          />
                          <span className="truncate">{b}</span>
                        </label>
                      ))}
                    </div>
                  </>
                )}
              </>
            )}

            {categoria === "arte_cultura" && (
              <>
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Nome da Troupe / Coletivo / Entidade</span>
                  <input
                    data-testid="dossier-edit-arte-nome"
                    type="text"
                    value={arteNomeEntidade}
                    onChange={(e) => setArteNomeEntidade(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-sm text-white outline-none"
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-zinc-300">Tipo de Atuação</span>
                    <select
                      value={arteTipoAtuacao}
                      onChange={(e) => setArteTipoAtuacao(e.target.value as ArteCulturaTipoAtuacao)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-sm text-white outline-none"
                    >
                      {ARTE_CULTURA_TIPOS_ATUACAO.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-zinc-300">Segmento Cultural</span>
                    <select
                      value={arteSegmento}
                      onChange={(e) => setArteSegmento(e.target.value as ArteCulturaSegmento)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-sm text-white outline-none"
                    >
                      {ARTE_CULTURA_SEGMENTOS.map((s) => (
                        <option key={s.value} value={s.value}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Descrição</span>
                  <textarea
                    rows={3}
                    value={arteDescricao}
                    onChange={(e) => setArteDescricao(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-sm text-white outline-none resize-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">Link de Rede Social / Portfólio</span>
                  <input
                    type="text"
                    value={arteLinkRedeSocial}
                    onChange={(e) => setArteLinkRedeSocial(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-sm text-white outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-zinc-300">CNPJ (Opcional)</span>
                  <input
                    type="text"
                    value={arteCnpj}
                    onChange={(e) => setArteCnpj(maskCNPJ(e.target.value))}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-sm font-mono text-white outline-none"
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-zinc-300">Chave Pix Direta (Fora da UBT)</span>
                    <input
                      type="text"
                      value={arteChavePix}
                      onChange={(e) => setArteChavePix(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-sm text-white outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-zinc-300">Titular da Chave Pix</span>
                    <input
                      type="text"
                      value={arteTitularPix}
                      onChange={(e) => setArteTitularPix(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-sm text-white outline-none"
                    />
                  </label>
                </div>
              </>
            )}

            {["diaristas", "beleza", "esportes_bem_estar", "casa_reparos"].includes(categoria) && (
              <label className="block space-y-1">
                <span className="text-xs font-bold text-zinc-300">Tipo de Documento</span>
                <select
                  value={docTipo}
                  onChange={(e) => setDocTipo(e.target.value as DocTipoKey)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 text-sm text-white outline-none"
                >
                  <option value="rg">RG</option>
                  <option value="cnh">CNH</option>
                  <option value="passaporte">Passaporte</option>
                  <option value="rne">RNE</option>
                </select>
              </label>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            {categoryFields.map((field) => (
              <div
                key={field.label}
                className="rounded-xl bg-[#09090B] border border-zinc-800 p-3"
              >
                <span className="text-zinc-500 block">{field.label}</span>
                <strong className="text-white mt-0.5 block break-words">{field.value}</strong>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Bloco 3: Documentos e Fotos Anexados */}
      <div className="rounded-2xl bg-[#121215] border border-zinc-800 p-5 space-y-4">
        <h3 className="font-sans text-sm font-bold text-white m-0 border-b border-zinc-800 pb-2.5">
          3. Documentos e Fotos Anexados
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {attachments.map((att) => {
            const isPdf = Boolean(att.url && /\.pdf(\?|$)/i.test(att.url));
            return (
              <div
                key={att.key}
                data-testid={`kyc-attachment-card-${att.key}`}
                className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-bold text-zinc-200">{att.label}</span>
                  {att.url ? (
                    <CheckCircle2 size={14} className="text-[#00E676] shrink-0" />
                  ) : (
                    <span className="text-[10px] text-zinc-500">Ausente</span>
                  )}
                </div>

                {att.url ? (
                  isPdf ? (
                    <div className="h-24 rounded-lg bg-zinc-900 border border-zinc-800 flex flex-col items-center justify-center gap-1 text-zinc-400">
                      <FileText size={22} className="text-[#00E676]" />
                      <span className="text-[11px]">Documento PDF</span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setLightboxItem({ label: att.label, url: att.url! })}
                      className="relative h-24 w-full rounded-lg overflow-hidden border border-zinc-800 bg-zinc-950 cursor-pointer p-0 group"
                    >
                      <img
                        src={att.url}
                        alt={att.label}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                      />
                      <span className="absolute bottom-1.5 right-1.5 px-2 py-0.5 rounded-md bg-black/75 text-[10px] font-bold text-white inline-flex items-center gap-1">
                        <Eye size={10} />
                        Ver
                      </span>
                    </button>
                  )
                ) : (
                  <div className="h-24 rounded-lg bg-zinc-950 border border-dashed border-zinc-800 flex flex-col items-center justify-center text-zinc-600 text-[11px]">
                    <ImageIcon size={18} />
                    <span className="mt-1">Não enviado</span>
                  </div>
                )}

                {isSelfEdit && (
                  <div>
                    <input
                      ref={(el) => {
                        fileInputRefs.current[att.key] = el;
                      }}
                      type="file"
                      accept="image/*,application/pdf"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleUploadReplacement(att.key, f);
                        e.target.value = "";
                      }}
                    />
                    <button
                      type="button"
                      disabled={uploadingKey === att.key}
                      onClick={() => fileInputRefs.current[att.key]?.click()}
                      className="w-full py-2 px-3 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-bold text-zinc-200 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Upload size={12} />
                      <span>{uploadingKey === att.key ? "Enviando..." : "Substituir arquivo"}</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Botão Salvar Alterações — EXCLUSIVO para mode="self_edit" */}
      {isSelfEdit && (
        <button
          type="button"
          data-testid="kyc-dossier-save-btn"
          disabled={saving}
          onClick={() => void handleSaveSelfEdit()}
          className="w-full py-3.5 px-5 rounded-2xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 transition-colors"
        >
          {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
          <span>{saving ? "Salvando alterações..." : "Salvar Alterações"}</span>
        </button>
      )}

      {/* Lightbox interno de visualização (sem link download em nenhum modo) */}
      {lightboxItem && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="kyc-dossier-lightbox"
          className="fixed inset-0 bg-black/90 backdrop-blur-sm flex items-center justify-center p-4"
          style={{ zIndex: 10050 }}
          onClick={() => setLightboxItem(null)}
        >
          <div
            className="w-full max-w-2xl rounded-2xl bg-[#121215] border border-zinc-800 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
              <span className="text-sm font-bold text-white">{lightboxItem.label}</span>
              <button
                type="button"
                aria-label="Fechar visualização"
                onClick={() => setLightboxItem(null)}
                className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-300 hover:text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-4 bg-[#09090B] flex items-center justify-center max-h-[75dvh] overflow-auto">
              <img
                src={lightboxItem.url}
                alt={lightboxItem.label}
                className="max-w-full max-h-[68dvh] rounded-xl object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default ProviderKycDossierView;
