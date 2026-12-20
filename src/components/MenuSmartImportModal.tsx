import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  ImagePlus,
  Link2,
  Loader2,
  PlusCircle,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useActivePlatformSplit } from "@/hooks/useActivePlatformSplit";
import {
  formatSplitPercentPtBr,
  grossToNetPrice,
  parseBrlNumberInput,
} from "@/lib/splitPriceCalculator";
import {
  buildImportedItemsFromRows,
  downloadMenuTemplateXlsx,
  parseMenuSpreadsheetBuffer,
  type MenuImportVertical,
  type MenuImportedItemKind,
  type ParsedSpreadsheetPreview,
  type RawImportedMenuItem,
  type SpreadsheetColumnMapping,
  type SpreadsheetFieldKey,
} from "@/lib/menuSpreadsheetParser";
import {
  matchImportedMenuItems,
  type DefaultCatalogCandidate,
  type MatchedImportedMenuItem,
} from "@/lib/menuImportMatcher";

export interface MenuSmartImportModalProps {
  open: boolean;
  vertical: MenuImportVertical;
  defaultCatalog: DefaultCatalogCandidate[];
  onClose: () => void;
  onApplyImport: (
    selectedItems: MatchedImportedMenuItem[],
  ) => Promise<{ matchedSaved: number; newSaved: number }>;
}

interface StagedPhoto {
  id: string;
  file: File;
  previewUrl: string;
  name: string;
}

type SourceTab = "photo" | "excel";
type ReviewFilter = "all" | "matched" | "new";

const MAX_PHOTOS = 5;

function formatBrlShort(val?: number | null): string {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return "—";
  return `R$ ${Number(val).toFixed(2).replace(".", ",")}`;
}

function priceToInputStr(val?: number | null): string {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return "";
  return Number(val).toFixed(2).replace(".", ",");
}

function inputStrToPrice(raw: string): number | null {
  const clean = String(raw || "").trim();
  if (!clean) return null;
  const parsed = parseBrlNumberInput(clean);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.round((parsed + Number.EPSILON) * 100) / 100;
}

/**
 * Comprime foto do cardápio no cliente via <canvas> (máx 1600px, JPEG 0.82).
 * Faz fallback seguro para FileReader em ambientes sem decodificação canvas (ex.: testes jsdom).
 */
async function compressImageFileToBase64(file: File): Promise<{ mimeType: string; data: string }> {
  const fallbackRead = (): Promise<{ mimeType: string; data: string }> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || "");
        const commaIdx = result.indexOf(",");
        const base64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
        resolve({
          mimeType: file.type && file.type.startsWith("image/") ? file.type : "image/jpeg",
          data: base64,
        });
      };
      reader.onerror = () => reject(new Error("Falha ao ler arquivo de imagem."));
      reader.readAsDataURL(file);
    });

  if (typeof document === "undefined" || typeof Image === "undefined") {
    return fallbackRead();
  }

  try {
    const probeCanvas = document.createElement("canvas");
    if (!probeCanvas || typeof probeCanvas.getContext !== "function" || !probeCanvas.getContext("2d")) {
      return fallbackRead();
    }

    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Erro ao ler foto."));
      reader.readAsDataURL(file);
    });

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      const timer = setTimeout(() => reject(new Error("Timeout imagem")), 1500);
      el.onload = () => {
        clearTimeout(timer);
        resolve(el);
      };
      el.onerror = () => {
        clearTimeout(timer);
        reject(new Error("Canvas decode fallback"));
      };
      el.src = dataUrl;
    });

    const maxDim = 1600;
    const origW = img.naturalWidth || img.width || 0;
    const origH = img.naturalHeight || img.height || 0;
    if (origW <= 0 || origH <= 0) return fallbackRead();

    let targetW = origW;
    let targetH = origH;
    if (origW > maxDim || origH > maxDim) {
      if (origW >= origH) {
        targetW = maxDim;
        targetH = Math.round((origH * maxDim) / origW);
      } else {
        targetH = maxDim;
        targetW = Math.round((origW * maxDim) / origH);
      }
    }

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return fallbackRead();
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const compressedUrl = canvas.toDataURL("image/jpeg", 0.82);
    const commaIdx = compressedUrl.indexOf(",");
    const base64 = commaIdx >= 0 ? compressedUrl.slice(commaIdx + 1) : "";
    if (!base64) return fallbackRead();
    return { mimeType: "image/jpeg", data: base64 };
  } catch {
    return fallbackRead();
  }
}

export function MenuSmartImportModal({
  open,
  vertical,
  defaultCatalog,
  onClose,
  onApplyImport,
}: MenuSmartImportModalProps) {
  const split = useActivePlatformSplit();

  const [step, setStep] = useState<1 | 2>(1);
  const [sourceTab, setSourceTab] = useState<SourceTab>("photo");

  // Passo 1A — Fotos
  const [photos, setPhotos] = useState<StagedPhoto[]>([]);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrProgressText, setOcrProgressText] = useState("");
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrKeyMissing, setOcrKeyMissing] = useState(false);

  // Passo 1B — Excel / CSV
  const [sheetPreview, setSheetPreview] = useState<ParsedSpreadsheetPreview | null>(null);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [showColumnMapper, setShowColumnMapper] = useState(false);

  // Passo 2 — Revisão Inteligente
  const [reviewItems, setReviewItems] = useState<MatchedImportedMenuItem[]>([]);
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>("all");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const excelInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setSourceTab("photo");
    setPhotos([]);
    setOcrLoading(false);
    setOcrProgressText("");
    setOcrError(null);
    setOcrKeyMissing(false);
    setSheetPreview(null);
    setSheetError(null);
    setShowColumnMapper(false);
    setReviewItems([]);
    setReviewFilter("all");
    setSaving(false);
    setSaveError(null);
  }, [open]);

  const verticalTitle =
    vertical === "pizzas" ? "Pizzas" : vertical === "adegas" ? "Adegas" : "Ambulantes";

  const stats = useMemo(() => {
    let matched = 0;
    let newly = 0;
    let selected = 0;
    for (const item of reviewItems) {
      if (item.status === "MATCH_PADRAO") matched++;
      else newly++;
      if (item.selected) selected++;
    }
    return { matched, newly, selected, total: reviewItems.length };
  }, [reviewItems]);

  const filteredReviewItems = useMemo(() => {
    if (reviewFilter === "matched") {
      return reviewItems.filter((i) => i.status === "MATCH_PADRAO");
    }
    if (reviewFilter === "new") {
      return reviewItems.filter((i) => i.status === "NOVO_ITEM");
    }
    return reviewItems;
  }, [reviewItems, reviewFilter]);

  if (!open) return null;

  const handleAddPhotos = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setOcrError(null);
    setOcrKeyMissing(false);
    const incoming = Array.from(fileList).filter(
      (f) => f.type.startsWith("image/") || /\.(jpe?g|png|webp)$/i.test(f.name),
    );
    if (incoming.length === 0) {
      setOcrError("Selecione imagens válidas (JPG, PNG ou WebP).");
      return;
    }
    setPhotos((prev) => {
      const remaining = Math.max(0, MAX_PHOTOS - prev.length);
      const toAdd = incoming.slice(0, remaining).map((file, idx) => ({
        id: `photo-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        file,
        previewUrl:
          typeof URL !== "undefined" && typeof URL.createObjectURL === "function"
            ? URL.createObjectURL(file)
            : "",
        name: file.name || `Foto ${prev.length + idx + 1}`,
      }));
      return [...prev, ...toAdd];
    });
  };

  const handleRemovePhoto = (photoId: string) => {
    setPhotos((prev) => prev.filter((p) => p.id !== photoId));
  };

  const enterReviewWithRawItems = (rawItems: RawImportedMenuItem[]) => {
    const matched = matchImportedMenuItems(rawItems, defaultCatalog, vertical);
    setReviewItems(matched);
    setReviewFilter("all");
    setSaveError(null);
    setStep(2);
  };

  const handleReadPhotosWithAi = async () => {
    if (photos.length === 0) {
      setOcrError("Adicione pelo menos 1 foto do cardápio.");
      return;
    }
    setOcrLoading(true);
    setOcrError(null);
    setOcrKeyMissing(false);
    setOcrProgressText("Preparando e otimizando fotos...");
    try {
      const encoded: Array<{ mimeType: string; data: string }> = [];
      for (let i = 0; i < photos.length; i++) {
        setOcrProgressText(`Otimizando foto ${i + 1} de ${photos.length}...`);
        const compressed = await compressImageFileToBase64(photos[i].file);
        encoded.push(compressed);
      }

      setOcrProgressText("Lendo cardápio com Visão IA...");
      const { data, error } = await supabase.functions.invoke("menu-ocr-import", {
        body: {
          vertical,
          images: encoded,
        },
      });

      if (error) {
        let parsedBody: any = null;
        try {
          if (typeof (error as any)?.context?.json === "function") {
            parsedBody = await (error as any).context.json();
          }
        } catch {
          // fallback
        }
        const errCode = parsedBody?.error_code || (data as any)?.error_code;
        if (errCode === "AI_VISION_KEY_MISSING") {
          setOcrKeyMissing(true);
          setOcrError(
            parsedBody?.error ||
              "Leitura por foto ainda não ativada neste ambiente. Use a aba Planilha Excel / CSV.",
          );
          return;
        }
        throw new Error(parsedBody?.error || error.message || "Falha ao ler foto do cardápio.");
      }

      if ((data as any)?.error_code === "AI_VISION_KEY_MISSING") {
        setOcrKeyMissing(true);
        setOcrError(
          (data as any)?.error ||
            "Leitura por foto ainda não ativada neste ambiente. Use a aba Planilha Excel / CSV.",
        );
        return;
      }

      const items = Array.isArray((data as any)?.items)
        ? ((data as any).items as RawImportedMenuItem[])
        : [];
      if (items.length === 0) {
        setOcrError(
          "Nenhum item legível foi encontrado nas fotos. Tente uma foto mais iluminada ou use a aba Planilha Excel / CSV.",
        );
        return;
      }

      enterReviewWithRawItems(items);
    } catch (err: any) {
      setOcrError(
        err?.message ||
          "Erro ao processar a foto do cardápio. Tente novamente ou use Planilha Excel / CSV.",
      );
    } finally {
      setOcrLoading(false);
      setOcrProgressText("");
    }
  };

  const handleSpreadsheetFileSelected = async (file: File | null) => {
    if (!file) return;
    setSheetError(null);
    try {
      const buffer = await file.arrayBuffer();
      const parsed = parseMenuSpreadsheetBuffer(buffer, file.name, vertical);
      if (parsed.headers.length === 0 || parsed.rows.length === 0) {
        setSheetError("A planilha parece vazia. Verifique se há cabeçalhos e linhas de produtos.");
        setSheetPreview(null);
        return;
      }
      setSheetPreview(parsed);
    } catch (err: any) {
      setSheetError(err?.message || "Não foi possível ler o arquivo. Envie .xlsx, .xls ou .csv.");
      setSheetPreview(null);
    }
  };

  const handleUpdateColumnMapping = (field: SpreadsheetFieldKey, headerCol: string) => {
    if (!sheetPreview) return;
    const nextMapping: SpreadsheetColumnMapping = {
      ...sheetPreview.mapping,
      [field]: headerCol || null,
    };
    const nextItems = buildImportedItemsFromRows(sheetPreview.rows, nextMapping, vertical);
    setSheetPreview({
      ...sheetPreview,
      mapping: nextMapping,
      items: nextItems,
    });
  };

  const updateReviewItem = (
    uid: string,
    patch: Partial<MatchedImportedMenuItem>,
  ) => {
    setReviewItems((prev) =>
      prev.map((item) => (item.uid === uid ? { ...item, ...patch } : item)),
    );
  };

  const handleLinkCatalogChange = (uid: string, catalogId: string) => {
    if (!catalogId) {
      updateReviewItem(uid, {
        status: "NOVO_ITEM",
        matchedCatalogId: null,
        matchedCatalogName: null,
        matchScore: 0,
      });
      return;
    }
    const found = defaultCatalog.find((c) => c.id === catalogId);
    if (!found) return;
    updateReviewItem(uid, {
      status: "MATCH_PADRAO",
      matchedCatalogId: found.id,
      matchedCatalogName: found.nome,
      matchScore: 1,
    });
  };

  const handleConfirmImport = async () => {
    const selectedItems = reviewItems.filter((i) => i.selected && i.nome.trim().length > 0);
    if (selectedItems.length === 0) {
      setSaveError("Selecione pelo menos 1 item para importar.");
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      await onApplyImport(selectedItems);
      onClose();
    } catch (err: any) {
      setSaveError(err?.message || "Erro ao gravar itens importados no cardápio.");
    } finally {
      setSaving(false);
    }
  };

  const mapperFields: ReadonlyArray<{ key: SpreadsheetFieldKey; label: string }> =
    vertical === "pizzas"
      ? [
          { key: "nome", label: "Nome / Sabor *" },
          { key: "tipo_item", label: "Tipo (Sabor/Borda/Bebida)" },
          { key: "categoria", label: "Categoria / Grupo" },
          { key: "descricao", label: "Ingredientes / Descrição" },
          { key: "volume", label: "Volume (Bebidas)" },
          { key: "preco_broto", label: "Preço Broto (P)" },
          { key: "preco_media", label: "Preço Média (M)" },
          { key: "preco_grande", label: "Preço Grande (G)" },
          { key: "preco_familia", label: "Preço Família (GG)" },
          { key: "preco_unico", label: "Preço Único" },
        ]
      : [
          { key: "nome", label: "Nome / Produto *" },
          { key: "categoria", label: "Categoria / Grupo" },
          { key: "volume", label: "Volume / ML" },
          { key: "descricao", label: "Descrição" },
          { key: "preco_unico", label: "Preço (R$)" },
        ];

  return (
    <div
      data-testid="menu-smart-import-modal"
      className="fixed inset-0 z-[10120] bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
    >
      <div className="w-full max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden rounded-2xl bg-[#121215] border border-zinc-800 shadow-2xl text-white font-sans">
        {/* Cabeçalho fixo */}
        <div className="shrink-0 px-4 sm:px-5 py-3.5 border-b border-zinc-800 bg-[#09090B] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#00E676]/15 border border-[#00E676]/40 flex items-center justify-center text-[#00E676] shrink-0">
              <Sparkles size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="font-sans text-sm sm:text-base font-extrabold text-white m-0 truncate">
                Importar Cardápio — {verticalTitle}
              </h2>
              <p className="text-[11px] text-zinc-400 m-0">
                {step === 1
                  ? "Passo 1 de 2 · Foto do cardápio físico ou planilha Excel/CSV"
                  : "Passo 2 de 2 · Revise itens do padrão, novos e valores Bruto/Líquido"}
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Fechar importação"
            data-testid="smart-import-close-btn"
            disabled={saving || ocrLoading}
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        {/* Corpo rolável */}
        <div className="flex-1 overflow-y-auto no-scrollbar p-4 sm:p-5 space-y-4">
          {step === 1 && (
            <>
              {/* Abas Origem: Foto vs Excel */}
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#09090B] border border-zinc-800">
                <button
                  type="button"
                  data-testid="smart-import-tab-photo"
                  onClick={() => setSourceTab("photo")}
                  className={`py-2.5 px-3 rounded-lg text-xs font-sans font-bold inline-flex items-center justify-center gap-1.5 border-0 cursor-pointer transition ${
                    sourceTab === "photo"
                      ? "bg-[#00E676] text-[#09090B]"
                      : "bg-transparent text-zinc-300 hover:text-white"
                  }`}
                >
                  <Camera size={14} />
                  <span>Foto do Cardápio</span>
                </button>
                <button
                  type="button"
                  data-testid="smart-import-tab-excel"
                  onClick={() => setSourceTab("excel")}
                  className={`py-2.5 px-3 rounded-lg text-xs font-sans font-bold inline-flex items-center justify-center gap-1.5 border-0 cursor-pointer transition ${
                    sourceTab === "excel"
                      ? "bg-[#00E676] text-[#09090B]"
                      : "bg-transparent text-zinc-300 hover:text-white"
                  }`}
                >
                  <FileSpreadsheet size={14} />
                  <span>Planilha Excel / CSV</span>
                </button>
              </div>

              {/* ABA 1A: FOTO DO CARDÁPIO */}
              {sourceTab === "photo" && (
                <div data-testid="smart-import-photo-panel" className="space-y-4">
                  <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-4 space-y-3">
                    <p className="text-xs text-zinc-300 m-0 leading-relaxed">
                      Tire foto ou selecione até <strong className="text-white">5 imagens</strong>{" "}
                      do seu cardápio físico. Nossa IA lê os sabores, produtos e preços, cruza com
                      o <strong className="text-[#00E676]">Cardápio Padrão UBT</strong> e prepara
                      os itens novos para sua revisão.
                    </p>

                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        data-testid="smart-import-camera-btn"
                        disabled={ocrLoading || photos.length >= MAX_PHOTOS}
                        onClick={() => cameraInputRef.current?.click()}
                        className="h-11 rounded-xl bg-[#00E676]/15 hover:bg-[#00E676]/25 border border-[#00E676]/45 text-[#00E676] font-sans text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                      >
                        <Camera size={15} />
                        <span>Usar Câmera</span>
                      </button>
                      <button
                        type="button"
                        data-testid="smart-import-gallery-btn"
                        disabled={ocrLoading || photos.length >= MAX_PHOTOS}
                        onClick={() => galleryInputRef.current?.click()}
                        className="h-11 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 font-sans text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                      >
                        <ImagePlus size={15} />
                        <span>Galeria ({photos.length}/{MAX_PHOTOS})</span>
                      </button>
                    </div>

                    <input
                      ref={cameraInputRef}
                      data-testid="smart-import-camera-input"
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={(e) => {
                        handleAddPhotos(e.target.files);
                        e.target.value = "";
                      }}
                    />
                    <input
                      ref={galleryInputRef}
                      data-testid="smart-import-gallery-input"
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        handleAddPhotos(e.target.files);
                        e.target.value = "";
                      }}
                    />

                    {/* Thumbnails */}
                    {photos.length > 0 && (
                      <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 pt-1">
                        {photos.map((photo, idx) => (
                          <div
                            key={photo.id}
                            data-testid={`smart-import-photo-thumb-${idx}`}
                            className="relative rounded-xl overflow-hidden bg-zinc-900 border border-zinc-700 aspect-square flex items-center justify-center"
                          >
                            {photo.previewUrl ? (
                              <img
                                src={photo.previewUrl}
                                alt={photo.name}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="text-[10px] text-zinc-400 px-1 text-center truncate">
                                {photo.name}
                              </span>
                            )}
                            <button
                              type="button"
                              aria-label={`Remover ${photo.name}`}
                              disabled={ocrLoading}
                              onClick={() => handleRemovePhoto(photo.id)}
                              className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/80 text-white border border-zinc-700 flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 size={11} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {ocrLoading && (
                    <div
                      data-testid="smart-import-ocr-progress"
                      className="rounded-xl bg-[#00E676]/10 border border-[#00E676]/35 p-3.5 space-y-2"
                    >
                      <div className="flex items-center gap-2 text-xs font-bold text-[#00E676]">
                        <Loader2 size={15} className="animate-spin" />
                        <span>{ocrProgressText || "Lendo cardápio..."}</span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-zinc-900 overflow-hidden">
                        <div className="h-full w-2/3 bg-[#00E676] animate-pulse rounded-full" />
                      </div>
                    </div>
                  )}

                  {ocrError && (
                    <div
                      data-testid="smart-import-ocr-error"
                      className="rounded-xl bg-amber-500/10 border border-amber-400/40 p-3.5 space-y-2 text-xs text-amber-200"
                    >
                      <div className="flex items-start gap-2">
                        <AlertTriangle size={15} className="shrink-0 mt-0.5 text-amber-300" />
                        <span>{ocrError}</span>
                      </div>
                      {ocrKeyMissing && (
                        <button
                          type="button"
                          onClick={() => setSourceTab("excel")}
                          className="px-3 py-1.5 rounded-lg bg-amber-400 text-zinc-950 font-sans text-[11px] font-bold border-0 cursor-pointer"
                        >
                          Usar Planilha Excel / CSV agora
                        </button>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    data-testid="smart-import-read-photos-btn"
                    disabled={ocrLoading || photos.length === 0}
                    onClick={() => void handleReadPhotosWithAi()}
                    className="w-full h-11 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] font-sans text-xs font-extrabold border-0 inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
                  >
                    {ocrLoading ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : (
                      <Sparkles size={15} />
                    )}
                    <span>
                      {ocrLoading
                        ? "Lendo cardápio..."
                        : `Ler ${photos.length || ""} foto${photos.length === 1 ? "" : "s"} com IA`}
                    </span>
                  </button>
                </div>
              )}

              {/* ABA 1B: PLANILHA EXCEL / CSV */}
              {sourceTab === "excel" && (
                <div data-testid="smart-import-excel-panel" className="space-y-4">
                  <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-zinc-300 m-0">
                        Envie uma planilha <strong className="text-white">.xlsx, .xls ou .csv</strong>{" "}
                        com seus produtos e preços.
                      </p>
                      <button
                        type="button"
                        data-testid="smart-import-download-template-btn"
                        onClick={() => downloadMenuTemplateXlsx(vertical)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[#00E676] text-[11px] font-sans font-bold cursor-pointer"
                      >
                        <Download size={12} />
                        <span>Baixar modelo (.xlsx)</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      data-testid="smart-import-excel-trigger"
                      onClick={() => excelInputRef.current?.click()}
                      className="w-full py-6 px-4 rounded-xl border-2 border-dashed border-zinc-700 hover:border-[#00E676] bg-[#121215] text-center space-y-1.5 cursor-pointer transition"
                    >
                      <Upload size={22} className="mx-auto text-[#00E676]" />
                      <p className="text-xs font-bold text-white m-0">
                        {sheetPreview
                          ? `Arquivo carregado: ${sheetPreview.fileName}`
                          : "Clique para selecionar sua planilha (.xlsx, .xls ou .csv)"}
                      </p>
                      <p className="text-[11px] text-zinc-400 m-0">
                        Reconhecimento automático de colunas e valores em Reais (R$)
                      </p>
                    </button>

                    <input
                      ref={excelInputRef}
                      data-testid="smart-import-excel-input"
                      type="file"
                      accept=".xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0] || null;
                        void handleSpreadsheetFileSelected(f);
                        e.target.value = "";
                      }}
                    />

                    {sheetError && (
                      <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 p-3 text-xs text-rose-200 flex items-center gap-2">
                        <AlertTriangle size={14} className="shrink-0" />
                        <span>{sheetError}</span>
                      </div>
                    )}

                    {sheetPreview && (
                      <div className="space-y-3 pt-1">
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#00E676]/10 border border-[#00E676]/30 px-3 py-2 text-xs">
                          <span className="text-emerald-200 font-semibold">
                            <CheckCircle2 size={14} className="inline mr-1 text-[#00E676]" />
                            <strong>{sheetPreview.items.length}</strong> itens detectados em{" "}
                            <strong>{sheetPreview.rows.length}</strong> linhas
                          </span>
                          <button
                            type="button"
                            data-testid="smart-import-toggle-mapper-btn"
                            onClick={() => setShowColumnMapper((v) => !v)}
                            className="text-[11px] font-bold text-[#00E676] underline bg-transparent border-0 cursor-pointer"
                          >
                            {showColumnMapper ? "Ocultar colunas" : "Ajustar colunas"}
                          </button>
                        </div>

                        {showColumnMapper && (
                          <div
                            data-testid="smart-import-column-mapper"
                            className="rounded-xl bg-[#121215] border border-zinc-800 p-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5"
                          >
                            {mapperFields.map((field) => (
                              <div key={field.key} className="space-y-1">
                                <label className="text-[10px] font-bold uppercase text-zinc-400 block">
                                  {field.label}
                                </label>
                                <select
                                  value={sheetPreview.mapping[field.key] || ""}
                                  onChange={(e) =>
                                    handleUpdateColumnMapping(field.key, e.target.value)
                                  }
                                  className="w-full h-8 px-2.5 rounded-lg bg-[#09090B] border border-zinc-700 text-xs text-white outline-none"
                                >
                                  <option value="">— Ignorar —</option>
                                  {sheetPreview.headers.map((h) => (
                                    <option key={h} value={h}>
                                      {h}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            ))}
                          </div>
                        )}

                        <button
                          type="button"
                          data-testid="smart-import-excel-continue-btn"
                          disabled={sheetPreview.items.length === 0}
                          onClick={() => enterReviewWithRawItems(sheetPreview.items)}
                          className="w-full h-11 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] font-sans text-xs font-extrabold border-0 inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
                        >
                          <span>Revisar {sheetPreview.items.length} itens →</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {/* PASSO 2: REVISÃO INTELIGENTE */}
          {step === 2 && (
            <div data-testid="smart-import-review-step" className="space-y-3">
              {/* Placar + Split vigente + Comportamento */}
              <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p
                    data-testid="smart-import-review-summary"
                    className="text-xs font-extrabold text-white m-0"
                  >
                    <span className="text-[#00E676]">{stats.matched} do Cardápio Padrão</span>
                    {" · "}
                    <span className="text-amber-300">{stats.newly} Itens Novos</span>
                    {" · "}
                    <span className="text-zinc-300">{stats.selected} selecionados</span>
                  </p>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-[10px] font-mono text-emerald-300">
                    Split: {formatSplitPercentPtBr(split.ubtTotalFeePercent)} UBT ·{" "}
                    {formatSplitPercentPtBr(split.partnerPercent)} Loja
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    {(
                      [
                        { key: "all", label: `Todos (${stats.total})` },
                        { key: "matched", label: `Do Padrão (${stats.matched})` },
                        { key: "new", label: `Novos (${stats.newly})` },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.key}
                        type="button"
                        data-testid={`smart-import-filter-${f.key}`}
                        onClick={() => setReviewFilter(f.key)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-sans font-bold border cursor-pointer whitespace-nowrap ${
                          reviewFilter === f.key
                            ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                            : "bg-[#121215] text-zinc-300 border-zinc-800"
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <span className="text-[10px] text-zinc-400">
                    Modo seguro: <strong className="text-zinc-200">Somar e atualizar selecionados</strong>
                  </span>
                </div>
              </div>

              {saveError && (
                <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 p-3 text-xs text-rose-200 flex items-center gap-2">
                  <AlertTriangle size={14} className="shrink-0" />
                  <span>{saveError}</span>
                </div>
              )}

              {/* Lista de itens para revisão */}
              <div className="space-y-2.5">
                {filteredReviewItems.map((item) => {
                  const isMatched = item.status === "MATCH_PADRAO";
                  const isPizzaFlavor = vertical === "pizzas" && item.tipo_item === "sabor";
                  return (
                    <div
                      key={item.uid}
                      data-testid={`smart-import-item-${item.uid}`}
                      className={`rounded-xl border p-3 space-y-2.5 transition ${
                        item.selected
                          ? "bg-[#09090B] border-zinc-700"
                          : "bg-[#09090B]/40 border-zinc-800/60 opacity-60"
                      }`}
                    >
                      {/* Linha 1: Checkbox + Status Badge + Alternador Padrão/Novo */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={item.selected}
                            onChange={(e) =>
                              updateReviewItem(item.uid, { selected: e.target.checked })
                            }
                            className="w-4 h-4 accent-[#00E676] cursor-pointer"
                          />
                          <span
                            data-testid={`smart-import-status-${item.uid}`}
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold inline-flex items-center gap-1 border ${
                              isMatched
                                ? "bg-[#00E676]/15 border-[#00E676]/40 text-[#00E676]"
                                : "bg-amber-400/15 border-amber-400/40 text-amber-300"
                            }`}
                          >
                            {isMatched ? (
                              <>
                                <Check size={10} />
                                <span>Do Padrão</span>
                              </>
                            ) : (
                              <>
                                <PlusCircle size={10} />
                                <span>Item Novo</span>
                              </>
                            )}
                          </span>
                        </label>

                        {defaultCatalog.length > 0 && (
                          <div className="flex items-center gap-1.5">
                            <Link2 size={12} className="text-zinc-500" />
                            <select
                              aria-label={`Vincular ${item.nome} ao padrão`}
                              value={item.matchedCatalogId || ""}
                              onChange={(e) => handleLinkCatalogChange(item.uid, e.target.value)}
                              className="h-7 max-w-[180px] px-2 rounded-lg bg-[#121215] border border-zinc-700 text-[10px] text-zinc-200 outline-none"
                            >
                              <option value="">+ Adicionar como Novo</option>
                              {defaultCatalog.map((cand) => (
                                <option key={cand.id} value={cand.id}>
                                  Padrão: {cand.nome}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>

                      {/* Linha 2: Nome + Tipo/Categoria/Volume */}
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <div className="sm:col-span-6 space-y-0.5">
                          <label className="text-[10px] text-zinc-400 block">Nome</label>
                          <input
                            type="text"
                            value={item.nome}
                            onChange={(e) => updateReviewItem(item.uid, { nome: e.target.value })}
                            className="w-full h-8 px-2.5 rounded-lg bg-[#121215] border border-zinc-700 focus:border-[#00E676] text-xs font-semibold text-white outline-none"
                          />
                        </div>

                        {vertical === "pizzas" && (
                          <div className="sm:col-span-3 space-y-0.5">
                            <label className="text-[10px] text-zinc-400 block">Tipo</label>
                            <select
                              value={item.tipo_item}
                              onChange={(e) =>
                                updateReviewItem(item.uid, {
                                  tipo_item: e.target.value as MenuImportedItemKind,
                                })
                              }
                              className="w-full h-8 px-2 rounded-lg bg-[#121215] border border-zinc-700 text-xs text-white outline-none"
                            >
                              <option value="sabor">Sabor</option>
                              <option value="borda">Borda</option>
                              <option value="bebida">Bebida</option>
                              <option value="outro">Outros</option>
                            </select>
                          </div>
                        )}

                        <div className={vertical === "pizzas" ? "sm:col-span-3 space-y-0.5" : "sm:col-span-4 space-y-0.5"}>
                          <label className="text-[10px] text-zinc-400 block">Categoria</label>
                          <input
                            type="text"
                            value={item.categoria}
                            onChange={(e) =>
                              updateReviewItem(item.uid, { categoria: e.target.value })
                            }
                            placeholder="Categoria"
                            className="w-full h-8 px-2.5 rounded-lg bg-[#121215] border border-zinc-700 text-xs text-white outline-none"
                          />
                        </div>

                        {vertical !== "pizzas" && (
                          <div className="sm:col-span-2 space-y-0.5">
                            <label className="text-[10px] text-zinc-400 block">Volume</label>
                            <input
                              type="text"
                              value={item.volume}
                              onChange={(e) =>
                                updateReviewItem(item.uid, { volume: e.target.value })
                              }
                              placeholder="600ml"
                              className="w-full h-8 px-2 rounded-lg bg-[#121215] border border-zinc-700 text-xs font-mono text-white outline-none"
                            />
                          </div>
                        )}
                      </div>

                      {/* Linha 3: Preços Bruto + Líquido dinâmico ao vivo */}
                      {isPizzaFlavor ? (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          {(
                            [
                              { key: "preco_broto", label: "Broto" },
                              { key: "preco_media", label: "Média" },
                              { key: "preco_grande", label: "Grande" },
                              { key: "preco_familia", label: "Família" },
                            ] as const
                          ).map((sz) => {
                            const val = item[sz.key];
                            const netVal =
                              val !== null && val > 0
                                ? grossToNetPrice(val, split.ubtTotalFeePercent)
                                : null;
                            return (
                              <div key={sz.key} className="space-y-0.5">
                                <label className="text-[10px] text-zinc-400 block">
                                  {sz.label} (Bruto)
                                </label>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  defaultValue={priceToInputStr(val)}
                                  onBlur={(e) =>
                                    updateReviewItem(item.uid, {
                                      [sz.key]: inputStrToPrice(e.target.value),
                                    })
                                  }
                                  placeholder="0,00"
                                  className="w-full h-8 px-2 rounded-lg bg-[#121215] border border-zinc-700 focus:border-[#00E676] text-xs font-mono text-white outline-none"
                                />
                                <span className="text-[9px] font-mono text-emerald-300 block">
                                  {netVal !== null ? `Líq. ${formatBrlShort(netVal)}` : "—"}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-3">
                          <div className="w-36 space-y-0.5">
                            <label className="text-[10px] text-zinc-400 block">
                              Preço Bruto (R$)
                            </label>
                            <input
                              type="text"
                              inputMode="decimal"
                              defaultValue={priceToInputStr(item.preco_unico)}
                              onBlur={(e) =>
                                updateReviewItem(item.uid, {
                                  preco_unico: inputStrToPrice(e.target.value),
                                })
                              }
                              placeholder="0,00"
                              className="w-full h-8 px-2.5 rounded-lg bg-[#121215] border border-zinc-700 focus:border-[#00E676] text-xs font-mono font-bold text-white outline-none"
                            />
                          </div>
                          <div className="pt-3">
                            <span
                              data-testid={`smart-import-net-${item.uid}`}
                              className="px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 font-mono text-[11px] font-bold text-emerald-300"
                            >
                              Líq.{" "}
                              {item.preco_unico !== null && item.preco_unico > 0
                                ? formatBrlShort(
                                    grossToNetPrice(item.preco_unico, split.ubtTotalFeePercent),
                                  )
                                : "—"}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Rodapé fixo */}
        <div className="shrink-0 px-4 sm:px-5 py-3 border-t border-zinc-800 bg-[#09090B] flex items-center justify-between gap-2.5">
          {step === 2 ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => setStep(1)}
              className="h-10 px-3.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 font-sans text-xs font-bold cursor-pointer"
            >
              ← Voltar
            </button>
          ) : (
            <button
              type="button"
              disabled={ocrLoading}
              onClick={onClose}
              className="h-10 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 font-sans text-xs font-bold cursor-pointer"
            >
              Cancelar
            </button>
          )}

          {step === 2 && (
            <button
              type="button"
              data-testid="smart-import-confirm-btn"
              disabled={saving || stats.selected === 0}
              onClick={() => void handleConfirmImport()}
              className="h-10 px-5 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] font-sans text-xs font-extrabold border-0 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              {saving && <Loader2 size={14} className="animate-spin" />}
              <span>
                {saving
                  ? "Importando..."
                  : `Importar ${stats.selected} ${stats.selected === 1 ? "item" : "itens"}`}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default MenuSmartImportModal;
