export type ProviderLandingSlug =
  | "pizzas"
  | "adegas"
  | "barcos"
  | "ambulantes"
  | "mototaxi"
  | "carros"
  | "diaristas"
  | "entregadores"
  | "pets";

export type ProfitScenarioId = "conservador" | "otimista" | "alta_temporada";
export type CommercialDefaultAccountMode = "pessoa_fisica" | "estabelecimento";

export interface ProviderComparisonRow {
  topic: string;
  other: string;
  ubt: string;
}

export interface ProviderProfitScenario {
  id: ProfitScenarioId;
  label: string;
  subtitle: string;
  totalPct: number;
  economiaTaxasPct: number;
  novosClientesPct: number;
  zeroCalotePinPct: number;
  economiaLabel: string;
  clientesLabel: string;
  pinLabel: string;
}

export interface ProviderLeverageExplanation {
  title: string;
  summary: string;
  exampleBefore: string;
  exampleAfter: string;
  takeAway: string;
}

export interface ProviderStepItem {
  number: "01" | "02" | "03" | "04";
  title: string;
  description: string;
}

export interface ProviderFaqItem {
  question: string;
  answer: string;
}

export interface CommercialWhyNowItem {
  tag: string;
  title: string;
  description: string;
}

export interface CommercialEcosystemBadge {
  id: string;
  emoji: string;
  title: string;
  subtitle: string;
}

export const UBT_LOCAL_CAMPAIGN_RIBBON =
  "O APP DE UBATUBA · 63 PRAIAS · 54 BAIRROS · 100% LOCAL";

export const UBT_LOCAL_ECONOMY_SLOGAN =
  "O dinheiro de Ubatuba gira na economia local!";

export const UBT_ECOSYSTEM_BADGES: [
  CommercialEcosystemBadge,
  CommercialEcosystemBadge,
  CommercialEcosystemBadge,
] = [
  {
    id: "indicou-ganhou",
    emoji: "🤝",
    title: "Indicou, Ganhou!",
    subtitle: "Compartilhe seu link e ganhe comissão",
  },
  {
    id: "associacoes-parceiras",
    emoji: "🏛️",
    title: "Associações Parceiras",
    subtitle: "Parte das vendas fortalece associações locais",
  },
  {
    id: "premios-todo-ano",
    emoji: "🏆",
    title: "Prêmios Todo Ano!",
    subtitle: "Sorteios garantidos em 01/05 e 01/11",
  },
];

export interface ProviderLandingConfig {
  slug: ProviderLandingSlug;
  aliases: string[];
  shortLabel: string;
  title: string;
  campaignCategoryUpper: string;
  badgeEmoji: string;
  defaultAccountMode: CommercialDefaultAccountMode;
  seoTitle: string;
  seoDescription: string;
  heroHeadline: string;
  heroSubheadline: string;
  heroPills: [string, string, string];
  comparisonCompetitorLabel: string;
  comparisonCtaHeadline: string;
  comparisonRows: ProviderComparisonRow[];
  leverageExplanation: ProviderLeverageExplanation;
  profitScenarios: Record<ProfitScenarioId, ProviderProfitScenario>;
  defaultMonthlyProfitBrl: number;
  minMonthlyProfitBrl: number;
  maxMonthlyProfitBrl: number;
  stepMonthlyProfitBrl: number;
  steps: [ProviderStepItem, ProviderStepItem, ProviderStepItem, ProviderStepItem];
  faqs: [ProviderFaqItem, ProviderFaqItem, ProviderFaqItem, ProviderFaqItem];
  whatsappPitch: string;
}

export const UBT_COMMERCIAL_TRANSPARENCY_NOTE =
  "Projeção ilustrativa baseada na estrutura de taxas da UBT (17,50% total · R$ 0 mensalidade) e ganhos operacionais. Resultados variam conforme demanda, custos próprios e disponibilidade.";

export const UBT_WHY_ENTER_NOW_HIGHLIGHTS: [
  CommercialWhyNowItem,
  CommercialWhyNowItem,
  CommercialWhyNowItem,
] = [
  {
    tag: "Posição de destaque",
    title: "Quem entra primeiro aparece no topo em Ubatuba",
    description:
      "Conquiste moradores e turistas desde já com vitrine local limpa, sem disputar espaço com centenas de anúncios pagos.",
  },
  {
    tag: "Risco zero",
    title: "R$ 0 de mensalidade e sem contrato de fidelidade",
    description:
      "Você cadastra grátis em menos de 2 minutos e só paga taxa quando uma venda ou corrida for concluída.",
  },
  {
    tag: "Proteção anti-calote",
    title: "Dinheiro retido antes e liberado só com PIN",
    description:
      "O cliente paga no app antes e o repasse fica garantido até a confirmação do PIN de 4 dígitos.",
  },
];

export const PROVIDER_LANDING_CATALOG: Record<ProviderLandingSlug, ProviderLandingConfig> = {
  pizzas: {
    slug: "pizzas",
    aliases: ["pizzarias", "pizzaria"],
    shortLabel: "Pizzas",
    title: "Pizzarias em Ubatuba",
    campaignCategoryUpper: "PIZZARIAS",
    badgeEmoji: "🍕",
    defaultAccountMode: "estabelecimento",
    seoTitle: "UBT Serviços para Pizzarias em Ubatuba · Até +55% de Lucro · R$ 0 Mensalidade",
    seoDescription:
      "Venda mais pizzas em Ubatuba pagando 17,50% (vs 27%+ nos grandes apps), R$ 0 de mensalidade, frete 100% da loja, cardápio por Foto com IA e entrega protegida por PIN.",
    heroHeadline: "Chega de entregar quase 30% do seu faturamento para apps de fora.",
    heroSubheadline:
      "Na UBT sua pizzaria paga R$ 0 de mensalidade, fica com 82,50% líquidos sobre os produtos, recebe 100% do frete e só entrega com pagamento já garantido por PIN de 4 dígitos.",
    heroPills: ["R$ 0 mensalidade", "82,50% no seu bolso + 100% frete", "Zero calote com PIN"],
    comparisonCompetitorLabel: "Grandes apps de delivery",
    comparisonCtaHeadline: "Pronto para parar de perder margem em taxas abusivas e comissão sobre frete?",
    comparisonRows: [
      {
        topic: "Taxa sobre os produtos",
        other: "27% a 30%+ com pacotes e taxas extras",
        ubt: "17,50% taxa total transparente (82,50% líquidos)",
      },
      {
        topic: "Mensalidade fixa",
        other: "R$ 130 a R$ 180/mês mesmo vendendo pouco",
        ubt: "R$ 0 de mensalidade — só paga quando vender",
      },
      {
        topic: "Taxa de entrega (Frete)",
        other: "Comissão descontada até sobre o frete",
        ubt: "Frete 100% da sua pizzaria (zero comissão)",
      },
      {
        topic: "Cadastro de cardápio",
        other: "Horas digitando sabores, bordas e tamanhos",
        ubt: "Importação por Foto (IA) ou Excel em 2 minutos",
      },
      {
        topic: "Transparência de preço",
        other: "Surpresas no repasse e descontos confusos",
        ubt: "Calculadora Bruto ↔ Líquido direto em cada sabor",
      },
      {
        topic: "Proteção contra trote e calote",
        other: "Pedido sai da cozinha sem garantia na porta",
        ubt: "Pagamento antecipado + PIN de 4 dígitos na entrega",
      },
    ],
    leverageExplanation: {
      title: "Conta na ponta do lápis: por que 10% menos taxa vira até +45% no lucro",
      summary:
        "Seu forno, aluguel, pizzaiolo e ingredientes já estão pagos. Quando um app grande cobra 27% + mensalidade e ainda morde o frete, ele come justamente a parte que seria o seu lucro líquido.",
      exampleBefore: "Em 25% de margem líquida, perder 10 pontos de comissão extra devora 40% do lucro real.",
      exampleAfter: "Na UBT, cada real economizado em taxa + frete integral cai direto no caixa da pizzaria.",
      takeAway: "Com o mesmo forno aceso, menos comissão + frete 100% seu + zero trote multiplicam seu lucro mensal.",
    },
    profitScenarios: {
      conservador: {
        id: "conservador",
        label: "Conservador",
        subtitle: "Baixa temporada · rotina estável de bairro",
        totalPct: 30,
        economiaTaxasPct: 14,
        novosClientesPct: 12,
        zeroCalotePinPct: 4,
        economiaLabel: "Economia de taxas (17,50% vs 27%+), R$ 0 mensalidade e frete 100% seu",
        clientesLabel: "Novos pedidos de moradores e turistas em Ubatuba",
        pinLabel: "Fim de pedidos falsos, trotes e contestações com PIN na entrega",
      },
      otimista: {
        id: "otimista",
        label: "Otimista",
        subtitle: "Finais de semana e feriados movimentados",
        totalPct: 45,
        economiaTaxasPct: 20,
        novosClientesPct: 19,
        zeroCalotePinPct: 6,
        economiaLabel: "Economia de taxas (17,50% vs 27%+), R$ 0 mensalidade e frete 100% seu",
        clientesLabel: "Meia-a-meia inteligente + bordas e bebidas elevando o ticket médio",
        pinLabel: "Margem protegida contra calote e retrabalho com PIN de 4 dígitos",
      },
      alta_temporada: {
        id: "alta_temporada",
        label: "Alta Temporada",
        subtitle: "Verão, Carnaval e férias em Ubatuba",
        totalPct: 55,
        economiaTaxasPct: 22,
        novosClientesPct: 26,
        zeroCalotePinPct: 7,
        economiaLabel: "Economia máxima em alto volume sem pagar comissão sobre frete",
        clientesLabel: "Turistas comprando direto pela vitrine local da UBT",
        pinLabel: "Zero prejuízo com entregas em casas de temporada via PIN",
      },
    },
    defaultMonthlyProfitBrl: 6000,
    minMonthlyProfitBrl: 1500,
    maxMonthlyProfitBrl: 30000,
    stepMonthlyProfitBrl: 500,
    steps: [
      {
        number: "01",
        title: "Cadastre sua pizzaria grátis",
        description: "Informe dados básicos, CNPJ/CPF e chave Pix/Mercado Pago em menos de 3 minutos.",
      },
      {
        number: "02",
        title: "Suba o cardápio por Foto (IA) ou Excel",
        description: "Tire foto do seu cardápio físico ou importe a planilha. Veja o valor Bruto e Líquido em cada pizza.",
      },
      {
        number: "03",
        title: "Receba pedidos já pagos",
        description: "Os pedidos entram na fila da cozinha com alerta sonoro somente após pagamento aprovado.",
      },
      {
        number: "04",
        title: "Entregue com PIN e receba no bolso",
        description: "Seu entregador confirma os 4 dígitos na porta e o repasse líquido + 100% do frete ficam garantidos.",
      },
    ],
    faqs: [
      {
        question: "Preciso pagar mensalidade ou fidelidade para testar a UBT?",
        answer: "Não. A mensalidade é R$ 0 e não existe contrato de exclusividade. Você só paga a taxa de 17,50% sobre os produtos quando uma venda é concluída.",
      },
      {
        question: "A UBT cobra comissão sobre a taxa de entrega?",
        answer: "Não! 100% do frete configurado vai direto para a sua pizzaria — zero retenção ou comissão da UBT sobre a entrega.",
      },
      {
        question: "Quanto tempo leva para cadastrar meus 40 sabores de pizza?",
        answer: "Cerca de 2 minutos. Você pode fotografar seu cardápio físico (leitura automática por IA) ou subir uma planilha Excel/CSV pronta.",
      },
      {
        question: "Como funciona o PIN de 4 dígitos na entrega?",
        answer: "O cliente paga antes no app e recebe um PIN de 4 dígitos. Na entrega, o entregador digita esse PIN para comprovar a entrega e evitar calote ou disputa indevida.",
      },
    ],
    whatsappPitch:
      "Olha essa página da UBT Serviços para Pizzarias em Ubatuba: R$ 0 mensalidade, frete 100% da loja, cardápio por foto com IA e projeção de +45% a mais de lucro:",
  },

  adegas: {
    slug: "adegas",
    aliases: ["adega", "bebidas"],
    shortLabel: "Adegas",
    title: "Adegas e Bebidas em Ubatuba",
    campaignCategoryUpper: "ADEGAS",
    badgeEmoji: "🍻",
    defaultAccountMode: "estabelecimento",
    seoTitle: "UBT Serviços para Adegas em Ubatuba · Até +55% de Lucro · Frete 100% Seu",
    seoDescription:
      "Venda combos, cervejas geladas e destilados em Ubatuba com R$ 0 mensalidade, 82,50% líquidos, frete 100% da adega, cadastro por Foto (IA)/Excel e entrega com PIN.",
    heroHeadline: "Chega de entregar quase 30% do faturamento da sua adega para apps de fora.",
    heroSubheadline:
      "R$ 0 de mensalidade, combos de alto ticket, opção Gelada/Natural, frete 100% da sua adega e pagamento antecipado liberado via PIN de 4 dígitos.",
    heroPills: ["R$ 0 mensalidade", "82,50% no seu bolso + 100% frete", "Zero calote com PIN"],
    comparisonCompetitorLabel: "Apps grandes e vendas soltas no WhatsApp",
    comparisonCtaHeadline: "Pronto para vender mais combos gelados mantendo 100% do frete no caixa?",
    comparisonRows: [
      {
        topic: "Taxa sobre bebidas",
        other: "25% a 28%+ com taxas escondidas",
        ubt: "17,50% taxa total clara (82,50% líquidos)",
      },
      {
        topic: "Mensalidade",
        other: "Custo fixo todo mês independente de venda",
        ubt: "R$ 0 de mensalidade — custo fixo zero",
      },
      {
        topic: "Taxa de entrega (Frete)",
        other: "App cobra taxa sobre o valor da entrega",
        ubt: "100% do frete fica com a sua adega",
      },
      {
        topic: "Combos e promoções",
        other: "Difícil montar kits e controlar temperatura",
        ubt: "Combos prontos + escolha Gelada/Natural + promoções",
      },
      {
        topic: "Cadastro de catálogo",
        other: "Cadastro manual item por item",
        ubt: "Foto do cardápio (IA), Excel ou catálogo oficial UBT",
      },
      {
        topic: "Extrato e segurança",
        other: "Calote na entrega noturna e falta de controle",
        ubt: "PIN de 4 dígitos + Extrato com Recibo, NFS-e e WhatsApp",
      },
    ],
    leverageExplanation: {
      title: "Conta na ponta do lápis: margem de bebida exige taxa justa e frete intacto",
      summary:
        "Em adegas, o custo da mercadoria pesa alto. Entregar 27% para um app + comissão sobre frete praticamente zera o lucro de cervejas e destilados.",
      exampleBefore: "Comissão abusiva + pedidos perdidos no WhatsApp lotado travam o lucro no pico da noite.",
      exampleAfter: "Na UBT você protege sua margem com 82,50% líquidos, frete integral e combos de ticket maior.",
      takeAway: "Menos taxa por pedido + combos que sobem o ticket médio + zero calote noturno elevam o lucro em até +55%.",
    },
    profitScenarios: {
      conservador: {
        id: "conservador",
        label: "Conservador",
        subtitle: "Movimento regular de semana em Ubatuba",
        totalPct: 30,
        economiaTaxasPct: 13,
        novosClientesPct: 13,
        zeroCalotePinPct: 4,
        economiaLabel: "Economia de comissão + R$ 0 mensalidade + frete 100% da adega",
        clientesLabel: "Novos clientes comprando direto na vitrine de Adegas",
        pinLabel: "Pedidos pagos antes com liberação via PIN na entrega",
      },
      otimista: {
        id: "otimista",
        label: "Otimista",
        subtitle: "Sexta, sábado e feriados com combos",
        totalPct: 45,
        economiaTaxasPct: 19,
        novosClientesPct: 20,
        zeroCalotePinPct: 6,
        economiaLabel: "Economia de taxas + calculadora Bruto ↔ Líquido por produto",
        clientesLabel: "Combos e bebidas geladas aumentando o ticket médio",
        pinLabel: "Zero prejuízo em entregas noturnas com PIN de 4 dígitos",
      },
      alta_temporada: {
        id: "alta_temporada",
        label: "Alta Temporada",
        subtitle: "Verão, Réveillon e Carnaval em Ubatuba",
        totalPct: 55,
        economiaTaxasPct: 21,
        novosClientesPct: 27,
        zeroCalotePinPct: 7,
        economiaLabel: "Alta escala mantendo 100% do frete no caixa da adega",
        clientesLabel: "Turistas em casas de temporada pedindo combos no app",
        pinLabel: "Proteção total contra cancelamentos falsos via PIN",
      },
    },
    defaultMonthlyProfitBrl: 5500,
    minMonthlyProfitBrl: 1500,
    maxMonthlyProfitBrl: 30000,
    stepMonthlyProfitBrl: 500,
    steps: [
      {
        number: "01",
        title: "Ative sua adega gratuitamente",
        description: "Faça o cadastro em minutos, sem mensalidade e sem contrato de exclusividade.",
      },
      {
        number: "02",
        title: "Monte catálogo, combos e temperatura",
        description: "Importe por Foto (IA) ou Excel, marque Gelada/Natural e crie combos promocionais.",
      },
      {
        number: "03",
        title: "Receba pedidos pagos no PIX ou Cartão",
        description: "A fila só aciona sua equipe quando o pagamento já está confirmado e protegido.",
      },
      {
        number: "04",
        title: "Confirme o PIN e acompanhe o Extrato",
        description: "Na entrega ou balcão, valide o PIN e tenha Recibo, NFS-e e envio rápido por WhatsApp.",
      },
    ],
    faqs: [
      {
        question: "Posso vender combos (ex.: destilado + energético + gelo)?",
        answer: "Sim! O módulo de Adegas da UBT tem suporte nativo a combos, promoções destacadas e escolha de temperatura Gelada ou Natural.",
      },
      {
        question: "A adega pode oferecer retirada no balcão além da entrega?",
        answer: "Sim, o cliente escolhe entre Entrega ou Retirada no balcão com o mesmo destaque na vitrine.",
      },
      {
        question: "E o frete, a UBT fica com alguma parte?",
        answer: "Zero. 100% do valor da taxa de entrega fica integralmente com a sua adega.",
      },
      {
        question: "Como eu sei quanto vou receber líquido em cada bebida?",
        answer: "O cardápio da adega já calcula Bruto ↔ Líquido em tempo real: digite quanto quer receber líquido e o sistema mostra o preço ideal.",
      },
    ],
    whatsappPitch:
      "Olha a UBT Serviços para Adegas em Ubatuba: R$ 0 mensalidade, frete 100% da adega, combos + foto do cardápio com IA e até +45% a mais de lucro:",
  },

  barcos: {
    slug: "barcos",
    aliases: ["barqueiros", "marinheiros", "nautica"],
    shortLabel: "Barcos",
    title: "Marinheiros e Barcos em Ubatuba",
    campaignCategoryUpper: "MARINHEIROS E BARCOS",
    badgeEmoji: "⛵",
    defaultAccountMode: "pessoa_fisica",
    seoTitle: "UBT Serviços para Barcos e Marinheiros em Ubatuba · Até +65% de Lucro",
    seoDescription:
      "Fature com Passeios, Táxi Boat e Encomendas Marítimas em Ubatuba. 82,50% líquidos, R$ 0 mensalidade, botão Mau Tempo sem multa e pagamento protegido por PIN no embarque.",
    heroHeadline: "Lote sua embarcação o ano inteiro: Passeios, Táxi Boat e Encomendas num só app.",
    heroSubheadline:
      "Chega de pagar 25%–30% para atravessadores e perder vaga por no-show. R$ 0 mensalidade, 82,50% no seu bolso, botão Mau Tempo sem multa e pagamento liberado no PIN do embarque.",
    heroPills: ["R$ 0 mensalidade", "82,50% no seu bolso · 3 rendas", "Zero no-show com PIN"],
    comparisonCompetitorLabel: "Agências, atravessadores e reservas no boca a boca",
    comparisonCtaHeadline: "Pronto para faturar em 3 modalidades sem depender de atravessadores?",
    comparisonRows: [
      {
        topic: "Comissão por passeio",
        other: "20% a 30% pagos para intermediários e quiosques",
        ubt: "17,50% taxa total — 82,50% líquidos direto para você",
      },
      {
        topic: "Fontes de faturamento",
        other: "Só passeios avulsos; barco parado nos dias fracos",
        ubt: "Passeios + Táxi Boat por píer + Encomendas Marítimas",
      },
      {
        topic: "Prejuízo por no-show",
        other: "Turista reserva no WhatsApp e não aparece no píer",
        ubt: "Pagamento antecipado retido + liberação no PIN do embarque",
      },
      {
        topic: "Segurança em mau tempo",
        other: "Pressão para sair ou dor de cabeça com estorno",
        ubt: "Botão Mau Tempo oficial: cancela sem multa e sem punição",
      },
      {
        topic: "Controle de quórum mínimo",
        other: "Prejuízo de combustível saindo com barco vazio",
        ubt: "O comandante decide o quórum mínimo de cada saída",
      },
      {
        topic: "Burocracia de cadastro",
        other: "Barreiras rígidas que travam embarcações locais",
        ubt: "Documentação não restritiva (opção 'Não possui' quando aplicável)",
      },
    ],
    leverageExplanation: {
      title: "Conta na ponta do lápis: barco parado custa caro; 3 modalidades + taxa menor mudam o jogo",
      summary:
        "Combustível, marina e manutenção são custos fixos da embarcação. Preencher horários ociosos com Táxi Boat e Encomendas, sem pagar 25%–30% para atravessadores nem perder vaga por no-show, multiplica o lucro do comandante.",
      exampleBefore: "Uma vaga perdida por no-show ou 25% de comissão para terceiros come metade do lucro da saída.",
      exampleAfter: "Na UBT cada reserva entra paga antes, o PIN libera no embarque e o barco fatura até entre passeios.",
      takeAway: "Mais saídas com quórum garantido + 3 fontes de renda + taxa justa = até +65% a mais de lucro.",
    },
    profitScenarios: {
      conservador: {
        id: "conservador",
        label: "Conservador",
        subtitle: "Média temporada · finais de semana e travessias",
        totalPct: 35,
        economiaTaxasPct: 12,
        novosClientesPct: 17,
        zeroCalotePinPct: 6,
        economiaLabel: "Menos comissão que atravessadores (17,50% vs 25%–30%) e R$ 0 mensalidade",
        clientesLabel: "Táxi Boat + Encomendas preenchendo horários ociosos no píer",
        pinLabel: "Fim das reservas furadas (no-show) com pagamento retido + PIN",
      },
      otimista: {
        id: "otimista",
        label: "Otimista",
        subtitle: "Passeios + Táxi Boat + Encomendas ativos",
        totalPct: 50,
        economiaTaxasPct: 16,
        novosClientesPct: 25,
        zeroCalotePinPct: 9,
        economiaLabel: "82,50% líquidos com transparência Bruto ↔ Líquido nas tarifas",
        clientesLabel: "3 modalidades trabalhando juntas + Combos Família e Grupo Fechado",
        pinLabel: "Embarque seguro e garantido via PIN de 4 dígitos",
      },
      alta_temporada: {
        id: "alta_temporada",
        label: "Alta Temporada",
        subtitle: "Verão e feriadões com píeres lotados em Ubatuba",
        totalPct: 65,
        economiaTaxasPct: 18,
        novosClientesPct: 36,
        zeroCalotePinPct: 11,
        economiaLabel: "Economia expressiva sobre o volume alto da temporada",
        clientesLabel: "Turistas reservando passeios, travessias e entregas para ilhas direto no app",
        pinLabel: "Zero calote e zero estorno injusto com PIN + botão Mau Tempo",
      },
    },
    defaultMonthlyProfitBrl: 8000,
    minMonthlyProfitBrl: 2000,
    maxMonthlyProfitBrl: 45000,
    stepMonthlyProfitBrl: 500,
    steps: [
      {
        number: "01",
        title: "Cadastre sua embarcação sem burocracia",
        description: "Informe tipo de barco, capacidade, píeres de embarque e documentos (com opção não restritiva).",
      },
      {
        number: "02",
        title: "Publique Passeios, Táxi Boat e Encomendas",
        description: "Defina preços Bruto ↔ Líquido, rotas por píer (Itaguá, Saco da Ribeira, Enseada, Toninhas e mais) e quórum.",
      },
      {
        number: "03",
        title: "Receba reservas já pagas no app",
        description: "O passageiro paga antes (PIX ou Cartão) e o valor fica reservado com segurança até o embarque.",
      },
      {
        number: "04",
        title: "Valide o PIN no embarque e receba",
        description: "Digite o PIN de 4 dígitos do passageiro no píer e o repasse de 82,50% é liberado na hora.",
      },
    ],
    faqs: [
      {
        question: "E se o mar virar ou der mau tempo no dia do passeio?",
        answer: "Você tem o botão oficial 'Mau Tempo' no painel do marinheiro: a saída é cancelada sem nenhuma multa ou penalidade para o comandante e o turista é estornado automaticamente.",
      },
      {
        question: "Sou obrigado a sair se tiver apenas 1 passageiro no passeio?",
        answer: "Não. O comandante define e decide o quórum mínimo de cada saída com total autonomia.",
      },
      {
        question: "Posso oferecer só Táxi Boat ou só Passeios, ou os três juntos?",
        answer: "Você escolhe livremente! Pode ativar Passeios, Táxi Boat e Encomendas Marítimas juntos ou apenas os que fizerem sentido para seu barco.",
      },
      {
        question: "Como funciona a proteção contra turistas que não aparecem no píer?",
        answer: "Toda reserva é paga antecipadamente no app e protegida pela política de cancelamento transparente + PIN de embarque de 4 dígitos.",
      },
    ],
    whatsappPitch:
      "Olha a UBT Serviços para Marinheiros e Barcos em Ubatuba: Passeios + Táxi Boat + Encomendas num só app, botão Mau Tempo sem multa e projeção de +50% a mais de lucro:",
  },

  ambulantes: {
    slug: "ambulantes",
    aliases: ["ambulante", "praia"],
    shortLabel: "Ambulantes",
    title: "Ambulantes de Praia em Ubatuba",
    campaignCategoryUpper: "AMBULANTES DE PRAIA",
    badgeEmoji: "🏖️",
    defaultAccountMode: "pessoa_fisica",
    seoTitle: "UBT Serviços para Ambulantes em Ubatuba · Até +55% de Lucro na Praia",
    seoDescription:
      "Venda na areia para turistas com vitrine digital, pagamento PIX e Cartão no app sem perder venda por troco ou maquininha, R$ 0 mensalidade e entrega protegida por PIN.",
    heroHeadline: "Venda na praia no PIX e Cartão sem perder cliente por troco ou falta de sinal.",
    heroSubheadline:
      "Sua vitrine digital aparece para turistas na areia que querem pedir agora. Pagamento PIX/Cartão no app, cardápio por Foto (IA) ou Excel, R$ 0 mensalidade e PIN contra calote.",
    heroPills: ["R$ 0 mensalidade", "82,50% no seu bolso", "Zero calote com PIN"],
    comparisonCompetitorLabel: "Venda só no grito + maquininha sem sinal",
    comparisonCtaHeadline: "Pronto para vender na areia com PIX e Cartão garantidos antes da entrega?",
    comparisonRows: [
      {
        topic: "Alcance na faixa de areia",
        other: "Só vende para quem você passa gritando na frente",
        ubt: "Vitrine digital visível para todos os turistas da praia",
      },
      {
        topic: "Pagamento na areia",
        other: "Perde venda sem troco ou com maquininha sem sinal",
        ubt: "PIX e Cartão direto no celular do cliente antes da entrega",
      },
      {
        topic: "Mensalidade e aluguel",
        other: "Aluguel de maquininha e taxas surpresa",
        ubt: "R$ 0 mensalidade — só 17,50% quando a venda acontece",
      },
      {
        topic: "Cadastro de produtos",
        other: "Cliente não sabe tudo que você carrega no carrinho",
        ubt: "Cardápio pronto em 2 min por Foto (IA) ou Excel",
      },
      {
        topic: "Combos e mais itens por pedido",
        other: "Turista compra 1 item avulso na pressa",
        ubt: "Cliente vê o cardápio inteiro e pede para a família toda",
      },
      {
        topic: "Segurança no recebimento",
        other: "Risco de fiado ou confusão no pagamento",
        ubt: "Pedido pago antes + confirmação rápida por PIN de 4 dígitos",
      },
    ],
    leverageExplanation: {
      title: "Conta na ponta do lápis: mais pedidos no mesmo turno de praia multiplicam seu lucro",
      summary:
        "Seu estoque, gelo e deslocamento até a praia já estão pagos. Cada turista que te encontra no app e paga no PIX/Cartão sem você perder a venda entra como lucro adicional limpo no mesmo dia de trabalho.",
      exampleBefore: "Turista sem dinheiro vivo ou longe do seu trajeto acaba não comprando de você.",
      exampleAfter: "Na UBT ele vê seus produtos no celular, paga na hora e você entrega direto no guarda-sol.",
      takeAway: "Mais vendas por hora de sol + ticket maior + zero perda de troco/calote = até +55% de lucro.",
    },
    profitScenarios: {
      conservador: {
        id: "conservador",
        label: "Conservador",
        subtitle: "Dias comuns de praia em Ubatuba",
        totalPct: 25,
        economiaTaxasPct: 6,
        novosClientesPct: 15,
        zeroCalotePinPct: 4,
        economiaLabel: "R$ 0 mensalidade e menos custos extras de maquininha",
        clientesLabel: "Turistas da faixa de areia te encontrando pelo app",
        pinLabel: "Pagamento confirmado antes da entrega com PIN",
      },
      otimista: {
        id: "otimista",
        label: "Otimista",
        subtitle: "Finais de semana ensolarados e feriados",
        totalPct: 40,
        economiaTaxasPct: 10,
        novosClientesPct: 24,
        zeroCalotePinPct: 6,
        economiaLabel: "Sem mensalidade fixa e controle transparente de cada venda",
        clientesLabel: "Famílias pedindo múltiplos itens direto pelo cardápio digital",
        pinLabel: "Zero venda perdida ou contestada com PIN de 4 dígitos",
      },
      alta_temporada: {
        id: "alta_temporada",
        label: "Alta Temporada",
        subtitle: "Verão e férias com praias cheias em Ubatuba",
        totalPct: 55,
        economiaTaxasPct: 12,
        novosClientesPct: 35,
        zeroCalotePinPct: 8,
        economiaLabel: "Escala de pedidos no pico do verão sem custo fixo",
        clientesLabel: "Alta demanda de turistas comprando direto do guarda-sol",
        pinLabel: "Entrega garantida e pagamento protegido via PIN",
      },
    },
    defaultMonthlyProfitBrl: 3500,
    minMonthlyProfitBrl: 1000,
    maxMonthlyProfitBrl: 18000,
    stepMonthlyProfitBrl: 250,
    steps: [
      {
        number: "01",
        title: "Faça seu cadastro grátis na UBT",
        description: "Crie sua conta de Ambulante em poucos minutos usando apenas seu celular.",
      },
      {
        number: "02",
        title: "Cadastre seus produtos por Foto (IA) ou Excel",
        description: "Fotografe sua tabela de preços ou monte seu cardápio de milho, açaí, bebidas, porções e mais.",
      },
      {
        number: "03",
        title: "Fique Online na praia onde está trabalhando",
        description: "Turistas próximos veem seus produtos, escolhem e pagam no PIX ou Cartão pelo app.",
      },
      {
        number: "04",
        title: "Entregue no guarda-sol e digite o PIN",
        description: "Confirme os 4 dígitos com o cliente e libere seus 82,50% líquidos com segurança total.",
      },
    ],
    faqs: [
      {
        question: "Preciso de CNPJ para trabalhar como Ambulante na UBT?",
        answer: "Não precisa de CNPJ. Você pode se cadastrar como Pessoa Física (CPF) de forma rápida e gratuita.",
      },
      {
        question: "Eu pago alguma coisa nos dias de chuva que não for para a praia?",
        answer: "Nada! A mensalidade é R$ 0. Só existe taxa de 17,50% quando você realiza uma venda pelo app.",
      },
      {
        question: "É difícil colocar meus produtos e preços no app?",
        answer: "Super simples: você pode tirar uma foto do seu cardápio ou placa de preços e a IA preenche tudo para você revisar.",
      },
      {
        question: "O cliente pode cancelar depois que eu já fui entregar?",
        answer: "O pagamento fica retido antes da entrega e é confirmado com o PIN de 4 dígitos no momento em que você entrega o pedido.",
      },
    ],
    whatsappPitch:
      "Olha a UBT Serviços para Ambulantes de Praia em Ubatuba: venda no PIX/Cartão pelo app, cardápio por foto com IA, R$ 0 mensalidade e até +40% a mais de lucro:",
  },

  mototaxi: {
    slug: "mototaxi",
    aliases: ["mototaxistas", "moto"],
    shortLabel: "Mototáxi",
    title: "Mototaxistas em Ubatuba",
    campaignCategoryUpper: "MOTOTAXISTAS",
    badgeEmoji: "🏍️",
    defaultAccountMode: "pessoa_fisica",
    seoTitle: "UBT Serviços para Mototaxistas em Ubatuba · Fique com 82,50% · Até +60% de Lucro",
    seoDescription:
      "Fique com 82,50% líquidos por corrida em Ubatuba (vs 60%–70% em apps de fora), R$ 0 mensalidade, demanda local e corrida paga antes com PIN contra calote.",
    heroHeadline: "Mesma gasolina, muito mais dinheiro no seu bolso em cada corrida.",
    heroSubheadline:
      "Chega de apps de fora descontando 30% a 40% do seu suor. Na UBT você fica com 82,50% líquidos, paga R$ 0 de mensalidade e roda com pagamento garantido por PIN.",
    heroPills: ["R$ 0 mensalidade", "82,50% no seu bolso", "Zero calote com PIN"],
    comparisonCompetitorLabel: "Apps nacionais de transporte",
    comparisonCtaHeadline: "Pronto para ficar com 82,50% de cada corrida rodando na mesma moto?",
    comparisonRows: [
      {
        topic: "Quanto fica no seu bolso",
        other: "Apps descontam 30% a 40% das corridas",
        ubt: "Você fica com 82,50% líquidos (taxa fixa de 17,50%)",
      },
      {
        topic: "Mensalidade ou taxa semanal",
        other: "Pacotes, bloqueios ou taxas de ponto",
        ubt: "R$ 0 de mensalidade — só paga quando rodar",
      },
      {
        topic: "Foco geográfico",
        other: "Algoritmo genérico sem olhar para Ubatuba",
        ubt: "100% feito para bairros, centro e praias de Ubatuba",
      },
      {
        topic: "Transparência do valor",
        other: "Desconto muda sem explicação de uma corrida para outra",
        ubt: "Valor transparente antes de aceitar cada chamada",
      },
      {
        topic: "Proteção contra calote",
        other: "Passageiro pede em dinheiro e gera prejuízo ou risco",
        ubt: "Corrida paga antes no app + liberação segura via PIN",
      },
    ],
    leverageExplanation: {
      title: "Conta na ponta do lápis: combustível e pneu são iguais — a diferença cai direto no lucro",
      summary:
        "A manutenção da moto, óleo, pneu e gasolina custam exatamente o mesmo rodando em qualquer app. Deixar de perder 15 a 22 pontos percentuais por corrida faz seu lucro livre disparar no fim do mês.",
      exampleBefore: "Entregar 35% da corrida para um app de fora obriga você a rodar horas extras só para empatar.",
      exampleAfter: "Com 82,50% líquidos na UBT, o dinheiro que sobra depois da gasolina cresce de 30% a 60%.",
      takeAway: "Mesma moto, menos desgaste e muito mais dinheiro livre no seu bolso todo mês.",
    },
    profitScenarios: {
      conservador: {
        id: "conservador",
        label: "Conservador",
        subtitle: "Rotina diária com moradores e comércio local",
        totalPct: 30,
        economiaTaxasPct: 16,
        novosClientesPct: 10,
        zeroCalotePinPct: 4,
        economiaLabel: "Você fica com 82,50% vs 60%–70% dos apps de fora",
        clientesLabel: "Chamadas extras de moradores em bairros de Ubatuba",
        pinLabel: "Corrida paga antes + PIN contra calote e desistência",
      },
      otimista: {
        id: "otimista",
        label: "Otimista",
        subtitle: "Pico de moradores + visitantes nos fins de semana",
        totalPct: 45,
        economiaTaxasPct: 22,
        novosClientesPct: 17,
        zeroCalotePinPct: 6,
        economiaLabel: "Economia direta de taxa sobre o mesmo consumo de gasolina",
        clientesLabel: "Menos tempo parado esperando corrida no ponto",
        pinLabel: "Recebimento garantido sem risco de troco ou fiado via PIN",
      },
      alta_temporada: {
        id: "alta_temporada",
        label: "Alta Temporada",
        subtitle: "Verão e trânsito intenso nas praias de Ubatuba",
        totalPct: 60,
        economiaTaxasPct: 25,
        novosClientesPct: 27,
        zeroCalotePinPct: 8,
        economiaLabel: "Máximo ganho líquido quando a moto é o transporte mais rápido",
        clientesLabel: "Turistas chamando mototáxi para fugir do trânsito nas praias",
        pinLabel: "Segurança total em corridas com visitantes via PIN de 4 dígitos",
      },
    },
    defaultMonthlyProfitBrl: 3200,
    minMonthlyProfitBrl: 1000,
    maxMonthlyProfitBrl: 12000,
    stepMonthlyProfitBrl: 200,
    steps: [
      {
        number: "01",
        title: "Cadastre-se grátis como Mototaxista",
        description: "Envie seus dados e documentos direto pelo celular em poucos minutos.",
      },
      {
        number: "02",
        title: "Conecte sua conta para receber",
        description: "Configure sua chave Pix e conta Mercado Pago para repasses transparentes.",
      },
      {
        number: "03",
        title: "Fique Online e aceite corridas pagas",
        description: "Veja origem, destino e valor claro antes de aceitar — sem surpresas.",
      },
      {
        number: "04",
        title: "Finalize com o PIN de 4 dígitos",
        description: "Ao concluir a corrida, confirme o PIN do passageiro e libere seus 82,50% líquidos.",
      },
    ],
    faqs: [
      {
        question: "Quanto a UBT desconta de cada corrida?",
        answer: "A taxa total é fixa e transparente: 17,50%. Você fica com 82,50% líquidos — muito acima dos apps de fora que chegam a descontar 30% a 40%.",
      },
      {
        question: "Posso continuar rodando em outros apps ou no meu ponto?",
        answer: "Sim! Zero exclusividade e R$ 0 de mensalidade. Você fica online na UBT nos horários que preferir.",
      },
      {
        question: "E se o passageiro tentar dar calote no final da corrida?",
        answer: "Na UBT o passageiro paga antes da conclusão e o valor fica retido com segurança; ao final, você valida o PIN de 4 dígitos para liberar seu repasse.",
      },
      {
        question: "Tem demanda o ano inteiro em Ubatuba?",
        answer: "Sim, a UBT conecta tanto moradores no dia a dia quanto turistas em feriados e alta temporada.",
      },
    ],
    whatsappPitch:
      "Olha a UBT Serviços para Mototaxistas em Ubatuba: você fica com 82,50% líquidos, R$ 0 mensalidade, corrida protegida por PIN e até +45% a mais de lucro:",
  },

  carros: {
    slug: "carros",
    aliases: ["motoristas", "carro"],
    shortLabel: "Carros",
    title: "Motoristas de Carro em Ubatuba",
    campaignCategoryUpper: "MOTORISTAS",
    badgeEmoji: "🚗",
    defaultAccountMode: "pessoa_fisica",
    seoTitle: "UBT Serviços para Motoristas em Ubatuba · 82,50% Líquidos · Até +60% de Lucro",
    seoDescription:
      "Dirija em Ubatuba ficando com 82,50% líquidos transparentes (vs 60%–70% em apps nacionais), R$ 0 mensalidade, foco nas praias e corrida protegida por PIN.",
    heroHeadline: "Mesma gasolina, muito mais dinheiro no seu bolso em cada corrida.",
    heroSubheadline:
      "Chega de repasses confusos nos apps nacionais. Na UBT você recebe 82,50% líquidos transparentes, paga R$ 0 de mensalidade, atende praias e bairros de Ubatuba e finaliza no PIN.",
    heroPills: ["R$ 0 mensalidade", "82,50% no seu bolso", "Zero calote com PIN"],
    comparisonCompetitorLabel: "Apps nacionais de corrida",
    comparisonCtaHeadline: "Pronto para rodar em Ubatuba com 82,50% fixos e transparência real?",
    comparisonRows: [
      {
        topic: "Repasse ao motorista",
        other: "Descontos variáveis de 30% a 40%+ por corrida",
        ubt: "82,50% líquidos fixos e transparentes direto para você",
      },
      {
        topic: "Mensalidade ou adesão",
        other: "Taxas confusas e promoções que não fecham a conta",
        ubt: "R$ 0 de mensalidade e regras claras desde o 1º dia",
      },
      {
        topic: "Demanda local em Ubatuba",
        other: "Suporte distante que não entende praias e temporada",
        ubt: "Plataforma 100% focada em moradores e turistas de Ubatuba",
      },
      {
        topic: "Segurança no pagamento",
        other: "Risco com pagamento em dinheiro e cancelamentos",
        ubt: "Pagamento antecipado retido + liberação via PIN de 4 dígitos",
      },
      {
        topic: "Autonomia",
        other: "Pressão de taxa de aceitação e bloqueios injustos",
        ubt: "Você dirige quando quiser, sem exclusividade",
      },
    ],
    leverageExplanation: {
      title: "Conta na ponta do lápis: o carro gasta o mesmo por km, mas seu lucro líquido dispara",
      summary:
        "Combustível, seguro, IPVA e revisão já saem do seu bolso. Quando a plataforma reduz a mordida de 35% para 17,50%, toda essa diferença vira lucro líquido real no fim da semana.",
      exampleBefore: "Rodar 10 horas entregando 35% da tarifa para um app nacional esmaga o ganho líquido por km.",
      exampleAfter: "Ficando com 82,50% líquidos na UBT, cada corrida rende muito mais sobre o mesmo tanque.",
      takeAway: "Mais lucro por km rodado + zero calote com PIN + demanda das praias = até +60% no seu bolso.",
    },
    profitScenarios: {
      conservador: {
        id: "conservador",
        label: "Conservador",
        subtitle: "Corridas diárias entre bairros e centro",
        totalPct: 30,
        economiaTaxasPct: 16,
        novosClientesPct: 10,
        zeroCalotePinPct: 4,
        economiaLabel: "82,50% líquidos vs repasses reduzidos dos apps nacionais",
        clientesLabel: "Demanda recorrente de moradores em Ubatuba",
        pinLabel: "Corridas pagas antecipadamente e confirmadas via PIN",
      },
      otimista: {
        id: "otimista",
        label: "Otimista",
        subtitle: "Finais de semana, pousadas e praias",
        totalPct: 45,
        economiaTaxasPct: 22,
        novosClientesPct: 17,
        zeroCalotePinPct: 6,
        economiaLabel: "Economia direta por km com taxa fixa de 17,50%",
        clientesLabel: "Corridas mais longas entre praias, rodoviária e pousadas",
        pinLabel: "Zero prejuízo por calote ou disputa indevida com PIN",
      },
      alta_temporada: {
        id: "alta_temporada",
        label: "Alta Temporada",
        subtitle: "Verão, feriados e alta ocupação hoteleira",
        totalPct: 60,
        economiaTaxasPct: 25,
        novosClientesPct: 27,
        zeroCalotePinPct: 8,
        economiaLabel: "Lucro líquido máximo sobre alto volume de corridas",
        clientesLabel: "Turistas sem carro circulando entre praias e restaurantes",
        pinLabel: "Segurança total no embarque/desembarque via PIN de 4 dígitos",
      },
    },
    defaultMonthlyProfitBrl: 4200,
    minMonthlyProfitBrl: 1200,
    maxMonthlyProfitBrl: 18000,
    stepMonthlyProfitBrl: 300,
    steps: [
      {
        number: "01",
        title: "Cadastre seu perfil e veículo grátis",
        description: "Preencha seus dados e documentos do carro direto pelo app, sem taxa de entrada.",
      },
      {
        number: "02",
        title: "Configure seu recebimento",
        description: "Cadastre sua chave Pix e vincule sua conta para repasses claros e rápidos.",
      },
      {
        number: "03",
        title: "Fique Online em Ubatuba",
        description: "Receba solicitações de moradores e turistas com preço transparente antes de aceitar.",
      },
      {
        number: "04",
        title: "Confirme o PIN e receba 82,50%",
        description: "Valide os 4 dígitos ao finalizar a viagem e garanta seu repasse sem calote.",
      },
    ],
    faqs: [
      {
        question: "A taxa de 17,50% muda de corrida para corrida como em outros apps?",
        answer: "Não! Na UBT o split é claro e transparente: 82,50% líquidos para o motorista e 17,50% taxa total da plataforma.",
      },
      {
        question: "Existe mensalidade ou exigência de exclusividade?",
        answer: "Nenhuma. Você paga R$ 0 de mensalidade e pode combinar a UBT com seus outros aplicativos livremente.",
      },
      {
        question: "Como funciona a garantia contra calote?",
        answer: "O cliente realiza o pagamento pelo app (PIX ou Cartão), o valor fica retido com segurança e é liberado para você assim que o PIN de 4 dígitos é confirmado.",
      },
      {
        question: "Consigo acompanhar exatamente quanto ganhei em cada corrida?",
        answer: "Sim, seu painel mostra o histórico completo de corridas e o status de liberação de cada repasse.",
      },
    ],
    whatsappPitch:
      "Olha a UBT Serviços para Motoristas de Carro em Ubatuba: 82,50% líquidos transparentes, R$ 0 mensalidade, corrida com PIN e até +45% a mais de lucro:",
  },

  diaristas: {
    slug: "diaristas",
    aliases: ["diarista"],
    shortLabel: "Diaristas",
    title: "Diaristas em Ubatuba",
    campaignCategoryUpper: "DIARISTAS",
    badgeEmoji: "✨",
    defaultAccountMode: "pessoa_fisica",
    seoTitle: "UBT Serviços para Diaristas em Ubatuba · Agenda Cheia e Até +50% de Lucro",
    seoDescription:
      "Lote sua agenda com moradores, pousadas e casas de temporada em Ubatuba. R$ 0 mensalidade, valor transparente antes de aceitar e pagamento garantido pela UBT.",
    heroHeadline: "Agenda cheia o ano todo em Ubatuba sem pagar mensalidade.",
    heroSubheadline:
      "Atenda moradores, pousadas e casas de temporada vendo todos os detalhes e o valor antes de aceitar. R$ 0 mensalidade, 82,50% no seu bolso e pagamento garantido no app.",
    heroPills: ["R$ 0 mensalidade", "82,50% no seu bolso", "Pagamento garantido + PIN"],
    comparisonCompetitorLabel: "Agências e indicação esporádica",
    comparisonCtaHeadline: "Pronta para preencher os dias vazios da semana com pagamento garantido?",
    comparisonRows: [
      {
        topic: "Preenchimento da agenda",
        other: "Dias vazios na semana dependendo só de indicação",
        ubt: "Demanda constante de moradores, pousadas e temporada",
      },
      {
        topic: "Comissão e mensalidade",
        other: "Agências retêm 25%–35% ou cobram taxa para indicar",
        ubt: "R$ 0 mensalidade e 82,50% líquidos garantidos",
      },
      {
        topic: "Clareza antes de aceitar",
        other: "Chega no imóvel sem saber metragem ou extras",
        ubt: "Veja tipo de faxina, metragem, adicionais e valor antes",
      },
      {
        topic: "Segurança no pagamento",
        other: "Risco de atraso, desmarque em cima da hora ou calote",
        ubt: "Pagamento garantido pela plataforma + check-in com PIN",
      },
      {
        topic: "Autonomia de dias e preços",
        other: "Agência impõe horário e valor da diária",
        ubt: "Você define seus preços, serviços e dias disponíveis",
      },
    ],
    leverageExplanation: {
      title: "Conta na ponta do lápis: menos dias parados + zero calote fazem sua renda saltar",
      summary:
        "Cada dia útil sem faxina marcada é renda perdida para sempre. Preenchendo apenas 1 a 2 dias extras por semana com casas de temporada e moradores — com pagamento garantido — seu ganho mensal sobe de 25% a 50%.",
      exampleBefore: "Depender só de indicação deixa buracos na agenda e expõe você a cancelamentos sem aviso.",
      exampleAfter: "Na UBT você recebe agendamentos pagos, vê todos os detalhes antes e controla sua própria agenda.",
      takeAway: "Mais diárias confirmadas + valor justo + zero risco de calote = até +50% a mais de lucro.",
    },
    profitScenarios: {
      conservador: {
        id: "conservador",
        label: "Conservador",
        subtitle: "Agenda regular com moradores de Ubatuba",
        totalPct: 25,
        economiaTaxasPct: 9,
        novosClientesPct: 13,
        zeroCalotePinPct: 3,
        economiaLabel: "R$ 0 mensalidade e taxa menor que agências tradicionais",
        clientesLabel: "Novas faxinas preenchendo dias livres da semana",
        pinLabel: "Pagamento confirmado na plataforma + check-in seguro com PIN",
      },
      otimista: {
        id: "otimista",
        label: "Otimista",
        subtitle: "Moradores + trocas de casas de temporada",
        totalPct: 35,
        economiaTaxasPct: 12,
        novosClientesPct: 18,
        zeroCalotePinPct: 5,
        economiaLabel: "82,50% líquidos com transparência total antes de aceitar",
        clientesLabel: "Demanda recorrente de imóveis de temporada e pousadas",
        pinLabel: "Zero prejuízo por cancelamento de última hora ou calote",
      },
      alta_temporada: {
        id: "alta_temporada",
        label: "Alta Temporada",
        subtitle: "Verão e feriados com alto giro de imóveis",
        totalPct: 50,
        economiaTaxasPct: 14,
        novosClientesPct: 29,
        zeroCalotePinPct: 7,
        economiaLabel: "Agenda cheia sem pagar mensalidade nem intermediários caros",
        clientesLabel: "Alta procura por limpeza pós-checkout em casas de praia",
        pinLabel: "Segurança total com clientes de fora via pagamento retido + PIN",
      },
    },
    defaultMonthlyProfitBrl: 3000,
    minMonthlyProfitBrl: 1000,
    maxMonthlyProfitBrl: 12000,
    stepMonthlyProfitBrl: 200,
    steps: [
      {
        number: "01",
        title: "Crie seu perfil de Diarista grátis",
        description: "Cadastre seus dados em minutos pelo celular, sem mensalidade e sem burocracia.",
      },
      {
        number: "02",
        title: "Configure seus serviços, preços e agenda",
        description: "Escolha os tipos de limpeza, seus valores e os dias/horários que deseja atender.",
      },
      {
        number: "03",
        title: "Aceite agendamentos já pagos",
        description: "Confira endereço, tamanho do imóvel e valor líquido antes de confirmar.",
      },
      {
        number: "04",
        title: "Faça check-in com PIN e receba garantido",
        description: "Ao chegar no local, informe o PIN de 4 dígitos do cliente e trabalhe tranquila com repasse garantido.",
      },
    ],
    faqs: [
      {
        question: "Eu escolho o preço da minha diária e os dias que quero trabalhar?",
        answer: "Sim! Você tem 100% de autonomia para definir seus valores, adicionais e horários livres na agenda.",
      },
      {
        question: "O cliente paga antes do serviço?",
        answer: "Sim. O pagamento é feito pela plataforma no agendamento, protegendo você contra calotes e atrasos.",
      },
      {
        question: "Preciso pagar mensalidade se eu viajar ou tirar folga?",
        answer: "Não. A mensalidade é R$ 0. Basta bloquear os dias na sua agenda e você não paga absolutamente nada.",
      },
      {
        question: "Para que serve o PIN no check-in?",
        answer: "O PIN de 4 dígitos confirma oficialmente o início do atendimento no imóvel e protege tanto a diarista quanto o cliente.",
      },
    ],
    whatsappPitch:
      "Olha a UBT Serviços para Diaristas em Ubatuba: agenda cheia com moradores e casas de temporada, R$ 0 mensalidade, pagamento garantido e até +35% a mais de lucro:",
  },

  entregadores: {
    slug: "entregadores",
    aliases: ["entregador", "motoboy"],
    shortLabel: "Entregadores",
    title: "Entregadores em Ubatuba",
    campaignCategoryUpper: "ENTREGADORES",
    badgeEmoji: "🛵",
    defaultAccountMode: "pessoa_fisica",
    seoTitle: "UBT Serviços para Entregadores em Ubatuba · Até +40% de Lucro · Zero Mensalidade",
    seoDescription:
      "Receba entregas diretas das Pizzarias e Adegas de Ubatuba na tela inicial, rode menos km vazio, pague R$ 0 mensalidade e confirme entregas rápido com PIN de 4 dígitos.",
    heroHeadline: "Mais entregas locais, menos km vazio e pagamento garantido no PIN.",
    heroSubheadline:
      "Receba chamadas diretas das Pizzarias e Adegas de Ubatuba na sua tela inicial, atenda múltiplas lojas parceiras com R$ 0 mensalidade e comprove cada entrega em segundos pelo PIN.",
    heroPills: ["R$ 0 mensalidade", "Direto das lojas na Home", "Zero calote com PIN"],
    comparisonCompetitorLabel: "Apps grandes ou entregas avulsas desorganizadas",
    comparisonCtaHeadline: "Pronto para rodar menos km vazio e receber entregas diretas na tela inicial?",
    comparisonRows: [
      {
        topic: "Chamadas de entrega",
        other: "Filas longas, bloqueio de praça e rotas espalhadas",
        ubt: "Entregas diretas das Pizzarias e Adegas na sua tela inicial",
      },
      {
        topic: "Km rodado vazio",
        other: "Deslocamentos longos sem retorno garantido",
        ubt: "Rotas locais em Ubatuba otimizando tempo e combustível",
      },
      {
        topic: "Mensalidade e taxas",
        other: "Descontos opacos e penalidades por recusa",
        ubt: "R$ 0 de mensalidade e transparência total no extrato",
      },
      {
        topic: "Confirmação na porta do cliente",
        other: "Discussão de 'não recebi' ou pedido sem prova",
        ubt: "PIN de 4 dígitos comprova a entrega na hora",
      },
      {
        topic: "Múltiplas lojas parceiras",
        other: "Preso a um único balcão em dias fracos",
        ubt: "Atenda várias Pizzarias e Adegas parceiras pelo mesmo app",
      },
    ],
    leverageExplanation: {
      title: "Conta na ponta do lápis: menos tempo parado e menos km vazio sobram direto no bolso",
      summary:
        "Para quem entrega de moto ou bike, o que derruba o lucro é ficar parado esperando pedido ou queimar gasolina voltando vazio. Com chamadas diretas de Pizzarias e Adegas de Ubatuba e prova de entrega via PIN, você faz mais entregas por turno gastando menos.",
      exampleBefore: "Esperar horas sem chamada ou perder tempo com problema na entrega reduz seu ganho por hora.",
      exampleAfter: "Na UBT você visualiza as entregas na Home, faz mais rotas por noite e comprova tudo com PIN.",
      takeAway: "Mais entregas por turno + menos combustível desperdiçado + zero dor de cabeça = até +40% de lucro.",
    },
    profitScenarios: {
      conservador: {
        id: "conservador",
        label: "Conservador",
        subtitle: "Noites comuns atendendo lojas do bairro",
        totalPct: 20,
        economiaTaxasPct: 7,
        novosClientesPct: 10,
        zeroCalotePinPct: 3,
        economiaLabel: "R$ 0 mensalidade e menos combustível queimado em deslocamento vazio",
        clientesLabel: "Mais entregas encaixadas por turno com lojas parceiras",
        pinLabel: "Zero prejuízo por contestação de entrega graças ao PIN",
      },
      otimista: {
        id: "otimista",
        label: "Otimista",
        subtitle: "Sexta a domingo com Pizzarias e Adegas aquecidas",
        totalPct: 30,
        economiaTaxasPct: 10,
        novosClientesPct: 15,
        zeroCalotePinPct: 5,
        economiaLabel: "Mais entregas por litro de gasolina em rotas locais",
        clientesLabel: "Múltiplas Pizzarias e Adegas acionando direto sua Home",
        pinLabel: "Prova instantânea de entrega com PIN de 4 dígitos",
      },
      alta_temporada: {
        id: "alta_temporada",
        label: "Alta Temporada",
        subtitle: "Verão e feriadões com delivery no máximo",
        totalPct: 40,
        economiaTaxasPct: 12,
        novosClientesPct: 22,
        zeroCalotePinPct: 6,
        economiaLabel: "Alta produtividade sem mensalidade nem bloqueio de praça",
        clientesLabel: "Fluxo contínuo de entregas de pizzas e bebidas em Ubatuba",
        pinLabel: "Segurança total em condomínios e casas de temporada via PIN",
      },
    },
    defaultMonthlyProfitBrl: 2800,
    minMonthlyProfitBrl: 800,
    maxMonthlyProfitBrl: 10000,
    stepMonthlyProfitBrl: 200,
    steps: [
      {
        number: "01",
        title: "Cadastre-se grátis como Entregador",
        description: "Faça seu cadastro rápido pelo celular, com R$ 0 de mensalidade.",
      },
      {
        number: "02",
        title: "Vincule-se às Pizzarias e Adegas de Ubatuba",
        description: "Receba convites de lojas parceiras e acompanhe tudo no seu painel de entregas.",
      },
      {
        number: "03",
        title: "Aceite entregas direto na tela inicial",
        description: "Veja loja, endereço do cliente e rota já na Home para sair sem perder tempo.",
      },
      {
        number: "04",
        title: "Digite o PIN de 4 dígitos e finalize",
        description: "Confirme o PIN na entrega, proteja seu trabalho e acompanhe seu extrato transparente.",
      },
    ],
    faqs: [
      {
        question: "Preciso pagar mensalidade para receber entregas na UBT?",
        answer: "Não! O uso da plataforma para entregadores tem R$ 0 de mensalidade.",
      },
      {
        question: "Posso atender mais de uma Pizzaria ou Adega ao mesmo tempo?",
        answer: "Sim! Você pode estar vinculado a múltiplas lojas parceiras em Ubatuba e gerenciar suas saídas direto na tela inicial.",
      },
      {
        question: "Por que o PIN de 4 dígitos ajuda o entregador?",
        answer: "Porque elimina discussões de 'pedido não entregue'. Ao digitar o PIN do cliente na porta, sua entrega fica 100% comprovada no sistema.",
      },
      {
        question: "Os pedidos já saem pagos pelo cliente?",
        answer: "Sim! Na UBT o cliente paga pelo app antes do preparo — você não precisa ficar carregando troco ou maquininha.",
      },
    ],
    whatsappPitch:
      "Olha a UBT Serviços para Entregadores em Ubatuba: entregas diretas de Pizzarias e Adegas na tela inicial, R$ 0 mensalidade, PIN de 4 dígitos e até +30% a mais de lucro:",
  },

  pets: {
    slug: "pets",
    aliases: ["pet", "petshop", "veterinarios", "dogwalker", "racao"],
    shortLabel: "Pets",
    title: "UBT Pets para Lojas, Profissionais e Veterinários em Ubatuba",
    campaignCategoryUpper: "PETS",
    badgeEmoji: "🐾",
    defaultAccountMode: "pessoa_fisica",
    seoTitle: "UBT Pets Ubatuba — Casas de Ração, Banho & Tosa, Dog Walker e Veterinários CRMV",
    seoDescription:
      "Venda rações com frete 100% da loja ou atenda em Banho & Tosa, Dog Walker, Hotel e Veterinário CRMV Verificado com R$ 0 mensalidade e pagamento protegido com PIN em Ubatuba.",
    heroHeadline: "Venda mais para tutores de Ubatuba — com frete 100% da loja e pagamento protegido!",
    heroSubheadline:
      "Casas de Ração (CNPJ), Banho & Tosa, Dog Walkers, Pet Sitters, Hotéis (PF ou PJ) e Veterinários com selo CRMV Verificado ✓ em um único app local.",
    heroPills: [
      "R$ 0 mensalidade · 82,50% líquidos",
      "Frete 100% da loja em Rações",
      "Escrow + PIN de 4 dígitos anti-calote",
    ],
    comparisonCompetitorLabel: "Apps Nacionais / Venda Solta",
    comparisonCtaHeadline: "Compare por que Pet Shops, Autônomos e Veterinários escolhem a UBT",
    comparisonRows: [
      {
        topic: "Comissão sobre vendas / serviços",
        other: "23% a 30% + mensalidade fixa",
        ubt: "17,50% total · R$ 0 de mensalidade",
      },
      {
        topic: "Taxa de entrega (Casas de Ração)",
        other: "App morde parte do frete",
        ubt: "Frete 100% da loja (0% comissão UBT)",
      },
      {
        topic: "Proteção contra faltas e calotes",
        other: "Agenda fura sem garantia",
        ubt: "Pagamento antecipado retido + PIN 4 dígitos",
      },
      {
        topic: "Cadastro de catálogo de rações",
        other: "Manual e demorado item por item",
        ubt: "Importação por Foto IA ou Excel + Bruto↔Líquido",
      },
      {
        topic: "Credibilidade para Veterinários",
        other: "Misturado com perfis sem registro",
        ubt: "Validação real do CRMV + Selo CRMV Verificado ✓",
      },
    ],
    leverageExplanation: {
      title: "Como você ganha até +32% a mais de lucro na UBT Pets",
      summary:
        "Ao combinar comissão justa (17,50% com R$ 0 mensalidade), frete 100% preservado para sua loja e proteção Escrow + PIN contra faltas no banho, passeio ou consulta, cada atendimento rende muito mais.",
      exampleBefore: "Em outros apps: R$ 10.000/mês sofrem até 27% de desconto + mensalidade + cancelamentos em cima da hora.",
      exampleAfter: "Na UBT Pets: você mantém 82,50% líquidos, 100% do frete nas entregas de ração e recebe cada agendamento já pago com PIN.",
      takeAway: "Mais clientes de Ubatuba, zero mensalidade e agenda protegida o ano inteiro.",
    },
    profitScenarios: {
      conservador: {
        id: "conservador",
        label: "Conservador",
        subtitle: "Baixa temporada / início",
        totalPct: 18,
        economiaTaxasPct: 8,
        novosClientesPct: 6,
        zeroCalotePinPct: 4,
        economiaLabel: "Economia em taxas & frete",
        clientesLabel: "Novos tutores locais",
        pinLabel: "Fim das faltas sem aviso",
      },
      otimista: {
        id: "otimista",
        label: "Otimista",
        subtitle: "Ritmo constante o ano todo",
        totalPct: 32,
        economiaTaxasPct: 12,
        novosClientesPct: 13,
        zeroCalotePinPct: 7,
        economiaLabel: "Economia em taxas & frete",
        clientesLabel: "Carteirinha + recorrência",
        pinLabel: "Escrow + PIN anti-calote",
      },
      alta_temporada: {
        id: "alta_temporada",
        label: "Alta Temporada",
        subtitle: "Feriados & verão com turistas com pets",
        totalPct: 48,
        economiaTaxasPct: 14,
        novosClientesPct: 24,
        zeroCalotePinPct: 10,
        economiaLabel: "Economia em taxas & frete",
        clientesLabel: "Turistas + hotéis/vets 24h",
        pinLabel: "Escrow + PIN 100% garantido",
      },
    },
    defaultMonthlyProfitBrl: 6000,
    minMonthlyProfitBrl: 1500,
    maxMonthlyProfitBrl: 40000,
    stepMonthlyProfitBrl: 500,
    steps: [
      {
        number: "01",
        title: "Cadastre-se como PF ou CNPJ",
        description:
          "Autônomo (Banho & Tosa, Dog Walker, Pet Sitter, Vet PF) ou Estabelecimento (Casa de Ração, Pet Shop, Clínica ou Hotel).",
      },
      {
        number: "02",
        title: "Monte seu catálogo em minutos",
        description:
          "Suba rações por Foto IA ou Excel, defina preços por porte P/M/G/GG com calculadora Bruto ↔ Líquido (82,50%).",
      },
      {
        number: "03",
        title: "Opere na hora (e CRMV para Vets)",
        description:
          "Lojas e serviços comuns já operam imediatamente. Veterinários enviam CRMV para liberar o selo CRMV Verificado ✓.",
      },
      {
        number: "04",
        title: "Valide o PIN de 4 dígitos e receba",
        description:
          "Cliente paga antecipado. Digite o PIN na entrega ou check-in e o repasse é liberado na hora com NFS-e automática.",
      },
    ],
    faqs: [
      {
        question: "Casas de Ração e Banho & Tosa precisam esperar aprovação para começar?",
        answer: "Não! Lojas de ração, pet shops, banho & tosa, dog walkers, pet sitters e hotéis já operam imediatamente após o cadastro. Apenas a subcategoria Veterinário exige validação prévia do CRMV.",
      },
      {
        question: "A UBT cobra comissão sobre o frete das Casas de Ração?",
        answer: "Zero! 100% da taxa de entrega vai integralmente para a loja. A taxa da plataforma incide apenas sobre o valor dos produtos.",
      },
      {
        question: "Como funciona a validação para Veterinários?",
        answer: "O profissional informa número/UF do CRMV (e CRMV-PJ/RT se clínica) e envia foto da carteira + selfie segurando o documento. Após conferência do Admin UBT, recebe o selo CRMV Verificado ✓.",
      },
      {
        question: "A aba de Adoção e Pet Perdido tem alguma taxa?",
        answer: "Nenhuma! A comunidade de Adoção Responsável e Pet Perdido/Encontrado é 100% gratuita (R$ 0) para tutores, ONGs e protetores de Ubatuba.",
      },
    ],
    whatsappPitch:
      "Olha a UBT Pets em Ubatuba: Casas de Ração com frete 100% loja, Banho & Tosa, Dog Walker, Hotel e Veterinários CRMV Verificado com R$ 0 mensalidade e PIN anti-calote:",
  },
};

export const PROVIDER_LANDING_LIST: ProviderLandingConfig[] = [
  PROVIDER_LANDING_CATALOG.pizzas,
  PROVIDER_LANDING_CATALOG.adegas,
  PROVIDER_LANDING_CATALOG.barcos,
  PROVIDER_LANDING_CATALOG.pets,
  PROVIDER_LANDING_CATALOG.ambulantes,
  PROVIDER_LANDING_CATALOG.mototaxi,
  PROVIDER_LANDING_CATALOG.carros,
  PROVIDER_LANDING_CATALOG.diaristas,
  PROVIDER_LANDING_CATALOG.entregadores,
];

export const PROVIDER_LANDING_ALIAS_MAP: Record<string, ProviderLandingSlug> =
  PROVIDER_LANDING_LIST.reduce<Record<string, ProviderLandingSlug>>((acc, item) => {
    for (const alias of item.aliases) {
      acc[alias] = item.slug;
    }
    return acc;
  }, {});

export function getProviderLandingBySlug(
  slug?: string | null,
): ProviderLandingConfig | null {
  if (!slug) return null;
  const normalized = slug.trim().toLowerCase();
  if (normalized in PROVIDER_LANDING_CATALOG) {
    return PROVIDER_LANDING_CATALOG[normalized as ProviderLandingSlug];
  }
  const canonical = PROVIDER_LANDING_ALIAS_MAP[normalized];
  return canonical ? PROVIDER_LANDING_CATALOG[canonical] : null;
}

export function computeExtraProfitEstimate(
  monthlyProfitBrl: number,
  totalPct: number,
): { extraMonthlyBrl: number; extraYearlyBrl: number; projectedMonthlyBrl: number } {
  const safeBase = Number.isFinite(monthlyProfitBrl) && monthlyProfitBrl > 0 ? monthlyProfitBrl : 0;
  const safePct = Number.isFinite(totalPct) && totalPct > 0 ? totalPct : 0;
  const extraMonthlyBrl = Math.round((safeBase * safePct) / 100);
  return {
    extraMonthlyBrl,
    extraYearlyBrl: extraMonthlyBrl * 12,
    projectedMonthlyBrl: Math.round(safeBase + extraMonthlyBrl),
  };
}
