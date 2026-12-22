import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import { UbtSplashLogo, UbtSplashScreen } from "@/components/app/UbtSplashLogo";

describe("v1.44.2 — Splash circular branco puro + brilho animado + SEU ID NA UBT + SW v69", () => {
  it("1. UbtSplashLogo renderiza círculo branco puro (#FFFFFF), logotipo reduzido (64%) com respiro e camada de brilho mascarada", () => {
    render(<UbtSplashLogo size={140} />);

    const circle = screen.getByTestId("ubt-splash-circle");
    expect(circle.className).toContain("rounded-full");
    expect(circle.className).toContain("bg-white");
    expect(circle.style.backgroundColor).toBe("rgb(255, 255, 255)");

    const inner = screen.getByTestId("ubt-splash-logo-inner");
    expect(inner.className).toContain("w-[64%]");

    const img = screen.getByAltText("UBT Serviços") as HTMLImageElement;
    expect(img.getAttribute("src")).toBe("/ubt-logo-mark.png");

    const shine = screen.getByTestId("ubt-logo-shine-overlay");
    expect(shine.innerHTML).toContain("ubt-logo-shine-beam");
  });

  it("2. UbtSplashScreen renderiza fundo marinho (#0B1B3E) consistente com o manifest PWA e legenda opcional", () => {
    render(<UbtSplashScreen subtitle="Abrindo sua conta UBT..." testId="splash-smoke" />);
    const root = screen.getByTestId("splash-smoke");
    expect(root.style.backgroundColor).toBe("rgb(11, 27, 62)");
    expect(screen.getByText("Abrindo sua conta UBT...")).toBeTruthy();
  });

  it("3. index.css define @keyframes ubt-logo-shine + prefers-reduced-motion e assets limpos existem em public/", () => {
    const cssSrc = fs.readFileSync(path.resolve(process.cwd(), "src/index.css"), "utf8");
    expect(cssSrc).toContain("@keyframes ubt-logo-shine");
    expect(cssSrc).toContain(".ubt-logo-shine-beam");
    expect(cssSrc).toContain("prefers-reduced-motion: reduce");

    const requiredAssets = [
      "public/ubt-logo-mark.png",
      "public/pwa-512x512.png",
      "public/pwa-192x192.png",
      "public/favicon.png",
      "public/apple-touch-icon.png",
    ];
    for (const rel of requiredAssets) {
      const fullPath = path.resolve(process.cwd(), rel);
      expect(fs.existsSync(fullPath), `${rel} deve existir`).toBe(true);
      const stat = fs.statSync(fullPath);
      expect(stat.size).toBeGreaterThan(2000);
      expect(stat.size).toBeLessThan(300000); // Garante remoção do asset antigo de 1.7MB com xadrez
    }
  });

  it("4. ConfigPerfilPage exibe 'SEU ID NA UBT' sem quebra, slug full-width em linha única (sem break-all), apenas botão Editar abaixo (zero Copiar) e zero 'apadrinhar pessoas'", () => {
    const perfilSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/ConfigPerfilPage.tsx"),
      "utf8",
    );

    expect(perfilSrc).toContain("SEU ID NA UBT");
    expect(perfilSrc).not.toContain("Seu ID / Slug na Plataforma UBT");
    expect(perfilSrc).not.toContain('wordBreak: "break-all"');
    expect(perfilSrc).not.toContain("apadrinhar pessoas");

    // Ordem estrutural: label -> slug full-width -> linha própria com apenas o botão Editar (sem Copiar)
    const idxLabel = perfilSrc.indexOf('data-testid="profile-ubt-id-label"');
    const idxValue = perfilSrc.indexOf('data-testid="profile-ubt-id-value"');
    const idxActions = perfilSrc.indexOf('data-testid="profile-ubt-id-actions"');
    const idxEditing = perfilSrc.indexOf("{editingSlug && (");
    expect(idxLabel).toBeGreaterThan(-1);
    expect(idxValue).toBeGreaterThan(idxLabel);
    expect(idxActions).toBeGreaterThan(idxValue);

    const actionsSlice = perfilSrc.slice(idxActions, idxEditing);
    expect(actionsSlice).toContain("Editar");
    expect(actionsSlice).not.toContain("handleCopySlug");
    expect(actionsSlice).not.toContain("Copiar");

    // Slug sem quebra forçada e com scroll horizontal limpo se muito longo
    expect(perfilSrc).toContain("w-full whitespace-nowrap overflow-x-auto no-scrollbar");
  });

  it("5. index.html, manifest.json, vite.config.ts e sw.js estão alinhados em v73 com boot splash e ícones atualizados", () => {
    const htmlSrc = fs.readFileSync(path.resolve(process.cwd(), "index.html"), "utf8");
    const manifestSrc = fs.readFileSync(path.resolve(process.cwd(), "public/manifest.json"), "utf8");
    const viteSrc = fs.readFileSync(path.resolve(process.cwd(), "vite.config.ts"), "utf8");
    const swSrc = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf8");

    expect(swSrc).toContain("ubt-v100-prod-20261222");
    expect(htmlSrc).toContain("sw.js?v=20261222_v100");
    expect(htmlSrc).toContain("ubt-boot-splash");
    expect(htmlSrc).toContain("/ubt-logo-mark.png");
    expect(manifestSrc).toContain("/pwa-512x512.png?v=69");
    expect(viteSrc).toContain("/pwa-512x512.png?v=69");
  });
});
