import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";

const { mockRpc } = vi.hoisted(() => ({
  mockRpc: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: mockRpc,
  },
}));

import AdminFechamentoRepassesPage from "@/pages/admin/AdminFechamentoRepassesPage";
import { FinancialComplianceLogFeed } from "@/components/admin/FinancialComplianceLogFeed";

const SAMPLE_CLOSING_PAYLOAD = {
  settings: {
    min_payout_amount: 0,
    credit_card_fee_percent: 4.99,
    caixinhas_payout_day: 10,
    third_party_payout_day: 15,
    ubt_profit_percent: 7.5,
    ubt_total_fee_percent: 10,
  },
  competencias: ["2026-12", "2026-11"],
  kpis: {
    total_caixinhas_dia10: 50,
    total_pix_e_restos_dia15: 120.5,
    total_aguardando_auditoria: 35.5,
    total_contingenciado: 10,
    total_pago: 25,
    total_pendente_geral: 160.5,
    rows_count: 3,
  },
  rows: [
    {
      group_key: "grp-padrinho-1",
      competencia: "2026-11",
      beneficiary_label: "Maria Caiçara",
      beneficiary_type: "usuario",
      beneficiary_user_id: "user-maria-1",
      beneficiary_association_id: null,
      beneficiary_doc: "123.456.789-00",
      consolidated_amount: 35.5,
      services_count: 4,
      expected_payout_date: "2026-12-15",
      categoria: "apadrinhados",
      tipo_repasse: "pix",
      chave_pix: "maria@ubt.app",
      tipo_chave_pix: "email",
      status_consolidado: "aguardando_auditoria",
      is_paid: false,
      below_min_payout: false,
      paid_at: null,
      e2e_comprovante: null,
      entry_ids: ["e-1", "e-2", "e-3", "e-4"],
    },
    {
      group_key: "grp-caixinha-1",
      competencia: "2026-11",
      beneficiary_label: "Caixinha Prêmio-Trabalhador",
      beneficiary_type: "ubt_caixinha",
      beneficiary_user_id: null,
      beneficiary_association_id: null,
      beneficiary_doc: null,
      consolidated_amount: 50,
      services_count: 10,
      expected_payout_date: "2026-12-10",
      categoria: "premio-trabalhador",
      tipo_repasse: "caixinhas",
      chave_pix: "Caixinha Prêmio-Trabalhador",
      tipo_chave_pix: "caixinha_mp",
      status_consolidado: "pendente",
      is_paid: false,
      below_min_payout: false,
      paid_at: null,
      e2e_comprovante: null,
      entry_ids: ["e-10"],
    },
    {
      group_key: "grp-assoc-1",
      competencia: "2026-11",
      beneficiary_label: "Associação Mototáxi Ubatuba",
      beneficiary_type: "associacao",
      beneficiary_user_id: null,
      beneficiary_association_id: "assoc-1",
      beneficiary_doc: "68.394.558/0001-32",
      consolidated_amount: 25,
      services_count: 2,
      expected_payout_date: "2026-12-15",
      categoria: "associacao",
      tipo_repasse: "pix",
      chave_pix: "68.394.558/0001-32",
      tipo_chave_pix: "cnpj",
      status_consolidado: "pago",
      is_paid: true,
      below_min_payout: false,
      paid_at: "2026-12-15T14:30:00Z",
      e2e_comprovante: "E105735212026121500001",
      entry_ids: ["e-20", "e-21"],
    },
  ],
};

describe("Fase 3 (v1.15.2) — Fechamento & Repasses Assistido e Logs Financeiros de Compliance", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      configurable: true,
    });
  });

  it("1. AdminFechamentoRepassesPage renderiza as 8 colunas obrigatórias, filtros (6 categorias + tipo), ORDER BY clicável, cópia de Chave Pix e Modal Assistido com comprovante E2E", async () => {
    mockRpc.mockImplementation((fn: string) => {
      if (fn === "admin_list_payout_closing") {
        return Promise.resolve({ data: SAMPLE_CLOSING_PAYLOAD, error: null });
      }
      if (fn === "admin_confirm_payout_group") {
        return Promise.resolve({
          data: { ok: true, updated_count: 4, total_amount: 35.5, paid_at: "2026-12-15T15:00:00Z" },
          error: null,
        });
      }
      if (fn === "admin_get_payout_group_details") {
        return Promise.resolve({
          data: [
            {
              id: "e-1",
              pagamento_id: "pag-1",
              created_at: "2026-11-28T13:00:00Z",
              vertical: "mototaxi",
              service_type: "mototaxi",
              base_amount: 20,
              charged_amount: 20,
              card_fee_amount: 0,
              payment_method: "pix",
              status: "approved",
              percent_applied: 0.5,
              amount: 0.1,
              role_origem: "padrinho_tomador",
              categoria: "apadrinhados",
              tipo_repasse: "pix",
              beneficiary_label: "Maria Caiçara",
              status_entry: "aguardando_auditoria",
              e2e_comprovante: null,
              paid_at: null,
              expected_payout_date: "2026-12-15",
              competencia: "2026-11",
            },
          ],
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    render(
      <MemoryRouter initialEntries={["/admin/financeiro/fechamento"]}>
        <AdminFechamentoRepassesPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Maria Caiçara")).toBeInTheDocument();
    });

    // As 8 colunas obrigatórias no cabeçalho da tabela
    const headers = screen.getAllByRole("columnheader").map((h) => h.textContent || "");
    expect(headers).toHaveLength(8);
    expect(headers[0]).toMatch(/Nome Usuário/i);
    expect(headers[1]).toMatch(/Valor Consolidado/i);
    expect(headers[2]).toMatch(/Qtd\. Serviços/i);
    expect(headers[3]).toMatch(/Data Prevista/i);
    expect(headers[4]).toMatch(/Categoria/i);
    expect(headers[5]).toMatch(/Tipo de Repasse/i);
    expect(headers[6]).toMatch(/Chave-Pix/i);
    expect(headers[7]).toMatch(/Repasse Feito/i);

    // Todas as 6 categorias disponíveis no filtro
    const catSelect = screen.getByLabelText(/Filtrar por Categoria/i) as HTMLSelectElement;
    const catValues = Array.from(catSelect.options).map((o) => o.value);
    for (const cat of [
      "premio-trabalhador",
      "premio-consumidor",
      "apadrinhados",
      "desapadrinhados",
      "associacao",
      "sem-associacao",
    ]) {
      expect(catValues).toContain(cat);
    }

    // Filtro por Categoria + Tipo de Repasse dispara nova chamada RPC com parâmetros corretos
    fireEvent.change(catSelect, { target: { value: "apadrinhados" } });
    fireEvent.change(screen.getByLabelText(/Filtrar por Tipo de Repasse/i), {
      target: { value: "pix" },
    });

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith(
        "admin_list_payout_closing",
        expect.objectContaining({
          p_categoria: "apadrinhados",
          p_tipo_repasse: "pix",
        }),
      );
    });

    // Clique em cabeçalho alternando ORDER BY (Valor Consolidado -> desc -> asc)
    fireEvent.click(screen.getByRole("button", { name: /Valor Consolidado/i }));
    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith(
        "admin_list_payout_closing",
        expect.objectContaining({
          p_sort_by: "consolidated_amount",
          p_sort_dir: "desc",
        }),
      );
    });

    fireEvent.click(screen.getByRole("button", { name: /Valor Consolidado/i }));
    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith(
        "admin_list_payout_closing",
        expect.objectContaining({
          p_sort_by: "consolidated_amount",
          p_sort_dir: "asc",
        }),
      );
    });

    // Botão Copiar Chave Pix
    fireEvent.click(screen.getByLabelText(/Copiar Chave Pix de Maria Caiçara/i));
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith("maria@ubt.app");

    // Dossiê de Auditoria ao clicar em Qtd. Serviços
    fireEvent.click(screen.getByRole("button", { name: /4 serviços/i }));
    await waitFor(() => {
      expect(screen.getByTestId("payout-dossier-modal")).toBeInTheDocument();
      expect(mockRpc).toHaveBeenCalledWith("admin_get_payout_group_details", {
        p_entry_ids: ["e-1", "e-2", "e-3", "e-4"],
      });
    });
    fireEvent.click(screen.getByLabelText(/Fechar dossiê/i));

    // Checkbox de Repasse Feito abre Modal Assistido e envia comprovante E2E
    fireEvent.click(screen.getByLabelText(/Confirmar repasse feito para Maria Caiçara/i));
    await waitFor(() => {
      expect(screen.getByTestId("assisted-payout-confirm-modal")).toBeInTheDocument();
    });
    expect(screen.getByText(/Auditoria Obrigatória:/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/ID da Transação \/ Comprovante E2E/i), {
      target: { value: "E105735212026121599999" },
    });
    fireEvent.change(screen.getByLabelText(/Observação/i), {
      target: { value: "CPF conferido no extrato" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Confirmar Repasse Feito/i }));

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("admin_confirm_payout_group", {
        p_entry_ids: ["e-1", "e-2", "e-3", "e-4"],
        p_e2e_comprovante: "E105735212026121599999",
        p_notes: "CPF conferido no extrato",
      });
    });
  });

  it("2. Modal Configurar Piso & Taxas chama admin_update_financial_settings com min_payout_amount e credit_card_fee_percent", async () => {
    mockRpc.mockImplementation((fn: string) => {
      if (fn === "admin_list_payout_closing") {
        return Promise.resolve({ data: SAMPLE_CLOSING_PAYLOAD, error: null });
      }
      if (fn === "admin_update_financial_settings") {
        return Promise.resolve({ data: { ok: true }, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    });

    render(
      <MemoryRouter>
        <AdminFechamentoRepassesPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Maria Caiçara")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Configurar Piso & Taxas/i }));
    await waitFor(() => {
      expect(screen.getByTestId("financial-settings-modal")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Piso Mínimo de Repasse/i), {
      target: { value: "25.00" },
    });
    fireEvent.change(screen.getByLabelText(/Taxa de Cartão de Crédito/i), {
      target: { value: "5.29" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Salvar Parâmetros/i }));

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("admin_update_financial_settings", {
        p_min_payout_amount: 25,
        p_credit_card_fee_percent: 5.29,
        p_caixinhas_payout_day: 10,
        p_third_party_payout_day: 15,
      });
    });
  });

  it("3. FinancialComplianceLogFeed exibe mensagens amigáveis em português e filtra por tipo de evento", async () => {
    mockRpc.mockResolvedValue({
      data: {
        total_count: 2,
        counts_by_event_type: { payout_confirmed: 1, settings_updated: 1 },
        competencias: ["2026-12", "2026-11"],
        logs: [
          {
            id: "log-1",
            actor_user_id: "adm-1",
            actor_email: "ubt.servicos@gmail.com",
            actor_role: "admin",
            event_type: "payout_confirmed",
            friendly_message:
              "Repasse de R$ 35,50 (4 serviço(s), categoria apadrinhados, via pix) confirmado para Maria Caiçara por ubt.servicos@gmail.com. Comprovante/E2E: E105735212026121599999.",
            entity_type: "split_ledger_entries",
            entity_id: "e-1",
            competencia: "2026-11",
            amount: 35.5,
            metadata: {},
            created_at: "2026-12-15T15:00:00Z",
          },
          {
            id: "log-2",
            actor_user_id: "adm-1",
            actor_email: "ubt.servicos@gmail.com",
            actor_role: "admin",
            event_type: "settings_updated",
            friendly_message:
              "Configurações financeiras atualizadas: taxa cartão 4.99% -> 5.29%, piso de repasse R$ 0.00 -> R$ 25.00.",
            entity_type: "platform_financial_settings",
            entity_id: "1",
            competencia: "2026-12",
            amount: 25,
            metadata: {},
            created_at: "2026-12-15T14:00:00Z",
          },
        ],
      },
      error: null,
    });

    render(<FinancialComplianceLogFeed />);

    await waitFor(() => {
      expect(screen.getByTestId("compliance-log-item-log-1")).toBeInTheDocument();
    });
    expect(
      screen.getByText(/Repasse de R\$ 35,50 \(4 serviço\(s\), categoria apadrinhados, via pix\) confirmado para Maria Caiçara/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Configurações financeiras atualizadas: taxa cartão 4\.99% -> 5\.29%/i),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Filtrar por tipo de evento/i), {
      target: { value: "payout_confirmed" },
    });

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("admin_list_financial_compliance_logs", {
        p_event_type: "payout_confirmed",
        p_competencia: null,
        p_search: null,
        p_limit: 100,
      });
    });
  });

  it("4. Contrato SQL da migração 20261129190000: 6 RPCs restritas a is_admin(), exclusão de ubt-lucro, whitelist ORDER BY e logs em compliance + audit", () => {
    const sqlPath = path.resolve(
      process.cwd(),
      "supabase/migrations/20261129190000_admin_payout_closing_and_compliance.sql",
    );
    const sql = fs.readFileSync(sqlPath, "utf8");

    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.admin_list_payout_closing(");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.admin_get_payout_group_details(");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.admin_confirm_payout_group(");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.admin_set_payout_group_compliance_hold(");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.admin_update_financial_settings(");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.admin_list_financial_compliance_logs(");
    expect(sql).toContain("WHERE sle.categoria <> 'ubt-lucro'");
    expect(sql).toContain("AND sle.status <> 'cancelado_estorno'");
    expect(sql).toContain("IF NOT public.is_admin() THEN");
    expect(sql).toContain("'payout_confirmed'");
    expect(sql).toContain("'audit_blocked'");
    expect(sql).toContain("'audit_approved'");
    expect(sql).toContain("INSERT INTO public.financial_compliance_logs");
    expect(sql).toContain("INSERT INTO public.admin_audit_logs");
    expect(sql).toContain("NOTIFY pgrst, 'reload schema';");
  });
});
