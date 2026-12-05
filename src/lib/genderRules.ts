export type CanonicalGenero = "feminino" | "masculino" | "outro" | "nao_informado";

export const GENERO_OPTIONS: Array<{ value: CanonicalGenero; label: string }> = [
  { value: "feminino", label: "Feminino" },
  { value: "masculino", label: "Masculino" },
  { value: "outro", label: "Outro" },
  { value: "nao_informado", label: "Prefiro não informar" },
];

export function normalizeGenero(raw?: string | null): CanonicalGenero | null {
  if (!raw) return null;
  const cleaned = String(raw).trim().toLowerCase();
  if (!cleaned) return null;
  if (["f", "fem", "feminino", "mulher", "female"].includes(cleaned)) return "feminino";
  if (["m", "masc", "masculino", "homem", "male"].includes(cleaned)) return "masculino";
  if (["outro", "other", "nao_binario", "não binário"].includes(cleaned)) return "outro";
  if (["nao_informado", "não informado", "prefiro_nao_informar"].includes(cleaned)) {
    return "nao_informado";
  }
  return "nao_informado";
}

export function isFemaleGenero(raw?: string | null): boolean {
  return normalizeGenero(raw) === "feminino";
}

/**
 * Regra determinística de despacho "De Mulher para Mulher" (espelha 100% o RLS/trigger do Postgres):
 * - Corrida `somente_mulheres = true`: somente prestadora com gênero 'feminino' pode ver/aceitar;
 * - Prestadora com `atender_somente_mulheres = true`: vê/aceita exclusivamente corridas de tomadora 'feminino';
 * - Prestadora mulher com `atender_somente_mulheres = false`: vê corridas comuns + `somente_mulheres = true`;
 * - Prestador homem/não-feminino: nunca vê corridas `somente_mulheres = true`.
 */
export function shouldProviderSeeRide(
  ride: { somente_mulheres?: boolean | null; tomador_genero?: string | null },
  provider: { isFemaleDriver: boolean; atenderSomenteMulheres: boolean },
): boolean {
  const isWomenOnlyRide = Boolean(ride?.somente_mulheres);
  if (isWomenOnlyRide && !provider.isFemaleDriver) {
    return false;
  }

  if (provider.isFemaleDriver && provider.atenderSomenteMulheres) {
    return isFemaleGenero(ride?.tomador_genero);
  }

  return true;
}
