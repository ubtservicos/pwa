import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

export type DiaristaSenderRole = "tomador" | "diarista";

export interface DiaristaQuickMessage {
  id: string;
  agendamento_id: string;
  sender_id: string;
  sender_role: DiaristaSenderRole;
  message_text: string;
  created_at: string;
}

export const DIARISTA_PRESET_MESSAGES: Record<DiaristaSenderRole, string[]> = {
  tomador: [
    "O portão estará aberto no horário combinado",
    "Temos pets em casa, pode ficar tranquila",
    "Os produtos de limpeza já estão separados aqui",
    "Qual seu horário estimado de chegada?",
  ],
  diarista: [
    "Estou a caminho do endereço combinado!",
    "Cheguei no local, pode liberar a entrada?",
    "Serviço em andamento, tudo correndo bem",
    "Serviço finalizado! Aguardando pagamento pelo app",
  ],
};

interface UseDiaristaQuickMessagesOptions {
  agendamentoId?: string | null;
  senderId?: string | null;
  senderRole: DiaristaSenderRole;
  enabled?: boolean;
}

export function useDiaristaQuickMessages({
  agendamentoId,
  senderId,
  senderRole,
  enabled = true,
}: UseDiaristaQuickMessagesOptions) {
  const [messages, setMessages] = useState<DiaristaQuickMessage[]>([]);
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(false);

  const loadMessages = useCallback(async () => {
    if (!agendamentoId || !enabled) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("diarista_mensagens")
        .select("id, agendamento_id, sender_id, sender_role, message_text, created_at")
        .eq("agendamento_id", agendamentoId)
        .order("created_at", { ascending: true });
      if (!error && Array.isArray(data)) {
        setMessages(data as DiaristaQuickMessage[]);
      }
    } finally {
      setLoading(false);
    }
  }, [agendamentoId, enabled]);

  useEffect(() => {
    if (!agendamentoId || !enabled) {
      setMessages([]);
      return;
    }

    loadMessages();

    const channel = supabase
      .channel(`diarista-msg-${agendamentoId}-${senderRole}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "diarista_mensagens",
          filter: `agendamento_id=eq.${agendamentoId}`,
        },
        (payload) => {
          const next = payload.new as DiaristaQuickMessage;
          if (!next?.id) return;
          setMessages((prev) => (prev.some((m) => m.id === next.id) ? prev : [...prev, next]));
        },
      )
      .subscribe();

    const pollId = window.setInterval(loadMessages, 6000);

    return () => {
      window.clearInterval(pollId);
      supabase.removeChannel(channel);
    };
  }, [agendamentoId, senderRole, enabled, loadMessages]);

  const sendMessage = useCallback(
    async (text: string): Promise<{ ok: boolean; error?: string }> => {
      const trimmed = text.trim();
      if (!trimmed || !agendamentoId || !senderId) {
        return { ok: false, error: "Mensagem ou agendamento inválido." };
      }
      setSending(true);
      try {
        const { data, error } = await supabase
          .from("diarista_mensagens")
          .insert({
            agendamento_id: agendamentoId,
            sender_id: senderId,
            sender_role: senderRole,
            message_text: trimmed.slice(0, 280),
          })
          .select("id, agendamento_id, sender_id, sender_role, message_text, created_at")
          .single();

        if (error) {
          return { ok: false, error: error.message };
        }
        if (data) {
          const inserted = data as DiaristaQuickMessage;
          setMessages((prev) =>
            prev.some((m) => m.id === inserted.id) ? prev : [...prev, inserted],
          );
        }
        return { ok: true };
      } finally {
        setSending(false);
      }
    },
    [agendamentoId, senderId, senderRole],
  );

  return {
    messages,
    loading,
    sending,
    sendMessage,
    presets: DIARISTA_PRESET_MESSAGES[senderRole],
  };
}
