import React from "react";
import { isHomologacaoEnv, type HmlEnvCheckOverrides } from "@/lib/hmlOnlyGate";

export interface UbtSplashLogoProps {
  /** Diâmetro do círculo branco puro em pixels (padrão: 136px) */
  size?: number;
  className?: string;
}

/**
 * Medalhão circular oficial de abertura/carregamento da UBT Serviços:
 * - Círculo de fundo branco puro (#FFFFFF) sem quadriculado/xadrez.
 * - Logotipo centralizado em ~64% da largura interna, com respiro generoso
 *   em todos os lados (sem jamais encostar na borda circular).
 * - Reflexo diagonal contínuo (GPU transform) mascarado estritamente
 *   sobre as letras/arco da marca (`/ubt-logo-mark.png`), respeitando
 *   `prefers-reduced-motion`.
 */
export function UbtSplashLogo({ size = 136, className = "" }: UbtSplashLogoProps) {
  return (
    <div
      data-testid="ubt-splash-circle"
      className={`relative rounded-full bg-white flex items-center justify-center overflow-hidden select-none shadow-[0_14px_44px_rgba(0,0,0,0.45)] ${className}`.trim()}
      style={{
        width: size,
        height: size,
        backgroundColor: "#FFFFFF",
      }}
      role="img"
      aria-label="Logotipo UBT Serviços"
    >
      {/* Wrapper interno ~64% da largura circular -> respiro amplo em volta */}
      <div
        data-testid="ubt-splash-logo-inner"
        className="relative w-[64%] aspect-[675/297] flex items-center justify-center"
      >
        <img
          src="/ubt-logo-mark.png"
          alt="UBT Serviços"
          draggable={false}
          className="w-full h-full object-contain block select-none"
        />

        {/* Camada de brilho diagonal mascarada estritamente sobre as letras da marca */}
        <span
          aria-hidden="true"
          data-testid="ubt-logo-shine-overlay"
          className="pointer-events-none absolute inset-0 overflow-hidden"
          style={{
            WebkitMaskImage: "url('/ubt-logo-mark.png')",
            maskImage: "url('/ubt-logo-mark.png')",
            WebkitMaskRepeat: "no-repeat",
            maskRepeat: "no-repeat",
            WebkitMaskPosition: "center",
            maskPosition: "center",
            WebkitMaskSize: "contain",
            maskSize: "contain",
          }}
        >
          <span className="ubt-logo-shine-beam block absolute inset-y-[-25%] left-0 w-[48%]" />
        </span>
      </div>
    </div>
  );
}

export interface UbtSplashScreenProps {
  subtitle?: string;
  testId?: string;
  size?: number;
  /** Override exclusivo para testes automatizados */
  envOverride?: HmlEnvCheckOverrides;
}

/**
 * Tela de abertura / carregamento alinhada ao background_color do manifest PWA:
 * - Em Produção: fundo `#0B1B3E`, círculo `#FFFFFF` puro + brilho, zero badge extra.
 * - Em Homologação (`xqujubbqcfqxkfczbidq`): anel âmbar-laranja (`ring-4 ring-amber-500/90`)
 *   e selo de alto contraste `HOMOLOGAÇÃO` + `Ambiente de Testes` logo abaixo do logotipo.
 */
export function UbtSplashScreen({
  subtitle = "Carregando UBT Serviços...",
  testId = "ubt-splash-screen",
  size = 140,
  envOverride,
}: UbtSplashScreenProps) {
  const isHml = isHomologacaoEnv(envOverride);

  return (
    <div
      data-testid={testId}
      className="min-h-[100svh] w-full flex flex-col items-center justify-center gap-5 px-6 text-white"
      style={{ backgroundColor: "#0B1B3E" }}
    >
      <UbtSplashLogo
        size={size}
        className={isHml ? "ring-4 ring-amber-500/90" : ""}
      />

      {isHml && (
        <div
          data-testid="ubt-splash-hml-badge"
          className="flex flex-col items-center gap-1.5 text-center"
        >
          <span className="inline-block px-5 py-1.5 rounded-full bg-[#F59E0B] text-[#09090B] font-display text-sm sm:text-base font-extrabold tracking-[0.2em] uppercase shadow-lg">
            HOMOLOGAÇÃO
          </span>
          <span className="text-xs font-medium text-amber-200/80 tracking-wide">
            Ambiente de Testes
          </span>
        </div>
      )}

      {subtitle ? (
        <p className="text-xs sm:text-sm font-medium text-white/75 tracking-wide text-center m-0">
          {subtitle}
        </p>
      ) : null}
    </div>
  );
}

export default UbtSplashLogo;
