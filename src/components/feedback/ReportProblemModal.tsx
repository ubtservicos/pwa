import { useState } from "react";
import { Bug, Lightbulb, HelpCircle, X, Camera, CheckCircle2, ChevronDown, ChevronUp, Send } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import {
  type FeedbackTechnicalContext,
  inferVerticalFromPath,
} from "@/lib/feedbackContextTracker";
import type { AutoScreenshotResult } from "@/lib/autoScreenshotCapture";

export type UserFeedbackTipo = "erro" | "sugestao" | "duvida";

export interface ReportProblemModalProps {
  open: boolean;
  onClose: () => void;
  screenshot: AutoScreenshotResult | null;
  inferredAction: string;
  technicalContext: FeedbackTechnicalContext | null;
  routePath: string;
  userId: string | null;
  userName: string | null;
  userEmail: string | null;
  roleMode: "comprar" | "vender" | "admin" | "anon";
}

const FEEDBACK_OPTIONS: Array<{
  id: UserFeedbackTipo;
  label: string;
  shortDesc: string;
  placeholder: string;
  Icon: typeof Bug;
  activeClass: string;
  iconColor: string;
}> = [
  {
    id: "erro",
    label: "Informar erro",
    shortDesc: "Algo travou, não carregou ou deu erro",
    placeholder: "Conte rapidamente o que aconteceu ou o que você tentou fazer...",
    Icon: Bug,
    activeClass: "bg-rose-500/15 border-rose-400 text-white shadow-[0_0_16px_rgba(244,63,94,0.22)]",
    iconColor: "#FB7185",
  },
  {
    id: "sugestao",
    label: "Sugestão",
    shortDesc: "Ideia para melhorar a UBT",
    placeholder: "Qual melhoria ou recurso deixaria sua experiência ainda melhor na UBT?",
    Icon: Lightbulb,
    activeClass: "bg-amber-400/15 border-amber-300 text-white shadow-[0_0_16px_rgba(251,191,36,0.22)]",
    iconColor: "#FBBF24",
  },
  {
    id: "duvida",
    label: "Tenho uma dúvida",
    shortDesc: "Preciso entender como funciona",
    placeholder: "Qual é a sua dúvida? Nossa equipe vai analisar e te ajudar...",
    Icon: HelpCircle,
    activeClass: "bg-sky-500/15 border-sky-400 text-white shadow-[0_0_16px_rgba(56,189,248,0.22)]",
    iconColor: "#38BDF8",
  },
];

export function ReportProblemModal({
  open,
  onClose,
  screenshot,
  inferredAction,
  technicalContext,
  routePath,
  userId,
  userName,
  userEmail,
  roleMode,
}: ReportProblemModalProps) {
  const [tipo, setTipo] = useState<UserFeedbackTipo>("erro");
  const [mensagem, setMensagem] = useState("");
  const [showPreview, setShowPreview] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!open) return null;

  const activeOpt = FEEDBACK_OPTIONS.find((o) => o.id === tipo) || FEEDBACK_OPTIONS[0];

  const handleSubmit = async () => {
    const cleanMsg = mensagem.trim();
    if (cleanMsg.length < 4) {
      setErrorMsg("Escreva uma breve mensagem (mínimo de 4 caracteres) para nossa equipe.");
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    let screenshotPath: string | null = null;
    let uploadNote = screenshot?.note || null;

    try {
      let effectiveUserId = userId;
      let effectiveEmail = userEmail;
      if (!effectiveUserId && supabase?.auth?.getUser) {
        const { data: authData } = await supabase.auth.getUser();
        effectiveUserId = authData?.user?.id || null;
        effectiveEmail = effectiveEmail || authData?.user?.email || null;
      }

      if (!effectiveUserId) {
        setErrorMsg("Faça login na sua conta UBT para enviar seu relato com segurança.");
        return;
      }

      if (screenshot?.blob && supabase?.storage?.from) {
        try {
          const fileId =
            typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
              ? crypto.randomUUID()
              : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          const storagePath = `${effectiveUserId}/${Date.now()}-${fileId}.jpg`;
          const { error: uploadErr } = await supabase.storage
            .from("feedback-screenshots")
            .upload(storagePath, screenshot.blob, {
              contentType: "image/jpeg",
              upsert: false,
            });
          if (!uploadErr) {
            screenshotPath = storagePath;
          } else {
            uploadNote = `Upload do print falhou (${uploadErr.message}); relato enviado sem imagem.`;
          }
        } catch (upErr: any) {
          uploadNote = `Upload do print indisponível (${upErr?.message || "erro"}); relato enviado sem imagem.`;
        }
      }

      const finalTechContext = {
        ...(technicalContext || {}),
        screenshot_note: uploadNote,
      };

      const { error: insertErr } = await (supabase as any).from("user_feedbacks").insert({
        user_id: effectiveUserId,
        user_name: userName || "Usuário UBT",
        user_email: effectiveEmail || null,
        user_role_mode: roleMode,
        tipo,
        status: "novo",
        mensagem: cleanMsg,
        inferred_action: inferredAction || `Usuário estava em ${routePath}`,
        route_path: routePath || "/",
        vertical: technicalContext?.vertical || inferVerticalFromPath(routePath || "/"),
        screenshot_path: screenshotPath,
        technical_context: finalTechContext,
      });

      if (insertErr) throw insertErr;

      setMensagem("");
      setShowPreview(false);
      toast.success("Relato enviado! Obrigado por ajudar a evoluir a UBT.");
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || "Não foi possível enviar seu relato agora. Tente novamente.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Informar problemas"
      data-testid="report-problem-modal"
      data-feedback-ui="true"
      onClick={() => !submitting && onClose()}
      className="fixed inset-0 z-[10400] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden rounded-2xl bg-[#121215] border border-zinc-800 shadow-[0_24px_60px_rgba(0,0,0,0.75)] text-white"
      >
        {/* Cabeçalho fixo */}
        <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between gap-3 shrink-0">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#00E676] block">
              Central de Qualidade UBT
            </span>
            <h2 className="font-display text-lg font-extrabold text-white m-0 mt-0.5">
              Informar problemas
            </h2>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Fechar modal Informar problemas"
            className="w-9 h-9 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
          >
            <X size={17} />
          </button>
        </div>

        {/* Corpo rolável */}
        <div className="px-5 py-4 overflow-y-auto no-scrollbar flex flex-col gap-4">
          {/* 3 opções obrigatórias */}
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 block mb-2">
              Como podemos ajudar?
            </span>
            <div className="grid grid-cols-1 gap-2">
              {FEEDBACK_OPTIONS.map((opt) => {
                const selected = tipo === opt.id;
                const Icon = opt.Icon;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`feedback-option-${opt.id}`}
                    onClick={() => {
                      setTipo(opt.id);
                      setErrorMsg(null);
                    }}
                    className={`w-full text-left rounded-xl border px-3.5 py-3 flex items-center gap-3 cursor-pointer transition-all ${
                      selected
                        ? opt.activeClass
                        : "bg-[#09090B] border-zinc-800 text-zinc-300 hover:border-zinc-700"
                    }`}
                  >
                    <div className="w-9 h-9 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center shrink-0">
                      <Icon size={18} color={opt.iconColor} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-display text-sm font-bold text-white leading-tight">
                        {opt.label}
                      </div>
                      <div className="text-[11px] text-zinc-400 mt-0.5 leading-snug">
                        {opt.shortDesc}
                      </div>
                    </div>
                    {selected && <CheckCircle2 size={18} className="text-[#00E676] shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Depoimento do usuário */}
          <div>
            <label
              htmlFor="ubt-feedback-message"
              className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 block mb-1.5"
            >
              Conte o que houve
            </label>
            <textarea
              id="ubt-feedback-message"
              data-testid="feedback-message-input"
              rows={4}
              maxLength={1200}
              value={mensagem}
              onChange={(e) => {
                setMensagem(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder={activeOpt.placeholder}
              className="w-full rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white placeholder:text-zinc-500 p-3 outline-none resize-none"
            />
          </div>

          {/* Mini-badge de transparência do print + contexto automático */}
          <div
            data-testid="feedback-auto-capture-badge"
            className="rounded-xl bg-[#00E676]/10 border border-[#00E676]/30 px-3.5 py-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Camera size={15} className="text-[#00E676] shrink-0" />
                <span className="text-[11px] font-semibold text-emerald-200 leading-snug">
                  ✓ Print da tela e contexto da ação capturados automaticamente
                </span>
              </div>
              {screenshot?.previewDataUrl && (
                <button
                  type="button"
                  onClick={() => setShowPreview((v) => !v)}
                  className="inline-flex items-center gap-1 text-[10px] font-bold text-[#00E676] bg-transparent border-0 cursor-pointer shrink-0"
                >
                  <span>{showPreview ? "Ocultar" : "Ver"}</span>
                  {showPreview ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </button>
              )}
            </div>

            {showPreview && screenshot?.previewDataUrl && (
              <div className="mt-2.5 rounded-lg overflow-hidden border border-zinc-800 bg-black">
                <img
                  src={screenshot.previewDataUrl}
                  alt="Prévia do print capturado automaticamente"
                  className="w-full max-h-40 object-contain block"
                />
              </div>
            )}
          </div>

          {errorMsg && (
            <div
              data-testid="feedback-submit-error"
              className="rounded-xl bg-rose-500/15 border border-rose-500/40 px-3 py-2 text-xs font-semibold text-rose-200"
            >
              {errorMsg}
            </div>
          )}
        </div>

        {/* Rodapé fixo */}
        <div className="px-5 py-3.5 border-t border-zinc-800 bg-[#0E0E11] flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="flex-1 h-11 rounded-xl bg-zinc-900 border border-zinc-700 text-zinc-300 text-xs font-bold cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            data-testid="feedback-submit-btn"
            disabled={submitting}
            onClick={() => void handleSubmit()}
            className="flex-[1.5] h-11 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 font-display text-xs font-extrabold uppercase tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            <Send size={14} />
            <span>{submitting ? "Enviando..." : "Enviar relato"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export default ReportProblemModal;
