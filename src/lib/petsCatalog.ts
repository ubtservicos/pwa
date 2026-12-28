/**
 * Domínio & Catálogo Canônico da Vertical PETS (UBT Serviços · v1.61.0)
 *
 * Regras oficiais travadas pelo fundador:
 * - Opção 2 (CRMV Fail-Closed exclusivo para Veterinários):
 *   • Casas de Ração, Pet Shops, Banho & Tosa, Dog Walker, Pet Sitter e Creche/Hotel
 *     (PF ou PJ) operam imediatamente após cadastro/configuração (KYC não-impeditivo).
 *   • Veterinários & Vacinação (PF ou Clínica PJ) exigem aprovação explícita do CRMV
 *     pelo Admin (`crmv_status === "approved"`) antes de aparecer na aba Veterinários
 *     ou aceitar atendimentos veterinários.
 * - Escrow + PIN 4 dígitos:
 *   • `pet_pedido` (Casas de Ração / Pet Shops): frete 100% loja, split só sobre produtos,
 *     PIN de 4 dígitos na entrega.
 *   • `pet_servico` (Serviços & Veterinário): split sobre o serviço, PIN de 4 dígitos no check-in.
 * - Adoção & Pet Perdido: 100% gratuito (R$ 0), moderação Admin.
 */

export type PetTipoPessoa = "PF" | "PJ";

export type PetTipoPerfil = "servico_pf" | "petshop_pj" | "casa_racao_pj" | "veterinario";

export type PetSubcategoriaKey =
  | "casa_racao"
  | "banho_tosa"
  | "dog_walker"
  | "pet_sitter"
  | "creche_hotel"
  | "veterinario";

export type PetCrmvStatus = "not_applicable" | "pending" | "approved" | "rejected";

export type PetPorteKey = "P" | "M" | "G" | "GG";

export type PetEspecieKey = "cachorro" | "gato" | "ave" | "roedor" | "outro";

export type PetComunidadeTipo = "adocao" | "perdido" | "encontrado" | "campanha";

export interface PetSubcategoriaDef {
  key: PetSubcategoriaKey;
  label: string;
  shortLabel: string;
  emoji: string;
  requiresCrmv: boolean;
  allowsPF: boolean;
  allowsPJ: boolean;
  serviceType: "pet_pedido" | "pet_servico";
}

export const PET_SUBCATEGORIAS: PetSubcategoriaDef[] = [
  {
    key: "casa_racao",
    label: "Casa de Ração & Pet Shop",
    shortLabel: "Rações & Loja",
    emoji: "🛍️",
    requiresCrmv: false,
    allowsPF: false,
    allowsPJ: true,
    serviceType: "pet_pedido",
  },
  {
    key: "banho_tosa",
    label: "Banho & Tosa",
    shortLabel: "Banho & Tosa",
    emoji: "🛁",
    requiresCrmv: false,
    allowsPF: true,
    allowsPJ: true,
    serviceType: "pet_servico",
  },
  {
    key: "dog_walker",
    label: "Dog Walker (Passeador)",
    shortLabel: "Dog Walker",
    emoji: "🐕",
    requiresCrmv: false,
    allowsPF: true,
    allowsPJ: true,
    serviceType: "pet_servico",
  },
  {
    key: "pet_sitter",
    label: "Pet Sitter (Babá Pet)",
    shortLabel: "Pet Sitter",
    emoji: "🏡",
    requiresCrmv: false,
    allowsPF: true,
    allowsPJ: true,
    serviceType: "pet_servico",
  },
  {
    key: "creche_hotel",
    label: "Creche & Hotel Pet",
    shortLabel: "Creche / Hotel",
    emoji: "🛏️",
    requiresCrmv: false,
    allowsPF: true,
    allowsPJ: true,
    serviceType: "pet_servico",
  },
  {
    key: "veterinario",
    label: "Veterinário & Vacinação",
    shortLabel: "Veterinário",
    emoji: "🩺",
    requiresCrmv: true,
    allowsPF: true,
    allowsPJ: true,
    serviceType: "pet_servico",
  },
];

export const PET_PORTES: Array<{ key: PetPorteKey; label: string; hint: string }> = [
  { key: "P", label: "Porte P", hint: "Até 10 kg" },
  { key: "M", label: "Porte M", hint: "10 a 22 kg" },
  { key: "G", label: "Porte G", hint: "22 a 38 kg" },
  { key: "GG", label: "Porte GG", hint: "Acima de 38 kg" },
];

export const PET_ESPECIES: Array<{ key: PetEspecieKey; label: string; emoji: string }> = [
  { key: "cachorro", label: "Cachorro", emoji: "🐶" },
  { key: "gato", label: "Gato", emoji: "🐱" },
  { key: "ave", label: "Ave", emoji: "🦜" },
  { key: "roedor", label: "Roedor", emoji: "🐹" },
  { key: "outro", label: "Outro", emoji: "🐾" },
];

export const PET_UFS = [
  "SP", "RJ", "MG", "ES", "PR", "SC", "RS", "BA", "DF", "GO", "PE", "CE",
  "AM", "PA", "MA", "MT", "MS", "PB", "RN", "AL", "SE", "PI", "TO", "RO", "AC", "AP", "RR",
] as const;

export const PET_PRODUTO_CATEGORIAS = [
  "Ração Seca",
  "Ração Úmida / Sachê",
  "Petiscos & Ossinhos",
  "Higiene & Areia",
  "Antipulgas & Farmácia Livre",
  "Acessórios & Brinquedos",
] as const;

export const PET_CANCELLATION_POLICY_TEXT =
  "Cancelamento grátis até 2h antes do atendimento ou envio do pedido. O valor fica retido em Escrow UBT e só é liberado ao prestador após você confirmar o PIN de 4 dígitos no check-in/entrega.";

export interface PrestadorPetRow {
  id: string;
  user_id: string;
  nome_fantasia: string | null;
  razao_social?: string | null;
  descricao: string | null;
  cidade: string;
  bairro?: string | null;
  endereco?: string | null;
  telefone?: string | null;
  whatsapp?: string | null;
  tipo_pessoa: PetTipoPessoa;
  tipo_perfil: PetTipoPerfil;
  subcategorias: string[];
  estabelecimento_id?: string | null;
  cpf?: string | null;
  cnpj?: string | null;
  responsavel_nome?: string | null;
  responsavel_cpf?: string | null;
  taxa_entrega: number;
  oferece_taxi_dog: boolean;
  taxa_taxi_dog: number;
  atende_domicilio: boolean;
  aceita_emergencia: boolean;
  is_online: boolean;
  ativo: boolean;
  rating: number;
  total_avaliacoes?: number;
  logo_url?: string | null;
  kyc_status: string;
  crmv_numero?: string | null;
  crmv_uf?: string | null;
  crmv_pj_numero?: string | null;
  crmv_rt_numero?: string | null;
  crmv_status: PetCrmvStatus;
  crmv_doc_url?: string | null;
  crmv_selfie_url?: string | null;
  crmv_motivo_rejeicao?: string | null;
  crmv_reviewed_at?: string | null;
  is_teste?: boolean;
  created_at?: string;
}

export interface PetPerfilRow {
  id: string;
  user_id: string;
  nome: string;
  especie: PetEspecieKey | string;
  raca?: string | null;
  porte: PetPorteKey;
  peso_kg?: number | null;
  idade_anos?: number | null;
  sexo?: string | null;
  castrado: boolean;
  sociavel_com_outros_pets: boolean;
  sociavel_com_pessoas: boolean;
  alergias_medicacoes?: string | null;
  observacoes_comportamento?: string | null;
  veterinario_emergencia_nome?: string | null;
  veterinario_emergencia_telefone?: string | null;
  foto_url?: string | null;
}

export interface PetVacinaRow {
  id: string;
  pet_id: string;
  user_id: string;
  nome_vacina: string;
  data_aplicacao: string;
  proxima_dose?: string | null;
  clinica_ou_vet?: string | null;
  lote?: string | null;
  comprovante_url?: string | null;
}

export interface PetCatalogoItemRow {
  id: string;
  prestador_pet_id: string;
  user_id: string;
  nome: string;
  categoria: string;
  especie_alvo: string;
  marca?: string | null;
  peso_volume?: string | null;
  descricao?: string | null;
  preco_bruto: number;
  preco_promocional?: number | null;
  em_promocao: boolean;
  estoque: number;
  foto_url?: string | null;
  ativo: boolean;
}

export interface PetServicoAdicional {
  id: string;
  nome: string;
  preco: number;
}

export interface PetServicoCatalogoRow {
  id: string;
  prestador_pet_id: string;
  user_id: string;
  subcategoria: PetSubcategoriaKey | string;
  nome: string;
  descricao?: string | null;
  duracao_minutos: number;
  preco_porte_p: number;
  preco_porte_m: number;
  preco_porte_g: number;
  preco_porte_gg: number;
  adicionais: PetServicoAdicional[];
  atende_domicilio: boolean;
  atende_unidade: boolean;
  exige_vacinas_em_dia: boolean;
  ativo: boolean;
}

export interface PetComunidadePostRow {
  id: string;
  user_id: string;
  tipo: PetComunidadeTipo;
  titulo: string;
  descricao: string;
  especie: string;
  porte?: string | null;
  bairro_ou_praia: string;
  foto_url?: string | null;
  whatsapp_contato: string;
  nome_contato?: string | null;
  is_ong_ou_protetor: boolean;
  nome_ong?: string | null;
  status: "ativo" | "resolvido" | "oculto_admin";
  denuncias_count: number;
  motivo_ocultacao_admin?: string | null;
  created_at: string;
}

/**
 * Regra Opção 2 (Fail-Closed):
 * - Veterinário só pode aparecer na aba Veterinários ou aceitar atendimentos veterinários
 *   se `crmv_status === "approved"` e `ativo !== false`.
 */
export function isPetVetApproved(provider?: Pick<PrestadorPetRow, "crmv_status" | "ativo"> | null): boolean {
  if (!provider) return false;
  return provider.ativo !== false && provider.crmv_status === "approved";
}

/**
 * Verifica se o prestador oferece serviços comuns (não veterinários) liberados imediatamente.
 */
export function hasNonVetPetOffering(provider?: Pick<PrestadorPetRow, "tipo_perfil" | "subcategorias" | "ativo"> | null): boolean {
  if (!provider || provider.ativo === false) return false;
  const subs = Array.isArray(provider.subcategorias) ? provider.subcategorias : [];
  if (subs.some((s) => s !== "veterinario")) return true;
  return provider.tipo_perfil !== "veterinario";
}

/**
 * Calcula preço do serviço de acordo com o porte do Pet.
 */
export function resolvePetServicePriceByPorte(
  servico: Pick<PetServicoCatalogoRow, "preco_porte_p" | "preco_porte_m" | "preco_porte_g" | "preco_porte_gg">,
  porte: PetPorteKey,
): number {
  const map: Record<PetPorteKey, number> = {
    P: Number(servico.preco_porte_p || 0),
    M: Number(servico.preco_porte_m || servico.preco_porte_p || 0),
    G: Number(servico.preco_porte_g || servico.preco_porte_m || servico.preco_porte_p || 0),
    GG: Number(servico.preco_porte_gg || servico.preco_porte_g || servico.preco_porte_m || servico.preco_porte_p || 0),
  };
  return Math.round((Math.max(0, map[porte] ?? 0) + Number.EPSILON) * 100) / 100;
}

/**
 * Calcula split para Pedido de Casa de Ração (`pet_pedido`):
 * - Frete 100% da loja (0% comissão UBT sobre taxa_entrega).
 * - Taxa UBT (padrão 17,50%) incide EXCLUSIVAMENTE sobre subtotalProdutos.
 */
export function calculatePetPedidoSplit(
  subtotalProdutos: number,
  taxaEntrega: number,
  ubtFeePct = 17.5,
): {
  subtotalProdutos: number;
  taxaEntrega: number;
  valorTotal: number;
  ubtFeeAmount: number;
  providerNetAmount: number;
} {
  const safeSub = Math.max(0, Math.round((subtotalProdutos + Number.EPSILON) * 100) / 100);
  const safeFreight = Math.max(0, Math.round((taxaEntrega + Number.EPSILON) * 100) / 100);
  const ubtFeeAmount = Math.round(((safeSub * ubtFeePct) / 100 + Number.EPSILON) * 100) / 100;
  const providerNetAmount = Math.round(((safeSub - ubtFeeAmount + safeFreight) + Number.EPSILON) * 100) / 100;
  return {
    subtotalProdutos: safeSub,
    taxaEntrega: safeFreight,
    valorTotal: Math.round(((safeSub + safeFreight) + Number.EPSILON) * 100) / 100,
    ubtFeeAmount,
    providerNetAmount,
  };
}

export function formatPetBrl(value: number | null | undefined): string {
  const num = Number(value || 0);
  return `R$ ${num.toFixed(2).replace(".", ",")}`;
}

export function getPetSubcategoriaLabel(key: string): string {
  return PET_SUBCATEGORIAS.find((s) => s.key === key)?.label || key;
}

export function getPetCrmvStatusBadge(status: PetCrmvStatus): { label: string; tone: "emerald" | "amber" | "red" | "zinc" } {
  if (status === "approved") return { label: "CRMV Verificado ✓", tone: "emerald" };
  if (status === "pending") return { label: "CRMV em análise pela UBT", tone: "amber" };
  if (status === "rejected") return { label: "CRMV recusado — reenviar", tone: "red" };
  return { label: "Não aplicável", tone: "zinc" };
}
