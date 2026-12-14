/**
 * Classificação canônica PF vs. PJ sobre registros de `public.usuarios`.
 *
 * Regra única compartilhada por `AdminClientesPage` (`!isEntidadePJ(u)`) e
 * `AdminEntidadesPage` (`isEntidadePJ(u)`), garantindo matematicamente a
 * partição exata: Clientes ∪ Entidades = 100% de `public.usuarios` e
 * Clientes ∩ Entidades = ∅ (zero limbo invisível possível).
 */

export interface ClassifiableUsuario {
  id?: string | null;
  email?: string | null;
  role?: string | null;
  tipo_pessoa?: string | null;
  cnpj?: string | null;
  metadata?: {
    tipo_cadastro?: string | null;
    cnpj?: string | null;
    categoria?: string | null;
    categoria_principal?: string | null;
    estabelecimento_id?: string | null;
    [key: string]: unknown;
  } | null;
}

export interface EstabelecimentoMatchRow {
  id?: string | null;
  owner_user_id?: string | null;
  cnpj?: string | null;
  email_comercial?: string | null;
  responsavel_legal_email?: string | null;
  categoria_principal?: string | null;
}

const COMMERCIAL_ESTABLISHMENT_CATEGORIES = new Set([
  "pizzas",
  "pizza",
  "pizzaria",
  "pizzarias",
  "adegas",
  "adega",
  "estabelecimento",
]);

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

/**
 * Identifica se um registro de `public.usuarios` pertence a um Estabelecimento Comercial
 * (ex.: Pizzarias, Adegas ou qualquer conta vinculada a `public.estabelecimentos`),
 * garantindo separação estrita:
 * - `/admin/estabelecimentos` => Estabelecimentos Comerciais (Pizzarias, Adegas, etc.)
 * - `/admin/entidades` => Exclusivamente Associações, ONGs e Cooperativas.
 */
export function isCommercialEstablishmentUser(
  usuario: ClassifiableUsuario | null | undefined,
  estabelecimentos: EstabelecimentoMatchRow[] = [],
): boolean {
  if (!usuario) return false;

  const userId = String(usuario.id || "").trim();
  const userEmail = String(usuario.email || "").trim().toLowerCase();
  const userCnpj = cleanCnpjDigits(usuario.cnpj || usuario.metadata?.cnpj);
  const role = String(usuario.role || "").trim().toLowerCase();
  const metaTipo = String(usuario.metadata?.tipo_cadastro || "").trim().toLowerCase();
  const metaCat = String(
    usuario.metadata?.categoria_principal || usuario.metadata?.categoria || "",
  )
    .trim()
    .toLowerCase();

  if (role === "estabelecimento" || metaTipo === "estabelecimento") return true;
  if (usuario.metadata?.estabelecimento_id) return true;
  if (metaCat && COMMERCIAL_ESTABLISHMENT_CATEGORIES.has(metaCat)) return true;

  for (const est of estabelecimentos || []) {
    if (!est) continue;
    const ownerId = String(est.owner_user_id || "").trim();
    const estCnpj = cleanCnpjDigits(est.cnpj);
    const estEmailComercial = String(est.email_comercial || "").trim().toLowerCase();
    const estRespEmail = String(est.responsavel_legal_email || "").trim().toLowerCase();

    if (userId && ownerId && userId === ownerId) return true;
    if (userCnpj && estCnpj && userCnpj === estCnpj) return true;
    if (userEmail && (userEmail === estEmailComercial || userEmail === estRespEmail)) return true;
  }

  return false;
}
