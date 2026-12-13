import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import {
  markPizzaInstructionsSeenInSession,
  readPizzaInstructionsSeenInSession,
  shouldAutoOpenPizzaInstructions,
} from "@/lib/pizzaInstructionsPolicy";

export interface UsePizzaInstructionsModalResult {
  isOpen: boolean;
  openedAutomatically: boolean;
  orderCount: number | null;
  loading: boolean;
  openModal: () => void;
  closeModal: () => void;
}

export function usePizzaInstructionsModal(
  explicitUserId?: string | null,
): UsePizzaInstructionsModalResult {
  const currentUser = useCurrentUser();
  const effectiveUserId =
    explicitUserId !== undefined ? explicitUserId : currentUser?.uid ?? null;
  const userLoading = explicitUserId === undefined && Boolean(currentUser?.isLoading);

  const [isOpen, setIsOpen] = useState(false);
  const [openedAutomatically, setOpenedAutomatically] = useState(false);
  const [orderCount, setOrderCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (userLoading) return;

    let cancelled = false;

    const evaluateAutoOpen = async () => {
      setLoading(true);
      try {
        const alreadySeen = readPizzaInstructionsSeenInSession(effectiveUserId);
        let resolvedCount = 0;

        if (effectiveUserId && typeof supabase?.from === "function") {
          try {
            let query: any = supabase
              .from("pizza_pedidos")
              .select("id", { count: "exact", head: true })
              .eq("tomador_id", effectiveUserId);

            if (typeof query?.neq === "function") {
              query = query.neq("status", "cancelled");
            }

            const result = await query;
            if (!result?.error) {
              if (typeof result?.count === "number" && Number.isFinite(result.count)) {
                resolvedCount = Math.max(0, result.count);
              } else if (Array.isArray(result?.data)) {
                resolvedCount = result.data.length;
              }
            }
          } catch {
            resolvedCount = 0;
          }
        }

        if (cancelled) return;
        setOrderCount(resolvedCount);

        if (shouldAutoOpenPizzaInstructions(resolvedCount, alreadySeen)) {
          markPizzaInstructionsSeenInSession(effectiveUserId);
          setOpenedAutomatically(true);
          setIsOpen(true);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void evaluateAutoOpen();

    return () => {
      cancelled = true;
    };
  }, [effectiveUserId, userLoading]);

  const openModal = useCallback(() => {
    setOpenedAutomatically(false);
    setIsOpen(true);
  }, []);

  const closeModal = useCallback(() => {
    markPizzaInstructionsSeenInSession(effectiveUserId);
    setIsOpen(false);
  }, [effectiveUserId]);

  return {
    isOpen,
    openedAutomatically,
    orderCount,
    loading,
    openModal,
    closeModal,
  };
}

export default usePizzaInstructionsModal;
