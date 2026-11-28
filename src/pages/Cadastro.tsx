import { ArrowLeft } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { CadastroForm } from "@/components/CadastroForm";
import UbtVectorLogo from "@/components/landing/UbtVectorLogo";
import PublicFooter from "@/components/landing/PublicFooter";

export default function Cadastro() {
  const navigate = useNavigate();

  return (
    <div className="min-h-[100svh] bg-[#09090B] text-white font-sans flex flex-col selection:bg-[#00E676] selection:text-zinc-950">
      {/* Barra superior limpa */}
      <header className="sticky top-0 z-40 h-16 sm:h-20 bg-[#09090B]/90 backdrop-blur-xl border-b border-zinc-800/80 px-4 sm:px-6 md:px-10 flex items-center justify-between">
        <button
          type="button"
          onClick={() => navigate("/")}
          className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-400 hover:text-[#00E676] transition-colors bg-transparent border-0 p-0 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Voltar para Home</span>
        </button>

        <button
          type="button"
          onClick={() => navigate("/")}
          className="flex items-center gap-2 bg-transparent border-0 p-0 cursor-pointer"
          aria-label="Ir para a página inicial da UBT"
        >
          <UbtVectorLogo className="h-8 sm:h-9 w-auto antialiased" />
        </button>

        <div className="w-[100px] hidden sm:block" aria-hidden="true" />
      </header>

      {/* Conteúdo principal centralizado mobile-first */}
      <main className="flex-1 w-full max-w-[1200px] mx-auto px-4 sm:px-6 py-10 sm:py-16">
        <div className="text-center max-w-xl mx-auto mb-8 sm:mb-10">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#121215] border border-zinc-800 text-[10px] font-mono text-[#00E676] uppercase tracking-widest mb-3">
            <span>UBT Serviços</span>
            <span>•</span>
            <span>O Cadastro</span>
          </div>
          <h1 className="font-display font-extrabold text-3xl sm:text-4xl text-white m-0">
            Crie sua conta na UBT
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400 font-sans mt-2 mb-0">
            Preencha seus dados abaixo para começar a utilizar a plataforma em Ubatuba.
          </p>
        </div>

        <CadastroForm variant="standalone" />
      </main>

      <PublicFooter />
    </div>
  );
}
