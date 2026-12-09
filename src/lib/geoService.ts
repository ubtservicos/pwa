import { supabase } from './supabase';
import { GOOGLE_GEOCODING_ENABLED, GOOGLE_MAPS_API_KEY, UBATUBA_BOUNDS, UBATUBA_CENTER } from './googleMapsConfig';

// Circuit-breaker em memória caso a Geocoding/Places API retorne REQUEST_DENIED/indisponibilidade
let googleGeocoderDisabled = !GOOGLE_GEOCODING_ENABLED;
let googlePlacesRestDisabled = false;
const reverseGeocodeCache = new Map<string, string>();

const isInsideUbatubaBounds = (lat: number, lng: number): boolean =>
  lat >= UBATUBA_BOUNDS.south &&
  lat <= UBATUBA_BOUNDS.north &&
  lng >= UBATUBA_BOUNDS.west &&
  lng <= UBATUBA_BOUNDS.east;

const fetchWithTimeout = async (url: string, init: RequestInit = {}, timeoutMs = 4000): Promise<Response> => {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(id);
  }
};

// Fallback gratuito #1: Photon (Komoot / OpenStreetMap) com foco em Ubatuba-SP
const searchPhotonUbatuba = async (query: string): Promise<AutocompleteSuggestion[]> => {
  if (typeof fetch !== "function") return [];
  try {
    const cleanQ = query.trim();
    const hasCity = /ubatuba/i.test(cleanQ);
    const qParam = hasCity ? cleanQ : `${cleanQ}, Ubatuba`;
    const bbox = `${UBATUBA_BOUNDS.west},${UBATUBA_BOUNDS.south},${UBATUBA_BOUNDS.east},${UBATUBA_BOUNDS.north}`;
    const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(qParam)}&lat=${UBATUBA_CENTER.lat}&lon=${UBATUBA_CENTER.lng}&bbox=${bbox}&limit=6`;

    const res = await fetchWithTimeout(url, { headers: { Accept: "application/json" } }, 3800);
    if (!res.ok) return [];
    const data = await res.json();
    const features: any[] = Array.isArray(data?.features) ? data.features : [];

    const seen = new Set<string>();
    const results: AutocompleteSuggestion[] = [];

    for (const f of features) {
      const coords = f?.geometry?.coordinates;
      const props = f?.properties || {};
      if (!Array.isArray(coords) || coords.length < 2) continue;
      const lng = Number(coords[0]);
      const lat = Number(coords[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || !isInsideUbatubaBounds(lat, lng)) continue;

      const street = props.street || props.name || "";
      const house = props.housenumber ? `, ${props.housenumber}` : "";
      const mainText = street ? `${street}${house}` : props.district || props.locality || "Ubatuba";
      const district = props.district || props.suburb || props.locality || "";
      const city = props.city || props.county || "Ubatuba";
      const secondaryParts = [district && district !== mainText ? district : "", `${city} - SP`].filter(Boolean);
      const secondaryText = secondaryParts.join(", ");
      const label = [mainText, secondaryText].filter(Boolean).join(", ");
      const dedupeKey = normalizeAddress(label);
      if (!label || seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      results.push({
        placeId: `photon:${props.osm_type || "W"}${props.osm_id || results.length}:${lat.toFixed(5)},${lng.toFixed(5)}`,
        label,
        mainText,
        secondaryText,
        lat,
        lng,
      });
    }
    return results;
  } catch (err) {
    console.warn("Aviso Photon autocomplete:", err);
    return [];
  }
};

// Fallback gratuito #2: OpenStreetMap Nominatim com viewbox restrito a Ubatuba-SP
const searchNominatimUbatuba = async (query: string): Promise<AutocompleteSuggestion[]> => {
  if (typeof fetch !== "function") return [];
  try {
    const cleanQ = query.trim();
    const hasCity = /ubatuba/i.test(cleanQ);
    const qParam = hasCity ? cleanQ : `${cleanQ}, Ubatuba, SP, Brasil`;
    const viewbox = `${UBATUBA_BOUNDS.west},${UBATUBA_BOUNDS.north},${UBATUBA_BOUNDS.east},${UBATUBA_BOUNDS.south}`;
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(qParam)}&viewbox=${viewbox}&bounded=1&addressdetails=1&limit=6&accept-language=pt-BR`;

    const res = await fetchWithTimeout(url, { headers: { Accept: "application/json" } }, 4200);
    if (!res.ok) return [];
    const items: any[] = await res.json();
    if (!Array.isArray(items)) return [];

    const seen = new Set<string>();
    const results: AutocompleteSuggestion[] = [];

    for (const item of items) {
      const lat = Number(item.lat);
      const lng = Number(item.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || !isInsideUbatubaBounds(lat, lng)) continue;

      const addr = item.address || {};
      const road = addr.road || addr.pedestrian || addr.residential || item.name || "";
      const house = addr.house_number ? `, ${addr.house_number}` : "";
      const mainText = road ? `${road}${house}` : String(item.display_name || "").split(",")[0].trim();
      const suburb = addr.suburb || addr.neighbourhood || addr.quarter || addr.village || "";
      const city = addr.city || addr.town || addr.municipality || "Ubatuba";
      const secondaryText = [suburb && suburb !== mainText ? suburb : "", `${city} - SP`].filter(Boolean).join(", ");
      const label = [mainText, secondaryText].filter(Boolean).join(", ");
      const dedupeKey = normalizeAddress(label);
      if (!label || seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      results.push({
        placeId: `nom:${item.place_id || results.length}:${lat.toFixed(5)},${lng.toFixed(5)}`,
        label,
        mainText,
        secondaryText,
        lat,
        lng,
      });
    }
    return results;
  } catch (err) {
    console.warn("Aviso Nominatim autocomplete:", err);
    return [];
  }
};

const UBATUBA_FALLBACK_BAIRROS: Array<{ nome: string; lat: number; lng: number }> = [
  { nome: "Centro", lat: -23.4336, lng: -45.0838 },
  { nome: "Itaguá", lat: -23.4526, lng: -45.0631 },
  { nome: "Perequê-Açu", lat: -23.4184, lng: -45.0659 },
  { nome: "Praia Grande", lat: -23.4678, lng: -45.0642 },
  { nome: "Toninhas", lat: -23.4892, lng: -45.0725 },
  { nome: "Enseada", lat: -23.4956, lng: -45.0864 },
  { nome: "Saco da Ribeira", lat: -23.5039, lng: -45.1258 },
  { nome: "Lázaro", lat: -23.5048, lng: -45.1381 },
  { nome: "Lagoinha", lat: -23.5161, lng: -45.1972 },
  { nome: "Maranduba", lat: -23.5419, lng: -45.2314 },
  { nome: "Sertão da Quina", lat: -23.5245, lng: -45.2268 },
  { nome: "Itamambuca", lat: -23.3976, lng: -45.0085 },
  { nome: "Estufa I", lat: -23.4435, lng: -45.0852 },
  { nome: "Estufa II", lat: -23.4472, lng: -45.0847 },
  { nome: "Ipiranguinha", lat: -23.4292, lng: -45.1112 },
  { nome: "Picinguaba", lat: -23.3761, lng: -44.8384 },
];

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

const STREET_PREFIX_RE = /^(rua|r\.|avenida|av\.|estrada|est\.|rodovia|rod\.|travessa|trav\.|alameda|al\.|praca|pça|largo|servidao|beco|viela|caminho|via|passagem|condominio|loteamento)\b/i;

export function isKnownUbatubaBairroName(raw: string): boolean {
  const norm = normalizeAddress(raw);
  if (!norm || STREET_PREFIX_RE.test(norm)) return false;
  return KNOWN_UBATUBA_BAIRROS.some((b) => normalizeAddress(b) === norm);
}

export function isKnownCityName(raw: string): boolean {
  const norm = normalizeAddress(raw);
  if (!norm) return false;
  return ["ubatuba", "caraguatatuba", "paraty", "sao sebastiao", "ilhabela", "sao paulo", "taubate", "sao jose dos campos"].includes(norm);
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
  if (bairro && (normalizeAddress(bairro) === normalizeAddress(cidade) || isKnownCityName(bairro))) {
    bairro = "";
  }

  let rua = String(
    safe.road || safe.pedestrian || safe.footway || safe.residential || safe.street || "",
  ).trim();
  if (
    rua &&
    (isKnownCityName(rua) ||
      isKnownUbatubaBairroName(rua) ||
      (bairro && normalizeAddress(rua) === normalizeAddress(bairro)) ||
      normalizeAddress(rua) === normalizeAddress(cidade))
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
export const lookupAddressByCep = async (cepRaw: string): Promise<ViaCepLookupResult | null> => {
  const digits = String(cepRaw || "").replace(/\D/g, "");
  if (digits.length !== 8) return null;
  const formattedCep = `${digits.slice(0, 5)}-${digits.slice(5)}`;

  if (typeof fetch === "function") {
    try {
      const res = await fetchWithTimeout(
        `https://viacep.com.br/ws/${digits}/json/`,
        { headers: { Accept: "application/json" } },
        4500,
      );
      if (res.ok) {
        const data = await res.json();
        if (data && !data.erro) {
          const rua = String(data.logradouro || "").trim();
          let bairro = String(data.bairro || "").trim();
          const cidade = String(data.localidade || "Ubatuba").trim() || "Ubatuba";
          const uf = String(data.uf || "SP").trim() || "SP";
          if (normalizeAddress(bairro) === normalizeAddress(cidade)) {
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
};

const findNearestUbatubaBairroOnly = (lat: number, lng: number): string | null => {
  const inBounds =
    lat >= UBATUBA_BOUNDS.south &&
    lat <= UBATUBA_BOUNDS.north &&
    lng >= UBATUBA_BOUNDS.west &&
    lng <= UBATUBA_BOUNDS.east;
  if (!inBounds) return null;

  let nearest = UBATUBA_FALLBACK_BAIRROS[0];
  let minDist = Infinity;
  for (const b of UBATUBA_FALLBACK_BAIRROS) {
    const d = Math.hypot(lat - b.lat, lng - b.lng);
    if (d < minDist) {
      minDist = d;
      nearest = b;
    }
  }
  return nearest.nome;
};

const findNearestUbatubaBairro = (lat: number, lng: number): string | null => {
  const nome = findNearestUbatubaBairroOnly(lat, lng);
  return nome ? `${nome}, Ubatuba - SP` : null;
};

const findUbatubaBairroCoords = (query: string): { lat: number; lng: number; label: string } | null => {
  const norm = normalizeAddress(query);
  if (!norm) return null;
  for (const b of UBATUBA_FALLBACK_BAIRROS) {
    const bNorm = normalizeAddress(b.nome);
    if (norm.includes(bNorm) || bNorm.includes(norm)) {
      return { lat: b.lat, lng: b.lng, label: `${b.nome}, Ubatuba - SP` };
    }
  }
  return null;
};

const GOOGLE_KEY = GOOGLE_MAPS_API_KEY || import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

// Cache em memória local para tempo de resposta instantâneo (< 1ms)
const localCache = new Map<string, { lat: number; lng: number; label: string; provider: string }>();

try {
  const savedCache = localStorage.getItem('ubt_endereco_cache_local');
  if (savedCache) {
    const parsed = JSON.parse(savedCache);
    Object.entries(parsed).forEach(([key, val]: [string, any]) => {
      localCache.set(key, val);
    });
  }
} catch (e) {
  console.warn('Erro ao carregar cache local do localStorage:', e);
}

const saveLocalCache = () => {
  try {
    const obj = Object.fromEntries(localCache.entries());
    localStorage.setItem('ubt_endereco_cache_local', JSON.stringify(obj));
  } catch (e) {
    console.warn('Erro ao salvar cache local no localStorage:', e);
  }
};

export const normalizeAddress = (address: string): string => {
  if (!address) return '';
  return address
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\br\b|\brua\b/gi, 'rua')
    .replace(/\bav\b|\bavenida\b/gi, 'avenida')
    .replace(/\bpca\b|\bpraca\b/gi, 'praca')
    .replace(/\brod\b|\brodovia\b/gi, 'rodovia')
    .replace(/\btrav\b|\btravessa\b/gi, 'travessa')
    .replace(/\bal\b|\balameda\b/gi, 'alameda')
    .replace(/\bjd\b|\bjardim\b/gi, 'jardim');
};

const logMetric = async (
  metricType: 'cache_hit' | 'fallback_usage' | 'avg_time' | 'error' | 'not_found',
  query: string,
  normalizedQuery: string,
  provider?: string,
  responseTimeMs?: number,
  errorMessage?: string
) => {
  try {
    await supabase.from('geocoding_metrics').insert({
      metric_type: metricType,
      query,
      normalized_query: normalizedQuery,
      provider,
      response_time_ms: responseTimeMs,
      error_message: errorMessage
    });
  } catch (e) {
    // Silently ignore metrics error
  }
};

const saveToPersistentCache = async (
  query: string,
  normalizedQuery: string,
  lat: number,
  lng: number,
  provider: string,
  confidence: number = 1.0
) => {
  try {
    localCache.set(normalizedQuery, { lat, lng, label: query, provider });
    saveLocalCache();

    await supabase.from('endereco_cache').insert({
      query,
      normalized_query: normalizedQuery,
      latitude: lat,
      longitude: lng,
      provider,
      confidence
    });
  } catch (e) {
    console.error('Erro ao persistir no cache:', e);
  }
};

// Geocodificação Direta com Google Maps Geocoding SDK (protegida por flag e circuit-breaker)
export const geocodeGoogle = async (query: string): Promise<{ lat: number; lng: number } | null> => {
  if (googleGeocoderDisabled) return null;
  if (typeof window !== "undefined" && (window as any).google?.maps?.Geocoder) {
    try {
      const geocoder = new (window as any).google.maps.Geocoder();
      const results = await new Promise<any[]>((resolve) => {
        geocoder.geocode(
          {
            address: query + ", Ubatuba, SP, Brasil",
            bounds: {
              south: UBATUBA_BOUNDS.south,
              west: UBATUBA_BOUNDS.west,
              north: UBATUBA_BOUNDS.north,
              east: UBATUBA_BOUNDS.east,
            },
          },
          (res: any, status: string) => {
            if (status === "REQUEST_DENIED" || status === "OVER_QUERY_LIMIT") {
              googleGeocoderDisabled = true;
              resolve([]);
              return;
            }
            if (status === "OK" && res && res.length > 0) resolve(res);
            else resolve([]);
          }
        );
      });
      if (results.length > 0 && results[0]?.geometry?.location) {
        const loc = results[0].geometry.location;
        return { lat: typeof loc.lat === "function" ? loc.lat() : Number(loc.lat), lng: typeof loc.lng === "function" ? loc.lng() : Number(loc.lng) };
      }
    } catch {
      googleGeocoderDisabled = true;
    }
  }
  return null;
};

// Geocoding Direto Híbrido (Cache -> CEP DB -> Google Maps)
export const geocodeAddress = async (address: string): Promise<{ lat: number; lng: number; label: string } | null> => {
  if (!address || address.trim().length < 3) return null;
  const startTime = Date.now();
  const normalized = normalizeAddress(address);

  try {
    // 1. Cache Local
    if (localCache.has(normalized)) {
      const cached = localCache.get(normalized)!;
      const elapsed = Date.now() - startTime;
      logMetric('cache_hit', address, normalized, cached.provider, elapsed);
      return { lat: cached.lat, lng: cached.lng, label: cached.label };
    }

    // 2. Cache Remoto (Supabase)
    const { data: remoteCache } = await supabase
      .from('endereco_cache')
      .select('*')
      .eq('normalized_query', normalized)
      .limit(1)
      .maybeSingle();

    if (remoteCache) {
      const elapsed = Date.now() - startTime;
      localCache.set(normalized, {
        lat: Number(remoteCache.latitude),
        lng: Number(remoteCache.longitude),
        label: remoteCache.query,
        provider: remoteCache.provider
      });
      saveLocalCache();
      logMetric('cache_hit', address, normalized, remoteCache.provider, elapsed);
      return {
        lat: Number(remoteCache.latitude),
        lng: Number(remoteCache.longitude),
        label: remoteCache.query
      };
    }

    // 3. Tabela Local ceps_ubatuba
    const cepMatch = address.match(/(\d{5}-?\d{3})/);
    if (cepMatch) {
      const rawCep = cepMatch[1];
      const formattedCep = rawCep.includes('-') ? rawCep : `${rawCep.slice(0, 5)}-${rawCep.slice(5)}`;
      const { data: dbItem } = await supabase
        .from('ceps_ubatuba')
        .select('*')
        .eq('cep', formattedCep)
        .maybeSingle();

      if (dbItem) {
        const label = `${dbItem.logradouro}, ${dbItem.bairro}, Ubatuba - CEP ${dbItem.cep}`;
        if (dbItem.lat && dbItem.lng) {
          const elapsed = Date.now() - startTime;
          await saveToPersistentCache(label, normalized, Number(dbItem.lat), Number(dbItem.lng), 'cache_cep');
          logMetric('fallback_usage', address, normalized, 'cache_cep', elapsed);
          return { lat: Number(dbItem.lat), lng: Number(dbItem.lng), label };
        }
      }
    }

    // 4. Fallback por Google Maps Geocoding (se ativado) -> Photon/Nominatim Ubatuba -> Bairro conhecido
    if (GOOGLE_KEY && !googleGeocoderDisabled) {
      const coords = await geocodeGoogle(address);
      if (coords) {
        const elapsed = Date.now() - startTime;
        await saveToPersistentCache(address, normalized, coords.lat, coords.lng, 'google', 0.98);
        logMetric('fallback_usage', address, normalized, 'google', elapsed);
        return { lat: coords.lat, lng: coords.lng, label: address };
      }
    }

    const photonRes = await searchPhotonUbatuba(address);
    if (photonRes.length > 0 && photonRes[0].lat != null && photonRes[0].lng != null) {
      const top = photonRes[0];
      await saveToPersistentCache(top.label, normalized, top.lat, top.lng, 'photon', 0.92);
      return { lat: top.lat, lng: top.lng, label: top.label };
    }

    const nomRes = await searchNominatimUbatuba(address);
    if (nomRes.length > 0 && nomRes[0].lat != null && nomRes[0].lng != null) {
      const top = nomRes[0];
      await saveToPersistentCache(top.label, normalized, top.lat, top.lng, 'nominatim', 0.9);
      return { lat: top.lat, lng: top.lng, label: top.label };
    }

    const bairroFallback = findUbatubaBairroCoords(address);
    if (bairroFallback) {
      return bairroFallback;
    }

    return null;
  } catch (e: any) {
    logMetric('error', address, normalized, 'system', Date.now() - startTime, e.message);
    return null;
  }
};

// Geocoding Reverso Estruturado e Estrito (Nominatim zoom=18 -> ceps_ubatuba próximo -> Google SDK se habilitado -> Bairro)
export const reverseGeocodeStructured = async (lat: number, lng: number): Promise<StructuredReverseAddress> => {
  const startTime = Date.now();
  try {
    // 1. OpenStreetMap Nominatim (zoom=18&addressdetails=1) com mapeamento estrito road->rua, suburb->bairro, city->cidade
    let nominatimBairroOnly: StructuredReverseAddress | null = null;
    if (typeof fetch === "function") {
      try {
        const nomUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&zoom=18&addressdetails=1&accept-language=pt-BR`;
        const res = await fetchWithTimeout(
          nomUrl,
          { headers: { Accept: "application/json" } },
          4500,
        );

        if (res.ok) {
          const data = await res.json();
          const mapped = mapStrictNominatimAddress(data?.address);
          const formatted = formatStructuredReverseAddress(mapped);
          if (mapped.rua) {
            logMetric('fallback_usage', `${lat},${lng}`, 'reverse_geocode', 'nominatim', Date.now() - startTime);
            return { ...mapped, source: "nominatim", formatted };
          }
          if (mapped.bairro || mapped.cidade) {
            nominatimBairroOnly = { ...mapped, rua: "", source: "nominatim", formatted };
          }
        }
      } catch {
        // Silencioso: segue para próximos fallbacks
      }
    }

    // 2. Banco Local ceps_ubatuba (somente se houver logradouro bem próximo < ~250m)
    const delta = 0.0022;
    const { data: closeItems } = await supabase
      .from('ceps_ubatuba')
      .select('*')
      .gte('lat', lat - delta)
      .lte('lat', lat + delta)
      .gte('lng', lng - delta)
      .lte('lng', lng + delta)
      .not('lat', 'is', null)
      .limit(10);

    if (closeItems && closeItems.length > 0) {
      const nearest = closeItems.reduce((best, curr) => {
        const dBest = Math.hypot(lat - Number(best.lat), lng - Number(best.lng));
        const dCurr = Math.hypot(lat - Number(curr.lat), lng - Number(curr.lng));
        return dCurr < dBest ? curr : best;
      });
      const rua = String(nearest.logradouro || "").trim();
      const bairro = String(nearest.bairro || "").trim();
      const cep = String(nearest.cep || "").trim();
      if (rua && !isKnownUbatubaBairroName(rua) && !isKnownCityName(rua)) {
        const formatted = formatStructuredReverseAddress({ rua, bairro, cidade: "Ubatuba", cep });
        return { rua, numero: "", bairro, cidade: "Ubatuba", cep, source: "ceps_ubatuba", formatted };
      }
    }

    // 3. Google Maps Reverse Geocode via SDK (somente se Geocoding API estiver explicitamente habilitada)
    if (!googleGeocoderDisabled && typeof window !== "undefined" && (window as any).google?.maps?.Geocoder) {
      try {
        const geocoder = new (window as any).google.maps.Geocoder();
        const results = await new Promise<any[]>((resolve) => {
          geocoder.geocode({ location: { lat, lng } }, (res: any, status: string) => {
            if (status === "REQUEST_DENIED" || status === "OVER_QUERY_LIMIT") {
              googleGeocoderDisabled = true;
              resolve([]);
              return;
            }
            if (status === "OK" && res && res.length > 0) resolve(res);
            else resolve([]);
          });
        });
        if (results.length > 0) {
          const components: any[] = Array.isArray(results[0]?.address_components) ? results[0].address_components : [];
          const findComp = (types: string[]) =>
            components.find((c) => Array.isArray(c.types) && types.some((t) => c.types.includes(t)))?.long_name || "";
          const mapped = mapStrictNominatimAddress({
            road: findComp(["route"]),
            house_number: findComp(["street_number"]),
            suburb: findComp(["sublocality_level_1", "sublocality", "neighborhood"]),
            city: findComp(["administrative_area_level_2", "locality"]) || "Ubatuba",
            postcode: findComp(["postal_code"]),
          });
          if (mapped.rua) {
            const formatted = formatStructuredReverseAddress(mapped);
            logMetric('fallback_usage', `${lat},${lng}`, 'reverse_geocode', 'google', Date.now() - startTime);
            return { ...mapped, source: "google", formatted };
          }
        }
      } catch {
        googleGeocoderDisabled = true;
      }
    }

    // 4. Se Nominatim identificou apenas bairro/cidade (sem rua), devolve rua vazia + bairro/cidade corretos
    if (nominatimBairroOnly) {
      return nominatimBairroOnly;
    }

    // 5. Fallback Estruturado por Bairro de Ubatuba (NUNCA coloca bairro no campo rua!)
    const nearestBairro = findNearestUbatubaBairroOnly(lat, lng);
    if (nearestBairro) {
      return {
        rua: "",
        numero: "",
        bairro: nearestBairro,
        cidade: "Ubatuba",
        cep: "",
        source: "bairro_fallback",
        formatted: `${nearestBairro}, Ubatuba - SP`,
      };
    }

    return {
      rua: "",
      numero: "",
      bairro: "",
      cidade: "Ubatuba",
      cep: "",
      source: "coords",
      formatted: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
    };
  } catch {
    const nearestBairro = findNearestUbatubaBairroOnly(lat, lng);
    return {
      rua: "",
      numero: "",
      bairro: nearestBairro || "",
      cidade: "Ubatuba",
      cep: "",
      source: nearestBairro ? "bairro_fallback" : "coords",
      formatted: nearestBairro ? `${nearestBairro}, Ubatuba - SP` : `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
    };
  }
};

// Geocoding Reverso Híbrido Preciso (mantém assinatura string para retrocompatibilidade)
export const reverseGeocode = async (lat: number, lng: number): Promise<string> => {
  const cacheKey = `${lat.toFixed(5)},${lng.toFixed(5)}`;
  if (reverseGeocodeCache.has(cacheKey)) {
    return reverseGeocodeCache.get(cacheKey)!;
  }

  const structured = await reverseGeocodeStructured(lat, lng);
  reverseGeocodeCache.set(cacheKey, structured.formatted);
  return structured.formatted;
};

// Helper para criar ou instanciar Session Token do Google Places SDK (New)
export const createAutocompleteSessionToken = (): any => {
  if (typeof window !== 'undefined' && (window as any).google?.maps?.places?.AutocompleteSessionToken) {
    try {
      return new (window as any).google.maps.places.AutocompleteSessionToken();
    } catch {
      return null;
    }
  }
  return null;
};

// Interface para Autocomplete com Session Token
export interface AutocompleteSuggestion {
  placeId: string;
  label: string;
  mainText: string;
  secondaryText: string;
  lat?: number;
  lng?: number;
}

// Autocomplete de Endereços com Places API (New)
export const searchAddressesWithSessionToken = async (
  query: string,
  sessionToken?: any
): Promise<AutocompleteSuggestion[]> => {
  if (!query || query.trim().length < 2) return [];

  // 1. Google Maps Places API (New) via JS SDK
  if (typeof window !== 'undefined' && (window as any).google?.maps?.places?.AutocompleteSuggestion?.fetchAutocompleteSuggestions) {
    try {
      const google = (window as any).google;
      const isNativeSessionToken =
        sessionToken &&
        google?.maps?.places?.AutocompleteSessionToken &&
        sessionToken instanceof google.maps.places.AutocompleteSessionToken;

      const request: any = {
        input: query,
        locationRestriction: {
          west: UBATUBA_BOUNDS.west,
          north: UBATUBA_BOUNDS.north,
          east: UBATUBA_BOUNDS.east,
          south: UBATUBA_BOUNDS.south,
        },
        includedRegionCodes: ['br'],
        language: 'pt-BR',
      };

      if (isNativeSessionToken) {
        request.sessionToken = sessionToken;
      }

      const response = await google.maps.places.AutocompleteSuggestion.fetchAutocompleteSuggestions(request);
      if (response && response.suggestions && response.suggestions.length > 0) {
        const formatted: AutocompleteSuggestion[] = response.suggestions
          .filter((s: any) => s.placePrediction)
          .map((s: any) => {
            const p = s.placePrediction;
            const label = p.text?.toString() || p.mainText?.toString() || '';
            const mainText = p.mainText?.toString() || label;
            const secondaryText = p.secondaryText?.toString() || 'Ubatuba, SP';
            return {
              placeId: p.placeId,
              label,
              mainText,
              secondaryText,
            };
          });
        return formatted;
      }
    } catch (err) {
      console.warn('Erro fetchAutocompleteSuggestions (Places API New):', err);
    }
  }

  // 2. Fallback Places API (New) via REST API v1 (com circuit-breaker em erro 403/400)
  if (GOOGLE_KEY && !googlePlacesRestDisabled) {
    try {
      const body: any = {
        input: query,
        locationRestriction: {
          rectangle: {
            low: { latitude: UBATUBA_BOUNDS.south, longitude: UBATUBA_BOUNDS.west },
            high: { latitude: UBATUBA_BOUNDS.north, longitude: UBATUBA_BOUNDS.east }
          }
        },
        includedRegionCodes: ['br'],
        languageCode: 'pt-BR'
      };

      if (typeof sessionToken === 'string' && sessionToken) {
        body.sessionToken = sessionToken;
      }

      const res = await fetchWithTimeout('https://places.googleapis.com/v1/places:autocomplete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': GOOGLE_KEY,
        },
        body: JSON.stringify(body)
      }, 3000);
      if (res.status === 401 || res.status === 403) {
        googlePlacesRestDisabled = true;
      } else if (res.ok) {
        const data = await res.json();
        if (data && data.suggestions && data.suggestions.length > 0) {
          return data.suggestions
            .filter((s: any) => s.placePrediction)
            .map((s: any) => {
              const p = s.placePrediction;
              const label = p.text?.text || p.structuredFormat?.mainText?.text || '';
              const mainText = p.structuredFormat?.mainText?.text || label;
              const secondaryText = p.structuredFormat?.secondaryText?.text || 'Ubatuba, SP';
              return {
                placeId: p.placeId,
                label,
                mainText,
                secondaryText,
              };
            });
        }
      }
    } catch (err) {
      console.warn('Erro REST v1 places:autocomplete:', err);
    }
  }

  // 3. Fallback Gratuito #1: Photon Komoot (OSM com bbox Ubatuba-SP — rápido e sem API Key)
  const photonResults = await searchPhotonUbatuba(query);
  if (photonResults.length > 0) {
    return photonResults;
  }

  // 4. Fallback Gratuito #2: Nominatim OpenStreetMap (viewbox Ubatuba-SP)
  const nominatimResults = await searchNominatimUbatuba(query);
  if (nominatimResults.length > 0) {
    return nominatimResults;
  }

  // 5. Fallback Local: tabela ceps_ubatuba (Supabase)
  try {
    const cleanQuery = query.split(',')[0].trim();
    if (cleanQuery.length >= 2) {
      const { data: dbItems } = await supabase
        .from('ceps_ubatuba')
        .select('*')
        .ilike('logradouro', `%${cleanQuery}%`)
        .limit(6);

      if (dbItems && dbItems.length > 0) {
        return dbItems.map((item: any, idx: number) => ({
          placeId: `cep:${item.cep || idx}`,
          label: `${item.logradouro}, ${item.bairro}, Ubatuba - SP`,
          mainText: item.logradouro,
          secondaryText: `${item.bairro}, Ubatuba - SP · CEP ${item.cep}`,
          lat: item.lat ? Number(item.lat) : UBATUBA_CENTER.lat,
          lng: item.lng ? Number(item.lng) : UBATUBA_CENTER.lng,
        }));
      }
    }
  } catch (err) {
    console.warn('Aviso fallback ceps_ubatuba:', err);
  }

  // 6. Fallback Offline: Bairros e Praias conhecidos de Ubatuba
  const norm = normalizeAddress(query);
  const matchingBairros = UBATUBA_FALLBACK_BAIRROS.filter((b) => {
    const bn = normalizeAddress(b.nome);
    return bn.includes(norm) || norm.includes(bn);
  });
  if (matchingBairros.length > 0) {
    return matchingBairros.map((b) => ({
      placeId: `bairro:${normalizeAddress(b.nome)}`,
      label: `${b.nome}, Ubatuba - SP`,
      mainText: b.nome,
      secondaryText: 'Ubatuba - SP',
      lat: b.lat,
      lng: b.lng,
    }));
  }

  return [];
};

// Obter Detalhes do Lugar por PlaceID usando Places API (New) com Place.fetchFields
export const getPlaceDetails = async (
  placeId: string,
  sessionToken?: any
): Promise<{ lat: number; lng: number; formattedAddress: string } | null> => {
  if (!placeId) return null;
  if (/^(photon|nom|cep|bairro):/i.test(placeId)) return null;

  // 1. Google Maps Places API (New) via JS SDK com Place.fetchFields
  if (typeof window !== 'undefined' && (window as any).google?.maps?.places?.Place) {
    try {
      const google = (window as any).google;
      const isNativeSessionToken =
        sessionToken &&
        google?.maps?.places?.AutocompleteSessionToken &&
        sessionToken instanceof google.maps.places.AutocompleteSessionToken;

      const place = new google.maps.places.Place({ id: placeId });
      await place.fetchFields({
        fields: ['location', 'displayName', 'formattedAddress'],
        sessionToken: isNativeSessionToken ? sessionToken : undefined,
      });

      const lat = typeof place.location?.lat === 'function' ? place.location.lat() : Number(place.location?.lat);
      const lng = typeof place.location?.lng === 'function' ? place.location.lng() : Number(place.location?.lng);
      const formattedAddress = place.formattedAddress || (typeof place.displayName === 'string' ? place.displayName : (place.displayName as any)?.text) || '';

      if (!isNaN(lat) && !isNaN(lng)) {
        return {
          lat,
          lng,
          formattedAddress,
        };
      }
    } catch (err) {
      console.warn('Erro Place.fetchFields (Places API New):', err);
    }
  }

  // 2. Fallback Places API (New) via REST API v1
  if (GOOGLE_KEY) {
    try {
      const url = `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=pt-BR`;
      const res = await fetch(url, {
        headers: {
          'X-Goog-Api-Key': GOOGLE_KEY,
          'X-Goog-FieldMask': 'id,displayName,formattedAddress,location'
        }
      });
      const data = await res.json();
      if (data && data.location?.latitude && data.location?.longitude) {
        return {
          lat: data.location.latitude,
          lng: data.location.longitude,
          formattedAddress: data.formattedAddress || data.displayName?.text || '',
        };
      }
    } catch (err) {
      console.warn('Erro REST v1 places details:', err);
    }
  }

  return null;
};

// Busca de Endereços compatível com interface antiga (para retrocompatibilidade)
export const searchAddresses = async (query: string): Promise<Array<{ label: string; lat: number; lng: number }>> => {
  if (!query || query.trim().length < 2) return [];

  // 1. Tentar Autocomplete Google Places
  const suggestions = await searchAddressesWithSessionToken(query);
  if (suggestions.length > 0) {
    const results: Array<{ label: string; lat: number; lng: number }> = [];
    for (const item of suggestions.slice(0, 5)) {
      const details = await getPlaceDetails(item.placeId);
      if (details) {
        results.push({
          label: details.formattedAddress || item.label,
          lat: details.lat,
          lng: details.lng,
        });
      } else {
        results.push({
          label: item.label,
          lat: UBATUBA_CENTER.lat,
          lng: UBATUBA_CENTER.lng,
        });
      }
    }
    if (results.length > 0) return results;
  }

  // 2. Fallback Banco Local ceps_ubatuba
  const { data: dbItems } = await supabase
    .from('ceps_ubatuba')
    .select('*')
    .ilike('logradouro', `%${query}%`)
    .limit(5);

  if (dbItems && dbItems.length > 0) {
    return dbItems.map((item) => ({
      label: `${item.logradouro}, ${item.bairro}, Ubatuba - CEP ${item.cep}`,
      lat: item.lat ? Number(item.lat) : UBATUBA_CENTER.lat,
      lng: item.lng ? Number(item.lng) : UBATUBA_CENTER.lng,
    }));
  }

  return [];
};

// Decodificador de Polyline Encoded do Google Directions API
export function decodeGooglePolyline(encoded: string): [number, number][] {
  const points: [number, number][] = [];
  let index = 0;
  const len = encoded.length;
  let lat = 0;
  let lng = 0;

  while (index < len) {
    let b;
    let shift = 0;
    let result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dlat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lat += dlat;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dlng = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lng += dlng;

    points.push([lat / 1e5, lng / 1e5]);
  }

  return points;
}

// CALCULAR DISTÂNCIA E ROTA COM GOOGLE MAPS ROUTES API (computeRoutes)
export const getRouteInfo = async (
  from: { lat: number; lng: number },
  to: { lat: number; lng: number }
): Promise<{ distanceKm: number; durationMin: number; polyline: [number, number][] } | null> => {
  if (!from || !to) return null;

  // 1. Tentar via Routes API moderna (google.maps.routes.Route.computeRoutes)
  if (typeof window !== "undefined" && (window as any).google?.maps) {
    const google = (window as any).google;

    if (google.maps?.routes?.Route?.computeRoutes) {
      try {
        const response = await google.maps.routes.Route.computeRoutes({
          origin: {
            location: {
              latLng: { latitude: Number(from.lat), longitude: Number(from.lng) },
            },
          },
          destination: {
            location: {
              latLng: { latitude: Number(to.lat), longitude: Number(to.lng) },
            },
          },
          travelMode: "DRIVE",
          routingPreference: "TRAFFIC_UNAWARE",
        });

        if (response?.routes?.[0]) {
          const r = response.routes[0];
          const leg = r.legs?.[0];
          const distanceMeters = r.distanceMeters || leg?.distanceMeters || 0;
          const durationSeconds = parseInt(String(r.duration || leg?.duration || "0").replace("s", ""), 10) || 0;
          const distanceKm = +(distanceMeters / 1000).toFixed(2);
          const durationMin = Math.ceil(durationSeconds / 60) || 2;
          let polyline: [number, number][] = [];
          if (r.polyline?.encodedPolyline) {
            polyline = decodeGooglePolyline(r.polyline.encodedPolyline);
          }
          return {
            distanceKm: Math.max(0.5, distanceKm),
            durationMin: Math.max(2, durationMin),
            polyline: polyline.length > 0 ? polyline : [[from.lat, from.lng], [to.lat, to.lng]],
          };
        }
      } catch (routesErr) {
        // Fallback to mathematical calculation
      }
    }
  }

  // 2. Fallback Gratuito: OSRM (OpenStreetMap Routing Machine - distância viária real)
  if (typeof fetch === "function") {
    try {
      const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
      const res = await fetchWithTimeout(osrmUrl, { headers: { Accept: "application/json" } }, 4000);
      if (res.ok) {
        const data = await res.json();
        const route = data?.routes?.[0];
        if (route && typeof route.distance === "number") {
          const distanceKm = +(route.distance / 1000).toFixed(2);
          const durationMin = Math.ceil((route.duration || 0) / 60) || Math.max(3, Math.round(distanceKm * 2.5));
          const coords: [number, number][] = Array.isArray(route.geometry?.coordinates)
            ? route.geometry.coordinates.map((pt: [number, number]) => [pt[1], pt[0]])
            : [[from.lat, from.lng], [to.lat, to.lng]];
          return {
            distanceKm: Math.max(0.5, distanceKm),
            durationMin: Math.max(2, durationMin),
            polyline: coords,
          };
        }
      }
    } catch {
      // Silencioso: segue para fallback Haversine × fator viário 1.3
    }
  }

  // 3. Fallback Matemático Haversine × Fator Viário 1.3
  const R = 6371;
  const dLat = ((to.lat - from.lat) * Math.PI) / 180;
  const dLng = ((to.lng - from.lng) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((from.lat * Math.PI) / 180) *
      Math.cos((to.lat * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  const straightKm = 2 * R * Math.asin(Math.sqrt(a));
  const approxDistance = +(straightKm * 1.3).toFixed(2);
  const approxDuration = Math.ceil((approxDistance / 28) * 60);

  return {
    distanceKm: Math.max(0.5, approxDistance),
    durationMin: Math.max(2, approxDuration),
    polyline: [
      [from.lat, from.lng],
      [to.lat, to.lng],
    ],
  };
};
