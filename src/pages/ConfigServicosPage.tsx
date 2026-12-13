import { useNavigate } from "react-router-dom";
import { ArrowRight, ChevronRight, Loader2, ShieldCheck } from "lucide-react";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import PageHeader from "@/components/settings/PageHeader";
import { useMyRegisteredKycCategories } from "@/hooks/useMyRegisteredKycCategories";

const ConfigServicosPage = () => {
  const user = useCurrentUser();
  const navigate = useNavigate();
  const { categories, loading } = useMyRegisteredKycCategories(user?.uid);

  return (
    <div className="min-h-dvh overflow-y-auto bg-[#09090B] text-white font-sans">
      <div className="max-w-xl mx-auto px-6 pt-2 pb-32 pb-[calc(8rem+env(safe-area-inset-bottom))]">
        <PageHeader title="Serviços que Presto" onBack={() => navigate("/app/config")} />

        <p className="text-xs text-zinc-400 mt-1 mb-5 leading-relaxed">
          Toque em uma categoria cadastrada para visualizar, editar seus dados KYC ou exportar seu PDF único.
        </p>

        {loading ? (
          <div
            data-testid="config-servicos-loading"
            className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 flex items-center justify-center gap-2 text-xs text-zinc-400"
          >
            <Loader2 size={16} className="animate-spin text-[#00E676]" />
            <span>Carregando suas categorias cadastradas...</span>
          </div>
        ) : categories.length === 0 ? (
          <div
            data-testid="config-servicos-empty"
            className="rounded-2xl bg-[#121215] border border-zinc-800 p-6 text-center space-y-4"
          >
            <div className="w-12 h-12 rounded-2xl bg-[#00E676]/15 border border-[#00E676]/30 flex items-center justify-center text-[#00E676] mx-auto">
              <ShieldCheck size={24} />
            </div>
            <div className="space-y-1">
              <h2 className="font-sans text-base font-bold text-white m-0">
                Nenhuma categoria cadastrada ainda
              </h2>
              <p className="text-xs text-zinc-400 m-0 leading-relaxed">
                Acesse a aba <strong className="text-zinc-200">Vender</strong> em <strong className="text-zinc-200">Mais Oportunidades</strong> para iniciar seu primeiro cadastro profissional.
              </p>
            </div>
            <button
              type="button"
              data-testid="config-servicos-empty-cta"
              onClick={() => navigate("/app/prestador/home")}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold cursor-pointer transition-colors"
            >
              <span>Ir para Mais Oportunidades</span>
              <ArrowRight size={14} />
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-3" data-testid="config-servicos-list">
            {categories.map(({ categoria, label, statusLabel, kyc_status, Icon }) => (
              <button
                key={categoria}
                type="button"
                data-testid={`config-servico-item-${categoria}`}
                onClick={() => navigate(`/app/config/servicos/${categoria}`)}
                className="w-full rounded-2xl bg-[#121215] hover:bg-[#18181B] border border-zinc-800 hover:border-[#00E676]/45 p-4 flex items-center gap-3.5 text-left cursor-pointer transition-colors"
              >
                <div className="w-11 h-11 rounded-xl bg-[#09090B] border border-[#00E676]/30 flex items-center justify-center text-[#00E676] shrink-0">
                  <Icon size={20} />
                </div>

                <div className="flex-1 min-w-0">
                  <span className="font-sans text-[15px] font-bold text-white block truncate">
                    {label}
                  </span>
                  <span
                    className={`text-xs block mt-0.5 ${
                      kyc_status === "approved"
                        ? "text-[#00E676]"
                        : kyc_status === "rejected"
                          ? "text-rose-400"
                          : "text-amber-300"
                    }`}
                  >
                    {statusLabel}
                  </span>
                </div>

                <ChevronRight size={18} className="text-zinc-500 shrink-0" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default ConfigServicosPage;
