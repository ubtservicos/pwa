/**
 * Registro Canônico das 14 Personas de Teste de Homologação (HML).
 *
 * REGRA PERMANENTE DE GOVERNANÇA PARA FUTURAS CATEGORIAS (OBRIGATÓRIA):
 * "Sempre que uma nova categoria/vertical for liberada na UBT (ex.: Beleza,
 * Casa & Reparos, Esportes & Bem-estar, Pets), adicionar a(s) persona(s) de teste
 * correspondente(s) em `hmlPersonasRegistry.ts` + `scripts/hml/seed-hml-personas.mjs`,
 * injetando-as exclusivamente em Homologação (`xqujubbqcfqxkfczbidq`) e disponíveis
 * apenas para `fepasantander@gmail.com` — NUNCA em Produção."
 */

export type HmlPersonaBadgeKind =
  | "Super Admin"
  | "Admin"
  | "PF"
  | "PJ"
  | "Prestador"
  | "Cooperativa";

export interface HmlPersonaDefinition {
  order: number;
  key: string;
  label: string;
  roleDescription: string;
  email: string;
  badge: HmlPersonaBadgeKind;
  vertical: string;
  defaultRoute: string;
  isFounderAccount?: boolean;
}

export const HML_PERSONAS_REGISTRY: readonly HmlPersonaDefinition[] = [
  {
    order: 1,
    key: "founder_super_admin",
    label: "Super Admin (Felipe · Conta Principal)",
    roleDescription: "Acesso total ao App e ao Painel Admin",
    email: "fepasantander@gmail.com",
    badge: "Super Admin",
    vertical: "Global",
    defaultRoute: "/app/home",
    isFounderAccount: true,
  },
  {
    order: 2,
    key: "hml_admin",
    label: "Admin / Operador Administrativo",
    roleDescription: "Acesso administrativo em /admin (não Super Admin)",
    email: "hml.admin@ubt.com.br",
    badge: "Admin",
    vertical: "Admin",
    defaultRoute: "/admin",
  },
  {
    order: 3,
    key: "hml_cliente",
    label: "Cliente PF (Comprar / Morador)",
    roleDescription: "PF limpa pronta para pedidos, corridas e Côco & Cia",
    email: "hml.cliente@ubt.com.br",
    badge: "PF",
    vertical: "Comprar",
    defaultRoute: "/app/home",
  },
  {
    order: 4,
    key: "estab_pizzas",
    label: "Gestor de Estabelecimento — Pizzaria (PJ)",
    roleDescription: "Teste Pizzaria · App Mobile-First de loja",
    email: "estabelecimento.pizzas@ubt.com.br",
    badge: "PJ",
    vertical: "Pizzas",
    defaultRoute: "/app/home",
  },
  {
    order: 5,
    key: "estab_adegas",
    label: "Gestor de Estabelecimento — Adega (PJ)",
    roleDescription: "Teste Adega · App Mobile-First de loja",
    email: "estabelecimento.adegas@ubt.com.br",
    badge: "PJ",
    vertical: "Adegas",
    defaultRoute: "/app/home",
  },
  {
    order: 6,
    key: "entregador_delivery",
    label: "Entregador Vinculado (PF — Delivery)",
    roleDescription: "Entregador PF vinculado às lojas de delivery",
    email: "entregador.pizzas@ubt.com.br",
    badge: "Prestador",
    vertical: "Delivery",
    defaultRoute: "/app/home",
  },
  {
    order: 7,
    key: "diarista_pf",
    label: "Diarista (PF)",
    roleDescription: "Diarista Teste aprovada em diarista_perfis",
    email: "diarista.teste@ubt.com.br",
    badge: "Prestador",
    vertical: "Diaristas",
    defaultRoute: "/app/prestador/home",
  },
  {
    order: 8,
    key: "mototaxista_pf",
    label: "Mototaxista (PF)",
    roleDescription: "Aprovado em prestador_mototaxi, pronto para ficar online",
    email: "hml.mototaxi@ubt.com.br",
    badge: "Prestador",
    vertical: "Mototaxi",
    defaultRoute: "/app/prestador/mototaxi/online",
  },
  {
    order: 9,
    key: "motorista_carro_pf",
    label: "Motorista de Carro (PF)",
    roleDescription: "Aprovado em prestador_carro, pronto para ficar online",
    email: "hml.carro@ubt.com.br",
    badge: "Prestador",
    vertical: "Carros",
    defaultRoute: "/app/prestador/carro/online",
  },
  {
    order: 10,
    key: "ambulante_pf",
    label: "Ambulante (PF)",
    roleDescription: "Aprovado em prestador_ambulante, pronto para ficar online",
    email: "hml.ambulante@ubt.com.br",
    badge: "Prestador",
    vertical: "Ambulantes",
    defaultRoute: "/app/prestador/ambulantes/online",
  },
  {
    order: 11,
    key: "gestor_assoc_coco",
    label: "Gestor de Associação / Cooperativa (PJ — Côco & Cia)",
    roleDescription: "Gestão operacional de Coleta Seletiva (/admin/coco)",
    email: "hml.gestor.coco@ubt.com.br",
    badge: "Cooperativa",
    vertical: "Côco & Cia",
    defaultRoute: "/admin/coco",
  },
  {
    order: 12,
    key: "coletor_caminhao_coco",
    label: "Coletor / Motorista de Caminhão — Côco & Cia (PF)",
    roleDescription: "José Coleta · Tela operacional do caminhão",
    email: "coco.coleta@ubt.com.br",
    badge: "Cooperativa",
    vertical: "Côco & Cia",
    defaultRoute: "/app/prestador/coco/online",
  },
  {
    order: 13,
    key: "arte_cultura_org",
    label: "Organização / Prestador de Arte & Cultura",
    roleDescription: "Aprovado em arte_cultura_organizacoes (0% / isento NFS-e)",
    email: "hml.arte.cultura@ubt.com.br",
    badge: "Prestador",
    vertical: "Arte & Cultura",
    defaultRoute: "/app/prestador/arte-cultura/eventos",
  },
  {
    order: 14,
    key: "pj_sem_vinculo",
    label: "PJ Recém-Cadastrado sem Vínculo Ativo",
    roleDescription: "CNPJ sem membership (regressão do fluxo PJ sem loop /login↔/admin)",
    email: "hml.pj.sem.vinculo@ubt.com.br",
    badge: "PJ",
    vertical: "Regressão PJ",
    defaultRoute: "/app/home",
  },
  {
    order: 15,
    key: "marinheiro_barcos",
    label: "Marinheiro (Barcos)",
    roleDescription: "Comandante titular de embarcações em /app/vender/barcos (Passeios, Táxi Boat e Encomendas)",
    email: "hml.marinheiro@ubt.com.br",
    badge: "Prestador",
    vertical: "Barcos",
    defaultRoute: "/app/vender/barcos",
  },
] as const;

export const HML_ALLOWED_PERSONA_EMAILS = new Set<string>(
  HML_PERSONAS_REGISTRY.map((p) => p.email.toLowerCase()),
);

export function findHmlPersonaByEmail(
  email?: string | null,
): HmlPersonaDefinition | undefined {
  const clean = String(email || "").trim().toLowerCase();
  if (!clean) return undefined;
  return HML_PERSONAS_REGISTRY.find((p) => p.email.toLowerCase() === clean);
}
