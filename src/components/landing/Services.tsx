import { useReveal } from "@/hooks/useReveal";
import { sortVerticalItems, type VerticalKey } from "@/config/verticalFlags";
import { useVerticalFlags } from "@/hooks/useVerticalFlags";

const ALL_LANDING_SERVICES: Array<{ label: string; img: string; vertical?: VerticalKey }> = [
  { label: "Ambulantes", img: "/ambulante_praia.png", vertical: "ambulantes" },
  { label: "Carros", img: "https://images.unsplash.com/photo-1549317661-bd32c8ce0db2?w=600", vertical: "carros" },
  { label: "Diaristas", img: "https://images.unsplash.com/photo-1581578731548-c64695cc6952?w=400", vertical: "diaristas" },
  { label: "Mototaxi", img: "/mototaxi_pop.png", vertical: "mototaxi" },
  { label: "Adegas", img: "https://images.unsplash.com/photo-1510812431401-41d2bd2722f3?w=600", vertical: "adegas" },
  { label: "Pizzas", img: "https://images.unsplash.com/photo-1513104890138-7c749659a591?w=600", vertical: "pizzas" },
  { label: "Arte & Cultura", img: "https://images.unsplash.com/photo-1513364776144-60967b0f800f?w=600", vertical: "arte_cultura" },
  { label: "Beleza", img: "https://images.unsplash.com/photo-1522335789203-aabd1fc54bc9?w=600", vertical: "beleza" },
  { label: "Casa & Reparos", img: "https://images.unsplash.com/photo-1581578731548-c64695cc6952?w=600", vertical: "casa_reparos" },
  { label: "Esportes & Bem-estar", img: "https://images.unsplash.com/photo-1517836357463-d25dfeac3438?w=600", vertical: "esportes_bem_estar" },
  { label: "Pets", img: "https://images.unsplash.com/photo-1548199973-03cce0bbc87b?w=600", vertical: "pets" },
];

export const Services = () => {
  const ref = useReveal<HTMLElement>();
  const { isVerticalActive } = useVerticalFlags();
  const services = sortVerticalItems(
    ALL_LANDING_SERVICES.map((s) => ({
      ...s,
      available: Boolean(s.vertical && isVerticalActive(s.vertical)),
    })),
  );
  return (
    <section ref={ref} className="reveal bg-secondary py-16 px-6">
      <div className="max-w-[1100px] mx-auto md:max-w-[640px] lg:max-w-[1100px]">
        <h2 className="font-display font-bold text-[22px] text-navy">
          Tudo que você precisa, num toque.
        </h2>
        <p className="mt-2 text-[15px] text-muted-foreground">
          Conectamos você aos melhores prestadores. Rápido, seguro e sem complicação.
        </p>

        <div className="mt-8 grid grid-cols-2 gap-3 md:grid-cols-3">
          {services.map((s) => (
            <article
              key={s.label}
              aria-disabled={!s.available}
              className={`relative h-[140px] rounded-2xl overflow-hidden shadow-card group ${
                s.available ? "" : "opacity-55 cursor-not-allowed select-none"
              }`}
            >
              <img
                src={s.img}
                alt={s.label}
                loading="lazy"
                className={`absolute inset-0 w-full h-full object-cover transition-transform duration-500 ${
                  s.available ? "group-hover:scale-105" : "grayscale-[45%]"
                }`}
              />
              <div className="absolute inset-0 bg-card-overlay" />
              {!s.available && (
                <span
                  className="absolute top-2.5 right-2.5 px-2.5 py-0.5 rounded-full font-sans text-[10px] font-semibold"
                  style={{
                    background: "rgba(9,9,11,0.75)",
                    border: "1px solid rgba(255,255,255,0.18)",
                    color: "rgba(255,255,255,0.85)",
                  }}
                >
                  Em breve
                </span>
              )}
              <span className="absolute bottom-0 left-0 p-3 text-[13px] font-semibold text-white">
                {s.label}
              </span>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
};
