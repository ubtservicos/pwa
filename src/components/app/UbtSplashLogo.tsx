import React from "react";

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
}

/**
 * Tela de abertura / carregamento alinhada ao background_color do manifest PWA (#0B1B3E),
 * garantindo transição contínua entre o splash nativo do celular e o boot do React.
 */
export function UbtSplashScreen({
  subtitle = "Carregando UBT Serviços...",
  testId = "ubt-splash-screen",
  size = 140,
}: UbtSplashScreenProps) {
  return (
    <div
      data-testid={testId}
      className="min-h-[100svh] w-full flex flex-col items-center justify-center gap-5 px-6 text-white"
      style={{ backgroundColor: "#0B1B3E" }}
    >
      <UbtSplashLogo size={size} />
      {subtitle ? (
        <p className="text-xs sm:text-sm font-medium text-white/75 tracking-wide text-center m-0">
          {subtitle}
        </p>
      ) : null}
    </div>
  );
}

export default UbtSplashLogo;
