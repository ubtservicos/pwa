import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import {
  calculatePetPedidoSplit,
  hasNonVetPetOffering,
  isPetVetApproved,
  resolvePetServicePriceByPorte,
  type PrestadorPetRow,
} from "@/lib/petsCatalog";
import { grossToNetPrice, netToGrossPrice } from "@/lib/splitPriceCalculator";
import { mapServiceTypeToCategory } from "@/pages/admin/AdminFinanceiroPage";
import { canSeeAdminItem } from "@/lib/accessControl";
import { isAdminVerticalEnabled, isVerticalEnabled } from "@/config/verticalFlags";
import { PetServicoContratacaoModal } from "@/components/pets/PetServicoContratacaoModal";
import PublicProviderLandingPage from "@/commercial/PublicProviderLandingPage";
import { getProviderLandingBySlug, PROVIDER_LANDING_ALIAS_MAP } from "@/commercial/providerLandingCatalog";

const ROOT = process.cwd();
const readRel = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf-8");

describe("v1.61.0 — Vertical PETS Completa (Opção 2 CRMV, 4 Etapas, Escrow PIN, Admin & Landing Light)", () => {
  beforeEach(() => {
    try {
      localStorage.clear();
    } catch {
      // ignore
    }
  });

  it("1. Opção 2 CRMV (Fail-Closed exclusivo para Veterinários): não-veterinário opera sem KYC; veterinário bloqueado até crmv_status='approved'", () => {
    const casaRacaoPending: PrestadorPetRow = {
      id: "loja-1",
      user_id: "u-loja-1",
      nome_fantasia: "Casa de Ração Caiçara",
      descricao: "Rações",
      cidade: "Ubatuba",
      tipo_pessoa: "PJ",
      tipo_perfil: "casa_racao_pj",
      subcategorias: ["casa_racao"],
      taxa_entrega: 12,
      oferece_taxi_dog: false,
      taxa_taxi_dog: 0,
      atende_domicilio: false,
      aceita_emergencia: false,
      is_online: true,
      ativo: true,
      rating: 4.9,
      kyc_status: "pending",
      crmv_status: "not_applicable",
    };

    const vetPending: PrestadorPetRow = {
      ...casaRacaoPending,
      id: "vet-pend",
      user_id: "u-vet-pend",
      nome_fantasia: "Dr. Marcos Pendente",
      tipo_pessoa: "PF",
      tipo_perfil: "veterinario",
      subcategorias: ["veterinario"],
      crmv_numero: "55109",
      crmv_uf: "SP",
      crmv_status: "pending",
    };

    const vetApproved: PrestadorPetRow = {
      ...vetPending,
      id: "vet-ok",
      nome_fantasia: "Dra. Camila Aprovada",
      crmv_status: "approved",
    };

    // Não-veterinário liberado mesmo com kyc_status='pending'
    expect(hasNonVetPetOffering(casaRacaoPending)).toBe(true);
    // Veterinário pendente BLOQUEADO; Veterinário aprovado LIBERADO
    expect(isPetVetApproved(vetPending)).toBe(false);
    expect(isPetVetApproved(vetApproved)).toBe(true);

    // Migration DDL pura reforça a mesma regra fail-closed no banco
    const migSql = readRel("supabase/migrations/20261228010000_pets_full_vertical_crmv_gate_and_escrow_pin.sql");
    expect(migSql).toContain("crmv_self_approval_forbidden");
    expect(migSql).toContain("is_pet_provider_publicly_allowed");
    expect(migSql).toContain("crmv_not_approved");
    expect(migSql).toContain("confirm_pet_pedido_pin_and_release_escrow");
    expect(migSql).toContain("confirm_pet_agendamento_pin_and_release_escrow");
    expect(migSql).toContain("pets-media");
  });

  it("2. Split pet_pedido (Frete 100% loja, 0% taxa UBT sobre frete) & Bruto ↔ Líquido 82,50%", () => {
    // R$ 200 produtos + R$ 15 frete -> taxa 17,5% incide SOMENTE sobre R$ 200 (= R$ 35)
    // Loja recebe R$ 165 (produtos) + R$ 15 (100% frete) = R$ 180
    const split = calculatePetPedidoSplit(200, 15, 17.5);
    expect(split.valorTotal).toBe(215);
    expect(split.ubtFeeAmount).toBe(35);
    expect(split.providerNetAmount).toBe(180);

    // Precificação por porte e Bruto <-> Líquido
    expect(grossToNetPrice(100, 17.5)).toBeCloseTo(82.5, 2);
    expect(netToGrossPrice(82.5, 17.5)).toBeCloseTo(100, 2);
    expect(
      resolvePetServicePriceByPorte(
        { preco_porte_p: 70, preco_porte_m: 90, preco_porte_g: 120, preco_porte_gg: 150 },
        "G",
      ),
    ).toBe(120);
  });

  it("3. Modal de Contratação Pet em 4 Etapas (Pet -> Serviço por Porte -> Agenda -> Resumo/Escrow) com Voltar preservando dados", () => {
    const provider: PrestadorPetRow = {
      id: "pf-1",
      user_id: "u-pf-1",
      nome_fantasia: "Patas & Praias",
      descricao: "Banho e Tosa",
      cidade: "Ubatuba",
      tipo_pessoa: "PF",
      tipo_perfil: "servico_pf",
      subcategorias: ["banho_tosa"],
      taxa_entrega: 0,
      oferece_taxi_dog: true,
      taxa_taxi_dog: 25,
      atende_domicilio: true,
      aceita_emergencia: false,
      is_online: true,
      ativo: true,
      rating: 4.9,
      kyc_status: "pending",
      crmv_status: "not_applicable",
    };

    render(
      <PetServicoContratacaoModal
        open
        userId="u-cli-1"
        provider={provider}
        servicos={[
          {
            id: "svc-1",
            prestador_pet_id: "pf-1",
            user_id: "u-pf-1",
            subcategoria: "banho_tosa",
            nome: "Banho & Tosa Completa",
            duracao_minutos: 90,
            preco_porte_p: 75,
            preco_porte_m: 95,
            preco_porte_g: 125,
            preco_porte_gg: 160,
            adicionais: [],
            atende_domicilio: true,
            atende_unidade: true,
            exige_vacinas_em_dia: true,
            ativo: true,
          },
        ]}
        myPets={[
          {
            id: "pet-1",
            user_id: "u-cli-1",
            nome: "Thor",
            especie: "cachorro",
            raca: "Golden",
            porte: "G",
            castrado: true,
            sociavel_com_outros_pets: true,
            sociavel_com_pessoas: true,
          },
        ]}
        onPetCreated={() => {}}
        onClose={() => {}}
        onPaymentConfirmed={() => {}}
      />,
    );

    expect(screen.getByTestId("pet-modal-step-indicator")).toHaveTextContent("Etapa 1 de 4");
    expect(screen.getByText("Thor")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("pet-modal-step1-next"));
    expect(screen.getByTestId("pet-modal-step-indicator")).toHaveTextContent("Etapa 2 de 4");
    expect(screen.getByText("R$ 125,00")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("pet-modal-step2-next"));
    expect(screen.getByTestId("pet-modal-step-indicator")).toHaveTextContent("Etapa 3 de 4");

    // Voltar preserva estado da Etapa 2
    fireEvent.click(screen.getByTestId("pet-modal-back-btn"));
    expect(screen.getByTestId("pet-modal-step-indicator")).toHaveTextContent("Etapa 2 de 4");
  });

  it("4. Admin /admin/pets/* acessível com pets=OFF (zero catch-22), /admin/kyc-pendentes & /admin/financeiro integrados e Edge Functions prontas", () => {
    // Em PROD, fallback síncrono de pets é false (Em breve), mas Admin permanece 100% acessível
    expect(isVerticalEnabled("pets", { hostname: "ubtservicos.vercel.app", envOverrides: {} })).toBe(false);
    expect(isAdminVerticalEnabled("pets")).toBe(true);

    const superAdminCtx: any = {
      user_id: "admin-1",
      email: "fepasantander@gmail.com",
      global_role: "super_admin",
      memberships: [],
      establishment_memberships: [],
    };
    for (const p of [
      "/admin/pets/dashboard",
      "/admin/pets/estabelecimentos",
      "/admin/pets/profissionais",
      "/admin/pets/kyc",
      "/admin/pets/operacoes",
      "/admin/pets/comunidade",
      "/admin/pets/colaboradores",
    ]) {
      expect(canSeeAdminItem(superAdminCtx, p)).toBe(true);
    }

    // Financeiro mapeia pet_pedido & pet_servico para categoria "Pets"
    expect(mapServiceTypeToCategory("pet_pedido")).toBe("Pets");
    expect(mapServiceTypeToCategory("pet_servico")).toBe("Pets");

    // Edge Functions + PrestadorPetsPage (sigilo estrito de checkin_pin!)
    const gwSrc = readRel("supabase/functions/payment-gateway/index.ts");
    const whSrc = readRel("supabase/functions/payment-webhook/index.ts");
    const nfseSrc = readRel("supabase/functions/nfse-order-dispatch/index.ts");
    const prestadorPetsSrc = readRel("src/pages/prestador/PrestadorPetsPage.tsx");

    expect(gwSrc).toContain("simulate_hml_pet_pix_approval");
    expect(gwSrc).toContain("crmv_not_approved");
    expect(whSrc).toContain("pet_pedido");
    expect(whSrc).toContain("pet_servico");
    expect(nfseSrc).toContain("pet_pedidos");
    expect(nfseSrc).toContain("pet_agendamentos");
    expect(prestadorPetsSrc).not.toMatch(/\.select\([^)]*checkin_pin/);
    expect(prestadorPetsSrc).toContain("MenuSmartImportModal");
    expect(prestadorPetsSrc).toContain("SplitBrutoLiquidoInputs");
  });

  it("5. Landing comercial /pets abre em Light Default, tem aliases corretos, zero fetch no mount anônimo e Saiba mais na Home /", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect(getProviderLandingBySlug("pets")?.slug).toBe("pets");
    expect(PROVIDER_LANDING_ALIAS_MAP.petshop).toBe("pets");
    expect(PROVIDER_LANDING_ALIAS_MAP.veterinarios).toBe("pets");
    expect(PROVIDER_LANDING_ALIAS_MAP.racao).toBe("pets");

    render(
      <MemoryRouter initialEntries={["/pets"]}>
        <PublicProviderLandingPage slug="pets" />
      </MemoryRouter>,
    );

    const root = screen.getByTestId("public-provider-landing-pets");
    expect(root.getAttribute("data-commercial-theme")).toBe("light");
    expect(screen.getByTestId("commercial-hero-illustration").getAttribute("data-category")).toBe("pets");
    expect(fetchSpy).not.toHaveBeenCalled();

    const indexSrc = readRel("src/pages/Index.tsx");
    expect(indexSrc).toContain('slug: "pets"');
    fetchSpy.mockRestore();
  });

  it("6. Service Worker v107, script fail-closed de seed HML e documentação sincronizada", () => {
    const swSrc = readRel("public/sw.js");
    const htmlSrc = readRel("index.html");
    const seedSrc = readRel("scripts/hml/seed-hml-pets.mjs");
    expect(swSrc).toContain("ubt-v107-prod-20261228");
    expect(htmlSrc).toContain("/sw.js?v=20261228_v107");
    expect(seedSrc).toContain("bfqidoduceusbqlnrsol");
    expect(seedSrc).toContain("FAIL-CLOSED");
  });
});
