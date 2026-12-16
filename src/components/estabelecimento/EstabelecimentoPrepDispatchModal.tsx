import { useMemo, useState } from "react";
import {
  Bike,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  MessageCircle,
  Printer,
  Store,
  Truck,
  UserCheck,
  X,
} from "lucide-react";
import { toast } from "sonner";

/** Feature flag obrigatória: oculta temporariamente o CTA "Chamar Mototaxista UBT" */
export const SHOW_MOTOTAXI_DISPATCH_CTA = false;

export interface PrepModalPizzaItem {
  id: string;
  tipo_item?: string;
  tamanho?: string | null;
  is_meio_a_meio?: boolean;
  sabor_1_nome?: string | null;
  sabor_2_nome?: string | null;
  borda_nome?: string | null;
  quantidade: number;
  subtotal?: number;
}

export interface PrepModalAdegaItem {
  id: string;
  nome_snapshot: string;
  quantidade: number;
  temperatura?: "gelada" | "natural" | null;
}

export interface PrepModalOrder {
  id: string;
  modalidade: string;
  endereco_entrega: string | null;
  observacoes?: string | null;
  subtotal: number;
  taxa_entrega: number;
  total: number;
  status: string;
  payment_status: string;
  created_at: string;
  previsao_retirada_minutos?: number | null;
  previsao_retirada_em?: string | null;
  entregador_user_id?: string | null;
  entregador_nome?: string | null;
  pizza_pedido_itens?: PrepModalPizzaItem[];
  adega_pedido_itens?: PrepModalAdegaItem[];
}

export interface PrepModalDriver {
  vinculo_id: string;
  entregador_user_id: string;
  entregador_nome: string;
  entregador_telefone?: string;
  is_online_shift: boolean;
}

export interface EstabelecimentoPrepDispatchModalProps {
  open: boolean;
  order: PrepModalOrder | null;
  storeName: string;
  onlineDrivers: PrepModalDriver[];
  submitting: boolean;
  onClose: () => void;
  onConfirmStep1StartPrep: (order: PrepModalOrder) => Promise<boolean>;
  onConfirmPickupEstimate: (order: PrepModalOrder, totalMinutes: number) => Promise<void>;
  onSelectDeliveryDriver: (order: PrepModalOrder, driverUserId: string) => Promise<void>;
  onOwnStoreDelivery: (order: PrepModalOrder) => Promise<void>;
}

function formatBRL(value: number): string {
  return Number(value || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function formatItemLines(order: PrepModalOrder): string[] {
  const lines: string[] = [];
  if (Array.isArray(order.pizza_pedido_itens) && order.pizza_pedido_itens.length > 0) {
    for (const it of order.pizza_pedido_itens) {
      const sabor =
        it.is_meio_a_meio && it.sabor_2_nome
          ? `1/2 ${it.sabor_1_nome || ""} + 1/2 ${it.sabor_2_nome}`
          : it.sabor_1_nome || it.tipo_item || "Item";
      const tam = it.tamanho ? ` (${it.tamanho.toUpperCase()})` : "";
      const borda = it.borda_nome ? ` · Borda: ${it.borda_nome}` : "";
      lines.push(`${it.quantidade}x ${sabor}${tam}${borda}`);
    }
  }
  if (Array.isArray(order.adega_pedido_itens) && order.adega_pedido_itens.length > 0) {
    for (const it of order.adega_pedido_itens) {
      const temp =
        it.temperatura === "gelada"
          ? " [Gelada]"
          : it.temperatura === "natural"
            ? " [Natural]"
            : "";
      lines.push(`${it.quantidade}x ${it.nome_snapshot}${temp}`);
    }
  }
  return lines;
}

export function EstabelecimentoPrepDispatchModal({
  open,
  order,
  storeName,
  onlineDrivers,
  submitting,
  onClose,
  onConfirmStep1StartPrep,
  onConfirmPickupEstimate,
  onSelectDeliveryDriver,
  onOwnStoreDelivery,
}: EstabelecimentoPrepDispatchModalProps) {
  const [step, setStep] = useState<1 | 2>(1);
  const [hours, setHours] = useState("0");
  const [minutes, setMinutes] = useState("30");

  const isDelivery = useMemo(
    () => order?.modalidade === "entrega" || order?.modalidade === "delivery",
    [order?.modalidade],
  );

  if (!open || !order) return null;

  const shortCode = order.id.slice(0, 8).toUpperCase();
  const itemLines = formatItemLines(order);

  const buildWhatsAppUrl = () => {
    const textLines = [
      `*COMANDA #${shortCode} — ${storeName}*`,
      `Modalidade: ${isDelivery ? "Entrega" : "Retirada no balcão"}`,
      `Horário: ${new Date(order.created_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`,
      "",
      "*ITENS:*",
      ...(itemLines.length > 0 ? itemLines.map((l) => `• ${l}`) : ["• Pedido confirmado na UBT"]),
      ...(order.observacoes ? ["", `*Obs:* ${order.observacoes}`] : []),
      ...(isDelivery && order.endereco_entrega ? ["", `*Endereço:* ${order.endereco_entrega}`] : []),
      "",
      `Total: ${formatBRL(order.total)} (PAGO)`,
    ];
    return `https://wa.me/?text=${encodeURIComponent(textLines.join("\n"))}`;
  };

  const handlePrintComanda = () => {
    const hasThermalApi =
      typeof navigator !== "undefined" &&
      Boolean((navigator as any).bluetooth || (navigator as any).usb);
    if (hasThermalApi) {
      toast.info("Impressão térmica 58mm/80mm pronta — abrindo diálogo de impressão.");
    }
    try {
      window.print();
    } catch {
      toast.error("Não foi possível acionar a impressão neste dispositivo.");
    }
  };

  const handleAdvanceToStep2 = async () => {
    const ok = await onConfirmStep1StartPrep(order);
    if (ok) {
      setStep(2);
    }
  };

  const applyQuickMinutes = (totalMin: number) => {
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    setHours(String(h));
    setMinutes(String(m));
  };

  const computedTotalMinutes = Math.max(
    5,
    (Math.max(0, parseInt(hours || "0", 10) || 0) * 60) +
      Math.max(0, parseInt(minutes || "0", 10) || 0),
  );

  return (
    <div
      data-testid="estab-prep-dispatch-modal"
      className="fixed inset-0 z-[2100] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) {
          setStep(1);
          onClose();
        }
      }}
    >
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          [data-testid="estab-printable-comanda"], [data-testid="estab-printable-comanda"] * {
            visibility: visible !important;
            color: #000 !important;
            background: #fff !important;
          }
          [data-testid="estab-printable-comanda"] {
            position: fixed !important;
            left: 0; top: 0; width: 80mm; max-width: 80mm; padding: 8px;
            font-family: monospace; font-size: 12px;
          }
        }
      `}</style>

      <div className="w-full sm:max-w-md max-h-[90dvh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl bg-[#121215] border border-zinc-800 shadow-2xl">
        {/* Header fixo */}
        <div className="px-5 pt-4 pb-3 border-b border-zinc-800/90 flex items-center justify-between gap-2 shrink-0">
          <div>
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#00E676]">
              Etapa {step} de 2
            </span>
            <h3 className="font-display text-base font-extrabold text-white m-0">
              {step === 1
                ? `Comanda #${shortCode}`
                : isDelivery
                  ? "Despachar Entrega"
                  : "Previsão de Retirada"}
            </h3>
          </div>
          <button
            type="button"
            aria-label="Fechar modal"
            disabled={submitting}
            onClick={() => {
              setStep(1);
              onClose();
            }}
            className="w-9 h-9 rounded-xl bg-zinc-900 border border-zinc-700 text-zinc-300 flex items-center justify-center cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Corpo rolável */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {step === 1 ? (
            <>
              <div
                data-testid="estab-printable-comanda"
                className="rounded-2xl bg-[#09090B] border border-zinc-800 p-4 space-y-3"
              >
                <div className="flex items-center justify-between text-xs border-b border-zinc-800 pb-2">
                  <span className="font-bold text-white">{storeName}</span>
                  <span className="px-2 py-0.5 rounded-full bg-[#00E676]/15 border border-[#00E676]/35 text-[10px] font-extrabold text-[#00E676]">
                    {isDelivery ? "ENTREGA" : "RETIRADA"}
                  </span>
                </div>

                <div className="space-y-1.5">
                  <p className="text-[11px] font-bold uppercase text-zinc-400 m-0">
                    Itens do Pedido #{shortCode}
                  </p>
                  {itemLines.length > 0 ? (
                    <ul className="m-0 pl-4 space-y-1 text-xs text-zinc-100">
                      {itemLines.map((line, idx) => (
                        <li key={idx}>{line}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-zinc-300 m-0">
                      Pedido pago pronto para conferência na cozinha.
                    </p>
                  )}
                </div>

                {order.observacoes && (
                  <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 px-3 py-2 text-xs text-amber-200">
                    <strong className="text-amber-300">Observações:</strong> {order.observacoes}
                  </div>
                )}

                {isDelivery && order.endereco_entrega && (
                  <div className="flex items-start gap-2 text-xs text-zinc-300 pt-1">
                    <MapPin size={14} className="text-[#00E676] shrink-0 mt-0.5" />
                    <span>{order.endereco_entrega}</span>
                  </div>
                )}

                <div className="border-t border-zinc-800 pt-2 flex items-center justify-between text-xs">
                  <span className="text-zinc-400">Total (PAGO)</span>
                  <span className="font-display text-sm font-extrabold text-[#00E676]">
                    {formatBRL(order.total)}
                  </span>
                </div>
              </div>

              {/* Ações de Comanda: WhatsApp + Imprimir */}
              <div className="grid grid-cols-2 gap-2">
                <a
                  href={buildWhatsAppUrl()}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="estab-comanda-whatsapp-btn"
                  className="h-10 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 no-underline"
                >
                  <MessageCircle size={15} />
                  <span>Enviar WhatsApp</span>
                </a>
                <button
                  type="button"
                  data-testid="estab-comanda-print-btn"
                  onClick={handlePrintComanda}
                  className="h-10 px-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-100 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Printer size={15} className="text-[#00E676]" />
                  <span>Imprimir Comanda</span>
                </button>
              </div>
            </>
          ) : !isDelivery ? (
            /* ETAPA 2 — RETIRADA */
            <div data-testid="estab-prep-step2-retirada" className="space-y-4">
              <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-white">
                  <Clock size={15} className="text-[#00E676]" />
                  <span>Em quanto tempo estará pronto para retirada?</span>
                </div>

                <div className="flex flex-wrap gap-2">
                  {[
                    { label: "15 min", total: 15 },
                    { label: "25 min", total: 25 },
                    { label: "35 min", total: 35 },
                    { label: "45 min", total: 45 },
                    { label: "1h", total: 60 },
                  ].map((chip) => (
                    <button
                      key={chip.total}
                      type="button"
                      data-testid={`estab-retirada-chip-${chip.total}`}
                      onClick={() => applyQuickMinutes(chip.total)}
                      className={`h-8 px-3 rounded-full text-xs font-bold border cursor-pointer ${
                        computedTotalMinutes === chip.total
                          ? "bg-[#00E676] text-[#09090B] border-[#00E676]"
                          : "bg-[#121215] text-zinc-300 border-zinc-700"
                      }`}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <label className="space-y-1 block">
                    <span className="text-[11px] font-bold uppercase text-zinc-400">Horas</span>
                    <input
                      type="number"
                      min={0}
                      max={6}
                      data-testid="estab-retirada-hours-input"
                      value={hours}
                      onChange={(e) => setHours(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl bg-[#121215] border border-zinc-700 text-sm font-mono text-white outline-none focus:border-[#00E676]"
                    />
                  </label>
                  <label className="space-y-1 block">
                    <span className="text-[11px] font-bold uppercase text-zinc-400">Minutos</span>
                    <input
                      type="number"
                      min={0}
                      max={59}
                      data-testid="estab-retirada-minutes-input"
                      value={minutes}
                      onChange={(e) => setMinutes(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl bg-[#121215] border border-zinc-700 text-sm font-mono text-white outline-none focus:border-[#00E676]"
                    />
                  </label>
                </div>

                <p className="text-[11px] text-zinc-400 m-0">
                  O cliente verá em tempo real:{" "}
                  <strong className="text-[#00E676]">
                    Previsão de retirada em ~{computedTotalMinutes} min
                  </strong>
                  .
                </p>
              </div>
            </div>
          ) : (
            /* ETAPA 2 — ENTREGA */
            <div data-testid="estab-prep-step2-entrega" className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-white flex items-center gap-1.5">
                  <Truck size={15} className="text-[#00E676]" />
                  Selecione o Entregador Disponível
                </span>
                <span className="text-[11px] font-mono font-bold text-[#00E676]">
                  Frete {formatBRL(order.taxa_entrega)}
                </span>
              </div>

              {onlineDrivers.length > 0 ? (
                <div className="space-y-2">
                  {onlineDrivers.map((d) => (
                    <button
                      key={d.entregador_user_id}
                      type="button"
                      disabled={submitting}
                      data-testid={`estab-modal-driver-pick-${d.entregador_user_id}`}
                      onClick={() => void onSelectDeliveryDriver(order, d.entregador_user_id)}
                      className="w-full rounded-2xl bg-[#09090B] hover:bg-zinc-900 border border-zinc-800 hover:border-[#00E676]/60 p-3.5 flex items-center justify-between gap-3 text-left cursor-pointer disabled:opacity-50"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-[#00E676]/15 border border-[#00E676]/35 text-[#00E676] flex items-center justify-center shrink-0">
                          <UserCheck size={16} />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white m-0 truncate">
                            {d.entregador_nome}
                          </p>
                          <p className="text-[11px] text-[#00E676] m-0">Online agora · Tocar para enviar</p>
                        </div>
                      </div>
                      <span className="px-2.5 py-1 rounded-lg bg-[#00E676] text-[#09090B] text-[11px] font-extrabold shrink-0">
                        Enviar
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="rounded-2xl bg-[#09090B] border border-dashed border-zinc-700 p-4 text-center space-y-1">
                  <p className="text-xs font-bold text-zinc-200 m-0">
                    Nenhum entregador próprio online agora
                  </p>
                  <p className="text-[11px] text-zinc-400 m-0">
                    Você pode seguir com entrega própria da loja abaixo.
                  </p>
                </div>
              )}

              <button
                type="button"
                disabled={submitting}
                data-testid="estab-modal-own-delivery-btn"
                onClick={() => void onOwnStoreDelivery(order)}
                className="w-full h-10 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-bold text-zinc-100 inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Store size={14} className="text-[#00E676]" />
                <span>Entrega Própria da Loja (Sem Entregador Vinculado)</span>
              </button>

              {SHOW_MOTOTAXI_DISPATCH_CTA && (
                <button
                  type="button"
                  data-testid="estab-modal-mototaxi-btn"
                  className="w-full h-10 px-4 rounded-xl bg-[#121215] border border-[#00E676]/45 text-[#00E676] text-xs font-bold inline-flex items-center justify-center gap-1.5"
                >
                  <Bike size={14} />
                  <span>Chamar Mototaxista UBT</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Rodapé fixo */}
        <div className="px-5 py-3.5 border-t border-zinc-800/90 bg-[#09090B]/80 shrink-0 flex gap-2">
          {step === 1 ? (
            <button
              type="button"
              disabled={submitting}
              data-testid="estab-prep-step1-next-btn"
              onClick={() => void handleAdvanceToStep2()}
              className="w-full h-11 px-4 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <CheckCircle2 size={15} />
              )}
              <span>Iniciar Preparo &amp; Avançar (Etapa 2)</span>
            </button>
          ) : !isDelivery ? (
            <>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setStep(1)}
                className="h-11 px-4 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-bold text-zinc-200 cursor-pointer"
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={submitting}
                data-testid="estab-prep-confirm-retirada-btn"
                onClick={() => void onConfirmPickupEstimate(order, computedTotalMinutes)}
                className="flex-1 h-11 px-4 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <CheckCircle2 size={15} />
                )}
                <span>Confirmar Previsão &amp; Mover p/ Prontas</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={submitting}
              onClick={() => setStep(1)}
              className="w-full h-10 px-4 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-bold text-zinc-200 cursor-pointer"
            >
              Voltar à Comanda
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default EstabelecimentoPrepDispatchModal;
