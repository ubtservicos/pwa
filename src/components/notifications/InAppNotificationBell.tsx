import React, { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, Trash2, X, Sparkles, ExternalLink, Link2, ArrowRight, CheckCircle2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import {
  fetchSeuLinkUbtTipDismissed,
  loadLocalSeuLinkUbtTipDismissed,
  persistSeuLinkUbtTipDismissed,
  SEU_LINK_UBT_TIP_DISMISS_LABEL,
} from "@/lib/notificationPreferences";

export interface InAppNotification {
  id: string;
  user_id: string;
  title: string;
  message: string;
  read_status: boolean;
  link?: string | null;
  created_at: string;
}

export async function sendInAppNotification(
  userId: string,
  title: string,
  message: string,
  link?: string
) {
  try {
    const { error } = await supabase.from("in_app_notifications").insert({
      user_id: userId,
      title,
      message,
      link: link || null,
      read_status: false,
    });
    if (error) console.warn("Erro ao enviar notificacao in-app:", error);
  } catch (err) {
    console.warn("Erro de rede notificacao in-app:", err);
  }
}

export default function InAppNotificationBell() {
  const user = useCurrentUser();
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState<InAppNotification[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [seuLinkTipDismissed, setSeuLinkTipDismissed] = useState<boolean>(() =>
    loadLocalSeuLinkUbtTipDismissed(user.uid)
  );
  const [dismissingTip, setDismissingTip] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const fetchNotifications = async () => {
    if (!user.uid) return;
    try {
      const { data, error } = await supabase
        .from("in_app_notifications")
        .select("*")
        .eq("user_id", user.uid)
        .order("created_at", { ascending: false })
        .limit(20);

      if (!error && data) {
        setNotifications(data);
      }
    } catch (err) {
      console.warn("Erro ao buscar notificacoes in-app:", err);
    }
  };

  useEffect(() => {
    if (!user.uid) {
      setSeuLinkTipDismissed(true);
      return;
    }

    setSeuLinkTipDismissed(loadLocalSeuLinkUbtTipDismissed(user.uid));

    let active = true;
    const hydrateTipPref = async () => {
      const dismissed = await fetchSeuLinkUbtTipDismissed(user.uid);
      if (active) setSeuLinkTipDismissed(dismissed);
    };

    void hydrateTipPref();
    void fetchNotifications();

    // Realtime subscription for instant bell updates
    const channel = supabase
      .channel(`in-app-notifs-${user.uid}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "in_app_notifications",
          filter: `user_id=eq.${user.uid}`,
        },
        () => {
          void fetchNotifications();
        }
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [user.uid]);

  // Click outside to close dropdown
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isOpen]);

  const showSeuLinkTip = Boolean(user.uid) && !seuLinkTipDismissed;
  const dbUnreadCount = notifications.filter((n) => !n.read_status).length;
  const totalBadgeCount = dbUnreadCount + (showSeuLinkTip ? 1 : 0);

  const markAllAsRead = async () => {
    if (!user.uid || dbUnreadCount === 0) return;
    try {
      await supabase
        .from("in_app_notifications")
        .update({ read_status: true })
        .eq("user_id", user.uid)
        .eq("read_status", false);

      setNotifications((prev) => prev.map((n) => ({ ...n, read_status: true })));
    } catch (err) {
      console.warn("Erro ao marcar notificacoes como lidas:", err);
    }
  };

  const markAsRead = async (id: string) => {
    try {
      await supabase
        .from("in_app_notifications")
        .update({ read_status: true })
        .eq("id", id);

      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, read_status: true } : n))
      );
    } catch (err) {
      console.warn("Erro ao marcar notificacao:", err);
    }
  };

  const deleteNotification = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await supabase.from("in_app_notifications").delete().eq("id", id);
      setNotifications((prev) => prev.filter((n) => n.id !== id));
    } catch (err) {
      console.warn("Erro ao excluir notificacao:", err);
    }
  };

  const handleOpenSeuLinkTip = () => {
    setIsOpen(false);
    navigate("/app/config/perfil#seu-link-ubt");
  };

  const handleDismissSeuLinkTip = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!user.uid || dismissingTip) return;
    setDismissingTip(true);
    setSeuLinkTipDismissed(true);
    try {
      await persistSeuLinkUbtTipDismissed(user.uid);
    } finally {
      setDismissingTip(false);
    }
  };

  const handleNotificationClick = (n: InAppNotification) => {
    void markAsRead(n.id);
    if (!n.link) return;
    setIsOpen(false);
    if (n.link.startsWith("/")) {
      navigate(n.link);
    } else {
      window.location.href = n.link;
    }
  };

  return (
    <div className="relative" ref={dropdownRef}>
      {/* Bell Button */}
      <button
        type="button"
        data-testid="in-app-notification-bell-btn"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-label="Central de Notificações"
        className="relative p-2.5 rounded-full bg-white/10 hover:bg-white/15 active:scale-95 text-white transition-all flex items-center justify-center cursor-pointer border border-white/10"
      >
        <Bell size={20} className={totalBadgeCount > 0 ? "text-[#0DB87E] animate-bounce" : "text-white/80"} />

        {totalBadgeCount > 0 && (
          <span
            data-testid="in-app-notification-badge"
            className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-[#E84040] text-white text-[10px] font-black rounded-full flex items-center justify-center shadow-md animate-pulse"
          >
            {totalBadgeCount > 9 ? "9+" : totalBadgeCount}
          </span>
        )}
      </button>

      {/* Mobile Backdrop */}
      {isOpen && (
        <div
          data-testid="in-app-notifications-backdrop"
          className="fixed inset-0 z-[79] bg-black/40 sm:hidden"
          onClick={() => setIsOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Responsive Dropdown / Viewport Panel */}
      {isOpen && (
        <div
          data-testid="in-app-notifications-panel"
          className="fixed left-3 right-3 top-[72px] z-[80] mx-auto max-w-md max-h-[75dvh] sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[380px] sm:max-w-[calc(100vw-24px)] sm:max-h-[480px] bg-[#0E1528] border border-white/15 rounded-2xl shadow-2xl shadow-black/80 overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-200"
        >
          {/* Header */}
          <div className="shrink-0 px-4 py-3.5 border-b border-white/10 flex items-center justify-between gap-2 bg-white/[0.03]">
            <div className="flex items-center gap-2 min-w-0">
              <Bell size={16} className="text-[#0DB87E] shrink-0" />
              <span className="font-display font-bold text-sm text-white truncate">
                Notificações In-App
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {dbUnreadCount > 0 && (
                <button
                  type="button"
                  data-testid="in-app-mark-all-read-btn"
                  onClick={markAllAsRead}
                  className="text-[11px] font-sans font-medium text-[#0DB87E] hover:underline cursor-pointer"
                >
                  Marcar lidas
                </button>
              )}
              <button
                type="button"
                aria-label="Fechar notificações"
                onClick={() => setIsOpen(false)}
                className="p-1 rounded-md text-white/40 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {/* List */}
          <div className="overflow-y-auto flex-1 p-2.5 space-y-2.5 no-scrollbar">
            {/* Notificação fixa educativa — Seu link UBT */}
            {showSeuLinkTip && (
              <div
                data-testid="pinned-seu-link-ubt-notification"
                role="button"
                tabIndex={0}
                onClick={handleOpenSeuLinkTip}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleOpenSeuLinkTip();
                  }
                }}
                className="p-3.5 rounded-xl border border-emerald-400/40 bg-gradient-to-br from-emerald-500/15 via-[#0E1528] to-emerald-500/5 text-white transition-all hover:border-emerald-400/70 cursor-pointer space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-7 h-7 rounded-lg bg-emerald-500/20 border border-emerald-400/35 flex items-center justify-center shrink-0">
                      <Link2 size={14} className="text-[#00E676]" />
                    </span>
                    <div className="min-w-0">
                      <span className="inline-block text-[10px] font-bold uppercase tracking-wider text-[#00E676]">
                        Dica fixa da UBT
                      </span>
                      <h4 className="font-display font-bold text-[13px] text-white leading-tight break-words">
                        Conheça o Seu link UBT
                      </h4>
                    </div>
                  </div>
                  <ArrowRight size={15} className="text-[#00E676] shrink-0 mt-1" />
                </div>

                <p className="font-sans text-xs text-zinc-200 leading-relaxed break-words">
                  Este é o seu link pessoal na UBT: quem entrar por ele garante a você um percentual sobre o valor das compras e/ou vendas na plataforma. Personalize seu nome/ID e compartilhe em{" "}
                  <strong className="text-emerald-300">Config &gt; Perfil</strong>.
                </p>

                <div className="flex items-center justify-between text-[11px] font-semibold text-[#00E676]">
                  <span>Abrir em Config &gt; Perfil</span>
                  <ExternalLink size={12} className="shrink-0" />
                </div>

                <div className="pt-2 border-t border-white/10">
                  <button
                    type="button"
                    data-testid="dismiss-seu-link-ubt-tip-btn"
                    disabled={dismissingTip}
                    onClick={handleDismissSeuLinkTip}
                    className="w-full py-2 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-[11px] font-semibold text-zinc-200 hover:text-white transition-colors flex items-center justify-center gap-1.5 text-center leading-snug break-words cursor-pointer"
                  >
                    <CheckCircle2 size={13} className="text-emerald-400 shrink-0" />
                    <span>{SEU_LINK_UBT_TIP_DISMISS_LABEL}</span>
                  </button>
                </div>
              </div>
            )}

            {notifications.length === 0 ? (
              !showSeuLinkTip ? (
                <div className="py-10 text-center text-white/40 font-sans text-xs flex flex-col items-center">
                  <Sparkles size={24} className="text-white/20 mb-2" />
                  <p>Nenhuma notificação no momento.</p>
                  <p className="text-[11px] text-white/30 mt-1">Avisos de coleta e novidades aparecerão aqui!</p>
                </div>
              ) : (
                <div className="py-3 text-center text-white/40 font-sans text-[11px]">
                  Outros avisos e novidades da UBT aparecerão aqui.
                </div>
              )
            ) : (
              notifications.map((n) => (
                <div
                  key={n.id}
                  onClick={() => handleNotificationClick(n)}
                  className={`p-3 rounded-xl border transition-all cursor-pointer relative group ${
                    !n.read_status
                      ? "bg-[#0DB87E]/10 border-[#0DB87E]/30 text-white"
                      : "bg-white/[0.02] border-white/5 text-white/75 hover:bg-white/[0.05]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-display font-bold text-xs text-white min-w-0 break-words">
                      {!n.read_status && (
                        <span className="w-2 h-2 rounded-full bg-[#0DB87E] shrink-0" />
                      )}
                      <span className="break-words">{n.title}</span>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => deleteNotification(n.id, e)}
                      className="opacity-70 sm:opacity-0 sm:group-hover:opacity-100 p-1 text-white/40 hover:text-red-400 transition-opacity shrink-0"
                      title="Excluir"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>

                  <p className="font-sans text-xs text-white/70 mt-1 leading-relaxed break-words">
                    {n.message}
                  </p>

                  <div className="flex items-center justify-between mt-2 pt-1.5 border-t border-white/5 text-[10px] text-white/40 font-mono">
                    <span>
                      {new Date(n.created_at).toLocaleDateString("pt-BR", {
                        day: "2-digit",
                        month: "2-digit",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                    {n.link && (
                      <span className="text-[#0DB87E] flex items-center gap-1 font-sans">
                        Ver detalhes <ExternalLink size={10} />
                      </span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
