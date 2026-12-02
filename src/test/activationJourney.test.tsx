import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const { mockRpc, mockInvoke } = vi.hoisted(() => ({
  mockRpc: vi.fn(),
  mockInvoke: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: mockRpc,
    functions: {
      invoke: mockInvoke,
    },
  },
}));

import { clearActivationStatusCache } from "@/hooks/useActivationStatus";
import { ActivationNextStepCard } from "@/components/ActivationNextStepCard";
import {
  MercadoPagoConnectModal,
  MP_REGISTRATION_URL,
  MP_RETURN_TO_STORAGE_KEY,
} from "@/components/MercadoPagoConnectModal";

function LocationProbe() {
  const loc = useLocation();
  return <div data-testid="location-probe">{`${loc.pathname}${loc.search}`}</div>;
}

describe("Trilha de Ativação Progressiva — Fase 1 (v1.14.0)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearActivationStatusCache();
    sessionStorage.clear();
  });

  it("1. ActivationNextStepCard exibe SOMENTE Passo 2 quando step2_complementary_done = false e navega com returnTo", async () => {
    mockRpc.mockResolvedValueOnce({
      data: {
        user_id: "user-1",
        step1_initial_done: true,
        step2_complementary_done: false,
        step3_mp_connected: false,
        next_step: "complementary",
        completed_steps: 1,
        total_steps: 3,
        mp_connected_at: null,
        has_any_provider_profile: false,
        provider_kyc_summary: { mototaxi: "none", carro: "none", ambulante: "none", diarista: "none" },
      },
      error: null,
    });

    render(
      <MemoryRouter initialEntries={["/app/home"]}>
        <Routes>
          <Route path="/app/home" element={<ActivationNextStepCard returnTo="/app/home" />} />
          <Route path="/atualizacao-cadastral" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Passo 2 de 3 · Complete seu cadastro em Ubatuba/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Passo 3 de 3/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Completar cadastro/i }));

    await waitFor(() => {
      expect(screen.getByTestId("location-probe")).toHaveTextContent(
        "/atualizacao-cadastral?returnTo=%2Fapp%2Fhome",
      );
    });
  });

  it("2. ActivationNextStepCard mode='provider' exibe SOMENTE Passo 3 (Mercado Pago) quando step2 = true e step3_mp_connected = false", async () => {
    mockRpc.mockResolvedValueOnce({
      data: {
        user_id: "user-2",
        step1_initial_done: true,
        step2_complementary_done: true,
        step3_mp_connected: false,
        has_pix_key: true,
        step3_pix_done: true,
        next_step: "completed",
        completed_steps: 3,
        provider_next_step: "mercadopago",
        provider_completed_steps: 2,
        total_steps: 3,
        mp_connected_at: null,
        has_any_provider_profile: false,
        provider_kyc_summary: { mototaxi: "none", carro: "none", ambulante: "none", diarista: "none" },
      },
      error: null,
    });

    render(
      <MemoryRouter initialEntries={["/app/prestador/home"]}>
        <ActivationNextStepCard mode="provider" returnTo="/app/prestador/home" />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Passo 3 de 3 · Vincule sua conta Mercado Pago/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Passo 2 de 3/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Configurar Mercado Pago/i }));

    await waitFor(() => {
      expect(screen.getByText(/Você já tem conta no Mercado Pago\?/i)).toBeInTheDocument();
    });
  });

  it("3. ActivationNextStepCard retorna null (Home limpa) quando next_step = 'completed'", async () => {
    mockRpc.mockResolvedValueOnce({
      data: {
        user_id: "user-3",
        step1_initial_done: true,
        step2_complementary_done: true,
        step3_mp_connected: true,
        next_step: "completed",
        completed_steps: 3,
        total_steps: 3,
        mp_connected_at: "2026-11-28T12:00:00Z",
        has_any_provider_profile: true,
        provider_kyc_summary: { mototaxi: "approved", carro: "none", ambulante: "none", diarista: "none" },
      },
      error: null,
    });

    render(
      <MemoryRouter initialEntries={["/app/home"]}>
        <ActivationNextStepCard returnTo="/app/home" />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("get_my_activation_status");
    });
    expect(screen.queryByTestId("activation-next-step-card")).not.toBeInTheDocument();
  });

  it("4. MercadoPagoConnectModal: caminho 'Sim' chama get_oauth_url com /app/config/financeiro e caminho 'Não' exibe aviso obrigatório + link", async () => {
    const assignSpy = vi.fn();
    Object.defineProperty(window, "location", {
      value: {
        ...window.location,
        origin: "https://ubtservicos.vercel.app",
        pathname: "/app/home",
        assign: assignSpy,
      },
      writable: true,
    });

    mockInvoke.mockResolvedValue({
      data: {
        success: true,
        oauth_url: "https://auth.mercadopago.com.br/authorization?client_id=123&state=abc",
      },
      error: null,
    });

    const { rerender } = render(
      <MercadoPagoConnectModal isOpen={true} onClose={vi.fn()} returnTo="/app/home" />,
    );

    expect(screen.getByText(/Você já tem conta no Mercado Pago\?/i)).toBeInTheDocument();

    // Caminho "Sim"
    fireEvent.click(screen.getByRole("button", { name: /Sim, já tenho conta/i }));

    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith("payment-gateway", {
        body: {
          action: "get_oauth_url",
          redirect_uri: "https://ubtservicos.vercel.app/app/config/financeiro",
        },
      });
      expect(assignSpy).toHaveBeenCalledWith(
        "https://auth.mercadopago.com.br/authorization?client_id=123&state=abc",
      );
    });
    expect(sessionStorage.getItem(MP_RETURN_TO_STORAGE_KEY)).toBe("/app/home");

    // Reabre para testar caminho "Não"
    mockInvoke.mockClear();
    assignSpy.mockClear();
    rerender(<MercadoPagoConnectModal isOpen={false} onClose={vi.fn()} returnTo="/app/home" />);
    rerender(<MercadoPagoConnectModal isOpen={true} onClose={vi.fn()} returnTo="/app/home" />);

    fireEvent.click(screen.getByRole("button", { name: /Ainda não tenho conta/i }));

    expect(
      screen.getByText(/A UBT Serviços não é uma empresa do Mercado Pago/i),
    ).toBeInTheDocument();

    const createLink = screen.getByRole("link", { name: /Criar conta no Mercado Pago/i });
    expect(createLink).toHaveAttribute("href", MP_REGISTRATION_URL);
    expect(createLink).toHaveAttribute("target", "_blank");

    fireEvent.click(
      screen.getByRole("button", { name: /Já criei minha conta, vincular agora/i }),
    );

    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith("payment-gateway", {
        body: {
          action: "get_oauth_url",
          redirect_uri: "https://ubtservicos.vercel.app/app/config/financeiro",
        },
      });
      expect(assignSpy).toHaveBeenCalledTimes(1);
    });
  });

  it("5. Contrato SQL da migração: cofre KYC, 4 triggers, associations.marketplace_account_id e RPCs de ativação/contingência OAuth", () => {
    const sqlPath = path.resolve(
      process.cwd(),
      "supabase/migrations/20261129100000_activation_journey_kyc_vault_and_mp_contingency.sql",
    );
    const sql = fs.readFileSync(sqlPath, "utf8");

    // 13 colunas do Cofre KYC
    for (const col of [
      "cpf",
      "telefone",
      "chave_pix",
      "gender",
      "rg_cnh_frente_url",
      "rg_cnh_verso_url",
      "cnh_numero",
      "cnh_categoria",
      "cnh_frente_url",
      "cnh_verso_url",
      "selfie_url",
      "comprovante_residencia_url",
      "mei_cnpj",
    ]) {
      expect(sql).toContain(`ADD COLUMN IF NOT EXISTS ${col}`);
    }

    // 4 triggers nas tabelas de prestadores
    expect(sql).toContain("trg_sync_mototaxi_to_kyc_vault");
    expect(sql).toContain("trg_sync_carro_to_kyc_vault");
    expect(sql).toContain("trg_sync_ambulante_to_kyc_vault");
    expect(sql).toContain("trg_sync_diarista_to_kyc_vault");

    // Vínculo MP em Associações
    expect(sql).toContain("ALTER TABLE public.associations");
    expect(sql).toContain("marketplace_account_id uuid REFERENCES public.marketplace_accounts(id)");

    // RPCs e Contingência OAuth real
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.get_my_activation_status()");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.get_my_kyc_vault()");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.usuario_possui_mp_conectado(");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.release_my_godparent_contingency(");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.resolve_godparent_split_contingency()");
    expect(sql).toContain("public.usuario_possui_mp_conectado(NEW.godparent_tomador_id)");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.obter_resumo_financeiro_apadrinhamento(");
    expect(sql).toContain("'mp_connected', v_mp_connected");
  });
});
