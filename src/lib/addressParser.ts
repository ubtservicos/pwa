import { supabase } from "./supabase";

export const KNOWN_UBATUBA_BAIRROS: readonly string[] = [
  "Centro",
  "Itaguá",
  "Perequê-Açu",
  "Perequê-Mirim",
  "Praia Grande",
  "Tenório",
  "Praia Vermelha",
  "Praia Vermelha do Norte",
  "Toninhas",
  "Enseada",
  "Saco da Ribeira",
  "Santa Rita",
  "Sununga",
  "Lázaro",
  "Domingas Dias",
  "Lagoinha",
  "Maranduba",
  "Sertão da Quina",
  "Tabatinga",
  "Caçandoca",
  "Itamambuca",
  "Félix",
  "Prumirim",
  "Ubatumirim",
  "Almada",
  "Picinguaba",
  "Estufa I",
  "Estufa II",
  "Ipiranguinha",
  "Umuarama",
  "Silop",
  "Sesmaria",
  "Horto",
  "Mato Dentro",
  "Sumidouro",
  "Taquaral",
  "Rio Escuro",
  "Ressaca",
  "Jardim Carolina",
  "Jardim Samambaia",
  "Jardim Pedreira",
  "Bela Vista",
  "Barra da Lagoa",
  "Barra Seca",
  "Folha Seca",
  "Água Branca",
  "Corcovado",
  "Araribá",
  "Marafunda",
];

export interface StructuredReverseAddress {
  rua: string;
  numero: string;
  bairro: string;
  cidade: string;
  cep: string;
  source: "ceps_ubatuba" | "nominatim" | "google" | "bairro_fallback" | "coords";
  formatted: string;
}

export interface ViaCepLookupResult {
  cep: string;
  rua: string;
  bairro: string;
  cidade: string;
  uf: string;
}

const STREET_PREFIX_RE =
  /^(rua|r\.|avenida|av\.|estrada|est\.|rodovia|rod\.|travessa|trav\.|alameda|al\.|praca|pça|largo|servidao|beco|viela|caminho|via|passagem|condominio|loteamento)\b/i;

export function normalizeAddressToken(address: string): string {
  if (!address) return "";
  return address
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isKnownUbatubaBairroName(raw: string): boolean {
  const norm = normalizeAddressToken(raw);
  if (!norm || STREET_PREFIX_RE.test(norm)) return false;
  return KNOWN_UBATUBA_BAIRROS.some((b) => normalizeAddressToken(b) === norm);
}

export function isKnownCityName(raw: string): boolean {
  const norm = normalizeAddressToken(raw);
  if (!norm) return false;
  return [
    "ubatuba",
    "caraguatatuba",
    "paraty",
    "sao sebastiao",
    "ilhabela",
    "sao paulo",
    "taubate",
    "sao jose dos campos",
  ].includes(norm);
}

/**
 * Mapeamento estrito de campos do OpenStreetMap Nominatim:
 * - road / pedestrian / footway / residential / street -> rua
 * - suburb / neighbourhood / quarter / city_district -> bairro
 * - city / town / municipality -> cidade
 * JAMAIS promove bairro para rua nem cidade para bairro.
 */
export function mapStrictNominatimAddress(
  addr: Record<string, any> | null | undefined,
): Omit<StructuredReverseAddress, "source" | "formatted"> {
  const safe = addr && typeof addr === "object" ? addr : {};
  const rawCidade = String(safe.city || safe.town || safe.municipality || "Ubatuba").trim();
  const cidade = rawCidade || "Ubatuba";

  let bairro = String(
    safe.suburb || safe.neighbourhood || safe.quarter || safe.city_district || "",
  ).trim();
  if (
    bairro &&
    (normalizeAddressToken(bairro) === normalizeAddressToken(cidade) || isKnownCityName(bairro))
  ) {
    bairro = "";
  }

  let rua = String(
    safe.road || safe.pedestrian || safe.footway || safe.residential || safe.street || "",
  ).trim();
  if (
    rua &&
    (isKnownCityName(rua) ||
      isKnownUbatubaBairroName(rua) ||
      (bairro && normalizeAddressToken(rua) === normalizeAddressToken(bairro)) ||
      normalizeAddressToken(rua) === normalizeAddressToken(cidade))
  ) {
    rua = "";
  }

  const numero = String(safe.house_number || "").trim();
  const cep = String(safe.postcode || "").trim();

  return { rua, numero, bairro, cidade, cep };
}

export function formatStructuredReverseAddress(addr: {
  rua: string;
  numero?: string;
  bairro?: string;
  cidade?: string;
  cep?: string;
}): string {
  const rua = String(addr.rua || "").trim();
  const numero = String(addr.numero || "").trim();
  const bairro = String(addr.bairro || "").trim();
  const cidade = String(addr.cidade || "Ubatuba").trim();
  const cep = String(addr.cep || "").trim();

  if (rua) {
    const streetPart = numero ? `${rua}, ${numero}` : rua;
    const parts = [streetPart, bairro || undefined, `${cidade} - SP`].filter(Boolean);
    const joined = parts.join(", ");
    return cep ? `${joined} (CEP ${cep})` : joined;
  }

  if (bairro) {
    return `${bairro}, ${cidade} - SP`;
  }
  return `${cidade} - SP`;
}

/**
 * Busca rápida de endereço exato por CEP (8 dígitos) via ViaCEP com fallback na tabela ceps_ubatuba.
 */
export async function lookupAddressByCep(cepRaw: string): Promise<ViaCepLookupResult | null> {
  const digits = String(cepRaw || "").replace(/\D/g, "");
  if (digits.length !== 8) return null;
  const formattedCep = `${digits.slice(0, 5)}-${digits.slice(5)}`;

  if (typeof fetch === "function") {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4500);
      try {
        const res = await fetch(`https://viacep.com.br/ws/${digits}/json/`, {
          signal: controller.signal,
          headers: { Accept: "application/json" },
        });
        if (res.ok) {
          const data = await res.json();
          if (data && !data.erro) {
            const rua = String(data.logradouro || "").trim();
            let bairro = String(data.bairro || "").trim();
            const cidade = String(data.localidade || "Ubatuba").trim() || "Ubatuba";
            const uf = String(data.uf || "SP").trim() || "SP";
            if (normalizeAddressToken(bairro) === normalizeAddressToken(cidade)) {
              bairro = "";
            }
            return {
              cep: String(data.cep || formattedCep).trim(),
              rua,
              bairro,
              cidade,
              uf,
            };
          }
        }
      } finally {
        clearTimeout(timeoutId);
      }
    } catch {
      // Fallback silencioso para tabela local ceps_ubatuba
    }
  }

  try {
    const { data: dbItem } = await supabase
      .from("ceps_ubatuba")
      .select("cep, logradouro, bairro")
      .or(`cep.eq.${formattedCep},cep.eq.${digits}`)
      .maybeSingle();
    if (dbItem) {
      return {
        cep: String(dbItem.cep || formattedCep).trim(),
        rua: String(dbItem.logradouro || "").trim(),
        bairro: String(dbItem.bairro || "").trim(),
        cidade: "Ubatuba",
        uf: "SP",
      };
    }
  } catch {
    // Fallback silencioso
  }

  return null;
}
