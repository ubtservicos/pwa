/**
 * Classificação canônica PF vs. PJ sobre registros de `public.usuarios`.
 *
 * Regra única compartilhada por `AdminClientesPage` (`!isEntidadePJ(u)`) e
 * `AdminEntidadesPage` (`isEntidadePJ(u)`), garantindo matematicamente a
 * partição exata: Clientes ∪ Entidades = 100% de `public.usuarios` e
 * Clientes ∩ Entidades = ∅ (zero limbo invisível possível).
 */

export interface ClassifiableUsuario {
  tipo_pessoa?: string | null;
  cnpj?: string | null;
  metadata?: {
    tipo_cadastro?: string | null;
    cnpj?: string | null;
    [key: string]: unknown;
  } | null;
}

export function cleanCnpjDigits(value?: string | null): string {
  return String(value || "").replace(/\D/g, "");
}

export function isEntidadePJ(usuario: ClassifiableUsuario | null | undefined): boolean {
  if (!usuario) return false;
  const tipoPessoa = String(usuario.tipo_pessoa || "").trim().toUpperCase();
  if (tipoPessoa === "PJ") return true;

  if (cleanCnpjDigits(usuario.cnpj).length > 0) return true;

  const metaTipo = String(usuario.metadata?.tipo_cadastro || "").trim().toLowerCase();
  if (metaTipo === "pj") return true;

  return false;
}
