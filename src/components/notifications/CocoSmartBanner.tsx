import React, { useEffect, useState } from "react";
import { Recycle, ArrowRight, X, Calendar, Clock } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useNavigate } from "react-router-dom";
import {
  filterOfficialCocoAgendaEntries,
  formatAgendaDayShort,
  getModalidadeMeta,
  getSaoPauloWeekdayName,
  getTurnoDisplay,
  matchCocoAgendaEntries,
  resolveEntryFrequencia,
  type CocoAgendaEntry,
} from "@/lib/cocoAgendaMatcher";

interface CocoSmartBannerProps {
  currentAddress?: string;
  currentCoords?: { lat: number; lng: number } | null;
  onCtaClick?: () => void;
}

const DIAS_LIST = [
  "Domingo",
  "Segunda-feira",
  "Terça-feira",
  "Quarta-feira",
  "Quinta-feira",
  "Sexta-feira",
  "Sábado",
];

export default function CocoSmartBanner({
  currentAddress,
  currentCoords,
  onCtaClick,
}: CocoSmartBannerProps) {
  const user = useCurrentUser();
  const navigate = useNavigate();
  const [schedule, setSchedule] = useState<{
    bairro_nome: string;
    dia_semana: string;
    horarioLabel: string;
    badgeLabel: string;
    modalidadeBadge: string;
    modalidadeTone: "emerald" | "amber" | "sky";
    modalidadeDesc: string;
    isQuinzenal: boolean;
    title: string;
  } | null>(null);
  const [isDismissed, setIsDismissed] = useState(false);

  useEffect(() => {
    const checkSchedule = async () => {
      try {
        const todayName = getSaoPauloWeekdayName();
        const todayIndex = Math.max(0, DIAS_LIST.indexOf(todayName));
        const tomorrowName = DIAS_LIST[(todayIndex + 1) % 7];

        // 1. Buscar exclusivamente escalas oficiais ativas (Controle: 07.2025)
        const { data: rawSchedules, error } = await supabase
          .from("coco_agenda_bairros")
          .select("*")
          .eq("is_active", true);

        const allSchedules = filterOfficialCocoAgendaEntries(
          Array.isArray(rawSchedules) ? (rawSchedules as CocoAgendaEntry[]) : [],
        );
        if (error || allSchedules.length === 0) return;

        // 2. Determinar bairro do usuário priorizando profiles e usuarios
        let userBairro = "";
        if (user.uid) {
          try {
            const { data: profData } = await supabase
              .from("profiles")
              .select("bairro_moradia, bairro_trabalho")
              .eq("id", user.uid)
              .maybeSingle();

            if (profData?.bairro_moradia) {
              userBairro = profData.bairro_moradia;
            } else if (profData?.bairro_trabalho) {
              userBairro = profData.bairro_trabalho;
            }

            if (!userBairro) {
              const { data: userData } = await supabase
                .from("usuarios")
                .select("bairro_moradia, bairro_trabalho")
                .eq("id", user.uid)
                .maybeSingle();
              if (userData?.bairro_moradia) {
                userBairro = userData.bairro_moradia;
              } else if (userData?.bairro_trabalho) {
                userBairro = userData.bairro_trabalho;
              }
            }
          } catch (profileErr) {
            console.warn("Erro ao consultar bairro do perfil:", profileErr);
          }
        }

        const effectiveQuery = currentAddress?.trim() || userBairro;
        const match = matchCocoAgendaEntries({
          query: effectiveQuery,
          bairro: userBairro || undefined,
          lat: currentCoords?.lat ?? null,
          lng: currentCoords?.lng ?? null,
          agenda: allSchedules as CocoAgendaEntry[],
        });

        let matchedEntries: CocoAgendaEntry[] = match.matched ? match.entries : [];

        // Se não houve match pelo bairro do usuário, destaca uma rota de hoje ou amanhã
        if (matchedEntries.length === 0) {
          const fallback =
            (allSchedules as CocoAgendaEntry[]).find(
              (item) => item.dia_semana === todayName && item.modalidade !== "coleta_pontual",
            ) ||
            (allSchedules as CocoAgendaEntry[]).find(
              (item) => item.dia_semana === tomorrowName && item.modalidade !== "coleta_pontual",
            ) ||
            (allSchedules as CocoAgendaEntry[])[0];
          if (fallback) matchedEntries = [fallback];
        }

        const primary = matchedEntries[0];
        if (primary) {
          const isToday = matchedEntries.some((e) => e.dia_semana === todayName);
          const isTomorrow = matchedEntries.some((e) => e.dia_semana === tomorrowName);
          const badgeLabel = isToday
            ? "Coleta Hoje"
            : isTomorrow
              ? "Coleta Amanhã"
              : `Coleta ${formatAgendaDayShort(primary.dia_semana)}`;
          const modMeta = getModalidadeMeta(primary.modalidade);
          const isQuinzenal = matchedEntries.some(
            (e) => resolveEntryFrequencia(e) === "quinzenal",
          );
          const horarioLabel = matchedEntries
            .slice(0, 2)
            .map((e) => `${formatAgendaDayShort(e.dia_semana)} · ${getTurnoDisplay(e)}`)
            .join(" | ");

          const titleTime = isToday
            ? "acontece hoje"
            : isTomorrow
              ? "acontece amanhã"
              : `acontece toda ${primary.dia_semana}`;

          setSchedule({
            bairro_nome: primary.bairro_nome,
            dia_semana: primary.dia_semana,
            horarioLabel,
            badgeLabel,
            modalidadeBadge: modMeta.badgeText,
            modalidadeTone: modMeta.tone,
            modalidadeDesc: modMeta.description,
            isQuinzenal,
            title: `Coleta ${titleTime} em ${primary.bairro_nome}! ♻️`,
          });
        }
      } catch (err) {
        console.warn("Erro ao consultar agenda inteligente da Côco & Cia:", err);
      }
    };

    checkSchedule();
  }, [user.uid, currentAddress, currentCoords?.lat, currentCoords?.lng]);

  if (!schedule || isDismissed) return null;

  const handleAction = () => {
    if (onCtaClick) {
      onCtaClick();
    } else {
      navigate("/app/coco");
    }
  };

  return (
    <div
      data-testid="coco-smart-banner"
      className="w-full bg-gradient-to-r from-[#0DB87E]/20 via-[#1C3261]/40 to-[#0DB87E]/10 border border-[#0DB87E]/40 rounded-2xl p-4 my-3 text-white shadow-lg shadow-[#0DB87E]/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 animate-in slide-in-from-top-2 duration-300"
    >
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-[#0DB87E]/20 border border-[#0DB87E]/40 flex items-center justify-center text-[#0DB87E] shrink-0 mt-0.5 sm:mt-0 animate-pulse">
          <Recycle size={22} />
        </div>

        <div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#0DB87E]/20 text-[#0DB87E] text-[10px] font-mono font-bold uppercase tracking-wider">
              <Calendar size={10} /> {schedule.badgeLabel}
            </span>
            <span
              data-testid="coco-smart-banner-modality"
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                schedule.modalidadeTone === "emerald"
                  ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                  : schedule.modalidadeTone === "amber"
                    ? "bg-amber-500/15 text-amber-300 border border-amber-500/35"
                    : "bg-sky-500/15 text-sky-300 border border-sky-500/35"
              }`}
            >
              {schedule.modalidadeBadge}
            </span>
            {schedule.isQuinzenal && (
              <span
                data-testid="coco-smart-banner-quinzenal"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/50 text-amber-200 text-[10px] font-extrabold"
              >
                ⏱ Coleta a cada 15 dias
              </span>
            )}
          </div>

          <h4 className="font-display font-bold text-sm sm:text-base text-white mt-1">
            {schedule.title}
          </h4>
          <p className="text-[11px] text-emerald-200/85 font-mono mt-0.5 flex items-center gap-1">
            <Clock size={11} className="shrink-0" /> {schedule.horarioLabel}
          </p>
          <p className="text-xs text-white/70 font-sans mt-0.5">
            {schedule.modalidadeDesc}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 w-full sm:w-auto justify-end shrink-0 mt-2 sm:mt-0">
        <button
          type="button"
          data-testid="smart-banner-marcar-ponto"
          onClick={handleAction}
          className="flex-1 sm:flex-initial py-2 px-4 rounded-xl bg-[#0DB87E] hover:bg-[#0ca36e] active:scale-95 text-[#090A0C] font-display font-bold text-xs shadow-md shadow-[#0DB87E]/20 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <span>Marcar Ponto</span>
          <ArrowRight size={14} />
        </button>

        <button
          type="button"
          onClick={() => setIsDismissed(true)}
          aria-label="Fechar aviso"
          className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-white/50 hover:text-white transition-colors"
        >
          <X size={16} />
        </button>
      </div>
    </div>
  );
}
