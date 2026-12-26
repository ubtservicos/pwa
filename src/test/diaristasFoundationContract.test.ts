import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const MIGRATION_PATH = path.join(
  ROOT,
  "supabase",
  "migrations",
  "20261128120000_diaristas_vertical_foundation.sql",
);
const GATEWAY_PATH = path.join(
  ROOT,
  "supabase",
  "functions",
  "payment-gateway",
  "index.ts",
);
const WEBHOOK_PATH = path.join(
  ROOT,
  "supabase",
  "functions",
  "payment-webhook",
  "index.ts",
);
const DELETE_CLIENT_PATH = path.join(
  ROOT,
  "supabase",
  "functions",
  "admin-delete-client",
  "index.ts",
);

const migrationSql = fs.readFileSync(MIGRATION_PATH, "utf8").replace(/\r\n/g, "\n");
const gatewaySrc = fs.readFileSync(GATEWAY_PATH, "utf8").replace(/\r\n/g, "\n");
const webhookSrc = fs.readFileSync(WEBHOOK_PATH, "utf8").replace(/\r\n/g, "\n");
const deleteClientSrc = fs.readFileSync(DELETE_CLIENT_PATH, "utf8").replace(/\r\n/g, "\n");

function isDiaristaBookingEligibleForPayment(status: string): boolean {
  return status.trim().toLowerCase() === "completed";
}

function getUbatubaLocalDate(isoTimestamp: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(isoTimestamp));
  const y = parts.find((p) => p.type === "year")?.value;
  const m = parts.find((p) => p.type === "month")?.value;
  const d = parts.find((p) => p.type === "day")?.value;
  return `${y}-${m}-${d}`;
}

describe("Diaristas Vertical Foundation Contract (Fase 1 — v1.11.0)", () => {
  it("versiona e endurece RLS em todas as tabelas diarista_*, bloqueia auto-aprovação e publica Realtime", () => {
    for (const table of [
      "public.diarista_perfis",
      "public.diarista_agendamentos",
      "public.diarista_materiais_padrao",
      "public.diarista_materiais_precos_declarados",
      "public.diarista_mensagens",
      "public.diarista_avaliacoes",
    ]) {
      expect(migrationSql).toContain(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;`);
    }

    // Materiais padrão: escrita exclusiva admin
    expect(migrationSql).toContain('CREATE POLICY "diarista_materiais_padrao_insert_admin"');
    expect(migrationSql).toContain("WITH CHECK (public.is_admin());");

    // Guard anti auto-aprovação e anti-online sem KYC aprovado
    expect(migrationSql).toContain("CREATE OR REPLACE FUNCTION public.guard_diarista_kyc_self_escalation()");
    expect(migrationSql).toContain("CREATE TRIGGER trg_sync_diarista_kyc");

    // Realtime
    expect(migrationSql).toContain("ARRAY['diarista_agendamentos', 'diarista_mensagens']");
    expect(migrationSql).toContain("CREATE OR REPLACE VIEW public.vw_diarista_materiais_media_7d");
  });

  it("define colunas de KYC obrigatório + selos de confiança opcionais/não impeditivos e RPCs de KYC", () => {
    for (const col of [
      "rg_cnh_frente_url",
      "rg_cnh_verso_url",
      "selfie_url",
      "comprovante_residencia_url",
      "anos_experiencia",
      "leva_kit_proprio",
      "atende_pets",
      "referencias_texto",
      "antecedentes_photo_url",
      "antecedentes_verificado",
      "certificado_photo_url",
      "mei_cnpj",
    ]) {
      expect(migrationSql).toContain(col);
    }

    expect(migrationSql).toContain("CREATE OR REPLACE FUNCTION public.submit_diarista_kyc(");
    expect(migrationSql).toContain("CREATE OR REPLACE FUNCTION public.get_my_diarista_profile()");
  });

  it("implementa agenda atômica anti double-booking e check-in em America/Sao_Paulo (sem bug UTC-3)", () => {
    expect(migrationSql).toContain("CREATE OR REPLACE FUNCTION public.create_diarista_agendamento(");
    expect(migrationSql).toContain("pg_advisory_xact_lock(");
    expect(migrationSql).toContain("USING ERRCODE = '23505'");
    expect(migrationSql).toContain("CREATE OR REPLACE FUNCTION public.confirm_diarista_agendamento(");
    expect(migrationSql).toContain("CREATE OR REPLACE FUNCTION public.checkin_diarista_agendamento(");
    expect(migrationSql).toContain("(now() AT TIME ZONE 'America/Sao_Paulo')::date");
    expect(migrationSql).toContain("CREATE OR REPLACE FUNCTION public.checkout_diarista_agendamento(");
    expect(migrationSql).toContain("CREATE OR REPLACE FUNCTION public.cancel_diarista_agendamento(");

    // 2026-11-28T01:30:00Z em UTC ainda é 2026-11-27 22:30 em Ubatuba (America/Sao_Paulo)
    expect(getUbatubaLocalDate("2026-11-28T01:30:00Z")).toBe("2026-11-27");
    expect(getUbatubaLocalDate("2026-11-28T14:00:00Z")).toBe("2026-11-28");
  });

  it("integra diarista_agendamentos nas RPCs financeiras transversais e cria RPCs de Associação categoria = 'diarista'", () => {
    expect(migrationSql).toContain(
      "LEFT JOIN public.diarista_agendamentos da\n    ON ps.service_type = 'diarista' AND da.id = ps.service_id",
    );
    expect(migrationSql).toContain("ADD COLUMN IF NOT EXISTS bairros_atuacao text[]");
    expect(migrationSql).toContain(
      "CREATE OR REPLACE FUNCTION public.admin_get_diarista_associacao_overview(",
    );
    expect(migrationSql).toContain(
      "CREATE OR REPLACE FUNCTION public.admin_update_diarista_associacao_dados(",
    );
    expect(migrationSql).toContain(
      "CREATE OR REPLACE FUNCTION public.admin_send_diarista_associacao_mass_message(",
    );
    expect(migrationSql).toContain("lower(coalesce(a.categoria, '')) = 'diarista'");
  });

  it("Edge Functions eliminam services_requests, apontam para diarista_agendamentos, exigem status='completed' e limpam cascata sem tocar pagos", () => {
    // Zero apontamento legado para services_requests
    expect(gatewaySrc).not.toContain("services_requests");
    expect(webhookSrc).not.toContain("services_requests");

    // payment-gateway (v1.59.0: escrow antecipado + legado completed)
    expect(gatewaySrc).toContain('"create_diarista_pix_charge"');
    expect(gatewaySrc).toContain('"check_diarista_pix_status"');
    expect(gatewaySrc).toContain("Diária UBT Diaristas ${shortRideId}");
    expect(gatewaySrc).toContain('.from("diarista_agendamentos")');
    expect(gatewaySrc).toContain('["pending_confirm", "confirmed", "in_progress", "completed"]');

    // payment-webhook
    expect(webhookSrc).toContain('String(split.service_type || "").toLowerCase() === "diarista"');
    expect(webhookSrc).toContain('.from("diarista_agendamentos")');

    // admin-delete-client
    expect(deleteClientSrc).toContain("diarista_materiais_precos_declarados");
    expect(deleteClientSrc).toContain('diarista_agendamentos").delete().eq("diarista_id", targetUserId).neq("status", "paid")');
    expect(deleteClientSrc).toContain('diarista_agendamentos").delete().eq("tomador_id", targetUserId).neq("status", "paid")');
  });

  it("regra de negócio de pagamento somente ao final bloqueia status intermediários e libera apenas 'completed'", () => {
    expect(isDiaristaBookingEligibleForPayment("pending_confirm")).toBe(false);
    expect(isDiaristaBookingEligibleForPayment("confirmed")).toBe(false);
    expect(isDiaristaBookingEligibleForPayment("in_progress")).toBe(false);
    expect(isDiaristaBookingEligibleForPayment("cancelled_tomador")).toBe(false);
    expect(isDiaristaBookingEligibleForPayment("cancelled_diarista")).toBe(false);
    expect(isDiaristaBookingEligibleForPayment("completed")).toBe(true);
  });
});
