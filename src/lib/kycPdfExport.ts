import { jsPDF } from "jspdf";
import { maskCPF } from "@/utils/masks";
import {
  KYC_CATEGORY_LABELS,
  type KycCategoryKey,
} from "@/components/kyc/ProviderKycWizardModal";
import { getSegmentoLabel, getTipoAtuacaoLabel } from "@/lib/arteCultura";
import type {
  CanonicalDocTypeKey,
  CanonicalDocsByTypeMap,
} from "@/hooks/useCanonicalUserPrefill";

export interface KycDossierPersonalData {
  nome?: string | null;
  cpf?: string | null;
  email?: string | null;
  telefone?: string | null;
  data_nascimento?: string | null;
  genero?: string | null;
}

export interface KycDossierMercadoPago {
  connected?: boolean;
  status?: string | null;
  ambiente?: string | null;
  connected_at?: string | null;
  mercado_pago_user_id?: string | null;
}

export interface KycDossierPayload {
  user_id: string;
  categoria: KycCategoryKey;
  dados_pessoais: KycDossierPersonalData;
  mercado_pago: KycDossierMercadoPago;
  kyc_docs_by_type?: CanonicalDocsByTypeMap | null;
  categoria_dados: Record<string, any> | null;
}

export interface KycAttachmentDescriptor {
  key: string;
  label: string;
  url: string | null;
}

export function slugifyFilenamePart(raw: string): string {
  return String(raw || "prestador")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "prestador";
}

export function buildKycPdfFileName(categoria: KycCategoryKey, nome?: string | null): string {
  return `ubt-kyc-${categoria}-${slugifyFilenamePart(nome || "prestador")}.pdf`;
}

export function formatKycStatusLabel(status?: string | null): string {
  const s = String(status || "").toLowerCase();
  if (s === "approved" || s === "aprovado") return "Aprovado";
  if (s === "rejected" || s === "rejeitado") return "Rejeitado";
  if (s === "pending" || s === "pendente") return "Em análise";
  return "Não enviado";
}

export function formatGenderLabel(raw?: string | null): string {
  const g = String(raw || "").toLowerCase();
  if (g === "feminino") return "Feminino";
  if (g === "masculino") return "Masculino";
  if (g === "outro") return "Outro";
  if (g === "nao_informado") return "Prefiro não informar";
  return "Não informado";
}

export function getCategoryDossierAttachments(
  categoria: KycCategoryKey,
  cat: Record<string, any> | null,
  fallbackDocsByType?: CanonicalDocsByTypeMap | null,
): KycAttachmentDescriptor[] {
  if (!cat) return [];
  const cnhBucket = fallbackDocsByType?.cnh;
  const rawDocTipo = String(cat.doc_tipo || "").trim().toLowerCase();
  const resolvedDocTipo: CanonicalDocTypeKey = (
    ["rg", "cnh", "passaporte", "rne"].includes(rawDocTipo)
      ? rawDocTipo
      : fallbackDocsByType?.cnh
        ? "cnh"
        : "rg"
  ) as CanonicalDocTypeKey;
  const typedBucket = fallbackDocsByType?.[resolvedDocTipo];

  if (categoria === "mototaxi" || categoria === "carros") {
    return [
      { key: "cnh_frente_url", label: "CNH — Frente", url: cat.cnh_frente_url || cnhBucket?.frente_url || null },
      { key: "cnh_verso_url", label: "CNH — Verso", url: cat.cnh_verso_url || cnhBucket?.verso_url || null },
      { key: "selfie_cnh_url", label: "Foto segurando a CNH", url: cat.selfie_cnh_url || cnhBucket?.selfie_url || null },
      { key: "crlv_url", label: "CRLV do Veículo", url: cat.crlv_url || null },
      {
        key: "foto_veiculo_placa_url",
        label: categoria === "mototaxi" ? "Foto da Moto com Placa" : "Foto do Carro com Placa",
        url: cat.foto_veiculo_placa_url || null,
      },
    ];
  }
  if (categoria === "adegas" || categoria === "pizzas") {
    const hasAnyPjLocalDoc = Boolean(
      cat.cnpj ||
        cat.cnpj_doc_url ||
        cat.inscricao_estadual ||
        cat.inscricao_estadual_doc_url ||
        cat.alvara_funcionamento_url,
    );
    const baseDocs: KycAttachmentDescriptor[] = [
      { key: "doc_frente_url", label: "Documento Pessoal — Frente", url: cat.doc_frente_url || typedBucket?.frente_url || null },
      { key: "doc_verso_url", label: "Documento Pessoal — Verso", url: cat.doc_verso_url || typedBucket?.verso_url || null },
      { key: "selfie_doc_url", label: "Foto segurando Documento", url: cat.selfie_doc_url || typedBucket?.selfie_url || null },
    ];
    if (hasAnyPjLocalDoc) {
      baseDocs.push(
        { key: "cnpj_doc_url", label: "Comprovante / Cartão CNPJ", url: cat.cnpj_doc_url || null },
        {
          key: "inscricao_estadual_doc_url",
          label: "Comprovante Inscrição Estadual",
          url: cat.inscricao_estadual_doc_url || null,
        },
        {
          key: "alvara_funcionamento_url",
          label: "Alvará de Funcionamento",
          url: cat.alvara_funcionamento_url || null,
        },
      );
    }
    return baseDocs;
  }
  if (categoria === "arte_cultura") {
    const items: KycAttachmentDescriptor[] = [
      { key: "doc_frente_url", label: "Documento do Responsável — Frente", url: cat.doc_frente_url || typedBucket?.frente_url || null },
      { key: "doc_verso_url", label: "Documento do Responsável — Verso", url: cat.doc_verso_url || typedBucket?.verso_url || null },
      { key: "selfie_doc_url", label: "Selfie segurando Documento", url: cat.selfie_doc_url || typedBucket?.selfie_url || null },
    ];
    if (cat.cnpj_doc_url || cat.cnpj_responsavel) {
      items.push({
        key: "cnpj_doc_url",
        label: "Cartão CNPJ (opcional)",
        url: cat.cnpj_doc_url || null,
      });
    }
    return items;
  }
  // ambulantes, diaristas, beleza, esportes_bem_estar, casa_reparos
  const base: KycAttachmentDescriptor[] = [
    { key: "doc_frente_url", label: "Documento — Frente", url: cat.doc_frente_url || typedBucket?.frente_url || null },
    { key: "doc_verso_url", label: "Documento — Verso", url: cat.doc_verso_url || typedBucket?.verso_url || null },
    { key: "selfie_doc_url", label: "Foto segurando Documento", url: cat.selfie_doc_url || typedBucket?.selfie_url || null },
  ];
  if (categoria === "diaristas" && cat.comprovante_residencia_url) {
    base.push({
      key: "comprovante_residencia_url",
      label: "Comprovante de Residência",
      url: cat.comprovante_residencia_url,
    });
  }
  return base;
}

export function getCategoryDossierFields(
  categoria: KycCategoryKey,
  cat: Record<string, any> | null,
): Array<{ label: string; value: string }> {
  if (!cat) return [{ label: "Cadastro", value: "Nenhum registro KYC localizado nesta categoria." }];

  if (categoria === "mototaxi") {
    return [
      { label: "Placa", value: cat.placa || "—" },
      { label: "Marca / Modelo", value: cat.marca_modelo || "—" },
      { label: "Cor", value: cat.cor || "—" },
      { label: "Subtipo do Veículo", value: cat.subtipo_veiculo || "—" },
      { label: "Possui EAR na CNH", value: cat.ear_cnh ? "Sim" : "Não" },
    ];
  }
  if (categoria === "carros") {
    return [
      { label: "Placa", value: cat.placa || "—" },
      { label: "Marca / Modelo", value: cat.marca_modelo || "—" },
      { label: "Cor", value: cat.cor || "—" },
      { label: "Quantidade de Portas", value: cat.qtd_portas ? `${cat.qtd_portas} portas` : "—" },
      { label: "Subtipo do Veículo", value: cat.subtipo_veiculo || "—" },
      { label: "Possui Ar-condicionado", value: cat.ar_condicionado ? "Sim" : "Não" },
      { label: "Possui EAR na CNH", value: cat.ear_cnh ? "Sim" : "Não" },
    ];
  }
  if (categoria === "ambulantes") {
    const modalidades: string[] = [];
    if (cat.aceita_entrega) modalidades.push("Entrega");
    if (cat.aceita_retirada) modalidades.push("Retirada no balcão");
    const praiaFinal = cat.praia_outra || cat.praia_atuacao || "—";
    const estruturaFinal =
      cat.tipo_estrutura === "outro" && cat.tipo_estrutura_outro
        ? `Outro (${cat.tipo_estrutura_outro})`
        : cat.tipo_estrutura || "—";
    return [
      { label: "Documento Apresentado", value: String(cat.doc_tipo || "rg").toUpperCase() },
      { label: "Modalidade", value: modalidades.join(" · ") || "—" },
      {
        label: "Taxa de Entrega",
        value: cat.aceita_entrega
          ? `R$ ${Number(cat.taxa_entrega || 0).toFixed(2).replace(".", ",")}`
          : "Não aplicável",
      },
      { label: "Praia de Atuação", value: praiaFinal },
      { label: "Tipo de Estrutura", value: estruturaFinal },
    ];
  }
  if (categoria === "adegas" || categoria === "pizzas") {
    const endereco = [cat.rua, cat.numero, cat.bairro, cat.cidade, cat.estado, cat.cep]
      .filter(Boolean)
      .join(", ");
    const bairros = Array.isArray(cat.bairros_atendidos) && cat.bairros_atendidos.length > 0
      ? cat.bairros_atendidos.join(", ")
      : "—";
    const veiculos = cat.possui_veiculo_entrega
      ? Array.isArray(cat.veiculos_entrega) && cat.veiculos_entrega.length > 0
        ? `Sim (${cat.veiculos_entrega.join(", ")})`
        : "Sim"
      : "Não";
    const hasAnyPjLocalDoc = Boolean(
      cat.cnpj ||
        cat.cnpj_doc_url ||
        cat.inscricao_estadual ||
        cat.inscricao_estadual_doc_url ||
        cat.alvara_funcionamento_url,
    );
    const hasLogisticsData = Boolean(
      (Array.isArray(cat.bairros_atendidos) && cat.bairros_atendidos.length > 0) ||
        cat.possui_veiculo_entrega,
    );
    return [
      { label: "Documento Pessoal", value: String(cat.doc_tipo || "rg").toUpperCase() },
      { label: "Endereço do Local", value: endereco || "—" },
      ...(hasAnyPjLocalDoc
        ? [
            { label: "CNPJ", value: cat.cnpj || "—" },
            { label: "Inscrição Estadual", value: cat.inscricao_estadual || "—" },
          ]
        : [{ label: "Modalidade do Cadastro", value: "Pessoa Física (CPF)" }]),
      ...(hasAnyPjLocalDoc || hasLogisticsData
        ? [
            { label: "Bairros Atendidos", value: bairros },
            { label: "Veículo para Entregas", value: veiculos },
          ]
        : []),
    ];
  }
  if (categoria === "arte_cultura") {
    return [
      { label: "Troupe / Coletivo / Entidade", value: cat.nome_evento_ou_entidade || "—" },
      { label: "Tipo de Atuação", value: getTipoAtuacaoLabel(cat.tipo_atuacao) },
      { label: "Segmento Cultural", value: getSegmentoLabel(cat.segmento_cultural) },
      { label: "Descrição", value: cat.descricao || "—" },
      { label: "Rede Social / Portfólio", value: cat.link_rede_social || "—" },
      { label: "CNPJ (Opcional)", value: cat.cnpj_responsavel || "Não informado (sem CNPJ)" },
      { label: "Chave Pix Direta (Fora da UBT)", value: cat.chave_pix_doacao || "Não informada" },
      { label: "Titular da Chave Pix", value: cat.titular_pix_doacao || "—" },
      {
        label: "Declaração de Veracidade",
        value: cat.declaracao_veracidade_aceita ? "Aceita" : "Pendente",
      },
      { label: "Documento Apresentado", value: String(cat.doc_tipo || "rg").toUpperCase() },
    ];
  }
  // diaristas, beleza, esportes_bem_estar, casa_reparos
  return [
    { label: "Documento Apresentado", value: String(cat.doc_tipo || "rg").toUpperCase() },
    ...(cat.nome_fantasia ? [{ label: "Nome Profissional", value: String(cat.nome_fantasia) }] : []),
  ];
}

async function fetchImageDataUrl(url: string): Promise<{ dataUrl: string; format: "JPEG" | "PNG" } | null> {
  if (!url || /\.pdf(\?|$)/i.test(url)) return null;
  if (typeof fetch === "undefined" || typeof FileReader === "undefined") return null;
  try {
    const resp = await fetch(url, { mode: "cors" });
    if (!resp.ok) return null;
    const blob = await resp.blob();
    if (!blob.type.startsWith("image/")) return null;
    const format: "JPEG" | "PNG" = blob.type.includes("png") ? "PNG" : "JPEG";
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("read_failed"));
      reader.readAsDataURL(blob);
    });
    return dataUrl ? { dataUrl, format } : null;
  } catch {
    return null;
  }
}

export async function exportKycDossierToSinglePdf(
  dossier: KycDossierPayload,
  options?: { skipSave?: boolean },
): Promise<{ fileName: string; pageCount: number; doc: jsPDF }> {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 15;
  const contentWidth = pageWidth - margin * 2;
  const catLabel = KYC_CATEGORY_LABELS[dossier.categoria] || dossier.categoria;
  const kycStatusLabel = formatKycStatusLabel(dossier.categoria_dados?.kyc_status);
  const nowStr = new Date().toLocaleString("pt-BR");

  // Cabeçalho oficial UBT Serviços
  doc.setFillColor(9, 9, 11);
  doc.rect(0, 0, pageWidth, 30, "F");
  doc.setTextColor(0, 230, 118);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text("UBT SERVICOS — DOSSIE KYC DO PRESTADOR", margin, 13);

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(`Categoria: ${catLabel}  |  Status KYC: ${kycStatusLabel}`, margin, 20);
  doc.setFontSize(8.5);
  doc.setTextColor(180, 180, 190);
  doc.text(`Emitido em: ${nowStr}`, margin, 26);

  let y = 39;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 16) {
      doc.addPage();
      y = 18;
    }
  };

  const drawSectionHeader = (title: string) => {
    ensureSpace(14);
    doc.setFillColor(24, 24, 27);
    doc.roundedRect(margin, y, contentWidth, 8, 2, 2, "F");
    doc.setTextColor(0, 230, 118);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text(title, margin + 3, y + 5.5);
    y += 12;
  };

  const drawFieldRow = (label: string, value: string) => {
    const safeVal = String(value || "—");
    const wrapped = doc.splitTextToSize(safeVal, contentWidth - 52);
    const rowHeight = Math.max(6, wrapped.length * 4.5 + 2);
    ensureSpace(rowHeight + 2);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(60, 60, 70);
    doc.text(`${label}:`, margin + 1, y);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(15, 15, 20);
    doc.text(wrapped, margin + 50, y);
    y += rowHeight;
  };

  // Bloco 1: Dados Pessoais (& Mercado Pago para verticais comerciais)
  const isZeroFinancialIntermediation = dossier.categoria === "arte_cultura";
  drawSectionHeader(
    isZeroFinancialIntermediation
      ? "1. DADOS PESSOAIS (ZERO INTERMEDIACAO FINANCEIRA)"
      : "1. DADOS PESSOAIS & MERCADO PAGO",
  );
  const dp = dossier.dados_pessoais || {};
  drawFieldRow("Nome Completo", dp.nome || "—");
  drawFieldRow("CPF", dp.cpf ? maskCPF(String(dp.cpf)) : "—");
  drawFieldRow("E-mail", dp.email || "—");
  drawFieldRow("Data de Nascimento", dp.data_nascimento ? String(dp.data_nascimento).slice(0, 10) : "—");
  drawFieldRow("Sexo", formatGenderLabel(dp.genero));
  if (!isZeroFinancialIntermediation) {
    drawFieldRow(
      "Conta Mercado Pago",
      dossier.mercado_pago?.connected
        ? `Vinculada (${dossier.mercado_pago.ambiente === "production" ? "Producao" : "Homologacao"}${dossier.mercado_pago.mercado_pago_user_id ? ` · ID ${dossier.mercado_pago.mercado_pago_user_id}` : ""})`
        : "Nao vinculada",
    );
  } else {
    drawFieldRow("Modelo Financeiro", "100% gratuito e sem intermediacao pela UBT");
  }
  y += 3;

  // Bloco 2: Dados Específicos da Categoria
  drawSectionHeader(`2. DADOS ESPECIFICOS — ${catLabel.toUpperCase()}`);
  for (const field of getCategoryDossierFields(dossier.categoria, dossier.categoria_dados)) {
    drawFieldRow(field.label, field.value);
  }
  y += 3;

  // Bloco 3: Documentos e Fotos Anexados
  drawSectionHeader("3. DOCUMENTOS E FOTOS ANEXADOS");
  const attachments = getCategoryDossierAttachments(
    dossier.categoria,
    dossier.categoria_dados,
    dossier.kyc_docs_by_type,
  );
  if (attachments.length === 0) {
    drawFieldRow("Anexos", "Nenhum anexo registrado.");
  } else {
    for (const att of attachments) {
      if (!att.url) {
        drawFieldRow(att.label, "Nao enviado");
        continue;
      }

      const img = await fetchImageDataUrl(att.url);
      if (img) {
        ensureSpace(58);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9);
        doc.setTextColor(40, 40, 48);
        doc.text(att.label, margin + 1, y);
        y += 3;
        try {
          doc.addImage(img.dataUrl, img.format, margin + 1, y, 72, 46);
          y += 51;
        } catch {
          drawFieldRow(att.label, "Anexo registrado no cofre seguro (visualizacao em imagem indisponivel no PDF).");
        }
      } else {
        const isPdf = /\.pdf(\?|$)/i.test(att.url);
        drawFieldRow(
          att.label,
          isPdf
            ? "Arquivo PDF anexado no cofre seguro UBT."
            : "Imagem anexada no cofre seguro UBT (indisponivel para incorporacao offline).",
        );
      }
    }
  }

  const fileName = buildKycPdfFileName(dossier.categoria, dp.nome);
  if (!options?.skipSave) {
    doc.save(fileName);
  }

  return {
    fileName,
    pageCount: doc.getNumberOfPages(),
    doc,
  };
}
