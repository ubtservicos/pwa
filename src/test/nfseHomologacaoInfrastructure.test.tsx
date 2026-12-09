import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";
import nodeCrypto from "node:crypto";
import nodeTls from "node:tls";
import nodeZlib from "node:zlib";
import forge from "node-forge";

const { mockFrom, mockRpc, mockFunctionsInvoke, mockStorageCreateSignedUrl } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
  mockFunctionsInvoke: vi.fn(),
  mockStorageCreateSignedUrl: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: mockFrom,
    rpc: mockRpc,
    functions: {
      invoke: mockFunctionsInvoke,
    },
    storage: {
      from: vi.fn(() => ({
        createSignedUrl: mockStorageCreateSignedUrl,
      })),
    },
  },
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

import {
  NFSE_ADN_PRODUCAO_URL,
  NFSE_CHAVE_ACESSO_RE,
  NFSE_DEFAULT_CONFIG,
  NFSE_SCHEMA_VERSION,
  NFSE_SEFIN_PRODUCAO_URL,
  NFSE_VER_APLIC,
  NFSE_XML_CONTENT_TYPE,
  assertHomologacaoAmbiente,
  buildCancelEventXml,
  buildDpsId,
  buildDpsXml,
  calculateNfseBase,
  classifyCertExpiry,
  evaluateGovBrSchemaWatch,
  extractSefinError,
  isSchemaVersionDriftError,
  isValidChaveAcesso,
  normalizeChaveAcesso,
  resolveNfseAmbienteConfig,
} from "@/lib/nfseNacional";
import {
  generateLocalDanfsePdf,
  parseNfseXmlForDanfse,
} from "../../supabase/functions/_shared/danfsePdfGenerator";
import { canSeeAdminItem, type AccessContextData } from "@/lib/accessControl";
import AdminNfseNacionalPage from "@/pages/admin/AdminNfseNacionalPage";
import {
  extractPemFromPkcs12,
  handleNfseMtlsRelay,
  resolveAllowedUpstream,
  type RelayRequest,
  type RelayResponse,
} from "../../api/nfse-mtls-relay";

function makeQueryChain(result: { data?: any; error?: any }) {
  const chain: any = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    single: vi.fn(() => Promise.resolve(result)),
    then: (resolve: any, reject?: any) => Promise.resolve(result).then(resolve, reject),
  };
  return chain;
}

function makeAccessCtx(overrides: Partial<AccessContextData> = {}): AccessContextData {
  return {
    user_id: "u-1",
    email: "financeiro@ubt.local",
    nome: "Teste",
    tipo_pessoa: "PF",
    is_cnpj: false,
    global_role: "financeiro",
    has_admin_access: true,
    has_app_access: true,
    memberships: [],
    establishment_memberships: [],
    pending_unlink_requests: [],
    ...overrides,
  };
}

describe("v1.37.0 — Infraestrutura Fiscal NFS-e Padrão Nacional em Homologação", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("1. calculateNfseBase: calcula taxa UBT exclusiva (10%, 15%, 20%), exclui frete retido da base e isenta arte_cultura (0%)", () => {
    // 10% sobre R$ 100,00 com R$ 15,00 de frete retido -> base = R$ 10,00 (NUNCA R$ 11,50 nem R$ 25,00)
    const r10 = calculateNfseBase({
      categoria: "pizzas",
      valorTransacaoBruta: 100,
      valorFreteRetido: 15,
      taxaIntermediacaoPct: 10,
    });
    expect(r10.exempt).toBe(false);
    expect(r10.valorServicoNfse).toBe(10);
    expect(r10.valorFreteRetido).toBe(15);

    // 15% futuro
    const r15 = calculateNfseBase({
      categoria: "adegas",
      valorTransacaoBruta: 200,
      valorFreteRetido: 20,
      taxaIntermediacaoPct: 15,
    });
    expect(r15.exempt).toBe(false);
    expect(r15.valorServicoNfse).toBe(30);

    // 20% futuro
    const r20 = calculateNfseBase({
      categoria: "mototaxi",
      valorTransacaoBruta: 50,
      valorFreteRetido: 8,
      taxaIntermediacaoPct: 20,
    });
    expect(r20.exempt).toBe(false);
    expect(r20.valorServicoNfse).toBe(10);

    // Arte & Cultura -> isento (0%) sem disparar emissão
    const arte = calculateNfseBase({
      categoria: "arte_cultura",
      valorTransacaoBruta: 500,
      valorFreteRetido: 0,
      taxaIntermediacaoPct: 10,
    });
    expect(arte.exempt).toBe(true);
    expect(arte.reason).toBe("skipped_exempt");
    expect(arte.valorServicoNfse).toBe(0);

    // Taxa 0% em qualquer categoria -> isento
    const zeroRate = calculateNfseBase({
      categoria: "pizzas",
      valorTransacaoBruta: 120,
      valorFreteRetido: 10,
      taxaIntermediacaoPct: 0,
    });
    expect(zeroRate.exempt).toBe(true);
    expect(zeroRate.reason).toBe("skipped_exempt");
  });

  it("2. buildDpsId, buildDpsXml e assertHomologacaoAmbiente: Id de 45 chars, tpAmb=2, cTribNac=100202, cNBS=102010000 e trava dura contra produção", () => {
    const dpsId = buildDpsId({
      codigoMunicipioIbge: "3555406",
      cnpjEmitente: "68.394.558/0001-32",
      serieDps: "900",
      numeroDps: 42,
    });
    expect(dpsId).toHaveLength(45);
    expect(dpsId).toBe("DPS355540626839455800013200900000000000000042");

    const built = buildDpsXml({
      ambiente: "homologacao",
      emitenteCnpj: NFSE_DEFAULT_CONFIG.emitente_cnpj,
      emitenteInscricaoMunicipal: "12345",
      codigoMunicipioIbge: NFSE_DEFAULT_CONFIG.emitente_codigo_municipio_ibge,
      serieDps: "900",
      numeroDps: 42,
      tomadorTipo: "cpf",
      tomadorDocumento: "12345678909",
      tomadorNome: "João da Silva Teste",
      codigoTributacaoNacional: NFSE_DEFAULT_CONFIG.codigo_tributacao_nacional,
      codigoNbs: NFSE_DEFAULT_CONFIG.codigo_nbs,
      descricaoServico: NFSE_DEFAULT_CONFIG.descricao_padrao,
      valorServicoNfse: 10,
      aliquotaSimplesNacional: 15.5,
      dataEmissao: new Date("2026-12-08T15:00:00Z"),
    });

    expect(built.dpsId).toHaveLength(45);
    expect(built.xml).toContain(`versao="${NFSE_SCHEMA_VERSION}"`);
    expect(built.xml).toContain('versao="1.02"');
    expect(built.xml).toContain("<tpAmb>2</tpAmb>");
    expect(built.xml).toContain("<finNFSe>0</finNFSe>");
    expect(built.xml).toContain("<indDest>0</indDest>");
    expect(built.xml).toContain("<cLocEmi>3555406</cLocEmi>");
    expect(built.xml).toContain("<cTribNac>100202</cTribNac>");
    expect(built.xml).toContain("<cNBS>102010000</cNBS>");
    expect(built.xml).toContain("<opSimpNac>3</opSimpNac><regApTribSN>1</regApTribSN><regEspTrib>0</regEspTrib>");
    expect(built.xml).toContain("<vServ>10.00</vServ>");

    // Trava legada assertHomologacaoAmbiente + suporte dual-ambiente em buildDpsXml (tpAmb=1 em produção, rejeição de inválido)
    expect(() => assertHomologacaoAmbiente("producao", "homologacao")).toThrow(
      /production_locked_in_v1370/,
    );
    expect(() => assertHomologacaoAmbiente("homologacao", "producao")).toThrow(
      /production_locked_in_v1370/,
    );
    const prodDps = buildDpsXml({
      ambiente: "producao",
      emitenteCnpj: "68394558000132",
      codigoMunicipioIbge: "3555406",
      serieDps: "900",
      numeroDps: 1,
      tomadorTipo: "cpf",
      tomadorDocumento: "12345678909",
      tomadorNome: "Tomador Producao",
      codigoTributacaoNacional: "100202",
      codigoNbs: "102010000",
      descricaoServico: "Taxa UBT Producao",
      valorServicoNfse: 10,
      aliquotaSimplesNacional: 6,
    });
    expect(prodDps.xml).toContain("<tpAmb>1</tpAmb>");
    expect(() =>
      buildDpsXml({
        ambiente: "staging",
        emitenteCnpj: "68394558000132",
        codigoMunicipioIbge: "3555406",
        serieDps: "900",
        numeroDps: 1,
        tomadorTipo: "cpf",
        tomadorDocumento: "12345678909",
        tomadorNome: "Invalido",
        codigoTributacaoNacional: "100202",
        codigoNbs: "102010000",
        descricaoServico: "Teste",
        valorServicoNfse: 10,
        aliquotaSimplesNacional: 15.5,
      }),
    ).toThrow(/invalid_nfse_environment/);
  });

  it("3. classifyCertExpiry: classifica corretamente >30d (ok), <=30d, <=15d, <=7d e vencido", () => {
    const baseNow = new Date("2026-12-08T12:00:00Z");
    const addDays = (d: number) => new Date(baseNow.getTime() + d * 86400_000);

    expect(classifyCertExpiry(addDays(90), baseNow).alertLevel).toBe("ok");
    expect(classifyCertExpiry(addDays(31), baseNow).alertLevel).toBe("ok");
    expect(classifyCertExpiry(addDays(30), baseNow).alertLevel).toBe("warning_30d");
    expect(classifyCertExpiry(addDays(16), baseNow).alertLevel).toBe("warning_30d");
    expect(classifyCertExpiry(addDays(15), baseNow).alertLevel).toBe("warning_15d");
    expect(classifyCertExpiry(addDays(8), baseNow).alertLevel).toBe("warning_15d");
    expect(classifyCertExpiry(addDays(7), baseNow).alertLevel).toBe("critical_7d");
    expect(classifyCertExpiry(addDays(1), baseNow).alertLevel).toBe("critical_7d");
    expect(classifyCertExpiry(addDays(0), baseNow).alertLevel).toBe("expired");
    expect(classifyCertExpiry(addDays(-3), baseNow).alertLevel).toBe("expired");
  });

  it("4. /admin/financeiro/nfse: restrito exclusivamente a Super Admin, exibe banner Homologação, bloqueia Arte & Cultura e cancela via modal Dark Gamer/Bet sem window.confirm", async () => {
    // RBAC estrito: somente super_admin / fundador acessa /admin/financeiro/nfse
    expect(
      canSeeAdminItem(makeAccessCtx({ global_role: "super_admin", email: "super@ubt.app" }), "/admin/financeiro/nfse"),
    ).toBe(true);
    expect(
      canSeeAdminItem(makeAccessCtx({ global_role: "usuario", email: "fepasantander@gmail.com" }), "/admin/financeiro/nfse"),
    ).toBe(true);
    expect(
      canSeeAdminItem(makeAccessCtx({ global_role: "admin", email: "admin2@ubt.app" }), "/admin/financeiro/nfse"),
    ).toBe(false);
    expect(
      canSeeAdminItem(makeAccessCtx({ global_role: "financeiro", email: "fin@ubt.app" }), "/admin/financeiro/nfse"),
    ).toBe(false);
    expect(
      canSeeAdminItem(makeAccessCtx({ global_role: "operator", email: "op@ubt.app" }), "/admin/financeiro/nfse"),
    ).toBe(false);

    mockFrom.mockImplementation((table: string) => {
      if (table === "nfse_config_fiscal") {
        return makeQueryChain({
          data: { id: 1, ...NFSE_DEFAULT_CONFIG, cert_subject: null, cert_cnpj: null, cert_not_after: null, cert_checked_at: null },
          error: null,
        });
      }
      if (table === "nfse_emissoes") {
        return makeQueryChain({
          data: [
            {
              id: "emissao-1",
              idempotency_key: "manual_test:1",
              ambiente: "homologacao",
              origem_tipo: "manual_teste",
              origem_id: null,
              categoria: "pizzas",
              numero_dps: 1,
              serie_dps: "900",
              dps_id: "DPS355540626839455800013200900000000000000001",
              tomador_tipo: "cpf",
              tomador_documento: "12345678909",
              tomador_nome: "Cliente Homologação",
              tomador_email: null,
              valor_transacao_bruta: 100,
              valor_frete_retido: 12,
              taxa_intermediacao_pct: 10,
              valor_servico_nfse: 10,
              codigo_tributacao_nacional: "100202",
              codigo_nbs: "102010000",
              descricao_servico: NFSE_DEFAULT_CONFIG.descricao_padrao,
              status: "authorized",
              chave_acesso: "35554062268394558000132000000000000000000000000001",
              numero_nfse: "1",
              protocolo: "PROT-1",
              xml_dps_path: "homologacao/dps.xml",
              xml_nfse_path: "homologacao/nfse.xml",
              danfse_pdf_path: "homologacao/danfse.pdf",
              erro_codigo: null,
              erro_mensagem: null,
              cancelamento_motivo: null,
              cancelado_em: null,
              created_at: "2026-12-08T15:00:00Z",
            },
          ],
          error: null,
        });
      }
      return makeQueryChain({ data: null, error: null });
    });

    mockFunctionsInvoke.mockResolvedValue({
      data: { success: true, configured: false, ambiente: "homologacao" },
      error: null,
    });

    render(
      <MemoryRouter initialEntries={["/admin/financeiro/nfse"]}>
        <AdminNfseNacionalPage />
      </MemoryRouter>,
    );

    // 1. Banner de Homologação obrigatório
    expect(screen.getByTestId("nfse-ambiente-banner")).toHaveTextContent(
      /AMBIENTE DE HOMOLOGAÇÃO · PRODUÇÃO RESTRITA \(nfse\.gov\.br\) — NOTAS SEM VALIDADE FISCAL/i,
    );

    // 2. Card de Certificado A1 aguardando Secrets (sem upload de .pfx)
    expect(screen.getByTestId("nfse-cert-awaiting-secrets")).toHaveTextContent("NFSE_CERT_PFX_B64");
    expect(screen.getByTestId("nfse-cert-awaiting-secrets")).toHaveTextContent("NFSE_CERT_PASSWORD");

    // 3. Selecionar Arte & Cultura bloqueia emissão de teste automaticamente
    fireEvent.change(screen.getByTestId("nfse-test-categoria"), {
      target: { value: "arte_cultura" },
    });
    expect(screen.getByTestId("nfse-exempt-warning")).toHaveTextContent(/Isento de NFS-e/i);
    expect(screen.getByTestId("nfse-emit-test-btn")).toBeDisabled();

    // 4. Botão Cancelar abre modal Dark Gamer/Bet exigindo justificativa >= 15 chars (zero window.confirm)
    await waitFor(() => {
      expect(screen.getByTestId("nfse-open-cancel-emissao-1")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("nfse-open-cancel-emissao-1"));
    expect(screen.getByTestId("nfse-cancel-modal")).toBeInTheDocument();
    expect(screen.getByTestId("nfse-confirm-cancel-btn")).toBeDisabled();

    fireEvent.change(screen.getByTestId("nfse-cancel-motivo-input"), {
      target: { value: "Cancelamento controlado em homologação SEFIN." },
    });
    expect(screen.getByTestId("nfse-confirm-cancel-btn")).not.toBeDisabled();

    // 5. Garantir zero window.confirm() no código-fonte da página
    const pageSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/pages/admin/AdminNfseNacionalPage.tsx"),
      "utf8",
    );
    expect(pageSrc).not.toContain("window.confirm(");
  });

  it("5. v1.37.1 — Criptografia nativa (node:crypto/node:zlib) sem RSA pure-JS no motor _shared + alerta visual destacado e recarga automática de auditoria na UI", async () => {
    // 5A. Contrato estrutural do motor fiscal _shared/nfseNacional.ts e nfse-emitir
    const sharedSrc = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/functions/_shared/nfseNacional.ts"),
      "utf8",
    );
    expect(sharedSrc).toContain('import crypto from "node:crypto"');
    expect(sharedSrc).toContain('import zlib from "node:zlib"');
    expect(sharedSrc).toContain("crypto.pbkdf2Sync");
    expect(sharedSrc).toContain("crypto.createSign");
    expect(sharedSrc).toContain("zlib.gzipSync");
    expect(sharedSrc).toContain("NFSE_MTLS_RELAY_URL");
    expect(sharedSrc).toContain("NFSE_MTLS_RELAY_SECRET");
    expect(sharedSrc).toContain("x-nfse-relay-secret");
    expect(sharedSrc).toContain("expectBinary: true");
    // Nunca assinar RSA em JS puro com privateKeyObj.sign
    expect(sharedSrc).not.toContain("privateKeyObj.sign");

    const emitirSrc = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/functions/nfse-emitir/index.ts"),
      "utf8",
    );
    // Persistência imediata em 'processing' ocorre ANTES de signDpsXml e mtlsRequest
    const insertIdx = emitirSrc.indexOf('status: "processing"');
    const signIdx = emitirSrc.indexOf("signDpsXml(");
    const mtlsIdx = emitirSrc.indexOf("mtlsRequest(");
    expect(insertIdx).toBeGreaterThan(0);
    expect(signIdx).toBeGreaterThan(insertIdx);
    expect(mtlsIdx).toBeGreaterThan(signIdx);

    // 5B. Assinatura nativa RSA-SHA256 / digest SHA-256 via WebCrypto (crypto.subtle) sobre XML da DPS
    const built = buildDpsXml({
      ambiente: "homologacao",
      emitenteCnpj: NFSE_DEFAULT_CONFIG.emitente_cnpj,
      codigoMunicipioIbge: NFSE_DEFAULT_CONFIG.emitente_codigo_municipio_ibge,
      serieDps: "900",
      numeroDps: 7,
      tomadorTipo: "cpf",
      tomadorDocumento: "12345678909",
      tomadorNome: "Tomador Cripto Nativa",
      codigoTributacaoNacional: "100202",
      codigoNbs: "102010000",
      descricaoServico: NFSE_DEFAULT_CONFIG.descricao_padrao,
      valorServicoNfse: 10,
      aliquotaSimplesNacional: 15.5,
    });
    const digestBuf = await globalThis.crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(built.infDpsXml),
    );
    expect(digestBuf.byteLength).toBe(32);

    // 5C. Erro HTTP / 502 / 546 em nfse-emitir exibe alerta visual destacado e recarrega a tabela de auditoria
    let emissoesCalls = 0;
    mockFrom.mockImplementation((table: string) => {
      if (table === "nfse_config_fiscal") {
        return makeQueryChain({
          data: { id: 1, ...NFSE_DEFAULT_CONFIG, cert_subject: null, cert_cnpj: null, cert_not_after: null, cert_checked_at: null },
          error: null,
        });
      }
      if (table === "nfse_emissoes") {
        emissoesCalls += 1;
        return makeQueryChain({ data: [], error: null });
      }
      return makeQueryChain({ data: null, error: null });
    });

    mockFunctionsInvoke.mockResolvedValue({
      data: {
        success: false,
        error: "mtls_tls12_renegotiation_unsupported",
        message:
          "O servidor SEFIN Nacional (Microsoft-IIS/10.0) exige renegociação TLS 1.2 (HelloRequest).",
      },
      error: null,
    });

    render(
      <MemoryRouter initialEntries={["/admin/financeiro/nfse"]}>
        <AdminNfseNacionalPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(emissoesCalls).toBeGreaterThanOrEqual(1);
    });
    const callsBeforeEmit = emissoesCalls;

    fireEvent.change(screen.getByTestId("nfse-test-tomador-doc"), {
      target: { value: "12345678909" },
    });
    fireEvent.change(screen.getByTestId("nfse-test-tomador-nome"), {
      target: { value: "Cliente Teste Erro Visivel" },
    });
    fireEvent.click(screen.getByTestId("nfse-emit-test-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("nfse-operation-error-banner")).toHaveTextContent(
        /mtls_tls12_renegotiation_unsupported/i,
      );
      expect(screen.getByTestId("nfse-operation-error-banner")).toHaveTextContent(
        /nfse-emitir/i,
      );
      expect(emissoesCalls).toBeGreaterThan(callsBeforeEmit);
    });
  });

  it("6. v1.37.2 — Micro-Relay mTLS OpenSSL (api/nfse-mtls-relay.ts), vercel.json anti-interceptação e botão 'Testar Conexão SEFIN (mTLS)' na UI", async () => {
    // 6A. vercel.json exclui /api/ do rewrite de SPA
    const vercelCfg = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), "vercel.json"), "utf8"),
    );
    expect(vercelCfg.rewrites[0].source).toContain("api/");

    // Helper para invocar o handler Node.js do relay em memória
    const invokeRelay = async (
      opts: {
        method?: string;
        headers?: Record<string, string>;
        body?: unknown;
      },
      env: Record<string, string | undefined>,
      dispatcher?: any,
    ) => {
      let statusCode = 200;
      let rawBody = "";
      const resHeaders: Record<string, string> = {};
      const req = {
        method: opts.method ?? "POST",
        headers: opts.headers ?? {},
        body: opts.body,
      } as unknown as RelayRequest;
      const res = {
        get statusCode() {
          return statusCode;
        },
        set statusCode(code: number) {
          statusCode = code;
        },
        setHeader(k: string, v: string) {
          resHeaders[k.toLowerCase()] = v;
        },
        end(chunk?: string) {
          rawBody = chunk || "";
        },
      } as unknown as RelayResponse;
      await handleNfseMtlsRelay(req, res, { env, dispatcher });
      return { statusCode, json: rawBody ? JSON.parse(rawBody) : null, headers: resHeaders };
    };

    const validEnv = {
      NFSE_AMBIENTE: "homologacao",
      NFSE_MTLS_RELAY_SECRET: "segredo-super-forte-homologacao",
      NFSE_CERT_PFX_B64: "ZmFrZS1wZng=",
      NFSE_CERT_PASSWORD: "senha",
    };

    // 6B. Rejeita método != POST (405)
    const r405 = await invokeRelay({ method: "GET" }, validEnv);
    expect(r405.statusCode).toBe(405);

    // 6C. Rejeita segredo inválido (401)
    const r401 = await invokeRelay(
      { headers: { "x-nfse-relay-secret": "segredo-errado" }, body: { probe: true } },
      validEnv,
    );
    expect(r401.statusCode).toBe(401);

    // 6D. Trava ambiente inválido ou ausente (403 / invalid_nfse_environment)
    const r403 = await invokeRelay(
      { headers: { "x-nfse-relay-secret": validEnv.NFSE_MTLS_RELAY_SECRET }, body: { probe: true } },
      { ...validEnv, NFSE_AMBIENTE: "staging" },
    );
    expect(r403.statusCode).toBe(403);
    expect(r403.json.error_code).toBe("invalid_nfse_environment");

    const r403Empty = await invokeRelay(
      { headers: { "x-nfse-relay-secret": validEnv.NFSE_MTLS_RELAY_SECRET }, body: { probe: true } },
      { ...validEnv, NFSE_AMBIENTE: "" },
    );
    expect(r403Empty.statusCode).toBe(403);
    expect(r403Empty.json.error_code).toBe("invalid_nfse_environment");

    // 6E. Retorna 503 estruturado quando falta cert env (sem vazar valores)
    const r503 = await invokeRelay(
      { headers: { "x-nfse-relay-secret": validEnv.NFSE_MTLS_RELAY_SECRET }, body: { probe: true } },
      { ...validEnv, NFSE_CERT_PFX_B64: "", NFSE_CERT_PASSWORD: "" },
    );
    expect(r503.statusCode).toBe(503);
    expect(r503.json.error_code).toBe("relay_not_configured");
    expect(r503.json.missing_env).toEqual(["NFSE_CERT_PFX_B64", "NFSE_CERT_PASSWORD"]);

    // 6F. Proteção estrita anti-SSRF / allowlist
    expect(() => resolveAllowedUpstream({ target: "evil", path: "/SefinNacional/nfse" })).toThrow(/invalid_target/);
    expect(() => resolveAllowedUpstream({ target: "sefin", path: "/SefinNacional/../etc/passwd" })).toThrow(/invalid_path/);
    expect(() => resolveAllowedUpstream({ target: "sefin", path: "/SefinNacional/@evil.com" })).toThrow(/invalid_path/);
    expect(() => resolveAllowedUpstream({ target: "sefin", path: "/danfse/123" })).toThrow(/forbidden_path_prefix/);
    expect(() => resolveAllowedUpstream({ target: "adn", path: "/SefinNacional/nfse" })).toThrow(/forbidden_path_prefix/);

    const rSsrf = await invokeRelay(
      {
        headers: { "x-nfse-relay-secret": validEnv.NFSE_MTLS_RELAY_SECRET },
        body: { target: "sefin", path: "/admin/hack", method: "GET" },
      },
      validEnv,
    );
    expect(rSsrf.statusCode).toBe(403);

    // 6G. Modo probe e modo binário ADN (DANFSe PDF) funcionam com dispatcher OpenSSL
    const fakeDispatcher = vi.fn(async (upstream: any) => ({
      upstream_status: upstream.isProbe ? 404 : 200,
      content_type: upstream.target === "adn" ? "application/pdf" : "application/json",
      server_header: "Microsoft-IIS/10.0",
      tls_protocol: "TLSv1.2",
      tls_cipher: "TLS_ECDHE_RSA_WITH_AES_256_GCM_SHA384",
      latency_ms: 142,
      bodyBuffer: Buffer.from(upstream.target === "adn" ? "%PDF-1.7-DANFSE" : '{"ok":true}'),
    }));

    const rProbe = await invokeRelay(
      { headers: { "x-nfse-relay-secret": validEnv.NFSE_MTLS_RELAY_SECRET }, body: { probe: true } },
      validEnv,
      fakeDispatcher,
    );
    expect(rProbe.statusCode).toBe(200);
    expect(rProbe.json.ok).toBe(true);
    expect(rProbe.json.upstream_status).toBe(404);
    expect(rProbe.json.tls_protocol).toBe("TLSv1.2");
    expect(rProbe.json.server_header).toBe("Microsoft-IIS/10.0");

    const rDanfse = await invokeRelay(
      {
        headers: { "x-nfse-relay-secret": validEnv.NFSE_MTLS_RELAY_SECRET },
        body: { target: "adn", path: "/danfse/35554062268394558000132", method: "GET", expectBinary: true },
      },
      validEnv,
      fakeDispatcher,
    );
    expect(rDanfse.statusCode).toBe(200);
    expect(Buffer.from(rDanfse.json.body_base64, "base64").toString("utf8")).toBe("%PDF-1.7-DANFSE");

    // 6H. UI AdminNfseNacionalPage renderiza indicador Relay mTLS e botão Testar Conexão SEFIN (mTLS)
    mockFrom.mockImplementation((table: string) => {
      if (table === "nfse_config_fiscal") {
        return makeQueryChain({
          data: { id: 1, ...NFSE_DEFAULT_CONFIG, cert_subject: null, cert_cnpj: null, cert_not_after: null, cert_checked_at: null },
          error: null,
        });
      }
      return makeQueryChain({ data: [], error: null });
    });

    mockFunctionsInvoke.mockResolvedValue({
      data: {
        success: true,
        configured: true,
        relay_configured: true,
        subject: "UBT PLATAFORMA DIGITAL LTDA:68394558000132",
        cnpj: "68394558000132",
        not_after: "2027-12-08T14:16:00Z",
        days_remaining: 364,
        alert_level: "ok",
        checked_at: "2026-12-08T20:30:00Z",
        mtls_probe: {
          ok: true,
          sefin_status: 404,
          tls_protocol: "TLSv1.2",
          tls_cipher: "TLS_ECDHE_RSA_WITH_AES_256_GCM_SHA384",
          elapsed_ms: 148,
        },
      },
      error: null,
    });

    render(
      <MemoryRouter initialEntries={["/admin/financeiro/nfse"]}>
        <AdminNfseNacionalPage />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("nfse-relay-status-badge")).toHaveTextContent(
      /Relay mTLS: Aguardando Secrets/i,
    );
    fireEvent.click(screen.getByTestId("nfse-test-mtls-btn"));

    await waitFor(() => {
      expect(mockFunctionsInvoke).toHaveBeenCalledWith("nfse-cert-health", {
        body: { probe_mtls: true },
      });
      expect(screen.getByTestId("nfse-relay-status-badge")).toHaveTextContent(
        /Relay mTLS OpenSSL: Ativo/i,
      );
      expect(screen.getByTestId("nfse-mtls-probe-result")).toHaveTextContent(
        /Handshake SEFIN mTLS OK · HTTP 404/i,
      );
      expect(screen.getByTestId("nfse-mtls-probe-result")).toHaveTextContent(/TLSv1\.2/i);
    });
  });

  it("7. v1.37.3 — Regressão PKCS#12 legado (RC2/3DES): extractPemFromPkcs12 extrai leaf-first + keyPem aceitos pelo OpenSSL 3.x (tls.createSecureContext) e UI preserva badge Relay Ativo", async () => {
    // 7A. Gera cadeia CA + Leaf RSA-2048 efêmera em memória via OpenSSL nativo (zero arquivo em disco)
    const genRsa2048Forge = () => {
      const pair = nodeCrypto.generateKeyPairSync("rsa", {
        modulusLength: 2048,
        publicKeyEncoding: { type: "spki", format: "pem" },
        privateKeyEncoding: { type: "pkcs8", format: "pem" },
      });
      return {
        publicKey: forge.pki.publicKeyFromPem(pair.publicKey),
        privateKey: forge.pki.privateKeyFromPem(pair.privateKey),
      };
    };

    const caKeys = genRsa2048Forge();
    const caCert = forge.pki.createCertificate();
    caCert.publicKey = caKeys.publicKey;
    caCert.serialNumber = "01";
    caCert.validity.notBefore = new Date(Date.now() - 60_000);
    caCert.validity.notAfter = new Date(Date.now() + 86400_000 * 365);
    const caAttrs = [{ name: "commonName", value: "AC INTERMEDIARIA ICP-BRASIL TESTE" }];
    caCert.setSubject(caAttrs);
    caCert.setIssuer(caAttrs);
    caCert.setExtensions([{ name: "basicConstraints", cA: true }]);
    caCert.sign(caKeys.privateKey, forge.md.sha256.create());

    const leafKeys = genRsa2048Forge();
    const leafCert = forge.pki.createCertificate();
    leafCert.publicKey = leafKeys.publicKey;
    leafCert.serialNumber = "02";
    leafCert.validity.notBefore = new Date(Date.now() - 60_000);
    leafCert.validity.notAfter = new Date(Date.now() + 86400_000 * 365);
    leafCert.setSubject([{ name: "commonName", value: "UBT PLATAFORMA DIGITAL LTDA:68394558000132" }]);
    leafCert.setIssuer(caAttrs);
    leafCert.setExtensions([{ name: "basicConstraints", cA: false }]);
    leafCert.sign(caKeys.privateKey, forge.md.sha256.create());

    // Empacota propositalmente com ordem invertida [caCert, leafCert] e cifra legada 3DES/RC2
    const p12Asn1 = forge.pkcs12.toPkcs12Asn1(
      leafKeys.privateKey,
      [caCert, leafCert],
      "senha-efemera-teste",
      { algorithm: "3des" },
    );
    const pfxDerBytes = forge.asn1.toDer(p12Asn1).getBytes();
    const pfxB64 = Buffer.from(pfxDerBytes, "latin1").toString("base64");

    // Extrator PEM do relay deve abrir sem erro e colocar o certificado folha primeiro
    const extracted = extractPemFromPkcs12(pfxB64, "senha-efemera-teste");
    expect(extracted.certCount).toBe(2);

    const pemBlocks = extracted.certPem.match(
      /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g,
    );
    expect(pemBlocks).toHaveLength(2);
    const firstCertParsed = forge.pki.certificateFromPem(pemBlocks![0]);
    const secondCertParsed = forge.pki.certificateFromPem(pemBlocks![1]);
    expect(firstCertParsed.subject.getField("CN")?.value).toBe(
      "UBT PLATAFORMA DIGITAL LTDA:68394558000132",
    );
    expect(secondCertParsed.subject.getField("CN")?.value).toBe(
      "AC INTERMEDIARIA ICP-BRASIL TESTE",
    );

    // Chave privada e cadeia PEM devem ser aceitas nativamente pelo OpenSSL 3.x (zero Unsupported PKCS12 PFX data)
    const nativePrivKey = nodeCrypto.createPrivateKey(extracted.keyPem);
    expect(nativePrivKey.type).toBe("private");

    const secureCtx = nodeTls.createSecureContext({
      cert: extracted.certPem,
      key: extracted.keyPem,
      minVersion: "TLSv1.2",
      maxVersion: "TLSv1.2",
    });
    expect(secureCtx).toBeTruthy();

    // 7B. UI sincroniza 'Relay mTLS OpenSSL: Ativo' no carregamento inicial e preserva após 'Verificar Certificado A1'
    mockFrom.mockImplementation((table: string) => {
      if (table === "nfse_config_fiscal") {
        return makeQueryChain({
          data: {
            id: 1,
            ...NFSE_DEFAULT_CONFIG,
            cert_subject: "UBT PLATAFORMA DIGITAL LTDA:68394558000132",
            cert_cnpj: "68394558000132",
            cert_not_after: "2027-12-08T14:16:00Z",
            cert_checked_at: "2026-12-09T11:00:00Z",
          },
          error: null,
        });
      }
      return makeQueryChain({ data: [], error: null });
    });

    mockFunctionsInvoke.mockResolvedValue({
      data: {
        success: true,
        configured: true,
        relay_configured: true,
        subject: "UBT PLATAFORMA DIGITAL LTDA:68394558000132",
        cnpj: "68394558000132",
        not_after: "2027-12-08T14:16:00Z",
        days_remaining: 364,
        alert_level: "ok",
        checked_at: "2026-12-09T11:20:00Z",
      },
      error: null,
    });

    render(
      <MemoryRouter initialEntries={["/admin/financeiro/nfse"]}>
        <AdminNfseNacionalPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("nfse-relay-status-badge")).toHaveTextContent(
        /Relay mTLS OpenSSL: Ativo/i,
      );
    });

    fireEvent.click(screen.getByTestId("nfse-check-cert-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("nfse-relay-status-badge")).toHaveTextContent(
        /Relay mTLS OpenSSL: Ativo/i,
      );
    });
  });

  it("8. v1.37.5 — Conformidade XSD oficial v1.02 da DPS (versao=1.02, finNFSe=0, indDest=0, regApTribSN=1, ordem cServ cTribNac->cNBS->xDescServ) + pedRegEvento 59 chars + Complemento em extractSefinError", async () => {
    // 8A. Estrutura e ordem estrita <xs:sequence> da DPS v1.02 (esquemas-xsd-producao-restrita-20261208.zip / SefinNacional_1.8.0)
    const dps = buildDpsXml({
      ambiente: "homologacao",
      emitenteCnpj: "68394558000132",
      emitenteInscricaoMunicipal: "09359771",
      codigoMunicipioIbge: "3555406",
      serieDps: "900",
      numeroDps: 4,
      tomadorTipo: "cpf",
      tomadorDocumento: "12345678909",
      tomadorNome: "  Tomador\nLinha\tDois  ",
      tomadorEmail: "email-invalido-sem-arroba",
      codigoTributacaoNacional: "100202",
      codigoNbs: "102010000",
      descricaoServico: "Taxa de intermediação\r\nUBT Serviços\t| Teste",
      valorServicoNfse: 10,
      aliquotaSimplesNacional: 6,
      dataEmissao: new Date("2026-12-09T15:00:00Z"),
    });

    expect(dps.xml).toMatch(
      /^<\?xml version="1\.0" encoding="UTF-8"\?><DPS xmlns="http:\/\/www\.sped\.fazenda\.gov\.br\/nfse" versao="1\.02"><infDPS Id="DPS355540626839455800013200900000000000000004">/,
    );
    expect(dps.xml).not.toContain('versao="1.00"');
    expect(dps.xml).not.toContain('versao="1.01"');

    // Ordem estrita dos elementos filhos de <infDPS> conforme DPS_v1.02.xsd + tiposComplexos_v1.02.xsd
    const orderedTags = [
      "<tpAmb>2</tpAmb>",
      "<dhEmi>2026-12-09T12:00:00-03:00</dhEmi>",
      `<verAplic>${NFSE_VER_APLIC}</verAplic>`,
      "<serie>900</serie>",
      "<nDPS>4</nDPS>",
      "<dCompet>2026-12-09</dCompet>",
      "<tpEmit>1</tpEmit>",
      "<finNFSe>0</finNFSe>",
      "<cLocEmi>3555406</cLocEmi>",
      "<prest><CNPJ>68394558000132</CNPJ><IM>09359771</IM><regTrib><opSimpNac>3</opSimpNac><regApTribSN>1</regApTribSN><regEspTrib>0</regEspTrib></regTrib></prest>",
      "<toma><CPF>12345678909</CPF><xNome>Tomador Linha Dois</xNome></toma>",
      "<indDest>0</indDest>",
      "<serv><locPrest><cLocPrestacao>3555406</cLocPrestacao></locPrest><cServ><cTribNac>100202</cTribNac><cNBS>102010000</cNBS><xDescServ>Taxa de intermediação UBT Serviços | Teste</xDescServ></cServ></serv>",
      "<valores><vServPrest><vServ>10.00</vServ></vServPrest><trib><tribMun><tribISSQN>1</tribISSQN><tpRetISSQN>1</tpRetISSQN></tribMun><totTrib><pTotTribSN>6.00</pTotTribSN></totTrib></trib></valores>",
    ];
    let lastPos = -1;
    for (const fragment of orderedTags) {
      const idx = dps.xml.indexOf(fragment);
      expect(idx, `Tag esperada ausente ou fora de ordem: ${fragment}`).toBeGreaterThan(lastPos);
      lastPos = idx;
    }
    // E-mail inválido omitido; quebras de linha sanitizadas
    expect(dps.xml).not.toContain("<email>");
    expect(dps.xml).not.toMatch(/[\r\n\t]/);

    // 8B. Evento de cancelamento e101101 (pedRegEvento v1.02): 59 chars Id e sem <nPedRegEvento>
    const chave50 = "35554062268394558000132000000000000000000000000001";
    const evt = buildCancelEventXml({
      ambiente: "homologacao",
      chaveAcesso: chave50,
      cnpjAutor: "68394558000132",
      motivo: "Cancelamento controlado\nna Produção Restrita.",
      dataEvento: new Date("2026-12-09T15:05:00Z"),
    });
    expect(evt.eventId).toHaveLength(59);
    expect(evt.eventId).toBe(`PRE${chave50}101101`);
    expect(evt.xml).toContain('versao="1.02"');
    expect(evt.xml).not.toContain("<nPedRegEvento>");
    expect(evt.xml).toContain("<xMotivo>Cancelamento controlado na Produção Restrita.</xMotivo>");

    // 8C. Contrato estrutural do motor _shared/nfseNacional.ts (conformidade v1.02 sem regressão)
    const sharedSrc = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/functions/_shared/nfseNacional.ts"),
      "utf8",
    );
    expect(sharedSrc).toContain('export const NFSE_SCHEMA_VERSION = "1.02"');
    expect(sharedSrc).toContain('export const NFSE_VER_APLIC = "UBT_NFSE_1.38.0"');
    expect(sharedSrc).toContain("<finNFSe>0</finNFSe>");
    expect(sharedSrc).toContain("<indDest>0</indDest>");
    expect(sharedSrc).toContain("<opSimpNac>3</opSimpNac><regApTribSN>1</regApTribSN><regEspTrib>0</regEspTrib>");
    expect(sharedSrc).toContain('versao="${NFSE_SCHEMA_VERSION}"');
    expect(sharedSrc).toContain("`PRE${chNFSe}101101`");
    expect(sharedSrc).not.toContain('versao="1.00"');
    expect(sharedSrc).not.toContain('versao="1.01"');
    expect(sharedSrc).not.toContain("</nPedRegEvento>");
    expect(sharedSrc).toContain("Complemento");
    // Ordem <cNBS> antes de <xDescServ> em _shared/nfseNacional.ts
    expect(sharedSrc.indexOf("<cNBS>${cNBS}</cNBS>")).toBeLessThan(
      sharedSrc.indexOf("<xDescServ>${xDescServ}</xDescServ>"),
    );

    // 8D. extractSefinError concatena Codigo + Descricao + Complemento (exato payload DPS #2)
    const sefinE1235 = extractSefinError(
      {
        tipoAmbiente: 2,
        versaoAplicativo: "SefinNacional_1.8.0",
        erros: [
          {
            Codigo: "E1235",
            Descricao: "Falha no esquema XML do DF-e.",
            Complemento:
              "The 'versao' attribute is invalid - The value '1.00' is invalid according to its datatype 'http://www.sped.fazenda.gov.br/nfse:TVerNFSe' - The Pattern constraint failed.",
          },
        ],
      },
      400,
    );
    expect(sefinE1235.code).toBe("E1235");
    expect(sefinE1235.message).toContain("Falha no esquema XML do DF-e.");
    expect(sefinE1235.message).toContain("TVerNFSe");

    // 8E. Tabela de auditoria na UI renderiza erro_codigo + Descricao + Complemento sem truncar
    mockFrom.mockImplementation((table: string) => {
      if (table === "nfse_config_fiscal") {
        return makeQueryChain({
          data: {
            id: 1,
            ...NFSE_DEFAULT_CONFIG,
            emitente_inscricao_municipal: "09359771",
            aliquota_simples_nacional: 6,
            cert_subject: null,
            cert_cnpj: null,
            cert_not_after: null,
            cert_checked_at: null,
          },
          error: null,
        });
      }
      if (table === "nfse_emissoes") {
        return makeQueryChain({
          data: [
            {
              id: "emissao-e1235",
              idempotency_key: "manual_test:e1235",
              ambiente: "homologacao",
              origem_tipo: "manual_teste",
              origem_id: null,
              categoria: "pizzas",
              numero_dps: 2,
              serie_dps: "900",
              dps_id: "DPS355540626839455800013200900000000000000002",
              tomador_tipo: "cpf",
              tomador_documento: "12345678909",
              tomador_nome: "Tomador Auditoria",
              tomador_email: null,
              valor_transacao_bruta: 100,
              valor_frete_retido: 12,
              taxa_intermediacao_pct: 10,
              valor_servico_nfse: 10,
              codigo_tributacao_nacional: "100202",
              codigo_nbs: "102010000",
              descricao_servico: NFSE_DEFAULT_CONFIG.descricao_padrao,
              status: "rejected",
              chave_acesso: null,
              numero_nfse: null,
              protocolo: null,
              xml_dps_path: "homologacao/dps2.xml",
              xml_nfse_path: null,
              danfse_pdf_path: null,
              erro_codigo: sefinE1235.code,
              erro_mensagem: sefinE1235.message,
              cancelamento_motivo: null,
              cancelado_em: null,
              created_at: "2026-12-09T14:45:49Z",
            },
          ],
          error: null,
        });
      }
      return makeQueryChain({ data: null, error: null });
    });

    mockFunctionsInvoke.mockResolvedValue({
      data: { success: true, configured: true, relay_configured: true },
      error: null,
    });

    render(
      <MemoryRouter initialEntries={["/admin/financeiro/nfse"]}>
        <AdminNfseNacionalPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      const errCell = screen.getByTestId("nfse-row-error-emissao-e1235");
      expect(errCell).toHaveTextContent(/\[E1235\]/);
      expect(errCell).toHaveTextContent(/TVerNFSe/);
    });
  });

  it("9. v1.37.6 — Chave alfanumérica de 50 chars (...M3HL9) preservada na consulta SEFIN, DANFSe ADN, relay mTLS e cancelamento e101101 + charset UTF-8 nos XMLs", () => {
    const alnumKey = "355540622683945580001320000000000001261200900M3HL9";
    expect(alnumKey).toHaveLength(50);

    // 9A. Normalização preserva letras alfanuméricas e remove apenas prefixo opcional NFS
    expect(normalizeChaveAcesso(alnumKey)).toBe(alnumKey);
    expect(normalizeChaveAcesso(`nfs${alnumKey.toLowerCase()} `)).toBe(alnumKey);
    expect(isValidChaveAcesso(alnumKey)).toBe(true);
    expect(NFSE_CHAVE_ACESSO_RE.test(alnumKey)).toBe(true);
    // Chave truncada (como acontecia com onlyDigits -> 47 chars) é rejeitada
    expect(isValidChaveAcesso(alnumKey.replace(/\D/g, ""))).toBe(false);

    // 9B. Allowlist do Micro-Relay preserva integralmente os 50 chars alfanuméricos na SEFIN e ADN
    const sefinConsultar = resolveAllowedUpstream({
      target: "sefin",
      path: `/SefinNacional/nfse/${alnumKey}`,
      method: "GET",
    });
    expect(sefinConsultar.path).toBe(`/SefinNacional/nfse/${alnumKey}`);

    const sefinCancelar = resolveAllowedUpstream({
      target: "sefin",
      path: `/SefinNacional/nfse/${alnumKey}/eventos`,
      method: "POST",
    });
    expect(sefinCancelar.path).toBe(`/SefinNacional/nfse/${alnumKey}/eventos`);

    const adnDanfse = resolveAllowedUpstream({
      target: "adn",
      path: `/danfse/${alnumKey}`,
      method: "GET",
    });
    expect(adnDanfse.path).toBe(`/danfse/${alnumKey}`);

    // 9C. Evento de cancelamento e101101 gera Id de 59 chars com chave alfanumérica intacta
    const evt = buildCancelEventXml({
      ambiente: "homologacao",
      chaveAcesso: `NFS${alnumKey}`,
      cnpjAutor: "68394558000132",
      motivo: "Teste de regressão chave alfanumérica v1.02.",
      dataEvento: new Date("2026-12-09T16:00:00Z"),
    });
    expect(evt.eventId).toHaveLength(59);
    expect(evt.eventId).toBe(`PRE${alnumKey}101101`);
    expect(evt.xml).toContain(`<chNFSe>${alnumKey}</chNFSe>`);
    expect(evt.xml).toContain('versao="1.02"');

    // 9D. Contrato das Edge Functions: zero onlyDigits em chave_acesso e Content-Type XML com charset=utf-8
    expect(NFSE_XML_CONTENT_TYPE).toBe("application/xml; charset=utf-8");
    const fnFiles = [
      "supabase/functions/_shared/nfseNacional.ts",
      "supabase/functions/nfse-emitir/index.ts",
      "supabase/functions/nfse-consultar/index.ts",
      "supabase/functions/nfse-cancelar/index.ts",
    ];
    for (const rel of fnFiles) {
      const src = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
      expect(src, `Stripping numérico indevido em ${rel}`).not.toMatch(
        /onlyDigits\([^)]*chave/i,
      );
      expect(src, `Upload XML sem charset=utf-8 em ${rel}`).not.toContain('"application/xml"');
    }
    const sharedSrc = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/functions/_shared/nfseNacional.ts"),
      "utf8",
    );
    expect(sharedSrc).toContain('export const NFSE_XML_CONTENT_TYPE = "application/xml; charset=utf-8"');
    expect(sharedSrc).toContain("normalizeChaveAcesso");
  });

  it("10. v1.37.7 — Roundtrip GZip+Base64 UTF-8 sem mojibake, DANFSe PDF local (%PDF-, UBT, Homologação e CANCELADA) e Sentinela XSD (gov.br + drift E1235 + UI)", async () => {
    // 10A. Roundtrip GZip + Base64 em UTF-8 binário puro (zero Ã§, zero Ã£, zero Ã©)
    const samplePt =
      "<xNBS>Serviços de intermediação através da plataforma UBT Serviços — operação concluída</xNBS>";
    const gzipB64 = nodeZlib.gzipSync(Buffer.from(samplePt, "utf8")).toString("base64");
    const unzipped = nodeZlib.gunzipSync(Buffer.from(gzipB64, "base64"));
    const decoded = new TextDecoder("utf-8").decode(unzipped);
    expect(decoded).toBe(samplePt);
    expect(decoded).toContain("Serviços de intermediação através da plataforma");
    expect(decoded).not.toContain("Ã§");
    expect(decoded).not.toContain("Ã£");
    expect(decoded).not.toContain("Ã©");

    // Verificar que _shared/nfseNacional.ts usa TextDecoder("utf-8") na descompressão
    const sharedSrc = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/functions/_shared/nfseNacional.ts"),
      "utf8",
    );
    expect(sharedSrc).toContain('new TextDecoder("utf-8").decode(decompressed)');

    // 10B. Geração local do PDF da DANFSe (%PDF-1.4, UBT, Homologação e carimbo NOTA CANCELADA)
    const sampleNfseXml =
      `<?xml version="1.0" encoding="UTF-8"?>` +
      `<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.02">` +
      `<infNFSe Id="NFS355540622683945580001320000000000001261200900M3HL9">` +
      `<xLocEmi>Ubatuba</xLocEmi><xLocPrestacao>Ubatuba</xLocPrestacao><nNFSe>1</nNFSe>` +
      `<xTribNac>Agenciamento, corretagem ou intermediação de contratos quaisquer.</xTribNac>` +
      `<xNBS>Serviços de intermediação na distribuição de mercadorias</xNBS>` +
      `<dhProc>2026-12-09T13:15:00-03:00</dhProc>` +
      `<emit><CNPJ>68394558000132</CNPJ><xNome>UBT PLATAFORMA DIGITAL LTDA</xNome>` +
      `<enderNac><xLgr>RUA TESTE</xLgr><nro>100</nro><xBairro>CENTRO</xBairro><cMun>3555406</cMun><UF>SP</UF><CEP>11680000</CEP></enderNac></emit>` +
      `<valores><vLiq>10.00</vLiq></valores>` +
      `<DPS versao="1.02"><infDPS Id="DPS355540626839455800013200900000000000000005">` +
      `<serie>900</serie><nDPS>5</nDPS><dCompet>2026-12-09</dCompet>` +
      `<prest><CNPJ>68394558000132</CNPJ><regTrib><opSimpNac>3</opSimpNac></regTrib></prest>` +
      `<toma><CPF>12345678909</CPF><xNome>Tomador Teste UBT</xNome></toma>` +
      `<serv><cServ><cTribNac>100202</cTribNac><cNBS>102010000</cNBS><xDescServ>Taxa de intermediação digital UBT Serviços</xDescServ></cServ></serv>` +
      `<valores><vServPrest><vServ>10.00</vServ></vServPrest><trib><totTrib><pTotTribSN>6.00</pTotTribSN></totTrib></trib></valores>` +
      `</infDPS></DPS></infNFSe></NFSe>`;

    const parsed = parseNfseXmlForDanfse(sampleNfseXml, {
      ambiente: "homologacao",
      status: "cancelled",
      cancelamentoMotivo: "Cancelamento controlado em homologação UBT.",
      canceladoEm: "2026-12-09T16:31:49Z",
    });
    expect(parsed.chaveAcesso).toBe("355540622683945580001320000000000001261200900M3HL9");
    expect(parsed.emitenteRazaoSocial).toBe("UBT PLATAFORMA DIGITAL LTDA");
    expect(parsed.valorServico).toBe(10);

    const pdfBytes = generateLocalDanfsePdf(parsed);
    const pdfStr = Buffer.from(pdfBytes).toString("ascii");
    expect(pdfStr.startsWith("%PDF-1.4")).toBe(true);
    expect(pdfStr.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(pdfStr).toContain("UBT PLATAFORMA DIGITAL LTDA");
    expect(pdfStr).toContain("355540622683945580001320000000000001261200900M3HL9");
    expect(pdfStr).toContain("AMBIENTE DE HOMOLOGA");
    expect(pdfStr).toContain("NOTA CANCELADA");
    expect(pdfStr).toContain("nfse.gov.br");

    // 10C. Parser Sentinela XSD (ok vs drift_detected) + ruído de manuais (versão 2.1) + alarme reativo [E1235] / TVerNFSe
    const hmlHtmlOk = `<a href="https://www.gov.br/nfse/manual-v2-1.pdf">Manual dos Municípios API ADN versão 2.1 20261123</a><a href="https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/producao-restrita/anexo_i-sefin_adn-dps_nfse-snnfse_prodrest-v1-02-20261208.xlsx">Anexo I</a><a href="https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/producao-restrita/esquemas-xsd-producao-restrita-20261208.zip">XSD</a>`;
    const prodHtmlOk = `<a href="https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual/esquemas-xsd-v1.02-20261208.zip">XSD 1.02</a>`;
    const evalOk = evaluateGovBrSchemaWatch(hmlHtmlOk, prodHtmlOk, "1.02");
    expect(evalOk.status).toBe("ok");
    expect(evalOk.govHmlVersion).toBe("1.02");
    expect(evalOk.govProdVersion).toBe("1.02");

    const hmlHtmlDrift = `<a href="https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/producao-restrita/esquemas-xsd-producao-restrita-v1-03-20270115.zip">XSD 1.03</a>`;
    const evalDrift = evaluateGovBrSchemaWatch(hmlHtmlDrift, prodHtmlOk, "1.02");
    expect(evalDrift.status).toBe("drift_detected");
    expect(evalDrift.govHmlVersion).toBe("1.03");

    expect(
      isSchemaVersionDriftError(
        "E1235",
        "Falha no esquema XML do DF-e. — The 'versao' attribute is invalid according to TVerNFSe",
      ),
    ).toBe(true);
    expect(isSchemaVersionDriftError("E2406", "Chave inválida")).toBe(false);

    // 10D. UI AdminNfseNacionalPage renderiza card Sentinela XSD e invoca nfse-schema-watch
    mockFrom.mockImplementation((table: string) => {
      if (table === "nfse_config_fiscal") {
        return makeQueryChain({
          data: {
            id: 1,
            ...NFSE_DEFAULT_CONFIG,
            schema_version_backend: "1.02",
            schema_version_gov_hml: "1.02 (20261208)",
            schema_version_gov_prod: "1.02 (20261208)",
            schema_watch_status: "drift_detected",
            schema_watch_message: "[E1235] The 'versao' attribute is invalid according to TVerNFSe",
            schema_checked_at: "2026-12-09T16:30:00Z",
            cert_subject: null,
            cert_cnpj: null,
            cert_not_after: null,
            cert_checked_at: null,
          },
          error: null,
        });
      }
      return makeQueryChain({ data: [], error: null });
    });

    mockFunctionsInvoke.mockImplementation(async (fnName: string) => {
      if (fnName === "nfse-schema-watch") {
        return {
          data: {
            success: true,
            schema_version_backend: "1.02",
            schema_version_gov_hml: "1.02 (20261208)",
            schema_version_gov_prod: "1.02 (20261208)",
            schema_watch_status: "ok",
            schema_watch_message: "Motor UBT (v1.02) sincronizado com gov.br/nfse.",
            schema_checked_at: "2026-12-09T16:40:00Z",
          },
          error: null,
        };
      }
      return { data: { success: true, configured: true, relay_configured: true }, error: null };
    });

    render(
      <MemoryRouter initialEntries={["/admin/financeiro/nfse"]}>
        <AdminNfseNacionalPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("nfse-schema-watch-card")).toBeInTheDocument();
      expect(screen.getByTestId("nfse-schema-drift-banner")).toHaveTextContent(/TVerNFSe/i);
      expect(screen.getByTestId("nfse-schema-watch-badge")).toHaveTextContent(
        /Atualização XSD Detectada/i,
      );
    });

    fireEvent.click(screen.getByTestId("nfse-check-schema-btn"));
    await waitFor(() => {
      expect(mockFunctionsInvoke).toHaveBeenCalledWith("nfse-schema-watch", { body: {} });
      expect(screen.getByTestId("nfse-schema-watch-badge")).toHaveTextContent(/Sincronizado/i);
    });
  });

  it("11. v1.38.0 — Dual-Ambiente Fail-Closed (Homologação + Produção): Relay allowlist por ambiente, 409 nfse_environment_mismatch, DANFSe sem faixa de homologação em Produção e Modal de Confirmação na UI", async () => {
    // 11A. Micro-Relay dual-ambiente: allowlist estrita por ambiente (sefin.nfse.gov.br / adn.nfse.gov.br em Produção)
    const prodSefin = resolveAllowedUpstream(
      { target: "sefin", path: "/SefinNacional/nfse", method: "POST" },
      "producao",
    );
    expect(prodSefin.hostname).toBe("sefin.nfse.gov.br");
    expect(prodSefin.path).toBe("/SefinNacional/nfse");

    const prodAdn = resolveAllowedUpstream(
      { target: "adn", path: "/danfse/355540622683945580001320000000000001261200900M3HL9", method: "GET" },
      "producao",
    );
    expect(prodAdn.hostname).toBe("adn.nfse.gov.br");
    expect(prodAdn.path).toBe("/danfse/355540622683945580001320000000000001261200900M3HL9");

    const hmlSefin = resolveAllowedUpstream(
      { target: "sefin", path: "/SefinNacional/nfse", method: "POST" },
      "homologacao",
    );
    expect(hmlSefin.hostname).toBe("sefin.producaorestrita.nfse.gov.br");
    expect(hmlSefin.path).toBe("/SefinNacional/nfse");

    // Handler do relay aceita NFSE_AMBIENTE=producao e devolve ambiente='producao' no probe
    let prodStatusCode = 200;
    let prodRawBody = "";
    const prodDispatcher = vi.fn(async (upstream: any) => {
      expect(upstream.hostname).toBe("sefin.nfse.gov.br");
      expect(upstream.path).toContain("/SefinNacional/nfse/");
      return {
        upstream_status: 404,
        content_type: "application/json",
        server_header: "Microsoft-IIS/10.0",
        tls_protocol: "TLSv1.2",
        tls_cipher: "TLS_ECDHE_RSA_WITH_AES_256_GCM_SHA384",
        latency_ms: 95,
        bodyBuffer: Buffer.from('{"erro":{"codigo":"E2401"}}'),
      };
    });
    await handleNfseMtlsRelay(
      {
        method: "POST",
        headers: { "x-nfse-relay-secret": "segredo-prod" },
        body: { probe: true },
      } as unknown as RelayRequest,
      {
        get statusCode() {
          return prodStatusCode;
        },
        set statusCode(c: number) {
          prodStatusCode = c;
        },
        setHeader() {},
        end(chunk?: string) {
          prodRawBody = chunk || "";
        },
      } as unknown as RelayResponse,
      {
        env: {
          NFSE_AMBIENTE: "producao",
          NFSE_MTLS_RELAY_SECRET: "segredo-prod",
          NFSE_CERT_PFX_B64: "ZmFrZQ==",
          NFSE_CERT_PASSWORD: "senha",
        },
        dispatcher: prodDispatcher,
      },
    );
    expect(prodStatusCode).toBe(200);
    expect(JSON.parse(prodRawBody).ambiente).toBe("producao");
    expect(prodDispatcher).toHaveBeenCalledTimes(1);

    // 11B. Trava cruzada fail-closed (resolveNfseAmbienteConfig + contrato das 5 Edge Functions)
    const okProd = resolveNfseAmbienteConfig("producao", "producao");
    expect(okProd.tpAmb).toBe(1);
    expect(okProd.sefinBaseUrl).toBe(NFSE_SEFIN_PRODUCAO_URL);
    expect(okProd.adnBaseUrl).toBe(NFSE_ADN_PRODUCAO_URL);
    expect(okProd.storagePrefix).toBe("producao");

    const okHml = resolveNfseAmbienteConfig("homologacao", "homologacao");
    expect(okHml.tpAmb).toBe(2);
    expect(okHml.storagePrefix).toBe("homologacao");

    expect(() => resolveNfseAmbienteConfig("homologacao", "producao")).toThrow(
      /nfse_environment_mismatch/,
    );
    expect(() => resolveNfseAmbienteConfig("producao", "homologacao")).toThrow(
      /nfse_environment_mismatch/,
    );
    expect(() => resolveNfseAmbienteConfig("homologacao", "")).toThrow(
      /invalid_nfse_environment/,
    );

    // Sentinela XSD compara contra govProdVersion quando ambiente === 'producao'
    const hmlOk = `<a href="https://www.gov.br/nfse/esquemas-xsd-producao-restrita-v1-03-20270110.zip">1.03</a>`;
    const prodSame = `<a href="https://www.gov.br/nfse/esquemas-xsd-v1.02-20261208.zip">1.02</a>`;
    const watchProdOk = evaluateGovBrSchemaWatch(hmlOk, prodSame, "1.02", "producao");
    expect(watchProdOk.status).toBe("ok");
    const watchHmlDrift = evaluateGovBrSchemaWatch(hmlOk, prodSame, "1.02", "homologacao");
    expect(watchHmlDrift.status).toBe("drift_detected");

    // Contrato estrutural do backend fail-closed (409 nfse_environment_mismatch + cross_environment_host_blocked)
    const sharedSrc = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/functions/_shared/nfseNacional.ts"),
      "utf8",
    );
    expect(sharedSrc).toContain("nfse_environment_mismatch");
    expect(sharedSrc).toContain("cross_environment_host_blocked");
    expect(sharedSrc).toContain("https://sefin.nfse.gov.br/SefinNacional");
    expect(sharedSrc).toContain("https://adn.nfse.gov.br");
    for (const fnRel of [
      "supabase/functions/nfse-cert-health/index.ts",
      "supabase/functions/nfse-emitir/index.ts",
      "supabase/functions/nfse-consultar/index.ts",
      "supabase/functions/nfse-cancelar/index.ts",
      "supabase/functions/nfse-schema-watch/index.ts",
    ]) {
      const fnSrc = fs.readFileSync(path.resolve(process.cwd(), fnRel), "utf8");
      expect(fnSrc, `${fnRel} deve usar resolveNfseRuntimeAmbiente`).toContain(
        "resolveNfseRuntimeAmbiente",
      );
    }

    // 11C. DANFSe PDF em Produção omite faixa amarela de Homologação, preserva NOTA CANCELADA e separa Chave de 50 chars em linha própria
    const pdfProdAuth = Buffer.from(
      generateLocalDanfsePdf({
        ambiente: "producao",
        status: "authorized",
        numeroNfse: "1042",
        chaveAcesso: "355540622683945580001320000000000001261200900M3HL9",
        serieDps: "900",
        numeroDps: 1042,
        emitenteRazaoSocial: "UBT PLATAFORMA DIGITAL LTDA",
        emitenteCnpj: "68394558000132",
        tomadorTipo: "cpf",
        tomadorDocumento: "12345678909",
        tomadorNome: "Tomador Producao Oficial",
        valorServico: 25,
        aliquotaSimplesNacional: 6,
      }),
    ).toString("ascii");
    expect(pdfProdAuth.startsWith("%PDF-1.4")).toBe(true);
    expect(pdfProdAuth).not.toContain("AMBIENTE DE HOMOLOGA");
    expect(pdfProdAuth).not.toContain("NOTA CANCELADA");
    expect(pdfProdAuth).toContain("(Chave de Acesso \\(50 caracteres\\):) Tj");
    expect(pdfProdAuth).toContain("(355540622683945580001320000000000001261200900M3HL9) Tj");

    const pdfProdCancelled = Buffer.from(
      generateLocalDanfsePdf({
        ambiente: "producao",
        status: "cancelled",
        numeroNfse: "1042",
        chaveAcesso: "355540622683945580001320000000000001261200900M3HL9",
        cancelamentoMotivo: "Cancelamento oficial em producao.",
      }),
    ).toString("ascii");
    expect(pdfProdCancelled).not.toContain("AMBIENTE DE HOMOLOGA");
    expect(pdfProdCancelled).toContain("NOTA CANCELADA");

    // 11D. UI AdminNfseNacionalPage em Produção exige modal Dark Gamer/Bet antes de emitir (zero window.confirm)
    mockFrom.mockImplementation((table: string) => {
      if (table === "nfse_config_fiscal") {
        return makeQueryChain({
          data: {
            id: 1,
            ...NFSE_DEFAULT_CONFIG,
            ambiente: "producao",
            aliquota_simples_nacional: 6,
            cert_subject: "UBT PLATAFORMA DIGITAL LTDA:68394558000132",
            cert_cnpj: "68394558000132",
            cert_not_after: "2027-12-08T14:16:00Z",
            cert_checked_at: "2026-12-09T17:00:00Z",
          },
          error: null,
        });
      }
      return makeQueryChain({ data: [], error: null });
    });

    mockFunctionsInvoke.mockImplementation(async (fnName: string) => {
      if (fnName === "nfse-cert-health") {
        return {
          data: {
            success: true,
            ambiente: "producao",
            configured: true,
            relay_configured: true,
            subject: "UBT PLATAFORMA DIGITAL LTDA:68394558000132",
            cnpj: "68394558000132",
            not_after: "2027-12-08T14:16:00Z",
            days_remaining: 363,
            alert_level: "ok",
            checked_at: "2026-12-09T17:00:00Z",
          },
          error: null,
        };
      }
      return {
        data: { success: true, emissao: { chave_acesso: "355540622683945580001320000000000001261200900M3HL9" } },
        error: null,
      };
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={["/admin/financeiro/nfse"]}>
        <AdminNfseNacionalPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("nfse-ambiente-banner")).toHaveTextContent(
        /AMBIENTE DE PRODUÇÃO OFICIAL \(nfse\.gov\.br\) — NOTAS COM VALIDADE FISCAL REAL/i,
      );
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
        /NFS-e Padrão Nacional \(Produção\)/i,
      );
      expect(screen.getByTestId("nfse-emit-test-btn")).toHaveTextContent(
        /Emitir NFS-e Oficial \(Produção\)/i,
      );
    });

    fireEvent.change(screen.getByTestId("nfse-test-tomador-doc"), {
      target: { value: "12345678909" },
    });
    fireEvent.change(screen.getByTestId("nfse-test-tomador-nome"), {
      target: { value: "Cliente Producao Real" },
    });
    fireEvent.click(screen.getByTestId("nfse-emit-test-btn"));

    // Abre o modal de confirmação explícita SEM ainda invocar nfse-emitir
    await waitFor(() => {
      expect(screen.getByTestId("nfse-prod-confirm-modal")).toBeInTheDocument();
    });
    expect(mockFunctionsInvoke).not.toHaveBeenCalledWith("nfse-emitir", expect.anything());

    // Confirmar no modal dispara nfse-emitir com origem_tipo = manual_avulsa
    fireEvent.click(screen.getByTestId("nfse-confirm-prod-emit-btn"));
    await waitFor(() => {
      expect(mockFunctionsInvoke).toHaveBeenCalledWith(
        "nfse-emitir",
        expect.objectContaining({
          body: expect.objectContaining({
            origem_tipo: "manual_avulsa",
            tomador_nome: "Cliente Producao Real",
          }),
        }),
      );
    });
    unmount();

    // 11E. Divergência de ambiente (409 nfse_environment_mismatch) exibe banner vermelho crítico e desabilita emissão
    mockFunctionsInvoke.mockResolvedValue({
      data: {
        success: false,
        error: "nfse_environment_mismatch",
        message: "Divergência de ambiente fiscal: NFSE_AMBIENTE='homologacao' vs config.ambiente='producao'.",
      },
      error: null,
    });

    render(
      <MemoryRouter initialEntries={["/admin/financeiro/nfse"]}>
        <AdminNfseNacionalPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("nfse-env-mismatch-banner")).toHaveTextContent(
        /nfse_environment_mismatch/i,
      );
      expect(screen.getByTestId("nfse-emit-test-btn")).toBeDisabled();
    });
  });
});
