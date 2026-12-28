import React, { useEffect, useState } from "react";
import {
  Anchor,
  Camera,
  CheckCircle2,
  FileCheck2,
  Loader2,
  ShieldCheck,
  UploadCloud,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";

export type ProviderDocCategory =
  | "geral"
  | "barcos"
  | "mototaxi"
  | "carros"
  | "ambulantes"
  | "diaristas"
  | "pizzas"
  | "adegas"
  | "entregadores"
  | string;

export type NauticalLicenseType = "Arrais Amador" | "CFAQ-MAC";

export interface ProviderKycDocumentsCardProps {
  userId?: string | null;
  category?: ProviderDocCategory;
  boatId?: string | null;
  className?: string;
}

/**
 * Comprime imagens via <canvas> antes do upload para economizar banda móvel.
 * PDFs e arquivos já leves são preservados sem alteração.
 */
async function compressImageIfNeeded(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/") || file.size <= 180 * 1024) {
    return file;
  }
  if (typeof document === "undefined" || typeof createImageBitmap === "undefined") {
    return file;
  }
  try {
    const bitmap = await createImageBitmap(file);
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, width, height);
    const compressed = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((blob) => resolve(blob), "image/jpeg", 0.82),
    );
    return compressed && compressed.size < file.size ? compressed : file;
  } catch {
    return file;
  }
}

export const ProviderKycDocumentsCard: React.FC<ProviderKycDocumentsCardProps> = ({
  userId,
  category = "geral",
  boatId = null,
  className = "",
}) => {
  const isNautical = String(category || "").toLowerCase().includes("barco");
  const [nauticalType, setNauticalType] = useState<NauticalLicenseType>("Arrais Amador");
  const [licenseUrl, setLicenseUrl] = useState<string>("");
  const [selfieUrl, setSelfieUrl] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [uploadingSlot, setUploadingSlot] = useState<"license" | "selfie" | null>(null);
  const [saving, setSaving] = useState<boolean>(false);
  const [savedOk, setSavedOk] = useState<boolean>(false);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    const loadExistingDocs = async () => {
      setLoading(true);
      try {
        const [{ data: vault }, boatRes] = await Promise.all([
          supabase
            .from("kyc_profiles")
            .select("cnh_frente_url, rg_cnh_frente_url, selfie_url, document_type")
            .eq("user_id", userId)
            .maybeSingle(),
          isNautical
            ? supabase
                .from("barco_embarcacoes")
                .select("id, categoria_habilitacao, documento_habilitacao_url")
                .eq("prestador_id", userId)
                .limit(1)
                .maybeSingle()
            : Promise.resolve({ data: null, error: null }),
        ]);

        if (!active) return;

        const boatData = (boatRes as any)?.data;
        if (isNautical && boatData?.categoria_habilitacao) {
          const catNorm = String(boatData.categoria_habilitacao).toUpperCase();
          setNauticalType(catNorm.includes("CFAQ") ? "CFAQ-MAC" : "Arrais Amador");
        } else if (vault?.document_type) {
          const docNorm = String(vault.document_type).toUpperCase();
          if (docNorm.includes("CFAQ")) setNauticalType("CFAQ-MAC");
          else if (docNorm.includes("ARRAIS")) setNauticalType("Arrais Amador");
        }

        const resolvedLicense = isNautical
          ? boatData?.documento_habilitacao_url || vault?.cnh_frente_url || vault?.rg_cnh_frente_url || ""
          : vault?.cnh_frente_url || vault?.rg_cnh_frente_url || "";
        setLicenseUrl(resolvedLicense);
        setSelfieUrl(vault?.selfie_url || "");
      } catch {
        // Leitura opcional não-bloqueante
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadExistingDocs();
    return () => {
      active = false;
    };
  }, [userId, isNautical]);

  const persistDocs = async (nextLicenseUrl: string, nextSelfieUrl: string, nextType: NauticalLicenseType) => {
    if (!userId) return;
    setSaving(true);
    try {
      const docTypeLabel = isNautical ? nextType : "CNH";
      const nowIso = new Date().toISOString();

      // 1. Grava no cofre canônico kyc_profiles (lido pelo Admin /admin/kyc-pendentes)
      await supabase.from("kyc_profiles").upsert(
        {
          user_id: userId,
          document_type: docTypeLabel,
          cnh_frente_url: nextLicenseUrl || null,
          rg_cnh_frente_url: nextLicenseUrl || null,
          selfie_url: nextSelfieUrl || null,
          updated_at: nowIso,
        },
        { onConflict: "user_id" },
      );

      // 2. Sincroniza tabela específica da categoria (best-effort, não-bloqueante)
      if (isNautical) {
        const boatQuery = supabase
          .from("barco_embarcacoes")
          .update({
            categoria_habilitacao: nextType,
            documento_habilitacao_url: nextLicenseUrl || null,
            updated_at: nowIso,
          });
        if (boatId) {
          await boatQuery.eq("id", boatId);
        } else {
          await boatQuery.eq("prestador_id", userId);
        }
      } else {
        const syncTargets: Array<Promise<any>> = [
          Promise.resolve(
            supabase
              .from("prestador_mototaxi")
              .update({
                cnh_frente_url: nextLicenseUrl || null,
                selfie_url: nextSelfieUrl || null,
                selfie_cnh_url: nextSelfieUrl || null,
              })
              .eq("user_id", userId),
          ),
          Promise.resolve(
            supabase
              .from("prestador_carro")
              .update({
                cnh_frente_url: nextLicenseUrl || null,
                selfie_url: nextSelfieUrl || null,
                selfie_cnh_url: nextSelfieUrl || null,
              })
              .eq("user_id", userId),
          ),
          Promise.resolve(
            supabase
              .from("prestador_ambulante")
              .update({
                rg_cnh_frente_url: nextLicenseUrl || null,
                doc_frente_url: nextLicenseUrl || null,
                selfie_url: nextSelfieUrl || null,
                selfie_doc_url: nextSelfieUrl || null,
              })
              .eq("user_id", userId),
          ),
          Promise.resolve(
            supabase
              .from("diarista_perfis")
              .update({
                rg_cnh_frente_url: nextLicenseUrl || null,
                doc_frente_url: nextLicenseUrl || null,
                selfie_url: nextSelfieUrl || null,
                selfie_doc_url: nextSelfieUrl || null,
              })
              .eq("user_id", userId),
          ),
          Promise.resolve(
            supabase
              .from("prestador_pizza")
              .update({
                doc_frente_url: nextLicenseUrl || null,
                selfie_doc_url: nextSelfieUrl || null,
              })
              .eq("user_id", userId),
          ),
          Promise.resolve(
            supabase
              .from("prestador_adega")
              .update({
                doc_frente_url: nextLicenseUrl || null,
                selfie_doc_url: nextSelfieUrl || null,
              })
              .eq("user_id", userId),
          ),
          Promise.resolve(
            supabase
              .from("prestador_pet")
              .update({
                doc_tipo: "CNH",
                doc_frente_url: nextLicenseUrl || null,
                selfie_doc_url: nextSelfieUrl || null,
              })
              .eq("user_id", userId),
          ),
        ];
        await Promise.allSettled(syncTargets);
      }

      setSavedOk(true);
      toast.success("Documento salvo com segurança! ✓");
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível salvar agora. Você continua liberado para atender.");
    } finally {
      setSaving(false);
    }
  };

  const handleUpload = async (
    slot: "license" | "selfie",
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    if (!file || !userId) return;

    setUploadingSlot(slot);
    setSavedOk(false);
    try {
      const processedBlob = await compressImageIfNeeded(file);
      const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
      const ext = isPdf ? "pdf" : "jpg";
      const folder = isNautical ? "barcos" : "habilitacao";
      const filePath = `${folder}/${userId}/${slot}_${Date.now()}.${ext}`;

      const { error: uploadErr } = await supabase.storage
        .from("kyc-documents")
        .upload(filePath, processedBlob, {
          upsert: true,
          contentType: isPdf ? "application/pdf" : "image/jpeg",
        });

      if (uploadErr) throw uploadErr;

      const { data: pubData } = supabase.storage.from("kyc-documents").getPublicUrl(filePath);
      const storedUrl = pubData?.publicUrl || filePath;

      const nextLicense = slot === "license" ? storedUrl : licenseUrl;
      const nextSelfie = slot === "selfie" ? storedUrl : selfieUrl;
      if (slot === "license") setLicenseUrl(storedUrl);
      if (slot === "selfie") setSelfieUrl(storedUrl);

      await persistDocs(nextLicense, nextSelfie, nauticalType);
    } catch (err: any) {
      toast.error(err?.message || "Erro ao enviar documento. Tente novamente.");
    } finally {
      setUploadingSlot(null);
      event.target.value = "";
    }
  };

  const handleNauticalTypeChange = async (nextType: NauticalLicenseType) => {
    setNauticalType(nextType);
    if (licenseUrl || selfieUrl) {
      await persistDocs(licenseUrl, selfieUrl, nextType);
    }
  };

  return (
    <section
      data-testid="provider-kyc-documents-card"
      data-nautical={isNautical ? "true" : "false"}
      className={`rounded-2xl bg-[#121215] border border-zinc-800 p-4 sm:p-5 space-y-4 font-sans ${className}`}
    >
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-[#00E676]/15 border border-[#00E676]/30 flex items-center justify-center text-[#00E676] shrink-0">
          {isNautical ? <Anchor size={18} /> : <ShieldCheck size={18} />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-extrabold text-white m-0">
              {isNautical
                ? "Documentos Náuticos (Opcional)"
                : "Documentos de Verificação (Opcional)"}
            </h3>
            <span className="px-2 py-0.5 rounded-full bg-[#00E676]/15 border border-[#00E676]/30 text-[10px] font-bold text-[#00E676]">
              Não obrigatório
            </span>
          </div>
          <p
            data-testid="provider-kyc-optional-notice"
            className="text-xs text-zinc-400 leading-relaxed mt-1 mb-0"
          >
            O envio de documentos é opcional neste momento — você já pode atender clientes
            normalmente. Envie quando quiser para participar de futuras campanhas e selos de
            verificação da UBT.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-xs text-zinc-400 py-2">
          <Loader2 size={14} className="animate-spin text-[#00E676]" />
          <span>Carregando seus documentos...</span>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Seletor exclusivo para Barcos: Arrais Amador | CFAQ-MAC */}
          {isNautical && (
            <div className="space-y-1.5">
              <span className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                Tipo de Habilitação Náutica
              </span>
              <div className="grid grid-cols-2 gap-2">
                {(["Arrais Amador", "CFAQ-MAC"] as const).map((opt) => {
                  const selected = nauticalType === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      data-testid={
                        opt === "Arrais Amador"
                          ? "provider-kyc-nautical-type-arrais"
                          : "provider-kyc-nautical-type-cfaq"
                      }
                      onClick={() => void handleNauticalTypeChange(opt)}
                      className={`py-2.5 px-3 rounded-xl text-xs font-extrabold border cursor-pointer transition-colors ${
                        selected
                          ? "bg-[#00E676]/15 border-[#00E676] text-[#00E676]"
                          : "bg-[#09090B] border-zinc-800 text-zinc-300 hover:border-zinc-700"
                      }`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Item 1: CNH ou Habilitação Náutica (Arrais Amador / CFAQ-MAC) */}
          <label
            className={`flex items-center gap-3 p-3.5 rounded-xl border cursor-pointer transition-colors ${
              licenseUrl
                ? "bg-[#00E676]/10 border-[#00E676]/40"
                : "bg-[#09090B] border-zinc-800 hover:border-zinc-700"
            }`}
          >
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                licenseUrl ? "bg-[#00E676]/20 text-[#00E676]" : "bg-zinc-900 text-zinc-400"
              }`}
            >
              {uploadingSlot === "license" ? (
                <Loader2 size={18} className="animate-spin text-[#00E676]" />
              ) : licenseUrl ? (
                <CheckCircle2 size={18} />
              ) : (
                <UploadCloud size={18} />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-bold text-white m-0">
                {isNautical
                  ? `Habilitação Náutica (${nauticalType})`
                  : "CNH (Carteira Nacional de Habilitação)"}
              </p>
              <p
                className={`text-[11px] mt-0.5 mb-0 ${
                  licenseUrl ? "text-[#00E676]" : "text-zinc-400"
                }`}
              >
                {uploadingSlot === "license"
                  ? "Comprimindo e enviando..."
                  : licenseUrl
                    ? "Documento enviado ✓ (toque para atualizar)"
                    : "Foto nítida ou PDF (opcional)"}
              </p>
            </div>
            <input
              type="file"
              accept="image/*,.pdf"
              data-testid="provider-kyc-doc-habilitacao-input"
              aria-label={
                isNautical
                  ? "Enviar Habilitação Náutica (Arrais Amador ou CFAQ-MAC)"
                  : "Enviar CNH"
              }
              disabled={uploadingSlot !== null || saving}
              onChange={(e) => void handleUpload("license", e)}
              className="hidden"
            />
          </label>

          {/* Item 2: Foto segurando a habilitação (Selfie com documento) */}
          <label
            className={`flex items-center gap-3 p-3.5 rounded-xl border cursor-pointer transition-colors ${
              selfieUrl
                ? "bg-[#00E676]/10 border-[#00E676]/40"
                : "bg-[#09090B] border-zinc-800 hover:border-zinc-700"
            }`}
          >
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                selfieUrl ? "bg-[#00E676]/20 text-[#00E676]" : "bg-zinc-900 text-zinc-400"
              }`}
            >
              {uploadingSlot === "selfie" ? (
                <Loader2 size={18} className="animate-spin text-[#00E676]" />
              ) : selfieUrl ? (
                <CheckCircle2 size={18} />
              ) : (
                <Camera size={18} />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-bold text-white m-0">
                Foto segurando a habilitação
              </p>
              <p
                className={`text-[11px] mt-0.5 mb-0 ${
                  selfieUrl ? "text-[#00E676]" : "text-zinc-400"
                }`}
              >
                {uploadingSlot === "selfie"
                  ? "Comprimindo e enviando..."
                  : selfieUrl
                    ? "Selfie com habilitação enviada ✓ (toque para atualizar)"
                    : "Selfie segurando sua habilitação ao lado do rosto (opcional)"}
              </p>
            </div>
            <input
              type="file"
              accept="image/*"
              capture="user"
              data-testid="provider-kyc-doc-selfie-input"
              aria-label="Enviar foto segurando a habilitação"
              disabled={uploadingSlot !== null || saving}
              onChange={(e) => void handleUpload("selfie", e)}
              className="hidden"
            />
          </label>

          {savedOk && (
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#00E676] px-1">
              <FileCheck2 size={13} />
              <span>Salvo e disponível para conferência opcional pela equipe UBT.</span>
            </div>
          )}
        </div>
      )}
    </section>
  );
};

export default ProviderKycDocumentsCard;
