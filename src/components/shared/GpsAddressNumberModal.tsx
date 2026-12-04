import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Crosshair, MapPin, X } from "lucide-react";

export interface GpsConfirmedAddress {
  rua: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  fullAddress: string;
}

export interface ParsedReverseAddress {
  rua: string;
  numero: string;
  bairro: string;
  cidade: string;
}

/**
 * Extrai rua, número (se presente), bairro e cidade de um endereço retornado por reverseGeocode.
 */
export function parseGpsReverseAddress(raw: string): ParsedReverseAddress {
  const clean = String(raw || "").trim();
  if (!clean) {
    return { rua: "", numero: "", bairro: "", cidade: "Ubatuba" };
  }

  // Normaliza separadores " - " e " — "
  const segments = clean
    .split(/\s*[—–]\s*|\s+-\s+|,\s*/)
    .map((s) => s.trim())
    .filter(Boolean);

  let rua = segments[0] || "";
  let numero = "";
  let bairro = "";
  let cidade = "Ubatuba";

  let idx = 1;
  if (segments[idx] && /^(\d+[A-Za-z]?|s\/?n)$/i.test(segments[idx])) {
    numero = segments[idx].toUpperCase() === "SN" ? "S/N" : segments[idx];
    idx++;
  }

  const remaining = segments.slice(idx).filter((s) => !/^(SP|Brasil|Brazil|\d{5}-?\d{3})$/i.test(s));
  if (remaining.length >= 2) {
    bairro = remaining[0];
    cidade = remaining[1];
  } else if (remaining.length === 1) {
    if (/ubatuba/i.test(remaining[0])) {
      cidade = remaining[0];
    } else {
      bairro = remaining[0];
    }
  }

  return { rua, numero, bairro, cidade };
}

export function buildFullGpsAddress(params: {
  rua: string;
  numero: string;
  semNumero?: boolean;
  complemento?: string;
  bairro?: string;
  cidade?: string;
}): string {
  const rua = params.rua.trim();
  const numero = params.semNumero ? "S/N" : params.numero.trim();
  const complemento = (params.complemento || "").trim();
  const bairro = (params.bairro || "").trim();
  const cidade = (params.cidade || "Ubatuba").trim();

  const streetPart = [rua, numero].filter(Boolean).join(", ");
  const withComp = complemento ? `${streetPart} (${complemento})` : streetPart;
  const locPart = [bairro, cidade].filter(Boolean).join(", ");

  if (withComp && locPart) return `${withComp} — ${locPart}`;
  return withComp || locPart;
}

export interface GpsAddressNumberModalProps {
  isOpen: boolean;
  initialAddress: string;
  onClose: () => void;
  onConfirm: (result: GpsConfirmedAddress) => void;
}

export function GpsAddressNumberModal({
  isOpen,
  initialAddress,
  onClose,
  onConfirm,
}: GpsAddressNumberModalProps) {
  const [rua, setRua] = useState("");
  const [numero, setNumero] = useState("");
  const [semNumero, setSemNumero] = useState(false);
  const [complemento, setComplemento] = useState("");
  const [bairro, setBairro] = useState("");
  const [cidade, setCidade] = useState("Ubatuba");
  const numeroInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const parsed = parseGpsReverseAddress(initialAddress);
    setRua(parsed.rua);
    const isSn = /^s\/?n$/i.test(parsed.numero);
    setSemNumero(isSn);
    setNumero(isSn ? "" : parsed.numero);
    setComplemento("");
    setBairro(parsed.bairro);
    setCidade(parsed.cidade || "Ubatuba");

    const timer = window.setTimeout(() => {
      numeroInputRef.current?.focus();
    }, 80);
    return () => window.clearTimeout(timer);
  }, [isOpen, initialAddress]);

  if (!isOpen) return null;

  const canConfirm = rua.trim().length > 0 && (semNumero || numero.trim().length > 0);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canConfirm) return;
    const finalNumero = semNumero ? "S/N" : numero.trim();
    const fullAddress = buildFullGpsAddress({
      rua,
      numero: finalNumero,
      semNumero,
      complemento,
      bairro,
      cidade,
    });
    onConfirm({
      rua: rua.trim(),
      numero: finalNumero,
      complemento: complemento.trim(),
      bairro: bairro.trim(),
      cidade: cidade.trim() || "Ubatuba",
      fullAddress,
    });
  };

  const modalContent = (
    <div
      data-testid="gps-address-number-modal"
      className="fixed inset-0 z-[10100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
      style={{ zIndex: 10100 }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="gps-modal-title"
    >
      <div className="w-full max-w-md rounded-3xl bg-[#121215] border border-[#00E676]/40 shadow-2xl overflow-hidden text-zinc-100">
        {/* Header */}
        <div className="px-5 py-4 border-b border-zinc-800 flex items-start justify-between gap-3 bg-[#09090B]/70">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#00E676]/15 border border-[#00E676]/35 flex items-center justify-center shrink-0 text-[#00E676]">
              <Crosshair className="w-4 h-4" />
            </div>
            <div>
              <h2
                id="gps-modal-title"
                className="font-display text-base font-extrabold text-white m-0"
              >
                A rua identificada está correta?
              </h2>
              <p className="text-[11px] text-zinc-400 mt-0.5 mb-0">
                Confirme ou corrija a rua e informe o número exato do local.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar confirmação de endereço"
            className="p-1.5 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <label
              htmlFor="gps-rua"
              className="block text-[11px] uppercase tracking-wider font-bold text-zinc-400 mb-1.5"
            >
              Rua / Logradouro *
            </label>
            <div className="flex items-center gap-2 rounded-xl bg-[#09090B] border border-zinc-800 focus-within:border-[#00E676] px-3 h-11">
              <MapPin className="w-4 h-4 text-[#00E676] shrink-0" />
              <input
                id="gps-rua"
                data-testid="gps-modal-rua-input"
                type="text"
                required
                value={rua}
                onChange={(e) => setRua(e.target.value)}
                placeholder="Nome da rua ou avenida"
                className="flex-1 min-w-0 bg-transparent border-0 outline-none text-sm text-white placeholder-zinc-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <span className="block text-[10px] uppercase tracking-wider font-bold text-zinc-500 mb-1">
                Bairro
              </span>
              <div className="h-9 px-3 rounded-xl bg-[#09090B]/70 border border-zinc-800/80 flex items-center text-xs text-zinc-300 truncate">
                {bairro || "Ubatuba"}
              </div>
            </div>
            <div>
              <span className="block text-[10px] uppercase tracking-wider font-bold text-zinc-500 mb-1">
                Cidade
              </span>
              <div className="h-9 px-3 rounded-xl bg-[#09090B]/70 border border-zinc-800/80 flex items-center text-xs text-zinc-300 truncate">
                {cidade || "Ubatuba"}
              </div>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="gps-numero"
                className="text-[11px] uppercase tracking-wider font-bold text-[#00E676]"
              >
                Número *
              </label>
              <label className="inline-flex items-center gap-1.5 text-xs text-zinc-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  data-testid="gps-modal-sn-checkbox"
                  checked={semNumero}
                  onChange={(e) => {
                    setSemNumero(e.target.checked);
                    if (e.target.checked) setNumero("");
                  }}
                  className="accent-[#00E676] w-3.5 h-3.5 rounded cursor-pointer"
                />
                <span>Sem número (S/N)</span>
              </label>
            </div>
            <input
              ref={numeroInputRef}
              id="gps-numero"
              data-testid="gps-modal-numero-input"
              type="text"
              inputMode="text"
              disabled={semNumero}
              value={semNumero ? "S/N" : numero}
              onChange={(e) => setNumero(e.target.value)}
              placeholder="Ex.: 123, 45B"
              className="w-full h-11 rounded-xl bg-[#09090B] border-2 border-[#00E676]/60 focus:border-[#00E676] px-3.5 text-base font-bold text-white placeholder-zinc-600 outline-none disabled:opacity-55"
            />
          </div>

          <div>
            <label
              htmlFor="gps-complemento"
              className="block text-[11px] uppercase tracking-wider font-bold text-zinc-400 mb-1.5"
            >
              Complemento / Ponto de referência (opcional)
            </label>
            <input
              id="gps-complemento"
              data-testid="gps-modal-complemento-input"
              type="text"
              value={complemento}
              onChange={(e) => setComplemento(e.target.value)}
              placeholder="Ex.: Portão preto, fundos, apto 12"
              className="w-full h-10 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] px-3 text-sm text-zinc-100 placeholder-zinc-600 outline-none"
            />
          </div>

          <div className="pt-2 flex items-center gap-2.5 border-t border-zinc-800">
            <button
              type="button"
              onClick={onClose}
              className="h-11 px-4 rounded-xl bg-[#09090B] border border-zinc-700 text-zinc-300 hover:bg-zinc-800 text-xs font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              data-testid="gps-modal-confirm-btn"
              disabled={!canConfirm}
              className="flex-1 h-11 px-4 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] font-display text-xs font-extrabold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 border-0"
            >
              <Check className="w-4 h-4 stroke-[3]" />
              <span>Confirmar endereço</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  if (typeof document !== "undefined") {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
}

export default GpsAddressNumberModal;
