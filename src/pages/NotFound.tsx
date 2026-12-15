import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, Compass, Home } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { pushFeedbackEvent } from "@/lib/feedbackContextTracker";

const NotFound = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  const attemptedPath = `${location.pathname || "/"}${location.search || ""}`;

  useEffect(() => {
    console.error("404 Error: Rota não encontrada:", attemptedPath);
    pushFeedbackEvent({
      kind: "error",
      route: attemptedPath,
      status: 404,
      label: "[404] Rota não encontrada",
      detail: `[404] Rota não encontrada: ${attemptedPath}`,
    });
  }, [attemptedPath]);

  useEffect(() => {
    let active = true;
    const checkSession = async () => {
      try {
        if (supabase?.auth && typeof supabase.auth.getSession === "function") {
          const { data } = await supabase.auth.getSession();
          if (active) {
            setIsAuthenticated(Boolean(data?.session?.user));
          }
        }
      } catch {
        if (active) setIsAuthenticated(false);
      }
    };
    void checkSession();
    return () => {
      active = false;
    };
  }, []);

  const homeTarget = isAuthenticated ? "/app/home" : "/";

  return (
    <div
      data-testid="not-found-page"
      className="min-h-[100svh] bg-[#09090B] text-zinc-100 flex items-center justify-center p-6"
    >
      <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-[#121215] p-7 text-center shadow-2xl space-y-5">
        <div className="w-16 h-16 rounded-2xl bg-rose-500/15 border border-rose-500/35 flex items-center justify-center mx-auto">
          <Compass size={30} className="text-rose-400" />
        </div>

        <div className="space-y-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-500/15 border border-rose-500/30 text-rose-300 font-mono text-xs font-bold tracking-wider">
            <span>ERRO</span>
            <span>404</span>
          </span>
          <h1 className="font-display text-2xl font-extrabold text-white">
            Página não encontrada
          </h1>
          <p className="text-sm text-zinc-400 leading-relaxed">
            O endereço que você tentou abrir não existe ou foi movido. Volte para o início para continuar navegando na UBT Serviços.
          </p>
        </div>

        <div
          data-testid="not-found-attempted-path"
          className="rounded-xl bg-[#09090B] border border-zinc-800 px-3.5 py-2.5 text-xs font-mono text-zinc-400 break-all"
        >
          Rota tentada: <span className="text-zinc-200">{attemptedPath}</span>
        </div>

        <div className="flex flex-col gap-2.5 pt-1">
          <button
            type="button"
            data-testid="not-found-go-home-btn"
            onClick={() => navigate(homeTarget, { replace: true })}
            className="w-full h-12 rounded-xl bg-[#00E676] hover:bg-emerald-400 text-[#09090B] font-display font-extrabold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Home size={16} />
            <span>Voltar para o Início</span>
          </button>

          <button
            type="button"
            onClick={() => navigate(-1)}
            className="w-full h-10 rounded-xl bg-transparent border border-zinc-800 hover:bg-zinc-900 text-zinc-300 font-sans text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <ArrowLeft size={14} />
            <span>Voltar à página anterior</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default NotFound;
