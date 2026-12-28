import type { ProviderLandingSlug } from "./providerLandingCatalog";

export interface CategoryHeroIllustrationProps {
  slug: ProviderLandingSlug;
  theme?: "light" | "dark";
}

const ACCESSIBLE_TITLES: Record<ProviderLandingSlug, string> = {
  pizzas: "Ilustração UBT Pizzas: forno a lenha, pizza artesanal quente e entrega em Ubatuba",
  adegas: "Ilustração UBT Adegas: cooler gelado com bebidas, combos promocionais e entrega rápida",
  barcos: "Ilustração UBT Barcos: embarcação no mar verde-esmeralda de Ubatuba com passeios, táxi boat e encomendas",
  ambulantes: "Ilustração UBT Ambulantes: guarda-sol na praia de Ubatuba, cooler de bebidas e pagamento PIX no celular",
  mototaxi: "Ilustração UBT Mototáxi: mototaxista na estrada costeira de Ubatuba com palmeiras e mar",
  carros: "Ilustração UBT Carros: motorista rodando na orla de Ubatuba com praia e montanhas ao fundo",
  diaristas: "Ilustração UBT Diaristas: casa de temporada ensolarada em Ubatuba com agenda cheia e brilho de limpeza",
  entregadores: "Ilustração UBT Entregadores: bag de entrega, rota local entre lojas e cliente com escudo PIN de 4 dígitos",
  pets: "Ilustração UBT Pets: casa de ração, banho e tosa, veterinário com selo CRMV verificado e pagamento protegido com PIN",
};

export default function CategoryHeroIllustration({
  slug,
  theme = "light",
}: CategoryHeroIllustrationProps) {
  const title = ACCESSIBLE_TITLES[slug];
  const isLight = theme === "light";

  return (
    <div
      data-testid="commercial-hero-illustration"
      data-category={slug}
      data-theme={theme}
      className={
        isLight
          ? "relative overflow-hidden rounded-3xl border-2 border-emerald-500/35 bg-white p-1.5 shadow-xl shadow-emerald-950/10 ring-1 ring-emerald-500/15"
          : "relative overflow-hidden rounded-3xl border border-[#00E676]/35 bg-[#0B0D10] shadow-2xl shadow-[#00E676]/15"
      }
    >
      <div className={isLight ? "overflow-hidden rounded-[1.15rem]" : ""}>
      <svg
        viewBox="0 0 480 320"
        role="img"
        aria-label={title}
        className="block h-auto w-full select-none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <title>{title}</title>

        {slug === "pizzas" && (
          <g>
            <defs>
              <linearGradient id="pz-bg" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#1B120C" />
                <stop offset="55%" stopColor="#121215" />
                <stop offset="100%" stopColor="#09150E" />
              </linearGradient>
              <radialGradient id="pz-fire" cx="50%" cy="60%" r="55%">
                <stop offset="0%" stopColor="#FACC15" stopOpacity="0.85" />
                <stop offset="50%" stopColor="#F97316" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#EA580C" stopOpacity="0" />
              </radialGradient>
            </defs>
            <rect width="480" height="320" fill="url(#pz-bg)" />
            {/* Silhueta montanhas de Ubatuba + lua/brilho */}
            <path d="M0 245 Q90 210 180 232 T360 220 T480 238 L480 320 L0 320 Z" fill="#0F1713" />
            <circle cx="388" cy="74" r="56" fill="#00E676" opacity="0.09" />
            {/* Forno a lenha */}
            <path d="M44 252 L44 148 C44 92 184 92 184 148 L184 252 Z" fill="#27201C" stroke="#523A28" strokeWidth="4" />
            <path d="M68 242 L68 168 C68 128 160 128 160 168 L160 242 Z" fill="#120B07" />
            <ellipse cx="114" cy="204" rx="58" ry="44" fill="url(#pz-fire)" />
            {/* Chamas do forno */}
            <path d="M88 228 C82 204 98 188 106 170 C112 188 122 182 126 168 C140 188 144 208 136 228 Z" fill="#F97316" />
            <path d="M98 228 C96 212 106 200 113 188 C122 200 128 212 126 228 Z" fill="#FACC15" />
            {/* Pá de madeira + Pizza artesanal saindo quente */}
            <rect x="118" y="220" width="212" height="12" rx="6" fill="#B45309" />
            <ellipse cx="272" cy="202" rx="88" ry="42" fill="#D97706" stroke="#F59E0B" strokeWidth="5" />
            <ellipse cx="272" cy="199" rx="74" ry="33" fill="#DC2626" />
            <ellipse cx="272" cy="198" rx="68" ry="29" fill="#FDE047" />
            {/* Fatias / pepperoni / manjericão */}
            <line x1="204" y1="198" x2="340" y2="198" stroke="#CA8A04" strokeWidth="1.8" opacity="0.6" />
            <line x1="272" y1="169" x2="272" y2="227" stroke="#CA8A04" strokeWidth="1.8" opacity="0.6" />
            <circle cx="242" cy="188" r="9" fill="#B91C1C" />
            <circle cx="298" cy="185" r="10" fill="#B91C1C" />
            <circle cx="268" cy="208" r="9" fill="#B91C1C" />
            <circle cx="312" cy="207" r="8" fill="#B91C1C" />
            <circle cx="232" cy="208" r="8" fill="#B91C1C" />
            <ellipse cx="256" cy="192" rx="7" ry="4" transform="rotate(-20 256 192)" fill="#16A34A" />
            <ellipse cx="288" cy="199" rx="7" ry="4" transform="rotate(24 288 199)" fill="#22C55E" />
            <ellipse cx="274" cy="181" rx="6" ry="3.5" fill="#16A34A" />
            {/* Vapor quente */}
            <path d="M242 152 Q234 136 244 122" stroke="#FDE68A" strokeWidth="3" strokeLinecap="round" fill="none" opacity="0.7" />
            <path d="M272 146 Q264 128 274 114" stroke="#FDE68A" strokeWidth="3" strokeLinecap="round" fill="none" opacity="0.85" />
            <path d="M302 152 Q294 136 304 122" stroke="#FDE68A" strokeWidth="3" strokeLinecap="round" fill="none" opacity="0.7" />
            {/* Moto entregador local silhueta */}
            <g transform="translate(348 232)">
              <circle cx="18" cy="34" r="12" fill="#09090B" stroke="#00E676" strokeWidth="3" />
              <circle cx="76" cy="34" r="12" fill="#09090B" stroke="#00E676" strokeWidth="3" />
              <path d="M18 34 L38 18 L66 18 L76 34" stroke="#E4E4E7" strokeWidth="4" fill="none" strokeLinecap="round" />
              <rect x="10" y="2" width="24" height="18" rx="4" fill="#00E676" />
              <text x="22" y="14" textAnchor="middle" fill="#09090B" fontSize="8" fontWeight="900" fontFamily="sans-serif">UBT</text>
            </g>
            {/* Selos flutuantes */}
            <g transform="translate(22 20)">
              <rect width="234" height="36" rx="18" fill="#09090B" fillOpacity="0.9" stroke="#00E676" strokeWidth="1.5" />
              <circle cx="18" cy="18" r="5" fill="#00E676" />
              <text x="32" y="22" fill="#FFFFFF" fontSize="12" fontWeight="800" fontFamily="sans-serif">+55% lucro · Frete 100% seu</text>
            </g>
            <g transform="translate(310 24)">
              <rect width="148" height="34" rx="17" fill="#FACC15" />
              <text x="74" y="21" textAnchor="middle" fill="#09090B" fontSize="11" fontWeight="900" fontFamily="sans-serif">PIN ANTI-CALOTE</text>
            </g>
          </g>
        )}

        {slug === "adegas" && (
          <g>
            <defs>
              <linearGradient id="ad-bg" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#140D24" />
                <stop offset="55%" stopColor="#10151C" />
                <stop offset="100%" stopColor="#071A14" />
              </linearGradient>
              <linearGradient id="ad-ice" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#67E8F9" />
                <stop offset="100%" stopColor="#0891B2" />
              </linearGradient>
            </defs>
            <rect width="480" height="320" fill="url(#ad-bg)" />
            <circle cx="240" cy="170" r="130" fill="#06B6D4" opacity="0.1" />
            <path d="M0 264 Q120 246 240 260 T480 250 L480 320 L0 320 Z" fill="#0D151B" />
            {/* Garrafas e latas no cooler */}
            <g transform="translate(152 82)">
              {/* Garrafa verde */}
              <rect x="24" y="42" width="32" height="92" rx="10" fill="#10B981" stroke="#34D399" strokeWidth="2" />
              <rect x="33" y="10" width="14" height="36" rx="4" fill="#059669" />
              <rect x="31" y="6" width="18" height="7" rx="3" fill="#FACC15" />
              <rect x="28" y="68" width="24" height="24" rx="4" fill="#09090B" opacity="0.6" />
              {/* Garrafa destilado âmbar */}
              <rect x="74" y="28" width="44" height="106" rx="10" fill="#D97706" stroke="#FBBF24" strokeWidth="2.5" />
              <rect x="88" y="2" width="16" height="30" rx="4" fill="#B45309" />
              <rect x="86" y="0" width="20" height="7" rx="3" fill="#FDE047" />
              <rect x="82" y="62" width="28" height="32" rx="5" fill="#FEF3C7" />
              <text x="96" y="81" textAnchor="middle" fill="#92400E" fontSize="9" fontWeight="900" fontFamily="sans-serif">VIP</text>
              {/* Lata energético */}
              <rect x="132" y="54" width="34" height="80" rx="8" fill="#38BDF8" stroke="#BAE6FD" strokeWidth="2" />
              <polygon points="149,72 142,92 150,92 146,110 158,86 150,86" fill="#FACC15" />
            </g>
            {/* Cubos de gelo brilhando */}
            <rect x="164" y="182" width="24" height="22" rx="5" fill="url(#ad-ice)" transform="rotate(-12 164 182)" />
            <rect x="218" y="178" width="26" height="24" rx="5" fill="#A5F3FC" transform="rotate(14 218 178)" />
            <rect x="282" y="184" width="24" height="22" rx="5" fill="url(#ad-ice)" transform="rotate(-8 282 184)" />
            {/* Cooler moderno */}
            <rect x="132" y="196" width="216" height="82" rx="18" fill="#18181B" stroke="#00E676" strokeWidth="3" />
            <rect x="148" y="212" width="184" height="14" rx="7" fill="#00E676" opacity="0.25" />
            <text x="240" y="254" textAnchor="middle" fill="#FFFFFF" fontSize="17" fontWeight="900" fontFamily="sans-serif">GELADA · COMBOS</text>
            {/* Selos flutuantes */}
            <g transform="translate(22 20)">
              <rect width="230" height="36" rx="18" fill="#09090B" fillOpacity="0.92" stroke="#00E676" strokeWidth="1.5" />
              <circle cx="18" cy="18" r="5" fill="#00E676" />
              <text x="32" y="22" fill="#FFFFFF" fontSize="12" fontWeight="800" fontFamily="sans-serif">Frete 100% da adega · +55%</text>
            </g>
            <g transform="translate(314 22)">
              <rect width="144" height="34" rx="17" fill="#FACC15" />
              <text x="72" y="21" textAnchor="middle" fill="#09090B" fontSize="11" fontWeight="900" fontFamily="sans-serif">R$ 0 MENSALIDADE</text>
            </g>
          </g>
        )}

        {slug === "barcos" && (
          <g>
            <defs>
              <linearGradient id="bc-sky" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#082F49" />
                <stop offset="60%" stopColor="#0C4A6E" />
                <stop offset="100%" stopColor="#065F46" />
              </linearGradient>
              <linearGradient id="bc-sea" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#059669" />
                <stop offset="55%" stopColor="#0D9488" />
                <stop offset="100%" stopColor="#064E3B" />
              </linearGradient>
            </defs>
            <rect width="480" height="320" fill="url(#bc-sky)" />
            {/* Sol dourado Ubatuba */}
            <circle cx="386" cy="92" r="36" fill="#FACC15" />
            <circle cx="386" cy="92" r="54" fill="#FACC15" opacity="0.18" />
            {/* Ilha tropical de Ubatuba */}
            <path d="M250 186 Q320 120 400 156 Q442 142 480 186 Z" fill="#064E3B" />
            <path d="M292 186 Q344 142 396 186 Z" fill="#10B981" opacity="0.45" />
            {/* Coqueiro na ilha */}
            <path d="M342 152 Q336 126 326 112" stroke="#78350F" strokeWidth="4.5" fill="none" />
            <path d="M326 112 Q306 106 298 118 M326 112 Q324 92 342 96 M326 112 Q346 104 352 120" stroke="#22C55E" strokeWidth="4" fill="none" strokeLinecap="round" />
            {/* Mar verde-esmeralda */}
            <rect x="0" y="184" width="480" height="136" fill="url(#bc-sea)" />
            <path d="M0 218 Q40 208 80 218 T160 218 T240 218 T320 218 T400 218 T480 218" stroke="#6EE7B7" strokeWidth="2.5" fill="none" opacity="0.5" />
            <path d="M20 258 Q60 248 100 258 T180 258 T260 258 T340 258 T420 258 T500 258" stroke="#A7F3D0" strokeWidth="2" fill="none" opacity="0.35" />
            {/* Lancha / Escuna estilizada */}
            <g transform="translate(64 134)">
              {/* Cabine + mastro */}
              <path d="M62 66 L86 38 L156 38 L174 66 Z" fill="#F8FAFC" />
              <rect x="92" y="46" width="26" height="12" rx="3" fill="#0284C7" />
              <rect x="126" y="46" width="26" height="12" rx="3" fill="#0284C7" />
              <line x1="120" y1="10" x2="120" y2="38" stroke="#E2E8F0" strokeWidth="3" />
              <polygon points="120,10 156,24 120,30" fill="#00E676" />
              {/* Casco */}
              <path d="M18 66 L224 66 L196 98 L40 98 Z" fill="#FFFFFF" stroke="#0F172A" strokeWidth="2.5" />
              <path d="M30 78 L212 78 L204 88 L36 88 Z" fill="#00E676" />
            </g>
            {/* 3 Modalidades na parte inferior */}
            <g transform="translate(22 266)">
              <rect width="136" height="34" rx="12" fill="#09090B" fillOpacity="0.88" stroke="#00E676" strokeWidth="1.5" />
              <text x="68" y="21" textAnchor="middle" fill="#FFFFFF" fontSize="11" fontWeight="800" fontFamily="sans-serif">⛵ Passeios</text>
            </g>
            <g transform="translate(172 266)">
              <rect width="136" height="34" rx="12" fill="#09090B" fillOpacity="0.88" stroke="#38BDF8" strokeWidth="1.5" />
              <text x="68" y="21" textAnchor="middle" fill="#FFFFFF" fontSize="11" fontWeight="800" fontFamily="sans-serif">🚤 Táxi Boat</text>
            </g>
            <g transform="translate(322 266)">
              <rect width="136" height="34" rx="12" fill="#09090B" fillOpacity="0.88" stroke="#FACC15" strokeWidth="1.5" />
              <text x="68" y="21" textAnchor="middle" fill="#FFFFFF" fontSize="11" fontWeight="800" fontFamily="sans-serif">📦 Encomendas</text>
            </g>
            {/* Selos superiores */}
            <g transform="translate(20 18)">
              <rect width="236" height="34" rx="17" fill="#09090B" fillOpacity="0.88" stroke="#00E676" strokeWidth="1.5" />
              <text x="118" y="21" textAnchor="middle" fill="#00E676" fontSize="12" fontWeight="900" fontFamily="sans-serif">ATÉ +65% LUCRO · 3 RENDAS</text>
            </g>
          </g>
        )}

        {slug === "ambulantes" && (
          <g>
            <defs>
              <linearGradient id="am-sky" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#0C2D48" />
                <stop offset="65%" stopColor="#0F4C5C" />
                <stop offset="100%" stopColor="#14532D" />
              </linearGradient>
            </defs>
            <rect width="480" height="320" fill="url(#am-sky)" />
            <circle cx="404" cy="76" r="32" fill="#FACC15" />
            {/* Mar e areia de Ubatuba */}
            <rect x="0" y="182" width="480" height="44" fill="#0D9488" />
            <path d="M0 220 Q120 208 240 222 T480 216 L480 320 L0 320 Z" fill="#D97706" opacity="0.85" />
            <path d="M0 236 Q150 222 300 238 T480 230 L480 320 L0 320 Z" fill="#F59E0B" opacity="0.55" />
            {/* Guarda-sol colorido */}
            <line x1="138" y1="124" x2="138" y2="256" stroke="#E4E4E7" strokeWidth="5" />
            <path d="M52 138 C70 76 206 76 224 138 Z" fill="#00E676" />
            <path d="M96 138 C108 82 168 82 180 138 Z" fill="#FACC15" />
            <path d="M126 138 C132 90 144 90 150 138 Z" fill="#F97316" />
            {/* Carrinho / cooler de praia + coco verde */}
            <rect x="164" y="198" width="110" height="62" rx="14" fill="#18181B" stroke="#00E676" strokeWidth="3" />
            <circle cx="190" cy="272" r="12" fill="#09090B" stroke="#FACC15" strokeWidth="3" />
            <circle cx="248" cy="272" r="12" fill="#09090B" stroke="#FACC15" strokeWidth="3" />
            <circle cx="218" cy="186" r="17" fill="#16A34A" stroke="#4ADE80" strokeWidth="2.5" />
            <line x1="224" y1="172" x2="236" y2="152" stroke="#FACC15" strokeWidth="4" strokeLinecap="round" />
            {/* Celular PIX aprovado */}
            <g transform="translate(316 112)">
              <rect width="122" height="162" rx="20" fill="#09090B" stroke="#00E676" strokeWidth="3" />
              <rect x="12" y="18" width="98" height="114" rx="12" fill="#121215" />
              <circle cx="61" cy="56" r="22" fill="#00E676" fillOpacity="0.2" stroke="#00E676" strokeWidth="2.5" />
              <path d="M50 56 L58 64 L73 48" stroke="#00E676" strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
              <text x="61" y="98" textAnchor="middle" fill="#FFFFFF" fontSize="11" fontWeight="900" fontFamily="sans-serif">PIX APROVADO</text>
              <text x="61" y="114" textAnchor="middle" fill="#00E676" fontSize="10" fontWeight="800" fontFamily="sans-serif">SEM MAQUININHA</text>
            </g>
            {/* Selo superior */}
            <g transform="translate(20 18)">
              <rect width="236" height="34" rx="17" fill="#09090B" fillOpacity="0.9" stroke="#00E676" strokeWidth="1.5" />
              <text x="118" y="21" textAnchor="middle" fill="#FFFFFF" fontSize="12" fontWeight="800" fontFamily="sans-serif">PIX na areia · Até +55% lucro</text>
            </g>
          </g>
        )}

        {slug === "mototaxi" && (
          <g>
            <defs>
              <linearGradient id="mt-bg" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#0B192C" />
                <stop offset="55%" stopColor="#121215" />
                <stop offset="100%" stopColor="#071F14" />
              </linearGradient>
            </defs>
            <rect width="480" height="320" fill="url(#mt-bg)" />
            <circle cx="386" cy="78" r="34" fill="#FACC15" opacity="0.9" />
            {/* Montanhas Serra do Mar + mar */}
            <path d="M0 198 L92 126 L186 178 L286 118 L394 172 L480 140 L480 210 L0 210 Z" fill="#0F291E" />
            <rect x="0" y="204" width="480" height="24" fill="#0D9488" opacity="0.65" />
            {/* Estrada costeira */}
            <rect x="0" y="226" width="480" height="94" fill="#18181B" />
            <line x1="20" y1="274" x2="460" y2="274" stroke="#FACC15" strokeWidth="4" strokeDasharray="24 18" />
            {/* Palmeiras na orla */}
            <path d="M74 226 Q66 176 58 148" stroke="#78350F" strokeWidth="5" fill="none" />
            <path d="M58 148 Q34 142 26 156 M58 148 Q56 126 76 132 M58 148 Q80 144 86 160" stroke="#22C55E" strokeWidth="4" fill="none" strokeLinecap="round" />
            {/* Linhas de velocidade */}
            <line x1="48" y1="196" x2="128" y2="196" stroke="#00E676" strokeWidth="3" strokeLinecap="round" opacity="0.7" />
            <line x1="68" y1="212" x2="136" y2="212" stroke="#FACC15" strokeWidth="2.5" strokeLinecap="round" opacity="0.7" />
            {/* Mototaxista + Moto */}
            <g transform="translate(148 134)">
              <circle cx="46" cy="112" r="28" fill="#09090B" stroke="#E4E4E7" strokeWidth="6" />
              <circle cx="46" cy="112" r="12" fill="#00E676" />
              <circle cx="172" cy="112" r="28" fill="#09090B" stroke="#E4E4E7" strokeWidth="6" />
              <circle cx="172" cy="112" r="12" fill="#00E676" />
              <path d="M46 112 L94 74 L148 74 L172 112" stroke="#00E676" strokeWidth="8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M84 74 L132 62 L152 76 L112 96 Z" fill="#10B981" />
              {/* Capacete e piloto */}
              <circle cx="114" cy="24" r="18" fill="#FACC15" stroke="#09090B" strokeWidth="3" />
              <path d="M118 18 L132 22 L130 30 L116 28 Z" fill="#09090B" />
              <path d="M92 66 L108 42 L136 52 L148 66" stroke="#FFFFFF" strokeWidth="10" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            </g>
            {/* Selos flutuantes */}
            <g transform="translate(20 18)">
              <rect width="232" height="36" rx="18" fill="#09090B" fillOpacity="0.92" stroke="#00E676" strokeWidth="1.5" />
              <text x="116" y="22" textAnchor="middle" fill="#00E676" fontSize="12" fontWeight="900" fontFamily="sans-serif">82,50% NO SEU BOLSO · +60%</text>
            </g>
            <g transform="translate(314 20)">
              <rect width="144" height="34" rx="17" fill="#FACC15" />
              <text x="72" y="21" textAnchor="middle" fill="#09090B" fontSize="11" fontWeight="900" fontFamily="sans-serif">CORRIDA COM PIN</text>
            </g>
          </g>
        )}

        {slug === "carros" && (
          <g>
            <defs>
              <linearGradient id="cr-bg" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#091C32" />
                <stop offset="55%" stopColor="#111827" />
                <stop offset="100%" stopColor="#071C14" />
              </linearGradient>
            </defs>
            <rect width="480" height="320" fill="url(#cr-bg)" />
            <circle cx="404" cy="72" r="30" fill="#FACC15" />
            <path d="M0 190 Q110 112 220 172 T480 144 L480 212 L0 212 Z" fill="#0F2D21" />
            <rect x="0" y="202" width="480" height="24" fill="#0284C7" opacity="0.55" />
            <rect x="0" y="226" width="480" height="94" fill="#18181B" />
            <line x1="16" y1="274" x2="464" y2="274" stroke="#FACC15" strokeWidth="4" strokeDasharray="24 18" />
            {/* Carro moderno */}
            <g transform="translate(88 156)">
              <path d="M36 58 L76 18 L208 18 L254 58 L286 64 C296 66 302 74 302 84 L302 96 L12 96 L12 78 C12 66 22 60 36 58 Z" fill="#10B981" stroke="#6EE7B7" strokeWidth="3" />
              <path d="M84 26 L146 26 L146 56 L56 56 Z" fill="#09090B" opacity="0.85" />
              <path d="M156 26 L204 26 L236 56 L156 56 Z" fill="#09090B" opacity="0.85" />
              <rect x="274" y="68" width="22" height="10" rx="5" fill="#FACC15" />
              <circle cx="74" cy="98" r="24" fill="#09090B" stroke="#E4E4E7" strokeWidth="6" />
              <circle cx="74" cy="98" r="9" fill="#00E676" />
              <circle cx="236" cy="98" r="24" fill="#09090B" stroke="#E4E4E7" strokeWidth="6" />
              <circle cx="236" cy="98" r="9" fill="#00E676" />
            </g>
            {/* Selos flutuantes */}
            <g transform="translate(20 18)">
              <rect width="246" height="36" rx="18" fill="#09090B" fillOpacity="0.92" stroke="#00E676" strokeWidth="1.5" />
              <text x="123" y="22" textAnchor="middle" fill="#00E676" fontSize="12" fontWeight="900" fontFamily="sans-serif">82,50% TRANSPARENTE · +60%</text>
            </g>
            <g transform="translate(314 20)">
              <rect width="144" height="34" rx="17" fill="#FACC15" />
              <text x="72" y="21" textAnchor="middle" fill="#09090B" fontSize="11" fontWeight="900" fontFamily="sans-serif">R$ 0 MENSALIDADE</text>
            </g>
          </g>
        )}

        {slug === "diaristas" && (
          <g>
            <defs>
              <linearGradient id="di-bg" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#1B1328" />
                <stop offset="55%" stopColor="#101820" />
                <stop offset="100%" stopColor="#071F17" />
              </linearGradient>
            </defs>
            <rect width="480" height="320" fill="url(#di-bg)" />
            <circle cx="96" cy="84" r="34" fill="#FACC15" opacity="0.9" />
            <path d="M0 246 Q160 226 320 246 T480 238 L480 320 L0 320 Z" fill="#0D261C" />
            {/* Coqueiro lateral */}
            <path d="M62 254 Q52 198 44 168" stroke="#78350F" strokeWidth="5" fill="none" />
            <path d="M44 168 Q22 162 14 176 M44 168 Q46 146 64 152 M44 168 Q68 164 74 178" stroke="#22C55E" strokeWidth="4" fill="none" strokeLinecap="round" />
            {/* Casa de temporada iluminada */}
            <g transform="translate(106 106)">
              <polygon points="10,64 108,8 206,64" fill="#00E676" />
              <rect x="26" y="64" width="164" height="96" rx="10" fill="#18181B" stroke="#34D399" strokeWidth="3" />
              <rect x="48" y="88" width="44" height="36" rx="6" fill="#FDE047" opacity="0.85" />
              <rect x="112" y="88" width="44" height="72" rx="6" fill="#065F46" stroke="#34D399" strokeWidth="2" />
              {/* Estrelas de brilho */}
              <polygon points="196,18 201,30 214,32 204,40 207,52 196,46 185,52 188,40 178,32 191,30" fill="#FACC15" />
              <polygon points="24,18 28,26 36,28 30,33 32,41 24,37 16,41 18,33 12,28 20,26" fill="#00E676" />
            </g>
            {/* Card Agenda Cheia */}
            <g transform="translate(328 112)">
              <rect width="128" height="148" rx="18" fill="#09090B" stroke="#00E676" strokeWidth="2.5" />
              <rect x="0" y="0" width="128" height="36" rx="18" fill="#00E676" />
              <text x="64" y="23" textAnchor="middle" fill="#09090B" fontSize="11" fontWeight="900" fontFamily="sans-serif">AGENDA CHEIA</text>
              {[0, 1, 2].map((row) =>
                [0, 1, 2].map((col) => (
                  <rect
                    key={`${row}-${col}`}
                    x={18 + col * 34}
                    y={50 + row * 28}
                    width="24"
                    height="20"
                    rx="5"
                    fill={row === 2 && col === 2 ? "#FACC15" : "#00E676"}
                    opacity={row === 2 && col === 2 ? 0.95 : 0.3}
                  />
                )),
              )}
            </g>
            {/* Selo superior */}
            <g transform="translate(20 18)">
              <rect width="268" height="34" rx="17" fill="#09090B" fillOpacity="0.92" stroke="#00E676" strokeWidth="1.5" />
              <text x="134" y="21" textAnchor="middle" fill="#FFFFFF" fontSize="12" fontWeight="800" fontFamily="sans-serif">Até +50% · Pagamento garantido</text>
            </g>
          </g>
        )}

        {slug === "entregadores" && (
          <g>
            <defs>
              <linearGradient id="en-bg" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#1C140A" />
                <stop offset="55%" stopColor="#121215" />
                <stop offset="100%" stopColor="#071D13" />
              </linearGradient>
            </defs>
            <rect width="480" height="320" fill="url(#en-bg)" />
            {/* Mapa estilizado de rota curta em Ubatuba */}
            <path d="M56 236 C126 168 202 254 274 166 C322 108 386 146 420 112" stroke="#00E676" strokeWidth="5" strokeDasharray="10 8" fill="none" strokeLinecap="round" />
            {/* Ponto Loja (Pizza/Adega) */}
            <circle cx="56" cy="236" r="22" fill="#FACC15" />
            <text x="56" y="241" textAnchor="middle" fill="#09090B" fontSize="12" fontWeight="900" fontFamily="sans-serif">LOJA</text>
            {/* Bag térmica de entrega central */}
            <g transform="translate(154 114)">
              <rect width="128" height="122" rx="22" fill="#00E676" stroke="#09090B" strokeWidth="3" />
              <rect x="16" y="18" width="96" height="30" rx="10" fill="#09090B" />
              <text x="64" y="38" textAnchor="middle" fill="#00E676" fontSize="13" fontWeight="900" fontFamily="sans-serif">UBT DELIVERY</text>
              <rect x="26" y="64" width="76" height="38" rx="10" fill="#052E16" />
              <text x="64" y="88" textAnchor="middle" fill="#FFFFFF" fontSize="12" fontWeight="800" fontFamily="sans-serif">ROTA CURTA</text>
            </g>
            {/* Escudo PIN 4 dígitos no destino */}
            <g transform="translate(332 76)">
              <path d="M56 8 L104 26 L104 72 C104 106 80 128 56 140 C32 128 8 106 8 72 L8 26 Z" fill="#09090B" stroke="#00E676" strokeWidth="3.5" />
              <text x="56" y="64" textAnchor="middle" fill="#FACC15" fontSize="13" fontWeight="900" fontFamily="sans-serif">PIN</text>
              <text x="56" y="88" textAnchor="middle" fill="#FFFFFF" fontSize="18" fontWeight="900" fontFamily="monospace">4829</text>
              <text x="56" y="108" textAnchor="middle" fill="#00E676" fontSize="9" fontWeight="800" fontFamily="sans-serif">ENTREGA OK</text>
            </g>
            {/* Selos superiores */}
            <g transform="translate(20 18)">
              <rect width="234" height="36" rx="18" fill="#09090B" fillOpacity="0.92" stroke="#00E676" strokeWidth="1.5" />
              <text x="117" y="22" textAnchor="middle" fill="#00E676" fontSize="12" fontWeight="900" fontFamily="sans-serif">MENOS KM VAZIO · ATÉ +40%</text>
            </g>
          </g>
        )}

        {slug === "pets" && (
          <g>
            <defs>
              <linearGradient id="pet-bg" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#082F23" />
                <stop offset="55%" stopColor="#121215" />
                <stop offset="100%" stopColor="#1A1508" />
              </linearGradient>
            </defs>
            <rect width="480" height="320" fill="url(#pet-bg)" />
            <path d="M0 248 Q120 218 240 240 T480 232 L480 320 L0 320 Z" fill="#0A1A14" />
            {/* Patinha central UBT Pets */}
            <g transform="translate(150 96)">
              <rect width="144" height="144" rx="32" fill="#09090B" stroke="#00E676" strokeWidth="3.5" />
              <circle cx="48" cy="52" r="13" fill="#00E676" />
              <circle cx="72" cy="40" r="13" fill="#00E676" />
              <circle cx="96" cy="52" r="13" fill="#00E676" />
              <path d="M44 92 C44 74 100 74 100 92 C100 112 86 116 72 110 C58 116 44 112 44 92 Z" fill="#FACC15" />
              <text x="72" y="132" textAnchor="middle" fill="#FFFFFF" fontSize="11" fontWeight="900" fontFamily="sans-serif">UBT PETS</text>
            </g>
            {/* Escudo CRMV + PIN */}
            <g transform="translate(324 84)">
              <path d="M62 8 L112 26 L112 78 C112 114 86 138 62 150 C38 138 12 114 12 78 L12 26 Z" fill="#09090B" stroke="#FACC15" strokeWidth="3" />
              <text x="62" y="56" textAnchor="middle" fill="#00E676" fontSize="11" fontWeight="900" fontFamily="sans-serif">CRMV ✓</text>
              <text x="62" y="82" textAnchor="middle" fill="#FFFFFF" fontSize="16" fontWeight="900" fontFamily="monospace">PIN 4D</text>
              <text x="62" y="106" textAnchor="middle" fill="#FACC15" fontSize="9" fontWeight="800" fontFamily="sans-serif">ESCROW UBT</text>
            </g>
            {/* Saco de ração / Frete 100% loja */}
            <g transform="translate(24 118)">
              <rect width="102" height="118" rx="18" fill="#18181B" stroke="#00E676" strokeWidth="2.5" />
              <rect x="14" y="18" width="74" height="24" rx="8" fill="#00E676" />
              <text x="51" y="34" textAnchor="middle" fill="#09090B" fontSize="11" fontWeight="900" fontFamily="sans-serif">RAÇÃO</text>
              <text x="51" y="70" textAnchor="middle" fill="#FFFFFF" fontSize="11" fontWeight="800" fontFamily="sans-serif">FRETE</text>
              <text x="51" y="88" textAnchor="middle" fill="#FACC15" fontSize="13" fontWeight="900" fontFamily="sans-serif">100% LOJA</text>
            </g>
            <g transform="translate(20 18)">
              <rect width="276" height="36" rx="18" fill="#09090B" fillOpacity="0.92" stroke="#00E676" strokeWidth="1.5" />
              <text x="138" y="22" textAnchor="middle" fill="#00E676" fontSize="12" fontWeight="900" fontFamily="sans-serif">RAÇÕES · SERVIÇOS · VET CRMV ✓</text>
            </g>
          </g>
        )}
      </svg>
      </div>
    </div>
  );
}
