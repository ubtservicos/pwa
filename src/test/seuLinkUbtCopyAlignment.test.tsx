import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: vi.fn().mockResolvedValue({ data: { ok: true }, error: null }),
    from: vi.fn(() => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
    })),
  },
}));

vi.mock("@/hooks/useActivationStatus", () => ({
  clearActivationStatusCache: vi.fn(),
}));

vi.mock("react-confetti", () => ({
  default: () => null,
}));

import { UserPixKeyStepModal } from "@/components/funnel/UserPixKeyStepModal";
import WelcomeFundadorModal from "@/components/WelcomeFundadorModal";

function listTsFilesRecursive(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listTsFilesRecursive(full));
    } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out;
}

describe("v1.44.1 — Alinhamento de Copy: 'Seu link UBT' + explicacao de compra e/ou venda", () => {
  it("1. Zero ocorrencias de 'link de apadrinhamento' (case-insensitive) em toda a camada de UI (src/pages e src/components)", () => {
    const uiRoots = [
      path.resolve(process.cwd(), "src/pages"),
      path.resolve(process.cwd(), "src/components"),
    ];
    const hits: string[] = [];
    for (const root of uiRoots) {
      for (const file of listTsFilesRecursive(root)) {
        const src = fs.readFileSync(file, "utf8");
        if (/link\s+(oficial\s+|exclusivo\s+|curto\s+)?de\s+apadrinhamento/i.test(src)) {
          hits.push(path.relative(process.cwd(), file));
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it("2. UserPixKeyStepModal referencia ganhos de compras e/ou vendas atraves do 'Seu link UBT'", () => {
    render(
      <MemoryRouter>
        <UserPixKeyStepModal
          isOpen
          triggerReason="godparent_commission"
          commissionAmount={12.5}
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    );

    const modalText = screen.getByRole("dialog").textContent || "";
    expect(modalText).toContain("Seu link UBT");
    expect(modalText).toMatch(/compras e\/ou vendas/i);
    expect(modalText).not.toMatch(/link de apadrinhamento/i);
  });

  it("3. WelcomeFundadorModal exibe 'Seu link UBT' com explicacao fiel de parte do valor de compra e/ou venda", () => {
    render(
      <MemoryRouter>
        <WelcomeFundadorModal
          isOpen
          userName="Maria Silva"
          userId="u-1"
          referralCode="maria-silva"
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    );

    const body = document.body.textContent || "";
    expect(body).toContain("Seu link UBT");
    expect(body).toContain(
      "É o seu link pessoal na UBT: quem entrar por ele garante a você uma parte do valor de compra e/ou venda de produtos e serviços dentro da plataforma.",
    );
    expect(body).not.toMatch(/link de apadrinhamento/i);
  });

  it("4. Telas-chave (ConfigPerfilPage, IndicacaoPage, SouFundadorPage, AtualizacaoCadastral, CadastroForm) usam 'Seu link UBT' + explicacao oficial e preservam SW v72", () => {
    const keyFiles = [
      "src/pages/ConfigPerfilPage.tsx",
      "src/pages/IndicacaoPage.tsx",
      "src/pages/SouFundadorPage.tsx",
      "src/pages/AtualizacaoCadastral.tsx",
      "src/components/CadastroForm.tsx",
    ];
    const expectedExplanation =
      "É o seu link pessoal na UBT: quem entrar por ele garante a você uma parte do valor de compra e/ou venda de produtos e serviços dentro da plataforma.";

    for (const rel of keyFiles) {
      const src = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
      expect(src, `${rel} deve exibir 'Seu link UBT'`).toContain("Seu link UBT");
      expect(src, `${rel} deve exibir explicação oficial`).toContain(expectedExplanation);
    }

    const swSrc = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf8");
    const htmlSrc = fs.readFileSync(path.resolve(process.cwd(), "index.html"), "utf8");
    expect(swSrc).toContain("ubt-v100-prod-20261222");
    expect(htmlSrc).toContain("sw.js?v=20261222_v100");
  });
});
