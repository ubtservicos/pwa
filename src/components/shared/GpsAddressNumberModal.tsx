import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, Check, Crosshair, Loader2, MapPin, Search, X } from "lucide-react";
import {
  isKnownCityName,
  isKnownUbatubaBairroName,
  lookupAddressByCep,
  normalizeAddressToken as normalizeAddress,
} from "@/lib/addressParser";

export interface GpsConfirmedAddress {
  rua: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  cep?: string;
  fullAddress: string;
}

export interface ParsedReverseAddress {
  rua: string;
  numero: string;
  bairro: string;
  cidade: string;
  cep?: string;
}

/**
 * Extrai rua, número (se presente), bairro, cidade e CEP de um endereço retornado por reverseGeocode.
 * Regra estrita anti-deslocamento:
 * - JAMAIS promove bairro (ex.: "Estufa II") para `rua`;
 * - JAMAIS promove cidade (ex.: "Ubatuba") para `bairro` ou `rua`.
 */
export function parseGpsReverseAddress(raw: string): ParsedReverseAddress {
  let clean = String(raw || "").trim();
  if (!clean) {
    return { rua: "", numero: "", bairro: "", cidade: "Ubatuba", cep: "" };
  }

  // Extrai CEP embutido (ex.: "(CEP 11680-000)") e remove coordenadas "(-23.45556, -45.07732)"
  let cep = "";
  const cepMatch = clean.match(/CEP\s*:?\s*(\d{5}-?\d{3})/i) || clean.match(/\b(\d{5}-\d{3})\b/);
  if (cepMatch) {
    const digits = cepMatch[1].replace(/\D/g, "");
    cep = digits.length === 8 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : cepMatch[1];
  }
  clean = clean
    .replace(/\(\s*-?\d+\.\d+\s*,\s*-?\d+\.\d+\s*\)/g, "")
    .replace(/\(\s*CEP\s*:?\s*\d{5}-?\d{3}\s*\)/gi, "")
    .replace(/^bairro\s*:\s*/i, "")
    .trim();

  // Se sobrou apenas coordenada crua "-23.45556, -45.07732"
  if (/^-?\d+\.\d+\s*,\s*-?\d+\.\d+$/.test(clean)) {
    return { rua: "", numero: "", bairro: "", cidade: "Ubatuba", cep };
  }

  // Normaliza separadores " - " e " — "
  const segments = clean
    .split(/\s*[—–]\s*|\s+-\s+|,\s*/)
    .map((s) => s.trim())
    .filter((s) => Boolean(s) && !/^(SP|Brasil|Brazil|\d{5}-?\d{3})$/i.test(s));

  if (segments.length === 0) {
    return { rua: "", numero: "", bairro: "", cidade: "Ubatuba", cep };
  }

  let rua = "";
  let numero = "";
  let bairro = "";
  let cidade = "Ubatuba";

  const first = segments[0];
  const firstIsCity = isKnownCityName(first);
  const firstIsBairroOnly = isKnownUbatubaBairroName(first);

  if (firstIsCity) {
    cidade = first;
  } else if (firstIsBairroOnly) {
    // Ex.: "Estufa II, Ubatuba - SP" -> bairro = "Estufa II", rua = ""
    bairro = first;
    const rest = segments.slice(1);
    const foundCity = rest.find((s) => isKnownCityName(s));
    if (foundCity) cidade = foundCity;
  } else {
    rua = first;
    let idx = 1;
    if (segments[idx] && /^(\d+[A-Za-z]?|s\/?n)$/i.test(segments[idx])) {
      numero = segments[idx].toUpperCase() === "SN" ? "S/N" : segments[idx];
      idx++;
    }

    const remaining = segments.slice(idx);
    if (remaining.length >= 2) {
      const candidateBairro = remaining[0];
      const candidateCidade = remaining[1];
      if (!isKnownCityName(candidateBairro)) {
        bairro = candidateBairro;
      }
      cidade = candidateCidade || "Ubatuba";
    } else if (remaining.length === 1) {
      if (isKnownCityName(remaining[0])) {
        cidade = remaining[0];
      } else {
        bairro = remaining[0];
      }
    }
  }

  // Garantia final anti-deslocamento
  if (bairro && (normalizeAddress(bairro) === normalizeAddress(cidade) || isKnownCityName(bairro))) {
    bairro = "";
  }
  if (
    rua &&
    (isKnownCityName(rua) ||
      isKnownUbatubaBairroName(rua) ||
      (bairro && normalizeAddress(rua) === normalizeAddress(bairro)) ||
      normalizeAddress(rua) === normalizeAddress(cidade))
  ) {
    rua = "";
  }

  return { rua, numero, bairro, cidade: cidade || "Ubatuba", cep };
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
  const rawBairro = (params.bairro || "").trim();
  const cidade = (params.cidade || "Ubatuba").trim();
  const bairro =
    rawBairro && normalizeAddress(rawBairro) !== normalizeAddress(cidade) ? rawBairro : "";

  const streetPart = [rua, numero].filter(Boolean).join(", ");
  const withComp = complemento ? `${streetPart} (${complemento})` : streetPart;
  const locPart = [bairro, cidade].filter(Boolean).join(", ");

  if (withComp && locPart) return `${withComp} — ${locPart}`;
  return withComp || locPart;
}

export function validateConfirmedStreet(rua: string, bairro: string, cidade: string): string | null {
  const cleanRua = rua.trim();
  if (!cleanRua) {
    return "Informe o nome exato da rua ou busque pelo CEP.";
  }
  const normRua = normalizeAddress(cleanRua);
  if (isKnownCityName(cleanRua) || (cidade.trim() && normRua === normalizeAddress(cidade))) {
    return "O campo Rua não pode conter apenas o nome da cidade.";
  }
  if (
    isKnownUbatubaBairroName(cleanRua) ||
    (bairro.trim() && normRua === normalizeAddress(bairro))
  ) {
    return "Informe o nome da rua/logradouro, não apenas o bairro.";
  }
  return null;
}

function formatCepInput(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}

export interface GpsAddressNumberModalProps {
  isOpen: boolean;
  initialAddress: string;
  onClose: () => void;
  onConfirm: (result: GpsConfirmedAddress) => void;
  onRequestGps?: () => void;
  gpsLoading?: boolean;
}

export function GpsAddressNumberModal({
  isOpen,
  initialAddress,
  onClose,
  onConfirm,
  onRequestGps,
  gpsLoading = false,
}: GpsAddressNumberModalProps) {
  const [cep, setCep] = useState("");
  const [cepLoading, setCepLoading] = useState(false);
  const [cepFeedback, setCepFeedback] = useState<string | null>(null);
  const [cepError, setCepError] = useState<string | null>(null);

  const [rua, setRua] = useState("");
  const [numero, setNumero] = useState("");
  const [semNumero, setSemNumero] = useState(false);
  const [complemento, setComplemento] = useState("");
  const [bairro, setBairro] = useState("");
  const [cidade, setCidade] = useState("Ubatuba");
  const [missingStreetFromGps, setMissingStreetFromGps] = useState(false);

  const ruaInputRef = useRef<HTMLInputElement | null>(null);
  const numeroInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const parsed = parseGpsReverseAddress(initialAddress);
    setCep(parsed.cep ? formatCepInput(parsed.cep) : "");
    setCepFeedback(null);
    setCepError(null);
    setRua(parsed.rua);
    const isSn = /^s\/?n$/i.test(parsed.numero);
    setSemNumero(isSn);
    setNumero(isSn ? "" : parsed.numero);
    setComplemento("");
    setBairro(parsed.bairro);
    setCidade(parsed.cidade || "Ubatuba");
    const streetMissing = !parsed.rua;
    setMissingStreetFromGps(streetMissing);

    const timer = window.setTimeout(() => {
      if (streetMissing) {
        ruaInputRef.current?.focus();
      } else {
        numeroInputRef.current?.focus();
      }
    }, 80);
    return () => window.clearTimeout(timer);
  }, [isOpen, initialAddress]);

  const handleLookupCep = async (rawValue?: string) => {
    const targetCep = (rawValue ?? cep).replace(/\D/g, "");
    if (targetCep.length !== 8) {
      setCepError("Digite um CEP completo com 8 dígitos.");
      setCepFeedback(null);
      return;
    }
    setCepLoading(true);
    setCepError(null);
    setCepFeedback(null);
    try {
      const result = await lookupAddressByCep(targetCep);
      if (!result) {
        setCepError("CEP não encontrado. Preencha a rua manualmente.");
        ruaInputRef.current?.focus();
        return;
      }
      if (result.rua) {
        setRua(result.rua);
        setMissingStreetFromGps(false);
      }
      if (result.bairro) setBairro(result.bairro);
      if (result.cidade) setCidade(result.cidade);
      setCep(formatCepInput(result.cep || targetCep));
      setCepFeedback(
        result.rua
          ? `Endereço encontrado: ${result.rua}${result.bairro ? ` — ${result.bairro}` : ""}`
          : "CEP geral da cidade encontrado. Digite o nome da sua rua abaixo.",
      );
      window.setTimeout(() => {
        if (result.rua) {
          numeroInputRef.current?.focus();
        } else {
          ruaInputRef.current?.focus();
        }
      }, 60);
    } catch {
      setCepError("Serviço de CEP indisponível no momento. Preencha a rua manualmente.");
    } finally {
      setCepLoading(false);
    }
  };

  if (!isOpen) return null;

  const streetValidationError = validateConfirmedStreet(rua, bairro, cidade);
  const canConfirm = !streetValidationError && (semNumero || numero.trim().length > 0);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canConfirm) return;
    const finalNumero = semNumero ? "S/N" : numero.trim();
    const cleanBairro =
      bairro.trim() && normalizeAddress(bairro) !== normalizeAddress(cidade) ? bairro.trim() : "";
    const fullAddress = buildFullGpsAddress({
      rua,
      numero: finalNumero,
      semNumero,
      complemento,
      bairro: cleanBairro,
      cidade,
    });
    onConfirm({
      rua: rua.trim(),
      numero: finalNumero,
      complemento: complemento.trim(),
      bairro: cleanBairro,
      cidade: cidade.trim() || "Ubatuba",
      cep: cep.trim() || undefined,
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
      <div className="w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-3xl bg-[#121215] border border-[#00E676]/40 shadow-2xl text-zinc-100">
        {/* Header */}
        <div className="px-5 py-4 border-b border-zinc-800 flex items-start justify-between gap-3 bg-[#09090B]/70 sticky top-0 z-10">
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
                Busque pelo CEP ou confirme a rua exata e o número do local.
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
          {/* Botão GPS Chamativo de largura total */}
          {onRequestGps && (
            <button
              type="button"
              data-testid="gps-modal-use-gps-btn"
              disabled={gpsLoading}
              onClick={onRequestGps}
              className="w-full p-3.5 rounded-2xl border border-emerald-400/60 bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-50 text-left flex items-center gap-3 cursor-pointer transition"
            >
              <div className="w-9 h-9 rounded-xl bg-emerald-400 text-zinc-950 flex items-center justify-center shrink-0">
                {gpsLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Crosshair className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-extrabold text-emerald-300 m-0">
                  📍 Usar meu GPS para preencher a rua exata
                </p>
                <p className="text-[11px] text-zinc-300 m-0 mt-0.5">
                  Identificamos sua rua automaticamente — você só digita o número
                </p>
              </div>
            </button>
          )}

          {/* Busca rápida por CEP (ViaCEP) */}
          <div className="rounded-2xl bg-[#09090B]/80 border border-zinc-800 p-3 space-y-2">
            <label
              htmlFor="gps-cep"
              className="block text-[10px] uppercase tracking-wider font-bold text-[#00E676]"
            >
              Busca rápida por CEP (preenche rua e bairro)
            </label>
            <div className="flex items-center gap-2">
              <input
                id="gps-cep"
                data-testid="gps-modal-cep-input"
                type="text"
                inputMode="numeric"
                maxLength={9}
                value={cep}
                onChange={(e) => {
                  const formatted = formatCepInput(e.target.value);
                  setCep(formatted);
                  setCepError(null);
                  const digits = formatted.replace(/\D/g, "");
                  if (digits.length === 8) {
                    void handleLookupCep(digits);
                  }
                }}
                placeholder="Ex.: 11680-000"
                className="flex-1 min-w-0 h-10 rounded-xl bg-[#121215] border border-zinc-700 focus:border-[#00E676] px-3 text-sm font-mono text-white placeholder-zinc-500 outline-none"
              />
              <button
                type="button"
                data-testid="gps-modal-cep-btn"
                disabled={cepLoading}
                onClick={() => void handleLookupCep()}
                className="h-10 px-3.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {cepLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00E676]" />
                ) : (
                  <Search className="w-3.5 h-3.5 text-[#00E676]" />
                )}
                <span>Buscar</span>
              </button>
            </div>
            {cepFeedback && (
              <p data-testid="gps-modal-cep-feedback" className="text-[11px] text-[#00E676] m-0">
                {cepFeedback}
              </p>
            )}
            {cepError && (
              <p data-testid="gps-modal-cep-error" className="text-[11px] text-amber-300 m-0">
                {cepError}
              </p>
            )}
          </div>

          {missingStreetFromGps && !rua.trim() && (
            <div
              data-testid="gps-modal-missing-street-hint"
              className="rounded-xl bg-amber-500/10 border border-amber-500/35 px-3 py-2.5 flex items-start gap-2 text-xs text-amber-200"
            >
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>
                O GPS identificou {bairro ? `o bairro ${bairro}` : "sua região"}, mas não retornou o nome exato da rua. Digite o CEP acima ou escreva o nome da sua rua.
              </span>
            </div>
          )}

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
                ref={ruaInputRef}
                id="gps-rua"
                data-testid="gps-modal-rua-input"
                type="text"
                required
                value={rua}
                onChange={(e) => {
                  setRua(e.target.value);
                  if (e.target.value.trim()) setMissingStreetFromGps(false);
                }}
                placeholder="Nome da rua ou avenida"
                className="flex-1 min-w-0 bg-transparent border-0 outline-none text-sm text-white placeholder-zinc-600"
              />
            </div>
            {rua.trim().length > 0 && streetValidationError && (
              <p
                data-testid="gps-modal-rua-error"
                className="text-[11px] text-rose-400 mt-1 mb-0 font-medium"
              >
                {streetValidationError}
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="gps-bairro"
                className="block text-[10px] uppercase tracking-wider font-bold text-zinc-500 mb-1"
              >
                Bairro
              </label>
              <input
                id="gps-bairro"
                data-testid="gps-modal-bairro-input"
                type="text"
                value={bairro}
                onChange={(e) => setBairro(e.target.value)}
                placeholder="Ex.: Estufa II"
                className="w-full h-9 px-3 rounded-xl bg-[#09090B]/70 border border-zinc-800/80 focus:border-[#00E676] text-xs text-zinc-200 placeholder-zinc-600 outline-none"
              />
            </div>
            <div>
              <span className="block text-[10px] uppercase tracking-wider font-bold text-zinc-500 mb-1">
                Cidade
              </span>
              <div
                data-testid="gps-modal-cidade-value"
                className="h-9 px-3 rounded-xl bg-[#09090B]/70 border border-zinc-800/80 flex items-center text-xs text-zinc-300 truncate"
              >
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
